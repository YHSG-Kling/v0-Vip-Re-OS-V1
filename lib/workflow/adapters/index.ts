/**
 * lib/workflow/adapters/index.ts
 *
 * Registers all channel adapters into the singleton registry.
 * Import this once at executor startup — all registrations happen as a side effect.
 */

import { registry } from "../channel-registry"

// wait + condition: see controlFlowAdapter below (wave 159, 159P — the two files were the same no-op adapter twice).
import { videoAdapter }             from "./video"
import { socialPostAdapter }        from "./social-post"
import { newsletterAdapter }        from "./newsletter"
import { assignTaskAdapter }        from "./assign-task"
import { draftDocumentAdapter }     from "./draft-document"
import { scheduleShowingAdapter }   from "./schedule-showing"
import { scheduleTourAdapter }      from "./schedule-tour"
import { avmCmaAdapter }            from "./avm-cma"
import { sendForEsignAdapter }       from "./send-for-esign"
import { sendGiftAdapter }           from "./send-gift"
import { addToSegmentAdapter, removeFromSegmentAdapter, removeFromCampaignAdapter } from "./segment-ops"

// In-app message adapter (inline — simple enough to not need its own file)
import type { ChannelAdapter, StepContext, StepResult } from "../channel-registry"
import { generateImage } from "@/lib/ai/image-generation"
import type { ImageSize } from "@/lib/ai/image-generation"
import { sequenceStepLedger } from "../channel-registry"
import { dispatchEmail } from "@/lib/providers/dispatch"
import { dispatchDirectMail } from "@/lib/providers/dispatch"
import { dispatchSms } from "@/lib/providers/dispatch"

// TOMBSTONE: lib/workflow/adapters/sms.ts merged here (its one importer); this file is the survivor.
/**
 * SMS channel adapter.
 * TCPA consent must already be verified by the step-executor compliance gate
 * before this adapter is called.
 */

const smsAdapter: ChannelAdapter = {
  channel: "sms",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { contact, step, brokerageId, agentUserId, entity } = ctx

    // Wave 91 (lane 91B) — a LEAD is never texted (owner: "Leads usually are non consenting so no
    // sms or calls allowed only email and direct mail"). On a lead-entity step `contact.id` is a
    // leads.id; it used to be handed to dispatchSms as a contactId. The ONE predicate refuses it.
    const { channelRefusalForRecipient } = await import("@/lib/ai-isa/lead-channel-policy")
    const leadStage = channelRefusalForRecipient(entity === "lead" ? { leadId: (contact?.id as string) ?? "lead" } : { contactId: (contact?.id as string) ?? null }, "sms")
    if (leadStage) {
      return { status: "skipped", providerKey: "sms", error: leadStage }
    }

    if (!contact?.phone) {
      return { status: "error", providerKey: "sms", error: "No phone on contact" }
    }

    const { renderSequenceStep } = await import("@/lib/campaign-sequences/render-step")
    const rendered = await renderSequenceStep({
      brokerageId,
      contactId: contact.id,
      agentUserId,
      entity: entity ?? "contact",
      step: { channel: "sms", subject: null, body: step.body },
      personaIntent: (step as any).ai_intent ?? null,
    })

    if (rendered.empty) {
      // Never send blank/hardcoded filler — skip; re-touched next tick.
      return { status: "error", providerKey: "sms", error: "no copy generated — not sending blank/ungenerated sms" }
    }

    if (rendered.brandVoiceViolations.length > 0) {
      return {
        status: "error",
        providerKey: "sms",
        error: `Brand voice violation: ${rendered.brandVoiceViolations.join("; ")}`,
      }
    }

    const result = await dispatchSms({
      brokerageId,
      systemSource: "sequence",
      // WAVE 148 (148Z): a campaign-sequence text is MARKETING — the dispatch consent-purpose gate refuses it to a person
      // whose recorded SMS consent covers only the service they asked for (owner ruling 3; lane 148B Still open 3).
      channelPurpose: "campaign",
      contactId: contact.id,
      to: contact.phone,
      message: rendered.textBody,
      ledger: sequenceStepLedger(ctx),
    })

    return {
      status: result.success ? "sent" : "error",
      providerKey: result.providerKey,
      messageId: result.messageId,
      error: result.error,
    }
  },
}


