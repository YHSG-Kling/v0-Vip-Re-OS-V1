import { createClient } from "@/lib/supabase/server"
import { requireCallerTenant } from "@/lib/auth/require-caller"
import { summarizeFirstTouchLatency } from "@/lib/ai-isa/speed-to-lead-policy"
import { closedWithoutCommissionNote, dealCommissionFigure, recordedCommission } from "@/lib/finance/commission-leak-policy"
import { PIPELINE_COLUMN_STATUSES } from "@/lib/transactions/transaction-status"

// ─── BROKER KPIs ─────────────────────────────────────────────────────────────────────────────────────────────────────
// Owner ruling: NO FIGURE NOBODY ENTERED. Every number here is read from rows somebody recorded, or it is null and
// travels with words that say it is not measured. There is no assumed rate, no assumed margin and no stand-in minute.
//
// GCI is read through the ONE commission ladder (lib/finance/commission-leak-policy.ts dealCommissionFigure):
//   1. the commission RECORDED on the listing's closed deal (transactions.commission_amount, via recordedCommission);
//   2. else the listing's ENTERED rate × its list price. listings.commission_rate is a PERCENT (3 means 3 %) — the
//      ladder divides by 100 and refuses a value above 100;
//   3. else NO figure: the closing adds $0 and is COUNTED, and gciNote (closedWithoutCommissionNote) says so in words.
// TOMBSTONE: both folds here priced a closing as list_price × Number(commission_rate) — a percent used as a fraction,
// so a $500,000 listing at 3 read as $1,500,000 of GCI, 100 times too high. Survivor: closedListingGci below, read by
// getBrokerKPIs and getAgentPerformance. Proof: scripts/wave159-broker-kpis-guard.ts.
//
// TENANT: the brokerage is the SESSION's (requireCallerTenant). An argument naming another brokerage is refused, every
// read is pinned to the tenant, and rows are re-checked after the read, so a looser client cannot let another
// tenant's listing, deal, contact or conversation in.
//
// A REFUSED READ IS NOT A ZERO: each read's error is read and named in `refused`; a money figure whose read was
// refused is null, never $0.

/** The words for a figure no table records. */
export const KPI_NOT_MEASURED = "Not measured"

/**
 * TOMBSTONE: netMargin was `gci * 0.35` ("typically 30-40% net") — an assumed margin. No table records a net for a
 * rolling 7, 30 or 90 days: the brokerage's recorded net is kept by month and by year (brokerage_earnings.brokerage_net
 * and brokerage_p_l.net_profit, written by lib/finance/brokerage-earnings-writer.ts runBrokerageEarningsRollup), and it
 * is folded from the commission ledger, which is a different set of deals from the sold listings GCI counts here.
 */
export const NET_MARGIN_NOT_MEASURED =
  `${KPI_NOT_MEASURED} for this window. The brokerage's net is recorded by month and by year, not for a rolling 7, 30 or 90 days.`

/**
 * Appointments set has no source this module can read (the count was a contacts.status value no writer stores; see
 * getBrokerKPIs). It was a constant 0; a constant is not a measurement, so it is null with these words.
 */
export const APPOINTMENTS_NOT_MEASURED = `${KPI_NOT_MEASURED} — no appointment source is wired to this figure yet.`

/** The GCI of a set of closed (sold) listings, with what it is based on and what it leaves out. */
export interface ClosedListingGci {
  /** Whole dollars. Null when a read this figure depends on was refused (see `refused`) — never a $0 that reads as measured. */
  gci: number | null
  /** How many closings are priced from the commission RECORDED on their closed deal. */
  gciFromRecorded: number
  /** How many are priced from the listing's ENTERED rate × its list price (nothing recorded on a closed deal). */
  gciFromEnteredRate: number
  /** Closings with no commission recorded and no rate entered: $0 in `gci`, and counted here. */
  closedWithoutCommission: number
  /** The words a surface prints beside `gci` when closings are left out of it; null when there are none. */
  gciNote: string | null
}

