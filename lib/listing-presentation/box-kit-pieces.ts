/**
 * lib/listing-presentation/box-kit-pieces.ts — WAVE 159 (lane 159D; OC-30, G159-07, G159-10, owner canary 46).
 *
 * THE SELLER'S BOX KIT, PRINTED. The owner named seven pieces (presell-policy BOX_KIT_PIECES): the Seller Prep Booklet (round QZ —
 * it replaced the agent's Pre-Listing Presentation, which is the agent's meeting deck and the video explainer's source, never a box
 * piece: owner 2026-12-15), Seller
 * Discovery, the VIP Pre-Listing Experience lid, the Home Description Brochure, the Prep Your Home to Sell Brochure, the Just
 * Listed Postcard and the Just Listed Sign. Measured at a695bfb14: the box was a bill of materials handed to a provider — no piece
 * was ever rendered, and its QR rode loose. Now each piece is a real PDF from THIS seller's facts in the TENANT's brand kit, and
 * each carries a QR from the ONE minter (lib/marketing/tracked-qr.ts resolveArtifactQrSlot) to the SAME versioned authorized
 * digital kit (presell-policy sellerDigitalPacketUrl + sellerBoxKitVersion) the e-mails open.
 *
 * STRUCTURE, NOT WORDS. The owner's reference pages (one subscriber's brand) set the section order and hierarchy each piece
 * follows; nothing of theirs is printed. Every line is either the seller's own recorded answer (with who said it and when), the
 * public record or the CMA engine with its source, the 159C closing-cost producer's own words, the tenant's brand kit, the
 * shared explanatory copy (lib/design-studio/template-copy.ts — original words in the order of the owner's seller handbook and
 * presentation, the same words the Design Studio gallery prints), or a plain explanation of what happens next. A fact nobody gave
 * us is a BLANK labelled "to confirm together" — never a guess — and the blanks become ONE task for the agent (meeting-kit
 * syncEvidenceTask, surface "box_kit").
 *
 * THE INSERTS (wave 159 round Y, lane Y2; owner message 2026-12-09 point 3). Beside the owner's seven named pieces the box carries
 * three letter-size inserts — a Welcome Note, the Agent and Team Brochure (the box's one introduction to who works on the sale;
 * the prep booklet no longer repeats its pages — round QZ) and a Property Showcase preview — returned by sellerBoxKitPieceInputs
 * after the seven, each with its own QR from the
 * same minter to the same versioned packet. SELLER_BOX_KIT_PRINTED is the whole printed set; the print grant waits on all of it.
 *
 * PRICE. Advance seller material carries no price (wave 158 integrator ruling; G159-07): the prep booklet prints the 159C
 * estimate's cost lines (what each is, who usually pays, how it is figured, its source), explains how a net sheet is worked out,
 * and says the net range is reviewed at the meeting.
 * TOMBSTONE (wave 159 round QZ, lane QK — owner addendum 2026-12-09 §1E and directive 2026-12-15 §9: the net sheet with dollar
 * figures belongs ONLY to the agent's private meeting materials — never the box, the QR digital kit, a shareable deck or an
 * e-mailed chapter): `pricing: "authorized"` printed the 159C net ranges into the box piece when the agent had recorded a
 * private share. The box has no pricing mode now — every printed piece is screened for THIS seller's figures before it renders.
 * Survivor for the figures: lib/listing-presentation/meeting-kit.ts netSheetInput (the agent's private net sheet, MEETING_KIT
 * piece "net_sheet").
 *
 * THE DOORS: sellerBoxKitPieceInputs (the PURE composer of every printed piece) · assembleSellerBoxKit (render + store every
 * printed piece through the artifact producer, under the kit's authority) · sellerBoxKitPrintGrant (paid print starts only when a
 * person approved every printed piece) ·
 * readSellerPacketAccess (what an old or current QR may open). Accountable manager: listing_concierge (meeting-kit
 * MEETING_KIT_MANAGER); the pieces are private client material (grant kind `meeting_kit`).
 */
import type { ClientPdfBrand } from "@/lib/documents/client-pdf"
import { renderPrintPiecePdf, loadPrintFont, ArtifactRenderRefused, type PrintPieceInput, type PrintPiecePage, type PrintBlock, type RenderedArtifactPdf } from "@/lib/documents/artifact-pdf"
import { BOX_KIT_PIECES, BOX_KIT_PIECE_LABEL, sellerBoxKitVersion, sellerDigitalPacketUrl, decideSellerPacketAccess, isBuyerConsultationType, type BoxKitPiece } from "./presell-policy"
import {
  kitContext, whatYouToldUsLines, homeStoryLines, prepPlanLines, nextStepLine, kitLicenseLine, sellerWordsWithheld, writtenSource, dateLabel,
  resolveKitSubject, loadMeetingKitFacts, resolveMeetingKitBrand, agentIdOf, syncEvidenceTask, MEETING_KIT_GRANT_KIND, MEETING_KIT_MANAGER,
  type MeetingKitFacts, type KitLine, type KitIntakeReader,
} from "./meeting-kit"
import { sellerChapterFacts } from "@/lib/cma/seller-upgrades"
// PURE — the seller's private figures by VALUE (wave 159, ZD2 — P5).
import { sellerPrivateFiguresOf, findSellerPrivateFigures } from "@/lib/cma/customer-facing-guard"
import { estimateClosingCosts, estimatePanelRows, type ClosingCostEstimate } from "@/lib/offers/net-sheet-calc"
import { SELLER_SECTIONS, PRESENTATION_SECTION_KEYS, AGENT_TEAM, PREP_STEPS, type TemplateSection } from "@/lib/design-studio/template-copy"

type Db = { from: (table: string) => any }

/** The three letter-size INSERTS the box carries beside the owner's seven pieces (lane Y2, owner 2026-12-09 point 3). Their codes
 *  are minted exactly like a piece's (variant box_kit:<insert>:<appointment>); presell-policy boxKitPieceOfVariant does not name
 *  them, so a scan of an insert is read under the plan's own access rules — the same as the presentation's code. */
export const SELLER_BOX_INSERTS = ["welcome_note", "agent_team_brochure", "property_showcase"] as const
export type SellerBoxInsert = (typeof SELLER_BOX_INSERTS)[number]
/** The inserts' printed names — read only by boxKitPrintedLabel below (test:wave159-d pins the same three names). */
const SELLER_BOX_INSERT_LABEL: Readonly<Record<SellerBoxInsert, string>> = Object.freeze({
  welcome_note: "Welcome Note", agent_team_brochure: "Agent and Team Brochure", property_showcase: "Property Showcase (preview)",
})
/** Everything the box prints: the owner's seven (presell-policy BOX_KIT_PIECES, the survivor) then the inserts. */
export type BoxKitPrintedPiece = BoxKitPiece | SellerBoxInsert
export const SELLER_BOX_KIT_PRINTED: readonly BoxKitPrintedPiece[] = Object.freeze([...BOX_KIT_PIECES, ...SELLER_BOX_INSERTS])
const isInsert = (p: BoxKitPrintedPiece): p is SellerBoxInsert => (SELLER_BOX_INSERTS as readonly string[]).includes(p)
/** A printed piece's label: the owner's name for one of the seven, SELLER_BOX_INSERT_LABEL for an insert. */
const boxKitPrintedLabel = (p: BoxKitPrintedPiece): string => (isInsert(p) ? SELLER_BOX_INSERT_LABEL[p] : BOX_KIT_PIECE_LABEL[p])

/** The printed size each piece's code is minted for (qr-contract qrPlacementFit) — and drawn at. */
export const BOX_KIT_QR_SIDE_IN: Readonly<Record<BoxKitPrintedPiece, number>> = Object.freeze({
  seller_prep_booklet: 1.25, seller_discovery: 1.25, vip_pre_listing_experience_lid: 1.8, home_description_brochure: 1,
  prep_your_home_brochure: 1, just_listed_postcard: 1, just_listed_sign: 4, welcome_note: 1, agent_team_brochure: 1, property_showcase: 1.25,
})
/** The ONE QR slot of a mailed box piece. */
export const BOX_KIT_QR_SLOT = "mail_panel" as const
/** mint_context.variant of a piece's code: the piece and the appointment it was printed for (read back by readSellerPacketAccess). */
const boxKitQrVariant = (piece: BoxKitPrintedPiece, appointmentId: string) => `box_kit:${piece}:${appointmentId}`
/** ONE wording per missing home fact (inspected 2026-12-07: three pieces asked for the bedrooms three different ways, and the
 *  agent's evidence task listed the same gap three times). */
const BLANK_BEDS_BATHS = "the home's bedrooms and bathrooms"
const BLANK_LIVING_AREA = "the living area"

export interface BoxKitPieceContext {
  brand: ClientPdfBrand
  /** Each piece's tracked code (scan URL + the size it was minted for). A piece without its code is refused — never printed bare. */
  qr: Partial<Record<BoxKitPrintedPiece, { scanUrl: string; sideInches: number }>>
  createdAt?: Date | null
}
export type BoxKitPieceBuild =
  | { piece: BoxKitPrintedPiece; ok: true; input: PrintPieceInput; blanks: string[]; sources: string[] }
  | { piece: BoxKitPrintedPiece; ok: false; reason: string }

