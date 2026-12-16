"use server"

// TOMBSTONE: local escapeHtml merged onto lib/format/html.ts escapeHtmlFull — §1/§6 SAME
// BODY census round 3, 2026-09-09. Its only reader here (the newsletter writer) moved to
// lib/kernel/content-creators.ts authorNewsletterContent in wave 85F, which imports it.

import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { LIFETIME_CUSTOMER_SEGMENT } from "@/lib/contact-types"
import { bookedGenerateObject } from "@/lib/ai/generate"
import { resolveModel } from "@/lib/ai/resolve-model"
import { revalidatePath } from "next/cache"
import { isValidUUID, isValidEmail } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { z } from "zod"
import { mayUseFeature } from "@/lib/billing/billing-access"
import { getAgentContext } from "@/lib/identity/get-agent-context"
// The ONE per-contact gate (own / team / office / assigned / compliance read-only) — manageSubscriberBatch asks it per contact.
import { assertCanActOnContact } from "@/lib/auth/contact-access"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import { checkBrandCompliance } from "@/lib/kernel/brand-compliance"
import { KernelEvent } from "@/lib/kernel/events"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import type { NewsletterSectionInput } from "@/lib/kernel/content-creators"
import { countCampaignDeliveryEvidence, DELIVERY_NOT_CONFIRMED_WORDS } from "@/lib/outcomes/reconciliation"

// Wave 98 (98C): every model call in this file is BOOKED to the SESSION tenant (lib/ai/generate.ts::bookedGenerateObject).
const generateObject = bookedGenerateObject("ai_newsletter")

// ============================================
// AI NEWSLETTER SYSTEM
// Complete email newsletter management with
// AI-powered content generation, A/B testing,
// and send time optimization
// ============================================

// The section shape the newsletter builder hands in. ONE definition (§6): the creator's,
// lib/kernel/content-creators.ts NewsletterSectionInput (section_type / target_personas /
// target_locations / order_index drive the Wave 20 decompose there).
type NewsletterSection = NewsletterSectionInput

// TOMBSTONE (wave 85F, §1.1/§6): NEWSLETTER_TEMPLATES (modern / luxury / minimal / insider)
// MOVED with its only reader, the writer, to lib/kernel/content-creators.ts
// NEWSLETTER_TEMPLATES. Its primaryColor / fontFamily fields had no reader anywhere (the
// list was module-private and the writer read only style + sections), so they did not move.

// ============================================
// 1. AI SUBJECT LINE GENERATOR
// ============================================
export async function aiGenerateSubjectLines(params: {
  agentId?: string // ignored — derived from session
  brokerageId?: string // ignored — derived from session
  newsletterTopic: string
  audience?: "all" | "buyers" | "sellers" | "investors" | typeof LIFETIME_CUSTOMER_SEGMENT
  tone?: "professional" | "friendly" | "urgent" | "curious"
  includeEmoji?: boolean
}) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionUserId = ctx.userId
    const sessionAgentId = ctx.agentId

    // Kernel: Feature access check
    const access = await mayUseFeature(sessionUserId, "newsletter_engine")
    if (!access.allowed) {
      return { success: false, error: access.reason || "Feature not available" }
    }

    const supabase = await createClient()

    // Fetch brokerage and agent data for template variable substitution
    const [{ data: brokerageData }, { data: agentData }] = await Promise.all([
      supabase
        .from("brokerages")
        .select("city, state, name")
        .eq("id", sessionBrokerageId)
        .maybeSingle(),
      supabase
        .from("agents")
        .select("users(first_name, last_name)")
        .eq("user_id", sessionUserId)
        .maybeSingle(),
    ])

    const city = brokerageData?.city ?? brokerageData?.state ?? "your area"
    const brokerageName = brokerageData?.name ?? "our brokerage"
    const agentUser = (agentData?.users as any) ?? null
    const composedAgentName = [agentUser?.first_name, agentUser?.last_name].filter(Boolean).join(" ")
    const agentName = composedAgentName || "your agent"

    const { object: subjectLines } = await generateObject({
      model: resolveModel("openai/gpt-4o-mini"),
      schema: z.object({
        primary: z.object({
          subject: z.string(),
          preheader: z.string(),
          reasoning: z.string(),
        }),
        variants: z.array(
          z.object({
            subject: z.string(),
            preheader: z.string(),
            style: z.string(),
          })
        ),
        abTestRecommendation: z.object({
          variantA: z.string(),
          variantB: z.string(),
          hypothesis: z.string(),
        }),
      }),
      prompt: `Generate compelling email subject lines for a real estate newsletter.

Topic: ${params.newsletterTopic}
Audience: ${params.audience ?? "all"}
Tone: ${params.tone ?? "professional"}
Include Emoji: ${params.includeEmoji ?? false}
City / Market: ${city}
Agent Name: ${agentName}
Brokerage: ${brokerageName}

Create:
1. A primary subject line with preheader text
2. 4 alternative variants with different approaches
3. A/B test recommendation

Best practices:
- Keep under 50 characters
- Create urgency or curiosity
- Use the real city name (${city}) instead of placeholder tokens where appropriate
- Personalization token allowed for recipient first name: {{first_name}}
- Avoid spam trigger words`,
    })

    /** Substitute any remaining template variables with real values */
    function substituteVars(text: string): string {
      return text
        .replace(/\{\{city\}\}/gi, city)
        .replace(/\{\{agent_name\}\}/gi, agentName)
        .replace(/\{\{brokerage_name\}\}/gi, brokerageName)
    }

    const resolvedSubjectLines = {
      primary: {
        ...subjectLines.primary,
        subject: substituteVars(subjectLines.primary.subject),
        preheader: substituteVars(subjectLines.primary.preheader),
      },
      variants: subjectLines.variants.map((v) => ({
        ...v,
        subject: substituteVars(v.subject),
        preheader: substituteVars(v.preheader),
      })),
      abTestRecommendation: {
        ...subjectLines.abTestRecommendation,
        variantA: substituteVars(subjectLines.abTestRecommendation.variantA),
        variantB: substituteVars(subjectLines.abTestRecommendation.variantB),
      },
    }

    return { success: true, subjectLines: resolvedSubjectLines }
  } catch (error) {
    console.error("[AI Newsletter] Subject line error:", error)
    return handleError(error, "aiGenerateSubjectLines")
  }
}

// ============================================
// 2. AI NEWSLETTER CONTENT WRITER
// ============================================
export async function aiWriteNewsletterContent(params: {
  agentId?: string // ignored — derived from session
  brokerageId?: string // ignored — derived from session
  template?: string
  /** Flat alias for template — content-studio-client passes this */
  targetAudience?: string
  tone?: string
  topic: string
  featuredListings?: any[]
  marketStats?: any
  customSections?: string[]
  /** Wave 20.1 — content_topic_bank ids the approved plan names (cohesion with the video). */
  seedTopicIds?: string[]
}): Promise<{
  success: boolean
  error?: string
  content?: string
  sections?: NewsletterSection[]
  estimatedReadTime?: number | null
  wordCount?: number | null
  quality?: unknown
  contentId?: string | null
  seedTopicIds?: string[]
  complianceWarnings?: string[]
  /** WAVE 159 (ZN follow-up): the editorial review refused the draft; `error` is its plain-words reason. */
  editorialRefusal?: true
  /** WAVE 159 round QZ (lane FF): AI writing is not available here (no AI gateway key, or the gateway refused this
   *  workspace's credentials). Nothing was written; `error` says so in plain words and names what the agent can do. */
  unavailable?: true
  /** WAVE 159 (ZN follow-up): what the agent reads beside the draft — the issue's idea, the question back to them, a hold, and
   *  the modules held — all plain words from the server (never a reason code). */
  editorial?: { title: string; angle: string; askAgent: string | null; hold: string | null; held: Array<{ label: string; sentence: string }> } | null
}> {
  // TOMBSTONE (wave 85F, §1.1). The writer's body (topic seeding, persona/location sections,
  // brand voice, the per-section compliance gate, the quality verdict and the
  // ai_generated_content artifact) MOVED to the one server-only writer,
  // lib/kernel/content-creators.ts authorNewsletterContent. The voice webhook has no cookie
  // session, so stage_newsletter_draft was refused "Unauthorized" here on every call. The
  // move also made the writer compliance-first (buildComplianceSystemBlocks in the system
  // prompt, postcheckScript on the issue) and ended the per-section `.catch(() => allowed)`
  // fail-open. This door keeps what only a "use server" door can do: verify the SESSION.
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const { authorNewsletterContent } = await import("@/lib/kernel/content-creators")
    const written = await authorNewsletterContent({
      ctx: { userId: ctx.userId, brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? undefined },
      topic: params.topic,
      template: params.template,
      targetAudience: params.targetAudience,
      tone: params.tone,
      featuredListings: params.featuredListings,
      marketStats: params.marketStats,
      customSections: params.customSections,
      seedTopicIds: params.seedTopicIds,
    })
    if (!written.success) return written
    // The writer's thesis, hold and held modules reach the agent's screen (app/newsletters/newsletters-client.tsx).
    const editorial = written.thesis
      ? { title: written.thesis.title, angle: written.thesis.angle, askAgent: written.thesis.askAgent ?? null, hold: written.editorialHold ?? null, held: (written.sectionPlan?.held ?? []).map((h) => ({ label: h.label, sentence: h.sentence })) }
      : null
    return { ...written, editorial }
  } catch (error) {
    console.error("[AI Newsletter] Content error:", error)
    // A missing or refused AI gateway is not "a problem on our side, try again": trying again cannot work. Say what
    // happened and what the agent can do. FAIL CLOSED — nothing was written, and nothing here claims it was.
    if (aiGatewayUnavailable(error)) {
      return { success: false, unavailable: true, error: AI_WRITING_UNAVAILABLE_WORDS }
    }
    return handleError(error, "aiWriteNewsletterContent")
  }
}

