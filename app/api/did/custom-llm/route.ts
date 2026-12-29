/**
 * /api/did/custom-llm
 *
 * D-ID Agents calls this endpoint as its LLM provider on every conversational
 * turn, for EVERY surface that mints a D-ID Agents session — portal
 * (AgentsWidget), the embeddable widget (/embed/[publicId], third-party
 * sites), and the public website (SiteChatLauncher → the same embed when a
 * live-capable widget is configured). One brain, three doors (§6) — this
 * route decides WHO is talking from the marker(s) present, never from a
 * second endpoint per surface.
 *
 * Per-session context — D-ID does NOT pass metadata. The browser widget
 * therefore prefixes its early user turns with hidden context markers:
 *   `[[CTX:contactId=<uuid>]]`      — a known contact (portal always; embed
 *                                     once lead-capture has run)
 *   `[[CTX:embedSessionId=<uuid>]]` — an embed_sessions row (public website +
 *                                     embeddable widget, BEFORE capture)
 * Both may be present. We:
 *   - extract whichever markers a message carries
 *   - strip them so neither ever reaches the LLM or transcript
 *   - resolve a tenant from whichever marker is available, contactId
 *     preferred (richer — transaction/milestone/listing context)
 *   - REFUSE (400/403) any turn that carries NEITHER marker, or whose
 *     referenced row does not resolve — an unresolvable tenant is never
 *     served uncapped (#187)
 *
 * ANONYMOUS VISITORS (public website / embed, pre-capture) used to be
 * REFUSED OUTRIGHT here — this route required contactId unconditionally, so
 * every message an unidentified visitor sent got a 400 and the widget's
 * "after_first_message" lead-capture flow could never even reach its own
 * trigger (chat() always threw before the capture form could open). Fixed by
 * accepting embedSessionId as a standalone tenant handle; the brain then
 * answers from the brokerage's FAQ/knowledge base/brand voice (never
 * contact-specific data, which does not exist yet) via the SAME
 * loadBrandVoicePrompt survivor every other AI rail uses (§6 — this route
 * used to hand-roll its own narrower buildSystemPrompt with no FAQ, no
 * objection handling, and no knowledge-base RAG; that duplicate is retired
 * here in favor of lib/ai-isa/brand-voice-prompt.ts).
 *
 * Once a contact is known (portal, or an embed visitor who has been
 * captured — embed_sessions.contact_id, the authoritative link written by
 * /api/embed/capture), the brain ALSO loads the transaction/milestone/
 * listing snapshot the portal ai-chat already exposes, on top of the same
 * brand-voice/FAQ/KB block — richer, never a different vocabulary.
 *
 * REALISM (owner ruling, wave 55/57 — the live avatar must not sound like an
 * AI creation): lib/video/realism-profile.ts's SPOKEN_REALISM_DIRECTIVE is
 * folded into the system prompt on every turn (compliance-first, not a
 * post-hoc scan — §5's own ruling for compliance applies equally to realism).
 *
 * PLATFORM DEPLOYMENT (lane 77B, owner: "the platform should also offer the
 * same ai agents like the live agent using d-id because the platform can use
 * those ai agents as a demo'd product"). A THIRD marker,
 *   `[[CTX:platformLiveSessionId=<uuid>]]` — the platform's own live-agent
 *                                            metering row (live_agent_sessions,
 *                                            minted by /api/platform/live-agent/
 *                                            session under the platform-owned
 *                                            showcase tenant)
 * routes the turn to handlePlatformTurn: the SAME brain the platform phone
 * line and the website prospect chat already run — buildPlatformReceptionPrompt
 * (channel "live") + platformReceptionTools (the prospect funnel bundle:
 * save / demo slots / book demo / signup link / human / start_subscription /
 * show_product_demo) + the platform playbook branch — on the platform's OWN
 * brand (loadBrandPlaybookContext({brokerageId: null})), never a tenant's.
 * No contact, no embed session, no tenant brand voice, no property tools;
 * brokerageId is null on the model call exactly as the prospect chat books
 * it. A marker that does not resolve to an ACTIVE platform row is refused.
 *
 * Response: OpenAI-format SSE stream piped straight back to D-ID.
 */

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { secretsEqual } from "@/lib/security/constant-time"
import "server-only"
import { NextResponse, type NextRequest } from "next/server"
import { createServiceClient } from "@/lib/supabase/service"
import { loadBrandVoicePrompt } from "@/lib/ai-isa/brand-voice-prompt"
import { SPOKEN_REALISM_DIRECTIVE } from "@/lib/video/realism-profile"
import { streamTextRouted, AIFairUseError, selectModelForTask } from "@/lib/ai/models"
import { batchDataIsaTools } from "@/lib/ai-isa/batchdata-isa-tools"
import { resolveToolPersona, filterRentCastToolsForPersona, selectToolsForPersona, type ToolPersona } from "@/lib/ai-isa/persona-tool-policy"
import { rentCastMcpTools } from "@/lib/external/rentcast-ai-tools"
import { buildCustomerFreeTools } from "@/lib/ai-isa/customer-context-tools"
import { buildQualificationPrompt } from "@/lib/ai-isa/qualification-playbook"
import { loadContactMemoryForPrompt, contactMemoryPromptSection, type ContactMemoryForPrompt } from "@/lib/kernel/conversation-memory"
import { loadBrandPlaybookContext, type BrandPlaybookContext } from "@/lib/ai-isa/brand-playbook-context"
import { resolvePlatformLiveSession } from "@/lib/did/platform-live-agent"
import { CONTACT_CTX_RE, EMBED_CTX_RE, PLATFORM_LIVE_CTX_RE } from "@/lib/did/context-markers"
import { STALE_AFTER_MS } from "@/lib/did/live-session-metering"
import { resolvePlatformReceptionContext, buildPlatformReceptionPrompt, platformReceptionTools } from "@/lib/voice/platform-reception"
import { PLATFORM_PROSPECT_TOOL_GUIDANCE } from "@/lib/platform/prospect-agent-tools"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

// ─── Auth ───────────────────────────────────────────────────────────────────

