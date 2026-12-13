"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { computeMentorLift, type MentorLift } from "@/lib/recruiting/mentor-lift"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"
import { requireCaller } from "@/lib/auth/require-caller"

// TOMBSTONE: local requireCaller merged onto lib/auth/require-caller.ts:159
// requireCaller (imported above) — §1/§6 SAME BODY census round 3, 2026-09-09.
// `userType` is now `string | null` (was `String(u.user_type ?? "")`); every
// downstream reader here (resolveTenantAdmin) already accepts null.

/**
 * Log a mentor session (mentor-side). Records it in the canonical mentor_sessions table and awards the
 * consolidated gamification ledger points (MENTOR_SESSION_HELD, 75) to BOTH mentor and mentee — reinforcing
 * the single-ledger consolidation. A low mentee rating (<=2) surfaces a mismatch flag to the broker.
 */
export async function logMentorSession(input: {
  relationshipId?: string | null
  mentorAgentId: string
  menteeAgentId: string
  sessionType?: string
  durationMinutes?: number
  topics?: string[]
  menteeRating?: number
  actionItem?: string
  notes?: string
}): Promise<{ ok: boolean; id?: string; error?: string }> {
  // WAVE 154 (lane 154E) — GATE FIRST, THEN THE SERVICE CLIENT (CLAUDE.md §4). This public "use server" export used to
  // take ANY mentor and mentee agents.id from the request, derive the tenant from the mentor's row, and insert through the
  // service client: any signed-in seat could log sessions for any pair in any brokerage, and every call paid 75 points to
  // both. Now: the tenant is the SESSION's; the pair must be an ACTIVE system-matched agent_mentor_relationships row in it;
  // the caller must be one of the two parties or a tenant admin. relationship_id is that row's id (server-derived) and is
  // the reactor's once-key (one award per pairing per ISO week — lib/gamification/award-points.ts).
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  const svc = createServiceClient()
  const brokerageId = caller.brokerageId

  const { data: pairing, error: pairingErr } = await svc.from("agent_mentor_relationships").select("id")
    .eq("brokerage_id", brokerageId).eq("mentor_agent_id", input.mentorAgentId).eq("mentee_agent_id", input.menteeAgentId)
    .eq("status", "active").order("start_date", { ascending: false }).limit(1).maybeSingle()
  if (pairingErr) return { ok: false, error: `Could not verify the mentor pairing: ${pairingErr.message}` }
  if (!pairing?.id) return { ok: false, error: "There is no active mentor pairing between these two agents in your brokerage." }

  const { data: callerAgent, error: callerAgentErr } = await svc.from("agents").select("id")
    .eq("user_id", caller.userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (callerAgentErr) return { ok: false, error: `Could not resolve your agent record: ${callerAgentErr.message}` }
  const isParty = !!callerAgent?.id && (callerAgent.id === input.mentorAgentId || callerAgent.id === input.menteeAgentId)
  if (!isParty) {
    const admin = await resolveTenantAdmin(caller.supabase, caller.userId, { user_type: caller.userType, brokerage_id: brokerageId })
    if (!admin.ok) return { ok: false, error: admin.error }
    if (!admin.isTenantAdmin) return { ok: false, error: "Only the mentor, the mentee or a brokerage admin can log this session." }
    // WAVE 159 (lane 159A4): the roster is a role, not a reach — a team lead or an office broker logs (and so pays points for)
    // only a pairing whose two agents sit in its list scope, with write reach (lib/auth/agent-work-oversight.ts). Before the
    // insert, the event and the bell.
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(svc, { userId: caller.userId, brokerageId, userType: caller.userType })
    if (!listed.ok) return { ok: false, error: listed.error }
    if (!listed.scope.canWrite || !agentWorkInListScope(listed.scope, { agentId: input.mentorAgentId }) || !agentWorkInListScope(listed.scope, { agentId: input.menteeAgentId })) {
      return { ok: false, error: "This pairing includes an agent outside the teams or offices you oversee." }
    }
  }
  const user = { id: caller.userId }

  const { data: row, error } = await svc.from("mentor_sessions").insert({
    brokerage_id: brokerageId, relationship_id: pairing.id,
    mentor_agent_id: input.mentorAgentId, mentee_agent_id: input.menteeAgentId,
    session_type: input.sessionType ?? "check_in", duration_minutes: input.durationMinutes ?? null,
    topics: input.topics ?? null, mentee_rating: input.menteeRating ?? null,
    action_item: input.actionItem ?? null, mentor_notes: input.notes ?? null, logged_by: user.id,
  }).select("id").single()
  if (error || !row) return { ok: false, error: error?.message ?? "insert failed" }

  // TOMBSTONE (wave 103, lane 103C): the direct awardAgentPoints loop over
  // [mentor, mentee] that stood here moved onto the EVENT REACTOR — this action
  // now EMITS the canonical MENTOR_SESSION_HELD event and lib/gamification/
  // award-points.ts LIFECYCLE_AWARD_RULES (party "mentor_and_mentee", once per
  // session) credits both parties through the same one award path. The session
  // had a writer and no event; a mentorship moment the OS never heard about.
  if (brokerageId) {
    try {
      const { emitKernelEvent } = await import("@/lib/kernel/emit")
      const { KernelEvent } = await import("@/lib/kernel/events")
      await emitKernelEvent({
        event:       KernelEvent.MENTOR_SESSION_HELD,
        brokerageId,
        entityType:  "mentor_session",
        entityId:    (row as any).id,
        actorUserId: user.id,
        metadata:    { mentor_agent_id: input.mentorAgentId, mentee_agent_id: input.menteeAgentId, relationship_id: pairing.id, session_type: input.sessionType ?? "check_in" },
      })
    } catch (err) {
      // The session row stands; a fan-out failure is logged, never swallowed (§3).
      console.error(`[logMentorSession] MENTOR_SESSION_HELD did not emit for ${(row as any).id}:`, err)
    }
  }

  // Low rating → surface a possible-mismatch flag to the broker.
  if ((input.menteeRating ?? 5) <= 2 && brokerageId) {
    try {
      const { resolveOrgRecipients } = await import("@/lib/kernel/org-recipients")
      // WAVE 159 (lane 159A4): the mentee's office broker and the seats whose scope holds the mentee — not every broker.
      const recipients = await resolveOrgRecipients(svc, brokerageId, { record: { agentId: input.menteeAgentId } })
      for (const uid of recipients) {
        const { error: bellErr } = await svc.from("notifications").insert({ user_id: uid, brokerage_id: brokerageId, type: "mentor_mismatch_review", title: "A mentee rated a session poorly", body: "Consider reviewing this mentor pairing.", entity_type: "agent", entity_id: input.menteeAgentId, priority: "medium", is_read: false })
        if (bellErr) console.error(`[logMentorSession] mismatch bell refused for ${uid}: ${bellErr.message}`)
      }
    } catch { /* best-effort */ }
  }
  return { ok: true, id: (row as any).id }
}

/** One logged coaching session, as the mentorship page shows it. */
export interface MentorSessionEntry {
  id: string
  loggedAt: string | null
  /** check_in / deal_review / skill_building / crisis_support. */
  sessionType: string | null
  durationMinutes: number | null
  topics: string[]
  menteeRating: number | null
  actionItem: string | null
  mentorNotes: string | null
  /** True when the viewing agent was the MENTOR on this session. */
  viewerWasMentor: boolean
  /** The other party's display name, resolved through agents.user_id -> users. */
  counterpartName: string | null
  /** Whether this session hangs off the active agent_mentor_relationships row. */
  onCurrentRelationship: boolean
  /** Who pressed "log session" — the accountability half of the record. */
  loggedByName: string | null
}

/**
 * THE COACHING HISTORY — the reader half of logMentorSession.
 *
 * mentor_sessions was written on every logged session and read by NOTHING: the
 * mentorship page had the form and no history, so a mentee's rating, the agreed
 * ACTION ITEM and the mentor's notes were recorded and then unreachable by
 * either party. `getMentorLift` (below) answers a different question entirely —
 * it is a brokerage-level cohort KPI computed from agents/relationships/
 * retention scores and never touches this table — so this is not a second
 * reader of an answered question, it is the missing first one.
 *
 * SCOPE. The rows are the viewer's OWN sessions, on either side of the pairing:
 * `.or(mentor_agent_id.eq.X, mentee_agent_id.eq.X)` plus the agent's brokerage,
 * so a session is visible to the two people who held it and to nobody else.
 * The caller's agent row is resolved from the SESSION (§4), never passed in.
 *
 * §3: `error` is destructured and reported. An RLS refusal rendered as "you
 * have had no sessions" would tell a mentee their coaching history is empty.
 *
 * IDENTITY (§3 trap): `mentor_agent_id`/`mentee_agent_id` are agents.id and
 * `logged_by` is users.id — DISJOINT id spaces. The two lookups are therefore
 * separate, crossing via agents.user_id, never by matching the two directly.
 */
export async function listMentorSessions(
  limit = 25,
): Promise<{ ok: true; entries: MentorSessionEntry[] } | { ok: false; error: string }> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Not authenticated" }

  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc
    .from("agents")
    .select("id, brokerage_id")
    .eq("user_id", user.id)
    .maybeSingle()
  if (meErr) return { ok: false, error: `Could not resolve your agent profile: ${meErr.message}` }
  if (!me?.id) return { ok: false, error: "No agent profile" }
  const myAgentId = me.id as string

  const { data: rows, error } = await svc
    .from("mentor_sessions")
    .select(
      "id, created_at, relationship_id, mentor_agent_id, mentee_agent_id, session_type, duration_minutes, topics, mentee_rating, action_item, mentor_notes, logged_by",
    )
    .eq("brokerage_id", me.brokerage_id)
    .or(`mentor_agent_id.eq.${myAgentId},mentee_agent_id.eq.${myAgentId}`)
    .order("created_at", { ascending: false })
    .limit(Math.max(1, Math.min(limit, 100)))
  if (error) return { ok: false, error: error.message }

  const list = (rows ?? []) as any[]
  if (list.length === 0) return { ok: true, entries: [] }

  // The relationship that is CURRENT, so a session logged under a retired
  // pairing is not shown as if it belonged to today's mentor.
  const { data: activeRel } = await svc
    .from("agent_mentor_relationships")
    .select("id")
    .eq("brokerage_id", me.brokerage_id)
    .eq("status", "active")
    .or(`mentor_agent_id.eq.${myAgentId},mentee_agent_id.eq.${myAgentId}`)
    .limit(10)
  const activeRelIds = new Set(((activeRel ?? []) as any[]).map((r) => r.id as string))

  // AGENTS class → users, via agents.user_id (agents.id and users.id are disjoint).
  const counterpartAgentIds = [
    ...new Set(
      list
        .map((r) => (r.mentor_agent_id === myAgentId ? r.mentee_agent_id : r.mentor_agent_id))
        .filter(Boolean) as string[],
    ),
  ]
  const nameByAgentId = new Map<string, string>()
  if (counterpartAgentIds.length > 0) {
    const { data: agentRows } = await svc
      .from("agents")
      .select("id, user_id")
      .in("id", counterpartAgentIds)
      .eq("brokerage_id", me.brokerage_id)
    const agentUserIds = ((agentRows ?? []) as any[]).map((a) => a.user_id).filter(Boolean) as string[]
    if (agentUserIds.length > 0) {
      const { data: agentUsers } = await svc
        .from("users")
        .select("id, first_name, last_name, email")
        .in("id", agentUserIds)
      const labelByUserId = new Map<string, string>()
      for (const u of (agentUsers ?? []) as any[]) {
        const label = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email
        if (label) labelByUserId.set(u.id as string, label as string)
      }
      for (const a of (agentRows ?? []) as any[]) {
        const label = a.user_id ? labelByUserId.get(a.user_id as string) : undefined
        if (label) nameByAgentId.set(a.id as string, label)
      }
    }
  }

  // USERS class — logged_by is a users.id written from auth.getUser().
  const loggerIds = [...new Set(list.map((r) => r.logged_by).filter(Boolean) as string[])]
  const nameByUserId = new Map<string, string>()
  if (loggerIds.length > 0) {
    const { data: loggers } = await svc
      .from("users")
      .select("id, first_name, last_name, email")
      .in("id", loggerIds)
    for (const u of (loggers ?? []) as any[]) {
      const label = [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email
      if (label) nameByUserId.set(u.id as string, label as string)
    }
  }

  return {
    ok: true,
    entries: list.map((r) => {
      const viewerWasMentor = r.mentor_agent_id === myAgentId
      const counterpartId = viewerWasMentor ? r.mentee_agent_id : r.mentor_agent_id
      return {
        id: r.id as string,
        loggedAt: (r.created_at as string) ?? null,
        sessionType: (r.session_type as string) ?? null,
        durationMinutes: r.duration_minutes == null ? null : Number(r.duration_minutes),
        topics: Array.isArray(r.topics) ? (r.topics as string[]) : [],
        menteeRating: r.mentee_rating == null ? null : Number(r.mentee_rating),
        actionItem: (r.action_item as string) ?? null,
        mentorNotes: (r.mentor_notes as string) ?? null,
        viewerWasMentor,
        counterpartName: counterpartId ? nameByAgentId.get(counterpartId as string) ?? null : null,
        onCurrentRelationship: !!r.relationship_id && activeRelIds.has(r.relationship_id as string),
        loggedByName: r.logged_by ? nameByUserId.get(r.logged_by as string) ?? null : null,
      }
    }),
  }
}

/**
 * Broker KPI — mentored vs unmentored production/retention lift. Compares newer agents (<2 yrs) with an
 * active mentor to those without. Honest: null lifts + no verdict until each cohort has enough agents.
 *
 * TENANT FROM THE SESSION (§4). This took `brokerageId` as a PARAMETER and ran three
 * SERVICE-client reads against it with no gate — any signed-in (or unauthenticated)
 * caller could read another brokerage's roster, mentor pairings and retention scores
 * by posting a uuid to this "use server" endpoint. The parameter is gone: the tenant
 * is the caller's own `users.brokerage_id`, and because this is a brokerage-wide KPI
 * over every agent's production, the caller must administer that tenant
 * (resolveTenantAdmin — the ONE roster, user_type OR grant). Anything that cannot be
 * verified refuses; no read runs before the gate answers.
 *
 * §3: all three reads destructure `error`. A refused cohort read rendered as "no
 * mentored agents" would show a broker a lift computed from half the data.
 */
export async function getMentorLift(): Promise<{ ok: true; lift: MentorLift } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return caller
  const admin = await resolveTenantAdmin(caller.supabase, caller.userId, {
    user_type: caller.userType,
    brokerage_id: caller.brokerageId,
  })
  if (!admin.ok) return { ok: false, error: `Could not verify your role: ${admin.error}` }
  if (!admin.isTenantAdmin) return { ok: false, error: "Only a brokerage admin can view the mentor lift KPI" }
  const brokerageId = caller.brokerageId

  const svc = createServiceClient()
  // WAVE 159 (lane 159A4): the KPI is computed over the agents in the caller's list scope — the owner's tenant, an office
  // broker's office, a team lead's team (lib/auth/agent-work-oversight.ts) — resolved before any read. The roster no longer
  // reads every agent's production.
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc, { userId: caller.userId, brokerageId, userType: caller.userType })
  if (!listed.ok) return { ok: false, error: listed.error }
  const [agentsRes, relsRes, scoresRes] = await Promise.all([
    svc.from("agents").select("id, years_experience, ytd_transactions").eq("brokerage_id", brokerageId).eq("is_active", true).limit(2000),
    svc.from("agent_mentor_relationships").select("mentee_agent_id").eq("brokerage_id", brokerageId).eq("status", "active").limit(2000),
    svc.from("agent_retention_scores").select("agent_id, composite_score").eq("brokerage_id", brokerageId).order("score_date", { ascending: false }).limit(5000),
  ])
  const refused = [agentsRes.error, relsRes.error, scoresRes.error].find(Boolean)
  if (refused) return { ok: false, error: `Mentor lift read refused: ${refused.message}` }
  const agents = ((agentsRes.data ?? []) as Array<{ id: string }>).filter((a) => agentWorkInListScope(listed.scope, { agentId: a.id }))
  const rels = relsRes.data
  const scores = scoresRes.data
  const mentored = new Set(((rels ?? []) as any[]).map((r) => r.mentee_agent_id))
  // Latest retention score per agent.
  const latestScore = new Map<string, number>()
  for (const s of (scores ?? []) as any[]) if (!latestScore.has(s.agent_id)) latestScore.set(s.agent_id, Number(s.composite_score) || 0)

  const newer = ((agents ?? []) as any[]).filter((a) => (a.years_experience ?? 0) < 2)
  const toStat = (a: any) => ({ transactions: Number(a.ytd_transactions) || 0, retention: latestScore.get(a.id) ?? 0 })
  return {
    ok: true,
    lift: computeMentorLift(newer.filter((a) => mentored.has(a.id)).map(toStat), newer.filter((a) => !mentored.has(a.id)).map(toStat)),
  }
}

