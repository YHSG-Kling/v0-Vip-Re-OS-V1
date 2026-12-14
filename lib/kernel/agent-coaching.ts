// lib/kernel/agent-coaching.ts
//
// THE AGENT COACHING LOOP — the brokerage develops its PEOPLE, not just its deals.
// Every week the OS already-computed outcome data is turned into a per-agent coaching
// brief: "here's what's working, here's where you're leaking deals, here's the ONE thing
// to focus on this week." The brokerage's own production/health/activity data, read back
// as a development conversation.
//
// OWNER: recruiting_manager. The registry already assigns agent development/talent to the
// Recruiting Manager — recruiter_agent_mgmt loops crushing/stalling agents, and the
// recruiting_manager:agent_stalling bus handler already routes an 'agent_coaching'
// notification to the broker/admins. The Deal Coordinator owns deal EXECUTION; the
// Recruiting Manager owns agent DEVELOPMENT. The weekly coaching brief is the scheduled,
// richer version of that same charter, delivered to the same audience (the broker /
// team-lead who develops the agent) through the same gated rail.
//
// DELIVERY: a GATED, MANAGER-FACING brief via proposeClientMessage (audience 'agent' —
// the internal/manager audience, the same one commission-forecaster + recruiting-outreach
// use), agentKind 'recruiting_manager', addressed to the agent's broker/team-lead. It is
// the broker's to read and act on — the OS NEVER autonomously coaches the agent.
//
// REUSE, NOT RECOMPUTE:
//   · generateAgentScorecards (lib/intelligence/agent-scorecard) — production (YTD GCI +
//     closings), deal health (active deals + avg health_score), education completion. The
//     per-agent stats already aggregated over REAL transactions / learning_assignments.
//   · the no-show + stale-lead aggregates from the EXISTING conventions: calendar_events
//     status='no_show' (appointment-noshow-autopilot) keyed by agent_user_id, and a contact
//     gone stale = last_contacted_at older than DEFAULT_STALE_DAYS (stale-contact-detector)
//     scoped to the agent.
//   · tours / offers — tour→offer conversion (a real buyer-side production signal).
//   · proposeClientMessage (the gate) + isoWeekTag (the per-week idempotency key).
//
// NO FABRICATION: every line is earned from a REAL row. A metric with too small a sample
// is reported as honest "not enough data yet" — NEVER invented criticism. A brand-new
// agent with no data gets an honest, minimal welcome brief, not a fabricated scorecard.
//
// The composition (composeCoachingBrief) is PURE + deterministic; the runner is a thin
// orchestration that pulls the real stats and proposes the gated brief. NOT server-only
// (simulator-driven, like the rest of the kernel loaders).

import { createServiceClient } from "@/lib/supabase/service"
import { generateAgentScorecards, type AgentScorecard } from "@/lib/intelligence/agent-scorecard"
import { isoWeekTag } from "@/lib/kernel/commission-forecaster"
import { DEFAULT_STALE_DAYS } from "@/lib/ai-isa/stale-contact-detector"
import { usd } from "@/lib/format/money"
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import { derivedSigningKeys } from "@/lib/security/secret-crypto"
// The ONE competency gap line (skill-freshness.ts — already in this module's graph through skill-freshness-radar; a pure module).
import { COMPETENCY_GAP_SCORE } from "@/lib/education/skill-freshness"

type Svc = ReturnType<typeof createServiceClient>

// ── Documented deterministic thresholds ───────────────────────────────────────
//
// Every threshold is a conservative, documented floor. The MIN_* sample gates are the
// honesty guards: below them we say "not enough data yet" rather than praise or criticize
// on noise. Boundaries are intentionally cautious — we'd rather stay silent than mislabel.

/** A conversion/no-show metric needs at least this many events before it earns a verdict. */
export const MIN_SAMPLE = 3
// TOMBSTONE (orphan doctrine §1.3) — these names are no longer exported: LEAK_PENALTY, STRONG_EDUCATION_PCT, STRONG_HEALTH, STRONG_TOUR_OFFER, WEAK_EDUCATION_PCT, WEAK_HEALTH, WEAK_TOUR_OFFER.
// Nothing in the product imported them, and no simulator did either; the
// values are live and unchanged, reached through this module's own exported
// functions, which is where callers already get their effect. Same ruling and same
// reasoning as lib/vendors/appraiser-independence.ts (isAppraiserTrade,
// labelNamesAppraisal): an export with no importer is a public surface nobody
// asked for, and the wire to build is not a second copy of the module's door.
/** Tour→offer conversion at/above this is a STRENGTH (buyer-side: tours turning into offers). */
const STRONG_TOUR_OFFER = 0.5
/** Tour→offer conversion at/below this is a LEAK (tours not converting to written offers). */
const WEAK_TOUR_OFFER = 0.2
/** No-show RATE at/above this (of scheduled appointments) is a LEAK. */
export const HIGH_NOSHOW_RATE = 0.25
/** Avg deal health at/above this is a STRENGTH; at/below LOW is a LEAK. */
const STRONG_HEALTH = 80
const WEAK_HEALTH = 50
/** This many+ stale (cold past DEFAULT_STALE_DAYS) contacts on the agent's book is a LEAK. */
export const STALE_LEAK_COUNT = 5
/** This many+ HIGH / CRITICAL fatigue contacts on the agent's book is a LEAK (wave 88). */
export const FATIGUED_LEAK_COUNT = 3
/** Education completion at/below this (with assignments on file) is a LEAK. */
const WEAK_EDUCATION_PCT = 50
/** Education completion at/above this is a STRENGTH. */
const STRONG_EDUCATION_PCT = 90

// ── The pure brief model ──────────────────────────────────────────────────────

/** The REAL, agent-scoped stats the brief is composed from. Every field is a measured
 *  value or null (null = the metric has no sample — honestly absent, never zero-faked). */
export interface AgentCoachingStats {
  agentId: string
  name: string
  /** Production. */
  ytdGci: number
  closings: number
  /** Deal health (null when no active deals carry a health score). */
  activeDeals: number
  avgHealthScore: number | null
  /** Buyer-side conversion: tours taken and offers written in the window. */
  tours: number
  offers: number
  /** Appointments scheduled vs no-showed in the window (agent's calendar). */
  appointments: number
  noShows: number
  /** Relationship hygiene: contacts on the book that have gone cold (stale). */
  staleContacts: number
  /** Contacts on the book scored HIGH / CRITICAL fatigue (buyer_fatigue_scores.agent_id — wave 88,
   *  lane 88A: unanswered follow-up, missed appointments, quiet unsigned sellers, search fatigue).
   *  Optional: a stats row built before wave 88 has none, and none is not zero-faked. */
  fatiguedContacts?: number
  /** WAVE 89 (lane 89C) — the agent's own fatigue signals as the retention radar scored them today
   *  (agent_retention_scores: tier + driving_signals + support_suggested, m674). BROKER-FACING ONLY:
   *  rendered into the gated manager brief (renderCoachingMessage), never into the agent's dashboard
   *  report (briefToWeeklyReport) — the owner's rule is support, not "you're at risk". Absent when
   *  the radar has no row for the agent or the read was refused. */
  retentionSupport?: { tier: string; signals: string[]; support: string[] }
  /** Education. */
  lessonsAssigned: number
  lessonsCompleted: number
  educationCompletionPct: number | null
  /** WAVE 103 (lane 103A) — the ONE competency model's gaps for this agent (lib/education/
   *  skill-freshness.ts:scoreCompetency, skills scoring ≤ COMPETENCY_GAP_SCORE, lowest first),
   *  each with the evidence sentence behind the score. The brief CITES the gap and points the
   *  focus at it. Optional: absent when the read was refused or the stats row predates wave 103 —
   *  absent is not "no gaps". */
  competencyGaps?: Array<{ skill: string; label: string; score: number; evidence: string }>
  /** WAVE 159 round Z (lane ZD3): the agent's office (agents.location_id) — the peer cohort is the office first
   *  (peerContextFor). Absent/null = no office on file; the brokerage is the cohort then. */
  officeId?: string | null
}

export interface CoachingBrief {
  strengths: string[]
  leaks: string[]
  /** The ONE thing to work on this week — derived from the most expensive leak, or an
   *  encouragement when there are no leaks, or an honest "still gathering data" line. */
  focusThisWeek: string
  /** True when NO metric cleared its sample gate — the agent is too new to coach yet. */
  notEnoughData: boolean
  /** WAVE 159 round Z (lane ZD3, P14): the leaks RANKED for THIS agent (see composeCoachingBrief), each with its evidence. */
  ranked?: RankedLeak[]
  /** Why the focus is this leak and not the runner-up — one sentence; null with fewer than two leaks. */
  whyThisFocus?: string | null
  /** Last cycle's focus, re-measured against today's stats. null when there was no prior focus on record. */
  priorOutcome?: PriorFocusOutcome | null
  /** "switched" when last cycle's focus is again the top leak and did not move — the advice changes approach. */
  approach?: "standard" | "switched"
  /** The focus leak and its value — recorded with the brief so next cycle can measure whether it moved. */
  focusKey?: CoachingLeakKey | null
  focusValue?: number | null
  /** WAVE 159 round Z phase 2 (lane ZD3): HOW the focus is worked this cycle (recorded with the brief, so the next cycle knows
   *  which approach stalled or moved), and — when the focus stalled — the next approach and the record it was picked from. */
  focusPlay?: CoachingPlay
  nextPlan?: NextCoachingPlan | null
  /** Every leak metric that has a sample today, recorded with the brief so a later cycle can measure ANY approach, not only one
   *  that stayed the top leak (without it only stalls would ever be measurable, and the record would learn only failures). */
  snapshot?: Partial<Record<CoachingLeakKey, number>>
}

/**
 * WAVE 159 round Z phase 2 (lane ZD3): the ways a focus can be worked. `standard` is the focus line itself; `self_alt` a different
 * routine the agent runs alone; `mentor` the same work with their ASSIGNED mentor; `course` an Academy course with a quiz. One
 * vocabulary, recorded on the brief's rationale (`via:<play>`), never rendered to a person.
 */
export const COACHING_PLAYS = ["standard", "self_alt", "mentor", "course"] as const
export type CoachingPlay = (typeof COACHING_PLAYS)[number]
/** Who carried an approach — what the agent's record is scored on (a routine alone, a mentor, a course). */
export type CoachingPlayKind = "self" | "mentor" | "course"

/** One measured approach from THIS agent's own record: what carried it, on which leak, and what the numbers did. */
export interface CoachingTrial {
  kinds: CoachingPlayKind[]
  leak: CoachingLeakKey | null
  verdict: "improved" | "unchanged" | "worse"
  /** Person-facing: the agent's own numbers and where they came from. */
  line: string
}

/** The next approach for a focus that stalled, and the record it was picked from. */
export interface NextCoachingPlan {
  play: CoachingPlay
  /** learned: an approach that moved THIS agent's numbers before · untried: the record shows what did not work, this is new ·
   *  standard: no record to learn from (said so) · ask: everything on the record stalled or nothing else is available. */
  basis: "learned" | "untried" | "standard" | "ask"
  label: string
  text: string
  evidence: string[]
}

/** The leaks the brief can raise — one key per measured signal (person-facing labels live in LEAK_LABEL). */
export const COACHING_LEAK_KEYS = ["no_shows", "tour_offer", "cold_book", "fatigued_book", "deal_health", "education", "competency_gap"] as const
export type CoachingLeakKey = (typeof COACHING_LEAK_KEYS)[number]

export interface RankedLeak {
  key: CoachingLeakKey
  label: string
  /** The measured value (a rate 0..1, a count, or a 0-100 score) and the line it crossed. */
  value: number
  line: number
  /** How far past its own line, adjusted for sample size, peers and the last cycle (1.0 = exactly at the line). */
  severity: number
  /** The facts behind it, one per line, each naming where it came from. */
  evidence: string[]
  text: string
  focus: string
}

export interface PriorFocusOutcome {
  key: CoachingLeakKey
  label: string
  week: string
  before: number
  after: number | null
  verdict: "improved" | "unchanged" | "worse" | "not_measurable"
}

/**
 * What the brief knows BEYOND the agent's own week (all optional; absent = not known, never assumed):
 *   · peers — the median of each leak metric across the agent's cohort (their own office first, else the brokerage), only
 *     when PEER_MIN_COHORT other agents carry a sample of it; built by peerContextFor;
 *   · priorFocus — last cycle's focus as it was RECORDED with that brief (its leak and its value then).
 */
export interface CoachingContext {
  peers?: Partial<Record<CoachingLeakKey, { median: number; cohort: number; scope: "office" | "brokerage" }>>
  priorFocus?: { key: CoachingLeakKey; value: number; week: string; play?: CoachingPlay } | null
  /** WAVE 159 round Z phase 2 (lane ZD3): read only when last cycle's focus did not move — THIS agent's measured record (earlier
   *  briefs and coaching moments), whether that record could be read at all, and the help that actually exists for them now. */
  learning?: { trials: CoachingTrial[]; historyRead: boolean; mentorName: string | null; courseTitle: string | null } | null
}

const pct = (n: number) => `${Math.round(n * 100)}%`
// TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usd

/** Other agents (with a sample) a peer median needs before it is quoted — fewer is an anecdote, not a norm. */
const PEER_MIN_COHORT = 3
/** A leak no worse than the cohort median is a TEAM pattern: it still shows, but ranks below the agent's own leaks. */
const PEER_SHARED_FACTOR = 0.75
/** Last cycle's focus that moved the right way gives way to the next leak; one that did not keeps the top and changes approach. */
const PRIOR_IMPROVED_FACTOR = 0.8
const PRIOR_STUCK_FACTOR = 1.2

const LEAK_LABEL: Record<CoachingLeakKey, string> = {
  no_shows: "No-shows", tour_offer: "Tour to offer", cold_book: "Cold book", fatigued_book: "Fatigued book",
  deal_health: "Deal health", education: "Assigned training", competency_gap: "Competency gap",
}
/** Which way is worse, and how much movement counts as movement (a rate moves in points, a count in contacts). */
const LEAK_METRIC: Record<CoachingLeakKey, { worse: "higher" | "lower"; tolerance: number }> = {
  no_shows: { worse: "higher", tolerance: 0.05 }, tour_offer: { worse: "lower", tolerance: 0.05 }, cold_book: { worse: "higher", tolerance: 1 },
  fatigued_book: { worse: "higher", tolerance: 1 }, deal_health: { worse: "lower", tolerance: 5 }, education: { worse: "lower", tolerance: 5 },
  competency_gap: { worse: "lower", tolerance: 5 },
}
// TOMBSTONE (§1.1, wave 159 round Z phase 2, lane ZD3): ALTERNATE_APPROACH — one fixed second approach per leak, whatever this
// agent's record said — lived here. Its sentences survive as the `self_alt` / `mentor` plays of SWITCH_PLAYS below (in the same
// default order), and the choice between them is learnedNextPlan's, from THIS agent's measured record. The mentor sentences now
// name the ASSIGNED mentor and are offered only when one exists (the fixed table told agents with no mentor to see "your mentor").
/** The approaches a stalled focus can switch to, per leak, in the default order used when the agent's record decides nothing. */
const SWITCH_PLAYS: Record<CoachingLeakKey, { order: Array<Exclude<CoachingPlay, "standard">>; self_alt: string; mentor?: (name: string) => string; course?: (title: string) => string; courseTerms?: string[] }> = {
  no_shows: { order: ["self_alt", "mentor", "course"],
    self_alt: "switch from reminders to a two-way confirmation: ask each client to reply to confirm, and rebook anyone who does not.",
    mentor: (n) => `walk your last three no-shows with ${n}, your mentor: what was confirmed, when, and how.`,
    course: (t) => `take "${t}" in the Academy and pass its quiz before your next booking.`, courseTerms: ["no-show", "no show", "confirmation", "appointment"] },
  tour_offer: { order: ["mentor", "self_alt", "course"],
    self_alt: "stop adding tours for a week and write down, for your last three, the next step you asked each buyer for.",
    mentor: (n) => `stop adding tours for a week and review your last three with ${n}, your mentor: the next step you asked each buyer for.`,
    course: (t) => `take "${t}" in the Academy and pass its quiz before your next tour.`, courseTerms: ["conversion", "offer", "tour", "buyer"] },
  cold_book: { order: ["self_alt", "mentor", "course"],
    self_alt: "do not work the whole list. Pick the five warmest cold contacts and give each one a personal, useful touch.",
    mentor: (n) => `pick your five warmest cold contacts and plan each touch with ${n}, your mentor, before you make it.`,
    course: (t) => `take "${t}" in the Academy and pass its quiz, then use it on your five warmest cold contacts.`, courseTerms: ["follow up", "follow-up", "re-engage", "nurture", "cold"] },
  fatigued_book: { order: ["self_alt", "mentor", "course"],
    self_alt: "pause every automated cadence on these contacts for two weeks and replace it with one personal call each.",
    mentor: (n) => `go through your fatigued contacts with ${n}, your mentor, and agree one personal next touch for each.`,
    course: (t) => `take "${t}" in the Academy and pass its quiz before your next touch.`, courseTerms: ["fatigue", "cadence", "re-engage"] },
  deal_health: { order: ["self_alt", "mentor", "course"],
    self_alt: "walk your at-risk deals line by line with your transaction coordinator instead of alone.",
    mentor: (n) => `walk your at-risk deals line by line with ${n}, your mentor, instead of alone.`,
    course: (t) => `take "${t}" in the Academy and pass its quiz, then sweep your deals with it.`, courseTerms: ["deadline", "contingency", "closing"] },
  education: { order: ["self_alt", "mentor"],
    self_alt: "put one fixed hour on your calendar for the next module instead of fitting it between appointments.",
    mentor: (n) => `agree a ten-minute weekly check on your training with ${n}, your mentor.` },
  competency_gap: { order: ["mentor", "self_alt"],
    self_alt: "practise this skill on your next three real conversations and write down after each one what you would change.",
    mentor: (n) => `practise this skill live with ${n}, your mentor (a role-play), instead of another module.` },
}
/** Who carries a play on a leak: the focus line itself is a course for training and competency leaks, a routine otherwise. */
function playKind(leak: CoachingLeakKey, play: CoachingPlay): CoachingPlayKind {
  if (play === "mentor") return "mentor"
  if (play === "course") return "course"
  if (play === "standard" && (leak === "education" || leak === "competency_gap")) return "course"
  return "self"
}
const PLAY_KIND_WORDS: Record<CoachingPlayKind, string> = { self: "Working on it on your own", mentor: "Time with your mentor", course: "An Academy course" }
const PLAY_KIND_MID: Record<CoachingPlayKind, string> = { self: "working on it on your own", mentor: "time with your mentor", course: "an Academy course" }
// TOMBSTONE (orphan doctrine §1.3): an exported leakCourseTerms accessor stood here and nothing called it. The course words
// are read where the Academy is searched, learningFor (this file, `const terms = SWITCH_PLAYS[leak].courseTerms`).

