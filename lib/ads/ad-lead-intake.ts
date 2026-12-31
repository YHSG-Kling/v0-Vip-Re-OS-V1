/**
 * lib/ads/ad-lead-intake.ts
 *
 * Wave 41 — paid-ad LEAD-FORM intake. A Meta/Google lead-ad form submission is
 * an identifiable person asking to hear back, so it lands on the canonical
 * CONTACT (C8), never an unconsented `leads` row. Wave 148: the TCPA consent is
 * recorded ONLY with the platform's own disclosure wording (consentText) — the
 * submission alone is not a phone consent anyone can show (ruling 3).
 *
 * Idempotent on (brokerage_id, email|phone). Not server-only — never import from
 * a client component.
 */
import { createServiceClient } from "@/lib/supabase/service"
import { decryptSecretFields, encryptSecret } from "@/lib/security/secret-crypto"
// NOTE: `queueContactEnrichment` is imported DYNAMICALLY at its call site below,
// not statically at module scope. lib/enrichment/contact-enrichment-core.ts is
// `server-only` (it holds the service client and the paid PeopleData/OSINT
// clients), and a static import here would pull that into every module graph
// that reaches this file — including the plain `tsx` guard simulators, which are
// not a server component and crash on `server-only` at load. lib/kernel/crm.ts
// already used the dynamic form for exactly this reason; these call sites were
// the inconsistency. The queue call is best-effort and already awaited/voided,
// so deferring the import costs nothing.

export interface AdLeadInput {
  brokerageId: string
  agentId?:    string | null
  firstName?:  string | null
  lastName?:   string | null
  email?:      string | null
  phone?:      string | null
  platform?:   string                 // 'facebook' | 'instagram' | 'google' | ...
  formId?:     string | null
  consentText?: string | null
  ip?:         string | null
  userAgent?:  string | null
  /** Wave 147 (C8): the provider's own submission id (Meta leadgen_id) — a webhook retry carries it verbatim, so the consent
   *  record is written once per submission. */
  submissionRef?: string | null
  /** Wave 150 (150U): what the OS knows about the form's own legal content — 'verified' (a person compared it with the live
   *  form), 'unknown' (fetched or not, never verified), 'not_provided' (the form carries none), 'unreadable'. Evidence only;
   *  the consent rests on `consentText`, which the by-reference path fills ONLY from a verified row. */
  legalContentStatus?: "verified" | "unknown" | "not_provided" | "unreadable" | null
  /** The privacy-policy link the form showed (m978 privacy_policy_url) — evidence beside the disclosure, never consent itself. */
  privacyPolicyUrl?: string | null
  /** Why the form's legal content could not be fetched (m978 fetch_error) — so an 'unknown' status names its cause. */
  legalContentFetchError?: string | null
  /** ROUTE TO WHO PAID (OI-W160-2): the Meta campaign the lead itself names, and whether Meta says it was a paid click. */
  paidSource?: import("@/lib/lead-assignment/paid-source-owner").PaidSourceRef | null
}

export interface AdLeadResult { ok: boolean; contactId?: string; created?: boolean; reason?: string; refused?: string }

/**
 * Create or update a CONSENTED contact from an ad lead-form submission, and write
 * the consent audit event. The form submission is the consent — we stamp
 * tcpa_consent=true with source 'ad_lead_form'. Best-effort de-dupe by email then
 * phone within the brokerage.
 */
