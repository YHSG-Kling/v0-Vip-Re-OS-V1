"use server"

/**
 * AI CHAT — conversations + messages (the inbox model).
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * THE OLD SCHEMA-DRIFT WARNING THAT USED TO HEAD THIS FILE WAS STALE, AND IT
 * WAS THE DANGEROUS KIND OF STALE. It claimed this file wrote model #2's column
 * names into model #1's tables, that "every write fails silently at runtime",
 * and that the file "has no functional callers" — an invitation to delete it.
 *
 * Re-verified against the live database: public.messages carries sender_type,
 * sender_id, body, them_first_analysis, compliance_flagged, compliance_issues,
 * metadata and type. Every column this file writes EXISTS. A later migration
 * closed the drift and nobody updated the warning.
 *
 * ONE REAL DEFECT SURVIVED, and it was not the one the warning described:
 * messages.compliance_issues is character varying[] (udt _varchar), while
 * checkMessageCompliance returns an array of OBJECTS. Writing the objects
 * straight in fails with 42804 — verified live. The structured detail now goes
 * to metadata (jsonb, where it belongs) and the column gets the human-readable
 * labels it is typed for.
 *
 * The two conversation models are still real and still distinct:
 * ─────────────────────────────────────────────────────────────────────────────
 *
 * The platform has two distinct conversation models:
 *
 *   1. messages + conversations  — email/SMS inbox conversations with
 *      external contacts (see app/actions/ai-communication-hub.ts).
 *      conversations cols: id, contact_id, agent_id, type, status,
 *      message_count, last_message_at, unread_count, sentiment,
 *      urgency_score, brokerage_id, intent_primary, ...
 *      messages cols: id, conversation_id, contact_id, agent_id, type,
 *      direction, subject, body, status, attachment_urls, ...
 *
 *   2. chat_sessions + chat_messages — in-app AI agent chat sessions.
 *      chat_sessions cols: id, lead_id, contact_id, session_type,
 *      metadata, brokerage_id, agent_id, source,
 *      widget_session_token, visitor_fingerprint, capture_state, status
 *      chat_messages cols: id, session_id, role, content, metadata,
 *      created_at
 *
 * This file deliberately targets model #1 — an agent talking WITH a contact,
 * which is an inbox conversation. Model #2 (chat_sessions/chat_messages) is the
 * widget/visitor rail and is not what these functions are for. Both are real;
 * neither replaces the other.
 *
 * Every table read here was verified to exist: ai_suggestions, chat_templates,
 * agent_chat_preferences, message_access_control, prohibited_phrases.
 *
 * TABLE FACTS THAT BIT, all confirmed against the live database:
 *   · agent_chat_preferences has UNIQUE (agent_id). An upsert with no conflict
 *     target defaults to the primary key, a fresh uuid is generated, and the
 *     SECOND save raises 23505 — an agent could set preferences exactly once.
 *   · message_access_control has UNIQUE (conversation_id, user_id) and the same
 *     upsert bug, plus NO foreign key to users — so a PostgREST `users(...)`
 *     embed cannot resolve and the read throws.
 *   · messages.compliance_issues is character varying[], not jsonb.
 */

import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
// Imported from the defining modules, not the barrel (wave 144, lane 144Z — test:proxy-graph-budget: the barrel pulls every
// sibling module into app/crm/page.tsx's graph; the same symbols, nothing else).
import { requirePermission } from "@/lib/security/rbac"
import { revalidatePath } from "next/cache"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { isValidUUID } from "@/lib/validations"
import { getAgentContext } from "@/lib/identity"
import { scanForProhibitedPhrases } from "@/lib/application/compliance-monitoring"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

/** WAVE 155 (lane 155R12): ONE action-ledger receipt per user-initiated write, through the one helper (lib/kernel/action-ledger.ts
 *  ledgerSessionAction) with NO key — recording only, so a second save runs again and leaves a second receipt. Tenant and actor are
 *  the SESSION's (each caller resolves them). The helper answers `{ success, error }` WITHOUT running only when it refused the
 *  claim; callers here read their own result shape, so only that refusal maps through `refused` — a run's value is returned as is.
 *  A caller with NO tenant (platform staff) has no valid receipt row: never invented (CLAUDE.md §4) — it runs exactly as before. */
async function withReceipt<T, R>(rc: { brokerageId: string | null; userId: string; agentId?: string | null; action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> }, run: () => Promise<T>, refused: (error: string) => R): Promise<T | R> {
  if (!rc.brokerageId) return run()
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const out = await ledgerSessionAction({ brokerageId: rc.brokerageId, action: rc.action, actor: { type: "user", userId: rc.userId, agentId: rc.agentId ?? null }, subject: rc.subject, riskClass: rc.riskClass, reasonCode: "HUMAN_REQUESTED", detail: rc.detail ?? null }, () => { ran = true; return run() })
  return ran ? out as T : refused((out as { error?: string }).error ?? "The action was not recorded, so it did not run.")
}
import {
  resolveReplyStyle,
  isReplyModel,
  isReplyTone,
  DEFAULT_REPLY_MODEL,
  DEFAULT_REPLY_TONE,
  type ReplyModel,
  type ReplyTone,
} from "@/lib/ai/reply-style"

/**
 * Flatten structured compliance issues to the varchar[] the column holds.
 * PURE — the structured form is kept alongside in metadata, so nothing is lost.
 */
function complianceIssueLabels(issues: unknown): string[] {
  if (!Array.isArray(issues)) return []
  return issues.map((i: any) =>
    typeof i === "string"
      ? i
      : [i?.type, i?.phrase].filter(Boolean).join(": ") || JSON.stringify(i),
  )
}

// =====================================================
// CHAT SESSION MANAGEMENT
// =====================================================

/**
 * Resolve the caller to the agents.id that conversations.agent_id demands.
 *
 * conversations.agent_id is NOT NULL and FKs agents(id) (verified live:
 * conversations_agent_id_fkey). A users.id here is REJECTED by the foreign key,
 * and `?? userId` — the substitution this repo keeps finding — would turn a
 * loud rejection into a wrong-row write. getAgentContext only looks the agents
 * row up when user_type is literally 'agent', so a broker or admin who DOES
 * have an agents row would otherwise be told they have no agent profile; the
 * canonical resolver covers that case.
 */
async function callerAgentIdentity(): Promise<
  | { ok: true; agentId: string; brokerageId: string; userId: string }
  | { ok: false; error: string }
> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated) return { ok: false, error: "Not signed in" }
  if (!ctx.brokerageId) return { ok: false, error: "No brokerage is attached to this account" }

  let agentId = ctx.agentId
  if (!agentId) {
    const { resolveUserIdToAgentRecord } = await import("@/lib/kernel/agent-identity-resolver")
    agentId = await resolveUserIdToAgentRecord(ctx.userId, ctx.brokerageId)
  }
  if (!agentId) {
    return {
      ok: false,
      error: "No agent profile is linked to this account yet — finish account setup to use AI chat.",
    }
  }
  return { ok: true, agentId, brokerageId: ctx.brokerageId, userId: ctx.userId }
}

