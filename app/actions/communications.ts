"use server"

import { requireStaffCaller } from "@/lib/auth/require-caller"
// =====================================================
// UNIFIED COMMUNICATIONS SERVICE
// =====================================================
// SMS and Email route through the kernel dispatch layer.
// Provider resolution cascade: user → team → brokerage → superadmin → system default.
// GHL-specific functions (logCall, notes, workflows, social, calendar) remain
// wired directly since they are GHL-only features with no provider alternative.

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
// Wave 157 (lane 157O.3): logGHLCall / syncContactToGHL are no longer imported here — the call log's CRM mirror rides
// lib/crm/sync.ts syncContactCallToCRM on the tenant's own credential.
import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity"
import { averageReplyMinutes } from "@/lib/intelligence/conversation-insights"
import { dispatchSms, dispatchEmail } from "@/lib/providers/dispatch"
// Imported directly, NOT through an `as any` cast. The cast that used to sit here hid
// five members this file calls that did not exist on the service at all — tsc could not
// see a single one, and each call was a runtime TypeError.
import { supabaseService } from "@/services/supabaseService"
import { checkSuppression } from "@/lib/kernel/compliance/check-suppression"

// =====================================================
// SEND SMS (via kernel dispatch — Twilio or GHL based on provider resolution)
// =====================================================

export async function sendSMS(params: {
  contactId: string
  message: string
  templateId?: string
  trackingData?: Record<string, any>
}) {
  // wave 159 (159F6 pass 2): the staff-seat floor — a client or vendor seat is refused before any read, write, send or spend
  const seat = await requireStaffCaller()
  if (!seat.ok) return { success: false, error: seat.error }
  const supabase = await createClient()

  // Look up contact for phone number and brokerage context
  const { data: contact } = await supabase
    .from("contacts")
    .select("first_name, last_name, phone, email, contact_type, status, source, brokerage_id, agent_id")
    .eq("id", params.contactId)
    .single()

  if (!contact) {
    return { success: false, error: "Contact not found" }
  }

  if (!contact.phone) {
    return { success: false, error: "Contact has no phone number" }
  }

  // Suppression check — hard stop before dispatch
  const suppression = await checkSuppression({
    brokerageId: contact.brokerage_id,
    contactId: params.contactId,
    channel: "sms",
    phone: contact.phone,
  })
  if (suppression.suppressed) {
    return { success: false, error: `SMS suppressed: ${suppression.reason}`, suppressed: true }
  }

  const result = await dispatchSms({
    to: contact.phone,
    message: params.message,
    brokerageId: contact.brokerage_id,
    userId: seat.userId, // the presser's own line, not the contact's agent's (TR2b)
    agentId: contact.agent_id ?? undefined,
    systemSource: "communications",
    channelPurpose: "conversation", // D11 (157R.1): a person-composed one-to-one text
    // contactId, NOT leadId. This read the recipient out of `contacts` above and
    // then handed that contacts.id to the leadId slot. dispatchSms picks its
    // lookup table with `params.contactId ? "contacts" : "leads"`, so it went
    // looking for a contacts.id in `leads`, found nothing, and the guard
    // `if (!recipientError && recipient)` fell through — which SKIPPED
    // evaluateOutboundCompliance entirely. Express consent, quiet hours and the
    // fair-housing content check never ran on anything sent through here.
    // (checkSuppression still ran, so DNC/opt-out by phone was never the hole.)
    contactId: params.contactId,
    metadata: params.trackingData,
  })

  // Log to activities for local tracking
  if (result.success) {
    // THE record that an SMS went out. The kernel reads channel/outcome/title
    // straight into the AI's picture of this contact, so a lost row makes the
    // assistant believe the message was never sent — and send it again.
    const { error: smsActivityError } = await supabase.from("activities").insert({
      brokerage_id: contact.brokerage_id,
      agent_id: contact.agent_id,
      contact_id: params.contactId,
      activity_type: "sms_sent",
      title: `SMS sent to contact`,
      description: `SMS sent: ${params.message.substring(0, 100)}`,
      notes: JSON.stringify({ message_id: result.messageId, provider: result.providerKey }),
      status: "completed",
      entity_type: "contact",
    })
    if (smsActivityError) {
      console.error("[communications] sms_sent activity REJECTED — the SMS was delivered but is not on the contact's record:", smsActivityError.message)
    }
  }

  return { ...result, providerKey: result.providerKey }
}

// =====================================================
// SEND EMAIL (via kernel dispatch — SendGrid or GHL based on provider resolution)
// =====================================================

