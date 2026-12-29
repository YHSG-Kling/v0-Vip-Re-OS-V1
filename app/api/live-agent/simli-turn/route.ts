/**
 * POST /api/live-agent/simli-turn
 *
 * THE SIMLI LEG'S BRAIN RELAY (wave 62). D-ID's Agents SDK calls
 * /api/did/custom-llm on OUR behalf on every conversational turn — that is
 * how the D-ID-mediated live avatar (portal/embed/site) gets its answers
 * from OUR brain (brand voice, FAQ, contact/transaction context, realism
 * directive; app/api/did/custom-llm/route.ts's own header). The Simli
 * fail-over leg has NO D-ID Agent in the loop to make that call for it — the
 * browser talks to Simli directly over LiveKit — so SOMETHING has to call
 * custom-llm on the Simli leg's behalf. That something is this route: a
 * thin, SAME-ORIGIN relay, never a second brain (§6 — buildSystemPrompt,
 * loadBrandVoicePrompt, the realism directive, escalation detection all stay
 * exactly where they are; nothing here re-implements any of them).
 *
 * WHY A RELAY AND NOT A DIRECT CLIENT CALL: /api/did/custom-llm authenticates
 * its caller with DID_CUSTOM_LLM_KEY, a SERVER secret meant for D-ID's own
 * backend to present — it must never reach the browser. This route holds
 * that secret server-side and presents it exactly the way D-ID's backend
 * does (HTTP Basic, key as username), so custom-llm's own auth path is
 * untouched and unweakened.
 *
 * TENANT NEVER FROM THE BODY (CLAUDE.md §4): the brokerage/contact this turn
 * is answered for is resolved OFF THE `live_agent_sessions` ROW BY liveSessionId
 * — the same row app/api/did/agents/session and app/api/embed/session opened
 * at mint, under the caller's already-verified tenant (portal auth gate /
 * embed public_id+origin gate). A body-supplied embedSessionId (needed only
 * for an ANONYMOUS visitor's pre-capture context — the row's own contact_id
 * is null then) is cross-checked against the row's brokerage_id before it is
 * ever used, so a forged id from a different tenant cannot borrow this
 * session's identity.
 */

import "server-only"
import { type NextRequest, NextResponse } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveOpenSimliSession, issueSimliSpeechTurn, preflightLiveAgentSpeech, terminateLiveAgentSession } from "@/lib/did/live-session-metering"
import { checkPublicRateLimit } from "@/lib/security/public-rate-limit"
import { withActionLedger, doorTrust } from "@/lib/kernel/action-ledger"
import { createHash, randomUUID } from "node:crypto"

export const runtime = "nodejs"

/**
 * BOUNDED TURNS (wave 159, lane 159M). Every turn buys a model reply (custom-llm → ai_tool_usage) and, in the browser's next
 * call, paid speech — and this door is reachable by anyone holding a live session id. Two ceilings, both read off the
 * SESSION ROW (never the body): one conversation (a person speaks about once every few seconds; 12 a minute is generous),
 * and one tenant across all its open live faces (a ceiling no single tenant's traffic can push past to drain the shared
 * model budget). HONESTY: lib/security/public-rate-limit.ts is a per-instance window — the real ceiling is the limit times
 * the warm instances; the per-tenant vendor budget (runPaidEgress) and the AI fair-use cap remain the hard stops.
 */
// Not exported: a route module may export only its handlers and Next's route config.
const SIMLI_TURN_LIMITS = Object.freeze({
  perSession: { limit: 12, windowMs: 60_000 },
  perTenant: { limit: 240, windowMs: 60_000 },
})

/**
 * WHO SPEAKS THE REPLY (wave 159, lane 159M). custom-llm books a reply's ElevenLabs characters as D-ID speaking through our
 * key (voice_tts_via_did) whenever the agent's voice is a clone — true on the D-ID leg. On THIS leg D-ID never speaks: the
 * browser sends the reply to /api/internal/voice-tts, whose paid door books the characters it actually synthesized. Without
 * this marker every Simli turn in a cloned voice was charged twice — once for speech that happened and once for a D-ID
 * speech that never did. The consent gate in custom-llm still runs; only the phantom booking is skipped.
 */
const SIMLI_SPEECH_LEG = "self_tts" as const

