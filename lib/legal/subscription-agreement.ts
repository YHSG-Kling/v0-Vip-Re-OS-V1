/**
 * lib/legal/subscription-agreement.ts — THE SUBSCRIPTION AGREEMENT ACCEPTANCE RULES (wave 151, lane 151A)
 * ─────────────────────────────────────────────────────────────────────────────
 * The survivor is m481: platform staff AUTHOR `platform_contract_templates`, the tenant ACCEPTS one into
 * `tenant_contract_signatures` (the in-app record IS the signature — no e-sign provider, nothing simulated). Audited at
 * b2c93720 the rail was missing five things the owner's acceptance ruling names, and this module holds exactly those:
 *
 *   1. AUTHORITATIVE SIGNATORY — "corporate subscriber signer ≠ any arbitrary seat user". The sign door admitted every
 *      resolveTenantAdmin seat (team_lead and compliance_officer included). The corporate signer is the seat that may
 *      obligate the brokerage's books: lib/auth/resolve-user-role.ts resolveBrokerageFinanceAdmin (user_type OR a
 *      tenant-pinned grant OR the principal lead of a team / solo subscription — m526), the SAME predicate the live
 *      public.is_brokerage_finance_admin() applies, so app and RLS agree (m959 re-pins the INSERT policy to it). In a
 *      brokerage with several locations the signer must also hold the organization's aggregated view (a tenant
 *      leadership grant — lib/kernel/resolve-user-office.ts resolveViewerHierarchy, C34): an office head signs for no one
 *      but their office. No new roster, no new role: two existing predicates composed, in this one place.
 *   2. VERSION + CONTENT HASH — sha256 of the normalized text (or the stored document's bytes), recorded on the template
 *      and copied onto the acceptance so "what was accepted" is provable byte for byte, not by an integer alone.
 *   3. AFFIRMATIVE ACCEPTANCE WITH EVIDENCE — who (session user + typed name + title + the authority basis), when, from
 *      where (ip / user agent), of which version/hash, for which legal entity (the brokerage row's name / DBA / license).
 *   4. IMMUTABLE HISTORICAL COPY — the accepted text (or the document path + hash) travels onto the acceptance row; m959
 *      makes the row append-only (trigger), and a body revision of an active / approved / accepted template is a NEW
 *      template row (`supersedes_template_id`) — the text a tenant accepted is never edited underneath them.
 *   5. RETRIEVABLE DOWNLOAD + RE-ACCEPTANCE — the copy is served back with its integrity re-checked (a copy whose hash no
 *      longer matches is refused, never handed out as the contract); a new active version leaves the tenant awaiting
 *      acceptance again, and the signers of the superseded version are told.
 *
 * DRAFTS ARE NEVER ACCEPTED. Lane 151A2 writes the legal text under docs/legal/** carrying the banner
 * `DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE`; this module reads a document's `Version:` /
 * `Status:` header and the banner, and a template whose body carries the banner or whose approval_status is not
 * 'approved' cannot be activated (code here; the m959 CHECK `platform_contract_templates_active_is_approved` at the DB).
 * Approval is a RECORD of the owner's decision (who, when, the reference) — never an inference by this code.
 *
 * SEPARATION (owner): the tenant SaaS contract (this) ≠ a Contact's marketing consent (lib/compliance consent rails) ≠
 * a listing / purchase / referral agreement (lib/kernel/document-compliance-audit.ts family). Nothing here reads those.
 *
 * CLIENTS: the tenant half takes the CALLER's authed client (RLS stays the second gate, as m481 designed); the platform
 * half takes the service client the superadmin door already holds. This module constructs no client of its own.
 */
import { createHash } from "node:crypto"
import { resolveTenantAdmin, resolveBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"
import { resolveViewerHierarchy } from "@/lib/kernel/resolve-user-office"
import { PLATFORM_CONTROLLER_NAME, controllerStatementKey } from "@/lib/kernel/compliance/consent-component"

type Client = any // eslint-disable-line @typescript-eslint/no-explicit-any -- the authed or service supabase client the caller holds

/** The banner every draft under docs/legal/** carries (lane 151A2 writes it; this is the ONE spelling the code reads). */
export const DRAFT_BANNER = "DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE"
/** ONE vocabulary for platform_contract_templates.approval_status (m959 CHECK platform_contract_templates_approval_status_check). */
export const AGREEMENT_APPROVAL_STATUSES = ["draft", "approved"] as const
export type AgreementApprovalStatus = (typeof AGREEMENT_APPROVAL_STATUSES)[number]
/** The execution method the in-app record carries (m481's spelling, unchanged). */
const ACCEPTANCE_METHOD = "in_app_click_to_sign"

// ── text identity ────────────────────────────────────────────────────────────────────────────────────────────────

/** Line endings and trailing whitespace are not contract terms: the hash is over this normal form. */
function normalizeAgreementText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/[ \t]+$/gm, "").trim()
}

/** sha256 (hex) of the normalized agreement text — the version's content identity. */
export function agreementContentHash(text: string): string {
  return createHash("sha256").update(normalizeAgreementText(text), "utf8").digest("hex")
}

/** sha256 (hex) of a stored document's bytes (the storage-path arm). */
export function agreementBytesHash(bytes: ArrayBuffer | Uint8Array): string {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  return createHash("sha256").update(buf).digest("hex")
}

// Tolerates an em dash, an en dash or a hyphen, any spacing, any case: the banner is read, not matched byte-for-byte.
const DRAFT_RE = /DRAFT\s*[—–-]+\s*OWNER\s+AND\s+QUALIFIED\s+LEGAL\s+COUNSEL\s+REVIEW\s*[—–-]+\s*NOT\s+APPROVED\s+FOR\s+USE/i

/** Does this text carry the draft banner anywhere? A draft is never the version a tenant accepts. */
export function isDraftMarked(text: string | null | undefined): boolean {
  return !!text && DRAFT_RE.test(text.replace(/\s+/g, " "))
}

interface LegalDocumentHeader {
  title: string | null
  /** The document's own `Version:` line (lane 151A2's header contract), or null when it carries none. */
  version: string | null
  /** The document's own `Status:` line, or null. */
  status: string | null
  /** The banner is present (anywhere in the text). */
  draft: boolean
}

/** Read the version / status header of a docs/legal/** document (tolerant of markdown emphasis, blockquotes and tables). */
function parseLegalDocumentHeader(markdown: string): LegalDocumentHeader {
  // `Version: 1.0.0`, `**Version:** 1.0.0`, `> Version: 1.0.0` and the table form `| **Version:** | 1.0.0 |` all read the same.
  const field = (name: string): string | null => {
    const re = new RegExp(`^[>*_\\-|\\s]*\\**\\s*${name}\\s*\\**\\s*[:：]\\s*\\**\\s*(?:\\|\\s*)?\\**\\s*([^|\\n]+?)\\s*\\**\\s*(?:\\|.*)?$`, "im")
    const m = re.exec(markdown)
    const v = m ? m[1].replace(/^\*+|\*+$/g, "").trim() : ""
    return v || null
  }
  const title = /^#\s+(.+?)\s*$/m.exec(markdown)?.[1]?.trim() ?? null
  return { title, version: field("version"), status: field("status"), draft: isDraftMarked(markdown) }
}

// ── blanks (clearance memo string B-22) ───────────────────────────────────────────────────────────────────────────
//
// BLANKS NEVER BIND (owner, 2026-12-30 "clear the counsel wording"; review of d415cee67, P0). A text that still holds a blank
// the owner must fill — `[[NAME]]` is the set's one blank form; `{{NAME}}`, a run of underscores, `[TBD]`, `[TODO]` and
// `[INSERT …]` are refused too, so no other spelling slips through — can be neither recorded approved nor bind anyone. The ONLY
// fields a text may carry unfilled are the ones a brokerage, or the product at run time, fills for each reader, and only in the
// one document that declares them (memo part C): the consumer privacy notice template each brokerage adopts, and the brokerage
// and the topic each calling and texting consent form names. Anywhere else the same name is an open blank like any other.
const BLANK_RE = /\[\[\s*([^\[\]\n]{1,80}?)\s*\]\]|\{\{\s*([^{}\n]{1,80}?)\s*\}\}|_{4,}|\[(?:TBD|TODO|TBC|INSERT[^\]\n]{0,60})\]/g
// The keys are document keys, written as the strings they are (as PLATFORM_LEGAL_DOCUMENT_ROLES names them below): this module
// names a consent DOCUMENT by its key and never a consent identifier of its own (wave151 canary 8, SEPARATION above).
//
// OWNER RULING (2026-12-31, legal r3b): "for the billing/subsciption etc. agreements, should fill in the blanks by using the
// ifnormation based on the account or intake form." So each document also declares the fields the product fills from a RECORD —
// the subscriber's (its account, its signup intake, the moment it accepts) or the platform operator's (one value for every tenant).
// What a field is filled from is LEGAL_FIELD_GROUP below. A BUSINESS TERM (the owner's choice: caps, law, forum, refunds, notice
// periods, audit scope) is never declared, so it stays an open blank and nothing that holds one binds anyone.
export const LEGAL_RUN_TIME_FIELDS: Readonly<Record<string, readonly string[]>> = {
  "platform_terms": ["EFFECTIVE_DATE", "PLATFORM_LEGAL_ENTITY", "PLATFORM_ENTITY_TYPE_AND_STATE", "PLATFORM_NOTICE_ADDRESS", "PLATFORM_NOTICE_EMAIL", "GOVERNING_LAW", "VENUE", "FEDERAL_VENUE"],
  "subscription_agreement": ["EFFECTIVE_DATE", "PLATFORM_NOTICE_EMAIL"],
  "platform_privacy_notice": ["EFFECTIVE_DATE", "AI_VENDOR_RETENTION_TERMS", "PRIVACY_CONTACT_EMAIL", "PLATFORM_NOTICE_ADDRESS"],
  "consumer_privacy_notice": ["EFFECTIVE_DATE", "BROKERAGE_LEGAL_NAME", "BROKERAGE_ADDRESS", "BROKERAGE_PRIVACY_EMAIL", "BROKERAGE_RETENTION_SCHEDULE", "BROKERAGE_SALE_OR_SHARE_STATEMENT", "RESPONSE_DAYS"],
  "cookie_notice": ["EFFECTIVE_DATE", "COOKIE_INVENTORY"],
  "data_processing_addendum": ["EFFECTIVE_DATE", "HOSTING_REGION", "SECURITY_CONTACT_EMAIL"],
  "ai_voice_likeness_rules": ["EFFECTIVE_DATE"],
  "acceptable_use_policy": ["EFFECTIVE_DATE", "ABUSE_CONTACT_EMAIL", "COPYRIGHT_AGENT"],
  "calling_texting_consent_terms": ["EFFECTIVE_DATE", "BROKERAGE_LEGAL_NAME", "CONSENT_PURPOSES"],
  "fair_housing_statement": ["EFFECTIVE_DATE", "FAIR_HOUSING_CONTACT_EMAIL"],
  "estimate_disclaimers": ["EFFECTIVE_DATE"],
  "electronic_records_consent": ["EFFECTIVE_DATE", "PLATFORM_NOTICE_EMAIL"],
}

/** WHO FILLS EACH RUN-TIME FIELD. `subscriber`: filled for each reader from that tenant's own record (its brokerage row, read by the
 *  tenant the SESSION proves) or its signup intake, and EFFECTIVE_DATE from the moment of acceptance. `platform`: one value for
 *  every tenant, from the platform company's legal record (platform_settings.legal_record — legal r4: never the marketing brand
 *  kit; lib/platform/platform-legal-record.ts) or a figure the law fixes. A
 *  `platform` field with no value on record keeps the document from binding anyone; a `subscriber` field with no value refuses that
 *  person's acceptance and names the field. No model writes a value: every value is a deterministic lookup. */
const LEGAL_FIELD_GROUP: Readonly<Record<string, "subscriber" | "platform">> = {
  EFFECTIVE_DATE: "subscriber", BROKERAGE_LEGAL_NAME: "subscriber", BROKERAGE_ADDRESS: "subscriber", BROKERAGE_PRIVACY_EMAIL: "subscriber",
  BROKERAGE_RETENTION_SCHEDULE: "subscriber", BROKERAGE_SALE_OR_SHARE_STATEMENT: "subscriber", CONSENT_PURPOSES: "subscriber",
  PLATFORM_LEGAL_ENTITY: "platform", PLATFORM_ENTITY_TYPE_AND_STATE: "platform", PLATFORM_NOTICE_ADDRESS: "platform", PLATFORM_NOTICE_EMAIL: "platform",
  PRIVACY_CONTACT_EMAIL: "platform", SECURITY_CONTACT_EMAIL: "platform", ABUSE_CONTACT_EMAIL: "platform", FAIR_HOUSING_CONTACT_EMAIL: "platform",
  COPYRIGHT_AGENT: "platform", HOSTING_REGION: "platform", COOKIE_INVENTORY: "platform", AI_VENDOR_RETENTION_TERMS: "platform", RESPONSE_DAYS: "platform",
  // Legal r3c (owner approved 2026-12-31, "Approve the terms"): the governing law is the platform company's state of organization
  // and the courts and the arbitration seat its main-office county — read from the platform's settings record, never typed in.
  GOVERNING_LAW: "platform", VENUE: "platform", FEDERAL_VENUE: "platform",
}

