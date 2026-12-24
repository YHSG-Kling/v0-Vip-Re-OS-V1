/**
 * lib/gifting/closing-gift-handoff.ts — THE CLOSING GIFT ON THE DEAL DESK (wave 157, lane 157N; owner decision D30).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * NOT A NEW STUDIO, TIMELINE OR MILESTONE TABLE. Everything here rides survivors:
 *   the trigger      app/actions/transaction-milestones.ts scheduleFinalWalkthroughAction — the ONE door that schedules the
 *                    `final_walkthrough_scheduled` catalog milestone (lib/transactions/milestone-catalog.ts) through
 *                    lib/transactions/milestone-service.ts setMilestoneDate. It calls onFinalWalkthroughScheduled after the
 *                    date lands. A deal with no walkthrough scheduled gets NOTHING here: the existing closing readiness
 *                    (lib/transactions/closing-orchestration.ts detectWalkthroughUnscheduled) escalates the scheduling.
 *   the task         ONE transaction_tasks row per deal, category `closing_gift` — the table the deal page
 *                    (app/dashboard/transactions/[id]/page.tsx) lists beside the walkthrough milestone. A reschedule
 *                    UPDATES it; a cancelled deal cancels / holds it with evidence (holdClosingGiftForCancelledDeal,
 *                    called by app/actions/transaction-stage-machine.ts markTransactionLost).
 *   the ideas        lib/gifting/gift-studio.ts composeGiftSelections — the same memory-grounded picks the Gift Studio and
 *                    the workflow step show.
 *   the gift record  client_gifts (transaction_id, actual_cost, tracking_number, delivered_at …), source `closing_gift_policy`.
 *   the money door   requestPolicyGiftOrder: lib/gifting/closing-gift-policy.ts decidePolicyGiftOrder (policy, vendor
 *                    right, per-gift, period cap, prior gifts, approval) → lib/vendor-governance/paid-egress.ts runPaidEgress
 *                    (receipt, idempotency key per deal) → lib/gifting/gift-provider.ts. Nothing reaches a provider before
 *                    the decision says `allow`. An unknown outcome is RECONCILED with the provider before anything is
 *                    re-sent; a reconciled "no order" is HELD for a human, never re-sent automatically.
 *   the ledgers      agent_action_ledger (withActionLedger / runPaidEgress), business_expenses (the expense, and a refund
 *                    as a negative line), tenant_policy_versions (the policy_ref every receipt carries).
 *
 * Works for attorney-closing and title-closing deals alike: nothing here reads the settlement agent. The recipient is the
 * client the brokerage represents on the deal (transactions.contact_id, "OUR client — the party we represent", falling back
 * to the represented side's contact by deal_type) — never the title company, the attorney or the other side.
 */

import type { storeDealDocument as TheOneDealDocumentWriter } from "@/lib/documents/deal-document-store" // TYPE ONLY: the writer is handed in (uploadClosingGiftReceipt), never loaded from here
import { optOutListStops } from "@/lib/kernel/compliance/outbound-predicates"
import {
  CLOSING_GIFT_POLICY_KEY,
  closingGiftPeriodEnd,
  closingGiftPeriodStart,
  closingGiftPolicyScope,
  decideAttestedGiftPurchase,
  decidePolicyGiftOrder,
  effectiveClosingGiftPolicy,
  loadClosingGiftPolicy,
  missingForBudgetedProvider,
  type ClosingGiftPolicyBody,
} from "./closing-gift-policy"

type Svc = any

const CLOSING_GIFT_SOURCE = "closing_gift_policy"
const CLOSING_GIFT_TASK_CATEGORY = "closing_gift"
/** client_gifts statuses that commit money against the period cap. */
const COMMITTED_SPEND = ["ordering", "outcome_unknown", "ordered", "confirmed", "shipped", "delivered", "purchased_attested"]

const DEAL_COORDINATOR = { type: "manager" as const, managerKey: "deal_coordinator" }

// ── facts ────────────────────────────────────────────────────────────────────────────────────────────────────────────

interface GiftDeal {
  id: string
  status: string | null
  lost: boolean
  closeDate: string | null
  propertyAddress: string | null
  agentId: string | null
  teamId: string | null
  officeId: string | null
  recipientId: string | null
  recipient: Record<string, any> | null
  clientName: string
}

const ymd = (v: unknown): string | null => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null)
const addDays = (d: string, n: number): string => {
  const [y, m, day] = d.split("-").map(Number)
  return new Date(Date.UTC(y, m - 1, day + n)).toISOString().slice(0, 10)
}
const todayYmd = () => new Date().toISOString().slice(0, 10)