/** The words the newsletter wizard shows when AI writing is unavailable (lib/kernel/newsletter/section-types.ts aiWritingUnavailableWords reads them — moved from app/newsletters/newsletter-view.ts). */
const AI_WRITING_UNAVAILABLE_WORDS = "AI writing isn't available on this workspace right now. Write the sections yourself, or try again later."

/**
 * MODULE-PRIVATE (a "use server" file's exports are endpoints): is this error the AI gateway being absent or refusing us?
 * True for the gateway key not being configured (lib/ai/generate.ts and lib/ai/models.ts throw "AI_GATEWAY_API_KEY is
 * not configured"), and for the gateway's own authentication refusal (@ai-sdk/gateway GatewayAuthenticationError, type
 * "authentication_error", status 401/403) — anywhere on the error's cause chain. Every other failure is NOT this, and
 * keeps the generic handled error.
 */
function aiGatewayUnavailable(error: unknown): boolean {
  let e: unknown = error
  for (let depth = 0; e && depth < 5; depth++) {
    const o = e as { name?: unknown; message?: unknown; type?: unknown; statusCode?: unknown; status?: unknown; cause?: unknown }
    const message = typeof o.message === "string" ? o.message : typeof e === "string" ? e : ""
    if (/AI_GATEWAY_API_KEY is not configured/.test(message)) return true
    if (o.name === "GatewayAuthenticationError" || o.type === "authentication_error") return true
    const status = typeof o.statusCode === "number" ? o.statusCode : typeof o.status === "number" ? o.status : null
    if ((status === 401 || status === 403) && /gateway/i.test(`${String(o.name ?? "")} ${message}`)) return true
    e = o.cause
  }
  return false
}

// ============================================
// 3. AI SEND TIME OPTIMIZER
// ============================================
export async function aiOptimizeSendTime(params: {
  agentId?: string // ignored — derived from session
  audienceSegment: string
  historicalData?: any[]
}) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionUserId = ctx.userId
    const sessionAgentId = ctx.agentId

    const supabase = await createClient()

    // Get historical email performance. newsletter_campaigns.agent_id is
    // agents-class; falling back to the session USERS id here matched nothing and
    // read as "no history" — so no agents row means no history, said honestly.
    let emailStats: Array<Record<string, unknown>> | null = null
    if (sessionAgentId) {
      const { data, error: statsErr } = await supabase
        .from("newsletter_scheduled_sends")
        .select("sent_at:sent_time, newsletter:newsletter_campaigns!inner(open_rate, click_rate, agent_id)")
        .eq("newsletter.agent_id", sessionAgentId)
        .order("sent_time", { ascending: false })
        .limit(50)
      if (statsErr) console.error("[ai-newsletter] send-time history read failed:", statsErr.message)
      emailStats = data as Array<Record<string, unknown>> | null
    }

    const { object: optimization } = await generateObject({
      model: resolveModel("openai/gpt-4o-mini"),
      schema: z.object({
        recommendedDay: z.enum(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]),
        recommendedTime: z.string().describe("HH:MM format in recipient timezone"),
        confidence: z.number().min(0).max(100),
        reasoning: z.string(),
        alternativeTimes: z.array(
          z.object({
            day: z.string(),
            time: z.string(),
            expectedOpenRate: z.number(),
          })
        ),
        avoidTimes: z.array(z.string()),
      }),
      prompt: `Optimize email send time for real estate newsletter.

Audience: ${params.audienceSegment}
Historical Performance: ${emailStats?.length ? JSON.stringify(emailStats.slice(0, 10)) : "No data"}

Consider:
- Real estate audience behavior
- Time zone distribution
- Competition avoidance
- Industry benchmarks

Recommend optimal send time with reasoning.`,
    })

    return { success: true, optimization }
  } catch (error) {
    console.error("[AI Newsletter] Send time error:", error)
    return handleError(error, "aiOptimizeSendTime")
  }
}

// ============================================
// 4. AI PERSONALIZATION ENGINE
// ============================================
export async function aiPersonalizeNewsletter(params: {
  agentId?: string // ignored — derived from session
  newsletterId: string
  contactId: string
}) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionUserId = ctx.userId
    const sessionAgentId = ctx.agentId

    if (!isValidUUID(params.contactId)) {
      return { success: false, error: "Invalid IDs" }
    }

    const supabase = await createClient()

    // Verify newsletter belongs to session brokerage
    const { data: ownershipRow } = await supabase
      .from("newsletter_campaigns")
      .select("brokerage_id")
      .eq("id", params.newsletterId)
      .maybeSingle()
    if (!ownershipRow || ownershipRow.brokerage_id !== sessionBrokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Get contact data.
    //
    // `interactions(*)` and `saved_searches(*)` embedded tables that DO NOT EXIST in the
    // live database (no public.interactions, no public.saved_searches, and neither name is
    // an FK column on contacts). PostgREST rejects the ENTIRE query when a select names an
    // unknown relation, so this read failed every time it ran; `error` was undestructured,
    // so the caller saw `contact: null` and bailed out with "Contact or newsletter not
    // found". Personalization has never actually personalized.
    //   interactions  → `activities`       (activities.contact_id → contacts.id)
    //   saved_searches → `property_alerts` (property_alerts.contact_id → contacts.id) —
    //                    this is the real saved-search table in this schema.
    // Columns are named explicitly; never `*` inside an embed (defect #214).
    const { data: contact, error: contactError } = await supabase
      .from("contacts")
      .select(`
        *,
        activities(notes, created_at),
        property_alerts(alert_name, cities, zip_codes, keywords, min_price, max_price, bedrooms_min, is_active)
      `)
      .eq("id", params.contactId)
      .eq("brokerage_id", sessionBrokerageId)
      .maybeSingle()

    if (contactError) {
      console.error("[aiPersonalizeNewsletter] contact read failed:", contactError.message)
      return { success: false, error: contactError.message }
    }

    // Get newsletter content. Name the columns the prompt below actually uses —
    // a refusal here arrives as a resolved promise, so the error is read.
    const { data: newsletter, error: newsletterError } = await supabase
      .from("newsletter_campaigns")
      .select("id, campaign_name, subject_line")
      .eq("id", params.newsletterId)
      .eq("brokerage_id", sessionBrokerageId)
      .maybeSingle()

    if (newsletterError) {
      console.error("[aiPersonalizeNewsletter] newsletter read failed:", newsletterError.message)
      return { success: false, error: newsletterError.message }
    }

    if (!contact || !newsletter) {
      return { success: false, error: "Contact or newsletter not found" }
    }

    // WHAT THE MODEL IS TOLD THE NEWSLETTER IS ABOUT.
    //
    // A campaign carries no free-standing "topic" — the subject line is the
    // stated subject, and the campaign name is the fallback the rest of this
    // file already treats as the human label. Neither is guaranteed to be set,
    // so the topic line is OMITTED from the prompt rather than emitted with an
    // empty or absent value: a topic line with nothing behind it is worse than
    // no topic line, because the model reads it as the actual subject and
    // steers the whole personalization toward that non-answer.
    const newsletterTopic =
      [newsletter.subject_line, newsletter.campaign_name]
        .find((v): v is string => typeof v === "string" && v.trim().length > 0)
        ?.trim() ?? null

    const topicLine = newsletterTopic ? `\nNewsletter Topic: ${newsletterTopic}\n` : ""

    // `property_alerts` has no single `criteria` blob (the old `saved_searches.criteria`
    // was never a real column) — the search is spread across typed columns, so summarize
    // the ones that exist. Embedded rows are unordered, so pick the newest activity here.
    const alertSummaries = ((contact.property_alerts ?? []) as Array<Record<string, any>>)
      .filter((s) => s.is_active !== false)
      .map((s) =>
        [
          s.alert_name,
          Array.isArray(s.cities) && s.cities.length ? s.cities.join("/") : null,
          Array.isArray(s.zip_codes) && s.zip_codes.length ? s.zip_codes.join("/") : null,
          s.min_price || s.max_price ? `$${s.min_price ?? 0}-${s.max_price ?? "any"}` : null,
          s.bedrooms_min ? `${s.bedrooms_min}+ bd` : null,
          Array.isArray(s.keywords) && s.keywords.length ? s.keywords.join("/") : null,
        ].filter(Boolean).join(" · "),
      )
      .filter((s) => s.length > 0)

    const lastActivity = ((contact.activities ?? []) as Array<{ notes: string | null; created_at: string | null }>)
      .filter((a) => a.created_at)
      .sort((a, b) => new Date(b.created_at!).getTime() - new Date(a.created_at!).getTime())[0] ?? null

    const { object: personalization } = await generateObject({
      model: resolveModel("openai/gpt-4o-mini"),
      schema: z.object({
        greeting: z.string(),
        customIntro: z.string(),
        recommendedListings: z.array(z.string()).describe("Listing IDs most relevant"),
        customCta: z.object({
          text: z.string(),
          url: z.string(),
        }),
        dynamicContent: z.record(z.string(), z.string()),
      }),
      prompt: `Personalize this newsletter for the contact.

Contact:
- Name: ${contact.first_name} ${contact.last_name}
- Persona: ${contact.contact_persona || "general"}
- Interests: ${alertSummaries.join(", ") || "Unknown"}
- Last Interaction: ${lastActivity?.notes || "None"}
${topicLine}
Create personalized elements that will resonate with this specific contact.`,
    })

    return { success: true, personalization }
  } catch (error) {
    console.error("[AI Newsletter] Personalization error:", error)
    return handleError(error, "aiPersonalizeNewsletter")
  }
}

