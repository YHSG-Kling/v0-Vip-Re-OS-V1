"use server"

/**
 * CCPA / CPRA / GDPR — Data Subject Access Request lifecycle.
 *
 * PUBLIC SUBMISSION:
 *   submitDataSubjectRequestAction — no auth required. Anyone can submit a
 *   request for export, deletion, opt-out-of-sale, etc. CCPA §1798.130 requires
 *   that we accept requests via multiple methods (web form + toll-free or email).
 *
 * ADMIN FULFILLMENT (compliance_officer / admin):
 *   listDSARQueueAction       — sorted by due_at (45-day CCPA clock)
 *   verifyIdentityAction      — mark identity verified before fulfilling
 *   fulfillExportRequestAction — generates JSON bundle of all subject data
 *   anonymizeContactAction    — right-to-be-forgotten: hash PII, preserve
 *                               transaction records for NAR/state retention
 *   denyRequestAction         — record denial reason (must be lawful basis)
 *
 * The 45-day clock starts at received_at and is enforced by due_at.
 * Overdue requests are surfaced in the admin dashboard with red badges.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { createHash } from "node:crypto"
import { contactRedactionPatch, redactedContactFields } from "@/lib/privacy/contact-pii-redaction"

const ALLOWED_FULFILLMENT_ROLES = new Set([
  "broker","broker_admin","admin","superadmin","compliance_officer",
])

/**
 * Column names that carry AUTHENTICATION material rather than personal data, and
 * so must never ride out in an export bundle. Owner ruling (finding #294): "no
 * credentials should be listed in csv" — ruled on the expense CSV, applied here
 * because this bundle is an export too and leaves the building the same way.
 *
 * A DENYLIST on the way out, not an allowlist on the way in: a data-subject
 * export is a legal completeness obligation, so a new column must reach the
 * subject by default. See fulfillExportRequestAction for the measurement that
 * made this live rather than theoretical.
 *
 * Deliberately NOT matched: `*_url` columns (personal_website_url, the social
 * handles, avatar_url) — those are the subject's own published links and ARE
 * their personal data. If a storage signed URL is ever added to a table read
 * here, add it by NAME; a blanket url match would gut the bundle.
 */
const EXPORT_SECRET_COLUMN =
  /(password|secret|api[_-]?key|access[_-]?token|refresh[_-]?token|private[_-]?key|credential|_hash$|^hash$|otp|mfa|totp)/i

// ── PUBLIC: SUBMIT ───────────────────────────────────────────────────────────

export type DSARType = "export" | "delete" | "access" | "portability" | "correction" | "opt_out_sale" | "opt_out_sharing"

export interface SubmitDSARInput {
  requestType:    DSARType
  subjectEmail:   string
  subjectName?:   string
  subjectPhone?:  string
  /** @deprecated IGNORED (wave 155, lane 155R21 — CLAUDE.md §4): the tenant is the matched user's / contact's brokerage. */
  brokerageId?:   string
  notes?:         string
}

export interface SubmitDSARResult {
  ok:           boolean
  error?:       string
  requestId?:   string
  dueDate?:     string
}

function isValidEmail(e: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)
}

export async function submitDataSubjectRequestAction(
  input: SubmitDSARInput,
): Promise<SubmitDSARResult> {
  if (!isValidEmail(input.subjectEmail)) {
    return { ok: false, error: "Valid email required" }
  }
  if (!input.requestType) return { ok: false, error: "Request type required" }

  // WAVE 155 (lane 155R21) — THE DECISION, before any read or write: the per-connection cap of the platform's OWN statutory intake
  // (decidePublicDoor, lib/security/public-rate-limit.ts). No tenant opt-in can close a privacy-request door, so the opt-in is the
  // platform's (no login wall: CCPA §1798.130 requires the web form to be reachable). A refusal answers the person honestly — a
  // legal request is never dropped silently.
  const { decidePublicDoor, publicCallerIp } = await import("@/lib/security/public-rate-limit")
  const door = await decidePublicDoor({
    surface: "privacy-dsar-submit", callerKey: await publicCallerIp(), cap: { limit: 5, windowMs: 10 * 60_000 },
    optIn: async () => ({ brokerageId: null, platform: true, basis: "the platform's statutory privacy-request intake (no tenant)" }),
  })
  if (!door.allowed) return { ok: false, error: "Too many requests from this connection — your request was NOT submitted. Please try again in a few minutes." }

  const svc = createServiceClient()
  const hdrs = await headers()

  // Try to auto-resolve subject_user_id / subject_contact_id by email match
  const [{ data: matchUser }, { data: matchContact }] = await Promise.all([
    svc.from("users").select("id, brokerage_id").eq("email", input.subjectEmail.toLowerCase()).maybeSingle(),
    svc.from("contacts").select("id, brokerage_id").eq("email", input.subjectEmail.toLowerCase()).maybeSingle(),
  ])

  // Resolve brokerage_id: matched user > matched contact > null. WAVE 155 (lane 155R21, CLAUDE.md §4): the body's `brokerageId`
  // used to win, so an anonymous caller could file a request into ANY tenant's queue under that tenant's 45-day clock. The tenant
  // is now only the brokerage of the row the email matched; the field is ignored (no caller sends it — app/privacy/request/dsar-form.tsx).
  const brokerageId: string | null = (matchUser?.brokerage_id as string | null | undefined)
    ?? (matchContact?.brokerage_id as string | null | undefined)
    ?? null

  // ONE receipt per submitted request (LAW 5) when a tenant is known — agent_action_ledger.brokerage_id is NOT NULL, so a request
  // that matches no tenant has no valid ledger row and the data_subject_requests row (received_at, IP, UA) stays its legal record.
  // The actor is not a user (anonymous intake). No key: every submission is its own act. A refusing ledger changes nothing.
  type Submitted = { ok: true; requestId: string; dueDate: string } | { ok: false; error: string }
  const submit = async (): Promise<Submitted> => {
  const { data: inserted, error } = await svc
    .from("data_subject_requests")
    .insert({
      request_type:        input.requestType,
      subject_email:       input.subjectEmail.toLowerCase(),
      subject_name:        input.subjectName ?? null,
      subject_phone:       input.subjectPhone ?? null,
      subject_user_id:     matchUser?.id ?? null,
      subject_contact_id:  matchContact?.id ?? null,
      brokerage_id:        brokerageId,
      status:              "received",
      source:              "web_form",
      ip_address:          hdrs.get("x-forwarded-for") ?? hdrs.get("x-real-ip"),
      user_agent:          hdrs.get("user-agent"),
      notes:               input.notes ?? null,
    })
    .select("id, due_at")
    .single()

  if (error || !inserted) return { ok: false, error: error?.message ?? "Submit failed" }

  return {
    ok:        true,
    requestId: inserted.id as string,
    dueDate:   inserted.due_at as string,
  }
  }
  if (!brokerageId) return submit()
  const { withActionLedger, doorTrust } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<Submitted>({
    brokerageId, action: "privacy.data_subject_request.submit", actor: { type: "system", userId: null }, ...doorTrust("anonymous_public_request"),
    subject: { type: "data_subject_request", ref: input.requestType }, riskClass: "LEGAL", reasonCode: "HUMAN_REQUESTED",
    channel: "web_form", systemSource: "privacy_request_form",
    detail: { request_type: input.requestType, matched_user: !!matchUser?.id, matched_contact: !!matchContact?.id, door: door.basis },
  }, submit, {
    settle: (r) => r.ok ? { status: "executed", outcome: "received", providerRef: r.requestId } : { status: "failed", outcome: "insert_refused", error: r.error },
    // Claim-aware: only a REFUSED claim means nothing was recorded. An already-recorded or in-flight claim must not tell the
    // person to submit a legal request a second time.
    replay: (claim) => claim.kind === "refused"
      ? { ok: false, error: "Your request could not be recorded — please try again." }
      : { ok: false, error: "This request is already being recorded — you do not need to submit it again." },
  })
}

