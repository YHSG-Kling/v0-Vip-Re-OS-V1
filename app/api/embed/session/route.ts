/**
 * POST /api/embed/session
 *
 * Public, anon-friendly route — the embed iframe calls this to get a D-ID
 * client_key and start a conversation. NOT authenticated by Supabase session.
 *
 * Authorization is enforced via:
 *   - publicId must resolve to an active embed_widgets row
 *   - per-IP and per-widget throttles, a per-widget hourly mint bound (wave 159, 159F4)
 *   - the embedding origin, judged by the iframe page from the browser's Referer and sealed in a
 *     signed ticket, must be the tenant's own site or on widget.allowed_domains (never body.origin)
 *   - cap check on live_avatar_sessions before issuing the key
 *
 * Returns: { didAgentId, clientKey, sessionId }
 */

import "server-only"
import { type NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { ensureDIDAgent, issueClientKey } from "@/lib/did/agents"
import { checkUsageCap } from "@/lib/usage/check-cap"
import { logMediaUsage } from "@/lib/usage/log-media-usage"
import { startLiveAgentSession, recordLiveAgentInitFailure, type LiveAgentSurface } from "@/lib/did/live-session-metering"
import { resolveFaceRenderProvider, simliFaceRenderAdapter } from "@/lib/live-agent/face-render"
import { openSimliFailover } from "@/lib/live-agent/face-render"
import { endLiveAgentSession } from "@/lib/did/live-session-metering"
import { checkPublicRateLimit, callerIpFrom } from "@/lib/security/public-rate-limit"
import { decideEmbedLiveOrigin, verifyEmbedOriginTicket, widgetCallOriginAllowed } from "@/lib/widget/resolve-widget-tenant"

export const runtime = "nodejs"

// Wave 159 (159F4 — R2C-03). Not exported: a route module may export only its handlers and Next's route config.
const EMBED_SESSION_LIMITS = Object.freeze({
  perIp: { limit: 6, windowMs: 60_000 },
  perWidget: { limit: 30, windowMs: 60_000 },
})
const EMBED_LIVE_MINTS_PER_WIDGET_PER_HOUR = 60

interface Body {
  publicId: string
  visitorId: string
  /** The iframe page's signed judgment of the embedding origin (lib/widget/resolve-widget-tenant.ts signEmbedOriginTicket). */
  originTicket?: string | null
  /** Informational only — never consulted for authorization (R2C-03). */
  origin?: string | null
  referrer?: string | null
  pageUrl?: string | null
}

/**
 * SITE vs WIDGET (wave 60, m624's `surface` CHECK). Both doors mint through
 * this same route (§6 — one session-mint path, never a second per surface).
 * SiteChatLauncher's iframe is served from OUR OWN app origin
 * (app/embed/[publicId] under NEXT_PUBLIC_APP_URL/SITE_URL); a third-party
 * embed's iframe is same-origin with the visitor's OWN page, so `body.origin`
 * (the visitor's page, stamped by the embed loader script) is a foreign host.
 * A visitor page with no stated origin (rare, non-browser caller) defaults to
 * 'widget' — the more common real-world case for an anonymous public door.
 */
function deriveEmbedSurface(origin: string | null | undefined): LiveAgentSurface {
  if (!origin) return "widget"
  let host: string
  try { host = new URL(origin).host } catch { return "widget" }
  for (const raw of [process.env.NEXT_PUBLIC_APP_URL, process.env.NEXT_PUBLIC_SITE_URL]) {
    if (!raw) continue
    try { if (new URL(raw).host === host) return "site" } catch { /* malformed env */ }
  }
  return "widget"
}

// recordLiveAgentInitFailure MERGED onto lib/did/live-session-metering.ts (one helper for both session doors, routed through lib/errors/collect-error.ts) — wave 60.

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as Body | null
  if (!body?.publicId || !body?.visitorId) {
    return NextResponse.json({ error: "publicId + visitorId required" }, { status: 400 })
  }

  // ── Throttles first (wave 159, 159F4 — R2C-03): per caller IP and per widget, before any database read
  // (lib/security/public-rate-limit.ts — the platform's one public-door limiter). A browser POST from someone else's page
  // (an Origin that is not this app) is refused outright: the legitimate caller is our own iframe.
  for (const [surfaceKey, key, opts] of [
    ["embed-session-ip", callerIpFrom(request.headers), EMBED_SESSION_LIMITS.perIp],
    ["embed-session-widget", body.publicId, EMBED_SESSION_LIMITS.perWidget],
  ] as const) {
    const verdict = checkPublicRateLimit(surfaceKey, key, opts)
    if (!verdict.allowed) {
      return NextResponse.json(
        { error: "Too many chat requests at once. Please wait a moment and try again.", retryAfterSeconds: verdict.retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(verdict.retryAfterSeconds) } },
      )
    }
  }
  if (!widgetCallOriginAllowed(request)) {
    return NextResponse.json({ error: "This chat can only be started from its own window." }, { status: 403 })
  }

  const supabase = createServiceClient()

  // ── Resolve embed config ────────────────────────────────────────────────
  const { data: widget, error: widgetErr } = await supabase
    .from("embed_widgets")
    .select("id, brokerage_id, agent_id, default_twin_id, allowed_domains, is_active")
    .eq("public_id", body.publicId)
    .maybeSingle()

  if (widgetErr) {
    return NextResponse.json({ error: "This chat is temporarily unavailable. Please try again later." }, { status: 503 })
  }
  if (!widget || !widget.is_active) {
    return NextResponse.json({ error: "Embed not found" }, { status: 404 })
  }

  // ── Origin (wave 159, 159F4 — R2C-03): judged from the browser's own Referer on the iframe load, sealed by the iframe page
  // into a signed ticket (lib/widget/resolve-widget-tenant.ts decideEmbedLiveOrigin). `body.origin` is never consulted: it
  // is the caller's own typing, and leaving it out used to skip the check. No ticket, no allowed domains, or a parent not
  // on the list → no paid live session (the text chat still answers).
  const allowed = (widget.allowed_domains ?? []) as string[]
  const originVerdict = decideEmbedLiveOrigin(allowed, verifyEmbedOriginTicket(body.originTicket ?? null, body.publicId))
  if (!originVerdict.ok) {
    // The text fail-over handle (the same one every refusal below carries) so the visitor still gets the text chat — a
    // no-domains widget is a real configuration state, not an attack. The brokerage's public slug only; nothing paid.
    const { data: slugRow } = await supabase.from("brokerages").select("slug").eq("id", widget.brokerage_id).maybeSingle()
    return NextResponse.json(
      { error: originVerdict.error, code: originVerdict.reason, fallback: { brokerageSlug: slugRow?.slug ?? null, agentId: widget.agent_id ?? null } },
      { status: 403 },
    )
  }
  const judgedOrigin: string | null = originVerdict.origin

  // ── Bounded per widget per hour (wave 159, 159F4 — R2C-03), counted off embed_sessions (one row per minted live session,
  // both legs) so it holds across instances, and checked before any paid call. Inside the tenant's live-avatar cap below.
  // The row's time is `started_at` (NOT NULL, default now()): embed_sessions has no `created_at`, and a filter on it is refused
  // (42703), which answered 503 to every live session (lane 159B, LIVE READ 2026-12-07T22:12:01Z; test:schema-drift).
  const hourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { data: recentMints, error: mintsErr } = await supabase
    .from("embed_sessions")
    .select("id")
    .eq("embed_widget_id", widget.id)
    .gte("started_at", hourAgo)
    .limit(EMBED_LIVE_MINTS_PER_WIDGET_PER_HOUR + 1)
  if (mintsErr) {
    return NextResponse.json({ error: "This chat is temporarily unavailable. Please try again later." }, { status: 503 })
  }
  if ((recentMints ?? []).length >= EMBED_LIVE_MINTS_PER_WIDGET_PER_HOUR) {
    return NextResponse.json(
      { error: "This chat has had a lot of live conversations in the last hour. Please try again a little later." },
      { status: 429, headers: { "Retry-After": "600" } },
    )
  }

  const surface = deriveEmbedSurface(judgedOrigin)

  // ── Text-chat FAILOVER handle (wave 60 §3.3) ────────────────────────────
  // The brokerage's public slug, so the client can mint a /api/widget/session
  // token and fall back to the EXISTING text chat (/api/widget/message) the
  // moment the D-ID leg fails — never a dead avatar bubble. Best-effort: a
  // brokerage row that can't be read still lets the D-ID attempt proceed,
  // it just has no text door to fall back to if D-ID fails too.
  const { data: brokerageRow } = await supabase
    .from("brokerages").select("slug").eq("id", widget.brokerage_id).maybeSingle()
  const fallback = { brokerageSlug: brokerageRow?.slug ?? null, agentId: widget.agent_id ?? null }

  // ── Cap check ───────────────────────────────────────────────────────────
  const cap = await checkUsageCap({
    brokerageId: widget.brokerage_id,
    metric: "live_avatar_sessions",
    addQuantity: 1,
  })
  if (!cap.allowed) {
    return NextResponse.json(
      { error: "This chat is temporarily unavailable. Please try again later.", fallback },
      { status: 429 },
    )
  }

  // ── Resolve the twin ────────────────────────────────────────────────────
  // Two sources, both an explicit choice someone made: the twin pinned on the
  // embed, or — for a PERSONAL embed, which is owned by one agent — that
  // agent's own default twin.
  //
  // WHAT THIS NO LONGER DOES. A brokerage-wide embed (agent_id NULL) with no
  // pinned twin used to select "the brokerage's primary agent", defined as the
  // first active agent by created_at, and put THEIR face and THEIR cloned voice
  // on a public website. Nobody chose that. The longest-tenured agent in the
  // brokerage became the company's public spokesperson because of a row's
  // timestamp, and they were never asked — an agent's likeness and voice clone
  // are not brokerage property to reassign. It also contradicted the create
  // dialog, which tells the admin brokerage-wide means "pick a twin from any
  // agent"; the picker existed, the pick was simply never required, and the
  // silent fallback covered for it.
  //
  // Now an unpinned brokerage-wide embed refuses and says what to do. The
  // create dialog collects the twin up front, so this is the state of an embed
  // whose twin was later deleted or unapproved — a real condition worth a real
  // message, not a stranger's face.
  let twinId: string | null = widget.default_twin_id

  if (!twinId) {
    if (!widget.agent_id) {
      return NextResponse.json(
        {
          error: "This chat isn't finished being set up yet.",
          operator_hint:
            "This brokerage-wide embed has no twin assigned. Pick one in Settings → Website Embeds — " +
            "a brokerage-wide embed never borrows an agent's twin automatically.",
        },
        { status: 409 },
      )
    }
    const { data: defaultTwin } = await supabase
      .from("agent_avatar_assets")
      .select("id")
      .eq("agent_id", widget.agent_id)
      .eq("is_default", true)
      .maybeSingle()
    twinId = defaultTwin?.id ?? null
  }

  if (!twinId) {
    return NextResponse.json(
      {
        error: "This chat isn't finished being set up yet.",
        operator_hint:
          "The agent who owns this embed has no default twin. Set one up in Settings → Voice & Avatar.",
      },
      { status: 409 },
    )
  }

  // Load the twin's full config for ensureDIDAgent
  const { data: twin } = await supabase
    .from("agent_avatar_assets")
    .select("agent_id, did_avatar_id, voice_id, personality, status, approval_status, label, greeting")
    .eq("id", twinId)
    .maybeSingle()

  if (!twin) {
    return NextResponse.json({ error: "Twin not found" }, { status: 404 })
  }
  if (twin.status !== "ready" || twin.approval_status !== "approved") {
    return NextResponse.json(
      { error: "Twin is still being prepared — try again in a moment", fallback },
      { status: 409 },
    )
  }
  if (!twin.did_avatar_id) {
    return NextResponse.json({ error: "Twin avatar not ready", fallback }, { status: 409 })
  }

  // ── Ensure D-ID Agent + issue client key ────────────────────────────────
  // WALL-CLOCK + OUTCOME (wave 60 §3.2) — same instrumentation as the portal
  // session route, so both live-agent doors feed the same measurement.
  // ── THE SIMLI FAIL-OVER (wave 62; wave 159 — lib/live-agent/face-render.ts openSimliFailover) ─────────────────────────
  // Same posture as the portal door: reached ONLY from the two D-ID failure branches below; a Simli refusal returns null and
  // the caller's EXISTING 502+fallback stands (EmbedTextFallback, the pre-wave-62 text fail-over every embed has).
  const trySimli = async (providerOrder: Awaited<ReturnType<typeof resolveFaceRenderProvider>>, didFailedAt: "agent" | "client_key") => {
    const simliResult = await openSimliFailover(simliFaceRenderAdapter, {
      providerOrder, brokerageId: widget.brokerage_id, agentId: twin.agent_id, contactId: null, surface,
      twinId, agentName: twin.label ?? "Agent", didFailedAt, feature: "embed_widget",
    }, { startLiveAgentSession: (p) => startLiveAgentSession(p, supabase), logMediaUsage })
    if (!simliResult.ok) {
      if (simliResult.reason !== "not_in_provider_order") console.warn("[embed/session] Simli fail-over also refused:", simliResult.error)
      return null
    }
    // SAME embed_sessions ROW the D-ID success path below creates — an anonymous visitor's `[[CTX:embedSessionId=...]]`
    // context handle (app/api/live-agent/simli-turn reads it the same way custom-llm reads the D-ID widget's marker) and the
    // lead-capture link target. REQUIRED on this leg (wave 159): with no contact yet, the turn relay has no other context
    // handle, so a face handed out without this row could never answer — the session row is closed (0 seconds) and the
    // visitor gets the text chat instead.
    const { data: simliSessionRow, error: simliSessionErr } = await supabase
      .from("embed_sessions")
      .insert({
        embed_widget_id: widget.id,
        brokerage_id: widget.brokerage_id,
        visitor_id: body.visitorId,
        origin: judgedOrigin,
        referrer: body.referrer ?? null,
        metadata: { page_url: body.pageUrl ?? null, face_render_provider: "simli" },
        user_agent: request.headers.get("user-agent") ?? null,
        did_session_ref: simliResult.faceId,
      })
      .select("id")
      .single()
    if (simliSessionErr || !simliSessionRow?.id) {
      console.error(`[embed-session] live-agent session row NOT created: ${simliSessionErr?.message ?? "no row returned"} — Simli face withheld`)
      await endLiveAgentSession(simliResult.liveSessionId, 0, supabase).catch(() => null)
      return null
    }
    return NextResponse.json({
      provider: "simli" as const,
      sessionToken: simliResult.sessionToken,
      faceId: simliResult.faceId,
      sessionId: simliSessionRow.id,
      liveSessionId: simliResult.liveSessionId,
      fallback,
    })
  }

  const initStartedAt = Date.now()
  const ensured = await ensureDIDAgent({
    agentId: twin.agent_id,
    twinId,
    presenterId: twin.did_avatar_id,
    elevenLabsVoiceId: twin.voice_id,
    personality: twin.personality,
    greeting: twin.greeting,
    agentName: twin.label ?? "Agent",
  })
  if (!ensured.ok) {
    void recordLiveAgentInitFailure({
      brokerageId: widget.brokerage_id, surface, reason: ensured.error, latencyMs: Date.now() - initStartedAt,
    })

    // ── FACE-RENDER FAIL-OVER (wave 62): D-ID → Simli → text ───────────────
    // Same posture as the portal door (app/api/did/agents/session): only
    // reached when D-ID's init genuinely failed above; a Simli refusal falls
    // straight through to the EXISTING 502+fallback below, which is the
    // pre-wave-62 text fail-over (EmbedTextFallback) every embed already has.
    // Wave 159 (159M): the same fail-over door also runs when issueClientKey fails below (lib/live-agent/face-render.ts
    // openSimliFailover — a returning agent's D-ID outage lands on the client-key step, not here).
    const providerOrder = await resolveFaceRenderProvider({ brokerageId: widget.brokerage_id })
    const simli = await trySimli(providerOrder, "agent")
    if (simli) return simli
    return NextResponse.json({ error: ensured.error, fallback }, { status: 502 })
  }
  if (ensured.realismWarnings?.length) {
    console.warn(`[embed/session] AI-tell findings on twin ${twinId} greeting:`, ensured.realismWarnings)
  }

  // The embed runs cross-origin; client_key needs allowed_origins to include
  // the visitor's site origin so the SDK can connect.
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) {
    return NextResponse.json({ error: "App URL not configured", fallback }, { status: 503 })
  }
  // Allowed origins on the D-ID side: our app (where the iframe is hosted)
  // is the only origin the SDK contacts D-ID from (the iframe is same-origin
  // with our app). The embed's allowed_domains list is enforced at our
  // session route + script loader, not at D-ID.
  const allowedOrigins = [appUrl, ...(process.env.DID_ALLOWED_ORIGINS ?? "").split(",").map(s => s.trim()).filter(Boolean)]
  const keyResult = await issueClientKey({
    didAgentId: ensured.didAgentId,
    allowedOrigins: Array.from(new Set(allowedOrigins)),
  })
  if (!keyResult.ok) {
    void recordLiveAgentInitFailure({
      brokerageId: widget.brokerage_id, surface, reason: keyResult.error, latencyMs: Date.now() - initStartedAt,
    })
    const simli = await trySimli(await resolveFaceRenderProvider({ brokerageId: widget.brokerage_id }), "client_key")
    if (simli) return simli
    return NextResponse.json({ error: keyResult.error, fallback }, { status: 502 })
  }

  // ── Create / refresh the visitor session row ────────────────────────────
  // Upsert by (embed_widget_id, visitor_id) — same visitor returning to the
  // bubble shouldn't create a new session row each time.
  const { data: session, error: sessionInsErr } = await supabase
    .from("embed_sessions")
    .insert({
      embed_widget_id: widget.id,
      brokerage_id: widget.brokerage_id,
      visitor_id: body.visitorId,
      origin: judgedOrigin,
      referrer: body.referrer ?? null,
      // embed_sessions has no page_url column — keep the full URL in metadata.
      metadata: { page_url: body.pageUrl ?? null },
      user_agent: request.headers.get("user-agent") ?? null,
      did_session_ref: ensured.didAgentId,
    })
    .select("id")
    .single()
  if (sessionInsErr) console.error(`[embed-session] widget session row NOT created: ${sessionInsErr.message}`)

  // ── Log usage ───────────────────────────────────────────────────────────
  logMediaUsage({
    brokerageId: widget.brokerage_id,
    metric: "live_avatar_sessions",
    quantity: 1,
    agentId: twin.agent_id,
    sessionRef: session?.id ?? ensured.didAgentId,
    feature: "embed_widget",
    metadata: { public_id: body.publicId, visitor_id: body.visitorId, init_success: true, init_latency_ms: Date.now() - initStartedAt },
  }).catch(() => {})

  // THE METERING ROW (m624) — embed had NO minute-level metering at all
  // before this pass (only the per-session counter above). Opened here so
  // the client's heartbeat/end beacons (app/embed/[publicId]/embed-widget.tsx)
  // and the sweeper have a row to keep alive / close.
  const liveSession = await startLiveAgentSession({
    brokerageId: widget.brokerage_id,
    agentId: twin.agent_id,
    contactId: null, // no contact yet at mint — /api/embed/capture links one later on embed_sessions, not here
    surface,
    didAgentId: ensured.didAgentId,
  }, supabase).catch((e) => { console.warn("[embed/session] live_agent_sessions insert threw", e); return { ok: false as const, error: String(e) } })

  return NextResponse.json({
    didAgentId: ensured.didAgentId,
    clientKey: keyResult.clientKey,
    // The presenter FAMILY, so the browser knows what it may offer before it
    // connects. The live widget's microphone and sentiment are Expressive (V4)
    // only, and streamOptions are v2/v3 only — sending the client a capability
    // it cannot use is how a dead button gets shipped.
    presenterType: ensured.presenterType,
    sessionId: session?.id ?? null,
    liveSessionId: liveSession.ok ? liveSession.id : null,
    // Text-failover handle — present on SUCCESS too, so a later mid-session
    // drop (onConnectionStateChange Fail/Closed, onError) can still fall back
    // without a second round-trip.
    fallback,
  })
}
