/**
 * Income Truth — gap analyzer.
 *
 * Composes existing infrastructure (no schema duplication):
 *   - income_forecast_snapshots (1036): weighted_30/60/90 from the live pipeline
 *   - agent_goals (335):                target_value per year per goal_type
 *   - agent_pl_snapshot (1053):         ytd actuals (gci_gross)
 *
 * Produces a single answer: "Behind by $X / Y% — based on current pipeline +
 * sphere expected value + YTD progress, projected year-end is $Z."
 *
 * Pure compute — no side effects. Caller persists the result via
 * persistGapAnalysisAction in app/actions/income-engine.ts.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { projectAgentSphereReferralValue } from "@/lib/lifetime-customer-npv/scorer"
import { sphereBasisNote } from "@/lib/lifetime-customer-npv/current"

export interface GapAnalysisInput {
  /** agents.id — the single identity every table below keys off, including
   *  income_forecast_snapshots now that its agent_id points at agents(id). */
  agentId:      string
  /** users.id of the same agent. Nothing in here keys off it any more; kept
   *  because callers hold it and pass it as part of their actor context. */
  userId?:      string
  brokerageId:  string
  /** Override CURRENT_DATE for testing. */
  asOf?:        Date
}

export interface GapAnalysisResult {
  forecast_snapshot_id:     string | null
  weighted_30_cents:        number
  weighted_90_cents:        number
  weighted_180_cents:       number
  ytd_gci_cents:            number
  annual_goal_cents:        number | null
  remaining_year_cents:     number | null
  projected_year_end_cents: number
  /** Positive = behind, negative = ahead. Null when no annual goal set. */
  gap_to_goal_cents:        number | null
  gap_to_goal_pct:          number | null
  low_band_pct:             number | null
  high_band_pct:            number | null
  /** What the projection leaves out, in words (sphere contacts with no referral value estimated), or null.
   *  Also persisted as diagnostics.sphere_note, read back by projectionNoteFromDiagnostics. */
  projection_note?:         string | null
  /** What the sphere dollars inside weighted_180 / projected year-end / gap are based on ("… based on your N closed
   *  deals"), or null when none are counted. Also persisted as diagnostics.sphere_basis_note
   *  (projectionBasisFromDiagnostics reads it back). */
  projection_basis_note?:   string | null
  diagnostics:              Record<string, unknown>
}

function daysRemainingInYear(asOf: Date): number {
  const yearEnd = new Date(Date.UTC(asOf.getUTCFullYear(), 11, 31))
  const ms = yearEnd.getTime() - asOf.getTime()
  return Math.max(0, Math.ceil(ms / 86_400_000))
}