// ============================================
// 5. CREATE NEWSLETTER CAMPAIGN
// ============================================
export async function createNewsletterCampaign(params: {
  agentId?: string // ignored — derived from session
  brokerageId?: string // ignored — derived from session
  title: string
  subjectLine: string
  preheaderText: string
  template: string
  content: NewsletterSection[]
  audienceSegment: string
  scheduledAt?: string
  /** Wave 20.1 — content_topic_bank ids that seeded the sections (performance loop). */
  seedTopicIds?: string[]
  /** UPSERT-BY-ID edit semantics (merged from the deleted insider-edit-save route); the id is
   *  verified to be the session brokerage's inside the creator. */
  campaignId?: string
  /** newsletter_campaigns.marketing_campaign_id — verified in-tenant inside the creator. */
  marketingCampaignId?: string
  /** WAVE 155 (155G2): the contentId aiWriteNewsletterContent returned — the creator reads that row's section plan
   *  (tenant-pinned) to stamp per-section provenance; nothing the browser sends is taken as provenance. */
  authoredContentId?: string
}): Promise<{ success: boolean; error?: string; newsletter?: Record<string, any>; audienceSize?: number }> {
  // TOMBSTONE (wave 85F, §1.1). The envelope insert/update, the Wave 20 section decompose, the
  // topic-use ledger, NEWSLETTER_SCHEDULED and the usage counter MOVED to the one creator,
  // lib/kernel/content-creators.ts createNewsletterCampaign, so the voice webhook (no cookie
  // session, refused "Unauthorized" here) files through the same chain. The unwired
  // lib/kernel/marketing.ts createNewsletterCampaign merged onto it too. This door keeps the
  // SESSION check and the page revalidation.
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.userId || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const sessionCtx = { ...ctx, userId: ctx.userId, brokerageId: ctx.brokerageId }
    return await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "marketing.newsletter_campaign.save", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null }, subject: { type: "newsletter_campaign", id: isValidUUID(params.campaignId ?? "") ? params.campaignId : null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { scheduled: !!params.scheduledAt } }, async () => { const ctx = sessionCtx
    const { createNewsletterCampaign: fileNewsletter } = await import("@/lib/kernel/content-creators")
    const result = await fileNewsletter({
      ctx: { userId: ctx.userId, brokerageId: ctx.brokerageId, agentId: ctx.agentId ?? undefined },
      title: params.title,
      subjectLine: params.subjectLine,
      preheaderText: params.preheaderText,
      template: params.template,
      content: params.content,
      audienceSegment: params.audienceSegment,
      scheduledAt: params.scheduledAt,
      seedTopicIds: params.seedTopicIds,
      campaignId: params.campaignId,
      marketingCampaignId: params.marketingCampaignId,
      authoredContentId: isValidUUID(params.authoredContentId ?? "") ? params.authoredContentId : undefined,
    })
    if (result.success) {
      revalidatePath("/content-studio")
      revalidatePath("/dashboard/marketing/studio")
    }
    return result
    })
  } catch (error) {
    console.error("[AI Newsletter] Create campaign error:", error)
    return handleError(error, "createNewsletterCampaign")
  }
}

