# Property Estimate, Net Sheet and Home Value Disclaimers

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-11-R2 · Document key: `estimate_disclaimers` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is not part of the sign-up. These are the labels consumers see beside an estimate, published on the legal page so a subscriber can read exactly what its clients will be shown. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 11). Main changes:

- the Texas Real Estate Commission's required statement, reproduced word for word, becomes the national statement on every price opinion and every estimate a licensee gives, in every state;
- the label names the source of an automated estimate, and that source's own disclaimer is kept with it;
- the short forms are fixed for a video's closing card;
- the Service now blocks model-written messages to appraisers.

**Consolidates.** `docs/legal/drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md`, whose section 3 proposes ONE set of label texts replacing the six spellings in code; this document is that set as public text. Until it is approved, the code's existing labels stay as they are.

## In plain English

Four labels:

- an automated home value is not an appraisal;
- a seller net sheet is not a settlement statement;
- a buyer cost estimate is not a Loan Estimate or Closing Disclosure;
- a comparative market analysis is an agent's opinion, not an appraisal.

Every price opinion or estimate a licensee gives carries one fixed statement, word for word. A recorded loan amount, an estimated balance and a lender's payoff figure are three different things and are never shown as one.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[STATE_BPO_CMA_RULES]]` | State rules on price opinions | FILLED in §4: the Texas statement (22 Tex. Admin. Code § 535.17(b)–(c)) is used in every state, word for word, in type of at least 12 points. A state found later to require different words gets a row of its own, shown in addition |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### 1. Home value estimate

This is an automated estimate of market value, produced by a computer model from public records and market data. The label names its source and the date it was produced, and any disclaimer of that source is shown with it.

It is not an appraisal, and it was not prepared by a licensed appraiser. It must not be relied on for a lending, insurance or tax decision. A home's actual value depends on its condition, its features and the market.

For an opinion of value, ask a licensed real estate agent for a comparative market analysis, or a licensed appraiser for an appraisal.

### 2. Seller net sheet

This is an estimate of what you might receive from a sale, based on the price and figures shown. It is not a settlement statement or a Closing Disclosure, and it is not a guarantee. Your actual payoff comes from your loan servicer, and your final figures from the settlement agent. Costs, taxes, prorations and fees will differ.

### 3. Buyer cost estimate

This is an estimate of costs to buy, based on the figures shown. It is not a Loan Estimate or a Closing Disclosure, and it is not an offer of credit. Your lender provides your Loan Estimate.

### 4. Comparative market analysis and price estimates

A comparative market analysis is a licensed agent's opinion of a likely price range, based on comparable sales. It is not an appraisal. It is given in the name of the agent's brokerage, which is responsible for it.

Every comparative market analysis, broker price opinion or estimate of worth or sale price that an agent gives through the Service carries this statement, word for word, in type of at least 12 points:

"This represents an estimated sale price for this property. It is not the same as the opinion of value in an appraisal developed by a licensed appraiser under the Uniform Standards of Professional Appraisal Practice."

### 5. Loan figures

A recorded loan amount is the amount on a recorded document when the loan was made. An estimated balance is a calculation from that amount, and it is not exact. Only your loan servicer's payoff statement shows what you owe today.

### 6. Short forms for video and small screens

Where a full label cannot fit, such as a video's closing card, these short forms are used, and the full label is one tap or one link away:

- **Home value:** "Automated estimate, not an appraisal. Source and date on the linked page."
- **Price estimate:** "Estimated sale price. Not an appraisal by a licensed appraiser. Full statement on the linked page."
- **Net sheet or cost estimate:** "Estimate only. Not a settlement statement or Loan Estimate."

### 7. Appraiser independence

