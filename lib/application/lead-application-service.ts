import { decideLeadReopenReason, isLeadRejected, leadNotesAfterReopen, LEAD_NOT_REJECTED_FILTER, LEAD_REJECTED_STATUS } from "@/app/types/lead-management"
import { LEAD_LIFECYCLE_DEFAULT } from "@/lib/lead-pipeline/lead-lifecycle"
import { evaluateAssignmentEligibility } from "@/lib/lead-assignment/rule-matcher"
import { stopQueuedLeadWork, type StoppedLeadWork } from "@/lib/contact-promotion/lead-deactivator"
import { createServiceClient } from "@/lib/supabase/service"
import { createClient } from "@/lib/supabase/server"
import { revalidatePath } from "next/cache"
// Wave 148 (lane 148B): the import rides THE one contact door (which runs resolveAgentForContact itself).
import { captureContact, CAPTURE_MERGE_WITHHELD } from "@/lib/contact-pipeline/contact-capture"
import { normalizeContactIntent, type ContactIntent } from "@/lib/contact-types"
import { statusForNewContact } from "@/lib/contact-promotion/qualification"
// The ONE rejection-reason list lives beside LeadStatus in the lead vocabulary the Lead Desk's client screen also reads (a
// pure module: no client, no env). lib/video reads app/types/video-generation the same way.
import { decideLeadRejectionReason, leadNotesAfterRejection } from "@/app/types/lead-management"

// ─────────────────────────────────────────────────────────────────────────────
// LEAD APPLICATION SERVICE — business model
//
// Inbound data enters the system through TWO lanes, distinguished by whether
// the source captured TCPA consent at acquisition time:
//
//   LANE A — RAW SCRAPED (no consent at source)
//     BatchData motivated sellers, ZenRows (Nextdoor, Google Search), Apify
//     (Facebook groups, Reddit, public real-estate scrapes, Yelp, Maps), OSINT
//     (LinkedIn, court records). These land in `raw_scraped_leads`
//     (platform-owned RLS) and flow through the pipeline:
//       territory → identity → pre-dedup → enrich → post-dedup → promotion.
//     On promotion a `leads` row is created (brokerage-assigned, unconsented).
//     AI-ISA may email + send direct mail (when mailing_address_verified) but
//     phone/SMS are TCPA-gated. On qualification + consent, the lead is
//     promoted to `contacts` (agent-assigned).
//
//   LANE B — CONSENTED AT SOURCE (forms / Facebook ads / real-estate sites)
//     Lead-capture forms, paid social opt-ins, Zillow/Realtor.com/etc.
//     The source provider already captured TCPA consent, so these rows
//     SKIP `raw_scraped_leads` and `leads` entirely and land directly in
//     `contacts` with tcpa_consent=true stamped. They are deduped against
//     existing contacts in the brokerage on email + phone_digits, enrichment
//     is enqueued, and AI-ISA outreach is auto-enabled UNLESS the row's
//     status indicates an active relationship (representation,
//     active_transaction, under_contract) where outreach would be inappropriate.
//
// AGENT ASSIGNMENT (both lanes)
//   Every contact requires an owner agent (agents.id, NOT users.id — per
//   migration 111). Assignment runs through resolveAgentForContact in
//   lib/lead-assignment/contact-assignment.ts with precedence:
//     1. row's owner_agent_id (form-attached / agent-tagged paid social)
//     2. solo-agent brokerages → the solo agent
//     3. brokerage assignment_rules in priority order
//     4. load-balance fallback on active brokerage agents
//   The CRM (/crm) lists contacts only — leads live in admin lead-management
//   at /app/leads until consent + assignment promotes them to contacts.
//
// AI-ISA AUTO-ENROLLMENT
//   New contacts default to ai_isa_enabled=true so ISA outreach starts
//   automatically. Contacts that already represent an active relationship
//   (status ∈ representation / active_transaction / under_contract / client /
//   lifetime_customer) default to ai_isa_enabled=false; the assigned agent
//   can manually re-enable ISA per contact if they want it on.
//
// Function map below:
//   • serviceGetLeads / serviceGetLead — query `leads` (Lane A, post-promotion)
//                                        for the admin CRM view at /app/leads.
//   • serviceEnrichLead               — REQUEST enrichment through the one governed queue
//                                       (lib/enrichment/lead-enrichment-core.ts); stamps nothing itself.
//   (lead → contact promotion is the kernel command convertLeadToContact, used
//    by the lead-lifecycle action — consolidated; the former service variants
//    were removed.)
//   • serviceRejectLead               — mark a `leads` row rejected for a REQUIRED reason from the one list;
//                                       the notes are kept and one dated line added (no dedicated columns).
//   • serviceImportLeads              — Lane B entry point. Writes directly to
//                                       `contacts` with consent stamped, dedup,
//                                       and resolveAgentForContact. NEVER
//                                       bypass dedup; NEVER route Lane B
//                                       through raw_scraped_leads.
// ─────────────────────────────────────────────────────────────────────────────

