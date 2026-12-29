/**
 * lib/kernel/command-center.ts
 *
 * Kernel load command for the Agent Command Center — the single operator
 * surface over the multi-manager runtime. Returns, as one normalized contract:
 *   1. Live managed-agent sessions (which manager is running on which entity,
 *      status, last event) — the "what are my agents doing right now" view.
 *   2. The agent-action APPROVAL QUEUE — proposed marketing_agent_actions +
 *      asset_manager_actions awaiting a human approver (the governance gate:
 *      proposed → approved/executing requires approved_by).
 *   3. Summary counts for the header.
 *
 * Service-role read (admin surface, gated at the page). NOT server-only by
 * convention so the simulator can drive it end-to-end against real rows; never
 * import from a client component. Zero mock data.
 */
import { isNoteForAgent } from "@/lib/agents/agent-client-messages"
import { createServiceClient } from "@/lib/supabase/service"
import { describeOutreachReason } from "@/lib/kernel/outreach-reasons"
import { lintSpamRisk } from "@/lib/kernel/email-deliverability"
import { loadContentApprovalActions, type ContentQueue } from "./approval-sources"
import { applyTenantScope, resolveTenantScope } from "./tenant-scope"
import { evaluateApprovalSla, type ApprovalSlaLevel } from "./approval-sla"
import { resolveActionManager, resolveCronManager, type ManagerKey } from "./manager-registry"
import { compliancePreflight } from "./manager-dissent"
import type { EgressScope } from "./egress-scope"

// Re-export so existing importers (simulators, server actions) keep working.
export { evaluateApprovalSla }
export type { ApprovalSlaLevel }

export type ManagerSessionStatus = "running" | "idle" | "terminated" | "error"

// Mirrors the managed_agent_sessions.status CHECK (scripts/check-vocabularies.ts:901).
const MANAGER_SESSION_STATUSES: readonly ManagerSessionStatus[] = ["running", "idle", "terminated", "error"]

/** Boundary narrower for ManagerSessionStatus — the door a DB-row status walks through before it
 *  may sit on a CommandCenterSession. The CHECK guarantees membership; a miss means the cache and
 *  database have drifted. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
function isManagerSessionStatus(v: unknown): v is ManagerSessionStatus {
  return typeof v === "string" && (MANAGER_SESSION_STATUSES as readonly string[]).includes(v)
}

/** Outbound CLIENT-FACING copy queues — broadcast/message content the Compliance Officer
 *  pre-flights for Fair Housing (no single-recipient consent to block on, so advisory-only).
 *  client_message is handled separately (it carries per-recipient consent → can hard-block). */
export const OUTBOUND_COPY_QUEUES = new Set<string>([
  "social", "newsletter", "direct_mail", "ad_creative", "predictive_listing", "blog", "podcast",
])
/** The human-readable copy keys across every content source's actionInput (lib/kernel/approval-sources).
 *  Whitelisted so the Fair Housing scan reads real copy, never URLs/ids/config. */
const COPY_KEYS = [
  "content", "content_preview", "subject", "subject_line", "body", "copy_text",
  "headline", "primary_text", "description", "call_to_action", "title", "excerpt",
] as const
/**
 * Pure: pull the outbound copy out of an action's input for the Fair Housing scan.
 *
 * THE WHOLE READABLE BODY (integrator, 2026-12-25; lane VE's O-VE-2): a stored newsletter is a JSON section list, and its
 * `content_preview` is the first 1,200 RAW characters of it — so the scan read JSON and never saw anything past that point, and an
 * issue whose problem sentence sat further down reported clean (CLAUDE.md §2 and §4: "nobody checked" must never read as "checked
 * and fine"). Where the source also carries `body_text` — the same stored content, whole and as a person reads it
 * (lib/kernel/approval-sources.ts newsletterReadingText) — the scan reads that IN PLACE OF the cut preview, so one phrase is not
 * counted twice. A source without `body_text` (blog, social, ads) is scanned exactly as before.
 */
export function extractProposalCopy(input: Record<string, unknown>): string {
  const whole = typeof input.body_text === "string" && input.body_text.trim() ? input.body_text : null
  return COPY_KEYS
    .map((k) => (k === "content_preview" && whole ? whole : typeof input[k] === "string" ? (input[k] as string) : ""))
    .filter(Boolean).join("  ")
}

export interface CommandCenterSession {
  id:          string
  agentKind:   string | null
  entityType:  string
  entityId:    string
  /** Tightened string → ManagerSessionStatus (2026-08-31): the vocabulary sat unused directly
   *  above while this field took anything. DB rows narrow through isManagerSessionStatus.
   *  (`entityId` above was dropped by accident in the same edit — the loader
   *  maps it at :428 and the session row renders it; the full tsc caught what
   *  the lane's scoped config could not, because the CLIENT is the importer.) */
  status:      ManagerSessionStatus
  createdAt:   string
  lastEventAt: string | null
  endedAt:     string | null
  /** 240-char preview of the manager's last message — merged from the retired
   *  /api/admin/agents/sessions list mode (§1.1, lane N3b 2026-09-01) so the
   *  operator sees WHAT the session last said, not just that it exists. */
  lastAgentMessage: string | null
}

/** One rubric evaluation row for a session — the outcome-grading trail written by
 *  app/api/webhooks/anthropic-agent into agent_outcome_evaluations. */
export interface ManagerSessionEvaluation {
  iteration:   number
  result:      string
  explanation: string | null
  inputTokens: number
  outputTokens: number
  cacheReadInputTokens: number
  evaluatedAt: string | null
}

/** Single-session drill-down — the detail mode /api/admin/agents/sessions?session_id=
 *  offered and the cockpit lacked. Loaded on demand by the session drawer. */
export interface ManagerSessionDetail {
  id:          string
  brokerageId: string
  agentKind:   string | null
  model:       string | null
  anthropicAgentId: string | null
  entityType:  string
  entityId:    string
  status:      ManagerSessionStatus
  stopReason:  string | null
  lastAgentMessage: string | null
  createdAt:   string
  lastEventAt: string | null
  endedAt:     string | null
  evaluations: ManagerSessionEvaluation[]
  /** The client messages THIS session drafted — read by managed_agent_session_id,
   *  the column every proposal stamps (lib/agents/agent-client-messages.ts:63). */
  clientMessages: ManagerSessionClientMessage[]
}

/** One client-message proposal a manager session produced, as the drawer lists it. */
export interface ManagerSessionClientMessage {
  id:         string
  audience:   string | null
  channel:    string | null
  subject:    string | null
  status:     string | null
  proposedAt: string | null
}

export interface CommandCenterAction {
  id:         string
  queue:      "marketing" | "asset" | "ads" | "client_message" | "held_send" | ContentQueue
  brokerageId: string
  actionType: string
  rationale:  string | null
  actionInput: Record<string, unknown>
  status:     string
  proposedAt: string | null
  ageHours:   number
  slaLevel:   ApprovalSlaLevel
  /** The Claude manager accountable for this activity on the egress (zero orphans). */
  managerKey:   ManagerKey
  managerLabel: string
  /** Compliance Officer PRE-FLIGHT verdict (client_message proposals only) — the consent +
   *  Fair Housing sign-off the human sees BEFORE approving. Absent for non-outbound queues. */
  compliance?: {
    status: "clear" | "advisory" | "blocked"; manager: ManagerKey; findings: string[]
    /** WHAT THE CONSENT HALF OF THE CHECK READ (wave 159 round QZ pass 9, lane WC — the review, owner: "Compliance check: cleared,
     *  consent verified" on a paid ad that has no recipient). compliancePreflight always runs the Fair Housing wording scan on the
     *  copy; its consent half only means something when a recipient's consent row was read:
     *    · "recipient" — a client message whose recipient's row was read (withdrawn, email and text opt-outs);
     *    · "unread"    — a client message whose recipient row could not be read (no id, no row, or a refused read): the gate
     *                    passed it with every flag false, which is "nobody checked", never "verified";
     *    · "none"      — broadcast copy (OUTBOUND_COPY_QUEUES): no single recipient, so no consent was checked.
     *  Absent on a verdict built elsewhere: the card claims the wording scan only. */
    consent?: "recipient" | "unread" | "none"
  }
  /** The managed_agent_sessions.id that proposed this action (marketing/asset/ads
   *  queues only) — lets the approver open the session transcript that led to
   *  this proposal instead of approving a rationale blind. */
  managedAgentSessionId?: string | null
  /** WAVE 159 round QZ (lane QA): the delegated-authority card facts for THIS viewer (lib/kernel/approval-authority.ts
   *  listDecisionCardsForActor) — whose work it is, why this person may act, who else may, and who it is routed to. Plain
   *  words only: names and seats, never contact details or ids. Absent when the card loader did not run. */
  authority?: { ownerName: string; whyYou: string; alternates: string[]; routedTo: string | null; revision: string | null } | null
  /** WAVE 159 round QZ pass 11 (lane YL): for a marketing piece, the outcomes THIS viewer's card door admits (lib/kernel/
   *  approval-sources.ts pieceDecisionsAtCard — the door's own check, asked, never run) and the door's words when Approve is closed.
   *  The card draws Approve and Reject exactly as these say. Absent: not asked (every other queue). */
  decide?: { approve: boolean; reject: boolean; approveWhy: string | null; unread?: true } | null
}

export interface ManagerBreakdownEntry {
  key:      ManagerKey
  label:    string
  /** Pending activities this manager is accountable for on the egress. */
  count:    number
  /** Of which, SLA-breached. */
  breached: number
}