export async function sendEmail(params: {
  contactId: string
  subject: string
  html: string
  text?: string
  from?: string
  templateId?: string
  attachments?: Array<{ url: string; filename: string }>
  /** Controls unsubscribe block in assembled email. Default: 'conversation' */
  channelPurpose?: 'conversation' | 'campaign' | 'update' | 'transactional'
}) {
  // wave 159 (159F6 pass 2): the staff-seat floor — a client or vendor seat is refused before any read, write, send or spend
  const seat = await requireStaffCaller()
  if (!seat.ok) return { success: false, error: seat.error }
  const supabase = await createClient()

  const { data: contact } = await supabase
    .from("contacts")
    .select("first_name, last_name, email, brokerage_id, agent_id")
    .eq("id", params.contactId)
    .single()

  if (!contact) {
    return { success: false, error: "Contact not found" }
  }

  if (!contact.email) {
    return { success: false, error: "Contact has no email address" }
  }

  // Suppression check — hard stop before dispatch
  const suppression = await checkSuppression({
    brokerageId: contact.brokerage_id,
    contactId: params.contactId,
    channel: "email",
    email: contact.email,
  })
  if (suppression.suppressed) {
    return { success: false, error: `Email suppressed: ${suppression.reason}`, suppressed: true }
  }

  // Kernel OS email assembly runs inside dispatchEmail() via assembleEmail().
  // Pass raw body HTML — do NOT call assembleEmail() here; that would double-assemble.
  const result = await dispatchEmail({
    to: contact.email,
    // 159F5 (R2D-P2a): the From is NEVER the caller's. `params.from` reached the platform SendGrid key as the sender, so any
    // session could send as any address. undefined = the dispatcher resolves the tenant's verified sender (lib/providers/
    // outbound-sender) and refuses when there is none. The parameter stays in the signature, ignored, so no caller breaks.
    from: undefined,
    subject: params.subject,
    html: params.html,
    text: params.text,
    channelPurpose: params.channelPurpose ?? "conversation",
    brokerageId: contact.brokerage_id,
    agentId: contact.agent_id ?? undefined,
    systemSource: "communications",
    // contactId, NOT leadId — same defect as sendSMS above; see the note there.
    contactId: params.contactId,
  })

  if (result.success) {
    // Same as sendSMS above: this row is the record of the send, not a log line.
    const { error: emailActivityError } = await supabase.from("activities").insert({
      brokerage_id: contact.brokerage_id,
      agent_id: contact.agent_id,
      contact_id: params.contactId,
      activity_type: "email_sent",
      title: `Email sent: ${params.subject}`,
      description: `Email sent: ${params.subject}`,
      notes: JSON.stringify({ message_id: result.messageId, provider: result.providerKey }),
      status: "completed",
      entity_type: "contact",
    })
    if (emailActivityError) {
      console.error("[communications] email_sent activity REJECTED — the email was delivered but is not on the contact's record:", emailActivityError.message)
    }
  }

  return { ...result, providerKey: result.providerKey }
}

// =====================================================
// LOG CALL (via GHL)
// =====================================================

export async function logCall(params: {
  contactId: string
  direction: "inbound" | "outbound"
  duration?: number
  recordingUrl?: string
  notes?: string
  outcome?: "answered" | "voicemail" | "no_answer" | "busy"
}) {
  // SESSION GATE + TENANT ANCHOR (added when this action was wired to the CRM
  // contact pane, lane E2 2026-08-28 — it previously had "no gate of its own",
  // as the behavioral-event note below records). Tenant from the SESSION,
  // never from params (§4): the contact must belong to the caller's brokerage
  // or the log is refused.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Not authenticated" }
  }

  // Tenant-scoped read (§4, lane N3a 2026-09-01): getContactById now REQUIRES
  // the session brokerage and applies it as an equality predicate, so a foreign
  // contact id finds nothing — the explicit post-read inequality check this
  // used to carry is subsumed by the predicate.
  const contact = await supabaseService.getContactById(params.contactId, ctx.brokerageId)

  if (!contact) {
    return { success: false, error: "Contact not found" }
  }

  // THE CALL IS LOGGED HERE FIRST (wave 157, lane 157O.3). It used to be pushed to GoHighLevel on the PLATFORM env credential —
  // every tenant's call log landed in the product's own GHL location — and logged locally ONLY when that push succeeded, so a
  // tenant with no GHL could not log a call at all. Now: the local activity is the record of fact; the mirror to the tenant's
  // OWN CRM runs after it through lib/crm/sync.ts syncContactCallToCRM (the same tenant-credential rule as the note mirror — a
  // platform-scope connection refused, one push per activity row, a timeout never re-pushed blind).
  const logged = await supabaseService.logActivity({
    contact_id: params.contactId,
    activity_type: `call_${params.direction}`,
    description: `${params.direction} call - ${params.outcome || "answered"}${params.duration ? ` (${Math.floor(params.duration / 60)}m ${params.duration % 60}s)` : ""}`,
    metadata: {
      duration: params.duration,
      outcome: params.outcome,
      recording_url: params.recordingUrl,
    },
  })
  const activityId = (logged as { id?: string } | null)?.id ?? null
  if (!activityId) return { success: false, error: "The call could not be logged." }

  let crmSync: import("@/lib/crm/sync").CRMNoteSyncResult | null = null
  try {
    const { syncContactCallToCRM } = await import("@/lib/crm/sync")
    crmSync = await syncContactCallToCRM({
      brokerageId: ctx.brokerageId, actorUserId: ctx.userId, agentId: (contact as { agent_id?: string | null }).agent_id ?? null, activityId,
      contact: { firstName: contact.first_name ?? null, lastName: contact.last_name ?? null, email: contact.email ?? null, phone: contact.phone ?? null },
      call: { direction: params.direction, duration: params.duration, recordingUrl: params.recordingUrl, notes: params.notes, outcome: params.outcome },
    })
  } catch (e) {
    crmSync = { status: "failed", providerKey: "ghl", reason: `The CRM sync could not run (${(e as Error)?.message ?? "unknown"}); the call is logged here.` }
  }
  const result = { success: true, activityId, crmSync, callId: crmSync?.externalNoteId ?? null }

  if (result.success) {
    // ── BEHAVIORAL EVENT (orphan burn-down, lane O — trackBehavioralEvent WIRED) ──
    // `call_answered` is worth 20 points in the scored vocabulary
    // (lib/lead-scoring/behavioral-events.ts:60) and is one of the four REPLY
    // events that drive the responsiveness factor — and NOTHING in the tree
    // produced one. The recorder's live call sites are all machine-side (IDX
    // views, the SendGrid event webhook, the inbound SMS/email router); a
    // contact picking up the phone is the one high-value signal that only an
    // AGENT can witness, which is precisely the caller
    // app/actions/ai-auto-response.ts:trackBehavioralEvent was written to serve
    // — its own header says so, and it had none.
    //
    // Routed through that action rather than the lib recorder ON PURPOSE: the
    // recorder is unauthenticated by contract and requires the caller to have
    // resolved tenant server-side, and `logCall` has no gate of its own. The
    // action resolves user + brokerage from the SESSION (never from these
    // params) and refuses when there is no tenant, so the behavioral write is
    // gated even though the call log around it is not.
    //
    // Only "answered" is recorded. A voicemail, a busy signal or a no-answer is
    // the agent acting, not the contact engaging, and scoring those would
    // reward dialling instead of reaching someone. Best-effort: this is
    // telemetry and must never fail the call log.
    if ((params.outcome ?? "answered") === "answered") {
      try {
        const { trackBehavioralEvent } = await import("@/app/actions/ai-auto-response")
        await trackBehavioralEvent({
          contactId: params.contactId,
          eventType: "call_answered",
          eventData: { direction: params.direction, duration_seconds: params.duration ?? null },
        })
      } catch (behaviouralErr) {
        console.error("[communications] behavioral call_answered event failed:", behaviouralErr)
      }
    }
  }

  return result
}

