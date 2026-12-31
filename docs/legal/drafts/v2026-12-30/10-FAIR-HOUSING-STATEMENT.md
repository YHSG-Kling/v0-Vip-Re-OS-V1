# Fair Housing Statement

Version: v2026-12-31b (a revision within the v2026-12-30 set) · Document ID: VIP-LEGAL-W159-SUB-10-R4 · Document key: `fair_housing_statement` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is part of the Terms acknowledgment at sign-up. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R4, 2026-12-31: §3 "People in ads" no longer reads as if every computer-generated person is labeled. It says what is labeled today: a video made in the Video Studio states on screen that the person is computer-generated; a video made another way, such as from a description on the Create video page, may not; and the subscriber checks for the statement before publishing (00-CLEARANCE-MEMO.md A.11). The rest of the text is R3's.

**Revision.** R3, 2026-12-31: §3 "People in ads" now says what the Service enforces: a licensed stock presenter can appear in a Video Studio marketing video for the general public, as can a person's own likeness, each labeled on screen as AI; the website chat says it is automated (00-CLEARANCE-MEMO.md A.9). The rest of the text is R2's.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 10). Main changes:

- one national list of protected characteristics, the union of the federal list and the common state and local additions;
- the ad-delivery rule taken from the regulation itself;
- the one narrow path for a recorded proper name with a religious word, with its disclaimer;
- the Equal Housing Opportunity line in every video and audio advertisement;
- only a hard fair housing flag stops content for a person (owner ruling);
- R2 narrowing, 2026-12-30: "People in ads" now says what the code does (images are requested without people; a person checks the image) instead of "never shows"; the religion rule says which content is held and which is a warning; altered photos and the brokerage-name rules for every ad are added from the product's own behavior.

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
Version v2026-12-31b. Effective date: [[EFFECTIVE_DATE]].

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
- **People in ads.** Images the Service creates for advertising are requested without people. A computer-generated person can appear in a marketing video in one of two ways: a licensed stock presenter, used only in videos for the general public and never speaking as the agent; or a person's own likeness, such as an agent's digital twin, made under that person's signed release. A video made in the Video Studio states on screen that the person is computer-generated. A video made another way, such as from a description on the Create video page, may not. Before you publish a video in which a computer-generated person appears, check that it says so on screen, and do not publish it if it does not. The assistant's picture in the website chat may be computer-generated; the chat says it is answered by an automated assistant. Who appears in an ad must never suggest who is or is not welcome. Look at every image and video before you use it, and do not use one that shows anyone else.
- **Altered photos.** A photo the Service virtually stages or turns into a twilight shot is labeled as altered, and the original is kept. When you use an altered photo, keep the label with it. Where the law requires, also make the unaltered photo available.
- **Review.** Content is checked before it is used. A clear fair housing violation is held until a person decides. Lesser warnings are shown to you and the content goes ahead.
- **Religion.** The Service's assistants are instructed never to describe a home by its nearness to a place of worship or by a religious group. Content that describes people or a neighborhood by religion is held until a person decides. A mention of nearness to a place of worship is shown to you as a warning.
- **Names with a religious word.** A property's recorded proper name that contains a religious word, such as the legal name of a subdivision or a building, may be used only exactly as recorded. It must carry this statement: "“[Name]” is the property's recorded name and states no preference. Equal Housing Opportunity — we welcome everyone, whatever their religion or background."

### 4. Equal housing opportunity and the brokerage's name

Your advertising carries the Equal Housing Opportunity logo or the words "Equal Housing Opportunity", together with your license information, where the law or your multiple listing service requires it. Video and audio advertisements include the words, on the closing card or spoken.

Every advertisement names the licensed brokerage and carries the disclosures the law of the state where it runs requires. That stays true when the text already says "Equal Housing Opportunity". On a team or solo-agent account, an ad names the brokerage the agent is licensed under; until that brokerage's name is recorded in settings, the Service does not launch the ad. Where a state sets where or how the firm name appears, that rule applies to ads in that state only.

### 5. Reporting a concern

