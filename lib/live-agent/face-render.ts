/**
 * lib/live-agent/face-render.ts
 *
 * THE FACE-RENDER SEAM (wave 62). Owner ruling, verbatim (2026-09-14):
 * "building Simli as a backup makes more sense than HeyGen." D-ID Express v4
 * stays PRIMARY for the live conversational avatar (portal/embed/site — see
 * docs/live-agent-provider-recommendation-2026-09.md §3); Simli
 * Audio-to-Video is the BACKUP face-render leg. Fail-over order:
 *
 *     D-ID  →  Simli  →  same-brain text chat (wave 60's existing fail-over)
 *
 * PROVIDER-NEUTRAL NAMING (§6 — one vocabulary): "face render" is the
 * concept both D-ID's Agents product and Simli's Audio-to-Video product
 * implement — a WebRTC session that turns a voice turn into a talking face.
 * Neither provider's own name leaks into this type.
 *
 * WHAT THIS FILE DOES vs. WHAT IT DOES NOT DO:
 *   - resolveFaceRenderProvider() is the ONE settings read both session doors
 *     (app/api/did/agents/session, app/api/embed/session) use to learn the
 *     ordered provider list for a brokerage — never a second inline settings
 *     query per route.
 *   - simliFaceRenderAdapter exposes isConfigured()/startSession()/
 *     estimateUsdPerMinute() and is what both session doors call on their
 *     fail-over branch.
 *   - TOMBSTONE (wave 62 integration): a `didFaceRenderAdapter` that WRAPPED
 *     lib/did/agents.ts's ensureDIDAgent + issueClientKey pair was declared
 *     here with no reader — both session doors call that pair directly on
 *     their D-ID PRIMARY path (app/api/did/agents/session/route.ts,
 *     app/api/embed/session/route.ts — proven by scripts/live-agent-identity-
 *     simulator.ts §identity/§metering against that exact shape). Under
 *     CLAUDE.md §1.1 the doors' inline path is the survivor and the wrapper
 *     was the duplicate; deleted. The FaceRenderAdapter interface stays as
 *     the contract any future backup (Anam, Tavus — docs/live-agent-
 *     provider-recommendation-2026-09.md §3) must implement.
 */

import "server-only"
import { createServiceClient } from "@/lib/supabase/service"
import {
  ensureSimliFaceForAgent,
} from "@/lib/providers/simli/faces"
import {
  mintSimliSessionToken,
  simliConfigured,
  SIMLI_DEFAULT_MAX_SESSION_LENGTH_S,
  SIMLI_DEFAULT_MAX_IDLE_TIME_S,
} from "@/lib/providers/simli/client"
import { SIMLI_USD_PER_STREAMING_MINUTE } from "@/lib/video/realism-profile"
import type { StartLiveAgentSessionParams, ProviderSessionCloser } from "@/lib/did/live-session-metering"
import type { LogMediaUsageParams } from "@/lib/usage/log-media-usage"

/** The two face-render providers this OS supports live. Structurally
 *  identical to lib/video/realism-profile.ts's StreamingFaceProvider (that
 *  file cannot import this one — it is the pricing primitive this seam
 *  depends ON — so the two literal unions are proved equal by
 *  scripts/face-render-seam-simulator.ts rather than sharing an import,
 *  which would create the cycle realism-profile.ts's own comment documents
 *  avoiding). */
export type FaceRenderProvider = "did" | "simli"

/** D-ID primary, Simli backup — the ORDER the owner's ruling states. This is
 *  the fallback when a brokerage has never set its own order (m627,
 *  brokerage_settings.live_agent_face_provider_order — same DEFAULT the
 *  column itself carries, so a row that predates the migration and a row
 *  that has the column but was never customized resolve identically). */
// Module-private: the only readers are the two normalisation branches below;
// the m627 column DEFAULT carries the same order for the database side.
const DEFAULT_FACE_PROVIDER_ORDER: readonly FaceRenderProvider[] = ["did", "simli"]

/**
 * THE ONE PROVIDER VOCABULARY (lane 86H) — the providers this reader knows are exactly the
 * members of the default order; the tenant-admin writer (app/actions/settings/brokerage-
 * column-settings.ts) validates against THIS list, never a second copy of it.
 */
export const FACE_RENDER_PROVIDERS: readonly FaceRenderProvider[] = DEFAULT_FACE_PROVIDER_ORDER

/** Settings-card wording. Twin Studio names no vendor (its page header), so neither does this. */
export const FACE_RENDER_PROVIDER_LABELS: Record<FaceRenderProvider, string> = {
  did: "Full live twin",
  simli: "Lightweight live face",
}

function isFaceRenderProvider(v: unknown): v is FaceRenderProvider {
  return typeof v === "string" && (FACE_RENDER_PROVIDERS as readonly string[]).includes(v)
}

