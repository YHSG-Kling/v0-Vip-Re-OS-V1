/**
 * lib/buyer-consultation/consultation-render.ts
 *
 * The BuyerConsultationSlide PRODUCER — near-mirror of the live
 * ListingSectionReel lane (lib/listing-presentation/section-render.ts:112-239).
 * BuyerConsultationSlide has been registered (remotion/Root.tsx, m168 registry)
 * with no producer since Wave 39; the owner ruled it gets one BUILT (§1.2).
 *
 * ENTITY: REUSES listing_presentations + presentation_sections — a row with
 * presentation_type='buyer_consultation' (the column carries NO CHECK; only
 * `status` is constrained — scripts/check-vocabularies.ts listing_presentations)
 * whose sections are keyed by the six BuyerSlideKind values rides render_id,
 * the section drip, Gate 2, and delivery UNCHANGED.
 *
 * REFUSAL, NOT DEFAULTS: Remotion merges inputProps over defaultProps, so an
 * unsupplied required prop ships a CONFIDENT WRONG render
 * (lib/remotion/content-contract.ts header). Every slide's props pass
 * missingContentProps before the insert; a slide whose required data cannot be
 * resolved is SKIPPED with a recorded reason, and the deck refuses outright if
 * the title or closing slide cannot resolve — a deck is never staged empty.
 *
 * Not server-only: service client + pure narration. Never import from a client
 * component.
 */
import { createServiceClient } from "@/lib/supabase/service"
import {
  generateBuyerSlideNarration,
  BUYER_SLIDE_COMPOSITION,
  type BuyerSlideNarration,
} from "@/lib/buyer-consultation/consultation-narration"
import type { SectionSpec } from "@/lib/listing-presentation/section-drip"
import type { BuyerSlideKind, BuyerSearchExample } from "@/remotion/BuyerConsultationSlide"
import { missingContentProps, describeMissingContent } from "@/lib/remotion/content-contract"
// PURE (no DB, no server-only) — the companion-card gate and the hint cutter.
import { companionCard, seoHintFromNarration, VIDEO_COVER_THUMB } from "@/lib/geo/video-landing"
import { geometryFor } from "@/lib/remotion/composition-geometry"

/**
 * The slide's registered length, DERIVED from the geometry table that
 * test:remotion-setup proves equal to remotion/Root.tsx — a literal here with a
 * comment asserting "≤ the composition's frames" is not a bound (wave-20 rule);
 * a re-registration would silently outgrow it. The `?? 180` arm is unreachable
 * while BuyerConsultationSlide stays registered (the guard proves the table);
 * it exists only so a deregistration degrades to today's window instead of NaN.
 */
const BUYER_SLIDE_DURATION_FRAMES = geometryFor(BUYER_SLIDE_COMPOSITION)?.duration_frames ?? 180

/**
 * The canonical buyer-facing slide sequence — the buyer twin of the drip's
 * SECTION_SEQUENCE, keyed by the six BuyerSlideKind values
 * (remotion/BuyerConsultationSlide.tsx:40-46). Passed into
 * materializePresentationSections so ONE materializer + ONE timetable serve
 * both presentation types (§6 — extended, not forked).
 */
export const BUYER_SECTION_SEQUENCE: SectionSpec[] = [
  { key: "title",          title: "Your Home-Buying Plan",       body: { kind: "title" } },
  { key: "loan",           title: "Your Financing Power",        body: { kind: "loan" } },
  { key: "search",         title: "What Your Search Looks Like", body: { kind: "search" } },
  { key: "offer_strategy", title: "How We Win Your Offer",       body: { kind: "offer_strategy" } },
  { key: "timeline",       title: "From Offer To Keys",          body: { kind: "timeline" } },
  { key: "closing",        title: "Your Next Step",              body: { kind: "closing" } },
]

const BUYER_SLIDE_KINDS = new Set<string>(BUYER_SECTION_SEQUENCE.map((s) => s.key))

export interface RenderBuyerSlidesResult {
  ok:       boolean
  rendered: number
  /** Slides not staged, each with the recorded reason — never silent. */
  skipped:  Array<{ kind: string; reason: string }>
  /**
   * Slides that DID stage but ship as the static photo PIP because the avatar
   * track could not be submitted, each with the reason.
   *
   * A SEPARATE list on purpose: `skipped` means "no render exists", and folding
   * an avatar skip into it would report a slide that rendered fine as missing.
   * It is a list rather than a counter because the reasons differ per agent
   * (no ready avatar, no verified consent, a refused read) and the fix is
   * different for each.
   */
  avatarSkipped: Array<{ kind: string; reason: string }>
  error?:   string
}

/** Format a list price for the search card. Public list price of an active
 *  listing — legitimately shown to the buyer it was saved for (see the
 *  no-findSuggestedPriceLeaks note in consultation-narration.ts). */
function formatListPrice(n: number | null | undefined): string | null {
  if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null
  return `$${Math.round(n).toLocaleString("en-US")}`
}

interface SlideContext {
  agentName:      string
  agentTake:      string | null
  agentPhotoUrl:  string | null
  buyerFirstName: string | null
  areaName:       string | null
  brand:          Record<string, unknown>
  preApproved:    boolean
  hasLoanProfile: boolean
  loanBody:       string[] | null
  searchExamples: BuyerSearchExample[]
  timelineLabels: string[]
  qrCodeDataUrl:  string | null
}

/**
 * Render every un-rendered section of a buyer_consultation presentation as a
 * BuyerConsultationSlide, write each render_id back onto its section (counted
 * update — §3: an UPDATE that matches nothing also resolves), and request the
 * avatar track for each slide through the existing D-ID → Remotion handoff.
 */