// Types inlined here — canonical home for lead domain types (no upward imports)
export type LeadScore = 'hot' | 'warm' | 'cold' | 'unqualified'
// WAVE 149 (lane 149A — owner ruling 3): intent is buyer | seller | both. TOMBSTONE: 'buying' | 'selling' | 'renting' |
// 'investing' | 'unknown' stood here — a second spelling of intent (leads.lead_type is written 'buyer' / 'seller', so a
// `lead_type = 'buying'` filter matched nothing) plus a persona ('investing' → contact_persona 'investor') and two non-intents.
export type LeadIntent = ContactIntent
export type LeadStatus = 'new' | 'contacted' | 'qualified' | 'nurturing' | 'converted' | 'lost' | 'inactive'
export type LeadSource = 'website' | 'referral' | 'social_media' | 'paid_ads' | 'open_house' | 'cold_call' | 'zillow' | 'realtor' | 'other'
export type Lead = {
  id: string
  first_name?: string
  last_name?: string
  email?: string
  phone?: string
  score?: LeadScore
  intent?: LeadIntent
  status?: LeadStatus
  source?: LeadSource
  agent_id?: string
  brokerage_id?: string
  created_at?: string
  updated_at?: string
  [key: string]: any
}

/**
 * THE ONE BROKERAGE LEAD LIST.
 *
 * ── MERGED IN (wave 14), BEFORE the duplicate was retired ────────────────────
 * app/actions/leads.ts used to export a second `getLeads` over the same table,
 * with the same session-derived brokerage scope and a DIFFERENT filter
 * vocabulary. It had no caller — its apparent one was a comment in the deleted
 * app/api/leads/list/route.ts, the string-literal false positive class the
 * wired-surface guard was hardened against. Per CLAUDE.md §1 the survivor takes
 * the capability FIRST and the duplicate goes second, so the six filters that
 * lived only there are here now:
 *
 *   lifecycleState        → leads.lifecycle_state (the ISA pipeline vocabulary;
 *                           NOT the same column as `status`, which is the lead-desk
 *                           disposition. Both are kept because both have writers.)
 *   urgencyLevel          → leads.urgency_level
 *   assignedAgentId       → leads.agent_id, as an admin-view NARROWING. Under
 *                           adminView:false the agent scope already pins the
 *                           caller's own rows and this cannot widen it.
 *   aiIsaOwner            → leads.ai_isa_owner
 *   minimumViableForIsa   → leads.minimum_viable_for_isa
 *   activeOnly            → leads.is_active
 *
 * `activeOnly` is OPT-IN rather than the retired function's unconditional
 * `.eq("is_active", true)`. Silently adopting that default here would have
 * removed rows from the live /app/leads table the moment this shipped — a
 * behaviour change dressed as a merge. The caller asks for it.
 *
 * NOT merged, deliberately: the retired function's ROLE LADDER
 * (TENANT_ADMIN_USER_TYPES + 'isa', which admits team_lead and isa but not
 * platform staff) differs from this lane's (LEAD_DESK_ROLES + platform staff).
 * Widening or narrowing an access roster is an owner ruling, not a merge — the
 * same call already recorded on the getLead tombstone in
 * app/actions/lead-management.ts.
 */
