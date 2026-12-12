/**
 * Income Truth — action recommender.
 *
 * Given an agent's current gap to goal + their live pipeline state, produce a
 * ranked list of weekly actions whose combined estimated_gci_impact closes
 * the gap.
 *
 * The recommender is RULES-DRIVEN (not LLM) so the suggestions are
 * deterministic and explainable. Each rule fires when its preconditions match
 * the agent's actual data (no fabrication, no mock contacts):
 *
 *   1. Listing acquisition  — gap > $0 AND active_listing_count low for their target
 *   2. Conversion focus     — buyers in BUYER_TOUR_ELIGIBLE / BUYER_OFFER_ELIGIBLE
 *                             that haven't moved in 14+ days
 *   3. Negotiation close    — transactions in offer/negotiation stage near close date
 *   4. Reactivation         — sphere contacts (lifetime_customer_npv_scores)
 *                             with next_touchpoint_due ≤ 7d
 *   5. Referral ask         — closed deals in past 90d without referral_request_at
 *   6. Pricing correction   — active listings with days_on_market > 30 AND no recent
 *                             price drop
 *   7. Open house           — active listings with 0 showings in last 7d
 *   8. Sphere nurture       — gold/platinum NPV contacts not touched in 30+ days
 *
 * Each action gets:
 *   - estimated_gci_impact_cents — from THE ONE impact ladder (lib/finance/commission-leak-policy.ts impactFigure):
 *     the deal's recorded commission → its entered estimate → an entered percentage × price → the agent's own
 *     recorded history (median of OWN_HISTORY_MIN_DEALS+ closed deals, said as "based on your N closed deals") →
 *     otherwise 0, the column DEFAULT, which every reader shows as "Impact not estimated — no commission recorded".
 *     The basis sentence rides at the end of action_description (impactSentence) and storedImpact reads it back.
 *     TOMBSTONE (wave 159, lane 159C follow-up 3): the invented figures this replaced — an $8,000 fallback for a deal
 *     with nothing recorded, $6,000 / $4,000 "median GCI" per stalled buyer, a $3,500 "average referral GCI", list
 *     price × 2.5% for a stale listing, a $500 floor on the sphere slice, and gap ÷ $8,000 listings at $8,000 each.
 *   - confidence_score / impact_score / urgency_score (0–100)
 *   - priority_score = impact·0.4 + urgency·0.3 + confidence·0.2 + (100−effort_pct)·0.1
 *     RANKING NEVER READS THE DOLLARS: impact_score is each rule's fixed weight, so an action whose impact is not
 *     estimated ranks exactly where it would with a figure — unknown is neither 0-so-last nor a made-up number.
 *
 * Top N (default 5) are returned ranked by priority_score.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import type { GapAnalysisResult } from "./gap-analyzer"
import { loadCurrentLedger, topByValue } from "@/lib/lifetime-customer-npv/current"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { impactFigure, impactSentence, loadOwnCommissionHistory, OWN_HISTORY_MIN_DEALS, type CommissionFigure } from "@/lib/finance/commission-leak-policy"

export type ActionCategory =
  | "prospecting" | "listing_acquisition" | "referral_ask" | "conversion_focus"
  | "reactivation" | "negotiation_close" | "pricing_correction" | "sphere_nurture"
  | "open_house" | "marketing_push"

export interface RecommendedAction {
  action_rank:                number
  action_category:            ActionCategory
  action_title:               string
  action_description:         string
  contact_id:                 string | null
  transaction_id:             string | null
  listing_id:                 string | null
  /** 0 = not estimated (no figure on the ladder); the description's last sentence says which. */
  estimated_gci_impact_cents: number
  estimated_effort_hours:     number
  confidence_score:           number
  impact_score:               number
  urgency_score:              number
  priority_score:             number
  due_by:                     string | null
  /** Where the impact figure came from; null = not estimated. Not persisted (no column) — the sentence is. */
  impact_basis:               CommissionFigure["basis"] | null
}

/** The money half of an action: cents for the row (0 = not estimated) and the one basis sentence for its description. */
function priced(description: string, figure: CommissionFigure | null): Pick<RecommendedAction, "action_description" | "estimated_gci_impact_cents" | "impact_basis"> {
  return {
    action_description: `${description} ${impactSentence(figure)}`,
    estimated_gci_impact_cents: figure ? Math.round(figure.amount * 100) : 0,
    impact_basis: figure?.basis ?? null,
  }
}

