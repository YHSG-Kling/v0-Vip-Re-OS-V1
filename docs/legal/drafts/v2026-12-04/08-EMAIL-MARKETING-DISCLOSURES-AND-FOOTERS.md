> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Email Marketing Disclosures and Footers (subscriber marketing footer, platform B2B footer, transactional footer, classification rules)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-08 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not used by any email.

**Relationship to existing code (one canonical path).** Every email the product sends is assembled by one function, `lib/kernel/communications/assemble-email.ts::assembleEmail`, which appends the legal footer and the unsubscribe link centrally so no template can leave them out. This draft is the wording and the rules for that one footer. On approval the footer text moves into the assembler (and, for exact wording, into the consent-wording store's approval rule); this file is then retired with a tombstone naming the assembler.

**Owner ruling this draft implements (directive §1).** A working unsubscribe link in every marketing email, with no bypass by templates. Transactional email is classified truthfully. Recruits are not Contacts.

## In plain English

- Every marketing email says who sent it, gives a real postal address, and has an unsubscribe link that works with one click and needs no phone number or password.
- If you did not ask for marketing email, the email also says it is an advertisement.
- Emails about your own transaction (a document to sign, a showing confirmation) are not marketing, so they carry no sales content.
- Unsubscribing is honored right away, and always within ten business days.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber sending. | PER-SUBSCRIBER |
| `[[BROKERAGE_POSTAL_ADDRESS]]` | A valid physical postal address for the subscriber (a street address, a registered post office box, or a private mailbox that meets postal rules). | PER-SUBSCRIBER — not collected today |
| `[[BROKERAGE_LICENSE_NUMBER]]` | The brokerage license number, where the state requires it in advertising. | PER-SUBSCRIBER |
| `[[LICENSING_STATE]]` | The licensing state. | PER-SUBSCRIBER |
| `[[AGENT_NAME]]` | The sending agent, where the email is sent in an agent's name. | PER-SEND |
| `[[PLATFORM_LEGAL_ENTITY]]` | The platform operator (sender of platform email). | OPEN |
| `[[PLATFORM_PRODUCT_BRAND]]` | The product name. | OPEN |
| `[[PLATFORM_POSTAL_ADDRESS]]` | The platform's postal address. | OPEN |
| `[[UNSUBSCRIBE_LINK]]` | The one-click unsubscribe link the assembler already generates. | GENERATED |
| `[[PREFERENCES_LINK]]` | A page to choose which kinds of email to receive. | OPEN — no such page today |
| `[[PRIVACY_NOTICE_LINK]]` | The subscriber's or platform's privacy notice. | GENERATED once a notice is active |

## 1. Classification: is this email marketing?

1.1 **Primary purpose decides.** An email is commercial (marketing) if its primary purpose is to advertise or promote a product, service, property or the sender. It is transactional only if its primary purpose is to complete or confirm a transaction the person already agreed to, give information about their existing account or transaction, or deliver what they asked for.

1.2 **Classification table for the product's email kinds.**

| Kind | Class | Why |
|---|---|---|
| Showing request confirmation, showing reminder | Transactional | Confirms what the person asked for |
| Document to sign, document request, closing timeline update, wire-fraud warning | Transactional | About the person's own transaction |
| Reply to the person's own question (the first answer) | Transactional | Delivers what they asked for |
| Listing alerts the person set up | Commercial, with consent | Promotes properties; the person asked for them, so no advertisement label is needed |
| Market update, newsletter, "just listed / just sold", home-value anniversary, equity update | Commercial | Promotes the sender's services |
| Recruiting email to an agent | Commercial | Promotes joining the brokerage; business recipients are not exempt |
| Platform product news, demos, offers to subscribers or prospects | Commercial | Promotes the platform |
| Billing notice, receipt, security notice, terms-change notice to a subscriber | Transactional | About the subscriber's account |

1.3 **Mixed content.** A transactional email may not carry promotional content that makes promotion its primary purpose. If a template adds promotion to a transactional email, the email is treated as commercial and carries the commercial footer.

1.4 **The template cannot choose.** The class is set by the email kind in the product, not by the template author, and a template cannot remove the footer or the unsubscribe link.

## 2. Footer — subscriber marketing email (proposed text)

> This email was sent by `[[AGENT_NAME]]` of `[[BROKERAGE_LEGAL_NAME]]`, `[[BROKERAGE_POSTAL_ADDRESS]]`. `[[BROKERAGE_LEGAL_NAME]]` is a real estate brokerage licensed in `[[LICENSING_STATE]]` (license `[[BROKERAGE_LICENSE_NUMBER]]`). Equal Housing Opportunity.
>
> Listing and market information comes from sources believed reliable but is not guaranteed. If your home is currently listed with another brokerage, this email is not a solicitation of that listing.
>
> Unsubscribe: `[[UNSUBSCRIBE_LINK]]` · Choose what you receive: `[[PREFERENCES_LINK]]` · Privacy notice: `[[PRIVACY_NOTICE_LINK]]`. You do not need to sign in or give a phone number to unsubscribe.

Where the person did not give prior consent to marketing email, the assembler adds, above the footer: **"Advertisement."**

## 3. Footer — platform business-to-business marketing email (proposed text)

> **Advertisement** (omitted where the recipient opted in). You are receiving this from `[[PLATFORM_PRODUCT_BRAND]]`, operated by `[[PLATFORM_LEGAL_ENTITY]]`, `[[PLATFORM_POSTAL_ADDRESS]]`.
>
> Unsubscribe from product news: `[[UNSUBSCRIBE_LINK]]`. Unsubscribing does not stop billing, security or account notices about a subscription you hold.

## 4. Footer — transactional email (proposed text)

> This message is about your transaction with `[[BROKERAGE_LEGAL_NAME]]`, `[[BROKERAGE_POSTAL_ADDRESS]]`. Equal Housing Opportunity. We will never send you wiring instructions by email alone — always call your title or escrow company at a number you already know before sending money.

No advertisement label, no promotional content.

## 5. Rules the assembler must hold

1. **One footer path.** Every email passes through `assembleEmail`; no send path may skip it.
2. **Unsubscribe in every commercial email**, working for at least 30 days after the send, honored at once and within ten business days at the outside, and never requiring more than the email address and one page visit. The one-click list-unsubscribe header the assembler already sets stays.
3. **Postal address in every commercial email.** Today the assembler adds no postal address unless the sender's own signature happens to include one. This is the first change required before any commercial footer is approved.
4. **Advertisement label** where there was no prior consent (§2). Today no email carries one.
5. **No false or misleading header or subject line.** The From name is the agent or brokerage, the reply-to reaches them, and the subject line matches the body.
6. **Suppression is shared.** An unsubscribe recorded for a subscriber applies across all of that subscriber's agents and teams (`lib/kernel/compliance/check-suppression.ts::checkSuppression`).
7. **No sale or transfer** of an address that has unsubscribed.
8. **Recruits.** Recruiting email goes to recruits from the recruiting pipeline only, carries the commercial footer, and never uses the consumer contact list.

## Current footer (inventory, not a proposal)

`assembleEmail` today appends "Equal Housing Opportunity. All information is deemed reliable but not guaranteed." and an unsubscribe link with a one-click list-unsubscribe header. It has no postal address, no advertisement label, no license line and no preferences link.

## Code this draft describes

- `lib/kernel/communications/assemble-email.ts::assembleEmail` — the one assembler.
- `lib/kernel/compliance/check-suppression.ts::addSuppression` — the unsubscribe record.
- `lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_STORE` — the email opt-in drafts (`email_marketing_opt_in`, `platform_marketing_email_opt_in`) whose promise of a postal address depends on §5.3.
- `app/unsubscribe/page.tsx` — the unsubscribe page.

## Sources (retrieved 2026-12-04)

- FTC, "CAN-SPAM Act: A Compliance Guide for Business": no false headers or deceptive subject lines; identify the message as an advertisement; include a valid physical postal address; give an opt-out and honor it within 10 business days; keep it working for 30 days; ask for nothing but the email address to opt out; the primary-purpose test; the narrow reading of transactional messages; both the company and anyone sending for it can be held responsible — retrieved 2026-12-04.
- CAN-SPAM Act, 15 U.S.C. §7704(a)(5) (the advertisement label does not apply where the recipient gave prior affirmative consent) — not re-fetched.

## Questions for counsel

1. Does the advertisement label in §2 apply to listing alerts and newsletters the person signed up for, or does their sign-up count as prior affirmative consent?
2. Is a "home-value anniversary" or "equity update" email to a past client transactional or commercial?
3. Which states require the brokerage name or license number in every email advertisement, and should §2's license line be universal?
4. Is the "not a solicitation of a listed property" sentence needed or advisable in every state?
5. Is the platform an "initiator" of subscriber email under CAN-SPAM, and what follows for the DPA allocation in draft 11?