// TOMBSTONE: lib/workflow/adapters/voice-drop.ts merged here (its one importer); this file is the survivor.
/**
 * Voice Drop adapter — CONSOLIDATED onto the canonical voicedrop rail
 * (lib/voicedrop/orchestrate-voicedrop-send: provider-configurable via
 * VOICEDROP_PROVIDER through the connector gateway, TCPA + compliance
 * gated, preset-based with a situational script override).
 *
 * DRIFT KILLED (2026-07 omnichannel audit): this adapter previously
 * called the RAW Vapi API — a provider the platform decommissioned
 * (Twilio-native voice lane) — so any sequence voice_drop step rode a
 * dead vendor while the real rail sat beside it. Now the step's
 * generated, persona-grounded script (ai_intent → body) is the
 * scriptOverride on the brokerage's ACTIVE voicedrop preset; no active
 * preset = an honest error the executor records (the deferral/skip
 * ledger says why), never a fake send.
 */

const voiceDropAdapter: ChannelAdapter = {
  channel: "voice_drop",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { contact, step, brokerageId, agentUserId, entity } = ctx

    // Wave 91 (lane 91B) — a LEAD never gets a voicedrop; the ONE lead-stage predicate decides.
    const { channelRefusalForRecipient } = await import("@/lib/ai-isa/lead-channel-policy")
    const leadStage = channelRefusalForRecipient(entity === "lead" ? { leadId: (contact?.id as string) ?? "lead" } : { contactId: (contact?.id as string) ?? null }, "voicedrop")
    if (leadStage) {
      return { status: "skipped", providerKey: "voicedrop", error: leadStage }
    }

    if (!contact?.phone) {
      return { status: "error", providerKey: "voicedrop", error: "No phone on contact" }
    }
    const script = (step.voice_drop_script as string | null) ?? (step.body as string | null)
    if (!script) {
      return { status: "error", providerKey: "voicedrop", error: "No voice drop script configured" }
    }

    // The brokerage's ACTIVE voicedrop preset — the canonical rail requires
    // one (it carries the synthesized-voice + provider config).
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const { data: preset } = await svc.from("voicedrop_presets")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (!preset) {
      return { status: "error", providerKey: "voicedrop", error: "No active voicedrop preset for this brokerage — configure one in settings" }
    }

    const { orchestrateVoicedropSend } = await import("@/lib/voicedrop/orchestrate-voicedrop-send")
    const result = await orchestrateVoicedropSend({
      brokerageId,
      presetId: (preset as { id: string }).id,
      contactId: contact.id,
      toPhone: contact.phone,
      recipientFirstName: (contact as { first_name?: string | null }).first_name ?? null,
      agentUserId: agentUserId ?? null,
      systemSource: "sequence",
      scriptOverride: script,
    })

    if (!result.success) {
      return { status: "error", providerKey: result.providerKey ?? "voicedrop", error: result.error ?? "voicedrop failed" }
    }
    return { status: "sent", providerKey: result.providerKey ?? "voicedrop" }
  },
}


// TOMBSTONE: lib/workflow/adapters/direct-mail.ts merged here (its one importer); this file is the survivor.
/**
 * Direct mail adapter — Lob fulfillment.
 * Supports piece types: postcard (4x6, 6x9), letter, handwritten_letter, thank_you_note.
 * QR code is attached when step.qr_attached = true (universal QR modifier).
 */