const TOLD_TITLE: Record<string, string> = {
  "intake:sale_goals": "What success looks like for you", "intake:preferred_timing": "Your timing", "intake:next_home_secured": "Your next home",
  "intake:home_strengths": "What you love about the home", "intake:biggest_worry": "Your biggest concern", "intake:access_hoa": "Access, pets and the association",
}
const STORY_TITLE = (id: string | undefined) => !id ? "Your home" : id === "record:summary" ? "From the property record" : id.startsWith("upgrade:") ? "An update you told us about" : id === "intake:roof_year" ? "The roof" : id === "intake:hvac_year" ? "Heating and air" : "Your home"
const cardsOf = (lines: KitLine[], title: (l: KitLine) => string) => lines.map((l) => ({ title: title(l), text: l.text }))
const sourceName = (s: string | null): string => (!s ? "source not recorded" : /rentcast/i.test(s) ? "RentCast public-record data" : /idx|mls/i.test(s) ? "the brokerage's IDX/MLS feed" : /batchdata/i.test(s) ? "BatchData public-record data" : s.replace(/_/g, " "))
/** A code path never reaches a person (159C's regional-default source names its file). */
const plain = (s: string) => s.replace(/\s*\([^()]*\blib\/[^()]*\)/g, "").replace(/\s*\blib\/[\w./-]+/g, "")
const monthOf = (iso: string | null) => (iso ? (dateLabel(`${iso.slice(0, 10)}T12:00:00Z`) ?? iso.slice(0, 10)).replace(/^(\w+) \d+, (\d{4})$/, "$1 $2") : "date not recorded")

/** One explanatory page from the shared copy (lib/design-studio/template-copy.ts): eyebrow, heading, one line, three cards. */
const sectionPage = (s: TemplateSection): PrintPiecePage => ({ eyebrow: s.eyebrow, heading: s.heading, subheading: s.sub, blocks: [{ kind: "cards", items: s.cards.map((c) => ({ title: c.title, text: c.text })) }] })
const sectionPages = (keys: readonly string[]): Record<string, PrintPiecePage> =>
  Object.fromEntries(keys.map((k) => SELLER_SECTIONS.find((s) => s.key === k)).filter((s): s is TemplateSection => !!s).map((s) => [s.key, sectionPage(s)]))

/**
 * THE AGENT AND TEAM PAGES — one source for the Agent and Team Brochure insert and the presentation's own pages (the "presentation
 * insert"). Every name, License # and contact is the tenant's brand kit; the roles are the work a sale needs, never a claimed
 * headcount or a promised result.
 */
function agentTeamPages(brand: ClientPdfBrand, agent: string): PrintPiecePage[] {
  const contact = [brand.licenseLine, brand.agentPhone, brand.agentEmail].filter(Boolean).join(" · ")
  const firm = brand.brokerageName && brand.brokerageName !== agent ? brand.brokerageName : null
  return [
    { eyebrow: "Meet your agent", heading: `${agent}, working for you`, subheading: AGENT_TEAM.meetSub, blocks: [{ kind: "cards", items: [
      { title: agent, text: contact || "Contact details are on the footer of every page." },
      ...(firm ? [{ title: firm, text: "The brokerage your agent works under. Its name is on every agreement you sign, and it supervises the work." }] : []),
      { ...AGENT_TEAM.decisions }, { ...AGENT_TEAM.tools },
    ] }] },
    { eyebrow: "The team behind your sale", heading: "Who does what", subheading: "The work a sale needs, and who you can ask about each part.", blocks: [
      { kind: "cards", items: AGENT_TEAM.roles.map((r) => ({ ...r })) },
      { kind: "checklist", items: [...AGENT_TEAM.promises] },
    ] },
  ]
}

/** What every composer reads from the one fact snapshot — computed the same way for the seven pieces and the inserts. */
function kitCommon(f: MeetingKitFacts, ctx: BoxKitPieceContext) {
  const brand = ctx.brand
  const c = kitContext(f, brand)
  const it = f.intake
  const p = f.property
  return {
    brand, c, it, p, agent: c.agent, appt: c.appt,
    fact: (id: string) => c.facts.find((x) => x.id === id) ?? null,
    address: String(f.presentation.property_address ?? "").trim() || null,
    seller: f.contactName && f.contactName.trim() ? f.contactName.trim() : null,
    said: (v: string | null | undefined) => (v && v.trim() && !sellerWordsWithheld(v) ? v.trim() : null),
    recSrc: p.sourceNote ? `${p.sourceNote.replace(/\s*\(cached\)/i, "")}${p.isEstimate ? " — an estimate, to verify" : ""}` : null,
    qrBlock: (piece: BoxKitPrintedPiece, caption: string): PrintBlock | null => { const q = ctx.qr[piece]; return q ? { kind: "qr", scanUrl: q.scanUrl, caption, sideInches: q.sideInches } : null },
    // Every piece of the box goes to the print vendor: 0.125 in bleed, art to the edge, words in the safe zone (artifact-pdf).
    base: { brand, disclaimers: [] as string[], createdAt: ctx.createdAt ?? null, bleed: true },
  }
}

/** The 159C estimate for the seller's target option: the one stored on the row, else the producer CALLED for that row. */
function sellerEstimates(f: MeetingKitFacts): Array<{ label: string; listPrice: number; est: ClosingCostEstimate }> {
  const rows = Array.isArray(f.presentation.net_sheet) ? (f.presentation.net_sheet as Array<Record<string, any>>) : []
  const asOf = String(f.presentation.built_at ?? f.presentation.created_at ?? "").slice(0, 10)
  const county = typeof f.presentation.property_data?.county === "string" ? String(f.presentation.property_data.county) : null
  const LABEL: Record<string, string> = { aggressive: "Competitive entry", target: "Market-aligned", stretch: "Premium positioning", low: "Lower", high: "Higher" }
  const out: Array<{ label: string; listPrice: number; est: ClosingCostEstimate }> = []
  rows.forEach((r, i) => {
    const price = Number(r.listPrice)
    if (!(price > 0)) return
    const stored = r.option?.estimate as ClosingCostEstimate | undefined
    const est = stored && Array.isArray(stored.lines) ? stored : /^\d{4}-\d{2}-\d{2}$/.test(asOf) ? estimateClosingCosts({ price, state: f.presentation.state ?? null, county, asOf, commission: { basis: "not_provided", label: "not on file", refusal: null } }) : null
    if (est) out.push({ label: LABEL[String(r.pricePoint)] ?? `Option ${i + 1}`, listPrice: price, est })
  })
  return out
}

/**
 * PURE — every printed piece (the seven, then the inserts: SELLER_BOX_KIT_PRINTED order), composed from ONE fact snapshot
 * (meeting-kit kitFactsOf over loadMeetingKitFacts) and the seller's own answers (seller-upgrades sellerChapterFacts), each with the
 * blanks it leaves for the seller to confirm and its sources.
 *
 * @proofSeam scripts/wave159-d-guard.ts and scripts/wave159-y2-guard.ts drive the PURE composer on fixture facts; the production caller is assembleSellerBoxKit in this file.
 */
