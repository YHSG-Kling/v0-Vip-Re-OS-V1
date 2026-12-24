"use server"

/**
 * TCPA compliance controls — real actions on the existing consent/suppression
 * infrastructure (not a report). Records a staff ATTESTATION of consent, or a
 * staff-recorded opt-out, on the contact_consent_events audit trail via the
 * canonical persistContactConsent. Auth-gated + brokerage-scoped: a contactId is
 * verified to belong to the caller's brokerage before any write (the underlying
 * persist uses the service client, so the tenant check lives here).
 *
 * WAVE 159 (lane 159E1, review R2D-01 — P0). "Record consent" MANUFACTURED CONSENT. It set contacts.tcpa_consent = true and wrote
 * a consent row whose wording was the public check-box text ("By checking this box, you agree…") plus "[recorded by staff: note]" —
 * a box the person never saw and never ticked — and the ONE decision read that row as evidence: an AI-voice call and a marketing
 * text went on one staff click. Now:
 *   · consented TRUE is a STAFF ATTESTATION, recorded through the ONE seam (lib/contact-pipeline/staff-consent-attestation.ts
 *     staffConsentAttestation — the same seam the import and the staff create use). It must say how and when the person agreed;
 *     it names who attested, their role and the written record; its wording is what staff stated, never the box wording. It is
 *     WEIGHED only in decidePromotionalContact, which lets it unlock nothing that needs the person's own consent.
 *   · contacts.tcpa_consent is no longer set to true here — the decision never accepts an attestation, so the condition for setting
 *     it ("unless the gate's own decision would accept the row") is never met.
 *   · consented FALSE (staff recording an opt-out) keeps working, keeps its source (compliance_panel:tcpa) and still clears the flag;
 *     its wording now says what it is (a staff-recorded opt-out) instead of the box text it used to carry.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { persistContactConsent } from "@/lib/kernel/compliance/require-contact-consent"
import { staffConsentAttestation, staffAttestationText, STAFF_ATTESTATION_METHODS, STAFF_ATTESTATION_LIMIT, type StaffAttestationMethod } from "@/lib/contact-pipeline/staff-consent-attestation"
// THE tenant roster, defined once (see the tombstone below).
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

// ═══════════════════════════════════════════════════════════════════════════
// TOMBSTONE — `COMPLIANCE_ROLES = ["broker","broker_owner","broker_admin",
//              "admin","team_lead","compliance_officer"]`
// ═══════════════════════════════════════════════════════════════════════════
// DELETED as a LITERAL (§6, 2026-09-04, lane ROSTER). Its own comment described
// it as a "SCOPE LADDER (kept inline)" that was NOT the tenant roster — and on
// 2026-09-04 that stopped being true: the owner ruled "there is a compliance
// officer for tenant staff which was not included", and with
// `compliance_officer` added, this list is BYTE-FOR-BYTE the tenant roster. It
// had become a second spelling of one idea while nobody was looking, which is
// precisely the drift the ruling was about.
//
// ── THE SURVIVOR, AT file:line ─────────────────────────────────────────────
//     lib/auth/resolve-user-role.ts  TENANT_ADMIN_USER_TYPES / isAdminOrBroker
// Membership is IDENTICAL — six roles, same six — so this is a deletion, not a
// behaviour change. (test:admin-vocabulary's shape scan reported this file the
// moment the roster gained its sixth member; it had reported zero the day
// before, which is what a working absence check looks like.)
const COMPLIANCE_ROLES = TENANT_ADMIN_USER_TYPES

async function requireComplianceActor(): Promise<
  { userId: string; brokerageId: string; brokerageName: string; userType: string } | { error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: "Not authenticated" }
  const { data: profile, error: profileError } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (profileError) return { error: "Your account could not be verified — nothing was recorded. Try again in a moment." }
  if (!profile?.brokerage_id) return { error: "No brokerage in scope" }
  if (!COMPLIANCE_ROLES.has(String(profile.user_type ?? "").toLowerCase())) return { error: "Forbidden" }
  const { data: brk } = await supabase
    .from("brokerages")
    .select("name")
    .eq("id", profile.brokerage_id)
    .maybeSingle()
  return { userId: user.id, brokerageId: profile.brokerage_id, brokerageName: brk?.name ?? "our brokerage", userType: String(profile.user_type ?? "").toLowerCase() }
}

/** PURE — a calendar day the person agreed: YYYY-MM-DD, a real date, not after today (UTC). */
function validObtainedOn(day: string | undefined, today: string): string | null {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null
  const t = Date.parse(`${day}T00:00:00Z`)
  if (!Number.isFinite(t) || new Date(t).toISOString().slice(0, 10) !== day) return null
  return day <= today ? day : null
}

/**
 * Record a staff ATTESTATION that the person agreed to be contacted (`consented=true`), or a staff-recorded OPT-OUT
 * (`consented=false`). Every call writes the audit event. An attestation must say HOW and WHEN the person agreed; it is never the
 * person's own consent and unlocks nothing that needs it (STAFF_ATTESTATION_LIMIT — the words the panel shows).
 */
