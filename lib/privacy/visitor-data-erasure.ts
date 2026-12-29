/**
 * lib/privacy/visitor-data-erasure.ts — a data-subject request reaches the WEBSITE VISITOR data too (wave 156, lane 156F).
 *
 * THE GAP. app/actions/privacy/data-subject-requests.ts anonymized the subject's contact rows
 * (lib/privacy/contact-pii-redaction.ts) and exported the contact-side tables — while the visitor tables held, and kept:
 *   · behavioral_signals.email_captured — the subject's EMAIL in clear (the consented capture, m706), plus the
 *     ip_address and user_agent of every visit, linked by contact_id;
 *   · site_activity — every page the subject read and every search term, linked by contact_id / behavioral_signal_id;
 *   · external_behavior — the off-site activity rows attached to those signals;
 *   · website_visitors — the identified sessions (page, referrer, campaign) linked by contact_id / lead_id;
 *   · person_identity_evidence — the identification evidence the visitor-identify loop wrote
 *     (lib/lead-intelligence/visitor-email-capture.ts: a `behavioral_signal` row and a `contact` row, source
 *     'visitor_identify'), and a person_identities row that existed ONLY because of that evidence.
 * A request closed as "anonymized" with the person's email and browsing history still on file is not an erasure, and a
 * right-to-know bundle that omits them is not complete.
 *
 * ONE SELECTOR, TWO USES. subjectVisitorData finds the subject's rows (inside the request's tenant only — every
 * statement pins brokerage_id); collectVisitorDataForSubject hands them to the export, eraseVisitorDataForSubject deletes
 * exactly them. Every read destructures its error and every delete is `.select('id')`ed and COUNTED (CLAUDE.md §3); a
 * refused statement fails the whole call CLOSED.
 *
 * Not server-only: driven with an injected client by scripts/wave156-f-visitor-truth-guard.ts (and, for the wave-159 retention
 * sweep below, scripts/wave159-e1-guard.ts).
 */

import { TRACKING_RAW_IDENTIFIER_RETENTION, trackingRetentionDays } from "@/lib/kernel/compliance/consent-component"

type Client = { from: (table: string) => any }
type Row = Record<string, unknown> & { id: string }

export interface VisitorSubjectInput {
  brokerageId: string
  /** contacts.id of the subject's contact rows in this tenant. */
  contactIds: string[]
  /** The verified subject email (any case) — a consented capture may predate the contact link. */
  email: string
}

const TABLES = ["website_visitors", "behavioral_signals", "site_activity", "external_behavior", "person_identity_evidence", "person_identities", "newsletter_subscribers"] as const
type VisitorTable = (typeof TABLES)[number]
type Rows = Record<VisitorTable, Row[]>

