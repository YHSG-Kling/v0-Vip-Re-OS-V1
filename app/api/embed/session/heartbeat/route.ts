/**
 * POST /api/embed/session/heartbeat
 *
 * Public, anon-friendly sibling of
 * app/api/did/agents/session/heartbeat/route.ts. The embed widget's own
 * proof-of-life beacon while its D-ID Agents session is open — without this
 * an abandoned/crashed embed tab stays `status='active'` in
 * `live_agent_sessions` forever instead of being closed and billed by the
 * cron sweeper after 10 minutes of silence.
 *
 * Same trust shape as /api/embed/session/end: the row is looked up by id
 * inside heartbeatLiveAgentSession, scoped by its own status/id — no tenant
 * is trusted from this body at all, there is nothing here for a caller to
 * name.
 */

import "server-only"
import { type NextRequest, NextResponse } from "next/server"
import { heartbeatLiveAgentSession } from "@/lib/did/live-session-metering"
import { createServiceClient } from "@/lib/supabase/service"
import { decidePublicDoor, callerIpFrom } from "@/lib/security/public-rate-limit"

export const runtime = "nodejs"

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null) as { liveSessionId?: string; probe?: boolean } | null
  const liveSessionId = body?.liveSessionId
  if (!liveSessionId) return NextResponse.json({ error: "liveSessionId required" }, { status: 400 })
  // Z16 (wave 159 Dec 23, lane MD): the row the door read, kept so an ENDED session (a withdrawn face or voice, the sweeper, an
  // explicit end) is told apart from a rate-limited or unknown one — only a row that exists and is no longer active is answered
  // as ended (lib/did/context-markers.ts liveSessionEndedSignal), and the widget stops its player.
  type SeenRow = { status: string | null; metadata: Record<string, unknown> | null }
  // (`as`, not an annotation: the row is written inside the door's optIn callback, so the initial null must not narrow it.)
  let seen = null as SeenRow | null
  // WAVE 155 (lane 155R18 — G10): the DECISION before the stamp — the per-IP cap, then the ACTIVE session row the tenant's
  // widget minted (the sealed credential the visitor holds). A heartbeat every ~30 s per tab fits well under the cap.
  const door = await decidePublicDoor({
    surface: "embed-session-heartbeat", callerKey: callerIpFrom(request.headers), cap: { limit: 240, windowMs: 60_000 },
    optIn: async () => {
      const { data: row, error } = await createServiceClient().from("live_agent_sessions").select("brokerage_id, status, metadata").eq("id", liveSessionId).maybeSingle()
      const r = row as { brokerage_id: string | null; status: string | null; metadata: Record<string, unknown> | null } | null
      if (!error && r?.brokerage_id) seen = { status: r.status, metadata: r.metadata ?? null }
      if (error || !r?.brokerage_id || r.status !== "active") return null
      return { brokerageId: r.brokerage_id, basis: "live_agent_sessions row (active, minted by the tenant's widget)" }
    },
  })
  if (!door.allowed && door.reason === "not_opted_in" && seen && seen.status !== "active") {
    const { liveSessionEndedSignal } = await import("@/lib/did/context-markers")
    const ended: SeenRow = seen
    return NextResponse.json({ ok: true, ...liveSessionEndedSignal(typeof ended.metadata?.terminated_reason === "string" ? ended.metadata.terminated_reason : null) })
  }
  if (!door.allowed || !door.brokerageId) return NextResponse.json({ ok: true })
  // A STATUS PROBE (the widget's watchLiveSession) asks only whether the session still stands: nothing is stamped or receipted.
  if (body?.probe === true) return NextResponse.json({ ok: true })
  // LAW 5 (wave 155, lane 155R23): ONE receipt per heartbeat — FINANCIAL (each stamp extends the heartbeat-derived duration the
  // sweeper bills). Tenant = the one the door PROVED (the session row's brokerage — never the body), actor `system` (an
  // anonymous visitor's beacon), subject the session row. No key: each heartbeat is a new proof of life.
  const { withActionLedger, doorTrust } = await import("@/lib/kernel/action-ledger")
  const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(liveSessionId)
  await withActionLedger<{ stamped: boolean }>({
    brokerageId: door.brokerageId, action: "billing.live_agent_session.heartbeat", actor: { type: "system", userId: null }, ...doorTrust("anonymous_public_request"),
    subject: isUuid ? { type: "live_agent_session", id: liveSessionId } : { type: "live_agent_session", ref: liveSessionId },
    riskClass: "FINANCIAL", reasonCode: "CONVERSATION_RESPONSE", reasonDetail: "embed widget proof of life (visitor beacon)", channel: "web", systemSource: "embed_widget",
    detail: { door: door.basis },
  }, async () => { await heartbeatLiveAgentSession(liveSessionId); return { stamped: true as const } }, {
    settle: () => ({ status: "executed", outcome: "heartbeat_stamped" }),
    // A refused claim means the heartbeat was NOT stamped (a FINANCIAL act with no evidence does not run) — the session is not
    // extended and not billed for this beat; said in the log, never answered as stamped.
    replay: (claim) => { if (claim.kind === "refused") console.error("[embed/heartbeat] heartbeat not stamped — its receipt was refused:", claim.error); return { stamped: false } },
  })
  return NextResponse.json({ ok: true })
}
