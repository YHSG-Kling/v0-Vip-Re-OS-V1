// lib/intelligence/strategy-learning.ts
// ─────────────────────────────────────────────────────────────────────────────
// STRATEGY LEARNING (wave 107, lane 107F; owner: "which strategies work, tenant vs platform …
// Strategy A vs B on conversion, appointments, revenue, cost, complaints, opt-outs, time-to-conversion,
// agent workload … 'Strategy B works platform-wide, but Strategy A works better for this brokerage.'").
//
// NOT A NEW SUBSYSTEM (LAW 1/2). Every number is a reading of a survivor:
//   · which strategy a row served ... agent_action_ledger.detail.strategy (107E activations write it;
//                                     roi-ledger.ts strategyRefOf is the ONE spelling — lazy seam)
//   · outcomes + revenue ............ roi-ledger.ts loadLedgerAttribution (the deterministic last-touch rule)
//   · cost .......................... agent_action_ledger.cost_usd on the strategy's own rows
//   · opt-outs / complaints ......... leads.opted_out_at / opt_out_reason + contact_suppression_list
//   · agent workload ................ ledger rows a HUMAN performed (actor_type 'user') per subject
//   · platform scope ................ network_benchmarks (m726) k-anonymous cells ONLY — never another
//                                     tenant's rows (lib/intelligence/network-benchmarks.ts)
//   · the finding ................... improvement_proposals (subject_kind 'strategy', proposer
//                                     'strategy_learning') — RECOMMENDATION; a human approves (authority 6)
// The verdict is deterministic statistics (two-proportion z-test + Wilson 95 % intervals) — no model.

import { loadLedgerAttribution, strategyRefOf } from "@/lib/intelligence/roi-ledger"
import { BOUNDED_LEARNING, LEARNING_DOMAINS, learningChannelFamily, loadExperimentPolicy, parseLearnedWeights, stableShare, type LearnedWeight, type LearnedWeights, type LearningDomain } from "@/lib/kernel/experiments"

type Svc = { from: (t: string) => any }

/** Minimum exposed subjects per arm before any verdict (thin data is never a verdict). */
const STRATEGY_MIN_SAMPLE = 30
/** Two-sided 95 %. */
const Z_95 = 1.959964

export interface StrategyStats {
  ref: string
  /** Distinct subjects (contact / lead / deal) the strategy touched in the window — the sample size. */
  exposures: number
  /** Distinct subjects whose contract / closing was last-touch credited to the strategy. */
  conversions: number
  conversionRate: number | null
  /** Wilson 95 % interval on conversionRate. */
  interval: [number, number] | null
  appointments: number
  revenueCents: number
  costUsd: number
  optOuts: number
  complaints: number
  /** Median days from the strategy's first touch to the converting outcome. */
  medianDaysToConversion: number | null
  /** Ledger rows a human agent performed per exposed subject. */
  humanTouchesPerSubject: number | null
}

export type StrategyVerdict = "a_better" | "b_better" | "no_difference" | "insufficient_sample"

export interface StrategySignificance {
  verdict: StrategyVerdict
  z: number | null
  /** Difference in conversion rate (a − b). */
  diff: number | null
  why: string
}