export async function renderBuyerConsultationSlides(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
): Promise<RenderBuyerSlidesResult> {
  const supabase = client ?? createServiceClient()
  const none: RenderBuyerSlidesResult = { ok: false, rendered: 0, skipped: [], avatarSkipped: [] }

  const { data: pres, error: presErr } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, agent_user_id, contact_id, presentation_type")
    .eq("id", presentationId)
    .maybeSingle()
  if (presErr) return { ...none, error: `presentation unreadable: ${presErr.message}` }
  if (!pres?.brokerage_id) return { ...none, error: "presentation not found" }
  if (pres.presentation_type !== "buyer_consultation") {
    return { ...none, error: `presentation_type is '${pres.presentation_type}' — not a buyer consultation` }
  }
  if (!pres.contact_id) return { ...none, error: "presentation has no contact" }

  // ── Agent name + take (lifted verbatim from section-render.ts:130-137) ────
  let agentName = "Your Agent"
  let agentTake: string | null = null
  if (pres.agent_user_id) {
    const { data: u, error: uErr } = await supabase.from("users").select("first_name, last_name, presentation_take").eq("id", pres.agent_user_id).maybeSingle()
    if (uErr) console.warn(`[consultation-render] agent user unreadable: ${uErr.message}`)
    const full = [(u as any)?.first_name, (u as any)?.last_name].filter(Boolean).join(" ").trim()
    if (full) agentName = full
    agentTake = (u as any)?.presentation_take ?? null
  }
  // Agent photo — the PIP fallback when no avatar video exists. agents is keyed
  // by user_id here (agents.id and users.id are DISJOINT — §3). Cosmetic. The
  // agents.id is kept for the avatar request below: ai_video_projects.agent_id
  // FKs agents(id) (scripts/schema-fk-map.ts), so the users-class id must never
  // be written there.
  let agentPhotoUrl: string | null = null
  let agentRecordId: string | null = null
  if (pres.agent_user_id) {
    const { data: a, error: aErr } = await supabase.from("agents").select("id, photo_url, profile_image_url").eq("user_id", pres.agent_user_id).maybeSingle()
    if (aErr) console.warn(`[consultation-render] agent photo unreadable: ${aErr.message}`)
    agentPhotoUrl = (a as any)?.photo_url ?? (a as any)?.profile_image_url ?? null
    agentRecordId = (a as any)?.id ?? null
  }

  // ── Brokerage brand (mirror of section-render.ts:141-153) ─────────────────
  const { data: brk, error: brkErr } = await supabase
    .from("brokerages")
    .select("name, logo_url, license_number, license_state")
    .eq("id", pres.brokerage_id)
    .maybeSingle()
  if (brkErr) console.warn(`[consultation-render] brokerage unreadable: ${brkErr.message}`)
  const brand = {
    primaryColor:  "#0F172A",
    accentColor:   "#F59E0B",
    brokerageName: (brk as any)?.name ?? "Your Brokerage",
    logoUrl:       (brk as any)?.logo_url ?? undefined,
    licenseLine:   [(brk as any)?.license_number, (brk as any)?.license_state].filter(Boolean).join(" · ") || undefined,
    showEhoMark:   true,
  }

  // ── The buyer ─────────────────────────────────────────────────────────────
  const { data: contact, error: cErr } = await supabase
    .from("contacts")
    .select("first_name, city, state, contact_persona")
    .eq("id", pres.contact_id)
    .eq("brokerage_id", pres.brokerage_id)
    .maybeSingle()
  if (cErr) return { ...none, error: `contact unreadable: ${cErr.message}` }
  const buyerFirstName = (contact as any)?.first_name ?? null
  const areaName = [(contact as any)?.city, (contact as any)?.state].filter(Boolean).join(", ") || null

  // ── loan slide: buyer_financial_profiles pre-approval state ───────────────
  // {error} read: a refused read is NOT "no profile" — it skips the slide with
  // the refusal as the reason rather than claiming the buyer has no financing.
  let hasLoanProfile = false
  let preApproved = false
  let loanBody: string[] | null = null
  let loanReadError: string | null = null
  {
    const { data: fin, error: finErr } = await supabase
      .from("buyer_financial_profiles")
      .select("pre_approval_amount, pre_approval_lender, pre_approval_expires_at, is_cash_buyer, finance_type, verified")
      .eq("contact_id", pres.contact_id)
      .eq("brokerage_id", pres.brokerage_id)
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (finErr) loanReadError = finErr.message
    else if (fin) {
      hasLoanProfile = true
      const f = fin as any
      preApproved = f.pre_approval_amount != null || f.is_cash_buyer === true
      // Qualitative on purpose: the profile's own facts, no invented terms. The
      // amount itself is the buyer's private number for the meeting, not a
      // 1920px headline.
      if (f.is_cash_buyer === true) {
        loanBody = ["You're positioned as a cash buyer — the strongest seat at the table.", "We'll plan how to use that leverage when we meet."]
      } else if (f.pre_approval_amount != null) {
        loanBody = [
          `A pre-approval is on file${f.pre_approval_lender ? ` with ${f.pre_approval_lender}` : ""}${f.verified ? " (verified)" : ""}.`,
          "We'll walk through exactly what it unlocks for your offers when we meet.",
        ]
      } else {
        loanBody = [
          `Your financing profile is started${f.finance_type ? ` (${String(f.finance_type).replace(/_/g, " ")})` : ""} — pre-approval is the next move.`,
          "It defines your search and strengthens every offer. We'll map it together.",
        ]
      }
    }
  }

  // ── search slide: saved_properties (the writer at
  //    app/crm/contacts/[contactId]/search/search-client.tsx:330-342 stamps the
  //    IDX snapshot columns read here). Requires ≥1 complete example — the
  //    composition's empty-state is a Studio placeholder that must never ship
  //    in a client video, so no examples ⇒ the slide is SKIPPED, not staged
  //    empty. property_preferences only ENRICHES the body copy (it holds
  //    inferred ranges/cities, which cannot make an example card). ───────────
  let searchExamples: BuyerSearchExample[] = []
  let searchBodyHint: string | null = null
  let searchReadError: string | null = null
  {
    const { data: saved, error: savedErr } = await supabase
      .from("saved_properties")
      .select("property_address, city, state, list_price, bedrooms, bathrooms, primary_photo_url, saved_at, dismissed")
      .eq("contact_id", pres.contact_id)
      .eq("brokerage_id", pres.brokerage_id)
      .eq("dismissed", false)
      .order("saved_at", { ascending: false })
      .limit(6)
    if (savedErr) searchReadError = savedErr.message
    else {
      searchExamples = (saved ?? [])
        .map((r: any): BuyerSearchExample | null => {
          const price = formatListPrice(r.list_price)
          if (!r.property_address || !price) return null
          return {
            address:   String(r.property_address),
            cityState: [r.city, r.state].filter(Boolean).join(", "),
            price,
            bedrooms:  r.bedrooms != null ? String(r.bedrooms) : "—",
            bathrooms: r.bathrooms != null ? String(r.bathrooms) : "—",
            photoUrl:  r.primary_photo_url ?? null,
          }
        })
        .filter((x): x is BuyerSearchExample => x !== null)
        .slice(0, 3)
    }
    const { data: prefs, error: prefsErr } = await supabase
      .from("property_preferences")
      .select("inferred_cities, preferred_price_min, preferred_price_max")
      .eq("contact_id", pres.contact_id)
      .eq("brokerage_id", pres.brokerage_id)
      .maybeSingle()
    if (prefsErr) console.warn(`[consultation-render] property_preferences unreadable: ${prefsErr.message}`)
    const cities = ((prefs as any)?.inferred_cities ?? []) as unknown
    if (Array.isArray(cities) && cities.length > 0) {
      searchBodyHint = `Focused on ${cities.slice(0, 3).map(String).join(", ")}.`
    }
  }

  // ── timeline slide: the buyer journey checklist source — the same
  //    PERSONA_CONFIGS[persona].journeyStages that
  //    app/portal/[contactId]/journey/journey-checklist.tsx renders as the
  //    buyer's own checklist. Stage NAMES only (3-5). ────────────────────────
  let timelineLabels: string[] = []
  {
    const { getPersonaConfig, PERSONA_CONFIGS } = await import("@/lib/portal/persona-config")
    let cfg = getPersonaConfig(String((contact as any)?.contact_persona ?? "first_time_buyer"))
    // A buyer deck must never carry a seller journey — a seller-persona contact
    // booking a buyer consultation gets the canonical buyer journey.
    if (!cfg.isBuyer) cfg = PERSONA_CONFIGS.first_time_buyer
    timelineLabels = (cfg.journeyStages ?? []).map((s) => s.name).filter(Boolean).slice(0, 5)
  }

  // ── closing slide: tracked outro QR → the brokerage booking page. Same
  //    consult-CTA kind + entity the buyer-match reel uses
  //    (lib/agents/buyer-match-reel-producer.ts:192). Cosmetic — a refused mint
  //    degrades the badge, never the slide. ──────────────────────────────────
  let qrCodeDataUrl: string | null = null
  if (pres.agent_user_id) {
    try {
      const { mintVideoQr } = await import("@/lib/video/video-qr")
      const minted = await mintVideoQr(
        { brokerageId: pres.brokerage_id, agentUserId: pres.agent_user_id, kind: "explainer", contactId: pres.contact_id },
        supabase,
      )
      qrCodeDataUrl = minted?.qrCodeDataUrl ?? null
    } catch { /* QR is cosmetic chrome */ }
  }

  const ctx: SlideContext = {
    agentName, agentTake, agentPhotoUrl, buyerFirstName, areaName, brand,
    preApproved, hasLoanProfile, loanBody, searchExamples, timelineLabels, qrCodeDataUrl,
  }

  // ── Sections ──────────────────────────────────────────────────────────────
  const { data: sections, error: secErr } = await supabase
    .from("presentation_sections")
    .select("section_key, title, render_id")
    .eq("presentation_id", presentationId)
    .order("section_order")
  if (secErr) return { ...none, error: `sections unreadable: ${secErr.message}` }
  const list = (sections ?? []) as Array<{ section_key: string; title: string | null; render_id: string | null }>
  const slides = list.filter((s) => BUYER_SLIDE_KINDS.has(s.section_key))
  if (slides.length === 0) return { ...none, error: "presentation has no buyer slide sections" }
  const total = slides.length

  // Resolve every slide BEFORE inserting anything: title/closing are the deck's
  // frame — if either cannot resolve, the deck REFUSES rather than shipping a
  // frameless middle.
  type Resolved = { section: (typeof slides)[number]; slideNumber: number; narration: BuyerSlideNarration; extra: Record<string, unknown> } | { section: (typeof slides)[number]; skip: string }
  const resolved: Resolved[] = []
  for (let i = 0; i < slides.length; i++) {
    const s = slides[i]
    const kind = s.section_key as BuyerSlideKind
    if (s.render_id) { resolved.push({ section: s, skip: "already rendered" }); continue }

    // Kind-specific required data — refusal reasons recorded, never staged empty.
    let extra: Record<string, unknown> = {}
    if (kind === "loan") {
      if (loanReadError) { resolved.push({ section: s, skip: `buyer_financial_profiles read refused: ${loanReadError}` }); continue }
      if (!ctx.hasLoanProfile) { resolved.push({ section: s, skip: "no buyer_financial_profiles row — nothing true to say about financing" }); continue }
      // Wave 91 (lane 91E — the first real render of the loan kind): the slide was staged with
      // heroImageUrl null below, so its 58 % photo box printed "Photo placeholder" to the buyer.
      // The hero is the first home THIS buyer saved (the search slide's own photo, a public list
      // photo already shown to them); with none, the slide lays its copy out full-width.
      const hero = ctx.searchExamples.find((e) => typeof e.photoUrl === "string" && e.photoUrl.length > 0)?.photoUrl ?? null
      if (hero) extra.heroImageUrl = hero
    }
    if (kind === "search") {
      if (searchReadError) { resolved.push({ section: s, skip: `saved_properties read refused: ${searchReadError}` }); continue }
      if (ctx.searchExamples.length === 0) { resolved.push({ section: s, skip: "no saved properties to show — the slide is not staged empty" }); continue }
      extra.searchExamples = ctx.searchExamples
    }
    if (kind === "timeline") {
      if (ctx.timelineLabels.length < 3) { resolved.push({ section: s, skip: `only ${ctx.timelineLabels.length} journey stage labels resolved (need 3-5)` }); continue }
      extra.timelineLabels = ctx.timelineLabels
    }
    if (kind === "closing" && ctx.qrCodeDataUrl) {
      extra.qrCodeDataUrl = ctx.qrCodeDataUrl
      extra.qrCaption = "Scan to book your consultation"
    }

    const narration = await generateBuyerSlideNarration({
      kind,
      agentName:      ctx.agentName,
      brokerageName:  String((ctx.brand as any).brokerageName ?? "Your Brokerage"),
      buyerFirstName: ctx.buyerFirstName,
      areaName:       ctx.areaName,
      agentTake:      ctx.agentTake,
      preApproved:    ctx.preApproved,
    })
    // Kind-resolved body overrides the generic authored copy where real data exists.
    if (kind === "loan" && ctx.loanBody) narration.body = ctx.loanBody
    if (kind === "search" && searchBodyHint) narration.body = [...narration.body, searchBodyHint]

    resolved.push({ section: s, slideNumber: i + 1, narration, extra })
  }

  const unresolvable = (k: string) =>
    resolved.find((r) => r.section.section_key === k && "skip" in r && r.skip !== "already rendered") as { skip: string } | undefined
  const titleGap = unresolvable("title")
  const closingGap = unresolvable("closing")
  if (titleGap || closingGap) {
    return { ...none, error: `deck refused — ${titleGap ? `title: ${titleGap.skip}` : `closing: ${closingGap!.skip}`}` }
  }

  // ── Stage each slide (mirror of section-render.ts:200-235) ────────────────
  const result: RenderBuyerSlidesResult = { ok: true, rendered: 0, skipped: [], avatarSkipped: [] }
  for (const r of resolved) {
    if ("skip" in r) {
      if (r.skip !== "already rendered") {
        console.warn(`[consultation-render] ${presentationId} slide '${r.section.section_key}' skipped: ${r.skip}`)
        result.skipped.push({ kind: r.section.section_key, reason: r.skip })
      }
      continue
    }
    const inputProps: Record<string, unknown> = {
      kind:            r.section.section_key,
      slideNumber:     r.slideNumber,
      totalSlides:     total,
      title:           r.section.title ?? "Your Home-Buying Plan",
      body:            r.narration.body,
      narrationScript: r.narration.script,
      // SOUND-OFF CAPTIONS (wave 61 caption-consolidation audit) — the SAME
      // narration.script the avatar/voice-clone speaks (narrationScript above),
      // never a second text (§6): CaptionLayer estimates timing from it when no
      // real alignment cues are staged.
      captionScript:   r.narration.script,
      agentName:       ctx.agentName,
      agentPhotoUrl:   ctx.agentPhotoUrl,
      avatarVideoUrl:  null,
      avatarStartFrame: 0,
      // The PIP window is the whole slide — derived from the registered
      // duration_frames (BUYER_SLIDE_DURATION_FRAMES above), not a literal.
      avatarEndFrame:  BUYER_SLIDE_DURATION_FRAMES,
      heroImageUrl:    null,
      brand:           ctx.brand,
      ...r.extra,
    }
    // ── THE COMPANION SHARE CARD (§1.2) ──────────────────────────────────────
    // BuyerConsultationSlide declares thumbnail_composition_id='VideoCoverThumb'
    // (m168), so render-composition renders a still beside each slide and writes
    // it to thumbnail_url — the og:image and the player poster on /v/[slug].
    // This producer staged none, so the still was completed from
    // VideoCoverThumb's Studio fixture and a buyer's personal deck shipped a
    // fabricated listing as its share image.
    //
    // `agentName` never falls back to the literal "Your Agent" the way the SLIDE
    // props do (ctx.agentName's own default). That string is VideoCoverThumb's
    // sample value, so staging it by hand would satisfy isSupplied while meaning
    // precisely what the contract refuses; the brokerage name is a real name and
    // is used instead, and when there is neither the card is refused.
    // The hint is the slide's OWN narration, which the fair-housing belt in
    // consultation-narration.ts has already cleared (a hard hit returns the
    // deterministic script, so what is cut here is never un-screened text).
    const brokerageName = String((ctx.brand as Record<string, unknown>).brokerageName ?? "").trim()
    const cardAgentName = ctx.agentName && ctx.agentName !== "Your Agent" ? ctx.agentName : brokerageName
    const slideCard = companionCard(VIDEO_COVER_THUMB, {
      kind:     "presentation",
      title:    r.section.title ?? "Your Home-Buying Plan",
      subtitle: `Slide ${r.slideNumber} of ${total}`,
      eyebrow:  "BUYER CONSULTATION",
      agentName: cardAgentName,
      agentPhotoUrl: ctx.agentPhotoUrl,
      brand:    ctx.brand,
      seoHint:  seoHintFromNarration(r.narration.script),
    })
    if (slideCard.card) inputProps.thumbnail_props = slideCard.card
    else console.warn(`[consultation-render] ${presentationId} slide '${r.section.section_key}' ships without a share card — ${describeMissingContent(VIDEO_COVER_THUMB, slideCard.missing)}`)
    // The SAME question the render backstop will ask, asked first — refusal by
    // name at staging, so no queue row or spend exists for an unrenderable slide.
    const missing = missingContentProps(BUYER_SLIDE_COMPOSITION, inputProps)
    if (missing.length > 0) {
      const why = describeMissingContent(BUYER_SLIDE_COMPOSITION, missing)
      console.warn(`[consultation-render] ${presentationId} slide '${r.section.section_key}' refused: ${why}`)
      result.skipped.push({ kind: r.section.section_key, reason: why })
      continue
    }
    const { data: render, error: insErr } = await supabase
      .from("remotion_composition_renders")
      .insert({
        brokerage_id:    pres.brokerage_id,
        composition_id:  BUYER_SLIDE_COMPOSITION,
        agent_user_id:   pres.agent_user_id ?? null,
        entity_type:     "listing_presentation",
        entity_id:       presentationId,
        used_did_avatar: false,
        used_voiceover:  false,
        render_status:   "queued",
        input_props:     inputProps,
        scope_type:      "agent",
        scope_id:        pres.agent_user_id ?? null,
        requested_via:   "cron",
        is_published:    false,
      })
      .select("id")
      .single()
    if (insErr || !render) {
      result.skipped.push({ kind: r.section.section_key, reason: `render insert refused: ${insErr?.message ?? "no row returned"}` })
      continue
    }
    const renderId = (render as { id: string }).id

    // COUNTED update (§3): an UPDATE that matches nothing also resolves with a
    // null error — .select() the update and count what came back, because a
    // render row pointing at no section is a video the drip can never deliver.
    const { data: updated, error: updErr } = await supabase
      .from("presentation_sections")
      .update({ render_id: renderId })
      .eq("presentation_id", presentationId)
      .eq("section_key", r.section.section_key)
      .select("id")
    if (updErr) {
      result.skipped.push({ kind: r.section.section_key, reason: `render_id write refused: ${updErr.message}` })
      continue
    }
    if (!updated || updated.length === 0) {
      result.skipped.push({ kind: r.section.section_key, reason: "render_id write matched no section row" })
      continue
    }
    result.rendered++

    // ── Avatar (finish-spec: AVATAR_LED circle_pip) ──────────────────────────
    //    THE LANE WAS DARK. This block used to INSERT the request row at
    //    status='draft' with no provider_job_id and no D-ID submit anywhere in
    //    the tree. poll-did-videos adopts only
    //    (status='generating' AND provider_job_id IS NOT NULL AND
    //    provider_metadata->>provider='did'), and director-reel-render adopts
    //    only (status='queued' AND video_metadata.director_key AND
    //    provider_metadata.composition_id) — this row matched neither, so it sat
    //    forever: a writer with no reader. Every buyer consultation deck has
    //    shipped as the photo-PIP cut since the lane was built, and the
    //    orchestrator's target_render_id READER, which exists to serve exactly
    //    this handoff, has never executed once.
    //
    //    The submit now happens, through the ONE shared submit path
    //    (lib/video/avatar-track-submit.ts) that the seller-update lane and the
    //    section-narration lane also call — same preconditions, same consent
    //    rule, same fair-housing screen, same identity-class care. The REQUEST
    //    is still built by the orchestrator's own builder, so the shape of the
    //    contract stays where it is declared (§6).
    //
    //    Still best-effort: the photo-PIP render above is the guaranteed
    //    deliverable, and no failure here un-stages it.
    try {
      const { resolveAgentNarrationAssets } = await import("@/lib/listing-presentation/section-narration-orchestrator")
      const assets = await resolveAgentNarrationAssets(supabase, pres.agent_user_id, pres.brokerage_id)
      if (assets.avatarSource && r.narration.script && agentRecordId) {
        const { buildBuyerSlideCompositionRequest } = await import("@/lib/video/avatar-render-orchestrator")
        const request = buildBuyerSlideCompositionRequest({ presentationId, inputProps })
        if (request) {
          const { submitAvatarTrack } = await import("@/lib/video/avatar-track-submit")
          const sub = await submitAvatarTrack(supabase, {
            brokerageId:    pres.brokerage_id,
            // agents-class id (ai_video_projects.agent_id → agents.id) — the
            // presentation's agent_user_id is USERS class and must not cross.
            agentRecordId,
            agentUserId:    pres.agent_user_id ?? null,
            script:         r.narration.script,
            targetRenderId: renderId,
            title:          `Buyer consultation slide ${r.section.section_key}`,
            // An admitted value of the live video_type CHECK (m119) and the
            // literal truth of the row: one chapter of a presentation deck.
            videoType:       "presentation_chapter",
            videoTypeIntent: "buyer_consultation_slide",
            contactId:       pres.contact_id,
            request,
            // NO voiceoverUrl on purpose: BuyerConsultationSlide declares no
            // voiceoverUrl prop, so the avatar track IS the audio.
          })
          if (!sub.submitted) {
            console.warn(`[consultation-render] '${r.section.section_key}' ships as the photo PIP — ${sub.reason}`)
            result.avatarSkipped.push({ kind: r.section.section_key, reason: sub.reason })
          }
        }
      }
    } catch { /* avatar is additive — the slide already renders with the photo PIP */ }
  }

  return result
}

