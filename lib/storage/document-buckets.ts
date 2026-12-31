// lib/storage/document-buckets.ts
// ─────────────────────────────────────────────────────────────────────────────
// WHICH BUCKETS MAY SERVE A PERMANENT UNAUTHENTICATED URL, AND WHICH MAY NOT.
//
// A PUBLIC Supabase bucket serves every object it holds at
//
//     https://<proj>.supabase.co/storage/v1/object/public/<bucket>/<path>
//
// with no session, no RLS and NO EXPIRY. That URL is a bearer capability that
// never dies: once it exists — in an email body, a webhook payload, a browser
// history, a proxy log — the object behind it is readable by anyone holding the
// string, forever. It is the same class as a credential riding out in an export,
// except that a credential can be rotated and this cannot.
//
// PUBLIC IS NOT AUTOMATICALLY A DEFECT. A listing photo on a public listing page,
// an agent headshot, a brokerage logo, a business card, a rendered promo video,
// a voicemail-drop MP3 a carrier must fetch unauthenticated — those are MEANT to
// be world-readable, and signing them would be theatre. The defect is putting a
// board packet, a buyer's bank statement, a filled commission disclosure or a
// signed listing agreement behind the same primitive.
//
// So this module is the ONE VOCABULARY (CLAUDE.md §6) for that distinction, and
// the ONE ROUTER for issuing a URL against it. There is exactly one way a
// document-class object URL is minted in this tree, and it is
// issueBucketObjectUrl → signedDocUrl (lib/storage/signed-doc-url.ts, the
// write-time survivor) — never getPublicUrl, and never a fallback to
// getPublicUrl when signing fails. FAIL CLOSED: a caller that cannot get a
// signed URL gets a REASON and must refuse, because a fallback to public is
// exactly the shape that would undo this.
//
// The read-time survivor for a `client_documents` row is
// lib/kernel/document-custody.ts#issueGovernedDocumentUrl — short purpose-scoped
// TTL plus a document_access_log row. That one governs an ACCESS; this one
// governs the URL a WRITER persists. document-custody re-exports the predicate
// below so custody callers keep a single import surface.
//
// ── THE MEASUREMENT THAT SIZES THE RISK (live, project hrvaqgvukzxfskkcrwbt) ──
// Measured 2026-08-22 against storage.buckets / storage.objects:
//   public=true : agent-media, brokerage-assets, brokerage-forms, business-cards,
//                 documents, listing-media, media, video-assets
//   public=false: client-documents, offer-documents, transaction-documents
//   EVERY bucket holds ZERO objects.
// Nothing has leaked yet. Every fix below is pre-traffic, which is the only
// window in which the bucket flip in
// scripts/1108-private-document-buckets.sql is free.
//
// ── A NEWER MEASUREMENT SUPERSEDES PART OF THAT (2026-08-26) ────────────────
// lib/storage/bucket-limits.ts is MACHINE-WRITTEN from storage.buckets and
// carries a body-sha256 that scripts/file-limit-truth-guard.ts recomputes, so it
// is the newest live reading in the tree. Generated 2026-08-26 it records
//   "documents":       { isPublic: false, … }
//   "brokerage-forms": { isPublic: false, … }
//   "agent-documents": { isPublic: false, … }   ← and it now EXISTS
// i.e. the three things scripts/1108-private-document-buckets.sql was written to
// do are DONE live. The 2026-08-22 block above is kept rather than rewritten
// because it is the measurement that justified the classification; it is simply
// four days stale on those three rows. Read bucket-limits.ts for "what is the
// bucket's visibility TODAY", and read this file for "what may it ever be".
// The two never disagree by design: this roster is the RULE, the flag is state.

import type { SupabaseClient } from "@supabase/supabase-js"
import { signedDocUrl, clampDocLinkTtl, toDocumentRef, parseDocumentRef, DOC_LINK_TTL_CEILING_SECONDS } from "./signed-doc-url"