// =====================================================
// GET CONTACT HISTORY
// =====================================================
// TOMBSTONE (§1 keep-one, lane E2 2026-08-28) — `getContactHistory` deleted.
// SURVIVORS: app/actions/contact-details.ts:getContactActivity (the gated,
// multi-source contact timeline wired at app/crm/page.tsx:417) and
// `getRecentCommunications` below (the tenant-scoped message history). The
// GHL half of this twin pulled conversation history from GoHighLevel — but
// GHL is a one-way contact-data SYNC TARGET in this product, not a message
// transport (ruling recorded at lib/services/communication.service.tsx:174),
// and no surface ever rendered the pull: a stripped-source census found zero
// callers outside the the actions barrel (app/actions/index, deleted this wave) barrel, which itself has zero
// importers. The GHL fetcher chain (`getContactConversationHistory` +
// helpers) went with it — tombstone at services/goHighLevelService.ts.

export async function getCommunicationStats(params?: { agentId?: string; startDate?: string; endDate?: string }) {
  try {
    const supabase = await createClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return { success: false, error: "Unauthorized" }
    const { data: u } = await supabase
      .from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
    if (!u?.brokerage_id) return { success: false, error: "Unauthorized" }

    // Always scope to caller's brokerage; agentId narrows within it.
    let query = supabase
      .from("messages")
      .select("*")
      .eq("brokerage_id", u.brokerage_id)

    if (params?.agentId) query = query.eq("agent_id", params.agentId)
    if (params?.startDate) query = query.gte("created_at", params.startDate)
    if (params?.endDate) query = query.lte("created_at", params.endDate)

    const { data, error } = await query

    if (error) throw error

    // Average reply time in the window — THE ONE reply-gap rule (lib/intelligence/conversation-insights.ts averageReplyMinutes). null when no reply was
    // measured: the inbox says "no replies in this window", never a made-up minute count (it showed a constant 45).
    const reply = averageReplyMinutes((data ?? []) as any[])

    // Calculate stats
    const stats = {
      total: data?.length || 0,
      sms: data?.filter((c: any) => c.type === "sms").length || 0,
      email: data?.filter((c: any) => c.type === "email").length || 0,
      call: data?.filter((c: any) => c.type === "call").length || 0,
      byDay: data?.reduce((acc: any, c: any) => {
        const day = new Date(c.created_at).toISOString().split('T')[0]
        acc[day] = (acc[day] || 0) + 1
        return acc
      }, {}),
      avgResponseMinutes: reply.avgMinutes,
      repliesMeasured: reply.replies,
    }

    return { success: true, stats }
  } catch (error: any) {
    return { success: false, error: error.message }
  }
}

/**
 * Recent message history for a contact.
 *
 * GATED + TENANT-SCOPED (was neither). `"use server"` makes this a public HTTP
 * endpoint and it had no session: `.eq("contact_id", contactId)` was the only
 * predicate, so a contact uuid returned **the full bodies of every SMS and email
 * exchanged with that person** — the most sensitive read in this file. The
 * `messages` table's own RLS was the sole barrier, which is precisely the
 * assumption this codebase has already been burned by; the app layer now states
 * the invariant too, so a future swap to a service client cannot silently open it.
 *
 * `limit` is clamped — it went straight into `.limit()`.
 */
export async function getRecentCommunications(contactId: string, limit = 20) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized", communications: [] }
    }

    const capped = Math.min(Math.max(Math.trunc(limit) || 20, 1), 200)
    const supabase = await createClient()

    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .eq("contact_id", contactId)
      .eq("brokerage_id", ctx.brokerageId)
      .order("created_at", { ascending: false })
      .limit(capped)

    if (error) throw error

    return { success: true, communications: data || [] }
  } catch (error: any) {
    return { success: false, error: error.message, communications: [] }
  }
}

// TOMBSTONE (wave 157, lane 157O.3 — CLAUDE.md §1 case 1, D25 merge-before-retire, W157-39): addContactNote({ contactId, note,
// category }) lived here — the unused NAMESAKE of the canonical note writer. SURVIVOR: app/actions/contacts.ts:654 addContactNote
// (the CRM note box app/crm/page.tsx and the voice assistant call it). MERGED ONTO THE SURVIVOR FIRST, every unique capability:
//   · the external-CRM mirror (syncContactToGHL + addGHLContactNote) → lib/crm/sync.ts:502 syncContactNoteToCRM, called by the
//     survivor after its insert — now on the TENANT's own GHL credential (this path used the PLATFORM env credential, so a tenant's
//     note bodies went to the product's own GHL location), never for a private note, with one receipt per note
//     (contact.note.crm_sync, at most once; a timeout is `unknown`, reconciled before any re-push);
//   · the contact-in-tenant proof (getContactById(contactId, brokerageId)) → the survivor's tenant-pinned contacts read;
//   · the external ids it returned (ghlNoteId) → the survivor's `crmSync.externalNoteId` / `externalContactId`.
// NOT migrated, deliberately: `category` (no column — never persisted) and the service-role local insert
// (services/supabaseService.ts addContactNote, retired with it — it wrote no author_user_id; the survivor stamps the real actor).
// Proof: scripts/wave157-o3-guard.ts §W157-39 drives the survivor and fails if the mirror disappears.