/**
 * PURE. The next approach for a focus that did not move, picked from THIS agent's measured record (wave 159 round Z phase 2, lane
 * ZD3). Each approach that is AVAILABLE to them now (a mentor play only with an assigned mentor, a course play only with a course
 * that teaches it and that they have not passed) and is not the one that just stalled is scored on their record: every measured
 * approach carried the same way (alone, with a mentor, by a course) counts +1 when the numbers moved and -1 when they did not,
 * twice that on the same leak. The best-scoring approach that has moved their numbers wins ("learned"); with a record but nothing
 * that worked, an approach they have not tried wins ("untried"); with no record, the default order decides and SAYS so
 * ("standard"); a record that could not be read is never "no record". Never an invented resource.
 */
function learnedNextPlan(leak: CoachingLeakKey, stalled: CoachingPlay, learning: CoachingContext["learning"]): NextCoachingPlan {
  const spec = SWITCH_PLAYS[leak]
  const mentorName = learning?.mentorName ?? null, courseTitle = learning?.courseTitle ?? null
  const textOf = (p: CoachingPlay): string | null =>
    p === "self_alt" ? spec.self_alt : p === "mentor" ? (mentorName && spec.mentor ? spec.mentor(mentorName) : null) : p === "course" ? (courseTitle && spec.course ? spec.course(courseTitle) : null) : null
  const candidates = spec.order.filter((p) => p !== stalled && textOf(p) !== null)
  const trials = learning?.historyRead ? learning.trials : []
  if (candidates.length === 0) {
    return { play: stalled, basis: "ask", label: "Nothing else is available to you for this yet (no assigned mentor and no course that teaches it), so ask your broker what would help.", text: "ask your broker for a mentor or a course for this, and keep the current routine until then.", evidence: trials.slice(0, 3).map((t) => t.line) }
  }
  if (trials.length === 0) {
    const label = learning?.historyRead === false
      ? "Standard next step: your coaching record could not be read this time, so this is the usual second approach, not one picked for you."
      : "Standard next step: there is no record yet of what has moved your own numbers, so this is the usual second approach, not one picked for you."
    return { play: candidates[0], basis: "standard", label, text: textOf(candidates[0]) as string, evidence: [] }
  }
  const scored = candidates.map((p, i) => {
    const kind = playKind(leak, p)
    let score = 0, wins = 0, tried = 0
    for (const t of trials) {
      if (!t.kinds.includes(kind)) continue
      const w = t.leak === leak ? 2 : 1
      tried++
      if (t.verdict === "improved") { score += w; wins++ } else score -= w
    }
    return { p, i, kind, score, wins, tried }
  })
  scored.sort((a, b) => b.score - a.score || a.i - b.i)
  const best = scored[0]
  const linesOf = (kind: CoachingPlayKind, verdicts: CoachingTrial["verdict"][]) => trials.filter((t) => t.kinds.includes(kind) && verdicts.includes(t.verdict)).map((t) => t.line)
  const others = scored.slice(1).flatMap((s) => linesOf(s.kind, ["unchanged", "worse"]))
  if (best.wins > 0 && best.score > 0) {
    return { play: best.p, basis: "learned", label: `Picked from your own record: ${PLAY_KIND_MID[best.kind]} has moved your numbers before.`, text: textOf(best.p) as string,
      evidence: [...linesOf(best.kind, ["improved"]).slice(0, 2), ...linesOf(best.kind, ["unchanged", "worse"]).slice(0, 1), ...others.slice(0, 2)] }
  }
  if (best.tried === 0) {
    return { play: best.p, basis: "untried", label: `Picked from your own record: what you have tried has not moved your numbers, and ${PLAY_KIND_MID[best.kind]} is something you have not tried yet.`, text: textOf(best.p) as string,
      evidence: trials.filter((t) => t.verdict !== "improved").slice(0, 3).map((t) => t.line) }
  }
  return { play: best.p, basis: "ask", label: "Every approach on your record has stalled, so this is the least-stalled one, and it is worth asking your broker what else would help.", text: textOf(best.p) as string,
    evidence: trials.slice(0, 3).map((t) => t.line) }
}

/** PURE. The value of a leak metric in a stats row, or null when it has no sample (the same gates the brief uses). */
function leakMetricValue(stats: AgentCoachingStats, key: CoachingLeakKey): number | null {
  switch (key) {
    case "no_shows": return stats.appointments >= MIN_SAMPLE ? stats.noShows / stats.appointments : null
    case "tour_offer": return stats.tours >= MIN_SAMPLE ? stats.offers / stats.tours : null
    case "cold_book": return stats.staleContacts
    case "fatigued_book": return stats.fatiguedContacts ?? null
    case "deal_health": return stats.activeDeals > 0 && stats.avgHealthScore != null ? stats.avgHealthScore : null
    case "education": return stats.lessonsAssigned > 0 && stats.educationCompletionPct != null ? stats.educationCompletionPct : null
    case "competency_gap": return stats.competencyGaps && stats.competencyGaps.length > 0 ? stats.competencyGaps[0].score : null
  }
}

const fmtLeak = (key: CoachingLeakKey, v: number) => (key === "no_shows" || key === "tour_offer" ? pct(v) : key === "deal_health" || key === "competency_gap" ? `${v}/100` : key === "education" ? `${v}%` : String(v))

/** PURE. Did a metric move the better way, the worse way, or not at all (within its tolerance)? */
function leakVerdict(key: CoachingLeakKey, before: number, after: number | null): PriorFocusOutcome["verdict"] {
  if (after === null) return "not_measurable"
  const { worse, tolerance } = LEAK_METRIC[key]
  const better = worse === "higher" ? before - after : after - before
  return better > tolerance ? "improved" : better < -tolerance ? "worse" : "unchanged"
}

/**
 * PURE. The peer medians for one agent: the agent's own OFFICE (agents.location_id) when PEER_MIN_COHORT other agents there
 * carry the metric, else the BROKERAGE's other agents, else nothing. The agent's own value is never in its cohort.
 */
function peerContextFor(stats: AgentCoachingStats, all: readonly AgentCoachingStats[]): NonNullable<CoachingContext["peers"]> {
  const out: NonNullable<CoachingContext["peers"]> = {}
  const others = all.filter((s) => s.agentId !== stats.agentId)
  const office = stats.officeId ? others.filter((s) => s.officeId === stats.officeId) : []
  const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
  for (const key of COACHING_LEAK_KEYS) {
    const vals = (rows: readonly AgentCoachingStats[]) => rows.map((s) => leakMetricValue(s, key)).filter((v): v is number => v !== null)
    const o = vals(office), b = vals(others)
    if (o.length >= PEER_MIN_COHORT) out[key] = { median: median(o), cohort: o.length, scope: "office" }
    else if (b.length >= PEER_MIN_COHORT) out[key] = { median: median(b), cohort: b.length, scope: "brokerage" }
  }
  return out
}

/**
 * PURE + deterministic. Compose a coaching brief from REAL agent stats.
 *
 * Each signal is only emitted once its sample gate is cleared (MIN_SAMPLE events, or a
 * real assignment/active-deal on file). A signal with no sample contributes NOTHING — it
 * is silently absent, never a fabricated criticism. When NO signal clears its gate the
 * brief is an honest minimal "not enough data yet" — encouragement, no invented numbers.
 *
 * WAVE 159 round Z (lane ZD3, punch-list P14) — THE ORDER IS THIS AGENT'S, NOT A FIXED LIST. The focus used to be the first
 * leak in a fixed order (no-shows, then tour to offer, then cold book…), so two agents with different numbers but the same
 * leaks got the same sentence and the same focus (measured: the B2 baseline). Each leak now carries its SEVERITY — how far
 * past its own flag point it is (1.0 at the line; a higher-is-worse metric at twice its line and a lower-is-worse one at
 * zero both read 2.0) — discounted for a small sample (below three times the sample gate), and adjusted by what the brief
 * knows beyond the week (CoachingContext): a leak no worse than the agent's cohort median is a team pattern and ranks below
 * the agent's own; last cycle's focus that moved gives way, and one that did NOT move keeps the top and CHANGES APPROACH
 * (ALTERNATE_APPROACH) instead of repeating itself. Every ranked leak names its evidence, and the brief says why its focus
 * beat the runner-up. Still pure: the same stats and context always give the same brief.
 */
export function composeCoachingBrief(stats: AgentCoachingStats, ctx: CoachingContext = {}): CoachingBrief {
  const strengths: string[] = []
  type Candidate = { key: CoachingLeakKey; value: number; line: number; sample: number | null; text: string; focus: string; evidence: string[] }
  const candidates: Candidate[] = []

  // ── No-shows (a no-show is a booked appointment walking out the door) ──
  if (stats.appointments >= MIN_SAMPLE) {
    const rate = stats.noShows / stats.appointments
    if (rate >= HIGH_NOSHOW_RATE) {
      candidates.push({ key: "no_shows", value: rate, line: HIGH_NOSHOW_RATE, sample: stats.appointments,
        text: `${pct(rate)} of your appointments are no-shows (${stats.noShows} of ${stats.appointments}). Confirm-the-day-before and a value reminder cut this fast.`,
        focus: `Tighten your appointment confirmation routine — ${pct(rate)} no-show rate is leaking booked business.`,
        evidence: [`Calendar: ${stats.noShows} no-shows of ${stats.appointments} appointments in the last 90 days.`] })
    } else if (stats.noShows === 0) {
      strengths.push(`Zero no-shows across ${stats.appointments} appointments — your clients show up, which means your pre-meeting touch is working.`)
    }
  }

  // ── Tour → offer conversion (buyer-side: are tours turning into written offers?) ──
  if (stats.tours >= MIN_SAMPLE) {
    const conv = stats.offers / stats.tours
    if (conv >= STRONG_TOUR_OFFER) {
      strengths.push(`Strong tour→offer conversion (${pct(conv)} — ${stats.offers} offers from ${stats.tours} tours). You're touring the right homes with ready buyers.`)
    } else if (conv <= WEAK_TOUR_OFFER) {
      candidates.push({ key: "tour_offer", value: conv, line: WEAK_TOUR_OFFER, sample: stats.tours,
        text: `Low tour→offer conversion (${pct(conv)} — only ${stats.offers} offer${stats.offers === 1 ? "" : "s"} from ${stats.tours} tours). Are you touring buyers who are truly ready, and asking for the offer?`,
        focus: `Pre-qualify buyers harder before touring and ask for the offer — ${pct(conv)} of tours are converting to offers.`,
        evidence: [`Tours and offers: ${stats.offers} offer${stats.offers === 1 ? "" : "s"} written from ${stats.tours} tours in the last 90 days.`] })
    }
  }

  // ── Cold book (stale contacts the agent owns and hasn't touched in 2+ weeks) ──
  if (stats.staleContacts >= STALE_LEAK_COUNT) {
    candidates.push({ key: "cold_book", value: stats.staleContacts, line: STALE_LEAK_COUNT, sample: null,
      text: `${stats.staleContacts} contacts have gone cold (no touch in ${DEFAULT_STALE_DAYS}+ days). Cold leads go stale — block time to re-engage your warmest ones first.`,
      focus: `Re-engage your ${stats.staleContacts} cold contacts — leads going stale is lost pipeline you already paid for.`,
      evidence: [`Contacts: ${stats.staleContacts} on your book with no touch in ${DEFAULT_STALE_DAYS} or more days.`] })
  }

  // ── Fatigued book (wave 88, lane 88A — "Need fatigue also for agents") ──
  // The AGENT-LEVEL read of contact fatigue: how many people on this agent's book the one fatigue
  // calculator scores high/critical. A cold book is the agent not touching people; a fatigued book is
  // people not answering (or being over-touched, or missing appointments) — the coaching differs.
  const fatigued = stats.fatiguedContacts ?? 0
  if (fatigued >= FATIGUED_LEAK_COUNT) {
    candidates.push({ key: "fatigued_book", value: fatigued, line: FATIGUED_LEAK_COUNT, sample: null,
      text: `${fatigued} contacts on your book are showing high fatigue — unanswered follow-up, missed appointments or a quiet unsigned seller. More touches will not fix it; change the approach.`,
      focus: `Work your ${fatigued} fatigued contacts differently — pause the cadence, then one personal, useful touch each (the contact card shows what is driving it).`,
      evidence: [`Fatigue scores: ${fatigued} contacts on your book scored high or critical.`] })
  }

  // ── Deal health (active deals trending healthy vs at-risk) ──
  if (stats.activeDeals > 0 && stats.avgHealthScore != null) {
    if (stats.avgHealthScore >= STRONG_HEALTH) {
      strengths.push(`Your ${stats.activeDeals} active deal${stats.activeDeals === 1 ? "" : "s"} are healthy (avg health ${stats.avgHealthScore}/100) — you're staying on top of your pipeline.`)
    } else if (stats.avgHealthScore <= WEAK_HEALTH) {
      candidates.push({ key: "deal_health", value: stats.avgHealthScore, line: WEAK_HEALTH, sample: stats.activeDeals,
        text: `Your active deals are running at-risk (avg health ${stats.avgHealthScore}/100). At-risk deals fall apart quietly — a deadline + contingency sweep this week protects them.`,
        focus: `Sweep your ${stats.activeDeals} active deal${stats.activeDeals === 1 ? "" : "s"} for slipping deadlines — avg health ${stats.avgHealthScore}/100 is in the danger zone.`,
        evidence: [`Deal health: average ${stats.avgHealthScore}/100 across ${stats.activeDeals} active deal${stats.activeDeals === 1 ? "" : "s"}.`] })
    }
  }

  // ── Education (assigned learning the agent is/ isn't completing) ──
  if (stats.lessonsAssigned > 0 && stats.educationCompletionPct != null) {
    if (stats.educationCompletionPct >= STRONG_EDUCATION_PCT) {
      strengths.push(`You've completed ${stats.educationCompletionPct}% of your assigned training — you're investing in your craft.`)
    } else if (stats.educationCompletionPct <= WEAK_EDUCATION_PCT) {
      candidates.push({ key: "education", value: stats.educationCompletionPct, line: WEAK_EDUCATION_PCT, sample: stats.lessonsAssigned,
        text: `Only ${stats.educationCompletionPct}% of your assigned training is complete (${stats.lessonsCompleted} of ${stats.lessonsAssigned}). The skills you're skipping are the deals you're not closing.`,
        focus: `Finish your assigned training — you're at ${stats.educationCompletionPct}% (${stats.lessonsCompleted} of ${stats.lessonsAssigned}).`,
        evidence: [`Training: ${stats.lessonsCompleted} of ${stats.lessonsAssigned} assigned lessons complete.`] })
    }
  }

  // ── Competency gap (wave 103, lane 103A) — the ONE model's lowest evidence-scored skill, CITED ──
  // The brief names the gap, its score and the evidence sentence, so the broker's 1:1 and the
  // curriculum the learning router assigns for the same gap tag point at the same thing.
  const gaps = stats.competencyGaps ?? []
  if (gaps.length > 0) {
    const g = gaps[0]
    const others = gaps.slice(1, 3).map((x) => `${x.label} ${x.score}/100`)
    candidates.push({ key: "competency_gap", value: g.score, line: COMPETENCY_GAP_SCORE, sample: null,
      text: `Competency gap: ${g.label} scores ${g.score}/100 — ${g.evidence}.${others.length ? ` Also below the line: ${others.join(", ")}.` : ""} A module for this gap is queued in the Academy.`,
      focus: `Close the ${g.label.toLowerCase()} gap (${g.score}/100) — the Academy module assigned for it is the week's one rep.`,
      evidence: [`Competency model: ${g.label} ${g.score}/100 (${g.evidence}).`] })
  }

  // ── Production (a genuine, earned strength — only when real GCI/closings exist) ──
  if (stats.closings > 0) {
    strengths.push(`${stats.closings} closing${stats.closings === 1 ? "" : "s"} booked${stats.ytdGci > 0 ? ` (${usd(stats.ytdGci)} GCI year-to-date)` : ""} — real production on the board.`)
  }

  // ── Honesty gate: did ANY metric clear its sample? ──
  const anySignal =
    stats.appointments >= MIN_SAMPLE ||
    stats.tours >= MIN_SAMPLE ||
    stats.staleContacts >= STALE_LEAK_COUNT ||
    (stats.fatiguedContacts ?? 0) >= FATIGUED_LEAK_COUNT ||
    (stats.activeDeals > 0 && stats.avgHealthScore != null) ||
    (stats.lessonsAssigned > 0 && stats.educationCompletionPct != null) ||
    stats.closings > 0 ||
    gaps.length > 0

  if (!anySignal) {
    return {
      strengths: [],
      leaks: [],
      focusThisWeek: `Not enough activity on the board yet to coach on — let's get reps in. Book showings, log your conversations, and we'll have real numbers to work with next week.`,
      notEnoughData: true,
      ranked: [], whyThisFocus: null, priorOutcome: null, approach: "standard", focusKey: null, focusValue: null,
    }
  }

  // ── Last cycle's focus, re-measured (the outcome half of the loop) ──
  let priorOutcome: PriorFocusOutcome | null = null
  if (ctx.priorFocus && (COACHING_LEAK_KEYS as readonly string[]).includes(ctx.priorFocus.key)) {
    const pf = ctx.priorFocus
    const after = leakMetricValue(stats, pf.key)
    priorOutcome = { key: pf.key, label: LEAK_LABEL[pf.key], week: pf.week, before: pf.value, after, verdict: leakVerdict(pf.key, pf.value, after) }
    if (priorOutcome.verdict === "improved" && after !== null) {
      strengths.push(`Last focus is moving: ${LEAK_LABEL[pf.key].toLowerCase()} went from ${fmtLeak(pf.key, pf.value)} to ${fmtLeak(pf.key, after)}.`)
    }
  }

  // ── Rank: severity past the line × sample confidence × peer and prior adjustments ──
  const ranked: RankedLeak[] = candidates.map((c) => {
    const { worse } = LEAK_METRIC[c.key]
    let severity = worse === "higher" ? c.value / c.line : 1 + (c.line - c.value) / c.line
    const evidence = [...c.evidence]
    if (c.sample !== null && c.sample < 3 * MIN_SAMPLE) {
      severity *= c.sample / (3 * MIN_SAMPLE)
      evidence.push(`Small sample (${c.sample}), so this ranks lower until there is more to go on.`)
    }
    const peer = ctx.peers?.[c.key]
    if (peer) {
      const shared = worse === "higher" ? c.value <= peer.median : c.value >= peer.median
      if (shared) severity *= PEER_SHARED_FACTOR
      evidence.push(`Your ${peer.scope === "office" ? "office's" : "brokerage's"} median is ${fmtLeak(c.key, peer.median)} across ${peer.cohort} other agents${shared ? ": a team-wide pattern, not yours alone." : "."}`)
    }
    if (priorOutcome && priorOutcome.key === c.key) {
      if (priorOutcome.verdict === "improved") severity *= PRIOR_IMPROVED_FACTOR
      else if (priorOutcome.verdict === "unchanged" || priorOutcome.verdict === "worse") severity *= PRIOR_STUCK_FACTOR
      evidence.push(`Last focus (week ${priorOutcome.week}): ${fmtLeak(c.key, priorOutcome.before)} then, ${priorOutcome.after === null ? "not measurable now" : `${fmtLeak(c.key, priorOutcome.after)} now`} (${priorOutcome.verdict.replace("_", " ")}).`)
    }
    return { key: c.key, label: LEAK_LABEL[c.key], value: c.value, line: c.line, severity: Math.round(severity * 1000) / 1000, evidence, text: c.text, focus: c.focus }
  })
  ranked.sort((a, b) => b.severity - a.severity || COACHING_LEAK_KEYS.indexOf(a.key) - COACHING_LEAK_KEYS.indexOf(b.key))
  const leaks = ranked.map((r) => r.text)

  // focusThisWeek = the top-ranked leak; else celebrate the top strength; else the honest
  // "keep the volume up" when there's signal but neither a clear leak nor strength.
  let focusThisWeek: string
  let approach: "standard" | "switched" = "standard"
  let whyThisFocus: string | null = null
  let focusPlay: CoachingPlay = "standard"
  let nextPlan: NextCoachingPlan | null = null
  if (ranked.length > 0) {
    const top = ranked[0]
    const stuck = priorOutcome && priorOutcome.key === top.key && (priorOutcome.verdict === "unchanged" || priorOutcome.verdict === "worse")
    if (stuck && priorOutcome) {
      approach = "switched"
      // The next approach is picked from THIS agent's measured record (learnedNextPlan), never one fixed sentence per leak.
      nextPlan = learnedNextPlan(top.key, ctx.priorFocus?.play ?? "standard", ctx.learning)
      focusPlay = nextPlan.play
      focusThisWeek = `${top.label} was last focus too and did not move (${fmtLeak(top.key, priorOutcome.before)} then, ${fmtLeak(top.key, top.value)} now), so change the approach: ${nextPlan.text}`
    } else {
      focusThisWeek = top.focus
    }
    if (ranked.length > 1) {
      const r = ranked[1]
      // The severity score ranks the leaks; the sentence carries the agent's own numbers, not the score.
      whyThisFocus = `${top.label} first: ${fmtLeak(top.key, top.value)} against a flag point of ${fmtLeak(top.key, top.line)} is further past its line than ${r.label.toLowerCase()} (${fmtLeak(r.key, r.value)} against ${fmtLeak(r.key, r.line)}).`
    }
  } else if (strengths.length > 0) {
    focusThisWeek = `No leaks this week — keep doing what's working: ${strengths[0]}`
  } else {
    focusThisWeek = `You're putting up activity with no red flags — keep the volume up and the numbers will follow.`
  }

  const snapshot: Partial<Record<CoachingLeakKey, number>> = {}
  for (const k of COACHING_LEAK_KEYS) { const v = leakMetricValue(stats, k); if (v !== null && Number.isFinite(v)) snapshot[k] = v }
  return { strengths, leaks, focusThisWeek, notEnoughData: false, ranked, whyThisFocus, priorOutcome, approach, focusKey: ranked[0]?.key ?? null, focusValue: ranked[0]?.value ?? null, focusPlay, nextPlan, snapshot }
}