export async function ingestConsentedAdLead(
  input: AdLeadInput,
  client?: ReturnType<typeof createServiceClient>,
): Promise<AdLeadResult> {
  const supabase = client ?? createServiceClient()
  if (!input.brokerageId) return { ok: false, reason: "missing brokerageId" }
  if (!input.email && !input.phone) return { ok: false, reason: "need an email or phone" }

  // ONE DOOR (wave 148, lane 148B — owner ruling 4; lane 147A / 147Z Still open 1 — the "DUPLICATED upsert half").
  // TOMBSTONE (orphan doctrine §1.1): the email-then-phone lookup (errors unread), the consent-column UPDATE / contacts
  // INSERT, the enrichment queue call and the separate record-half call that stood here were a SECOND upsert of a consented
  // person. Merged onto THE one survivor — lib/contact-pipeline/contact-capture.ts captureConsentedContact (C8) →
  // captureContact — riding THIS intake's injected client (the webhook's / reconciler's service client). Preserved: the
  // tenant is the page credential's (the caller resolved it), contact_type NULL (intent not yet known — owner ruling 3), source `ad_lead_form:<platform>`, the
  // agent hint, idempotency per provider submission (Meta leadgen id → C8's key, so a webhook retry records nothing twice),
  // the consent IP, enrichment, the welcome, the AI ISA desk.
  //
  // CONSENT IS NEVER FABRICATED (wave 148 — owner ruling 3). TOMBSTONE: with no platform disclosure captured, this door
  // stamped tcpa_consent = true with a sentence it WROTE ITSELF ("Submitted a … lead form agreeing to be contacted") — a
  // TCPA consent whose wording nobody saw. A phone / email consent is now recorded only with the platform's OWN disclosure
  // text (`consentText`, the form's legal content). Without it the person still lands on the canonical contact (they are
  // identifiable and asked to hear back), but no consent is claimed — fail closed, the same reading lane 147A gave the embed.
  // Owner review: fetching the form's legal_content through the Meta adapter (lane-147A Still open 4) is what re-arms texting.
  const disclosure = (input.consentText ?? "").trim() || null
  const consents = disclosure
    ? [
        ...(input.phone ? [{ family: "phone" as const, given: true, text: disclosure, textVersion: `ad_form:${input.platform ?? "paid_ad"}`, purposes: ["requested_information" as const] }] : []),
        ...(input.email ? [{ family: "email" as const, given: true, text: disclosure, textVersion: `ad_form:${input.platform ?? "paid_ad"}`, purposes: ["requested_information" as const] }] : []),
      ]
    : [{ family: (input.phone ? "phone" : "email") as "phone" | "email", given: false, text: null, textVersion: "ad_form:platform_disclosure_not_captured" }]

  const { captureConsentedContact } = await import("@/lib/contact-pipeline/contact-capture")
  const c8 = await captureConsentedContact({
    brokerageId: input.brokerageId,
    ownerAgentId: input.agentId ?? null,
    paidSource: input.paidSource ?? null,
    source: `ad_lead_form:${input.platform ?? "meta"}`,
    // TOMBSTONE (wave 149, lane 149A — owner ruling 3, m935): `contact_type: "lead"` stood here. 'lead' is the acquisition
    // ladder's TABLE, not an intent; an ad-form submitter's intent is not yet known, so contact_type stays NULL (omitted).
    first_name: input.firstName?.trim() || null,
    last_name: input.lastName?.trim() || null,
    email: input.email?.trim().toLowerCase() || null,
    phone: input.phone ?? null,
    consents,
    intake: {
      channel: "ad_form",
      evidence: {
        platform: input.platform ?? null, form_id: input.formId ?? null, submission_ref: input.submissionRef ?? null,
        ip: input.ip ?? null, user_agent: input.userAgent ?? null, platform_disclosure_captured: !!disclosure,
        platform_legal_content_status: input.legalContentStatus ?? "unknown",
        platform_privacy_policy_url: input.privacyPolicyUrl ?? null,
        platform_legal_content_fetch_error: input.legalContentFetchError ?? null,
      },
    },
  }, { client: supabase })
  for (const w of c8.warnings) console.warn(`[ad-lead-intake] consented intake: ${w}`)
  if (!c8.ok || !c8.contactId) return { ok: false, reason: c8.reason ?? c8.refused ?? "capture failed", refused: c8.refused }
  return { ok: true, contactId: c8.contactId, created: c8.action === "created" && !c8.replay }
}

// ── Meta leadgen-by-reference (ONE path for the webhook AND the reconciler) ──

export interface MetaLeadField { name: string; values: string[] }