function checkAuth(request: NextRequest): boolean {
  const expected = process.env.DID_CUSTOM_LLM_KEY
  if (!expected) return false
  const header = request.headers.get("authorization") ?? ""

  // D-ID config supports both type:basic (Basic <base64>) and bearer-style.
  // We only configured 'basic' on the agent; accept both for safety.
  if (header.startsWith("Basic ")) {
    try {
      const decoded = Buffer.from(header.slice(6), "base64").toString("utf-8")
      // Accept either "<key>" or "<key>:" or "user:<key>"
      // WAVE 159 round Z (lane ZB): `split(":").pop()` read "<key>:" as an EMPTY password, so the Simli relay
      // (app/api/live-agent/simli-turn sends `<key>:`, the shape this comment promises) was refused 401 on every turn since
      // wave 62. HTTP Basic is `user:password` split at the FIRST colon: the password when there is one, else the user.
      const colon = decoded.indexOf(":")
      const candidate = colon < 0 ? decoded : decoded.slice(colon + 1) || decoded.slice(0, colon)
      // Constant time (wave 158): `===` on a shared key returns at the first differing byte. SURVIVOR: lib/security/constant-time.ts:22 secretsEqual.
      return secretsEqual(candidate, expected)
    } catch {
      return false
    }
  }
  if (header.startsWith("Bearer ")) {
    return secretsEqual(header.slice(7), expected)
  }
  return false
}

// ─── Context markers ────────────────────────────────────────────────────────
// TOMBSTONE (wave 79, lane E): CONTACT_CTX_RE / EMBED_CTX_RE were file-local here
// while the widget spelt the same markers by hand — the regexes now live beside
// their builders in lib/did/context-markers.ts:31-48 (one grammar, §6).

/**
 * WAVE 159 (159F4 — R2C-02). Markers were scanned ANYWHERE in EVERY message, and a contact marker outranked the embed session,
 * so a visitor who typed `[[CTX:contactId=<uuid>]]` got another tenant's contact name and deal details, metered to the victim.
 * Now: (1) only the LEADING run of markers on a user message counts — the shape our widgets and relays write (a marker typed
 * mid-text, or on any other role, is stripped and ignored); (2) every distinct value is collected, and two different values of
 * one kind are a conflict the handler refuses; (3) the handler then binds each marker to a SERVER record — an embed marker to
 * its embed_sessions row (whose own contact_id is the only contact it can reach; a contact marker beside it is ignored), a
 * contact marker alone to an open, fresh PORTAL live_agent_sessions row the authenticated portal door minted for that contact —
 * and the tenant is that record's, never the contact row's.
 */
const LEADING_CTX_RE = /^\s*\[\[CTX:(contactId|embedSessionId|platformLiveSessionId)=([0-9a-f-]{36})\]\]\s*/i
function extractMarkers(messages: any[]): { contactIds: string[]; embedSessionIds: string[]; platformLiveSessionIds: string[]; cleaned: any[] } {
  const contactIds = new Set<string>(), embedSessionIds = new Set<string>(), platformLiveSessionIds = new Set<string>()
  const cleaned = messages.map((m) => {
    if (typeof m?.content !== "string") return m
    let content: string = m.content
    if (m.role === "user") {
      let match: RegExpExecArray | null
      while ((match = LEADING_CTX_RE.exec(content)) !== null) {
        const kind = match[1].toLowerCase(), value = match[2].toLowerCase()
        if (kind === "contactid") contactIds.add(value)
        else if (kind === "embedsessionid") embedSessionIds.add(value)
        else platformLiveSessionIds.add(value)
        content = content.slice(match[0].length)
      }
    }
    content = content.replace(CONTACT_CTX_RE, "").replace(EMBED_CTX_RE, "").replace(PLATFORM_LIVE_CTX_RE, "").trim() || "(continue)"
    return { ...m, content }
  })
  return { contactIds: [...contactIds], embedSessionIds: [...embedSessionIds], platformLiveSessionIds: [...platformLiveSessionIds], cleaned }
}

/** The open, fresh PORTAL live session the authenticated portal door minted for this contact (its tenant), or null. Z16 (wave
 *  159 round Z): its id and agent are returned too — the agent whose face the door opened is the one re-asked every turn, and the
 *  id is the row a withdrawn grant closes. */
async function portalLiveSessionForContact(contactId: string): Promise<{ id: string; brokerageId: string; agentId: string | null; provider: string | null } | null> {
  const supabase = createServiceClient()
  const { data: row, error } = await supabase
    .from("live_agent_sessions")
    .select("id, brokerage_id, agent_id, last_seen_at, provider")
    .eq("contact_id", contactId)
    .eq("surface", "portal")
    .eq("status", "active")
    .order("last_seen_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (error || !row?.brokerage_id) return null
  const seen = new Date(String(row.last_seen_at ?? "")).getTime()
  if (!Number.isFinite(seen) || Date.now() - seen > STALE_AFTER_MS) return null
  // `provider` (lane MD2d, P1-1): a Simli session's face is made from the agent's photo — every turn then asks their on-camera consent.
  return { id: row.id as string, brokerageId: row.brokerage_id as string, agentId: (row.agent_id as string | null) ?? null, provider: (row.provider as string | null) ?? null }
}

// ─── OpenAI-format SSE wrap — ONE writer for both deployments ─────────────────

// `onSpoken` (wave 157, 157G round 2) receives the FULL text we returned — exactly what D-ID will speak — once the stream
// ends (also after an error mid-stream: whatever was sent was spoken). It books the reply's ElevenLabs characters when the
// live agent speaks through our key; it never changes what is streamed.
function streamAsOpenAiSse(result: Awaited<ReturnType<typeof streamTextRouted>>, modelLabel: string, onSpoken?: (text: string) => Promise<unknown>): Response {
  const encoder = new TextEncoder()
  const chunkId = `chatcmpl-${Date.now().toString(36)}`
  const created = Math.floor(Date.now() / 1000)
  const out = new ReadableStream({
    async start(controller) {
      let spoken = ""
      try {
        for await (const delta of result.textStream) {
          spoken += delta
          const chunk = {
            id: chunkId,
            object: "chat.completion.chunk",
            created,
            model: modelLabel,
            choices: [{ index: 0, delta: { content: delta }, finish_reason: null }],
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(chunk)}\n\n`))
        }
        const finalChunk = {
          id: chunkId,
          object: "chat.completion.chunk",
          created,
          model: modelLabel,
          choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
        }
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(finalChunk)}\n\n`))
        controller.enqueue(encoder.encode("data: [DONE]\n\n"))
      } catch (e) {
        controller.enqueue(
          encoder.encode(`data: ${JSON.stringify({ error: String(e) })}\n\n`),
        )
      } finally {
        if (onSpoken && spoken.length > 0) await onSpoken(spoken).catch(() => {})
        controller.close()
      }
    },
  })
  return new Response(out, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  })
}

// ─── Escalation ─────────────────────────────────────────────────────────────

