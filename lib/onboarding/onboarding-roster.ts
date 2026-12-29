// lib/onboarding/onboarding-roster.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE onboarding roster. Two broker-facing surfaces read agent onboarding —
// the Onboarding Operations console (/dashboard/admin/onboarding) and the agent
// roster table (/dashboard/onboarding/admin/agents) — and they had drifted into
// two different answers to the same question.
//
// The console asked for `status === 'stalled'`. agent_onboarding.status has a
// CHECK constraint admitting exactly three values — in_progress, completed,
// paused — so 'stalled' can never be stored. Its "Stalled" metric card was
// permanently 0, and the Quick Actions panel's `stallCount > 0` branch (the
// "N Stalled Agents · Need intervention" button) could never render. The roster
// table had the honest definition all along: in_progress with no step completion
// in the last STALL_AFTER_DAYS days. That definition wins, and now there is only
// one copy of it.
//
// ID CLASSES, because this table mixes them:
//   agent_onboarding.agent_id        → agents(id)
//   agent_certifications.agent_id    → agents(id)
//   agent_step_completions.agent_id  → agents(id)
//   agent_onboarding.user_id         → users(id)   (nullable)
// The roster page looked its agent names up with `users.id IN (agents ids)`,
// which never matches — every row rendered "Unknown" with a blank email. Names
// are resolved through agents.user_id → users here instead.

import { pluralize } from "@/lib/utils"

/** An onboarding is stalled after this many days with no completed step. */
export const STALL_AFTER_DAYS = 7

/** How many curriculum LESSONS the onboarding has. agent_onboarding.current_day (and each step's day_number) is a lesson number,
 *  not a calendar day: the step writer (lib/kernel/agent-onboarding.ts computeProgress) sets it to the first of 1–7 that still has
 *  a required step open, caps it at 7 and gates nothing by time, so each agent works at their own pace. Every surface says
 *  "lesson N of 7" (wave 159 round QZ pass 12, lane AD: "7-day curriculum" sat beside 60 "days to finish", and "curriculum day 1
 *  … 4 days ago" contradicted itself). test:wave159-ud holds this equal to computeProgress's bound. */
export const ONBOARDING_CURRICULUM_DAYS = 7

/** THE certification exam's passing score. certifyAgent (app/actions/ai-agent-onboarding.ts) refuses below it and the certify door
 *  shows it; it lives here because a "use server" file cannot export a constant, and the roster says it to the broker. */
export const CERTIFICATION_EXAM_PASSING_SCORE = 90

export interface OnboardingRosterRow {
  /** agents.id — the PK every onboarding child table points at. */
  agentId: string
  /** users.id — null when the agent row has no linked user. Notifications need this. */
  userId: string | null
  agentName: string
  email: string
  /** agent_onboarding.status: in_progress | completed | paused. */
  status: string
  percentComplete: number
  currentDay: number
  certsEarned: number
  lastActivityAt: string | null
  /** agent_onboarding.start_date — when the onboarding began (null when not recorded). */
  startedAt: string | null
  /** agent_onboarding.certified_at — when it was finished (null until then). */
  finishedAt: string | null
  daysSinceLastActivity: number | null
  isStalled: boolean
  /** Calendar days from start_date to today (onboardingCalendarDays) — null when no start date is on record. */
  daysSinceStart: number | null
  /** Certified, by the certify door's own rule (isAgentCertified on the agents row). null = the agents row could not be read —
   *  never "not certified" by default. */
  certified: boolean | null
  /** READER for onboarding_ai_chats.question (readerless-write-census) — how
   *  many setup-assistant questions this agent has asked. A stalled agent
   *  who has been asking questions is stuck, not disengaged; recruiting_manager
   *  needs that distinction to pick the right nudge. */
  assistantQuestionsAsked: number
}

export interface OnboardingRoster {
  agents: OnboardingRosterRow[]
  totalAgents: number
  inProgressCount: number
  completedCount: number
  /** DERIVED — never read from status, which cannot hold 'stalled'. */
  stalledCount: number
  completedThisMonth: number
  /** The mean of the finished rows' onboardingCalendarDays(start, finish) — the SAME count each finished row prints. */
  avgDaysToComplete: number
  avgCompletion: number
  /** Agents certified by isAgentCertified — null when the agents rows could not be read. TOMBSTONE (wave 159 round QZ, lane UD):
   *  this counted agents holding at least one agent_certifications 'onboarding' row, which is neither finishing nor being
   *  certified — the certify door (app/dashboard/onboarding/admin/agents/[id]/certify-agent-card.tsx, via
   *  getCertificationReadiness) read "already certified and active" for the same agents this card called uncertified. The
   *  certificate count per agent survives as OnboardingRosterRow.certsEarned (the detailed table's "Certs" column). */
  certifiedAgents: number | null
  /** Set when the anchor read (agent_onboarding) was REFUSED — the zeros beside it are then "not read", never "no agents"
   *  (wave 159 round QZ, lane R5: supabase-js resolves a refusal, and this loader used to hand it back as an empty roster). */
  readFailed?: string | null
}

