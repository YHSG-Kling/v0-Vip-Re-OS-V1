import {
NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

export async function GET(req: NextRequest) {
  // Cron auth — see lib/cron-auth.ts
  const unauth = verifyCronAuth(req)
  if (unauth) return unauth

  const contextResult = await createCronRunContextAction({
    cron_name: "engagement-scores",
    cron_path: "/app/api/cron/engagement-scores/route.ts",
  })
  if (contextResult.data?.held) return NextResponse.json({ success: true, held: true, decision: contextResult.data.decision }) // cron decision door (155R1): held before any domain write
  if (!contextResult.success || !contextResult.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = contextResult.data.context_id
  const startRecordResult = await recordCronStartAction({ context_id: contextId })
  if (!startRecordResult.success) {
    console.error("[EngagementScores] Failed to record cron start:", startRecordResult.error)
  }

  const ranAt = new Date().toISOString()
  const supabase = createServiceClient()
  const errors: string[] = []
  let processed = 0
  let clientEngagement: { candidates: number; updated: number; skippedFresh: number; failed: number } | null = null
  let outerFailed = false

  try {
    const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()
    const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()

    const { data: recentActivities } = await supabase
      .from("activities")
      .select("contact_id")
      .gte("created_at", sevenDaysAgo)
      .not("contact_id", "is", null)

    const contactIds = [
      ...new Set((recentActivities ?? []).map((a) => a.contact_id).filter(Boolean)),
    ] as string[]

    for (const contactId of contactIds.slice(0, 100)) {
      try {
        const { count } = await supabase
          .from("activities")
          .select("*", { count: "exact", head: true })
          .eq("contact_id", contactId)
          .gte("created_at", thirtyDaysAgo)

        const score = Math.min(100, (count ?? 0) * 10)

        await sentinelWrite(
          supabase,
          supabase
            .from("contacts")
            .update({ engagement_score: score, updated_at: new Date().toISOString() })
            .eq("id", contactId),
          {
            table: "contacts",
            flow: "engagement_score_recompute_cron",
            reason:
              "derived engagement score recomputed from scratch on every cron pass; the activities count it is derived from is the record of fact, so one contact's refused stamp must not abort the remaining 99 in the batch",
          },
        )

        processed++
      } catch (err: any) {
        errors.push(`Contact ${contactId}: ${err.message}`)
      }
    }

    // THE PAST-CLIENT ENGAGEMENT SCORE (wave 157, lane 157O.3 — owner D26 "the engagement-score scheduler"). The past-clients
    // screen and the referrals sphere maths read client_engagement_scores; this nightly pass keeps it current through the ONE
    // scorer the person's "Recalculate score" also uses (lib/sphere/client-engagement-score.ts). At most once a day per client
    // (a client scored within 20 h is skipped), bounded per run, every per-client failure listed in `errors` and left stale so
    // the next night retries it. The run record below (records_processed + metadata.clientEngagement) is the receipt.
    const { recalculateClientEngagementScores } = await import("@/lib/sphere/client-engagement-score")
    const sweep = await recalculateClientEngagementScores(supabase, { now: new Date(ranAt), limit: 200 })
    clientEngagement = { candidates: sweep.candidates, updated: sweep.updated, skippedFresh: sweep.skippedFresh, failed: sweep.failures.length }
    processed += sweep.updated
    for (const f of sweep.failures) errors.push(`Client engagement score ${f.contactId} (${f.brokerageId}): ${f.error}`)
  } catch (err: any) {
    errors.push(`Engagement scores cron failed: ${err.message}`)
    // PLATFORM-WIDE FAILURE, WRITTEN DELIBERATELY UNTENANTED — the one place in
    // this wave where no tenant is the honest answer, and it is defended rather
    // than assumed.
    //
    // This catch is the OUTER catch of a sweep that runs across EVERY brokerage
    // (the per-item failures are caught inside the loop and pushed to `errors`).
    // What failed is the job, not one tenant's work, so there is no record to
    // resolve a tenant through and inventing one would attribute a platform
    // outage to whichever brokerage happened to be first.
    //
    // Writing it untenanted is not "a row nobody can read", which is the rule
    // this wave otherwise follows. Measured, not assumed: `lib/platform/ai-ops.ts:73`
    // reads `automation_errors` CROSS-TENANT on the service client with NO
    // brokerage predicate (`.not("status","in","(resolved,dismissed)")`), its row
    // type carries `brokerageId: string | null` explicitly, and
    // `app/actions/superadmin/ai-ops.ts:resolveAutomationErrorAction` resolves by
    // id with no brokerage predicate either. So this row IS visible and IS
    // resolvable — on the platform AI-ops console, which is exactly the audience
    // a platform-wide cron failure belongs to, and is invisible to tenants, which
    // is exactly right for a failure that is not theirs.
    //
    // The `void` fire-and-forget it replaces discarded the insert's own outcome,
    // so a refused error-log looked identical to a filed one.
    const { error: engagement_scores_log_error } = await supabase
      .from("automation_errors")
      .insert({ brokerage_id: null, workflow_name: "engagement-scores", error_message: err.message, severity: "error", created_at: ranAt })
    if (engagement_scores_log_error) {
      // The ORIGINAL failure is already in `errors` and in the response body, so a
      // failure to FILE it is reported beside it and never replaces it.
      console.error("[EngagementScores] automation_errors insert refused:", engagement_scores_log_error.message)
    }
    outerFailed = true
    await recordCronFailureAction({ context_id: contextId, error: err, stage: "main-processing" })
  }

  if (errors.length === 0) {
    await recordCronSuccessAction({ context_id: contextId, records_processed: processed, metadata: { ranAt, errors, clientEngagement } })
  } else if (!outerFailed) {
    // Per-item failures (wave 157): the run still did work, but "some clients were not scored" must not read as a clean run —
    // the failure is recorded with the count, and each failed client stays stale for the next night's retry.
    await recordCronFailureAction({ context_id: contextId, error: new Error(`${errors.length} item(s) failed: ${errors.slice(0, 3).join(" · ")}`), stage: "per-item" })
  }

  return NextResponse.json({ ok: errors.length === 0, ranAt, processed, skipped: 0, errors, clientEngagement })
}