export interface BrokerKPIData extends ClosedListingGci {
  newLeads7Days: number
  /** Null: not measured (APPOINTMENTS_NOT_MEASURED). */
  appointmentsSet: number | null
  appointmentsSetNote: string
  signedListings: number
  closings: number
  /** Listings now pending as a percent of (sold + pending) in the window; null when there are none. */
  fallThroughRate: number | null
  /** Null: not measured (NET_MARGIN_NOT_MEASURED). */
  netMargin: number | null
  netMarginNote: string
  /** Reads the database refused, one message each. A surface says so; it never prints the zero left behind. */
  refused: string[]
}

export interface AgentPerformance extends ClosedListingGci {
  agentId: string
  agentName: string
  newLeads: number
  /** Minutes from a new contact's creation to its first recorded touch (median). Null: not measured. */
  speedToLead: number | null
  /** What `speedToLead` is based on, or why there is none. A surface prints this beside the figure, or in its place. */
  speedToLeadNote: string
  activeDeals: number
  closedDeals: number
  /** Minutes: the average reply time across the agent's analysed conversations. Null: not measured. */
  avgResponseTime: number | null
  avgResponseTimeNote: string
  refused: string[]
}

type ReadResult = { data: unknown; error: { message: string } | null }
type TenantRow = { id: string; brokerage_id: string | null }
type ClosedListingRow = { id: string; brokerage_id: string | null; agent_id?: string | null; list_price: unknown; commission_rate: unknown }
type ClosedDealRow = { listing_id: string | null; brokerage_id: string | null; status: string | null; commission_amount: unknown; deleted_at?: string | null }

const CLOSED_DEAL_STATUSES = [...PIPELINE_COLUMN_STATUSES.closed] as string[]
/** Listing ids per read of their deals, so the filter never outgrows a request URL. */
const DEAL_READ_BATCH = 100

function windowStart(timeRange: string): string {
  const now = new Date()
  const start = new Date()
  if (timeRange === "7d") start.setDate(now.getDate() - 7)
  else if (timeRange === "30d") start.setDate(now.getDate() - 30)
  else if (timeRange === "90d") start.setDate(now.getDate() - 90)
  return start.toISOString()
}

/** One read: its rows, or null with the refusal named (supabase-js RESOLVES a refusal — CLAUDE.md §3). */
async function readRows<T>(label: string, query: PromiseLike<ReadResult>, refused: string[]): Promise<T[] | null> {
  const { data, error } = await query
  if (error) {
    refused.push(`${label}: ${error.message}`)
    return null
  }
  return (Array.isArray(data) ? data : []) as T[]
}

/**
 * The commission RECORDED on each listing's closed deal(s), by listing id. Pinned to the tenant and to the canonical
 * closed column, and re-checked after the read. Null when a read was refused: the caller must not price those closings.
 */
async function recordedByListing(
  supabase: { from(table: string): any },
  brokerageId: string,
  listingIds: string[],
  refused: string[],
): Promise<Map<string, number> | null> {
  const recorded = new Map<string, number>()
  for (let i = 0; i < listingIds.length; i += DEAL_READ_BATCH) {
    const deals = await readRows<ClosedDealRow>(
      "closed deals of the sold listings",
      supabase
        .from("transactions")
        .select("listing_id, brokerage_id, status, commission_amount, deleted_at")
        .eq("brokerage_id", brokerageId)
        .in("listing_id", listingIds.slice(i, i + DEAL_READ_BATCH))
        .in("status", CLOSED_DEAL_STATUSES)
        .is("deleted_at", null),
      refused,
    )
    if (!deals) return null
    for (const d of deals) {
      if (!d.listing_id || d.brokerage_id !== brokerageId || d.deleted_at || !CLOSED_DEAL_STATUSES.includes(String(d.status))) continue
      const amount = recordedCommission(d.commission_amount)
      if (amount != null) recorded.set(d.listing_id, (recorded.get(d.listing_id) ?? 0) + amount)
    }
  }
  return recorded
}

