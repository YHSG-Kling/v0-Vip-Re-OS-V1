import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { resolveAgentId } from "@/lib/kernel/agent-identity"
import { readRoleGrants, allRoles, selectPrimaryRole, selectTenantBrokerageId, selectVendorId } from "@/lib/auth/role-grants"
import { createServiceClient } from "@/lib/supabase/service"
import { convertToModelMessages, tool } from "ai"
import { streamTextRouted, AIFairUseError } from "@/lib/ai/models"
import { loadBrandVoicePrompt } from "@/lib/ai-isa/brand-voice-prompt"
import { batchDataMcpTools } from "@/lib/external/batchdata-ai-tools"
import { rentCastMcpTools } from "@/lib/external/rentcast-ai-tools"
import { resolveEffectiveBatchDataToolTier, filterToolsByTier, resolveToolPersona } from "@/lib/ai-isa/persona-tool-policy"
import { writeFollowUpActivity, buildCustomerFreeTools } from "@/lib/ai-isa/customer-context-tools"
import { buildQualificationPrompt, knownFactsBlock } from "@/lib/ai-isa/qualification-playbook"
import { loadContactMemoryForPrompt, contactMemoryPromptSection } from "@/lib/kernel/conversation-memory"
import { loadBrandPlaybookContext, type BrandPlaybookContext } from "@/lib/ai-isa/brand-playbook-context"
import {
  COPILOT_ADMITTED_ROLES, USER_TYPE_TOOL_POLICY, resolveUserTypeSeat, selectToolsForSeat, seatPromptBlock,
  type UserTypeSeat,
} from "@/lib/ai-isa/user-type-tool-policy"
import { buildUserTypeSeatTools } from "@/lib/ai-isa/user-type-tools"
import { z } from "zod"
import { titleIssuesForModel } from "@/lib/title-portal/constants"
import { LISTING_DESCRIPTION_STYLES } from "@/lib/listings/listing-description-styles"
import { NextRequest, NextResponse } from "next/server"

// TOMBSTONE (lane 77A, CLAUDE.md §6): the hand-typed PERMITTED_ROLES set that
// lived here (which OMITTED broker_owner and broker_admin — two storable seats
// this route refused with a 403) is GONE. Survivor: lib/ai-isa/user-type-
// tool-policy.ts::COPILOT_ADMITTED_ROLES, DERIVED from TENANT_ADMIN_USER_TYPES
// plus the producing/support/partner seats — one roster, never a second copy.
// Legacy spellings are still canonicalised by ROLE_ALIASES below before the
// set is consulted.

// ─── Role-scoped context loaders ────────────────────────────────────────────

async function loadAgentContext(service: ReturnType<typeof createServiceClient>, userId: string, brokerageId: string) {
  const today = new Date().toISOString().split("T")[0]

  // pass 11: contacts/transactions/leads.agent_id + tasks.assigned_to_agent_id
  // FK agents(id), NOT users(id) — filtering by the raw userId returned EMPTY
  // for every agent, so the AI chat saw no book of business. Resolve the
  // agents.id first (honest empty when the user has no agent profile).
  const { resolveAgentId } = await import("@/lib/kernel/agent-identity")
  const agentId = await resolveAgentId(service as any, userId)
  if (!agentId) return { contacts: [], transactions: [], tasks: [], leads: [], today }

  const [{ data: contacts }, { data: transactions }, { data: tasks }, { data: leads }] = await Promise.all([
    service.from("contacts")
      .select("id, first_name, last_name, email, phone, contact_persona, status, buyer_stage, engagement_score, intent_score")
      .eq("agent_id", agentId).eq("brokerage_id", brokerageId)
      .order("updated_at", { ascending: false }).limit(20),
    service.from("transactions")
      .select("id, deal_name, property_address, status, stage, close_date, purchase_price, health_score")
      .eq("agent_id", agentId).eq("brokerage_id", brokerageId)
      .not("status", "eq", "closed").limit(10),
    service.from("tasks")
      .select("id, title, status, priority, due_date, transaction_id, contact_id")
      .eq("assigned_to_agent_id", agentId)
      .lte("due_date", new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0])
      .neq("status", "completed").limit(15),
    service.from("leads")
      .select("id, first_name, last_name, lead_stage, lead_score, lifecycle_state, created_at")
      .eq("agent_id", agentId).eq("brokerage_id", brokerageId)
      .order("created_at", { ascending: false }).limit(10),
  ])

  return { contacts, transactions, tasks, leads, today }
}

// WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. This loader read every active agent's ytd_gci, every open deal
// and every active lead of the TENANT for any broker / admin seat — one office's broker included ("owner tenant-wide, broker
// per location"). It now takes the SESSION seat's ONE list scope (lib/auth/agent-work-oversight.ts, resolved in POST before
// this runs): tenant-wide → as before; narrower → only the agents and deals the scope reaches, and only the leads the lead desk
// (lib/auth/lead-visibility.ts applyLeadRowScope) shows this seat — none when the desk does not admit it. The leads read pins the session tenant itself too: a platform-kind desk scope with no tenant id pins nothing.
type BrokerReach = {
  scope: import("@/lib/auth/agent-work-oversight").AgentWorkListScope
  leads: import("@/lib/auth/lead-visibility").LeadRowScope | null
}
async function loadBrokerContext(service: ReturnType<typeof createServiceClient>, brokerageId: string, reach: BrokerReach) {
  const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const { applyLeadRowScope } = await import("@/lib/auth/lead-visibility")
  const tenantWide = reach.scope.kind === "tenant"
  const NO_ROW = "00000000-0000-0000-0000-000000000000"
  const agentsRead = service.from("agents")
    .select("id, user_id, ytd_gci, ytd_transactions, is_active")
    .eq("brokerage_id", brokerageId).eq("is_active", true)
  const [{ data: agents }, { data: transactions }, { data: activeLeads }] = await Promise.all([
    // `cap_progress` is NOT read here any more. It was `ytd_gci / cap_amount`
    // — the agent's own earnings against a brokerage-side ceiling, i.e. the
    // wrong side of the split — and nothing writes it now that the cap lives in
    // `agent_cap_tracking`. Feeding a stale, mis-scaled number into the broker's
    // AI context would have it assert cap facts that no cheque agrees with, so
    // it is dropped rather than approximated; the cap surfaces read the ledger.
    (tenantWide ? agentsRead : agentsRead.in("id", reach.scope.agentIds.length ? reach.scope.agentIds : [NO_ROW])).limit(30),
    applyAgentWorkListScope(
      service.from("transactions").select("id, deal_name, status, stage, close_date, purchase_price, health_score, agent_id"),
      reach.scope, { agent: "agent_id" },
    ).not("status", "eq", "closed").limit(20),
    reach.leads
      ? applyLeadRowScope(service.from("leads").select("id, lifecycle_state, lead_score").eq("brokerage_id", brokerageId), reach.leads).eq("is_active", true).limit(50)
      : Promise.resolve({ data: [] as Array<{ id: string; lifecycle_state: string | null; lead_score: number | null }> }),
  ])
  return { agents, transactions, activeLeads, reach: tenantWide ? "whole brokerage" : "the teams or offices you oversee" }
}

async function loadLenderContext(service: ReturnType<typeof createServiceClient>, userId: string) {
  // Lenders are vendors — resolve the lender vendor, then its assigned deals.
  const { lenderVendorForUser, lenderVendorTransactionIds, lenderFilterIds } =
    await import("@/lib/kernel/lender-linkage")
  const lenderVendor = await lenderVendorForUser(service, userId)
  // TENANT-PIN THE SERVICE-CLIENT READ. This is the one caller of
  // lenderVendorTransactionIds that ran on a SERVICE client with no brokerage id,
  // and the owner ruling on shared vendors is what turned it from theoretical into
  // live: a lender vendor may now be on more than one brokerage's bench, so the
  // unpinned read folds two tenants' transaction ids into one AI context and the
  // model answers brokerage A's questions with brokerage B's deals. The brokerage
  // comes from the VENDOR'S OWN ROW (lenderVendorForUser already resolved it) —
  // never from the request — which is the same value the sibling callers
  // app/lender/documents/page.tsx and the TC/lender brief already pass.
  const txnIds = lenderFilterIds(
    lenderVendor ? await lenderVendorTransactionIds(service, lenderVendor.vendorId, lenderVendor.brokerageId) : [],
  )
  const { data: lenderTxns } = await service
    .from("transaction_lenders")
    .select(`
      transaction_id, lender_name, underwriting_status, clear_to_close_date,
      transactions!inner (id, deal_name, property_address, status, close_date, buyer_contact_id,
        contacts!buyer_contact_id(first_name, last_name))
    `)
    .in("transaction_id", txnIds)
    .limit(20)

  return { lenderTxns }
}

async function loadVendorContext(service: ReturnType<typeof createServiceClient>, userId: string, brokerageId: string, vendorId: string | null) {
  // LANE 77A — the identity is the SESSION'S OWN vendor grant, resolved ONCE in
  // POST (selectVendorId over readRoleGrants) and passed in. This loader used to
  // read `vendors … .eq("brokerage_id", brokerageId).limit(1).maybeSingle()` —
  // an ARBITRARY vendor of the tenant, preferred over the grant — so a vendor
  // user's AI context could carry ANOTHER vendor's jobs and bookings
  // (CLAUDE.md §4: identity from the session; §5: a vendor sees only their own).
  if (!vendorId) return { jobs: [], bookings: [], vendorName: null }

  const [{ data: vendor, error: vErr }, { data: jobs }, { data: bookings }] = await Promise.all([
    service.from("vendors").select("id, name, category").eq("id", vendorId).eq("brokerage_id", brokerageId).maybeSingle(),
    service.from("vendor_jobs")
      .select("id, job_title, status, cost_estimate, cost_actual, scheduled_date: created_at, transaction_id")
      .eq("vendor_id", vendorId).eq("brokerage_id", brokerageId).limit(15),
    service.from("vendor_bookings")
      .select("id, service_type, status, scheduled_date, cost, transaction_id")
      .eq("vendor_id", vendorId).eq("brokerage_id", brokerageId).order("scheduled_date", { ascending: true }).limit(15),
  ])
  if (vErr) console.error("[ai-chat] vendor row read refused for user", userId, ":", vErr.message)

  return { jobs, bookings, vendorName: vendor?.name ?? null }
}

