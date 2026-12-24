/**
 * lib/design-studio/template-copy.ts — WAVE 159 round Y (lane Y2; owner message 2026-12-09 point 3; supports gate G159-N01).
 *
 * THE ONE COPY the printed templates share. The seller box (lib/listing-presentation/box-kit-pieces.ts) and the Design Studio
 * gallery (lib/design-studio/design-document.ts TEMPLATE_DEFS) explain the same things — how a home is priced, prepared, marketed
 * and sold; how a buyer is represented and financed — so they read the words from here instead of keeping two spellings that
 * drift (CLAUDE.md §6: one vocabulary per function).
 *
 * ORIGINAL WORDS. The owner's handbooks (seller education, buyer education, buyer consultation worksheet) set the ORDER of the
 * sections; every sentence here is written for this product, in plain English, addressed to the reader ("you"). No tenant's name,
 * colour, slogan or person; no price, rate or dollar figure; no date. Fair-housing safe: a section describes homes, money, steps
 * and the law — never who lives somewhere. Where a step depends on the state, the copy says so instead of stating one state's rule.
 *
 * PURE DATA: no imports, no I/O. A card is a title and one or two sentences; every section has exactly three cards, so a page in
 * any template lays out the same way.
 */

export interface TemplateCard { readonly title: string; readonly text: string }
export interface TemplateSection {
  /** Code key only — never printed. */
  readonly key: string
  readonly eyebrow: string
  readonly heading: string
  readonly sub: string
  readonly cards: readonly [TemplateCard, TemplateCard, TemplateCard]
}

const sec = (key: string, eyebrow: string, heading: string, sub: string, a: [string, string], b: [string, string], c: [string, string]): TemplateSection =>
  Object.freeze({ key, eyebrow, heading, sub, cards: Object.freeze([{ title: a[0], text: a[1] }, { title: b[0], text: b[1] }, { title: c[0], text: c[1] }]) as unknown as readonly [TemplateCard, TemplateCard, TemplateCard] })

// ─── SELLER: the order of the seller handbook and the seller prep booklet ──────────────────────────────────────────────

