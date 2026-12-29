/**
 * EXPERIMENT ASSIGNMENT — the ONE deterministic arm picker (wave 101, lane 101B; gap map row 20).
 *
 * OWNER LAW 2 (one canonical path). Before this, the only subject-level split in the repo was
 * lib/campaign-sequences/ab-variant.ts assignAbVariant — a Math.random() 50/50 at enrollment, so
 * the same person re-enrolled could land in either arm and nothing could replay WHY they got B.
 * It now delegates here. The direct-mail Thompson bandit (lib/direct-mail/variant-bandit.ts
 * pickVariantArm) is NOT a fixed-weight experiment — it is an adaptive allocator that learns per
 * cohort — so it keeps its own sampler and only RECORDS its arm through experimentLedgerDetail
 * (same ledger key, so 100A attribution rolls it up beside the A/B arms).
 *
 *   arm = stable hash(brokerageId, subjectId, experimentKey) → [0,1) → weighted arm walk.
 *
 * PURE except loadExperimentPolicy. No Math.random, no clock: the same inputs give the same arm
 * on every server, every replay.
 *
 * DEFINITIONS live in EXPERIMENT_DEFINITIONS below (code, like the reason-code vocabulary). No
 * live table fits a generic weighted-arm definition: content_ab_tests is a two-content-row race
 * with agent_id NOT NULL (app/actions/ai-content-generation.tsx), feature_flags is the platform
 * entitlement catalogue (no tenant, no arms). The per-INSTANCE switch stays where it already
 * lives (campaign_sequences.is_ab_test turns a sequence's A/B on). No migration (m697 unused).
 *
 * KILL SWITCH — per tenant, in POLICY: brokerage_settings.settings.experiments
 *   { kill_switch: boolean, disabled: string[] }  (writer: app/actions/flight-recorder.ts
 *   setExperimentKillSwitch through mergeBrokerageSettings). A killed / disabled / UNREADABLE
 *   policy assigns CONTROL (fail closed: "nobody checked" never renders as "experiment on").
 *   MERGE POINT (lane 101A, versioned tenant policy): loadExperimentPolicy is the single read —
 *   when 101A's versioned policy reader lands, swap its body onto that reader; callers do not move.
 */

export interface ExperimentArm {
  key: string
  /** Relative weight (any positive number; normalised over the arms). */
  weight: number
}

export interface ExperimentDefinition {
  key: string
  description: string
  /** The arm a disabled / killed / unreadable experiment assigns. Must be one of `arms`. */
  control: string
  arms: readonly ExperimentArm[]
  /** Where the per-instance ON switch lives (prose — the reader is the caller). */
  instanceSwitch: string
}

export const EXPERIMENT_DEFINITIONS = Object.freeze({
  sequence_ab: {
    key: "sequence_ab",
    description: "Campaign sequence copy A/B — the step row whose ab_variant matches the enrollment's arm is sent (lib/campaign-sequences/ab-variant.ts pickStepVariant).",
    control: "A",
    arms: Object.freeze([{ key: "A", weight: 50 }, { key: "B", weight: 50 }]),
    instanceSwitch: "campaign_sequences.is_ab_test",
  },
} satisfies Record<string, ExperimentDefinition>)

/** FNV-1a 32 + murmur3 fmix32 avalanche → [0, 1). Pure, platform-independent (no node:crypto, so a
 *  client bundle that reaches ab-variant.ts still builds). */
function stableUnit(...parts: string[]): number {
  let h = 0x811c9dc5
  const s = parts.join("␟")
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 0x01000193)
  }
  h ^= h >>> 16
  h = Math.imul(h, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  h ^= h >>> 16
  return (h >>> 0) / 0x1_0000_0000
}

export type AssignmentReason = "assigned" | "provided" | "instance_off" | "kill_switch" | "disabled" | "policy_unreadable" | "no_subject"

export interface ExperimentAssignment {
  /** The experiment instance key (`<definition>` or `<definition>:<instance>`) — what the ledger records. */
  key: string
  arm: string
  control: boolean
  reason: AssignmentReason
}