/** PURE: first value for any of the given field names (case-insensitive). */
export function pickMetaField(fields: MetaLeadField[], ...names: string[]): string | null {
  for (const n of names) {
    const f = fields.find((x) => x.name?.toLowerCase() === n)
    if (f?.values?.[0]) return f.values[0]
  }
  return null
}

export type MetaLeadStage = "ambiguous_page" | "no_credential" | "no_fields" | "graph_error" | "capture_failed" | "rejected" | "ingested"

/**
 * Resolve + ingest ONE Meta lead by reference. Used by the leadgen webhook
 * AND the ingress reconciler (replaying a parked lead), so the two paths can
 * never drift. Idempotent end to end (ingestConsentedAdLead de-dupes on
 * email/phone). The stage tells the caller exactly where it stopped:
 *   no_credential — the page isn't mapped to a brokerage (yet)
 *   graph_error   — transient Graph API failure (retryable)
 *   no_fields     — the lead's field_data isn't available (yet)
 *   ambiguous_page — two tenants map this Page: parked, an exception raised for each
 *   capture_failed — the lead was read but could not be saved this time (retryable)
 *   rejected      — terminal: no email / phone, or not an identifiable person
 *   ingested      — the consented contact exists
 */
export async function ingestMetaLeadByRef(
  svc: ReturnType<typeof createServiceClient>,
  input: {
    pageId: string
    leadgenId?: string | null
    formId?: string | null
    /** inline field_data (tests / replays that captured it) — skips the Graph fetch */
    inlineFields?: MetaLeadField[] | null
  },
): Promise<{ ok: boolean; stage: MetaLeadStage; brokerageId?: string; contactId?: string }> {
  // THE PAGE MAP: `platform_credentials.account_id` is the AD ACCOUNT, so the Pages a connect listed are recorded in config
  // (`page_<pageId>`, with the Page token encrypted beside it — connectMetaLeadPages). account_id stays as the legacy match.
  const pageId = String(input.pageId ?? "").replace(/[^A-Za-z0-9_-]/g, "")
  const credentialRows = () => svc.from("platform_credentials").select("brokerage_id, owner_type, owner_id, access_token, config").eq("platform", "facebook")
  let found = await credentialRows().not(`config->>page_${pageId}`, "is", null)
  if (!found.error && !found.data?.length) found = await credentialRows().eq("account_id", input.pageId)
  // Wave 150 (150U): a REFUSED credential read is a transient failure (retryable, parked), never "this page is not mapped".
  if (found.error) {
    console.error(`[ad-lead-intake] page credential read refused for page ${input.pageId}: ${found.error.message}`)
    return { ok: false, stage: "graph_error" }
  }
  const matches = (found.data ?? []) as Array<{ brokerage_id?: string; access_token?: string; owner_type?: string | null; owner_id?: string | null; config?: Record<string, string> | null }>
  const tenants = [...new Set(matches.map((m) => m.brokerage_id).filter((b): b is string => !!b))]
  // TWO TENANTS, ONE PAGE: never choose by row order.
  if (tenants.length > 1) {
    const { raisePaidException } = await import("@/lib/lead-assignment/paid-source-owner")
    for (const t of tenants) await raisePaidException(svc, t, `meta_page:${pageId}`, "paid_page_collision", `Facebook Page ${input.pageId} is connected by more than one account; its lead forms are parked until only one holds it`)
    console.error(`[ad-lead-intake] Page ${input.pageId} is mapped by ${tenants.length} tenants — lead parked`)
    return { ok: false, stage: "ambiguous_page" }
  }
  const row = matches[0] ?? null
  const c = decryptSecretFields(row, ["access_token"])
  if (!c?.brokerage_id) return { ok: false, stage: "no_credential" }
  // The Page token is opened by THE ONE credentials reader, pinned to the owner of the row this Page matched.
  let pageToken: string | null = null
  if (c.config?.[`page_token_${pageId}`]) {
    const { readOwnerConfig } = await import("@/lib/connections/resolve-scoped")
    const read = await readOwnerConfig({ ownerType: (row?.owner_type ?? "brokerage") as "agent" | "team" | "brokerage", ownerId: row?.owner_id ?? c.brokerage_id }, "facebook", [`page_token_${pageId}`], svc)
    if (read.status === "unreadable") {
      console.error(`[ad-lead-intake] Page token read refused for page ${input.pageId}: ${read.detail}`)
      return { ok: false, stage: "graph_error" }
    }
    pageToken = read.status === "found" ? String(read.config?.[`page_token_${pageId}`] ?? "") || null : null
  }
  const token = pageToken || c.access_token

  let fields: MetaLeadField[] = Array.isArray(input.inlineFields) ? input.inlineFields : []
  let paidSource: import("@/lib/lead-assignment/paid-source-owner").PaidSourceRef | null = null
  if (fields.length === 0 && input.leadgenId && token) {
    // Wave 71A: routes through the official `facebook-nodejs-business-sdk`
    // adapter (lib/providers/meta/client.ts) instead of a raw `fetch`.
    const { graphGet } = await import("@/lib/providers/meta/client")
    const res = await graphGet<{ field_data?: MetaLeadField[]; campaign_id?: string; created_time?: string; is_organic?: boolean }>(
      token, [input.leadgenId], { fields: "field_data,ad_id,adset_id,campaign_id,created_time,is_organic" })
    if (!res.ok) return { ok: false, stage: "graph_error", brokerageId: c.brokerage_id }
    fields = res.data?.field_data ?? []
    if (res.data?.campaign_id) paidSource = { via: "meta", externalCampaignId: res.data.campaign_id, createdTime: res.data.created_time ?? null, isOrganic: res.data.is_organic ?? null }
  }
  if (fields.length === 0) return { ok: false, stage: "no_fields", brokerageId: c.brokerage_id }

  // THE FORM'S OWN LEGAL CONTENT (wave 150, lane 150U): fetched once per (tenant, form), stored UNKNOWN until a person verifies
  // it against the live form; only verified wording becomes this lead's consent text.
  const legal = input.formId
    ? await resolveAdFormLegalContent(svc, { brokerageId: c.brokerage_id, platform: "facebook", formId: input.formId, accessToken: token ?? null })
    : { status: "unknown" as const, consentText: null, privacyPolicyUrl: null, fetchError: null }

  const res = await ingestConsentedAdLead({
    brokerageId: c.brokerage_id,
    firstName:   pickMetaField(fields, "first_name", "full_name", "name"),
    lastName:    pickMetaField(fields, "last_name"),
    email:       pickMetaField(fields, "email"),
    phone:       pickMetaField(fields, "phone_number", "phone"),
    platform:    "facebook",
    formId:      input.formId ?? null,
    submissionRef: input.leadgenId ?? null,
    consentText: legal.consentText,
    legalContentStatus: legal.status,
    privacyPolicyUrl: legal.privacyPolicyUrl,
    legalContentFetchError: legal.fetchError,
    paidSource,
  }, svc)
  if (!res.ok) {
    // Terminal only when the person can never be saved; a refused read or write is retried (the reconciler replays it).
    const terminal = res.reason === "need an email or phone" || res.refused === "not_identifiable"
    if (!terminal) console.error(`[ad-lead-intake] lead ${input.leadgenId ?? "?"} not captured (will be retried): ${res.reason}`)
    return { ok: false, stage: terminal ? "rejected" : "capture_failed", brokerageId: c.brokerage_id }
  }
  return { ok: true, stage: "ingested", brokerageId: c.brokerage_id, contactId: res.contactId }
}