export async function serviceGetLeads(
  agentId: string,
  brokerageId: string,
  params?: {
    search?: string
    score?: LeadScore
    intent?: LeadIntent
    status?: LeadStatus
    leadStage?: string
    reengagementStatus?: string
    source?: LeadSource
    page?: number
    limit?: number
    sortBy?: string
    sortOrder?: "asc" | "desc"
    adminView?: boolean
    /** ── merged from the retired app/actions/leads.ts:getLeads ── */
    lifecycleState?: string
    urgencyLevel?: string
    assignedAgentId?: string
    aiIsaOwner?: boolean
    minimumViableForIsa?: boolean
    activeOnly?: boolean
    /**
     * TEAM ROW SCOPE — the agents.id list of the caller's own team(s), supplied
     * by lib/auth/lead-visibility.ts and NEVER by a request body.
     *
     * A NARROWING only, and structurally incapable of widening: it is an
     * additional `.in("agent_id", …)` on top of the brokerage pin and (on the
     * agent view) on top of the caller's own agent pin, so it can only
     * intersect. It exists because the owner's ruling admits `team_lead` to the
     * lead desk while "teams see only their own board" still holds — an
     * admission with no row scope would hand every team lead the brokerage's
     * whole desk. An EMPTY array means "a team with no agents", which correctly
     * matches nothing; `undefined` means brokerage or platform scope, i.e. no
     * team narrowing at all. The two must not be collapsed.
     */
    teamAgentIds?: string[]
  }
) {
  const supabase = await createClient()

  const page = params?.page || 1
  const limit = params?.limit || 10
  const offset = (page - 1) * limit

  let query = supabase
    .from("leads")
    .select("*", { count: "exact" })
    .eq("brokerage_id", brokerageId)

  // Admin/broker view: show all leads in brokerage; agent view: scope to own leads
  if (!params?.adminView) {
    query = query.eq("agent_id", agentId)
  }

  if (params?.search) {
    query = query.or(
      `first_name.ilike.%${params.search}%,last_name.ilike.%${params.search}%,email.ilike.%${params.search}%,phone.ilike.%${params.search}%`
    )
  }
  if (params?.score) query = query.eq("lead_score", params.score)
  if (params?.intent) {
    // ONE intent reader (lib/contact-types.ts): a legacy 'buying' from an old client still filters on the stored 'buyer'.
    const intent = normalizeContactIntent(params.intent)
    if (intent) query = query.eq("lead_type", intent)
  }
  // A REJECTED lead is closed: it is off every desk view and total, and found by asking for it (status "rejected").
  if (params?.status) query = query.eq("status", params.status)
  else query = query.or(LEAD_NOT_REJECTED_FILTER)
  // The Lead Desk's "Marked stale" and "Ghost Recovery" views: the columns its tiles count, not `status`.
  if (params?.leadStage) query = query.eq("lead_stage", params.leadStage)
  if (params?.reengagementStatus) query = query.eq("reengagement_status", params.reengagementStatus)
  if (params?.source) query = query.eq("source", params.source)

  // ── the merged filters ──────────────────────────────────────────────────────
  if (params?.lifecycleState) query = query.eq("lifecycle_state", params.lifecycleState)
  if (params?.urgencyLevel) query = query.eq("urgency_level", params.urgencyLevel)
  // NARROWING ONLY. On the agent view agent_id is already pinned above to the
  // caller's own id, so this second .eq() can only intersect with it — a caller
  // naming somebody else's agent id gets an empty page, never their leads.
  if (params?.assignedAgentId) query = query.eq("agent_id", params.assignedAgentId)
  // TEAM ROW SCOPE. Applied after every other filter and never in place of one —
  // it intersects, it cannot widen. `[]` (a team with no agents) becomes an
  // impossible filter rather than an empty `.in()` list, whose PostgREST spelling
  // is not a filter at all.
  if (params?.teamAgentIds !== undefined) {
    query = params.teamAgentIds.length > 0
      ? query.in("agent_id", params.teamAgentIds)
      : query.eq("agent_id", "00000000-0000-0000-0000-000000000000")
  }
  if (params?.aiIsaOwner !== undefined) query = query.eq("ai_isa_owner", params.aiIsaOwner)
  if (params?.minimumViableForIsa !== undefined) {
    query = query.eq("minimum_viable_for_isa", params.minimumViableForIsa)
  }
  if (params?.activeOnly) query = query.eq("is_active", true)

  const sortBy = params?.sortBy || "created_at"
  const sortOrder = params?.sortOrder || "desc"
  query = query.order(sortBy, { ascending: sortOrder === "asc" })
  query = query.range(offset, offset + limit - 1)

  const { data, error, count } = await query
  if (error) throw error

  return {
    leads: data || [],
    total: count || 0,
    page,
    limit,
    totalPages: Math.ceil((count || 0) / limit),
  }
}

