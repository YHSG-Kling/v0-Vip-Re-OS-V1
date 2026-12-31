/**
 * lib/listing-presentation/section-render.ts
 *
 * Wave 39 — turns the CMA section of the pre-listing drip into an ANIMATED,
 * seller-safe CMAReel video (graphics/animation that sells the market + the
 * team before the appointment). Pulls the real comparables from the CMA report
 * linked to the presentation's contact, builds SELLER-SAFE CMAReel inputProps
 * (default 'customer' audience — the home's value is NEVER shown), enqueues the
 * render on the validated queue, and attaches the render to the CMA section.
 *
 * WAVE 158 (158E): the priced reel is now the MEETING's (renderMeetingCmaReelForPresentation) and is never attached to a
 * pre-meeting touch. The `cma` touch renders as a ListingSectionReel carrying premeetingMarketFacts — counts, sale dates and
 * days on market, no price of any kind.
 *
 * Not server-only: uses the service client + the pure builder. Never import
 * from a client component.
 */
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { enqueueCmaReelRender, CMA_REEL_COMPOSITION_ID } from "@/lib/video/cma-reel-orchestrator"
import {
  generateSectionNarration,
  sectionNarrationBudget,
  SECTION_NARRATION_COMPOSITION,
} from "@/lib/listing-presentation/section-narration"
import { missingContentProps, describeMissingContent } from "@/lib/remotion/content-contract"
// PURE (no DB, no server-only) — the companion-card gate and the hint cutter.
import { companionCard, seoHintFromNarration, VIDEO_COVER_THUMB } from "@/lib/geo/video-landing"
import type { CmaComp } from "@/lib/charts/cma-reel-data"
import { listingAttributionLine, type ListingAttributionSource } from "@/lib/listings/attribution"
import { isBuyerConsultationType } from "@/lib/listing-presentation/presell-policy"
// PURE — the seller's private figures by VALUE (wave 159, ZD2 — P5); already in the graph through section-narration.
import { sellerPrivateFiguresOf, findSellerPrivateFigures } from "@/lib/cma/customer-facing-guard"
import { resolveTenantCapabilities } from "@/lib/entitlements/tenant-capabilities"
import { resolveAgentNarrationAssets } from "@/lib/listing-presentation/section-narration-orchestrator"
import { composeMarketingSystem, marketingSystemFeatureKeys, type ComposedMarketingSystem } from "@/lib/listing-presentation/marketing-system"
import type { NarrationBudget } from "@/lib/video/script-structure"

// TOMBSTONE: lib/listing-presentation/marketing-system-resolver.ts merged here (its one importer); this file is the survivor.
/**
 * lib/listing-presentation/marketing-system-resolver.ts
 *
 * The I/O half of the marketing-system function: read what THIS tenant and THIS
 * agent actually have, then hand the facts to the pure composer in
 * lib/listing-presentation/marketing-system.ts.
 *
 * Split from the composer deliberately. The composer is imported by
 * section-narration.ts, which runs the deterministic fallback exactly when the
 * AI (and possibly the database) is unavailable — so it must stay computable
 * with no network, the same reasoning lib/remotion/composition-geometry.ts
 * states for the narration cap. This file is the part that needs a client, and
 * only the producer (section-render.ts) imports it.
 *
 * ── EVERY READ HERE IS TENANT-SCOPED FROM THE PRESENTATION ROW ─────────────
 * `brokerageId` is resolved by the caller from `listing_presentations` — never
 * from a request body or a parameter a client could set (§4). This module takes
 * it as an argument because its only caller is a cron-driven producer that has
 * already read the row.
 */

/**
 * Resolve the marketing-system claim for one presentation.
 *
 * NEVER THROWS and never returns empty text: on any failure the composer's
 * FLOOR sentence is used, which claims no capability at all. An advertising
 * path must degrade to saying less, never to saying more.
 */
