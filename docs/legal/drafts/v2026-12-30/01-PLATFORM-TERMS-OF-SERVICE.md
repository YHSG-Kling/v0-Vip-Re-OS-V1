# Platform Terms of Service

Version: v2026-12-31 (a revision within the v2026-12-30 set) · Document ID: VIP-LEGAL-W159-SUB-01-R3 · Document key: `platform_terms` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). Not binding: this document has no approval record type until `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` is applied. `lib/legal/subscription-agreement.ts::legalDocumentBinding` refuses every document without one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R3, 2026-12-31: the owner approved the business terms (2026-12-31, "Approve the terms"): §13 states the liability limits and the higher limit, and what neither limit covers; §15 states the informal period, binding individual arbitration with the American Arbitration Association, the class waiver, the carve-outs and the courts. The governing law and the county of the courts and the arbitration seat are read from the platform's settings record. The rest of the text is R2's.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 01). Main changes:

- the short-form set (01, 02, 06) is made the whole contract;
- the warranty disclaimer and liability limits are made conspicuous and given standard exclusions;
- a defense procedure is added to the claims clause;
- the disputes clause is written to work for either court or arbitration, without a shortened limitation period;
- change-of-terms works by acceptance only;
- the owner's no-deletion-clock ruling replaces the export window;
- the set's stated defaults fill the service level (none) and the cross-subscriber data rule (none).

**Consolidates.** The master agreement `docs/legal/PACKET-1-PLATFORM-SUBSCRIPTION-AND-SERVICES-AGREEMENT.md` and the rider `docs/legal/drafts/v2026-12-04/02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md`, cut down to the subscriber-facing terms a person reads before signing up. Question 1 below makes documents 01, 02 and 06 the whole contract. Packet 1 stays in the repository as the drafting history and is not incorporated.

## In plain English

These are the general rules for using the software. VIPAgents.ai is the company. The product name is a setting the owner has not chosen yet, so the text says "the Service" and the page shows the current product name beside it.

The terms say:

- who may use the Service;
- that the subscriber owns its data;
- that the AI works inside limits the subscriber sets and never signs or accepts anything for a person;
- that the subscriber is the sender of its own messages;
- how liability, disputes and changes work.

Prices and renewal are in the Subscription Agreement (document 02), not here.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[PLATFORM_LEGAL_ENTITY]]` | The registered legal name of the company that trades as VIPAgents.ai | OPEN — owner (D1). Clearance memo, part C |
| `[[PLATFORM_ENTITY_TYPE_AND_STATE]]` | Entity type and state of formation | OPEN — owner (D1). Clearance memo, part C |
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[GOVERNING_LAW]]` | The law of the state the platform company is organized in | PLATFORM RECORD — filled from the platform's settings record (`product_brand.stateOfOrganization`; the owner gave Florida 2026-12-31, written by migration m1612). Open until the record holds it |
| `[[VENUE]]` | The county of the platform's main office, and its state: the state courts and the arbitration seat | PLATFORM RECORD — filled from the settings record (`product_brand.mainOfficeCounty` with `stateOfOrganization`). The owner gave Santa Rosa County, Florida, 2026-12-31 (migration m1612, written, not applied); open until the record holds it |
| `[[FEDERAL_VENUE]]` | The federal court for the district that includes that county | PLATFORM RECORD — filled from the settings record (`product_brand.federalDistrictCourt`): the United States District Court for the Northern District of Florida (clearance memo A.10). Open until the record holds it |
| `[[DISPUTE_FORUM]]` | Binding individual arbitration, with its carve-outs | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §15 |
| `[[ARBITRATION_PROVIDER]]` | American Arbitration Association, Commercial Arbitration Rules | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §15 |
| `[[CLASS_WAIVER]]` | Individual claims only | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §15 |
| `[[DISPUTE_INFORMAL_PERIOD_DAYS]]` | 30 days | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §15 |
| `[[LIABILITY_CAP]]` | The fees paid or owed in the 12 months before the event, and the higher limit | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §13 |
| `[[PLATFORM_NOTICE_ADDRESS]]` | Postal address for legal notices | OPEN — owner (D9) |
| `[[PLATFORM_NOTICE_EMAIL]]` | Email address for legal notices | OPEN — owner (D9) |
| `[[SLA]]` | Service level | FILLED with the set's stated default (D4): no service-level commitment unless a signed order form states one. The owner may change it before approval |
| `[[CROSS_TENANT_AGGREGATE_USE]]` | Use of de-identified data across subscribers | FILLED with the set's stated default (D10): none without the subscriber's written agreement. The owner may change it before approval |
| `[[EXPORT_WINDOW_DAYS]]` | Export window after the end | REMOVED: the owner ruled "Keep no clock" (OI-W160-6). Export is available on request |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-31. Effective date: [[EFFECTIVE_DATE]].