Report a concern about the Service to [[FAIR_HOUSING_CONTACT_EMAIL]]. Anyone who believes they have experienced housing discrimination may also contact the U.S. Department of Housing and Urban Development at 1-800-669-9777, or their state or local fair housing agency.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-10-01 | the statement, by exact version | `app/legal/page.tsx` and the Terms box in `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present — status label per clearance memo string B-20 |
| PL-10-02 | §3 fair housing in the writing instructions; only a hard flag holds content | `lib/compliance/client-text-guard.ts::FAIR_HOUSING_VIOLATION` and `lib/compliance-rules/fair-housing-patterns.ts::FAIR_HOUSING_PATTERNS` | `compliance_officer` | Present — per the owner's ruling; not re-run in this lane |
| PL-10-03 | §3 religion: a description of people or an area by religion is held for a person; nearness to a place of worship is a warning; a recorded religious-word name only exactly, with the statement | `lib/compliance-rules/fair-housing-patterns.ts::FAIR_HOUSING_PATTERNS` (the high-severity religious-group pattern holds; the medium-severity place-of-worship patterns warn) | `compliance_officer` | Partial — the hold and the warning are present. The statement on a recorded name is the subscriber's duty; the Service does not add it (clearance memo string B-40) |
| PL-10-04 | §4 Equal Housing Opportunity on the video end card | `remotion/components/EndCard.tsx` | `compliance_officer` | Partial — shown when the flag is on; it must always be on for advertising (clearance memo string B-41) |
| PL-10-05 | §3 images created for advertising are requested without people; a computer-generated person appears only as a licensed stock presenter in a video for the general public, or as a person's own likeness under a signed release; a Video Studio video states it on screen, another video may not, and the subscriber checks before publishing; the chat says it is automated | `lib/marketing/social-media-pairing.ts`, `lib/video/plan-asset-readiness.ts`, `lib/lead-magnets/book-cover.ts`, `lib/listings/photo-intelligence.ts` (the image requests name no people); `lib/video/video-staging.ts` `resolveStudioPresenters` (a stock face only in broadcast marketing, never addressed to a contact, never a clone voice; a twin only under its grant) with `lib/remotion/composition-geometry.ts` `presenterDisclosureOf` (the on-screen AI line, fail closed); `app/api/did/create-avatar` with `lib/did/voice-consent.ts` (a likeness needs its release); `app/components/forms/ConsentBoxes.tsx` `AutomatedAssistantNotice` (the chat) | `compliance_officer` | Present — the requests name no people, the Studio's presenters are labeled on screen, and a person checks every image and video before use (the text says so); no automatic check of a returned image exists, which is why the text does not claim one. A video made outside the Studio may carry no AI presenter line (a described video fronted by a stock presenter, `app/actions/custom-video.ts` rendered by `app/api/cron/director-reel-render/route.ts`, was found unlabeled on re-check and is the video lane's to fix), which is why the text claims the label only for the Studio and puts the check before publishing on the subscriber |
| PL-10-06 | §3 a virtually staged or twilight photo is labeled as altered and the original kept | `lib/listings/photo-intelligence.ts::VIRTUAL_STAGING_DISCLOSURE`, `TWILIGHT_DISCLOSURE` (each staged asset carries its label; `photo_enhancement_jobs.original_url` keeps the original) | `asset_manager` | Present — making the original available to the public, where a state requires it, is the subscriber's duty |
| PL-10-07 | §4 every ad names the licensed brokerage with its disclosures, even when "Equal Housing" is already in the text | `lib/social/assemble-disclosures.ts::appendDisclosures` | `compliance_officer` | Partial — joins at integration: in this worktree a text that already says "Equal Housing" gets no disclosures; the ads lane's fix appends them every time (history 2026-12-30: "every post carries the brokerage name and the required disclosures, even when the text already says "Equal Housing"") |
| PL-10-08 | §4 a team or solo-agent ad names the sponsoring brokerage, or the launch is refused | the ads lane's launch check ("add your sponsoring brokerage's name in settings") | `compliance_officer` | Partial — joins at integration: built by the ads lane, with a database change the integrator applies; not in this worktree |
| PL-10-09 | §4 a state's firm-name placement rule applies only to ads in that state | the ads lane's state placement rows | `compliance_officer` | Partial — joins at integration (history 2026-12-30: "The Florida firm-name placement no longer leaks to Texas brokerages") |

## Sources (read 2026-12-30 for this revision)

- 24 C.F.R. § 100.75, read on eCFR 2026-12-30. Under (c)(1), words, phrases, symbols or forms that convey availability to a particular group are discriminatory. Under (c)(3), so is selecting media or locations that deny particular segments of the market information.
- Fair Housing Act, 42 U.S.C. §§ 3601–3619, and 24 C.F.R. Part 110 (Equal Housing Opportunity poster and logo). Not re-read 2026-12-30.
- HUD, "Guidance Regarding Advertisements Under § 804(c) of the Fair Housing Act" (January 9, 1995). Its existence and date are confirmed on HUD's index. Its full text did not load 2026-12-30 (HUD returned a page-not-found). Its rule that a legal name with a religious reference is acceptable with a non-discrimination disclaimer is from secondary summaries only (unverified). The 1989 HUD advertising guidelines (former 24 C.F.R. Part 109, removed 1996, still cross-referenced in § 100.75(d)) were not re-read.
- A municipal fair housing advertising manual (read 2026-12-30) lists "catholic church nearby" among phrases not to use. This is the basis for refusing nearness-to-worship descriptions while allowing an exact recorded name.
- State and local protected characteristics (California Gov. Code § 12955; New York Exec. Law § 296(5); and others) were not re-read 2026-12-30 (unverified). The list in §1 is meant as a floor: it is broader than any single state's, so a missing state class narrows nothing.
- HUD hotline 1-800-669-9777, not re-read 2026-12-30.
- California Business and Professions Code § 10140.8 (a digitally altered property image in an advertisement must say so and give access to the unaltered image; effective 2025), not re-read 2026-12-30 (unverified section number and terms). §3 "Altered photos" states the duty without naming the statute, so it holds whichever state imposes it.

## Questions for counsel — answered 2026-12-30

1. **Should §1 list sexual orientation and gender identity under "sex" federally, given the agency's changing interpretation, or only through state law?**
   - **Answer.** Neither. Do not state a federal reading that the agency has moved on (the current federal position was not re-read 2026-12-30). Protect these characteristics everywhere as the Service's own rule. That is true in every state, and it does not depend on the federal reading.
   - **Wording.** §1 names the seven federal characteristics, then the Service's wider list.
2. **Should the statement reference agency guidance on AI and algorithmic advertising, some of which has been withdrawn?**
   - **Answer.** No. Cite the duty, not the guidance. The regulation itself, § 100.75(c)(3), forbids choosing media or locations that keep housing information from a group. That covers algorithmic delivery whatever guidance is in force.
   - **Wording.** §2, second item, and §3 "Targeting".