// ── The Pages a Meta connect can receive leads from ──────────────────────────────────────────────────────────────────

export interface MetaLeadPage { id: string; name: string; token: string }

/**
 * At connect time, BEFORE the credential is saved: list every Page the person manages and return the config that maps a Page to
 * this connection (`page_<id>`, Page token encrypted). A Page another tenant already holds is refused. Subscribes NOTHING:
 * subscribeMetaLeadPages runs only after the save, so a failed save leaves no subscription behind.
 */
export async function connectMetaLeadPages(userToken: string, brokerageId: string | null, svc: ReturnType<typeof createServiceClient>): Promise<{ config: Record<string, string>; pages: MetaLeadPage[]; problem: string | null }> {
  const { graphGet } = await import("@/lib/providers/meta/client")
  const config: Record<string, string> = {}
  const pages: MetaLeadPage[] = []
  const problems: string[] = []
  // NEEDS RECONNECT: a permission the person did not grant is named, or lead forms silently never arrive.
  const granted = await graphGet<{ data?: Array<{ permission: string; status: string }> }>(userToken, ["me", "permissions"], {})
  if (!granted.ok) problems.push(`the granted permissions could not be checked (${granted.error})`)
  else {
    const has = new Set((granted.data?.data ?? []).filter((p) => p.status === "granted").map((p) => p.permission))
    const missing = ["pages_show_list", "pages_read_engagement", "leads_retrieval", "pages_manage_metadata"].filter((p) => !has.has(p))
    if (missing.length) problems.push(`needs reconnect: permission not granted (${missing.join(", ")})`)
  }
  let after: string | undefined
  for (let page = 0; page < 20; page++) {
    const res = await graphGet<{ data?: Array<{ id: string; name?: string; access_token?: string }>; paging?: { cursors?: { after?: string }; next?: string } }>(
      userToken, ["me", "accounts"], { fields: "id,name,access_token", limit: 100, ...(after ? { after } : {}) })
    if (!res.ok) { problems.push(`the Pages could not be listed (${res.error})`); break }
    for (const p of res.data?.data ?? []) {
      if (!p.id || !p.access_token) { problems.push(`Page ${p.name ?? p.id ?? "?"} gave no Page token`); continue }
      const held = await svc.from("platform_credentials").select("brokerage_id").eq("platform", "facebook").not(`config->>page_${String(p.id).replace(/[^A-Za-z0-9_-]/g, "")}`, "is", null)
      if (held.error) { problems.push(`Page ${p.name ?? p.id} was not connected: whether another account holds it could not be checked`); continue }
      if (((held.data ?? []) as Array<{ brokerage_id?: string | null }>).some((r) => !!r.brokerage_id && r.brokerage_id !== brokerageId)) {
        problems.push(`Page ${p.name ?? p.id} was not connected: another account already receives its lead forms`)
        continue
      }
      config[`page_${p.id}`] = p.name || p.id
      const enc = encryptSecret(p.access_token)
      if (enc) config[`page_token_${p.id}`] = enc
      pages.push({ id: p.id, name: p.name || p.id, token: p.access_token })
    }
    after = res.data?.paging?.next ? res.data.paging.cursors?.after : undefined
    if (!after) break
  }
  if (pages.length === 0 && problems.length === 0) problems.push("no Facebook Page was shared, so lead forms cannot be received")
  return { config, pages, problem: problems.length ? problems.join("; ").slice(0, 500) : null }
}