/**
 * Buckets whose objects are MEANT to be world-readable — marketing surfaces and
 * media that a public page, a render worker or a telephony carrier fetches with
 * no session. Each entry carries the reason it is on this list; adding one is a
 * deliberate decision, not a default.
 *
 * THIS LIST IS THE ALLOWLIST. Anything not on it is document-class, so a bucket
 * nobody has classified yet fails CLOSED into signing (a signed URL still
 * fetches for whoever holds it, so the safe default is also the working one).
 */
export const PUBLIC_MEDIA_BUCKETS: Readonly<Record<string, string>> = {
  "listing-media":      "Listing photos and B-roll rendered onto public listing pages, MLS syndication and promo video.",
  "agent-media":        "Agent headshots, brand imagery and content-studio assets shown on public agent pages.",
  "business-cards":     "Generated business-card images — the entire point is that anyone can open the link.",
  "brokerage-assets":   "Brokerage logos and brand marks composited into public marketing.",
  "media":              "Voice/MMS audio a telephone carrier fetches UNAUTHENTICATED at delivery time (lib/providers/dispatch.ts).",
  "video-assets":       "TTS audio and rendered video the Remotion workers and public players fetch by URL.",
  "twin-avatars":       "The agent's own avatar image; the resulting twin speaks in published marketing video.",
  "twin-voice-samples": "The agent's own voice sample for their twin. UNRESOLVED: a voice print is closer to biometric than to marketing — public is defensible only because the clone it trains speaks publicly anyway. Flagged for the owner rather than silently reclassified.",
}

/**
 * Buckets that hold DOCUMENTS — brokerage financials, client/buyer financial
 * paperwork, transaction paperwork and the forms those are filled onto. A
 * permanent public URL is never correct for one of these.
 *
 * Listed explicitly (rather than left to the not-in-the-allowlist rule) so the
 * guard has a positive roster to check the migration and the call sites against.
 * Four of these buckets do not exist live yet — they are created on first write
 * by lib/storage/buckets.ts#ensureBucket, which is exactly why that function's
 * default had to stop being `public: true`.
 */
export const DOCUMENT_CLASS_BUCKETS: Readonly<Record<string, string>> = {
  "client-documents":       "Client/buyer financial paperwork — pre-approvals, proof of funds, bank statements, tax returns. Already public=false live.",
  "offer-documents":        "Offer PDFs and counters. Already public=false live.",
  "transaction-documents":  "Closed-file transaction record. Already public=false live.",
  "documents":              "The universal document lane — offer attachments, listing agreements, inbound-email attachments, board packets (lib/kernel/board-packet.ts), certificates, AND every PDF the platform PRODUCES for a client under client-docs/ (GENERATED_DOCUMENT_BUCKET below). Live public=false per lib/storage/bucket-limits.ts (2026-08-26).",
  "brokerage-forms":        "Broker-uploaded transaction forms AND the FILLED copies written alongside them under filled/ (app/actions/buyer-offer/prefill-storage-form.ts). A filled offer form carries the buyer's name, price and terms. Live public=false per lib/storage/bucket-limits.ts (2026-08-26).",
  "cda-templates":          "Brokerage commission-disclosure templates — proprietary brokerage paperwork. Not yet created live.",
  "cda-filled":             "FILLED commission disclosures — commission splits, a brokerage financial. Not yet created live.",
  "commission-agreements":  "Signed agent commission / independent-contractor agreements. Not yet created live.",
  "receipts":               "Expense receipts attached to the brokerage P&L. Not yet created live.",
  "personal-videos":        "A video addressed to ONE contact — the agent's personal welcome video above all (owner ruling 6: 'visible only to that contact and the relevant agent/tenant'). Until wave 146 these rendered into the PUBLIC video-assets bucket, so the URL played for anyone. SERVICE-ONLY: no storage.objects policy admits a session; the portal reader mints a short-lived signed URL after its session gate (lib/portal/welcome-video.ts). Not created live yet — the first personal render creates it private (lib/storage/buckets.ts ensureBucket) or the owner runs docs/operations/OWNER-SQL.md §H.",
  "agent-documents":        "An agent's real-estate LICENSE document and E&O insurance certificate (app/dashboard/onboarding/license). The upload runs in the BROWSER, so lib/storage/buckets.ts#ensureBucket never sees it and cannot create it — it had to be created by migration, and lib/storage/bucket-limits.ts (2026-08-26) now records it existing with isPublic:false and a 10 MB limit.",
}

