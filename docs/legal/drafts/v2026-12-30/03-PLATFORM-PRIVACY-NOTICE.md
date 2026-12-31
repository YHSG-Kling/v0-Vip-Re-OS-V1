# Platform Privacy Notice

Version: v2026-12-31 (a revision within the v2026-12-30 set) · Document ID: VIP-LEGAL-W159-SUB-03-R3 · Document key: `platform_privacy_notice` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). The approval record type exists (`platform_contract_templates.contract_type = 'privacy_notice'`, read by `lib/privacy/privacy-notice-evidence.ts::resolveActivePrivacyNotice`). Until an approved, active row records this exact text, the notice is not in force. At sign-up this notice is ACKNOWLEDGED, never "consented to": a notice is not a contract. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R3, 2026-12-31: the owner ruled (relayed 2026-12-31) that there is no toll-free line, so privacy requests come by the request page and email, not by phone. The rest of the text is R2's.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-29). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 03). Main changes:

- the sale-or-share statement (none, on a code search of the platform site);
- a criteria-based retention statement under the owner's no-deletion-clock ruling, with the statutory exception for voice and face models;
- sources and purposes added for each category;
- sensitive information used only for permitted purposes;
- an appeal process;
- Global Privacy Control applied in every state;
- a 45-day response period.