export interface ExperimentPolicy {
  /** false = the policy read was refused → every experiment assigns control. */
  readable: boolean
  killSwitch: boolean
  disabled: readonly string[]
  /** 102D — the live version of the `experiments` policy (tenant_policy_versions, lib/kernel/tenant-policy.ts
   *  currentPolicyVersion): 0 = never changed through the versioned writer; null = the version read was refused. */
  version?: number | null
  /** Wave 108 (108F) — the experiment CLASSES a human allowed to DEPLOY autonomously
   *  (settings.experiments.autonomous_classes; lib/kernel/experiment-pipeline.ts EXPERIMENT_CLASSES).
   *  DEFAULT NONE: absent / unreadable = every experiment waits for a human. */
  autonomousClasses?: readonly string[]
  /** Wave 108 (108F) — PROMOTED experiments: the winning arm now serves the whole cohort
   *  (settings.experiments.adopted[<experiment key>] = { arm, control_sequence_id, treatment_sequence_id }),
   *  written only by the proposal promotion (improvement-proposals.ts applyChange → mergeBrokerageSettings). */
  adopted?: Readonly<Record<string, { arm: string; control_sequence_id?: string | null; treatment_sequence_id?: string | null; contact_types?: string[] | null }>>
  /** Wave 159 (lane QL): the tenant's BOUNDED learned weights per learning domain (settings.experiments.learned), written only by
   *  lib/intelligence/strategy-learning.ts runBoundedLearning. Parsed through the option whitelist (LEARNING_DOMAINS) — any other key
   *  (an audience, a zip, a trait) is dropped on read, so a stored weight can never name a targeting attribute. */
  learned?: Readonly<Record<string, LearnedWeights>>
}

/** The registered tenant policy key the kill switch lives under (TENANT_POLICY_SETTINGS_KEYS). */
export const EXPERIMENTS_POLICY_KEY = "experiments"

/** PURE. The tenant's experiment policy from brokerage_settings.settings (any shape; unknown → on). */
function experimentPolicyFromSettings(settings: unknown): ExperimentPolicy {
  const exp = (settings && typeof settings === "object" ? (settings as Record<string, unknown>).experiments : null) as Record<string, unknown> | null | undefined
  if (!exp || typeof exp !== "object") return { readable: true, killSwitch: false, disabled: [], version: null, autonomousClasses: [], adopted: {}, learned: {} }
  const adopted = exp.adopted && typeof exp.adopted === "object" && !Array.isArray(exp.adopted) ? (exp.adopted as ExperimentPolicy["adopted"]) : {}
  return {
    readable: true,
    killSwitch: exp.kill_switch === true,
    disabled: Array.isArray(exp.disabled) ? exp.disabled.map(String) : [],
    version: null,
    autonomousClasses: Array.isArray(exp.autonomous_classes) ? exp.autonomous_classes.map(String) : [],
    adopted,
    learned: parseLearnedWeights(exp.learned),
  }
}

// ── BOUNDED LEARNING (wave 159, lane QZ/QL — gates QZ15 · RA03 · RA08) ────────────────────────────────────────────────────────────
// Replaces the two per-contact THRESHOLD rules ("unanswered ≥ 2 and never landed" in lib/intent/moving-moments.ts
// recommendReadinessPlay; "contradicted ≥ 2 and never confirmed" in lib/direct-mail/orchestrate-bundle-send.ts chooseNextBundleItem)
// with ONE bounded scorer both sites call. Two sources of evidence, kept apart (directive §6 "distinguish per-contact relevance
// from aggregate tenant learning"):
//   · THIS PERSON's measured outcomes of each option (first-party, reconciled) — a Beta(1,1) posterior, applied only at
//     ≥ contactMinSample outcomes, capped at ±contactCap. Where a person has a record for an option, it REPLACES the tenant's weight
//     for that option (their own record outranks the aggregate; a disagreement is reported as a conflict).
//   · THE TENANT's learned weight per option (settings.experiments.learned — lib/intelligence/strategy-learning.ts runBoundedLearning:
//     ≥ tenantMinSample per arm, a holdout / pooled baseline, an A/A negative control, a harm guardrail, ≤ maxStep per update, ±maxWeight)
//     applied only when the stored sample meets tenantMinSample. Never another tenant's: the weights live in THIS tenant's settings.
// The baseline (what the context picks with nothing learned) keeps an INERTIA bonus. Learning moves the pick only when the baseline
// itself carries negative evidence AND the destination carries positive evidence; it ranks ELIGIBLE options only — a learned weight
// on an option the gates closed is reported as ignored, never applied (consent, audience and targeting never widen). When every
// eligible option is measured negative and none positive, the choice is EXHAUSTED — the caller waits / stops instead of knocking again.