// =====================================================
// SOCIAL MEDIA POSTING (via GHL)
// =====================================================

// =====================================================
// SCHEDULE APPOINTMENT (via GHL Calendar)
// =====================================================

// =====================================================
// TRIGGER GHL AUTOMATION
// =====================================================

// TOMBSTONE (wave 155, lane 155B2 — CLAUDE.md §1 / §4): sendNotificationToAgent(userId, notification) lived here — an UNGATED
// "use server" export (every export of this file is a public endpoint) that wrote a notification and an activity row for ANY
// users.id with caller-supplied text: no session, no tenant, no role. Its last callers (the orchestrator's hot-lead and
// overdue bells) were retired in the same wave. SURVIVORS: lib/transactions/notification-service.ts (milestone notices, reached
// through lib/transactions/deadline-monitor.ts raiseMilestoneOverdue) and broadcastTeamAnnouncement below (session-gated,
// tenant-scoped in-app notices).

// =====================================================
// BROKER → THEIR-AGENTS BROADCAST (in-app announcement)
// =====================================================
// The tenant-level sibling of the platform-staff announcement lane
// (app/actions/superadmin/platform-announcements.ts): the tenancy PRINCIPAL
// (broker/admin always; the solo agent on solo tier; the team lead on team
// tier — lib/kernel/tenancy-principal.ts) composes one internal announcement
// and it fans out as ONE notifications row per recipient in the in-app rail.
//
// IN-APP ONLY by design: this writes notifications rows (channel "in_app") and
// never touches email/SMS/voice, so NO egress gates (suppression / DNC /
// provider dispatch) apply — nothing here leaves the platform.
//
// Scoping: broker/admin may address the whole brokerage or one team; a team
// lead (principal on the team tier without a broker/admin seat) is ALWAYS
// forced to their own team — they govern their team, not the brokerage.
// Ledgered in lifecycle_events (event_type "team_announcement_posted") so the
// act is auditable; counters are honest (rows actually written, or zero).

/** notifications.type for tenant-internal team announcements. */
const TEAM_ANNOUNCEMENT_TYPE = "team_announcement"

// SCOPE LADDER (kept inline — team_lead is deliberately forced to team scope,
// so this must not widen to the shared operational roster): 'superadmin' /
// 'super_admin' removed — tested against users.user_type, where 0 live rows
// store either spelling.
const BROADCAST_ADMIN_ROLES = new Set(["broker", "admin", "broker_owner", "broker_admin"])

/** Staff seats (users.user_type) included in a whole-brokerage announcement
 *  alongside every active agent. */
const BROKERAGE_STAFF_TYPES = ["broker", "admin", "tc"] as const

/**
 * The recipients of one announcement audience. Every read's error is READ: a refused read refuses the send ("nothing was sent"),
 * never a quietly shorter list (wave 159 round QZ, lane FA — the team and brokerage reads used to destructure `data` only).
 */
async function resolveAnnouncementRecipients(
  svc: any,
  params: { brokerageId: string; scope: "brokerage" | "team" | "office"; teamId: string | null; officeId?: string | null },
): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  const ids = new Set<string>()
  const refused = { ok: false as const, error: "The people in this audience could not be read right now — nothing was sent." }
  if (params.scope === "office" && params.officeId) {
    return resolveOfficeRecipients(svc, params.brokerageId, params.officeId)
  }
  // EVERY RECIPIENT, PAGED (wave 159 round QZ, fix lane FP1 — independent review B). These roster reads were capped (500 / 1,000
  // / 2,000) and unordered, and PostgREST answers at most its max-rows anyway: in a large brokerage the announcement reached the
  // first 1,000 people and said it was sent. readRosterPages (lib/kernel/resolve-user-team.ts) reads to the end, ordered by id;
  // a refused page refuses the send (nothing is sent to a partial audience).
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  if (params.scope === "team" && params.teamId) {
    // Team scope: the team's ACTIVE agents + the team lead.
    const teamAgents = await readRosterPages<{ user_id: string | null }>((from, to) => svc
      .from("agents")
      .select("id, user_id")
      .eq("brokerage_id", params.brokerageId)
      .eq("team_id", params.teamId)
      .eq("is_active", true)
      .not("user_id", "is", null)
      .order("id", { ascending: true })
      .range(from, to))
    if (!teamAgents.ok) return refused
    for (const a of teamAgents.rows) {
      if (a.user_id) ids.add(a.user_id)
    }
    const { data: team, error: teamErr } = await svc
      .from("teams")
      .select("team_lead_id")
      .eq("id", params.teamId)
      .eq("brokerage_id", params.brokerageId)
      .maybeSingle()
    if (teamErr) return refused
    if ((team as any)?.team_lead_id) ids.add((team as any).team_lead_id)
  } else {
    // Brokerage scope: every ACTIVE agent + broker/admin/TC staff seats.
    const [agentsRes, staffRes] = await Promise.all([
      readRosterPages<{ user_id: string | null }>((from, to) => svc
        .from("agents")
        .select("id, user_id")
        .eq("brokerage_id", params.brokerageId)
        .eq("is_active", true)
        .not("user_id", "is", null)
        .order("id", { ascending: true })
        .range(from, to)),
      readRosterPages<{ id: string }>((from, to) => svc
        .from("users")
        .select("id")
        .eq("brokerage_id", params.brokerageId)
        .in("user_type", BROKERAGE_STAFF_TYPES as unknown as string[])
        .order("id", { ascending: true })
        .range(from, to)),
    ])
    if (!agentsRes.ok || !staffRes.ok) return refused
    for (const a of agentsRes.rows) {
      if (a.user_id) ids.add(a.user_id)
    }
    for (const u of staffRes.rows) {
      if (u.id) ids.add(u.id)
    }
  }
  return { ok: true, ids: Array.from(ids) }
}

