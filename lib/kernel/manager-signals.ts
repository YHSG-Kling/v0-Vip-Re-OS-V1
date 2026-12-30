// lib/kernel/manager-signals.ts
//
// THE INTER-MANAGER BUS — managers talking to one another, first-class. Until now the
// 11 Claude managers ran closed loops with point-to-point handoffs buried in code. This
// makes every manager-to-manager conversation explicit, auditable, and actionable:
//
//   publishManagerSignal()  — a manager announces an outcome addressed to another manager
//   consumeManagerSignals() — the addressed manager reads its open inbox and ACTS (usually
//                             by proposing a governed deliverable into the gate), then marks
//                             the signal consumed WITH what it did.
//   loadRecentManagerTalk() — the Command Center's "managers talking" feed.
//
// First wired conversation (the proof): AI ISA finishes a dial batch → publishes per-outcome
// signals — appointment_set → the side-appropriate concierge ("your client booked, prep the
// next step"); cold call result → back into propensity as a cooldown. More conversations
// join the same bus (deal closed → Sphere, recruit joined → Recruiting → Deal Coordinator…).
//
// NOT server-only (by convention, like command-center.ts) so simulators drive it end-to-end.
// Only ever writes through a caller-supplied/service client — never import client-side.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { admitPending } from "@/lib/kernel/approval-pending"
import { TENANT_ADMIN_USER_TYPES, BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { MANAGERS, MANAGER_COLLABORATIONS, type ManagerKey } from "@/lib/kernel/manager-registry"
// Pure predicate only (the engine itself stays a lazy import in the handler below, as before).
import { isDeliberativeDomain } from "@/lib/managers/deliberation"
// Wave 141B — IMMEDIATE OPERATIONS: the ONE consumer of a door's routed post-condition failure, keyed
// per registered owning manager (lib/kernel/immediate-operations.ts; its survivors are lazy imports).
import { handleOperationFailureEscalated, IMMEDIATE_OPERATION_CONSUMERS, OPERATION_SIGNAL_TYPE } from "@/lib/kernel/immediate-operations"
// Wave 142G — SUPPORT AI TRIAGE: the ticket's registered owner VERIFIES (a person replied / resolved / the SLA
// sweep owns a breach) on the tick (lib/support/ticket-triage.ts; its survivors are lazy imports).
import { handleSupportTicketTriaged, SUPPORT_TRIAGE_CONSUMERS, SUPPORT_TRIAGE_SIGNAL_TYPE } from "@/lib/support/ticket-triage"

type Svc = ReturnType<typeof createServiceClient>

export interface ManagerSignal {
  id: string
  fromManager: ManagerKey
  toManager: ManagerKey
  signalType: string
  message: string
  entityType: string | null
  entityId: string | null
  contactId: string | null
  payload: Record<string, unknown>
  status: "open" | "consumed" | "expired"
  createdAt: string
}

export interface PublishSignalInput {
  brokerageId: string
  fromManager: ManagerKey
  toManager: ManagerKey
  signalType: string
  message: string
  entityType?: string | null
  entityId?: string | null
  contactId?: string | null
  payload?: Record<string, unknown>
  /** Idempotency: when set, skip publishing if an OPEN signal with the same
   *  (to_manager, signal_type, entity_id) already exists. Default true. */
  dedupe?: boolean
}

/** Pure: both ends of a signal must be real registered managers. */
export function validSignalRoute(from: string, to: string): boolean {
  return from in MANAGERS && to in MANAGERS && from !== to
}

/** A manager announces an outcome to another manager. Idempotent per open (to, type, entity). */
export async function publishManagerSignal(
  input: PublishSignalInput, client?: Svc,
): Promise<{ ok: boolean; signalId?: string; reason?: string }> {
  const supabase = client ?? createServiceClient()
  if (!validSignalRoute(input.fromManager, input.toManager)) {
    return { ok: false, reason: `invalid route ${input.fromManager} → ${input.toManager}` }
  }
  if (input.dedupe !== false && input.entityId) {
    const { data: existing } = await supabase
      .from("manager_signals").select("id")
      .eq("brokerage_id", input.brokerageId).eq("to_manager", input.toManager)
      .eq("signal_type", input.signalType).eq("entity_id", input.entityId)
      .eq("status", "open").limit(1).maybeSingle()
    if (existing) return { ok: true, signalId: (existing as { id: string }).id, reason: "already open (deduped)" }
  }
  const { data, error } = await supabase.from("manager_signals").insert({
    brokerage_id: input.brokerageId,
    from_manager: input.fromManager,
    to_manager: input.toManager,
    signal_type: input.signalType,
    message: input.message,
    entity_type: input.entityType ?? null,
    entity_id: input.entityId ?? null,
    contact_id: input.contactId ?? null,
    payload: input.payload ?? {},
  }).select("id").single()
  if (error || !data) return { ok: false, reason: error?.message ?? "insert failed" }
  return { ok: true, signalId: (data as { id: string }).id }
}

/**
 * Stage the lead's persona POSTCARD as a GATED direct_mail_campaigns row — the
 * direct-mail half of the multi-manager outreach play. Copy is BRAND-VOICED + them-first
 * (draftPostcardCopy → the brand-voice + compliance-redraft path, falling back to a
 * grounded line when the gateway is unavailable — never a stub), carrying a tracked
 * book-a-consult QR. NEVER calls dispatchDirectMail — a human approves before any Lob
 * send. Idempotent per (lead): one open pending postcard per lead. Returns an action
 * string, or null on insert failure.
 */
async function proposeLeadIntroPostcard(
  supabase: Svc, brokerageId: string, agentUserId: string, lead: Record<string, any>,
): Promise<string | null> {
  const leadId = lead.id as string
  const firstName = (lead.first_name as string | null) || "there"
  const interest = (lead.property_interest as string | null)?.trim() || "your move"

  // Idempotency — one still-gated proposed lead-intro postcard per lead.
  // Lane YN: "still gated" is the mailer's ONE pending spelling (lib/kernel/approval-pending.ts PIECE_PENDING.direct_mail).
  const { data: existing } = await admitPending(supabase.from("direct_mail_campaigns").select("id")
    .eq("brokerage_id", brokerageId).eq("lead_id", leadId)
    .eq("target_audience", "ai_isa_lead_intro"), "direct_mail").maybeSingle()
  if (existing?.id) return "persona postcard already proposed (gated, deduped)"

  // Tracked book-a-consult QR (kind 'lead_intro' → book_meeting /book). Best-effort.
  let qrCodeId: string | null = null
  try {
    const { mintVideoQr } = await import("@/lib/video/video-qr")
    const minted = await mintVideoQr({ brokerageId, agentUserId, kind: "lead_intro", leadId }, supabase)
    qrCodeId = minted?.qrCodeId ?? null
  } catch { /* a postcard proposal must still land without a QR */ }

  // BRAND-VOICED, them-first copy — the brand-voice + compliance-redraft generator, NOT a
  // static Lob template. A grounded fallback keeps the piece real when the gateway is down.
  let copyText =
    `Hi ${firstName} — whenever you're ready to talk about ${interest}, I'm here to help, ` +
    `no pressure at all. Scan the code to book a quick, friendly chat on your schedule.`
  try {
    const { draftPostcardCopy } = await import("@/lib/direct-mail/draft-copy")
    const drafted = await draftPostcardCopy({
      brokerageId, agentUserId, contactId: null,
      persona: (lead.motivation_type as string | null) ?? "other",
      qrDestinationType: "book_meeting",
    })
    if (drafted.ok) copyText = `${drafted.copy.headline} — ${drafted.copy.body} ${drafted.copy.cta}`.trim()
  } catch { /* keep the grounded fallback copy */ }

  const name = [lead.first_name, lead.last_name].filter(Boolean).join(" ").trim() || "there"
  // IDENTITY CLASS (m365). direct_mail_campaigns.agent_id FKs AGENTS and
  // agentUserId is a users id, so the AI ISA intro postcard campaign was
  // FK-rejected and never created — after the QR mint and the AI copy draft
  // above had already done their work.
  const { data: dmAgentRow } = await supabase
    .from("agents").select("id").eq("user_id", agentUserId).eq("brokerage_id", brokerageId).maybeSingle()
  const dmAgentId = (dmAgentRow as { id?: string } | null)?.id ?? null

  const { data: campaign, error } = await supabase.from("direct_mail_campaigns").insert({
    brokerage_id: brokerageId, agent_id: dmAgentId, lead_id: leadId,
    campaign_name: `AI ISA intro postcard — ${name}`.slice(0, 120),
    target_audience: "ai_isa_lead_intro", quantity: 1, piece_type: "postcard",
    copy_text: copyText, qr_code_id: qrCodeId, is_ai_generated: true,
    approval_status: "pending", status: "planning", created_at: new Date().toISOString(),
  }).select("id").maybeSingle()
  if (error || !campaign) return null
  return `staged the brand-voiced persona postcard (gated pending approval)`
}

/**
 * The Deal Coordinator's OFFER-PREP half of the tour recap's hand-off (wave 159 round Z, RA10). It opens ONE pending task for the buyer's
 * OWN agent. (The UNDER-CONTRACT half is openDealDeskIntake below — wave 159 lane QL: at round Z both rode this function and the
 * deal desk got a "Talk offer" task for a buyer whose offer had already been accepted.) The plan's scope names that agent's USER id, and agents.id and users.id are disjoint (CLAUDE.md §3), so it crosses
 * via agents.user_id INSIDE this tenant. An agent of another tenant, or none, opens nothing and says so. A refused read leaves
 * the signal open (null) so it is retried, and never reads as "no agent". A pending task already open for the same buyer, step
 * and title is not opened twice; the lookup carries the buyer, so another buyer's same-titled task never consumes this one's.
 */
async function openTourOfferTask(signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }): Promise<string | null> {
  const scope = (signal.payload?.scope ?? null) as { agentUserId?: unknown } | null
  const agentUserId = typeof scope?.agentUserId === "string" && scope.agentUserId ? scope.agentUserId : null
  const step = "offer prep"
  if (!agentUserId) return `the tour recap's ${step} hand-off names no agent — nothing opened (an unassigned buyer is the lead desk's)`
  const { data: agentRow, error: agentErr } = await ctx.supabase.from("agents").select("id")
    .eq("user_id", agentUserId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (agentErr) return null
  const agentId = (agentRow as { id?: string | null } | null)?.id ?? null
  if (!agentId) return `the tour recap's ${step} hand-off names a user who is not an agent of this brokerage — nothing opened`
  const homes = (Array.isArray(signal.payload?.homes) ? (signal.payload.homes as unknown[]) : []).filter((h): h is string => typeof h === "string" && h.trim().length > 0)
  const why = (Array.isArray(signal.payload?.why) ? (signal.payload.why as unknown[]) : []).filter((w): w is string => typeof w === "string")
  const where = homes.length ? homes.slice(0, 2).join("; ") + (homes.length > 2 ? ` and ${homes.length - 2} more` : "") : "the home they loved"
  const title = `Offer prep from the tour: ${where}`.slice(0, 200)
  const { data: open, error: openErr } = await ctx.supabase.from("tasks").select("id")
    .eq("brokerage_id", ctx.brokerageId).eq("assigned_to_agent_id", agentId).eq("source", "tour_recap_handoff")
    .eq("status", "pending").eq("title", title).filter("contact_id", signal.contactId ? "eq" : "is", signal.contactId ?? null).limit(1)
  if (openErr) return null
  if (Array.isArray(open) && open.length > 0) return `the ${step} task for this buyer is already open — not opened twice`
  const { error } = await ctx.supabase.from("tasks").insert({
    brokerage_id: ctx.brokerageId, contact_id: signal.contactId, assigned_to_agent_id: agentId,
    title,
    description: ["The buyer's own lender is ready to bring into offer prep.", ...why].join(" ").slice(0, 2000),
    due_date: new Date(Date.now() + 1 * 86_400_000).toISOString().slice(0, 10),
    assignee_type: "agent", source: "tour_recap_handoff", status: "pending",
  })
  return error ? null : `opened an ${step} task for the buyer's agent`
}

/** The stages a deal is UNDER CONTRACT in (the tour planner's own list — lib/kernel/tour-optimizer.ts readBuyerJourneyFacts). */
const DEAL_DESK_STAGES: readonly string[] = ["UNDER_CONTRACT", "INSPECTION", "APPRAISAL", "FINANCING_PENDING", "CLOSING_PREP"]
/** A deal-desk hand-off older than this is EXPIRED: the deal desk works from the deal's own record by then. */
const DEAL_DESK_SIGNAL_TTL_DAYS = 14
/** The task source of a deal-desk intake — one PENDING intake per deal (deal-specific idempotency). */
const DEAL_DESK_INTAKE_SOURCE = "deal_desk_intake"
/** A handler's answer that the signal EXPIRED (consumeManagerSignals stores status 'expired' with the reason). */
export const SIGNAL_EXPIRED_PREFIX = "expired: "
const expiredSignal = (why: string) => `${SIGNAL_EXPIRED_PREFIX}${why}`

/**
 * THE DEAL DESK INTAKE (wave 159, lane QL — gate QZ16; replaces round Z's "Talk offer" task for an UNDER-CONTRACT buyer). The tour
 * recap found the buyer's offer already accepted (planBuyerNextStep stage deal_desk) and handed the tour context to the Deal
 * Coordinator, naming the deal (payload.transaction_id). The intake:
 *   · re-reads the deal TENANT-PINNED — a deal of another workspace (or gone) opens nothing and says so (the foreign-event control);
 *   · refuses a deal that is not this buyer's (contact_id or buyer_contact_id) — never another buyer's deal;
 *   · EXPIRES the signal when the deal is no longer under contract (closed, lost, removed) or the hand-off is older than
 *     DEAL_DESK_SIGNAL_TTL_DAYS — status 'expired' with the reason, never acted on late;
 *   · opens ONE pending task BOUND TO THE DEAL (tasks.transaction_id) for the deal's buyer-side agent (transactions.buyer_agent_id,
 *     else agent_id, else the recap's agent crossed via agents.user_id inside the tenant) — one per deal however many tours or
 *     replays file it (looked up by deal, and a concurrent duplicate removes itself, counted);
 *   · leaves the signal OPEN (null) on any refused read or write so the next consume retries it (recovery), never "checked and fine".
 */
async function openDealDeskIntake(signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }, now: Date = new Date()): Promise<string | null> {
  const txId = typeof signal.payload?.transaction_id === "string" && signal.payload.transaction_id ? signal.payload.transaction_id : null
  if (!txId) return "the deal desk hand-off names no deal — nothing opened (only an accepted offer reaches the deal desk)"
  const ageDays = (now.getTime() - Date.parse(signal.createdAt)) / 86_400_000
  if (Number.isFinite(ageDays) && ageDays > DEAL_DESK_SIGNAL_TTL_DAYS) return expiredSignal(`the deal desk hand-off is ${Math.floor(ageDays)} days old (past ${DEAL_DESK_SIGNAL_TTL_DAYS}) — the deal desk works from the deal's own record now; nothing opened late`)
  const { data: deal, error: dErr } = await ctx.supabase.from("transactions").select("id, contact_id, buyer_contact_id, stage, deleted_at, agent_id, buyer_agent_id")
    .eq("id", txId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (dErr) return null
  const d = deal as { id: string; contact_id: string | null; buyer_contact_id: string | null; stage: string | null; deleted_at: string | null; agent_id: string | null; buyer_agent_id: string | null } | null
  if (!d) return "the deal this hand-off names is not in this brokerage — nothing opened"
  if (signal.contactId && d.contact_id !== signal.contactId && d.buyer_contact_id !== signal.contactId) return "the deal this hand-off names is not this buyer's — nothing opened"
  if (d.deleted_at || !DEAL_DESK_STAGES.includes(String(d.stage))) return expiredSignal(`the deal is no longer under contract (${d.deleted_at ? "removed" : String(d.stage ?? "no stage").toLowerCase().replace(/_/g, " ")}) — the tour context is not filed on a closed, lost or removed deal`)
  // Who takes it: the deal's buyer-side agent, else its agent, else the recap's agent (users.id → agents.id inside the tenant).
  let agentId = d.buyer_agent_id ?? d.agent_id ?? null
  if (!agentId) {
    const scope = (signal.payload?.scope ?? null) as { agentUserId?: unknown } | null
    const agentUserId = typeof scope?.agentUserId === "string" && scope.agentUserId ? scope.agentUserId : null
    if (!agentUserId) return "the deal desk hand-off names no agent and the deal has none on record — nothing opened (the deal desk assigns one)"
    const { data: ag, error: agErr } = await ctx.supabase.from("agents").select("id").eq("user_id", agentUserId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (agErr) return null
    agentId = (ag as { id?: string | null } | null)?.id ?? null
    if (!agentId) return "the deal desk hand-off names a user who is not an agent of this brokerage — nothing opened"
  } else {
    const { data: ag, error: agErr } = await ctx.supabase.from("agents").select("id").eq("id", agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (agErr) return null
    if (!ag) return "the deal's agent is not an agent of this brokerage — nothing opened"
  }
  // ONE pending intake per DEAL (not per tour, not per title): a second tour, a replay or a re-publish finds it.
  const pendingIntakes = () => ctx.supabase.from("tasks").select("id, created_at").eq("brokerage_id", ctx.brokerageId).eq("transaction_id", d.id).eq("source", DEAL_DESK_INTAKE_SOURCE).eq("status", "pending")
  const { data: open, error: openErr } = await pendingIntakes().limit(1)
  if (openErr) return null
  if (Array.isArray(open) && open.length > 0) return "the deal desk intake for this deal is already open — the tour context is not filed twice"
  const homes = (Array.isArray(signal.payload?.homes) ? (signal.payload.homes as unknown[]) : []).filter((h): h is string => typeof h === "string" && h.trim().length > 0)
  const tuning = (Array.isArray(signal.payload?.tuning) ? (signal.payload.tuning as unknown[]) : []).filter((t): t is string => typeof t === "string" && t.trim().length > 0)
  const stageWords = String(d.stage).toLowerCase().replace(/_/g, " ")
  const where = homes.length ? homes.slice(0, 2).join("; ") + (homes.length > 2 ? ` and ${homes.length - 2} more` : "") : null
  const at = now.toISOString()
  const { data: ins, error: insErr } = await ctx.supabase.from("tasks").insert({
    brokerage_id: ctx.brokerageId, transaction_id: d.id, contact_id: signal.contactId, assigned_to_agent_id: agentId,
    title: `Deal desk intake: carry the tour notes into closing${where ? ` (${where})` : ""}`.slice(0, 200),
    description: [
      `The buyer is under contract (${stageWords}). Their tour notes come with the deal so inspection, appraisal and the closing checklist start from what they saw.`,
      where ? `Homes they loved on the tour: ${where}.` : null,
      tuning.length ? `In their own words (fair-housing screened): ${tuning.slice(0, 3).join("; ")}.` : null,
    ].filter(Boolean).join(" ").slice(0, 2000),
    due_date: new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10),
    assignee_type: "agent", source: DEAL_DESK_INTAKE_SOURCE, status: "pending", auto_generated: true, tags: ["deal_desk", "tour_recap"], created_at: at, updated_at: at,
  }).select("id")
  if (insErr || !Array.isArray(ins) || ins.length !== 1) return null
  const mine = (ins[0] as { id: string }).id
  // A concurrent consume may have opened one in the same instant: the OLDEST stands, a later duplicate removes itself (counted).
  const { data: all, error: allErr } = await pendingIntakes().order("created_at", { ascending: true }).order("id", { ascending: true })
  if (!allErr && Array.isArray(all) && all.length > 1 && (all[0] as { id: string }).id !== mine) {
    const { data: gone, error: delErr } = await ctx.supabase.from("tasks").delete().eq("id", mine).eq("brokerage_id", ctx.brokerageId).select("id")
    if (delErr || !Array.isArray(gone) || gone.length !== 1) console.error(`[manager-signals] duplicate deal-desk intake ${mine} NOT removed (${delErr?.message ?? "matched no row"}) — two intakes are open on deal ${d.id}`)
    return "the deal desk intake for this deal was opened by a concurrent run — the tour context is not filed twice"
  }
  return `opened the deal desk intake on the deal (${stageWords}) for its buyer-side agent, with the tour context`
}

/** A lead-desk hand-off older than this EXPIRES (the recap is stale by then; the lead desk works the contact on its own record). */
const LEAD_DESK_SIGNAL_TTL_DAYS = 7

/**
 * THE LEAD DESK'S CONSUMER of an unassigned buyer's tour recap (wave 159, lane QL — at round Z `buyer_recap_lead_desk` was routed to
 * the AI ISA with NO consumer: feed-only, so the recap of a buyer with no agent reached nobody). Leads belong to the BROKERAGE: the
 * recap goes to the HUMAN lead desk (lib/auth/lead-visibility.ts leadDeskRecipientUserIds — the brokerage-wide lead seats; never the
 * AI's own seat, never an agent) as ONE unread bell per seat per buyer, to qualify and place them. The buyer must still be this
 * tenant's and still unassigned (an agent placed meanwhile → nothing to do, said). No seat resolvable → left OPEN (never "told
 * nobody and called it done") until it expires after LEAD_DESK_SIGNAL_TTL_DAYS. A refused read or write leaves it open (retried).
 * WHY THIS IS A DESK BELL AND NOT ONE CHOSEN PERSON (integration, round QZ): selectDecisionActor (lib/kernel/approval-authority.ts)
 * judges a message or a scope; its scope resource cannot carry a buyer with no agent, and it lets a human ISA decide only work
 * assigned to them — so routing this through it today would take the human ISA, whose job this is, OFF the lead desk. Until the
 * selection gains a lead resource judged by the lead rule, every lead-desk seat is belled once and the first to act works it.
 */
async function bellLeadDeskForBuyerRecap(signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }, now: Date = new Date()): Promise<string | null> {
  const contactId = signal.contactId
  if (!contactId) return "the lead desk recap names no buyer — nothing to place"
  const ageDays = (now.getTime() - Date.parse(signal.createdAt)) / 86_400_000
  if (Number.isFinite(ageDays) && ageDays > LEAD_DESK_SIGNAL_TTL_DAYS) return expiredSignal(`the tour recap is ${Math.floor(ageDays)} days old (past ${LEAD_DESK_SIGNAL_TTL_DAYS}) — the lead desk works the buyer from their own record now`)
  const { data: c, error: cErr } = await ctx.supabase.from("contacts").select("id, agent_id, first_name, deleted_at").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (cErr) return null
  const buyer = c as { id: string; agent_id: string | null; first_name: string | null; deleted_at: string | null } | null
  if (!buyer || buyer.deleted_at) return "the buyer is not in this brokerage — nothing placed"
  if (buyer.agent_id) return "the buyer was placed with an agent after the tour — the recap is theirs now; the lead desk has nothing to place"
  const { data: already, error: aErr } = await ctx.supabase.from("notifications").select("id").eq("brokerage_id", ctx.brokerageId).eq("type", "buyer_recap_lead_desk").eq("entity_id", contactId).eq("is_read", false).limit(1)
  if (aErr) return null
  if (Array.isArray(already) && already.length > 0) return "the lead desk already holds this buyer's tour recap — not belled twice"
  const { leadDeskRecipientUserIds } = await import("@/lib/auth/lead-visibility")
  const ids = await leadDeskRecipientUserIds(ctx.supabase as never, ctx.brokerageId, { limit: 10 })
  if (ids.length === 0) return null
  const homes = (Array.isArray(signal.payload?.homes) ? (signal.payload.homes as unknown[]) : []).filter((h): h is string => typeof h === "string" && h.trim().length > 0)
  const who = buyer.first_name?.trim() || "A buyer"
  const rows = ids.map((uid) => ({
    user_id: uid, brokerage_id: ctx.brokerageId, contact_id: contactId, type: "buyer_recap_lead_desk",
    title: `${who} toured homes with no agent assigned`.slice(0, 200),
    body: `${homes.length ? `They rated ${homes.length === 1 ? "one home" : `${homes.length} homes`} highly (${homes.slice(0, 2).join("; ")}${homes.length > 2 ? " and more" : ""}). ` : ""}Qualify them and place them with an agent — leads belong to the brokerage, so no agent sees this recap until you do.`.slice(0, 1000),
    entity_type: "contact", entity_id: contactId, priority: "medium", is_read: false, created_at: now.toISOString(),
  }))
  const { data: ins, error: insErr } = await ctx.supabase.from("notifications").insert(rows).select("id")
  if (insErr || !Array.isArray(ins) || ins.length !== rows.length) return null
  return `belled ${rows.length} lead desk seat${rows.length === 1 ? "" : "s"} to qualify and place the buyer, with the tour recap`
}

/** A signal handler: acts on one signal, returns the action taken (or null to leave open). A returned string that begins with
 *  SIGNAL_EXPIRED_PREFIX marks the signal EXPIRED (with the reason) instead of consumed. */
export type SignalHandler = (signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc; now?: Date }) => Promise<string | null>

/**
 * THE MANAGERS OF ONE RECORD (wave 159, lane 159A4, §7.2). Seven handlers below picked "users of this tenant whose
 * user_type is on a roster, limit(n)" — unordered, blind to offices: one office's broker heard about another office's
 * agent, and the right one could fall past the cut. Each still reads its own role tier (the WHOLE roster now — the cut
 * happens after the scope), and hands it to the ONE record scope (lib/kernel/org-recipients.ts scopeOrgRecipients) with
 * the record the signal is about, so a multi-office tenant's alert reaches that record's office broker and the
 * tenant-wide seats, in a stable order. A refused roster read is logged and notifies nobody. No solo fallback: none of
 * these handlers had one, and a note about one agent must never fan out to the other agents.
 */
async function orgManagersOf(
  ctx: { brokerageId: string; supabase: Svc },
  roster: { data: unknown; error: { message: string } | null },
  record: import("@/lib/kernel/org-recipients").OrgRecipientRecord | null,
  opts: { limit?: number; entity?: { type: string; id: string | null | undefined } } = {},
): Promise<Array<{ id: string }>> {
  if (roster.error) { console.error(`[manager-signals] manager roster unreadable for ${ctx.brokerageId} — nobody notified: ${roster.error.message}`); return [] }
  const { scopeOrgRecipients, orgRecipientRecordForEntity } = await import("@/lib/kernel/org-recipients")
  const rec = record ?? (opts.entity ? await orgRecipientRecordForEntity(ctx.supabase, ctx.brokerageId, opts.entity.type, opts.entity.id) : null)
  const ids = await scopeOrgRecipients(ctx.supabase, ctx.brokerageId, (roster.data ?? []) as Array<{ id: string }>, { record: rec, limit: opts.limit ?? 10 })
  return ids.map((id) => ({ id }))
}
/** The whole roster of one role tier, with the columns the record scope reads (the cut happens after the scope). */
const MANAGER_ROSTER_COLUMNS = "id, user_type, location_id, created_at"
const MANAGER_ROSTER_CAP = 500

/**
 * THE CONTACT REELS' HALF OF THE situational_reel LEARNING LOOP (wave 84E, CLAUDE.md §6).
 *
 * Both contact reels (asset_manager:contact_reel_handoff, the seller-conversion reel) claim
 * their topic under asset_type 'situational_reel' — the same key the autonomous topic videos
 * use (lib/video/topic-video-runner.ts). The ONE writer of the per-persona rows
 * (lib/content-intel/performance-aggregator.ts aggregateTopicVideoPersonaPerformance) joins
 * each claim to the project's persona stamp (video_metadata[TOPIC_VIDEO_PERSONA_KEY]) and
 * skipped every contact reel by name because none carried one. This writes the claim and the
 * stamp in the ONE vocabulary (contact_persona, normalised by lib/video/topic-video.ts
 * topicPersonaOf — the runner's own normaliser) — merged into
 * the existing metadata, tenant-scoped, .select()-ed and COUNTED (§3: a refused or unmatched
 * write resolves). No learning persona → the claim only (the aggregator skips it, honestly).
 * Returns what it did, for the handler's log line.
 */
