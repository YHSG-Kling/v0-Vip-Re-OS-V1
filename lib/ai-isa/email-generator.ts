// NOT a server-action module (2026-09-03, lane R3-A; template
// lib/behavior-learning/preference-updater.ts:1-9). The module-level "use server"
// that stood here published generatePersonalizedEmail(context) (pure copy
// assembly) and logEmailActivity(leadId, brokerageId, …) as public HTTP doors
// with no gate — the second one a service client WRITING an activities row
// under a caller-supplied brokerageId: section 4's named IDOR shape, on a
// write. Every caller is in-process server code (re-verified 2026-09-03):
//   · lib/ai-isa/index.ts (the barrel), whose only value importers are the
//     "use server" actions app/actions/ai-isa/engage-contact.ts:30,
//     handle-inbound-email.ts:19 and initiate-engagement.ts:31
// so the directive published nothing anyone needed. `server-only` makes a future
// client import fail at build time instead of bundling the service credential.
// brokerageId is now an IN-PROCESS CONTRACT: with the door closed, the server
// caller that supplies it is the gate.
import "server-only"

import { createServiceClient } from '@/lib/supabase/service'
import { collectError } from '@/lib/errors/collect-error'
import { generationalCohortFromAge, type GenerationalCohort } from '@/lib/kernel/education'

// TOMBSTONE: lib/ai-isa/first-touch-copy.ts merged here (its one importer); this file is the survivor.
// lib/ai-isa/first-touch-copy.ts
// ─────────────────────────────────────────────────────────────────────────────
// THEM-FIRST first-touch email copy — cohort-toned + brand-voiced, replacing the
// hardcoded template that ignored both the lead's generation and the brokerage brand.
//
//   • GENERATIONAL TONE — the opener adapts to the lead's cohort (the SAME canonical
//     vocabulary the portal education + adaptive re-engagement use): terse for gen-z,
//     warm/relationship-led for boomer, efficient for gen-x.
//   • BRAND VOICE — the brokerage tagline + the assistant's name/persona carry the
//     brand's voice into the sign-off (it was loaded but never applied).
//
// FAIR HOUSING SAFE BY CONSTRUCTION: tone only — never references race, religion, sex,
// national origin, disability, familial status, or age itself (the first-touch-copy
// simulator asserts this). The evaluateOutbound compliance gate + the brand's
// prohibited-word screen still run downstream before any send.

// Cohort-appropriate first-touch OPENER (an introduction tone — distinct from the
// re-engagement follow-up). Style only; no protected-class language.
const COHORT_OPENER: Record<GenerationalCohort, string> = {
  gen_z:      "Saw you were checking out",
  millennial: "I noticed you've been exploring",
  gen_x:      "I see you're looking into",
  boomer:     "Thanks for taking the time to look into",
  silent:     "It's a pleasure to connect with you about",
  unknown:    "I noticed you're exploring",
}

// Cohort-appropriate closing nudge — pace/warmth only.
const COHORT_CLOSE: Record<GenerationalCohort, string> = {
  gen_z:      "Reply whenever — even a one-liner helps.",
  millennial: "Reply anytime and I'll make the next step easy.",
  gen_x:      "Reply when it's convenient and I'll get you what you need.",
  boomer:     "Please feel free to reply whenever the timing feels right — I'm glad to help.",
  silent:     "Please reach out at your convenience; there is no rush at all.",
  unknown:    "Just reply to this email whenever you're ready and I'll take it from there.",
}

interface FirstTouchCopyInput {
  firstName: string
  cohort: GenerationalCohort
  propertyInterest?: string | null
  timeline?: string | null
  motivationType?: string | null
  budgetMin?: number | null
  budgetMax?: number | null
  /** Assistant name (brand voice's human face) used to sign off. */
  assistantName: string
  personaLabel?: string | null
  /** Brokerage brand tagline — carries the brand voice into the message. */
  brandTagline?: string | null
  /** True when a personalized intro video is embedded below the body. */
  hasVideo?: boolean
}

interface FirstTouchCopy {
  subject: string
  body: string
}

