// lib/video/format-learning.ts
//
// FORMAT LEARNING — the Video Director becomes SELF-IMPROVING. The Director's
// selectVideoFormat + musicMoodForSituation are EXPERT RULES (a sensible default
// per situation). This module is the learning loop that lets REAL outcomes tune
// those choices PER BROKERAGE — but only once the data is strong, and never by
// fabricating a signal or overriding the expert default on thin evidence.
//
// It mirrors the gating PHILOSOPHY of lib/kernel/outcome-learning.ts exactly:
//   · outcome-learning trusts a manager UNTIL a real sample (≥ MIN_DECISIONS=10)
//     proves it below TRUST_THRESHOLD. Trusted-until-proven, honest on thin data.
//   · format-learning keeps the expert DEFAULT format UNTIL a competing option
//     for the same situation has a real sample (≥ MIN_FORMAT_SAMPLE) AND beats the
//     default by a clear MARGIN. Default-until-out-performed, honest on thin data.
//
// THE REAL SIGNALS (no fabrication — every number traces to a row):
//   (a) QR SCANS — the Director stamps video_metadata.qr_code_id on each staged
//       ai_video_projects row (commissionVideo). qr_scan_events accrue to that
//       qr_codes row. Scans = real audience action (someone pointed a phone at the
//       outro and tapped through). Counted per qr_code_id, tenant-scoped.
//   (b) SOCIAL ENGAGEMENT — when the video's video_url is distributed, the post's
//       engagement_data accrues on social_posts (lib/kernel/video.ts
//       loadVideoPerformance reads exactly this: media_urls contains video_url →
//       sum engagement_data.{views,engagement,comments,shares}). Same source here.
//
// THE DIMENSIONS we group by are the ones the Director already stamps on the row:
//   video_type (kind), video_metadata.target_channels (channel), composition_id,
//   music_mood — so a learned recommendation is "for THIS kind on THIS channel,
//   composition X with mood Y has out-converted the default".
//
// PURITY: scoreFormatOutcomes + recommendFormatAdjustment are PURE (no I/O). Only
// loadFormatOutcomes touches the DB (read-only, tenant-scoped). NOT server-only —
// the simulator imports the pure functions directly (tsx is not a Server Component).

import type { createServiceClient } from "@/lib/supabase/service"
import type { SelectedFormat, TargetChannel, MusicMood } from "@/lib/video/video-director"
import { BODY_TREATMENTS, checkRuleOverrideBounds, resolvePurposeRule, type BodyTreatment, type BodyVisualRuleOverride } from "@/lib/video/body-visual-model"
import type { VideoPurpose } from "@/lib/video/duration-model"

type Svc = ReturnType<typeof createServiceClient>

// ── GATES (mirror outcome-learning's MIN_DECISIONS / TRUST_THRESHOLD) ─────────

/** A competing format needs at least this many sampled VIDEOS before it can
 *  override the expert default. Mirrors MIN_DECISIONS=10 — a real sample, not a
 *  lucky single hit. */
export const MIN_FORMAT_SAMPLE = 10

/** The learned winner must beat the default's performance by at least this much
 *  (absolute, on the 0..1 normalized score) before we override. A clear signal,
 *  not noise — analogous to demanding the rate fall clearly under TRUST_THRESHOLD
 *  before pausing initiative. */
export const FORMAT_MARGIN = 0.1

// ── CONTRACTS ────────────────────────────────────────────────────────────────

/** One raw, already-attributed video outcome — the row shape loadFormatOutcomes
 *  produces and scoreFormatOutcomes folds. Every field traces to a real row;
 *  scans + engagement are the measured signals. */
export interface VideoOutcomeRow {
  /** ai_video_projects.video_type — the Director's SituationKind, mapped. */
  kind: string
  /** The primary target channel this cut shipped for (first of target_channels). */
  channel: TargetChannel | string
  /** The Remotion composition id the Director chose. */
  compositionId: string
  /** The music mood the Director assigned. */
  mood: MusicMood | string
  /** Real QR scans accrued to this video's stamped qr_code_id. */
  scans: number
  /** Real social engagement summed from the distributed post(s) (views +
   *  engagement + comments + shares — the same fields loadVideoPerformance reads). */
  engagement: number
}

/** A scored (kind × channel × composition × mood) cell. `score` is normalized
 *  0..1 over the brokerage's own outcomes so it's comparable across cells. */
export interface FormatScore {
  kind: string
  channel: string
  compositionId: string
  mood: string
  /** Number of real videos that fell in this cell (the sample). */
  sample: number
  /** Total scans + engagement across the cell's videos (the raw signal). */
  totalScans: number
  totalEngagement: number
  /** Mean raw signal (scans + engagement) per video in this cell. */
  meanSignal: number
  /** meanSignal normalized to 0..1 against the busiest cell (max-scaled). The
   *  recommender compares cells on this — a relative measure of what converts. */
  score: number
}

/** The full scored map: keyed by the cell key, plus the max meanSignal used to
 *  normalize (so callers can reason about absolute strength too). */
export interface ScoredFormats {
  cells: Record<string, FormatScore>
  /** The largest meanSignal observed — the denominator for `score`. 0 = no data. */
  maxMeanSignal: number
}

/** A compact learned-format winner for the Marketing Agent's weekly snapshot. */
export interface TopFormat {
  kind: string
  channel: string
  composition: string
  mood: string
  sample: number
  meanSignal: number
}

/**
 * PURE: the top learned-format cells (composition × channel × mood per situation kind) by mean
 * signal, with a minimum sample so it's a real win not noise. This is how the Video Director's
 * format learning reaches the Marketing Agent — the Agent biases the week's renders toward proven
 * winners instead of always queuing the default composition.
 */
export function summarizeTopFormats(scored: ScoredFormats, opts?: { limit?: number; minSample?: number }): TopFormat[] {
  const minSample = opts?.minSample ?? 2
  const limit = opts?.limit ?? 3
  return Object.values(scored.cells)
    .filter((c) => c.sample >= minSample && c.meanSignal > 0)
    .sort((a, b) => b.meanSignal - a.meanSignal)
    .slice(0, limit)
    .map((c) => ({ kind: c.kind, channel: c.channel, composition: c.compositionId, mood: c.mood, sample: c.sample, meanSignal: Math.round(c.meanSignal * 100) / 100 }))
}

/** What recommendFormatAdjustment returns: either the untouched default or a
 *  learned override, ALWAYS with a human-readable WHY for the audit trail. */
export interface FormatRecommendation {
  /** "default" = expert rule kept (thin/tied data). "learned" = a real, gated win. */
  source: "default" | "learned"
  /** The composition id to actually use (default's, unless overridden). */
  compositionId: string
  /** The mood to actually use (default's, unless a learned mood override fires). */
  mood: MusicMood
  /** Human-readable explanation — rides video_metadata so the choice is auditable. */
  why: string
}

// ── KEYS ─────────────────────────────────────────────────────────────────────

/** Deterministic cell key. Lowercased so live-DB casing variance never splits a
 *  cell. */
function formatCellKey(
  kind: string, channel: string, compositionId: string, mood: string,
): string {
  return `${kind}|${channel}|${compositionId}|${mood}`.toLowerCase()
}

// ── LAYER 1 · PURE: SCORE ────────────────────────────────────────────────────

/**
 * scoreFormatOutcomes — PURE. Fold raw, attributed video outcomes into a scored
 * (kind × channel × composition × mood) map.
 *
 * The signal per video is scans + engagement — both REAL counts. We sum per cell,
 * take the MEAN per video (so a cell with many mediocre videos doesn't beat a cell
 * with a few great ones just on volume), then MAX-SCALE to 0..1 so cells are
 * comparable within the brokerage. No fabrication: an empty input → empty map,
 * maxMeanSignal 0 (the recommender then always returns the default).
 */