// ── ADMIN: LIST QUEUE ────────────────────────────────────────────────────────

async function requireFulfillmentRole(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const { data } = await supabase
    .from("users")
    .select("user_type, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (!data?.brokerage_id) return { ok: false, error: "Brokerage not configured" }
  if (!ALLOWED_FULFILLMENT_ROLES.has(data.user_type ?? "")) return { ok: false, error: "Forbidden" }
  return { ok: true, userId: user.id, brokerageId: data.brokerage_id, userType: data.user_type ?? "" }
}

export interface DSARQueueRow {
  id:                  string
  request_type:        string
  subject_email:       string
  subject_name:        string | null
  status:              string
  received_at:         string
  due_at:              string
  days_until_due:      number
  is_overdue:          boolean
  identity_verified:   boolean
  fulfilled_at:        string | null

  // ── THE AUDIT RECORD (built 2026-08-26, orphan doctrine §1.2) ─────────────
  //
  // Eleven columns on data_subject_requests were WRITTEN and read by NOBODY:
  // identity_method, identity_verified_at, identity_verified_by, fulfilled_by,
  // response_summary, denied_reason, source, ip_address, user_agent,
  // subject_phone and notes. The queue reader below selected nine summary
  // fields and stopped, so the record of HOW a statutory request was handled —
  // who checked identity and by what method, what was actually delivered, who
  // signed it off, why it was refused — could be written and never read back.
  //
  // That is not a tidiness problem. The comment at DSAR_IDENTITY_METHODS below
  // already says the vocabulary is enforced in code because otherwise a typo
  // becomes "a permanent, unreviewable audit record of how a legal identity
  // check was performed" — and unreviewable is exactly what it was, because
  // nothing reviewed it. A brokerage answering a regulator about a CCPA/GDPR
  // response had the facts in the table and no way to show them.
  //
  // No duplicate reader exists anywhere in the tree, so §1.2 applies: BUILD the
  // missing half. It is added to the EXISTING queue reader rather than a new
  // detail action — one query, one round trip, no new module in the compile
  // graph (§8), and the audit line renders under the row it belongs to.
  //
  // ip_address / user_agent are the requester's own intake provenance and are
  // shown only to the fulfilment roles that already see their email and phone
  // on this same row, inside the same tenant predicate. They are the evidence
  // that the request came from where it claims to have come from.

  /** How identity was proved: magic_link | matching_user | manual_review | driver_license. */
  identity_method:      string | null
  identity_verified_at: string | null
  /** users.id of the staff member who accepted the identity proof. */
  identity_verified_by: string | null
  identity_verified_by_name: string | null
  /** users.id of whoever fulfilled it. */
  fulfilled_by:         string | null
  fulfilled_by_name:    string | null
  /** What was actually delivered to the subject. */
  response_summary:     string | null
  /** Why it was refused — the half a denial is meaningless without. */
  denied_reason:        string | null
  /** Intake channel: web_form | email | phone | postal | api (live CHECK). */
  source:               string | null
  subject_phone:        string | null
  ip_address:           string | null
  user_agent:           string | null
  notes:                string | null
}

export async function listDSARQueueAction(): Promise<
  | { ok: true; rows: DSARQueueRow[]; overdue: number; due_soon: number }
  | { ok: false; error: string }
> {
  const auth = await requireFulfillmentRole()
  if (!auth.ok) return auth

  const svc = createServiceClient()
  const { data, error } = await svc
    .from("data_subject_requests")
    .select(
      "id, request_type, subject_email, subject_name, status, received_at, due_at, identity_verified, fulfilled_at, " +
      // The audit half — see the note on DSARQueueRow above.
      "identity_method, identity_verified_at, identity_verified_by, fulfilled_by, response_summary, denied_reason, " +
      "source, subject_phone, ip_address, user_agent, notes",
    )
    .eq("brokerage_id", auth.brokerageId)
    .order("due_at", { ascending: true })
    .limit(200)
  if (error) return { ok: false, error: error.message }

  // Resolve the two staff ids to names in ONE bounded lookup. A failure here
  // leaves the NAME null and keeps the ID — the audit record must still show
  // who acted even when we cannot pretty-print them, so a refused name lookup
  // degrades the display and never the evidence.
  const staffIds = [...new Set(
    (data ?? []).flatMap((r: any) => [r.identity_verified_by, r.fulfilled_by]).filter(Boolean) as string[],
  )]
  const staffName = new Map<string, string>()
  if (staffIds.length > 0) {
    const { data: staff, error: staffError } = await svc
      .from("users")
      .select("id, first_name, last_name, email")
      .in("id", staffIds)
    if (staffError) {
      console.error("[dsar-queue] staff name lookup refused:", staffError.message)
    } else {
      for (const u of staff ?? []) {
        const name = [u.first_name, u.last_name].filter(Boolean).join(" ").trim()
        staffName.set(u.id as string, name || (u.email as string | null) || (u.id as string))
      }
    }
  }

  const now = Date.now()
  const rows: DSARQueueRow[] = (data ?? []).map((r: any) => {
    const due = new Date(r.due_at).getTime()
    const days = Math.round((due - now) / (1000 * 60 * 60 * 24))
    return {
      id:                r.id,
      request_type:      r.request_type,
      subject_email:     r.subject_email,
      subject_name:      r.subject_name,
      status:            r.status,
      received_at:       r.received_at,
      due_at:            r.due_at,
      days_until_due:    days,
      is_overdue:        days < 0 && (r.status === "received" || r.status === "in_progress"),
      identity_verified: r.identity_verified,
      fulfilled_at:      r.fulfilled_at,

      identity_method:           r.identity_method ?? null,
      identity_verified_at:      r.identity_verified_at ?? null,
      identity_verified_by:      r.identity_verified_by ?? null,
      identity_verified_by_name: r.identity_verified_by ? (staffName.get(r.identity_verified_by) ?? null) : null,
      fulfilled_by:              r.fulfilled_by ?? null,
      fulfilled_by_name:         r.fulfilled_by ? (staffName.get(r.fulfilled_by) ?? null) : null,
      response_summary:          r.response_summary ?? null,
      denied_reason:             r.denied_reason ?? null,
      source:                    r.source ?? null,
      subject_phone:             r.subject_phone ?? null,
      ip_address:                r.ip_address == null ? null : String(r.ip_address),
      user_agent:                r.user_agent ?? null,
      notes:                     r.notes ?? null,
    }
  })

  return {
    ok: true,
    rows,
    overdue:  rows.filter(r => r.is_overdue).length,
    due_soon: rows.filter(r => !r.is_overdue && r.days_until_due <= 7 && (r.status === "received" || r.status === "in_progress")).length,
  }
}

// ── ADMIN: VERIFY IDENTITY ───────────────────────────────────────────────────

/** The identity-proof methods this action accepts. The column carries no CHECK
 *  constraint (verified against the live schema), so the vocabulary is enforced
 *  HERE — otherwise a typo becomes a permanent, unreviewable audit record of how
 *  a legal identity check was performed. */
const DSAR_IDENTITY_METHODS = ["magic_link", "matching_user", "manual_review", "driver_license"] as const
export type DSARIdentityMethod = (typeof DSAR_IDENTITY_METHODS)[number]

/** Statuses from which a request may still be worked. 'fulfilled'/'denied'/
 *  'withdrawn'/'expired' are terminal — verifying identity on a closed request
 *  would rewrite the record of a legal response after the fact. */
const DSAR_OPEN_STATUSES = ["received", "in_progress"] as const

export async function verifyDSARIdentityAction(params: {
  requestId: string
  method:    DSARIdentityMethod
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireFulfillmentRole()
  if (!auth.ok) return auth
  if (!(DSAR_IDENTITY_METHODS as readonly string[]).includes(params.method)) {
    return { ok: false, error: `Unknown identity method — must be one of: ${DSAR_IDENTITY_METHODS.join(", ")}` }
  }
  const svc = createServiceClient()

  // An UPDATE that matches nothing SUCCEEDS in postgrest. brokerage_id on this
  // table is NULLABLE (a public submission we could not attribute lands with
  // NULL), so `.eq("brokerage_id", ...)` silently matches zero rows for exactly
  // the requests most likely to be mis-clicked. count:"exact" turns that into a
  // refusal instead of a green toast over an unverified subject.
  const { error, count } = await svc
    .from("data_subject_requests")
    .update({
      identity_verified:    true,
      identity_verified_at: new Date().toISOString(),
      identity_verified_by: auth.userId,
      identity_method:      params.method,
      status:               "in_progress",
    }, { count: "exact" })
    .eq("id", params.requestId)
    .eq("brokerage_id", auth.brokerageId)
    .in("status", [...DSAR_OPEN_STATUSES])
  if (error) return { ok: false, error: error.message }
  if ((count ?? 0) === 0) {
    return { ok: false, error: "No open request matched — it may belong to another brokerage, be unattributed, or already be closed. Nothing was verified." }
  }

  await sentinelWrite(svc, svc.from("audit_log").insert({
    after:       { brokerage_id: auth.brokerageId, request_id: params.requestId, identity_method: params.method, verified_by: auth.userId },
    user_id:     auth.userId,
    action:      "dsar.identity_verified",
    entity_type: "data_subject_request",
    entity_id:   params.requestId,
  }), { table: "audit_log", flow: "dsar_identity_verified_audit", brokerageId: auth.brokerageId, reason: "the request row's verified state already landed (counted above); a lost audit echo is ledgered for the compliance digest" })

  revalidatePath("/dashboard/admin/privacy/requests")
  return { ok: true }
}

// ── ADMIN: FULFILL EXPORT ────────────────────────────────────────────────────

/**
 * Generate a JSON bundle of all data we have on the subject across the
 * common tables. Returns the JSON inline (caller can stream to S3 + email
 * a presigned URL — this commit just generates the artifact).
 *
 * CCPA §1798.130(a)(2): right of access includes categories of personal
 * information collected, sources, purposes, and recipients.
 */
export async function fulfillExportRequestAction(requestId: string): Promise<
  | { ok: true; bundle: Record<string, unknown> }
  | { ok: false; error: string }
> {
  const auth = await requireFulfillmentRole()
  if (!auth.ok) return auth

  const svc = createServiceClient()
  const { data: req, error: reqErr } = await svc
    .from("data_subject_requests")
    .select("id, request_type, subject_email, subject_user_id, subject_contact_id, brokerage_id, identity_verified, status")
    .eq("id", requestId)
    .maybeSingle()
  if (reqErr) return { ok: false, error: reqErr.message }
  if (!req) return { ok: false, error: "Request not found" }
  if (req.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden" }
  // IDENTITY GATES THE EXPORT. This branch must stay ABOVE every read below —
  // an export that runs before verification hands a stranger another person's
  // file, which is the failure mode this whole lifecycle exists to prevent.
  if (!req.identity_verified) return { ok: false, error: "Verify identity before fulfilling export" }
  if (req.status === "denied" || req.status === "withdrawn" || req.status === "expired") {
    return { ok: false, error: `This request is ${req.status} — reopen it before exporting.` }
  }
  if (req.request_type === "delete" || req.request_type === "opt_out_sale" || req.request_type === "opt_out_sharing") {
    return { ok: false, error: "Use fulfill-specific action for this request type" }
  }

  // Gather data from the standard tables. (Brokerage-internal tables only —
  // never include records from OTHER brokerages.)
  const email = req.subject_email
  // Resolve the subject's contact ids ONCE — every record set below is scoped to
  // the SUBJECT, never the whole brokerage (a data-subject export must not leak
  // other clients' deals).
  // Every read below is DESTRUCTURED for `error`. supabase-js RESOLVES a refused
  // query, so `data ?? []` renders an RLS/permission denial as "we hold nothing
  // on you" — the single most dangerous shape a legal export can take. Any
  // failed source aborts the export rather than shipping a silently short bundle.
  const failedSources: string[] = []
  const noteFailure = (label: string, err: { message: string } | null) => {
    if (err) failedSources.push(`${label}: ${err.message}`)
  }

  const contactIdsRes = await svc.from("contacts").select("id").eq("email", email).eq("brokerage_id", req.brokerage_id)
  noteFailure("contacts(id)", contactIdsRes.error)
  const subjectContactIds: string[] = contactIdsRes.data?.map((c: any) => c.id) ?? []
  const idsOrNone = subjectContactIds.length > 0 ? subjectContactIds : ["00000000-0000-0000-0000-000000000000"]
  const idList = idsOrNone.join(",")
  // communications was a writer-less legacy table (burn-down round 6 repoint) — export the WRITTEN
  // stores instead: messages (contact-scoped) + isa_outreach_log (lead-scoped; leads.contact_id).
  const leadIdsRes = await svc.from("leads").select("id").in("contact_id", idsOrNone)
  noteFailure("leads(id)", leadIdsRes.error)
  const subjectLeadIds: string[] = leadIdsRes.data?.map((l: any) => l.id) ?? []
  const leadIdsOrNone = subjectLeadIds.length > 0 ? subjectLeadIds : ["00000000-0000-0000-0000-000000000000"]
  const [user, contacts, messages, isaOutreach, transactions, offers, showings, consents] = await Promise.all([
    svc.from("users").select("*").eq("email", email).eq("brokerage_id", req.brokerage_id).maybeSingle(),
    svc.from("contacts").select("*").eq("email", email).eq("brokerage_id", req.brokerage_id),
    svc.from("messages").select("id, type, direction, subject, body, status, created_at, contact_id")
       .in("contact_id", idsOrNone)
       .limit(500),
    svc.from("isa_outreach_log").select("id, channel, subject, body_snippet, status, sent_at, created_at, lead_id")
       .in("lead_id", leadIdsOrNone)
       .limit(500),
    svc.from("transactions").select("id, property_address, status, created_at, buyer_contact_id, seller_contact_id")
       .eq("brokerage_id", req.brokerage_id)
       .or(`buyer_contact_id.in.(${idList}),seller_contact_id.in.(${idList}),contact_id.in.(${idList})`),
    svc.from("offers").select("id, status, offer_price, created_at, contact_id").eq("brokerage_id", req.brokerage_id)
       .in("contact_id", idsOrNone),
    svc.from("showings").select("id, listing_id, scheduled_at, sync_source, status, contact_id")
       .in("contact_id", idsOrNone),
    svc.from("contact_consent_events").select("*").in("contact_id", idsOrNone),
  ])

  noteFailure("users", user.error)
  noteFailure("contacts", contacts.error)
  noteFailure("messages", messages.error)
  noteFailure("isa_outreach_log", isaOutreach.error)
  noteFailure("transactions", transactions.error)
  noteFailure("offers", offers.error)
  noteFailure("showings", showings.error)
  noteFailure("contact_consent_events", consents.error)

  // WAVE 157 (integration) — THE SUBJECT'S OWN PRIVACY EVIDENCE AND VOICE CONSENTS. privacy_acceptances (m1066 / m1185: which
  // notice version was shown, acknowledged, consented to or revoked — with the time, the address and browser it came from, the
  // text, and who recorded it) and agent_voice_consents (m1125: the consent under which this person's cloned voice may speak)
  // are records ABOUT this person, and the export left them out: it told the subject "this is everything" while it was not.
  // Whole rows on purpose (the completeness rule further down). A refused read aborts the export like every other source.
  const subjectUserId: string | null = (user.data as { id?: string } | null)?.id ?? null
  const privacyEvidence = await svc.from("privacy_acceptances").select("*").eq("brokerage_id", req.brokerage_id)
    .or(`contact_id.in.(${idList})${subjectUserId ? `,user_id.eq.${subjectUserId}` : ""}`)
  noteFailure("privacy_acceptances", privacyEvidence.error)
  const voiceConsents = subjectUserId
    ? await svc.from("agent_voice_consents").select("*").eq("brokerage_id", req.brokerage_id).eq("consented_by_user_id", subjectUserId)
    : { data: [] as Array<Record<string, unknown>>, error: null }
  noteFailure("agent_voice_consents", voiceConsents.error)

  // THE SUBJECT'S PROTECTED / SENSITIVE ATTRIBUTES (wave 147, lane 147A — owner ruling 2 + the right to know). The segregated
  // research store (m864) holds vendor-modeled protected fields about this person; a right-to-know export that omitted them
  // would tell the subject "this is everything" while it is not. Read through THE purpose-gated reader (purpose
  // data_subject_request, the fulfilling staff member's session identity) — ledgered, never a raw table read. A refused or
  // unreadable read ABORTS the export like every other source (an incomplete legal bundle is the dangerous shape).
  const protectedAttributes: Array<Record<string, unknown>> = []
  if (subjectContactIds.length > 0) {
    const { readProtectedAttributes } = await import("@/lib/enrichment/protected-research-store")
    for (const contactId of subjectContactIds) {
      const read = await readProtectedAttributes(svc, {
        brokerageId: req.brokerage_id, contactId, purpose: "data_subject_request",
        // wave 148 (148C): the reader re-binds the tenant itself — the SESSION brokerage travels with the seat.
        actor: { userId: auth.userId, userType: auth.userType, brokerageId: auth.brokerageId },
      })
      if (!read.ok) { failedSources.push(`protected attributes (${contactId}): ${read.reason}`); continue }
      for (const a of read.attributes) {
        protectedAttributes.push({
          contact_id: contactId, field: a.field, value: a.value, protected_class: a.protectedClass, basis: a.basis,
          source: a.provenance?.source ?? null, retrieved_at: a.freshness.retrievedAt, data_rights: a.dataRights, access_class: a.accessClass,
        })
      }
    }
  }
  // WAVE 156 (lane 156F): THE SUBJECT'S WEBSITE VISITOR DATA — the same rows the erasure deletes (captured email, visit
  // IPs, pages read, searches, identified sessions, identification evidence), through the ONE selector
  // (lib/privacy/visitor-data-erasure.ts). A refused read aborts the export like every other source.
  const { collectVisitorDataForSubject } = await import("@/lib/privacy/visitor-data-erasure")
  const visitorData = await collectVisitorDataForSubject(svc, { brokerageId: req.brokerage_id as string, contactIds: subjectContactIds, email: email as string })
  if (!visitorData.ok) failedSources.push(`website visitor data: ${visitorData.error}`)
  // WAVE 157 (lane 157H): the subject's CONNECTED-INTEGRATION activity (the tenant's IDX account — saved, shared, viewed,
  // showing requests) admitted by lib/intent/external-activity.ts. external_behavior rides the visitor selector above.
  const { collectExternalActivityForSubject } = await import("@/lib/intent/external-activity")
  const externalActivity = await collectExternalActivityForSubject(svc, { brokerageId: req.brokerage_id as string, contactIds: subjectContactIds })
  if (!externalActivity.ok) failedSources.push(`external activity: ${externalActivity.error}`)
  if (failedSources.length > 0) {
    return {
      ok: false,
      error: `Export aborted — ${failedSources.length} data source(s) could not be read, so the bundle would be incomplete: ${failedSources.join("; ")}`,
    }
  }

  // NO CREDENTIAL LEAVES IN AN EXPORT — owner ruling (finding #294), verbatim:
  // "294 no credentials should be listed in csv." Ruled on the expense CSV; it is
  // a rule about EXPORTS, and this bundle is the largest export in the tree.
  //
  // The two `select("*")` reads above are deliberate and stay: a data-subject
  // export is a LEGAL completeness obligation, so a column added tomorrow must
  // reach the subject without anyone remembering to widen an allowlist. That is
  // exactly why the credential filter is a DENYLIST applied on the way OUT rather
  // than an allowlist applied on the way in — completeness by default, secrets
  // never.
  //
  // MEASURED live 2026-08-22 against hrvaqgvukzxfskkcrwbt: `users.password_hash`
  // exists and 1 of 23 rows carries one, so this was reachable, not theoretical.
  // A password hash is not a bearer credential — it cannot be replayed at a login
  // form — but it is offline-crackable credential material, and it has no business
  // in a file handed to a requester over email. WHAT A READER SHOULD USE INSTEAD:
  // nothing; authentication material is not personal data the subject is owed, and
  // its absence is stated in the bundle rather than left as a silent hole.
  const redactedColumns: string[] = []
  const stripSecrets = <T extends Record<string, unknown> | null>(row: T): T => {
    if (!row) return row
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(row)) {
      if (EXPORT_SECRET_COLUMN.test(k)) { redactedColumns.push(k); continue }
      out[k] = v
    }
    return out as T
  }

  const bundle = {
    generated_at:        new Date().toISOString(),
    subject_email:       email,
    brokerage_id:        req.brokerage_id,
    user_record:         stripSecrets(user.data as Record<string, unknown> | null),
    contact_records:     (contacts.data ?? []).map((c: any) => stripSecrets(c)),
    // Named, not silent: a bundle that quietly drops a column is indistinguishable
    // from a bundle whose source was refused, and this file already refuses to ship
    // a silently short export.
    redacted_columns:    Array.from(new Set(redactedColumns)),
    communications:      [
      ...(messages.data ?? []).map((m: any) => ({ source: "messages", ...m })),
      ...(isaOutreach.data ?? []).map((o: any) => ({ source: "isa_outreach_log", ...o })),
    ],
    transactions:        transactions.data ?? [],
    offers:              offers.data ?? [],
    showings:            showings.data ?? [],
    consent_history:     consents.data ?? [],
    // Wave 157: every privacy notice shown to, acknowledged by, consented to or revoked by the subject, and the consents
    // under which their cloned voice may be used — each row as stored (time, version, where it came from, who recorded it).
    privacy_evidence:    privacyEvidence.data ?? [],
    voice_consents:      voiceConsents.data ?? [],
    // Wave 147 (147A): every protected / sensitive attribute held about the subject, each with its source, date, basis and the
    // rights it is held under — vendor-MODELED values are labelled as such, never presented as facts about the person.
    protected_attributes: protectedAttributes,
    // Wave 156 (156F): website visits — sessions, behavioral signals, pages and searches, off-site activity, identification evidence.
    website_visitor_data: visitorData.ok ? visitorData.data : null,
    // Wave 157 (157H): activity observed through the brokerage's connected integrations (IDX), each row with its provenance.
    external_activity: externalActivity.ok ? externalActivity.rows : null,
    ccpa_categories_disclosed: [
      "identifiers (email, phone, name)",
      "commercial information (transactions, offers)",
      "internet activity (portal logins, website visits and searches on the brokerage's own site)",
      "geolocation (property interest area)",
      "professional info (agent of record)",
    ],
  }

  const summary = `Export bundle generated with ${bundle.contact_records.length} contact(s), ${bundle.communications.length} communication(s), ${bundle.transactions.length} transaction(s).`
  const { error: closeErr, count: closeCount } = await svc
    .from("data_subject_requests")
    .update({
      status:              "fulfilled",
      fulfilled_at:        new Date().toISOString(),
      fulfilled_by:        auth.userId,
      response_summary:    summary,
    }, { count: "exact" })
    .eq("id", requestId)
    .eq("brokerage_id", auth.brokerageId)
  if (closeErr) return { ok: false, error: `Bundle built but the request could not be closed out: ${closeErr.message}` }
  if ((closeCount ?? 0) === 0) {
    return { ok: false, error: "Bundle built but no request row was closed out — refusing to report a fulfilled request that is still open." }
  }

  // The 45-day clock's answer is a legal event. audit_log is the platform's
  // existing ledger (already the record for billing overrides and retention
  // acceptances) — write there rather than standing up a parallel privacy log.
  await sentinelWrite(svc, svc.from("audit_log").insert({
    after:       { brokerage_id: auth.brokerageId, request_id: requestId, subject_email: email, summary, contact_records: bundle.contact_records.length, communications: bundle.communications.length, transactions: bundle.transactions.length },
    user_id:     auth.userId,
    action:      "dsar.export_fulfilled",
    entity_type: "data_subject_request",
    entity_id:   requestId,
  }), { table: "audit_log", flow: "dsar_export_fulfilled_audit", brokerageId: auth.brokerageId, reason: "the export bundle is already built and returned; a lost audit echo is ledgered for the compliance digest" })

  revalidatePath("/dashboard/admin/privacy/requests")
  return { ok: true, bundle }
}

// ── ADMIN: ANONYMIZE (RIGHT TO BE FORGOTTEN) ─────────────────────────────────

function hashForAudit(v: string): string {
  return "anon_" + createHash("sha256").update(v).digest("hex").slice(0, 16)
}

/**
 * Anonymize the contact rather than hard-delete. Preserves transaction
 * records for NAR + state RE commission retention (3–7 years post-close)
 * while removing PII per CCPA §1798.105 / GDPR Art. 17.
 *
 * Redacts the COMPLETE PII column set (see contactRedactionPatch): names +
 * legal names, email, phones, DL image, full/mailing address, demographics,
 * financial bands, court/public records, social handles, enrichment blobs,
 * external identifiers. Preserves: id, brokerage_id, transaction linkage,
 * created_at, de-identified state, privacy_anonymized_*.
 */
export async function fulfillDeleteRequestAction(requestId: string): Promise<
  { ok: boolean; error?: string; contactsAnonymized?: number }
> {
  const auth = await requireFulfillmentRole()
  if (!auth.ok) return auth
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const erased = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "privacy.data_subject_request.fulfill_delete", actor: { type: "user", userId: auth.userId }, subject: { type: "data_subject_request", id: requestId }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: boolean; error?: string; contactsAnonymized?: number }> => {

  const svc = createServiceClient()
  const { data: req } = await svc
    .from("data_subject_requests")
    .select("id, subject_email, brokerage_id, identity_verified, request_type")
    .eq("id", requestId)
    .maybeSingle()
  if (!req) return { ok: false, error: "Request not found" }
  if (req.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden" }
  if (!req.identity_verified) return { ok: false, error: "Verify identity before deletion" }

  const email = req.subject_email as string
  const audit_hash = hashForAudit(email)

  // THE ERASURE IS VERIFIED, NOT ASSUMED. The update used to `.select("id")` and
  // mark the request fulfilled on the ROW COUNT alone — a request was closed as
  // "anonymized" without anyone reading back whether the PII actually cleared.
  // The complete PII column set (redactedContactFields — the ONE list the
  // erasure and its completeness test share) is selected back on every row the
  // update touched, and any field still carrying a value fails the request
  // CLOSED: nothing is marked fulfilled, the surviving fields are named.
  const piiFields = redactedContactFields()
  const { data: anonymized, error: anonErr } = await svc
    .from("contacts")
    .update(contactRedactionPatch(audit_hash, requestId))
    .eq("email", email)
    .eq("brokerage_id", req.brokerage_id)
    .select(["id", ...piiFields].join(","))
  if (anonErr) return { ok: false, error: anonErr.message }

  // Named `anonymizedRows`, not `rows`: this file already has an unrelated
  // `rows` (the DSAR queue, a data_subject_requests list) and two same-named
  // locals of DIFFERENT tables in one file is a real ambiguity — a human reading
  // it and the check-vocabulary scanner both resolved the wrong table, which is
  // how a correct `status === "received"` on a DSAR row got judged against the
  // contacts vocabulary (integrator, 2026-09-03).
  const anonymizedRows = (anonymized ?? []) as unknown as Array<Record<string, unknown>>
  const expectedMarker: Record<string, unknown> = {
    first_name: audit_hash,
    last_name:  "[deleted]",
    email:      `${audit_hash}@deleted.local`,
  }
  const survivors: string[] = []
  for (const row of anonymizedRows) {
    for (const field of piiFields) {
      const v = row[field]
      const cleared = field in expectedMarker ? v === expectedMarker[field] : v === null || v === undefined
      if (!cleared) survivors.push(`${row.id}:${field}`)
    }
  }
  if (survivors.length > 0) {
    return {
      ok: false,
      error: `Erasure incomplete — ${survivors.length} PII field(s) still carry a value after the update (${survivors.slice(0, 8).join(", ")}${survivors.length > 8 ? ", …" : ""}). The request was NOT marked fulfilled.`,
    }
  }

  // WAVE 156 (lane 156F): THE ERASURE REACHES THE WEBSITE VISITOR DATA. The subject's captured email, visit IPs, pages
  // read, searches and identified sessions sat in behavioral_signals / site_activity / external_behavior /
  // website_visitors after the contact was anonymized. They are deleted here, inside this request's tenant, every
  // delete counted; a refused statement fails the request CLOSED (not marked fulfilled) — lib/privacy/visitor-data-erasure.ts.
  const { eraseVisitorDataForSubject } = await import("@/lib/privacy/visitor-data-erasure")
  const visitorErasure = await eraseVisitorDataForSubject(svc, { brokerageId: req.brokerage_id as string, contactIds: anonymizedRows.map((contactRow) => String(contactRow.id)), email })
  if (!visitorErasure.ok) {
    return { ok: false, error: `Contact(s) anonymized but the website visitor data was NOT erased (${visitorErasure.error}). The request was NOT marked fulfilled.` }
  }
  const visitorRows = Object.values(visitorErasure.deleted).reduce((a, n) => a + n, 0)
  // WAVE 157 (lane 157H): the erasure reaches the subject's connected-integration activity too (counted; fail closed).
  const { eraseExternalActivityForSubject } = await import("@/lib/intent/external-activity")
  const externalErasure = await eraseExternalActivityForSubject(svc, { brokerageId: req.brokerage_id as string, contactIds: anonymizedRows.map((contactRow) => String(contactRow.id)) })
  if (!externalErasure.ok) {
    return { ok: false, error: `Contact(s) anonymized but the connected-integration activity was NOT erased (${externalErasure.error}). The request was NOT marked fulfilled.` }
  }
  const externalRows = Object.values(externalErasure.deleted).reduce((a, n) => a + n, 0)

  // ZERO ROWS is a legitimate outcome (the subject has no contact row in this
  // brokerage) but it is a different fact from "anonymized", so it is stated as
  // one — never reported as "0 record(s) anonymized" as if a delete had run.
  const summary = (anonymizedRows.length === 0
    ? `No contact record matched ${email} in this brokerage — nothing to anonymize. Transaction records retained per state real-estate retention rules.`
    : `${anonymizedRows.length} contact record(s) anonymized and verified (${piiFields.length} PII fields cleared per record). Transaction records retained per state real-estate retention rules.`)
    + ` Website visitor data: ${visitorRows} row(s) deleted.`
    + ` Source-derived activity (IDX activity, derived signals, movement records, scored profile): ${externalRows} row(s) deleted.`

  const { error: closeErr } = await svc
    .from("data_subject_requests")
    .update({
      status:              "fulfilled",
      fulfilled_at:        new Date().toISOString(),
      fulfilled_by:        auth.userId,
      response_summary:    summary,
    })
    .eq("id", requestId)
  if (closeErr) {
    // The erasure happened; the ledger did not record it. Say so rather than
    // returning ok — the request would show as open with its clock still running.
    return { ok: false, error: `Contact(s) anonymized but the request could not be marked fulfilled: ${closeErr.message}`, contactsAnonymized: anonymizedRows.length }
  }

  revalidatePath("/dashboard/admin/privacy/requests")
  return { ok: true, contactsAnonymized: anonymizedRows.length }
  })
  return "ok" in erased ? erased : { ok: false, error: erased.error ?? "The erasure was not run" }
}

// ── ADMIN: DENY ──────────────────────────────────────────────────────────────

export async function denyDSARRequestAction(params: {
  requestId: string
  reason:    string
}): Promise<{ ok: boolean; error?: string }> {
  const auth = await requireFulfillmentRole()
  if (!auth.ok) return auth
  if (!params.reason || params.reason.trim().length < 10) {
    return { ok: false, error: "Denial reason required (10+ chars — must cite lawful basis)" }
  }
  const svc = createServiceClient()
  // Same zero-match trap as verify: refusing a legal request that was never
  // actually marked denied is the worst possible combination — the subject is
  // told no, the record still shows the clock running.
  const { error, count } = await svc
    .from("data_subject_requests")
    .update({
      status:        "denied",
      denied_reason: params.reason.trim(),
      fulfilled_at:  new Date().toISOString(),
      fulfilled_by:  auth.userId,
    }, { count: "exact" })
    .eq("id", params.requestId)
    .eq("brokerage_id", auth.brokerageId)
    .in("status", [...DSAR_OPEN_STATUSES])
  if (error) return { ok: false, error: error.message }
  if ((count ?? 0) === 0) {
    return { ok: false, error: "No open request matched — it may belong to another brokerage, be unattributed, or already be closed. Nothing was denied." }
  }

  await sentinelWrite(svc, svc.from("audit_log").insert({
    after:       { brokerage_id: auth.brokerageId, request_id: params.requestId, denied_reason: params.reason.trim(), denied_by: auth.userId },
    user_id:     auth.userId,
    action:      "dsar.request_denied",
    entity_type: "data_subject_request",
    entity_id:   params.requestId,
  }), { table: "audit_log", flow: "dsar_request_denied_audit", brokerageId: auth.brokerageId, reason: "the request row's denied state already landed (counted above); a lost audit echo is ledgered for the compliance digest" })

  revalidatePath("/dashboard/admin/privacy/requests")
  return { ok: true }
}

// ── ADMIN: FULFILL AN OPT-OUT (wave 157, lane 157I) ─────────────────────────
//
// THE MISSING FULFILLMENT. opt_out_sale / opt_out_sharing were accepted by
// submitDataSubjectRequestAction and listed in the queue, and the row actions
// said they "route to their own fulfillment action" — no such action existed, so
// an opt-out could only be denied or left to age past its clock. This is it.
//
// WHAT IT DOES (lib/lead-intelligence/visitor-identity-resolver.ts
// revokeVisitorIdentity, inside the request's tenant only): records the
// `website_tracking` opt-out on the subject's contact and lead rows FIRST (from
// then on no credential links them to a website session again), clears every
// identifier-graph edge (sessions, visitor signals, the visitor-identify
// evidence) and cancels the newsletter auto-enrollment an identification
// produced (automatic sources only) and any sequence an identification started.
// It deletes nothing (that is a delete request), never removes a suppression, and closes the request
// only after every statement was counted. The product sells and shares no
// visitor data with any third party; this is the conservative reading of the
// opt-out — the final legal policy is counsel's.
export async function fulfillOptOutRequestAction(requestId: string): Promise<
  { ok: boolean; error?: string; summary?: string }
> {
  const auth = await requireFulfillmentRole()
  if (!auth.ok) return auth
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const done = await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "privacy.data_subject_request.fulfill_opt_out", actor: { type: "user", userId: auth.userId }, subject: { type: "data_subject_request", id: requestId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, async (): Promise<{ ok: boolean; error?: string; summary?: string }> => {
    const svc = createServiceClient()
    const { data: req, error: reqErr } = await svc
      .from("data_subject_requests")
      .select("id, subject_email, brokerage_id, identity_verified, request_type, status")
      .eq("id", requestId)
      .maybeSingle()
    if (reqErr) return { ok: false, error: reqErr.message }
    if (!req) return { ok: false, error: "Request not found" }
    if (req.brokerage_id !== auth.brokerageId) return { ok: false, error: "Forbidden" }
    if (req.request_type !== "opt_out_sale" && req.request_type !== "opt_out_sharing") return { ok: false, error: "This is not an opt-out request" }
    if (!(DSAR_OPEN_STATUSES as readonly string[]).includes(String(req.status))) return { ok: false, error: "This request is already closed" }
    if (!req.identity_verified) return { ok: false, error: "Verify identity before applying the opt-out" }

    const email = String(req.subject_email ?? "").trim().toLowerCase()
    if (!email) return { ok: false, error: "The request carries no email to match" }
    const literal = email.replace(/[\\%_]/g, (ch) => `\\${ch}`)
    const [{ data: contacts, error: cErr }, { data: leads, error: lErr }] = await Promise.all([
      svc.from("contacts").select("id").eq("brokerage_id", auth.brokerageId).ilike("email", literal),
      svc.from("leads").select("id").eq("brokerage_id", auth.brokerageId).ilike("email", literal),
    ])
    if (cErr || lErr) return { ok: false, error: `The subject's records could not be read (${(cErr ?? lErr)?.message}). Nothing was changed.` }
    const contactIds = ((contacts ?? []) as Array<{ id: string }>).map((r) => r.id)
    const leadIds = ((leads ?? []) as Array<{ id: string }>).map((r) => r.id)

    const { revokeVisitorIdentity } = await import("@/lib/lead-intelligence/visitor-identity-resolver")
    const revoked = await revokeVisitorIdentity(svc, { brokerageId: auth.brokerageId, contactIds, leadIds })
    if (!revoked.ok) return { ok: false, error: `The opt-out was not fully applied (${revoked.error}). ${revoked.optOutRecorded} record(s) were marked so no new link is made. The request was NOT closed.` }

    // WAVE 157 (157R.2 round 2, D07): THE SAME REQUEST WITHDRAWS THE CONTACT'S PRIVACY CONSENT for tracking / sharing (cookie_policy)
    // in the privacy evidence (lib/privacy/privacy-notice-evidence.ts revokeContactPrivacyConsents) — one `revoked` row per standing
    // consent, recorded by this staff member, naming this request — so the opt-out above and the consent record agree. A text /
    // call consent (tcpa_consent) is NOT a sale / sharing opt-out and is left to its own STOP channel. A refusal keeps the request open.
    const { revokeContactPrivacyConsents } = await import("@/lib/privacy/privacy-notice-evidence")
    const withdrawn = await revokeContactPrivacyConsents(svc, { brokerageId: auth.brokerageId, contactIds, purposes: ["cookie_policy"], byUserId: auth.userId, requestId })
    if (!withdrawn.ok) return { ok: false, error: `Website recognition was stopped, but the privacy consent record could not be updated (${withdrawn.error}). The request was NOT closed — apply it again.` }

    const summary = contactIds.length + leadIds.length === 0
      ? `No contact or lead matched ${email} in this brokerage — nothing to opt out. No visitor data is sold or shared.`
      : `Opt-out applied to ${revoked.optOutRecorded} record(s): website recognition stopped; ${revoked.sessionsUnlinked} session(s) and ${revoked.signalsUnlinked} visitor signal(s) unlinked; ${revoked.evidenceDeleted} identification evidence row(s) removed; ${revoked.outreachCancelled} automatic newsletter enrollment(s) that came from an identification cancelled (${revoked.outreachKept} other subscription(s), including any the person made themselves, kept); ${revoked.sequencesCancelled} sequence enrollment(s) started by an identification cancelled. ${withdrawn.revoked} tracking / sharing privacy consent(s) withdrawn on the record. The suppression list was not reduced. No visitor data is sold or shared.`
    const { error: closeErr, count } = await svc
      .from("data_subject_requests")
      .update({ status: "fulfilled", fulfilled_at: new Date().toISOString(), fulfilled_by: auth.userId, response_summary: summary }, { count: "exact" })
      .eq("id", requestId)
      .eq("brokerage_id", auth.brokerageId)
      .in("status", [...DSAR_OPEN_STATUSES])
    if (closeErr) return { ok: false, error: `The opt-out was applied but the request could not be closed: ${closeErr.message}` }
    if ((count ?? 0) === 0) return { ok: false, error: "The opt-out was applied but no open request matched to close." }
    revalidatePath("/dashboard/admin/privacy/requests")
    return { ok: true, summary }
  })
  return "ok" in done ? done : { ok: false, error: done.error ?? "The opt-out was not applied" }
}