async function claimSituationalReelTopic(
  ctx: { brokerageId: string; supabase: Svc },
  topicId: string,
  videoProjectId: string,
  learningPersona: string | null,
): Promise<string> {
  const done: string[] = []
  const { error: claimErr } = await ctx.supabase.from("content_topic_uses").insert({
    topic_id: topicId, brokerage_id: ctx.brokerageId,
    asset_type: "situational_reel", asset_id: videoProjectId, used_at: new Date().toISOString(),
  })
  done.push(claimErr ? `topic claim REFUSED (${claimErr.message})` : "topic claimed")
  if (!learningPersona) return [...done, "no contact persona — no learning stamp"].join("; ")

  const { TOPIC_VIDEO_PERSONA_KEY } = await import("@/lib/video/topic-video")
  const { data: proj, error: readErr } = await ctx.supabase.from("ai_video_projects")
    .select("video_metadata").eq("id", videoProjectId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (readErr || !proj) return [...done, `persona stamp skipped (project unreadable: ${readErr?.message ?? "no row in this tenant"})`].join("; ")
  const meta = ((proj as { video_metadata?: Record<string, unknown> | null }).video_metadata ?? {}) as Record<string, unknown>
  const { data: stamped, error: stampErr } = await ctx.supabase.from("ai_video_projects")
    .update({ video_metadata: { ...meta, [TOPIC_VIDEO_PERSONA_KEY]: learningPersona } })
    .eq("id", videoProjectId).eq("brokerage_id", ctx.brokerageId)
    .select("id")
  if (stampErr) return [...done, `persona stamp REFUSED (${stampErr.message})`].join("; ")
  if (!stamped || stamped.length === 0) return [...done, "persona stamp matched 0 rows"].join("; ")
  return [...done, `learning persona '${learningPersona}' stamped`].join("; ")
}

/** Resolve a users.id to notify for a contact — the contact's assigned agent. Best-effort. */
async function resolveLoanAgentUser(supabase: Svc, contactId: string): Promise<string | null> {
  const { data: c } = await supabase.from("contacts").select("agent_id").eq("id", contactId).maybeSingle()
  const agentId = (c as any)?.agent_id
  if (!agentId) return null
  const { data: a } = await supabase.from("agents").select("user_id").eq("id", agentId).maybeSingle()
  return (a as any)?.user_id ?? null
}

/**
 * The AI ISA PICKS UP an acute recovery call hand-off (re-list / post-rejection regroup /
 * stale-financing) routed from the Listing Concierge or Shopping Agent. It engages the
 * contact through the CANONICAL consent-aware entry (initiateAIISAContactEngagement — the
 * same gated path the ghost + no-show crons use), so TCPA/DNC/channel rules + de-confliction
 * all apply; the gated seller/buyer message the routing manager proposed is the safety net.
 * Returns a descriptive action (the ISA evaluated it) — never an autonomous ungated send.
 */
async function isaPickUpRecoveryCall(signal: ManagerSignal, _ctx: { brokerageId: string; supabase: Svc }, label: string): Promise<string | null> {
  const contactId = signal.entityId ?? signal.contactId
  if (!contactId) return null
  try {
    const { initiateAIISAContactEngagement } = await import("@/app/actions/ai-isa/initiate-contact-engagement")
    // Lane 86E: the manager tick has no session — it PRESENTS the internal secret.
    const res = (await initiateAIISAContactEngagement(contactId, undefined, { internalSecret: process.env.CRON_SECRET })) as { success?: boolean; channel?: string; reason?: string; skipped_reason?: string }
    return res?.success
      ? `AI ISA picked up the ${label} — consent-gated outreach placed (${res.channel ?? "best channel"})`
      : `AI ISA evaluated the ${label} but held off (${res?.reason ?? res?.skipped_reason ?? "consent/cadence gate"}); the gated message covers it`
  } catch (e) {
    console.error(`[manager-signals] isaPickUpRecoveryCall (${label}) failed:`, e)
    return null
  }
}

/**
 * routeSavedHomeNudge — the ONE router every saved-home-change source uses. The Shopping Agent
 * (demand side) decides; it DELEGATES correctly per the nudge's emotion: avatar-worthy moments
 * (price drop / back on market / coming-soon first-look) → the ASSET MANAGER creates a personal
 * avatar reel (the Campaign Orchestrator sends it on completion); lower-emotion changes → the
 * CAMPAIGN ORCHESTRATOR sends a personal text nudge directly. Shopping decides → Asset creates →
 * Campaign sends — managers working together, the ISA never makes the video itself.
 */
export async function routeSavedHomeNudge(
  ctx: { brokerageId: string; supabase: ReturnType<typeof createServiceClient> },
  params: { contactId: string; nudgeKind: string; listingId?: string | null; propertyAddress?: string | null },
): Promise<boolean> {
  const { classifySavedHomeNudge } = await import("@/lib/ai-isa/saved-home-nudge")
  const nudge = classifySavedHomeNudge(params.nudgeKind)
  if (!nudge || !params.contactId) return false
  // WAVE 149 (lane 149C, C29): the classifier PROPOSES; the arbiter decides reel / written note / the agent / a bounded hold
  // (decideSavedHomeNudge — the classifier's pick is the fallback, so an outage keeps the old routing).
  const { decideSavedHomeNudge } = await import("@/lib/ai-isa/saved-home-nudge")
  const { data: who, error: whoErr } = await ctx.supabase.from("contacts").select("agent_id, last_contacted_at").eq("id", params.contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (whoErr) console.warn(`[routeSavedHomeNudge] contact read refused (${whoErr.message}) — the arbiter decides without it`)
  const person = (who ?? null) as { agent_id?: string | null; last_contacted_at?: string | null } | null
  const lastTouch = person?.last_contacted_at ? Date.parse(person.last_contacted_at) : NaN
  const decided = await decideSavedHomeNudge(ctx.supabase, {
    brokerageId: ctx.brokerageId, contactId: params.contactId, nudge, hasAssignedAgent: !!person?.agent_id,
    hoursSinceAnyTouch: Number.isFinite(lastTouch) ? Math.max(0, Math.round((Date.now() - lastTouch) / 3_600_000)) : null,
  })
  if (decided.route === "hold") return false
  return deliverSavedHomeNudgeDecision(ctx, { contactId: params.contactId, listingId: params.listingId ?? null, propertyAddress: params.propertyAddress ?? null, agentId: person?.agent_id ?? null }, nudge, decided)
}

/**
 * WAVE 151 (lane 151J): the DELIVERY half of routeSavedHomeNudge, factored out so the saved-home WATCH
 * (lib/property-alerts/saved-home-watch.ts — the diff-based alert path for homes saved from RentCast, a pasted link or
 * the tenant's own board) can ask the arbiter itself (decideSavedHomeNudge, with an injectable decision in proofs — a
 * HOLD must be visible to it, because a held change is re-asked on the next sweep instead of being forgotten) and then
 * hand the decided route to this ONE delegation. Byte-identical to what routeSavedHomeNudge did inline: the agent →
 * routeToAgent's activity; an avatar-worthy moment → the Asset Manager; anything else → the Campaign Orchestrator's
 * gated personal note. A `hold` delivers nothing (false). Never a second router.
 */
export async function deliverSavedHomeNudgeDecision(
  ctx: { brokerageId: string; supabase: ReturnType<typeof createServiceClient> },
  params: { contactId: string; listingId?: string | null; propertyAddress?: string | null; agentId?: string | null },
  nudge: import("@/lib/ai-isa/saved-home-nudge").SavedHomeNudge,
  decided: { route: import("@/lib/ai-isa/saved-home-nudge").SavedHomeNudgeRoute; rationale: string },
): Promise<boolean> {
  if (decided.route === "hold") return false
  if (decided.route === "agent") {
    const { routeToAgent } = await import("@/lib/ai-isa/followup-arbiter")
    return routeToAgent(ctx.supabase, {
      brokerageId: ctx.brokerageId, contactId: params.contactId, agentId: params.agentId ?? null, now: new Date(),
      title: `A home your buyer saved changed — ${nudge.headline}`,
      description: `${params.propertyAddress ?? "A saved home"}: ${nudge.kind.replace(/_/g, " ")}. The AI follow-up judged this needs your personal touch. Why: ${decided.rationale}`,
    })
  }
  const reel = decided.route === "avatar_reel"
  const toManager = reel ? "asset_manager" : "campaign_orchestrator"
  const signalType = reel ? "saved_home_reel_handoff" : "saved_home_message"
  const res = await publishManagerSignal({
    brokerageId: ctx.brokerageId, fromManager: "shopping_agent", toManager, signalType,
    message: `${params.propertyAddress ?? "A saved home"} — personal ${nudge.kind} nudge for a buyer who saved it.`,
    entityType: "contact", entityId: params.contactId, contactId: params.contactId,
    payload: { nudge_kind: nudge.kind, listing_id: params.listingId ?? null, property_address: params.propertyAddress ?? null },
  }, ctx.supabase)
  return res.ok
}

/**
 * nudgeSaversOfListing — the ONE saver fan-out (2026-09-07). Every buyer who SAVED the listing
 * (saved_properties, not dismissed) gets one routeSavedHomeNudge; the bus dedupes per open
 * (contact, type). This body lived TWICE in this file (the listing_back_on_market and
 * price_reduced handlers, identical but for the kind) and a THIRD time as
 * lib/ai-isa/saved-home-signals.ts:publishSavedHomeSignals, written before the survivor was
 * found — merged here (§1.1), the duplicates deleted. The kernel event reactor calls this
 * directly for the kinds no bus signal carries (under_contract / coming_soon / open_house):
 * a 1:1 gated nudge to a self-declared follower is not marketing spend.
 *
 * The read is destructured and its error READ: supabase-js resolves a refusal, and "nobody
 * saved it" must never be the reading of a refused query.
 */
export async function nudgeSaversOfListing(
  ctx: { brokerageId: string; supabase: ReturnType<typeof createServiceClient> },
  params: { listingId: string; nudgeKind: string; limit?: number },
): Promise<{ savers: number; proposed: number; refused?: string }> {
  const { data, error } = await ctx.supabase
    .from("saved_properties")
    .select("contact_id, property_address")
    .eq("brokerage_id", ctx.brokerageId).eq("listing_id", params.listingId)
    .eq("dismissed", false).not("contact_id", "is", null)
    .limit(params.limit ?? 50)
  if (error) {
    console.error("[manager-signals] saved_properties read refused:", error.message)
    return { savers: 0, proposed: 0, refused: error.message }
  }
  const seen = new Set<string>()
  const rows = ((data ?? []) as Array<{ contact_id: string | null; property_address: string | null }>)
    .filter((r): r is { contact_id: string; property_address: string | null } => !!r.contact_id && !seen.has(r.contact_id) && !!seen.add(r.contact_id))
  let proposed = 0
  for (const r of rows) {
    const q = await routeSavedHomeNudge(ctx, {
      contactId: r.contact_id, nudgeKind: params.nudgeKind,
      listingId: params.listingId, propertyAddress: r.property_address ?? null,
    })
    if (q) proposed += 1
  }
  return { savers: rows.length, proposed }
}

/** AUTONOMOUS REPURPOSE trigger: when a BROADCAST reel is being distributed, hand it to the
 *  Asset Manager to cut platform shorts (managed, on the bus). Idempotent per source video via
 *  the bus dedupe. Only fires for broadcast, non-1:1, non-variant reels. */
async function maybePublishRepurposeHandoff(videoProjectId: string, ctx: { brokerageId: string; supabase: Svc }): Promise<void> {
  const { data: v } = await ctx.supabase
    .from("ai_video_projects")
    .select("id, video_metadata")
    .eq("id", videoProjectId)
    .maybeSingle()
  if (!v) return
  const meta = ((v as { video_metadata?: Record<string, unknown> }).video_metadata ?? {}) as Record<string, any>
  const { isRepurposableVideo } = await import("@/lib/video/repurpose-planner")
  if (!isRepurposableVideo({ directorKey: meta.director_key ?? null, targetChannels: (meta.target_channels ?? []) as string[], audience: meta.audience ?? null })) return
  await publishManagerSignal({
    brokerageId: ctx.brokerageId,
    fromManager: "campaign_orchestrator",
    toManager: "asset_manager",
    signalType: "repurpose_shorts_handoff",
    message: "A broadcast reel is live — cut platform shorts from it",
    entityType: "video_project",
    entityId: videoProjectId,
  }, ctx.supabase)
}

/**
 * Shared body for shopping_agent:isa_appointment_scheduled / listing_concierge:
 * isa_appointment_scheduled (wave 47) — AI ISA booked an appointment through the GENERAL
 * booking path (lib/ai-isa/appointment-scheduler.ts), routed by contact side. Only acts
 * once the entity is a real CONTACT (a lead has no portal thread to message into yet);
 * a lead-side booking is left for the concierge to pick up once it converts.
 */
async function proposeIsaAppointmentPrep(
  signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }, agentKind: "shopping_agent" | "listing_concierge",
): Promise<string | null> {
  if (signal.entityType !== "contact" || !signal.entityId) {
    return "appointment booked for a lead — prep follow-up applies once they convert to a contact"
  }
  const contactId = signal.entityId
  const audience: "seller" | "buyer" = agentKind === "listing_concierge" ? "seller" : "buyer"
  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  const res = await proposeClientMessage({
    brokerageId: ctx.brokerageId, agentKind, entityType: "contact",
    entityId: contactId, recipientContactId: contactId, audience,
    subject: "Looking forward to our appointment",
    body: "Great news — your appointment is booked! I'll get everything ready ahead of time — reply here with anything you'd like me to cover.",
    rationale: `AI ISA scheduled an appointment (signal ${signal.signalType}) — prep follow-up.`,
    channel: "portal",
  }, ctx.supabase)
  return res.ok ? `proposed appointment prep follow-up (gate message ${res.id})` : null
}

/**
 * Shared body for listing_concierge:ai_isa_handoff_to_agent / shopping_agent:
 * ai_isa_handoff_to_agent (wave 49) — AI ISA handed a qualified contact off to a human
 * agent from the handoff queue (app/actions/ai-isa/claim-handoff.ts), routed by the
 * contact's side (the event-reactor already resolved contact_type before publishing —
 * this handler only proposes the deliverable, it does not re-decide the route). Owner
 * ruling: the receiving manager proposes the FIRST agent-side touch through the SAME
 * gated proposeClientMessage path every other agent-facing first-touch in this file uses
 * (mirrors proposeIsaAppointmentPrep above).
 */
async function proposeAgentHandoffFirstTouch(
  signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }, agentKind: "shopping_agent" | "listing_concierge",
): Promise<string | null> {
  const contactId = signal.contactId ?? (signal.entityType === "contact" ? signal.entityId : null)
  if (!contactId) return null
  const { data: contact } = await ctx.supabase.from("contacts").select("first_name")
    .eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  const firstName = (contact as { first_name?: string | null } | null)?.first_name || "there"
  const audience: "seller" | "buyer" = agentKind === "listing_concierge" ? "seller" : "buyer"
  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  const res = await proposeClientMessage({
    brokerageId: ctx.brokerageId, agentKind, entityType: "contact",
    entityId: contactId, recipientContactId: contactId, audience,
    subject: `Great to connect, ${firstName}!`,
    body: `Hi ${firstName} — I'm taking it from here and looking forward to helping you with your next step. I'll be in touch shortly.`,
    rationale: `AI ISA handed off a qualified ${audience} contact from the handoff queue — the agent-side first touch.`,
    channel: "portal",
  }, ctx.supabase)
  return res.ok ? `proposed the agent-side first touch to the newly-handed-off contact (gate message ${res.id})` : null
}

/** Shared body for listing_concierge:isa_outreach_paused / shopping_agent:isa_outreach_paused
 *  (wave 50, D-terdecies) — AI ISA's nurture paused because the contact is now under contract;
 *  the side-appropriate agent (resolved by contacts.agent_id) picks up direct communication. */
async function proposeOutreachPausedNotice(signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }): Promise<string | null> {
  const contactId = signal.contactId ?? signal.entityId
  if (!contactId) return null
  const userId = await resolveLoanAgentUser(ctx.supabase, contactId)
  if (!userId) return "ISA outreach paused but the contact's agent could not be resolved"
  const { error } = await ctx.supabase.from("notifications").insert({
    user_id: userId, brokerage_id: ctx.brokerageId, type: "isa_outreach_paused",
    title: "AI ISA nurture paused",
    body: "Your contact is now under contract, so AI ISA nurture paused — pick up direct communication from here.",
    entity_type: "contact", entity_id: contactId, priority: "medium", is_read: false,
  })
  return error ? null : "notified the assigned agent that ISA nurture paused (under contract)"
}

/**
 * Lane 74B — the AI ISA qualification playbook's follow-up handlers. Each
 * tool in lib/ai-isa/customer-context-tools.ts already made the durable
 * write (activities/leads.next_followup_at/property_alerts) AND notified
 * the assigned agent directly; these SIGNAL_HANDLERS entries are the
 * autonomous MANAGER-level pickup beside that immediate notice — a proposed
 * gated client confirmation (never auto-sent), or for criteria capture,
 * running the free matcher NOW instead of waiting for the next cron pass.
 */
async function proposeQualificationConfirmation(
  signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc },
  agentKind: "shopping_agent" | "listing_concierge", subject: string, body: string, rationale: string,
): Promise<string | null> {
  if (!signal.contactId) return "no contact linked yet — nothing to confirm to (lead-stage thread)"
  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
  const res = await proposeClientMessage({
    brokerageId: ctx.brokerageId, agentKind, entityType: "contact",
    entityId: signal.contactId, recipientContactId: signal.contactId, audience: "buyer",
    subject, body, rationale, channel: "portal",
  }, ctx.supabase)
  return res.ok ? `proposed a gated confirmation message (${res.id})` : null
}

/** The registered conversations — to_manager:signal_type → handler. Handlers act by
 *  proposing GOVERNED deliverables (the gate), never autonomous sends. */
/**
 * WAVE 144 (lane 144Z): the ONE bridge from a life-change bus signal to the ONE responder (lib/ai-isa/followup-arbiter.ts
 * respondToLifeChangeSignal). The subject is the signal's contact (entity or contact column) — tenant-pinned by the responder's own
 * brokerage-scoped reads; the brokerage is the inbox's, never the payload's. Returns the inbox's action string (a refusal included).
 */
async function answerLifeChangeSignal(
  signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }, signalType: string, source: string, detail: Record<string, unknown> = {},
): Promise<string | null> {
  const contactId = signal.contactId ?? (signal.entityType === "contact" ? signal.entityId : null)
  if (!contactId) return null
  const { respondToLifeChangeSignal } = await import("@/lib/ai-isa/followup-arbiter")
  const payload = (signal.payload ?? {}) as Record<string, unknown>
  const r = await respondToLifeChangeSignal(ctx.supabase, {
    brokerageId: ctx.brokerageId,
    subject: { type: "contact", id: contactId },
    signalType, source,
    detail: { ...detail, transaction_id: payload.transaction_id ?? null, quarter: payload.quarter ?? null, manager_signal_id: signal.id },
  })
  return r.action === "refused" ? `life-change signal not answered: ${r.reason}` : `life-change ${signalType} answered (${r.action}${r.subjectClass ? `, ${r.subjectClass}` : ""})`
}

/**
 * WAVE 147 (lane 147Z — lane 147A Outside-lane 2; owner ruling 1, contracts C8 + C14). The AI ISA ACTS on a consented intake:
 * an identifiable person submitted a form WITH the consent box and went in as a CONTACT (lib/contact-pipeline/contact-capture.ts
 * completeConsentedIntake publishes this line). The ISA answers on the RECORD, not a timetable:
 *   1. the consent record is read (consentScopeFor → answerConsentQuestion) — may we text / call / email about their real-estate
 *      needs? — and those answers ride the resolution (evidence, never re-derived from the payload);
 *   2. the contact is handed to the follow-up arbiter NOW through the ONE governed engagement (engageContact — NBA hard stops,
 *      the planner, the arbiter, the consent-gated dispatch). The welcome already went (captureContact's ensureClientWelcome),
 *      so the planner's fatigue window normally HOLDS the next touch and the hold is the recorded decision — never a second
 *      hello stacked on the welcome;
 *   3. ONE C14 completion is opened and evidenced in the same call (trackManagerDecision): a person's answer waits on that
 *      person's task; every other answer closes on the decision.
 * Idempotent per intake (the completion keys on the intake's own idempotency key; the bus dedupes the open line).
 * `deps` are the proofs' seams (scripts/consented-intake-guard.ts drives this handler on an in-memory client).
 */
export async function answerConsentedIntake(
  signal: ManagerSignal,
  ctx: { brokerageId: string; supabase: Svc },
  deps: { engage?: (p: { contactId: string; brokerageId: string; reason: "brokerage_rule" }) => Promise<{ success: boolean; channel?: string; reason?: string }> } = {},
): Promise<string | null> {
  const contactId = signal.contactId ?? (signal.entityType === "contact" ? signal.entityId : null)
  if (!contactId) return null
  const payload = (signal.payload ?? {}) as { idempotency_key?: unknown; intake_channel?: unknown; purposes?: unknown }
  const { consentScopeFor, answerConsentQuestion } = await import("@/lib/kernel/compliance/require-contact-consent")
  const scope = await consentScopeFor(ctx.supabase as never, { brokerageId: ctx.brokerageId, contactId })
  if (scope.error) return `consented intake not answered: the consent record could not be read (${scope.error}) — nothing assumed, nothing sent`
  const ask = (channel: "sms" | "voice" | "email") => answerConsentQuestion(scope, { channel, purpose: "real_estate_services" })
  const answers = { sms: ask("sms"), voice: ask("voice"), email: ask("email") }
  const consentLine = (Object.entries(answers) as Array<[string, { allowed: boolean; basis: string }]>).map(([c, a]) => `${c} ${a.allowed ? "yes" : `no (${a.basis})`}`).join(", ")
  const engage = deps.engage ?? (async (p) => (await import("@/app/actions/ai-isa/engage-contact")).engageContact(p))
  let r: { success: boolean; channel?: string; reason?: string }
  try {
    r = await engage({ contactId, brokerageId: ctx.brokerageId, reason: "brokerage_rule" })
  } catch (e) {
    r = { success: false, reason: `engagement threw: ${e instanceof Error ? e.message : String(e)}` }
  }
  const toPerson = !r.success && /^experience:agent_intervention:/.test(String(r.reason ?? ""))
  const decision = r.success ? `the ISA engaged on ${r.channel ?? "its chosen channel"}` : toPerson ? "the arbiter handed them to a person (the agent's task)" : `the governed path held the next touch (${r.reason ?? "no reason given"})`
  const intakeKey = typeof payload.idempotency_key === "string" && payload.idempotency_key ? payload.idempotency_key : signal.id
  try {
    const { trackManagerDecision } = await import("@/lib/kernel/completion-tracking")
    const t = await trackManagerDecision(ctx.supabase, {
      brokerageId: ctx.brokerageId, ownerManager: "ai_isa", subject: { type: "contact", id: contactId }, sourceRef: `consented_intake:${contactId}:${intakeKey}`,
      what: `Decide the next step for a consented new contact (${String(payload.intake_channel ?? "form")})`,
      decision: { outcome: `${decision}; consent on record: ${consentLine}`, source: "manager_signals:ai_isa:contact_consented_intake", ledgerRef: signal.id },
      next: toPerson ? { kind: "human", contactId } : { kind: "none" },
      context: { manager_signal_id: signal.id, intake_key: intakeKey },
    })
    if (!t.ok) console.warn(`[manager-signals] consented-intake completion not tracked for ${contactId}: ${t.reason}`)
  } catch (e) {
    console.warn(`[manager-signals] consented-intake completion tracking threw: ${e instanceof Error ? e.message : String(e)}`)
  }
  return `consented intake answered on the record (${consentLine}) — ${decision}`
}

