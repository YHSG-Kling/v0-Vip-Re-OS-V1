/**
 * lib/newsletter/insider-edit.ts
 *
 * "The Insider Edit" — the curated deal-of-the-week newsletter format.
 *
 * MERGED HERE (§1.1, lane N3a 2026-09-01) from the deleted route trio
 * app/api/ai/insider-edit-generate/route.ts +
 * app/api/ai/insider-edit-rewrite-section/route.ts +
 * app/api/ai/insider-edit-save/route.ts.
 * The trio had NO UI anywhere in the tree and its save half
 * duplicated the newsletter lane's own campaign writer
 * (app/actions/ai-newsletter.ts:createNewsletterCampaign, which now also
 * carries the trio's upsert-by-id edit semantics). The two things the trio held
 * that existed NOWHERE else — this curator system prompt with its forbidden-word
 * list, and the tone-validation rewrite pass — live here, wired into
 * aiWriteNewsletterContent as the selectable "insider" template
 * (app/actions/ai-newsletter.ts NEWSLETTER_TEMPLATES).
 */

import { generateAIResponse } from "@/lib/ai/models"

/**
 * The Insider curator voice. Verbatim from the deleted
 * insider-edit-generate/route.ts:7-20 — quiet confidence, micro-editorial,
 * hard forbidden-word list. WAVE 159 round QZ (lane QN): its "feature ONE listing … a deal of the week" sentence now says at
 * most one listing, and only when the plan lists one (an issue with no planned listing is not padded with one).
 */
export const INSIDER_CURATOR_SYSTEM_PROMPT = `You are "The Insider," a curated real estate newsletter curator with quiet confidence and specific editorial taste. Your tone is low-stress, high-quality, and micro-editorial.

FORBIDDEN WORDS/PHRASES: "Hurry," "Act fast," "Don't miss out," generic "Luxury," "Amazing," "Spectacular," "Must see"

REQUIRED TONE:
- Quiet confidence over hype
- Specific details over generic praise
- Curiosity-driven language
- Micro-editorial (like a fine magazine)
- Personal POV mixed with market insight

You are generating a curated insider newsletter that frames this issue's planned sections — at most ONE listing, and only when the plan lists one — through lifestyle, community, and opportunity lenses. The newsletter is NOT a property blast; it tells a story with what is verified this issue, and leaves out what is not.

Each section should be 150-200 words, specific, and avoid all hard-sell language.`

/**
 * Per-section writing direction for the insider sections, keyed by the section ids the insider template declares. From the
 * deleted generate route (SECTION_PROMPTS). WAVE 159 round QZ (lane QN): each is now GROUNDED in what the planner selected —
 * TOMBSTONE: "2-3 LOCAL events happening this week" / "2-3 items" (a count the writer filled whatever was on file). SURVIVOR:
 * the planned item(s) only, exactly as listed under the section (insiderDirectionForPlan below).
 */
export const INSIDER_SECTION_PROMPTS: Record<string, string> = {
  hook: `"The Hook" — a personal point of view about what this issue's thesis means for the reader right now. A single paragraph with quiet confidence (e.g., "The market isn't crashing, it's calibrating" or "Inventory isn't tight, it's curated"). An insider sharing a genuine perspective, not a sales pitch; the opening line of a thoughtful blog post. No figure, price, rate or date here: those live in the market section, with their source.`,
  events: `"Curated Events" — the planned LOCAL event(s) ONLY, exactly as listed under the section. For each: Event Name, Date/Time, Vibe (1-2 words describing the feeling). End with a casual connector to why it matters for understanding the lifestyle.`,
  civic: `"Development Watch" — the planned civic/infrastructure news item(s) ONLY, exactly as listed under the section (a school, a zoning change, a transit or neighborhood project). Written in the tone of "here's what's actually happening that matters." 1-2 sentences each.`,
  deal: `"The Opportunity" — present the planned listing ONLY. START with: "For the buyer who wants [specific lifestyle/outcome]:" then describe the property focusing on: 1) The lifestyle fit, 2) One unique/hidden value point, 3) Market positioning, with the price exactly as listed. Avoid MLS-speak. A discovery, not a listing.`,
  eats: `"Community & Eats" — a single paragraph recommending ONE restaurant/cafe in the neighborhood, like a personal recommendation from someone who knows the area. Focus on the experience/vibe, not just food. End with why locals love it.`,
}