export async function createChatSession(data: {
  /**
   * OPTIONAL and ADVISORY. The session is always opened for the agents.id the
   * SESSION resolves to; a mismatching value is refused rather than honoured,
   * so a browser cannot open a conversation under someone else's agent row.
   */
  agentId?: string
  leadId?: string
  sessionType: "lead_qualification" | "client_support" | "transaction_help" | "market_insights"
}) {
  const identity = await callerAgentIdentity()
  if (!identity.ok) throw new Error(identity.error)

  if (data.agentId && data.agentId !== identity.agentId) {
    throw new Error("That agent id is not this account's")
  }

  const supabase = await createClient()

  // Check permission if lead is involved
  if (data.leadId && isValidUUID(data.leadId)) {
    await requirePermission("view", "contact", data.leadId)
  }

  // Get lead context if provided
  let contextData: any = {}
  if (data.leadId && isValidUUID(data.leadId)) {
    // The same unresolvable embed getChatSession carried: lead_intelligence and
    // lead_behavioral_data are keyed on lead_id and have NO foreign key to
    // contacts, so PostgREST refused the whole request (PGRST200) and `lead`
    // came back null — which the `?.` chain below then read as "no context",
    // silently. Every session created here started with an EMPTY context_data
    // even when the contact was rich. Fixing one sibling and not the other is
    // how a defect class survives being found, so both are corrected together.
    const { data: lead, error: leadError } = await supabase
      .from("contacts")
      .select("*")
      .eq("id", data.leadId)
      .maybeSingle()

    if (leadError) {
      console.error("[v0] Chat session contact load failed:", leadError)
    }

    contextData = {
      lead: lead,
      temperature: lead?.lead_temperature,
      lastContact: lead?.last_contact_date,
      // `interests` used to come from the embed that could never resolve.
      // contacts has no route to lead_intelligence — there is no contact->lead
      // column at all — so this is omitted rather than reported as empty.
    }
  }

  return withReceipt({ brokerageId: identity.brokerageId, userId: identity.userId, agentId: identity.agentId, action: "ai_chat.session.create", subject: data.leadId && isValidUUID(data.leadId) ? { type: "contact", id: data.leadId } : { type: "agent", id: identity.agentId }, riskClass: "LOW_RISK_WRITE", detail: { session_type: data.sessionType } }, async () => {
  const { data: session, error } = await supabase
    .from("conversations")
    .insert({
      agent_id: identity.agentId,
      // THE TENANT ANCHOR WAS MISSING. getChatSession/getAgentChatSessions read
      // back through `.eq("brokerage_id", …)`, so a session created without one
      // inserted fine and then could never be re-opened — the row existed and
      // the screen said "not found". conversations.brokerage_id FKs brokerages.
      brokerage_id: identity.brokerageId,
      // NOT a lead id despite the name: the field is validated above via
      // requirePermission("view","contact", …) and resolved with
      // .from("contacts").eq("id", …). conversations.contact_id FKs contacts(id),
      // so this is CORRECT. Left named leadId because it is a public server-action
      // parameter; documented here so an id-class sweep does not "fix" it into a bug.
      contact_id: data.leadId && isValidUUID(data.leadId) ? data.leadId : null,
      type: data.sessionType,
      context_data: contextData,
    })
    .select()
    .single()

  if (error) {
    console.error("[v0] Chat session creation failed:", error)
    throw error
  }

  // Create welcome message
  const { error: welcomeError } = await supabase.from("messages").insert({
    conversation_id: session.id,
    brokerage_id: identity.brokerageId,
    agent_id: identity.agentId,
    contact_id: session.contact_id,
    sender_type: "ai_assistant",
    body: data.leadId
      ? `I'm ready to help you engage with this lead using them-first communication. I have their profile loaded and can suggest personalized approaches.`
      : `I'm here to assist you. What would you like help with today?`,
    type: "system",
  })
  if (welcomeError) {
    // Not fatal — the session is real and usable. Said out loud because a
    // swallowed insert here is indistinguishable from a chat that simply
    // opened without a greeting.
    console.error("[v0] Chat session welcome message failed:", welcomeError)
  }

  revalidatePath("/dashboard/chat")
  return session
  }, (error) => { throw new Error(error) })
}

