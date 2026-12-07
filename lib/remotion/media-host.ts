// lib/remotion/media-host.ts
// ─────────────────────────────────────────────────────────────────────────────
// ONE media host for every finished render. The finished product lives in
// SUPABASE STORAGE — we host the delivery URL.
//
// ── THE FALLBACK IS GONE, AND THAT IS THE POINT ─────────────────────────────
// This function used to end with:
//
//     } catch { /* fall through to blob */ }
//     const { put } = await import("@vercel/blob")
//     const uploaded = await put(path, bytes, { access: "public", contentType })
//     return uploaded.url
//
// Owner ruling (2026-08-26): "supabase buckets should be used for any file
// storage." So the fallback is deleted rather than kept as a safety net, and
// this is now the only host. Survivor for the Vercel Blob half: this function.
//
// WHAT THE FALLBACK ACTUALLY BOUGHT was not resilience, it was SILENCE. The
// `catch {}` swallowed every storage refusal — a missing bucket, an oversized
// object, a wrong mime type — and returned a working blob URL, so a
// misconfiguration that broke Supabase hosting looked exactly like success and
// could persist indefinitely with every render quietly landing somewhere the
// owner had ruled out. Removing it makes those failures LOUD, which is the
// behaviour CLAUDE.md §4 asks for: "nobody checked" must never render as
// "checked and fine".
//
// SO THIS NOW THROWS on failure, deliberately. Callers already sit inside a
// try/catch that marks the render failed (the coordinator, the render routes,
// poll-did-videos) — a render that cannot be hosted has not succeeded, and
// returning a URL that does not exist would be worse than raising.

import { checkUpload } from "@/lib/storage/file-limits"
import { issueBucketObjectUrl, PERSONAL_VIDEO_BUCKET } from "@/lib/storage/document-buckets"
import { removeOrRecordOrphan } from "@/lib/storage/put-and-sign"
import { isVideoContentType, probePlayableOutput, describeUnplayable } from "@/lib/video/playable-output"

/**
 * The default host bucket: PUBLIC, and what every existing caller used.
 *
 * READ THIS BEFORE OMITTING THE BUCKET ARGUMENT. `video-assets` is on
 * lib/storage/document-buckets.ts#PUBLIC_MEDIA_BUCKETS, so an object stored here
 * is issued a PERMANENT UNAUTHENTICATED URL — correct for a rendered reel, a TTS
 * track or a thumbnail a render worker fetches with no session, and wrong for
 * anything a person would call a document. Two producers of client PDFs took
 * this default by omission and every generated CMA, net sheet, listing packet,
 * recruiting pitch and appraiser packet received a never-expiring public link;
 * they now name lib/storage/document-buckets.ts#GENERATED_DOCUMENT_BUCKET.
 * scripts/public-bucket-egress-guard.ts section 9 holds that rule.
 */
export const RENDER_MEDIA_BUCKET = "video-assets"

/**
 * PURE (wave 146, lane 146Z). The bucket a finished render of THIS video project is hosted in.
 *
 * A project addressed to ONE contact (`contact_id` set — the agent's personal welcome video, a
 * client's CMA / equity / memory film) is never public marketing (lib/video/public-video.ts
 * classifyPublicVideo: "addressed_to_a_contact"), so its bytes go to the PRIVATE
 * PERSONAL_VIDEO_BUCKET and are served through a signed URL — the contact's portal mints a
 * short-lived one on every read (lib/portal/welcome-video.ts). Every other render keeps the
 * public bucket its caller names (default video-assets). Before wave 146 the welcome video sat in
 * video-assets and its URL played for anyone holding it (lane 146C, Still open 4).
 */
export function renderHostBucketFor(
  project: { contact_id?: string | null } | null | undefined,
  publicBucket: string = RENDER_MEDIA_BUCKET,
): string {
  return project?.contact_id ? PERSONAL_VIDEO_BUCKET : publicBucket
}

/**
 * PURE (wave 159, lane 159D — acceptance 43, "private images/videos when subject data is sensitive"). The bucket a render KEYED TO A
 * LISTING PRESENTATION is hosted in when its composition prints comparable sales: the agent's MEETING reel (CMAReel — comparable
 * addresses with sale, list and adjusted prices beside the seller's own home) is the seller's private market analysis, never a public
 * marketing asset. Measured at a695bfb14 it was hosted in the public video-assets bucket and its URL played for anyone holding it.
 * It now goes to the PRIVATE bucket (a stored reference; the agent opens it through the session-gated document door, an approved
 * share mints a grant). Every other render keeps the bucket its caller names — the seller's pre-meeting section cards are price-free
 * by construction and are played by the release-gated plan page.
 */
export const PRIVATE_PRESENTATION_COMPOSITIONS: readonly string[] = Object.freeze(["CMAReel"])
export function renderHostBucketForPresentation(
  entityType: string | null | undefined,
  compositionId: string | null | undefined,
  publicBucket: string = RENDER_MEDIA_BUCKET,
): string {
  return entityType === "listing_presentation" && !!compositionId && PRIVATE_PRESENTATION_COMPOSITIONS.includes(compositionId) ? PERSONAL_VIDEO_BUCKET : publicBucket
}