/**
 * WHERE A PDF THE PLATFORM PRODUCED FOR A CLIENT LANDS. One spelling (§6) for
 * the two producers that write under `client-docs/<brokerage>/…`:
 * lib/documents/client-document-producer.ts#produceClientDocument (CMAs, net
 * sheets, guides, presentations, brochures, packets, recruiting pitches) and
 * lib/kernel/appraiser-packet.ts#composeAppraiserPacket.
 *
 * ── WHY THIS CONSTANT EXISTS AT ALL ─────────────────────────────────────────
 * Both producers called `hostRenderedMedia(svc, "client-docs/…", buf,
 * "application/pdf")` and took its DEFAULT bucket, `video-assets` — which is on
 * the PUBLIC_MEDIA_BUCKETS allowlist above. So every generated client document
 * received a permanent unauthenticated URL, which this module says in as many
 * words is never correct for a document. The bytes were routed correctly through
 * the one issuer; the BUCKET was the defect, and a bucket argument that is
 * omitted is exactly the kind of decision nobody can see being made. Naming it
 * here makes the choice reviewable and keeps both producers on one answer.
 *
 * ── WHY `documents` AND NOT A NEW BUCKET ────────────────────────────────────
 * `documents` is the universal document lane, it EXISTS live and is already
 * public=false (bucket-limits.ts, 2026-08-26), and lib/kernel/board-packet.ts
 * already writes brokerage financials into it and mints through
 * issueBucketObjectUrl — so this follows the established path rather than
 * opening a second one. A new bucket would not exist live until a migration ran,
 * and until then every client PDF would fail with "Bucket not found".
 */
export const GENERATED_DOCUMENT_BUCKET = "documents"

/**
 * WHERE A VIDEO ADDRESSED TO ONE CONTACT LANDS (wave 146, lane 146Z — lane 146C's finding: the
 * personal welcome video was hosted in the PUBLIC `video-assets` bucket, so its URL played for
 * anyone who held it). The render hosts (app/api/cron/poll-did-videos, app/api/internal/remotion/
 * render-composition, lib/did/result-url-rehost-sweep.ts) choose it through
 * lib/remotion/media-host.ts renderHostBucketFor — the same contact_id rule
 * lib/video/public-video.ts classifyPublicVideo uses ("addressed_to_a_contact" is never public).
 */
export const PERSONAL_VIDEO_BUCKET = "personal-videos"

/**
 * How long a personal video URL minted ON READ for the contact's portal stays valid. Short on
 * purpose: the page is re-rendered per visit and mints a fresh one, so a link copied out of the
 * page dies within the hour (the persisted write-time URL never reaches the contact's page).
 */
export const PERSONAL_VIDEO_URL_TTL_SECONDS = 60 * 60

/**
 * PURE. Is this bucket document-class — i.e. must its URLs be signed?
 *
 * FAIL CLOSED by construction: the answer is "yes" for every bucket that is not
 * on the PUBLIC_MEDIA_BUCKETS allowlist, so a bucket introduced tomorrow and
 * classified by nobody is signed rather than served forever. "Nobody checked"
 * must never render as "checked and fine" (CLAUDE.md §4).
 */
export function isDocumentClassBucket(bucket: string | null | undefined): boolean {
  if (!bucket) return true
  return !(bucket in PUBLIC_MEDIA_BUCKETS)
}

/** The reason a bucket is classified the way it is — for reports and the guard. */
export function bucketClassReason(bucket: string): string {
  return (
    PUBLIC_MEDIA_BUCKETS[bucket] ??
    DOCUMENT_CLASS_BUCKETS[bucket] ??
    "unclassified — treated as document-class (fail closed); add it to one of the two rosters in lib/storage/document-buckets.ts"
  )
}