export const SIGNAL_HANDLERS: Record<string, SignalHandler> = {
  // WAVE 147 (lane 147Z — lane 147A Outside-lane 2): Data Steward → AI ISA — the consented intake is ACTED on (it was feed-only).
  "ai_isa:contact_consented_intake": (signal, ctx) => answerConsentedIntake(signal, ctx),
  // ── Wave 141B — IMMEDIATE OPERATIONS: `<owner>:operation_failure_escalated` for every registered owning
  //    manager (tenant creation, user creation, invitation, seat provisioning, brokerage transfer, website,
  //    provider / transaction-provider connection, billing activation, phone/A2P). The handler RE-VERIFIES the
  //    operation's readiness keys with repair (self-healing engine) or hands it to a human with the evidence.
  //    Derived from IMMEDIATE_OPERATION_CONSUMERS so the owner map and the inbox can never drift (§6). ──
  ...Object.fromEntries(IMMEDIATE_OPERATION_CONSUMERS.map((m) => [`${m}:${OPERATION_SIGNAL_TYPE}`, (signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }) => handleOperationFailureEscalated(signal, ctx)])),
  // ── Wave 142G — SUPPORT AI TRIAGE: `<owner>:support_ticket_triaged` for every registered owner the triage can
  //    route to (TRIAGE_OWNER_BY_CATEGORY). The handler is the VERIFICATION step: it re-reads the ticket on its
  //    tenant and closes the watch when a person has replied or the ticket resolved; a breached SLA belongs to the
  //    SLA sweep; an unanswered open ticket stays open on the feed as the owner's item. Derived from
  //    SUPPORT_TRIAGE_CONSUMERS so the owner map and the inbox can never drift (§6). ──
  ...Object.fromEntries(SUPPORT_TRIAGE_CONSUMERS.map((m) => [`${m}:${SUPPORT_TRIAGE_SIGNAL_TYPE}`, (signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc }) => handleSupportTicketTriaged(signal, ctx)])),
  // Wave 146 (146Z on lane 146D's Outside-lane 3) — campaign_orchestrator → AI ISA: a lead-magnet promise is undelivered.
  // The ARBITER'S ANSWER runs where the promise is raised — the promised-deliverable sweep (lib/lead-magnets/promised-
  // deliverables.ts sweepUndeliveredPromises → followup-arbiter respondToPromisedDeliverable, contract C4 passed in) — so this
  // module never imports C4's delivery stack (manager-signals is page-reachable; lane 146B measured +10 modules → over the
  // proxy-graph budget). This handler is the VERIFICATION step, as the support-triage handler is: it re-reads THE promise on
  // its own tenant and records what the arbiter's answer left (delivered / a person's to deliver / still retrying). A refused
  // read leaves the signal open (null) for the next pass — "nobody checked" is never recorded as handled.
  "ai_isa:lead_magnet_promise_undelivered": async (signal, ctx) => {
    const payload = (signal.payload ?? {}) as Record<string, unknown>
    const promiseId = typeof payload.promise_id === "string" ? payload.promise_id : signal.entityType === "lead_magnet_promise" ? signal.entityId : null
    if (!promiseId) return "no promise id on the signal — nothing to verify"
    const { data, error } = await ctx.supabase.from("lead_magnet_promises")
      .select("id, status, delivered_via, attempts, last_error, fulfilment").eq("id", promiseId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (error) { console.error(`[manager-signals] lead_magnet_promise_undelivered verification read refused: ${error.message}`); return null }
    const p = data as { status?: string; delivered_via?: string | null; attempts?: number | null; last_error?: string | null; fulfilment?: string | null } | null
    if (!p) return `promise ${promiseId} is not in this brokerage — nothing to verify`
    if (p.status === "delivered") return `promise ${promiseId} delivered (${p.delivered_via ?? "unknown channel"}) — verified`
    if (p.status === "awaiting_human" || p.status === "failed" || p.fulfilment === "human") return `promise ${promiseId} is a person's to deliver (${p.status}) — the arbiter's task is with the agent`
    return `promise ${promiseId} still ${p.status} after ${p.attempts ?? 0} attempt(s) — the promised-deliverable sweep keeps retrying${p.last_error ? ` (${p.last_error.slice(0, 120)})` : ""}`
  },
  // AI ISA → Shopping Agent: a qualified person asked for a later callback.
  "shopping_agent:qualification_call_requested": (signal, ctx) => proposeQualificationConfirmation(
    signal, ctx, "shopping_agent",
    "We'll call you back",
    "Thanks for chatting! I've got you down for a callback — talk soon.",
    `AI qualification scheduled a callback (signal ${signal.signalType}: ${signal.message}).`,
  ),
  // AI ISA → Shopping Agent: buyer/renter criteria captured — seed matches NOW
  // (the free matcher, lib/buyer-search/market-watch.ts) instead of waiting
  // for the next scheduled cron pass, so the standing alert has something to
  // show on its very first run.
  "shopping_agent:qualification_criteria_captured": async (signal, ctx) => {
    if (!signal.contactId) return "no contact linked yet — criteria alert stays lead-stage until conversion"
    try {
      const { runMarketWatchForBuyer } = await import("@/lib/buyer-search/market-watch")
      const r = await runMarketWatchForBuyer(ctx.supabase, ctx.brokerageId, signal.contactId)
      return r.reason ? `market watch ran (${r.reason})` : `market watch ran now — ${r.matched} matched (${r.newMatches} new)`
    } catch (e) {
      console.error("[manager-signals] qualification_criteria_captured market watch failed:", e)
      return null
    }
  },
  // AI ISA → Listing Concierge: a seller's home-value address was recorded +
  // a discuss-it callback booked. NEVER a dollar figure here (owner ruling,
  // wave 75 verbatim: "never give the person a value over the conversation
  // since that is what the agent will speak about once they talk") —
  // lib/ai-isa/customer-context-tools.ts::buildScheduleHomeValueReviewTool no
  // longer publishes an avmValue on this signal's payload (it never runs the
  // AVM at all now), so this handler has nothing to quote even if it wanted to.
  "listing_concierge:qualification_valuation_handoff": (signal, ctx) => {
    const address = (signal.payload?.propertyAddress as string | undefined) ?? "your property"
    return proposeQualificationConfirmation(
      signal, ctx, "listing_concierge",
      "Your home value review",
      `Thanks for sharing ${address} — your agent will call to go over its value in detail.`,
      `AI qualification recorded a home-value address and booked a callback (signal ${signal.signalType}: ${signal.message}).`,
    )
  },
  // RETIRED handler — kept so a stray legacy row already on the bus (status
  // 'open' before this deploy) still gets a real disposition instead of a
  // silent no-op. No live path publishes this signal any more; see the
  // tombstone at lib/kernel/signal-registry.ts.
  "listing_concierge:qualification_appointment_handoff": (signal, ctx) => proposeQualificationConfirmation(
    signal, ctx, "listing_concierge",
    "Looking forward to meeting",
    "Great — I've passed this along and your agent will reach out to confirm a time. No obligation, just a conversation.",
    `AI qualification booked a listing appointment, pending agent confirmation (signal ${signal.signalType}: ${signal.message}).`,
  ),
  // AI ISA → Listing Concierge (wave 75C): a listing appointment was booked
  // LIVE on the agent's connected calendar (tentative hold, ≥7 days out) and
  // is pending the agent's one-click confirmation. The client-facing
  // confirmation names the property; the agent's own confirm happens through
  // the existing action-queue rail (dispositionPortalEventAction "execute"),
  // not through this handler.
  "listing_concierge:listing_appointment_pending_confirmation": (signal, ctx) => {
    const address = (signal.payload?.propertyAddress as string | undefined) ?? "the property"
    return proposeQualificationConfirmation(
      signal, ctx, "listing_concierge",
      "Your listing appointment",
      `Thanks — we've found a time to visit ${address}. Your agent is confirming it now and you'll get a calendar invite once it's locked in.`,
      `AI ISA booked a tentative listing appointment (signal ${signal.signalType}: ${signal.message}).`,
    )
  },
  // Listing Concierge → AI ISA: an expired/withdrawn listing's ACUTE re-list call.
  "ai_isa:relist_recovery": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "re-list recovery call"),
  // Shopping Agent → AI ISA: a rejected-offer same-day regroup call.
  "ai_isa:offer_rejection_recovery": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "post-rejection regroup call"),
  // Data Steward → AI ISA: an appointment NO-SHOW. The no-show autopilot already proposes the
  // gated re-book MESSAGE; the ISA additionally picks up a warm re-book CALL so the moment is
  // not lost to a text nobody answers (wave 46 — the signal was feed-only until then).
  "ai_isa:appointment_no_show": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "no-show re-book call"),
  // Shopping Agent → AI ISA: a stale/expired pre-approval re-qualification call.
  "ai_isa:stale_preapproval_reengage": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "financing re-qualification call"),
  // Campaign Orchestrator → AI ISA: a contact keeps opening/clicking our email (wave 72A) — the
  // ISA picks up a consent-gated follow-up on the CONTACT; this never touches the raw-lead path.
  "ai_isa:contact_email_reengage": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "renewed email-engagement follow-up"),
  // Shopping Agent → AI ISA: a renter contact crossed the graduation tenure bar (lane 74D) — a
  // buy-vs-renew follow-up on the CONTACT, never the raw-lead path.
  "ai_isa:contact_rental_graduation_reengage": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "renter-to-buyer graduation follow-up"),
  // Campaign Orchestrator → AI ISA: a matched-contact reviewer asked a real-estate question in a
  // public review/comment (lane 74D) — a renewed-intent follow-up on the CONTACT.
  "ai_isa:contact_review_intent_reengage": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "review-intent follow-up"),
  // Shopping Agent → AI ISA: a fresh listing matches a saved buyer — a reverse-prospecting call.
  "ai_isa:reverse_prospecting_call_candidate": (signal, ctx) => isaPickUpRecoveryCall(signal, ctx, "reverse-prospecting call (a new listing fits this buyer)"),
  // Listing Concierge → AI ISA: hot, unrepresented buyer leads from an open house. The ISA PICKS
  // THEM UP and qualifies each via the canonical consent-gated engagement — the seller-event →
  // buyer-pipeline bridge, instead of the leads dying as a dashboard count.
  "ai_isa:open_house_lead_handoff": async (signal, ctx) => {
    const leads = (signal.payload?.leads as Array<{ contactId?: string | null; name?: string | null }> | undefined) ?? []
    const withContact = leads.filter((l) => l.contactId)
    if (withContact.length === 0) {
      return leads.length > 0 ? `received ${leads.length} hot open-house buyer(s); none are contacts yet — left for conversion` : null
    }
    const { initiateAIISAContactEngagement } = await import("@/app/actions/ai-isa/initiate-contact-engagement")
    let engaged = 0
    for (const l of withContact) {
      try { const r = (await initiateAIISAContactEngagement(l.contactId as string, undefined, { internalSecret: process.env.CRON_SECRET })) as { success?: boolean }; if (r?.success) engaged += 1 }
      catch (e) { console.error("[manager-signals] open_house qualify failed:", e) }
    }
    return `AI ISA picked up ${withContact.length} hot open-house buyer(s) to qualify (${engaged} engaged now, rest consent/cadence-gated)`
  },
  // AI ISA → concierge: a dial-batch call booked an appointment. The concierge proposes
  // the prep follow-up to the client through the gate.
  "shopping_agent:isa_call_appointment": async (signal, ctx) => {
    if (!signal.contactId) return null
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "shopping_agent", entityType: "contact",
      entityId: signal.contactId, recipientContactId: signal.contactId, audience: "buyer",
      subject: "Looking forward to our appointment",
      body: "Great speaking with you! Ahead of our appointment I'll pull together homes matched to what you described — reply here with anything you'd like me to include.",
      rationale: `AI ISA booked an appointment on a dial-batch call — prep follow-up (signal ${signal.signalType}).`,
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed buyer prep follow-up (gate message ${res.id})` : null
  },
  // Deal Coordinator → Sphere: a deal closed — the client crossed into LIFETIME territory.
  // The Sphere proposes the lifetime welcome to the client through the gate.
  "sphere_of_influence:deal_closed": async (signal, ctx) => {
    if (!signal.contactId) return null
    // Brand-voiced via the gateway (them-first, Fair-Housing redrafted), canned line as the floor.
    const { generateClientMessage } = await import("@/lib/agents/generate-client-message")
    const welcome = await generateClientMessage({
      brokerageId: ctx.brokerageId, audience: "buyer",
      purpose: "Warmly congratulate a client on their closing and welcome them into lifetime / past-client status — you're now their ongoing home resource (annual value updates, trusted vendors whenever something needs fixing, a real person to call before any move). Then GENTLY invite them, if they'd like, to share a quick testimonial in their portal — a few words or a short video — about their experience. Genuine, celebratory, absolutely no pressure.",
      fallback: {
        subject: "Congratulations — and welcome to the family",
        body: "Congratulations on your closing! From here on I'm your home's ongoing resource — annual value updates, trusted vendors whenever something needs fixing, and a real person to call before any move. And if you ever feel like it, you can share a few words or a short video about your experience right in your portal — it would mean the world. Welcome to the family.",
      },
    })
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "sphere_of_influence", entityType: "contact",
      entityId: signal.contactId, recipientContactId: signal.contactId, audience: "buyer",
      subject: welcome.subject,
      body: welcome.body,
      rationale: `Deal closed (${signal.message}) — Sphere lifetime welcome (signal ${signal.signalType}).`,
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed lifetime welcome (gate message ${res.id})` : null
  },
  // Asset Manager → Campaign Orchestrator: a published landing page AI search persistently never cites.
  // The Orchestrator proposes a ONE-TAP gated regenerate_faq action (rebuild the FAQ + schema.org block
  // from fresh demand topics). Deduped so a re-fired gap signal never stacks duplicate proposals.
  // Recruiting Manager → Campaign Orchestrator: an agent EARNED a certification. Propose a GATED
  // social-proof post celebrating it (nothing auto-publishes). Idempotent per cert award (post_brief
  // carries the certId). The agent name is sanitized before it enters client-facing copy.
  "campaign_orchestrator:certification_issued": async (signal, ctx) => {
    const certId = signal.entityId
    const agentRowId = (signal.payload?.agentId as string | undefined) ?? null
    const certName = (signal.payload?.certName as string | undefined) ?? null
    if (!certId || !agentRowId || !certName) return null

    const brief = `CERTIFICATION SOCIAL PROOF — cert:${certId}`
    const prior = await postBriefStartsWith(ctx.supabase, ctx.brokerageId, agentRowId, brief)
    if (prior === null) return null // the history could not be read: propose nothing rather than a duplicate
    if (prior) return "cert social-proof post already proposed"

    // Agent display name via agents.user_id → users, sanitized for client-facing copy.
    const { sanitizeProperNoun } = await import("@/lib/compliance/client-text-guard")
    let name = "our agent"
    const { data: ag } = await ctx.supabase.from("agents").select("user_id").eq("id", agentRowId).maybeSingle()
    const uid = (ag as { user_id?: string | null } | null)?.user_id ?? null
    if (uid) {
      const { data: u } = await ctx.supabase.from("users").select("first_name, last_name").eq("id", uid).maybeSingle()
      const full = [(u as any)?.first_name, (u as any)?.last_name].filter(Boolean).join(" ").trim()
      name = sanitizeProperNoun(full, 60) ?? "our agent"
    }
    const cert = sanitizeProperNoun(certName, 80) ?? "a new certification"

    const { error } = await ctx.supabase.from("social_posts").insert({
      brokerage_id: ctx.brokerageId, agent_id: agentRowId, platform: "all", post_type: "custom",
      content: `Congratulations to ${name} on earning the ${cert} certification! Continuing to invest in the training and expertise that keeps our clients in the best hands. 🎓`,
      status: "draft", approval_status: "pending", ai_generated: true,
      post_brief: `${brief} — gated social proof for ${name}'s ${cert}; review before it posts.`,
    })
    return error ? null : `proposed a gated social-proof post for the ${cert} certification`
  },
  "campaign_orchestrator:geo_visibility_gap": async (signal, ctx) => {
    if (!signal.entityId) return null  // the lead_capture_form id
    const { data: existing } = await ctx.supabase
      .from("marketing_agent_actions")
      .select("id")
      .eq("brokerage_id", ctx.brokerageId)
      .eq("action_type", "regenerate_faq")
      .in("status", ["proposed", "approved"])
      .contains("action_input", { form_id: signal.entityId })
      .maybeSingle()
    if (existing) return "FAQ regeneration already proposed for this page"
    const { recordProposedActions } = await import("@/lib/agents/marketing-agent-actions")
    const res = await recordProposedActions({
      brokerageId: ctx.brokerageId,
      managedAgentSessionId: null,
      actions: [{
        action_type: "regenerate_faq",
        action_input: { form_id: signal.entityId, slug: (signal.payload as any)?.slug ?? null },
        rationale: signal.message,
      }],
    })
    return res.inserted > 0 ? `proposed FAQ regeneration for ${(signal.payload as any)?.slug ?? signal.entityId}` : null
  },
  // Data Steward → Campaign Orchestrator: the lead-source learner found a money-pit / a winner that's
  // off. The Orchestrator proposes a ONE-TAP gated reallocate_lead_sources action for that market.
  // Deduped per market so a re-fired waste signal never stacks duplicate proposals.
  "campaign_orchestrator:lead_source_waste": async (signal, ctx) => {
    if (!signal.entityId) return null  // the lead_scraping_market id
    const enable = ((signal.payload as any)?.enable ?? []) as string[]
    const disable = ((signal.payload as any)?.disable ?? []) as string[]
    if (enable.length === 0 && disable.length === 0) return "no source changes to propose"
    const { data: existing } = await ctx.supabase
      .from("marketing_agent_actions")
      .select("id").eq("brokerage_id", ctx.brokerageId).eq("action_type", "reallocate_lead_sources")
      .in("status", ["proposed", "approved"]).contains("action_input", { market_id: signal.entityId }).maybeSingle()
    if (existing) return "source reallocation already proposed for this market"
    const { recordProposedActions } = await import("@/lib/agents/marketing-agent-actions")
    const res = await recordProposedActions({
      brokerageId: ctx.brokerageId, managedAgentSessionId: null,
      actions: [{ action_type: "reallocate_lead_sources", action_input: { market_id: signal.entityId, enable, disable }, rationale: signal.message }],
    })
    return res.inserted > 0 ? `proposed source reallocation for market ${signal.entityId}` : null
  },
  // Listing Concierge → Shopping Agent: a price drop on an IN-HOUSE listing — inventory
  // talking to demand. The buyer side re-matches: every buyer who SAVED this listing gets
  // a price-improved alert proposed into the gate (capped, never autonomous).
  // Listing Concierge → Shopping Agent: a deal fell through and the listing is BACK ON MARKET. Re-
  // engage the buyers who SAVED it (real intent, now available again — the highest-intent moment) with
  // a PERSONAL "back on market" nudge. back_on_market is avatar-worthy → Asset Manager creates the
  // reel → Campaign sends. Mirrors price_reduced; the normal just_listed marketing skipped this
  // (idempotent per listing), so this is the re-engagement the re-list otherwise lost.
  // Both saver loops are nudgeSaversOfListing above (one body, two kinds).
  "shopping_agent:listing_back_on_market": async (signal, ctx) => {
    if (!signal.entityId) return null
    const r = await nudgeSaversOfListing(ctx, { listingId: signal.entityId, nudgeKind: "back_on_market" })
    if (r.refused) return null
    if (r.savers === 0) return "back on market — no saved-property buyers to re-engage"
    return r.proposed > 0 ? `re-engaged ${r.proposed} saved-home buyer${r.proposed === 1 ? "" : "s"} on a back-on-market listing (avatar via Asset Manager → Campaign sends)` : null
  },
  // SAVED-HOME WATCH — a price drop on a home they saved is the strongest "act now" moment, so it
  // gets a PERSONAL nudge, not a generic blast. The Shopping Agent DELEGATES: a price drop is
  // avatar-worthy → Asset Manager creates a personal avatar reel (Campaign sends on completion);
  // routeSavedHomeNudge picks the right manager per the nudge's avatarWorthy flag.
  "shopping_agent:price_reduced": async (signal, ctx) => {
    if (!signal.entityId) return null
    const r = await nudgeSaversOfListing(ctx, { listingId: signal.entityId, nudgeKind: "price_drop" })
    if (r.refused) return null
    if (r.savers === 0) return "no saved-property buyers to alert"
    return r.proposed > 0 ? `routed ${r.proposed} personal saved-home price-drop nudge${r.proposed === 1 ? "" : "s"} (avatar via Asset Manager → Campaign sends)` : null
  },
  // Deal Coordinator → Recruiting Manager: a RECRUITED agent just closed their FIRST deal.
  // Recruiting ROI gets its first real production datapoint + the broker gets the
  // celebration moment.
  "recruiting_manager:agent_first_close": async (signal, ctx) => {
    const agentId = (signal.payload?.agent_id as string | undefined) ?? null
    if (!agentId) return null
    const commission = Number(signal.payload?.commission_amount ?? 0)
    // The brokerage's NET from this agent = gross × (1 − the agent's split). Read the agent's real
    // split profile so recruiting ROI reflects the true return, not gross. Honest null when unknown.
    const { brokerageNetFromSplit } = await import("@/lib/recruiting/recruiting-roi-compute")
    const { data: prof } = await ctx.supabase.from("agent_commission_profiles")
      .select("split_percent").eq("agent_id", agentId).eq("is_active", true)
      .order("effective_date", { ascending: false }).limit(1).maybeSingle()
    const brokerageNet = brokerageNetFromSplit(commission, (prof as any)?.split_percent ?? null)
    // First production datapoint (year 1) — recruiting_analytics, now carrying the REAL brokerage net.
    await sentinelWrite(ctx.supabase, ctx.supabase.from("recruiting_analytics").insert({
      brokerage_id: ctx.brokerageId, recruited_agent_id: agentId, year_number: 1,
      gross_commission_generated: commission, brokerage_net_from_agent: brokerageNet,
      transaction_count: 1, computed_at: new Date().toISOString(),
    }), { table: "recruiting_analytics", flow: "recruiting_analytics_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    // Recompute the recruited agent's ROI now that a real production datapoint exists (writes the
    // recruiting_roi row the dashboard reads — previously it had NO production writer).
    try {
      const { upsertRecruitingRoi } = await import("@/lib/recruiting/recruiting-roi-writer")
      await upsertRecruitingRoi(ctx.supabase, { brokerageId: ctx.brokerageId, recruitedAgentId: agentId })
    } catch { /* best-effort — the milestone still lands */ }
    // Celebrate to the brokerage managers — or the solo agent when there's no separate broker (tier-safe).
    const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
    const mgrIds = await resolveOrgRecipients(ctx.supabase, ctx.brokerageId, { record: { agentId } })
    for (const mId of mgrIds) {
      const m = { id: mId }
      // The bell's refusal is READ (CLAUDE.md §3): a lost celebration is logged, never silent.
      const { error: bellError } = await ctx.supabase.from("notifications").insert({
        user_id: m.id, brokerage_id: ctx.brokerageId, type: "recruiting_milestone",
        title: "A recruited agent just closed their first deal 🎉",
        body: signal.message, entity_type: "recruit", entity_id: signal.entityId,
        priority: "medium", is_read: false,
      })
      if (bellError) console.error(`[manager-signals] recruiting milestone bell not written for ${m.id}: ${bellError.message}`)
    }
    return `recorded first-production datapoint${commission > 0 ? ` ($${Math.round(commission).toLocaleString()} GCI)` : ""} + celebrated to the broker`
  },
  // Commission & Cap Forecaster (Deal Coordinator) → Recruiting Manager: a CURRENT agent
  // HIT/crossed their commission cap. This is RECRUITING PROOF — a real production datapoint
  // the recruiter can cite to talent ("agents here hit and blow past cap"). We deliberately
  // do NOT write recruiting_analytics here: recruited_agent_id (NOT NULL) means a RECRUITED
  // agent, and a tenured agent crushing cap is not a recruit — misusing that column would
  // corrupt recruiting-ROI reporting. So we surface the talking point to the broker/admins
  // (the recruiting decision-makers), honestly, and leave the durable proof to the place it
  // belongs (the agent's own production), not a fabricated recruit row.
  "recruiting_manager:agent_crushed_cap": async (signal, ctx) => {
    const agentId = (signal.payload?.agent_id as string | undefined) ?? null
    if (!agentId) return null
    const managerIds = await orgManagersOf(ctx, await ctx.supabase.from("users").select(MANAGER_ROSTER_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(MANAGER_ROSTER_CAP), { agentId })
    if (managerIds.length === 0) return "no broker/admin to surface the recruiting proof to"
    let notified = 0
    for (const m of managerIds) {
      const { error } = await ctx.supabase.from("notifications").insert({
        user_id: m.id, brokerage_id: ctx.brokerageId, type: "recruiting_proof",
        title: "Recruiting proof: an agent just blew past cap 🚀",
        body: `${signal.message} Cite this in talent conversations — real, current production beats any pitch.`,
        entity_type: "agent", entity_id: agentId, priority: "medium", is_read: false,
      })
      if (!error) notified += 1
    }
    return notified > 0 ? `surfaced post-cap production as recruiting proof to ${notified} broker/admin${notified === 1 ? "" : "s"}` : null
  },
  // Commission & Cap Forecaster (Deal Coordinator) → Recruiting Manager: a CURRENT agent is
  // STALLING (real pipeline but projected to badly miss, or zero production with a thin
  // pipeline). Recruiting "manages agents", so this is a COACHING prompt — surfaced to the
  // responsible MANAGER (broker/admin), never an autonomous message to the agent. The human
  // decides the intervention.
  "recruiting_manager:agent_stalling": async (signal, ctx) => {
    const agentId = (signal.payload?.agent_id as string | undefined) ?? null
    if (!agentId) return null
    const managerIds = await orgManagersOf(ctx, await ctx.supabase.from("users").select(MANAGER_ROSTER_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(MANAGER_ROSTER_CAP), { agentId })
    if (managerIds.length === 0) return "no broker/admin to route the coaching prompt to"
    let notified = 0
    for (const m of managerIds) {
      const { error } = await ctx.supabase.from("notifications").insert({
        user_id: m.id, brokerage_id: ctx.brokerageId, type: "agent_coaching",
        title: "Coaching prompt: an agent is tracking behind",
        body: `${signal.message} A check-in now — pipeline review, accountability, or a skills touch — is the highest-leverage management move.`,
        entity_type: "agent", entity_id: agentId, priority: "medium", is_read: false,
      })
      if (!error) notified += 1
    }
    return notified > 0 ? `routed a coaching prompt to ${notified} responsible manager${notified === 1 ? "" : "s"}` : null
  },
  // AI ISA → Sphere of Influence: a lead went a year+ without replying. The ISA hands the
  // long-tail to the Sphere (the lifetime-nurture owner) instead of abandoning it. The Sphere
  // proposes ONE gated, light value-touch email (audience 'lead', channel 'email' — the only
  // pre-consent channel) so the relationship stays warm for whenever they're ready. Idempotent
  // per lead. A reply at any point hands it straight back to the live qualification flow.
  "sphere_of_influence:long_horizon_nurture_handoff": async (signal, ctx) => {
    const leadId = signal.entityId
    if (!leadId) return null
    const { data: lead } = await ctx.supabase.from("leads")
      .select("id, contact_id, status, first_name, property_interest, email, email_verified").eq("id", leadId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!lead) return null
    // CONVERSION FINALITY — refusal, and it is REPORTED on the bus rather than
    // dropped. A "long-horizon nurture" touch is by definition for someone who
    // never became a client; once they DID, the sphere touch is the wrong touch
    // and the contact's own lifetime-nurture lane owns them
    // (campaign_orchestrator:contact_outreach_ready and the sphere's contact
    // handlers). Re-routing this specific copy — "still here whenever you're
    // ready" — to an active client would be worse than not sending it.
    {
      const { conversionVerdictForRow } = await import("@/lib/contact-promotion/conversion-finality")
      const verdict = conversionVerdictForRow(lead as { id?: string; contact_id?: string | null }, leadId)
      if (!verdict.allowed) return `long-horizon nurture NOT proposed: ${verdict.reason}`
    }
    const l = lead as Record<string, any>
    if (!(l.email && l.email_verified === true)) return "long-horizon nurture noted (no verified email for a light touch)"
    const firstName = (l.first_name as string | null) || "there"
    const subject = `Still here whenever you're ready, ${firstName}`
    const { data: dup } = await ctx.supabase.from("agent_client_messages").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("recipient_lead_id", leadId)
      .eq("subject", subject).in("status", ["proposed", "approved"]).limit(1).maybeSingle()
    if (dup) return "long-horizon nurture touch already proposed (gated, deduped)"
    const interest = (l.property_interest as string | null)?.trim() || "the market"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "sphere_of_influence", entityType: "lead",
      entityId: leadId, recipientLeadId: leadId, audience: "lead", channel: "email",
      subject,
      body: `Hi ${firstName},\n\nNo rush at all — I know timing is everything with a move. I'll keep sending the occasional useful update on ${interest} so you have what you need whenever the time feels right. Just reply anytime and I'm here.`,
      rationale: `Long-horizon sphere nurture: ${signal.message}`,
    }, ctx.supabase)
    return res.ok ? `proposed a gated long-horizon value-touch (approval ${res.id})` : null
  },
  // Recruiting (user management) → Deal Coordinator: a departing agent's in-flight deals
  // moved to a successor on deactivation. The Deal Coordinator alerts the deal-coordination
  // owners (broker/admins) to CONFIRM the transaction team so a live deal is never dropped
  // mid-transaction. Idempotent per (agent) open signal (bus-level dedupe).
  "deal_coordinator:agent_book_reassigned": async (signal, ctx) => {
    if (!signal.entityId) return null
    const deals = (signal.payload?.active_deals as number | undefined) ?? 0
    const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
    const n = await notifyBrokerageAdmins(ctx.supabase, ctx.brokerageId, {
      type: "transaction_team_realign",
      title: "Confirm the transaction team — a departing agent's deals moved",
      body: `${deals} in-flight deal(s) were reassigned to the successor when an agent was deactivated. Confirm the transaction team (TC, lender, co-agent) so nothing slips through the handoff.`,
      entityType: "agent",
      entityId: signal.entityId,
      priority: "high",
    })
    return n > 0 ? `alerted ${n} deal-coordination owner(s) to confirm the transaction team` : null
  },
  // Marketing → Ads Manager: an organic content week outperformed — propose promoting it
  // as PAID. Lands in the existing ads approval queue (governed spend, human-approved).
  "ads_manager:content_winner": async (signal, ctx) => {
    // ad_manager_actions.action_type CHECK: launch_ad_campaign | pause | shift_budget |
    // scale_ad_creative — promoting an organic winner = launching a campaign from it.
    const { error } = await ctx.supabase.from("ad_manager_actions").insert({
      brokerage_id: ctx.brokerageId,
      action_type: "launch_ad_campaign",
      action_input: { source: "content_winner", ...((signal.payload ?? {}) as Record<string, unknown>) },
      rationale: `Organic winner: ${signal.message} — promote it as paid before it goes stale.`,
      status: "proposed",
      proposed_at: new Date().toISOString(),
    })
    return error ? null : "proposed paid promotion in the ads approval queue"
  },
  // Asset Manager → Campaign Orchestrator: a render FINISHED. The Campaign Orchestrator
  // proposes ONE coordinated multi-channel distribution as a GATED draft (social_posts
  // status='draft', approval_status='pending') — nothing auto-publishes; a human approves
  // it in the Command Center. Idempotent: skips if a draft already carries this video.
  "campaign_orchestrator:video_ready": async (signal, ctx) => {
    if (!signal.entityId) return null
    const title = (signal.payload?.title as string | undefined) ?? "Your finished video"
    const kind = (signal.payload?.kind as string | undefined) ?? null
    // AUTONOMOUS REPURPOSE: this broadcast reel is being distributed — hand off to the Asset
    // Manager to cut platform shorts from it (managed, on the bus; replaces the manual UI). Only
    // fires for broadcast, non-1:1, non-variant videos. Best-effort; never blocks distribution.
    await maybePublishRepurposeHandoff(signal.entityId, ctx).catch(() => {})
    const { proposeGatedVideoDistribution } = await import("@/lib/kernel/video")
    const res = await proposeGatedVideoDistribution({
      brokerageId: ctx.brokerageId,
      projectId: signal.entityId,
      title,
      description: `${title} — share-ready ${kind ?? "video"}. Reach your audience across channels.`,
      tags: kind ? [kind] : [],
    }, ctx.supabase as any)
    if (!res.ok) return res.reason === "draft already exists for this project"
      ? "coordinated distribution already proposed (gated, deduped)"
      : null
    return res.created
      ? "proposed a gated multi-channel distribution draft (pending approval)"
      : "coordinated distribution already proposed (gated, deduped)"
  },
  // Campaign Orchestrator → Asset Manager: AUTONOMOUS REPURPOSE. A broadcast reel is done +
  // being distributed — cut platform SHORTS from it. The Asset Manager re-commissions the SAME
  // content (kind/tier/entity replayed from video_metadata.situation) as vertical reels for the
  // short channels the primary didn't cover, through the Director/commissionVideo pipeline (real
  // render + bookends + QR + gating). Replaces the manual snippets/repurpose UI with a managed,
  // on-the-bus decision. Each variant is a DISTINCT commission (idempotencyDiscriminator).
  "asset_manager:repurpose_shorts_handoff": async (signal, ctx) => {
    if (!signal.entityId) return null
    const { data: v } = await ctx.supabase
      .from("ai_video_projects")
      .select("id, agent_id, brokerage_id, listing_id, contact_id, marketing_campaign_id, video_metadata")
      .eq("id", signal.entityId)
      .maybeSingle()
    if (!v) return null
    const meta = ((v as { video_metadata?: Record<string, unknown> }).video_metadata ?? {}) as Record<string, any>
    const { isRepurposableVideo, planRepurposeChannels, repurposeDiscriminator } = await import("@/lib/video/repurpose-planner")
    const src = { directorKey: meta.director_key ?? null, targetChannels: (meta.target_channels ?? []) as string[], audience: meta.audience ?? null }
    if (!isRepurposableVideo(src)) return "not repurposable (1:1 / already a variant / not broadcast)"
    const channels = planRepurposeChannels(src)
    if (channels.length === 0) return "primary already covers the short channels — nothing to cut"
    const situation = (meta.situation ?? {}) as { kind?: string; tier?: string; target_channel?: string }
    if (!situation.kind || !situation.tier) return "no stamped situation on the primary — can't replay for shorts"
    const row = v as { brokerage_id: string; agent_id: string; listing_id: string | null; contact_id: string | null; marketing_campaign_id: string | null }
    // commissionVideo's agentUserId is a USERS id — it resolves users→agents
    // itself before writing. ai_video_projects.agent_id is agents-class since
    // m366, so hand it the resolved owner; unresolvable ⇒ no shorts, said plainly.
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const primaryAgentUserId = row.agent_id ? await resolveUserIdForAgentRecord(ctx.supabase, row.agent_id) : null
    if (!primaryAgentUserId) return `no users row behind agents.id=${row.agent_id ?? "null"} — platform shorts deferred`
    const { commissionVideo } = await import("@/lib/video/video-director")
    const made: string[] = []
    for (const channel of channels) {
      const res = await commissionVideo(
        { kind: situation.kind as any, tier: situation.tier as any, targetChannel: channel, facts: {} },
        {
          brokerageId: row.brokerage_id,
          agentUserId: primaryAgentUserId,
          listingId: row.listing_id ?? null,
          contactId: row.contact_id ?? null,
          campaignId: row.marketing_campaign_id ?? null,
          idempotencyDiscriminator: repurposeDiscriminator(channel),
        },
        ctx.supabase,
      )
      if (res.ok && res.status !== "already_staged") made.push(channel)
    }
    return made.length > 0
      ? `cut ${made.length} platform short${made.length === 1 ? "" : "s"} (${made.join(", ")}) — gated for approval`
      : "platform shorts already staged (deduped)"
  },
  // Asset Manager → Ads Manager: a PROMOTABLE render (just_listed / just_sold /
  // open_house) finished. Mirrors content_winner — propose paid promotion into the
  // governed ad_manager_actions queue (status='proposed'); human-approved spend only.
  "ads_manager:video_ready": async (signal, ctx) => {
    // ad_manager_actions.action_type CHECK: launch_ad_campaign | pause_ad_campaign |
    // shift_ad_budget | scale_ad_creative — promoting a finished reel = launching a campaign.
    const { error } = await ctx.supabase.from("ad_manager_actions").insert({
      brokerage_id: ctx.brokerageId,
      action_type: "launch_ad_campaign",
      action_input: { source: "video_ready", video_project_id: signal.entityId, ...((signal.payload ?? {}) as Record<string, unknown>) },
      rationale: `Promotable video finished: ${signal.message} — promote it as paid while the moment is fresh.`,
      status: "proposed",
      proposed_at: new Date().toISOString(),
    })
    return error ? null : "proposed paid video promotion in the ads approval queue"
  },
  // Wave 106 (106C) — Ads Manager → Campaign Orchestrator: a paid creative is FATIGUING. That alert IS
  // the Campaign Manager's creative need: the Orchestrator asks the Asset Manager for fresh creative
  // through lib/kernel/media-intelligence.ts requestCreative — a structured delegation when a mission
  // is in play (payload.mission_id), else the asset_manager:creative_need_handoff signal below. Nothing is
  // generated here; the Asset Manager decides reuse-vs-produce.
  "campaign_orchestrator:creative_fatigue": async (signal, ctx) => {
    if (!signal.entityId) return null
    // Tenant from the signal row's ctx; the campaign read is pinned to it (an FK proves existence, not ownership).
    const { data: camp, error } = await ctx.supabase.from("ad_campaigns")
      .select("id, campaign_name, objective, platform, agent_user_id, marketing_campaign_id, targeting_config")
      .eq("id", signal.entityId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (error) return `ad campaign read refused (${error.message}) — creative not requested`
    if (!camp) return null
    const c = camp as { id: string; campaign_name: string | null; objective: string | null; platform: string | null; agent_user_id: string | null; marketing_campaign_id: string | null; targeting_config: Record<string, unknown> | null }
    const geo = (c.targeting_config?.geo ?? null) as { city?: string; cities?: string[] } | null
    const { requestCreative } = await import("@/lib/kernel/media-intelligence")
    const r = await requestCreative(ctx.supabase, {
      need: {
        brokerageId: ctx.brokerageId, subject: `${c.campaign_name ?? "ad campaign"} — fresh ${c.platform ?? "ad"} creative (${c.objective ?? "leads"})`,
        purpose: "ad", assetType: "image", audience: "public", campaignId: c.marketing_campaign_id ?? null, agentUserId: c.agent_user_id ?? null,
        market: geo?.city ?? geo?.cities?.[0] ?? null,
      },
      missionId: (signal.payload?.mission_id as string | undefined) ?? null, requestingManager: "campaign_orchestrator",
      entityType: "ad_campaign", entityId: c.id,
    })
    return r.ok ? `asked the Asset Manager for fresh creative via ${r.route} (${r.id ?? "?"})` : `creative request refused: ${r.reason}`
  },
  // Wave 106 (106C) — Campaign/Ads Manager → Asset Manager: a creative NEED. Sufficiency first (an
  // existing approved asset that matches subject / purpose / audience / brand / rights / expiry /
  // performance is reused and the decision is ledgered with the cost avoided); production only when
  // nothing suffices (≤ 4 variants through the existing generators, brand policy at produce time,
  // entitlement-gated, each recorded with lineage + rights + cost). The tenant is the signal row's —
  // a payload naming another brokerage is refused (§4).
  "asset_manager:creative_need_handoff": async (signal, ctx) => {
    const need = (signal.payload?.media_need ?? null) as import("@/lib/kernel/media-intelligence").MediaNeed | null
    if (!need || !need.subject || !need.purpose || !need.assetType) return "creative_need_handoff carried no media_need — nothing produced"
    if (need.brokerageId && need.brokerageId !== ctx.brokerageId) return "creative_need_handoff payload names another brokerage — refused"
    const { fulfilCreativeNeed } = await import("@/lib/kernel/media-intelligence")
    const r = await fulfilCreativeNeed(ctx.supabase, { ...need, brokerageId: ctx.brokerageId })
    return r.reason
  },
  // Asset Manager → Campaign Orchestrator: a render FAILED compliance/redraft (or the
  // provider rejected it). The Orchestrator escalates so the failure is never invisible —
  // it routes a Command Center notification to the responsible agent + the brokerage
  // managers. No silent dead reels.
  "campaign_orchestrator:video_compliance_failed": async (signal, ctx) => {
    if (!signal.entityId) return null
    let notified = 0
    // Responsible agent for this video, when resolvable.
    const rawAgentRef = (signal.payload?.agent_id as string | undefined) ?? null
    // notifications.user_id FKs users(id) and this payload's agent_id is an
    // agents id (video-coordination copies ai_video_projects.agent_id, agents-class
    // since m366). Resolve-or-SKIP: keeping the raw ref on a failed resolve wrote an
    // agents id into a users column, which the FK rejects into a discarded error.
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const agentId = rawAgentRef ? await resolveUserIdForAgentRecord(ctx.supabase, rawAgentRef) : null
    if (rawAgentRef && !agentId) {
      console.warn(`[manager-signals] no users row behind agents.id=${rawAgentRef} — owner notice skipped; managers still notified`)
    }
    if (agentId) {
      const { error } = await ctx.supabase.from("notifications").insert({
        user_id: agentId, brokerage_id: ctx.brokerageId, type: "video_compliance_failed",
        title: "A video render failed — needs your attention",
        body: `${signal.message} Review the source content; the coordinated distribution is paused until a clean render is produced.`,
        entity_type: "video_project", entity_id: signal.entityId, priority: "high", is_read: false,
      })
      if (!error) notified += 1
    }
    // Brokerage managers (broker/admin) — so a failure surfaces to the people who own it: the video's agent's office.
    const mgrs = await orgManagersOf(ctx, await ctx.supabase.from("users").select(MANAGER_ROSTER_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(MANAGER_ROSTER_CAP), rawAgentRef ? { agentId: rawAgentRef } : null)
    for (const m of mgrs) {
      const { error } = await ctx.supabase.from("notifications").insert({
        user_id: m.id, brokerage_id: ctx.brokerageId, type: "video_compliance_failed",
        title: "Video render failed compliance",
        body: `${signal.message} Surfaced so it isn't lost — no distribution or spend proposed for a failed render.`,
        entity_type: "video_project", entity_id: signal.entityId, priority: "medium", is_read: false,
      })
      if (!error) notified += 1
    }
    return notified > 0
      ? `escalated the failed render to ${notified} responsible recipient${notified === 1 ? "" : "s"} (no silent dead reel)`
      : null
  },
  // AI ISA → Asset Manager: the ISA QUALIFIED a lead and DELEGATES the persona-matched
  // 1:1 intro reel to the Asset Manager (the team's video director). The Asset Manager
  // builds the creative brief from the lead's REAL facts and commissions the reel through
  // the Director (format → tracked book-a-consult QR → compliance gate → a GATED
  // ai_video_projects row). Nothing auto-publishes; when the reel finishes the completion
  // publisher hands it 1:1 to the Campaign Orchestrator (lead_outreach_ready). This is the
  // multi-manager outreach play — every hop shows on the "managers talking" feed.
  "asset_manager:lead_creative_handoff": async (signal, ctx) => {
    const leadId = signal.entityId
    if (!leadId) return null
    const { data: lead } = await ctx.supabase.from("leads")
      .select("id, first_name, last_name, email, email_verified, property_interest, timeline, lead_type, motivation_type, budget_min, budget_max, enrichment_profile, brokerage_id, agent_id, mailing_address, mailing_city, mailing_state, mailing_zip, mailing_address_verified")
      .eq("id", leadId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!lead) return null
    const l = lead as Record<string, any>

    // Resolve the on-screen presenter (ai_video_projects.agent_id → users.id) via the single
    // IDENTITY AUTHORITY: a LEAD's reel fronts the BROKERAGE identity — the SOLO agent on a
    // solo brokerage, else the broker/owner, else any active agent — never a specific
    // buyers-agent's clone projected onto an unassigned lead. No human on the roster at all →
    // the reel is honestly deferred (the email first-touch already went out).
    const { resolveLeadPresenterUserId } = await import("@/lib/ai-isa/outreach-identity")
    const agentUserId = await resolveLeadPresenterUserId(ctx.supabase, ctx.brokerageId, l.agent_id ?? null)
    if (!agentUserId) return "no presenter on file (empty roster) — intro reel deferred; email first-touch already sent"

    const parts: string[] = []

    // ── (a) The persona INTRO REEL — only when there's a usable email to embed it in.
    //    (A direct-mail-only lead skips the reel and gets the postcard below.)
    const emailUsable = !!(l.email && l.email_verified === true)
    if (emailUsable) {
      const { buildLeadIntroReelBrief } = await import("@/lib/ai-isa/lead-reel-brief")
      const { commissionVideo } = await import("@/lib/video/video-director")
      const { realCopyGenerator } = await import("@/lib/kernel/ai-copy")
      const brief = buildLeadIntroReelBrief({
        leadId: l.id,
        firstName: l.first_name ?? "there",
        propertyInterest: l.property_interest ?? null,
        timeline: l.timeline ?? null,
        // TYPE AND/OR PERSONA (owner ruling) — both are read, the brief folds in
        // whichever are actually known.
        leadType: l.lead_type ?? null,
        motivationType: l.motivation_type ?? null,
        budgetMin: l.budget_min ?? null,
        budgetMax: l.budget_max ?? null,
        enrichment: (l.enrichment_profile ?? null) as { age?: number | null; age_range?: string | null } | null,
      })
      const r = await commissionVideo(
        brief.situation,
        { brokerageId: ctx.brokerageId, agentUserId, leadId: l.id, title: brief.title, persona: brief.persona, extraFacts: brief.extraFacts, copyGenerator: realCopyGenerator },
        ctx.supabase,
      )
      if (r.status === "already_staged") parts.push(`intro reel already commissioned (${r.compositionId}, deduped)`)
      else if (r.ok) parts.push(`commissioned the persona intro reel (${r.compositionId}, gated) — hands to the Campaign Orchestrator on completion`)
      else if (r.status === "blocked") parts.push(`intro reel blocked at the compliance gate (${(r.violations ?? []).join("; ").slice(0, 120)})`)
    }

    // ── (b) The persona POSTCARD — when the mailing address is VERIFIED. Brand-voiced,
    //    them-first copy (draftPostcardCopy → the brand-voice + compliance-redraft path,
    //    NOT a static Lob template), staged GATED (direct_mail_campaigns approval_status
    //    'pending'/status 'planning' — a human approves before any Lob send). Idempotent.
    const mailingVerified = l.mailing_address_verified === true &&
      !!(l.mailing_address && l.mailing_city && l.mailing_state && l.mailing_zip)
    if (mailingVerified) {
      const postcard = await proposeLeadIntroPostcard(ctx.supabase, ctx.brokerageId, agentUserId, l)
      if (postcard) parts.push(postcard)
    }

    if (parts.length === 0) return "no usable channel for the persona creative (email unverified, mailing unverified) — deferred"
    return parts.join("; ")
  },
  // AI ISA → Asset Manager: re-engaging a CONTACT, the ISA DELEGATES a TRULY SITUATIONAL reel
  // (the Asset Manager is the video director — the ISA doesn't make videos itself). The reel
  // KIND fits the persona (buyer→explainer / seller→cma / both→market_update / lifetime→
  // anniversary), fronted by the ASSIGNED AGENT's avatar/voice; commissioned gated through the
  // Director, idempotent per (contact, kind). On completion the existing video_ready play
  // distributes it.
  "asset_manager:contact_reel_handoff": async (signal, ctx) => {
    const contactId = signal.entityId ?? signal.contactId
    if (!contactId) return null
    const { data: contact } = await ctx.supabase.from("contacts")
      .select("id, contact_type, contact_persona, city, state, zip_code").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    const { resolveContactPresenterUserId } = await import("@/lib/ai-isa/outreach-identity")
    const agentUserId = await resolveContactPresenterUserId(ctx.supabase, contactId, ctx.brokerageId)
    if (!agentUserId) return "no assigned agent to front the reel — contact situational reel deferred"
    const { contactReelPersona, buildContactReelSituation, buildInformationalReelSituation, personaTopicCategories } = await import("@/lib/ai-isa/contact-reel-situation")
    // The ONE contact-persona normaliser (legacy spellings folded, 'other' excluded) — the same
    // one the topic-video runner's rotation uses, so both situational_reel writers share it.
    const { topicPersonaOf } = await import("@/lib/video/topic-video")
    const { commissionVideo } = await import("@/lib/video/video-director")
    const { realCopyGenerator } = await import("@/lib/kernel/ai-copy")
    const cr = contact as { contact_type: string | null; contact_persona?: string | null; city?: string | null; state?: string | null; zip_code?: string | null }
    // TWO KEYS, TWO JOBS (§6, wave 84E): the contact TYPE picks the reel kind + topic
    // categories; the contact PERSONA is the learning key (the vocabulary the aggregator
    // writes situational_reel rows in). They never cross.
    const persona = contactReelPersona(cr.contact_type)
    const learningPersona = topicPersonaOf(cr.contact_persona)

    // FOLLOW-UP REELS FOLLOW POPULAR KEYWORDS — pull a fresh topic from content_topic_bank that
    // pertains to this persona's situation (rotating via markUsed, ranked by per-persona
    // performance + geo). The first-touch welcome avatar reel is the lead play; every follow-up
    // here rides a different informational topic. No fresh topic → the persona-moment reel.
    let situation = buildContactReelSituation({ contactId, persona })
    let discriminator: string | null = null
    let topicLabel = `${persona} moment`
    try {
      const { pickTopics } = await import("@/lib/content-intel/topic-bank")
      const topics = await pickTopics({
        brokerageId: ctx.brokerageId, categoriesAny: personaTopicCategories(persona),
        recipientPersona: learningPersona, assetType: "situational_reel", limit: 1, markUsed: true,
        recipientLocation: { city: cr.city ?? null, state: cr.state ?? null, zip_code: cr.zip_code ?? null },
      })
      const topic = topics[0]
      if (topic) {
        situation = buildInformationalReelSituation({ contactId, persona, topicTitle: topic.topic_title, valueAngle: topic.value_angle, categories: topic.categories })
        discriminator = topic.id // each popular keyword is its OWN reel for this contact
        topicLabel = `"${topic.topic_title}"`
      }
    } catch (e) { console.error("[manager-signals] topic pick failed; persona-moment reel:", e) }

    const r = await commissionVideo(
      situation,
      { brokerageId: ctx.brokerageId, agentUserId, contactId, idempotencyDiscriminator: discriminator, persona: { audience: persona }, copyGenerator: realCopyGenerator },
      ctx.supabase,
    )
    // CLOSE THE LEARNING LOOP — claim the topic AND stamp the learning persona on the project,
    // so the aggregator's situational_reel pass joins it to the reel's real outcomes and
    // pickTopics compounds the winners (wave 84E: it used to skip every contact reel by name).
    const loop = discriminator && r.ok && r.videoProjectId
      ? await claimSituationalReelTopic(ctx, discriminator, r.videoProjectId, learningPersona)
      : null
    if (loop) console.log(`[manager-signals] contact reel learning loop: ${loop}`)
    // MULTILINGUAL VARIANT — the contact has no `preferred_language` column (checked
    // scripts/schema-snapshot.ts; none exists — a product-data gap, not a code gap), so
    // the closest LIVE signal is the language ElevenLabs/the transcriber actually detected
    // on this contact's most recent inbound call (call_transcriptions.language via
    // voice_calls.contact_id). Non-English + newly staged (not deduped) → commission the
    // translated variant too, gated exactly like every other reel (commissionVideo's own
    // compliance gate runs per-locale inside commissionMultilingualReel).
    if (r.ok && r.status === "staged" && r.videoProjectId) {
      try {
        const { data: lastCall } = await ctx.supabase
          .from("voice_calls")
          .select("id")
          .eq("contact_id", contactId)
          .eq("brokerage_id", ctx.brokerageId)
          .order("started_at", { ascending: false })
          .limit(1)
          .maybeSingle()
        const lastCallId = (lastCall as { id?: string } | null)?.id ?? null
        if (lastCallId) {
          const { data: transcript } = await ctx.supabase
            .from("call_transcriptions")
            .select("language")
            .eq("voice_call_id", lastCallId)
            .maybeSingle()
          const detectedLocale = (transcript as { language?: string | null } | null)?.language ?? null
          if (detectedLocale) {
            const { isMultilingualLocale, commissionMultilingualReel } = await import("@/lib/video/multilingual-reel")
            if (isMultilingualLocale(detectedLocale)) {
              await commissionMultilingualReel(
                {
                  situation,
                  locales: [{ locale: detectedLocale }],
                  opts: { brokerageId: ctx.brokerageId, agentUserId, contactId, idempotencyDiscriminator: discriminator, persona: { audience: persona }, copyGenerator: realCopyGenerator },
                },
                ctx.supabase,
              )
            }
          }
        }
      } catch (e) { console.error("[manager-signals] multilingual reel variant failed (non-fatal):", e) }
    }
    if (r.status === "already_staged") return `${persona} reel on ${topicLabel} already commissioned (${r.compositionId}, deduped)`
    if (r.ok) return `commissioned the ${persona} reel on ${topicLabel} (${r.compositionId}, gated) fronted by the assigned agent`
    return r.status === "blocked" ? `situational reel blocked at the compliance gate (${(r.violations ?? []).join("; ").slice(0, 120)})` : null
  },
  // Sphere of Influence → Asset Manager: a newly-closed / lifetime client left a VIDEO testimonial in
  // their portal. The Asset Manager (video director) commissions a 'testimonial' social-proof reel
  // (Director TestimonialReel) featuring the client's clip with brand framing, fronted by the assigned
  // agent — staged GATED (nothing auto-publishes), idempotent per contact; on completion the existing
  // video-coordination hands it to the Campaign Orchestrator to distribute. Social proof, made
  // automatically from a real client's words — the asset no agent has time to produce.
  "asset_manager:testimonial_reel_handoff": async (signal, ctx) => {
    const contactId = signal.entityId ?? signal.contactId
    if (!contactId) return null
    const videoUrl = (signal.payload as { video_url?: string } | undefined)?.video_url ?? null
    const reviewer = (signal.payload as { reviewer_name?: string } | undefined)?.reviewer_name ?? null
    const { resolveContactPresenterUserId } = await import("@/lib/ai-isa/outreach-identity")
    const agentUserId = await resolveContactPresenterUserId(ctx.supabase, contactId, ctx.brokerageId)
    if (!agentUserId) return "no assigned agent to front the testimonial reel — deferred"
    const { commissionVideo } = await import("@/lib/video/video-director")
    const { realCopyGenerator } = await import("@/lib/kernel/ai-copy")
    const situation = {
      kind: "testimonial" as const,
      tier: "solo_agent" as const,
      targetChannel: "instagram" as const, // social proof rides social
      facts: { contactId, testimonialVideoUrl: videoUrl, reviewerName: reviewer },
    }
    const r = await commissionVideo(
      situation,
      { brokerageId: ctx.brokerageId, agentUserId, contactId, idempotencyDiscriminator: "testimonial", persona: { audience: "lifetime" }, copyGenerator: realCopyGenerator },
      ctx.supabase,
    )
    if (r.status === "already_staged") return `client testimonial reel already commissioned (${r.compositionId}, deduped)`
    if (r.ok) return `commissioned the client testimonial reel (${r.compositionId}, gated) fronted by the assigned agent`
    return r.status === "blocked" ? `testimonial reel blocked at the compliance gate (${(r.violations ?? []).join("; ").slice(0, 120)})` : null
  },
  // TOMBSTONE (wave 49 pt.2, 2026-09-10): "asset_manager:buyer_welcome_reel_handoff" removed. It
  // was the buyer intent-conversion lane's OWN welcome — a second video-commissioning pipeline
  // (Director "lead_intro" via commissionVideo/ai_video_projects) racing the ONE avatar spine
  // (lib/video/intro-video-reactor.ts → agent_intro_videos) the other three lead→contact converters
  // already share, feeding a GATED proposeClientMessage email that never granted real portal
  // credentials and required a human approval the assigned agent structurally cannot give for their
  // own welcome. Its only publisher, lib/ai-isa/convert-buyer-lead-on-intent.ts, now calls the
  // survivor directly: lib/contact-promotion/conversion-welcome.ts:342 `deliverConversionWelcome`
  // (portal grant first, then the shared avatar spine, then the persona-written email through the
  // governed dispatchEmail). Registry entry retired alongside at lib/kernel/signal-registry.ts.
  // Listing Concierge → Asset Manager: an un-converted SELLER (a homeowner who asked "what's my home
  // worth?" / signaled selling and has a seller-mode portal, but hasn't booked a listing consult). The
  // SELLER MIRROR of the buyer welcome reel: commission a personal, value-forward avatar reel
  // ("here's what your home could really sell for — let's map your move"), CUSTOMER-FACING (Director
  // 'lead_intro', not the in_house 'cma'), fronted by the assigned agent. On completion the existing
  // video-coordination routes contact_outreach_ready → the Campaign Orchestrator's gated 1:1 email +
  // the seller-mode portal CTA (audience='seller', listing_concierge voice). CONTINUOUS (mirrors the
  // buyer): each cadence cycle pulls a FRESH rotating seller-value topic so the homeowner keeps getting
  // a new reason to list ("what your home could sell for" → "staging that pays" → "is now the time?")
  // instead of one repeated welcome reel — idempotent per (contact, topic).
  "asset_manager:seller_conversion_reel_handoff": async (signal, ctx) => {
    const contactId = signal.entityId ?? signal.contactId
    if (!contactId) return null
    const { data: contact } = await ctx.supabase.from("contacts")
      .select("id, contact_persona, city, state, zip_code").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    const { resolveContactPresenterUserId } = await import("@/lib/ai-isa/outreach-identity")
    const agentUserId = await resolveContactPresenterUserId(ctx.supabase, contactId, ctx.brokerageId)
    if (!agentUserId) return "no assigned agent to front the seller-conversion reel — deferred"
    const { buildSellerConversionSituation, personaTopicCategories } = await import("@/lib/ai-isa/contact-reel-situation")
    const { topicPersonaOf } = await import("@/lib/video/topic-video")
    const { commissionVideo } = await import("@/lib/video/video-director")
    const { realCopyGenerator } = await import("@/lib/kernel/ai-copy")
    const cr = contact as { contact_persona?: string | null; city?: string | null; state?: string | null; zip_code?: string | null }
    // "seller" stays the CATEGORY key (the reel's kind); the learning key is the contact
    // PERSONA — the one vocabulary situational_reel rows are written in (§6, wave 84E).
    const learningPersona = topicPersonaOf(cr.contact_persona)

    // Pull a FRESH seller-value topic (rotating via markUsed, ranked per persona + geo). No fresh topic
    // → the value-forward first touch ("what your home could sell for"). Each topic is its OWN reel.
    let topicTitle: string | null = null
    let valueAngle: string | null = null
    let discriminator: string | null = null
    let label = "value reel"
    try {
      const { pickTopics } = await import("@/lib/content-intel/topic-bank")
      const topics = await pickTopics({
        brokerageId: ctx.brokerageId, categoriesAny: personaTopicCategories("seller"),
        recipientPersona: learningPersona, assetType: "situational_reel", limit: 1, markUsed: true,
        recipientLocation: { city: cr.city ?? null, state: cr.state ?? null, zip_code: cr.zip_code ?? null },
      })
      const topic = topics[0]
      if (topic) { topicTitle = topic.topic_title; valueAngle = topic.value_angle ?? null; discriminator = topic.id; label = `"${topic.topic_title}"` }
    } catch (e) { console.error("[manager-signals] seller topic pick failed; value-reel:", e) }

    const situation = buildSellerConversionSituation({ contactId, topicTitle, valueAngle })
    const r = await commissionVideo(
      situation,
      { brokerageId: ctx.brokerageId, agentUserId, contactId, idempotencyDiscriminator: discriminator, persona: { audience: "seller" }, copyGenerator: realCopyGenerator },
      ctx.supabase,
    )
    // Close the learning loop — claim the topic + stamp the learning persona (one helper, both reels).
    const loop = discriminator && r.ok && r.videoProjectId
      ? await claimSituationalReelTopic(ctx, discriminator, r.videoProjectId, learningPersona)
      : null
    if (loop) console.log(`[manager-signals] seller-conversion reel learning loop: ${loop}`)
    if (r.status === "already_staged") return `seller-conversion reel on ${label} already commissioned (${r.compositionId}, deduped)`
    if (r.ok) return `commissioned the SELLER-CONVERSION reel on ${label} (${r.compositionId}, gated) fronted by the assigned agent — invite + reel will reach the un-converted seller`
    return r.status === "blocked" ? `seller-conversion reel blocked at the compliance gate (${(r.violations ?? []).join("; ").slice(0, 120)})` : null
  },
  // Listing Concierge → Asset Manager: CREATE this active listing's WEEKLY seller-update avatar reel.
  // The seller video now rides the SAME manager bus as the buyer reels (Listing Concierge decides →
  // Asset Manager creates → Campaign Orchestrator sends) instead of a monolithic cron. The Asset
  // Manager owns the render; delivery is the Campaign Orchestrator's seller_update_ready handoff once
  // the render finishes. Delegates to the proven producer; idempotent per listing per week.
  "asset_manager:seller_update_reel_handoff": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { requestSellerUpdateReel } = await import("@/lib/agents/seller-update-reel-producer")
    const r = await requestSellerUpdateReel(ctx.brokerageId, listingId, ctx.supabase)
    // EVERY NON-QUEUE USED TO READ AS A DEDUPE. This line reported "already up
    // to date this week" for a content-contract refusal, a listing that could
    // not be found and a listing with no seller contact alike — three different
    // problems, two of them actionable, all rendered as "nothing to do". The
    // producer returns a precise `reason` for each; throwing it away is the
    // shape CLAUDE.md §4 rules out ("nobody checked" must never render as
    // "checked and fine"), and it got worse once the producer started returning
    // named content-prop refusals.
    if (!r.queued) {
      return r.reason
        ? `seller-update reel NOT commissioned — ${r.reason}`
        : "seller-update reel not commissioned (no reason returned)"
    }
    // The avatar is the product's promise, so whether it was actually requested
    // is part of what happened — not a detail to discover in a log.
    return r.avatarRequested
      ? "commissioned the weekly seller-update avatar reel (queued for render, D-ID avatar track submitted)"
      : `commissioned the weekly seller-update reel (queued for render) — shipping as the agent-photo cut: ${r.avatarReason || "no avatar reason recorded"}`
  },
  // Deal Coordinator → Listing Concierge: an offer just landed on one of our listings — run the
  // net-sheet comparison NOW (event-driven, not waiting on the */15 cron) and propose the gated
  // seller summary + portal card ranked by NET proceeds. Delegates to the proven runner, scoped to
  // the one listing. Idempotent per (listing, offer-set) inside the runner.
  "listing_concierge:offers_compare_handoff": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { runOfferNetSheets } = await import("@/lib/kernel/offer-net-sheet")
    const r = await runOfferNetSheets(ctx.brokerageId, { listingId }, ctx.supabase)
    return r.comparisonsProposed > 0
      ? `ran the offer net-sheet for the listing — proposed ${r.comparisonsProposed} gated seller comparison(s) + ${r.portalCardsPushed} portal card(s)`
      : "offer net-sheet ran — no new comparison needed (already proposed for this offer set, or no open offers)"
  },
  // Asset Manager → Campaign Orchestrator: SEND the finished seller-update reels. Sweeps the
  // brokerage's completed renders and proposes each to its seller through the gate (audience='seller',
  // listing_concierge voice); approval materializes the rich listing-dashboard video card. The
  // DELIVERY half of the Listing Concierge → Asset Manager → Campaign Orchestrator chain.
  "campaign_orchestrator:seller_update_ready": async (signal, ctx) => {
    const { deliverSellerUpdateReels } = await import("@/lib/agents/seller-update-reel-producer")
    const r = await deliverSellerUpdateReels(ctx.brokerageId, ctx.supabase)
    return `delivered ${r.proposed} finished seller-update reel(s) to the seller gate`
  },
  // Shopping Agent → Asset Manager: a buyer reached the OFFER-STRATEGY moment (they found the
  // one). Alongside the agent's concrete comps-grounded offer plan, the Asset Manager commissions
  // a personal "offer confidence" avatar reel — motivational, number-free for compliance ("you
  // found it, you're ready, here's how we write a strong offer together"), fronted by the assigned
  // agent. On completion the existing video-coordination routes contact_outreach_ready → the
  // Campaign Orchestrator's gated 1:1 email + portal CTA. The analytical plan + the human push,
  // working together to get the buyer over the line. Idempotent per (contact, offer-confidence).
  "asset_manager:offer_confidence_reel_handoff": async (signal, ctx) => {
    const contactId = signal.entityId ?? signal.contactId
    if (!contactId) return null
    const { resolveContactPresenterUserId } = await import("@/lib/ai-isa/outreach-identity")
    const agentUserId = await resolveContactPresenterUserId(ctx.supabase, contactId, ctx.brokerageId)
    if (!agentUserId) return "no assigned agent to front the offer-confidence reel — deferred"
    const { buildOfferConfidenceSituation } = await import("@/lib/ai-isa/contact-reel-situation")
    const { commissionVideo } = await import("@/lib/video/video-director")
    const { realCopyGenerator } = await import("@/lib/kernel/ai-copy")
    const r = await commissionVideo(
      buildOfferConfidenceSituation({ contactId }),
      { brokerageId: ctx.brokerageId, agentUserId, contactId, idempotencyDiscriminator: "offer_confidence", persona: { audience: "buyer" }, copyGenerator: realCopyGenerator },
      ctx.supabase,
    )

    // AGENT-FACING COMPS REEL — the analytical companion: a "this home vs recent sales" CMA reel
    // for the buyer's hot TARGET (Director kind 'cma' = in_house, so the client never gets the
    // black-and-white scope). The render queue sources the comps for the subject downstream; best-
    // effort, never blocks the buyer reel. Idempotent per (contact, offer-comps).
    try {
      const { data: savedRows } = await ctx.supabase.from("saved_properties")
        .select("listing_id, external_property_id, source, list_price, listing_url, property_address, saved_at, dismissed, listings(list_price, status, listing_date)")
        .eq("brokerage_id", ctx.brokerageId).eq("contact_id", contactId).eq("dismissed", false)
        .order("saved_at", { ascending: false }).limit(10)
      const flat = ((savedRows ?? []) as any[]).map((row) => {
        const l = Array.isArray(row.listings) ? row.listings[0] : row.listings
        return { listing_id: row.listing_id, external_property_id: row.external_property_id, source: row.source,
          saved_at: row.saved_at, dismissed: row.dismissed,
          list_price: (typeof row.list_price === "number" ? row.list_price : null) ?? l?.list_price ?? null,
          listing_url: row.listing_url ?? null, property_address: row.property_address ?? null,
          status: l?.status ?? (row.listing_id ? null : "active"), listing_date: l?.listing_date ?? null }
      })
      const { pickBuyerTargetListing } = await import("@/lib/offers/offer-target")
      const target = pickBuyerTargetListing(flat, new Date())
      const targetAddress = target ? (flat.find((x) => (x.listing_id ?? x.external_property_id) === target.targetId)?.property_address ?? null) : null
      if (target && targetAddress) {
        const { buildOfferCompsSituation } = await import("@/lib/ai-isa/contact-reel-situation")
        await commissionVideo(
          buildOfferCompsSituation({ contactId, subjectAddress: targetAddress, subjectPrice: target.listPrice }),
          { brokerageId: ctx.brokerageId, agentUserId, contactId, idempotencyDiscriminator: "offer_comps", persona: { audience: "buyer" }, copyGenerator: realCopyGenerator },
          ctx.supabase,
        )
      }
    } catch (e) { console.error("[offer_confidence] agent comps reel best-effort failed:", e) }

    if (r.status === "already_staged") return `offer-confidence reel already commissioned for this contact (${r.compositionId}, deduped)`
    if (r.ok) return `commissioned the buyer OFFER-CONFIDENCE reel (${r.compositionId}, gated) + the agent-facing comps reel for their target`
    return r.status === "blocked" ? `offer-confidence reel blocked at the compliance gate (${(r.violations ?? []).join("; ").slice(0, 120)})` : null
  },
  // Asset Manager → Campaign Orchestrator: a lead's persona intro reel FINISHED. The
  // Orchestrator proposes ONE gated, 1:1 follow-up EMAIL to that lead embedding the reel —
  // email only (the canonical lead-channel rule: an unconsented lead is never SMS/phone/
  // social, and a personalized lead reel is never broadcast). A human approves it in the
  // Command Center before it sends. Idempotent per (lead, reel).
  "campaign_orchestrator:lead_outreach_ready": async (signal, ctx) => {
    const leadId = (signal.payload?.lead_id as string | undefined) ?? null
    const videoUrl = (signal.payload?.video_url as string | undefined) ?? null
    if (!leadId || !videoUrl) return null
    const { data: lead } = await ctx.supabase.from("leads")
      .select("id, contact_id, status, first_name, brokerage_id").eq("id", leadId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!lead) return null

    // ── CONVERSION FINALITY — RE-ROUTE to the contact ─────────────────────────
    // The reel was commissioned for this person and it FINISHED; if they became
    // a client while it rendered, the video is still theirs. The ruling says the
    // CONTACT gets the action, not that the action disappears — so the same
    // gated 1:1 email is proposed against the contact instead of the lead, on
    // the sibling handler's own rail ("campaign_orchestrator:contact_outreach_ready",
    // below). Nothing lead-keyed is written.
    {
      const { conversionVerdictForRow } = await import("@/lib/contact-promotion/conversion-finality")
      const verdict = conversionVerdictForRow(lead as { id?: string; contact_id?: string | null }, leadId)
      if (!verdict.allowed) {
        if (!verdict.contactId) return `reel follow-up NOT proposed: ${verdict.reason}`
        const handler = SIGNAL_HANDLERS["campaign_orchestrator:contact_outreach_ready"]
        const rerouted = await handler(
          { ...signal, payload: { ...(signal.payload ?? {}), contact_id: verdict.contactId, video_url: videoUrl } },
          ctx,
        )
        return `lead ${leadId} converted to contact ${verdict.contactId} — reel follow-up re-routed to the contact${rerouted ? `: ${rerouted}` : ""}`
      }
    }

    const firstName = (lead as any).first_name || "there"
    const subject = `A quick personal hello, ${firstName}`

    // Idempotency: one proposed/approved reel-email per lead.
    const { data: dup } = await ctx.supabase.from("agent_client_messages").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("recipient_lead_id", leadId)
      .eq("subject", subject).in("status", ["proposed", "approved"]).limit(1).maybeSingle()
    if (dup) return "reel follow-up already proposed for this lead (gated, deduped)"

    const fallbackBody = [
      `Hi ${firstName},`,
      "",
      `I put together a short, personal video just for you — it's a quick hello and a look at how I can help with your move. No pressure at all; watch whenever it's convenient:`,
      "",
      videoUrl,
      "",
      `If anything in it is useful, just reply to this email and I'll take it from there.`,
    ].join("\n")
    // AI-WRITTEN them-first intro (gateway), the deterministic body is the FALLBACK only; the
    // exact video link is guaranteed present.
    let body = fallbackBody
    try {
      const { generatePersonaCopy, realCopyGenerator } = await import("@/lib/kernel/ai-copy")
      const drafted = await generatePersonaCopy(
        { goal: `a short, warm, them-first email introducing a personal welcome video to a real-estate lead — 2-3 sentences, no pressure, invite them to watch and reply. Put the exact video link on its own line. No protected-class or age language.`,
          facts: [`Video link: ${videoUrl}`], channel: "email", persona: { name: firstName, audience: "lead" }, words: 75 },
        { body: fallbackBody }, { generator: realCopyGenerator },
      )
      const d = drafted.body?.trim()
      if (d) body = d.includes(videoUrl) ? d : `${d}\n\n${videoUrl}`
    } catch { /* gateway down → deterministic fallback */ }

    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "campaign_orchestrator", entityType: "lead",
      entityId: leadId, recipientLeadId: leadId, audience: "lead",
      subject, body, channel: "email",
      rationale: `Persona intro reel finished for ${firstName} — propose the gated 1:1 email embedding it (email only; never broadcast).`,
    }, ctx.supabase)
    if (!res.ok) return null

    // ── THE BROKERAGE'S OWN ANSWER, ASKED AT THE MOMENT THE TOUCH IS DRAFTED ──
    //
    // OWNER RULING (2026-08-25): "which brokerage settings are use so the ai isa
    // will automatically send". Until this hop existed the proposal above was the
    // END of the lead's video email: nothing in the tree could release a
    // LEAD-recipient proposal, so the reel the first-touch email PROMISES
    // ("being prepared and will be sent shortly") shipped only if a human
    // happened to approve it.
    //
    // The gate is `ai_isa_settings` through the ONE resolver (§6), and it is
    // asked HERE as well as on the cron so an authorised brokerage's reel goes
    // out at completion rather than up to a cron tick later. `releaseDueLeadTouches`
    // re-runs consent, suppression, the touch cap and the compliance gate before
    // anything is sent, and a brokerage that requires approval (the DEFAULT, and
    // the live column default) leaves the row exactly where it is.
    const { resolveLeadSettingsResolution, leadAutoSendVerdict, releaseDueLeadTouches } =
      await import("@/lib/ai-isa/lead-action-plan")
    const resolution = await resolveLeadSettingsResolution({ brokerageId: ctx.brokerageId })
    const gate = leadAutoSendVerdict({ resolution, channel: "email" })
    if (gate.mode !== "auto_send") {
      return `proposed the gated 1:1 reel email to the lead (approval ${res.id}) — awaiting a human: ${gate.reason}`
    }
    const released = await releaseDueLeadTouches({ brokerageId: ctx.brokerageId, leadId, supabase: ctx.supabase })
    return released.sent > 0
      ? `sent the 1:1 reel email to the lead — this brokerage authorised AI ISA auto-send (approval ${res.id})`
      : `proposed the gated 1:1 reel email to the lead (approval ${res.id}) — auto-send was authorised but the send did not complete: ${released.decisions.map((d) => d.reason).join("; ").slice(0, 200)}`
  },
  // Asset Manager → Campaign Orchestrator: a CONTACT's situational reel FINISHED. The
  // Orchestrator (the manager that SENDS it) proposes ONE gated, 1:1 email embedding the reel
  // + its thumbnail to that client — personal, never broadcast (it's their CMA/equity/buyer-
  // match reel). Side-aware audience (buyer/seller). A human approves before send. Idempotent
  // per (contact, reel).
  "campaign_orchestrator:contact_outreach_ready": async (signal, ctx) => {
    const contactId = (signal.payload?.contact_id as string | undefined) ?? null
    const videoUrl = (signal.payload?.video_url as string | undefined) ?? null
    if (!contactId || !videoUrl) return null
    const { data: contact } = await ctx.supabase.from("contacts")
      .select("id, first_name, contact_type").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    // (wave 154, lane 154H2 — lane 154H gap 4) A LATE REEL NEVER LANDS ON TOP OF ITS ALTERNATE. When the milestone's durable
    // follow-on (orchestrator_tasks next_action_follow_on, lib/sphere/lifetime-touch-arbitration.ts) already COMPLETED with an
    // alternate (the render was late or failed, so the greeting went another way under the same attribution), this reel is that
    // milestone's late render: proposing it would be a second delivery for one moment. Same render (the follow-on's
    // agent_intro_videos row → video_project_id = this signal's entity) or the same milestone kind this UTC year. Unreadable → held.
    {
      const { data: fos, error: foErr } = await ctx.supabase.from("orchestrator_tasks").select("id, payload, updated_at")
        .eq("brokerage_id", ctx.brokerageId).eq("task_type", "next_action_follow_on").eq("status", "completed").order("updated_at", { ascending: false }).limit(100)
      if (foErr) return `held: the contact's follow-on record could not be read (${foErr.message}) — no reel proposed on top of a possible alternate`
      const alternates = ((fos ?? []) as Array<{ payload: Record<string, any> | null }>).map((r) => r.payload ?? {})
        .filter((p) => p.subject_type === "contact" && p.subject_id === contactId && p.outcome && p.outcome.alternate)
      if (alternates.length) {
        const introIds = alternates.map((p) => p.actor?.artifact?.table === "agent_intro_videos" ? String(p.actor.artifact.id) : null).filter((x): x is string => !!x)
        let sameRender = false
        if (introIds.length && signal.entityId) {
          const { data: intros, error: inErr } = await ctx.supabase.from("agent_intro_videos").select("id, video_project_id").eq("brokerage_id", ctx.brokerageId).in("id", introIds)
          if (inErr) return `held: the milestone render could not be read (${inErr.message}) — no reel proposed on top of a possible alternate`
          sameRender = ((intros ?? []) as Array<{ video_project_id: string | null }>).some((r) => r.video_project_id === signal.entityId)
        }
        const kind = String(signal.payload?.kind ?? "")
        const year = new Date().getUTCFullYear()
        const sameMilestone = /anniversar/.test(kind) && alternates.some((p) => /anniversar/.test(String(p.source_event?.type ?? "")) && new Date(String(p.source_event?.at ?? "")).getUTCFullYear() === year)
        if (sameRender || sameMilestone) return "skipped: this milestone already reached the contact through its alternate — the late reel is not proposed on top of it"
      }
    }
    const c = contact as { first_name: string | null; contact_type: string | null }
    const firstName = c.first_name || "there"
    const subject = `A quick personal update for you, ${firstName}`
    // ── IDEMPOTENCY, PER VIDEO (m316) ────────────────────────────────────────
    // This deduped on the SUBJECT, which is a CONSTANT string per contact — no
    // kind, no video id, no date — and only on status proposed/approved, which
    // never age out. So a contact received exactly ONE situational reel email,
    // EVER. Every later reel was silently swallowed: a refreshed cut, the same
    // kind a year later, and — because the subject is shared by every
    // contact-addressed reel that routes through this handler — a DIFFERENT
    // KIND entirely. An equity reel was blocked by a buyer-match reel proposed
    // months earlier, and the only escape was the first one being rejected.
    //
    // The thing that must not duplicate is a VIDEO, not a greeting. The body
    // always embeds the url (guaranteed above: the AI draft is post-checked and
    // the link appended if the model dropped it), so that is the honest key.
    const { data: dup } = await ctx.supabase.from("agent_client_messages").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("recipient_contact_id", contactId)
      .ilike("body", `%${videoUrl}%`)
      .in("status", ["proposed", "approved", "sent"]).limit(1).maybeSingle()
    if (dup) return "this exact reel was already proposed to the contact (gated, deduped)"

    const audience: "seller" | "buyer" = c.contact_type === "seller" ? "seller" : "buyer"
    const agentKind = c.contact_type === "seller" ? "listing_concierge" : "shopping_agent"
    const fallbackBody = [
      `Hi ${firstName},`,
      "",
      `I put together a short, personal video just for you — a quick look at what's most relevant to where you are right now. Watch whenever it's convenient:`,
      "",
      videoUrl,
      "",
      `Anything you'd like to dig into, just reply and I'll take it from there.`,
    ].join("\n")
    // AI-WRITTEN them-first body (gateway); deterministic fallback only; link guaranteed.
    let body = fallbackBody
    try {
      const { generatePersonaCopy, realCopyGenerator } = await import("@/lib/kernel/ai-copy")
      const drafted = await generatePersonaCopy(
        { goal: `a short, warm, them-first email introducing a personal situational video to a real-estate ${audience} client — 2-3 sentences, reference where they are, invite them to watch and reply, and nudge them to see it (plus everything) in their portal. Put the exact video link on its own line. No protected-class or age language.`,
          facts: [`Video link: ${videoUrl}`], channel: "email", persona: { name: firstName, audience } },
        { body: fallbackBody }, { generator: realCopyGenerator },
      )
      const d = drafted.body?.trim()
      if (d) body = d.includes(videoUrl) ? d : `${d}\n\n${videoUrl}`
    } catch { /* gateway down → deterministic fallback */ }
    // EVERY TOUCH DRIVES BACK TO THE PORTAL.
    try {
      const { portalCtaHtml } = await import("@/lib/ai-isa/portal-link")
      body = `${body}\n${portalCtaHtml(contactId)}`
    } catch { /* best-effort */ }
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind, entityType: "contact",
      entityId: contactId, recipientContactId: contactId, audience,
      subject, body, channel: "email",
      rationale: `Situational reel finished for ${firstName} — propose the gated 1:1 email embedding it (personal, never broadcast).`,
    }, ctx.supabase)
    return res.ok ? `proposed the gated 1:1 reel email to the contact (approval ${res.id})` : null
  },
  // Shopping Agent → Asset Manager: a home the buyer SAVED changed in a HIGH-EMOTION way (price
  // drop / back on market / coming-soon first-look). The Shopping Agent does NOT make the video —
  // it DELEGATES to the Asset Manager (video director), which commissions a PERSONAL avatar reel
  // from the assigned agent. On completion the existing video-coordination routes
  // contact_outreach_ready → the Campaign Orchestrator (the manager that SENDS). Managers
  // delegating: Shopping decides → Asset creates → Campaign sends. Idempotent per (contact, kind).
  "asset_manager:saved_home_reel_handoff": async (signal, ctx) => {
    const contactId = signal.contactId ?? (signal.entityType === "contact" ? signal.entityId : null)
    const nudgeKind = (signal.payload?.nudge_kind as string | undefined) ?? null
    if (!contactId || !nudgeKind) return null
    const { classifySavedHomeNudge } = await import("@/lib/ai-isa/saved-home-nudge")
    const nudge = classifySavedHomeNudge(nudgeKind)
    if (!nudge) return null
    const { resolveContactPresenterUserId } = await import("@/lib/ai-isa/outreach-identity")
    const agentUserId = await resolveContactPresenterUserId(ctx.supabase, contactId, ctx.brokerageId)
    if (!agentUserId) return "no assigned agent to front the saved-home nudge reel — deferred"
    const { buildSavedHomeNudgeSituation } = await import("@/lib/ai-isa/contact-reel-situation")
    const { commissionVideo } = await import("@/lib/video/video-director")
    const { realCopyGenerator } = await import("@/lib/kernel/ai-copy")
    const r = await commissionVideo(
      buildSavedHomeNudgeSituation({ contactId, nudgeKind: nudge.kind }),
      { brokerageId: ctx.brokerageId, agentUserId, contactId, idempotencyDiscriminator: `nudge:${nudge.kind}`, persona: { audience: "buyer" }, copyGenerator: realCopyGenerator },
      ctx.supabase,
    )
    if (r.status === "already_staged") return `saved-home ${nudge.kind} reel already commissioned (deduped)`
    if (r.ok) return `commissioned the personal ${nudge.kind} avatar reel (${r.compositionId}, gated) — Campaign Orchestrator sends it on completion`
    return r.status === "blocked" ? `saved-home nudge reel blocked at the compliance gate (${(r.violations ?? []).join("; ").slice(0, 120)})` : null
  },
  // Shopping Agent → Campaign Orchestrator: a saved-home change that's lower-emotion (under
  // contract / new match / open house) — no avatar reel, just a warm, persona-aware text nudge.
  // The Campaign Orchestrator is the manager that SENDS, so it owns the gated message (driving to
  // the portal). RealScout sends a generic alert; we send a personal note from the buyer's agent.
  // No-spam: fires on a REAL change to a home they already engaged. Idempotent per (contact,kind).
  "campaign_orchestrator:saved_home_message": async (signal, ctx) => {
    const contactId = signal.contactId ?? (signal.entityType === "contact" ? signal.entityId : null)
    const nudgeKind = (signal.payload?.nudge_kind as string | undefined) ?? null
    if (!contactId || !nudgeKind) return null
    const { classifySavedHomeNudge } = await import("@/lib/ai-isa/saved-home-nudge")
    const nudge = classifySavedHomeNudge(nudgeKind)
    if (!nudge) return null
    const { data: contact } = await ctx.supabase.from("contacts")
      .select("id, first_name, contact_type").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    const c = contact as { first_name: string | null; contact_type: string | null }
    const firstName = c.first_name || "there"
    const subject = nudge.headline

    const { data: dup } = await ctx.supabase.from("agent_client_messages").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("recipient_contact_id", contactId)
      .eq("subject", subject).in("status", ["proposed", "approved", "sent"]).limit(1).maybeSingle()
    if (dup) return `saved-home ${nudge.kind} message already proposed for this contact (deduped)`

    const fallbackBody = `Hi ${firstName}, ${nudge.headline.toLowerCase()}. Want to take a look together? Everything's waiting in your portal.`
    let body = fallbackBody
    try {
      const { generatePersonaCopy, realCopyGenerator } = await import("@/lib/kernel/ai-copy")
      const audience = c.contact_type === "seller" ? "seller" : "buyer"
      const drafted = await generatePersonaCopy(
        { goal: `a short, warm, them-first note to a real-estate ${audience} client: ${nudge.angle} ~50-70 words. No protected-class or age language, no exact price.`,
          facts: [], channel: "email", persona: { name: firstName, audience } },
        { body: fallbackBody }, { generator: realCopyGenerator },
      )
      if (drafted.body?.trim()) body = drafted.body.trim()
    } catch { /* gateway down → deterministic fallback */ }
    try {
      const { portalCtaHtml } = await import("@/lib/ai-isa/portal-link")
      body = `${body}\n${portalCtaHtml(contactId)}`
    } catch { /* best-effort */ }

    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "campaign_orchestrator", entityType: "contact",
      entityId: contactId, recipientContactId: contactId, audience: c.contact_type === "seller" ? "seller" : "buyer",
      subject, body, channel: "email",
      rationale: `Saved-home ${nudge.kind} (${nudge.urgency}) — personal nudge that drives back to the portal; a human approves before send.`,
    }, ctx.supabase)
    return res.ok ? `proposed the personal ${nudge.kind} nudge to the buyer (portal-driving, gated)` : null
  },
  // AI ISA → Campaign Orchestrator: the manager decided a person's NEXT-BEST TOUCH is the
  // passive newsletter (the nurture downshift — stop pestering with 1:1s, keep value flowing).
  // The Orchestrator OWNS the content channel, so the ISA hands the relationship over: ensure
  // they're enrolled (idempotent; honors unsubscribe + opt-out). Works for BOTH leads and
  // contacts (audience in the payload). Managers working together on the newsletter channel.
  "campaign_orchestrator:newsletter_touch_handoff": async (signal, ctx) => {
    const audience = (signal.payload?.audience as string | undefined) ?? "contact"
    const contactId = signal.contactId ?? (signal.payload?.contact_id as string | undefined) ?? null
    const leadId = (signal.payload?.lead_id as string | undefined) ?? (signal.entityType === "lead" ? signal.entityId : null)
    try {
      if (audience === "lead" && leadId) {
        const { enrollLeadInNewsletter } = await import("@/lib/content/newsletter-enrollment")
        const r = await enrollLeadInNewsletter({ leadId, brokerageId: ctx.brokerageId }, ctx.supabase)
        return `newsletter handoff for lead — ${r.reason}${r.enrolled ? " (now nurturing via content)" : ""}`
      }
      if (contactId) {
        const { enrollContactInNewsletter } = await import("@/lib/content/newsletter-enrollment")
        const r = await enrollContactInNewsletter({ contactId, brokerageId: ctx.brokerageId }, ctx.supabase)
        return `newsletter handoff for contact — ${r.reason}${r.enrolled ? " (now nurturing via content)" : ""}`
      }
    } catch (e) {
      return `newsletter handoff failed: ${e instanceof Error ? e.message : String(e)}`
    }
    return null
  },
  // Deal Coordinator → Finance Manager: a deal worsened and the LOAN side is the risk. Finance
  // opens a drive-to-done task (assigned to the TC) and keeps the TC + agent aware — work the
  // loan, confirm the clear-to-close ETA. NOT the broker (operational). Part of the Deal-Save Huddle.
  "finance_manager:deal_save_huddle": async (signal, ctx) => {
    if (!signal.entityId) return null
    const play = (signal.payload?.play as string | undefined) ?? "Work the financing side and confirm the clear-to-close ETA."
    const cats = (signal.payload?.categories as string[] | undefined) ?? []
    const { resolveTransactionTeamUsers, notifyDealTeam } = await import("@/lib/kernel/deal-save-huddle")
    const team = await resolveTransactionTeamUsers(ctx.supabase, signal.entityId, ctx.brokerageId)
    const priority = signal.payload?.risk_level === "critical" ? "high" : "medium"
    const title = `[Deal-Save Huddle · Finance] ${cats.join(", ") || "financing"}`
    const { data: dup } = await ctx.supabase.from("transaction_tasks").select("id")
      .eq("transaction_id", signal.entityId).eq("title", title).in("status", ["pending", "in_progress"]).limit(1).maybeSingle()
    let opened = false
    if (!dup) {
      const { error } = await ctx.supabase.from("transaction_tasks").insert({
        transaction_id: signal.entityId, brokerage_id: ctx.brokerageId, title, description: play,
        priority, category: "financing", ai_generated: true, status: "pending",
        assigned_user_id: team.coordinatorUserId ?? null,
      })
      opened = !error
    }
    await notifyDealTeam(ctx.supabase, {
      team, brokerageId: ctx.brokerageId, transactionId: signal.entityId,
      type: "deal_save_huddle", title: "Deal at risk — financing", body: play, priority: priority as "high" | "medium",
    })
    return opened ? "opened a financing drive-to-done task (TC + agent notified)" : "financing task already open; TC + agent kept aware"
  },
  // Deal Coordinator → Finance Manager: an URGENT closing pending action owned by the LENDER
  // (e.g. clear-to-close not received N days out). Finance opens a gated drive-to-done task — not
  // a buried dashboard item. From closing-orchestration; routed by suggested_recipient='lender'.
  "finance_manager:transaction_action_pending": async (signal, ctx) => {
    if (!signal.entityId) return null
    const headline = (signal.payload?.headline as string | undefined) ?? signal.message
    const detail = (signal.payload?.detail as string | undefined) ?? ""
    const actionType = (signal.payload?.actionType as string | undefined) ?? "closing_action"
    const title = `[Closing · Finance] ${headline}`.slice(0, 180)
    const { resolveTransactionTeamUsers } = await import("@/lib/kernel/deal-save-huddle")
    const team = await resolveTransactionTeamUsers(ctx.supabase, signal.entityId, ctx.brokerageId)
    const { data: dup } = await ctx.supabase.from("transaction_tasks").select("id")
      .eq("transaction_id", signal.entityId).eq("title", title).in("status", ["pending", "in_progress"]).limit(1).maybeSingle()
    if (dup) return "closing finance task already open (deduped)"
    const { error } = await ctx.supabase.from("transaction_tasks").insert({
      transaction_id: signal.entityId, brokerage_id: ctx.brokerageId, title, description: detail || headline,
      priority: signal.payload?.severity === "urgent" ? "high" : "medium", category: "closing",
      ai_generated: true, status: "pending", assigned_user_id: team.coordinatorUserId ?? null,
    })
    return error ? null : `opened a gated closing task for the lender item (${actionType})`
  },
  // Deal Coordinator → Compliance Officer: an URGENT closing pending action owned by a
  // deadline-bearing vendor (title/escrow/inspection). Compliance flags the TC + agent so the
  // deadline exposure doesn't lapse unseen. From closing-orchestration.
  "compliance_officer:transaction_action_pending": async (signal, ctx) => {
    if (!signal.entityId) return null
    const headline = (signal.payload?.headline as string | undefined) ?? signal.message
    const detail = (signal.payload?.detail as string | undefined) ?? ""
    const { resolveTransactionTeamUsers, notifyDealTeam } = await import("@/lib/kernel/deal-save-huddle")
    const team = await resolveTransactionTeamUsers(ctx.supabase, signal.entityId, ctx.brokerageId)
    const notified = await notifyDealTeam(ctx.supabase, {
      team, brokerageId: ctx.brokerageId, transactionId: signal.entityId,
      type: "transaction_action_pending", title: `Closing deadline exposure — ${headline}`.slice(0, 120),
      body: detail || headline, priority: "high",
    })
    return notified > 0 ? `flagged the closing deadline exposure to the TC + agent (${notified})` : "deadline exposure noted (no TC/agent resolved)"
  },
  // Deal Coordinator → Finance Manager: a financing client's rate lock is expiring vs the close
  // date. Finance opens a gated drive-to-done task — confirm an extension/relock before the rate
  // (or the deal) is lost. Was feed-only ("worth watching"); now actioned.
  "finance_manager:rate_lock_watch": async (signal, ctx) => {
    if (!signal.entityId) return null
    const status = (signal.payload?.status as string | undefined) ?? "expiring"
    const days = signal.payload?.daysToExpiry as number | undefined
    const title = "[Rate Lock] confirm extension / relock"
    const { data: dup } = await ctx.supabase.from("transaction_tasks").select("id")
      .eq("transaction_id", signal.entityId).eq("title", title).in("status", ["pending", "in_progress"]).limit(1).maybeSingle()
    if (dup) return "rate-lock task already open (deduped)"
    const { error } = await ctx.supabase.from("transaction_tasks").insert({
      transaction_id: signal.entityId, brokerage_id: ctx.brokerageId, title,
      description: `Rate lock ${status}${typeof days === "number" ? ` (${days}d to expiry)` : ""}. Confirm extension status/cost with the lender or prepare to relock before close.`,
      priority: status === "expired" ? "high" : "medium", category: "financing", ai_generated: true, status: "pending",
    })
    return error ? null : "opened a rate-lock financing task (confirm extension/relock)"
  },
  // Deal Coordinator → Compliance Officer: a deal worsened and the DEADLINE/CONTINGENCY clock is
  // the risk. Compliance flags the exposure to the TC + agent (the people who work the deal — NOT
  // the broker) so a slipping contingency never lapses unseen. Part of the Deal-Save Huddle.
  // Recruiting Manager → Compliance Officer: an agent's license/CE/ethics readiness sweep found a
  // BLOCKER. The Compliance Officer (regulatory owner) records the exposure in the compliance ledger
  // (compliance_flags) so it's tracked + auditable, not just a transient reminder. Idempotent — one open
  // flag per (agent, license_readiness_blocker); resolves when the agent clears.
  "compliance_officer:license_lapsing": async (signal, ctx) => {
    const agentId = signal.entityId
    if (!agentId) return null
    const codes = Array.isArray(signal.payload?.codes) ? (signal.payload!.codes as string[]) : []
    const agentName = (signal.payload?.agentName as string | undefined) ?? "An agent"
    const { data: existing } = await ctx.supabase.from("compliance_flags")
      .select("id").eq("brokerage_id", ctx.brokerageId).eq("agent_id", agentId)
      .eq("violation_type", "license_readiness_blocker").eq("status", "flagged").limit(1).maybeSingle()
    if (existing) return "license exposure already on the compliance ledger (open)"
    const { error } = await ctx.supabase.from("compliance_flags").insert({
      brokerage_id: ctx.brokerageId, agent_id: agentId,
      violation_type: "license_readiness_blocker", content_type: "agent_license",
      flagged_content: `${agentName}: ${codes.join(", ") || "license/CE/ethics blocker"} — agent is not legally clear to transact.`,
      severity: "critical", status: "flagged", detected_at: new Date().toISOString(),
    })
    return error ? null : `recorded the license exposure on the compliance ledger (${codes.join(", ") || "blocker"})`
  },
  "compliance_officer:deal_save_huddle": async (signal, ctx) => {
    if (!signal.entityId) return null
    const play = (signal.payload?.play as string | undefined) ?? "Verify the contingency clock; flag any slipping deadline."
    const { resolveTransactionTeamUsers, notifyDealTeam } = await import("@/lib/kernel/deal-save-huddle")
    const team = await resolveTransactionTeamUsers(ctx.supabase, signal.entityId, ctx.brokerageId)
    const notified = await notifyDealTeam(ctx.supabase, {
      team, brokerageId: ctx.brokerageId, transactionId: signal.entityId,
      type: "deal_save_huddle", title: "Deal at risk — deadline/contingency exposure", body: play, priority: "high",
    })
    return notified > 0 ? `flagged the deadline/contingency exposure to the TC + agent (${notified})` : "deadline exposure noted (no TC/agent resolved to notify)"
  },
    // Recruiting Manager → Deal Coordinator: a recruit just became an ACTIVE AGENT (no
  // contacts yet — the rule). The Deal Coordinator sets up first-deal onboarding support:
  // assigns the published agent-audience learning path + welcomes the new agent.
  "deal_coordinator:recruit_activated": async (signal, ctx) => {
    const agentUserId = (signal.payload?.user_id as string | undefined) ?? null
    if (!agentUserId) return null
    // Assign up to 3 published agent-audience learning modules (idempotent per
    // uq_la_agent_module via upsert-ignore).
    const { data: mods } = await ctx.supabase
      .from("learning_modules")
      .select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("status", "published")
      .contains("audience_roles", ["agent"])
      .limit(3)
    let assigned = 0
    for (const m of (mods ?? []) as Array<{ id: string }>) {
      const { error } = await ctx.supabase.from("learning_assignments").upsert({
        brokerage_id: ctx.brokerageId, module_id: m.id, agent_user_id: agentUserId,
        status: "open", signal_source: "recruit_activated",
      }, { onConflict: "agent_user_id,module_id", ignoreDuplicates: true })
      if (!error) assigned += 1
    }
    // Welcome the new agent with their first-deal support kickoff.
    // Blind-spot burn-down (lane 75D, notification fan-out census) — read
    // the error the SAME way every other write in this file already does.
    const { error: welcomeError } = await ctx.supabase.from("notifications").insert({
      user_id: agentUserId, brokerage_id: ctx.brokerageId, type: "agent_onboarding",
      title: "Welcome aboard — your first-deal support is ready",
      body: assigned > 0
        ? `Your onboarding learning path (${assigned} module${assigned === 1 ? "" : "s"}) is assigned. The Deal Coordinator has your back on your first transaction.`
        : "The Deal Coordinator has your back on your first transaction — your onboarding kickoff is ready.",
      entity_type: "recruit", entity_id: signal.entityId, priority: "medium", is_read: false,
    })
    return welcomeError
      ? `assigned ${assigned} onboarding module(s) — welcome notification failed`
      : `assigned ${assigned} onboarding module(s) + welcomed the new agent`
  },
    "listing_concierge:isa_call_appointment": async (signal, ctx) => {
    if (!signal.contactId) return null
    const fallback = {
      subject: "Looking forward to our appointment",
      body: "Great speaking with you! Ahead of our appointment I'll prepare a current market position for your home — reply here with anything you'd like me to cover.",
    }
    const { generateSellerHandlerCopy } = await import("@/lib/agents/seller-handler-copy")
    const msg = await generateSellerHandlerCopy({
      brokerageId: ctx.brokerageId, contactId: signal.contactId,
      purpose: "Warmly follow up after the seller booked a listing appointment on a call — let them know you'll prepare a current market position for their home and invite anything they'd like covered. No pressure.",
      ctas: ["Reply with anything you'd like me to cover at our appointment"],
      fallback,
    }, ctx.supabase)
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "listing_concierge", entityType: "contact",
      entityId: signal.contactId, recipientContactId: signal.contactId, audience: "seller",
      subject: msg.subject, body: msg.body,
      rationale: `AI ISA booked an appointment on a dial-batch call — listing prep follow-up (signal ${signal.signalType}).`,
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed seller prep follow-up (gate message ${res.id})` : null
  },
  // AI ISA — Data Steward → AI ISA: the Listing Inventory Radar promoted a bench-scraped
  // hot seller candidate THROUGH THE GATE into a `leads` row (ai_isa_owner=true, NO portal —
  // NOT a contact) and carried the seller-intent score + reasons onto the lead. This is the
  // DEFAULT route for a raw scraped seller lead: the AI ISA owns it, so the bus PRIORITIZES it
  // for qualification (lead_score floor already stamped by the runner; here we record the
  // prioritization on the ISA activity ledger). It NEVER proposes a PORTAL client message — the
  // lead is not a contact. It DOES extend a channel-appropriate, VERIFICATION-GATED nurture push
  // (the conversion play lead→contact) on the lead's OWN verified channels: when
  // leads.email_verified, a Director "thinking of selling?" reel is commissioned + its EMAIL
  // delivery PROPOSED (agent_client_messages, gated); when leads.mailing_address_verified, a
  // POSTCARD is PROPOSED (direct_mail_campaigns approval_status='pending', carrying its QR).
  // Each channel is independent + idempotent per (lead, channel); a false/missing flag → that
  // channel is skipped honestly; NOTHING auto-sends. The seller portal relationship still only
  // begins after AI ISA qualifies → conversion → contact (the listing_concierge path).
  "ai_isa:seller_intent_hot": async (signal, ctx) => {
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const leadId = (p.lead_id as string | undefined) ?? null
    if (!leadId) return null
    const intentScore = typeof p.intent_score === "number" ? p.intent_score : 0
    const reasons = Array.isArray(p.reasons) ? (p.reasons as string[]) : []
    const propertyAddress = (p.property_address as string | undefined) ?? null

    // Confirm the gated lead exists + is ISA-owned and not a contact (defensive — the runner
    // promotes through the gate; we never act on a non-existent or already-converted lead here).
    const { data: lead } = await ctx.supabase
      .from("leads")
      .select("id, ai_isa_owner, contact_id, lead_score")
      .eq("id", leadId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const l = lead as { ai_isa_owner?: boolean; contact_id?: string | null; lead_score?: number | null } | null
    if (!l || l.contact_id) return null // converted/contact-backed → not this handler's job

    // Record the prioritization on the AI-ISA activity ledger so the lead surfaces ahead of
    // the queue for qualification. No client message, no reel — a lead is not a contact.
    const { error } = await ctx.supabase.from("ai_isa_activities").insert({
      brokerage_id: ctx.brokerageId,
      lead_id: leadId,
      activity_type: "seller_intent_prioritized",
      summary: `Listing Inventory Radar: seller-intent ${(intentScore * 100).toFixed(0)}/100${propertyAddress ? ` (${propertyAddress})` : ""} — prioritized for qualification.`,
      qualifying_response: { source: "listing_inventory_radar", intent_score: intentScore, reasons, property_address: propertyAddress },
      created_at: new Date().toISOString(),
    })
    if (error) return null
    // Bump last_activity_at so the ISA workspace queue (ordered by it) floats this lead up.
    await sentinelWrite(ctx.supabase, ctx.supabase.from("leads")
      .update({ last_activity_at: new Date().toISOString(), updated_at: new Date().toISOString() })
      .eq("id", leadId).eq("brokerage_id", ctx.brokerageId), { table: "leads", flow: "leads_write", reason: "queue-priority bump; the manager signal already landed" })

    const actions = [`prioritized ISA-owned lead ${leadId} for seller-intent qualification (${(intentScore * 100).toFixed(0)}/100)`]

    // ── NURTURE OUTREACH (additive, GATED, VERIFICATION-conditioned) ──
    // The lead is not a contact (no portal). The conversion push lead→contact goes
    // out on the LEAD's verified channels only: a Director "thinking of selling?"
    // reel EMAILED when leads.email_verified, a POSTCARD when
    // leads.mailing_address_verified. Each channel is independent + idempotent per
    // (lead, channel); a false/missing flag → that channel is skipped honestly.
    // NOTHING auto-sends — each channel proposes a GATED deliverable a human approves.
    // Requires a real agent on the brokerage (ai_video_projects.agent_id FK → users.id
    // + qr_codes.agent_id); honest skip when absent.
    try {
      const { data: agentRow } = await ctx.supabase
        .from("agents").select("user_id")
        .eq("brokerage_id", ctx.brokerageId).not("user_id", "is", null)
        .limit(1).maybeSingle()
      const agentUserId = (agentRow as { user_id?: string } | null)?.user_id ?? null
      if (agentUserId) {
        const { proposeLeadNurture } = await import("@/lib/ai-isa/lead-nurture")
        const nurture = await proposeLeadNurture(
          { brokerageId: ctx.brokerageId, leadId, agentUserId, intentScore, propertyAddress },
          ctx.supabase,
        )
        if (nurture.actions.length > 0) actions.push(...nurture.actions)
        else if (!nurture.channels.email && !nurture.channels.postcard) {
          actions.push("no verified channel (email/mailing address) — prioritized only, no outreach proposed")
        }
      } else {
        actions.push("no agent on the brokerage — prioritized only (reel/QR need a real agent)")
      }
    } catch (e) {
      console.error("[ai_isa:seller_intent_hot] lead-nurture skipped:", (e as Error).message)
    }

    return `${actions.join("; ")} (not a contact — EMAIL + DIRECT MAIL only, no portal card)`
  },
  // LISTING INVENTORY RADAR — Data Steward → Listing Concierge: a seller candidate that has
  // ALREADY converted to a CRM contact (portal-eligible, post-qualification) scored HOT. ONLY
  // a contact-backed candidate reaches this handler (the runner routes non-contacts to ai_isa).
  // The Listing Concierge turns it into GATED seller deliverables: (1) a "thinking of selling?"
  // brief into the approval gate (audience 'agent'); (2) when a real agent exists, a gated CMA
  // flag + a Director-commissioned listing/explainer reel. Nothing auto-sends; each enrichment
  // honestly skips when its prerequisite (agent / key) is absent. A non-contact NEVER lands here.
  "listing_concierge:seller_intent_hot": async (signal, ctx) => {
    if (!signal.entityId) return null
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const intentScore = typeof p.intent_score === "number" ? p.intent_score : 0
    const propertyAddress = (p.property_address as string | undefined) ?? null
    const reasons = Array.isArray(p.reasons) ? (p.reasons as string[]) : []
    const contactBacked = p.contact_backed === true && !!signal.contactId

    // GUARD: this is the contact-backed seller path ONLY. A raw scraped lead that is not yet
    // a CRM contact must never receive a client-facing seller deliverable — it routes to
    // ai_isa instead. Refuse to act on a non-contact (defends the gate even if mis-routed).
    if (!contactBacked) return null

    const actions: string[] = []

    // (1) GATED "thinking of selling?" prospecting brief — audience 'agent'.
    const { composeProspectingBriefFallback } = await import("@/lib/kernel/prospecting-brief-fallback")
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const briefBody = composeProspectingBriefFallback({
      rawLeadId: signal.entityId,
      signals: { source: (p.source as string) ?? "" },
      propertyAddress,
      intentScore,
      reasons,
    } as any)
    const brief = await proposeClientMessage({
      brokerageId: ctx.brokerageId,
      agentKind: "listing_concierge",
      entityType: "raw_scraped_lead",
      entityId: signal.entityId,
      recipientContactId: signal.contactId, // contact-backed only
      audience: "agent",
      subject: `Seller-intent radar: ${propertyAddress ?? "a high-intent listing candidate"}`,
      body: briefBody,
      rationale: `LISTING INVENTORY RADAR — seller candidate (CRM contact) scored ${(intentScore * 100).toFixed(0)}/100 intent; "thinking of selling?" play proposed (gated, agent audience; owner is a CRM contact, consent respected).`,
      channel: "portal",
    }, ctx.supabase)
    if (!brief.ok) return null
    actions.push(`proposed gated 'thinking of selling?' brief (gate message ${brief.id})`)

    // The optional enrichments require a REAL agent on this brokerage (users.id for the
    // video FK + agents.id for the CMA). Resolve once; honest skip when absent.
    if (signal.contactId) {
      const { data: agentRow } = await ctx.supabase
        .from("agents")
        .select("id, user_id")
        .eq("brokerage_id", ctx.brokerageId)
        .not("user_id", "is", null)
        .limit(1)
        .maybeSingle()
      const agentId = (agentRow as { id?: string } | null)?.id ?? null
      const agentUserId = (agentRow as { user_id?: string } | null)?.user_id ?? null

      // (3) DIRECTOR-COMMISSIONED 'thinking of selling?' reel — GATED (pending_review),
      //     keyed on the contact so it's idempotent and never auto-publishes.
      if (agentUserId) {
        try {
          const { commissionVideo } = await import("@/lib/video/video-director")
          const reel = await commissionVideo(
            { kind: "explainer", tier: "solo_agent", targetChannel: "email",
              facts: { topic: "thinking of selling?", property_address: propertyAddress ?? undefined } },
            { brokerageId: ctx.brokerageId, agentUserId, contactId: signal.contactId,
              title: `Thinking of selling? — ${propertyAddress ?? "your home"}` },
            ctx.supabase as any,
          )
          if (reel.ok && (reel.status === "staged" || reel.status === "already_staged")) {
            actions.push(`commissioned a gated 'thinking of selling?' reel (${reel.status})`)
          }
        } catch (e) {
          console.error("[seller_intent_hot] reel commission skipped:", (e as Error).message)
        }
      }

      // (2) Note the gated CMA availability to the agent. We do NOT auto-generate the CMA
      //     here (generateAICMA is an authenticated agent action requiring property facts
      //     the scrape row may not carry) — we surface it as the next gated step in the
      //     brief's rationale. The agent triggers it from the contact with one tap. This
      //     keeps the play honest: no fabricated property specs feeding a valuation.
      actions.push(agentId ? "flagged a gated CMA as the next step (agent-triggered)" : "no agent for CMA — brief only")
    }

    return actions.join("; ")
  },
  // Showing-feedback router → Listing Concierge: the week's buyer-showing feedback on an in-house
  // listing pointed at a PLAY (price pressure / strong interest / presentation). The concierge ACTS:
  // it proposes a GATED seller recommendation (never auto-sent) so the feedback drives the team, not
  // a task that rots in a list. Manager-orchestrated, not linear.
  "listing_concierge:showing_feedback_routed": async (signal, ctx) => {
    if (!signal.contactId) return null // need the seller contact to address the recommendation
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const play = (p.play as string | undefined) ?? null
    const points = Array.isArray(p.coachingPoints) ? (p.coachingPoints as string[]).slice(0, 4) : []
    const addr = (p.property_address as string | undefined) ?? "your home"
    if (!play) return null

    const copy: Record<string, { subject: string; body: string }> = {
      price_pressure: {
        subject: "What this week's showings are telling us",
        body: `I've been reading the feedback from this week's showings on ${addr}, and a pattern is emerging around price. ${points.length ? `Buyers keep mentioning: ${points.join("; ")}. ` : ""}I'd like to walk you through the numbers and a strategic adjustment that gets us in front of the right buyers — do you have a few minutes this week?`,
      },
      strong_interest: {
        subject: "Strong interest on your home this week",
        body: `Good news — the showings on ${addr} are drawing real interest. ${points.length ? `Buyers are responding to: ${points.join("; ")}. ` : ""}While the attention is hot, let's talk about the best way to turn it into offers — whether that's inviting them in or holding firm. When can we connect?`,
      },
      presentation_coaching: {
        subject: "A couple of quick wins before the next showings",
        body: `The feedback on ${addr} is close — a few small presentation tweaks could tip the next buyers over. ${points.length ? `What's coming up: ${points.join("; ")}. ` : ""}These are quick, low-cost fixes. Want me to put together a short prep list?`,
      },
    }
    const fallback = copy[play]
    if (!fallback) return null

    const { generateSellerHandlerCopy } = await import("@/lib/agents/seller-handler-copy")
    const msg = await generateSellerHandlerCopy({
      brokerageId: ctx.brokerageId, contactId: signal.contactId,
      purpose: play === "price_pressure"
        ? `This week's buyer-showing feedback on the seller's home points to a price concern. Warmly ask to walk them through the numbers and a strategic adjustment to reach the right buyers. No pressure.`
        : play === "strong_interest"
        ? `This week's showings drew strong buyer interest in the seller's home. Warmly suggest connecting on the best way to turn that interest into offers.`
        : `The showing feedback is close — a few small presentation tweaks could tip the next buyers. Warmly offer to put together a short, low-cost prep list.`,
      facts: [{ label: "Property", value: addr }, ...(points.length ? [{ label: "What buyers are saying", value: points.join("; ") }] : [])],
      ctas: ["Find a few minutes this week to connect"],
      fallback,
    }, ctx.supabase)

    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "listing_concierge", entityType: "listing",
      entityId: signal.entityId, recipientContactId: signal.contactId, audience: "seller",
      subject: msg.subject, body: msg.body,
      rationale: `SHOWING-FEEDBACK ROUTING — the week's buyer feedback routed the "${play}" play; gated seller recommendation proposed (manager-orchestrated, not a passive task).`,
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a gated "${play}" seller recommendation (message ${res.id})` : null
  },
  // Stall predictor → Listing Concierge: a listing is heading for a stall (DOM past the area's pace,
  // showings drying up, no offers) BEFORE it expires. The concierge gets ahead of it with a GATED
  // seller recommendation — a marketing refresh while there's still time, or an early price
  // conversation. Catching it early is the whole point (relist_recovery is the after-the-fact net).
  "listing_concierge:listing_stall_predicted": async (signal, ctx) => {
    if (!signal.contactId) return null
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const play = (p.play as string | undefined) ?? null
    const reasons = Array.isArray(p.reasons) ? (p.reasons as string[]).slice(0, 3) : []
    const addr = (p.property_address as string | undefined) ?? "your home"
    if (!play || play === "hold") return null

    const copy: Record<string, { subject: string; body: string }> = {
      marketing_refresh: {
        subject: "Let's get fresh eyes on your home",
        body: `I'm watching the activity on ${addr} closely and want to get ahead of something before it becomes an issue. ${reasons.length ? `What I'm seeing: ${reasons.join("; ")}. ` : ""}I'd like to refresh the marketing — new photos in the feed, a fresh push to buyers, maybe a new reel — to put it back in front of the right people. Can I run that for you this week?`,
      },
      price_strategy: {
        subject: "A quick strategy check on your listing",
        body: `I want to get ahead of the numbers on ${addr} before it sits too long. ${reasons.length ? `What I'm seeing: ${reasons.join("; ")}. ` : ""}Homes that linger get stale in buyers' minds, so I'd rather make a smart, proactive move now than react later. Do you have a few minutes to talk strategy this week?`,
      },
    }
    const fallback = copy[play]
    if (!fallback) return null

    const { generateSellerHandlerCopy } = await import("@/lib/agents/seller-handler-copy")
    const msg = await generateSellerHandlerCopy({
      brokerageId: ctx.brokerageId, contactId: signal.contactId,
      purpose: play === "marketing_refresh"
        ? `The seller's listing is heading toward a stall before it expires. Warmly, proactively offer to refresh the marketing (new photos in the feed, a fresh push to buyers, a new reel) to put it back in front of the right people. No alarm, no pressure.`
        : `The seller's listing risks sitting too long. Warmly, proactively suggest a quick strategy conversation to make a smart move now rather than react later. No alarm, no pressure.`,
      facts: [{ label: "Property", value: addr }, ...(reasons.length ? [{ label: "What I'm seeing", value: reasons.join("; ") }] : [])],
      ctas: ["Find a few minutes this week to talk strategy"],
      fallback,
    }, ctx.supabase)

    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "listing_concierge", entityType: "listing",
      entityId: signal.entityId, recipientContactId: signal.contactId, audience: "seller",
      subject: msg.subject, body: msg.body,
      rationale: `LISTING-STALL PREDICTOR — predicted a stall (${(p.risk as string) ?? "elevated"} risk) BEFORE expiry; gated "${play}" recommendation proposed so the team gets ahead of it (manager-orchestrated, early).`,
      channel: "portal",
    }, ctx.supabase)
    // INVENTORY → DEMAND: a stalling listing is a BUYER opportunity — a stall often precedes a
    // price move, and the buyers who SAVED this home should hear there's fresh room before
    // others notice. Hand off to the Shopping Agent to re-prospect those savers. The seller
    // nudge above is no longer a solo play — the two sides of the team work the stall together.
    if (signal.entityId) {
      await publishManagerSignal({
        brokerageId: ctx.brokerageId, fromManager: "listing_concierge", toManager: "shopping_agent",
        signalType: "listing_stall_reprospect",
        message: `${addr} is stalling — re-prospecting the buyers who saved it (a stall often precedes a price move).`,
        entityType: "listing", entityId: signal.entityId, contactId: null,
        payload: { property_address: addr, play, reasons },
      }, ctx.supabase)
      // DELIBERATIVE EMITTER (round 36, listing_demand_bridge): the predictor called a PRICE
      // conversation — the exact seller-price-vs-buyer-demand dispute the registry marks
      // deliberative. Raise the governed referral so the co-managers ARGUE the price move
      // (grounded positions + one rebuttal round + resolution + honest dissent) before the
      // principals act. Recency-deduped per listing over the bus ledger; best-effort — the
      // seller play above already reached the humans.
      if (play === "price_strategy") {
        try {
          const { raiseReferralDeduped } = await import("@/lib/managers/cross-referral")
          await raiseReferralDeduped({
            brokerageId: ctx.brokerageId, fromManager: "listing_concierge", toManager: "shopping_agent",
            collabDomain: "listing_demand_bridge",
            ask: `${addr} is heading for a stall and the predictor recommends a price conversation` +
              `${reasons.length ? ` (${reasons.join("; ")})` : ""}. Argue the price move: the seller side's list-price case vs the demand evidence (saves, alerts, live offers).`,
            entityType: "listing", entityId: signal.entityId,
            payload: { property_address: addr },
            dedupe: { stall_price_listing_id: signal.entityId },
          }, ctx.supabase)
        } catch { /* best-effort — never blocks the stall play */ }
      }
    }
    return res.ok ? `proposed a gated early "${play}" recommendation + handed the stall to the Shopping Agent to re-prospect savers` : null
  },
  // Listing Concierge → Shopping Agent: a listing is STALLING (the early predictor, before any
  // price cut). Inventory tells demand: the buyers who SAVED this home should hear there's fresh
  // room now (a stall frequently precedes a price move). Re-match each saver with a GATED buyer
  // alert — the same capped, never-autonomous pattern as price_reduced. Two sides working a stall.
  "shopping_agent:listing_stall_reprospect": async (signal, ctx) => {
    if (!signal.entityId) return null
    const addr = (signal.payload?.property_address as string | undefined) ?? "a home you saved"
    const { data: savers } = await ctx.supabase
      .from("saved_properties")
      .select("contact_id")
      .eq("brokerage_id", ctx.brokerageId).eq("listing_id", signal.entityId)
      .eq("dismissed", false).not("contact_id", "is", null)
      .limit(5)
    const rows = (savers ?? []) as Array<{ contact_id: string }>
    if (rows.length === 0) return "no saved-property buyers to re-prospect on the stall"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    let proposed = 0
    for (const r of rows) {
      const res = await proposeClientMessage({
        brokerageId: ctx.brokerageId, agentKind: "shopping_agent", entityType: "listing",
        entityId: signal.entityId, recipientContactId: r.contact_id, audience: "buyer",
        subject: "A home you saved may be worth a fresh look",
        body: `${addr} has been on the market a little while now — which often means there's room to talk. If you're still interested, this could be a good moment to take a closer look before any change brings out other buyers. Reply here and I'll set up a showing.`,
        rationale: `Listing-stall re-prospect — gated buyer alert for a saver (a stall often precedes a price move); inventory→demand team play.`,
        channel: "portal",
      }, ctx.supabase)
      if (res.ok) proposed += 1
    }
    return proposed > 0 ? `re-prospected ${proposed} saved-property buyer${proposed === 1 ? "" : "s"} on the stall (gated)` : null
  },
  // Buyer-stall predictor → Shopping Agent: a buyer has toured a lot with no offer (fatigue /
  // expectations / drifting away). The Shopping Agent resets the conversation with a GATED buyer
  // message — recalibrate expectations, or re-energize with fresh matches. Never auto-sent.
  "shopping_agent:buyer_stall_predicted": async (signal, ctx) => {
    if (!signal.contactId) return null
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const play = (p.play as string | undefined) ?? null
    const reasons = Array.isArray(p.reasons) ? (p.reasons as string[]).slice(0, 2) : []
    if (!play || play === "hold") return null

    const copy: Record<string, { subject: string; body: string }> = {
      recalibrate: {
        subject: "Let's find your home faster",
        body: `We've seen some great homes together, and I want to make sure we're zeroed in on the one that's truly right for you. ${reasons.length ? `I've noticed ${reasons.join("; ")}. ` : ""}Could we take 15 minutes to revisit your must-haves and the numbers? Sometimes a small adjustment to the target opens up exactly what you're looking for — and I'd rather get you there sooner than later.`,
      },
      re_energize: {
        subject: "A fresh look — new homes for you",
        body: `It's been a little while since we were out looking, and the inventory has shifted. ${reasons.length ? `${reasons.join("; ")}. ` : ""}I'd love to pull a fresh set of homes matched to what you described and get you back out there. Want me to put together a new short list this week?`,
      },
    }
    const msg = copy[play]
    if (!msg) return null

    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "shopping_agent", entityType: "contact",
      entityId: signal.contactId, recipientContactId: signal.contactId, audience: "buyer",
      subject: msg.subject, body: msg.body,
      rationale: `BUYER-STALL PREDICTOR — buyer touring without writing an offer; gated "${play}" reset proposed so the agent gets ahead of fatigue/drift (manager-orchestrated).`,
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a gated buyer "${play}" reset (message ${res.id})` : null
  },
  // Loan-milestone sync → Deal Coordinator: a financing milestone landed. Keep the buyer + agent on
  // the same page — propose a GATED buyer update (when the milestone is buyer-appropriate) and notify
  // the agent. A denial NEVER auto-messages the buyer (sensitive — the agent calls personally).
  "deal_coordinator:loan_milestone": async (signal, ctx) => {
    if (!signal.contactId) return null
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const audience = (p.audience as string | undefined) ?? "agent"
    const buyerMessage = (p.buyerMessage as string | null | undefined) ?? null
    const agentNote = (p.agentNote as string | undefined) ?? null
    const milestone = (p.milestone as string | undefined) ?? "update"
    const actions: string[] = []

    // (1) Gated buyer update — only when the plan provides one (denials carry null).
    if ((audience === "buyer" || audience === "both") && buyerMessage) {
      const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
      const res = await proposeClientMessage({
        brokerageId: ctx.brokerageId, agentKind: "deal_coordinator", entityType: "contact",
        entityId: signal.contactId, recipientContactId: signal.contactId, audience: "buyer",
        subject: "An update on your loan",
        body: buyerMessage,
        rationale: `LOAN-MILESTONE SYNC — "${milestone}" milestone; gated buyer update so they're never in the dark.`,
        channel: "portal",
      }, ctx.supabase)
      if (res.ok) actions.push(`proposed a gated buyer loan update (message ${res.id})`)
    }

    // (2) Notify the agent (the prompt to act / the sensitive-call flag).
    if (agentNote) {
      const agentUserId = await resolveLoanAgentUser(ctx.supabase, signal.contactId)
      if (agentUserId) {
        const { error } = await ctx.supabase.from("notifications").insert({
          user_id: agentUserId, brokerage_id: ctx.brokerageId,
          title: `Loan update: ${milestone.replace(/_/g, " ")}`, body: agentNote,
          type: "loan_milestone", entity_type: "contact", entity_id: signal.contactId,
          priority: milestone === "denied" || milestone === "delay" ? "high" : "medium", is_read: false,
        })
        if (!error) actions.push("notified the agent")
      }
    }
    return actions.length ? actions.join("; ") : null
  },
  // Inbound seller intent → Listing Concierge: a homeowner asked "what's my home worth" (a home-value
  // tool / valuation magnet) — the strongest INBOUND seller signal. The concierge responds like a
  // human listing lead: a GATED follow-up offering a precise CMA beyond the instant estimate. Never
  // auto-sent. (Distinct from the outbound scraped seller_intent_hot, which is raw-lead-shaped.)
  "listing_concierge:home_value_seller_intent": async (signal, ctx) => {
    if (!signal.contactId) return null
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const addr = (p.property_address as string | undefined) ?? "your home"
    const est = typeof p.estimated_value === "number" ? p.estimated_value : null
    const estLine = est ? ` The instant tool put it around $${Math.round(est).toLocaleString()}, but` : " The instant estimate is a starting point —"

    const fallback = {
      subject: `A precise value for ${addr}`,
      body: `Thanks for checking your home's value!${estLine} an automated number can't see what makes ${addr} special — recent upgrades, the exact block, how it shows. I'd be glad to put together a precise, no-obligation comparative market analysis (CMA) with real local comps so you have an accurate number whether you're just curious or starting to think about a move. Want me to prepare it?`,
    }
    const { generateSellerHandlerCopy } = await import("@/lib/agents/seller-handler-copy")
    const msg = await generateSellerHandlerCopy({
      brokerageId: ctx.brokerageId, contactId: signal.contactId,
      purpose: `A homeowner just used the instant home-value tool — the strongest inbound seller signal. Warmly thank them and offer a precise, no-obligation CMA with real local comps (an automated estimate can't see what makes their home special). Invite them whether they're curious or starting to think about a move. No pressure.`,
      facts: [{ label: "Property", value: addr }],
      ctas: ["Have me prepare your precise, no-obligation CMA"],
      fallback,
    }, ctx.supabase)

    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "listing_concierge", entityType: "contact",
      entityId: signal.contactId, recipientContactId: signal.contactId, audience: "seller",
      subject: msg.subject, body: msg.body,
      rationale: `INBOUND SELLER INTENT (${(p.intent_strength as string) ?? "warm"}) — homeowner requested a home value; gated CMA-offer follow-up proposed so the team responds like a listing lead (manager-orchestrated, not a lead left in the inbox).`,
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a gated CMA-offer follow-up to the homeowner (message ${res.id})` : null
  },
  // autopsy has already classified the failure reason and proposed a gated coaching
  // brief (proposeClientMessage). The Recruiting Manager's handler here surfaces a
  // NOTIFICATION to the broker/team-lead so the coaching prompt is never invisible —
  // it reaches both the gated message inbox AND the notifications rail. The agent
  // development charter (recruiter_agent_mgmt) already owns this notification pattern.
  "recruiting_manager:deal_autopsy_completed": async (signal, ctx) => {
    const p = (signal.payload ?? {}) as Record<string, unknown>
    const reason = (p.failure_reason as string | undefined) ?? "other"
    const agentId = (p.agent_id as string | undefined) ?? null
    const confidence = typeof p.confidence === "number" ? p.confidence : 0
    const purchasePrice = typeof p.purchase_price === "number" ? p.purchase_price : null
    const daysUnder = typeof p.days_under_contract === "number" ? p.days_under_contract : null

    const priceStr = purchasePrice ? `$${Math.round(purchasePrice).toLocaleString()}` : "unknown price"
    const daysStr = daysUnder != null ? `${daysUnder} days under contract` : ""
    const confStr = `${Math.round(confidence * 100)}% confidence`

    // Notify broker/admins so the coaching prompt reaches the people who develop agents — the failed deal's office.
    const mgrs = await orgManagersOf(ctx, await ctx.supabase.from("users").select(MANAGER_ROSTER_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(MANAGER_ROSTER_CAP), null, { entity: { type: "transaction", id: signal.entityId } })
    let notified = 0
    for (const m of mgrs) {
      const { error } = await ctx.supabase.from("notifications").insert({
        user_id: m.id, brokerage_id: ctx.brokerageId, type: "deal_autopsy",
        title: `Deal autopsy: ${reason.replace(/_/g, " ")} — ${priceStr}`,
        body: `A ${priceStr} deal fell through (${reason.replace(/_/g, " ")}, ${confStr}${daysStr ? `, ${daysStr}` : ""}). A coaching brief has been proposed for review. ${signal.message}`,
        entity_type: "transaction", entity_id: signal.entityId,
        priority: "medium", is_read: false,
      })
      if (!error) notified += 1
    }
    // If the failing agent exists, notify them as well so they see the coaching ping.
    // notifications.user_id FKs users(id); the payload ref may carry agents(id) — resolve-or-keep.
    let agentNotifyUserId: string | null = agentId
    if (agentId) {
      const { data: aRow } = await ctx.supabase.from("agents").select("user_id").eq("id", agentId).maybeSingle()
      if ((aRow as any)?.user_id) agentNotifyUserId = (aRow as any).user_id
    }
    if (agentNotifyUserId) {
      // Blind-spot burn-down (lane 75D, notification fan-out census) — a
      // bare `.then()` reads nothing; destructure the error like every
      // other write in this file.
      const { error: agentNotifyError } = await ctx.supabase.from("notifications").insert({
        user_id: agentNotifyUserId, brokerage_id: ctx.brokerageId, type: "deal_autopsy",
        title: `Deal autopsy ready — ${reason.replace(/_/g, " ")}`,
        body: `Your ${priceStr} deal was autopsied (${reason.replace(/_/g, " ")}, ${confStr}). Your manager has a coaching brief queued. Check in this week.`,
        entity_type: "transaction", entity_id: signal.entityId, priority: "low", is_read: false,
      })
      if (agentNotifyError) console.error("[manager-signals] deal_autopsy agent notify failed:", agentNotifyError.message)
    }
    return notified > 0
      ? `deal-autopsy coaching prompt surfaced to ${notified} broker/admin${notified === 1 ? "" : "s"}${agentId ? " + agent notified" : ""}`
      : "no broker/admin to surface deal-autopsy coaching prompt to"
  },
  // Data Steward → Sphere: the consent-recovery chain exhausted every step (no fallback
  // channel, enrichment re-run found nothing). The Sphere releases the relationship
  // RESPECTFULLY: nurture_status='withdrawn' (history kept, never a delete), agent told.
  // entity_id carries the contact (contact_id stays null so Team Plays never folds a
  // withdraw into a client-facing play).
  "sphere_of_influence:contact_withdrawn": async (signal, ctx) => {
    if (!signal.entityId) return null
    // The error is READ, not just the row. `nurture_status='withdrawn'` is the
    // consent-recovery chain giving up and releasing the relationship — a refusal
    // (CHECK, RLS, wrong tenant) came back indistinguishable from the zero-row
    // case, so the reason this handler went quiet was unknowable. The `!updated`
    // guard already fails closed; this names WHY.
    const { data: updated, error: withdrawError } = await ctx.supabase.from("contacts")
      .update({ nurture_status: "withdrawn" })
      .eq("id", signal.entityId).eq("brokerage_id", ctx.brokerageId)
      .select("id, first_name, last_name").maybeSingle()
    if (withdrawError) {
      console.error(`[manager-signals] contact_withdrawn write REFUSED for ${signal.entityId}:`, withdrawError.message)
      return null
    }
    if (!updated) return null
    const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
    const agentUserId = await resolveResponsibleAgentUserId(ctx.supabase, {
      recipient_contact_id: signal.entityId, entity_type: "contact", entity_id: signal.entityId,
    })
    if (agentUserId) {
      const name = [(updated as any).first_name, (updated as any).last_name].filter(Boolean).join(" ").trim() || "A contact"
      const { error: withdrawNotifyError } = await ctx.supabase.from("notifications").insert({
        user_id: agentUserId, brokerage_id: ctx.brokerageId, type: "consent_withdrawn",
        title: `${name} released — every channel revoked`,
        body: `${name} revoked every channel and the enrichment re-run found no new contact info. The relationship is marked withdrawn — history kept, nothing further will be proposed. If they ever reach out, the chain reopens automatically.`,
        entity_type: "contact", entity_id: signal.entityId, priority: "medium", is_read: false,
      })
      if (withdrawNotifyError) console.error("[manager-signals] consent_withdrawn agent notify failed:", withdrawNotifyError.message)
    }
    return "relationship marked withdrawn (nurture_status) + agent informed — history preserved"
  },
  // AI ISA → Sphere: a lifetime customer tapped a self-directed "Your Next Move" option in
  // their portal (move_up / right_size / invest / refinance / improve / explore). The Sphere
  // Manager (lifetime relationship owner) escalates a HIGH-priority delegated next step to the
  // responsible agent — buyer consult+CMA for a move, finance review for a refi, vendor intro
  // for improvements. Client-INITIATED, so the cleanest re-transaction signal there is.
  // Idempotent: one open follow-up per contact (a re-tap doesn't stack duplicates).
  "sphere_of_influence:next_move_intent": async (signal, ctx) => {
    const contactId = signal.entityId ?? signal.contactId
    if (!contactId) return null
    const payload = (signal.payload ?? {}) as { intent?: string; note?: string | null; next_step?: string }
    const intent = (payload.intent ?? "explore").toString()
    const nextStep = payload.next_step ?? "a no-pressure equity review call"

    const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
    const agentUserId = await resolveResponsibleAgentUserId(ctx.supabase, {
      recipient_contact_id: contactId, entity_type: "contact", entity_id: contactId,
    })
    if (!agentUserId) return "no responsible agent to route next-move intent to"

    // Idempotency: skip if an unread next-move follow-up for this contact is already open.
    const { data: existing } = await ctx.supabase
      .from("notifications")
      .select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("user_id", agentUserId)
      .eq("type", "next_move_followup").eq("entity_id", contactId).eq("is_read", false)
      .limit(1)
    if (existing && existing.length > 0) return `next-move follow-up already open for this client (${intent})`

    const { data: c } = await ctx.supabase
      .from("contacts").select("first_name, last_name").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const name = [(c as any)?.first_name, (c as any)?.last_name].filter(Boolean).join(" ").trim() || "A past client"

    const { error: nextMoveNotifyError } = await ctx.supabase.from("notifications").insert({
      user_id: agentUserId, brokerage_id: ctx.brokerageId, type: "next_move_followup",
      title: `🏡 Re-transaction signal: ${name} — ${intent.replace(/_/g, " ")}`,
      body: `${name} tapped "${intent.replace(/_/g, " ")}" in their lifetime portal. Sphere Manager's delegated next step: ${nextStep}. This is a client-initiated intent — move fast.`,
      entity_type: "contact", entity_id: contactId, priority: "high", is_read: false,
    })
    if (nextMoveNotifyError) console.error("[manager-signals] next_move_followup notify failed:", nextMoveNotifyError.message)
    return `escalated ${intent} next-move intent to responsible agent (${nextStep})`
  },
  // WAVE 144 (lane 144Z — owner ruling 11: "if a customer's life changes … that TRIGGERS an action inside the platform …
  // through a governed evaluation and next-best action"). Data Steward → Sphere: the equity-trigger wealth scan found a cash-out
  // equity milestone / a rate-improvement refinance on a contact. These were FEED-ONLY lines (lane 144F answered them inline in the
  // event reactor, beside a bus line nobody consumed); the Sphere Manager — the lifetime relationship owner the reactor already
  // addresses — now CONSUMES them and answers through the ONE life-change responder (respondToLifeChangeSignal: lifetime → the
  // Sphere's gated re-engagement; an ordinary contact → the ISA's governed engagement; idempotent per person / signal / day on the
  // action ledger). The responder never throws; a refusal is the action string, read by the inbox and kept on the signal row.
  "sphere_of_influence:equity_milestone": async (signal, ctx) => answerLifeChangeSignal(signal, ctx, "equity_milestone", "equity_trigger"),
  "sphere_of_influence:refinance_opportunity": async (signal, ctx) => answerLifeChangeSignal(signal, ctx, "refinance_opportunity", "equity_trigger"),
  // WAVE 144 (lane 144Z — rulings 10 + 11): Data Steward → AI ISA: a write landed a NEW behaviour / life-event fact from a
  // provider we already use (lane 144E's intent sources; published by lib/enrichment/intent-signal-sources.ts
  // publishNewIntentFacts). The signal_type the responder files it under comes from the source's own intents
  // (followup-arbiter.ts intentFactSignalType) — a fact that maps to nothing is NOT answered (age / stored property facts).
  "ai_isa:online_intent_detected": async (signal, ctx) => {
    const payload = (signal.payload ?? {}) as { intents?: unknown; sensitivity?: unknown; provider?: unknown; key?: unknown; field?: unknown }
    const { intentFactSignalType } = await import("@/lib/ai-isa/followup-arbiter")
    const type = intentFactSignalType({ intents: Array.isArray(payload.intents) ? payload.intents.map(String) : [], sensitivity: String(payload.sensitivity ?? "") })
    if (!type) return `not a life change (${String(payload.provider ?? "?")}.${String(payload.key ?? "?")}, sensitivity ${String(payload.sensitivity ?? "unknown")}) — nothing to answer`
    return answerLifeChangeSignal(signal, ctx, type, `enrichment:${String(payload.provider ?? "unknown")}`, { key: payload.key ?? null, field: payload.field ?? null })
  },
  // AI ISA → Sphere: a RELOCATED past client asked for a referral to an agent in their new
  // area. The Sphere Manager (referral-out owner) escalates a HIGH-priority follow-up to place
  // the outbound referral — goodwill + a referral fee. Fair housing: only the neutral new-area
  // string is used; the reason for relocating is never recorded or surfaced. Idempotent per
  // open request (a re-tap doesn't stack duplicates).
  "sphere_of_influence:relocation_referral_request": async (signal, ctx) => {
    const contactId = signal.entityId ?? signal.contactId
    if (!contactId) return null
    const payload = (signal.payload ?? {}) as { new_area?: string | null }
    const newArea = (payload.new_area ?? "").toString().trim() || null

    const { resolveResponsibleAgentUserId } = await import("@/lib/intelligence/mobile-approval-queue")
    const agentUserId = await resolveResponsibleAgentUserId(ctx.supabase, {
      recipient_contact_id: contactId, entity_type: "contact", entity_id: contactId,
    })
    if (!agentUserId) return "no responsible agent to place the relocation referral"

    const { data: existing } = await ctx.supabase
      .from("notifications")
      .select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("user_id", agentUserId)
      .eq("type", "relocation_referral_followup").eq("entity_id", contactId).eq("is_read", false)
      .limit(1)
    if (existing && existing.length > 0) return "relocation referral already open for this client"

    const { data: c } = await ctx.supabase
      .from("contacts").select("first_name, last_name").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const name = [(c as any)?.first_name, (c as any)?.last_name].filter(Boolean).join(" ").trim() || "A past client"

    const { error: relocationNotifyError } = await ctx.supabase.from("notifications").insert({
      user_id: agentUserId, brokerage_id: ctx.brokerageId, type: "relocation_referral_followup",
      title: `📦 Place a referral: ${name}${newArea ? ` → ${newArea}` : ""}`,
      body: `${name} is relocating${newArea ? ` to ${newArea}` : ""} and asked for a trusted agent there. Place an outbound referral — keep the relationship warm and earn a referral fee at close.`,
      entity_type: "contact", entity_id: contactId, priority: "high", is_read: false,
    })
    if (relocationNotifyError) console.error("[manager-signals] relocation_referral_followup notify failed:", relocationNotifyError.message)
    return `escalated relocation referral to responsible agent${newArea ? ` (${newArea})` : ""}`
  },

  // ── Wave 47 (2026-09-09): handlers for the 8 HANDLED signals published from
  // ── lib/kernel/event-reactor.ts D-decies (kernel-event census round 4, lane EF).
  // AI ISA → Shopping Agent / Listing Concierge: an appointment was booked through the
  // GENERAL booking path (not a dial-batch call). Same prep-follow-up shape as
  // shopping_agent:isa_call_appointment / listing_concierge:isa_call_appointment above,
  // shared here since both consumers do the identical thing for the routed side.
  "shopping_agent:isa_appointment_scheduled": (signal, ctx) => proposeIsaAppointmentPrep(signal, ctx, "shopping_agent"),
  "listing_concierge:isa_appointment_scheduled": (signal, ctx) => proposeIsaAppointmentPrep(signal, ctx, "listing_concierge"),

  // AI ISA → Listing Concierge / Shopping Agent: AI ISA handed a qualified contact off to a
  // human agent from the handoff queue, routed by contact side (wave 49 owner ruling — see
  // event-reactor.ts #23). Both consumers propose the same gated agent-side first touch.
  "shopping_agent:ai_isa_handoff_to_agent": (signal, ctx) => proposeAgentHandoffFirstTouch(signal, ctx, "shopping_agent"),
  "listing_concierge:ai_isa_handoff_to_agent": (signal, ctx) => proposeAgentHandoffFirstTouch(signal, ctx, "listing_concierge"),
  // AI ISA → Data Steward: the contact's buyer/seller type could not be resolved at publish
  // time (event-reactor.ts #23) — AI ISA keeps the handoff and asks rather than guess which
  // agent-side manager should take the first touch (wave 49 owner ruling, verbatim: "unknown
  // type → ai_isa keeps it and asks"). FIXED (wave 51 audit): this used to route AI ISA ->
  // AI ISA, an invalid from===to route (manager-signals.ts:58 validSignalRoute) that
  // publishManagerSignal silently refused — so this handler never actually ran. TO Data
  // Steward instead (the contact-type field gap is its stewardship domain).
  "data_steward:ai_isa_handoff_to_agent": async (signal, ctx) => {
    const contactId = signal.contactId ?? (signal.entityType === "contact" ? signal.entityId : null)
    if (!contactId) return null
    const { data: existing } = await ctx.supabase.from("notifications").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("type", "ai_isa_handoff_needs_classification")
      .eq("entity_id", contactId).eq("is_read", false).limit(1).maybeSingle()
    if (existing) return "AI ISA is already holding this handoff pending contact-type classification (deduped)"
    // LANE 88B (owner, wave 88: "Isa is a system ai ai isa."): this asked `user_type = 'isa'` seats
    // to classify the contact — but the ISA is the AI (system identity), not a person, and 0 live
    // rows hold that type, so the question reached nobody and the handoff stalled silently. A HUMAN
    // must set contact_type, so the ask goes to the ONE human lead-desk recipient rule
    // (lib/auth/lead-visibility.ts::leadDeskRecipientUserIds — broker / broker_owner / admin).
    const { leadDeskRecipientUserIds } = await import("@/lib/auth/lead-visibility")
    const ids = await leadDeskRecipientUserIds(ctx.supabase as any, ctx.brokerageId, { limit: 25 })
    if (ids.length === 0) return "handoff has no resolvable buyer/seller type and no human lead-desk seat to classify it"
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "ai_isa_handoff_needs_classification",
      title: "A handed-off contact needs a buyer/seller type",
      body: "AI ISA handed a qualified contact to an agent, but the contact has no buyer/seller type set — set contact_type to route the agent-side first touch.",
      entity_type: "contact", entity_id: contactId, priority: "medium", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `AI ISA held the handoff and asked ${ids.length} lead-desk staff to classify the contact`
  },

  // AI ISA (the escalating manager) → Recruiting Manager: an AI concierge session escalated
  // to a human (lib/intelligence/multi-agent-router.ts escalateToHuman). Owner ruling (wave
  // 49): Recruiting Manager notifies the escalating agent's TEAM LEAD — teams.team_lead_id,
  // resolved through resolveUserTeam (lib/kernel/resolve-user-team.ts, "THE ONE ANSWER to
  // which team is this person on", per lib/auth roles). multi-agent-router.ts already wrote
  // its own smart_assistant_suggestions row addressed to the escalating agent themselves;
  // this is the separate team-lead-facing notification that row does not reach.
  "recruiting_manager:agent_escalated_to_human": async (signal, ctx) => {
    const agentId = (signal.payload?.agent_id as string | undefined) ?? null
    if (!agentId) return "an AI concierge session escalated, but no agent could be resolved to find a team lead"
    const { data: agentRow } = await ctx.supabase.from("agents").select("user_id")
      .eq("id", agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
    if (!userId) return "the escalating agent's user account could not be resolved"
    const { resolveUserTeam } = await import("@/lib/kernel/resolve-user-team")
    const team = await resolveUserTeam(ctx.supabase, userId, agentId)
    if (!team.teamId) return "the escalating agent has no resolvable team — no team lead to notify"
    const { data: teamRow } = await ctx.supabase.from("teams").select("team_lead_id")
      .eq("id", team.teamId).maybeSingle()
    const leadUserId = (teamRow as { team_lead_id?: string | null } | null)?.team_lead_id ?? null
    if (!leadUserId) return "the escalating agent's team has no team lead on record"
    const urgency = (signal.payload?.urgency as string | undefined) ?? null
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: leadUserId, brokerage_id: ctx.brokerageId,
      type: "agent_escalated_to_human",
      title: "An AI concierge session escalated to a human",
      body: `One of your agents' AI concierge sessions needed a human${urgency ? ` (${urgency} urgency)` : ""} — check in with them.`,
      entity_type: signal.entityType ?? "session", entity_id: signal.entityId ?? null,
      priority: urgency === "critical" || urgency === "high" ? "high" : "medium", is_read: false,
    })
    return error ? null : "notified the escalating agent's team lead"
  },

  // Data Steward → AI ISA: a client portal message went unanswered past the reply SLA.
  // payload.agent_id is an AGENTS id (the message's own agent_id) resolved to the user
  // here so the notification lands on a real inbox, not a dead agents-table key.
  "ai_isa:message_needs_response": async (signal, ctx) => {
    const agentId = signal.payload?.agent_id as string | undefined
    if (!agentId) return null
    const { data: agentRow } = await ctx.supabase.from("agents").select("user_id")
      .eq("id", agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
    if (!userId) return "client message needs a response but the assigned agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "message_needs_response",
      title: "A client is waiting on your reply",
      body: signal.message, entity_type: "message", entity_id: signal.entityId,
      priority: "high", is_read: false,
    })
    return error ? null : "notified the assigned agent their client message is overdue for a reply"
  },

  // Recruiting Manager → Campaign Orchestrator: an agent finished onboarding +
  // certification — propose a gated welcome/congrats social post. Same shape as
  // campaign_orchestrator:certification_issued above (positive-milestone → marketing
  // asset), deduped the same way on a post_brief prefix.
  "campaign_orchestrator:onboarding_completed": async (signal, ctx) => {
    const onboardingId = signal.entityId
    if (!onboardingId) return null
    const { data: onboarding } = await ctx.supabase.from("agent_onboarding").select("agent_id")
      .eq("id", onboardingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const agentRowId = (onboarding as { agent_id?: string | null } | null)?.agent_id ?? null
    if (!agentRowId) return null

    const brief = `ONBOARDING SOCIAL PROOF — onboarding:${onboardingId}`
    const prior = await postBriefStartsWith(ctx.supabase, ctx.brokerageId, agentRowId, brief)
    if (prior === null) return null // the history could not be read: propose nothing rather than a duplicate
    if (prior) return "onboarding welcome post already proposed"

    const { sanitizeProperNoun } = await import("@/lib/compliance/client-text-guard")
    let name = "our newest agent"
    const { data: ag } = await ctx.supabase.from("agents").select("user_id").eq("id", agentRowId).maybeSingle()
    const uid = (ag as { user_id?: string | null } | null)?.user_id ?? null
    if (uid) {
      const { data: u } = await ctx.supabase.from("users").select("first_name, last_name").eq("id", uid).maybeSingle()
      const full = [(u as any)?.first_name, (u as any)?.last_name].filter(Boolean).join(" ").trim()
      name = sanitizeProperNoun(full, 60) ?? "our newest agent"
    }

    const { error } = await ctx.supabase.from("social_posts").insert({
      brokerage_id: ctx.brokerageId, agent_id: agentRowId, platform: "all", post_type: "custom",
      content: `Please join us in welcoming ${name}, who just completed onboarding and is ready to help you buy or sell! 🎉`,
      status: "draft", approval_status: "pending", ai_generated: true,
      post_brief: `${brief} — gated welcome post for ${name}; review before it posts.`,
    })
    return error ? null : "proposed a gated welcome social-proof post for the newly onboarded agent"
  },

  // Data Steward → Sphere of Influence: a scanned business card was classified
  // SPHERE or CONTACT (wave 48, owner ruling 2026-09-10 — never ASSUMED). A
  // 'contact' card has a real contacts row and gets the original gated portal
  // warm-intro; a 'sphere' card deliberately has NO contacts row (the ruling's
  // point), so there is no gated portal recipient — Sphere instead reminds the
  // SCANNING agent to make the personal reach-out themselves, which is the
  // whole nature of a sphere-of-influence relationship (personal, not a
  // template).
  "sphere_of_influence:business_card_approved": async (signal, ctx) => {
    if (signal.entityType === "business_card") {
      const scanId = signal.entityId
      if (!scanId) return null
      const { data: scan } = await ctx.supabase.from("business_card_scans")
        .select("agent_id, extracted_data").eq("id", scanId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (!scan) return null
      const s = scan as { agent_id: string | null; extracted_data: Record<string, unknown> | null }
      if (!s.agent_id) return null
      const { data: agentRow } = await ctx.supabase.from("agents").select("user_id").eq("id", s.agent_id).maybeSingle()
      const userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
      if (!userId) return null
      const ed = (s.extracted_data ?? {}) as Record<string, unknown>
      const name = [ed.first_name, ed.last_name].filter(Boolean).join(" ") || "the card you scanned"
      const { error } = await ctx.supabase.from("notifications").insert({
        user_id: userId, brokerage_id: ctx.brokerageId, type: "sphere_reach_out",
        title: `Sphere of influence: ${name}`,
        body: `You scanned ${name}'s card and classified them sphere of influence — a personal reach-out (not a template) keeps that relationship warm.`,
        entity_type: "business_card", entity_id: scanId, priority: "low", is_read: false,
      })
      return error ? null : "reminded the scanning agent to make a personal sphere-of-influence reach-out"
    }
    const contactId = signal.entityId
    if (!contactId) return null
    const { data: contact } = await ctx.supabase.from("contacts").select("first_name, contact_type")
      .eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    const c = contact as { first_name: string | null; contact_type: string | null }
    const firstName = c.first_name || "there"
    const audience: "seller" | "buyer" = c.contact_type === "seller" ? "seller" : "buyer"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "sphere_of_influence", entityType: "contact",
      entityId: contactId, recipientContactId: contactId, audience,
      subject: `Great meeting you, ${firstName}!`,
      body: `Hi ${firstName} — it was great connecting! I've saved your info and I'm here whenever you have real estate questions, now or down the road.`,
      rationale: "A business card was scanned and approved into a contact — a warm first-touch intro.",
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a warm intro message to the new contact (gate message ${res.id})` : null
  },

  // Data Steward → AI ISA: a scanned business card was classified a POTENTIAL
  // contact (wave 48) — propose ONE gated first-touch through the canonical
  // consent-gated engagement. No outbound send: proposeClientMessage stages a
  // GATED message a human approves before it dispatches.
  "ai_isa:business_card_potential_contact_candidate": async (signal, ctx) => {
    if (signal.entityType !== "contact" || !signal.entityId) return null
    const contactId = signal.entityId
    const { data: contact } = await ctx.supabase.from("contacts").select("first_name, contact_type")
      .eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    const c = contact as { first_name: string | null; contact_type: string | null }
    const firstName = c.first_name || "there"
    const audience: "seller" | "buyer" = c.contact_type === "seller" ? "seller" : "buyer"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "ai_isa", entityType: "contact",
      entityId: contactId, recipientContactId: contactId, audience,
      subject: `Great meeting you, ${firstName}!`,
      body: `Hi ${firstName} — it was great connecting! Whenever you're ready to talk about buying or selling, I'm here — no pressure at all.`,
      rationale: "A business card was scanned and classified a potential contact — a gated first-touch, no outbound send until approved.",
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a gated first-touch to the potential contact (gate message ${res.id})` : null
  },

  // Data Steward → Recruiting Manager: a scanned business card was classified
  // AGENT (wave 48, owner rule "other agents are users") — surface the fresh
  // recruiting prospect to the recruiter who scanned it.
  "recruiting_manager:business_card_recruit_candidate": async (signal, ctx) => {
    const recruitId = signal.entityId
    if (!recruitId) return null
    const { data: recruit } = await ctx.supabase.from("recruits")
      .select("first_name, last_name, recruiter_agent_id, current_brokerage")
      .eq("id", recruitId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!recruit) return null
    const r = recruit as { first_name: string | null; last_name: string | null; recruiter_agent_id: string | null; current_brokerage: string | null }
    if (!r.recruiter_agent_id) return null
    const { data: agentRow } = await ctx.supabase.from("agents").select("user_id").eq("id", r.recruiter_agent_id).maybeSingle()
    const userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
    if (!userId) return null
    const name = [r.first_name, r.last_name].filter(Boolean).join(" ") || "the agent you scanned"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "recruit_prospect",
      title: `New recruiting prospect: ${name}`,
      body: `You scanned ${name}'s card${r.current_brokerage ? ` from ${r.current_brokerage}` : ""} — they're now on your recruiting pipeline as a prospect.`,
      entity_type: "recruit", entity_id: recruitId, priority: "low", is_read: false,
    })
    return error ? null : "surfaced the new recruiting prospect to the recruiter"
  },

  // Data Steward → Asset Manager: a scanned business card was classified VENDOR
  // (wave 48) — surface a fresh bench candidate. Most vendor families a card
  // actually names (photographer/videographer/drone_pilot/3d_tour) ARE Asset
  // Manager's own content-creation supply chain; other trades still land on the
  // vendor book regardless — this is the cue, not the gate.
  "asset_manager:business_card_vendor_candidate": async (signal, ctx) => {
    const vendorId = signal.entityId
    if (!vendorId) return null
    const { data: vendor } = await ctx.supabase.from("vendors").select("name, category")
      .eq("id", vendorId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!vendor) return null
    const v = vendor as { name: string | null; category: string | null }
    const scanId = (signal.payload?.scanId as string | undefined) ?? null
    let userId: string | null = null
    if (scanId) {
      const { data: scan } = await ctx.supabase.from("business_card_scans").select("agent_id").eq("id", scanId).maybeSingle()
      const scanAgentId = (scan as { agent_id?: string | null } | null)?.agent_id ?? null
      if (scanAgentId) {
        const { data: agentRow } = await ctx.supabase.from("agents").select("user_id").eq("id", scanAgentId).maybeSingle()
        userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
      }
    }
    if (!userId) return "vendor bench candidate recorded — no scanning agent could be resolved to notify"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "vendor_bench_candidate",
      title: `New vendor bench candidate: ${v.name ?? "unnamed vendor"}`,
      body: `A scanned business card added a pending ${v.category ?? "vendor"} to the bench — verify before booking.`,
      entity_type: "vendor", entity_id: vendorId, priority: "low", is_read: false,
    })
    return error ? null : "surfaced the vendor bench candidate"
  },

  // Data Steward → Deal Coordinator: a task is due within 24h — remind the assigned
  // agent directly. payload.assigned_to_agent_id is an AGENTS id, resolved here.
  "deal_coordinator:task_due": async (signal, ctx) => {
    const agentId = signal.payload?.assigned_to_agent_id as string | undefined
    if (!agentId) return null
    const { data: agentRow } = await ctx.supabase.from("agents").select("user_id")
      .eq("id", agentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
    if (!userId) return "task due soon but no user could be resolved for the assigned agent"
    const title = (signal.payload?.title as string | undefined) ?? "A task"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "task_due",
      title: `Due soon: ${title}`.slice(0, 120), body: signal.message,
      entity_type: "task", entity_id: signal.entityId, priority: "medium", is_read: false,
    })
    return error ? null : "reminded the assigned agent their task is due within 24h"
  },

  // Finance Manager → Deal Coordinator (wave 51: from===to is an invalid route —
  // manager-signals.ts:58 validSignalRoute — so the pre-wave-51 finance_manager ->
  // finance_manager self-address never actually published; the consumer key moves with
  // the TO fix): a commission was recorded (canonical table agent_commissions) — flag the
  // earnings ledger to the producing agent. Deal Coordinator owns the transaction the
  // commission closes out.
  "deal_coordinator:commission_paid": async (signal, ctx) => {
    const commissionId = signal.entityId
    if (!commissionId) return null
    const { data: commission } = await ctx.supabase.from("agent_commissions")
      .select("agent_id, transaction_id").eq("id", commissionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = commission as { agent_id?: string | null; transaction_id?: string | null } | null
    if (!row?.agent_id) return null
    const { data: agentRow } = await ctx.supabase.from("agents").select("user_id").eq("id", row.agent_id).maybeSingle()
    const userId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
    if (!userId) return "commission recorded but the earning agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "commission_recorded",
      title: "A commission was recorded on the ledger",
      body: "Your commission for this transaction has been recorded and is moving through approval.",
      entity_type: "commission", entity_id: commissionId, priority: "low", is_read: false,
    })
    return error ? null : "flagged the new commission on the agent's earnings ledger notification"
  },

  // Data Steward → Sphere of Influence: a review landed — propose a gated thank-you when
  // the rating is positive or unrated; a lower rating is left open for a human (never an
  // automated thank-you on a bad review).
  "sphere_of_influence:review_received": async (signal, ctx) => {
    const contactId = signal.contactId
    if (!contactId) return null
    const rating = signal.payload?.rating as number | null | undefined
    if (typeof rating === "number" && rating < 4) return null
    const { data: contact } = await ctx.supabase.from("contacts").select("first_name, contact_type")
      .eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    const c = contact as { first_name: string | null; contact_type: string | null }
    const firstName = c.first_name || "there"
    const audience: "seller" | "buyer" = c.contact_type === "seller" ? "seller" : "buyer"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "sphere_of_influence", entityType: "contact",
      entityId: contactId, recipientContactId: contactId, audience,
      subject: `Thank you, ${firstName}!`,
      body: `Hi ${firstName} — thank you so much for taking the time to leave a review! It genuinely means a lot and helps other clients find us.`,
      rationale: "A positive (or unrated) review landed — a warm, gated thank-you.",
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a thank-you message for the review (gate message ${res.id})` : null
  },

  // Data Steward → Campaign Orchestrator: a known website visitor was re-identified —
  // ensure they're enrolled in the passive newsletter channel. Same idempotent,
  // unsubscribe/opt-out-honoring helper campaign_orchestrator:newsletter_touch_handoff uses.
  "campaign_orchestrator:website_visitor_identified": async (signal, ctx) => {
    const id = signal.entityId
    if (!id) return null
    try {
      if (signal.entityType === "lead") {
        const { enrollLeadInNewsletter } = await import("@/lib/content/newsletter-enrollment")
        const r = await enrollLeadInNewsletter({ leadId: id, brokerageId: ctx.brokerageId }, ctx.supabase)
        return `known visitor identified (lead) — newsletter enrollment: ${r.reason}${r.enrolled ? " (now nurturing via content)" : ""}`
      }
      if (signal.entityType === "contact") {
        const { enrollContactInNewsletter } = await import("@/lib/content/newsletter-enrollment")
        const r = await enrollContactInNewsletter({ contactId: id, brokerageId: ctx.brokerageId }, ctx.supabase)
        return `known visitor identified (contact) — newsletter enrollment: ${r.reason}${r.enrolled ? " (now nurturing via content)" : ""}`
      }
    } catch (e) {
      return `website-visitor newsletter enrollment failed: ${e instanceof Error ? e.message : String(e)}`
    }
    return null
  },

  // ── Wave 48 (2026-09-10, lane EF round 5, kernel-event census D-undecies) ──

  // AI ISA → Compliance Officer: TCPA consent was captured on a lead-first track
  // (handleConsentReceived) — record it as a low-priority audit notification. The
  // contact-side sibling (contact_consent_events) already has its own writer; this is the
  // lead-side moment, before conversion.
  "compliance_officer:consent_received": async (signal, ctx) => {
    const leadId = signal.entityId
    if (!leadId) return null
    const { data: officers } = await ctx.supabase.from("users").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("user_type", "compliance_officer").limit(25)
    const ids = ((officers ?? []) as { id: string }[]).map((o) => o.id)
    if (ids.length === 0) return "TCPA consent captured — no compliance officer seat to notify"
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "consent_received",
      title: "TCPA consent captured on a lead",
      body: "A lead consented to contact — logged for the compliance audit trail.",
      entity_type: "lead", entity_id: leadId, priority: "low", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `logged TCPA consent capture to ${ids.length} compliance officer(s)`
  },

  // TOMBSTONE (wave 49, owner ruling 2026-09-10: "the welcome note for when lead becomes a
  // contact should come from either the listing or shopping manager depending on the contact
  // type and their portal credentials, video and welcome goes out, not generic message").
  // "sphere_of_influence:lead_converted_to_contact" stood here — a generic, hardcoded, ALWAYS-
  // sphere_of_influence "Hi ${firstName} — welcome!" proposeClientMessage, published by the
  // event-reactor.ts D-undecies case 3 this handler paired with (both removed together). It ran
  // a FEW MILLISECONDS AFTER the correct welcome had already gone out for the same contact,
  // from the same call: lib/kernel/lead-acquisition-handlers.ts's handleLeadAssigned calls
  // lib/contact-promotion/conversion-welcome.ts `deliverConversionWelcome` synchronously
  // (line 680-698) before it ever dispatches KernelEvent.LEAD_CONVERTED_TO_CONTACT (line
  // 598-603) — the event this handler's signal was published from. SURVIVOR:
  // lib/contact-promotion/conversion-welcome.ts:342 `deliverConversionWelcome`, which routes by
  // CONTACT TYPE through lib/kernel/client-welcome.ts `resolveWelcomeManagers` (seller →
  // listing_concierge, buyer → shopping_agent, both → both — never sphere_of_influence, which
  // the owner never named for this welcome), grants the portal invite FIRST, commissions the
  // assigned agent's personal avatar video, and sends a SITUATIONAL, generatePersonaCopy-
  // authored message through the governed, autonomy-gated `dispatchEmail` — not a hardcoded
  // literal. See lib/kernel/event-reactor.ts's matching tombstone at case "3" for the full
  // reachability proof (exactly one call site dispatches this event, and it already called the
  // survivor).

  // Data Steward → Deal Coordinator: a represented buyer went under contract
  // (offer-bridge.ts) — open a gated closing-prep task for the deal's agent.
  "deal_coordinator:buyer_under_contract": async (signal, ctx) => {
    const transactionId = signal.entityId
    if (!transactionId) return null
    const { data: tx } = await ctx.supabase.from("transactions")
      .select("agent_id, buyer_contact_id, contact_id, property_address")
      .eq("id", transactionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = tx as { agent_id?: string | null; buyer_contact_id?: string | null; contact_id?: string | null; property_address?: string | null } | null
    if (!row?.agent_id) return "buyer under contract but no assigned agent could be resolved"
    const where = row.property_address ? ` on ${row.property_address}` : ""
    const { error } = await ctx.supabase.from("tasks").insert({
      brokerage_id: ctx.brokerageId, transaction_id: transactionId,
      contact_id: row.buyer_contact_id ?? row.contact_id ?? null,
      assigned_to_agent_id: row.agent_id,
      title: `Buyer went under contract${where}`,
      description: "Confirm earnest money + inspection deadlines with the buyer and kick off the closing checklist.",
      due_date: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      assignee_type: "agent", source: "buyer_under_contract", status: "pending",
    })
    return error ? null : "opened a gated closing-prep task for the buyer's agent"
  },

  // Shopping Agent → Deal Coordinator (wave 159 round Z, RA10 — the tour recap, lib/kernel/tour-optimizer.ts planBuyerNextStep).
  // buyer_deal_desk_handoff = the buyer is UNDER CONTRACT: the deal desk intake, bound to the deal (wave 159 lane QL — it was a
  // "Talk offer" task at round Z); buyer_offer_prep_handoff = the buyer LOVED a home: offer prep with the lender they already work with.
  "deal_coordinator:buyer_deal_desk_handoff": (signal, ctx) => openDealDeskIntake(signal, ctx, ctx.now),
  "deal_coordinator:buyer_offer_prep_handoff": (signal, ctx) => openTourOfferTask(signal, ctx),
  // Shopping Agent → AI ISA (wave 159 lane QL): an UNASSIGNED buyer's tour recap — the human lead desk qualifies and places them.
  "ai_isa:buyer_recap_lead_desk": (signal, ctx) => bellLeadDeskForBuyerRecap(signal, ctx, ctx.now),

  // Finance Manager → Deal Coordinator (wave 51: from===to is an invalid route —
  // manager-signals.ts:58 validSignalRoute — so the pre-wave-51 finance_manager ->
  // finance_manager self-address never actually published): an earnest money milestone
  // completed (transaction-inspections.ts) — propose a gated buyer confirmation message.
  // Deal Coordinator owns the transaction the milestone belongs to.
  "deal_coordinator:earnest_money_milestone_completed": async (signal, ctx) => {
    const transactionId = signal.entityId
    if (!transactionId) return null
    const { data: tx } = await ctx.supabase.from("transactions")
      .select("buyer_contact_id, contact_id").eq("id", transactionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = tx as { buyer_contact_id?: string | null; contact_id?: string | null } | null
    const contactId = row?.buyer_contact_id ?? row?.contact_id ?? null
    if (!contactId) return "earnest money milestone completed but no buyer contact could be resolved"
    const { data: contact } = await ctx.supabase.from("contacts").select("first_name")
      .eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const firstName = (contact as { first_name?: string | null } | null)?.first_name || "there"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "finance_manager", entityType: "transaction",
      entityId: transactionId, recipientContactId: contactId, audience: "buyer",
      subject: "Your earnest money has been received",
      body: `Hi ${firstName} — good news: your earnest money has been received and processed. One more box checked toward closing!`,
      rationale: "The earnest_money_due milestone completed — a gated money-moment confirmation.",
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed an earnest-money confirmation to the buyer (gate message ${res.id})` : null
  },

  // Recruiting Manager → Compliance Officer: an agent submitted a license for verification
  // (onboarding/license.ts) — record the pending review on the compliance ledger, the same
  // ledger license_lapsing uses, so a submitted-but-unverified license is tracked rather
  // than silently pending. Resolves compliance_flags.agent_id from the onboarding row.
  "compliance_officer:agent_license_submitted": async (signal, ctx) => {
    const onboardingId = signal.entityId
    if (!onboardingId) return null
    const { data: onboarding } = await ctx.supabase.from("agent_onboarding").select("agent_id")
      .eq("id", onboardingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const agentId = (onboarding as { agent_id?: string | null } | null)?.agent_id ?? null
    if (!agentId) return null
    const { data: existing } = await ctx.supabase.from("compliance_flags").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("agent_id", agentId)
      .eq("violation_type", "license_pending_review").eq("status", "flagged").limit(1).maybeSingle()
    if (existing) return "license pending-review already on the compliance ledger (open)"
    const { data: license } = await ctx.supabase.from("agent_licenses")
      .select("license_number, license_state").eq("agent_id", agentId)
      .eq("verification_status", "pending").order("created_at", { ascending: false }).limit(1).maybeSingle()
    const l = license as { license_number?: string | null; license_state?: string | null } | null
    const { error } = await ctx.supabase.from("compliance_flags").insert({
      brokerage_id: ctx.brokerageId, agent_id: agentId,
      violation_type: "license_pending_review", content_type: "agent_license",
      flagged_content: `Agent submitted license ${l?.license_number ?? ""} (${l?.license_state ?? "?"}) — awaiting verification.`,
      severity: "low", status: "flagged", detected_at: new Date().toISOString(),
    })
    return error ? null : "recorded the submitted license on the compliance ledger for review"
  },

  // Listing Concierge → Campaign Orchestrator (wave 51: from===to is an invalid route —
  // manager-signals.ts:58 validSignalRoute — so the pre-wave-51 listing_concierge ->
  // listing_concierge self-address never actually published): an AI CMA finished
  // generating (ai-cma-engine.ts) — Campaign Orchestrator, the manager that sends gated
  // 1:1 messages (same convention as contact_outreach_ready), proposes the seller
  // message sharing the fresh comps-grounded valuation.
  "campaign_orchestrator:cma_generated": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { data: listing } = await ctx.supabase.from("listings")
      .select("seller_contact_id, list_price, address")
      .eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = listing as { seller_contact_id?: string | null; list_price?: number | null; address?: string | null } | null
    if (!row?.seller_contact_id) return null
    const { data: contact } = await ctx.supabase.from("contacts").select("first_name")
      .eq("id", row.seller_contact_id).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const firstName = (contact as { first_name?: string | null } | null)?.first_name || "there"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "listing_concierge", entityType: "listing",
      entityId: listingId, recipientContactId: row.seller_contact_id, audience: "seller",
      subject: "A fresh market analysis is ready",
      body: `Hi ${firstName} — I just ran a fresh comps-grounded market analysis for your home${row.address ? ` at ${row.address}` : ""}. Let's go over it together.`,
      rationale: "A CMA finished generating for the seller's listing.",
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a gated CMA-ready message to the seller (gate message ${res.id})` : null
  },

  // Data Steward → Sphere of Influence: a referral was received (referral-actions.ts) —
  // propose a warm welcome message to the referred contact (referral_reciprocity stays the
  // separate partner-payback signal, not this one).
  "sphere_of_influence:referral_received": async (signal, ctx) => {
    const contactId = signal.contactId
    if (!contactId) return null
    const { data: contact } = await ctx.supabase.from("contacts").select("first_name, contact_type")
      .eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    if (!contact) return null
    const c = contact as { first_name: string | null; contact_type: string | null }
    const firstName = c.first_name || "there"
    const audience: "seller" | "buyer" = c.contact_type === "seller" ? "seller" : "buyer"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "sphere_of_influence", entityType: "contact",
      entityId: contactId, recipientContactId: contactId, audience,
      subject: `Great to meet you, ${firstName}!`,
      body: `Hi ${firstName} — you were referred to me and I'm looking forward to helping however I can, now or down the road.`,
      rationale: "A referral was received — the warm first-touch welcome.",
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a welcome message to the referred contact (gate message ${res.id})` : null
  },

  // Data Steward → AI ISA: a lead was auto-assigned (and, same call, converted) to a
  // contact (handleLeadAssigned). Owner ruling (wave 49, 2026-09-10, verbatim): "if a lead
  // gets assigned it is the ai isa to nurture which is a system agent". This USED TO insert
  // a "A new lead was assigned to you" notification straight to the agent — wrong twice
  // over: it told an agent about a LEAD (agents never see leads, only contacts — §5), and
  // it duplicated the SEPARATE agent-facing heads-up that already exists
  // (acknowledgeLeadHandoffAction / new-contact-handoff-panel.tsx, driven off
  // assignment_log.claimed, which fires only once the agent is actually looking at the
  // CONTACT the lead became). AI ISA's nurture ownership is the existing speed-to-lead
  // cron (lib/ai-isa/speed-to-lead.ts) — its grace-window decision
  // (lib/ai-isa/speed-to-lead-policy.ts firstTouchDecision) is NOT re-implemented here
  // (§6, one vocabulary per function: a second "should ISA touch this contact now" would
  // drift from the cron's). This handler is the visibility record of that ownership.
  "ai_isa:lead_assigned": async (signal, ctx) => {
    const leadId = signal.entityId
    if (!leadId) return null
    const { data: lead } = await ctx.supabase.from("leads").select("contact_id")
      .eq("id", leadId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const contactId = (lead as { contact_id?: string | null } | null)?.contact_id ?? null
    if (!contactId) return "lead assigned but no contact could be resolved yet — the speed-to-lead cron sweep picks up first touch once one exists"
    return `AI ISA now owns first-touch nurture for newly-assigned contact ${contactId} (speed-to-lead cron, after the agent's grace window) — the agent is told separately once they acknowledge the handoff`
  },

  // Data Steward → Deal Coordinator: a vendor was assigned to a transaction
  // (vendor-marketplace.ts) — open a gated confirm-scope task for the deal's agent.
  "deal_coordinator:vendor_assigned_to_transaction": async (signal, ctx) => {
    const assignmentId = signal.entityId
    const transactionId = (signal.payload?.transaction_id as string | undefined) ?? null
    const agentId = (signal.payload?.assigned_by_agent_id as string | undefined) ?? null
    const assignmentType = (signal.payload?.assignment_type as string | undefined) ?? "vendor"
    if (!agentId) return "vendor assigned but no agent could be resolved for a task"
    const { data: existing } = await ctx.supabase.from("tasks").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("source", "vendor_assigned_to_transaction")
      .eq("transaction_id", transactionId).eq("status", "pending").limit(1).maybeSingle()
    if (existing) return "vendor confirm-scope task already open (deduped)"
    const { error } = await ctx.supabase.from("tasks").insert({
      brokerage_id: ctx.brokerageId, transaction_id: transactionId,
      assigned_to_agent_id: agentId,
      title: `Confirm scope with the newly assigned ${assignmentType} vendor`,
      description: `A vendor was assigned to this transaction (assignment ${assignmentId ?? "n/a"}). Confirm scope + timeline with them.`,
      due_date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
      assignee_type: "agent", source: "vendor_assigned_to_transaction", status: "pending",
    })
    return error ? null : "opened a gated vendor confirm-scope task for the deal's agent"
  },

  // ── Wave 49 (2026-09-10, lane HC): readers for EIGHT of the TWENTY emitted-only kernel
  // ── events built in lib/kernel/event-reactor.ts D-duodecies (video/podcast/social/
  // ── onboarding lanes). Same shape as D-octies through D-undecies — a real consumer here,
  // ── never an outbound send, never spend.

  // Asset Manager → Campaign Orchestrator (wave 51: from===to is an invalid route —
  // manager-signals.ts:58 validSignalRoute — so the pre-wave-51 asset_manager ->
  // asset_manager self-address never actually published): an AI video script finished
  // generating — Campaign Orchestrator, who will eventually distribute the finished
  // video, notifies the author it's ready for review before it becomes a video
  // (app/api/video-scripts/route.ts, app/actions/video-generation.ts).
  "campaign_orchestrator:script_generated": async (signal, ctx) => {
    const scriptId = signal.entityId
    if (!scriptId) return null
    const { data: script } = await ctx.supabase.from("video_scripts_library")
      .select("created_by, title").eq("id", scriptId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const s = script as { created_by?: string | null; title?: string | null } | null
    if (!s?.created_by) return null
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: s.created_by, brokerage_id: ctx.brokerageId, type: "script_generated",
      title: "Your video script is ready for review",
      body: `"${s.title ?? "Your script"}" finished generating — review it to generate the video.`,
      entity_type: "video_script", entity_id: scriptId, priority: "low", is_read: false,
    })
    return error ? null : "notified the script's author it's ready for review"
  },

  // Asset Manager → Campaign Orchestrator (wave 51: from===to is an invalid route —
  // manager-signals.ts:58 validSignalRoute — so the pre-wave-51 asset_manager ->
  // asset_manager self-address never actually published): a cloned voice passed quality
  // and is ready — Campaign Orchestrator notifies the owning agent (app/actions/
  // video-voice.ts, entityType "voice_profile").
  "campaign_orchestrator:voice_clone_ready": async (signal, ctx) => {
    const profileId = signal.entityId
    if (!profileId) return null
    const { data: profile } = await ctx.supabase.from("agent_voice_profiles")
      .select("agent_id, profile_name").eq("id", profileId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const p = profile as { agent_id?: string | null; profile_name?: string | null } | null
    if (!p?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, p.agent_id)
    if (!userId) return "voice clone ready but the owning agent's user account could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "voice_clone_ready",
      title: "Your voice clone is ready",
      body: `"${p.profile_name ?? "Your cloned voice"}" passed quality and is ready to use in video generation.`,
      entity_type: "voice_profile", entity_id: profileId, priority: "low", is_read: false,
    })
    return error ? null : "notified the owning agent their voice clone is ready"
  },

  // Data Steward → Campaign Orchestrator: a video snippet was cut and is pending review —
  // notify the creator (app/actions/video-repurposing.ts createSnippet).
  "campaign_orchestrator:snippet_created": async (signal, ctx) => {
    const snippetId = signal.entityId
    if (!snippetId) return null
    const { data: snippet } = await ctx.supabase.from("video_snippets")
      .select("created_by, snippet_title, platform_target").eq("id", snippetId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const sn = snippet as { created_by?: string | null; snippet_title?: string | null; platform_target?: string | null } | null
    if (!sn?.created_by) return null
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: sn.created_by, brokerage_id: ctx.brokerageId, type: "snippet_created",
      title: "Your video snippet is pending review",
      body: `"${sn.snippet_title ?? "Your snippet"}" is ready for review before it goes out on ${sn.platform_target ?? "its target platform"}.`,
      entity_type: "video_snippet", entity_id: snippetId, priority: "low", is_read: false,
    })
    return error ? null : "notified the creator their snippet is pending review"
  },

  // Data Steward → Campaign Orchestrator: a piece of content finished being repurposed —
  // notify the creator (app/actions/video-repurposing.ts logRepurposedContent; the manual
  // repurposer, distinct from the Omni-Presence pipeline's own internal log).
  "campaign_orchestrator:content_repurposed": async (signal, ctx) => {
    const logId = signal.entityId
    if (!logId) return null
    const { data: log } = await ctx.supabase.from("repurposed_content_log")
      .select("created_by, output_type, platform_target, approval_status").eq("id", logId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const l = log as { created_by?: string | null; output_type?: string | null; platform_target?: string | null; approval_status?: string | null } | null
    if (!l?.created_by) return null
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: l.created_by, brokerage_id: ctx.brokerageId, type: "content_repurposed",
      title: "Repurposed content is ready",
      body: `Your content was repurposed into a ${l.output_type ?? "new format"}${l.platform_target ? ` for ${l.platform_target}` : ""} — ${l.approval_status === "pending_review" ? "it's waiting for your review." : "check it out."}`,
      entity_type: "repurposed_content", entity_id: logId, priority: "low", is_read: false,
    })
    return error ? null : "notified the creator their repurposed content is ready"
  },

  // Data Steward → Campaign Orchestrator: an Omni-Presence repurpose pipeline finished a
  // run — notify the pipeline's owner (lib/repurpose/actions.ts; distributable formats are
  // already scheduled as social_posts inside the run itself).
  "campaign_orchestrator:omnipresence_pipeline_completed": async (signal, ctx) => {
    const pipelineId = signal.entityId
    if (!pipelineId) return null
    const { data: pipeline } = await ctx.supabase.from("repurpose_pipelines")
      .select("created_by, pipeline_name").eq("id", pipelineId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const p = pipeline as { created_by?: string | null; pipeline_name?: string | null } | null
    if (!p?.created_by) return null
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: p.created_by, brokerage_id: ctx.brokerageId, type: "omnipresence_pipeline_completed",
      title: "Your repurpose pipeline finished running",
      body: `"${p.pipeline_name ?? "Your pipeline"}" finished — review what went out and what's waiting on you.`,
      entity_type: "repurpose_pipeline", entity_id: pipelineId, priority: "low", is_read: false,
    })
    return error ? null : "notified the pipeline's owner the run finished"
  },

  // Asset Manager → Campaign Orchestrator (m618: TOMBSTONE — was "marketing_agent:
  // podcast_episode_generated"; marketing_agent RETIRED, survivor campaign_orchestrator):
  // a podcast episode finished generating — propose a GATED social snippet post teasing
  // it (app/actions/podcast-generation.ts, lib/kernel/marketing.ts). Mirrors
  // campaign_orchestrator:onboarding_completed's gated social_posts draft shape; deduped
  // per episode via the post_brief prefix.
  "campaign_orchestrator:podcast_episode_generated": async (signal, ctx) => {
    const episodeId = signal.entityId
    if (!episodeId) return null
    const { data: episode } = await ctx.supabase.from("podcast_episodes")
      .select("agent_id, title, description").eq("id", episodeId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const ep = episode as { agent_id?: string | null; title?: string | null; description?: string | null } | null
    if (!ep?.agent_id) return null

    const brief = `PODCAST SNIPPET — episode:${episodeId}`
    const prior = await postBriefStartsWith(ctx.supabase, ctx.brokerageId, ep.agent_id, brief)
    if (prior === null) return null // the history could not be read: propose nothing rather than a duplicate
    if (prior) return "podcast snippet already proposed"

    const title = ep.title ?? "our latest podcast episode"
    const teaser = ep.description ? ep.description.slice(0, 160) : "Give it a listen — link in bio."
    const { error } = await ctx.supabase.from("social_posts").insert({
      brokerage_id: ctx.brokerageId, agent_id: ep.agent_id, platform: "all", post_type: "custom",
      content: `New episode is live: "${title}" 🎙️ ${teaser}`,
      status: "draft", approval_status: "pending", ai_generated: true,
      post_brief: `${brief} — gated snippet teasing the new episode; review before it posts.`,
    })
    return error ? null : "proposed a gated social snippet teasing the new podcast episode"
  },

  // Asset Manager → Campaign Orchestrator (wave 51: from===to is an invalid route —
  // manager-signals.ts:58 validSignalRoute — so the pre-wave-51 asset_manager ->
  // asset_manager self-address never actually published; matches the sibling
  // podcast_episode_generated / podcast_episode_distributed signals, which already
  // correctly route asset_manager -> campaign_orchestrator): a podcast episode failed to
  // generate or distribute — Campaign Orchestrator notifies the owning agent
  // (app/actions/podcast-generation.ts, app/api/cron/distribute-podcast-episodes;
  // status/error_message already set before this fires).
  "campaign_orchestrator:podcast_episode_failed": async (signal, ctx) => {
    const episodeId = signal.entityId
    if (!episodeId) return null
    const { data: episode } = await ctx.supabase.from("podcast_episodes")
      .select("agent_id, title, error_message").eq("id", episodeId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const ep = episode as { agent_id?: string | null; title?: string | null; error_message?: string | null } | null
    if (!ep?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, ep.agent_id)
    if (!userId) return "podcast episode failed but the owning agent's user account could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "podcast_episode_failed",
      title: "A podcast episode failed",
      body: `"${ep.title ?? "Your episode"}" failed${ep.error_message ? `: ${ep.error_message}` : "."}`,
      entity_type: "podcast_episode", entity_id: episodeId, priority: "high", is_read: false,
    })
    return error ? null : "notified the owning agent their podcast episode failed"
  },

  // Recruiting Manager → Compliance Officer (wave 51: from===to is an invalid route —
  // manager-signals.ts:58 validSignalRoute — so the pre-wave-51 recruiting_manager ->
  // recruiting_manager self-address never actually published): an agent completed all
  // required onboarding TRAINING videos — Compliance Officer sends the next-step nudge
  // (training modules feed license/compliance readiness, so Compliance owns the
  // certification hand-off) (app/api/onboarding/training/progress/route.ts; entityId is
  // agents.id per getAgentContext).
  "compliance_officer:training_course_completed": async (signal, ctx) => {
    const agentRecordId = signal.entityId
    if (!agentRecordId) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, agentRecordId)
    if (!userId) return "training completed but the agent's user account could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "training_course_completed",
      title: "You finished your required training!",
      body: "Nice work — you've completed all required onboarding videos. Check your onboarding certifications for what's next.",
      entity_type: "agent", entity_id: agentRecordId, priority: "medium", is_read: false,
    })
    return error ? null : "sent the agent a next-step nudge after finishing required training"
  },

  // ── Wave 50 (2026-09-10, lane HD) — D-terdecies. EIGHT HANDLED consumers for the kernel-
  // event census round 7 readers (lib/kernel/event-reactor.ts). Every consumer proposes a
  // GATED `notifications` insert or a gated `agent_client_messages` draft (proposeClientMessage
  // — a human approves before it sends) to the responsible human — never an outbound send,
  // never spend, mirroring the shape every earlier D-block's HANDLED consumer uses.

  "campaign_orchestrator:open_house_marketing_started": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { data: listing } = await ctx.supabase.from("listings")
      .select("agent_id, address").eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const l = listing as { agent_id?: string | null; address?: string | null } | null
    if (!l?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, l.agent_id)
    if (!userId) return "open house marketing started but the listing's agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "open_house_marketing_started",
      title: "Open house marketing is live",
      body: `Marketing is approved for ${l.address ?? "your listing"} — time to promote it.`,
      entity_type: "listing", entity_id: listingId, priority: "medium", is_read: false,
    })
    return error ? null : "notified the listing's agent that open house marketing is live"
  },

  "ai_isa:open_house_contact_resolved": async (signal, ctx) => {
    const agentRecordId = (signal.payload as { agent_id?: string | null } | null)?.agent_id ?? null
    if (!agentRecordId) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, agentRecordId)
    if (!userId) return "open house contact resolved but the working agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "open_house_contact_resolved",
      title: "New open house contact",
      body: "An open-house attendee was attributed to a contact for your follow-up.",
      entity_type: "contact", entity_id: signal.entityId, priority: "medium", is_read: false,
    })
    return error ? null : "notified the working agent of the resolved open-house contact"
  },

  "campaign_orchestrator:authority_blocked": async (signal, ctx) => {
    const contactId = signal.contactId ?? signal.entityId
    if (!contactId) return null
    const userId = await resolveLoanAgentUser(ctx.supabase, contactId)
    if (!userId) return "an authority gate blocked outreach but the contact's agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "authority_blocked",
      title: "Automated outreach was blocked",
      body: "A compliance/consent gate blocked an automated touch to one of your contacts — reach out directly if appropriate.",
      entity_type: "contact", entity_id: contactId, priority: "medium", is_read: false,
    })
    return error ? null : "notified the contact's agent that automated outreach was blocked"
  },

  "ai_isa:contact_enrichment_failed": async (signal, ctx) => {
    const contactId = signal.contactId ?? signal.entityId
    if (!contactId) return null
    const userId = await resolveLoanAgentUser(ctx.supabase, contactId)
    if (!userId) return "enrichment failed but the contact's agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "contact_enrichment_failed",
      title: "Auto-enrichment came up short",
      body: "We couldn't automatically fill in a contact's missing details — you may want to add them yourself.",
      entity_type: "contact", entity_id: contactId, priority: "low", is_read: false,
    })
    return error ? null : "notified the contact's agent that auto-enrichment failed"
  },

  "listing_concierge:isa_outreach_paused": (signal, ctx) => proposeOutreachPausedNotice(signal, ctx),
  "shopping_agent:isa_outreach_paused": (signal, ctx) => proposeOutreachPausedNotice(signal, ctx),

  // TOMBSTONE (§1, owner ruling 2026-09-10 wave 51: "never a generic draft" for a
  // converted contact's welcome). `"ai_isa:form_submission_received"` stood here and
  // staged a hardcoded "Thanks for reaching out, {name}!" through proposeClientMessage
  // — exactly the generic first-touch draft the ruling forbids, sent BESIDE whatever
  // captureContact's own inline `ensureClientWelcome` call had already done, never in
  // place of it. SURVIVOR: lib/kernel/event-reactor.ts's FORM_SUBMISSION_RECEIVED
  // handler now resolves the contact's type and calls deliverConversionWelcome (THE
  // ONE welcome path) directly, routing to listing_concierge or shopping_agent — the
  // signal this key used to consume is now published to THOSE managers instead, as a
  // FEED_ONLY Command Center visibility trail (no handler needed: the send already
  // happened by the time the signal is published). No caller of this key remains.

  "listing_concierge:buyer_offer_draft_started": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { data: listing } = await ctx.supabase.from("listings")
      .select("agent_id, address").eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const l = listing as { agent_id?: string | null; address?: string | null } | null
    if (!l?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, l.agent_id)
    if (!userId) return "a buyer started an offer draft but the listing's agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "buyer_offer_draft_started",
      title: "A buyer is drafting an offer",
      body: `A buyer started drafting an offer on ${l.address ?? "your listing"}.`,
      entity_type: "listing", entity_id: listingId, priority: "medium", is_read: false,
    })
    return error ? null : "notified the listing's agent that a buyer started an offer draft"
  },

  // Deal Coordinator → Shopping Agent: a BUYER hit "submit an offer" in their portal
  // (app/actions/buyer-offer-tools.ts requestOfferHelp / offer_intents). This is the CASE the
  // sibling "listing_concierge:buyer_offer_draft_started" handler above never covered — the
  // buyer's OWN assigned agent, notified + given a task to actually prepare the offer (the
  // buyer never sees the forms). Always fires, in-house listing or not.
  "shopping_agent:buyer_offer_submit_requested": async (signal, ctx) => {
    const intentId = signal.entityId
    if (!intentId) return null
    const { data: intent } = await ctx.supabase.from("offer_intents")
      .select("contact_id, agent_id, listing_id, property_address, source")
      .eq("id", intentId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = intent as { contact_id?: string | null; agent_id?: string | null; listing_id?: string | null; property_address?: string | null; source?: string | null } | null
    // offer_intents.source is the DOOR the ask came through (default 'buyer_portal') — the agent
    // is told where their buyer asked, so a portal ask reads differently from a future ISA/voice one.
    const askedVia = row?.source === "buyer_portal" || !row?.source ? "through their portal" : `via ${row.source.replace(/_/g, " ")}`
    const contactId = row?.contact_id ?? signal.contactId
    if (!contactId) return "a buyer requested offer help but no buyer contact could be resolved"
    const { data: contact } = await ctx.supabase.from("contacts")
      .select("first_name, last_name, agent_id").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const c = contact as { first_name?: string | null; last_name?: string | null; agent_id?: string | null } | null
    const agentRecordId = row?.agent_id ?? c?.agent_id ?? null
    if (!agentRecordId) return "a buyer requested offer help but has no assigned agent"
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, agentRecordId)
    if (!userId) return "a buyer requested offer help but the assigned agent could not be resolved"
    const buyerName = [c?.first_name, c?.last_name].filter(Boolean).join(" ") || "Your buyer"
    const address = row?.property_address ?? "a home they're interested in"
    const { error: notifyError } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "buyer_offer_submit_requested",
      title: "Your buyer wants to submit an offer",
      body: `${buyerName} asked ${askedVia} to submit an offer on ${address}. Prepare it in the offer wizard.`,
      entity_type: "contact", entity_id: contactId, priority: "high", is_read: false,
    })
    // Idempotent per open intent: one "prepare offer" task per (contact, source=this intent).
    const { data: existingTask } = await ctx.supabase.from("tasks").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("source", "buyer_offer_submit_requested")
      .eq("contact_id", contactId).eq("status", "pending").limit(1).maybeSingle()
    if (!existingTask) {
      const { error: taskError } = await ctx.supabase.from("tasks").insert({
        brokerage_id: ctx.brokerageId, contact_id: contactId,
        assigned_to_agent_id: agentRecordId,
        title: `Prepare offer for ${buyerName} on ${address}`,
        description: `Your buyer asked ${askedVia} to submit an offer. Open the offer wizard to start it — they do not have access to the forms.\n\n/crm/contacts/${contactId}/offers/new`,
        due_date: new Date(Date.now() + 86_400_000).toISOString().slice(0, 10),
        assignee_type: "agent", source: "buyer_offer_submit_requested", status: "pending",
      })
      if (taskError && notifyError) return null
    } else if (notifyError) {
      return null
    }
    return "notified the buyer's own assigned agent and opened a prepare-offer task"
  },

  // Deal Coordinator → Listing Concierge: the SAME buyer offer-help moment, but ONLY when the
  // property is one of OUR OWN listings (event-reactor.ts confirms listings.brokerage_id
  // matches before publishing this second signal) — the listing's agent is told an offer is
  // coming, same shape as buyer_offer_draft_started above.
  "listing_concierge:buyer_offer_submit_requested": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { data: listing } = await ctx.supabase.from("listings")
      .select("agent_id, address").eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const l = listing as { agent_id?: string | null; address?: string | null } | null
    if (!l?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, l.agent_id)
    if (!userId) return "a buyer requested offer help on a listing but the listing's agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "buyer_offer_submit_requested",
      title: "An offer is coming on your listing",
      body: `A buyer asked their agent to help submit an offer on ${l.address ?? "your listing"}.`,
      entity_type: "listing", entity_id: listingId, priority: "medium", is_read: false,
    })
    return error ? null : "notified the listing's agent that a buyer offer is coming"
  },

  "sphere_of_influence:business_card_uploaded": async (signal, ctx) => {
    const scanId = signal.entityId
    if (!scanId) return null
    const { data: scan } = await ctx.supabase.from("business_card_scans")
      .select("agent_id").eq("id", scanId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const agentRecordId = (scan as { agent_id?: string | null } | null)?.agent_id ?? null
    if (!agentRecordId) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, agentRecordId)
    if (!userId) return "a business card was scanned but the scanning agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "business_card_uploaded",
      title: "Your scanned card is ready for review",
      body: "Your scanned business card finished OCR extraction — review it to classify who it belongs to.",
      entity_type: "business_card", entity_id: scanId, priority: "low", is_read: false,
    })
    return error ? null : "notified the scanning agent their card is ready for review"
  },

  // ── Wave 52 (2026-09-10, this lane) — D-quaterdecies. ELEVEN HANDLED consumers for the
  // kernel-event census round 8 readers (lib/kernel/event-reactor.ts, tranche 6 of
  // scripts/kernel-event-census-z1.ts). Every consumer proposes a GATED `notifications` insert
  // (never an outbound send, never spend) to the responsible human/seat, mirroring the shape
  // every earlier D-block's HANDLED consumer uses.

  // Campaign Orchestrator → Listing Concierge: an agent shared an EXISTING social post. The
  // listing tie (if any) is resolved HERE — agent_social_shares → social_posts → listings —
  // since the emitter never forwards metadata to processKernelEvent for this event.
  "listing_concierge:social_post_shared_by_agent": async (signal, ctx) => {
    const shareId = signal.entityId
    if (!shareId) return null
    const { data: share } = await ctx.supabase.from("agent_social_shares")
      .select("social_post_id").eq("id", shareId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const postId = (share as { social_post_id?: string | null } | null)?.social_post_id ?? null
    if (!postId) return null
    const { data: post } = await ctx.supabase.from("social_posts")
      .select("listing_id").eq("id", postId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const listingId = (post as { listing_id?: string | null } | null)?.listing_id ?? null
    if (!listingId) return "an agent shared a social post with no listing tie — nothing to route"
    const { data: listing } = await ctx.supabase.from("listings")
      .select("agent_id, address").eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const l = listing as { agent_id?: string | null; address?: string | null } | null
    if (!l?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, l.agent_id)
    if (!userId) return "a colleague shared the listing's post but the listing's agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "social_post_shared_by_agent",
      title: "A colleague shared your listing",
      body: `A teammate shared a promotional post for ${l.address ?? "your listing"} on social media.`,
      entity_type: "listing", entity_id: listingId, priority: "low", is_read: false,
    })
    return error ? null : "notified the listing's agent that a colleague shared their listing's post"
  },

  // Ads Manager → Campaign Orchestrator: a HIGH-severity competitor ad/content trend fired.
  // No single agent owns this — surfaced to broker/admin, mirroring recruiting_manager:
  // agent_crushed_cap / agent_stalling's broker/admin rail above.
  "campaign_orchestrator:competitor_content_alerted": async (signal, ctx) => {
    // A tenant-level alert (no record): in a multi-office tenant, the tenant-wide seats (lib/kernel/org-recipients.ts).
    const ids = (await orgManagersOf(ctx, await ctx.supabase.from("users").select(MANAGER_ROSTER_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).in("user_type", [...TENANT_ADMIN_USER_TYPES]).limit(MANAGER_ROSTER_CAP), null)).map((m) => m.id)
    if (ids.length === 0) return "a competitor content alert fired but no broker/admin seat to notify"
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "competitor_content_alerted",
      title: "Competitor content alert",
      body: signal.message || "A high-severity competitor ad/content trend was detected — worth a look before planning the next campaign.",
      entity_type: "ad_insight", entity_id: signal.entityId, priority: "medium", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `notified ${ids.length} broker/admin of the competitor content alert`
  },

  // Campaign Orchestrator → Compliance Officer: an AI blog post finished generating — the
  // product's compliance-first ruling (CLAUDE.md §5) applies to written content generally,
  // not just video scripts.
  "compliance_officer:blog_post_generated": async (signal, ctx) => {
    const postId = signal.entityId
    if (!postId) return null
    const { data: officers } = await ctx.supabase.from("users").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("user_type", "compliance_officer").limit(25)
    const ids = ((officers ?? []) as { id: string }[]).map((o) => o.id)
    if (ids.length === 0) return "a blog post was generated — no compliance officer seat to notify"
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "blog_post_generated",
      title: "New AI blog post awaits review",
      body: "An AI-generated blog post is ready — review it for fair-housing/compliance before it publishes.",
      entity_type: "blog_post", entity_id: postId, priority: "medium", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `flagged the new blog post for review to ${ids.length} compliance officer(s)`
  },

  // Asset Manager → Campaign Orchestrator: a newsletter send deferred waiting on its video.
  "campaign_orchestrator:newsletter_deferred_video_pending": async (signal, ctx) => {
    const campaignId = signal.entityId
    if (!campaignId) return null
    const { data: c } = await ctx.supabase.from("newsletter_campaigns")
      .select("agent_id, campaign_name").eq("id", campaignId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = c as { agent_id?: string | null; campaign_name?: string | null } | null
    if (!row?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, row.agent_id)
    if (!userId) return "a newsletter send was deferred on video but the campaign owner could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "newsletter_deferred_video_pending",
      title: "Newsletter send deferred — waiting on video",
      body: `${row.campaign_name ?? "Your newsletter"} is waiting on a video render before it can send. It will retry automatically once the video is ready.`,
      entity_type: "newsletter_campaign", entity_id: campaignId, priority: "low", is_read: false,
    })
    return error ? null : "notified the campaign owner the newsletter is waiting on video"
  },

  // Compliance Officer → Campaign Orchestrator: a newsletter send deferred by the FINAL
  // compliance gate (distinct from the video-pending case above — same signal shape, a
  // different reason prefix, routed by event-reactor.ts D-quaterdecies).
  "campaign_orchestrator:newsletter_deferred_compliance_blocked": async (signal, ctx) => {
    const campaignId = signal.entityId
    if (!campaignId) return null
    const { data: c } = await ctx.supabase.from("newsletter_campaigns")
      .select("agent_id, campaign_name").eq("id", campaignId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = c as { agent_id?: string | null; campaign_name?: string | null } | null
    if (!row?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, row.agent_id)
    if (!userId) return "a newsletter send was compliance-blocked but the campaign owner could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "newsletter_deferred_compliance_blocked",
      title: "Newsletter send blocked — compliance review needed",
      body: `${row.campaign_name ?? "Your newsletter"} was held by the final compliance gate — review it before the next send attempt.`,
      entity_type: "newsletter_campaign", entity_id: campaignId, priority: "medium", is_read: false,
    })
    return error ? null : "notified the campaign owner the newsletter is compliance-blocked"
  },

  // Campaign Orchestrator → Compliance Officer: a new email campaign was created pending
  // brand-compliance approval (approval_status='pending', brand_compliance_passed=false).
  "compliance_officer:email_campaign_created": async (signal, ctx) => {
    const campaignId = signal.entityId
    if (!campaignId) return null
    const { data: officers } = await ctx.supabase.from("users").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("user_type", "compliance_officer").limit(25)
    const ids = ((officers ?? []) as { id: string }[]).map((o) => o.id)
    if (ids.length === 0) return "an email campaign was created — no compliance officer seat to notify"
    const { data: campaign } = await ctx.supabase.from("email_campaigns")
      .select("campaign_name, subject_line").eq("id", campaignId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const camp = campaign as { campaign_name?: string | null; subject_line?: string | null } | null
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "email_campaign_created",
      title: "Email campaign awaiting approval",
      body: `"${camp?.campaign_name ?? camp?.subject_line ?? "A new email campaign"}" needs brand-compliance review before it can send.`,
      entity_type: "newsletter_campaign", entity_id: campaignId, priority: "medium", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `flagged the new email campaign for approval to ${ids.length} compliance officer(s)`
  },

  // Campaign Orchestrator → Finance Manager: direct mail actually went out — real per-piece
  // spend incurred. Notifies the brokerage's FINANCE admins (BROKERAGE_FINANCE_ADMIN_USER_TYPES,
  // CLAUDE.md §4 roster — never a hand-rolled user_type list).
  "finance_manager:direct_mail_sent": async (signal, ctx) => {
    const campaignId = signal.entityId
    if (!campaignId) return null
    const { data: campaign } = await ctx.supabase.from("direct_mail_campaigns")
      .select("campaign_name, quantity, per_piece_cost").eq("id", campaignId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const c = campaign as { campaign_name?: string | null; quantity?: number | null; per_piece_cost?: number | null } | null
    // The brokerage's books: tenant-wide finance seats (Q33) — in a multi-office tenant, the tenant-wide seats only.
    const ids = (await orgManagersOf(ctx, await ctx.supabase.from("users").select(MANAGER_ROSTER_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(MANAGER_ROSTER_CAP), null, { limit: 25 })).map((a) => a.id)
    if (ids.length === 0) return "direct mail was sent — no finance admin seat to notify"
    const spend = c?.quantity && c?.per_piece_cost ? Math.round(c.quantity * c.per_piece_cost * 100) / 100 : null
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "direct_mail_sent",
      title: "Direct mail campaign sent",
      body: `"${c?.campaign_name ?? "A direct mail campaign"}" went out${spend != null ? ` — approx. $${spend.toLocaleString()} in mailing spend to record` : ""}.`,
      entity_type: "direct_mail_campaign", entity_id: campaignId, priority: "low", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `notified ${ids.length} finance admin(s) of the direct-mail spend`
  },

  // Listing Concierge → Campaign Orchestrator: a listing's marketing tier + budget was
  // assigned — notify the listing's own agent so they can plan the campaign to it.
  "campaign_orchestrator:listing_tier_assigned": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { data: listing } = await ctx.supabase.from("listings")
      .select("agent_id, address, marketing_budget").eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const l = listing as { agent_id?: string | null; address?: string | null; marketing_budget?: number | null } | null
    if (!l?.agent_id) return null
    const { resolveUserIdForAgentRecord } = await import("@/lib/kernel/agent-identity")
    const userId = await resolveUserIdForAgentRecord(ctx.supabase, l.agent_id)
    if (!userId) return "a listing's marketing tier was assigned but its agent could not be resolved"
    const { error } = await ctx.supabase.from("notifications").insert({
      user_id: userId, brokerage_id: ctx.brokerageId, type: "listing_tier_assigned",
      title: "Marketing tier assigned",
      body: `${l.address ?? "Your listing"} was assigned a marketing tier${l.marketing_budget ? ` with a $${Number(l.marketing_budget).toLocaleString()} budget` : ""} — plan the campaign to match.`,
      entity_type: "listing", entity_id: listingId, priority: "medium", is_read: false,
    })
    return error ? null : "notified the listing's agent of the assigned marketing tier/budget"
  },

  // Recruiting Manager → Campaign Orchestrator: an agent finished brand setup during
  // onboarding — no single target agent (entityId is the brokerage, not the agent), so
  // broker/admin is notified their new agent is ready for personalized content.
  "campaign_orchestrator:brand_setup_completed": async (signal, ctx) => {
    // The new agent's office when the payload names the agent; otherwise the tenant-wide seats.
    const setupAgentId = (signal.payload?.agent_id as string | undefined) ?? null
    const ids = (await orgManagersOf(ctx, await ctx.supabase.from("users").select(MANAGER_ROSTER_COLUMNS)
      .eq("brokerage_id", ctx.brokerageId).in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES]).limit(MANAGER_ROSTER_CAP), setupAgentId ? { agentId: setupAgentId } : null)).map((m) => m.id)
    if (ids.length === 0) return "brand setup completed — no broker/admin seat to notify"
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "brand_setup_completed",
      title: "An agent finished brand setup",
      body: "An agent completed their brand voice/identity setup — they're ready to be included in personalized campaign content.",
      entity_type: "brokerage_brand_settings", entity_id: signal.entityId, priority: "low", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `notified ${ids.length} broker/admin that a new agent's brand setup is complete`
  },

  // Recruiting Manager → Compliance Officer: a new external integration was connected during
  // the onboarding tech-stack step (both call sites redirect through /dashboard/onboarding/
  // tech-stack); Compliance reviews the newly-connected data pipeline for data-sharing
  // implications.
  "compliance_officer:integration_connected": async (signal, ctx) => {
    const { data: officers } = await ctx.supabase.from("users").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("user_type", "compliance_officer").limit(25)
    const ids = ((officers ?? []) as { id: string }[]).map((o) => o.id)
    if (ids.length === 0) return "a new integration was connected — no compliance officer seat to notify"
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "integration_connected",
      title: "New integration connected",
      body: "A new external integration was connected for this brokerage — review it for data-sharing/compliance implications.",
      entity_type: signal.entityType ?? "brokerage_integrations", entity_id: signal.entityId, priority: "low", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `flagged the new integration for review to ${ids.length} compliance officer(s)`
  },

  // Recruiting Manager → Compliance Officer: an agent watched their FIRST required onboarding
  // video (course enrollment) — logged for the training compliance audit trail, distinct from
  // the course-level HANDLED training_course_completed (wave 49).
  "compliance_officer:training_course_enrolled": async (signal, ctx) => {
    const agentRecordId = signal.entityId
    if (!agentRecordId) return null
    const { data: officers } = await ctx.supabase.from("users").select("id")
      .eq("brokerage_id", ctx.brokerageId).eq("user_type", "compliance_officer").limit(25)
    const ids = ((officers ?? []) as { id: string }[]).map((o) => o.id)
    if (ids.length === 0) return "an agent enrolled in required training — no compliance officer seat to notify"
    const rows = ids.map((id) => ({
      user_id: id, brokerage_id: ctx.brokerageId, type: "training_course_enrolled",
      title: "Required training started",
      body: "An agent started their required onboarding training — logged for the compliance audit trail.",
      entity_type: "agent", entity_id: agentRecordId, priority: "low", is_read: false,
    }))
    const { error } = await ctx.supabase.from("notifications").insert(rows)
    return error ? null : `logged the required-training enrollment to ${ids.length} compliance officer(s)`
  },

  // ── Wave 52 (2026-09-10, this lane) — D-quindecies. ONE HANDLED consumer for the
  // kernel-event census round 9 readers (lib/kernel/event-reactor.ts, tranche 7 of
  // scripts/kernel-event-census-z1.ts).

  // Listing Concierge → Campaign Orchestrator: an AI net-sheet comparison finished ranking
  // multiple offers on an in-house listing — propose a gated seller message sharing the
  // ranked comparison, the SAME proposeClientMessage shape cma_generated's handler uses.
  "campaign_orchestrator:offer_comparison_generated": async (signal, ctx) => {
    const listingId = signal.entityId
    if (!listingId) return null
    const { data: listing } = await ctx.supabase.from("listings")
      .select("seller_contact_id, address").eq("id", listingId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const row = listing as { seller_contact_id?: string | null; address?: string | null } | null
    if (!row?.seller_contact_id) return null
    const { data: contact } = await ctx.supabase.from("contacts").select("first_name")
      .eq("id", row.seller_contact_id).eq("brokerage_id", ctx.brokerageId).maybeSingle()
    const firstName = (contact as { first_name?: string | null } | null)?.first_name || "there"
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: ctx.brokerageId, agentKind: "listing_concierge", entityType: "listing",
      entityId: listingId, recipientContactId: row.seller_contact_id, audience: "seller",
      subject: "Offer comparison ready",
      body: `Hi ${firstName} — I ran a full comparison of the offers on your home${row.address ? ` at ${row.address}` : ""}, ranked by what you actually keep, not just the sticker price. Let's go over it together.`,
      rationale: "An AI net-sheet comparison finished ranking multiple offers.",
      channel: "portal",
    }, ctx.supabase)
    return res.ok ? `proposed a gated offer-comparison message to the seller (gate message ${res.id})` : null
  },

  // ── D-sedecies (wave 53, 2026-09-10, FINAL tranche) — ONE HANDLED consumer for the
  // kernel-event census round 10 readers (lib/kernel/event-reactor.ts, tranche 8 of
  // scripts/kernel-event-census-z1.ts). The other 27 readers built this wave are feed_only.

  // Recruiting Manager → Campaign Orchestrator: an agent EARNED a gamification badge
  // (app/actions/gamification.ts awardBadge — the agent is already notified directly in the
  // same call via a `notifications` insert). Propose a GATED social-proof post celebrating
  // it — the exact shape certification_issued already established for the sibling
  // onboarding-achievement moment. Idempotent per badge award (post_brief carries the
  // agent_badges id). The agent name is sanitized before it enters client-facing copy.
  "campaign_orchestrator:gamification_badge_awarded": async (signal, ctx) => {
    const badgeAwardId = signal.entityId
    const agentRowId = (signal.payload?.agent_id as string | undefined) ?? null
    const badgeName = (signal.payload?.badge_name as string | undefined) ?? null
    if (!badgeAwardId || !agentRowId || !badgeName) return null

    const brief = `GAMIFICATION BADGE SOCIAL PROOF — badge:${badgeAwardId}`
    const prior = await postBriefStartsWith(ctx.supabase, ctx.brokerageId, agentRowId, brief)
    if (prior === null) return null // the history could not be read: propose nothing rather than a duplicate
    if (prior) return "badge social-proof post already proposed"

    // Agent display name via agents.user_id → users, sanitized for client-facing copy.
    const { sanitizeProperNoun } = await import("@/lib/compliance/client-text-guard")
    let name = "our agent"
    const { data: ag } = await ctx.supabase.from("agents").select("user_id").eq("id", agentRowId).maybeSingle()
    const uid = (ag as { user_id?: string | null } | null)?.user_id ?? null
    if (uid) {
      const { data: u } = await ctx.supabase.from("users").select("first_name, last_name").eq("id", uid).maybeSingle()
      const full = [(u as any)?.first_name, (u as any)?.last_name].filter(Boolean).join(" ").trim()
      name = sanitizeProperNoun(full, 60) ?? "our agent"
    }
    const badge = sanitizeProperNoun(badgeName, 80) ?? "a new badge"

    const { error } = await ctx.supabase.from("social_posts").insert({
      brokerage_id: ctx.brokerageId, agent_id: agentRowId, platform: "all", post_type: "custom",
      content: `Congratulations to ${name} on earning the ${badge} badge! Celebrating the wins that keep our clients in great hands. 🏆`,
      status: "draft", approval_status: "pending", ai_generated: true,
      post_brief: `${brief} — gated social proof for ${name}'s ${badge}; review before it posts.`,
    })
    return error ? null : `proposed a gated social-proof post for the ${badge} badge`
  },
}

