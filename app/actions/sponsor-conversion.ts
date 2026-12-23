"use server"

// app/actions/sponsor-conversion.ts — wave 157, lane 157E. The SESSION doors of the sponsor → self-pay conversion lifecycle
// (lib/kernel/sponsor-conversion.ts). Every export is a public HTTP endpoint: each gates on the SESSION's own user and tenant
// first (never a body-supplied tenant, CLAUDE.md §4), then uses the service client. Nothing here charges a card: accepting records
// consent; starting opens the person's own account whose plan is paid on Stripe's hosted page.

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES, isTenantCommerceAdmin } from "@/lib/auth/resolve-user-role"
import {
  activateSponsorConversion, CONTROLLER_DECIDER_USER_TYPES, decideDepartedDealCustody, exportSponsorOwnItems, issueSponsorConversionOffers,
  listMyJoinInvitations, listMySponsorOffers, listPayerCustodyTasks, listPayerSponsorOffers, planSponsorDepartureCustody,
  requestSponsorItemsRelease, respondToSponsorConversionOffer, sponsorConversionBillingState, SPONSOR_CUSTODY_MATRIX,
  readSponsorOfferByLink, respondToSponsorOfferByLink, startSponsorOwnPlanByLink, verifySponsorOfferLink, SPONSOR_OFFER_LINK_ROUTE,
  type SponsorConversionBillingState, type SponsorCustodyPlanRow, type SponsorExportBundle, type SponsorOfferRow, type PayerOfferView,
  type SponsorOfferLinkView,
} from "@/lib/kernel/sponsor-conversion"
import { redirect } from "next/navigation"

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

export interface MySponsorOffersView {
  ok: boolean
  error?: string
  offers: Array<SponsorOfferRow & { billing_state: SponsorConversionBillingState }>
  custody: SponsorCustodyPlanRow[] | null
  invitations: Array<{ id: string; brokerage_id: string; brokerage_name: string | null; expires_at: string | null }>
}

/** The person's own offers (newest first, each with the honest state of its billing), the read-only custody plan of their seat, and
 *  the invitations other tenants' admins sent them (the "join another brokerage" choices). */
export async function getMySponsorConversionOffersAction(): Promise<MySponsorOffersView> {
  const s = await session()
  if (!s) return { ok: false, error: "Sign in to see your offer.", offers: [], custody: null, invitations: [] }
  const svc = createServiceClient()
  const mine = await listMySponsorOffers(svc, s.userId)
  if (!mine.ok) return { ok: false, error: "Your offer could not be loaded — try again shortly.", offers: [], custody: null, invitations: [] }
  const offers = await Promise.all(mine.offers.map(async (o) => ({ ...o, billing_state: await sponsorConversionBillingState(svc, o) })))
  const open = mine.offers.find((o) => o.status === "offered" || o.status === "accepted")
  let custody: SponsorCustodyPlanRow[] | null = null
  let invitations: MySponsorOffersView["invitations"] = []
  if (open && s.brokerageId === open.brokerage_id) {
    const plan = await planSponsorDepartureCustody(svc, { sponsorBrokerageId: open.brokerage_id, userId: s.userId })
    custody = plan.ok ? plan.rows : SPONSOR_CUSTODY_MATRIX.map((m) => ({ key: m.key, item: m.item, custodian: m.custodian, cls: m.cls, count: null, movesWhen: m.movesWhen, retained: m.retained }))
    invitations = await listMyJoinInvitations(svc, s.userId, open.brokerage_id)
  }
  return { ok: true, offers, custody, invitations }
}

/** Accept (affirmative agreement to the exact terms shown — nothing is charged) or decline. `choice: join_other` accepts an
 *  invitation another brokerage's admin sent (its plan pays the seat). */