export async function recordContactConsentAction(input: {
  contactId: string
  consented: boolean
  /** Free text the staff member adds (where, who else was present). Never a substitute for how / when. */
  note?: string
  /** How the person agreed — one of STAFF_ATTESTATION_METHODS. Required when `consented` is true. */
  obtainedHow?: string
  /** The calendar day the person agreed, YYYY-MM-DD. Required when `consented` is true. */
  obtainedOn?: string
  /** Where the written record is kept (a file name, a document id), when there is one. */
  artifactRef?: string
}): Promise<{ success: boolean; error?: string; recorded?: "attestation" | "opt_out"; notice?: string }> {
  const actor = await requireComplianceActor()
  if ("error" in actor) return { success: false, error: actor.error }
  if (!input.contactId) return { success: false, error: "contactId required" }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 500) : ""
  let obtainedHow: StaffAttestationMethod | null = null
  let obtainedOn: string | null = null
  if (input.consented === true) {
    // HOW and WHEN are REQUIRED, not optional free text — an attestation that cannot say either is not recorded.
    if (!input.obtainedHow || !Object.prototype.hasOwnProperty.call(STAFF_ATTESTATION_METHODS, input.obtainedHow)) {
      return { success: false, error: "Say how the person agreed (signed form, in person, on a call, or in writing) — nothing was recorded." }
    }
    obtainedHow = input.obtainedHow as StaffAttestationMethod
    obtainedOn = validObtainedOn(input.obtainedOn, new Date().toISOString().slice(0, 10))
    if (!obtainedOn) return { success: false, error: "Give the date the person agreed (not a future date) — nothing was recorded." }
  }

  // Tenant boundary: the contact must belong to the caller's brokerage.
  const svc = createServiceClient()
  const { data: contact, error: contactError } = await svc
    .from("contacts")
    .select("id, brokerage_id, agent_id")
    .eq("id", input.contactId)
    .eq("brokerage_id", actor.brokerageId)
    .maybeSingle()
  if (contactError) return { success: false, error: "The contact could not be read — nothing was recorded. Try again in a moment." }
  if (!contact || contact.brokerage_id !== actor.brokerageId) {
    return { success: false, error: "Contact not found in this brokerage" }
  }
  // Wave 159 lane A2: a roster seat is not tenant-wide reach. The ONE oversight rule over the contact's agent (office-aware
  // for a broker, team-bound for a team lead; the owner and the compliance officer tenant-wide), before the consent write.
  {
    const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
    const reach = await assertOverseesAgentWork(svc, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType }, { agentId: (contact as { agent_id?: string | null }).agent_id ?? null }, "contact")
    if (!reach.ok) return { success: false, error: reach.error }
  }

  try {
    if (input.consented === true) {
      // THE ATTESTATION — through the ONE seam, weighed only by decidePromotionalContact. stampPartyColumns:false — the contact's
      // tcpa_consent is set only when the gate's own decision would accept the row, and it never accepts an attestation. The
      // row names no channel and no purpose: it grants none.
      const { claim } = staffConsentAttestation(true, {
        userId: actor.userId, door: "compliance_panel", role: actor.userType,
        obtainedHow, obtainedOn, artifactRef: typeof input.artifactRef === "string" && input.artifactRef.trim() ? input.artifactRef.trim().slice(0, 200) : null,
      })
      if (!claim) return { success: false, error: "The attestation could not be built — nothing was recorded." }
      const written = await persistContactConsent({
        brokerageId: actor.brokerageId,
        contactId: input.contactId,
        consentText: staffAttestationText(claim, actor.brokerageName, note || null),
        consentSource: claim.basis,
        consented: true,
        stampPartyColumns: false,
        scope: { channels: [], purposes: [], evidence: { attestation: claim } },
      })
      // FAIL CLOSED: no ledger row, or a row without the claim on it, is not an attestation on file.
      if (!written.ok || !written.consentEventId) return { success: false, error: written.error ?? "The attestation was not recorded — try again in a moment." }
      if (written.scopeStored === false) return { success: false, error: "The attestation was written without its details (who, how, when) — it does not count as recorded. Ask an administrator." }
      return { success: true, recorded: "attestation", notice: STAFF_ATTESTATION_LIMIT }
    }

    // THE STAFF-RECORDED OPT-OUT. FAIL CLOSED (CLAUDE.md §4): persistContactConsent used to return void, so a refused contacts
    // write landed here as success and the panel told the human the opt-out was on file when the row still said otherwise. Its
    // source stays compliance_panel:tcpa (its origin — lane 159E2's m1347 rule) and it still clears the contact's flag.
    const role = actor.userType.replace(/_/g, " ") || "staff member"
    const consentWrite = await persistContactConsent({
      brokerageId: actor.brokerageId,
      contactId: input.contactId,
      consentText: `STAFF-RECORDED OPT-OUT: a ${role} of ${actor.brokerageName} (user ${actor.userId}) recorded that the person withdrew consent to calls and texts.${note ? ` Staff note: ${note}.` : ""}`,
      consentSource: "compliance_panel:tcpa",
      consented: false,
    })
    if (!consentWrite.ok) {
      return { success: false, error: consentWrite.error ?? "Failed to record the opt-out on the contact" }
    }
    return { success: true, recorded: "opt_out" }
  } catch (e: any) {
    return { success: false, error: e?.message ?? "Failed to record consent" }
  }
}