/** PURE — Wilson score 95 % interval for k successes in n. */
function wilsonInterval(k: number, n: number): [number, number] | null {
  if (!(n > 0)) return null
  const p = k / n, z2 = Z_95 * Z_95
  const den = 1 + z2 / n
  const centre = (p + z2 / (2 * n)) / den
  const half = (Z_95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / den
  return [Math.max(0, +(centre - half).toFixed(4)), Math.min(1, +(centre + half).toFixed(4))]
}

/**
 * PURE — the deterministic significance verdict on conversion: a pooled two-proportion z-test, two-sided
 * α = 0.05, with a sample floor (each arm ≥ STRATEGY_MIN_SAMPLE exposures and ≥ 5 conversions overall).
 * @proofSeam exported so scripts/network-intelligence-guard.ts asserts the significance controls directly.
 */
export function strategySignificance(a: { exposures: number; conversions: number }, b: { exposures: number; conversions: number }, minSample = STRATEGY_MIN_SAMPLE): StrategySignificance {
  if (a.exposures < minSample || b.exposures < minSample || a.conversions + b.conversions < 5) {
    return { verdict: "insufficient_sample", z: null, diff: null, why: `needs ≥ ${minSample} exposures per strategy and ≥ 5 conversions (have ${a.exposures}/${b.exposures} exposures, ${a.conversions + b.conversions} conversions)` }
  }
  const pa = a.conversions / a.exposures, pb = b.conversions / b.exposures
  const pool = (a.conversions + b.conversions) / (a.exposures + b.exposures)
  const se = Math.sqrt(pool * (1 - pool) * (1 / a.exposures + 1 / b.exposures))
  const diff = +(pa - pb).toFixed(4)
  if (!(se > 0)) return { verdict: "no_difference", z: 0, diff, why: "no variance in conversion" }
  const z = +((pa - pb) / se).toFixed(3)
  if (Math.abs(z) < Z_95) return { verdict: "no_difference", z, diff, why: `|z| = ${Math.abs(z)} < 1.96 — not significant at 95 %` }
  return { verdict: z > 0 ? "a_better" : "b_better", z, diff, why: `z = ${z} (95 %): ${(pa * 100).toFixed(1)}% vs ${(pb * 100).toFixed(1)}% conversion` }
}

/** Does a ledger ref match the asked-for strategy? `key` matches every version, `key@vN` only that one. */
function refMatches(rowRef: { key: string; ref: string }, wanted: string): boolean {
  return wanted.includes("@") ? rowRef.ref === wanted : rowRef.key === wanted
}

interface StrategyRow { id: string; subject_type: string; subject_id: string | null; actor_type: string; cost_usd: number | string | null; created_at: string; detail: Record<string, unknown> | null }

/**
 * PURE — the tenant-scope stats of each wanted strategy from its ledger rows, the last-touch credits and the
 * opt-out / complaint subjects. One subject may serve two strategies; each counts it once.
 * @proofSeam exported so scripts/network-intelligence-guard.ts asserts the attribution → stats rule directly.
 */
export function strategyStatsFromRows(input: {
  wanted: string[]
  rows: StrategyRow[]
  credits: Array<{ actionId: string; model: string; kind: string; cents: number; outcomeRef: string }>
  outcomeAt: ReadonlyMap<string, string>
  optOutSubjects: ReadonlySet<string>
  complaintSubjects: ReadonlySet<string>
}): StrategyStats[] {
  return input.wanted.map((wanted) => {
    const rows = input.rows.filter((r) => { const s = strategyRefOf(r.detail); return !!s && refMatches(s, wanted) })
    const firstTouch = new Map<string, number>()
    let cost = 0, human = 0
    for (const r of rows) {
      cost += Number(r.cost_usd ?? 0) || 0
      if (r.actor_type === "user") human++
      if (!r.subject_id) continue
      const t = Date.parse(r.created_at)
      const prev = firstTouch.get(r.subject_id)
      if (Number.isFinite(t) && (prev === undefined || t < prev)) firstTouch.set(r.subject_id, t)
    }
    const byId = new Map(rows.map((r) => [r.id, r]))
    const converted = new Map<string, number>()
    let appointments = 0, revenueCents = 0
    for (const c of input.credits) {
      if (c.model !== "last_touch") continue
      const r = byId.get(c.actionId)
      if (!r) continue
      if (c.kind === "appointment") appointments++
      if (c.kind === "closed") revenueCents += c.cents
      if ((c.kind === "contract" || c.kind === "closed") && r.subject_id) {
        const at = Date.parse(input.outcomeAt.get(c.outcomeRef) ?? "")
        const prev = converted.get(r.subject_id)
        if (Number.isFinite(at) && (prev === undefined || at < prev)) converted.set(r.subject_id, at)
      }
    }
    const days = [...converted.entries()].map(([s, at]) => (at - (firstTouch.get(s) ?? at)) / 86_400_000).filter((d) => d >= 0).sort((x, y) => x - y)
    const exposures = firstTouch.size
    const conversions = converted.size
    const subjects = [...firstTouch.keys()]
    return {
      ref: wanted, exposures, conversions,
      conversionRate: exposures > 0 ? +(conversions / exposures).toFixed(4) : null,
      interval: wilsonInterval(conversions, exposures),
      appointments, revenueCents, costUsd: +cost.toFixed(4),
      optOuts: subjects.filter((s) => input.optOutSubjects.has(s)).length,
      complaints: subjects.filter((s) => input.complaintSubjects.has(s)).length,
      medianDaysToConversion: days.length ? +days[Math.floor((days.length - 1) / 2)].toFixed(1) : null,
      humanTouchesPerSubject: exposures > 0 ? +(human / exposures).toFixed(2) : null,
    }
  })
}

const COMPLAINT_RE = /complain|spam|abuse/i
const LEDGER_LIMIT = 5000

/**
 * Read the tenant's strategy rows + their attribution + opt-out / complaint subjects in the window and
 * return stats for `wanted` (every strategy seen when `wanted` is null). Every read pinned to brokerageId
 * (the caller's SESSION tenant or the cron's per-tenant loop); refusals are returned, never zeros.
 */
export async function tenantStrategyStats(
  svc: Svc,
  brokerageId: string,
  opts: { sinceIso: string; wanted?: string[] | null },
): Promise<{ ok: true; stats: StrategyStats[]; refsSeen: string[] } | { ok: false; error: string }> {
  if (!brokerageId) return { ok: false, error: "no brokerage" }
  const { data, error } = await svc.from("agent_action_ledger")
    .select("id, subject_type, subject_id, actor_type, cost_usd, created_at, detail")
    .eq("brokerage_id", brokerageId).gte("created_at", opts.sinceIso).not("detail->strategy", "is", null).limit(LEDGER_LIMIT)
  if (error) return { ok: false, error: `agent_action_ledger: ${error.message}` }
  const rows = (data ?? []) as StrategyRow[]
  const refsSeen = [...new Set(rows.map((r) => strategyRefOf(r.detail)?.ref).filter((x): x is string => !!x))].sort()
  const wanted = opts.wanted ?? refsSeen
  if (rows.length === 0 || wanted.length === 0) return { ok: true, stats: strategyStatsFromRows({ wanted, rows: [], credits: [], outcomeAt: new Map(), optOutSubjects: new Set(), complaintSubjects: new Set() }), refsSeen }
  const attr = await loadLedgerAttribution(svc, brokerageId, { sinceIso: opts.sinceIso })
  if (!attr.ok) return { ok: false, error: `attribution: ${attr.error}` }
  const leadIds = [...new Set(rows.filter((r) => r.subject_type === "lead" && r.subject_id).map((r) => r.subject_id as string))]
  const contactIds = [...new Set(rows.filter((r) => r.subject_type === "contact" && r.subject_id).map((r) => r.subject_id as string))]
  const optOut = new Set<string>(), complaint = new Set<string>()
  for (let i = 0; i < leadIds.length; i += 200) {
    const r = await svc.from("leads").select("id, opted_out_at, opt_out_reason").eq("brokerage_id", brokerageId).in("id", leadIds.slice(i, i + 200)).gte("opted_out_at", opts.sinceIso)
    if (r.error) return { ok: false, error: `leads: ${r.error.message}` }
    for (const l of (r.data ?? []) as Array<{ id: string; opted_out_at: string | null; opt_out_reason: string | null }>) {
      if (!l.opted_out_at) continue
      ;(COMPLAINT_RE.test(String(l.opt_out_reason ?? "")) ? complaint : optOut).add(l.id)
    }
  }
  for (let i = 0; i < contactIds.length; i += 200) {
    const r = await svc.from("contact_suppression_list").select("contact_id, suppression_reason, source").eq("brokerage_id", brokerageId).in("contact_id", contactIds.slice(i, i + 200)).gte("created_at", opts.sinceIso)
    if (r.error) return { ok: false, error: `contact_suppression_list: ${r.error.message}` }
    for (const s of (r.data ?? []) as Array<{ contact_id: string | null; suppression_reason: string | null; source: string | null }>) {
      if (!s.contact_id) continue
      ;(COMPLAINT_RE.test(`${s.suppression_reason ?? ""} ${s.source ?? ""}`) ? complaint : optOut).add(s.contact_id)
    }
  }
  const outcomeAt = new Map(attr.result.outcomes.map((o) => [o.ref, o.at]))
  return { ok: true, refsSeen, stats: strategyStatsFromRows({ wanted, rows, credits: attr.result.credits, outcomeAt, optOutSubjects: optOut, complaintSubjects: complaint }) }
}

/** Platform-scope stats from the published k-anonymous cells (network_benchmarks, latest period). Conversion only. */
async function platformStrategyStats(svc: Svc, wanted: string[]): Promise<{ ok: true; stats: Array<{ ref: string; exposures: number; conversions: number; conversionRate: number | null; tenants: number } | null> } | { ok: false; error: string }> {
  const { readNetworkBenchmarks } = await import("@/lib/intelligence/network-benchmarks")
  const r = await readNetworkBenchmarks(svc, { metric: "strategy_conversion" })
  if (!r.ok) return r
  return {
    ok: true, stats: wanted.map((w) => {
      const c = r.cells.find((x) => x.strategy_key === w)
      if (!c) return null
      const n = Number(c.sample_size ?? 0)
      return { ref: w, exposures: n, conversions: Math.round(Number(c.rate ?? 0) * n), conversionRate: c.rate, tenants: Number(c.tenant_count ?? 0) }
    }),
  }
}

export interface StrategyComparison {
  scope: "tenant" | "platform"
  windowDays: number
  a: StrategyStats | { ref: string; exposures: number; conversions: number; conversionRate: number | null; tenants: number } | null
  b: StrategyStats | { ref: string; exposures: number; conversions: number; conversionRate: number | null; tenants: number } | null
  significance: StrategySignificance
  blindSpots: string[]
}

/**
 * compareStrategies(brokerageId, a, b, window) — the owner's comparison. `scope: "tenant"` reads only this
 * brokerage's ledger; `scope: "platform"` reads only the published k-anonymous benchmark cells (never another
 * tenant's rows; conversion only, published after ≥ k tenants and ≥ n events). Deterministic, no model.
 */
export async function compareStrategies(
  svc: Svc,
  brokerageId: string,
  a: string,
  b: string,
  window: { days: number; now?: Date } = { days: 90 },
  opts: { scope?: "tenant" | "platform" } = {},
): Promise<{ ok: true; comparison: StrategyComparison } | { ok: false; error: string }> {
  const scope = opts.scope ?? "tenant"
  const windowDays = Math.max(1, Math.min(365, Math.round(window.days || 90)))
  if (scope === "platform") {
    const p = await platformStrategyStats(svc, [a, b])
    if (!p.ok) return p
    const [sa, sb] = p.stats
    return { ok: true, comparison: {
      scope, windowDays, a: sa, b: sb,
      significance: sa && sb ? strategySignificance(sa, sb) : { verdict: "insufficient_sample", z: null, diff: null, why: "no published network cell for one of the strategies (suppressed below k tenants / n events, or never run)" },
      blindSpots: ["platform scope is conversion only (cells carry rate + rounded sample size)", "the latest published period, not the asked window"],
    } }
  }
  const sinceIso = new Date((window.now ?? new Date()).getTime() - windowDays * 86_400_000).toISOString()
  const t = await tenantStrategyStats(svc, brokerageId, { sinceIso, wanted: [a, b] })
  if (!t.ok) return t
  const [sa, sb] = t.stats
  return { ok: true, comparison: {
    scope, windowDays, a: sa, b: sb, significance: strategySignificance(sa, sb),
    blindSpots: ["a strategy row with no subject is not an exposure", "attribution is last-touch (roi-ledger) — a subject touched by both strategies credits the later one", "complaints read leads.opt_out_reason + suppression reason text; a carrier complaint not written there is invisible"],
  } }
}

/**
 * PURE — the owner's finding. A significant TENANT verdict is a recommendation; when the PLATFORM verdict is
 * significant the other way it carries the divergence sentence.
 * @proofSeam exported so scripts/network-intelligence-guard.ts asserts the divergence sentence directly.
 */
export function strategyFinding(a: string, b: string, tenant: StrategySignificance, platform: StrategySignificance | null): { winner: string; loser: string; divergesFromPlatform: boolean; statement: string } | null {
  if (tenant.verdict !== "a_better" && tenant.verdict !== "b_better") return null
  const winner = tenant.verdict === "a_better" ? a : b
  const loser = winner === a ? b : a
  const platformWinner = platform?.verdict === "a_better" ? a : platform?.verdict === "b_better" ? b : null
  const diverges = platformWinner !== null && platformWinner !== winner
  return {
    winner, loser, divergesFromPlatform: diverges,
    statement: diverges
      ? `Strategy ${loser} works platform-wide, but ${winner} works better for this brokerage (${tenant.why}).`
      : `Strategy ${winner} converts better than ${loser} for this brokerage (${tenant.why})${platformWinner === winner ? " — the network agrees." : "."}`,
  }
}

// ── WAVE 150 (lane 150JNAD — directive 150N + 150AD): calibration of decision windows and MOVEMENT OUTCOME LEARNING ──────────────
//
// Same discipline as above: deterministic statistics over survivors, thin data is never a verdict.
//   forecasts ..... ai_predictions prediction_type 'decision_window' (frozen + graded by lib/analytics/ai-prediction-outcomes.ts)
//   outcomes ...... movement_signals.outcome (recordMovementOutcome — the human disposition door + the reconciler)
//   moment ........ movement_signals.decision_window / decision.holdout (m970; stamped by the movement manager's decision)
//   campaign ...... agent_action_ledger.detail.strategy (strategyRefOf — the ONE spelling) on the subject's own rows; spend = their cost_usd
//   territory ..... contacts.zip_code (5)
// CONFIRMED MOVES (listed / purchased / moved) are the outcome; APPOINTMENTS are counted beside them and never as one; a false
// positive is a human's mark; INDEPENDENT HOLDOUTS (lib/intent/moving-moments.ts movementHoldoutArm) give the incremental lift and
// the spend per INCREMENTAL confirmed move — never the spend per raw outcome, which credits outreach with moves that happen anyway.

/** Validated graded forecasts a window needs before any probability is published (a statistical floor, not a business rule). */
const CALIBRATION_MIN_VALIDATED = 50

type WindowTally = { validated: number; hits: number; rate: number | null; interval: [number, number] | null; published: boolean; why: string }

export interface DecisionWindowCalibration {
  byWindow: Partial<Record<string, WindowTally>>
  minValidated: number
  /** Negative closes inside a still-open window — recorded, never validated (the person may still move inside it). */
  earlyNegatives: number
  /** WAVE 151 (151E): the same per-window tally per COHORT (`<side>|<territory>`, stamped at the freeze) — outcome-conditioned
   *  calibration by cohort / territory, each cohort published only past the SAME floor (no model-quality claim before it). */
  byCohort: Partial<Record<string, Partial<Record<string, WindowTally>>>>
}

/** PURE. Graded forecasts → per-window calibration (tenant-wide AND per cohort). Only `validated` grades count; a window publishes only past the floor. */
export function calibrateDecisionWindows(samples: ReadonlyArray<{ forecast: string; validated: boolean; hit: boolean; kind: string; cohort?: string | null }>, minValidated = CALIBRATION_MIN_VALIDATED): DecisionWindowCalibration {
  let earlyNegatives = 0
  const tally = new Map<string, { n: number; k: number }>()
  const cohortTally = new Map<string, Map<string, { n: number; k: number }>>()
  for (const s of samples) {
    if (s.kind === "no_move_early") { earlyNegatives++; continue }
    if (!s.validated || !s.forecast || s.forecast === "unknown") continue
    const t = tally.get(s.forecast) ?? { n: 0, k: 0 }
    t.n++; if (s.hit) t.k++
    tally.set(s.forecast, t)
    if (s.cohort) {
      const c = cohortTally.get(s.cohort) ?? new Map<string, { n: number; k: number }>()
      const ct = c.get(s.forecast) ?? { n: 0, k: 0 }
      ct.n++; if (s.hit) ct.k++
      c.set(s.forecast, ct); cohortTally.set(s.cohort, c)
    }
  }
  const publish = (w: string, t: { n: number; k: number }, scope: string): WindowTally => {
    const published = t.n >= minValidated
    return { validated: t.n, hits: t.k, rate: published ? +(t.k / t.n).toFixed(4) : null, interval: published ? wilsonInterval(t.k, t.n) : null, published,
      why: published ? `${t.k} of ${t.n} validated forecasts for ${w}${scope} moved inside it (Wilson 95 %)` : `${t.n} validated outcome(s) for ${w}${scope} — fewer than ${minValidated}, so no probability is published` }
  }
  const byWindow: DecisionWindowCalibration["byWindow"] = {}
  for (const [w, t] of tally) byWindow[w] = publish(w, t, "")
  const byCohort: DecisionWindowCalibration["byCohort"] = {}
  for (const [cohort, c] of cohortTally) { const m: Partial<Record<string, WindowTally>> = {}; for (const [w, t] of c) m[w] = publish(w, t, ` in cohort ${cohort}`); byCohort[cohort] = m }
  return { byWindow, minValidated, earlyNegatives, byCohort }
}

const CONFIRMED_MOVE_OUTCOMES: ReadonlySet<string> = new Set(["listed", "purchased", "moved"])
const MOVEMENT_LEARNING_DIMENSIONS = Object.freeze(["window", "side", "source", "territory", "play", "campaign", "tenant"] as const)
type MovementLearningDimension = (typeof MOVEMENT_LEARNING_DIMENSIONS)[number]

interface MovementOutcomeRow { subjectId: string; window: string; side: string; sourceKey: string; territory: string; play: string; campaign: string; arm: string; outcome: string; spendUsd: number }

export interface MovementOutcomeCell {
  dimension: MovementLearningDimension; key: string
  subjects: number; confirmedMoves: number; appointments: number; engaged: number; falsePositives: number; declined: number; optedOut: number; noChange: number
  confirmedRate: number | null; interval: [number, number] | null; spendUsd: number
}

export interface MovementOutcomeLearning {
  cells: MovementOutcomeCell[]
  holdout: { treated: { subjects: number; confirmed: number; spendUsd: number }; holdout: { subjects: number; confirmed: number }; significance: StrategySignificance; incrementalRate: number | null; spendPerIncrementalMove: number | null; why: string }
  blindSpots: string[]
}

/** The subject's ONE outcome for subject-level cells (a confirmed move beats an appointment beats engagement beats a negative). */
const OUTCOME_RANK: Readonly<Record<string, number>> = Object.freeze({ listed: 6, purchased: 6, moved: 6, appointment: 5, engaged: 4, declined: 3, false_positive: 2, opted_out: 2, no_change: 1 })

/**
 * PURE. Closed movement rows (one per C9 record, carrying its subject's snapshot) → outcome learning by window, side, source,
 * territory, play, campaign and tenant, plus the treated-vs-holdout lift. `source` counts RECORDS (a subject's every source is
 * credited with the subject's outcome — attribution is shared, said); every other dimension counts SUBJECTS once.
 */
function movementOutcomeLearning(rows: readonly MovementOutcomeRow[], minSample = STRATEGY_MIN_SAMPLE): MovementOutcomeLearning {
  const bySubject = new Map<string, MovementOutcomeRow>()
  for (const r of rows) { const cur = bySubject.get(r.subjectId); if (!cur || (OUTCOME_RANK[r.outcome] ?? 0) > (OUTCOME_RANK[cur.outcome] ?? 0)) bySubject.set(r.subjectId, r) }
  const subjects = [...bySubject.values()]
  const spendOf = new Map<string, number>()
  for (const r of rows) spendOf.set(r.subjectId, Math.max(spendOf.get(r.subjectId) ?? 0, r.spendUsd))
  const cell = (dimension: MovementLearningDimension, key: string, members: readonly MovementOutcomeRow[], perRecord: boolean): MovementOutcomeCell => {
    const out = (o: string) => members.filter((m) => (perRecord ? (bySubject.get(m.subjectId)?.outcome ?? m.outcome) : m.outcome) === o).length
    const n = members.length
    const confirmed = members.filter((m) => CONFIRMED_MOVE_OUTCOMES.has(perRecord ? (bySubject.get(m.subjectId)?.outcome ?? m.outcome) : m.outcome)).length
    return { dimension, key, subjects: n, confirmedMoves: confirmed, appointments: out("appointment"), engaged: out("engaged"), falsePositives: out("false_positive"), declined: out("declined"), optedOut: out("opted_out"), noChange: out("no_change"),
      confirmedRate: n > 0 ? +(confirmed / n).toFixed(4) : null, interval: wilsonInterval(confirmed, n), spendUsd: +[...new Set(members.map((m) => m.subjectId))].reduce((s, id) => s + (spendOf.get(id) ?? 0), 0).toFixed(4) }
  }
  const cells: MovementOutcomeCell[] = []
  for (const dim of MOVEMENT_LEARNING_DIMENSIONS) {
    const perRecord = dim === "source"
    const pool = perRecord ? [...rows] : subjects
    const keyOf = (r: MovementOutcomeRow) => (dim === "window" ? r.window : dim === "side" ? r.side : dim === "source" ? r.sourceKey : dim === "territory" ? r.territory : dim === "play" ? r.play : dim === "campaign" ? r.campaign : "tenant")
    const groups = new Map<string, MovementOutcomeRow[]>()
    for (const r of pool) { const k = keyOf(r) || "unknown"; groups.set(k, [...(groups.get(k) ?? []), r]) }
    for (const [k, m] of [...groups.entries()].sort((a, b) => a[0].localeCompare(b[0]))) cells.push(cell(dim, k, m, perRecord))
  }
  const treated = subjects.filter((s) => s.arm === "treated"), held = subjects.filter((s) => s.arm === "holdout")
  const tConf = treated.filter((s) => CONFIRMED_MOVE_OUTCOMES.has(s.outcome)).length, hConf = held.filter((s) => CONFIRMED_MOVE_OUTCOMES.has(s.outcome)).length
  const significance = strategySignificance({ exposures: treated.length, conversions: tConf }, { exposures: held.length, conversions: hConf }, minSample)
  const tSpend = +treated.reduce((s, t) => s + (spendOf.get(t.subjectId) ?? 0), 0).toFixed(4)
  const incrementalRate = significance.verdict === "insufficient_sample" ? null : +((tConf / treated.length) - (hConf / held.length)).toFixed(4)
  const incrementalMoves = incrementalRate !== null ? incrementalRate * treated.length : 0
  const spendPerIncrementalMove = significance.verdict === "a_better" && incrementalMoves > 0 ? +(tSpend / incrementalMoves).toFixed(2) : null
  return {
    cells,
    holdout: { treated: { subjects: treated.length, confirmed: tConf, spendUsd: tSpend }, holdout: { subjects: held.length, confirmed: hConf }, significance, incrementalRate, spendPerIncrementalMove,
      why: spendPerIncrementalMove !== null ? `outreach adds ${(incrementalRate! * 100).toFixed(1)} confirmed moves per 100 subjects over the independent holdout (${significance.why}); spend per incremental move $${spendPerIncrementalMove}` : `no incremental verdict: ${significance.why}` },
    blindSpots: [
      "an appointment is counted beside a confirmed move, never as one",
      "`source` cells credit every record of a subject with that subject's outcome (shared attribution, never a sum of moves)",
      "`play` is the movement manager's decision (research / offer_help / wait / human); the arbiter's chosen experience lives on the ledger",
      "`campaign` is the latest agent_action_ledger.detail.strategy on the subject; a subject touched by none reads 'none'",
      "a `moved` outcome needs a person's mark — the reconciler closes listed / purchased / opted out / no change only",
    ],
  }
}

/** PURE. The side from the decision's C37 moment snapshot (m970 `moment.segments` — evidence-based, never contact_type, R2). */
function momentSide(m: { segments?: string[] } | null | undefined): string | null {
  const s = (m?.segments ?? []).filter((x) => x === "seller" || x === "buyer" || x === "renter" || x === "investor")
  return s.length > 0 ? s.join("+") : null
}

/**
 * The tenant's movement outcome learning over the window. Every read pinned to brokerageId (the cron's per-tenant loop / the
 * caller's SESSION tenant); a refused read returns the error, never zeros.
 */
async function tenantMovementOutcomeLearning(svc: Svc, brokerageId: string, opts: { sinceIso: string }): Promise<{ ok: true; learning: MovementOutcomeLearning; rows: number } | { ok: false; error: string }> {
  if (!brokerageId) return { ok: false, error: "no brokerage" }
  const { data, error } = await svc.from("movement_signals")
    .select("id, contact_id, lead_id, source_key, side, outcome, outcome_at, next_action, decision, decision_window, moment")
    .eq("brokerage_id", brokerageId).not("outcome", "is", null).gte("outcome_at", opts.sinceIso).limit(LEDGER_LIMIT)
  if (error) return { ok: false, error: `movement_signals: ${error.message}` }
  const closed = (data ?? []) as Array<{ id: string; contact_id: string | null; lead_id: string | null; source_key: string; side: string | null; outcome: string; next_action: string | null; decision: Record<string, unknown> | null; decision_window: string | null; moment?: { segments?: string[] } | null }>
  const contactIds = [...new Set(closed.map((r) => r.contact_id).filter((x): x is string => !!x))]
  const zip = new Map<string, string>(), campaign = new Map<string, { at: string; ref: string }>(), spend = new Map<string, number>()
  for (let i = 0; i < contactIds.length; i += 200) {
    const chunk = contactIds.slice(i, i + 200)
    const c = await svc.from("contacts").select("id, zip_code").eq("brokerage_id", brokerageId).in("id", chunk)
    if (c.error) return { ok: false, error: `contacts: ${c.error.message}` }
    for (const r of (c.data ?? []) as Array<{ id: string; zip_code: string | null }>) if (r.zip_code) zip.set(r.id, String(r.zip_code).slice(0, 5))
    const l = await svc.from("agent_action_ledger").select("subject_id, cost_usd, created_at, detail").eq("brokerage_id", brokerageId).eq("subject_type", "contact").in("subject_id", chunk).gte("created_at", opts.sinceIso).limit(LEDGER_LIMIT)
    if (l.error) return { ok: false, error: `agent_action_ledger: ${l.error.message}` }
    for (const r of (l.data ?? []) as Array<{ subject_id: string; cost_usd: number | string | null; created_at: string; detail: Record<string, unknown> | null }>) {
      spend.set(r.subject_id, (spend.get(r.subject_id) ?? 0) + (Number(r.cost_usd ?? 0) || 0))
      const s = strategyRefOf(r.detail)
      const cur = campaign.get(r.subject_id)
      if (s && (!cur || r.created_at > cur.at)) campaign.set(r.subject_id, { at: r.created_at, ref: s.ref })
    }
  }
  const rows: MovementOutcomeRow[] = closed.map((r) => {
    const subjectId = r.contact_id ?? r.lead_id ?? r.id
    const arm = (r.decision as { holdout?: { arm?: string } } | null)?.holdout?.arm
    return { subjectId, window: r.decision_window ?? "unknown", side: momentSide(r.moment) ?? r.side ?? "unknown", sourceKey: r.source_key, territory: (r.contact_id && zip.get(r.contact_id)) || "unknown", play: r.next_action ?? "undecided", campaign: (r.contact_id && campaign.get(r.contact_id)?.ref) || "none", arm: arm ?? "unassigned", outcome: r.outcome, spendUsd: (r.contact_id && spend.get(r.contact_id)) || 0 }
  })
  return { ok: true, learning: movementOutcomeLearning(rows), rows: rows.length }
}

export interface StrategyLearningRun { strategies: number; pairs: number; proposed: number; existing: number; errors: string[]; movement?: { rows: number; cells: number; holdoutVerdict: StrategyVerdict; spendPerIncrementalMove: number | null; learning: MovementOutcomeLearning }; bounded?: BoundedLearningRun }

// ── BOUNDED LEARNING — the tenant-level update (wave 159, lane QL; gates QZ15 · RA03 · RA08) ────────────────────────────────────────
// The WRITE side of lib/kernel/experiments.ts boundedChoice: once a week, per tenant, from THIS tenant's closed outcomes only, each
// option's weight (a readiness play; a bundle channel family) takes ONE bounded step toward what was measured:
//   · a floor: an option with fewer than BOUNDED_LEARNING.tenantMinSample outcomes is held and marked "low sample" (never applied);
//   · a baseline: the option against the INDEPENDENT holdout (movement_outreach_holdout — watched, never contacted) when the holdout
//     meets the floor, and against the pooled other options; a significant two-proportion verdict (strategySignificance, 95 %) only;
//   · a negative control: an A/A split of the same population by a stable hash — a "significant" A/A difference means the
//     measurement is not trustworthy this run, and NO weight moves (frozen, said);
//   · a guardrail: an option whose opt-out / decline rate is significantly above the others' can only go DOWN (customer benefit over
//     raw engagement — EVAL-SPEC "reward misalignment");
//   · a step cap (maxStep) and a range (±maxWeight); "no difference" at the floor decays the weight toward zero by the same step.
// Metrics are never mixed: plays learn ENGAGEMENT (a response, appointment or move — movement_signals.outcome); channels learn
// DELIVERY (provider-confirmed arrival — outcome_reconciliations.verdict). No cross-tenant rows are read; the weights are written to
// THIS tenant's settings.experiments.learned through the ONE settings writer, versioned (tenant_policy_versions = the rollback).

export interface LearningObservation {
  option: string
  /** The subject (person) for plays, the touch for channels — what one sample is. */
  subject: string
  good: boolean
  /** An opt-out / decline after the option — the guardrail metric (absent for delivery). */
  harm?: boolean
  /** The subject sat in the independent holdout (watched, never contacted). */
  holdout?: boolean
}

export interface BoundedLearningUpdate {
  domain: LearningDomain
  metric: "engagement" | "delivery"
  weights: Record<string, LearnedWeight>
  /** Set when NO weight moved this run (the negative control failed), with why. */
  frozen: string | null
  negativeControl: { a: number; b: number; significance: StrategySignificance; passed: boolean }
  changes: Array<{ option: string; from: number; to: number; n: number; verdict: string; why: string }>
  lowSample: string[]
  /** Observations whose option is not in the domain's whitelist (never learned from). */
  dropped: number
}

const pct = (k: number, n: number) => (n > 0 ? `${((k / n) * 100).toFixed(1)}%` : "n/a")
const OPTION_WORDS: Readonly<Record<string, string>> = Object.freeze({ invite: "invitations", explain: "plain explanations", match: "matched homes", clarify: "one easy question", email: "email", sms: "text messages", voice: "telephone", mail: "mail" })

/**
 * PURE — ONE bounded update of a domain's weights from this tenant's observations (see the block comment above).
 * @proofSeam scripts/wave159-ql-guard.ts drives it directly; its production caller is runBoundedLearning below.
 */
export function boundedLearningUpdate(input: { domain: LearningDomain; metric: "engagement" | "delivery"; observations: readonly LearningObservation[]; previous: LearnedWeights; at: string; minSample?: number }): BoundedLearningUpdate {
  const L = BOUNDED_LEARNING
  const min = input.minSample ?? L.tenantMinSample
  const allowed = LEARNING_DOMAINS[input.domain] as readonly string[]
  const treated = input.observations.filter((o) => !o.holdout && allowed.includes(o.option))
  const held = input.observations.filter((o) => o.holdout)
  const dropped = input.observations.filter((o) => !o.holdout && !allowed.includes(o.option)).length
  const stat = (xs: readonly LearningObservation[], f: (o: LearningObservation) => boolean) => ({ exposures: xs.length, conversions: xs.filter(f).length })
  // THE NEGATIVE CONTROL: the same population split in two by a stable hash must NOT differ. If it does, nothing moves.
  const A = treated.filter((o) => stableShare(input.domain, o.subject) < 0.5), B = treated.filter((o) => stableShare(input.domain, o.subject) >= 0.5)
  const aa = strategySignificance(stat(A, (o) => o.good), stat(B, (o) => o.good), min)
  const passed = aa.verdict !== "a_better" && aa.verdict !== "b_better"
  const frozen = passed ? null : `negative control failed: an A/A split of the same population differs (${aa.why}) — the measurement is not trusted this run, so no weight moves`
  const weights: Record<string, LearnedWeight> = {}
  const changes: BoundedLearningUpdate["changes"] = []
  const lowSample: string[] = []
  const words = (o: string) => OPTION_WORDS[o] ?? o
  for (const option of allowed) {
    const prev = input.previous[option]?.w ?? 0
    const mine = treated.filter((o) => o.option === option), rest = treated.filter((o) => o.option !== option)
    const n = mine.length
    const keep = (verdict: string, why: string): void => { weights[option] = { w: prev, n, metric: input.metric, baseline: input.previous[option]?.baseline ?? "pooled", verdict, at: input.at, why } }
    if (frozen) { keep("frozen", `held at ${prev}: ${frozen}`); continue }
    if (n < min) { lowSample.push(option); keep("low_sample", `low sample: ${n} of the ${min} needed — held, and not applied until the floor is met`); continue }
    const good = (o: LearningObservation) => o.good
    const vsPooled = strategySignificance(stat(mine, good), stat(rest, good), min)
    const vsHoldout = held.length >= min ? strategySignificance(stat(mine, good), stat(held, good), min) : null
    const harmKnown = input.observations.some((o) => o.harm !== undefined)
    const harmSig = harmKnown ? strategySignificance(stat(mine, (o) => o.harm === true), stat(rest, (o) => o.harm === true), min) : null
    const harmWorse = harmSig?.verdict === "a_better"
    const worseThanWaiting = vsHoldout?.verdict === "b_better"
    const direction = harmWorse || worseThanWaiting || vsPooled.verdict === "b_better" ? -1 : vsPooled.verdict === "a_better" ? 1 : 0
    const target = direction * L.maxWeight
    const to = +Math.max(-L.maxWeight, Math.min(L.maxWeight, prev + Math.max(-L.maxStep, Math.min(L.maxStep, target - prev)))).toFixed(4)
    const verdict = harmWorse ? "harm_guardrail" : worseThanWaiting ? "worse_than_holdout" : direction > 0 ? "better" : direction < 0 ? "worse" : "no_difference"
    const measuredAs = input.metric === "delivery" ? "arrived" : "responded"
    const versus = vsHoldout ? `${pct(stat(held, good).conversions, held.length)} for people we only watched (${held.length})` : `${pct(stat(rest, good).conversions, rest.length)} for the other options (${rest.length})`
    const why = `${words(option)} ${measuredAs} ${pct(stat(mine, good).conversions, n)} of the time (${n}) vs ${versus}${harmWorse ? `; opt-outs and declines ran higher (${pct(stat(mine, (o) => o.harm === true).conversions, n)})` : ""} — ${verdict === "no_difference" ? "no significant difference at 95%" : `significant at 95% (${vsHoldout && worseThanWaiting ? vsHoldout.why : harmWorse ? harmSig!.why : vsPooled.why})`}; the weight moved from ${prev} to ${to} (at most ${L.maxStep} a week)`
    weights[option] = { w: to, n, metric: input.metric, baseline: vsHoldout ? "holdout" : "pooled", verdict, at: input.at, why: why.slice(0, 300) }
    if (to !== prev) changes.push({ option, from: prev, to, n, verdict, why })
  }
  return { domain: input.domain, metric: input.metric, weights, frozen, negativeControl: { a: A.length, b: B.length, significance: aa, passed }, changes, lowSample, dropped }
}

export interface BoundedLearningRun { ok: boolean; written: boolean; frozen: string | null; updates: BoundedLearningUpdate[]; errors: string[]; policyVersion: number | null }

/**
 * The weekly bounded update for ONE tenant (rides runStrategyLearning — app/api/cron/network-intelligence, per tenant). Every read is
 * pinned to brokerageId; a refused read skips that domain (said), never learns from zeros. Fails closed: an unreadable experiments
 * policy writes nothing; the kill switch or `disabled ⊇ ["bounded_learning"]` freezes every weight (re-checked inside the write).
 * @proofSeam scripts/wave159-ql-guard.ts and scripts/outcome-learning-guard.ts drive it for one tenant; its production caller is runStrategyLearning below (this file), which the network-intelligence cron reaches.
 */
export async function runBoundedLearning(svc: Svc, brokerageId: string, opts: { now?: Date; windowDays?: number } = {}): Promise<BoundedLearningRun> {
  const run: BoundedLearningRun = { ok: false, written: false, frozen: null, updates: [], errors: [], policyVersion: null }
  if (!brokerageId) { run.errors.push("no brokerage"); return run }
  const now = opts.now ?? new Date()
  const sinceIso = new Date(now.getTime() - (opts.windowDays ?? 90) * 86_400_000).toISOString()
  const policy = await loadExperimentPolicy(svc, brokerageId)
  if (!policy.readable) { run.errors.push("the experiments policy could not be read — nothing learned, nothing written"); return run }
  if (policy.killSwitch || policy.disabled.includes(BOUNDED_LEARNING.key)) { run.ok = true; run.frozen = policy.killSwitch ? "the experiments kill switch is on — no weight moves" : "bounded learning is disabled for this brokerage — no weight moves"; return run }
  const inputs: Array<{ domain: LearningDomain; metric: "engagement" | "delivery"; observations: LearningObservation[] }> = []
  // Plays — ENGAGEMENT: one subject, one best outcome (OUTCOME_RANK); landed = a response, appointment or move (rank ≥ engaged).
  const mv = await svc.from("movement_signals").select("id, contact_id, lead_id, outcome, decision, moment")
    .eq("brokerage_id", brokerageId).not("outcome", "is", null).gte("outcome_at", sinceIso).limit(LEDGER_LIMIT)
  if (mv.error) run.errors.push(`movement_signals: ${mv.error.message} — readiness plays not learned this run`)
  else {
    const best = new Map<string, { option: string; outcome: string; holdout: boolean }>()
    for (const r of (mv.data ?? []) as Array<{ id: string; contact_id: string | null; lead_id: string | null; outcome: string; decision: { holdout?: { arm?: string } } | null; moment: { recommended?: { play?: string } } | null }>) {
      const subject = r.contact_id ?? r.lead_id ?? r.id
      const cur = best.get(subject)
      if (!cur || (OUTCOME_RANK[r.outcome] ?? 0) > (OUTCOME_RANK[cur.outcome] ?? 0)) best.set(subject, { option: String(r.moment?.recommended?.play ?? "none"), outcome: r.outcome, holdout: r.decision?.holdout?.arm === "holdout" })
    }
    inputs.push({ domain: "readiness_play", metric: "engagement", observations: [...best.entries()].map(([subject, b]) => ({ option: b.option, subject, good: (OUTCOME_RANK[b.outcome] ?? 0) >= (OUTCOME_RANK.engaged ?? 4), harm: b.outcome === "opted_out" || b.outcome === "declined", holdout: b.holdout })) })
  }
  // Channels — DELIVERY: one touch per reconciled row; confirmed = the provider says it arrived.
  const rc = await svc.from("outcome_reconciliations").select("id, channel, verdict")
    .eq("brokerage_id", brokerageId).in("verdict", ["confirmed", "contradicted"]).gte("created_at", sinceIso).limit(LEDGER_LIMIT)
  if (rc.error) run.errors.push(`outcome_reconciliations: ${rc.error.message} — bundle channels not learned this run`)
  else inputs.push({ domain: "bundle_channel", metric: "delivery", observations: ((rc.data ?? []) as Array<{ id: string; channel: string | null; verdict: string }>).map((r) => ({ option: learningChannelFamily(r.channel), subject: r.id, good: r.verdict === "confirmed" })) })
  if (inputs.length === 0) return run
  const at = now.toISOString()
  // What a weight DOES (boundedChoice applies it only at its sample floor): a quiet week, a first week of low samples or a frozen run
  // changes nothing that applies, so it writes nothing and leaves no policy version — the low-sample verdicts ride back on the run.
  const sig = (w: LearnedWeights | undefined) => JSON.stringify(Object.entries(w ?? {}).filter(([, v]) => !!v && v.w !== 0).sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => [k, v!.w, v!.n >= BOUNDED_LEARNING.tenantMinSample]))
  const preview = inputs.map((i) => boundedLearningUpdate({ ...i, previous: policy.learned?.[i.domain] ?? {}, at }))
  if (preview.every((u) => sig(u.weights) === sig(policy.learned?.[u.domain]))) {
    run.ok = true; run.updates = preview; run.frozen = preview.find((u) => u.frozen)?.frozen ?? null; run.policyVersion = policy.version ?? null
    return run
  }
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  // The update is computed INSIDE the merge from the value it replaces, so each write moves a weight at most one step from what the
  // database held at write time (a concurrent writer is merged onto, never stepped twice); the kill switch is re-read there too.
  const write = await mergeBrokerageSettings(svc, brokerageId, (cur) => {
    const exp = (cur.experiments && typeof cur.experiments === "object" ? cur.experiments : {}) as Record<string, unknown>
    if (exp.kill_switch === true || (Array.isArray(exp.disabled) && exp.disabled.map(String).includes(BOUNDED_LEARNING.key))) { run.frozen = "the experiments policy was switched off before the write — nothing written"; run.updates = []; return {} }
    const prev = parseLearnedWeights(exp.learned)
    run.updates = inputs.map((i) => boundedLearningUpdate({ ...i, previous: prev[i.domain] ?? {}, at }))
    // Write only what MOVED what applies — a weight, or a sample falling below the floor (which must stop the weight applying).
    const moved = run.updates.filter((u) => sig(u.weights) !== sig(prev[u.domain]))
    if (moved.length === 0) return {}
    const learned = { ...((exp.learned && typeof exp.learned === "object" && !Array.isArray(exp.learned)) ? exp.learned as Record<string, unknown> : {}) }
    for (const u of moved) learned[u.domain] = u.weights
    return { experiments: { ...exp, learned } }
  }, { now: () => now, policy: { type: "manager", managerKey: "data_steward", reason: "bounded learning — the weekly per-tenant update of learned play and channel weights (lib/intelligence/strategy-learning.ts runBoundedLearning)" } })
  if (!write.ok) { run.errors.push(`learned weights not written: ${write.error}`); return run }
  run.ok = true
  run.written = (write.policyVersions ?? []).some((v) => v.key === "experiments")
  run.frozen = run.frozen ?? (run.updates.find((u) => u.frozen)?.frozen ?? null)
  run.policyVersion = write.policyVersions.find((v) => v.key === "experiments")?.version ?? null
  return run
}

