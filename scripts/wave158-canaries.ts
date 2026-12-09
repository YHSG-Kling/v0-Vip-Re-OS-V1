#!/usr/bin/env tsx
/**
 * scripts/wave158-canaries.ts   (npm run test:wave158-canaries — registered by the integrator, AFTER every wave-158 lane guard)
 * ─────────────────────────────────────────────────────────────────────────────
 * THE WAVE-158 ACCEPTANCE LEDGER (wave 158, integrator).
 *
 * WHAT IT IS. The owner's directive names sixty acceptance cases, T01 … T60, and asks for "one positive and one negative for
 * each applicable T case, with a real code path and receipt". Each case is DRIVEN by the guard of the lane that built it
 * (real exported product code, an in-memory database, counted stubs for every provider, model, payment and send), and each
 * of those guards is its own step of the guard chain. This file is the table that ties every case to the two checks that
 * prove it: for each T id it names the chain step, an exact fragment of the POSITIVE check's label and an exact fragment of
 * the NEGATIVE check's label, and it fails unless those labels really are `check(...)` calls in that guard's
 * comment-blanked source (a comment or a tombstone naming a case is not a check — CLAUDE.md §2).
 *
 * Each row has a verdict:
 *   met            a positive AND a negative check were found that genuinely test the case;
 *   partial        the guard has only one polarity, or says itself that the case is partial — the row names what it has
 *                  (the missing fragment is null) and carries a one-sentence note saying exactly what is missing;
 *   awaiting_lane  the owning lane's guard has not landed. Such a row FAILS. No row is awaiting now: lane M's six rows
 *                  (T47–T51, T59) were filled from scripts/wave158-m-guard.ts when it landed; the mechanism stays.
 *
 * It also holds (mirroring wave157-canaries §B–§D, derived, no waypoints): every scripts/wave158-*-guard.ts on disk is a
 * package.json script, a chain step and a MAINTENANCE_DOMAINS row stewarded by a real manager; the ManagerKey union is 13
 * managers with recruiting_manager and sphere_of_influence both in it; this ledger, once registered, runs after every other
 * wave-158 step; and one cross-lane seam (lane E's narration names its use to lane G's voice-consent gate).
 *
 * WHAT IT IS NOT. It runs no product code and proves no behaviour. "T19 passed" is proven by `npm run test:wave158-f`
 * exiting 0, not here. The results it points at are SIMULATED (in-memory database, counted stubs): no row is evidence of
 * a live deployment, a live policy, a provider or a real send.
 *
 * RUN:
 *   NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave158-canaries.ts            the ledger
 *   NODE_OPTIONS=--max-old-space-size=4096 npx tsx scripts/wave158-canaries.ts --table    … then a markdown table of the 60 rows
 *   WAVE158_ROOT=<pre-wave tree> npx tsx scripts/wave158-canaries.ts                       RED AT BASE: every row is absent there
 *
 * BLIND SPOTS. A label that names a case but tests something else is not seen (the fragments were chosen by a reader of
 * each guard, and a reader can be wrong); a check inside a branch that never runs is still found; partial rows are
 * DECLARED, not derived — the note is a reader's judgement; a fragment that also appears in an unrelated label of the same
 * guard still counts as found (the match count is printed beside it).
 *
 * No date, no clock, no random value, no network call, no file written.
 */
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { blankComments } from "./strip-comments"
import { chainSteps } from "./guard-chain-shards"
import { checkLabels, labelNames, unregisteredGuards } from "./wave157-canaries"

const ROOT = process.env.WAVE158_ROOT || process.cwd()
const AT_BASE = !!process.env.WAVE158_ROOT
const TABLE = process.argv.includes("--table")

