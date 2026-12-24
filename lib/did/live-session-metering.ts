/**
 * lib/did/live-session-metering.ts
 *
 * THE ONE PLACE a live D-ID Agents session (portal / embed widget / public
 * website — lib/did/agents.ts's three surfaces) is booked as vendor usage
 * (wave 60, docs/live-agent-provider-recommendation-2026-09.md §3.1:
 * "Meter live minutes to the tenant… Every session start/end must book a
 * vendor-usage row… keyed on the brokerage from the embed/portal session —
 * never the body").
 *
 * FOUR entry points, each a thin wrapper around one `live_agent_sessions` row
 * (supabase/migrations/m624-live-agent-sessions.sql — WRITTEN, NOT APPLIED):
 *
 *   startLiveAgentSession   — session-start routes call this to open the row.
 *   heartbeatLiveAgentSession — the client beacons this periodically so the
 *                               sweeper below can tell a live tab from a dead
 *                               one.
 *   endLiveAgentSession     — the client's explicit end (unload/mode-exit)
 *                               reports its own LIVE-mode elapsed seconds —
 *                               the ACCURATE number, when it arrives.
 *   sweepStaleLiveAgentSessions — a cron closes any session whose heartbeat
 *                               went silent for >10 min, billing the
 *                               HEARTBEAT-DERIVED duration (last_seen_at −
 *                               started_at) because the accurate number never
 *                               arrived (tab crash, network death, browser
 *                               kill — the exact case a beacon cannot cover).
 *
 * TENANT NEVER FROM THE BODY (CLAUDE.md §4): every function here either takes
 * the tenant from a caller who already resolved it off session/embed state
 * (startLiveAgentSession), or re-reads it OFF THE ROW by id
 * (heartbeat/end/sweep) rather than trusting a brokerageId a client could
 * forge. All writes go through the service client — RLS on
 * live_agent_sessions grants no authenticated-role write policy at all
 * (m624's own header), so this module IS the write path.
 *
 * THIS MODULE OWNS ONE LEDGER: `vendor_usage_tracking` (logVendorUsage) — the
 * PLATFORM's D-ID cost rail (§5 "platform pays, tenant is metered"). The
 * TENANT's own cap/dashboard rail (lib/usage/log-media-usage.ts's
 * `live_avatar_minutes` metric, usage_events/usage_counters) is a SEPARATE
 * ledger that the calling routes already wrote before this pass (portal's
 * session/end) or now write alongside this module's call (embed's new
 * session/end) — kept as a second call at the route, not duplicated in here,
 * so a route with no metering row yet (defensive: startLiveAgentSession
 * failed) still books the tenant-facing minute even though the vendor row
 * cannot close.
 */

import "server-only"
import { createHash, randomUUID } from "node:crypto"
import { createServiceClient } from "@/lib/supabase/service"
import { logVendorUsage } from "@/lib/vendor-governance/usage-logger"
import {
  roundUpToNearest15Seconds,
  estimateStreamingMinutesCostUsd,
} from "@/lib/video/realism-profile"
import { collectError } from "@/lib/errors/collect-error"

/**
 * D-ID SESSION INIT FAILURE, logged to the ops feed (wave 60 §3.2 — "so the
 * provider decision can be measured"). ONE helper for both session doors
 * (portal app/api/did/agents/session, embed app/api/embed/session) — each
 * used to carry its own hand-rolled automation_errors insert, which is both
 * a §6 second spelling and the exact defect test:automation-errors ratchets
 * against: the collector (lib/errors/collect-error.ts) owns the vocabulary
 * (status, severity, location) and never throws. automation_errors rather
 * than a new KernelEvents signal: this is a per-request reliability
 * measurement with no manager action to take.
 */
export async function recordLiveAgentInitFailure(params: {
  brokerageId: string
  surface: LiveAgentSurface
  reason: string
  latencyMs: number
}): Promise<void> {
  await collectError({
    brokerageId: params.brokerageId,
    workflowName: "did_live_agent_init",
    errorMessage: `D-ID live agent session init failed (${params.surface}, ${params.latencyMs}ms): ${params.reason}`,
    severity: "medium",
    errorType: "provider_init",
    context: { surface: params.surface, reason: params.reason, latency_ms: params.latencyMs, provider: "did" },
  })
}

type Svc = ReturnType<typeof createServiceClient>

export type LiveAgentSurface = "site" | "widget" | "portal"

export interface StartLiveAgentSessionParams {
  brokerageId: string
  agentId?: string | null
  contactId?: string | null
  surface: LiveAgentSurface
  didAgentId?: string | null
  /** wave 62 (lib/live-agent/face-render.ts) — which face-render provider
   *  this session actually connected to. Defaults to "did": every pre-wave-62
   *  caller (portal/embed session-start's PRIMARY path) passed none and must
   *  keep booking the D-ID vendor ledger exactly as before. The Simli
   *  fail-over branch on both session doors passes "simli" explicitly. */
  provider?: "did" | "simli"
  /** Z16 (wave 159 Dec 23, lane MD): WHOSE likeness this session shows — the face (D-ID presenter / Simli face), the twin and the
   *  voice the door judged at mint, stamped on `metadata` so a withdrawal ends exactly the sessions showing that person
   *  (tearDownLikenessSessions below). A session minted without them is ended on ANY withdrawal for its agent (fail toward privacy). */
  likenessId?: string | null
  twinId?: string | null
  voiceId?: string | null
}

