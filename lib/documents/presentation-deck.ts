/**
 * lib/documents/presentation-deck.ts — THE PRESENTATION PDF: a stored slide deck → a branded, paginated slide PDF (wave 157,
 * lane 157D; directive 157D.3: "convert stored listing_presentations.slide_deck … into real branded paginated slide-style PDF
 * with readable charts, comps, exact known dates, audience and speaker/contact info; also allow educational and buyer
 * consultation decks. Do not relabel a general PDF brochure as a presentation.").
 *
 * WHAT WAS THERE: lib/workflow/intelligence/listing-presentation-builder.ts saves the deck as JSON (slide_deck) beside the CMA
 * columns and files a "listing_presentation" PDF that is in fact the CMA LEAVE-BEHIND (client-pdf cmaPdfSpec — a portrait
 * report, not the deck). Nothing turned the deck into slides.
 *
 * THE ADAPTER IS EXACT (presentationFromListingPresentation, PURE): every slide of the stored deck becomes one slide page, in
 * order, with the stored figures — and the deck is CROSS-CHECKED against the presentation's own recorded CMA columns
 * (cma_low/mid/high_value, net_sheet). A deck whose value range or net sheet disagrees with the record is REFUSED (it would print
 * a number the agent's CMA does not say). Dates printed are the row's own (built_at / created_at, appointment_at), never the
 * clock. The stored cover photo (a Street View / static-map URL) carries no recorded right to print it, so it is LEFT OUT and
 * the omission is recorded in the artifact's rights (an image with a recorded right — owned / licensed / brokerage — is printed
 * with its credit). Comparable sales print only when the caller hands verified comps WITH their source.
 *
 * PRIVACY: a listing presentation names a seller and their value → `private_client`, stored in the document-class bucket,
 * never deliverable through a lead magnet or web page (artifact-producer refuses). An educational / buyer-consultation deck
 * authored by the agent is `public_marketing` and passes the fair-housing gate (scanPublicCopy) before it renders.
 */
import type { ClientPdfBrand } from "./client-pdf"
import { renderPresentationPdf, loadPrintFont, isDeckPageSize, COMMISSION_NOT_ON_FILE, type DeckPageSize, type DeckSlide, type DeckComp, type PresentationArtifactInput, ArtifactRenderRefused } from "./artifact-pdf"
export { COMMISSION_NOT_ON_FILE }
import { produceArtifact, authorizeArtifactActor, type ArtifactAuthorizer, type ProduceArtifactDeps, type ProduceArtifactResult } from "./artifact-producer"
import { createHash } from "node:crypto"

type Db = { from: (t: string) => any; storage?: any }

/** The listing_presentations columns the adapter reads (scripts/schema-snapshot.ts). */
export const PRESENTATION_COLUMNS = "id, brokerage_id, agent_user_id, contact_id, appointment_at, property_address, state, cma_low_value, cma_mid_value, cma_high_value, cma_confidence, cma_narrative, net_sheet, marketing_plan, slide_deck, built_at, created_at, status"

export interface ListingPresentationRow {
  id: string; brokerage_id: string; agent_user_id: string | null; contact_id: string | null; appointment_at: string | null; property_address: string | null
  state: string | null; cma_low_value: number | string | null; cma_mid_value: number | string | null; cma_high_value: number | string | null; cma_confidence: number | string | null
  cma_narrative: string | null; net_sheet: unknown; marketing_plan: unknown; slide_deck: unknown; built_at: string | null; created_at: string | null; status?: string | null
}

const num = (v: unknown): number | null => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v))
/** A known date printed as a date (UTC — the row's own instant, never re-read from the clock). */
function dateLabelOf(iso: string | null | undefined): string | null {
  if (!iso) return null
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" })
}
const LABEL: Record<string, string> = { conservative: "Conservative", target: "Target", aspirational: "Aspirational" }


/** The tenant's REAL marketing connections (the meeting kit reads them: lib/listing-presentation/meeting-kit.ts readMeetingKitFacts). */
export interface DeckChannelFacts { social: Array<{ platform: string; accountName: string | null }>; idxConnected: boolean; publicSlug: string | null }
/** No connection facts handed in (a deck made from the studio): nothing is presented as connected. */
export const NO_VERIFIED_CHANNELS: DeckChannelFacts = { social: [], idxConnected: false, publicSlug: null }
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)

// ─── The net sheet's commission label (printed exactly as the calculator labels it) — MOVED here from lib/listing-presentation/meeting-kit.ts (157D round 4) ──────────────────────────────────────────

/**
 * PURE: the commission basis a stored net-sheet row CARRIES — never one this module infers. A row with no basis on it is
 * printed "not on file — scenario", and a RATE is printed only when the row says it is on file (no percentage is ever derived
 * here by dividing the dollar figure by the price). The field names read are the calculator's (lane 157R.1 owns them). @proofSeam
 */
export function netSheetCommissionLabel(row: Record<string, any>): { label: string; onFile: boolean; ratePct: number | null } {
  const basis = row?.commissionBasis ?? row?.commission_basis ?? row?.commissionSource ?? row?.commission_source ?? row?.basis ?? null
  // Lane 157R.1's calculator vocabulary (lib/calculators/engine.ts AssumptionBasis): `scenario_input` is a figure ENTERED as a
  // labelled scenario because no term is on file; `brokerage_agreement` is the term on file. Printed in its own words.
  // WAVE 158 (lane 158F, owner ruling "commission rate should only be for an example"): lib/offers/net-sheet-calc.ts's vocabulary.
  // scenario_not_agreed prints the row's OWN label — the rate and who typed it ("5% — an example Dana Reyes entered, not an agreed
  // rate") — never the generic placeholder; signed_agreement is the only basis that reads as on file.
  if (basis === "scenario_not_agreed") return { label: str(row?.commissionLabel) ?? "an example entered by the preparer, not an agreed rate", onFile: false, ratePct: null }
  if (basis === "signed_agreement") return { label: str(row?.commissionLabel) ?? "signed listing agreement on file", onFile: true, ratePct: null }
  if (basis === "scenario_input") return { label: "scenario input, not a contractual term", onFile: false, ratePct: null }
  if (basis === "brokerage_agreement") { const rate = num(row?.commissionRate ?? row?.commission_rate); return { label: "on file: brokerage agreement", onFile: true, ratePct: rate == null ? null : rate <= 1 ? rate * 100 : rate } }
  if (typeof basis === "string" && basis.trim()) {
    const s = basis.trim()
    const scenario = /not on file|scenario|assum|estimate/i.test(s)
    return { label: s, onFile: !scenario && /on file|agreement|contract|profile|signed/i.test(s), ratePct: null }
  }
  if (basis && typeof basis === "object") {
    const label = str(basis.label) ?? str(basis.source) ?? COMMISSION_NOT_ON_FILE
    const onFile = basis.onFile === true || basis.on_file === true || (!/not on file|scenario/i.test(label) && /agreement|contract|profile|on file/i.test(String(basis.source ?? "")))
    const rate = num(basis.rate ?? basis.ratePct ?? basis.rate_pct)
    return { label, onFile, ratePct: onFile && rate != null ? (rate <= 1 ? rate * 100 : rate) : null }
  }
  return { label: COMMISSION_NOT_ON_FILE, onFile: false, ratePct: null }
}

// ─── Channel truth (the marketing plan claims only what is connected; never a purchased ad) ─────────────────────────────────

const SOCIAL_NAMES: Record<string, RegExp> = {
  facebook: /facebook|\bmeta\b/i, instagram: /instagram/i, linkedin: /linkedin/i, tiktok: /tiktok/i, youtube: /youtube/i, x: /\btwitter\b|\bx\.com\b|\bx \(twitter\)/i, pinterest: /pinterest/i, google_business: /google business|google my business|\bgbp\b/i,
}
const AD_WORDS = /\bads?\b|advertis|boost|sponsored|ppc|paid (social|search|campaign)/i