/**
 * READ side — also what the settings card displays, so it shows the order the doors use.
 *
 * D-ID IS ALWAYS FIRST (owner, wave 87: "d-id is always first and the perferred"). The
 * doors always start D-ID first, whatever the row says, so the READ side pins it first
 * too: a stored order that led with a backup (a direct row write, or one that predates
 * the 86H writer check) used to be returned — and displayed — backup-first, reading as a
 * setting the live avatar did not follow. Backups keep their stored relative order after
 * it (each at most once); a backup the row leaves out stays off. m667 adds the database
 * CHECK (live_agent_face_provider_order[1] = 'did') so no stored row can say otherwise.
 */
export function normalizeProviderOrder(raw: unknown): FaceRenderProvider[] {
  if (!Array.isArray(raw)) return [...DEFAULT_FACE_PROVIDER_ORDER]
  const cleaned = raw.filter(isFaceRenderProvider)
  if (cleaned.length === 0) return [...DEFAULT_FACE_PROVIDER_ORDER]
  const primary = DEFAULT_FACE_PROVIDER_ORDER[0]
  const backups = cleaned.filter((p, i) => p !== primary && cleaned.indexOf(p) === i)
  return [primary, ...backups]
}

/**
 * WRITE-side check for brokerage_settings.live_agent_face_provider_order (lane 86H). The
 * order must be one the session doors will actually HONOUR, so the setting never says
 * something the live avatar does not do:
 *   - every entry is a provider this reader knows, each at most once;
 *   - it LEADS with the default primary — both doors (app/api/did/agents/session,
 *     app/api/embed/session) always start the primary first and consult this list only
 *     after the primary failed (`providerOrder.includes(<backup>)`), so an order that put
 *     a backup first would read as "backup first" while the primary still went first;
 *   - backups after it are optional — leaving one out turns that fail-over leg off.
 * Refuses (never repairs) anything else, so the admin is told.
 */
export function validateFaceProviderOrder(
  raw: unknown,
): { ok: true; order: FaceRenderProvider[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || raw.length === 0) {
    return { ok: false, error: "Live face provider order must list at least the primary live face." }
  }
  const unknown = raw.filter((v) => !isFaceRenderProvider(v))
  if (unknown.length > 0) {
    return { ok: false, error: `Live face provider order names an unknown provider: ${unknown.map(String).join(", ")}.` }
  }
  const order = raw as FaceRenderProvider[]
  if (new Set(order).size !== order.length) {
    return { ok: false, error: "Live face provider order lists a provider twice." }
  }
  const primary = DEFAULT_FACE_PROVIDER_ORDER[0]
  if (order[0] !== primary) {
    return {
      ok: false,
      error: `Live face provider order must start with the ${FACE_RENDER_PROVIDER_LABELS[primary]} — the live avatar always tries it first.`,
    }
  }
  return { ok: true, order: [...order] }
}

/**
 * THE ONE SETTINGS READ. Resolves the ordered face-render provider list for
 * a brokerage (m627's brokerage_settings.live_agent_face_provider_order).
 * `agentId` is accepted for a future per-agent override — none exists yet
 * (this wave's ruling and migration are brokerage-scoped only), so it is
 * presently unused; kept in the signature so a per-agent settings source
 * found later slots in without changing every call site (§6 — one resolver,
 * extended, never a second one added beside it).
 */
export async function resolveFaceRenderProvider(params: {
  brokerageId: string
  agentId?: string | null
}): Promise<FaceRenderProvider[]> {
  void params.agentId // reserved — see doc comment above
  const svc = createServiceClient()
  const { data, error } = await svc
    .from("brokerage_settings")
    .select("live_agent_face_provider_order")
    .eq("brokerage_id", params.brokerageId)
    .maybeSingle()
  // Wave 159 (159X1): a REFUSED read is not "no row". Reading it as the default order
  // (which admits every backup) would switch the Simli fail-over back on for a tenant
  // that turned it off, whenever the settings read fails. Fail closed: the primary
  // alone, so the door falls through to its existing text fail-over. A row that is
  // genuinely absent still reads as the column DEFAULT (m627), as it always did.
  if (error) {
    console.error(`[face-render] provider order unreadable for this brokerage — backups withheld: ${error.message}`)
    return [DEFAULT_FACE_PROVIDER_ORDER[0]]
  }
  return normalizeProviderOrder(data?.live_agent_face_provider_order)
}

// ─────────────────────────────────────────────────────────────────────────
// Adapters — each exposes isConfigured() / startSession() / estimateUsdPerMinute()
// ─────────────────────────────────────────────────────────────────────────

export interface FaceRenderSessionParams {
  agentId: string
  twinId?: string | null
  presenterId?: string | null
  elevenLabsVoiceId?: string | null
  personality?: string | null
  greeting?: string | null
  agentName: string
  /** D-ID-specific: origins the issued client_key may be used from. Ignored
   *  by the Simli adapter (Simli's session token is not origin-locked). */
  allowedOrigins?: string[]
}