async function loadGiftDeal(svc: Svc, brokerageId: string, transactionId: string): Promise<{ ok: true; deal: GiftDeal | null } | { ok: false; error: string }> {
  const { data: t, error } = await svc
    .from("transactions")
    .select("id, status, stage, deleted_at, lost_at, close_date, estimated_close_date, contact_id, buyer_contact_id, seller_contact_id, deal_type, agent_id, property_address")
    .eq("id", transactionId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (error) return { ok: false, error: `The deal could not be read (${error.message}).` }
  if (!t) return { ok: true, deal: null }
  // Named for what it is: `row` elsewhere in this file is a client_gifts row, and a shared name made the vocabulary census
  // judge gift statuses against the transactions CHECK (test:check-vocabulary).
  const dealRow = t as Record<string, any>
  const recipientId: string | null = dealRow.contact_id ?? (dealRow.deal_type === "seller" ? dealRow.seller_contact_id : dealRow.buyer_contact_id) ?? null
  let recipient: Record<string, any> | null = null
  if (recipientId) {
    const { data: c, error: cErr } = await svc
      .from("contacts")
      .select("id, first_name, last_name, preferred_name, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified, direct_mail_opt_out, opt_out_channels, deleted_at, tags, contact_type, notes, occupation, ai_insights, life_events")
      .eq("id", recipientId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (cErr) return { ok: false, error: `The client on this deal could not be read (${cErr.message}).` }
    recipient = (c as Record<string, any> | null) && !(c as Record<string, any>).deleted_at ? (c as Record<string, any>) : null
  }
  let officeId: string | null = null, teamId: string | null = null
  if (dealRow.agent_id) {
    const { data: a, error: aErr } = await svc.from("agents").select("id, user_id, location_id, team_id").eq("id", dealRow.agent_id).eq("brokerage_id", brokerageId).maybeSingle()
    if (aErr) return { ok: false, error: `The deal's agent could not be read (${aErr.message}).` }
    const ar = (a ?? null) as Record<string, any> | null
    teamId = ar?.team_id ?? null
    let userLoc: string | null = null
    if (ar?.user_id) {
      const { data: u } = await svc.from("users").select("location_id").eq("id", ar.user_id).maybeSingle()
      userLoc = (u as { location_id?: string | null } | null)?.location_id ?? null
    }
    const { pickUserOffice } = await import("@/lib/kernel/resolve-user-office")
    officeId = pickUserOffice(userLoc, ar?.location_id ?? null).locationId
  }
  const status = (dealRow.status as string | null) ?? null
  const lost = status === "lost" || status === "archived" || dealRow.stage === "LOST" || !!dealRow.lost_at || !!dealRow.deleted_at
  const name = recipient ? ([recipient.preferred_name ?? recipient.first_name, recipient.last_name].filter(Boolean).join(" ") || "your client") : "your client"
  return {
    ok: true,
    deal: {
      id: dealRow.id, status, lost, closeDate: ymd(dealRow.close_date) ?? ymd(dealRow.estimated_close_date), propertyAddress: dealRow.property_address ?? null,
      agentId: dealRow.agent_id ?? null, teamId, officeId, recipientId: recipient ? recipientId : null, recipient, clientName: name,
    },
  }
}

async function giftIdeas(svc: Svc, deal: GiftDeal, budgetMax: number | null, limit = 3) {
  const { composeGiftSelections, mineGiftInterests, mineLifeEvents } = await import("./gift-studio")
  const c = deal.recipient
  let pastGiftKeys: string[] = []
  if (deal.recipientId) {
    const { data: past } = await svc.from("client_gifts").select("gift_type").eq("contact_id", deal.recipientId).limit(20)
    pastGiftKeys = ((past ?? []) as Array<{ gift_type?: string | null }>).map((g) => String(g.gift_type ?? ""))
  }
  return composeGiftSelections({
    occasion: "closing",
    familyName: c?.last_name ?? null,
    firstNames: c?.first_name ?? null,
    homeAddress: deal.propertyAddress,
    closeYear: deal.closeDate ? Number(deal.closeDate.slice(0, 4)) : null,
    persona: Array.isArray(c?.tags) ? c!.tags.join(",") : (c?.contact_type ?? null),
    budgetMax,
    pastGiftKeys,
    interests: mineGiftInterests({
      tags: Array.isArray(c?.tags) ? c!.tags : null, notes: c?.notes ?? null, occupation: c?.occupation ?? null,
      aiInsights: c?.ai_insights != null ? (typeof c.ai_insights === "string" ? c.ai_insights : JSON.stringify(c.ai_insights)) : null,
      contactType: c?.contact_type ?? null,
    }),
    lifeEvents: mineLifeEvents(c?.life_events),
  }, limit)
}

function recipientAddress(c: Record<string, any> | null): string | null {
  if (!c?.mailing_address) return null
  return [c.mailing_address, [c.mailing_city, c.mailing_state, c.mailing_zip].filter(Boolean).join(" ")].filter((s) => String(s).trim()).join(", ")
}
function recipientOptedOut(c: Record<string, any> | null): boolean {
  if (!c) return false
  if (c.direct_mail_opt_out === true) return true
  // The mail entries (`direct_mail`, legacy `mail`) and the global `all` are read by THE ONE opt_out_channels vocabulary
  // (lib/kernel/compliance/outbound-predicates.ts optOutListStops; wave 159 Dec 23, lane ID); `gift` / `gifts` are this
  // reader's own marker (not a send channel) and stay here.
  if (optOutListStops(c.opt_out_channels, "direct_mail")) return true
  const ch = Array.isArray(c.opt_out_channels) ? (c.opt_out_channels as unknown[]).map((x) => String(x).toLowerCase()) : []
  return ch.some((x) => x === "gift" || x === "gifts")
}

// ── the ONE task per deal ─────────────────────────────────────────────────────────────────────────────────────────────

interface GiftTaskWrite { taskId: string | null; created: boolean; updated: boolean; error: string | null }

/** Find-or-create the deal's single closing-gift task, then set it to `next`. Never a second row for the same deal. */
async function upsertClosingGiftTask(svc: Svc, a: {
  brokerageId: string; transactionId: string; title: string; description: string; dueDate: string | null
  assignedUserId: string | null; status: "pending" | "in_progress" | "completed" | "cancelled"; why: string
}): Promise<GiftTaskWrite> {
  const B = a.brokerageId, T = a.transactionId
  const { data: open, error: oErr } = await svc.from("transaction_tasks").select("id, status")
    .eq("brokerage_id", B).eq("transaction_id", T).eq("category", CLOSING_GIFT_TASK_CATEGORY).order("created_at", { ascending: true }).limit(1)
  if (oErr) return { taskId: null, created: false, updated: false, error: `the closing-gift task could not be read: ${oErr.message}` }
  const existing = ((open ?? []) as Array<{ id: string; status: string | null }>)[0]
  if (existing) {
    // A task the agent already completed stays completed — a reschedule after the gift was handled is not new work.
    if (existing.status === "completed" && a.status !== "cancelled") return { taskId: existing.id, created: false, updated: false, error: null }
    const { data: upd, error: uErr } = await svc.from("transaction_tasks")
      .update({ title: a.title, description: a.description, due_date: a.dueDate, status: a.status, assigned_user_id: a.assignedUserId, updated_at: new Date().toISOString(), ...(a.status === "completed" ? { completed_at: new Date().toISOString() } : {}) })
      .eq("id", existing.id).eq("brokerage_id", B).select("id")
    if (uErr || !upd || upd.length === 0) return { taskId: existing.id, created: false, updated: false, error: `the closing-gift task was not updated${uErr ? `: ${uErr.message}` : ""}` }
    return { taskId: existing.id, created: false, updated: true, error: null }
  }
  if (a.status === "cancelled") return { taskId: null, created: false, updated: false, error: null } // nothing to cancel
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const made = await withActionLedger<{ id: string | null; refused: string | null }>(
    {
      brokerageId: B, action: "transaction.closing_gift.task_open", actor: DEAL_COORDINATOR, subject: { type: "transaction", id: T, ref: "closing_gift" },
      reasonCode: "TRANSACTION_MILESTONE", reasonDetail: a.why, riskClass: "LOW_RISK_WRITE", systemSource: "closing_gift_handoff",
      idempotencyKey: `closing-gift-task:${B}:${T}`, policyKey: CLOSING_GIFT_POLICY_KEY,
      detail: { title: a.title, due_date: a.dueDate, assigned_user_id: a.assignedUserId },
    },
    async () => {
      const { data: ins, error } = await svc.from("transaction_tasks").insert({
        transaction_id: T, brokerage_id: B, title: a.title, description: a.description, due_date: a.dueDate, priority: "medium",
        category: CLOSING_GIFT_TASK_CATEGORY, ai_generated: true, status: a.status, assigned_user_id: a.assignedUserId,
      }).select("id")
      if (error) throw new Error(`the closing-gift task was not written: ${error.message}`)
      return { id: ((ins ?? []) as Array<{ id: string }>)[0]?.id ?? null, refused: null }
    },
    // A REFUSED claim opened nothing and must say so (157X1); a replay / in-flight claim means another run owns the task — read it.
    { settle: (x) => (x.id ? { status: "executed", outcome: "task_opened" } : { status: "failed", outcome: "no_row" }), replay: (claim) => ({ id: null, refused: claim.kind === "refused" ? claim.error : null }) },
    { client: svc as never },
  )
  if (made.id) return { taskId: made.id, created: true, updated: false, error: null }
  if (made.refused) return { taskId: null, created: false, updated: false, error: `the closing-gift task was not opened: the action ledger refused it (${made.refused})` }
  // A replay (another run created it): read the winner — still exactly one row.
  const { data: again, error: againErr } = await svc.from("transaction_tasks").select("id").eq("brokerage_id", B).eq("transaction_id", T).eq("category", CLOSING_GIFT_TASK_CATEGORY).limit(1)
  if (againErr) return { taskId: null, created: false, updated: false, error: `the closing-gift task could not be read back: ${againErr.message}` }
  const winnerTaskId = ((again ?? []) as Array<{ id: string }>)[0]?.id ?? null
  return { taskId: winnerTaskId, created: false, updated: false, error: winnerTaskId ? null : "the closing-gift task is being opened by another run and is not visible yet — reload the deal" }
}

async function dealAssignee(svc: Svc, brokerageId: string, transactionId: string): Promise<string | null> {
  const { resolveTransactionTeamUsers } = await import("@/lib/kernel/deal-save-huddle")
  const team = await resolveTransactionTeamUsers(svc, transactionId, brokerageId)
  return team.coordinatorUserId ?? team.agentUserId ?? null
}

/** Due the day before closing — but never a date already past: a closing that has passed is due today (and the task says so). */
const dueBeforeClosing = (deal: GiftDeal, walkthroughDate: string | null): string | null => {
  const due = deal.closeDate ? addDays(deal.closeDate, -1) : (walkthroughDate ? ymd(walkthroughDate) : null)
  return due && due < todayYmd() ? todayYmd() : due
}
const closingPassed = (deal: GiftDeal): boolean => !!deal.closeDate && deal.closeDate < todayYmd()

// ── THE TRIGGER: final walkthrough scheduled ─────────────────────────────────────────────────────────────────────────

export type WalkthroughGiftOutcome =
  | { outcome: "manual_task"; taskId: string | null; created: boolean; updated: boolean; error: string | null }
  | { outcome: "provider"; order: PolicyGiftOrderOutcome }
  | { outcome: "policy_not_configured" | "deal_not_found" | "deal_cancelled" | "no_recipient" }
  | { outcome: "unreadable"; error: string }

/**
 * The final walkthrough was SCHEDULED on a deal (called by scheduleFinalWalkthroughAction after setMilestoneDate landed).
 *   manual            → ONE due-before-closing task for the deal's TC (else agent): "Arrange closing gift for <client> — manual",
 *                       with Gift Studio ideas. Nothing is ordered or charged. A reschedule updates the same task.
 *   budgeted_provider → the Deal Coordinator proposes through requestPolicyGiftOrder (decide → paid door, or a review item).
 *   not configured    → nothing: no task, no order (the onboarding / Settings item stays visibly pending).
 */
export async function onFinalWalkthroughScheduled(svc: Svc, a: {
  brokerageId: string; transactionId: string; walkthroughDate: string; actorUserId: string | null
  /** Round 2: a RECORDED completion (document upload, generic complete, the walkthrough door) is the same real milestone. */
  recorded?: "scheduled" | "completed"
}): Promise<WalkthroughGiftOutcome> {
  const happened = a.recorded === "completed" ? "completed" : "scheduled for"
  const loaded = await loadClosingGiftPolicy(svc, a.brokerageId)
  if (!loaded.ok) return { outcome: "unreadable", error: loaded.error }
  const d = await loadGiftDeal(svc, a.brokerageId, a.transactionId)
  if (!d.ok) return { outcome: "unreadable", error: d.error }
  if (!d.deal) return { outcome: "deal_not_found" }
  if (d.deal.lost) return { outcome: "deal_cancelled" }
  const policy = effectiveClosingGiftPolicy(loaded.policy, d.deal.officeId, d.deal.teamId)
  if (policy.mode === "not_configured") return { outcome: "policy_not_configured" }
  if (policy.mode === "budgeted_provider") {
    return { outcome: "provider", order: await requestPolicyGiftOrder(svc, { brokerageId: a.brokerageId, transactionId: a.transactionId, occasion: "closing", trigger: `final walkthrough ${happened} ${ymd(a.walkthroughDate) ?? a.walkthroughDate}` }) }
  }
  if (!d.deal.recipientId) return { outcome: "no_recipient" }
  const ideas = await giftIdeas(svc, d.deal, null, 3)
  const description = [
    `Final walkthrough ${happened} ${ymd(a.walkthroughDate) ?? a.walkthroughDate}${d.deal.closeDate ? `; closing ${d.deal.closeDate}` : ""}.`,
    closingPassed(d.deal) ? `Closing (${d.deal.closeDate}) has already passed — send this as a post-closing thank-you; it is due today, not before closing.` : null,
    `Recipient: ${d.deal.clientName} — the client on this deal.`,
    "This account's closing-gift policy is MANUAL: choose and send the gift yourself. Nothing is ordered or charged by the platform.",
    ideas.length > 0 ? "Gift Studio ideas (optional):" : null,
    ...ideas.map((s, i) => `${i + 1}. ${s.title} ($${s.priceBand[0]}–$${s.priceBand[1]}) — ${s.whyThisFits}${s.personalization ? ` · Personalization: ${s.personalization}` : ""} · Etsy: ${s.etsyUrl}`),
  ].filter(Boolean).join("\n")
  const w = await upsertClosingGiftTask(svc, {
    brokerageId: a.brokerageId, transactionId: a.transactionId,
    title: `Arrange closing gift for ${d.deal.clientName} — manual`, description,
    dueDate: dueBeforeClosing(d.deal, a.walkthroughDate), assignedUserId: await dealAssignee(svc, a.brokerageId, a.transactionId),
    status: "pending", why: `final walkthrough ${a.recorded === "completed" ? "completed" : "scheduled"}; manual closing-gift policy`,
  })
  return { outcome: "manual_task", ...w }
}

// ── THE MONEY DOOR ───────────────────────────────────────────────────────────────────────────────────────────────────

export type PolicyGiftOrderOutcome =
  /** `recordError`: the order WAS placed, but its evidence (the gift row, or the one expense line) could not be written — said in words. */
  | { outcome: "ordered"; giftId: string; amountUsd: number; actualCostUsd: number; providerRef: string | null; policyRef: string; recordError?: string }
  | { outcome: "needs_review"; giftId: string | null; amountUsd: number; item: string; reason: string }
  | { outcome: "held" | "refused"; code: string; reason: string; giftId: string | null }
  | { outcome: "outcome_unknown"; giftId: string | null; reason: string }
  | { outcome: "unreadable"; reason: string }

export interface PolicyGiftOrderInput {
  brokerageId: string
  transactionId: string
  occasion: string
  trigger: string
  /** A step / model may only NARROW (lower cap, or force review). Never a payee, a vendor or a higher amount. */
  narrow?: { amountCapUsd?: number | null; autoPay?: boolean | null }
  /** A session approver's approval of the review item's exact amount (verified again here). */
  /** `proposedAt` (round 3): when the review item was proposed — the approval expires at the end of that spending period. */
  approval?: { approverUserId: string; amountUsd: number; proposedAt?: string | null } | null
}

async function approverIsAuthorized(svc: Svc, brokerageId: string, policy: ClosingGiftPolicyBody, userId: string): Promise<boolean> {
  if (policy.approverUserId) return policy.approverUserId === userId
  const { data: u, error } = await svc.from("users").select("id, user_type, brokerage_id, location_id").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error || !u) return false
  const userType = (u as { user_type?: string | null }).user_type ?? null
  const { isBrokerageFinanceAdmin } = await import("@/lib/auth/resolve-user-role")
  if (isBrokerageFinanceAdmin({ user_type: userType }) && !(u as { location_id?: string | null }).location_id) return true
  const { resolveTenantPrincipalTeamLead } = await import("@/lib/auth/resolve-user-role")
  const lead = await resolveTenantPrincipalTeamLead(svc, userId, brokerageId)
  if (lead.ok && lead.isPrincipal) return true
  // A solo agent IS their own account's principal (the same carve-out the policy door makes).
  if (String(userType ?? "").toLowerCase() !== "agent") return false
  const { data: b, error: bErr } = await svc.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle()
  return !bErr && (b as { plan_tier?: string | null } | null)?.plan_tier === "solo_agent"
}

async function periodSpend(svc: Svc, brokerageId: string, policy: ClosingGiftPolicyBody, deal: GiftDeal, scope: ReturnType<typeof closingGiftPolicyScope>): Promise<{ ok: true; spent: number } | { ok: false; error: string }> {
  let q = svc.from("client_gifts").select("actual_cost, estimated_cost, status, agent_id")
    .eq("brokerage_id", brokerageId).eq("source", CLOSING_GIFT_SOURCE).in("status", COMMITTED_SPEND)
    .gte("created_at", closingGiftPeriodStart(policy.period, new Date()))
  if (policy.payor === "agent") q = q.eq("agent_id", deal.agentId ?? "00000000-0000-0000-0000-000000000000")
  else if (scope.level !== "principal") {
    const { data: ags, error } = scope.level === "team"
      ? await svc.from("agents").select("id").eq("brokerage_id", brokerageId).eq("team_id", scope.teamId)
      : await svc.from("agents").select("id").eq("brokerage_id", brokerageId).eq("location_id", scope.officeId)
    if (error) return { ok: false, error: `the ${scope.level}'s agents could not be read (${error.message})` }
    const ids = ((ags ?? []) as Array<{ id: string }>).map((r) => r.id)
    if (ids.length === 0) return { ok: true, spent: 0 }
    q = q.in("agent_id", ids)
  }
  const { data, error } = await q
  if (error) return { ok: false, error: `this period's gift spend could not be read (${error.message})` }
  const spent = ((data ?? []) as Array<{ actual_cost: number | null; estimated_cost: number | null }>).reduce((s, g) => s + (Number(g.actual_cost ?? g.estimated_cost ?? 0) || 0), 0)
  return { ok: true, spent: Math.round(spent * 100) / 100 }
}

/**
 * The ONE door a paid closing gift goes through. Deterministic decision FIRST; the provider is reached only on `allow`,
 * only inside runPaidEgress, under one idempotency key per (deal, recipient). Returns provider evidence, a review item,
 * or a held/refused reason — never "AI selected an item".
 */
export async function requestPolicyGiftOrder(svc: Svc, input: PolicyGiftOrderInput): Promise<PolicyGiftOrderOutcome> {
  const B = input.brokerageId, T = input.transactionId
  const loaded = await loadClosingGiftPolicy(svc, B)
  if (!loaded.ok) return { outcome: "unreadable", reason: loaded.error }
  const d = await loadGiftDeal(svc, B, T)
  if (!d.ok) return { outcome: "unreadable", reason: d.error }
  const deal = d.deal
  const scope = closingGiftPolicyScope(loaded.policy, deal?.officeId ?? null, deal?.teamId ?? null)
  const policy = effectiveClosingGiftPolicy(loaded.policy, deal?.officeId ?? null, deal?.teamId ?? null)
  const { resolvePolicyRef } = await import("@/lib/kernel/tenant-policy")
  const policyRef = await resolvePolicyRef(svc, B, CLOSING_GIFT_POLICY_KEY)
  const idempotencyKey = `closing-gift:${B}:${T}:${deal?.recipientId ?? "none"}`
  const assignee = deal ? await dealAssignee(svc, B, T) : null
  const task = (title: string, description: string, status: "pending" | "in_progress" | "completed" | "cancelled", why: string) =>
    deal ? upsertClosingGiftTask(svc, { brokerageId: B, transactionId: T, title, description, dueDate: dueBeforeClosing(deal, null), assignedUserId: assignee, status, why }) : Promise.resolve(null)

  // The deal's existing gift row (one per deal + recipient).
  let row: Record<string, any> | null = null
  if (deal?.recipientId) {
    const { data: rows, error } = await svc.from("client_gifts").select("id, status, estimated_cost, actual_cost, tracking_number, gift_name")
      .eq("brokerage_id", B).eq("transaction_id", T).eq("contact_id", deal.recipientId).eq("source", CLOSING_GIFT_SOURCE).limit(1)
    if (error) return { outcome: "unreadable", reason: `the deal's gift record could not be read (${error.message})` }
    row = ((rows ?? []) as Array<Record<string, any>>)[0] ?? null
  }

  type GiftVendorRow = { id: string; name: string | null; is_active: boolean | null; brokerage_id: string }
  let vendor: GiftVendorRow | null = null
  if (policy.providerVendorId) {
    const { data: v, error } = await svc.from("gift_vendors").select("id, name, is_active, brokerage_id").eq("id", policy.providerVendorId).eq("brokerage_id", B).maybeSingle()
    if (error) return { outcome: "unreadable", reason: `the authorized gift vendor could not be read (${error.message})` }
    vendor = (v as GiftVendorRow | null) ?? null
  }
  const adapter = vendor ? await (await import("./gift-provider")).giftProviderFor({ id: vendor.id, name: vendor.name, brokerageId: B }) : null

  // RECONCILE FIRST: an earlier attempt whose provider outcome is unknown is settled with the provider before anything else.
  if (row && (row.status === "outcome_unknown" || row.status === "ordering")) {
    if (!adapter || !vendor) return { outcome: "outcome_unknown", giftId: row.id, reason: "An earlier order's outcome is unknown and the provider cannot be asked — nothing is re-sent; check with the vendor." }
    const found = await adapter.findOrder({ brokerageId: B, vendorId: vendor.id, idempotencyKey })
    if ("unknown" in found) return { outcome: "outcome_unknown", giftId: row.id, reason: `The provider could not be asked about the earlier order (${found.error}) — nothing is re-sent.` }
    if (found.found) {
      const amount = Number(row.estimated_cost ?? 0)
      const rec = await recordGiftOrdered(svc, { B, T, deal: deal!, policy, giftId: row.id, vendorName: vendor.name, providerRef: found.orderRef, actualCostUsd: found.actualCostUsd ?? amount, status: found.status === "confirmed" ? "confirmed" : "ordered", policyRef, estimatedDelivery: null, task })
      return { outcome: "ordered", giftId: row.id, amountUsd: amount, actualCostUsd: rec.actual, providerRef: found.orderRef, policyRef, ...(rec.recordError ? { recordError: rec.recordError } : {}) }
    }
    // The gift record is the evidence a later attempt reads: if it cannot be marked held it still reads unknown, and that is said.
    if (!(await writeGiftRow(svc, B, row.id, { status: "held", ai_reasoning: "Reconciled with the provider: no order exists under this deal's key. Not re-sent automatically — approve it again to order.", updated_at: new Date().toISOString() }))) {
      return { outcome: "outcome_unknown", giftId: row.id, reason: "The provider has no record of the earlier order, but the gift record could not be marked held — nothing was re-sent; check the gift record before approving it again." }
    }
    await task(`Closing gift for ${deal?.clientName ?? "your client"} — held`, "The provider has no record of the earlier order (reconciled). Nothing was re-sent — approve it again if it should be ordered.", "pending", "provider reconciliation found no order")
    return { outcome: "held", code: "reconciled_no_order", reason: "The provider has no record of the earlier order. Nothing was re-sent.", giftId: row.id }
  }

  // Propose from the Gift Studio, within the per-gift budget.
  const ideas = deal ? await giftIdeas(svc, deal, policy.perGiftUsd, 1) : []
  const pick = ideas[0] ?? null
  const proposed = pick ? Math.min(pick.priceBand[1], policy.perGiftUsd ?? pick.priceBand[1]) : (policy.perGiftUsd ?? 0)
  const spend = deal ? await periodSpend(svc, B, policy, deal, scope) : { ok: true as const, spent: 0 }
  if (!spend.ok) return { outcome: "unreadable", reason: spend.error }
  const c = deal?.recipient ?? null
  const decision = decidePolicyGiftOrder({
    policy, occasion: input.occasion,
    deal: { exists: !!deal, status: deal?.status ?? null, lost: !!deal?.lost },
    priorGiftStatus: row?.status ?? null,
    vendor: vendor ? { id: vendor.id, isActive: vendor.is_active !== false, brokerageMatches: vendor.brokerage_id === B } : null,
    recipient: { exists: !!c, optedOut: recipientOptedOut(c), hasAddress: !!recipientAddress(c), addressVerified: c?.mailing_address_verified === true },
    proposedAmountUsd: proposed, narrow: input.narrow ?? undefined, periodSpentUsd: spend.spent,
    approval: input.approval ? {
      approvedBy: input.approval.approverUserId, amountUsd: input.approval.amountUsd, byAuthorizedApprover: await approverIsAuthorized(svc, B, policy, input.approval.approverUserId),
      expiresAt: input.approval.proposedAt ? closingGiftPeriodEnd(policy.period, new Date(input.approval.proposedAt)) : null,
    } : null,
    nowIso: new Date().toISOString(),
  })
  const itemTitle = pick?.title ?? "Closing gift"

  // A DECISION THAT DOES NOT BUY STILL LEAVES A DECISION ROW (round 3; OS-CONSTITUTION law 5). The allow path's own receipt is
  // runPaidEgress's ledger row (policy ref, approval basis, idempotency key) — not duplicated here. needs_review / hold / refuse
  // are recorded through the ledger's non-action helper (the one writer of a decision row), once per (deal, verdict, reason).
  if (decision.verdict !== "allow" && deal) { // (no deal in THIS tenant → nothing to record against: another tenant naming a deal id leaves no row)
    const { recordNonAction } = await import("@/lib/kernel/action-ledger")
    const code = decision.verdict === "needs_review" ? "review" : decision.code
    await recordNonAction({
      brokerageId: B, domain: "reputation", decision: decision.verdict === "refuse" ? "do_nothing" : "wait",
      actor: input.approval ? { type: "user", userId: input.approval.approverUserId } : DEAL_COORDINATOR,
      subject: { type: "transaction", id: T, ref: "closing_gift" }, policyKey: CLOSING_GIFT_POLICY_KEY,
      reasonCode: "TRANSACTION_MILESTONE", reasonDetail: decision.reason.slice(0, 900),
      idempotencyKey: `${idempotencyKey}:decision:${decision.verdict}:${code}${decision.verdict === "needs_review" ? `:${decision.amountUsd.toFixed(2)}` : ""}`,
      systemSource: "closing_gift_handoff",
      detail: { verdict: decision.verdict, code, trigger: input.trigger, ...(decision.verdict === "needs_review" ? { amount_usd: decision.amountUsd } : {}) },
      nextTrigger: decision.verdict === "needs_review" ? { kind: "human", detail: "the gift approver approves the exact amount" } : { kind: "none" },
    }, { client: svc as never })
  }

  if (decision.verdict === "refuse" || decision.verdict === "hold") {
    // A visible setup / action task on the deal — nothing ordered, nothing charged.
    // (Not for a manual / unset policy: the manual reminder is the walkthrough trigger's, and an unset policy writes nothing.)
    if (deal && decision.code !== "deal_cancelled" && decision.code !== "already_gifted" && decision.code !== "policy_not_budgeted") {
      const setup = decision.code === "policy_incomplete" || decision.code === "vendor_not_authorized" || decision.code === "vendor_inactive"
      await task(
        setup ? `Closing gift for ${deal.clientName} — finish the gift policy setup` : `Closing gift for ${deal.clientName} — action needed`,
        `${decision.reason}\nNothing was ordered or charged.${setup ? ` Missing: ${missingForBudgetedProvider(policy).join(", ") || "see Settings → Closing gift policy"}.` : ""}`,
        "pending", `closing gift ${decision.verdict}: ${decision.code}`,
      )
    }
    return { outcome: decision.verdict === "hold" ? "held" : "refused", code: decision.code, reason: decision.reason, giftId: row?.id ?? null }
  }
  if (!vendor || !deal || !deal.recipientId) return { outcome: "refused", code: "no_deal", reason: "No deal / vendor to order for.", giftId: null }
  const address = recipientAddress(c) as string
  const giftPatch = {
    brokerage_id: B, agent_id: deal.agentId, contact_id: deal.recipientId, transaction_id: T, occasion: input.occasion,
    gift_type: pick?.key ?? "closing_gift", gift_name: itemTitle, gift_description: pick?.whyThisFits ?? itemTitle,
    personalization_note: pick?.personalization ?? null, estimated_cost: decision.amountUsd, budget_max: policy.perGiftUsd,
    vendor_name: vendor.name, delivery_address: address, source: CLOSING_GIFT_SOURCE, updated_at: new Date().toISOString(),
  }
  if (decision.verdict === "needs_review") {
    const giftId = await writeGiftRow(svc, B, row?.id ?? null, { ...giftPatch, status: "awaiting_approval", ai_reasoning: `${decision.reason} Proposed: ${itemTitle} — exactly $${decision.amountUsd.toFixed(2)} from ${vendor.name}. Trigger: ${input.trigger}. Policy ${policyRef}.` })
    await task(`Approve closing gift for ${deal.clientName} — $${decision.amountUsd.toFixed(2)}`, `Proposed gift: ${itemTitle}\nExact amount: $${decision.amountUsd.toFixed(2)} from ${vendor.name} (paid by the ${policy.payor}).\nRecipient: ${deal.clientName}, ${address}.\n${decision.reason} Approve it in Settings → Closing gift policy → Review items. Nothing is ordered until it is approved.`, "pending", "closing gift needs review")
    return { outcome: "needs_review", giftId, amountUsd: decision.amountUsd, item: itemTitle, reason: decision.reason }
  }

  // (A review-mode gift was routed to its approver above; only an ALLOWED gift reaches this.)
  if (!adapter) {
    // Allowed by the policy, but no provider integration exists for this vendor (today, every vendor): the gift is still
    // ARRANGED — by a person. ONE task on the deal names the client, the tenant's vendor, the approved amount and the due
    // date; the purchase they make is recorded on the deal (recordAttestedGiftPurchase) and booked once against the caps.
    const due = dueBeforeClosing(deal, null)
    // Allowed, yet NOT bought by the platform: that too is a decision row (round 3), so "why was nothing ordered" has an answer.
    const { recordNonAction } = await import("@/lib/kernel/action-ledger")
    await recordNonAction({
      brokerageId: B, domain: "reputation", decision: "wait", actor: input.approval ? { type: "user", userId: input.approval.approverUserId } : DEAL_COORDINATOR,
      subject: { type: "transaction", id: T, ref: "closing_gift" }, policyKey: CLOSING_GIFT_POLICY_KEY, reasonCode: "TRANSACTION_MILESTONE",
      reasonDetail: `Allowed up to $${decision.amountUsd.toFixed(2)} (${decision.approvalBasis}), but ${vendor.name ?? "the vendor"} has no connected ordering integration — a person buys it and records the purchase.`,
      idempotencyKey: `${idempotencyKey}:decision:wait:provider_not_connected:${decision.amountUsd.toFixed(2)}`, systemSource: "closing_gift_handoff",
      detail: { verdict: "allow", code: "provider_not_connected", amount_usd: decision.amountUsd }, nextTrigger: { kind: "human", detail: "the deal's TC / agent buys the gift and records the purchase" },
    }, { client: svc as never })
    const giftId = await writeGiftRow(svc, B, row?.id ?? null, {
      brokerage_id: B, agent_id: deal.agentId, contact_id: deal.recipientId, transaction_id: T, occasion: input.occasion,
      gift_type: pick?.key ?? "closing_gift", gift_name: itemTitle, gift_description: pick?.whyThisFits ?? itemTitle,
      personalization_note: pick?.personalization ?? null, estimated_cost: decision.amountUsd, budget_max: policy.perGiftUsd,
      vendor_name: vendor.name, delivery_address: recipientAddress(c), source: CLOSING_GIFT_SOURCE, status: "awaiting_purchase",
      ai_reasoning: `Approved up to $${decision.amountUsd.toFixed(2)} under ${policyRef} (${decision.approvalBasis}${input.approval ? ` by ${input.approval.approverUserId}` : ""}); ${vendor.name ?? "the vendor"} has no connected ordering integration, so a person buys it and records the purchase.`,
      updated_at: new Date().toISOString(),
    })
    await task(
      `Buy closing gift for ${deal.clientName} from ${vendor.name ?? "your vendor"} — up to $${decision.amountUsd.toFixed(2)}`,
      [
        `Recipient: ${deal.clientName}, ${recipientAddress(c) ?? "(address on file)"}.`,
        `Vendor (chosen by your account): ${vendor.name ?? "the authorized vendor"}. Approved amount: up to $${decision.amountUsd.toFixed(2)} (per-gift $${(policy.perGiftUsd as number).toFixed(2)}, ${policy.period}ly cap $${(policy.periodCapUsd as number).toFixed(2)}).`,
        `Suggested item: ${itemTitle}. Due: ${due ?? "before closing"}${closingPassed(deal) ? " (closing has passed — send it as a post-closing thank-you)" : ""}.`,
        "The platform cannot order from this vendor and charged nothing. Place the order yourself, then record it on this deal (Closing gift → Record the purchase): vendor, actual cost, date and receipt. It is booked to the account's expenses once; an amount over the caps goes to the gift approver.",
      ].join("\n"),
      "pending", "provider not connected — a person buys the gift",
    )
    return { outcome: "held", code: "provider_not_connected", reason: `${vendor.name ?? "The authorized vendor"} has no connected ordering integration — a person buys it and records the purchase on the deal; nothing was charged.`, giftId }
  }

  // ALLOW: claim the row, then the paid door.
  const giftId = await writeGiftRow(svc, B, row?.id ?? null, { ...giftPatch, status: "ordering", ai_reasoning: `Ordering under ${policyRef} (${decision.approvalBasis}${input.approval ? ` by ${input.approval.approverUserId}` : ""}). Trigger: ${input.trigger}.` })
  if (!giftId) return { outcome: "unreadable", reason: "The gift record could not be written — nothing was ordered." }
  const lead = policy.leadTimeDays
  const earliest = addDays(todayYmd(), lead)
  const deliverBy = deal.closeDate && deal.closeDate >= earliest ? deal.closeDate : earliest
  const { runPaidEgress } = await import("@/lib/vendor-governance/paid-egress")
  let paid: import("@/lib/vendor-governance/paid-egress").PaidEgressResult<import("./gift-provider").GiftProviderOrderResult>
  try {
    paid = await runPaidEgress<import("./gift-provider").GiftProviderOrderResult>(
      {
        brokerageId: B, vendor: "gift_provider", usageType: "closing_gift", action: "reputation.closing_gift.provider_order",
        estimatedCostUsd: decision.amountUsd, subject: { type: "transaction", id: T, ref: giftId },
        actor: input.approval ? { type: "user", userId: input.approval.approverUserId } : DEAL_COORDINATOR,
        idempotencyKey, reasonCode: input.approval ? "HUMAN_REQUESTED" : "TRANSACTION_MILESTONE", systemSource: "closing_gift_handoff", book: "caller",
        metadata: { policy_ref: policyRef, gift_id: giftId, vendor_id: vendor.id, vendor_name: vendor.name, payor: policy.payor, approval_basis: decision.approvalBasis, approver_user_id: input.approval?.approverUserId ?? null, deliver_by: deliverBy, lead_time_days: lead, intent: input.trigger },
      },
      () => adapter.placeOrder({ brokerageId: B, vendorId: vendor!.id, idempotencyKey, item: { key: pick?.key ?? "closing_gift", title: itemTitle, personalization: pick?.personalization ?? null }, maxAmountUsd: decision.amountUsd, recipient: { name: deal.clientName, address }, deliverBy, note: null }),
      (r) => ({ ok: r.status === "ordered" || r.status === "confirmed", costUsd: r.actualCostUsd ?? undefined, providerRef: r.orderRef, error: r.error ?? null }),
    )
  } catch (e) {
    // Every status write below is READ (157X1). The row was claimed 'ordering' above, and 'ordering' is itself reconciled with the
    // provider before anything is re-sent — so a refused mark is never a second order; it is said, not hidden.
    const notMarked = " (The gift record could not be updated and still reads 'ordering'; the next attempt reconciles it with the provider the same way.)"
    const markedUnknown = await writeGiftRow(svc, B, giftId, { status: "outcome_unknown", ai_reasoning: `The provider did not answer (${(e as Error)?.message ?? e}). Reconcile with the provider before any retry — never re-sent blind.`, updated_at: new Date().toISOString() })
    await task(`Closing gift for ${deal.clientName} — confirming with ${vendor.name}`, "The provider did not answer the order. The platform will ask the provider before anything is re-sent — no second charge.", "in_progress", "provider outcome unknown")
    return { outcome: "outcome_unknown", giftId, reason: `The provider did not answer — reconcile before any retry.${markedUnknown ? "" : notMarked}` }
  }
  const stillOrdering = " (The gift record could not be updated and still reads 'ordering'; the next attempt asks the provider before anything is re-sent.)"
  if (!paid.ran) {
    if (paid.reason === "budget_refused") {
      const markedHeld = await writeGiftRow(svc, B, giftId, { status: "held", ai_reasoning: paid.detail, updated_at: new Date().toISOString() })
      await task(`Closing gift for ${deal.clientName} — held`, `${paid.detail}. Nothing was charged.`, "pending", "platform vendor ceiling")
      return { outcome: "held", code: "vendor_budget", reason: `${paid.detail}${markedHeld ? "" : stillOrdering}`, giftId }
    }
    // replay / in flight / ledger refused: the first attempt owns it — reconcile, never call again here.
    const markedUnknown = await writeGiftRow(svc, B, giftId, { status: "outcome_unknown", updated_at: new Date().toISOString() })
    return { outcome: "outcome_unknown", giftId, reason: `${paid.detail}${markedUnknown ? "" : stillOrdering}` }
  }
  if (!paid.ok) {
    const markedHeld = await writeGiftRow(svc, B, giftId, { status: "held", ai_reasoning: `The provider refused the order: ${paid.result.error ?? "no reason given"}. Nothing was charged.`, updated_at: new Date().toISOString() })
    await task(`Closing gift for ${deal.clientName} — provider refused`, `${vendor.name} refused the order (${paid.result.error ?? "no reason given"}). Nothing was charged.`, "pending", "provider refused")
    return { outcome: "held", code: "provider_refused", reason: `${paid.result.error ?? "provider refused"}${markedHeld ? "" : stillOrdering}`, giftId }
  }
  const rec = await recordGiftOrdered(svc, { B, T, deal, policy, giftId, vendorName: vendor.name, providerRef: paid.result.orderRef, actualCostUsd: paid.result.actualCostUsd ?? paid.costUsd, status: paid.result.status === "confirmed" ? "confirmed" : "ordered", policyRef, estimatedDelivery: paid.result.estimatedDelivery ?? deliverBy, task })
  return { outcome: "ordered", giftId, amountUsd: decision.amountUsd, actualCostUsd: rec.actual, providerRef: paid.result.orderRef, policyRef, ...(rec.recordError ? { recordError: rec.recordError } : {}) }
}

async function writeGiftRow(svc: Svc, B: string, id: string | null, patch: Record<string, unknown>): Promise<string | null> {
  if (id) {
    const { data, error } = await svc.from("client_gifts").update(patch).eq("id", id).eq("brokerage_id", B).select("id")
    if (error || !data || data.length === 0) { console.error(`[closing-gift] gift row ${id} not updated: ${error?.message ?? "0 rows"}`); return null }
    return id
  }
  const { data, error } = await svc.from("client_gifts").insert(patch).select("id")
  if (error) { console.error(`[closing-gift] gift row not written: ${error.message}`); return null }
  return ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null
}

/** Provider evidence → the gift row, the expense ledger (once per gift) and the deal task. Returns the actual cost booked. */
async function recordGiftOrdered(svc: Svc, a: {
  B: string; T: string; deal: GiftDeal; policy: ClosingGiftPolicyBody; giftId: string; vendorName: string | null; providerRef: string | null
  actualCostUsd: number; status: "ordered" | "confirmed"; policyRef: string; estimatedDelivery: string | null
  task: (title: string, description: string, status: "pending" | "in_progress" | "completed" | "cancelled", why: string) => Promise<unknown>
}): Promise<{ actual: number; recordError: string | null }> {
  const actual = Math.round(Number(a.actualCostUsd || 0) * 100) / 100
  // The provider order EXISTS whatever happens below; each piece of its evidence that could not be written is said (157X1).
  const problems: string[] = []
  const recorded = await writeGiftRow(svc, a.B, a.giftId, {
    status: a.status, actual_cost: actual, tracking_number: a.providerRef, sent_at: new Date().toISOString(), scheduled_delivery: a.estimatedDelivery,
    ai_reasoning: `Ordered from ${a.vendorName ?? "the vendor"} — provider order ${a.providerRef ?? "(no reference)"}, charged $${actual.toFixed(2)} under ${a.policyRef}.`, updated_at: new Date().toISOString(),
  })
  if (!recorded) problems.push(`the gift record could not be updated with provider order ${a.providerRef ?? "(no reference)"} — the next attempt reconciles it with the provider (no second order)`)
  const booked = await bookGiftExpense(svc, { B: a.B, giftId: a.giftId, deal: a.deal, payor: a.policy.payor, amount: actual, description: `Closing gift — ${a.vendorName ?? "vendor"} order ${a.providerRef ?? "?"} (gift ${a.giftId}, deal ${a.T}, ${a.policyRef})`, key: `closing-gift-expense:${a.giftId}` })
  // WAVE 158 (158M, W157 §9 #13): the line is RE-BOOKED by the deterministic sweep under the SAME key (never by hand — a hand-booked
  // line plus the re-book would be counted twice). See reconcileClosingGiftExpense.
  if (actual > 0 && !booked) problems.push(`the $${actual.toFixed(2)} expense line was not booked on the first attempt — NOT YET BOOKED: the platform re-books it automatically under the same key (do not book it by hand)`)
  await a.task(`Closing gift for ${a.deal.clientName} — ordered`, `Ordered from ${a.vendorName ?? "the vendor"}: provider order ${a.providerRef ?? "(no reference)"}, $${actual.toFixed(2)} charged${a.estimatedDelivery ? `, delivery expected ${a.estimatedDelivery}` : ""}. This task completes when the provider reports delivery.${problems.length ? ` NOT RECORDED: ${problems.join("; ")}.` : ""}`, "in_progress", "closing gift ordered")
  return { actual, recordError: problems.length ? `Ordered, but ${problems.join("; ")}.` : null }
}

/** ONE expense line per gift (and one refund line per refund), on the business_expenses ledger, attributed to the payor. */
async function bookGiftExpense(svc: Svc, a: { B: string; giftId: string; deal: GiftDeal; payor: ClosingGiftPolicyBody["payor"]; amount: number; description: string; key: string }): Promise<boolean> {
  if (!(Math.abs(a.amount) > 0)) return false
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const r = await withActionLedger<{ booked: boolean }>(
    { brokerageId: a.B, action: "finance.closing_gift_expense.book", actor: DEAL_COORDINATOR, reasonCode: "TRANSACTION_MILESTONE", subject: { type: "client_gift", id: a.giftId }, idempotencyKey: a.key, riskClass: "FINANCIAL", systemSource: "closing_gift_handoff", detail: { amount: a.amount, payor: a.payor } },
    async () => {
      const { error } = await svc.from("business_expenses").insert({
        brokerage_id: a.B, agent_id: a.payor === "agent" ? a.deal.agentId : null, team_id: a.payor === "team" ? a.deal.teamId : null,
        location_id: a.deal.officeId, amount: a.amount, category: "client_gifts", description: a.description, expense_date: todayYmd(),
      })
      if (error) throw new Error(`the gift expense was not booked: ${error.message}`)
      return { booked: true }
    },
    // A replay is the SAME line already booked (true). A REFUSED / unknown / in-flight claim booked nothing here — never read as a
    // booked line (157X1); the refusal is said, and the caller says the line is missing.
    { settle: (x) => (x.booked ? { status: "executed", outcome: "expense_booked", costUsd: a.amount > 0 ? a.amount : 0 } : { status: "failed", outcome: "not_booked" }),
      replay: (claim) => {
        if (claim.kind === "refused") console.error(`[closing-gift] expense NOT booked for ${a.giftId}: the action ledger refused it (${claim.error})`)
        return { booked: claim.kind === "replay" }
      } },
    { client: svc as never },
  ).catch((e: unknown) => { console.error(`[closing-gift] expense NOT booked for ${a.giftId}: ${(e as Error)?.message ?? e}`); return { booked: false } })
  return r.booked
}

// ── THE DETERMINISTIC RE-BOOK (wave 158, lane 158M — W157 §9 #13) ───────────────────────────────────────────────────
// Before: a gift expense line refused on its first attempt was REPORTED ("book it by hand") and never re-booked, so the books
// could miss a gift's cost — or, when a person did book it by hand and something later retried, count it twice. Now:
//   · the SAME idempotency key `closing-gift-expense:<gift>` is re-tried (the action ledger re-claims a FAILED key; an EXECUTED key
//     replays and inserts nothing) — so one gift is one line, however many times this runs;
//   · an earlier attempt whose outcome is UNKNOWN / still in flight, a key the ledger stopped after repeated failures, or a
//     client-gift line of the same amount that names no gift (a hand-booked line, the old instruction) → NOTHING is booked; ONE
//     review task on the deal asks a person to confirm (deduplicated by its own ledger key);
//   · a gift that commits no money (not ordered / not attested, or no cost) → not bookable, nothing written.
// Accountable: finance_manager (the books); the review task rides the deal desk (deal_coordinator's task list).

const BOOKABLE_GIFT_STATUSES = ["ordered", "confirmed", "shipped", "delivered", "purchased_attested"]

export type GiftExpenseReconcileOutcome =
  | { outcome: "already_booked" | "rebooked"; giftId: string; amountUsd: number; via: "ledger" | "named_line" | "rebook" }
  | { outcome: "held_for_review"; giftId: string; amountUsd: number; reason: string; reviewTaskOpened: boolean; /** Set when the action ledger refused to open the review: nothing was written and a person was NOT told. */ reviewRefused?: string }
  | { outcome: "not_bookable"; giftId: string; reason: string }
  | { outcome: "failed"; giftId: string; reason: string }

/** @proofSeam scripts/wave158-m-guard.ts calls reconcileClosingGiftExpense directly on fixture inputs; production caller in this file: sweepUnbookedClosingGiftExpenses. */
export async function reconcileClosingGiftExpense(svc: Svc, a: { brokerageId: string; giftId: string }): Promise<GiftExpenseReconcileOutcome> {
  const B = a.brokerageId, giftId = a.giftId
  const { data: g, error } = await svc.from("client_gifts").select("id, status, transaction_id, actual_cost, sent_at, created_at").eq("id", giftId).eq("brokerage_id", B).eq("source", CLOSING_GIFT_SOURCE).maybeSingle()
  if (error) return { outcome: "failed", giftId, reason: `the gift could not be read (${error.message})` }
  const gift = g as { id: string; status: string | null; transaction_id: string | null; actual_cost: number | null; sent_at: string | null; created_at: string | null } | null
  if (!gift) return { outcome: "not_bookable", giftId, reason: "no closing gift in this account has that id" }
  const amount = Math.round(Number(gift.actual_cost ?? 0) * 100) / 100
  if (!BOOKABLE_GIFT_STATUSES.includes(String(gift.status)) || !(amount > 0) || !gift.transaction_id) return { outcome: "not_bookable", giftId, reason: `the gift is ${String(gift.status ?? "unknown").replace(/_/g, " ")} with no committed cost — nothing to book` }
  const key = `closing-gift-expense:${giftId}`
  const { data: led, error: ledErr } = await svc.from("agent_action_ledger").select("status, attempts").eq("idempotency_key", key).eq("brokerage_id", B).maybeSingle()
  if (ledErr) return { outcome: "failed", giftId, reason: `the booking ledger could not be read (${ledErr.message}) — nothing was booked` }
  const ledger = led as { status?: string | null; attempts?: number | null } | null
  if (ledger?.status === "executed") return { outcome: "already_booked", giftId, amountUsd: amount, via: "ledger" }
  const review = (reason: string) => openGiftExpenseReview(svc, { B, T: gift.transaction_id as string, giftId, amount, reason })
  if (ledger?.status === "unknown" || ledger?.status === "proposed") return review(`an earlier booking attempt for this gift has no known outcome (${ledger.status}) — confirm on the account's expenses whether a $${amount.toFixed(2)} line for gift ${giftId} exists`)
  if (ledger?.status === "failed" && Number(ledger.attempts ?? 0) >= 3) return review(`booking this gift's $${amount.toFixed(2)} expense line failed ${ledger.attempts} times — the platform stopped retrying; book it once and record it`)
  const { data: lines, error: lErr } = await svc.from("business_expenses").select("id, description, amount, expense_date").eq("brokerage_id", B).eq("category", "client_gifts").eq("amount", amount)
  if (lErr) return { outcome: "failed", giftId, reason: `the account's expenses could not be read (${lErr.message}) — nothing was booked` }
  const rows = (lines ?? []) as Array<{ id: string; description: string | null; expense_date: string | null }>
  if (rows.some((r) => String(r.description ?? "").includes(`gift ${giftId}`))) return { outcome: "already_booked", giftId, amountUsd: amount, via: "named_line" }
  const orderDay = ymd(gift.sent_at) ?? ymd(gift.created_at)
  const hand = rows.find((r) => !/\(gift [^\s,)]+/i.test(String(r.description ?? "")) && (!orderDay || String(r.expense_date ?? "") >= orderDay))
  if (hand) return review(`a $${amount.toFixed(2)} client-gift expense line (${hand.id}, ${hand.expense_date ?? "undated"}) that names no gift may already be this gift's, booked by hand — confirm it; nothing was booked again`)
  const loaded = await loadClosingGiftPolicy(svc, B)
  if (!loaded.ok) return { outcome: "failed", giftId, reason: loaded.error }
  const d = await loadGiftDeal(svc, B, gift.transaction_id)
  if (!d.ok) return { outcome: "failed", giftId, reason: d.error }
  if (!d.deal) return { outcome: "not_bookable", giftId, reason: "the gift's deal is not in this account" }
  const policy = effectiveClosingGiftPolicy(loaded.policy, d.deal.officeId, d.deal.teamId)
  const booked = await bookGiftExpense(svc, { B, giftId, deal: d.deal, payor: policy.payor, amount, description: `Closing gift — re-booked after a refused first attempt (gift ${giftId}, deal ${gift.transaction_id})`, key })
  return booked ? { outcome: "rebooked", giftId, amountUsd: amount, via: "rebook" } : { outcome: "failed", giftId, reason: "the re-booking was refused again — the next sweep retries (the ledger stops after repeated failures and asks a person)" }
}

async function openGiftExpenseReview(svc: Svc, a: { B: string; T: string; giftId: string; amount: number; reason: string }): Promise<GiftExpenseReconcileOutcome> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const r = await withActionLedger<{ opened: boolean; refused?: string }>(
    { brokerageId: a.B, action: "finance.closing_gift_expense.review", actor: { type: "manager", managerKey: "finance_manager" }, reasonCode: "TRANSACTION_MILESTONE", reasonDetail: a.reason.slice(0, 500), subject: { type: "client_gift", id: a.giftId }, idempotencyKey: `closing-gift-expense-review:${a.giftId}`, riskClass: "LOW_RISK_WRITE", systemSource: "closing_gift_handoff", detail: { amount: a.amount, transaction_id: a.T } },
    async () => {
      const { data, error } = await svc.from("transaction_tasks").insert({
        transaction_id: a.T, brokerage_id: a.B, category: "closing_gift_expense_review", priority: "high", status: "pending", ai_generated: true,
        title: `Confirm the closing gift's $${a.amount.toFixed(2)} expense line`, description: `${a.reason}. Gift ${a.giftId}. Nothing was booked automatically, so the account's expenses cannot count it twice.`,
      }).select("id")
      if (error) throw new Error(`the review task was not written: ${error.message}`)
      return { opened: (data ?? []).length === 1 }
    },
    { settle: (x) => (x.opened ? { status: "executed", outcome: "review_opened" } : { status: "skipped", outcome: "no_row" }), 
      // A REFUSED claim is not a replay (wave 158, integration; action-evidence census II.2). A replay means an earlier run of
      // this gift's review key already settled — the task is open if that run executed. A refusal means the ledger could not
      // take the claim at all: no task exists and nobody was told, and the outcome says so instead of reading like "already done".
      replay: (claim) => (claim.kind === "refused" ? { opened: false, refused: claim.error } : { opened: claim.kind === "replay" && claim.entry.status === "executed" }) },
    { client: svc as never },
  ).catch((e: unknown) => { console.error(`[closing-gift] expense review not opened for ${a.giftId}: ${(e as Error)?.message ?? e}`); return { opened: false } })
  if ("refused" in r && r.refused) console.error(`[closing-gift] expense review REFUSED by the action ledger for ${a.giftId}: ${r.refused}`)
  return { outcome: "held_for_review", giftId: a.giftId, amountUsd: a.amount, reason: a.reason, reviewTaskOpened: r.opened, ...("refused" in r && r.refused ? { reviewRefused: r.refused } : {}) }
}

