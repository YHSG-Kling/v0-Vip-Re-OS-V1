/**
 * lib/providers/simli/faces.ts
 *
 * ensureSimliFaceForAgent — creates/looks up the agent's Simli `faceId` from
 * their ALREADY-CONSENTED D-ID twin source image. NEVER a fresh likeness
 * without the consent row (wave 62 lane brief, verbatim: "read how
 * create-avatar records consent and gate on that row; no consent → no Simli
 * face, return a typed refusal").
 *
 * THE CONSENT GATE IS REUSED, NOT RE-IMPLEMENTED (§1/§6). app/api/did/
 * create-avatar/route.ts's own consent step (lib/did/consent.ts —
 * `agent_did_consents`, one verified row per agent, checked via
 * `findVerifiedConsent`) is the ONE place this OS records that an agent
 * agreed to their own face/voice backing generated video. A Simli twin is
 * still that same agent's likeness driving generated video — it needs the
 * SAME proof, not a second, weaker bar this file invents. This module NEVER
 * touches app/api/did/create-avatar or lib/did/consent.ts's write path — it
 * only READS findVerifiedConsent, exactly as create-avatar's own
 * resolveConsentIdForAvatar does.
 *
 * THE SOURCE IMAGE: agent_avatar_assets.avatar_url — the self-hosted still
 * D-ID's own webhook renders from the twin (lib/did/avatar-completion.ts
 * pickAvatarImageUrl: "the good asset", high-res-first), the same row
 * did_agent_id/did_avatar_id already live on. simli_face_id is cached
 * alongside them there (migration m627, applied live 2026-09-14) rather than on
 * a new table — §1: one twin/profile row per agent, not a second identity
 * table per provider.
 *
 * THE FACE-CREATION CONTRACT (docs.simli.com/api-reference, fetched by the
 * integrator 2026-09-14 — transcribed, not memory; lane 62A's first draft
 * posted to a guessed "/textToFace" and recorded that as UNRESOLVED):
 *   POST https://api.simli.ai/faces/trinity?face_name=<name>&gsVersion=GSA_1.0
 *     header: x-simli-api-key   body: multipart/form-data { image: <binary> }
 *     (JPEG/PNG/WEBP < 5 MB, ≥ 512×512, one camera-facing head ≥ 15 % of the
 *     image height — the /faces/trinity/preprocess endpoint reframes a portrait
 *     to that framing and is NOT called here: the twin's D-ID still is already
 *     a centered head-and-shoulders render.)
 *   GET  https://api.simli.ai/faces/trinity/generation_status?face_id=<id>
 *   Generation is ASYNC — Simli's own "Create Avatar" page says it "can take a
 *   couple of hours". The legacy POST /faces/legacy (ex-/generateFaceID) is
 *   marked deprecated in the spec and is not used. Both endpoints' 200 bodies
 *   are `schema: {}` in the spec (undocumented), so the face id is read from
 *   the first present of face_id / faceId / id / character_uid and a body with
 *   none of them is a typed ProviderError — never a fabricated id.
 *
 * ASYNC CONSEQUENCE: a face minted THIS call is not renderable THIS call.
 * `created: true` tells lib/live-agent/face-render.ts's Simli adapter to fall
 * through to the same-brain text chat for this session (the cached
 * simli_face_id serves the next one) rather than mint a session token on a
 * face Simli would reject with startup_error.
 *
 * WAVE 159 (lane 159M) — WHY THE BACKUP FACE NEVER CAME UP, and what changed (docs.simli.com/api-reference, re-read
 * 2026-12-04: generate-trinity-face, check-trinity-generation-status, check-that-a-face-can-be-used, delete-a-face):
 *   1. THE MODEL VERSION. This file pinned `gsVersion=GSA_1.0`. Simli now documents GSA_1.0 (Trinity-1) as "only available
 *      to accounts created before October 26, 2026" and answers 403 to any newer account — so on a new platform account
 *      every face creation was refused and the backup leg could never exist. The default is now the documented default,
 *      GSA_2.0 (Trinity-2); an older account can pin GSA_1.0 with SIMLI_FACE_MODEL (whitelisted, never passed raw).
 *      A 403 here is "the plan has no avatar generations left" — typed `PlanLimit`, the owner's to fix, never retried.
 *   2. A CACHED ID WAS TRUSTED FOREVER. The id was cached the moment creation was ENQUEUED and every later session minted a
 *      token on it without asking whether the build finished — a face still building, or one whose build FAILED, gave the
 *      browser a startup_error every time, and the one-face-per-(agent, twin) idempotency key replayed the failed id
 *      forever. Readiness is now asked before a token is minted (checkSimliFaceReady: generation status, then — because
 *      Simli forgets a generation 24 hours after it ends — whether the face itself exists). A face that FAILED or no longer
 *      exists is cleared and re-created ONCE under a key that names the failed id; a face still building means text chat
 *      for this session.
 *   3. DELETION. deleteSimliFace (DELETE /faces/trinity/{id}) is the provider-side half of withdrawing an agent's likeness
 *      (lib/did/voice-consent.ts revokeAgentLikenessEverywhere) — a face is never left at the provider after its owner left.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { findVerifiedConsent } from "@/lib/did/consent"
import { SIMLI_BASE } from "./client"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

type Svc = ReturnType<typeof createServiceClient>

export interface EnsureSimliFaceResult {
  ok: true
  faceId: string
  /** true = the face was ENQUEUED on this call and is still generating
   *  (see the ASYNC CONSEQUENCE note in the file header) — not yet usable for
   *  a session token. false = cached, generated earlier. */
  created: boolean
  /** Wave 159 (159M): Simli itself says this face is built and usable (generation `completed`, or the face exists). Only a
   *  ready face may have a session token minted on it; false = still building (text chat for this session). */
  ready: boolean
  /** Wave 156 (156S): the agent's tenant — the budget / receipt scope of this face AND of the session token minted on it. */
  brokerageId?: string | null
}

