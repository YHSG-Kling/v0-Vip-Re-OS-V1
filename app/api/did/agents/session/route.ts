/**
 * /api/did/agents/session
 *
 * Issues a short-lived D-ID Agents `client_key` for the browser SDK to
 * connect to a real-time conversational avatar session.
 *
 * Flow:
 *   1. Auth gate: caller must be a contact with portal access OR an
 *      agent/admin previewing the portal (matches /portal layout rules).
 *   2. Resolve the assigned real-estate-agent for this contact and load
 *      their voice profile (presenter_id, voice clone id).
 *   3. ensureDIDAgent — idempotently creates / fetches the D-ID Agent for
 *      this real-estate-agent. One Agent per agent_user, reused across
 *      every contact's portal.
 *   4. issueClientKey — returns the origin-locked, short-lived key that
 *      the @d-id/client-sdk uses to connect.
 *
 * Returns:
 *   { didAgentId, clientKey }
 *
 * No PATCH/DELETE handlers — the SDK manages the WebRTC lifecycle on its
 * own once it has the client_key. The legacy talks/streams + clips/streams
 * routes can be deleted once the widget is migrated (Commit 5).
 */

import "server-only"
import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { ensureDIDAgent, issueClientKey } from "@/lib/did/agents"
import { checkUsageCap } from "@/lib/usage/check-cap"
import { logMediaUsage } from "@/lib/usage/log-media-usage"
import { startLiveAgentSession, recordLiveAgentInitFailure, terminateLiveAgentSession } from "@/lib/did/live-session-metering"
import { resolveFaceRenderProvider, simliFaceRenderAdapter } from "@/lib/live-agent/face-render"
import { openSimliFailover } from "@/lib/live-agent/face-render"

export const runtime = "nodejs"

// recordLiveAgentInitFailure MERGED onto lib/did/live-session-metering.ts (one helper for both session doors, routed through lib/errors/collect-error.ts) — wave 60.