**Consolidates.** Part 2 of `docs/legal/drafts/v2026-12-04/04-PRIVACY-NOTICE.md` (the platform's own notice), which supersedes Packet 4 Part A on approval. Part 1 of that draft (the notice a brokerage publishes) continues as document 04 of this set.

## In plain English

VIPAgents.ai is responsible for information about:

- people who visit the platform's own website;
- people who ask about or sign up for a subscription;
- the people who use a subscriber's account.

It is NOT the responsible business for a brokerage's own clients and leads. On a brokerage's website, or inside a brokerage's records, the brokerage is responsible, and VIPAgents.ai only processes the information for it (document 04 and the Data Processing Addendum, document 06).

The notice covers:

- what is collected, from where and why;
- who receives it;
- how long it is kept;
- the rights people have under state privacy laws;
- how a browser's Global Privacy Control signal is treated;
- how to make a request and appeal.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[PRIVACY_CONTACT_EMAIL]]` | Privacy request email | OPEN — owner (D9). Clearance memo, part C |
| (removed) `TOLL_FREE_REQUEST_NUMBER` | Toll-free number for requests | REMOVED 2026-12-31: the owner ruled there is no toll-free line. Requests come by the request page and by email; a business that operates exclusively online may offer an email address alone (Cal. Civ. Code § 1798.130(a)(1)(A), not re-read) |
| `[[PLATFORM_NOTICE_ADDRESS]]` | Postal address | OPEN — owner (D9) |
| `[[AI_VENDOR_RETENTION_TERMS]]` | What AI service providers keep | OPEN — owner (D11). Must be read from the signed provider terms; recommended wording in part C |
| `[[SALE_OR_SHARE_STATEMENT]]` | Sale or sharing for cross-context behavioral advertising | FILLED: none. No advertising tag was found on the platform's own site (code search 2026-12-30; clearance memo, part A, document 03) |
| `[[RETENTION_SCHEDULE]]` | Retention for each category | FILLED: criteria per category under the owner's ruling "Keep no clock" (OI-W160-6), with the statutory exception for voice and face models |
| `[[ACCEPTANCE_RECORD_RETENTION_YEARS]]` | Years acceptance records are kept | REMOVED: under OI-W160-6 they are not deleted on a timer, and they are kept after a deletion request as long as they may be needed to prove what was agreed |
| `[[RESPONSE_DAYS]]` | Days to answer a request | FILLED: 45, extendable once by 45 with notice (Cal. Civ. Code § 1798.130(a)(2)) |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-31. Effective date: [[EFFECTIVE_DATE]].

### 1. Who is responsible

VIPAgents.ai is responsible for the personal information described in this notice:

- information about visitors to the platform's own website;
- information about people who ask us about the Service or sign up for a subscription;
- information about the people who use a subscriber's account.

This notice does not cover a real estate brokerage's own clients, leads and website visitors. For that information the brokerage is responsible and its own privacy notice applies. VIPAgents.ai processes that information only on the brokerage's instructions, as its service provider.

### 2. What we collect, where it comes from, and why

- **Contact and identity details**: name, work email address, phone number if you give it, and the business you work for.
  - From you, or from a colleague who invites you.
  - Used to create and manage accounts, give support and contact you about the Service.
- **Business details**: brokerage or team name, license details you enter, city and state, plan and seats.
  - From you, and from public license records where you ask us to check them.
  - Used to provide the Service and confirm who may use it.
- **Billing details**: plan, billing status and history.
  - From you and our payment processor.
  - Used to bill you and keep the records tax law requires. Card numbers are handled by our payment processor; we never store full card numbers.
- **Acceptance records**: which version of each legal document you accepted or acknowledged, the fingerprint of its text, the time, your network address and your browser.
  - From your device, when you check a box.
  - Used to prove what was agreed.
- **Device and usage information**: network address, browser type, pages visited and actions taken in the Service.
  - From your device, through cookies and similar technology, as the Cookie Notice explains.
  - Used to secure, operate and improve the Service.
- **Communications with us**, including calls and chats with our support and sales assistants.
  - From you.
  - Used to answer you and improve support. These assistants may be AI, and calls may be recorded where you are told so.
- **Voice and likeness information**, only if you choose to set up an AI voice or video likeness of yourself.
  - From you, under a written release.
  - Used only to produce the voice or likeness you asked for, as the AI, Voice-Clone and Likeness Rules describe.

We also use this information to prevent fraud and abuse, and to keep the records the law requires.

**Sensitive information.** Account sign-in details and any voice or likeness information are sensitive personal information. We use them only to provide the Service you asked for, to keep it secure, and as the law otherwise permits. We do not use them to infer anything about you.

**Marketing email.** We send marketing email only to people who chose to receive it, or where the law otherwise allows. Every marketing email has a working unsubscribe link.

### 3. Who receives it

- Our service providers (hosting, database, email, messaging, payment, AI and video providers). Each is bound by contract to use the information only to provide services to us.
- Professional advisers.
- Authorities, where the law requires.
- A successor, if the business is transferred.

We do not sell personal information, and we do not share it for cross-context behavioral advertising. If that ever changes, we will update this notice first and give you a way to opt out.

### 4. How long we keep it

We do not delete information on a timer. We keep each category for as long as the account or inquiry it belongs to is open. After that, we keep it until you or the account owner ask us to delete it, with these limits:

- **Billing records** are kept for as long as tax and accounting law requires, even after a deletion request.
- **Acceptance records** are kept for as long as they may be needed to prove what was agreed, even after a deletion request.
- **Raw network identifiers from website visits** are kept for 30 days by default, and never longer than 90 days.
- **Voice and likeness information** is destroyed within 30 days after its purpose ends, and in any case no later than 3 years after your last interaction with the Service. Its purpose ends when you withdraw your release, when your release expires, when your seat ends, or when you ask. A daily check withdraws any release whose purpose has ended or whose 3 years are nearly over, deletes the voice recordings we hold, and has each provider delete its copy.

AI service providers keep information only as their terms with us allow: [[AI_VENDOR_RETENTION_TERMS]]

### 5. Your rights

Depending on the state you live in, you may have the right to:

- know what personal information we hold about you, and get a copy;
- correct it;
- delete it;
- opt out of its sale or sharing for targeted advertising, and of profiling that produces legal or similarly significant effects;
- limit the use of sensitive personal information;
- appeal our decision on your request.

We give these rights to everyone, wherever they live. We will not treat you differently for using them.

**How to ask.** Use our privacy request page or email [[PRIVACY_CONTACT_EMAIL]]. We verify requests before acting on them, and an authorized agent may make a request for you.

**When we answer.** We acknowledge a request within 10 business days and answer it within 45 days. Where the law allows us to take up to 45 more days, we tell you before the first 45 days end.

**Deleting an account.** A signed-in user can ask on My Profile for their own account to be deleted, and the brokerage owner can ask for the brokerage account. We acknowledge within 2 business days. Within 30 days we tell you, by email and in the app, what we removed and what the law requires us to keep. A person carries out every deletion; nothing is deleted by the request itself.

**Appeals.** If we decline a request, you can appeal by replying to our answer or by writing to [[PRIVACY_CONTACT_EMAIL]]. We answer an appeal within 45 days. If you disagree with the result, you may contact your state's attorney general.

### 6. Global Privacy Control

If your browser sends a Global Privacy Control signal, we treat it as a request to opt out of the sale or sharing of your personal information and of targeted advertising, and we switch off analytics and marketing cookies for that browser. We do not sell or share personal information in any case (section 3). We do this in every state.

### 7. AI and automated processing

We use AI to provide features of the Service, such as drafting, organizing and answering questions. We do not make decisions that produce legal or similarly significant effects about you solely by automated means. Our AI service providers may not use your information to train their own general-purpose models.

### 8. Children

The Service is for business use by adults. We do not knowingly collect personal information from anyone under 16.

### 9. Security

We use administrative, technical and physical safeguards suited to the information, including keeping each subscriber's records separate. If a security incident affects your personal information, we will notify you as the law requires.

### 10. Changes and contact

We post changes here with a new version label and fingerprint, and tell account holders about material changes before they take effect. Questions: [[PRIVACY_CONTACT_EMAIL]], or write to [[PLATFORM_NOTICE_ADDRESS]].
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-03-01 | §1 the platform site names VIPAgents.ai; a brokerage site names the brokerage | `lib/legal/subscription-agreement.ts::resolvePrivacyController` rendered on `app/legal/page.tsx` | `data_steward` | Present |
| PL-03-02 | §2 acceptance records with version, fingerprint, time, network address, browser | `app/actions/public/tos-acceptance.ts::recordTosAcceptanceAction` | `compliance_officer` | Present |
| PL-03-03 | §5 requests by page, email and phone; acknowledgment and answer times; appeal | `app/privacy/request/page.tsx`, `app/actions/privacy/data-subject-requests.ts` (the queue with its 45-day `due_at`; `denyDSARRequestAction` records the lawful basis of a refusal) | `data_steward` | Partial — the email address and phone number are open blanks. The product sends the requester nothing: the acknowledgment, the answer and the notice of the right to appeal are written by staff, and no appeal is recorded in the product (clearance memo string B-30). The document stays refused until both are closed |
| PL-03-04 | §6 Global Privacy Control: opt-out of sale, sharing and targeted advertising; analytics and marketing cookies off for that browser; no sale or sharing in any case | `lib/kernel/compliance/consent-component.ts::siteTrackingChoices` (GPC switches analytics and marketing off) | `data_steward` | Present — the account-side promise was narrowed out on 2026-12-30: the platform sells and shares nothing, so the browser is where the signal acts |
| PL-03-05 | §2 marketing email only by choice, with unsubscribe | `lib/platform/platform-marketing-loop.ts` (a send needs an active, ticked consent; real sends held by the readiness checklist), `lib/kernel/communications/assemble-email.ts` (the signed one-click opt-out in every platform marketing email) | `platform_sentinel` | Present — no platform marketing email can be sent without an active consent; the consent wording itself is held, so today none is sent |
| PL-03-06 | §4 raw website identifiers kept 30 days by default, never more than 90 | `lib/kernel/compliance/consent-component.ts::TRACKING_RAW_IDENTIFIER_RETENTION` | `data_steward` | Present |
| PL-03-07 | §4 voice and likeness destroyed within 30 days after the purpose ends (withdrawal, expiry, seat end, request), and within 3 years of the last interaction; recordings deleted; each provider asked to delete its copy | `lib/did/voice-consent.ts::runLikenessRetentionSweep` on the daily cron `app/api/cron/likeness-retention` (`lib/kernel/cron-dispatch.ts`, string B-31, built 2026-12-30), through `revokeClonedVoiceEverywhere` / `revokeTwinLikenessEverywhere` and the provider-deletion task | `compliance_officer` | Present — SIMULATED (wave159-l guard section O5: due, kept, once, another account's use not counted, fail closed, escalated once). A face at D-ID or Simli is deleted by platform staff from the task, escalated once at day 20; no verified D-ID delete call exists (deletion procedure §6) |
| PL-03-08 | §5 an account deletion is acknowledged within 2 business days and answered within 30 days, by a person | `app/actions/support.ts::requestAccountDeletion`, `lib/support/support-sla.ts`, `docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md` | `data_steward` | Present — the 30-day target is a staffed procedure with reminders (wave 160 lane LP2) |

## Sources (read 2026-12-30 for this revision)

- California Consumer Privacy Act as amended, Cal. Civ. Code § 1798.100 et seq., not re-read 2026-12-30:
  - § 1798.100(a)(3): retention for each category, or the criteria that set it;
  - § 1798.105(d): exceptions to deletion;
  - § 1798.130(a)(2): 45 days, extendable once by 45;
  - § 1798.140: "sharing" and "cross-context behavioral advertising".
- CCPA regulations, Cal. Code Regs. tit. 11, § 7000 et seq.: § 7025 (opt-out preference signals, including applying the signal to a known consumer) and § 7021(a) (confirm receipt within 10 business days). Not re-read 2026-12-30.
- Colorado Privacy Act, Colo. Rev. Stat. § 6-1-1301 et seq. (universal opt-out); Virginia, Va. Code § 59.1-577 (appeal process); Connecticut, Texas and Oregon acts. Not re-read 2026-12-30 (unverified section numbers).
- Illinois Biometric Information Privacy Act, 740 ILCS 14/15(a): a written retention and destruction schedule, with destruction by the earlier of the purpose being satisfied or 3 years after the last interaction. The statute site failed to load 2026-12-30, so this is from an earlier reading (unverified).
- Texas Business and Commerce Code § 503.001: destruction within a reasonable time, and no later than one year after the purpose expires. Not re-read 2026-12-30 (unverified).
- CAN-SPAM Act, 15 U.S.C. § 7701 et seq.
- Code search 2026-12-30 at commit `0c9a09152`: no advertising tag (the common pixel loaders) under `app/` or `lib/` on the platform's own site; `lib/kernel/compliance/consent-component.ts` (tracking retention 30 / 7–90 days).
- Owner ruling OI-W160-6 "Keep no clock" (deletion acknowledged in 2 business days, completed or explained in 30 days).

## Questions for counsel — answered 2026-12-30

1. **Which state laws reach VIPAgents.ai today, and should the notice be written to the strictest regardless?**
   - **Answer.** The thresholds turn on revenue and on how many residents' data is processed. California's revenue threshold was CPI-adjusted from 25 million US dollars (the current figure was not re-read). Texas applies to any business that is not a small business under the SBA definition. These are facts about the company that the owner should confirm yearly. Either way, write to the strictest: one notice, every right offered to everyone, as the product already does.
   - **Wording.** §5 says "We give these rights to everyone, wherever they live."
2. **Is any data sold or shared for cross-context behavioral advertising on the platform's own site?**
   - **Answer.** Not on the code as it stands. The code search found no advertising tag on the platform site.
     - The customer-audience upload (`lib/audiences/audience-sync.ts`) sends a brokerage's leads, not the platform's prospects. That makes it the brokerage's sharing, disclosed in document 04.
     - Recognizing a person from a link the same business sent is not "cross-context", because it stays within one business.
   - **Wording.** §3 states no sale or sharing, and a promise to update the notice and offer an opt-out before that changes.
3. **Should a Global Privacy Control signal apply to the signed-in account automatically in every state?**
   - **Answer.** Yes. California's regulations already require it for a known consumer (§ 7025), and Colorado requires universal opt-out recognition. Applying it everywhere is simpler and costs nothing, because nothing is sold or shared.
   - **Wording.** §6, "in every state".
4. **Is a voice print or face model biometric or sensitive information, and does it need written consent beyond the AI rules?**
   - **Answer.** Treat it as biometric and sensitive everywhere. Illinois, Texas and Washington regulate voiceprints and face geometry, and California treats biometric information processed to identify a person as sensitive. The written release in document 07 is the consent. It must stay separate from other terms. Illinois also requires a published retention and destruction schedule. That statutory clock is the one exception to the owner's no-clock ruling, and the clearance memo (part D) flags it for the owner.
   - **Wording.** §2 (sensitive information) and §4 (destroyed within 30 days after the purpose ends, and within 3 years of the last interaction).