/** PURE: split a plan's named channels into connected / opportunity-only, with the tenant's real connections. @proofSeam */
export function marketingChannelTruth(plan: Record<string, any> | null, channels: DeckChannelFacts): { connected: string[]; opportunities: string[]; adsNote: string } {
  const digital = (Array.isArray(plan?.digitalChannels) ? plan!.digitalChannels : []).map(String).filter((x: string) => x.trim())
  const print = new Set<string>((Array.isArray(plan?.printChannels) ? plan!.printChannels : []).map(String).filter((x: string) => x.trim()))
  const connected: string[] = []
  const opportunities: string[] = []
  const platformConnected = (p: string) => channels.social.find((s) => s.platform === p || s.platform.includes(p))
  for (const s of channels.social) connected.push(`${platformName(s.platform)}${s.accountName ? ` (${s.accountName})` : ""} — posts go out only once you approve them`)
  if (channels.idxConnected) connected.push("IDX feed — the listing appears on the brokerage's IDX search once it is active in the MLS")
  if (channels.publicSlug) connected.push("The agent's public web page — the listing and a tracked link point here")
  for (const n of [...digital, ...print]) {
    if (/^mls$/i.test(n.trim())) continue // MLS entry is the agent's own act, stated in the plan's MLS section
    const platform = Object.entries(SOCIAL_NAMES).find(([, re]) => re.test(n))?.[0] ?? null
    const isAd = AD_WORDS.test(n)
    if (platform && platformConnected(platform) && !isAd) continue // already listed as connected
    opportunities.push(`${n}${isAd ? " — an advertising opportunity only: nothing has been purchased"
      : print.has(n) ? " — a printed piece: proposed only; nothing is ordered without your approval and a print / mail budget"
      : platform ? " — not connected in this workspace; not claimed"
      : " — not a connection this workspace verifies; an opportunity, not a promise"}`)
  }
  return { connected, opportunities, adsNote: "No advertising has been purchased for this home. Any paid ad needs your approval and an approved budget before a dollar is spent." }
}
const titleCase = (s: string) => s.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())
const PLATFORM_NAMES: Record<string, string> = { linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube", instagram: "Instagram", facebook: "Facebook", x: "X (Twitter)", twitter: "X (Twitter)", pinterest: "Pinterest", google_business: "Google Business Profile" }
/** PURE: a platform's own spelling (LinkedIn, TikTok, YouTube) — never a naive title case. */
export function platformName(p: string): string { return PLATFORM_NAMES[String(p).toLowerCase()] ?? titleCase(p) }

/** The basis label a stored net-sheet row carries for its commission (printed as given — never invented here). */
export function commissionBasisOf(r: any): string | null {
  const b = r?.commissionBasis ?? r?.commission_basis ?? r?.commissionSource ?? null
  if (typeof b !== "string" || !b.trim()) return null
  const s = b.trim()
  // WAVE 159 (159D, seen on the rendered deck and net sheet): the builder STORES its basis as a key (listing-presentation-builder
  // computeNetSheet writes "not_on_file"), and this label was printed under every row as given — a code token on a seller's page.
  // A key is said in words: "not on file" (which the renderer then folds into the cell that already says it), else the
  // calculator's own label for that key, else the words of the key.
  if (s === "not_on_file" || s === "not_provided") return "not on file"
  if (/^[a-z]+(?:_[a-z]+)+$/.test(s)) { const l = netSheetCommissionLabel(r).label; return /^[a-z]+(?:_[a-z]+)+$/.test(l) ? s.replace(/_/g, " ") : l }
  return s
}
/** PURE: the commission a row may print — null when NOT ON FILE: absent, or a zero whose basis is missing or says it is not on
 *  file (a stored 0 is never shown as a real "$0" commission unless a basis says it is one). @proofSeam */
export function commissionOf(r: any): number | null {
  const v = num(r?.estimatedCommission ?? r?.commission)
  if (v == null) return null
  const b = commissionBasisOf(r)
  if (v === 0 && (!b || /not on file/i.test(b))) return null
  return v
}

/**
 * PURE: the stored deck → slides, exactly; refused (with the reason) when the deck disagrees with the record, a slide layout
 * is unknown, or a figure is missing. @proofSeam
 */
export function presentationFromListingPresentation(
  row: ListingPresentationRow,
  brand: ClientPdfBrand,
  opts: { pageSize: DeckPageSize; preparedFor?: string | null; comps?: DeckComp[] | null; /** Reorder / remove: 0-based indices into the stored deck, in print order. */ slideOrder?: number[] | null; /** The tenant's real connections (the meeting kit hands them in); absent = none verified. */ channels?: DeckChannelFacts | null
    /** WAVE 158 (158H-3): the kit snapshot's RECORDED days on market (kitFactsOf "cma:dom") — printed beside the stored planning
     *  figure, each labelled, so the deck never shows a second days-on-market number silently. Absent = none on file. */
    recordedDaysOnMarket?: { days: number; source: string } | null },
): { ok: true; input: PresentationArtifactInput; omitted: string[]; order: number[] } | { ok: false; error: string } {
  const stored = Array.isArray(row.slide_deck) ? (row.slide_deck as Array<{ title?: unknown; layout?: unknown; content?: any }>) : null
  if (!stored || stored.length === 0) return { ok: false, error: "This presentation has no stored slide deck to print — build it first." }
  const order = opts.slideOrder?.length ? opts.slideOrder.map(Number) : stored.map((_, i) => i)
  if (order.some((i) => !Number.isInteger(i) || i < 0 || i >= stored.length) || new Set(order).size !== order.length) return { ok: false, error: `Name each slide once, by its position in the stored deck (0–${stored.length - 1}).` }
  const deck = order.map((i) => stored[i])
  const low = num(row.cma_low_value), mid = num(row.cma_mid_value), high = num(row.cma_high_value)
  const prepared = dateLabelOf(row.built_at ?? row.created_at)
  if (!prepared) return { ok: false, error: "The presentation carries no build date, so its figures cannot be dated." }
  const omitted: string[] = []
  const slides: DeckSlide[] = []
  for (const [i, s] of deck.entries()) {
    const title = String(s?.title ?? "").trim() || `Slide ${i + 1}`
    const c = s?.content ?? {}
    switch (s?.layout) {
      case "title": {
        const pf = c.propertyFacts ?? {}
        const facts = [
          num(pf.beds) != null ? { label: "Beds", value: String(num(pf.beds)) } : null,
          num(pf.baths) != null ? { label: "Baths", value: String(num(pf.baths)) } : null,
          num(pf.sqft) != null ? { label: "Sq ft", value: Math.round(num(pf.sqft)!).toLocaleString("en-US") } : null,
          num(pf.yearBuilt) != null ? { label: "Built", value: String(num(pf.yearBuilt)) } : null,
        ].filter((x): x is { label: string; value: string } => !!x)
        if (c.coverPhotoUrl) omitted.push(`slide ${i + 1}: the cover photo (${String(c.coverPhotoUrl).split("?")[0]}) carries no recorded right to print it — left out`)
        const en = c.enrichment
        slides.push({
          layout: "title", title, subtitle: c.subtitle ?? null, address: c.propertyAddress ?? (i === 0 ? row.property_address : null),
          description: c.description ?? null, facts,
          // WAVE 158 (158H): "(cached)" is an internal word — stripped here as on the kit's CMA/intake (seen on the deck's contact sheet).
          sourceNote: en?.sourceNote ? `${String(en.sourceNote).replace(/\s*\(cached\)/i, "")}${en.isEstimate ? " (an estimate — verify before relying on it)" : ""}` : null,
        })
        break
      }
      case "value-range": {
        const l = num(c.low), m = num(c.mid), h = num(c.high)
        if (l == null || m == null || h == null) return { ok: false, error: `Slide ${i + 1} (${title}) is missing part of its value range.` }
        if (low == null || mid == null || high == null || l !== low || m !== mid || h !== high) {
          return { ok: false, error: `The stored deck's value range (${l}/${m}/${h}) does not match the presentation's recorded CMA (${low}/${mid}/${high}) — rebuild the presentation; nothing was printed.` }
        }
        // WAVE 158 (158H): the stored confidence carries no stated meaning, so the seller's deck does not print a bare
        // "Model confidence: 78%" (digest defect) — the same rule as the kit's CMA report (lib/listing-presentation/meeting-kit.ts).
        slides.push({ layout: "value-range", title, low: l, mid: m, high: h, confidencePct: null, narrative: c.narrative ?? row.cma_narrative ?? null })
        break
      }
      case "net-sheet": {
        const rows = Array.isArray(c.rows) ? c.rows : []
        const recorded = Array.isArray(row.net_sheet) ? (row.net_sheet as any[]) : []
        // A commission NOT ON FILE (owner D02) is not a disagreement and is never printed as zero: it reaches the slide as null with
        // the row's own basis label (the stored rows carry it as commissionBasis / commission_basis / commissionSource — lane 157R.1).
        const key = (r: any) => [r?.pricePoint, num(r?.listPrice), commissionOf(r), num(r?.estimatedClosingCosts), num(r?.estimatedSellerProceeds)].join("|")
        if (rows.length === 0 || rows.length !== recorded.length || rows.some((r: any, j: number) => key(r) !== key(recorded[j]))) {
          return { ok: false, error: `The stored deck's net sheet does not match the presentation's recorded net sheet — rebuild the presentation; nothing was printed.` }
        }
        // WAVE 158 (158F): closing costs may be NOT PROVIDED (a stored null, printed "not provided"); a stored row without the 158F
        // qualifier is a legacy row and still needs every figure. The price and the proceeds are always required.
        if (rows.some((r: any) => [r.listPrice, r.estimatedSellerProceeds].some((v) => num(v) == null) || (num(r.estimatedClosingCosts) == null && !str(r.proceedsLabel)))) return { ok: false, error: `Slide ${i + 1} (${title}) has a net-sheet row with a missing figure.` }
        slides.push({ layout: "net-sheet", title: rows.some((r: any) => r.proceedsPartial) ? "Estimated proceeds BEFORE inputs not yet provided" : title, rows: rows.map((r: any) => ({ label: LABEL[String(r.pricePoint)] ?? String(r.pricePoint), listPrice: num(r.listPrice)!, commission: commissionOf(r), commissionBasis: commissionOf(r) == null ? commissionBasisOf(r) : netSheetCommissionLabel(r).label, closingCosts: num(r.estimatedClosingCosts), proceeds: num(r.estimatedSellerProceeds)!, proceedsLabel: str(r.proceedsLabel) })) })
        break
      }
      case "comps": {
        const comps = (Array.isArray(c.comps) ? c.comps : []) as DeckComp[]
        if (!comps.length) { omitted.push(`slide ${i + 1}: no comparable sales were stored — the slide is left out rather than invented`); break }
        slides.push({ layout: "comps", title, subjectValue: mid, comps })
        break
      }
      case "marketing": {
        const asList = (v: unknown) => (Array.isArray(v) ? v.map(String) : typeof v === "string" && v.trim() ? [v] : [])
        // THE ONE CHANNEL TRUTH (marketingChannelTruth — the same function the meeting kit's marketing-plan document uses): only a
        // CONNECTED channel prints as a channel; everything else — an ad, an unconnected platform, a print piece — is listed as
        // PROPOSED, never under a heading that reads as the plan in force. No connection facts handed in (a studio deck) → none is
        // presented as connected.
        const truth = marketingChannelTruth(c, opts.channels ?? NO_VERIFIED_CHANNELS)
        const mls = asList(c.digitalChannels).some((x) => /^mls$/i.test(x.trim()))
        const groups = [
          { heading: "Coming soon", items: asList(c.comingSoonStrategy) }, { heading: "Photography", items: asList(c.photographyPlan) },
          { heading: "Open house", items: asList(c.openHousePlan) },
          { heading: "Connected channels", items: truth.connected },
          { heading: "Listing service", items: mls ? ["MLS — your agent enters the listing once the listing agreement is signed"] : [] },
          { heading: opts.channels ? "Proposed — not yet connected" : "Proposed channels — not yet connected", items: truth.opportunities },
          { heading: "Advertising", items: truth.opportunities.length || asList(c.digitalChannels).length ? [truth.adsNote] : [] },
          { heading: "Listing highlights", items: asList(c.mlsHighlights) },
          // WAVE 158 (158H-3): TWO DIFFERENT FACTS, EACH LABELLED. The stored figure is a planning assumption written with the
          // presentation (listing-presentation-builder's predictedDom — no recorded source); the kit's snapshot figure is the middle
          // of the recorded sales. When the kit hands the recorded figure in it prints here too, and a disagreement is SAID.
          ...((() => {
            const plan = num(c.predictedDom), rec = opts.recordedDaysOnMarket ?? null
            const items = [
              ...(plan != null ? [`Planning assumption: ${plan} days on market — a figure set for planning, not a recorded sale and not a promise.`] : []),
              ...(rec ? [`Recorded sales near you: a middle of ${rec.days} days on the market (${rec.source}).`] : []),
              ...(plan != null && rec && plan !== rec.days ? [`The planning assumption (${plan} days) differs from the recorded middle (${rec.days} days) — ask your agent which the launch calendar uses.`] : []),
            ]
            return items.length ? [{ heading: rec ? "Days on market" : "Planning assumption", items }] : []
          })()),
        ].filter((g) => g.items.length)
        slides.push({ layout: "marketing", title, groups })
        break
      }
      case "timeline": {
        const steps = (Array.isArray(c.steps) ? c.steps : []).map((p: any) => ({ when: String(p?.day ?? p?.when ?? ""), label: String(p?.label ?? "") })).filter((p: { when: string; label: string }) => p.when || p.label)
        slides.push({ layout: "timeline", title, steps })
        break
      }
      case "next-steps": {
        slides.push({ layout: "next-steps", title, items: (Array.isArray(c.forms) ? c.forms : []).map(String), note: c.note ?? null })
        break
      }
      default:
        return { ok: false, error: `Slide ${i + 1} has a layout this producer does not know ('${String(s?.layout)}') — nothing was printed.` }
    }
  }
  // ONE COVER: the stored deck opens with a property cover AND a "Pricing Your Home" title slide — merged into one cover that
  // carries the stored title / subtitle and the property (address, facts, description, source note), never two title slides.
  let lead = 0
  while (slides[lead]?.layout === "title") lead++
  if (lead > 1) {
    const ts = slides.slice(0, lead) as Array<Extract<DeckSlide, { layout: "title" }>>
    const sameAsAddress = (t: string) => !!row.property_address && t.replace(/\s+/g, " ").trim().toLowerCase() === String(row.property_address).replace(/\s+/g, " ").trim().toLowerCase()
    const titled = ts.find((t) => !sameAsAddress(t.title)) ?? ts[0]
    const pick = <K extends keyof Extract<DeckSlide, { layout: "title" }>>(key: K) => ts.map((t) => t[key]).find((v) => v != null && !(Array.isArray(v) && v.length === 0)) ?? null
    slides.splice(0, lead, {
      layout: "title", title: titled.title, subtitle: titled.subtitle ?? pick("subtitle"), address: row.property_address ?? pick("address"),
      description: pick("description") as string | null, facts: (pick("facts") as Array<{ label: string; value: string }> | null) ?? [], sourceNote: pick("sourceNote") as string | null,
    })
  }
  if (opts.comps?.length) {
    const at = slides.findIndex((s) => s.layout === "value-range")
    slides.splice(at >= 0 ? at + 1 : slides.length, 0, { layout: "comps", title: "Comparable Sales", subjectValue: mid, comps: opts.comps })
  }
  slides.push({ layout: "agent", title: "Your agent" })
  return {
    ok: true, omitted, order,
    input: {
      title: `Listing presentation — ${row.property_address ?? "your home"}`, brand, pageSize: opts.pageSize,
      audienceLine: opts.preparedFor ? `Prepared for ${opts.preparedFor}` : null, preparedDateLabel: prepared, appointmentLabel: dateLabelOf(row.appointment_at),
      slides, createdAt: new Date(row.built_at ?? row.created_at ?? 0),
    },
  }
}

// ─── The full deck, per audience (wave 159, lane Y1A — owner addendum 2026-12-09 §1B, §1E) ─────────────────────────────────────

const SECTION_OF_LAYOUT: Partial<Record<DeckSlide["layout"], DeckSectionKey>> = {
  title: "property_story", "value-range": "cma_explanation", comps: "comparable_sales", marketing: "marketing_plan", timeline: "selling_process", "net-sheet": "net_sheet", "next-steps": "next_steps", agent: "agent_team",
}
// Read at call time (FULL_DECK_SECTIONS is declared with the accessor further down this module).
const SECTION_RANK = { get: (k: DeckSectionKey): number => FULL_DECK_SECTIONS.findIndex((s) => s.key === k) }
const DISCUSS = "To discuss at our meeting:"
/** The CMA chapter as the seller copy says it — the method, never the figures (they are walked through in person). */
export const SELLER_CMA_EXPLANATION = [
  "A comparative market analysis prices a home from the homes like it that have actually sold nearby, not from an asking price or an online estimate.",
  "Each sale is adjusted for the ways it differs from your home — size, age, condition, updates and lot — and read against how quickly homes are selling around you now.",
  "Your agent walks you through the recommended range and every sale behind it in person. This copy carries no price figures.",
]
/** What every selling process passes through — printed only when the stored deck carries no timeline of its own. */
const DEFAULT_SELLING_PROCESS = [
  "Agree on a price strategy and sign the listing agreement.", "Prepare the home: repairs, staging and professional photography.", "Launch: the listing enters the MLS and the marketing plan goes live.",
  "Showings and feedback, reviewed with you each week.", "Offers: compare terms with your agent, negotiate and accept.", "Under contract: inspection, appraisal and the buyer's financing.", "Closing: final walkthrough, signing and handing over the keys.",
]
/** PURE: the seller copy's net-sheet chapter — the concept, the common cost categories, and why the real figures wait. @proofSeam */
export function sellerNetSheetConcept(stateName: string | null, categories: string[]): DeckSlide {
  return {
    layout: "content", title: "Your net sheet — how it works",
    paragraphs: [
      "A net sheet estimates what you keep from the sale: the sale price, less the costs of selling and whatever is still owed on the home.",
      "Real figures need two documents: a signed purchase contract (the price, the dates and any credits) and your lender's written payoff statement. The balance on a recorded mortgage is not the payoff — interest, fees and dates change it.",
      "Your agent prepares your own net sheet with you, privately. No seller figure is printed in this copy.",
    ],
    bullets: categories.length ? categories.map((c) => `${c}${stateName ? ` — common in ${stateName}` : ""}`) : ["Closing-cost categories depend on your state and county; your agent lists them with you."],
  }
}

function slideNarration(s: DeckSlide, audience: DeckAudience, brand: ClientPdfBrand): string {
  switch (s.layout) {
    case "title": return [s.title, s.subtitle, s.address, s.description].filter(Boolean).join(". ")
    case "content": return [s.title, ...(s.paragraphs ?? []), ...(s.bullets ?? [])].filter(Boolean).join(" ")
    case "marketing": return [s.title, ...s.groups.flatMap((g) => [`${g.heading}:`, ...g.items])].join(" ")
    case "timeline": return [s.title, ...s.steps.map((p) => [p.when, p.label].filter(Boolean).join(" — "))].join(" ")
    case "comps": return `${s.title}: ${s.comps.length} recorded sale${s.comps.length === 1 ? "" : "s"} near you — ${s.comps.map((c) => c.address).join("; ")}. Each carries its source.`
    case "next-steps": return [s.title, ...s.items, s.note].filter(Boolean).join(" ")
    case "agent": return [`${brand.agentName ?? "Your agent"}${brand.brokerageName ? ` with ${brand.brokerageName}` : ""}.`, brand.licenseLine, brand.agentPhone, brand.agentEmail].filter(Boolean).join(" ")
    // Figures are never narrated, in either copy (the seller copy carries none; the agent copy's are for the meeting only).
    case "value-range": case "net-sheet": return audience === "agent_meeting" ? `${s.title}: private to the meeting — reviewed in person, not narrated.` : ""
  }
}

/** PURE: one slide as the SELLER copy prints it — the value range and the net sheet become their price-free explanations, and
 *  the comparable sales print no subject value. The one rule deckForAudience applies and the seller copy's figure screen reads. */
function sellerFormOf(s: DeckSlide, ctx: { closingCostCategories?: string[] | null; stateName?: string | null }): DeckSlide {
  if (s.layout === "value-range") return { layout: "content", title: s.title || "How the price is worked out", paragraphs: SELLER_CMA_EXPLANATION }
  if (s.layout === "net-sheet") return sellerNetSheetConcept(ctx.stateName ?? null, ctx.closingCostCategories ?? [])
  if (s.layout === "comps") return { ...s, subjectValue: null }
  return s
}

const money = (n: number | null | undefined): string | null => (n == null || !Number.isFinite(n) ? null : `$${Math.round(n).toLocaleString("en-US")}`)
/** PURE: every word and figure a slide prints (the renderer's text fields) — what the seller copy's figure screen reads. */
function slidePrintedTexts(s: DeckSlide): Array<string | null | undefined> {
  switch (s.layout) {
    case "title": return [s.title, s.subtitle, s.address, s.description, s.sourceNote, ...(s.facts ?? []).map((f) => `${f.label} ${f.value}`)]
    case "content": return [s.title, ...(s.paragraphs ?? []), ...(s.bullets ?? [])]
    case "marketing": return [s.title, ...s.groups.flatMap((g) => [g.heading, ...g.items])]
    case "timeline": return [s.title, ...s.steps.flatMap((p) => [p.when, p.label])]
    case "next-steps": return [s.title, ...s.items, s.note]
    case "comps": return [s.title, money(s.subjectValue), ...s.comps.map((c) => `${c.address} ${c.soldDate} ${money(c.soldPrice) ?? ""} ${c.source}`)]
    case "value-range": return [s.title, money(s.low), money(s.mid), money(s.high), s.narrative]
    case "net-sheet": return [s.title, ...s.rows.flatMap((r) => [r.label, money(r.listPrice), money(r.commission), r.commissionBasis, money(r.closingCosts), money(r.proceeds), r.proceedsLabel])]
    case "agent": return [s.title, s.qr?.caption]
  }
}
/** How a left-out slide is named to the agent — by its kind, never by its words (its words are what carried the figure). */
const SLIDE_KIND_WORD: Record<DeckSlide["layout"], string> = {
  title: "the cover", content: "a text slide", marketing: "the marketing-plan slide", timeline: "the timeline slide", "next-steps": "the next-steps slide",
  comps: "the comparable-sales slide", agent: "the agent page", "value-range": "the value-range slide", "net-sheet": "the net-sheet slide",
}

/**
 * PURE: the stored deck's slides → the FULL deck for one audience, and its sections. Every FULL_DECK_SECTIONS chapter is present:
 * a chapter the stored deck lacks is added (with its facts if handed in, else marked as a discussion item — never invented).
 * `seller_distribution` replaces the value-range and net-sheet slides with their price-free explanations and prints no subject
 * value beside the comparable sales. @proofSeam
 */
function deckForAudience(
  input: DeckSlide[], audience: DeckAudience,
  ctx: { brand: ClientPdfBrand; localMarket?: string[] | null; closingCostCategories?: string[] | null; stateName?: string | null },
): { slides: DeckSlide[]; sections: DeckSection[] } {
  const keyed: Array<{ key: DeckSectionKey; slide: DeckSlide }> = []
  for (const s of input) {
    const key = SECTION_OF_LAYOUT[s.layout] ?? keyed[keyed.length - 1]?.key ?? "property_story"
    keyed.push({ key, slide: audience === "seller_distribution" ? sellerFormOf(s, ctx) : s })
  }
  const market = (ctx.localMarket ?? []).map((l) => l.trim()).filter(Boolean)
  const filler: Record<DeckSectionKey, () => DeckSlide> = {
    property_story: () => ({ layout: "content", title: "Your home's story", bullets: [DISCUSS, "What you love about the home, what you have improved and when, and what a buyer should know."] }),
    cma_explanation: () => (audience === "seller_distribution" ? { layout: "content", title: "How the price is worked out", paragraphs: SELLER_CMA_EXPLANATION } : { layout: "content", title: "How the price is worked out", bullets: [DISCUSS, "No value range is recorded for this presentation yet — the CMA is completed before it is priced."] }),
    local_market: () => (market.length ? { layout: "content", title: "Your local market", bullets: market } : { layout: "content", title: "Your local market", bullets: [DISCUSS, "Recent sales near you and how quickly homes are selling — no verified market report is on file yet, so none is printed."] }),
    comparable_sales: () => ({ layout: "content", title: "Comparable sales", bullets: [DISCUSS, "The recent sales your price is built from. None with a recorded source is on file yet, so none is printed rather than invented."] }),
    marketing_plan: () => ({ layout: "content", title: "The marketing plan", bullets: [DISCUSS, "How your home is launched and shown. No marketing plan is recorded for this presentation yet."] }),
    selling_process: () => ({ layout: "content", title: "How the sale works", bullets: DEFAULT_SELLING_PROCESS }),
    net_sheet: () => (audience === "seller_distribution" ? sellerNetSheetConcept(ctx.stateName ?? null, ctx.closingCostCategories ?? []) : { layout: "content", title: "Your net sheet", bullets: [DISCUSS, "No net sheet is recorded for this presentation yet; it is prepared with the seller from a contract price and the lender's written payoff."] }),
    agent_team: () => ({ layout: "agent", title: "Your agent" }),
    next_steps: () => ({ layout: "next-steps", title: "Next steps", items: ["Review this plan together at the listing appointment.", "Ask any question before anything is signed."], note: null }),
  }
  for (const f of FULL_DECK_SECTIONS) {
    if (keyed.some((k) => k.key === f.key)) continue
    const rank = SECTION_RANK.get(f.key)!
    let at = keyed.length
    // after the last slide of an EARLIER chapter (so the chapters keep their order); before the closing agent page
    const lastEarlier = keyed.map((k, i) => ({ r: SECTION_RANK.get(k.key)!, i })).filter((x) => x.r < rank).pop()
    if (lastEarlier) at = lastEarlier.i + 1
    else at = keyed.findIndex((k) => SECTION_RANK.get(k.key)! > rank)
    if (at < 0) at = keyed.length
    if (f.key !== "agent_team" && at === keyed.length && keyed[keyed.length - 1]?.slide.layout === "agent") at = keyed.length - 1
    keyed.splice(at, 0, { key: f.key, slide: filler[f.key]() })
  }
  if (audience === "seller_distribution" && keyed.some((k) => k.slide.layout === "value-range" || k.slide.layout === "net-sheet")) throw new ArtifactRenderRefused("The shareable copy still carried a figure slide — nothing was printed.")
  const sections: DeckSection[] = []
  for (const f of FULL_DECK_SECTIONS) {
    const mine = keyed.filter((k) => k.key === f.key)
    const first = keyed.findIndex((k) => k.key === f.key)
    sections.push({ key: f.key, title: mine.find((m) => m.slide.layout !== "title")?.slide.title ?? f.title, order: first + 1, narrationSource: mine.map((m) => slideNarration(m.slide, audience, ctx.brand)).filter(Boolean).join(" ") || f.title })
  }
  return { slides: keyed.map((k) => k.slide), sections: sections.sort((a, b) => a.order - b.order) }
}

const CLAIM_VERB = /\b(new|newer|newly|updated|renovated|remodel(?:ed|led)?|replaced|upgraded|brand[- ]new|redone|refinished)\b/i
const CLAIM_OBJECT = /\b(roof|kitchen|bath(?:room)?s?|hvac|furnace|air condition\w*|windows?|floor(?:s|ing)?|water heater|deck|patio|siding|plumbing|electrical|appliances?|cabinets?|counter(?:s|tops?)?|paint|pool|garage|fence|driveway)\b/gi
/**
 * PURE (owner §1C: "upgrade/feature claims need a seller answer or a record; unsupported ones are rejected"): a stored description's
 * sentences that claim work on the home are kept only when every thing they claim appears in an update fact on file (a seller answer
 * or a record). The rest are returned as rejected — never printed. @proofSeam
 */
function screenHomeClaims(text: string | null | undefined, supported: string[]): { text: string | null; rejected: string[] } {
  if (!text || !text.trim()) return { text: text ?? null, rejected: [] }
  const on = supported.join(" ").toLowerCase()
  const kept: string[] = [], rejected: string[] = []
  for (const sentence of text.split(/(?<=[.!?])\s+/)) {
    const objects = CLAIM_VERB.test(sentence) ? [...sentence.matchAll(CLAIM_OBJECT)].map((m) => m[1].toLowerCase().replace(/s$/, "")) : []
    if (objects.length && !objects.every((o) => on.includes(o.replace(/(room|ing|tops?)$/, "")))) rejected.push(sentence.trim())
    else kept.push(sentence)
  }
  return { text: kept.join(" ").trim() || null, rejected }
}

/** The ONE estimate engine's seller-side cost CATEGORIES for the presentation's state — labels only, never an amount. */
async function sellerCostCategories(row: ListingPresentationRow): Promise<{ stateName: string | null; labels: string[] }> {
  return sellerCostCategoriesFor(row.state, String(row.built_at ?? row.created_at ?? ""))
}
/** The same categories for any seller-facing surface (the digital plan page renders them — owner §1E): state + a dated instant. */
export async function sellerCostCategoriesFor(state: string | null | undefined, asOfInstant: string | null | undefined): Promise<{ stateName: string | null; labels: string[] }> {
  const asOf = String(asOfInstant ?? "").slice(0, 10)
  if (!state || !/^\d{4}-\d{2}-\d{2}$/.test(asOf)) return { stateName: null, labels: [] }
  const { estimateClosingCosts } = await import("@/lib/offers/net-sheet-calc")
  const est = estimateClosingCosts({ price: 100_000, state, asOf })
  const labels = [...new Set(est.lines.filter((l) => l.sides.includes("seller")).map((l) => l.label.replace(/\s*\([^)]*\d[^)]*\)/g, "").trim()).filter((l) => l && !/\$|\d{3}/.test(l)))]
  return { stateName: est.jurisdiction.stateName ?? null, labels }
}