/** PURE. Render the brief into the manager-facing message {subject, body}. */
function renderCoachingMessage(stats: AgentCoachingStats, brief: CoachingBrief): { subject: string; body: string } {
  if (brief.notEnoughData) {
    return {
      subject: `📋 Coaching brief: ${stats.name} — getting started`,
      body: `Weekly coaching brief for ${stats.name}.\n\n${brief.focusThisWeek}`,
    }
  }
  const lines: string[] = [`Weekly coaching brief for ${stats.name}.`]
  if (brief.strengths.length > 0) {
    lines.push(`\n✅ What's working:`)
    for (const s of brief.strengths) lines.push(`• ${s}`)
  }
  if (brief.leaks.length > 0) {
    lines.push(`\n⚠️ Where deals are leaking:`)
    for (const l of brief.leaks) lines.push(`• ${l}`)
  }
  lines.push(`\n🎯 Focus this week: ${brief.focusThisWeek}`)
  // WAVE 159 round Z (lane ZD3): why THIS focus, on what evidence, and whether last cycle's focus moved.
  if (brief.whyThisFocus) lines.push(`Why this one: ${brief.whyThisFocus}`)
  const top = brief.ranked?.[0]
  if (top) for (const e of top.evidence) lines.push(`  · ${e}`)
  if (brief.priorOutcome && brief.priorOutcome.verdict !== "improved") lines.push(`Last focus (${brief.priorOutcome.label.toLowerCase()}, week ${brief.priorOutcome.week}): ${brief.priorOutcome.verdict.replace("_", " ")}.`)
  if (brief.nextPlan) { lines.push(`Next approach: ${brief.nextPlan.label}`); for (const e of brief.nextPlan.evidence) lines.push(`  · ${e}`) }
  // WAVE 89 (lane 89C) — the broker's read of the AGENT's fatigue (the retention radar's signals) beside
  // the coaching of the agent's book. This section exists ONLY in the manager-facing message.
  const rs = stats.retentionSupport
  if (rs && rs.signals.length > 0) {
    lines.push(`\n🤝 Support suggested (for you, not the agent — ${rs.signals.length} fatigue signal${rs.signals.length === 1 ? "" : "s"} lit, retention tier ${rs.tier.replace(/_/g, " ")}):`)
    for (const s of rs.signals) lines.push(`• ${s}`)
    for (const s of rs.support) lines.push(`→ ${s}`)
  }
  const subject = brief.leaks.length > 0
    ? `📋 Coaching brief: ${stats.name} — ${brief.leaks.length} thing${brief.leaks.length === 1 ? "" : "s"} to fix`
    : `📋 Coaching brief: ${stats.name} — on track`
  return { subject, body: lines.join("\n") }
}

// ── Dashboard adapter (the coaching dashboard's WeeklyReport shape) ───────────
//
// The coaching dashboard (app/dashboard/coaching) renders a "Weekly Report" card with the
// shape {overall_score, headline, wins[], gaps[], top_recommendation, recommended_actions[],
// deal_focus, created_at, id}. That card was historically fed by the RETIRED
// lib/intelligence/coaching-engine weekly-report (an AI free-text report persisted to
// agent_performance_reports). This OUTCOME-BASED loop is now the single source of truth, so
// the adapter below maps THIS brief's REAL signals into that exact UI shape — no new tables,
// no AI free-text, every line earned from a row:
//   strengths       → wins
//   leaks           → gaps
//   focusThisWeek   → top_recommendation
//   leaks/strengths → recommended_actions (the actionable focus + a couple of leak fixes)
//   focusThisWeek   → deal_focus
// overall_score is a PURE, deterministic 1:1 of the brief (no fabricated number): 100 minus a
// documented penalty per leak, floored, with an honest mid-score for the not-enough-data case.

/** The dashboard's Weekly Report shape — kept in lockstep with the coaching-dashboard client. */
export interface WeeklyCoachingReport {
  overall_score: number
  headline: string
  wins: string[]
  gaps: string[]
  top_recommendation: string
  recommended_actions: string[]
  deal_focus: string
  /** WAVE 159 round Z (lane ZD3): why the top recommendation beat the runner-up, and the evidence behind it. */
  why_this_focus?: string | null
  focus_evidence?: string[]
  /** Phase 2: when last cycle's focus did not move — how the next approach was picked (from the agent's own record, or the labelled
   *  standard step when there is none) and the record behind it. null when the focus did not stall. */
  next_plan?: { basis: NextCoachingPlan["basis"]; label: string; evidence: string[] } | null
}

/** PURE + deterministic. A 0-100 coaching score from the brief — never a fabricated number:
 *  each real leak costs LEAK_PENALTY (capped), a clean brief with strengths sits high, and the
 *  honest not-enough-data case is a neutral 70 (a "we don't know yet" placeholder, not praise). */
const LEAK_PENALTY = 12
export function coachingScore(brief: CoachingBrief): number {
  if (brief.notEnoughData) return 70
  const base = brief.strengths.length > 0 ? 92 : 80
  return Math.max(40, base - brief.leaks.length * LEAK_PENALTY)
}

/** PURE. Map a composed brief into the dashboard's WeeklyCoachingReport shape. */
function briefToWeeklyReport(stats: AgentCoachingStats, brief: CoachingBrief): WeeklyCoachingReport {
  if (brief.notEnoughData) {
    return {
      overall_score: coachingScore(brief),
      headline: `${stats.name} — getting started`,
      wins: [],
      gaps: [],
      top_recommendation: brief.focusThisWeek,
      recommended_actions: ["Book showings", "Log your conversations", "Build a real activity base to coach on"],
      deal_focus: brief.focusThisWeek,
    }
  }
  const headline = brief.leaks.length > 0
    ? `${brief.leaks.length} thing${brief.leaks.length === 1 ? "" : "s"} to fix this week`
    : "On track — keep it up"
  // recommended_actions = the single focus first, then up to two more leak fixes (deduped).
  const actions = [brief.focusThisWeek, ...brief.leaks.slice(0, 2)].filter(
    (a, i, arr) => a && arr.indexOf(a) === i,
  )
  return {
    overall_score: coachingScore(brief),
    headline,
    wins: brief.strengths,
    gaps: brief.leaks,
    top_recommendation: brief.focusThisWeek,
    recommended_actions: actions,
    deal_focus: brief.focusThisWeek,
    why_this_focus: brief.whyThisFocus ?? null,
    focus_evidence: brief.ranked?.[0]?.evidence ?? [],
    next_plan: brief.nextPlan ? { basis: brief.nextPlan.basis, label: brief.nextPlan.label, evidence: brief.nextPlan.evidence } : null,
  }
}

// ── The context beyond the week (wave 159 round Z, lane ZD3 — P14) ─────────────────────────────────────────────────────
// Last cycle's focus is RECORDED on the brief itself: the gated message's rationale carries `focus:<leak>=<value>` beside the
// week tag it already carries for idempotency (no new table). Reading it back is how the loop measures whether the focus
// moved — and a refused read is "no prior on record", never "it did not move".
const FOCUS_TOKEN = /focus:([a-z_]+)=(-?\d+(?:\.\d+)?)/
// Phase 2: the brief also records HOW its focus is worked (`via:<play>`) and every leak metric with a sample (`m:<leak>=<v>,…`),
// so a later cycle can measure each approach on this agent's own numbers. An older brief without them reads as the standard
// play and is measured only where the next brief recorded the same leak.
const PLAY_TOKEN = / via:([a-z_]+)/
const SNAPSHOT_TOKEN = / m:((?:[a-z_]+=-?\d+(?:\.\d+)?,?)+)/
const round3 = (n: number) => Math.round(n * 1000) / 1000
function focusToken(brief: CoachingBrief): string {
  const snap = Object.entries(brief.snapshot ?? {}).map(([k, v]) => `${k}=${round3(v as number)}`).join(",")
  const focus = brief.focusKey && brief.focusValue != null ? ` — focus:${brief.focusKey}=${round3(brief.focusValue)} — via:${brief.focusPlay ?? "standard"}` : ""
  return `${focus}${snap ? ` — m:${snap}` : ""}`
}
type RecordedBrief = { week: string; focus: { key: CoachingLeakKey; value: number } | null; play: CoachingPlay; snapshot: Partial<Record<CoachingLeakKey, number>> }
function parseRecordedBrief(text: string): RecordedBrief | null {
  const week = text.match(/^AGENT COACHING (\S+)/)?.[1]
  if (!week) return null
  const f = text.match(FOCUS_TOKEN)
  const focus = f && (COACHING_LEAK_KEYS as readonly string[]).includes(f[1]) && Number.isFinite(Number(f[2])) ? { key: f[1] as CoachingLeakKey, value: Number(f[2]) } : null
  const pl = text.match(PLAY_TOKEN)?.[1]
  const play = pl && (COACHING_PLAYS as readonly string[]).includes(pl) ? (pl as CoachingPlay) : "standard"
  const snapshot: Partial<Record<CoachingLeakKey, number>> = {}
  for (const pair of (text.match(SNAPSHOT_TOKEN)?.[1] ?? "").split(",")) {
    const [k, v] = pair.split("=")
    if (k && (COACHING_LEAK_KEYS as readonly string[]).includes(k) && Number.isFinite(Number(v))) snapshot[k as CoachingLeakKey] = Number(v)
  }
  return { week, focus, play, snapshot }
}
/**
 * THIS agent's recorded briefs, newest first: last cycle's focus (the latest EARLIER brief's), and every earlier approach that a
 * later brief measured. `read: false` = the record could not be read — never "no record" and never "it did not move".
 */
async function coachingHistoryFor(supabase: Svc, brokerageId: string, agentId: string, weekTag: string): Promise<{ prior: CoachingContext["priorFocus"]; trials: CoachingTrial[]; read: boolean }> {
  const { data, error } = await supabase.from("agent_client_messages").select("rationale, created_at")
    .eq("brokerage_id", brokerageId).eq("agent_kind", "recruiting_manager").eq("entity_type", "agent").eq("entity_id", agentId)
    .ilike("rationale", "AGENT COACHING %").order("created_at", { ascending: false }).limit(12)
  if (error) { console.error(`[agent-coaching] coaching record for agent ${agentId} could not be read (${error.message}) — composed without it`); return { prior: null, trials: [], read: false } }
  const briefs: RecordedBrief[] = []
  for (const r of (data ?? []) as Array<{ rationale: string | null }>) {
    const b = parseRecordedBrief(String(r.rationale ?? ""))
    if (!b || b.week === weekTag || briefs.some((x) => x.week === b.week)) continue // this week's own brief is not last cycle's; one per week
    briefs.push(b)
  }
  const latest = briefs[0]
  const prior = latest?.focus ? { ...latest.focus, week: latest.week, play: latest.play } : null
  const trials: CoachingTrial[] = []
  for (let i = briefs.length - 1; i >= 1; i--) {
    const older = briefs[i], newer = briefs[i - 1]
    if (!older.focus) continue
    const k = older.focus.key
    const after = newer.snapshot[k] ?? (newer.focus?.key === k ? newer.focus.value : null)
    const verdict = leakVerdict(k, older.focus.value, after ?? null)
    if (after == null || verdict === "not_measurable") continue
    const kind = playKind(k, older.play)
    trials.push({ kinds: [kind], leak: k, verdict, line: `${PLAY_KIND_WORDS[kind]} on ${LEAK_LABEL[k].toLowerCase()}: ${fmtLeak(k, older.focus.value)} at your week ${older.week} brief, ${fmtLeak(k, after)} at week ${newer.week} (${verdict}).` })
  }
  return { prior, trials, read: true }
}
/** Which brief leak a coaching moment's outcome metric measures (the detector counts have no leak of their own). */
const METRIC_LEAK: Record<string, CoachingLeakKey> = { tour_offer_rate: "tour_offer", noshow_rate: "no_shows", stale_contacts: "cold_book", fatigued_contacts: "fatigued_book", avg_health: "deal_health", education_pct: "education" }
/**
 * The rest of THIS agent's record and the help that exists for them now — read only when last cycle's focus did not move:
 * their coaching moments whose outcome was MEASURED (each was completed by passing a course's quiz, and carried a mentor check-in
 * when one was made), their assigned mentor, and a course for the leak they have not passed. A refused moment read marks the
 * whole record unread (a partial record is not the agent's record).
 */
async function learningFor(supabase: Svc, brokerageId: string, agentId: string, leak: CoachingLeakKey, history: { trials: CoachingTrial[]; read: boolean }, now: Date): Promise<NonNullable<CoachingContext["learning"]>> {
  const trials = [...history.trials]
  let historyRead = history.read
  const { data: mrows, error: mErr } = await supabase.from("tasks").select("id, description, created_at")
    .eq("brokerage_id", brokerageId).eq("source", MOMENT_SOURCE).eq("assigned_to_agent_id", agentId).order("created_at", { ascending: false }).limit(50)
  if (mErr) { console.error(`[agent-coaching] coaching moments for agent ${agentId} could not be read (${mErr.message}) — the record is treated as unread`); historyRead = false }
  for (const row of (mrows ?? []) as Array<{ id: string; description: string | null }>) {
    const m = decodeMoment(row.description, row.id)
    const o = m?.outcome
    if (!m || !o || !m.completedAt || !o.metric || o.before == null || o.after == null || (o.verdict !== "improved" && o.verdict !== "unchanged" && o.verdict !== "worse")) continue
    const om = OUTCOME_METRICS[o.metric]
    if (!om) continue
    const kinds: CoachingPlayKind[] = m.mentorTaskId ? ["course", "mentor"] : ["course"]
    trials.push({ kinds, leak: METRIC_LEAK[o.metric] ?? null, verdict: o.verdict,
      line: `An Academy course${m.mentorTaskId ? " with a mentor check-in" : ""} on ${MOMENT_SPECS[m.kind].label.toLowerCase()}: ${om.label.toLowerCase()} ${om.format(o.before)} before, ${om.format(o.after)} after (${o.verdict}).` })
  }
  const mentor = await assignedMentor(supabase, brokerageId, agentId, now)
  let courseTitle: string | null = null
  const terms = SWITCH_PLAYS[leak].courseTerms
  if (terms && terms.length > 0) {
    const { data: ag, error: agErr } = await supabase.from("agents").select("user_id").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
    const userId = (ag as { user_id: string | null } | null)?.user_id ?? null
    if (agErr) console.error(`[agent-coaching] agent ${agentId} could not be read (${agErr.message}) — no course offered`)
    else if (userId) {
      const c = await matchCourseByTerms(supabase, brokerageId, userId, agentId, `leak:${leak}`, terms)
      const done = c ? await moduleCompletion(supabase, userId, c.id) : null
      if (done?.error) console.error(`[agent-coaching] course completion for agent ${agentId} could not be read (${done.error}) — no course offered`)
      else if (c && done && !done.completed) courseTitle = c.title // a course already passed is not new help
    }
  }
  return { trials, historyRead, mentorName: mentor?.name ?? null, courseTitle }
}
async function contextFor(supabase: Svc, brokerageId: string, stats: AgentCoachingStats, all: readonly AgentCoachingStats[], weekTag: string, now: Date): Promise<CoachingContext> {
  const history = await coachingHistoryFor(supabase, brokerageId, stats.agentId, weekTag)
  const ctx: CoachingContext = { peers: peerContextFor(stats, all), priorFocus: history.prior }
  const pf = history.prior
  // The record is read only for a focus that did not move (the only brief that switches approach).
  if (pf) {
    const verdict = leakVerdict(pf.key, pf.value, leakMetricValue(stats, pf.key))
    if (verdict === "unchanged" || verdict === "worse") ctx.learning = await learningFor(supabase, brokerageId, stats.agentId, pf.key, history, now)
  }
  return ctx
}