const MAX_STRATEGIES = 6

/**
 * The weekly learner (app/api/cron/network-intelligence/route.ts, per tenant AFTER the benchmark
 * aggregation): every pair of the tenant's most-exposed strategies is compared at tenant and platform scope;
 * a significant tenant verdict becomes ONE improvement proposal (subject strategy_choice:<a>|<b>) a human
 * approves on the Manager Trust page. Idempotent: an open proposal on the same subject is reused.
 */
export async function runStrategyLearning(svc: Svc, brokerageId: string, opts: { windowDays?: number; now?: Date } = {}): Promise<StrategyLearningRun> {
  const run: StrategyLearningRun = { strategies: 0, pairs: 0, proposed: 0, existing: 0, errors: [] }
  const windowDays = opts.windowDays ?? 90
  const sinceIso = new Date((opts.now ?? new Date()).getTime() - windowDays * 86_400_000).toISOString()
  // WAVE 150 (150JNAD, 150AD): movement outcome learning rides the same weekly per-tenant run. A significant treated-vs-holdout
  // verdict becomes ONE improvement proposal (subject movement_outreach_lift) a human approves — never an automatic change.
  const mv = await tenantMovementOutcomeLearning(svc, brokerageId, { sinceIso })
  if (!mv.ok) run.errors.push(mv.error)
  else {
    const h = mv.learning.holdout
    run.movement = { rows: mv.rows, cells: mv.learning.cells.length, holdoutVerdict: h.significance.verdict, spendPerIncrementalMove: h.spendPerIncrementalMove, learning: mv.learning }
    if (h.significance.verdict === "a_better" || h.significance.verdict === "b_better") {
      const { proposeImprovement } = await import("@/lib/kernel/improvement-proposals")
      const w = await proposeImprovement(svc, {
        brokerageId, subjectKind: "strategy", subjectKey: "movement_outreach_lift:treated|holdout", proposer: "strategy_learning",
        proposedChange: { statement: h.significance.verdict === "a_better" ? `Movement-signal outreach adds confirmed moves over the independent holdout — ${h.why}` : `Movement-signal outreach does NOT beat the independent holdout — review the plays (${h.significance.why})`, windowDays, holdout: h, cells: mv.learning.cells.filter((c) => c.dimension !== "source").slice(0, 40) },
        evidenceRefs: [{ kind: "movement_signals.outcome", window_days: windowDays }, { kind: "experiment", key: "movement_outreach_holdout" }],
      })
      if (!w.ok) run.errors.push(w.error)
      else if (w.existing) run.existing++
      else run.proposed++
    }
  }
  // WAVE 159 (lane QL): the bounded weight update rides the same weekly per-tenant run (its own reads, floors and controls).
  // Never throws into the weekly run: a failure here is reported, and the strategy comparison below still runs.
  try {
    const bounded = await runBoundedLearning(svc, brokerageId, { now: opts.now, windowDays })
    run.bounded = bounded
    for (const e of bounded.errors) run.errors.push(`bounded learning: ${e}`)
  } catch (e) {
    run.errors.push(`bounded learning threw: ${e instanceof Error ? e.message : String(e)} — no weight written`)
  }
  const all = await tenantStrategyStats(svc, brokerageId, { sinceIso })
  if (!all.ok) { run.errors.push(all.error); return run }
  const top = [...all.stats].sort((x, y) => y.exposures - x.exposures).filter((s) => s.exposures > 0).slice(0, MAX_STRATEGIES)
  run.strategies = top.length
  if (top.length < 2) return run
  const platform = await platformStrategyStats(svc, top.map((s) => s.ref))
  const pStats = new Map<string, { exposures: number; conversions: number }>()
  if (platform.ok) platform.stats.forEach((s) => { if (s) pStats.set(s.ref, s) })
  else run.errors.push(`platform cells: ${platform.error}`)
  const { proposeImprovement } = await import("@/lib/kernel/improvement-proposals")
  for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) {
    const [sa, sb] = [top[i], top[j]].sort((x, y) => x.ref.localeCompare(y.ref))
    run.pairs++
    const tenantSig = strategySignificance(sa, sb)
    const pa = pStats.get(sa.ref), pb = pStats.get(sb.ref)
    const platformSig = pa && pb ? strategySignificance(pa, pb) : null
    const finding = strategyFinding(sa.ref, sb.ref, tenantSig, platformSig)
    if (!finding) continue
    const w = await proposeImprovement(svc, {
      brokerageId, subjectKind: "strategy", subjectKey: `strategy_choice:${sa.ref}|${sb.ref}`, proposer: "strategy_learning",
      proposedChange: { winner: finding.winner, loser: finding.loser, statement: finding.statement, divergesFromPlatform: finding.divergesFromPlatform, windowDays, tenant: { a: sa, b: sb, significance: tenantSig }, platform: platformSig ? { a: pa, b: pb, significance: platformSig } : null },
      evidenceRefs: [{ kind: "agent_action_ledger.detail.strategy", window_days: windowDays }, ...(platformSig ? [{ kind: "network_benchmarks", metric: "strategy_conversion" }] : [])],
    })
    if (!w.ok) { run.errors.push(w.error); continue }
    if (w.existing) run.existing++
    else run.proposed++
  }
  return run
}