/** AFTER the credential is saved: subscribe each Page to `leadgen`. Returns what is NOT subscribed. */
export async function subscribeMetaLeadPages(pages: MetaLeadPage[]): Promise<string | null> {
  const { graphPost } = await import("@/lib/providers/meta/client")
  const problems: string[] = []
  for (const p of pages) {
    const sub = await graphPost(p.token, [p.id, "subscribed_apps"], { subscribed_fields: "leadgen" })
    if (!sub.ok) problems.push(`Page ${p.name} is not subscribed to lead forms (${sub.error})`)
  }
  return problems.length ? problems.join("; ").slice(0, 500) : null
}

// ── The form's legal content: UNKNOWN until verified (wave 150, lane 150U; m978) ──────────────────────────────────────────

type LegalContentStatus = "verified" | "unknown" | "not_provided" | "unreadable"
interface LegalContentRow { legal_content_status?: string | null; disclosure_text?: string | null; checkbox_keys?: string[] | null; privacy_policy_url?: string | null; fetch_error?: string | null }

/**
 * PURE — the consent wording a stored legal-content row may lend a lead: ONLY a VERIFIED row with disclosure text and no
 * checkboxes. A form with checkboxes records a per-lead answer this OS does not read yet (the lead's
 * `custom_disclaimer_responses` is an unverified field), so its wording proves nothing about THIS person — no consent.
 */