export type StaffMeetingAppendixRow = { label: string; listPrice: number | null; closingCosts: number | null; commission: number | null; commissionBasis: string | null; proceeds: number | null }
export type StaffMeetingAppendix = { low: number | null; mid: number | null; high: number | null; rows: StaffMeetingAppendixRow[]; provenance: { heading: string; lines: string[] } }

/**
 * THE PROVENANCE BLOCK of a presentation's net sheet (wave 159, ZD2 — P5): version, assumptions, dates and variable fees, in words,
 * from the ONE estimate engine (lib/offers/net-sheet-calc.ts netSheetProvenance). The row's own stored 159C estimate is used when it
 * carries one; otherwise the engine is CALLED for that row's price (as the box kit does). The target option's row speaks for the
 * sheet (all three share the window, the jurisdiction and the rules). Agent / staff surfaces only — printed beside the figures.
 * @proofSeam scripts/wave159-zd2-guard.ts (wave 159 round Z) drives netSheetProvenanceFor directly on fixture inputs; its production caller is in this file.
 */
export async function netSheetProvenanceFor(row: { net_sheet: unknown; state: string | null; built_at: string | null; created_at: string | null; property_data?: unknown }): Promise<{ heading: string; lines: string[] }> {
  const { estimateClosingCosts, netSheetProvenance, netSheetProvenanceLines } = await import("@/lib/offers/net-sheet-calc")
  const rows = Array.isArray(row.net_sheet) ? (row.net_sheet as Array<Record<string, any>>) : []
  const r = rows.find((x) => String(x?.pricePoint) === "target") ?? rows[0] ?? null
  const builtAt = row.built_at ?? row.created_at ?? null
  if (!r) { const p = netSheetProvenance({ estimate: null, builtAt, payoffOnFile: false, prorationsOnFile: false }); return { heading: p.heading, lines: ["No net sheet is stored on this presentation yet.", ...netSheetProvenanceLines(p).slice(0, 1)] } }
  const stored = r.option?.estimate
  const asOf = String(builtAt ?? "").slice(0, 10)
  const county = typeof (row.property_data as { county?: unknown } | null | undefined)?.county === "string" ? String((row.property_data as { county: string }).county) : null
  const price = num(r.listPrice)
  const est = stored && Array.isArray(stored.lines) ? stored : price && price > 0 && /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? estimateClosingCosts({ price, state: row.state ?? null, county, asOf, commission: { basis: "not_provided", label: "not on file", refusal: null } }) : null
  const p = netSheetProvenance({
    estimate: est, builtAt, commissionLabel: commissionBasisOf(r) ?? (commissionOf(r) == null ? null : "an entered example"),
    payoffOnFile: num(r.mortgagePayoff ?? r.mortgage_payoff) != null, prorationsOnFile: num(r.prorations ?? r.taxProration ?? r.tax_proration) != null,
    rowVersion: typeof r.version === "string" ? r.version : typeof r.proceedsLabel === "string" ? "158F" : "legacy row",
  })
  return { heading: p.heading, lines: netSheetProvenanceLines(p) }
}