export function scoreFormatOutcomes(rows: VideoOutcomeRow[]): ScoredFormats {
  const acc: Record<string, FormatScore> = {}
  for (const r of rows) {
    const key = formatCellKey(r.kind, String(r.channel), r.compositionId, String(r.mood))
    const cell = acc[key] ?? {
      kind: r.kind, channel: String(r.channel), compositionId: r.compositionId, mood: String(r.mood),
      sample: 0, totalScans: 0, totalEngagement: 0, meanSignal: 0, score: 0,
    }
    cell.sample += 1
    cell.totalScans += Math.max(0, r.scans || 0)
    cell.totalEngagement += Math.max(0, r.engagement || 0)
    acc[key] = cell
  }

  let maxMeanSignal = 0
  for (const cell of Object.values(acc)) {
    cell.meanSignal = cell.sample > 0 ? (cell.totalScans + cell.totalEngagement) / cell.sample : 0
    if (cell.meanSignal > maxMeanSignal) maxMeanSignal = cell.meanSignal
  }
  for (const cell of Object.values(acc)) {
    cell.score = maxMeanSignal > 0 ? cell.meanSignal / maxMeanSignal : 0
  }

  return { cells: acc, maxMeanSignal }
}

// ── LAYER 1 · PURE: RECOMMEND (the gate) ─────────────────────────────────────

function fmtScore(n: number): string { return n.toFixed(2) }

/**
 * recommendFormatAdjustment — PURE, and the heart of the honesty contract.
 *
 * Returns the EXPERT DEFAULT unless a COMPETING option for THIS (kind × channel)
 * — a different composition than the default — has:
 *   1. a real sample (≥ MIN_FORMAT_SAMPLE), AND
 *   2. a score that beats the default cell by ≥ FORMAT_MARGIN.
 * Only then does it return the learned pick + a WHY naming the sample + the delta.
 *
 * Trust-the-default rules (every one returns source:"default"):
 *   · no scored data at all → default ("learning from real outcomes; none yet").
 *   · the default itself was never sampled and nothing clears the bar → default.
 *   · a competitor leads but on a thin sample (< MIN) → default (honest: not enough).
 *   · a competitor has the sample but the margin is thin/tied → default (noise).
 *
 * The default's own performance is read from its cell when present; when the
 * default was never run, the competitor must still clear MIN sample AND FORMAT_MARGIN
 * on the absolute normalized score (it must be a genuinely strong, well-sampled cell,
 * not merely "better than an unobserved default").
 */
export function recommendFormatAdjustment(
  situation: { kind: string; channel: TargetChannel | string },
  scored: ScoredFormats,
  // The fallback's composition id IS the Director's chosen format id, not a free
  // string: selectVideoFormatLearned (lib/video/video-director.ts:367) passes
  // `def.compositionId` straight from selectVideoFormat's SelectedFormat. Spelling
  // it `string` here let the two drift — rename or retype SelectedFormat's field
  // and this signature would keep compiling while silently accepting anything.
  // Pick<> ties them together without dragging the format's render flags
  // (needsAvatar/needsBroll/…) into a decision that does not use them.
  fallback: Pick<SelectedFormat, "compositionId"> & { mood: MusicMood },
): FormatRecommendation {
  const def: FormatRecommendation = {
    source: "default",
    compositionId: fallback.compositionId,
    mood: fallback.mood,
    why: "Using the expert default — learning from real video outcomes; not enough data to override yet.",
  }

  const cells = Object.values(scored.cells)
  if (cells.length === 0 || scored.maxMeanSignal <= 0) return def

  // The competing field: every cell for THIS (kind × channel), regardless of mood.
  const kind = situation.kind.toLowerCase()
  const channel = String(situation.channel).toLowerCase()
  const field = cells.filter((c) => c.kind.toLowerCase() === kind && c.channel.toLowerCase() === channel)
  if (field.length === 0) return def

  // The default's own observed performance (0 if the default was never run).
  const defaultCells = field.filter((c) => c.compositionId.toLowerCase() === fallback.compositionId.toLowerCase())
  const defaultScore = defaultCells.reduce((m, c) => Math.max(m, c.score), 0)

  // The strongest WELL-SAMPLED competitor (a DIFFERENT composition than the default).
  const competitors = field
    .filter((c) => c.compositionId.toLowerCase() !== fallback.compositionId.toLowerCase())
    .filter((c) => c.sample >= MIN_FORMAT_SAMPLE)
    .sort((a, b) => b.score - a.score)

  const top = competitors[0]
  if (!top) return def // no competitor with a real sample — keep the default, honestly.

  // The clear-margin gate: the learned pick must beat the default by ≥ FORMAT_MARGIN.
  if (top.score - defaultScore < FORMAT_MARGIN) return def

  // A real, well-sampled, clearly-better winner. Override — and explain why.
  const why =
    `Learned from ${top.sample} real ${situation.kind} videos on ${situation.channel}: ` +
    `${top.compositionId} (mood ${top.mood}) out-converted the default ` +
    `${fallback.compositionId} — score ${fmtScore(top.score)} vs ${fmtScore(defaultScore)} ` +
    `(${top.totalScans} scans + ${top.totalEngagement} engagement across the sample). ` +
    `Override gate: ≥${MIN_FORMAT_SAMPLE} sample AND ≥${FORMAT_MARGIN} margin met.`

  return {
    source: "learned",
    compositionId: top.compositionId,
    mood: (top.mood as MusicMood),
    why,
  }
}

// ── LAYER 2 · LIVE: LOAD (read-only, tenant-scoped) ──────────────────────────

/** Map ai_video_projects.video_type (the Director's stamp) back to a stable kind
 *  label for grouping. The Director stamps video_type via videoTypeForSituation;
 *  we group on it directly (the round-trip back to SituationKind is unnecessary —
 *  the cell key only needs to be STABLE per situation, and video_type is). */
function rowKind(videoType: string | null | undefined): string {
  return (videoType ?? "unknown").toLowerCase()
}

/**
 * loadFormatOutcomes — read-only, tenant-scoped. Join the Director-staged
 * ai_video_projects rows (which carry kind=video_type + video_metadata.{composition_id,
 * target_channels, music_mood, qr_code_id} + video_url) with their REAL outcomes:
 *   · scans  — COUNT(qr_scan_events) per the row's stamped qr_code_id.
 *   · engagement — SUM of engagement_data fields on social_posts whose media_urls
 *                  contains this row's video_url (same attribution as loadVideoPerformance).
 * Returns the scored shape (via scoreFormatOutcomes). Honest on empty: no rows →
 * empty ScoredFormats (recommender then always returns the default).
 *
 * Only Director-staged rows participate — we require video_metadata.composition_id
 * (stamped by commissionVideo). Rows without it (legacy/manual projects) are skipped
 * so the learning signal stays attributable to a real format choice.
 */
