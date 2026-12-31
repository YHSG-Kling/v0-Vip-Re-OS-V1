// lib/recruiting/switch-propensity-scout.ts
//
// SWITCH-PROPENSITY SCOUT (recruiting_manager) — the live side of the marquee recruiting play. Weekly it
// scores the active pipeline by switch-propensity and proposes ONE gated "prioritize these agents"
// brief to the broker/recruiter, so finite attention goes to the highest-value, most-switchable talent
// FIRST instead of a flat list. Reuses the gated proposal rail (nothing auto-sends). Idempotent per
// (brokerage, ISO week).

import { createServiceClient } from "@/lib/supabase/service"
import { isoWeekOf } from "@/lib/format/dates"

// TOMBSTONE: lib/recruiting/switch-propensity.ts merged here (its one importer); this file is the survivor.
// lib/recruiting/switch-propensity.ts
//
// RECRUIT SWITCH-PROPENSITY — the marquee recruiting differentiator. Every recruiting tool (and every
// competitor) treats the pipeline as a flat list the broker works top-to-bottom. This scores each
// prospect on how worth-approaching-NOW they are — blending the SWITCH INTENT signal (where the lead
// came from: a public "thinking of leaving my brokerage" post, an inbound landing, a warm referral, or
// a cold scrape), their PRODUCTION value (annual volume — a $10M producer is a different prize than a
// rookie), and career MOBILITY (mid-career agents switch; brand-new and 20-year veterans rarely do). The
// Recruiting Manager then points the broker's finite attention at the highest-propensity talent first.
// Pure + honest: missing data lowers a factor to neutral, never fabricated into a strong score.

interface RecruitSignals {
  /** recruits.referral_source — encodes where/how the prospect surfaced. */
  referralSource: string | null
  /** recruits.annual_volume — their production (USD). */
  annualVolume: number | null
  /** recruits.years_experience. */
  yearsExperience: number | null
}

interface SwitchPropensity {
  /** 0..1 — how worth-approaching-now this prospect is. */
  score: number
  tier: "hot" | "warm" | "cool"
  reasons: string[]
}

const norm = (s: string | null | undefined) => (s ?? "").toLowerCase()

/** PURE: the switch-INTENT sub-score (0..1) from where the prospect came. */
function intentScore(referralSource: string | null): { v: number; reason: string | null } {
  const s = norm(referralSource)
  if (!s) return { v: 0.4, reason: null }
  if (/switch|leaving|thinking.?of|dissatisf|unhappy|reddit|review|glassdoor|indeed|forum|complain/.test(s))
    return { v: 1.0, reason: "Surfaced from a public 'thinking of switching' signal." }
  if (/public|landing|inbound|website|form|self/.test(s))
    return { v: 0.9, reason: "Inbound — they reached out to us first." }
  if (/referral|agent_referral|intro/.test(s))
    return { v: 0.8, reason: "Warm referral from someone in the network." }
  return { v: 0.45, reason: null }  // cold sourced
}

/** PURE: the PRODUCTION-value sub-score (0..1). $10M+ annual volume tops out. */
function valueScore(annualVolume: number | null): { v: number; reason: string | null } {
  if (annualVolume == null || !(annualVolume > 0)) return { v: 0.3, reason: null }
  const v = Math.min(1, annualVolume / 10_000_000)
  const reason = annualVolume >= 3_000_000 ? `Produces ~$${Math.round(annualVolume / 1_000_000)}M/yr — a high-value target.` : null
  return { v, reason }
}

/** PURE: the career-MOBILITY sub-score (0..1). Mid-career agents are the most switchable. */
function mobilityScore(yearsExperience: number | null): { v: number; reason: string | null } {
  if (yearsExperience == null || yearsExperience < 0) return { v: 0.5, reason: null }
  if (yearsExperience >= 3 && yearsExperience <= 12) return { v: 1.0, reason: `${yearsExperience} yrs in — the mobile, established sweet spot.` }
  if ((yearsExperience >= 2 && yearsExperience < 3) || (yearsExperience > 12 && yearsExperience <= 18)) return { v: 0.6, reason: null }
  return { v: 0.3, reason: null }  // brand-new (<2) or long-tenured (>18) rarely move
}

/**
 * PURE: score a recruit's switch-propensity (0..1) + tier + human reasons. Weighted: intent 45% (the
 * strongest signal that they'll actually move), production value 35%, mobility 20%.
 */
export function computeSwitchPropensity(sig: RecruitSignals): SwitchPropensity {
  const intent = intentScore(sig.referralSource)
  const value = valueScore(sig.annualVolume)
  const mobility = mobilityScore(sig.yearsExperience)
  const score = Math.round(Math.min(1, Math.max(0, 0.45 * intent.v + 0.35 * value.v + 0.20 * mobility.v)) * 100) / 100
  const reasons = [intent.reason, value.reason, mobility.reason].filter((r): r is string => !!r)
  if (reasons.length === 0) reasons.push("Standard prospect — no standout switch signal yet.")
  const tier: SwitchPropensity["tier"] = score >= 0.7 ? "hot" : score >= 0.5 ? "warm" : "cool"
  return { score, tier, reasons }
}

interface ScoredRecruit extends SwitchPropensity {
  recruitId: string
  name: string
}

