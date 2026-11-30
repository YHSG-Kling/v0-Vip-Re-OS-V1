"use server"

// app/actions/sponsor-conversion.ts — wave 157, lane 157E. The SESSION doors of the sponsor → self-pay conversion lifecycle
// (lib/kernel/sponsor-conversion.ts). Every export is a public HTTP endpoint: each gates on the SESSION's own user and tenant
// first (never a body-supplied tenant, CLAUDE.md §4), then uses the service client. Nothing here charges a card: accepting records
// consent; starting opens the person's own account whose plan is paid on Stripe's hosted page (SIMULATED in this wave's proof).

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import {
  activateSponsorConversion, issueSponsorConversionOffers, listMySponsorOffers, listPayerSponsorOffers, planSponsorDepartureCustody,
  respondToSponsorConversionOffer, SPONSOR_CUSTODY_MATRIX,
  type SponsorCustodyPlanRow, type SponsorOfferRow, type PayerOfferView,
} from "@/lib/kernel/sponsor-conversion"

type Session = { userId: string; brokerageId: string | null; userType: string }

async function session(): Promise<Session | null> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const svc = createServiceClient()
  const { data: u, error } = await svc.from("users").select("id, brokerage_id, user_type").eq("id", user.id).maybeSingle()
  if (error || !u) return null
  return { userId: user.id, brokerageId: (u as { brokerage_id: string | null }).brokerage_id ?? null, userType: String((u as { user_type: string | null }).user_type ?? "") }
}

/** The person's own offers (newest first) and, for the newest open one, the read-only custody plan of their seat. */
export async function getMySponsorConversionOffersAction(): Promise<{ ok: boolean; error?: string; offers: SponsorOfferRow[]; custody: SponsorCustodyPlanRow[] | null }> {
  const s = await session()
  if (!s) return { ok: false, error: "Sign in to see your offer.", offers: [], custody: null }
  const svc = createServiceClient()
  const mine = await listMySponsorOffers(svc, s.userId)
  if (!mine.ok) return { ok: false, error: "Your offer could not be loaded — try again shortly.", offers: [], custody: null }
  const open = mine.offers.find((o) => o.status === "offered" || o.status === "accepted")
  let custody: SponsorCustodyPlanRow[] | null = null
  if (open && s.brokerageId === open.brokerage_id) {
    const plan = await planSponsorDepartureCustody(svc, { sponsorBrokerageId: open.brokerage_id, userId: s.userId })
    custody = plan.ok ? plan.rows : SPONSOR_CUSTODY_MATRIX.map((m) => ({ item: m.item, custodian: m.custodian, cls: m.cls, count: null, movesWhen: m.movesWhen, retained: m.retained }))
  }
  return { ok: true, offers: mine.offers, custody }
}

/** Accept (affirmative agreement to the exact terms shown — nothing is charged) or decline. */
export async function respondToSponsorConversionOfferAction(input: { offerId: string; decision: "accept" | "decline"; termsDigest?: string | null; billingCycle?: "monthly" | "annual" }): Promise<{ ok: boolean; error?: string; status?: string }> {
  const s = await session()
  if (!s) return { ok: false, error: "Sign in to answer your offer." }
  if (input?.decision !== "accept" && input?.decision !== "decline") return { ok: false, error: "Choose accept or decline." }
  const r = await respondToSponsorConversionOffer(createServiceClient(), {
    offerId: String(input.offerId ?? ""), actor: { userId: s.userId, brokerageId: s.brokerageId }, decision: input.decision,
    termsDigest: input.termsDigest ?? null, billingCycle: input.billingCycle === "annual" ? "annual" : "monthly",
  })
  if (r.ok) {
    const { revalidatePath } = await import("next/cache")
    revalidatePath("/dashboard/admin/billing")
  }
  return { ok: r.ok, error: r.error, status: r.status }
}

/** Start the person's own plan (on or after the paid-through date). Returns Stripe's hosted page; the person pays there. */
export async function startSponsorConversionAction(offerId: string): Promise<{ ok: boolean; error?: string; checkoutUrl?: string | null; joinedTeam?: boolean }> {
  const s = await session()
  if (!s) return { ok: false, error: "Sign in to start your plan." }
  const r = await activateSponsorConversion(createServiceClient(), { offerId: String(offerId ?? ""), actor: { userId: s.userId, brokerageId: s.brokerageId } })
  return { ok: r.ok, error: r.error, checkoutUrl: r.checkoutUrl ?? null, joinedTeam: r.ok && r.billingRelationships === 0 }
}

async function requirePayerAdmin(): Promise<{ ok: true; s: Session & { brokerageId: string } } | { ok: false; error: string }> {
  const s = await session()
  if (!s) return { ok: false, error: "Unauthenticated" }
  if (!s.brokerageId) return { ok: false, error: "Brokerage not configured" }
  if (!BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(s.userType)) return { ok: false, error: "Only an admin/broker can manage billing" }
  return { ok: true, s: s as Session & { brokerageId: string } }
}

/** The payer's view of its own offers: who was offered and whether they decided — never their plan, price or billing. */
export async function getPayerSponsorConversionViewAction(): Promise<{ ok: boolean; error?: string; offers: Array<PayerOfferView & { name: string }> }> {
  const g = await requirePayerAdmin()
  if (!g.ok) return { ok: false, error: g.error, offers: [] }
  const svc = createServiceClient()
  const v = await listPayerSponsorOffers(svc, g.s.brokerageId)
  if (!v.ok) return { ok: false, error: "The offers could not be loaded.", offers: [] }
  const ids = [...new Set(v.offers.map((o) => o.subject_user_id))]
  const names = new Map<string, string>()
  if (ids.length) {
    const { data } = await svc.from("users").select("id, first_name, last_name, email").in("id", ids)
    for (const u of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>) names.set(u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || "Member")
  }
  return { ok: true, offers: v.offers.map((o) => ({ ...o, name: names.get(o.subject_user_id) ?? "Former member" })) }
}

/** The payer stops sponsoring ONE team or agent while keeping its own plan — each affected person is offered their own plan first. */
export async function offerSponsorConversionForSeatAction(input: { teamId?: string | null; userId?: string | null }): Promise<{ ok: boolean; error?: string; issued?: number }> {
  const g = await requirePayerAdmin()
  if (!g.ok) return { ok: false, error: g.error }
  const svc = createServiceClient()
  let scope: { kind: "team"; teamId: string } | { kind: "agent"; userId: string }
  if (input?.teamId) {
    const { data, error } = await svc.from("teams").select("id").eq("id", input.teamId).eq("brokerage_id", g.s.brokerageId).maybeSingle()
    if (error || !data) return { ok: false, error: "That team is not in your brokerage." }
    scope = { kind: "team", teamId: input.teamId }
  } else if (input?.userId) {
    const { data, error } = await svc.from("users").select("id").eq("id", input.userId).eq("brokerage_id", g.s.brokerageId).maybeSingle()
    if (error || !data) return { ok: false, error: "That person is not in your brokerage." }
    scope = { kind: "agent", userId: input.userId }
  } else return { ok: false, error: "Choose a team or an agent." }
  const r = await issueSponsorConversionOffers(svc, { payerBrokerageId: g.s.brokerageId, trigger: "sponsorship_removed", scope, actorUserId: g.s.userId })
  return { ok: r.ok, error: r.ok ? undefined : "The offer could not be issued — the Finance Manager has the details.", issued: r.issued }
}