/** One decision-signal task awaiting the agent's execution (source names the rail). */
export interface ClientDecisionLine {
  id: string
  source: "client_offer_decision" | "vendor_request" | "lender_condition"
  title: string
  description: string | null
  contactId: string | null
  transactionId: string | null
  dueDate: string | null
  createdAt: string | null
}

/** The decision-signal sources that lead the Command Center — a human said/asked
 *  something on a rail the agent must now execute. */
export const CLIENT_DECISION_SOURCES = [
  "client_offer_decision",
  "vendor_request",
  "lender_condition",
] as const

/** One scheduled loop's latest run, stamped with the manager that RUNS it (resolveCronManager). */
export interface CronOwnerLine {
  cronName:         string
  cronPath:         string
  status:           string | null
  startedAt:        string | null
  completedAt:      string | null
  recordsProcessed: number | null
  errorMessage:     string | null
  managerKey:       ManagerKey
  managerLabel:     string
}

export interface EconomicGraphSummary {
  since: string
  closings: number
  grossCents: number
  brokerageShareCents: number
  tenantCostCents: number
  contributionMarginCents: number
  summaryDrifts: number
  conservationFailures: number
  /** false when a ledger read was refused — the figures are a floor. */
  measured: boolean
}

export interface CommandCenterData {
  sessions:        CommandCenterSession[]
  pendingActions:  CommandCenterAction[]
  /** WAVE 157 (157R.2): every listed held send's totals (held / due to expire / expired), however old — the page shows the first
   *  `limit`; `unreadable` when the state walk was refused (nothing listed, said so). null outside a single tenant's broker view. */
  heldSendTotals?: HeldSendQueueTotals | { unreadable: string } | null
  /** Per-manager pending load — proves every activity has an accountable owner. */
  managerBreakdown: ManagerBreakdownEntry[]
  /** HEARTBEAT — the latest run of each scheduled loop in the last 24h, each stamped with
   *  its accountable manager through resolveCronManager (the registry's cron-ownership
   *  resolver, which had no product reader before this). Tenant-scoped rows only — a
   *  brokerage sees the loops that ran FOR it; platform scope sees every loop. */
  cronOwners:      CronOwnerLine[]
  /** Manager Daily Standup — each manager's 24h activity + what needs a human.
   *  The morning roll-call that heads the Command Center. */
  standup:         import("@/lib/intelligence/manager-standup").ManagerStandupLine[]
  /** Manager Weekly P&L — each manager's trailing-7d production vs the prior week.
   *  The outcome layer beneath the standup (did the AI workforce produce?). */
  weeklyPnl:       import("@/lib/intelligence/manager-weekly-pnl").ManagerWeeklyScorecard[]
  /** Unified governed-deliverables rail — every loop's gate proposals rolled up
   *  (how many AI deliverables this week, how many human-approved, by manager + loop). */
  deliverables:    import("@/lib/intelligence/deliverables-summary").DeliverablesSummary | null
  /** Recruiting Manager's retention board — the daily flight-risk scores made visible
   *  (who's trending down, how many at-risk, why). Brokerage-wide; null when unavailable. */
  retentionBoard:  import("@/lib/intelligence/retention-board").RetentionBoard | null
  /** Did the save-plays WORK — retained / lost / pending + win rate (the retention loop closed,
   *  the AI team's interventions made accountable). Brokerage-wide; null when unavailable. */
  retentionOutcomes: import("@/lib/intelligence/retention-outcomes").RetentionOutcomeBoard | null
  /** Education loop — per-agent skill freshness rolled up (how many agents have a stale
   *  skill, who's rustiest, in what). Brokerage-wide; null when unavailable. */
  skillBoard:      import("@/lib/intelligence/skill-freshness-board").SkillFreshnessBoard | null
  /** Agent-to-agent recruiting growth engine — revenue share paid across the network +
   *  the top-earning sponsors and their downline size. Brokerage-wide; null when unavailable. */
  revenueShareBoard: import("@/lib/intelligence/revenue-share-board").RevenueShareBoard | null
  /** AI-authored curriculum awaiting a human publish — the OS teaching itself to teach.
   *  Brokerage-wide; null when unavailable. */
  curriculumBoard: import("@/lib/intelligence/curriculum-board").CurriculumBoard | null
  /** THE ROI LEDGER — what the AI team EARNED in the trailing window, every number
   *  traced to ledger rows (attribution credits, calls, live bookings, sent drafts).
   *  The renewal argument, live. Brokerage-wide; null when unavailable. */
  roiLedger: import("@/lib/intelligence/roi-ledger").RoiLedger | null
  /** THE ECONOMIC GRAPH (wave 104, lane 104A) — the brokerage's ledger-derived contribution
   *  margin for the year and how many money summaries have drifted from the ledger
   *  (lib/kernel/economic-graph.ts + reconcileSummariesAgainstLedger). Brokerage-wide,
   *  admin-gated by this loader's caller; null when unavailable. */
  economicGraph: EconomicGraphSummary | null
  /** THE AI EXECUTIVE STANDUP — the weekly ROI-ranked org plan synthesized ACROSS every manager's output
   *  (retention flight-risk, WoW GCI swings, SLA-breached approval backlog, recruiting flywheel, enablement)
   *  and the single human ask. The executive layer above the per-manager P&L. Brokerage-wide; null when
   *  unavailable. */
  weeklyExecPlan: import("@/lib/intelligence/manager-weekly-exec-plan").WeeklyExecPlan | null
  /** THE BROKERAGE DIGITAL TWIN (wave 104B) — ONE derived representation: now / changed / at risk /
   *  capacity / objectives / economic, every conclusion with an evidence ref
   *  (lib/kernel/brokerage-twin.ts). Brokerage-wide, or a TEAM's own board under a team scope
   *  (platform scope sees every tenant through its own per-tenant builds). Null when unavailable —
   *  never a fake twin. The weekly exec plan reads it (one read, not six). */
  brokerageTwin: import("@/lib/kernel/brokerage-twin").BrokerageTwin | null
  /** THE KNOWLEDGE GRAPH (wave 105, lane 105D) — how many relationship edges the tenant holds
   *  (lib/kernel/relationship-graph.ts countRelationships), read beside the twin. `degraded` = the
   *  table is not there yet; null = not read (no brokerage scope) — never a fake zero. */
  relationships: { count: number; degraded: boolean } | null
  /** RESOURCE ALLOCATION RECOMMENDATIONS (wave 106, lane 106A) — the OPEN allocation proposals
   *  (lead assignment / marketing budget) awaiting a human on the Manager Trust page
   *  (lib/kernel/resource-allocation.ts loadAllocationBoard). Brokerage-wide, admin-gated by this
   *  loader's caller; null when not read (no brokerage scope) — never a fake zero. */
  allocationBoard: import("@/lib/kernel/resource-allocation").AllocationBoard | null
  /** EXCEPTIONS FIRST (wave 108, lane 108D) — "N activities occurred since your last visit. You need
   *  to care about M.": the ranked exceptions (each with severity, why, evidence and its one action
   *  door) over the counted, denominated ledger activity that collapses under "handled automatically"
   *  (lib/kernel/exceptions-first.ts loadExceptionsFirst). Tenant / team scope honoured; null on the
   *  platform view (no one tenant to rank for) — never a fake "nothing needs you". */
  exceptionsFirst: import("@/lib/kernel/exceptions-first").ExceptionsFirstView | null
  /** Proposed AI ISA voice dial batches awaiting approval (AI ISA — "call my hottest N"). */
  dialBatches:     Array<{ id: string; proposedCount: number; proposedAt: string | null }>
  /** Managers talking — recent inter-manager signals (who told whom what, and what the
   *  addressed manager did about it). The bus made visible. */
  managerTalk:     import("@/lib/kernel/manager-signals").ManagerTalkLine[]
  managerActivity: import("@/lib/kernel/manager-activity").ManagerActivityEntry[]
  /** CLIENT & DEAL-PARTY DECISIONS AWAITING EXECUTION — the decision-signal rail made
   *  top-of-fold: a seller hit Accept on an offer, a lender posted doc conditions, a
   *  vendor filed a request. Response-speed-to-a-client's-accept is the most
   *  trust-critical latency in the product, so these lead the Command Center. */
  clientDecisions: ClientDecisionLine[]
  /** DEAL VELOCITY — trailing-30d median hours from client decision → agent execution
   *  (the differentiator metric). Null when the sample is too thin to be honest. */
  decisionVelocity: import("@/lib/intelligence/decision-velocity").DecisionVelocity | null
  summary: {
    activeSessions:    number
    idleSessions:      number
    erroredSessions:   number
    pendingApprovals:  number
    breachedApprovals: number
  }
}

