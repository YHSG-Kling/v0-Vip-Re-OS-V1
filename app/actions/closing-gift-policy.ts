"use server"

/**
 * app/actions/closing-gift-policy.ts — THE CLOSING-GIFT POLICY DOORS (wave 157, lane 157N; owner decision D30).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * Every export here is a public HTTP endpoint (CLAUDE.md §4): each resolves the SESSION (lib/platform/acting-context.ts —
 * the act-as seam; a read_only grant is refused on the writes), takes NO tenant, office or actor from the body, decides
 * with the pure rules in lib/gifting/closing-gift-policy.ts, and only then uses the service client.
 *
 *   getClosingGiftPolicyAction      the Settings / onboarding card: the policy, whether it is ready, the tenant's gift
 *                                   vendors, its offices, what THIS seat may change, and the review items awaiting approval.
 *   saveClosingGiftPolicyAction     the principal's (or a delegated office manager's own office) choice — written ONLY through
 *                                   mergeBrokerageSettings with a policy actor, so every change is a tenant_policy_versions row.
 *   approveClosingGiftAction        the named approver / principal approves ONE review item at its exact amount; the paid door
 *                                   (requestPolicyGiftOrder) re-checks everything before the provider is reached.
 *   declineClosingGiftAction        the review item is declined — nothing is ordered.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import {
  CLOSING_GIFT_POLICY_KEY,
  closingGiftPolicyReady,
  decideClosingGiftPolicyEdit,
  loadClosingGiftPolicy,
  parseClosingGiftPolicy,
  serializeClosingGiftPolicyBody,
  type ClosingGiftPolicy,
  type ClosingGiftPolicyBody,
  type GiftPolicyEditor,
} from "@/lib/gifting/closing-gift-policy"

type Seat = { userId: string; actorUserId: string; brokerageId: string; userType: string; isImpersonating: boolean }

async function seat(mode: "read" | "write"): Promise<{ ok: true; seat: Seat } | { ok: false; error: string }> {
  const { resolveActingContext, resolveWriteContext } = await import("@/lib/platform/acting-context")
  const a = mode === "write" ? await resolveWriteContext() : await resolveActingContext()
  if (!a.ok) return { ok: false, error: a.error ?? "Not authenticated" }
  if (!a.brokerageId) return { ok: false, error: "Your account is not linked to a brokerage yet." }
  return { ok: true, seat: { userId: a.userId, actorUserId: a.actorUserId, brokerageId: a.brokerageId, userType: a.userType, isImpersonating: a.isImpersonating } }
}

/** The editor facts for THIS seat — from the session's own rows, never the body. Fails closed on a refused read. */
async function editorFor(svc: ReturnType<typeof createServiceClient>, s: Seat): Promise<{ ok: true; editor: GiftPolicyEditor } | { ok: false; error: string }> {
  const { isTenantCommerceAdmin, resolveTenantPrincipalTeamLead } = await import("@/lib/auth/resolve-user-role")
  const { resolveUserOffice } = await import("@/lib/kernel/resolve-user-office")
  const { data: brk, error } = await svc.from("brokerages").select("plan_tier").eq("id", s.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "Your account could not be read — the closing-gift policy is held until it can." }
  // A solo agent IS their own account: they choose their own gift policy (the same carve-out the showing gate makes).
  const isSolo = (brk as { plan_tier?: string | null } | null)?.plan_tier === "solo_agent" && String(s.userType).toLowerCase() === "agent"
  const lead = await resolveTenantPrincipalTeamLead(svc as never, s.userId, s.brokerageId)
  if (!lead.ok) return { ok: false, error: lead.reason }
  const office = await resolveUserOffice(svc as never, s.userId)
  return { ok: true, editor: { isCommerceAdmin: isTenantCommerceAdmin({ user_type: s.userType }) || isSolo, isPrincipalTeamLead: lead.isPrincipal, officeId: isSolo ? null : office.locationId } }
}