export async function POST(request: NextRequest) {
  const supabase = await createClient()

  // ── Auth gate (matches portal layout's access rules) ─────────────────────
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const body = await request.json().catch(() => null) as { contactId?: string } | null
  const contactId = body?.contactId
  if (!contactId) {
    return NextResponse.json({ error: "contactId required" }, { status: 400 })
  }

  // ── Verify caller has access to this contact's portal ────────────────────
  const { data: contact } = await supabase
    .from("contacts")
    .select("id, agent_id, brokerage_id, email")
    .eq("id", contactId)
    .maybeSingle()

  if (!contact) return NextResponse.json({ error: "Contact not found" }, { status: 404 })

  let hasAccess = user.email?.toLowerCase() === contact.email?.toLowerCase()

  if (!hasAccess && contact.agent_id) {
    const { data: ag } = await supabase
      .from("agents")
      .select("id")
      .eq("user_id", user.id)
      .eq("id", contact.agent_id)
      .maybeSingle()
    if (ag) hasAccess = true
  }

  if (!hasAccess) {
    const { data: ur } = await supabase
      .from("users")
      .select("user_type, brokerage_id")
      .eq("id", user.id)
      .maybeSingle()
    // SCOPE LADDER (staff roster): 'superadmin' removed — dead as users.user_type
    // (0 live rows); broker_owner added — storable same-tenant seat that owns the brokerage.
    const STAFF_TYPES = ["agent", "team_lead", "tc", "admin", "broker", "broker_owner"]
    if (
      ur?.brokerage_id === contact.brokerage_id &&
      STAFF_TYPES.includes(ur?.user_type ?? "")
    ) {
      hasAccess = true
    }
  }

  if (!hasAccess) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 })
  }

  // ── Resolve assigned agent's voice profile ───────────────────────────────
  if (!contact.agent_id) {
    return NextResponse.json({ error: "No agent assigned to this contact" }, { status: 409 })
  }

  const { data: agentRow } = await supabase
    .from("agents")
    .select("id, voice_id, users(first_name, last_name, email, phone)")
    .eq("id", contact.agent_id)
    .maybeSingle()

  if (!agentRow) {
    return NextResponse.json({ error: "Assigned agent not found" }, { status: 404 })
  }

  // Twin Studio: prefer the agent's default twin (look + voice + personality
  // bundled). Fall back to agent_voice_profiles for agents who haven't migrated
  // to the per-twin model yet.
  const { data: defaultTwin } = await supabase
    .from("agent_avatar_assets")
    .select("id, did_avatar_id, voice_id, personality, greeting, greeting_sentiment, status, approval_status")
    .eq("agent_id", agentRow.id)
    .eq("is_default", true)
    .maybeSingle()

  let twinId: string | undefined
  let presenterId: string | null = null
  let voiceId: string | null = null
  let personality: string | null = null
  let greeting: string | null = null
  let greetingSentiment: string | null = null

  if (defaultTwin) {
    if (defaultTwin.status !== "ready") {
      return NextResponse.json(
        { error: "Your agent's twin is still processing — try again in a minute" },
        { status: 409 },
      )
    }
    if (defaultTwin.approval_status !== "approved") {
      return NextResponse.json(
        { error: "Your agent's twin is awaiting brokerage approval" },
        { status: 409 },
      )
    }
    twinId = defaultTwin.id
    presenterId = defaultTwin.did_avatar_id
    voiceId = defaultTwin.voice_id
    personality = defaultTwin.personality
    greeting = defaultTwin.greeting ?? null
    greetingSentiment = defaultTwin.greeting_sentiment ?? null
  } else {
    const { data: voiceProfile } = await supabase
      .from("agent_voice_profiles")
      .select("did_avatar_id, elevenlabs_voice_id")
      .eq("agent_id", agentRow.id)
      .maybeSingle()
    presenterId = voiceProfile?.did_avatar_id ?? null
    voiceId = voiceProfile?.elevenlabs_voice_id ?? agentRow.voice_id ?? null
  }

  if (!presenterId) {
    return NextResponse.json(
      { error: "Agent has no twin configured yet" },
      { status: 409 },
    )
  }

  // ── Usage cap — hard-block live avatar sessions when brokerage is over ───
  // Sessions are the cheap pre-flight check; LIVE-mode minute consumption is
  // metered by /api/did/agents/session/end (widget beacons elapsed live
  // seconds on teardown — D-ID's Agents SDK has no server-side end webhook).
  // The sessions cap stays as the abuse hard-cap floor.
  const cap = await checkUsageCap({
    brokerageId: contact.brokerage_id!,
    metric: "live_avatar_sessions",
    addQuantity: 1,
  })
  if (!cap.allowed) {
    return NextResponse.json(
      { error: cap.message ?? "Usage limit reached", capExceeded: true },
      { status: 429 },
    )
  }

  // ── The twin's voice may speak? (wave 157, lane 157G round 2) ────────────
  // A cloned voice needs its owner's recorded, un-withdrawn consent (and must be this tenant's) — the same rule as every
  // render (lib/did/speech-route.ts). Refused BEFORE the D-ID agent is created or a client key minted; every later turn is
  // re-checked by /api/did/custom-llm, so a withdrawal also silences a session already open.
  const { decideLiveAgentSpeech } = await import("@/lib/did/speech-route")
  const { createServiceClient } = await import("@/lib/supabase/service")
  // The face the session will show is asked too (PR #52 review, 2026-12-12): a withdrawn or ended face grant refuses here,
  // whichever voice the twin speaks in — in-app, a face with no grant rows keeps the pre-ledger GRANT rule, once its owner's
  // on-camera consent stands (owner ruling 28 — no face animates without it; resolveLikenessOwnership asks both).
  // ONE question, asked twice (lane MD2, P0-2): here, before anything is paid for, and again once the session row exists.
  // `simli` (lane MD2d, P1-1): the Simli fail-over shows a face made from the agent's photo, so its re-check also requires the
  // agent's on-camera consent to stand (decideLiveAgentSpeech requireOnCameraConsent) — the grant alone never read it.
  const askGrant = (o: { simli?: boolean } = {}) => decideLiveAgentSpeech(createServiceClient(), { agentId: agentRow.id, tenantId: contact.brokerage_id!, voiceId: voiceId ?? null, likenessId: presenterId, ...(o.simli ? { requireOnCameraConsent: true } : {}) })
  {
    const speech = await askGrant()
    if (!speech.ok) return NextResponse.json({ error: speech.tenantMessage, refused: speech.code }, { status: 409 })
  }
  // WAVE 159 Dec 23 round B (lane MD2, P0-2) — A WITHDRAWAL DURING THE MINT. The withdrawal ends every open session it can see
  // (lib/did/live-session-metering.ts tearDownLikenessSessions); a session still being minted had no row yet, so it was not
  // seen, and its key went out showing a face its owner had just withdrawn. Once the row is written the grant is asked AGAIN:
  // a refusal (or a check that could not run) ENDS that row with the reason, and no key leaves this door. Either the row
  // exists when the withdrawal reads (it is ended there) or the withdrawal landed first (it is refused here).
  const confirmAfterRow = async (liveSessionId: string, o: { simli?: boolean } = {}): Promise<{ ok: true } | { ok: false; error: string; refused: string }> => {
    const again = await askGrant(o).catch((e: unknown) => ({ ok: false as const, code: "voice_consent_unverifiable", tenantMessage: e instanceof Error ? e.message : String(e) }))
    if (again.ok) return { ok: true }
    const closed = await terminateLiveAgentSession(liveSessionId, { code: "grant_withdrawn_during_mint", detail: again.tenantMessage }).catch((e: unknown) => ({ ok: false as const, error: String(e) }))
    if (!closed.ok) console.error(`[did/agents/session] live session ${liveSessionId} could not be ended after the grant refused:`, (closed as { error?: string }).error)
    return { ok: false, error: again.tenantMessage, refused: again.code }
  }

  // ── Ensure D-ID Agent exists for this twin ───────────────────────────────
  // WALL-CLOCK + OUTCOME (wave 60, §3.2 "instrument the turn — log D-ID
  // session init success/failure … so the provider decision can be
  // measured"). initStartedAt spans ensureDIDAgent + issueClientKey — the two
  // calls that decide whether a visitor ever sees a live avatar at all.
  // ── THE SIMLI FAIL-OVER (wave 62; wave 159 — lib/live-agent/face-render.ts openSimliFailover) ─────────────────────────
  // Reached ONLY from the two D-ID failure branches below, never the success path. A Simli refusal returns null and the
  // caller's EXISTING 502 stands (the text-chat fail-over every portal already handles) — never a third dead end. The
  // D-ID failure was already recorded once (recordLiveAgentInitFailure); a second row for the Simli leg would double-count
  // one visitor's one failed attempt at a live face.
  const agentDisplayName = [(agentRow.users as any)?.first_name, (agentRow.users as any)?.last_name].filter(Boolean).join(" ") || "Agent"
  const trySimli = async (providerOrder: Awaited<ReturnType<typeof resolveFaceRenderProvider>>, didFailedAt: "agent" | "client_key") => {
    const simliResult = await openSimliFailover(simliFaceRenderAdapter, {
      providerOrder, brokerageId: contact.brokerage_id!, agentId: agentRow.id, contactId, surface: "portal",
      twinId: twinId ?? null, agentName: agentDisplayName, didFailedAt, feature: "portal_widget",
    }, { startLiveAgentSession: (p) => startLiveAgentSession(p), logMediaUsage, confirmAfterRow: (id) => confirmAfterRow(id, { simli: true }) })
    if (!simliResult.ok) {
      // A grant withdrawn while the backup was minted is a REFUSAL, never "fall back to text with the face": 409, no token.
      if (simliResult.reason === "withdrawn_during_mint") return NextResponse.json({ error: simliResult.error, refused: "withdrawn_during_mint" }, { status: 409 })
      if (simliResult.reason !== "not_in_provider_order") console.warn("[did/agents/session] Simli fail-over also refused:", simliResult.error)
      return null
    }
    return NextResponse.json({
      provider: "simli" as const,
      sessionToken: simliResult.sessionToken,
      faceId: simliResult.faceId,
      liveSessionId: simliResult.liveSessionId,
      softWarning: cap.soft_warning ? cap.message : undefined,
    })
  }

  const initStartedAt = Date.now()
  const ensured = await ensureDIDAgent({
    agentId: agentRow.id,
    twinId,
    presenterId,
    elevenLabsVoiceId: voiceId,
    personality,
    greeting,
    agentName: [(agentRow.users as any)?.first_name, (agentRow.users as any)?.last_name].filter(Boolean).join(" ") || "Agent",
  })

  if (!ensured.ok) {
    void recordLiveAgentInitFailure({
      brokerageId: contact.brokerage_id!, surface: "portal",
      reason: ensured.error, latencyMs: Date.now() - initStartedAt,
    })

    // ── FACE-RENDER FAIL-OVER (wave 62): D-ID → Simli → text ───────────────
    // Owner ruling 2026-09-14: "building Simli as a backup makes more sense
    // than HeyGen." Only reached when D-ID's init genuinely failed above —
    // never a second, competing path on the success branch. A Simli refusal
    // (not configured / no consent / no twin image / provider error) falls
    // straight through to the EXISTING 502 below, which is exactly the
    // pre-wave-62 behavior the text-chat fail-over (PortalAIAssistant
    // openSignal) already handles — never a THIRD, dead-end error shape.
    // Wave 159 (159M): the same fail-over door also runs when issueClientKey fails below — see lib/live-agent/face-render.ts
    // openSimliFailover for why the client-key step is where a D-ID outage actually lands for a returning agent.
    const providerOrder = await resolveFaceRenderProvider({ brokerageId: contact.brokerage_id! })
    const simli = await trySimli(providerOrder, "agent")
    if (simli) return simli
    return NextResponse.json({ error: ensured.error }, { status: 502 })
  }
  // Realism scan on the greeting is ADVISORY (CLAUDE.md §5 — warnings pass
  // through, never a silent block) — logged for whoever reads the deploy
  // console rather than blocking a live session over a redraftable line.
  if (ensured.realismWarnings?.length) {
    console.warn(`[did/agents/session] AI-tell findings on twin ${twinId ?? agentRow.id} greeting:`, ensured.realismWarnings)
  }

  // ── Issue client key locked to our portal origin ─────────────────────────
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!appUrl) {
    return NextResponse.json(
      { error: "NEXT_PUBLIC_APP_URL not configured" },
      { status: 503 },
    )
  }

  // The browser SDK loads from the portal origin. Allow a comma-separated
  // override for staging / preview deploys via DID_ALLOWED_ORIGINS.
  const extraOrigins = (process.env.DID_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
  const allowedOrigins = Array.from(new Set([appUrl, ...extraOrigins]))

  const keyResult = await issueClientKey({
    didAgentId: ensured.didAgentId,
    allowedOrigins,
  })

  if (!keyResult.ok) {
    void recordLiveAgentInitFailure({
      brokerageId: contact.brokerage_id!, surface: "portal",
      reason: keyResult.error, latencyMs: Date.now() - initStartedAt,
    })
    const simli = await trySimli(await resolveFaceRenderProvider({ brokerageId: contact.brokerage_id! }), "client_key")
    if (simli) return simli
    return NextResponse.json({ error: keyResult.error }, { status: 502 })
  }

  // ── Log the session start ────────────────────────────────────────────────
  // Per-session counter (abuse hard-cap). Minute-level consumption lands via
  // /api/did/agents/session/end as live_avatar_minutes + the vendor ledger
  // (lib/did/live-session-metering.ts).
  logMediaUsage({
    brokerageId: contact.brokerage_id!,
    metric: "live_avatar_sessions",
    quantity: 1,
    agentId: agentRow.id,
    contactId,
    sessionRef: ensured.didAgentId,
    feature: "portal_widget",
    metadata: { init_success: true, init_latency_ms: Date.now() - initStartedAt },
  }).catch(() => {})

  // THE METERING ROW (m624) — opened here so the heartbeat/end/sweeper trio has
  // something to close. SUPERSEDED (lane MD2, P0-2): "a failure to open it must
  // never break the live session (metering is observability)" no longer holds —
  // the row is also how a withdrawal finds and ends the session, so no row, no key.
  const liveSession = await startLiveAgentSession({
    brokerageId: contact.brokerage_id!,
    agentId: agentRow.id,
    contactId,
    surface: "portal",
    didAgentId: ensured.didAgentId,
    // Z16 (wave 159 Dec 23, lane MD): whose likeness this session shows — a withdrawal ends exactly these sessions.
    likenessId: presenterId, twinId: twinId ?? null, voiceId,
  }).catch((e) => { console.warn("[did/agents/session] live_agent_sessions insert threw", e); return { ok: false as const, error: String(e) } })
  // NO KEY WITHOUT A ROW (lane MD2, P0-2): a session with no row is one no withdrawal can find and end, so the key it would carry
  // is withheld. The key was minted with the D-ID agent's origin lock and lapses unused.
  if (!liveSession.ok) {
    return NextResponse.json({ error: "The live session could not be recorded, so it was not started. Please try again in a moment.", refused: "live_session_row_refused" }, { status: 503 })
  }
  const confirmed = await confirmAfterRow(liveSession.id)
  if (!confirmed.ok) return NextResponse.json({ error: confirmed.error, refused: confirmed.refused }, { status: 409 })

  return NextResponse.json({
    didAgentId: ensured.didAgentId,
    clientKey: keyResult.clientKey,
    liveSessionId: liveSession.id,
    // The presenter FAMILY, so the browser knows what it may offer before it
    // connects. The live widget's microphone and sentiment are Expressive (V4)
    // only, and streamOptions are v2/v3 only — sending the client a capability
    // it cannot use is how a dead button gets shipped.
    presenterType: ensured.presenterType,
    // The agent's OWN opening line, or null. Null is the common case and it is
    // not a gap: an avatar that waits to be spoken to is better than one
    // reciting a sentence its owner never wrote.
    greeting,
    greetingSentiment,
    softWarning: cap.soft_warning ? cap.message : undefined,
  })
}