export const SELLER_SECTIONS: readonly TemplateSection[] = Object.freeze([
  sec("seller_goals", "Getting started", "Start with what you want from the sale", "Timing, money and convenience pull in different directions. Naming them first makes every later choice easier.",
    ["Your timing", "When you need to be out, and whether your next home must be secured first."],
    ["Your financial priorities", "What you need the sale to cover, and how much certainty matters to you compared with the top price."],
    ["Your convenience", "How many showings, repairs and moves you are willing to take on to reach that outcome."]),
  sec("approach", "Our approach", "What makes this plan different", "Three commitments that hold from the first meeting to the closing table.",
    ["Research first", "The price conversation starts from recorded sales, the homes competing with yours and what you told us about the home."],
    ["Marketing made for this home", "Photos, words and video are prepared for your home specifically, and you see them before anyone else does."],
    ["People stay accountable", "Software helps us prepare. A licensed person reviews every piece of work and answers for it."]),
  sec("value_vs_appraisal", "Pricing", "Market value is not an appraisal", "Three different numbers people mean when they ask what a home is worth.",
    ["Market value", "What a ready buyer is likely to pay now, shown by recent sales of similar homes and the homes competing with yours."],
    ["An appraisal", "A licensed appraiser's opinion, usually ordered by the buyer's lender after a contract is signed."],
    ["An online estimate", "A computer model built from public records. It cannot see your updates, your view or your floor plan, so it can miss in either direction."]),
  sec("cma_method", "Pricing", "How a comparative market analysis is built", "The method, so you can check the work.",
    ["Your home first", "Size, age, condition and updates, confirmed with you rather than copied from a record."],
    ["The right comparisons", "Recent nearby sales of similar homes, plus the homes a buyer will tour alongside yours."],
    ["Adjustments you can see", "Differences such as a garage, a pool or a newer roof are adjusted line by line, and each one is shown to you."]),
  sec("pricing_strategies", "Pricing", "Three ways to enter the market", "Each has a trade-off. The choice is made together, with the evidence in front of us.",
    ["Competitive entry", "Priced to draw the most buyers in the first weeks. It can bring several offers and leaves less room above the asking price."],
    ["Market-aligned", "Priced where the evidence points. It draws steady interest and gives buyers few reasons to wait."],
    ["Premium positioning", "Priced above the evidence for a home with something rare. It can take longer and may need a planned adjustment."]),
  sec("photo_ready", "Preparation", "Rooms that photograph well", "Buyers meet your home online first.",
    ["Simplify", "Clear counters, floors and shelves so each room shows its size."],
    ["Refresh", "Clean the windows, replace dim or mismatched bulbs and fix anything a buyer would notice in a photo."],
    ["Protect", "Put away mail, medicine, jewelry and anything with your name or account numbers on it."]),
  sec("repairs", "Preparation", "Repairs worth making", "Spend where a buyer or an inspector will look.",
    ["Safety first", "Loose railings, electrical problems and active leaks are worth fixing before anyone visits."],
    ["Visible condition", "Sticking doors, dripping taps and worn caulk cost little to fix and change how cared-for a home feels."],
    ["Keep the records", "Receipts, permits and warranties answer a buyer's questions before they are asked."]),
  sec("staging", "Preparation", "Staging, simply", "Help a buyer picture the home as their own.",
    ["Flow", "Arrange furniture so each room has a clear path and an obvious purpose."],
    ["Light", "Open the blinds, turn on the lamps and let the best windows lead."],
    ["The way in", "Trim, sweep and tidy the entry. It is the first photo and the first step inside."]),
  sec("launch_plan", "Marketing", "Your launch plan", "Three phases, each one approved by you before it starts.",
    ["Before launch", "Photos, the description and showing instructions are prepared and shown to you."],
    ["Launch week", "The listing goes live everywhere at once, so every buyer sees the same home on the same day."],
    ["Follow-through", "Showing activity and feedback are reviewed with you, and the plan changes if the market says so."]),
  sec("storytelling", "Marketing", "Telling the home's story", "Accurate pictures and words, prepared for this home.",
    ["Photography", "Professional photographs taken when the home is ready and the light is good."],
    ["Video and tours", "A short video or a walk-through where it suits the home."],
    ["Honest images", "Any virtual staging or edited image is labeled as such, so no buyer is surprised at the door."]),
  sec("reach", "Marketing", "Reaching buyers and their agents", "Each channel reaches a different group of buyers. No channel guarantees a sale.",
    ["The shared listing service", "The multiple listing service (MLS) that buyers' agents search every day."],
    ["Online", "Listing websites and the social channels connected to your agent's account, with your approval."],
    ["Direct outreach", "Neighbors, local agents and past clients who may know someone looking for a home like yours."]),
  sec("communication", "Communication", "How you stay informed", "You choose the schedule and the channel.",
    ["Updates", "A regular summary of activity, sent the way you prefer."],
    ["Feedback", "What buyers and their agents said after showings, passed on as soon as it arrives."],
    ["Decisions", "When a choice is yours, you get the options and their trade-offs in writing."]),
  sec("showing_safety", "Showings", "Safe, simple showings", "Your home and your belongings stay protected.",
    ["On your terms", "Each showing is requested and confirmed within the notice and hours you set."],
    ["Valuables", "Lock away valuables, prescriptions and personal papers before the first showing."],
    ["Afterward", "Lights, doors and locks are checked, and feedback is requested from the buyer's agent."]),
  sec("offers", "Negotiation", "Evaluating offers", "The best offer is not always the highest number.",
    ["Financial terms", "Price, deposit, credits and who pays which costs."],
    ["Risk and timing", "Financing, contingencies and the closing date: what could delay or end the sale."],
    ["What you keep", "What each offer would leave you after costs, compared side by side."]),
  sec("under_contract", "Under contract", "From contract to closing", "The usual steps after you accept an offer.",
    ["Inspections", "The buyer's inspector visits, and any repair requests are negotiated with you."],
    ["Appraisal and financing", "The lender's appraiser values the home, and the loan moves to final approval."],
    ["Title and settlement", "The title or settlement company confirms ownership, prepares the closing papers and handles the funds."]),
  sec("local_rules", "Local considerations", "Rules that depend on where you live", "Your state and county set some steps. Each one is confirmed for your home.",
    ["Insurance", "A buyer's insurer may ask about the roof, storm protection or past claims."],
    ["Flood zone", "Flood-zone status and flood insurance can change a buyer's monthly cost."],
    ["Association and permits", "Association approvals, and permits for past work, are gathered early so they do not hold up closing."]),
  sec("compensation", "Compensation", "Brokerage fees are negotiable", "Fees are not set by law. They are agreed in writing between you and the brokerage.",
    ["Listing services", "What the brokerage does for you, and its fee, are written into the listing agreement before work begins."],
    ["Buyer-side requests", "A buyer may ask you to contribute to their agent's fee. Whether to agree is your decision, offer by offer."],
    ["Written terms", "Every fee, and who pays it, is in writing before you sign."]),
  sec("proceeds", "Your proceeds", "How your estimated proceeds are worked out", "An estimate until the settlement statement is final.",
    ["The loan payoff", "Your lender's payoff includes interest to the closing day, so it differs from the balance on your monthly statement."],
    ["Costs and credits", "Closing costs, any repair credits and prorated taxes come off the sale price."],
    ["Confirmed at settlement", "The title or settlement company confirms the final figures before you sign."]),
  sec("moving", "Moving", "Moving out and handing over", "Possession, keys and the last walk-through.",
    ["Possession", "The contract says when the buyer gets the keys. Plan your move to that date, not the day after."],
    ["Utilities and services", "Schedule final readings and cancel services for the day after closing."],
    ["What to leave", "Keys, openers, codes and manuals for anything that stays with the home."]),
])

/** The six preparation steps of the "Prep your home to sell" tri-fold (the reference tri-fold's checklist panel, in original words). */
export const PREP_STEPS: readonly TemplateCard[] = Object.freeze([
  { title: "Clear the clutter", text: "Pack what you will not need for a few months." },
  { title: "Deep clean", text: "Kitchens, baths, windows and floors." },
  { title: "First impression", text: "Entry, lawn, front door and lighting." },
  { title: "Small repairs", text: "Leaks, sticking doors, chipped paint." },
  { title: "Photo-ready", text: "Open blinds, clear counters, lights on." },
  { title: "Showing-ready", text: "A plan for pets, valuables and keys." },
])

/** What a seller brings to the listing meeting (round QZ, lane QT — the Seller Prep Booklet's "What to bring" page): the papers a
 *  buyer, a lender or a title company will ask for. The printed box builds its own list from what is still missing for THAT
 *  seller (lib/listing-presentation/box-kit-pieces.ts); this is the general list the gallery's booklet prints. No figure. */
export const SELLER_PREP_BRING: readonly TemplateCard[] = Object.freeze([
  { title: "Your latest mortgage statement", text: "The payoff on your closing-cost estimate is the one line only your lender can give." },
  { title: "Receipts for updates and repairs", text: "The roof, the systems and the rooms you changed, with the year of each." },
  { title: "Association papers, if any", text: "The rules, the dues statement and who to contact for the resale documents." },
  { title: "Warranties and manuals", text: "For appliances and systems that stay with the home." },
  { title: "Your survey and title papers", text: "Whatever you kept from your own purchase helps the title company start." },
  { title: "Keys, remotes and codes", text: "Every key, garage remote and alarm code a showing will need." },
  { title: "Average utility costs", text: "Buyers ask what the home costs to run; a year of bills answers it." },
  { title: "Your questions", text: "Write them on the lines below, so nothing is left until after the meeting." },
])