/** PURE. Compose the cohort-toned, brand-voiced first-touch email. */
export function buildFirstTouchEmail(i: FirstTouchCopyInput): FirstTouchCopy {
  const opener = COHORT_OPENER[i.cohort] ?? COHORT_OPENER.unknown
  const close = COHORT_CLOSE[i.cohort] ?? COHORT_CLOSE.unknown
  const interest = i.propertyInterest?.trim() || "properties in the area"
  const timelinePart = i.timeline?.trim() ? ` with a view to ${i.timeline.trim()}` : ""
  const motivation = i.motivationType?.trim()
    ? `Understanding where you're at, I wanted to share a few insights that fit your situation.`
    : `I wanted to share a few resources that might be useful for you.`
  const budgetPart =
    typeof i.budgetMin === "number" && typeof i.budgetMax === "number"
      ? `Working within $${i.budgetMin.toLocaleString()}–$${i.budgetMax.toLocaleString()}, `
      : ""
  const videoLine = i.hasVideo
    ? "I've put together a short personal video below that walks through exactly how we can help."
    : "I'd love to walk you through exactly how we can help whenever you have a moment."

  const taglineLine = i.brandTagline?.trim() ? `\n${i.brandTagline.trim()}` : ""

  const body = [
    `Hi ${i.firstName},`,
    "",
    `${opener} ${interest}${timelinePart}. ${motivation}`,
    "",
    `${budgetPart}${videoLine}`,
    ...(i.hasVideo ? ["", "[Video will be embedded here]"] : []),
    "",
    `This isn't about pushing you into anything — it's about making sure you have the right information whenever you're ready.`,
    "",
    close,
    "",
    `Best regards,`,
    `${i.assistantName}${i.personaLabel ? `\n${i.personaLabel}` : ""}${taglineLine}`,
  ].join("\n")

  const subject = i.propertyInterest?.trim()
    ? `About your ${i.propertyInterest.trim()} search`
    : `Resources for ${i.firstName}`

  return { subject, body }
}


export interface LeadEmailContext {
  leadId: string
  firstName: string
  lastName: string
  email: string
  motivation_type?: string
  property_interest?: string
  budget_min?: number
  budget_max?: number
  timeline?: string
  lead_score?: number
  enrichment_context?: Record<string, any>
  /** Brand voice system block from loadBrandVoicePrompt — injected into email tone/vocabulary */
  brandVoiceBlock?: string
  /** Brokerage brand tagline (brand voice) — carried into the email sign-off. */
  brandTagline?: string | null
  /** Assistant name from ai_identity_profiles — used as the email sign-off name */
  assistantName?: string
  /** Persona label from ai_identity_profiles — shown in greeting context */
  personaLabel?: string | null
  /** The lead's generational cohort (from enrichment age) — tones the opener them-first. */
  cohort?: GenerationalCohort
}

export async function generatePersonalizedEmail(context: LeadEmailContext) {
  const signingName = context.assistantName ?? 'Your Real Estate Team'

  // Resolve cohort from the explicit value, else from any age in the enrichment context.
  const enrichAge = context.enrichment_context?.age
  const cohort: GenerationalCohort =
    context.cohort ?? (typeof enrichAge === 'number' ? generationalCohortFromAge(enrichAge) : 'unknown')

  // Cohort-toned + brand-voiced body (pure, Fair-Housing safe). The compliance gate +
  // brand prohibited-word screen still run downstream before any send.
  const { subject, body } = buildFirstTouchEmail({
    firstName: context.firstName,
    cohort,
    propertyInterest: context.property_interest ?? null,
    timeline: context.timeline ?? null,
    motivationType: context.motivation_type ?? null,
    budgetMin: context.budget_min ?? null,
    budgetMax: context.budget_max ?? null,
    assistantName: signingName,
    personaLabel: context.personaLabel ?? null,
    brandTagline: context.brandTagline ?? null,
    hasVideo: true,
  })

  return {
    subject,
    body,
    fromName: signingName,
    replyTo: context.email,
  }
}

export async function logEmailActivity(
  leadId: string, 
  brokerageId: string,
  emailSent: boolean,
  errorMessage?: string
) {
  const supabase = createServiceClient()
  
  // Agent task (correct location, no changes) — activity_type: ai_isa_email
  // This row is the ONLY record of whether the ISA's first-touch email went out
  // — it is written for both the sent and the failed case. Losing it silently
  // means the OS cannot say whether a lead was ever contacted, which is exactly
  // the question the ISA's next-touch logic asks.
  const { error: activityError } = await supabase.from('activities').insert({
    contact_id: null, // leads are NOT contacts — activities.contact_id FKs contacts(id)
    entity_type: 'lead',
    entity_id: leadId,
    brokerage_id: brokerageId,
    activity_type: 'ai_isa_email',
    title: emailSent ? 'AI ISA First Email Sent' : 'AI ISA Email Failed',
    description: emailSent 
      ? 'Personalized first-touch email sent by AI ISA system'
      : `Email send failed: ${errorMessage}`,
    status: emailSent ? 'completed' : 'failed',
    created_at: new Date().toISOString()
  })

  if (activityError) {
    console.error('[ai-isa/email-generator] ISA email activity NOT recorded:', activityError.message)
  }

  if (!emailSent && errorMessage) {
    await collectError({
      workflowName: 'ai_isa_first_email',
      errorMessage,
      severity: 'medium',
      brokerageId,
      leadId,
      context: { leadId },
      client: supabase,
    })
  }
}