function score(
  impact: number, urgency: number, confidence: number, effortHours: number,
): number {
  const effortPct = Math.min(100, (effortHours / 4) * 100)  // 4h = 100% effort
  return Math.round(
    (impact * 0.4 + urgency * 0.3 + confidence * 0.2 + (100 - effortPct) * 0.1) * 100
  ) / 100
}

function nextSundayISO(asOf: number = Date.now()): string {
  const d = new Date(asOf)
  const daysUntilSunday = (7 - d.getUTCDay()) % 7 || 7
  d.setUTCDate(d.getUTCDate() + daysUntilSunday)
  d.setUTCHours(23, 59, 0, 0)
  return d.toISOString()
}

export async function recommendActionsForAgent(params: {
  /** agents.id — what contacts/transactions/listings.agent_id reference. */
  agentId:      string
  /**
   * users.id — retained on the CONTRACT, not used for the NPV ledger any more.
   *
   * History: lifetime_customer_npv_scores.agent_id used to FK users(id) while
   * every other table this recommender reads FK'd agents(id), so Rule 4 filtered
   * the ledger with the wrong class and the sphere-nurture action never once
   * reached an agent's queue. m366 re-pointed that column at agents(id) and the
   * writer (lib/lifetime-customer-npv/scorer.ts) now files contacts.agent_id, so
   * reader and writer are both agents-class and the filter below uses agentId.
   *
   * The param stays because it is a genuine users id the caller already has and
   * downstream users-class work may need; it is not a second spelling of agentId.
   */
  agentUserId:  string
  brokerageId:  string
  gap:          GapAnalysisResult
  maxActions?:  number
  /** The clock (tests pin it); defaults to now. */
  asOf?:        Date
}): Promise<RecommendedAction[]> {
  const svc = createServiceClient()
  const candidates: RecommendedAction[] = []
  const gapDollars = Math.max(0, Math.floor((params.gap.gap_to_goal_cents ?? 0) / 100))
  const hasGap = gapDollars > 0
  const now = (params.asOf ?? new Date()).getTime()
  const sunday = nextSundayISO(now)

  // The agent's OWN recorded history (rung 4 of the ladder) — this seat's agent, this tenant, closed deals with a
  // recorded commission; null below OWN_HISTORY_MIN_DEALS. Read once, used by every rule with no figure of its own.
  const history = await loadOwnCommissionHistory(svc, { agentId: params.agentId, brokerageId: params.brokerageId })

  // ── Rule 2: Conversion focus — stale tour-eligible / offer-eligible buyers ──
  const { data: staleBuyers } = await svc
    .from("contacts")
    .select("id, first_name, last_name, buyer_stage, updated_at")
    .eq("agent_id", params.agentId)
    .in("buyer_stage", ["BUYER_TOUR_ELIGIBLE", "BUYER_OFFER_ELIGIBLE", "BUYER_TOURING"])
    .order("updated_at", { ascending: true })
    .limit(10)

  for (const b of staleBuyers ?? []) {
    const last = new Date(b.updated_at ?? now).getTime()
    const daysIdle = (now - last) / 86_400_000
    if (daysIdle < 14) continue
    // A buyer has no deal yet: the only honest figure is the agent's own history, else none.
    candidates.push({
      action_rank: 0,
      action_category: "conversion_focus",
      action_title: `Re-engage ${b.first_name ?? "buyer"} ${b.last_name ?? ""} — ${Math.round(daysIdle)}d idle in ${b.buyer_stage}`,
      ...priced(`Buyer stalled at ${b.buyer_stage}. Call + offer 3-property comparison, or escalate to financial verification.`, impactFigure(null, history)),
      contact_id: b.id, transaction_id: null, listing_id: null,
      estimated_effort_hours: 0.5,
      confidence_score: 65, impact_score: 75, urgency_score: Math.min(100, 50 + Math.round(daysIdle)),
      priority_score: 0,
      due_by: sunday,
    })
  }

  // ── Rule 3: Negotiation close — transactions in offer/negotiation near close ──
  const { data: hotTx } = await svc
    .from("transactions")
    .select("id, property_address, stage, status, estimated_close_date, purchase_price, commission_amount, estimated_commission, commission_percentage")
    .eq("agent_id", params.agentId)
    // Tenant-pinned: this deal's own entered figures price the action (money shown to an agent is their own).
    .eq("brokerage_id", params.brokerageId)
    // THE ONE VOCABULARY (§6, lib/transactions/transaction-status.ts). This hand-rolled
    // ["active","under_contract"] missed "pending" and "clear_to_close" — a deal past
    // under_contract is CLOSER to close, not out of scope for a "drive to close" nudge,
    // and it was silently excluded from this recommender the whole time.
    .in("status", [...TRANSACTION_STATUSES_OPEN])
    .not("estimated_close_date", "is", null)
    .order("estimated_close_date", { ascending: true })
    .limit(10)

  for (const tx of hotTx ?? []) {
    const closeDays = (new Date(tx.estimated_close_date).getTime() - now) / 86_400_000
    if (closeDays < -7 || closeDays > 60) continue
    const figure = impactFigure({
      commission_amount: tx.commission_amount,
      estimated_commission: (tx as any).estimated_commission,
      commission_percent: (tx as any).commission_percentage,
      price: tx.purchase_price,
    }, history)
    candidates.push({
      action_rank: 0,
      action_category: "negotiation_close",
      action_title: `Drive ${tx.property_address ?? "deal"} to close — ${Math.round(closeDays)}d to estimated close`,
      ...priced(`Verify financing cleared, schedule final walkthrough, confirm closing-doc receipt with title.`, figure),
      contact_id: null, transaction_id: tx.id, listing_id: null,
      estimated_effort_hours: 1.0,
      confidence_score: 85, impact_score: 90,
      urgency_score: closeDays < 14 ? 95 : 70,
      priority_score: 0,
      due_by: closeDays < 7 ? new Date(now + 24*3600*1000).toISOString() : sunday,
    })
  }

  // ── Rule 4: Reactivation — sphere with next_touchpoint_due ≤ 7d ──
  // lifetime_customer_npv_scores is an APPEND-ONLY LEDGER (scoreContactNpv
  // inserts a row per run and keeps previous_score/score_delta). This used to
  // read it with `.order("npv_dollars", desc).limit(10)`, which ranks HISTORY as
  // if it were state: the same contact appeared once per historical row, each
  // was selected at their PEAK npv_dollars rather than their current standing —
  // carrying that stale figure into estimated_gci_impact_cents below — and one
  // well-scored contact's history could consume the whole 10-row budget, hiding
  // every other client actually due. The three sibling readers each hand-rolled
  // the newest-per-contact rule; loadCurrentLedger is now the single copy.
  // Ranked by the STORED value (topByValue reads it through storedNpvValue): a contact with no value estimated ranks
  // after every priced one, by relationship score — said in lib/lifetime-customer-npv/current.ts, never read as $0.
  const dueSphere = await loadCurrentLedger<{
    contact_id: string; npv_dollars: number | null; npv_score: number | null; signals: unknown; tier: string | null
    recommended_action: string | null; recommended_cadence: string | null
    next_touchpoint_due: string | null
  }>(svc, {
    // Matches the class scoreContactNpv writes. Since m366 that is an AGENTS
    // id: lifetime_customer_npv_scores.agent_id FKs agents(id), so filtering by
    // the users id matched nothing and Rule 4 silently produced no sphere
    // actions at all.
    agentId: params.agentId,
    brokerageId: params.brokerageId,
    dueOnOrBefore: new Date(now + 7 * 86_400_000).toISOString().slice(0, 10),
    tiers: ["platinum", "gold", "silver"],
  }).then((rows) => topByValue(rows, 10))

  for (const s of dueSphere) {
    // A sphere touch is not a deal, and the contact's 5-year lifetime value (priced only from the agent's own recorded
    // commissions since lane 159C follow-up 4, else not estimated) is not what this week's touch earns: no figure
    // here, in words. The tier still orders the candidates and sets impact_score, so the action ranks as before.
    candidates.push({
      action_rank: 0,
      action_category: "sphere_nurture",
      action_title: `${s.tier?.toUpperCase()} sphere: ${s.recommended_action ?? "check-in"}`,
      ...priced(`Cadence: ${s.recommended_cadence ?? "weekly"}.`, null),
      contact_id: s.contact_id, transaction_id: null, listing_id: null,
      estimated_effort_hours: 0.25,
      confidence_score: 70, impact_score: s.tier === "platinum" ? 85 : 60,
      urgency_score: 80,
      priority_score: 0,
      due_by: sunday,
    })
  }

  // ── Rule 5: Referral ask — recent closes without referral_request ──
  const ninetyDaysAgo = new Date(now - 90 * 86_400_000).toISOString()
  const { data: recentCloses } = await svc
    .from("transactions")
    .select("id, property_address, close_date, commission_amount, contact_id")
    .eq("agent_id", params.agentId)
    .eq("brokerage_id", params.brokerageId)
    .in("status", ["closed"])
    .gte("close_date", ninetyDaysAgo)
    .order("close_date", { ascending: false })
    .limit(10)

  for (const tx of recentCloses ?? []) {
    // The referred client has no deal yet: the agent's own history ("one more deal like yours"), else none.
    candidates.push({
      action_rank: 0,
      action_category: "referral_ask",
      action_title: `Ask for referral — ${tx.property_address ?? "recent closing"}`,
      ...priced(`Client closed within 90d. Send personal thank-you + 3-name referral ask via Them-First template.`, impactFigure(null, history)),
      contact_id: (tx as any).contact_id ?? null, transaction_id: tx.id, listing_id: null,
      estimated_effort_hours: 0.25,
      confidence_score: 55, impact_score: 70, urgency_score: 60,
      priority_score: 0,
      due_by: sunday,
    })
  }

  // ── Rule 6: Pricing correction — listings with DOM > 30 + no recent drop ──
  // Tenant-pinned (the session's brokerage) because the listing's ENTERED commission rate prices the action.
  const { data: staleListings } = await svc
    .from("listings")
    .select("id, address, list_price, commission_rate, go_live_date, last_price_change_at, status, brokerage_id")
    .eq("agent_id", params.agentId)
    .eq("brokerage_id", params.brokerageId)
    .eq("status", "active")
    .not("go_live_date", "is", null)
    .limit(20)

  for (const l of staleListings ?? []) {
    const dom = (now - new Date((l as any).go_live_date).getTime()) / 86_400_000
    const lastDrop = (l as any).last_price_change_at
      ? (now - new Date((l as any).last_price_change_at).getTime()) / 86_400_000
      : 999
    if (dom < 30 || lastDrop < 14) continue
    // The listing's entered rate (listings.commission_rate is a percent) × its list price, else the agent's history.
    const figure = impactFigure({ commission_percent: (l as any).commission_rate, price: l.list_price }, history)
    candidates.push({
      action_rank: 0,
      action_category: "pricing_correction",
      action_title: `Price reduction conversation — ${l.address} (${Math.round(dom)}d DOM)`,
      ...priced(`Listing stale. Pull comps, draft CMA, schedule seller price-strategy call.`, figure),
      contact_id: null, transaction_id: null, listing_id: l.id,
      estimated_effort_hours: 1.5,
      confidence_score: 60, impact_score: 80, urgency_score: Math.min(100, 40 + Math.round(dom / 2)),
      priority_score: 0,
      due_by: sunday,
    })
  }

  // ── Rule 1: Listing acquisition (gap-driven prospecting prompt) ──
  // Always fires when there's a gap. How many listings close it is counted ONLY from the agent's own history (the
  // median of their recorded closed deals); without enough history the action still fires and says it cannot count.
  if (hasGap) {
    const perDeal = history && history.amount > 0 ? history : null
    const listingsNeeded = perDeal ? Math.max(1, Math.ceil(gapDollars / perDeal.amount)) : null
    const figure: CommissionFigure | null = perDeal && listingsNeeded
      ? { ...perDeal, amount: Math.min(gapDollars, listingsNeeded * perDeal.amount) }
      : null
    candidates.push({
      action_rank: 0,
      action_category: "listing_acquisition",
      action_title: listingsNeeded
        ? `Win ${listingsNeeded} new listing${listingsNeeded > 1 ? "s" : ""} to close $${gapDollars.toLocaleString()} gap`
        : `Win new listings to close $${gapDollars.toLocaleString()} gap`,
      ...priced(listingsNeeded && perDeal
        ? `Call past clients, FSBOs, expired listings in your farm area. ${listingsNeeded} listing${listingsNeeded > 1 ? "s" : ""} at your middle recorded commission of $${Math.round(perDeal.amount).toLocaleString()} each close the gap.`
        : `Call past clients, FSBOs, expired listings in your farm area. How many listings close the gap is not counted — fewer than ${OWN_HISTORY_MIN_DEALS} of your closed deals have a commission recorded.`,
        figure),
      contact_id: null, transaction_id: null, listing_id: null,
      estimated_effort_hours: 3.0,
      confidence_score: 50, impact_score: 95, urgency_score: 65,
      priority_score: 0,
      due_by: sunday,
    })
  }

  // ── Compute priority_score and rank ──
  for (const c of candidates) {
    c.priority_score = score(c.impact_score, c.urgency_score, c.confidence_score, c.estimated_effort_hours)
  }
  candidates.sort((a, b) => b.priority_score - a.priority_score)

  const max = params.maxActions ?? 5
  return candidates.slice(0, max).map((c, i) => ({ ...c, action_rank: i + 1 }))
}