export async function serviceGetLead(agentId: string, brokerageId: string, id: string) {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from("leads")
    .select("*")
    .eq("id", id)
    .eq("agent_id", agentId)
    .eq("brokerage_id", brokerageId)
    .single()

  if (error) throw error
  return data
}

/**
 * WAVE 155 (lane 155S3 — the TRUTH fix; CLAUDE.md §1 "extend before replacing", directive "unmeasured is unknown").
 *
 * BEFORE: this called NO provider (a `// TODO: Call AI enrichment service` stood where the call should be) and then stamped
 * the lead `enrichment_status: "enriched"`, `last_enriched_at: now` and an INVENTED `enrichment_confidence: 0.8`. All three
 * were false: nothing was looked up, "enriched" is not even a word of the ONE leads.enrichment_status vocabulary
 * (lib/lead-pipeline/enrichment-retry.ts LEAD_ENRICHMENT_STATUSES = pending | partial | complete, wave 151), and the fresh
 * `last_enriched_at` made lib/enrichment/lead-freshness.ts treat the lead as recently enriched so the real net skipped it.
 * It also filtered `.eq("agent_id", agentId)`, which a lead-desk seat (no agents row) never matches.
 *
 * AFTER: the button asks THE ONE governed enrichment door — lib/enrichment/lead-enrichment-core.ts queueLeadEnrichment (the
 * one writer of a lead-triggered lead_enrichment_queue row: identifier gate, freshness by evidence, live-deal suppression,
 * pending-row idempotency, backlog cap, vendor-budget pre-flight). NOTHING is stamped on the lead here: the drain records
 * `complete` / `partial` and the provider's confidence only when a provider actually answers. The caller (app/actions/
 * lead-management.ts enrichLead) has already gated the lead desk and the lead's row scope; the tenant is the session's.
 * `_agentId` is kept for the signature only — Leads belong to the brokerage, not to an agent predicate.
 */
export type LeadEnrichRequestOutcome =
  | { status: "queued" }
  | { status: "already_queued" | "recently_enriched" | "already_enriched" }
  | { status: "refused"; reason: string; error?: string }

// WAVE 159 (lane 159T, R-06): `requestedByUserId` is the named seat that may re-buy a lead already purchased — passed
// ONLY by enrichLead after its commerce-tier check and inside its ledger receipt. Null = the request is treated as
// automatic and an already-bought lead is refused `already_enriched` (an honest "nothing to do", not a failure).
export async function serviceEnrichLead(_agentId: string | null, brokerageId: string, leadId: string, requestedByUserId: string | null = null): Promise<LeadEnrichRequestOutcome> {
  const { queueLeadEnrichment } = await import("@/lib/enrichment/lead-enrichment-core")
  const outcome = await queueLeadEnrichment({ leadId, brokerageId, triggerType: "manual_request", requestedByUserId })
  revalidatePath("/leads")
  if (outcome.queued) return { status: "queued" }
  if (outcome.reason === "already_queued" || outcome.reason === "recently_enriched") return { status: outcome.reason }
  if (outcome.reason === "already_enriched") return { status: "already_enriched" }
  return { status: "refused", reason: outcome.reason ?? "error", error: outcome.error }
}

