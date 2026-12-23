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
 *   recordClosingGiftPurchaseAction (round 2) a person on the deal desk attests the gift they bought OUTSIDE the platform
 *                                   (no provider is connected): booked once against the caps, or sent to the approver.
 *   getClosingGiftPurchaseStateAction (round 2) the deal page's "Closing gift" door reads what is due on THIS deal.
 *
 * ROUND 2 — EVERY PRINCIPAL REACHES IT: the card also lives on /dashboard/settings/closing-gift, a page with no seat gate
 * (the team settings page's pattern): authority is decided HERE on every read and write, so a team lead reaches their own
 * team's entry and an office manager their own office's, without widening the broker/admin Settings control centre.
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
async function editorFor(svc: ReturnType<typeof createServiceClient>, s: Seat): Promise<{ ok: true; editor: GiftPolicyEditor; ledTeams: Array<{ id: string; name: string | null }> } | { ok: false; error: string }> {
  const { isBrokerageFinanceAdmin, resolveTenantPrincipalTeamLead } = await import("@/lib/auth/resolve-user-role")
  const { resolveUserOffice } = await import("@/lib/kernel/resolve-user-office")
  const { data: brk, error } = await svc.from("brokerages").select("plan_tier").eq("id", s.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "Your account could not be read — the closing-gift policy is held until it can." }
  // A solo agent IS their own account: they choose their own gift policy (the same carve-out the showing gate makes).
  const isSolo = (brk as { plan_tier?: string | null } | null)?.plan_tier === "solo_agent" && String(s.userType).toLowerCase() === "agent"
  const lead = await resolveTenantPrincipalTeamLead(svc as never, s.userId, s.brokerageId)
  if (!lead.ok) return { ok: false, error: lead.reason }
  const office = await resolveUserOffice(svc as never, s.userId)
  // The teams this person LEADS in this tenant — anchored on teams.team_lead_id (never users.user_type); a refused read refuses.
  const { data: led, error: ledErr } = await svc.from("teams").select("id, name").eq("brokerage_id", s.brokerageId).eq("team_lead_id", s.userId).is("deleted_at", null)
  if (ledErr) return { ok: false, error: "Your team could not be read — the closing-gift policy is held until it can." }
  const ledTeams = ((led ?? []) as Array<{ id: string; name: string | null }>)
  return { ok: true, editor: { isCommerceAdmin: isBrokerageFinanceAdmin({ user_type: s.userType }) || isSolo, isPrincipalTeamLead: lead.isPrincipal, officeId: isSolo ? null : office.locationId, ledTeamIds: ledTeams.map((t) => t.id) }, ledTeams }
}

export interface ClosingGiftPolicyView {
  policy: ClosingGiftPolicy
  ready: { ready: boolean; mode: string; missing: string[] }
  vendors: Array<{ id: string; name: string; category: string | null; is_active: boolean | null }>
  offices: Array<{ id: string; name: string | null }>
  mayEditPrincipal: boolean
  mayEditOffice: string | null
  /** Round 2: every scope THIS seat may edit (principal / its own office / its own team), each one exact place to save. */
  editTargets: Array<{ level: "principal" | "office" | "team"; id: string | null; label: string }>
  refusal: string | null
  reviewItems: Array<{ id: string; gift_name: string | null; estimated_cost: number | null; actual_cost?: number | null; vendor_name: string | null; transaction_id: string | null; ai_reasoning: string | null; status?: string | null }>
}

export async function getClosingGiftPolicyAction(): Promise<{ ok: true; view: ClosingGiftPolicyView } | { ok: false; error: string }> {
  const r = await seat("read")
  if (!r.ok) return r
  const svc = createServiceClient()
  const ed = await editorFor(svc, r.seat)
  if (!ed.ok) return ed
  const { isAdminOrBroker } = await import("@/lib/auth/resolve-user-role")
  // Spending caps are the account's financials: the admin roster, the principal and a team's own lead read them; an agent does not (§5).
  const leadsTeam = (ed.editor.ledTeamIds ?? []).length > 0
  if (!isAdminOrBroker({ user_type: r.seat.userType }) && !ed.editor.isPrincipalTeamLead && !ed.editor.isCommerceAdmin && !leadsTeam) {
    return { ok: false, error: "The closing-gift policy is managed by your account's principal. You can still recommend a gift from the deal or the Gift Studio." }
  }
  const loaded = await loadClosingGiftPolicy(svc, r.seat.brokerageId)
  if (!loaded.ok) return { ok: false, error: loaded.error }
  const [v, o, g] = await Promise.all([
    svc.from("gift_vendors").select("id, name, category, is_active").eq("brokerage_id", r.seat.brokerageId).order("name", { ascending: true }).limit(200),
    svc.from("locations").select("id, name").eq("brokerage_id", r.seat.brokerageId).limit(200),
    svc.from("client_gifts").select("id, gift_name, estimated_cost, actual_cost, vendor_name, transaction_id, ai_reasoning, status").eq("brokerage_id", r.seat.brokerageId).eq("source", "closing_gift_policy").in("status", ["awaiting_approval", "purchase_awaiting_approval"]).limit(50),
  ])
  if (v.error || g.error) return { ok: false, error: "The gift vendors or review items could not be read." }
  const principal = decideClosingGiftPolicyEdit(ed.editor, { level: "principal" }, loaded.policy)
  const office = ed.editor.officeId ? decideClosingGiftPolicyEdit(ed.editor, { level: "office", officeId: ed.editor.officeId }, loaded.policy) : null
  const officeName = ((o.data ?? []) as Array<{ id: string; name: string | null }>).find((x) => x.id === ed.editor.officeId)?.name ?? "your office"
  const editTargets: ClosingGiftPolicyView["editTargets"] = []
  if (principal.allowed) editTargets.push({ level: "principal", id: null, label: "The whole account" })
  if (office?.allowed && !principal.allowed) editTargets.push({ level: "office", id: ed.editor.officeId, label: `${officeName} office` })
  for (const t of ed.ledTeams) {
    if (decideClosingGiftPolicyEdit(ed.editor, { level: "team", teamId: t.id }, loaded.policy).allowed && !principal.allowed) editTargets.push({ level: "team", id: t.id, label: `${t.name ?? "Your"} team` })
  }
  // A seat that is not the principal sees only its OWN delegated entries — never another office's or another team's.
  const visible = principal.allowed ? loaded.policy : {
    ...loaded.policy,
    offices: Object.fromEntries(Object.entries(loaded.policy.offices).filter(([id]) => id === ed.editor.officeId)),
    teams: Object.fromEntries(Object.entries(loaded.policy.teams).filter(([id]) => (ed.editor.ledTeamIds ?? []).includes(id))),
  }
  const teamRefusal = !principal.allowed && leadsTeam && editTargets.length === 0 ? decideClosingGiftPolicyEdit(ed.editor, { level: "team", teamId: ed.ledTeams[0].id }, loaded.policy) : null
  return {
    ok: true,
    view: {
      editTargets,
      policy: visible, ready: closingGiftPolicyReady(loaded.policy),
      vendors: (v.data ?? []) as ClosingGiftPolicyView["vendors"], offices: (o.data ?? []) as ClosingGiftPolicyView["offices"],
      mayEditPrincipal: principal.allowed, mayEditOffice: office?.allowed ? ed.editor.officeId : null,
      refusal: editTargets.length > 0 ? null : (teamRefusal && !teamRefusal.allowed ? teamRefusal.reason : principal.allowed ? null : principal.reason),
      reviewItems: principal.allowed ? (g.data ?? []) as ClosingGiftPolicyView["reviewItems"] : [],
    },
  }
}

export interface SaveClosingGiftPolicyInput {
  level: "principal" | "office" | "team"
  /** Required for level "office" — must be the seat's own office (re-checked against the session). */
  officeId?: string | null
  /** Required for level "team" — must be a team the seat LEADS (re-checked against teams.team_lead_id). */
  teamId?: string | null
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
  delegateToTeams?: boolean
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
  const target = input.level === "office" ? { level: "office" as const, officeId: String(input.officeId ?? "") }
    : input.level === "team" ? { level: "team" as const, teamId: String(input.teamId ?? "") }
    : { level: "principal" as const }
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
    const teams = (raw.teams && typeof raw.teams === "object" ? raw.teams : {}) as Record<string, unknown>
    if (target.level === "office") {
      return { [CLOSING_GIFT_POLICY_KEY]: { ...raw, offices: { ...offices, [target.officeId]: { ...serializeClosingGiftPolicyBody(body), ...stamp } } } }
    }
    if (target.level === "team") {
      return { [CLOSING_GIFT_POLICY_KEY]: { ...raw, teams: { ...teams, [target.teamId]: { ...serializeClosingGiftPolicyBody(body), ...stamp } } } }
    }
    return { [CLOSING_GIFT_POLICY_KEY]: { ...serializeClosingGiftPolicyBody(body), delegate_to_offices: input.delegateToOffices === true, offices, delegate_to_teams: input.delegateToTeams === true, teams, ...stamp } }
  }, { policy: { type: "user", userId: r.seat.actorUserId, reason: input.reason?.trim() || `closing-gift policy ${target.level === "office" ? `for office ${target.officeId}` : target.level === "team" ? `for team ${target.teamId}` : ""} set to ${input.mode}${r.seat.isImpersonating ? " (acting as the account)" : ""}` } })
  if (!w.ok) return { ok: false, error: w.error }
  revalidatePath("/dashboard/settings")
  revalidatePath("/dashboard/settings/closing-gift")
  return { ok: true, version: w.policyVersions.find((p) => p.key === CLOSING_GIFT_POLICY_KEY)?.version ?? null }
}