/**
 * CROSS-MANAGEMENT REFERRAL (round 34) — the ONE shared handler behind every
 * `<manager>:cross_manager_referral` inbox key. A manager's sweep found something in a
 * PEER's domain and raised it through the bus; the receiving manager:
 *   1. checks the DECLARED collaboration map (MANAGER_COLLABORATIONS) — an edge no
 *      collaboration domain contains is REFUSED, with the refusal recorded as the
 *      consumed action (cross-management stays governed by the registry, never a
 *      free-for-all);
 *   2. on a declared edge, ACCEPTS the referral and raises a prioritized follow-up to
 *      the supervising principals (broker/admin — the notifyBrokerageAdmins rail the
 *      other escalation handlers use), carrying who asked whom for what;
 *   3. DELIBERATION (round 35 — "the managers should also argue a solution and work
 *      through the reason why that solution is the best for the situation"): when the
 *      collaboration domain is marked deliberate (a real tradeoff — pricing disputes,
 *      budget rebalances, compliance-vs-speed), the domain's co-managers each ARGUE a
 *      grounded position and a resolution pass picks the winner WITH the stated why
 *      (+ honest dissent) — lib/managers/deliberation.ts, persisted onto this very
 *      referral row (payload.deliberation) and rendered on the manager-trust surface.
 *      An unreachable model records 'deliberation unavailable', never canned arguments.
 * The full lifecycle (open → [deliberated] → consumed + action, or refusal) is visible
 * on the managers governance surface and the Command Center feed. Never an autonomous
 * client send.
 */
