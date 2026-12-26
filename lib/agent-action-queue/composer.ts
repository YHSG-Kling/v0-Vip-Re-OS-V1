/**
 * Agent Action Queue Composer — Sprint 6.
 *
 * The kernel's morning ranking. Every actionable signal the agent has
 * accumulated across the system gets normalized into a single queue
 * scored by:
 *
 *   priority = impact·0.4 + urgency·0.3 + confidence·0.2 + effort·0.1
 *
 * Each component is 0–100. Higher priority = surface higher.
 *
 * Sources (live, all RLS-gated by brokerage):
 *
 *   1. portal_event_stream         — open agent_action_required rows
 *      from the live event stream (Sprint 5)
 *   2. proactive_interventions     — open deal-health interventions
 *      (Deal Health Radar)
 *   3. listing_health_interventions— open listing-health interventions
 *      (Listing Health Radar)
 *   4. lifetime_customer_npv_scores— contacts whose next_touchpoint_due
 *      is within the next 7 days (NPV Ranker — Sprint 3)
 *
 * Brokerage Intelligence "adopt this pattern" insights and Income
 * Forecast deltas are strategic, not per-item actionable, and live on
 * their own widgets — keep the queue tight.
 *
 * Composition is on-the-fly (no snapshot table). Each agent has ≤ ~100
 * items max in practice, and freshness > caching. Dispositions go
 * through the existing dispositionPortalEventAction (Sprint 5) for the
 * portal_event_stream rows; for the other sources the queue links to
 * the canonical surface to resolve (intervention panel, contact CRM).
 */

import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { createServiceClient } from "@/lib/supabase/service"
import { readListingPrivateTerms } from "@/lib/auth/agent-work-oversight"
import { latestByContact } from "@/lib/lifetime-customer-npv/current"
import { daysBetween as dateDaysBetween } from "@/lib/format/dates"
import { clamp as mathClamp } from "@/lib/format/math"
import {
  impactFigure, impactBasisWords, loadOwnCommissionHistory, storedImpact, IMPACT_NOT_ESTIMATED,
  type CommissionFigure, type DealCommissionFacts,
} from "@/lib/finance/commission-leak-policy"

// ─── Types ────────────────────────────────────────────────────────────────

export type ActionSource =
  | "portal_event"
  | "deal_health"
  | "listing_health"
  | "lifetime_npv"
  | "negotiation_strategy"
  | "income_gap"
  | "client_decision"

export type ActionSeverity = "low" | "medium" | "high" | "critical" | "celebration"

export interface AgentActionItem {
  /** Source-scoped UUID (portal_event_stream.id / proactive_interventions.id / etc.) */
  id:                  string
  source:              ActionSource
  /** Label the agent reads first (5–8 words). */
  title:               string
  /** Optional supporting context (1 sentence). */
  detail:              string | null
  /** UUIDs the queue card can deep-link with. */
  contactId:           string | null
  contactName:         string | null
  transactionId:       string | null
  listingId:           string | null
  /** $ impact attribution (rounded). NULL when not quantifiable. Every commission-based figure comes from THE ONE
   *  ladder (lib/finance/commission-leak-policy.ts impactFigure) — never an assumed rate. */
  impactDollars:       number | null
  /** The words beside the figure: its basis ("based on your 4 closed deals"), or IMPACT_NOT_ESTIMATED when a
   *  commission-based figure has nothing to stand on. Absent where money is not this item's kind of impact. */
  impactNote?:         string | null
  /** Severity from the source row. */
  severity:            ActionSeverity
  /** Computed urgency score 0–100. */
  urgencyScore:        number
  /** Computed impact score 0–100. */
  impactScore:         number
  /** Computed confidence score 0–100. */
  confidenceScore:     number
  /** Computed effort score 0–100 (HIGHER = less effort to clear). */
  effortScore:         number
  /** Final priority score 0–100. */
  priority:            number
  /** ISO datetime of when this surfaced (drives "n days ago" badge). */
  surfacedAt:          string
  /** Whether dispositionPortalEventAction can handle this directly. */
  hasInlineDisposition: boolean
  /** Deep-link to the surface that resolves this (when no inline disposition). */
  resolveHref:         string | null
}

// ─── Scoring helpers ──────────────────────────────────────────────────────

const SEVERITY_URGENCY: Record<ActionSeverity, number> = {
  critical:    100,
  high:        80,
  medium:      55,
  low:         30,
  celebration: 25,
}

/** The words for a severity-weighted figure: WHICH share of WHOSE commission it is — so "$9k" never sits beside "the commission
 *  estimate entered on this deal" while every other card gives that deal its whole $13,380 (wave 159 round QZ, lane FR-A) — and
 *  WHERE the share comes from: the finding's severity (severityImpactMultiplier), said beside it, so "70%" is never read as the
 *  deal's health score or a probability (pass 9, lane XA — the review: "70% of $13,380 at risk" beside "67 At Risk"). */
