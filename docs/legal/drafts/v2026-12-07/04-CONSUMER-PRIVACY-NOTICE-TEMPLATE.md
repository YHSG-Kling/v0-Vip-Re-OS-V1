> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Consumer Privacy Notice (template each brokerage publishes)

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-04 · Document key: `consumer_privacy_notice` · Company: VIPAgents.ai (as the brokerage's service provider) · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel AND for each brokerage's own counsel: the brokerage is the responsible business for this notice, so the brokerage adopts it, fills its variables and answers for it. It is not part of the subscriber sign-up. No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one, so the platform notice (document 03) and this template are versioned apart.

**Consolidates.** Part 1 of `docs/legal/drafts/v2026-12-04/04-PRIVACY-NOTICE.md`, shortened to public text a brokerage site can render.

## In plain English

This is the notice a visitor sees on a brokerage's website and forms. The brokerage, not VIPAgents.ai, is responsible for the visitor's information; VIPAgents.ai is named as the brokerage's software provider that processes the information under contract. It says plainly that giving a phone number is not permission to be called or texted with automated technology or AI voices, which is a separate, optional choice.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The brokerage's legal name | Filled per subscriber from its account |
| `[[BROKERAGE_ADDRESS]]` | The brokerage's office address | Filled per subscriber |
| `[[BROKERAGE_PRIVACY_EMAIL]]` | The brokerage's privacy request email | Filled per subscriber |
| `[[BROKERAGE_SALE_OR_SHARE_STATEMENT]]` | Whether the brokerage sells or shares personal information | The brokerage decides with its counsel |
| `[[BROKERAGE_RETENTION_SCHEDULE]]` | The brokerage's retention periods | The brokerage decides |
| `[[EFFECTIVE_DATE]]` | Date this version takes effect on the brokerage's site | Set by the brokerage |
| `[[RESPONSE_DAYS]]` | Days to answer a request | Counsel — 45 days is the common statutory period |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. Who is responsible

[[BROKERAGE_LEGAL_NAME]] (the "brokerage") is responsible for the personal information you give on this website and to its agents. The brokerage uses software provided by VIPAgents.ai, which processes your information only on the brokerage's instructions, as its service provider. VIPAgents.ai does not use your information for its own purposes and does not sell it.

### 2. What the brokerage collects

Your name, email address and phone number; what you tell us about the home you want to buy or sell; property addresses you ask about; your messages and calls with the brokerage's agents and assistants; and information about your visit, such as pages viewed and your network address, as the cookie notice on this site explains.

### 3. Your phone number

Giving your phone number lets the brokerage reply to your request. It is not permission to call or text you with automated technology, prerecorded messages or AI-generated voices. That permission is a separate, optional choice, shown in its own box, which you can withdraw at any time by replying STOP to a text or by telling us.

### 4. How the brokerage uses it

To answer your request, provide real estate services, keep the records real estate law requires, send you information you asked for, and, only if you chose to receive it, marketing. Some replies and calls may be handled by an AI assistant, which will say that it is an AI.

### 5. Who receives it

The brokerage's agents and staff who work with you; its service providers, including VIPAgents.ai; other parties to a transaction you take part in (such as a lender, title company or the other side's agent) when you go ahead with one; and authorities where the law requires. [[BROKERAGE_SALE_OR_SHARE_STATEMENT]]

### 6. How long it is kept

[[BROKERAGE_RETENTION_SCHEDULE]]

### 7. Your rights and choices

Depending on the state you live in, you may have the right to know what the brokerage holds about you and to get a copy, to correct it, to delete it, to opt out of its sale or sharing for targeted advertising, and to appeal a decision on your request. The brokerage honors a Global Privacy Control signal from your browser as an opt-out request. Make a request by email to [[BROKERAGE_PRIVACY_EMAIL]] or on this site's privacy request page. The brokerage answers within [[RESPONSE_DAYS]] days.

### 8. Fair housing

The brokerage does not use your information to treat you differently because of race, color, religion, sex, disability, familial status, national origin or any other characteristic protected by federal, state or local law.

### 9. Contact

[[BROKERAGE_LEGAL_NAME]], [[BROKERAGE_ADDRESS]], [[BROKERAGE_PRIVACY_EMAIL]].
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-04-01 | §1 the brokerage is responsible; VIPAgents.ai is its service provider | `lib/legal/subscription-agreement.ts::resolvePrivacyController` (tenant site) | `data_steward` | Present — rule only; the brokerage-site page is not built |
| PL-04-02 | §3 a phone number is not automated-call or text consent | `lib/kernel/compliance/consent-component.ts` (the separate optional boxes) | `compliance_officer` | Present — wordings held |
| PL-04-03 | §7 requests reach the brokerage | `app/privacy/request/page.tsx` | `data_steward` | Partial |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- California Consumer Privacy Act, Cal. Civ. Code § 1798.100 et seq., and § 1798.140 (definitions of "business" and "service provider"); regulations § 7051 (service provider contracts).
- Telephone Consumer Protection Act, 47 U.S.C. § 227, and 47 C.F.R. § 64.1200 (consent to automated and artificial-voice calls and texts).
- Fair Housing Act, 42 U.S.C. § 3604.
- The draft v2026-12-04/04 Part 1, read at commit `79b5b19e5`.

## Questions for counsel

1. Most brokerages fall under state privacy-law thresholds. Should the template still offer the rights in §7 to everyone, as a matter of policy?
2. Should the template name VIPAgents.ai at all, or describe "our software provider" generically?
3. What retention schedule should be offered as the default for brokerages that have none, given state license-law record-keeping periods?