/** THE fold: each closing through the ONE ladder. `recorded` null (its read was refused) → no figure at all. */
function closedListingGci(closings: ClosedListingRow[], recorded: Map<string, number> | null): ClosedListingGci {
  if (!recorded) return { gci: null, gciFromRecorded: 0, gciFromEnteredRate: 0, closedWithoutCommission: 0, gciNote: null }
  let dollars = 0, fromRecorded = 0, fromEnteredRate = 0, without = 0
  for (const listing of closings) {
    const figure = dealCommissionFigure({
      commission_amount: recorded.get(listing.id),
      commission_percent: listing.commission_rate,
      price: listing.list_price,
    })
    if (!figure) { without++; continue }
    dollars += figure.amount
    if (figure.basis === "recorded") fromRecorded++
    else fromEnteredRate++
  }
  return {
    gci: Math.round(dollars),
    gciFromRecorded: fromRecorded,
    gciFromEnteredRate: fromEnteredRate,
    closedWithoutCommission: without,
    gciNote: closedWithoutCommissionNote(without),
  }
}

/** The session's tenant. A refusal is thrown, so it can never be rendered as an empty board. */
async function sessionTenant(claimedBrokerageId: string): Promise<string> {
  const caller = await requireCallerTenant(claimedBrokerageId)
  if (!caller.ok) throw new Error(caller.error)
  return caller.brokerageId
}

export async function getBrokerKPIs(claimedBrokerageId: string, timeRange = "7d"): Promise<BrokerKPIData> {
  const brokerageId = await sessionTenant(claimedBrokerageId)
  const supabase = await createClient()
  const since = windowStart(timeRange)
  const refused: string[] = []

  const ofTenant = <T extends { brokerage_id: string | null }>(rows: T[] | null) => (rows ? rows.filter((r) => r.brokerage_id === brokerageId) : null)

  // Query new leads
  const leads = ofTenant(await readRows<TenantRow>(
    "new contacts",
    supabase.from("contacts").select("id, brokerage_id").eq("brokerage_id", brokerageId).gte("created_at", since),
    refused,
  ))

  // Appointments KPI — UNRESOLVED SOURCE (2026-08-31). This counted contacts with status='appointment_booked', a
  // value NO writer has ever stored on contacts.status (its only would-be writer, the aiMappingService import path,
  // has zero call sites) and one the m587 CHECK does not admit — so the count was permanently 0 while reading as a
  // live measurement. Appointment facts live elsewhere (a live `appointments` table exists but no code queries it and
  // it is absent from scripts/schema-snapshot.ts, so a query against unverified columns would be the schema-drift
  // defect §2 exists to stop). Whoever wires this KPI up must pick the real source. Until then it is null with
  // APPOINTMENTS_NOT_MEASURED, not the 0 it was: a constant 0 reads as "nobody booked an appointment".

  // Query signed listings
  const signedListings = ofTenant(await readRows<TenantRow>(
    "signed listings",
    supabase
      .from("listings")
      .select("id, brokerage_id")
      .eq("brokerage_id", brokerageId)
      // "signed" is a LIFECYCLE stage, not a status — listings.status has no
      // signed_agreement, so this KPI was permanently 0.
      .eq("lifecycle_stage", "LISTING_AGREEMENT_SIGNED")
      .gte("created_at", since),
    refused,
  ))

  // Query closings (sold listings)
  const closings = ofTenant(await readRows<ClosedListingRow>(
    "sold listings",
    supabase
      .from("listings")
      .select("id, brokerage_id, list_price, commission_rate")
      .eq("brokerage_id", brokerageId)
      .eq("status", "sold")
      .gte("updated_at", since),
    refused,
  ))

  // Listings in contract now. This is NOT a count of deals that fell through (a listing that went back to active):
  // it is the listings whose status is pending today. "contingent" is not a listings status.
  const pending = ofTenant(await readRows<TenantRow>(
    "pending listings",
    supabase.from("listings").select("id, brokerage_id").eq("brokerage_id", brokerageId).in("status", ["pending"]).gte("updated_at", since),
    refused,
  ))

  const recorded = closings ? await recordedByListing(supabase, brokerageId, closings.map((l) => l.id), refused) : null
  const inWindow = (closings?.length ?? 0) + (pending?.length ?? 0)

  return {
    newLeads7Days: leads?.length ?? 0,
    appointmentsSet: null,
    appointmentsSetNote: APPOINTMENTS_NOT_MEASURED,
    signedListings: signedListings?.length ?? 0,
    closings: closings?.length ?? 0,
    fallThroughRate: closings && pending && inWindow > 0 ? (pending.length / inWindow) * 100 : null,
    ...closedListingGci(closings ?? [], recorded),
    netMargin: null,
    netMarginNote: NET_MARGIN_NOT_MEASURED,
    refused,
  }
}