export async function respondToSponsorConversionOfferAction(input: { offerId: string; decision: "accept" | "decline"; termsDigest?: string | null; billingCycle?: "monthly" | "annual"; choice?: "own_plan" | "join_other"; invitationId?: string | null }): Promise<{ ok: boolean; error?: string; status?: string }> {
  const s = await session()
  if (!s) return { ok: false, error: "Sign in to answer your offer." }
  if (input?.decision !== "accept" && input?.decision !== "decline") return { ok: false, error: "Choose accept or decline." }
  const r = await respondToSponsorConversionOffer(createServiceClient(), {
    offerId: String(input.offerId ?? ""), actor: { userId: s.userId, brokerageId: s.brokerageId }, decision: input.decision,
    termsDigest: input.termsDigest ?? null, billingCycle: input.billingCycle === "annual" ? "annual" : "monthly",
    choice: input.choice === "join_other" ? "join_other" : "own_plan", invitationId: input.invitationId ?? null,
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

/** The person downloads what the custody matrix classifies as THEIRS (their own rows only; no client record, no token). */
export async function exportMySponsorItemsAction(offerId: string): Promise<{ ok: boolean; error?: string; bundle?: SponsorExportBundle }> {
  const s = await session()
  if (!s) return { ok: false, error: "Sign in to download your items." }
  const r = await exportSponsorOwnItems(createServiceClient(), { offerId: String(offerId ?? ""), actor: { userId: s.userId, brokerageId: s.brokerageId } })
  return { ok: r.ok, error: r.error, bundle: r.bundle }
}

/** The person asks the former brokerage to release items that need both parties' permission — a recorded request, no copy. */
export async function requestSponsorItemsReleaseAction(input: { offerId: string; items: string[] }): Promise<{ ok: boolean; error?: string; requested?: number }> {
  const s = await session()
  if (!s) return { ok: false, error: "Sign in to make a request." }
  const r = await requestSponsorItemsRelease(createServiceClient(), { offerId: String(input?.offerId ?? ""), actor: { userId: s.userId, brokerageId: s.brokerageId }, items: Array.isArray(input?.items) ? input.items.map(String) : [] })
  return { ok: r.ok, error: r.error, requested: r.requested }
}

async function requirePayerAdmin(): Promise<{ ok: true; s: Session & { brokerageId: string } } | { ok: false; error: string }> {
  const s = await session()
  if (!s) return { ok: false, error: "Unauthenticated" }
  if (!s.brokerageId) return { ok: false, error: "Brokerage not configured" }
  if (!BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(s.userType)) return { ok: false, error: "Only an admin/broker can manage billing" }
  return { ok: true, s: s as Session & { brokerageId: string } }
}

export interface PayerSponsorView {
  ok: boolean
  error?: string
  offers: Array<PayerOfferView & { name: string }>
  custodyTasks: Array<{ id: string; transaction_id: string | null; title: string; status: string; priority: string | null; due_date: string | null; source: string; escalated: boolean }>
  agents: Array<{ id: string; name: string }>
  teams: Array<{ id: string; name: string }>
  canDecideCustody: boolean
}

/** The payer's view: who was offered and whether they decided — never their plan, price or billing — plus the controller work a
 *  departed agent's open deals created, and the teams it can stop sponsoring. */
export async function getPayerSponsorConversionViewAction(): Promise<PayerSponsorView> {
  const empty = { offers: [], custodyTasks: [], agents: [], teams: [], canDecideCustody: false }
  const g = await requirePayerAdmin()
  if (!g.ok) return { ok: false, error: g.error, ...empty }
  const svc = createServiceClient()
  const v = await listPayerSponsorOffers(svc, g.s.brokerageId)
  if (!v.ok) return { ok: false, error: "The offers could not be loaded.", ...empty }
  const ids = [...new Set(v.offers.map((o) => o.subject_user_id))]
  const names = new Map<string, string>()
  if (ids.length) {
    const { data } = await svc.from("users").select("id, first_name, last_name, email").in("id", ids)
    for (const u of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>) names.set(u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || "Member")
  }
  const tasks = await listPayerCustodyTasks(svc, g.s.brokerageId)
  const { data: ag } = await svc.from("agents").select("id, user_id, is_active").eq("brokerage_id", g.s.brokerageId).eq("is_active", true)
  const agentUsers = ((ag ?? []) as Array<{ id: string; user_id: string | null }>)
  const { data: au } = agentUsers.length ? await svc.from("users").select("id, first_name, last_name, email").in("id", agentUsers.map((a) => a.user_id).filter(Boolean) as string[]) : { data: [] }
  const un = new Map(((au ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null }>).map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || "Agent"]))
  const { data: tm } = await svc.from("teams").select("id, name").eq("brokerage_id", g.s.brokerageId).is("deleted_at", null)
  return {
    ok: true, offers: v.offers.map((o) => ({ ...o, name: names.get(o.subject_user_id) ?? "Former member" })),
    custodyTasks: tasks.ok ? tasks.tasks : [],
    agents: agentUsers.map((a) => ({ id: a.id, name: un.get(a.user_id ?? "") ?? "Agent" })),
    teams: ((tm ?? []) as Array<{ id: string; name: string | null }>).map((t) => ({ id: t.id, name: t.name ?? "Team" })),
    canDecideCustody: CONTROLLER_DECIDER_USER_TYPES.has(g.s.userType),
  }
}

/** The controller decides a departed agent's open deal: name a successor, or RECORD that the departing agent stays agent of record
 *  while the brokerage's own staff work it (no sign-in access is granted), or withdraw that record. */
export async function decideDepartedDealCustodyAction(input: { taskId: string; decision: "successor" | "retain_agent_of_record" | "revoke_agent_of_record"; successorAgentId?: string | null }): Promise<{ ok: boolean; error?: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const s = await session()
  if (!s) return { ok: false, error: "Unauthenticated" }
  if (!["successor", "retain_agent_of_record", "revoke_agent_of_record"].includes(String(input?.decision))) return { ok: false, error: "Choose a decision." }
  const r = await decideDepartedDealCustody(createServiceClient(), { taskId: String(input.taskId ?? ""), actor: { userId: s.userId, brokerageId: s.brokerageId }, decision: input.decision, successorAgentId: input.successorAgentId ?? null })
  if (r.ok) {
    const { revalidatePath } = await import("next/cache")
    revalidatePath("/dashboard/admin/billing")
  }
  return { ok: r.ok, error: r.error }
}

/** The payer stops sponsoring ONE team or agent while keeping its own plan — each affected person is offered their own plan first.
 *  Commerce authority (it changes what the brokerage pays for): lib/auth/resolve-user-role.ts isTenantCommerceAdmin, and not a
 *  team_lead (a team lead does not hold the brokerage's plan). */
export async function offerSponsorConversionForSeatAction(input: { teamId?: string | null; userId?: string | null }): Promise<{ ok: boolean; error?: string; issued?: number }> {
  const s = await session()
  if (!s) return { ok: false, error: "Unauthenticated" }
  if (!s.brokerageId) return { ok: false, error: "Brokerage not configured" }
  if (!isTenantCommerceAdmin({ user_type: s.userType }) || s.userType === "team_lead") return { ok: false, error: "Only the brokerage's billing owners can stop sponsoring a team or agent." }
  const svc = createServiceClient()
  let scope: { kind: "team"; teamId: string } | { kind: "agent"; userId: string }
  if (input?.teamId) {
    const { data, error } = await svc.from("teams").select("id").eq("id", input.teamId).eq("brokerage_id", s.brokerageId).maybeSingle()
    if (error || !data) return { ok: false, error: "That team is not in your brokerage." }
    scope = { kind: "team", teamId: input.teamId }
  } else if (input?.userId) {
    const { data, error } = await svc.from("users").select("id").eq("id", input.userId).eq("brokerage_id", s.brokerageId).maybeSingle()
    if (error || !data) return { ok: false, error: "That person is not in your brokerage." }
    scope = { kind: "agent", userId: input.userId }
  } else return { ok: false, error: "Choose a team or an agent." }
  const r = await issueSponsorConversionOffers(svc, { payerBrokerageId: s.brokerageId, trigger: "sponsorship_removed", scope, actorUserId: s.userId })
  return { ok: r.ok, error: r.ok ? undefined : "The offer could not be issued — the Finance Manager has the details.", issued: r.issued }
}

// ── THE OFFER LINK DOORS (wave 159 round QZ, lane QM2 — integrator ruling on the 157E open item) ─────────────────────────────
// NO SESSION: the person these doors serve may have no seat to sign in with. The SIGNED OFFER LINK is the credential
// (lib/kernel/sponsor-conversion.ts verifySponsorOfferLink — purpose-bound, expiring, bound to the person and the offer, single use
// per step). Each door verifies the link FIRST and refuses without it, then reads or writes ONE thing: the offer the link names,
// through the same kernel functions as the signed-in doors above. Nothing here reads a session, a tenant or a record of the former
// brokerage, and nothing takes an id from the caller — the person and the offer come from the signed link. The landing page is
// app/own-plan/[token]/page.tsx, outside the tenant shell.

const linkPage = (token: string, query: string) => `${SPONSOR_OFFER_LINK_ROUTE}/${encodeURIComponent(token)}${query ? `?${query}` : ""}`
function backToLink(token: string, query: string): never { redirect(linkPage(token, query)) }

/** The landing page's one read: the offer's terms as a projection (no id, no roster, no record). */
export async function getSponsorOfferByLinkAction(token: string): Promise<SponsorOfferLinkView> {
  const link = verifySponsorOfferLink(token)
  if (!link) return { ok: false, code: "link_invalid", error: "This link has expired or is not valid." }
  return readSponsorOfferByLink(createServiceClient(), String(token))
}

/** Accept or decline from the landing page's form. An acceptance continues on the 'accepted' link (the one that starts the plan). */
export async function respondToSponsorOfferByLinkAction(form: FormData): Promise<void> {
  const token = String(form?.get("token") ?? "")
  const link = verifySponsorOfferLink(token)
  if (!link) return backToLink(token, "e=link_invalid")
  const choice = String(form.get("decision") ?? "")
  if (choice !== "accept" && choice !== "decline") return backToLink(token, "e=choose")
  const r = await respondToSponsorOfferByLink(createServiceClient(), {
    token, decision: choice, termsDigest: String(form.get("termsDigest") ?? "") || null, billingCycle: form.get("billingCycle") === "annual" ? "annual" : "monthly",
  })
  if (!r.ok) return backToLink(token, `e=${encodeURIComponent(String(r.code ?? "refused"))}`)
  if (r.status === "accepted" && r.nextLink) return backToLink(r.nextLink, `done=accepted${r.emailed ? "&emailed=1" : ""}`)
  return backToLink(token, `done=${r.status === "declined" ? "declined" : "accepted"}`)
}

/** Start the own plan from the landing page's form (the 'accepted' link): on to Stripe's hosted checkout, or back with the reason. */
export async function startSponsorOwnPlanByLinkAction(form: FormData): Promise<void> {
  const token = String(form?.get("token") ?? "")
  const link = verifySponsorOfferLink(token)
  if (!link) return backToLink(token, "e=link_invalid")
  const r = await startSponsorOwnPlanByLink(createServiceClient(), { token })
  if (!r.ok) return backToLink(token, `e=${encodeURIComponent(String(r.code ?? "refused"))}`)
  if (r.checkoutUrl) redirect(r.checkoutUrl)
  return backToLink(token, "done=started")
}