/**
 * The sweep (closing-orchestration cron): every closing gift that committed money in the window and whose booking key is not executed.
 *
 * THE WHOLE WINDOW IS WALKED, A PAGE AT A TIME (PR #52 review, 2026-12-03). Before: ONE unordered read of `limit` rows, and the
 * gifts already booked were set aside only afterwards — so once `limit` booked gifts filled that one page, an unbooked gift outside
 * it was never reached, on any run. Now the window is read in id order, each page starting after the last id of the one before (a
 * cursor, not an offset: a row touched mid-scan cannot push another out of view). A booked gift costs a place on a page and nothing
 * else. One run is bounded twice — pages read (`maxPages`) and re-books attempted (`maxAttempts`) — and a scan a bound ended early
 * SAYS so in `truncated`: "we stopped looking" is not "nothing was left". A refused read keeps the work already done and is reported.
 */
export async function sweepUnbookedClosingGiftExpenses(svc: Svc, opts: { limit?: number; sinceDays?: number; now?: Date; maxPages?: number; maxAttempts?: number } = {}): Promise<{ scanned: number; results: GiftExpenseReconcileOutcome[]; readRefused: string | null; truncated: string | null }> {
  const since = new Date((opts.now ?? new Date()).getTime() - (opts.sinceDays ?? 60) * 86_400_000).toISOString()
  const pageSize = Math.max(1, Math.floor(opts.limit ?? 200)), maxPages = Math.max(1, Math.floor(opts.maxPages ?? 25)), maxAttempts = Math.max(1, Math.floor(opts.maxAttempts ?? 200))
  const results: GiftExpenseReconcileOutcome[] = []
  let scanned = 0
  let after: string | null = null
  for (let page = 0; ; page++) {
    if (page >= maxPages) return { scanned, results, readRefused: null, truncated: `the scan stopped after ${maxPages} page(s) of ${pageSize} — any closing gift later in the window was not looked at this run` }
    const window = svc.from("client_gifts").select("id, brokerage_id, actual_cost").eq("source", CLOSING_GIFT_SOURCE).in("status", BOOKABLE_GIFT_STATUSES).gte("updated_at", since)
    // Named for what they are. `data` and `rows` are other tables' rows elsewhere in this file (a transaction_tasks insert, a
    // client_gifts read), and the vocabulary census tracks a name across the whole file: a shared name made it judge gift
    // statuses against the transaction_tasks CHECK (test:check-vocabulary) — the collision `dealRow` above records.
    const { data: giftPage, error: pageErr } = await (after ? window.gt("id", after) : window).order("id", { ascending: true }).limit(pageSize)
    if (pageErr) return { scanned, results, readRefused: pageErr.message, truncated: null }
    const pageGifts = (giftPage ?? []) as Array<{ id: string; brokerage_id: string; actual_cost: number | null }>
    if (pageGifts.length === 0) break
    after = pageGifts[pageGifts.length - 1].id
    const gifts = pageGifts.filter((x) => Number(x.actual_cost ?? 0) > 0)
    scanned += gifts.length
    if (gifts.length > 0) {
      const { data: done, error: dErr } = await svc.from("agent_action_ledger").select("idempotency_key").in("idempotency_key", gifts.map((x) => `closing-gift-expense:${x.id}`)).eq("status", "executed")
      if (dErr) return { scanned, results, readRefused: dErr.message, truncated: null }
      const booked = new Set(((done ?? []) as Array<{ idempotency_key: string }>).map((r) => r.idempotency_key))
      for (const x of gifts) {
        if (booked.has(`closing-gift-expense:${x.id}`)) continue
        if (results.length >= maxAttempts) return { scanned, results, readRefused: null, truncated: `${maxAttempts} unbooked closing gift(s) were worked this run and at least one more is waiting — the next run continues` }
        results.push(await reconcileClosingGiftExpense(svc, { brokerageId: x.brokerage_id, giftId: x.id }))
      }
    }
    if (pageGifts.length < pageSize) break
  }
  return { scanned, results, readRefused: null, truncated: null }
}