function atRiskNote(full: number, sev: ActionSeverity, basis: string | null | undefined): string {
  return `${Math.round(severityImpactMultiplier(sev) * 100)}% of $${Math.round(full).toLocaleString("en-US")} at risk (${sev}-severity finding) — ${basis ?? ""}`.replace(/ — $/, "")
}

function severityImpactMultiplier(s: ActionSeverity): number {
  return s === "critical" ? 1.0
       : s === "high"     ? 0.7
       : s === "medium"   ? 0.4
       : s === "low"      ? 0.2
       : 0.1
}

// TOMBSTONE (§1.1, 2026-09-08): the day-diff arithmetic lived here; survivor
// lib/format/dates.ts:daysBetween. The 9999 "unknown" sentinel and the
// round-to-nearest-day rule are this queue's own ranking policy, not shared
// date math, so they stay as a thin wrapper around the survivor.
function daysBetween(from: string | null, to: Date = new Date()): number {
  if (!from) return 9999
  return dateDaysBetween(from, to, { round: "round" })
}

// TOMBSTONE (§1.1, 2026-09-08): the clamp arithmetic lived here; survivor
// lib/format/math.ts:clamp. The 0–100 defaults are this queue's own score
// range, not shared math, so they stay as a thin wrapper around the survivor.
function clamp(n: number, lo = 0, hi = 100): number {
  return mathClamp(n, lo, hi)
}

function dollarsToImpact(n: number): number {
  // log-scale $ → 0..100. $0=0, $1k=14, $10k=28, $100k=42, $1M=56
  if (n <= 0) return 0
  return clamp(Math.log10(Math.max(n, 1)) * 14, 0, 100)
}

function ageToUrgency(daysAgo: number): number {
  // Newer = more urgent. >7d ago drops fast.
  if (daysAgo <= 0) return 100
  if (daysAgo <= 1) return 90
  if (daysAgo <= 3) return 75
  if (daysAgo <= 7) return 60
  if (daysAgo <= 14) return 40
  return 20
}

function dueInUrgency(daysFromNow: number): number {
  // Overdue or due today = max; future drops off
  if (daysFromNow <= 0) return 100
  if (daysFromNow <= 1) return 90
  if (daysFromNow <= 3) return 75
  if (daysFromNow <= 7) return 55
  if (daysFromNow <= 14) return 30
  return 15
}

function computePriority(item: Pick<AgentActionItem,
  "impactScore" | "urgencyScore" | "confidenceScore" | "effortScore">): number {
  return Math.round(
    item.impactScore     * 0.4 +
    item.urgencyScore    * 0.3 +
    item.confidenceScore * 0.2 +
    item.effortScore     * 0.1
  )
}

// ─── Source fetchers ──────────────────────────────────────────────────────

interface FetchInput {
  /** users.id — for the columns that genuinely key off auth identity
   *  (portal_event_stream.agent_user_id, negotiation strategies). */
  agentUserId: string
  /** agents.id — every `agent_id` column this composer reads now FKs
   *  agents(id). Resolved once by the caller from the users id and passed in.
   *  null = the user has no agents row, so every agents-keyed source is an
   *  empty set (never a users-id fallback, which matched nothing anyway). */
  agentsId:    string | null
  brokerageId: string
  limit?:      number
  /** The agent's OWN recorded history (rung 4 of the impact ladder), read once per compose; null = not enough. */
  history?:    CommissionFigure | null
}

/** The money half of an item from the ladder: dollars (null = not estimated) and the words that go beside them. */
function ladder(deal: DealCommissionFacts | null, history: CommissionFigure | null | undefined): { figure: CommissionFigure | null; note: string } {
  const figure = impactFigure(deal, history)
  return { figure, note: figure ? impactBasisWords(figure) : IMPACT_NOT_ESTIMATED }
}

/** The facts a transactions row carries for the ladder (commission_amount is DEFAULT 0 = nothing recorded). */
const TXN_LADDER_COLUMNS = "estimated_commission, commission_amount, commission_percentage, purchase_price"
function txnFacts(t: { commission_amount?: unknown; estimated_commission?: unknown; commission_percentage?: unknown; purchase_price?: unknown }): DealCommissionFacts {
  return { commission_amount: t.commission_amount, estimated_commission: t.estimated_commission, commission_percent: t.commission_percentage, price: t.purchase_price }
}

