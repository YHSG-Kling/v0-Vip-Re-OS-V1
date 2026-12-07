import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { runProspectFollowupSweep } from "@/lib/platform/prospect-followup"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"

export const dynamic = "force-dynamic"

/**
 * Platform Prospect Follow-up Cron — the platform's own speed-to-lead. Sends
 * the intro pitch to aged 'new' prospects and ONE day-3 nudge to quiet
 * contacted ones; trial/converted/lost never touched, suppressed emails
 * skipped, failed sends retried next run (never a fake 'contacted' stamp).
 * See lib/platform/prospect-followup.ts.
 */
export async function GET(request: NextRequest) {
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  const ctx = await createCronRunContextAction({
    cron_name: "platform-prospect-followup",
    cron_path: "/app/api/cron/platform-prospect-followup/route.ts",
  })
  if (ctx.data?.held) return NextResponse.json({ success: true, held: true, decision: ctx.data.decision }) // cron decision door (155R1): held before any domain write
  if (!ctx.success || !ctx.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = ctx.data.context_id
  await recordCronStartAction({ context_id: contextId })

  try {
    const svc = createServiceClient()
    // 159I: WHO ASKED — this registered platform automation, and only because verifyCronAuth (above) verified the cron secret.
    // dispatchPlatformEmail refuses a send without it (lib/platform/platform-marketing-loop.ts PLATFORM_SEND_AUTOMATIONS).
    const { PLATFORM_FOLLOWUP_AUTOMATION_KEY } = await import("@/lib/platform/platform-marketing-loop")
    const summary = await runProspectFollowupSweep(svc, { initiator: { kind: "platform_automation", key: PLATFORM_FOLLOWUP_AUTOMATION_KEY, verifiedBy: "cron_secret" } })
    await recordCronSuccessAction({
      context_id: contextId,
      records_processed: summary.introsSent + summary.nudgesSent,
      metadata: summary as any,
    })
    return NextResponse.json({ message: "Prospect follow-up sweep complete", summary })
  } catch (e) {
    const message = e instanceof Error ? e.message : "Prospect follow-up sweep failed"
    await recordCronFailureAction({ context_id: contextId, error: message })
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