Nothing written by an AI model is sent to a licensed appraiser. What the Service sends to an appraiser, including the listing packet and a request for reconsideration of value, is a fixed template filled with recorded facts and the agent's own words. It leaves out comparable sales found by an AI web search and any price opinion or reasoning a model produced. The Service refuses to have a model write to a vendor recorded as an appraiser, or about appraisal work, and refuses when it cannot tell whether an appraiser is involved. No one using the Service may try to influence an appraiser's opinion of value.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-11-01 | §1 the home value label beside every automated estimate, with source and date | `lib/avm/provider-chain.ts::requestPropertyValuation` (the one valuation request) and `lib/marketing/estimate-sources.ts::ESTIMATE_STILL_DISCLAIMER` | `compliance_officer` | Partial — six spellings in code; one set proposed; clearance memo string B-44 |
| PL-11-02 | §4 the verbatim statement on every price opinion and estimate, at least 12 points | none found | `compliance_officer` | Missing — clearance memo string B-45 |
| PL-11-03 | §5 recorded loan, estimated balance and servicer payoff kept apart | `docs/legal/drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md` | `data_steward` | Not verified |
| PL-11-04 | §6 short forms on the video closing card | `lib/video/cinema-finish.ts::cinemaDisclosureStyle` and `remotion/components/EndCard.tsx` | `compliance_officer` | Missing — clearance memo string B-46 |
| PL-11-05 | §7 nothing model-written reaches an appraiser: the packet and the reconsideration request are fixed templates over recorded facts and the agent's words; AI-web-search comparables and model price opinions are left out; a model is refused for an appraiser or appraisal work, and when the bench cannot be read | `lib/vendors/appraiser-independence.ts::modelAuthoredToVendorVerdict`, `appraiserPacketSendVerdict`, `compProvenanceProven` (both doors), `app/actions/appraisal-defense.ts` (the reconsideration package), `APPRAISER_REACH_ROUTES` (every route walked) | `compliance_officer` | Present — SIMULATED (appraiser-bench simulator and wave160-lp2 guard); built by lane LP2, 2026-12-30 (history: "the appraisal reconsideration door is added to the appraiser block") |

## Sources (read 2026-12-30 for this revision)

- 22 Tex. Admin. Code § 535.17, read 2026-12-30 on the Texas Real Estate Commission rules page:
  - (a) no appraisal or opinion of value without an appraiser license;
  - (b) the statement quoted in §4;
  - (c) the statement is reproduced verbatim, in at least 12-point font, as part of any written opinion or estimate;
  - (d) a sales agent's opinion is given in the broker's name.
- Truth in Lending Act appraisal independence, 15 U.S.C. § 1639e, and Regulation Z, 12 C.F.R. § 1026.42. TILA-RESPA Integrated Disclosure rule, 12 C.F.R. § 1026.19(e) and (f). Not re-read 2026-12-30.
- Interagency quality control standards for automated valuation models (final rule 2024; effective date not re-read 2026-12-30). They bind mortgage originators and secondary market issuers, not this platform.
- Other states' broker price opinion statutes were not re-read 2026-12-30 (unverified). The Texas statement is used everywhere as the floor, because it is accurate in every state and is the strictest wording found.
- The draft v2026-12-04/14, read at commit `0c9a09152`.

## Questions for counsel — answered 2026-12-30

1. **Do any states require a specific broker price opinion or comparative market analysis disclaimer text?**
   - **Answer.** Texas does, verified: 22 TAC § 535.17(b)–(c), word for word, in at least 12-point type, on every broker price opinion, comparative market analysis and estimate of worth or sale price. No other state's text was verified.
   - Because the Texas statement is accurate everywhere, the national rule is to use it in every state. A state found later to require different words gets its text added, never swapped in.
   - **Wording.** §4.
2. **Is "must not be used for a lending, insurance or tax decision" strong enough, or should the label also carry the provider's own disclaimer?**
   - **Answer.** Use "must not be relied on", and carry the source and date with any disclaimer the provider requires. Data licenses often require the provider's attribution. Naming the source also keeps a portal's figure from being read as the agent's opinion (the code's own rule at `ESTIMATE_STILL_DISCLAIMER`).
   - **Wording.** §1.