async function fetchPortalEventActions(
  supabase: SupabaseClient,
  input: FetchInput,
): Promise<AgentActionItem[]> {
  const { data } = await supabase
    .from("portal_event_stream")
    .select("id, contact_id, transaction_id, listing_id, event_type, agent_copy, agent_action_label, severity, occurred_at")
    .eq("agent_action_required", true)
    .eq("agent_action_status", "open")
    .eq("brokerage_id", input.brokerageId)
    .order("occurred_at", { ascending: false })
    .limit(input.limit ?? 30)

  const rows = (data ?? []) as Array<{
    id: string; contact_id: string; transaction_id: string | null; listing_id: string | null;
    event_type: string; agent_copy: string; agent_action_label: string | null;
    severity: ActionSeverity; occurred_at: string
  }>

  if (rows.length === 0) return []

  const contactNames = await hydrateContactNames(supabase, rows.map((r) => r.contact_id))
  const txnImpacts   = await hydrateTransactionImpacts(supabase, rows.map((r) => r.transaction_id), input)
  return rows.map((r) => {
    const sev = r.severity
    const ageDays = daysBetween(r.occurred_at)
    const priced = r.transaction_id ? txnImpacts.get(r.transaction_id) ?? null : null
    const impactDollars = priced?.figure ? Math.round(priced.figure.amount) : null
    const item: AgentActionItem = {
      id:                   r.id,
      source:               "portal_event",
      title:                r.agent_action_label ?? r.agent_copy.slice(0, 70),
      detail:               r.agent_action_label ? r.agent_copy : null,
      contactId:            r.contact_id,
      contactName:          contactNames.get(r.contact_id) ?? null,
      transactionId:        r.transaction_id,
      listingId:            r.listing_id,
      impactDollars,
      // A deal-linked event says where its figure came from, or that it has none; a deal this agent does not own is
      // never priced here (their money only), so its event carries no money at all.
      impactNote:           priced?.note ?? null,
      severity:             sev,
      urgencyScore:         clamp(SEVERITY_URGENCY[sev] * 0.6 + ageToUrgency(ageDays) * 0.4),
      impactScore:          impactDollars != null
                              ? clamp(dollarsToImpact(impactDollars) * (severityImpactMultiplier(sev) + 0.3))
                              : SEVERITY_URGENCY[sev] * 0.6,
      confidenceScore:      90,   // direct kernel event — high confidence
      effortScore:          90,   // 3-way disposition is 1 click
      priority:             0,
      surfacedAt:           r.occurred_at,
      hasInlineDisposition: true,
      resolveHref:          null,
    }
    item.priority = computePriority(item)
    return item
  })
}

async function fetchDealHealthActions(
  supabase: SupabaseClient,
  input: FetchInput,
): Promise<AgentActionItem[]> {
  const { data } = await supabase
    .from("proactive_interventions")
    .select("id, transaction_id, issue_detected, severity, ai_recommendation, created_at")
    .eq("resolved", false)
    .eq("brokerage_id", input.brokerageId)
    .order("created_at", { ascending: false })
    .limit(input.limit ?? 20)

  const rows = (data ?? []) as Array<{
    id: string; transaction_id: string | null; issue_detected: string;
    severity: ActionSeverity; ai_recommendation: string | null; created_at: string
  }>
  if (rows.length === 0) return []

  // Filter to interventions where the agent owns the transaction.
  // transactions.agent_id FK → agents(id), not users(id) — so we must
  // use agentsId (resolved by getAgentActionQueue) for the equality.
  // When agentsId is null (caller has no agents row) we skip the deal-
  // health source entirely.
  if (!input.agentsId) return []
  const txnIds = rows.map((r) => r.transaction_id).filter(Boolean) as string[]
  const { data: txns } = await supabase
    .from("transactions")
    .select(`id, agent_id, contact_id, property_address, ${TXN_LADDER_COLUMNS}`)
    .in("id", txnIds)
    .eq("agent_id", input.agentsId)

  // THE LADDER (wave 159, lane 159C follow-up 3). TOMBSTONE: `commission_amount ?? estimated_commission ?? 0` never
  // reached the estimate — commission_amount is DEFAULT 0, and 0 is not nullish — so a deal with only an estimate was
  // priced $0 and its at-risk item sank to impact 0 without a word.
  const txnInfo = new Map<string, { contactId: string | null; address: string | null; priced: ReturnType<typeof ladder> }>()
  for (const t of (txns ?? []) as Array<{ id: string; contact_id: string | null; property_address: string | null; estimated_commission: number | null; commission_amount: number | null; commission_percentage: number | null; purchase_price: number | null }>) {
    txnInfo.set(t.id, {
      contactId: t.contact_id,
      address:   t.property_address,
      priced:    ladder(txnFacts(t), input.history),
    })
  }
  const contactIds = Array.from(txnInfo.values()).map((v) => v.contactId).filter(Boolean) as string[]
  const contactNames = await hydrateContactNames(supabase, contactIds)

  const out: AgentActionItem[] = []
  for (const r of rows) {
    if (!r.transaction_id || !txnInfo.has(r.transaction_id)) continue
    const info = txnInfo.get(r.transaction_id)!
    const sev = r.severity
    const ageDays = daysBetween(r.created_at)
    // For at-risk deals the impact is what's PROTECTED — full commission ×
    // severity-failure-likelihood. Higher severity = more $ literally at risk.
    // No figure on the ladder → no dollars, the words say so, and the impact score falls back to severity EXPLICITLY
    // (the same rule the listing-health source uses) instead of a silent 0 that sank the item.
    const atRiskGci = info.priced.figure ? info.priced.figure.amount * severityImpactMultiplier(sev) : null
    const item: AgentActionItem = {
      id:                   r.id,
      source:               "deal_health",
      title:                r.issue_detected.slice(0, 80),
      detail:               r.ai_recommendation,
      contactId:            info.contactId,
      contactName:          info.contactId ? (contactNames.get(info.contactId) ?? null) : null,
      transactionId:        r.transaction_id,
      listingId:            null,
      impactDollars:        atRiskGci != null ? Math.round(atRiskGci) : null,
      impactNote:           info.priced.figure ? atRiskNote(info.priced.figure.amount, sev, info.priced.note) : info.priced.note,
      severity:             sev,
      urgencyScore:         clamp(SEVERITY_URGENCY[sev] * 0.7 + ageToUrgency(ageDays) * 0.3),
      impactScore:          atRiskGci != null
                              ? clamp(dollarsToImpact(atRiskGci) * (severityImpactMultiplier(sev) + 0.3))
                              : SEVERITY_URGENCY[sev] * 0.5,
      confidenceScore:      85,
      effortScore:          60,    // open the deal-health card, decide
      priority:             0,
      surfacedAt:           r.created_at,
      hasInlineDisposition: false,
      resolveHref:          `/dashboard/transactions/${r.transaction_id}`,
    }
    item.priority = computePriority(item)
    out.push(item)
  }
  return out
}