export function sellerBoxKitPieceInputs(f: MeetingKitFacts, ctx: BoxKitPieceContext): BoxKitPieceBuild[] {
  const { brand, c, fact, address, seller, it, said, p, recSrc, qrBlock, base } = kitCommon(f, ctx)
  const ch = it ? sellerChapterFacts({ answers: it.answers as never, upgrades: it.upgrades as never, upgradesBasis: it.upgradesBasis }) : null
  const told = (key: string) => (it?.sources?.[key] ? `told by ${writtenSource(it.sources[key])}` : "told at booking")
  const answer = (key: string, v: string | null | undefined) => { const s = said(v); return s ? `“${s}” (${told(key)})` : null }
  const agent = c.agent
  const appt = c.appt
  const closed = f.cma.comps.filter((x) => (x.status ?? "closed") === "closed" && x.saleDate && x.source)
  const analysisDate = f.cma.report?.created_at ? dateLabel(String(f.cma.report.created_at)) : null
  const ests = sellerEstimates(f)
  const target = ests.find((e) => e.label === "Market-aligned") ?? ests[0] ?? null
  const next = nextStepLine(f, c.facts, agent)
  const priceNote = `Nothing in this box states a price for your home. Your home's value and your estimated proceeds are reviewed together at our meeting${appt ? ` on ${appt}` : ""}.`
  const statedNote = "Updates and answers are printed as you told us — they are not independently verified."
  const band = [agent, brand.agentName && brand.brokerageName !== agent ? brand.brokerageName : null].filter(Boolean).join("  |  ")
  const contactCards = [
    { title: agent, text: [brand.licenseLine, brand.agentPhone, brand.agentEmail].filter(Boolean).join(" · ") || "Contact details are on the footer of every page." },
    ...(brand.brokerageName && brand.brokerageName !== agent ? [{ title: brand.brokerageName, text: "Your agent's brokerage — the firm named on every agreement you sign." }] : []),
  ]
  const QR_CAPTION = "Scan to open your prep guide online — this booklet, your presentation videos with their words, and the questions to answer online."
  const out: BoxKitPieceBuild[] = []
  const refuse = (piece: BoxKitPiece, reason: string) => out.push({ piece, ok: false, reason })
  // The handbook's explanatory pages (template-copy SELLER_SECTIONS — the same words, and the same headings, the gallery prints),
  // plus the handbook's own first and last chapters (your goals; moving out and handing over).
  const edu = sectionPages(["seller_goals", ...PRESENTATION_SECTION_KEYS, "moving"])

  // ── 1 · Seller Prep Booklet (round QZ, owner 2026-12-15 — the seller handbook's order: what you told us → your goals → your home
  //        → your prep plan → how value is figured → the market → what selling costs → marketing → showings → offers → closing →
  //        what to bring → your resources and the QR to the digital kit). It is the SELLER's guide to getting ready, not the agent's
  //        presentation: no agent and team pages (the insert carries them), no page "filled in together" at the meeting, no figure
  //        of this seller's. ─────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const piece: BoxKitPiece = "seller_prep_booklet"
    const blanks: string[] = []
    const q = qrBlock(piece, QR_CAPTION)
    if (!q) refuse(piece, "the piece's tracked QR code could not be placed — a box piece is never printed without it")
    else {
      const toldCards = cardsOf(whatYouToldUsLines(c.facts, agent, appt), (l) => TOLD_TITLE[l.factIds[0] ?? ""] ?? "What we heard")
      if (!fact("intake:sale_goals")) blanks.push("what would make this sale a success for the seller")
      if (!fact("intake:preferred_timing")) blanks.push("the seller's preferred timing")
      const storyCards = [
        ...cardsOf(homeStoryLines(c.facts), (l) => STORY_TITLE(l.factIds[0])),
        ...(answer("home_story", ch?.story) ? [{ title: "The home's story, in your words", text: answer("home_story", ch?.story)! }] : []),
        ...(answer("unusual_features", ch?.features) ? [{ title: "What a buyer would not expect", text: answer("unusual_features", ch?.features)! }] : []),
      ]
      const pause = [
        ...(answer("likely_objections", ch?.objections) ? [{ title: "What may give a buyer pause", text: answer("likely_objections", ch?.objections)! }] : []),
        ...(answer("repairs_needed", typeof it?.answers?.repairs_needed?.value === "string" ? String(it.answers.repairs_needed.value) : null) ? [{ title: "Repairs you mentioned", text: answer("repairs_needed", String(it!.answers!.repairs_needed!.value))! }] : []),
        ...(answer("buyer_constraints", ch?.constraints) ? [{ title: "Terms to work around", text: answer("buyer_constraints", ch?.constraints)! }] : []),
      ]
      const market: PrintBlock[] = closed.length
        ? [{ kind: "table", header: ["Comparable home", "Sold", "Days on market", "Source"], rows: closed.slice(0, 8).map((x) => [x.address, monthOf(x.saleDate), x.daysOnMarket != null ? `${x.daysOnMarket}` : "not recorded", sourceName(x.source)]),
            note: `From the comparative market analysis${analysisDate ? ` dated ${analysisDate}` : ""}. Sale prices and what they mean for your home are reviewed together at our meeting.` },
          { kind: "cards", items: [fact("cma:dom") ? { title: "Typical time on the market", text: `${fact("cma:dom")!.value} — ${fact("cma:dom")!.sourceLabel}.` } : null, fact("cma:active") ? { title: "Competing listings", text: `${fact("cma:active")!.value} — ${fact("cma:active")!.sourceLabel}.` } : null].filter((x): x is { title: string; text: string } => !!x) }]
        : [{ kind: "fields", items: [{ label: "Comparable sales near you", value: null }, { label: "Competing listings", value: null }] }]
      if (!closed.length) blanks.push("comparable sales (no market analysis is on file yet)")
      const financial: PrintBlock[] = []
      if (target) {
        const panel = estimatePanelRows(target.est, "seller")
        financial.push({ kind: "table", header: ["Closing cost", "Usually paid by", "How it is figured", "Source"], rows: panel.rows.map((r) => [r.label, r.paidBy, plain(r.basis), r.source === "—" ? "—" : plain(r.source)]),
          note: `${panel.phaseText}. ${panel.windowText}. ${plain(panel.disclaimer)}` })
        // The net sheet as a CONCEPT (directive §9: the box explains the net sheet and the cost categories; the figures are the
        // agent's private meeting material). No mode prints a net range here.
        financial.push({ kind: "paragraphs", items: [`Your estimated net range for each pricing option is worked out from these lines and reviewed together at our meeting${appt ? ` on ${appt}` : ""}.`] })
      } else { financial.push({ kind: "fields", items: [{ label: "Closing-cost estimate", value: null }] }); blanks.push("the closing-cost estimate (no net sheet is stored yet)") }
      const netMissing = fact("net:missing")
      if (netMissing) financial.push({ kind: "cards", items: [{ title: "Still needed for your estimate", text: `${netMissing.value} — ${netMissing.sourceLabel}.` }] })
      const prep = prepPlanLines(f, c.facts, agent)
      const channels = c.facts.filter((x) => x.id.startsWith("channel:"))
      const showing = [
        ...(answer("showing_preference", ch?.showing) ? [{ title: "How you want buyers to see the home", text: answer("showing_preference", ch?.showing)! }] : []),
        ...(fact("intake:access_hoa") ? [{ title: "Access, pets and the association", text: `“${fact("intake:access_hoa")!.value}” (${fact("intake:access_hoa")!.sourceLabel})` }] : []),
      ]
      if (!showing.length) blanks.push("showing access and notice the seller needs")
      const bring = [
        ...(fact("intake:roof_year") ? [] : ["The roof's age, or the receipt for the last roof"]),
        ...((it?.upgrades ?? []).some((u) => !u.source) ? ["Receipts or photos for the updates you told us about"] : []),
        ...(fact("intake:access_hoa") && /hoa|association/i.test(fact("intake:access_hoa")!.value) ? ["The association's rules, dues statement and contact"] : []),
        ...(netMissing ? [`For your estimate: ${netMissing.value}`] : []),
        // The 159C estimate's own gap: a payoff it could not give (no lender statement on file) is the one line only the seller
        // can bring — asked for by name, never estimated.
        ...(target && target.est.lines.some((l) => l.key === "mortgagePayoff" && !l.seller) && !/payoff|mortgage/i.test(netMissing?.value ?? "") ? ["Your latest mortgage statement — the payoff is the one line of your closing-cost estimate only your lender can give"] : []),
        "Any questions you want answered before you decide",
      ]
      // THE RESOURCES PAGE (directive §9: "resources … and a QR to the authorized digital version"). What the code opens, said
      // plainly: the same guide online, the presentation videos (the explainer cut from the agent's approved deck — the videos,
      // never the deck itself), the questions still open, and who to call. Every line is a door that exists, never a promise.
      const resources = [
        { title: "This guide, online", text: "The same booklet on your phone or computer, kept current if anything you told us changes." },
        { title: "Your presentation videos", text: `Short videos, each with its words written out, arrive before our meeting${appt ? ` on ${appt}` : ""}; the whole presentation can be watched in one sitting from the same page.` },
        { title: "Questions still open", text: "Answer the Seller Discovery questions online instead of on paper — your answers update your plan." },
        ...contactCards.slice(0, 1).map((x) => ({ title: `Your agent: ${x.title}`, text: x.text })),
      ]
      const pages: PrintPiecePage[] = [
        { eyebrow: "Welcome", heading: "What you told us", subheading: "This guide starts from your answers — each one is printed with who gave it and when.", blocks: [{ kind: "cards", items: toldCards }] },
        edu.seller_goals, edu.approach,
        { eyebrow: "Discovery", heading: "Your home's story", subheading: storyCards.length ? "The record and what you told us, side by side." : "We have not heard your home's story yet.", blocks: storyCards.length ? [{ kind: "cards", items: storyCards }] : [{ kind: "fields", items: [{ label: "What makes the home yours", value: null }, { label: "Updates since you bought it", value: null }] }] },
        ...(pause.length ? [{ eyebrow: "Discovery", heading: "What we will prepare for", subheading: "Raised early, so a buyer's question has an answer before it is asked.", blocks: [{ kind: "cards" as const, items: pause }] }] : []),
        { eyebrow: "Preparation", heading: "Your prep plan", subheading: "Each step rests on something you told us — nothing generic.", blocks: prep.length ? [{ kind: "checklist", items: prep.map((l) => l.text) }] : [{ kind: "fields", items: [{ label: "What to prepare before photos", value: null }] }] },
        edu.photo_ready, edu.repairs, edu.staging,
        edu.value_vs_appraisal, edu.cma_method, edu.pricing_strategies,
        { eyebrow: "Pricing", heading: "The market around your home", subheading: "Recorded sales and competing listings — the evidence the price conversation starts from.", blocks: market },
        { eyebrow: "Financial", heading: "What selling costs, line by line", subheading: "Your state and county's closing costs, from the closing-cost estimate.", blocks: financial },
        edu.proceeds, edu.compensation,
        edu.launch_plan, edu.storytelling,
        { eyebrow: "Marketing", heading: "Where buyers will find your home", subheading: "Only channels connected to your agent's account are named.", blocks: [channels.length ? { kind: "cards", items: channels.map((x) => ({ title: x.value, text: x.sourceLabel })) } : { kind: "fields", items: [{ label: "Marketing channels", value: null }] }] },
        edu.reach, edu.communication,
        { eyebrow: "Showings", heading: "Showings on your terms", subheading: "Access, notice and privacy, set once and kept.", blocks: showing.length ? [{ kind: "cards", items: showing }] : [{ kind: "fields", items: [{ label: "Notice you need before a showing", value: null }, { label: "Pets and access", value: null }] }] },
        edu.showing_safety, edu.offers, edu.under_contract, edu.local_rules, edu.moving,
        { eyebrow: "Before we meet", heading: "What to bring to our meeting", subheading: appt ? `Our meeting: ${appt}.` : "We will confirm the meeting time with you.", blocks: [{ kind: "checklist", items: bring }] },
        { eyebrow: "Resources", heading: "Your resources", subheading: next ? next.text : "Scan the code to open your guide online and tell us anything we have missed.", blocks: [{ kind: "cards", items: resources }, q] },
      ].filter((x): x is PrintPiecePage => !!x)
      out.push({ piece, ok: true, blanks, sources: ["The seller's own answers (seller intake), each with who gave it and when", ...(recSrc ? [`Property record: ${recSrc}`] : []), ...(closed.length ? ["The comparative market analysis's recorded sales"] : []), ...(target ? ["The closing-cost estimate (state, county and city rules)"] : [])],
        input: { ...base, title: `Seller Prep Booklet — ${address ?? "your home"}`, size: "letter", layout: "pages", flow: "sections", disclaimers: [priceNote, statedNote],
          cover: { title: "Seller Prep Booklet", subtitle: address ? `Getting ${address} ready to sell` : "Getting your home ready to sell", preparedFor: seller, address, band }, pages } })
    }
  }

  // ── 2 · Seller Discovery (ref-seller-discovery.pdf: one topic a page, six questions each) — answers PREFILLED, the rest blank ──
  {
    const piece: BoxKitPiece = "seller_discovery"
    const q = qrBlock(piece, "Scan to answer online instead — your answers update your plan.")
    if (!q) refuse(piece, "the piece's tracked QR code could not be placed — a box piece is never printed without it")
    else {
      const blanks: string[] = []
      const a = it?.answers ?? {}
      const val = (key: string) => { const v = a[key]?.value; return typeof v === "string" ? answer(key, v) : typeof v === "number" ? `${v} (${told(key)})` : null }
      const field = (label: string, v: string | null, ask?: string) => { if (!v && ask) blanks.push(ask); return { label, value: v } }
      const rec = (n: number | null, unit: string) => (n != null && recSrc ? `${n.toLocaleString("en-US")} ${unit} (${recSrc})` : null)
      const pages: PrintPiecePage[] = [
        { eyebrow: "Seller discovery", heading: "Contact and property", subheading: "Correct anything we have wrong.", blocks: [{ kind: "fields", items: [field("Seller name(s)", seller), field("Property address", address), field("Preferred way to reach you", null), field("Best times to reach you", null), field("Other decision-makers", null)] }] },
        { eyebrow: "Seller discovery", heading: "Your move", subheading: "Timing shapes every other choice.", blocks: [{ kind: "fields", items: [field("Preferred timing", fact("intake:preferred_timing") ? `${fact("intake:preferred_timing")!.value} (${fact("intake:preferred_timing")!.sourceLabel})` : null, "the seller's preferred timing"), field("Is your next home lined up?", fact("intake:next_home_secured") ? `${fact("intake:next_home_secured")!.value} (${fact("intake:next_home_secured")!.sourceLabel})` : null), field("Terms to work around", val("buyer_constraints")), field("Preferred closing date", null)] }] },
        { eyebrow: "Seller discovery", heading: "Your priorities", subheading: "What would make this a successful sale?", blocks: [{ kind: "fields", items: [field("Ideal outcome", val("sale_goals"), "what would make this sale a success for the seller"), field("Biggest concern", val("biggest_worry")), field("Target net proceeds (if known)", null)] }] },
        { eyebrow: "Seller discovery", heading: "Property basics", subheading: "From the public record — tell us what it gets wrong.", blocks: [{ kind: "fields", items: [field("Bedrooms", rec(p.beds, "bedrooms"), BLANK_BEDS_BATHS), field("Bathrooms", rec(p.baths, "bathrooms")), field("Living area", rec(p.sqft, "sq ft"), BLANK_LIVING_AREA), field("Year built", p.yearBuilt != null && recSrc ? `${p.yearBuilt} (${recSrc})` : null)] }] },
        { eyebrow: "Seller discovery", heading: "Updates and systems", subheading: "Years and records, where you have them.", blocks: [{ kind: "fields", items: [field("Updates since you bought the home", (it?.upgrades ?? []).length ? (it!.upgrades.map((u) => u.description).filter((d) => !sellerWordsWithheld(d)).join("; ") + ` (${told("upgrades")})`) : it?.upgradesBasis === "no_upgrades" ? `None since buying (${told("upgrades")})` : null, "updates since the seller bought the home"), field("Roof — about what year", val("roof_year"), "the roof's age"), field("Heating and air — about what year", val("hvac_year")), field("Windows — about what year", val("windows_year"))] }] },
        // The owner's discovery workbook asks one topic a page; these write-in pages follow its order (interior, exterior, systems,
        // ownership, insurance, money, what stays, marketing, notes). A write-in is the seller's to fill — not an agent blank.
        { eyebrow: "Seller discovery", heading: "Inside the home", subheading: "The rooms a buyer will ask about first.", blocks: [{ kind: "fields", items: [field("Kitchen: updates and appliances", null), field("Primary bedroom and bath", null), field("Other bedrooms and bathrooms", null), field("Flooring and finishes", null), field("Rooms that work as an office or bonus space", null)] }] },
        { eyebrow: "Seller discovery", heading: "Outside and the lot", subheading: "What a buyer sees from the street and the back door.", blocks: [{ kind: "fields", items: [field("Lot, landscaping and fencing", null), field("Porch, deck, patio or pool", null), field("Garage, parking and storage", null), field("Drainage or standing water after rain", null)] }] },
        { eyebrow: "Seller discovery", heading: "Condition", subheading: "This does not replace the disclosures the law requires.", blocks: [{ kind: "fields", items: [field("Repairs you know are needed", val("repairs_needed")), field("What may give a buyer pause", val("likely_objections")), field("Past leaks or water damage", null)] }] },
        { eyebrow: "Seller discovery", heading: "Ownership and association", subheading: "Who signs, and who else must approve.", blocks: [{ kind: "fields", items: [field("Everyone named on the deed", null), field("Association name and contact", null), field("Does the association approve a sale?", null), field("Leases, liens or equipment contracts (such as solar)", null)] }] },
        { eyebrow: "Seller discovery", heading: "Insurance and risk", subheading: "Questions a buyer's insurer is likely to ask.", blocks: [{ kind: "fields", items: [field("Flood zone, if you know it", null), field("Storm or wind protection", null), field("Insurance claims in the last five years", null)] }] },
        { eyebrow: "Seller discovery", heading: "Your financial picture", subheading: "Estimates only. Please do not write account numbers here.", blocks: [{ kind: "fields", items: [field("Lender for each loan on the home", null), field("A second loan or credit line on the home", null), field("Costs you want the sale to cover", null), field("Credits or repairs you would consider offering", null)] }] },
        { eyebrow: "Seller discovery", heading: "What stays and what goes", subheading: "Settled now, so it never surprises a buyer later.", blocks: [{ kind: "fields", items: [field("Appliances that stay", null), field("Fixtures or furniture you plan to take", null), field("Items you would include if asked", null)] }] },
        { eyebrow: "Seller discovery", heading: "Showings and marketing", subheading: "How buyers see the home is your call.", blocks: [{ kind: "fields", items: [field("How you want buyers to see it", val("showing_preference"), "showing preferences"), field("Access, pets or the association", val("access_hoa")), field("What you love most about the home", val("home_strengths")), field("What a buyer would not expect", val("unusual_features")), field("Rooms or items to keep out of photos", null), field("Open houses: yes, no or ask me first", null)] }] },
        { eyebrow: "Seller discovery", heading: "Notes for our meeting", subheading: "Anything else you want to cover.", blocks: [{ kind: "fields", items: [field("Questions for our meeting", null), field("Notes", null)] }] },
        { eyebrow: "Seller discovery", heading: "Questions still open", subheading: "Answer here, or online with the code below.", blocks: [{ kind: "fields", items: (it?.questions ?? []).slice(0, 6).map((x) => ({ label: x.ask, value: null })) }, q] },
      ]
      out.push({ piece, ok: true, blanks, sources: ["The seller's own answers (seller intake)", ...(recSrc ? [`Property record: ${recSrc}`] : [])],
        input: { ...base, title: `Seller Discovery — ${address ?? "your home"}`, size: "letter", layout: "pages", disclaimers: [statedNote, "Do not use this questionnaire in place of the disclosures your state requires."],
          cover: { title: "Seller Discovery", subtitle: "What we know, and what we still need to hear from you", preparedFor: seller, address, band }, pages } })
    }
  }

  // ── 3 · VIP Pre-Listing Experience — the box lid (ref-box-lid…pdf: mark, a line, the programme name, prepared for, the agent) ──
  {
    const piece: BoxKitPiece = "vip_pre_listing_experience_lid"
    const q = qrBlock(piece, "Scan to open your plan — the same plan as this box.")
    if (!q) refuse(piece, "the piece's tracked QR code could not be placed — a box piece is never printed without it")
    else out.push({ piece, ok: true, blanks: [], sources: ["The appointment and the seller's record"], input: { ...base, title: `VIP Pre-Listing Experience — ${address ?? "your home"}`, size: "box_lid_12x9", layout: "faces", disclaimers: [],
      pages: [{ mark: true, eyebrow: "VIP Pre-Listing Experience", heading: address ? `A plan made for ${address}` : "A plan made for your home", subheading: [seller ? `Prepared for ${seller}` : null, appt ? `Our meeting: ${appt}` : null].filter(Boolean).join(" · ") || null,
        blocks: [{ kind: "paragraphs", items: ["Inside: a welcome note, your Seller Prep Booklet, your Seller Discovery questions, an introduction to your agent and team, a Home Description Brochure, a property showcase preview, your Prep Your Home to Sell guide, and previews of your Just Listed postcard and sign."] }, q] }] } })
  }

  // ── 4 · Home Description Brochure (ref-home-description-booklet.pdf: cover → welcome → highlights → interior → outdoor → notes → back) ──
  {
    const piece: BoxKitPiece = "home_description_brochure"
    const q = qrBlock(piece, "Scan for the plan behind this home.")
    if (!q) refuse(piece, "the piece's tracked QR code could not be placed — a box piece is never printed without it")
    else {
      const blanks: string[] = []
      const hl = (label: string, v: string | null, ask?: string) => { if (!v && ask) blanks.push(ask); return { label, value: v ?? "To confirm together" } }
      const upg = (it?.upgrades ?? []).map((u) => u.description).filter((d) => !sellerWordsWithheld(d))
      const pages: PrintPiecePage[] = [
        { heading: "Welcome home", subheading: "The home, as the people who live there describe it.", blocks: [{ kind: "cards", items: [
          ...(answer("home_story", ch?.story) ? [{ title: "Its story", text: answer("home_story", ch?.story)! }] : []),
          ...(fact("intake:home_strengths") ? [{ title: "What the owners love most", text: `“${fact("intake:home_strengths")!.value}” (${fact("intake:home_strengths")!.sourceLabel})` }] : []),
        ].concat(!ch?.story && !fact("intake:home_strengths") ? [{ title: "Its story", text: "To confirm together — the owners have not told us yet." }] : []) }] },
        { heading: "Property highlights", subheading: recSrc ? `From the property record (${recSrc}).` : "The record is confirmed with the owners first.", blocks: [{ kind: "facts", items: [
          { label: "Offered at", value: "Set together with the owners at our meeting" },
          hl("Bedrooms / bathrooms", p.beds != null || p.baths != null ? [p.beds != null ? `${p.beds} bedrooms` : null, p.baths != null ? `${p.baths} bathrooms` : null].filter(Boolean).join(" / ") : null, BLANK_BEDS_BATHS),
          hl("Living area", p.sqft != null ? `${Math.round(p.sqft).toLocaleString("en-US")} sq ft` : null, BLANK_LIVING_AREA),
          hl("Year built", p.yearBuilt != null ? String(p.yearBuilt) : null),
          hl("Major updates", upg.length ? `${upg.slice(0, 4).join("; ")} (owner-stated)` : it?.upgradesBasis === "no_upgrades" ? "None since the owners bought it" : null, "updates since the seller bought the home"),
        ] }] },
        { heading: "Features to notice", subheading: "What a buyer would not expect from the listing photos.", blocks: [{ kind: "cards", items: [
          answer("unusual_features", ch?.features) ? { title: "Beyond the photos", text: answer("unusual_features", ch?.features)! } : { title: "Beyond the photos", text: "To confirm together." },
          ...(fact("intake:roof_year") ? [{ title: "Roof", text: `Put on about ${fact("intake:roof_year")!.value} (${fact("intake:roof_year")!.sourceLabel}).` }] : []),
          ...(fact("intake:hvac_year") ? [{ title: "Heating and air", text: `Installed about ${fact("intake:hvac_year")!.value} (${fact("intake:hvac_year")!.sourceLabel}).` }] : []),
        ] }] },
        // The owner's booklet walks the inside, then the outside (its pages 4 and 5). Write-ins until the owners describe them —
        // never filled from a guess.
        { heading: "Inside the home", subheading: "Room by room, as the owners describe it.", blocks: [{ kind: "fields", items: [{ label: "Kitchen and dining", value: null }, { label: "Primary bedroom and bath", value: null }, { label: "Other bedrooms and bathrooms", value: null }, { label: "Flooring and recent updates", value: null }] }] },
        { heading: "Outdoor living", subheading: "The lot and everything beyond the back door.", blocks: [{ kind: "fields", items: [{ label: "Lot and landscaping", value: null }, { label: "Porch, patio or pool", value: null }, { label: "Parking and storage", value: null }, { label: "Other improvements", value: null }] }] },
        { heading: "Photography", subheading: "Real photographs of this home are taken after the owners approve the plan.", blocks: [{ kind: "paragraphs", items: ["No stock or sample photo stands in for this home. The photo pages of this brochure are printed once the listing photographs are approved."] }] },
        { heading: "Your notes", subheading: "For your walk-through.", blocks: [{ kind: "fields", items: [{ label: "Favorite features", value: null }, { label: "Questions about the property", value: null }, { label: "Information to request", value: null }] }] },
        { heading: agent, subheading: brand.brokerageName && brand.brokerageName !== agent ? brand.brokerageName : null, blocks: [{ kind: "cards", items: contactCards.slice(0, 1) }, q] },
      ]
      out.push({ piece, ok: true, blanks, sources: [...(recSrc ? [`Property record: ${recSrc}`] : []), "The owners' own answers (seller intake)"],
        input: { ...base, title: `Home Description Brochure — ${address ?? "your home"}`, size: "half_letter", layout: "pages", disclaimers: [statedNote, "A draft for the owners' review — not an advertisement until they approve it."],
          cover: { title: "Home Description", subtitle: address ? `A closer look at ${address}` : "A closer look at the home", preparedFor: seller ? `Draft for ${seller}'s review` : "Draft for the owners' review", address: null, band: `Presented by ${agent}` }, pages } })
    }
  }

  // ── 5 · Prep Your Home to Sell Brochure (trifold-reference.webp: outside — checklist · welcome + contact · cover; inside — three
  //        panels). The checklist is THIS seller's prep plan, not a stock list. ─────────────────────────────────────────────
  {
    const piece: BoxKitPiece = "prep_your_home_brochure"
    const q = qrBlock(piece, "Scan for your full plan.")
    if (!q) refuse(piece, "the piece's tracked QR code could not be placed — a box piece is never printed without it")
    else {
      const prep = prepPlanLines(f, c.facts, agent).map((l) => l.text)
      const short = (t: string, n = 150) => (t.length > n ? `${t.slice(0, n - 1).replace(/\s+\S*$/, "")}…` : t)
      const blanks = prep.length ? [] : ["what to prepare before photos"]
      const panels: PrintPiecePage[] = [
        { eyebrow: "Before we list", heading: "Your checklist", subheading: "Built from your answers.", blocks: [prep.length ? { kind: "checklist", items: prep.slice(0, 5) } : { kind: "fields", items: [{ label: "What to prepare before photos", value: null }] }] },
        { eyebrow: "Your agent", heading: agent, subheading: brand.brokerageName && brand.brokerageName !== agent ? brand.brokerageName : null, blocks: [{ kind: "paragraphs", items: [appt ? `We meet on ${appt}. Bring this guide — we will go through it together.` : "Bring this guide to our meeting — we will go through it together."] }, q] },
        { mark: true, eyebrow: "Prep your home to sell", heading: "Prepare your home to sell", subheading: address ? `A step-by-step plan for ${address}` : "A step-by-step plan for your home", blocks: [] },
        { eyebrow: "What you told us", heading: "Start from the home you love", blocks: [{ kind: "cards", items: [
          fact("intake:home_strengths") ? { title: "Show it first", text: short(`“${fact("intake:home_strengths")!.value}”`, 120) } : { title: "Show it first", text: "To confirm together." },
          fact("intake:biggest_worry") ? { title: "Your concern, planned for", text: short(`“${fact("intake:biggest_worry")!.value}”`, 120) } : { title: "Your concern", text: "To confirm together." },
        ] }] },
        // The reference tri-fold's checklist panel: the six steps every home needs (template-copy PREP_STEPS — the same words the
        // gallery's tri-fold prints). Cards, not a checklist: the checklist above is THIS seller's plan, and stays whole.
        { eyebrow: "Before photos", heading: "Six steps every home needs", blocks: [{ kind: "cards", items: PREP_STEPS.map((x) => ({ title: x.title, text: x.text })) }] },
        { eyebrow: "Records and showings", heading: "Repairs, records, showings", blocks: [{ kind: "cards", items: [
          { title: "Roof", text: fact("intake:roof_year") ? `About ${fact("intake:roof_year")!.value} — keep the receipt handy.` : "Year to confirm together." },
          { title: "Heating and air", text: fact("intake:hvac_year") ? `About ${fact("intake:hvac_year")!.value}.` : "Year to confirm together." },
          { title: "Updates", text: (it?.upgrades ?? []).length ? short(`${it!.upgrades.length} update${it!.upgrades.length === 1 ? "" : "s"} on file — receipts and photos help buyers trust them.`) : "To confirm together." },
          answer("showing_preference", ch?.showing) ? { title: "Your showing terms", text: short(answer("showing_preference", ch?.showing)!, 110) } : { title: "Your showing terms", text: "To confirm together." },
        ] }] },
      ]
      out.push({ piece, ok: true, blanks, sources: ["The seller's own answers (seller intake) and the prep plan built from them"],
        input: { ...base, title: `Prep Your Home to Sell — ${address ?? "your home"}`, size: "trifold_letter", layout: "panels", disclaimers: [statedNote], pages: panels } })
    }
  }

  // ── 6 · Just Listed Postcard (no owner example — an original design in the same family). A PREVIEW until the home is listed. ──
  // ── 7 · Just Listed Sign (no owner example — original). A PREVIEW until the seller approves signage. ────────────────────────
  {
    const highlights = [p.beds != null ? `${p.beds} bedrooms` : null, p.baths != null ? `${p.baths} bathrooms` : null, p.sqft != null ? `${Math.round(p.sqft).toLocaleString("en-US")} sq ft` : null].filter(Boolean).join(" · ")
    // A mailer reaches strangers: it quotes what the owners love about the HOME, never their family story (inspected 2026-12-07:
    // "My late husband built the bookshelves…" printed on a postcard preview; a household's story can also signal familial
    // status, which fair-housing advertising leaves out). The story stays in the seller's own pieces.
    const story = said(fact("intake:home_strengths")?.value ?? null)
    const preview = "Preview for the seller — not yet listed"
    const pc: BoxKitPiece = "just_listed_postcard"
    const qp = qrBlock(pc, "Scan for the plan behind this card.")
    if (!qp) refuse(pc, "the piece's tracked QR code could not be placed — a box piece is never printed without it")
    else out.push({ piece: pc, ok: true, blanks: [...(p.beds == null && p.baths == null ? [BLANK_BEDS_BATHS] : []), ...(p.sqft == null ? [BLANK_LIVING_AREA] : [])], sources: [...(recSrc ? [`Property record: ${recSrc}`] : []), "The seller's own answers"],
      input: { ...base, title: `Just Listed Postcard (preview) — ${address ?? "your home"}`, size: "postcard_6x9", layout: "faces", banner: preview, disclaimers: ["Mailed only after the home is listed and the seller approves this card."],
        pages: [
          { mark: true, eyebrow: "Just listed", heading: address ?? "Your home", subheading: highlights || "Details to confirm together", blocks: story ? [{ kind: "paragraphs", items: [`“${story.length > 160 ? `${story.slice(0, 159).replace(/\s+\S*$/, "")}…` : story}”`] }] : [] },
          { eyebrow: "Presented by", heading: agent, subheading: [brand.agentPhone, brand.agentEmail].filter(Boolean).join(" · ") || null, blocks: [{ kind: "paragraphs", items: ["Curious what a new listing nearby means for your own home? Ask for a conversation. There is no obligation."] }, qp] },
        ] } })
    const sg: BoxKitPiece = "just_listed_sign"
    const qs = qrBlock(sg, "Scan for details")
    if (!qs) refuse(sg, "the piece's tracked QR code could not be placed — a box piece is never printed without it")
    else out.push({ piece: sg, ok: true, blanks: brand.agentPhone ? [] : ["the agent's phone number for the sign (brand kit)"], sources: ["The tenant's brand kit"],
      input: { ...base, title: `Just Listed Sign (preview) — ${address ?? "your home"}`, size: "sign_24x18", layout: "faces", banner: preview, disclaimers: ["Placed only where permitted and with the seller's approval."],
        pages: [{ mark: true, eyebrow: "Just listed", heading: agent, subheading: brand.agentPhone ?? "Phone to confirm in the brand kit", blocks: [qs] }] } })
  }
  // The whole printed set, in SELLER_BOX_KIT_PRINTED order: the owner's seven, then the inserts (one composer door, one snapshot).
  return [...BOX_KIT_PIECES.map((piece) => out.find((x) => x.piece === piece)!).filter(Boolean), ...insertPieceInputs(f, ctx)]
}