export const BOUNDED_LEARNING = Object.freeze({
  /** The experiments-policy key that switches learned weights off for a tenant (settings.experiments.disabled ⊇ ["bounded_learning"]). */
  key: "bounded_learning",
  /** A person's own record: fewer outcomes of an option than this is not a pattern (one miss is never learned from). */
  contactMinSample: 2,
  /** The most a person's own record can move one option's score. */
  contactCap: 0.6,
  /** A tenant weight applies only when its stored sample (per arm) meets this — and the learner only moves it at that sample. */
  tenantMinSample: 30,
  /** The most ONE learning update can move ONE tenant weight. */
  maxStep: 0.15,
  /** A tenant weight never leaves ±maxWeight. */
  maxWeight: 0.5,
  /** The context's own choice keeps this head start — weak or thin evidence never moves it, one week's update alone cannot. */
  inertia: 0.35,
})

/** The learning domains and the ONLY option keys each may carry (anything else is dropped on read and on write). */
export const LEARNING_DOMAINS = Object.freeze({
  readiness_play: Object.freeze(["invite", "explain", "match", "clarify"]),
  bundle_channel: Object.freeze(["email", "sms", "voice", "mail"]),
} as const)
export type LearningDomain = keyof typeof LEARNING_DOMAINS

/** One stored tenant weight: the value, the sample it rests on, what was measured against what, and why it moved (or did not). */
export interface LearnedWeight {
  w: number
  /** The option's sample in the learner's window (subjects for plays, touches for channels). Below tenantMinSample → not applied. */
  n: number
  /** "engagement" (a response, appointment or move) / "delivery" (provider-confirmed arrival) — never mixed. */
  metric: string
  /** "holdout" / "pooled" — the comparison the verdict was made against. */
  baseline: string
  verdict: string
  at: string | null
  why: string
}
export type LearnedWeights = Readonly<Partial<Record<string, LearnedWeight>>>

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

/** PURE. The whitelisted, bounded weights from settings.experiments.learned (unknown domains / options / shapes dropped) — the ONE parser,
 *  used by the policy read and by the learner's write (lib/intelligence/strategy-learning.ts runBoundedLearning). */
export function parseLearnedWeights(raw: unknown): Record<string, LearnedWeights> {
  const out: Record<string, LearnedWeights> = {}
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out
  for (const [domain, allowed] of Object.entries(LEARNING_DOMAINS) as Array<[LearningDomain, readonly string[]]>) {
    const d = (raw as Record<string, unknown>)[domain]
    if (!d || typeof d !== "object" || Array.isArray(d)) continue
    const weights: Record<string, LearnedWeight> = {}
    for (const option of allowed) {
      const v = (d as Record<string, unknown>)[option] as Record<string, unknown> | undefined
      if (!v || typeof v !== "object" || typeof v.w !== "number" || !Number.isFinite(v.w)) continue
      weights[option] = {
        w: clamp(v.w, -BOUNDED_LEARNING.maxWeight, BOUNDED_LEARNING.maxWeight), n: Number.isFinite(Number(v.n)) ? Math.max(0, Math.floor(Number(v.n))) : 0,
        metric: String(v.metric ?? "unknown"), baseline: String(v.baseline ?? "unknown"), verdict: String(v.verdict ?? "unknown"), at: typeof v.at === "string" ? v.at : null, why: String(v.why ?? "").slice(0, 300),
      }
    }
    out[domain] = weights
  }
  return out
}

/** PURE. The tenant's learned weights for one domain — NONE when the policy is unreadable, killed, or bounded learning is disabled. */
export function learnedWeightsFor(policy: ExperimentPolicy | null | undefined, domain: LearningDomain): { weights: LearnedWeights; why: string | null } {
  if (!policy || !policy.readable) return { weights: {}, why: "the experiments policy is unreadable — no learned weight applies" }
  if (policy.killSwitch) return { weights: {}, why: "the experiments kill switch is on — no learned weight applies" }
  if (policy.disabled.includes(BOUNDED_LEARNING.key)) return { weights: {}, why: "bounded learning is disabled for this brokerage" }
  return { weights: policy.learned?.[domain] ?? {}, why: null }
}

/** A person's measured outcomes of one option: `good` landed / reached them, `bad` went unanswered / never arrived. */
export interface OutcomeTally { good: number; bad: number }

export interface BoundedChoiceScore { option: string; eligible: boolean; person: number; personN: number; tenant: number; tenantN: number; score: number; source: "person" | "tenant" | "none" }

export interface BoundedChoice {
  /** The chosen option (the baseline unless learning moved it); null when nothing is eligible. */
  pick: string | null
  baseline: string | null
  moved: boolean
  /** Every eligible option is measured negative and none positive — nothing has landed; the caller waits or stops. */
  exhausted: boolean
  /** "person" / "tenant" — what moved (or exhausted) the pick; null when nothing learned applied. */
  movedBy: "person" | "tenant" | null
  scores: BoundedChoiceScore[]
  /** Learned evidence that did NOT apply, each with why (an ineligible option, a sample below the floor). */
  ignored: string[]
  /** The person's own record and the tenant aggregate disagree in direction on an option (the person's record decides for them). */
  conflicts: string[]
}