export type BucketUrlResult =
  | { ok: true; url: string; kind: "signed" | "public"; ttlSeconds: number | null }
  /** A document-class object a WRITER persists: `url` is a `docref://` reference, not a link (lib/storage/signed-doc-url.ts). */
  | { ok: true; url: string; kind: "reference"; ttlSeconds: null }
  | { ok: false; reason: string }

/**
 * THE ONE WAY a writer turns an object it just stored into the value it may keep or hand on.
 *
 *   · public-media bucket → getPublicUrl, which is correct for that class.
 *   · document-class bucket, NO ttlSeconds → a `docref://` REFERENCE (wave 154, lane 154M). This is what a row stores: a
 *     stable, non-secret bucket + path a person opens only through the session-gated door (lib/storage/signed-doc-url.ts
 *     documentOpenHref → app/api/documents/open) and a server consumer resolves at use time. Until wave 154 this branch
 *     minted a TEN-YEAR signed URL for the caller to persist — a bearer link that outlived every revocation.
 *     TOMBSTONE (§1): that default (DOC_URL_TTL_SECONDS) is deleted; survivor: toDocumentRef (lib/storage/signed-doc-url.ts).
 *   · document-class bucket WITH ttlSeconds → a short signed URL for a use that happens NOW, clamped to
 *     DOC_LINK_TTL_CEILING_SECONDS. If signing fails the caller gets { ok: false, reason } and MUST refuse. There is
 *     deliberately no public fallback: falling back to a permanent unauthenticated URL on the sad path is the whole defect
 *     this closes.
 *
 * Honest about supabase-js (CLAUDE.md §3): a refusal RESOLVES rather than throwing, so signedDocUrl's empty-string return is
 * read as a failure here instead of being handed onward as a URL.
 */
export async function issueBucketObjectUrl(
  client: SupabaseClient,
  params: { bucket: string; objectPath: string; ttlSeconds?: number },
): Promise<BucketUrlResult> {
  const { bucket, objectPath } = params

  if (!isDocumentClassBucket(bucket)) {
    try {
      const { data } = client.storage.from(bucket).getPublicUrl(objectPath)
      const url = data?.publicUrl ?? ""
      if (!url) return { ok: false, reason: `getPublicUrl returned no URL for ${bucket}/${objectPath}` }
      return { ok: true, url, kind: "public", ttlSeconds: null }
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) }
    }
  }

  if (params.ttlSeconds === undefined) {
    try {
      return { ok: true, url: toDocumentRef(bucket, objectPath), kind: "reference", ttlSeconds: null }
    } catch (e) {
      return { ok: false, reason: e instanceof Error ? e.message : String(e) }
    }
  }

  const ttlSeconds = clampDocLinkTtl(params.ttlSeconds)
  let signed = ""
  try {
    signed = await signedDocUrl(client, bucket, objectPath, ttlSeconds)
  } catch (e) {
    return { ok: false, reason: e instanceof Error ? e.message : String(e) }
  }
  if (!signed) {
    return {
      ok: false,
      reason:
        `could not mint a signed URL for the document-class bucket '${bucket}' ` +
        `(${objectPath}) — refusing rather than falling back to a permanent public URL. ` +
        `Why this bucket is document-class: ${bucketClassReason(bucket)}`,
    }
  }
  return { ok: true, url: signed, kind: "signed", ttlSeconds }
}

/**
 * A stored document reference as a link an e-sign provider can fetch, minted at use (call it only after the caller's gate). The
 * stored value is a `docref://` reference or an older signed URL, read by the one parser; the lifetime is the signer's ceiling
 * (one hour), never a persisted link. Used by the addendum send and the spouse's send.
 */
export async function signableDocumentUrl(svc: SupabaseClient<any, any, any>, storageUrl: string): Promise<string | null> {
  const ref = parseDocumentRef(storageUrl)
  if (!ref) return /^https?:\/\//i.test(storageUrl) ? storageUrl : null
  const issued = await issueBucketObjectUrl(svc as never, { bucket: ref.bucket, objectPath: ref.path, ttlSeconds: DOC_LINK_TTL_CEILING_SECONDS })
  return issued.ok ? issued.url : null
}