/** Opens the metering row. Called from the session-start routes right after
 *  a client_key (D-ID) or session token (Simli) is issued — a session that
 *  fails to mint never reaches here. */
export async function startLiveAgentSession(
  params: StartLiveAgentSessionParams,
  svc: Svc = createServiceClient(),
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const likeness: Record<string, string> = {}
  if (params.likenessId) likeness.likeness_id = params.likenessId
  if (params.twinId) likeness.twin_id = params.twinId
  if (params.voiceId) likeness.voice_id = params.voiceId
  const { data, error } = await svc
    .from("live_agent_sessions")
    .insert({
      brokerage_id: params.brokerageId,
      agent_id: params.agentId ?? null,
      contact_id: params.contactId ?? null,
      surface: params.surface,
      did_agent_id: params.didAgentId ?? null,
      provider: params.provider ?? "did",
      status: "active",
      ...(Object.keys(likeness).length ? { metadata: likeness } : {}),
    })
    .select("id")
    .single()

  if (error || !data) {
    console.error("[live-session-metering] start insert failed:", error?.message)
    return { ok: false, error: error?.message ?? "insert failed" }
  }
  return { ok: true, id: data.id }
}

/** The client's periodic proof-of-life. Silently no-ops on an id that is not
 *  active/does not exist — a heartbeat racing an already-ended session (the
 *  tab closed between ticks) is not an error, it is the ordinary shutdown
 *  race, and heartbeating must never throw into a `pagehide` handler. */
export async function heartbeatLiveAgentSession(
  sessionId: string,
  svc: Svc = createServiceClient(),
): Promise<void> {
  if (!sessionId) return
  await svc
    .from("live_agent_sessions")
    .update({ last_seen_at: new Date().toISOString() })
    .eq("id", sessionId)
    .eq("status", "active")
    .then(() => {}, (e) => console.warn("[live-session-metering] heartbeat failed", e))
}

interface CloseResult {
  ok: boolean
  minutesBilled?: number
  error?: string
  /** Lane MD2 (P2-4): false when the close matched NO active row — another close got there first. Nothing was booked. */
  closed?: boolean
}

/** Shared close path for BOTH the explicit-end and sweep callers — the only
 *  difference between them is which duration they pass in, so the billing
 *  arithmetic (round-up, vendor ledger, tenant ledger) can never drift (§6). */
async function closeLiveAgentSession(
  svc: Svc,
  row: { id: string; brokerage_id: string; agent_id: string | null; contact_id: string | null; surface: string; provider?: string | null },
  seconds: number,
  status: "ended" | "swept",
  source: "client_report" | "sweep" | "grant_withdrawn",
  /** Z16 (wave 159 round Z): columns stamped by the SAME close (the terminated session's metadata) — never a second update. */
  patch: Record<string, unknown> = {},
): Promise<CloseResult> {
  const billedSeconds = roundUpToNearest15Seconds(seconds)
  const minutes = billedSeconds / 60
  // wave 62 — PROVIDER-AWARE (§6, ONE function: estimateStreamingMinutesCostUsd
  // takes the provider rather than a second `closeSimliAgentSession` copy of
  // this close path). Defaults to "did" for every row written before this
  // wave (provider column DEFAULT 'did', m624) and for any unrecognized value.
  const provider: "did" | "simli" = row.provider === "simli" ? "simli" : "did"

  // COUNTED (wave 159 Dec 23 round B, lane MD2 — P2-4): an UPDATE that matched nothing also resolves, byte-identical to one
  // that worked (§3). A row closed concurrently (the sweeper, the client's own end, a second withdrawal) matched nothing here,
  // yet this reported it closed and booked its minutes on the vendor ledger a second time. The write now returns its rows: zero
  // = somebody else closed it — reported as not closed by this call, and nothing is booked.
  const { data: closedRows, error: updateError } = await svc
    .from("live_agent_sessions")
    .update({
      ...patch,
      status,
      ended_at: new Date().toISOString(),
      minutes_billed: minutes,
    })
    .eq("id", row.id)
    .eq("status", "active")
    .select("id")

  if (updateError) {
    console.error("[live-session-metering] close update failed:", updateError.message)
    return { ok: false, error: updateError.message }
  }
  if (((closedRows ?? []) as Array<{ id: string }>).length === 0) return { ok: true, minutesBilled: 0, closed: false }

  if (minutes > 0) {
    // THE VENDOR LEDGER (platform-pays, §5) — what the platform owes the
    // face-render provider this session actually connected to.
    void logVendorUsage({
      vendorName: provider,
      usageType: "streaming_minutes",
      unitCount: minutes,
      estimatedCost: estimateStreamingMinutesCostUsd(billedSeconds, provider),
      systemSource: `live_agent_${row.surface}`,
      brokerageId: row.brokerage_id,
      agentId: row.agent_id ?? undefined,
      metadata: { live_agent_session_id: row.id, surface: row.surface, provider, close_source: source, seconds_reported: seconds, seconds_billed: billedSeconds },
    })
  }

  return { ok: true, minutesBilled: minutes, closed: true }
}

/** The client's own accurate report — LIVE-mode elapsed seconds it tracked
 *  itself (liveSecondsRef in AgentsWidget/EmbedWidget), clamped by the
 *  caller. Tenant is read OFF THE ROW, never trusted from the request. */