/**
 * THE QR-SERVED PLAN PAGE'S FIGURE SCREEN (wave 159, ZD2 — P5). The page names no financial column (prelisting-seller-landing
 * guard); this reads THIS seller's figures tenant-pinned and answers only WHICH of the page's pieces carry one — never a figure.
 * Each piece is everything the page would show for it (its note, narrative, bullets and the clip's transcript). A refused read
 * answers `ok: false` and the page FAILS CLOSED (it serves the hold notice, not an unscreened plan).
 */
export async function screenSellerPlanPieces(svc: Db, a: { brokerageId: string; presentationId: string; pieces: Array<{ key: string; texts: Array<string | null | undefined> }> }): Promise<{ ok: true; withheld: Map<string, string[]> } | { ok: false; reason: string }> {
  const { data, error } = await svc.from("listing_presentations").select("cma_low_value, cma_mid_value, cma_high_value, net_sheet").eq("id", a.presentationId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error) return { ok: false, reason: `the plan's figures could not be read to screen it (${error.message})` }
  if (!data) return { ok: false, reason: "the plan was not found at this tenant" }
  const { sellerPrivateFiguresOf, findSellerPrivateFigures } = await import("@/lib/cma/customer-facing-guard")
  const figures = sellerPrivateFiguresOf(data as Parameters<typeof sellerPrivateFiguresOf>[0])
  const withheld = new Map<string, string[]>()
  for (const p of a.pieces) {
    const hits = [...new Set(p.texts.flatMap((t) => findSellerPrivateFigures(t, figures)))]
    if (hits.length) withheld.set(p.key, hits)
  }
  return { ok: true, withheld }
}
/**
 * STAFF ONLY (owner addendum §1E: the seller's figures belong "only in the agent's private, actual meeting presentation, on
 * access-controlled agent/broker/compliance surfaces"). The listing's value range and net-sheet rows — the agent_meeting copy's
 * figures — returned ONLY when the signed-in person is STAFF OF THIS LISTING: a user of the listing's tenant whom the artifact
 * door's approval gate (authorizeArtifactActor, purpose "approve") admits over the listing's agent. The gate and the read are one
 * function, so no caller can select the figures without passing it. Tenant-pinned. Every refused read and every refusal answers
 * null — fewer things shown, never more. A seller-facing surface (the plan page) calls this and renders nothing when it is null.
 */