// ── PROVIDER EVENTS (delivery receipt, cancellation, return) ────────────────────────────────────────────────────────

/**
 * A provider status event for an order (the receipt a connected provider's webhook carries). ONCE per event id — a duplicate
 * delivery replays the receipt and changes nothing. `delivered` completes the deal task; `cancelled` / `returned` book the
 * refund as a negative expense line.
 */
export async function recordGiftProviderEvent(svc: Svc, a: { brokerageId: string; orderRef: string; eventId: string; status: "confirmed" | "shipped" | "delivered" | "cancelled" | "returned"; refundedUsd?: number | null; at?: string | null }): Promise<{ applied: boolean; giftId: string | null; error?: string }> {
  const B = a.brokerageId
  const { data: rows, error } = await svc.from("client_gifts").select("id, status, transaction_id, agent_id, contact_id").eq("brokerage_id", B).eq("tracking_number", a.orderRef).eq("source", CLOSING_GIFT_SOURCE).limit(1)
  if (error) return { applied: false, giftId: null, error: `the gift could not be read (${error.message})` }
  const g = ((rows ?? []) as Array<Record<string, any>>)[0]
  if (!g) return { applied: false, giftId: null, error: "no closing gift in this account carries that provider order" }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  // A duplicate delivery (a replay) changes nothing and is not an error. A REFUSED / in-flight / unknown claim applied nothing either,
  // but it is NOT a duplicate: it is said, so the webhook can answer non-2xx and the provider delivers it again (157X1).
  const notApplied: { why: string | null } = { why: null }
  const out = await withActionLedger<{ applied: boolean }>(
    { brokerageId: B, action: "reputation.closing_gift.provider_event", actor: { type: "system" }, subject: { type: "client_gift", id: g.id, ref: a.orderRef }, idempotencyKey: `gift-provider-event:${B}:${a.eventId}`, reasonCode: "SERVICE_NOTICE", riskClass: "LOW_RISK_WRITE", systemSource: "gift_provider_webhook", detail: { status: a.status, refunded_usd: a.refundedUsd ?? null } },
    async () => {
      const at = a.at ?? new Date().toISOString()
      const patch: Record<string, unknown> = { status: a.status, updated_at: new Date().toISOString() }
      if (a.status === "delivered") patch.delivered_at = at
      const { data: upd, error: uErr } = await svc.from("client_gifts").update(patch).eq("id", g.id).eq("brokerage_id", B).select("id")
      if (uErr || !upd || upd.length === 0) throw new Error(`the gift status was not recorded${uErr ? `: ${uErr.message}` : ""}`)
      if (g.transaction_id && (a.status === "delivered" || a.status === "cancelled" || a.status === "returned")) {
        const d = await loadGiftDeal(svc, B, g.transaction_id)
        if (d.ok && d.deal) {
          if ((a.status === "cancelled" || a.status === "returned") && (a.refundedUsd ?? 0) > 0) {
            await bookGiftExpense(svc, { B, giftId: g.id, deal: d.deal, payor: null, amount: -Math.abs(a.refundedUsd as number), description: `Closing gift refund — provider order ${a.orderRef} ${a.status} (gift ${g.id})`, key: `closing-gift-refund:${g.id}` }) // ONE refund line per gift (158M, T51): a webhook cancel after the deal-cancel refund replays it
          }
          await upsertClosingGiftTask(svc, {
            brokerageId: B, transactionId: g.transaction_id, dueDate: null, assignedUserId: await dealAssignee(svc, B, g.transaction_id),
            title: `Closing gift for ${d.deal.clientName} — ${a.status}`, description: `Provider order ${a.orderRef}: ${a.status} (${at}).${(a.refundedUsd ?? 0) > 0 ? ` Refunded $${Number(a.refundedUsd).toFixed(2)}.` : ""}`,
            status: a.status === "delivered" ? "completed" : a.status === "cancelled" ? "cancelled" : "pending", why: `provider event ${a.status}`,
          })
        }
      }
      return { applied: true }
    },
    { settle: (x) => (x.applied ? { status: "executed", outcome: a.status } : { status: "failed", outcome: "not_applied" }),
      replay: (claim) => {
        if (claim.kind === "refused") notApplied.why = `the provider event was not recorded: the action ledger refused it (${claim.error})`
        else if (claim.kind !== "replay") notApplied.why = `an earlier delivery of this provider event is still being recorded (${claim.kind}) — deliver it again later`
        return { applied: false }
      } },
    { client: svc as never },
  )
  return { applied: out.applied, giftId: g.id, ...(notApplied.why ? { error: notApplied.why } : {}) }
}