// ─── Coaching moments (wave 159, round Y, lane Y4 — addendum §2B, gate G159-N10) ─────────────────────────────────────────
//
// The doors behind the Coaching page's "moments" card and the mentor's side of it. Tenant and person come from the SESSION
// (requireCaller), never from the request; the rules live in lib/kernel/agent-coaching.ts. Nothing here awards points or a
// badge: a display is not a completion.

/** The agent's own response to a coaching moment: viewed, accepted (enrols them and asks their mentor for a check-in) or ignored. */
export async function respondToCoachingMomentAction(
  momentId: string,
  event: "viewed" | "accepted" | "ignored",
): Promise<{ ok: true; state: string; enrolled: boolean; mentorAsked: boolean } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  if (event !== "viewed" && event !== "accepted" && event !== "ignored") return { ok: false, error: "Choose view, accept or not now." }
  const { recordMomentFeedback } = await import("@/lib/kernel/agent-coaching")
  type Out = { ok: true; state: string; enrolled: boolean; mentorAsked: boolean } | { ok: false; error: string }
  const respond = async (): Promise<Out> => {
    const r = await recordMomentFeedback(createServiceClient(), { brokerageId: caller.brokerageId, userId: caller.userId, momentId, event })
    if (!r.ok) return { ok: false, error: r.error }
    return { ok: true, state: r.plan.state, enrolled: !!r.plan.course?.enrolled, mentorAsked: event === "accepted" && !!r.plan.mentor }
  }
  // WAVE 159 (lane Y11, gate N27): a DECISION (accept / not now) is a receipted act — it enrols the agent and asks a mentor. A bare view
  // is a display, not a decision (addendum §2B), so it leaves no receipt.
  if (event === "viewed") return respond()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: caller.brokerageId, action: `coaching.moment.${event}`, actor: { type: "user", userId: caller.userId }, subject: { type: "coaching_moment", id: momentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, respond)
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