// ═══ WAVE 159 (lane 159D; G159-09, owner canary 43) — THE BUYER'S PRINTABLE CONSULTATION PACK ═══════════════════════════════
//
// Measured at a695bfb14: a booked buyer consultation produced six narrated slide cards and nothing printable. The owner: the buyer
// consultation is "its own substantive branded printable PDF, zero seller pricing reels, zero seller net-sheet material". This is
// that pack — objectives, readiness and financing, the buyer's own criteria and saved homes, tours (the Shopping manager's, OC-12),
// market context from the homes THEY saved, the representation agreement and how the agent is paid, offers, inspections and a real
// next step — every line from the buyer's own records, a write-in blank where nothing is on file. It never reads a net sheet, a
// CMA or a seller's price: the loader below selects none of those columns. Accountable manager: shopping_agent. Rendered by the
// ONE PDF engine (artifact-pdf renderPrintPiecePdf), stored by the ONE artifact producer (kind buyer_consultation_pack, private).

type BuyerDb = { from: (table: string) => any }

export interface BuyerConsultationFacts {
  brokerageId: string
  presentationId: string
  principalUserId: string
  contactId: string
  buyerName: string | null
  /** 2-letter state of the consultation row (listing_presentations.state). */
  state: string | null
  appointmentAt: string | null
  criteria: { city: string | null; propertyType: string | null; beds: number | null; baths: number | null; budgetMin: number | null; budgetMax: number | null; timeline: string | null; motivation: string | null }
  finance: { financeType: string | null; cash: boolean | null; preApprovalAmount: number | null; preApprovalLender: string | null; preApprovalExpires: string | null; downPaymentPercent: number | null; letterType: string | null; verified: boolean | null } | null
  agreement: { type: string | null; status: string | null; effective: string | null; expires: string | null; payer: string | null; pct: number | null; flat: number | null } | null
  saved: Array<{ city: string | null; beds: number | null; baths: number | null; listPrice: number | null; propertyType: string | null; interest: string | null; verifiedSource: string | null }>
  tours: Array<{ date: string | null; status: string | null }>
}

