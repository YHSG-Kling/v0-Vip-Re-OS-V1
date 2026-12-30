"use server"

// app/actions/superadmin/a2p-verify.ts
// ─────────────────────────────────────────────────────────────────────────────
// PRE-PRODUCTION A2P VERIFICATION — a MOCK run of the registration step machine for one tenant. It checks the saved business
// profile, the master account and the subaccount, reports the next step, and makes NO provider write (wave 160 F6: it used to
// create real TrustHub bundles). Providers-gated + audited; honest errors name exactly what is missing.

import { createServiceClient } from "@/lib/supabase/service"
import { headers } from "next/headers"
import { requireProviders } from "@/lib/auth/platform-guard"
import { runA2pRegistration, describeA2pState, nextA2pStep } from "@/lib/voice/a2p-registration"

// TOMBSTONE: local requireProviders merged onto lib/auth/platform-guard.ts
// requireProviders (imported above) — §1/§6 SAME BODY census round 3,
// 2026-09-09.

export async function verifyA2pPipelineMockAction(brokerageId: string): Promise<{
  ok: boolean; statusLine: string; nextStep: string; error?: string
}> {
  const auth = await requireProviders()
  if (!auth.ok) return { ok: false, statusLine: "", nextStep: "", error: auth.error }
  if (!/^[0-9a-f-]{36}$/i.test(brokerageId)) return { ok: false, statusLine: "", nextStep: "", error: "Enter a valid brokerage id (uuid)" }

  const svc = createServiceClient()
  const { data: brk } = await svc.from("brokerages").select("id, name").eq("id", brokerageId).maybeSingle()
  if (!brk) return { ok: false, statusLine: "", nextStep: "", error: "Brokerage not found" }

  // Wave 140G: a platform staffer's explicit verify run RESUMES a halted tenant
  // once (haltVerdict) — the one human door on the platform side; the hourly
  // loop never does.
  const r = await runA2pRegistration(svc, brokerageId, { mock: true, resume: true })

  try {
    const hdrs = await headers()
    await svc.from("superadmin_audit_log").insert({
      actor_user_id: auth.userId, actor_email: auth.email,
      action: "a2p_pipeline.mock_verified", target_type: "brokerage", target_id: brokerageId,
      details: { advancedTo: r.advancedTo, ok: r.ok, error: r.error ?? null, mock: true },
      ip_address: hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"), user_agent: hdrs.get("user-agent"),
    })
  } catch (err) { console.error("[a2p-verify audit] failed:", err) }

  return {
    ok: r.ok,
    statusLine: `${(brk as any).name}: ${describeA2pState(r.state)} (MOCK run — nothing was created or filed at Twilio)`,
    nextStep: nextA2pStep(r.state),
    error: r.error,
  }
}