const EMPTY: OnboardingRoster = {
  agents: [],
  totalAgents: 0,
  inProgressCount: 0,
  completedCount: 0,
  stalledCount: 0,
  completedThisMonth: 0,
  avgDaysToComplete: 0,
  avgCompletion: 0,
  certifiedAgents: 0,
}

const DAY_MS = 24 * 60 * 60 * 1000

/**
 * PURE — the stall rule, exported so a guard can pin it without a database.
 * Only an in-progress onboarding can stall: a completed one is done and a paused
 * one was paused deliberately.
 *
 * IDLE IS MEASURED FROM THE LAST SIGN OF LIFE (wave 159 round QZ, lane TF): the newest completed step, or — before any step —
 * the day the onboarding started. An agent on day 1 with no step yet read "stalled, no step completed yet" and was counted
 * stalled; they had simply not started. With no step AND no start date on record there is nothing to measure from, so the
 * agent still reads stalled (a person looks) — never "fine" by default.
 */
export function isOnboardingStalled(
  status: string,
  lastActivityAt: string | null,
  now: Date,
  stallAfterDays: number = STALL_AFTER_DAYS,
  startedAt: string | null = null,
): boolean {
  if (status !== "in_progress") return false
  const anchor = lastActivityAt ?? startedAt
  if (!anchor) return true
  const t = new Date(anchor).getTime()
  if (Number.isNaN(t)) return true
  return t < now.getTime() - stallAfterDays * DAY_MS
}

/** The date a value names, as a UTC calendar date: a date-only value ("2026-12-21") is that date, a timestamp is its UTC date. */
const asUtcDate = (v: string | Date | null | undefined): Date | null => {
  if (!v) return null
  const d = typeof v === "string" ? new Date(v.length === 10 ? `${v}T12:00:00Z` : v) : v
  return Number.isNaN(d.getTime()) ? null : d
}

const shortDate = (iso: string | null | undefined): string | null => {
  const d = asUtcDate(iso)
  return d ? d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" }) : null
}

/**
 * PURE — whole calendar days from one date to another, counted on the SAME UTC calendar dates the roster prints (shortDate).
 * null when either is missing or unreadable.
 *
 * ONE COUNT FOR THE CARD AND THE ROWS (wave 159 round QZ, lane UD): "Average days to finish" was
 * Math.ceil((certified_at − start_date) / 1 day) — start_date is a date (read as midnight) and certified_at a timestamp, so
 * Sep 20 → Nov 19 at 15:00 was 60.6 days, rounded UP to 61, while every row beside it printed two dates 60 days apart.
 */
export function onboardingCalendarDays(from: string | Date | null | undefined, to: string | Date | null | undefined): number | null {
  const a = asUtcDate(from), b = asUtcDate(to)
  if (!a || !b) return null
  return Math.round((Date.UTC(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate()) - Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate())) / DAY_MS)
}

/**
 * PURE — is this agent CERTIFIED? THE rule the certify door already reads (app/actions/ai-agent-onboarding.ts
 * getCertificationReadiness → "already certified and active"): the agents row is active and its onboarding_status is
 * 'completed'. Two writers make it so — certifyAgent (a broker or admin, on the agent's record, once the agent's best stored
 * certification-exam score reaches CERTIFICATION_EXAM_PASSING_SCORE; it activates the seat) and the certification engine's
 * completeOnboarding (lib/onboarding/certification-engine.ts, once the agent has earned every required onboarding certificate).
 * Finishing the curriculum's steps (agent_onboarding.status 'completed') does NOT certify: that writer
 * (lib/kernel/agent-onboarding.ts) leaves the agents row alone and marks the certification "pending_admin_certify".
 */
export function isAgentCertified(agent: { is_active?: boolean | null; onboarding_status?: string | null } | null | undefined): boolean {
  return agent?.is_active === true && agent?.onboarding_status === "completed"
}

/** PURE — finished the curriculum and not yet certified: the agents the certify door is waiting on. Unknown (null) is not counted. */
export function isAwaitingCertification(row: Pick<OnboardingRosterRow, "status" | "certified">): boolean {
  return row.status === "completed" && row.certified === false
}

const ago = (days: number | null | undefined): string | null =>
  days === null || days === undefined || days < 0 ? null : days === 0 ? "today" : `${pluralize(days, "day")} ago`