export interface ClosingGiftPolicyView {
  policy: ClosingGiftPolicy
  ready: { ready: boolean; mode: string; missing: string[] }
  vendors: Array<{ id: string; name: string; category: string | null; is_active: boolean | null }>
  offices: Array<{ id: string; name: string | null }>
  mayEditPrincipal: boolean
  mayEditOffice: string | null
  refusal: string | null
  reviewItems: Array<{ id: string; gift_name: string | null; estimated_cost: number | null; vendor_name: string | null; transaction_id: string | null; ai_reasoning: string | null }>
}

export async function getClosingGiftPolicyAction(): Promise<{ ok: true; view: ClosingGiftPolicyView } | { ok: false; error: string }> {
  const r = await seat("read")
  if (!r.ok) return r
  const svc = createServiceClient()
  const ed = await editorFor(svc, r.seat)
  if (!ed.ok) return ed
  const { isAdminOrBroker } = await import("@/lib/auth/resolve-user-role")
  // Spending caps are the account's financials: the admin roster and the principal read them; an agent does not (§5).
  if (!isAdminOrBroker({ user_type: r.seat.userType }) && !ed.editor.isPrincipalTeamLead && !ed.editor.isCommerceAdmin) {
    return { ok: false, error: "The closing-gift policy is managed by your account's principal. You can still recommend a gift from the deal or the Gift Studio." }
  }
  const loaded = await loadClosingGiftPolicy(svc, r.seat.brokerageId)
  if (!loaded.ok) return { ok: false, error: loaded.error }
  const [v, o, g] = await Promise.all([
    svc.from("gift_vendors").select("id, name, category, is_active").eq("brokerage_id", r.seat.brokerageId).order("name", { ascending: true }).limit(200),
    svc.from("locations").select("id, name").eq("brokerage_id", r.seat.brokerageId).limit(200),
    svc.from("client_gifts").select("id, gift_name, estimated_cost, vendor_name, transaction_id, ai_reasoning").eq("brokerage_id", r.seat.brokerageId).eq("source", "closing_gift_policy").eq("status", "awaiting_approval").limit(50),
  ])
  if (v.error || g.error) return { ok: false, error: "The gift vendors or review items could not be read." }
  const principal = decideClosingGiftPolicyEdit(ed.editor, { level: "principal" }, loaded.policy)
  const office = ed.editor.officeId ? decideClosingGiftPolicyEdit(ed.editor, { level: "office", officeId: ed.editor.officeId }, loaded.policy) : null
  return {
    ok: true,
    view: {
      policy: loaded.policy, ready: closingGiftPolicyReady(loaded.policy),
      vendors: (v.data ?? []) as ClosingGiftPolicyView["vendors"], offices: (o.data ?? []) as ClosingGiftPolicyView["offices"],
      mayEditPrincipal: principal.allowed, mayEditOffice: office?.allowed ? ed.editor.officeId : null,
      refusal: principal.allowed ? null : principal.reason,
      reviewItems: (g.data ?? []) as ClosingGiftPolicyView["reviewItems"],
    },
  }
}

export interface SaveClosingGiftPolicyInput {
  level: "principal" | "office"
  /** Required for level "office" — must be the seat's own office (re-checked against the session). */
  officeId?: string | null
  mode: "budgeted_provider" | "manual" | "not_configured"
  providerVendorId?: string | null
  paymentSource?: string | null
  perGiftUsd?: number | null
  period?: "month" | "quarter" | "year"
  periodCapUsd?: number | null
  approvalMode?: "standing_within_budget" | "review_each"
  approverUserId?: string | null
  payor?: "brokerage" | "team" | "agent" | null
  leadTimeDays?: number | null
  delegateToOffices?: boolean
  reason?: string | null
}