export async function endLiveAgentSession(
  sessionId: string,
  seconds: number,
  svc: Svc = createServiceClient(),
): Promise<CloseResult> {
  if (!sessionId) return { ok: false, error: "sessionId required" }
  const { data: row, error } = await svc
    .from("live_agent_sessions")
    .select("id, brokerage_id, agent_id, contact_id, surface, provider, status")
    .eq("id", sessionId)
    .maybeSingle()
  if (error || !row) return { ok: false, error: error?.message ?? "session not found" }
  if (row.status !== "active") return { ok: true, minutesBilled: 0 } // already closed — idempotent no-op
  return closeLiveAgentSession(svc, row, Math.max(0, seconds), "ended", "client_report")
}

/**
 * WAVE 159 round Z (lane ZB, Z16) — THE SESSION A WITHDRAWN GRANT ENDS. app/api/did/custom-llm re-asks the face AND the voice
 * on every turn (lib/did/speech-route.ts decideLiveAgentSpeech); when the person's grant was withdrawn, has ended or no longer
 * reaches this use, the turn speaks nothing and the session is closed HERE, through the one close path (billing, vendor
 * ledger), with the reason stamped on the row. The close is STICKY: the portal brain admits only an `active` row
 * (portalLiveSessionForContact) and the Simli relay and voice leg admit only an active Simli row (resolveOpenSimliSession), so
 * no later turn can reopen it. Billed to now, capped one stale window past the last heartbeat (never more than the sweeper
 * would have allowed). An already-closed row is a no-op (`terminated: false`). Tenant read OFF THE ROW, never from a caller.
 */
export async function terminateLiveAgentSession(
  sessionId: string,
  /** `byUserId` (lane MD, Z16): the person whose withdrawal ended the session — stamped as `terminated_by_user_id` (who + why). */
  reason: { code: string; detail: string; byUserId?: string | null },
  svc: Svc = createServiceClient(),
): Promise<CloseResult & { terminated: boolean }> {
  if (!sessionId) return { ok: false, terminated: false, error: "sessionId required" }
  const { data: row, error } = await svc
    .from("live_agent_sessions")
    .select("id, brokerage_id, agent_id, contact_id, surface, provider, status, started_at, last_seen_at, metadata")
    .eq("id", sessionId)
    .maybeSingle()
  if (error || !row) return { ok: false, terminated: false, error: error?.message ?? "session not found" }
  if (row.status !== "active") return { ok: true, terminated: false, minutesBilled: 0 }
  const startedMs = new Date(String(row.started_at ?? "")).getTime()
  const seenMs = new Date(String(row.last_seen_at ?? row.started_at ?? "")).getTime()
  const untilMs = Number.isFinite(seenMs) ? Math.min(Date.now(), seenMs + STALE_AFTER_MS) : Date.now()
  const seconds = Number.isFinite(startedMs) ? Math.max(0, (untilMs - startedMs) / 1000) : 0
  const prior = row.metadata && typeof row.metadata === "object" && !Array.isArray(row.metadata) ? (row.metadata as Record<string, unknown>) : {}
  const res = await closeLiveAgentSession(svc, row, seconds, "ended", "grant_withdrawn", {
    metadata: { ...prior, terminated_reason: reason.code, terminated_detail: reason.detail.slice(0, 300), terminated_at: new Date().toISOString(), ...(reason.byUserId ? { terminated_by_user_id: reason.byUserId } : {}) },
  })
  // terminated = THIS call closed it (lane MD2, P2-4): a row another close got to first is not "terminated" by this one.
  return { ...res, terminated: res.ok && res.closed === true }
}

/**
 * WAVE 159 Dec 23 (lane MD, Z16 — privacy) — A WITHDRAWAL ENDS EVERY OPEN SESSION SHOWING THAT LIKENESS, NOW. The per-turn
 * re-check (app/api/did/custom-llm) silences a session at its NEXT turn; a face nobody speaks to stayed on screen. This is the
 * push half, called by the withdrawal doors (lib/did/voice-consent.ts revokeClonedVoiceEverywhere / revokeTwinLikenessEverywhere
 * / revokeAgentLikenessEverywhere) the moment the grant is stamped withdrawn:
 *   1. WHOSE — the twins in THIS tenant showing a withdrawn face (agent_avatar_assets.did_avatar_id / simli_face_id) or speaking a
 *      withdrawn voice (voice_id; agent_voice_profiles for agents with no twin row) → their agents (agents.id) and owners
 *      (agents.user_id — §3, the two id classes are disjoint). `agentIds` (an agent leaving) takes every session of that agent.
 *   2. WHICH — the ACTIVE live_agent_sessions of those agents in this tenant whose mint stamp (startLiveAgentSession metadata
 *      likeness_id / twin_id / voice_id) names the withdrawn likeness — or that carry no stamp at all (minted before the stamp:
 *      ended, never guessed to be someone else's). A session stamped with ANOTHER twin of the same agent is left open.
 *   3. ENDED — each through terminateLiveAgentSession (the ONE close: billed to now, `terminated_reason` / `terminated_by_user_id`
 *      stamped, sticky), and the website session it was bound to (embed_sessions.metadata.live_session_id) ended with the same
 *      reason — counted, tenant-pinned.
 *   4. THE PROVIDER — through the canonical face-render adapter's close seam (lib/live-agent/face-render.ts FaceRenderAdapter
 *      .closeSession) when the caller wires one; the provider's own answer is recorded. With none wired (no D-ID or Simli
 *      session-close call is verified for this repo) it is said as `attempted: false` — never a claimed close. The browser is
 *      told either way: its status poll (lib/did/context-markers.ts watchLiveSession) reads the ended row and stops the player.
 * New session tokens are refused by the doors themselves (decideLiveAgentSpeech before ensureDIDAgent / issueClientKey).
 */