/** Resolve the brokerage for an agent id (the dashboard's getLatestWeeklyReport only has the
 *  agent id; the new loop is brokerage-scoped). Returns null when the agent has no brokerage. */
async function brokerageForAgent(agentId: string, supabase: Svc): Promise<string | null> {
  const { data } = await supabase.from("agents").select("brokerage_id").eq("id", agentId).maybeSingle()
  return (data as { brokerage_id: string | null } | null)?.brokerage_id ?? null
}

/**
 * Build the coaching dashboard's Weekly Report for ONE agent from the REAL outcome stats —
 * the read path that replaces the retired getLatestWeeklyReport. Returns null when the agent
 * is unknown / has no brokerage (the dashboard renders its empty state).
 */
export async function getAgentWeeklyReport(
  agentId: string, opts: { now?: Date } = {}, client?: Svc,
): Promise<(WeeklyCoachingReport & { id: string; created_at: string }) | null> {
  if (!agentId) return null
  const supabase = client ?? createServiceClient()
  const brokerageId = await brokerageForAgent(agentId, supabase)
  if (!brokerageId) return null
  const now = opts.now ?? new Date()
  const statsList = await buildCoachingStats(brokerageId, { now }, supabase)
  const stats = statsList.find((s) => s.agentId === agentId)
  if (!stats) return null
  const brief = composeCoachingBrief(stats, await contextFor(supabase, brokerageId, stats, statsList, isoWeekTag(now), now))
  return {
    ...briefToWeeklyReport(stats, brief),
    id: `${agentId}:${isoWeekTag(now)}`,
    created_at: now.toISOString(),
  }
}

// ── Live aggregation (REAL rows only) ─────────────────────────────────────────

const ACTIVE_TXN_STATUSES = ["active", "under_contract", "closing"] as const
/** calendar_events statuses that count as a scheduled appointment for no-show rate. */
const APPT_STATUSES = ["scheduled", "confirmed", "completed", "no_show"] as const

/**
 * Build the REAL per-agent coaching stats for a brokerage. Reuses generateAgentScorecards
 * for production / deal-health / education (already aggregated over real rows), and adds
 * the agent-scoped no-show / stale-book / tour→offer aggregates from the existing
 * conventions. Every number traces to a real row; missing data stays null/zero honestly.
 */
async function buildCoachingStats(
  brokerageId: string, opts: { now?: Date; sinceIso?: string } = {}, client?: Svc,
): Promise<AgentCoachingStats[]> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  // Activity window for tours/offers/appointments — the trailing 90 days (a coaching
  // horizon: recent enough to be actionable, long enough to clear the sample gate).
  const windowStart = new Date(now.getTime() - 90 * 86_400_000).toISOString()
  const staleCutoff = new Date(now.getTime() - DEFAULT_STALE_DAYS * 86_400_000).toISOString()

  // Roster (active agents only) — id + user_id (calendar is keyed by agent_user_id).
  const { data: agentRows } = await supabase
    .from("agents").select("id, user_id, location_id").eq("brokerage_id", brokerageId).eq("is_active", true).limit(2000)
  const agents = (agentRows ?? []) as Array<{ id: string; user_id: string | null; location_id?: string | null }>
  if (agents.length === 0) return []
  const agentIds = agents.map((a) => a.id)
  const userIds = agents.map((a) => a.user_id).filter(Boolean) as string[]

  // Scorecards (production / deal-health / education) — REUSE, do not recompute.
  const cards = await generateAgentScorecards({ brokerageId }, supabase)
  const cardById = new Map<string, AgentScorecard>(cards.map((c) => [c.agentId, c]))

  // Tours + offers in the window (agent-scoped) → tour→offer conversion.
  const tourCount = new Map<string, number>()
  const offerCount = new Map<string, number>()
  const { data: tours } = await supabase
    .from("tours").select("agent_id").eq("brokerage_id", brokerageId).in("agent_id", agentIds)
    .gte("created_at", windowStart).limit(20000)
  for (const t of (tours ?? []) as Array<{ agent_id: string | null }>) {
    if (t.agent_id) tourCount.set(t.agent_id, (tourCount.get(t.agent_id) ?? 0) + 1)
  }
  const { data: offers } = await supabase
    .from("offers").select("agent_id").eq("brokerage_id", brokerageId).in("agent_id", agentIds)
    .gte("created_at", windowStart).limit(20000)
  for (const o of (offers ?? []) as Array<{ agent_id: string | null }>) {
    if (o.agent_id) offerCount.set(o.agent_id, (offerCount.get(o.agent_id) ?? 0) + 1)
  }

  // Appointments + no-shows in the window (calendar_events keyed by agent_user_id).
  const apptCount = new Map<string, number>()
  const noShowCount = new Map<string, number>()
  if (userIds.length > 0) {
    const { data: appts } = await supabase
      .from("calendar_events").select("agent_user_id, status")
      .eq("brokerage_id", brokerageId).in("agent_user_id", userIds)
      .in("status", APPT_STATUSES as unknown as string[])
      .gte("start_at", windowStart).limit(20000)
    for (const e of (appts ?? []) as Array<{ agent_user_id: string | null; status: string | null }>) {
      if (!e.agent_user_id) continue
      apptCount.set(e.agent_user_id, (apptCount.get(e.agent_user_id) ?? 0) + 1)
      if (e.status === "no_show") noShowCount.set(e.agent_user_id, (noShowCount.get(e.agent_user_id) ?? 0) + 1)
    }
  }

  // Stale book: the agent's contacts gone cold (last_contacted_at past the stale cutoff,
  // not withdrawn) — the existing stale convention, scoped to the agent.
  const staleCount = new Map<string, number>()
  const { data: stale } = await supabase
    .from("contacts").select("agent_id")
    .eq("brokerage_id", brokerageId).in("agent_id", agentIds)
    .neq("nurture_status", "withdrawn")
    .lt("last_contacted_at", staleCutoff)
    .limit(20000)
  for (const c of (stale ?? []) as Array<{ agent_id: string | null }>) {
    if (c.agent_id) staleCount.set(c.agent_id, (staleCount.get(c.agent_id) ?? 0) + 1)
  }

  // Fatigued book (wave 88, lane 88A): contacts on the agent's book the one fatigue calculator
  // scored high / critical — buyer_fatigue_scores.agent_id (agents.id, stamped by calculateFatigue).
  // A refused read leaves the metric ABSENT (undefined), never zero.
  const fatiguedCount = new Map<string, number>()
  const { data: fatigued, error: fatiguedErr } = await supabase
    .from("buyer_fatigue_scores").select("agent_id")
    .eq("brokerage_id", brokerageId).in("agent_id", agentIds)
    .in("risk_level", ["high", "critical"])
    .limit(20000)
  if (fatiguedErr) console.error("[agent-coaching] fatigue read refused:", fatiguedErr.message)
  for (const f of (fatigued ?? []) as Array<{ agent_id: string | null }>) {
    if (f.agent_id) fatiguedCount.set(f.agent_id, (fatiguedCount.get(f.agent_id) ?? 0) + 1)
  }

  // WAVE 89 (lane 89C): the agent's own fatigue signals — the retention radar's latest row per agent
  // (support_suggested / driving_signals / tier). Read for the BROKER's brief only; a refused read
  // leaves the field absent. Newest first, first-seen per agent = latest.
  const retentionByAgent = new Map<string, { tier: string; signals: string[]; support: string[] }>()
  const retentionSince = new Date(now.getTime() - 30 * 86_400_000).toISOString().slice(0, 10)
  const { data: retentionRows, error: retentionErr } = await supabase
    .from("agent_retention_scores").select("agent_id, tier, driving_signals, support_suggested, score_date")
    .eq("brokerage_id", brokerageId).in("agent_id", agentIds).gte("score_date", retentionSince)
    .order("score_date", { ascending: false }).limit(4000)
  if (retentionErr) console.error("[agent-coaching] retention signal read refused:", retentionErr.message)
  for (const r of (retentionRows ?? []) as Array<{ agent_id: string; tier: string | null; driving_signals: string[] | null; support_suggested: string[] | null }>) {
    if (retentionByAgent.has(r.agent_id)) continue
    retentionByAgent.set(r.agent_id, {
      tier: r.tier ?? "healthy",
      signals: Array.isArray(r.driving_signals) ? r.driving_signals : [],
      support: Array.isArray(r.support_suggested) ? r.support_suggested : [],
    })
  }

  // WAVE 103 (lane 103A): the ONE competency model per agent — the brief cites its lowest gap.
  // Per-agent evidence reads, best-effort: a thrown read leaves `competencyGaps` ABSENT for that
  // agent (never an empty list that reads as "no gaps").
  const competencyByAgent = new Map<string, AgentCoachingStats["competencyGaps"]>()
  try {
    const { loadAgentCompetency } = await import("@/lib/education/skill-freshness-radar")
    for (const a of agents) {
      try {
        const p = await loadAgentCompetency(supabase, { id: a.id, user_id: a.user_id, brokerage_id: brokerageId }, now)
        competencyByAgent.set(a.id, p.gaps.map((g) => ({ skill: g.skill, label: g.label, score: g.score as number, evidence: g.evidence.join("; ") })))
      } catch (e) {
        console.error("[agent-coaching] competency read failed for agent", a.id, (e as Error).message)
      }
    }
  } catch (e) {
    console.error("[agent-coaching] competency model unavailable:", (e as Error).message)
  }

  return agents.map((a) => {
    const card = cardById.get(a.id)
    return {
      competencyGaps: competencyByAgent.get(a.id),
      officeId: a.location_id ?? null,
      agentId: a.id,
      name: card?.name ?? "Agent",
      ytdGci: card?.ytdGci ?? 0,
      closings: card?.closings ?? 0,
      activeDeals: card?.activeDeals ?? 0,
      avgHealthScore: card?.avgHealthScore ?? null,
      tours: tourCount.get(a.id) ?? 0,
      offers: offerCount.get(a.id) ?? 0,
      appointments: (a.user_id && apptCount.get(a.user_id)) || 0,
      noShows: (a.user_id && noShowCount.get(a.user_id)) || 0,
      staleContacts: staleCount.get(a.id) ?? 0,
      fatiguedContacts: fatiguedErr ? undefined : (fatiguedCount.get(a.id) ?? 0),
      retentionSupport: retentionErr ? undefined : retentionByAgent.get(a.id),
      lessonsAssigned: card?.lessonsAssigned ?? 0,
      lessonsCompleted: card?.lessonsCompleted ?? 0,
      educationCompletionPct: card?.educationCompletionPct ?? null,
    }
  })
}

// ── The live runner ───────────────────────────────────────────────────────────

export interface AgentCoachingResult {
  agentsConsidered: number
  briefsProposed: number
  /** Briefs that landed as honest "not enough data yet" minimal briefs. */
  thinDataBriefs: number
  /** Briefs that carried at least one real leak. */
  briefsWithLeaks: number
  errors: string[]
  /** Teachable-moment sweep of the same run (wave 159 Y4): raised / settled from evidence / outcomes measured / adaptation suggestions. */
  moments?: { raised: number; settled: number; measured: number; adaptations: number; errors: string[] }
}

/**
 * Per-agent weekly coaching brief for a brokerage. For each active agent:
 *  1) pull the REAL stats (buildCoachingStats — reusing the scorecard + the no-show /
 *     stale / tour-offer aggregates),
 *  2) compose the brief (composeCoachingBrief — pure),
 *  3) propose ONE GATED, manager-facing brief (audience 'agent', recruiting_manager) to
 *     the broker / team-lead — never autonomously to the agent.
 *
 * IDEMPOTENT: one brief per agent per ISO week, keyed on the agent_client_messages
 * rationale carrying the week tag + agent id (mirrors commission-forecaster). A brand-new
 * agent with no data gets an honest minimal brief, never fabricated criticism. NOT
 * server-only (simulator-driven).
 */
export async function runAgentCoaching(
  brokerageId: string, opts: { now?: Date } = {}, client?: Svc,
): Promise<AgentCoachingResult> {
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const weekTag = isoWeekTag(now)
  const result: AgentCoachingResult = {
    agentsConsidered: 0, briefsProposed: 0, thinDataBriefs: 0, briefsWithLeaks: 0, errors: [],
  }

  let statsList: AgentCoachingStats[]
  try {
    statsList = await buildCoachingStats(brokerageId, { now }, supabase)
  } catch (e: any) {
    result.errors.push(`buildCoachingStats: ${e?.message ?? String(e)}`)
    return result
  }

  const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")

  for (const stats of statsList) {
    result.agentsConsidered += 1
    try {
      // Idempotency — one coaching brief per agent per ISO week.
      const { data: already } = await supabase.from("agent_client_messages").select("id")
        .eq("brokerage_id", brokerageId).eq("agent_kind", "recruiting_manager").eq("entity_type", "agent")
        .ilike("rationale", `AGENT COACHING ${weekTag}%agent:${stats.agentId}%`).limit(1).maybeSingle()
      if (already) continue

      const brief = composeCoachingBrief(stats, await contextFor(supabase, brokerageId, stats, statsList, weekTag, now))
      const { subject, body } = renderCoachingMessage(stats, brief)

      const res = await proposeClientMessage({
        brokerageId, agentKind: "recruiting_manager", entityType: "agent", entityId: stats.agentId,
        audience: "agent", subject, body,
        rationale: `AGENT COACHING ${weekTag} — agent:${stats.agentId} — strengths ${brief.strengths.length}, leaks ${brief.leaks.length}${brief.notEnoughData ? ", not-enough-data" : ""}; gated manager-facing coaching brief.${focusToken(brief)}`,
        channel: "portal",
      }, supabase)

      if (res.ok) {
        result.briefsProposed += 1
        if (brief.notEnoughData) result.thinDataBriefs += 1
        if (brief.leaks.length > 0) result.briefsWithLeaks += 1
      } else if (res.error) {
        result.errors.push(`agent ${stats.agentId}: ${res.error}`)
      }
    } catch (e: any) {
      result.errors.push(`agent ${stats.agentId}: ${e?.message ?? String(e)}`)
    }
  }

  // WAVE 159 (Y4, addendum §2B/§2E): the same weekly trigger raises teachable moments from the stats it just read, settles and
  // measures the open ones from persisted course evidence, and suggests original adaptations of high-performing articles.
  try {
    result.moments = await runMomentSweep(supabase, brokerageId, statsList, now)
    for (const e of result.moments.errors) result.errors.push(`moments: ${e}`)
  } catch (e: any) {
    result.errors.push(`moments: ${e?.message ?? String(e)}`)
  }

  return result
}

/**
 * Single-agent coaching brief — the WRITE path behind the dashboard's "Generate New Report"
 * button. Builds the agent's REAL stats, proposes the ONE gated, manager-facing brief for THIS
 * agent (idempotent per ISO week, same rationale key as runAgentCoaching so the two never
 * double-propose), and returns the brief mapped into the dashboard's WeeklyCoachingReport
 * shape so the UI re-renders immediately. Returns null when the agent is unknown.
 */
