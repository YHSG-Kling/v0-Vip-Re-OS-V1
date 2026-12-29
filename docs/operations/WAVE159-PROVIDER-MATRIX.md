# Wave 159 — provider licence, cost and coverage matrix

**Status: FILLED by lane 159O2 (PASS 2) on 2026-12-07** from `WAVE159-PROVIDER-PILOT.md` (lane 159H, prices read 2026-12-04) and the provider table of `WAVE159-OWNER-ACTION-SHEET.md` (prices read 2026-12-03 and 2026-12-04). Lane 159O2 read no vendor page, signed up for nothing, and made no call: a price below is a copy, with its read date. Nothing here has been bought and nothing here authorizes a charge. Every row in this matrix reads NOT MET on licensing until the owner records the licence or contract (register OI-18, OI-20, OI-30 and the Step 10 rows of the owner sheet).

## 1. How to read the matrix

- **Price word.** PUBLISHED means the vendor's own page showed it on the date given. UNKNOWN means no public price exists or the page was not reachable that day; the matrix never fills it with a guess. ASSUMED means a number chosen to show arithmetic; the pilot document uses it only for match, fill and accuracy rates, so every cost computed from them is a lower bound.
- **Licence word.** RECORDED means the rights are written in `PROVIDER_CONTRACTED_RIGHTS`. HELD means a licence forbids the purpose or the rights are unverified, so the code refuses. AWAITING OWNER means the owner has not signed or recorded it. "Configured" (a key is set) is never "connected" and never "licensed".
- **The pilot.** Refused until the owner writes a dollar cap: `FIELD_PILOT_DESIGN.dollarCapUsd` is blank in code and `authorizeFieldPilot` refuses a cap typed by anyone else, or by a model. The $250 in the pilot document is a suggestion for the owner to accept, change or refuse; it is not set anywhere.
- **Three mortgage figures stay apart:** recorded mortgage, estimated balance and current payoff (pilot §2). A payoff is never bought from a data provider; the arbiter returns no provider for it.
- **Capabilities, not vendors (Architectural law 3).** Callers ask for a capability and the router picks the provider; this matrix is the owner's view of the providers behind the router, not a list for callers.

## 2. Property and mortgage data providers

| Provider | What it gives | Published price (read date) | Licence state | Coverage | Status |
|---|---|---|---|---|---|
| RentCast | property record, home value (AVM), market statistics, HOA, deed history | $0.074 per request; Foundation plan $74 a month (PUBLISHED, 2026-12-03 and 2026-12-04) | rights on record per the pilot document; the allowed spend past plan-included requests is the owner's (the "up to 100 successful calls" in decision D27 is a planning ceiling, not permission) | match rate ASSUMED, not measured | NOT MET on the cap |
| Versium | financial output (recorded amount, date, loan type, loan-to-value), contact append | $0.05 per record asked for; credits from $250 (PUBLISHED, 2026-12-03; credit table host unreachable 2026-12-04) | HELD: the REACH data licence is not public; whether mortgage, lender and LTV are recorded or modelled is unknown (treated as modeled-or-unknown provenance); display, storage and AI terms need written confirmation | ASSUMED | NOT MET: terms not found |
| BatchData | property data, skip trace, phone and DNC checks | plans from $1,000 a month (PUBLISHED, 2026-12-03); about $0.01 a record at full use by the pilot's arithmetic | HELD: its public licence allows internal business use only and forbids third-party AI processing without written approval, so the "legally usable" factor is 0; value returns only with the Reseller Addendum (§6.25) and the §32 AI approval | ASSUMED | NOT MET: property data held in code |
| PeopleData | people data | UNKNOWN | its Acceptable Data Use terms are not recorded | UNKNOWN | NOT MET |
| RealEstateAPI | loans and liens, involuntary-liens add-on | pay-as-you-go $0.10 per property, no minimum; Starter $599 a month (PUBLISHED, 2026-12-04); involuntary liens from $0.50 a lookup (published lower bound) | no adapter; a reviewed change and an owner decision | field names unverified | not integrated |
| PropertyRadar | loans, liens, equity, vacancy, pre-foreclosure | Solo $119 a month for 10,000 exports, about $0.0119 each (PUBLISHED, 2026-12-04, holds only at about 10,000 a month or more) | HELD: partner and embedding rights unverified | field keys not read | not integrated |
| ATTOM | loan model, foreclosure data | UNKNOWN (quote) | not read | not read | not integrated |
| Melissa | deed and property data | $0.0176 per record on the annual plan (PUBLISHED, 2026-12-04) | not read | field keys not read | not integrated |
| Datafiniti | property and lien data | UNKNOWN (the pricing page returned HTTP 404 on 2026-12-04) | price list, billing terms and display licence missing | UNKNOWN | NOT MET |
| HouseCanary | home value | $0.05 per successful call plus $199 a month (PUBLISHED, 2026-12-04); cheaper than RentCast only above about 8,300 calls a month | not read | API reference did not render | not integrated |
| Shovels | building permits | $0.02396 per permit record at full use, $599 a month floor (PUBLISHED, 2026-12-04) | not read | panhandle coverage unconfirmed | not integrated |
| Florida DOR assessment roll (NAL) | owner, mailing, absentee derivation (Florida only) | $0, a public record | public record | Florida only, refreshed yearly | not loaded |
| County recorders (Okaloosa, Santa Rosa, Escambia, Walton) | the recorded document, ground truth | UNKNOWN (bulk prices are not published) | public record | whether each index carries the loan amount is unconfirmed | ground truth for the pilot |
| Loan servicer's payoff statement | the only current payoff | $0 data cost; any fee is the servicer's | requested with the seller's written authorization (Regulation Z §1026.36(c)(3)) | per loan | never bought from a data provider |