type AgentContactRow = { id: string; brokerage_id: string | null; agent_id: string | null; created_at: string | null; first_touched_at: string | null; first_touch_channel: string | null }
type AgentListingRow = TenantRow & { agent_id: string | null }
type AgentInsightRow = { brokerage_id: string | null; agent_id: string | null; response_time_avg_seconds: unknown }

/**
 * TOMBSTONE: speedToLead was a constant 15 minutes for every lead. It is now the median time from a new contact's
 * creation to its first recorded touch (contacts.first_touched_at — the shared first-touch ledger the speed-to-lead
 * engine and the welcome sequence stamp), through the one latency summary, lib/ai-isa/speed-to-lead-policy.ts
 * summarizeFirstTouchLatency. No touch recorded → null, with the words.
 */
function speedToLeadOf(contacts: AgentContactRow[] | null): { minutes: number | null; note: string } {
  if (!contacts) return { minutes: null, note: `${KPI_NOT_MEASURED} — the contacts could not be read.` }
  if (contacts.length === 0) return { minutes: null, note: `${KPI_NOT_MEASURED} — no new contacts in this window.` }
  const summary = summarizeFirstTouchLatency(
    contacts.filter((c) => c.first_touched_at).map((c) => ({ createdAt: c.created_at, firstTouchedAt: c.first_touched_at, channel: c.first_touch_channel })),
  )
  const of = contacts.length === 1 ? "this agent's 1 new contact" : `this agent's ${contacts.length} new contacts`
  if (summary.medianSeconds == null) return { minutes: null, note: `${KPI_NOT_MEASURED} — no first touch is recorded on ${of}.` }
  return {
    minutes: Math.round((summary.medianSeconds / 60) * 10) / 10,
    note: `Median time to the first recorded touch, from ${summary.touchedCount} of ${of}.`,
  }
}

/**
 * TOMBSTONE: avgResponseTime was a constant 12 minutes. It is now the average of the reply times recorded on the
 * agent's analysed conversations (conversation_insights.response_time_avg_seconds — each the mean gap from a contact's
 * message to the next reply, written by lib/intelligence/conversation-insights.ts). None recorded → null, with the words.
 */
function avgResponseTimeOf(insights: AgentInsightRow[] | null): { minutes: number | null; note: string } {
  if (!insights) return { minutes: null, note: `${KPI_NOT_MEASURED} — the conversations could not be read.` }
  const seconds = insights
    .map((r) => (typeof r.response_time_avg_seconds === "string" && r.response_time_avg_seconds.trim() !== "" ? Number(r.response_time_avg_seconds) : r.response_time_avg_seconds))
    .filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0)
  if (seconds.length === 0) return { minutes: null, note: `${KPI_NOT_MEASURED} — no analysed conversation in this window has a reply time recorded.` }
  const mean = seconds.reduce((a, b) => a + b, 0) / seconds.length
  return {
    minutes: Math.round((mean / 60) * 10) / 10,
    note: seconds.length === 1 ? "Average reply time on 1 analysed conversation." : `Average reply time across ${seconds.length} analysed conversations.`,
  }
}