export interface EnsureSimliFaceRefusal {
  ok: false
  /** Typed so a caller (the session-route fail-over branch, the proof
   *  script) can tell "not configured" from "no consent" from "no image yet"
   *  from a genuine provider error, instead of one opaque string. */
  kind: "NotConfigured" | "ConsentRequired" | "NoTwinImage" | "ProviderError" | "BudgetExceeded" | "PlanLimit"
  error: string
}

/** The two Trinity model versions Simli documents. GSA_2.0 is the provider's default and the only one open to an account
 *  created on or after 2026-10-26 (docs.simli.com generate-trinity-face, read 2026-12-04). */
// Module-private (with the two helpers below): one caller each, all in this file — the proof drives them through
// ensureSimliFaceForAgent, the product entrypoint, never directly.
const SIMLI_FACE_MODELS = ["GSA_2.0", "GSA_1.0"] as const
type SimliFaceModel = (typeof SIMLI_FACE_MODELS)[number]

/** PURE — the model version a face is built with: SIMLI_FACE_MODEL when it names a documented version, else GSA_2.0.
 *  Whitelisted: an unrecognized value is ignored, never forwarded to the provider. */
function simliFaceModel(env: string | undefined = process.env.SIMLI_FACE_MODEL): SimliFaceModel {
  const v = (env ?? "").trim()
  return (SIMLI_FACE_MODELS as readonly string[]).includes(v) ? (v as SimliFaceModel) : "GSA_2.0"
}

/** What Simli says about one face, before a session token is minted on it. */
type SimliFaceReadiness =
  | { state: "ready"; basis: "generation_completed" | "face_exists" }
  | { state: "generating"; basis: string }
  | { state: "failed" | "missing"; basis: string }
  | { state: "unknown"; basis: string }

/** PURE — Simli's documented generation states (check-trinity-generation-status) → readiness. `not_found` is NOT a verdict:
 *  Simli stops tracking a generation 24 hours after it ends, so an old, finished face reads not_found — the caller then asks
 *  whether the face itself exists. */
function readinessFromGenerationStatus(status: unknown): SimliFaceReadiness | "ask_face" {
  switch (status) {
    case "completed": return { state: "ready", basis: "generation_completed" }
    case "pending": case "processing": return { state: "generating", basis: `generation ${status}` }
    case "failed": return { state: "failed", basis: "generation failed" }
    case "not_found": return "ask_face"
    default: return { state: "unknown", basis: `unrecognized generation status ${JSON.stringify(status ?? null).slice(0, 40)}` }
  }
}