const ESCALATION_KEYWORDS = [
  "urgent", "emergency", "need agent", "call me", "speak to someone",
  "scared", "worried", "panicking", "deal is falling", "losing the house",
  "pulling out", "back out", "cancel", "sue", "lawsuit",
]

function detectsEscalation(text: string): boolean {
  const lower = text.toLowerCase()
  return ESCALATION_KEYWORDS.some((k) => lower.includes(k))
}

async function notifyAgentOfEscalation(params: {
  agentUserId: string | null
  brokerageId: string
  contactId: string | null
  contactName: string
  latestText: string
  source: "portal" | "embed"
}) {
  if (!params.agentUserId) return
  const supabase = createServiceClient()
  await sentinelWrite(supabase, supabase.from("notifications").insert({
    user_id: params.agentUserId,
    brokerage_id: params.brokerageId,
    type: params.source === "portal" ? "portal_ai_escalation" : "embed_ai_escalation",
    title: `${params.contactName} needs immediate attention`,
    body: `Live AI (${params.source}) escalation. Last message: "${params.latestText.slice(0, 200)}"`,
    entity_type: params.contactId ? "contact" : null,
    entity_id: params.contactId,
    priority: "high",
  }), { table: "notifications", flow: "route_notify", brokerageId: params.brokerageId, reason: "in-app notification — a lost row is a missed bell, never the business write it follows" })
}

// ─── Context loader — portal-rich (contact known) ──────────────────────────

interface ContactContext {
  contactName: string
  brokerageId: string | null
  agentId: string | null
  agentUserId: string | null
  contactType: string | null
  /** contacts.contact_persona — read by resolveToolPersona (lib/ai-isa/persona-tool-
   *  policy.ts) alongside contactType/homeOwnerStatus to pick the AI-tool persona. */
  contactPersona: string | null
  homeOwnerStatus: string | null
  buyerStage: string | null
  activeTransaction: any | null
  visibleMilestones: any[]
  activeListing: any | null
}

async function loadContactContext(contactId: string): Promise<ContactContext | null> {
  const supabase = createServiceClient()

  const { data: contact } = await supabase
    .from("contacts")
    .select("id, first_name, last_name, brokerage_id, agent_id, contact_type, contact_persona, buyer_stage, home_owner_status")
    .eq("id", contactId)
    .maybeSingle()

  if (!contact) return null

  let agentUserId: string | null = null
  if (contact.agent_id) {
    const { data: agent } = await supabase
      .from("agents").select("user_id").eq("id", contact.agent_id).maybeSingle()
    agentUserId = agent?.user_id ?? null
  }

  const { data: txn } = await supabase
    .from("transactions")
    .select("id, status, stage, deal_type, close_date, property_address")
    .eq("contact_id", contactId)
    .in("status", ["under_contract", "active"])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  let visibleMilestones: any[] = []
  if (txn?.id) {
    const { data: ms } = await supabase
      .from("transaction_milestones")
      .select("title, status, target_date, description")
      .eq("transaction_id", txn.id)
      .eq("is_client_visible", true)
      .order("target_date", { ascending: true })
    visibleMilestones = ms ?? []
  }

  const { data: listing } = await supabase
    .from("listings")
    .select("address, city, state, status, current_stage:lifecycle_stage, list_price")
    .eq("contact_id", contactId)
    .in("status", ["active", "coming_soon", "pending"])
    // C12 (wave 147, lane 147F — ruling 8): the avatar never presents an ARCHIVED listing as the person's current one.
    .is("deleted_at", null)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  return {
    contactName: contact.first_name ?? "there",
    brokerageId: contact.brokerage_id,
    agentId: contact.agent_id,
    agentUserId,
    contactType: contact.contact_type,
    contactPersona: contact.contact_persona ?? null,
    homeOwnerStatus: contact.home_owner_status ?? null,
    buyerStage: contact.buyer_stage,
    activeTransaction: txn,
    visibleMilestones,
    activeListing: listing,
  }
}

// ─── Context loader — anonymous (embed/website, no contact yet) ───────────

interface EmbedContext {
  brokerageId: string
  agentId: string | null
  agentUserId: string | null
  /** Written by /api/embed/capture the moment the visitor identifies
   *  themselves mid-conversation — read here so a captured lead gets the rich
   *  contact context on their VERY NEXT turn without the client having to
   *  resend a marker. */
  contactId: string | null
  /** Z16 (wave 159 round Z): the session the door minted, as it recorded it — ended or not, which twin it showed, on which site,
   *  and the metering row a withdrawn grant closes. */
  endedAt: string | null
  twinId: string | null
  grantDomain: string | null
  liveSessionId: string | null
  metadata: Record<string, unknown>
}

/** PURE — the website a session's grant must name, derived exactly as the embed door derived it at mint (app/api/embed/session:
 *  a verified-domain proof names its host; the platform's own site names the judged origin's hostname). */
function embedGrantDomain(metadata: Record<string, unknown>, origin: string | null): string | null {
  const proof = typeof metadata.origin_proof === "string" ? metadata.origin_proof : ""
  if (proof.startsWith("verified:") && proof.length > "verified:".length) return proof.slice("verified:".length)
  if (!origin) return null
  try { return new URL(origin).hostname } catch { return null }
}

async function loadEmbedContext(embedSessionId: string): Promise<EmbedContext | null> {
  const supabase = createServiceClient()
  const { data: session } = await supabase
    .from("embed_sessions")
    .select("brokerage_id, contact_id, embed_widget_id, ended_at, origin, metadata")
    .eq("id", embedSessionId)
    .maybeSingle()
  if (!session?.brokerage_id) return null
  const metadata = session.metadata && typeof session.metadata === "object" && !Array.isArray(session.metadata) ? (session.metadata as Record<string, unknown>) : {}

  let agentId: string | null = null
  let widgetTwinId: string | null = null
  if (session.embed_widget_id) {
    const { data: w } = await supabase
      .from("embed_widgets").select("agent_id, default_twin_id").eq("id", session.embed_widget_id).eq("brokerage_id", session.brokerage_id).maybeSingle()
    agentId = w?.agent_id ?? null
    widgetTwinId = w?.default_twin_id ?? null
  }
  let agentUserId: string | null = null
  if (agentId) {
    const { data: a } = await supabase.from("agents").select("user_id").eq("id", agentId).maybeSingle()
    agentUserId = a?.user_id ?? null
  }
  const recordedTwin = typeof metadata.twin_id === "string" && metadata.twin_id ? metadata.twin_id : null
  const liveSessionId = typeof metadata.live_session_id === "string" && metadata.live_session_id ? metadata.live_session_id : null
  return {
    brokerageId: session.brokerage_id, agentId, agentUserId, contactId: session.contact_id ?? null,
    endedAt: (session.ended_at as string | null) ?? null,
    // The twin the door recorded at mint; a session minted before it recorded one falls back to the door's own rule (the pinned
    // twin, else the agent's default twin — read by decideLiveAgentSpeech's faceOfSessionTwin).
    twinId: recordedTwin ?? widgetTwinId,
    grantDomain: embedGrantDomain(metadata, (session.origin as string | null) ?? null),
    liveSessionId,
    metadata,
  }
}