export async function getAgentPerformance(claimedBrokerageId: string, timeRange = "30d"): Promise<AgentPerformance[]> {
  const brokerageId = await sessionTenant(claimedBrokerageId)
  const supabase = await createClient()
  const since = windowStart(timeRange)

  // Get all agents in the brokerage — agents table replaced user_brokerage_roles —
  // user_brokerage_roles was a writer-less legacy twin (burn-down round 4 repoint).
  // contacts.agent_id / listings.agent_id key on agents.id, so the canonical agents
  // roster (the same pattern other broker dashboards use) is the clean 1:1 here.
  const { data: roster, error: agentsError } = await supabase
    .from("agents")
    .select("id, user_id, brokerage_id, users(first_name, last_name, email)")
    .eq("brokerage_id", brokerageId)
    .eq("is_active", true)

  // A refused roster is a refusal, not "this brokerage has no agents".
  if (agentsError || !roster) throw new Error(`The agent roster could not be read: ${agentsError?.message ?? "no rows returned"}`)
  const agents = (roster as any[]).filter((a) => a.brokerage_id === brokerageId)

  // Per agent: the rows of THIS tenant only. agent_id alone is not a tenant predicate.
  const perAgent: Array<{
    agent: any
    refused: string[]
    contacts: AgentContactRow[] | null
    activeDeals: AgentListingRow[] | null
    closed: ClosedListingRow[] | null
    insights: AgentInsightRow[] | null
  }> = []

  for (const agent of agents) {
    const agentId = agent.id
    const refused: string[] = []

    // New contacts, with the first touch recorded on each
    const contactRows = await readRows<AgentContactRow>(
      "new contacts",
      supabase
        .from("contacts")
        .select("id, brokerage_id, agent_id, created_at, first_touched_at, first_touch_channel")
        .eq("agent_id", agentId)
        .eq("brokerage_id", brokerageId)
        .gte("created_at", since),
      refused,
    )

    // Active deals
    const activeRows = await readRows<AgentListingRow>(
      "active listings",
      supabase
        .from("listings")
        .select("id, brokerage_id, agent_id")
        .eq("agent_id", agentId)
        .eq("brokerage_id", brokerageId)
        // Of the four this used, only "pending" exists — the agent's active-deal
        // count was silently just their pending listings.
        .in("status", ["active", "pending"]),
      refused,
    )

    // Closed deals
    const closedRows = await readRows<ClosedListingRow>(
      "sold listings",
      supabase
        .from("listings")
        .select("id, brokerage_id, agent_id, list_price, commission_rate")
        .eq("agent_id", agentId)
        .eq("brokerage_id", brokerageId)
        .eq("status", "sold")
        .gte("updated_at", since),
      refused,
    )

    // Reply times recorded on the agent's analysed conversations
    const insightRows = await readRows<AgentInsightRow>(
      "analysed conversations",
      supabase
        .from("conversation_insights")
        .select("brokerage_id, agent_id, response_time_avg_seconds")
        .eq("agent_id", agentId)
        .eq("brokerage_id", brokerageId)
        .gte("updated_at", since),
      refused,
    )

    const mine = <T extends { brokerage_id: string | null; agent_id?: string | null }>(rows: T[] | null) =>
      rows ? rows.filter((r) => r.brokerage_id === brokerageId && r.agent_id === agentId) : null

    perAgent.push({ agent, refused, contacts: mine(contactRows), activeDeals: mine(activeRows), closed: mine(closedRows), insights: mine(insightRows) })
  }

  // The commission recorded on the closed deals of every sold listing above, in one pass.
  const dealRefusals: string[] = []
  const recorded = await recordedByListing(
    supabase,
    brokerageId,
    perAgent.flatMap((a) => (a.closed ?? []).map((l) => l.id)),
    dealRefusals,
  )

  const performance: AgentPerformance[] = perAgent.map(({ agent, refused, contacts, activeDeals, closed, insights }) => {
    const speed = speedToLeadOf(contacts)
    const reply = avgResponseTimeOf(insights)

    const agentUser = Array.isArray((agent as any).users) ? (agent as any).users[0] : (agent as any).users
    const agentName =
      [agentUser?.first_name, agentUser?.last_name].filter(Boolean).join(" ") ||
      agentUser?.email?.split("@")[0] ||
      "Unknown Agent"

    return {
      agentId: agent.id,
      agentName,
      newLeads: contacts?.length ?? 0,
      speedToLead: speed.minutes,
      speedToLeadNote: speed.note,
      activeDeals: activeDeals?.length ?? 0,
      closedDeals: closed?.length ?? 0,
      avgResponseTime: reply.minutes,
      avgResponseTimeNote: reply.note,
      // A refused sold-listings read prices nothing (null), the same as a refused read of their deals. An agent with
      // no closings in the window needs no deal read: their GCI is $0 whatever happened to that read.
      ...closedListingGci(closed ?? [], !closed ? null : closed.length > 0 ? recorded : new Map<string, number>()),
      refused: closed && closed.length > 0 ? [...refused, ...dealRefusals] : refused,
    }
  })

  // Highest GCI first; an agent whose GCI could not be read sorts last.
  return performance.sort((a, b) => (b.gci ?? -1) - (a.gci ?? -1))
}
