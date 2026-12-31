// lib/platform/platform-legal-record.ts
// ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// THE PLATFORM COMPANY'S LEGAL RECORD (legal r4, P1 and P2.5). The facts that fill the platform's own fields in its legal texts
// — who the company is, where it is organized, where notices go, and the courts — are ONE record, platform_settings.legal_record,
// apart from the brand kit. The brand kit (platform_settings.product_brand) is written by platform MARKETING staff; a binding
// term must never move when a marketer saves a colour. This record is written only by a superadmin, after a fresh sign-in, and
// every change leaves the old value, the new value and who changed it (app/actions/superadmin/platform-legal-record.ts).
//
// BUILT (nothing held these): the governing law and the forum (r3c/r3e) and the company's legal name (159E2) were brand-kit
// keys, so the marketing door could rewrite them (review of a58147f2b, P1); PLATFORM_NOTICE_EMAIL and
// PLATFORM_ENTITY_TYPE_AND_STATE had no store at all (P2.5). Their one reader is lib/legal/subscription-agreement.ts
// loadPlatformLegalFieldValues; the company's legal name also signs the platform's own email (lib/platform/product-brand.ts
// loadProductBrand projects it — one spelling).
//
// A value the record does not hold is null, never guessed: the text keeps its blank and binds no one.

import { US_STATES } from "@/lib/constants/us-states"

export interface PlatformLegalRecord {
  /** PLATFORM_LEGAL_ENTITY — the registered legal name on the company's formation record. */
  legalEntityName: string | null
  /** PLATFORM_ENTITY_TYPE_AND_STATE — the entity type and state of formation, as the text reads after "a" ("Florida limited liability company"). */
  entityTypeAndState: string | null
  /** PLATFORM_NOTICE_ADDRESS — the postal address for legal notices. */
  noticeAddress: string | null
  /** PLATFORM_NOTICE_EMAIL — the staffed mailbox for legal notices, cancellations and paper-copy requests. */
  noticeEmail: string | null
  /** The US state (or the District of Columbia) the company is organized in: GOVERNING_LAW, and the state half of VENUE. */
  stateOfOrganization: string | null
  /** The county of the company's main office in that state: the county half of VENUE. */
  mainOfficeCounty: string | null
  /** FEDERAL_VENUE — the federal district court for the district that includes that county, as the court names itself. */
  federalDistrictCourt: string | null
}

/** The record's keys, in the order the record screen shows them. */
export const PLATFORM_LEGAL_RECORD_KEYS = [
  "legalEntityName", "entityTypeAndState", "noticeAddress", "noticeEmail", "stateOfOrganization", "mainOfficeCounty", "federalDistrictCourt",
] as const satisfies ReadonlyArray<keyof PlatformLegalRecord>

/** What each key is, in the words the record screen and the evidence use. */
export const PLATFORM_LEGAL_RECORD_LABELS: Readonly<Record<keyof PlatformLegalRecord, string>> = {
  legalEntityName: "Registered legal name",
  entityTypeAndState: "Entity type and state of formation (as it reads after \"a\", e.g. Florida limited liability company)",
  noticeAddress: "Postal address for legal notices",
  noticeEmail: "Email address for legal notices",
  stateOfOrganization: "State of organization",
  mainOfficeCounty: "County of the main office",
  federalDistrictCourt: "Federal district court for that county",
}

const EMPTY: PlatformLegalRecord = {
  legalEntityName: null, entityTypeAndState: null, noticeAddress: null, noticeEmail: null, stateOfOrganization: null, mainOfficeCounty: null, federalDistrictCourt: null,
}

/** The states a company can be organized in: the fifty (lib/constants/us-states.ts, the one list) and the District of Columbia. */
const ORGANIZING_STATES: ReadonlySet<string> = new Set([...US_STATES.map((s) => s.name), "District of Columbia"])