// ─── System prompt ──────────────────────────────────────────────────────────

function buildSystemPrompt(input: {
  contactName: string
  isAnonymous: boolean
  ctx: ContactContext | null
  brandVoiceBlock: string
  toolPersona: ToolPersona
  brand?: BrandPlaybookContext | null
  /** Lane 99B: the contact's compiled memory (null for an anonymous visitor / a lead). */
  memory?: ContactMemoryForPrompt | null
}): string {
  const lines: string[] = [
    input.isAnonymous
      ? `You are speaking with a visitor on the brokerage's live chat/video assistant. You do not yet know their name — ask for it naturally if it would help.`
      : `You are speaking with ${input.contactName} on their real estate client portal.`,
    "Keep replies short, warm, and natural — this is a face-to-face video conversation, not a chat window. Two or three sentences usually.",
    "",
    "RULES:",
    "- Only discuss information from the context below.",
    "- Never reveal: internal agent notes, hidden milestones, compliance items, agent-only tasks, or any data not in this context.",
    "- If asked about something not in your context, say: \"Your agent can clarify that for you.\"",
    "- Do not give legal, tax, or financial advice. Recommend consulting a professional.",
    "- Do not promise specific closing dates or guaranteed outcomes.",
    "- If the contact seems urgent or distressed, reassure them and let them know their agent will be notified right away.",
    "",
  ]

  const ctx = input.ctx
  if (ctx?.activeTransaction) {
    lines.push("ACTIVE TRANSACTION:")
    lines.push(`  Property: ${ctx.activeTransaction.property_address ?? "your property"}`)
    lines.push(`  Status: ${ctx.activeTransaction.status}`)
    lines.push(`  Stage: ${ctx.activeTransaction.stage ?? "in progress"}`)
    if (ctx.activeTransaction.close_date) lines.push(`  Target close: ${ctx.activeTransaction.close_date}`)
    lines.push("")
    lines.push("VISIBLE MILESTONES (the only milestones you may discuss):")
    if (ctx.visibleMilestones.length) {
      for (const m of ctx.visibleMilestones) {
        lines.push(`  - ${m.title}: ${m.status}${m.target_date ? " (" + m.target_date + ")" : ""}${m.description ? " — " + m.description : ""}`)
      }
    } else {
      lines.push("  No milestones available yet.")
    }
    lines.push("")
  }

  if (ctx?.activeListing) {
    lines.push("ACTIVE LISTING:")
    lines.push(`  Address: ${ctx.activeListing.address}, ${ctx.activeListing.city}, ${ctx.activeListing.state}`)
    lines.push(`  Status: ${ctx.activeListing.status}`)
    lines.push(`  Stage: ${ctx.activeListing.current_stage ?? "listed"}`)
    if (ctx.activeListing.list_price) lines.push(`  List price: $${Number(ctx.activeListing.list_price).toLocaleString()}`)
    lines.push("")
  }

  // THE SURVIVOR (§6) — brand voice, FAQ, objection handling, brokerage
  // knowledge-base RAG, and (when a contact is known) contact notes + extended
  // memory. This used to be a narrower, hand-rolled "BRAND VOICE GUIDANCE"
  // bullet list built from applyBrandVoice's advisory notes only; that call
  // site is retired in favor of lib/ai-isa/brand-voice-prompt.ts, the same
  // module inbound-email drafting and outbound engagement already use, so the
  // live avatar and every other AI rail answer from ONE resolved identity.
  if (input.brandVoiceBlock.trim()) {
    lines.push("BRAND VOICE, FAQ & KNOWLEDGE:")
    lines.push(input.brandVoiceBlock)
    lines.push("")
  }

  // REALISM (owner ruling, wave 55/57) — folded in on every turn, not just
  // checked after the fact.
  lines.push(SPOKEN_REALISM_DIRECTIVE)

  // Lane 74B — the shared qualification playbook (CLAUDE.md §6). No
  // active transaction/listing bound yet is exactly when this surface
  // should be doing qualification work (contact info, intent, persona,
  // property address, criteria, timeline, financing) rather than only
  // servicing an existing deal.
  // Lane 99B — the contact's memory (current facts only + the re-confirm cue).
  const memorySection = contactMemoryPromptSection(input.memory)
  if (memorySection) {
    lines.push("")
    lines.push(memorySection)
  }

  if (!input.ctx?.activeTransaction && !input.ctx?.activeListing) {
    lines.push("")
    lines.push(buildQualificationPrompt({ surface: "did_avatar", persona: input.toolPersona, brand: input.brand, known: { hasContactInfo: !input.isAnonymous, memory: input.memory?.spine ?? null } }))
  }

  return lines.join("\n")
}