// ── A CANCELLED DEAL ─────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * The deal was marked lost (app/actions/transaction-stage-machine.ts markTransactionLost). Nothing further is ordered;
 * a pending review / held gift is cancelled; an ordered-but-unshipped gift is cancelled WITH the provider (refund booked);
 * one that cannot be cancelled is left open for a human with the reason. The deal task carries the evidence.
 */
export async function holdClosingGiftForCancelledDeal(svc: Svc, a: { brokerageId: string; transactionId: string; reason: string; actorUserId: string | null }): Promise<{ cancelled: number; needsHuman: number; error: string | null }> {
  const B = a.brokerageId, T = a.transactionId
  const { data: rows, error } = await svc.from("client_gifts").select("id, status, tracking_number, vendor_name, estimated_cost, actual_cost").eq("brokerage_id", B).eq("transaction_id", T).eq("source", CLOSING_GIFT_SOURCE)
  if (error) return { cancelled: 0, needsHuman: 0, error: `the deal's gifts could not be read (${error.message})` }
  let cancelled = 0, needsHuman = 0
  const notes: string[] = []
  const loaded = await loadClosingGiftPolicy(svc, B)
  const policy = loaded.ok ? loaded.policy : null
  for (const g of (rows ?? []) as Array<Record<string, any>>) {
    if (["cancelled", "returned", "delivered", "shipped", "purchased_attested"].includes(String(g.status))) { if (g.status !== "cancelled" && g.status !== "returned") { needsHuman++; notes.push(`Gift ${g.id} already ${String(g.status).replace(/_/g, " ")} — no automatic cancellation; return it with the vendor if it can be.`) } continue }
    if ((g.status === "ordered" || g.status === "confirmed") && g.tracking_number) {
      const vendorId = policy?.providerVendorId ?? null
      const adapter = vendorId ? await (await import("./gift-provider")).giftProviderFor({ id: vendorId, name: g.vendor_name ?? null, brokerageId: B }) : null
      const r = adapter && vendorId ? await adapter.cancelOrder({ brokerageId: B, vendorId, orderRef: g.tracking_number, reason: a.reason }) : { cancelled: false, refundedUsd: null, error: "no provider integration to cancel through" }
      if (!r.cancelled) { needsHuman++; notes.push(`Gift ${g.id} (order ${g.tracking_number}) could not be cancelled automatically: ${r.error ?? "provider refused"} — cancel it with ${g.vendor_name ?? "the vendor"}.`); continue }
      // The provider order IS cancelled; the record and the refund line are its evidence — each one that could not be written is said.
      const markedCancelled = await writeGiftRow(svc, B, g.id, { status: "cancelled", ai_reasoning: `Deal cancelled (${a.reason}); provider order ${g.tracking_number} cancelled.`, updated_at: new Date().toISOString() })
      const d = await loadGiftDeal(svc, B, T)
      const refundBooked = d.ok && d.deal && (r.refundedUsd ?? 0) > 0 ? await bookGiftExpense(svc, { B, giftId: g.id, deal: d.deal, payor: null, amount: -Math.abs(r.refundedUsd as number), description: `Closing gift refund — deal cancelled, provider order ${g.tracking_number} (gift ${g.id})`, key: `closing-gift-refund:${g.id}` }) : true
      if (!markedCancelled || !refundBooked) {
        needsHuman++
        notes.push(`Gift ${g.id}: provider order ${g.tracking_number} was cancelled${r.refundedUsd ? ` ($${Number(r.refundedUsd).toFixed(2)} refunded)` : ""}, but ${[!markedCancelled ? "the gift record could not be marked cancelled" : null, !refundBooked ? "the refund line was not booked" : null].filter(Boolean).join(" and ")} — correct it by hand.`)
        continue
      }
      cancelled++; notes.push(`Gift ${g.id}: provider order ${g.tracking_number} cancelled${r.refundedUsd ? `, $${Number(r.refundedUsd).toFixed(2)} refunded` : ""}.`)
      continue
    }
    if (g.status === "outcome_unknown" || g.status === "ordering") { needsHuman++; notes.push(`Gift ${g.id}: the provider outcome is unknown — confirm with the vendor and cancel if it was placed.`); continue }
    if (!(await writeGiftRow(svc, B, g.id, { status: "cancelled", ai_reasoning: `Deal cancelled (${a.reason}) before the gift was ordered — nothing was charged.`, updated_at: new Date().toISOString() }))) {
      needsHuman++; notes.push(`Gift ${g.id} (${g.status}) could not be marked cancelled — nothing was ordered or charged, but it still reads ${String(g.status).replace(/_/g, " ")}; cancel it by hand so no one approves it.`)
      continue
    }
    cancelled++; notes.push(`Gift ${g.id} (${g.status}) cancelled before ordering — nothing charged.`)
  }
  const t = await upsertClosingGiftTask(svc, {
    brokerageId: B, transactionId: T, dueDate: null, assignedUserId: await dealAssignee(svc, B, T),
    title: needsHuman > 0 ? "Closing gift — deal cancelled, follow up with the vendor" : "Closing gift — cancelled with the deal",
    description: [`The deal was cancelled (${a.reason}). No closing gift will be ordered.`, ...notes].join("\n"),
    status: needsHuman > 0 ? "pending" : "cancelled", why: "deal cancelled",
  })
  return { cancelled, needsHuman, error: t.error }
}

