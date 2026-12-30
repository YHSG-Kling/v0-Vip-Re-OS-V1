import { NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import {
  createCronRunContextAction,
  recordCronStartAction,
  recordCronSuccessAction,
  recordCronFailureAction,
} from "@/app/actions/cron-kernel"
import { verifyCronAuth } from "@/lib/cron-auth"
import { enqueueApprovalNotifications, enqueueHeldAccountReminders, enqueueUnassignedLineNotices } from "@/lib/intelligence/mobile-approval-queue"

/**
 * APPROVAL-PUSH cron (every 2h) — approval latency is the egress's critical path.
 * Two-tier: the responsible AGENT is alerted on every pending approval (front line);
 * the brokerage's MANAGERS are escalated only when a deliverable has sat unapproved for
 * 4+ hours. Idempotent per (user, message, type), so re-running won't spam.
 */
export async function GET(req: NextRequest) {
  const unauth = verifyCronAuth(req)
  if (unauth) return unauth

  const contextResult = await createCronRunContextAction({
    cron_name: "approval-push",
    cron_path: "/app/api/cron/approval-push/route.ts",
  })
  if (contextResult.data?.held) return NextResponse.json({ success: true, held: true, decision: contextResult.data.decision }) // cron decision door (155R1): held before any domain write
  if (!contextResult.success || !contextResult.data) {
    return NextResponse.json({ error: "Failed to create cron context" }, { status: 500 })
  }
  const contextId = contextResult.data.context_id
  await recordCronStartAction({ context_id: contextId }).catch(() => {})

  const supabase = createServiceClient()
  const errors: string[] = []
  let agentAlerts = 0
  let managerEscalations = 0

  try {
    // Brokerages with pending client-message OR dial-batch approvals.
    const [{ data: pendRows, error }, { data: dialRows }] = await Promise.all([
      supabase.from("agent_client_messages").select("brokerage_id").eq("status", "proposed").limit(5000),
      supabase.from("ai_isa_call_batches").select("brokerage_id").eq("status", "proposed").limit(5000),
    ])
    if (error) throw error
    const brokerages = Array.from(new Set([
      ...((pendRows ?? []) as Array<{ brokerage_id: string }>).map((r) => r.brokerage_id),
      ...((dialRows ?? []) as Array<{ brokerage_id: string }>).map((r) => r.brokerage_id),
    ]))

    const { enqueueDialBatchNotifications } = await import("@/lib/ai-isa/voice-dial-batch")
    for (const brokerageId of brokerages) {
      try {
        // Self-resolving two-tier push: agents (front line) + manager escalation at 4h —
        // for client messages AND ISA dial batches (agent-first on both).
        const r = await enqueueApprovalNotifications(brokerageId, supabase)
        const d = await enqueueDialBatchNotifications(brokerageId, supabase)
        agentAlerts += r.agentAlerts + d.agentAlerts
        managerEscalations += r.managerEscalations + d.managerEscalations
      } catch (e: any) {
        errors.push(`${brokerageId}: ${e?.message ?? String(e)}`)
      }
    }

    // LV-COMMS r5: held social accounts (remind, escalate, close) and released / departed-seat lines (surface once).
    const [settingsRows, lineRows] = await Promise.all([
      supabase.from("brokerage_settings").select("brokerage_id, settings").limit(5000),
      supabase.from("tenant_phone_numbers").select("brokerage_id, is_active, agent_user_id").limit(5000),
    ])
    if (settingsRows.error || lineRows.error) errors.push(`holds/lines: ${(settingsRows.error ?? lineRows.error)!.message}`)
    for (const s of (settingsRows.data ?? []) as Array<{ brokerage_id: string; settings: Record<string, unknown> | null }>) {
      if (!s.settings?.social_supervision) continue
      const r = await enqueueHeldAccountReminders(s.brokerage_id, supabase)
      errors.push(...r.errors.map((e) => `${s.brokerage_id}: ${e}`))
    }
    for (const brokerageId of new Set(((lineRows.data ?? []) as Array<{ brokerage_id: string | null; is_active: boolean | null; agent_user_id: string | null }>).filter((l) => l.brokerage_id && (l.is_active === false || l.agent_user_id)).map((l) => l.brokerage_id as string))) {
      const r = await enqueueUnassignedLineNotices(brokerageId, supabase)
      errors.push(...r.errors.map((e) => `${brokerageId}: ${e}`))
    }

    // WAVE 157 (157R.2, D08 / W157-32): HELD SENDS PAST THEIR REVIEW WINDOW EXPIRE DURABLY — one terminal row each (who: the
    // deterministic rule; when; why: the tenant's window and the hold's age), never a send. The expired hold stays in the approval
    // queue until a person re-drafts or dismisses it (lib/providers/dispatch.ts expireAgedHeldSends). Tenants are those with a hold
    // older than the shortest window a tenant may set; each tenant's own window then decides.
    let heldExpired = 0, heldRemaining = 0
    try {
      const { HELD_SEND_EXPIRY_MIN_DAYS } = await import("@/lib/kernel/held-send-expiry")
      const now = new Date()
      // The tenants to sweep: every tenant holding a held send at least the shortest window old. Paged (keyset on id) — no cap.
      const oldHolds: Array<{ brokerage_id: string | null }> = []
      let holdErr: { message: string } | null = null
      for (let after: string | null = null; ;) {
        let q = supabase.from("agent_action_ledger").select("id, brokerage_id").eq("action", "comms.decision.wait")
          .lte("created_at", new Date(now.getTime() - HELD_SEND_EXPIRY_MIN_DAYS * 86_400_000).toISOString())
        if (after) q = q.gt("id", after)
        const { data, error } = await q.order("id", { ascending: true }).limit(1000)
        if (error) { holdErr = error; break }
        const page = (data ?? []) as Array<{ id: string; brokerage_id: string | null }>
        oldHolds.push(...page)
        if (page.length < 1000) break
        after = page[page.length - 1].id
      }
      if (holdErr) errors.push(`held-send expiry read refused: ${holdErr.message}`)
      const { expireAgedHeldSends } = await import("@/lib/providers/dispatch")
      for (const brokerageId of Array.from(new Set(((oldHolds ?? []) as Array<{ brokerage_id: string | null }>).map((r) => r.brokerage_id).filter((b): b is string => !!b)))) {
        const r = await expireAgedHeldSends(supabase, { brokerageId, now, trigger: "approval-push cron" })
        heldExpired += r.expired
        heldRemaining += r.remaining // 157R.2 round 2: a run that hit its limit carries on next run — counted, never reported done
        errors.push(...r.errors.map((e) => `${brokerageId}: ${e}`))
      }
    } catch (e: any) {
      errors.push(`held-send expiry sweep: ${e?.message ?? String(e)}`)
    }

    // HELD VOICEMAIL CAMPAIGNS (wave 160 LP1): escalate once, close on a lifted hold or a cancelled campaign. Sends nothing.
    let held = { open: 0, escalated: 0, closed: 0 }
    try {
      const { tickHeldDrops } = await import("@/lib/voicedrop/held-drop-exceptions")
      const r = await tickHeldDrops(supabase)
      held = r
      errors.push(...r.errors)
    } catch (e: any) {
      errors.push(`held voicemail campaigns: ${e?.message ?? String(e)}`)
    }

    await recordCronSuccessAction({
      context_id: contextId, records_processed: agentAlerts + managerEscalations + heldExpired,
      metadata: { agentAlerts, managerEscalations, heldExpired, heldExpiryRemaining: heldRemaining, brokerages: brokerages.length, heldDropsOpen: held.open, heldDropsEscalated: held.escalated, heldDropsClosed: held.closed, errors: errors.slice(0, 20) },
    }).catch(() => {})
    return NextResponse.json({ ok: true, agentAlerts, managerEscalations, heldExpired, heldExpiryRemaining: heldRemaining, brokerages: brokerages.length, errors: errors.length })
  } catch (e: any) {
    await recordCronFailureAction({ context_id: contextId, error: e, stage: "main-processing" }).catch(() => {})
    return NextResponse.json({ ok: false, error: e?.message ?? String(e), errors }, { status: 500 })
  }
}