### 1. Who we are and what these terms cover

VIPAgents.ai ([[PLATFORM_LEGAL_ENTITY]], a [[PLATFORM_ENTITY_TYPE_AND_STATE]]) provides a software platform for real estate brokerages, teams and agents (the "Service"). The Service is offered under the product name shown where you signed up. These Terms apply to everyone who creates an account or uses the Service.

They work together with:

- the Subscription Agreement and Automatic Renewal Terms;
- the Acceptable Use Policy;
- the AI, Voice-Clone and Likeness Rules;
- the Calling and Texting Consent Terms;
- the Fair Housing Statement;
- the Electronic Records and Signature Consent;
- for a business subscriber, the Data Processing Addendum.

The Platform Privacy Notice and the Cookie Notice explain how we handle personal information. They are notices, not contracts.

### 2. Who may use the Service

The Service is for business use by real estate professionals and their staff. You must be at least 18 years old. If you accept these Terms for a brokerage, team or other organization, you confirm that you are authorized to bind it. A person with an ordinary seat in an organization's account cannot accept the organization's subscription agreement for it. That acceptance is given by the organization's authorized signatory inside the Service.

### 3. Your account

You are responsible for keeping sign-in details private and for the people you invite. Each subscriber's records are kept separate from every other subscriber's. Inside a subscriber's account, the subscriber decides who may see which records, and the Service enforces those roles.

### 4. Your data

Your contacts, leads, documents and content remain yours. We process them only to provide the Service to you, as the Data Processing Addendum describes. We do not use them to train general-purpose models. We do not combine one subscriber's data with another's for any purpose, even in de-identified or aggregated form, unless that subscriber agrees in writing.

You can ask for an export of your records at any time, during your subscription or after it ends. Ending a subscription does not delete your records. The Subscription Agreement explains how to ask us to delete them.

### 5. AI features and automation

The Service includes AI assistants that can draft, organize and carry out tasks. They act only within the authority you set, and anything consequential waits for a person to approve it. An AI assistant never signs, accepts or agrees to any contract, consent or legal document for a person. It never spends money beyond the limits you set.

The Service keeps a record of each consequential action:

- who or what started it, and why;
- which rule allowed it;
- what it cost;
- what happened.

AI output can be wrong. You remain the licensed professional. You review what the Service drafts before it reaches a person wherever these Terms or the AI, Voice-Clone and Likeness Rules require it.

### 6. Messages and advertising you send

When you use the Service to email, text or call people, or to publish advertising, you are the sender and the advertiser. You are responsible for:

- having the consent the law requires;
- honoring opt-outs;
- following the Calling and Texting Consent Terms and the Fair Housing Statement;
- following the advertising rules of your state's real estate commission and of your multiple listing service, including showing your brokerage's licensed name.

The Service blocks some messages and advertising it can tell are not permitted. Its checks do not replace your own obligations.

### 7. Third-party services

Some features connect to services run by other companies, such as payment, messaging, data and video providers. Their terms also apply to your use of them. We are not responsible for a third-party service's availability or for content it supplies.

### 8. Acceptable use

You agree to follow the Acceptable Use Policy. We may remove content, or suspend a feature, that breaks it.

### 9. Our property

The Service, its software, design and content belong to us or our licensors and are protected by copyright and other laws. The copyright notice on our legal page applies. While you subscribe, you have a limited, non-exclusive, non-transferable right to use the Service for your business. If you send us suggestions, we may use them without obligation to you.

### 10. Availability and support

We use commercially reasonable efforts to keep the Service available and to fix problems. The Service has no service-level commitment or service credits unless an order form you signed states one. We may change features. We will not remove a core feature you are paying for during a paid period without telling you in advance.

### 11. Suspension and ending

We may suspend access:

- if a payment is overdue, as the Subscription Agreement describes;
- if your use breaks these Terms or the law;
- if your use threatens the security of the Service or of other subscribers.

Suspension never switches off consumer protections: opt-out requests and privacy requests are still honored. You may end your subscription as the Subscription Agreement describes.

### 12. Disclaimers

Home value estimates, net sheets and closing-cost figures in the Service are estimates. They are not appraisals, Loan Estimates or Closing Disclosures (see the Property Estimate, Net Sheet and Home Value Disclaimers). The Service does not give legal, tax or lending advice.