/**
 * REJECT ONE LEAD, FOR A REASON (owner ruling 2026-12-26, OI-P10-4: "Rejecting a lead should prompt a reason"). The reason is
 * decided by the one list (app/types/lead-management.ts decideLeadRejectionReason): a lead is never rejected without one.
 * The caller (app/actions/lead-management.ts rejectLead) has already gated the lead desk and the lead's row scope
 * (requireLeadDesk + leadIsInScope); the tenant is the session's.
 *
 * TWO FAULTS FIXED HERE (wave 159 round QZ pass 11, lane YC; found by the integrator):
 *   · it REPLACED `leads.notes` with "Rejected: …", destroying whatever a person had written there. The notes are read first
 *     and kept byte for byte; the rejection is one dated line after them (leadNotesAfterRejection). leads has no
 *     rejection_reason / rejected_at column; the reason CODE is on the action ledger row the caller writes.
 *   · it filtered `.eq("agent_id", agentId)`. A Lead Desk lead belongs to the BROKERAGE and usually has no agent, and a desk
 *     seat often has no agents row (agentId null — and `agent_id = NULL` is never true), so an unassigned lead could not
 *     be rejected at all, nor a lead worked by any agent but the seat's own. The scope check already made is the one that decides: this pins id + brokerage only, as
 *     the live leads_update policy does (is_lead_visible_role() AND has_brokerage_access(brokerage_id), read 2026-12-26).
 *     `_agentId` is kept for the signature only, as serviceEnrichLead keeps it.
 *
 * The update is `.select()`ed and its rows COUNTED (CLAUDE.md §3: an update that matches nothing resolves as success). Zero
 * rows is a failure that says so. A refusal is returned in words, never thrown, and nothing is written for it.
 * `leads.status` has no CHECK in the live database (read 2026-12-26; scripts/check-vocabularies.ts lists none), so
 * "rejected" is accepted.
 *
 * A REJECTED LEAD IS CLOSED (same round, lane YK): the same update retires it (is_active false, ai_isa_owner false — the flags
 * every active queue and the AI ISA already read), then what is queued for it is stopped through the deactivation door
 * (lib/contact-promotion/lead-deactivator.ts stopQueuedLeadWork). Consent records are not touched: a rejection is not an opt-out.
 */