export async function loadFormatOutcomes(
  brokerageId: string,
  client?: Svc,
): Promise<ScoredFormats> {
  if (!brokerageId) return { cells: {}, maxMeanSignal: 0 }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc: Svc = client ?? createServiceClient()

  // 1. The Director-staged projects for this tenant (read-only, tenant-scoped).
  const { data: projects } = await svc
    .from("ai_video_projects")
    .select("id, video_type, video_url, video_metadata")
    .eq("brokerage_id", brokerageId)
    .not("video_metadata", "is", null)
    .limit(2000)

  const rows: VideoOutcomeRow[] = []
  for (const p of (projects ?? []) as Array<{
    video_type: string | null
    video_url: string | null
    video_metadata: Record<string, unknown> | null
  }>) {
    const meta = p.video_metadata ?? {}
    const compositionId = typeof meta.composition_id === "string" ? meta.composition_id : null
    if (!compositionId) continue // only the Director's staged rows carry this stamp.

    const channels = Array.isArray(meta.target_channels) ? (meta.target_channels as string[]) : []
    const channel = (channels[0] ?? "unknown")
    const mood = typeof meta.music_mood === "string" ? meta.music_mood : "none"
    const qrCodeId = typeof meta.qr_code_id === "string" ? meta.qr_code_id : null

    // (a) Real QR scans accrued to this video's stamped qr_code_id.
    let scans = 0
    if (qrCodeId) {
      const { count } = await svc
        .from("qr_scan_events")
        .select("id", { count: "exact", head: true })
        .eq("brokerage_id", brokerageId)
        .eq("qr_code_id", qrCodeId)
      scans = count ?? 0
    }

    // (b) Real social engagement — the same attribution loadVideoPerformance uses:
    //     posts whose media_urls contains this row's video_url.
    let engagement = 0
    if (p.video_url) {
      const { data: posts } = await svc
        .from("social_posts")
        .select("engagement_data")
        .eq("brokerage_id", brokerageId)
        .contains("media_urls", [p.video_url])
      for (const post of (posts ?? []) as Array<{ engagement_data: Record<string, number> | null }>) {
        const m = post.engagement_data ?? {}
        engagement += (m.views || 0) + (m.engagement || 0) + (m.comments || 0) + (m.shares || 0)
      }
    }

    rows.push({
      kind: rowKind(p.video_type),
      channel,
      compositionId,
      mood,
      scans,
      engagement,
    })
  }

  return scoreFormatOutcomes(rows)
}

// ============================================================================
// BODY VISUAL — the "what was on screen" learning dimension (wave 80C)
// ============================================================================
//
// OWNER: "if there is any changes to the registry rule for the purpose
// allowable autonomous ai can learn." The director stamps
// video_metadata.body_visual (bodyVisualStamp — purpose, the first beat's
// treatment, backgrounds, verdict, override ids) on every commissioned row;
// this dimension scores per (purpose × beat treatment) on the SAME real
// signals (scans + engagement) and, under the SAME gate (MIN_FORMAT_SAMPLE +
// FORMAT_MARGIN), PROPOSES one bounded rule change: prefer the winning
// treatment on beats for that purpose. The BOUNDS are not decided here —
// lib/video/body-visual-model.ts checkRuleOverrideBounds refuses anything the
// purpose does not already allow, b-roll on a no-b-roll format, an avatar on
// a presenter-less purpose — and lib/video/body-visual-rule-ledger.ts applies,
// logs, signals and can revert.

/** One attributed body-visual outcome: the row's stamp + its measured signal. */
export interface BodyVisualOutcomeRow {
  purpose: string
  beatTreatment: string
  scans: number
  engagement: number
}

export interface BodyVisualCellScore {
  purpose: string
  beatTreatment: string
  sample: number
  meanSignal: number
  score: number
}

export interface ScoredBodyVisuals { cells: Record<string, BodyVisualCellScore>; maxMeanSignal: number }

/** PURE — fold body-visual outcomes into (purpose × beat treatment) cells, max-scaled like scoreFormatOutcomes. */
export function scoreBodyVisualOutcomes(rows: BodyVisualOutcomeRow[]): ScoredBodyVisuals {
  const acc: Record<string, BodyVisualCellScore & { total: number }> = {}
  for (const r of rows) {
    const key = `${r.purpose}|${r.beatTreatment}`.toLowerCase()
    const cell = acc[key] ?? { purpose: r.purpose, beatTreatment: r.beatTreatment, sample: 0, meanSignal: 0, score: 0, total: 0 }
    cell.sample += 1
    cell.total += Math.max(0, r.scans || 0) + Math.max(0, r.engagement || 0)
    acc[key] = cell
  }
  let maxMeanSignal = 0
  for (const c of Object.values(acc)) { c.meanSignal = c.sample > 0 ? c.total / c.sample : 0; maxMeanSignal = Math.max(maxMeanSignal, c.meanSignal) }
  const cells: Record<string, BodyVisualCellScore> = {}
  for (const [k, c] of Object.entries(acc)) cells[k] = { purpose: c.purpose, beatTreatment: c.beatTreatment, sample: c.sample, meanSignal: c.meanSignal, score: maxMeanSignal > 0 ? c.meanSignal / maxMeanSignal : 0 }
  return { cells, maxMeanSignal }
}

/** A bounded proposal for the ledger, or null (keep the expert rule — honestly). */
export interface BodyVisualRuleProposal {
  purpose: VideoPurpose
  change: { kind: "prefer_treatment"; segmentKind: "beat"; treatment: BodyTreatment }
  why: string
  sample: number
  source: "autonomous"
}

/**
 * recommendBodyVisualRuleAdjustment — PURE. Keeps the expert rule unless a
 * DIFFERENT beat treatment for THIS purpose has a real sample
 * (≥ MIN_FORMAT_SAMPLE) AND beats the rule's current first preference by
 * ≥ FORMAT_MARGIN; then proposes moving that treatment to the front of the
 * purpose's beat preference — and ONLY when the bounds admit it (a treatment
 * the purpose does not allow, b-roll on a no-b-roll format, an avatar on a
 * presenter-less purpose are refused HERE too, so a proposal is never made
 * that the ledger would have to refuse).
 */
export function recommendBodyVisualRuleAdjustment(
  purpose: VideoPurpose,
  scored: ScoredBodyVisuals,
  overrides: readonly BodyVisualRuleOverride[] = [],
): BodyVisualRuleProposal | null {
  const rule = resolvePurposeRule(purpose, overrides)
  if (!rule) return null
  const current = rule.prefer.beat[0]
  const field = Object.values(scored.cells).filter((c) => c.purpose.toLowerCase() === purpose.toLowerCase())
  if (field.length === 0 || scored.maxMeanSignal <= 0) return null
  const currentScore = field.filter((c) => c.beatTreatment === current).reduce((m, c) => Math.max(m, c.score), 0)
  const top = field
    .filter((c) => c.beatTreatment !== current && c.sample >= MIN_FORMAT_SAMPLE)
    .filter((c) => (BODY_TREATMENTS as readonly string[]).includes(c.beatTreatment))
    .sort((a, b) => b.score - a.score)[0]
  if (!top) return null
  if (top.score - currentScore < FORMAT_MARGIN) return null
  const proposal: BodyVisualRuleProposal = {
    purpose,
    change: { kind: "prefer_treatment", segmentKind: "beat", treatment: top.beatTreatment as BodyTreatment },
    why: `Learned from ${top.sample} real ${purpose} videos: beats on ${top.beatTreatment} out-converted ${current} — score ${fmtScore(top.score)} vs ${fmtScore(currentScore)}. Override gate: ≥${MIN_FORMAT_SAMPLE} sample AND ≥${FORMAT_MARGIN} margin met.`,
    sample: top.sample,
    source: "autonomous",
  }
  const bounds = checkRuleOverrideBounds({ ...proposal, id: "proposal", appliedAt: "" })
  return bounds.ok ? proposal : null
}