/**
 * PURE — THE bounded scorer. `order` is the options in the context's preference order (the first ELIGIBLE one is the baseline);
 * `eligible` is the gates' verdict — learning never adds an option to it.
 * @proofSeam scripts/wave159-ql-guard.ts drives it directly; its production callers are lib/intent/moving-moments.ts
 * recommendReadinessPlay and lib/direct-mail/orchestrate-bundle-send.ts chooseNextBundleItem.
 */
export function boundedChoice(input: { order: readonly string[]; eligible: (option: string) => boolean; person?: Readonly<Partial<Record<string, OutcomeTally>>> | null; tenant?: LearnedWeights | null }): BoundedChoice {
  const L = BOUNDED_LEARNING
  const ignored: string[] = [], conflicts: string[] = []
  const scores: BoundedChoiceScore[] = input.order.map((option) => {
    const ok = input.eligible(option)
    const t = input.person?.[option], n = t ? Math.max(0, t.good) + Math.max(0, t.bad) : 0
    const tw = input.tenant?.[option] ?? null
    if (!ok) {
      if (n > 0 || tw) ignored.push(`${option}: not eligible here — learned evidence never opens a gate`)
      return { option, eligible: false, person: 0, personN: n, tenant: 0, tenantN: tw?.n ?? 0, score: Number.NEGATIVE_INFINITY, source: "none" as const }
    }
    // The person's record: Beta(1,1) posterior mean, centred and scaled to ±1, capped — applied only at the contact floor.
    const person = t && n >= L.contactMinSample ? clamp(2 * ((t.good + 1) / (n + 2) - 0.5), -L.contactCap, L.contactCap) : 0
    if (t && n > 0 && n < L.contactMinSample) ignored.push(`${option}: ${n} outcome with this person — below the floor of ${L.contactMinSample}, not a pattern`)
    let tenant = 0
    if (tw && tw.n >= L.tenantMinSample) tenant = clamp(tw.w, -L.maxWeight, L.maxWeight)
    else if (tw && tw.w !== 0) ignored.push(`${option}: the brokerage's weight rests on ${tw.n} outcomes — below the floor of ${L.tenantMinSample}, not applied`)
    if (person !== 0 && tenant !== 0 && Math.sign(person) !== Math.sign(tenant)) conflicts.push(`${option}: their own record points ${person > 0 ? "for" : "against"} it while the brokerage-wide record points ${tenant > 0 ? "for" : "against"} — their own record decides for them`)
    const applied = person !== 0 ? person : tenant
    return { option, eligible: true, person, personN: n, tenant, tenantN: tw?.n ?? 0, score: applied, source: person !== 0 ? "person" as const : tenant !== 0 ? "tenant" as const : "none" as const }
  })
  const live = scores.filter((s) => s.eligible)
  const base = live[0] ?? null
  if (!base) return { pick: null, baseline: null, moved: false, exhausted: false, movedBy: null, scores, ignored, conflicts }
  const total = (s: BoundedChoiceScore) => s.score + (s === base ? L.inertia : 0)
  // A destination needs POSITIVE evidence: an applied weight above zero, or — where nothing applied — at least one outcome that
  // landed with this person and more landed than not (a fact that makes it a place to go, never a weight of its own).
  const landedOnce = (o: string) => { const t = input.person?.[o]; return !!t && t.good >= 1 && t.good > t.bad }
  const positive = (s: BoundedChoiceScore) => s.score > 0 || (s.score === 0 && landedOnce(s.option))
  // Learning moves the pick only off a baseline that carries NEGATIVE evidence — positive evidence elsewhere never displaces an
  // untried baseline (the author's / the context's choice stands until it is measured against).
  const dest = base.score < 0 ? live.filter((s) => s !== base && positive(s) && total(s) > total(base)).sort((a, b) => total(b) - total(a))[0] ?? null : null
  const movedBy = base.source === "none" ? null : base.source
  if (dest) return { pick: dest.option, baseline: base.option, moved: true, exhausted: false, movedBy, scores, ignored, conflicts }
  // Exhausted respects the same inertia: one week's tenant update alone never turns the context's choice into a wait.
  const exhausted = total(base) < 0 && live.every((s) => s.score < 0)
  return { pick: base.option, baseline: base.option, moved: false, exhausted, movedBy: exhausted ? movedBy : null, scores, ignored, conflicts }
}

