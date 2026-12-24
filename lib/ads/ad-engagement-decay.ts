// lib/ads/ad-engagement-decay.ts
//
// CREATIVE-FATIGUE MONITOR (verified white space) — the ad-manager keeps only the LATEST snapshot
// and explicitly ignores CTR, so a creative whose engagement is DECAYING burns budget unnoticed.
// This is the pure decay engine: over a time-series of CTR snapshots it fits a trend, measures the
// drop from the creative's own opening CTR, and verdicts a fatigue risk — HONEST on thin data
// (too few points / too short a run → "insufficient", never a false alarm). The analog of video
// format_learning, for PAID ads. The caller persists the series (ad_performance_history) + proposes
// the gated refresh; this just does the math. PURE.

export interface CtrPoint {
  /** ISO timestamp of the snapshot. */
  capturedAt: string
  /** Click-through rate at that time (0..1 or %, consistent within a series). */
  ctr: number
}

export type FatigueRisk = "high" | "medium" | "low" | "insufficient"

export interface EngagementDecay {
  fatigueRisk: FatigueRisk
  /** Fraction the CTR has fallen from the opening reading (0..1). */
  dropPct: number
  /** Least-squares slope of CTR per day (negative = decaying). */
  decayPerDay: number
  daysLive: number
  initialCtr: number
  currentCtr: number
  sample: number
  reason: string
}

/** Don't judge fatigue on thin data (mirrors format_learning's honesty gate). */
export const MIN_SAMPLE = 3
const MIN_DAYS = 7
/** A creative that's lost this much of its opening CTR is fatigued. */
const HIGH_DROP = 0.4
const MED_DROP = 0.2

const days = (a: string, b: string) => (new Date(b).getTime() - new Date(a).getTime()) / 86_400_000

/** Pure: verdict a creative's fatigue from its CTR time-series. */
export function computeEngagementDecay(series: CtrPoint[]): EngagementDecay {
  const pts = [...series].filter((p) => Number.isFinite(p.ctr)).sort((a, b) => +new Date(a.capturedAt) - +new Date(b.capturedAt))
  const sample = pts.length
  const blank = (reason: string, partial: Partial<EngagementDecay> = {}): EngagementDecay => ({
    fatigueRisk: "insufficient", dropPct: 0, decayPerDay: 0, daysLive: 0,
    initialCtr: pts[0]?.ctr ?? 0, currentCtr: pts[sample - 1]?.ctr ?? 0, sample, reason, ...partial,
  })

  if (sample < MIN_SAMPLE) return blank(`only ${sample} snapshot(s) (<${MIN_SAMPLE}) — not enough to judge`)
  const daysLive = days(pts[0].capturedAt, pts[sample - 1].capturedAt)
  if (daysLive < MIN_DAYS) return blank(`only ${daysLive.toFixed(1)} days of data (<${MIN_DAYS}) — too early`, { daysLive })

  const initialCtr = pts[0].ctr
  const currentCtr = pts[sample - 1].ctr
  const dropPct = initialCtr > 0 ? Math.max(0, (initialCtr - currentCtr) / initialCtr) : 0

  // Least-squares slope of ctr vs day-offset.
  const xs = pts.map((p) => days(pts[0].capturedAt, p.capturedAt))
  const ys = pts.map((p) => p.ctr)
  const n = sample
  const sx = xs.reduce((a, b) => a + b, 0), sy = ys.reduce((a, b) => a + b, 0)
  const sxx = xs.reduce((a, b) => a + b * b, 0), sxy = xs.reduce((a, b, i) => a + b * ys[i], 0)
  const denom = n * sxx - sx * sx
  const decayPerDay = denom !== 0 ? (n * sxy - sx * sy) / denom : 0

  // Risk: a real drop from the opening CTR, on a creative that's had a fair run.
  let fatigueRisk: FatigueRisk = "low"
  if (dropPct >= HIGH_DROP && decayPerDay < 0) fatigueRisk = "high"
  else if (dropPct >= MED_DROP && decayPerDay < 0) fatigueRisk = "medium"

  return {
    fatigueRisk, dropPct, decayPerDay, daysLive, initialCtr, currentCtr, sample,
    reason: fatigueRisk === "high"
      ? `CTR down ${Math.round(dropPct * 100)}% from open (${(initialCtr).toFixed(2)} → ${(currentCtr).toFixed(2)}) over ${daysLive.toFixed(0)} days — fatigued, refresh the creative`
      : fatigueRisk === "medium"
      ? `CTR down ${Math.round(dropPct * 100)}% — softening; line up a fresh variant`
      : `CTR holding (${Math.round(dropPct * 100)}% off open) — no refresh needed`,
  }
}