/**
 * PURE — the three INSERTS (lane Y2, owner 2026-12-09 point 3), composed from the same fact snapshot and brand as the seven pieces
 * and returned by sellerBoxKitPieceInputs after them (module-private: the one door is sellerBoxKitPieceInputs).
 * Each is letter size and carries its own QR to the same versioned packet; a missing code refuses the insert, never prints it bare.
 * Advance material like the rest of the box: no price, no estimate figure, and a mailer-style rule for the showcase — it quotes
 * the HOME's strengths, never the household's story.
 */
function insertPieceInputs(f: MeetingKitFacts, ctx: BoxKitPieceContext): BoxKitPieceBuild[] {
  const { brand, agent, appt, fact, address, seller, it, said, p, recSrc, qrBlock, base } = kitCommon(f, ctx)
  const out: BoxKitPieceBuild[] = []
  const refuse = (piece: SellerBoxInsert) => out.push({ piece, ok: false, reason: "the piece's tracked QR code could not be placed — a box piece is never printed without it" })
  const contact = [brand.licenseLine, brand.agentPhone, brand.agentEmail].filter(Boolean).join(" · ") || "Contact details are on the footer of every page."
  const firstName = (brand.agentName ?? "").trim().split(/\s+/)[0] || agent
  const band = [agent, brand.agentName && brand.brokerageName !== agent ? brand.brokerageName : null].filter(Boolean).join("  |  ")

  // ── Welcome Note (ref welcome note: WELCOME · a note from the agent · thanks · three paragraphs · sign-off) ──────────────────
  {
    const q = qrBlock("welcome_note", "Scan to open your plan online — the same plan as this box.")
    if (!q) refuse("welcome_note")
    else out.push({ piece: "welcome_note", ok: true, blanks: [], sources: ["The appointment, the seller's record and the tenant's brand kit"],
      input: { ...base, title: `Welcome Note — ${address ?? "your home"}`, size: "letter", layout: "pages", disclaimers: [],
        pages: [{ eyebrow: "Welcome", heading: `A note from ${firstName}`, subheading: seller ? `For ${seller}` : address ? `For the owners of ${address}` : null, blocks: [
          { kind: "paragraphs", items: [
            `Thank you for asking me to help you plan the sale of ${address ?? "your home"}. Selling a home is a personal decision, and everything in this box starts from what you have told me so far.`,
            "Inside you will find your Seller Prep Booklet, the Seller Discovery questions, an introduction to who will work with you, a draft description of the home, a preview of how it could be presented, and a guide to preparing it. Read them when it suits you, and answer the discovery questions only as far as you are comfortable.",
            `When we meet${appt ? ` on ${appt}` : ""}, we will go through your timing, the home itself, how buyers will find it and what selling could mean for you financially. Nothing is decided until you decide it.`,
            "With thanks,",
          ] },
          { kind: "cards", items: [{ title: agent, text: contact }] },
          q,
        ] }] } })
  }

  // ── Agent and Team Brochure (the box insert — the box's one introduction to who works on the sale) ────────────────────────────────────
  {
    const q = qrBlock("agent_team_brochure", "Scan to see your plan and reach your agent.")
    if (!q) refuse("agent_team_brochure")
    else {
      const pages = agentTeamPages(brand, agent)
      pages[pages.length - 1] = { ...pages[pages.length - 1], blocks: [...pages[pages.length - 1].blocks, q] }
      out.push({ piece: "agent_team_brochure", ok: true, blanks: [], sources: ["The tenant's brand kit (names, License #, contact)"],
        input: { ...base, title: `Meet Your Agent and Team — ${address ?? "your home"}`, size: "letter", layout: "pages", disclaimers: [],
          cover: { title: "Meet Your Agent and Team", subtitle: "Who will work on your sale, and how", preparedFor: seller, address, band }, pages } })
    }
  }

  // ── Property Showcase (ref property showcase: eyebrow · address · facts · three highlights · description · agent) — a PREVIEW ──
  {
    const q = qrBlock("property_showcase", "Scan for the plan behind this home.")
    if (!q) refuse("property_showcase")
    else {
      const blanks: string[] = []
      const bb = p.beds != null || p.baths != null ? [p.beds != null ? `${p.beds} bedrooms` : null, p.baths != null ? `${p.baths} bathrooms` : null].filter(Boolean).join(" / ") : null
      if (!bb) blanks.push(BLANK_BEDS_BATHS)
      if (p.sqft == null) blanks.push(BLANK_LIVING_AREA)
      // The home's strengths only (the postcard's rule): a household's story can signal familial status, so it stays in the
      // seller's own pieces.
      const strength = said(fact("intake:home_strengths")?.value ?? null)
      const upg = (it?.upgrades ?? []).map((u) => u.description).filter((d) => !sellerWordsWithheld(d))
      const recordLine = [p.beds != null ? `${p.beds} bedrooms` : null, p.baths != null ? `${p.baths} bathrooms` : null, p.sqft != null ? `${Math.round(p.sqft).toLocaleString("en-US")} sq ft` : null, p.yearBuilt != null ? `built in ${p.yearBuilt}` : null].filter(Boolean).join(", ")
      const highlights = [
        recordLine && recSrc ? { title: "From the property record", text: `${recordLine} (${recSrc}).` } : null,
        strength ? { title: "What the owners love", text: `“${strength}” (owner-stated)` } : null,
        upg.length ? { title: "Updates", text: `${upg.slice(0, 3).join("; ")} (owner-stated; receipts to confirm).` } : null,
      ].filter((x): x is { title: string; text: string } => !!x)
      if (!highlights.length) highlights.push({ title: "Highlights", text: "To confirm together. Three highlights are chosen with the owners, each with its source." })
      out.push({ piece: "property_showcase", ok: true, blanks, sources: [...(recSrc ? [`Property record: ${recSrc}`] : []), "The owners' own answers (seller intake)"],
        input: { ...base, title: `Property Showcase (preview) — ${address ?? "your home"}`, size: "letter", layout: "pages", banner: "Preview for the seller — not yet listed",
          disclaimers: ["A preview for the owners' review. It is not an advertisement until they approve it.", "Facts are from the property record and the owners. Buyers should verify them."],
          pages: [{ eyebrow: "Property showcase", heading: address ?? "Your home", subheading: "A preview of how your home could be presented, for your review.", blocks: [
            { kind: "facts", items: [
              { label: "Offered at", value: "Set together with the owners at our meeting" },
              { label: "Bedrooms / bathrooms", value: bb ?? "To confirm together" },
              { label: "Living area", value: p.sqft != null ? `${Math.round(p.sqft).toLocaleString("en-US")} sq ft` : "To confirm together" },
              { label: "Year built", value: p.yearBuilt != null ? String(p.yearBuilt) : "To confirm together" },
            ] },
            { kind: "cards", items: highlights },
            { kind: "paragraphs", items: ["The lead photograph and the full description are added once the owners approve the listing photos and the words."] },
            { kind: "cards", items: [{ title: agent, text: contact }] },
            q,
          ] }] } })
    }
  }
  return SELLER_BOX_INSERTS.map((piece) => out.find((x) => x.piece === piece)!).filter(Boolean)
}