export type ProviderSessionCloser = (s: { provider: "did" | "simli"; liveSessionId: string; didAgentId: string | null; likenessId: string | null }) => Promise<{ httpStatus: number | null; body: unknown }>

export interface LikenessTeardownInput {
  brokerageId: string
  likenessIds?: readonly string[]
  voiceIds?: readonly string[]
  /** An agent leaving: every open session of these agents (agents.id). */
  agentIds?: readonly string[]
  revokedByUserId: string | null
  reason: { code: string; detail: string }
  closeProviderSession?: Partial<Record<"did" | "simli", ProviderSessionCloser>> | null
}

export interface LikenessTeardown {
  agentIds: string[]
  ownerUserIds: string[]
  twinIds: string[]
  liveSessionsEnded: string[]
  embedSessionsEnded: string[]
  providerClose: Array<{ liveSessionId: string; provider: "did" | "simli"; attempted: boolean; httpStatus: number | null; detail: string }>
  errors: string[]
}

export async function tearDownLikenessSessions(svc: Svc, a: LikenessTeardownInput): Promise<LikenessTeardown> {
  const out: LikenessTeardown = { agentIds: [], ownerUserIds: [], twinIds: [], liveSessionsEnded: [], embedSessionsEnded: [], providerClose: [], errors: [] }
  const L = [...new Set((a.likenessIds ?? []).filter(Boolean))], V = [...new Set((a.voiceIds ?? []).filter(Boolean))]
  const departing = new Set((a.agentIds ?? []).filter(Boolean))
  const agents = new Set<string>(departing), twins = new Set<string>()
  // 1. WHOSE — read in THIS tenant only; a refused read is an error, never "nothing open".
  // The withdrawn twin's OTHER face too (lane MD2, P1-1): a twin is one person on two renderers — its D-ID avatar and its Simli
  // face. A Simli fail-over session is stamped with the Simli face, so a withdrawal naming the D-ID face (or the voice) must
  // match it by the twin's simli_face_id as well, and the reverse.
  const twinFaces = new Set<string>(L)
  const twinReads: Array<{ col: string; vals: string[] }> = [{ col: "did_avatar_id", vals: L }, { col: "simli_face_id", vals: L }, { col: "voice_id", vals: V }]
  for (const { col, vals } of twinReads) {
    if (!vals.length) continue
    const { data, error } = await svc.from("agent_avatar_assets").select("id, agent_id, did_avatar_id, simli_face_id").eq("brokerage_id", a.brokerageId).in(col, vals)
    if (error) { out.errors.push(`the twins showing this likeness could not be read (${col}): ${error.message}`); continue }
    for (const r of (data ?? []) as Array<{ id: string; agent_id: string | null; did_avatar_id?: string | null; simli_face_id?: string | null }>) {
      twins.add(r.id); if (r.agent_id) agents.add(r.agent_id)
      for (const f of [r.did_avatar_id, r.simli_face_id]) if (typeof f === "string" && f) twinFaces.add(f)
    }
  }
  if (V.length) {
    const { data, error } = await svc.from("agent_voice_profiles").select("agent_id").in("elevenlabs_voice_id", V)
    if (error) out.errors.push(`the voice profiles speaking this voice could not be read: ${error.message}`)
    else for (const r of (data ?? []) as Array<{ agent_id: string | null }>) if (r.agent_id) agents.add(r.agent_id)
    // THE FALLBACK VOICE (lane MD2, P2-3): the portal door speaks agents.voice_id when the agent has no voice profile, so an
    // agent speaking the withdrawn voice only through that column is found too (tenant-pinned here; re-filtered below).
    const fb = await svc.from("agents").select("id").eq("brokerage_id", a.brokerageId).in("voice_id", V)
    if (fb.error) out.errors.push(`the agents speaking this voice could not be read: ${fb.error.message}`)
    else for (const r of (fb.data ?? []) as Array<{ id: string | null }>) if (r.id) agents.add(r.id)
  }
  if (L.length) {
    // THE FALLBACK FACE (lane MD2, P2-3): the portal door shows agent_voice_profiles.did_avatar_id when no twin is pinned.
    const { data, error } = await svc.from("agent_voice_profiles").select("agent_id").in("did_avatar_id", L)
    if (error) out.errors.push(`the voice profiles showing this face could not be read: ${error.message}`)
    else for (const r of (data ?? []) as Array<{ agent_id: string | null }>) if (r.agent_id) agents.add(r.agent_id)
  }
  if (!agents.size) return out
  // The agents must be THIS tenant's (a voice-profile row carries no tenant): another tenant's agent is never touched.
  const { data: agentRows, error: agentErr } = await svc.from("agents").select("id, user_id").eq("brokerage_id", a.brokerageId).in("id", [...agents])
  if (agentErr) { out.errors.push(`the agents behind this likeness could not be read: ${agentErr.message}`); return out }
  out.agentIds = ((agentRows ?? []) as Array<{ id: string }>).map((r) => r.id)
  out.ownerUserIds = [...new Set(((agentRows ?? []) as Array<{ user_id: string | null }>).map((r) => r.user_id).filter((x): x is string => !!x))]
  out.twinIds = [...twins]
  if (!out.agentIds.length) return out
  // 2. WHICH — the open sessions of those agents, in this tenant.
  const { data: open, error: openErr } = await svc.from("live_agent_sessions")
    .select("id, agent_id, provider, did_agent_id, metadata, status").eq("brokerage_id", a.brokerageId).eq("status", "active").in("agent_id", out.agentIds)
  if (openErr) { out.errors.push(`the open live sessions could not be read: ${openErr.message}`); return out }
  const stamp = (m: unknown, k: string): string | null => { const v = m && typeof m === "object" && !Array.isArray(m) ? (m as Record<string, unknown>)[k] : null; return typeof v === "string" && v ? v : null }
  const ending = ((open ?? []) as Array<{ id: string; agent_id: string | null; provider: string | null; did_agent_id: string | null; metadata: unknown }>).filter((s) => {
    if (s.agent_id && departing.has(s.agent_id)) return true
    const face = stamp(s.metadata, "likeness_id"), twin = stamp(s.metadata, "twin_id"), voice = stamp(s.metadata, "voice_id")
    if (!face && !twin && !voice) return true
    return (!!face && twinFaces.has(face)) || (!!twin && twins.has(twin)) || (!!voice && V.includes(voice))
  })
  // 3. ENDED — through the one close, with who and why.
  for (const s of ending) {
    const r = await terminateLiveAgentSession(s.id, { ...a.reason, byUserId: a.revokedByUserId }, svc).catch((e: unknown) => ({ ok: false as const, terminated: false, error: String((e as Error)?.message ?? e) }))
    if (!r.ok) { out.errors.push(`live session ${s.id} not ended: ${r.error ?? "refused"}`); continue }
    if (r.terminated) out.liveSessionsEnded.push(s.id)
    // 4. THE PROVIDER — the adapter's close seam, its own answer recorded.
    const provider: "did" | "simli" = s.provider === "simli" ? "simli" : "did"
    const closer = a.closeProviderSession?.[provider]
    if (!closer) { out.providerClose.push({ liveSessionId: s.id, provider, attempted: false, httpStatus: null, detail: `no verified ${provider === "did" ? "D-ID" : "Simli"} session-close call is wired — the browser stops at its next status poll and the provider key lapses on its own` }); continue }
    try {
      const c = await closer({ provider, liveSessionId: s.id, didAgentId: s.did_agent_id ?? null, likenessId: stamp(s.metadata, "likeness_id") })
      out.providerClose.push({ liveSessionId: s.id, provider, attempted: true, httpStatus: c.httpStatus, detail: JSON.stringify(c.body ?? null).slice(0, 300) })
    } catch (e) {
      out.providerClose.push({ liveSessionId: s.id, provider, attempted: true, httpStatus: null, detail: `the close failed before an answer came back: ${String((e as Error)?.message ?? e).slice(0, 200)}` })
    }
  }
  // The website sessions those live rows were bound to (app/api/embed/session bindClaim → metadata.live_session_id).
  if (out.liveSessionsEnded.length) {
    const { data: web, error: webErr } = await svc.from("embed_sessions").select("id, metadata")
      .eq("brokerage_id", a.brokerageId).is("ended_at", null).in("metadata->>live_session_id", out.liveSessionsEnded)
    if (webErr) out.errors.push(`the website sessions could not be read: ${webErr.message}`)
    else for (const w of (web ?? []) as Array<{ id: string; metadata: unknown }>) {
      const prior = w.metadata && typeof w.metadata === "object" && !Array.isArray(w.metadata) ? (w.metadata as Record<string, unknown>) : {}
      const now = new Date().toISOString()
      const { data: ended, error: endErr } = await svc.from("embed_sessions")
        .update({ ended_at: now, metadata: { ...prior, terminated_reason: a.reason.code, terminated_detail: a.reason.detail.slice(0, 300), terminated_at: now, ...(a.revokedByUserId ? { terminated_by_user_id: a.revokedByUserId } : {}) } })
        .eq("id", w.id).eq("brokerage_id", a.brokerageId).is("ended_at", null).select("id")
      if (endErr) out.errors.push(`website session ${w.id} not ended: ${endErr.message}`)
      else if ((ended ?? []).length === 1) out.embedSessionsEnded.push(w.id)
    }
  }
  return out
}