/** Read the stamped body-visual outcomes for a tenant — the same rows and signals loadFormatOutcomes reads. */
export async function loadBodyVisualOutcomes(brokerageId: string, client?: Svc): Promise<ScoredBodyVisuals> {
  if (!brokerageId) return { cells: {}, maxMeanSignal: 0 }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc: Svc = client ?? createServiceClient()
  const { data: projects, error } = await svc
    .from("ai_video_projects").select("id, video_url, video_metadata").eq("brokerage_id", brokerageId).not("video_metadata", "is", null).limit(2000)
  if (error) { console.error(`[format-learning] body-visual outcomes read refused for ${brokerageId}: ${error.message}`); return { cells: {}, maxMeanSignal: 0 } }
  const rows: BodyVisualOutcomeRow[] = []
  for (const p of (projects ?? []) as Array<{ video_url: string | null; video_metadata: Record<string, unknown> | null }>) {
    const meta = p.video_metadata ?? {}
    const stamp = meta.body_visual as { purpose?: string; beat_treatment?: string | null } | undefined
    if (!stamp || typeof stamp.purpose !== "string" || typeof stamp.beat_treatment !== "string") continue
    const qrCodeId = typeof meta.qr_code_id === "string" ? meta.qr_code_id : null
    let scans = 0
    if (qrCodeId) {
      const { count } = await svc.from("qr_scan_events").select("id", { count: "exact", head: true }).eq("brokerage_id", brokerageId).eq("qr_code_id", qrCodeId)
      scans = count ?? 0
    }
    let engagement = 0
    if (p.video_url) {
      const { data: posts } = await svc.from("social_posts").select("engagement_data").eq("brokerage_id", brokerageId).contains("media_urls", [p.video_url])
      for (const post of (posts ?? []) as Array<{ engagement_data: Record<string, number> | null }>) {
        const m = post.engagement_data ?? {}
        engagement += (m.views || 0) + (m.engagement || 0) + (m.comments || 0) + (m.shares || 0)
      }
    }
    rows.push({ purpose: stamp.purpose, beatTreatment: stamp.beat_treatment, scans, engagement })
  }
  return scoreBodyVisualOutcomes(rows)
}

// ============================================================================
// HOOK A/B — the "first-3-seconds" learning dimension
// ============================================================================
//
// The Director stages an organic A/B of 2-3 OPENING-HOOK variants per reel
// (commissionVideoExperiment): N ai_video_projects rows sharing an experiment_id,
// each with its own variant_index + hook_variant + hook_angle + its own minted QR.
// This dimension scores per (experiment_id × hook_variant) and crowns the winning
// variant ONCE it clears the SAME sample+margin gate the format dimension uses —
// else "still testing" (honest). The signals are the SAME real ones: qr_scan_events
// on each variant's stamped qr_code_id + social engagement on its distributed post.

/** One raw, already-attributed HOOK outcome — one variant row's measured signal. */
export interface HookOutcomeRow {
  /** video_metadata.experiment_id — the A/B this variant belongs to. */
  experimentId: string
  /** video_metadata.variant_index — the variant's position in the experiment. */
  variantIndex: number
  /** video_metadata.hook_angle — curiosity | social_proof | urgency | value. */
  hookAngle: string
  /** Real QR scans accrued to this variant's stamped qr_code_id. */
  scans: number
  /** Real social engagement summed from this variant's distributed post(s). */
  engagement: number
}

/** A scored hook variant within one experiment. `score` is max-scaled 0..1 across
 *  the experiment's own variants so they're directly comparable. */
export interface HookScore {
  experimentId: string
  variantIndex: number
  hookAngle: string
  sample: number
  totalScans: number
  totalEngagement: number
  meanSignal: number
  score: number
}

/** The scored variants for one experiment + the normalizing max. */
export interface ScoredHooks {
  /** Keyed by variant_index. */
  variants: Record<number, HookScore>
  maxMeanSignal: number
}

/** What recommendHookWinner returns — either "still testing" or a crowned winner. */
export interface HookRecommendation {
  /** "testing" = not enough data / no clear winner yet. "winner" = a gated crown. */
  status: "testing" | "winner"
  experimentId: string
  /** The winning variant_index + angle when status="winner" (else null). */
  winnerVariantIndex: number | null
  winnerAngle: string | null
  /** Human-readable explanation — the WHY (rides video_metadata.hook_why on future
   *  commissions, and surfaces in the Command Center). */
  why: string
}

/**
 * scoreHookOutcomes — PURE. Fold one experiment's variant outcome rows into a
 * scored (variant_index) map. Same math as scoreFormatOutcomes: per-variant mean of
 * (scans + engagement), max-scaled to 0..1 WITHIN the experiment. Each A/B variant
 * is normally rendered as ONE row, so the "sample" here is the number of distributed
 * impressions-worth of attributed posts; we treat each row as one sample and sum its
 * signal (a variant re-rendered/reposted accrues more rows → more sample). Empty
 * input → empty map (no fabrication).
 */
export function scoreHookOutcomes(rows: HookOutcomeRow[]): ScoredHooks {
  const acc: Record<number, HookScore> = {}
  let experimentId = ""
  for (const r of rows) {
    experimentId = r.experimentId || experimentId
    const cell = acc[r.variantIndex] ?? {
      experimentId: r.experimentId, variantIndex: r.variantIndex, hookAngle: r.hookAngle,
      sample: 0, totalScans: 0, totalEngagement: 0, meanSignal: 0, score: 0,
    }
    cell.sample += 1
    cell.totalScans += Math.max(0, r.scans || 0)
    cell.totalEngagement += Math.max(0, r.engagement || 0)
    if (!cell.hookAngle && r.hookAngle) cell.hookAngle = r.hookAngle
    acc[r.variantIndex] = cell
  }

  let maxMeanSignal = 0
  for (const cell of Object.values(acc)) {
    cell.meanSignal = cell.sample > 0 ? (cell.totalScans + cell.totalEngagement) / cell.sample : 0
    if (cell.meanSignal > maxMeanSignal) maxMeanSignal = cell.meanSignal
  }
  for (const cell of Object.values(acc)) {
    cell.score = maxMeanSignal > 0 ? cell.meanSignal / maxMeanSignal : 0
  }

  void experimentId
  return { variants: acc, maxMeanSignal }
}

/**
 * recommendHookWinner — PURE, and the heart of the hook A/B honesty contract.
 *
 * Crowns a winning variant ONLY when:
 *   1. the experiment's TOTAL sample (scans + engagement across all variants) is a
 *      real signal (≥ MIN_FORMAT_SAMPLE — the same gate the format dimension uses),
 *      AND
 *   2. the top variant beats the runner-up by ≥ FORMAT_MARGIN on the normalized score.
 * Otherwise returns status:"testing" with an HONEST why — thin data or a tie is
 * "still testing", never a fabricated winner.
 *
 * The total-sample gate (vs. per-variant) is deliberate: an organic A/B is ONE post
 * per variant, so the real "sample" is audience ACTION (scans + engagement) across
 * the experiment — we need enough total action before any variant is trustworthy.
 */
export function recommendHookWinner(experimentId: string, scored: ScoredHooks): HookRecommendation {
  const variants = Object.values(scored.variants).sort((a, b) => b.score - a.score)

  if (variants.length < 2 || scored.maxMeanSignal <= 0) {
    return {
      status: "testing", experimentId, winnerVariantIndex: null, winnerAngle: null,
      why: "Still testing — the hook A/B needs at least two variants with real audience action before a winner can be crowned.",
    }
  }

  const totalSignal = variants.reduce((s, v) => s + v.totalScans + v.totalEngagement, 0)
  if (totalSignal < MIN_FORMAT_SAMPLE) {
    return {
      status: "testing", experimentId, winnerVariantIndex: null, winnerAngle: null,
      why: `Still testing — only ${totalSignal} total scans+engagement across the variants; need ≥${MIN_FORMAT_SAMPLE} real actions before crowning a winner.`,
    }
  }

  const top = variants[0]
  const runnerUp = variants[1]
  if (top.score - runnerUp.score < FORMAT_MARGIN) {
    return {
      status: "testing", experimentId, winnerVariantIndex: null, winnerAngle: null,
      why: `Still testing — the leading hook (variant ${top.variantIndex}, ${top.hookAngle}) is only ${fmtScore(top.score - runnerUp.score)} ahead of variant ${runnerUp.variantIndex}; need ≥${FORMAT_MARGIN} margin before crowning.`,
    }
  }

  const why =
    `Hook winner: variant ${top.variantIndex} (${top.hookAngle}) — score ${fmtScore(top.score)} vs runner-up ` +
    `variant ${runnerUp.variantIndex} (${runnerUp.hookAngle}) ${fmtScore(runnerUp.score)}; ` +
    `${top.totalScans} scans + ${top.totalEngagement} engagement won the first-3-seconds A/B. ` +
    `Gate: ≥${MIN_FORMAT_SAMPLE} total actions AND ≥${FORMAT_MARGIN} margin met.`

  return { status: "winner", experimentId, winnerVariantIndex: top.variantIndex, winnerAngle: top.hookAngle, why }
}