/** One filled field: the form-fill engine's shape (lib/workflow/intake/form-fill-engine.ts FilledField — value, confidence and the
 *  source field, its audit trail). A legal value is always a record lookup, so its confidence is "high". */
export type LegalFieldValue = import("@/lib/workflow/intake/form-fill-engine").FilledField
export interface LegalFill { text: string; sha256: string; fields: LegalFieldValue[]; missing: Array<{ fieldName: string; group: "subscriber" | "platform" }> }

/** A record's value as text — or null when there is none: empty, or itself a blank in any form the product refuses (a value that
 *  is a blank fills nothing; it is never stripped into a word that reads like a value). */
const fieldValueText = (v: LegalFieldValue | null | undefined): string | null => {
  const raw = typeof v?.value === "string" ? v.value : ""
  if (new RegExp(BLANK_RE.source).test(raw) || /\[\[|\]\]|\{\{|\}\}/.test(raw)) return null
  const t = raw.replace(/\s+/g, " ").trim()
  return t ? t.slice(0, 500) : null
}

/** PURE — FILL A TEXT'S RUN-TIME FIELDS for one reader. Only the fields its document declares (LEGAL_RUN_TIME_FIELDS) are filled,
 *  each from the value given for it; a declared field with no value is listed in `missing` and left in place. A business term is
 *  never filled, whatever value is passed for it: it stays an open blank (openLegalBlanks) and nothing holding it binds. `sha256`
 *  is the fingerprint of the exact filled text (agreementContentHash), the text the person is shown and accepts.
 *
 *  Production callers: the acceptance door (app/actions/public/tos-acceptance.ts recordTosAcceptanceAction) and the legal page
 *  (app/legal/page.tsx). */
export function fillLegalRunTimeFields(text: string, documentKey: string | null | undefined, values: Readonly<Record<string, LegalFieldValue | null | undefined>>): LegalFill {
  const declared = new Set(documentKey ? LEGAL_RUN_TIME_FIELDS[documentKey] ?? [] : [])
  const fields: LegalFieldValue[] = [], missing: LegalFill["missing"] = []
  const filled = text.replace(/\[\[\s*([A-Z0-9_]{1,80})\s*\]\]/g, (whole, name: string) => {
    if (!declared.has(name)) return whole
    const v = fieldValueText(values[name])
    if (v === null) { if (!missing.some((m) => m.fieldName === name)) missing.push({ fieldName: name, group: LEGAL_FIELD_GROUP[name] ?? "platform" }); return whole }
    if (!fields.some((f) => f.fieldName === name)) fields.push({ fieldName: name, value: v, confidence: "high", sourceField: values[name]?.sourceField ?? null })
    return v
  })
  return { text: filled, sha256: agreementContentHash(filled), fields, missing }
}

/** PURE — WAS THIS AGREEMENT SIGNED UNDER ANOTHER LEGAL NAME? The signed snapshot keeps the legal entity it bound
 *  (signatory.legal_entity.name, written once and never rewritten); when the brokerage's record now names another, the agreement is
 *  put to the brokerage again. No name on either side → no claim of a change. Production callers:
 *  app/actions/admin/subscription-agreement.ts (Billing) and app/actions/public/tos-acceptance.ts (the re-acceptance banner). */
export function signedLegalNameChanged(signatory: unknown, currentName: string | null | undefined): { signedAs: string; now: string } | null {
  const entity = (signatory && typeof signatory === "object" ? (signatory as { legal_entity?: unknown }).legal_entity : null) as { name?: unknown } | null
  const signedAs = typeof entity?.name === "string" ? entity.name.trim() : ""
  const now = typeof currentName === "string" ? currentName.trim() : ""
  if (!signedAs || !now) return null
  return signedAs.replace(/\s+/g, " ").toLowerCase() === now.replace(/\s+/g, " ").toLowerCase() ? null : { signedAs, now }
}

/** PURE — what a fill still needs, in words: each field, and where it is kept (the brokerage's own record, or the platform's). */
export function legalFieldsMissingSentence(missing: LegalFill["missing"]): string {
  const say = (g: "subscriber" | "platform") => missing.filter((m) => m.group === g).map((m) => m.fieldName.toLowerCase().replace(/_/g, " "))
  const mine = say("subscriber"), platform = say("platform")
  return [
    mine.length ? `Your brokerage's record does not hold its ${mine.join(", ")} — add ${mine.length === 1 ? "it" : "them"} and sign again.` : "",
    platform.length ? `The platform operator's record does not hold its ${platform.join(", ")} yet — this cannot be signed until it does.` : "",
    "Nothing was signed.",
  ].filter(Boolean).join(" ")
}

/** The declared PLATFORM fields a text still needs and the record does not hold (pure). */
function platformFieldsMissing(text: string, documentKey: string | null | undefined, platform: Readonly<Record<string, LegalFieldValue | null | undefined>> | null | undefined): string[] {
  const declared = new Set(documentKey ? LEGAL_RUN_TIME_FIELDS[documentKey] ?? [] : [])
  const out: string[] = []
  for (const m of text.matchAll(/\[\[\s*([A-Z0-9_]{1,80})\s*\]\]/g)) {
    const name = m[1]
    if (declared.has(name) && LEGAL_FIELD_GROUP[name] === "platform" && fieldValueText(platform?.[name]) === null && !out.includes(name)) out.push(name)
  }
  return out
}

/** PURE — THE SUBSCRIBER'S VALUES, in the ruling's order of sources: the brokerage record (read by the tenant the SESSION proves,
 *  never a body field), then the signup intake the person typed, and the moment of acceptance for EFFECTIVE_DATE. A field no source
 *  holds is simply absent (the fill lists it missing — never guessed). Production caller: app/actions/public/tos-acceptance.ts. */
export function subscriberLegalFieldValues(input: {
  acceptedAt: Date
  brokerage?: { name?: string | null; address?: string | null; address_line2?: string | null; city?: string | null; state?: string | null; zip?: string | null; email?: string | null } | null
  intake?: { brokerageName?: string | null } | null
}): Record<string, LegalFieldValue> {
  const out: Record<string, LegalFieldValue> = {}
  const put = (fieldName: string, value: string | null | undefined, sourceField: string) => { const v = typeof value === "string" ? value.trim() : ""; if (v && !out[fieldName]) out[fieldName] = { fieldName, value: v, confidence: "high", sourceField } }
  if (Number.isFinite(input.acceptedAt.getTime())) put("EFFECTIVE_DATE", input.acceptedAt.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }), "the moment of acceptance (UTC date)")
  const b = input.brokerage
  put("BROKERAGE_LEGAL_NAME", b?.name, "brokerages.name")
  put("BROKERAGE_LEGAL_NAME", input.intake?.brokerageName, "signup intake: brokerage name")
  if (b?.address?.trim() && b.city?.trim() && b.state?.trim() && b.zip?.trim()) put("BROKERAGE_ADDRESS", [b.address, b.address_line2, `${b.city}, ${b.state} ${b.zip}`].map((x) => (x ?? "").trim()).filter(Boolean).join(", "), "brokerages.address, address_line2, city, state, zip")
  put("BROKERAGE_PRIVACY_EMAIL", b?.email, "brokerages.email")
  return out
}

/** PURE — the governing law and the forum from the platform legal record (legal r3c/r3e; the record is its own since r4): the law
 *  of the state the company is organized in, the state courts and arbitration seat of its main-office county in that state, and the
 *  federal court as the record names it (never derived from the county here). A county without its state names no forum; nothing
 *  on file → no value (an open blank, so the terms bind no one). Production caller: loadPlatformLegalFieldValues. */
function platformForumValues(record: Pick<import("@/lib/platform/platform-legal-record").PlatformLegalRecord, "stateOfOrganization" | "mainOfficeCounty" | "federalDistrictCourt">): Record<string, LegalFieldValue> {
  const out: Record<string, LegalFieldValue> = {}
  const state = record.stateOfOrganization?.trim(), county = record.mainOfficeCounty?.trim()
  const lawOf = state === "District of Columbia" ? "the District of Columbia" : `the State of ${state}`
  if (state) out.GOVERNING_LAW = { fieldName: "GOVERNING_LAW", value: lawOf, confidence: "high", sourceField: "platform_settings.legal_record.stateOfOrganization" }
  if (state && county) out.VENUE = { fieldName: "VENUE", value: `${/county$/i.test(county) ? county : `${county} County`}, ${state}`, confidence: "high", sourceField: "platform_settings.legal_record.mainOfficeCounty and stateOfOrganization" }
  const court = record.federalDistrictCourt?.trim()
  if (court) out.FEDERAL_VENUE = { fieldName: "FEDERAL_VENUE", value: court, confidence: "high", sourceField: "platform_settings.legal_record.federalDistrictCourt" }
  return out
}

/** The platform company's values: its legal record (platform_settings.legal_record — the registered name, the entity type and
 *  state, the notice address and email, and the forum; written only by a superadmin, never by the marketing brand door) and the
 *  response period the law fixes. A field with no record is absent, so a document naming it does not bind (platformFieldsMissing).
 *  A refused read — the record's column not yet added (m1612), or any refusal — holds only the statutory figure (fail closed).
 *  Production callers: the document-state reader below in this file, approveSubscriptionTemplate, and
 *  lib/storage/platform-contract-document.ts (the tenant sign lane's platform read). */
export async function loadPlatformLegalFieldValues(svc: Client): Promise<Record<string, LegalFieldValue>> {
  // 45 days: Cal. Civ. Code § 1798.130(a)(2)(A) (not re-read this round) — the common national ceiling, and the due date the
  // product's own request queue sets (app/actions/privacy/data-subject-requests.ts, the 45-day clock).
  const out: Record<string, LegalFieldValue> = { RESPONSE_DAYS: { fieldName: "RESPONSE_DAYS", value: "45", confidence: "high", sourceField: "statute: Cal. Civ. Code § 1798.130(a)(2)(A), the 45-day request clock" } }
  try {
    const { loadPlatformLegalRecord } = await import("@/lib/platform/platform-legal-record")
    const read = await loadPlatformLegalRecord(svc)
    if (!read.ok) return out
    const r = read.record
    const put = (fieldName: string, value: string | null, key: string) => { if (value) out[fieldName] = { fieldName, value, confidence: "high", sourceField: `platform_settings.legal_record.${key}` } }
    put("PLATFORM_LEGAL_ENTITY", r.legalEntityName, "legalEntityName")
    put("PLATFORM_ENTITY_TYPE_AND_STATE", r.entityTypeAndState, "entityTypeAndState")
    put("PLATFORM_NOTICE_ADDRESS", r.noticeAddress, "noticeAddress")
    put("PLATFORM_NOTICE_EMAIL", r.noticeEmail, "noticeEmail")
    Object.assign(out, platformForumValues(r))
  } catch { /* the statutory figure alone */ }
  return out
}

/** PURE — THE FINGERPRINT AN APPROVAL BINDS (legal r4, P1). The text filled with the PLATFORM's values only (every subscriber field
 *  left as its blank, filled later per reader and bound in that reader's own receipt). An approval records it; a later change of
 *  any platform value the text names makes another fingerprint, so the approval no longer matches and the version binds no one
 *  until the owner approves it again. The same value written again makes the same fingerprint. */
function platformValuesFingerprint(text: string, documentKey: string | null | undefined, values: Readonly<Record<string, LegalFieldValue | null | undefined>> | null | undefined): string {
  const platformOnly: Record<string, LegalFieldValue | null | undefined> = {}
  for (const [k, v] of Object.entries(values ?? {})) if (LEGAL_FIELD_GROUP[k] === "platform") platformOnly[k] = v
  return fillLegalRunTimeFields(text, documentKey, platformOnly).sha256
}

/** PURE — does this approval still match the platform's values? null when it does; else the sentence that says why the version
 *  binds no one and cannot be accepted. An approval that records no fingerprint (made before the record existed, or its column not
 *  yet added — m1612) never matches (fail closed). Production callers: legalDocumentBinding and buildAcceptanceRow in this file and
 *  the tenant agreement view (app/actions/admin/subscription-agreement.ts). */