// ── A PURCHASE MADE OUTSIDE THE PLATFORM, ATTESTED BY THE PERSON WHO MADE IT (round 2) ───────────────────────────────

export type AttestedPurchaseOutcome =
  | { outcome: "booked"; giftId: string; amountUsd: number; replay: boolean }
  | { outcome: "needs_approval"; giftId: string; amountUsd: number; reason: string }
  | { outcome: "refused"; code: string; reason: string }

/**
 * A person on the deal desk attests they bought the closing gift outside the platform: vendor, actual cost, date, receipt,
 * who bought it. Counted against the SAME per-gift and period caps; within them it is booked ONCE to the expense ledger
 * (the same `closing-gift-expense:<gift>` key a provider order uses) and the deal task completes on THIS attestation — never
 * on a recommendation. Over a cap it waits for the policy's approver (approveAttestedGiftPurchase). Recorded twice → one line.
 * The caller has ALREADY gated the seat on the deal (decideDealDesk) and resolved the tenant from the session.
 */
export async function recordAttestedGiftPurchase(svc: Svc, a: {
  brokerageId: string; transactionId: string; attestedByUserId: string
  vendorName: string; actualCostUsd: number; purchasedOn: string; receiptRef: string
  /** Round 3: the receipt FILE, uploaded through the one deal-document writer (uploadClosingGiftReceipt) — the text is the fallback. */
  receiptDocumentId?: string | null
}): Promise<AttestedPurchaseOutcome> {
  const B = a.brokerageId, T = a.transactionId
  if (!a.attestedByUserId) return { outcome: "refused", code: "no_actor", reason: "No person to attest the purchase." }
  if (!String(a.vendorName ?? "").trim()) return { outcome: "refused", code: "no_vendor", reason: "Name the vendor you bought from." }
  if (!ymd(a.purchasedOn)) return { outcome: "refused", code: "no_date", reason: "Give the purchase date (YYYY-MM-DD)." }
  // The receipt: an uploaded file of THIS deal in THIS tenant (verified), else the text reference.
  let receipt = String(a.receiptRef ?? "").trim()
  if (a.receiptDocumentId) {
    const { data: doc, error: docErr } = await svc.from("documents").select("id").eq("id", a.receiptDocumentId).eq("brokerage_id", a.brokerageId).eq("transaction_id", a.transactionId).maybeSingle()
    if (docErr) return { outcome: "refused", code: "unreadable", reason: "The receipt file could not be checked — nothing was recorded." }
    if (!doc) return { outcome: "refused", code: "receipt_not_on_deal", reason: "That receipt file is not on this deal — upload it again from the deal." }
    receipt = `document ${a.receiptDocumentId}${receipt ? ` (${receipt})` : ""}`
  }
  if (!receipt) return { outcome: "refused", code: "no_receipt", reason: "Attach the receipt file, or type the order number / receipt link." }
  const amount = Math.round(Number(a.actualCostUsd) * 100) / 100
  const loaded = await loadClosingGiftPolicy(svc, B)
  if (!loaded.ok) return { outcome: "refused", code: "unreadable", reason: loaded.error }
  const d = await loadGiftDeal(svc, B, T)
  if (!d.ok) return { outcome: "refused", code: "unreadable", reason: d.error }
  if (!d.deal) return { outcome: "refused", code: "deal_not_found", reason: "That deal is not in your account." }
  const deal = d.deal
  if (!deal.recipientId) return { outcome: "refused", code: "no_recipient", reason: "No client is recorded on this deal." }
  const scope = closingGiftPolicyScope(loaded.policy, deal.officeId, deal.teamId)
  const policy = effectiveClosingGiftPolicy(loaded.policy, deal.officeId, deal.teamId)
  const { data: rows, error } = await svc.from("client_gifts").select("id, status")
    .eq("brokerage_id", B).eq("transaction_id", T).eq("contact_id", deal.recipientId).eq("source", CLOSING_GIFT_SOURCE).limit(1)
  if (error) return { outcome: "refused", code: "unreadable", reason: `the deal's gift record could not be read (${error.message})` }
  const row = ((rows ?? []) as Array<{ id: string; status: string | null }>)[0] ?? null
  if (row?.status === "purchased_attested") return { outcome: "booked", giftId: row.id, amountUsd: amount, replay: true }
  if (row?.status === "purchase_declined" || row?.status === "purchase_awaiting_approval") return { outcome: "refused", code: row.status, reason: row.status === "purchase_declined" ? "This purchase was already recorded and the brokerage declined to book it against the gift budget — talk to the gift approver." : "This purchase is already recorded and waiting for the gift approver." }
  if (row && ["ordering", "outcome_unknown", "ordered", "confirmed", "shipped", "delivered"].includes(String(row.status))) {
    return { outcome: "refused", code: "already_gifted", reason: `This deal's gift is already ${String(row.status).replace(/_/g, " ")} through the provider — no second purchase is recorded.` }
  }
  const spend = await periodSpend(svc, B, policy, deal, scope)
  if (!spend.ok) return { outcome: "refused", code: "unreadable", reason: spend.error }
  const decision = decideAttestedGiftPurchase({ policy, amountUsd: amount, periodSpentUsd: spend.spent, dealLost: deal.lost, approval: null })
  if (decision.verdict === "refuse") return { outcome: "refused", code: decision.code, reason: decision.reason }
  const evidence = `Attested purchase OUTSIDE the platform by ${a.attestedByUserId} on ${ymd(a.purchasedOn)}: ${a.vendorName.trim()}, $${amount.toFixed(2)}, receipt ${receipt}.`
  const patch = {
    brokerage_id: B, agent_id: deal.agentId, contact_id: deal.recipientId, transaction_id: T, occasion: "closing", source: CLOSING_GIFT_SOURCE,
    vendor_name: a.vendorName.trim(), actual_cost: amount, sent_at: ymd(a.purchasedOn), delivery_notes: evidence, updated_at: new Date().toISOString(),
    status: decision.verdict === "book" ? "purchased_attested" : "purchase_awaiting_approval",
  }
  const giftId = await writeGiftRow(svc, B, row?.id ?? null, row ? patch : { ...patch, gift_type: "closing_gift", gift_name: "Closing gift", gift_description: "Closing gift (bought outside the platform)" })
  if (!giftId) return { outcome: "refused", code: "not_written", reason: "The purchase could not be recorded — nothing was booked." }
  const assignee = await dealAssignee(svc, B, T)
  if (decision.verdict === "needs_approval") {
    await upsertClosingGiftTask(svc, { brokerageId: B, transactionId: T, dueDate: dueBeforeClosing(deal, null), assignedUserId: assignee, status: "pending", why: "attested purchase over the caps",
      title: `Closing gift for ${deal.clientName} — $${amount.toFixed(2)} purchase awaits the gift approver`, description: `${evidence}\n${decision.reason} Nothing is booked until it is approved.` })
    return { outcome: "needs_approval", giftId, amountUsd: amount, reason: decision.reason }
  }
  await bookAttested(svc, { B, T, deal, policy, giftId, amount, evidence, assignee })
  return { outcome: "booked", giftId, amountUsd: amount, replay: false }
}