**To the extent the law allows, the Service is provided "as is" and "as available". We disclaim all implied warranties, including the warranties of merchantability, fitness for a particular purpose and non-infringement.**

### 13. Limits on liability

**To the extent the law allows:**

- **neither party is liable for indirect, incidental, special, consequential or punitive damages, or for lost profits or lost data, even if told they were possible;**
- **each party's total liability arising out of the Service is limited to the fees you paid or owed for the Service in the 12 months before the event that gave rise to the claim.**

**A higher limit applies instead to the claims below: two times the fees you paid or owed for the Service in the 12 months before the event that gave rise to the claim. It covers:**

- **a party's breach of its confidentiality, data-protection or security obligations, including those in the Data Processing Addendum;**
- **a call or text the Service sent to a number after the Service had recorded a stop request from that number, or at a time outside the calling hours the Service applies to that number.**

These limits do not apply to:

- your obligation to pay for the Service;
- a party's obligations under section 14;
- a party's fraud, gross negligence or willful misconduct;
- your responsibility for your contact lists, the consents you collect, and the content of your advertising and messages, including claims under telephone consumer protection and fair housing laws;
- anything else the law does not allow to be limited.

### 14. Responsibility for claims

You will defend us against third-party claims arising from your content, your messages, your advertising or your breach of these Terms. You will pay the resulting damages and costs a court awards, or that you agree to in a settlement. We will do the same for you against third-party claims that the Service itself infringes someone else's intellectual property.

The party asking for a defense must:

- tell the other promptly;
- let it control the defense and settlement;
- give reasonable help, at the defending party's cost.

No settlement may admit fault for, or impose an obligation on, the defended party without its written consent.

### 15. Disputes

These Terms are governed by the law of [[GOVERNING_LAW]], without regard to its conflict-of-laws rules. The United Nations Convention on Contracts for the International Sale of Goods does not apply.

Before starting a claim, a party sends the other a written description of the dispute. Both then try in good faith to resolve it informally for 30 days.

If the dispute is not resolved, it is decided by binding individual arbitration, administered by the American Arbitration Association under its Commercial Arbitration Rules, using its expedited procedures where they apply. One arbitrator decides the dispute. The arbitration is seated in [[VENUE]], and hearings may be held by video.

Claims are brought only individually, never as a class, collective or representative action. If a court refuses to enforce this waiver for a claim, that claim is decided in court, never in class arbitration.

Whatever forum applies, either party may:

- bring an individual claim in small-claims court;
- ask a court for an order to stop the misuse of its intellectual property, confidential information or data;
- go to court to collect unpaid fees.

A claim that is decided in court is heard in the state courts located in [[VENUE]], or in the [[FEDERAL_VENUE]]. If a claim is heard in court, each party waives trial by jury to the extent the law allows.

### 16. Changes to these Terms

Each version of these Terms has a version label and a fingerprint (a SHA-256 hash of its text), both shown on our legal page. Each new version is shown to you, and you are asked to accept it, before it binds you. Until you accept it, the version you accepted continues to apply. If you do not want to accept a new version, you may cancel as the Subscription Agreement describes. The version you accepted, and the fingerprint of its text, stay on record.

### 17. Notices

We send notices electronically, as the Electronic Records and Signature Consent describes. Legal notices to us go to [[PLATFORM_NOTICE_ADDRESS]] or [[PLATFORM_NOTICE_EMAIL]].

### 18. General

**Order of documents.** If documents conflict, this order applies:

1. an order form or quote you signed;
2. the Subscription Agreement;
3. the Data Processing Addendum, for personal information;
4. these Terms;
5. the policies these Terms name.

**Assignment.** You may not transfer your account without our consent. We may transfer these Terms to a successor in a merger or a sale of the Service, and we will tell you if we do.

**Other terms.**