export interface CommandCenterParams {
  /**
   * Scope to one brokerage. OMITTING THIS IS NO LONGER HOW YOU ASK FOR PLATFORM —
   * see `platform` below and lib/kernel/tenant-scope.ts. A call with neither is
   * REFUSED (TenantScopeRefusal) rather than reading every tenant.
   */
  brokerageId?: string
  /**
   * Platform-wide, deliberately. The reason is required and is not decoration: it
   * is the sentence a reviewer reads to decide whether this cross-tenant read was
   * authorised, written at the call site.
   *
   * WHY THIS FIELD EXISTS. `brokerageId` was optional and every one of the seven
   * queries below applied its tenant predicate as `if (brokerageId) q.eq(...)` on a
   * SERVICE-ROLE client. The page computed `brokerageId: isSuperadmin ? undefined :
   * brokerageId` while its entry gate is `isAdminOrBroker(user_type)`, which does
   * not consult brokerage_id at all — so a NON-superadmin broker/admin whose
   * users.brokerage_id is NULL produced the SAME undefined as the superadmin and
   * read every brokerage's approval queue, proposed client messages and ad-spend
   * proposals. Identical to the compliance-ledger defect; same fix.
   */
  platform?: { reason: string }
  limit?:       number
  /**
   * Session-status filter (merged from /api/admin/agents/sessions ?status=, §1.1):
   * "active" keeps running+idle (the actionable cases), "all" (default — the
   * cockpit's existing behavior) keeps everything, or pass one specific status.
   */
  sessionStatus?: "all" | "active" | ManagerSessionStatus
  /**
   * EGRESS SCOPE — restrict every actionable surface to what THIS user oversees,
   * so a team lead sees only their team's work and a solo agent sees only their own
   * (the multi-tier egress made real on the Command Center). When set, scope.brokerageId
   * is authoritative (overrides brokerageId).
   *
   *  · brokerage → brokerage-wide (broker / broker_admin / superadmin / single-office admin).
   *  · location  → only the sessions/actions/messages on entities (contacts/listings) at that office
   *    (multi-location brokerages — a location admin never sees a sibling office's work).
   *  · team  → only the entities owned by that team.
   *  · agent → narrowed to the one agent's own book of business.
   *  For location/team/agent, brokerage-wide aggregates (standup, P&L, manager talk, content queue)
   *  are withheld so a narrower scope never sees the whole house.
   *
   * Omit entirely for the platform-wide superadmin view.
   */
  scope?: EgressScope
  /** The viewer's users.id — the exceptions-first window is "since your last visit" (their last
   *  recorded ledger action). Omitted → the last 24 hours, said so on the page. */
  viewerUserId?: string | null
}

/** UUID that matches no row — used so an empty scoped-id list filters to nothing
 *  (an agent who owns no entities sees an empty queue, never the whole brokerage). */
const NO_MATCH_UUID = "00000000-0000-0000-0000-000000000000"

/**
 * Resolve the entity ids a team/agent scope is allowed to see, THROUGH the entity
 * the work runs on (the egress tables carry only brokerage_id — agent/team ownership
 * lives on the contact/listing). Pure read; never throws upstream.
 */
async function resolveScopedEntities(
  supabase: ReturnType<typeof createServiceClient>,
  scope: EgressScope,
  brokerageId: string,
): Promise<{ contactIds: string[]; listingIds: string[]; owners: ScopedOwners }> {
  // WAVE 150 (lane 150DAC, C34): a hierarchy scope may admit SEVERAL offices / teams (scope.locationIds /
  // scope.teamIds); a refused read narrows to nothing (fail closed — the empty list filters to NO_MATCH_UUID).
  // WAVE 159 round QZ (lane FR-A): the scope's AGENTS too (agents.id + their users.id) — the owners of the content this scope
  // may see (a team agent's newsletter is the team's work, though no team contact or listing names it). A refused agents
  // read owns nobody.
  const NOBODY: ScopedOwners = { agentIds: [], userIds: [] }
  const ownersOf = (as: { data: unknown; error: { message: string } | null }): ScopedOwners => {
    if (as.error) {
      console.error(`[command-center] scoped agents read refused — no agent's content is shown for this scope: ${as.error.message}`)
      return NOBODY
    }
    const rows = (as.data ?? []) as Array<{ id: string; user_id: string | null }>
    return { agentIds: rows.map((r) => r.id), userIds: rows.map((r) => r.user_id).filter((u): u is string => !!u) }
  }
  const ids = (cs: { data: unknown; error: { message: string } | null }, ls: { data: unknown; error: { message: string } | null }, as: { data: unknown; error: { message: string } | null }) => {
    if (cs.error || ls.error) {
      console.error(`[command-center] scoped entity read refused — showing nothing for this scope: ${(cs.error ?? ls.error)!.message}`)
      return { contactIds: [], listingIds: [], owners: NOBODY }
    }
    return { contactIds: ((cs.data ?? []) as any[]).map((r) => r.id), listingIds: ((ls.data ?? []) as any[]).map((r) => r.id), owners: ownersOf(as) }
  }
  if (scope.kind === "location" && scope.locationId) {
    const offices = scope.locationIds?.length ? scope.locationIds : [scope.locationId]
    const [cs, ls, as] = await Promise.all([
      supabase.from("contacts").select("id").eq("brokerage_id", brokerageId).in("location_id", offices),
      supabase.from("listings").select("id").eq("brokerage_id", brokerageId).in("location_id", offices),
      supabase.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("location_id", offices),
    ])
    return ids(cs, ls, as)
  }
  if (scope.kind === "team" && scope.teamId) {
    const teams = scope.teamIds?.length ? scope.teamIds : [scope.teamId]
    // A TEAM'S CONTACTS (wave 159, round Z, lane ZA2 — team transfer): the ONE team contact rule
    // (lib/auth/lead-visibility.ts teamContactInScope, spelled for a query by teamContactOrFilter) — the contacts of the
    // team's agents NOW by the precedence rule, and the stamped team_id only for an unassigned contact or one whose agent is
    // on no team. This read used the stamp alone, so a team lead's queue kept the contacts of an agent who had moved away and
    // never showed the new agent's. A roster that cannot be read narrows to nothing, like every refusal here.
    const { resolveTeamSliceContactScope, teamContactOrFilter } = await import("@/lib/auth/lead-visibility")
    const slice = await resolveTeamSliceContactScope(supabase, { brokerageId, teamIds: teams })
    if (!slice.ok) {
      console.error(`[command-center] team roster read refused — showing nothing for this scope: ${slice.reason}`)
      return { contactIds: [], listingIds: [], owners: NOBODY }
    }
    // The team's agents are the ONE precedence rule's (slice.scope.agentIds — the agents on a led team NOW).
    const teamAgentIds = slice.scope.kind === "team" ? slice.scope.agentIds : []
    const [cs, ls, as] = await Promise.all([
      supabase.from("contacts").select("id").eq("brokerage_id", brokerageId).or(teamContactOrFilter(slice.scope) ?? `id.eq.${NO_MATCH_UUID}`),
      supabase.from("listings").select("id").eq("brokerage_id", brokerageId).in("team_id", teams),
      supabase.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("id", teamAgentIds.length ? teamAgentIds : [NO_MATCH_UUID]),
    ])
    return ids(cs, ls, as)
  }
  if (scope.kind === "agent" && scope.agentUserId) {
    // scope.agentUserId is a USER id; map it to this brokerage's agent row(s), then
    // to the contacts/listings that agent owns.
    const { data: agentRows } = await supabase
      .from("agents").select("id").eq("brokerage_id", brokerageId).eq("user_id", scope.agentUserId)
    const agentIds = (agentRows ?? []).map((r: any) => r.id)
    if (agentIds.length === 0) return { contactIds: [], listingIds: [], owners: NOBODY }
    const [cs, ls] = await Promise.all([
      supabase.from("contacts").select("id").eq("brokerage_id", brokerageId).in("agent_id", agentIds),
      supabase.from("listings").select("id").eq("brokerage_id", brokerageId).in("agent_id", agentIds),
    ])
    return { contactIds: (cs.data ?? []).map((r: any) => r.id), listingIds: (ls.data ?? []).map((r: any) => r.id), owners: { agentIds, userIds: [scope.agentUserId] } }
  }
  return { contactIds: [], listingIds: [], owners: NOBODY }
}

/** The agents a team / office / agent scope covers — agents.id and their users.id — the owners its content approvals are cut to
 *  (lib/kernel/approval-sources.ts loadContentApprovalActions `owners`). */
interface ScopedOwners { agentIds: string[]; userIds: string[] }

/**
 * THE ONE BUILDER of the brokerage twin snapshot (brokerage-twin guard M2). Loads the twin's seam modules
 * first (104F: the economic graph and the mission runtime register their seams at module load), then
 * builds and PERSISTS. Callers: loadCommandCenter (every Command Center view) and the self-healing
 * rebuild_cache executor (lib/kernel/self-healing.ts — wave 139A), which rebuilds a stale snapshot.
 */
export async function buildAndPersistBrokerageTwin(brokerageId: string, at: Date, opts: { svc: any; teamId?: string | null }) {
  await Promise.allSettled([import("@/lib/kernel/economic-graph"), import("@/lib/kernel/missions")]).then((rs) => {
    rs.forEach((r, i) => { if (r.status === "rejected") console.error(`[command-center] twin seam module ${i === 0 ? "economic-graph" : "missions"} did not load:`, r.reason) })
  })
  const { buildBrokerageTwin } = await import("@/lib/kernel/brokerage-twin")
  return buildBrokerageTwin(brokerageId, at, { svc: opts.svc, teamId: opts.teamId ?? null, persist: true })
}