/**
 * Is this face built and usable? Two non-billed reads through the ONE gateway: the generation status for this face id, and —
 * only when Simli no longer tracks the generation — GET /face/{id} (200 = it exists and we may use it; 404 = gone; 403 = not
 * ours). Never throws; a transport failure is `unknown`, which the caller treats as NOT ready (fail closed to text chat).
 */
async function checkSimliFaceReady(faceId: string): Promise<SimliFaceReadiness> {
  const key = (process.env.SIMLI_API_KEY ?? "").trim()
  if (!key) return { state: "unknown", basis: "SIMLI_API_KEY not configured" }
  const auth = { style: "header" as const, name: "x-simli-api-key", value: key }
  const gen = await callConnector<{ status?: string; generations?: Array<{ face_id?: string; status?: string }> }>({
    connector: "simli", baseUrl: SIMLI_BASE, path: "/faces/trinity/generation_status", method: "GET",
    query: { face_id: faceId }, auth, retry: false, timeoutMs: 8_000,
  })
  if (!gen.ok) return { state: "unknown", basis: `generation status unreadable (HTTP ${gen.status ?? "none"})` }
  // Prefer this face's own entry in `generations` — the top-level fields describe only the most recent generation.
  const own = (gen.data?.generations ?? []).find((g) => g?.face_id === faceId)
  const verdict = readinessFromGenerationStatus(own?.status ?? gen.data?.status)
  if (verdict !== "ask_face") return verdict
  const face = await callConnector<{ id?: string }>({
    connector: "simli", baseUrl: SIMLI_BASE, path: `/face/${encodeURIComponent(faceId)}`, method: "GET", auth, retry: false, timeoutMs: 8_000,
  })
  if (face.ok) return { state: "ready", basis: "face_exists" }
  if (face.status === 404) return { state: "missing", basis: "Simli has no such face" }
  if (face.status === 403) return { state: "missing", basis: "the face is not this account's" }
  return { state: "unknown", basis: `face lookup unreadable (HTTP ${face.status ?? "none"})` }
}

/**
 * DELETE /faces/trinity/{id} — the provider-side removal of an agent's face (docs.simli.com delete-a-face: 204 on success).
 * The shape revokeAgentLikenessEverywhere's `deleteSimliFace` seam takes (lib/did/voice-consent.ts): the provider's own status
 * and body, never a claimed deletion. Not configured → no call, status null. Wired by app/actions/agent-deactivation.ts.
 */
export async function deleteSimliFace(faceId: string): Promise<{ httpStatus: number | null; body: unknown }> {
  const key = (process.env.SIMLI_API_KEY ?? "").trim()
  if (!key || !faceId.trim()) return { httpStatus: null, body: key ? "no face id" : "SIMLI_API_KEY not configured — nothing was sent" }
  const r = await callConnector<unknown>({
    connector: "simli", baseUrl: SIMLI_BASE, path: `/faces/trinity/${encodeURIComponent(faceId.trim())}`, method: "DELETE",
    auth: { style: "header", name: "x-simli-api-key", value: key }, retry: false,
  })
  return { httpStatus: r.status, body: r.ok ? (r.data ?? null) : (r.errorBody ?? r.error) }
}

/**
 * Returns the cached Simli faceId for this agent's default twin, minting one
 * lazily from the twin's already-rendered avatar image if it doesn't exist
 * yet. Idempotent — safe to call on every fail-over attempt, same contract as
 * lib/did/agents.ts::ensureDIDAgent.
 *
 * Refuses (never throws) when: Simli isn't configured, the agent has no
 * verified D-ID consent on file, or the agent has no twin image yet — each a
 * distinct, actionable reason rather than a single 502.
 */
