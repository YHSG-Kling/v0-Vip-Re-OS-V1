// POST /api/chat/stream
//
// THE PRIVATE (AGENT) CHAT LANE — and only that lane.
//
// OWNER RULING (2026-09-01, verbatim): "chat/stream and send chat message is
// different." Wave 21 recorded that neither this route nor
// app/actions/ai-chat.ts:sendChatMessage is a superset of the other — this
// one streams (SSE, fair-use pre-flight, post-stream ai_suggestions) without
// persisting messages; the action persists and analyses without streaming.
// They are two capabilities, not duplicates: BOTH STAY. Do not re-open this
// as a §1.1 merge candidate.
//
// This route reads `conversations` / `messages` / `ai_suggestions`, which are
// the AUTHENTICATED agent-coaching tables written by app/actions/ai-chat.ts.
// The PUBLIC website-visitor lane is a different route on different tables:
// app/api/widget/message reads `chat_sessions` / `chat_messages` and carries its
// own credential (`chat_sessions.widget_session_token`, minted server-side by
// app/api/widget/session). Nothing public has ever pointed here, so this route
// is now authenticated outright rather than growing a second token system for a
// lane that already has one somewhere else.
//
// WHAT CHANGED AND WHY (task #178 called this an IDOR — it was two of them):
//
//   1. IDENTITY CAME FROM THE REQUEST BODY. The POST body carried `userId`, the
//      route resolved an agents.id from it and then checked the conversation
//      against THAT agent. That authorizes the session against the CLAIMED user,
//      never the caller against the session — anyone holding a conversation id
//      could pass the matching userId and stream another tenant's thread plus
//      the 50 messages of history the prompt embeds. `userId` is no longer an
//      input at all: the tenant comes from `getAgentContext()` (which also
//      carries the platform-staff act-as seam), and the conversation read is
//      anchored to it exactly as `getChatSession` in app/actions/ai-chat.ts is.
//
//   2. `contactId` WAS AN UNSCOPED READ OF ANY CONTACT. `select("*").eq("id",
//      contactId)` on a service client, with the name/status injected into the
//      system prompt and echoed back by the model — a cross-tenant contact-PII
//      read that needed no session id whatsoever. The read is now scoped by the
//      resolved brokerage, so a foreign contact id finds nothing.
//
// The service client is gone from every authorization read: those now run as the
// CALLER, so RLS is a real backstop instead of being bypassed (it also narrows an
// `agent` user to their own contacts for free, via agent_read_own_contacts). The
// only service-client use left is the post-stream suggestion insert, which runs
// after the response body has started and therefore outside the request's cookie
// context — the same reason app/api/widget/message and app/api/internal/ai-chat
// use a service client in their `onFinish`.
//
// NOTE on the tenant filters below: `conversations_tenant_select` is
// `(brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())`, so an
// UNSTAMPED conversation is readable by every tenant. The explicit
// `.eq("brokerage_id", …)` is what excludes it, and excluding is the right
// direction here — an untenanted conversation belongs to no one.

