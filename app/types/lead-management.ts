/**
 * Lead Management Types
 * Exported separately from server actions to comply with "use server" restrictions
 */

import type { ContactIntent } from "@/lib/contact-types"

export type LeadScore = 1 | 2 | 3 | 4 | 5
// WAVE 149 (lane 149A — owner ruling 3): intent is buyer | seller | both. TOMBSTONE: "buying" | "selling" | "distress" |
// "investor" stood here — a second intent spelling (the stored leads.lead_type is 'buyer' / 'seller', so the filter matched
// nothing) plus two situations: distress is the foreclosure PERSONA, investor the investor PERSONA (contacts.contact_persona).
export type LeadIntent = ContactIntent
export type LeadStatus = "new" | "enriched" | "qualified" | "converted" | "rejected"
export type LeadSource = "scraped" | "website_form" | "ghl" | "manual"

// ── REJECTING A LEAD: THE ONE REASON LIST ───────────────────────────────────────────────────────────────────────────
// OWNER RULING 2026-12-26 (OI-P10-4), verbatim: "Rejecting a lead should prompt a reason". The list is the integrator's, from
// normal lead-routing practice (wave 159 round QZ pass 11, lane YC). The CODE is what is stored and ledgered and never changes;
// the LABEL is what a person reads. Every reader decides through decideLeadRejectionReason below: the Lead Desk's dialog
// (app/leads/page.tsx), the server action (app/actions/lead-management.ts rejectLead) and the service
// (lib/application/lead-application-service.ts serviceRejectLead) — so the dialog is never the only check.
export const LEAD_REJECTION_REASONS = [
  { code: "duplicate", label: "Duplicate of another lead", noteRequired: false },
  { code: "bad_contact_details", label: "Wrong or unreachable contact details", noteRequired: false },
  { code: "not_a_real_inquiry", label: "Not a real inquiry (spam or test)", noteRequired: false },
  { code: "has_another_agent", label: "Already working with another agent", noteRequired: false },
  { code: "outside_service_area", label: "Outside our service area", noteRequired: false },
  { code: "not_buying_or_selling", label: "Not looking to buy or sell", noteRequired: false },
  { code: "other", label: "Other", noteRequired: true },
] as const

export type LeadRejectionReasonCode = (typeof LEAD_REJECTION_REASONS)[number]["code"]

/** What a caller passes: a reason code alone, or a code with an optional note (required for "other"). */
export type LeadRejectionInput = LeadRejectionReasonCode | { code: string; note?: string | null }

/** The longest note kept with a rejection. */
export const LEAD_REJECTION_NOTE_MAX = 500

export type LeadRejectionDecision =
  | { ok: true; code: LeadRejectionReasonCode; label: string; note: string | null }
  | { ok: false; error: string }

/**
 * PURE — is this a reason a lead may be rejected for? A code from the list is required; "other" also needs a note. Anything
 * else (nothing, an empty string, a code not on the list, "other" with a blank note, an over-long note) is refused in words a
 * person can read, and the caller writes nothing.
 */
export function decideLeadRejectionReason(input: unknown): LeadRejectionDecision {
  const raw: { code?: unknown; note?: unknown } | null =
    typeof input === "string" ? { code: input } : input && typeof input === "object" ? (input as { code?: unknown; note?: unknown }) : null
  const code = typeof raw?.code === "string" ? raw.code.trim() : ""
  const reason = LEAD_REJECTION_REASONS.find((r) => r.code === code)
  if (!reason) return { ok: false, error: "Choose a reason for rejecting this lead. Nothing was changed." }
  const note = typeof raw?.note === "string" ? raw.note.trim() : ""
  if (reason.noteRequired && !note) return { ok: false, error: "Add a short note when the reason is Other. Nothing was changed." }
  if (note.length > LEAD_REJECTION_NOTE_MAX) {
    return { ok: false, error: `Keep the note to ${LEAD_REJECTION_NOTE_MAX} characters or fewer. Nothing was changed.` }
  }
  return { ok: true, code: reason.code, label: reason.label, note: note || null }
}

/**
 * PURE — a lead's notes after it is rejected: every note already there, kept byte for byte, then one dated line saying why.
 * A rejection never replaces what a person wrote (the service used to overwrite `notes` with "Rejected: …").
 */