/** The private bucket is not live until its first write; created PRIVATE by the one helper, once per process. */
let personalBucketEnsured: Promise<void> | null = null
async function ensurePersonalVideoBucket(): Promise<void> {
  personalBucketEnsured ??= (async () => {
    const { ensureBucket } = await import("@/lib/storage/buckets")
    await ensureBucket(PERSONAL_VIDEO_BUCKET, { public: false })
  })().catch((e) => {
    personalBucketEnsured = null // a failed ensure is retried by the next write; the upload below says why it failed
    console.error("[media-host] could not ensure the private personal-videos bucket:", e instanceof Error ? e.message : String(e))
  })
  return personalBucketEnsured
}

/**
 * Store finished render bytes and return the URL to persist.
 *
 * @param bucket  Overrides the default `video-assets`. Added so the audio and
 *                print lanes that used to call Vercel Blob directly can name
 *                the bucket their asset actually belongs in (carrier-fetched
 *                audio → `media`, for instance) instead of piling every media
 *                class into one bucket. Existing callers omit it and are
 *                unaffected — but see RENDER_MEDIA_BUCKET above: omitting it is
 *                a decision to publish a permanent public URL, so DOCUMENT bytes
 *                (`application/pdf` and friends) must always name their bucket.
 *
 * @throws if the bytes cannot be stored or no URL can be minted.
 */
export async function hostRenderedMedia(
  svc: any,
  path: string,
  bytes: Buffer,
  contentType: string,
  bucket: string = RENDER_MEDIA_BUCKET,
): Promise<string> {
  // THE PLAYABILITY PROBE (wave 142, lane 142F; owner: "a render is complete only
  // when the output is PLAYABLE, never because a status column says success").
  // This is the ONE host every finished video goes through — the coordinator, the
  // three render routes, the D-ID poller, the hybrid composite — so it is the one
  // place the bytes can be judged before a URL exists for anything to stamp
  // `succeeded` with. A video/* buffer that is empty, truncated, has no moov/mdat
  // or a zero duration is REFUSED here (lib/video/playable-output.ts, pure header
  // parse — ffmpeg-static ships no ffprobe); the throw lands in every caller's
  // existing failure path (the row goes `failed` with the probe's reasons, the
  // queue's bounded retry and lib/remotion/render-escalation.ts take it from
  // there). PNGs, PDFs and MP3s are not judged — the probe answers only for video.
  if (isVideoContentType(contentType)) {
    const probe = probePlayableOutput(bytes, contentType)
    if (!probe.ok) {
      throw new Error(`[media-host] refusing to host ${bucket}/${path}: the playability probe failed — ${describeUnplayable(probe)}`)
    }
  }

  // THE GATE, before the bytes move. These bytes are server-generated rather
  // than caller-supplied, so this is not an untrusted-input check — it is a
  // check that the destination can actually hold what we are about to send.
  // A render that exceeds its bucket's limit fails here with a readable reason
  // instead of as an opaque storage refusal halfway through the upload.
  //
  // The transport is NOT a Vercel function body here: the bytes are already in
  // this process and go out through the Storage API, so `direct_to_storage` is
  // the honest transport and the bucket's own limit is the only ceiling.
  const gate = checkUpload({
    bucket,
    transport: "direct_to_storage",
    bytes: bytes.length,
    contentType,
  })
  if (!gate.ok) {
    throw new Error(`[media-host] refusing to store ${bucket}/${path}: ${gate.reason}`)
  }

  if (bucket === PERSONAL_VIDEO_BUCKET) await ensurePersonalVideoBucket()

  // supabase-js RESOLVES refusals (CLAUDE.md §3) — read the error rather than
  // assuming a settled promise means the object landed.
  const { error } = await svc.storage
    .from(bucket)
    .upload(path, bytes, { contentType, upsert: true })
  if (error) {
    throw new Error(`[media-host] ${bucket}/${path} upload refused: ${error.message}`)
  }

  // ONE issuer (lib/storage/document-buckets.ts) rather than a bare
  // getPublicUrl, so a bucket that is later reclassified as document-class
  // starts being signed here without this file changing.
  const issued = await issueBucketObjectUrl(svc, { bucket, objectPath: path })
  if (!issued.ok) {
    // THE BYTES ARE ALREADY IN THE BUCKET AT THIS POINT, so throwing without
    // undoing the upload leaves an object nothing in the system knows about —
    // exactly the orphan class lib/storage/put-and-sign.ts was written for, and
    // its `removeOrRecordOrphan` is the survivor for the undo (do NOT re-roll it
    // here). This branch used to be unreachable in practice: every caller took
    // the public-media path, where issuing a URL is local string building that
    // cannot be refused. It became REACHABLE the moment document-class callers
    // arrived, because signing is a network call that can fail — so the
    // compensation has to exist before the failure does, not after.
    const undo = await removeOrRecordOrphan(svc, {
      bucket,
      objectPath: path,
      reason: "media_host_url_issue_failed",
      detail: `issueBucketObjectUrl refused: ${issued.reason}`,
    })
    throw new Error(
      `[media-host] ${bucket}/${path} stored but no URL could be issued: ${issued.reason}` +
        (undo.orphanRemoved
          ? " (the stored object was removed)"
          : undo.orphanRecorded
          ? " (the object could NOT be removed and was recorded on storage_orphaned_objects)"
          : ` (the object could NOT be removed and the worklist write was refused: ${undo.orphanUnrecordedReason})`),
    )
  }
  return issued.url
}