/** PURE — one roster row in words (wave 159 round QZ, lanes TF, UD and AD): progress, the lesson the agent is on, the dates that
 *  say where they stand, and — once finished — whether they are certified, which is the step after finishing. A new agent reads
 *  "started <date> (N days ago)", not "stalled"; "lesson N" is the curriculum lesson, never a calendar day. */
export function onboardingRowDetail(
  row: Pick<OnboardingRosterRow, "status" | "percentComplete" | "currentDay" | "isStalled" | "daysSinceLastActivity" | "lastActivityAt" | "startedAt" | "finishedAt">
    & Partial<Pick<OnboardingRosterRow, "certified" | "daysSinceStart">>,
): string {
  const started = shortDate(row.startedAt)
  if (row.status === "completed") {
    const finished = shortDate(row.finishedAt)
    const took = onboardingCalendarDays(row.startedAt, row.finishedAt)
    return [
      `${row.percentComplete}% complete`,
      started ? `started ${started}` : null,
      finished ? `finished ${finished}` : "finished",
      took !== null && took >= 0 ? pluralize(took, "day") : null,
      row.certified === true ? "certified" : row.certified === false ? "not certified yet" : null,
    ].filter(Boolean).join(" · ")
  }
  const day = row.currentDay >= 1 && row.currentDay <= ONBOARDING_CURRICULUM_DAYS
    ? `lesson ${row.currentDay} of ${ONBOARDING_CURRICULUM_DAYS}`
    : `lesson ${row.currentDay}`
  const head = `${row.percentComplete}% complete · ${day}`
  const tail = row.certified === true ? " · certified" : ""
  if (row.status === "paused") return `${head} · paused${started ? ` · started ${started}` : ""}${tail}`
  if (row.isStalled) {
    return (row.daysSinceLastActivity !== null
      ? `${head} · stalled, no step in ${pluralize(row.daysSinceLastActivity, "day")}`
      : `${head} · stalled, no step since starting${started ? ` ${started}` : ""}`) + tail
  }
  if (!row.lastActivityAt) {
    const when = ago(row.daysSinceStart)
    return `${head} · ${started ? `started ${started}${when ? ` (${when})` : ""}` : "just started"}${tail}`
  }
  return `${head} · last step ${shortDate(row.lastActivityAt) ?? "recently"}${tail}`
}

/** PURE — the roster's one-line summary. The parts are disjoint and add up to the whole: finished + in progress (+ paused, when
 *  any) = agents. It read "7 agents onboarding · 7 complete", which counted finished agents as still onboarding. */
export function onboardingRosterSummary(r: Pick<OnboardingRoster, "totalAgents" | "completedCount" | "inProgressCount" | "stalledCount">): string {
  const paused = Math.max(0, r.totalAgents - r.completedCount - r.inProgressCount)
  const parts = [
    pluralize(r.totalAgents, "agent"),
    `${r.completedCount} finished`,
    `${r.inProgressCount} in progress${r.stalledCount > 0 ? ` (${r.stalledCount} stalled)` : ""}`,
  ]
  if (paused > 0) parts.push(`${paused} paused`)
  return parts.join(" · ")
}

/** Accepts either the RLS-scoped server client or the service client. */
type AnyClient = { from: (table: string) => any }

