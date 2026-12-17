import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { runCredentialRefresh } from "@/lib/security/oauth-refresh"
import { runSocialTokenSweep } from "@/lib/social/token-refresh"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"

export const dynamic = "force-dynamic"

/**
 * Credential Refresh Cron — the automation the refresh runner was missing
 * (it was staff-button-only) + the vendor audit's worst gap (social tokens in
 * social_media_accounts were never scanned and silently expired):
 *   1. runCredentialRefresh — Google/Microsoft/QBO refresh-token exchange
 *      (provider-gated, encrypted-on-write).
 *   2. runSocialTokenSweep — Meta long-lived exchange + LinkedIn refresh +
 *      honest reconnect nudges for what can't be renewed automatically.
 */
export async function GET(request: NextRequest) {
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  const ctx = await createCronRunContextAction({
    cron_name: "credential-refresh",
    cron_path: "/app/api/cron/credential-refresh/route.ts",
  })
  if (ctx.data?.held) return NextResponse.json({ success: true, held: true, decision: ctx.data.decision }) // cron decision door (155R1): held before any domain write
  if (!ctx.success || !ctx.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = ctx.data.context_id
  await recordCronStartAction({ context_id: contextId })

  try {
    const svc = createServiceClient()
    // D22 (wave 157, lane 157O.2): the LOW-RISK AUTO-ACTION — the scheduler passed verifyCronAuth above, so the registered policy
    // decides it with no person in the loop (bounded to the sweep's own 1,500-row ceiling); decision + actual result are receipted.
    const [{ runUnderApprovalTier }, { CREDENTIAL_REFRESH_AUTOMATION_KEY, CREDENTIAL_REFRESH_MAX_UNITS }] = await Promise.all([import("@/lib/platform/approval-tiers-platform"), import("@/lib/kernel/approval-tiers")])
    const governed = await runUnderApprovalTier(
      { path: "server_action:app/actions/superadmin/ai-ops.ts#runCredentialRefreshAction", initiator: { kind: "platform_policy", policyKey: CREDENTIAL_REFRESH_AUTOMATION_KEY, verifiedBy: "cron_secret", units: CREDENTIAL_REFRESH_MAX_UNITS },
        scope: { brokerageId: null }, subject: { type: "platform_credentials", id: null }, now: new Date() },
      () => runCredentialRefresh(svc as any),
      { client: svc as any, summarize: (x) => ({ attempted: x.attempted, refreshed: x.refreshed, skipped: x.skipped, failed: x.failed }) },
    )
    if (!governed.ok) console.error(`[credential-refresh] the token sweep did not run: ${governed.error}`)
    const creds = governed.ok ? governed.result : { attempted: 0, refreshed: 0, skipped: 0, failed: 0 }
    const social = await runSocialTokenSweep(svc)
    const summary = { credentials: { attempted: creds.attempted, refreshed: creds.refreshed, skipped: creds.skipped, failed: creds.failed }, social }
    await recordCronSuccessAction({
      context_id: contextId,
      records_processed: creds.refreshed + social.exchanged + social.refreshed,
      metadata: summary as any,
    })
    return NextResponse.json({ message: "Credential refresh sweep complete", summary })
  } catch (e) {
    const message = e instanceof Error ? e.message : "Refresh sweep failed"
    await recordCronFailureAction({ context_id: contextId, error: message })
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