// ── WHERE A READING CAME FROM (wave 159 round QZ, lane QV — gate RA07) ────────────────────────────────────────────────────────
//
// RA07: "Real measured winner triggers eligible refresh/variant with attribution, sample and opt-in sharing; … absent evidence no
// winner claim." The Ads Manager rotates a creative, learns the next one, or moves budget ONLY on readings the ad platform's own
// API reported. Two writers put readings into ad_performance: the provider sync (lib/ads/ad-performance-ingest.ts
// ingestAdPerformance — the platform's API) and a person's report import (lib/ads/chatgpt-campaign.ts importChatgptPerformance —
// a CSV a person exported and uploaded, which nobody here can verify). Neither table carries the source per row, so the
// campaign records it: `ad_campaigns.targeting_config.performance_provenance` = { source, platform, at, report_imported_at }.
// `source` is the writer of the NEWEST reading; `report_imported_at` stays once any report was imported (a sum over a window
// that holds an imported reading is not a verified sum). The time-series the rotation reads (ad_performance_history) is written
// by the provider sync ONLY — a report import no longer appends to it.

export const PERFORMANCE_PROVENANCE_KEY = "performance_provenance"
export type ReadingSource = "provider_api" | "report_import"

export interface ReadingProvenance {
  /** The newest reading is the ad platform's own API report. */
  newestVerified: boolean
  /** Every reading since `since` is the ad platform's own API report (no imported report inside the window). */
  verifiedSince: (sinceIso: string) => boolean
  source: ReadingSource | "unrecorded"
  platform: string | null
  at: string | null
  reportImportedAt: string | null
  /** Plain words for the person (and the signal) — why a winner may, or may not, be claimed. */
  why: string
}

/**
 * PURE. Read a campaign's reading provenance. An UNRECORDED campaign (no reading since this stamp existed) is treated as the
 * provider sync's: before wave 159 round QZ the only other writer was the report import, which now stamps itself — the next
 * provider sync stamps the rest. (Blind spot, published: a report imported BEFORE this wave left no stamp.)
 */
export function readingProvenanceOf(targetingConfig: unknown): ReadingProvenance {
  const tc = targetingConfig && typeof targetingConfig === "object" ? (targetingConfig as Record<string, unknown>) : {}
  const p = (tc[PERFORMANCE_PROVENANCE_KEY] && typeof tc[PERFORMANCE_PROVENANCE_KEY] === "object" ? tc[PERFORMANCE_PROVENANCE_KEY] : {}) as Record<string, unknown>
  const source: ReadingProvenance["source"] = p.source === "provider_api" || p.source === "report_import" ? p.source : "unrecorded"
  const at = typeof p.at === "string" ? p.at : null
  const reportImportedAt = typeof p.report_imported_at === "string" ? p.report_imported_at : source === "report_import" ? at : null
  const platform = typeof p.platform === "string" ? p.platform : null
  const newestVerified = source !== "report_import"
  const why = source === "report_import"
    ? "its newest reading is a report a person imported — the ad platform did not report it, so no winner is claimed on it"
    : source === "provider_api"
      ? `its newest reading came from ${platform ?? "the ad platform"}'s own reporting${at ? ` (${at.slice(0, 10)})` : ""}`
      : "its readings came from the ad platform's sync (recorded before the source was stamped)"
  return {
    newestVerified, source, platform, at, reportImportedAt, why,
    verifiedSince: (sinceIso: string) => !reportImportedAt || Date.parse(reportImportedAt) < Date.parse(sinceIso),
  }
}

/** PURE. The targeting_config with this reading's provenance recorded (every other key kept). */
export function stampReadingProvenance(targetingConfig: unknown, stamp: { source: ReadingSource; platform?: string | null; at: string }): Record<string, unknown> {
  const tc = targetingConfig && typeof targetingConfig === "object" ? { ...(targetingConfig as Record<string, unknown>) } : {}
  const prev = (tc[PERFORMANCE_PROVENANCE_KEY] && typeof tc[PERFORMANCE_PROVENANCE_KEY] === "object" ? tc[PERFORMANCE_PROVENANCE_KEY] : {}) as Record<string, unknown>
  const reportImportedAt = stamp.source === "report_import" ? stamp.at : typeof prev.report_imported_at === "string" ? prev.report_imported_at : prev.source === "report_import" && typeof prev.at === "string" ? prev.at : null
  tc[PERFORMANCE_PROVENANCE_KEY] = { source: stamp.source, platform: stamp.platform ?? null, at: stamp.at, report_imported_at: reportImportedAt }
  return tc
}