/**
 * loadHookExperiment — read-only, tenant-scoped. Join one experiment's variant rows
 * (ai_video_projects where video_metadata.experiment_id = experimentId) with their
 * REAL outcomes — the SAME attribution loadFormatOutcomes uses:
 *   · scans — COUNT(qr_scan_events) per the variant's stamped qr_code_id.
 *   · engagement — SUM engagement_data on social_posts whose media_urls contains the
 *                  variant's video_url.
 * Returns the scored hooks (via scoreHookOutcomes). Honest on empty: no variant rows →
 * empty ScoredHooks (recommendHookWinner then returns "still testing").
 */
export async function loadHookExperiment(
  brokerageId: string,
  experimentId: string,
  client?: Svc,
): Promise<ScoredHooks> {
  if (!brokerageId || !experimentId) return { variants: {}, maxMeanSignal: 0 }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc: Svc = client ?? createServiceClient()

  const { data: projects } = await svc
    .from("ai_video_projects")
    .select("id, video_url, video_metadata")
    .eq("brokerage_id", brokerageId)
    .eq("video_metadata->>experiment_id", experimentId)
    .limit(500)

  const rows: HookOutcomeRow[] = []
  for (const p of (projects ?? []) as Array<{
    video_url: string | null
    video_metadata: Record<string, unknown> | null
  }>) {
    const meta = p.video_metadata ?? {}
    const variantIndex = typeof meta.variant_index === "number" ? meta.variant_index : null
    if (variantIndex === null) continue
    const hookAngle = typeof meta.hook_angle === "string" ? meta.hook_angle : "unknown"
    const qrCodeId = typeof meta.qr_code_id === "string" ? meta.qr_code_id : null

    let scans = 0
    if (qrCodeId) {
      const { count } = await svc
        .from("qr_scan_events")
        .select("id", { count: "exact", head: true })
        .eq("brokerage_id", brokerageId)
        .eq("qr_code_id", qrCodeId)
      scans = count ?? 0
    }

    let engagement = 0
    if (p.video_url) {
      const { data: posts } = await svc
        .from("social_posts")
        .select("engagement_data")
        .eq("brokerage_id", brokerageId)
        .contains("media_urls", [p.video_url])
      for (const post of (posts ?? []) as Array<{ engagement_data: Record<string, number> | null }>) {
        const m = post.engagement_data ?? {}
        engagement += (m.views || 0) + (m.engagement || 0) + (m.comments || 0) + (m.shares || 0)
      }
    }

    rows.push({ experimentId, variantIndex, hookAngle, scans, engagement })
  }

  return scoreHookOutcomes(rows)
}

// ── CROSS-ENTITY HOOK LEARNING (wave 58) — the loop's missing middle ─────────
//
// recommendHookWinner crowns a winner PER EXPERIMENT (one entity — one listing,
// one contact). commissionVideoExperiment's `preferredAngle` (video-director.ts)
// has existed since the A/B shipped to RECEIVE a learned angle for a brand-new
// experiment on a DIFFERENT entity — nothing ever called it. The Content Studio
// (lib/kernel/content-studio.ts) already reads recommendHookWinner to show a
// crowned winner to a human — a READER with no WRITER back into future
// commissions. `recommendPreferredAngleForKind` is that writer's data source:
// tally crowned wins across this brokerage's FINISHED experiments for the SAME
// SituationKind, and hand the plurality angle back so a new listing's A/B starts
// from what has already been learned instead of always curiosity-first. Wired at
// app/actions/listing-video.ts's abTest branch (the one live caller of
// commissionVideoExperiment) — see that call site.

/** Minimum crowned-winner experiments (recommendHookWinner status:"winner") for
 *  the SAME SituationKind before generalizing a preferred angle ACROSS ENTITIES.
 *  One crowned experiment could be a fluke of that particular listing's audience;
 *  two independent crowns landing on the same angle is the first real cross-entity
 *  signal. Mirrors this file's honesty posture throughout: thin data = no
 *  preference asserted, never a guess dressed as a recommendation. */
export const MIN_CROWNED_HOOK_WINS = 2

export interface PreferredAngleRecommendation {
  /** "testing" = not enough crowned experiments yet, or no clear plurality angle.
   *  "learned" = a real, gated cross-entity preference. */
  status: "testing" | "learned"
  angle: string | null
  /** How many crowned wins support `angle`. */
  supportingWins: number
  /** How many experiments of this kind have crowned ANY winner so far. */
  totalCrownedExperiments: number
  /** Human-readable explanation — rides video_metadata.hook_why via the caller. */
  why: string
}

/** Build the "testing" shape — the one honest-refusal constructor every early
 *  return below shares, so a positive control can assert the SAME shape a real
 *  thin-data call would produce. `situationKind` is not read here; it exists so
 *  every call site is forced to pass the kind its `why` string names, catching a
 *  copy-paste wrong-kind message at the call site instead of in this helper. */
function stillTestingAngle(_situationKind: string, why: string, crowned = 0): PreferredAngleRecommendation {
  return { status: "testing", angle: null, supportingWins: 0, totalCrownedExperiments: crowned, why }
}

/**
 * pickPluralityAngle — PURE. The tally + gate at the heart of
 * recommendPreferredAngleForKind, split out so it can be asserted directly
 * (scripts/hook-ab-simulator.ts) without a database. Given how many times EACH
 * angle has been CROWNED (recommendHookWinner status:"winner") across this
 * brokerage's finished experiments for one SituationKind, decides whether a clear
 * cross-entity preference exists: ≥MIN_CROWNED_HOOK_WINS total crowns AND the top
 * angle strictly ahead of the runner-up (a tie is still "testing", never a
 * coin-flip pick). No I/O, no fabrication — empty input is "testing".
 */
export function pickPluralityAngle(situationKind: string, winsByAngle: Record<string, number>): PreferredAngleRecommendation {
  const crownedCount = Object.values(winsByAngle).reduce((s, n) => s + n, 0)
  if (crownedCount === 0) {
    return stillTestingAngle(situationKind, `No hook experiments staged yet for "${situationKind}" — nothing to learn from.`)
  }
  if (crownedCount < MIN_CROWNED_HOOK_WINS) {
    return stillTestingAngle(
      situationKind,
      `Only ${crownedCount} crowned experiment(s) for "${situationKind}" so far; need ≥${MIN_CROWNED_HOOK_WINS} before generalizing an angle across listings.`,
      crownedCount,
    )
  }

  const ranked = Object.entries(winsByAngle).sort((a, b) => b[1] - a[1])
  const [topAngle, topWins] = ranked[0]
  const runnerUpWins = ranked[1]?.[1] ?? 0
  if (topWins <= runnerUpWins) {
    return stillTestingAngle(
      situationKind,
      `${crownedCount} crowned "${situationKind}" experiments split across angles with no clear leader (top: ${topAngle} ${topWins}, runner-up ${runnerUpWins}) — still testing.`,
      crownedCount,
    )
  }

  return {
    status: "learned",
    angle: topAngle,
    supportingWins: topWins,
    totalCrownedExperiments: crownedCount,
    why: `"${topAngle}" won ${topWins} of ${crownedCount} crowned "${situationKind}" hook experiments for this brokerage — preferring it as the opening angle for new experiments.`,
  }
}