function consentTextFromLegalRow(row: LegalContentRow | null): string | null {
  if (!row || row.legal_content_status !== "verified") return null
  if ((row.checkbox_keys ?? []).length > 0) return null
  const text = (row.disclosure_text ?? "").trim()
  return text || null
}

type FetchedLegal = { ok: true; legal: import("@/lib/ads/connectors/meta").MetaLeadFormLegalContent | null } | { ok: false; error: string }

/**
 * The stored row for (tenant, platform, form), fetched from Meta and written as 'unknown' / 'not_provided' the first time.
 * Never throws; never overwrites a verified row (insert only — a 23505 re-reads the winner). Until m978 is applied the read
 * is refused and the answer is 'unreadable' with no consent, exactly the pre-150 behaviour.
 */
async function resolveAdFormLegalContent(
  svc: ReturnType<typeof createServiceClient>,
  p: { brokerageId: string; platform: string; formId: string; accessToken: string | null },
): Promise<{ status: LegalContentStatus; consentText: string | null; privacyPolicyUrl: string | null; fetchError: string | null }> {
  const readRow = async () => svc.from("ad_lead_form_legal_content")
    .select("legal_content_status, disclosure_text, checkbox_keys, privacy_policy_url, fetch_error")
    .eq("brokerage_id", p.brokerageId).eq("platform", p.platform).eq("form_id", p.formId).maybeSingle()
  const first = await readRow()
  if (first.error) {
    console.warn(`[ad-lead-intake] form legal content unreadable (${p.formId}) — no consent recorded from it: ${first.error.message}`)
    return { status: "unreadable", consentText: null, privacyPolicyUrl: null, fetchError: first.error.message }
  }
  if (first.data) {
    const row = first.data as LegalContentRow
    return { status: (row.legal_content_status as LegalContentStatus) ?? "unknown", consentText: consentTextFromLegalRow(row), privacyPolicyUrl: row.privacy_policy_url ?? null, fetchError: row.fetch_error ?? null }
  }
  let fetched: FetchedLegal = { ok: false, error: "no access token" }
  if (p.accessToken) {
    const { fetchMetaLeadFormLegalContent } = await import("@/lib/ads/connectors/meta")
    fetched = await fetchMetaLeadFormLegalContent(p.accessToken, p.formId)
  }
  const legal = fetched.ok ? fetched.legal : null
  const status: LegalContentStatus = fetched.ok && !legal ? "not_provided" : "unknown"
  const { error: insertError } = await svc.from("ad_lead_form_legal_content").insert({
    brokerage_id: p.brokerageId,
    platform: p.platform,
    form_id: p.formId,
    disclosure_text: legal?.disclosureText ?? null,
    checkbox_keys: legal?.checkboxKeys ?? [],
    privacy_policy_url: legal?.privacyPolicyUrl ?? null,
    legal_content_status: status,
    fetch_error: fetched.ok ? null : fetched.error,
  })
  if (insertError && (insertError as { code?: string }).code === "23505") {
    const again = await readRow()
    if (again.error || !again.data) return { status: "unreadable", consentText: null, privacyPolicyUrl: null, fetchError: again.error?.message ?? "the stored row vanished after a replayed insert" }
    const row = again.data as LegalContentRow
    return { status: (row.legal_content_status as LegalContentStatus) ?? "unknown", consentText: consentTextFromLegalRow(row), privacyPolicyUrl: row.privacy_policy_url ?? null, fetchError: row.fetch_error ?? null }
  }
  if (insertError) console.warn(`[ad-lead-intake] form legal content NOT stored (${p.formId}): ${insertError.message}`)
  // A row this call just wrote is never 'verified' — no consent from it.
  return { status, consentText: null, privacyPolicyUrl: legal?.privacyPolicyUrl ?? null, fetchError: fetched.ok ? null : fetched.error }
}