export async function resolveMarketingSystem(
  supabase: ReturnType<typeof createServiceClient>,
  opts: {
    brokerageId: string
    agentUserId: string | null
    /** The composition the narration will be spoken over — the claim list is
     *  packed to fit it. Passed in (never re-derived) so this agrees with the
     *  budget generateSectionNarration will actually enforce. */
    budget: NarrationBudget
  },
): Promise<ComposedMarketingSystem> {
  const emptyFacts = {
    capabilities:      new Set<string>(),
    hasVoiceClone:     false,
    hasAvatarSource:   false,
    directMailEnabled: false,
    budget:            opts.budget,
  }

  try {
    const [caps, assets, brokerageRow] = await Promise.all([
      resolveTenantCapabilities(supabase, opts.brokerageId, marketingSystemFeatureKeys()),
      resolveAgentNarrationAssets(supabase, opts.agentUserId, opts.brokerageId),
      // The tenant's OWN outbound-mail switch. §3 — the error is destructured
      // and read; an unreadable row means the claim is withheld, not assumed.
      supabase.from("brokerages").select("farm_mail_enabled").eq("id", opts.brokerageId).maybeSingle(),
    ])

    if (!caps.ok) {
      // "We could not read what this tenant has" is NOT "they have nothing" —
      // but on this path both must produce the same OUTPUT, because the only
      // safe thing to say when nobody checked is nothing specific (§4).
      console.warn(`[marketing-system] entitlements unreadable for brokerage ${opts.brokerageId} — falling to the floor claim: ${caps.reason}`)
      return composeMarketingSystem(emptyFacts)
    }
    if (brokerageRow.error) {
      console.warn(`[marketing-system] brokerage read refused for ${opts.brokerageId}: ${brokerageRow.error.message}`)
    }

    const composed = composeMarketingSystem({
      capabilities:      caps.allowed,
      hasVoiceClone:     !!assets.voiceId,
      hasAvatarSource:   !!assets.avatarSource,
      directMailEnabled: !!(brokerageRow.data as { farm_mail_enabled?: boolean | null } | null)?.farm_mail_enabled,
      budget:            opts.budget,
    })

    // §2 — publish the blind spot beside the number. A claim the tenant HAS but
    // the composition had no room for is a geometry finding, not a silent drop.
    if (composed.droppedForBudget.length > 0) {
      console.warn(
        `[marketing-system] ${opts.brokerageId}: ${composed.droppedForBudget.length} entitled claim(s) did not fit `
        + `${composed.offered.length ? "alongside the offered ones " : ""}in the ${opts.budget.maxWords}-word budget on `
        + `${opts.budget.compositionId} (${opts.budget.compositionSeconds}s) — withheld from the prompt rather than trimmed `
        + `mid-claim: ${composed.droppedForBudget.join(", ")}`,
      )
    }
    if (composed.droppedForCompliance.length > 0) {
      console.warn(`[marketing-system] ${opts.brokerageId}: fair-housing screen dropped claim(s) before the prompt: ${composed.droppedForCompliance.join(", ")}`)
    }
    return composed
  } catch (err) {
    console.warn(`[marketing-system] resolve failed for brokerage ${opts.brokerageId} — floor claim used:`, err)
    return composeMarketingSystem(emptyFacts)
  }
}


/**
 * The meeting reel's receipt (wave 158, lane 158E follow-up). `reused: true` means a reel for this presentation was already
 * queued, rendering or finished at this tenant, so NO second reel was enqueued (one priced CMAReel per presentation — the
 * wave-157 spend profile). `skipped` is the reason in words; nothing was enqueued.
 */
export type MeetingReelResult =
  | { ok: true; renderId: string; reused: boolean }
  | { ok: false; skipped: string }

/** The render states that mean "a meeting reel already exists or is on its way" — remotion_composition_renders.render_status. */
const MEETING_REEL_LIVE_STATUSES = ["queued", "rendering", "succeeded"] as const

/**
 * THE PRICED CMA REEL — FOR THE MEETING ONLY (wave 158, lane 158E; integrator ruling 2026-12-03: "do NOT drop the reel").
 * Unchanged in what it renders (comparable sale / list / adjusted prices on the seller-safe CMAReel, the subject's value never
 * shown), but it is NO LONGER attached to a pre-meeting touch: price rationale stays out of the drip. It is the agent's meeting
 * material and the source of an explicitly approved private share; the render row is keyed to the presentation
 * (entity_type listing_presentation) so the meeting materials find it. The pre-meeting touch carries
 * premeetingMarketFacts below instead — counts, sale dates and days on market, never a price.
 */