export async function saveClosingGiftPolicyAction(input: SaveClosingGiftPolicyInput): Promise<{ ok: true; version: number | null } | { ok: false; error: string }> {
  const r = await seat("write")
  if (!r.ok) return r
  const svc = createServiceClient()
  const B = r.seat.brokerageId
  const ed = await editorFor(svc, r.seat)
  if (!ed.ok) return ed
  const loaded = await loadClosingGiftPolicy(svc, B)
  if (!loaded.ok) return { ok: false, error: `${loaded.error} Nothing was changed.` }
  const target = input.level === "office" ? { level: "office" as const, officeId: String(input.officeId ?? "") } : { level: "principal" as const }
  const decision = decideClosingGiftPolicyEdit(ed.editor, target, loaded.policy)
  if (!decision.allowed) return { ok: false, error: decision.reason }

  // The vendor must be THIS account's own active gift vendor; the approver a seat of THIS account.
  if (input.mode === "budgeted_provider" && input.providerVendorId) {
    const { data: v, error } = await svc.from("gift_vendors").select("id, is_active").eq("id", input.providerVendorId).eq("brokerage_id", B).maybeSingle()
    if (error) return { ok: false, error: "The gift vendor could not be checked — nothing was changed." }
    if (!v || (v as { is_active?: boolean | null }).is_active === false) return { ok: false, error: "Choose one of your account's active gift vendors (add it in Lifetime Customers → Gift Vendor Rolodex first)." }
  }
  if (input.approverUserId) {
    const { data: u, error } = await svc.from("users").select("id").eq("id", input.approverUserId).eq("brokerage_id", B).maybeSingle()
    if (error || !u) return { ok: false, error: "The approver must be a person in your account — nothing was changed." }
  }
  const body: ClosingGiftPolicyBody = parseClosingGiftPolicy({
    mode: input.mode, provider_vendor_id: input.providerVendorId ?? null, payment_source: input.paymentSource ?? null,
    per_gift_usd: input.perGiftUsd ?? null, period: input.period ?? "month", period_cap_usd: input.periodCapUsd ?? null,
    approval_mode: input.approvalMode ?? "review_each", approver_user_id: input.approverUserId ?? null, eligible_occasions: ["closing"],
    payor: input.payor ?? null, lead_time_days: input.leadTimeDays ?? 3,
  })
  const stamp = { set_by: r.seat.actorUserId, set_at: new Date().toISOString() }
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  const w = await mergeBrokerageSettings(svc, B, (current) => {
    const raw = (current[CLOSING_GIFT_POLICY_KEY] && typeof current[CLOSING_GIFT_POLICY_KEY] === "object" ? current[CLOSING_GIFT_POLICY_KEY] : {}) as Record<string, unknown>
    const offices = (raw.offices && typeof raw.offices === "object" ? raw.offices : {}) as Record<string, unknown>
    if (target.level === "office") {
      return { [CLOSING_GIFT_POLICY_KEY]: { ...raw, offices: { ...offices, [target.officeId]: { ...serializeClosingGiftPolicyBody(body), ...stamp } } } }
    }
    return { [CLOSING_GIFT_POLICY_KEY]: { ...serializeClosingGiftPolicyBody(body), delegate_to_offices: input.delegateToOffices === true, offices, ...stamp } }
  }, { policy: { type: "user", userId: r.seat.actorUserId, reason: input.reason?.trim() || `closing-gift policy ${target.level === "office" ? `for office ${target.officeId}` : ""} set to ${input.mode}${r.seat.isImpersonating ? " (acting as the account)" : ""}` } })
  if (!w.ok) return { ok: false, error: w.error }
  revalidatePath("/dashboard/settings")
  return { ok: true, version: w.policyVersions.find((p) => p.key === CLOSING_GIFT_POLICY_KEY)?.version ?? null }
}

