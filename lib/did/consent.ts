// lib/did/consent.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE CONSENT STEP THAT AVATAR CREATION CANNOT SKIP.
//
// A V3 Instant Avatar — the "build my twin from a short video" flow this OS
// sells — REQUIRES a recorded consent statement. Not a checkbox: D-ID mints a
// short random passcode, the agent must say it aloud on camera, and D-ID then
// runs three checks before the avatar is allowed to exist:
//
//   · transcription — what was said matches the script, including the passcode;
//   · face recognition — the face in the consent matches the avatar footage;
//   · voice verification — the voice in the consent matches the footage.
//
// We had NONE of it. create-avatar posted a source_url with no consent_id, so
// every video-sourced twin was being submitted without the one thing the
// endpoint exists to require. That is the whole avatar loop, open at the front.
//
// ── TWO RULES THAT SHAPE THIS FILE ──────────────────────────────────────────
// THE CONSENT MUST BE RECORDED, NOT UPLOADED. D-ID is explicit that webcam
// capture is required and file upload is not allowed, "for security reasons" —
// the point is to prove a live human said the passcode, and an uploaded file
// proves nothing. So the capture surface deliberately offers no file picker,
// unlike the avatar-footage step next to it.
//
// CONSENT IS REUSABLE, AND SHOULD BE REUSED. Once verified it is saved against
// the account and can back any number of future avatars. Re-prompting an agent
// to perform a passcode on camera every time they re-record a twin would be a
// self-inflicted wound, so the resolver returns an existing verified consent
// before it ever mints a new one.
//
// Transcribed from the D-ID reference (POST /consents, POST /consents/{id}/video,
// GET /consents/{id}) plus their published consent-process article.

import "server-only"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { classifyDidError, consentRequiredFor, type DidFailure, type ConsentLanguage } from "./contract"

// The pure half lives in ./contract so client components and guards can read it
// without importing this server-only module.
export {
  CONSENT_LANGUAGES, normalizeConsentLanguage, consentRequiredFor, CONSENT_INSTRUCTIONS,
} from "./contract"
export type { ConsentLanguage } from "./contract"

const DID_BASE = "https://api.d-id.com"

function didKey(): string {
  const key = process.env.DID_API_KEY
  if (!key) throw new Error("DID_API_KEY is not configured")
  return key
}


export interface MintedConsent {
  ok: true
  consentId: string
  /**
   * The passcode the agent must READ ALOUD. D-ID documents it as "a random text
   * with 3 words"; it is the anti-replay half of the check, so it has to reach
   * the screen verbatim — paraphrasing it fails the transcription step.
   */
  consentText: string
  createdAt: string | null
}

export type ConsentResult = MintedConsent | { ok: false; failure: DidFailure }

/**
 * Mint a consent and get the passcode to display.
 *
 * Cheap and idempotent-ish from our side: a consent that is never completed
 * simply expires unused, so minting one per attempt is safe.
 */
export async function mintConsent(language: ConsentLanguage = "english"): Promise<ConsentResult> {
  try {
    const res = await callConnector<{ id?: string; text?: string; created_at?: string }>({
      connector: "did", baseUrl: DID_BASE, path: "/consents", method: "POST",
      auth: { style: "basic", username: didKey(), password: "" },
      body: { language },
    })
    if (!res.ok || !res.data?.id || !res.data?.text) {
      return { ok: false, failure: classifyDidError(res.status ?? null, res.data ?? { description: res.error }) }
    }
    return { ok: true, consentId: res.data.id, consentText: res.data.text, createdAt: res.data.created_at ?? null }
  } catch (e) {
    return { ok: false, failure: classifyDidError(null, { description: e instanceof Error ? e.message : String(e) }) }
  }
}

export interface ConsentVerifyResult {
  ok: boolean
  /** Set when D-ID rejected the recording. */
  failure?: DidFailure
}

/**
 * Submit the recorded consent video for verification.
 *
 * The documented failure here is ConsentTextSimilarityError — the agent did not
 * say the passcode closely enough. That gets its own message because it is the
 * one failure the agent can fix immediately by recording again, and telling
 * them "consent failed" would send them looking for a settings problem that
 * does not exist.
 */