/** PURE. A stable share in [0, 1) for a subject — the negative-control (A/A) split the learner uses (no clock, no random). */
export function stableShare(...parts: string[]): number {
  return stableUnit(...parts)
}

/** PURE. ONE meaning of "the same channel" for learning: every mail piece is mail, a voice drop is voice, a portal push is in-app.
 *  Used by the bundle chooser (item channels) and by the tenant learner (outcome_reconciliations channels) — one vocabulary. */
export function learningChannelFamily(channel: string | null | undefined): string {
  const c = String(channel ?? "")
  if (c.startsWith("direct_mail")) return "mail"
  if (c === "voicedrop" || c === "voice_drop" || c === "voice") return "voice"
  if (c === "portal_push") return "in_app"
  return c
}

/**
 * PURE — THE assignment. Deterministic over (brokerageId, subjectId, instance key).
 *   · `provided` (a valid arm a human chose) wins;
 *   · instance off (e.g. a sequence that is not is_ab_test) → no experiment (null);
 *   · policy unreadable / kill switch / this definition disabled → CONTROL, with the reason;
 *   · no subject to hash → CONTROL (an unhashable subject is never randomised).
 */
export function assignExperimentArm(input: {
  definition: ExperimentDefinition
  brokerageId: string
  subjectId: string | null | undefined
  instance?: string | null
  instanceOn: boolean
  policy: ExperimentPolicy
  provided?: string | null
}): ExperimentAssignment | null {
  const d = input.definition
  const key = input.instance ? `${d.key}:${input.instance}` : d.key
  const armKeys = d.arms.map((a) => a.key)
  if (input.provided && armKeys.includes(input.provided)) {
    return { key, arm: input.provided, control: input.provided === d.control, reason: "provided" }
  }
  if (!input.instanceOn) return null
  const control = (reason: AssignmentReason): ExperimentAssignment => ({ key, arm: d.control, control: true, reason })
  if (!input.policy.readable) return control("policy_unreadable")
  if (input.policy.killSwitch) return control("kill_switch")
  if (input.policy.disabled.includes(d.key) || input.policy.disabled.includes(key)) return control("disabled")
  if (!input.brokerageId || !input.subjectId) return control("no_subject")
  const total = d.arms.reduce((s, a) => s + (a.weight > 0 ? a.weight : 0), 0)
  if (!(total > 0)) return control("disabled")
  const u = stableUnit(input.brokerageId, input.subjectId, key) * total
  let acc = 0
  for (const a of d.arms) {
    if (!(a.weight > 0)) continue
    acc += a.weight
    if (u < acc) return { key, arm: a.key, control: a.key === d.control, reason: "assigned" }
  }
  const last = [...d.arms].reverse().find((a) => a.weight > 0)!
  return { key, arm: last.key, control: last.key === d.control, reason: "assigned" }
}

/** The ledger `detail` fragment for an assignment — `detail.experiment = { key, arm }` is what
 *  lib/intelligence/roi-ledger.ts attributeOutcomesToLedger rolls up as byExperimentArm. */
export function experimentLedgerDetail(a: { key: string; arm: string } | null | undefined): { experiment?: { key: string; arm: string } } {
  return a && a.key && a.arm ? { experiment: { key: a.key, arm: a.arm } } : {}
}

/**
 * The ONE read of the tenant's experiment policy (brokerage_settings.settings.experiments). The
 * caller passes a client it has already gated / a service client on a server path. FAIL CLOSED: a
 * refused read returns readable:false, which assigns control everywhere.
 */
export async function loadExperimentPolicy(svc: { from: (t: string) => any }, brokerageId: string): Promise<ExperimentPolicy> {
  if (!brokerageId) return { readable: false, killSwitch: true, disabled: [], version: null }
  try {
    const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { readable: false, killSwitch: true, disabled: [], version: null }
    const policy = experimentPolicyFromSettings((data as { settings?: unknown } | null)?.settings ?? null)
    // 102D — the version rides with the value so a ledger row can say `experiments@<n>` (dynamic
    // import: this module is reachable from a client bundle through ab-variant.ts).
    const { currentPolicyVersion } = await import("@/lib/kernel/tenant-policy")
    const v = await currentPolicyVersion(svc, brokerageId, EXPERIMENTS_POLICY_KEY)
    return { ...policy, version: v.ok ? v.version : null }
  } catch {
    return { readable: false, killSwitch: true, disabled: [], version: null }
  }
}
