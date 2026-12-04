> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Recruiting Privacy Notice (for real estate professionals a brokerage is recruiting)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-15 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not published.

**Relationship to existing text.** No survivor. Recruits are business prospects, not consumers and not Contacts: the product keeps them in their own records, never in the contact list, and records their follow-up consent with no contact attached (`app/recruiting/[brokerageSlug]/actions.ts`). The consumer privacy notice (draft 04 Part 1) therefore does not describe them, and the platform's own notice (draft 04 Part 2) points here. Today the public recruiting page renders the consent component, whose privacy link goes to the consumer notice; once this notice is approved, that link should point here instead (lane report, cross-lane item).

## In plain English

- If a brokerage is talking to you about joining it, it keeps a recruiting record about you. You are a business prospect, not a home-buying customer, and your record is kept apart from its customer list.
- The record holds what you tell the brokerage, your public license details, and production figures from public or listing-service sources.
- The brokerage may use a score to decide whom to call first. The score never decides whether you can join, and it never uses a protected characteristic.
- Any commission split or earnings figure you see is an example, not an offer.
- You can ask to see or delete your record, and stop recruiting emails, texts and calls at any time.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The recruiting brokerage. | PER-SUBSCRIBER |
| `[[RECRUITING_CONTACT_EMAIL]]` | Where a recruit sends requests. | PER-SUBSCRIBER |
| `[[BROKERAGE_OFFICE_ADDRESS]]` | The brokerage's postal address. | PER-SUBSCRIBER |
| `[[RECRUIT_RETENTION_MONTHS]]` | Months after the last contact that an inactive or declined recruit's record is kept before deletion. | OPEN — no deletion job exists today |
| `[[PRODUCTION_DATA_SOURCES]]` | The named sources of production figures (public records, listing-service statistics the brokerage may lawfully use, data providers). | PER-SUBSCRIBER |
| `[[DSR_RESPONSE_DAYS]]` | Response period (shared with draft 04). | OPEN |
| `[[NOTICE_EFFECTIVE_DATE]]` | Effective date (shared with draft 04). | PER-PUBLICATION |

## Notice

*Effective `[[NOTICE_EFFECTIVE_DATE]]`. `[[BROKERAGE_LEGAL_NAME]]` ("we") uses a software platform to manage recruiting.*

### 1. What we collect

| Category | Examples | Source |
|---|---|---|
| Identity and contact | Name, email, phone, current brokerage | You (our recruiting page or a conversation), referrals, public license records |
| License | License number, type, state, status, expiry | Public license records, you |
| Production | Transactions and sales volume, years in the business | `[[PRODUCTION_DATA_SOURCES]]`, you |
| Recruiting history | Where you heard of us, conversations, interview notes, offers discussed | You and our recruiting staff |
| Scores | A priority score estimating how likely a conversation is to be useful now | Created by us from the above |
| Consent records | Which follow-up channels you agreed to, the exact wording and its version | Recorded when you submit our recruiting form |

### 2. How we use it

To contact you about joining us; to prepare for conversations and offers; to decide whom to contact first; to remind you of license steps if you decide to join; and to meet our legal duties. We do not use your information for consumer real estate marketing, and we do not add you to our customer lists or advertising audiences.

### 3. Automated scoring

We use an automated score to order our outreach (`lib/recruiting/switch-propensity.ts::computeSwitchPropensity`). It uses only where you came from, your production and your years of experience. It never uses age, sex, race, national origin, disability or any other protected characteristic or a stand-in for one. It does not decide whether we make you an offer or on what terms; a person at our brokerage does. You may ask for an explanation of the score and ask a person to review anything it affected.

### 4. Earnings and commission figures

Any commission split, cap or earnings figure on our recruiting page or in our materials is an illustration from the figures shown, not an offer and not a promise of income. Your actual terms are only those in a signed independent contractor agreement.

### 5. Contacting you

We follow up only by the channels you agreed to on our form. Giving a phone number is not permission for marketing texts or calls. Recruiting emails include an unsubscribe link and our postal address. You can stop texts by replying STOP.

### 6. Who sees it

Our broker, recruiting staff and the managers who interview you. The software platform processes it for us as our service provider. We do not share it with other brokerages.

### 7. How long we keep it

While we are actively talking with you, and then `[[RECRUIT_RETENTION_MONTHS]]` months after our last contact unless you join us, in which case it becomes part of your agent file.

### 8. Your rights

You may ask to know, get a copy of, correct or delete your recruiting record, to stop recruiting contact, and to opt out of any sale or sharing (we do neither). California residents have these rights for business contact information as well. Ask at `[[RECRUITING_CONTACT_EMAIL]]` or `[[BROKERAGE_OFFICE_ADDRESS]]`; we answer within `[[DSR_RESPONSE_DAYS]]` days. You never need to give a phone number to make a request.

## Rules the product must hold

1. A recruit is never written to the contact or lead tables, never enters a consumer campaign or advertising audience, and never receives consumer marketing.
2. Follow-up consent for a recruit is recorded without a contact, and a phone number without a recorded consent is cleared (`app/recruiting/[brokerageSlug]/actions.ts`).
3. Stale recruits are escalated to a person, never auto-messaged (`lib/recruiting/stale-recruit-policy.ts::RECRUIT_STAGE_SLA_DAYS`).
4. A deletion job enforces `[[RECRUIT_RETENTION_MONTHS]]` — it does not exist yet.
5. Earnings illustrations on the recruiting page are labeled as examples (rule 4 of this notice).

## Code this draft describes

- `lib/recruiting/switch-propensity.ts::computeSwitchPropensity` and `lib/recruiting/switch-propensity.ts::rankRecruitsByPropensity`.
- `lib/recruiting/switch-propensity-scout.ts` — the weekly priority brief (a proposal to a person; nothing is sent automatically).
- `app/recruiting/[brokerageSlug]/recruiting-client.tsx` — the public recruiting page.

## Sources (retrieved 2026-12-04)

- California Consumer Privacy Act: the business-to-business and employee exemptions ended January 1, 2023 — not re-fetched.
- California automated-decision regulations: a "significant decision" includes independent-contracting opportunities (compliance from 2027) — retrieved 2026-12-04 through public summaries.
- CAN-SPAM Act (no exemption for business recipients) and the TCPA (applies to calls and texts to mobile numbers, including business mobile numbers) — see drafts 07 and 08.

## Questions for counsel

1. Do the listing-service rules in the subscriber's markets allow using listing statistics to identify and score recruits?
2. Is the priority score used "to make" a significant decision about an independent-contracting opportunity under the California rules, or only to order outreach?
3. Does the Colorado act treat recruiting of independent contractors as an employment decision?
4. Is the earnings illustration on the public recruiting page an earnings claim that needs substantiation under the FTC Act or state law?