export async function readStaffMeetingAppendix(svc: Db, a: { brokerageId: string; presentationId: string; principalUserId: string | null; contactId: string | null; viewerUserId: string | null }): Promise<StaffMeetingAppendix | null> {
  if (!a.viewerUserId || !a.principalUserId || !a.brokerageId || !a.presentationId) return null
  const { data: me, error: meErr } = await svc.from("users").select("id, user_type").eq("id", a.viewerUserId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (meErr || !me) return null
  const who = await authorizeArtifactActor(svc as never, { brokerageId: a.brokerageId, actorUserId: a.viewerUserId, actorUserType: (me as { user_type?: string | null }).user_type ?? null, principalUserId: a.principalUserId, contactId: a.contactId, purpose: "approve", kind: "presentation" })
  if (!who.ok) return null
  const { data: f, error } = await svc.from("listing_presentations").select("cma_low_value, cma_mid_value, cma_high_value, net_sheet, state, property_data, built_at, created_at").eq("id", a.presentationId).eq("brokerage_id", a.brokerageId).maybeSingle()
  if (error || !f) return null
  const rows = Array.isArray(f.net_sheet) ? (f.net_sheet as Array<Record<string, unknown>>) : []
  return {
    low: num(f.cma_low_value), mid: num(f.cma_mid_value), high: num(f.cma_high_value),
    rows: rows.map((r) => ({ label: LABEL[String(r.pricePoint)] ?? String(r.pricePoint ?? "Scenario"), listPrice: num(r.listPrice), closingCosts: num(r.estimatedClosingCosts), commission: commissionOf(r), commissionBasis: commissionBasisOf(r), proceeds: num(r.estimatedSellerProceeds) })),
    // WAVE 159 (ZD2 — P5): the figures never print without their account — version, assumptions, dates, variable fees.
    provenance: await netSheetProvenanceFor(f as { net_sheet: unknown; state: string | null; built_at: string | null; created_at: string | null; property_data?: unknown }),
  }
}

export interface DeckDeps {
  client?: Db
  now?: Date
  authorize?: ArtifactAuthorizer
  brandResolver?: (svc: Db, brokerageId: string, agentUserId: string | null) => Promise<ClientPdfBrand>
  scan?: (text: string, brokerageName: string | null) => Promise<{ ok: boolean; findings: Array<{ phrase: string; fix: string }> }>
  font?: Uint8Array | null
  host?: ProduceArtifactDeps["host"]
  render?: typeof renderPresentationPdf
}

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}
const defaultBrand: NonNullable<DeckDeps["brandResolver"]> = async (svc, brokerageId, agentUserId) => {
  const { resolvePdfBrand } = await import("./client-document-producer")
  return resolvePdfBrand(svc, { brokerageId, agentUserId })
}
const defaultScan: NonNullable<DeckDeps["scan"]> = async (text, brokerageName) => {
  const { scanPublicCopy } = await import("@/lib/kernel/marketing/public-copy-rewrite")
  const r = await scanPublicCopy(text, "lead_magnet", { brokerageName })
  return { ok: r.ok, findings: r.findings.map((f) => ({ phrase: f.phrase, fix: f.fix })) }
}
async function agentIdOf(svc: Db, brokerageId: string, userId: string): Promise<string | null> {
  const { data } = await svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  return (data as { id?: string } | null)?.id ?? null
}

