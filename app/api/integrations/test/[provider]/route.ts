// ============================================================
// SYSTEM: L11-S03 — Provider-Specific Integration Test Route
// VIP Real Estate AI OS — Layer 11
// ============================================================
// POST /api/integrations/test/[provider]
// Auth-gated, tests provider connection using server-side credentials
// Dynamic route version that accepts provider as path param
//
// ─── TOMBSTONE (orphan doctrine §1.1, lane M3 2026-08-31) ────────────────────
// app/api/onboarding/integrations/test/route.ts DELETED. It was a body-param
// twin of THIS route — same testIntegration() call, same platform_credentials
// and brokerage_integrations writes, same INTEGRATION_CONNECTED/FAILED kernel
// events — with NO caller anywhere in the tree, while the onboarding tech-stack
// UI addresses this one (app/dashboard/onboarding/tech-stack/tech-stack-client.tsx:239,
// `fetch(`/api/integrations/test/${provider}`)`). Both authenticated on a
// Supabase SESSION, so no external caller could exist for the twin (the same
// "loop, not a door" test the opposite-missing census applies to
// /api/agentic-os/voice). NOTHING WAS MERGED because this survivor was missing
// nothing: it verifies the caller's brokerage the same way and additionally
// accepts the provider as a path param with brokerage_id optional (falling back
// to the session's own), which is a superset of the twin's required-body shape.

import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { decryptSecret } from "@/lib/security/secret-crypto"
import { testIntegration, type ProviderName, PROVIDER_METADATA } from "@/lib/onboarding/integration-tester"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { KernelEvent } from "@/lib/kernel/events"
// THE ONE brokerage_integrations.status vocabulary (lib/integrations/
// integration-status.ts). This route is the health WRITER that stamps 'error'
// on a failing integration — it spelled both values as literals, so the
// vocabulary module recorded "no writer stamps 'error'" while this one did
// (lane 81E, 2026-09-24: a writer the census could not see is still a writer).
import { INTEGRATION_STATUS_CONNECTED, INTEGRATION_STATUS_ERROR } from "@/lib/integrations/integration-status"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider: providerParam } = await params
    const provider = providerParam as ProviderName
    const supabase = await createClient()

    // Verify session
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    // Validate provider
    if (!PROVIDER_METADATA[provider]) {
      return NextResponse.json(
        { error: `Unknown provider: ${provider}` },
        { status: 400 }
      )
    }

    // Parse optional brokerage_id from body (falls back to user's brokerage)
    let brokerageId: string | undefined
    try {
      const body = await request.json().catch(() => ({}))
      brokerageId = body.brokerage_id
    } catch {
      // No body provided
    }

    // Get user's brokerage if not provided
    const { data: userData } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", user.id)
      .single()

    if (!userData?.brokerage_id) {
      return NextResponse.json(
        { error: "User not associated with a brokerage" },
        { status: 400 }
      )
    }

    // Use provided brokerage_id or fall back to user's brokerage
    const targetBrokerageId = brokerageId || userData.brokerage_id

    // Verify user belongs to brokerage
    if (!decideClaimedTenant({ actingBrokerageId: userData.brokerage_id, claimedBrokerageId: targetBrokerageId }).ok) { // The claimed-tenant rule is the ONE decision table (lane 93A, §6) — not a hand-rolled copy.
      return NextResponse.json(
        { error: "Unauthorized: Brokerage mismatch" },
        { status: 403 }
      )
    }

    // Get credentials from database (server-side only)
    const { data: credential } = await supabase
      .from("platform_credentials")
      .select("config")
      .eq("brokerage_id", targetBrokerageId)
      .eq("platform", provider)
      .maybeSingle()

    if (!credential?.config) {
      return NextResponse.json({
        pass: false,
        detail: "No credentials found - please configure first",
        provider,
      })
    }

    // Stored secrets are sealed (F7): opened here; a legacy plaintext value comes back as it is.
    const credentials = Object.fromEntries(Object.entries(credential.config as Record<string, string>).map(([k, v]) => [k, typeof v === "string" && v ? decryptSecret(v) ?? "" : v]))

    // Test the integration
    console.log(`[L11-IntegrationTest] Testing ${provider} for brokerage ${targetBrokerageId}`)
    const result = await testIntegration(provider, credentials)

    // Update platform_credentials with test result
    await supabase
      .from("platform_credentials")
      .update({
        last_tested_at: new Date().toISOString(),
        test_status: result.pass ? "pass" : "fail",
        updated_at: new Date().toISOString(),
      })
      .eq("brokerage_id", targetBrokerageId)
      .eq("platform", provider)

    // Update brokerage_integrations status
    const { error: testStatusErr } = await supabase
      .from("brokerage_integrations")
      .upsert({
        brokerage_id: targetBrokerageId,
        provider_type: PROVIDER_METADATA[provider].providerType,
        provider_name: provider,
        status: result.pass ? INTEGRATION_STATUS_CONNECTED : INTEGRATION_STATUS_ERROR,
        last_health_check_at: new Date().toISOString(),
        last_error: result.pass ? null : result.detail,
        updated_at: new Date().toISOString(),
      }, {
        onConflict: "brokerage_id,provider_name",
      })
    if (testStatusErr) console.error(`[integration-test] test result NOT saved on brokerage_integrations: ${testStatusErr.message}`)

    // Fire kernel event based on result
    const kernelEvent = result.pass 
      ? KernelEvent.INTEGRATION_CONNECTED 
      : KernelEvent.INTEGRATION_FAILED

    await processKernelEvent({
      event: kernelEvent,
      brokerageId: targetBrokerageId,
      entityType: "platform_credentials",
      entityId: targetBrokerageId,
    }).catch(err => {
      console.error("[L11-IntegrationTest] Kernel event failed (non-blocking):", err)
    })

    console.log(`[L11-IntegrationTest] ${provider} test result: ${result.pass ? "PASS" : "FAIL"}`)

    return NextResponse.json({
      pass: result.pass,
      detail: result.detail,
      provider,
    })
  } catch (error) {
    console.error("[L11-IntegrationTest] Error:", error)
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    )
  }
}

// Imported at the foot (lane 93A) so the file:line references other files hold into this one stay true (ES imports hoist).
import { decideClaimedTenant } from "@/lib/platform/acting-context"