/**
 * recommendPreferredAngleForKind — read-only, tenant-scoped. THE CLOSING HALF of
 * the hook A/B loop (see the section header above).
 *
 * Finds every DISTINCT experiment_id this brokerage has staged for `situationKind`
 * (video_metadata.experiment_id = `hookexp:${kind}:${entity}` —
 * commissionVideoExperiment's own key shape), scores + crowns each via the SAME
 * loadHookExperiment + recommendHookWinner gate the Content Studio uses, then
 * hands the tally to pickPluralityAngle (pure — the gate lives there, asserted
 * directly by the simulator).
 */
export async function recommendPreferredAngleForKind(
  brokerageId: string,
  situationKind: string,
  client?: Svc,
): Promise<PreferredAngleRecommendation> {
  if (!brokerageId || !situationKind) {
    return stillTestingAngle(situationKind, "brokerageId + situationKind required.")
  }

  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc: Svc = client ?? createServiceClient()

  // One row per staged variant; we want DISTINCT experiments, not rows.
  const { data: rows } = await svc
    .from("ai_video_projects")
    .select("video_metadata")
    .eq("brokerage_id", brokerageId)
    .like("video_metadata->>experiment_id", `hookexp:${situationKind}:%`)
    .limit(2000)

  const experimentIds = new Set<string>()
  for (const r of (rows ?? []) as Array<{ video_metadata: Record<string, unknown> | null }>) {
    const id = r.video_metadata?.experiment_id
    if (typeof id === "string") experimentIds.add(id)
  }
  if (experimentIds.size === 0) {
    return stillTestingAngle(situationKind, `No hook experiments staged yet for "${situationKind}" — nothing to learn from.`)
  }

  const winsByAngle: Record<string, number> = {}
  for (const experimentId of experimentIds) {
    const scored = await loadHookExperiment(brokerageId, experimentId, svc)
    const rec = recommendHookWinner(experimentId, scored)
    if (rec.status === "winner" && rec.winnerAngle) {
      winsByAngle[rec.winnerAngle] = (winsByAngle[rec.winnerAngle] ?? 0) + 1
    }
  }

  return pickPluralityAngle(situationKind, winsByAngle)
}


/**
 * runBodyVisualRuleLearning — THE AUTONOMOUS LOOP (wave 80 integration; owner:
 * "if there is any changes to the registry rule for the purpose allowable
 * autonomous ai can learn"). Rides the daily brokerage-intelligence mine per
 * tenant: scores the tenant's body-visual outcomes, asks the PURE recommender
 * for every purpose, and appends any bounded proposal to the ledger (which
 * refuses out-of-bounds or vetoed changes and tells the humans). Nothing here
 * decides — the recommender's sample+margin gate and the ledger's bounds do.
 */
export async function runBodyVisualRuleLearning(
  brokerageId: string,
  client?: Svc,
): Promise<{ purposesScanned: number; proposed: number; applied: number; refused: string[] }> {
  const out = { purposesScanned: 0, proposed: 0, applied: 0, refused: [] as string[] }
  if (!brokerageId) return out
  const { PURPOSE_DURATION_RULES } = await import("@/lib/video/duration-model")
  const { listBodyVisualRuleOverrides, applyBodyVisualRuleOverride } = await import("@/lib/video/body-visual-rule-ledger")
  const scored = await loadBodyVisualOutcomes(brokerageId, client)
  if (scored.maxMeanSignal <= 0) return out
  const overrides = await listBodyVisualRuleOverrides(brokerageId, client)
  for (const purpose of Object.keys(PURPOSE_DURATION_RULES) as VideoPurpose[]) {
    out.purposesScanned++
    const proposal = recommendBodyVisualRuleAdjustment(purpose, scored, overrides)
    if (!proposal) continue
    out.proposed++
    const r = await applyBodyVisualRuleOverride(brokerageId, proposal, client)
    if (r.ok) out.applied++
    else out.refused.push(`${purpose}: ${r.reason}`)
  }
  return out
}

// ─────────────────────────────────────────────────────────────────────────────
// § VIDEO ADS — hook rate, hold rate, link CTR, cost per lead (wave 159, lane ZV)
// ─────────────────────────────────────────────────────────────────────────────
//
// What a paid video creative is judged by, from FIRST-PARTY ad performance rows only — never a benchmark from anywhere else:
//   · hook rate  = 3-second plays ÷ impressions      (did the first three seconds stop people)
//   · hold rate  = thruplays ÷ 3-second plays          (did the hook's promise hold them)
//   · link CTR   = link clicks ÷ impressions           (did the ask work)
//   · CPL        = spend ÷ leads
// Each number carries its BASIS: `measured` when the platform reported the counts, `inferred` when a stand-in was used (all
// clicks for link clicks — labelled, never passed off as link clicks), `not_measured` when the counts are absent. The video
// counts live in ad_performance.video_plays_3s / video_thruplays / link_clicks (owner packet m1471); until it is applied they
// read as not measured, and the learning still runs on CTR and CPL, saying so.
//
// The learning picks the NEXT creative (format + hook angle) per tenant: the winner must clear MIN_VIDEO_AD_IMPRESSIONS and
// beat the runner-up by FORMAT_MARGIN; otherwise it explores the least-tested format — deterministic, never random, and a
// tired creative's format + angle are excluded either way (lib/ads/creative-fatigue-runner.ts rotates through this).

/** Impressions a format × hook-angle cell needs before its numbers decide anything. */
export const MIN_VIDEO_AD_IMPRESSIONS = 1000

export type MetricBasis = "measured" | "inferred" | "not_measured"
export interface VideoAdMetric { value: number | null; basis: MetricBasis }

export interface VideoAdOutcomeRow {
  format: string
  hookAngle: string
  impressions: number
  clicks: number
  spend: number
  leads: number
  /** null = the platform did not report it (or the column is not switched on yet). */
  plays3s: number | null
  thruplays: number | null
  linkClicks: number | null
}

export interface VideoAdScore {
  format: string
  hookAngle: string
  impressions: number
  leads: number
  hookRate: VideoAdMetric
  holdRate: VideoAdMetric
  linkCtr: VideoAdMetric
  cpl: VideoAdMetric
  /** The ranking number: link CTR (measured, else inferred), lifted by hook rate when measured. */
  score: number
  sampled: boolean
}

/** PURE. A hook's angle in the ONE hook-angle vocabulary (video-director HookAngle) — read from its words. */
export function hookAngleOfText(hook: string): "curiosity" | "social_proof" | "urgency" | "value" {
  const t = String(hook ?? "").toLowerCase()
  if (/\b(this week|today|now|before|deadline|ends)\b/.test(t)) return "urgency"
  if (/\b(client|said|closed|sold|review|words|neighbou?rs? told)\b/.test(t)) return "social_proof"
  if (/\?\s*$/.test(t) || /\b(myth|mistake|wrong|really|secret|why)\b/.test(t)) return "curiosity"
  return "value"
}