async function handleCrossManagerReferral(
  signal: ManagerSignal, ctx: { brokerageId: string; supabase: Svc },
): Promise<string | null> {
  const domainKey = ((signal.payload?.collab_domain as string | undefined) ?? "").trim() || null
  const domain = domainKey ? MANAGER_COLLABORATIONS[domainKey] : undefined
  const declared = !!domain
    && domain.managers.includes(signal.fromManager)
    && domain.managers.includes(signal.toManager)
  const fromLabel = MANAGERS[signal.fromManager]?.label ?? signal.fromManager
  const toLabel = MANAGERS[signal.toManager]?.label ?? signal.toManager
  if (!declared) {
    return `refused the referral — ${fromLabel} → ${toLabel} is not a declared collaboration edge` +
      (domainKey ? ` for '${domainKey}'` : " (no collab_domain named)") +
      "; cross-management only travels the registry's MANAGER_COLLABORATIONS map"
  }
  const ask = ((signal.payload?.ask as string | undefined) ?? signal.message ?? "").trim()

  // ── ESCALATE TO DELIBERATION (round 35) — only on domains the registry marks
  // deliberate: the co-managers argue grounded positions, the resolution states the
  // why, dissent is honest, and the record persists onto THIS referral row. Idempotent
  // (an already-deliberated payload is reused — a retried handler never re-argues);
  // an unreachable model records 'deliberation unavailable', never canned arguments. ──
  let deliberationLine: string | null = null
  let deliberationBody = ""
  // The registry's ONE predicate (lib/managers/deliberation.ts:isDeliberativeDomain) —
  // runDeliberation and the team argument map read the same one, so the handler can
  // never escalate a domain the engine would refuse, or skip one it would argue.
  if (isDeliberativeDomain(domain.key)) {
    try {
      const { runDeliberation, summarizeDeliberation } = await import("@/lib/managers/deliberation")
      const record = await runDeliberation({
        brokerageId: ctx.brokerageId,
        collabDomain: domain.key,
        ask: ask || signal.message,
        fromManager: signal.fromManager,
        entityType: signal.entityType ?? null,
        entityId: signal.entityId ?? null,
        signalId: signal.id,
        existingPayload: signal.payload ?? {},
      }, ctx.supabase)
      if (record) {
        deliberationLine = summarizeDeliberation(record)
        if (record.status === "resolved" && record.winner) {
          const winnerLabel = MANAGERS[record.winner]?.label ?? record.winner
          deliberationBody = `\n\nThe managers argued it out (${record.positions.length} positions). ${winnerLabel}'s solution won: ${record.resolution}` +
            (record.dissent ? `\nDissent on the record — ${MANAGERS[record.dissent.manager]?.label ?? record.dissent.manager}: ${record.dissent.note}` : "") +
            `\nFull positions + evidence: Manager Trust → Cross-manager referrals.`
        } else {
          deliberationBody = `\n\nA deliberation was called but the model was unreachable — recorded honestly as unavailable (no canned arguments substituted).`
        }
      }
    } catch (e) {
      // The referral must still reach the principals even if deliberation errored.
      deliberationLine = `deliberation unavailable — ${e instanceof Error ? e.message.slice(0, 200) : "escalation failed"}`
      deliberationBody = `\n\nA deliberation was called but could not run — recorded honestly as unavailable.`
    }
  }

  const { notifyBrokerageAdmins } = await import("@/lib/notifications/brokerage-admins")
  const n = await notifyBrokerageAdmins(ctx.supabase, ctx.brokerageId, {
    type: "cross_manager_referral",
    title: `${fromLabel} → ${toLabel}: referral in ${domain.label}`,
    body: (ask || `${fromLabel} raised work into ${toLabel}'s domain (${domain.label}).`) + deliberationBody,
    entityType: signal.entityType ?? null,
    entityId: signal.entityId ?? null,
    priority: "medium",
  })
  const accepted = n > 0
    ? `accepted the referral in '${domain.label}' — raised a prioritized follow-up to ${n} supervising principal${n === 1 ? "" : "s"}`
    : `accepted the referral in '${domain.label}' — no principal seat to notify; the referral stays visible on the governance surface`
  return deliberationLine ? `${accepted}; ${deliberationLine}` : accepted
}