export async function runAgentCoachingForAgent(
  agentId: string, brokerageId: string, opts: { now?: Date; actorUserId?: string | null } = {}, client?: Svc,
): Promise<(WeeklyCoachingReport & { id: string; created_at: string }) | null> {
  if (!agentId || !brokerageId) return null
  const supabase = client ?? createServiceClient()
  const now = opts.now ?? new Date()
  const weekTag = isoWeekTag(now)

  const statsList = await buildCoachingStats(brokerageId, { now }, supabase)
  const stats = statsList.find((s) => s.agentId === agentId)
  if (!stats) return null

  const brief = composeCoachingBrief(stats, await contextFor(supabase, brokerageId, stats, statsList, weekTag, now))

  // Idempotency — one coaching brief per agent per ISO week (mirrors runAgentCoaching's key).
  const { data: already, error: alreadyErr } = await supabase.from("agent_client_messages").select("id")
    .eq("brokerage_id", brokerageId).eq("agent_kind", "recruiting_manager").eq("entity_type", "agent")
    .ilike("rationale", `AGENT COACHING ${weekTag}%agent:${agentId}%`).limit(1).maybeSingle()
  // "Could not check" is never "none this week": an unreadable read proposes nothing (a second brief in one week is the harm).
  if (alreadyErr) console.error(`[agent-coaching] this week's brief for agent ${agentId} could not be checked (${alreadyErr.message}) — none proposed`)

  if (!already && !alreadyErr) {
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const { subject, body } = renderCoachingMessage(stats, brief)
    // THE RECEIPT (Law 5). Proposing a coaching brief puts a gated message in the approval queue in an agent's name: who asked,
    // for whom, which week, and whether it was saved. This door had never been asked for one — the coverage census could not see
    // this function's body (its return type closes an object type against a `)`, which the census's parser took for the body;
    // fixed in wave 157, scripts/os-coverage-ledger.ts topLevelFns). No replay key: at-most-once is the weekly read above.
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    const proposed = await withActionLedger<{ ok: boolean; id?: string; error?: string }>(
      {
        brokerageId, action: "coaching.weekly_brief.propose",
        actor: opts.actorUserId ? { type: "user", userId: opts.actorUserId } : { type: "system", userId: null },
        subject: { type: "agent", id: agentId }, reasonCode: opts.actorUserId ? "HUMAN_REQUESTED" : null,
        riskClass: "LOW_RISK_WRITE", systemSource: "agent_coaching",
        detail: { week: weekTag, strengths: brief.strengths.length, leaks: brief.leaks.length, not_enough_data: !!brief.notEnoughData, gated: true, focus: brief.focusKey ?? null, focus_value: brief.focusValue ?? null, approach: brief.approach ?? "standard", play: brief.focusPlay ?? "standard", plan_basis: brief.nextPlan?.basis ?? null, prior_outcome: brief.priorOutcome?.verdict ?? null },
      },
      () => proposeClientMessage({
        brokerageId, agentKind: "recruiting_manager", entityType: "agent", entityId: agentId,
        audience: "agent", subject, body,
        rationale: `AGENT COACHING ${weekTag} — agent:${agentId} — strengths ${brief.strengths.length}, leaks ${brief.leaks.length}${brief.notEnoughData ? ", not-enough-data" : ""}; gated manager-facing coaching brief.${focusToken(brief)}`,
        channel: "portal",
      }, supabase),
      {
        settle: (r) => r.ok ? { status: "executed", outcome: "brief_proposed", providerRef: r.id ?? null } : { status: "failed", outcome: "not_saved", error: r.error ?? "the brief was not saved" },
        // A refused claim recorded nothing and proposed nothing; any other non-acting claim means an attempt is already on record.
        replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `the action ledger refused it (${claim.error}) — no brief was proposed` : `an earlier attempt is on record (${claim.kind}) — no second brief was proposed` }),
      },
      { client: supabase as never },
    )
    // The report below is computed either way; a brief that was not saved must not pass silently.
    if (!proposed.ok) console.error(`[agent-coaching] weekly brief for agent ${agentId} was NOT proposed: ${proposed.error ?? "unknown"}`)
  }

  return {
    ...briefToWeeklyReport(stats, brief),
    id: `${agentId}:${weekTag}`,
    created_at: now.toISOString(),
  }
}

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// TEACHABLE MOMENTS (wave 159, round Y, lane Y4 — addendum §2B, gate G159-N10)
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
//
// A moment the OS can SEE (a pricing objection on a call, tours that never turn into offers, …) becomes help for the PERSON who
// lived it, in three parts and nothing else:
//   (a) their ASSIGNED mentor — an ACTIVE agent_mentor_relationships row in the same brokerage (never a guess, never a mentor
//       of someone else), reached by a link and, once the agent accepts, a check-in TASK that names the topic and carries NO
//       client detail;
//   (b) an existing Academy COURSE that has a QUIZ (the completion criterion): a published learning_modules row in the agent's
//       tenant/platform and TEAM scope whose tags name the moment. Enrollment is a learning_assignments row made when the agent
//       ACCEPTS — showing advice never enrols anyone;
//   (c) a PROVEN reusable template/playbook: a template_marketplace row the agent may see (own private, own brokerage, or
//       global) with a rating and use count that earned the word "proven".
// It also says WHY it fits and the next practical step. Nothing here awards anything: the only completion that counts is the
// one lib/academy/course-completion.ts persisted from a graded attempt, read back here — a badge for a display does not exist.
//
// SURVIVORS (CLAUDE.md §1 — extend, no second store): the moment lives on a `tasks` row (the agent's own coaching to-do; the
// [COACHING_MOMENT] JSON blob idiom lib/ai-isa/callback-task.ts already uses), enrollment on learning_assignments, the common-
// issue course DRAFT on learning_modules (status 'draft' — never published without a human, and it carries no quiz so it cannot
// even be completed until a person writes one), the receipt on withActionLedger. Owner: recruiting_manager (agent
// development — this file's header); the course decision stays with the existing education approvers; distribution rides
// campaign_orchestrator only where a template is sent; cron_manager's weekly agent-coaching cron is the trigger.
//
// PRIVACY: a client's private data NEVER travels with a moment. The plan, the agent's task and the mentor's task carry the
// topic label and the agent's own name — no contact id, no deal, no figure. A mentor reads ANY client context only through
// readMentorClientContext, which needs (1) the assigned active mentor, (2) a grant THE AGENT gave for THAT contact, unexpired and
// unrevoked, and returns a redacted card (first name + stage), never contact details.

const TEACHABLE_MOMENT_KINDS = [
  "pricing_objection", "delayed_showing", "expired_consent", "low_conversion", "missed_document", "difficult_negotiation", "seller_expectations",
] as const
export type TeachableMomentKind = (typeof TEACHABLE_MOMENT_KINDS)[number]

interface MomentSpec { label: string; terms: string[]; why: string; nextAction: string; mentorAsk: string }
const MOMENT_SPECS: Record<TeachableMomentKind, MomentSpec> = {
  pricing_objection: { label: "Handling a pricing objection", terms: ["price", "pricing", "objection", "too high", "overpriced"], why: "A conversation stalled on price. Agents who rehearse the answer before the next contact keep the conversation open.", nextAction: "Rehearse your answer to the price objection before the next contact.", mentorAsk: "pricing objections" },
  delayed_showing: { label: "Showing requests that wait too long", terms: ["showing", "tour", "scheduling", "response time", "speed to lead"], why: "A showing request waited longer than it should have. Fast, confirmed showings are where buyers decide who to trust.", nextAction: "Confirm or reschedule any showing request that is still waiting.", mentorAsk: "showing follow-through" },
  expired_consent: { label: "Contact consent that has lapsed", terms: ["consent", "tcpa", "opt-in", "opt in", "do not contact", "compliance"], why: "A contact's consent lapsed, so outreach to them is on hold. Knowing how to renew consent properly keeps the relationship and the license safe.", nextAction: "Ask the contact to renew consent through the consent form, not by text or call.", mentorAsk: "renewing consent properly" },
  low_conversion: { label: "Tours that are not turning into offers", terms: ["conversion", "offer", "tour", "buyer"], why: "Tours are happening but few turn into written offers.", nextAction: "Pick one recent tour and name the next step you asked the buyer for.", mentorAsk: "turning tours into offers" },
  missed_document: { label: "A required document slipped", terms: ["document", "paperwork", "disclosure", "checklist", "compliance"], why: "A required transaction document was missed. A repeatable document checklist prevents it.", nextAction: "Open the deal's checklist and clear the missing document today.", mentorAsk: "keeping the document checklist" },
  difficult_negotiation: { label: "A difficult negotiation", terms: ["negotiation", "negotiate", "counter", "concession", "multiple offers"], why: "A negotiation got hard. Preparation and a clear walk-away line change how it ends.", nextAction: "Write down your client's priorities and your next counter before you reply.", mentorAsk: "difficult negotiations" },
  seller_expectations: { label: "Setting seller expectations", terms: ["expectation", "seller", "list price", "market", "timeline", "pre-listing"], why: "A seller's expectations and the market are apart. Showing the evidence early is easier than resetting it later.", nextAction: "Prepare the comparable sales that show the seller where the market is.", mentorAsk: "setting seller expectations" },
}


/** PURE: which teachable moments does a call analysis hold? Grounded in the objections the caller actually voiced. */
export function momentKindsFromCallFacts(facts: { objections?: string[] | null }): TeachableMomentKind[] {
  const text = (facts.objections ?? []).map((o) => String(o ?? "").toLowerCase()).join(" | ")
  if (!text) return []
  const out: TeachableMomentKind[] = []
  if (/\b(price|pricing|too high|overpriced|expensive|asking|worth|value)\b/.test(text)) out.push("pricing_objection")
  if (/\b(zestimate|expect|thought it would|should be worth|market (?:is|has)|list(?:ing)? (?:it )?for)\b/.test(text)) out.push("seller_expectations")
  if (/\b(counter|offer|negotiat|concession|lowball|multiple offers)\b/.test(text)) out.push("difficult_negotiation")
  return out
}

/** PURE: moments an agent's weekly stats hold. Only the sample-gated, measured signal is used (never a guess). */
function momentsFromStats(stats: AgentCoachingStats): Array<{ kind: TeachableMomentKind; baseline: { metric: string; value: number | null } }> {
  const out: Array<{ kind: TeachableMomentKind; baseline: { metric: string; value: number | null } }> = []
  if (stats.tours >= MIN_SAMPLE) {
    const rate = stats.offers / stats.tours
    if (rate <= WEAK_TOUR_OFFER) out.push({ kind: "low_conversion", baseline: { metric: "tour_offer_rate", value: rate } })
  }
  return out
}

const MOMENT_TAG = "coaching_moment"
const MOMENT_SOURCE = "coaching_moment"
const MOMENT_MARK = "[COACHING_MOMENT]"
/** One moment of a kind per agent per this window — a second sighting inside it is the same moment, not a new nudge. */
const MOMENT_DEDUPE_DAYS = 14
/** A mentor grant outlives nothing: it expires on its own. */
const MENTOR_GRANT_DAYS = 14
/** A common issue = this many moments of one kind in the tenant inside the window, with no course to teach it. */
const COMMON_ISSUE_MOMENTS = 3
const COMMON_ISSUE_WINDOW_DAYS = 30
const MENTORSHIP_LINK = "/dashboard/onboarding/mentorship"
const coursePath = (id: string) => `/dashboard/academy/modules/${id}`

export interface MomentState {
  v: 1
  kind: TeachableMomentKind
  agentUserId: string
  agentId: string
  shownAt: string
  viewedAt: string | null
  decision: "accepted" | "ignored" | null
  decidedAt: string | null
  courseId: string | null
  templateId: string | null
  mentorUserId: string | null
  mentorAgentId: string | null
  mentorTaskId: string | null
  courseDraftId: string | null
  /** Where the evidence came from (agent's own record only — never shown to a mentor). */
  sourceRef: string | null
  /** Set ONLY from a persisted, graded, passing course attempt (settleMomentProgress). */
  completedAt: string | null
  baseline: { metric: string; value: number | null } | null
  outcome: { verdict: "improved" | "unchanged" | "worse" | "not_enough_data" | "not_measured"; metric: string | null; before: number | null; after: number | null; measuredAt: string } | null
  grants: Array<{ contactId: string; mentorUserId: string; grantedAt: string; expiresAt: string; revokedAt: string | null }>
}

// Wave 159 round Y review (C1): the moment's state lives in tasks.description, a column the generic task editor and any direct
// write can reach, and it decides who may read a client (grants), what counts as "Completed" and which course an accept
// enrols. So the state is SEALED: an HMAC under a purpose-bound subkey of the platform key (lib/security/secret-crypto.ts
// derivedSigningKeys), over the task row's id plus the JSON, written only here. decodeMoment returns null for a description
// that is unsealed, sealed for another row, or edited since — the moment then does not exist for any reader (fail closed).
// No key configured → nothing can be sealed (sealMoment returns null, the write refuses) and nothing verifies.
const MOMENT_SEAL_LABEL = "coaching-moment-state:v1"
const MOMENT_SEAL_MARK = "[SEAL]"
function momentSignature(key: Buffer, rowId: string, json: string): string {
  return createHmac("sha256", key).update(`${rowId}\n${json}`).digest("base64url")
}
/** The sealed description for this row's state, or null when no signing key is configured (the caller refuses the write). */
function sealMoment(rowId: string, s: MomentState): string | null {
  const [key] = derivedSigningKeys(MOMENT_SEAL_LABEL)
  if (!key || !rowId) return null
  const json = JSON.stringify(s)
  return `${MOMENT_MARK}${json}\n${MOMENT_SEAL_MARK}${momentSignature(key, rowId, json)}`
}
function decodeMoment(description: unknown, rowId: string): MomentState | null {
  const t = typeof description === "string" ? description : ""
  const i = t.indexOf(MOMENT_MARK)
  if (i < 0 || !rowId) return null
  const rest = t.slice(i + MOMENT_MARK.length)
  const cut = rest.lastIndexOf(`\n${MOMENT_SEAL_MARK}`)
  if (cut < 0) return null
  const json = rest.slice(0, cut)
  const given = Buffer.from(rest.slice(cut + 1 + MOMENT_SEAL_MARK.length).trim(), "base64url")
  const sealed = derivedSigningKeys(MOMENT_SEAL_LABEL).some((key) => {
    const want = Buffer.from(momentSignature(key, rowId, json), "base64url")
    return want.length === given.length && timingSafeEqual(want, given)
  })
  if (!sealed) return null
  try { const j = JSON.parse(json); return j && j.v === 1 && typeof j.kind === "string" && Array.isArray(j.grants) ? (j as MomentState) : null } catch { return null }
}

export interface MomentPlan {
  momentId: string
  kind: TeachableMomentKind
  label: string
  /** Why this help fits THIS agent now, one sentence per fact. */
  why: string[]
  nextAction: string
  mentor: { name: string; link: string } | null
  course: { moduleId: string; title: string; link: string; passingScore: number; questions: number; completion: string; enrolled: boolean; alreadyCompleted: boolean } | null
  template: { id: string; name: string; rating: number; uses: number } | null
  /** A draft outline made because this is a common issue with no course — for a human to complete and publish. */
  courseDraftId: string | null
  state: "shown" | "viewed" | "accepted" | "ignored" | "completed"
  clientDataShared: false
  /** WAVE 159 round Z (lane ZD3, Z21): which help LEADS, by the safe-failure ladder (coachingHelpLadder): the assigned mentor →
   *  a course with a quiz the agent has not already passed → a proven template → ASK. Never an invented resource. */
  lead: "mentor" | "course" | "template" | "ask"
  /** One sentence: why that help leads, naming what was not available. */
  leadReason: string
  /** When nothing fits: the question asked instead (null otherwise). */
  ask: string | null
  /** The facts that raised the moment — from the agent's OWN record, person-facing, never a client's detail. */
  evidence: string[]
  /** The agent's own live shares on this moment (contact ids only — the agent's own record; names are resolved by the page). */
  sharedClients: Array<{ contactId: string; expiresAt: string }>
  /** The outcome measured after completion, person-facing (null until measured). */
  outcome: string | null
}

/**
 * PURE. THE SAFE-FAILURE LADDER (wave 159 round Z, lane ZD3 — Z21). A recommendation leads with the most personal help that
 * actually exists for this agent: their ASSIGNED, active mentor; else an Academy course with a quiz they have not already
 * passed; else a proven, editable template; else it ASKS what would help — it never fills the gap with an invented resource.
 * A course the agent already passed is never the lead (the same course twice is not new help).
 */
function coachingHelpLadder(h: { kindLabel: string; mentorName: string | null; course: { title: string; alreadyCompleted: boolean } | null; templateName: string | null }): { lead: MomentPlan["lead"]; leadReason: string; ask: string | null } {
  const courseOpen = h.course && !h.course.alreadyCompleted ? h.course : null
  if (h.mentorName) return { lead: "mentor", leadReason: `${h.mentorName} is your assigned mentor, so a conversation with them comes first${courseOpen ? `; "${courseOpen.title}" backs it up` : h.templateName ? `; "${h.templateName}" backs it up` : ""}.`, ask: null }
  if (courseOpen) return { lead: "course", leadReason: `No mentor is assigned to you, so the course "${courseOpen.title}" leads.`, ask: null }
  if (h.templateName) return { lead: "template", leadReason: h.course?.alreadyCompleted ? `You already passed "${h.course.title}" and no mentor is assigned, so the proven template "${h.templateName}" leads.` : `No mentor is assigned and no course with a quiz teaches this yet, so the proven template "${h.templateName}" leads.`, ask: null }
  return {
    lead: "ask",
    leadReason: h.course?.alreadyCompleted ? `You already passed "${h.course.title}", no mentor is assigned and no proven template fits, so we are asking rather than repeating it.` : "No mentor is assigned, and nothing in your Academy or template library teaches this yet.",
    ask: `What would help most with ${h.kindLabel.toLowerCase()}: a mentor, a short course, or a template? Tell your broker, and it will be routed to the person who builds it.`,
  }
}

/** Where a moment's evidence came from, in words (the source id itself is never shown). */
const MOMENT_SOURCE_LABEL: Record<TeachableMomentKind, string> = {
  pricing_objection: "a call you had", seller_expectations: "a call you had", difficult_negotiation: "a call you had",
  delayed_showing: "a showing on your calendar", missed_document: "a deal's document checklist", expired_consent: "a contact's consent record",
  low_conversion: "your tours and offers",
}

type MomentRow = { id: string; description: string | null; status: string | null; created_at?: string | null }