/**
 * Reads ONE buyer consultation's facts, every read pinned to the tenant; a refused read is a refusal (never "nothing on file").
 *
 * @proofSeam scripts/wave159-d-guard.ts drives the tenant-pinned loader against its fake client (cross-tenant negative); the production caller is the render door in this file.
 */
export async function loadBuyerConsultationFacts(svc: BuyerDb, a: { brokerageId: string; presentationId: string }): Promise<{ ok: true; facts: BuyerConsultationFacts } | { ok: false; error: string }> {
  const { data: pres, error } = await svc.from("listing_presentations").select("id, brokerage_id, contact_id, agent_user_id, presentation_type, appointment_at, state").eq("id", a.presentationId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, error: `The consultation could not be read (${error.message}).` }
  if (!pres) return { ok: false, error: "That consultation is not in this workspace." }
  if (String(pres.presentation_type ?? "").trim().toLowerCase() !== "buyer_consultation") return { ok: false, error: "This is a seller's plan — a buyer consultation pack is made only for a buyer consultation." }
  if (!pres.contact_id || !pres.agent_user_id) return { ok: false, error: "The consultation names no buyer or no agent." }
  const b = a.brokerageId
  const { data: ct, error: cErr } = await svc.from("contacts").select("first_name, last_name, city, property_type, beds, baths, budget_min, budget_max, timeline, motivation_type, deleted_at").eq("id", pres.contact_id).eq("brokerage_id", b).maybeSingle()
  if (cErr) return { ok: false, error: `The buyer's record could not be read (${cErr.message}).` }
  if (!ct || ct.deleted_at) return { ok: false, error: "The buyer is no longer in this workspace." }
  const { data: fin, error: fErr } = await svc.from("buyer_financial_profiles").select("finance_type, is_cash_buyer, pre_approval_amount, pre_approval_lender, pre_approval_expires_at, down_payment_percent, letter_type, verified").eq("contact_id", pres.contact_id).eq("brokerage_id", b).maybeSingle()
  if (fErr) return { ok: false, error: `The buyer's financing could not be read (${fErr.message}).` }
  const { data: ags, error: aErr } = await svc.from("buyer_broker_agreements").select("agreement_type, status, effective_date, expiration_date, commission_payer, commission_percentage, commission_flat_amount, created_at").eq("buyer_contact_id", pres.contact_id).eq("brokerage_id", b).order("created_at", { ascending: false }).limit(5)
  if (aErr) return { ok: false, error: `The buyer agreement could not be read (${aErr.message}).` }
  const { data: sv, error: sErr } = await svc.from("saved_properties").select("city, bedrooms, bathrooms, list_price, property_type, interest_level, last_verified_source, dismissed").eq("contact_id", pres.contact_id).eq("brokerage_id", b).limit(50)
  if (sErr) return { ok: false, error: `The buyer's saved homes could not be read (${sErr.message}).` }
  const { data: tr, error: tErr } = await svc.from("tours").select("tour_date, status").eq("contact_id", pres.contact_id).eq("brokerage_id", b).limit(10)
  if (tErr) return { ok: false, error: `The buyer's tours could not be read (${tErr.message}).` }
  const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v))
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null)
  // The agreement in force: the newest that is not cancelled, superseded or expired (live CHECK: active / cancelled / draft /
  // expired / pending_signature / superseded).
  const ag = ((ags ?? []) as Array<Record<string, any>>).find((x) => !["cancelled", "superseded", "expired"].includes(String(x.status ?? ""))) ?? null
  const c = ct as Record<string, any>
  return { ok: true, facts: {
    brokerageId: b, presentationId: String(pres.id), principalUserId: String(pres.agent_user_id), contactId: String(pres.contact_id),
    buyerName: [str(c.first_name), str(c.last_name)].filter(Boolean).join(" ") || null, state: str(pres.state), appointmentAt: str(pres.appointment_at),
    criteria: { city: str(c.city), propertyType: str(c.property_type), beds: num(c.beds), baths: num(c.baths), budgetMin: num(c.budget_min), budgetMax: num(c.budget_max), timeline: str(c.timeline), motivation: str(c.motivation_type) },
    finance: fin ? { financeType: str(fin.finance_type), cash: typeof fin.is_cash_buyer === "boolean" ? fin.is_cash_buyer : null, preApprovalAmount: num(fin.pre_approval_amount), preApprovalLender: str(fin.pre_approval_lender), preApprovalExpires: str(fin.pre_approval_expires_at), downPaymentPercent: num(fin.down_payment_percent), letterType: str(fin.letter_type), verified: typeof fin.verified === "boolean" ? fin.verified : null } : null,
    agreement: ag ? { type: str(ag.agreement_type), status: str(ag.status), effective: str(ag.effective_date), expires: str(ag.expiration_date), payer: str(ag.commission_payer), pct: num(ag.commission_percentage), flat: num(ag.commission_flat_amount) } : null,
    saved: ((sv ?? []) as Array<Record<string, any>>).filter((x) => x.dismissed !== true).map((x) => ({ city: str(x.city), beds: num(x.bedrooms), baths: num(x.bathrooms), listPrice: num(x.list_price), propertyType: str(x.property_type), interest: str(x.interest_level), verifiedSource: str(x.last_verified_source) })),
    tours: ((tr ?? []) as Array<Record<string, any>>).map((x) => ({ date: str(x.tour_date), status: str(x.status) })),
  } }
}