// Every registered manager can RECEIVE a governed referral — one shared handler per
// inbox key, matching the SIGNAL_REGISTRY consumers declaration (guards 2 + 3 of
// test:signal-integrity verify the pairing at runtime).
for (const managerKey of Object.keys(MANAGERS)) {
  SIGNAL_HANDLERS[`${managerKey}:cross_manager_referral`] = handleCrossManagerReferral
}

/**
 * The addressed manager reads its open inbox and acts. Each handled signal is marked
 * consumed WITH the action taken. Signals with no registered handler stay open (a human
 * sees them on the Command Center feed). Returns counts.
 */
export async function consumeManagerSignals(
  params: { brokerageId: string; toManager: ManagerKey; limit?: number; now?: Date },
  client?: Svc,
): Promise<{ consumed: number; skipped: number; expired?: number; error?: string }> {
  const supabase = client ?? createServiceClient()
  const { data, error: readErr } = await supabase
    .from("manager_signals")
    .select("id, from_manager, to_manager, signal_type, message, entity_type, entity_id, contact_id, payload, status, created_at")
    .eq("brokerage_id", params.brokerageId).eq("to_manager", params.toManager).eq("status", "open")
    .order("created_at", { ascending: true }).limit(params.limit ?? 50)
  // FAIL CLOSED (wave 159, lane QL): a refused inbox read is SAID, never a quiet "nothing to consume".
  if (readErr) { console.error(`[manager-signals] ${params.toManager} inbox unreadable for ${params.brokerageId}: ${readErr.message}`); return { consumed: 0, skipped: 0, expired: 0, error: readErr.message } }

  let consumed = 0, skipped = 0, expired = 0
  for (const row of (data ?? []) as any[]) {
    const signal: ManagerSignal = {
      id: row.id, fromManager: row.from_manager, toManager: row.to_manager,
      signalType: row.signal_type, message: row.message, entityType: row.entity_type,
      entityId: row.entity_id, contactId: row.contact_id, payload: row.payload ?? {},
      status: row.status, createdAt: row.created_at,
    }
    const handler = SIGNAL_HANDLERS[`${signal.toManager}:${signal.signalType}`]
    if (!handler) { skipped += 1; continue }
    let action: string | null = null
    try { action = await handler(signal, { brokerageId: params.brokerageId, supabase, ...(params.now ? { now: params.now } : {}) }) }
    catch (e) { console.error(`[manager-signals] handler failed for ${signal.id}:`, e); skipped += 1; continue }
    if (!action) { skipped += 1; continue }
    // An EXPIRED answer (wave 159, lane QL) closes the signal as 'expired' with its reason — never acted on late, never "consumed".
    const isExpired = action.startsWith(SIGNAL_EXPIRED_PREFIX)
    const { data: moved, error: consumeErr } = await supabase.from("manager_signals")
      .update({ status: isExpired ? "expired" : "consumed", consumed_at: (params.now ?? new Date()).toISOString(), consumed_action: isExpired ? action.slice(SIGNAL_EXPIRED_PREFIX.length) : action })
      .eq("id", signal.id).eq("status", "open").select("id")
    if (consumeErr) { console.error(`[manager-signals] handled signal NOT marked ${isExpired ? "expired" : "consumed"} (it may be handled again): ${consumeErr.message}`); skipped += 1; continue }
    // COUNTED: zero rows means another run closed it first — its handler acted; this one's answer is not counted twice.
    if (!Array.isArray(moved) || moved.length !== 1) { skipped += 1; continue }
    if (isExpired) expired += 1
    else consumed += 1
  }
  return { consumed, skipped, expired }
}