export async function renderMeetingCmaReelForPresentation(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
): Promise<MeetingReelResult> {
  const supabase = client ?? createServiceClient()

  const { data: pres, error: presErr } = await supabase
    .from("listing_presentations")
    .select("id, brokerage_id, agent_user_id, contact_id, property_address, presentation_type")
    .eq("id", presentationId)
    .maybeSingle()
  if (presErr) return { ok: false, skipped: `presentation unreadable: ${presErr.message}` }
  if (!pres || !pres.brokerage_id) return { ok: false, skipped: "presentation not found" }
  if (!pres.contact_id) return { ok: false, skipped: "presentation has no contact" }
  // WAVE 159 (159D, acceptance 45 — owner: "the buyer representative presentation … comes with no cma reel"): the PRODUCER refuses a
  // buyer consultation by the row's own subject type, whatever its caller asked — the seller CMA reel is never rendered on the buyer path.
  if (isBuyerConsultationType((pres as { presentation_type?: string | null }).presentation_type)) return { ok: false, skipped: "a buyer consultation never gets a seller market-analysis reel" }

  // AT MOST ONE MEETING REEL PER PRESENTATION. enqueueCmaReelRender inserts a fresh row on every call (no idempotency key on
  // remotion_composition_renders), so the de-duplication is this read: a reel for THIS presentation at THIS tenant (the row's
  // own brokerage_id) that is queued, rendering or finished is the reel — reused, never paid for twice. A failed or cancelled
  // reel does not block a new one. A refused read FAILS CLOSED: nothing is enqueued, because "could not check" must never
  // become a second paid render.
  const { data: prior, error: priorErr } = await supabase
    .from("remotion_composition_renders")
    .select("id, render_status")
    .eq("brokerage_id", pres.brokerage_id)
    .eq("entity_type", "listing_presentation")
    .eq("entity_id", presentationId)
    .eq("composition_id", CMA_REEL_COMPOSITION_ID)
    .in("render_status", [...MEETING_REEL_LIVE_STATUSES])
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (priorErr) return { ok: false, skipped: `could not check for an existing meeting reel (${priorErr.message}), so none was queued` }
  if (prior?.id) return { ok: true, renderId: String(prior.id), reused: true }

  // Latest CMA report for this seller → its comparables. TENANT-PINNED (wave 157, lane 157M.3 — found by 157M.2): this read
  // used to match contact_id ALONE, so a CMA another tenant held under the same contact id-shaped key could put THAT tenant's
  // comparable sales on this seller's reel. The tenant is the presentation row's own brokerage_id — never a caller's parameter.
  const { data: cma, error: cmaErr } = await supabase
    .from("cma_reports")
    .select("id, brokerage_id")
    .eq("contact_id", pres.contact_id)
    .eq("brokerage_id", pres.brokerage_id)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()
  if (cmaErr) return { ok: false, skipped: `CMA unreadable: ${cmaErr.message}` }
  if (!cma?.id) return { ok: false, skipped: "no CMA report for this contact" }

  // The comparables of THAT (tenant-pinned) report only.
  const { data: rows, error: rowsErr } = await supabase
    .from("cma_comparables")
    .select("address, sale_price, list_price, adjusted_price, days_on_market, source_provider")
    .eq("cma_id", cma.id)
    .limit(8)
  if (rowsErr) return { ok: false, skipped: `comparables unreadable: ${rowsErr.message}` }
  const comparables: CmaComp[] = (rows ?? []).map((r: any) => ({
    address:        r.address,
    sale_price:     r.sale_price,
    list_price:     r.list_price,
    adjusted_price: r.adjusted_price,
    days_on_market: r.days_on_market,
  }))
  if (comparables.length === 0) return { ok: false, skipped: "no comparables to render" }

  // LANE 74D — the reel displays these exact comps (CompsBar), so it carries
  // the same legal attribution obligation as every other listing/comp display
  // surface (lib/listings/attribution.ts's own header). One line per DISTINCT
  // provider actually represented among the comps rendered — reuses
  // listingAttributionLine per row rather than inventing a second sentence
  // (CLAUDE.md §6); 'idxbroker'/'perplexity'/platform rows contribute no line
  // or their own established one, same as every other attribution call site.
  const attribution = Array.from(
    new Set(
      (rows ?? [])
        .map((r: any) => listingAttributionLine(r.source_provider as ListingAttributionSource))
        .filter((line: string) => line.length > 0),
    ),
  ).join(" · ")

  // Market median from comparable SALE prices (public market fact — never the
  // subject's valuation). Drives the seller-safe affordability donut.
  const saleish = comparables
    .map((c) => Number(c.adjusted_price ?? c.sale_price ?? c.list_price ?? 0))
    .filter((n) => n > 0)
    .sort((a, b) => a - b)
  const marketMedian = saleish.length ? saleish[Math.floor(saleish.length / 2)] : 0
  if (marketMedian <= 0) return { ok: false, skipped: "no usable comparable prices" }

  // enqueueCmaReelRender builds with the DEFAULT 'customer' audience → the
  // subject value is omitted and affordability uses the market median, so this
  // render is seller-safe by construction.
  const enq = await enqueueCmaReelRender(
    {
      brokerageId:       pres.brokerage_id,
      agentUserId:       pres.agent_user_id ?? null,
      subject:           { address: pres.property_address ?? "Your Home", areaName: "", estimatedPrice: marketMedian },
      comparables,
      marketMedianPrice: marketMedian,
      attribution,
      entityType:        "listing_presentation",
      entityId:          presentationId,
      requestedVia:      "cron",
    },
    supabase,
  )
  if (!enq.ok) return { ok: false, skipped: enq.error }
  // NOT attached to any presentation_sections row (wave 158): the drip never carries the priced reel.
  return { ok: true, renderId: enq.renderId, reused: false }
}

/** The pre-meeting market facts: counts, sale dates and days on market — NO price of any kind is even read. */
interface PremeetingMarketFacts { comparableCount: number; firstSaleDate: string | null; lastSaleDate: string | null; medianDaysOnMarket: number | null; attribution: string }

/**
 * THE PRE-MEETING VARIANT (wave 158, lane 158E). Reads THIS tenant's latest CMA for the seller (tenant-pinned, as the priced
 * reel does) and selects ONLY sale_date, days_on_market and source_provider — sale_price, list_price, adjusted_price and
 * price_per_sqft are never selected, so no price can reach the pre-meeting touch by construction. Null when there is no CMA.
 */
