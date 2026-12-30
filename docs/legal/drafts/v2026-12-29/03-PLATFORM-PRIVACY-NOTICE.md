> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Platform Privacy Notice

Version: v2026-12-29-draft · Document ID: VIP-LEGAL-W159-SUB-03-R1 · Document key: `platform_privacy_notice` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `bad8b8671`

**Revision.** Rebuilt 2026-12-30 (wave 160, lane LP2) from the served 2026-12-07 text, the packet's corrections and the code as it stands. It is NOT the revision that was lost. The served text is unchanged. No citation was re-read.

**Status.** HELD for licensed counsel. The approval record type exists (`platform_contract_templates.contract_type = 'privacy_notice'`, read by `lib/privacy/privacy-notice-evidence.ts::resolveActivePrivacyNotice`), and that resolver keeps any banner-marked text PENDING. At sign-up this notice is ACKNOWLEDGED, never "consented to": a notice is not a contract.

**Consolidates.** Part 2 of `docs/legal/drafts/v2026-12-04/04-PRIVACY-NOTICE.md` (the platform's own notice), which supersedes Packet 4 Part A on approval. Part 1 of that draft (the notice a brokerage publishes) continues as document 04 of this set.

## In plain English

VIPAgents.ai is responsible for information about people who visit the platform's own website, people who ask about or sign up for a subscription, and the people who use a subscriber's account. It is NOT the responsible business for a brokerage's own clients and leads: on a brokerage's website, or inside a brokerage's records, the brokerage is responsible and VIPAgents.ai only processes the information for it (document 04 and the Data Processing Addendum, document 06). The notice lists what is collected and why, who receives it, how long it is kept, the rights people have under state privacy laws, how a browser's Global Privacy Control signal is treated, and how to make a request.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[PRIVACY_CONTACT_EMAIL]]` | Privacy request email | Owner decision D9 — open |
| `[[TOLL_FREE_REQUEST_NUMBER]]` | Toll-free number for requests where a state requires one | Owner decision — open |
| `[[PLATFORM_NOTICE_ADDRESS]]` | Postal address | Owner decision D9 — open |
| `[[SALE_OR_SHARE_STATEMENT]]` | Whether any personal information is sold or shared for cross-context behavioral advertising | Owner and counsel, against the cookie inventory in document 05 — open |
| `[[RETENTION_SCHEDULE]]` | Retention period for each category | Owner decision D8 — open |
| `[[ACCEPTANCE_RECORD_RETENTION_YEARS]]` | Years an acceptance record is kept after the account ends | Owner decision — open |
| `[[RESPONSE_DAYS]]` | Days to answer a request | Counsel — 45 days is the common statutory period |
| `[[AI_VENDOR_RETENTION_TERMS]]` | What AI service providers keep | Owner decision D11 — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-29-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. Who is responsible

VIPAgents.ai is responsible for the personal information described in this notice: information about visitors to the platform's own website, people who ask us about the Service, people who sign up for a subscription, and the people who use a subscriber's account. This notice does not cover a real estate brokerage's own clients, leads and website visitors. For that information the brokerage is responsible, its own privacy notice applies, and VIPAgents.ai processes the information only on the brokerage's instructions, as its service provider.

### 2. What we collect

- Contact and identity details: name, work email address, phone number if you give it, and the business you work for.
- Business details: brokerage or team name, license details you enter, city and state, plan and seats.
- Billing details: plan, billing status and history. Card numbers are handled by our payment processor; we do not store full card numbers.
- Acceptance records: which version of each legal document you accepted or acknowledged, the fingerprint of its text, the time, your network address and your browser.
- Device and usage information: network address, browser type, pages visited and actions taken in the Service, collected with cookies and similar technology as the Cookie Notice explains.
- Communications with us, including calls and chats with our support and sales assistants, which may be handled by AI and may be recorded where you are told so.
- Voice and likeness information, only if you choose to set up an AI voice or video likeness of yourself, as the AI, Voice-Clone and Likeness Rules describe.

### 3. How we use it

To provide and secure the Service, create and manage accounts, bill, give support, prevent fraud and abuse, keep the records the law requires, improve the Service, and tell business contacts about the Service where they have not opted out. We send marketing email only to people who chose to receive it or where the law otherwise allows, and every marketing email has a working unsubscribe link.

### 4. Who receives it

Our service providers (hosting, database, email, messaging, payment, AI and video providers), each bound by contract to use the information only to provide services to us; professional advisers; authorities where the law requires; and a successor if the business is transferred. [[SALE_OR_SHARE_STATEMENT]]

### 5. How long we keep it

As set out in our retention schedule: [[RETENTION_SCHEDULE]]. Acceptance records are kept for the life of the account and [[ACCEPTANCE_RECORD_RETENTION_YEARS]] years after it ends, so that what was agreed can be proven. AI service providers keep information only as their terms allow: [[AI_VENDOR_RETENTION_TERMS]].

### 6. Your rights

Depending on the state you live in, you may have the right to know what personal information we hold about you and to get a copy, to correct it, to delete it, to opt out of its sale or sharing for targeted advertising and of profiling that produces significant effects, to limit the use of sensitive personal information, and to appeal our decision on your request. We will not treat you differently for using these rights. You can make a request on our privacy request page, by email to [[PRIVACY_CONTACT_EMAIL]] or by calling [[TOLL_FREE_REQUEST_NUMBER]]. We verify requests before acting on them, and an authorized agent may make a request for you. We answer within [[RESPONSE_DAYS]] days, and tell you if we need more time where the law allows it. A signed-in user can also ask on My Profile for their own account, or the brokerage owner for the brokerage account, to be deleted. We reply by email and in the app with what is removed and what the law requires us to keep, and a person carries it out; nothing is deleted by the request itself.

### 7. Global Privacy Control

If your browser sends a Global Privacy Control signal, we treat it as a request to opt out of the sale or sharing of your personal information and of targeted advertising for that browser, and, when you are signed in, for your account.

### 8. AI and automated processing

We use AI to provide features of the Service, such as drafting, organizing and answering questions. We do not make decisions that produce legal or similarly significant effects about you solely by automated means.

### 9. Children

The Service is for business use by adults. We do not knowingly collect personal information from anyone under 16.

### 10. Security

We use administrative, technical and physical safeguards suited to the information, including keeping each subscriber's records separate. If a security incident affects your personal information, we will notify you as the law requires.

### 11. Changes and contact

We will post changes here with a new version label and fingerprint, and tell account holders about material changes before they take effect. Questions: [[PRIVACY_CONTACT_EMAIL]], or write to [[PLATFORM_NOTICE_ADDRESS]].
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-03-01 | §1 the platform site names VIPAgents.ai; a brokerage site names the brokerage | `lib/legal/subscription-agreement.ts::resolvePrivacyController` rendered on `app/legal/page.tsx` | `data_steward` | Present |
| PL-03-02 | §2 acceptance records with version, fingerprint, time, network address, browser | `app/actions/public/tos-acceptance.ts::recordTosAcceptanceAction` | `compliance_officer` | Present |
| PL-03-03 | §6 requests by page, email and phone | `app/privacy/request/page.tsx` | `data_steward` | Partial — the email address and phone number are variables |
| PL-03-04 | §7 Global Privacy Control honored for the browser and the account | `docs/legal/drafts/v2026-12-04/05-COOKIE-NOTICE-AND-PREFERENCES.md` (required product changes) | `data_steward` | Not verified |
| PL-03-05 | §3 marketing email only by choice, with unsubscribe | `app/actions/superadmin/platform-growth.ts::getPlatformMarketingConsent` | `platform_sentinel` | Held — the wording awaits approval |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- California Consumer Privacy Act as amended by the California Privacy Rights Act, Cal. Civ. Code § 1798.100 et seq.; regulations, Cal. Code Regs. tit. 11, § 7000 et seq., including § 7025 (opt-out preference signals) and the updated regulations effective January 1, 2026 (automated decisionmaking technology, risk assessments, cybersecurity audits).
- Colorado Privacy Act, Colo. Rev. Stat. § 6-1-1301 et seq. (universal opt-out mechanism, effective July 1, 2024); Connecticut Data Privacy Act; Virginia Consumer Data Protection Act, Va. Code § 59.1-575 et seq.; Texas Data Privacy and Security Act; Oregon Consumer Privacy Act; and the other state comprehensive privacy laws counsel lists for the subscriber footprint.
- CAN-SPAM Act, 15 U.S.C. § 7701 et seq. (marketing email).
- The draft v2026-12-04/04 Part 2 and Packet 4, read at commit `79b5b19e5`.

## Questions for counsel

1. Which state laws reach VIPAgents.ai as a business today (thresholds), and should the notice be written to the strictest regardless?
2. §4: is any data sold or shared for cross-context behavioral advertising (for example through advertising pixels on the platform site)? The answer fills the sale-or-share statement.
3. §7: should a Global Privacy Control signal apply to the signed-in account automatically in every state, or only where the law requires?
4. §2: is a voice print or face model used for an AI likeness "biometric" or "sensitive" information in each state, and does it need written consent beyond the AI rules (document 07)?