/** The AGENT shares ONE of their own clients with their assigned mentor for a limited time. The contact gate runs first. */
export async function shareClientWithMentorAction(
  momentId: string,
  contactId: string,
): Promise<{ ok: true; expiresAt: string } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
  const gate = await assertCanActOnContact(contactId, { intent: "read" })
  if (!gate.ok) return { ok: false, error: gate.error }
  const { grantMentorClientContext } = await import("@/lib/kernel/agent-coaching")
  // WAVE 159 (lane Y11, gate N27): sharing a client with a mentor is a time-limited access GRANT — it leaves a receipt naming the moment and the contact.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: caller.brokerageId, action: "coaching.mentor_client_context.grant", actor: { type: "user", userId: caller.userId }, subject: { type: "contact", id: contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { moment_id: momentId } },
    () => grantMentorClientContext(createServiceClient(), { brokerageId: caller.brokerageId, userId: caller.userId, momentId, contactId }))
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

/**
 * WAVE 159 round Z (lane ZD3, punch list P14) — the REVOKE door for a mentor share. A 14-day grant used to have no way to end
 * early: the agent who opened the look could not close it. Only the agent who owns the moment can end it (the rule lives in
 * revokeMentorClientContext); an already-ended share answers "already ended", not a fresh receipt of nothing.
 */