/**
 * PURE. Score format × hook-angle cells from first-party rows, every metric with its basis.
 * WAVE 159 round Z (ZRB B4): each measured ratio is taken over ONLY the rows that reported its numerator — its own
 * denominator. The video counts are nullable (a platform that did not report them, a campaign synced before m1471), so summing
 * plays over the rows that have them and dividing by impressions over EVERY row printed a hook rate diluted by campaigns that
 * never measured it, still labelled "measured". A metric no row measured (denominator 0) is not_measured.
 */
export function scoreVideoAdOutcomes(rows: VideoAdOutcomeRow[]): VideoAdScore[] {
  type Cell = { format: string; hookAngle: string; impressions: number; clicks: number; spend: number; leads: number
    /** hook rate: plays over the impressions of the rows that reported plays */
    plays3s: number; playsImpressions: number
    /** hold rate: thruplays over plays, on the rows that reported BOTH */
    thruplays: number; thruPlaysBase: number
    /** link CTR: link clicks over the impressions of the rows that reported link clicks */
    linkClicks: number; linkImpressions: number }
  const cells = new Map<string, Cell>()
  const n0 = (x: unknown) => Math.max(0, Number(x) || 0)
  for (const r of rows) {
    const key = `${r.format}|${r.hookAngle}`
    const c = cells.get(key) ?? { format: r.format, hookAngle: r.hookAngle, impressions: 0, clicks: 0, spend: 0, leads: 0, plays3s: 0, playsImpressions: 0, thruplays: 0, thruPlaysBase: 0, linkClicks: 0, linkImpressions: 0 }
    const imp = n0(r.impressions)
    c.impressions += imp
    c.clicks += n0(r.clicks)
    c.spend += n0(r.spend)
    c.leads += n0(r.leads)
    if (r.plays3s != null) { c.plays3s += n0(r.plays3s); c.playsImpressions += imp }
    if (r.plays3s != null && r.thruplays != null) { c.thruplays += n0(r.thruplays); c.thruPlaysBase += n0(r.plays3s) }
    if (r.linkClicks != null) { c.linkClicks += n0(r.linkClicks); c.linkImpressions += imp }
    cells.set(key, c)
  }
  const measured = (n: number, d: number): VideoAdMetric => (d > 0 ? { value: n / d, basis: "measured" } : { value: null, basis: "not_measured" })
  return [...cells.values()].map((c) => {
    const hookRate: VideoAdMetric = measured(c.plays3s, c.playsImpressions)
    const holdRate: VideoAdMetric = measured(c.thruplays, c.thruPlaysBase)
    // Link CTR measured where link clicks were reported; otherwise inferred from all clicks over all impressions — said so.
    const linkCtr: VideoAdMetric = c.linkImpressions > 0 ? measured(c.linkClicks, c.linkImpressions) : c.impressions > 0 ? { value: c.clicks / c.impressions, basis: "inferred" } : { value: null, basis: "not_measured" }
    const cpl: VideoAdMetric = c.leads > 0 ? { value: c.spend / c.leads, basis: "measured" } : { value: null, basis: "not_measured" }
    const score = (linkCtr.value ?? 0) * (1 + (hookRate.value ?? 0))
    return { format: c.format, hookAngle: c.hookAngle, impressions: c.impressions, leads: c.leads, hookRate, holdRate, linkCtr, cpl, score, sampled: c.impressions >= MIN_VIDEO_AD_IMPRESSIONS }
  }).sort((a, b) => b.score - a.score || b.impressions - a.impressions || a.format.localeCompare(b.format))
}

export interface NextVideoAdChoice {
  format: string
  hookAngle: "curiosity" | "social_proof" | "urgency" | "value"
  basis: "learned" | "explore"
  why: string
}

const NEXT_FORMAT_ORDER = ["market_update", "client_testimonial", "neighborhood_spotlight", "myth_or_tip", "just_sold", "listing_tour", "local_voices"]
const NEXT_ANGLE_ORDER = ["value", "curiosity", "social_proof", "urgency"] as const

/** PURE. The next creative to make for THIS tenant — the learned winner, or the least-tested cell; never the tired one. */
export function recommendNextVideoAd(scores: VideoAdScore[], opts: { tired?: { format?: string | null; hookAngle?: string | null } | null } = {}): NextVideoAdChoice {
  const tired = opts.tired ?? null
  const isTired = (s: { format: string; hookAngle: string }) => !!tired && (tired.format ?? null) === s.format && (tired.hookAngle ?? null) === s.hookAngle
  const pct = (m: VideoAdMetric) => (m.value == null ? m.basis.replace("_", " ") : `${(m.value * 100).toFixed(1)}% (${m.basis.replace("_", " ")})`)
  const ranked = scores.filter((s) => s.sampled && !isTired(s))
  const top = ranked[0], runner = ranked[1]
  if (top && (!runner || top.score - runner.score >= FORMAT_MARGIN * Math.max(top.score, 1e-9))) {
    const angle = (NEXT_ANGLE_ORDER as readonly string[]).includes(top.hookAngle) ? (top.hookAngle as NextVideoAdChoice["hookAngle"]) : "value"
    return { format: top.format, hookAngle: angle, basis: "learned", why: `${top.format.replace(/_/g, " ")} with a ${angle.replace("_", " ")} hook led on this brokerage's own ads — link CTR ${pct(top.linkCtr)}, hook rate ${pct(top.hookRate)}, hold rate ${pct(top.holdRate)}, ${top.impressions.toLocaleString("en-US")} impressions` }
  }
  // EXPLORE — the least-impressioned (format, angle) cell in a fixed order, skipping the tired one.
  const seen = new Map(scores.map((s) => [`${s.format}|${s.hookAngle}`, s.impressions]))
  let best: { format: string; hookAngle: NextVideoAdChoice["hookAngle"]; n: number } | null = null
  for (const f of NEXT_FORMAT_ORDER) for (const a of NEXT_ANGLE_ORDER) {
    if (isTired({ format: f, hookAngle: a })) continue
    const n = seen.get(`${f}|${a}`) ?? 0
    if (!best || n < best.n) best = { format: f, hookAngle: a, n }
  }
  const pick = best ?? { format: "market_update", hookAngle: "value" as const, n: 0 }
  return { format: pick.format, hookAngle: pick.hookAngle, basis: "explore", why: top ? `no format has cleared a ${(FORMAT_MARGIN * 100).toFixed(0)}% lead yet — testing ${pick.format.replace(/_/g, " ")} next` : `fewer than ${MIN_VIDEO_AD_IMPRESSIONS.toLocaleString("en-US")} impressions on any video ad yet — testing ${pick.format.replace(/_/g, " ")} next` }
}

/** The read refused because the column / table is not there yet (owner packet not applied). */
const notSwitchedOn = (e: { code?: string; message?: string } | null | undefined) => ["42703", "PGRST204", "42P01", "PGRST205"].includes(String(e?.code ?? "")) || /does not exist/i.test(String(e?.message ?? ""))

/**
 * Load this tenant's first-party video-ad outcomes: each launched campaign's approved video-ad creative (its marketing asset's
 * metadata.video_ad says the format and hook) joined to the campaign's ad_performance readings. Tenant-pinned, every error
 * READ. While m1471 is unapplied the video counts read as null (not measured) and the load says so in `notes`.
 */