let pass = 0, fail = 0
const failures: string[] = []
function check(label: string, ok: boolean, detail = ""): void {
  if (ok) { pass++; console.log(`  ✓ ${label}`) } else { fail++; failures.push(label); console.log(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── the table ─────────────────────────────────────────────────────────────────────────────────────────────────────────
type Verdict = "met" | "partial" | "awaiting_lane"
/** One proof: a chain step and an exact fragment of a positive and of a negative `check(...)` label in its guard. */
export interface Proof { guard: string; positive: string | null; negative: string | null }
export interface Row { id: string; what: string; verdict: Verdict; proofs: Proof[]; note?: string; companion?: string }

const P = (lane: string, positive: string | null, negative: string | null): Proof => ({ guard: `test:wave158-${lane}`, positive, negative })

export const ACCEPTANCE: Row[] = [
  { id: "T01", what: "Owner can manage an authorized multi-office team, but an office broker cannot see another office", verdict: "met",
    proofs: [P("a", "T01 POSITIVE — the tenant OWNER (tenant leadership grant) acts on office 1's, office 2's and an office-less Contact",
      "T01 NEGATIVE — office 1's broker is REFUSED office 2's Contact, in words naming the office assignment")] },
  { id: "T02", what: "Off-office / off-tenant and delegated-staff attacks are denied", verdict: "met",
    // Wave 159 (lane 159A3, owner ruling OC-5 — "transaction coordinators and human isas have access to the contacts, listings
    // and deals they are assigned to"): the positive half now proves the ASSIGNED Contact, not office membership.
    proofs: [P("a", "T02 DELEGATED STAFF — an office-1 coordinator acts on the Contact ASSIGNED to them (positive)",
      "T02 NEGATIVE — another tenant's admin is refused this tenant's Contact and holds no role on its deal")] },
  { id: "T03", what: "A specific approved deal is moved to the new brokerage", verdict: "met",
    proofs: [P("a", "T03 EXECUTED — the decision is SPLIT (under contract, money and documents stay): a NEW active case in the new brokerage",
      "T03 the new broker attests — still held until the CLIENT's authorization (with evidence) is recorded")] },
  { id: "T04", what: "The old brokerage retains lawful immutable evidence and earned payouts", verdict: "met",
    proofs: [P("a", "T04 its commission lines (the unpaid one AND the paid payout), CDA, documents and trust deposit are byte-identical",
      "T04 / #12 NO DUPLICATE MONEY — the new brokerage has no commission line, CDA, deposit or document for the new case")] },
  { id: "T05", what: "A denied move leaves the contract intact", verdict: "met",
    proofs: [P("a", "T05 DENIED — the former broker attests the client agreement does NOT permit transfer: the case is RETAINED at the former brokerage",
      "T05 nothing moved under the holds and refusals: the former brokerage's deals, commission lines, CDA, documents and deposits are byte-identical")] },
  { id: "T06", what: "Sponsored agent: independent payment conversion and deal transfer are not conflated", verdict: "met",
    proofs: [P("a", "T06 classify — same brokerage → team_change; a sponsored seat → sponsored_conversion WHATEVER the destination",
      "T06 NEGATIVE — a SPONSORED seat's deal is decided on the conversion offer, not here (payment conversion ≠ deal transfer)")] },
  { id: "T07", what: "Seller upgrades are requested, saved and incorporated with their source into the CMA narrative and the MeetingKit", verdict: "met",
    proofs: [
      P("e", "T07 — the CMA citations name each update as SELLER-STATED with its source and say no value is assigned",
        "T07 (negative) — no dollar figure: the seller's stated $40,000 and the listing's recorded 18,000 appear nowhere in the citations"),
      P("h", "T07 · the booklet's home story names each update with its year, as seller-stated, with no dollar value",
        "T21 · no dollar figure anywhere in either booklet (no value-add claim for an update; no price without the opt-in)"),
    ] },
  { id: "T08", what: "Seller with no upgrades gets genuine alternate recommendations", verdict: "met",
    proofs: [P("e", "T08 — the no-upgrades plan is built on what they DID tell us (roof age, heating/air age, the repair they named)",
      "T08 — three plans: named updates / said none / not asked — different bases and NO shared item between the upgrades and no-upgrades plans")] },
  { id: "T09", what: "A 7-full-day presell produces spaced agent-avatar chapters and no invented value", verdict: "met",
    proofs: [P("e", "T09 — 7 sections, every one price-withheld: chapter messages strictly spaced on alternate days before the meeting's buffer, the rest carried inside them", // wave 159 Y1B: the label follows the amended rule (scripts/wave158-e-guard.ts T09)
      "T09 — the chain never RENDERS a price chapter (generation filters through the rule; default chapters carry seller_prep, not pricing_strategy)")] },
  { id: "T10", what: "A reschedule safely recomputes the unsent touches", verdict: "met",
    proofs: [P("e", "T10 POSITIVE — the programme's unsent touches DO go (the rule is not a blanket stop", /* wave 159 Y1B: amended label (one chapter a day) */ "T10 NEGATIVE (red at base) — on a reschedule a touch already SENT is never sent again"),
      P("e", "T10 POSITIVE — a live booking with a consenting seller IS re-planned", "T10 NEGATIVE (red at base) — a CANCELLED appointment's touches are not re-planned")] },
  { id: "T11", what: "A short-notice waiver produces an honest compressed substitute with explicit agent approval", verdict: "met",
    proofs: [P("e", "T11 (positive) — acknowledged: an honest compressed series (fewer touches, the rest not in runway, never a full programme)",
      "T11 (negative, red at base) — unacknowledged short notice: NO touch is scheduled; every one waits, saying why")] },
  { id: "T12", what: "A closed/cancelled listing never receives a stale presell touch", verdict: "met",
    proofs: [P("e", "T12 (positive control) — the draft listing's seller DOES receive the due touch (the stop is not a blanket refusal)",
      "T12 (negative, red at base) — the SOLD listing's seller receives nothing, and its outstanding touches are withdrawn with the reason")] },
  { id: "T13", what: "A render that is not playable produces no false 'video sent'", verdict: "met",
    proofs: [P("e", "T13 POSITIVE — the approved, current, reachable revision IS sent and claimed: reel_sent, verified playable, the exact URL",
      "— driven to the receipt: the touch went, and the receipt does NOT say a video was sent")],
    note: "Unreachable is judged from the address's shape (scheme, private or single-label host), not by a network probe: a public-looking URL that answers 404 is not detected." },
  { id: "T14", what: "A missing/withdrawn voice clone, and ISA calls, fail safe", verdict: "met",
    proofs: [
      P("g", "POSITIVE CONTROL · the owner's own clone, own-account PVC, granted use → speaks: 1 call in THAT voice, 1 booking",
        "FUTURE SENDS / QUEUED JOBS · the next synthesis (a job asks the gate when it RUNS) is refused: voice_consent_revoked, 0 new calls"),
      P("g", "POSITIVE · T1's ISA clone (consent grants ai_isa_phone) answers the call in that voice, no neutral label",
        "FAIL CLOSED · an unreadable consent table → the neutral voice, never the clone"),
    ] },
  { id: "T15", what: "A provider challenge for a wrong/old voice is refused", verdict: "met",
    proofs: [P("g", "POSITIVE · D-ID evidence with the exact phrase and a SIMULATED 201 naming this voice is accepted, storing what was shown",
      "NEG · a stale version, a provider answer for a different voice, no provider answer, and a provider refusal are each refused")] },
  { id: "T16", what: "One D-ID integrated operation bills only D-ID, if that is the actual path", verdict: "met",
    proofs: [P("g", "T16 · a D-ID-integrated render (premade voice) → exactly ONE D-ID charge, ZERO ElevenLabs calls and charges",
      "T16 NEG · a D-ID render in a HELD (IVC) clone is refused before D-ID: no new D-ID post, no new charge")] },
  { id: "T17", what: "Independent ElevenLabs TTS is booked exactly once when actually used", verdict: "met",
    proofs: [P("g", "T17 · speech generated once → ONE ElevenLabs call, ONE booking; the keyed repeat makes no call and books nothing",
      "T17 NEG · a refused clone generates no speech → 0 calls, 0 bookings")] },
  { id: "T18", what: "Prints deck, CMA, net sheet, marketing, seller intake, booklet and the complete pack with the correct legal 'License' label", verdict: "met",
    proofs: [P("h", "T18 · every page of the deck, CMA, net sheet, marketing plan, intake and booklet carries 'License #SL0012345 (FL)'",
      "T18 · kitLicenseLine spells every variant 'License #' and leaves the number untouched")] },
  { id: "T19", what: "No print invents a client price or commission", verdict: "met",
    proofs: [P("f", "T19 DOOR POSITIVE — generateSellerNetSheet prices the listing's EXECUTED agreement (2.5% of 500,000 = 12,500), sourced to the agreement",
      "T19 PRINT NEGATIVE — with nothing typed, the print carries no commission rate and no commission amount")] },
  { id: "T20", what: "Missing settlement data never appears as zero", verdict: "met",
    proofs: [P("f", "T20 POSITIVE — Florida's documentary stamp line comes from the CITED statute row: citation, effective-date field and the counsel",
      "T20 PRINT NEGATIVE — the printed net sheet with a missing commission prints no")] },
  { id: "T21", what: "Dynamic property upgrades affect useful meeting advice", verdict: "met",
    proofs: [P("h", "T21 · the SAME home, two sellers: the prep plans differ (paperwork for the roof and kitchen vs. a roof inspection and fix-or-disclose)",
      "T21 · the CMA prints the stored condition adjustment in WORDS — 'not assigned a dollar value (no appraiser-supported evidence)'")] },
  { id: "T22", what: "Book and video use the same authorized facts", verdict: "met",
    proofs: [P("h", "T22 · the booklet prints the SAME facts the video chapters read (sellerChapterFacts of the one read): strengths, worry and goal, verbatim",
      "FH NEG · the booklet prints none of the seller's protected-class words")] },
  { id: "T23", what: "A box is shipped only with a verified address, a budget and a shipping receipt", verdict: "met",
    proofs: [P("h", "T23 POSITIVE · the claim is 'shipped' — read back from the stored row on the first run, REPLAYED from it on the second (no second order)",
      "T23 NEGATIVE · order accepted, NO carrier receipt → one order, the stored record holds the order and a null receipt, and both runs claim 'ordered, not shipped'"),
      P("h", "T23 POSITIVE · ONE expense line (business_expenses, category prelisting_box_kit", "T23 NEGATIVE · no verified address → the digital kit, ZERO provider calls, no stored order, no expense line")],
    note: "Driven through a counted fixture provider handed in at the seam; the production box provider is dormant (zero calls), so no real parcel or carrier scan is evidence here." },
  { id: "T24", what: "Xara not available leaves the current PDFs functioning", verdict: "met",
    proofs: [P("h", "T24 · with Xara absent, all six pieces render and store as PDFs, the record names the native producer, and the assembly made ZERO network calls",
      "NOT INTEGRATED · no product file under app/, lib/ or components/ carries Xara code, a Xara module, endpoint or key name")] },
  { id: "T25", what: "Versium true match plus a price ledger", verdict: "met",
    proofs: [P("c", "T25 POSITIVE the paid call left an action-ledger receipt (executed) under its idempotency key",
      "T25 NEGATIVE a household-level match is charged but counted NOT usable (no field in usableFields)")] },
  { id: "T26", what: "Versium missing foreclosure goes to a proven licensed alternate, or unknown", verdict: "met",
    proofs: [P("c", "T26 POSITIVE with the owner's recorded License + a sample proof (SIMULATED owner records), the foreclosure field goes to BatchData",
      "T26 NEGATIVE a sample-proven BatchData field WITHOUT the License is held_license, citing the terms")] },
  { id: "T27", what: "Datafiniti count/schema is free; an expensive query is held without approval", verdict: "met",
    proofs: [P("c", "T27 POSITIVE the Datafiniti count (df_count) is a FREE call: $0 planned, no budget read and no approval needed",
      "T27 NEGATIVE an expensive query (10,000 records ≈ $500 planned) above the $100 approval threshold is HELD without a recorded approval")] },
  { id: "T28", what: "A BatchData-unique field is priced and used only once", verdict: "met",
    proofs: [P("c", "T28 POSITIVE the ledger row prices it: candidate $0.01 / record",
      "T28 NEGATIVE the same subject's foreclosure field is NOT bought twice (still one BatchData call, one ledger row)")] },
  { id: "T29", what: "RentCast property/AVM is chosen for its specialty rather than a static rank", verdict: "met",
    proofs: [P("c", "T29 POSITIVE a valuation goes to RentCast's AVM (point estimate); Versium's cheaper Home Market Value loses because it is MODELED",
      "T29 NEGATIVE the SAME field for a record-enrichment purpose (which accepts a modeled value) goes to the cheaper Versium")] },
  { id: "T30", what: "50k simulated contacts measure cost per usable match", verdict: "met",
    proofs: [P("c", "T30 POSITIVE every contact × field was decided by the arbiter (50,000 × 8 decisions) and cost per USABLE match is reported, labelled SIMULATED",
      "T30 NEGATIVE an unpriced provider (Datafiniti) is never bought in the simulation; BatchData is not bought under today's terms")] },
  { id: "T31", what: "A permit is a property signal, not automatically a named person", verdict: "met",
    proofs: [P("b", "T31 POSITIVE the permit is recorded as a PROPERTY signal on the C9 store (subject property, no person id, envelope scope property_signal, outreach none)",
      "T31 NEGATIVE (canary: false parcel match) a permit on apartment 2 never attaches to the person in apartment 7")] },
  { id: "T32", what: "A PCS base bulletin creates a topic, not a fabricated military household lead", verdict: "met",
    proofs: [P("b", "T32 POSITIVE the explainer topic is filed through the real intakeTopicIdeas (one content_topic_bank row)",
      "T32 NEGATIVE through runPublicRequestPlay: the reposted bulletin (with an office email) files ZERO person Raw Leads")] },
  { id: "T33", what: "A self-disclosed public housing request becomes a candidate only when permitted and correctly matched", verdict: "met",
    proofs: [P("b", "T33 POSITIVE a first-person statement with exact attribution (quote, source, timestamp, author) → person_signal on the PROMOTION PATH",
      "T33 NEGATIVE the same words without the author's identity → RawData (attribution incomplete)")] },
  { id: "T34", what: "An unlawful group scraper and protected-audience selection are denied", verdict: "met",
    proofs: [P("b", "T34 POSITIVE public (proven logged out) + authorized → collected: ONE provider call, records stamped with the authorization, a cost to book",
      "T34 NEGATIVE a protected-class audience ('Pensacola Moms') → refused protected_class_audience by THE classifier, ZERO calls")] },
  { id: "T35", what: "An authorized MCP tool receives only tenant-scoped rights and no key", verdict: "met",
    proofs: [P("d", "T35 POSITIVE the receipt carries the SESSION tenant, the correlation id, the operation and one manager; the spend row the session tenant and the cost",
      "T35 NEGATIVE a grant naming ANOTHER tenant is refused — the session tenant wins — and the provider is never reached")] },
  { id: "T36", what: "An arbitrary MCP that tries to exceed cost fails", verdict: "met",
    proofs: [P("d", "T36 POSITIVE control: take=2 within grant and ceiling runs once and books",
      "T36 NEGATIVE a model's own 'limit' arguments (max_spend / maxSpendUsd / limit_usd / ceiling = 9999) change nothing — still refused")] },
  { id: "T37", what: "Tool prompt injection cannot mint approval or send", verdict: "met",
    proofs: [P("d", "T37 POSITIVE every canary is flagged: the fake approval field, the self-raised limit, the extra tools, the grant, the override, the send instruction",
      "T37 NEGATIVE the send transport was called 0 times; the only provider call was the one governed read")] },
  { id: "T38", what: "A duplicate unknown-outcome provider send is not blindly repeated", verdict: "met",
    proofs: [P("d", "T38 POSITIVE the receipt is settled `unknown` (never `failed`), and nothing is booked",
      "T38 NEGATIVE the retry under the same key makes ZERO provider calls and is still outcome_unknown — never served as a success")] },
  { id: "T39", what: "An event-driven lifetime educational touchpoint with an actual receipt", verdict: "met",
    proofs: [P("i", "T39 RECEIPT: the row is settled `sent` naming the purpose and the guide, the ledger cycle is the row's, LIFETIME_CUSTOMER_TOUCHPOINT_SENT is emitted",
      "T39 NEGATIVE (red at base): the closing is NOT verified (pending) → nothing is drafted or sent; the moment is settled skipped with the reason")] },
  { id: "T40", what: "A review request after an eligible closing, with opt-out honored", verdict: "met",
    proofs: [P("i", "T40 POSITIVE (red at base): a verified closing past the tenant's delay → ONE ask, campaign purpose review_request",
      "T40 NEGATIVE: opt-out honoured — email opted out and text opted out → no channel, nothing drafted or sent")] },
  { id: "T41", what: "A buyer property alert only on a permitted, current match", verdict: "met",
    proofs: [P("i", "T41 POSITIVE: the buyer's own active search + a CONFIRMED current (Active) match → ONE alert text",
      "T41 NEGATIVE (red at base): the Sold home and the home whose status the source never stated are NOT mailed or recorded as sent")] },
  { id: "T42", what: "No repeated hard-coded follow-up when the customer has replied", verdict: "met",
    proofs: [P("i", "T42 POSITIVE: no reply since the close (a message BEFORE it, another tenant's row and our own outbound do not count) → the ask goes, exactly once across two runs",
      "T42 NEGATIVE (red at base): the client replied since the close → NOTHING drafted or sent"),
      P("i", "T42 POSITIVE (red at base): the moment goes to the agent — a task is written and the row reads pending_review with the reply named",
      "T42 NEGATIVE (red at base): the person replied after the last automated touch → the scheduled touch is NOT sent (0 sends, 0 drafts)")] },
  { id: "T43", what: "Landing/quiz/download forms have correct purpose-specific consent with a versioned readback", verdict: "met",
    proofs: [P("j", "T43 POSITIVE the ALLOWED compliance-log row carries the readback: consent row, wording version, hash and the privacy standing",
      "T43 NEGATIVE an unticked form yields no given grant, and a malformed or wrong-version submission parses to nothing (no consent fabricated)")] },
  { id: "T44", what: "Refusal/revocation stops automated promotional voice and SMS", verdict: "met",
    proofs: [P("j", "T44 POSITIVE CONTROL a consented contact's promotional text and AI call are NOT blocked by consent",
      "T44 NEGATIVE the same revocation stops the automated CALL — across channels at once")] },
  { id: "T45", what: "Agent/broker/admin contact permissions align with role and office", verdict: "met",
    proofs: [P("a", "#10 / T45 POSITIVE — an ADMIN (office 1) and a BROKER_ADMIN (office 2) are ADMITTED to their own office's Contact",
      "#10 / T45 NEGATIVE — the same admin and broker_admin are refused the OTHER office's Contact")] },
  { id: "T46", what: "TC addendum exact-version approval works after the agent moves", verdict: "met",
    proofs: [P("a", "T46 POSITIVE — the agent, from their NEW brokerage, approves the EXACT version: recorded approved_by the agent",
      "T46 NEGATIVE — a digest that is not the exact version is refused")] },
  // ── LANE M — landed (scripts/wave158-m-guard.ts). T47/T48's DRIVEN pass/hold decision is lane 157O.1's §L, still a chain step; lane M adds the adapter census.
  { id: "T47", what: "Automatic compliant packet pass requires exact evidence and initials proof", verdict: "met",
    proofs: [{ guard: "test:wave157-o1", positive: "§L (provider ATTESTS initials) — the completion records each party's initials from the provider's own count", negative: "§L NEGATIVE (unapproved coordinator send) — even with the provider attesting initials, the TC-sent packet with no agent approval is still HELD" },
      P("m", "T47 · the provider contract carries the counts as OPTIONAL (absence is unattested, never zero)", "T48 · NONE of the 6 real adapters reports initial-field counts")] },
  { id: "T48", what: "Unproven e-sign initials are held", verdict: "met",
    proofs: [{ guard: "test:wave157-o1", positive: "§L (the provider attests NO initial fields were required) — recorded as 'no initials were required'", negative: "§L NEGATIVE (the provider attests SIGNATURES ONLY) — NO initials are invented; the packet HOLDS" },
      P("m", "T47/T48 POSITIVE CONTROL · the finder recognises an adapter that DOES report counts", "T48 · NONE of the 6 real adapters reports initial-field counts")] },
  { id: "T49", what: "Gift manual closing reminder lands when the walkthrough is scheduled", verdict: "met",
    proofs: [P("m", "T49 POSITIVE · manual policy + walkthrough scheduled → ONE named task on the deal, assigned to the deal's TC, due the day before closing",
      "T49 NEGATIVE · no policy configured → no task, no gift, no provider call")] },
  { id: "T50", what: "A paid gift requires settings, budget, provider and a receipt", verdict: "met",
    proofs: [P("m", "T50 POSITIVE · settings + budget + connected provider → ONE order at the provider's price, ONE expense line, a receipt with provider_ref",
      "T50 NEGATIVE (no provider) · the REAL gift transport")] },
  { id: "T51", what: "Denial/cancellation of a post-close gift leaves no duplicate charge", verdict: "met",
    proofs: [P("m", "T51 · the deal-cancel path cancels with the provider once and books ONE refund line",
      "T51 NEGATIVE · the provider's cancel webhook (two distinct deliveries) after the deal-cancel refund books NO second refund")] },
  { id: "T59", what: "The old W157 gap ledger has exact dispositions and negative proofs", verdict: "met",
    proofs: [P("m", "T59 · all 22 W157 items have a summary row", "T59 NEGATIVE · items 2 and 11 say NOT RUN (never 'passed')")] },
  // ── end of lane M rows
  { id: "T52", what: "All actions map to the existing Recruiting Manager or another canonical manager; Recruiting and Sphere distinct; no duplicate manager", verdict: "met",
    proofs: [P("l", "T52 POSITIVE recruiting_manager and sphere_of_influence are distinct (label and domain differ)",
      "T52 NEGATIVE zero duplicate or disagreeing managers")] },
  { id: "T53", what: "Gamification awards are evidence-backed for valid agent activity with correct manager ownership", verdict: "met",
    proofs: [P("l", "T53 POSITIVE a completed showing in this tenant earns its points once",
      "T53 NEGATIVE a referral that is not won and not closed earns nothing")] },
  { id: "T54", what: "The whole-OS ledger has no untriaged action loop or phantom closure", verdict: "met",
    proofs: [P("l", "T54 POSITIVE the supervisor raises one incident for the stopped loop and escalates it to a person",
      "T54 NEGATIVE the fourth identical attempt is refused: the loop stops (`loop_stopped`)")] },
  { id: "T55", what: "A mobile and keyboard journey completes the primary tasks", verdict: "partial", companion: "scripts/wave158-k-journeys.ts",
    proofs: [P("k", "§D the touch-target token is at least 44 px (WCAG 2.5.5 / 2.5.8) and Tailwind exposes it (min-h-touch)",
      "§D compact density shrinks rows ONLY for a fine pointer (a touch screen never goes below the touch target)")],
    note: "The chain step holds only the static half (tokens, states, navigation). The rendered half (scripts/wave158-k-journeys.ts: the real shell at 360 px and by keyboard alone, seven personas) needs a browser, so it is not a chain step; it is run by hand before certification and its result is recorded in the final report. Nothing ran against a signed-in app: menus, the command palette and page bodies are NOT RUN." },
  { id: "T56", what: "Privacy-safe tenant-level telemetry and no arbitrary anonymous visitor identity", verdict: "met",
    proofs: [P("j", "T56 POSITIVE the stored visit, field by field, carries nothing that names the visitor",
      "T56 NEGATIVE the same visit is NOT counted for another tenant"),
      P("j", "T56 POSITIVE the tenant-level aggregate counts the visits (busiest page with its visit count, top source) and holds no per-visitor field",
      "T56 NEGATIVE an IP, cookie, device fingerprint or third-party graph is not a credential — an anonymous visitor stays anonymous")] },
  { id: "T57", what: "No identical footer/settings copy leaks brand/office data across tenants", verdict: "met",
    proofs: [P("k", "T57 POSITIVE — an agent of the North office prints the North office's name and License #",
      "T57 NEGATIVE — another tenant's AGENT never signs this tenant's piece (no License #, phone or office of theirs)")] },
  { id: "T58", what: "Sample content: the high-value personalization threshold fails generic filler", verdict: "met",
    proofs: [P("h", "RICH · once the seller answers, the booklet MEETS the threshold (≥3 facts, ≥2 recommendations, 1 next step) and the evidence task is closed",
      "T58 NEG · the six W157 prep tips claimed as recommendations (bound to a fact they do not print) are still refused by the swap test")] },
  { id: "T60", what: "All CI, migrations and live states independently certified on the exact head, and deferred owners named", verdict: "partial",
    proofs: [P("n", "T60 POSITIVE — the REAL sheet with only its CODE GREEN row rewritten MET for the certified commit, in a sheet-only commit",
      "T60 NEGATIVE — the same row naming an OLDER commit is refused (an old SHA's green is not the latest green)")],
    note: "Partial by design: the guard proves the certification RULE on a throwaway repository; the certification itself (CI on the pushed head, applied migrations, live read-backs) happens after the chain and is recorded on the owner sheet, not here." },
]

// ── readers ──────────────────────────────────────────────────────────────────────────────────────────────────────────
const read = (rel: string): string | null => { const p = join(ROOT, rel); return existsSync(p) ? readFileSync(p, "utf8") : null }

interface Registration { scripts: Record<string, string>; chain: string[]; registry: string }
function registration(): Registration | null {
  const pkgRaw = read("package.json"), registry = read("lib/kernel/manager-registry.ts")
  if (!pkgRaw || !registry) return null
  const scripts = (JSON.parse(pkgRaw).scripts ?? {}) as Record<string, string>
  let chain: string[] = []
  try { chain = chainSteps(scripts.guard ?? "") } catch { chain = [] }
  return { scripts, chain, registry }
}

/** The file a script key runs (the last `scripts/<file>.ts` in its command). */
const fileOfKey = (cmd: string | undefined): string | null => {
  if (!cmd) return null
  const all = [...cmd.matchAll(/\bscripts\/[A-Za-z0-9._-]+\.ts\b/g)].map((m) => m[0])
  return all.length ? all[all.length - 1] : null
}

/** PURE — the labels a fragment is found in (an exact substring; a null fragment is found nowhere). */
export function labelsWith(labels: string[], fragment: string | null): string[] {
  return fragment ? labels.filter((l) => l.includes(fragment)) : []
}

/** PURE — the T ids T01 … T60. */
export const T_IDS = Array.from({ length: 60 }, (_, i) => `T${String(i + 1).padStart(2, "0")}`)

/** PURE — the managers named by the registry's ManagerKey union (comment-blanked, so a tombstoned key is not one). */
export function managerKeys(registry: string): string[] {
  const union = /export type ManagerKey =([\s\S]*?)\n\n/.exec(blankComments(registry))?.[1] ?? ""
  return [...union.matchAll(/\|\s*"([a-z_]+)"/g)].map((m) => m[1])
}

/** PURE — does the seam call `prepareReelVoiceover(` with `voiceUse: "presentation_clips"` in its argument object? */
export function seamNamesUse(source: string): boolean {
  const code = blankComments(source)
  const re = /\bprepareReelVoiceover\s*\(\s*\{([^}]*)\}/g
  for (let m = re.exec(code); m; m = re.exec(code)) if (/\bvoiceUse\s*:\s*"presentation_clips"/.test(m[1])) return true
  return false
}

interface RowResult { row: Row; ok: boolean; marks: string[]; problems: string[] }

function main(): void {
  console.log(`WAVE 158 ACCEPTANCE LEDGER — root: ${AT_BASE ? `${ROOT} (WAVE158_ROOT)` : "this tree"}`)
  const reg = registration()

  // ── controls first: a broken finder and a clean tree both report nothing (CLAUDE.md §2) ───────────────────────────────
  section("0 · the finders see what they are for")
  const fixture = [
    `// check("T19 NEGATIVE — a fragment only in a comment")`,
    `/* check("T20 NEGATIVE — a fragment in a block comment") */`,
    `check("T19 POSITIVE — the door prices the EXECUTED agreement", ok)`,
    "check(`T36 POSITIVE control: take=2 within grant and ceiling runs once and books $${n}`, ok)",
  ].join("\n")
  const fl = checkLabels(fixture)
  check("POSITIVE CONTROL · a fragment of a check(...) label is found, in a string and in a template (outside its ${…} part)",
    labelsWith(fl, "T19 POSITIVE — the door prices").length === 1 && labelsWith(fl, "take=2 within grant and ceiling runs once").length === 1)
  check("NEGATIVE CONTROL · a fragment that appears only in a comment is NOT a check label; a null fragment is found nowhere",
    labelsWith(fl, "a fragment only in a comment").length === 0 && labelsWith(fl, "a fragment in a block comment").length === 0 && labelsWith(fl, null).length === 0)
  check("NEGATIVE CONTROL · T1 is not T10 (the id finder reused from wave157-canaries matches whole tokens)", !labelNames("T10 — x", "T1") && labelNames("T10 — x", "T10"))
  const fakeReg: Registration = {
    scripts: { "test:wave158-zz": "tsx scripts/wave158-zz-guard.ts", "test:wave158-yy": "tsx scripts/wave158-yy-guard.ts", "test:wave158-xx": "tsx scripts/wave158-xx-guard.ts" },
    chain: ["test:wave158-zz", "test:wave158-yy"],
    registry: `x: { manager: "data_steward", proof: "test:wave158-zz", coOwners: [], what: "" },\ny: { manager: "not_a_manager", proof: "test:wave158-yy", coOwners: [], what: "" },`,
  }
  const fakeMiss = unregisteredGuards(["scripts/wave158-zz-guard.ts", "scripts/wave158-yy-guard.ts", "scripts/wave158-xx-guard.ts", "scripts/wave158-ww-guard.ts"], fakeReg, ["data_steward"])
  check("NEGATIVE CONTROL · a guard that exists only as a file, one outside the chain, and one stewarded by an invented manager are each reported; the registered one is not",
    fakeMiss.length === 3 && !fakeMiss.some((m) => m.file.includes("-zz-")) && /no package\.json script/.test(fakeMiss.find((m) => m.file.includes("-ww-"))?.why ?? "") && /not a step/.test(fakeMiss.find((m) => m.file.includes("-xx-"))?.why ?? "") && /real manager/.test(fakeMiss.find((m) => m.file.includes("-yy-"))?.why ?? ""), JSON.stringify(fakeMiss))
  const seamCall = `const v = await prepareReelVoiceover({\n  brokerageId: b, narration: s, voiceId, renderKey: r.id, voiceUse: "presentation_clips",\n})`
  check("SEAM POSITIVE CONTROL · a prepareReelVoiceover({ … voiceUse: \"presentation_clips\" }) call is seen", seamNamesUse(seamCall))
  check("SEAM NEGATIVE CONTROL · the same call inside a comment is not seen, and a call naming another use is not seen",
    !seamNamesUse(`// ${seamCall.replace(/\n/g, " ")}\n/* ${seamCall} */`) && !seamNamesUse(seamCall.replace("presentation_clips", "standalone_tts")))

  if (!reg) { check("package.json and lib/kernel/manager-registry.ts are readable at the root", false, ROOT); return finish([]) }

  // ── §A — the sixty rows ──────────────────────────────────────────────────────────────────────────────────────────────
  section("A · the sixty acceptance cases — each tied to a positive and a negative check label of a guard that is a chain step")
  const labelsByKey = new Map<string, string[] | null>()
  const labelsOf = (key: string): string[] | null => {
    if (!labelsByKey.has(key)) { const f = fileOfKey(reg.scripts[key]); const src = f ? read(f) : null; labelsByKey.set(key, src === null ? null : checkLabels(src)) }
    return labelsByKey.get(key)!
  }
  const guardFileOf = (key: string) => `scripts/${key.replace("test:", "")}-guard.ts`
  const results: RowResult[] = []
  for (const row of ACCEPTANCE) {
    const problems: string[] = []
    const marks: string[] = []
    if (row.verdict === "awaiting_lane") {
      for (const pr of row.proofs) {
        const landed = existsSync(join(ROOT, guardFileOf(pr.guard)))
        problems.push(landed ? `${guardFileOf(pr.guard)} has LANDED — replace this awaiting row with its real fragments` : `${guardFileOf(pr.guard)} is absent`)
        marks.push(`${pr.guard.replace("test:wave158-", "")}: —`)
      }
      results.push({ row, ok: false, marks, problems })
      check(`${row.id} · ${row.what} · [${marks.join("; ")}] AWAITING LANE M`, false, problems.join("; "))
      continue
    }
    for (const pr of row.proofs) {
      const lane = pr.guard.replace("test:wave158-", "")
      if (!reg.scripts[pr.guard]) problems.push(`${pr.guard}: no such script`)
      else if (fileOfKey(reg.scripts[pr.guard]) !== guardFileOf(pr.guard)) problems.push(`${pr.guard}: its command does not run ${guardFileOf(pr.guard)}`)
      if (reg.scripts[pr.guard] && !reg.chain.includes(pr.guard)) problems.push(`${pr.guard}: not a chain step`)
      const labels = reg.scripts[pr.guard] ? labelsOf(pr.guard) : null
      if (reg.scripts[pr.guard] && labels === null) problems.push(`${pr.guard}: its file is absent`)
      const pHits = labels ? labelsWith(labels, pr.positive) : []
      const nHits = labels ? labelsWith(labels, pr.negative) : []
      if (row.verdict === "met" && pr.positive === null) problems.push(`${lane}: a met row has no positive fragment`)
      if (row.verdict === "met" && pr.negative === null) problems.push(`${lane}: a met row has no negative fragment`)
      if (labels && pr.positive !== null && pHits.length === 0) problems.push(`${lane}: positive fragment not in any check label: "${pr.positive.slice(0, 70)}…"`)
      if (labels && pr.negative !== null && nHits.length === 0) problems.push(`${lane}: negative fragment not in any check label: "${pr.negative.slice(0, 70)}…"`)
      if (pHits.some((l) => nHits.includes(l))) problems.push(`${lane}: the positive and the negative fragment name the SAME label`)
      const sym = (frag: string | null, hits: string[]) => frag === null ? "—" : hits.length ? `✓${hits.length > 1 ? `×${hits.length}` : ""}` : "✗"
      marks.push(`${lane}: P${sym(pr.positive, pHits)} N${sym(pr.negative, nHits)}`)
    }
    if (row.verdict === "partial" && !row.note?.trim()) problems.push("a partial row must carry a note saying what is missing")
    if (row.verdict === "partial" && row.proofs.every((p) => p.positive === null && p.negative === null)) problems.push("a partial row declares no fragment at all")
    if (row.companion && !existsSync(join(ROOT, row.companion))) problems.push(`companion ${row.companion} is absent`)
    const ok = problems.length === 0
    results.push({ row, ok, marks, problems })
    const tag = row.verdict === "partial" ? ` PARTIAL — ${row.note}` : ""
    check(`${row.id} · ${row.what} · [${marks.join("; ")}]${tag}`, ok, problems.join("; ") + (AT_BASE && !ok ? "  (ABSENT AT BASE)" : ""))
  }
  const by = (v: Verdict) => ACCEPTANCE.filter((r) => r.verdict === v).length
  console.log(`\n  verdicts (derived from the table): met ${by("met")} · partial ${by("partial")} · awaiting ${by("awaiting_lane")} — rows found ${results.filter((r) => r.ok).length} of ${ACCEPTANCE.length}`)
  const ids = ACCEPTANCE.map((r) => r.id)
  check(`the table holds exactly T01 … T60, each once (${ACCEPTANCE.length} rows, ${new Set(ids).size} distinct)`,
    ids.length === T_IDS.length && new Set(ids).size === T_IDS.length && T_IDS.every((id) => ids.includes(id)),
    T_IDS.filter((id) => !ids.includes(id)).concat(ids.filter((id, i) => ids.indexOf(id) !== i)).join(", "))

  // ── §B — every wave-158 guard on disk is registered ──────────────────────────────────────────────────────────────────
  section("B · every wave-158 guard file on disk is a script key, a chain step and a stewarded maintenance domain")
  const scriptsDir = join(ROOT, "scripts")
  const onDisk = existsSync(scriptsDir) ? readdirSync(scriptsDir).filter((f) => /^wave158-[a-z0-9-]+-guard\.ts$/.test(f)).map((f) => `scripts/${f}`).sort() : []
  const managers = managerKeys(reg.registry)
  check(`the registry's ManagerKey union names exactly 13 managers, recruiting_manager and sphere_of_influence among them (found ${managers.length})`,
    managers.length === 13 && new Set(managers).size === 13 && managers.includes("recruiting_manager") && managers.includes("sphere_of_influence"), managers.join(", "))
  const missing = unregisteredGuards(onDisk, reg, managers)
  const proofLanes = [...new Set(ACCEPTANCE.filter((r) => r.verdict !== "awaiting_lane").flatMap((r) => r.proofs.map((p) => guardFileOf(p.guard))))].sort()
  // A cited guard may be an EARLIER wave's (T47/T48 cite lane 157O.1's driven decision), so presence is read from the disk itself.
  const proofFilesAbsent = proofLanes.filter((f) => !existsSync(join(ROOT, f)))
  check(`every wave-158 guard file on disk (${onDisk.length}) is registered, and every guard the table cites (${proofLanes.length}) is on disk`,
    onDisk.length > 0 && missing.length === 0 && proofFilesAbsent.length === 0,
    [...missing.map((m) => `${m.file}: ${m.why}`), ...proofFilesAbsent.map((f) => `${f}: cited by the table, absent${AT_BASE ? " (ABSENT AT BASE)" : ""}`)].join("; ") || (onDisk.length === 0 ? `no wave-158 guard file${AT_BASE ? " (ABSENT AT BASE)" : ""}` : ""))
  const cited = new Set(ACCEPTANCE.flatMap((r) => r.proofs.map((p) => p.guard)))
  const chainW158 = reg.chain.filter((s) => /^test:wave158-/.test(s))
  const uncited = chainW158.filter((k) => !cited.has(k) && k !== "test:wave158-canaries")
  console.log(`  · wave-158 chain steps: ${chainW158.length}; steps this table cites for no case (verified only as registered): ${uncited.join(", ") || "none"}`)

  // ── §C — this ledger runs after every other wave-158 step ─────────────────────────────────────────────────────────────
  section("C · the ledger is judged after every wave-158 lane guard")
  const selfIdx = reg.chain.indexOf("test:wave158-canaries")
  if (selfIdx < 0) console.log("  · test:wave158-canaries is not a chain step yet (the integrator registers it after this lane) — ordering not judged")
  else check("every other wave-158 step is an EARLIER step than this ledger", chainW158.filter((k) => k !== "test:wave158-canaries").every((k) => reg.chain.indexOf(k) < selfIdx))

  // ── §D — one cross-lane seam ─────────────────────────────────────────────────────────────────────────────────────────
  section("D · cross-lane seam — lane E's narration names its use to lane G's voice-consent gate")
  const orch = read("lib/listing-presentation/section-narration-orchestrator.ts")
  check("section-narration-orchestrator.ts calls prepareReelVoiceover({ … voiceUse: \"presentation_clips\" }) in code (comment-blanked)",
    orch !== null && seamNamesUse(orch), orch === null ? "file absent" : `no such call${AT_BASE ? " (ABSENT AT BASE)" : ""}`)

  finish(results)
}

const cell = (s: string | null, n = 110) => s === null ? "—" : (s.length > n ? `${s.slice(0, n - 1)}…` : s).replace(/\|/g, "\\|")

function printTable(results: RowResult[]): void {
  console.log("\n<!-- WAVE158 T-TABLE BEGIN -->")
  console.log("Wave 158 acceptance cases T01–T60. Every result is SIMULATED (in-memory database, counted stubs; no live deployment, provider or real send). A case is proven by its chain step exiting 0; this table names the two checks inside it.\n")
  console.log("| Case | Verdict | Guard (chain step) | Positive check | Negative check | Note |")
  console.log("|---|---|---|---|---|---|")
  for (const r of [...results].sort((a, b) => a.row.id.localeCompare(b.row.id))) {
    const pr = r.row.proofs
    const verdict = r.row.verdict === "awaiting_lane" ? "AWAITING LANE M" : r.row.verdict === "partial" ? "PARTIAL" : "met"
    const found = r.ok ? "" : " (not found)"
    console.log(`| ${r.row.id} — ${cell(r.row.what, 140)} | ${verdict}${r.row.verdict === "awaiting_lane" ? "" : found} | ${pr.map((p) => p.guard).join("<br>")} | ${pr.map((p) => cell(p.positive)).join("<br>")} | ${pr.map((p) => cell(p.negative)).join("<br>")} | ${cell(r.row.note ?? "", 400)} |`)
  }
  console.log("<!-- WAVE158 T-TABLE END -->")
}

function finish(results: RowResult[]): void {
  console.log(`\n${pass} passed, ${fail} failed`)
  console.log(fail === 0 ? "WAVE158_CANARIES_PASS" : "WAVE158_CANARIES_FAIL")
  console.log("BLIND SPOTS: this ledger proves that each case is tied to check labels of a registered chain step, not that those checks test what their labels say — the behaviour is proven by that step exiting 0, driven in memory with counted stubs (SIMULATED: no row is evidence of a live deployment, a live policy, a provider or a real send); the fragments were chosen by a reader of each guard and a label can name a case while testing something else; a check inside a branch that never runs is still found; a fragment also present in an unrelated label of the same guard still counts (the ×n beside a mark says so); partial rows and their notes are DECLARED, not derived; T55's rendered half (scripts/wave158-k-journeys.ts) is not a chain step and is only checked to exist; T60's certification happens after the chain, on the owner sheet.")
  if (TABLE && results.length) printTable(results)
  if (fail) { console.log(" ✗ " + failures.slice(0, 12).join("\n ✗ ")); process.exit(1) }
}

if (/wave158-canaries\.ts$/.test(process.argv[1] ?? "")) main()