// ============================================
// 6. SEND NEWSLETTER
// ============================================
export async function sendNewsletter(params: { newsletterId: string; agentId?: string /* ignored — derived from session */; brokerageId?: string /* ignored — derived from session */ }) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionUserId = ctx.userId
    const sessionAgentId = ctx.agentId

    if (!isValidUUID(params.newsletterId)) {
      return { success: false, error: "Invalid IDs" }
    }

    // TOMBSTONE (wave 159, ZN follow-up): a seat with no agents row was refused here, because the subscriber list was always
    // the SESSION agent's. SURVIVOR: the edition's own audience (resolveEditionAudience) and the authority rule in
    // decideNewsletterSendNow (lib/kernel/newsletter/assemble.ts) below — a broker may send a brokerage edition without an
    // agents row, and nobody's send reaches a list the edition does not own.

    // Kernel: Feature access check
    const access = await mayUseFeature(sessionUserId, "newsletter_engine")
    if (!access.allowed) {
      return { success: false, error: access.reason || "Feature not available" }
    }

    const supabase = await createClient()

    // Verify newsletter belongs to session brokerage before mutating
    const { data: ownershipRow } = await supabase
      .from("newsletter_campaigns")
      .select("brokerage_id")
      .eq("id", params.newsletterId)
      .maybeSingle()
    if (!ownershipRow || ownershipRow.brokerage_id !== sessionBrokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // Get newsletter and subscribers
    const { data: newsletter } = await supabase
      .from("newsletter_campaigns")
      .select("*")
      .eq("id", params.newsletterId)
      .eq("brokerage_id", sessionBrokerageId)
      .maybeSingle()

    if (!newsletter) {
      return { success: false, error: "Newsletter not found" }
    }

    // WAVE 155 (155G2 — directive G3, "existing approval / publish rail only"): send-now never jumps the review queue. An
    // issue IN review ('pending_review' — AI-authored, or held because a fact it states changed) or REJECTED is refused
    // here; the scheduled sender already requires 'approved'. A manual draft keeps its old send-now behavior.
    const approvalStatus = String((newsletter as { approval_status?: string | null }).approval_status ?? "")
    if (approvalStatus === "pending_review" || approvalStatus === "rejected") {
      return { success: false, error: approvalStatus === "rejected" ? "This newsletter was rejected in review and cannot be sent. Revise it and submit it again." : "This newsletter is waiting for review. It can be sent once an approver approves it." }
    }
    // PER-SECTION PROVENANCE — the same live re-check the scheduled sender runs, before anyone is mailed.
    const planner = await import("@/lib/kernel/newsletter/section-planner")
    const issue = planner.parseStoredIssue((newsletter as { content?: unknown }).content)
    const provenance = await planner.verifyIssueProvenance(supabase as never, sessionBrokerageId, issue.provenance)
    if (!provenance.ok) {
      // WAVE 159 round Z (ZRB C5): the answer says whether the issue was HELD (back to review) and why — it returned neither, so
      // the caller read a hold as a plain failure. `held` is true only when the hold was RECORDED (one row matched).
      let heldRecorded = false
      if (provenance.hold) {
        const { data: held, error: holdErr } = await supabase.from("newsletter_campaigns")
          .update({ status: "deferred", approval_status: "pending_review", defer_reason: provenance.reason })
          .eq("id", params.newsletterId).eq("brokerage_id", sessionBrokerageId).select("id")
        heldRecorded = !holdErr && (held ?? []).length === 1
        if (!heldRecorded) console.error(`[ai-newsletter] provenance hold not recorded for ${params.newsletterId}: ${holdErr?.message ?? "matched no row"}`)
      }
      const what = provenance.invalid.map((i) => i.reason.replace(/_/g, " ")).join(", ") || "a fact could not be re-checked"
      return { success: false, error: `Not sent: ${what}. The newsletter states something that is no longer true — revise it and send it again.`, held: heldRecorded, reason: provenance.reason }
    }

    // WAVE 159 (ZN, Z07 / Z09 / Z17): THE EDITORIAL REVIEW, the same as the scheduled sender's — an issue written under the
    // editorial contract is signed with THIS tenant's brand frame and re-scored; a critical failure holds it for review.
    const assembly = await import("@/lib/kernel/newsletter/assemble")
    const nlRow = newsletter as { id: string; agent_id?: string | null; created_by?: string | null; send_date?: string | null }
    const editorial = planner.editorialFromStoredIssue(issue.sections)
    if (!editorial && planner.editorialRecordMissing(issue.sections)) {
      return { success: false, error: "Not sent: this issue was written under the editorial review, and the record the review needs is missing. Re-draft it, or edit it and send it for review again." }
    }
    // WAVE 159 (ZN follow-up): WHO this edition reaches and WHO it is sent AS — the same resolution as the scheduled sender
    // (resolveEditionAudience: an agent edition as its agent's users seat via agents.user_id; a brokerage edition as its
    // creating staff seat, to that seat's offices) — and whether THIS session may send it (decideNewsletterSendNow, pure). The
    // tenant is the session's, verified above, before the service client is used (gate first).
    const svc = (await import("@/lib/supabase/service")).createServiceClient()
    const campaignFrame = { id: params.newsletterId, brokerage_id: sessionBrokerageId, agent_id: nlRow.agent_id ?? null, created_by: nlRow.created_by ?? null }
    const audience = await assembly.resolveEditionAudience(svc, campaignFrame)
    // WAVE 159 round Z (ZRB A2): REACH over another seat's edition is the ONE oversight rule's answer (assertOverseesAgentWork —
    // owner-of-record seats by office, a team lead by the teams they lead, the compliance officer as a review reach), asked only
    // when the edition is not the session's own. TOMBSTONE: "tenant staff whose resolveRecordGateScope is tenant-wide" — tenant-
    // wide for every viewer of a single-office brokerage. SURVIVOR: lib/auth/agent-work-oversight.ts assertOverseesAgentWork (:96).
    const ownEdition = audience.ok && (audience.edition === "agent" ? !!sessionAgentId && sessionAgentId === audience.agentId : sessionUserId === audience.actorUserId)
    const reach = audience.ok && !ownEdition
      ? await (await import("@/lib/auth/agent-work-oversight")).assertOverseesAgentWork(svc as never, { userId: sessionUserId, brokerageId: sessionBrokerageId, userType: ctx.userType }, { agentId: audience.edition === "agent" ? audience.agentId : null }, "newsletter")
      : null
    let frame: import("@/lib/kernel/newsletter/section-types").NewsletterBrandFrame | null = null
    let review: ReturnType<typeof planner.scoreEditorialIssue> | null = null
    if (editorial && audience.ok) {
      const resolved = await assembly.resolveNewsletterSendFrame(svc, campaignFrame)
      if (!resolved.ok) return { success: false, error: "Not sent. The sender's brand and business identity could not be confirmed for this newsletter. Check the brokerage address and brand settings, then send it again." }
      frame = resolved.frame
      review = planner.scoreEditorialIssue({ sections: (issue.sections ?? []) as never, editorial, stage: "send", tenantId: sessionBrokerageId, frame })
    }
    const decision = assembly.decideNewsletterSendNow({
      session: { userId: sessionUserId, agentId: sessionAgentId ?? null, reach },
      audience,
      review: review ? { blocked: review.blocked, critical: review.critical, holdReason: planner.editorialBlockReason(review) } : null,
      held: editorial?.held ?? [],
    })
    if (!decision.send) {
      let heldRecorded = false
      if (decision.hold) {
        const { data: held, error: holdErr } = await supabase.from("newsletter_campaigns")
          .update({ status: "deferred", approval_status: "pending_review", defer_reason: decision.reason })
          .eq("id", params.newsletterId).eq("brokerage_id", sessionBrokerageId).select("id")
        heldRecorded = !holdErr && (held ?? []).length === 1
        if (!heldRecorded) console.error(`[ai-newsletter] editorial hold not recorded for ${params.newsletterId}: ${holdErr?.message ?? "matched no row"}`)
      }
      return { success: false, error: decision.words, held: heldRecorded, reason: decision.reason }
    }

    // Kernel: Brand compliance check before send
    const compliance = await checkBrandCompliance({
      contentType: "newsletter",
      contentId: params.newsletterId,
      brokerageId: sessionBrokerageId,
    })
    if (!compliance.passed) {
      return { success: false, error: `Brand compliance failed: ${compliance.violations?.join(", ")}` }
    }

    // Manual-send path. The publish-newsletters cron is the canonical batch
    // sender; this action lets an authenticated agent fire one campaign
    // immediately. Both paths converge on the SAME dispatch + assembly
    // helpers so the De-Conflict + compliance + suppression gates fire once.
    // TOMBSTONE (wave 159, ZN follow-up): `.eq("agent_id", sessionAgentId)` mailed the SESSION agent's list whatever edition it
    // was handed (a broker's send of a brokerage edition reached nobody; an office broker's send of an agent's edition reached the
    // broker's own list). SURVIVOR: the edition's audience — its agent's list, or the creating seat's offices (narrowToEditionScope).
    let subQuery = supabase
      .from("newsletter_subscribers")
      .select("id, contact_id, email, first_name, last_name, status, agent_id, contact:contacts(id, email, first_name, last_name, contact_persona, city, state, zip_code)")
      .eq("brokerage_id", sessionBrokerageId)
      .eq("status", "subscribed")
    if (audience.ok && audience.edition === "agent") subQuery = subQuery.eq("agent_id", audience.agentId)
    const { data: subscriberRows, error: subscribersErr } = await subQuery

    if (subscribersErr) return { success: false, error: "Not sent. The subscriber list could not be read, and nothing was mailed. Try again shortly." }
    let subscribers = subscriberRows ?? []
    if (audience.ok && audience.edition === "brokerage") {
      const narrowed = await assembly.narrowToEditionScope(svc, sessionBrokerageId, subscribers, audience.scope)
      if (!narrowed.ok) return { success: false, error: "Not sent. The offices this brokerage edition reaches could not be read, and nothing was mailed. Try again shortly." }
      subscribers = narrowed.subs
    }
    if (subscribers.length === 0) {
      return { success: false, error: decision.edition === "agent" ? "Not sent. This agent has no subscribed readers yet." : "Not sent. No subscribed readers are in the offices this brokerage edition reaches." }
    }

    // newsletter_sections.newsletter_id targets newsletter_campaigns.id, so the
    // section parent for this campaign IS the campaign itself.
    const newsletterId: string = params.newsletterId

    const { dispatchEmail } = await import("@/lib/providers/dispatch")
    const { resolveSectionsForRecipient, assembleNewsletterHtml } = assembly

    // WAVE 153 (lane 153P — 153K carried finding): no "platform.com" stand-in sender — unset is refused by name.
    const newsletterFromDomain = process.env.NEWSLETTER_FROM_DOMAIN?.trim()
    if (!newsletterFromDomain) {
      return { success: false, error: "sender_unset: NEWSLETTER_FROM_DOMAIN is not configured — the newsletter was not sent" }
    }
    const fromAddress = `newsletter@${newsletterFromDomain}`
    let sent = 0, suppressed = 0, errors = 0
    // WAVE 155 (155G2 — 155E carry-in 1): the ONE email QR slot, resolved once for the campaign (THE minter, service door —
    // the tenant is the session's, verified above).
    const nl = newsletter as { id: string; brokerage_id: string; agent_id?: string | null; created_by?: string | null; marketing_campaign_id?: string | null }
    const nlQr = await planner.resolveNewsletterEmailQr(svc as never, { id: nl.id, brokerage_id: sessionBrokerageId, agent_id: nl.agent_id ?? null, created_by: nl.created_by ?? null, marketing_campaign_id: nl.marketing_campaign_id ?? null }, issue.provenance)

    // WAVE 159 (ZN — P10): a refused sections read refuses the send in words, before anyone is mailed.
    let previewSections: Awaited<ReturnType<typeof resolveSectionsForRecipient>>
    try { previewSections = await resolveSectionsForRecipient({ brokerageId: sessionBrokerageId, newsletterId, recipientPersona: null, recipientLocation: null }) }
    catch { return { success: false, error: "Not sent: this newsletter's sections could not be read. Nothing was mailed — try again shortly." } }
    const issueDate = String(nlRow.send_date ?? new Date().toISOString()).slice(0, 10)

    // WAVE 159 round QZ (lane QN — ZN "still short": send-now did not re-run the final compliance gate). THE SAME final-shape gate
    // the scheduled sender runs (app/api/cron/publish-newsletters/route.ts "Check (3)"): the ASSEMBLED issue, judged as one
    // document, as the edition's actor (a users id and its own role). A gate that throws refuses (fail closed); nobody is mailed.
    const previewAssembled = assembleNewsletterHtml({
      context: { campaignId: params.newsletterId, brokerageId: sessionBrokerageId, newsletterId, campaignSubject: (newsletter as { subject_line?: string | null }).subject_line ?? null, campaignBodyHtml: issue.introHtml },
      sections: previewSections, editorial, brand: frame, storedSections: issue.sections, issueDate,
    })
    const { evaluateTenantOutbound } = await import("@/lib/kernel/tenant-config-reads")
    const finalGate = await evaluateTenantOutbound({
      actorContext: { userId: decision.actorUserId, role: audience.ok ? audience.actorRole : "agent", brokerageId: sessionBrokerageId },
      journeyType: "seller", persona: "other", messageType: "email", content: previewAssembled.text,
    }, svc as never).catch((e: unknown) => ({ allowed: false, violations: [`gate_unavailable:${e instanceof Error ? e.message : String(e)}`] }))
    if (!finalGate.allowed) {
      // HELD like the scheduled sender's deferCampaign — back to review, with the reason recorded (one row must match).
      const reason = `final_compliance:${finalGate.violations.slice(0, 3).join("|") || "blocked"}`
      const { data: held, error: holdErr } = await supabase.from("newsletter_campaigns")
        .update({ status: "deferred", approval_status: "pending_review", defer_reason: reason })
        .eq("id", params.newsletterId).eq("brokerage_id", sessionBrokerageId).select("id")
      const heldRecorded = !holdErr && (held ?? []).length === 1
      if (!heldRecorded) console.error(`[ai-newsletter] final-compliance hold not recorded for ${params.newsletterId}: ${holdErr?.message ?? "matched no row"}`)
      return { success: false, error: "Not sent: the final compliance check on the assembled issue did not pass, and nothing was mailed. It is back in review — revise the issue, then send it again.", held: heldRecorded, reason }
    }

    for (const subscriber of subscribers) {
      const contactObj = (subscriber as { contact?: { email?: string | null; contact_persona?: string | null; city?: string | null; state?: string | null; zip_code?: string | null } }).contact
      const contactEmail = (contactObj?.email ?? subscriber.email) as string | null
      if (!contactEmail) continue
      const recipientLocation = contactObj ? { city: contactObj.city, state: contactObj.state, zip_code: contactObj.zip_code } : null
      const persona = (contactObj?.contact_persona as string | null) ?? null

      let sections: Awaited<ReturnType<typeof resolveSectionsForRecipient>>
      try {
        sections = await resolveSectionsForRecipient({
          brokerageId: sessionBrokerageId,
          newsletterId,
          recipientPersona:  persona,
          recipientLocation: recipientLocation,
        })
      } catch {
        errors++
        continue
      }

      const assembled = assembleNewsletterHtml({
        context: {
          campaignId:       params.newsletterId,
          brokerageId:      sessionBrokerageId,
          newsletterId,
          campaignSubject:  (newsletter as { subject_line?: string | null }).subject_line ?? null,
          campaignBodyHtml: issue.introHtml,
        },
        sections,
        qr: nlQr.qr,
        editorial, brand: frame, storedSections: issue.sections, recipientPersona: persona, issueDate,
      })

      const result = await dispatchEmail({
        brokerageId:    sessionBrokerageId,
        // The SENDER is the edition's actor (a users id — the agent's seat for an agent edition), not whoever pressed send.
        userId:         decision.actorUserId,
        contactId:      subscriber.contact_id ?? undefined,
        systemSource:   "newsletter",
        channelPurpose: "campaign",
        from:           fromAddress,
        to:             contactEmail,
        subject:        assembled.subject,
        html:           assembled.html,
        text:           assembled.text,
        metadata:       {
          newsletter_campaign_id: params.newsletterId,
          newsletter_id:          newsletterId,
        },
      })

      const status =
        result.success                                ? "sent"
        : result.providerKey === "deconflict_gate"   ? "suppressed"
        : result.providerKey === "compliance_gate"   ? "suppressed"
                                                      : "failed"

      if (status === "sent")       sent++
      if (status === "suppressed") suppressed++
      if (status === "failed")     errors++

      try {
        // `subject` and `template_id` are NOT written on this row (wave 26, §1
        // duplicate). `assembled.subject` IS newsletter_campaigns.subject_line
        // (lib/kernel/newsletter/assemble.ts:162 copies context.campaignSubject,
        // which is the campaign row read at :1268 above and rendered at
        // app/newsletters/newsletters-client.tsx:1995) — the campaign is the
        // survivor and campaign_id is the join. The old `template_id: null` was
        // a literal null: nothing to merge. The one live template_id writer is
        // the workflow-OS path below (queueNewsletterForContact), where the row
        // has no campaign and the template is its only content source.
        await bestEffort(supabase.from("newsletter_sends").insert({
          brokerage_id:        sessionBrokerageId,
          campaign_id:         params.newsletterId,
          contact_id:          subscriber.contact_id ?? null,
          status,
          provider_message_id: result.messageId ?? null,
          sent_at:             status === "sent" ? new Date().toISOString() : null,
        }), "per-recipient send row after the dispatch already happened")
      } catch { /* per-recipient log failure shouldn't block remaining recipients */ }
    }

    const sendRecord = { id: null as string | null }

    const { error: nlSentErr } = await supabase
      .from("newsletter_campaigns")
      .update({ status: "sent" })
      .eq("id", params.newsletterId)
      .eq("brokerage_id", sessionBrokerageId)
    if (nlSentErr) console.error(`[ai-newsletter] newsletter sent but the campaign was NOT marked sent (a scheduler may pick it up again): ${nlSentErr.message}`)

    // Kernel: Fire NEWSLETTER_SENT event
    processKernelEvent({
      event: KernelEvent.NEWSLETTER_SENT,
      brokerageId: sessionBrokerageId,
      entityType: "newsletter_campaign",
      entityId: params.newsletterId,
    }).catch((err) => console.error("[Kernel] NEWSLETTER_SENT error:", err))

    revalidatePath("/content-studio")
    revalidatePath("/dashboard/marketing/studio")

    return {
      success: true,
      sendId: sendRecord?.id,
      recipientCount: subscribers.length,
      sent,
      suppressed,
      errors,
      edition: decision.edition,
      // What this issue left out (readers see no note and no slot — the remaining sections move up; the agent is told here, in
      // plain words, why each was left out).
      heldModules: decision.held.map((h) => ({ label: h.label, sentence: h.sentence })),
    }
  } catch (error) {
    console.error("[AI Newsletter] Send error:", error)
    return handleError(error, "sendNewsletter")
  }
}