## 3. Contact enrichment providers

| Provider | What it gives | Published price (read date) | Licence state | Status |
|---|---|---|---|---|
| Versium contact append | phone and email | $0.05 each (PUBLISHED, 2026-12-04) | as in section 2; consent and DNC rules apply before any outreach | NOT MET |
| FTC Do Not Call registry | DNC scrub | first five area codes free, then $85 per area code a year for fiscal 2027 (PUBLISHED, 2026-12-04) | each brokerage holds its own registry access; how the platform scrubs for tenants is a question for counsel | counsel |
| TCPA litigator list | litigator flag | UNKNOWN (the list's pricing page refused the request, HTTP 403) | BatchData's flag at $0.02 per match is PUBLISHED but held by its licence | request a quote |
| Social-source signals (lane 159B) | public-source signals | not applicable | one owner-recorded authorization per public source; a source authorization is not a consumer consent; none recorded | NOT MET |

## 4. Voice, avatar and video providers

| Provider | What must be recorded | Published price (read date) | Status |
|---|---|---|---|
| D-ID | the plan terms (whether integrated ElevenLabs voices are included), the invoices showing ElevenLabs-through-D-ID speech, whether the spoken consent phrase suffices for an uploaded agent voice, whether the consent audio is retained | UNKNOWN | NOT MET |
| ElevenLabs (direct) | whether an external key is used at all; whether a voice owner's shared voice is usable through the API; the Instant clone path stays held (`IVC_OWNER_DECISION` is "held"); provider-side voice deletion is not implemented, so a person's task is written instead | UNKNOWN | NOT MET |
| Remotion | that the Automators company licence fits server-side renders per tenant; real render hosting | $100 a month minimum on Automators (PUBLISHED, 2026-12-03) | NOT MET |
| Meta (Pages publishing) | app approval for the pages and Instagram publish scopes | not applicable | NOT MET |
| LiveKit and the voice path | not a Wave 159 provider decision; no contract is recorded here | UNKNOWN | not assessed |

An avatar or voice test spends provider credit only inside a budget the owner sets (owner sheet Step 12). The provider call budget in the nightly chain is zero.

## 5. Design and print providers

| Provider | What must be recorded | Published price (read date) | Status |
|---|---|---|---|
| Lob (or another print and mail provider) | the tenant setting's budget, a contracted provider, and the rule that a kit ships only to an address checked before shipping | postcards from $0.615 (PUBLISHED, 2026-12-03) | NOT MET: no paid print, mail or render until then |
| Xara (if wanted) | five open questions: Client API and Server Export API availability, partner key terms, seat rights, embed sign-on, template pricing and data terms | custom pricing, UNKNOWN | NOT MET: not contracted; no Xara code is in the product, and every PDF still renders without it |
| Closing-gift provider | a gift contract, the per-gift budget and overall cap, and whether the platform plan-tier vendor ceiling applies to a tenant-paid gift | UNKNOWN | NOT MET |
| DocuSign (initials tabs) | a live account that reports initials tabs; until then an addendum with initial fields waits for a reviewer's initials check | not applicable | NOT MET |
| IDX Broker and media rights | the live saved-property row shape and the IDX photo rights | not applicable | NOT MET |
| USPS direct mail and settlement vendors | contracts carried from the Wave 156 packet | UNKNOWN | NOT MET |

## 6. What the owner signs before any paid call

Each is a register row on the owner sheet (Step 10) and none is recorded as of 2026-12-07:

1. The dollar cap and the cap decision, with role, date and basis recorded beside it. The pilot's suggested $250 covers, at ASSUMED match rates, about $186.49 across RentCast, Versium and RealEstateAPI (pilot §5), with the remainder as headroom.
2. Each vendor's written SaaS display, storage and AI-processing rights in `PROVIDER_CONTRACTED_RIGHTS`: Versium contract terms, BatchData's Reseller Addendum and §32 approval, PropertyRadar's partner rights.
3. The activation of each arm's credential in `PROVIDER_CONNECTION_ACTIVATIONS`.
4. The pass threshold for each success metric.
5. Each new integration (RealEstateAPI, PropertyRadar, the Florida NAL roll, county recorder feeds) as a reviewed change and an owner decision. Lane 159H wired none.

**Blind spots.** Every match, fill and accuracy rate is ASSUMED until the pilot measures it, so each cost is a lower bound. Vendor field names for RealEstateAPI, PropertyRadar, Melissa and ATTOM come from vendor prose, not JSON keys. Volume tiers are not modelled per vendor. Prices change: a copy dated 2026-12-03 or 2026-12-04 is not a price today, and the owner re-reads the vendor page on the day of signing.