export function approvedPlatformValuesRefusal(text: string, documentKey: string | null | undefined, approvedFingerprint: string | null | undefined, values: Readonly<Record<string, LegalFieldValue | null | undefined>> | null | undefined): string | null {
  if (typeof approvedFingerprint !== "string" || !/^[0-9a-f]{64}$/.test(approvedFingerprint)) return "The approval of this version does not record the platform company's values it was approved with, so it does not bind anyone and cannot be accepted until the owner approves it again."
  if (approvedFingerprint !== platformValuesFingerprint(text, documentKey, values)) return "The platform company's legal record has changed since this version was approved, so it does not bind anyone and cannot be accepted until the owner approves it again."
  return null
}

/** The fingerprint the approval of one template recorded — read on its own, so a column not yet added (m1612) reads as none
 *  recorded (the version then cannot be accepted) instead of failing the whole read. Production caller: the tenant agreement view
 *  and sign door (app/actions/admin/subscription-agreement.ts). */
export async function readApprovedPlatformFingerprint(client: Client, templateId: string): Promise<string | null> {
  try {
    const { data, error } = await client.from("platform_contract_templates").select("platform_values_sha256").eq("id", templateId).maybeSingle()
    // Read and said, never swallowed: the version then binds no one, and the reason is in the server log (m1612 adds the column).
    if (error) { console.warn(`[legal] the approval's platform fingerprint could not be read (template ${templateId}): ${error.message}`); return null }
    const v = (data as { platform_values_sha256?: unknown } | null)?.platform_values_sha256
    return typeof v === "string" ? v : null
  } catch { return null }
}

/** PURE: every blank still open in this text, by name, in first-seen order. `documentKey` admits that document's own run-time
 *  fields (LEGAL_RUN_TIME_FIELDS); without it every blank counts.
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives it on the set, on a planted blank and on every other blank form; the production
 *  callers are templateApprovalRefusal and legalDocumentBinding in this file, and the generator's per-document report. */
export function openLegalBlanks(text: string | null | undefined, documentKey?: string | null): string[] {
  const runTime = new Set(documentKey ? LEGAL_RUN_TIME_FIELDS[documentKey] ?? [] : [])
  const out: string[] = []
  for (const m of (text ?? "").matchAll(BLANK_RE)) {
    const name = (m[1] ?? m[2] ?? m[0]).trim()
    if (runTime.has(name) || out.includes(name)) continue
    out.push(name)
  }
  return out
}

const blanksSentence = (blanks: readonly string[]) =>
  `This text still has blanks to fill (${blanks.join(", ")}), so it cannot be approved, activated or bind anyone.`

// ── template lifecycle rules (pure) ───────────────────────────────────────────────────────────────────────────────

export interface AgreementTemplateFacts {
  approval_status?: string | null
  body_text?: string | null
  body_storage_path?: string | null
  content_sha256?: string | null
  /** The approval type of the row. Absent → every blank refuses (the stricter rule a row without a type keeps). */
  contract_type?: string | null
}

/** Why this template cannot be recorded as APPROVED — null when it can. Approval is the owner's act; this only admits it. */
function templateApprovalRefusal(t: AgreementTemplateFacts): string | null {
  if (!t.body_text?.trim() && !t.body_storage_path) return "This agreement has no body — there is nothing to approve."
  // Legal r3 (P3): a version stored only as a file was never read here — no banner and no blank could be found in it, so it passed.
  // Fail closed: it cannot be approved, activated or bind anyone until its words are saved with it, where the rules below read them.
  if (!t.body_text?.trim()) return "This version is stored only as a file, so its words cannot be checked for a draft banner or blanks. It cannot be approved, activated or bind anyone until its text is saved with it."
  if (isDraftMarked(t.body_text)) return `This text still carries the draft banner ("${DRAFT_BANNER}") — a draft cannot be recorded as approved. Remove the banner only when the owner has approved the text.`
  // B-22: every blank refuses, each one named — RULE MOVED BY THE OWNER (2026-12-31, "fill in the blanks by using the information
  // based on the account or intake form"): except a field the document it approves declares filled from a record
  // (LEGAL_RUN_TIME_FIELDS). Such a field is never signed blank: the sign door fills it (fillLegalRunTimeFields) or refuses, and
  // legalDocumentBinding keeps a platform field with no record from binding. A business term is never declared, so it still refuses.
  const blanks = openLegalBlanks(t.body_text, t.contract_type ? APPROVAL_TYPE_DOCUMENT[t.contract_type] ?? null : null)
  if (blanks.length) return blanksSentence(blanks)
  if (!t.content_sha256) return "This version has no content hash — save it again so the approved text can be proven."
  return null
}

/** The document of the published set each approval type approves (PLATFORM_LEGAL_DOCUMENT_ROLES below, read the other way). */
const APPROVAL_TYPE_DOCUMENT: Readonly<Record<string, string>> = { subscription_agreement: "subscription_agreement", privacy_notice: "platform_privacy_notice" }

/**
 * PURE — AN APPROVAL CANNOT BIND A PROMISE THE PRODUCT DOES NOT KEEP (review of d415cee67, P1). A template of a type that approves
 * a document of the published set, carrying that document's current version label or text fingerprint, IS that document: it is
 * refused while it is not the exact published text, and while the document's clause map records any promise as not kept — each
 * open promise named with the clearance memo string that keeps it. A text of no published version (an older agreement under its
 * own label) has no clause map here and is governed by the text rules above alone. Null = nothing refuses it here.
 *
 * @proofSeam scripts/wave159-l-guard.ts drives it on the set's own texts (open promises → refused, named), on a planted text under
 * the published label, and on an unrelated label; the production callers are approveSubscriptionTemplate and
 * activateSubscriptionTemplate below, through templatePromiseRefusal.
 */
export function templatePromiseRefusalIn(
  texts: ReadonlyArray<Pick<PlatformLegalTextFacts, "key" | "versionLabel" | "sha256" | "openPromises">>,
  t: { contract_type?: string | null; version_label?: string | null; content_sha256?: string | null },
): string | null {
  const key = APPROVAL_TYPE_DOCUMENT[String(t.contract_type ?? "subscription_agreement")]
  const doc = key ? texts.find((x) => x.key === key) : undefined
  if (!doc || (t.version_label !== doc.versionLabel && t.content_sha256 !== doc.sha256)) return null
  if (t.content_sha256 !== doc.sha256 || t.version_label !== doc.versionLabel) return `This text is not the published text of version ${doc.versionLabel} — record the approval of exactly the published text, or publish a new version.`
  if (!Array.isArray(doc.openPromises)) return "The clause map of this version could not be read, so its approval cannot be recorded."
  return doc.openPromises.length ? `This version promises what the Service does not yet do, so its approval cannot be recorded: ${openPromiseSentences(doc.openPromises).join("; ")}.` : null
}

/** The clause-map gate against the generated set. A set that cannot be loaded refuses (fail closed). */
async function templatePromiseRefusal(t: { contract_type?: string | null; version_label?: string | null; content_sha256?: string | null }): Promise<string | null> {
  try {
    const generated = await import("@/lib/legal/platform-legal-texts.generated")
    return templatePromiseRefusalIn(generated.PLATFORM_LEGAL_TEXTS as ReadonlyArray<PlatformLegalTextFacts>, t)
  } catch (e) {
    return `The published document set could not be read, so no approval can be recorded (${String((e as Error)?.message ?? e).slice(0, 120)}).`
  }
}

/** Why this template cannot become the ACTIVE (acceptable) version — null when it can. */
export function templateActivationRefusal(t: AgreementTemplateFacts): string | null {
  const approval = templateApprovalRefusal(t)
  if (approval) return approval
  if (t.approval_status !== "approved") return "This version has not been recorded as approved by the owner — approve it first, then make it active."
  return null
}

type TemplateRevisionPlan = "in_place" | "new_version"

/**
 * May the body be edited on this row, or must the edit be a NEW version? Anything a tenant may have read as the active
 * version, anything approved, and anything accepted is immutable: its revision is a new row that supersedes it.
 */
function templateRevisionPlan(existing: { is_active: boolean; approval_status?: string | null; signature_count: number; body_text: string | null }, nextBody: string): TemplateRevisionPlan {
  if (normalizeAgreementText(existing.body_text ?? "") === normalizeAgreementText(nextBody)) return "in_place"
  if (existing.is_active || existing.approval_status === "approved" || existing.signature_count > 0) return "new_version"
  return "in_place"
}

// ── the signatory ────────────────────────────────────────────────────────────────────────────────────────────────

export interface SignatoryAuthority {
  authorized: boolean
  /** Why — one entry per predicate that decided it (recorded on the acceptance; shown to the human). */
  basis: string[]
  /** The sentence shown when not authorized. */
  refusal: string | null
  /** The tenant runs several locations (the leadership-grant rule applied). */
  multiLocation: boolean
}
export type SignatoryAuthorityResult = { ok: true; authority: SignatoryAuthority } | { ok: false; error: string }

/**
 * May this SESSION user sign the subscription agreement FOR the brokerage on their row?
 *   floor      resolveTenantAdmin — a tenant admin at all (m481's own gate; RLS parity with is_brokerage_admin)
 *   corporate  resolveBrokerageFinanceAdmin — may keep the brokerage's books (user_type / pinned grant / team principal)
 *   scope      resolveViewerHierarchy — in a multi-location tenant, the aggregated view (tenant leadership grant)
 * Every refused read REFUSES (ok:false): a gate that cannot run does not pass (CLAUDE.md §4).
 */
export async function assessSignatoryAuthority(client: Client, userId: string, caller: { user_type?: string | null; brokerage_id?: string | null }): Promise<SignatoryAuthorityResult> {
  const tenantId = caller.brokerage_id ?? null
  if (!tenantId) return { ok: true, authority: { authorized: false, basis: [], refusal: "No brokerage on this account", multiLocation: false } }
  const floor = await resolveTenantAdmin(client, userId, caller)
  if (!floor.ok) return { ok: false, error: floor.error }
  if (!floor.isTenantAdmin) return { ok: true, authority: { authorized: false, basis: [], refusal: "Only your brokerage's admins can sign the subscription agreement", multiLocation: false } }
  const corporate = await resolveBrokerageFinanceAdmin(client, userId, caller)
  if (!corporate.ok) return { ok: false, error: corporate.error }
  if (!corporate.isFinanceAdmin) {
    return { ok: true, authority: { authorized: false, basis: [`tenant admin via ${floor.via}`], multiLocation: false,
      refusal: "Signing binds the brokerage to its subscription and its invoices. Only a seat that may keep the brokerage's books can sign for it — a broker, broker owner, brokerage admin or admin, or the principal lead of a team or solo subscription. A compliance officer, or a team lead inside a brokerage, cannot sign for the brokerage; ask one of them to." } }
  }
  // SEVERAL LOCATIONS → the organization's leadership grant (C34). A single-office tenant is bound by the books predicate
  // alone (which honors the grant-only admin — the ruling's second seat — that the hierarchy's user_type roster rule does
  // not read). The office count is read here, by id, so the rule is applied to the tenant's SHAPE, never to its name.
  const { data: offices, error: offErr } = await client.from("locations").select("id, status").eq("brokerage_id", tenantId)
  if (offErr) return { ok: false, error: `Your brokerage's offices could not be read (${offErr.message}) — signing is held until they can.` }
  const activeOffices = ((offices ?? []) as Array<{ status?: string | null }>).filter((o) => (o.status ?? "active") === "active").length
  const hierarchy = await resolveViewerHierarchy(client, { userId, brokerageId: tenantId })
  if (!hierarchy.ok) return { ok: false, error: `Your scope in the brokerage could not be read (${hierarchy.error}) — signing is held until it can.` }
  const multiLocation = hierarchy.tier === "multi_location" || activeOffices >= 2
  const basis = [`tenant admin via ${floor.via}`, `books via ${corporate.via}`, `hierarchy ${hierarchy.scope.kind}${hierarchy.scope.aggregate ? " (every office)" : ""}`, ...hierarchy.scope.basis]
  if (multiLocation && !hierarchy.scope.aggregate) {
    return { ok: true, authority: { authorized: false, basis, multiLocation,
      refusal: "In a brokerage with several locations only the organization's leadership signs for it — an office head or team lead signs for no one but their own office or team. Ask the brokerage's leadership to sign." } }
  }
  return { ok: true, authority: { authorized: true, basis, refusal: null, multiLocation } }
}

// ── the acceptance row ───────────────────────────────────────────────────────────────────────────────────────────