export function leadNotesAfterRejection(
  existing: string | null | undefined,
  reason: { label: string; note: string | null },
  now: Date,
): string {
  const line = `Rejected ${now.toISOString().slice(0, 10)}: ${reason.label}${reason.note ? ` (${reason.note})` : ""}`
  return typeof existing === "string" && existing.trim() ? `${existing}\n\n${line}` : line
}

// ── A REJECTED LEAD IS CLOSED: THE ONE PREDICATE ────────────────────────────────────────────────────────────────────
// INTEGRATOR RULING under the owner's 2026-12-26 delegation (wave 159 round QZ pass 11, lane YK): a rejection is the desk
// saying "not ours to work" (a duplicate, spam, someone another agent already represents, outside the area, not moving). So a
// rejected lead leaves every active count, queue, readiness label and assignment door until a desk seat REOPENS it. A
// rejection is NOT an opt-out: no consent record is changed by rejecting or reopening. Every reader decides "closed by
// rejection" here — never a second spelling of the status.
export const LEAD_REJECTED_STATUS = "rejected" satisfies LeadStatus

/** PURE — was this lead rejected (leads.status)? */
export function isLeadRejected(status: string | null | undefined): boolean {
  return status === LEAD_REJECTED_STATUS
}

/** PostgREST `.or()` argument for "not rejected", NULL statuses included (`NULL <> 'x'` is not true in SQL). */
export const LEAD_NOT_REJECTED_FILTER = `status.is.null,status.neq.${LEAD_REJECTED_STATUS}`

/** The plain words every door refuses a rejected lead with. */
export const LEAD_REJECTED_REFUSAL = "This lead was rejected, so it is closed. Reopen it on the Lead Desk first."

/** PURE — the newest "Rejected <date>: <reason>" line in a lead's notes (leadNotesAfterRejection writes it), or null. */
export function leadRejectionLine(notes: string | null | undefined): string | null {
  const lines = typeof notes === "string" ? notes.split("\n").filter((l) => /^Rejected \d{4}-\d{2}-\d{2}: /.test(l)) : []
  return lines.length ? lines[lines.length - 1] : null
}

/** PURE — reopening a rejected lead needs a reason in words; an empty or over-long one is refused and nothing is written. */
export function decideLeadReopenReason(input: unknown): { ok: true; reason: string } | { ok: false; error: string } {
  const reason = typeof input === "string" ? input.trim() : ""
  if (!reason) return { ok: false, error: "Say why you are reopening this lead. Nothing was changed." }
  if (reason.length > LEAD_REJECTION_NOTE_MAX) {
    return { ok: false, error: `Keep the reason to ${LEAD_REJECTION_NOTE_MAX} characters or fewer. Nothing was changed.` }
  }
  return { ok: true, reason }
}

/** PURE — the notes after a reopen: everything already there (the rejection line included), then one dated line. */
export function leadNotesAfterReopen(existing: string | null | undefined, reason: string, now: Date): string {
  const line = `Reopened ${now.toISOString().slice(0, 10)}: ${reason}`
  return typeof existing === "string" && existing.trim() ? `${existing}\n\n${line}` : line
}

export interface Lead {
  id: string
  source: LeadSource
  first_name: string | null
  last_name: string | null
  email: string | null
  phone: string | null
  ai_score: LeadScore
  intent: LeadIntent | null
  status: LeadStatus
  created_at: string
  enriched_data?: any
  agent_id: string
  lead_stage?: string | null
  is_active?: boolean
  reengagement_status?: string | null
  lifecycle_state?: string | null
  assigned_agent_id?: string | null
  // Merged 2026-09-01 from the deleted lib/domain/types.ts Lead (§1.1): the
  // enrichment/conversion fields it documented that are REAL leads columns
  // (verified against scripts/schema-snapshot.ts). Its urgency_score, location,
  // external_id, assigned_to_agent_id, assigned_at and converted_to_contact_id
  // were NOT merged — no such columns exist (the live spellings are
  // urgency_level, city/state/zip_code, raw_record_id, agent_id,
  // handed_to_agent_at and contact_id).
  lead_score?: number | null
  budget_min?: number | null
  budget_max?: number | null
  timeline?: string | null
  property_type?: string | null
  updated_at?: string
  last_activity_at?: string | null
  converted_at?: string | null
  contact_id?: string | null
  [key: string]: any
}