// ============================================
// 6b. TAKE OVER A COMPLIANCE-WRITTEN EDITION (wave 159 round QZ, lane QN — QZ18)
// ============================================
/**
 * A brokerage edition written from a compliance account has no audience of its own, so it is held for every sender
 * (lib/kernel/newsletter/assemble.ts resolveEditionAudience). An AUTHORIZED seat takes it over here, explicitly: an active agent
 * (as their own edition), an owner-of-record seat or a team lead (as the brokerage edition, to their own offices / teams), or a
 * campaign delegate for the brokerage (a compliance officer only this way). The tenant is the SESSION's; the authority is the
 * one marketing authority (lib/kernel/approval-authority.ts resolveActingSender) and the pure rule decideEditionTakeover. The
 * creator stays `created_by`; the taker becomes the edition's owner and editor (packet m1535 columns); the record and the
 * action-ledger receipt name the audience and brand before → after (never a silent rebrand or re-target); approval goes back
 * to review and binds the exact revision taken over. Until m1535 is applied the takeover is refused in words (fail closed).
 */
export async function takeOverNewsletterEdition(params: { newsletterId: string; as: "brokerage" | "agent" }) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { success: false, error: "Unauthorized" }
    const brokerageId = ctx.brokerageId, userId = ctx.userId
    if (!isValidUUID(params?.newsletterId)) return { success: false, error: "Invalid IDs" }
    const as = params.as === "agent" ? "agent" : params.as === "brokerage" ? "brokerage" : null
    if (!as) return { success: false, error: "Say whether you are taking it over as your own agent edition or as the brokerage edition." }

    // Gate first: every read below is pinned to the SESSION's tenant before the service client acts (CLAUDE.md §4).
    const svc = (await import("@/lib/supabase/service")).createServiceClient()
    const { data: rows, error: readErr } = await svc.from("newsletter_campaigns").select("id, brokerage_id, agent_id, created_by, content, subject_line, status, approval_status").eq("id", params.newsletterId).eq("brokerage_id", brokerageId).limit(1)
    if (readErr) return { success: false, error: "The newsletter could not be read, so nothing was changed. Try again shortly." }
    const nl = ((rows ?? []) as Array<{ id: string; agent_id: string | null; created_by: string | null; content: unknown; subject_line: string | null; status: string | null; approval_status: string | null }>)[0]
    if (!nl) return { success: false, error: "Newsletter not found" }
    // The takeover columns (packet m1535). Absent (42703): refused in words, nothing changed — the edition stays held.
    const { data: tk, error: tkErr } = await svc.from("newsletter_campaigns").select("edition_owner_user_id").eq("id", nl.id).eq("brokerage_id", brokerageId).limit(1)
    if (tkErr) return { success: false, error: /42703|does not exist|schema cache|column/i.test(`${tkErr.code ?? ""} ${tkErr.message ?? ""}`) ? "Taking over an edition is not recorded in this workspace yet (owner action pending: packet m1535). Nothing was changed; the edition stays held." : "The edition's owner could not be read, so nothing was changed. Try again shortly.", reason: "takeover:not_recordable" }
    const ownerUserId = ((tk ?? []) as Array<{ edition_owner_user_id: string | null }>)[0]?.edition_owner_user_id ?? null

    const [creatorRead, seatRead, agentRead] = await Promise.all([
      nl.created_by ? svc.from("users").select("user_type").eq("id", nl.created_by).eq("brokerage_id", brokerageId).limit(1) : Promise.resolve({ data: [], error: null }),
      svc.from("users").select("user_type").eq("id", userId).eq("brokerage_id", brokerageId).limit(1),
      svc.from("agents").select("id, is_active").eq("user_id", userId).eq("brokerage_id", brokerageId).limit(1),
    ])
    for (const r of [creatorRead, seatRead, agentRead]) if ((r as { error: unknown }).error) return { success: false, error: "Your seat or the edition's creator could not be read, so nothing was changed. Try again shortly." }
    const creatorType = String(((creatorRead.data ?? []) as Array<{ user_type: string | null }>)[0]?.user_type ?? "") || null
    const takerType = String(((seatRead.data ?? []) as Array<{ user_type: string | null }>)[0]?.user_type ?? "")
    if (!takerType) return { success: false, error: "Your seat in this workspace could not be found." }
    const agentRow = ((agentRead.data ?? []) as Array<{ id: string; is_active: boolean | null }>)[0] ?? null

    const assembly = await import("@/lib/kernel/newsletter/assemble")
    let actingSender: { ok: true; basis: string } | { ok: false; reason: string } | null = null
    let audience: Awaited<ReturnType<typeof assembly.resolveEditionAudience>> | null = null
    if (as === "brokerage") {
      const { resolveActingSender } = await import("@/lib/kernel/approval-authority")
      const r = await resolveActingSender(svc as never, { brokerageId, actorUserId: userId, actorUserType: takerType, actsFor: "brokerage" })
      actingSender = r.ok ? { ok: true, basis: r.basis } : { ok: false, reason: r.reason }
      if (r.ok && !/^delegated marketing grant/.test(r.basis)) audience = await assembly.resolveEditionAudience(svc, { brokerage_id: brokerageId, agent_id: null, created_by: userId })
    }
    const decision = assembly.decideEditionTakeover({
      taker: { userId, userType: takerType, agentId: agentRow?.id ?? null, agentActive: agentRow?.is_active !== false && !!agentRow },
      edition: { agentId: nl.agent_id, creatorType, ownerUserId, status: nl.status },
      as, actingSender, audience,
    })
    if (!decision.ok) return { success: false, error: decision.words, reason: decision.reason }

    const revision = await assembly.editionRevision(nl)
    const record: import("@/lib/kernel/newsletter/assemble").EditionTakeoverRecord = {
      format: assembly.EDITION_TAKEOVER_FORMAT, by: userId, byType: takerType, creator: nl.created_by ?? "", at: new Date().toISOString(),
      as: decision.as, basis: decision.basis, authority: decision.authority, agentId: decision.as === "agent" ? agentRow!.id : null,
      from: decision.from, to: decision.to, revision,
    }
    const { withActionLedger } = await import("@/lib/kernel/action-ledger")
    type TakeoverResult = { success: true; as: "brokerage" | "agent"; from: string; to: string; revision: string; approvalStatus: "pending_review" } | { success: false; error: string; reason?: string }
    const result = await withActionLedger<TakeoverResult>({
      brokerageId, action: "marketing.newsletter.edition_takeover",
      actor: { type: "user", userId, agentId: agentRow?.id ?? null }, subject: { type: "newsletter_campaign", id: nl.id },
      reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", idempotencyKey: `newsletter_edition_takeover:${nl.id}:${revision}:${userId}`,
      approvalBasis: decision.authority,
      dependencies: [{ type: "newsletter_campaign", id: nl.id, version: revision }],
      detail: { creator: nl.created_by, creator_type: creatorType, taker: userId, taker_type: takerType, as: decision.as, basis: decision.basis, from: decision.from, to: decision.to, revision, approval_before: nl.approval_status },
    }, async () => {
      // One row, tenant-pinned, COUNTED (CLAUDE.md §3: an update that matches nothing also resolves). Back to review: the
      // approval that follows binds THIS revision (resolveEditionAudience refuses a different one at send).
      // status → draft: the approval door (lib/kernel/approval-queue-aggregator.ts applyMarketingAssetApproval) schedules a
      // draft it approves; a held (deferred) edition would otherwise stay deferred after approval.
      const { data: upd, error: updErr } = await svc.from("newsletter_campaigns")
        .update({ edition_owner_user_id: userId, edition_takeover: record, approval_status: "pending_review", status: "draft", defer_reason: null, ...(decision.as === "agent" ? { agent_id: agentRow!.id } : {}) })
        .eq("id", nl.id).eq("brokerage_id", brokerageId).select("id")
      if (updErr) return { success: false, error: /42703|PGRST204|does not exist|schema cache|column/i.test(`${updErr.code ?? ""} ${updErr.message ?? ""}`) ? "Taking over an edition is not recorded in this workspace yet (owner action pending: packet m1535). Nothing was changed; the edition stays held." : "The takeover could not be recorded, so nothing was changed. Try again shortly.", reason: "takeover:not_recorded" }
      if ((upd ?? []).length !== 1) return { success: false, error: "The takeover matched no newsletter in your workspace, so nothing was changed.", reason: "takeover:no_row" }
      return { success: true, as: decision.as, from: decision.from, to: decision.to, revision, approvalStatus: "pending_review" }
    }, {
      settle: (r) => r.success ? { status: "executed", outcome: "edition_taken_over" } : { status: "failed", outcome: r.reason ?? "refused", error: r.error },
      replay: (claim) => claim.kind === "replay" && claim.entry.status === "executed"
        ? { success: true, as: decision.as, from: decision.from, to: decision.to, revision, approvalStatus: "pending_review" }
        : { success: false, error: claim.kind === "refused" ? claim.error : "This takeover is already being recorded. Refresh in a moment.", reason: `takeover:${claim.kind}` },
    })
    if (result.success) {
      revalidatePath("/newsletters")
      revalidatePath("/dashboard/marketing/studio")
    }
    return result
  } catch (error) {
    console.error("[AI Newsletter] Takeover error:", error)
    return handleError(error, "takeOverNewsletterEdition")
  }
}