/** CRON-SAFE SWEEPER (registered app/api/cron/live-agent-session-sweep,
 *  CRON_REGISTRY). Any session whose last_seen_at is older than
 *  STALE_AFTER_MS with no explicit end is a tab that never got to report —
 *  crashed, lost network, or the visitor just closed the laptop lid. Billed
 *  at the HEARTBEAT-DERIVED duration (last_seen_at − started_at): an
 *  underestimate of true wall time by at most one heartbeat interval, which
 *  is the honest number when the accurate one never arrives.
 *
 *  Exported (lane 63B) so every consumer of "is this session's heartbeat
 *  still fresh" — the sweeper here, and resolveOpenSimliSession below — reads
 *  the SAME threshold rather than a second hand-rolled 10-minute literal. */
export const STALE_AFTER_MS = 10 * 60 * 1000

/**
 * THE ONE SESSION-ROW RESOLVER for a Simli face-render TURN (lane 63B).
 * Both app/api/live-agent/simli-turn/route.ts (the brain relay) and
 * app/api/internal/voice-tts/route.ts (the anonymous TTS fail-over leg) need
 * the identical proof before doing anything on a caller-supplied
 * `liveSessionId`: the row exists, is OPEN ('active'), is a SIMLI session
 * (never D-ID's — a Simli client has no business driving a D-ID session's
 * usage), and its heartbeat is still fresh (an id from a tab that died 20
 * minutes ago must not keep minting brain replies or paid TTS audio). One
 * resolver, never a second copy of this same four-part check (§6).
 *
 * TENANT NEVER FROM THE BODY (CLAUDE.md §4): brokerage_id/agent_id/contact_id
 * are read OFF THIS ROW, by an id the caller does not get to interpret —
 * they only get to name which row, not what it says.
 */