export async function sendChatMessage(data: {
  sessionId: string
  /**
   * WHO IS TALKING — stated, not guessed.
   *
   * This used to be inferred as `senderId !== "agent"`. messages.sender_id is a
   * uuid column, so every real caller passes a uuid, so the comparison was true
   * every time: EVERY message the agent typed was stored as sender_type
   * "client", ran the lead-temperature analyser over the agent's own words, and
   * wrote that verdict onto the conversation's lead_temperature. The channel
   * restrictions for a "cold lead" then keyed off a temperature derived from the
   * agent's typing. There is no way to recover the answer from an id, so the
   * caller says it.
   */
  senderType: "agent" | "client"
  messageContent: string
  requestAiResponse?: boolean
  /**
   * A reply the caller ALREADY STREAMED through /api/chat/stream (which by
   * design persists no messages — see that route's header and the owner's
   * 2026-09-01 "both stay" ruling). When present with requestAiResponse, the
   * assistant row is persisted from THIS text instead of generateAiResponse
   * running a second, different generation — the streamed tokens the agent
   * watched and the stored transcript stay the same words, and the AI spend
   * is not doubled. This action remains the ONE persistence door either way;
   * the tenant/ownership gate above and every compliance analysis on the
   * agent's own message run unchanged.
   */
  precomposedAiReply?: string
}) {
  const identity = await callerAgentIdentity()
  if (!identity.ok) throw new Error(identity.error)

  const supabase = await createClient()

  // The conversation must belong to this tenant before anything is written to
  // it — a raw session id is otherwise enough to post into another brokerage's
  // thread and to spend that brokerage's AI budget answering it.
  const { data: conversation, error: conversationError } = await supabase
    .from("conversations")
    .select("id, contact_id, brokerage_id")
    .eq("id", data.sessionId)
    .eq("brokerage_id", identity.brokerageId)
    .maybeSingle()
  if (conversationError) throw conversationError
  if (!conversation) throw new Error("That conversation was not found")

  return withReceipt({ brokerageId: identity.brokerageId, userId: identity.userId, agentId: identity.agentId, action: "ai_chat.message.send", subject: { type: "conversation", id: data.sessionId }, riskClass: "LOW_RISK_WRITE", detail: { sender_type: data.senderType, ai_reply_requested: !!data.requestAiResponse, precomposed: !!data.precomposedAiReply } }, async () => {
  let temperatureAnalysis = null
  const isClientMessage = data.senderType === "client"

  if (isClientMessage) {
    temperatureAnalysis = await analyzeLeadTemperatureFromMessage(data.messageContent, data.sessionId)

    // Update session with new temperature
    const { error: temperatureError } = await supabase
      .from("conversations")
      .update({
        lead_temperature: temperatureAnalysis.temperature,
        temperature_analysis: {
          score: temperatureAnalysis.score,
          sentiment: temperatureAnalysis.sentiment,
          indicators: temperatureAnalysis.indicators,
          analyzed_at: new Date().toISOString(),
        },
      })
      .eq("id", data.sessionId)
    if (temperatureError) console.error("[v0] Chat temperature update failed:", temperatureError)
  }

  // Analyze them-first quality
  const themFirstAnalysis = await analyzeThemFirstLanguage(data.messageContent)

  // Check compliance
  const complianceCheck = await checkMessageCompliance(data.messageContent, data.sessionId)

  const { data: message, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: data.sessionId,
      brokerage_id: identity.brokerageId,
      contact_id: conversation.contact_id,
      agent_id: identity.agentId,
      sender_type: isClientMessage ? "client" : "agent",
      // messages.sender_id is uuid with NO foreign key, so nothing in the
      // database pins its id class — this file is the only writer, so it sets
      // the convention explicitly: sender_id mirrors whichever FK'd column the
      // sender_type names (agents.id for "agent", contacts.id for "client").
      // Never a users.id, which would be a third class in one column.
      sender_id: isClientMessage ? (conversation.contact_id ?? null) : identity.agentId,
      body: data.messageContent,
      them_first_analysis: themFirstAnalysis,
      compliance_flagged: !complianceCheck.passed,
      // compliance_issues is character varying[] — writing the structured
      // issue objects straight in fails with 42804 (verified live). The column
      // gets the human-readable labels it is typed for; the full detail is
      // preserved in metadata, which IS jsonb.
      compliance_issues: complianceIssueLabels(complianceCheck.issues),
      metadata: {
        ...(temperatureAnalysis
          ? {
              temperature: temperatureAnalysis.temperature,
              sentiment_score: temperatureAnalysis.score,
              sentiment: temperatureAnalysis.sentiment,
            }
          : {}),
        ...(complianceCheck.issues?.length ? { compliance_issues: complianceCheck.issues } : {}),
      },
    })
    .select("*, message_content:body, message_type:type")
    .single()

  if (error) throw error

  // Update session activity
  const { error: activityError } = await supabase
    .from("conversations")
    .update({
      last_message_at: new Date().toISOString(),
      them_first_score: themFirstAnalysis.score,
    })
    .eq("id", data.sessionId)
  if (activityError) console.error("[v0] Chat session activity update failed:", activityError)

  // Generate AI response if requested — or persist the one the caller already
  // streamed. The precomposed branch deliberately produces NO suggestions:
  // /api/chat/stream has already written its own ai_suggestions row for the
  // same text, and a second one here would be the double-write this parameter
  // exists to prevent.
  let assistantMessage: Record<string, unknown> | null = null
  if (data.requestAiResponse) {
    const precomposed = data.precomposedAiReply?.trim()
    const aiResponse = precomposed
      ? {
          message: precomposed,
          type: "suggestion",
          metadata: { source: "agent_chat_stream", streamed: true },
          suggestions: [] as unknown[],
        }
      : await generateAiResponse(data.sessionId, data.messageContent, {
          brokerageId: identity.brokerageId,
          userId: identity.userId,
        })

    const { data: aiRow, error: aiInsertError } = await supabase
      .from("messages")
      .insert({
        conversation_id: data.sessionId,
        brokerage_id: identity.brokerageId,
        contact_id: conversation.contact_id,
        agent_id: identity.agentId,
        sender_type: "ai_assistant",
        body: aiResponse.message,
        type: aiResponse.type,
        metadata: aiResponse.metadata,
      })
      .select("*, message_content:body, message_type:type")
      .single()

    // The reply IS the product here. A failed insert used to be invisible: the
    // caller got the agent's own message back and the assistant's answer was
    // simply never stored, which reads as "the AI didn't respond".
    if (aiInsertError) throw aiInsertError
    assistantMessage = aiRow as Record<string, unknown>

    // Generate suggestions
    if (Array.isArray(aiResponse.suggestions) && aiResponse.suggestions.length > 0) {
      const suggestions = aiResponse.suggestions.map((sug: any) => ({
        session_id: data.sessionId,
        // getChatSession reads suggestions back through
        // `.eq("brokerage_id", …)` (ai_suggestions HAS a brokerage_id and a
        // real FK to brokerages) — unstamped rows were written and then never
        // shown again. agent_id likewise FKs agents(id).
        brokerage_id: identity.brokerageId,
        agent_id: identity.agentId,
        suggestion_type: typeof sug?.type === "string" ? sug.type : "response_template",
        // suggestion_content is TEXT. The prompt asks the model for an object
        // ({"template": "…"}), and posting an object into a text column is a
        // 22P02 that took the whole batch insert down.
        suggestion_content:
          typeof sug?.content === "string" ? sug.content : JSON.stringify(sug?.content ?? {}),
        confidence_score: typeof sug?.confidence === "number" ? sug.confidence : null,
      }))

      const { error: suggestionError } = await supabase.from("ai_suggestions").insert(suggestions)
      if (suggestionError) console.error("[v0] AI suggestion insert failed:", suggestionError)
    }
  }

  revalidatePath("/dashboard/chat")
  return { message, assistantMessage }
  }, (error) => { throw new Error(error) })
}

// =====================================================
// THEM-FIRST ANALYSIS
// =====================================================

async function analyzeThemFirstLanguage(message: string): Promise<any> {
  // Them-first indicators
  const themFirstTerms = [
    "you deserve",
    "your goals",
    "your needs",
    "your family",
    "your timeline",
    "for you",
    "your situation",
    "your home",
    "your dreams",
    "your future",
    "what matters to you",
    "your priorities",
    "your concerns",
  ]

  // Agent-first indicators (to avoid)
  const agentFirstTerms = [
    "I can",
    "I will",
    "my service",
    "my expertise",
    "hire me",
    "work with me",
    "I have",
    "my experience",
    "my team",
    "my success",
    "I specialize",
  ]

  const messageLower = message.toLowerCase()

  const themFirstCount = themFirstTerms.filter((term) => messageLower.includes(term)).length

  const agentFirstCount = agentFirstTerms.filter((term) => messageLower.includes(term)).length

  // Calculate score (0-100)
  const score = Math.min(100, Math.max(0, 50 + themFirstCount * 10 - agentFirstCount * 15))

  return {
    score,
    themFirstCount,
    agentFirstCount,
    feedback:
      score < 50
        ? "Consider focusing more on the client's needs rather than your services"
        : score > 70
          ? "Excellent them-first approach!"
          : "Good balance, but could emphasize client benefits more",
  }
}

// =====================================================
// COMPLIANCE CHECKING
// =====================================================