// ============================================
// 7. GET NEWSLETTER ANALYTICS
// ============================================
export async function getNewsletterAnalytics(params: { newsletterId: string; agentId?: string /* ignored — derived from session */; brokerageId?: string /* ignored — derived from session */ }) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionUserId = ctx.userId
    const sessionAgentId = ctx.agentId

    if (!isValidUUID(params.newsletterId)) {
      return { success: false, error: "Invalid newsletter ID" }
    }

    const supabase = await createClient()

    // Verify newsletter belongs to session brokerage before reading analytics
    const { data: ownershipRow } = await supabase
      .from("newsletter_campaigns")
      .select("brokerage_id")
      .eq("id", params.newsletterId)
      .maybeSingle()
    if (!ownershipRow || ownershipRow.brokerage_id !== sessionBrokerageId) {
      return { success: false, error: "Forbidden" }
    }

    // THE METRICS COME FROM THE DELIVERY LEDGER, NOT THE SCHEDULE.
    //
    // This used to read opened_count / delivered_count / clicked_count /
    // bounced_count / unsubscribed_count off newsletter_scheduled_sends — five
    // columns that DO NOT EXIST on that table (verified live). Because the read
    // was a select("*"), nothing refused: every metric came back undefined,
    // `|| 0`-ed into a zero, and this surface reported 0% opens on every
    // newsletter forever, invisibly.
    //
    // newsletter_scheduled_sends is the SCHEDULE — one row per scheduled issue,
    // carrying the audience estimate made at schedule time. The per-recipient
    // truth lives in `newsletter_sends` — one row per recipient, written by the
    // publish cron and stamped opened_at/clicked_at (+ status promotion) by the
    // SendGrid fan-out (lib/outcomes/provider-event-fanout.ts). Counted here
    // the same way the engagement rollup counts it
    // (lib/marketing/engagement-rollup.ts::newsletterSendRates); the five
    // columns are NOT added to the schedule table, which would duplicate the
    // ledger (§6).
    const sendsBase = () =>
      supabase
        .from("newsletter_sends")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", params.newsletterId)
        .eq("brokerage_id", sessionBrokerageId)

    // Every count is destructured and a refusal ABORTS — a refused read folded
    // into `?? 0` would render as "nobody opened it" (§3).
    //
    // 159K2 follow-up 3: `sent_at` is when WE HANDED the message to the mail
    // provider — it used to be counted here as "delivered", and the open rate
    // divided by it. A hand-over is not a delivery. `sent` keeps that number
    // under its own name; `delivered` is what the PROVIDER confirmed.
    const [total, handedOver, opened, clicked, bounced] = await Promise.all([
      sendsBase(),
      sendsBase().not("sent_at", "is", null),
      sendsBase().not("opened_at", "is", null),
      sendsBase().not("clicked_at", "is", null),
      sendsBase().eq("status", "bounced"),
    ])
    for (const r of [total, handedOver, opened, clicked, bounced]) {
      if (r.error) return { success: false, error: `Could not read the send ledger: ${r.error.message}` }
    }
    const totalSends = total.count ?? 0
    const sentCount = handedOver.count ?? 0
    const openedCount = opened.count ?? 0
    const clickedCount = clicked.count ?? 0
    const bouncedCount = bounced.count ?? 0

    // DELIVERED = the provider's own confirmations, counted through THE ONE
    // campaign-evidence count (lib/outcomes/reconciliation.ts
    // countCampaignDeliveryEvidence — the same count behind an e-mail campaign's
    // delivered_count). Read with the service client only AFTER the ownership
    // gate above, pinned to the SESSION tenant. An open or a click is itself a
    // provider report that the message arrived, so the confirmed number is never
    // below the opened or clicked rows (each is a floor; the largest is kept —
    // never their sum, which would count one message twice).
    const { createServiceClient } = await import("@/lib/supabase/service")
    const evidence = await countCampaignDeliveryEvidence(createServiceClient(), { brokerageId: sessionBrokerageId, campaignId: params.newsletterId })
    if (!evidence.ok) return { success: false, error: `Could not read the delivery confirmations: ${evidence.refusal}` }
    const deliveredCount = Math.max(evidence.confirmed, openedCount, clickedCount)

    // The schedule row still contributes what only IT knows: the audience size
    // estimated when the issue was scheduled. A campaign sent straight from the
    // studio has no schedule row — that is not "not sent"; the ledger decides.
    const { data: schedule, error: scheduleError } = await supabase
      .from("newsletter_scheduled_sends")
      .select("recipient_count, sent_time")
      .eq("newsletter_id", params.newsletterId)
      .order("sent_time", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (scheduleError) {
      return { success: false, error: `Could not read the schedule: ${scheduleError.message}` }
    }

    if (totalSends === 0 && !schedule) {
      return { success: true, analytics: null, message: "Newsletter not yet sent" }
    }

    // Denominator: recipients the ledger actually processed, falling back to
    // the schedule-time estimate only when no per-recipient row exists yet.
    const recipientCount = totalSends > 0 ? totalSends : (schedule?.recipient_count ?? 0)

    const analytics = {
      recipientCount,
      /** handed to the mail provider (sent_at) — not a delivery */
      sent: sentCount,
      /** confirmed by the mail provider's own events; 0 until one arrives */
      delivered: deliveredCount,
      /** the delivery in words: confirmed, or "Sent, delivery not yet confirmed" — never a hand-over called delivered */
      deliveryStatus:
        deliveredCount > 0 ? `Delivered (provider confirmed): ${deliveredCount} of ${sentCount}`
        : sentCount > 0 ? DELIVERY_NOT_CONFIRMED_WORDS
        : "Not sent yet",
      opened: openedCount,
      clicked: clickedCount,
      bounced: bouncedCount,
      // There is NO per-campaign unsubscribe ledger in this schema —
      // newsletter_subscribers.status flips to 'unsubscribed' globally, with no
      // record of which issue prompted it. null, not a fabricated 0: the UI
      // renders it as "—" rather than claiming nobody unsubscribed.
      unsubscribed: null as number | null,
      // Rates over PROVIDER-CONFIRMED deliveries. Before the first confirmation
      // the open rate is WITHHELD (null), never a 0% — "nobody opened it" and
      // "we do not know it arrived" are different facts (follow-up 3).
      openRate: deliveredCount > 0 ? (openedCount / deliveredCount) * 100 : null,
      clickRate: openedCount > 0 ? (clickedCount / openedCount) * 100 : null,
      bounceRate: recipientCount > 0 ? (bouncedCount / recipientCount) * 100 : 0,
    }

    return { success: true, analytics }
  } catch (error) {
    console.error("[AI Newsletter] Analytics error:", error)
    return handleError(error, "getNewsletterAnalytics")
  }
}

