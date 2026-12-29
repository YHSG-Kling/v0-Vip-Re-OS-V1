// lib/did/context-markers.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE GRAMMAR FOR D-ID CONTEXT MARKERS (wave 79, lane E — orphan doctrine §1.1).
//
// D-ID's Agents API passes no metadata of its own, so the widget prefixes its
// FIRST turn with a marker the custom-LLM route (app/api/did/custom-llm) parses
// and strips before the model sees the text. Three markers exist, one per
// deployment identity:
//   · [[CTX:contactId=<uuid>]]             — a known tenant contact (portal/website)
//   · [[CTX:embedSessionId=<uuid>]]        — an anonymous tenant embed_sessions row
//   · [[CTX:platformLiveSessionId=<uuid>]] — the platform's own live_agent_sessions row
//
// BEFORE THIS FILE the grammar lived in three places: the builders as inline
// template literals in app/embed/[publicId]/embed-widget.tsx, two of the three
// regexes as file-local consts in the custom-LLM route, and the platform pair in
// lib/did/platform-live-agent.ts (`platformLiveSessionMarker`, which the
// orphan-export census filed as proof-only because the widget re-spelt the
// string by hand instead of calling it). Two spellings of one marker is the §6
// defect — a widget that drifts from the route's regex silently loses its
// identity and the turn is refused as anonymous. The builder and its regex now
// sit side by side so they cannot drift apart.
//
// PURE — no imports, no "server-only" — because the widget is a client
// component and lib/did/platform-live-agent.ts (the previous home) is a
// server module the client bundle cannot load.
// ─────────────────────────────────────────────────────────────────────────────

const UUID = "([0-9a-f-]{36})"

/** A known tenant contact — the portal / website deployment. */
export const CONTACT_CTX_RE = new RegExp(`\\[\\[CTX:contactId=${UUID}\\]\\]\\s*`, "gi")
export function contactMarker(contactId: string): string {
  return `[[CTX:contactId=${contactId}]]`
}

/** An anonymous tenant visitor — an embed_sessions row minted by /api/embed/session. */
export const EMBED_CTX_RE = new RegExp(`\\[\\[CTX:embedSessionId=${UUID}\\]\\]\\s*`, "gi")
export function embedSessionMarker(embedSessionId: string): string {
  return `[[CTX:embedSessionId=${embedSessionId}]]`
}

/** The platform's own live agent — a live_agent_sessions row under the showcase
 *  tenant, minted by /api/platform/live-agent/session. The ONLY platform handle
 *  in a D-ID payload. */
export const PLATFORM_LIVE_CTX_RE = new RegExp(`\\[\\[CTX:platformLiveSessionId=${UUID}\\]\\]\\s*`, "gi")
export function platformLiveSessionMarker(liveSessionId: string): string {
  return `[[CTX:platformLiveSessionId=${liveSessionId}]]`
}

// ─────────────────────────────────────────────────────────────────────────────
// THE SESSION-ENDED SIGNAL (wave 159 Dec 23, lane MD — Z16, privacy). When a person withdraws their face or voice, the
// withdrawal door ends every open session showing it (lib/did/live-session-metering.ts tearDownLikenessSessions) — but the
// video is streamed browser ↔ provider, so a player nobody tells keeps showing the face. The browser is told HERE, in the same
// grammar both sides read: the heartbeat doors (app/api/did/agents/session/heartbeat, app/api/embed/session/heartbeat) answer
// `liveSessionEndedSignal(reason)` for a session that is no longer active, a `probe: true` body asks without stamping proof of
// life (no receipt, nothing billed), and `watchLiveSession` is the one poller every player runs (AgentsWidget, SimliFaceSession,
// the embed widget). PURE and client-safe: the fetch and the timers are injectable, so a guard drives it with no browser.
// ─────────────────────────────────────────────────────────────────────────────

/** How often a player asks whether its session was ended (a withdrawn face leaves the screen within this window). */
export const LIVE_SESSION_STATUS_POLL_MS = 20_000

export interface LiveSessionEndedSignal { ended: true; endedReason: string }

/** What a heartbeat door answers for a session that is no longer active (`reason` = the row's terminated_reason, else "ended"). */
export function liveSessionEndedSignal(reason: string | null | undefined): LiveSessionEndedSignal {
  return { ended: true, endedReason: typeof reason === "string" && reason.trim() ? reason.trim().slice(0, 80) : "ended" }
}

/** The reason, when a heartbeat door's answer says the session was ended; null for any other answer. */
export function readLiveSessionEnded(body: unknown): { reason: string } | null {
  if (!body || typeof body !== "object") return null
  const b = body as { ended?: unknown; endedReason?: unknown }
  if (b.ended !== true) return null
  return { reason: typeof b.endedReason === "string" && b.endedReason ? b.endedReason : "ended" }
}

/** The words a player shows when its session was ended on a withdrawal (and the generic close for any other end). */
export function liveSessionEndedMessage(reason: string): string {
  return reason === "likeness_withdrawn" || reason === "likeness_not_allowed" || reason === "voice_consent_withdrawn"
    ? "The live video has ended — the person's permission for their face and voice was withdrawn. You can keep chatting by text."
    : "The live video has ended. You can keep chatting by text."
}

/**
 * THE ONE POLLER. Every `intervalMs` it POSTs `{ ...body, probe: true }` to the heartbeat door; the first answer that reads as
 * ended calls `onEnded(reason)` once and stops. A failed request is not an end (the next tick asks again). Returns `stop`.
 */
export type LiveSessionProbeFetch = (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ json(): Promise<unknown> }>

export function watchLiveSession(o: {
  url: string
  body: Record<string, unknown>
  onEnded: (reason: string) => void
  intervalMs?: number
  fetchImpl?: LiveSessionProbeFetch
  setIntervalImpl?: (fn: () => void, ms: number) => unknown
  clearIntervalImpl?: (h: unknown) => void
}): () => void {
  const browserFetch: LiveSessionProbeFetch = (url, init) => fetch(url, init)
  const doFetch: LiveSessionProbeFetch = o.fetchImpl ?? browserFetch
  const every: (fn: () => void, ms: number) => unknown = o.setIntervalImpl ?? ((fn: () => void, ms: number) => setInterval(fn, ms))
  const clear: (h: unknown) => void = o.clearIntervalImpl ?? ((h: unknown) => clearInterval(h as ReturnType<typeof setInterval>))
  let done = false
  const handle = every(() => {
    if (done) return
    void doFetch(o.url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...o.body, probe: true }) })
      .then((r) => r.json())
      .then((j) => {
        const ended = readLiveSessionEnded(j)
        if (!ended || done) return
        done = true
        clear(handle)
        o.onEnded(ended.reason)
      })
      .catch(() => { /* a failed probe is not an end — the next tick asks again */ })
  }, o.intervalMs ?? LIVE_SESSION_STATUS_POLL_MS)
  return () => { done = true; clear(handle) }
}