export async function loadCommandCenter(params: CommandCenterParams = {}): Promise<CommandCenterData> {
  const supabase = createServiceClient()
  const limit = params.limit ?? 50
  const scope = params.scope
  // scope.brokerageId is authoritative when a scope is supplied.
  const brokerageId = scope?.brokerageId ?? params.brokerageId
  // ONE discriminator for all seven queries below. A missing brokerage id can no
  // longer decay into "every tenant": platform has to be ASKED for.
  const tenant = resolveTenantScope({
    brokerageId,
    platformAuthorized: !!params.platform,
    platformReason: params.platform?.reason,
    where: "loadCommandCenter",
  })

  // location / team / agent scope restrict to the entities (contacts/listings) owned by that
  // location / team / agent (resolved through the entity — the egress tables carry only brokerage_id).
  const entityScoped = !!scope && (scope.kind === "location" || scope.kind === "team" || scope.kind === "agent")
  // brokerage-wide aggregates (standup, P&L, manager talk, dial batches, content queue) are only shown
  // to a brokerage-wide viewer — withheld from a narrower scope (incl. a single-location admin, whose
  // aggregates aren't location-segmented yet).
  const brokerageWide = !scope || scope.kind === "brokerage"

  // For team/agent scope, resolve which sessions (and client contacts) are in view,
  // THROUGH the owned entities — the egress tables carry only brokerage_id.
  let sessionIdFilter: string[] | null = null
  let contactIdFilter: string[] | null = null
  let scopedEntityIds: string[] | null = null
  let scopedOwners: ScopedOwners | null = null
  if (entityScoped && brokerageId) {
    const { contactIds, listingIds, owners } = await resolveScopedEntities(supabase, scope!, brokerageId)
    scopedOwners = owners
    scopedEntityIds = [...contactIds, ...listingIds]
    contactIdFilter = contactIds.length ? contactIds : [NO_MATCH_UUID]
    const entityIds = [...contactIds, ...listingIds]
    if (entityIds.length === 0) {
      sessionIdFilter = [NO_MATCH_UUID]
    } else {
      const { data: scopedSessions } = await supabase
        .from("managed_agent_sessions").select("id").eq("brokerage_id", brokerageId).in("entity_id", entityIds)
      const ids = (scopedSessions ?? []).map((r: any) => r.id)
      sessionIdFilter = ids.length ? ids : [NO_MATCH_UUID]
    }
  }

  const sessionsQuery = supabase
    .from("managed_agent_sessions")
    .select("id, entity_type, entity_id, status, created_at, last_event_at, ended_at, last_agent_message, managed_agents!managed_agent_sessions_managed_agent_id_fkey(agent_kind)")
    .order("created_at", { ascending: false })
    .limit(limit)
  applyTenantScope(sessionsQuery, tenant)
  if (sessionIdFilter) sessionsQuery.in("id", sessionIdFilter)
  // Status filter (merged from the retired admin sessions route). Default stays
  // "all" — the cockpit has always shown every status in its window.
  const statusFilter = params.sessionStatus ?? "all"
  if (statusFilter === "active") sessionsQuery.in("status", ["running", "idle"])
  else if (statusFilter !== "all") sessionsQuery.eq("status", statusFilter)

  const marketingQuery = supabase
    .from("marketing_agent_actions")
    .select("id, brokerage_id, action_type, rationale, action_input, status, proposed_at, managed_agent_session_id")
    .eq("status", "proposed")
    .order("proposed_at", { ascending: true })
    .limit(limit)
  applyTenantScope(marketingQuery, tenant)
  if (sessionIdFilter) marketingQuery.in("managed_agent_session_id", sessionIdFilter)

  const assetQuery = supabase
    .from("asset_manager_actions")
    .select("id, brokerage_id, action_type, rationale, action_input, status, proposed_at, managed_agent_session_id")
    .eq("status", "proposed")
    .order("proposed_at", { ascending: true })
    .limit(limit)
  applyTenantScope(assetQuery, tenant)
  if (sessionIdFilter) assetQuery.in("managed_agent_session_id", sessionIdFilter)

  // Ads Manager — paid-ad spend actions awaiting a human (launch/pause/budget/scale).
  const adsQuery = supabase
    .from("ad_manager_actions")
    .select("id, brokerage_id, action_type, rationale, action_input, status, proposed_at")
    .eq("status", "proposed")
    .order("proposed_at", { ascending: true })
    .limit(limit)
  applyTenantScope(adsQuery, tenant)
  if (sessionIdFilter) adsQuery.in("managed_agent_session_id", sessionIdFilter)

  // Customer-facing content awaiting human RELEASE — social posts (incl. avatar/
  // listing reels + GBP), email newsletters, direct-mail campaigns. Loaded via
  // the content-approval source REGISTRY so every public-facing approval lives in
  // the ONE Command Center, not a separate per-channel dashboard. Each channel's
  // send/publish cron only ships the 'approved' value, so a pending row cannot
  // reach a consumer.
  const now = new Date()
  // Content approvals (social / email / direct-mail …): the whole queue for a brokerage-wide viewer. A team / office / agent
  // scope sees the items its OWN agents own (wave 159 round QZ, lane FR-A — the review: a team lead's board read "Waiting on
  // someone else: 0" while their agent Jordan Reyes's newsletter had waited 9 days in the owner's queue). Cut by the owner
  // column each content table carries (approval-sources.ts CONTENT_OWNER — the same column the decision door crosses to the
  // reach rule); an item with no owner column stays the tenant-wide seat's (fail closed). No resolved agents → nothing.
  const contentPromise = brokerageWide
    ? loadContentApprovalActions(supabase, { scope: tenant, limit, now })
    : scopedOwners && (scopedOwners.agentIds.length || scopedOwners.userIds.length)
      ? loadContentApprovalActions(supabase, { scope: tenant, limit, now, owners: scopedOwners })
      : Promise.resolve([] as Awaited<ReturnType<typeof loadContentApprovalActions>>)

  // Deal-critical managers' proposed client messages (seller/buyer updates) awaiting
  // human approval — nothing reaches a client until released here.
  const clientMsgQuery = supabase
    .from("agent_client_messages")
    .select("id, brokerage_id, agent_kind, entity_type, audience, subject, body, rationale, recipient_contact_id, channel, proposed_at, outreach_reason")
    .eq("status", "proposed")
    .order("proposed_at", { ascending: true })
    .limit(limit)
  applyTenantScope(clientMsgQuery, tenant)
  // A team/agent scope sees its own work — BY CLIENT **OR** BY SESSION.
  //
  // THE HALF THAT WAS MISSING (w26 lane C8). agent_client_messages.managed_agent_session_id is
  // written on every proposal (lib/agents/agent-client-messages.ts:40) and was read by NOTHING,
  // while the three sibling egress tables in this same feed — marketing_agent_actions,
  // asset_manager_actions, ad_manager_actions — are all scoped by exactly that column above
  // (:391, :400, :410). This query scoped on recipient_contact_id ALONE, so a team/agent scope
  // dropped every proposal its own manager session produced for a PRE-CONVERSION LEAD:
  // proposeClientMessage's `recipientLeadId` arm (the approved pre-consent channels) leaves
  // recipient_contact_id NULL, and `.in("recipient_contact_id", …)` never matches NULL. The
  // Deal Coordinator could draft a lead update, the team lead's Command Center would show
  // nothing, and nobody would learn the message was waiting.
  //
  // OR, not AND: a message is this scope's if it is addressed to one of its contacts, or if the
  // manager session that drafted it is one of its sessions. Both id lists are resolved THROUGH
  // the entities this scope owns (resolveScopedEntities above), and both carry the NO_MATCH_UUID
  // sentinel when the scope owns nothing — so an empty scope still matches zero rows and the
  // widening cannot decay into "every tenant" (§4 fail closed). The ids are uuids, so the
  // PostgREST or() filter string cannot be broken by their content.
  if (contactIdFilter || sessionIdFilter) {
    const scopeClauses: string[] = []
    if (contactIdFilter) scopeClauses.push(`recipient_contact_id.in.(${contactIdFilter.join(",")})`)
    if (sessionIdFilter) scopeClauses.push(`managed_agent_session_id.in.(${sessionIdFilter.join(",")})`)
    clientMsgQuery.or(scopeClauses.join(","))
  }

  // CLIENT & DEAL-PARTY DECISIONS — the decision-signal tasks (a seller hit Accept,
  // a lender posted conditions, a vendor filed a request). Oldest first: the longest-
  // waiting human decision is the most trust-critical latency in the product.
  const decisionsQuery = supabase
    .from("tasks")
    .select("id, source, title, description, contact_id, transaction_id, due_date, created_at")
    .in("source", [...CLIENT_DECISION_SOURCES])
    .eq("status", "pending")
    .order("created_at", { ascending: true })
    .limit(limit)
  applyTenantScope(decisionsQuery, tenant)
  if (contactIdFilter) decisionsQuery.in("contact_id", contactIdFilter)

  const [sessionsRes, marketingRes, assetRes, adsRes, clientMsgRes, contentActions, decisionsRes] = await Promise.all([sessionsQuery, marketingQuery, assetQuery, adsQuery, clientMsgQuery, contentPromise, decisionsQuery])

  // DEAL VELOCITY — brokerage-wide only (the aggregate belongs to the broker view).
  let decisionVelocity: import("@/lib/intelligence/decision-velocity").DecisionVelocity | null = null
  if (brokerageWide && brokerageId) {
    try {
      const { loadDecisionVelocity } = await import("@/lib/intelligence/decision-velocity")
      decisionVelocity = await loadDecisionVelocity(supabase, brokerageId, now)
    } catch { /* the scoreboard is best-effort */ }
  }

  const clientDecisions: ClientDecisionLine[] = ((decisionsRes.data ?? []) as any[]).map((t) => ({
    id: t.id,
    source: t.source,
    title: t.title,
    description: t.description ?? null,
    contactId: t.contact_id ?? null,
    transactionId: t.transaction_id ?? null,
    dueDate: t.due_date ?? null,
    createdAt: t.created_at ?? null,
  }))

  // Compliance Officer pre-flight needs each recipient's consent state (withdrawn / revoked
  // channel) — batch it in ONE query keyed by contact id; Fair Housing is pure on the body.
  const recipientIds = Array.from(new Set(
    ((clientMsgRes.data ?? []) as any[]).map((m) => m.recipient_contact_id).filter(Boolean),
  )) as string[]
  const consentMap = new Map<string, { withdrawn: boolean; emailRevoked: boolean; smsRevoked: boolean }>()
  if (recipientIds.length > 0) {
    // The refusal is READ (CLAUDE.md §3): a refused read leaves the map empty, and every card then says the recipient's consent
    // could not be read (compliance.consent "unread") — never that it was verified.
    const { data: contactRows, error: consentReadError } = await supabase
      .from("contacts")
      .select("id, nurture_status, email_opt_out, email_unsubscribed, sms_opt_out")
      .in("id", recipientIds)
    if (consentReadError) console.error(`[command-center] recipient consent read refused — no card claims consent was checked: ${consentReadError.message}`)
    for (const c of (contactRows ?? []) as any[]) {
      consentMap.set(c.id, {
        withdrawn: c.nurture_status === "withdrawn",
        emailRevoked: !!c.email_opt_out || !!c.email_unsubscribed,
        smsRevoked: !!c.sms_opt_out,
      })
    }
  }

  const sessions: CommandCenterSession[] = (sessionsRes.data ?? []).map((s: any) => ({
    id:          s.id,
    agentKind:   s.managed_agents?.agent_kind ?? null,
    entityType:  s.entity_type,
    entityId:    s.entity_id,
    // The CHECK admits exactly the four ManagerSessionStatus values; a row outside them can only
    // mean vocabulary drift, and a session whose state cannot be read IS in an error state —
    // shown as such rather than dropped from the board or crashing it.
    status:      isManagerSessionStatus(s.status) ? s.status : "error",
    createdAt:   s.created_at,
    lastEventAt: s.last_event_at ?? null,
    endedAt:     s.ended_at ?? null,
    lastAgentMessage: typeof s.last_agent_message === "string"
      ? (s.last_agent_message as string).slice(0, 240)
      : null,
  }))

  // Built without the manager fields; resolveActionManager attaches them in one pass below.
  type RawAction = Omit<CommandCenterAction, "managerKey" | "managerLabel">
  const mapAction = (queue: "marketing" | "asset" | "ads") => (a: any): RawAction => {
    // Release approvals escalate against the seller's appointment, not just age.
    // WAVE 157 (157M.3): the release races the seller's FIRST touch (release_deadline_at), not only the meeting.
    const deadlineIso = a.action_type === "approve_prelisting_delivery"
      ? (a.action_input?.release_deadline_at as string | null) ?? (a.action_input?.appointment_at as string | null) ?? null
      : null
    const sla = evaluateApprovalSla(a.proposed_at ?? null, now, { deadlineIso })
    return {
      id:          a.id,
      queue,
      brokerageId: a.brokerage_id,
      actionType:  a.action_type,
      rationale:   a.rationale ?? null,
      actionInput: (a.action_input ?? {}) as Record<string, unknown>,
      status:      a.status,
      proposedAt:  a.proposed_at ?? null,
      ageHours:    sla.ageHours,
      slaLevel:    sla.level,
      managedAgentSessionId: a.managed_agent_session_id ?? null,
    }
  }

  // Map a proposed client message → the unified action contract (preview = the
  // actual seller/buyer message the human is releasing).
  const mapClientMsg = (m: any): RawAction => {
    const sla = evaluateApprovalSla(m.proposed_at ?? null, now)
    const read = m.recipient_contact_id ? consentMap.get(m.recipient_contact_id) ?? null : null
    const consent = read ?? { withdrawn: false, emailRevoked: false, smsRevoked: false }
    const compliance: NonNullable<CommandCenterAction["compliance"]> = {
      ...compliancePreflight(
        { proposer: m.agent_kind ?? "agent", channel: m.channel ?? "portal", subject: m.subject ?? null, body: m.body ?? "" },
        { recipientWithdrawn: consent.withdrawn, emailRevoked: consent.emailRevoked, smsRevoked: consent.smsRevoked, hoursSinceLastSend: null, openFireDrill: false },
      ),
      consent: read ? "recipient" : "unread",
    }
    // DELIVERABILITY LINT — an email draft with spam-filter triggers gets an
    // advisory BEFORE release (the human fixes the phrasing, the mail lands).
    if ((m.channel ?? "portal") === "email") {
      const spam = lintSpamRisk(m.subject ?? null, m.body ?? "")
      if (spam.risk !== "low") {
        compliance.findings.push(`✉️ Spam-filter risk (${spam.risk}): ${spam.reasons.join(" ")}`)
        if (compliance.status === "clear") compliance.status = "advisory"
      }
    }
    return {
      id: m.id, queue: "client_message", brokerageId: m.brokerage_id, actionType: "approve_client_message",
      rationale: `${describeOutreachReason(m.outreach_reason) ? `Why now: ${describeOutreachReason(m.outreach_reason)} · ` : ""}${(m.agent_kind ?? "agent").replace(/_/g, " ")} ${isNoteForAgent({ audience: m.audience, rationale: m.rationale }) ? "wrote a note for the agent — approving delivers it to the agent; the client is not sent it." : `drafted a ${m.audience} update via ${m.channel ?? "portal"} — review/edit before it reaches the client.`}`,
      actionInput: { agent_kind: m.agent_kind, entity_type: m.entity_type, audience: m.audience, subject: m.subject, body: m.body, briefing: m.rationale, recipient_contact_id: m.recipient_contact_id, channel: m.channel ?? "portal" },
      status: "proposed", proposedAt: m.proposed_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level, compliance,
    }
  }

  // SLA-breached approvals escalate to the top; then oldest-first. Every action is
  // stamped with its owning manager (zero orphans) — client_message resolves per-row
  // from agent_kind; every other queue from the static QUEUE_MANAGER map.
  const slaRank: Record<ApprovalSlaLevel, number> = { breached: 0, due: 1, ok: 2 }
  // WAVE 156 (156M, round 3): THIS tenant's held sends awaiting a person (the sink's comms.decision.wait rows that kept an envelope).
  // A single tenant's brokerage-wide viewer only — a platform scope never reads another tenant's message.
  // 157R.2 round 2: the held-send queue is state-defined and paged; its TOTALS travel with the page (heldSendTotals below).
  const heldQueue = tenant.kind === "tenant" && brokerageWide ? await loadHeldSendQueue(supabase, tenant.brokerageId, now, { offset: 0, limit }) : null
  const heldSends: RawAction[] = heldQueue?.ok ? heldQueue.items : []
  const heldSendTotals: HeldSendQueueTotals | { unreadable: string } | null = heldQueue ? (heldQueue.ok ? heldQueue.totals : { unreadable: heldQueue.error }) : null
  const rawActions: RawAction[] = [
    ...heldSends,
    ...(marketingRes.data ?? []).map(mapAction("marketing")),
    ...(assetRes.data ?? []).map(mapAction("asset")),
    ...(adsRes.data ?? []).map(mapAction("ads")),
    ...(clientMsgRes.data ?? []).map(mapClientMsg),
    ...contentActions,
  ]
  const pendingActions: CommandCenterAction[] = rawActions
    .map((a): CommandCenterAction => {
      const mgr = resolveActionManager(a.queue === "held_send" ? "client_message" : a.queue, (a.actionInput?.agent_kind as string | null) ?? null) // 156M: a held send is owned per row (the manager that proposed it)
      // Extend the Compliance Officer pre-flight to ALL outbound copy (client_message already
      // carries its consent-aware verdict); broadcast content is Fair-Housing-advisory only.
      let compliance = a.compliance
      if (!compliance && OUTBOUND_COPY_QUEUES.has(a.queue)) {
        const copy = extractProposalCopy(a.actionInput)
        if (copy) {
          // Broadcast copy has no single recipient: the consent flags are passed false because there is nothing to read, so the
          // verdict says so (consent "none") — only the Fair Housing wording scan ran on it.
          compliance = {
            ...compliancePreflight(
              { proposer: mgr.key, channel: "content", subject: null, body: copy },
              { recipientWithdrawn: false, emailRevoked: false, smsRevoked: false, hoursSinceLastSend: null, openFireDrill: false },
            ),
            consent: "none",
          }
        }
      }
      return { ...a, managerKey: mgr.key, managerLabel: mgr.label, compliance }
    })
    .sort((a, b) => slaRank[a.slaLevel] - slaRank[b.slaLevel] || (a.proposedAt ?? "").localeCompare(b.proposedAt ?? ""))

  // Per-manager pending load (preserves MANAGERS order; only managers with work appear).
  const breakdownMap = new Map<ManagerKey, ManagerBreakdownEntry>()
  for (const a of pendingActions) {
    const e = breakdownMap.get(a.managerKey) ?? { key: a.managerKey, label: a.managerLabel, count: 0, breached: 0 }
    e.count += 1
    if (a.slaLevel === "breached") e.breached += 1
    breakdownMap.set(a.managerKey, e)
  }
  const managerBreakdown = Array.from(breakdownMap.values()).sort((a, b) => b.count - a.count)

  // Manager Daily Standup — the morning roll-call (24h activity + needs-human per
  // manager). Brokerage-scoped only (platform-wide superadmin view aggregates many
  // tenants, so the standup is omitted there). Best-effort: never blocks the queue.
  let standup: import("@/lib/intelligence/manager-standup").ManagerStandupLine[] = []
  let weeklyPnl: import("@/lib/intelligence/manager-weekly-pnl").ManagerWeeklyScorecard[] = []
  let deliverables: import("@/lib/intelligence/deliverables-summary").DeliverablesSummary | null = null
  let retentionBoard: import("@/lib/intelligence/retention-board").RetentionBoard | null = null
  let retentionOutcomes: import("@/lib/intelligence/retention-outcomes").RetentionOutcomeBoard | null = null
  let skillBoard: import("@/lib/intelligence/skill-freshness-board").SkillFreshnessBoard | null = null
  let revenueShareBoard: import("@/lib/intelligence/revenue-share-board").RevenueShareBoard | null = null
  let curriculumBoard: import("@/lib/intelligence/curriculum-board").CurriculumBoard | null = null
  let roiLedger: import("@/lib/intelligence/roi-ledger").RoiLedger | null = null
  let economicGraph: EconomicGraphSummary | null = null
  if (brokerageWide && brokerageId) {
    const [standupRes, pnlRes, delivRes, retentionRes, outcomesRes, skillRes, revShareRes, curriculumRes, roiRes, econRes] = await Promise.allSettled([
      import("@/lib/intelligence/manager-standup").then((m) => m.generateManagerStandup(brokerageId)),
      import("@/lib/intelligence/manager-weekly-pnl").then((m) => m.generateManagerWeeklyPnl(brokerageId)),
      import("@/lib/intelligence/deliverables-summary").then((m) => m.generateDeliverablesSummary({ brokerageId })),
      import("@/lib/intelligence/retention-board").then((m) => m.generateRetentionBoard(brokerageId)),
      import("@/lib/intelligence/retention-outcomes").then((m) => m.generateRetentionOutcomeBoard(brokerageId)),
      import("@/lib/intelligence/skill-freshness-board").then((m) => m.generateSkillFreshnessBoard(brokerageId)),
      import("@/lib/intelligence/revenue-share-board").then((m) => m.generateRevenueShareBoard(brokerageId)),
      import("@/lib/intelligence/curriculum-board").then((m) => m.generateCurriculumBoard(brokerageId)),
      import("@/lib/intelligence/roi-ledger").then((m) => m.generateRoiLedger(supabase, brokerageId, 90, { attribution: true })),
      (async (): Promise<EconomicGraphSummary> => {
        const { loadEconomicGraph } = await import("@/lib/kernel/economic-graph")
        const { reconcileSummariesAgainstLedger } = await import("@/lib/commission/reconcile-tracking")
        const graph = await loadEconomicGraph(supabase, { brokerageId })
        const rec = await reconcileSummariesAgainstLedger(supabase, { brokerageId, graph })
        return {
          since: graph.since, closings: graph.transactions.length, grossCents: graph.brokerage.grossCents,
          brokerageShareCents: graph.brokerage.brokerageShareCents,
          tenantCostCents: graph.brokerage.tenantCostCents + graph.unattributedCosts.tenantCostCents + graph.brokerage.companyObligationCents,
          contributionMarginCents: graph.contributionMarginCents, summaryDrifts: rec.drifts.length,
          conservationFailures: graph.brokerage.conservationFailures, measured: graph.measured && rec.measured,
        }
      })(),
    ])
    if (standupRes.status === "fulfilled") standup = standupRes.value
    else console.error("[command-center] manager standup failed:", standupRes.reason)
    if (pnlRes.status === "fulfilled") weeklyPnl = pnlRes.value
    else console.error("[command-center] manager weekly P&L failed:", pnlRes.reason)
    if (delivRes.status === "fulfilled") deliverables = delivRes.value
    else console.error("[command-center] deliverables summary failed:", delivRes.reason)
    if (retentionRes.status === "fulfilled") retentionBoard = retentionRes.value
    else console.error("[command-center] retention board failed:", retentionRes.reason)
    if (outcomesRes.status === "fulfilled") retentionOutcomes = outcomesRes.value
    else console.error("[command-center] retention outcomes failed:", outcomesRes.reason)
    if (skillRes.status === "fulfilled") skillBoard = skillRes.value
    else console.error("[command-center] skill board failed:", skillRes.reason)
    if (revShareRes.status === "fulfilled") revenueShareBoard = revShareRes.value
    else console.error("[command-center] revenue share board failed:", revShareRes.reason)
    if (curriculumRes.status === "fulfilled") curriculumBoard = curriculumRes.value
    else console.error("[command-center] curriculum board failed:", curriculumRes.reason)
    if (roiRes.status === "fulfilled") roiLedger = roiRes.value
    else console.error("[command-center] roi ledger failed:", roiRes.reason)
    if (econRes.status === "fulfilled") economicGraph = econRes.value
    else console.error("[command-center] economic graph failed:", econRes.reason)
  }

  // Proposed AI ISA dial batches awaiting approval — surfaced as a one-tap callout.
  let dialBatches: CommandCenterData["dialBatches"] = []
  let managerTalk: import("@/lib/kernel/manager-signals").ManagerTalkLine[] = []
  let managerActivity: import("@/lib/kernel/manager-activity").ManagerActivityEntry[] = []
  if (brokerageWide && brokerageId) {
    try {
      const { loadRecentManagerTalk } = await import("@/lib/kernel/manager-signals")
      managerTalk = await loadRecentManagerTalk(brokerageId, 12, supabase)
    } catch (err) {
      console.error("[command-center] manager talk failed:", err)
    }
    try {
      const { loadManagerActivity } = await import("@/lib/kernel/manager-activity")
      managerActivity = await loadManagerActivity(brokerageId, 40, supabase)
    } catch (err) {
      console.error("[command-center] manager activity failed:", err)
    }
  }

  // HEARTBEAT — the latest run of every scheduled loop (24h), each stamped with the
  // manager that RUNS it. resolveCronManager is the registry's cron-ownership
  // resolver; until this reader it was exercised only by the ownership simulator.
  // Same tenant discriminator as every other read here (§4): a tenant sees the
  // runs recorded against it, platform scope sees the fleet. Best-effort.
  let cronOwners: CronOwnerLine[] = []
  try {
    const since = new Date(now.getTime() - 24 * 3600_000).toISOString()
    const cronQuery = supabase
      .from("cron_execution_logs")
      .select("cron_name, cron_path, status, started_at, completed_at, records_processed, error_message")
      .gte("started_at", since)
      .order("started_at", { ascending: false })
      .limit(300)
    applyTenantScope(cronQuery, tenant)
    const { data: cronRows, error: cronErr } = await cronQuery
    if (cronErr) {
      console.error("[command-center] cron_execution_logs read refused:", cronErr.message)
    } else {
      const seen = new Set<string>()
      for (const r of (cronRows ?? []) as Array<Record<string, unknown>>) {
        // cron_path is stored as the route FILE path ("/app/api/cron/x/route.ts");
        // CRON_MANAGER is keyed on the URL path ("/api/cron/x"). Normalise once.
        const raw = String(r.cron_path ?? "")
        const urlPath = raw.replace(/^\/app/, "").replace(/\/route\.tsx?$/, "").split("?")[0]
        const key = urlPath || String(r.cron_name ?? "")
        if (!key || seen.has(key)) continue
        seen.add(key)
        const mgr = resolveCronManager(urlPath)
        cronOwners.push({
          cronName:         String(r.cron_name ?? key),
          cronPath:         urlPath,
          status:           (r.status as string | null) ?? null,
          startedAt:        (r.started_at as string | null) ?? null,
          completedAt:      (r.completed_at as string | null) ?? null,
          recordsProcessed: typeof r.records_processed === "number" ? r.records_processed : null,
          errorMessage:     (r.error_message as string | null) ?? null,
          managerKey:       mgr.key,
          managerLabel:     mgr.label,
        })
      }
    }
  } catch (err) {
    console.error("[command-center] heartbeat (cron owners) failed:", err)
  }

  if (brokerageWide && brokerageId) {
    const { data: db } = await supabase
      .from("ai_isa_call_batches")
      .select("id, proposed_count, proposed_at")
      .eq("brokerage_id", brokerageId).eq("status", "proposed")
      .order("proposed_at", { ascending: true }).limit(50)
    dialBatches = ((db ?? []) as Array<{ id: string; proposed_count: number; proposed_at: string | null }>)
      .map((b) => ({ id: b.id, proposedCount: b.proposed_count ?? 0, proposedAt: b.proposed_at }))
  }

  // THE AI EXECUTIVE STANDUP — synthesize the weekly ROI-ranked plan over the already-computed boards +
  // the live approval backlog (managerBreakdown carries the real SLA-breached counts). Best-effort; reuses
  // the boards above so there are no double queries.
  // THE BROKERAGE DIGITAL TWIN (wave 104B) — built ONCE here (persisted: the snapshot is the evidence
  // of what the OS believed at this instant and the next build's baseline) and handed to the exec
  // plan. Brokerage-wide, or a team's own board under a team scope. Best-effort; null never fakes.
  let brokerageTwin: import("@/lib/kernel/brokerage-twin").BrokerageTwin | null = null
  // THE KNOWLEDGE GRAPH's "relationships" figure (wave 105, 105D) — read beside the twin, same scope rule.
  let relationships: { count: number; degraded: boolean } | null = null
  if (brokerageId && (brokerageWide || (scope?.kind === "team" && scope.teamId))) {
    try {
      const { countRelationships } = await import("@/lib/kernel/relationship-graph")
      const r = await countRelationships(supabase as any, { brokerageId })
      if (r.error) console.error(`[command-center] relationships count refused: ${r.error}`)
      else relationships = { count: r.count, degraded: r.degraded }
    } catch (err) {
      console.error("[command-center] relationships count failed:", err)
    }
  }
  // RESOURCE ALLOCATION RECOMMENDATIONS (wave 106A) — read beside the twin, same scope rule; a refused
  // read leaves the card out (null), never "no recommendations".
  let allocationBoard: import("@/lib/kernel/resource-allocation").AllocationBoard | null = null
  if (brokerageId && brokerageWide) {
    try {
      const { loadAllocationBoard } = await import("@/lib/kernel/resource-allocation")
      const b = await loadAllocationBoard(supabase as any, brokerageId)
      if (!b.ok) console.error(`[command-center] allocation board refused: ${b.error}`)
      else allocationBoard = b.board
    } catch (err) {
      console.error("[command-center] allocation board failed:", err)
    }
  }
  if (brokerageId && (brokerageWide || (scope?.kind === "team" && scope.teamId))) {
    // Lane 104F: the twin's seams REGISTER AT MODULE LOAD — the economic graph (104A,
    // registerTwinSeam("contributionMargin")) and the mission runtime (104D, registerTwinSeam("missions")).
    // Loading them here, lazily, before the build is what makes the twin's economic.contributionMargin
    // and objectives.missions read "present"; a module that fails to load leaves its seam absent and
    // the twin degrades on its own ("unavailable" / "none"), never a fake number.
    try {
      const built = await buildAndPersistBrokerageTwin(brokerageId, new Date(), {
        svc: supabase, teamId: scope?.kind === "team" ? scope.teamId ?? null : null,
      })
      brokerageTwin = built.twin
      if (built.persist.error) console.error(`[command-center] twin snapshot not persisted: ${built.persist.error}`)
    } catch (err) {
      console.error("[command-center] brokerage twin failed:", err)
    }
    // THE TWIN MEASURES THE OBJECTIVES (104F): every brokerage_objective mission whose criteria name
    // twin fields gets this build's readings as progress (lib/kernel/missions.ts
    // syncMissionProgressFromTwin — completes the mission when every criterion is met). Best-effort.
    if (brokerageTwin && brokerageWide) {
      try {
        const { syncMissionProgressFromTwin } = await import("@/lib/kernel/missions")
        const synced = await syncMissionProgressFromTwin(brokerageTwin, supabase as any)
        if (synced.readRefused) console.error(`[command-center] mission progress from twin: missions read refused: ${synced.readRefused}`)
      } catch (err) {
        console.error("[command-center] mission progress from twin failed:", err)
      }
      // NEED-DRIVEN RECRUITING (106E): the twin's recruiting needs become recruiting missions held
      // APPROVAL_REQUIRED for a human (lib/kernel/missions.ts ensureRecruitingMissionsFromTwin —
      // idempotent per need; nothing reaches a prospect). Brokerage-wide only. Best-effort.
      try {
        const { ensureRecruitingMissionsFromTwin } = await import("@/lib/kernel/missions")
        const r = await ensureRecruitingMissionsFromTwin(brokerageTwin, supabase as any)
        if (r.readRefused) console.error(`[command-center] recruiting needs: missions read refused: ${r.readRefused}`)
        for (const x of r.refused) console.error(`[command-center] recruiting need not held for approval: ${x}`)
      } catch (err) {
        console.error("[command-center] recruiting needs from twin failed:", err)
      }
    }
  }

  let weeklyExecPlan: import("@/lib/intelligence/manager-weekly-exec-plan").WeeklyExecPlan | null = null
  if (brokerageWide && brokerageId) {
    try {
      const { loadWeeklyExecPlan } = await import("@/lib/intelligence/manager-weekly-exec-plan")
      weeklyExecPlan = await loadWeeklyExecPlan(brokerageId, {
        supabase, weeklyPnl, retentionBoard, curriculumBoard,
        managerBacklog: managerBreakdown.map((m) => ({ manager: m.key, breached: m.breached, pending: m.count })),
        twin: brokerageTwin,
      })
    } catch (err) {
      console.error("[command-center] weekly exec plan failed:", err)
    }
  }

  // EXCEPTIONS FIRST (wave 108D) — rank what needs a human over what the OS handled, from the
  // survivors this loader already read (twin, approvals, client decisions, economic graph, heartbeat)
  // plus the category readers named in EXCEPTION_CATEGORIES. Best-effort: a failed build leaves the
  // panel out (null) and is logged — the queue below still renders.
  let exceptionsFirst: import("@/lib/kernel/exceptions-first").ExceptionsFirstView | null = null
  if (brokerageId) {
    try {
      const { loadExceptionsFirst } = await import("@/lib/kernel/exceptions-first")
      exceptionsFirst = await loadExceptionsFirst(supabase, {
        brokerageId,
        scope: brokerageWide ? "brokerage" : scope?.kind === "team" && scope.teamId ? "team" : "narrow",
        teamId: scope?.kind === "team" ? scope.teamId ?? null : null,
        viewerUserId: params.viewerUserId ?? null,
        scopedEntityIds,
        now,
        twin: brokerageTwin,
        pendingActions,
        clientDecisions,
        economicGraph,
        cronOwners,
      })
    } catch (err) {
      console.error("[command-center] exceptions-first failed:", err)
    }
  }

  return {
    sessions,
    pendingActions,
    heldSendTotals,
    managerBreakdown,
    cronOwners,
    standup,
    weeklyPnl,
    deliverables,
    retentionBoard,
    retentionOutcomes,
    skillBoard,
    revenueShareBoard,
    curriculumBoard,
    roiLedger,
    economicGraph,
    weeklyExecPlan,
    brokerageTwin,
    relationships,
    allocationBoard,
    exceptionsFirst,
    dialBatches,
    managerTalk,
    managerActivity,
    clientDecisions,
    decisionVelocity,
    summary: {
      activeSessions:    sessions.filter((s) => s.status === "running").length,
      idleSessions:      sessions.filter((s) => s.status === "idle").length,
      erroredSessions:   sessions.filter((s) => s.status === "error").length,
      pendingApprovals:  pendingActions.length,
      breachedApprovals: pendingActions.filter((a) => a.slaLevel === "breached").length,
    },
  }
}