/**
 * OFFICE SCOPE (wave 159 round QZ, lane FA — the reviewer: an office broker's composer offered "their office's team" but never
 * their OFFICE): the office's ACTIVE agents, its broker / admin / TC staff, and the leads of its teams. A person's office is the
 * ONE precedence every list already applies (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope, its users.id form): an
 * agent's team's office first, then their own office by lib/kernel/resolve-user-office.ts pickUserOffice (the person's pin, then
 * the agents row's); a staff seat with no agents row by their own office pin, then their team's office. Fail closed.
 */
async function resolveOfficeRecipients(svc: any, brokerageId: string, officeId: string): Promise<{ ok: true; ids: string[] } | { ok: false; error: string }> {
  const { pickUserOffice } = await import("@/lib/kernel/resolve-user-office")
  // Paged to the end, ordered by id (fix lane FP1 — see resolveAnnouncementRecipients above); a refused page refuses the send.
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const [agentsRes, pinnedRes, teamsRes] = await Promise.all([
    readRosterPages<{ user_id: string | null; team_id: string | null; location_id: string | null }>((from, to) =>
      svc.from("agents").select("id, user_id, team_id, location_id").eq("brokerage_id", brokerageId).eq("is_active", true).not("user_id", "is", null).order("id", { ascending: true }).range(from, to)),
    readRosterPages<{ id: string; location_id: string | null; team_id: string | null; user_type: string | null }>((from, to) =>
      svc.from("users").select("id, location_id, team_id, user_type").eq("brokerage_id", brokerageId).or("location_id.not.is.null,team_id.not.is.null").order("id", { ascending: true }).range(from, to)),
    readRosterPages<{ id: string; location_id: string | null; team_lead_id: string | null }>((from, to) =>
      svc.from("teams").select("id, location_id, team_lead_id").eq("brokerage_id", brokerageId).is("deleted_at", null).order("id", { ascending: true }).range(from, to)),
  ])
  if (!agentsRes.ok || !pinnedRes.ok || !teamsRes.ok) return { ok: false, error: "The office's people could not be read right now — nothing was sent." }
  const teams = teamsRes.rows
  const teamOffice = new Map(teams.map((t) => [t.id, t.location_id ?? null]))
  const pinned = pinnedRes.rows
  const person = new Map(pinned.map((u) => [u.id, u]))
  const ids = new Set<string>()
  for (const a of agentsRes.rows) {
    if (!a.user_id) continue
    const teamId = a.team_id ?? person.get(a.user_id)?.team_id ?? null
    const office = (teamId ? teamOffice.get(teamId) ?? null : null) ?? pickUserOffice(person.get(a.user_id)?.location_id ?? null, a.location_id).locationId
    if (office === officeId) ids.add(a.user_id)
  }
  const staff = new Set<string>(BROKERAGE_STAFF_TYPES)
  for (const u of pinned) {
    if (!staff.has(String(u.user_type ?? ""))) continue
    const office = u.location_id ?? (u.team_id ? teamOffice.get(u.team_id) ?? null : null)
    if (office === officeId) ids.add(u.id)
  }
  for (const t of teams) if (t.location_id === officeId && t.team_lead_id) ids.add(t.team_lead_id)
  return { ok: true, ids: [...ids] }
}

type AnnouncementTeam = { id: string; location_id: string | null; team_lead_id: string | null }
type AnnouncementReach =
  | { ok: true; brokerage: boolean; teamIn: (team: AnnouncementTeam) => boolean; officeIds: string[]; defaultTeamId: string | null; defaultAudience: string | null; leadsTeams: boolean }
  | { ok: false; error: string }

/**
 * WHO MAY BE ADDRESSED — the ONE audience rule for the composer's list (listAnnouncementTeamsAction) and the send
 * (notifyBrokerageAgentsAction), from the SESSION's ids (never a body). Wave 159 round QZ, lanes QQ and FA.
 *   · a broker / admin seat: the ONE list scope (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope — lane 159A4's rule,
 *     moved here so the list asks it too): the whole brokerage, every office and every team only with the tenant-wide scope
 *     (default: the whole brokerage); an office broker their own OFFICE(S) and the teams inside them (default: their office);
 *     all need write reach;
 *   · anyone else who LEADS a team (teams.team_lead_id, live — CLAUDE.md §4 "a team is a mini brokerage"): the teams they lead,
 *     never the whole brokerage nor an office (default: their team). This holds whether or not the tenant's tier makes them its
 *     tenancy principal — a brokerage-tier team lead announces to the team they lead and to nothing wider (lane FA; before, the
 *     principal gate refused them outright and the composer said "There is no one you can announce to");
 *   · a non-admin tenancy principal who leads no team (a solo shop): their own "brokerage".
 * Every read's error is read; a refused read refuses (fail closed). Not exported: a "use server" export is a public endpoint.
 */