export async function loadVideoAdOutcomes(svc: { from: (t: string) => any }, brokerageId: string): Promise<{ ok: boolean; rows: VideoAdOutcomeRow[]; notes: string[]; error?: string }> {
  const notes: string[] = []
  const { data: cv, error: cvErr } = await svc.from("ad_creative_variations")
    .select("id, ad_campaign_id, source_marketing_asset_id, approval_status")
    .eq("brokerage_id", brokerageId).eq("approval_status", "approved").not("source_marketing_asset_id", "is", null).limit(500)
  if (cvErr) return { ok: false, rows: [], notes, error: `creatives unreadable: ${cvErr.message}` }
  const creatives = (cv ?? []) as Array<{ id: string; ad_campaign_id: string; source_marketing_asset_id: string }>
  if (creatives.length === 0) return { ok: true, rows: [], notes: ["no approved video-ad creative has run yet"] }
  const { data: assets, error: aErr } = await svc.from("marketing_assets").select("id, metadata").eq("brokerage_id", brokerageId).in("id", [...new Set(creatives.map((c) => c.source_marketing_asset_id))])
  if (aErr) return { ok: false, rows: [], notes, error: `media assets unreadable: ${aErr.message}` }
  const adOf = new Map(((assets ?? []) as Array<{ id: string; metadata: Record<string, any> | null }>).map((a) => [a.id, (a.metadata ?? {}).video_ad as Record<string, any> | undefined]))
  // One vocabulary (CLAUDE.md §6): the seven formats are lib/video/script-structure.ts VIDEO_AD_FORMATS. A stored format
  // outside them (another spelling, a retired name) would score as a cell no writer can ever be told to make, so it is not
  // scored — and the skip is SAID in the notes, never silent.
  const { isVideoAdFormat } = await import("@/lib/video/script-structure")
  let offVocabulary = 0
  const campaignToAd = new Map<string, { format: string; hookAngle: string }>()
  for (const c of creatives) {
    const v = adOf.get(c.source_marketing_asset_id)
    if (!v || typeof v.format !== "string") continue
    if (!isVideoAdFormat(v.format)) { offVocabulary++; continue }
    campaignToAd.set(c.ad_campaign_id, { format: v.format, hookAngle: typeof v.hook_angle === "string" ? v.hook_angle : hookAngleOfText(String(v.hook ?? "")) })
  }
  if (offVocabulary > 0) notes.push(`${offVocabulary} packaged creative${offVocabulary === 1 ? " names a format" : "s name formats"} outside the seven video-ad formats and ${offVocabulary === 1 ? "is" : "are"} not scored`)
  if (campaignToAd.size === 0) return { ok: true, rows: [], notes: [...notes, "no approved creative is a packaged video ad"] }
  // WAVE 159 round Z (ZRB B1): ONE reading per campaign — its NEWEST. Every ad_performance row is a rolling 30-day SNAPSHOT
  // written on each sync (lib/ads/ad-performance-ingest.ts), so summing every row counted the same impressions once per sync:
  // 300 real impressions over ten daily syncs scored as 3,000 and cleared MIN_VIDEO_AD_IMPRESSIONS. Newest first, each
  // campaign's newest reading is kept (lib/kernel/ads.ts newestAdReadingPerCampaign — the one reduction), paged until every
  // campaign has its reading or the table is exhausted; a campaign whose newest reading is not reached within the read ceiling
  // is said, not guessed from an older one.
  // WAVE 159 round QZ (lane QV, RA07) — ABSENT EVIDENCE, NO WINNER CLAIM. A campaign whose newest reading is a report a
  // person imported (not one the ad platform reported) is not scored: this ranking picks the NEXT creative the Ads Manager
  // rotates in. The source is the campaign's own record (lib/ads/ad-engagement-decay.ts readingProvenanceOf); a refused read
  // of it fails the whole read — never "no imported reports".
  const { data: camps, error: campsErr } = await svc.from("ad_campaigns").select("id, targeting_config").eq("brokerage_id", brokerageId).in("id", [...campaignToAd.keys()])
  if (campsErr) return { ok: false, rows: [], notes, error: `where the readings came from is unreadable: ${campsErr.message}` }
  const { readingProvenanceOf } = await import("@/lib/ads/ad-engagement-decay")
  let imported = 0
  for (const c of (camps ?? []) as Array<{ id: string; targeting_config: unknown }>) {
    if (!readingProvenanceOf(c.targeting_config).newestVerified) { campaignToAd.delete(String(c.id)); imported++ }
  }
  if (imported > 0) notes.push(`${imported} campaign${imported === 1 ? " is" : "s are"} not scored — the newest reading is a report a person imported, not one the ad platform reported`)
  if (campaignToAd.size === 0) return { ok: true, rows: [], notes }
  const campaignIds = [...campaignToAd.keys()]
  const PERF_PAGE = 500, PERF_PAGES = 20
  // The two column lists are written IN the chain, so the owner-packet register (scripts/packet-register.ts) sees this read of
  // m1471's three columns as the use it is; a list held in a variable reads to it as no use at all.
  const page = (withVideoCounts: boolean, from: number) => svc.from("ad_performance")
    .select(withVideoCounts ? "id, ad_campaign_id, captured_at, impressions, clicks, spend, leads, video_plays_3s, video_thruplays, link_clicks" : "id, ad_campaign_id, captured_at, impressions, clicks, spend, leads")
    .eq("brokerage_id", brokerageId).in("ad_campaign_id", campaignIds)
    .order("captured_at", { ascending: false, nullsFirst: false }).range(from, from + PERF_PAGE - 1)
  let videoCounts = true
  // TOMBSTONE (wave 159 round QZ, lane XG, §1.1): the first-row-seen Map that kept each campaign's newest reading lived here — a
  // second spelling of the one ad_performance reduction. Survivor: lib/kernel/ads.ts newestAdReadingPerCampaign (the same rule,
  // plus a deterministic tie-break at an equal captured_at, which first-seen left to the database's row order). The paging, the
  // read ceiling and its note stay: each page is folded into the readings held so far.
  const { newestAdReadingPerCampaign } = await import("@/lib/kernel/ads")
  type Reading = import("@/lib/kernel/ads").AdReadingKey & Record<string, unknown>
  let newest = new Map<string, Reading>()
  let exhausted = false
  for (let p = 0; p < PERF_PAGES && newest.size < campaignIds.length; p++) {
    let perf = await page(videoCounts, p * PERF_PAGE)
    if (p === 0 && perf.error && notSwitchedOn(perf.error)) {
      videoCounts = false
      notes.push("hook rate, hold rate and link clicks are not measured yet — the video columns are not switched on (owner packet m1471); ranking on all-click CTR, labelled inferred")
      perf = await page(false, 0)
    }
    if (perf.error) return { ok: false, rows: [], notes, error: `ad performance unreadable: ${perf.error.message}` }
    const got = (perf.data ?? []) as Reading[]
    newest = newestAdReadingPerCampaign([...newest.values(), ...got]).byCampaign
    if (got.length < PERF_PAGE) { exhausted = true; break }
  }
  if (!exhausted && newest.size < campaignIds.length) {
    const missing = campaignIds.filter((id) => !newest.has(id)).length
    notes.push(`${missing} campaign${missing === 1 ? "'s" : "s'"} newest reading was not reached within ${(PERF_PAGE * PERF_PAGES).toLocaleString("en-US")} readings and ${missing === 1 ? "is" : "are"} not scored`)
  }
  const num = (x: unknown) => (x == null || x === "" ? null : Number.isFinite(Number(x)) ? Number(x) : null)
  const rows: VideoAdOutcomeRow[] = []
  for (const r of newest.values()) {
    const ad = campaignToAd.get(String(r.ad_campaign_id))
    if (!ad) continue
    rows.push({
      format: ad.format, hookAngle: ad.hookAngle,
      impressions: num(r.impressions) ?? 0, clicks: num(r.clicks) ?? 0, spend: num(r.spend) ?? 0, leads: num(r.leads) ?? 0,
      plays3s: videoCounts ? num(r.video_plays_3s) : null, thruplays: videoCounts ? num(r.video_thruplays) : null, linkClicks: videoCounts ? num(r.link_clicks) : null,
    })
  }
  return { ok: true, rows, notes }
}