export interface ManagerTalkLine {
  id: string
  /** Registry keys so the UI resolves accent/domain from MANAGERS (no drift). */
  fromKey: string
  toKey: string
  fromLabel: string
  toLabel: string
  message: string
  status: string
  consumedAction: string | null
  createdAt: string
  /** Coordination kind (deferral / handoff / escalation / alert / update) so the feed renders the
   *  negotiation, not a flat log. */
  kind: import("./coordination-kind").CoordinationKind
  /** The registered signal type — actionable proposals (deadline conflicts, stage candidates)
   *  render decision buttons on the feed keyed off this. */
  signalType: string
  /** The proposal's payload, for rendering the decision (dates, stages). */
  payload: Record<string, unknown> | null
}

/** The Command Center's "managers talking" feed — recent inter-manager conversation. */
export async function loadRecentManagerTalk(
  brokerageId: string, limit = 20, client?: Svc,
): Promise<ManagerTalkLine[]> {
  const supabase = client ?? createServiceClient()
  const { classifyCoordination } = await import("./coordination-kind")
  const { data } = await supabase
    .from("manager_signals")
    .select("id, from_manager, to_manager, signal_type, message, status, consumed_action, created_at, payload")
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false }).limit(limit)
  return ((data ?? []) as any[]).map((r) => ({
    id: r.id,
    fromKey: r.from_manager,
    toKey: r.to_manager,
    fromLabel: (r.from_manager in MANAGERS ? MANAGERS[r.from_manager as ManagerKey].label : r.from_manager),
    toLabel: (r.to_manager in MANAGERS ? MANAGERS[r.to_manager as ManagerKey].label : r.to_manager),
    message: r.message,
    status: r.status,
    consumedAction: r.consumed_action ?? null,
    createdAt: r.created_at,
    kind: classifyCoordination(r.signal_type),
    signalType: r.signal_type,
    payload: (r.payload && typeof r.payload === "object" ? r.payload : null) as Record<string, unknown> | null,
  }))
}