- Neither party is responsible for delays caused by events beyond its reasonable control.
- The parties are independent contractors.
- No one else has rights under these Terms.
- If a provision is unenforceable, the rest remains in effect.
- Provisions that by their nature should survive the end of your subscription do survive it.
- These Terms and the documents listed in section 1 are the entire agreement about the Service. They replace any earlier proposal or draft.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-01-01 | §1–§18 the whole text, by exact version | `app/legal/page.tsx` (document view) and `app/get-started/trial-funnel-form.tsx` (link beside the Terms box) | `compliance_officer` | Present — status label per clearance memo string B-20; not binding until approved |
| PL-01-02 | §2 a seat user cannot bind the organization | `lib/legal/subscription-agreement.ts::assessSignatoryAuthority` | `compliance_officer` | Present |
| PL-01-03 | §5 an AI assistant never accepts or signs for a person | `lib/legal/subscription-agreement.ts::clickwrapRefusal` (only a person's own browser submission is accepted) | `compliance_officer` | Present |
| PL-01-04 | §16 version, fingerprint and acceptance of each new version | `app/actions/public/tos-acceptance.ts::checkCurrentUserTosStatusAction` and `app/components/layout/tos-reacceptance-banner.tsx` | `compliance_officer` | Present — documents are prompted only where binding in production |
| PL-01-05 | §11 consumer protections continue during suspension | `docs/legal/drafts/v2026-12-04/02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md` (R8) | `compliance_officer` | Not verified |
| PL-01-07 | §13 the higher limit for a call or text sent after a recorded stop, or outside the calling hours the Service applies | `lib/kernel/compliance/require-contact-consent.ts` (a recorded stop blocks the send) and `lib/communication/tcpa-gate.ts` (`checkQuietHours`, from `lib/communication/call-compliance.ts`) | `compliance_officer` | Present — the clause names only these two controls |
| PL-01-06 | §4 no deletion on a timer; export on request | `docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md` | `data_steward` | Partial — export on request is staff-assisted |

## Sources (read 2026-12-30 for this revision)

- Electronic Signatures in Global and National Commerce Act, 15 U.S.C. § 7001 (electronic formation of contracts), and the Uniform Electronic Transactions Act as adopted by the states. Not re-read 2026-12-30.
- Federal Arbitration Act, 9 U.S.C. § 2. AT&T Mobility LLC v. Concepcion, 563 U.S. 333 (2011), on the enforceability of individual-arbitration and class-waiver terms. Not re-read 2026-12-30 (unverified).
- U.C.C. § 2-316(2): a disclaimer of merchantability must mention merchantability and be conspicuous. Read as a conservative drafting floor for software; not re-read 2026-12-30.
- Copyright Act, 17 U.S.C. § 101 et seq.
- Owner rulings in force 2026-12-30: OI-W160-6 "Keep no clock"; the index's stated defaults D4 (no service level) and D10 (per-subscriber only).
- Packet 1 §20 (disputes, read 2026-12-30), the rider v2026-12-04/02, and the code named in the clause map, read at commit `0c9a09152`.

## Questions for counsel — answered 2026-12-30

1. **Should the approved set be this short form with Packet 1 incorporated by reference, or should Packet 1 be retired in favor of documents 01, 02 and 06?**
   - **Answer.** Retire Packet 1 as an operative document. Assent is proved by what the person was shown and checked, and the receipt fingerprints only documents 01–12. A long-form agreement brought in by reference, but never shown at the box, invites an argument about what was agreed. Packet 1 stays in the repository as drafting history.
   - **Wording.** §18 names the documents that make up the entire agreement, and says they replace any earlier draft.
2. **Is a clickwrap with separate required boxes sufficient assent for a business subscriber in every state?**
   - **Answer.** Yes. The design has unchecked boxes the person checks themselves, a conspicuous link to the exact version beside each box, and a receipt with the version, fingerprint, time, address and browser. That is the conspicuous-notice-plus-affirmative-act form that courts enforce, and E-SIGN and UETA give it legal effect in every state. Case law was not re-read 2026-12-30.
   - **Wording.** No change to the text. The design stays as it is (index §2, step 4).
3. **Arbitration and a class waiver for business subscribers: recommended, and with which carve-outs?**
   - **Answer.** Recommended, for business subscribers: individual arbitration under the commercial rules of a national provider, with a class waiver. The carve-outs are small-claims court and court orders to stop misuse of intellectual property or confidential information. The FAA and Concepcion support enforcement (not re-read). The choice is the owner's (D2).
   - **Wording.** §15 works for either choice. It contains no one-year limitation period, because several states forbid shortening the statutory period.
4. **The cap amount, and whether data-protection obligations carry a separate, higher cap?**
   - **Answer.** Recommended general cap: the amounts the subscriber paid for the Service in the 12 months before the event that gave rise to the claim. Data-protection obligations should carry the separate, higher cap in the DPA, because a breach costs far more than a year's fees. Both amounts are the owner's (D3, part C).
   - **Wording.** §13 is bold. It points to the DPA's cap and excludes payment obligations, defense obligations, and fraud, gross negligence or willful misconduct.