export async function premeetingMarketFacts(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
): Promise<PremeetingMarketFacts | null> {
  const supabase = client ?? createServiceClient()
  const { data: pres, error: presErr } = await supabase.from("listing_presentations").select("id, brokerage_id, contact_id").eq("id", presentationId).maybeSingle()
  if (presErr || !pres?.brokerage_id || !pres.contact_id) return null
  const { data: cma, error: cmaErr } = await supabase.from("cma_reports").select("id, brokerage_id")
    .eq("contact_id", pres.contact_id).eq("brokerage_id", pres.brokerage_id).order("created_at", { ascending: false }).limit(1).maybeSingle()
  if (cmaErr || !cma?.id) return null
  const { data: rows, error: rowsErr } = await supabase.from("cma_comparables").select("sale_date, days_on_market, source_provider").eq("cma_id", cma.id).limit(8)
  if (rowsErr || !rows?.length) return null
  const dates = (rows as Array<{ sale_date?: string | null }>).map((r) => r.sale_date ? String(r.sale_date).slice(0, 10) : null).filter((d): d is string => !!d).sort()
  const doms = (rows as Array<{ days_on_market?: number | null }>).map((r) => Number(r.days_on_market)).filter((n) => Number.isFinite(n) && n >= 0).sort((a, b) => a - b)
  const attribution = Array.from(new Set((rows as Array<{ source_provider?: string | null }>).map((r) => listingAttributionLine(r.source_provider as ListingAttributionSource)).filter((l: string) => l.length > 0))).join(" · ")
  return { comparableCount: rows.length, firstSaleDate: dates[0] ?? null, lastSaleDate: dates[dates.length - 1] ?? null, medianDaysOnMarket: doms.length ? doms[Math.floor(doms.length / 2)] : null, attribution }
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
const monthYear = (d: string) => `${MONTHS[Number(d.slice(5, 7)) - 1] ?? ""} ${d.slice(0, 4)}`.trim()

/** PURE — the pre-meeting market lines (counts, sale dates, days on market). No currency, no price, ever. */
function premeetingMarketBullets(f: PremeetingMarketFacts | null): string[] {
  if (!f || f.comparableCount <= 0) return []
  const out = [`${f.comparableCount} comparable home${f.comparableCount === 1 ? "" : "s"} sold near you${f.firstSaleDate && f.lastSaleDate ? ` between ${monthYear(f.firstSaleDate)} and ${monthYear(f.lastSaleDate)}` : ""}.`]
  if (f.medianDaysOnMarket !== null) out.push(`Typical time on the market: about ${f.medianDaysOnMarket} days.`)
  out.push("What they mean for your home, we'll go through together at our meeting.")
  return out
}

export interface RenderSectionsResult {
  rendered: number
  /** Sections that did not get a render: CMA-section skips, insert refusals, AND the contract refusals below. */
  skipped: number
  /** The subset of `skipped` refused by the content contract BEFORE any row was staged. */
  refused: number
  /** One line per refusal — `<section_key>: <describeMissingContent>` — so the count is never silent. */
  refusals: string[]
}

/**
 * Render EVERY section of a presentation: the CMA section as a CMAReel data
 * video (seller-safe), and the others (intro/credibility/marketing/process/
 * closing/market) as branded ListingSectionReel slides. Each render's id is
 * attached to its section so the drip delivers an animated video, not text.
 * Idempotent-ish: a section that already has a render_id is left alone.
 */
export async function renderSectionsForPresentation(
  presentationId: string,
  client?: ReturnType<typeof createServiceClient>,
): Promise<RenderSectionsResult> {
  const supabase = client ?? createServiceClient()

  // WAVE 158 (158E): the `cma` touch is the pre-meeting seller-prep chapter. It renders below like every other section, with the
  // PRE-MEETING market facts (counts, sale dates, days on market). The priced CMAReel is the meeting's
  // (renderMeetingCmaReelForPresentation) and is never attached to a touch.
  let rendered = 0
  let skipped = 0
  let refused = 0
  const refusals: string[] = []
  // WAVE 159 (ZD2, P5): the row's own figures are read HERE (never rendered) so every clip's words can be screened against them
  // below. A refused read FAILS CLOSED — nothing is staged, and the refusal is counted, never silent (CLAUDE.md §3).
  const { data: pres, error: presErr } = await supabase
    .from("listing_presentations")
    .select("brokerage_id, agent_user_id, property_address, contact_id, presentation_type, cma_low_value, cma_mid_value, cma_high_value, net_sheet")
    .eq("id", presentationId)
    .maybeSingle()
  if (presErr) return { rendered, skipped, refused: 1, refusals: [`the presentation could not be read (${presErr.message}) — no clip was staged`] }
  if (!pres?.brokerage_id) return { rendered, skipped, refused, refusals }
  const privateFigures = sellerPrivateFiguresOf(pres as Parameters<typeof sellerPrivateFiguresOf>[0])
  // WAVE 159 (159D, acceptance 45): the seller producer never renders a buyer consultation's sections (its own producer does).
  if (isBuyerConsultationType((pres as { presentation_type?: string | null }).presentation_type)) return { rendered, skipped, refused: 1, refusals: ["a buyer consultation is rendered by its own producer, never the listing section reels"] }
  const market = await premeetingMarketFacts(presentationId, supabase)

  // WAVE 158 (158E): THEM FIRST — the chapters open with what THIS seller told us at intake (the ONE read of their facts).
  let seller: import("./section-narration").NarrationSellerFacts | null = null
  if ((pres as { contact_id?: string | null }).contact_id) {
    const { readSellerIntakeFacts, sellerChapterFacts } = await import("@/lib/cma/seller-upgrades")
    const facts = await readSellerIntakeFacts({ brokerageId: pres.brokerage_id as string, contactId: (pres as { contact_id: string }).contact_id }, supabase)
    for (const u of facts.unreadable) console.error(`[section-render] seller facts for ${presentationId} unreadable: ${u}`)
    seller = sellerChapterFacts(facts)
  }

  // Resolve the agent's display name + their own "take" (for the narration).
  let agentName = "Your Agent"
  let agentTake: string | null = null
  if (pres.agent_user_id) {
    const { data: u } = await supabase.from("users").select("first_name, last_name, presentation_take").eq("id", pres.agent_user_id).maybeSingle()
    const full = [(u as any)?.first_name, (u as any)?.last_name].filter(Boolean).join(" ").trim()
    if (full) agentName = full
    agentTake = (u as any)?.presentation_take ?? null
  }
  const areaName = (pres.property_address ?? "").split(",").slice(1).join(",").trim() || null

  // BRAND FROM THE TENANT CASCADE (lane 77D). The name, colours and logo used
  // to come from a private `brokerages.select("name, logo_url, …")` read with
  // the colours as literals — the composition's stock navy/amber — so a
  // brokerage that finished the brand wizard (global_settings) or an agent on
  // a team never saw their own chrome on a listing-presentation section, while
  // every Director-commissioned reel did (director-content.ts → resolveReelBrand).
  // The ONE adapter now supplies name/colours/logo; the brokerages read keeps
  // ONLY the license line, which the cascade does not carry.
  const { resolveReelBrand } = await import("@/lib/video/reel-brand")
  const reelBrand = await resolveReelBrand(supabase, pres.brokerage_id, { agentUserId: pres.agent_user_id ?? null })
  const { data: brk } = await supabase
    .from("brokerages")
    .select("license_number, license_state")
    .eq("id", pres.brokerage_id)
    .maybeSingle()
  const brand = {
    primaryColor:  reelBrand.primaryColor,
    accentColor:   reelBrand.accentColor,
    brokerageName: reelBrand.brokerageName,
    logoUrl:       reelBrand.logoUrl ?? undefined,
    licenseLine:   [(brk as any)?.license_number, (brk as any)?.license_state].filter(Boolean).join(" · ") || undefined,
    showEhoMark:   true,
  }

  // WHAT THIS BROKERAGE CAN ACTUALLY CLAIM, resolved ONCE for the whole
  // presentation (it is a property of the tenant + agent, not of the section).
  //
  // This is the writer that never existed. `AINarrationInput.marketingSystem`
  // has been an input nothing set since it was declared, so its hardcoded
  // fallback — six capability claims — was spoken to every seller of every
  // tenant regardless of plan or account state. The owner ruled the marketing
  // system is part of the listing presentation and part of ADVERTISEMENT and so
  // must be an active function; this call is that function reaching the prompt.
  // See lib/listing-presentation/marketing-system.ts for the claim catalogue and
  // the tombstone in section-narration.ts for what was retired.
  //
  // The budget is derived from the composition these sections actually render on
  // (ListingSectionReel), so the claim list is packed to what the video can
  // speak — a claim that would be trimmed mid-sentence is withheld from the
  // prompt instead.
  const narrationBudgetForSections = sectionNarrationBudget(SECTION_NARRATION_COMPOSITION)
  const marketing = await resolveMarketingSystem(supabase, {
    brokerageId: pres.brokerage_id,
    agentUserId: pres.agent_user_id ?? null,
    budget:      narrationBudgetForSections,
  })

  const { data: sections, error: secErr } = await supabase
    .from("presentation_sections")
    .select("section_key, title, render_id")
    .eq("presentation_id", presentationId)
    .order("section_order")
  // READ, not swallowed (wave 159, ZD2): an unreadable section list used to report { rendered: 0, refused: 0 } — byte-identical to
  // "nothing left to render". It is a refusal, named on the receipt.
  if (secErr) return { rendered, skipped, refused: 1, refusals: [`the presentation's sections could not be read (${secErr.message}) — no clip was staged`] }
  const list = (sections ?? []) as Array<{ section_key: string; title: string | null; render_id: string | null }>
  const total = list.length

  for (const s of list) {
    if (s.render_id) { continue }                   // already rendered
    // The narration script drives the on-screen bullets AND the avatar/voice
    // clone's words (TTS reads narration.script). AI-generated (weaving the
    // marketing system + the agent's own take), seller-safe, with a
    // deterministic fallback if the AI is unavailable.
    const narration = await generateSectionNarration({
      sectionKey:    s.section_key,
      brokerageName: brand.brokerageName,
      agentName,
      areaName,
      agentTake,
      seller,
      marketingSystem: marketing.text,
      // ── WHO IS ON THE HOOK, AND WHAT THE ESCALATION FILES UNDER ───────────
      // §5's other half. A HARD fair-housing hit in a script destined for the
      // agent's CLONED VOICE withholds the model's text (correct) and must put
      // a person on it. It could not: this call supplied no actor, so every
      // hard hit took section-narration.ts's "NO HUMAN WAS SUMMONED" branch,
      // and even with an actor the escalation opened the SESSION client while
      // this whole lane runs cron → section-drip → section-render under the
      // SERVICE client, where video_scripts_library's
      // `brokerage_id = current_user_brokerage_id()` policy refuses the insert.
      //
      // BOTH HALVES COME OFF THE ROW THE CRON ALREADY LOADED, so neither is a
      // free parameter (§4): `listing_presentations.brokerage_id` (FK
      // brokerages(id)) is the tenant, and `listing_presentations.agent_user_id`
      // is the actor — USERS-class by its FK `agent_user_id → users(id)`, which
      // is the class ScriptComplianceActor.userId wants. `agents.id` is a
      // DISJOINT space (§3) and is never substituted here; the escalation does
      // the users→agents cross itself, inside the tenancy proof.
      //
      // Null when the presentation names no agent — reported LOUDLY by the
      // narration's own branch rather than silently treated as "nothing to
      // file". `escalationClient` turns on proveActorTenancy in the escalation,
      // because a service client bypasses the RLS that was the tenancy check.
      escalationActor: pres.agent_user_id
        ? { userId: pres.agent_user_id as string, brokerageId: pres.brokerage_id as string }
        : null,
      escalationClient: supabase,
    })
    const marketLines = s.section_key === "cma" ? premeetingMarketBullets(market) : []
    const inputProps: Record<string, unknown> = {
      sectionKey:      s.section_key,
      title:           s.title ?? "Your Listing Plan",
      bullets:         [...marketLines, ...narration.bullets].slice(0, 5),
      ...(s.section_key === "cma" && market ? { premeetingMarket: market, ...(market.attribution ? { attribution: market.attribution } : {}) } : {}),
      narrationScript: narration.script,
      // SOUND-OFF CAPTIONS (wave 61 caption-consolidation audit) — the SAME
      // script the avatar/voice-clone narrates (never a second text, §6), gated
      // the same way seoHint below is: a held-for-review script is withheld from
      // the caption too, not just the on-screen bullets a human hasn't cleared.
      captionScript:   narration.heldForReview ? null : narration.script,
      agentName,
      avatarVideoUrl: null,
      voiceoverUrl:   null,
      totalSlides: total,
      brand,
      // ── THE HOLD TRAVELS WITH THE RENDER, NOT ONLY INTO A LOG ─────────────
      // §1: `SectionNarration.notes / heldForReview / reviewId` had a producer
      // and no reader — the disposition died in a local variable while the row
      // went to the queue looking like any other section. Staged here so the
      // narration orchestrator, the drip and anyone reading
      // remotion_composition_renders.input_props can all see that this
      // section's model script was WITHHELD and which video_scripts_library row
      // a human now owns. Only written when there is something to say, so an
      // ordinary section's props are byte-identical to before.
      ...(narration.notes?.length ? { narrationNotes: narration.notes } : {}),
      ...(narration.heldForReview ? { narrationHeldForReview: true } : {}),
      ...(narration.reviewId ? { narrationReviewId: narration.reviewId } : {}),
    }
    // ── THE COMPANION SHARE CARD (§1.2) ──────────────────────────────────────
    // ListingSectionReel declares thumbnail_composition_id='VideoCoverThumb'
    // (m181), so a still is rendered beside every section and becomes the
    // render's thumbnail_url — the og:image and the player poster on /v/[slug].
    // This producer staged none, so that still was completed from
    // VideoCoverThumb's Studio fixture and a pre-listing section shipped a
    // fabricated address and price as its share image.
    //
    // A HELD SCRIPT IS NOT A SUMMARY (§5). When the fair-housing screen withheld
    // the model's text, `narration.heldForReview` is set and a human owns the
    // copy until they release it — publishing that same text as the card's
    // seoHint (rendered under the subtitle AND as the hero image's alt) would
    // route around the hold. No hint ⇒ companionCard refuses ⇒ the section keeps
    // its video and ships with no share image, which is the honest outcome.
    //
    // `agentName` refuses the literal "Your Agent" (this function's own default
    // when the presentation names no agent, and also VideoCoverThumb's sample
    // value) — staging it would satisfy isSupplied while being byte-identical to
    // the default the contract keeps off a client's card. Same rule as
    // consultation-render and the render-just-listed producer (§6).
    const sectionCard = companionCard(VIDEO_COVER_THUMB, {
      kind: "presentation",
      title:    s.title ?? "Your Listing Plan",
      subtitle: pres.property_address ?? brand.brokerageName,
      eyebrow:  "LISTING PLAN",
      agentName: agentName === "Your Agent" ? brand.brokerageName : agentName,
      brand,
      seoHint: narration.heldForReview ? null : seoHintFromNarration(narration.script),
    })
    if (sectionCard.card) inputProps.thumbnail_props = sectionCard.card
    else console.warn(`[section-render] ${presentationId} section ${s.section_key} ships without a share card — ${describeMissingContent(VIDEO_COVER_THUMB, sectionCard.missing)}`)
    // THE CONTENT GATE, before the insert. `bullets` is the pitch and the
    // contract requires it; a narration whose bullets came back empty (a held
    // script, a thin fallback) used to be staged anyway, the backstop cancelled
    // the row, and this function counted it as `rendered` and attached the
    // cancelled render_id to the section — so the drip delivered nothing and
    // the section looked handled. Refused by NAME and counted instead; the
    // section keeps render_id null and drips as a card, which is honest.
    // THE SELLER'S OWN FIGURES NEVER RIDE A CLIP (wave 159, ZD2 — P5). The narration is what the voice SPEAKS, the caption script
    // is what is BURNED IN as subtitles, the bullets and the share card are what the frame SHOWS — each is screened by VALUE against
    // this seller's private figures (a bare "432,500" passes a currency-shape check). A hit refuses the clip by name; the reason
    // names which figure, never its amount.
    const clipWords: Array<[string, unknown]> = [["narration (the spoken audio script)", inputProps.narrationScript], ["captions (the burned-in subtitles)", inputProps.captionScript], ["on-screen bullets", (inputProps.bullets as string[]).join(" \n ")], ["title", inputProps.title], ["share card", JSON.stringify(inputProps.thumbnail_props ?? null)]]
    const figureHits = clipWords.flatMap(([where, v]) => findSellerPrivateFigures(typeof v === "string" ? v : null, privateFigures).map((label) => `${label} in the ${where}`))
    if (figureHits.length > 0) {
      const reason = `a private seller figure reached the clip — ${figureHits.join("; ")} — not staged (the seller's figures are reviewed in person only)`
      console.warn(`[section-render] ${presentationId} section ${s.section_key} refused — ${reason}`)
      skipped++; refused++; refusals.push(`${s.section_key}: ${reason}`)
      continue
    }
    const missing = missingContentProps("ListingSectionReel", inputProps)
    if (missing.length > 0) {
      const reason = describeMissingContent("ListingSectionReel", missing)
      console.warn(`[section-render] ${presentationId} section ${s.section_key} skipped — ${reason}`)
      skipped++; refused++; refusals.push(`${s.section_key}: ${reason}`)
      continue
    }
    const { data: render, error } = await supabase
      .from("remotion_composition_renders")
      .insert({
        brokerage_id:    pres.brokerage_id,
        composition_id:  "ListingSectionReel",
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
    if (error || !render) { skipped++; continue }
    await sentinelWrite(supabase, supabase.from("presentation_sections")
      .update({ render_id: (render as { id: string }).id })
      .eq("presentation_id", presentationId).eq("section_key", s.section_key), { table: "presentation_sections", flow: "presentation_sections_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
    rendered++
  }

  return { rendered, skipped, refused, refusals }
}

// ── THE VERTICAL CHAPTER (wave 159 round QZ, lane QV — asked by lane QK) ─────────────────────────────────────────────────────
//
// The owner: "slides are meant for a video … the deck is for the presentation video explainer." Each chapter above renders as a
// 16:9 ListingSectionReel; a phone-first seller watches 9:16. Nothing produced that version, though the composition re-frames to
// any ad placement through its own calculateMetadata (lib/video/duration-model.ts durationMetadata → adPlacementOf). This is the
// producer: when a chapter's 16:9 master SUCCEEDS, one 9:16 sibling is queued from the master's own props — the same words, the
// same brand, the same narration clip already made (no second avatar or voice job: the sibling is never narrated again).
//
// It is a DIFFERENT entity_type on purpose: lib/listing-presentation/section-narration-orchestrator.ts narrates every QUEUED
// `listing_presentation` row, and lib/listing-presentation/meeting-kit.ts reads the meeting reel by that entity — a sibling under
// the master's entity would be narrated (a second paid avatar job) and could be read as the chapter itself. The drip that would
// offer the vertical link is NOT wired here (lane QK's section-drip; OPEN, named in the lane report).
export const VERTICAL_CHAPTER_ENTITY_TYPE = "listing_presentation_vertical"
export const VERTICAL_CHAPTER_PLACEMENT = "vertical_9x16"

export type VerticalChapterResult =
  | { queued: true; renderId: string }
  | { queued: false; already?: string; reason: string }

/**
 * Queue the 9:16 version of one finished chapter. TENANT-PINNED on the caller's brokerage (the post-render pass passes the
 * render row's own brokerage_id). Idempotent: a sibling already queued, rendering or finished for this master is reported, not
 * duplicated. The seller's private figures are screened AGAIN (the master's props are re-read, never trusted from the queue): a
 * refused or unreadable screen stages nothing.
 */
export async function queueVerticalChapterVersion(
  supabase: ReturnType<typeof createServiceClient>,
  input: { brokerageId: string; renderId: string },
): Promise<VerticalChapterResult> {
  const { data: master, error: mErr } = await supabase.from("remotion_composition_renders")
    .select("id, brokerage_id, composition_id, agent_user_id, entity_type, entity_id, render_status, input_props, used_did_avatar, used_voiceover")
    .eq("id", input.renderId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (mErr) return { queued: false, reason: `the chapter could not be read (${mErr.message}) — no vertical version was queued` }
  const m = master as { id: string; composition_id: string | null; agent_user_id: string | null; entity_type: string | null; entity_id: string | null; render_status: string | null; input_props: Record<string, unknown> | null; used_did_avatar?: boolean | null; used_voiceover?: boolean | null } | null
  if (!m) return { queued: false, reason: "no such chapter at this brokerage" }
  if (m.composition_id !== "ListingSectionReel" || m.entity_type !== "listing_presentation" || !m.entity_id) return { queued: false, reason: "only a listing-presentation chapter has a vertical version" }
  if (m.render_status !== "succeeded") return { queued: false, reason: "the chapter has not finished rendering" }
  const props = (m.input_props && typeof m.input_props === "object" ? m.input_props : {}) as Record<string, unknown>
  if (typeof props.placement === "string") return { queued: false, reason: "this render is already a re-framed version, not the chapter's master" }

  const { data: sib, error: sErr } = await supabase.from("remotion_composition_renders")
    .select("id, render_status")
    .eq("brokerage_id", input.brokerageId).eq("entity_type", VERTICAL_CHAPTER_ENTITY_TYPE).eq("entity_id", m.entity_id)
    .filter("input_props->>vertical_of", "eq", m.id)
    .in("render_status", ["queued", "rendering", "succeeded"]).limit(1)
  if (sErr) return { queued: false, reason: `the existing vertical versions could not be read (${sErr.message}) — none was queued` }
  const existing = (Array.isArray(sib) ? sib : [])[0] as { id: string } | undefined
  if (existing) return { queued: false, already: existing.id, reason: "a vertical version of this chapter is already queued or made" }

  const { data: pres, error: pErr } = await supabase.from("listing_presentations")
    .select("brokerage_id, cma_low_value, cma_mid_value, cma_high_value, net_sheet")
    .eq("id", m.entity_id).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (pErr) return { queued: false, reason: `the presentation could not be read to screen the seller's figures (${pErr.message}) — no vertical version was queued` }
  if (!pres) return { queued: false, reason: "the chapter's presentation is not at this brokerage" }
  const privateFigures = sellerPrivateFiguresOf(pres as Parameters<typeof sellerPrivateFiguresOf>[0])
  const words: Array<[string, unknown]> = [["narration (the spoken audio script)", props.narrationScript], ["captions (the burned-in subtitles)", props.captionScript], ["on-screen bullets", Array.isArray(props.bullets) ? (props.bullets as unknown[]).join(" \n ") : null], ["title", props.title], ["share card", JSON.stringify(props.thumbnail_props ?? null)]]
  const hits = words.flatMap(([where, v]) => findSellerPrivateFigures(typeof v === "string" ? v : null, privateFigures).map((label) => `${label} in the ${where}`))
  if (hits.length > 0) return { queued: false, reason: `a private seller figure is in the chapter — ${hits.join("; ")} — no vertical version was queued` }

  // WAVE 159 Dec 23 round B (lane MD2, P0-1): THE FACE AND THE VOICE ARE ASKED AGAIN before the child is queued — the master
  // rendered under a grant that may have been withdrawn while it rendered. The same two door rules the render route asks
  // (lib/video/reel-voiceover.ts: the staged narration's voice, then the face and the avatar clip's voice); any refusal — or a
  // check that could not run — queues nothing, and says why.
  const flags = { used_did_avatar: m.used_did_avatar === true, used_voiceover: m.used_voiceover === true }
  const { stagedVoiceoverRefusal, stagedLikenessRefusal } = await import("@/lib/video/reel-voiceover")
  const asked = { brokerage_id: input.brokerageId, agent_user_id: m.agent_user_id ?? null, composition_id: "ListingSectionReel", input_props: props, ...flags }
  const refused = (await stagedVoiceoverRefusal(supabase as never, asked)) ?? (await stagedLikenessRefusal(supabase as never, asked))
  if (refused) return { queued: false, reason: `the chapter's face or voice may no longer be used — no vertical version was queued. ${refused.reason}` }

  const { data: row, error: iErr } = await supabase.from("remotion_composition_renders").insert({
    brokerage_id:    input.brokerageId,
    composition_id:  "ListingSectionReel",
    agent_user_id:   m.agent_user_id ?? null,
    entity_type:     VERTICAL_CHAPTER_ENTITY_TYPE,
    entity_id:       m.entity_id,
    // The MASTER's truth (P0-1): a child of an avatar or voiced chapter shows that face and speaks that voice, so a withdrawal's
    // render cancel (lib/remotion/registry.ts cancelQueuedRendersForLikeness) finds it — it was stamped false and hid from it.
    ...flags,
    render_status:   "queued",
    input_props:     { ...props, placement: VERTICAL_CHAPTER_PLACEMENT, vertical_of: m.id },
    scope_type:      "agent",
    scope_id:        m.agent_user_id ?? null,
    requested_via:   "cron",
    is_published:    false,
  }).select("id").single()
  if (iErr || !row) return { queued: false, reason: `the vertical version was refused (${iErr?.message ?? "no row"})` }
  return { queued: true, renderId: (row as { id: string }).id }
}