export async function revokeClientShareAction(
  momentId: string,
  contactId: string,
): Promise<{ ok: true; revokedAt: string | null; alreadyEnded: boolean } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  const { revokeMentorClientContext } = await import("@/lib/kernel/agent-coaching")
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const r = await ledgerSessionAction({ brokerageId: caller.brokerageId, action: "coaching.mentor_client_context.revoke", actor: { type: "user", userId: caller.userId }, subject: { type: "contact", id: contactId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { moment_id: momentId } },
    () => revokeMentorClientContext(createServiceClient(), { brokerageId: caller.brokerageId, userId: caller.userId, momentId, contactId }))
  return "ok" in r ? r : { ok: false, error: r.error ?? "Not run" }
}

/** The MENTOR reads the redacted card of a client the agent shared. No grant, no card. */
export async function readSharedClientCardAction(
  momentId: string,
  contactId: string,
): Promise<{ ok: true; card: { firstName: string | null; stage: string | null } } | { ok: false; error: string }> {
  const caller = await requireCaller()
  if (!caller.ok) return { ok: false, error: caller.error }
  const { readMentorClientContext } = await import("@/lib/kernel/agent-coaching")
  return readMentorClientContext(createServiceClient(), { brokerageId: caller.brokerageId, mentorUserId: caller.userId, momentId, contactId })
}
