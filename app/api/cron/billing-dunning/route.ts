import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { runDunningSweep } from "@/lib/billing/dunning"
import { reconcileSubscriptionsFromStripe } from "@/lib/billing/seat-sync"
import { runSubscriptionLifecycleSweep } from "@/lib/billing/stripe-subscription-ops"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"

export const dynamic = "force-dynamic"

/**
 * Billing Dunning Cron — daily past-due payment recovery. Walks every
 * past_due/unpaid subscription and sends the next due step of the dunning
 * ladder (in-app always, email when SendGrid creds exist), deduped per
 * episode via platform_dunning_events. See lib/billing/dunning.ts.
 *
 * STEP 2 (wave 79A) — SEAT / TIER RECONCILE: Stripe is the tenant's truth for
 * tier + purchased seat packages; the webhook keeps rows current per event
 * and this daily pass repairs what a missed delivery left behind
 * (lib/billing/seat-sync.ts). Skips honestly (reported, not passed) when
 * Stripe is not configured. Same cron, same ledger row, second summary key.
 */
export async function GET(request: NextRequest) {
  const unauth = verifyCronAuth(request)
  if (unauth) return unauth

  const ctx = await createCronRunContextAction({
    cron_name: "billing-dunning",
    cron_path: "/app/api/cron/billing-dunning/route.ts",
  })
  if (ctx.data?.held) return NextResponse.json({ success: true, held: true, decision: ctx.data.decision }) // cron decision door (155R1): held before any domain write
  if (!ctx.success || !ctx.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = ctx.data.context_id
  await recordCronStartAction({ context_id: contextId })

  try {
    const svc = createServiceClient()
    const summary = await runDunningSweep(svc)
    // A reconcile failure must not hide the dunning result (and vice versa):
    // it is caught, reported under its own key, and the cron row still records
    // what dunning did.
    const seatSync = await reconcileSubscriptionsFromStripe(svc).catch((e: unknown) => ({
      candidates: 0, retrieved: 0, patched: 0, tierChanged: 0, unmatched: [], skipped: false,
      errors: [{ subscriptionId: "*", error: (e as Error)?.message ?? "seat reconcile threw" }],
    }))
    // STEP 3 (wave 99A) — TRIAL / RENEWAL LIFECYCLE. Runs AFTER the reconcile
    // so Stripe-linked rows already carry Stripe's status; this step ends LOCAL
    // trials (convert with a card on file, else pause) and sends the trial-end /
    // renewal reminders once per cycle (lib/billing/stripe-subscription-ops.ts
    // runSubscriptionLifecycleSweep). Same cron, same ledger row, third key.
    const lifecycle = await runSubscriptionLifecycleSweep(svc).catch((e: unknown) => ({
      scanned: 0, converted: 0, expired: 0, remindersAttempted: 0, remindersSent: 0, confirmationsSent: 0, noticesReplayed: 0, renewalsHeld: 0, renewalsResumed: 0, cancelAtReached: 0,
      errors: [(e as Error)?.message ?? "lifecycle sweep threw"],
      unchecked: [(e as Error)?.message ?? "lifecycle sweep threw"],
    }))
    // STEP 4 (wave 157, lane 157E — cron_manager stewards the window) — SPONSOR CONVERSION. Runs AFTER the lifecycle step so a
    // payer's ended / suspended / un-cancelled row is already current: a payer live again closes its open offers once; an offer past
    // its 30-day window expires (nothing charged, nothing moved); a payer whose plan is ending with no offers yet for the cycle (a
    // portal cancellation, a non-renewal, a payment failed past grace) has them issued. lib/kernel/sponsor-conversion.ts.
    const sponsorConversion = await (async () => (await import("@/lib/kernel/sponsor-conversion")).runSponsorConversionSweep(svc))().catch((e: unknown) => ({
      reconciled: 0, expired: 0, issued: 0, escalated: 0, errors: [(e as Error)?.message ?? "sponsor conversion sweep threw"],
    }))
    // Wave 160 LP2 r8: a billing record that could not be read is a FAILED run, never a success with a note in it.
    if (lifecycle.unchecked.length > 0) {
      const message = `billing lifecycle could not check: ${lifecycle.unchecked.join("; ")}`.slice(0, 1000)
      await recordCronFailureAction({ context_id: contextId, error: message })
      return NextResponse.json({ error: message, summary, seatSync, lifecycle, sponsorConversion }, { status: 500 })
    }
    await recordCronSuccessAction({
      context_id: contextId,
      records_processed: summary.stepsSent + lifecycle.expired + lifecycle.converted + lifecycle.remindersSent + sponsorConversion.issued + sponsorConversion.expired + sponsorConversion.reconciled + sponsorConversion.escalated,
      metadata: { ...(summary as any), seatSync, lifecycle, sponsorConversion },
    })
    return NextResponse.json({ message: "Dunning sweep complete", summary, seatSync, lifecycle, sponsorConversion })
  } catch (e) {
    const message = e instanceof Error ? e.message : "Dunning sweep failed"
    await recordCronFailureAction({ context_id: contextId, error: message })
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