/**
 * The strategy engine's LEARNED-PERFORMANCE reader (wave 107 integration — the 107E selection seam's default).
 * Tenant stats come from tenantStrategyStats (the one attribution reader, ledger detail.strategy); the
 * platform benchmark from the published network cells (metric strategy_conversion — k-anonymous, no tenant
 * rows). `score` in [0,1] = the tenant's conversion relative to the network (½ = at benchmark), or the raw
 * rate scaled when no cell is published. A refused read THROWS so the engine reports "refused", never 0.
 */
export async function strategyLearningForSelection(
  brokerageId: string,
  keys: string[],
  client: Svc,
): Promise<{
  performance: Record<string, { score: number; sample: number; benchmarkRate: number | null; tenantRate: number | null; source: string }>
  history: Record<string, { sample: number; conversionRate: number | null; benchmarkRate: number | null }>
  benchmarks: Record<string, { conversionRate: number | null; sample: number }>
}> {
  const since = new Date(Date.now() - 90 * 86_400_000).toISOString()
  const t = await tenantStrategyStats(client, brokerageId, { sinceIso: since, wanted: keys })
  if (!t.ok) throw new Error(t.error)
  const { readNetworkBenchmarks } = await import("@/lib/intelligence/network-benchmarks")
  const nb = await readNetworkBenchmarks(client, { metric: "strategy_conversion" })
  const benchmarks: Record<string, { conversionRate: number | null; sample: number }> = {}
  if (nb.ok) for (const c of nb.cells) if (c.strategy_key && keys.includes(c.strategy_key)) benchmarks[c.strategy_key] = { conversionRate: c.rate ?? null, sample: Number(c.sample_size ?? 0) }
  const performance: Record<string, { score: number; sample: number; benchmarkRate: number | null; tenantRate: number | null; source: string }> = {}
  const history: Record<string, { sample: number; conversionRate: number | null; benchmarkRate: number | null }> = {}
  for (const key of keys) {
    const rows = t.stats.filter((s) => s.ref === key || s.ref.startsWith(`${key}@`))
    const exposures = rows.reduce((n, s) => n + s.exposures, 0)
    const conversions = rows.reduce((n, s) => n + s.conversions, 0)
    const rate = exposures > 0 ? conversions / exposures : null
    const bench = benchmarks[key]?.conversionRate ?? null
    history[key] = { sample: exposures, conversionRate: rate, benchmarkRate: bench }
    if (rate === null) continue
    const score = bench && bench > 0 ? Math.max(0, Math.min(1, rate / bench / 2)) : Math.max(0, Math.min(1, rate * 5))
    performance[key] = { score, sample: exposures, benchmarkRate: bench, tenantRate: rate, source: bench !== null ? "tenant vs network strategy_conversion" : "tenant only (no published network cell)" }
  }
  return { performance, history, benchmarks }
}