async function checkMessageCompliance(message: string, sessionId: string): Promise<any> {
  const supabase = await createClient()

  // Get session context to check lead temperature
  const { data: session } = await supabase.from("conversations").select("*, contacts(*)").eq("id", sessionId).single()

  const issues: any[] = []

  // THE SECOND HALF OF THE SAME GATE. This lane ran its own copy of the phrase
  // scan and inherited both of its defects verbatim:
  //
  //   1. It graded on `severity === "blocking"` (see `passed` below) while the
  //      column stores {info, warning, critical} — so a stored 'critical' row
  //      landed in `issues` and was invisible to the filter, and the caller wrote
  //      `compliance_flagged: false` on a message carrying a Fair Housing
  //      violation. scanForProhibitedPhrases normalises that at the boundary.
  //   2. `prohibited_phrases` held ZERO rows until m450, and this read swallowed
  //      its error, so "catalogue unreadable" and "nothing prohibited found" were
  //      the same outcome. They are not.
  //
  // Unlike scanContentComplianceService this lane does not BLOCK a send — it
  // flags for review — so failing closed here means FLAGGING, not throwing. An
  // unreadable or empty catalogue produces an issue of its own, which makes
  // `passed` false and puts the message in front of a human. Silence would put
  // it through unread.
  const { data: prohibitedPhrases, error: phrasesError } = await supabase
    .from("prohibited_phrases")
    .select("*")
    // Same ordering the content lane restored, for the same reason: the deleted
    // seeder's getProhibitedPhrases ordered by category and nothing replacing it
    // did. No brokerage_id filter — m454's RLS unions federal + this tenant's own
    // words, and filtering here would hide the whole Fair Housing catalogue.
    .eq("is_active", true)
    .order("category", { ascending: true })
    .order("phrase", { ascending: true })

  if (phrasesError || !prohibitedPhrases || prohibitedPhrases.length === 0) {
    issues.push({
      type: "compliance_scan_unavailable",
      phrase: phrasesError ? "phrase catalogue unreadable" : "phrase catalogue is empty",
      category: "fair_housing",
      severity: "blocking",
      alternative: "Flagged for human review: the prohibited-phrase scan could not run on this message.",
    })
  } else {
    for (const hit of scanForProhibitedPhrases(prohibitedPhrases, message)) {
      issues.push({
        type: hit.type,
        phrase: hit.found,
        category: hit.category,
        severity: hit.severity,
        alternative: hit.suggestedAlternative,
      })
    }
  }

  // Check for cold lead channel restrictions
  if (session?.contacts?.lead_temperature === "cold") {
    const coldLeadChannels = ["email", "print_mail"]
    const currentChannel = session?.contact_channel || "email" // default to email
    const mentionsSMSOrCall = /\b(call|phone|text|sms|message)\b/gi.test(message)

    // Block if message mentions SMS/call AND current channel is not in allowed list
    if (mentionsSMSOrCall && !coldLeadChannels.includes(currentChannel)) {
      issues.push({
        type: "cold_lead_channel_violation",
        phrase: "Contact method mentioned",
        severity: "blocking",
        alternative: "Cold leads can only be contacted via email or print mail per compliance",
      })
    }
    
    // Also block if proposing to use disallowed channels
    if (!coldLeadChannels.includes(currentChannel) && mentionsSMSOrCall) {
      issues.push({
        type: "cold_lead_channel_violation",
        phrase: "Attempted contact outside allowed channels",
        severity: "blocking",
        alternative: "Switch to email or print mail for this cold lead",
      })
    }
  }

  return {
    passed: issues.filter((i) => i.severity === "blocking").length === 0,
    issues,
  }
}

// =====================================================
// AI RESPONSE GENERATION
// =====================================================

/** The AI cost ledger's tenant + actor, resolved from the SESSION by the
 *  caller and threaded rather than re-derived, so its provenance stays
 *  visible at the model call (CLAUDE.md §4). */
type SpendActor = { brokerageId: string | null; userId: string | null }

async function generateAiResponse(sessionId: string, userMessage: string, spendActor: SpendActor): Promise<any> {
  const supabase = await createClient()

  // Get session context.
  //
  // THIS IS WHERE THE BAD EMBED COST THE MOST. lead_intelligence and
  // lead_behavioral_data are keyed on lead_id and have NO foreign key to
  // contacts, so PostgREST refused the entire request (PGRST200). The error was
  // never destructured, `session` came back null, and `leadContext` below fell
  // to its "No lead selected" branch — EVERY TIME. The AI answered every message
  // knowing nothing about the contact, while the contact row sat one valid join
  // away. conversations.contact_id -> contacts is a real foreign key and always
  // was; it was the two unresolvable siblings that took the whole query down.
  const { data: session, error: sessionError } = await supabase
    .from("conversations")
    .select(`
      *,
      contacts (*)
    `)
    .eq("id", sessionId)
    .maybeSingle()

  if (sessionError) {
    // Silence here is what let the defect live. A context the AI cannot load is
    // worth saying out loud, because the reply it writes without it looks fine.
    console.error("[v0] AI response context load failed:", sessionError)
  }

  // Get conversation history
  const { data: messages } = await supabase
    .from("messages")
    .select("*")
    .eq("conversation_id", sessionId)
    .order("created_at", { ascending: true })
    .limit(20)

  // Build context for AI
  const leadContext = session?.contacts
    ? `
Lead Information:
- Name: ${session.contacts.first_name} ${session.contacts.last_name}
- Temperature: ${session.contacts.lead_temperature}
- Interests: ${session.contacts.notes?.trim() || "Not identified"}
- Last Contact: ${session.contacts.last_contact_date || "Never"}
- Source: ${session.contacts.lead_source}
`
    : "No lead selected"

  const conversationHistory = messages?.map((m) => `${m.sender_type}: ${m.body}`).join("\n") || ""

  // THE PREFERENCE HAS TO REACH THE GENERATOR OR IT IS DECORATION.
  // agent_chat_preferences.preferred_model and .tone have existed for a long
  // time and nothing read them: the prompt below hardcoded gpt-4o-mini and
  // never mentioned tone, so an agent could set a style and see no difference.
  // The session row already carries agent_id, so no extra identity plumbing.
  const { data: prefRow } = session?.agent_id
    ? await supabase
        .from("agent_chat_preferences")
        .select("preferred_model, tone")
        .eq("agent_id", session.agent_id)
        .maybeSingle()
    : { data: null }
  const style = resolveReplyStyle(prefRow)

  // THE BRAIN CORPUS REACHES THE ANSWER.
  //
  // knowledge_articles + help_topics_kb are embedded on save and searchable,
  // and until now the only thing that read them at answer time was the
  // inbound-email ISA. An agent asking this assistant a question got a generic
  // real-estate answer while the brokerage's own written policy sat one vector
  // search away. buildRAGContext is the retrieval built for prompts — and it is
  // the RIGHT one HERE specifically because its scope comes from the caller's
  // cookie session, which exists in a server action (the brand-voice rail
  // deliberately avoids it for exactly the opposite reason: webhooks and cron
  // have no cookie to scope from).
  //
  // Best-effort: a knowledge-base outage degrades the answer, it does not
  // withhold it. Empty string when nothing clears the similarity threshold, so
  // an unembedded corpus adds nothing to the prompt rather than adding noise.
  let knowledgeContext = ""
  try {
    const { buildRAGContext } = await import("@/app/actions/knowledge/search")
    knowledgeContext = await buildRAGContext(userMessage, { maxResults: 4, maxTokens: 1500 })
  } catch (kbError) {
    console.error("[v0] Knowledge retrieval failed for AI response:", kbError)
  }

  const knowledgeBlock = knowledgeContext
    ? `
BROKERAGE KNOWLEDGE — these are this brokerage's OWN documented answers. Prefer
them over general real-estate knowledge, and say so when you rely on one. If
they do not cover the question, say that rather than inventing a policy.

${knowledgeContext}
`
    : ""

  // Create AI prompt with them-first philosophy
  const prompt = `You are an AI assistant helping a real estate agent communicate with leads and clients using a "them-first" communication philosophy.

CRITICAL RULES:
1. ALWAYS focus on the CLIENT'S needs, goals, and situation - never on the agent's services or credentials
2. Use "you" and "your" language, minimize "I" and "my" language
3. If the lead is COLD, remind the agent they can ONLY use email or print mail (no SMS, calls, or social media)
4. Suggest responses that emphasize what the client deserves, their timeline, their priorities
5. Avoid phrases like "I can help" or "my expertise" - instead say "you deserve expert guidance"
6. Check for Fair Housing violations - never suggest discriminatory language
7. Keep responses concise, actionable, and compliant

AGENT'S CHOSEN VOICE: ${style.toneDirective}
${knowledgeBlock}
${leadContext}

Conversation History:
${conversationHistory}

Agent's Latest Message: ${userMessage}

Provide:
1. A them-first response suggestion (if the agent is drafting communication)
2. Specific insights about the lead (if applicable)
3. Next best actions
4. Any compliance warnings

Format as JSON:
{
  "message": "Your AI response here",
  "type": "suggestion|insight|warning",
  "metadata": {
    "leadInsights": ["insight1", "insight2"],
    "complianceNotes": ["note1"],
    "recommendedChannel": "email|print|phone"
  },
  "suggestions": [
    {
      "type": "response_template",
      "content": {"template": "suggested response"},
      "confidence": 0.85
    }
  ]
}
`

  try {
    const result = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId,
      model: style.model,
      prompt: prompt,
    })

    // Parse JSON response
    const aiResponse = JSON.parse(result.text)
    return aiResponse
  } catch (error) {
    console.error("[v0] AI generation error:", error)
    return {
      message: "I'm having trouble generating a response right now. Please try again.",
      type: "error",
      metadata: {},
      suggestions: [],
    }
  }
}