async function announcementReach(svc: any, ctx: { userId: string; brokerageId: string; role: string }, principal: boolean): Promise<AnnouncementReach> {
  if (!BROADCAST_ADMIN_ROLES.has(ctx.role)) {
    const { data: led, error: ledErr } = await svc.from("teams").select("id").eq("brokerage_id", ctx.brokerageId).eq("team_lead_id", ctx.userId).is("deleted_at", null).order("name").limit(100)
    if (ledErr) return { ok: false, error: "Your team could not be read right now — nothing was sent." }
    const ledIds = ((led ?? []) as Array<{ id: string }>).map((t) => t.id)
    if (ledIds.length === 0) {
      return principal
        ? { ok: true, brokerage: true, teamIn: () => false, officeIds: [], defaultTeamId: null, defaultAudience: "brokerage", leadsTeams: false }
        : { ok: true, brokerage: false, teamIn: () => false, officeIds: [], defaultTeamId: null, defaultAudience: null, leadsTeams: false }
    }
    return { ok: true, brokerage: false, teamIn: (t) => ledIds.includes(t.id), officeIds: [], defaultTeamId: ledIds[0], defaultAudience: `team:${ledIds[0]}`, leadsTeams: true }
  }
  if (!principal) return { ok: false, error: "Your seat cannot send announcements." }
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.role })
  if (!listed.ok) return { ok: false, error: listed.error }
  if (!listed.scope.canWrite) return { ok: false, error: "Your seat cannot send announcements." }
  if (listed.scope.kind === "tenant") return { ok: true, brokerage: true, teamIn: () => true, officeIds: listed.scope.locationIds, defaultTeamId: null, defaultAudience: "brokerage", leadsTeams: false }
  const scope = listed.scope
  const officeIds = scope.kind === "offices" ? scope.locationIds : []
  return {
    ok: true, brokerage: false, teamIn: (t) => agentWorkInListScope(scope, { teamId: t.id, locationId: t.location_id ?? null }),
    officeIds, defaultTeamId: null, defaultAudience: officeIds[0] ? `office:${officeIds[0]}` : null, leadsTeams: false,
  }
}

/**
 * notifyBrokerageAgentsAction — principal-gated fan-out of one internal
 * announcement to every active agent/staff user in the caller's brokerage
 * (or one team). In-app notifications rail only — never email/SMS.
 */