/** The order the seller prep booklet prints its explanatory pages in (the reference presentation's chapters). */
export const PRESENTATION_SECTION_KEYS = ["approach", "value_vs_appraisal", "cma_method", "pricing_strategies", "photo_ready", "repairs", "staging", "launch_plan", "storytelling", "reach", "communication", "showing_safety", "offers", "under_contract", "local_rules", "compensation", "proceeds"] as const

// ─── BUYER: the order of the buyer handbook and the buyer consultation worksheet ─────────────────────────────────────────────

export const BUYER_SECTIONS: readonly TemplateSection[] = Object.freeze([
  sec("representation", "Getting started", "Who represents you", "Before you tour, know who is working for you and on what terms.",
    ["Your own agent", "An agent who represents you owes you advice, negotiation and confidentiality."],
    ["A written agreement", "In most markets an agent now needs a written agreement with you before touring. It names the services, the term and how your agent is paid."],
    ["Compensation is negotiable", "Your agent's fee is agreed with you in writing. A seller may offer to pay some or all of it, and that is part of each negotiation."]),
  sec("priorities", "Your search", "What matters most to you", "A clear list makes every tour faster and every decision easier.",
    ["Must-haves", "The few things you cannot do without, such as bedrooms, a commute or a single-level layout."],
    ["Nice-to-haves", "Features you would trade for price, location or condition."],
    ["Your timeline", "When you need to move, and what has to happen first, such as a lease ending or a sale."]),
  sec("budget", "Money", "A budget you are comfortable with", "Start from the monthly cost of owning, not the price you are approved for.",
    ["The full monthly cost", "Loan payment, property taxes, insurance, any association dues and a cushion for repairs."],
    ["Cash you will need", "Down payment, closing costs, deposits and moving costs, with money left over afterward."],
    ["Your comfort, not the maximum", "A lender may approve more than you want to spend. The comfortable number is the one that matters."]),
  sec("preapproval", "Money", "Prequalified or preapproved", "Sellers take a preapproval more seriously, because a lender has checked your documents.",
    ["Prequalification", "A quick estimate from what you tell a lender. Useful for planning, but it carries little weight with a seller."],
    ["Preapproval", "A lender reviews your income, assets and credit and states how much it is prepared to lend."],
    ["Documents to gather", "Recent pay stubs, tax returns, bank statements and photo identification."]),
  sec("loan_choices", "Money", "Loan choices to ask a lender about", "Your lender explains which programs fit you. These are the questions to ask.",
    ["Conventional loans", "Common for buyers with steady income and credit. Down payment and insurance rules vary."],
    ["Government-backed loans", "FHA, VA and USDA programs have their own eligibility rules, property standards and costs."],
    ["Fixed or adjustable", "A fixed rate keeps the payment steady. An adjustable rate can change, so ask how and when."]),
  sec("search_strategy", "Your search", "Searching with a plan", "See the right homes quickly, and know the market before you need to act.",
    ["Saved searches", "New listings that match your list reach you as soon as they are published."],
    ["Know the market", "Recent sales and days on market show how quickly homes like yours are moving."],
    ["Choosing a location", "Location is your choice. You get facts such as commute times, prices and amenities, never opinions about who lives where."]),
  sec("touring", "Touring", "Touring homes well", "Use each visit to answer the questions a listing cannot.",
    ["Look past the staging", "Notice the layout, the light, the storage and the noise, not the furniture."],
    ["Check the big systems", "Note the age of the roof, heating, cooling and water heater, and ask for records."],
    ["Compare while it is fresh", "Write down what you liked and what worried you before the next home."]),
  sec("home_types", "Touring", "New construction, resale and associations", "Each type of home has its own paperwork and questions.",
    ["New construction", "The builder's agent represents the builder. Bring your own agent to the first visit, and read the builder's contract and warranty."],
    ["Resale homes", "Ask for disclosures and records, and budget for updates the home may need."],
    ["Condos and associations", "Review the rules, the budget, the reserves and any planned special assessments before you commit."]),
  sec("insurance", "Protection", "Insurance and storm risk", "Get insurance quotes early. Cost and availability can change the math on a home.",
    ["Homeowner's insurance", "Your lender will require it. The roof, wind protection and claims history affect the price."],
    ["Flood insurance", "A flood zone can require flood insurance, and homes outside one can still flood."],
    ["Ask before you offer", "A quote during your search avoids surprises during the contract period."]),
  sec("offers", "Offers", "Making a strong offer", "Price is one term among several. Strength comes from the whole package.",
    ["Price from evidence", "Recent comparable sales and the home's condition set a sensible range."],
    ["Terms that matter", "Deposit, financing, inspection period and closing date can make an offer stronger without raising the price."],
    ["Multiple offers", "When several buyers compete, clean terms and a clear deadline count as much as the number."]),
  sec("contingencies", "Under contract", "Deposits, contingencies and deadlines", "The contract's dates protect you only if they are met.",
    ["Earnest money", "A deposit shows the seller you are serious. When it is refundable depends on the contract."],
    ["Contingencies", "Inspection, financing and appraisal contingencies let you renegotiate or cancel within set periods."],
    ["Deadlines", "Each period has an end date. Missing one can cost you a protection or your deposit."]),
  sec("inspections", "Under contract", "Inspections and repair requests", "Find out what you are buying while you can still act on it.",
    ["General inspection", "A licensed inspector reviews the structure, roof, systems and visible defects."],
    ["Specialty inspections", "Wood-destroying insects, sewer lines, pools, mold or wind protection, as the home requires."],
    ["Repair requests", "Ask for repairs, a credit or a price change, focusing on safety and major systems."]),
  sec("appraisal_title", "Under contract", "Appraisal, title and final approval", "The lender and the title company finish their checks.",
    ["Appraisal", "The lender's appraiser confirms the home supports the loan amount."],
    ["Title and survey", "The title company checks ownership, liens and easements, and a survey can show boundaries."],
    ["Final loan approval", "Avoid new debt, job changes and large deposits you cannot document until closing."]),
  sec("closing_costs", "Closing", "Closing costs and wire safety", "Know the numbers before closing day, and protect the money that moves.",
    ["Closing costs", "Lender fees, title charges, prepaid taxes and insurance are listed on your loan estimate."],
    ["Closing disclosure", "Your final figures arrive at least three business days before closing. Compare them with your loan estimate."],
    ["Wire fraud", "Before sending money, call the title company at a number you already know. Never trust wiring instructions sent by email alone."]),
  sec("closing_day", "Closing", "Walk-through and closing day", "Confirm the home is as agreed, then sign.",
    ["Final walk-through", "Check that agreed repairs are done and that everything conveying is still there."],
    ["Closing day", "Bring photo identification and any funds by the method the title company confirms."],
    ["Keys and possession", "The contract says when the keys are yours."]),
  sec("after_closing", "After closing", "Your first months as an owner", "A few steps protect your home and your taxes.",
    ["Property tax exemptions", "Many states offer an exemption for a primary home, with a filing deadline. Check your county's rules."],
    ["Change the locks", "Rekey the doors and reset the garage and alarm codes."],
    ["A maintenance plan", "Note filter changes, gutter cleaning and the age of each major system."]),
])

