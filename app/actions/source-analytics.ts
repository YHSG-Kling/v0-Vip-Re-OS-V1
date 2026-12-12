"use server"

import { createClient } from "@/lib/supabase/server"
import { generateTextRouted } from "@/lib/ai/models"

// ─────────────────────────────────────────────────────────────────────────────
// Types
// ─────────────────────────────────────────────────────────────────────────────

export type SourceFamily = "raw" | "lead" | "contact_direct"

// The wording-vs-quality discriminator (pure).
import { diagnoseSource } from "@/lib/lead-pipeline/source-wording-diagnostic"
// Lane 82B — lead cost by source: SOURCE_VENDOR's runtime reader + the ledger reconcile.
import { ALL_SOURCE_KEYS, vendorForSource, type ScrapeVendor } from "@/lib/lead-pipeline/source-intent-map"
import { leadCostBySource, type LeadCostLedger } from "@/lib/lead-pipeline/source-cost-ledger"
// Lane 88B — the ONE tenant-paid spend rule (never the platform-paid cost_per_record).
import { tenantPaidLeadSpend } from "@/lib/lead-pipeline/source-conversion-learning"
import { isPlatformStaffIdentity } from "@/lib/auth/resolve-user-role"
import { requireCallerTenant, requireStaffCallerTenant } from "@/lib/auth/require-caller"
import { decideClaimedTenant } from "@/lib/platform/acting-context"
import { inPipelineColumn } from "@/lib/transactions/transaction-status"
import { recordedCommission, closedWithoutCommissionNote } from "@/lib/finance/commission-leak-policy"

export interface SourceMetrics {
  source: string
  source_family: SourceFamily
  source_channel: string | null
  source_subtype: string | null
  /** Lane 82B — the scraping vendor SOURCE_VENDOR names for this source (null = not a scraped
   *  source, e.g. a website form or a manual entry). Platform-paid; shown for lead-cost tracking. */
  vendor: ScrapeVendor | null

  // Stage counts — populated per source family
  raw_record_count: number    // raw only
  lead_count: number          // raw + lead
  contact_count: number       // all families
  appointment_count: number
  transaction_count: number
  closed_count: number

  // Conversion rates
  lead_to_contact_rate: number   // raw/lead families only
  contact_to_appt_rate: number
  appt_to_transaction_rate: number
  close_rate: number

  // Financial
  total_spend: number
  /** The RECORDED commission on this source's closed deals (recordedCommission) — never a figure derived from the price. */
  revenue_attributed: number
  /** Closed deals from this source with NO commission recorded: they add 0 to revenue_attributed and are counted here so
   *  the surface can say so in words (closedWithoutCommissionNote) — the revenue is never silently low. */
  closed_without_commission: number
  roi_multiple: number
  cost_per_record: number
  cost_per_contact: number
  /** spend / closed_count — the brokerage lead-cost report's headline number: what a CLOSED
   *  deal from this source actually cost, not just what a raw record or a contact cost.
   *  0 when nothing has closed yet (never divides by zero, never fabricates a figure). */
  cost_per_conversion: number

  // Agent performance
  agent_count: number
  top_agent_id: string | null
  top_agent_name: string | null

  // Campaign attribution
  campaign_id: string | null
  campaign_name: string | null

  created_at_oldest: string | null
  created_at_newest: string | null

  /**
   * Is a weak source actually BAD, or is our copy not landing? Downranking a good
   * source over a fixable opener throws away real leads. Null below min volume.
   */
  diagnostic: { verdict: string; recommendation: string; why: string } | null
}

export interface SourcePerformanceResult {
  success: boolean
  sources: SourceMetrics[]
  summary: {
    total_sources: number
    total_contacts: number
    total_leads: number
    total_raw_records: number
    total_transactions: number
    total_revenue: number
    /** Closed deals with no commission recorded, across every source (not in total_revenue). */
    closed_without_commission: number
    top_roi_source: string | null
    top_volume_source: string | null
    top_direct_source: string | null
  }
  /** Lane 82B — per-source recorded lead cost reconciled to the platform vendor ledger
   *  (vendor_usage_tracking rows booked per SourceKey by source-cost-ledger.ts::bookSourceSpend).
   *  Lane 88B: PLATFORM-paid economics — returned ONLY to a platform-staff session (superadmin
   *  view); a tenant caller never receives it (owner: raw lead acquisition + enrichment "are
   *  platform paid", so they are not the tenant's lead cost). */
  lead_cost_ledger?: LeadCostLedger
  error?: string
}

export interface SourceDrilldownResult {
  success: boolean
  source: SourceMetrics | null
  recent_contacts: Array<{
    id: string
    first_name: string
    last_name: string
    email: string | null
    created_at: string
    status: string | null
    agent_name: string | null
  }>
  recent_leads: Array<{
    id: string
    first_name: string
    last_name: string
    lead_stage: string | null
    created_at: string
  }>
  recent_transactions: Array<{
    id: string
    deal_name: string | null
    purchase_price: number | null
    status: string
    close_date: string | null
    agent_name: string | null
  }>
  /** revenue = the RECORDED commission on the month's CLOSED deals; closed_without_commission counts those with none. */
  timeline: Array<{
    month: string
    contacts: number
    leads: number
    transactions: number
    revenue: number
    closed_without_commission: number
  }>
  /** revenue = the RECORDED commission on the agent's CLOSED deals; closed_without_commission counts those with none. */
  agents: Array<{
    agent_id: string
    agent_name: string
    contact_count: number
    transaction_count: number
    revenue: number
    closed_without_commission: number
  }>
  ai_summary: string | null
  error?: string
}

// TOMBSTONE: SourceComparisonResult went with getSourceComparison — see the
// tombstone at the former call site below. Its only referent was that
// function's return type; the surviving path types the same rows as
// SourceMetrics[], which is what CompareDialog already accepts.

// ─────────────────────────────────────────────────────────────────────────────
// Filters
// ─────────────────────────────────────────────────────────────────────────────

export interface SourceAnalyticsFilter {
  brokerageId: string
  /** ONE agent (agents.id — contacts/leads/transactions.agent_id all FK to agents, never users.id). */
  agentId?: string
  /**
   * Lane 90A: a team (teams.id) — declared here since the page shipped and READ
   * BY NOTHING until now (the opposite-missing shape). Resolves to the team's
   * agents.id set; "teams see only their own board" (CLAUDE.md §4).
   */
  teamId?: string
  /**
   * Lane 90A: the RESOLVED scope from lib/kernel/reporting-scope.ts
   * (resolveReportScope → agentIds): null = the whole brokerage, [] = a real
   * scope with no agents (legitimately empty), [...] = exactly these agents.
   * Wins over agentId / teamId when present.
   */
  agentIds?: string[] | null
  sourceFamilies?: SourceFamily[]
  dateFrom?: string
  dateTo?: string
  sortBy?: "roi" | "volume" | "revenue" | "appt_rate" | "close_rate" | "cost_efficiency"
  sortDir?: "asc" | "desc"
}