/** The subject's visitor rows, read once. person_identities = persons whose ONLY evidence is the visitor identification. */
async function subjectVisitorData(client: Client, input: VisitorSubjectInput): Promise<{ ok: true; rows: Rows } | { ok: false; error: string }> {
  const b = input.brokerageId
  const contactIds = [...new Set(input.contactIds.filter(Boolean))]
  const email = input.email.trim().toLowerCase()
  const rows: Rows = { website_visitors: [], behavioral_signals: [], site_activity: [], external_behavior: [], person_identity_evidence: [], person_identities: [], newsletter_subscribers: [] }
  const seen = new Map<VisitorTable, Set<string>>(TABLES.map((t) => [t, new Set<string>()]))
  let refused: string | null = null
  async function read(table: VisitorTable, build: (q: any) => any): Promise<Row[]> {
    if (refused) return []
    const { data, error } = await build(client.from(table).select("*").eq("brokerage_id", b))
    if (error) { refused = `${table} read refused: ${error.message ?? "refused"}`; return [] }
    const out = (data ?? []) as Row[]
    for (const r of out) if (!seen.get(table)!.has(r.id)) { seen.get(table)!.add(r.id); rows[table].push(r) }
    return out
  }

  let leadIds: string[] = []
  if (contactIds.length > 0) {
    const { data, error } = await client.from("leads").select("id").eq("brokerage_id", b).in("contact_id", contactIds)
    if (error) return { ok: false, error: `leads read refused: ${error.message ?? "refused"}` }
    leadIds = ((data ?? []) as Array<{ id: string }>).map((r) => r.id)
  }
  if (contactIds.length > 0) await read("behavioral_signals", (q) => q.in("contact_id", contactIds))
  if (email) await read("behavioral_signals", (q) => q.eq("email_captured", email))
  const sigs = rows.behavioral_signals.map((r) => r.id)
  if (sigs.length > 0) {
    await read("site_activity", (q) => q.in("behavioral_signal_id", sigs))
    await read("external_behavior", (q) => q.in("behavioral_signal_id", sigs))
    await read("person_identity_evidence", (q) => q.eq("entity_type", "behavioral_signal").in("entity_id", sigs))
  }
  if (contactIds.length > 0) {
    await read("site_activity", (q) => q.in("contact_id", contactIds))
    await read("external_behavior", (q) => q.in("contact_id", contactIds))
    await read("website_visitors", (q) => q.in("contact_id", contactIds))
    await read("person_identity_evidence", (q) => q.eq("entity_type", "contact").eq("source", "visitor_identify").in("entity_id", contactIds))
  }
  if (leadIds.length > 0) await read("website_visitors", (q) => q.in("lead_id", leadIds))
  // WAVE 157 (lane 157I) — OUTREACH DERIVED FROM THE PERSON GOES WITH THEM. The identified-visitor reaction
  // (campaign_orchestrator:website_visitor_identified → enrollContactInNewsletter) and every other enrollment keep the
  // subject's EMAIL in clear on newsletter_subscribers, and the newsletter sender reads that row — so an "erased" person
  // kept receiving the newsletter. Those rows (by contact or by the verified email) are now part of the subject's data:
  // exported on a right-to-know, deleted on a right-to-delete, counted, fail-closed like the rest.
  if (contactIds.length > 0) await read("newsletter_subscribers", (q) => q.in("contact_id", contactIds))
  // Case-insensitive and literal (an address may have been stored as typed; `%` / `_` are not wildcards here).
  if (email) await read("newsletter_subscribers", (q) => q.ilike("email", email.replace(/[\\%_]/g, (ch) => `\\${ch}`)))
  if (refused) return { ok: false, error: refused }

  // A person row that exists only because of this evidence goes with it; a person other evidence still names stays.
  const personIds = [...new Set(rows.person_identity_evidence.map((r) => String(r.person_id ?? "")).filter(Boolean))]
  if (personIds.length > 0) {
    const evIds = new Set(rows.person_identity_evidence.map((r) => r.id))
    const { data, error } = await client.from("person_identity_evidence").select("id, person_id").eq("brokerage_id", b).in("person_id", personIds)
    if (error) return { ok: false, error: `person_identity_evidence read refused: ${error.message ?? "refused"}` }
    const stillNamed = new Set(((data ?? []) as Array<{ id: string; person_id: string }>).filter((r) => !evIds.has(r.id)).map((r) => r.person_id))
    const onlyVisitor = personIds.filter((p) => !stillNamed.has(p))
    if (onlyVisitor.length > 0) await read("person_identities", (q) => q.in("id", onlyVisitor))
    if (refused) return { ok: false, error: refused }
  }
  return { ok: true, rows }
}

export type VisitorDataExport = { ok: true; data: Rows } | { ok: false; error: string }

/** RIGHT TO KNOW — every visitor row held about the subject in this tenant (the rows the erasure would delete). */
export async function collectVisitorDataForSubject(client: Client, input: VisitorSubjectInput): Promise<VisitorDataExport> {
  const r = await subjectVisitorData(client, input)
  return r.ok ? { ok: true, data: r.rows } : r
}

export type VisitorErasureResult =
  | { ok: true; deleted: Record<VisitorTable, number> }
  | { ok: false; error: string }

// ─── WAVE 159 (lane 159E1) — RETENTION OF RAW TRACKING IDENTIFIERS, APPLIED BY CODE ──────────────────────────────────────────
//
// OWNER (2026-12-04): "leave ip address and cookies for tracking"; DIRECTIVE Q17: keep legitimate IP / cookie tracking "under
// approved retention and preference settings, not an unconditional purge; report old rows' purpose, legal hold and proposed
// retention before any cleanup". So the ROWS stay (the visit, the scan, the chat, the open are still counted) and the RAW
// network identifier on them — the IP address, the full browser string, a fingerprint — is cleared once it is older than the
// window. The window is TRACKING_RAW_IDENTIFIER_RETENTION (lib/kernel/compliance/consent-component.ts), the SAME number the
// website's retention notice shows; a tenant may set its own inside the bounds (brokerage_settings.settings.privacy
// .tracking_identifier_retention_days, clamped by trackingRetentionDays).
//
//   · ONLY rows recorded on or after TRACKING_RETENTION_EFFECTIVE_AT are cleared. Older rows (Q17's "old rows") are COUNTED and
//     reported with their purpose and hold, never touched, until the owner approves their cleanup.
//   · LEGAL HOLD — never swept, listed so the reader can see they were considered, not missed: consent and evidence rows keep the
//     IP that PROVES the consent or the act (contact_consent_events, privacy_acceptances, leads / contacts tcpa_consent_ip,
//     form_submissions, terms acceptances, audit logs, data_subject_requests).
//   · Every statement destructures its error and every update is `.select('id')`ed and COUNTED; a refused statement stops the
//     sweep and is reported (CLAUDE.md §3) — "nobody cleared it" never reads as "cleared".
//
// Driven by the data_steward's daily identity sweep (app/api/cron/identity-orphan-sweep/route.ts) — no new cron route.