export async function notifyBrokerageAgentsAction(input: {
  subject: string
  body: string
  priority?: "low" | "medium" | "high"
  /** "brokerage", "office" or "team" — judged by announcementReach: an audience outside the sender's reach is refused in
   *  words, never rewritten. Unsaid (the voice lane): the sender's widest permitted audience. */
  scope?: "brokerage" | "team" | "office"
  /** Team to address with team scope (must be a team inside the sender's reach). */
  teamId?: string | null
  /** Office to address with office scope (must be one of the sender's own offices, or any office for a tenant-wide seat). */
  officeId?: string | null
},
/**
 * Sessionless-caller overload (voice webhook): the caller supplies its OWN
 * verified client + acting users.id, and the SAME principal guard below runs
 * against the DB through that client. The cookie path stays the default —
 * every existing caller is untouched. A browser cannot spoof this param:
 * server-action deserialization cannot produce a functioning Supabase client,
 * so a forged `caller` fails closed at the guard query.
 */
caller?: { client: { from: (t: string) => any }; actorUserId: string },
): Promise<{ ok: boolean; notified?: number; scope?: "brokerage" | "team" | "office"; error?: string }> {
  let ctx: { userId: string; brokerageId: string; role: string }
  if (caller) {
    if (typeof caller.client?.from !== "function" || typeof caller.actorUserId !== "string" || !caller.actorUserId) {
      return { ok: false, error: "Not authenticated" }
    }
    const { data: userRow } = await caller.client
      .from("users")
      .select("brokerage_id, user_type")
      .eq("id", caller.actorUserId)
      .maybeSingle()
    const row = userRow as { brokerage_id?: string | null; user_type?: string | null } | null
    if (!row?.brokerage_id) return { ok: false, error: "Not authenticated" }
    ctx = { userId: caller.actorUserId, brokerageId: row.brokerage_id, role: String(row.user_type ?? "agent") }
  } else {
    const sessionCtx = await getAgentContext()
    if (!sessionCtx.isAuthenticated || !sessionCtx.brokerageId) return { ok: false, error: "Not authenticated" }
    ctx = { userId: sessionCtx.userId, brokerageId: sessionCtx.brokerageId, role: sessionCtx.role }
  }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const { isTenancyPrincipal } = await import("@/lib/kernel/tenancy-principal")
  const svc = createServiceClient()

  const principal = await isTenancyPrincipal(svc, {
    userId: ctx.userId,
    brokerageId: ctx.brokerageId,
    role: ctx.role,
  })
  // Wave 159 round QZ (lane FA): the tenancy principal, OR the lead of a team (teams.team_lead_id) — who may address only the
  // team they lead (announcementReach). Anyone else is refused before any other read.
  const reach = await announcementReach(svc, ctx, principal)
  if (!reach.ok) return { ok: false, error: reach.error }
  if (!principal && !reach.leadsTeams) return { ok: false, error: "Forbidden — only the tenancy principal can announce to the team" }

  const subject = (input.subject ?? "").trim()
  const body = (input.body ?? "").trim()
  if (!subject) return { ok: false, error: "A subject is required" }
  if (!body) return { ok: false, error: "A message is required" }
  const priority = input.priority === "high" || input.priority === "low" ? input.priority : "medium"

  // ── Resolve effective scope ── WAVE 159 round QZ (lane QQ — the integrator: "the team announcement composer offers office
  // brokers and team leads 'Whole brokerage'"). The audience is judged by ONE rule, announcementReach below, which also builds the
  // composer's list — so the list never offers what this send refuses. A team lead's whole-brokerage audience, or a team they do
  // not lead, was silently REWRITTEN to their own team; it is now REFUSED in words (a forged request is not quietly obeyed). An
  // audience left unsaid (the voice lane) takes the sender's widest permitted one, as before. Before the author read and the fan-out.
  // (lane FA) An OFFICE audience: one of the sender's own offices (any office for a tenant-wide seat) — refused in words otherwise.
  const unsaid = input.scope == null
  const wantsOffice = input.scope === "office" || (unsaid && !reach.brokerage && !reach.leadsTeams && reach.officeIds.length > 0)
  const wantsTeam = !wantsOffice && (input.scope === "team" || (unsaid && !reach.brokerage))
  let scope: "brokerage" | "team" | "office" = "brokerage"
  let teamId: string | null = null
  let officeId: string | null = null
  if (wantsOffice) {
    officeId = input.officeId ?? (unsaid ? reach.officeIds[0] ?? null : null)
    if (!officeId) return { ok: false, error: "Pick an office for an office announcement — nothing was sent." }
    if (!reach.officeIds.includes(officeId)) return { ok: false, error: "That office is outside the offices you oversee — nothing was sent." }
    scope = "office"
  } else if (!wantsTeam) {
    if (!reach.brokerage) {
      return { ok: false, error: "A whole-brokerage announcement is for seats that oversee every office — pick one of your teams. Nothing was sent." }
    }
  } else {
    teamId = input.teamId ?? reach.defaultTeamId
    if (!teamId) return { ok: false, error: "Pick a team for a team-scoped announcement" }
    const { data: team, error: teamErr } = await svc.from("teams").select("id, location_id, team_lead_id").eq("id", teamId).eq("brokerage_id", ctx.brokerageId).is("deleted_at", null).maybeSingle()
    if (teamErr) return { ok: false, error: "That team could not be read right now." }
    if (!team || !reach.teamIn(team as AnnouncementTeam)) {
      return { ok: false, error: reach.brokerage ? "That team is not in your brokerage — nothing was sent." : "That team is outside the teams you lead or the offices you oversee — nothing was sent." }
    }
    scope = "team"
  }

  // ── Author attribution (mirrors the platform-announcement idiom) ──
  // A refused read signs the note generically (said in the log) — the name is attribution, not authority.
  const { data: me, error: meErr } = await svc.from("users").select("email, first_name, last_name").eq("id", ctx.userId).maybeSingle()
  if (meErr) console.error(`[notifyBrokerageAgents] author name read refused — signed generically: ${meErr.message}`)
  const author =
    [(me as any)?.first_name, (me as any)?.last_name].filter(Boolean).join(" ") || (me as any)?.email || "Your broker"

  // ── Fan out: one notifications row per recipient ──
  const resolved = await resolveAnnouncementRecipients(svc, { brokerageId: ctx.brokerageId, scope, teamId, officeId })
  if (!resolved.ok) return { ok: false, error: resolved.error }
  const recipientIds = resolved.ids
  if (recipientIds.length === 0) {
    return { ok: false, error: "No active agents or staff resolved for this scope — nothing was sent" }
  }

  const rows = recipientIds.map((userId) => ({
    user_id: userId,
    brokerage_id: ctx.brokerageId,
    type: TEAM_ANNOUNCEMENT_TYPE,
    title: subject.slice(0, 200),
    body: `${body}\n— ${author}`.slice(0, 480),
    priority,
    channel: "in_app",
    is_read: false,
  }))
  // D22 (wave 157, lane 157O.2): a roster-wide announcement is PRIVILEGED_HUMAN_CONTROLLED — decided for THIS principal on the action
  // ledger's approval plane, the principal check re-read at execution, and the fan-out executed carrying the decision (the sink re-checks
  // tenant and expiry). The AI draft (draftTeamAnnouncementAction) only returns copy to the composer; it never sends.
  const { runTenantUnderApprovalTier } = await import("@/lib/kernel/approval-tiers")
  // (lane FA) The principal of a TEAM-scoped act is the tenancy principal OR the lead of the addressed team (teams.team_lead_id,
  // re-read here and again at execution) — CLAUDE.md §4 "a team is a mini brokerage". A wider act has no such second road.
  const principalNow = async () => {
    const tenancy = await isTenancyPrincipal(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, role: ctx.role })
    let leadsAddressedTeam = false
    if (!tenancy && scope === "team" && teamId) {
      const { data: t, error: tErr } = await svc.from("teams").select("team_lead_id").eq("id", teamId).eq("brokerage_id", ctx.brokerageId).is("deleted_at", null).maybeSingle()
      leadsAddressedTeam = !tErr && !!t && (t as { team_lead_id?: string | null }).team_lead_id === ctx.userId
    }
    const how = tenancy ? "isTenancyPrincipal" : "teams.team_lead_id (the lead of the addressed team)"
    return { kind: "session_user" as const, userId: ctx.userId, verifiedBy: caller ? `verified caller client + ${how}` : `getAgentContext + ${how}`, brokerageId: ctx.brokerageId,
      principal: tenancy || leadsAddressedTeam }
  }
  const announceReq = { path: "server_action:app/actions/communications.ts#notifyBrokerageAgentsAction", initiator: await principalNow(), scope: { brokerageId: ctx.brokerageId },
    subject: { type: scope === "team" ? "team" : scope === "office" ? "office" : "brokerage", id: scope === "team" && teamId ? teamId : scope === "office" && officeId ? officeId : ctx.brokerageId }, now: new Date() }
  const governed = await runTenantUnderApprovalTier(announceReq, async () => svc.from("notifications").insert(rows) as unknown as Promise<{ error: { message: string } | null }>,
    { client: svc, succeeded: (x) => !x.error, summarize: (x) => ({ recipients: rows.length, scope, written: !x.error }), recheck: async () => ({ ...announceReq, initiator: await principalNow(), now: new Date() }) })
  if (!governed.ok) return { ok: false, error: governed.error }
  const insertError = governed.result.error
  if (insertError) {
    console.error("[notifyBrokerageAgents] fan-out insert failed:", insertError.message)
    return { ok: false, error: "Announcement was not delivered — the notification write failed" }
  }

  // ── Ledger the act (audit + dedupe marker) — best-effort, never blocks ──
  await sentinelWrite(svc, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: ctx.brokerageId,
      entityType: scope === "team" ? "team" : scope === "office" ? "location" : "brokerage",
      entityId: scope === "team" && teamId ? teamId : scope === "office" && officeId ? officeId : ctx.brokerageId,
      event: "team_announcement_posted",
      actorUserId: ctx.userId,
      metadata: { subject, priority, scope, team_id: teamId, office_id: officeId, notified: recipientIds.length },
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "team_announcement_ledger", reason: "audit + dedupe marker — best-effort by design, never blocks" })

  return { ok: true, notified: recipientIds.length, scope }
}