export type FaceRenderSessionResult =
  | {
      ok: true
      provider: FaceRenderProvider
      /** Provider-specific fields — the route spreads this into its JSON
       *  response. did: {didAgentId, clientKey, presenterType,
       *  realismWarnings}. simli: {sessionToken, faceId}. */
      payload: Record<string, unknown>
    }
  | { ok: false; provider: FaceRenderProvider; error: string }

export interface FaceRenderAdapter {
  isConfigured(): boolean
  estimateUsdPerMinute(): number
  startSession(params: FaceRenderSessionParams): Promise<FaceRenderSessionResult>
  /** Z16 (wave 159 Dec 23, lane MD): END an open provider session when its likeness is withdrawn — the provider's own answer,
   *  never a claimed close. ABSENT on every adapter today: no D-ID or Simli session-close call is verified for this repo, so the
   *  withdrawal records `attempted: false` and the browser stops the player at its next status poll. Add it here, on the adapter,
   *  once a provider page verifies the call — the withdrawal doors pick it up through providerSessionClosers() below. */
  closeSession?: ProviderSessionCloser
}

/** Z16: the close seam the withdrawal doors hand lib/did/voice-consent.ts — one entry per face-render adapter that HAS a
 *  verified close (none today). The D-ID side has no adapter object (TOMBSTONE above); a D-ID close lands as `did` here. */
export function providerSessionClosers(adapters: Partial<Record<"did" | "simli", FaceRenderAdapter>> = { simli: simliFaceRenderAdapter }): Partial<Record<"did" | "simli", ProviderSessionCloser>> {
  const out: Partial<Record<"did" | "simli", ProviderSessionCloser>> = {}
  for (const p of ["did", "simli"] as const) {
    const close = adapters[p]?.closeSession
    if (close) out[p] = close
  }
  return out
}

export const simliFaceRenderAdapter: FaceRenderAdapter = {
  isConfigured: simliConfigured,
  estimateUsdPerMinute: () => SIMLI_USD_PER_STREAMING_MINUTE,
  async startSession(params): Promise<FaceRenderSessionResult> {
    // P1-1 (lane MD2): the face of the twin whose grant the door checked — never the agent's default in its place.
    const face = await ensureSimliFaceForAgent(params.agentId, undefined, params.twinId ?? null)
    if (!face.ok) return { ok: false, provider: "simli", error: face.error }
    // A face enqueued on THIS call is still generating on Simli's side (async,
    // "can take a couple of hours" per docs.simli.com) — minting a session
    // token now would only produce a client startup_error. Fall through to the
    // same-brain text chat for this session; the cached id serves the next.
    if (face.created) {
      return { ok: false, provider: "simli", error: "Simli face enqueued for this agent; it is still generating — text chat for this session" }
    }
    // Wave 159 (159M): a CACHED face is minted on only when Simli says it is built — a face still building (or whose
    // readiness could not be read) gives the browser a startup_error, so this session is text chat instead.
    if (!face.ready) {
      return { ok: false, provider: "simli", error: "Simli face for this agent is not built yet (or its readiness could not be read) — text chat for this session" }
    }

    const token = await mintSimliSessionToken({
      faceId: face.faceId,
      maxSessionLength: SIMLI_DEFAULT_MAX_SESSION_LENGTH_S,
      maxIdleTime: SIMLI_DEFAULT_MAX_IDLE_TIME_S,
      brokerageId: face.brokerageId ?? null,
    })
    if (!token.ok) return { ok: false, provider: "simli", error: token.error }

    return {
      ok: true,
      provider: "simli",
      payload: { sessionToken: token.sessionToken, faceId: face.faceId },
    }
  },
}

// ─────────────────────────────────────────────────────────────────────────
// THE FAIL-OVER DOOR (wave 159, lane 159M) — what BOTH session doors do once D-ID has failed, at EITHER of its two steps.
//
// WHY SIMLI NEVER CAME UP: the doors tried Simli only when ensureDIDAgent failed. ensureDIDAgent answers a returning agent
// from the cached did_agent_id WITHOUT calling D-ID (lib/did/agents.ts — cache hit per twin / per agent), so in a D-ID
// outage, or with the D-ID account out of credit, the step that fails is issueClientKey — and that branch returned 502
// straight to text chat. Every agent who had ever had a live D-ID session could never reach the backup. The doors now
// call this door from both D-ID failure branches.
//
// What it adds over the old inline branch, each a defect the old branch had:
//   · the metering row is REQUIRED — the Simli turn relay and the TTS leg resolve everything off live_agent_sessions by
//     id, so a face handed out with liveSessionId null was a face that could never answer; it is refused instead and the
//     door falls to text chat;
//   · the session is COUNTED on live_avatar_sessions (the per-tenant abuse hard-cap the D-ID leg already books) — a Simli
//     session was uncounted, so a tenant at its cap kept opening backup sessions.
// The metering writers are passed in by the doors (they already import them) so this module's import graph — which the
// settings card reaches through lib/settings/brokerage-settings-columns.ts — does not grow.
// ─────────────────────────────────────────────────────────────────────────

