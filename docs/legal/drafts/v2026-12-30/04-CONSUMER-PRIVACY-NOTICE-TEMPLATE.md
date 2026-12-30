# Consumer Privacy Notice (template each brokerage publishes)

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-04-R2 · Document key: `consumer_privacy_notice` · Company: VIPAgents.ai (as the brokerage's service provider) · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5), and for each brokerage's adoption. The brokerage is the responsible business for this notice. It adopts the notice, its account fills the variables, and it answers for the result. It is not part of the subscriber sign-up. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one, so that the platform notice (document 03) and this template are versioned apart. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 04). Main changes:

- the sale-or-share statement is now one of two exact strings, chosen by whether the brokerage uploads its leads to advertising audiences;
- a "Do Not Sell or Share" link appears where it does;
- sources now include public records and data providers;
- the any-reasonable-means opt-out;
- a default retention statement tied to license-law record periods;
- rights are offered to everyone;
- a 45-day response period.

**Consolidates.** Part 1 of `docs/legal/drafts/v2026-12-04/04-PRIVACY-NOTICE.md`, shortened to public text a brokerage site can render.

## In plain English

This is the notice a visitor sees on a brokerage's website and forms.

- The brokerage, not VIPAgents.ai, is responsible for the visitor's information. VIPAgents.ai is named as the brokerage's software provider, which processes the information under contract.
- Giving a phone number is not permission to be called or texted with automated technology or AI voices. That is a separate, optional choice.
- The notice says plainly whether the brokerage shares people's details with advertising platforms, and how to stop it.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The brokerage's licensed legal name | Filled per subscriber from its account |
| `[[BROKERAGE_ADDRESS]]` | The brokerage's office address | Filled per subscriber |
| `[[BROKERAGE_PRIVACY_EMAIL]]` | The brokerage's privacy request email | Filled per subscriber |
| `[[EFFECTIVE_DATE]]` | Date this version takes effect on the brokerage's site | Set by the brokerage on adoption |
| `[[BROKERAGE_SALE_OR_SHARE_STATEMENT]]` | Whether the brokerage shares for targeted advertising | Filled per subscriber with string A or B below. String A applies whenever the brokerage's advertising-audience upload is on (`lib/audiences/audience-sync.ts`) |
| `[[BROKERAGE_RETENTION_SCHEDULE]]` | The brokerage's retention statement | FILLED with the default below; a brokerage may replace it with its own counsel's schedule |
| `[[RESPONSE_DAYS]]` | Days to answer a request | FILLED: 45 (the common statutory period; Cal. Civ. Code § 1798.130(a)(2)) |

**String A** (audience upload on):

> The brokerage shares your name, email address and phone number, in scrambled (hashed) form, with advertising platforms so that it can show you its own ads. Some state laws call this "sharing" for targeted advertising. The brokerage does not sell your information for money. You can opt out at any time with the "Do Not Sell or Share My Personal Information" link on this site, or by sending a Global Privacy Control signal from your browser. Once you opt out, your information is not uploaded again, and the brokerage removes it from its advertising audiences.

**String B** (audience upload off):

> The brokerage does not sell your personal information, and does not share it for targeted advertising.

**Default retention statement:**

> The brokerage keeps records of real estate transactions and services for at least as long as the real estate license law of its state requires. It keeps other information for as long as it needs it to serve you and to run its business. After that, it keeps it until you ask for it to be deleted, except what the law requires it to keep. It does not delete information on a timer.

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### 1. Who is responsible

[[BROKERAGE_LEGAL_NAME]] (the "brokerage") is responsible for the personal information you give on this website and to its agents. The brokerage uses software provided by VIPAgents.ai. VIPAgents.ai processes your information only on the brokerage's instructions, as its service provider. It does not use your information for its own purposes and does not sell it.

### 2. What the brokerage collects, and from where

- **From you:** your name, email address and phone number; what you tell us about the home you want to buy or sell; the property addresses you ask about; and your messages and calls with the brokerage's agents and assistants.
- **From your device:** information about your visit, such as pages viewed and your network address, as this site's cookie notice explains.
- **From public records and data providers:** information about properties and their owners, such as ownership and contact details, used to offer real estate services.

### 3. Your phone number

Giving your phone number lets the brokerage reply to your request. It is not permission to call or text you with automated technology, prerecorded messages or AI-generated voices. That permission is a separate, optional choice, shown in its own box. You can withdraw it at any time by replying STOP to a text, or by telling us in any other reasonable way.

### 4. How the brokerage uses it