// ─── The door: render and store every piece ──────────────────────────────────────────────────────────────────────────────

export interface AssembleBoxKitInput { brokerageId: string; presentationId: string; actorUserId: string; actorUserType: string | null; asManager?: typeof MEETING_KIT_MANAGER | null; origin?: string | null }
export interface BoxKitDeps {
  client?: Db
  now?: Date
  font?: Uint8Array | null
  host?: (svc: Db, bucket: string, path: string, bytes: Uint8Array) => Promise<string>
  authorize?: import("@/lib/documents/artifact-producer").ArtifactAuthorizer
  brandResolver?: (svc: Db, brokerageId: string, agentUserId: string) => Promise<ClientPdfBrand>
  intake?: KitIntakeReader
  /** The ONE minter (default lib/marketing/tracked-qr.ts resolveArtifactQrSlot). */
  qrResolver?: (args: import("@/lib/marketing/tracked-qr").ResolveArtifactQrArgs, svc: Db) => Promise<import("@/lib/marketing/tracked-qr").ArtifactQrSlotResult>
}
export interface BoxKitPieceOutcome { piece: BoxKitPrintedPiece; label: string; ok: boolean; state: string; documentId: string | null; reason: string | null; blanks: string[]; qrCodeId: string | null; scanUrl: string | null; pageCount: number | null; bytes: Uint8Array | null }
export type AssembleBoxKitResult =
  | { ok: true; presentationId: string; kitVersion: string; packetUrl: string; pieces: BoxKitPieceOutcome[]; blanks: string[]; evidence: { taskId: string | null; action: string; error: string | null } }
  | { ok: false; error: string }

