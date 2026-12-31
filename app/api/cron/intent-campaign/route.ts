import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import {
  createCronRunContextAction, recordCronStartAction, recordCronSuccessAction, recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"
import { runIntentCampaign, runTerritoryIntelligencePhase } from "@/lib/kernel/intent-campaign"
import { activeSubscriberBrokerageIds } from "@/lib/lead-pipeline/subscription-gate"
import { sweepConnectedIdxActivity } from "@/lib/intent/external-activity"
import { collectError } from "@/lib/errors/collect-error"

export async function GET(req: NextRequest) {
  const unauth = verifyCronAuth(req)
  if (unauth) return unauth
  const ctx = await createCronRunContextAction({ cron_name: "intent-campaign", cron_path: "/app/api/cron/intent-campaign/route.ts" })
  if (ctx.data?.held) return NextResponse.json({ success: true, held: true, decision: ctx.data.decision }) // cron decision door (155R1): held before any domain write
  if (!ctx.success || !ctx.data) return NextResponse.json({ error: "ctx" }, { status: 500 })
  const contextId = ctx.data.context_id
  await recordCronStartAction({ context_id: contextId }).catch(() => {})
  const supabase = createServiceClient()
  const errors: string[] = []
  const agg: Record<string, number> = {}
  try {
    // ACTIVE-TENANT GATE (owner canonical): this campaign scrapes BatchData
    // motivated-seller counts + Exa buyer intent per market — only tenants with
    // a live (active/trialing) subscription may be scraped for. Churned/past_due
    // tenants are skipped; no tenants → honest no-op.
    const { data: subs } = await supabase.from("subscriptions").select("brokerage_id, status, trial_end")
    const activeIds = activeSubscriberBrokerageIds((subs ?? []) as Array<{ brokerage_id: string | null; status: string | null; trial_end?: string | null }>)
    const { data: rows, error } = await supabase.from("brokerages").select("id").limit(500)
    if (error) throw error
    const activeRows = ((rows ?? []) as Array<{ id: string }>).filter((b) => activeIds.has(b.id))
    if (activeRows.length === 0) {
      await recordCronSuccessAction({ context_id: contextId, records_processed: 0, metadata: { no_op_reason: "no_active_subscribers" } }).catch(() => {})
      return NextResponse.json({ ok: true, no_op_reason: "no_active_subscribers" })
    }
    // F7 (wave 160): the DAILY phase of this same job — connected-IDX saved listings (lib/intent/external-activity.ts).
    if (req.nextUrl.searchParams.get("phase") === "idx-activity") {
      const idx = await sweepConnectedIdxActivity(supabase, activeRows.map((b) => b.id))
      await recordCronSuccessAction({ context_id: contextId, records_processed: idx.polled, metadata: { ...idx } }).catch(() => {})
      return NextResponse.json({ ok: true, ...idx })
    }
    for (const b of activeRows) {
      try {
        const r = await runIntentCampaign(b.id, {}, supabase) as unknown as Record<string, unknown>
        for (const [k, v] of Object.entries(r)) if (typeof v === "number") agg[k] = (agg[k] ?? 0) + v
      } catch (e: any) { errors.push(`${b.id}: ${e?.message ?? String(e)}`) }
    }

    // TERRITORY-CENTRIC INTELLIGENCE PHASE (wave 65A, owner data_steward) —
    // folded into this EXISTING daily tick per the wave-65 instruction ("no new
    // cron"). Owner ruling 2026-09-15: no compliance gating on this class of
    // intelligence gathering; the territory boundary (active tenant territories
    // ONLY) still applies and is enforced inside runTerritoryIntelligencePhase
    // (and a second time inside each app/actions/lead-intelligence.ts scraper it
    // calls — defense in depth). Failures are reported via collectError, never
    // swallowed, and never fail the whole cron run over one territory.
    let territoryPhase: Awaited<ReturnType<typeof runTerritoryIntelligencePhase>> | null = null
    try {
      territoryPhase = await runTerritoryIntelligencePhase(supabase)
      for (const [k, v] of Object.entries(territoryPhase)) if (typeof v === "number") agg[`territory_${k}`] = (agg[`territory_${k}`] ?? 0) + v
    } catch (e: any) {
      errors.push(`territory-intelligence-phase: ${e?.message ?? String(e)}`)
      await collectError({ workflowName: "intent_campaign_territory_intelligence", errorMessage: e?.message ?? String(e), stack: e?.stack, severity: "medium", context: { stage: "cron-route" } })
    }

    await recordCronSuccessAction({ context_id: contextId, records_processed: agg["markets"] ?? 0, metadata: { ...agg, territory_no_op_reason: territoryPhase?.noOpReason ?? null, errors: errors.slice(0, 10) } }).catch(() => {})
    return NextResponse.json({ ok: true, ...agg, territoryPhase })
  } catch (e: any) {
    await recordCronFailureAction({ context_id: contextId, error: e, stage: "main-processing" }).catch(() => {})
    return NextResponse.json({ ok: false, error: e?.message ?? String(e), errors }, { status: 500 })
  }
}