// ─── Handler ────────────────────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  if (!checkAuth(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const gatewayKey = process.env.AI_GATEWAY_API_KEY
  if (!gatewayKey) return NextResponse.json({ error: "AI_GATEWAY_API_KEY not configured" }, { status: 503 })

  const body = await request.json().catch(() => null) as
    | { model?: string; messages?: any[]; stream?: boolean; speech_leg?: string }
    | null

  if (!body?.messages?.length) {
    return NextResponse.json({ error: "messages required" }, { status: 400 })
  }

  const markers = extractMarkers(body.messages)
  const { cleaned } = markers
  // R2C-02: one value per kind; two different contacts / sessions in one conversation is refused, never guessed at.
  if (markers.contactIds.length > 1 || markers.embedSessionIds.length > 1 || markers.platformLiveSessionIds.length > 1) {
    return NextResponse.json({ error: "conflicting context markers" }, { status: 400 })
  }
  const embedSessionId: string | null = markers.embedSessionIds[0] ?? null
  const platformLiveSessionId: string | null = markers.platformLiveSessionIds[0] ?? null
  // With an embed session, the ONLY contact reachable is that session's own (embed_sessions.contact_id, written by
  // /api/embed/capture) — a contact marker beside it is ignored, whoever typed it.
  const markerContactId: string | null = embedSessionId ? null : (markers.contactIds[0] ?? null)
  const anyContactMarker = markers.contactIds.length > 0

  // PLATFORM deployment (lane 77B) — its own marker, and ONLY its own: a
  // payload that mixes a platform marker with a tenant marker is refused
  // rather than guessed at.
  if (platformLiveSessionId) {
    if (anyContactMarker || embedSessionId) {
      return NextResponse.json({ error: "conflicting context markers" }, { status: 400 })
    }
    return handlePlatformTurn({ liveSessionId: platformLiveSessionId, cleaned, modelLabel: body.model })
  }

  // FAIL CLOSED (#187): a turn carrying NEITHER marker is refused, never
  // served uncapped. D-ID sends no metadata of its own — a CTX marker our
  // widgets prefix is the ONLY tenant handle in the payload, and every turn
  // carries the full history so a marker sent once rides along on all of them.
  if (!markerContactId && !embedSessionId) {
    return NextResponse.json({ error: "context marker required" }, { status: 400 })
  }

  let ctx: ContactContext | null = null
  let embedCtx: EmbedContext | null = null
  let resolvedContactId = markerContactId
  // The contact an embed session's capture linked — used ONLY to tell the agent who escalated (below), never to load a byte
  // about that contact into the conversation.
  let embedLinkedContactId: string | null = null

  if (embedSessionId) {
    embedCtx = await loadEmbedContext(embedSessionId)
    if (!embedCtx) return NextResponse.json({ error: "unresolvable session" }, { status: 403 })
    // Z16 (wave 159 round Z): an ENDED session takes no turn — a withdrawn grant ends it (endLiveSessionOnRefusal below), and an
    // end is sticky. The door stamps ended_at only on a mint that failed, so no live conversation is ever refused by this.
    if (embedCtx.endedAt) return liveTurnEndedResponse("session_ended")
    // WAVE 159 round Y (lane Y7A — G159-N16 "a forged public key cannot read client data"). An embed session is a PUBLIC door:
    // its contact link is written by /api/embed/capture, which dedups a visitor-CLAIMED email or phone onto an existing
    // contact. Loading that contact here (as this used to — resolvedContactId = embedCtx.contactId) recited the claimed
    // person's open transaction (address, status, closing date), milestones and active listing, and scoped the brand
    // notes, the playbook and the free tools to them — to whoever typed their email on a public website. The embed visitor
    // now talks as ANONYMOUS on every turn: no contact context, no contact-scoped notes, tools or memory. A known client gets
    // their own data through the authenticated portal door (the contact marker + its server-minted live session, below).
    embedLinkedContactId = embedCtx.contactId
    resolvedContactId = null
  }

  // R2C-02: a contact marker with no embed session is honoured only beside the server record the authenticated portal door
  // minted for that contact (an open, fresh portal live session). Its tenant is the session's.
  let sessionTenant: string | null = embedCtx?.brokerageId ?? null
  let portalSession: { id: string; brokerageId: string; agentId: string | null; provider: string | null } | null = null
  if (!embedSessionId && markerContactId) {
    const portal = await portalLiveSessionForContact(markerContactId)
    if (!portal) return NextResponse.json({ error: "unresolvable session" }, { status: 403 })
    portalSession = portal
    sessionTenant = portal.brokerageId
  }

  if (resolvedContactId) {
    ctx = await loadContactContext(resolvedContactId)
  }

  // THE TENANT IS THE SESSION'S (R2C-02), never the contact row's; a contact in another tenant is refused.
  const brokerageId = sessionTenant
  if (!brokerageId || (ctx && ctx.brokerageId !== brokerageId)) {
    return NextResponse.json({ error: "unresolvable tenant" }, { status: 403 })
  }
  const agentId = ctx?.agentId ?? embedCtx?.agentId ?? null
  const agentUserId = ctx?.agentUserId ?? embedCtx?.agentUserId ?? null
  const contactName = ctx?.contactName ?? "there"
  const isAnonymous = !ctx

  // ── THE FACE AND THE VOICE, RE-ASKED AT THIS OUTPUT BOUNDARY (wave 157 157G round 2; wave 159 round Z, lane ZB — Z16) ─────
  // A clone speaks only under its owner's recorded, un-withdrawn consent, and a twin's FACE appears only under its owner's live
  // grant for `live_avatar_agent` in this place (lib/did/speech-route.ts decideLiveAgentSpeech — the same rules as a render).
  // Until Z16 this turn asked the VOICE only: a withdrawn face grant kept an open session talking until the visitor left. Both
  // are asked now, on EVERY turn (each D-ID Agents turn and each Simli relay turn reaches this one brain), BEFORE any context,
  // memory, tool or model is touched. Portal: the face the portal door opened for the session's agent (faceOfSessionTwin).
  // Website: the twin the embed door recorded, on the site the session was minted for. A refusal speaks NOTHING — any text
  // returned here would be spoken in that voice over that face — and closes the session (endLiveSessionOnRefusal).
  // WAVE 159 round Z (lane ZRA, A6): except a refusal that only says a record could not be READ right now (isSpeechReadUnavailable
  // — an ownership read, a consent or grant ledger read). That turn speaks nothing too, but the session stays OPEN: a transient
  // read error is not the owner's withdrawal, and ending the session for good on one punished the visitor for an outage.
  // WAVE 159 Dec 23 round B (lane MD2d, P1-1): a SIMLI session shows a face made from the agent's photo, so every turn also asks
  // the agent's on-camera consent (decideLiveAgentSpeech requireOnCameraConsent) — a withdrawal stops it at this boundary. Simli
  // is read from the session's own record (the portal row's provider; the website session's face_render_provider stamp, written
  // by app/api/embed/session) and from the Simli relay's turn marker — any one of them is enough.
  const simliFace = portalSession?.provider === "simli" || embedCtx?.metadata?.face_render_provider === "simli" || body.speech_leg === "self_tts"
  const { decideLiveAgentSpeech, honestPromptForVoice, isSpeechReadUnavailable } = await import("@/lib/did/speech-route")
  const speech = embedCtx
    ? await decideEmbedTurnSpeech(embedCtx, brokerageId, { simliFace })
    : await decideLiveAgentSpeech(createServiceClient(), { agentId: portalSession?.agentId ?? agentId ?? null, tenantId: brokerageId, faceOfSessionTwin: true, ...(simliFace ? { requireOnCameraConsent: true } : {}) })
  if (!speech.ok) {
    if (isSpeechReadUnavailable(speech.code)) return liveTurnHeldResponse(speech.code)
    return endLiveSessionOnRefusal({
      brokerageId, code: speech.code, detail: speech.tenantMessage,
      portalSessionId: portalSession?.id ?? null, embedSessionId, embedCtx,
    })
  }

  const latestUserText = [...cleaned].reverse()
    .find((m) => m.role === "user")?.content ?? ""

  const brand = await loadBrandVoicePrompt({
    brokerageId,
    agentId: agentId ?? undefined,
    managerKey: "ai_isa",
    knowledgeQuery: latestUserText || undefined,
    contactId: resolvedContactId ?? undefined,
  }).catch(() => ({ systemBlock: "" }))

  // Persona DERIVED from the CALLER (resolveToolPersona) — resolved HERE
  // (before the system prompt) so buildSystemPrompt can mount the shared
  // qualification playbook persona-flavored (lane 74B).
  const toolPersona = resolveToolPersona({
    contactType: ctx?.contactType ?? null,
    contactPersona: ctx?.contactPersona ?? null,
    homeOwnerStatus: ctx?.homeOwnerStatus ?? null,
  })

  // Wave 75 — business processes/SOPs, brand KB, office hours, service
  // areas. `omitVoiceBlock: true` because `brandVoiceBlock` above ALREADY
  // carries the brand-voice cascade text — never restated twice in one
  // prompt. (loadBrandPlaybookContext's own 60s cache absorbs the cost of
  // the brand-voice query it re-runs internally — the fallback shape `brand`
  // degrades to above has no full BrandVoicePromptResult to pass through as
  // `preloadedVoice`.)
  const brandPlaybook = await loadBrandPlaybookContext({
    brokerageId, agentId: agentId ?? null, contactId: resolvedContactId ?? null,
    omitVoiceBlock: true,
    knowledgeQuery: latestUserText || null,
  }).catch(() => null)

  // Lane 99B — memory read on the SAME spine the portal reads, for the KNOWN-contact
  // deployment (portal/website [[CTX:contactId]] marker) only. A PUBLIC embed session
  // is excluded: its contact link comes from /api/embed/capture → captureContact,
  // which dedups a visitor-CLAIMED email/phone onto an existing contact, so reading
  // memory there would recite one person's facts to whoever typed their email.
  // Anonymous visitor / lead: none. Tenant predicate = the contact's brokerage.
  const contactMemory = await loadContactMemoryForPrompt({
    contactId: ctx && !embedSessionId ? resolvedContactId : null,
    brokerageId: ctx?.brokerageId ?? null,
  })

  const systemPrompt = buildSystemPrompt({
    contactName, isAnonymous, ctx, brandVoiceBlock: brand.systemBlock ?? "", toolPersona, brand: brandPlaybook,
    memory: contactMemory,
  })

  if (latestUserText && detectsEscalation(latestUserText)) {
    notifyAgentOfEscalation({
      agentUserId, brokerageId, contactId: resolvedContactId ?? embedLinkedContactId, contactName,
      latestText: latestUserText, source: isAnonymous ? "embed" : "portal",
    }).catch(() => {})
  }

  // ── BatchData/RentCast property-intelligence tools (wave 71, widened 73B) ──
  // Persona DERIVED from the CALLER (the resolved contact's own contact_type/
  // contact_persona/home_owner_status — resolveToolPersona, lib/ai-isa/persona-
  // tool-policy.ts), never a request body (CLAUDE.md §4). An anonymous visitor
  // (no ctx) has none of those columns and resolves to the 'buyer' default —
  // the SAME default posture lib/campaigns/contact-sources.ts already
  // documents ("an unknown type is treated as a buyer rather than dropped").
  // conversationKey scopes the page-before-preview/count ordering rule and the
  // per-persona spend budget to THIS live-avatar conversation across turns —
  // embedSessionId when the visitor is still anonymous (stable across their
  // whole embed session), else the resolved contactId. Gated: {} when
  // BatchData's MCP is unconfigured (batchDataIsaTools resolves the SAME
  // token lib/external/batchdata-mcp.ts itself uses), so a deployment with no
  // BatchData token streams exactly as before.
  const conversationKey = embedSessionId ?? resolvedContactId ?? brokerageId
  const batchDataTools = await batchDataIsaTools({
    brokerageId,
    userId: agentUserId,
    agentId,
    persona: toolPersona,
    conversationKey,
    contactId: resolvedContactId ?? null,
  })
  const rentCastTools = filterRentCastToolsForPersona(
    await rentCastMcpTools({ brokerageId, userId: agentUserId }),
    toolPersona,
  )
  const freeTools = await buildCustomerFreeTools({
    brokerageId,
    contactId: resolvedContactId ?? null,
    agentId,
    persona: toolPersona,
  })

  // ── THE VOICE THIS REPLY WILL BE SPOKEN IN (wave 157, lane 157G round 2) ─
  // Decided above, at the top of the turn (Z16: face and voice together). When the agent speaks through OUR ElevenLabs key, the
  // budget is asked BEFORE the reply is written and the reply's characters are booked once per turn
  // (lib/did/live-session-metering.ts bookLiveAgentSpokenReply); a voice D-ID speaks from its own catalogue books nothing.
  // WAVE 159 (Y8, DG-02): a STOCK voice discloses automation and never speaks AS the agent — the "never say you're an AI / you
  // are the agent" line is removed from this turn's prompt and the honest lines added (lib/did/speech-route.ts
  // honestPromptForVoice). A clone its owner granted keeps the prompt unchanged.
  const turnSystemPrompt = honestPromptForVoice(systemPrompt, { mayPresentAsAgent: speech.presentation?.mayPresentAsAgent === true, agentName: null })
  let onSpoken: ((text: string) => Promise<unknown>) | undefined
  // WAVE 159 (159M): `speech_leg: "self_tts"` is sent ONLY by our own Simli relay (app/api/live-agent/simli-turn — it holds the
  // same key this door just checked). On that leg D-ID never speaks the reply: the browser has it synthesized by
  // /api/internal/voice-tts, whose paid door books the characters actually spoken. Booking them here too charged every Simli
  // turn in a cloned voice twice. The consent gate above still ran; only the phantom D-ID booking (and its pre-flight) is
  // skipped.
  const speaksThroughDid = body.speech_leg !== "self_tts"
  if (speech.speaksThroughOurKey && speaksThroughDid) {
    const { preflightLiveAgentSpeech, bookLiveAgentSpokenReply } = await import("@/lib/did/live-session-metering")
    const budget = await preflightLiveAgentSpeech(brokerageId)
    if (!budget.allowed) return NextResponse.json({ error: "This month's vendor budget is used up — the live agent's voice is paused.", budgetExceeded: true }, { status: 402 })
    const { createHash } = await import("node:crypto")
    // ONE booking per turn: the turn is its conversation plus its exact history (a D-ID retry resends the same payload).
    const turnKey = `did_live_turn:${brokerageId}:${createHash("sha256").update(JSON.stringify([conversationKey, speech.voiceId, cleaned.map((m) => [m.role, String(m.content ?? "")])])).digest("hex").slice(0, 40)}`
    onSpoken = (text) => bookLiveAgentSpokenReply({ brokerageId, text, voiceId: speech.voiceId, idempotencyKey: turnKey, surface: "tenant", preflight: budget })
  }

  // ── Stream via the routed entry ─────────────────────────────────────────
  const { model: routedModel } = selectModelForTask("live_avatar_conversation")
  let result: Awaited<ReturnType<typeof streamTextRouted>>
  try {
    result = await streamTextRouted({
      feature: "live_avatar_conversation",
      system: turnSystemPrompt,
      messages: cleaned
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: String(m.content ?? "") })),
      temperature: 0.7,
      // Lane 74B — cost-ranked order + need-dedup (selectToolsForPersona).
      // Wave 98 (98C): narrowed by the tenant's AUTHORITY LADDER rung for the persona agent.
      tools: selectToolsForPersona({ ...freeTools, ...batchDataTools, ...rentCastTools }, {
        authorityLevel: await (await import("@/lib/managers/autonomy-gate")).resolveAgentAuthorityLevel(brokerageId, "ai_isa"),
      }),
      maxSteps: 5,
      userId: agentUserId,
      brokerageId,
      agentId,
      // wave 60 §3.2 ("instrument the turn") — same managerKey brand-voice
      // resolution above already uses, so this ai_tool_usage row and the
      // brand-voice load it prices both attribute to the manager that owns
      // the live-avatar moment. streamTextRouted stamps wall-clock latency
      // (execution_time_ms) on the row automatically.
      manager: "ai_isa",
    })
  } catch (err) {
    if (err instanceof AIFairUseError) {
      return NextResponse.json({ error: err.message }, { status: 429 })
    }
    throw err
  }

  // ── Wrap AI SDK text deltas in OpenAI chat-completion SSE format ────────
  return streamAsOpenAiSse(result, body.model ?? routedModel, onSpoken)
}