export interface AcceptanceTemplate {
  id: string
  version: number
  version_label?: string | null
  content_sha256?: string | null
  approval_status?: string | null
  body_text: string | null
  body_storage_path: string | null
  is_active: boolean
  /** The approval type (legal r3b): which document's run-time fields fill it. Absent → every blank refuses (the stricter rule). */
  contract_type?: string | null
  /** Legal r4 (P1): the platform fingerprint its approval recorded (readApprovedPlatformFingerprint). Absent → it cannot be accepted. */
  platform_values_sha256?: string | null
}

/** Why this template cannot be ACCEPTED right now — null when it can. */
export function acceptanceRefusal(t: AcceptanceTemplate | null | undefined): string | null {
  if (!t || !t.is_active) return "This agreement is no longer the active version — reload and sign the current one"
  const activation = templateActivationRefusal(t)
  if (activation) return `This agreement cannot be accepted yet: ${activation}`
  return null
}

export interface AcceptanceRowInput {
  template: AcceptanceTemplate
  signedName: string
  signedTitle: string | null
  signer: { id: string; email: string | null; userType: string | null }
  authority: SignatoryAuthority
  /** The corporate subscriber as the brokerages row states it (name / DBA / license) — the legal entity bound. */
  legalEntity: { name: string | null; dba?: string | null; licenseNumber?: string | null; licenseState?: string | null } | null
  ip: string | null
  userAgent: string | null
  /** The execution method the door states for itself (the in-app record rail — never a provider). Default ACCEPTANCE_METHOD. */
  method?: typeof ACCEPTANCE_METHOD
  now?: Date
  /** Legal r3b: the values that fill the agreement's run-time fields — the session tenant's record and the platform operator's
   *  (subscriberLegalFieldValues, loadPlatformLegalFieldValues). The fill is done HERE, deterministically, never trusted from a screen. */
  fieldValues?: Readonly<Record<string, LegalFieldValue | null | undefined>> | null
  /** Legal r4 (P2.4): the brokerage's latest signature of this template, which this one follows (null for the first). Kept on the
   *  row as signature.supersedes_signature_id: m1611 allows ONE signature after each earlier one, so a name changed A → B → A is
   *  signed again each time (a new link in the chain) and two clicks of the same re-acceptance record one. */
  supersedesSignatureId?: string | null
}

/**
 * PURE: the acceptance row's EVIDENCE columns (everything but the identity keys the door writes itself). Refuses when
 * the text on screen is not the recorded version (hash mismatch) — what is accepted must be what was hashed.
 */
export function buildAcceptanceRow(input: AcceptanceRowInput): { ok: true; row: Record<string, unknown> } | { ok: false; error: string } {
  const t = input.template
  const signedName = input.signedName.trim()
  if (!signedName) return { ok: false, error: "Type your full name to sign" }
  const bodyHash = t.body_text?.trim() ? agreementContentHash(t.body_text) : null
  if (bodyHash && t.content_sha256 && bodyHash !== t.content_sha256) return { ok: false, error: "The text on screen is not the recorded version of this agreement (content hash mismatch) — reload and read the current one before signing." }
  const contentSha = bodyHash ?? t.content_sha256 ?? null
  if (!contentSha) return { ok: false, error: "This agreement has no content hash — nothing can be accepted until the platform records its text." }
  const at = (input.now ?? new Date()).toISOString()
  // Legal r3b (owner, 2026-12-31): the signer accepts the FILLED text. Every field the agreement declares is filled from a record or
  // the signature is refused, naming the field; a text that still holds any blank after the fill is never signed.
  const body = t.body_text?.trim() ? t.body_text : null
  const fill = body ? fillLegalRunTimeFields(body, APPROVAL_TYPE_DOCUMENT[t.contract_type ?? "subscription_agreement"] ?? "subscription_agreement", input.fieldValues ?? {}) : null
  if (fill?.missing.length) return { ok: false, error: legalFieldsMissingSentence(fill.missing) }
  // Legal r4 (P1): the platform values filled in must be the ones the approval was given with — else nothing is signed.
  const moved = body ? approvedPlatformValuesRefusal(body, APPROVAL_TYPE_DOCUMENT[t.contract_type ?? "subscription_agreement"] ?? "subscription_agreement", t.platform_values_sha256, input.fieldValues ?? {}) : null
  if (moved) return { ok: false, error: `${moved} Nothing was signed.` }
  const left = fill ? openLegalBlanks(fill.text) : []
  if (left.length) return { ok: false, error: `This agreement still holds blanks no record fills (${left.join(", ")}) — nothing was signed.` }
  const title = input.signedTitle?.trim() || null
  const signatory = {
    user_id: input.signer.id, email: input.signer.email, user_type: input.signer.userType, typed_name: signedName, typed_title: title,
    legal_entity: input.legalEntity, authority_basis: input.authority.basis, multi_location: input.authority.multiLocation,
  }
  return {
    ok: true,
    row: {
      template_version: t.version,
      version_label: t.version_label ?? null,
      content_sha256: contentSha,
      accepted_body_text: fill ? fill.text : null,
      accepted_document_path: t.body_text?.trim() ? null : t.body_storage_path ?? null,
      signed_name: signedName,
      signature: { method: input.method ?? ACCEPTANCE_METHOD, typed_name: signedName, typed_title: title, signed_at: at, content_sha256: contentSha, version_label: t.version_label ?? null, template_version: t.version,
        supersedes_signature_id: input.supersedesSignatureId ?? null,
        // The exact filled text's fingerprint, and each value with the record it came from (who, what, from where). content_sha256
        // stays the version's own fingerprint — what the approval matched — so the version is still found by it.
        ...(fill ? { filled: { text_sha256: fill.sha256, fields: fill.fields } } : {}) },
      signatory,
      accepted_ip: input.ip,
      accepted_user_agent: input.userAgent,
    },
  }
}

// ── the retrievable copy ─────────────────────────────────────────────────────────────────────────────────────────

export interface AcceptedSignatureRow {
  id: string
  signed_name: string
  signed_at: string
  template_version: number | null
  version_label?: string | null
  content_sha256?: string | null
  accepted_body_text?: string | null
  accepted_document_path?: string | null
  signatory?: Record<string, unknown> | null
  accepted_ip?: string | null
  /** The attestation record — `filled.text_sha256` (legal r3b) is the fingerprint of the exact filled text accepted. */
  signature?: Record<string, unknown> | null
}

/** Does the stored copy still hash to what was accepted? A text copy is re-hashed; a document copy carries its path + hash. */
function acceptedCopyIntegrity(sig: AcceptedSignatureRow): { ok: true } | { ok: false; error: string } {
  if (!sig.content_sha256) return { ok: false, error: "This acceptance carries no content hash (recorded before hashing existed) — the copy cannot be verified." }
  if (sig.accepted_body_text) {
    const now = agreementContentHash(sig.accepted_body_text)
    // Legal r3b: a filled acceptance is checked against the fingerprint of the filled text it recorded (content_sha256 is the
    // version's fingerprint, of the text before its fields were filled).
    const filled = (sig.signature?.filled ?? null) as { text_sha256?: unknown } | null
    if (filled && typeof filled === "object") {
      if (typeof filled.text_sha256 !== "string" || now !== filled.text_sha256) return { ok: false, error: "The stored copy no longer matches the hash recorded at acceptance — refusing to hand out an altered contract. Contact platform support." }
      return { ok: true }
    }
    if (now !== sig.content_sha256) return { ok: false, error: "The stored copy no longer matches the hash recorded at acceptance — refusing to hand out an altered contract. Contact platform support." }
    return { ok: true }
  }
  if (sig.accepted_document_path) return { ok: true }
  return { ok: false, error: "This acceptance holds no copy of the agreement text." }
}

/** The filled-text lines of the copy's header: its fingerprint and each value with the record it came from (none when not filled). */
function filledCopyLines(signature: Record<string, unknown> | null | undefined): string[] {
  const f = (signature?.filled ?? null) as { text_sha256?: unknown; fields?: unknown } | null
  if (!f || typeof f !== "object") return []
  const fields = Array.isArray(f.fields) ? (f.fields as Array<{ fieldName?: unknown; value?: unknown; sourceField?: unknown }>) : []
  return [`- Filled text sha256: ${typeof f.text_sha256 === "string" ? f.text_sha256 : "not recorded"}`,
    ...fields.map((x) => `- Filled ${String(x.fieldName ?? "field").toLowerCase().replace(/_/g, " ")}: ${String(x.value ?? "")} (from ${String(x.sourceField ?? "not recorded")})`)]
}

export interface AcceptedCopy { fileName: string; contentType: "text/markdown"; body: string; sha256: string }

/** PURE: the downloadable copy — a provenance header, then the accepted text verbatim (or the document reference). */
function acceptedCopyDocument(sig: AcceptedSignatureRow, tenantName: string | null, templateName: string | null): AcceptedCopy {
  const s = (sig.signatory ?? {}) as Record<string, unknown>
  const entity = (s.legal_entity ?? null) as { name?: string | null; dba?: string | null; licenseNumber?: string | null; licenseState?: string | null } | null
  const header = [
    `# ${templateName ?? "Subscription Agreement"} — accepted copy`,
    "",
    `- Subscriber: ${entity?.name ?? tenantName ?? "not recorded"}${entity?.dba ? ` (DBA ${entity.dba})` : ""}${entity?.licenseNumber ? ` · license ${entity.licenseNumber}${entity.licenseState ? ` (${entity.licenseState})` : ""}` : ""}`,
    `- Accepted by: ${sig.signed_name}${typeof s.typed_title === "string" && s.typed_title ? `, ${s.typed_title}` : ""}${typeof s.email === "string" ? ` <${s.email}>` : ""}`,
    `- Accepted at: ${sig.signed_at}${sig.accepted_ip ? ` from ${sig.accepted_ip}` : ""}`,
    `- Agreement version: ${sig.version_label ?? (sig.template_version !== null && sig.template_version !== undefined ? `v${sig.template_version}` : "not recorded")}`,
    `- Content sha256: ${sig.content_sha256 ?? "not recorded"}`,
    ...filledCopyLines(sig.signature),
    `- Acceptance record: ${sig.id}`,
    "",
    "---",
    "",
  ].join("\n")
  const body = sig.accepted_body_text ?? `The accepted agreement is a stored document: ${sig.accepted_document_path ?? "(path not recorded)"} — sha256 ${sig.content_sha256 ?? "not recorded"}.`
  const text = header + body + "\n"
  const stamp = sig.signed_at.slice(0, 10)
  return { fileName: `subscription-agreement-${sig.version_label ?? `v${sig.template_version ?? "x"}`}-accepted-${stamp}.md`.replace(/[^a-zA-Z0-9._-]+/g, "-"), contentType: "text/markdown", body: text, sha256: sig.content_sha256 ?? "" }
}

/** Read ONE acceptance of THIS tenant through the caller's client (RLS keeps it the tenant's own), verify it, render it. */
export async function readAcceptedCopy(client: Client, input: { signatureId: string; brokerage_id: string }): Promise<{ ok: true; copy: AcceptedCopy } | { ok: false; error: string }> {
  const { data, error } = await client.from("tenant_contract_signatures")
    .select("id, brokerage_id, template_id, signed_name, signed_at, template_version, version_label, content_sha256, accepted_body_text, accepted_document_path, signatory, accepted_ip, signature")
    .eq("id", input.signatureId).eq("brokerage_id", input.brokerage_id).maybeSingle()
  if (error) return { ok: false, error: `Could not read your acceptance record: ${error.message}` }
  const sig = data as (AcceptedSignatureRow & { brokerage_id: string; template_id: string }) | null
  if (!sig) return { ok: false, error: "No such acceptance record for your brokerage" }
  const integrity = acceptedCopyIntegrity(sig)
  if (!integrity.ok) return integrity
  const [{ data: tpl, error: tplErr }, { data: tenant, error: tenantErr }] = await Promise.all([
    client.from("platform_contract_templates").select("name").eq("id", sig.template_id).maybeSingle(),
    client.from("brokerages").select("name").eq("id", sig.brokerage_id).maybeSingle(),
  ])
  if (tplErr) return { ok: false, error: `Could not read the agreement's name: ${tplErr.message}` }
  if (tenantErr) return { ok: false, error: `Could not read your brokerage's name: ${tenantErr.message}` }
  return { ok: true, copy: acceptedCopyDocument(sig, (tenant as { name?: string | null } | null)?.name ?? null, (tpl as { name?: string | null } | null)?.name ?? null) }
}

// ── the platform half (service client the superadmin door holds) ────────────────────────────────────────────────

