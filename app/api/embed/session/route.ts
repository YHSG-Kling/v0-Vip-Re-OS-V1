/**
 * POST /api/embed/session
 *
 * Public, anon-friendly route — the embed iframe calls this to get a D-ID
 * client_key and start a conversation. NOT authenticated by Supabase session.
 *
 * Authorization is enforced via:
 *   - publicId must resolve to an active embed_widgets row
 *   - per-IP and per-widget throttles, a per-widget hourly mint bound (wave 159, 159F4)
 *   - an Origin header that is this app (our own iframe's POST) — a missing Origin is refused (wave 159 round Y, Y7A)
 *   - the embedding origin, judged by the iframe page from the browser's Referer and sealed in a signed, tenant-bound,
 *     single-use ticket, must be the tenant's own site, or a host the widget lists AND its tenant PROVED it owns AND — for an
 *     agent's or a team's widget — GRANTED to that agent / team for live voice (lib/widget/resolve-widget-tenant.ts
 *     decideEmbedLiveOrigin; never body.origin). A legacy listed host with no proof is quarantined: text chat only.
 *   - the widget's tenant must be open (not deleted, archived, cancelled or suspended) — nothing runs on after exit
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
import { endLiveAgentSession, terminateLiveAgentSession } from "@/lib/did/live-session-metering"
import { checkPublicRateLimit, callerIpFrom } from "@/lib/security/public-rate-limit"
import { decideEmbedLiveOrigin, embedTenantOpen, verifyEmbedOriginTicket, widgetCallOriginAllowed, type EmbedDomainRow } from "@/lib/widget/resolve-widget-tenant"
import { embedOriginHost } from "@/lib/platform/custom-domains"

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
  // Wave 159 round Y (lane Y7A — G159-N16): the Origin must be PRESENT and ours. A browser stamps Origin on every POST, so a
  // call without one is not our iframe (curl, a server-side script) and is refused before any read.
  if (!widgetCallOriginAllowed(request, { requireOrigin: true })) {
    return NextResponse.json({ error: "This chat can only be started from its own window." }, { status: 403 })
  }

  const supabase = createServiceClient()
  const unavailable = () => NextResponse.json({ error: "This chat is temporarily unavailable. Please try again later." }, { status: 503 })

  // ── Resolve embed config ────────────────────────────────────────────────
  const { data: widget, error: widgetErr } = await supabase
    .from("embed_widgets")
    .select("id, brokerage_id, agent_id, team_id, default_twin_id, allowed_domains, is_active")
    .eq("public_id", body.publicId)
    .maybeSingle()

  if (widgetErr) return unavailable()
  if (!widget || !widget.is_active) {
    return NextResponse.json({ error: "Embed not found" }, { status: 404 })
  }

  // ── The widget's tenant (Y7A): read once, for the exit check and the text fail-over handle. A refused read refuses.
  const { data: tenantRow, error: tenantErr } = await supabase
    .from("brokerages").select("slug, status, deleted_at, is_active, is_demo").eq("id", widget.brokerage_id).maybeSingle()
  if (tenantErr) return unavailable()
  const tenantOpen = embedTenantOpen(tenantRow as { status?: string | null; deleted_at?: string | null; is_active?: boolean | null } | null)

  // ── Origin (wave 159, 159F4 — R2C-03; round Y, Y7A — G159-N16/N19): judged from the browser's own Referer on the iframe
  // load, sealed by the iframe page into a signed, tenant-bound, single-use ticket. `body.origin` is never consulted. The
  // ticket's tenant must be the widget's; its jti must not have minted a session already; a foreign parent must be listed,
  // PROVED by this tenant and (agent / team widget) GRANTED for live voice (lib/widget/resolve-widget-tenant.ts).
  const ticket = verifyEmbedOriginTicket(body.originTicket ?? null, body.publicId, Date.now(), widget.brokerage_id)
  let ticketAlreadyUsed = false
  let domainRows: EmbedDomainRow[] = []
  if (ticket) {
    const { data: used, error: usedErr } = await supabase
      .from("embed_sessions").select("id").eq("embed_widget_id", widget.id).eq("metadata->>ticket_jti", ticket.jti).limit(1)
    if (usedErr) return unavailable()
    ticketAlreadyUsed = (used ?? []).length > 0
    const host = ticket.ownSite ? null : embedOriginHost(ticket.parentOrigin)
    if (host) {
      // EXACT host, under THIS tenant only — another tenant's proof of the same name is never read here.
      const { data: rows, error: rowsErr } = await supabase
        .from("tenant_custom_domains").select("id, domain, brokerage_id, status, verification")
        .eq("brokerage_id", widget.brokerage_id).eq("domain", host).neq("status", "removed")
      if (rowsErr) return unavailable()
      domainRows = (rows ?? []) as EmbedDomainRow[]
    }
  }
  const originVerdict = decideEmbedLiveOrigin({
    ticket, ticketAlreadyUsed, domainRows, now: new Date(),
    widget: { brokerageId: widget.brokerage_id, agentId: widget.agent_id ?? null, teamId: (widget as { team_id?: string | null }).team_id ?? null, allowedDomains: (widget.allowed_domains ?? []) as string[] },
    tenant: { open: tenantOpen, isDemo: (tenantRow as { is_demo?: boolean | null } | null)?.is_demo === true },
  })
  if (!originVerdict.ok) {
    // The text fail-over handle (the same one every refusal below carries) so the visitor still gets the text chat — an
    // unverified or legacy website is a real configuration state, not an attack. The public slug only; nothing paid. A tenant
    // that has left gets no handle: nothing keeps answering for it.
    return NextResponse.json(
      { error: originVerdict.error, code: originVerdict.reason, fallback: tenantOpen ? { brokerageSlug: tenantRow?.slug ?? null, agentId: widget.agent_id ?? null } : null },
      { status: 403 },
    )
  }
  const judgedOrigin: string | null = originVerdict.origin
  // Recorded on the session row: the jti that is now spent, and which proof admitted the parent (evidence, law 5).
  const ticketEvidence = {
    ticket_jti: ticket?.jti ?? null,
    origin_proof: originVerdict.proof === "own_site" ? "own_site" : `verified:${originVerdict.proof.host}`,
    domain_row_id: originVerdict.proof === "own_site" ? null : originVerdict.proof.domainRowId,
    domain_grant_id: originVerdict.proof === "own_site" ? null : originVerdict.proof.grantId,
  }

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
  // it just has no text door to fall back to if D-ID fails too. (Y7A: the tenant row read once above.)
  const fallback = { brokerageSlug: tenantRow?.slug ?? null, agentId: widget.agent_id ?? null }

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

  // ── THE TWIN MAY APPEAR AND SPEAK ON THIS WEBSITE? (wave 159 round Y, DG-02 — the gap lane Y8 reported) ─────────────────
  // The portal door (app/api/did/agents/session) asks lib/did/speech-route.ts decideLiveAgentSpeech BEFORE it creates the D-ID
  // agent or mints a key; this door minted first and left the refusal to /api/did/custom-llm's per-turn check, so a withdrawn or
  // expired grant still put the person's face on a public website in a paid session that then could not speak. Asked here,
  // with the website named (a grant covers the sites it names, for the public), before the ticket is claimed and before any
  // paid call. A refusal keeps the text chat (the same fail-over handle every refusal below carries).
  let grantDomain: string | null = originVerdict.proof === "own_site" ? null : originVerdict.proof.host
  if (!grantDomain && judgedOrigin) { try { grantDomain = new URL(judgedOrigin).hostname } catch { grantDomain = null } }
  const { decideLiveAgentSpeech } = await import("@/lib/did/speech-route")
  // The FACE is asked too (PR #52 review, 2026-12-12): a stock voice needs no clone consent, but the twin's face is still a
  // person's likeness on a public website — a withdrawn or ended face grant refuses here, before any paid call.
  // ONE question, asked twice (lane MD2, P0-2): here, before the ticket is claimed and any paid call, and again once the
  // session row exists (confirmAfterRow below).
  // `simli` (lane MD2d, P1-1): the Simli fail-over's face is made from the agent's photo — its re-check also requires the agent's
  // on-camera consent to stand (decideLiveAgentSpeech requireOnCameraConsent).
  const askGrant = (o: { simli?: boolean } = {}) => decideLiveAgentSpeech(supabase, {
    agentId: twin.agent_id ?? null, tenantId: widget.brokerage_id, voiceId: twin.voice_id ?? null,
    context: { channel: "website_embed", domain: grantDomain, recipientClass: "public" },
    likenessId: twin.did_avatar_id,
    ...(o.simli ? { requireOnCameraConsent: true } : {}),
  })
  {
    const speech = await askGrant()
    if (!speech.ok) return NextResponse.json({ error: speech.tenantMessage, code: speech.code, fallback }, { status: 409 })
  }

  // ── CLAIM THE TICKET (wave 159 round Y review, A5) ──────────────────────────────────────────────────────────────────
  // The single-use check at the top is only a READ: N parallel POSTs with one ticket all passed it and each minted a paid
  // D-ID / Simli session, because the jti was spent only by the embed_sessions insert at the very end. The jti is now CLAIMED
  // here, before ANY paid call, by inserting the session row that carries it (m1402's unique index on (embed_widget_id,
  // metadata->>'ticket_jti') refuses the second insert with 23505 once applied). The index is a packet the owner applies; until
  // then the claim is verified in code — after the insert the earliest row for this ticket must be ours, else ours is released
  // and the request refuses. Every refusal here happens before a paid call. If the mint fails after the claim the row is closed
  // and the ticket STAYS spent (the fail-safe direction: the visitor reloads the frame for a new ticket).
  const jti = ticketEvidence.ticket_jti
  if (!jti) {
    return NextResponse.json({ error: "This chat could not confirm which website it is on. Reload the page and try again.", code: "no_ticket", fallback }, { status: 403 })
  }
  const ticketUsed = () => NextResponse.json(
    { error: "This chat window has already started its live conversation. Reload the page to start a new one.", code: "ticket_used", fallback },
    { status: 403 },
  )
  // Z16 (wave 159 round Z): the twin this session shows is recorded on its row, so app/api/did/custom-llm re-asks THAT twin's
  // face and voice on every turn (a later change of the widget's pinned twin never re-labels an open session).
  const claimMetadata = { page_url: body.pageUrl ?? null, ...ticketEvidence, twin_id: twinId }
  const { data: claimRow, error: claimErr } = await supabase
    .from("embed_sessions")
    .insert({
      embed_widget_id: widget.id,
      brokerage_id: widget.brokerage_id,
      visitor_id: body.visitorId,
      origin: judgedOrigin,
      referrer: body.referrer ?? null,
      metadata: { ...claimMetadata, mint: "claimed" },
      user_agent: request.headers.get("user-agent") ?? null,
    })
    .select("id")
    .single()
  if (claimErr) {
    if ((claimErr as { code?: string }).code === "23505") return ticketUsed()
    console.error(`[embed-session] ticket claim refused: ${claimErr.message}`)
    return unavailable()
  }
  const claimId: string | null = claimRow?.id ?? null
  if (!claimId) return unavailable()
  const releaseClaim = async () => {
    const { error: relErr } = await supabase.from("embed_sessions").delete().eq("id", claimId).eq("brokerage_id", widget.brokerage_id).select("id")
    if (relErr) console.error(`[embed-session] losing ticket claim ${claimId} was not released: ${relErr.message}`)
  }
  const { data: holders, error: holdersErr } = await supabase
    .from("embed_sessions").select("id, started_at")
    .eq("embed_widget_id", widget.id).eq("metadata->>ticket_jti", jti)
  if (holdersErr) { await releaseClaim(); return unavailable() }
  // The earliest claim wins; a tie on the clock goes to the smaller id, so every racer reading the same rows picks the same winner.
  const winner = [...((holders ?? []) as Array<{ id: string; started_at?: string | null }>)]
    .sort((x, y) => String(x.started_at ?? "").localeCompare(String(y.started_at ?? "")) || String(x.id).localeCompare(String(y.id)))[0]
  if (winner?.id !== claimId) { await releaseClaim(); return ticketUsed() }
  /** The mint did not complete: the row is closed and says so; the ticket stays spent. */
  const failClaim = async (reason: string) => {
    const { error: closeErr } = await supabase.from("embed_sessions")
      .update({ ended_at: new Date().toISOString(), metadata: { ...claimMetadata, mint: "failed", mint_failure: reason.slice(0, 200) } })
      .eq("id", claimId).eq("brokerage_id", widget.brokerage_id).select("id")
    if (closeErr) console.error(`[embed-session] failed mint ${claimId} was not closed: ${closeErr.message}`)
  }
  /** The mint completed: the claimed row learns which provider session it is. A refused write is logged (the ticket is spent either way). */
  const bindClaim = async (didSessionRef: string, extra: Record<string, unknown> = {}): Promise<boolean> => {
    const { data: bound, error: bindErr } = await supabase.from("embed_sessions")
      .update({ did_session_ref: didSessionRef, metadata: { ...claimMetadata, mint: "minted", ...extra } })
      .eq("id", claimId).eq("brokerage_id", widget.brokerage_id).select("id")
    if (bindErr || !Array.isArray(bound) || bound.length !== 1) {
      console.error(`[embed-session] claimed session row ${claimId} was not bound to its provider session: ${bindErr?.message ?? "no row matched"}`)
      return false
    }
    return true
  }
  // WAVE 159 Dec 23 round B (lane MD2, P0-2) — A WITHDRAWAL DURING THE MINT. The withdrawal ends every open session it can see
  // (lib/did/live-session-metering.ts tearDownLikenessSessions); a session still being minted had no row yet, so its face went
  // out on a public website after its owner withdrew it. Once the live-session row is written the grant is asked AGAIN: a
  // refusal (or a check that could not run) ENDS that row with the reason, closes the website session, and no key or token
  // leaves this door (the visitor keeps the text chat).
  const confirmAfterRow = async (liveSessionId: string, o: { simli?: boolean } = {}): Promise<{ ok: true } | { ok: false; error: string; code: string }> => {
    const again = await askGrant(o).catch((e: unknown) => ({ ok: false as const, code: "voice_consent_unverifiable", tenantMessage: e instanceof Error ? e.message : String(e) }))
    if (again.ok) return { ok: true }
    const closed = await terminateLiveAgentSession(liveSessionId, { code: "grant_withdrawn_during_mint", detail: again.tenantMessage }, supabase).catch((e: unknown) => ({ ok: false as const, error: String(e) }))
    if (!closed.ok) console.error(`[embed/session] live session ${liveSessionId} could not be ended after the grant refused:`, (closed as { error?: string }).error)
    await failClaim(`grant refused during mint: ${again.code}`)
    return { ok: false, error: again.tenantMessage, code: again.code }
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
    }, { startLiveAgentSession: (p) => startLiveAgentSession(p, supabase), logMediaUsage, confirmAfterRow: (id) => confirmAfterRow(id, { simli: true }) })
    if (!simliResult.ok) {
      // A grant withdrawn while the backup was minted is a REFUSAL (confirmAfterRow already ended the rows): 409, no token.
      if (simliResult.reason === "withdrawn_during_mint") return NextResponse.json({ error: simliResult.error, code: "withdrawn_during_mint", fallback }, { status: 409 })
      if (simliResult.reason !== "not_in_provider_order") console.warn("[embed/session] Simli fail-over also refused:", simliResult.error)
      return null
    }
    // SAME embed_sessions ROW the D-ID success path below binds — the one CLAIMED above (an anonymous visitor's
    // `[[CTX:embedSessionId=...]]` context handle app/api/live-agent/simli-turn reads, and the lead-capture link target). REQUIRED
    // on this leg (wave 159): a face handed out without a bound row could never answer — the row is closed (0 seconds) and the
    // visitor gets the text chat instead.
    if (!(await bindClaim(simliResult.faceId, { face_render_provider: "simli", live_session_id: simliResult.liveSessionId }))) {
      await failClaim("simli session row not bound")
      await endLiveAgentSession(simliResult.liveSessionId, 0, supabase).catch(() => null)
      return null
    }
    return NextResponse.json({
      provider: "simli" as const,
      sessionToken: simliResult.sessionToken,
      faceId: simliResult.faceId,
      sessionId: claimId,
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
    await failClaim("agent init failed")
    return NextResponse.json({ error: ensured.error, fallback }, { status: 502 })
  }
  if (ensured.realismWarnings?.length) {
    console.warn(`[embed/session] AI-tell findings on twin ${twinId} greeting:`, ensured.realismWarnings)
  }

  // The embed runs cross-origin; client_key needs allowed_origins to include
  // the visitor's site origin so the SDK can connect.
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) {
    await failClaim("app url not configured")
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
    await failClaim("client key failed")
    return NextResponse.json({ error: keyResult.error, fallback }, { status: 502 })
  }

  // ── Bind the claimed session row to the minted provider session ─────────
  // The row was inserted when the ticket was claimed above; there is no second insert (a second row carrying the jti would be
  // refused by the unique index). Z16 (wave 159 round Z): bound AFTER the metering row below opens, so the session row names
  // the metering row a withdrawn grant closes (live_session_id).

  // ── Log usage ───────────────────────────────────────────────────────────
  logMediaUsage({
    brokerageId: widget.brokerage_id,
    metric: "live_avatar_sessions",
    quantity: 1,
    agentId: twin.agent_id,
    sessionRef: claimId,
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
    // Z16 (wave 159 Dec 23, lane MD): whose likeness this session shows — a withdrawal ends exactly these sessions.
    likenessId: twin.did_avatar_id, twinId, voiceId: twin.voice_id ?? null,
  }, supabase).catch((e) => { console.warn("[embed/session] live_agent_sessions insert threw", e); return { ok: false as const, error: String(e) } })
  // NO KEY WITHOUT A ROW (lane MD2, P0-2): a session with no live-session row is one no withdrawal can find and end — the key
  // is withheld, the website session closed, and the visitor keeps the text chat.
  if (!liveSession.ok) {
    await failClaim("live session row refused")
    return NextResponse.json({ error: "The live session could not be recorded, so it was not started.", code: "live_session_row_refused", fallback }, { status: 503 })
  }
  const confirmed = await confirmAfterRow(liveSession.id)
  if (!confirmed.ok) return NextResponse.json({ error: confirmed.error, code: confirmed.code, fallback }, { status: 409 })
  await bindClaim(ensured.didAgentId, { live_session_id: liveSession.id })

  return NextResponse.json({
    didAgentId: ensured.didAgentId,
    clientKey: keyResult.clientKey,
    // The presenter FAMILY, so the browser knows what it may offer before it
    // connects. The live widget's microphone and sentiment are Expressive (V4)
    // only, and streamOptions are v2/v3 only — sending the client a capability
    // it cannot use is how a dead button gets shipped.
    presenterType: ensured.presenterType,
    sessionId: claimId,
    liveSessionId: liveSession.id,
    // Text-failover handle — present on SUCCESS too, so a later mid-session
    // drop (onConnectionStateChange Fail/Closed, onError) can still fall back
    // without a second round-trip.
    fallback,
  })
}