async function bookAttested(svc: Svc, a: { B: string; T: string; deal: GiftDeal; policy: ClosingGiftPolicyBody; giftId: string; amount: number; evidence: string; assignee: string | null }) {
  const booked = await bookGiftExpense(svc, { B: a.B, giftId: a.giftId, deal: a.deal, payor: a.policy.payor, amount: a.amount, description: `Closing gift — ${a.evidence} (gift ${a.giftId}, deal ${a.T})`, key: `closing-gift-expense:${a.giftId}` })
  // WAVE 158 (158M, W157 §9 #13): a refused first booking was silent here. It is said on the task, and the sweep re-books it.
  await upsertClosingGiftTask(svc, { brokerageId: a.B, transactionId: a.T, dueDate: null, assignedUserId: a.assignee, status: "completed", why: "attested purchase recorded",
    title: `Closing gift for ${a.deal.clientName} — bought ($${a.amount.toFixed(2)})`,
    description: booked ? a.evidence : `${a.evidence}\nNOT YET BOOKED: the $${a.amount.toFixed(2)} expense line was refused on the first attempt — the platform re-books it automatically under the same key (do not book it by hand).` })
}

/** The policy's approver (or the principal) approves an attested purchase that went over a cap — at its exact amount. */
export async function approveAttestedGiftPurchase(svc: Svc, a: { brokerageId: string; giftId: string; approverUserId: string }): Promise<AttestedPurchaseOutcome> {
  const B = a.brokerageId
  const { data: g, error } = await svc.from("client_gifts").select("id, status, transaction_id, actual_cost, delivery_notes").eq("id", a.giftId).eq("brokerage_id", B).eq("source", CLOSING_GIFT_SOURCE).maybeSingle()
  if (error) return { outcome: "refused", code: "unreadable", reason: "The gift could not be read." }
  const gift = g as { id: string; status: string | null; transaction_id: string | null; actual_cost: number | null; delivery_notes: string | null } | null
  if (!gift || gift.status !== "purchase_awaiting_approval" || !gift.transaction_id) return { outcome: "refused", code: "not_awaiting", reason: "That purchase is not waiting for approval in your account." }
  const loaded = await loadClosingGiftPolicy(svc, B)
  if (!loaded.ok) return { outcome: "refused", code: "unreadable", reason: loaded.error }
  const d = await loadGiftDeal(svc, B, gift.transaction_id)
  if (!d.ok || !d.deal) return { outcome: "refused", code: "unreadable", reason: d.ok ? "The deal is gone." : d.error }
  const policy = effectiveClosingGiftPolicy(loaded.policy, d.deal.officeId, d.deal.teamId)
  const amount = Number(gift.actual_cost ?? 0)
  const decision = decideAttestedGiftPurchase({ policy, amountUsd: amount, periodSpentUsd: 0, dealLost: d.deal.lost,
    approval: { byAuthorizedApprover: await approverIsAuthorized(svc, B, policy, a.approverUserId), amountUsd: amount } })
  if (decision.verdict !== "book") return decision.verdict === "refuse" ? { outcome: "refused", code: decision.code, reason: decision.reason } : { outcome: "needs_approval", giftId: gift.id, amountUsd: amount, reason: decision.reason }
  const evidence = `${gift.delivery_notes ?? "Attested purchase."} Approved by ${a.approverUserId}.`
  const { data: upd, error: uErr } = await svc.from("client_gifts").update({ status: "purchased_attested", delivery_notes: evidence, updated_at: new Date().toISOString() })
    .eq("id", gift.id).eq("brokerage_id", B).eq("status", "purchase_awaiting_approval").select("id")
  if (uErr || !upd || upd.length === 0) return { outcome: "refused", code: "not_written", reason: "The approval was not recorded." }
  await bookAttested(svc, { B, T: gift.transaction_id, deal: d.deal, policy, giftId: gift.id, amount, evidence, assignee: await dealAssignee(svc, B, gift.transaction_id) })
  return { outcome: "booked", giftId: gift.id, amountUsd: amount, replay: false }
}