async function userName(svc: Svc, userId: string): Promise<string> {
  const { data } = await svc.from("users").select("first_name, last_name").eq("id", userId).maybeSingle()
  const u = data as { first_name?: string | null; last_name?: string | null } | null
  return [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() || "Your teammate"
}

/** The assigned, ACTIVE mentor of this agent, same brokerage — or null. */
async function assignedMentor(svc: Svc, brokerageId: string, menteeAgentId: string, now: Date): Promise<{ agentId: string; userId: string; name: string } | null> {
  const { data: rels, error } = await svc.from("agent_mentor_relationships").select("mentor_agent_id, status, end_date").eq("brokerage_id", brokerageId).eq("mentee_agent_id", menteeAgentId).eq("status", "active")
  if (error) { console.error(`[agent-coaching] mentor relationship read refused — no mentor offered: ${error.message}`); return null }
  const live = ((rels ?? []) as Array<{ mentor_agent_id: string; end_date: string | null }>).find((r) => !r.end_date || Date.parse(r.end_date) > now.getTime())
  if (!live) return null
  const { data: ag, error: agErr } = await svc.from("agents").select("id, user_id, brokerage_id").eq("id", live.mentor_agent_id).maybeSingle()
  const a = ag as { id: string; user_id: string | null; brokerage_id: string | null } | null
  if (agErr || !a?.user_id || a.brokerage_id !== brokerageId) return null
  return { agentId: a.id, userId: a.user_id, name: await userName(svc, a.user_id) }
}

/** An existing, published, QUIZ-BEARING course in the agent's tenant/platform and TEAM scope whose tags name the moment. */
async function matchCourse(svc: Svc, brokerageId: string, userId: string, agentId: string, kind: TeachableMomentKind): Promise<{ id: string; title: string; passingScore: number; questions: number } | null> {
  return matchCourseByTerms(svc, brokerageId, userId, agentId, `moment:${kind}`, MOMENT_SPECS[kind].terms)
}
/** The one course matcher, by an exact gap tag (worth 10) and its words (1 each) — a moment's (matchCourse) or a stalled leak's. */
async function matchCourseByTerms(svc: Svc, brokerageId: string, userId: string, agentId: string, gapTag: string, terms: readonly string[]): Promise<{ id: string; title: string; passingScore: number; questions: number } | null> {
  const { data, error } = await svc.from("learning_modules").select("id, brokerage_id, team_id, title, summary, gap_tags, stage_tags, audience_roles, status, quiz_questions, display_priority").eq("status", "published").or(`brokerage_id.eq.${brokerageId},brokerage_id.is.null`).limit(300)
  if (error) { console.error(`[agent-coaching] course catalog read refused — no course offered: ${error.message}`); return null }
  const { parseQuizQuestions, resolveCoursePassingScore } = await import("@/lib/academy/quiz")
  const { resolveUserTeam, rowInTeamScope } = await import("@/lib/kernel/resolve-user-team")
  const team = await resolveUserTeam(svc as never, userId, agentId)
  let best: { id: string; title: string; passingScore: number; questions: number; score: number } | null = null
  for (const m of (data ?? []) as Array<{ id: string; team_id: string | null; title: string | null; summary: string | null; gap_tags: string[] | null; stage_tags: string[] | null; audience_roles: string[] | null; quiz_questions: unknown; display_priority: number | null }>) {
    if (!rowInTeamScope(m.team_id, team.teamId)) continue
    const roles = m.audience_roles ?? []
    if (roles.length > 0 && !roles.includes("agent")) continue
    const qs = parseQuizQuestions(m.quiz_questions)
    if (qs.length === 0) continue // no quiz = no completion criterion = not a course we can promise
    const hay = `${m.title ?? ""} ${m.summary ?? ""} ${(m.gap_tags ?? []).join(" ")} ${(m.stage_tags ?? []).join(" ")}`.toLowerCase()
    const score = ((m.gap_tags ?? []).includes(gapTag) ? 10 : 0) + terms.filter((t) => hay.includes(t)).length
    if (score <= 0) continue
    if (!best || score > best.score || (score === best.score && m.id < best.id)) best = { id: m.id, title: m.title ?? "Course", passingScore: resolveCoursePassingScore(m as never), questions: qs.length, score }
  }
  return best
}

/** A PROVEN, reusable template the agent may see: rated, used, not withdrawn, and in a visibility the agent is entitled to. */
async function matchTemplate(svc: Svc, brokerageId: string, userId: string, kind: TeachableMomentKind): Promise<{ id: string; name: string; rating: number; uses: number } | null> {
  const spec = MOMENT_SPECS[kind]
  // Wave 159 round Y review (C12): this read had no tenant filter and no order, took 300 rows of the WHOLE library and filtered by
  // entitlement in memory, so on a library of more than 300 templates the agent's own entitled ones could fall outside the 300
  // and "no template" was reported. Entitlement is now the query: one flat, deterministic read per visibility class (global;
  // this brokerage's brokerage_only; this agent's own private), each already limited to the PROVEN bar (rating >= 4, used >= 3)
  // and ordered best-first, so the 300 cap only ever trims the weakest proven rows. The in-memory entitlement check below stays as
  // the second line. ANY refused read refuses the whole match — "could not read" is never "no template".
  const cols = "id, template_name, template_type, rating, usage_count, visibility, brokerage_id, author_user_id, metadata"
  const proven = (q: any) => q.gte("rating", 4).gte("usage_count", 3).order("rating", { ascending: false }).order("usage_count", { ascending: false }).order("id", { ascending: true }).limit(300)
  const [globalRead, tenantRead, ownRead] = await Promise.all([
    proven(svc.from("template_marketplace").select(cols).eq("visibility", "global")),
    proven(svc.from("template_marketplace").select(cols).eq("visibility", "brokerage_only").eq("brokerage_id", brokerageId)),
    proven(svc.from("template_marketplace").select(cols).eq("visibility", "private").eq("brokerage_id", brokerageId).eq("author_user_id", userId)),
  ])
  const refused = [globalRead, tenantRead, ownRead].find((r) => r.error)
  if (refused?.error) { console.error(`[agent-coaching] template library read refused — no template offered: ${refused.error.message}`); return null }
  const data = [...(globalRead.data ?? []), ...(tenantRead.data ?? []), ...(ownRead.data ?? [])]
  let best: { id: string; name: string; rating: number; uses: number } | null = null
  for (const t of (data ?? []) as Array<{ id: string; template_name: string | null; template_type: string | null; rating: number | null; usage_count: number | null; visibility: string | null; brokerage_id: string | null; author_user_id: string | null; metadata: Record<string, unknown> | null }>) {
    const entitled = t.visibility === "global" || (t.visibility === "brokerage_only" && t.brokerage_id === brokerageId) || (t.visibility === "private" && t.author_user_id === userId && t.brokerage_id === brokerageId)
    if (!entitled) continue
    if (t.metadata && (t.metadata as { do_not_reuse?: unknown }).do_not_reuse === true) continue
    const tagged = Array.isArray((t.metadata as { moment_kinds?: unknown } | null)?.moment_kinds) && ((t.metadata as { moment_kinds: string[] }).moment_kinds).includes(kind)
    const hay = `${t.template_name ?? ""} ${t.template_type ?? ""}`.toLowerCase()
    if (!tagged && !spec.terms.some((w) => hay.includes(w))) continue
    const rating = Number(t.rating ?? 0), uses = Number(t.usage_count ?? 0)
    if (!(rating >= 4 && uses >= 3)) continue // "proven" = rated well AND used by others
    if (!best || rating > best.rating || (rating === best.rating && uses > best.uses)) best = { id: t.id, name: t.template_name ?? "Template", rating, uses }
  }
  return best
}

/** WAVE 159 round Z (ZRB, the ZD3 carry): the read's error is READ — it was dropped, so a refused read answered "not enrolled,
 *  not completed" and the callers acted on it (offered a course already passed, enrolled again, settled nothing without saying
 *  why). A refusal is `error` with every flag false; each caller says what it could not do. */
async function moduleCompletion(svc: Svc, userId: string, moduleId: string): Promise<{ enrolled: boolean; completed: boolean; passing: boolean; error?: string }> {
  const { data, error } = await svc.from("learning_assignments").select("status, completed_at, quiz_score, module_id").eq("module_id", moduleId).eq("agent_user_id", userId).maybeSingle()
  if (error) return { enrolled: false, completed: false, passing: false, error: error.message ?? "refused" }
  const a = data as { status?: string | null; completed_at?: string | null; quiz_score?: number | null } | null
  if (!a) return { enrolled: false, completed: false, passing: false }
  return { enrolled: a.status !== "dismissed" && a.status !== "superseded", completed: a.status === "completed" && !!a.completed_at, passing: a.status === "completed" && !!a.completed_at && typeof a.quiz_score === "number" }
}

function planFromState(row: MomentRow, s: MomentState, extra: { mentorName: string | null; courseTitle: string | null; coursePassing: number; courseQuestions: number; enrolled: boolean; completed: boolean; completionUnread?: boolean; templateName: string | null; templateRating: number; templateUses: number }): MomentPlan {
  const spec = MOMENT_SPECS[s.kind]
  const why = [spec.why]
  if (extra.courseTitle) why.push(`"${extra.courseTitle}" is in your Academy and ends with a ${extra.courseQuestions}-question quiz (pass mark ${extra.coursePassing}).`)
  if (extra.mentorName) why.push(`${extra.mentorName} is your assigned mentor.`)
  if (extra.templateName) why.push(`"${extra.templateName}" is rated ${extra.templateRating.toFixed(1)} and used ${extra.templateUses} times.`)
  const ladder = coachingHelpLadder({ kindLabel: spec.label, mentorName: extra.mentorName, course: s.courseId && extra.courseTitle ? { title: extra.courseTitle, alreadyCompleted: extra.completed } : null, templateName: s.templateId ? extra.templateName : null })
  const evidence: string[] = []
  if (s.baseline && s.baseline.value != null) {
    const om = OUTCOME_METRICS[s.baseline.metric]
    if (om) evidence.push(`${om.label} was ${om.format(s.baseline.value)} when this was raised.`)
  }
  evidence.push(`Raised from ${MOMENT_SOURCE_LABEL[s.kind]}. It stays on your own record and is not shared with anyone.`)
  if (extra.completionUnread) evidence.push("Whether you are already enrolled in this course, or have finished it, could not be checked just now.")
  const now = Date.now()
  const sharedClients = s.grants.filter((g) => !g.revokedAt && Date.parse(g.expiresAt) > now).map((g) => ({ contactId: g.contactId, expiresAt: g.expiresAt }))
  const outcome = s.outcome ? describeMomentOutcome(s.outcome) : null
  return {
    lead: ladder.lead, leadReason: ladder.leadReason, ask: ladder.ask, evidence, sharedClients, outcome,
    momentId: row.id, kind: s.kind, label: spec.label, why, nextAction: spec.nextAction,
    mentor: extra.mentorName ? { name: extra.mentorName, link: MENTORSHIP_LINK } : null,
    course: s.courseId && extra.courseTitle ? { moduleId: s.courseId, title: extra.courseTitle, link: coursePath(s.courseId), passingScore: extra.coursePassing, questions: extra.courseQuestions, completion: `Complete the lesson, then pass the quiz (${extra.coursePassing}% or better). Viewing it does not complete it.`, enrolled: extra.enrolled, alreadyCompleted: extra.completed } : null,
    template: s.templateId && extra.templateName ? { id: s.templateId, name: extra.templateName, rating: extra.templateRating, uses: extra.templateUses } : null,
    courseDraftId: s.courseDraftId,
    state: s.completedAt ? "completed" : s.decision === "ignored" ? "ignored" : s.decision === "accepted" ? "accepted" : s.viewedAt ? "viewed" : "shown",
    clientDataShared: false,
  }
}

async function loadMoment(svc: Svc, brokerageId: string, momentId: string): Promise<{ row: MomentRow; s: MomentState } | null> {
  const { data, error } = await svc.from("tasks").select("id, description, status, created_at").eq("id", momentId).eq("brokerage_id", brokerageId).eq("source", MOMENT_SOURCE).maybeSingle()
  if (error || !data) return null
  const s = decodeMoment((data as MomentRow).description, momentId)
  return s ? { row: data as MomentRow, s } : null
}

/**
 * Persist the moment's state, sealed for this row. `expectedDescription` is a compare-and-set (wave 159 round Y review, C13): the
 * write lands only while the stored description is still exactly what the caller read, so two concurrent writers cannot both win.
 * False = not saved (a refusal, no sealing key, or the row changed under the caller); the caller decides what that means.
 */
async function saveMoment(svc: Svc, brokerageId: string, momentId: string, s: MomentState, status?: string, expectedDescription?: string): Promise<boolean> {
  const sealed = sealMoment(momentId, s)
  if (!sealed) { console.error(`[agent-coaching] moment ${momentId} NOT saved: no signing key is configured to seal it`); return false }
  const patch: Record<string, unknown> = { description: sealed, updated_at: new Date().toISOString() }
  if (status) patch.status = status
  let q = svc.from("tasks").update(patch).eq("id", momentId).eq("brokerage_id", brokerageId).eq("source", MOMENT_SOURCE)
  if (expectedDescription !== undefined) q = q.eq("description", expectedDescription)
  const { data, error } = await q.select("id")
  if (error) { console.error(`[agent-coaching] moment ${momentId} NOT saved: ${error.message}`); return false }
  return !!data && data.length > 0
}

async function planOf(svc: Svc, row: MomentRow, s: MomentState): Promise<MomentPlan> {
  let courseTitle: string | null = null, coursePassing = 0, courseQuestions = 0, enrolled = false, completed = false, completionUnread = false
  if (s.courseId) {
    const { data } = await svc.from("learning_modules").select("title, quiz_questions").eq("id", s.courseId).maybeSingle()
    const { parseQuizQuestions, resolveCoursePassingScore } = await import("@/lib/academy/quiz")
    const m = data as { title?: string | null; quiz_questions?: unknown } | null
    courseTitle = m?.title ?? null; courseQuestions = parseQuizQuestions(m?.quiz_questions).length; coursePassing = resolveCoursePassingScore(m as never)
    const c = await moduleCompletion(svc, s.agentUserId, s.courseId); enrolled = c.enrolled; completed = c.completed; completionUnread = !!c.error
  }
  let templateName: string | null = null, templateRating = 0, templateUses = 0
  if (s.templateId) {
    const { data } = await svc.from("template_marketplace").select("template_name, rating, usage_count").eq("id", s.templateId).maybeSingle()
    const t = data as { template_name?: string | null; rating?: number | null; usage_count?: number | null } | null
    templateName = t?.template_name ?? null; templateRating = Number(t?.rating ?? 0); templateUses = Number(t?.usage_count ?? 0)
  }
  const mentorName = s.mentorUserId ? await userName(svc, s.mentorUserId) : null
  return planFromState(row, s, { mentorName, courseTitle, coursePassing, courseQuestions, enrolled, completed, completionUnread, templateName, templateRating, templateUses })
}

/**
 * A COMMON ISSUE WITH NO COURSE → the arbiter DRAFTS a course OUTLINE for review. Never published, never assigned: status
 * 'draft', no quiz (so it cannot even be completed until a person writes one), authored by nobody (a system draft), idempotent
 * per (tenant, moment kind). The education approvers' existing screens take it from there.
 */
async function draftCourseOutlineForCommonMoment(svc: Svc, brokerageId: string, kind: TeachableMomentKind, now: Date): Promise<string | null> {
  const gapTag = `moment:${kind}`
  const { data: existing } = await svc.from("learning_modules").select("id").eq("brokerage_id", brokerageId).contains("gap_tags", [gapTag]).limit(1).maybeSingle()
  if (existing) return (existing as { id: string }).id
  const spec = MOMENT_SPECS[kind]
  const body = [
    `# ${spec.label} — course outline (DRAFT for review)`, "",
    `_Drafted ${now.toISOString().slice(0, 10)} because this keeps coming up on your team and there is no course for it. Nothing here is published or assigned; a reviewer completes it first._`, "",
    "## What the agent should be able to do", `- ${spec.nextAction}`, "",
    "## Lessons to write", "1. What is happening and why it matters", "2. A worked example from your own market", "3. The words to use, and the words to avoid", "4. A practice exercise", "",
    "## Quiz", "_Write at least two questions with a marked correct answer before this can be published._",
  ].join("\n")
  const { data, error } = await svc.from("learning_modules").insert({ brokerage_id: brokerageId, title: `${spec.label} (outline)`, summary: spec.why, body, status: "draft", is_ai_generated: false, gap_tags: [gapTag], audience_roles: ["agent"], required: false }).select("id").single()
  if (error || !data) { console.error(`[agent-coaching] course outline NOT drafted: ${error?.message ?? "no row"}`); return null }
  return (data as { id: string }).id
}

export interface RouteMomentInput {
  brokerageId: string
  agentUserId: string
  kind: TeachableMomentKind
  /** The agent's own evidence pointer (a call analysis id…). Stored on the agent's own moment only. */
  sourceRef?: string | null
  baseline?: { metric: string; value: number | null } | null
  now?: Date
}
export type RouteMomentResult = { ok: true; plan: MomentPlan; deduped: boolean } | { ok: false; error: string }

/**
 * THE DOOR a detector calls when it sees a teachable moment. Resolves the agent, matches the three kinds of help, writes the
 * agent's moment (idempotent per agent + kind inside MOMENT_DEDUPE_DAYS), drafts a course outline when a common issue has no
 * course, and leaves a receipt. No client data in, none out. A detector that cannot resolve the agent routes nothing.
 */
export async function routeTeachableMoment(svc: Svc, input: RouteMomentInput): Promise<RouteMomentResult> {
  const now = input.now ?? new Date()
  if (!(TEACHABLE_MOMENT_KINDS as readonly string[]).includes(input.kind)) return { ok: false, error: "That is not a coaching moment this system teaches." }
  if (!input.brokerageId || !input.agentUserId) return { ok: false, error: "A moment needs a tenant and an agent." }
  const { data: ag, error: agErr } = await svc.from("agents").select("id, user_id, brokerage_id").eq("user_id", input.agentUserId).eq("brokerage_id", input.brokerageId).maybeSingle()
  const agent = ag as { id: string } | null
  if (agErr || !agent) return { ok: false, error: "That person is not an agent in this brokerage, so no coaching moment was created." }

  const since = new Date(now.getTime() - MOMENT_DEDUPE_DAYS * 86_400_000).toISOString()
  const { data: recent, error: recentErr } = await svc.from("tasks").select("id, description, status, created_at").eq("brokerage_id", input.brokerageId).eq("source", MOMENT_SOURCE).eq("assigned_to_agent_id", agent.id).contains("tags", [input.kind]).gte("created_at", since).limit(1)
  // "Could not check" is never "none yet": a second nudge in a week is the harm, so an unreadable check routes nothing.
  if (recentErr) return { ok: false, error: "Recent coaching could not be checked, so nothing new was created." }
  const prior = ((recent ?? []) as MomentRow[])[0]
  if (prior) { const ps = decodeMoment(prior.description, prior.id); if (ps) return { ok: true, plan: await planOf(svc, prior, ps), deduped: true } }

  const [mentor, course, template] = await Promise.all([
    assignedMentor(svc, input.brokerageId, agent.id, now),
    matchCourse(svc, input.brokerageId, input.agentUserId, agent.id, input.kind),
    matchTemplate(svc, input.brokerageId, input.agentUserId, input.kind),
  ])

  let courseDraftId: string | null = null
  if (!course) {
    const { data: seen, error: seenErr } = await svc.from("tasks").select("id").eq("brokerage_id", input.brokerageId).eq("source", MOMENT_SOURCE).contains("tags", [input.kind]).gte("created_at", new Date(now.getTime() - COMMON_ISSUE_WINDOW_DAYS * 86_400_000).toISOString()).limit(COMMON_ISSUE_MOMENTS)
    // This sighting counts too: it is not written yet. A refused count is "could not tell", never "not common" nor "common".
    if (seenErr) console.error(`[agent-coaching] common-issue count refused — no outline drafted: ${seenErr.message}`)
    else if ((seen ?? []).length + 1 >= COMMON_ISSUE_MOMENTS) courseDraftId = await draftCourseOutlineForCommonMoment(svc, input.brokerageId, input.kind, now)
  }

  const state: MomentState = {
    v: 1, kind: input.kind, agentUserId: input.agentUserId, agentId: agent.id, shownAt: now.toISOString(), viewedAt: null, decision: null, decidedAt: null,
    courseId: course?.id ?? null, templateId: template?.id ?? null, mentorUserId: mentor?.userId ?? null, mentorAgentId: mentor?.agentId ?? null, mentorTaskId: null,
    courseDraftId, sourceRef: input.sourceRef ?? null, completedAt: null, baseline: input.baseline ?? null, outcome: null, grants: [],
  }
  // The row id is chosen here so the state can be sealed FOR this row before it is inserted (see sealMoment).
  const momentRowId = randomUUID()
  const sealedState = sealMoment(momentRowId, state)
  if (!sealedState) return { ok: false, error: "The coaching moment could not be saved (no signing key is configured), so nothing was created." }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const key = `coaching-moment:${input.agentUserId}:${input.kind}:${isoWeekTag(now)}`
  const written = await withActionLedger<{ ok: boolean; id?: string; error?: string }>(
    {
      brokerageId: input.brokerageId, action: "coaching.moment.route", actor: { type: "system", userId: null }, subject: { type: "agent", id: agent.id },
      riskClass: "LOW_RISK_WRITE", systemSource: "agent_coaching", idempotencyKey: key,
      detail: { kind: input.kind, course: !!course, mentor: !!mentor, template: !!template, course_draft: !!courseDraftId },
    },
    async () => {
      const { data, error } = await svc.from("tasks").insert({
        id: momentRowId, brokerage_id: input.brokerageId, assigned_to_agent_id: agent.id, assignee_type: "agent", auto_generated: true, source: MOMENT_SOURCE,
        title: `Coaching: ${MOMENT_SPECS[input.kind].label}`, tags: [MOMENT_TAG, input.kind], status: "pending", description: sealedState,
      }).select("id").single()
      return error || !data ? { ok: false, error: error?.message ?? "not saved" } : { ok: true, id: (data as { id: string }).id }
    },
    {
      settle: (r) => r.ok ? { status: "executed", outcome: "moment_shown", providerRef: r.id ?? null } : { status: "failed", outcome: "not_saved", error: r.error ?? "the moment was not saved" },
      replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `the action ledger refused it (${claim.error})` : `an earlier attempt is on record (${claim.kind})` }),
    },
    { client: svc as never },
  )
  if (!written.ok || !written.id) return { ok: false, error: written.error ?? "The coaching moment was not saved." }
  return { ok: true, plan: await planOf(svc, { id: written.id, description: sealedState, status: "pending" }, state), deduped: false }
}

