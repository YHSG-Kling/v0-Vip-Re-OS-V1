> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Estimate, Home Value (AVM), Seller CMA and Closing-Cost Disclaimers — "an estimate, not an appraisal or a Closing Disclosure"

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-14 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. No text here is shown.

**Relationship to existing code (one vocabulary per function).** The idea "this is an estimate, not an appraisal" is written today in at least six places with different words: `lib/marketing/estimate-sources.ts::ESTIMATE_STILL_DISCLAIMER`, the general note in `lib/calculators/engine.ts`, the equity messages in `lib/kernel/equity-trigger.ts`, the source label in `lib/market-reports/contract.ts`, the report footer in `lib/market-reports/producer.ts`, and the meeting kit in `lib/listing-presentation/meeting-kit.ts`. Under the repository's working rules (§6, one vocabulary per function) that is a defect. This draft proposes ONE set of sentences per estimate kind (§3), for counsel to approve. The proposed survivor for them is `lib/marketing/estimate-sources.ts`, the module that already owns the estimate disclaimer; the other five are to be pointed at it by their owning lanes (lane report, cross-lane item). This file is not imported by any code.

**Owner rulings this draft implements (directive §1).** Give a justified estimate with its sources and ranges; never invent a payoff. Commission is negotiated and is shown only as a labeled example or scenario.

## In plain English

- Every number we estimate says it is an estimate, says where it came from and when, and shows a range where we have one.
- A home value estimate is not an appraisal. A closing-cost estimate is not your lender's Loan Estimate or Closing Disclosure.
- If we do not know a number (such as your mortgage payoff), we leave it blank and say so; we never make it up.
- Any commission figure you see is an example someone typed in, not a set rate. Commission is negotiable.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber. | PER-SUBSCRIBER |
| `[[ESTIMATE_SOURCE_NAME]]` | The named source of the figure (a data provider, public records, the listing service, a dated settlement quote). | PER-FIGURE |
| `[[ESTIMATE_AS_OF_DATE]]` | The date the source reported the figure. | PER-FIGURE |
| `[[ESTIMATE_RANGE]]` | The low-to-high range the source reports, if any. | PER-FIGURE |
| `[[AGENT_NAME]]` | The licensee who prepared a CMA. | PER-DOCUMENT |

## 1. Rules for every estimate

E1 **Label.** Every estimated figure is labeled "estimate" next to the number, not only in a footnote.

E2 **Source and date.** Every estimate names `[[ESTIMATE_SOURCE_NAME]]` and `[[ESTIMATE_AS_OF_DATE]]`.

E3 **Range.** Where the source gives a range or confidence, `[[ESTIMATE_RANGE]]` is shown beside the point figure. A point figure is never shown alone when a range exists.

E4 **Through the capability router.** A home value comes from `lib/avm/provider-chain.ts::requestPropertyValuation`, never from a named vendor call, so the source and date travel with the figure.

E5 **Never invent.** A figure the product does not hold (a mortgage payoff, property-tax proration, HOA dues, a title premium without a quote) is shown as "not provided", never as zero or a default. A seller net sheet with an unconfirmed payoff stays visible to the agent only (`lib/offers/net-sheet-calc.ts::decideNetSheetPolicy`, `lib/offers/net-sheet-calc.ts::SETTLEMENT_NOT_PROVIDED`).

E6 **Regional ranges are references.** Customary closing-cost ranges by state are shown as a reference range and are not added into proceeds (`lib/offers/net-sheet-calc.ts::REGIONAL_BAND_REFERENCE_NOTE`, conventions in `lib/offers/regional-closing-costs.ts`).

E7 **Commission is an example.** A commission figure on a net sheet or comparison is either the figure in an executed agreement or an example that someone entered, labeled as not an agreed rate (`lib/offers/net-sheet-calc.ts::SELLER_COMMISSION_LABEL`). The product never pre-fills a "typical" commission.

E8 **Accuracy is measured, not assumed.** Closing-cost estimates are compared with actual Closing Disclosures after closing, and the comparison is reported, never used to quietly rewrite an estimate (`lib/offers/closing-cost-accuracy.ts::ACCURACY_LINE_LABELS`).