/**
 * Round 3: the approver DECLINES an over-cap attested purchase. The person already paid — so the record says exactly that: the
 * purchase stays recorded as made by them, the brokerage declined to book it against the closing-gift budget, nothing is booked
 * to the account's expenses, and the task tells them whom to talk to. A decision row records the decline.
 */
export async function declineAttestedGiftPurchase(svc: Svc, a: { brokerageId: string; giftId: string; declinedByUserId: string; reason: string | null }): Promise<{ ok: true } | { ok: false; error: string }> {
  const B = a.brokerageId
  const { data: g, error } = await svc.from("client_gifts").select("id, status, transaction_id, actual_cost, vendor_name, delivery_notes").eq("id", a.giftId).eq("brokerage_id", B).eq("source", CLOSING_GIFT_SOURCE).maybeSingle()
  if (error) return { ok: false, error: "The purchase could not be read." }
  const gift = g as { id: string; status: string | null; transaction_id: string | null; actual_cost: number | null; vendor_name: string | null; delivery_notes: string | null } | null
  if (!gift || gift.status !== "purchase_awaiting_approval" || !gift.transaction_id) return { ok: false, error: "That purchase is not waiting for approval in your account." }
  const amount = Number(gift.actual_cost ?? 0)
  const loaded = await loadClosingGiftPolicy(svc, B)
  const d = await loadGiftDeal(svc, B, gift.transaction_id)
  const contactWho = loaded.ok && loaded.policy.approverUserId ? "the account's gift approver" : "the account principal"
  const why = a.reason?.trim() ? ` Reason: ${a.reason.trim()}.` : ""
  const truth = `The $${amount.toFixed(2)} purchase from ${gift.vendor_name ?? "the vendor"} stays recorded as made by the person who bought it; the brokerage declined to book it against the closing-gift budget (declined by ${a.declinedByUserId}).${why} Nothing was booked to the account's expenses — talk to ${contactWho} about reimbursement.`
  const { data: upd, error: uErr } = await svc.from("client_gifts").update({ status: "purchase_declined", delivery_notes: `${gift.delivery_notes ?? ""} ${truth}`.trim(), updated_at: new Date().toISOString() })
    .eq("id", gift.id).eq("brokerage_id", B).eq("status", "purchase_awaiting_approval").select("id")
  if (uErr || !upd || upd.length === 0) return { ok: false, error: "The decline was not recorded." }
  const { recordNonAction } = await import("@/lib/kernel/action-ledger")
  await recordNonAction({
    brokerageId: B, domain: "reputation", decision: "do_nothing", actor: { type: "user", userId: a.declinedByUserId },
    subject: { type: "transaction", id: gift.transaction_id, ref: "closing_gift" }, policyKey: CLOSING_GIFT_POLICY_KEY, reasonCode: "TRANSACTION_MILESTONE",
    reasonDetail: truth.slice(0, 900), idempotencyKey: `closing-gift-purchase-declined:${B}:${gift.id}`, systemSource: "closing_gift_handoff",
    detail: { gift_id: gift.id, amount_usd: amount, code: "attested_purchase_declined" }, nextTrigger: { kind: "none" },
  }, { client: svc as never })
  if (d.ok && d.deal) {
    await upsertClosingGiftTask(svc, { brokerageId: B, transactionId: gift.transaction_id, dueDate: null, assignedUserId: await dealAssignee(svc, B, gift.transaction_id), status: "completed", why: "attested purchase declined for the budget",
      title: `Closing gift for ${d.deal.clientName} — bought; not booked to the gift budget`, description: truth })
  }
  return { ok: true }
}

/**
 * Round 3: the RECEIPT FILE for a closing-gift purchase, through THE ONE deal-document writer (lib/documents/deal-document-store.ts
 * storeDealDocument — the bucket and the path are built there from server-side facts; nothing in the request names either). The
 * caller (the deal page's upload route) resolved the session and ran the size gate; the seat must work THIS deal (decideDealDesk).
 */
export async function uploadClosingGiftReceipt(
  svc: Svc,
  actor: { userId: string; brokerageId: string; userType: string | null },
  input: { transactionId: string; file: { name: string; type: string; bytes: Uint8Array } },
  // THE ONE deal-document writer, HANDED IN by the upload door (wave 157 integration). This module is reached from every
  // milestone (lib/transactions/milestone-service.ts → onFinalWalkthroughScheduled); importing the writer here put the whole
  // upload / scan / offer-compliance pipeline (about twenty modules) into the graph of every page that reaches a milestone.
  // The type is the writer's own, so nothing else can be handed in its place.
  storeDealDocument: typeof TheOneDealDocumentWriter,
): Promise<{ ok: true; documentId: string } | { ok: false; status: number; error: string }> {
  const { decideDealDesk } = await import("@/lib/transactions/role-guard")
  const desk = await decideDealDesk({ userId: actor.userId, role: (actor.userType ?? "") as never, brokerageId: actor.brokerageId, transactionId: input.transactionId })
  if (!desk.allowed) return { ok: false, status: 403, error: desk.reason }
  const d = await loadGiftDeal(svc, actor.brokerageId, input.transactionId)
  if (!d.ok) return { ok: false, status: 500, error: d.error }
  if (!d.deal) return { ok: false, status: 404, error: "That deal is not on file for your account." }
  return storeDealDocument(svc, {
    brokerageId: actor.brokerageId, contactId: d.deal.recipientId, transactionId: input.transactionId, file: input.file,
    documentType: "closing_gift_receipt", uploadedBy: actor.userId, orphanReason: "closing_gift_receipt_sign_failed",
  })
}