export async function analyzeIncomeGap(
  input: GapAnalysisInput,
): Promise<GapAnalysisResult> {
  const svc   = createServiceClient()
  const asOf  = input.asOf ?? new Date()
  const year  = asOf.getUTCFullYear()

  // 1. Latest forecast snapshot.
  const { data: snap } = await svc
    .from("income_forecast_snapshots")
    .select("id, weighted_30, weighted_60, weighted_90, sphere_referral_expected, low_band_pct, high_band_pct, deal_count, active_listing_count")
    .eq("agent_id", input.agentId)
    .eq("brokerage_id", input.brokerageId)
    .order("computed_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  const w30  = Number(snap?.weighted_30  ?? 0)
  const w60  = Number(snap?.weighted_60  ?? 0)
  const w90  = Number(snap?.weighted_90  ?? 0)

  // What the sphere term LEAVES OUT (wave 159, lane 159C follow-up 4). The snapshot's sphere figure holds only contacts
  // whose referral value carries a basis — the agent's own recorded commissions; it never adds an assumed amount. The
  // contacts with no value are counted from the same ledger (agent + tenant pinned) and said, so the projected year-end
  // and the gap built on it are never silently low.
  const sphereLive = await projectAgentSphereReferralValue({
    agentId: input.agentId, brokerageId: input.brokerageId, horizonDays: 90, db: svc,
  })
  // The snapshot's sphere column has no BASIS beside it. It is added only while the ledger still prices this agent's
  // contacts from their own recorded commissions (sphereLive.counted > 0), and the basis is then said beside it. When
  // the ledger counts nothing — or could not be read — a stored figure is basis-less: it is not added (fail closed, as
  // storedNpvValue reads a stored lifetime value), and projection_note says why.
  const storedSphere = Number(snap?.sphere_referral_expected ?? 0)
  const sphere = sphereLive.counted > 0 && Number.isFinite(storedSphere) && storedSphere > 0 ? storedSphere : 0
  const sphereBasis = sphere > 0
    ? sphereBasisNote({ dollars: sphere, counted: sphereLive.counted, horizonDays: 90, deals: sphereLive.basisDeals })
    : null

  // 180-day forecast: project beyond the 90-day window using sphere expected
  // value (already a forward expected GCI from lifetime_customer_npv_scores)
  // plus a linear extrapolation of weighted_90's run-rate over the next 90d.
  const w180 = w90 + sphere

  // 2. Annual goal (agent_goals). Schema CHECK uses 'gross_commission' as
  // the canonical GCI goal type (not 'gci').
  const { data: goal } = await svc
    .from("agent_goals")
    .select("target_value, current_value")
    .eq("agent_id", input.agentId)
    .eq("goal_type", "gross_commission")
    .eq("year", year)
    .maybeSingle()

  const annualGoal     = goal?.target_value ? Number(goal.target_value) : null
  const goalCurrentVal = goal?.current_value ? Number(goal.current_value) : null

  // 3. YTD actuals from agent_pl_snapshot (sum of all monthly snapshots this year)
  const { data: plRows } = await svc
    .from("agent_pl_snapshot")
    .select("month_year, gci_gross")
    .eq("agent_id", input.agentId)
    .like("month_year", `${year}-%`)

  const ytdGCI = (plRows ?? []).reduce((sum, r) => sum + Number(r.gci_gross ?? 0), 0)

  // 4. Projected year-end = YTD + pro-rated remaining-year forecast.
  // We have weighted_90 ($) and weighted_180 ($); extrapolate to daysRemaining.
  // Use the 90-day weighted run-rate as the steady-state monthly rate.
  const daysRem      = daysRemainingInYear(asOf)
  const dailyRunRate = w90 / 90
  const remainingForecast = dailyRunRate * daysRem + (daysRem >= 180 ? sphere : (sphere * (daysRem / 180)))
  const projectedYearEnd = ytdGCI + Math.max(0, remainingForecast)

  // 5. Gap math
  let gapToGoal: number | null = null
  let gapPct:    number | null = null
  let remainingToGoal: number | null = null
  if (annualGoal !== null && annualGoal > 0) {
    remainingToGoal = Math.max(0, annualGoal - ytdGCI)
    gapToGoal = annualGoal - projectedYearEnd  // positive = behind
    gapPct    = Math.round((gapToGoal / annualGoal) * 10000) / 100
  }

  // To cents (forecast snapshots store dollars as numeric)
  const toCents = (n: number) => Math.round(n * 100)

  return {
    forecast_snapshot_id:     (snap?.id as string | undefined) ?? null,
    weighted_30_cents:        toCents(w30),
    weighted_90_cents:        toCents(w90),
    weighted_180_cents:       toCents(w180),
    ytd_gci_cents:            toCents(ytdGCI),
    annual_goal_cents:        annualGoal !== null ? toCents(annualGoal) : null,
    remaining_year_cents:     remainingToGoal !== null ? toCents(remainingToGoal) : null,
    projected_year_end_cents: toCents(projectedYearEnd),
    gap_to_goal_cents:        gapToGoal !== null ? toCents(gapToGoal) : null,
    gap_to_goal_pct:          gapPct,
    low_band_pct:             snap?.low_band_pct  != null ? Number(snap.low_band_pct)  : null,
    high_band_pct:            snap?.high_band_pct != null ? Number(snap.high_band_pct) : null,
    projection_note:          sphereLive.note,
    projection_basis_note:    sphereBasis,
    diagnostics: {
      sphere_note:                    sphereLive.note,
      sphere_basis_note:              sphereBasis,
      sphere_contacts_not_estimated:  sphereLive.leftOut,
      sphere_contacts_counted:        sphereLive.counted,
      sphere_unreadable:              sphereLive.unreadable,
      deal_count:           snap?.deal_count ?? 0,
      active_listing_count: snap?.active_listing_count ?? 0,
      daily_run_rate:       Math.round(dailyRunRate * 100) / 100,
      days_remaining:       daysRem,
      goal_current_value:   goalCurrentVal,
      monthly_pl_rows:      plRows?.length ?? 0,
      sphere_referral_dollars: sphere,
    },
  }
}