/**
 * Lane 90A — ONE narrowing for every agent-keyed read in this module. Every
 * `agent_id` filtered here is an agents.id (schema-fk-map: contacts / leads /
 * transactions.agent_id → agents), so the ids handed in must be too. The pages
 * used to pass `ctx.userId` (a users.id) for the agent view — a filter that
 * matched nothing (CLAUDE.md §3, the disjoint-id trap) — while a broker OWNER
 * got that empty agent view because the scope literal named only broker/admin.
 * null = no narrowing (the whole brokerage).
 */
async function resolveScopeAgentIds(
  supabase: { from: (t: string) => any },
  f: Pick<SourceAnalyticsFilter, "brokerageId" | "agentId" | "agentIds" | "teamId">,
): Promise<string[] | null> {
  return capToSessionScope(f.brokerageId, await requestedScopeAgentIds(supabase, f))
}
/** What the CALLER asked to see — a request, never the answer (capToSessionScope decides). */
async function requestedScopeAgentIds(
  supabase: { from: (t: string) => any },
  f: Pick<SourceAnalyticsFilter, "brokerageId" | "agentId" | "agentIds" | "teamId">,
): Promise<string[] | null> {
  if (f.agentIds !== undefined) return f.agentIds
  if (f.agentId) return [f.agentId]
  if (f.teamId) {
    const { data, error } = await supabase
      .from("agents")
      .select("id")
      .eq("brokerage_id", f.brokerageId)
      .eq("team_id", f.teamId)
    if (error) throw error
    return (data ?? []).map((a: { id: string }) => a.id)
  }
  return null
}

/**
 * WAVE 155 (integrator; the finding lane 155S2 left open) — THE CALLER DOES NOT CHOOSE ITS OWN REPORT SCOPE.
 *
 * `agentIds` arrives from the client: the page resolves the seat's scope (resolveReportScope) and hands it to the browser,
 * which hands it back on every refresh. A server action is a public endpoint (CLAUDE.md §4), so an agent could post
 * `agentIds: null` and read the whole brokerage's source volumes, spend and attributed revenue — and, through the drilldown,
 * its recent Leads by name. The scope is now resolved HERE, from the session, by the same resolver the page uses, and the
 * request is only ever NARROWED by it:
 *   · a brokerage-wide seat (ceiling null) may ask for anything inside the tenant;
 *   · any other seat asking for "everything" (null) gets its own ceiling;
 *   · asking for specific agents returns only those inside the ceiling (none → a legitimately empty report).
 * The page and its client pass the scope this same resolver produced, so what a legitimate caller sees does not change.
 * No session, or a scope that cannot be resolved → nobody ([]), never everybody.
 * @proofSeam scripts/wave155-ungated-deal-guard.ts
 */
async function capToSessionScope(brokerageId: string, requested: string[] | null): Promise<string[] | null> {
  const { getAgentContext } = await import("@/lib/identity/get-agent-context")
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId) return []
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { resolveReportScope } = await import("@/lib/kernel/reporting-scope")
  // The scope reader takes the service client with the SESSION's ids (as the page does): the office hierarchy it reads is
  // not visible to every seat, and a hidden row must not narrow or widen the answer.
  const scope = await resolveReportScope(createServiceClient(), { userType: ctx.userType, userId: ctx.userId, agentId: ctx.agentId ?? "", brokerageId, teamId: ctx.teamId })
  const ceiling = scope.agentIds ? scope.agentIds.filter(Boolean) : null
  if (ceiling === null) return requested
  if (requested === null) return ceiling
  const allowed = new Set(ceiling)
  return requested.filter((id) => allowed.has(id))
}

// ─────────────────────────────────────────────────────────────────────────────
// getSourcePerformance — main listing view
// ─────────────────────────────────────────────────────────────────────────────