/**
 * The stored listing presentation → its slide PDF, recorded as a private_client presentation_deck. Tenant-pinned read; the
 * principal is the presentation's agent; the actor must be authorized to prepare for that agent.
 */
export async function produceListingPresentationDeck(
  input: { brokerageId: string; presentationId: string; actorUserId: string; actorUserType: string | null; pageSize: DeckPageSize; comps?: DeckComp[] | null; slideOrder?: number[] | null
    /** 157D round 4: the tenant's real connections (the meeting kit hands in what it read); absent = none verified. */
    channels?: DeckChannelFacts | null
    /** Lane 157M.2: the meeting kit's AUTONOMOUS checkpoint run — the presentation's own registered manager prepares it (no
     *  person is named; the caller already pinned the presentation to its own tenant and booking). Approval stays the agent's. */
    asManager?: "listing_concierge" | null
    /** WAVE 158 (158H-3): what the meeting kit adds from its ONE fact snapshot — "What you told us" printed right after the cover
     *  (the kit's toldUsSlide, the seller's own words, attributed, screened words withheld) and the recorded days on market. */
    kit?: { afterCover?: DeckSlide[] | null; recordedDaysOnMarket?: { days: number; source: string } | null
      /** WAVE 159 (Y1A): the kit's price-free local-market lines (sellerSafeMarketFacts) — the "Your local market" chapter. */
      localMarket?: string[] | null
      /** WAVE 159 (Y1A): the update facts on file (seller answers and records). Handed in = the stored description's claims are
       *  screened against them (screenHomeClaims); an unsupported claim is left out and recorded as refused. */
      supportedClaims?: string[] | null } | null
    /** WAVE 159 (Y1A, owner §1E): which copy — the agent's meeting copy (default; the presentation's own version line) or the
     *  seller copy (its own line, no seller figure). Both are the FULL deck (FULL_DECK_SECTIONS). */
    audience?: DeckAudience | null },
  deps: DeckDeps = {},
): Promise<ProduceArtifactResult & { omitted?: string[] }> {
  try {
    if (!isDeckPageSize(input.pageSize)) return { ok: false, state: "refused", error: "Choose a slide size: 16:9, Letter landscape or A4 landscape." }
    const svc = await db(deps.client)
    const { data, error } = await svc.from("listing_presentations").select(PRESENTATION_COLUMNS).eq("id", input.presentationId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { ok: false, state: "refused", error: `The presentation could not be read (${error.message}).` }
    if (!data) return { ok: false, state: "refused", error: "That presentation is not in your workspace." }
    const row = data as ListingPresentationRow
    const principalUserId = row.agent_user_id ?? input.actorUserId
    const who = input.asManager ? { ok: true as const, basis: `manager ${input.asManager}`, grant: null } : await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId, contactId: row.contact_id, purpose: "prepare", kind: "presentation" })
    if (!who.ok) return { ok: false, state: "refused", error: who.reason }
    let preparedFor: string | null = null
    if (row.contact_id) {
      const c = await svc.from("contacts").select("first_name, last_name").eq("id", row.contact_id).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (c.error) return { ok: false, state: "refused", error: `The seller's name could not be read (${c.error.message}).` }
      preparedFor = [c.data?.first_name, c.data?.last_name].filter(Boolean).join(" ") || null
    }
    const brand = await (deps.brandResolver ?? defaultBrand)(svc, input.brokerageId, principalUserId)
    const mapped = presentationFromListingPresentation(row, brand, { pageSize: input.pageSize, preparedFor, comps: input.comps ?? null, slideOrder: input.slideOrder ?? null, channels: input.channels ?? null, recordedDaysOnMarket: input.kit?.recordedDaysOnMarket ?? null })
    if (!mapped.ok) return { ok: false, state: "refused", error: mapped.error }
    if (Array.isArray(input.kit?.supportedClaims)) {
      const cover = mapped.input.slides[0]
      if (cover?.layout === "title") {
        const sc = screenHomeClaims(cover.description, input.kit!.supportedClaims!)
        mapped.input.slides[0] = { ...cover, description: sc.text }
        for (const r of sc.rejected) mapped.omitted.push(`the stored description claimed "${r}" — no seller answer or record supports it, so it is left out`)
      }
    }
    if (input.kit?.afterCover?.length) mapped.input.slides.splice(1, 0, ...input.kit.afterCover)
    const audience: DeckAudience = input.audience === "seller_distribution" ? "seller_distribution" : "agent_meeting"
    const costs = audience === "seller_distribution" ? await sellerCostCategories(row) : { stateName: null, labels: [] }
    // WAVE 159 round Z (lane ZRA, C1b): THE SELLER COPY CARRIES NONE OF THE SELLER'S FIGURES. deckForAudience swaps the value-range
    // and net-sheet slides for their explanations, but every other slide prints stored words — the cover's description, the plan,
    // the kit's pages — and any of them can write a figure ("launch at $432,500"). THE ONE figure screen (screenSellerPlanPieces,
    // the QR plan page's) reads this seller's figures tenant-pinned: a slide that writes one is LEFT OUT and recorded, and what is
    // left is screened again exactly as it prints. A screen that cannot run prints NOTHING — never a copy that was not screened.
    let slidesIn = mapped.input.slides
    let localMarket = input.kit?.localMarket ?? null
    const unscreened = (reason: string) => ({ ok: false as const, state: "refused" as const, error: `The shareable copy was not printed: ${reason}. A copy is never printed before it has been screened for the seller's figures.` })
    if (audience === "seller_distribution") {
      const forms = { stateName: costs.stateName, closingCostCategories: costs.labels }
      const first = await screenSellerPlanPieces(svc, { brokerageId: input.brokerageId, presentationId: row.id, pieces: [...slidesIn.map((s, i) => ({ key: `slide:${i}`, texts: slidePrintedTexts(sellerFormOf(s, forms)) })), { key: "market", texts: localMarket ?? [] }] })
      if (!first.ok) return unscreened(first.reason)
      slidesIn = slidesIn.filter((s, i) => {
        const hit = first.withheld.get(`slide:${i}`)
        if (hit) mapped.omitted.push(`${SLIDE_KIND_WORD[s.layout]} writes ${hit.join(" and ")} — the shareable copy leaves it out, because it carries none of the seller's figures`)
        return !hit
      })
      const marketHit = first.withheld.get("market")
      if (marketHit) { mapped.omitted.push(`the local-market lines write ${marketHit.join(" and ")} — the shareable copy leaves them out`); localMarket = null }
    }
    const full = deckForAudience(slidesIn, audience, { brand, localMarket, closingCostCategories: costs.labels, stateName: costs.stateName })
    if (audience === "seller_distribution") {
      const printed = await screenSellerPlanPieces(svc, { brokerageId: input.brokerageId, presentationId: row.id, pieces: [
        { key: "cover-lines", texts: [mapped.input.title, mapped.input.audienceLine, mapped.input.preparedDateLabel, mapped.input.appointmentLabel] },
        ...full.slides.map((s, i) => ({ key: `print:${i}`, texts: slidePrintedTexts(s) })),
        ...full.sections.map((s) => ({ key: `section:${s.key}`, texts: [s.title, s.narrationSource] })),
      ] })
      if (!printed.ok) return unscreened(printed.reason)
      if (printed.withheld.size) return unscreened("what it would print still wrote one of the seller's figures")
    }
    // WAVE 159 (ZD2 — P5): the AGENT's meeting copy prints the net-sheet figures; the provenance block (version, assumptions, dates,
    // variable fees) follows them on the next page. The seller copy has no figure slide, so it gets none.
    if (audience === "agent_meeting") {
      const at = full.slides.findIndex((x) => x.layout === "net-sheet")
      if (at >= 0) { const pv = await netSheetProvenanceFor(row as unknown as { net_sheet: unknown; state: string | null; built_at: string | null; created_at: string | null; property_data?: unknown }); full.slides.splice(at + 1, 0, { layout: "content", title: pv.heading, bullets: pv.lines.slice(0, 14) }) }
    }
    const deckInput: PresentationArtifactInput = { ...mapped.input, slides: full.slides }
    const font = deps.font !== undefined ? deps.font : await loadPrintFont()
    const r = await produceArtifact({
      brokerageId: input.brokerageId, kind: "presentation_deck", title: mapped.input.title, source: { table: "listing_presentations", id: deckSourceIdOf(row.id, audience) },
      privacyClass: "private_client", delegation: who.grant, principalUserId, principalAgentId: await agentIdOf(svc, input.brokerageId, principalUserId), preparedBy: input.actorUserId, preparedByManager: input.asManager ?? null,
      contactId: row.contact_id, purpose: "listing_presentation", audience: audience === "seller_distribution" ? "seller_distribution" : "seller",
      rights: { sources: ["The presentation's own recorded CMA, net sheet and marketing plan (listing_presentations)", ...(input.comps ?? []).map((c) => `Comparable: ${c.address} — ${c.source}`)], refused: mapped.omitted },
      detail: {
        slides: deckInput.slides.length, cma: audience === "seller_distribution" ? null : { low: num(row.cma_low_value), mid: num(row.cma_mid_value), high: num(row.cma_high_value) }, prepared: mapped.input.preparedDateLabel, page_size: input.pageSize,
        // WAVE 159 (Y1A): which copy, which presentation, and the FULL deck's chapters (getApprovedDeck reads them; the seller
        // copy's narrationSource is its price-free text — the only words a narrator may speak).
        deck_audience: audience, presentation_id: row.id, sections: full.sections,
        // THE STRUCTURE THIS VERSION PRINTS (reorder / remove makes a new version): indices into the stored deck + their titles.
        slide_order: mapped.order, items: (row.slide_deck as Array<{ title?: unknown }>).map((s, i) => ({ key: i, label: String(s?.title ?? `Slide ${i + 1}`) })),
      },
      render: () => (deps.render ?? renderPresentationPdf)(deckInput, { font }),
    }, { client: svc, now: deps.now, host: deps.host })
    return { ...r, omitted: mapped.omitted }
  } catch (e) {
    return { ok: false, state: e instanceof ArtifactRenderRefused ? "refused" : "render_failed", error: (e as Error)?.message ?? String(e) }
  }
}

