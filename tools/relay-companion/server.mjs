// tools/relay-companion/server.mjs
// ─────────────────────────────────────────────────────────────────────────────
// THE CONVERSATIONRELAY COMPANION — the one piece of the voice stack that
// cannot live on Vercel functions (a ConversationRelay session is a persistent
// WebSocket). It is deliberately BRAINLESS: no prompts, no credentials, no
// business logic — it moves text between Twilio's socket and the app's
// secret-gated /api/voice/relay/plan endpoint, where every gate (TCPA,
// opt-out, Fair Housing prompt rules, booking/prospect side-effects, human
// transfer) actually runs. Deploy anywhere that holds a socket (Fly, Railway,
// Render, a $5 VPS); then set on Vercel:
//   CONVERSATION_RELAY_WSS_URL = wss://<this host>/relay
//   RELAY_SHARED_SECRET        = <same value as this host's env>
// Unset those two and the app's serverless <Gather> lane answers instead —
// the transport is a switch, never a rewrite.
//
// WHO MAY DRIVE A SESSION: Twilio signs the WebSocket handshake with
// X-Twilio-Signature (Twilio ConversationRelay "Onboarding" → signature
// validation). This host holds NO Twilio auth token: it keeps the header, and
// when the "setup" frame names the account and call it asks the APP to verify
// (the app owns every account's token). Nothing is planned until the app says
// yes; any refusal closes the socket. No signature or no public URL → the
// handshake itself is refused.
//
// Env (this host): APP_URL, RELAY_SHARED_SECRET, PORT (default 8080),
//   RELAY_PUBLIC_URL = exactly the CONVERSATION_RELAY_WSS_URL set on the app
// Run: node server.mjs   (Node 20+, `npm i ws`)

import { createServer } from "node:http"
import { WebSocketServer } from "ws"

const APP_URL = (process.env.APP_URL ?? "").replace(/\/$/, "")
const SECRET = process.env.RELAY_SHARED_SECRET ?? ""
const PORT = Number(process.env.PORT ?? 8080)
if (!APP_URL || !SECRET) {
  console.error("APP_URL and RELAY_SHARED_SECRET are required")
  process.exit(1)
}

const PUBLIC_URL = (process.env.RELAY_PUBLIC_URL ?? "").trim()
if (!PUBLIC_URL) console.error("[relay-companion] RELAY_PUBLIC_URL is required — every connection will be refused until it is set")

const server = createServer((_, res) => { res.writeHead(200); res.end("relay-companion ok") })
const wss = new WebSocketServer({
  server,
  path: "/relay",
  // A first filter only: the header cannot be checked here (no token on this host) — the app checks it at "setup".
  verifyClient: ({ req }, done) => {
    const ok = !!PUBLIC_URL && !!req.headers["x-twilio-signature"]
    if (!ok) console.warn("[relay-companion] handshake refused: no X-Twilio-Signature (or no RELAY_PUBLIC_URL)")
    done(ok, 401)
  },
})

function askApp(body) {
  return fetch(`${APP_URL}/api/voice/relay/plan`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-relay-secret": SECRET },
    body: JSON.stringify(body),
  })
}

/** True only when the app positively verified this handshake for this call. */
async function verifyHandshake(signature, url, accountSid, callSid) {
  try {
    const res = await askApp({ verify: { signature, url, accountSid, callSid } })
    return res.ok && (await res.json())?.verified === true
  } catch (err) {
    console.error("[relay-companion] verification failed:", err?.message ?? err)
    return false
  }
}

wss.on("connection", (ws, req) => {
  const signature = String(req.headers["x-twilio-signature"])
  // The URL Twilio signed: the configured public URL plus this request's query (?call=<CallSid>).
  const query = (req.url ?? "").indexOf("?")
  const signedUrl = query < 0 ? PUBLIC_URL : PUBLIC_URL + req.url.slice(query)
  let verified = null // set by the first "setup"; every prompt waits on it
  // Per-session state: Twilio sends setup once, then a prompt per utterance.
  // Interrupt frames (caller barges in over TTS) are COUNTED and passed to
  // the plan endpoint so the brain paces down — shorter replies for fast talkers.
  // Only the CallSid is kept: the app reads the numbers (and so the tenant and
  // the person) from its own call ledger, never from this socket.
  let session = { callSid: "" }
  let interrupts = 0

  ws.on("message", async (raw) => {
    let frame
    try { frame = JSON.parse(raw.toString()) } catch { return }

    if (frame?.type === "setup") {
      // One socket is one call: a later setup frame cannot switch it.
      if (verified) return
      session = { callSid: String(frame.callSid ?? "") }
      verified = verifyHandshake(signature, signedUrl, String(frame.accountSid ?? ""), session.callSid).then((ok) => {
        if (!ok) { console.warn("[relay-companion] session refused by the app — closing"); ws.close(1008) }
        return ok
      })
      return
    }
    if (frame?.type === "interrupt") { interrupts += 1; return }
    // A key press (dtmf) is forwarded too: the app honours the spoken opt-out key (wave 160 LP1).
    const pressed = frame?.type === "dtmf"
    if ((!pressed && (frame?.type !== "prompt" || frame.last === false)) || !verified || !(await verified)) return

    try {
      const said = pressed ? { digit: String(frame.digit ?? "") } : { utterance: String(frame.voicePrompt ?? "") }
      const res = await askApp({ ...session, ...said, interrupts })
      if (!res.ok) {
        ws.send(JSON.stringify({ type: "text", token: "Sorry — could you say that once more?", last: true }))
        return
      }
      const plan = await res.json()
      if (plan.say) ws.send(JSON.stringify({ type: "text", token: String(plan.say).slice(0, 1000), last: true }))
      // On a server-side transfer Twilio re-points the call itself; ending the
      // session here just releases the socket cleanly.
      if (plan.endSession) ws.send(JSON.stringify({ type: "end" }))
    } catch (err) {
      console.error("[relay-companion] plan call failed:", err?.message ?? err)
      ws.send(JSON.stringify({ type: "text", token: "Sorry — could you say that once more?", last: true }))
    }
  })
})

server.listen(PORT, () => console.log(`relay-companion listening on :${PORT} (path /relay) → ${APP_URL}`))