E9 **Never to an appraiser as model-written.** No estimate narrative written by a model is sent to a licensed appraiser (`lib/vendors/appraiser-independence.ts::modelAuthoredToVendorVerdict`).

E10 **Not for credit decisions.** Consumer-facing estimates are not offered to lenders for use in a credit decision.

## 2. When each label appears

| Figure | Label (from §3) |
|---|---|
| Home value on a consumer page, email or report | §3.1 |
| Rent estimate | §3.2 |
| Seller CMA or listing presentation value range | §3.3 |
| Buyer closing-cost estimate, cash-to-close estimate | §3.4 |
| Seller net sheet | §3.5 |
| Payment, affordability or equity calculator | §3.6 |

## 3. Proposed label text (one set; replaces the six existing spellings on approval)

3.1 **Home value estimate.** "Estimated value: an automated estimate from `[[ESTIMATE_SOURCE_NAME]]` as of `[[ESTIMATE_AS_OF_DATE]]` (range `[[ESTIMATE_RANGE]]`). It is not an appraisal, not a broker price opinion, and not `[[BROKERAGE_LEGAL_NAME]]`'s opinion of value. Actual value depends on the home's condition and the market. Ask us for a comparative market analysis prepared by a licensed agent."

3.2 **Rent estimate.** "Estimated rent: an automated estimate from `[[ESTIMATE_SOURCE_NAME]]` as of `[[ESTIMATE_AS_OF_DATE]]` (range `[[ESTIMATE_RANGE]]`). Actual rent depends on the home, the lease terms and the market."

3.3 **Seller comparative market analysis.** "This comparative market analysis was prepared by `[[AGENT_NAME]]` of `[[BROKERAGE_LEGAL_NAME]]`, a licensed real estate professional, from recorded sales and listings named in it. It is an opinion of a likely price range for marketing purposes. It is not an appraisal and should not be used to obtain a loan."

3.4 **Buyer closing costs.** "Estimated closing costs: a planning estimate built from `[[ESTIMATE_SOURCE_NAME]]` and customary costs in your state. It is not a Loan Estimate or a Closing Disclosure. Your lender must give you a Loan Estimate after you apply and a Closing Disclosure before closing; use those for your actual costs. Lines marked 'not provided' are not included."

3.5 **Seller net sheet.** "Estimated net proceeds: an estimate, not a settlement statement or Closing Disclosure. It uses the figures shown and their sources; lines marked 'not provided' are not included and will reduce or change your proceeds. Your mortgage payoff comes only from your lender's payoff statement. Commission shown is an example unless it is the figure in your signed agreement; commission is negotiable."

3.6 **Calculators.** "Educational estimate only, from the figures you entered and the assumptions shown. It is not a loan offer, an approval, an appraisal, or legal, tax or financial advice. Talk to a lender for loan terms."

## Code this draft describes

- `lib/avm/provider-chain.ts::requestPropertyValuation` — the one home value path.
- `lib/marketing/estimate-sources.ts::estimateStillUseVerdict` — when a captured estimate may still be used.
- `lib/offers/net-sheet-calc.ts::computeNetProceeds` — the net sheet.
- `lib/offers/commission-disclosure.ts::validateCommissionDisclosure` — the commission disclosure check.

## Sources (retrieved 2026-12-04)

- Quality control standards for automated valuation models, 12 CFR 1026.42(i) and the parallel agency rules (effective October 1, 2025; they apply to mortgage originators and secondary-market issuers that use automated valuations in credit decisions) — retrieved 2026-12-04.
- TILA-RESPA Integrated Disclosure rule, 12 CFR 1026.19(e) and (f) (only a creditor issues the Loan Estimate and the Closing Disclosure) — not re-fetched.

## Questions for counsel

1. Do any subscriber states restrict who may prepare a comparative market analysis or a price opinion, or require specific wording on one?
2. Is §3.4 enough to avoid a buyer's estimate being treated as a settlement-cost disclosure, and should it be withheld until the buyer has a lender?
3. Is a home value shown to a homeowner who supplied their address an advertisement that needs the brokerage display line (draft 12)?
4. Does E10 need to be a contractual restriction on lender and vendor users?