interface Body {
  liveSessionId?: string
  text?: string
  /** Only consulted when the session row has no contact_id yet (anonymous
   *  embed/site visitor, pre-capture) — verified against the row's own
   *  brokerage_id before use. */
  embedSessionId?: string
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as Body | null
  const liveSessionId = body?.liveSessionId
  const text = (body?.text ?? "").trim()
  if (!liveSessionId || !text) {
    return NextResponse.json({ error: "liveSessionId and text required" }, { status: 400 })
  }
  if (text.length > 2000) {
    return NextResponse.json({ error: "text too long (max 2000 chars)" }, { status: 400 })
  }

  const svc = createServiceClient()
  // THE ONE SESSION-ROW RESOLVER (lane 63B, §6) — open + heartbeat-fresh +
  // provider==='simli', shared with app/api/internal/voice-tts/route.ts's
  // anonymous TTS fail-over leg. Never a second copy of this check.
  const resolved = await resolveOpenSimliSession(svc, liveSessionId)
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status })
  }
  const session = resolved.session

  // ── Bounded per conversation and per tenant (SIMLI_TURN_LIMITS above) — keyed off the ROW, never the body ──────────────
  for (const [surface, key, opts] of [
    ["simli-turn-session", session.id, SIMLI_TURN_LIMITS.perSession],
    ["simli-turn-tenant", session.brokerageId, SIMLI_TURN_LIMITS.perTenant],
  ] as const) {
    const verdict = checkPublicRateLimit(surface, key, opts)
    if (!verdict.allowed) {
      return NextResponse.json(
        { error: "Too many messages at once — please wait a moment and try again.", retryAfterSeconds: verdict.retryAfterSeconds },
        { status: 429, headers: { "Retry-After": String(verdict.retryAfterSeconds) } },
      )
    }
  }

  // ── Resolve the SAME [[CTX:...]] marker custom-llm already parses ───────
  let marker: string
  if (session.contactId) {
    marker = `[[CTX:contactId=${session.contactId}]] `
  } else if (body?.embedSessionId) {
    const { data: embedSession } = await svc
      .from("embed_sessions")
      .select("id, brokerage_id")
      .eq("id", body.embedSessionId)
      .maybeSingle()
    if (!embedSession || embedSession.brokerage_id !== session.brokerageId) {
      return NextResponse.json({ error: "embedSessionId does not match this session's tenant" }, { status: 403 })
    }
    marker = `[[CTX:embedSessionId=${body.embedSessionId}]] `
  } else {
    // FAIL CLOSED (matches custom-llm's own #187 rule) — never served
    // uncapped with neither handle resolvable.
    return NextResponse.json({ error: "no contact/embed context resolvable for this session" }, { status: 409 })
  }

  const customLlmKey = process.env.DID_CUSTOM_LLM_KEY
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  if (!customLlmKey || !appUrl) {
    return NextResponse.json({ error: "custom-llm brain not configured" }, { status: 503 })
  }

  // ── Relay to the ONE brain, presenting D-ID's own auth shape ────────────
  let upstream: Response
  try {
    upstream = await fetch(`${appUrl}/api/did/custom-llm`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Basic ${Buffer.from(`${customLlmKey}:`).toString("base64")}`,
      },
      body: JSON.stringify({
        // R2C-02 (wave 159, 159F4): the marker is the SERVER's (off the session row); any marker the visitor typed is removed
        // from their words, so it can never join the leading run custom-llm reads.
        messages: [{ role: "user", content: `${marker}${text.replace(/\[\[CTX:[^\]]*\]\]/gi, " ").trim() || "(continue)"}` }],
        stream: true,
        // SIMLI_SPEECH_LEG above: the reply is spoken by our own TTS door, not by D-ID — never booked as D-ID speech.
        speech_leg: SIMLI_SPEECH_LEG,
      }),
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "brain call failed" }, { status: 502 })
  }

  if (!upstream.ok || !upstream.body) {
    const detail = await upstream.text().catch(() => "")
    // Z16 (wave 159 round Z, lane ZB): the brain refused this turn because the twin's face or voice grant was withdrawn, has ended
    // or no longer covers this use — and ENDED the session. That refusal will not change, so it reaches the browser as a TERMINAL
    // 403 (SimliFaceSession ends the face on it) instead of a 502 it would retry, and this Simli row is closed here as well (the
    // brain closes the rows it can name; this is the row this relay holds). Nothing is spoken: no turn is issued, and the voice
    // leg refuses a closed session (resolveOpenSimliSession).
    if (upstream.status === 403) {
      let refusal: { error?: unknown; refused?: unknown; terminated?: unknown } | null = null
      try { refusal = JSON.parse(detail) } catch { refusal = null }
      if (refusal?.terminated === true) {
        const closed = await terminateLiveAgentSession(session.id, { code: String(refusal.refused ?? "grant_withdrawn"), detail: "the brain refused the turn on a withdrawn or out-of-reach twin grant" }, svc)
          .catch((e) => ({ ok: false as const, terminated: false, error: String(e) }))
        if (!closed.ok) console.error(`[simli-turn] Z16 Simli session ${session.id} refused but NOT closed: ${closed.error}`)
        return NextResponse.json({ error: String(refusal.error ?? "This live conversation has ended."), refused: refusal.refused ?? null, terminated: true }, { status: 403 })
      }
    }
    return NextResponse.json({ error: detail || `brain call failed (HTTP ${upstream.status})` }, { status: 502 })
  }

  // ── Drain the OpenAI-format SSE stream into plain text ───────────────────
  // The Simli leg TTS's the whole reply in one ElevenLabs call (see
  // SimliFaceSession.tsx) rather than a per-token stream, so there is
  // nothing to gain from forwarding chunk-by-chunk to the browser here.
  const reader = upstream.body.getReader()
  const decoder = new TextDecoder()
  let full = ""
  let buf = ""
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true })
    const lines = buf.split("\n")
    buf = lines.pop() ?? ""
    for (const line of lines) {
      const trimmed = line.trim()
      if (!trimmed.startsWith("data:")) continue
      const payload = trimmed.slice(5).trim()
      if (payload === "[DONE]" || !payload) continue
      try {
        const parsed = JSON.parse(payload) as { choices?: Array<{ delta?: { content?: string } }> }
        const delta = parsed.choices?.[0]?.delta?.content
        if (typeof delta === "string") full += delta
      } catch {
        // A partial/malformed SSE line mid-buffer — ignore and continue;
        // the buffer carries the remainder to the next chunk.
      }
    }
  }

  // ── THE SPOKEN-TURN RECORD (wave 159, lane 159F4 — R2C-04): the reply is produced HERE, so this is where it becomes the one
  // text the voice leg may speak for this session (lib/did/live-session-metering.ts issueSimliSpeechTurn). /api/internal/voice-tts
  // speaks only a text whose sha256 matches this record, once. A record that cannot be written leaves the reply as text only.
  // Issuing the turn AUTHORIZES one paid synthesis, so it is decided and evidenced (LAW 4 / LAW 5), with the same rule and the same
  // receipt the sibling brain route (app/api/did/custom-llm) uses for a live reply's speech: the tenant's vendor budget
  // (preflightLiveAgentSpeech → checkVendorBudget) and one agent_action_ledger row (withActionLedger). Over budget → the reply is
  // returned as text only and nothing is issued.
  const reply = full.trim()
  let speechTurnId: string | null = null
  let voicePaused = false
  if (reply) {
    const budget = await preflightLiveAgentSpeech(session.brokerageId)
    if (!budget.allowed) {
      voicePaused = true
    } else {
      const issued = await withActionLedger<Awaited<ReturnType<typeof issueSimliSpeechTurn>>>(
        {
          brokerageId: session.brokerageId,
          action: "voice.live_agent.speech_turn_issued",
          // ORIGIN TRUST (wave156-m §I): anyone holding a live session id reaches this door, so the turn is the visitor's input,
          // never verified first-party — the same class the sibling embed session doors state.
          actor: { type: "system" }, ...doorTrust("anonymous_public_request"),
          subject: { type: "live_agent_turn", id: null, ref: session.id },
          idempotencyKey: `simli-speech-turn:${session.id}:${randomUUID()}`,
          systemSource: "simli_live_agent",
          detail: { reply_sha256: createHash("sha256").update(reply, "utf8").digest("hex"), reply_chars: reply.length },
        },
        () => issueSimliSpeechTurn(svc, session.id, reply),
        {
          settle: (r) => (r.ok ? { status: "executed", outcome: "speech_turn_issued", providerRef: r.turnId } : { status: "failed", outcome: "speech_turn_not_issued", error: r.error }),
          replay: () => ({ ok: false, error: "an identical turn was already issued" }),
        },
        { client: svc },
      )
      if (issued.ok) speechTurnId = issued.turnId
      else console.warn("[simli-turn] spoken-turn record not written — reply returned as text only:", issued.error)
    }
  }
  return NextResponse.json({ reply, speechTurnId, ...(voicePaused ? { voicePaused: true } : {}) })
}