export async function ensureSimliFaceForAgent(
  agentId: string,
  svc: Svc = createServiceClient(),
  /**
   * WAVE 159 Dec 23 round B (lane MD2, P1-1): THE TWIN WHOSE GRANT WAS CHECKED. A session door that pinned a twin (the website
   * widget's own twin) asked THAT twin's grant; the Simli backup then minted and showed the agent's DEFAULT twin — a face
   * nobody asked about. Given, the face is that twin's (still the agent's own: pinned to agent_id too); absent, the default.
   */
  twinId?: string | null,
): Promise<EnsureSimliFaceResult | EnsureSimliFaceRefusal> {
  const key = (process.env.SIMLI_API_KEY ?? "").trim()
  if (!key) return { ok: false, kind: "NotConfigured", error: "SIMLI_API_KEY not configured" }

  // ── CONSENT GATE — reused, see file header ────────────────────────────────
  const consent = await findVerifiedConsent(svc, agentId)
  if (!consent) {
    return {
      ok: false,
      kind: "ConsentRequired",
      error:
        "This agent has no verified D-ID consent on file — a Simli face " +
        "cannot be created without the same recorded consent the video twin requires.",
    }
  }

  const twinQuery = svc
    .from("agent_avatar_assets")
    .select("id, simli_face_id, avatar_url, thumbnail_url, source_url, source_type")
    .eq("agent_id", agentId)
  const { data: twin } = await (twinId ? twinQuery.eq("id", twinId) : twinQuery.eq("is_default", true)).maybeSingle()

  // The agent's tenant, read once (agents.id → brokerage_id) — the scope of the paid door below and of the token minted on
  // this face. A refused read leaves it null: the door then books platform spend rather than skipping the receipt.
  const { data: agentTenant } = await svc.from("agents").select("brokerage_id").eq("id", agentId).maybeSingle()
  const brokerageId = ((agentTenant as { brokerage_id?: string | null } | null)?.brokerage_id ?? null)

  // ── Cache hit — but only a face Simli says is BUILT is ready (wave 159; see the file header, point 2) ─────────────────
  // `replacing` names a cached face whose build failed or that no longer exists: it is cleared and re-created ONCE, under an
  // idempotency key that names it — so a broken face is replaced, and a replacement is never bought twice.
  let replacing: string | null = null
  if (twin?.simli_face_id) {
    const readiness = await checkSimliFaceReady(twin.simli_face_id)
    if (readiness.state === "ready") return { ok: true, faceId: twin.simli_face_id, created: false, ready: true, brokerageId }
    if (readiness.state === "generating" || readiness.state === "unknown") {
      return { ok: true, faceId: twin.simli_face_id, created: false, ready: false, brokerageId }
    }
    replacing = twin.simli_face_id
    const { data: cleared, error: clearErr } = await svc
      .from("agent_avatar_assets")
      .update({ simli_face_id: null, updated_at: new Date().toISOString() })
      .eq("id", twin.id)
      .eq("simli_face_id", replacing)
      .select("id")
    // A refused or unmatched clear is not a reason to buy a second face on top of a row we could not correct.
    if (clearErr || (cleared ?? []).length !== 1) {
      return { ok: false, kind: "ProviderError", error: `Simli face ${replacing} is ${readiness.state} (${readiness.basis}) and its cached id could not be cleared${clearErr ? `: ${clearErr.message}` : ""}` }
    }
  }

  // ── ONE IMAGE. avatar_url/thumbnail_url are D-ID's own rendered still —
  // the best single photo on file for ANY twin (video- or photo-sourced).
  // A photo-sourced twin's raw source_url is a fallback for a twin whose
  // D-ID render hasn't completed yet; a VIDEO source_url is never used here
  // — Simli's custom-face intake documented to this lane is one still image,
  // and a video URL is not that. ──────────────────────────────────────────
  const imageUrl =
    twin?.avatar_url ?? twin?.thumbnail_url ?? (twin?.source_type === "photo" ? twin?.source_url ?? null : null)

  if (!twin || !imageUrl) {
    return {
      ok: false,
      kind: "NoTwinImage",
      error: "This agent has no ready twin image yet — Simli needs the same photo the D-ID twin already rendered.",
    }
  }

  // ── Create the Simli face — POST /faces/trinity, multipart image ─────────
  // The bytes come from OUR bucket (the twin's re-hosted still), so this
  // download is a same-tenant storage read, not vendor egress; the only
  // api.simli.ai call is the callConnector below (the one gateway).
  let imageBlob: Blob
  try {
    const dl = await fetch(imageUrl)
    if (!dl.ok) {
      return { ok: false, kind: "NoTwinImage", error: `Twin image could not be read (HTTP ${dl.status})` }
    }
    const bytes = await dl.arrayBuffer()
    if (bytes.byteLength === 0) {
      return { ok: false, kind: "NoTwinImage", error: "Twin image is empty" }
    }
    imageBlob = new Blob([bytes], { type: dl.headers.get("content-type") ?? "image/jpeg" })
  } catch (e) {
    return { ok: false, kind: "NoTwinImage", error: `Twin image download failed: ${(e as Error).message}` }
  }

  const form = new FormData()
  form.append("image", imageBlob, `twin-${twin.id}.jpg`)

  // THE PAID DOOR (wave 156, lane 156S) — lib/vendor-governance/paid-egress.ts runPaidEgress: the agent tenant's vendor
  // budget before Simli is reached, a receipt, the face booked once on success (no per-face price on file → a unit at
  // price_state 'unknown'), and ONE face per (agent, twin) — a retried creation replays the face it already started.
  type FaceRes = import("@/lib/agentic-os/connector-gateway").GatewayResponse<{ face_id?: string; faceId?: string; id?: string; character_uid?: string }>
  const idOf = (r: FaceRes) => r.data?.face_id ?? r.data?.faceId ?? r.data?.id ?? r.data?.character_uid ?? null
  const { runPaidEgress } = await import("@/lib/vendor-governance/paid-egress")
  const paid = await runPaidEgress<FaceRes>({
    brokerageId, vendor: "simli", usageType: "face_create", action: "video.simli_face.create",
    estimatedCostUsd: 0, units: 1, priceUnknown: true,
    subject: { type: "agent_avatar_asset", id: twin.id, ref: agentId },
    idempotencyKey: replacing ? `simli_face:${agentId}:${twin.id}:after:${replacing}` : `simli_face:${agentId}:${twin.id}`,
    systemSource: "live_agent_face",
    metadata: { gs_version: simliFaceModel(), ...(replacing ? { replaces_face_id: replacing } : {}) },
  }, () => callConnector<{ face_id?: string; faceId?: string; id?: string; character_uid?: string }>({
    connector: "simli",
    baseUrl: SIMLI_BASE,
    path: "/faces/trinity",
    method: "POST",
    query: { face_name: `agent-${agentId}`, gsVersion: simliFaceModel() },
    auth: { style: "header", name: "x-simli-api-key", value: key },
    body: form,
    bodyType: "multipart",
  }), (r) => ({ ok: r.ok && !!idOf(r), providerRef: idOf(r), error: r.ok ? null : r.error }))
  if (!paid.ran && paid.reason === "budget_refused") {
    return { ok: false, kind: "BudgetExceeded", error: "Vendor budget exceeded — the live face was not created" }
  }
  const res: FaceRes = paid.ran ? paid.result : { ok: !!paid.providerRef, status: 200, data: paid.providerRef ? { face_id: paid.providerRef } : null, headers: {}, drift: null, error: paid.providerRef ? null : paid.detail }
  const faceId = idOf(res)
  if (!res.ok && res.status === 403) {
    // Documented: out of avatars for this model version (no Trinity-2 generations left, every Trinity-1 slot used, or a
    // GSA_1.0 request from an account created on or after 2026-10-26). The plan is the owner's; retrying cannot fix it.
    return { ok: false, kind: "PlanLimit", error: `Simli refused a new face for model ${simliFaceModel()}: the platform's Simli plan has no avatar generations left for it (HTTP 403)` }
  }
  if (!res.ok || !faceId) {
    return { ok: false, kind: "ProviderError", error: res.error ?? `Simli face creation failed (HTTP ${res.status ?? "?"})` }
  }

  await sentinelWrite(svc, svc
    .from("agent_avatar_assets")
    .update({ simli_face_id: faceId, updated_at: new Date().toISOString() })
    .eq("id", twin.id), { table: "agent_avatar_assets", flow: "simli_face_id_cache", reason: "cache of the created Simli face id; the face itself exists at the provider and is returned" })

  return { ok: true, faceId, created: true, ready: false, brokerageId }
}
