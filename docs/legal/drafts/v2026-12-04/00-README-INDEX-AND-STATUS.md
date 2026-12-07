> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Wave 159 Legal Drafts — Index, Inventory of Today's Legal Text, Gaps by Audience, and Status

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-00 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** Every file in this folder is HELD for review by licensed counsel. None is in force, none is shown to anyone, and no code imports or reads any of them. Nothing here is legal advice. No counsel has reviewed any of it; where a draft says "counsel", it means the licensed attorney the owner will engage, not a person who has seen the text.

**Release state. LEGAL/LICENSING READY: NOT MET.** These drafts do not change that state, and no release state is to be recorded from them. The state can change only after counsel has approved specific text, the owner has recorded that approval, and the product defects named in the clause map (draft 01) that counsel says must come first are fixed.

## In plain English

- This folder holds first drafts of the legal and disclosure text the product is missing, written for a lawyer to review. Nothing here is live.
- Each draft says which existing text it adds to, so nothing is written twice.
- Draft 01 maps every important sentence to the screen, email or call that has to show it, who owns that screen, and whether the product does it today.
- Several things the drafts describe do not exist in the product yet; the clause map lists them, and they are reported to the lanes that own them.

## Variables

This index uses no variables of its own. Each draft carries its own Variables table, and a variable used in more than one draft (for example the brokerage's legal name) has the same name everywhere.

| Variable | Meaning | Status |
|---|---|---|
| (none) | — | — |

## 1. The drafts

| ID | File | What it is | Audience | Extends (the survivor) |
|---|---|---|---|---|
| W159-00 | `00-README-INDEX-AND-STATUS.md` | This index, the inventory and the gaps | Owner, counsel | `docs/legal/README.md` |
| W159-01 | `01-CLAUSE-MAP.md` | Clause → product surface → owning manager → today | Owner, counsel, lanes | — |
| W159-02 | `02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md` | Rider to the subscription agreement: subscriber shapes, authority, clickwrap, renewal and cancellation, sponsorship, conversion, deactivation, support access | Solo agents, teams, brokerages, multi-office brokerages | `docs/legal/PACKET-1-PLATFORM-SUBSCRIPTION-AND-SERVICES-AGREEMENT.md` |
| W159-03 | `03-CONSUMER-TERMS-OF-USE.md` | Terms of use for a subscriber's public sites and client portal (the brokerage is the party) | Consumers | — |
| W159-04 | `04-PRIVACY-NOTICE.md` | Part 1 consumer notice template; Part 2 platform notice | Consumers, subscribers' users | `docs/legal/PACKET-4-PRIVACY-NOTICE-DPA-AND-SUBPROCESSORS.md` Part A |
| W159-05 | `05-COOKIE-NOTICE-AND-PREFERENCES.md` | Cookie and similar-technology notice, preference panel, privacy signal | Everyone | Packet 4 Part A |
| W159-06 | `06-AI-AND-AUTOMATION-DISCLOSURE.md` | Consumer AI disclosure; agent likeness and voice consent and revocation; human review; appraiser rule | Consumers, agents | `docs/legal/PACKET-2-AUTONOMOUS-AI-OPERATIONS-AND-AUTHORITY-SCHEDULE.md` |
| W159-07 | `07-MESSAGING-CONSENT-SMS-AND-VOICE.md` | Text and call consent, AI voice, opt-out words and scope | Consumers | `lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_STORE` |
| W159-08 | `08-EMAIL-MARKETING-DISCLOSURES-AND-FOOTERS.md` | Email classification and the three footers (subscriber, platform, transactional) | Consumers, prospects | `lib/kernel/communications/assemble-email.ts::assembleEmail` |
| W159-09 | `09-FAIR-HOUSING-AND-ADVERTISING-STATEMENT.md` | Public fair housing statement and advertising rules | Consumers, subscribers | `docs/legal/PACKET-5-ACCEPTABLE-USE-AND-MARKETING-COMPLIANCE.md` |
| W159-10 | `10-ACCESSIBILITY-STATEMENT.md` | Accessibility statement with an honest "not yet assessed" rule | Everyone | — |
| W159-11 | `11-DATA-PROCESSING-ADDENDUM-SUPPLEMENT.md` | Supplement to the data processing terms: opt-out propagation, automated-decision help, voice data, access roles, incidents | Subscribers | Packet 4 Part B (the subprocessor list stays Packet 4 Part C) |
| W159-12 | `12-BROKERAGE-LICENSE-AND-EQUAL-HOUSING-DISPLAY-RULES.md` | Who must be named, with which license data, on which surface | Subscribers | `lib/kernel/brand-compliance.ts` |
| W159-13 | `13-WIRE-FRAUD-WARNING.md` | Short and full wire fraud warning and its acknowledgment | Consumers in a transaction | `app/actions/transaction-compliance.ts` (the check exists; the text does not) |
| W159-14 | `14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md` | One set of estimate labels: home value, rent, CMA, buyer costs, seller net sheet, calculators | Consumers, sellers, buyers | `lib/marketing/estimate-sources.ts` |
| W159-15 | `15-RECRUITING-PRIVACY-NOTICE.md` | Privacy notice for professionals a brokerage recruits | Recruits | — |
| W159-16 | `16-DMCA-COPYRIGHT-AND-ACCEPTABLE-USE.md` | Copyright takedown procedure and acceptable use additions | Everyone; subscribers | Packet 5 and `app/legal/page.tsx` |
| W159-17 | `17-AGENCY-RELATIONSHIP-AND-E-SIGN-DELEGATION.md` | Relationship status labels, consumer consent to electronic records, who may send for signature | Consumers, agents, coordinators | — |

`SUBMITTED-TEXT-SHA256.tsv` in this folder records the content hash of each file exactly as submitted for review (section 6).

## 2. The legal text the product shows today (inventory at commit `55dac3d38`)

| Surface | What it shows today | Where | Finding |
|---|---|---|---|
| Sign-up | A box: "I agree to the Terms of Service and Privacy Policy (acceptance is recorded with the current terms version)." and "No charge for 14 days. Cancel any time from your billing page." | `app/get-started/trial-funnel-form.tsx` | The only link beside the box goes to the copyright notice; no terms page exists to link to (draft 02 R3, clause CM-02-03). |
| Terms re-acceptance | "Our Terms of Service have been updated … Please review and re-accept to continue." | `app/components/layout/tos-reacceptance-banner.tsx` | No link to the new text and no summary of the change (CM-02-04). |
| Subscription agreement | Accepted in the app with version and content hash; a draft-bannered or unapproved version cannot be activated | `lib/legal/subscription-agreement.ts::templateActivationRefusal` | Present. Every draft here would be refused (section 6). |
| Copyright notice | The platform's rights and licensing notice at `/legal` | `lib/branding/platform-rights-notice.ts::platformRightsNotice`, `app/legal/page.tsx` | Present; no takedown procedure (draft 16). |
| Privacy notice | "PENDING OWNER / COUNSEL APPROVAL" until an approved, active, hashed notice exists | `lib/privacy/privacy-notice-evidence.ts::PRIVACY_NOTICE_PENDING_LABEL`, `app/privacy/request/page.tsx` | Held, correctly. Draft 04 is the proposed text. |
| Privacy requests | Request form for access, deletion, correction and opt-out | `app/privacy/request/dsar-form.tsx` | At `55dac3d38`: said the platform does not sell while contacts can be uploaded to advertising audiences; no limit-sensitive or appeal choice; 45 days on the page and 30 days in the form. After lane 159E1 merged: no blanket claim, one 45-day period, and the two missing choices shown as held draft wording (CM-04-03, CM-04-04). |
| Consent boxes on every public form | The C15 wording (version `c15:2026-12-07` since 2026-12-07): a notice with no box for the reply about the request, then one separate box each for texts, calls and email, never pre-checked | `lib/kernel/compliance/consent-component.ts::consentComponentWording` | Present (structure); the words are draft — pending counsel. The call box names an artificial or AI-generated voice (CM-07-01, CM-07-06); open counsel items in CM-07-08. |
| Held consent wordings | Shown with "DRAFT — HELD FOR OWNER / COUNSEL APPROVAL" until an exact approval is recorded | `lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_HELD_LABEL` | Held, correctly. The email opt-in drafts promise a postal address the footer does not carry (CM-08-05). |
| Marketing email footer | Unsubscribe link and one-click header | `lib/kernel/communications/assemble-email.ts::assembleEmail` | No postal address, no "Advertisement" label, no license line (CM-08-01, CM-08-02, CM-12-03). |
| Trust page | Security description | `app/trust/page.tsx` | Not a legal notice; not reviewed for claims in this lane. |
| Estimate disclaimer | One of six different wordings of "this is an estimate" | `lib/marketing/estimate-sources.ts::ESTIMATE_STILL_DISCLAIMER` | Six spellings of one idea (CM-14-02). |
| Listing media | Brokerage name, license and Equal Housing checks before publishing | `lib/kernel/brand-compliance.ts` | Present for listing media and social posts; absent for email, team and office advertising (draft 12). |
| Terms, cookies, accessibility pages | Do not exist | (no route) | Drafts 02/03, 05 and 10. |

## 3. What is missing, by audience

**Solo agents.** A terms page to link from sign-up; the auto-renewal and cancellation disclosure in one place; what happens to their voice and likeness, data and billing when they join a brokerage or leave (draft 02 R6–R7); the AI and likeness consents written as a release they can revoke (draft 06 Part B); estimate labels on what they send clients (draft 14).

**Teams.** The rule that a team name never appears without the brokerage name (draft 12 L3, not implemented); who on a team may obligate payment (draft 02 R2.2, implemented through the commerce administrator roster); that the team lead accepts for the team and represents the supervising brokerage's approval (draft 02 R2.1). A team lead seeing commission only for the team's own deals is a product rule already in force, not a draft clause.

**Brokerages.** The supplement to the data processing terms, including opt-out propagation to advertising audiences (draft 11 S2, a product defect today); the public fair housing statement (draft 09); the wire fraud warning text for the check that already blocks a transaction without it (draft 13); a consumer terms and privacy template the brokerage publishes as its own (drafts 03, 04 Part 1).

**Multi-office brokerages.** Office license data on office advertising (draft 12 L4, not implemented); the rule that an office head cannot sign for the whole brokerage, only a seat with the organization's aggregated view (already enforced by `lib/legal/subscription-agreement.ts`; draft 02 R2.1 names who accepts); one opt-out across every office (draft 11 S2.2, implemented).

**Consumers.** Terms of use, privacy notice, cookie notice and preference panel, AI disclosure on the chat assistant and on avatar and cloned-voice videos, messaging consent that names an AI voice, email footers with a postal address, fair housing statement, accessibility statement, wire fraud warning, estimate labels, relationship status card and consent to electronic records (drafts 03–10, 13, 14, 17).

**Vendors and lenders.** A lender or title agent is a vendor seat, not a user type (the repository's working rules, §4). They see no financials but their own; the drafts add no lender-specific terms and rely on Packet 1 and Packet 5. Gap for counsel: whether vendor seats need their own short terms and a restriction on using consumer estimates in a credit decision (draft 14 E10, question 4).

**Recruits (business prospects).** A recruiting privacy notice of their own (draft 15); the recruiting page links today to the consumer notice; no deletion job exists for inactive recruits; earnings figures must stay labeled as examples. Recruits are never Contacts, and the product already keeps them apart.

## 4. Onboarding must ask which kind of subscriber this is

Draft 02 R1 proposes that sign-up asks whether the subscriber is a solo agent, a team inside a brokerage, a brokerage with one office, or a brokerage with several offices, and collects for each: the license number and state of the subscriber (and of the supervising broker for an agent or team), the brokerage's legal name and license, the office addresses and office license data for each location, and who may bind the subscriber to pay. The clause map marks this "Not verified" (CM-02-01): this lane did not trace every onboarding field.

## 5. Conventions in this folder

- **Two header lines** on every file: "DRAFT — NOT IN FORCE — requires review by licensed counsel" and the platform's existing banner, which the template machinery reads and refuses to approve or activate (`lib/legal/subscription-agreement.ts::isDraftMarked`).
- **Version and Document ID** on line 7 of every file; this release is `v2026-12-04-draft`.
- **Variables** are written in double square brackets in capitals and listed in the file's Variables table. No price is written; no commission rate is written except as an example a person typed.
- **Code citations** name `path::symbol` and are checked to exist.
- **American English**; "License", never the British spelling. No model names.
- **Sources** carry the date they were retrieved. A source marked "not re-fetched" is cited from general knowledge for counsel to confirm.
- **No third-party prose.** Statutes and rules are summarized; vendor consent phrases are never copied into these drafts, only pointed to where the product already stores them verbatim.

## 6. How an approved text would become live (and why none of these can)

1. Counsel reviews a draft and marks changes. The owner records the approved text.
2. The approved text, without either header line, is stored as a template (agreement, privacy notice) or as an exact consent wording; its sha-256 is computed by `lib/legal/subscription-agreement.ts::agreementContentHash` or by the consent store's caller.
3. A template becomes active only when it is approved, hashed and free of the draft banner (`lib/legal/subscription-agreement.ts::templateActivationRefusal`; the privacy notice resolver adds the same test). A consent wording becomes active only when an approval names its key, its exact version and the hash of its exact text, with a named approver (`lib/kernel/compliance/consent-component.ts::consentWordingActivation`).
4. `SUBMITTED-TEXT-SHA256.tsv` records the hash of each file as submitted. If counsel approves a file unchanged except for removing the two header lines, the approval record should carry the hash of the text actually stored, not these; the register exists so that "which draft did counsel read" has one answer.

The lane guard (`scripts/wave159-l-guard.ts`) proves that each file here carries both header lines and a version, that the template machinery refuses each one as an approved, active version, that the privacy notice resolver keeps draft 04 pending, and that no application code imports or reads this folder.

## Sources (retrieved 2026-12-04 unless marked)

| Source | Used in | Retrieved |
|---|---|---|
| FCC Declaratory Ruling FCC 24-17 (AI-generated voices are "artificial" voices under the TCPA) | 06, 07 | 2026-12-04 |
| FCC order FCC 26-67, 91 FR 67219 (Oct. 26, 2026; effective Nov. 25, 2026) on revocation of consent | 07 | 2026-12-04 |
| Insurance Marketing Coalition v. FCC, 127 F.4th 303 (11th Cir. 2025) | 07 | 2026-12-04 |
| FTC CAN-SPAM compliance guide for business | 08 | 2026-12-04 |
| California CPPA regulations, 11 CCR §7025 (opt-out preference signals) and the automated decisionmaking rules | 04, 05, 11, 15 | 2026-12-04 |
| Colorado artificial intelligence act as amended in 2026 (effective Jan. 1, 2027) | 06, 11 | 2026-12-04 |
| HUD withdrawal of fair housing guidance documents | 09 | 2026-12-04 (year to be confirmed by counsel) |
| 12 CFR 1026.42(i), automated valuation model quality control standards | 14 | 2026-12-04 |
| Texas Data Privacy and Security Act; Texas SB 140 (text messages) | 04, 07 | 2026-12-04 |
| Florida Telephone Solicitation Act, Fla. Stat. §501.059 | 07 | 2026-12-04 |
| Tennessee ELVIS Act; New York S.7676B; California AB 2602 and AB 1836 (digital replicas) | 06 | 2026-12-04 |
| Illinois Biometric Information Privacy Act | 04, 06 | not re-fetched |
| E-SIGN Act, 15 U.S.C. §7001(c) | 17 | not re-fetched |
| DMCA, 17 U.S.C. §512 | 16 | not re-fetched |

## Questions for counsel

1. Which drafts must be approved before any public launch, and in what order?
2. Should the consumer terms and privacy notice (drafts 03 and 04 Part 1) be templates the brokerage adopts as its own, or the platform's own documents?
3. Do vendor and lender seats need their own short terms?
4. Which product defects in the clause map must be fixed before the related text is approved, and which may follow?