async function fetchListingHealthActions(
  supabase: SupabaseClient,
  input: FetchInput,
): Promise<AgentActionItem[]> {
  if (!input.agentsId) return []
  const { data } = await supabase
    .from("listing_health_interventions")
    .select("id, listing_id, agent_id, issue_detected, severity, ai_recommendation, category, created_at")
    .eq("resolved", false)
    .eq("agent_id", input.agentsId)
    .eq("brokerage_id", input.brokerageId)
    .order("created_at", { ascending: false })
    .limit(input.limit ?? 15)

  const rows = (data ?? []) as Array<{
    id: string; listing_id: string | null; issue_detected: string;
    severity: ActionSeverity; ai_recommendation: string | null;
    category: string | null; created_at: string
  }>
  if (rows.length === 0) return []

  const listingIds = rows.map((r) => r.listing_id).filter(Boolean) as string[]
  // The agent's own listings in this tenant only: the listing's ENTERED commission rate prices the item. The rate is a PRIVATE
  // TERM (OWNER SQL m1388, R2E-04): the caller's client reads the public facts, and the rate comes through the ONE reach rule on
  // the service client (lib/auth/agent-work-oversight.ts readListingPrivateTerms — own listing, crossed through agents.user_id).
  // A withheld or unreadable rate is no rate: the ladder below falls to the agent's history, else no dollars and the words.
  const { data: listings } = await supabase
    .from("listings")
    .select("id, address, list_price")
    .in("id", listingIds)
    .eq("agent_id", input.agentsId)
    .eq("brokerage_id", input.brokerageId)
  const ownListingIds = ((listings ?? []) as Array<{ id: string }>).map((l) => l.id)
  const privateTerms = ownListingIds.length
    ? await readListingPrivateTerms(createServiceClient(), { userId: input.agentUserId, brokerageId: input.brokerageId }, ownListingIds)
    : null
  const rateOf = (id: string): number | null => (privateTerms && privateTerms.ok ? privateTerms.terms.get(id)?.commission_rate ?? null : null)
  // TOMBSTONE (wave 159, lane 159C follow-up 3): the "listing-side GCI proxy" was list_price × 0.025 — a rate nobody
  // entered. Now THE LADDER: the listing's entered commission_rate (a percent) × list price, else the agent's own
  // recorded history, else no dollars and the words (lib/finance/commission-leak-policy.ts impactFigure).
  const listingInfo = new Map<string, { address: string | null; priced: ReturnType<typeof ladder> }>()
  for (const l of (listings ?? []) as Array<{ id: string; address: string | null; list_price: number | null }>) {
    listingInfo.set(l.id, {
      address: l.address,
      priced:  ladder({ commission_percent: rateOf(l.id), price: l.list_price }, input.history),
    })
  }

  return rows.flatMap((r) => {
    if (!r.listing_id) return []
    const info = listingInfo.get(r.listing_id)
    const sev = r.severity
    const ageDays = daysBetween(r.created_at)
    const figure = info?.priced.figure ?? null
    const atRiskGci = figure ? figure.amount * severityImpactMultiplier(sev) : 0
    const item: AgentActionItem = {
      id:                   r.id,
      source:               "listing_health",
      title:                r.issue_detected.slice(0, 80),
      detail:               r.ai_recommendation,
      contactId:            null,
      contactName:          info?.address ?? null,
      transactionId:        null,
      listingId:            r.listing_id,
      impactDollars:        atRiskGci ? Math.round(atRiskGci) : null,
      impactNote:           figure ? atRiskNote(figure.amount, sev, info?.priced.note) : (info?.priced.note ?? IMPACT_NOT_ESTIMATED),
      severity:             sev,
      urgencyScore:         clamp(SEVERITY_URGENCY[sev] * 0.6 + ageToUrgency(ageDays) * 0.4),
      impactScore:          atRiskGci > 0
                              ? clamp(dollarsToImpact(atRiskGci) * (severityImpactMultiplier(sev) + 0.3))
                              : SEVERITY_URGENCY[sev] * 0.5,
      confidenceScore:      75,
      effortScore:          55,
      priority:             0,
      surfacedAt:           r.created_at,
      hasInlineDisposition: false,
      resolveHref:          `/dashboard/listings/${r.listing_id}/lifecycle`,
    }
    item.priority = computePriority(item)
    return [item]
  })
}