// ─── Z16 (wave 159 round Z, lane ZB): the per-turn grant decision for a WEBSITE session, and the end a refusal makes ─────────

/** What a visitor's client receives when a turn is refused: no speech, no persona, no reason that belongs to the twin's owner. */
const LIVE_TURN_ENDED_MESSAGE = "This live conversation has ended. You can keep chatting by text, or contact the office directly."

function liveTurnEndedResponse(code: string): Response {
  return NextResponse.json({ error: LIVE_TURN_ENDED_MESSAGE, refused: code, terminated: true }, { status: 403 })
}

/** A6 (wave 159 round Z, lane ZRA): what a visitor's client receives when a turn is held on a read that could not be made. */
const LIVE_TURN_HELD_MESSAGE = "The live agent couldn't confirm its voice and face just now, so it said nothing. Please try again in a moment."

/**
 * A6: the turn speaks NOTHING (no model, no tool, no memory was touched — this returns before them) and the session is NOT
 * closed: no row is stamped ended, nothing is billed to now. The response is the route's refusal shape with `terminated: false`,
 * so the Simli relay (app/api/live-agent/simli-turn) does not close its row either (it closes only on `terminated: true`).
 */
function liveTurnHeldResponse(code: string): Response {
  console.warn(`[custom-llm] A6 live turn held (${code}) — a record could not be read; nothing spoken, the session stays open`)
  return NextResponse.json({ error: LIVE_TURN_HELD_MESSAGE, refused: code, terminated: false }, { status: 403 })
}

