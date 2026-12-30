/**
 * PLATFORM SUPPRESSION LIST
 *
 * Cross-tenant DNC enforcement. Once a phone or email lands here, NO subscriber
 * may contact this person via any channel. Writes happen on:
 *  - Explicit opt-out detected by ISA ("stop", "do not contact", etc.)
 *  - TCPA violation flagged
 *  - Federal DNC import
 *  - Spam complaint received
 *  - Litigator pattern detected
 *  - Manual super-admin add
 *
 * Reads happen before:
 *  - Engine 1 distribution (won't hand out a suppressed lead)
 *  - Any outbound channel attempt (email/SMS/call/direct mail)
 */

import { createServiceClient } from "@/lib/supabase/service"

type SuppressionReason =
  | "explicit_opt_out"
  /** A STOP texted to us: binds texts and calls only (OI-W160-10). Migration m1602 adds it to the live CHECK. */
  | "sms_stop"
  | "tcpa_violation"
  | "federal_dnc"
  | "spam_complaint"
  | "litigator"
  | "manual_admin"

function normalizePhoneDigits(phone: string | null | undefined): string | null {
  if (!phone) return null
  const digits = String(phone).replace(/\D/g, "")
  if (digits.length < 10) return null
  return digits.slice(-10)
}

function normalizeEmail(email: string | null | undefined): string | null {
  if (!email) return null
  return String(email).trim().toLowerCase()
}

/** The client a read rides — the service client by default; an in-memory client in a proof (wave 150). */
type PlatformSuppressionClient = { from: (table: string) => any }

/**
 * WAVE 150 (lane 150U — FAIL CLOSED, CLAUDE.md §3/§4). Both readers below were `const { data } = await …`: a REFUSED read
 * resolved to `data: null`, which read as "not on the list", so the distribution engine handed out — and the prospect
 * follow-up and the predictive auto-send contacted — a person the platform had suppressed, on exactly the day the list
 * could not be read. "Nobody checked" must never render as "checked and fine": a refusal answers SUPPRESSED, and says so.
 * (The per-send gate every sender rides is lib/kernel/compliance/check-suppression.ts checkSuppression, which reads this
 * same table with the same normalisation; these two are the tenant-less questions asked BEFORE a tenant is chosen.)
 */
async function platformListHas(column: "phone_digits" | "email", value: string, client?: PlatformSuppressionClient): Promise<boolean> {
  const supabase = client ?? createServiceClient()
  const { data, error } = await supabase
    .from("platform_suppression_list")
    .select("id")
    .eq(column, value)
    .limit(1)
  if (error) {
    console.error(`[platform-suppression] ${column} read refused — answering SUPPRESSED (fail closed): ${error.message}`)
    return true
  }
  return Array.isArray(data) && data.length > 0
}

export async function isPhoneOnSuppressionList(phoneDigits: string, client?: PlatformSuppressionClient): Promise<boolean> {
  const normalized = normalizePhoneDigits(phoneDigits)
  if (!normalized) return false
  return platformListHas("phone_digits", normalized, client)
}

export async function isEmailOnSuppressionList(email: string, client?: PlatformSuppressionClient): Promise<boolean> {
  const normalized = normalizeEmail(email)
  if (!normalized) return false
  return platformListHas("email", normalized, client)
}

/**
 * Add a phone or email (or both) to the cross-tenant suppression list.
 * No-op if already present.
 */