async function fetchNpvDueActions(
  supabase: SupabaseClient,
  input: FetchInput,
): Promise<AgentActionItem[]> {
  if (!input.agentsId) return []
  // NPV scores aren't deduped per contact in the source table — pull the
  // newest row per contact filtered to "due within 7 days" for this agent.
  const sevenDays = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10)
  const { data } = await supabase
    .from("lifetime_customer_npv_scores")
    .select("id, contact_id, agent_id, npv_score, npv_dollars, tier, recommended_action, recommended_cadence, next_touchpoint_due, computed_at")
    .eq("agent_id", input.agentsId)
    .eq("brokerage_id", input.brokerageId)
    .not("next_touchpoint_due", "is", null)
    .lte("next_touchpoint_due", sevenDays)
    .order("computed_at", { ascending: false })
    .limit(200)

  const rows = (data ?? []) as Array<{
    id: string; contact_id: string; npv_score: number; npv_dollars: number;
    tier: string; recommended_action: string | null; recommended_cadence: string | null;
    next_touchpoint_due: string; computed_at: string
  }>
  if (rows.length === 0) return []

  // Dedupe to the latest ledger row per contact. lifetime_customer_npv_scores is
  // append-only, so "newest per contact" is the current value and everything
  // older is history — one shared implementation (lib/lifetime-customer-npv/
  // current) rather than a copy here, because the income engine had this same
  // rule inlined and got it wrong.
  const deduped = latestByContact(rows).slice(0, input.limit ?? 15)

  const contactNames = await hydrateContactNames(supabase, deduped.map((r) => r.contact_id))

  return deduped.map((r) => {
    const dueDate = r.next_touchpoint_due
    const daysUntil = Math.ceil((new Date(dueDate).getTime() - Date.now()) / 86_400_000)
    const tier = r.tier as "platinum" | "gold" | "silver" | "bronze" | "dormant"
    const severity: ActionSeverity =
      daysUntil < -7 ? "high" : daysUntil < 0 ? "medium" : daysUntil <= 1 ? "high" : "low"

    // No dollars: a touch has no deal on the ladder, and the contact's 5-year lifetime value (priced since lane 159C
    // follow-up 4 only from the agent's own recorded commissions, else not estimated) is a projection over years, not
    // what this touch earns. The impact score is EXPLICIT about the unknown — severity (the queue's own rule for an
    // unpriced item) plus the tier bonus — so the item still ranks by how valuable and how due the contact is.
    const item: AgentActionItem = {
      id:                   r.id,
      source:               "lifetime_npv",
      title:                `Touch ${contactNames.get(r.contact_id) ?? "lifetime customer"} (${tier})`,
      detail:               r.recommended_action,
      contactId:            r.contact_id,
      contactName:          contactNames.get(r.contact_id) ?? null,
      transactionId:        null,
      listingId:            null,
      impactDollars:        null,
      impactNote:           IMPACT_NOT_ESTIMATED,
      severity,
      urgencyScore:         dueInUrgency(daysUntil),
      impactScore:          clamp(SEVERITY_URGENCY[severity] * 0.5 + (tier === "platinum" ? 20 : tier === "gold" ? 10 : 0)),
      confidenceScore:      70,
      effortScore:          85,  // a touchpoint is easy
      priority:             0,
      surfacedAt:           r.computed_at,
      hasInlineDisposition: false,
      resolveHref:          `/crm?contact=${r.contact_id}`,
    }
    item.priority = computePriority(item)
    return item
  })
}

// ─── Hydration helpers ────────────────────────────────────────────────────