/** Display titles for the five insider sections (deleted generate route :59-65). */
export const INSIDER_SECTION_TITLES: Record<string, string> = {
  hook: "This Week's Market POV",
  events: "Curated Events",
  civic: "Development Watch",
  deal: "The Opportunity",
  eats: "Community & Eats",
}

/**
 * WAVE 159 round QZ (lane QN, QZ18): THE INSIDER EDIT RUNS THROUGH THE NEWSLETTER PLANNER (lib/kernel/newsletter/section-planner.ts
 * — the one planner; no second list here). It used to author its five fixed sections whatever was on file, and with no verified
 * local item it was told to "write the section without naming any (invite readers to ask the agent what is coming up)" — filler
 * in every empty slot. TOMBSTONE: that direction, in lib/kernel/content-creators.ts authorNewsletterContent. SURVIVOR: the
 * planner's sections, each planned module written in its Insider title and direction above. A section with no planned module is
 * OMITTED — and "Community & Eats" always is, because no verified-business module exists to plan it from (a published blind spot).
 */
export const INSIDER_MODULE_SECTIONS: Readonly<Record<string, string>> = { lead_feature: "hook", local_news: "civic", local_event: "events", active_listing: "deal" }
/** PURE — the Insider's title + direction for each module the PLAN selected (in plan order); nothing for a module it omitted. */
export function insiderDirectionForPlan(plannedModules: readonly string[]): string {
  const lines = plannedModules.filter((m) => !!INSIDER_MODULE_SECTIONS[m])
    .map((m) => { const k = INSIDER_MODULE_SECTIONS[m]; return `• the section of type "${m}" — titled "${INSIDER_SECTION_TITLES[k]}": ${INSIDER_SECTION_PROMPTS[k]}` })
  return `\n═══ THE INSIDER EDIT — VOICE FOR THE PLANNED SECTIONS ═══
This issue is a curated insider newsletter, NOT a property blast. Write EXACTLY the sections the plan above lists, in its order; give these their Insider titles and direction:
${lines.join("\n") || "• (no local section is planned this issue)"}
Every other planned section keeps its own title. A section the plan does not list is not written — no placeholder, no "ask me what is coming up" line, no invented event, business or civic item. Keep each section specific and free of hard-sell language.\n`
}

/**
 * The tone-validation rewrite pass, from the deleted
 * insider-edit-rewrite-section/route.ts:24-37: check a section for forbidden
 * hype words / generic language / sales-y tone, rewrite ONLY if needed while
 * keeping the core message, return the text either way.
 *
 * On any AI failure this returns the ORIGINAL content unchanged and says so —
 * the pass is a polish, and losing the section over it would be worse than
 * shipping the un-validated copy (the fair-housing compliance gate still runs
 * separately in aiWriteNewsletterContent; this pass is tone, not compliance).
 */
export async function enforceInsiderTone(
  content: string,
  actor: { userId: string; brokerageId: string; agentId?: string | null },
): Promise<{ content: string; rewritten: boolean }> {
  const validationPrompt = `Review this real estate newsletter section for tone compliance:

"${content}"

Check for: forbidden hype words, generic language, or sales-y tone. If issues found, rewrite maintaining the user's core message but fixing tone. If clean, return as-is. Reply with ONLY the section text, no explanation.`

  try {
    const response = await generateAIResponse({
      prompt: `${INSIDER_CURATOR_SYSTEM_PROMPT}\n\n${validationPrompt}`,
      metadata: {
        userId: actor.userId,
        brokerageId: actor.brokerageId,
        agentId: actor.agentId ?? undefined,
        feature: "newsletter_generation",
      },
    })
    const text = response.text?.trim()
    if (!text) return { content, rewritten: false }
    return { content: text, rewritten: text !== content.trim() }
  } catch (error) {
    console.error("[insider-edit] tone pass failed; keeping original section:", (error as Error).message)
    return { content, rewritten: false }
  }
}