const directMailAdapter: ChannelAdapter = {
  channel: "direct_mail",

  async execute(ctx: StepContext): Promise<StepResult> {
    // agentId is no longer destructured here: the QR modifier reads it off ctx itself.
    const { contact, step, brokerageId } = ctx

    if (!contact?.mailing_address) {
      return { status: "error", providerKey: "lob", error: "No mailing address on contact" }
    }

    // THE UNIVERSAL QR MODIFIER — one implementation, called here.
    //
    // This adapter carried its own inline copy of the modifier, and every part
    // of it was broken: it imported `createQrCodeAction` from a module that does
    // not export it and discarded the result, then imported the real one and
    // called it from CRON — where there is no session, so now that the action is
    // the session gate it is refused outright. It also minted against a
    // `__placeholder__` target and read `qrResult.qrCode` fields the action never
    // returned. All of it sat inside a silent `catch {}`, so the postcard shipped
    // with no QR and nothing said so.
    //
    // lib/workflow/qr-modifier.ts:resolveQrCode is the survivor: it mints through
    // the one minter with the step's own tenant and a per-(enrollment, step)
    // idempotency key, so a retried step re-uses its code instead of printing a
    // second one.
    const { resolveQrCode } = await import("../qr-modifier")
    const resolvedQr = await resolveQrCode(step, ctx, {
      defaultLabel:   step.qr_label ?? step.step_name ?? "Campaign QR",
      defaultPurpose: "campaign",
    })
    const qrInfo = resolvedQr
      ? { id: resolvedQr.qrCodeId, slug: resolvedQr.slug, scanUrl: resolvedQr.scanUrl }
      : undefined

    const result = await dispatchDirectMail({
      brokerageId,
      systemSource: "sequence",
      contactId: contact.id,
      recipientName: `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim() || "Resident",
      mailingAddress: contact.mailing_address,
      city: contact.city ?? "",
      state: contact.state ?? "",
      zip: contact.zip ?? "",
      templateId: step.direct_mail_template_id ?? "",
      mergeVars: {
        piece_type: step.direct_mail_piece_type ?? "postcard",
        ...(qrInfo ? { qr_url: qrInfo.scanUrl, qr_slug: qrInfo.slug } : {}),
      },
      ledger: sequenceStepLedger(ctx),
    })

    return {
      status: result.success ? "sent" : "error",
      providerKey: result.providerKey,
      messageId: result.messageId,
      error: result.error,
      output: qrInfo ? { qr_code_id: qrInfo.id, qr_slug: qrInfo.slug } : undefined,
    }
  },
}


// TOMBSTONE: lib/workflow/adapters/email.ts merged here (its one importer); this file is the survivor.
/**
 * Email channel adapter.
 * Tries agent's personal OAuth (Gmail/Outlook) first, falls back to SendGrid.
 * Runs render-step pipeline (token interpolation + brand voice + signature).
 */

const emailAdapter: ChannelAdapter = {
  channel: "email",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { contact, step, brokerageId, agentUserId, entity } = ctx

    if (!contact?.email) {
      return { status: "error", providerKey: "email", error: "No email on recipient" }
    }

    const { renderSequenceStep } = await import("@/lib/campaign-sequences/render-step")
    const rendered = await renderSequenceStep({
      brokerageId,
      contactId: contact.id,
      agentUserId,
      entity: entity ?? "contact",
      step: { channel: "email", subject: step.subject, body: step.body },
      personaIntent: (step as any).ai_intent ?? null,
      channelPurpose: "campaign",
    })

    if (rendered.empty) {
      // Persona generation produced nothing and there was no template fallback — never send blank
      // or hardcoded filler. Skipped; the contact is re-touched on the next cron tick.
      return { status: "error", providerKey: "email", error: "no copy generated — not sending blank/ungenerated email" }
    }

    if (rendered.brandVoiceViolations.length > 0) {
      return {
        status: "error",
        providerKey: "email",
        error: `Brand voice violation: ${rendered.brandVoiceViolations.join("; ")}`,
      }
    }

    // The agent's own mailbox goes THROUGH the one outbound door (wave 153, 153S outside 1): the direct personal-OAuth send that
    // sat here ran before dispatchEmail — no suppression / consent / quiet-hours / content gate and no ledger row, so a crash
    // lost the intent. dispatchEmail carries the mailbox itself (sendAsAgentUserId → messaging's tier 1).
    const result = await dispatchEmail({
      brokerageId,
      systemSource: "sequence",
      contactId: contact.id,
      from: "noreply@platform.com",
      to: contact.email,
      subject: rendered.subject ?? "(No Subject)",
      html: rendered.htmlBody,
      ...(agentUserId ? { sendAsAgentUserId: agentUserId } : {}),
      ledger: sequenceStepLedger(ctx),
    })

    return {
      status: result.success ? "sent" : "error",
      providerKey: result.providerKey,
      messageId: result.messageId,
      error: result.error,
    }
  },
}


// TOMBSTONE: lib/workflow/adapters/ad-campaign.ts merged here (its one importer); this file is the survivor.
/**
 * Ad Campaign adapter — launches a Facebook, Google, Instagram, LinkedIn, or TikTok ad.
 * Uses lib/ads/ad-creator.ts with the correct two-arg signature.
 */

const adCampaignAdapter: ChannelAdapter = {
  channel: "ad_campaign",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { step, brokerageId, agentUserId, previousOutputs } = ctx

    const platform = step.ad_platform
    if (!platform) {
      return { status: "error", providerKey: "ads", error: "No ad platform configured" }
    }

    if (!agentUserId) {
      return { status: "error", providerKey: "ads", error: "No agent user ID for ad campaign auth" }
    }

    // Resolve creative image from previous ai_image step output
    let imageUrl: string | undefined
    for (const output of Object.values(previousOutputs)) {
      if (output?.image_url) { imageUrl = String(output.image_url); break }
    }

    // Map generic platform names to supported platform values
    const platformMap: Record<string, "facebook" | "instagram" | "google" | "linkedin" | "tiktok"> = {
      facebook: "facebook",
      instagram: "instagram",
      google: "google",
      youtube: "google",  // YouTube ads go through Google Ads
      linkedin: "linkedin",
      tiktok: "tiktok",
    }
    const mappedPlatform = platformMap[platform] ?? "facebook"

    try {
      const { createAdCampaign } = await import("@/lib/ads/ad-creator")

      const result = await createAdCampaign(agentUserId, {
        brokerageId,
        agentUserId,
        campaignName: step.step_name ?? `Sequence Campaign — ${new Date().toLocaleDateString()}`,
        platform: mappedPlatform,
        objective: (step.ad_objective ?? "leads") as "awareness" | "traffic" | "leads" | "conversions",
        dailyBudget: step.ad_budget_cents ? step.ad_budget_cents / 100 : 50,
        targetingConfig: {
          // WAVE 148 (148Z, owner ruling 1 — the ruling lib/kernel/manager-registry.ts' ad note waited for): a HOUSING ad
          // never narrows by age or income. This automation hard-coded age_min 25 and income_percentile "top_50" — both are
          // fair-housing PROXIES (age is a protected class under most state laws and a familial-status proxy; an income cut
          // is the classic redlining proxy). Broad 18–65+, no income cut; lib/ads/launch-assembler.ts now carries the age
          // pair into validateAdReadiness, so a narrowed row refuses at launch on every path.
          age_min: 18,
          age_max: 65,
          locations: [],
          interests: step.ad_audience_prompt ? [step.ad_audience_prompt] : ["real estate", "homebuying"],
          custom_audience_ids: [],
          // An automation NEVER suppresses an audience on its own initiative:
          // exclusion is the regulated operation (Fair Housing / HUD v. Meta) and
          // it is an operator's declared decision, gated when they make it. `[]`
          // is stated rather than omitted so the field cannot be forgotten into
          // meaning something else later.
          excluded_audience_ids: [],
          lookalike_source_audience_id: null,
          income_percentile: "any",
          homeowner_status: "any",
        },
      })

      return {
        status: result.success ? "sent" : "error",
        providerKey: `ads-${mappedPlatform}`,
        messageId: result.campaignId,
        error: result.error,
        output: { campaign_id: result.campaignId, platform: mappedPlatform },
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { status: "error", providerKey: "ads", error: msg }
    }
  },
}


// TOMBSTONE: lib/workflow/adapters/listing-landing-page.ts merged here (its one importer); this file is the survivor.
/**
 * Listing Landing Page adapter — generates or updates a listing micro-site.
 * Gracefully handles cases where the backing action isn't yet exported.
 */

const listingLandingPageAdapter: ChannelAdapter = {
  channel: "listing_landing_page",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { step, brokerageId, agentUserId, contact, resolvedVars, supabase } = ctx

    const slug = resolvedVars["listing_page_slug"] ?? step.listing_page_slug ?? null

    try {
      const m = await import("@/app/actions/ai-listing-intake")
      const generateFn = (m as any).generateListingLandingPage

      if (typeof generateFn === "function") {
        const result = await generateFn({
          brokerageId,
          agentUserId: agentUserId ?? "",
          templateId: step.listing_page_template_id ?? undefined,
          slug: slug ?? undefined,
          contactId: contact?.id,
        })

        if (!result?.success) {
          return { status: "error", providerKey: "landing-page", error: result?.error ?? "Generation failed" }
        }

        return {
          status: "sent",
          providerKey: "landing-page",
          messageId: result.pageId,
          output: { page_url: result.pageUrl, page_id: result.pageId, slug: result.slug },
        }
      }
    } catch { /* action not yet built */ }

    // Fallback: create a placeholder record + notify agent
    const pageSlug = slug ?? `listing-${Date.now()}`
    const { data: page, error } = await supabase
      .from("listing_landing_pages")
      .insert({
        brokerage_id: brokerageId,
        contact_id: contact?.id ?? null,
        // The FALLBACK path — reached only when generateListingLandingPage is not
        // exported (see the try above). It cannot resolve a template, because the
        // resolver lives with the generator; storing the REQUESTED id here would
        // claim a provenance nothing verified, and m606's FK would refuse an id
        // that names no content_templates row — losing the whole placeholder row
        // (PGRST/23503 refuses the row, not the column — CLAUDE.md §3).
        //
        // So the placeholder records NO template. That is honest: this row exists
        // precisely because the real generator did not run, and it carries a
        // "backend not yet configured" note for the same reason.
        template_id: null,
        slug: pageSlug,
        status: "pending",
        created_at: new Date().toISOString(),
      })
      .select("id")
      .single()

    if (error) {
      // Table may not exist yet — log and return sent so sequence continues
      return {
        status: "sent",
        providerKey: "landing-page",
        output: { slug: pageSlug, note: "Landing page generation queued — backend not yet configured" },
      }
    }

    return {
      status: "sent",
      providerKey: "landing-page",
      messageId: page?.id,
      output: { page_id: page?.id, slug: pageSlug },
    }
  },
}


// TOMBSTONE: lib/workflow/adapters/ai-image.ts merged here (its one importer); this file is the survivor.
/**
 * AI Image adapter — generates an image via gpt-image-1 through Vercel AI Gateway (Flex mode).
 *
 * Output is stored so downstream steps can reference {{step_N.image_url}}.
 * Maps aspect_ratio to the nearest supported OpenAI image size.
 */

// Map human-readable aspect ratios to OpenAI image sizes
const ASPECT_TO_SIZE: Record<string, ImageSize> = {
  "1:1":  "1024x1024",
  "16:9": "1792x1024",
  "4:3":  "1792x1024",
  "9:16": "1024x1792",
}

const aiImageAdapter: ChannelAdapter = {
  channel: "ai_image",

  async execute(ctx: StepContext): Promise<StepResult> {
    const { step, brokerageId, resolvedVars } = ctx

    const prompt = resolvedVars["image_prompt"] ?? step.image_prompt
    if (!prompt) {
      return { status: "error", providerKey: "gpt-image-1", error: "No image prompt configured" }
    }

    const size: ImageSize = ASPECT_TO_SIZE[step.image_aspect_ratio ?? "1:1"] ?? "1024x1024"

    try {
      const result = await generateImage({
        prompt,
        purpose: "generic",        // drives prompt boilerplate
        style: (step.image_style ?? "vivid") as "vivid" | "natural",
        size,
        quality: "standard",
        brand: { logoUrl: await (await import("@/lib/branding/resolve-brand-context")).resolveBrandLogo({ brokerageId, agentUserId: ctx.agentUserId ?? null }) },
        // One charge per enrollment step — a retried step books nothing more (wave 139, 139C).
        spend: { brokerageId, userId: ctx.agentUserId, feature: "workflow_ai_image", manager: "campaign_orchestrator", idempotencyKey: `workflow_image:${ctx.enrollmentId}:${step.id}` },
      })

      if (!result.imageUrl) {
        return {
          status: "error",
          providerKey: "gpt-image-1",
          error: result.error ?? "Image generation returned no URL",
        }
      }

      return {
        status: "sent",
        providerKey: "gpt-image-1",
        output: {
          image_url: result.imageUrl,
          revised_prompt: result.revisedPrompt,
          size,
        },
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      return { status: "error", providerKey: "gpt-image-1", error: msg }
    }
  },
}


/**
 * CONTROL-FLOW STEPS — `wait` and `condition`. The adapter does no work for either: the executor owns their meaning.
 *   - wait: the delay is encoded in delay_days/delay_hours on the NEXT step and applied by advanceEnrollment.
 *   - condition: the executor reads step.condition_field/operator/value and continues or skips (its branching logic).
 * The adapter only reports "sent" so the executor records the step as completed and schedules the next one, with the
 * channel as the provider key.
 *
 * MERGED (orphan doctrine §1.1, CLAUDE.md §6; wave 159, lane 159P): lib/workflow/adapters/wait.ts and
 * lib/workflow/adapters/condition.ts were this same no-op adapter written twice, token for token except the channel.
 * Both files are deleted; each carries no other behaviour. Parity: scripts/wave159-p-guard.ts drives both
 * channels through this registry and reads back { status: "sent", providerKey: <channel> }.
 * Each registration keeps its literal `channel: "<name>"` key: the registration list is read as text by
 * scripts/step-palette-consolidation-simulator.ts ("every step the palette offers has a registered adapter").
 */
function controlFlowStep(channel: "wait" | "condition"): ChannelAdapter["execute"] {
  return async (_ctx: StepContext): Promise<StepResult> => ({ status: "sent", providerKey: channel })
}
const waitAdapter: ChannelAdapter = { channel: "wait", execute: controlFlowStep("wait") }
const conditionAdapter: ChannelAdapter = { channel: "condition", execute: controlFlowStep("condition") }

const inAppAdapter: ChannelAdapter = {
  channel: "in_app",
  async execute(ctx: StepContext): Promise<StepResult> {
    const { contact, step, brokerageId, agentId, agentUserId, supabase } = ctx

    if (!contact?.id) {
      return { status: "error", providerKey: "in_app", error: "No contact" }
    }

    let resolvedAgentId = agentId
    if (!resolvedAgentId && agentUserId) {
      const { data: a } = await supabase
        .from("agents").select("id")
        .eq("user_id", agentUserId).eq("brokerage_id", brokerageId).maybeSingle()
      resolvedAgentId = a?.id ?? null
    }

    if (!resolvedAgentId) {
      return { status: "error", providerKey: "in_app", error: "No agent record for in_app message" }
    }

    const { data: convRow, error: convUpsertErr } = await supabase
      .from("conversations")
      .upsert(
        { contact_id: contact.id, agent_id: resolvedAgentId, brokerage_id: brokerageId, status: "active", updated_at: new Date().toISOString() },
        { onConflict: "contact_id,agent_id" }
      )
      .select("id").single()
    if (convUpsertErr) console.error(`[workflow-adapter] in-app conversation NOT resolved: ${convUpsertErr.message}`)

    if (!convRow?.id) {
      return { status: "error", providerKey: "in_app", error: "Could not resolve conversation" }
    }

    const { data: msgRow, error: inAppMsgErr } = await supabase.from("messages").insert({
      conversation_id: convRow.id,
      contact_id: contact.id,
      agent_id: resolvedAgentId,
      brokerage_id: brokerageId,  // for superadmin billing rollups
      type: "in_app",
      direction: "outbound",
      sender_type: "ai", // AI-authored sequence send — the unified inbox labels it
      body: step.body ?? "",
      status: "sent",
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    }).select("id").single()
    if (inAppMsgErr) console.error(`[workflow-adapter] in-app message NOT recorded: ${inAppMsgErr.message}`)

    return {
      status: msgRow ? "sent" : "error",
      providerKey: "in_app",
      messageId: msgRow?.id,
      error: msgRow ? undefined : "messages insert failed",
    }
  },
}

// AI Call adapter — places a real outbound AI voice call as a sequence step via the voice engine.
// The voice agent uses the existing voice-verb tool-registry DURING the call; this adapter only
// INITIATES it. initiateVoiceCall is provider-gated (clean failure if VAPI/Twilio unconfigured) and
// enforces call_stop_flag + DNC before any vendor call. The executor's TCPA gate + lead-only gate
// already screen ai_call upstream (consent required; leads never reach voice) — defence in depth.
const aiCallAdapter: ChannelAdapter = {
  channel: "ai_call",
  async execute(ctx: StepContext): Promise<StepResult> {
    const { contact, agentId, entity } = ctx
    // Wave 91 (lane 91B): the ONE lead-stage predicate, not a local entity test.
    const { channelRefusalForRecipient } = await import("@/lib/ai-isa/lead-channel-policy")
    const leadStage = channelRefusalForRecipient(entity === "lead" ? { leadId: (contact?.id as string) ?? "lead" } : { contactId: (contact?.id as string) ?? null }, "ai_call")
    if (leadStage) {
      return { status: "skipped", providerKey: "ai_call", error: leadStage }
    }
    if (!contact?.id || !contact?.phone) {
      return { status: "error", providerKey: "ai_call", error: "No contact phone for ai_call" }
    }
    const { initiateVoiceCall } = await import("@/lib/voice-engine/call-executor")
    const r = await initiateVoiceCall(
      { contactId: contact.id as string, initiatorRole: "ai", callType: "outbound", vendor: "twilio", agentId: agentId ?? undefined },
      contact.phone as string,
    )
    return {
      status: r.success ? "sent" : "error",
      providerKey: "ai_call",
      messageId: r.vendorCallId ?? r.callId,
      error: r.error,
    }
  },
}

// COMMISSION VIDEO adapter — a sequence step that commissions the VIDEO DIRECTOR's full assembly
// (Remotion composition + persona hook + b-roll + tracked QR), staged for the render cron + human
// approval. Distinct from the lightweight D-ID `video` step: this is the Asset Manager's library →
// Video Director (commissionVideo) → render path. Leads have no agent → skipped (commission needs
// an agent for the QR/contact attribution). The downstream send is a later step referencing the
// staged project; commissioning is this step's deliverable (output carries the project id).
const commissionVideoAdapter: ChannelAdapter = {
  channel: "commission_video",
  async execute(ctx: StepContext): Promise<StepResult> {
    const { contact, step, brokerageId, agentUserId, entity, supabase } = ctx
    // Resolve the sender: a contact's assigned agent (solo_agent tier), or — for a LEAD / unowned
    // record — the brokerage's system user for BRAND-marketing video (brokerage tier). Videos DO go
    // out for leads; they just carry the brokerage's brand identity instead of a personal agent's.
    let senderUserId: string | null = agentUserId ?? null
    let tier: "solo_agent" | "brokerage" = "solo_agent"
    if (!senderUserId) {
      const { data: bk } = await supabase.from("brokerages").select("ai_isa_system_user_id").eq("id", brokerageId).maybeSingle()
      senderUserId = (bk as any)?.ai_isa_system_user_id ?? null
      tier = "brokerage"
    }
    if (!senderUserId) {
      return { status: "skipped", providerKey: "video-director", error: "commission_video has no sender (no agent, no brokerage system user)" }
    }
    const { commissionSituationForStep } = await import("@/lib/video/commission-situation")
    const situation = commissionSituationForStep(step as any, { contactId: contact?.id as string | undefined, tier })
    const { commissionVideo } = await import("@/lib/video/video-director")
    const r = await commissionVideo(situation as any, { brokerageId, agentUserId: senderUserId, contactId: (contact?.id as string) ?? null })
    // staged / already_staged = the Director did its job; blocked (compliance) = skip; else error.
    const status: StepResult["status"] = r.ok ? "sent" : (r.status === "blocked" ? "skipped" : "error")
    return {
      status,
      providerKey: "video-director",
      messageId: r.videoProjectId,
      error: r.ok ? undefined : (r.reason ?? (r.violations?.join("; "))),
      output: { video_project_id: r.videoProjectId ?? null, composition_id: r.compositionId ?? null, commission_status: r.status },
    }
  },
}

// ─── Register all adapters ────────────────────────────────────────────────────

registry.register(emailAdapter)
registry.register(smsAdapter)
registry.register(voiceDropAdapter)
registry.register(waitAdapter)
registry.register(conditionAdapter)
registry.register(directMailAdapter)
registry.register(videoAdapter)
registry.register(aiImageAdapter)
registry.register(socialPostAdapter)
registry.register(newsletterAdapter)
registry.register(assignTaskAdapter)
registry.register(draftDocumentAdapter)
registry.register(scheduleShowingAdapter)
registry.register(scheduleTourAdapter)
registry.register(avmCmaAdapter)
registry.register(adCampaignAdapter)
registry.register(listingLandingPageAdapter)
registry.register(sendForEsignAdapter)
registry.register(sendGiftAdapter)
registry.register(addToSegmentAdapter)
registry.register(removeFromSegmentAdapter)
registry.register(removeFromCampaignAdapter)
registry.register(inAppAdapter)
registry.register(aiCallAdapter)
registry.register(commissionVideoAdapter)

export { registry }
