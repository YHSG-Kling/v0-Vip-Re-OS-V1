// lib/contact-pipeline/staff-consent-attestation.ts
// ─────────────────────────────────────────────────────────────────────────────
// WAVE 159 (lane 159T, R2B-06 / R2B-07) — THE ONE SEAM FOR A STAFF CONSENT ATTESTATION. PURE (no server-only) so guards import it.
//
// A seat saying "this person consented" — a staff create's ticked box, an import file's consent column, an uploaded lead row's
// `tcpa_consent: true`, an agent-initiated conversion — is NOT the person's consent. captureContact (the one contact writer) records
// consent only from the person's own evidence (a consent source AND the wording they saw, from a person-facing door); everything else
// is turned into a note here and never sets tcpa_consent, its date, or a phone/SMS preferred channel.
//
// SEAM FOR LANE 159E1 (R2D-01): decidePromotionalContact is the ONLY place a staff attestation is weighed ("a staff attestation never
// unlocks AI-voice / autodialed / promotional contact"). When it merges, the integrator wires `claim` (returned below, and carried on
// the captured contact's note) into it — one basis (`staff_attestation`), one place. This module records the claim and decides nothing.
// TOMBSTONE: app/actions/lead-import/import-actions.ts importedConsentClaim (R2B-06) was the first copy of this seam; merged here.

export interface StaffConsentAttestation {
  basis: "staff_attestation"
  /** The value the seat supplied, as text (a CSV cell, `true` from a form checkbox). */
  claimedValue: string
  /** users.id of the seat that made the claim, when known. */
  attestedByUserId: string | null
  /** The door that carried it (`import`, `manual`, `admin_import`, a lead source …). */
  door: string
  fileName: string | null
  /** A purchased list is never consent under any reading. */
  purchasedList: boolean
}

/**
 * PURE. Turns a seat-supplied consent value into the attestation note and claim. `claimed` is true only for an explicit affirmative
 * (CSV values are strings — `!!"false"` is true); an empty value is no claim at all.
 */
export function staffConsentAttestation(
  raw: unknown,
  who: { userId: string | null; door: string; fileName?: string | null; purchasedList?: boolean; now?: Date },
): { claimed: boolean; note: string | null; claim: StaffConsentAttestation | null } {
  const value = typeof raw === "boolean" ? String(raw) : `${raw ?? ""}`.trim()
  if (!value) return { claimed: false, note: null, claim: null }
  const claimed = typeof raw === "boolean" ? raw : ["true", "yes", "y", "1"].includes(value.toLowerCase())
  const day = (who.now ?? new Date()).toISOString().slice(0, 10)
  const file = who.fileName ? ` file "${who.fileName}"` : ""
  const by = who.userId ? `user ${who.userId}` : "a staff seat"
  const note = `[staff attestation ${day} via ${who.door}]${file} ${by} claimed tcpa_consent="${value.slice(0, 40)}" — recorded as a staff attestation, NOT the person's consent${who.purchasedList ? " (a purchased list is never consent)" : ""}.`
  return { claimed, note, claim: { basis: "staff_attestation", claimedValue: value.slice(0, 40), attestedByUserId: who.userId, door: who.door, fileName: who.fileName ?? null, purchasedList: who.purchasedList === true } }
}