/**
 * SINGLE-SESSION DRILL-DOWN — merged onto the cockpit side from
 * app/api/admin/agents/sessions (?session_id= mode) per §1.1 (lane N3b,
 * 2026-09-01). One session's full record: agent identity (agent_kind / model /
 * anthropic_agent_id from managed_agents), stop_reason, the untruncated-ish
 * last_agent_message, and EVERY agent_outcome_evaluations rubric row
 * (iteration / result / explanation / tokens / evaluated_at), newest first.
 *
 * Tenanted through the SAME discriminator as loadCommandCenter: a tenant scope
 * pins the session row to that brokerage; the platform scope (platform staff
 * only — the caller proves it, see getManagerSessionDetail) reads cross-tenant
 * with its reason recorded at the call site. A caller with neither refuses
 * (TenantScopeRefusal) rather than widening — §4.
 *
 * Every read destructures { error } and a refused read returns the refusal:
 * "could not read the session" must never render as "session not found".
 */
export async function loadManagerSessionDetail(params: {
  sessionId: string
  brokerageId?: string
  platform?: { reason: string }
}): Promise<{ ok: true; detail: ManagerSessionDetail } | { ok: false; error: string }> {
  const supabase = createServiceClient()
  const tenant = resolveTenantScope({
    brokerageId: params.brokerageId,
    platformAuthorized: !!params.platform,
    platformReason: params.platform?.reason,
    where: "loadManagerSessionDetail",
  })

  const sessionQuery = supabase
    .from("managed_agent_sessions")
    .select("id, anthropic_session_id, brokerage_id, entity_type, entity_id, status, stop_reason, last_agent_message, last_event_at, created_at, ended_at, managed_agent_id")
    .eq("id", params.sessionId)
  applyTenantScope(sessionQuery, tenant)
  const { data: session, error: sessionErr } = await sessionQuery.maybeSingle()
  if (sessionErr) return { ok: false, error: `Session read was refused: ${sessionErr.message}` }
  if (!session) return { ok: false, error: "Session not found" }

  // Agent identity. Best-effort ONLY in the sense that an absent managed_agents
  // row leaves the fields null; a REFUSED read is still reported.
  let agentKind: string | null = null
  let model: string | null = null
  let anthropicAgentId: string | null = null
  if (session.managed_agent_id) {
    const { data: agent, error: agentErr } = await supabase
      .from("managed_agents")
      .select("agent_kind, anthropic_agent_id, model")
      .eq("id", session.managed_agent_id as string)
      .maybeSingle()
    if (agentErr) return { ok: false, error: `Agent read was refused: ${agentErr.message}` }
    agentKind = (agent?.agent_kind as string | null) ?? null
    model = (agent?.model as string | null) ?? null
    anthropicAgentId = (agent?.anthropic_agent_id as string | null) ?? null
  }

  const { data: evals, error: evalsErr } = await supabase
    .from("agent_outcome_evaluations")
    .select("iteration, result, explanation, input_tokens, output_tokens, cache_read_input_tokens, evaluated_at")
    .eq("managed_agent_session_id", session.id as string)
    .order("iteration", { ascending: false })
  if (evalsErr) return { ok: false, error: `Evaluation read was refused: ${evalsErr.message}` }

  // THE MESSAGES THIS SESSION DRAFTED (2026-09-07). agent_client_messages.
  // managed_agent_session_id is stamped on every proposal and the feed's
  // team/agent scope filters on it — but that filter is a `.or()` string built
  // at runtime (see the scope block in loadCommandCenter), so the drawer had no
  // static reader that shows an operator WHICH proposals a session produced.
  // Tenant-anchored on the session's own brokerage (already scope-proven above),
  // and a refused read is reported, never rendered as "drafted nothing".
  const { data: drafted, error: draftedErr } = await supabase
    .from("agent_client_messages")
    .select("id, audience, channel, subject, status, proposed_at")
    .eq("managed_agent_session_id", session.id as string)
    .eq("brokerage_id", session.brokerage_id as string)
    .order("proposed_at", { ascending: false })
    .limit(50)
  if (draftedErr) return { ok: false, error: `Client-message read was refused: ${draftedErr.message}` }

  return {
    ok: true,
    detail: {
      id:          session.id as string,
      brokerageId: session.brokerage_id as string,
      agentKind,
      model,
      anthropicAgentId,
      entityType:  session.entity_type as string,
      entityId:    session.entity_id as string,
      status:      isManagerSessionStatus(session.status) ? session.status : "error",
      stopReason:  (session.stop_reason as string | null) ?? null,
      lastAgentMessage: typeof session.last_agent_message === "string"
        ? (session.last_agent_message as string)
        : null,
      createdAt:   session.created_at as string,
      lastEventAt: (session.last_event_at as string | null) ?? null,
      endedAt:     (session.ended_at as string | null) ?? null,
      evaluations: ((evals ?? []) as Array<Record<string, unknown>>).map((e) => ({
        iteration:   (e.iteration as number) ?? 0,
        result:      String(e.result ?? ""),
        explanation: (e.explanation as string | null) ?? null,
        inputTokens: (e.input_tokens as number | null) ?? 0,
        outputTokens: (e.output_tokens as number | null) ?? 0,
        cacheReadInputTokens: (e.cache_read_input_tokens as number | null) ?? 0,
        evaluatedAt: (e.evaluated_at as string | null) ?? null,
      })),
      clientMessages: ((drafted ?? []) as Array<Record<string, unknown>>).map((m) => ({
        id:         String(m.id),
        audience:   (m.audience as string | null) ?? null,
        channel:    (m.channel as string | null) ?? null,
        subject:    (m.subject as string | null) ?? null,
        status:     (m.status as string | null) ?? null,
        proposedAt: (m.proposed_at as string | null) ?? null,
      })),
    },
  }
}