const packUsd = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`
/** Plain words for a stored value nobody mapped — never a snake_case key on paper. */
const packWords = (s: string | null) => (s ? s.replace(/_/g, " ").replace(/\s+/g, " ").trim() : null)
const packDay = (iso: string | null) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? new Date(`${iso.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" }) : null)
/** contacts.timeline's live CHECK, in buckets (CLAUDE.md §5 — never 30/60/90). */
const TIMELINE_WORDS: Record<string, string> = { immediate: "Right away", "1-3_months": "In the next 1–3 months", "3-6_months": "In 3–6 months", "6-12_months": "In 6–12 months", "12+_months": "In more than a year", researching: "Still researching" }
/** buyer_financial_profiles.finance_type's live CHECK. */
const FINANCE_WORDS: Record<string, string> = { conventional: "Conventional loan", fha: "FHA loan", va: "VA loan", usda: "USDA loan", cash: "Cash", jumbo: "Jumbo loan", bridge: "Bridge loan", other: "Other financing" }
/** buyer_broker_agreements' live CHECKs. */
const AGREEMENT_WORDS: Record<string, string> = { exclusive: "Exclusive buyer agreement", non_exclusive: "Non-exclusive buyer agreement", open: "Open buyer agreement", showing_only: "Showing-only agreement" }
const AGREEMENT_STATUS_WORDS: Record<string, string> = { active: "signed and in force", draft: "drafted, not yet sent", pending_signature: "sent for your signature" }
const PAYER_WORDS: Record<string, string> = { buyer: "You, the buyer", seller: "The seller, if the offer says so", either: "You or the seller, as the offer sets out", split: "Shared between you and the seller, as the offer sets out" }
/** saved_properties.last_verified_source's live CHECK. */
const VERIFIED_SOURCE_WORDS: Record<string, string> = { idx_mls: "the MLS", rentcast_listing: "a listing data feed", buyer_url: "the link you sent", tenant_listing: "our brokerage's own listing" }

/**
 * PURE — the buyer's pack from THEIR facts. Every section is always present; a fact nobody gave us prints as a write-in blank
 * "to confirm together" and is named in `blanks`. No seller material can enter: this function's only inputs are the buyer's
 * facts and the brand.
 *
 * @proofSeam scripts/wave159-d-guard.ts drives the pure pack composer on fixture facts; the production caller is the render door in this file.
 */
export function buyerConsultationPackInput(f: BuyerConsultationFacts, brand: import("@/lib/documents/client-pdf").ClientPdfBrand, opts: { createdAt?: Date | null } = {}): { input: import("@/lib/documents/artifact-pdf").PrintPieceInput; blanks: string[] } {
  type Page = import("@/lib/documents/artifact-pdf").PrintPiecePage
  const blanks: string[] = []
  const field = (label: string, value: string | null, ask?: string) => { if (!value && ask) blanks.push(ask); return { label, value } }
  const cr = f.criteria
  const budget = cr.budgetMin != null && cr.budgetMax != null ? `${packUsd(cr.budgetMin)} to ${packUsd(cr.budgetMax)}` : cr.budgetMax != null ? `Up to ${packUsd(cr.budgetMax)}` : null
  const size = [cr.beds != null ? `${cr.beds}+ bedrooms` : null, cr.baths != null ? `${cr.baths}+ bathrooms` : null].filter(Boolean).join(", ") || null
  const fin = f.finance
  const cash = fin?.cash === true || fin?.financeType === "cash"
  const finType = fin ? (cash ? "Cash" : FINANCE_WORDS[String(fin.financeType ?? "")] ?? packWords(fin.financeType)) : null
  const preAmt = fin?.preApprovalAmount ?? null
  const letter = fin?.letterType === "pre_qualification" ? "Pre-qualification" : "Pre-approval"
  const pre = preAmt != null ? `${letter} for ${packUsd(preAmt)}${fin?.preApprovalLender ? ` from ${fin.preApprovalLender}` : ""}${fin?.preApprovalExpires ? `, valid until ${packDay(fin.preApprovalExpires)}` : ""}${fin?.verified ? " — letter checked by your agent" : " — letter not yet checked"}` : null
  const priced = f.saved.filter((s) => s.listPrice != null)
  const lo = priced.length ? Math.min(...priced.map((s) => s.listPrice!)) : null
  const hi = priced.length ? Math.max(...priced.map((s) => s.listPrice!)) : null
  const cities = [...new Set(f.saved.map((s) => s.city).filter((x): x is string => !!x))]
  const sources = [...new Set(f.saved.map((s) => s.verifiedSource).filter((x): x is string => !!x))].map((x) => VERIFIED_SOURCE_WORDS[x] ?? packWords(x))
  const over = preAmt != null && hi != null && hi > preAmt
  const ag = f.agreement
  const comp = ag ? (ag.pct != null ? `${ag.pct}% of the purchase price` : ag.flat != null ? `A flat fee of ${packUsd(ag.flat)}` : null) : null
  const appt = packDay(f.appointmentAt)
  const agent = brand.agentName ?? brand.brokerageName
  const expiresFirst = !!(fin?.preApprovalExpires && f.appointmentAt && fin.preApprovalExpires.slice(0, 10) < f.appointmentAt.slice(0, 10))
  const nextSteps = [
    ...(preAmt == null && !cash ? ["Talk to a lender and get a pre-approval letter — it sets your real price ceiling before we tour."] : []),
    ...(cash ? ["Have a recent proof-of-funds statement ready — sellers ask for it with a cash offer."] : []),
    ...(expiresFirst ? ["Your lender's letter expires before our consultation — ask your lender to refresh it."] : []),
    ...(!ag || ag.status !== "active" ? ["Review and sign the written buyer agreement before we tour — it states how I am paid, and that is negotiable."] : []),
    ...(f.saved.length < 3 ? ["Save at least three homes you like, so I can see what matters to you before we meet."] : []),
    ...(over ? [`Some homes you saved are listed above your ${letter.toLowerCase()} (${packUsd(preAmt!)}) — we start with that range.`] : []),
    appt ? `Our consultation: ${appt}. Bring your questions and your lender's contact.` : "We confirm our consultation time with you.",
  ]
  const savedTable: import("@/lib/documents/artifact-pdf").PrintBlock[] = f.saved.length
    ? [{ kind: "table", header: ["City", "Beds / baths", "List price", "Your interest"], rows: f.saved.slice(0, 10).map((s) => [s.city ?? "—", `${s.beds ?? "—"} / ${s.baths ?? "—"}`, s.listPrice != null ? packUsd(s.listPrice) : "not recorded", packWords(s.interest) ?? "—"]),
        note: `Asking prices as last checked${sources.length ? ` against ${sources.join(", ")}` : ""}. An asking price is what a seller hopes for, not what a home is worth.` }]
    : [{ kind: "fields", items: [field("Homes you like so far", null, "the homes the buyer likes")] }]
  const pages: Page[] = [
    { eyebrow: "Objectives", heading: "What you are looking for", subheading: "From your own answers — correct anything that has changed.", blocks: [{ kind: "fields", items: [
      field("Where", cr.city ?? (cities.length ? `Homes you saved in ${cities.slice(0, 3).join(", ")}` : null), "where the buyer wants to live"),
      field("Type of home", packWords(cr.propertyType)),
      field("Size", size, "how many bedrooms and bathrooms the buyer needs"),
      field("Budget", budget, "the buyer's budget"),
      field("Timing", cr.timeline ? TIMELINE_WORDS[cr.timeline] ?? packWords(cr.timeline) : null, "when the buyer wants to move"),
      field("Why you are moving", packWords(cr.motivation)),
    ] }] },
    { eyebrow: "Readiness", heading: "Your buying power", subheading: "What a seller asks to see before taking an offer seriously.", blocks: [{ kind: "fields", items: [
      field("How you plan to pay", finType, "how the buyer plans to pay"),
      field("Lender's letter", cash ? "Not needed for cash — a proof-of-funds statement is" : pre, "a lender's pre-approval"),
      field("Down payment", fin?.downPaymentPercent != null ? `${fin.downPaymentPercent}% of the price` : null),
    ] }, { kind: "cards", items: [
      { title: "Loan types we will compare", text: "Conventional, FHA, VA (for eligible service members and veterans), USDA (eligible areas) and cash. Your lender confirms what you qualify for — this pack is not a loan offer." },
    ] }] },
    { eyebrow: "Your search", heading: "The homes you have saved", subheading: f.saved.length ? `${f.saved.length} home${f.saved.length === 1 ? "" : "s"} on your list.` : "No saved homes yet.", blocks: savedTable },
    { eyebrow: "Market context", heading: "What your search tells us", subheading: "From the homes you saved — not a valuation of any home.", blocks: [{ kind: "cards", items: [
      { title: "Asking prices on your list", text: lo != null && hi != null ? (lo === hi ? `${packUsd(lo)}.` : `${packUsd(lo)} to ${packUsd(hi)}.`) : "To confirm together once you have saved a few homes." },
      { title: "Where you are looking", text: cities.length ? `${cities.slice(0, 5).join(", ")}.` : "To confirm together." },
      ...(over ? [{ title: `Against your ${letter.toLowerCase()}`, text: `Your highest saved home is above your ${letter.toLowerCase()} of ${packUsd(preAmt!)}.` }] : []),
    ] }] },
    { eyebrow: "Tours", heading: "Touring homes", subheading: "Planned with your agent, in the order that saves you time.", blocks: [{ kind: "cards", items: f.tours.length
      ? f.tours.slice(0, 4).map((t) => ({ title: packDay(t.date) ?? "Date to set", text: `Tour ${packWords(t.status) ?? "planned"}.` }))
      : [{ title: "Your first tour", text: "We plan it together at the consultation, from the homes you saved and the times that suit you." }] }] },
    { eyebrow: "Representation", heading: "Our relationship and how I am paid", subheading: "In writing, before we tour — and negotiable.", blocks: [{ kind: "fields", items: [
      field("Buyer agreement", ag ? `${AGREEMENT_WORDS[String(ag.type ?? "")] ?? "Buyer agreement"} — ${AGREEMENT_STATUS_WORDS[String(ag.status ?? "")] ?? packWords(ag.status) ?? "status not recorded"}${ag.effective ? `, from ${packDay(ag.effective)}` : ""}${ag.expires ? ` to ${packDay(ag.expires)}` : ""}` : null, "the written buyer agreement"),
      field("Compensation", comp, "the agent's compensation, in writing"),
      field("Who pays it", ag?.payer ? PAYER_WORDS[ag.payer] ?? packWords(ag.payer) : null),
    ] }, { kind: "paragraphs", items: ["Compensation is not set by law and is negotiable. If a seller offers to pay some or all of it, we see that in the offer terms together."] }] },
    { eyebrow: "Offers", heading: "Making an offer", subheading: "Price is one term of several.", blocks: [{ kind: "cards", items: [
      { title: "Price", text: "Set for the home in front of us, from that home's own recent sales nearby, when we write the offer." },
      { title: "Terms", text: `Earnest money, closing date and contingencies — shaped by ${finType === "Cash" ? "your cash purchase" : finType ? `your ${/^[A-Z]{2,}\b/.test(finType) ? finType : finType.charAt(0).toLowerCase() + finType.slice(1)}` : "how you will pay"}.` },
      { title: "Your limit", text: preAmt != null ? `Your ${letter.toLowerCase()}: ${packUsd(preAmt)}. We stay inside what you are comfortable paying each month.` : cash ? "Set by the funds you show the seller." : "Set once your lender confirms your pre-approval." },
    ] }] },
    { eyebrow: "Inspections", heading: "Inspections and contingencies", subheading: f.state ? `What protects you between offer and closing in ${f.state.toUpperCase()}.` : "What protects you between offer and closing.", blocks: [{ kind: "cards", items: [
      { title: "Inspection", text: "A licensed inspector looks at the home within the period your contract sets; we decide together what to ask for." },
      { title: "Appraisal", text: cash ? "Optional with cash — we discuss whether you want one." : "Your lender orders it; a low appraisal is a conversation, not the end." },
      { title: "Financing and title", text: "We track your loan milestones and the title work to the closing table." },
    ] }] },
    { eyebrow: "Next steps", heading: "Your next steps", subheading: "Built from what is still open on your file.", blocks: [{ kind: "checklist", items: nextSteps }] },
  ]
  return { blanks, input: {
    title: `Home-Buying Consultation — ${f.buyerName ?? "your plan"}`, brand, size: "letter", layout: "pages", createdAt: opts.createdAt ?? null,
    disclaimers: ["This pack is general information built from your own records — not a loan offer, an appraisal or legal advice. Your lender confirms what you qualify for."],
    cover: { title: "Your Home-Buying Consultation", subtitle: "A plan built from what you have told us", preparedFor: f.buyerName, address: null, band: [agent, brand.brokerageName !== agent ? brand.brokerageName : null].filter(Boolean).join("  |  ") },
    pages,
  } }
}

/**
 * produceBuyerConsultationPack — render and store the buyer's pack (accountable manager: shopping_agent). A seller's plan is refused
 * by the loader. Never throws; it starts nothing else (no booking event, no drip, no seller CMA).
 */
export async function produceBuyerConsultationPack(input: { brokerageId: string; presentationId: string; actorUserId: string; actorUserType: string | null; asManager?: "shopping_agent" | null }, deps: {
  client?: BuyerDb; now?: Date; font?: Uint8Array | null
  host?: (svc: BuyerDb, bucket: string, path: string, bytes: Uint8Array) => Promise<string>
  authorize?: import("@/lib/documents/artifact-producer").ArtifactAuthorizer
  brandResolver?: (svc: BuyerDb, brokerageId: string, agentUserId: string) => Promise<import("@/lib/documents/client-pdf").ClientPdfBrand>
} = {}): Promise<{ ok: true; documentId: string; state: string; blanks: string[]; pageCount: number; bytes: Uint8Array } | { ok: false; error: string }> {
  try {
    const svc: BuyerDb = deps.client ?? (createServiceClient() as unknown as BuyerDb)
    const now = deps.now ?? new Date()
    const loaded = await loadBuyerConsultationFacts(svc, input)
    if (!loaded.ok) return loaded
    const f = loaded.facts
    const { authorizeArtifactActor, produceArtifact } = await import("@/lib/documents/artifact-producer")
    const manager = input.asManager === "shopping_agent" ? ("shopping_agent" as const) : null
    const who = manager ? { ok: true as const, basis: "the Shopping manager, for the buyer consultation", grant: null }
      : await (deps.authorize ?? authorizeArtifactActor)(svc as never, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: f.principalUserId, contactId: f.contactId, purpose: "prepare", kind: "presentation", now })
    if (!who.ok) return { ok: false, error: who.reason }
    const mk = await import("@/lib/listing-presentation/meeting-kit")
    const raw = await (deps.brandResolver ?? (mk.resolveMeetingKitBrand as never as NonNullable<typeof deps.brandResolver>))(svc, input.brokerageId, f.principalUserId)
    const brand = { ...raw, licenseLine: mk.kitLicenseLine(raw.licenseLine) }
    const { input: pack, blanks } = buyerConsultationPackInput(f, brand, { createdAt: now })
    const pdf = await import("@/lib/documents/artifact-pdf")
    const font = deps.font !== undefined ? deps.font : await pdf.loadPrintFont()
    const rendered = await pdf.renderPrintPiecePdf(pack, { font })
    const agentId = await mk.agentIdOf(svc as never, input.brokerageId, f.principalUserId)
    const r = await produceArtifact({
      brokerageId: input.brokerageId, kind: "buyer_consultation_pack", title: pack.title, source: { table: "listing_presentations", id: f.presentationId }, privacyClass: "private_client",
      principalUserId: f.principalUserId, principalAgentId: agentId, preparedBy: input.actorUserId, contactId: f.contactId, purpose: "buyer_consultation_pack", audience: "the buyer, at the consultation",
      rights: { sources: ["The buyer's own records: criteria, financing, buyer agreement, saved homes and tours"], refused: [] }, qr: null,
      detail: { presentation_id: f.presentationId, blanks, prepared_basis: who.basis, page_size: pack.size },
      delegation: who.grant, preparedByManager: manager, render: async () => rendered,
    }, { client: svc as never, now, host: deps.host as never })
    return r.ok ? { ok: true, documentId: r.documentId, state: r.state, blanks, pageCount: rendered.pageCount, bytes: rendered.bytes } : { ok: false, error: r.error }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}