export type MomentFeedbackEvent = "viewed" | "accepted" | "ignored"
export type MomentFeedbackResult = { ok: true; plan: MomentPlan } | { ok: false; error: string }

/**
 * The agent's feedback on a moment: VIEWED → ACCEPTED | IGNORED. Only the agent the moment belongs to may give it (tenant from
 * the session, agent resolved from it). ACCEPT enrols them in the matched course and asks their mentor for a check-in — the
 * mentor's task names the topic and the agent, never a client. IGNORE closes it and asks nobody. Neither awards anything.
 */
export async function recordMomentFeedback(svc: Svc, input: { brokerageId: string; userId: string; momentId: string; event: MomentFeedbackEvent; now?: Date }): Promise<MomentFeedbackResult> {
  const now = input.now ?? new Date()
  const m = await loadMoment(svc, input.brokerageId, input.momentId)
  if (!m || m.s.agentUserId !== input.userId) return { ok: false, error: "Coaching moment not found." }
  const { row, s } = m
  const iso = now.toISOString()
  if (input.event === "viewed") {
    if (!s.viewedAt) { s.viewedAt = iso; if (!(await saveMoment(svc, input.brokerageId, row.id, s))) return { ok: false, error: "Your view was not saved." } }
    return { ok: true, plan: await planOf(svc, row, s) }
  }
  // Wave 159 round Y review (C13): accepting used to insert the mentor check-in task BEFORE the moment recorded mentorTaskId, with no
  // compare-and-set, so a retry or two concurrent accepts each created a task. The decision is now CLAIMED first with a
  // compare-and-set on the stored description (only one accept wins; the loser returns the winner's plan and does nothing), and the
  // check-in task is looked up by its moment tag before one is created. A claim whose enrolment then fails is put back so the
  // agent can retry; a claimed accept whose check-in task was not saved is resumed by the next accept (idempotent).
  const resume = s.decision === "accepted" && input.event === "accepted" && !!s.mentorAgentId && !s.mentorTaskId
  if (s.decision && !resume) return { ok: true, plan: await planOf(svc, row, s) } // a decision is once-only
  if (input.event === "ignored") {
    s.decision = "ignored"; s.decidedAt = iso; if (!s.viewedAt) s.viewedAt = iso
    if (!(await saveMoment(svc, input.brokerageId, row.id, s, "cancelled", row.description ?? undefined))) return { ok: false, error: "Your choice was not saved." }
    return { ok: true, plan: await planOf(svc, row, s) }
  }
  // accepted — claim, enrol (once), then ask the assigned mentor (once)
  let current = row.description ?? ""
  if (!resume) {
    const before: MomentState = { ...s, grants: [...s.grants] }
    s.decision = "accepted"; s.decidedAt = iso; if (!s.viewedAt) s.viewedAt = iso
    if (!(await saveMoment(svc, input.brokerageId, row.id, s, undefined, current))) {
      const again = await loadMoment(svc, input.brokerageId, row.id)
      if (again?.s.decision) return { ok: true, plan: await planOf(svc, again.row, again.s) } // another accept won the claim
      return { ok: false, error: "Your choice was not saved." }
    }
    current = sealMoment(row.id, s) ?? ""
    if (s.courseId) {
      const c = await moduleCompletion(svc, s.agentUserId, s.courseId)
      if (c.error) {
        await saveMoment(svc, input.brokerageId, row.id, before, undefined, current) // put the claim back: the agent may retry
        return { ok: false, error: "Your Academy enrolment could not be checked, so you were not enrolled. Try again shortly." }
      }
      if (!c.enrolled && !c.completed) {
        const { data: had, error: hadErr } = await svc.from("learning_assignments").select("id").eq("module_id", s.courseId).eq("agent_user_id", s.agentUserId).maybeSingle()
        if (hadErr) {
          await saveMoment(svc, input.brokerageId, row.id, before, undefined, current) // put the claim back: the agent may retry
          return { ok: false, error: "Your Academy enrolment could not be checked, so you were not enrolled. Try again shortly." }
        }
        const res = had
          ? await svc.from("learning_assignments").update({ status: "open", dismissed_at: null }).eq("id", (had as { id: string }).id).eq("brokerage_id", input.brokerageId).select("id")
          : await svc.from("learning_assignments").insert({ brokerage_id: input.brokerageId, module_id: s.courseId, agent_user_id: s.agentUserId, signal_source: MOMENT_SOURCE, status: "open", signal_metadata: { coaching_moment_id: row.id, kind: s.kind } }).select("id")
        if (res.error) {
          await saveMoment(svc, input.brokerageId, row.id, before, undefined, current) // put the claim back: the agent may retry
          return { ok: false, error: `You could not be enrolled: ${res.error.message}` }
        }
      }
    }
  }
  if (s.mentorAgentId && !s.mentorTaskId) {
    const tag = `moment:${row.id}`
    const { data: existing, error: exErr } = await svc.from("tasks").select("id").eq("brokerage_id", input.brokerageId).eq("source", "coaching_mentor_checkin").contains("tags", [tag]).limit(1)
    if (exErr) console.error(`[agent-coaching] mentor check-in lookup refused — no second task created: ${exErr.message}`)
    else if ((existing ?? []).length > 0) s.mentorTaskId = String((existing as Array<{ id: string }>)[0].id)
    else {
      const me = await userName(svc, s.agentUserId)
      const { data: t, error: tErr } = await svc.from("tasks").insert({
        brokerage_id: input.brokerageId, assigned_to_agent_id: s.mentorAgentId, created_by_agent_id: s.agentId, assignee_type: "agent", auto_generated: true, source: "coaching_mentor_checkin",
        title: `Check in with ${me} about ${MOMENT_SPECS[s.kind].mentorAsk}`, tags: ["coaching_mentor_checkin", s.kind, tag], status: "pending",
        description: `${me} accepted a coaching suggestion on ${MOMENT_SPECS[s.kind].mentorAsk}. No client information is attached. Book time from ${MENTORSHIP_LINK}; ${me} can share a specific client record with you if it helps.`,
      }).select("id").single()
      if (tErr || !t) console.error(`[agent-coaching] mentor check-in task NOT created: ${tErr?.message ?? "no row"}`)
      else s.mentorTaskId = (t as { id: string }).id
    }
    if (s.mentorTaskId) {
      if (!(await saveMoment(svc, input.brokerageId, row.id, s, undefined, current))) {
        // The row moved under us (a grant was saved meanwhile): merge the task id onto the fresh state, never over it.
        const fresh = await loadMoment(svc, input.brokerageId, row.id)
        if (fresh && !fresh.s.mentorTaskId) { fresh.s.mentorTaskId = s.mentorTaskId; await saveMoment(svc, input.brokerageId, row.id, fresh.s, undefined, fresh.row.description ?? undefined) }
      }
    }
  }
  const final = await loadMoment(svc, input.brokerageId, row.id)
  return { ok: true, plan: await planOf(svc, row, final?.s ?? s) }
}

/**
 * Settle a moment's progress from PERSISTED evidence only: completion is read from the learning_assignments row a graded, passing
 * attempt wrote (status completed + completed_at + a quiz score). A claim from the browser, a view, or an enrolment never
 * completes anything.
 */
async function settleMomentProgress(svc: Svc, input: { brokerageId: string; momentId: string; now?: Date }): Promise<{ completed: boolean; plan: MomentPlan | null }> {
  const m = await loadMoment(svc, input.brokerageId, input.momentId)
  if (!m) return { completed: false, plan: null }
  const { row, s } = m
  if (!s.completedAt && s.courseId) {
    const c = await moduleCompletion(svc, s.agentUserId, s.courseId)
    if (c.error) console.error(`[agent-coaching] moment ${row.id} not settled: the course completion could not be read (${c.error})`)
    else if (c.passing) {
      s.completedAt = (input.now ?? new Date()).toISOString()
      await saveMoment(svc, input.brokerageId, row.id, s, "completed")
    }
  }
  return { completed: !!s.completedAt, plan: await planOf(svc, row, s) }
}

/**
 * THE NEXT BUSINESS OUTCOME. After the agent has completed the course and OUTCOME_DELAY_DAYS have passed, compare the metric the
 * moment was raised on with today's. Only a measured, sample-gated metric earns a verdict; a kind with no wired metric says
 * "not measured" — it is never reported as improved.
 *
 * WAVE 159 round Z (lane ZD3, P14): BEYOND TOUR-TO-OFFER. The metric is looked up in OUTCOME_METRICS — the brief's own stats
 * (tour to offer, no-show rate, cold and fatigued contacts, deal health, training completion) and the three evidence detectors'
 * own counts (showings past their time with no feedback, overdue documents, lapsed consent — the count for THIS agent when the
 * moment was raised, against the count the same detector reads today). A detector that could not read today is "not enough
 * data", never "improved". The pricing / expectations / negotiation moments a call raises still have no metric: "not measured".
 */
const OUTCOME_DELAY_DAYS = 14
type EvidenceCounts = { counts: ReadonlyMap<string, number>; readKinds: ReadonlySet<string> }
interface OutcomeMetric { label: string; worse: "higher" | "lower"; tolerance: number; format: (v: number) => string; read: (stats: AgentCoachingStats | null, ev: EvidenceCounts | null, agentUserId: string) => number | null }
const evidenceCount = (kind: TeachableMomentKind) => (_s: AgentCoachingStats | null, ev: EvidenceCounts | null, agentUserId: string) =>
  ev && ev.readKinds.has(kind) ? (ev.counts.get(`${agentUserId}:${kind}`) ?? 0) : null
const OUTCOME_METRICS: Record<string, OutcomeMetric> = {
  tour_offer_rate: { label: "Tour to offer", worse: "lower", tolerance: 0.05, format: pct, read: (st) => (st && st.tours >= MIN_SAMPLE ? st.offers / st.tours : null) },
  noshow_rate: { label: "No-show rate", worse: "higher", tolerance: 0.05, format: pct, read: (st) => (st && st.appointments >= MIN_SAMPLE ? st.noShows / st.appointments : null) },
  stale_contacts: { label: "Cold contacts", worse: "higher", tolerance: 1, format: String, read: (st) => (st ? st.staleContacts : null) },
  fatigued_contacts: { label: "Fatigued contacts", worse: "higher", tolerance: 1, format: String, read: (st) => (st ? st.fatiguedContacts ?? null : null) },
  avg_health: { label: "Average deal health", worse: "lower", tolerance: 5, format: (v) => `${v}/100`, read: (st) => (st && st.activeDeals > 0 ? st.avgHealthScore : null) },
  education_pct: { label: "Assigned training complete", worse: "lower", tolerance: 5, format: (v) => `${v}%`, read: (st) => (st && st.lessonsAssigned > 0 ? st.educationCompletionPct : null) },
  open_delayed_showing: { label: "Showings past their time with no feedback", worse: "higher", tolerance: 0, format: String, read: evidenceCount("delayed_showing") },
  open_missed_document: { label: "Overdue deal documents", worse: "higher", tolerance: 0, format: String, read: evidenceCount("missed_document") },
  open_expired_consent: { label: "Worked contacts whose consent lapsed", worse: "higher", tolerance: 0, format: String, read: evidenceCount("expired_consent") },
}
/** The metrics a moment can be measured on.
 *  @proofSeam test:wave159-zd3 (Z21) asserts a moment can be measured beyond tour-to-offer — no-shows, a cold book and the three detectors; the module itself reads OUTCOME_METRICS directly. */
export const MOMENT_OUTCOME_METRICS: readonly string[] = Object.keys(OUTCOME_METRICS)

/** PURE. The outcome verdict for one metric. */
function outcomeVerdict(m: OutcomeMetric, before: number, after: number): "improved" | "unchanged" | "worse" {
  const better = m.worse === "higher" ? before - after : after - before
  return better > m.tolerance ? "improved" : better < -m.tolerance ? "worse" : "unchanged"
}
function describeMomentOutcome(o: NonNullable<MomentState["outcome"]>): string {
  const m = o.metric ? OUTCOME_METRICS[o.metric] : undefined
  if (o.verdict === "not_measured" || !m) return "Not measured: this kind of moment has no metric to compare yet."
  if (o.verdict === "not_enough_data" || o.after == null || o.before == null) return `${m.label}: not enough data to compare yet.`
  return `${m.label}: ${m.format(o.before)} before, ${m.format(o.after)} after (${o.verdict}).`
}

async function measureMomentOutcome(svc: Svc, input: { brokerageId: string; momentId: string; stats: AgentCoachingStats | null; evidence?: EvidenceCounts | null; now?: Date }): Promise<{ measured: boolean }> {
  const now = input.now ?? new Date()
  const m = await loadMoment(svc, input.brokerageId, input.momentId)
  if (!m || !m.s.completedAt || m.s.outcome) return { measured: false }
  if (now.getTime() - Date.parse(m.s.completedAt) < OUTCOME_DELAY_DAYS * 86_400_000) return { measured: false }
  const { row, s } = m
  let outcome: NonNullable<MomentState["outcome"]>
  const metric = s.baseline?.metric ? OUTCOME_METRICS[s.baseline.metric] : undefined
  if (metric && s.baseline && s.baseline.value != null) {
    const after = metric.read(input.stats, input.evidence ?? null, s.agentUserId)
    outcome = after === null
      ? { verdict: "not_enough_data", metric: s.baseline.metric, before: s.baseline.value, after: null, measuredAt: now.toISOString() }
      : { verdict: outcomeVerdict(metric, s.baseline.value, after), metric: s.baseline.metric, before: s.baseline.value, after, measuredAt: now.toISOString() }
  } else if (metric && s.baseline) {
    outcome = { verdict: "not_enough_data", metric: s.baseline.metric, before: s.baseline.value, after: null, measuredAt: now.toISOString() }
  } else {
    outcome = { verdict: "not_measured", metric: null, before: null, after: null, measuredAt: now.toISOString() }
  }
  s.outcome = outcome
  return { measured: await saveMoment(svc, input.brokerageId, row.id, s, undefined, row.description ?? undefined) }
}

/** The agent's own moments, newest first (their own record — tenant and agent from the session). */
export async function listMyCoachingMoments(svc: Svc, input: { brokerageId: string; userId: string; limit?: number }): Promise<MomentPlan[]> {
  const { data: ag } = await svc.from("agents").select("id").eq("user_id", input.userId).eq("brokerage_id", input.brokerageId).maybeSingle()
  const agentId = (ag as { id: string } | null)?.id
  if (!agentId) return []
  const { data, error } = await svc.from("tasks").select("id, description, status, created_at").eq("brokerage_id", input.brokerageId).eq("source", MOMENT_SOURCE).eq("assigned_to_agent_id", agentId).order("created_at", { ascending: false }).limit(input.limit ?? 10)
  if (error) { console.error(`[agent-coaching] moments read refused: ${error.message}`); return [] }
  const out: MomentPlan[] = []
  for (const r of (data ?? []) as MomentRow[]) {
    const s = decodeMoment(r.description, r.id)
    if (!s || s.agentUserId !== input.userId) continue
    if (!s.completedAt && s.courseId) await settleMomentProgress(svc, { brokerageId: input.brokerageId, momentId: r.id })
    const fresh = await loadMoment(svc, input.brokerageId, r.id)
    out.push(await planOf(svc, r, fresh?.s ?? s))
  }
  return out
}

/**
 * The AGENT gives their assigned mentor a time-boxed look at ONE client of their own. The server action in front of this has
 * already asked the contact gate (assertCanActOnContact, read) for the agent; this re-checks the contact is in the tenant and is
 * the agent's own, and that the mentor is the ACTIVE assigned one. Nobody else can grant: a mentor, a lead or a model cannot
 * consent on the agent's behalf.
 */
export async function grantMentorClientContext(svc: Svc, input: { brokerageId: string; userId: string; momentId: string; contactId: string; now?: Date }): Promise<{ ok: true; expiresAt: string } | { ok: false; error: string }> {
  const now = input.now ?? new Date()
  const m = await loadMoment(svc, input.brokerageId, input.momentId)
  if (!m || m.s.agentUserId !== input.userId) return { ok: false, error: "Coaching moment not found." }
  if (!m.s.mentorUserId || !m.s.mentorAgentId) return { ok: false, error: "You have no assigned mentor on this moment, so there is no one to share with." }
  const mentor = await assignedMentor(svc, input.brokerageId, m.s.agentId, now)
  if (!mentor || mentor.userId !== m.s.mentorUserId) return { ok: false, error: "Your mentor assignment has changed, so nothing was shared." }
  const { data: c, error } = await svc.from("contacts").select("id, agent_id, brokerage_id").eq("id", input.contactId).eq("brokerage_id", input.brokerageId).maybeSingle()
  const contact = c as { id: string; agent_id: string | null } | null
  if (error || !contact || contact.agent_id !== m.s.agentId) return { ok: false, error: "You can only share a client of your own." }
  const expiresAt = new Date(now.getTime() + MENTOR_GRANT_DAYS * 86_400_000).toISOString()
  m.s.grants = [...m.s.grants.filter((g) => !(g.contactId === input.contactId && g.mentorUserId === mentor.userId)), { contactId: input.contactId, mentorUserId: mentor.userId, grantedAt: now.toISOString(), expiresAt, revokedAt: null }]
  if (!(await saveMoment(svc, input.brokerageId, m.row.id, m.s))) return { ok: false, error: "The grant was not saved, so nothing was shared." }
  return { ok: true, expiresAt }
}