// ─── THE APPROVED DECK — the interface lane Y1B narrates from (wave 159, round Y, lane Y1A; owner addendum 2026-12-09 §1B/§1E) ─────
//
// WHAT WAS WRONG: the deck was one file for every reader — the agent's meeting copy (value range, net-sheet figures, commission)
// was the same bytes a seller-facing clip, QR page or email chapter would have narrated from, and nothing told a downstream reader
// WHICH version a person had approved, or whether the deck still had every chapter of a full listing presentation.
//
// NOW: a deck is produced per AUDIENCE. `agent_meeting` is the presentation's own version line (source id = the presentation id —
// every existing reader of that line is unchanged) and may carry the private net-sheet appendix. `seller_distribution` is its own
// version line (source id = `<presentation id>--seller_distribution`) and carries NO seller figure: no value range, no net proceeds,
// no closing-cost dollars, no commission, no payoff. Every version records its sections ({ key, title, order, narrationSource }) on
// `detail.sections`; the seller variant's narrationSource is the seller-safe text of that chapter and nothing else.
//
// getApprovedDeck is the ONE accessor a narrator / clip / chapter reader calls. It answers only with a seller_distribution version
// a PERSON approved (approval bound to that version's sha256 — artifactStateOf), whose sections are the FULL deck; anything else is
// a refusal with a code and a plain-English reason. It never answers with the agent_meeting bytes.

/** The two audiences a listing deck is produced for. */
export const DECK_AUDIENCES = ["agent_meeting", "seller_distribution"] as const
export type DeckAudience = (typeof DECK_AUDIENCES)[number]
const SELLER_DECK_SOURCE_SUFFIX = "--seller_distribution"
/** PURE: the version line a deck audience lives on (kind presentation_deck, metadata.source_id). @proofSeam */
function deckSourceIdOf(presentationId: string, audience: DeckAudience): string {
  return audience === "seller_distribution" ? `${presentationId}${SELLER_DECK_SOURCE_SUFFIX}` : presentationId
}

/**
 * THE FULL DECK — every chapter a listing presentation carries, in order, whatever the appointment's distance (owner §1B: "never
 * shortened because the appointment is near"). A chapter whose facts are not on file is still present: it says what will be
 * covered in the meeting and is marked as a discussion item — nothing is invented to fill it.
 */
export const FULL_DECK_SECTIONS = [
  { key: "property_story", title: "Your home's story" },
  { key: "cma_explanation", title: "How the price is worked out" },
  { key: "local_market", title: "Your local market" },
  { key: "comparable_sales", title: "Comparable sales" },
  { key: "marketing_plan", title: "The marketing plan" },
  { key: "selling_process", title: "How the sale works" },
  { key: "net_sheet", title: "Your net sheet" },
  { key: "agent_team", title: "Your agent and team" },
  { key: "next_steps", title: "Next steps" },
] as const
export type DeckSectionKey = (typeof FULL_DECK_SECTIONS)[number]["key"]
/** One chapter of a produced deck: its key, printed title, 1-based order, and the text a narrator may speak for it. */
export interface DeckSection { key: DeckSectionKey; title: string; order: number; narrationSource: string }

export type ApprovedDeckRefusalCode =
  | "bad_input" | "not_found" | "ambiguous" | "buyer_consultation" | "unreadable" | "not_produced" | "not_approved" | "awaiting_approval" | "incomplete"
export type ApprovedDeck = {
  ok: true
  presentationId: string
  appointmentId: string | null
  audience: "seller_distribution"
  documentId: string
  version: number
  sha256: string
  approvedAt: string
  /** users.id of the person who approved these exact bytes (never a manager, scheduler or model — those are refused). */
  approvedBy: string
  approvalBasis: string
  sections: DeckSection[]
  /** The agent's private meeting copy of the same presentation, for reference only — never narrated. */
  agentMeeting: { documentId: string; version: number; sha256: string; state: string } | null
}
export type ApprovedDeckRefusal = { ok: false; code: ApprovedDeckRefusalCode; reason: string; awaitingVersion?: number | null; approvedVersion?: number | null }

const PERSON_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** PURE: the stored sections of a version, checked against the full deck — null when a chapter is missing or empty. @proofSeam */
function fullDeckSectionsOf(detail: Record<string, unknown> | null | undefined): DeckSection[] | null {
  const raw = Array.isArray(detail?.sections) ? (detail!.sections as Array<Record<string, unknown>>) : null
  if (!raw) return null
  const sections = raw
    .map((s) => ({ key: String(s?.key ?? "") as DeckSectionKey, title: String(s?.title ?? "").trim(), order: Number(s?.order), narrationSource: String(s?.narrationSource ?? "").trim() }))
    .filter((s) => s.title && s.narrationSource && Number.isInteger(s.order))
    .sort((a, b) => a.order - b.order)
  return FULL_DECK_SECTIONS.every((f) => sections.some((s) => s.key === f.key)) ? sections : null
}

/**
 * The approved, seller-safe deck for a presentation — by `presentationId`, by `appointmentId` (listing_presentations.appointment_id)
 * or by `listingId` (listings.appointment_event_id → the presentation booked for it). `brokerageId` is the caller's SESSION tenant;
 * every read is pinned to it and a read that fails refuses (fail closed). Exactly one key.
 */
