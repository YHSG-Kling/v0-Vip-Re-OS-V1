> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Privacy Notice — layered (consumer notice a subscriber publishes, and the platform's own notice)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-04 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Even if this text were stored as an approved, active privacy notice template, the product's privacy-notice resolver would still show it as pending, because it carries the draft banner (`lib/privacy/privacy-notice-evidence.ts::resolveActivePrivacyNotice`). The guard `scripts/wave159-l-guard.ts` proves that by driving the resolver with this file.

**Relationship to existing text (one canonical path).**
- **Part 1 (consumer notice)** has no survivor. Packet 4 Part A sends a brokerage's clients to the brokerage's own notice, and no such template existed. Part 1 is that template.
- **Part 2 (the platform's own notice)** supersedes Packet 4 Part A (`docs/legal/PACKET-4-PRIVACY-NOTICE-DPA-AND-SUBPROCESSORS.md`) on approval. It keeps Part A's structure and adds what Part A lacks: the opt-out preference signal, cookie and network-address detail, a retention table, the biometric retention schedule for voice clones, automated-decision rights and appeals. On approval Part A is replaced by Part 2 and carries a tombstone naming this file.
- **The short layer** (the notice at collection under every form) is not restated here. Its exact text lives once, in the consent-wording store under the key `notice_at_collection` (`lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_STORE`). Section 1.13 lists the facts that fill its blanks.
- **The subprocessor list** stays Packet 4 Part C, which a guard holds to the code's own registries. Nothing here adds a vendor.

## In plain English

- **If you are a home buyer, seller or other member of the public:** the real estate brokerage whose website or form you used decides what happens to your information. The software company behind the site works for that brokerage and follows its instructions.
- **We collect what you type into forms, what you tell us, and some technical information from your browser** (network address, device type, pages visited). We do not keep the part of a web address after the question mark, and if your browser sends a Global Privacy Control signal we do not link your visits to you.
- **We do not sell your information for money.** If the brokerage uses advertising audiences, that can count as "sharing" under California law, and you can turn it off with one click or with a Global Privacy Control signal.
- **You can ask to see, correct, delete or get a copy of your information, and to opt out.** You never need to give a phone number, make an account or pay to do this.
- **A licensed person is responsible for decisions about you.** Automated scoring helps the brokerage decide whom to call first. It is never used to deny you housing or a service, and you can ask for a person to review anything automated.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber publishing Part 1. | PER-SUBSCRIBER |
| `[[BROKERAGE_CONTACT_EMAIL]]` | The subscriber's privacy contact. | PER-SUBSCRIBER |
| `[[BROKERAGE_OFFICE_ADDRESS]]` | The subscriber's postal address. | PER-SUBSCRIBER |
| `[[PRIVACY_TOLL_FREE_NUMBER]]` | A toll-free number for requests, where the law requires one. | OPEN — counsel decides whether required |
| `[[NOTICE_EFFECTIVE_DATE]]` | Date this version takes effect. | PER-PUBLICATION |
| `[[PLATFORM_LEGAL_ENTITY]]` | The platform operator (Packet 1 variable). | OPEN |
| `[[PLATFORM_PRODUCT_BRAND]]` | The product name. | OPEN |
| `[[PLATFORM_WEBSITE_URL]]` | The platform's public site. | OPEN |
| `[[PRIVACY_CONTACT_EMAIL]]` | The platform's privacy contact (Packet 4 variable). | OPEN |
| `[[PLATFORM_POSTAL_ADDRESS]]` | The platform's postal address. | OPEN |
| `[[VISIT_LOG_RETENTION_DAYS]]` | How long site-visit records are kept. | OPEN |
| `[[LEAD_RECORD_RETENTION_MONTHS]]` | How long an inactive lead or contact record is kept before review for deletion. | OPEN |
| `[[CALL_RECORDING_RETENTION_DAYS]]` | How long call recordings and transcripts are kept, if calls are recorded. | OPEN |
| `[[LOG_RETENTION_DAYS]]` | Operational log retention (Packet 4 variable). | OPEN |
| `[[POST_TERMINATION_RETENTION_DAYS]]` | Export window after a subscription ends (Packet 1 variable). | OPEN |
| `[[BIOMETRIC_DESTRUCTION_DAYS]]` | Maximum days after consent ends or the purpose is met before voice samples and voice models are destroyed. | OPEN — cannot be promised until provider-side deletion exists |
| `[[DSR_RESPONSE_DAYS]]` | Days to answer a request (Packet 4 variable; 45 is the California figure). | OPEN |
| `[[APPEAL_RESPONSE_DAYS]]` | Days to decide an appeal of a refused request. | OPEN |
| `[[STATE_LIST]]` | States whose privacy laws are named (Packet 4 variable). | OPEN |
| `[[ADVERTISING_AUDIENCES_USED]]` | Whether the subscriber uploads contact identifiers to advertising platforms ("yes" or "no"). | PER-SUBSCRIBER |
| `[[CROSS_TENANT_AGGREGATE_USE]]` | Whether the platform uses de-identified, aggregated data across subscribers (Packet 1 variable). | OPEN |

## Part 1 — Consumer Privacy Notice (published by the subscriber)

*Effective `[[NOTICE_EFFECTIVE_DATE]]`. This notice explains how `[[BROKERAGE_LEGAL_NAME]]` ("we") handles personal information collected through our websites, forms, open houses, chat and calls.*

### 1.1 Who is responsible

`[[BROKERAGE_LEGAL_NAME]]` is responsible for your information. We use a software platform operated by `[[PLATFORM_LEGAL_ENTITY]]` as our service provider. It processes your information only to provide its service to us, under a contract that forbids it from selling it or using it for anyone else.

### 1.2 What we collect

| Category | Examples | Where it comes from |
|---|---|---|
| Contact details | Name, email, phone, mailing address | You, on our forms, at open houses, by phone |
| Your request and property interest | The home you asked about, the showing you requested, your price range, timeline (1-3, 3-6 or 6-12 months), your home's address for a value estimate | You |
| Communications | Emails, texts, chat messages, call notes; call recordings and transcripts if a call tells you it is recorded | You and us |
| Transaction records | Offers, contracts, disclosures, and documents you upload for a transaction, such as a pre-approval letter or proof of funds | You, the other side's agent, lenders, title and escrow |
| Device and browsing information | Network (IP) address, browser and device type, pages viewed on our sites, the site that sent you, approximate location derived from the network address | Collected automatically on our websites (see the Cookie Notice) |
| Property and public-record data | Ownership, sale history, tax and listing records about a property | Public records, listing services and property-data providers |
| Inferences | A priority score that estimates how soon you may buy or sell, and your stated timeline bucket | Created by us, with automated tools |
| Consent records | Which boxes you ticked, the exact wording you saw, its version, when | Recorded when you submit a form |

We do not collect precise geolocation, and we do not ask for Social Security numbers on our forms. Financial account details can appear in documents you choose to upload for a transaction; we use them only for that transaction.

### 1.3 How we use it

To answer your request; to provide real estate brokerage services you ask for; to schedule and follow up on showings and open houses; to keep the transaction records the law requires; to send you marketing only if you said yes to it; to decide which requests to answer first; to prevent fraud, including wire fraud; to keep our systems secure; and to meet legal and license-law duties.

### 1.4 Your phone number

We ask for a phone number on our forms so we can reach you about the request you made. Giving it is not permission to send marketing texts or calls. That permission is a separate, optional box. You never need to give a phone number to unsubscribe, to make a privacy request or to complain.

### 1.5 Who we disclose it to

- **Our service providers**, including the software platform and the providers it uses to host, send email and texts, place calls and process documents, under contracts that limit their use.
- **People you ask us to involve**, such as a lender, title or escrow company, inspector or the other side's agent in your transaction. Lenders, vendors and other outside parties see only what your transaction needs, and never your other financial information.
- **The listing service**, when we list your home.
- **Advertising platforms**, only if `[[ADVERTISING_AUDIENCES_USED]]` is "yes": we may upload your email or phone number, scrambled (hashed), so we can show our ads to you or to people like you. California law calls this "sharing" for cross-context behavioral advertising. You can opt out (section 1.8).
- **Authorities**, when the law requires, and a **buyer of our business**, under this notice.

**We do not sell personal information for money.** We do not knowingly sell or share the information of anyone under 16.

### 1.6 Who inside our company can see it

The agent assigned to you, their team lead, our brokerage administrators and our compliance officer. Leads belong to the brokerage, not to an individual agent. Staff of the software platform can see your information only to investigate a support request or a security problem, for a limited time, with every access logged.

### 1.7 How long we keep it

| Information | How long |
|---|---|
| Transaction records (offers, contracts, disclosures, closing documents) | The period your state's license law requires; our default is seven years, five for inspection reports and appraisals |
| Contact and lead records with no activity | `[[LEAD_RECORD_RETENTION_MONTHS]]` months after the last activity, then reviewed for deletion |
| Website visit records | `[[VISIT_LOG_RETENTION_DAYS]]` days |
| Call recordings and transcripts | `[[CALL_RECORDING_RETENTION_DAYS]]` days |
| Opt-out and "do not contact" records | As long as needed to keep honoring your choice |
| Consent records | As long as the consent is used, and then as long as a claim about it could be brought |

### 1.8 Your choices and rights

Depending on where you live, you may have the right to: know what we collect and why; get a copy in a portable format; correct it; delete it; opt out of the sale or sharing of your information and of targeted advertising; limit our use of sensitive information; opt out of profiling or automated decisions that have legal or similarly significant effects; appeal if we refuse a request; and not be treated differently for using these rights.

**How to ask.** Use the request form linked at the bottom of every page, email `[[BROKERAGE_CONTACT_EMAIL]]`, call `[[PRIVACY_TOLL_FREE_NUMBER]]`, or write to `[[BROKERAGE_OFFICE_ADDRESS]]`. We confirm we received your request and verify your identity in a way that fits the request; an opt-out needs no verification. An authorized agent may ask for you with proof of permission.

**When we answer.** We answer within `[[DSR_RESPONSE_DAYS]]` days and tell you if we need more time where the law allows it. We act on an opt-out of sale or sharing as soon as we can. If we refuse, we explain why and how to appeal; we decide an appeal within `[[APPEAL_RESPONSE_DAYS]]` days.

**Global Privacy Control.** If your browser sends a Global Privacy Control signal, we treat it as a request to opt out of sale and sharing for that browser and for any profile we know is yours, and our site shows that the signal was honored. While the signal is on, our sites do not link your visits to you.

### 1.9 Automated tools and decisions

We use automated tools, including AI, to sort and prioritize inquiries, draft messages, answer common questions and estimate values. A licensed person at our brokerage is responsible for every decision about you. We never use automated tools to decide whether to show you a home, whether to work with you, or what price or terms to offer you, and our tools never use a protected characteristic or a stand-in for one. You can ask for a person to review anything an automated tool did and to correct the information it used.

### 1.10 Children

Our sites are not for children under 13, and we do not knowingly collect their information.

### 1.11 Security and incidents

We and our service providers use administrative, technical and physical safeguards. If a security incident affects your information, we tell you as your state's law requires.

### 1.12 Changes and contact

We update the date at the top when this notice changes and tell you of a material change before it applies to information we already hold. Questions: `[[BROKERAGE_CONTACT_EMAIL]]` or `[[BROKERAGE_OFFICE_ADDRESS]]`.

### 1.13 Facts that fill the notice at collection

The store entry `notice_at_collection` has blanks for categories, purposes, retention and sale or sharing. For each form door, categories come from `lib/kernel/compliance/consent-component.ts::CONSENT_DOOR_COLLECTS`, purposes from section 1.3, retention from section 1.7, and the sale or sharing sentence from section 1.5. The store's own approval rule (an exact text, its version and its SHA-256, approved by a named approver) decides when it may be shown (`lib/kernel/compliance/consent-component.ts::consentWordingActivation`).

## Part 2 — The platform's own notice (supersedes Packet 4 Part A on approval)

*Effective `[[NOTICE_EFFECTIVE_DATE]]`. `[[PLATFORM_LEGAL_ENTITY]]` operates `[[PLATFORM_PRODUCT_BRAND]]` and the website at `[[PLATFORM_WEBSITE_URL]]`.*

### 2.1 Our two roles

We are the business for information about our subscribers' users, people who sign up or ask about the service, and visitors to our own website. We are a service provider for the information subscribers store about their own clients and prospects (Part 1 above is the template subscribers publish for them). Recruits a subscriber is talking to are covered by the Recruiting Privacy Notice (draft 15), not by Part 1.

### 2.2 What we collect as the business

Packet 4 Part A §A.2 is kept as written, with three additions: (a) the network address, browser, device and pages viewed on our own site, collected by our hosting provider's analytics; (b) the acceptance record for the terms you accepted, including the version label and the hash of the exact text; and (c) for an agent who chooses to create a voice clone or digital avatar of themselves, the voice recordings, the consent recording and the resulting voice model, which some states treat as biometric information (section 2.5).

### 2.3 Cookies and similar technology

See the Cookie Notice (draft 05). Our own site uses cookies needed to sign you in and keep you signed in, a referral cookie when you arrive through a partner link, and the hosting provider's analytics.

### 2.4 Tenant separation

Each subscriber's records are stored as that subscriber's. We do not use one subscriber's client information for another subscriber. We use de-identified, aggregated information across subscribers only as `[[CROSS_TENANT_AGGREGATE_USE]]` describes.

> **Drafting note (not notice text).** Packet 4 Part A §A.9 and Part F state that tenant isolation is enforced. The integrator's open-loop record lists confirmed cross-tenant defects. Neither Part A's sentence nor Part F may be published until those defects are closed and the release gate for tenant isolation is met. Section 2.4 promises only what the product's design intends; counsel decides whether even that may be published before the gate.

### 2.5 Voice and likeness information (biometric retention schedule)

If an agent records a voice sample or consent video to create a voice clone or digital avatar of themselves, we: tell them in writing what is collected, why and for how long; obtain their written consent before collection; use it only for the uses they turned on; never sell it; never disclose it except to the provider that builds the voice or avatar; and destroy the samples, consent recording and voice model within `[[BIOMETRIC_DESTRUCTION_DAYS]]` days after the agent revokes consent, leaves the subscriber that used it, or the purpose ends — whichever comes first.

> **Drafting note (not notice text).** The product revokes the clone from every use (`lib/did/voice-consent.ts::revokeClonedVoiceEverywhere`), but deleting the voice model at the provider is not yet implemented. Section 2.5 must not be published until it is, because the destruction promise would be untrue.

### 2.6 Retention

Account and billing records: the life of the subscription plus `[[POST_TERMINATION_RETENTION_DAYS]]` days, and longer where tax or legal duties require. Acceptance records: as long as the agreement can be enforced. Operational logs: `[[LOG_RETENTION_DAYS]]` days. Website visit records: `[[VISIT_LOG_RETENTION_DAYS]]` days. Voice and likeness information: section 2.5.

### 2.7 Rights, the opt-out preference signal and appeals

The rights, the request methods, Global Privacy Control handling and the appeal process in Part 1 §1.8 apply to us as the business, at `[[PLATFORM_WEBSITE_URL]]/privacy/request` or `[[PRIVACY_CONTACT_EMAIL]]`. Residents of `[[STATE_LIST]]` have the rights their state's law provides. Where the EU or UK General Data Protection Regulation applies, we answer within one month and you may complain to your data protection authority.

### 2.8 Incidents

If a security incident affects information we hold as the business, we notify affected people and regulators as the law requires. If it affects information we process for a subscriber, we notify the subscriber within the time the data processing addendum sets (draft 11).

### 2.9 Contact

`[[PRIVACY_CONTACT_EMAIL]]` or `[[PLATFORM_POSTAL_ADDRESS]]`.

## Conditions that must be true before either Part is published

1. **Advertising audiences honor opt-outs.** `lib/ads/audience-eligibility.ts::isAudienceUploadEligible` decides whether a contact's identifiers may be uploaded to an advertising platform. At commit `55dac3d38` it did not consult an opt-out of sale or sharing or a Global Privacy Control signal. Since lane 159E1 (integration head `185a48fa9`) it refuses anyone with a recorded opt-out of sale or sharing, including one recorded because the browser sent the signal with a consented form, and refuses an unreadable record too (`lib/ads/audience-eligibility.ts::hasAudienceShareOptOut`). Counsel confirms this is enough for section 1.5 before publication.
2. **The request page stops saying "we do not sell" as a blanket statement.** At commit `55dac3d38`, `app/privacy/request/dsar-form.tsx` described the opt-out choice as "we do not sell, but you can confirm" and offered no "limit sensitive information" or "appeal" choice, and `app/privacy/request/page.tsx` stated 45 days while the form stated 30 days for GDPR. After lane 159E1 merged, the blanket claim is gone, the opt-out choices say what an applied opt-out does, the page and the form state one 45-day period, and the limit-sensitive and appeal choices are shown as held draft wording that cannot yet be submitted, because no stored request type exists for either. Before publication, each needs its own request type, or counsel accepts the route of describing it in the request's notes.
3. **The privacy notice page exists.** Every form links to `/privacy/request#notice`; the resolver shows a pending label until an approved, active, banner-free version exists.
4. **Section 2.5 and the Part F isolation statement** wait for the conditions in their drafting notes.

## Code this draft describes

- `lib/privacy/privacy-notice-evidence.ts::resolveActivePrivacyNotice` — only an approved, active, banner-free, hashed notice is shown as active.
- `lib/privacy/privacy-notice-evidence.ts::recordPrivacyNoticeEvidence` — what is recorded when a notice is shown or acknowledged.
- `lib/lead-intelligence/visitor-identity-resolver.ts::readGpcSignal` — the Global Privacy Control reader.
- `lib/lead-intelligence/visitor-site-binding.ts::privacySafeVisitUrl` — the query string is dropped from recorded visits.
- `lib/lead-intelligence/visitor-site-binding.ts::pageHostRegisteredForTenant` — a visit is recorded only for a site registered to that subscriber.
- `lib/privacy/contact-pii-redaction.ts::contactRedactionPatch` — how a deletion request redacts a contact.
- `lib/kernel/document-custody.ts::RETENTION_DEFAULTS` — the seven- and five-year transaction-record defaults in §1.7.
- `lib/auth/lead-visibility.ts::LEAD_DESK_USER_TYPES` — who may see leads (§1.6).

## Sources (retrieved 2026-12-04)

- California Consumer Privacy Act regulations, 11 CCR §7000 et seq., including §7025 (opt-out preference signals) and the regulations effective January 1, 2026 on risk assessments and automated decision-making technology (compliance with the automated-decision rules from 2027) — retrieved 2026-12-04 through public summaries; the regulation text was not read in full.
- An analysis published January 2026 reporting that a business must now display whether it processed an opt-out preference signal — retrieved 2026-12-04; counsel to confirm against §7025 as amended.
- Texas Data Privacy and Security Act, Tex. Bus. & Com. Code ch. 541 (the sensitive-data sale notice applies only if sensitive data is sold; small-business treatment) — retrieved 2026-12-04.
- Colorado's 2026 act replacing its 2024 artificial intelligence act (signed May 14, 2026, effective January 1, 2027): notice before use, an explanation within 30 days of an adverse outcome, correction and human review; attorney-general enforcement — retrieved 2026-12-04; bill number to be confirmed by counsel.
- Illinois Biometric Information Privacy Act, 740 ILCS 14 (written release, public retention schedule, destruction) — statute known; not re-fetched.
- GDPR Article 12(3) (one month, extendable) — not re-fetched.

## Questions for counsel

1. Does a brokerage that uploads hashed contact identifiers to an advertising platform "share" under the CCPA, and does any of its states treat it as a "sale"?
2. Which subscribers will meet a state law's thresholds? Should Part 1 be written to the strictest state for every subscriber regardless?
3. Is the priority score in §1.2 and §1.9 "profiling in furtherance of decisions that produce legal or similarly significant effects" (housing) under any state law or under the California automated-decision rules, given that it only orders follow-up?
4. Is a toll-free number required for a brokerage that deals with consumers in person?
5. What destruction period may `[[BIOMETRIC_DESTRUCTION_DAYS]]` promise once provider-side deletion exists, and is the written-release step in §2.5 satisfied by the existing consent flow?
6. Must §1.7's transaction-record period be stated per state rather than as a default?
