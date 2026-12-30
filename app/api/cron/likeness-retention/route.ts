import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"
import { runLikenessRetentionSweep } from "@/lib/did/voice-consent"

/**
 * LIKENESS RETENTION cron (daily, off-peak — lib/kernel/cron-dispatch.ts). Clearance memo string B-31; 03 §4 and 07 §6.
 *
 * The one scheduled destruction in the product: a voice or face release whose purpose has ended (it expired) or whose person has not
 * interacted for 3 years less the 30-day destruction window is withdrawn through the existing withdrawal doors
 * (lib/did/voice-consent.ts runLikenessRetentionSweep), its voice samples are deleted, and a withdrawal whose provider deletion is
 * still not confirmed 20 days later is escalated once to platform staff. Protective only: nothing is sent and nothing is spent.
 *
 * SERVICE CLIENT, DELIBERATELY: a cron has no session, and the releases span every tenant. The provider deleters are bound here, as
 * app/actions/agent-deactivation.ts binds them for the seat-end door; a missing key yields no deleter and the door writes the
 * platform-staff task instead of claiming a deletion.
 *
 * HONEST REPORTING: a refused read is a 500 ("nothing was checked"), never an empty sweep.
 */
export async function GET(req: NextRequest) {
  const unauth = verifyCronAuth(req)
  if (unauth) return unauth

  const contextResult = await createCronRunContextAction({
    cron_name: "likeness-retention",
    cron_path: "/app/api/cron/likeness-retention/route.ts",
  })
  if (contextResult.data?.held) return NextResponse.json({ success: true, held: true, decision: contextResult.data.decision }) // cron decision door: held before any domain write
  if (!contextResult.success || !contextResult.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = contextResult.data.context_id
  await recordCronStartAction({ context_id: contextId }).catch(() => {})

  try {
    const [{ elevenLabsVoiceDeleter }, { deleteSimliFace }, { providerSessionClosers }] = await Promise.all([
      import("@/lib/providers/elevenlabs/client"),
      import("@/lib/providers/simli/faces"),
      import("@/lib/live-agent/face-render"),
    ])
    const result = await runLikenessRetentionSweep(createServiceClient(), new Date(), {
      deleteProviderVoice: elevenLabsVoiceDeleter(), deleteSimliFace, closeProviderSession: providerSessionClosers(),
    })
    if (!result.ok) {
      await recordCronFailureAction({ context_id: contextId, error: new Error(result.error ?? "the retention sweep refused"), stage: "release-read" }).catch(() => {})
      return NextResponse.json({ ok: false, error: result.error, note: "nothing was checked — this is not the same as nothing due" }, { status: 500 })
    }
    await recordCronSuccessAction({
      context_id: contextId,
      records_processed: result.withdrawn.length + result.escalated.length,
      metadata: { examined: result.examined, withdrawn: result.withdrawn.slice(0, 50), escalated: result.escalated.slice(0, 50), errors: result.errors.slice(0, 20) },
    }).catch(() => {})
    return NextResponse.json({ ok: true, examined: result.examined, withdrawn: result.withdrawn.length, escalated: result.escalated.length, errors: result.errors.length })
  } catch (e) {
    await recordCronFailureAction({ context_id: contextId, error: e instanceof Error ? e : new Error(String(e)), stage: "sweep" }).catch(() => {})
    return NextResponse.json({ ok: false, error: String((e as Error)?.message ?? e) }, { status: 500 })
  }
}