/** Planning worksheet rows (the buyer consultation worksheet's last slides) — write-in lines, never prefilled. */
export const BUYER_PLANNING_ROWS = Object.freeze(["Areas you want to search", "Most comfortable monthly payment", "Must-have features", "Ideal move date", "Financing status and lender"])
/** Property comparison rows (Home A / B / C). */
export const BUYER_COMPARISON_ROWS = Object.freeze(["Address", "Price and monthly cost", "Condition and age of systems", "Commute and daily errands", "What you liked", "What worried you"])

// ─── THE AGENT AND TEAM (box insert, presentation insert and gallery brochure) ─────────────────────────────────────────────

export const AGENT_TEAM = Object.freeze({
  meetSub: "One licensed person accountable for your sale, from the first conversation to the closing table.",
  workEyebrow: "How we work together",
  workHeading: "You decide, and you see the work first",
  decisions: { title: "How decisions are made", text: "Price, terms and anything shown to the public are decided by people, with you. Nothing is published or sent in your name without your approval." },
  tools: { title: "Tools that save you time", text: "Research and first drafts are prepared with software, and every word that reaches you or a buyer is read and approved by a person first." },
  roles: Object.freeze([
    { title: "Advice, pricing and negotiation", text: "Led by your agent personally, who presents every offer to you." },
    { title: "Paperwork and deadlines", text: "Contract dates, documents and reminders are tracked in one place, so nothing waits on a phone call." },
    { title: "Photography and presentation", text: "Photos, video and the written description are prepared for your home and shown to you before they go public." },
    { title: "Local professionals", text: "Inspectors, photographers, movers and title companies are your choice. You can ask for names to consider; you are never required to use one." },
  ] as TemplateCard[]),
  promises: Object.freeze(["Updates on the schedule you choose", "Showing feedback passed on when buyers' agents share it", "Every offer presented to you, with its terms side by side", "Written terms before you sign anything"]),
})

// ─── THE NEWSLETTER (an original layout; its SECTIONS are the platform's one section model) ──────────────────────────────────
//
// Which sections print, and in what order, is NOT decided here: it is lib/kernel/newsletter/section-types.ts
// NEWSLETTER_SECTION_TYPES (the canonical taxonomy every newsletter generator writes), read by the gallery template. This holds
// only the WORDS that frame a section: its reader label, and — round Z, lane ZT2 — the HELD sentence a section prints when no
// verified module for it is on file (it never prints the words it would ask the agent for). The issue's verified event and listing
// come from the stored issue (lib/kernel/newsletter/section-planner.ts). The market figures' labels are the market twin's own
// (lib/market-reports/market-twin.ts), carried by the studio's data fields — never typed here.