/**
 * THE REVOKE DOOR (wave 159 round Z, lane ZD3 — P14). The agent who GAVE a share ends it, at once, before it expires: every live
 * grant for that contact on that moment is stamped revokedAt, and readMentorClientContext / listClientsSharedWithMe already
 * refuse a revoked grant. Only the moment's own agent may revoke (tenant and person from the session at the action in front of
 * this); a mentor cannot extend or keep one. Saved with a compare-and-set, so a share saved at the same instant is not
 * silently undone or resurrected. A share that already ended (revoked or expired) is reported as ended, with nothing written.
 */
export async function revokeMentorClientContext(svc: Svc, input: { brokerageId: string; userId: string; momentId: string; contactId: string; now?: Date }): Promise<{ ok: true; revokedAt: string | null; alreadyEnded: boolean } | { ok: false; error: string }> {
  const now = input.now ?? new Date()
  const m = await loadMoment(svc, input.brokerageId, input.momentId)
  if (!m || m.s.agentUserId !== input.userId) return { ok: false, error: "Coaching moment not found." }
  const mine = m.s.grants.filter((g) => g.contactId === input.contactId)
  if (mine.length === 0) return { ok: false, error: "You have not shared this client on this coaching moment." }
  const live = mine.filter((g) => !g.revokedAt && Date.parse(g.expiresAt) > now.getTime())
  if (live.length === 0) return { ok: true, revokedAt: null, alreadyEnded: true }
  const iso = now.toISOString()
  const expected = m.row.description ?? undefined
  m.s.grants = m.s.grants.map((g) => (g.contactId === input.contactId && !g.revokedAt ? { ...g, revokedAt: iso } : g))
  if (!(await saveMoment(svc, input.brokerageId, m.row.id, m.s, undefined, expected))) return { ok: false, error: "The share was not ended: it changed while you were ending it, or it could not be saved. Try again." }
  return { ok: true, revokedAt: iso, alreadyEnded: false }
}

/**
 * What a MENTOR may see of a client, and only through a live grant the agent gave for that contact: a redacted card (first name
 * and stage). No grant, an expired or revoked grant, another contact, or a user who is not the assigned active mentor → refused.
 */
export async function readMentorClientContext(svc: Svc, input: { brokerageId: string; mentorUserId: string; momentId: string; contactId: string; now?: Date }): Promise<{ ok: true; card: { firstName: string | null; stage: string | null } } | { ok: false; error: string }> {
  const now = input.now ?? new Date()
  const m = await loadMoment(svc, input.brokerageId, input.momentId)
  if (!m) return { ok: false, error: "Coaching moment not found." }
  const mentor = await assignedMentor(svc, input.brokerageId, m.s.agentId, now)
  if (!mentor || mentor.userId !== input.mentorUserId) return { ok: false, error: "You are not this agent's assigned mentor." }
  // Wave 159 round Y review (C1): the state is sealed (decodeMoment), and the grant must also name the mentor the moment recorded —
  // a grant naming anyone else is not a grant the agent could have given through grantMentorClientContext.
  const grant = m.s.grants.find((g) => g.contactId === input.contactId && g.mentorUserId === input.mentorUserId && g.mentorUserId === m.s.mentorUserId && !g.revokedAt && Date.parse(g.expiresAt) > now.getTime())
  if (!grant) return { ok: false, error: "The agent has not shared this client with you. Ask them to share it from their coaching moment." }
  // Wave 159 round Y review (C6): the grant outlived a reassignment — the contact must STILL be the granting agent's (contacts.id is
  // the key the grant carries; contacts.agent_id is agents.id, the same id as the moment's agentId).
  const { data: c, error } = await svc.from("contacts").select("first_name, buyer_stage, brokerage_id, agent_id").eq("id", input.contactId).eq("brokerage_id", input.brokerageId).maybeSingle()
  const row = c as { first_name?: string | null; buyer_stage?: string | null; agent_id?: string | null } | null
  if (error || !row) return { ok: false, error: "That client record could not be read." }
  if (!row.agent_id || row.agent_id !== m.s.agentId) return { ok: false, error: "This client is no longer the sharing agent's, so the share has ended." }
  return { ok: true, card: { firstName: row.first_name ?? null, stage: row.buyer_stage ?? null } }
}

/**
 * What the mentor's own screen lists: the live grants agents have given THIS user, by moment and contact id only — never a
 * name, never a detail (the card is read through readMentorClientContext, which checks the grant again). Tenant and mentor come
 * from the session; a grant that has expired, been revoked, or whose mentor assignment has changed is not listed.
 */
export async function listClientsSharedWithMe(svc: Svc, input: { brokerageId: string; mentorUserId: string; now?: Date }): Promise<Array<{ momentId: string; contactId: string; agentName: string; topic: string; expiresAt: string }>> {
  const now = input.now ?? new Date()
  const { data, error } = await svc.from("tasks").select("id, description").eq("brokerage_id", input.brokerageId).eq("source", MOMENT_SOURCE).limit(500)
  if (error) { console.error(`[agent-coaching] shared-with-me read refused: ${error.message}`); return [] }
  const out: Array<{ momentId: string; contactId: string; agentName: string; topic: string; expiresAt: string }> = []
  for (const r of (data ?? []) as Array<{ id: string; description: string | null }>) {
    const s = decodeMoment(r.description, r.id)
    const live = s?.grants.filter((g) => g.mentorUserId === input.mentorUserId && !g.revokedAt && Date.parse(g.expiresAt) > now.getTime()) ?? []
    if (!s || live.length === 0) continue
    const mentor = await assignedMentor(svc, input.brokerageId, s.agentId, now)
    if (!mentor || mentor.userId !== input.mentorUserId) continue
    const agentName = await userName(svc, s.agentUserId)
    for (const g of live) out.push({ momentId: r.id, contactId: g.contactId, agentName, topic: MOMENT_SPECS[s.kind].mentorAsk, expiresAt: g.expiresAt })
  }
  return out
}

/**
 * THE WEEKLY SWEEP (cron_manager's agent-coaching cron → runAgentCoaching): raise the moments the week's stats hold, settle the
 * open ones from persisted course evidence, measure the outcomes that have come due, and suggest an ORIGINAL adaptation to the
 * authors of high-performing articles. Best-effort per step; one failing agent never stops the rest.
 */
async function runMomentSweep(svc: Svc, brokerageId: string, statsList: AgentCoachingStats[], now: Date): Promise<{ raised: number; settled: number; measured: number; adaptations: number; errors: string[] }> {
  const out = { raised: 0, settled: 0, measured: 0, adaptations: 0, errors: [] as string[] }
  const byAgent = new Map(statsList.map((s) => [s.agentId, s]))
  const { data: agents } = await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId)
  const userOf = new Map(((agents ?? []) as Array<{ id: string; user_id: string | null }>).map((a) => [a.id, a.user_id]))
  for (const stats of statsList) {
    const userId = userOf.get(stats.agentId)
    if (!userId) continue
    for (const mo of momentsFromStats(stats)) {
      try { const r = await routeTeachableMoment(svc, { brokerageId, agentUserId: userId, kind: mo.kind, baseline: mo.baseline, now }); if (r.ok && !r.deduped) out.raised++; else if (!r.ok) out.errors.push(r.error) } catch (e) { out.errors.push((e as Error).message) }
    }
  }
  // WAVE 159 round Z (lane ZD3): each evidence moment carries its BASELINE — how many open items of that kind THIS agent had when it
  // was raised — so the outcome can be measured later against the same detector's count (OUTCOME_METRICS open_<kind>).
  const readKinds = new Set<string>()
  const evidenceFound = await detectEvidenceMoments(svc, brokerageId, now, out.errors, readKinds)
  const evidenceCounts = new Map<string, number>()
  for (const ev of evidenceFound) evidenceCounts.set(`${ev.agentUserId}:${ev.kind}`, (evidenceCounts.get(`${ev.agentUserId}:${ev.kind}`) ?? 0) + 1)
  for (const ev of evidenceFound) {
    try { const r = await routeTeachableMoment(svc, { brokerageId, agentUserId: ev.agentUserId, kind: ev.kind, sourceRef: ev.sourceRef, baseline: { metric: `open_${ev.kind}`, value: evidenceCounts.get(`${ev.agentUserId}:${ev.kind}`) ?? 1 }, now }); if (r.ok && !r.deduped) out.raised++; else if (!r.ok) out.errors.push(r.error) } catch (e) { out.errors.push((e as Error).message) }
  }
  const { data: open } = await svc.from("tasks").select("id, description, assigned_to_agent_id").eq("brokerage_id", brokerageId).eq("source", MOMENT_SOURCE).in("status", ["pending", "completed"]).limit(500)
  for (const r of (open ?? []) as Array<{ id: string; description: string | null; assigned_to_agent_id: string | null }>) {
    try {
      const s = decodeMoment(r.description, r.id)
      if (!s) continue
      if (!s.completedAt) { const x = await settleMomentProgress(svc, { brokerageId, momentId: r.id, now }); if (x.completed) out.settled++ }
      const mm = await measureMomentOutcome(svc, { brokerageId, momentId: r.id, stats: byAgent.get(s.agentId) ?? null, evidence: { counts: evidenceCounts, readKinds }, now })
      if (mm.measured) out.measured++
    } catch (e) { out.errors.push((e as Error).message) }
  }
  try { out.adaptations = await suggestArticleAdaptations(svc, brokerageId) } catch (e) { out.errors.push((e as Error).message) }
  return out
}

/** A high-performing, PUBLISHED article earns its author a suggestion to write an ORIGINAL adaptation — an angle and an outline,
 *  never the body. One in-app notification per article, ever (idempotent on entity). */
async function suggestArticleAdaptations(svc: Svc, brokerageId: string): Promise<number> {
  const { adaptationBrief } = await import("@/lib/knowledge/article-publication")
  const { data, error } = await svc.from("learning_modules").select("id, title, body, authored_by, view_count, status").eq("brokerage_id", brokerageId).eq("status", "published").not("authored_by", "is", null).limit(500)
  if (error) { console.error(`[agent-coaching] adaptation read refused: ${error.message}`); return 0 }
  let sent = 0
  for (const m of (data ?? []) as Array<{ id: string; title: string | null; body: string | null; authored_by: string | null; view_count: number | null }>) {
    const brief = adaptationBrief({ title: m.title ?? "", body: m.body, views: Number(m.view_count ?? 0) })
    if (!brief || !m.authored_by) continue
    const { data: had } = await svc.from("notifications").select("id").eq("brokerage_id", brokerageId).eq("type", "knowledge.adaptation_suggested").eq("entity_id", m.id).limit(1).maybeSingle()
    if (had) continue
    const { error: nErr } = await svc.from("notifications").insert({ brokerage_id: brokerageId, user_id: m.authored_by, type: "knowledge.adaptation_suggested", title: "Your article is working — write an original follow-up", body: `${brief.angle}\n\nOutline to start from:\n${brief.outline.map((h) => `- ${h}`).join("\n") || "- (your own structure)"}\n\n${brief.keepOut.join("\n")}`, entity_type: "learning_module", entity_id: m.id, channel: "in_app", priority: "low", is_read: false })
    if (nErr) console.error(`[agent-coaching] adaptation suggestion NOT saved: ${nErr.message}`)
    else sent++
  }
  return sent
}

// ─── THE THREE EVIDENCE DETECTORS (wave 159, round Y, lane Y4 — follow-up 1) ─────────────────────────────────────────────
// Each reads a signal some existing door WRITES, and names the agent it belongs to (the agent's own record — the sourceRef is an
// id, never a name or a detail). A read that is refused skips that detector and says so: "could not look" is never "found
// nothing", and never a moment.
//   delayed_showing  showings (app/actions/showings.ts writes the row; completeShowing / the feedback form close it): a showing
//                    whose time passed SHOWING_GRACE_DAYS ago and which has no completion, no outcome on the row and no
//                    showing_feedback row.
//   missed_document  transaction_deadlines (lib/documents/deadline-derivation.ts + kernel-review-core.ts write them) still
//                    open past their (extended) date, whose document is not on file: the deadline's own source document when
//                    it names one, else any document of that deal still missing / requested / rejected.
//   expired_consent  the ONE consent door (consentScopeFor + answerConsentQuestion, lib/kernel/compliance/require-contact-consent.ts)
//                    answers 'withdrawn' or 'channel_opt_out' for a contact the agent contacted inside CONSENT_WORKED_DAYS.
//                    Consent that merely "ages out" has no rule and no writer in this codebase, so no moment is raised for age.
const SHOWING_GRACE_DAYS = 2
const CONSENT_WORKED_DAYS = 30
const DOCUMENT_ON_FILE = new Set(["uploaded", "under_review", "approved", "pending_signature"])
const DOCUMENT_STILL_OWED = new Set(["missing", "requested", "rejected"])

interface EvidenceMoment { agentUserId: string; kind: TeachableMomentKind; sourceRef: string }

async function detectEvidenceMoments(svc: Svc, brokerageId: string, now: Date, errors: string[], readKinds?: Set<string>): Promise<EvidenceMoment[]> {
  const found: EvidenceMoment[] = []
  const { data: ag, error: agErr } = await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).limit(2000)
  if (agErr) { errors.push(`evidence detectors skipped — roster read refused: ${agErr.message}`); return found }
  const userOf = new Map(((ag ?? []) as Array<{ id: string; user_id: string | null }>).filter((a) => a.user_id).map((a) => [a.id, a.user_id as string]))
  const today = now.toISOString().slice(0, 10)

  // delayed_showing
  {
    const cutoff = new Date(now.getTime() - SHOWING_GRACE_DAYS * 86_400_000).toISOString()
    const { data, error } = await svc.from("showings").select("id, agent_id, status, scheduled_at, completed_at, feedback, rating, buyer_interest_level").eq("brokerage_id", brokerageId).is("completed_at", null).lte("scheduled_at", cutoff).limit(500)
    if (error) errors.push(`delayed_showing skipped — showings read refused: ${error.message}`)
    else {
      const open = ((data ?? []) as Array<{ id: string; agent_id: string | null; status: string | null; feedback: unknown; rating: number | null; buyer_interest_level: string | null }>)
        .filter((s) => s.agent_id && !["completed", "cancelled", "canceled", "no_show", "needs_reschedule"].includes(String(s.status ?? "")) && !s.feedback && s.rating == null && !s.buyer_interest_level)
      const { data: fb, error: fbErr } = open.length ? await svc.from("showing_feedback").select("showing_id").in("showing_id", open.map((s) => s.id)) : { data: [], error: null }
      if (fbErr) errors.push(`delayed_showing skipped — feedback read refused: ${fbErr.message}`)
      else {
        const answered = new Set(((fb ?? []) as Array<{ showing_id: string }>).map((f) => f.showing_id))
        for (const s of open) { const u = userOf.get(s.agent_id as string); if (u && !answered.has(s.id)) found.push({ agentUserId: u, kind: "delayed_showing", sourceRef: s.id }) }
        readKinds?.add("delayed_showing")
      }
    }
  }

  // missed_document
  {
    const { data, error } = await svc.from("transaction_deadlines").select("id, transaction_id, deadline_date, extension_date, status, source_document_id").eq("brokerage_id", brokerageId).in("status", ["pending", "extended"]).limit(500)
    if (error) errors.push(`missed_document skipped — deadlines read refused: ${error.message}`)
    else {
      const late = ((data ?? []) as Array<{ id: string; transaction_id: string; deadline_date: string | null; extension_date: string | null; status: string; source_document_id: string | null }>)
        .filter((d) => { const due = (d.status === "extended" && d.extension_date ? d.extension_date : d.deadline_date) ?? ""; return due !== "" && due.slice(0, 10) < today })
      if (late.length === 0) readKinds?.add("missed_document")
      if (late.length > 0) {
        const txIds = [...new Set(late.map((d) => d.transaction_id))]
        const [tx, docs] = await Promise.all([
          svc.from("transactions").select("id, agent_id").eq("brokerage_id", brokerageId).in("id", txIds),
          svc.from("transaction_documents").select("id, transaction_id, status").eq("brokerage_id", brokerageId).in("transaction_id", txIds),
        ])
        if (tx.error || docs.error) errors.push(`missed_document skipped — deal or document read refused: ${(tx.error ?? docs.error)?.message}`)
        else {
          const agentOfTx = new Map(((tx.data ?? []) as Array<{ id: string; agent_id: string | null }>).map((t) => [t.id, t.agent_id]))
          const docRows = (docs.data ?? []) as Array<{ id: string; transaction_id: string; status: string | null }>
          for (const d of late) {
            const owed = d.source_document_id
              ? !DOCUMENT_ON_FILE.has(String(docRows.find((x) => x.id === d.source_document_id)?.status ?? "missing"))
              : docRows.some((x) => x.transaction_id === d.transaction_id && DOCUMENT_STILL_OWED.has(String(x.status ?? "")))
            const agentId = agentOfTx.get(d.transaction_id)
            const u = agentId ? userOf.get(agentId) : undefined
            if (owed && u) found.push({ agentUserId: u, kind: "missed_document", sourceRef: d.id })
          }
          readKinds?.add("missed_document")
        }
      }
    }
  }

  // expired_consent — the consent door answers; nothing is inferred from a flag, a demo row or a date
  {
    const since = new Date(now.getTime() - CONSENT_WORKED_DAYS * 86_400_000).toISOString()
    const { data, error } = await svc.from("contacts").select("id, agent_id").eq("brokerage_id", brokerageId).is("deleted_at", null).not("agent_id", "is", null).gte("last_contacted_at", since).limit(300)
    if (error) errors.push(`expired_consent skipped — contacts read refused: ${error.message}`)
    else {
      const { consentScopeFor, answerConsentQuestion } = await import("@/lib/kernel/compliance/require-contact-consent")
      let allRead = true
      for (const c of (data ?? []) as Array<{ id: string; agent_id: string | null }>) {
        const u = c.agent_id ? userOf.get(c.agent_id) : undefined
        if (!u) continue
        const scope = await consentScopeFor(svc as never, { brokerageId, contactId: c.id })
        if (scope.error) { allRead = false; errors.push(`expired_consent skipped for one contact — the consent record could not be read: ${scope.error}`); continue }
        const lapsed = (["sms", "voice", "email"] as const).some((channel) => { const b = answerConsentQuestion(scope, { channel, purpose: "real_estate_services" }).basis; return b === "withdrawn" || b === "channel_opt_out" })
        if (lapsed) found.push({ agentUserId: u, kind: "expired_consent", sourceRef: c.id })
      }
      // A count with one unreadable consent record is not a count: the outcome reads "not enough data" rather than a guess.
      if (allRead) readKinds?.add("expired_consent")
    }
  }
  return found
}