export async function serviceRejectLead(
  _agentId: string | null,
  brokerageId: string,
  leadId: string,
  reason: unknown,
  now: Date = new Date(),
): Promise<{ ok: true; lead: { id: string; status: string }; stoppedWork: StoppedLeadWork } | { ok: false; error: string }> {
  const decided = decideLeadRejectionReason(reason)
  if (!decided.ok) return { ok: false, error: decided.error }
  if (!brokerageId || !leadId) return { ok: false, error: "No lead or brokerage was given, so nothing was changed." }

  const supabase = await createClient()

  const { data: current, error: readError } = await supabase
    .from("leads")
    .select("id, notes")
    .eq("id", leadId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (readError) return { ok: false, error: "The lead could not be read, so it was not rejected. Nothing was changed." }
  if (!current) return { ok: false, error: "That lead is not on this desk, so it was not rejected. Nothing was changed." }

  const { data: rows, error } = await supabase
    .from("leads")
    .update({
      status: LEAD_REJECTED_STATUS,
      // CLOSED (wave 159 QZ pass 11, lane YK): the flags every active queue and the AI ISA already read. No consent column is
      // written — a rejection is not an opt-out.
      is_active: false,
      ai_isa_owner: false,
      notes: leadNotesAfterRejection((current as { notes?: string | null }).notes, decided, now),
      updated_at: now.toISOString(),
    })
    .eq("id", leadId)
    .eq("brokerage_id", brokerageId)
    .select("id, status")
  if (error) return { ok: false, error: "The rejection was refused by the database. Nothing was changed." }
  const changed = Array.isArray(rows) ? rows : []
  if (changed.length === 0) {
    return { ok: false, error: "Nothing was changed: the lead could not be updated from this desk. Reload the Lead Desk and try again." }
  }

  // What is queued for it stops now, through the deactivation door. The seat is gated, and the counted update above proved
  // this lead is this brokerage's, so the stop runs on the service client (RLS would silently skip another agent's rows).
  const stoppedWork = await stopQueuedLeadWork(createServiceClient(), { leadId, brokerageId, now })

  revalidatePath("/leads")
  return { ok: true, lead: changed[0] as { id: string; status: string }, stoppedWork }
}

/**
 * REOPEN A REJECTED LEAD, FOR A REASON (wave 159 QZ pass 11, lane YK). The mirror of serviceRejectLead: the caller
 * (app/actions/lead-management.ts reopenLead) has gated the desk and the lead's row scope. It comes back NOT QUALIFIED YET —
 * stage 'new', and a lifecycle state that would by itself open the assignment gate (or put it back with the ISA) returns to
 * 'raw'; consent columns are not touched. The AI ISA is not re-armed and stopped work is not restarted. The notes keep the
 * rejection line and gain a dated "Reopened" line. Counted; zero rows is a failure in words.
 */
export async function serviceReopenLead(
  brokerageId: string,
  leadId: string,
  reasonInput: unknown,
  now: Date = new Date(),
): Promise<{ ok: true; lead: { id: string; status: string } } | { ok: false; error: string }> {
  const decided = decideLeadReopenReason(reasonInput)
  if (!decided.ok) return { ok: false, error: decided.error }
  if (!brokerageId || !leadId) return { ok: false, error: "No lead or brokerage was given, so nothing was changed." }

  const supabase = await createClient()
  const { data: current, error: readError } = await supabase
    .from("leads")
    .select("id, status, notes, contact_id, lifecycle_state")
    .eq("id", leadId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (readError) return { ok: false, error: "The lead could not be read, so it was not reopened. Nothing was changed." }
  const lead = current as { status?: string | null; notes?: string | null; contact_id?: string | null; lifecycle_state?: string | null } | null
  if (!lead) return { ok: false, error: "That lead is not on this desk, so it was not reopened. Nothing was changed." }
  if (!isLeadRejected(lead.status)) return { ok: false, error: "That lead is not rejected, so there is nothing to reopen. Nothing was changed." }

  const reset = lead.lifecycle_state === "isa_qualifying" || evaluateAssignmentEligibility(null, lead.lifecycle_state).ok
  const { data: rows, error } = await supabase
    .from("leads")
    .update({
      status: "new",
      lead_stage: "new",
      ...(reset ? { lifecycle_state: LEAD_LIFECYCLE_DEFAULT } : {}),
      is_active: !lead.contact_id,
      notes: leadNotesAfterReopen(lead.notes, decided.reason, now),
      updated_at: now.toISOString(),
    })
    .eq("id", leadId)
    .eq("brokerage_id", brokerageId)
    .eq("status", LEAD_REJECTED_STATUS)
    .select("id, status")
  if (error) return { ok: false, error: "The reopen was refused by the database. Nothing was changed." }
  const changed = Array.isArray(rows) ? rows : []
  if (changed.length === 0) return { ok: false, error: "Nothing was changed: the lead could not be updated from this desk. Reload the Lead Desk and try again." }

  revalidatePath("/leads")
  return { ok: true, lead: changed[0] as { id: string; status: string } }
}

// Lane B import: forms / Facebook ads / real-estate-site exports land here.
// Each row goes through THE one contact door (captureContact — dedupe, merge,
// assignment, enrichment). Consent is recorded ONLY when the uploaded row itself
// attests it (wave 148: the old blanket tcpa_consent=true was a fabricated consent).
//
// Agent assignment per the user's product rules:
//   - If the row carries an explicit owner agent (form attached to an
//     agent's landing page, agent-tagged FB ad), that agent stays.
//   - Solo-agent brokerage → assigned to the solo agent.
//   - Otherwise → brokerage assignment rules, then load-balance fallback.
//   See lib/lead-assignment/contact-assignment.ts.
//
// AI-ISA outreach is auto-enabled UNLESS the imported row carries a status
// that signals an active client relationship — those rows would inherit
// `ai_isa_enabled=false` and the agent can re-enable it manually later if
// they want ISA outreach despite the existing relationship.
//
// Returns { imported, deduped, unassigned } counts. Enrichment runs
// asynchronously through the existing contact-enrichment path.
export async function serviceImportLeads(
  agentId: string,
  brokerageId: string,
  leads: Array<Partial<Lead> & { owner_agent_id?: string | null }>,
  /** R2B-07: users.id of the importing seat — named on a staff attestation. */
  actorUserId: string | null = null,
) {
  const supabase = await createClient()

  if (!leads?.length) return { imported: 0, deduped: 0, unassigned: 0, alreadyInBrokerage: 0 }

  // Statuses where AI-ISA outreach must NOT auto-enable (active relationship).
  // Matches REPRESENTATION_LOCK_STATES (lib/kernel/compliance.ts authority gate).
  const RESTRICTED_STATUSES = new Set([
    "representation",
    "active_transaction",
    "under_contract",
    "client",
    "lifetime_customer",
  ])

  let imported = 0
  let deduped = 0
  let unassigned = 0
  let alreadyInBrokerage = 0

  for (const lead of leads) {
    const incomingStatus = (lead.status ?? "new").toString().toLowerCase()
    const aiIsaEnabled = !RESTRICTED_STATUSES.has(incomingStatus)
    // Owner ruling 3 (wave 149A): the import's stated intent, read through the ONE intent reader — buyer | seller | both, else NULL.
    const importedIntent = normalizeContactIntent((lead.lead_type as string | null | undefined) ?? lead.intent ?? null)

    // OWNER RULING, verbatim: "invitation from a lead converting to a contact makes
    // sense for status qualified but any other new contacts coming in from forms,
    // lead magnets, other real estate sites, etc. haven't been qualified yet."
    //
    // AN IMPORT IS ONE OF THOSE DOORS, and this is the door where the claim is
    // cheapest to forge: `lead.status` is caller-supplied all the way from
    // app/actions/lead-management.ts:209 `importLeads`, which is a "use server"
    // export and therefore a PUBLIC HTTP ENDPOINT (CLAUDE.md §4). An uploaded row
    // that simply said `status: "qualified"` is NOT believed — `contacts.status =
    // 'qualified'` is EARNED by the lead→contact CONVERSION path alone
    // (lib/portal/portal-invite-core.ts stampQualifiedIfLeadConverted). Only the
    // qualified spelling is refused, and only for what gets STORED.
    const storedStatus = statusForNewContact(incomingStatus, "new")
    const sourceLabel = lead.source ?? "admin_import"

    // CONSENT IS NEVER FABRICATED (wave 148, lane 148B — owner ruling 3). TOMBSTONE: this door stamped
    // `tcpa_consent: true` on EVERY imported row ("Lane B: consent was captured at source") — a claim with no wording, no
    // time and no evidence behind it, which the dispatch TCPA gate then believed. A row carries consent only when the
    // import itself ATTESTS it (an explicit `tcpa_consent: true` column on the uploaded row), recorded as the importing
    // agent's attestation with whatever wording the row carried — never invented.
    // WAVE 159 (lane 159T, R2B-07 — P0): and an attestation is ALL it is. This door acts for the signed-in SEAT, not for the person:
    // the row's `tcpa_consent: true` (and any `tcpa_consent_text` the file carried) is the uploader's claim, so it no longer reaches
    // tcpa_consent / its date / a phone preference. TOMBSTONE: the `import_attested:` source and the row's wording (or a stand-in
    // "[import attested consent by agent …]") were passed as if they were the person's evidence. Now only the claim is passed, and
    // captureContact (the one writer) turns it into a staff attestation through the ONE seam
    // (lib/contact-pipeline/staff-consent-attestation.ts staffConsentAttestation — lane 159E1's decision weighs it).
    const attested = (lead as Record<string, unknown>).tcpa_consent === true

    // ONE DOOR (wave 148, lane 148B — owner ruling 4; lane 147Z Still open 1). TOMBSTONE (orphan doctrine §1.1): the
    // email / phone_digits `.or()` dedupe (error unread, the raw value spliced into the filter), the resolveAgentForContact
    // call and the contacts INSERT that stood here were a second contact writer. Merged onto THE one survivor —
    // lib/contact-pipeline/contact-capture.ts captureContact — riding this door's own session client (the injected-client
    // contract; RLS stays the gate). Preserved: the owner precedence (a row's owner_agent_id, else the brokerage rules —
    // captureContact calls the same resolveAgentForContact), the assignment attribution and the import provenance in
    // metadata, ai_isa_enabled off for an active-relationship status, the stored status, source / source_family, the
    // enrichment queue (captureContact's). CHANGED, on purpose: a row matching an existing contact is MERGED fill-if-empty
    // (its new facts land, nothing is overwritten, conflicts go to notes) instead of silently skipped — it is still counted
    // as `deduped`. A row with no eligible agent is still counted `unassigned` and skipped.
    try {
      const captured = await captureContact({
        brokerageId,
        ownerAgentId: lead.owner_agent_id ?? null,
        creatorUserId: null,
        source: sourceLabel,
        source_family: "contact_direct",
        // TOMBSTONE (wave 149, lane 149A — owner ruling 3, m935): `contact_type: "lead"` stood here. The imported row's intent
        // is read from what the import says (buyer / buying / seller / both …) through the ONE intent reader; unknown → NULL.
        ...(importedIntent ? { contact_type: importedIntent } : {}),
        status: storedStatus,
        ai_isa_enabled: aiIsaEnabled,
        first_name: lead.first_name ?? null,
        last_name: lead.last_name ?? null,
        email: lead.email?.trim().toLowerCase() ?? null,
        phone: lead.phone ?? null,
        tcpa_consent: attested,
        attestedByUserId: actorUserId,
        metadata: {
          imported_via: "serviceImportLeads",
          imported_by_agent_id: agentId,
          original: lead as Record<string, unknown>,
        },
      }, {
        client: supabase,
        // R2B-07: a SEAT's import never merges onto a contact the seat cannot edit — the ONE write-reach primitive decides
        // (lib/auth/contact-access.ts assertCanActOnContact, intent "write"); a refusal touches nothing and echoes nothing.
        mayMerge: async (existingContactId: string) => {
          const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
          return (await assertCanActOnContact(existingContactId, { intent: "write" })).ok
        },
      })
      if (captured.action === "merged") deduped++
      else imported++
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if ((err as { code?: string } | null)?.code === CAPTURE_MERGE_WITHHELD) {
        // already in the brokerage, on a record this seat cannot edit — counted, nothing of that contact echoed
        alreadyInBrokerage++
      } else if (/no eligible agent/i.test(message)) {
        unassigned++
        console.error(`[serviceImportLeads] no eligible agent in brokerage ${brokerageId}; skipping import row`)
      } else {
        // Don't abort the batch on a single row failure — log and continue.
        console.error("[serviceImportLeads] capture failed:", message)
      }
    }
  }

  revalidatePath("/leads")
  revalidatePath("/crm")
  return { imported, deduped, unassigned, alreadyInBrokerage }
}

// ─────────────────────────────────────────────────────────────────────────────
// CONSOLIDATED (Data Steward audit): the former "LEADS-WIDE SERVICE FUNCTIONS"
// block (serviceCreateLead / serviceGetLeadsFull / serviceUpdateLead /
// serviceAssignLead / serviceScrape{Zillow,Nextdoor,BatchData,FacebookGroup,
// Craigslist}Leads / serviceEnrichLeadFull / serviceGetLeadsDashboardStats)
// was REMOVED after a full dependency investigation: zero callers anywhere
// (barrel re-export only), written against a schema `leads` never had
// (lead_status / lead_source / temperature / intent_type / assigned_agent_id /
// scraped_at / engagement_score), and it violated the canonical business
// process — scrapers must ingest through raw_scraped_leads → processRawRecord
// (AI-ISA owns leads until qualification), and assignment must run through the
// assignment engine + handleLeadAssigned (qualification gate + contact
// conversion). Canonical equivalents:
//   scraping      → lib/kernel/scraping.ts ingestRawSourceBatch + pipeline-processor
//   assignment    → lib/lead-assignment/assignment-engine evaluateAndAssignLead
//   enrichment    → lib/lead-pipeline/enrichment-orchestrator
//   lead queries  → serviceGetLeads above
// ─────────────────────────────────────────────────────────────────────────────