/**
 * draftTeamAnnouncementAction — optional AI polish for the composer. Drafts
 * the announcement in the tenant's brand voice (lib/ai-isa/brand-voice-prompt
 * resolves the tone) via the generatePersonaCopy seam; the caller's own raw
 * subject/body is the deterministic FALLBACK FLOOR — the composer always gets
 * real copy back even when the gateway is down.
 */
export async function draftTeamAnnouncementAction(input: {
  subject: string
  body: string
}): Promise<{ ok: boolean; subject?: string; body?: string; error?: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Not authenticated" }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const { isTenancyPrincipal } = await import("@/lib/kernel/tenancy-principal")
  const svc = createServiceClient()
  const principal = await isTenancyPrincipal(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, role: ctx.role })
  // (lane FA) Whoever may SEND may draft: the tenancy principal, or the lead of a team (announcementReach — the one rule).
  if (!principal) {
    const reach = await announcementReach(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, role: ctx.role }, false)
    if (!reach.ok || !reach.leadsTeams) return { ok: false, error: "Forbidden" }
  }

  const subject = (input.subject ?? "").trim()
  const body = (input.body ?? "").trim()
  if (!subject && !body) return { ok: false, error: "Give the draft something to work with" }

  // Tenant brand voice → tone hint; the raw input is the fallback floor.
  let tone: string | null = null
  try {
    const { loadBrandVoicePrompt } = await import("@/lib/ai-isa/brand-voice-prompt")
    const voice = await loadBrandVoicePrompt({ brokerageId: ctx.brokerageId })
    tone = voice.tone
  } catch {
    /* voice profile unavailable → neutral tone; the fallback still stands */
  }

  const fallback = { subject: subject || "Team announcement", body: body || subject }
  try {
    const { generatePersonaCopy, realCopyGenerator } = await import("@/lib/kernel/ai-copy")
    const drafted = await generatePersonaCopy(
      {
        goal: "a short INTERNAL team announcement from the broker to their own agents — clear, warm, action-first, no marketing fluff",
        facts: [subject ? `Topic: ${subject}` : null, body ? `Details: ${body}` : null].filter(Boolean) as string[],
        channel: "in_app",
        persona: { audience: "agent", tone: tone ?? undefined },
        words: 80,
        // 151I: the announcement is drafted in the BROKER's own voice (compiled from the identity ref inside the generator).
        sender: { brokerageId: ctx.brokerageId, agentUserId: ctx.userId },
      },
      fallback,
      { generator: realCopyGenerator },
    )
    return { ok: true, subject: drafted.subject?.trim() || fallback.subject, body: drafted.body?.trim() || fallback.body }
  } catch {
    // Gateway down → the principal's own words are the floor.
    return { ok: true, subject: fallback.subject, body: fallback.body }
  }
}

/** The audiences the composer may offer — the SAME rule the send applies (announcementReach), so the list never offers what the
 *  send refuses: `brokerage` (may address the whole brokerage), the OFFICES inside the sender's reach and the teams inside it
 *  (id + name), and `defaultAudience` — the viewer's own scope ("brokerage", "office:<id>" or "team:<id>"), which the composer
 *  selects first (wave 159 round QZ, lane FA). Gated like the send: the tenancy principal, or the lead of a team; anyone else
 *  is offered nothing. */
export async function listAnnouncementTeamsAction(): Promise<{
  ok: boolean
  teams?: Array<{ id: string; name: string }>
  offices?: Array<{ id: string; name: string }>
  brokerage?: boolean
  defaultAudience?: string | null
  error?: string
}> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { ok: false, error: "Not authenticated" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { isTenancyPrincipal } = await import("@/lib/kernel/tenancy-principal")
  const svc = createServiceClient()
  const who = { userId: ctx.userId, brokerageId: ctx.brokerageId, role: ctx.role }
  const principal = await isTenancyPrincipal(svc, who)
  const reach = await announcementReach(svc, who, principal)
  if (!reach.ok) return { ok: false, error: reach.error }
  if (!principal && !reach.leadsTeams) return { ok: true, teams: [], offices: [], brokerage: false, defaultAudience: null }
  let offices: Array<{ id: string; name: string }> = []
  if (reach.officeIds.length) {
    const { data: locs, error: locErr } = await svc.from("locations").select("id, name").eq("brokerage_id", ctx.brokerageId).in("id", reach.officeIds).order("name")
    if (locErr) return { ok: false, error: "Your offices could not be read right now." }
    offices = ((locs ?? []) as Array<{ id: string; name: string | null }>).map((l) => ({ id: l.id, name: String(l.name ?? "").trim() || "Unnamed office" }))
  }
  const { data, error } = await svc
    .from("teams")
    .select("id, name, location_id, team_lead_id")
    .eq("brokerage_id", ctx.brokerageId)
    .is("deleted_at", null)
    .order("name")
    .limit(100)
  if (error) return { ok: false, error: "Your teams could not be read right now." }
  const teams = ((data ?? []) as Array<AnnouncementTeam & { name: string | null }>)
    .filter((t) => reach.teamIn(t))
    .map((t) => ({ id: t.id, name: String(t.name ?? "").trim() || "Unnamed team" }))
  const defaultAudience = reach.defaultAudience ?? (offices[0] ? `office:${offices[0].id}` : teams[0] ? `team:${teams[0].id}` : null)
  return { ok: true, teams, offices, brokerage: reach.brokerage, defaultAudience }
}