export interface ReviseTemplateInput {
  id?: string | null
  name: string
  bodyText: string
  /** The document's own version label (docs/legal header `Version:`), when the operator supplies one; else parsed from the body. */
  versionLabel?: string | null
  /** Where the text came from (a docs/legal path) — provenance only. */
  sourcePath?: string | null
  actorUserId: string
}
export type ReviseTemplateResult =
  | { ok: true; id: string; version: number; created: boolean; supersededId: string | null; plan: TemplateRevisionPlan | "new"; bodyChanged: boolean; draftMarked: boolean; contentSha256: string; versionLabel: string | null }
  | { ok: false; error: string }

/**
 * Save a template's text. A NEW template is a DRAFT and INACTIVE (m959: is_active defaults false; a draft is never active).
 * An edit of a template that is active, approved or accepted becomes a NEW row (version + 1, supersedes the old one, draft,
 * inactive) — the old row's text is never changed. An edit of an unaccepted inactive draft happens in place.
 */
export async function reviseSubscriptionTemplate(svc: Client, input: ReviseTemplateInput): Promise<ReviseTemplateResult> {
  const name = (input.name ?? "").trim()
  const bodyText = (input.bodyText ?? "").trim()
  if (!name) return { ok: false, error: "Give the contract a name" }
  if (!bodyText) return { ok: false, error: "A contract with no body is not a contract anyone can sign" }
  const header = parseLegalDocumentHeader(bodyText)
  const versionLabel = (input.versionLabel ?? "").trim() || header.version
  const contentSha256 = agreementContentHash(bodyText)
  const draftMarked = header.draft
  const sourcePath = (input.sourcePath ?? "").trim() || null
  const now = new Date().toISOString()

  if (input.id) {
    const { data: existing, error: readErr } = await svc.from("platform_contract_templates").select("id, name, body_text, version, is_active, approval_status").eq("id", input.id).maybeSingle()
    if (readErr) return { ok: false, error: readErr.message }
    if (!existing) return { ok: false, error: "Template not found" }
    const { data: sigs, error: sigErr } = await svc.from("tenant_contract_signatures").select("id").eq("template_id", input.id)
    if (sigErr) return { ok: false, error: `Could not count the template's acceptances: ${sigErr.message}` }
    const ex = existing as { id: string; body_text: string | null; version: number; is_active: boolean; approval_status: string | null }
    const plan = templateRevisionPlan({ is_active: ex.is_active, approval_status: ex.approval_status, signature_count: (sigs ?? []).length, body_text: ex.body_text }, bodyText)
    const bodyChanged = normalizeAgreementText(ex.body_text ?? "") !== normalizeAgreementText(bodyText)
    if (plan === "new_version") {
      const { data: made, error: insErr } = await svc.from("platform_contract_templates").insert({
        name, contract_type: "subscription_agreement", body_text: bodyText, version: ex.version + 1, is_active: false,
        approval_status: "draft", content_sha256: contentSha256, version_label: versionLabel, source_path: sourcePath,
        supersedes_template_id: ex.id, created_by: input.actorUserId,
      }).select("id").single()
      if (insErr || !made) return { ok: false, error: `The new version was not recorded: ${insErr?.message ?? "no row"}` }
      return { ok: true, id: (made as { id: string }).id, version: ex.version + 1, created: true, supersededId: ex.id, plan, bodyChanged, draftMarked, contentSha256, versionLabel }
    }
    const { data: up, error: upErr } = await svc.from("platform_contract_templates").update({
      name, body_text: bodyText, version: ex.version + (bodyChanged ? 1 : 0), content_sha256: contentSha256, version_label: versionLabel, source_path: sourcePath,
      // Any text change on a draft re-opens approval; a name-only edit keeps whatever was recorded.
      ...(bodyChanged ? { approval_status: "draft", approved_at: null, approved_by: null, approval_note: null } : {}),
      updated_at: now,
    }).eq("id", ex.id).select("id")
    if (upErr) return { ok: false, error: upErr.message }
    if ((up ?? []).length !== 1) return { ok: false, error: "Template not found" }
    return { ok: true, id: ex.id, version: ex.version + (bodyChanged ? 1 : 0), created: false, supersededId: null, plan, bodyChanged, draftMarked, contentSha256, versionLabel }
  }

  const { data, error } = await svc.from("platform_contract_templates").insert({
    name, contract_type: "subscription_agreement", body_text: bodyText, version: 1, is_active: false, approval_status: "draft",
    content_sha256: contentSha256, version_label: versionLabel, source_path: sourcePath, created_by: input.actorUserId,
  }).select("id").single()
  if (error || !data) return { ok: false, error: error?.message ?? "Template was not recorded" }
  return { ok: true, id: (data as { id: string }).id, version: 1, created: true, supersededId: null, plan: "new", bodyChanged: true, draftMarked, contentSha256, versionLabel }
}

/** Record the owner's approval on a version that carries no draft banner. The note names who approved and when. */
export async function approveSubscriptionTemplate(svc: Client, input: { templateId: string; actorUserId: string; note: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  const note = (input.note ?? "").trim()
  if (!note) return { ok: false, error: "Name the approval: who approved this text (the owner) and the date or reference" }
  const { data: t, error } = await svc.from("platform_contract_templates").select("id, contract_type, version_label, body_text, body_storage_path, content_sha256, approval_status").eq("id", input.templateId).maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!t) return { ok: false, error: "Template not found" }
  const refusal = templateApprovalRefusal(t as AgreementTemplateFacts) ?? await templatePromiseRefusal(t as { contract_type?: string | null; version_label?: string | null; content_sha256?: string | null })
  if (refusal) return { ok: false, error: refusal }
  // Legal r4 (P1): the approval binds the text FILLED with the platform company's values as they stand now. Every platform field
  // the text names must be on the legal record (none is approved blank), and the fingerprint of that filled text is recorded with
  // the approval. Approving again after the record changes records the new fingerprint.
  const docKey = APPROVAL_TYPE_DOCUMENT[String((t as { contract_type?: string | null }).contract_type ?? "subscription_agreement")] ?? "subscription_agreement"
  const bodyText = String((t as { body_text?: string | null }).body_text ?? "")
  const platform = await loadPlatformLegalFieldValues(svc)
  const unrecorded = platformFieldsMissing(bodyText, docKey, platform)
  if (unrecorded.length) return { ok: false, error: `The platform company's legal record does not hold ${unrecorded.join(", ")} yet — fill it in on the legal record first. Nothing was approved.` }
  const { data: up, error: upErr } = await svc.from("platform_contract_templates")
    .update({ approval_status: "approved", approved_at: new Date().toISOString(), approved_by: input.actorUserId, approval_note: note.slice(0, 500), platform_values_sha256: platformValuesFingerprint(bodyText, docKey, platform), updated_at: new Date().toISOString() })
    .eq("id", input.templateId).select("id")
  if (upErr) return { ok: false, error: `The approval was not recorded: ${upErr.message}. Nothing was approved.` }
  if ((up ?? []).length !== 1) return { ok: false, error: "Template not found" }
  return { ok: true }
}

/**
 * Make an APPROVED version the active one (retiring the others) — and tell every brokerage that accepted a superseded
 * version that re-acceptance is needed (one notification to the account that signed, per brokerage). Refuses a draft.
 */
export async function activateSubscriptionTemplate(svc: Client, input: { templateId: string; actorUserId: string }): Promise<{ ok: true; retired: number; reacceptanceNotified: number; notifyErrors: string[] } | { ok: false; error: string }> {
  const { data: t, error } = await svc.from("platform_contract_templates").select("id, name, contract_type, body_text, body_storage_path, content_sha256, approval_status, version, version_label").eq("id", input.templateId).maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!t) return { ok: false, error: "Template not found" }
  const tpl = t as AgreementTemplateFacts & { id: string; name: string; contract_type?: string | null; version: number; version_label: string | null }
  // WAVE 157 (157R.2, D07): m1185 lets this table hold a second document type — the privacy notice. Activating one version retires
  // the active versions OF ITS OWN TYPE only (never the subscription agreement), and only a subscription agreement asks tenants to re-sign.
  const contractType = String(tpl.contract_type ?? "subscription_agreement")
  const refusal = templateActivationRefusal(tpl) ?? await templatePromiseRefusal(tpl)
  if (refusal) return { ok: false, error: refusal }
  const now = new Date().toISOString()
  const { data: retiredRows, error: retireErr } = await svc.from("platform_contract_templates").update({ is_active: false, updated_at: now })
    .eq("contract_type", contractType).eq("is_active", true).neq("id", tpl.id).select("id")
  if (retireErr) return { ok: false, error: retireErr.message }
  const { data: up, error: upErr } = await svc.from("platform_contract_templates").update({ is_active: true, updated_at: now }).eq("id", tpl.id).select("id")
  if (upErr) return { ok: false, error: upErr.message }
  if ((up ?? []).length !== 1) return { ok: false, error: "Template not found" }

  if (contractType !== "subscription_agreement") return { ok: true, retired: (retiredRows ?? []).length, reacceptanceNotified: 0, notifyErrors: [] }
  // RE-ACCEPTANCE: brokerages that accepted some OTHER version and not this one.
  const { data: sigs, error: sigErr } = await svc.from("tenant_contract_signatures").select("brokerage_id, template_id, signed_by, signed_at")
  const notifyErrors: string[] = []
  let notified = 0
  if (sigErr) notifyErrors.push(`acceptances read refused: ${sigErr.message}`)
  else {
    const rows = (sigs ?? []) as Array<{ brokerage_id: string; template_id: string; signed_by: string | null; signed_at: string }>
    const acceptedCurrent = new Set(rows.filter((r) => r.template_id === tpl.id).map((r) => r.brokerage_id))
    const latestOther = new Map<string, { signed_by: string | null; signed_at: string }>()
    for (const r of rows) {
      if (r.template_id === tpl.id || acceptedCurrent.has(r.brokerage_id)) continue
      const prev = latestOther.get(r.brokerage_id)
      if (!prev || prev.signed_at < r.signed_at) latestOther.set(r.brokerage_id, { signed_by: r.signed_by, signed_at: r.signed_at })
    }
    for (const [brokerageId, last] of latestOther) {
      if (!last.signed_by) { notifyErrors.push(`${brokerageId}: no signer account on the prior acceptance`); continue }
      const { error: nErr } = await svc.from("notifications").insert({
        user_id: last.signed_by, brokerage_id: brokerageId, type: "subscription_agreement_reacceptance",
        title: "A new version of the Subscription Agreement needs your acceptance",
        body: `${tpl.name} ${tpl.version_label ?? `v${tpl.version}`} is now the current agreement. Your brokerage accepted an earlier version; please review and accept the current one on Billing.`,
        priority: "high", is_read: false,
      })
      if (nErr) notifyErrors.push(`${brokerageId}: ${nErr.message}`)
      else notified++
    }
  }
  return { ok: true, retired: (retiredRows ?? []).length, reacceptanceNotified: notified, notifyErrors }
}

// ═══ THE PLATFORM LEGAL DOCUMENT SET AT SIGN-UP (wave 159, lane 159L resumed — gate G159-14, release gate G159-R3) ══════════
// Owner: "the legal software privacy, terms pages and subscription legal documents need to be created for users of the
// platform that need to be signed and [they must be] aware of when signing up." The wording is cleared (owner, 2026-12-30);
// their public text reaches the product through ONE generated module (lib/legal/platform-legal-texts.generated.ts, written by
// scripts/generate-platform-legal-texts.ts). This section holds the rules, and nothing else holds them:
//
//   · BINDING — a version binds only when an APPROVED and ACTIVE platform_contract_templates row records this document's exact
//     version label and text fingerprint, names its approver, and the text carries no draft banner (legalDocumentBinding). A
//     document whose approval record type does not exist yet can never bind (owner SQL packet m1353, NOT APPLIED). A refused
//     approvals read is "not binding" — never a pass.
//   · PRODUCTION — where binding is required (legalBindingRequired), a self-serve account is never created on an unapproved
//     version (decideSubscriberLegalGate). Elsewhere (preview, local, scripts) the same flow runs on the drafts, every receipt
//     labeled not binding, so the mechanism can be seen working before the owner approves.
//   · CLICKWRAP — four separate required boxes (terms, subscription with its renewal sentence, privacy acknowledgment, data
//     processing addendum), none checked in advance, each beside accessible links to the exact versions; marketing email is a
//     separate optional choice that is never one of them (planSignupClickwrap, clickwrapRefusal).
//   · RECEIPT — one platform_tos_acceptances row per document (the EXISTING acceptance store: `tos_version` carries
//     "<document key>@<version label>#<fingerprint prefix>", `content_sha256` the fingerprint, plus time, network address and
//     browser), and one
//     platform evidence row naming every document, the boxes, the offer sentence and the binding state. After the account
//     exists the receipts are linked to the user and the tenant by a second evidence row. No second acceptance store.
//   · RE-PROMPT — a changed version label or fingerprint of a document the person acknowledged asks them again
//     (documentsNeedingAcknowledgment), through the existing re-acceptance banner.
//   · A PERSON, NEVER AN AI — only a person's own submission on the sign-up page or the banner is accepted (clickwrapRefusal). No
//     AI tool can reach these actions (scripts/wave159-l-guard.ts holds that census).

