# Wave 159 — Provider field waterfall, mortgage amounts and the provider pilot (lane 159H)

Prepared 2026-12-04. Research came only from public pricing, documentation and coverage pages: no sign-up, no trial key, no API
call and no provider MCP tool. Nothing in this document has been bought. A price below is the vendor's **published** price unless
it is marked **ASSUMED** (a number we picked to show the arithmetic) or **quote** (no public price exists).

The owner asked (2026-12-04): *"if we are not getting what we are looking for like mortgage amounts, then you need to figure out
which provider (it may be one we have listed or there is another that we haven't looked at) will give us what we need and low
costing."*

## 1. The answer in short

- **Today, with no new integration**, the cheapest adequate source for the **recorded mortgage amount** is the Versium financial
  output. It is already wired and costs a published **$0.05 per record asked for**. It also gives the date, the loan type and the
  loan-to-value. Before Versium values are shown to tenants or passed to AI, Versium has to confirm the SaaS display, storage and AI
  terms in writing.
- **If you approve one new integration**, the lowest published full-use price for loans and liens is **PropertyRadar Solo,
  about $0.0119 per exported record** ($119 a month for 10,000 exports). That price holds only at about 10,000 exports a month or
  more. PropertyRadar's partner and embedding rights are unverified, and its field names were not read.
- **For a small volume with no commitment**, RealEstateAPI pay-as-you-go costs **$0.10 per property**, with no minimum.
- **At the pilot's scale (about 1,000 a month), Versium stays the cheapest** for amount, date and loan type.
- **Ground truth is the county recorder.** Every provider's recorded-mortgage value is checked against the clerk's document.
- **A current payoff is never bought from anyone.** It comes only from the loan servicer's payoff statement, requested with the
  seller's written authorization. The product now refuses to buy one, even when a data row claims to have it.
- **BatchData has the cheapest headline price but is not usable today.** Its plan works out to about $0.01 a record at full use.
  Its public License allows internal business use only and forbids third-party AI processing without written approval. Under the
  effective-cost formula its "legally usable" factor is therefore **0**, so it is never the cheapest *adequate* source. Its value
  returns only if you sign the Reseller Addendum and the §32 AI approval.

## 2. Three mortgage figures — never one in place of another

| Figure | What it is | Where it may come from | It is never… |
|---|---|---|---|
| **Recorded mortgage** | The loan as originated: amount, recording date, lender, loan type, how many liens are open | The county recorder's document, or a data provider's copy of the public record | Shown as what is owed today, or as a payoff |
| **Estimated balance** | What is probably still owed, plus the equity and loan-to-value built on it | The recorded terms run forward on an amortization schedule, or a provider's model — always labelled an estimate | Shown as a payoff, or used as the payoff on a net sheet |
| **Current payoff** | What it takes to release the lien today | Only the servicer's payoff statement, with the seller's written authorization (Regulation Z §1026.36(c)(3): the servicer sends an accurate total within seven business days of a written request from the consumer or someone acting for them) | Bought from a data provider, or estimated |

In code, `MORTGAGE_FIGURE_OF_FIELD` classifies each field and `describeMortgageFigure` writes its label. Every source in a field's
waterfall carries the label its own value would have, so the three figures stay apart source by source: every recorded or
estimated label ends "Not a payoff.", and only the servicer's statement is labelled a payoff. The arbiter, `decideFieldProvider`, returns *no provider* for a payoff. There is one amortization
formula for an estimate: `remainingBalance` in `lib/charts/explainer-diagram.ts`.

## 3. How cost is compared: effective cost per usable record

```
effective cost = (data usage + fixed / minimums / rights per attempt + failed lookups per attempt)
                 ÷ (match × fill × accuracy × freshness × legally usable)
```

With no fixed cost and every other factor at 1, this reduces to *price ÷ (match rate × fill rate × accuracy)*. The formula lives in
one function, `fieldEffectiveCost`. The older `effectiveCostPerUsableRecord` now calls it, and the guard confirms every figure it
returned before is unchanged.

Each input carries a label saying where its number came from:

- **published**: the price, units, plan floor, and the License (a License that forbids the purpose sets legally usable to 0).
- **measured**: match, fill and accuracy, once the pilot has at least 30 attempts on the ledger.
- **assumed**: everything not yet measured. These inputs default to 1, so a cost built on them is a **lower bound**.

The console labels every source on two counts, both derived from the formula's own inputs rather than typed by hand:

- **price**: *published* (the vendor's own page), *unknown* (no public price; never a guess), or *no charge* (a value already on
  file, or the tenant's own MLS / IDX feed). No waterfall price is labelled *measured*: a measured price comes only from a pilot run,
  where it is what was actually booked.
- **coverage**: *measured* only when the ledger holds at least 30 attempts for that provider and field; otherwise *assumed*.

A plan floor adds only its **shortfall** at the planned volume, because a price such as "$599 ÷ 30,000 credits" already includes the
plan. For example, RealEstateAPI Starter costs $0.599 a record at 1,000 a month but $0.019967 at 30,000. The exception is a floor
that is a fee charged on top of per-call prices, such as HouseCanary's $199-a-month Teams plan. That fee is spread over the volume
in full.

## 4. Recommendation per field (the owner's list)

Where no volume is given, a cost is a lower bound at full use (all rates ASSUMED at 1). "Today" is the only thing the product may
spend on. Every other source here has no adapter and makes zero calls.

| Question (purpose) | Figure | Today — what may be bought | Cheapest adequate if integrated | Recommendation |
|---|---|---|---|---|
| Owner name and mailing (enrichment) | — | RentCast property record $0.074 per request (published; rights on record) | Florida DOR NAL tax roll $0 (public record, Florida only, refreshed yearly) | Load the free NAL roll for Florida parcels; use RentCast for other states and fresher mail addresses |
| Recorded mortgage amount (enrichment) | Recorded | Versium financial $0.05 per record (published) | PropertyRadar Solo $0.0119 per export at full use (published; rights unverified); at 1,000 a month Versium stays cheapest | Pilot Versium against the county record now; get PropertyRadar's rights in writing before any integration |
| Mortgage date (enrichment) | Recorded | Versium financial $0.05 (published) | RealEstateAPI Starter $0.019967 at full use (published; $599 a month floor) | Versium until volume passes about 30,000 a month |
| Lender name (enrichment) | Recorded | none — Versium carries it only in the full-demographic output ($0.15 published, not wired) | PropertyRadar $0.0119 at full use (published); RealEstateAPI pay-as-you-go $0.10 at 1,000 a month (published, no minimum) | Test RealEstateAPI pay-as-you-go in pilot phase 2; do not wire Versium full demographic at three times the price |
| Loan type (enrichment) | Recorded | Versium financial $0.05 (published) | RealEstateAPI Starter $0.019967 at full use (published) | Versium |
| Open lien count (enrichment) | Recorded | none | PropertyRadar $0.0119 at full use (published; field key unread); county recorder (quote) as ground truth | Derive it from the recorder's mortgages minus satisfactions in the pilot; buy only after a sample proves a vendor's count |
| Estimated balance (enrichment) | Estimated | none (no verified source) | ATTOM loan model (quote) | Label any figure an estimate. Computing one from recorded terms needs an ASSUMED rate and term — show it as an estimate, never as a payoff |
| Equity (enrichment) | Estimated | none | PropertyRadar $0.0119 at full use (published; estimate) | As estimated balance |
| Loan-to-value (enrichment) | Estimated | Versium financial $0.05 (published) | same | Versium, labelled an estimate |
| Current payoff | Payoff | never bought | the servicer's payoff statement ($0 data cost; any fee is the servicer's, published rule) | Request it from the servicer with the seller's signed authorization |
| Home value (valuation) | — | RentCast AVM $0.074 per request (published; a point estimate) | HouseCanary $0.05 per successful call plus $199 a month (published) — cheaper than RentCast only above about 8,300 calls a month | Keep RentCast |
| Rent estimate (valuation) | — | none — the RentCast rent door was retired | RentCast long-term rent $0.074 (published; same vendor and terms) | Reopen the RentCast rent door before adding a vendor |
| Building permits (enrichment) | — | none | Shovels $0.02396 per permit record at full use (published; $599 a month floor; panhandle coverage unconfirmed) | Confirm county coverage before anything else |
| MLS status and history (enrichment) | — | none bought | the tenant's own MLS / IDX feed, free under the tenant's MLS license | Use the feed; RentCast sale listings ($0.074 published) need a sample first |
| Phone and email (enrichment) | — | Versium contact append $0.05 each (published) | same | Versium; consent and DNC rules apply before any outreach |
| Do Not Call (compliance) | — | none | FTC registry: first five area codes free, then $85 per area code a year in fiscal 2027 (published) | Each brokerage holds its own registry access; counsel confirms how the platform scrubs for tenants |
| TCPA litigator (compliance) | — | none | no verified price (quote — the list's pricing page refused the request); BatchData's flag $0.02 per match (published) is held by its License | Request a quote |
| Vacancy (enrichment) | — | none | PropertyRadar $0.0119 at full use (published; field key unread) | After the rights are in writing |
| Absentee owner (enrichment) | — | none | Florida NAL roll $0 (public record; derived: mailing address differs from the parcel and no homestead) | Derive it from the NAL roll |
| Pre-foreclosure (enrichment) | — | none | PropertyRadar $0.0119 at full use (published); county lis pendens (quote) as ground truth | Recorder first; PropertyRadar after the rights are in writing |
| HOA fee (enrichment) | — | RentCast property record $0.074 (published) | the tenant's own MLS feed $0 (free, the association fee field) | Read the MLS feed first; RentCast when the listing is not on it |
| Deed and transfer history (enrichment) | — | RentCast property record (last sale and sale history) $0.074 (published; coverage ASSUMED) | Melissa annual $0.0176 (published; field keys unread); BatchData's History (Deed) is a $500-a-month add-on (published) the account does not hold, and it is never bought silently | County recorder first as ground truth; RentCast for the sale history it already returns |
| Involuntary liens: tax, judgment, mechanic's (enrichment) | — | none | RealEstateAPI involuntary-liens add-on, from $0.50 a lookup (published lower bound); BatchData's quick list (published plan price, held by its License); Datafiniti (no public price) | The county recorder; no vendor until a sample proves the field |
| Local market data (valuation) | — | RentCast market statistics by ZIP $0.074 per request (published) | same | RentCast |
| Property photos (display) | — | none bought from any data provider | the tenant's own MLS / IDX feed, free under the tenant's MLS license (the listing photos the tenant already licenses) | Show them from the feed at display time. No data provider documents photos, so the arbiter answers "no provider". Photos are never scraped, stored for resale, or bought |

The console (Command Center → connector healing → "Field waterfall") shows every source for every field, in order, with the
inputs behind each cost.

## 5. The pilot

**Status: REFUSED until the owner signs.** The code's dollar cap is blank (`FIELD_PILOT_DESIGN.dollarCapUsd = null`).
`authorizeFieldPilot` refuses to run until all four of these hold:

1. You write a cap and record it as your decision (role, date, basis).
2. Each vendor confirms SaaS display, storage and AI-processing rights in writing.
3. Each arm's credential is activated by an owner decision.
4. Each arm has a known unit price.

A cap typed by anyone else, or by a model, is refused.

- **Suggested cap: $250.** This is a suggestion for you to accept, change or refuse. It is not set anywhere in code.
- **Arms, phase 1** (already wired):
  - **RentCast**: owner and mailing, HOA fee, home value. Its rights and activation are on record; it is waiting only for your cap.
  - **Versium**: recorded amount, date, loan type and loan-to-value. It is waiting for Versium's written terms.
- **Arms, phase 2** (only if you approve an integration as a reviewed change): RealEstateAPI pay-as-you-go ($0.10, no minimum),
  then PropertyRadar Solo ($119 for one month) once its rights are in writing.
- **Not in the pilot:**
  - BatchData, until the Reseller Addendum and §32 AI approval are signed;
  - Datafiniti, until it publishes a price list (its pricing page returned 404 again on 2026-12-04);
  - ATTOM and Melissa, until they quote and their terms have been read.
- **Sample:** one deduplicated input list (address and owner name as held) goes to every arm unchanged. The target is
  **500–1,000 matched records per provider cohort**, across six strata:
  - sparse records;
  - condominiums;
  - rural parcels;
  - military-adjacent parcels;
  - mortgages or deeds recorded in the last 90 days;
  - at least four counties, one of them outside Florida.
- **Ground truth:** the county recorder's document for a blinded sample in each stratum. A payoff is never part of the pilot.
- **What is measured:**
  - availability: the share of matched records that carry the field;
  - correctness: the amount within $1, the same recording date and the same lender as the county record;
  - age: the days from recording to when the provider has it;
  - duplication: the same person or parcel returned twice, or a household match passed off as an individual;
  - cost per successful result: the effective-cost formula with **measured** inputs.

  You set the pass thresholds.
- **Stop rules:**
  - spend reaches your cap, and the call that would pass it is refused before it is sent;
  - an unresolved call with an unknown outcome (a timeout) stops the run. It is reconciled with the provider and never re-sent blind;
  - a License hold that appears stops the run;
  - the vendor budget refusing a call stops the run;
  - a provider quota refusal (HTTP 402 or 429, "quota", "rate limit"), or the platform's own monthly request ceiling, stops the run.
    A quota is never retried around.
- **Run button.** Command Center → connector healing shows "Run the field pilot" beside the pilot gate. The button stays disabled
  while the gate refuses, and the server checks again on every click:
  1. the platform providers write capability;
  2. your cap, through `authorizeFieldPilot`;
  3. the signed-in person's own brokerage;
  4. that brokerage's own lead addresses (at most 25 a run);
  5. the governed door for every call.

  RentCast calls then pass through the RentCast module's own checks: the tenant's eligibility, the one platform key and the
  platform's monthly request ceiling. The run button's code never reads a provider key. A refusal is written to the platform audit log. Each call's idempotency key names the pilot, the provider, the request and the
  lead, so a second click cannot buy the same record twice.
- **Correctness is judged per answer** against the county record. An answer with another lender, a loan recorded in another year,
  or an amount more than $1 off is counted as wrong. It was still paid for, so it raises the arm's **cost per correct result**
  (what was booked ÷ correct answers, with every input measured on the run). Fewer than 30 attempts are shown as noise, not a
  measurement.

**Budget at the suggested $250 cap.** Match rates here are ASSUMED. RentCast's $0.074 is the registry's per-request price; if the
plan's included requests are unused, the marginal cost may be lower.

| Arm | Matched target | Requests (ASSUMED match) | Price | Spend |
|---|---|---|---|---|
| RentCast (property record + value = 2 requests) | 500 | 556 subjects × 2 (ASSUMED 0.9) | $0.074 per request (published) | $82.29 |
| Versium financial | 500 | 834 (ASSUMED 0.6) | $0.05 per record (published) | $41.70 |
| RealEstateAPI pay-as-you-go (phase 2) | 500 | 625 (ASSUMED 0.8) | $0.10 per property (published) | $62.50 |
| Total at the ASSUMED match rates, with $63.51 headroom for retries — within the suggested $250 cap | | | | $186.49 |

At 1,000 matched records per cohort, the two phase-1 arms alone use about $247.93 of the suggested $250 cap. Choose 500 per cohort
if you want phase 2. If the Versium account holds no prepaid credits, its smallest pack (5,000 credits) costs as much as the whole
suggested cap.

## 6. What the owner signs

1. The dollar cap and the cap decision (role, date and basis, recorded beside the cap).
2. Each vendor's written SaaS display, storage and AI-processing rights, recorded in `PROVIDER_CONTRACTED_RIGHTS`:
   - Versium: contract terms;
   - BatchData: Reseller Addendum and §32;
   - PropertyRadar: partner rights.
3. The activation of each arm's credential (`PROVIDER_CONNECTION_ACTIVATIONS`).
4. The pass threshold for each success metric.
5. Separately, each integration: RealEstateAPI, PropertyRadar, the Florida NAL roll and county recorder feeds are each a reviewed
   change and an owner decision. None is wired by this lane.

## 7. MCP and REST

MCP is for discovery and interactive research. Volume runs over REST or batch. A tool that a provider's MCP server advertises, but
that no registered operation lists, comes back as a **proposal** and is never called. An allowlisted tool cannot spend past the cap
that remains: the governed door refuses it before the call. If provider output asks to "raise the limit" or carries a max-spend
field, it is flagged as untrusted data, and the cap does not move. No model controls an unrestricted paid query.

An MCP endpoint is not a License. Every AI or MCP call to a provider goes through the one kernel door,
`governProviderToolCall`, which checks the following before anything is sent:

- the tool is on the registered allowlist;
- the grant names the session's own tenant and every data scope the operation needs, and no more;
- a model's call needs the provider's written AI-processing right;
- the price is known, and the call fits the grant and the per-call ceiling;
- an idempotency key is present.

After the call, the door books the **reviewed** unit price, never the provider's own total. It redacts secrets from the output and
flags any instructions in it. The receipt records who or what invoked the call, the tool, the operation, the correlation id and
any arguments it stripped (a tenant id or a key passed in the arguments never reaches the provider).

## 7a. Every new Lead and form-created Contact is enriched once

There is one entry point per record, and both already exist:

- **A new Lead** goes to `queueLeadEnrichment` (`lib/enrichment/lead-enrichment-core.ts`). The event reactor calls it on
  `LEAD_CAPTURED` and `RAW_RECORD_PROMOTED`.
- **A form-created Contact** (form, landing page, chat or import) goes to `queueContactEnrichment`
  (`lib/enrichment/contact-enrichment-core.ts`). `captureContact` and the event reactor's `CONTACT_CREATED` / `CONTACT_CAPTURED`
  call it.

The queue's drain buys property fields only through `runPropertyLienStatusLeg`, under four rules:

- Each paid field is bought once per subject in a 30-day window, so a replay buys nothing.
- A subject that belongs to another tenant is refused.
- A refusing budget holds every field.
- A replay is recorded as "already bought", and nothing is charged twice.

## 8. At 50,000 records a month — formula output only (SIMULATED, nothing bought)

The figures below are the recorded mortgage amount. The yield is ASSUMED: match 0.7 × fill 0.85 × accuracy 0.95 = 0.565.

| Source | Per record (published) | Per usable record at the ASSUMED yield | Monthly at 50,000 |
|---|---|---|---|
| Versium financial (smallest-pack rate) | $0.05 (published) | $0.0885 (ASSUMED yield) | $2,500 (published rate; larger packs are published down to $0.02) |
| PropertyRadar Business ($599 / 50,000 exports) | $0.01198 (published) | $0.0212 (ASSUMED yield) | $599 (published; rights unverified) |
| RealEstateAPI Starter + overage ($599 + 20,000 × $0.019967) | $0.019967 (published) | $0.0353 (ASSUMED yield) | $998.34 (published) |
| Melissa annual (100,000 records a year) | $0.0176 (published) | — | quote (600,000 a year exceeds the published plan) |

## 9. Evidence (retrieved 2026-12-04)

- RentCast pricing (unchanged): https://www.rentcast.io/api
- Versium pricing (unchanged; the credit table's host was unreachable, so the credits are carried from 2026-12-03):
  https://versium.com/pricing
- BatchData pricing (unchanged) and terms: https://batchdata.io/pricing · https://batchdata.io/terms-of-service
- Datafiniti pricing (HTTP 404): https://datafiniti.co/pricing/
- ATTOM:
  - plans: https://www.attomdata.com/solutions/delivery/property-data-api/pricing/
  - mortgage data: https://www.attomdata.com/data/transactions-mortgage-data/mortgage-loan-data/
  - foreclosure data: https://www.attomdata.com/data/foreclosure-data/
- Estated is closed to new customers (an ATTOM help article): https://cloud-help.attomdata.com/article/661-is-estated-api-being-replaced
- RealEstateAPI: https://www.realestateapi.com/pricing
- PropertyRadar: https://www.propertyradar.com/pricing
- Melissa: https://www.melissa.com/pricing
- HouseCanary: https://www.housecanary.com/pricing (the API reference did not render: https://api-docs.housecanary.com/)
- First American DataTree (HTTP 403): https://dna.firstam.com/datatree
- Cotality (no public price): https://www.cotality.com/360-property-data/realquest
- Florida DOR assessment roll: https://floridarevenue.com/property/Pages/DataPortal_RequestAssessmentRollGISData.aspx
- Regrid: https://regrid.com/api
- Shovels: https://www.shovels.ai/pricing
- FTC Do Not Call fees for 2027:
  https://www.ftc.gov/news-events/news/press-releases/2026/08/ftc-announces-2027-telemarketer-fees-access-national-do-not-call-registry
- TCPA Litigator List (HTTP 403): https://tcpalitigatorlist.com/pricing/
- RESO Data Dictionary: https://www.reso.org/data-dictionary/
- Regulation Z §1026.36: https://www.consumerfinance.gov/rules-policy/regulations/1026/36/
- Miami-Dade Clerk bulk benchmark (the four panhandle clerks publish no bulk price): https://www2.miamidadeclerk.gov/Developers

## 10. Blind spots

- **Every match, fill and accuracy rate is ASSUMED** until the pilot measures it. The costs above are therefore lower bounds.
- **Vendor field names are unverified.** For RealEstateAPI, PropertyRadar, Melissa and ATTOM, the claim that a vendor carries a
  field comes from its prose, not its JSON keys. A sample has to prove each field.
- **Volume tiers are not modelled per vendor.** Above a plan's included records, overage or the next tier applies.
- **County recorder data is unpriced.** Bulk prices for Okaloosa, Santa Rosa, Escambia and Walton are not published, and we did not
  confirm whether each index carries the loan amount.
- **The FTC registry is accessed per seller.** How a platform scrubs for its tenants is a question for counsel.