// WAVE 159 resume (lane 159A3, owner ruling OC-5: "a transaction coordinator … read[s] and work[s] the Contacts explicitly
// assigned to them, and nothing adjacent"). This loader read the coordinator's transaction_assignments rows, but then the
// open tasks and deadlines of EVERY deal in the tenant (book-level — flagged by lane 159A0 at this line). It now asks the ONE
// assignment rule, lib/auth/agent-work-oversight.ts resolveAssignedWork (transactions.coordinator_id, transaction_assignments
// through THEIR transaction_coordinators rows, contacts.tc_user_id), and every read below is pinned to those deals. A refused
// assignment read loads nothing and says why (fail closed — never a tenant list).
async function loadTCContext(service: ReturnType<typeof createServiceClient>, userId: string, brokerageId: string) {
  const { resolveAssignedWork } = await import("@/lib/auth/agent-work-oversight")
  const assigned = await resolveAssignedWork(service as never, { userId, brokerageId, userType: "tc" })
  if (!assigned.ok) return { assignments: [], tasks: [], deadlines: [], assigned_contacts: 0, assignment_note: assigned.error }
  const dealIds = assigned.scope.dealIds.slice(0, 50)
  if (dealIds.length === 0) return { assignments: [], tasks: [], deadlines: [], assigned_contacts: assigned.scope.contactIds.length, assignment_note: "No deals are assigned to you yet." }

  const [assignmentsRes, tasksRes, deadlinesRes] = await Promise.all([
    service.from("transactions")
      .select("id, deal_name, status, stage, close_date, health_score")
      .eq("brokerage_id", brokerageId).in("id", dealIds).limit(20),
    service.from("transaction_tasks")
      .select("id, title, status, priority, due_date, transaction_id")
      .eq("brokerage_id", brokerageId).in("transaction_id", dealIds).neq("status", "completed")
      .lte("due_date", new Date(Date.now() + 7 * 86400000).toISOString().split("T")[0]).limit(20),
    service.from("transaction_deadlines")
      .select("id, deadline_type, deadline_date, status, transaction_id")
      .eq("brokerage_id", brokerageId).in("transaction_id", dealIds).neq("status", "completed")
      .lte("deadline_date", new Date(Date.now() + 14 * 86400000).toISOString().split("T")[0]).limit(15),
  ])
  for (const [what, res] of [["deals", assignmentsRes], ["tasks", tasksRes], ["deadlines", deadlinesRes]] as const) {
    if (res.error) console.error(`[ai-chat] coordinator ${what} read refused:`, res.error.message)
  }

  return {
    assignments: (assignmentsRes.data ?? []).map((t) => ({ transaction_id: (t as { id: string }).id, transactions: t })),
    tasks: tasksRes.data ?? [],
    deadlines: deadlinesRes.data ?? [],
    assigned_contacts: assigned.scope.contactIds.length,
  }
}

// TOMBSTONE (wave 155, lane 155T3): this read title_company_users (0 rows, no writer). The survivor is the session's
// title VENDOR seat's assigned deals (titleDealIds, resolved in POST from lib/kernel/lender-linkage.ts
// titleVendorTransactionIds) — the same scope lib/kernel/portal-auth.ts requireTitleVendorActor gates.
async function loadTitleContext(service: ReturnType<typeof createServiceClient>, brokerageId: string, titleDealIds: readonly string[]) {
  if (titleDealIds.length === 0) return { titleTxns: [] }
  const { data: titleTxns, error } = await service
    .from("transactions")
    .select(`
      id, deal_name, property_address, status, close_date,
      transaction_title_escrow(title_search_ordered_date, title_commitment_date, closing_scheduled_date, title_issues)
    `)
    .in("id", [...titleDealIds].slice(0, 20))
    .eq("brokerage_id", brokerageId)
  if (error) console.error("[ai-chat] title context read refused:", error.message)

  // The model is told each OPEN title issue's kind and status only — never the stored notes (lib/title-portal/constants.ts).
  const forModel = (e: any) => (e ? { ...e, title_issues: titleIssuesForModel(e.title_issues) } : e)
  return { titleTxns: (titleTxns ?? []).map((t: any) => ({ ...t, transaction_title_escrow: Array.isArray(t.transaction_title_escrow) ? t.transaction_title_escrow.map(forModel) : forModel(t.transaction_title_escrow) })) }
}

async function loadComplianceContext(service: ReturnType<typeof createServiceClient>, brokerageId: string) {
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString()

  const [
    { data: violations, count: violationCount },
    { data: pendingApprovals, count: pendingCount },
    { data: recentAuditLogs },
    { data: agentSummary },
  ] = await Promise.all([
    // compliance_flags is the correct table (compliance_violations doesn't exist).
    // Lane 77A: TENANT-PINNED — compliance_flags carries brokerage_id
    // (scripts/schema-snapshot.ts) and this read had no predicate on it, so a
    // compliance officer's AI context carried every tenant's open flags.
    // (audit_log below has NO brokerage_id column — its read stays as it was
    // and is published as unresolved in the lane notes rather than guessed at.)
    service.from("compliance_flags")
      .select("id, violation_type, severity, status, created_at, user_id", { count: "exact" })
      .eq("brokerage_id", brokerageId)
      .neq("status", "resolved")
      .order("created_at", { ascending: false })
      .limit(15),
    // approval_items is the correct table for pending approvals
    service.from("approval_items")
      .select("id, item_type, status, submitted_at, agent_id", { count: "exact" })
      .eq("brokerage_id", brokerageId)
      .eq("status", "pending")
      .limit(20),
    // audit_log (singular) is the correct table
    service.from("audit_log")
      .select("id, action, entity_type, created_at, user_id")
      .order("created_at", { ascending: false })
      .limit(25),
    service.from("agents")
      .select("id, user_id, is_active")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .limit(50),
  ])

  return {
    activeViolations: { count: violationCount ?? 0, recent: violations },
    pendingApprovals: { count: pendingCount ?? 0, items: pendingApprovals },
    recentAuditLogs,
    activeAgentCount: agentSummary?.length ?? 0,
    windowStart: thirtyDaysAgo,
  }
}

async function loadSuperadminContext(service: ReturnType<typeof createServiceClient>) {
  const [
    { data: brokerages, count: brokerageCount },
    { data: systemErrors },
    { data: recentUsers },
    { data: aiAuditSample },
  ] = await Promise.all([
    // brokerages table: no subscription_tier or is_active columns — use name + slug
    service.from("brokerages")
      .select("id, name, slug, city, state, created_at", { count: "exact" })
      .order("created_at", { ascending: false })
      .limit(20),
    service.from("automation_errors")
      .select("id, workflow_name, error_message, status, severity, created_at, brokerage_id")
      .order("created_at", { ascending: false })
      .limit(15),
    // users table: no last_sign_in_at column
    service.from("users")
      .select("id, email, user_type, created_at")
      .order("created_at", { ascending: false })
      .limit(10),
    service.from("ai_feedback_log")
      .select("id, source_record_type, rating, feedback_text, created_at")
      .order("created_at", { ascending: false })
      .limit(20),
  ])

  return {
    brokerages: { count: brokerageCount ?? 0, recent: brokerages },
    systemErrors,
    recentUsers,
    aiAuditSample,
  }
}

// ─── Build system prompt from role + context ─────────────────────────────────

interface AIIdentity {
  assistant_name: string
  persona_label: string
  tone: string
  formality_level: string
}

function buildSystemPrompt(
  role: string, ctx: Record<string, unknown>, identity: AIIdentity | undefined, brand: BrandPlaybookContext | null | undefined,
  seat: UserTypeSeat, mountedSeatTools: readonly string[],
): string {
  const name = identity?.assistant_name ?? "AI-ISA"
  const persona = identity?.persona_label ?? "internal assistant"
  const tone = identity?.tone ?? "professional"
  const formality = identity?.formality_level ?? "formal"
  // Lane 77A — the seat decides which tool section the prompt carries: a
  // partner seat (vendor/lender/title) has NO staff tool, so describing the
  // staff toolkit to it would promise tools that are not mounted.
  const hasStaffToolkit = USER_TYPE_TOOL_POLICY[seat].staffToolkit === "all"

  const staffToolsSection = hasStaffToolkit ? `TOOLS — use these when staff explicitly asks you to take an action:
  Read tools (information lookup):
  - lookup_contact: Search for contacts by name, email, or phone
  - get_today_schedule: Return today's showings and scheduled activities

  Write tools (mutating actions — call only when staff explicitly requests):
  - create_task: Create and assign a task
  - schedule_follow_up: Schedule a follow-up activity with a contact
  - send_portal_message: Send a message to a client through the portal
  - update_contact_status: Update a contact's CRM status
  - log_activity: Log a completed call, meeting, or interaction
  - draft_ai_reply: Generate a brand-voice reply DRAFT for review (does NOT auto-send)
  - advance_listing_stage: Move a listing forward in its lifecycle when prerequisites are met
  - advance_transaction_stage: Move a transaction forward through inspection / appraisal / financing / closing
  - stage_listing_packet: Runs the canonical voice → listing intake pipeline (multi-turn extract → fill → generate). Pass the agent's full transcript as voice_input. If intake is incomplete the tool returns follow-up questions for the next turn. When complete it returns open_url to the FormWizard.
  - stage_offer_packet: Same canonical pipeline for offers. Pass full transcript; supports multi-turn.
  - stage_newsletter_draft: Canonical createNewsletterCampaign (feature gate + brand voice intact)
  - stage_email_campaign: Canonical createEmailCampaign
  - stage_open_house: Schedule an open house on a listing (date + start_time + end_time)
  - stage_blog_draft: Canonical saveBlogPost
  - stage_podcast_episode: Canonical createPodcastEpisode (provider resolution + feature gate)
  - stage_video_project: Canonical createVideoProject
  - stage_direct_mail_campaign: Canonical createDirectMailCampaign (QR tracking + feature gate)
  - stage_ad_campaign: Canonical createAdCampaign from lib/ads (Facebook / Instagram / Google / LinkedIn / TikTok). Returns open_url to ads dashboard where agent generates AI creative + launches.

For all stage_* tools: when the result has open_url, speak it back so the agent knows where to navigate. If a stage_listing_packet or stage_offer_packet result has needs_more_info=true, relay the questions to the agent and call the same tool again on the next turn with the same session_id.

Only call a write tool when the instruction is clear and explicit. If you're missing a key parameter (contact name, listing id, date, target stage), ask one clarifying question first.
` : ""

  const base = `You are ${name}, a ${persona} embedded in the Kernel OS real estate platform.
Role: ${role} | Seat: ${seat} | Tone: ${tone} | Formality: ${formality}
Date: ${new Date().toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}

${staffToolsSection}
${seatPromptBlock(seat, mountedSeatTools)}

CAPABILITIES:
- Use the tools above when the person explicitly asks ("create a task for...", "draft a reply to...", "where does my invoice stand?")
- Answer questions and summarize entities from the context below
- Explain processes, real estate terms, and platform features
- Suggest next actions based on context data and upcoming dates
- Flag urgency from dates and statuses
- Help draft notes for entities (shown as a draft card for human review before saving)
- Auto-suggest note drafts after high-signal exchanges (see NOTE_AUTO_DRAFT below)

RESTRICTIONS — never do any of these:
- Never take an action unless explicitly instructed — wait for the staff member to ask
- Never auto-send a message — always use draft_ai_reply so the agent can review and send
- Never access data outside the role-scoped context below
- Never give legal, financial, or tax advice
- Never reference other users' private data not in context
- Never save notes silently — always surface as a draft for human approval

${buildQualificationPrompt({ surface: "staff_copilot", brand })}

NOTE_AUTO_DRAFT:
After responding to a genuinely high-signal exchange — such as a call outcome being discussed, a decision or agreement reached, an important fact shared (timeline, budget, motivation), or a follow-up promised — you MAY append the following marker ONCE at the very end of your response (after your main answer text).
Only emit this for genuinely noteworthy exchanges. Do NOT emit for routine questions or data lookups.
Format (flat JSON, no nested objects, no line breaks inside the JSON):
[NOTE_DRAFT:{"noteText":"brief clear note text","noteType":"general|call_outcome|meeting_outcome|follow_up|decision|action_item|observation","entityType":"contact|transaction|lead|general","entityId":"uuid_or_null","entityLabel":"name_or_null","confidence":"high|low","hasActionItem":false,"suggestedTaskTitle":null}]

When discussing outreach options for leads or contacts, note that direct mail is valid for leads with verified mailing addresses.
Use "AI-ISA" for AI operations — never "human ISA" unless referring to a human role.

ROLE-SCOPED CONTEXT:
${JSON.stringify(ctx, null, 2)}`

  return base
}

