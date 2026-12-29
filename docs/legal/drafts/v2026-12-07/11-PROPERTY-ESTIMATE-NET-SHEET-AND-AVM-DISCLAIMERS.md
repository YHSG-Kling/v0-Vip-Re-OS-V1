> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Property Estimate, Net Sheet and Home Value Disclaimers

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-11 · Document key: `estimate_disclaimers` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Not part of the sign-up: these are the labels consumers see beside an estimate, published on the legal page so a subscriber can read exactly what its clients will be shown. No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** `docs/legal/drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md`, whose section 3 proposes ONE set of label texts replacing the six spellings in code; this document is that set as public text. Until it is approved, the code's existing labels stay as they are.

## In plain English

Four labels: an automated home value is not an appraisal; a seller net sheet is not a settlement statement; a buyer cost estimate is not a Loan Estimate or Closing Disclosure; and a comparative market analysis is an agent's opinion, not an appraisal. A recorded loan amount, an estimated balance and a lender's payoff figure are three different things and are never shown as one.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[STATE_BPO_CMA_RULES]]` | States that restrict who may give a price opinion | Counsel supplies |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. Home value estimate

This is an automated estimate of market value, produced by a computer model from public records and market data. It is not an appraisal, it was not prepared by a licensed appraiser, and it must not be used for a lending, insurance or tax decision. A home's actual value depends on its condition, features and the market. For an opinion of value, ask a licensed real estate agent for a comparative market analysis, or a licensed appraiser for an appraisal.

### 2. Seller net sheet

This is an estimate of what you might receive from a sale, based on the price and figures shown. It is not a settlement statement or a Closing Disclosure, and it is not a guarantee. Your actual payoff comes from your loan servicer, and your final figures from the settlement agent; costs, taxes, prorations and fees will differ.

### 3. Buyer cost estimate

This is an estimate of costs to buy, based on the figures shown. It is not a Loan Estimate or a Closing Disclosure and is not an offer of credit. Your lender provides your Loan Estimate.

### 4. Comparative market analysis

A comparative market analysis is a licensed agent's opinion of a likely price range, based on comparable sales. It is not an appraisal. [[STATE_BPO_CMA_RULES]]

### 5. Loan figures

A recorded loan amount is the amount on a recorded document when the loan was made. An estimated balance is a calculation from that amount and is not exact. Only your loan servicer's payoff statement shows what you owe today.

### 6. Appraiser independence

Nothing written by an AI model is sent to a licensed appraiser, and no one using the Service may try to influence an appraiser's opinion of value.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-11-01 | §1 the home value label beside every automated estimate | `lib/avm/provider-chain.ts` (the one valuation request) and the label spellings listed in v2026-12-04/14 | `compliance_officer` | Partial — six spellings in code, one set proposed |
| PL-11-02 | §5 recorded loan, estimated balance and servicer payoff kept apart | `docs/legal/drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md` | `data_steward` | Not verified |
| PL-11-03 | §6 nothing model-authored reaches an appraiser | none found as a technical block | `compliance_officer` | Not verified |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Truth in Lending Act appraisal independence, 15 U.S.C. § 1639e; Regulation Z, 12 C.F.R. § 1026.42.
- TILA-RESPA Integrated Disclosure rule, 12 C.F.R. § 1026.19(e) and (f) (Loan Estimate and Closing Disclosure).
- Interagency quality control standards for automated valuation models (final rule 2024, effective October 1, 2025), which bind mortgage originators and secondary market issuers rather than this platform; counsel confirms.
- Uniform Standards of Professional Appraisal Practice (definition of appraisal); state broker price opinion statutes.
- The draft v2026-12-04/14, read at commit `79b5b19e5`.

## Questions for counsel

1. Do any states in the footprint require a specific broker price opinion or comparative market analysis disclaimer text?
2. Is "must not be used for a lending, insurance or tax decision" strong enough, or should the label also say the provider's own disclaimer?