// ============================================
// 8. AI PERFORMANCE ANALYZER
// ============================================
export async function aiAnalyzeNewsletterPerformance(params: { agentId?: string /* ignored — derived from session */; brokerageId?: string /* ignored — derived from session */; newsletterId?: string }) {
  try {
    const ctx = await getStaffAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionUserId = ctx.userId
    const sessionAgentId = ctx.agentId

    const supabase = await createClient()

    // If a specific newsletterId is provided, verify ownership before analyzing
    if (params.newsletterId) {
      if (!isValidUUID(params.newsletterId)) {
        return { success: false, error: "Invalid newsletter ID" }
      }
      const { data: ownershipRow } = await supabase
        .from("newsletter_campaigns")
        .select("brokerage_id")
        .eq("id", params.newsletterId)
        .maybeSingle()
      if (!ownershipRow || ownershipRow.brokerage_id !== sessionBrokerageId) {
        return { success: false, error: "Forbidden" }
      }
    }

    // Get historical performance. Same class rule as above — newsletter_campaigns
    // .agent_id is agents-class, and the session users id is not a substitute for
    // a missing agents row.
    let sends: Array<Record<string, unknown>> | null = null
    if (sessionAgentId) {
      // LITERAL columns, not "*" (both sides of the embed). The census cannot
      // see through a star, and this exact table is where the sibling defect
      // lived: getNewsletterAnalytics read five phantom columns
      // (opened_count/delivered_count/…) through a select("*") that refused
      // nothing — every metric came back undefined and rendered as 0% forever
      // (see the tombstone at the METRICS block above, ~:1209). Every column
      // named here exists live per scripts/schema-snapshot.ts
      // (newsletter_scheduled_sends :443, newsletter_campaigns :441).
      const { data, error: sendsErr } = await supabase
        .from("newsletter_scheduled_sends")
        .select(
          // unsubscribe_rate is DELIBERATELY absent from the embed: nothing
          // writes it — the engagement rollup stamps only open_rate/click_rate,
          // and this file's own getNewsletterAnalytics already returns
          // unsubscribed as an honest NULL because no per-campaign unsubscribe
          // fact exists in this schema (newsletter_subscribers.status flips
          // globally). Selecting a column no writer fills hands the model a
          // permanent zero dressed as a measurement (census 1b).
          "subject_line, preview_text, sent_time, scheduled_time, send_status, recipient_segment, recipient_count, ab_test_variant, newsletter:newsletter_campaigns!inner(campaign_name, subject_line, open_rate, click_rate, status, send_date)"
        )
        .eq("newsletter.agent_id", sessionAgentId)
        .eq("newsletter.brokerage_id", sessionBrokerageId)
        .order("sent_time", { ascending: false })
        .limit(20)
      if (sendsErr) console.error("[ai-newsletter] performance history read failed:", sendsErr.message)
      sends = data as Array<Record<string, unknown>> | null
    }

    const { object: analysis } = await generateObject({
      model: resolveModel("openai/gpt-4o-mini"),
      schema: z.object({
        overallPerformance: z.enum(["excellent", "good", "average", "needs_improvement"]),
        averageOpenRate: z.number(),
        averageClickRate: z.number(),
        trends: z.array(
          z.object({
            metric: z.string(),
            trend: z.enum(["improving", "stable", "declining"]),
            insight: z.string(),
          })
        ),
        topPerformingSubjects: z.array(z.string()),
        recommendations: z.array(
          z.object({
            area: z.string(),
            recommendation: z.string(),
            expectedImpact: z.string(),
          })
        ),
        nextActions: z.array(z.string()),
      }),
      prompt: `Analyze newsletter performance for this real estate agent.

Recent Sends: ${JSON.stringify(sends?.slice(0, 10) || [])}

Provide:
1. Overall performance assessment
2. Key trends
3. What's working well
4. Specific recommendations for improvement
5. Action items`,
    })

    return { success: true, analysis }
  } catch (error) {
    console.error("[AI Newsletter] Performance analysis error:", error)
    return handleError(error, "aiAnalyzeNewsletterPerformance")
  }
}

// ============================================
// 9. MANAGE SUBSCRIBERS
// ============================================
export async function manageSubscribers(params: {
  action: "add" | "remove" | "unsubscribe"
  email: string
  agentId?: string // ignored — derived from session
  brokerageId?: string // ignored — derived from session
  source?: string
}) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionAgentId = ctx.agentId

    // newsletter_subscribers.agent_id is agents-class — a users id here is an FK
    // violation on insert and a no-match on update, both of which supabase-js
    // reports as an ordinary empty result.
    if (!sessionAgentId) {
      return { success: false, error: "No agent profile for this user in this brokerage — subscribers have no owner to file under." }
    }
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: sessionBrokerageId, action: "marketing.newsletter_subscriber.manage", actor: { type: "user", userId: ctx.userId, agentId: sessionAgentId }, subject: { type: "newsletter_subscriber", id: null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { op: params.action } }, async () => {

    // The live UNIQUE is `newsletter_subscribers_brokerage_id_email_key
    // (brokerage_id, email)` — on the RAW email column. Without normalising,
    // "Bob@Example.com" and "bob@example.com" are two accepted rows for one
    // person, and that person then receives every newsletter twice. Normalise
    // before the constraint sees it.
    const email = String(params.email ?? "").trim().toLowerCase()
    if (!isValidEmail(email)) {
      return { success: false, error: "Enter a valid email address" }
    }

    const supabase = await createClient()

    if (params.action === "add") {
      // `source` has a live CHECK constraint; a value outside the vocabulary is
      // a 23514 the caller would see as an opaque database error.
      const ALLOWED_SOURCES = [
        "manual", "import", "form", "open_house", "qr_scan",
        "portal", "auto_lead_capture", "auto_contact", "auto_lifetime",
      ]
      const source = ALLOWED_SOURCES.includes(params.source ?? "") ? params.source! : "manual"

      const { data, error } = await supabase.from("newsletter_subscribers").insert({
        email,
        agent_id: sessionAgentId,
        brokerage_id: sessionBrokerageId,
        subscribed_at: new Date().toISOString(),
        source,
        status: "subscribed",
      })

      if (error) {
        // 23505 = the (brokerage_id, email) UNIQUE. That is the ordinary
        // "already on the list" case — including someone who UNSUBSCRIBED.
        // Re-subscribing an opt-out must be a deliberate act, so this reports
        // the state rather than flipping the row back to 'subscribed'.
        if ((error as { code?: string }).code === "23505") {
          return { success: false, error: "That email is already on this brokerage's list." }
        }
        throw error
      }
      revalidatePath("/content-studio")

      return { success: true, subscriber: data }
    }

    if (params.action === "unsubscribe" || params.action === "remove") {
      const { error } = await supabase
        .from("newsletter_subscribers")
        .update({ status: "unsubscribed", unsubscribed_at: new Date().toISOString() })
        .eq("email", email)
        .eq("agent_id", sessionAgentId)
        .eq("brokerage_id", sessionBrokerageId)

      if (error) throw error
      revalidatePath("/content-studio")

      return { success: true, message: "Subscriber removed" }
    }

    return { success: false, error: "Invalid action" }
    }))
  } catch (error) {
    return handleError(error, "manageSubscribers")
  }
}

export async function getNewsletters(_agentId?: string /* ignored — derived from session */) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId

    const supabase = await createClient()

    const { data, error } = await supabase
      .from("newsletter_campaigns")
      .select("*")
      .eq("brokerage_id", sessionBrokerageId)
      .order("created_at", { ascending: false })

    if (error) throw error

    return { success: true, newsletters: data || [] }
  } catch (error) {
    return handleError(error, "getNewsletters")
  }
}

/**
 * Delete a newsletter campaign.
 *
 * The newsletter list's Delete button called deleteEmailCampaign, which queries
 * `email_campaigns` by a `newsletter_campaigns` id — so it answered "Campaign
 * not found" every time and nothing on this screen could ever be deleted. That
 * is the third button on one screen pointed at the wrong table (Send and
 * Schedule were the other two): every action was written against the email
 * campaign lane while the list itself renders newsletter campaigns.
 *
 * Guards mirror deleteEmailCampaign — uuid, session brokerage ownership, and a
 * refusal on anything already sent — plus 'sending', because a campaign the
 * cron is mid-loop on must not have its row pulled out from under it.
 *
 * Hard delete is correct here: every child FK (newsletter_sections,
 * newsletter_scheduled_sends, newsletter_local_content, newsletter_video_renders)
 * is ON DELETE CASCADE, and the sent-campaign refusal means no delivery record
 * can be destroyed by it.
 */
export async function deleteNewsletterCampaign(newsletterId: string) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId

    if (!isValidUUID(newsletterId)) {
      return { success: false, error: "Invalid newsletter ID" }
    }
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: sessionBrokerageId, action: "marketing.newsletter_campaign.delete", actor: { type: "user", userId: ctx.userId }, subject: { type: "newsletter_campaign", id: newsletterId }, riskClass: "IRREVERSIBLE", reasonCode: "HUMAN_REQUESTED" }, async () => {

    const supabase = await createClient()

    const { data: existing, error: existingError } = await supabase
      .from("newsletter_campaigns")
      .select("id, status, brokerage_id")
      .eq("id", newsletterId)
      .maybeSingle()

    if (existingError) {
      return { success: false, error: `Could not read the newsletter: ${existingError.message}` }
    }
    if (!existing) return { success: false, error: "Newsletter not found" }
    if (existing.brokerage_id !== sessionBrokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (existing.status === "sent") {
      return { success: false, error: "Cannot delete a sent newsletter — its delivery record has to survive." }
    }
    if (existing.status === "sending") {
      return { success: false, error: "This newsletter is being sent right now — wait for it to finish." }
    }

    const { error } = await supabase
      .from("newsletter_campaigns")
      .delete()
      .eq("id", newsletterId)
      .eq("brokerage_id", sessionBrokerageId)

    if (error) {
      return { success: false, error: `Failed to delete the newsletter: ${error.message}` }
    }

    return { success: true }
    }))
  } catch (error) {
    return handleError(error, "deleteNewsletterCampaign")
  }
}

