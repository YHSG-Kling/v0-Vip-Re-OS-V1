> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Fair Housing and Advertising Statement (public statement, advertising rules, ad targeting, steering, accommodation requests)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-09 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not published.

**Relationship to existing text.** The subscriber's advertising duties are in Packet 5 (`docs/legal/PACKET-5-ACCEPTABLE-USE-AND-MARKETING-COMPLIANCE.md`). This draft adds what Packet 5 lacks: the public fair housing statement a subscriber shows consumers, and the rules the product's AI writing, ad targeting and buyer search follow. On approval, Part B is merged into Packet 5 and Part A stays a template subscribers publish. The equal-housing display rules (logo, statement, placement) are in draft 12, not here.

## In plain English

- We follow fair housing laws. We do not treat anyone differently because of race, color, religion, sex, disability, family status, national origin, or anything else protected where you live.
- Our ads and listings describe homes, not the kind of people who should live in them.
- Housing ads we place online are not aimed at or away from people because of a protected characteristic or a stand-in for one.
- If you have a disability and need us to do something differently, ask us.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber publishing Part A. | PER-SUBSCRIBER |
| `[[STATE_PROTECTED_CLASSES]]` | The additional classes protected in the subscriber's state and localities (the product computes them per state). | PER-SUBSCRIBER |
| `[[ACCOMMODATION_CONTACT]]` | How to ask for a reasonable accommodation (email and phone, at least one not requiring a phone). | PER-SUBSCRIBER |
| `[[HUD_COMPLAINT_CONTACT]]` | HUD's Office of Fair Housing and Equal Opportunity contact details, verified at publication. | OPEN |
| `[[STATE_FAIR_HOUSING_AGENCY]]` | The state or local fair housing agency. | PER-SUBSCRIBER |

## Part A — Public fair housing statement (published by the subscriber)

`[[BROKERAGE_LEGAL_NAME]]` is committed to equal housing opportunity. We comply with the federal Fair Housing Act and with state and local fair housing laws. We do not discriminate in the sale, rental, financing, advertising or showing of housing, or in any service we provide, because of race, color, religion, sex, disability, familial status or national origin, or because of `[[STATE_PROTECTED_CLASSES]]`.

We describe homes by their features and location, not by who should live in them. We show every home that meets your stated criteria and let you choose where to live. We do not steer anyone toward or away from any neighborhood.

If you have a disability and need a change in how we communicate or work with you, ask us at `[[ACCOMMODATION_CONTACT]]`. If you believe you have been treated unfairly, you may tell us, and you may also contact `[[HUD_COMPLAINT_CONTACT]]` or `[[STATE_FAIR_HOUSING_AGENCY]]`.

## Part B — Advertising and AI rules (merge into Packet 5)

B.1 **Words.** No advertisement, listing description, email, post, script or chat answer may state or suggest a preference, limitation or discrimination based on a protected characteristic. The product's writing tools are given these rules before they write (compliance-first), and every output is scanned afterwards (`lib/compliance-rules/fair-housing-patterns.ts::detectFairHousingViolations`, `lib/compliance/client-text-guard.ts::hasFairHousingViolation`). A warning is shown to the person who reviews the content; a hard flag stops the content and sends it to a person.

B.2 **State and local classes.** The scan includes the classes the subscriber's state adds (`lib/compliance-rules/state-fair-housing.ts::evaluateStateProtectedClasses`).

B.3 **Schools, safety and neighborhoods.** Content must not characterize a neighborhood by who lives there or by its safety or school quality in a way that signals a preference. Where a consumer asks, the product points to neutral third-party sources and lets the consumer decide. (The copy audit found one consumer-facing placeholder that suggests "near good schools" as a search phrase — `app/properties/search/search-content.tsx` — which the product's own detector flags; it is listed for the owning lane.)

B.4 **Buyer search and recommendations.** Explanations of why a home matches a buyer are scanned and cleaned before they are shown (`lib/buyer-search/fair-housing.ts::scanExplanation`, `lib/buyer-search/fair-housing.ts::sanitizeExplanation`). A recommendation never uses a protected characteristic or a stand-in for one, and the full list of matching homes is always available.

B.5 **Ad targeting.** Housing ads placed through the product run in the advertising platform's special category for housing, with no targeting or exclusion by age, sex, family status, ZIP code or any other characteristic that stands in for a protected class; the product refuses a launch that tries (`lib/ads/connectors/ad-payload.ts::validateAdReadiness`). Lookalike or audience-expansion features that could reintroduce such targeting are not used for housing ads.

B.6 **Images.** Photos and videos in housing ads must not depict only one group of people in a way that signals who is welcome. AI-generated people in housing ads are not used unless a person approves the image against this rule.

B.7 **Equal service.** Response times, follow-up and showing availability set by automation must be the same for everyone who makes the same request. Lead priority may use what the person did and said (timeline, request type, activity), never who the person is.

B.8 **Teaching examples.** Screens that list phrases to avoid must label them as examples of what not to write.

## Code this draft describes

- `lib/compliance-rules/fair-housing-patterns.ts::FAIR_HOUSING_PATTERNS` — the phrase list.
- `lib/buyer-search/fair-housing.ts::scanFairHousing` — the buyer-search scan.
- `lib/kernel/brand-compliance.ts::checkBrandCompliance` — the brand check that also carries the equal-housing mark rule (draft 12).
- `lib/social/assemble-disclosures.ts::assembleSocialDisclosures` — disclosures appended to social posts.

## Sources (retrieved 2026-12-04)

- HUD's withdrawal of eight fair housing guidance documents, including its 2024 guidance on advertising through digital platforms — retrieved 2026-12-04 through public summaries (the date of withdrawal to be confirmed by counsel). The Fair Housing Act and HUD's regulations are unchanged by that withdrawal.
- Fair Housing Act, 42 U.S.C. §3604(c), and 24 CFR 100.75 (discriminatory advertisements) — not re-fetched.

## Questions for counsel

1. Which protected classes beyond the federal seven must Part A name for each subscriber state, and is a computed list acceptable or must each be reviewed by a person?
2. With HUD's digital-advertising guidance withdrawn, does B.5's standard still reflect the enforcement risk under §3604(c) and state law?
3. Is B.6's rule on AI-generated people in housing ads adequate, or should AI-generated people be barred from housing ads?
4. Is lead prioritization by activity (B.7) consistent with fair lending and fair housing expectations where the brokerage also refers buyers to lenders?
5. What must the public statement say about sexual orientation and gender identity under federal law today, given changes in agency guidance?