export const NEWSLETTER_COPY = Object.freeze({
  mastheadLine: "Home and market notes",
  contentsTitle: "In this issue",
  snapshotSub: "Figures come from the market reading named under them, with its date. A figure with no source is left blank.",
  /** What a reader sees above a section, where the section model's own label is a working name (it is otherwise the label). */
  readerLabels: Object.freeze({ agent_intro: "A note from your agent", tips: "Real estate, explained", cta: "Your next step" } as Record<string, string>),
  // TOMBSTONE (lane ZT2, round 2): `slots` — the words each section printed BEFORE the agent filled it ("One local news item in
  // your own words, with its public source named.", "A current rate from a named lender source…") — is gone: a printed issue
  // never shows a line written to the agent (integrator review, round 2). Its survivor is `held` below: a section with a verified
  // module prints that module (design-document.ts expandDesignLayers — the issue's event and listing card, read from the issue
  // lane ZN's writer stored), and a section without one prints its HELD sentence, said to the reader, as ZN's email edition does.
  // TOMBSTONE (same): `eventsSub`, `eventLine` ("Event name · day and time · place") and `eventSource` — three placeholder event
  // rows — are gone; the event is the issue's verified event card (the `issue.event` field) or its held sentence.
  /** THE HELD STATE of a section with nothing verified behind it: what a READER sees (never an instruction to the agent). A
   *  section with no line here is held in words built from its own label (heldSentenceFor in design-document.ts). */
  held: Object.freeze({
    tag: "Held for this issue",
    new_listings: "No listing of yours with a current price and its representation stated is on file for this issue, so none is featured here.",
    spotlightShown: "This issue's listing is the featured property in this newsletter, so it is not shown twice.",
    local_news: "No local news item with its public source named is on file for this issue, so none is printed. Nothing takes its place.",
    local_event: "No upcoming event with a confirmed date, place and public notice is on file for this issue, so none is listed.",
    neighborhood_spotlight: "No neighborhood write-up from public sources is on file for this issue, so none is printed here.",
    mortgage_rates: "No current rate from a named lender source is on file for this issue, so no rate is printed. A licensed loan officer quotes terms.",
    testimonial: "No client's words, quoted with their written permission, are on file for this issue, so none are printed.",
    community_eats: "No local business with its street and hours from its own listing is on file for this issue, so none is named.",
  } as Record<string, string>),
  // REAL-ESTATE EDUCATION, not home maintenance (owner, 2026-12-11: "the objects are seasonal maintenance so these sections don't
  // correlate to what the newsletter was supposed to be"). An agent's newsletter teaches how buying, selling and the market work.
  tips: Object.freeze([
    { title: "Know your number", text: "A home's value is a range, not one figure. Ask for a review that shows the recent sales behind it." },
    { title: "Pre-approved, not pre-qualified", text: "A pre-approval means a lender has checked the paperwork. Sellers weigh it when offers compete." },
    { title: "Read the days on market", text: "When homes sell quickly, buyers move fast. When they sit, there is room to talk about price and terms." },
    { title: "Price to recent sales", text: "A new listing draws its most attention early. A price set from recent sales nearby brings the strongest offers." },
    { title: "Inspect before you list", text: "A pre-listing inspection finds surprises early, while there is still time to fix them or disclose them." },
    { title: "Plan both moves", text: "Selling and buying at once? Line up the timing, the financing and a backup plan before the sign goes up." },
  ] as TemplateCard[]),
  cta: "Thinking about a move, or curious what your home could sell for? Ask for a review of your options. There is no obligation.",
  ctaQr: "Scan to ask for your review",
  /** What the review is, said to the reader under the offer on the back page (round QZ, lane QU: the offer stood alone in a panel
   *  two-thirds of a page tall). A process, never a figure or a promise of an outcome. */
  ctaSteps: Object.freeze([
    { title: "1 · A short conversation", text: "Your timing, your next home and what matters most to you, in your own words." },
    { title: "2 · The sales behind it", text: "The recent sales near you that a value range rests on, each one named with its date." },
    { title: "3 · Your options in writing", text: "A summary to keep and read in your own time. Nothing is decided until you decide." },
  ] as TemplateCard[]),
  /** The email edition carries the one-click unsubscribe link (lib/kernel/communications/assemble-email.ts); the printed edition
   *  names it and the reply that works without it. */
  unsubscribe: "You are receiving this because you asked to hear from us. To stop, use the unsubscribe link at the foot of the email edition, or reply with the word unsubscribe, and you will be removed.",
  postalPrefix: "Mailing address: ",
})

// ═══ WAVE 159 ROUND Z (lane ZT) — THE TRI-FOLD SHEET, AND THE WORDS OF THE PREMIUM FAMILIES ═══════════════════════════════════
//
// WHY THE SHEET LIVES HERE. This file is the one pure leaf that BOTH sides of the printed tri-fold already read: the Design
// Studio (lib/design-studio/design-document.ts DESIGN_SIZES.trifold_letter) and the printed seller box (lib/documents/
// artifact-pdf.ts renderPrintPiecePdf, layout "panels", for lib/listing-presentation/box-kit-pieces.ts). One definition of the
// panel widths, so the editor's creases, the save rule, the print QA and the PDF can never disagree (CLAUDE.md §6).

/** The role each panel of a letter tri-fold plays (owner directive 2026-12-12 §2C). Code keys only — never printed. */
export type TrifoldPanelRole = "flap" | "back" | "cover" | "insideLeft" | "insideMiddle" | "insideRight"
export interface TrifoldPanelSpec { readonly role: TrifoldPanelRole; readonly label: string; readonly widthIn: number; readonly purpose: string }

/**
 * THE LETTER TRI-FOLD, ROLL (LETTER) FOLD — 11 × 8.5 in flat, folded to about 3.7 × 8.5 in.
 *
 * PRINTER SPEC. US commercial and online printers set a letter-fold 11 × 8.5 brochure as two 3.6875 in panels and ONE 3.625 in
 * "fold-in" (tuck) panel: the panel that folds inside must be 1/16 in narrower or it buckles against the spine (the published
 * letter-fold templates of the large US trade printers use exactly 3.625 / 3.6875 / 3.6875 in; the owner's brief names the same
 * numbers). The bleed is 0.125 in on every edge; the printer's minimum safe zone is 0.125 in inside the trim and each side of
 * each fold, and the studio designs to 0.1875 in.
 *
 * PANEL ORDER IS MIRRORED. The outside, read left to right, is: flap (the tuck's outside face) · back · front cover. Turn the sheet
 * over about its vertical axis and the inside reads: inside left (behind the cover) · inside middle (behind the back) · inside
 * right (the tuck itself). So outside[i] is printed on the back of inside[2 - i], and the outside's creases are NOT the inside's:
 * outside folds at 3.625 and 7.3125 in, inside folds at 3.6875 and 7.375 in.
 *
 * FOLDED, the reader meets: the cover (front), the back (turned over), then — opening the cover — the inside left beside the
 * flap, and last the whole inside spread.
 */