/**
 * WAVE 156 (lane 156M, round 3) — THE HELD SENDS A PERSON MAY RELEASE, in the existing approval queue (no second queue).
 * The sink (lib/kernel/action-ledger.ts sinkRule, via lib/providers/dispatch.ts originAtSink) HELD these outbound proposals because
 * an untrusted origin (a model, an inbound message) set their privilege; each hold kept its envelope. Read from the ledger ONLY, pinned
 * to ONE tenant; a hold already approved (`comms.decision.send_touch` with `approves`) or closed (`comms.decision.do_nothing` with
 * `declines`) is not listed. Who / what / why come from the row itself. Released through app/actions/command-center.ts (queue
 * `held_send`) → lib/providers/dispatch.ts approveHeldSend + releaseApprovedSend, or closed through declineHeldSend.
 * @proofSeam driven by scripts/wave156-m-guard.ts §K.
 */
export async function loadHeldSendActions(
  supabase: { from: (t: string) => any }, brokerageId: string, limit: number, now: Date,
): Promise<Array<Omit<CommandCenterAction, "managerKey" | "managerLabel">>> {
  const q = await loadHeldSendQueue(supabase, brokerageId, now, { offset: 0, limit })
  return q.ok ? q.items : []
}

/** The queue's totals the approver sees beside the page (every listed hold, however old). */
export interface HeldSendQueueTotals { listed: number; held: number; dueToExpire: number; expired: number; scanned: number }