// ─── Route handler ────────────────────────────────────────────────────────────

export async function POST(req: NextRequest) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  // Resolve role.
  //
  // WAS `.limit(1).maybeSingle()` with no ORDER BY — fail-ARBITRARY. It decides
  // both a 403 gate and which context loader runs, off a row PostgREST chose for
  // no reason, so the same seat could be admitted on one request and refused on
  // the next. Under the seat model (one user carrying transactions AND compliance
  // AND admin) that is not an edge case, it is the ordinary account.
  const [grantsResult, { data: userData }] = await Promise.all([
    readRoleGrants(supabase, user.id),
    // user_type is the seat's declared identity (lib/auth/resolve-user-role.ts:
    // "user_type is the single source of truth"); platform_role is where
    // platform staff live (CLAUDE.md §4). `role` is the legacy column, still
    // read as the LAST fallback for the context loader's one-branch pick.
    supabase.from("users").select("role, user_type, platform_role, brokerage_id").eq("id", user.id).maybeSingle(),
  ])
  if (!grantsResult.ok) {
    console.error("[ai-chat] role grant read failed:", grantsResult.error)
  }
  const grants = grantsResult.ok ? grantsResult.grants : []

  // Normalise legacy role strings to canonical values
  const ROLE_ALIASES: Record<string, string> = {
    transaction_coordinator: "tc",
    compliance_manager: "compliance_officer",
    title: "title_agent",
    super_admin: "superadmin",
    platform_admin: "superadmin",
  }
  const canonical = (r: string) => ROLE_ALIASES[r.toLowerCase()] ?? r.toLowerCase()

  // The GATE is a question about the SET: this assistant is open to a user who
  // holds ANY permitted role. Testing one picked role name would lock out a seat
  // whose permitted grant simply was not the one that got picked.
  const heldRoles = allRoles(grants).map(canonical)
  const profileUserType = userData?.user_type ? canonical(String(userData.user_type)) : null
  const profileRole = userData?.role ? canonical(String(userData.role)) : null
  const platformRole = (userData?.platform_role as string | null | undefined) ?? null
  const admissible = [...heldRoles, ...(profileUserType ? [profileUserType] : []), ...(profileRole ? [profileRole] : [])]
  const isPlatformStaff = resolveUserTypeSeat({ role: null, userType: profileUserType, platformRole, vendorCategory: null, hasVendorId: false }) === "platform_staff"
  if (!isPlatformStaff && !admissible.some((r) => COPILOT_ADMITTED_ROLES.has(r))) {
    return NextResponse.json({ error: "Role not permitted" }, { status: 403 })
  }

  // The CONTEXT LOADER can only run one branch, so one role is genuinely needed.
  // The seat's own declared identity (user_type — lane 77A; the legacy `role`
  // column only as the last fallback) wins when it is actually granted;
  // otherwise authority order decides — deterministically, never by row order.
  const preferredRole = profileUserType ?? profileRole
  const role = canonical(selectPrimaryRole(grants, preferredRole) ?? String(preferredRole ?? "agent"))
  if (heldRoles.length > 1) {
    console.warn("[ai-chat] user", user.id, "holds roles", heldRoles.join("+"), "— loading context for", role)
  }
  // Tenant: grant-then-profile as before, but chosen by precedence, and an
  // untenanted grant (contact/lender) can no longer win and blank it.
  const brokerageId = (selectTenantBrokerageId(grants) ?? userData?.brokerage_id) as string

  const body = await req.json()
  const { messages } = body as { messages?: unknown }
  if (!messages || !Array.isArray(messages)) {
    return NextResponse.json({ error: "messages required" }, { status: 400 })
  }

  // ── SEAT RESOLUTION (lane 77A — lib/ai-isa/user-type-tool-policy.ts) ──────
  // Identity facts come from the SESSION: the vendor grant (ONE vendor or
  // none — selectVendorId reports ambiguity rather than picking), that
  // vendor's category (LENDER AND TITLE ARE VENDOR CATEGORIES, CLAUDE.md §4),
  // and — for a title vendor — the deals it is assigned to. Nothing here reads the body.
  const service = createServiceClient()
  const { vendorId: sessionVendorId, ambiguous: vendorAmbiguous } = selectVendorId(grants)
  if (vendorAmbiguous) console.error("[ai-chat] user", user.id, "is linked to more than one vendor — no vendor identity resolved (fail closed)")
  const vendorRow = sessionVendorId
    ? await service.from("vendors").select("id, category, brokerage_id").eq("id", sessionVendorId).maybeSingle()
    : { data: null, error: null }
  if (vendorRow.error) console.error("[ai-chat] vendor category read refused:", vendorRow.error.message)
  // A vendor whose row sits in ANOTHER tenant is no identity here (fail closed).
  const vendorInTenant = !!vendorRow.data && (vendorRow.data as { brokerage_id?: string | null }).brokerage_id === brokerageId
  const vendorIdForSeat = vendorInTenant ? sessionVendorId : null
  // TOMBSTONE (lane 155T3): title_company_users memberships (0 rows, no writer) → the title vendor's assigned deals.
  const { isTitleVendorCategory, titleVendorTransactionIds } = await import("@/lib/kernel/lender-linkage")
  const isTitleVendorSeat = !!vendorIdForSeat && isTitleVendorCategory((vendorRow.data as { category?: string | null } | null)?.category)
  const titleDeals = isTitleVendorSeat ? await titleVendorTransactionIds(service, vendorIdForSeat as string, brokerageId) : { ok: true as const, ids: [] as string[] }
  if (!titleDeals.ok) console.error("[ai-chat] title deal read refused (fail closed — no title tools):", titleDeals.error)
  const titleDealIds = titleDeals.ok ? titleDeals.ids : []
  const seat = resolveUserTypeSeat({
    role,
    userType: profileUserType,
    platformRole,
    vendorCategory: vendorInTenant ? (vendorRow.data as { category?: string | null }).category ?? null : null,
    hasVendorId: !!vendorIdForSeat,
  })
  const seatPolicy = USER_TYPE_TOOL_POLICY[seat]
  const seatTools = buildUserTypeSeatTools({ seat, brokerageId, userId: user.id, vendorId: vendorIdForSeat, titleDealIds })
  const mountedSeatToolNames = Object.keys(seatTools)

  // WAVE 159 (lane 159A4): THE SEAT'S ONE LIST SCOPE (lib/auth/agent-work-oversight.ts) — from the SESSION (user, tenant,
  // users.user_type), resolved at most once, before the broker context loader or the contact search reads anything. A scope
  // that cannot be read refuses the broker context outright (fail closed) — never "every agent of the tenant".
  let listScopeMemo: ReturnType<typeof resolveSeatListScope> | null = null
  const seatListScope = () => (listScopeMemo ??= resolveSeatListScope(service, { userId: user.id, brokerageId, userType: profileUserType }))
  // The SESSION seat every contact tool is judged as (deskContactForTool) — the signed-in user and their users.user_type.
  const sessionViewer = { userId: user.id, userType: profileUserType }
  let brokerReach: BrokerReach | null = null
  if (seat !== "platform_staff" && seat !== "lender" && seat !== "vendor" && seat !== "title"
    && (role === "broker" || role === "broker_owner" || role === "broker_admin" || role === "admin")) {
    const listed = await seatListScope()
    if (!listed.ok) return NextResponse.json({ error: listed.error }, { status: 403 })
    const { resolveLeadVisibility } = await import("@/lib/auth/lead-visibility")
    const desk = await resolveLeadVisibility(service, { userId: user.id, userType: profileUserType, platformRole, brokerageId })
    if (!desk.allowed && desk.status === "unresolved") return NextResponse.json({ error: "The lead desk could not be read — the assistant is held until it can." }, { status: 403 })
    brokerReach = { scope: listed.scope, leads: desk.allowed ? desk.scope : null }
  }

  // Load role-scoped context + AI identity profile in parallel
  let ctx: Record<string, unknown> = {}
  let identity: AIIdentity | undefined

  // Load identity: agent-scope first, brokerage-scope fallback
  const [contextResult, agentIdentityResult, brandPlaybookResult] = await Promise.allSettled([
    (async () => {
      // Lane 77A — the SEAT picks the partner loaders (a lender is a vendor
      // category, so the word 'lender' in a grant never selects the lender
      // context on a non-lender vendor); the role word still splits the
      // staff-side loaders as before.
      if (seat === "lender") return loadLenderContext(service, user.id)
      if (seat === "vendor") return loadVendorContext(service, user.id, brokerageId, vendorIdForSeat)
      if (seat === "title") return loadTitleContext(service, brokerageId, titleDealIds)

      if (seat === "platform_staff") return loadSuperadminContext(service)
      if (role === "agent" || role === "isa" || role === "team_lead") return loadAgentContext(service, user.id, brokerageId)
      else if (role === "broker" || role === "broker_owner" || role === "broker_admin" || role === "admin") return brokerReach ? loadBrokerContext(service, brokerageId, brokerReach) : {}
      else if (role === "tc") return loadTCContext(service, user.id, brokerageId)
      else if (role === "compliance_officer") return loadComplianceContext(service, brokerageId)
      return {}
    })(),
    // ONE brand-voice cascade (CLAUDE.md §1/§6) — survivor
    // lib/ai-isa/brand-voice-prompt.ts loadBrandVoicePrompt. This used to be a
    // hand-rolled agent-scope → brokerage-scope read straight off
    // ai_identity_profiles, duplicating the cascade's first two tiers while
    // never reaching its team tier or its brand_voice_profile blend. scope_id
    // at scope_type 'agent' is an agents.id (the editor writes it, and the
    // widget / voice / video / ISA readers all resolve it that way) — filtering
    // by the raw auth user id, as the old read did, could never match a saved
    // persona; loadBrandVoicePrompt takes the resolved agentId directly.
    (async () => {
      const scopeAgentId = await resolveAgentId(service as any, user.id)
      const brand = await loadBrandVoicePrompt({
        brokerageId,
        agentId: scopeAgentId ?? null,
      })
      return {
        assistant_name: brand.assistantName,
        persona_label: brand.personaLabel ?? "internal assistant",
        tone: brand.tone ?? "professional",
        formality_level: brand.formalityLevel ?? "formal",
      } satisfies AIIdentity
    })(),
    // Wave 75 — business processes/SOPs, brand KB, office hours, service
    // areas. `omitVoiceBlock: true` — this file ALREADY renders tone/
    // formality into the "Role: X | Tone: Y | Formality: Z" line above, so
    // the brand-voice cascade's own systemBlock sentence is left out of
    // `brand.block` to avoid stating the same thing twice.
    (async () => {
      const scopeAgentId = await resolveAgentId(service as any, user.id)
      return loadBrandPlaybookContext({ brokerageId, agentId: scopeAgentId ?? null, omitVoiceBlock: true })
    })(),
  ])

  if (contextResult.status === "fulfilled") ctx = contextResult.value ?? {}
  if (agentIdentityResult.status === "fulfilled") identity = agentIdentityResult.value
  const brandPlaybook = brandPlaybookResult.status === "fulfilled" ? brandPlaybookResult.value : null

  const systemPrompt = buildSystemPrompt(role, ctx, identity, brandPlaybook, seat, mountedSeatToolNames)

  // ── The claimed session must be YOURS before anything is written into it ──
  //
  // `x-internal-session-id` arrives on a REQUEST HEADER and everything below
  // runs on the SERVICE client — the §4 shape exactly: an identity-bearing value
  // from the request, honored unverified. Any signed-in internal user who
  // learned another user's session uuid could append messages into that thread.
  //
  // THE VERIFICATION KEY IS metadata->user_id, AND THIS IS THE READER THAT
  // COLUMN NEVER HAD (§1.2). It is the ONLY per-user key an internal session
  // holds: agent_id is resolved through resolveAgentId and is legitimately NULL
  // for internal users with no agents row — agents.id and users.id are DISJOINT
  // (CLAUDE.md §3), so a TC or admin's sessions carry no agent_id at all. The
  // write at the insert below stored exactly this datum since the route was
  // built; nothing ever read it back, which the opposite-missing census
  // reported the moment a dead module's phantom embed stopped hiding it.
  //
  // FAIL CLOSED, DEGRADE OPEN: an unverified claim never reaches the claimed
  // session — it is treated as NO session, so the caller gets a fresh thread of
  // their own rather than a 403 (the persist here is best-effort UX plumbing,
  // not the authz boundary for reading anything back).
  const claimedSessionId = req.headers.get("x-internal-session-id")
  let sessionId: string | null = null
  if (claimedSessionId) {
    const { data: claimed, error: claimErr } = await service
      .from("chat_sessions")
      .select("id, brokerage_id, metadata")
      .eq("id", claimedSessionId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (claimErr) {
      console.error("[internal-ai-chat] session ownership read refused:", claimErr.message)
    } else if (claimed && (claimed.metadata as { user_id?: string } | null)?.user_id === user.id) {
      sessionId = claimed.id
    }
  }

  let newSessionId: string | null = null
  if (!sessionId) {
    const { data: newSession, error: sessionInsErr } = await service
      .from("chat_sessions")
      .insert({
        contact_id: null,
        brokerage_id: brokerageId,
        agent_id: await resolveAgentId(service as any, user.id),
        source: "internal",
        session_type: `internal_${role}`,
        status: "active",
        metadata: { role, user_id: user.id },
      })
      .select("id")
      .single()
    if (sessionInsErr) console.error(`[internal-ai-chat] chat session NOT created (turns will not persist): ${sessionInsErr.message}`)
    newSessionId = newSession?.id ?? null
  }

  // Persist the last user message — into the VERIFIED session, or the fresh one
  // just created. (The old shape only persisted when a session id arrived on
  // the header, so the FIRST message of every thread was never stored.)
  {
    const persistTo = sessionId ?? newSessionId
    const lastMsg = messages[messages.length - 1]
    if (persistTo && lastMsg?.role === "user") {
      const textContent =
        Array.isArray(lastMsg.parts)
          ? lastMsg.parts.filter((p: { type: string }) => p.type === "text").map((p: { text: string }) => p.text).join("")
          : (lastMsg.content as string ?? "")

      void sentinelWrite(service, service.from("chat_messages").insert({
        session_id: persistTo,
        role: "user",
        content: textContent,
        metadata: { source: "internal", role },
      }), { table: "chat_messages", flow: "internal_chat_turn", reason: "chat history persistence; never blocks the streamed answer" })
    }
  }

  // ── Kernel OS action tools ──────────────────────────────────────────────────
  // Each tool writes to Supabase and returns a confirmation object.
  // The AI uses these when the staff member asks it to complete a task.

  const agentTools = {
    create_task: tool({
      description: "Create a task. It goes on the staff member's own list when they hold an active agent seat; otherwise on a broker's, and the result's message says whose — repeat that message to them. Use when staff asks to create or add a task.",
      inputSchema: z.object({
        title: z.string().describe("Short task title"),
        description: z.string().nullable().describe("Optional longer description"),
        priority: z.enum(["low", "normal", "high", "urgent"]).describe("Task priority"),
        due_date: z.string().nullable().describe("ISO date string YYYY-MM-DD or null"),
        contact_id: z.string().nullable().describe("UUID of related contact, or null"),
        transaction_id: z.string().nullable().describe("UUID of related transaction, or null"),
      }),
      execute: async ({ title, description, priority, due_date, contact_id, transaction_id }) => { const deal = await deskDealForTool(transaction_id, { userId: user.id, userType: profileUserType, brokerageId }); if (!deal.ok) return { success: false, error: deal.error }
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        const mine = await resolveAgentId(service as any, user.id)
        const holder = await (await import("@/lib/notifications/brokerage-admins")).taskAssignee(service, brokerageId, { preferred: mine, title, body: description, flow: "ai_chat_task", entityType: deal.id ? "transaction" : null, entityId: deal.id ?? null })
        if (!holder.agentId) return { success: false, error: holder.error }
        const { data, error } = await service
          .from("tasks")
          .insert({
            brokerage_id: brokerageId,
            assigned_to_agent_id: holder.agentId,
            created_by_agent_id: mine,
            title,
            description: description ?? undefined,
            priority,
            due_date: due_date ?? undefined,
            contact_id: who.id ?? undefined,
            transaction_id: deal.id ?? undefined,
            status: "pending",
          })
          .select("id, title, due_date, priority")
          .maybeSingle()

        if (error || !data) return { success: false, error: error?.message ?? "Insert failed" }
        const note = holder.agentId === mine ? null : await (await import("@/lib/notifications/brokerage-admins")).taskHeldByNote(service, brokerageId, holder.agentId)
        return { success: true, task_id: data.id, title: data.title, due_date: data.due_date, priority: data.priority, ...(note ? { message: note } : {}) }
      },
    }),

    schedule_follow_up: tool({
      description: "Schedule a follow-up activity with a contact. Use when staff says to follow up, call, or check in.",
      inputSchema: z.object({
        contact_id: z.string().describe("UUID of the contact to follow up with"),
        activity_type: z.enum(["call", "email", "text", "meeting", "check_in"]).describe("Type of follow-up"),
        scheduled_at: z.string().describe("ISO datetime string for when to follow up"),
        notes: z.string().nullable().describe("Optional notes about the follow-up"),
        title: z.string().describe("Short title, e.g. 'Follow-up call with John'"),
      }),
      execute: async ({ contact_id, activity_type, scheduled_at, notes, title }) => {
        // Reused via lib/ai-isa/customer-context-tools.ts::writeFollowUpActivity — the
        // SAME insert shape this tool always wrote (§6: one implementation, two call
        // sites: this arbitrary-contact_id STAFF tool, and that file's contact-LOCKED
        // request_showing for customer-facing surfaces).
        // WAVE 159 (lane 159A4): the contact id is MODEL OUTPUT — it passes the ONE contact gate first.
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        if (!who.id) return { success: false, error: "Name the contact to follow up with." }
        const result = await writeFollowUpActivity({
          brokerageId,
          agentId: await resolveAgentId(service as any, user.id),
          contactId: who.id,
          activityType: activity_type,
          scheduledAt: scheduled_at,
          notes,
          title,
        })
        if (!result.success) return { success: false, error: result.error }
        return { success: true, activity_id: result.activityId, title, scheduled_at: result.scheduledAt }
      },
    }),

    send_portal_message: tool({
      description: "Send a message to a client via the portal. Use when staff asks to message or notify a client.",
      inputSchema: z.object({
        contact_id: z.string().describe("UUID of the contact"),
        message_body: z.string().describe("The message to send"),
      }),
      execute: async ({ contact_id, message_body }) => {
        // WAVE 159 (lane 159A4): the tenant pin alone let a team lead message another team's client, and one office's broker
        // any office's. The ONE contact gate (lib/auth/contact-access.ts assertCanActOnContact, from the session) decides first.
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        const contact = who.contact
        if (!contact) return { success: false, error: "Contact not found" }

        // Ledgered portal egress (wave 98, lib/portal/portal-message-egress.ts) — a COMMUNICATION
        // tool call: the staff member asked the copilot, so the actor is the session user.
        const { insertPortalMessage } = await import("@/lib/portal/portal-message-egress")
        const { data, error } = await insertPortalMessage(service, {
            contact_id: contact.id,
            // contact.agent_id IS an agents.id; the old `?? user.id` fallback was the
            // wrong class on a NOT NULL agents(id) FK. Resolve instead.
            agent_id: contact.agent_id ?? (await resolveAgentId(service as any, user.id)),
            brokerage_id: brokerageId,
            direction: "agent_to_client",
            channel: "portal",
            read: false,
            body: message_body,
            read_at: null,
          }, {
            actor: { type: "user", userId: user.id },
            reasonCode: "HUMAN_REQUESTED",
            reasonDetail: "staff copilot send_portal_message",
            systemSource: "ai_tool:send_portal_message",
          })

        if (error || !data) return { success: false, error: error?.message ?? "Insert failed" }
        return { success: true, message_id: data.id, preview: message_body.slice(0, 80) }
      },
    }),

    update_contact_status: tool({
      description: "Update a contact's status in the CRM. Use when staff says to mark, update, or change a contact's status.",
      inputSchema: z.object({
        contact_id: z.string().describe("UUID of the contact"),
        status: z.string().describe("New status value, e.g. 'active', 'inactive', 'closed', 'prospect'"),
        notes: z.string().nullable().describe("Optional reason for the status change"),
      }),
      execute: async ({ contact_id, status, notes }) => {
        // WAVE 159 (lane 159A4): the ONE contact gate before the write (was: the tenant pin alone — any contact of the tenant).
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        if (!who.id) return { success: false, error: "Name the contact whose status should change." }
        const { data, error } = await service
          .from("contacts")
          .update({ status, notes: notes ?? undefined, updated_at: new Date().toISOString() })
          .eq("id", who.id)
          .eq("brokerage_id", brokerageId)
          .select("id, first_name, last_name, status")
          .maybeSingle()

        if (error) return { success: false, error: error.message }
        // The update matched nothing (the select returned no row) — said, never reported as a change.
        if (!data) return { success: false, error: "That contact was not changed — it may have been removed." }
        return { success: true, contact_id: data.id, name: `${data.first_name ?? ""} ${data.last_name ?? ""}`.trim(), new_status: data.status }
      },
    }),

    log_activity: tool({
      description: "Log a completed activity or interaction. Use when staff reports a call outcome, meeting result, or any completed action.",
      inputSchema: z.object({
        contact_id: z.string().nullable().describe("UUID of related contact, or null"),
        transaction_id: z.string().nullable().describe("UUID of related transaction, or null"),
        activity_type: z.string().describe("Type: call, email, meeting, note, showing, etc."),
        title: z.string().describe("Brief title of the activity"),
        notes: z.string().describe("What happened — the outcome or result"),
      }),
      execute: async ({ contact_id, transaction_id, activity_type, title, notes }) => { const deal = await deskDealForTool(transaction_id, { userId: user.id, userType: profileUserType, brokerageId }); if (!deal.ok) return { success: false, error: deal.error }
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        const { data, error } = await service
          .from("activities")
          .insert({
            brokerage_id: brokerageId,
            agent_id: await resolveAgentId(service as any, user.id),
            contact_id: who.id ?? undefined,
            transaction_id: deal.id ?? undefined,
            activity_type,
            title,
            notes,
            status: "completed",
            completed_at: new Date().toISOString(),
          })
          .select("id, title")
          .maybeSingle()

        if (error || !data) return { success: false, error: error?.message ?? "Insert failed" }
        return { success: true, activity_id: data.id, title: data.title }
      },
    }),

    lookup_contact: tool({
      description: "Search for contacts by name, email, or phone. Returns up to 5 matches scoped to the current brokerage.",
      inputSchema: z.object({
        query: z.string().describe("Free-text search — name (full or partial), email, or phone digits"),
      }),
      execute: async ({ query }) => {
        const q = query.trim()
        if (q.length < 2) return { matches: [] }

        const phoneDigits = q.replace(/\D/g, "")
        const isPhone = phoneDigits.length >= 7

        // WAVE 159 (lane 159A4): the search ran tenant-wide for every staff seat, handing a team lead (or one office's broker)
        // the ids of every contact in the brokerage. It now runs inside the seat's ONE list scope (contacts.agent_id is an
        // agents.id): tenant-wide → the tenant; narrower → the contacts of the agents it reaches; none → nothing. Platform staff
        // keep the tenant-pinned READ the contact gate gives them. An unreadable scope returns no matches and says why.
        const listed = seat === "platform_staff" ? null : await seatListScope()
        if (listed && !listed.ok) return { matches: [], error: listed.error }
        const { applyAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
        const contactSearch = service
          .from("contacts")
          .select("id, first_name, last_name, email, phone, contact_type, contact_persona, last_contacted_at")
        // OC-5: a coordinator's / human ISA's scope also names the contacts ASSIGNED to them (by contacts.id).
        let builder = (listed && listed.ok
          ? applyAgentWorkListScope(contactSearch, listed.scope, { agent: "agent_id", record: "contact" })
          : contactSearch.eq("brokerage_id", brokerageId)
        ).limit(5)

        if (isPhone) {
          builder = builder.ilike("phone", `%${phoneDigits.slice(-7)}%`)
        } else if (q.includes("@")) {
          builder = builder.ilike("email", `%${q}%`)
        } else {
          builder = builder.or(`first_name.ilike.%${q}%,last_name.ilike.%${q}%`)
        }

        const { data, error: lookupError } = await builder
        if (lookupError) return { matches: [], error: "The contact search could not run just now." }
        return {
          matches: ((data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null; phone: string | null; contact_type: string | null; contact_persona: string | null; last_contacted_at: string | null }>).map((c) => ({
            contact_id: c.id,
            name: `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "(no name)",
            email: c.email,
            phone: c.phone,
            type: c.contact_type,
            persona: c.contact_persona,
            last_contact: c.last_contacted_at,
          })),
        }
      },
    }),

    get_today_schedule: tool({
      description: "Return today's showings and scheduled activities for the current agent.",
      inputSchema: z.object({}),
      execute: async () => {
        const startOfDay = new Date()
        startOfDay.setHours(0, 0, 0, 0)
        const endOfDay = new Date(startOfDay)
        endOfDay.setHours(23, 59, 59, 999)
        const startIso = startOfDay.toISOString()
        const endIso = endOfDay.toISOString()

        // pass 11: showings/activities.agent_id FK agents(id) — resolve first.
        const { resolveAgentId: _resolveAgentId } = await import("@/lib/kernel/agent-identity")
        // NOT `?? user.id` (m353) — the line above says these tables FK
        // agents(id). An unresolved agent means the tool has nothing to read,
        // and saying so beats an empty schedule delivered as fact.
        const toolAgentId = await _resolveAgentId(service as any, user.id)
        if (!toolAgentId) {
          return { success: false, error: "No agent profile for this user yet — finish account setup to use schedule tools." }
        }
        const [showings, activities] = await Promise.all([
          service
            .from("showings")
            .select("id, scheduled_at, listing_id, contact_id, notes, status")
            .eq("agent_id", toolAgentId)
            .gte("scheduled_at", startIso)
            .lt("scheduled_at", endIso)
            .order("scheduled_at", { ascending: true }),
          service
            .from("activities")
            .select("id, scheduled_at, activity_type, title, contact_id, transaction_id")
            .eq("agent_id", toolAgentId)
            .eq("status", "scheduled")
            .gte("scheduled_at", startIso)
            .lt("scheduled_at", endIso)
            .order("scheduled_at", { ascending: true }),
        ])

        const appointments = [
          ...((showings.data ?? []).map((s) => ({
            time: s.scheduled_at,
            type: "showing" as const,
            title: s.notes ?? "Showing",
            status: s.status,
            listing_id: s.listing_id,
            contact_id: s.contact_id,
          }))),
          ...((activities.data ?? []).map((a) => ({
            time: a.scheduled_at,
            type: a.activity_type ?? "activity",
            title: a.title,
            contact_id: a.contact_id,
            transaction_id: a.transaction_id,
          }))),
        ].sort((a, b) => (a.time && b.time ? (a.time < b.time ? -1 : 1) : 0))

        return { count: appointments.length, appointments }
      },
    }),

    draft_ai_reply: tool({
      description:
        "Generate a brand-voice reply DRAFT for a contact. Looks up the contact's most recent inbound message and produces a draft for agent review. Does NOT auto-send.",
      inputSchema: z.object({
        contact_id: z.string().describe("UUID of the contact"),
      }),
      execute: async ({ contact_id }) => {
        // WAVE 159 (lane 159A4): the ONE contact gate before the conversation read and the model call (a draft is saved, so
        // it is a write intent). Was: the tenant pin alone — another team's client's latest message went into the prompt.
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        if (!who.id) return { success: false, error: "Name the contact to draft a reply for." }
        const { data: contact, error: contactError } = await service
          .from("contacts")
          .select("id, first_name, last_name")
          .eq("id", who.id)
          .eq("brokerage_id", brokerageId)
          .maybeSingle()
        if (contactError) return { success: false, error: "That contact could not be read just now." }
        if (!contact) return { success: false, error: "Contact not found in your brokerage" }

        // Find most recent conversation for this contact
        const { data: convo } = await service
          .from("conversations")
          .select("id, type")
          .eq("contact_id", contact.id)
          .eq("brokerage_id", brokerageId)
          .order("last_message_at", { ascending: false })
          .limit(1)
          .maybeSingle()

        if (!convo) {
          return {
            success: false,
            error:
              "No conversation yet with this contact — start one in the inbox first, then ask me to draft a reply.",
          }
        }

        const rawChannel = (convo.type ?? "").toLowerCase()
        const draftChannel: "email" | "sms" | "in_app" =
          rawChannel === "email" ? "email" : rawChannel === "sms" ? "sms" : "in_app"

        const { data: lastInbound } = await service
          .from("messages")
          .select("id, body")
          .eq("conversation_id", convo.id)
          .eq("direction", "inbound")
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle()

        // Lane 92A: the generator core (tenant verified above: the contact and the
        // conversation were both read under this session's brokerage).
        const { generateAIReplyDraftForTenant } = await import("@/lib/ai-reply-coach/reply-draft-core")
        const result = await generateAIReplyDraftForTenant({
          brokerageId,
          agentUserId: user.id,
          conversationId: convo.id,
          contactId: contact.id,
          inboundMessageId: lastInbound?.id ?? null,
          inboundBody: lastInbound?.body ?? "",
          channel: draftChannel,
        })

        if (!result.success || !result.draftBody) {
          return { success: false, error: result.error ?? "Draft generation failed" }
        }
        return {
          success: true,
          draft_id: result.draftId,
          channel: draftChannel,
          conversation_id: convo.id,
          contact_name: `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim(),
          draft_body: result.draftBody,
          subject: result.draftSubject ?? null,
          tone: result.suggestedTone ?? null,
          note: "Draft saved for review. Open the inbox and tap Send when ready.",
        }
      },
    }),

    advance_listing_stage: tool({
      description:
        "Advance a listing to the next stage in its lifecycle (e.g. coming_soon → active, active → under_contract). Validates prerequisites via the listing-lifecycle kernel.",
      inputSchema: z.object({
        listing_id: z.string().describe("UUID of the listing"),
        target_stage: z.string().describe("The lifecycle stage key to advance to (e.g. 'mls_active', 'under_contract')"),
        notes: z.string().nullable().describe("Optional notes about the advance"),
      }),
      execute: async ({ listing_id, target_stage, notes }) => {
        // Verify listing belongs to brokerage
        const { data: listing } = await service
          .from("listings")
          .select("id, agent_id, address, lifecycle_stage")
          .eq("id", listing_id)
          .eq("brokerage_id", brokerageId)
          .maybeSingle()
        if (!listing) return { success: false, error: "Listing not found in your brokerage" }

        try {
          const { advanceListingStage } = await import("@/app/actions/listing-lifecycle")
          // NOT `?? user.id` (m353). listings.agent_id IS the agents id, which
          // is what advanceListingStage expects; user.id is a different class
          // entirely, so the fallback fed a stage advance — a real business
          // event — an id that could never match an agents row.
          if (!listing.agent_id) {
            return { success: false, error: "That listing has no agent assigned, so its stage cannot be advanced." }
          }
          const result = await advanceListingStage(
            listing_id,
            target_stage,
            listing.agent_id,
            notes ?? undefined,
          )
          return {
            success: true,
            listing_id,
            from_stage: listing.lifecycle_stage,
            to_stage: target_stage,
            address: listing.address,
            result,
          }
        } catch (err) {
          return {
            success: false,
            error: err instanceof Error ? err.message : "Stage advance failed",
          }
        }
      },
    }),

    // Lane 87B — THE AGENT'S AI LISTING-DESCRIPTION TOOL (owner wave 87: "listing
    // description can be an ai tool for agents and can assist with a new listing
    // marketing"). The SAME server-only seam the listing page and the Marketing Studio
    // call (lib/listings/listing-description-tool.ts → listing-description-core):
    // tenant from the SESSION (brokerageId above), the listing re-read pinned to it,
    // the agent picks the style, Fair Housing in the writing prompt, a hard flag
    // withholds the copy. Returns a DRAFT — nothing is written to the listing.
    draft_listing_description: tool({
      description:
        "Draft an MLS listing description plus a launch social caption for one of the agent's listings. Use when the agent asks to write, rewrite or restyle a listing description or new-listing marketing copy. The agent picks the style; the copy is Fair-Housing-checked and is a DRAFT the agent reviews and saves on the listing page.",
      inputSchema: z.object({
        listing_id: z.string().describe("UUID of the listing"),
        style: z.enum(LISTING_DESCRIPTION_STYLES).nullable()
          .describe("Writing style the agent asked for; null = standard"),
        highlights: z.array(z.string()).nullable().describe("Features the agent wants mentioned"),
      }),
      execute: async ({ listing_id, style, highlights }) => {
        const { resolveAgentIdInBrokerage } = await import("@/lib/kernel/agent-identity")
        const { draftListingDescriptionForListing } = await import("@/lib/listings/listing-description-tool")
        const actorAgentId = await resolveAgentIdInBrokerage(service as any, user.id, brokerageId)
        const draft = await draftListingDescriptionForListing(service, {
          brokerageId,
          listingId: listing_id,
          style,
          actorUserId: user.id,
          actorAgentId,
          highlights: highlights?.slice(0, 12),
          source: "agent_copilot",
        })
        if (!draft.ok) return { success: false, error: draft.error }
        if (draft.heldForReview) return { success: false, held_for_review: true, error: draft.heldReason, warnings: draft.warnings }
        return {
          success: true,
          listing_id,
          style: draft.style,
          mls_description: draft.mlsDescription,
          social_caption: draft.socialCaption,
          warnings: draft.warnings,
          open_url: `/dashboard/listings/${listing_id}/lifecycle`,
          note: "Draft only — review it and save it from the listing's description box.",
        }
      },
    }),

    advance_transaction_stage: tool({
      description:
        "Advance a transaction to the next stage (inspection → appraisal → financing → closing_prep → closed). Runs the transaction orchestrator which validates blockers before moving.",
      inputSchema: z.object({
        transaction_id: z.string().describe("UUID of the transaction"),
        target_stage: z
          .enum([
            "under_contract",
            "inspection",
            "appraisal",
            "financing",
            "closing_prep",
            "closed",
            "cancelled",
          ])
          .describe("The stage to advance to"),
        reason: z.string().nullable().describe("Optional reason for the stage change"),
      }),
      execute: async ({ transaction_id, target_stage, reason }) => {
        // Verify transaction belongs to brokerage
        const { data: txn } = await service
          .from("transactions")
          .select("id, stage, status, deal_name, property_address")
          .eq("id", transaction_id)
          .eq("brokerage_id", brokerageId)
          .maybeSingle()
        if (!txn) return { success: false, error: "Transaction not found in your brokerage" }

        try {
          const { advanceTransactionStage } = await import("@/app/actions/transaction-stage-machine")
          const result = await advanceTransactionStage({
            transactionId: transaction_id,
            brokerageId,
            targetStage: target_stage as never,
            reason: reason ?? undefined,
          })
          if (!result.success) {
            return {
              success: false,
              error: result.error ?? "Stage advance blocked",
              blockers: result.blockers ?? [],
            }
          }
          return {
            success: true,
            transaction_id,
            deal_name: txn.deal_name,
            address: txn.property_address,
            from_stage: txn.stage,
            to_stage: result.newStage,
          }
        } catch (err) {
          return {
            success: false,
            error: err instanceof Error ? err.message : "Stage advance failed",
          }
        }
      },
    }),

    stage_listing_packet: tool({
      description:
        "Stage a NEW listing-agreement packet from what the agent just said or typed. Runs the canonical voice → listing intake pipeline (multi-turn extract → fill → generate). On first call the AI passes the whole transcript; if intake is incomplete the tool returns follow-up questions for the agent to answer in the next turn. When complete it returns open_url to the FormWizard. Use when the agent says 'create a listing', 'start a new listing at...', or 'list a property at...'.",
      inputSchema: z.object({
        voice_input: z.string().describe("The full transcript / typed text the agent gave — pass it through unchanged. The canonical extractor parses address, price, seller, terms, marketing obligations with per-field confidence."),
        session_id: z.string().nullable().describe("Continue a prior intake session (multi-turn)"),
        contact_id: z.string().nullable().describe("Linked seller contact UUID if known"),
      }),
      execute: async ({ voice_input, session_id, contact_id }) => {
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        const { stageListingFromVoice } = await import("@/app/actions/wizard-staging")
        const result = await stageListingFromVoice({
          voiceInput: voice_input,
          sessionId: session_id ?? undefined,
          contactId: who.id ?? undefined,
        })
        return result
      },
    }),

    stage_offer_packet: tool({
      description:
        "Stage a NEW offer packet from what the agent just said. Runs the canonical voice → offer intake pipeline (multi-turn extract → fill → generate). Use when the agent says 'write an offer for [contact] on [property] at [price]'. If intake is incomplete the tool returns follow-up questions; when complete it returns open_url to the FormWizard.",
      inputSchema: z.object({
        voice_input: z.string().describe("The full transcript / typed text — pass through unchanged."),
        session_id: z.string().nullable().describe("Continue a prior intake session"),
        contact_id: z.string().nullable().describe("Buyer contact UUID — find via lookup_contact first if needed"),
      }),
      execute: async ({ voice_input, session_id, contact_id }) => {
        const who = await deskContactForTool(contact_id, { intent: "write", brokerageId, viewer: sessionViewer }); if (!who.ok) return { success: false, error: who.error }
        const { stageOfferFromVoice } = await import("@/app/actions/wizard-staging")
        const result = await stageOfferFromVoice({
          voiceInput: voice_input,
          sessionId: session_id ?? undefined,
          contactId: who.id ?? undefined,
        })
        return result
      },
    }),

    stage_newsletter_draft: tool({
      description:
        "Stage a NEW newsletter draft via the canonical createNewsletterCampaign pipeline (feature gate + brand voice intact). Use when the agent says 'create a newsletter', 'send a newsletter about X'. Returns open_url to the newsletter editor.",
      inputSchema: z.object({
        title: z.string().describe("Newsletter campaign name (e.g. 'October Market Update')"),
        subject_line: z.string().nullable().describe("Email subject line — defaults to title"),
        topic: z.string().nullable().describe("What the newsletter should be about — used to seed the intro section"),
        audience: z.string().nullable().describe("all | buyers | sellers | lifetime_customers | sphere"),
      }),
      execute: async ({ title, subject_line, topic, audience }) => {
        const { stageNewsletterDraft } = await import("@/lib/wizard-staging/content-staging")
        return stageNewsletterDraft(
          { brokerageId, userId: user.id },
          {
            title,
            subjectLine: subject_line ?? undefined,
            topic: topic ?? undefined,
            audience: audience ?? undefined,
          },
        )
      },
    }),

    stage_email_campaign: tool({
      description:
        "Stage a NEW email campaign draft via canonical createEmailCampaign (kernel feature gate + compliance pipeline). Use when the agent says 'send an email blast', 'create an email campaign about X'. Returns open_url.",
      inputSchema: z.object({
        campaign_name: z.string().describe("Internal campaign name"),
        subject_line: z.string().nullable().describe("Email subject line"),
        content: z.string().nullable().describe("Initial body copy if dictated"),
        send_date: z.string().nullable().describe("Scheduled send date/time ISO string"),
      }),
      execute: async ({ campaign_name, subject_line, content, send_date }) => {
        const { stageEmailCampaign } = await import("@/lib/wizard-staging/content-staging")
        return stageEmailCampaign(
          { brokerageId, userId: user.id },
          {
            campaignName: campaign_name,
            subjectLine: subject_line ?? undefined,
            content: content ?? undefined,
            sendDate: send_date ?? undefined,
          },
        )
      },
    }),

    stage_open_house: tool({
      description:
        "Schedule an open house on a specific listing. Use when the agent says 'schedule an open house for [listing] on [date]'. Requires listing_id, date, start_time, end_time. Look up the listing via get_active_listings first if you don't have the listing_id.",
      inputSchema: z.object({
        listing_id: z.string().describe("UUID of the listing"),
        date: z.string().describe("YYYY-MM-DD"),
        start_time: z.string().describe("HH:MM (24-hour)"),
        end_time: z.string().describe("HH:MM (24-hour)"),
        max_attendees: z.number().nullable().describe("Cap on attendees"),
        notes: z.string().nullable().describe("Agent-internal notes"),
        public_description: z.string().nullable().describe("Public-facing description for invites"),
      }),
      execute: async ({ listing_id, date, start_time, end_time, max_attendees, notes, public_description }) => {
        const { stageOpenHouse } = await import("@/lib/wizard-staging/content-staging")
        return stageOpenHouse(
          { brokerageId, userId: user.id },
          {
            listingId: listing_id,
            date,
            startTime: start_time,
            endTime: end_time,
            maxAttendees: max_attendees ?? undefined,
            notes: notes ?? undefined,
            publicDescription: public_description ?? undefined,
          },
        )
      },
    }),

    stage_blog_draft: tool({
      description:
        "Stage a NEW blog post draft via canonical saveBlogPost (feature gate + brand voice). Use when the agent says 'write a blog post about X'. Returns open_url to the blog editor.",
      inputSchema: z.object({
        title: z.string().describe("Blog post title"),
        topic: z.string().nullable().describe("What the post should cover — seeded into the body"),
        category: z.string().nullable().describe("market_insights | buyer_guides | seller_guides | local_lifestyle | community"),
      }),
      execute: async ({ title, topic, category }) => {
        const { stageBlogDraft } = await import("@/lib/wizard-staging/content-staging")
        return stageBlogDraft(
          { brokerageId, userId: user.id },
          { title, topic: topic ?? undefined, category: category ?? undefined },
        )
      },
    }),

    stage_podcast_episode: tool({
      description:
        "Stage a NEW podcast episode via canonical createPodcastEpisode (feature gate + provider resolution). Use when the agent says 'start a podcast on X'. Returns open_url to the podcast studio.",
      inputSchema: z.object({
        title: z.string().describe("Episode title"),
        description: z.string().nullable().describe("Show notes / episode description"),
        script: z.string().nullable().describe("Initial script if dictated"),
        category: z.string().nullable().describe("market_update | how_to | interview | story | educational"),
        keywords: z.array(z.string()).nullable().describe("Keywords for SEO + categorization"),
      }),
      execute: async ({ title, description, script, category, keywords }) => {
        const { stagePodcastEpisode } = await import("@/lib/wizard-staging/content-staging")
        return stagePodcastEpisode(
          { brokerageId, userId: user.id },
          {
            title,
            description: description ?? undefined,
            script: script ?? undefined,
            category: category ?? undefined,
            keywords: keywords ?? undefined,
          },
        )
      },
    }),

    stage_video_project: tool({
      description:
        "Stage a NEW video project via canonical createVideoProject. Use when the agent says 'create a video about X'. Returns open_url to the video studio.",
      inputSchema: z.object({
        title: z.string().describe("Video title"),
        script: z.string().nullable().describe("Initial script if dictated"),
        video_type: z.string().nullable().describe("listing_walkthrough | market_update | testimonial | educational"),
        format: z.enum(["vertical", "horizontal", "square"]).nullable().describe("Aspect ratio"),
        duration_seconds: z.number().nullable().describe("Target duration"),
        listing_id: z.string().nullable().describe("Linked listing UUID for walkthroughs"),
      }),
      execute: async ({ title, script, video_type, format, duration_seconds, listing_id }) => {
        const { stageVideoProject } = await import("@/lib/wizard-staging/content-staging")
        return stageVideoProject(
          { brokerageId, userId: user.id },
          {
            title,
            script: script ?? undefined,
            videoType: video_type ?? undefined,
            format: format ?? undefined,
            durationSeconds: duration_seconds ?? undefined,
            listingId: listing_id ?? undefined,
          },
        )
      },
    }),

    stage_direct_mail_campaign: tool({
      description:
        "Stage a NEW direct mail campaign via canonical createDirectMailCampaign (feature gate + QR tracking). Use when the agent says 'send postcards to past clients', 'mail thank-you notes'. Returns open_url.",
      inputSchema: z.object({
        campaign_name: z.string().describe("Internal name"),
        target_audience: z.string().describe("Who to send to — past_clients, sphere, farm_zip_xxxx, etc."),
        piece_type: z
          .enum(["postcard_4x6", "postcard_6x9", "postcard_6x11", "letter", "handwritten", "thank_you_note"])
          .nullable()
          .describe("Mail piece type"),
        budget: z.number().nullable().describe("Budget in dollars (determines quantity)"),
        send_date: z.string().nullable().describe("Mailing date (YYYY-MM-DD)"),
        copy_text: z.string().nullable().describe("Initial copy if dictated"),
      }),
      execute: async ({ campaign_name, target_audience, piece_type, budget, send_date, copy_text }) => {
        const { stageDirectMailCampaign } = await import("@/lib/wizard-staging/content-staging")
        return stageDirectMailCampaign(
          { brokerageId, userId: user.id },
          {
            campaignName: campaign_name,
            targetAudience: target_audience,
            pieceType: piece_type ?? undefined,
            budget: budget ?? undefined,
            sendDate: send_date ?? undefined,
            copyText: copy_text ?? undefined,
          },
        )
      },
    }),

    stage_ad_campaign: tool({
      description:
        "Stage a NEW ad campaign via canonical createAdCampaign from lib/ads (feature gate + lifecycle event). Use when the agent says 'launch a Facebook ad for [listing]', 'run a lead-gen ad on Google'. Returns open_url to the ads dashboard where the agent generates AI creative variations and launches.",
      inputSchema: z.object({
        campaign_name: z.string().describe("Internal campaign name"),
        platform: z.enum(["facebook", "instagram", "google", "linkedin", "tiktok"]).describe("Ad platform"),
        objective: z.enum(["awareness", "traffic", "leads", "conversions"]).describe("Campaign objective"),
        daily_budget: z.number().nullable().describe("Daily budget in dollars"),
        lifetime_budget: z.number().nullable().describe("Lifetime budget cap"),
        start_date: z.string().nullable().describe("Start date YYYY-MM-DD"),
        end_date: z.string().nullable().describe("End date YYYY-MM-DD"),
        city: z.string().nullable().describe("Target city"),
        state: z.string().nullable().describe("Target state"),
        age_min: z.number().nullable().describe("Minimum target age"),
        age_max: z.number().nullable().describe("Maximum target age"),
      }),
      execute: async ({ campaign_name, platform, objective, daily_budget, lifetime_budget, start_date, end_date, city, state, age_min, age_max }) => {
        const { stageAdCampaign } = await import("@/lib/wizard-staging/content-staging")
        return stageAdCampaign(
          { brokerageId, userId: user.id },
          {
            campaignName: campaign_name,
            platform,
            objective,
            dailyBudget: daily_budget ?? undefined,
            lifetimeBudget: lifetime_budget ?? undefined,
            startDate: start_date ?? undefined,
            endDate: end_date ?? undefined,
            city: city ?? undefined,
            state: state ?? undefined,
            ageMin: age_min ?? undefined,
            ageMax: age_max ?? undefined,
          },
        )
      },
    }),
  }

  // BatchData property-intelligence tools (wave 67) — gated: only added when
  // BatchData's MCP is configured for this deployment (batchDataMcpTools resolves
  // {} otherwise), so an agent surface with no BatchData token behaves exactly as
  // before. Tenant scoped from the SESSION-resolved brokerageId/user.id above, never
  // a request body (CLAUDE.md §4); each tool call meters its own spend.
  //
  // LANE 73B — the FULL, ungoverned catalogue above is still staff-only (no
  // persona split, per wave 72B's own docs), but it is NOT exempt from the
  // platform's BATCHDATA_TOOL_TIER constriction: "off" = zero BatchData tools,
  // even for staff (RentCast + agentTools untouched); "lean" (the documented
  // default) narrows the discovered catalogue to preview/count/lookup_property/
  // verify-prefixed/check_dnc_status/check_tcpa_status tool names, cutting any
  // `_page` or skip-trace-shaped tool the account's MCP happens to expose.
  const batchDataToolsFull = await batchDataMcpTools({ brokerageId, userId: user.id })
  const batchDataToolsTier = await resolveEffectiveBatchDataToolTier()
  const batchDataTools = filterToolsByTier(batchDataToolsFull, batchDataToolsTier)

  // RentCast property-lookup MCP tools (wave 69) — gated: only added when RENTCAST_API_KEY is
  // configured (rentCastMcpTools resolves {} otherwise). Agent-copilot lookups ONLY — every
  // scheduled/bulk RentCast pull stays on the typed REST client (lib/property/rentcast.ts);
  // see lib/external/rentcast-mcp.ts's header for why MCP is copilot-only (billed the same
  // per-request rate as REST, plus LLM token overhead).
  const rentCastTools = await rentCastMcpTools({ brokerageId, userId: user.id })

  // ── ACTING FOR A CONTACT (lane 77A) — staff-side seats only ───────────────
  // The copilot panel sends the contact it is OPEN ON (pageContext.contactId,
  // app/components/shared/internal-ai-assistant.tsx). That id is an ENTITY
  // pointer, not an identity or a tenant: it is honoured only after the row is
  // proven to belong to the SESSION's brokerage, and the persona is derived
  // from that row's own columns (resolveToolPersona) — never from the body.
  // Partner seats never reach this (policy.customerPersonaToolsForContact).
  let customerTools: Record<string, unknown> = {}
  // Lane 99B — the open contact's MEMORY, read on the same staff-side-seat gate and
  // the same session-tenant proof as the tools (a partner seat never reads it).
  let contactMemorySection = ""
  const claimedContactId = typeof (body as { contactId?: unknown }).contactId === "string" ? (body as { contactId: string }).contactId : null
  // WAVE 159 (lane 159A4): the acting-for contact arrives on the REQUEST BODY and its memory goes into the prompt — the ONE
  // contact gate (read intent) decides before it is read. A refused contact mounts no customer tools and adds no memory.
  const actingFor = seatPolicy.customerPersonaToolsForContact && claimedContactId
    ? await deskContactForTool(claimedContactId, { intent: "read", brokerageId, viewer: sessionViewer })
    : null
  if (actingFor && !actingFor.ok) console.warn("[ai-chat] acting-for contact refused by the contact gate:", actingFor.error)
  if (seatPolicy.customerPersonaToolsForContact && claimedContactId && actingFor?.ok) {
    const { data: contact, error: cErr } = await service
      .from("contacts")
      .select("id, agent_id, contact_type, contact_persona, home_owner_status")
      .eq("id", claimedContactId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (cErr) console.error("[ai-chat] acting-for contact read refused:", cErr.message)
    if (contact) {
      customerTools = await buildCustomerFreeTools({
        brokerageId,
        contactId: contact.id,
        agentId: contact.agent_id ?? (await resolveAgentId(service as any, user.id)),
        persona: resolveToolPersona({ contactType: contact.contact_type, contactPersona: contact.contact_persona, homeOwnerStatus: contact.home_owner_status }),
      })
      const contactMemory = await loadContactMemoryForPrompt({ contactId: contact.id, brokerageId, client: service })
      const onFile = knownFactsBlock({ memory: contactMemory?.spine ?? null })
      contactMemorySection = [contactMemoryPromptSection(contactMemory), onFile].filter(Boolean).join("\n")
    }
  }

  // ── THE ONE SELECTION (lane 77A — lib/ai-isa/user-type-tool-policy.ts) ────
  // A staff-side seat keeps the WHOLE toolkit (wave 72B ruling) + BatchData
  // (tier-filtered) + RentCast; a partner seat (vendor/lender/title) gets ONLY
  // its own seat tools — no contact search, no CRM writes, no property data.
  const tools = selectToolsForSeat(seat, { staffTools: agentTools, seatTools, batchDataTools, rentCastTools, customerTools })

  // Routed streaming entry — routing table model, tenant fair-use cap checked
  // BEFORE streaming, cost ledger written on finish (totalUsage, so every
  // tool-calling step is billed). Identity is the session-resolved user +
  // grant-derived tenant above, never the request body.
  let result: Awaited<ReturnType<typeof streamTextRouted>>
  try {
    result = await streamTextRouted({
      feature: "internal_assistant_chat",
      system: contactMemorySection ? `${systemPrompt}\n\n${contactMemorySection}` : systemPrompt,
      messages: await convertToModelMessages(messages),
      maxTokens: 1024,
      tools,
      maxSteps: 5,
      userId: user.id,
      brokerageId,
      onFinish: async ({ text }) => {
        if (!sessionId) return
        await service.from("chat_messages").insert({
          session_id: sessionId,
          role: "assistant",
          content: text,
          metadata: { source: "internal", role },
        }).then(() => {}, () => {})
      },
    })
  } catch (err) {
    // The cap refusal fires before any bytes stream — surface it as a 429.
    if (err instanceof AIFairUseError) {
      return NextResponse.json({ error: err.message }, { status: 429 })
    }
    throw err
  }

  const streamResponse = result.toUIMessageStreamResponse()
  const resolvedSessionId = sessionId ?? newSessionId
  if (resolvedSessionId && !sessionId) {
    streamResponse.headers.set("x-session-id", resolvedSessionId)
  }
  return streamResponse
}

/**
 * THE DEAL A STAFF COPILOT TOOL MAY LINK (wave 156, lane 156E). `transaction_id` in create_task / log_activity is MODEL OUTPUT —
 * the model fills it from the conversation — and it was written as-is: a task or an activity could be filed against any deal
 * id, another tenant's included, or a deal the speaker does not work. A named deal now passes THE DEAL DESK
 * (lib/transactions/role-guard.ts requireDealDesk) with the SESSION's seat and tenant before the row is written, and the row
 * carries the id the desk ADMITTED. No deal named: the tool writes as before, linked to no deal. Not exported (a route module).
 */
async function deskDealForTool(
  transactionId: string | null | undefined,
  seat: { userId: string; userType: string | null; brokerageId: string | null | undefined },
): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  if (transactionId == null || String(transactionId).trim() === "") return { ok: true, id: null }
  const { requireDealDesk } = await import("@/lib/transactions/role-guard")
  const desk = await requireDealDesk(transactionId, seat)
  if (!desk.ok) return { ok: false, error: `Not linked to that deal: ${desk.error}` }
  return { ok: true, id: desk.transactionId }
}

/**
 * THE CONTACT A STAFF COPILOT TOOL MAY ACT ON (wave 159, lane 159A4). `contact_id` in every contact tool is MODEL OUTPUT (or,
 * for the acting-for contact, the request body) and was honoured on the tenant pin alone: a team lead could mark, message or
 * draft for another team's client, and one office's broker for any office's. A named contact now passes THE ONE CONTACT GATE
 * (lib/auth/contact-access.ts assertCanActOnContact — the session's own seat: an agent their own, a team lead their teams',
 * an office admin their offices', read-only staff only on a read) and must sit in the route's session tenant; the tool then
 * uses the id the gate ADMITTED. No contact named: `{ ok: true, id: null }`. Not exported (a route module).
 *
 * OC-5 (wave 159 resume, owner 2026-12-07: a coordinator and a human ISA see "only the Contacts, Listings and Deals explicitly
 * assigned to them"). The contact gate admits a coordinator brokerage-wide (its wave-157L design) and has no ISA branch, so for
 * those two seats the ASSIGNMENT decides: lane 159A0's one resolver (lib/auth/agent-work-oversight.ts resolveAssignedWork /
 * assignedWorkIncludes — contacts.tc_user_id; an ISA's contacts.isa_user_id once OWNER SQL m1350 is applied, refused in words
 * until then), judged by the contact's PRIMARY KEY, then the row is read pinned to the session tenant. `viewer` is the
 * SESSION's user and users.user_type, never a request value.
 */
async function deskContactForTool(
  contactId: string | null | undefined,
  opts: { intent: "read" | "write"; brokerageId: string | null | undefined; viewer: { userId: string; userType: string | null } },
): Promise<{ ok: true; id: string | null; contact: { id: string; brokerage_id: string | null; agent_id: string | null } | null } | { ok: false; error: string }> {
  if (contactId == null || String(contactId).trim() === "") return { ok: true, id: null, contact: null }
  if (!opts.brokerageId) return { ok: false, error: "Your brokerage could not be confirmed." }
  const svc = createServiceClient()
  const { resolveAssignedWork, assignedWorkIncludes } = await import("@/lib/auth/agent-work-oversight")
  const assigned = await resolveAssignedWork(svc as never, { userId: opts.viewer.userId, brokerageId: opts.brokerageId, userType: opts.viewer.userType })
  if (assigned.ok || !assigned.notAssignedSeat) {
    if (!assigned.ok) return { ok: false, error: `Not linked to that contact: ${assigned.error}` }
    if (!assignedWorkIncludes(assigned.scope, { kind: "contact", id: String(contactId) })) {
      return { ok: false, error: "Not linked to that contact: it is not assigned to you — a coordinator or an ISA works only the contacts assigned to them." }
    }
    const { data, error } = await svc.from("contacts").select("id, brokerage_id, agent_id").eq("id", String(contactId)).eq("brokerage_id", opts.brokerageId).maybeSingle()
    if (error) return { ok: false, error: "That contact could not be read just now — nothing was changed." }
    const row = data as { id: string; brokerage_id: string | null; agent_id: string | null } | null
    if (!row) return { ok: false, error: "That contact is not in your brokerage." }
    return { ok: true, id: row.id, contact: { id: row.id, brokerage_id: row.brokerage_id ?? null, agent_id: row.agent_id ?? null } }
  }
  const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
  const access = await assertCanActOnContact(String(contactId), { intent: opts.intent })
  if (!access.ok) return { ok: false, error: `Not linked to that contact: ${access.error}` }
  const c = access.contact as { id: string; brokerage_id?: string | null; agent_id?: string | null }
  if (c.brokerage_id !== opts.brokerageId) return { ok: false, error: "That contact is not in your brokerage." }
  return { ok: true, id: c.id, contact: { id: c.id, brokerage_id: c.brokerage_id ?? null, agent_id: c.agent_id ?? null } }
}

/** The SESSION seat's one list scope (lib/auth/agent-work-oversight.ts) — the broker context and the contact search. */
async function resolveSeatListScope(
  service: ReturnType<typeof createServiceClient>,
  viewer: { userId: string; brokerageId: string | null | undefined; userType: string | null },
) {
  if (!viewer.brokerageId) return { ok: false as const, error: "Your brokerage could not be confirmed." }
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  return resolveAgentWorkListScope(service as never, { userId: viewer.userId, brokerageId: viewer.brokerageId, userType: viewer.userType })
}
