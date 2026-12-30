# Fair Housing Statement

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-10-R2 · Document key: `fair_housing_statement` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is part of the Terms acknowledgment at sign-up. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 10). Main changes:

- one national list of protected characteristics, the union of the federal list and the common state and local additions;
- the ad-delivery rule taken from the regulation itself;
- the one narrow path for a recorded proper name with a religious word, with its disclaimer;
- the Equal Housing Opportunity line in every video and audio advertisement;
- only a hard fair housing flag stops content for a person (owner ruling).

**Consolidates.** `docs/legal/drafts/v2026-12-04/09-FAIR-HOUSING-AND-ADVERTISING-STATEMENT.md` (the subscriber-site statement and the advertising rules) and the display rules in `docs/legal/drafts/v2026-12-04/12-BROKERAGE-LICENSE-AND-EQUAL-HOUSING-DISPLAY-RULES.md`.

## In plain English

VIPAgents.ai and every subscriber commit to fair housing, and the Service treats the broadest common list of protected characteristics as protected everywhere. The AI writes with fair housing rules in its instructions, not only checked afterwards. Ads are not targeted by, or delivered away from, protected groups. A property's recorded name that contains a religious word may be used only exactly and with a disclaimer. Anyone can report a concern.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[FAIR_HOUSING_CONTACT_EMAIL]]` | Where to report a concern to VIPAgents.ai | OPEN — owner (D9) |
| `[[STATE_PROTECTED_CLASSES]]` | Additional protected characteristics under state and local law | FILLED in §1: the Service treats the common state and local additions as protected everywhere, so no per-state list is published |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### 1. Our commitment

VIPAgents.ai supports equal housing opportunity. The Service must not be used to discriminate in the sale, rental or financing of housing, or in advertising or services connected with it, because of a protected characteristic.

The Fair Housing Act protects race, color, religion, sex, disability, familial status and national origin. Wherever the Service is used, it also treats as protected:

- sexual orientation, and gender identity or expression;
- marital status and age;
- source of income, including housing assistance;
- military or veteran status;
- ancestry, creed and citizenship or immigration status;
- any other characteristic protected by the state or local law that applies.

### 2. What every subscriber agrees to

You will follow the Fair Housing Act and the fair housing laws of your state and city in everything you do with the Service: listings, advertising, messages, showings and how you respond to people.

You will not ask the Service to:

- describe, target or exclude people by a protected characteristic;
- choose where or to whom an ad is shown in a way that keeps housing information from people because of a protected characteristic;
- steer anyone toward or away from a home or a neighborhood.

### 3. How the Service is built for it

- **Writing.** AI assistants are instructed to follow fair housing rules when they write, not only checked afterwards.
- **Targeting.** Advertising tools offer no targeting by protected characteristics, or by stand-ins for them.
- **People in ads.** Housing advertising never shows AI-generated people. The only exception is a subscriber's own likeness, made with that subscriber's release.
- **Review.** Content is checked before it is used. A clear fair housing violation is held until a person decides. Lesser warnings are shown to you and the content goes ahead.
- **Names with a religious word.** The Service never describes a home by its nearness to a place of worship or by a religious group. A property's recorded proper name that contains a religious word may be used only exactly as recorded, such as the legal name of a subdivision or a building. It must carry this statement: "“[Name]” is the property's recorded name and states no preference. Equal Housing Opportunity — we welcome everyone, whatever their religion or background."

### 4. Equal housing opportunity

Your advertising carries the Equal Housing Opportunity logo or the words "Equal Housing Opportunity", together with your license information, where the law or your multiple listing service requires it. Video and audio advertisements include the words, on the closing card or spoken.

### 5. Reporting a concern

Report a concern about the Service to [[FAIR_HOUSING_CONTACT_EMAIL]]. Anyone who believes they have experienced housing discrimination may also contact the U.S. Department of Housing and Urban Development at 1-800-669-9777, or their state or local fair housing agency.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-10-01 | the statement, by exact version | `app/legal/page.tsx` and the Terms box in `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present — status label per clearance memo string B-20 |
| PL-10-02 | §3 fair housing in the writing instructions; only a hard flag holds content | `lib/compliance/client-text-guard.ts::FAIR_HOUSING_VIOLATION` and `lib/compliance-rules/fair-housing-patterns.ts::FAIR_HOUSING_PATTERNS` | `compliance_officer` | Present — per the owner's ruling; not re-run in this lane |
| PL-10-03 | §3 a recorded religious-word name only exactly, with the statement | `lib/compliance-rules/fair-housing-patterns.ts::FAIR_HOUSING_PATTERNS` (religion pattern) | `compliance_officer` | Missing — the pattern refuses every religious reference; the narrow path is clearance memo string B-40 |
| PL-10-04 | §4 Equal Housing Opportunity on the video end card | `remotion/components/EndCard.tsx` | `compliance_officer` | Partial — shown when the flag is on; it must always be on for advertising (clearance memo string B-41) |

## Sources (read 2026-12-30 for this revision)

- 24 C.F.R. § 100.75, read on eCFR 2026-12-30. Under (c)(1), words, phrases, symbols or forms that convey availability to a particular group are discriminatory. Under (c)(3), so is selecting media or locations that deny particular segments of the market information.
- Fair Housing Act, 42 U.S.C. §§ 3601–3619, and 24 C.F.R. Part 110 (Equal Housing Opportunity poster and logo). Not re-read 2026-12-30.
- HUD, "Guidance Regarding Advertisements Under § 804(c) of the Fair Housing Act" (January 9, 1995). Its existence and date are confirmed on HUD's index. Its full text did not load 2026-12-30 (HUD returned a page-not-found). Its rule that a legal name with a religious reference is acceptable with a non-discrimination disclaimer is from secondary summaries only (unverified). The 1989 HUD advertising guidelines (former 24 C.F.R. Part 109, removed 1996, still cross-referenced in § 100.75(d)) were not re-read.
- A municipal fair housing advertising manual (read 2026-12-30) lists "catholic church nearby" among phrases not to use. This is the basis for refusing nearness-to-worship descriptions while allowing an exact recorded name.
- State and local protected characteristics (California Gov. Code § 12955; New York Exec. Law § 296(5); and others) were not re-read 2026-12-30 (unverified). The list in §1 is meant as a floor: it is broader than any single state's, so a missing state class narrows nothing.
- HUD hotline 1-800-669-9777, not re-read 2026-12-30.

## Questions for counsel — answered 2026-12-30

1. **Should §1 list sexual orientation and gender identity under "sex" federally, given the agency's changing interpretation, or only through state law?**
   - **Answer.** Neither. Do not state a federal reading that the agency has moved on (the current federal position was not re-read 2026-12-30). Protect these characteristics everywhere as the Service's own rule. That is true in every state, and it does not depend on the federal reading.
   - **Wording.** §1 names the seven federal characteristics, then the Service's wider list.
2. **Should the statement reference agency guidance on AI and algorithmic advertising, some of which has been withdrawn?**
   - **Answer.** No. Cite the duty, not the guidance. The regulation itself, § 100.75(c)(3), forbids choosing media or locations that keep housing information from a group. That covers algorithmic delivery whatever guidance is in force.
   - **Wording.** §2, second item, and §3 "Targeting".