/** The day the retention rule starts to bind; rows recorded before it are Q17's legacy rows (reported, not cleared). */
export const TRACKING_RETENTION_EFFECTIVE_AT = "2026-12-04T00:00:00.000Z"

/** Every tracking table that carries a raw network identifier: the identifier columns, the row's own time and its purpose. */
export const TRACKING_IDENTIFIER_TABLES = [
  { table: "behavioral_signals", columns: ["ip_address", "user_agent"], at: "detected_at", purpose: "website visit signal (first-party pixel / snippet)" },
  { table: "qr_scan_events", columns: ["ip_address", "user_agent"], at: "scanned_at", purpose: "QR scan (rows before wave 152 only — the scan door writes neither since)" },
  { table: "embed_sessions", columns: ["ip_address", "user_agent"], at: "started_at", purpose: "embedded website widget session" },
  { table: "smart_landing_sessions", columns: ["ip_address", "visitor_fingerprint"], at: "created_at", purpose: "listing landing page session" },
  { table: "email_tracking", columns: ["ip_address", "user_agent"], at: "event_at", purpose: "email open / click" },
  { table: "chat_sessions", columns: ["visitor_fingerprint"], at: "created_at", purpose: "website chat session" },
] as const

/** Consent / legal evidence that keeps its IP as proof — never swept by this rule. READ by sweepTrackingIdentifierRetention,
 *  which refuses (fail closed) if a table or table.column it is about to clear is on this list (lane 159U — it was a list nothing read). */
const TRACKING_RETENTION_LEGAL_HOLD = [
  "contact_consent_events", "privacy_acceptances", "leads.tcpa_consent_ip", "contacts.tcpa_consent_ip", "form_submissions",
  "terms acceptances", "audit logs", "data_subject_requests",
] as const

/** Legacy rows are counted up to this many per table/column (reported as "at least N" when reached). */
const LEGACY_COUNT_CAP = 1000

export interface TrackingRetentionReport {
  ok: true
  effectiveAt: string
  defaultDays: number
  /** Tenants with their own window (clamped) — brokerage_id → days. */
  tenantWindows: Record<string, number>
  /** Identifiers cleared, per "table.column". */
  cleared: Record<string, number>
  /** Legacy rows (before the effective day) still holding an identifier, per "table.column" — reported, never touched. */
  legacyHeld: Record<string, { atLeast: number; capped: boolean; purpose: string }>
}

export type TrackingRetentionResult = TrackingRetentionReport | { ok: false; error: string; cleared: Record<string, number> }

/**
 * Clear raw tracking identifiers older than the retention window (rows recorded since the effective day only), per tenant
 * window, and count the legacy rows. Fails CLOSED on the first refused statement, reporting what it had already cleared.
 */