export async function addToSuppressionList(params: {
  phone?: string | null
  email?: string | null
  reason: SuppressionReason
  sourceLeadId?: string | null
  sourceContactId?: string | null
  sourceBrokerageId?: string | null
  addedByUserId?: string | null
  notes?: string | null
}): Promise<{ added: boolean; reason: string }> {
  const supabase = createServiceClient()
  const phoneDigits = normalizePhoneDigits(params.phone)
  const email = normalizeEmail(params.email)

  if (!phoneDigits && !email) {
    return { added: false, reason: "no_identifier" }
  }

  // Use upsert via insert; rely on unique partial indexes to dedupe
  const inserts: Array<Record<string, unknown>> = []

  if (phoneDigits) {
    inserts.push({
      phone_digits: phoneDigits,
      reason: params.reason,
      source_lead_id: params.sourceLeadId ?? null,
      source_contact_id: params.sourceContactId ?? null,
      source_brokerage_id: params.sourceBrokerageId ?? null,
      added_by_user_id: params.addedByUserId ?? null,
      notes: params.notes ?? null,
    })
  }
  if (email) {
    inserts.push({
      email,
      reason: params.reason,
      source_lead_id: params.sourceLeadId ?? null,
      source_contact_id: params.sourceContactId ?? null,
      source_brokerage_id: params.sourceBrokerageId ?? null,
      added_by_user_id: params.addedByUserId ?? null,
      notes: params.notes ?? null,
    })
  }

  for (const row of inserts) {
    let { error: suppressErr } = await supabase.from("platform_suppression_list").insert(row).select().single()
    // A DO-NOT-CONTACT IS NEVER LOST TO ITS PROVENANCE (wave 158, m1292). source_brokerage_id is a foreign key to brokerages
    // once m1292 is applied, so the database refuses a pointer to a brokerage that is not on file (23503). The person's opt-out
    // is the fact that matters: it is recorded again WITHOUT the pointer, and the id that could not be verified is kept in
    // the note — said, never silently dropped.
    if (suppressErr && (suppressErr as { code?: string }).code === "23503" && row.source_brokerage_id) {
      const unverified = String(row.source_brokerage_id)
      const note = [row.notes, `source brokerage ${unverified} was not on file when this was recorded`].filter(Boolean).join(" · ")
      console.error(`[suppression-list] source brokerage ${unverified} is not on file — the suppression is recorded without it`)
      row.source_brokerage_id = null
      row.notes = note
      ;({ error: suppressErr } = await supabase.from("platform_suppression_list").insert(row).select().single())
    }
    // Until m1602 is applied the CHECK refuses "sms_stop" (23514): the stop is recorded under the BROADER reason, never lost.
    if ((suppressErr as { code?: string } | null)?.code === "23514" && row.reason === "sms_stop") {
      console.error("[suppression-list] 'sms_stop' is not yet a stored reason (m1602 unapplied) — recorded as explicit_opt_out")
      row.reason = "explicit_opt_out"
      ;({ error: suppressErr } = await supabase.from("platform_suppression_list").insert(row).select().single())
    }
    // A later, broader request is never held to the narrower texting stop already on file.
    if ((suppressErr as { code?: string } | null)?.code === "23505" && params.reason !== "sms_stop") {
      const column = row.phone_digits ? "phone_digits" : "email"
      const { data: had, error: hadErr } = await supabase.from("platform_suppression_list").select("id, reason").eq(column, row[column] as string).limit(1).maybeSingle()
      const narrow = (had as { id: string; reason: string } | null)?.reason === "sms_stop"
      const { error: widenErr } = narrow ? await supabase.from("platform_suppression_list").update({ reason: params.reason }).eq("id", (had as { id: string }).id) : { error: hadErr }
      if (widenErr) return { added: false, reason: widenErr.message }
    }
    // A unique violation means already on the list = success. Anything else is a
    // DNC that did NOT take — never report it as suppressed.
    if (suppressErr && (suppressErr as { code?: string }).code !== "23505") {
      return { added: false, reason: `suppression_refused: ${suppressErr.message}` }
    }
  }

  return { added: true, reason: `suppressed_${params.reason}` }
}

/**
 * Has this address opted out of the PLATFORM's own marketing email (platform_prospects.details.email_opt_out — written only by
 * lib/platform/prospect-capture.ts markProspectEmailOptOut)? true / false, or null when the record could not be read (callers
 * fail closed). MOVED HERE from lib/platform/prospect-capture.ts (wave 159, integrator): its one reader is THE dispatcher
 * (lib/providers/dispatch.ts emailPublisherRefusal), which every tenant page reaches, and prospect-capture reaches the platform
 * staff evidence door — reading an opt-out must not put that door on the tenant half of the graph (test:wave156-l).
 * The address is normalized as the capture door stores it (trimmed, lower-cased, at most 200 characters).
 */
export async function readProspectEmailOptOut(svc: { from: (table: string) => any }, emailRaw: string | null | undefined): Promise<boolean | null> {
  const whole = normalizeEmail(emailRaw) ?? ""
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(whole)) return false
  const email = whole.slice(0, 200)
  const { data, error } = await svc.from("platform_prospects").select("id, details").eq("email", email).maybeSingle()
  if (error) { console.error("[platform suppression] prospect opt-out read refused:", error.message); return null }
  return !!(data as { details?: Record<string, unknown> | null } | null)?.details?.email_opt_out
}

/**
 * Convenience guard: should this lead/contact be touched at all?
 * Returns true if EITHER phone or email is suppressed.
 */
export async function isSuppressedAny(params: {
  phone?: string | null
  email?: string | null
}, client?: PlatformSuppressionClient): Promise<boolean> {
  const phoneDigits = normalizePhoneDigits(params.phone)
  const email = normalizeEmail(params.email)
  if (phoneDigits && (await isPhoneOnSuppressionList(phoneDigits, client))) return true
  if (email && (await isEmailOnSuppressionList(email, client))) return true
  return false
}