/**
 * The face and voice a WEBSITE session shows, re-asked exactly as the embed door asked them at mint (app/api/embed/session): the
 * twin it recorded (else the widget's pinned twin), its voice and its D-ID face, judged for `live_avatar_agent` on the site the
 * session was minted for, for the public. The twin row is read IN THE SESSION'S TENANT — another tenant's twin (or its grant)
 * never satisfies; a twin that is gone refuses. A session with no twin named falls back to the agent's default twin, read by
 * decideLiveAgentSpeech itself (faceOfSessionTwin), never re-derived here.
 */
async function decideEmbedTurnSpeech(embedCtx: EmbedContext, brokerageId: string, o: { simliFace?: boolean } = {}) {
  const svc = createServiceClient()
  const { decideLiveAgentSpeech } = await import("@/lib/did/speech-route")
  const context = { channel: "website_embed" as const, domain: embedCtx.grantDomain, recipientClass: "public" as const }
  const onCamera = o.simliFace ? { requireOnCameraConsent: true } : {}
  if (embedCtx.twinId) {
    const { data: twin, error } = await svc
      .from("agent_avatar_assets").select("agent_id, did_avatar_id, voice_id").eq("id", embedCtx.twinId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false as const, code: "voice_ownership_unreadable" as const, tenantMessage: "The live agent's twin couldn't be confirmed right now, so it said nothing this turn. Please try again in a moment." }
    if (!twin?.did_avatar_id) return { ok: false as const, code: "likeness_not_allowed" as const, tenantMessage: "This website chat's twin is no longer set up (it was removed or moved), so the live session stopped. Nothing more was spoken or charged." }
    return decideLiveAgentSpeech(svc, { agentId: twin.agent_id ?? null, tenantId: brokerageId, voiceId: twin.voice_id ?? null, likenessId: twin.did_avatar_id, context, ...onCamera })
  }
  return decideLiveAgentSpeech(svc, { agentId: embedCtx.agentId, tenantId: brokerageId, context, faceOfSessionTwin: true, ...onCamera })
}

/**
 * A refused turn ENDS its session (Z16): the portal row, or the website session plus the metering row the door recorded on it,
 * closed through lib/did/live-session-metering.ts terminateLiveAgentSession (billing to now, the reason on the row). Every
 * close is tenant-pinned and counted; a close that cannot be written is said, and the turn is refused all the same — the
 * refusal never depends on the close.
 */