/**
 * WAVE 157 (157R.2, D08 / W157-32 — round 2, integrator item 1): THE HELD-SEND QUEUE IS DEFINED BY STATE. Every held send of the
 * tenant is walked (lib/kernel/held-send-expiry.ts walkHeldSendHolds — keyset pages, no look-back window, no cap) and classified by
 * its own ledger keys (classifyHeldSends). LISTED until resolved: open (held → actionable; past the tenant's window but not yet
 * swept → `due_to_expire`, which no door will send), or expired-unreviewed and not yet repaired / dismissed (`expired`). The caller
 * pages it (`offset`, `limit`) and is told the totals. A refused read fails CLOSED and says so (`ok: false`) — never a short list.
 */
export async function loadHeldSendQueue(
  supabase: { from: (t: string) => any }, brokerageId: string, now: Date, page: { offset: number; limit: number },
): Promise<{ ok: true; items: Array<Omit<CommandCenterAction, "managerKey" | "managerLabel">>; totals: HeldSendQueueTotals } | { ok: false; error: string }> {
  if (!brokerageId) return { ok: false, error: "no tenant" }
  const X = await import("./held-send-expiry")
  const policy = await X.loadHeldSendExpiryPolicy(supabase, brokerageId)
  const cols = "id, brokerage_id, actor_manager_key, actor_user_id, subject_type, subject_id, system_source, reason_detail, detail, created_at"
  const listed: Array<{ row: Record<string, any>; state: import("./held-send-expiry").HeldSendState }> = []
  const fault: { error: string | null } = { error: null }
  const walked = await X.walkHeldSendHolds(supabase, brokerageId, cols, async (rows) => {
    if (rows.length === 0 || fault.error) return
    const cls = await X.classifyHeldSends(supabase, brokerageId, rows.map((r) => r.id))
    if (!cls.ok) { fault.error = cls.error; return }
    for (const r of rows) { const st = cls.states.get(r.id); if (st && X.heldSendIsListed(st)) listed.push({ row: r as Record<string, any>, state: st }) }
  })
  if (!walked.ok || fault.error) {
    const why = walked.ok ? String(fault.error) : walked.error
    console.error("[command-center] held-send queue read refused — none listed (fail closed):", why)
    return { ok: false, error: why }
  }
  // The expiry rows of the recorded-expired holds (who / when / the window they expired under), read by key.
  const expiredIds = listed.filter((l) => l.state.closure !== null).map((l) => l.row.id as string)
  const expiryByHold = new Map<string, Record<string, any>>()
  for (let i = 0; i < expiredIds.length; i += 200) {
    const keys = expiredIds.slice(i, i + 200).map((h) => `${brokerageId}:held_send_decline:${h}`)
    const { data, error } = await supabase.from("agent_action_ledger").select("detail").eq("brokerage_id", brokerageId).in("idempotency_key", keys)
    if (error) { console.error("[command-center] expired held-send read refused — none listed (fail closed):", error.message); return { ok: false, error: error.message } }
    for (const x of (data ?? []) as Array<Record<string, any>>) if (x.detail?.declines) expiryByHold.set(String(x.detail.declines), x)
  }
  const items = listed
    .sort((a, b) => String(a.row.created_at ?? "").localeCompare(String(b.row.created_at ?? "")) || String(a.row.id).localeCompare(String(b.row.id)))
    .map(({ row: held, state }) => {
      const env = held.detail.held_send as { kind: "sms" | "email"; params: Record<string, unknown> }
      const p = env.params ?? {}
      const sla = evaluateApprovalSla(held.created_at ?? null, now)
      const why = String(held.detail?.governance?.rationale ?? held.reason_detail ?? "held for a person's verification")
      const recorded = expiryByHold.get(String(held.id))
      const win = X.heldSendExpiryState(held.created_at ?? null, now, policy.days)
      const status: "held" | "due_to_expire" | "expired" = state.closure !== null ? "expired" : win.expired ? "due_to_expire" : "held"
      const expiredAt = (recorded?.detail?.expiry?.expired_at as string | undefined) ?? win.expiresAt
      const windowDays = (recorded?.detail?.expiry?.policy_days as number | undefined) ?? policy.days
      return {
        id: String(held.id), queue: "held_send" as const, brokerageId, actionType: status === "held" ? "release_held_send" : "repair_expired_held_send",
        rationale: (status === "held"
          ? `Held by the send gate: ${why}`
          : status === "due_to_expire"
            ? `Past its ${windowDays}-day review window (${expiredAt ? expiredAt.slice(0, 10) : "date unknown"}) — it will NOT be sent. Its expiry is recorded by the next sweep or by anyone acting on it. Re-draft it against the conversation as it stands now, or dismiss it. Originally held: ${why}`
            : `Expired unreviewed after ${windowDays} days${expiredAt ? ` (${expiredAt.slice(0, 10)})` : ""} — it was NOT sent. Re-draft it against the conversation as it stands now, or dismiss it. Originally held: ${why}`).slice(0, 600),
        actionInput: {
          agent_kind: held.actor_manager_key ?? null, channel: env.kind, to: String(p.to ?? ""), subject: (p.subject as string | undefined) ?? null,
          body: String(env.kind === "sms" ? (p.message ?? "") : (p.text ?? p.html ?? "")).slice(0, 2000), recipient_contact_id: (p.contactId as string | undefined) ?? null,
          proposed_by: String(held.detail?.governance?.trust_class ?? "unknown origin"), system_source: held.system_source ?? null,
          expired: status !== "held", expires_at: expiredAt, review_window_days: windowDays, repairs: held.detail?.repairs ?? null,
        },
        status, proposedAt: held.created_at ?? null, ageHours: sla.ageHours, slaLevel: sla.level,
      }
    })
  const totals: HeldSendQueueTotals = {
    listed: items.length, held: items.filter((i) => i.status === "held").length, dueToExpire: items.filter((i) => i.status === "due_to_expire").length,
    expired: items.filter((i) => i.status === "expired").length, scanned: walked.scanned,
  }
  const offset = Math.max(0, Math.trunc(page.offset) || 0), limit = Math.max(1, Math.trunc(page.limit) || 50)
  return { ok: true, items: items.slice(offset, offset + limit), totals }
}