const collapse = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "")
const placeName = (v: unknown, max: number): string | null => { const t = collapse(v); return t && t.length <= max && /^[A-Za-z][A-Za-z .'-]*$/.test(t) ? t : null }
const plainText = (v: unknown, max: number): string | null => { const t = collapse(v); return t && t.length <= max && !/[<>{}\[\]\\]/.test(t) ? t : null }

/** One key's value as the record keeps it — or null when the value is not one the record may hold (never a guessed repair). */
function keyValue(key: keyof PlatformLegalRecord, v: unknown): string | null {
  switch (key) {
    case "legalEntityName": return plainText(v, 120)
    // Read after the article the text already carries ("a [[PLATFORM_ENTITY_TYPE_AND_STATE]]"), so it never starts with one.
    case "entityTypeAndState": { const t = placeName(v, 120); return t && !/^(a|an|the)\s/i.test(t) ? t : null }
    case "noticeAddress": return plainText(v, 300)
    case "noticeEmail": { const t = collapse(v).toLowerCase(); return t.length <= 254 && /^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(t) ? t : null }
    case "stateOfOrganization": { const t = placeName(v, 40); return t && ORGANIZING_STATES.has(t) ? t : null }
    case "mainOfficeCounty": return placeName(v, 60)
    case "federalDistrictCourt": { const t = placeName(v, 120); return t && /^United States District Court for the /.test(t) ? t : null }
  }
}

/** PURE — the record from what is stored: each key kept only when it is a value the record may hold, else null (not on file). */
function resolvePlatformLegalRecord(raw: unknown): PlatformLegalRecord {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>
  const out = { ...EMPTY }
  for (const k of PLATFORM_LEGAL_RECORD_KEYS) out[k] = keyValue(k, r[k])
  return out
}

/** PURE — the next record from the current one and a change. A key given a value the record may not hold is refused by name
 *  (nothing is written); a key given null or "" is cleared; a key not given keeps its value. */
export function nextPlatformLegalRecord(current: PlatformLegalRecord, change: Partial<Record<keyof PlatformLegalRecord, string | null>>): { ok: true; record: PlatformLegalRecord } | { ok: false; error: string } {
  const next = { ...current }, refused: string[] = []
  for (const k of PLATFORM_LEGAL_RECORD_KEYS) {
    if (!(k in change) || change[k] === undefined) continue
    const given = change[k]
    if (given === null || collapse(given) === "") { next[k] = null; continue }
    const v = keyValue(k, given)
    if (v === null) refused.push(PLATFORM_LEGAL_RECORD_LABELS[k].replace(/ \(.*$/, "").toLowerCase())
    else next[k] = v
  }
  if (refused.length) return { ok: false, error: `Not saved — ${refused.join(", ")}: not a value the legal record can hold (a state must be one of the fifty or the District of Columbia; a federal court is named "United States District Court for the …"; an email is one mailbox). Nothing was changed.` }
  return { ok: true, record: next }
}

/** PURE — what changed, key by key, old value and new (the evidence a change leaves). */
export function platformLegalRecordChanges(before: PlatformLegalRecord, after: PlatformLegalRecord): Array<{ key: keyof PlatformLegalRecord; from: string | null; to: string | null }> {
  return PLATFORM_LEGAL_RECORD_KEYS.filter((k) => before[k] !== after[k]).map((k) => ({ key: k, from: before[k], to: after[k] }))
}

export type PlatformLegalRecordRead =
  | { ok: true; record: PlatformLegalRecord; rowId: string | null; updatedAt: string | null }
  | { ok: false; error: string }

/** The key the record keeps its own last-change time under (inside legal_record, so a brand save — which stamps the settings
 *  row's updated_at — never makes a legal change look stale, and a legal change is compared with the record alone). */
export const PLATFORM_LEGAL_RECORD_STAMP = "recordedAt"

/** Read the record from the platform settings singleton (the service client the caller holds). A refused read — the column not yet
 *  added (database change m1612), or any other refusal — is { ok: false }, and the caller treats every value as not on file.
 *  `updatedAt` is the record's own last-change time (null before its first change in the product). */
export async function loadPlatformLegalRecord(svc: { from: (t: string) => any }): Promise<PlatformLegalRecordRead> {
  try {
    const { data, error } = await svc.from("platform_settings").select("id, legal_record").limit(1).maybeSingle()
    if (error) return { ok: false, error: `The platform legal record could not be read: ${error.message}` }
    const row = (data ?? null) as { id?: string | null; legal_record?: unknown } | null
    const stamp = row?.legal_record && typeof row.legal_record === "object" ? (row.legal_record as Record<string, unknown>)[PLATFORM_LEGAL_RECORD_STAMP] : null
    return { ok: true, record: resolvePlatformLegalRecord(row?.legal_record), rowId: row?.id ?? null, updatedAt: typeof stamp === "string" && stamp ? stamp : null }
  } catch (e) {
    return { ok: false, error: `The platform legal record could not be read: ${e instanceof Error ? e.message : String(e)}` }
  }
}
