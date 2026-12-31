"use server"

// app/actions/a2p-registration.ts
// ─────────────────────────────────────────────────────────────────────────────
// A2P 10DLC — the tenant-facing half of carrier registration on the PHONE
// settings page: read the status line and what is still missing, kick/resume
// the step machine. Broker/admin gated; the platform's master + subaccount
// creds do the actual filing (lib/voice/a2p-registration).
//
// The business profile is NOT typed here any more (wave 84D) — it is a
// BRANDING SETTING (owner: "add the registration info needed for registration
// in as a branding setting so that info is pulled for registration."), edited
// on /settings/branding's Business registration card and pulled by
// resolveA2pProfile through lib/branding/business-registration.ts.

import { withActionLedger } from "@/lib/kernel/action-ledger"
import { createServiceClient } from "@/lib/supabase/service"
// ★ ACT-AS SEAM — TWO ENTRY POINTS, ONE GATE ★ resolveActingContext for the
// status read, resolveWriteContext for the carrier filing.
import { resolveActingContext, resolveWriteContext } from "@/lib/platform/acting-context"
import { loadA2pState, describeA2pState, nextA2pStep, resolveA2pProfile, type A2pState, type A2pFieldSource } from "@/lib/voice/a2p-registration"
import { syncA2pStatus, type TenantA2pUiState } from "@/lib/voice/carrier-registration-loop"
import { redactDraftForClient, BUSINESS_REGISTRATION_SETTINGS_PATH, registrationBlockers } from "@/lib/branding/business-registration"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"

// TOMBSTONE: local isBrokerRole (["admin","broker","broker_owner","broker_admin"])
// was the BROKERAGE_FINANCE_ADMIN_USER_TYPES roster restated — carrier
// registration obligates the brokerage the same way finance does, and
// resolve-user-role.ts:539 isBrokerageFinanceAdmin (imported above) is that
// roster's one predicate (§1/§6 SAME BODY census round 3, 2026-09-09).

// TOMBSTONE (wave 84D, §1.1 — merged onto the survivor, then deleted):
// saveA2pBusinessProfileAction wrote the tenant-typed profile (EIN, privacy /
// terms URLs, and a retyped copy of the legal name / address / contact) to
// brokerage_settings.settings.a2p_business_profile. Its survivor is
// app/actions/settings/business-registration.ts:saveBusinessRegistrationAction
// (the Branding page's Business registration card), which writes the
// registration-only facts to settings.business_registration and the identity
// facts through the brokerages row's one writer (updateBrokerageIdentity) —
// no second copy of a name or an address. Live brokerage_settings held 0 rows
// on 2026-09-26, so no a2p_business_profile data was stranded.

/**
 * ONE gate, TWO channels (§6).
 *
 * WHY `mode` EXISTS. The act-as merge routed all three exports through the WRITE
 * entry point, which refuses a 'read_only' impersonation grant. Correct for
 * runA2pRegistrationAction (which files with carriers and writes
 * phone_number_events); wrong for getA2pStatusAction, which only reads the
 * registration state line. §5 — a grant walks the account and never exceeds it,
 * and "what is our carrier registration doing?" is the first question a support
 * seat asks. Nothing is widened: resolveActingContext hands back the same service
 * client under an active grant, and isBrokerRole is evaluated on the same
 * impersonated identity.
 */