export async function sweepTrackingIdentifierRetention(client: Client, opts: { now?: Date } = {}): Promise<TrackingRetentionResult> {
  const nowMs = (opts.now ?? new Date()).getTime()
  const cleared: Record<string, number> = {}
  const legacyHeld: TrackingRetentionReport["legacyHeld"] = {}

  // 1 · the tenants that set their own window.
  const { data: settingsRows, error: settingsError } = await client.from("brokerage_settings").select("brokerage_id, settings")
  if (settingsError) return { ok: false, error: `brokerage_settings read refused: ${settingsError.message ?? "refused"}`, cleared }
  const tenantWindows: Record<string, number> = {}
  for (const r of (settingsRows ?? []) as Array<{ brokerage_id?: string | null; settings?: unknown }>) {
    const privacy = r.settings && typeof r.settings === "object" ? (r.settings as Record<string, unknown>).privacy : null
    const requested = privacy && typeof privacy === "object" ? (privacy as Record<string, unknown>).tracking_identifier_retention_days : undefined
    if (r.brokerage_id && requested !== undefined && requested !== null) tenantWindows[r.brokerage_id] = trackingRetentionDays(requested)
  }
  const custom = Object.keys(tenantWindows)
  const cutoff = (days: number) => new Date(nowMs - days * 86_400_000).toISOString()
  const defaultDays = TRACKING_RAW_IDENTIFIER_RETENTION.defaultDays

  // 2 · clear, per table / identifier column / window. A window always ends after the effective day starts binding.
  for (const t of TRACKING_IDENTIFIER_TABLES) {
    for (const col of t.columns) {
      const key = `${t.table}.${col}`
      cleared[key] = 0
      // THE LEGAL-HOLD LIST IS AN INVARIANT, NOT A COMMENT: a table or column listed as consent / legal evidence is never cleared
      // here. Nothing in TRACKING_IDENTIFIER_TABLES overlaps it today; if an edit ever made one overlap, the sweep refuses rather
      // than null a held identifier.
      if ((TRACKING_RETENTION_LEGAL_HOLD as readonly string[]).includes(t.table) || (TRACKING_RETENTION_LEGAL_HOLD as readonly string[]).includes(key)) {
        return { ok: false, error: `${key} is on the legal-hold list — it is never swept`, cleared }
      }
      // NOT IN never matches a NULL brokerage_id in Postgres, so a row with no tenant gets its own default-window pass.
      const passes: Array<{ label: string; days: number; scope: (q: any) => any }> = custom.length === 0
        ? [{ label: "default", days: defaultDays, scope: (q) => q }]
        : [
            { label: "default", days: defaultDays, scope: (q) => q.not("brokerage_id", "in", `(${custom.join(",")})`) },
            { label: "no tenant", days: defaultDays, scope: (q) => q.is("brokerage_id", null) },
            ...custom.map((b) => ({ label: b, days: tenantWindows[b], scope: (q: any) => q.eq("brokerage_id", b) })),
          ]
      for (const p of passes) {
        const before = cutoff(p.days)
        if (before <= TRACKING_RETENTION_EFFECTIVE_AT) continue
        const { data, error } = await p.scope(
          client.from(t.table).update({ [col]: null }).not(col, "is", null).gte(t.at, TRACKING_RETENTION_EFFECTIVE_AT).lt(t.at, before),
        ).select("id")
        if (error) return { ok: false, error: `${key} clear refused (${p.label} window): ${error.message ?? "refused"}`, cleared }
        cleared[key] += ((data ?? []) as unknown[]).length
      }
      // 3 · the legacy rows — counted, never touched (Q17).
      const { data: legacy, error: legacyError } = await client.from(t.table).select("id").not(col, "is", null).lt(t.at, TRACKING_RETENTION_EFFECTIVE_AT).limit(LEGACY_COUNT_CAP)
      if (legacyError) return { ok: false, error: `${key} legacy count refused: ${legacyError.message ?? "refused"}`, cleared }
      const n = ((legacy ?? []) as unknown[]).length
      if (n > 0) legacyHeld[key] = { atLeast: n, capped: n >= LEGACY_COUNT_CAP, purpose: t.purpose }
    }
  }
  return { ok: true, effectiveAt: TRACKING_RETENTION_EFFECTIVE_AT, defaultDays, tenantWindows, cleared, legacyHeld }
}

/** RIGHT TO DELETE — deletes exactly the subject's visitor rows; children first; any refusal stops it (fail closed). */
export async function eraseVisitorDataForSubject(client: Client, input: VisitorSubjectInput): Promise<VisitorErasureResult> {
  const found = await subjectVisitorData(client, input)
  if (!found.ok) return found
  const deleted = Object.fromEntries(TABLES.map((t) => [t, 0])) as Record<VisitorTable, number>
  for (const table of ["site_activity", "external_behavior", "person_identity_evidence", "behavioral_signals", "website_visitors", "person_identities", "newsletter_subscribers"] as VisitorTable[]) {
    const ids = found.rows[table].map((r) => r.id)
    if (ids.length === 0) continue
    const { data, error } = await client.from(table).delete().eq("brokerage_id", input.brokerageId).in("id", ids).select("id")
    if (error) return { ok: false, error: `${table} delete refused: ${error.message ?? "refused"}` }
    deleted[table] = ((data ?? []) as unknown[]).length
  }
  return { ok: true, deleted }
}