async function endLiveSessionOnRefusal(input: {
  brokerageId: string; code: string; detail: string
  portalSessionId: string | null; embedSessionId: string | null; embedCtx: EmbedContext | null
}): Promise<Response> {
  const reason = { code: input.code, detail: input.detail }
  const { terminateLiveAgentSession } = await import("@/lib/did/live-session-metering")
  const svc = createServiceClient()
  const closeRow = async (id: string | null) => {
    if (!id) return
    const r = await terminateLiveAgentSession(id, reason, svc).catch((e) => ({ ok: false as const, terminated: false, error: String(e) }))
    if (!r.ok) console.error(`[custom-llm] Z16 live session ${id} refused on a withdrawn grant but NOT closed: ${r.error}`)
  }
  await closeRow(input.portalSessionId)
  if (input.embedSessionId && input.embedCtx) {
    const { data, error } = await svc.from("embed_sessions")
      .update({ ended_at: new Date().toISOString(), metadata: { ...input.embedCtx.metadata, terminated_reason: input.code, terminated_detail: input.detail.slice(0, 300), terminated_at: new Date().toISOString() } })
      .eq("id", input.embedSessionId).eq("brokerage_id", input.brokerageId).is("ended_at", null).select("id")
    if (error) console.error(`[custom-llm] Z16 website session ${input.embedSessionId} refused on a withdrawn grant but NOT ended: ${error.message}`)
    else if (!data?.length) console.warn(`[custom-llm] Z16 website session ${input.embedSessionId} was already ended`)
    await closeRow(input.embedCtx.liveSessionId)
  }
  console.warn(`[custom-llm] Z16 live turn refused (${input.code}) — session ended, nothing spoken`)
  return liveTurnEndedResponse(input.code)
}

// ─── PLATFORM deployment (lane 77B) ─────────────────────────────────────────
// Declared AFTER the tenant handler on purpose: scripts/stream-routing-
// simulator.ts anchors the tenant deployment's fail-closed gates on the FIRST
// streamTextRouted( call in this file, and the platform branch has its own
// gate (an unresolvable platform session is refused 403 before its stream —
// scripts/platform-live-agent-guard.ts). Function declarations hoist; the
// derived constant below is only read at call time.

/** The spoken-delivery rules, DERIVED from the one realism directive
 *  (lib/video/realism-profile.ts) minus its rule 3 — "never refer to yourself
 *  as an AI" — because the platform agent is the AI product being demoed and
 *  the platform prompt requires it to say so when asked. Never a second
 *  restatement of the delivery rules (CLAUDE.md §6). */
const PLATFORM_SPOKEN_DELIVERY = SPOKEN_REALISM_DIRECTIVE
  .split("\n")
  .filter((line) => !/^3\./.test(line))
  .join("\n")

async function handlePlatformTurn(params: { liveSessionId: string; cleaned: any[]; modelLabel: string | undefined }): Promise<Response> {
  const supabase = createServiceClient()
  // FAIL CLOSED — an ACTIVE platform metering row, under the platform's own
  // brokerage; a tenant's embed row or an ended session never resolves here.
  const session = await resolvePlatformLiveSession(supabase, params.liveSessionId)
  if (!session) return NextResponse.json({ error: "unresolvable platform session" }, { status: 403 })

  const ctx = await resolvePlatformReceptionContext(supabase, { requireTwilio: false })
  if (!ctx) return NextResponse.json({ error: "platform assistant unavailable" }, { status: 503 })

  const { systemPrompt } = buildPlatformReceptionPrompt({
    brandName: ctx.brandName, tagline: ctx.tagline, tierLines: ctx.tierLines, hasTransfer: false,
    voicePitch: ctx.voicePitch, receptionGreeting: ctx.receptionGreeting, brand: ctx.brand, channel: "live",
  })
  // THE ONE prospect tool bundle — FAQ lookup + save / demo slots / book demo /
  // signup link / human / start_subscription / show_product_demo. Identity is
  // whatever email the prospect gives, resolved through the ONE writer; no
  // phone (no caller ID on a web session), no prospect id from the payload.
  const tools = await platformReceptionTools({
    source: "web:live_agent", phone: null, prospectId: null, callId: null,
    brand: ctx.productBrand, hasLiveTransfer: false,
  })

  const { model: routedModel } = selectModelForTask("live_avatar_conversation")
  let result: Awaited<ReturnType<typeof streamTextRouted>>
  try {
    result = await streamTextRouted({
      feature: "live_avatar_conversation",
      system: `${systemPrompt}\n\n${PLATFORM_PROSPECT_TOOL_GUIDANCE}\n\n${PLATFORM_SPOKEN_DELIVERY}\n(The honesty rule above wins over any line here: you ARE an AI and say so when asked.)`,
      messages: params.cleaned
        .filter((m) => m.role !== "system")
        .map((m) => ({ role: m.role, content: String(m.content ?? "") })),
      temperature: 0.6,
      tools,
      maxSteps: 5,
      // No tenant: uncapped platform traffic (the ACTIVE platform metering row
      // above is its gate). LEDGER (lane 86D): the old note here said "booked
      // under the data_steward manager on ai_tool_usage" — with brokerageId
      // null it was booked nowhere. platformPaid lands it as a platform_paid
      // row (m668), the SAME posture the prospect chat now takes.
      userId: null,
      brokerageId: null,
      agentId: null,
      manager: "data_steward",
      platformPaid: true,
    })
  } catch (err) {
    if (err instanceof AIFairUseError) return NextResponse.json({ error: err.message }, { status: 429 })
    throw err
  }
  // The PLATFORM's own live agent (its voice is the platform brand kit's): booked platform-paid, no tenant ceiling, under
  // the same predicate — a clone handed our key books its characters, a catalogue voice books nothing (wave 157, 157G).
  const { liveAgentSpeaksThroughOurKey } = await import("@/lib/did/speech-route")
  const { loadPlatformLiveAgentConfig } = await import("@/lib/did/platform-live-agent")
  const platformVoice = (await loadPlatformLiveAgentConfig(supabase).catch(() => null))?.voiceId ?? null
  let onSpoken: ((text: string) => Promise<unknown>) | undefined
  if (liveAgentSpeaksThroughOurKey(platformVoice)) {
    const { bookLiveAgentSpokenReply } = await import("@/lib/did/live-session-metering")
    const { createHash } = await import("node:crypto")
    const turnKey = `did_live_turn:platform:${createHash("sha256").update(JSON.stringify([params.liveSessionId, platformVoice, params.cleaned.map((m) => [m.role, String(m.content ?? "")])])).digest("hex").slice(0, 40)}`
    onSpoken = (text) => bookLiveAgentSpokenReply({ brokerageId: null, text, voiceId: platformVoice, idempotencyKey: turnKey, surface: "platform" })
  }
  return streamAsOpenAiSse(result, params.modelLabel ?? routedModel, onSpoken)
}
