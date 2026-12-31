import type { SupabaseClient } from "@supabase/supabase-js"

/**
 * PRIVATE-DOCUMENT LINKS — SIGN ON READ (wave 154, lane 154M; open-loop rows 146A-SO-02 / 146Z-NC-02).
 *
 * The sensitive document buckets (offer-documents, transaction-documents, client-documents, documents, agent-documents …)
 * are deliberately NOT public (m278), so `getPublicUrl` returns a URL that 403s and a signed URL is the access primitive.
 *
 * WHAT CHANGED. Until wave 154 the signer defaulted to a TEN-YEAR lifetime because the write-time callers PERSISTED the
 * signed URL into a row (transaction_documents.storage_url, client_documents.document_url, offers.offer_document_url,
 * agent_licenses.document_url …). A stored bearer link keeps working for ten years after the person's access is revoked
 * and it bypasses every storage policy. The end-state this header used to promise is now the code:
 *
 *   · A ROW STORES A REFERENCE, never a link: `docref://<bucket>/<object path>` (toDocumentRef). It is not http(s), so a
 *     browser cannot open it and a server `fetch` refuses it — a reader that forgets to resolve it fails CLOSED.
 *   · ONE PARSER (parseDocumentRef) reads that spelling AND an old-style Supabase signed URL (backward compatibility without
 *     trust: bucket + path are extracted, the stored token is discarded and never served or forwarded).
 *   · A PERSON VIEWS through ONE same-origin door, `/api/documents/open?ref=…` (documentOpenHref → app/api/documents/open/
 *     route.ts → openDocumentReference below): tenant from the SESSION, the ROW located by its reference inside that tenant,
 *     the existing access rule for that row's kind applied, then a 302 to a signed URL that lives DOC_VIEW_TTL_SECONDS.
 *   · A SERVER-SIDE consumer that needs bytes or hands a link to a provider resolves at use time (resolveDocumentLink
 *     — the connector gateway's asset-download does that for every byte consumer) with the shortest lifetime that use needs.
 *   · The signer accepts no lifetime above DOC_LINK_TTL_CEILING_SECONDS; a caller asking for more is CLAMPED to it.
 *
 * TOMBSTONE (§1): `DOC_URL_TTL_SECONDS` (60·60·24·365·10, the ten-year write-time default) is DELETED. Survivors:
 * DOC_LINK_TTL_CEILING_SECONDS / DOC_VIEW_TTL_SECONDS below for a lifetime, toDocumentRef below for what a row stores.
 *
 * This module has NO runtime imports on purpose: the pure helpers are used by client components on hot pages, and the door
 * logic takes every query and rule as an injected dependency so the route wires them and a proof can drive them.
 */

// ─── lifetimes ───────────────────────────────────────────────────────────────

/**
 * THE CEILING — no signed link to a private document lives longer than one hour. One hour is the longest single legitimate
 * use in the tree: an e-sign provider or an AI extractor that receives a link and fetches it asynchronously
 * (lib/esign/dispatch-packet.ts already used 60·60). Every in-app view is shorter (DOC_VIEW_TTL_SECONDS), and anything that
 * needs the document later mints again through the door instead of holding a link.
 */
export const DOC_LINK_TTL_CEILING_SECONDS = 60 * 60

/** A person's click through the door: the browser follows the 302 at once; five minutes covers a slow PDF viewer. */
export const DOC_VIEW_TTL_SECONDS = 5 * 60

/** A server-side byte fetch that happens immediately after signing (extractors, comparisons). */
export const DOC_FETCH_TTL_SECONDS = 2 * 60

/**
 * WAVE 159 RESUME (lane 159A0b — owner ruling OC-9, 2026-12-07, ADDENDUM §E/§K: "A weekly audio-brief signed link expires
 * after 48 hours (not one hour); no permanent public media URL, revocation invalidates it immediately"). THE ONE CONSTANT for
 * the weekly brief's listening window. It is NOT a storage-link lifetime and does not raise the ceiling above: the brief's
 * link is the open DOOR (sign-in required, the recipient only), which re-reads the brief's row on every click and only then
 * mints a DOC_VIEW_TTL_SECONDS storage link (R-12: never past the window's close). The window is measured from the record's
 * ORIGINAL issue (the earlier of `metadata.issued_at` and the row's `created_at`); a `metadata.revoked_at` closes it at once,
 * for good — a record is never re-issued, and a closed record naming an object keeps that object closed at the door.
 */
export const WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS = 48 * 60 * 60
/** generated_documents.document_type of the weekly audio brief (lib/kernel/week-in-review.ts writes it; no CHECK on the column). */
export const WEEK_REVIEW_AUDIO_DOCUMENT_TYPE = "week_review_audio"

/**
 * PURE. The ORIGINAL issue time of the record (ms), or NaN. R-12: the window runs from when the record was issued, and nothing
 * written later can move it forward — so it is the EARLIER of `metadata.issued_at` (which the record must carry) and the row's
 * own `created_at` (the insert's database default), when the door read it.
 */
function weekReviewAudioIssuedAt(row: { metadata?: unknown; created_at?: unknown }): number {
  const m = (row.metadata ?? null) as { issued_at?: unknown } | null
  const issued = typeof m?.issued_at === "string" ? Date.parse(m.issued_at) : NaN
  if (!Number.isFinite(issued)) return NaN
  const created = typeof row.created_at === "string" ? Date.parse(row.created_at) : NaN
  return Number.isFinite(created) ? Math.min(issued, created) : issued
}

/**
 * PURE. Is the weekly brief's door open NOW? The original issue + the one window, never past `revoked_at`; anything unreadable
 * is closed. Module-private (R-12): the door below is its one reader, and the proofs drive it THROUGH the door.
 */
function weekReviewAudioLinkState(row: { metadata?: unknown; created_at?: unknown }, now: Date): "open" | "expired" | "revoked" | "invalid" {
  const m = (row.metadata ?? null) as { issued_at?: unknown; revoked_at?: unknown } | null
  if (m && m.revoked_at != null && m.revoked_at !== "") return "revoked"
  const issued = weekReviewAudioIssuedAt(row)
  if (!Number.isFinite(issued)) return "invalid"
  const t = now.getTime()
  // An issue time ahead of this clock beyond a small skew is not a window anyone granted (fail closed).
  if (t < issued - 5 * 60 * 1000) return "invalid"
  return t - issued < WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS * 1000 ? "open" : "expired"
}

/**
 * PURE. The whole seconds left in an OPEN brief's window (0 when it is not open). R-12: the storage link the door mints for the
 * brief lives the usual DOC_VIEW_TTL_SECONDS, but never past the close of the 48-hour window.
 */
function weekReviewAudioSecondsLeft(row: { metadata?: unknown; created_at?: unknown }, now: Date): number {
  if (weekReviewAudioLinkState(row, now) !== "open") return 0
  const left = weekReviewAudioIssuedAt(row) + WEEK_REVIEW_AUDIO_LINK_TTL_SECONDS * 1000 - now.getTime()
  return Math.max(0, Math.floor(left / 1000))
}

/** PURE. The lifetime the signer will actually request: positive integer, never above the ceiling (clamped, not trusted). */
export function clampDocLinkTtl(ttlSeconds: number | null | undefined): number {
  const n = typeof ttlSeconds === "number" && Number.isFinite(ttlSeconds) && ttlSeconds > 0 ? Math.floor(ttlSeconds) : DOC_VIEW_TTL_SECONDS
  return Math.min(Math.max(n, 1), DOC_LINK_TTL_CEILING_SECONDS)
}

type DocLinkResult = { ok: true; url: string; ttlSeconds: number | null } | { ok: false; reason: string }

/**
 * THE SIGNER. A short-lived signed URL for one object, or a refusal WITH ITS REASON — never a public fallback.
 * supabase-js RESOLVES a refusal (CLAUDE.md §3), so the error is read rather than reached past.
 */