export const TRIFOLD_LETTER_SHEET = Object.freeze({
  trimIn: Object.freeze({ width: 11, height: 8.5 }),
  bleedIn: 0.125,
  /** The printer's minimum distance from the trim and from each fold that nothing readable may enter (a blocker below it). */
  minSafeIn: 0.125,
  /** The studio's design margin: closer than this is a warning (a near miss) — trim and fold drift is about 1/32 to 1/16 in. */
  designSafeIn: 0.1875,
  fold: "roll" as const,
  specNote: "Letter fold (roll fold), 11 × 8.5 in: fold-in (tuck) panel 3.625 in, the other two 3.6875 in; 0.125 in bleed; 0.125 in minimum safe zone inside the trim and each side of each fold.",
  sides: Object.freeze({
    outside: Object.freeze([
      { role: "flap", label: "Outside flap", widthIn: 3.625, purpose: "The first panel seen when the cover opens: a reason to keep reading — five practical steps." },
      { role: "back", label: "Back panel", widthIn: 3.6875, purpose: "Who stands behind the piece: honest contact details, a QR code and the full legal imprint, with room to breathe." },
      { role: "cover", label: "Front cover", widthIn: 3.6875, purpose: "One sharp promise, a hero image, the agent or team and the brokerage of record." },
    ] as TrifoldPanelSpec[]),
    inside: Object.freeze([
      { role: "insideLeft", label: "Inside left", widthIn: 3.6875, purpose: "Preparation: what to do, room by room, and why it pays." },
      { role: "insideMiddle", label: "Inside middle", widthIn: 3.6875, purpose: "Market education: how price is set, from sourced figures or a plain explanation with no numbers." },
      { role: "insideRight", label: "Inside right (tuck)", widthIn: 3.625, purpose: "The marketing plan, the next step and a QR code to the approved digital companion." },
    ] as TrifoldPanelSpec[]),
  }),
  /** The four views of the folded piece, in the order a reader meets them: each is a list of [side, panel index] left to right. */
  foldedViews: Object.freeze([
    { label: "Folded — front cover", panels: [["outside", 2]] },
    { label: "Folded — back", panels: [["outside", 1]] },
    { label: "Cover opened", panels: [["inside", 0], ["outside", 0]] },
    { label: "Opened flat — inside", panels: [["inside", 0], ["inside", 1], ["inside", 2]] },
  ] as Array<{ label: string; panels: Array<["outside" | "inside", number]> }>),
})

/** PURE — the panel widths of one side in points (72 per inch). */
export const trifoldPanelWidthsPt = (side: "outside" | "inside"): number[] => TRIFOLD_LETTER_SHEET.sides[side].map((p) => p.widthIn * 72)
/** PURE — the x of each crease of one side, in points from the left trim. */
export const trifoldFoldsPt = (side: "outside" | "inside"): number[] => {
  const w = trifoldPanelWidthsPt(side)
  return [w[0], w[0] + w[1]]
}

/** "Preparing your home to sell" — the seller's prep tri-fold (box kit piece prep_your_home_brochure). Original words; the
 *  owner's reference artwork set the panel ROLES only. No figure, no date, no tenant name. */
export const PREP_TRIFOLD_COPY = Object.freeze({
  coverEyebrow: "A seller's guide",
  coverTitle: "Preparing your home to sell",
  coverDeck: "The work buyers notice first, in the order that pays off.",
  presentedBy: "Prepared for you by",
  flapEyebrow: "Before the first showing",
  flapTitle: "Five steps buyers notice",
  flapSteps: Object.freeze([
    { title: "Clear the clutter", text: "Pack what you will not need for a few months. Each room shows its true size." },
    { title: "Clean like a buyer", text: "Kitchens, baths, windows and floors first — the places buyers touch." },
    { title: "Lift the first impression", text: "Door, entry, lawn and lighting set the mood before anyone steps inside." },
    { title: "Fix the small things", text: "Drips, sticking doors and chipped paint make a buyer wonder what else waits." },
    { title: "Get photo-ready", text: "Blinds open, counters clear, every light on. Your listing photos are your first showing." },
  ] as TemplateCard[]),
  flapCloser: "Start two to three weeks before your photos. Most of this costs time, not money.",
  backEyebrow: "Questions at any step",
  backTitle: "Ask a person, not a form",
  backBody: "Call or text when something comes up. You will hear back from your agent, not a call center.",
  backQr: "Scan for your home's plan online",
  prepEyebrow: "Room by room",
  prepTitle: "Small work, visible results",
  prepRooms: Object.freeze([
    { title: "Kitchen", text: "Clear the counters down to one or two pieces, polish the fixtures and empty the sink before every showing." },
    { title: "Bathrooms", text: "Fresh caulk, bright bulbs and folded towels. A clean bath reads as a well-kept house." },
    { title: "Living spaces", text: "Pull furniture away from walls, open the curtains and let each room say what it is for." },
    { title: "Outside", text: "Edge the lawn, sweep the walk and make the house number easy to read from the street." },
  ] as TemplateCard[]),
  marketEyebrow: "How your price is set",
  marketTitle: "Three numbers, one decision",
  marketLead: "When people ask what a home is worth, they usually mean one of three different numbers. Knowing which is which keeps the pricing conversation honest.",
  marketNumbers: Object.freeze([
    { title: "The asking price", text: "The number you list at. It invites buyers in and frames their offers; it does not decide the sale." },
    { title: "The market value", text: "What a ready, informed buyer is likely to pay now, read from recent nearby sales and the homes competing today." },
    { title: "The appraised value", text: "A licensed appraiser's opinion for the buyer's lender. It can cap the loan, so a price near the evidence protects the sale." },
  ] as TemplateCard[]),
  marketNote: "Your agent shows the recent sales and competing homes behind every figure, with their sources and dates. No figure appears in this guide because yours has not been measured yet.",
  planEyebrow: "Your launch plan",
  planTitle: "How buyers will meet your home",
  planSteps: Object.freeze([
    { title: "Photography and film", text: "Scheduled once the home is ready, and shown to you before anyone else sees it." },
    { title: "The listing story", text: "Words written for this home, checked for accuracy and approved by you." },
    { title: "Launch week", text: "Online, in print and to the buyers' agents most likely to bring a buyer." },
    { title: "Showings and feedback", text: "Every showing on your terms, and the feedback passed on when agents share it." },
  ] as TemplateCard[]),
  planQr: "Scan to open your digital plan",
})