// TOMBSTONE (§6 one-vocabulary, lane E2 2026-08-28) — the "backward
// compatibility" aliases `createNewsletter` and `generateNewsletterContent`
// were deleted. They were duplicate SPELLINGS of the canonical names in this
// file — SURVIVORS: `createNewsletterCampaign` (above) and
// `aiWriteNewsletterContent` (above). A stripped-source census found zero
// callers of either alias outside the the actions barrel (app/actions/index, deleted this wave) barrel, which
// itself has zero importers.

// TOMBSTONE (wave 159, integrator — closing lane 159F6's OPEN row): `queueNewsletterForContact` was deleted from this "use server"
// file, where it was a PUBLIC endpoint taking the tenant id, the contact and a raw HTML body from its caller, and where it could
// not do its one caller's job (it read the contact through the session client; the workflow executor has no session). SURVIVOR:
// lib/workflow/adapters/newsletter.ts:24 `newsletterAdapter.execute` — the same send on the executor's service client, pinned to
// the enrollment's tenant, with the idempotency check, the queued/sent ledger row, the QR block and the action-ledger evidence.

export async function manageSubscriberBatch(params: {
  action: "add" | "remove" | "update_segment"
  contactIds: string[]
  agentId?: string // ignored — derived from session
  brokerageId?: string // ignored — derived from session
  segment?: string
}) {
  try {
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }
    const sessionBrokerageId = ctx.brokerageId
    const sessionAgentId = ctx.agentId

    // Same class rule as manageSubscribers — newsletter_subscribers.agent_id is
    // agents-class, so a missing agents profile is a refusal, not a users id.
    if (!sessionAgentId) {
      return { success: false, error: "No agent profile for this user in this brokerage — subscribers have no owner to file under." }
    }
    const { ledgerSessionAction, resultFamily } = await import("@/lib/kernel/action-ledger")
    return resultFamily(await ledgerSessionAction({ brokerageId: sessionBrokerageId, action: "marketing.newsletter_subscriber.manage_batch", actor: { type: "user", userId: ctx.userId, agentId: sessionAgentId }, subject: { type: "newsletter_subscriber", id: null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { op: params.action, requested: Array.isArray(params.contactIds) ? params.contactIds.length : 0 } }, async () => {

    // `contactIds` is a caller-supplied array driving one round trip per entry
    // (a scope read plus a write). Unbounded, this endpoint is an amplification
    // primitive: one request becomes arbitrarily many sequential queries. Cap
    // it and de-duplicate — the same id twice was two round trips for one row.
    const MAX_BATCH = 500
    const requestedIds = Array.isArray(params.contactIds) ? params.contactIds : []
    if (requestedIds.length > MAX_BATCH) {
      return {
        success: false,
        error: `Select ${MAX_BATCH} contacts or fewer per batch (received ${requestedIds.length}).`,
      }
    }
    const contactIds = Array.from(new Set(requestedIds))

    const supabase = await createClient()
    let affected = 0
    /** Contacts that were deliberately not subscribed, with the reason. */
    const skipped: Array<{ contactId: string; reason: string }> = []

    for (const contactId of contactIds) {
      if (!isValidUUID(contactId)) {
        skipped.push({ contactId, reason: "not a valid contact id" })
        continue
      }

      // WAVE 159 · ROUND QZ · LANE FQ4 — THE SAME CONTACT RULE AS EVERY OTHER CONTACT WRITE. The brokerage check below was
      // the only gate, and the read before it goes through the session client, so row security alone decided whose
      // subscription this endpoint (a "use server" export — a public door) may change. That is not the app's contact rule:
      // RLS admits a team lead by the contact's stale team_id until the m1465 twin is applied, and it applies neither the
      // per-office scope of a broker nor the assigned-only reach of a coordinator or ISA, nor the compliance officer's
      // read-only seat. A subscription change is a write to the person's mail, so it asks the ONE gate
      // (lib/auth/contact-access.ts assertCanActOnContact, intent "write") per contact — the gate the contact's own
      // screen, enrichment and agreements use — and a contact it refuses is SKIPPED with the reason, never changed.
      // (manageSubscribers above takes a typed address and reads no contacts row, so it has no contact to gate.)
      const gate = await assertCanActOnContact(contactId, { intent: "write" })
      if (!gate.ok) {
        skipped.push({
          contactId,
          reason: gate.code === "compliance_act"
            ? "a compliance officer does not change a contact's subscriptions"
            : /^Could not load/.test(gate.error)
              ? "could not be checked right now — nothing was changed"
              : "not one of the contacts you work — nothing was changed",
        })
        continue
      }

      // Verify the contact belongs to the session brokerage before mutating
      // subscription — AND read the columns the write actually needs.
      //
      // THIS SELECT USED TO BE `brokerage_id` ALONE, and the "add" branch below
      // then upserted a row with NO `email`. `newsletter_subscribers.email` is
      // NOT NULL (verified live), so EVERY batch add was rejected by the
      // database — and the upsert's error was never destructured while
      // `affected++` ran unconditionally, so this action reported "47 contacts
      // added" over 47 rows that do not exist. The name and opt-out flag are
      // read for the same reason the auto-enrolment lane reads them
      // (lib/content/newsletter-enrollment.ts): a subscriber row with no name is
      // a worse row, and mailing an opted-out contact is a CAN-SPAM problem, not
      // a preference.
      const { data: contactRow, error: contactErr } = await supabase
        .from("contacts")
        .select("brokerage_id, email, email_opt_out, first_name, last_name")
        .eq("id", contactId)
        .maybeSingle()
      if (contactErr) {
        skipped.push({ contactId, reason: `could not be read: ${contactErr.message}` })
        continue
      }
      if (!contactRow || contactRow.brokerage_id !== sessionBrokerageId) {
        skipped.push({ contactId, reason: "not in your brokerage" })
        continue
      }

      const email = String(contactRow.email ?? "").trim().toLowerCase()

      if (params.action === "add") {
        if (!isValidEmail(email)) {
          skipped.push({ contactId, reason: "no usable email address on the contact" })
          continue
        }
        if (contactRow.email_opt_out === true) {
          skipped.push({ contactId, reason: "contact has opted out of email" })
          continue
        }

        // NEVER RE-SUBSCRIBE AN OPT-OUT. Same rule the automatic enrolment lane
        // enforces: an unsubscribe is a decision the person made, and an
        // upsert would silently flip it back to 'subscribed'.
        const { data: existing, error: existingErr } = await supabase
          .from("newsletter_subscribers")
          .select("id, status")
          .eq("brokerage_id", sessionBrokerageId)
          .eq("email", email)
          .maybeSingle()
        if (existingErr) {
          skipped.push({ contactId, reason: `subscription state unreadable: ${existingErr.message}` })
          continue
        }
        if (existing?.status === "unsubscribed") {
          skipped.push({ contactId, reason: "previously unsubscribed — re-subscribing must be deliberate" })
          continue
        }

        // onConflict names the REAL unique — newsletter_subscribers_brokerage_id_email_key
        // (brokerage_id, email). Without it the upsert conflicts on the primary
        // key only, which a new row never collides on, so a second run inserted
        // a duplicate instead of updating.
        const { error: upsertErr } = await supabase
          .from("newsletter_subscribers")
          .upsert(
            {
              agent_id: sessionAgentId,
              brokerage_id: sessionBrokerageId,
              contact_id: contactId,
              email,
              first_name: contactRow.first_name ?? null,
              last_name: contactRow.last_name ?? null,
              status: "subscribed",
              source: "manual",
              ...(existing ? {} : { subscribed_at: new Date().toISOString() }),
            },
            { onConflict: "brokerage_id,email" },
          )
        if (upsertErr) {
          skipped.push({ contactId, reason: upsertErr.message })
          continue
        }
        affected++
      } else if (params.action === "remove") {
        // Count what the database actually changed. A zero-row update is not a
        // removal, and `affected++` on an unchecked update was reporting one.
        const { data: removed, error: removeErr } = await supabase
          .from("newsletter_subscribers")
          .update({ status: "unsubscribed", unsubscribed_at: new Date().toISOString() })
          .eq("contact_id", contactId)
          .eq("agent_id", sessionAgentId)
          .eq("brokerage_id", sessionBrokerageId)
          .select("id")
        if (removeErr) {
          skipped.push({ contactId, reason: removeErr.message })
          continue
        }
        if (!removed || removed.length === 0) {
          skipped.push({ contactId, reason: "was not on your list" })
          continue
        }
        affected += removed.length
      } else if (params.action === "update_segment" && params.segment) {
        // Segments are not modeled on newsletter_subscribers (audience targeting lives at the
        // newsletter_sections level via target_personas/target_locations). No-op rather than write a
        // phantom column.
        skipped.push({ contactId, reason: "segments are not stored on subscribers" })
      }
    }

    revalidatePath("/content-studio")
    revalidatePath("/newsletters")

    return { success: true, affected, skipped }
    }))
  } catch (error) {
    console.error("[AI Newsletter] Subscriber management error:", error)
    return handleError(error, "manageSubscriberBatch")
  }
}