export async function signDocumentLink(client: SupabaseClient, bucket: string, path: string, ttlSeconds?: number | null): Promise<DocLinkResult> {
  const ttl = clampDocLinkTtl(ttlSeconds)
  try {
    const { data, error } = await client.storage.from(bucket).createSignedUrl(path, ttl)
    if (error) return { ok: false, reason: `createSignedUrl refused for ${bucket}/${path}: ${error.message}` }
    if (!data?.signedUrl) return { ok: false, reason: `createSignedUrl returned no URL for ${bucket}/${path}` }
    return { ok: true, url: data.signedUrl, ttlSeconds: ttl }
  } catch (e) {
    return { ok: false, reason: `createSignedUrl threw for ${bucket}/${path}: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** The "" -on-failure shape older callers guard on. Same signer, same ceiling; the default is a VIEW lifetime. */
export async function signedDocUrl(
  client: SupabaseClient,
  bucket: "offer-documents" | "transaction-documents" | "client-documents" | (string & {}),
  path: string,
  ttlSeconds: number = DOC_VIEW_TTL_SECONDS,
): Promise<string> {
  const r = await signDocumentLink(client, bucket, path, ttlSeconds)
  if (!r.ok) {
    console.error(`[storage] ${r.reason}`)
    return ""
  }
  return r.url
}

// ─── the ONE reference format and its ONE parser ─────────────────────────────

const DOC_REF_PREFIX = "docref://"
export const DOCUMENT_OPEN_PATH = "/api/documents/open"
const BUCKET_RE = /^[a-z0-9][a-z0-9._-]{0,62}$/
/** An old-style Supabase signed (or authenticated) object URL. The public layout is NOT a private reference. */
const LEGACY_SIGNED_RE = /^https?:\/\/[^/?#\s]+\/storage\/v1\/object\/(?:sign|authenticated)\/([^/?#\s]+)\/([^?#\s]+)/i

type DocumentRef = { bucket: string; path: string; legacy: boolean }
/** The door URL, absolute or relative; group 1 = the url-encoded `ref` parameter. */
const DOOR_URL_RE = /^(?:https?:\/\/[^/?#\s]+)?\/api\/documents\/open\?(?:[^#\s]*&)?ref=([^&#\s]+)/i

function decodePath(encoded: string): string | null {
  const segs = encoded.split("/")
  const out: string[] = []
  for (const s of segs) {
    let d: string
    try { d = decodeURIComponent(s) } catch { return null }
    if (!d || d === "." || d === ".." || /[\u0000-\u001f]/.test(d)) return null
    out.push(d)
  }
  return out.length > 0 ? out.join("/") : null
}

/** PURE. What a row stores for a private-bucket object: a stable, non-secret reference (bucket + object path). */
export function toDocumentRef(bucket: string, path: string): string {
  const clean = String(path ?? "").replace(/^\/+/, "")
  if (!BUCKET_RE.test(bucket) || !clean || decodePath(clean.split("/").map(encodeURIComponent).join("/")) === null) {
    throw new Error(`toDocumentRef: not a storable object reference (${bucket}/${clean})`)
  }
  return DOC_REF_PREFIX + bucket + "/" + clean.split("/").map(encodeURIComponent).join("/")
}

/**
 * PURE. THE ONE PARSER. A `docref://` reference, or an old-style signed URL (legacy: true — its token is discarded), → bucket +
 * path. Anything else (a public media URL, a data: URL, an external link, junk) → null.
 */
export function parseDocumentRef(value: unknown): DocumentRef | null {
  if (typeof value !== "string") return null
  const v = value.trim()
  if (v.startsWith(DOC_REF_PREFIX)) {
    const rest = v.slice(DOC_REF_PREFIX.length)
    const i = rest.indexOf("/")
    if (i <= 0) return null
    const bucket = rest.slice(0, i)
    const enc = rest.slice(i + 1)
    if (!BUCKET_RE.test(bucket) || !enc || /[?#\s]/.test(enc)) return null
    const path = decodePath(enc)
    return path ? { bucket, path, legacy: false } : null
  }
  // The door's own spelling (absolute or relative): only the `ref` parameter is read — a grant beside it is not part of the reference.
  const door = DOOR_URL_RE.exec(v)
  if (door) {
    let inner = ""
    try { inner = decodeURIComponent(door[1]) } catch { return null }
    return inner.startsWith(DOC_REF_PREFIX) ? parseDocumentRef(inner) : null
  }
  const m = LEGACY_SIGNED_RE.exec(v)
  if (m) {
    const bucket = (() => { try { return decodeURIComponent(m[1]) } catch { return "" } })()
    const path = decodePath(m[2])
    return BUCKET_RE.test(bucket) && path ? { bucket, path, legacy: true } : null
  }
  return null
}

/**
 * PURE. THE READER HELPER: a stored value → what a page may put in an href / src.
 *   · a private reference (or a legacy signed URL) → the same-origin open door, `/api/documents/open?ref=docref://…`
 *     (sign-in required; the stored token of a legacy URL is never emitted);
 *   · anything else (a public media URL, a data: URL, an external link) passes through unchanged;
 *   · empty → null.
 */
export function documentOpenHref(value: string | null | undefined): string | null {
  if (!value) return null
  const ref = parseDocumentRef(value)
  if (!ref) return value
  return `${DOCUMENT_OPEN_PATH}?ref=${encodeURIComponent(toDocumentRef(ref.bucket, ref.path))}`
}

/** PURE. The door as an ABSOLUTE link — for an email or a notification a person opens outside the app (sign-in required). */
export function documentOpenUrl(value: string | null | undefined, origin: string): string | null {
  const href = documentOpenHref(value)
  if (!href || !href.startsWith(DOCUMENT_OPEN_PATH)) return href
  return `${origin.replace(/\/+$/, "")}${href}`
}

// ─── OUTSIDE RECIPIENTS: the share grant (round 2 of lane 154M) ─────────────────────────────────────────────────────
//
// A person with no seat (a lead who asked for a guide, an outside listing agent, an appraiser, a contact opening an emailed
// personal video) cannot pass a sign-in door. They get the SAME door with a SHARE GRANT: a server-sealed, expiring statement
// "this reference, this row, this purpose, this tenant[, this contact]" minted at SEND time. Sealed with the repo's existing
// authenticated envelope and secret (lib/security/secret-crypto.ts encryptSecret — AES-256-GCM under SECRETS_ENCRYPTION_KEY,
// rotation-aware through _PREVIOUS); no new secret. Without the key the mint FAILS CLOSED with its reason and the send reports
// it. The door honors a grant only for this CLOSED list of purposes, only for the row kinds each names, re-reads the row on
// every click (deleted / withdrawn / other tenant → the same 404) and still mints only a DOC_VIEW_TTL_SECONDS storage link.
// A grant never rides in a stored row: senders upgrade the OUTGOING body only (grantDoorLinksInText).

const DAY = 24 * 60 * 60
/**
 * The share purposes — a CLOSED allow-list — each with its lifetime (owner-adjustable defaults) and the row kinds it may open.
 * No deal document, W-9, license, commission agreement, CDA, receipt or any other custody kind is reachable by a grant.
 */
export const SHARE_GRANT_PURPOSES = {
  /** The outside listing agent reads an offer packet over days of negotiation — the 7 days the outbound email always had. */
  outside_offer_packet: { ttlSeconds: 7 * DAY, kinds: ["document"] },
  /** A licensed appraiser reviews the packet around one appraisal appointment — a week. */
  appraiser_packet: { ttlSeconds: 7 * DAY, kinds: ["generated_document"] },
  /** A lead magnet is marketing the lead asked for and re-opens at leisure — a month. */
  lead_magnet: { ttlSeconds: 30 * DAY, kinds: ["generated_document"] },
  /** A market report delivered to a lead — the same marketing horizon. */
  market_report: { ttlSeconds: 30 * DAY, kinds: ["generated_document"] },
  /** A book delivered to a lead — the same marketing horizon. */
  book: { ttlSeconds: 30 * DAY, kinds: ["generated_document"] },
  /** A personal video emailed to the ONE contact it is addressed to — a month, and only for that contact's row. */
  personal_video: { ttlSeconds: 30 * DAY, kinds: ["personal_video", "personal_video_thumbnail"] },
  /** WAVE 157 (157D): a presentation deck PDF prepared for ONE client (a seller's listing / CMA deck) — a week around the
   *  appointment, and only for the contact the row is addressed to (the grant names the contact; the row must still be theirs). */
  client_presentation: { ttlSeconds: 7 * DAY, kinds: ["generated_document"] },
  /** WAVE 160 (lane F4): the signed CDA sent to the deal's recorded title closer — a week around the closing. */
  cda_to_title: { ttlSeconds: 7 * DAY, kinds: ["cda_pdf", "transaction_document"] },
} as const
type SharePurpose = keyof typeof SHARE_GRANT_PURPOSES

/** The generated_documents a grant may name: by document_type, else by the producing source in metadata. */
const GENERATED_SHARE_PURPOSE_BY_TYPE: Record<string, SharePurpose> = { book: "book", market_report: "market_report", appraiser_packet: "appraiser_packet", book_edition: "book", presentation_deck: "client_presentation" }
const GENERATED_SHARE_PURPOSE_BY_SOURCE: Record<string, SharePurpose> = { lead_magnet_delivery: "lead_magnet", lead_magnet_funnel: "lead_magnet" }
function generatedSharePurpose(row: { document_type?: unknown; metadata?: unknown }): SharePurpose | null {
  const t = typeof row.document_type === "string" ? row.document_type : ""
  if (t in GENERATED_SHARE_PURPOSE_BY_TYPE) return GENERATED_SHARE_PURPOSE_BY_TYPE[t]
  const src = (row.metadata as { source?: unknown } | null)?.source
  return typeof src === "string" && src in GENERATED_SHARE_PURPOSE_BY_SOURCE ? GENERATED_SHARE_PURPOSE_BY_SOURCE[src] : null
}

/**
 * WAVE 157 (157D): a book / presentation ARTIFACT (generated_documents.metadata.artifact — lib/documents/artifact-producer.ts) is
 * released to anyone OUTSIDE the tenant's seats (a share-grant recipient, a contact in the portal) only while its CURRENT bytes
 * carry an approval and no newer version superseded it. A draft, a stale approval or a superseded edition is not available to
 * them (staff seats keep previewing it). Any other generated document is unaffected. PURE.
 */
function artifactReleasedToOutsiders(row: { metadata?: unknown }): boolean {
  const a = (row.metadata as { artifact?: { sha256?: unknown; version?: unknown; approval?: { sha256?: unknown; version?: unknown } | null; superseded_by?: unknown } } | null)?.artifact
  if (!a || typeof a !== "object") return true
  // WAVE 159 round Z (lane ZRA, C1): the agent's private meeting copy is never released outside the seats, approved or not.
  if (isPrivateMeetingCopy(a)) return false
  return !!a.approval && a.approval.sha256 === a.sha256 && a.approval.version === a.version && !a.superseded_by
}

/**
 * WAVE 159 round Z (lane ZRA, C1) — THE AGENT'S PRIVATE MEETING COPY of a listing deck (lib/documents/presentation-deck.ts
 * DECK_AUDIENCES, `agent_meeting`) prints the seller's net sheet and the CMA value range. It is shown in the meeting and is never
 * released to anyone outside the tenant's seats: no share grant, no portal open, no channel. A listing deck from before decks
 * were produced per audience (no `deck_audience`) was that same one file, so it counts as the meeting copy (fail closed). The
 * seller copy (`seller_distribution`), an educational deck and every other kind are unaffected. PURE — the ONE predicate: the
 * door here (artifactReleasedToOutsiders) and the channel planner (lib/documents/artifact-producer.ts) both read it.
 */
export function isPrivateMeetingCopy(artifact: unknown): boolean {
  const r = (artifact && typeof artifact === "object" ? artifact : null) as { kind?: unknown; source?: { table?: unknown } | null; detail?: { deck_audience?: unknown } | null } | null
  if (!r || r.kind !== "presentation_deck") return false
  const audience = r.detail?.deck_audience
  return audience === "agent_meeting" || (r.source?.table === "listing_presentations" && audience !== "seller_distribution")
}
const isArtifactRow = (row: { metadata?: unknown }) => !!(row.metadata as { artifact?: unknown } | null)?.artifact

/** The sealer the caller injects: lib/security/secret-crypto.ts { encryptSecret, decryptSecret, isEncrypted }. */
export type ShareGrantSealer = { seal: (plain: string) => string; open: (sealed: string) => string | null; isSealed: (v: string) => boolean }
type ShareGrant = { k: "doc-share-v1"; r: string; p: SharePurpose; b: string; i: string; c: string | null; e: number }

/** Mint a grant at SEND time. Fails closed with its reason (no secret configured, bad reference) — never a fallback link. */
export function mintDocumentShareGrant(
  sealer: ShareGrantSealer,
  input: { ref: string; purpose: SharePurpose; brokerageId: string; rowId: string; contactId?: string | null; now?: Date },
): { ok: true; grant: string; expiresAt: string } | { ok: false; reason: string } {
  const parsed = parseDocumentRef(input.ref)
  if (!parsed) return { ok: false, reason: "the value is not a private document reference" }
  if (!(input.purpose in SHARE_GRANT_PURPOSES) || !input.brokerageId || !input.rowId) return { ok: false, reason: "a share grant needs a listed purpose, a tenant and a row" }
  const exp = Math.floor((input.now ?? new Date()).getTime() / 1000) + SHARE_GRANT_PURPOSES[input.purpose].ttlSeconds
  const body: ShareGrant = { k: "doc-share-v1", r: toDocumentRef(parsed.bucket, parsed.path), p: input.purpose, b: input.brokerageId, i: input.rowId, c: input.contactId ?? null, e: exp }
  try {
    const grant = sealer.seal(JSON.stringify(body))
    if (!sealer.isSealed(grant)) return { ok: false, reason: "the share grant could not be sealed" }
    return { ok: true, grant, expiresAt: new Date(exp * 1000).toISOString() }
  } catch (e) {
    return { ok: false, reason: `the share grant could not be sealed: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** PURE. The absolute door URL carrying a grant — what an email to an outside recipient contains. */
export function documentShareUrl(ref: string, grant: string, origin: string): string | null {
  const href = documentOpenHref(ref)
  if (!href || !href.startsWith(DOCUMENT_OPEN_PATH)) return null
  return `${origin.replace(/\/+$/, "")}${href}&g=${encodeURIComponent(grant)}`
}

/** Open and validate a presented grant against the presented reference. Anything off → null (the caller answers 404). */
function readShareGrant(sealer: ShareGrantSealer, raw: string, ref: DocumentRef, now: Date): ShareGrant | null {
  // An UNSEALED value is refused before opening: the envelope helper passes plaintext through verbatim (legacy secrets), so a
  // forged JSON grant would otherwise read as valid.
  if (!raw || !sealer.isSealed(raw)) return null
  let g: ShareGrant
  try {
    const plain = sealer.open(raw)
    if (!plain) return null
    g = JSON.parse(plain) as ShareGrant
  } catch { return null }
  if (!g || g.k !== "doc-share-v1" || !(g.p in SHARE_GRANT_PURPOSES) || typeof g.b !== "string" || !g.b || typeof g.i !== "string" || !g.i) return null
  if (typeof g.e !== "number" || g.e * 1000 <= now.getTime()) return null
  if (g.r !== toDocumentRef(ref.bucket, ref.path)) return null
  return g
}

/**
 * The SENDER's helper: upgrade every private reference / door link in an OUTGOING body. A row on the closed share list (in the
 * sender's tenant, and for a personal video addressed to `recipientContactId`) gets the grant URL; anything else becomes the
 * plain sign-in door URL — a raw `docref://` never leaves. A mint that fails (no secret) fails the whole body, so the send is
 * refused with the reason rather than going out with a link that cannot open.
 */
export async function grantDoorLinksInText(
  q: SupabaseClient<any, any, any>,
  text: string,
  opts: { brokerageId: string; recipientContactId?: string | null; sealer: ShareGrantSealer; origin: string; now?: Date },
): Promise<{ ok: true; text: string; granted: number } | { ok: false; reason: string }> {
  const TOKEN = /(?:https?:\/\/[^/?#\s"'<>]+)?\/api\/documents\/open\?ref=[^&#\s"'<>]+(?:&(?:amp;)?g=[^&#\s"'<>]*)?|docref:\/\/[^\s"'<>]+/g
  const found = [...new Set(text.match(TOKEN) ?? [])]
  let out = text
  let granted = 0
  for (const token of found) {
    const ref = parseDocumentRef(token.replace(/&(?:amp;)?g=[^&#\s"'<>]*$/, ""))
    if (!ref) continue
    const canonical = toDocumentRef(ref.bucket, ref.path)
    let share: { purpose: SharePurpose; rowId: string; contactId: string | null } | null = null
    const gen = await q.from("generated_documents").select("id, document_type, metadata, contact_id").eq("brokerage_id", opts.brokerageId).eq("blob_url", canonical).limit(1)
    if (gen.error) return { ok: false, reason: `generated_documents could not be read: ${gen.error.message}` }
    const g0 = ((gen.data ?? []) as Array<{ id: string; document_type?: unknown; metadata?: unknown; contact_id?: string | null }>)[0]
    const gp = g0 ? generatedSharePurpose(g0) : null
    // 157D: a client presentation is granted only to the ONE contact it is addressed to; an artifact only once it is released.
    const pinned = gp === "client_presentation" ? (!!opts.recipientContactId && g0?.contact_id === opts.recipientContactId ? opts.recipientContactId : undefined) : null
    if (g0 && gp && pinned !== undefined && artifactReleasedToOutsiders(g0)) share = { purpose: gp, rowId: g0.id, contactId: pinned }
    if (!share && opts.recipientContactId) {
      for (const column of ["video_url", "thumbnail_url"] as const) {
        const v = await q.from("ai_video_projects").select("id, contact_id").eq("brokerage_id", opts.brokerageId).eq(column, canonical).eq("contact_id", opts.recipientContactId).limit(1)
        if (v.error) return { ok: false, reason: `ai_video_projects could not be read: ${v.error.message}` }
        const v0 = ((v.data ?? []) as Array<{ id: string }>)[0]
        if (v0) { share = { purpose: "personal_video", rowId: v0.id, contactId: opts.recipientContactId }; break }
      }
    }
    let replacement: string | null
    if (share) {
      const minted = mintDocumentShareGrant(opts.sealer, { ref: canonical, purpose: share.purpose, brokerageId: opts.brokerageId, rowId: share.rowId, contactId: share.contactId, now: opts.now })
      if (!minted.ok) return { ok: false, reason: minted.reason }
      replacement = documentShareUrl(canonical, minted.grant, opts.origin)
      granted++
    } else replacement = documentOpenUrl(canonical, opts.origin)
    if (replacement) out = out.split(token).join(replacement)
  }
  return { ok: true, text: out, granted }
}

/**
 * A RENDER INPUT (Remotion props) may carry a stored reference (a personal avatar track). Resolve every `docref://` string in
 * it at render time to a signed link that lives the signer's ceiling — a render fetches its inputs within minutes, and a long
 * composition still finishes inside the hour. The persisted props keep the reference; only the props handed to the renderer
 * carry links. A refused signer refuses the render with its reason.
 */
export async function resolveDocumentRefsInProps<T>(client: SupabaseClient, props: T): Promise<{ ok: true; props: T } | { ok: false; reason: string }> {
  const walk = async (v: unknown): Promise<unknown> => {
    if (typeof v === "string") {
      if (!v.startsWith(DOC_REF_PREFIX)) return v
      const link = await resolveDocumentLink(client, v, DOC_LINK_TTL_CEILING_SECONDS)
      if (!link.ok) throw new Error(link.reason)
      return link.url
    }
    if (Array.isArray(v)) return Promise.all(v.map(walk))
    if (v && typeof v === "object") {
      const o: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) o[k] = await walk(x)
      return o
    }
    return v
  }
  try { return { ok: true, props: (await walk(props)) as T } } catch (e) { return { ok: false, reason: e instanceof Error ? e.message : String(e) } }
}

// ─── server-side consumers: resolve at USE time ──────────────────────────────

/**
 * A server-side consumer that hands a link to a provider (an AI extractor, an e-sign service) resolves the stored value now,
 * with the lifetime that use needs (clamped to the ceiling). A non-reference http(s) value (public media, an external link)
 * passes through untouched; anything else is a refusal with its reason.
 */
export async function resolveDocumentLink(client: SupabaseClient, value: string | null | undefined, ttlSeconds: number): Promise<DocLinkResult> {
  const ref = parseDocumentRef(value)
  if (ref) return signDocumentLink(client, ref.bucket, ref.path, ttlSeconds)
  if (typeof value === "string" && /^https?:\/\//i.test(value.trim())) return { ok: true, url: value.trim(), ttlSeconds: null }
  return { ok: false, reason: "the row carries no resolvable document" }
}

// ─── THE OPEN DOOR (logic; app/api/documents/open/route.ts wires the session and the rules) ──────────────────────────

/** The session's identity, resolved by the route from auth.getUser() + users — never from the query string. */
/** @proofSeam scripts/document-links-sign-on-read-guard.ts builds actors for the executed door cases */
export type DocumentDoorActor = { userId: string; brokerageId: string; userType: string | null }

/**
 * Every (table, column) a private reference may be stored in, and what the access rule needs from the row. A reference
 * stored anywhere else is not openable through the door (fail closed: it answers "not available").
 */
/** @proofSeam scripts/document-links-sign-on-read-guard.ts derives the writer census's column list from it */
export const DOCUMENT_DOOR_KINDS = [
  { kind: "transaction_document", table: "transaction_documents", column: "storage_url", select: "id, brokerage_id, transaction_id, contact_id, uploaded_by, client_visible, doc_type, metadata" },
  { kind: "client_document", table: "client_documents", column: "document_url", select: "id, brokerage_id, transaction_id, contact_id, uploaded_by, client_visible" },
  { kind: "offer", table: "offers", column: "offer_document_url", select: "id, brokerage_id, transaction_id, contact_id, uploaded_by, agent_id" },
  { kind: "agent_license", table: "agent_licenses", column: "document_url", select: "id, brokerage_id, agent_id" },
  { kind: "agent_eo_certificate", table: "agent_licenses", column: "eo_certificate_url", select: "id, brokerage_id, agent_id" },
  { kind: "document", table: "documents", column: "storage_url", select: "id, brokerage_id, transaction_id, contact_id" },
  { kind: "generated_document", table: "generated_documents", column: "blob_url", select: "id, brokerage_id, transaction_id, contact_id, agent_id, document_type, metadata, created_at" },
  /** WAVE 159 round QZ (lane QV — Z17): an artifact's PREVIEW image (lib/documents/artifact-producer.ts writeArtifactPreview) is
   *  located through the SAME row as its file — the same kind, so it opens exactly when, and for exactly whom, the file opens
   *  (session rule or share grant, re-read per click). Its reference lives on the version's record, never in a column of its own. */
  { kind: "generated_document", table: "generated_documents", column: "metadata->artifact->detail->>thumbnail_ref", select: "id, brokerage_id, transaction_id, contact_id, agent_id, document_type, metadata, created_at" },
  { kind: "personal_video", table: "ai_video_projects", column: "video_url", select: "id, brokerage_id, contact_id, agent_id" },
  { kind: "personal_video_thumbnail", table: "ai_video_projects", column: "thumbnail_url", select: "id, brokerage_id, contact_id, agent_id" },
  /** The weekly seller update reel (lib/agents/seller-update-reel-producer.ts) copies its render's output here — personal when addressed to the seller. */
  { kind: "seller_update_video", table: "seller_updates", column: "video_url", select: "id, brokerage_id, contact_id" },
  { kind: "seller_update_thumbnail", table: "seller_updates", column: "thumbnail_url", select: "id, brokerage_id, contact_id" },
  /** The portal contact's own profile photo (app/actions/portal-settings.ts uploadProfilePhoto): the contact, or their agent. */
  { kind: "contact_photo", table: "contacts", column: "avatar_url", select: "id, brokerage_id, contact_id:id, agent_id" },
  { kind: "agent_certificate", table: "agent_certifications", column: "certificate_url", select: "id, brokerage_id, agent_id" },
  { kind: "cda_pdf", table: "closing_disclosure_agreement", column: "generated_pdf_url", select: "id, brokerage_id, transaction_id, agent_id" },
  { kind: "brokerage_form", table: "brokerage_forms", column: "document_url", select: "id, brokerage_id, uploaded_by:created_by" },
  { kind: "cda_template", table: "brokerage_cda_templates", column: "pdf_url", select: "id, brokerage_id, uploaded_by" },
  /** The brokerage's books: the agent's own expense, or the finance readers (rules.financeReaderUserTypes) — never the whole roster. */
  { kind: "expense_receipt", table: "business_expenses", column: "receipt_url", select: "id, brokerage_id, agent_id, team_id, location_id" },
] as const

/**
 * Objects that have NO row (lib/kernel/board-packet.ts writes the monthly board packet and only notifies about it). The
 * tenant is the path's second segment; the rule is the tenant admin roster whose reach is the WHOLE tenant (rules.booksReach —
 * the packet is every office's financials, and since wave 159 its notification goes only to those seats).
 */
const DOCUMENT_DOOR_PATH_KINDS = [
  { kind: "board_packet", bucket: "documents", prefix: "board-packets/" },
] as const

type DocumentDoorRow = {
  kind: (typeof DOCUMENT_DOOR_KINDS)[number]["kind"] | (typeof DOCUMENT_DOOR_PATH_KINDS)[number]["kind"]
  id: string
  brokerage_id: string | null
  transaction_id?: string | null
  contact_id?: string | null
  uploaded_by?: string | null
  client_visible?: boolean | null
  agent_id?: string | null
  team_id?: string | null
  location_id?: string | null
  doc_type?: string | null
  /** generated_documents only — the weekly audio brief is told apart by it (WEEK_REVIEW_AUDIO_DOCUMENT_TYPE). */
  document_type?: string | null
  metadata?: unknown
  /** generated_documents only — the insert's own time; the weekly brief's window never starts after it (R-12). */
  created_at?: string | null
}

/** The existing access rules, injected by the route (lib/auth/deal-work-ownership.ts, lib/kernel/portal-auth.ts). */
/** @proofSeam scripts/document-links-sign-on-read-guard.ts injects the real loadDealWorkAccess as dealRead */
export type DocumentDoorRules = {
  /** loadDealWorkAccess(...).access.capabilities.read for the session user on this deal. */
  dealRead: (transactionId: string) => Promise<{ ok: true; read: boolean } | { ok: false; error: string }>
  /** An external party's lane onto this deal (externalPartnerTransactionLane, or the plain vendor's assignment). */
  partnerLane: (transactionId: string) => Promise<{ ok: true; granted: boolean } | { ok: false; error: string }>
  /** TENANT_ADMIN_USER_TYPES (lib/auth/resolve-user-role.ts) — passed in, never retyped. */
  tenantAdminUserTypes: ReadonlySet<string>
  /** Who may READ the brokerage's books: BROKERAGE_FINANCE_ADMIN_USER_TYPES plus compliance_officer (m467 reads, never keeps). */
  financeReaderUserTypes: ReadonlySet<string>
  /** lib/kernel/deal-document-visibility.ts isClientVisibleDealDocument — passed in, never restated. */
  clientVisibleDealDocument: (doc: { client_visible?: boolean | null; uploaded_by?: string | null; doc_type?: string | null }, viewerUserId: string | null) => boolean
  /**
   * WAVE 159 (lane 159A4): THE ONE LIST SCOPE for the session's staff seat (lib/auth/agent-work-oversight.ts
   * resolveAgentWorkListScope + agentWorkInListScope) — passed in, never re-derived, and injected so this module (which client
   * components import for its pure helpers) never pulls the roster resolver into their graph. `tenantWide` is the owner's reach
   * (and the compliance officer's, read only); `holds` answers whether a narrower seat — a team lead, an office broker — oversees
   * the record's agent (agents.id) or person (users.id). An unreadable scope is an error, never a pass.
   */
  staffScope: () => Promise<{ ok: true; tenantWide: boolean; holds: (owner: { agentId?: string | null; userId?: string | null }) => boolean } | { ok: false; error: string }>
  /**
   * WAVE 159 (lane 159A1 — reach audit §7.2, report Q33 "owners tenant wide, brokers per location"): THE BOOKS' REACH, lane
   * 159A0's rule (lib/auth/agent-work-oversight.ts), supplied by the door's builder. `{ wholeTenant: true }` — does this seat's
   * reach cover the WHOLE tenant (the monthly board packet is every office's money)? Otherwise — is this expense's owner (its
   * agent, else its team, else its office; none = the whole company's books) inside the seat's reach? The user-type sets above
   * say WHO may read books at all; this says WHOSE. Absent (a fixture door built before the rule), the user-type sets answer
   * alone, as they did.
   */
  booksReach?: (owner: { wholeTenant: true } | { agentId: string | null; teamId: string | null; locationId: string | null }) => Promise<{ ok: true; allowed: boolean } | { ok: false; error: string }>
}

type Q = SupabaseClient<any, any, any>

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/**
 * Locate the rows that store THIS object, inside the session's tenant only. Matches the canonical reference, and — for
 * backward compatibility — an old-style signed URL naming the same bucket + path (its token is never read).
 */
async function locateDocumentRows(q: Q, ref: DocumentRef, actor: DocumentDoorActor): Promise<{ ok: true; rows: DocumentDoorRow[] } | { ok: false; error: string }> {
  const canonical = toDocumentRef(ref.bucket, ref.path)
  const legacyPattern = `%/storage/v1/object/%/${escapeLike(ref.bucket)}/${escapeLike(ref.path.split("/").map(encodeURIComponent).join("/"))}?%`
  const rows: DocumentDoorRow[] = []
  for (const p of DOCUMENT_DOOR_PATH_KINDS) {
    const segs = ref.path.split("/")
    if (ref.bucket === p.bucket && ref.path.startsWith(p.prefix) && segs.length >= 3 && segs[1] === actor.brokerageId && !!actor.brokerageId) {
      rows.push({ kind: p.kind, id: ref.path, brokerage_id: segs[1] })
    }
  }
  for (const k of DOCUMENT_DOOR_KINDS) {
    const exact = await q.from(k.table).select(k.select).eq("brokerage_id", actor.brokerageId).eq(k.column, canonical).limit(20)
    if (exact.error) return { ok: false, error: `${k.table} could not be read: ${exact.error.message}` }
    let found = (exact.data ?? []) as unknown as Array<Omit<DocumentDoorRow, "kind">>
    if (found.length === 0) {
      const legacy = await q.from(k.table).select(k.select).eq("brokerage_id", actor.brokerageId).like(k.column, legacyPattern).limit(20)
      if (legacy.error) return { ok: false, error: `${k.table} could not be read: ${legacy.error.message}` }
      found = (legacy.data ?? []) as unknown as Array<Omit<DocumentDoorRow, "kind">>
    }
    for (const r of found) if (r.brokerage_id === actor.brokerageId) rows.push({ ...r, kind: k.kind })
  }
  return { ok: true, rows }
}

/**
 * THE ACCESS RULE for one located row, by the session's seat class. Fail closed: a read that cannot run is an error, never
 * a pass.
 *   · contact  — only their OWN rows (row.contact_id is a contact whose contact_user_id is the session), and only when the
 *                row is client-visible where the table carries that flag;
 *   · vendor   — (lenders and title are vendor categories, CLAUDE.md §4) only rows THEY uploaded, and on a deal only while
 *                their lane onto that deal still stands;
 *   · staff    — a row on a deal: exactly loadDealWorkAccess's `read` (so a reassigned agent loses the document on the next
 *                click); a row with no deal: their own upload, their own agent row (offers / licenses), their own contact's
 *                document, or a roster seat whose list scope holds the record's agent or uploader (rules.staffScope);
 *   · board packet — a books reader with a tenant-wide list scope.
 */
async function mayOpenDocumentRow(q: Q, row: DocumentDoorRow, actor: DocumentDoorActor, rules: DocumentDoorRules, now: Date = new Date()): Promise<{ ok: true; allowed: boolean } | { ok: false; error: string }> {
  if (!row.brokerage_id || row.brokerage_id !== actor.brokerageId) return { ok: true, allowed: false }
  const ut = String(actor.userType ?? "").toLowerCase()
  // WAVE 159 RESUME (lane 159A0b — owner ruling OC-9): THE WEEKLY AUDIO BRIEF speaks one agent's own income (year-to-date GCI,
  // goal, gap). It opens for its RECIPIENT only — the agent the row names, whose agents row the session holds in this tenant —
  // and only while weekReviewAudioLinkState says "open" (issued under 48 hours ago, never revoked). No roster seat, deal reader,
  // contact or share grant opens it (it is on no share purpose), so it is decided here, before every general rule below.
  if (row.kind === "generated_document" && row.document_type === WEEK_REVIEW_AUDIO_DOCUMENT_TYPE) {
    if (weekReviewAudioLinkState(row, now) !== "open" || !row.agent_id) return { ok: true, allowed: false }
    const { data: recipient, error: recipientErr } = await q.from("agents").select("id").eq("id", row.agent_id).eq("user_id", actor.userId).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (recipientErr) return { ok: false, error: `the brief's recipient could not be read: ${recipientErr.message}` }
    return { ok: true, allowed: !!recipient }
  }
  // WAVE 159 (lane 159A4): THE BOARD PACKET IS THE BOOKS. Its producer (lib/kernel/board-packet.ts) tells only the brokerage's
  // finance admins, scoped to the tenant-wide seats — but this door minted it for any roster seat, a team lead included. It now
  // opens for a books reader (rules.financeReaderUserTypes — a team lead is not one, m472) whose reach is the whole tenant: lane
  // 159A1's books reach (rules.booksReach) where the door supplies it, else the same list scope (rules.staffScope). An office
  // broker of a multi-office tenant reads the books office-filtered elsewhere, never the whole-tenant packet.
  if (row.kind === "board_packet") {
    if (!rules.financeReaderUserTypes.has(ut)) return { ok: true, allowed: false }
    if (rules.booksReach) return rules.booksReach({ wholeTenant: true })
    const reach = await rules.staffScope()
    if (!reach.ok) return { ok: false, error: reach.error }
    return { ok: true, allowed: reach.tenantWide }
  }

  if (ut === "contact") {
    const { data: mine, error: mineErr } = await q.from("contacts").select("id").eq("contact_user_id", actor.userId).eq("brokerage_id", actor.brokerageId).limit(50)
    if (mineErr) return { ok: false, error: `the contact link could not be read: ${mineErr.message}` }
    const myContacts = ((mine ?? []) as Array<{ id: string }>).map((c) => c.id)
    if (myContacts.length === 0) return { ok: true, allowed: false }
    // A DEAL document: the portal's own rule (lib/kernel/deal-document-visibility.ts isClientVisibleDealDocument — client-visible,
    // or the contact's own upload, never a hidden type) AND the contact is a party to that deal.
    if (row.kind === "transaction_document" && row.transaction_id) {
      if (!rules.clientVisibleDealDocument(row, actor.userId)) return { ok: true, allowed: false }
      const { data: tx, error: txErr } = await q.from("transactions").select("contact_id, buyer_contact_id, seller_contact_id").eq("id", row.transaction_id).eq("brokerage_id", actor.brokerageId).maybeSingle()
      if (txErr) return { ok: false, error: `the deal could not be read: ${txErr.message}` }
      const t = (tx ?? null) as { contact_id?: string | null; buyer_contact_id?: string | null; seller_contact_id?: string | null } | null
      return { ok: true, allowed: !!t && [t.contact_id, t.buyer_contact_id, t.seller_contact_id].some((c) => !!c && myContacts.includes(c)) }
    }
    // Their OWN row: addressed to one of their contacts; where the table carries a visibility switch, shown to the client or
    // their own upload.
    if (!row.contact_id || !myContacts.includes(row.contact_id)) return { ok: true, allowed: false }
    if ("client_visible" in row && row.client_visible !== true && row.uploaded_by !== actor.userId) return { ok: true, allowed: false }
    return { ok: true, allowed: true }
  }

  if (ut === "vendor") {
    // A DEAL document — EXACTLY the live row rule (m888 transaction_documents_party_select, read live 2026-11-19 by lane 155A):
    // document_party_on_deal(transaction_id) AND (uploaded_by = auth.uid() OR (doc_type = 'cda' AND
    // metadata->>'delivered_to_title_user_id' = auth.uid())). A lane onto the deal is NOT a pass to every file on it: the
    // party's own upload, or the CDA delivered to that title user — never the buyer's pre-approval or another party's file.
    if (row.kind === "transaction_document" && row.transaction_id) {
      const deliveredTo = (row.metadata as { delivered_to_title_user_id?: unknown } | null | undefined)?.delivered_to_title_user_id
      const ownOrDelivered = (!!row.uploaded_by && row.uploaded_by === actor.userId) || (row.doc_type === "cda" && deliveredTo === actor.userId)
      if (!ownOrDelivered) return { ok: true, allowed: false }
      const lane = await rules.partnerLane(row.transaction_id)
      if (!lane.ok) return lane
      return { ok: true, allowed: lane.granted }
    }
    if (!row.uploaded_by || row.uploaded_by !== actor.userId) return { ok: true, allowed: false }
    if (!row.transaction_id) return { ok: true, allowed: true }
    const lane = await rules.partnerLane(row.transaction_id)
    if (!lane.ok) return lane
    return { ok: true, allowed: lane.granted }
  }

  if (!ut) return { ok: true, allowed: false }
  if (row.transaction_id) {
    const deal = await rules.dealRead(row.transaction_id)
    if (!deal.ok) return deal
    return { ok: true, allowed: deal.read }
  }
  if (row.uploaded_by && row.uploaded_by === actor.userId) return { ok: true, allowed: true }
  if (row.kind === "expense_receipt" && rules.financeReaderUserTypes.has(ut)) {
    // A books reader opens the receipts inside their reach (booksReach, lane 159A1); one outside it still opens their OWN
    // expense below. Without booksReach the receipt is judged by the staff list scope (fail closed, never the role alone).
    if (rules.booksReach) {
      const reach = await rules.booksReach({ agentId: row.agent_id ?? null, teamId: row.team_id ?? null, locationId: row.location_id ?? null })
      if (!reach.ok || reach.allowed) return reach
    } else {
      const reach = await rules.staffScope()
      if (!reach.ok) return { ok: false, error: reach.error }
      if (reach.tenantWide || reach.holds({ agentId: row.agent_id ?? null, userId: row.uploaded_by ?? null })) return { ok: true, allowed: true }
    }
  } else if (row.kind !== "expense_receipt" && rules.tenantAdminUserTypes.has(ut)) {
    // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. Any roster seat — a team lead, another office's broker — was
    // minted a signed link to any non-deal document of the tenant. The roster arm now asks the ONE list scope
    // (lib/auth/agent-work-oversight.ts): tenant-wide (the owner; the compliance officer, read only) opens any; a narrower seat
    // opens a document whose agent — the row's own, else its contact's — or uploader it holds (rules.staffScope). Unreadable → refused.
    const reach = await rules.staffScope()
    if (!reach.ok) return { ok: false, error: reach.error }
    if (reach.tenantWide) return { ok: true, allowed: true }
    let ownerAgent = row.agent_id ?? null
    if (!ownerAgent && row.contact_id) {
      const { data: oc, error: ocErr } = await q.from("contacts").select("agent_id").eq("id", row.contact_id).eq("brokerage_id", actor.brokerageId).maybeSingle()
      if (ocErr) return { ok: false, error: `the contact could not be read: ${ocErr.message}` }
      ownerAgent = (oc as { agent_id?: string | null } | null)?.agent_id ?? null
    }
    if (reach.holds({ agentId: ownerAgent, userId: row.uploaded_by ?? null })) return { ok: true, allowed: true }
    // Not in reach as staff: fall through to the seat's own-agent rules below (their own agent row, their own contact).
  }
  const { data: me, error: meErr } = await q.from("agents").select("id").eq("user_id", actor.userId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (meErr) return { ok: false, error: `the agent seat could not be read: ${meErr.message}` }
  const myAgentId = (me as { id?: string } | null)?.id ?? null
  if (!myAgentId) return { ok: true, allowed: false }
  if (row.agent_id && row.agent_id === myAgentId) return { ok: true, allowed: true }
  if (row.contact_id) {
    const { data: c, error: cErr } = await q.from("contacts").select("agent_id").eq("id", row.contact_id).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (cErr) return { ok: false, error: `the contact could not be read: ${cErr.message}` }
    return { ok: true, allowed: (c as { agent_id?: string | null } | null)?.agent_id === myAgentId }
  }
  return { ok: true, allowed: false }
}

/** WAVE 157 (157D): who the door just served, so the door can record an artifact DELIVERY with a real read as its receipt. */
export type DocumentDoorOpened = { rowId: string; brokerageId: string; via: "share_grant" | "session"; contactId: string | null; recipientKey: string; userType: string | null; isArtifact: boolean }
type DocumentDoorAnswer =
  | { status: 302; location: string; ttlSeconds: number; kind: DocumentDoorRow["kind"]; opened?: DocumentDoorOpened }
  | { status: 401; reason: "unauthenticated" }
  /** Unknown reference, another tenant's reference and a forbidden one are this SAME answer — no oracle. */
  | { status: 404; reason: "not_available" }
  /** A read or the signer refused: fail closed, no link, the reason for the server log. */
  | { status: 503; reason: string }

type DocumentDoorDeps = {
  actor: () => Promise<{ ok: true; actor: DocumentDoorActor } | { ok: false; reason: "unauthenticated" } | { ok: false; reason: "refused"; detail: string }>
  db: Q
  rules: DocumentDoorRules
  sign: (bucket: string, path: string, ttlSeconds: number) => Promise<DocLinkResult>
  /** Opens a presented share grant (lib/security/secret-crypto.ts). Absent → every grant is ignored. */
  sealer?: ShareGrantSealer
  now?: () => Date
}

const NOT_AVAILABLE: DocumentDoorAnswer = { status: 404, reason: "not_available" }

/**
 * THE OBJECT MUST BELONG TO THE ROW'S TENANT. A row's reference can arrive from a browser (the license page computes its own;
 * the CDA template upload round-trips through the client), so a seat could store `docref://<another tenant's object>` on its
 * OWN row and have the door sign it. Every writer in this tree builds its object path around a tenant-owned id — the brokerage
 * (`<brokerage>/…`, `client-docs/<brokerage>/…`), a deal (`transactions/<deal>/…`), a contact, a vendor, or the uploader's user
 * id (`<user>/license/…`). So the door signs only when the path names THIS tenant's brokerage id, or a UUID that is a
 * transaction, contact, vendor, user, agent, video project or listing OF THIS TENANT. A path with no tenant-owned id is refused
 * (fail closed — never a guess).
 */
const UUID_IN_PATH = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi
async function pathBoundToTenant(q: Q, path: string, brokerageId: string): Promise<{ ok: true; bound: boolean } | { ok: false; error: string }> {
  const ids = [...new Set((path.match(UUID_IN_PATH) ?? []).map((x) => x.toLowerCase()))]
  if (!brokerageId || ids.length === 0) return { ok: true, bound: false }
  if (ids.includes(brokerageId.toLowerCase())) return { ok: true, bound: true }
  for (const [table, column] of [["transactions", "id"], ["contacts", "id"], ["vendors", "id"], ["users", "id"], ["agents", "id"], ["ai_video_projects", "id"], ["listings", "id"]] as const) {
    const { data, error } = await q.from(table).select("id").in(column, ids).eq("brokerage_id", brokerageId).limit(1)
    if (error) return { ok: false, error: `the object's owner could not be read (${table}): ${error.message}` }
    if ((data ?? []).length > 0) return { ok: true, bound: true }
  }
  return { ok: true, bound: false }
}

/** Is the row a grant names STILL what the grant was minted for (re-read on every click)? */
function shareRowStillEligible(row: DocumentDoorRow & { document_type?: unknown; metadata?: unknown }, g: ShareGrant): boolean {
  if (row.id !== g.i || row.brokerage_id !== g.b || !(SHARE_GRANT_PURPOSES[g.p].kinds as readonly string[]).includes(row.kind)) return false
  if (row.kind === "generated_document") return generatedSharePurpose(row) === g.p && artifactReleasedToOutsiders(row) && (g.p !== "client_presentation" || (!!g.c && row.contact_id === g.c))
  if (row.kind === "personal_video" || row.kind === "personal_video_thumbnail") return !!g.c && row.contact_id === g.c
  return true
}

/**
 * ONE CLICK THROUGH THE DOOR. Nothing in the query string is trusted beyond locating the row: the reference is parsed, the
 * actor comes from the session, the row must exist inside the actor's tenant, the row's access rule must admit the actor,
 * and only then is a DOC_VIEW_TTL_SECONDS link signed. Nothing is persisted.
 * WITH A SHARE GRANT (an outside recipient, no session): the grant must open under the sealer, be unexpired, name THIS
 * reference, a listed purpose and a row that — re-read now, in the grant's tenant — is of a kind that purpose allows and still
 * eligible. A grant that does not open falls back to the session rule; with no session it is the same 404 as an unknown
 * reference (tampered, expired, wrong purpose, other tenant, deleted row — no oracle).
 */
export async function openDocumentReference(deps: DocumentDoorDeps, rawRef: string | null | undefined, rawGrant?: string | null): Promise<DocumentDoorAnswer> {
  const ref = parseDocumentRef(rawRef)
  if (rawGrant) {
    const g = ref && deps.sealer ? readShareGrant(deps.sealer, rawGrant, ref, deps.now?.() ?? new Date()) : null
    if (g && ref) {
      const located = await locateDocumentRows(deps.db, ref, { userId: "", brokerageId: g.b, userType: null })
      if (!located.ok) return { status: 503, reason: located.error }
      const row = located.rows.find((r) => shareRowStillEligible(r, g))
      const bound = row ? await pathBoundToTenant(deps.db, ref.path, g.b) : null
      if (bound && !bound.ok) return { status: 503, reason: bound.error }
      if (row && bound?.ok && bound.bound) {
        const signed = await deps.sign(ref.bucket, ref.path, DOC_VIEW_TTL_SECONDS)
        if (!signed.ok) return { status: 503, reason: signed.reason }
        return { status: 302, location: signed.url, ttlSeconds: signed.ttlSeconds ?? DOC_VIEW_TTL_SECONDS, kind: row.kind, opened: { rowId: row.id, brokerageId: g.b, via: "share_grant", contactId: g.c ?? null, recipientKey: g.c ? `contact:${g.c}` : `share:${g.p}:${g.e}`, userType: null, isArtifact: isArtifactRow(row) } }
      }
    }
    const who = await deps.actor()
    if (!who.ok) return who.reason === "unauthenticated" ? NOT_AVAILABLE : { status: 503, reason: who.detail }
    return openForSession(deps, ref, who.actor)
  }
  const who = await deps.actor()
  if (!who.ok) return who.reason === "unauthenticated" ? { status: 401, reason: "unauthenticated" } : { status: 503, reason: who.detail }
  return openForSession(deps, ref, who.actor)
}

/**
 * IS THE SESSION'S SEAT STILL STANDING? A session token outlives a revocation (an access JWT lives up to an hour), so the door
 * re-reads the seat on EVERY click: the users row must exist in the actor's tenant, not be soft-deleted, and be `active`
 * (NULL reads active, as the database's own rule does); an agent seat deactivated in that tenant (every agents row of the user
 * there is_active = false) is refused. Mirrors public.brokerage_forms_seat_active() (m854, read live 2026-11-19) for the seat
 * standing it checks; the seat CLASS is left to each row's own rule. A read that cannot run fails CLOSED.
 */
async function seatStanding(q: Q, actor: DocumentDoorActor): Promise<{ ok: true; standing: boolean } | { ok: false; error: string }> {
  if (!actor.userId || !actor.brokerageId) return { ok: true, standing: false }
  const { data: u, error: uErr } = await q.from("users").select("id, status, deleted_at").eq("id", actor.userId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (uErr) return { ok: false, error: `the session seat could not be read: ${uErr.message}` }
  const seat = (u ?? null) as { status?: string | null; deleted_at?: string | null } | null
  if (!seat || (seat.deleted_at ?? null) !== null || (seat.status ?? "active") !== "active") return { ok: true, standing: false }
  const { data: ag, error: aErr } = await q.from("agents").select("is_active").eq("user_id", actor.userId).eq("brokerage_id", actor.brokerageId).limit(20)
  if (aErr) return { ok: false, error: `the agent seat could not be read: ${aErr.message}` }
  const agentRows = (ag ?? []) as Array<{ is_active?: boolean | null }>
  if (agentRows.length > 0 && !agentRows.some((a) => a.is_active !== false)) return { ok: true, standing: false }
  return { ok: true, standing: true }
}

async function openForSession(deps: DocumentDoorDeps, ref: DocumentRef | null, actor: DocumentDoorActor): Promise<DocumentDoorAnswer> {
  if (!ref) return NOT_AVAILABLE
  const seat = await seatStanding(deps.db, actor)
  if (!seat.ok) return { status: 503, reason: seat.error }
  if (!seat.standing) return NOT_AVAILABLE
  const located = await locateDocumentRows(deps.db, ref, actor)
  if (!located.ok) return { status: 503, reason: located.error }
  if (located.rows.length === 0) return NOT_AVAILABLE
  const bound = await pathBoundToTenant(deps.db, ref.path, actor.brokerageId)
  if (!bound.ok) return { status: 503, reason: bound.error }
  if (!bound.bound) return NOT_AVAILABLE
  const now = deps.now?.() ?? new Date()
  // R-12 (wave 159 independent review; owner ruling OC-9): a weekly audio brief that is REVOKED or EXPIRED closes the OBJECT it
  // names for good. The loop below opens on the FIRST row that admits the actor, so a second, open record naming the same
  // object (a re-issue, any other writer) would otherwise bring a revoked link back. One closed brief record → nothing opens.
  if (located.rows.some((r) => r.kind === "generated_document" && r.document_type === WEEK_REVIEW_AUDIO_DOCUMENT_TYPE && weekReviewAudioLinkState(r, now) !== "open")) {
    return NOT_AVAILABLE
  }
  for (const row of located.rows) {
    const may = await mayOpenDocumentRow(deps.db, row, actor, deps.rules, now)
    if (!may.ok) return { status: 503, reason: may.error }
    if (!may.allowed) continue
    // 157D: a contact sees an artifact only once its current bytes are approved (never a draft or a superseded edition).
    if (actor.userType === "contact" && row.kind === "generated_document" && !artifactReleasedToOutsiders(row)) continue
    // R-12: the brief's storage link never outlives its 48-hour window (the usual 5 minutes, or the seconds left if fewer).
    const ttl = row.kind === "generated_document" && row.document_type === WEEK_REVIEW_AUDIO_DOCUMENT_TYPE
      ? Math.max(1, Math.min(DOC_VIEW_TTL_SECONDS, weekReviewAudioSecondsLeft(row, now)))
      : DOC_VIEW_TTL_SECONDS
    const signed = await deps.sign(ref.bucket, ref.path, ttl)
    if (!signed.ok) return { status: 503, reason: signed.reason }
    return { status: 302, location: signed.url, ttlSeconds: signed.ttlSeconds ?? ttl, kind: row.kind, opened: { rowId: row.id, brokerageId: actor.brokerageId, via: "session", contactId: row.contact_id ?? null, recipientKey: `user:${actor.userId}`, userType: actor.userType, isArtifact: isArtifactRow(row) } }
  }
  return NOT_AVAILABLE
}

// ── WAVE 159 (159V): THE VIDEO PLAYER GRANT ──────────────────────────────────────────────────────────────────────────────────
// The owner: "videos get playable links and thumbnails for e-mails/texts". A storage link (even the door's) opens a bare file;
// an e-mail or a text needs a PAGE — a player with the transcript beside it, captions and a plain-language expiry — reachable
// by a person with no account. The page is app/v/[slug]/page.tsx `/v/watch?g=…`, and this is its grant: the SAME sealed
// envelope and secret as the document share grant above (encryptSecret, AES-256-GCM, rotation-aware), the same fail-closed
// mint, one more closed kind — never a second link system. The grant names a ROW (an ai_video_projects or a
// remotion_composition_renders id), its tenant and, for a personal video, the ONE contact; the page re-reads that row on every
// view, so a deleted, withdrawn, failed or re-tenanted video stops playing even under an unexpired grant.
//
// EXPIRY WITHOUT BREAKING REVIEW: an expired grant still OPENS (state "expired", claim returned) so the page can ask the one
// question that matters next — is the viewer a signed-in seat of THAT tenant allowed to review it (decideVideoPlayerAccess,
// lib/video/playable-video.ts)? A recipient gets "this link has expired"; the agent and the tenant's reviewers keep watching.

/** A video player link lives a month by default (the personal_video share horizon) and never longer than ninety days. */
const VIDEO_PLAYER_GRANT_TTL_SECONDS = 30 * DAY
const VIDEO_PLAYER_GRANT_TTL_CEILING_SECONDS = 90 * DAY
type VideoPlayerGrant = { k: "video-player-v1"; s: "p" | "r"; i: string; b: string; c: string | null; e: number }
type VideoPlayerClaim = { source: "ai_video_project" | "remotion_render"; rowId: string; brokerageId: string; contactId: string | null; expiresAt: string }

/** Mint a player grant at SEND time. Fails closed with its reason (no secret configured, missing tenant or row). */
export function mintVideoPlayerGrant(
  sealer: ShareGrantSealer,
  input: { source: "ai_video_project" | "remotion_render"; rowId: string; brokerageId: string; contactId?: string | null; ttlSeconds?: number | null; now?: Date },
): { ok: true; grant: string; expiresAt: string } | { ok: false; reason: string } {
  if (!input.rowId || !input.brokerageId) return { ok: false, reason: "a video player link needs a tenant and a video" }
  const ttl = Math.min(VIDEO_PLAYER_GRANT_TTL_CEILING_SECONDS, Math.max(60, Math.floor(input.ttlSeconds ?? VIDEO_PLAYER_GRANT_TTL_SECONDS)))
  const exp = Math.floor((input.now ?? new Date()).getTime() / 1000) + ttl
  const body: VideoPlayerGrant = { k: "video-player-v1", s: input.source === "ai_video_project" ? "p" : "r", i: input.rowId, b: input.brokerageId, c: input.contactId ?? null, e: exp }
  try {
    const grant = sealer.seal(JSON.stringify(body))
    if (!sealer.isSealed(grant)) return { ok: false, reason: "the video link could not be sealed (no encryption key is configured)" }
    return { ok: true, grant, expiresAt: new Date(exp * 1000).toISOString() }
  } catch (e) {
    return { ok: false, reason: `the video link could not be sealed: ${e instanceof Error ? e.message : String(e)}` }
  }
}

/** Open a presented player grant. Forged / unsealed / malformed → invalid; authentic but past its expiry → expired WITH the claim. */
export function openVideoPlayerGrant(sealer: ShareGrantSealer, raw: string | null | undefined, now: Date = new Date()): { state: "valid" | "expired"; claim: VideoPlayerClaim } | { state: "invalid" } {
  const v = String(raw ?? "").trim()
  if (!v || v.length > 4096 || !sealer.isSealed(v)) return { state: "invalid" }
  let g: VideoPlayerGrant
  try {
    const plain = sealer.open(v)
    if (!plain) return { state: "invalid" }
    g = JSON.parse(plain) as VideoPlayerGrant
  } catch { return { state: "invalid" } }
  if (!g || g.k !== "video-player-v1" || (g.s !== "p" && g.s !== "r") || typeof g.i !== "string" || !g.i || typeof g.b !== "string" || !g.b || typeof g.e !== "number") return { state: "invalid" }
  const claim: VideoPlayerClaim = { source: g.s === "p" ? "ai_video_project" : "remotion_render", rowId: g.i, brokerageId: g.b, contactId: typeof g.c === "string" ? g.c : null, expiresAt: new Date(g.e * 1000).toISOString() }
  return { state: g.e * 1000 > now.getTime() ? "valid" : "expired", claim }
}

/**
 * A stored document reference as a link an e-sign provider can fetch, minted at use (call it only after the caller's gate). The
 * stored value is a `docref://` reference or an older signed URL, read by the one parser; the lifetime is the signer's ceiling
 * (one hour), never a persisted link. `issue` is the caller's `issueBucketObjectUrl` (this module stays free of the bucket layer).
 * Used by the addendum send and the spouse's send.
 */
export async function signableDocumentUrl(svc: unknown, storageUrl: string, issue: (svc: never, input: { bucket: any; objectPath: string; ttlSeconds: number }) => Promise<{ ok: boolean; url?: string }>): Promise<string | null> {
  const ref = parseDocumentRef(storageUrl)
  if (!ref) return /^https?:\/\//i.test(storageUrl) ? storageUrl : null
  const issued = await issue(svc as never, { bucket: ref.bucket, objectPath: ref.path, ttlSeconds: DOC_LINK_TTL_CEILING_SECONDS })
  return issued.ok ? issued.url ?? null : null
}