- To answer your request and provide real estate services.
- To keep the records real estate law requires.
- To send you information you asked for, and marketing only if you chose to receive it.

Some replies and calls may be handled by an AI assistant, which will say that it is an AI.

### 5. Who receives it

- The brokerage's agents and staff who work with you.
- Its service providers, including VIPAgents.ai.
- Other parties to a transaction you take part in, such as a lender, a title company or the other side's agent, once you go ahead with it.
- Authorities, where the law requires.

[[BROKERAGE_SALE_OR_SHARE_STATEMENT]]

### 6. How long it is kept

[[BROKERAGE_RETENTION_SCHEDULE]]

### 7. Your rights and choices

The brokerage gives everyone, wherever they live, the right to:

- know what it holds about you, and get a copy;
- correct it;
- delete it;
- opt out of its sale or sharing for targeted advertising;
- appeal a decision on your request.

The brokerage honors a Global Privacy Control signal from your browser as an opt-out request.

To make a request, email [[BROKERAGE_PRIVACY_EMAIL]] or use this site's privacy request page. The brokerage answers within [[RESPONSE_DAYS]] days. Where the law allows it more time, it tells you before then. The brokerage will not treat you differently for using these rights.

### 8. Fair housing

The brokerage does not use your information to treat you differently because of any of these characteristics, or any other characteristic protected by federal, state or local law:

- race or color;
- religion;
- sex;
- disability;
- familial status;
- national origin.

### 9. Contact

[[BROKERAGE_LEGAL_NAME]], [[BROKERAGE_ADDRESS]], [[BROKERAGE_PRIVACY_EMAIL]].
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-04-01 | §1 the brokerage is responsible; VIPAgents.ai is its service provider | `lib/legal/subscription-agreement.ts::resolvePrivacyController` (tenant site) | `data_steward` | Present — rule only; the brokerage-site page is not built |
| PL-04-02 | §3 a phone number is not consent to automated calls or texts | `lib/kernel/compliance/consent-component.ts` (the separate optional boxes) | `compliance_officer` | Present — wordings held |
| PL-04-03 | §7 requests reach the brokerage | `app/privacy/request/page.tsx` | `data_steward` | Partial |
| PL-04-04 | §5 string A: the upload skips opted-out people and Global Privacy Control browsers, and removes them | `lib/audiences/audience-sync.ts` | `data_steward` | Defect — the upload skips only a direct-mail opt-out today (clearance memo string B-32) |

## Sources (read 2026-12-30 for this revision)

- California Consumer Privacy Act, Cal. Civ. Code § 1798.100 et seq.; § 1798.120 (right to opt out of sale and sharing); § 1798.135 ("Do Not Sell or Share My Personal Information" link); § 1798.140(ah) ("share" means disclosure for cross-context behavioral advertising). Regulations § 7025 (opt-out preference signals) and § 7051 (service-provider contracts). Not re-read 2026-12-30.
- Telephone Consumer Protection Act, 47 U.S.C. § 227, and 47 C.F.R. § 64.1200(a)(10) (revocation by any reasonable means), read on eCFR 2026-12-30.
- Fair Housing Act, 42 U.S.C. § 3604.
- Code read at commit `0c9a09152`: `lib/audiences/audience-sync.ts` (leads are added to the brokerage's advertising audience on capture, and skipped only on a direct-mail opt-out).
- Owner ruling OI-W160-6 "Keep no clock".

## Questions for counsel — answered 2026-12-30

1. **Most brokerages fall under state privacy-law thresholds. Should the template still offer the rights in §7 to everyone, as a matter of policy?**
   - **Answer.** Yes. The cost is small. It avoids checking residency before answering, and it keeps the notice true wherever a brokerage grows past a threshold or a new state law takes effect.
   - **Wording.** §7: "The brokerage gives everyone, wherever they live, the right to …"
2. **Should the template name VIPAgents.ai, or describe "our software provider" generically?**
   - **Answer.** Name it, with its role stated in the same sentence. No law requires naming a service provider. Naming it is more transparent, and it matches what the brokerage site already shows (`resolvePrivacyController`).
   - **Wording.** §1, unchanged in substance.
3. **What retention schedule should be the default for brokerages that have none, given state license-law record periods?**
   - **Answer.** A criteria statement, not numbers. Each state's license law sets its own minimum period for transaction records. The owner's ruling forbids deleting on a timer. The law allows a statement of the criteria used, in place of a fixed period (Cal. Civ. Code § 1798.100(a)(3)).
   - **Wording.** The default retention statement in the Variables section.