export async function approveClosingGiftAction(input: { giftId: string }): Promise<{ ok: true; outcome: string; detail: string } | { ok: false; error: string }> {
  const r = await seat("write")
  if (!r.ok) return r
  const svc = createServiceClient()
  const B = r.seat.brokerageId
  const { data: g, error } = await svc.from("client_gifts").select("id, status, transaction_id, estimated_cost").eq("id", String(input.giftId ?? "")).eq("brokerage_id", B).eq("source", "closing_gift_policy").maybeSingle()
  if (error) return { ok: false, error: "The gift could not be read — nothing was approved." }
  const gift = g as { id: string; status: string | null; transaction_id: string | null; estimated_cost: number | null } | null
  if (!gift || gift.status !== "awaiting_approval" || !gift.transaction_id) return { ok: false, error: "That gift is not waiting for approval in your account." }
  const { requestPolicyGiftOrder } = await import("@/lib/gifting/closing-gift-handoff")
  // The approver is the SESSION's real actor; the door verifies they are the policy's approver (or the principal).
  const out = await requestPolicyGiftOrder(svc, {
    brokerageId: B, transactionId: gift.transaction_id, occasion: "closing", trigger: "review item approved",
    approval: { approverUserId: r.seat.actorUserId, amountUsd: Number(gift.estimated_cost ?? 0) },
  })
  revalidatePath("/dashboard/settings")
  revalidatePath(`/dashboard/transactions/${gift.transaction_id}`)
  if (out.outcome === "ordered") return { ok: true, outcome: "ordered", detail: `Ordered — provider order ${out.providerRef ?? "(no reference)"}, $${out.actualCostUsd.toFixed(2)} charged.` }
  if (out.outcome === "unreadable") return { ok: false, error: out.reason }
  return { ok: true, outcome: out.outcome, detail: "reason" in out ? out.reason : out.outcome }
}

export async function declineClosingGiftAction(input: { giftId: string; reason?: string | null }): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await seat("write")
  if (!r.ok) return r
  const svc = createServiceClient()
  const ed = await editorFor(svc, r.seat)
  if (!ed.ok) return ed
  const loaded = await loadClosingGiftPolicy(svc, r.seat.brokerageId)
  if (!loaded.ok) return { ok: false, error: loaded.error }
  const mayDecide = (ed.editor.isCommerceAdmin && !ed.editor.officeId) || ed.editor.isPrincipalTeamLead || loaded.policy.approverUserId === r.seat.actorUserId
  if (!mayDecide) return { ok: false, error: "Only the account's gift approver or principal can decline a closing gift." }
  // WAVE 157 (157J — LAW 5): the decision NOT to spend is a decision too — who declined which review item, why, under which policy.
  const giftId = String(input.giftId ?? "")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const res = await withActionLedger<{ ok: boolean; error?: string }>(
    {
      brokerageId: r.seat.brokerageId, action: "reputation.closing_gift.decline", actor: { type: "user", userId: r.seat.actorUserId },
      subject: { type: "client_gift", id: giftId }, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "closing_gift_policy",
      reasonDetail: `review item declined${input.reason?.trim() ? `: ${input.reason.trim()}` : ""} — nothing ordered`.slice(0, 500),
      idempotencyKey: `closing-gift-decline:${r.seat.brokerageId}:${giftId}`, policyKey: CLOSING_GIFT_POLICY_KEY,
      detail: { gift_id: giftId, impersonating: r.seat.isImpersonating },
    },
    async () => {
      const { data, error } = await svc.from("client_gifts")
        .update({ status: "cancelled", ai_reasoning: `Declined by ${r.seat.actorUserId}${input.reason?.trim() ? `: ${input.reason.trim()}` : ""} — nothing was ordered.`, updated_at: new Date().toISOString() })
        .eq("id", giftId).eq("brokerage_id", r.seat.brokerageId).eq("status", "awaiting_approval").select("id")
      if (error) return { ok: false, error: "The gift could not be declined." }
      if (!data || data.length === 0) return { ok: false, error: "That gift is not waiting for approval in your account." }
      return { ok: true }
    },
    {
      settle: (x) => (x.ok ? { status: "executed", outcome: "declined" } : { status: "failed", outcome: "refused", error: x.error ?? null }),
      replay: (c) => (c.kind === "replay" ? { ok: true } : { ok: false, error: c.kind === "refused" ? "The decline could not be recorded — nothing was changed." : "That gift is already being decided — reload." }),
    },
    { client: svc as never },
  )
  if (!res.ok) return { ok: false, error: res.error ?? "The gift could not be declined." }
  revalidatePath("/dashboard/settings")
  return { ok: true }
}