export async function uploadConsentVideo(
  consentId: string, sourceUrl: string,
): Promise<ConsentVerifyResult> {
  try {
    const res = await callConnector<Record<string, unknown>>({
      connector: "did", baseUrl: DID_BASE, path: `/consents/${encodeURIComponent(consentId)}/video`,
      method: "POST",
      auth: { style: "basic", username: didKey(), password: "" },
      body: { source_url: sourceUrl },
    })
    if (!res.ok) {
      const body = (res.data ?? { description: res.error }) as { kind?: unknown }
      const failure = String(body?.kind ?? "") === "ConsentTextSimilarityError"
        ? {
            ...classifyDidError(res.status ?? null, body),
            kind: "BadRequestError" as const,
            userMessage:
              "We couldn't match the passcode you read to the one on screen. " +
              "Record again and say the three words exactly as they appear, clearly and at a normal pace.",
          }
        : classifyDidError(res.status ?? null, body)
      return { ok: false, failure }
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, failure: classifyDidError(null, { description: e instanceof Error ? e.message : String(e) }) }
  }
}

interface ConsentStatus {
  ok: boolean
  exists: boolean
  /** D-ID's own status string, when it reports one. */
  status: string | null
  failure?: DidFailure
}

/** Read a consent back — used to confirm a stored consent is still good. */
// Module-private since 2026-09-08 — no importer outside this file (category B tranche).
async function getConsent(consentId: string): Promise<ConsentStatus> {
  try {
    const res = await callConnector<{ status?: string }>({
      connector: "did", baseUrl: DID_BASE, path: `/consents/${encodeURIComponent(consentId)}`,
      method: "GET",
      auth: { style: "basic", username: didKey(), password: "" },
    })
    if (!res.ok) {
      const failure = classifyDidError(res.status ?? null, res.data ?? { description: res.error })
      return { ok: false, exists: res.status !== 404, status: null, failure }
    }
    return { ok: true, exists: true, status: res.data?.status ?? null }
  } catch (e) {
    return { ok: false, exists: false, status: null, failure: classifyDidError(null, { description: e instanceof Error ? e.message : String(e) }) }
  }
}



// ─────────────────────────────────────────────────────────────────────────────
// The stored side — one verified consent per agent, reused forever
// ─────────────────────────────────────────────────────────────────────────────

type AnyClient = { from: (t: string) => any }

export interface StoredConsent {
  id: string
  didConsentId: string
  consentText: string
  status: "pending" | "verified" | "failed"
  /**
   * THE PROVENANCE OF THE CONSENT — when it was granted, in what language it
   * was recorded, and the recording that proves it.
   *
   * All three were written (POST /api/did/consent stamps `language`, POST
   * /api/did/consent/verify stamps `source_url` and `verified_at`) and read by
   * NOTHING. This is a legal likeness consent: the record that an agent agreed
   * to their own face and voice backing generated video. A consent whose date,
   * language and evidence cannot be read is a consent that cannot be produced
   * when it is challenged — the only moment it exists for. Nullable because a
   * pending row has not been verified yet.
   */
  verifiedAt: string | null
  language: string | null
  /** The consent VIDEO the agent recorded. Evidence, not a play button — it is
   *  a provider-side URL and is surfaced as "on file / not on file". */
  sourceUrl: string | null
}

/**
 * THE ONE READ OF THE AGENT'S ON-CAMERA CONSENT (wave 159 Dec 23, lane MD2c — owner ruling 2026-12-23: an agent can withdraw
 * their own photo-presenter on-camera consent). A verified row is the consent; a verified row stamped `revoked_at` is a consent
 * its owner WITHDREW — the same two columns agent_voice_consents spells a withdrawal with (CLAUDE.md §6; added by
 * supabase/migrations/m1597-photo-presenter-consent-can-be-withdrawn.sql). Every reader asks through here: findVerifiedConsent
 * below is this answer's "verified" projection, so the D-ID mint, the avatar gate, the Simli face and Twin Studio's readiness all
 * read a withdrawn consent as no consent; the render door and the avatar submit read the other states to hold or refuse.
 *
 * A REFUSED READ IS NEVER CONSENT, AND NEVER "NONE" (CLAUDE.md §3): `unreadable`, with `columnMissing` when the refusal is the
 * withdrawal columns not existing yet (42703 / PGRST204 — the migration not applied), so a caller can say "not available yet".
 * Once a consent can be withdrawn an agent who records a new one has two verified rows; only one of them stands (the index).
 */
export type OnCameraConsentRead =
  | { state: "verified"; consent: StoredConsent }
  | { state: "withdrawn"; consentRowId: string; revokedAt: string; revokedByUserId: string | null }
  | { state: "missing" }
  | { state: "unreadable"; detail: string; columnMissing: boolean }