/** The home-description booklet (artifact type home_description_brochure; round Z, lane ZT2). Its facts and paragraph are the listing
 *  record's; these words only frame them. The two viewing guides are general things a buyer looks at in ANY home — they claim
 *  nothing about this one — with ruled space for the reader's own notes. No structured record of the seller's updates reaches the
 *  studio, so the updates panel is a HELD state that says so to the reader; it never prints the words it would ask the seller for. */
export const HOME_DESCRIPTION_COPY = Object.freeze({
  coverEyebrow: "About this home",
  presentedBy: "Presented by",
  rooms: { label: "The rooms", title: "How the home lives" },
  facts: { label: "The facts", title: "The home at a glance", cells: Object.freeze(["Offered at", "Bedrooms", "Bathrooms", "Living area"]) },
  updates: { label: "Updates · held", title: "What has been done", line: "No update with its date is on record for this home yet, so none is listed here. Ask for the seller's record of work and the year of each." },
  pictures: { label: "In pictures", title: "The home in pictures" },
  inside: { label: "Inside the home", title: "Room by room", intro: "What to look at as you walk through, with room for your own notes." },
  insideGuide: Object.freeze([
    { title: "Kitchen and dining", text: "Open a cabinet, run the tap and ask the age of each appliance." },
    { title: "Primary bedroom and bath", text: "Check the closet depth, the water pressure and the light at the hour you would use the room." },
    { title: "Other bedrooms and baths", text: "Picture each room in use, as a guest room, an office or a studio, and measure what must fit." },
    { title: "Floors and finishes", text: "Ask which surfaces are original and which were replaced, and when." },
  ] as TemplateCard[]),
  outside: { label: "Outdoor living", title: "Beyond the back door", intro: "Outside matters as much as in. What to look at, with room for your notes." },
  outsideGuide: Object.freeze([
    { title: "Lot and landscaping", text: "Walk the boundary, and look at where water runs after rain." },
    { title: "Porch, patio or pool", text: "Notice the sun and shade at the time of day you would sit out." },
    { title: "Parking and storage", text: "Count the spaces, and look for room for bikes, tools and seasonal things." },
    { title: "Other improvements", text: "Ask for the permit and the receipt behind any addition." },
  ] as TemplateCard[]),
  area: { label: "The area", title: "Around the home", text: "Walk the routes you would use every day, at the hours you would use them: to work, to errands and to the places you visit most.", qr: "Scan for photos and details" },
  notes: { label: "Your notes", title: "For your walk-through", prompts: Object.freeze(["Favorite features", "Questions about the property", "Information to request"]) },
})

/** The seller discovery questionnaire (artifact type seller_discovery; round Z, lane ZT2): the cover and each page's chapter title.
 *  The questions themselves are the template's (lib/design-studio/design-document.ts); the seller writes the answers. */
export const SELLER_DISCOVERY_COPY = Object.freeze({
  title: "Getting to know your home and your goals",
  intro: "Six short pages, in the order we will talk them through. Answer what you know; leave the rest for our meeting.",
  preparedBy: "Prepared by",
  yourName: "Your name",
  online: "Prefer to answer online? Scan the code. Your answers update your plan.",
  of: "of",
})

/** The listing tri-fold (artifact type brochure). Bound facts and the listing's own description come from the listing record; these
 *  words only frame them (lane ZT2: no line asks the agent to "replace" or "describe" anything — a printed instruction is a defect). */
export const LISTING_TRIFOLD_COPY = Object.freeze({
  coverEyebrow: "Now available",
  flapEyebrow: "At a glance",
  flapTitle: "The home in brief",
  // round QZ (lane QT): the flap's lower half — when to come and what to ask for (the integrator scored the flap's three facts in
  // tall empty bands 21)
  // round QZ pass 2 (lane FQ2): "OPEN HOUSE · Come in and look around" promised an open house with no day on a listing whose desk set
  // none (the held line never invents one). The label names the visit, so the line under it reads true with a date or without one.
  flapVisitLabel: "Visit",
  flapAskLabel: "Ask for",
  flapAsk: ["The seller's disclosures", "The floor plan", "Recent sales nearby"],
  backEyebrow: "Plan your visit",
  backTitle: "See it in person",
  backBody: "Ask for a private showing, the disclosures or the floor plan. Your questions are answered by a licensed agent.",
  backQr: "Scan for photos, the floor plan and showing times",
  homeEyebrow: "The home",
  homeTitle: "A closer look",
  galleryEyebrow: "Inside",
  galleryTitle: "Room by room",
  areaEyebrow: "The area",
  areaTitle: "Around the corner",
  areaBody: "The drive times, the errands and the routes that matter differ for every buyer. Ask, and they are mapped from this front door.",
  // offers the agent makes, not facts about the area — nothing here names a place, a distance or the people who live nearby
  areaAsks: Object.freeze([
    { title: "Your drive times", text: "To work, school or the water, measured from the door." },
    { title: "Daily errands", text: "The nearest grocery, pharmacy and coffee, on a map." },
    { title: "Getting around", text: "The main routes and transit, at the hours you travel." },
  ] as TemplateCard[]),
})

/** The six premium families' words (round Z; re-cut by lane ZT2). Each line frames a bound fact, makes an offer or names a section;
 *  none states a figure, a date or a feature of a home, and none is an instruction to the agent. */