/** The sign-up boxes, in the order they are shown. Marketing is deliberately NOT one of them. */
export const SIGNUP_ACKNOWLEDGMENT_GROUPS = ["terms", "subscription", "privacy", "dpa"] as const
export type SignupAcknowledgmentGroup = (typeof SIGNUP_ACKNOWLEDGMENT_GROUPS)[number]
/** The ONE value a person's own sign-up or banner submission carries. Anything else (a tool, a job, a model) is refused. */
export const PERSON_CLICKWRAP_SUBMISSION = "person_browser_clickwrap"
/** The template types whose approved + active row can make a document version binding today (m481 / m1185 CHECK values). */
const LEGAL_APPROVAL_CONTRACT_TYPES = ["subscription_agreement", "privacy_notice"] as const
type LegalApprovalContractType = (typeof LEGAL_APPROVAL_CONTRACT_TYPES)[number]

interface PlatformLegalDocumentRole {
  key: string
  /** The sign-up box the document is acknowledged in; null = published on the legal page only, never signed at sign-up. */
  group: SignupAcknowledgmentGroup | null
  /** The template type that can approve it; null = no approval record type exists yet, so it cannot bind (m1353 NOT APPLIED). */
  approvalContractType: LegalApprovalContractType | null
  /** The person's OWN acknowledgment (re-prompted to each signed-in user); false = the organization's, re-signed on Billing. */
  personal: boolean
}
const PLATFORM_LEGAL_DOCUMENT_ROLES: readonly PlatformLegalDocumentRole[] = [
  { key: "platform_terms", group: "terms", approvalContractType: null, personal: true },
  { key: "subscription_agreement", group: "subscription", approvalContractType: "subscription_agreement", personal: false },
  { key: "platform_privacy_notice", group: "privacy", approvalContractType: "privacy_notice", personal: true },
  { key: "consumer_privacy_notice", group: null, approvalContractType: null, personal: false },
  { key: "cookie_notice", group: "privacy", approvalContractType: null, personal: true },
  { key: "data_processing_addendum", group: "dpa", approvalContractType: null, personal: false },
  { key: "ai_voice_likeness_rules", group: "terms", approvalContractType: null, personal: true },
  { key: "acceptable_use_policy", group: "terms", approvalContractType: null, personal: true },
  { key: "calling_texting_consent_terms", group: "terms", approvalContractType: null, personal: true },
  { key: "fair_housing_statement", group: "terms", approvalContractType: null, personal: true },
  { key: "estimate_disclaimers", group: null, approvalContractType: null, personal: false },
  { key: "electronic_records_consent", group: "terms", approvalContractType: null, personal: true },
]

export interface PlatformLegalTextFacts { key: string; title: string; versionLabel: string; documentId: string; sha256: string; text: string; openPromises?: readonly LegalOpenPromise[] }
export interface PlatformLegalDocument extends PlatformLegalTextFacts, PlatformLegalDocumentRole {}

/** PURE: join the generated texts with their roles. Fails closed when a text is missing, unknown, or its fingerprint does not
 *  match its own words (a hand-edited module): the page then shows nothing as a contract and sign-up refuses.
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives the join on a tampered and a missing text (fails closed); the production caller is the document-state reader below in this file. */
export function platformLegalDocuments(texts: readonly PlatformLegalTextFacts[], published?: ReadonlyArray<{ key: string; versionLabel: string; sha256: string }>): { ok: true; documents: PlatformLegalDocument[] } | { ok: false; error: string } {
  const problems: string[] = []
  const documents: PlatformLegalDocument[] = []
  for (const role of PLATFORM_LEGAL_DOCUMENT_ROLES) {
    const t = texts.find((x) => x.key === role.key)
    if (!t) { problems.push(`${role.key}: no text`); continue }
    if (agreementContentHash(t.text) !== t.sha256) { problems.push(`${role.key}: the recorded fingerprint does not match the text`); continue }
    // WAVE 159 ROUND Y (Y9, DG-04): a published version is immutable. The text served under a label must be the text PUBLISHED under
    // it (the generator's append-only record); a different fingerprint under a published label is a DEPLOYMENT ERROR that blocks
    // acceptance until a new version is published, and a label the record never saw is a hand-edited module.
    if (published) {
      const record = published.filter((p) => p.key === t.key && p.versionLabel === t.versionLabel)
      if (!record.length) { problems.push(`${role.key}: version ${t.versionLabel} is not in the published record (the module was edited by hand)`); continue }
      if (record.some((p) => p.sha256 !== t.sha256)) { problems.push(`${role.key}: deployment error — the text served as version ${t.versionLabel} is not the text published under that version; acceptance is blocked until a new version is published`); continue }
    }
    documents.push({ ...t, ...role })
  }
  for (const t of texts) if (!PLATFORM_LEGAL_DOCUMENT_ROLES.some((r) => r.key === t.key)) problems.push(`${t.key}: not a known document`)
  return problems.length ? { ok: false, error: `The legal documents could not be verified (${problems.join("; ")}).` } : { ok: true, documents }
}

/** The receipt's version key in platform_tos_acceptances.tos_version — the document key, its exact version label and the first
 *  twelve characters of its text fingerprint ("platform_terms@v2026-12-07-draft#c1f39669d0e4"). The fingerprint is IN the key so a
 *  text changed under an unchanged label is a new receipt the person is asked for — never an old receipt that can neither match
 *  nor be rewritten (a receipt is insert-only). The full fingerprint is stored beside it in content_sha256. */
export function legalReceiptVersionKey(doc: Pick<PlatformLegalDocument, "key" | "versionLabel" | "sha256">): string {
  return `${doc.key}@${doc.versionLabel}#${doc.sha256.slice(0, 12)}`
}