/** A refusal that says the withdrawal columns do not exist yet (the migration is written, not applied). */
export function isMissingWithdrawalColumn(error: { code?: string | null; message?: string | null } | null | undefined): boolean {
  if (!error) return false
  return error.code === "42703" || error.code === "PGRST204" || /revoked_(at|by_user_id)/.test(error.message ?? "")
}

export async function readOnCameraConsent(svc: AnyClient, agentId: string): Promise<OnCameraConsentRead> {
  const unreadable = (error: { code?: string | null; message?: string | null }): OnCameraConsentRead =>
    ({ state: "unreadable", detail: String(error.message ?? "refused"), columnMissing: isMissingWithdrawalColumn(error) })
  try {
    // The consent that STANDS — at most one per agent, so maybeSingle is safe: m1597's partial unique index
    // agent_did_consents_one_live_verified (verified AND not withdrawn) is the survivor of m322's one_verified, which a withdrawn
    // row (it stays 'verified', the evidence) kept beside a newly recorded one would otherwise break.
    const { data, error } = await svc.from("agent_did_consents")
      .select("id, did_consent_id, consent_text, status, verified_at, language, source_url, revoked_at")
      .eq("agent_id", agentId).eq("status", "verified").is("revoked_at", null)
      .maybeSingle()
    if (error) return unreadable(error)
    if (data) {
      return {
        state: "verified",
        consent: {
          id: data.id, didConsentId: data.did_consent_id,
          consentText: data.consent_text, status: "verified",
          verifiedAt: data.verified_at ?? null,
          language: data.language ?? null,
          sourceUrl: data.source_url ?? null,
        },
      }
    }
    // None stands: was one WITHDRAWN by its owner (newest first), or was none ever recorded?
    // revoked_by_user_id (lane MD2f): WHO withdrew it — read here, the one reader, so Twin Studio can tell the person "you withdrew
    // this on <date>". It is a user id: a caller turns it into "was it you?" on the server and never hands it to a client.
    const { data: gone, error: goneErr } = await svc.from("agent_did_consents")
      .select("id, revoked_at, revoked_by_user_id")
      .eq("agent_id", agentId).eq("status", "verified").not("revoked_at", "is", null)
      .order("revoked_at", { ascending: false }).limit(1)
    if (goneErr) return unreadable(goneErr)
    const w = (Array.isArray(gone) ? gone[0] : null) as { id: string; revoked_at: string | null; revoked_by_user_id?: string | null } | null
    if (w?.revoked_at) return { state: "withdrawn", consentRowId: w.id, revokedAt: String(w.revoked_at), revokedByUserId: w.revoked_by_user_id ?? null }
    return { state: "missing" }
  } catch (e) {
    return { state: "unreadable", detail: String((e as Error)?.message ?? e).slice(0, 200), columnMissing: false }
  }
}

/**
 * The agent's VERIFIED consent, if they have one — and NOT withdrawn (lane MD2c: readOnCameraConsent above is the one read).
 *
 * D-ID saves a completed consent account-side and lets it back any number of
 * future avatars, so this is checked before anything is minted. A refused read
 * is null here (fail closed); a caller that must tell "could not ask" from
 * "none" reads readOnCameraConsent.
 */
export async function findVerifiedConsent(
  svc: AnyClient, agentId: string,
): Promise<StoredConsent | null> {
  const read = await readOnCameraConsent(svc, agentId)
  return read.state === "verified" ? read.consent : null
}

/**
 * The consent id to send with an avatar submission, or null.
 *
 * Null is meaningful and is NOT an error here: a photo-sourced V2 avatar does
 * not need consent at all, and a video-sourced one that has no verified consent
 * yet must be stopped by the CALLER with an instruction to record one — not
 * quietly submitted without it, which is exactly what used to happen.
 */
export async function resolveConsentIdForAvatar(
  svc: AnyClient, agentId: string, sourceType: "photo" | "video",
): Promise<string | null> {
  if (!consentRequiredFor(sourceType)) return null
  const existing = await findVerifiedConsent(svc, agentId)
  if (!existing) return null
  // CONFIRM the stored consent still exists D-ID-side before reusing it — this
  // is what getConsent is for. A consent deleted on the D-ID account would
  // otherwise ride into the avatar submission and fail there with an opaque
  // provider error. Only a definite 404 discards; a transient provider failure
  // must NOT throw away a verified consent, so anything else returns the stored
  // id and lets the submission's own error handling speak.
  const check = await getConsent(existing.didConsentId)
  if (!check.ok && !check.exists && check.failure?.kind === "NotFoundError") {
    return null
  }
  return existing.didConsentId
}