// ═══ WAVE 156 (lane 156I round 3 — directive 156I row 3: "reach consented leads when their STATED plans align") ════════════════
// THE CONSUMER of corridor_radar_brief (catalogued at the foot of lib/kernel/signal-registry.ts). MEASURED AT fec2aa5a:
// lib/acquisition-plays/moving-corridor.ts published the brief to the Campaign Orchestrator and nothing consumed it. It lives HERE,
// at the foot (line-neutral above), because this module is already on the heaviest app entry's graph (app/crm/page.tsx): a module
// of its own added one more, importing moving-corridor.ts added 18 (measured with scripts/app-import-graph.ts). No runtime import is
// added — the consent answer and the proposal rail load lazily and are already on that graph.
// What it does — a PROPOSAL, never a send:
//   1. reads THIS tenant's movement records that carry a person's OWN stated relocation (captured_by 'person', deadline
//      'relocation_start' still ahead) WITH a structured destination (m1030 stated_destination_*) in the brief's market state; a
//      record with no stated destination is never matched, and nobody is inferred to be moving;
//   2. keeps the Contacts whose stated city (or the label they typed) names the brief's market city;
//   3. asks the ONE consent answer (consentScopeFor + answerConsentQuestion: email, market_updates) — no consent, an opt-out or an
//      unreadable scope is "no";
//   4. proposes ONE relocation-explainer message per person per brief on the gated proposal rail (proposeClientMessage → approval /
//      autonomy posture → every outbound gate at release), deduped by a tag in the rationale read under the tenant.
// Leads with a stated plan are the lead desk's (agents see Contacts only) — counted in the summary, never proposed here.
// Proof: scripts/wave156-i-guard.ts §L.

/** The fields of the published corridor brief the consumer reads (moving-corridor.ts CorridorBrief, structurally). */
interface CorridorBriefPayload {
  announcement_key?: unknown
  market?: { city?: string | null; state?: string | null } | null
  brief?: { announcement?: { employer?: string; citations?: Array<{ url: string; published: string | null }> } } | null
}
type CorridorProposeFn = (input: import("@/lib/agents/agent-client-messages").ProposeClientMessageInput, client: Svc) => Promise<{ ok: boolean; id?: string; error?: string }>

const CORRIDOR_EXPLAINER_TAG = "[CORRIDOR_EXPLAINER]"
const corridorNormPlace = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim()


export async function proposeCorridorExplainerToStatedMovers(
  svc: Svc,
  a: { brokerageId: string; payload: Record<string, unknown> | null; now?: Date },
  deps: { propose?: CorridorProposeFn } = {},
): Promise<{ proposed: number; skipped: Record<string, number>; summary: string }> {
  const skipped: Record<string, number> = {}
  const skip = (k: string) => { skipped[k] = (skipped[k] ?? 0) + 1 }
  const done = (proposed: number, why: string) => ({ proposed, skipped, summary: `${why}${Object.keys(skipped).length ? ` (held: ${JSON.stringify(skipped)})` : ""}` })
  const now = a.now ?? new Date()
  const p = (a.payload ?? {}) as CorridorBriefPayload
  const key = typeof p.announcement_key === "string" ? p.announcement_key : null
  const announcement = p.brief?.announcement ?? null
  const city = corridorNormPlace(p.market?.city), state = String(p.market?.state ?? "").trim().toUpperCase()
  if (!a.brokerageId || !announcement?.employer || !key || !city || !/^[A-Z]{2}$/.test(state)) return done(0, "the brief names no announcement, market city and state — nobody is matched")
  const { data, error } = await svc.from("movement_signals")
    .select("id, contact_id, lead_id, known_deadline_at, stated_destination_label, stated_destination_city, stated_destination_state")
    .eq("brokerage_id", a.brokerageId).eq("captured_by", "person").eq("known_deadline_kind", "relocation_start").eq("stated_destination_state", state).limit(500)
  if (error) return done(0, `stated plans unreadable (${error.message}) — nothing proposed (fail closed)`)
  const contacts = new Set<string>()
  for (const r of (data ?? []) as Array<Record<string, any>>) {
    const named = corridorNormPlace(r.stated_destination_city) === city || ` ${corridorNormPlace(r.stated_destination_label)} `.includes(` ${city} `)
    if (!named) { skip("destination_elsewhere"); continue }
    if (r.known_deadline_at && Date.parse(String(r.known_deadline_at)) < now.getTime()) { skip("stated_date_passed"); continue }
    if (!r.contact_id) { skip(r.lead_id ? "lead_desk_not_proposed" : "no_person"); continue }
    contacts.add(String(r.contact_id))
  }
  const { consentScopeFor, answerConsentQuestion } = await import("@/lib/kernel/compliance/require-contact-consent")
  const propose: CorridorProposeFn = deps.propose ?? (async (input, client) => (await import("@/lib/agents/agent-client-messages")).proposeClientMessage(input, client as never))
  // The brief exists only when a dated official source backs it (moving-corridor.ts corridorSourceProblem) — cite a dated one.
  const cited = (announcement.citations ?? []).find((c) => !!c.published) ?? null
  const cityLabel = String(p.market?.city ?? "").trim()
  let proposed = 0
  for (const contactId of contacts) {
    const consent = answerConsentQuestion(await consentScopeFor(svc as never, { brokerageId: a.brokerageId, contactId }), { channel: "email", purpose: "market_updates" })
    if (!consent.allowed) { skip(`no_consent:${consent.basis}`); continue }
    const tag = `${CORRIDOR_EXPLAINER_TAG} [${key}] [${contactId}]`
    const { data: dup, error: dupErr } = await svc.from("agent_client_messages").select("id").eq("brokerage_id", a.brokerageId).ilike("rationale", `${tag}%`).limit(1)
    if (dupErr) { skip("dedup_unreadable"); continue }
    if ((dup ?? []).length) { skip("already_proposed"); continue }
    const res = await propose({
      brokerageId: a.brokerageId, agentKind: "campaign_orchestrator", entityType: "contact", entityId: contactId, recipientContactId: contactId,
      audience: "buyer", channel: "email",
      subject: `${cityLabel}: a local guide for your move`,
      body: `You mentioned you are planning a move to ${cityLabel}, ${state}. ${announcement.employer} has announced new plans there${cited?.published ? ` (published ${String(cited.published).slice(0, 10)})` : ""}, and we put together a local guide to neighborhoods and homes in the area. Reply if you would like a copy or help with the move.`,
      rationale: `${tag} — the person's own stated destination matches the corridor brief; consent ${consent.consentEventId ?? "on record"} (email, market_updates); source ${cited?.url ?? "cited on the brief"}.`,
      outreachReason: "relocation",
    }, svc)
    if (res.ok) proposed++
    else skip("proposal_refused")
  }
  return done(proposed, `${proposed} relocation explainer proposal(s) on the gated rail for people whose own stated destination is ${cityLabel}, ${state}`)
}

SIGNAL_HANDLERS["campaign_orchestrator:corridor_radar_brief"] = async (signal, ctx) => {
  const r = await proposeCorridorExplainerToStatedMovers(ctx.supabase as never, { brokerageId: ctx.brokerageId, payload: signal.payload })
  return r.proposed > 0 ? r.summary : null
}

/** Has this agent already a post whose brief starts with `brief`? post_brief is jsonb (m1607), where ILIKE is refused, so the
 *  prefix is compared here over every one of the agent's posts. null = the read was refused. */
async function postBriefStartsWith(client: any, brokerageId: string, agentId: string, brief: string): Promise<boolean | null> {
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const read = await readRosterPages<{ post_brief: unknown }>((from, to) =>
    client.from("social_posts").select("id, post_brief").eq("brokerage_id", brokerageId).eq("agent_id", agentId).order("id").range(from, to))
  if (!read.ok) { console.error(`[manager-signals] post history for "${brief}" refused: ${read.error}`); return null }
  return read.rows.some((briefRow) => typeof briefRow.post_brief === "string" && briefRow.post_brief.startsWith(brief))
}