export interface OpenSimliSession {
  id: string
  brokerageId: string
  agentId: string | null
  contactId: string | null
}
export type ResolveOpenSimliSessionResult =
  | { ok: true; session: OpenSimliSession }
  | { ok: false; status: 404 | 409; error: string }

export async function resolveOpenSimliSession(
  svc: Svc,
  liveSessionId: string,
): Promise<ResolveOpenSimliSessionResult> {
  const { data: row, error } = await svc
    .from("live_agent_sessions")
    .select("id, brokerage_id, agent_id, contact_id, provider, status, last_seen_at")
    .eq("id", liveSessionId)
    .maybeSingle()

  if (error || !row) return { ok: false, status: 404, error: "session not found" }
  if (row.provider !== "simli" || row.status !== "active") {
    return { ok: false, status: 409, error: "session is not an active Simli session" }
  }
  const lastSeenMs = new Date(row.last_seen_at as string).getTime()
  if (!Number.isFinite(lastSeenMs) || Date.now() - lastSeenMs > STALE_AFTER_MS) {
    return { ok: false, status: 409, error: "session heartbeat is stale" }
  }
  return {
    ok: true,
    session: {
      id: row.id as string,
      brokerageId: row.brokerage_id as string,
      agentId: (row.agent_id as string | null) ?? null,
      contactId: (row.contact_id as string | null) ?? null,
    },
  }
}

/**
 * THE SPOKEN-TURN RECORD (wave 159, lane 159F4 — R2C-04). /api/internal/voice-tts speaks in an agent's CLONED voice for anyone
 * holding a live Simli session id, and it used to speak whatever `text` the caller sent. The anonymous embed door hands that id
 * to any visitor, so a script could make a real agent's cloned voice say anything, billed to the tenant. Now the voice leg may
 * speak ONLY the reply the brain produced for this session's current turn:
 *   · issueSimliSpeechTurn — called by app/api/live-agent/simli-turn where the reply is produced. It writes a server-held
 *     record on the session row (`live_agent_sessions.metadata`, which nothing else writes): a fresh turn id, the sha256 of
 *     the reply text, when it was issued, and spoken_at null. Only the latest turn is speakable.
 *   · claimSimliSpeechTurn — called by voice-tts BEFORE any voice resolution or provider call. The turn id must be the
 *     session's current one, the text's sha256 must match the reply's, the turn must be fresh, and the claim is a counted
 *     compare-and-set (spoken_at null → now): exactly one row, or the call is refused. One synthesis per turn; a replay,
 *     a foreign text or a stale turn reaches no provider.
 * Fail closed: an unreadable row or an update that matched nothing refuses.
 */
export const SIMLI_SPEECH_TURN_TTL_MS = 2 * 60 * 1000

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex")
}

export async function issueSimliSpeechTurn(
  svc: Svc,
  liveSessionId: string,
  replyText: string,
  nowMs: number = Date.now(),
): Promise<{ ok: true; turnId: string } | { ok: false; error: string }> {
  const { data: row, error: readErr } = await svc
    .from("live_agent_sessions")
    .select("id, metadata, status")
    .eq("id", liveSessionId)
    .maybeSingle()
  if (readErr || !row) return { ok: false, error: "session could not be read" }
  if ((row as { status?: string }).status !== "active") return { ok: false, error: "session is not active" }
  const turnId: string = randomUUID()
  const prior = ((row as { metadata?: unknown }).metadata ?? {}) as Record<string, unknown>
  const metadata: Record<string, unknown> = {
    ...(prior && typeof prior === "object" && !Array.isArray(prior) ? prior : {}),
    speech_turn_id: turnId,
    speech_turn_sha256: sha256Hex(replyText.trim()),
    speech_turn_issued_at: new Date(nowMs).toISOString(),
    speech_turn_spoken_at: null,
  }
  const { data: written, error: writeErr } = await svc
    .from("live_agent_sessions")
    .update({ metadata })
    .eq("id", liveSessionId)
    .eq("status", "active")
    .select("id")
  if (writeErr) return { ok: false, error: writeErr.message }
  if (!Array.isArray(written) || written.length !== 1) return { ok: false, error: "session turn record was not written" }
  return { ok: true, turnId }
}

export type ClaimSimliSpeechTurnResult = { ok: true } | { ok: false; status: 403 | 409 | 503; error: string }