async function requireBrokerCtx(
  mode: "read" | "write",
): Promise<{ ok: true; brokerageId: string } | { ok: false; error: string }> {
  const ctx = mode === "write" ? await resolveWriteContext() : await resolveActingContext()
  if (!ctx.ok) return { ok: false, error: ctx.error ?? "Unauthorized" }
  if (!ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  if (!isBrokerageFinanceAdmin({ user_type: ctx.userType })) return { ok: false, error: "Only broker / admin can manage carrier registration" }
  return { ok: true, brokerageId: ctx.brokerageId }
}

export interface A2pStatusView {
  statusLine: string
  nextStep: string
  profileSaved: boolean
  profileMissing: string[]
  state: A2pState
  /** Every field already known (registration branding setting first, then the
   *  brokerage record / owner seat) — EIN MASKED (redactDraftForClient). */
  prefill: Record<string, string>
  /** Which prefilled fields came from somewhere other than the registration record. */
  derivedKeys: string[]
  /** Where each field came from (registration | brokerage | owner_seat | default | storefront). */
  sources: Record<string, A2pFieldSource>
  /** Where the tenant completes what is missing (the Branding card). */
  settingsPath: string
  /** Wave 159 (lane R4): what stands between the brokerage and a filing — a number, then every missing business detail —
   *  from the ONE list (lib/branding/business-registration.ts registrationBlockers) the telephone board prints too. */
  blockers: string[]
  /** Wave 140G: the tenant's ONE texting state, derived from the stored
   *  carrier phase (lib/voice/carrier-registration-loop.ts tenantA2pUiState):
   *  AVAILABLE | PENDING_REGISTRATION | ACTION_REQUIRED | RESTRICTED. */
  uiState: TenantA2pUiState
  uiLabel: string
  /** The honest reason behind the state — the PROVIDER's reason when halted. */
  reason: string
  /** true when a credential / compliance refusal halted automatic filing. */
  halted: boolean
}

export async function getA2pStatusAction(): Promise<{ ok: true; status: A2pStatusView } | { ok: false; error: string }> {
  // READ — the status line only. A read_only act-as grant may see it (§5).
  const auth = await requireBrokerCtx("read")
  if (!auth.ok) return auth
  const svc = createServiceClient()
  // READ: resolveA2pProfile never writes (84D retired the derived-copy persist);
  // syncA2pStatus with probeOnly evaluates the stored state without running.
  const [{ state }, v, sync] = await Promise.all([
    loadA2pState(svc, auth.brokerageId),
    resolveA2pProfile(svc, auth.brokerageId),
    syncA2pStatus(svc, auth.brokerageId, { probeOnly: true }),
  ])
  return {
    ok: true,
    status: {
      // With no number there is nothing to file, so the step machine's "next step: customer profile" is not the state —
      // the carrier loop's own no-number sentence is (wave 159, lane R4).
      statusLine: sync.phase === "no_numbers" ? sync.reason : describeA2pState(state),
      nextStep: nextA2pStep(state),
      profileSaved: v.ok,
      profileMissing: v.ok ? [] : v.missing,
      state,
      prefill: redactDraftForClient(v.draft),
      derivedKeys: v.derivedKeys ?? [],
      sources: v.sources ?? {},
      settingsPath: BUSINESS_REGISTRATION_SETTINGS_PATH,
      blockers: registrationBlockers({ hasNumber: sync.phase !== "no_numbers", profileMissing: v.ok ? [] : v.missing }),
      uiState: sync.uiState,
      uiLabel: sync.uiLabel,
      reason: sync.reason,
      halted: !!sync.halted,
    },
  }
}

/** Kick/resume registration — every call advances as far as carriers allow
 *  right now and polls the async reviews. Safe to press repeatedly.
 *  Wave 140G: this is a HUMAN resume — it runs the same pass the hourly loop
 *  runs (syncA2pStatus: ports, both lanes, phase audit + bell) and is the one
 *  tenant-side door that lifts a credential / compliance halt once. */
export async function runA2pRegistrationAction(): Promise<{ ok: boolean; statusLine: string; uiState?: TenantA2pUiState; uiLabel?: string; error?: string }> {
  // WRITE — files with the carriers and stamps phone_number_events.
  const auth = await requireBrokerCtx("write")
  if (!auth.ok) return { ok: false, statusLine: "", error: auth.error }
  const svc = createServiceClient()
  // A refused run (another run is filing, or the claim could not be written) settles as REFUSED, never as a failed filing.
  // A resume can re-file a fee-bearing registration, so it is on the action ledger.
  let synced: Awaited<ReturnType<typeof syncA2pStatus>> | null = null
  const receipt = await withActionLedger<{ success: boolean; error?: string; refused?: boolean }>(
    { brokerageId: auth.brokerageId, action: "platform.business_registration.resume", actor: { type: "user", userId: auth.userId }, subject: { type: "provider_credential", ref: "phone:twilio_a2p" }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", trustClass: "authorized_human" },
    async () => {
      synced = await syncA2pStatus(svc, auth.brokerageId, { resume: true })
      return { success: synced.ok, error: synced.ok ? undefined : synced.reason, refused: synced.refused }
    },
    {
      settle: (x) => x.success ? { status: "executed", outcome: "resumed" } : x.refused ? { status: "skipped", outcome: "refused", error: x.error ?? null } : { status: "failed", outcome: "resume_failed", error: x.error ?? null },
      replay: (claim) => ({ success: false, error: `The registration resume was not run (${claim.kind}).` }),
    },
  )
  const r = synced as Awaited<ReturnType<typeof syncA2pStatus>> | null
  if (!r) return { ok: false, statusLine: "", error: receipt.error ?? "The registration resume was not run." }
  const { state } = await loadA2pState(svc, auth.brokerageId)
  const { error: auditError } = await svc.from("phone_number_events").insert({
    brokerage_id: auth.brokerageId, phone_number: "a2p",
    event_type: "webhooks_bound", source: "a2p_registration",
    notes: `A2P step machine ran → ${nextA2pStep(state)}${!r.ok ? ` (error: ${r.reason.slice(0, 160)})` : ""}`,
  })
  if (auditError) console.error("[a2p-registration] resume audit line refused:", auditError.message)
  return { ok: r.ok, statusLine: r.refused ? r.reason : describeA2pState(state), uiState: r.uiState, uiLabel: r.uiLabel, error: r.ok ? undefined : r.reason }
}