/** PURE: read a receipt key back ("<key>@<version>#<fingerprint prefix>"); null for an older terms row ("2026-07-01"). */
export function parseLegalReceiptVersionKey(tosVersion: string): { key: string; versionLabel: string; sha256Prefix: string } | null {
  const m = /^([a-z][a-z0-9_]*)@([^#@]+)#([0-9a-f]{12})$/.exec(tosVersion)
  return m ? { key: m[1], versionLabel: m[2], sha256Prefix: m[3] } : null
}

/** The public page that renders this exact version. */
export function legalDocumentHref(doc: Pick<PlatformLegalDocument, "key" | "versionLabel">): string {
  return `/legal?document=${encodeURIComponent(doc.key)}&version=${encodeURIComponent(doc.versionLabel)}#document`
}

export interface LegalApprovalRow {
  contract_type?: string | null
  version_label?: string | null
  content_sha256?: string | null
  approval_status?: string | null
  is_active?: boolean | null
  approved_by?: string | null
  /** When the owner's approval was recorded (approveSubscriptionTemplate writes it). A receipt taken before it is not binding. */
  approved_at?: string | null
  /** The row's last write. On an ACTIVE row it is at or after the activation (activateSubscriptionTemplate stamps it when it sets
   *  is_active; the table has no activation column), so it is the earliest time a receipt of this version is known to be taken
   *  while it was in force. A later write moves it later: receipts before it are asked again (the safe direction). */
  updated_at?: string | null
  /** Legal r4 (P1): the fingerprint of the text filled with the platform company's values at approval (approveSubscriptionTemplate
   *  writes it; m1612 adds the column). A version binds only while the platform's values still make this fingerprint. */
  platform_values_sha256?: string | null
}

/** A promise a version makes that its clause map does not record as kept (Today not Present; Held, Partial and Missing are open), with the clearance memo
 *  string that keeps it. The generator writes these from each document's clause map (scripts/generate-platform-legal-texts.ts). */
export interface LegalOpenPromise { id: string; clause: string; today: string; memoStrings: string[] }

/** PURE: the open promises in one plain sentence each ("PL-02-06 (§3 …) is Missing — clearance memo string B-02"). The one
 *  spelling of an open promise: templatePromiseRefusalIn and legalDocumentBinding in this file, the staff contracts screen
 *  (app/actions/superadmin/subscription-contracts.ts listSubscriptionContractTemplatesAction, `open_promises`) and the generator's
 *  per-document report (scripts/generate-platform-legal-texts.ts) all say it through this. */
export function openPromiseSentences(promises: readonly LegalOpenPromise[]): string[] {
  return promises.map((p) => `${p.id} (${p.clause}) is ${p.today.split(/\s+[—-]\s+/)[0]}${p.memoStrings.length ? ` — clearance memo ${p.memoStrings.length > 1 ? "strings" : "string"} ${p.memoStrings.join(", ")}` : " — no memo string keeps it yet"}`)
}

/** PURE — THE BINDING RULE. Binding only when this exact version and text is recorded APPROVED and ACTIVE with its approver and
 *  the time of approval, under the document's own approval type; the text carries no draft banner and no open blank (B-22); and
 *  its clause map records every promise it makes as kept (an approval cannot bind a promise the product does not keep). Every
 *  other case says why, in plain English, naming each blank and each open promise.
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives THE BINDING RULE on draft, blank-holding, open-promise, unapproved, wrong-type and approved fixtures; the production caller is legalDocumentState in this file. */
export function legalDocumentBinding(
  doc: Pick<PlatformLegalDocument, "versionLabel" | "sha256" | "text" | "approvalContractType"> & { key?: string | null; openPromises?: readonly LegalOpenPromise[] | null },
  approvals: readonly LegalApprovalRow[],
  /** The platform operator's values (loadPlatformLegalFieldValues). Absent → none on record: a text naming a platform field binds no one. */
  platform?: Readonly<Record<string, LegalFieldValue | null | undefined>> | null,
): { binding: boolean; reason: string; approvedAt: string | null } {
  const no = (reason: string) => ({ binding: false, reason, approvedAt: null, activeSince: null })
  if (isDraftMarked(doc.text)) return no("This version carries the draft banner: it is a draft and does not bind anyone.")
  const blanks = openLegalBlanks(doc.text, doc.key ?? null)
  if (blanks.length) return no(`This version still has blanks to fill (${blanks.join(", ")}), so it does not bind anyone.`)
  // Legal r3b (owner, 2026-12-31): a PLATFORM field is filled from the operator's record, the same value for every tenant. Until the
  // record holds it, the version binds no one — it is never filled with a guess and never bound with the blank in it.
  const unrecorded = platformFieldsMissing(doc.text, doc.key ?? null, platform)
  if (unrecorded.length) return no(`The platform operator's record does not hold ${unrecorded.join(", ")} yet, so this version does not bind anyone.`)
  // FAIL CLOSED: a version whose clause map could not be read is treated as promising what nothing keeps.
  if (!Array.isArray(doc.openPromises)) return no("The clause map of this version could not be read, so it does not bind anyone.")
  if (doc.openPromises.length) return no(`This version promises what the Service does not yet do, so it does not bind anyone: ${openPromiseSentences(doc.openPromises).join("; ")}.`)
  if (doc.approvalContractType === null) return no("No approval of this document can be recorded yet (the owner's database change for it has not been applied).")
  const exact = approvals.find((r) => r.contract_type === doc.approvalContractType && r.version_label === doc.versionLabel && r.content_sha256 === doc.sha256
    && r.approval_status === "approved" && r.is_active === true && typeof r.approved_by === "string" && r.approved_by.length > 0)
  if (!exact) return no("No approval of this exact version and text is recorded as active.")
  // Legal r4 (P1): the approval binds the text FILLED with the platform's values as they were approved. A value changed since
  // (Florida became Delaware) or an approval that records none → the version binds no one until the owner approves it again.
  const platformMoved = approvedPlatformValuesRefusal(doc.text, doc.key ?? null, exact.platform_values_sha256, platform)
  if (platformMoved) return no(platformMoved)
  // The approval time tells a receipt taken BEFORE the approval (not binding) from one taken after; without it neither can be told.
  if (!Number.isFinite(Date.parse(exact.approved_at ?? ""))) return no("The approval of this version records no approval time, so no acceptance of it can be shown to be binding.")
  // Legal r3 (b22): a receipt starts to count when the version was BOTH approved and active. No activation time on the row → null,
  // and legalReceiptCounts counts no receipt of it (the person is asked again); the version itself still binds from now on.
  const since = Math.max(Date.parse(exact.approved_at!), Date.parse(exact.updated_at ?? ""))
  return { binding: true, reason: "Approved and active: this exact version and text.", approvedAt: new Date(Date.parse(exact.approved_at!)).toISOString(), activeSince: Number.isFinite(since) ? new Date(since).toISOString() : null }
}

/** PURE — DOES THIS RECEIPT COUNT FOR THIS VERSION? A receipt for a binding version counts only when it was taken while that version
 *  was in force: at or after BOTH its recorded approval and its activation (`activeSince`, legal r3 — a receipt taken after the
 *  approval but before the version was made active was given while it bound no one). An acceptance given while the version bound no
 *  one never becomes binding afterwards — the person is asked again. A receipt for a version that does not bind is the labeled
 *  acknowledgment it always was. No time on the receipt, or no approval or activation time on a binding version → it does not
 *  count (fail closed: asked again).
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives a receipt from before and after the approval; the production caller is readLegalReceipts below. */
export function legalReceiptCounts(doc: { binding?: boolean | null; approvedAt?: string | null; activeSince?: string | null }, acceptedAt: string | null | undefined): boolean {
  if (!doc.binding) return true
  const approved = Date.parse(doc.approvedAt ?? ""), active = Date.parse(doc.activeSince ?? ""), accepted = Date.parse(acceptedAt ?? "")
  return Number.isFinite(approved) && Number.isFinite(active) && Number.isFinite(accepted) && accepted >= approved && accepted >= active
}

/** Is a binding (owner-approved) version REQUIRED here? Production is: VERCEL_ENV=production, or no VERCEL_ENV and a production
 *  NODE_ENV (a self-hosted production start). Preview, development, local runs and scripts are not — they run on the drafts.
 *
 *  @proofSeam scripts/wave159-l-guard.ts asserts production requires a binding version and preview does not; the production caller is the document-state reader below in this file. */
export function legalBindingRequired(env: Record<string, string | undefined> = process.env): boolean {
  if (env.VERCEL_ENV) return env.VERCEL_ENV === "production"
  return env.NODE_ENV === "production"
}

export interface LegalDocumentStatus extends PlatformLegalDocument { binding: boolean; bindingReason: string; approvedAt: string | null; activeSince: string | null }
export type LegalDocumentState =
  | { ok: true; bindingRequired: boolean; documents: LegalDocumentStatus[]; approvalsReadable: boolean
      /** The platform operator's values (legal r3b): what fills each document's platform fields for every reader. */
      platformValues?: Readonly<Record<string, LegalFieldValue>> }
  | { ok: false; bindingRequired: boolean; error: string }

/** PURE: each document with its binding state.
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives each document's binding state, including unreadable approval records; the production caller is the document-state reader below in this file. */
export function legalDocumentState(documents: readonly PlatformLegalDocument[], approvals: readonly LegalApprovalRow[], bindingRequired: boolean, approvalsReadable = true,
  platformValues?: Readonly<Record<string, LegalFieldValue>> | null): LegalDocumentState {
  return {
    ok: true, bindingRequired, approvalsReadable, ...(platformValues ? { platformValues } : {}),
    documents: documents.map((d) => { const b = approvalsReadable ? legalDocumentBinding(d, approvals, platformValues) : { binding: false, reason: "The approval records could not be read, so this version is treated as not binding.", approvedAt: null, activeSince: null }; return { ...d, binding: b.binding, bindingReason: b.reason, approvedAt: b.approvedAt, activeSince: b.activeSince } }),
  }
}

/** Load the generated texts, verify them, and read the approvals (the service client the caller holds). A refused approvals read
 *  leaves every document not binding — the safe direction — and says so, so the production gate refuses. */
export async function loadLegalDocumentState(svc: Client, env: Record<string, string | undefined> = process.env): Promise<LegalDocumentState> {
  const bindingRequired = legalBindingRequired(env)
  const generated = await import("@/lib/legal/platform-legal-texts.generated")
  // DG-04: the run-time check against the published record. A module without the record (older than it) verifies nothing as
  // published — every document is refused (fail closed), never waved through.
  const docs = platformLegalDocuments(generated.PLATFORM_LEGAL_TEXTS, generated.PLATFORM_LEGAL_PUBLISHED_VERSIONS ?? [])
  if (!docs.ok) return { ok: false, bindingRequired, error: docs.error }
  let approvals: LegalApprovalRow[] = []
  let readable = true
  try {
    const { data, error } = await svc.from("platform_contract_templates")
      .select("id, contract_type, version_label, content_sha256, approval_status, is_active, approved_by, approved_at, updated_at")
      .in("contract_type", [...LEGAL_APPROVAL_CONTRACT_TYPES]).eq("is_active", true)
    if (error) readable = false
    else approvals = (data ?? []) as LegalApprovalRow[]
  } catch { readable = false }
  // Legal r4 (P1): each approval's platform fingerprint, read on its own — a column not yet added (m1612) leaves every approval
  // without one, so no version binds (fail closed) while the approvals themselves still read.
  for (const a of approvals as Array<LegalApprovalRow & { id?: string | null }>) {
    a.platform_values_sha256 = a.id ? await readApprovedPlatformFingerprint(svc, a.id) : null
  }
  return legalDocumentState(docs.documents, approvals, bindingRequired, readable, await loadPlatformLegalFieldValues(svc))
}

// ── EARLIER VERSIONS STAY READABLE (review of d415cee67, P2) ──────────────────────────────────────────────────────────────
// Anyone who accepted an earlier version can open its exact words from the legal page. The texts are the generator's append-only
// lib/legal/platform-legal-previous-texts.generated.ts; each is served only when its fingerprint matches its own words AND the
// published record lists it under that version — an unverifiable text is left out, never shown as what someone accepted.

export interface PreviousLegalVersion { key: string; title: string; versionLabel: string; documentId: string; sha256: string; text: string; href: string
  /** True when an approval of this exact version and text is on record (it bound people while it was current). */
  approved: boolean }

/** PURE: the earlier published versions that can be served, oldest record entry first (the record's order), never the current one.
 *
 *  @proofSeam scripts/wave159-l-guard.ts drives it on the generated history, a tampered text and an unrecorded label; the production caller is loadPreviousLegalVersions below. */
export function previousLegalVersions(
  previous: readonly PlatformLegalTextFacts[],
  published: ReadonlyArray<{ key: string; versionLabel: string; sha256: string }>,
  current: ReadonlyArray<{ key: string; versionLabel: string; sha256: string }>,
  approvals: readonly LegalApprovalRow[] = [],
): PreviousLegalVersion[] {
  const isCurrent = (p: { key: string; versionLabel: string; sha256: string }) => current.some((c) => c.key === p.key && c.versionLabel === p.versionLabel && c.sha256 === p.sha256)
  const approvedFor = (t: { key: string; versionLabel: string; sha256: string }) => {
    const type = PLATFORM_LEGAL_DOCUMENT_ROLES.find((r) => r.key === t.key)?.approvalContractType ?? null
    return !!type && approvals.some((a) => a.contract_type === type && a.version_label === t.versionLabel && a.content_sha256 === t.sha256
      && a.approval_status === "approved" && typeof a.approved_by === "string" && a.approved_by.length > 0 && Number.isFinite(Date.parse(a.approved_at ?? "")))
  }
  const out: PreviousLegalVersion[] = []
  for (const p of published) {
    if (isCurrent(p)) continue
    const t = previous.find((x) => x.key === p.key && x.versionLabel === p.versionLabel && x.sha256 === p.sha256)
    if (!t || agreementContentHash(t.text) !== t.sha256) continue
    out.push({ key: t.key, title: t.title, versionLabel: t.versionLabel, documentId: t.documentId, sha256: t.sha256, text: t.text, href: legalDocumentHref(t), approved: approvedFor(t) })
  }
  return out
}

/** PURE — WHICH EARLIER VERSIONS THE LEGAL PAGE LISTS. Where a binding version is required (production), only one that was
 *  approved: a draft that never bound anyone is not published there, as a current draft is not. Elsewhere every one, labeled.
 *  Not knowing whether binding is required is treated as required (fail closed).
 *
 *  @proofSeam scripts/wave159-l-guard.ts section O drives both settings and the unknown one; app/legal/page.tsx is its caller. */
export function listablePreviousVersions(versions: readonly PreviousLegalVersion[], bindingRequired: boolean | null | undefined): PreviousLegalVersion[] {
  return versions.filter((p) => p.approved || bindingRequired === false)
}

/** The earlier versions as generated, each marked with whether an approval of it is on record (every approval, active or not:
 *  a replaced version that bound people is no longer active). A module that cannot be loaded, or approvals that cannot be read,
 *  serve none (the page then says so) — never a version shown as unapproved because the record could not be read. */
export async function loadPreviousLegalVersions(svc: Client): Promise<{ ok: true; versions: PreviousLegalVersion[] } | { ok: false; error: string }> {
  try {
    const [generated, history] = await Promise.all([import("@/lib/legal/platform-legal-texts.generated"), import("@/lib/legal/platform-legal-previous-texts.generated")])
    const { data, error } = await svc.from("platform_contract_templates")
      .select("contract_type, version_label, content_sha256, approval_status, is_active, approved_by, approved_at")
      .in("contract_type", [...LEGAL_APPROVAL_CONTRACT_TYPES]).eq("approval_status", "approved")
    if (error) return { ok: false, error: `the approval record could not be read: ${error.message}` }
    return { ok: true, versions: previousLegalVersions(history.PLATFORM_LEGAL_PREVIOUS_TEXTS, generated.PLATFORM_LEGAL_PUBLISHED_VERSIONS ?? [], generated.PLATFORM_LEGAL_TEXTS, (data ?? []) as LegalApprovalRow[]) }
  } catch (e) {
    return { ok: false, error: String((e as Error)?.message ?? e).slice(0, 200) }
  }
}

type LegalStateOk = Extract<LegalDocumentState, { ok: true }>

/** A business plan always signs the data processing addendum: every self-serve plan is a business's plan (unknown → required). */
const BUSINESS_TIERS = ["solo_agent", "team", "brokerage", "multi_location"] as const
/** @proofSeam scripts/wave159-l-guard.ts asserts every business tier (and an unknown one) signs the addendum; the production callers are the acceptance-plan builders below in this file. */
export function dataProcessingAddendumRequired(tier: string | null | undefined): boolean {
  return tier == null || (BUSINESS_TIERS as readonly string[]).includes(tier)
}

const GROUP_LABEL: Record<SignupAcknowledgmentGroup, string> = {
  terms: "I have read and agree to the Platform Terms of Service, including the Acceptable Use Policy, the AI, Voice-Clone and Likeness Rules, the Calling and Texting Consent Terms, the Fair Housing Statement and the Electronic Records and Signature Consent.",
  // B-21 (clearance memo): the organization's two boxes say the person is authorized to bind the business they accept for.
  subscription: "I am authorized to bind my business, and on its behalf I agree to the Subscription Agreement and Automatic Renewal Terms.",
  privacy: "I have read the Platform Privacy Notice and the Cookie Notice.",
  dpa: "On behalf of my business, which I am authorized to bind, I agree to the Data Processing Addendum for the client and lead information we keep in the Service.",
}
const GROUP_SHORT: Record<SignupAcknowledgmentGroup, string> = {
  terms: "Terms of Service", subscription: "Subscription and automatic renewal", privacy: "Privacy and cookie notices", dpa: "Data Processing Addendum",
}
/** Shown beside every link while a version does not bind (B-20: the company's own approval record is what makes it bind). */
export const LEGAL_DRAFT_STATUS_LABEL = `Not yet in force — this version binds no one until ${PLATFORM_CONTROLLER_NAME} records its approval`

export interface ClickwrapDocumentLink { key: string; title: string; versionLabel: string; documentId: string; sha256: string; href: string; binding: boolean; approvedAt: string | null; statusLabel: string }
export interface ClickwrapGroup { group: SignupAcknowledgmentGroup; shortName: string; label: string; documents: ClickwrapDocumentLink[] }
export interface SignupClickwrapPlan {
  groups: ClickwrapGroup[]
  bindingRequired: boolean
  /** Every required document is binding (owner-approved). False everywhere until the owner records each approval. */
  allBinding: boolean
  /** The plain-English notice above the boxes while anything is a draft; null once all bind. */
  heldNotice: string | null
}

/** PURE: the sign-up boxes for the documents as they stand. In production an unapproved document is not offered at all (its group
 *  is empty and the plan reports allBinding false — the sign-up action then refuses to create an account). */
export function planSignupClickwrap(state: LegalStateOk): SignupClickwrapPlan {
  const offered = state.documents.filter((d) => d.group !== null && (!state.bindingRequired || d.binding))
  const groups: ClickwrapGroup[] = SIGNUP_ACKNOWLEDGMENT_GROUPS.map((g) => ({
    group: g, shortName: GROUP_SHORT[g], label: GROUP_LABEL[g],
    documents: offered.filter((d) => d.group === g).map((d) => ({ key: d.key, title: d.title, versionLabel: d.versionLabel, documentId: d.documentId, sha256: d.sha256, href: legalDocumentHref(d), binding: d.binding, approvedAt: d.approvedAt, activeSince: d.activeSince, statusLabel: d.binding ? "Approved version" : LEGAL_DRAFT_STATUS_LABEL })),
  }))
  const required = state.documents.filter((d) => d.group !== null)
  const allBinding = state.approvalsReadable && required.length > 0 && required.every((d) => d.binding)
  const heldNotice = allBinding ? null : state.bindingRequired
    ? "Self-serve sign-up is paused: the subscriber documents are not yet in force and cannot bind anyone yet."
    : "These documents are not yet in force. Your choices are recorded against the exact versions linked here, marked as not binding."
  return { groups, bindingRequired: state.bindingRequired, allBinding, heldNotice }
}

export interface ClickwrapSubmission {
  /** One boolean per box. Only a literal `true` counts; a missing, defaulted or truthy non-boolean value is refused. */
  acknowledgments?: Record<string, unknown> | null
  /** The version label of each document the page showed, keyed by document key. */
  documentVersions?: Record<string, unknown> | null
  /** Must be PERSON_CLICKWRAP_SUBMISSION — the person's own action on the page. */
  via?: unknown
  /** The plan the subscription box described (decides whether the addendum box is required). */
  tier?: string | null
}

/** The documents an admitted submission records, by box (the addendum only where the plan requires it). */
function acknowledgedDocuments(plan: SignupClickwrapPlan, tier: string | null | undefined): ClickwrapDocumentLink[] {
  return plan.groups.filter((g) => g.group !== "dpa" || dataProcessingAddendumRequired(tier)).flatMap((g) => g.documents)
}

/** PURE — why this submission cannot be recorded, or null. A person must check every required box themselves, on the versions
 *  served now; marketing can never ride inside the required acknowledgments; nothing but a person's own submission is accepted —
 *  so an assistant's proposal, a draft or a default is never read as a signature. */
export function clickwrapRefusal(state: LegalStateOk, s: ClickwrapSubmission | null | undefined): string | null {
  if (!s || s.via !== PERSON_CLICKWRAP_SUBMISSION) return "Only a person's own choices on the sign-up page can accept these documents — nothing was recorded."
  const acks = s.acknowledgments
  if (!acks || typeof acks !== "object") return "Check each required box to continue — nothing was recorded."
  const stray = Object.keys(acks).filter((k) => !(SIGNUP_ACKNOWLEDGMENT_GROUPS as readonly string[]).includes(k))
  if (stray.length) return "Marketing and other optional choices are separate from the required documents and cannot be part of this acceptance — nothing was recorded."
  const plan = planSignupClickwrap(state)
  if (state.bindingRequired && !plan.allBinding) return `${plan.heldNotice} Nothing was recorded.`
  for (const g of plan.groups) {
    if (g.group === "dpa" && !dataProcessingAddendumRequired(s.tier)) continue
    if (!g.documents.length) return `The ${g.shortName} could not be loaded — nothing was recorded.`
    if (acks[g.group] !== true) return `Check the box for the ${g.shortName} to continue — nothing was recorded.`
  }
  const shown = s.documentVersions ?? {}
  const expected = acknowledgedDocuments(plan, s.tier)
  for (const d of expected) {
    if (shown[d.key] !== d.versionLabel) return `${d.title} has changed since this page loaded. Reload the page and review the current version — nothing was recorded.`
  }
  if (Object.keys(shown).some((k) => !expected.some((d) => d.key === k))) return "The page named a document that is not part of this sign-up — reload the page. Nothing was recorded."
  return null
}

/** PURE: the acceptance-store rows for an ADMITTED submission — one per document, never one per box. */
export function legalReceiptRows(state: LegalStateOk, s: ClickwrapSubmission, ctx: { email: string; ip_address: string | null; user_agent: string | null }): Array<{ email: string; tos_version: string; content_sha256: string; ip_address: string | null; user_agent: string | null }> {
  return acknowledgedDocuments(planSignupClickwrap(state), s.tier)
    .map((d) => ({ email: ctx.email, tos_version: legalReceiptVersionKey(d), content_sha256: d.sha256, ip_address: ctx.ip_address, user_agent: ctx.user_agent }))
}

/** PURE — THE RE-PROMPT, asked only when something MATERIAL changed for this person. A personal document is asked for when the
 *  person holds no receipt for its current version label and fingerprint AND either
 *    - that version is BINDING (an approved version came into force — the person must accept it, whether or not they ever saw an
 *      earlier one), or
 *    - the person acknowledged an EARLIER version or text of the same document (a changed draft is put to them again, labeled).
 *  A draft the person was never shown is NOT put to every existing account: nothing changed for them, and a draft binds no one.
 *  In production only binding versions are ever asked for. `receipts` maps each receipt key the person holds
 *  (legalReceiptVersionKey — current AND earlier ones, see readLegalReceipts) to the stored fingerprint. */
export function documentsNeedingAcknowledgment(state: LegalStateOk, receipts: ReadonlyMap<string, string | null>): LegalDocumentStatus[] {
  const acknowledgedBefore = new Set([...receipts.keys()].map((k) => parseLegalReceiptVersionKey(k)?.key).filter((k): k is string => !!k))
  return state.documents
    .filter((d) => d.personal && (!state.bindingRequired || d.binding))
    .filter((d) => receipts.get(legalReceiptVersionKey(d)) !== d.sha256)
    .filter((d) => d.binding || acknowledgedBefore.has(d.key))
}

/** PURE — THE PRODUCTION GATE before an account is created. Where a binding version is required it refuses while any required
 *  document is unapproved or unverifiable, and when the signer holds no receipt for every required document's current version and
 *  fingerprint. Elsewhere it never refuses; it reports the receipts as not binding and names any missing. */
export function decideSubscriberLegalGate(input: { state: LegalDocumentState; receipts: ReadonlyMap<string, string | null>; tier: string | null }):
  { proceed: true; binding: boolean; missing: string[] } | { proceed: false; held: boolean; error: string } {
  const { state } = input
  if (!state.ok) return state.bindingRequired ? { proceed: false, held: true, error: `${state.error} Nothing was created or charged.` } : { proceed: true, binding: false, missing: [] }
  const plan = planSignupClickwrap(state)
  const missing = acknowledgedDocuments(plan, input.tier).filter((d) => input.receipts.get(legalReceiptVersionKey(d)) !== d.sha256).map((d) => d.title)
  if (!state.bindingRequired) return { proceed: true, binding: false, missing }
  if (!plan.allBinding) return { proceed: false, held: true, error: `${plan.heldNotice} Nothing was created or charged. Book a call at /demo and a person will help you.` }
  if (missing.length) return { proceed: false, held: false, error: `Accept the required documents before your account is created (${missing.join(", ")}). Nothing was created.` }
  return { proceed: true, binding: true, missing: [] }
}

/** Read the signer's document receipts (receipt key → fingerprint) for the given documents — the CURRENT versions' receipts and
 *  any EARLIER version's of the same documents (the re-prompt needs to know a person acknowledged one before). The older bare-
 *  version terms rows are not document receipts and are left out. A refused read is an empty map (no receipt — the safe
 *  direction: a gate then finds them missing; a binding version is asked for again).
 *  A receipt of a current BINDING version taken before its approval was recorded is left out (legalReceiptCounts): it was given
 *  while the version bound no one, so the person is asked again — derived from the approval time, no column added. */
export async function readLegalReceipts(svc: Client, email: string, documents: ReadonlyArray<Pick<PlatformLegalDocument, "key" | "versionLabel" | "sha256"> & { binding?: boolean | null; approvedAt?: string | null; activeSince?: string | null }>): Promise<Map<string, string | null>> {
  const wanted = new Set(documents.map((d) => d.key))
  const current = new Map(documents.map((d) => [legalReceiptVersionKey(d), d]))
  const out = new Map<string, string | null>()
  if (!wanted.size) return out
  try {
    const { data, error } = await svc.from("platform_tos_acceptances").select("tos_version, content_sha256, accepted_at").eq("email", email.trim().toLowerCase()).ilike("tos_version", "%@%").limit(1000)
    if (error) return out
    for (const r of (data ?? []) as Array<{ tos_version: string; content_sha256: string | null; accepted_at?: string | null }>) {
      const parsed = parseLegalReceiptVersionKey(r.tos_version)
      if (!parsed || !wanted.has(parsed.key)) continue
      const doc = current.get(r.tos_version)
      if (doc && !legalReceiptCounts(doc, r.accepted_at)) continue
      out.set(r.tos_version, typeof r.content_sha256 === "string" ? r.content_sha256 : null)
    }
  } catch { /* the empty map is the answer */ }
  return out
}

/**
 * PURE — WAVE 159 ROUND Y (lane Y9, DG-04: "An observed hash mismatch on an existing version is a deployment error that blocks
 * acceptance until a new version is published"). Given the receipts ALREADY ON RECORD for the documents about to be accepted (any
 * person's — the acceptance door reads them, app/actions/public/tos-acceptance.ts observedLegalVersionConflict; this module keeps
 * its one receipt reader, readLegalReceipts), a receipt of the same document and version label whose text fingerprint is not the
 * one served now proves the text changed under a published version: the answer names that document and nothing may be written.
 * A stored content_sha256 that is not a 64-hex fingerprint is not an observation (it proves nothing either way).
 *
 * NOT the older bare terms notice ("2026-07-01", servedTermsHash in the acceptance door): its text is rendered from the product
 * brand and the CURRENT YEAR, so it is not an immutable published text — every earlier receipt would read as a "mismatch" each
 * 1 January and on any brand change, and sign-up would stop. Its receipts are told apart by their fingerprint instead (a second
 * text under the same version is a second receipt, keyed "<version>#<fingerprint prefix>"). The versioned Terms of Service is the
 * generated platform_terms document, which this check covers.
 */
export function legalVersionConflictIn(
  documents: ReadonlyArray<Pick<PlatformLegalDocument, "key" | "versionLabel" | "sha256" | "title">>,
  receiptsOnRecord: ReadonlyArray<{ tos_version: string; content_sha256: string | null }>,
): string | null {
  const isFingerprint = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f]{64}$/.test(v)
  for (const d of documents) {
    const other = receiptsOnRecord.find((row) => {
      const parsed = parseLegalReceiptVersionKey(row.tos_version)
      if (!parsed || parsed.key !== d.key || parsed.versionLabel !== d.versionLabel) return false
      return parsed.sha256Prefix !== d.sha256.slice(0, 12) || (isFingerprint(row.content_sha256) && row.content_sha256 !== d.sha256)
    })
    if (other) return `${d.title} (version ${d.versionLabel})`
  }
  return null
}

/** The plain-English refusal for an observed conflict (one sentence, the same everywhere). */
export function legalVersionConflictMessage(what: string): string {
  return `The text of ${what} no longer matches the text accepted under that same version, so acceptance is paused until a new version is published. Nothing was recorded.`
}

export type PrivacySite = { kind: "platform" } | { kind: "tenant"; brokerageName: string | null }
/** PURE — WHO IS RESPONSIBLE on a site. The platform's own site: the platform is the controller. A brokerage's site: the
 *  brokerage is the controller and the platform only its processor. Never the other way round, never a guessed name.
 *  ONE decision, ONE spelling: the platform's name is the consent kernel's PLATFORM_CONTROLLER_NAME and "is this name the
 *  platform's own" is its controllerStatementKey (lib/kernel/compliance/consent-component.ts, lane 159E1's short form lines), so
 *  the legal page and every form name the same controller for the same site. A "tenant" site whose name IS the platform's
 *  resolves as the platform, exactly as the form line does. */
export function resolvePrivacyController(site: PrivacySite): { controller: string; processor: string | null; noticeKey: "platform_privacy_notice" | "consumer_privacy_notice"; sentence: string } {
  const platform = PLATFORM_CONTROLLER_NAME
  const named = site.kind === "tenant" ? site.brokerageName?.trim() || null : null
  if (site.kind === "platform" || (named !== null && controllerStatementKey(named) === "controller_statement_platform")) {
    return { controller: platform, processor: null, noticeKey: "platform_privacy_notice", sentence: `${platform} is responsible for the personal information collected on this site and in your account.` }
  }
  return {
    controller: named ?? "The brokerage that runs this site", processor: platform, noticeKey: "consumer_privacy_notice",
    sentence: `${named ?? "The brokerage that runs this site"} is responsible for the personal information collected on this site. ${platform} provides the software and processes that information only on ${named ?? "the brokerage"}'s instructions.`,
  }
}