export async function claimSimliSpeechTurn(
  svc: Svc,
  liveSessionId: string,
  turnId: string | null | undefined,
  text: string,
  nowMs: number = Date.now(),
): Promise<ClaimSimliSpeechTurnResult> {
  const notOurs = { ok: false as const, status: 403 as const, error: "Only the assistant's own reply in this conversation can be spoken. Nothing was spoken." }
  if (!turnId) return notOurs
  const { data: row, error: readErr } = await svc
    .from("live_agent_sessions")
    .select("id, metadata, status")
    .eq("id", liveSessionId)
    .maybeSingle()
  if (readErr || !row) return { ok: false, status: 503, error: "The conversation could not be read, so nothing was spoken." }
  const meta = ((row as { metadata?: unknown }).metadata ?? {}) as Record<string, unknown>
  if (meta.speech_turn_id !== turnId) return notOurs
  if (meta.speech_turn_sha256 !== sha256Hex(text.trim())) return notOurs
  if (meta.speech_turn_spoken_at) return { ok: false, status: 409, error: "This reply has already been spoken once. Nothing was spoken again." }
  const issuedMs = new Date(String(meta.speech_turn_issued_at ?? "")).getTime()
  if (!Number.isFinite(issuedMs) || nowMs - issuedMs > SIMLI_SPEECH_TURN_TTL_MS) {
    return { ok: false, status: 409, error: "This reply is too old to be spoken. Ask again and the new answer will be spoken." }
  }
  const { data: claimed, error: claimErr } = await svc
    .from("live_agent_sessions")
    .update({ metadata: { ...meta, speech_turn_spoken_at: new Date(nowMs).toISOString() } })
    .eq("id", liveSessionId)
    .eq("status", "active")
    .filter("metadata->>speech_turn_id", "eq", turnId)
    .filter("metadata->>speech_turn_spoken_at", "is", null)
    .select("id")
  if (claimErr) return { ok: false, status: 503, error: "The conversation could not be updated, so nothing was spoken." }
  if (!Array.isArray(claimed) || claimed.length !== 1) {
    return { ok: false, status: 409, error: "This reply has already been spoken once. Nothing was spoken again." }
  }
  return { ok: true }
}

export async function sweepStaleLiveAgentSessions(
  svc: Svc = createServiceClient(),
): Promise<{ swept: number; errors: number }> {
  const staleBefore = new Date(Date.now() - STALE_AFTER_MS).toISOString()
  const { data: stale, error } = await svc
    .from("live_agent_sessions")
    .select("id, brokerage_id, agent_id, contact_id, surface, provider, started_at, last_seen_at, status")
    .eq("status", "active")
    .lt("last_seen_at", staleBefore)
    .limit(200)

  if (error) {
    console.error("[live-session-metering] sweep query failed:", error.message)
    return { swept: 0, errors: 1 }
  }

  let swept = 0
  let errors = 0
  for (const row of stale ?? []) {
    const seconds = (new Date(row.last_seen_at).getTime() - new Date(row.started_at).getTime()) / 1000
    const res = await closeLiveAgentSession(svc, row, Math.max(0, seconds), "swept", "sweep")
    if (res.ok) swept += 1
    else errors += 1
  }
  return { swept, errors }
}

// ─── READER (wave 60): what a tenant was metered for, session by session ──────
//
// The four ledger columns below (provider, did_agent_id, ended_at,
// minutes_billed) were written by startLiveAgentSession / endLiveAgentSession /
// sweepStaleLiveAgentSessions and read by nobody — the readerless-write census
// caught them the moment m624 went live. The reader is the superadmin billing
// diagnostics drill-down (app/api/admin/billing/live-agent-sessions), so a
// support question about a tenant's live-agent minutes is answered from the
// same rows the vendor ledger was fed from, never re-derived.
export interface LiveAgentSessionLedgerRow {
  id: string
  surface: LiveAgentSurface
  provider: string
  did_agent_id: string | null
  status: "active" | "ended" | "swept"
  started_at: string
  ended_at: string | null
  minutes_billed: number | null
}

export async function listLiveAgentSessionsForBrokerage(params: {
  brokerageId: string
  days?: number
  limit?: number
}): Promise<
  | { success: true; sessions: LiveAgentSessionLedgerRow[]; totals: { sessions: number; minutesBilled: number; estimatedUsd: number; active: number } }
  | { success: false; error: string }
> {
  const svc = createServiceClient()
  const since = new Date(Date.now() - (params.days ?? 30) * 86_400_000).toISOString()
  const { data, error } = await svc
    .from("live_agent_sessions")
    .select("id, surface, provider, did_agent_id, status, started_at, ended_at, minutes_billed")
    .eq("brokerage_id", params.brokerageId)
    .gte("started_at", since)
    .order("started_at", { ascending: false })
    .limit(params.limit ?? 200)
  if (error) return { success: false, error: error.message }
  const sessions = (data ?? []) as LiveAgentSessionLedgerRow[]
  const minutesBilled = sessions.reduce((sum, s) => sum + Number(s.minutes_billed ?? 0), 0)
  // PROVIDER-AWARE (wave 62): D-ID and Simli minutes are priced at DIFFERENT
  // rates, so the total is the SUM of each row's own provider rate, not the
  // combined minutes at one rate (which would misprice every Simli row at
  // D-ID's ~55x-higher rate the moment a fail-over session lands in the
  // window). estimateStreamingMinutesCostUsd is still the ONE function (§6);
  // this just calls it per-row instead of once on the aggregate.
  const estimatedUsd = sessions.reduce((sum, s) => {
    const minutes = Number(s.minutes_billed ?? 0)
    if (minutes <= 0) return sum
    return sum + estimateStreamingMinutesCostUsd(minutes * 60, s.provider === "simli" ? "simli" : "did")
  }, 0)
  return {
    success: true,
    sessions,
    totals: {
      sessions: sessions.length,
      minutesBilled,
      estimatedUsd: Math.round(estimatedUsd * 10000) / 10000,
      active: sessions.filter((s) => s.status === "active").length,
    },
  }
}