/**
 * The ACTIVE packet version — section-drip readActivePacket, the same number the drip's pre-send check holds a part to (the deck
 * as stored now and the seller's answers now). The printed codes and the link reader both use it, so a corrected answer or a
 * rebuilt deck makes an old printed code stale. A refused read is null (the caller refuses).
 */
async function currentPacketVersion(svc: Db, presentationId: string, brokerageId: string): Promise<string | null> {
  const { readActivePacket } = await import("./section-drip")
  const a = await readActivePacket(svc as never, presentationId, brokerageId)
  return a.ok ? a.version : null
}

/**
 * assembleSellerBoxKit — render every printed piece (the seven and the inserts) for one booked seller appointment and store each through the artifact producer
 * (verified bytes, private client class, the kit's grant). Every piece's QR comes from the ONE minter and resolves to the same
 * versioned packet address. A buyer consultation is refused. Blanks become ONE evidence task. Never throws.
 */
export async function assembleSellerBoxKit(input: AssembleBoxKitInput, deps: BoxKitDeps = {}): Promise<AssembleBoxKitResult> {
  try {
    const svc: Db = deps.client ?? ((await import("@/lib/supabase/service")).createServiceClient() as unknown as Db)
    const now = deps.now ?? new Date()
    const subj = await resolveKitSubject(svc as never, { brokerageId: input.brokerageId, presentationId: input.presentationId })
    if (!subj.ok) return subj
    if (isBuyerConsultationType(subj.presentation.presentation_type)) return { ok: false, error: "A buyer consultation has no seller box kit — the buyer gets their own consultation pack." }
    const { authorizeArtifactActor, produceArtifact } = await import("@/lib/documents/artifact-producer")
    const manager = input.asManager === MEETING_KIT_MANAGER ? MEETING_KIT_MANAGER : null
    const who = manager ? { ok: true as const, basis: `manager ${manager} (booking chain)`, grant: null }
      : await (deps.authorize ?? authorizeArtifactActor)(svc as never, { brokerageId: input.brokerageId, actorUserId: input.actorUserId, actorUserType: input.actorUserType, principalUserId: subj.principalUserId, contactId: subj.presentation.contact_id ?? null, purpose: "prepare", kind: MEETING_KIT_GRANT_KIND, now })
    if (!who.ok) return { ok: false, error: who.reason }
    const loaded = await loadMeetingKitFacts(svc as never, { brokerageId: input.brokerageId, ...subj }, { intake: deps.intake, now })
    if (!loaded.ok) return loaded
    const f = loaded.facts
    const pres = f.presentation
    const raw = await (deps.brandResolver ?? resolveMeetingKitBrand)(svc as never, input.brokerageId, f.principalUserId)
    const brand: ClientPdfBrand = { ...raw, licenseLine: kitLicenseLine(raw.licenseLine) }
    const packetVersion = await currentPacketVersion(svc, String(pres.id), input.brokerageId)
    if (!packetVersion) return { ok: false, error: "The plan's current version could not be read (the deck or the seller's answers), so no printed code can name it — nothing was printed." }
    const kitVersion = sellerBoxKitVersion({ packetVersion, appointmentId: pres.appointment_id ?? null, contactId: pres.contact_id ?? null })
    if (!kitVersion) return { ok: false, error: "A box kit is printed for one booked appointment and one seller — this plan has no appointment or no seller on record." }
    const origin = input.origin ?? process.env.NEXT_PUBLIC_APP_URL ?? null
    const packetUrl = sellerDigitalPacketUrl(origin, String(pres.id), kitVersion)
    if (!packetUrl) return { ok: false, error: "The app's address is not configured, so the box's QR codes would point nowhere — nothing was printed." }
    const resolveQr = deps.qrResolver ?? (async (a, c) => (await import("@/lib/marketing/tracked-qr")).resolveArtifactQrSlot(a, c as never))
    const qr: BoxKitPieceContext["qr"] = {}
    const qrMeta = new Map<BoxKitPrintedPiece, { id: string; slug: string; scanUrl: string; targetUrl: string } | { reason: string }>()
    for (const piece of SELLER_BOX_KIT_PRINTED) {
      const r = await resolveQr({ brokerageId: input.brokerageId, sourceTable: "listing_presentations", sourceId: String(pres.id), slot: BOX_KIT_QR_SLOT, destinationUrl: packetUrl, destinationType: "landing_page", purpose: "campaign",
        creatorUserId: f.principalUserId, contactId: pres.contact_id ?? null, variant: boxKitQrVariant(piece, String(pres.appointment_id)), size: { sideInches: BOX_KIT_QR_SIDE_IN[piece] }, origin: origin ?? undefined }, svc)
      if (r.status === "placed") { qr[piece] = { scanUrl: r.scanUrl, sideInches: BOX_KIT_QR_SIDE_IN[piece] }; qrMeta.set(piece, { id: r.qrCodeId, slug: r.slug, scanUrl: r.scanUrl, targetUrl: r.targetUrl }) }
      else qrMeta.set(piece, { reason: r.reason })
    }
    const pieceCtx: BoxKitPieceContext = { brand, qr, createdAt: now }
    const builds = sellerBoxKitPieceInputs(f, pieceCtx)
    const privateFigures = sellerPrivateFiguresOf(pres as Parameters<typeof sellerPrivateFiguresOf>[0])
    const font = deps.font !== undefined ? deps.font : await loadPrintFont()
    const principalAgentId = await agentIdOf(svc as never, input.brokerageId, f.principalUserId)
    const pieces: BoxKitPieceOutcome[] = []
    for (const b of builds) {
      const label = boxKitPrintedLabel(b.piece)
      const m = qrMeta.get(b.piece)
      const code = m && "id" in m ? m : null
      if (!b.ok) { pieces.push({ piece: b.piece, label, ok: false, state: "refused", documentId: null, reason: code ? b.reason : `${b.reason} (${m && "reason" in m ? m.reason : "no code"})`, blanks: [], qrCodeId: null, scanUrl: null, pageCount: null, bytes: null }); continue }
      // WAVE 159 (ZD2 — P5): THE SELLER'S OWN FIGURES, BY VALUE. No printed piece carries one (round QZ, lane QK: the box has no
      // pricing mode any more — the figures are the agent's private meeting material). Every word the piece would print is
      // screened against THIS seller's figures before it is rendered — a bare "432,500" passes a currency-shape check. A hit
      // refuses the piece; the reason names which figure, never the amount.
      {
        const hits = findSellerPrivateFigures(JSON.stringify({ title: b.input.title, cover: (b.input as { cover?: unknown }).cover ?? null, pages: (b.input as { pages?: unknown }).pages ?? null, disclaimers: b.input.disclaimers ?? [] }), privateFigures)
        if (hits.length) { pieces.push({ piece: b.piece, label, ok: false, state: "refused", documentId: null, reason: `a private seller figure reached this piece (${hits.join("; ")}) — it was not printed; the seller's figures are reviewed in person only`, blanks: b.blanks, qrCodeId: code?.id ?? null, scanUrl: code?.scanUrl ?? null, pageCount: null, bytes: null }); continue }
      }
      let rendered: RenderedArtifactPdf
      try { rendered = await renderPrintPiecePdf(b.input, { font }) } catch (e) {
        pieces.push({ piece: b.piece, label, ok: false, state: e instanceof ArtifactRenderRefused ? "refused" : "render_failed", documentId: null, reason: (e as Error)?.message ?? String(e), blanks: b.blanks, qrCodeId: code?.id ?? null, scanUrl: code?.scanUrl ?? null, pageCount: null, bytes: null }); continue
      }
      const r = await produceArtifact({ brokerageId: input.brokerageId, kind: "seller_box_kit_piece", title: b.input.title, source: { table: "listing_presentations", id: String(pres.id) }, privacyClass: "private_client",
        principalUserId: f.principalUserId, principalAgentId, preparedBy: input.actorUserId, contactId: pres.contact_id ?? null, purpose: `box_kit:${b.piece}`, audience: "the seller, before the listing appointment",
        rights: { sources: b.sources, refused: [] }, qr: code ? { qr_code_id: code.id, slug: code.slug, scan_url: code.scanUrl, target_url: code.targetUrl } : null,
        detail: { piece: b.piece, kit_version: kitVersion, packet_url: packetUrl, appointment_id: pres.appointment_id ?? null, presentation_id: String(pres.id), blanks: b.blanks, pricing: "withheld", page_size: b.input.size, prepared_basis: who.basis },
        delegation: who.grant, preparedByManager: manager, versionKey: b.piece, render: async () => rendered }, { client: svc as never, now, host: deps.host as never })
      pieces.push(r.ok ? { piece: b.piece, label, ok: true, state: r.state, documentId: r.documentId, reason: null, blanks: b.blanks, qrCodeId: code?.id ?? null, scanUrl: code?.scanUrl ?? null, pageCount: rendered.pageCount, bytes: rendered.bytes }
        : { piece: b.piece, label, ok: false, state: r.state, documentId: null, reason: r.error, blanks: b.blanks, qrCodeId: code?.id ?? null, scanUrl: code?.scanUrl ?? null, pageCount: rendered.pageCount, bytes: rendered.bytes })
    }
    const blanks = [...new Set(pieces.flatMap((x) => x.blanks))]
    const evidence = await syncEvidenceTask(svc as never, { brokerageId: input.brokerageId, presentationId: String(pres.id), contactId: pres.contact_id ?? null, agentId: principalAgentId, address: String(pres.property_address ?? "the home"), asks: blanks, met: blanks.length === 0, now, surface: "box_kit" })
    return { ok: true, presentationId: String(pres.id), kitVersion, packetUrl, pieces, blanks, evidence }
  } catch (e) {
    return { ok: false, error: (e as Error)?.message ?? String(e) }
  }
}