// =====================================================
// LEAD TEMPERATURE ANALYSIS FROM MESSAGE CONTENT
// =====================================================

async function analyzeLeadTemperatureFromMessage(
  message: string,
  sessionId: string,
): Promise<{
  temperature: "hot" | "warm" | "cold"
  score: number
  sentiment: string
  indicators: string[]
}> {
  const messageLower = message.toLowerCase().trim()
  
  // Get previous session lead temperature to consider history
  const supabase = await createClient()
  let session: any = null
  try {
    const result = await supabase
      .from("conversations")
      .select("lead_temperature")
      .eq("id", sessionId)
      .single()
    session = result.data
  } catch (err) {
    console.error("[v0] Error fetching session lead temperature:", err)
    session = null
  }
  
  // Start with score weighted by previous temperature
  let score = 50 // Start neutral
  if (session?.lead_temperature === "hot") {
    score += 15 // Boost if previously hot
  } else if (session?.lead_temperature === "cold") {
    score -= 15 // Lower expectations if previously cold
  }

  // Hot indicators - positive, engaged, ready to act
  const hotIndicators = [
    { pattern: /\b(excited|interested|ready|love|perfect|great|amazing|wonderful)\b/gi, weight: 15 },
    { pattern: /\b(yes|absolutely|definitely|for sure|sounds good)\b/gi, weight: 12 },
    { pattern: /\b(when can|let's schedule|what's next|ready to)\b/gi, weight: 20 },
    { pattern: /\b(tell me more|learn more|want to know)\b/gi, weight: 10 },
    { pattern: /[?].*\b(available|schedule|meeting|call|appointment)\b/gi, weight: 15 },
  ]

  // Warm indicators - considering, asking questions, engaged but not ready
  const warmIndicators = [
    { pattern: /\b(maybe|possibly|considering|thinking about|looking into)\b/gi, weight: 10 },
    { pattern: /\b(what if|how does|can you explain|tell me about)\b/gi, weight: 8 },
    { pattern: /\b(timeline|budget|options|alternatives)\b/gi, weight: 7 },
    { pattern: /[?]/g, weight: 5 }, // Questions show engagement
  ]

  // Cold indicators - negative, disengaged, dismissive
  const coldIndicators = [
    { pattern: /\b(not interested|no thanks|remove|unsubscribe|stop|delete)\b/gi, weight: -25 },
    { pattern: /\b(busy|later|another time|not now|not ready)\b/gi, weight: -15 },
    { pattern: /\b(too expensive|can't afford|no money|broke)\b/gi, weight: -12 },
    { pattern: /\b(maybe later|call back|not sure|don't know)\b/gi, weight: -10 },
    { pattern: /^(ok|k|fine|whatever|idk)$/gi, weight: -20 }, // Short dismissive
  ]

  const foundIndicators: string[] = []

  // Check hot indicators
  hotIndicators.forEach(({ pattern, weight }) => {
    const matches = message.match(pattern)
    if (matches) {
      score += weight * matches.length
      foundIndicators.push(`Positive: ${matches.join(", ")}`)
    }
  })

  // Check warm indicators
  warmIndicators.forEach(({ pattern, weight }) => {
    const matches = message.match(pattern)
    if (matches) {
      score += weight * matches.length
      foundIndicators.push(`Engaged: ${matches.join(", ")}`)
    }
  })

  // Check cold indicators
  coldIndicators.forEach(({ pattern, weight }) => {
    const matches = message.match(pattern)
    if (matches) {
      score += weight * matches.length
      foundIndicators.push(`Negative: ${matches.join(", ")}`)
    }
  })

  // Message length analysis
  if (messageLower.length < 10) {
    score -= 10 // Very short = less engaged
    foundIndicators.push("Short response (low engagement)")
  } else if (messageLower.length > 100) {
    score += 5 // Longer = more engaged
    foundIndicators.push("Detailed response (high engagement)")
  }

  // Determine temperature based on score
  let temperature: "hot" | "warm" | "cold"
  let sentiment: string

  if (score >= 70) {
    temperature = "hot"
    sentiment = "Highly engaged and positive - ready to move forward"
  } else if (score >= 40) {
    temperature = "warm"
    sentiment = "Moderately engaged - needs nurturing"
  } else {
    temperature = "cold"
    sentiment = "Low engagement or negative - use email/print only per compliance"
  }

  return {
    temperature,
    score: Math.min(100, Math.max(0, score)),
    sentiment,
    indicators: foundIndicators,
  }
}

export async function analyzeClientMessageTemperature(message: string, sessionId: string) {
  return analyzeLeadTemperatureFromMessage(message, sessionId)
}

// =====================================================
// HELPER FUNCTIONS
// =====================================================

export async function getAiSuggestions(sessionId: string) {
  const supabase = await createClient()

  const { data, error } = await supabase
    .from("ai_suggestions")
    .select("*")
    .eq("session_id", sessionId)
    .eq("was_accepted", false)
    .order("created_at", { ascending: false })
    .limit(5)

  if (error) throw error
  return data
}

export async function acceptAiSuggestion(suggestionId: string) {
  // WAVE 155 (lane 155R12): this export had NO session gate (a public endpoint writing through the RLS client); the siblings' exact gate.
  const identity = await callerAgentIdentity()
  if (!identity.ok) throw new Error(identity.error)
  const supabase = await createClient()
  return withReceipt({ brokerageId: identity.brokerageId, userId: identity.userId, agentId: identity.agentId, action: "ai_chat.suggestion.accept", subject: { type: "ai_suggestion", id: suggestionId }, riskClass: "LOW_RISK_WRITE" }, async () => {

  const { error } = await supabase
    .from("ai_suggestions")
    .update({
      was_accepted: true,
      accepted_at: new Date().toISOString(),
    })
    .eq("id", suggestionId)

  if (error) throw error

  revalidatePath("/dashboard/chat")
  return { success: true }
  }, (error) => { throw new Error(error) })
}

/**
 * One chat session with its contact, its messages, and the AI suggestions
 * raised against it.
 *
 * THIS COULD NEVER RETURN. Three of the five embeds named a relationship
 * PostgREST cannot resolve, so the request failed as PGRST200 and the `throw`
 * below fired every single time — for any session id, always.
 *
 *   ai_suggestions   — embedded under conversations with NO foreign key to it.
 *                      The DATA link is real (ai_suggestions.session_id), it
 *                      just isn't declared, and PostgREST embeds on declared
 *                      relationships only. Fetched explicitly below instead.
 *   lead_intelligence
 *   lead_behavioral_data
 *                    — embedded under `contacts`, but both are keyed on
 *                      lead_id, not contact_id. Wrong on two counts: no FK, and
 *                      the wrong id space entirely (contacts and leads are
 *                      distinct id spaces here). There is no contact->lead
 *                      column on contacts, so a conversation's contact cannot
 *                      reach lead intelligence at all. Dropped rather than
 *                      pointed at a join that does not exist.
 *
 * The two embeds that remain are backed by real foreign keys —
 * conversations.contact_id -> contacts and messages.conversation_id ->
 * conversations.
 *
 * It also had NO auth gate and no tenant scope: a raw session id read any
 * brokerage's conversation, contact and message history. It has no callers
 * today, so nothing exploited it — but wiring it up in that state is how a
 * cross-tenant read ships.
 */
export async function getChatSession(sessionId: string) {
  if (!isValidUUID(sessionId)) return null

  const { brokerageId } = await getAgentContext()
  if (!brokerageId) return null

  const supabase = await createClient()

  const { data: session, error } = await supabase
    .from("conversations")
    .select(`
      *,
      contacts (*),
      messages (*, message_content:body, message_type:type)
    `)
    .eq("id", sessionId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()

  if (error) throw error
  if (!session) return null

  // The link PostgREST could not see. Scoped by the same tenant anchor, so a
  // suggestion from another brokerage cannot ride in on a shared session id.
  const { data: suggestions, error: suggestionError } = await supabase
    .from("ai_suggestions")
    .select("*")
    .eq("session_id", sessionId)
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false })

  if (suggestionError) throw suggestionError

  return { ...session, ai_suggestions: suggestions ?? [] }
}

export async function getAgentChatSessions(agentId: string) {
  const supabase = await createClient()

  if (!isValidUUID(agentId)) {
    console.log("[v0] Invalid UUID format for agent_id, returning empty sessions")
    return [] // Return empty array instead of object
  }

  // agentId arrives from the browser. Anchoring the read to the caller's own
  // brokerage means a borrowed agents.id lists nothing rather than another
  // tenant's conversation history.
  const identity = await callerAgentIdentity()
  if (!identity.ok) return []

  const { data, error } = await supabase
    .from("conversations")
    .select(
      `
      *,
      session_type:type,
      last_activity_at:last_message_at,
      contacts (
        first_name,
        last_name,
        engagement_score,
        intent_score,
        source
      ),
      messages (id)
    `,
    )
    .eq("agent_id", agentId)
    .eq("brokerage_id", identity.brokerageId)
    .eq("status", "active")
    .order("last_message_at", { ascending: false })

  if (error) {
    console.error("[v0] Error fetching chat sessions:", error)
    return [] // Return empty array on error instead of throwing
  }

  return data || []
}

export async function endChatSession(sessionId: string) {
  // Same tenant anchor getChatSession applies. Without it a raw session id
  // closes any brokerage's conversation, and the update reports success either
  // way because a zero-row update is not an error.
  const identity = await callerAgentIdentity()
  if (!identity.ok) throw new Error(identity.error)

  const supabase = await createClient()

  const { data, error } = await supabase
    .from("conversations")
    .update({
      status: "completed",
      ended_at: new Date().toISOString(),
    })
    .eq("id", sessionId)
    .eq("brokerage_id", identity.brokerageId)
    .select("id, contact_id, agent_id, type")

  if (error) throw error
  if (!data || data.length === 0) throw new Error("That conversation was not found")

  // ── CONVERSATION ANALYTICS (lane E2 2026-08-28: logConversationMetadata WIRED) ──
  // conversation_logs + conversation_audit_flags feed the Communication
  // Intelligence dashboard (app/dashboard/communications/intelligence), whose
  // ComplianceTab reviews flags via reviewAuditFlag — but NOTHING
  // in the tree wrote either table: the reviewers were reviewing rows that
  // could never exist. Ending a chat session is the one moment a conversation
  // is complete, so the sentiment/topic/compliance log is written here.
  // Best-effort by design: analytics must never fail the close the user asked
  // for — a refusal is logged inside logConversationMetadata, not swallowed.
  const closed = data[0] as { id: string; contact_id: string | null; agent_id: string | null; type: string | null }
  if (closed.contact_id) {
    try {
      const { data: msgs } = await supabase
        .from("messages")
        .select("body, direction, created_at")
        .eq("conversation_id", closed.id)
        .order("created_at", { ascending: true })
        .limit(200)
      if (msgs && msgs.length > 0) {
        const { logConversationMetadata } = await import("@/app/actions/conversation-analytics")
        await logConversationMetadata({
          contactId: closed.contact_id,
          agentId: closed.agent_id ?? undefined,
          conversationHistory: msgs.map((m) => ({
            role: m.direction === "outbound" ? "assistant" : "user",
            content: m.body ?? "",
            timestamp: m.created_at,
          })),
          channel: closed.type ?? "ai_assistant",
          conversationType: "general_inquiry",
        })
      }
    } catch (analyticsErr) {
      console.error("[ai-chat] conversation analytics log failed (session close unaffected):", analyticsErr)
    }
  }

  revalidatePath("/dashboard/chat")
  return { success: true }
}

export async function searchConversationHistory(leadId: string, searchTerm?: string) {
  const supabase = await createClient()

  // lead_conversation_history was a writer-less legacy table (burn-down round 6 repoint) — messages
  // is the written store. In this file the "lead id" IS the contacts.id (see createChatSession which
  // does contacts.eq("id", data.leadId)); occurred_at→created_at, message_content→body.
  let query = supabase
    .from("messages")
    .select("*")
    .eq("contact_id", leadId)
    .order("created_at", { ascending: false })

  if (searchTerm) {
    query = query.ilike("body", `%${searchTerm}%`)
  }

  const { data, error } = await query.limit(50)

  if (error) throw error
  return data
}

// =====================================================
// CHAT TEMPLATES
// =====================================================

export async function getChatTemplates(filters?: {
  category?: string
  leadType?: string
  complianceApproved?: boolean
}) {
  const supabase = await createClient()

  let query = supabase.from("chat_templates").select("*").order("usage_count", { ascending: false })

  if (filters?.category) {
    query = query.eq("template_category", filters.category)
  }

  if (filters?.leadType) {
    query = query.contains("allowed_lead_types", [filters.leadType])
  }

  if (filters?.complianceApproved !== undefined) {
    query = query.eq("compliance_approved", filters.complianceApproved)
  }

  const { data, error } = await query

  if (error) throw error
  return data
}

export async function applyChatTemplate(templateId: string, sessionId: string) {
  // WAVE 155 (lane 155R12): this export had NO session gate (a public endpoint writing through the RLS client); the siblings' exact gate.
  const identity = await callerAgentIdentity()
  if (!identity.ok) throw new Error(identity.error)
  const supabase = await createClient()

  // Get template
  const { data: template } = await supabase.from("chat_templates").select("*").eq("id", templateId).single()

  if (!template) throw new Error("Template not found")

  // Increment usage count
  await withReceipt({ brokerageId: identity.brokerageId, userId: identity.userId, agentId: identity.agentId, action: "ai_chat.template.apply", subject: { type: "chat_template", id: templateId }, riskClass: "LOW_RISK_WRITE", detail: { conversation_id: sessionId } }, () => bestEffort(supabase
    .from("chat_templates")
    .update({ usage_count: (template.usage_count || 0) + 1 })
    .eq("id", templateId), "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent"), () => undefined)

  // Get session context for personalization
  const { data: session } = await supabase.from("conversations").select("*, contacts(*)").eq("id", sessionId).single()

  // THE COLUMN IS template_body, NOT template_content.
  // chat_templates carries template_name + template_body (verified live); the
  // old read of `template.template_content` was undefined, so every "apply
  // template" produced an empty message — and `undefined.replace(...)` threw
  // outright the moment the conversation had a contact on it. Personalisation
  // is global (replaceAll) because a body may use {first_name} more than once.
  let personalizedContent: string = template.template_body ?? ""
  if (session?.contacts) {
    personalizedContent = personalizedContent
      .replaceAll("{first_name}", session.contacts.first_name || "")
      .replaceAll("{last_name}", session.contacts.last_name || "")
      .replaceAll("{city}", session.contacts.city || "")
  }

  return {
    template,
    personalizedContent,
  }
}

// =====================================================
// AGENT PREFERENCES
// =====================================================

export interface AgentChatPreferences {
  preferred_model: ReplyModel
  tone: ReplyTone
  /** Free-form extras. The jsonb column, not loose top-level keys. */
  preferences: Record<string, unknown>
}

/**
 * Save an agent's AI reply style.
 *
 * TWO THINGS WERE WRONG HERE.
 *
 * (1) `upsert` with no conflict target defaults to the PRIMARY KEY. No id is
 *     supplied, so a fresh uuid is generated every call, ON CONFLICT (id) never
 *     fires, and the SECOND save hits UNIQUE (agent_id). Confirmed live:
 *     23505 on the second insert, and `on conflict (agent_id)` updating in
 *     place. An agent could set their preferences exactly once.
 *
 * (2) the old signature took `preferences: any` and SPREAD it across the row,
 *     so any key the caller invented became a column that does not exist —
 *     including the very keys the reader below used to hand back as defaults.
 */
export async function updateAgentChatPreferences(
  agentId: string,
  input: Partial<AgentChatPreferences>,
) {
  // WAVE 155 (lane 155R12): this export had NO session gate (a public endpoint writing through the RLS client); the siblings' exact gate.
  const identity = await callerAgentIdentity()
  if (!identity.ok) throw new Error(identity.error)
  const supabase = await createClient()

  if (!isValidUUID(agentId)) throw new Error("Invalid agent id")

  // agent_chat_preferences.agent_id is FK to agents.id — resolve the brokerage
  // from the agent row rather than trusting a caller-supplied anchor.
  const { data: agent, error: agentError } = await supabase
    .from("agents")
    .select("brokerage_id")
    .eq("id", agentId)
    .maybeSingle()
  if (agentError) throw agentError
  if (!agent) throw new Error("No agent record found for that id")

  // Only values the drafting path can honour are stored. A tone or model the
  // generator does not recognise would silently degrade every reply.
  const row: Record<string, unknown> = {
    agent_id: agentId,
    brokerage_id: agent.brokerage_id,
    updated_at: new Date().toISOString(),
  }
  if (input.preferred_model !== undefined) {
    if (!isReplyModel(input.preferred_model)) throw new Error("Unsupported reply model")
    row.preferred_model = input.preferred_model
  }
  if (input.tone !== undefined) {
    if (!isReplyTone(input.tone)) throw new Error("Unsupported reply tone")
    row.tone = input.tone
  }
  if (input.preferences !== undefined) row.preferences = input.preferences

  return withReceipt({ brokerageId: identity.brokerageId, userId: identity.userId, agentId: identity.agentId, action: "ai_chat.preferences.update", subject: { type: "agent", id: agentId }, riskClass: "LOW_RISK_WRITE", detail: { fields: Object.keys(input) } }, async () => {
  const { error } = await supabase
    .from("agent_chat_preferences")
    .upsert(row, { onConflict: "agent_id" })

  if (error) throw error

  revalidatePath("/dashboard/settings/assistant")
  return { success: true }
  }, (error) => { throw new Error(error) })
}

/**
 * Read an agent's AI reply style.
 *
 * The fallback used to return six keys — auto_suggest_responses,
 * them_first_coaching, compliance_alerts, lead_insights_enabled,
 * preferred_tone, custom_prompts — NONE of which are columns on this table. So
 * this function returned one shape when no row existed and a completely
 * different shape the moment the agent saved, and no consumer could be written
 * against both. The defaults now describe the real row.
 */
export async function getAgentChatPreferences(agentId: string): Promise<AgentChatPreferences> {
  const supabase = await createClient()

  if (!isValidUUID(agentId)) {
    return { preferred_model: DEFAULT_REPLY_MODEL, tone: DEFAULT_REPLY_TONE, preferences: {} }
  }

  const { data, error } = await supabase
    .from("agent_chat_preferences")
    .select("preferred_model, tone, preferences")
    .eq("agent_id", agentId)
    .maybeSingle()

  if (error) throw error

  const style = resolveReplyStyle(data)
  return {
    preferred_model: style.model,
    tone: style.tone,
    preferences: (data?.preferences as Record<string, unknown> | null) ?? {},
  }
}

// =====================================================
// MESSAGE ACCESS CONTROL
// =====================================================

/**
 * message_access_control has NO foreign keys at all (verified live — its only
 * constraints are the primary key and UNIQUE (conversation_id, user_id)). So
 * nothing in the database stops a grant naming another tenant's conversation or
 * another tenant's user. Every entry point here checks the conversation belongs
 * to the caller's brokerage first.
 */
async function conversationInCallerTenant(
  conversationId: string,
): Promise<{ ok: true; brokerageId: string; userId: string } | { ok: false; error: string }> {
  const identity = await callerAgentIdentity()
  if (!identity.ok) return { ok: false, error: identity.error }
  if (!isValidUUID(conversationId)) return { ok: false, error: "Invalid conversation id" }

  const supabase = await createClient()
  const { data, error } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .eq("brokerage_id", identity.brokerageId)
    .maybeSingle()
  if (error) return { ok: false, error: error.message }
  if (!data) return { ok: false, error: "That conversation was not found" }
  return { ok: true, brokerageId: identity.brokerageId, userId: identity.userId }
}

export async function grantMessageAccess(data: {
  conversationId: string
  userId: string
  userType: "agent" | "client" | "admin" | "broker"
  canRead?: boolean
  canWrite?: boolean
  expiresAt?: string
}) {
  // `grantedBy` used to be a CALLER-SUPPLIED parameter. An audit column whose
  // value the client picks records whatever the client says, which is the one
  // thing an audit column must not do. It is the session's user now, and the
  // parameter is gone so no call site can pass a different answer.
  const scope = await conversationInCallerTenant(data.conversationId)
  if (!scope.ok) throw new Error(scope.error)

  const supabase = await createClient()

  // Named for what the query actually tests — a USER row inside this brokerage —
  // so the refusal below names the same thing it checked.
  const { data: granteeUser, error: granteeError } = await supabase
    .from("users")
    .select("id")
    .eq("id", data.userId)
    .eq("brokerage_id", scope.brokerageId)
    .maybeSingle()
  if (granteeError) throw granteeError
  if (!granteeUser) throw new Error("That user is not in this brokerage")

  // UNIQUE (conversation_id, user_id) — without naming it, upsert falls back to
  // the primary key, a new uuid is generated, and re-granting access to the
  // same person raises 23505 instead of updating their permissions.
  return withReceipt({ brokerageId: scope.brokerageId, userId: scope.userId, action: "ai_chat.message_access.grant", subject: { type: "conversation", id: data.conversationId }, riskClass: "LOW_RISK_WRITE", detail: { grantee_user_id: data.userId, grantee_type: data.userType, can_read: data.canRead ?? true, can_write: data.canWrite ?? true } }, async () => {
  const { error } = await supabase.from("message_access_control").upsert(
    {
      conversation_id: data.conversationId,
      user_id: data.userId,
      user_type: data.userType,
      can_read: data.canRead ?? true,
      can_write: data.canWrite ?? true,
      granted_by: scope.userId,
      expires_at: data.expiresAt,
      granted_at: new Date().toISOString(),
    },
    { onConflict: "conversation_id,user_id" },
  )

  if (error) throw error

  revalidatePath("/dashboard/chat")
  return { success: true }
  }, (error) => { throw new Error(error) })
}

export async function revokeMessageAccess(conversationId: string, userId: string) {
  const scope = await conversationInCallerTenant(conversationId)
  if (!scope.ok) throw new Error(scope.error)

  const supabase = await createClient()

  return withReceipt({ brokerageId: scope.brokerageId, userId: scope.userId, action: "ai_chat.message_access.revoke", subject: { type: "conversation", id: conversationId }, riskClass: "LOW_RISK_WRITE", detail: { grantee_user_id: userId } }, async () => {
  const { error } = await supabase
    .from("message_access_control")
    .delete()
    .eq("conversation_id", conversationId)
    .eq("user_id", userId)

  if (error) throw error

  revalidatePath("/dashboard/chat")
  return { success: true }
  }, (error) => { throw new Error(error) })
}

export async function getMessageAccessList(conversationId: string) {
  const scope = await conversationInCallerTenant(conversationId)
  if (!scope.ok) throw new Error(scope.error)

  const supabase = await createClient()

  // NO FOREIGN KEY from message_access_control.user_id to users, so PostgREST
  // cannot resolve a `users(...)` embed — the previous version of this read
  // threw on every call. Two queries instead of a join we are not entitled to.
  const { data, error } = await supabase
    .from("message_access_control")
    .select("*")
    .eq("conversation_id", conversationId)

  if (error) throw error
  const rows = data ?? []
  if (rows.length === 0) return []

  const { data: users, error: usersError } = await supabase
    .from("users")
    .select("id, first_name, last_name, email")
    .in("id", rows.map((r) => r.user_id))

  if (usersError) throw usersError
  const byId = new Map((users ?? []).map((u) => [u.id, u]))

  return rows.map((r) => ({ ...r, users: byId.get(r.user_id) ?? null }))
}

// =====================================================
// ADDITIONAL EXPORTS
// =====================================================

// getChatSessions(userId) was a three-line alias for getAgentChatSessions, and
// it encoded an identity-space bug in its own signature: it took a users.id and
// handed it to a filter on agent_id. Those are different id spaces, so any
// caller passing a real user id got a silent empty list. Zero callers. Deleted
// — getAgentChatSessions(agentId) is the replacement, and it wants agents.id.

export async function checkThemFirstCompliance(message: string) {
  return analyzeThemFirstLanguage(message)
}

// TOMBSTONE (§1.3, 2026-08-27): `ChatSession` deleted — an any-riddled restatement
// of the ai_chat_sessions row that nothing (including this file) ever referenced.
// The session shape's one honest spelling is the explicit selects in
// getChatSession/getAgentChatSessions above, held against the live schema by
// scripts/schema-snapshot.ts (ai_chat_sessions).
