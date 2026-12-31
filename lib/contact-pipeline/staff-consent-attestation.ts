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
//
// WIRED (wave 159, lane 159E1, review R2D-01). The compliance panel (app/actions/tcpa-compliance.ts recordContactConsentAction) — the
// third door that let a staff click stand in for the person's consent — now records through this function too, and stores the
// `claim` on its consent-ledger row (evidence.attestation; consent_source = claim.basis). lib/kernel/compliance/require-contact-consent.ts
// decidePromotionalContact reads that claim — typed by StaffConsentAttestation['basis'] — and is the one place it is weighed: it
// unlocks NOTHING that needs the person's own consent. The panel adds what an attestation must say there (who, their role, how and
// when the person agreed, the written record); the import and the staff create keep their note and write no consent row. The words
// staff are shown are STAFF_ATTESTATION_LIMIT, below — one sentence for every door that records an attestation.

/** How the person agreed, as the attesting staff member states it. The panel requires one; the import and staff create pass none. */
export const STAFF_ATTESTATION_METHODS = Object.freeze({
  signed_paper_form: "They signed a paper form",
  signed_electronic_form: "They signed an electronic form",
  verbal_in_person: "They said so in person",
  verbal_on_phone: "They said so on a phone call",
  written_email_or_text: "They wrote it in an e-mail or a text",
} as const)
export type StaffAttestationMethod = keyof typeof STAFF_ATTESTATION_METHODS

/**
 * What recording an attestation does and does not do — shown to staff wherever one is recorded. The rule (owner ruling 2026-12-30,
 * "clear the counsel wording"): the consent the law asks for is the person's own — for marketing, a written agreement bearing THEIR
 * signature (47 CFR 64.1200(f)(9)) — so a seat's statement that they agreed is never counted as it, whatever form it names.
 */
export const STAFF_ATTESTATION_LIMIT =
  "This records YOUR statement that the person agreed — it is not the person's own consent. The consent the law asks for is the person's own (for marketing, a written agreement bearing their signature, 47 CFR 64.1200(f)(9)), so it unlocks nothing that needs the person's own consent: no AI or prerecorded-voice calls, no auto-dialed calls or texts, and no marketing texts or calls. You or a colleague may still call them yourselves, by hand. The person's own consent comes only from a consent form they fill in."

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
  /** Wave 159 (159E1): the attesting seat's role, how and when the person agreed, and where the written record is — null when the
   *  door did not ask (the import, the staff create); the compliance panel requires the first three. */
  attestedByRole?: string | null
  obtainedHow?: StaffAttestationMethod | null
  /** The calendar day the person agreed, YYYY-MM-DD. */
  obtainedOn?: string | null
  artifactRef?: string | null
  /** The calendar day the attestation was recorded, YYYY-MM-DD. */
  recordedOn?: string
}

/**
 * PURE. Turns a seat-supplied consent value into the attestation note and claim. `claimed` is true only for an explicit affirmative
 * (CSV values are strings — `!!"false"` is true); an empty value is no claim at all.
 */
export function staffConsentAttestation(
  raw: unknown,
  who: {
    userId: string | null; door: string; fileName?: string | null; purchasedList?: boolean; now?: Date
    /** Wave 159 (159E1): what the compliance panel asks. */
    role?: string | null; obtainedHow?: StaffAttestationMethod | null; obtainedOn?: string | null; artifactRef?: string | null
  },
): { claimed: boolean; note: string | null; claim: StaffConsentAttestation | null } {
  const value = typeof raw === "boolean" ? String(raw) : `${raw ?? ""}`.trim()
  if (!value) return { claimed: false, note: null, claim: null }
  const claimed = typeof raw === "boolean" ? raw : ["true", "yes", "y", "1"].includes(value.toLowerCase())
  const day = (who.now ?? new Date()).toISOString().slice(0, 10)
  const file = who.fileName ? ` file "${who.fileName}"` : ""
  const by = who.userId ? `user ${who.userId}` : "a staff seat"
  const note = `[staff attestation ${day} via ${who.door}]${file} ${by} claimed tcpa_consent="${value.slice(0, 40)}" — recorded as a staff attestation, NOT the person's consent${who.purchasedList ? " (a purchased list is never consent)" : ""}.`
  return {
    claimed, note,
    claim: {
      basis: "staff_attestation", claimedValue: value.slice(0, 40), attestedByUserId: who.userId, door: who.door, fileName: who.fileName ?? null, purchasedList: who.purchasedList === true,
      attestedByRole: who.role ?? null, obtainedHow: who.obtainedHow ?? null, obtainedOn: who.obtainedOn ?? null, artifactRef: who.artifactRef ?? null, recordedOn: day,
    },
  }
}

/** The claim's basis, read through its own type so a recogniser can never spell it differently (CLAUDE.md §6). */
const STAFF_ATTESTATION_BASIS: StaffConsentAttestation["basis"] = "staff_attestation"

/**
 * PURE — is this consent-ledger row a staff attestation (a grant that is not the person's own)? Recognised by the claim on the row's
 * evidence (`evidence.attestation`), by the claim's basis as its consent_source, or by `compliance_panel:` — the source the panel wrote
 * on a staff "consent" before wave 159 (0 consent rows of any kind live, 2026-12-07) and still writes on a staff-recorded OPT-OUT (its
 * origin, kept). Only a CONSENTED row is an attestation; a withdrawal under any source still withdraws. Recognising decides nothing —
 * decidePromotionalContact weighs it; the identity-inferred send rule refuses to read it as the person identifying themselves.
 */
export function isStaffAttestationRow(r: { consented?: boolean | null; consent_source?: string | null; evidence?: Record<string, unknown> | null }): boolean {
  if (r.consented === false) return false
  const src = String(r.consent_source ?? "")
  const claim = r.evidence && typeof r.evidence === "object" ? (r.evidence as Record<string, unknown>).attestation : undefined
  return src === STAFF_ATTESTATION_BASIS || src.startsWith("compliance_panel:")
    || (!!claim && typeof claim === "object" && (claim as { basis?: unknown }).basis === STAFF_ATTESTATION_BASIS)
}

/** PURE — the wording a consent-ledger row records for an attestation: what the staff member stated, in their name. Never the public
 *  check-box wording, which the person did not see and did not tick. */
export function staffAttestationText(claim: StaffConsentAttestation, brokerageName: string, note?: string | null): string {
  const how = claim.obtainedHow ? STAFF_ATTESTATION_METHODS[claim.obtainedHow] : null
  const role = (claim.attestedByRole ?? "staff member").replace(/_/g, " ")
  return [
    `STAFF ATTESTATION, not the person's own consent record: a ${role} of ${brokerageName} (${claim.attestedByUserId ? `user ${claim.attestedByUserId}` : "a staff seat"}) stated on ${claim.recordedOn ?? "an unrecorded day"} that the person agreed to be contacted${how ? ` (${how.charAt(0).toLowerCase()}${how.slice(1)})` : ""}${claim.obtainedOn ? `, on ${claim.obtainedOn}` : ""}.`,
    claim.artifactRef ? `Written record: ${claim.artifactRef}.` : "No written record was named.",
    note ? `Staff note: ${note}.` : "",
    "It unlocks no AI or prerecorded-voice call, no auto-dialed call or text, and no marketing text or call.",
  ].filter(Boolean).join(" ")
}