export async function approveClosingGiftAction(input: { giftId: string }): Promise<{ ok: true; outcome: string; detail: string } | { ok: false; error: string }> {
  { const { machineDeciderRefusalForSession } = await import("@/lib/kernel/approval-authority"); const machine = await machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // lane MN2 (review A, P2-3): a machine never approves
  const r = await seat("write")
  if (!r.ok) return r
  const svc = createServiceClient()
  const B = r.seat.brokerageId
  const { data: g, error } = await svc.from("client_gifts").select("id, status, transaction_id, estimated_cost, updated_at, created_at").eq("id", String(input.giftId ?? "")).eq("brokerage_id", B).eq("source", "closing_gift_policy").maybeSingle()
  if (error) return { ok: false, error: "The gift could not be read — nothing was approved." }
  const gift = g as { id: string; status: string | null; transaction_id: string | null; estimated_cost: number | null; updated_at?: string | null; created_at?: string | null } | null
  if (gift?.status === "purchase_awaiting_approval") {
    const { approveAttestedGiftPurchase } = await import("@/lib/gifting/closing-gift-handoff")
    const a = await approveAttestedGiftPurchase(svc, { brokerageId: B, giftId: gift.id, approverUserId: r.seat.actorUserId })
    revalidatePath("/dashboard/settings")
    if (a.outcome === "booked") return { ok: true, outcome: "booked", detail: `Approved — $${a.amountUsd.toFixed(2)} booked to the account's expenses.` }
    return a.outcome === "refused" ? { ok: false, error: a.reason } : { ok: true, outcome: a.outcome, detail: a.reason }
  }
  if (!gift || gift.status !== "awaiting_approval" || !gift.transaction_id) return { ok: false, error: "That gift is not waiting for approval in your account." }
  const { requestPolicyGiftOrder } = await import("@/lib/gifting/closing-gift-handoff")
  // The approver is the SESSION's real actor; the door verifies they are the policy's approver (or the principal).
  const out = await requestPolicyGiftOrder(svc, {
    brokerageId: B, transactionId: gift.transaction_id, occasion: "closing", trigger: "review item approved",
    approval: { approverUserId: r.seat.actorUserId, amountUsd: Number(gift.estimated_cost ?? 0), proposedAt: gift.updated_at ?? gift.created_at ?? null },
  })
  revalidatePath("/dashboard/settings")
  revalidatePath(`/dashboard/transactions/${gift.transaction_id}`)
  if (out.outcome === "ordered") return { ok: true, outcome: "ordered", detail: `Ordered — provider order ${out.providerRef ?? "(no reference)"}, $${out.actualCostUsd.toFixed(2)} charged.` }
  if (out.outcome === "unreadable") return { ok: false, error: out.reason }
  // Every remaining arm (needs_review / held / refused / outcome_unknown) carries its reason.
  return { ok: true, outcome: out.outcome, detail: out.reason }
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
  // Round 3: an over-cap ATTESTED purchase was already paid by a person — declining it says what is true and books nothing.
  const { data: cur, error: curErr } = await svc.from("client_gifts").select("id, status").eq("id", String(input.giftId ?? "")).eq("brokerage_id", r.seat.brokerageId).eq("source", "closing_gift_policy").maybeSingle()
  if (curErr) return { ok: false, error: "The gift could not be read." }
  if ((cur as { status?: string | null } | null)?.status === "purchase_awaiting_approval") {
    const { declineAttestedGiftPurchase } = await import("@/lib/gifting/closing-gift-handoff")
    const d = await declineAttestedGiftPurchase(svc, { brokerageId: r.seat.brokerageId, giftId: String(input.giftId), declinedByUserId: r.seat.actorUserId, reason: input.reason ?? null })
    if (!d.ok) return { ok: false, error: d.error }
    revalidatePath("/dashboard/settings")
    return { ok: true }
  }
  // WAVE 157 (157J — LAW 5): declining a REVIEW ITEM is ledgered once per gift. (An over-cap attested purchase took the branch
  // above: lane 157N's declineAttestedGiftPurchase records its own decision row and says what is true — the person already paid.)
  const giftId = String(input.giftId ?? "")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const res = await withActionLedger<{ ok: boolean; error?: string }>(
    {
      brokerageId: r.seat.brokerageId, action: "reputation.closing_gift.decline", actor: { type: "user", userId: r.seat.actorUserId },
      subject: { type: "client_gift", id: giftId }, reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "closing_gift_policy",
      reasonDetail: `closing gift declined${input.reason?.trim() ? `: ${input.reason.trim()}` : ""} — nothing ordered`.slice(0, 500),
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

/** The deal desk for the purchase door: the SESSION tenant, and a seat that works THIS deal (lib/transactions/role-guard.ts). */
async function dealDesk(transactionId: string, mode: "read" | "write"): Promise<{ ok: true; seat: Seat } | { ok: false; error: string }> {
  const r = await seat(mode)
  if (!r.ok) return r
  const { decideDealDesk } = await import("@/lib/transactions/role-guard")
  const desk = await decideDealDesk({ userId: r.seat.userId, role: r.seat.userType as never, brokerageId: r.seat.brokerageId, transactionId: String(transactionId ?? "") })
  if (!desk.allowed) return { ok: false, error: desk.reason }
  return r
}

export async function getClosingGiftPurchaseStateAction(input: { transactionId: string }): Promise<{ ok: true; gift: { id: string; status: string | null; amountUsd: number | null; vendorName: string | null; actualCostUsd: number | null } | null } | { ok: false; error: string }> {
  const d = await dealDesk(input.transactionId, "read")
  if (!d.ok) return d
  const svc = createServiceClient()
  const { data, error } = await svc.from("client_gifts").select("id, status, estimated_cost, actual_cost, vendor_name")
    .eq("brokerage_id", d.seat.brokerageId).eq("transaction_id", String(input.transactionId ?? "")).eq("source", "closing_gift_policy").limit(1)
  if (error) return { ok: false, error: "The deal's closing gift could not be read." }
  const g = ((data ?? []) as Array<{ id: string; status: string | null; estimated_cost: number | null; actual_cost: number | null; vendor_name: string | null }>)[0]
  return { ok: true, gift: g ? { id: g.id, status: g.status, amountUsd: g.estimated_cost, vendorName: g.vendor_name, actualCostUsd: g.actual_cost } : null }
}

export async function recordClosingGiftPurchaseAction(input: { transactionId: string; vendorName: string; actualCostUsd: number; purchasedOn: string; receiptRef: string; receiptDocumentId?: string | null }): Promise<{ ok: true; outcome: string; detail: string } | { ok: false; error: string }> {
  const d = await dealDesk(input.transactionId, "write")
  if (!d.ok) return d
  const svc = createServiceClient()
  const { recordAttestedGiftPurchase } = await import("@/lib/gifting/closing-gift-handoff")
  // The attester is the SESSION's real actor (the staff member when acting-as) — never a body value.
  const r = await recordAttestedGiftPurchase(svc, { brokerageId: d.seat.brokerageId, transactionId: String(input.transactionId ?? ""), attestedByUserId: d.seat.actorUserId, vendorName: String(input.vendorName ?? ""), actualCostUsd: Number(input.actualCostUsd), purchasedOn: String(input.purchasedOn ?? ""), receiptRef: String(input.receiptRef ?? ""), receiptDocumentId: input.receiptDocumentId ? String(input.receiptDocumentId) : null })
  revalidatePath(`/dashboard/transactions/${input.transactionId}`)
  if (r.outcome === "refused") return { ok: false, error: r.reason }
  if (r.outcome === "needs_approval") return { ok: true, outcome: "needs_approval", detail: r.reason }
  return { ok: true, outcome: "booked", detail: r.replay ? "This purchase was already recorded — nothing new was booked." : `Recorded — $${r.amountUsd.toFixed(2)} booked to the account's expenses.` }
}