export const FAMILY_COPY = Object.freeze({
  signature: Object.freeze({
    eyebrow: "Just listed",
    cta: "Ask for a private showing",
    storyKicker: "Take the tour",
    storyTitle: "Step inside",
    thumbTitle: "Inside this home",
  }),
  market: Object.freeze({
    eyebrow: "Market reading",
    title: "Your market, measured",
    deck: "Each figure is read from the market reading named above, with its date. A figure with no source stays blank.",
    method: Object.freeze([
      { title: "What is counted", text: "Homes listed for sale in one ZIP code, from the reading named at the foot of the page." },
      { title: "What it is not", text: "Asking prices are not sale prices, and a market reading is not an appraisal of any one home." },
      { title: "What to ask", text: "Ask your agent which recent sales are closest to your home, and why." },
    ] as TemplateCard[]),
    emailLine: "Market notes",
    cmaTitleEyebrow: "Market analysis",
    cmaSalesEyebrow: "Recent nearby sales",
    cmaSalesTitle: "Sales like yours",
    // ROUND 2 (ZT2): the record-shaped sales panel (design-document.ts cmaSalesLayers) — a list that is exactly as long as the
    // record, the strip that places each sale by its recorded price, and the held panel when no sale is on record
    cmaHeadSale: "Recorded sale",
    cmaHeadPrice: "Sale price",
    cmaStripEyebrow: "Where the sales fall",
    cmaStripCaption: "Each numbered dot is the sale on the same line, placed by its recorded price.",
    cmaStripLow: "Lower price",
    cmaStripHigh: "Higher price",
    cmaOneEyebrow: "The recorded sale",
    cmaOneCaption: "A spread appears once two or more sales are on record.",
    cmaHeldEyebrow: "Recent sales · held",
    cmaHeldTitle: "Shown once a sale is on record",
    cmaEyebrow: "How to read it",
    cmaReadTitle: "A range to discuss together",
    cmaMethod: Object.freeze([
      { title: "The closest sales", text: "Recent sales nearest your home in size, age and condition, each with its date and source." },
      { title: "What competes today", text: "The homes a buyer could choose instead of yours this week, at their asking prices." },
      { title: "A range, not a number", text: "The analysis points to a range to talk through together. It is not an appraisal of your home." },
    ] as TemplateCard[]),
  }),
  mail: Object.freeze({
    neighborKicker: "From your neighborhood agent",
    neighborFront: "A note for your street",
    salutation: "Hello, neighbor",
    neighborBody: "If you have wondered what homes near you have sold for, I can send you the recent sales with their dates and sources. There is no obligation.",
    neighborQr: "Scan to ask for the recent sales near you.",
    justListedNote: "Curious what a new listing nearby means for your own home? Ask for a conversation. There is no obligation.",
    mailing: "Address and postage area — keep clear.",
  }),
  guide: Object.freeze({
    bookKicker: "A short guide",
    bookTitle: "A short guide to a confident move",
    bookDeck: "What to know before you decide, in the order you will need it.",
    chapters: Object.freeze([
      { title: "Start with your goal", text: "Timing, money and convenience pull in different directions. Decide which one leads, and the rest of the plan follows from it." },
      { title: "Know the numbers that matter", text: "The figures that decide a move are the monthly cost, the cash to close and the time you plan to stay." },
      { title: "Build a team you trust", text: "A licensed agent, a lender you chose and an inspector you can reach. Each answers a different question." },
    ] as TemplateCard[]),
    checklist: Object.freeze(["Pick your window: the months that work for you", "Sort and pack the rooms you use least", "List the repairs to make before photos", "Gather manuals, keys and warranties to hand over", "Book the people you need, in order"]),
    magnetKicker: "Free guide",
    magnetTitle: "Before you move: the checklist",
    magnetDeck: "Practical steps, in order, with nothing to buy.",
    magnetInside: Object.freeze([
      { title: "A checklist in order", text: "Five steps, from the first decision to the hand-over." },
      { title: "Nothing to buy", text: "Every step is something you can do yourself." },
      { title: "A person to ask", text: "Your agent's direct line, on the last page." },
    ] as TemplateCard[]),
    pullLine: "Write the goal down before you look at a single listing.",
    notesLabel: "Your notes",
    backTitle: "Questions at any step? Ask a person.",
    nextSteps: Object.freeze([
      { title: "Call or text", text: "Say where you are in the checklist and what is still open." },
      { title: "A short first meeting", text: "In person or on a video call, about your timing and your questions." },
      { title: "A plan in writing", text: "The steps that remain, who does each one and when — yours to keep." },
    ] as TemplateCard[]),
  }),
  deck: Object.freeze({
    title: "A plan built around your goals",
    agendaTitle: "What we will cover",
    agenda: Object.freeze([
      { title: "Where things stand", text: "The facts as of today, with their sources." },
      { title: "The plan", text: "Steps, owners and dates." },
      { title: "Your decision", text: "The choices in front of you, side by side." },
    ] as TemplateCard[]),
    point: "Your goals set the plan",
    support: "Timing, price and convenience pull in different directions. Every step we propose answers to the one you choose first.",
    close: "Thank you",
    buyerTitle: "Finding the right home, step by step",
    buyerSettleTitle: "Three things we settle first",
    buyerSettle: Object.freeze([
      { title: "Where", text: "The areas you are open to, and why." },
      { title: "Budget", text: "Set with the lender you choose — never by us." },
      { title: "Timing", text: "When you need to move, and what could change it." },
    ] as TemplateCard[]),
    buyerReadyTitle: "Bring these to the first tour",
    buyerReady: Object.freeze([
      { title: "A pre-approval letter", text: "From the lender you choose." },
      { title: "Your must-haves list", text: "What you cannot do without, and what you can." },
    ] as TemplateCard[]),
  }),
  signage: Object.freeze({
    openHouse: "Open house",
    justListed: "Just listed",
    scan: "Scan for photos and details",
  }),
})