/**
 * PURE: rank recruits by switch-propensity, highest first (deterministic by name on ties). The Recruiting
 * Manager works the top of this list, not an arbitrary order.
 */
export function rankRecruitsByPropensity(
  recruits: Array<{ id: string; first_name: string | null; last_name: string | null } & RecruitSignals>,
): ScoredRecruit[] {
  return recruits
    .map((r) => ({
      recruitId: r.id,
      name: [r.first_name, r.last_name].filter(Boolean).join(" ").trim() || "A prospect",
      ...computeSwitchPropensity(r),
    }))
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
}


type Svc = ReturnType<typeof createServiceClient>

/** The non-terminal recruit stages worth prioritizing. */
const ACTIVE_STAGES = ["prospect", "contacted", "interviewing", "offer_extended"]

/**
 * Year-week bucket for the recruiting scouts' weekly idempotency key (UTC; pure enough for a dedupe tag).
 *
 * MERGED ONTO THE SURVIVOR (orphan doctrine §1.1, CLAUDE.md §6 — wave 159, lane 159P): this was a line-for-line
 * copy of the ISO-8601 week label (UTC date, Thursday anchor, "YYYY-Www") whose survivor is
 * lib/format/dates.ts:229 isoWeekOf, and it now returns the survivor's answer — one implementation, the same
 * output for every date. The six weekly-brief runners outside recruiting (vendor verification / pricing /
 * rating / coverage / doc-compliance, education freshness) imported this whole scout only to reach the copy;
 * they now call isoWeekOf directly. The NAME stays because deleting it lowers the orphan-export census
 * (scripts/orphan-export-guard.ts: "capability removed"), which only a deliberate re-baseline may do; the two
 * recruiting scouts keep calling it until that re-baseline finishes the collapse.
 */
export function isoWeekKey(now: Date): string {
  return isoWeekOf(now)
}

/** PURE: the broker brief body from the ranked recruits (top N hot/warm targets). */
export function buildPriorityBrief(ranked: ScoredRecruit[], topN = 5): { subject: string; body: string } | null {
  const targets = ranked.filter((r) => r.tier !== "cool").slice(0, topN)
  if (targets.length === 0) return null
  const lines = [
    `This week's highest switch-propensity talent — worth your attention first:`,
    ...targets.map((t, i) => `${i + 1}. ${t.name} — ${Math.round(t.score * 100)}% (${t.tier}). ${t.reasons[0] ?? ""}`),
    `Reach out to the top of this list while the signal is fresh; I'll keep the outreach cadence warm for the rest.`,
  ]
  return { subject: `Top ${targets.length} agents to prioritize recruiting this week`, body: lines.join("\n\n") }
}

export interface ScoutResult { scored: number; hot: number; briefProposed: boolean }

/** Score a brokerage's active recruits and propose one gated weekly priority brief. Best-effort. */
export async function runSwitchPropensityScout(
  svc: Svc, params: { brokerageId: string; now?: Date },
): Promise<ScoutResult> {
  const out: ScoutResult = { scored: 0, hot: 0, briefProposed: false }
  const now = params.now ?? new Date()

  const { data: recruits } = await svc
    .from("recruits")
    .select("id, first_name, last_name, referral_source, annual_volume, years_experience, status")
    .eq("brokerage_id", params.brokerageId).in("status", ACTIVE_STAGES).limit(500)
  if (!recruits || recruits.length === 0) return out

  const ranked = rankRecruitsByPropensity(recruits as any[])
  out.scored = ranked.length
  out.hot = ranked.filter((r) => r.tier === "hot").length

  const brief = buildPriorityBrief(ranked)
  if (!brief) return out

  const dedupeTag = `RECRUIT PRIORITY BRIEF — ${isoWeekKey(now)}`
  const { data: prior } = await svc
    .from("agent_client_messages")
    .select("id")
    .eq("brokerage_id", params.brokerageId).eq("entity_type", "brokerage").eq("entity_id", params.brokerageId)
    .eq("agent_kind", "recruiting_manager").ilike("rationale", `${dedupeTag}%`)
    .limit(1).maybeSingle()
  if (prior) return out

  try {
    const { proposeClientMessage } = await import("@/lib/agents/agent-client-messages")
    const res = await proposeClientMessage({
      brokerageId: params.brokerageId, agentKind: "recruiting_manager", entityType: "brokerage", entityId: params.brokerageId,
      recipientContactId: null, audience: "agent",
      subject: brief.subject, body: brief.body,
      rationale: `${dedupeTag} — ${out.hot} hot / ${out.scored} scored; review before it reaches the broker.`,
      channel: "portal",
    }, svc)
    out.briefProposed = res.ok
  } catch { /* best-effort */ }
  return out
}

/** Autonomous: score every brokerage's pipeline (rides the weekly recruit-outreach cron). */
export async function runSwitchPropensityScoutAll(svc: Svc, now?: Date): Promise<{ brokerages: number; briefs: number; hot: number }> {
  const out = { brokerages: 0, briefs: 0, hot: 0 }
  const { data: rows } = await svc.from("brokerages").select("id").limit(1000)
  for (const b of (rows ?? []) as Array<{ id: string }>) {
    out.brokerages++
    try { const r = await runSwitchPropensityScout(svc, { brokerageId: b.id, now }); if (r.briefProposed) out.briefs++; out.hot += r.hot } catch { /* keep going */ }
  }
  return out
}