/**
 * THE PRINT GRANT (OC-30: "paid print/fulfilment never starts without provider + budget + grant"). Approved only when every
 * printed piece (the seven and the inserts, SELLER_BOX_KIT_PRINTED) for the CURRENT kit version is stored and APPROVED by a
 * person (artifact record; a render is never an approval). Fail closed: an unreadable library is not approved.
 */
export async function sellerBoxKitPrintGrant(svc: Db, a: { brokerageId: string; presentationId: string; kitVersion: string }): Promise<{ approved: boolean; pending: string[] }> {
  const { data, error } = await svc.from("generated_documents").select("id, document_type, metadata").eq("brokerage_id", a.brokerageId).eq("document_type", "seller_box_kit_piece").limit(200)
  if (error) return { approved: false, pending: ["the printed pieces could not be read"] }
  const { artifactStateOf } = await import("@/lib/documents/artifact-producer")
  const pending: string[] = []
  for (const piece of SELLER_BOX_KIT_PRINTED) {
    const rows = ((data ?? []) as Array<Record<string, any>>).filter((r) => r.metadata?.artifact?.detail?.piece === piece && r.metadata?.artifact?.detail?.kit_version === a.kitVersion && String(r.metadata?.artifact?.detail?.presentation_id ?? "") === a.presentationId)
    const ok = rows.some((r) => ["approved", "delivered"].includes(artifactStateOf(r.metadata.artifact).state))
    if (!ok) pending.push(boxKitPrintedLabel(piece))
  }
  return { approved: pending.length === 0, pending }
}