async function hydrateContactNames(
  supabase: SupabaseClient,
  contactIds: (string | null)[],
): Promise<Map<string, string>> {
  const ids = Array.from(new Set(contactIds.filter(Boolean) as string[]))
  if (ids.length === 0) return new Map()
  const { data } = await supabase
    .from("contacts")
    .select("id, first_name, last_name")
    .in("id", ids)
  const out = new Map<string, string>()
  for (const c of (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>) {
    const name = `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim()
    if (name) out.set(c.id, name)
  }
  return out
}

/**
 * The ladder's figure for each linked deal — ONLY this agent's own deals in this tenant (money shown to an agent is
 * their own). A deal outside that set is absent from the map: its item carries no money and no note. No agents row →
 * nothing is priced.
 * TOMBSTONE (wave 159, lane 159C follow-up 3): this read `commission_amount ?? estimated_commission ?? 0` by id alone —
 * the estimate was unreachable behind the DEFAULT-0 amount, and another agent's deal could be priced into this queue.
 */
async function hydrateTransactionImpacts(
  supabase: SupabaseClient,
  txnIds: (string | null)[],
  seat: { agentsId: string | null; brokerageId: string; history?: CommissionFigure | null },
): Promise<Map<string, ReturnType<typeof ladder>>> {
  const ids = Array.from(new Set(txnIds.filter(Boolean) as string[]))
  if (ids.length === 0 || !seat.agentsId) return new Map()
  const { data } = await supabase
    .from("transactions")
    .select(`id, agent_id, brokerage_id, ${TXN_LADDER_COLUMNS}`)
    .in("id", ids)
    .eq("agent_id", seat.agentsId)
    .eq("brokerage_id", seat.brokerageId)
  const out = new Map<string, ReturnType<typeof ladder>>()
  for (const t of (data ?? []) as Array<{ id: string; agent_id: string | null; brokerage_id: string | null; estimated_commission: number | null; commission_amount: number | null; commission_percentage: number | null; purchase_price: number | null }>) {
    if (t.agent_id !== seat.agentsId || t.brokerage_id !== seat.brokerageId) continue
    out.set(t.id, ladder(txnFacts(t), seat.history))
  }
  return out
}

// ─── Sprint 8 source: open negotiation strategies ────────────────────────

async function fetchNegotiationStrategyActions(
  supabase: SupabaseClient,
  input:    { agentUserId: string; agentsId: string | null; brokerageId: string; history?: CommissionFigure | null },
): Promise<AgentActionItem[]> {
  const { data } = await supabase
    .from("negotiation_strategies")
    .select("id, offer_id, recommended_action, recommended_counter_price, win_probability, confidence, side, contact_id, agent_strategy_md, created_at")
    .eq("agent_user_id", input.agentUserId)
    .eq("brokerage_id", input.brokerageId)
    .eq("status", "open")
    .order("created_at", { ascending: false })
    .limit(20)

  const rows = (data ?? []) as Array<{
    id:                        string
    offer_id:                  string
    recommended_action:        string
    recommended_counter_price: number | null
    win_probability:           number | null
    confidence:                number | null
    side:                      "buyer" | "seller"
    contact_id:                string | null
    agent_strategy_md:         string
    created_at:                string
  }>
  if (rows.length === 0) return []

  // Hydrate offer → listing → property address for the queue label
  const offerIds = rows.map(r => r.offer_id)
  const { data: offers } = await supabase
    .from("offers")
    .select("id, listing_id, transaction_id, offer_price, contact_id")
    .in("id", offerIds)
  const offerById = new Map<string, { listing_id: string | null; transaction_id: string | null; offer_price: number | null; contact_id: string | null }>()
  for (const o of (offers ?? []) as Array<Record<string, unknown>>) {
    offerById.set(o.id as string, {
      listing_id:     (o.listing_id     as string | null) ?? null,
      transaction_id: (o.transaction_id as string | null) ?? null,
      offer_price:    (o.offer_price    as number | null) ?? null,
      contact_id:     (o.contact_id     as string | null) ?? null,
    })
  }

  const contactIds = rows.map(r => r.contact_id).filter((c): c is string => !!c)
  const contactNameMap = await hydrateContactNames(supabase, contactIds)
  const txnIds = Array.from(offerById.values()).map(o => o.transaction_id).filter((t): t is string => !!t)
  const txnImpacts = await hydrateTransactionImpacts(supabase, txnIds, input)

  return rows.map(r => {
    const offer        = offerById.get(r.offer_id)
    const contactId    = r.contact_id ?? offer?.contact_id ?? null
    const contactName  = contactId ? (contactNameMap.get(contactId) ?? null) : null
    const txnId        = offer?.transaction_id ?? null
    const priced       = txnId ? (txnImpacts.get(txnId) ?? null) : null
    const impactDollars = priced?.figure ? priced.figure.amount : null
    const winPct        = r.win_probability != null ? Math.round(r.win_probability * 100) : null
    const confPct       = r.confidence    != null ? Math.round(r.confidence    * 100) : null

    // Counter / walk / reject are time-sensitive
    const severity: ActionSeverity =
      r.recommended_action === "walk"   ? "high"
    : r.recommended_action === "reject" ? "high"
    : r.recommended_action === "counter"? "medium"
    : "medium"

    const titlePrefix =
      r.recommended_action === "accept"                  ? "Accept the offer"
    : r.recommended_action === "counter"                 ? "Counter recommended"
    : r.recommended_action === "walk"                    ? "Walk recommended"
    : r.recommended_action === "reject"                  ? "Reject recommended"
    : r.recommended_action === "request_inspection_credit" ? "Request inspection credit"
    :                                                       "Negotiation strategy ready"
    const title = contactName ? `${titlePrefix} — ${contactName}` : titlePrefix

    const counterDetail = r.recommended_counter_price != null
      ? ` @ $${r.recommended_counter_price.toLocaleString()}`
      : ""
    const detail = `${r.side}-side${counterDetail}${winPct != null ? ` · ${winPct}% win` : ""}${confPct != null ? ` · ${confPct}% conf` : ""}`

    // Confidence drives confidenceScore directly.
    const confidenceScore = confPct ?? 60
    const impactScore = impactDollars != null
      ? Math.min(100, Math.round(impactDollars / 200))
      : 50
    const urgencyScore = SEVERITY_URGENCY[severity]
    const effortScore  = 70   // generally low effort: the strategy is pre-drafted

    const priority = Math.round(
      impactScore * 0.4 + urgencyScore * 0.3 + confidenceScore * 0.2 + effortScore * 0.1
    )

    return {
      id:                 r.id,
      source:             "negotiation_strategy",
      title,
      detail,
      contactId,
      contactName,
      transactionId:      txnId,
      listingId:          offer?.listing_id ?? null,
      // The figure IS the deal's commission the note names — never that number scaled by a severity weight under the same
      // words (wave 159 round QZ, lane FR-A — the review: "$9K — the commission estimate entered on this deal" while every other
      // card gave the same deal "$13,380": 13,380 × the high-severity 0.7). Severity still ranks it, through impactScore.
      impactDollars:      impactDollars != null ? Math.round(impactDollars) : null,
      impactNote:         priced?.note ?? null,
      severity,
      urgencyScore,
      impactScore,
      confidenceScore,
      effortScore,
      priority,
      surfacedAt:          r.created_at,
      hasInlineDisposition: false,
      resolveHref:         `/offers/${r.offer_id}`,
    } satisfies AgentActionItem
  })
}

// ─── Source 6: income_gap_recommended_actions (Sprint 14 — Income Truth) ──
// These already carry scoring fields; we just need to wrap them in the
// AgentActionItem shape. Open + in_progress only.
async function fetchIncomeGapActions(
  supabase: SupabaseClient,
  input: FetchInput,
): Promise<AgentActionItem[]> {
  if (!input.agentsId) return []
  const { data, error } = await supabase
    .from("income_gap_recommended_actions")
    .select(`
      id, action_category, action_title, action_description, action_rank,
      contact_id, transaction_id, listing_id,
      estimated_gci_impact_cents, estimated_effort_hours,
      confidence_score, impact_score, urgency_score, priority_score,
      due_by, status, created_at,
      contact:contacts ( first_name, last_name )
    `)
    .eq("agent_id", input.agentsId)
    .in("status", ["open", "in_progress"])
    .order("priority_score", { ascending: false })
    .limit(20)
  if (error || !data) return []

  return data.map((r: any) => {
    const c = Array.isArray(r.contact) ? r.contact[0] : r.contact
    const contactName = c ? [c.first_name, c.last_name].filter(Boolean).join(" ") || null : null
    // The row's money is read back through the ONE reader: 0 (the DEFAULT) or a figure without its basis sentence is
    // "not estimated" — never $0 and never shown as money.
    const impact = storedImpact(r.estimated_gci_impact_cents, r.action_description)
    return {
      id:                  r.id,
      source:              "income_gap" as const,
      title:               r.action_title,
      detail:              impact.description,
      contactId:           r.contact_id ?? null,
      contactName,
      transactionId:       r.transaction_id ?? null,
      listingId:           r.listing_id ?? null,
      impactDollars:       impact.dollars,
      impactNote:          impact.note,
      severity:            "medium" as const,
      urgencyScore:        Number(r.urgency_score    ?? 50),
      impactScore:         Number(r.impact_score     ?? 50),
      confidenceScore:     Number(r.confidence_score ?? 50),
      effortScore:         clamp(100 - Math.min(100, Number(r.estimated_effort_hours ?? 1) * 25)),
      priority:            Number(r.priority_score ?? 0),
      surfacedAt:          r.created_at as string,
      hasInlineDisposition: false,
      resolveHref:         r.contact_id     ? `/crm/contacts/${r.contact_id}`
                          : r.transaction_id ? `/dashboard/transactions/${r.transaction_id}`
                          : r.listing_id     ? `/dashboard/listings/${r.listing_id}`
                          : "/dashboard/income-truth",
    }
  })
}

// ─── Public composer ──────────────────────────────────────────────────────

export interface ComposeInput {
  /** users.id of the calling agent. */
  agentUserId: string
  /** agents.id — resolve it through lib/kernel/agent-identity, never hand it
   *  the users id. null = no agents row, which disables every agents-keyed
   *  source (deal health, listing health, NPV, client decisions) rather than
   *  querying with an id from the wrong table. */
  agentsId:    string | null
  brokerageId: string
  /** Hard cap on the returned queue. Default 12. */
  limit?:      number
}

export interface ComposedQueue {
  items:           AgentActionItem[]
  totalImpactSum:  number    // Σ impactDollars across all items
  /** Items in `items` whose commission-based impact is NOT estimated (impactNote = IMPACT_NOT_ESTIMATED): left out
   *  of totalImpactSum, counted so every surface that prints the total says how many it leaves out. */
  unestimatedCount: number
  countBySource:   Record<ActionSource, number>
  generatedAt:     string
}

// ─── Source 7: CLIENT DECISIONS (the trust-latency rail) ──────────────────
// A seller hit Accept / a lender posted conditions / a vendor filed a request
// and the task still sits pending — these LEAD the spoken briefing because
// response speed to a client's decision is the product's most trust-critical
// latency (the same rail the Command Center tile + self-audit read).
async function fetchClientDecisionActions(
  supabase: SupabaseClient,
  input: { agentsId: string | null; brokerageId: string },
): Promise<AgentActionItem[]> {
  if (!input.agentsId) return []
  const { data } = await supabase
    .from("tasks")
    .select("id, title, description, source, contact_id, transaction_id, created_at, due_date")
    .eq("brokerage_id", input.brokerageId)
    .eq("assigned_to_agent_id", input.agentsId)
    .in("source", ["client_offer_decision", "vendor_request", "lender_condition"])
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(10)

  const now = new Date()
  return ((data ?? []) as any[]).map((t) => {
    const ageDays = daysBetween(t.created_at, now)
    const breach = ageDays >= 2 // past the 48h trust line
    const severity: ActionSeverity = breach ? "critical" : "high"
    const urgencyScore = clamp(SEVERITY_URGENCY[severity] + ageDays * 5)
    return {
      id:                 t.id,
      source:             "client_decision" as const,
      title:              String(t.title ?? "A client decision is waiting"),
      detail:             breach ? `Waiting ${ageDays} days — past the 48-hour trust line.` : (t.description ? String(t.description).slice(0, 140) : null),
      contactId:          t.contact_id ?? null,
      contactName:        null,
      transactionId:      t.transaction_id ?? null,
      listingId:          null,
      impactDollars:      null, // honest — the decision's dollar value isn't attributable here
      severity,
      urgencyScore,
      impactScore:        80,   // executing a said-yes is the highest-leverage act in the queue
      confidenceScore:    100,  // the client literally said it
      effortScore:        70,
      priority:           clamp(Math.round(urgencyScore * 0.5 + 80 * 0.3 + 70 * 0.2)),
      surfacedAt:         t.created_at ?? now.toISOString(),
      hasInlineDisposition: false,
      resolveHref:        t.transaction_id ? `/dashboard/transactions/${t.transaction_id}` : (t.contact_id ? `/crm/contacts/${t.contact_id}` : null),
    }
  })
}

export async function composeAgentActionQueue(
  supabase: SupabaseClient,
  input: ComposeInput,
): Promise<ComposedQueue> {
  const limit = input.limit ?? 12

  // Pull all 4 sources in parallel. Every agent_id these sources filter on is
  // an agents.id, so a null agentsId yields an empty queue from those sources
  // rather than a query that quietly matches nothing.
  // The agent's OWN recorded history (rung 4 of the impact ladder): read once, pinned to this seat's agent and tenant.
  const history = await loadOwnCommissionHistory(supabase, { agentId: input.agentsId, brokerageId: input.brokerageId })
  const baseInput = {
    agentUserId: input.agentUserId,
    agentsId:    input.agentsId,
    brokerageId: input.brokerageId,
    history,
  }
  const [portal, deal, listing, npv, negotiation, incomeGap] = await Promise.all([
    fetchPortalEventActions(supabase, baseInput),
    fetchDealHealthActions(supabase,   baseInput),
    fetchListingHealthActions(supabase, baseInput),
    fetchNpvDueActions(supabase,       baseInput),
    // Sprint 8 — open negotiation strategies become action-queue items
    fetchNegotiationStrategyActions(supabase, {
      agentUserId: input.agentUserId,
      agentsId:    input.agentsId,
      brokerageId: input.brokerageId,
      history,
    }),
    // Sprint 14 — Income Truth ranked weekly actions
    fetchIncomeGapActions(supabase, baseInput),
  ])
  // CLIENT DECISIONS — the trust-latency rail leads the spoken briefing.
  const decisions = await fetchClientDecisionActions(supabase, {
    agentsId: input.agentsId, brokerageId: input.brokerageId,
  }).catch(() => [] as AgentActionItem[])

  // Union + sort by priority desc, cap to limit
  const allItems = [...decisions, ...portal, ...deal, ...listing, ...npv, ...negotiation, ...incomeGap]
  allItems.sort((a, b) => b.priority - a.priority)
  const items = allItems.slice(0, limit)

  const totalImpactSum = items.reduce((s, i) => s + (i.impactDollars ?? 0), 0)
  const unestimatedCount = items.filter((i) => i.impactDollars == null && i.impactNote === IMPACT_NOT_ESTIMATED).length
  const countBySource: Record<ActionSource, number> = {
    portal_event:         portal.length,
    deal_health:          deal.length,
    listing_health:       listing.length,
    lifetime_npv:         npv.length,
    negotiation_strategy: negotiation.length,
    income_gap:           incomeGap.length,
    client_decision:      decisions.length,
  }

  return {
    items,
    totalImpactSum,
    unestimatedCount,
    countBySource,
    generatedAt: new Date().toISOString(),
  }
}