export async function getSourcePerformance(
  filter: SourceAnalyticsFilter
): Promise<SourcePerformanceResult> {
  try {
    // WAVE 155 (lane 155S2): the tenant is the SESSION's; a filter naming another brokerage is refused
    // (requireCallerTenant → decideClaimedTenant). A refusal lands in the catch below, the shape every caller renders.
    const caller = await requireCallerTenant(filter.brokerageId)
    if (!caller.ok) throw new Error(caller.error)
    const brokerageId = caller.brokerageId
    const supabase = await createClient()
    const { agentId, agentIds, teamId, dateFrom, dateTo, sourceFamilies, sortBy = "volume", sortDir = "desc" } = filter
    const scopeIds = await resolveScopeAgentIds(supabase, { brokerageId, agentId, agentIds, teamId })

    // Build date constraints
    const fromDate = dateFrom ?? new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()
    const toDate = dateTo ?? new Date().toISOString()

    // ── 1. Contacts grouped by source + source_family ──────────────────────────
    let contactsQuery = supabase
      .from("contacts")
      .select("id, source, source_family, source_channel, source_subtype, agent_id, cost_per_record, acquisition_cost, campaign_attribution_id, created_at")
      .eq("brokerage_id", brokerageId)
      .gte("created_at", fromDate)
      .lte("created_at", toDate)
      .is("deleted_at", null)

    if (scopeIds) contactsQuery = contactsQuery.in("agent_id", scopeIds)
    if (sourceFamilies?.length) contactsQuery = contactsQuery.in("source_family", sourceFamilies)

    const { data: contacts, error: cErr } = await contactsQuery
    if (cErr) throw cErr

    // ── 2. Leads grouped by source ─────────────────────────────────────────────
    // acquisition_cost (m634, applied live 2026-09-15) is the TENANT-paid lead cost (lane 88B: the
    // tenant's campaign cost share — lib/contact-promotion/acquisition-cost.ts). cost_per_record is
    // still selected: it is the PLATFORM-paid raw cost the platform-only ledger reconcile reads.
    let leadsQuery = supabase
      .from("leads")
      .select("id, source, source_family, source_channel, agent_id, cost_per_record, acquisition_cost, campaign_attribution_id, lifecycle_state, created_at, contact_id")
      .eq("brokerage_id", brokerageId)
      .gte("created_at", fromDate)
      .lte("created_at", toDate)

    if (scopeIds) leadsQuery = leadsQuery.in("agent_id", scopeIds)
    if (sourceFamilies?.length && !sourceFamilies.includes("contact_direct")) {
      leadsQuery = leadsQuery.in("source_family", sourceFamilies)
    }

    const { data: leads, error: lErr } = await leadsQuery
    if (lErr) throw lErr

    // ── 3. Raw scraped leads ────────────────────────────────────────────────────
    let rawQuery = supabase
      .from("raw_scraped_leads")
      .select("id, source, source_family, processing_status, created_at, lead_id")
      .eq("brokerage_id", brokerageId)
      .gte("created_at", fromDate)
      .lte("created_at", toDate)

    if (sourceFamilies?.length && !sourceFamilies.includes("contact_direct") && !sourceFamilies.includes("lead")) {
      // raw only filter
    } else if (sourceFamilies?.length && !sourceFamilies.includes("raw")) {
      // skip raw entirely
      rawQuery = rawQuery.eq("id", "00000000-0000-0000-0000-000000000000") // no results
    }

    const { data: rawRecords } = await rawQuery

    // ── 4. Transactions with source attribution ────────────────────────────────
    let txQuery = supabase
      .from("transactions")
      .select(`
        id, source, source_family, purchase_price, commission_amount,
        status, close_date, agent_id, contact_id
      `)
      .eq("brokerage_id", brokerageId)
      .gte("created_at", fromDate)
      .lte("created_at", toDate)

    if (scopeIds) txQuery = txQuery.in("agent_id", scopeIds)

    const { data: transactions } = await txQuery

    // ── 5. Activities / appointments ───────────────────────────────────────────
    const { data: activities } = await supabase
      .from("activities")
      .select("id, contact_id, agent_id, activity_type")
      .eq("brokerage_id", brokerageId)
      .in("activity_type", ["appointment", "showing", "meeting", "call"])
      .gte("created_at", fromDate)
      .lte("created_at", toDate)

    // ── 6. Agent name lookup ───────────────────────────────────────────────────
    const allAgentIds = [
      ...new Set([
        ...(contacts?.map(c => c.agent_id) ?? []),
        ...(leads?.map(l => l.agent_id) ?? []),
        ...(transactions?.map(t => t.agent_id) ?? []),
      ].filter(Boolean))
    ]

    let agentNames: Record<string, string> = {}
    if (allAgentIds.length > 0) {
      const { data: agentRows } = await supabase
        .from("users")
        .select("id, first_name, last_name")
        .in("id", allAgentIds.slice(0, 100))
      agentRows?.forEach(a => { agentNames[a.id] = `${a.first_name ?? ""} ${a.last_name ?? ""}`.trim() })
    }

    // ── 7. Campaign name lookup ────────────────────────────────────────────────
    const campaignIds = [
      ...new Set([
        ...(contacts?.map(c => c.campaign_attribution_id).filter(Boolean) ?? []),
        ...(leads?.map(l => l.campaign_attribution_id).filter(Boolean) ?? []),
      ])
    ]
    let campaignNames: Record<string, string> = {}
    if (campaignIds.length > 0) {
      const { data: campaigns } = await supabase
        .from("marketing_campaigns")
        .select("id, campaign_name")
        .in("id", campaignIds as string[])
      campaigns?.forEach(c => { campaignNames[c.id] = c.campaign_name })
    }

    // ── 8. Build source map ────────────────────────────────────────────────────
    const sourceMap = new Map<string, SourceMetrics>()

    const getOrCreate = (source: string, family: SourceFamily, channel?: string | null, subtype?: string | null): SourceMetrics => {
      const key = `${source}::${family}`
      if (!sourceMap.has(key)) {
        sourceMap.set(key, {
          source: source || "unknown",
          source_family: family,
          source_channel: channel ?? null,
          source_subtype: subtype ?? null,
          vendor: vendorForSource(source || "unknown"),
          raw_record_count: 0,
          lead_count: 0,
          contact_count: 0,
          appointment_count: 0,
          transaction_count: 0,
          closed_count: 0,
          lead_to_contact_rate: 0,
          contact_to_appt_rate: 0,
          appt_to_transaction_rate: 0,
          close_rate: 0,
          diagnostic: null,
          total_spend: 0,
          revenue_attributed: 0,
          closed_without_commission: 0,
          roi_multiple: 0,
          cost_per_record: 0,
          cost_per_contact: 0,
          cost_per_conversion: 0,
          agent_count: 0,
          top_agent_id: null,
          top_agent_name: null,
          campaign_id: null,
          campaign_name: null,
          created_at_oldest: null,
          created_at_newest: null,
        })
      }
      return sourceMap.get(key)!
    }

    // Process raw records
    rawRecords?.forEach(r => {
      const m = getOrCreate(r.source ?? "scraped", "raw")
      m.raw_record_count++
      if (r.lead_id) m.lead_count++
    })

    // Process leads
    const leadAgentCounts: Record<string, Record<string, number>> = {}
    leads?.forEach(l => {
      const family = (l.source_family as SourceFamily) ?? "lead"
      const m = getOrCreate(l.source ?? "manual_entry", family, l.source_channel)
      m.lead_count++
      // Lane 88B — TENANT-paid spend only (acquisition_cost); the old cost_per_record fallback put
      // the platform's scrape cost on the tenant's source report. Same rule as
      // source-conversion-runner.ts::loadSourceConversions (tenantPaidLeadSpend).
      m.total_spend += tenantPaidLeadSpend(l as { acquisition_cost?: number | null })
      if (l.contact_id) m.contact_count++
      if (l.campaign_attribution_id && !m.campaign_id) {
        m.campaign_id = l.campaign_attribution_id
        m.campaign_name = campaignNames[l.campaign_attribution_id] ?? null
      }
      if (l.created_at) {
        if (!m.created_at_oldest || l.created_at < m.created_at_oldest) m.created_at_oldest = l.created_at
        if (!m.created_at_newest || l.created_at > m.created_at_newest) m.created_at_newest = l.created_at
      }
      if (l.agent_id) {
        const key = `${l.source}::${family}`
        if (!leadAgentCounts[key]) leadAgentCounts[key] = {}
        leadAgentCounts[key][l.agent_id] = (leadAgentCounts[key][l.agent_id] ?? 0) + 1
      }
    })

    // Process contacts
    const contactAgentCounts: Record<string, Record<string, number>> = {}
    // contact_id → the sourceMap key, so engagement can be attributed per source.
    const contactSourceKey = new Map<string, string>()
    contacts?.forEach(c => {
      const family = (c.source_family as SourceFamily) ?? "contact_direct"
      const m = getOrCreate(c.source ?? "website", family, c.source_channel, c.source_subtype)
      contactSourceKey.set(c.id, `${m.source}::${m.source_family}`)
      m.contact_count++
      // Lane 88B — TENANT-paid spend only (acquisition_cost), same rule as the lead rows above.
      m.total_spend += tenantPaidLeadSpend(c as { acquisition_cost?: number | null })
      if (c.campaign_attribution_id && !m.campaign_id) {
        m.campaign_id = c.campaign_attribution_id
        m.campaign_name = campaignNames[c.campaign_attribution_id] ?? null
      }
      if (c.created_at) {
        if (!m.created_at_oldest || c.created_at < m.created_at_oldest) m.created_at_oldest = c.created_at
        if (!m.created_at_newest || c.created_at > m.created_at_newest) m.created_at_newest = c.created_at
      }
      if (c.agent_id) {
        const key = `${c.source}::${family}`
        if (!contactAgentCounts[key]) contactAgentCounts[key] = {}
        contactAgentCounts[key][c.agent_id] = (contactAgentCounts[key][c.agent_id] ?? 0) + 1
      }
    })

    // Process activities (appointments)
    activities?.forEach(a => {
      // Match appointment to source via contact
      const contact = contacts?.find(c => c.id === a.contact_id)
      if (contact) {
        const family = (contact.source_family as SourceFamily) ?? "contact_direct"
        const m = getOrCreate(contact.source ?? "website", family)
        m.appointment_count++
      }
    })

    // Process transactions
    transactions?.forEach(t => {
      const family = (t.source_family as SourceFamily) ?? "lead"
      const sourceKey = t.source ?? "unknown"
      const m = getOrCreate(sourceKey, family)
      m.transaction_count++
      // CLOSED is the canonical pipeline column (closed + funded — `completed` is no transaction status).
      if (inPipelineColumn(t.status, "closed")) {
        m.closed_count++
        // Revenue is the RECORDED commission only (owner ruling: no figure nobody entered). A closed deal with none
        // recorded adds 0 and is counted, so the surface says how many closed deals the revenue leaves out.
        const recorded = recordedCommission(t.commission_amount)
        if (recorded != null) m.revenue_attributed += recorded
        else m.closed_without_commission++
      }
    })

    // Compute derived metrics for each source
    for (const m of sourceMap.values()) {
      const key = `${m.source}::${m.source_family}`
      const agentMap = contactAgentCounts[key] ?? leadAgentCounts[key] ?? {}
      const agentCountsArr = (Object.entries(agentMap) as Array<[string, number]>).sort((a, b) => b[1] - a[1])
      m.agent_count = agentCountsArr.length
      if (agentCountsArr.length > 0) {
        m.top_agent_id = agentCountsArr[0][0]
        m.top_agent_name = agentNames[agentCountsArr[0][0]] ?? null
      }

      // Conversion rates
      const upstream = m.source_family === "raw"
        ? m.raw_record_count
        : m.source_family === "lead"
          ? m.lead_count
          : m.contact_count

      if (m.source_family !== "contact_direct" && m.lead_count > 0) {
        m.lead_to_contact_rate = m.contact_count > 0
          ? Math.round((m.contact_count / m.lead_count) * 100)
          : 0
      }

      if (m.contact_count > 0) {
        m.contact_to_appt_rate = Math.round((m.appointment_count / m.contact_count) * 100)
      }
      if (m.appointment_count > 0) {
        m.appt_to_transaction_rate = Math.round((m.transaction_count / m.appointment_count) * 100)
      }
      if (upstream > 0) {
        m.close_rate = Math.round((m.closed_count / upstream) * 100)
      }

      // ROI
      if (m.total_spend > 0) {
        m.roi_multiple = parseFloat((m.revenue_attributed / m.total_spend).toFixed(2))
        m.cost_per_record = parseFloat((m.total_spend / Math.max(upstream, 1)).toFixed(2))
        m.cost_per_contact = parseFloat((m.total_spend / Math.max(m.contact_count, 1)).toFixed(2))
        // Cost-per-CONVERSION — the brokerage lead-cost report's headline: what a closed deal
        // from this source/channel actually cost. Denominator is closed_count, not contact_count
        // or upstream — a source can be cheap per-contact and still be a money pit if nothing
        // it produces ever closes. Stays 0 (never divides, never fabricates) with no closes yet.
        if (m.closed_count > 0) {
          m.cost_per_conversion = parseFloat((m.total_spend / m.closed_count).toFixed(2))
        }
      }
    }

    // ── Engagement per source: replies to our outbound touches ────────────────
    // The discriminator is ENGAGEMENT vs DOWNSTREAM CONVERSION. Open tracking does
    // not exist on messages, so reply rate carries it (the stronger signal anyway).
    const sentBySource = new Map<string, number>()
    const repliedBySource = new Map<string, number>()
    const allContactIds = [...contactSourceKey.keys()]
    if (allContactIds.length > 0) {
      const { data: msgs } = await supabase
        .from("messages")
        .select("contact_id, direction")
        .eq("brokerage_id", brokerageId)
        .in("contact_id", allContactIds.slice(0, 1000))
        .gte("created_at", fromDate)
      for (const m of (msgs ?? []) as Array<{ contact_id: string; direction: string | null }>) {
        const src = contactSourceKey.get(m.contact_id)
        if (!src) continue
        const bucket = m.direction === "inbound" ? repliedBySource : sentBySource
        bucket.set(src, (bucket.get(src) ?? 0) + 1)
      }
    }

    let sources = Array.from(sourceMap.values())

    // Brokerage medians — "low" must be relative to this brokerage, not absolute.
    const median = (xs: number[]) => {
      const v = xs.filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
      return v.length === 0 ? 0 : v[Math.floor(v.length / 2)]
    }
    const benchmarks = {
      leadToContactRate: median(sources.map((x) => x.lead_to_contact_rate)),
      contactToApptRate: median(sources.map((x) => x.contact_to_appt_rate)),
      earlyStepReplyRate: median(
        sources.map((x) => {
          const k = `${x.source}::${x.source_family}`
          const sent = sentBySource.get(k) ?? 0
          return sent > 0 ? (repliedBySource.get(k) ?? 0) / sent : 0
        }),
      ),
    }
    for (const m of sources) {
      const key = `${m.source}::${m.source_family}`
      const sent = sentBySource.get(key) ?? 0
      m.diagnostic = diagnoseSource({
        leadToContactRate: m.lead_to_contact_rate,
        contactToApptRate: m.contact_to_appt_rate,
        closeRate: m.close_rate,
        earlyStepOpenRate: null,
        earlyStepReplyRate: sent > 0 ? (repliedBySource.get(key) ?? 0) / sent : null,
        sentVolume: sent,
        benchmarks,
      })
    }


    // Sort
    const sortFn: Record<string, (a: SourceMetrics, b: SourceMetrics) => number> = {
      roi: (a, b) => b.roi_multiple - a.roi_multiple,
      volume: (a, b) => b.contact_count - a.contact_count,
      revenue: (a, b) => b.revenue_attributed - a.revenue_attributed,
      appt_rate: (a, b) => b.contact_to_appt_rate - a.contact_to_appt_rate,
      close_rate: (a, b) => b.close_rate - a.close_rate,
      cost_efficiency: (a, b) => a.cost_per_contact - b.cost_per_contact,
    }
    const fn = sortFn[sortBy] ?? sortFn.volume
    sources.sort(fn)
    if (sortDir === "asc") sources.reverse()

    // Summary
    const allSources = sources
    const summary = {
      total_sources: allSources.length,
      total_contacts: allSources.reduce((s, x) => s + x.contact_count, 0),
      total_leads: allSources.reduce((s, x) => s + x.lead_count, 0),
      total_raw_records: allSources.reduce((s, x) => s + x.raw_record_count, 0),
      total_transactions: allSources.reduce((s, x) => s + x.transaction_count, 0),
      total_revenue: allSources.reduce((s, x) => s + x.revenue_attributed, 0),
      closed_without_commission: allSources.reduce((s, x) => s + x.closed_without_commission, 0),
      top_roi_source: allSources.sort((a, b) => b.roi_multiple - a.roi_multiple)[0]?.source ?? null,
      top_volume_source: allSources.sort((a, b) => b.contact_count - a.contact_count)[0]?.source ?? null,
      top_direct_source: allSources
        .filter(s => s.source_family === "contact_direct")
        .sort((a, b) => b.close_rate - a.close_rate)[0]?.source ?? null,
    }

    // ── Lead cost by source, reconciled to the platform vendor ledger (lane 82B) ──
    // Lane 88B: this is the PLATFORM's economics (raw acquisition is platform-paid — owner: "not what
    // was included in their subscription like raw lead acquisition, enrichment which are platform
    // paid"), so it is computed and returned ONLY for a platform-staff session. Identity from the
    // SESSION (CLAUDE.md §4), platform staff from platform_role (isPlatformStaffIdentity); a refused
    // profile read is NOT platform (fail closed — the tenant simply gets no ledger).
    let lead_cost_ledger: LeadCostLedger | undefined
    const { data: { user: viewer } } = await supabase.auth.getUser()
    let platformViewer = false
    if (viewer) {
      const { data: viewerRow, error: viewerErr } = await supabase.from("users")
        .select("user_type, platform_role").eq("id", viewer.id).maybeSingle()
      if (viewerErr) console.warn("[source-analytics] viewer profile read refused — platform ledger withheld:", viewerErr.message)
      const v = (viewerRow ?? null) as { user_type?: string | null; platform_role?: string | null } | null
      platformViewer = !viewerErr && isPlatformStaffIdentity(v?.user_type ?? null, v?.platform_role ?? null)
    }
    if (platformViewer) {
      // Rows booked by bookSourceSpend carry usage_type = the SourceKey, so the ledger read is
      // scoped to scraping spend only (skip-trace/AI/etc. never enter this reconcile).
      const { data: ledgerRows, error: ledgerErr } = await supabase
        .from("vendor_usage_tracking")
        .select("vendor_name, total_cost")
        .eq("brokerage_id", brokerageId)
        .in("usage_type", ALL_SOURCE_KEYS as string[])
        .gte("created_at", fromDate)
        .lte("created_at", toDate)
      if (ledgerErr) console.warn("[source-analytics] vendor ledger read refused — lead cost shows recorded cost only:", ledgerErr.message)
      lead_cost_ledger = leadCostBySource(
        [
          ...((leads ?? []) as Array<{ source: string | null; source_channel: string | null; cost_per_record: number | null; acquisition_cost?: number | null }>),
        ],
        (ledgerRows ?? []) as Array<{ vendor_name: string | null; total_cost: number | null }>,
      )
    }

    return { success: true, sources, summary, lead_cost_ledger }
  } catch (err) {
    console.error("[source-analytics] getSourcePerformance error:", err)
    return {
      success: false,
      sources: [],
      summary: {
        total_sources: 0, total_contacts: 0, total_leads: 0,
        total_raw_records: 0, total_transactions: 0, total_revenue: 0, closed_without_commission: 0,
        top_roi_source: null, top_volume_source: null, top_direct_source: null,
      },
      error: err instanceof Error ? err.message : "Failed to load source performance",
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// getSourceDrilldown — individual source detail
// ─────────────────────────────────────────────────────────────────────────────

export async function getSourceDrilldown(
  claimedBrokerageId: string,
  sourceKey: string, // format: "source_name::source_family"
  /** Lane 90A: the resolved scope (see SourceAnalyticsFilter.agentIds) — was a single users.id that matched nothing. */
  scopeAgentIds?: string[] | null,
  dateFrom?: string,
  dateTo?: string
): Promise<SourceDrilldownResult> {
  try {
    // WAVE 155 (lane 155S2): the SESSION's tenant; an argument naming another brokerage is refused (catch → refusal shape).
    const caller = await requireCallerTenant(claimedBrokerageId)
    if (!caller.ok) throw new Error(caller.error)
    const brokerageId = caller.brokerageId
    const supabase = await createClient()
    const [sourceName, sourceFamily] = sourceKey.split("::")
    const fromDate = dateFrom ?? new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()
    const toDate = dateTo ?? new Date().toISOString()
    // The request is capped to the session's own report scope (capToSessionScope) before ANY read below uses it.
    const scopeIds: string[] | null = await capToSessionScope(brokerageId, scopeAgentIds ?? null)

    // Build base metrics via getSourcePerformance filtered to this source
    const perfResult = await getSourcePerformance({
      brokerageId,
      agentIds: scopeIds,
      dateFrom: fromDate,
      dateTo: toDate,
    })
    const source = perfResult.sources.find(
      s => s.source === sourceName && s.source_family === sourceFamily
    ) ?? null

    // Recent contacts
    let contactsQuery = supabase
      .from("contacts")
      .select("id, first_name, last_name, email, created_at, status, agent_id")
      .eq("brokerage_id", brokerageId)
      .eq("source", sourceName)
      .eq("source_family", sourceFamily as SourceFamily)
      .gte("created_at", fromDate)
      .order("created_at", { ascending: false })
      .limit(20)
    if (scopeIds) contactsQuery = contactsQuery.in("agent_id", scopeIds)
    const { data: recentContacts } = await contactsQuery

    // Recent leads (for raw/lead families)
    // LEADS BELONG TO THE BROKERAGE (CLAUDE.md §5): an agent sees Contacts, never the Lead queue. Named recent Leads are read
    // only for a seat the one lead-visibility resolver admits (the lead desk); everyone else gets the source's counts above
    // and an empty list here.
    let recentLeadsData: SourceDrilldownResult["recent_leads"] = []
    const { resolveLeadVisibilityForSession } = await import("@/lib/auth/lead-visibility")
    const leadDesk = await resolveLeadVisibilityForSession(supabase as never)
    if (sourceFamily !== "contact_direct" && leadDesk.allowed) {
      let leadsQuery = supabase
        .from("leads")
        .select("id, first_name, last_name, lead_stage, created_at")
        .eq("brokerage_id", brokerageId)
        .eq("source", sourceName)
        .gte("created_at", fromDate)
        .order("created_at", { ascending: false })
        .limit(15)
      if (scopeIds) leadsQuery = leadsQuery.in("agent_id", scopeIds)
      const { data: leadsData } = await leadsQuery
      recentLeadsData = leadsData?.map(l => ({
        id: l.id,
        first_name: l.first_name ?? "",
        last_name: l.last_name ?? "",
        lead_stage: l.lead_stage ?? null,
        created_at: l.created_at,
      })) ?? []
    }

    // Recent transactions
    let txQuery = supabase
      .from("transactions")
      .select("id, deal_name, purchase_price, commission_amount, status, close_date, agent_id")
      .eq("brokerage_id", brokerageId)
      .eq("source", sourceName)
      .gte("created_at", fromDate)
      .order("created_at", { ascending: false })
      .limit(10)
    if (scopeIds) txQuery = txQuery.in("agent_id", scopeIds)
    const { data: txData } = await txQuery

    // Agent name lookup
    const agentIds = [...new Set([
      ...(recentContacts?.map(c => c.agent_id).filter(Boolean) ?? []),
      ...(txData?.map(t => t.agent_id).filter(Boolean) ?? []),
    ])]
    let agentNames: Record<string, string> = {}
    if (agentIds.length > 0) {
      // Lane 90A: these are agents.id values (contacts / transactions.agent_id
      // → agents), so the name lives one hop away on the agents → users join.
      // Looking them up in `users` by id matched nothing (CLAUDE.md §3) and
      // every recent contact rendered without an agent name.
      const { data: agentRows, error: agentRowsError } = await supabase
        .from("agents")
        .select("id, users(first_name, last_name)")
        .in("id", agentIds.slice(0, 50))
      if (agentRowsError) console.error("[source-analytics] agent name read refused:", agentRowsError.message)
      // The generated types read the to-one `users` embed as an array; it is one
      // row (agents.user_id → users.id) — same handling as the pipeline page.
      ;(agentRows ?? []).forEach((a: any) => {
        const u = (Array.isArray(a.users) ? a.users[0] : a.users) as { first_name?: string | null; last_name?: string | null } | null
        agentNames[a.id] = `${u?.first_name ?? ""} ${u?.last_name ?? ""}`.trim()
      })
    }

    // Revenue in both breakdowns below is the RECORDED commission on a CLOSED deal (same rule as getSourcePerformance):
    // an open deal has earned nothing yet, and a closed deal with none recorded adds 0 and is counted instead.
    const foldDealRevenue = (
      entry: { revenue: number; closed_without_commission: number },
      t: { status: string | null; commission_amount?: number | string | null },
    ) => {
      if (!inPipelineColumn(t.status, "closed")) return
      const recorded = recordedCommission(t.commission_amount)
      if (recorded != null) entry.revenue += recorded
      else entry.closed_without_commission++
    }

    // Monthly timeline
    type TimelineEntry = { contacts: number; leads: number; transactions: number; revenue: number; closed_without_commission: number }
    const emptyMonth = (): TimelineEntry => ({ contacts: 0, leads: 0, transactions: 0, revenue: 0, closed_without_commission: 0 })
    const timelineMap = new Map<string, TimelineEntry>()
    recentContacts?.forEach(c => {
      const month = c.created_at.slice(0, 7)
      const entry = timelineMap.get(month) ?? emptyMonth()
      entry.contacts++
      timelineMap.set(month, entry)
    })
    recentLeadsData.forEach(l => {
      const month = l.created_at.slice(0, 7)
      const entry = timelineMap.get(month) ?? emptyMonth()
      entry.leads++
      timelineMap.set(month, entry)
    })
    txData?.forEach(t => {
      const month = (t.close_date ?? "").slice(0, 7)
      if (!month) return
      const entry = timelineMap.get(month) ?? emptyMonth()
      entry.transactions++
      foldDealRevenue(entry, t)
      timelineMap.set(month, entry)
    })
    const timeline = Array.from(timelineMap.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([month, data]) => ({ month, ...data }))

    // Agent breakdown
    type AgentEntry = { contact_count: number; transaction_count: number; revenue: number; closed_without_commission: number }
    const emptyAgent = (): AgentEntry => ({ contact_count: 0, transaction_count: 0, revenue: 0, closed_without_commission: 0 })
    const agentPerfMap = new Map<string, AgentEntry>()
    recentContacts?.forEach(c => {
      if (!c.agent_id) return
      const entry = agentPerfMap.get(c.agent_id) ?? emptyAgent()
      entry.contact_count++
      agentPerfMap.set(c.agent_id, entry)
    })
    txData?.forEach(t => {
      if (!t.agent_id) return
      const entry = agentPerfMap.get(t.agent_id) ?? emptyAgent()
      entry.transaction_count++
      foldDealRevenue(entry, t)
      agentPerfMap.set(t.agent_id, entry)
    })
    const agents = Array.from(agentPerfMap.entries())
      .map(([agent_id, data]) => ({
        agent_id,
        agent_name: agentNames[agent_id] ?? "Unknown",
        ...data,
      }))
      .sort((a, b) => b.contact_count - a.contact_count)

    return {
      success: true,
      source,
      recent_contacts: recentContacts?.map(c => ({
        id: c.id,
        first_name: c.first_name ?? "",
        last_name: c.last_name ?? "",
        email: c.email ?? null,
        created_at: c.created_at,
        status: c.status ?? null,
        agent_name: c.agent_id ? agentNames[c.agent_id] ?? null : null,
      })) ?? [],
      recent_leads: recentLeadsData,
      recent_transactions: txData?.map(t => ({
        id: t.id,
        deal_name: t.deal_name ?? null,
        purchase_price: t.purchase_price ?? null,
        status: t.status,
        close_date: t.close_date ?? null,
        agent_name: t.agent_id ? agentNames[t.agent_id] ?? null : null,
      })) ?? [],
      timeline,
      agents,
      ai_summary: null,
    }
  } catch (err) {
    console.error("[source-analytics] getSourceDrilldown error:", err)
    return {
      success: false,
      source: null,
      recent_contacts: [],
      recent_leads: [],
      recent_transactions: [],
      timeline: [],
      agents: [],
      ai_summary: null,
      error: err instanceof Error ? err.message : "Failed to load source drilldown",
    }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// generateSourceAIInsights — AI natural language summary
// ─────────────────────────────────────────────────────────────────────────────

export async function generateSourceAIInsights(
  brokerageId: string,
  sources: SourceMetrics[],
  summaryContext?: string
): Promise<{ success: boolean; insights: string; error?: string }> {
  // WAVE 155 (lane 155S2): THE GATE, before the model — the AI cost was booked to the ARGUMENT's brokerage with no session.
  // The tenant is the session's; an argument naming another brokerage is refused (requireCallerTenant).
  const caller = await requireStaffCallerTenant(brokerageId)
  if (!caller.ok) return { success: false, insights: "", error: caller.error }
  const sessionBrokerageId = caller.brokerageId
  return ledgered("session", { action: "analytics.source_insights.generate", subject: { type: "brokerage", id: sessionBrokerageId }, riskClass: "LOW_RISK_WRITE", detail: { sources: sources.length } }, async () => {
  try {
    const topRoi = sources.filter(s => s.roi_multiple > 0).sort((a, b) => b.roi_multiple - a.roi_multiple).slice(0, 3)
    const topVolume = [...sources].sort((a, b) => b.contact_count - a.contact_count).slice(0, 3)
    const directSources = sources.filter(s => s.source_family === "contact_direct")
    const rawSources = sources.filter(s => s.source_family === "raw")
    const paidSources = sources.filter(s => s.total_spend > 0 && s.roi_multiple < 2)

    const prompt = `You are analyzing source analytics for a real estate brokerage. Provide natural language insights (3-5 paragraphs) explaining performance patterns.

Source Performance Data:
${JSON.stringify({
  total_sources: sources.length,
  top_roi_sources: topRoi.map(s => ({ source: s.source, family: s.source_family, roi: `${s.roi_multiple}x`, revenue: `$${s.revenue_attributed.toFixed(0)}`, revenue_note: closedWithoutCommissionNote(s.closed_without_commission) })),
  closed_deals_without_commission_recorded: sources.reduce((n, s) => n + (s.closed_without_commission ?? 0), 0),
  top_volume_sources: topVolume.map(s => ({ source: s.source, family: s.source_family, contacts: s.contact_count, close_rate: `${s.close_rate}%` })),
  direct_contact_sources: directSources.map(s => ({ source: s.source, contacts: s.contact_count, appt_rate: `${s.contact_to_appt_rate}%`, close_rate: `${s.close_rate}%` })),
  raw_acquisition_sources: rawSources.map(s => ({ source: s.source, raw: s.raw_record_count, promoted_to_lead: s.lead_count, converted_to_contact: s.contact_count })),
  underperforming_paid: paidSources.map(s => ({ source: s.source, spend: `$${s.total_spend.toFixed(0)}`, roi: `${s.roi_multiple}x`, cost_per_contact: `$${s.cost_per_contact.toFixed(0)}` })),
}, null, 2)}

${summaryContext ? `Additional context: ${summaryContext}` : ""}

Explain:
1. Which source family is performing strongest and why (raw vs lead vs direct-contact)
2. Where in the funnel breakdown is occurring for underperforming sources
3. How agent response time or assignment speed is affecting direct-contact source performance
4. Where AI ISA or automation may be helping or hurting specific sources
5. Cost efficiency comparisons between paid and organic sources

Keep the tone analytical and actionable. Reference specific source names and numbers.`

    const { text } = await generateTextRouted({
      feature: "unspecified",
      system: "You are a real estate analytics expert providing source attribution insights for brokers and agents.",
      prompt,
      temperature: 0.4,
      brokerageId: sessionBrokerageId,
    })

    return { success: true, insights: text }
  } catch (err) {
    return {
      success: false,
      insights: "",
      error: err instanceof Error ? err.message : "AI insights generation failed",
    }
  }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// generateSourceAISummaryForSource — per-source AI summary
// ─────────────────────────────────────────────────────────────────────────────

export async function generateSourceAISummaryForSource(
  brokerageId: string,
  source: SourceMetrics,
  timeline: Array<{ month: string; contacts: number; leads: number; transactions: number; revenue: number }>,
  agents: Array<{ agent_id: string; agent_name: string; contact_count: number; transaction_count: number; revenue: number }>
): Promise<{ success: boolean; summary: string; error?: string }> {
  // WAVE 155 (lane 155S2): THE GATE, before the model (same rule as generateSourceAIInsights above).
  const caller = await requireStaffCallerTenant(brokerageId)
  if (!caller.ok) return { success: false, summary: "", error: caller.error }
  const sessionBrokerageId = caller.brokerageId
  return ledgered("session", { action: "analytics.source_summary.generate", subject: { type: "lead_source", ref: source.source }, riskClass: "LOW_RISK_WRITE", detail: { source_family: source.source_family } }, async () => {
  try {
    const prompt = `Analyze this single real estate acquisition source and provide a 2-3 paragraph performance summary.

Source: ${source.source}
Source Family: ${source.source_family} (${source.source_family === "raw" ? "pre-consent acquisition, requires enrichment and qualification" : source.source_family === "lead" ? "lead-level entry, pre-contact qualification" : "direct consented contact entry, customer-facing"})
Funnel:
${source.source_family === "raw" ? `- Raw records: ${source.raw_record_count}
- Promoted to lead: ${source.lead_count} (${source.raw_record_count > 0 ? Math.round(source.lead_count / source.raw_record_count * 100) : 0}%)` : ""}
${source.source_family !== "contact_direct" ? `- Converted to contact: ${source.contact_count} (${source.lead_to_contact_rate}% of leads)` : `- Direct contacts created: ${source.contact_count}`}
- Appointments: ${source.appointment_count} (${source.contact_to_appt_rate}% of contacts)
- Transactions: ${source.transaction_count}
- Closed: ${source.closed_count} (${source.close_rate}% close rate)

Financial:
- Total spend: $${source.total_spend.toFixed(0)}
- Revenue attributed (recorded commission only): $${source.revenue_attributed.toFixed(0)}${closedWithoutCommissionNote(source.closed_without_commission) ? `\n- ${closedWithoutCommissionNote(source.closed_without_commission)}` : ""}
- ROI: ${source.roi_multiple}x
- Cost per contact: $${source.cost_per_contact.toFixed(0)}

Agents working this source: ${agents.length}
Top agent: ${agents[0]?.agent_name ?? "N/A"} (${agents[0]?.contact_count ?? 0} contacts)

Monthly trend: ${JSON.stringify(timeline.slice(-6))}

Explain what's working, where breakdown is happening, and what action should be taken.`

    const { text } = await generateTextRouted({
      feature: "unspecified",
      system: "You are a real estate analytics expert providing source performance summaries.",
      prompt,
      temperature: 0.3,
      brokerageId: sessionBrokerageId,
    })

    return { success: true, summary: text }
  } catch (err) {
    return {
      success: false,
      summary: "",
      error: err instanceof Error ? err.message : "Failed to generate source summary",
    }
  }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// exportSourceCSV — returns CSV string
// ──────────────────────────────────────────────────────────────────────────���──

export async function exportSourceCSV(
  filter: SourceAnalyticsFilter
): Promise<{ success: boolean; csv: string; error?: string }> {
  try {
    const result = await getSourcePerformance(filter)
    if (!result.success) return { success: false, csv: "", error: result.error }

    const headers = [
      "Source", "Source Family", "Channel", "Subtype", "Vendor",
      "Raw Records", "Leads", "Contacts", "Appointments", "Transactions", "Closed",
      "Lead→Contact Rate", "Contact→Appt Rate", "Close Rate",
      "Total Spend", "Revenue Attributed", "Closed Deals With No Commission Recorded (not in revenue)", "ROI Multiple", "Cost Per Contact", "Cost Per Conversion",
      "Top Agent", "Campaign",
    ]

    const rows = result.sources.map(s => [
      s.source, s.source_family, s.source_channel ?? "", s.source_subtype ?? "", s.vendor ?? "",
      s.raw_record_count, s.lead_count, s.contact_count, s.appointment_count, s.transaction_count, s.closed_count,
      `${s.lead_to_contact_rate}%`, `${s.contact_to_appt_rate}%`, `${s.close_rate}%`,
      `$${s.total_spend.toFixed(2)}`, `$${s.revenue_attributed.toFixed(2)}`, s.closed_without_commission, `${s.roi_multiple}x`, `$${s.cost_per_contact.toFixed(2)}`, `$${s.cost_per_conversion.toFixed(2)}`,
      s.top_agent_name ?? "", s.campaign_name ?? "",
    ])

    const csv = [headers, ...rows].map(row => row.map(v => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n")
    return { success: true, csv }
  } catch (err) {
    return { success: false, csv: "", error: err instanceof Error ? err.message : "Export failed" }
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// emailSourceReport — queue report email via email_queue
// ─────────────────────────────────────────────────────────────────────────────

export async function emailSourceReport(
  brokerageId: string,
  toEmail: string,
  toName: string,
  reportType: "brokerage" | "agent" | "team",
  filter: SourceAnalyticsFilter
): Promise<{ success: boolean; error?: string }> {
  // WAVE 155 (lane 155S2): THE GATE, before the report is built or queued — this queued an email of a brokerage's source
  // figures to any address, stamped with the ARGUMENT's brokerage, with no session. The tenant is the session's; an
  // argument (or a filter) naming another brokerage is refused; the report is built for the session tenant only.
  const caller = await requireCallerTenant(brokerageId)
  if (!caller.ok) return { success: false, error: caller.error }
  if (!decideClaimedTenant({ actingBrokerageId: caller.brokerageId, claimedBrokerageId: filter.brokerageId }).ok) {
    return { success: false, error: "Forbidden: that brokerage is not yours." }
  }
  const sessionBrokerageId = caller.brokerageId
  return ledgered("session", { action: "analytics.source_report.email", subject: { type: "email_queue", ref: "source_report" }, riskClass: "COMMUNICATION", detail: { report_type: reportType } }, async () => {
  try {
    const supabase = await createClient()
    const result = await getSourcePerformance({ ...filter, brokerageId: sessionBrokerageId })
    if (!result.success) return { success: false, error: result.error }

    const topSources = result.sources.slice(0, 5)
    const body = `
<h2>Source Analytics Report</h2>
<p>Report Type: ${reportType}</p>
<p>Period: ${filter.dateFrom ?? "last 12 months"} to ${filter.dateTo ?? "today"}</p>

<h3>Summary</h3>
<ul>
  <li>Total Sources: ${result.summary.total_sources}</li>
  <li>Total Contacts: ${result.summary.total_contacts}</li>
  <li>Total Leads: ${result.summary.total_leads}</li>
  <li>Total Transactions: ${result.summary.total_transactions}</li>
  <li>Total Revenue (recorded commission): $${result.summary.total_revenue.toFixed(0)}</li>${closedWithoutCommissionNote(result.summary.closed_without_commission) ? `
  <li>${closedWithoutCommissionNote(result.summary.closed_without_commission)}</li>` : ""}
  <li>Top ROI Source: ${result.summary.top_roi_source ?? "N/A"}</li>
  <li>Top Volume Source: ${result.summary.top_volume_source ?? "N/A"}</li>
</ul>

<h3>Top 5 Sources</h3>
<table border="1" cellpadding="4">
  <tr><th>Source</th><th>Family</th><th>Contacts</th><th>Close Rate</th><th>Revenue</th><th>ROI</th></tr>
  ${topSources.map(s => `<tr>
    <td>${s.source}</td>
    <td>${s.source_family}</td>
    <td>${s.contact_count}</td>
    <td>${s.close_rate}%</td>
    <td>$${s.revenue_attributed.toFixed(0)}</td>
    <td>${s.roi_multiple}x</td>
  </tr>`).join("")}
</table>
`

    const { error: notifyError } = await supabase.from("email_queue").insert({
      brokerage_id: sessionBrokerageId,
      to_email: toEmail,
      to_name: toName,
      subject: `Source Analytics Report - ${new Date().toLocaleDateString()}`,
      body,
      status: "pending",
      attempts: 0,
    })
    if (notifyError) console.warn("[source-analytics.ts] email_queue insert refused — the bell will not ring:", notifyError.message)

    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : "Email failed" }
  }
  })
}

// ─────────────────────────────────────────────────────────────────────────────
// TOMBSTONE: getSourceComparison + SourceComparisonResult were removed here.
// SURVIVOR: app/dashboard/analytics/source/source-analytics-client.tsx:501
//
//     const selectedSources = sources.filter(
//       s => selectedKeys.has(`${s.source}::${s.source_family}`))
//
// which is handed straight to <CompareDialog sources={selectedSources} />.
//
// This action was IMPORTED by that client and never called — the compare
// feature was fully built (row checkboxes, a Compare button gated on
// `selectedKeys.size >= 2`, and CompareDialog) and wired to the client-side
// filter instead. The two produced the same rows by construction: the user can
// only tick sources that are already rendered, and both filter on the identical
// `${source}::${source_family}` key.
//
// So the survivor is not merely equivalent, it is better on two counts. It
// needs no round-trip for data the page already holds; and it does not take
// `brokerageId: string` FROM THE CALLER, which this action did — a
// caller-supplied tenant handed to a server action is the IDOR shape CLAUDE.md
// §4 rules out, and it was live on this export.
//
// Nothing was merged onto the survivor because nothing was missing from it: the
// deleted function's whole body was `getSourcePerformance(...)` followed by the
// same key filter, and getSourcePerformance remains exported and reached.
//
// (This was first mistaken for a plain "dead import" and removed from the
// client alone. That left the action orphaned — capability deleted rather than
// resolved — and scripts/wired-surface-guard.ts caught it by name. A dead
// import whose target is a server action is never just a dead import: it is one
// half of an unwired pair, and it has to be decided, not swept.)

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