export interface SimliFailoverInput {
  providerOrder: readonly FaceRenderProvider[]
  brokerageId: string
  agentId: string
  contactId: string | null
  surface: "site" | "widget" | "portal"
  twinId?: string | null
  agentName: string
  /** Which D-ID step failed — recorded on the session-count row. */
  didFailedAt: "agent" | "client_key"
  /** usage_events.feature — the SAME value the door's D-ID success path books. */
  feature: "portal_widget" | "embed_widget"
}

export interface SimliFailoverDeps {
  startLiveAgentSession: (p: StartLiveAgentSessionParams) => Promise<{ ok: true; id: string } | { ok: false; error: string }>
  logMediaUsage: (p: LogMediaUsageParams) => Promise<void>
  /**
   * WAVE 159 Dec 23 round B (lane MD2, P0-2) — THE GRANT, ASKED AGAIN ONCE THE ROW EXISTS. A withdrawal that landed while the
   * session was being minted ended every session it could SEE — and this one had no row yet, so its face stayed on screen. The
   * door re-asks the grant after the row is written; a refusal (or a check that could not run) must END that row (the door's
   * closure does, through lib/did/live-session-metering.ts terminateLiveAgentSession) and no token is handed out. Optional so a
   * caller that cannot re-ask still gets the old behavior; both session doors pass it.
   */
  confirmAfterRow?: (liveSessionId: string) => Promise<{ ok: true } | { ok: false; error: string }>
}

export type SimliFailoverResult =
  | { ok: true; sessionToken: string; faceId: string; liveSessionId: string }
  | { ok: false; reason: "not_in_provider_order" | "not_configured" | "refused" | "metering_row_refused" | "withdrawn_during_mint"; error: string }

export async function openSimliFailover(
  adapter: FaceRenderAdapter,
  input: SimliFailoverInput,
  deps: SimliFailoverDeps,
): Promise<SimliFailoverResult> {
  if (!input.providerOrder.includes("simli")) return { ok: false, reason: "not_in_provider_order", error: "this brokerage has the lightweight live face turned off" }
  if (!adapter.isConfigured()) return { ok: false, reason: "not_configured", error: "SIMLI_API_KEY is not configured" }
  const started = await adapter.startSession({ agentId: input.agentId, twinId: input.twinId ?? null, agentName: input.agentName })
  if (!started.ok) return { ok: false, reason: "refused", error: started.error }
  const sessionToken = typeof started.payload.sessionToken === "string" ? started.payload.sessionToken : ""
  const faceId = typeof started.payload.faceId === "string" ? started.payload.faceId : ""
  if (!sessionToken || !faceId) return { ok: false, reason: "refused", error: "Simli returned no session token or face id" }
  const row = await deps.startLiveAgentSession({
    brokerageId: input.brokerageId, agentId: input.agentId, contactId: input.contactId, surface: input.surface, provider: "simli",
    // Z16: whose face this session shows (the Simli face, the twin) — a withdrawal ends exactly these sessions.
    likenessId: faceId, twinId: input.twinId ?? null,
  }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
  if (!row.ok) return { ok: false, reason: "metering_row_refused", error: `the live session row was not opened (${row.error}) — a face with no session row cannot answer` }
  if (deps.confirmAfterRow) {
    const confirmed = await deps.confirmAfterRow(row.id).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }))
    if (!confirmed.ok) return { ok: false, reason: "withdrawn_during_mint", error: confirmed.error }
  }
  await deps.logMediaUsage({
    brokerageId: input.brokerageId, metric: "live_avatar_sessions", quantity: 1, agentId: input.agentId,
    contactId: input.contactId, sessionRef: row.id, feature: input.feature,
    metadata: { init_success: true, provider: "simli", fail_over_from: "did", did_failed_at: input.didFailedAt },
  }).catch(() => {})
  return { ok: true, sessionToken, faceId, liveSessionId: row.id }
}

// TOMBSTONE (wave 62 integration): a `FACE_RENDER_ADAPTERS` provider→adapter
// map was exported here with no importer. Its function — picking the Simli
// adapter once the provider order admits it — lives at the two session doors,
// app/api/did/agents/session/route.ts (the `providerOrder.includes("simli")`
// branch) and app/api/embed/session/route.ts, which import the adapters by
// name. Deleted under CLAUDE.md §1.3; no second lookup table.