/**
 * WHAT A LINK MAY OPEN (G159-10, canary 46) — reads the plan, its appointment, its seller, the codes printed for it and the agent's
 * private share, and asks decideSellerPacketAccess. The plan page (app/portal/listing-plan/[id], lane 159K3) calls this with the
 * `v` on the address; the reader fails CLOSED on any refused read.
 */
export async function readSellerPacketAccess(svc: Db, a: { presentationId: string; linkVersion: string | null }): Promise<ReturnType<typeof decideSellerPacketAccess> & { currentVersion: string | null }> {
  const closed = (reason: string) => ({ state: "closed_not_released" as const, open: false, pricing: false, reason, currentVersion: null })
  if (!/^[0-9a-f-]{36}$/i.test(a.presentationId)) return closed("not a plan address")
  const { data: pres, error } = await svc.from("listing_presentations").select("id, brokerage_id, presentation_type, status, delivery_approved_at, appointment_id, contact_id, slide_deck").eq("id", a.presentationId).maybeSingle()
  if (error) return closed("the plan could not be read")
  if (!pres) return closed("no such plan")
  const b = String(pres.brokerage_id)
  let appointmentStatus: string | null = null
  if (pres.appointment_id) {
    const { data: ev, error: evErr } = await svc.from("calendar_events").select("status").eq("id", pres.appointment_id).eq("brokerage_id", b).maybeSingle()
    if (evErr) return closed("the appointment could not be read")
    appointmentStatus = (ev as { status?: string | null } | null)?.status ?? null
  }
  let recipientDeleted = false
  if (pres.contact_id) {
    const { data: ct, error: ctErr } = await svc.from("contacts").select("id, deleted_at").eq("id", pres.contact_id).eq("brokerage_id", b).maybeSingle()
    if (ctErr) return closed("the seller's record could not be read")
    recipientDeleted = !ct || !!(ct as { deleted_at?: string | null }).deleted_at
  }
  const { data: codes, error: qrErr } = await svc.from("qr_codes").select("target_url, mint_context").eq("brokerage_id", b).ilike("label", `artifact:listing_presentations:${a.presentationId}:${BOX_KIT_QR_SLOT}:%`)
  if (qrErr) return closed("the printed codes could not be read")
  const mintedVersions = ((codes ?? []) as Array<{ target_url: string | null; mint_context: Record<string, any> | null }>).map((r) => {
    const v = /[?&]v=([a-f0-9]{16})\b/.exec(String(r.target_url ?? ""))?.[1] ?? null
    const parts = String(r.mint_context?.variant ?? "").split(":")
    return v ? { version: v, appointmentId: parts[0] === "box_kit" && parts[2] ? parts[2] : null, contactId: typeof r.mint_context?.contact_id === "string" ? r.mint_context.contact_id : null } : null
  }).filter((x): x is { version: string; appointmentId: string | null; contactId: string | null } => !!x)
  const packetVersion = await currentPacketVersion(svc, a.presentationId, b)
  if (!packetVersion) return closed("the plan's current version could not be read")
  const currentVersion = sellerBoxKitVersion({ packetVersion, appointmentId: pres.appointment_id ?? null, contactId: pres.contact_id ?? null })
  let privateShareForCurrent = false
  if (currentVersion && pres.contact_id) {
    const { data: docs, error: dErr } = await svc.from("generated_documents").select("metadata").eq("brokerage_id", b).eq("document_type", "seller_net_sheet").limit(50)
    if (dErr) return closed("the private share could not be read")
    privateShareForCurrent = ((docs ?? []) as Array<{ metadata?: Record<string, any> | null }>).some((d) => {
      const rec = d.metadata?.artifact
      if (!rec || String(rec.detail?.presentation_id ?? "") !== a.presentationId) return false
      return (rec.deliveries ?? []).some((x: Record<string, any>) => x.channel === "portal" && x.recipient === `contact:${pres.contact_id}` && x.receipt === currentVersion && x.sha256 === rec.sha256)
    })
  }
  const d = decideSellerPacketAccess({ presentation: pres as never, appointmentStatus, recipientDeleted, linkVersion: a.linkVersion, currentVersion, mintedVersions, privateShareForCurrent })
  return { ...d, currentVersion }
}