import { type NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { streamTextRouted, AIFairUseError } from "@/lib/ai/models"
import { isValidUUID } from "@/lib/validations"
import { checkThemFirstCompliance } from "@/app/actions/ai-chat"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

export async function POST(req: NextRequest) {
  try {
    const { sessionId, message, contactId } = await req.json()

    if (!sessionId || !message) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 })
    }
    if (!isValidUUID(sessionId)) {
      return NextResponse.json({ error: "Invalid session id" }, { status: 400 })
    }
    if (contactId && !isValidUUID(contactId)) {
      return NextResponse.json({ error: "Invalid contact id" }, { status: 400 })
    }

    // THE TENANT, FROM THE SESSION. Never from the body — see header.
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }

    const supabase = await createClient()

    // Verify the caller's own tenant owns this conversation. Scoped by the
    // resolved brokerage rather than by an agent id so a conversation shared
    // through message_access_control stays reachable — the same gate
    // getChatSession/sendChatMessage apply.
    const { data: session, error: sessionError } = await supabase
      .from("conversations")
      .select("id, brokerage_id, contact_id")
      .eq("id", sessionId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()

    // supabase-js RESOLVES a refused read, so a denial arrives as `data: null`
    // with an error rather than a throw. A refusal is not the same answer as
    // "no such conversation" — say so instead of laundering it into a 403.
    if (sessionError) {
      console.error("[v0] chat stream session lookup failed:", sessionError.message)
      return NextResponse.json({ error: "Could not verify session access" }, { status: 500 })
    }
    if (!session) {
      return NextResponse.json({ error: "Session not found or access denied" }, { status: 403 })
    }

    // Get conversation history. Already tenant-anchored: the conversation this
    // filters on was just proven to belong to the caller's brokerage, and the
    // read runs under the caller's own RLS.
    const { data: messages, error: messagesError } = await supabase
      .from("messages")
      .select("sender_type, body")
      .eq("conversation_id", sessionId)
      .order("created_at", { ascending: true })
      .limit(50)

    if (messagesError) {
      console.error("[v0] chat stream history read failed:", messagesError.message)
      return NextResponse.json({ error: "Could not load conversation history" }, { status: 500 })
    }

    // Build conversation context
    const conversationHistory = messages
      ?.map((msg) => {
        const role = msg.sender_type === "agent" ? "user" : "model"
        return `${role}: ${msg.body}`
      })
      .join("\n")

    // Get Them-First analysis.
    //
    // WAVE 155 (lane 155S2): READ THE SHAPE THE CHECK RETURNS. The prompt below read `complianceCheck.violations.join(…)`
    // and `.suggestions.join(…)`, but checkThemFirstCompliance (app/actions/ai-chat.ts → analyzeThemFirstLanguage) returns
    // { score, themFirstCount, agentFirstCount, feedback } — `violations` was undefined, `.join` threw, and EVERY request
    // answered 500 before the model was reached (the route was dead at runtime). The field that carries what to say is
    // `feedback`; the two counts are what was measured. Each is read defensively (the function is typed `any`): a value
    // that is absent is "unknown", never invented.
    const complianceRaw = (await checkThemFirstCompliance(message)) as {
      score?: unknown; themFirstCount?: unknown; agentFirstCount?: unknown; feedback?: unknown
    } | null
    const complianceCheck = {
      score: typeof complianceRaw?.score === "number" ? complianceRaw.score : null,
      themFirstCount: typeof complianceRaw?.themFirstCount === "number" ? complianceRaw.themFirstCount : null,
      agentFirstCount: typeof complianceRaw?.agentFirstCount === "number" ? complianceRaw.agentFirstCount : null,
      feedback: typeof complianceRaw?.feedback === "string" && complianceRaw.feedback.trim() ? complianceRaw.feedback.trim() : null,
    }

    // Get lead context if available.
    //
    // SCOPED BY THE RESOLVED TENANT, not by the caller-supplied id alone — a
    // foreign contact id finds nothing rather than being read and narrated into
    // the prompt. An explicit column list rather than `select("*")` for the same
    // reason: only what the prompt actually uses leaves the database.
    //
    // `intent` and `last_contact_date` were read here and DO NOT EXIST on
    // contacts (verified live) — `select("*")` made that undetectable, so the
    // prompt printed "Intent: unknown / Last interaction: never" for every lead
    // that had both. The real columns are intent_score and last_contacted_at.
    let leadContext = ""
    if (contactId) {
      const { data: contact, error: contactError } = await supabase
        .from("contacts")
        .select("first_name, last_name, status, intent_score, last_contacted_at")
        .eq("id", contactId)
        .eq("brokerage_id", ctx.brokerageId)
        .maybeSingle()

      if (contactError) {
        console.error("[v0] chat stream contact read failed:", contactError.message)
        return NextResponse.json({ error: "Could not load lead context" }, { status: 500 })
      }

      if (contact) {
        leadContext = `
Lead Context:
- Name: ${contact.first_name} ${contact.last_name}
- Status: ${contact.status || "unknown"}
- Intent score: ${contact.intent_score ?? "unknown"}
- Last interaction: ${contact.last_contacted_at || "never"}
`
      }
    }

    // Create AI prompt with Them-First compliance.
    //
    // DOCUMENTED REASON THIS DOES NOT CALL loadBrandVoicePrompt
    // (docs/ai-agent-surfaces-2026-09.md §3 "one brand-voice prompt cascade"):
    // this route drafts a Them-First-scored REPLY SUGGESTION for the agent to
    // review and send in their own voice — it never itself talks to a client
    // under a named persona the way the widget/portal/internal-copilot/D-ID
    // lanes do, so there is no assistant identity here to brand. The sibling
    // route this doc's "in-app agent copilot" row also names,
    // app/api/internal/ai-chat, DOES speak as a persona to staff and calls
    // loadBrandVoicePrompt.
    const systemPrompt = `You are a real estate AI assistant helping agents communicate with leads using the "Them-First" approach.

Them-First Rules:
1. Always focus on the client's needs, not the agent's commission
2. Be empathetic and consultative, not pushy
3. Ask questions to understand their situation
4. Provide value and education
5. Build trust through transparency

${leadContext}

Previous conversation:
${conversationHistory}

Agent's current message: ${message}

Them-First Score: ${complianceCheck.score ?? "unknown"}${complianceCheck.score === null ? "" : "%"}
Them-first phrases: ${complianceCheck.themFirstCount ?? "unknown"} · Agent-first phrases: ${complianceCheck.agentFirstCount ?? "unknown"}
Coaching note: ${complianceCheck.feedback ?? "None"}

Generate a response that helps the agent communicate more effectively while maintaining Them-First principles.`

    // Stream through the ONE routed streaming entry — streamTextRouted owns the
    // Data Guard scrub (the prompt carries contact PII + 50 messages of history),
    // the fair-use PRE-FLIGHT (refuse before the first byte), and the cost-ledger
    // write on finish. This route used to hand-roll the first two and skip the
    // ledger entirely. Identity is the session-resolved ctx — never the body.
    let result: Awaited<ReturnType<typeof streamTextRouted>>
    try {
      result = await ledgered(ctx, { action: "ai.agent_chat.stream", subject: { type: "conversation", id: sessionId }, riskClass: "LOW_RISK_WRITE", detail: { contact_id: contactId ?? null } }, async () => streamTextRouted({
        feature: "agent_chat_stream",
        prompt: systemPrompt,
        userId: ctx.userId,
        brokerageId: ctx.brokerageId,
        agentId: ctx.agentId,
      }))
    } catch (err) {
      if (err instanceof AIFairUseError) {
        return NextResponse.json({ error: err.message }, { status: 429 })
      }
      throw err
    }

    // The tenant anchor for the deferred write, captured here while the request
    // context still exists.
    const suggestionBrokerageId = ctx.brokerageId
    const suggestionAgentId = ctx.agentId

    // Create a readable stream for the response
    const encoder = new TextEncoder()
    const stream = new ReadableStream({
      async start(controller) {
        try {
          let fullResponse = ""

          for await (const chunk of result.textStream) {
            fullResponse += chunk

            // Send chunk to client
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({ text: chunk, done: false })}\n\n`))
          }

          // Save AI suggestion to database
          // ai_suggestions live columns: session_id, suggestion_type, suggestion_content,
          // confidence_score (no message_id/content/them_first_score columns — the
          // them-first score is still returned to the client in the SSE done event below).
          //
          // TENANT — the caller's own brokerage, resolved from the session above
          // and proven to own this conversation. It used to be read off
          // `session.brokerage_id` because "there is no authenticated caller
          // here"; there is one now, and it cannot be forged into another tenant.
          // The conversation read is `.eq("brokerage_id", …)`, so this is never
          // NULL and the row can no longer be written untenanted — which
          // mattered, because getChatSession reads suggestions back with
          // `.eq("brokerage_id", brokerageId)` and `NULL = <uuid>` is NULL, so
          // every unstamped suggestion was invisible in the chat UI that asked
          // for it. agent_id is stamped for the same reason: the
          // ai_suggestions_select policy has an `agent_id = current_user_agent_id()`
          // clause that an unstamped row can never satisfy.
          //
          // SERVICE CLIENT, deliberately: this runs after the response body has
          // started, outside the request's cookie context, so a session client
          // cannot authenticate here. The row's tenant is fixed above, not
          // derived from anything the stream can see.
          const service = createServiceClient()
          const { error: suggestionError } = await service.from("ai_suggestions").insert({
            brokerage_id: suggestionBrokerageId,
            agent_id: suggestionAgentId,
            session_id: sessionId,
            suggestion_type: "response",
            suggestion_content: fullResponse,
            confidence_score: 0.9,
          })
          // supabase-js RESOLVES a refused insert; unread, a lost suggestion is
          // indistinguishable from a stored one.
          if (suggestionError) {
            console.error("[v0] ai_suggestions insert failed:", suggestionError.message)
          }

          // Send completion signal
          controller.enqueue(
            encoder.encode(
              `data: ${JSON.stringify({ text: "", done: true, them_first_score: complianceCheck.score })}\n\n`,
            ),
          )
          controller.close()
        } catch (error) {
          console.error("[v0] Streaming error:", error)
          controller.error(error)
        }
      },
    })

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    })
  } catch (error) {
    console.error("[v0] Stream endpoint error:", error)
    return NextResponse.json({ error: "Failed to stream AI response" }, { status: 500 })
  }
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