export async function loadOnboardingRoster(
  db: AnyClient,
  brokerageId: string,
  now: Date = new Date(),
): Promise<OnboardingRoster> {
  const { data: onboardings, error: onboardingsError } = await db
    .from("agent_onboarding")
    .select("id, agent_id, user_id, status, completion_percentage, current_day, start_date, certified_at, updated_at")
    .eq("brokerage_id", brokerageId)

  if (onboardingsError) return { ...EMPTY, readFailed: onboardingsError.message ?? "agent onboarding could not be read" }
  if (!onboardings || onboardings.length === 0) return EMPTY

  const agentIds: string[] = onboardings.map((o: any) => o.agent_id).filter(Boolean)

  // agents.id → users row. The name/email live on users; agent_onboarding.agent_id
  // is an agents.id, so the hop through agents.user_id is mandatory. The same row carries what certification is
  // (is_active + onboarding_status — isAgentCertified). A refused read leaves every agent's certification UNKNOWN (null),
  // never "not certified" (CLAUDE.md §4 fail closed).
  const { data: agentRows, error: agentRowsError } = await db
    .from("agents")
    .select("id, user_id, is_active, onboarding_status")
    .in("id", agentIds)
  if (agentRowsError) console.error("[onboarding-roster] agents read failed — certification shown as unknown:", agentRowsError.message)

  const userIdByAgentId = new Map<string, string>()
  const certifiedByAgentId = new Map<string, boolean>()
  for (const a of agentRows ?? []) {
    if (a.user_id) userIdByAgentId.set(a.id, a.user_id)
    certifiedByAgentId.set(a.id, isAgentCertified(a))
  }
  // agent_onboarding.user_id is a direct users FK — use it when the agents row has none.
  for (const o of onboardings as any[]) {
    if (o.user_id && !userIdByAgentId.has(o.agent_id)) userIdByAgentId.set(o.agent_id, o.user_id)
  }

  const userIds = [...new Set(userIdByAgentId.values())]
  const { data: users } = userIds.length
    ? await db.from("users").select("id, first_name, last_name, email").in("id", userIds)
    : { data: [] as any[] }
  const userMap = new Map<string, { first_name?: string | null; last_name?: string | null; email?: string | null }>(
    (users ?? []).map((u: any) => [u.id as string, u]),
  )

  const { data: certs } = await db
    .from("agent_certifications")
    .select("agent_id")
    .in("agent_id", agentIds)
    .eq("cert_type", "onboarding")

  const certCounts = new Map<string, number>()
  for (const c of certs ?? []) certCounts.set(c.agent_id, (certCounts.get(c.agent_id) ?? 0) + 1)

  const { data: completions } = await db
    .from("agent_step_completions")
    .select("agent_id, completed_at")
    .in("agent_id", agentIds)
    .eq("completed", true)
    .order("completed_at", { ascending: false })

  const latestActivity = new Map<string, string>()
  for (const c of completions ?? []) {
    if (!latestActivity.has(c.agent_id) && c.completed_at) latestActivity.set(c.agent_id, c.completed_at)
  }

  // READER for onboarding_ai_chats.question (readerless-write-census) —
  // question counts per agent, tenant-scoped by brokerage_id (§4), explicit
  // column select.
  const { data: chatRows } = await db
    .from("onboarding_ai_chats")
    .select("agent_id")
    .eq("brokerage_id", brokerageId)
    .in("agent_id", agentIds)

  const questionCounts = new Map<string, number>()
  for (const row of (chatRows ?? []) as Array<{ agent_id: string }>) {
    questionCounts.set(row.agent_id, (questionCounts.get(row.agent_id) ?? 0) + 1)
  }

  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1)

  const agents: OnboardingRosterRow[] = (onboardings as any[]).map((o) => {
    const userId = userIdByAgentId.get(o.agent_id) ?? null
    const user = userId ? userMap.get(userId) : null
    const lastActivityAt = latestActivity.get(o.agent_id) ?? null

    return {
      agentId: o.agent_id,
      userId,
      agentName:
        [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() || "Unknown",
      email: user?.email ?? "",
      status: o.status,
      percentComplete: o.completion_percentage ?? 0,
      currentDay: o.current_day ?? 1,
      certsEarned: certCounts.get(o.agent_id) ?? 0,
      lastActivityAt,
      startedAt: o.start_date ?? null,
      finishedAt: o.certified_at ?? null,
      daysSinceLastActivity: lastActivityAt
        ? Math.floor((now.getTime() - new Date(lastActivityAt).getTime()) / DAY_MS)
        : null,
      isStalled: isOnboardingStalled(o.status, lastActivityAt, now, STALL_AFTER_DAYS, o.start_date ?? null),
      daysSinceStart: onboardingCalendarDays(o.start_date ?? null, now),
      certified: agentRowsError ? null : certifiedByAgentId.get(o.agent_id) ?? false,
      assistantQuestionsAsked: questionCounts.get(o.agent_id) ?? 0,
    }
  })

  // The days each finished agent took — the count its row prints (onboardingRowDetail), so the average cannot disagree with it.
  const daysToFinish = (onboardings as any[])
    .filter((o) => o.status === "completed")
    .map((o) => onboardingCalendarDays(o.start_date ?? null, o.certified_at ?? null))
    .filter((d): d is number => d !== null && d >= 0)

  return {
    agents: agents.sort((a, b) => {
      if (a.isStalled !== b.isStalled) return a.isStalled ? -1 : 1
      return b.percentComplete - a.percentComplete
    }),
    totalAgents: agents.length,
    inProgressCount: agents.filter((a) => a.status === "in_progress").length,
    completedCount: agents.filter((a) => a.status === "completed").length,
    stalledCount: agents.filter((a) => a.isStalled).length,
    completedThisMonth: (onboardings as any[]).filter(
      (o) => o.status === "completed" && o.certified_at && new Date(o.certified_at) >= startOfMonth,
    ).length,
    avgDaysToComplete: daysToFinish.length
      ? Math.round(daysToFinish.reduce((sum, d) => sum + d, 0) / daysToFinish.length)
      : 0,
    avgCompletion: agents.length
      ? Math.round(agents.reduce((s, a) => s + a.percentComplete, 0) / agents.length)
      : 0,
    certifiedAgents: agentRowsError ? null : agents.filter((a) => a.certified === true).length,
  }
}