// ─── THE SPOKEN REPLY (wave 157, lane 157G round 2) ──────────────────────────────────────────────────────────────────
//
// A live D-ID Agent configured with a CLONE speaks every reply through OUR ElevenLabs key (lib/did/agents.ts hands it over
// at create / update exactly when lib/did/speech-route.ts liveAgentSpeaksThroughOurKey is true). The session minutes above
// are D-ID's bill; the CHARACTERS are ElevenLabs' — a second billed account no row recorded. They are booked here, per
// reply, on the same rails as the render's external-key leg (vendor_usage_tracking elevenlabs / voice_tts_via_did, through
// lib/vendor-governance/paid-egress.ts runPaidEgress): a budget verdict asked BEFORE the reply is generated (the reply's
// length is unknown then, so the pre-flight asks for LIVE_REPLY_PREFLIGHT_CHARS), one row for the text we actually
// returned to D-ID, and one receipt per idempotency key — a retried turn (the same conversation) books once.
// The characters are DERIVED from the text we returned; D-ID's own consumption and the invoice are not read
// (`invoice_verified: false`). A voice D-ID speaks from its own catalogue books nothing here.

/** The characters the budget pre-flight reserves for one spoken reply (a reply's length is unknown until it is written). */
export const LIVE_REPLY_PREFLIGHT_CHARS = 1200

export async function preflightLiveAgentSpeech(brokerageId: string): Promise<import("@/lib/vendor-governance/budget-gate").VendorBudgetResult> {
  const { checkVendorBudget } = await import("@/lib/vendor-governance/budget-gate")
  const { estimatePlatformVendorCost } = await import("@/lib/vendor-governance/meter-vendor")
  return checkVendorBudget({ brokerageId, addCost: estimatePlatformVendorCost("elevenlabs", LIVE_REPLY_PREFLIGHT_CHARS) })
}

/**
 * Book the ElevenLabs characters of ONE reply a live D-ID Agent spoke through our key. `brokerageId` null = the platform's
 * own live agent (platform-paid, no tenant ceiling). Never throws; returns whether a row was booked.
 */
export async function bookLiveAgentSpokenReply(a: {
  brokerageId: string | null
  text: string
  voiceId: string | null
  idempotencyKey: string
  surface: "tenant" | "platform"
  preflight?: import("@/lib/vendor-governance/budget-gate").VendorBudgetResult
  /** Wave 159 round QZ (lane QK — Z15): the live path this turn spoke on. Default the live D-ID Agent; on the backup face (Simli)
   *  our own voice door already synthesized the reply, so the plan names no live-agent voice row and nothing is booked here. */
  path?: "live_avatar_did_agent" | "live_avatar_simli"
}): Promise<{ booked: boolean; reason: string }> {
  const chars = a.text.length
  if (chars <= 0) return { booked: false, reason: "nothing was spoken" }
  try {
    // THE RECEIPT PLAN FOR THIS PATH (round QZ, Z15): this door books a row only when the path's plan names it — the backup-face
    // leg's voice is booked once by the voice door (voice.tts.synthesize), never also here.
    const { speechReceiptPlan, stampSpeechPlan, planBooks } = await import("./speech-route")
    const plan = speechReceiptPlan(a.path ?? "live_avatar_did_agent", { ownVoice: true })
    if (!planBooks(plan, "voice.live_agent.speak", "elevenlabs")) return { booked: false, reason: "this path's receipt plan books no live-agent voice row (the voice is booked once, by its own door)" }
    const { runPaidEgress } = await import("@/lib/vendor-governance/paid-egress")
    const { estimatePlatformVendorCost } = await import("@/lib/vendor-governance/meter-vendor")
    const cost = estimatePlatformVendorCost("elevenlabs", chars)
    const paid = await runPaidEgress<string>({
      brokerageId: a.brokerageId, vendor: "elevenlabs", usageType: "voice_tts_via_did", action: "voice.live_agent.speak",
      estimatedCostUsd: cost, units: chars,
      subject: { type: "live_agent_turn", id: null, ref: a.surface },
      actor: { type: "system" }, idempotencyKey: a.idempotencyKey, systemSource: "did_live_agent",
      ...(a.preflight ? { preflight: a.preflight } : {}),
      metadata: {
        via: "did_x_api_key_external", surface: a.surface, voice_id: a.voiceId, ...stampSpeechPlan(plan),
        derived_from: "reply_text_returned_to_did", invoice_verified: false,
      },
    }, async () => a.text, (t) => ({ ok: t.length > 0, costUsd: cost, units: chars }))
    if (paid.ran) return { booked: paid.booked, reason: paid.booked ? "booked" : "not booked" }
    return { booked: false, reason: paid.reason }
  } catch (e) {
    console.error("[live-agent] spoken reply not booked:", e instanceof Error ? e.message : e)
    return { booked: false, reason: "error" }
  }
}