export async function getApprovedDeck(
  input: { brokerageId: string; presentationId?: string | null; appointmentId?: string | null; listingId?: string | null },
  deps: { client?: Db } = {},
): Promise<ApprovedDeck | ApprovedDeckRefusal> {
  const keys = [input.presentationId, input.appointmentId, input.listingId].filter((k) => typeof k === "string" && k.trim())
  if (!input.brokerageId || keys.length !== 1) return { ok: false, code: "bad_input", reason: "Name the workspace and exactly one of the presentation, the appointment or the listing." }
  try {
    const svc = await db(deps.client)
    let appointmentId = input.appointmentId ?? null
    if (input.listingId) {
      const l = await svc.from("listings").select("id, appointment_event_id").eq("id", input.listingId).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (l.error) return { ok: false, code: "unreadable", reason: `The listing could not be read (${l.error.message}).` }
      if (!l.data) return { ok: false, code: "not_found", reason: "That listing is not in your workspace." }
      appointmentId = (l.data as { appointment_event_id?: string | null }).appointment_event_id ?? null
      if (!appointmentId) return { ok: false, code: "not_found", reason: "That listing has no listing appointment on file, so no presentation deck is tied to it." }
    }
    let q = svc.from("listing_presentations").select("id, appointment_id, presentation_type").eq("brokerage_id", input.brokerageId)
    q = input.presentationId ? q.eq("id", input.presentationId) : q.eq("appointment_id", appointmentId)
    const p = await q.limit(2)
    if (p.error) return { ok: false, code: "unreadable", reason: `The presentation could not be read (${p.error.message}).` }
    const rows = (p.data ?? []) as Array<{ id: string; appointment_id: string | null; presentation_type: string | null }>
    if (rows.length === 0) return { ok: false, code: "not_found", reason: "No listing presentation is on file for that in your workspace." }
    if (rows.length > 1) return { ok: false, code: "ambiguous", reason: "More than one listing presentation is on file for that appointment — name the presentation." }
    const pres = rows[0]
    const { isBuyerConsultationType } = await import("@/lib/listing-presentation/presell-policy")
    if (isBuyerConsultationType(pres.presentation_type)) return { ok: false, code: "buyer_consultation", reason: "This is a buyer consultation — it has its own consultation deck and no seller listing deck." }

    const { readArtifactVersions, artifactStateOf } = await import("./artifact-producer")
    const seller = await readArtifactVersions(svc, input.brokerageId, "presentation_deck", deckSourceIdOf(pres.id, "seller_distribution"))
    if (!seller.ok) return { ok: false, code: "unreadable", reason: `The deck's versions could not be read (${seller.error}).` }
    if (!seller.rows.length) return { ok: false, code: "not_produced", reason: "No shareable copy of this presentation's deck has been produced yet." }
    const byVersion = [...seller.rows].sort((a, b) => b.record.version - a.record.version)
    const latest = byVersion[0]
    const st = artifactStateOf(latest.record)
    const approvedOlder = byVersion.find((r) => ["approved", "delivered"].includes(artifactStateOf(r.record).state))
    if (st.state !== "approved" && st.state !== "delivered") {
      // A NEWER version (a late seller answer, a corrected fact) is never covered by the approval of an older one — fail closed.
      if (approvedOlder) return { ok: false, code: "awaiting_approval", reason: `Version ${latest.record.version} of the deck is waiting for approval; version ${approvedOlder.record.version} was approved but is no longer the current deck.`, awaitingVersion: latest.record.version, approvedVersion: approvedOlder.record.version }
      return { ok: false, code: "not_approved", reason: `The deck (version ${latest.record.version}) has not been approved: ${st.reason}.`, awaitingVersion: latest.record.version, approvedVersion: null }
    }
    const appr = latest.record.approval!
    if (!PERSON_ID.test(String(appr.by ?? ""))) return { ok: false, code: "not_approved", reason: "The approval on file does not name a person, so it does not count as an approval." }
    const sections = fullDeckSectionsOf(latest.record.detail)
    if (!sections) return { ok: false, code: "incomplete", reason: `Version ${latest.record.version} of the deck does not carry every chapter of a full listing presentation — rebuild it.` }

    const agent = await readArtifactVersions(svc, input.brokerageId, "presentation_deck", deckSourceIdOf(pres.id, "agent_meeting"))
    const agentLatest = agent.ok ? [...agent.rows].sort((a, b) => b.record.version - a.record.version)[0] ?? null : null
    return {
      ok: true, presentationId: pres.id, appointmentId: pres.appointment_id ?? appointmentId ?? null, audience: "seller_distribution",
      documentId: latest.id, version: latest.record.version, sha256: latest.record.sha256, approvedAt: appr.at, approvedBy: appr.by, approvalBasis: appr.basis,
      sections,
      agentMeeting: agentLatest ? { documentId: agentLatest.id, version: agentLatest.record.version, sha256: agentLatest.record.sha256, state: artifactStateOf(agentLatest.record).state } : null,
    }
  } catch (e) {
    return { ok: false, code: "unreadable", reason: `The deck could not be read (${(e as Error)?.message ?? String(e)}).` }
  }
}

export const EDUCATIONAL_DECK_PURPOSES = ["buyer_education", "seller_education", "buyer_consultation", "recruiting", "local_market"] as const
export type EducationalDeckPurpose = (typeof EDUCATIONAL_DECK_PURPOSES)[number]

/**
 * An EDUCATIONAL / BUYER-CONSULTATION deck from the agent's own slide outline (titles + points they wrote). Nothing is generated:
 * the words are theirs, scanned by the fair-housing gate first (a hard finding refuses the deck with the phrase and the fix).
 */
export async function produceEducationalDeck(
  input: { brokerageId: string; actorUserId: string; actorUserType: string | null; principalUserId: string; title: string; purpose: EducationalDeckPurpose; audience: string; pageSize: DeckPageSize; slides: Array<{ title: string; points: string[] }>; preparedDateLabel: string },
  deps: DeckDeps = {},
): Promise<ProduceArtifactResult> {
  try {
    if (!(EDUCATIONAL_DECK_PURPOSES as readonly string[]).includes(input.purpose)) return { ok: false, state: "refused", error: "Choose what the deck is for." }
    if (!isDeckPageSize(input.pageSize)) return { ok: false, state: "refused", error: "Choose a slide size." }
    const slides = (input.slides ?? []).map((s) => ({ title: String(s.title ?? "").trim(), points: (s.points ?? []).map((p) => String(p).trim()).filter(Boolean) })).filter((s) => s.title)
    if (!String(input.title ?? "").trim() || slides.length === 0) return { ok: false, state: "refused", error: "Give the deck a title and at least one slide with a heading." }
    const svc = await db(deps.client)
    const who = await (deps.authorize ?? authorizeArtifactActor)(svc, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: input.principalUserId, purpose: "prepare", kind: "presentation" })
    if (!who.ok) return { ok: false, state: "refused", error: who.reason }
    const brand = await (deps.brandResolver ?? defaultBrand)(svc, input.brokerageId, input.principalUserId)
    const allText = [input.title, ...slides.flatMap((s) => [s.title, ...s.points])].join("\n")
    const scan = await (deps.scan ?? defaultScan)(allText, brand.brokerageName)
    if (!scan.ok) return { ok: false, state: "refused", error: `Fair-housing review: the deck says ${scan.findings.map((f) => `"${f.phrase}"`).join(", ")} — ${scan.findings.map((f) => f.fix).join("; ")}` }
    const deckInput: PresentationArtifactInput = {
      title: input.title, brand, pageSize: input.pageSize, audienceLine: `For ${input.audience}`, preparedDateLabel: input.preparedDateLabel,
      slides: [{ layout: "title", title: input.title, subtitle: input.audience ? `For ${input.audience}` : null }, ...slides.map((s): DeckSlide => ({ layout: "content", title: s.title, bullets: s.points })), { layout: "agent", title: "Your agent" }],
      disclaimers: ["General information, not legal, tax or lending advice. Verify details with licensed professionals for your situation."],
    }
    const sourceId = createHash("sha256").update(`${input.principalUserId}|${input.title.trim().toLowerCase()}`).digest("hex").slice(0, 32)
    const font = deps.font !== undefined ? deps.font : await loadPrintFont()
    return produceArtifact({
      brokerageId: input.brokerageId, kind: "presentation_deck", title: input.title, source: { table: "educational_deck", id: sourceId },
      privacyClass: "public_marketing", delegation: who.grant, principalUserId: input.principalUserId, principalAgentId: await agentIdOf(svc, input.brokerageId, input.principalUserId), preparedBy: input.actorUserId,
      purpose: input.purpose, audience: input.audience, rights: { sources: ["Written by the agent in the Create panel"] },
      // THE OUTLINE IS STORED with the version so reorder / remove makes the next version from it (no re-authoring).
      detail: { slides: deckInput.slides.length, page_size: input.pageSize, outline: slides, prepared: input.preparedDateLabel, slide_order: slides.map((_, i) => i), items: slides.map((s, i) => ({ key: i, label: s.title })) },
      render: () => (deps.render ?? renderPresentationPdf)(deckInput, { font }),
    }, { client: svc, now: deps.now, host: deps.host })
  } catch (e) {
    return { ok: false, state: "render_failed", error: (e as Error)?.message ?? String(e) }
  }
}
