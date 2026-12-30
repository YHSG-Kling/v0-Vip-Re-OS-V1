# Subscription Agreement and Automatic Renewal Terms

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-02-R2 · Document key: `subscription_agreement` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). Not binding until that record exists: `lib/legal/subscription-agreement.ts::legalDocumentBinding` binds a version only when an approved, active `platform_contract_templates` row of type `subscription_agreement` records this exact text, its version label and its fingerprint. That approval type already exists (m481 / m959), so no schema change is needed. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-29). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 02). Main changes: a second annual reminder inside the New York window, a yearly reminder for monthly plans, a 30-day price-change notice, the save offer beside a cancel button that stays on screen, consent records kept for the California period, prices left to the catalog (owner decision D7), and the owner's no-deletion-clock ruling in place of a deletion period.

**Consolidates.** Packet 1 §4–§5 and §14 (`docs/legal/PACKET-1-PLATFORM-SUBSCRIPTION-AND-SERVICES-AGREEMENT.md`) and rider R4 (`docs/legal/drafts/v2026-12-04/02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md`). Price and billing cycle are never written here. The sign-up page shows them from the plan catalog in one sentence built by `lib/platform/public-tiers.ts::subscriptionRenewalTerms`, and the receipt records that exact sentence.

## In plain English

This is the paid-subscription contract. It covers:

- what a plan includes;
- that the price and billing cycle are the ones shown before you buy;
- that the free trial never turns into a paid plan by itself;
- that a paid plan renews automatically until canceled, with notices before each renewal;
- how to cancel online without calling anyone;
- what happens when a payment fails;
- that only the organization's authorized signatory can sign for it;
- that ending the subscription does not delete your records.

It meets the federal Restore Online Shoppers' Confidence Act and the strictest state automatic-renewal rules. It applies them to every subscriber, business or not, because the owner chose the consumer standard for everyone.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[REFUND_POLICY]]` | Refunds for partial periods | OPEN — owner. Recommended default in the clearance memo, part C |
| `[[PLATFORM_NOTICE_EMAIL]]` | Email address for cancellation and notices | OPEN — owner (D9). Recommended default in the clearance memo, part C |
| `[[TRIAL_LENGTH_DAYS]]` | Length of the free trial | FILLED: 14, the value in `app/actions/auth/signup-brokerage.ts` (D6) |
| `[[PAST_DUE_GRACE_DAYS]]` | Days access continues after a failed payment | FILLED: 7, the value in `lib/billing/past-due-clock.ts` (D6) |
| `[[PRICE_CHANGE_NOTICE_DAYS]]` | Days of advance notice of a price change | FILLED: 30, the one figure inside both the California window (7–30 days) and the New York window (5 business days to 30 days) |
| `[[PRICE_SEAT_PACKAGE]]`, `[[PRICE_AI_OVERAGE_PER_UNIT]]` | Prices of seat packages and AI overage | REMOVED from the text (owner decision D7: prices live in the catalog and are shown before purchase) |
| `[[EXPORT_WINDOW_DAYS]]`, `[[POST_TERMINATION_RETENTION_DAYS]]` | Export window and deletion clock after the end | REMOVED: the owner ruled "Keep no clock" (OI-W160-6). Export is available on request; deletion happens only on request |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### 1. What you are buying

You are subscribing to the Service provided by VIPAgents.ai on the plan you choose. Each plan includes a number of producing seats. Staff and administrator seats do not count against it. Before you subscribe, the sign-up or checkout page shows your plan, its price, its billing cycle (monthly or annual) and any one-time setup fee. Afterwards your Billing page shows them. Those details form your order. Added seat packages, and AI usage above the amount your plan includes, are charged at the prices shown for your plan on the Billing page before you buy them. Every invoice that includes usage is emailed to you with its amount.

### 2. The free trial

A free trial lasts 14 days. No payment method is taken to start it, and nothing is charged during it. A trial never turns into a paid subscription by itself. You are charged only if you add a payment method and confirm a paid plan, and that confirmation is your first purchase.

### 3. Automatic renewal

**A paid subscription renews automatically at the end of each billing period, every month or every year as you chose. At each renewal your payment method is charged the plan's price for the next period, until you cancel.**

Before we charge you for the first time, we show you in one place:

- the plan and its price;
- the billing cycle;
- any setup fee;
- the date of the first charge;
- how to cancel.

You agree to these automatic renewal terms by checking a box yourself. The box is never checked for you, and it is separate from your agreement to anything else.

After you subscribe, we email you a confirmation with:

- the plan;
- the amount;
- how often you are charged;
- the next charge date;
- how to cancel.

We keep the record of your consent to these terms for at least three years, or for one year after your subscription ends, whichever is longer.

**Notices before each renewal:**

- **Monthly plan.** A renewal notice at least 7 days before each charge.
- **Annual plan.** Two notices: the first at least 30 days before the renewal date, and a reminder between 30 and 15 days before it.
- **Monthly plan, once a year.** A reminder of your plan, how often and how much you are charged, and how to cancel.

**When a notice is late.** Suppose any of these notices reaches you less than its stated number of days before the charge:

- the annual renewal notice;
- a notice of a price change;
- a notice that a trial or promotional price is ending.

Then we do not take the charge until that many days after the notice reached you. Your service continues meanwhile and the charge date moves. If you cancel during that time, you are not charged for that renewal.

### 4. Price changes and changes to these terms

If we change your price or materially change these terms, we tell you 30 days before the change applies to your next renewal. The notice gives the new price or terms, the date it applies and how to cancel. If you cancel before the change applies, you are not charged the new price.

### 5. How to cancel

You can cancel online at any time from the Billing page, without calling us. We may offer you something to stay. If we do, the button that finishes canceling stays on the screen beside the offer, and you can decline the offer and finish canceling in the same visit.

You can also cancel by emailing [[PLATFORM_NOTICE_EMAIL]].

Cancellation stops the next renewal. You keep access until the end of the period you have paid for. We confirm every cancellation by email.

Refunds: [[REFUND_POLICY]]

### 6. Failed payments

If a payment fails, we tell you the same day and retry over the following two weeks. Your access continues for 7 days. Nothing is deleted because a payment failed.

### 7. Changing plans

You can move to a larger or smaller plan from the Billing page. Any proration is shown before you confirm.

### 8. Custom pricing

Multi-location plans and custom contracts are priced by a person. Nothing is created or charged until you accept a written quote.

### 9. Who signs for an organization

For a brokerage or other organization, this agreement is accepted by its authorized signatory. That is a person with authority over the organization's billing and, where the organization has several offices, over the organization as a whole. A person with an ordinary seat cannot accept it for the organization.

Each acceptance is recorded with:

- the signer and their authority;
- the organization;
- the version label and the fingerprint of the text;
- the time;
- the network address and the browser used.

A copy of the accepted text can be downloaded from the Service. An AI assistant never accepts this agreement for anyone.

### 10. When the subscription ends

Ending a subscription does not delete your records. We keep them, protected as before, so that you can meet the record-keeping duties real estate law places on brokerages, and we do not delete them on a timer.

You can ask for an export of your records at any time, during your subscription or after it ends. You can also ask us to delete them. We acknowledge a deletion request within 2 business days. Within 30 days we either complete it or tell you what the law requires us to keep and why.

### 11. State law

Where the law of your state gives you more protection for automatic renewals or cancellation than these terms do, that law applies.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-02-01 | §1, §3 the price, cycle, setup fee and renewal shown before consent | `app/get-started/trial-funnel-form.tsx` (subscription box), built by `lib/platform/public-tiers.ts::subscriptionRenewalTerms` | `finance_manager` | Present |
| PL-02-02 | §3 a separate, unchecked box the person checks | `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present |
| PL-02-03 | §3 the receipt records the exact renewal sentence; consent records kept for at least 3 years, or 1 year after the end | `app/actions/public/tos-acceptance.ts::recordTosAcceptanceAction` | `compliance_officer` | Present — receipts are append-only (m1408) and never deleted on a timer |
| PL-02-04 | §3 confirmation email with the renewal terms and how to cancel | `lib/billing/stripe-subscription-ops.ts::sendSubscriptionConfirmation` | `finance_manager` | Present — run only against a simulated Stripe |
| PL-02-05 | §3 the 7-day monthly notice, the first annual notice, and the hold when a notice is late | `lib/billing/stripe-subscription-ops.ts::runSubscriptionLifecycleSweep` | `finance_manager` | Partial — run only against a simulated Stripe; no bounce feedback |
| PL-02-06 | §3 the second annual reminder (30–15 days) and the yearly reminder for monthly plans | `lib/billing/stripe-subscription-ops.ts::runSubscriptionLifecycleSweep` (to be added; clearance memo, part B, string B-02) | `finance_manager` | Missing |
| PL-02-07 | §4 price-change notice 30 days before, and the hold when it is late | `lib/billing/stripe-subscription-ops.ts::runSubscriptionLifecycleSweep` | `finance_manager` | Partial — the hold exists; the 30-day lead is clearance memo string B-03 |
| PL-02-08 | §5 online cancellation; the save offer beside a cancel button that stays on screen | `app/actions/billing.ts::cancelSubscription`, `app/actions/billing.ts::getCancellationSaveOfferAction` and `app/settings/billing/current-plan-card.tsx` | `finance_manager` | Not verified — the button's position beside the offer is clearance memo string B-04 |
| PL-02-09 | §6 failed payments, grace and dunning | `lib/billing/past-due-clock.ts` and `lib/billing/dunning.ts` | `finance_manager` | Present |
| PL-02-10 | §9 the authorized signatory and the acceptance record | `lib/legal/subscription-agreement.ts::assessSignatoryAuthority` and `lib/legal/subscription-agreement.ts::buildAcceptanceRow` | `compliance_officer` | Present |
| PL-02-11 | §10 no deletion on a timer; acknowledge in 2 business days, complete or explain in 30 days | `docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md` | `data_steward` | Partial — the deletion request is a task and a ledger row (wave 160 lane LP2) |

## Sources (read 2026-12-30 for this revision)

- Restore Online Shoppers' Confidence Act, 15 U.S.C. §§ 8401–8405: clear disclosure of material terms before billing information is taken, express informed consent, and a simple way to stop recurring charges.
- Cal. Bus. & Prof. Code § 17601, read 2026-12-30. "Consumer" means an individual who buys for personal, family or household purposes. Subdivision (b) applies the 2024 amendments (AB 2863) to contracts entered, amended or extended on or after July 1, 2025.
- Cal. Bus. & Prof. Code § 17602, read 2026-12-30:
  - (a)(4) express affirmative consent;
  - (a)(6) consent records kept 3 years or 1 year after termination, whichever is longer;
  - (b)(1)–(2) notice 3–21 days before the end of a trial or promotion longer than 31 days, and 15–45 days before renewal of a term of one year or more;
  - (d) online cancellation;
  - (e)(2) a save offer must sit beside a continuously shown cancel option;
  - (g)(2) notice of a price change 7–30 days before it applies;
  - (h) annual reminder.
- N.Y. Gen. Oblig. Law § 5-903, read 2026-12-30 from the New York Senate text. It covers service, maintenance or repair contracts for real or personal property, and its "person" includes businesses. An automatic renewal is unenforceable unless written notice is served personally or by certified mail 15–30 days before the cancellation deadline. It does not apply to renewals of one month or less.
- N.Y. Gen. Bus. Law § 527-a, read 2026-12-30: notice 15–45 days before the cancellation deadline; notice of a material change at least 5 business days and no more than 30 days before; cancellation as easy as sign-up. Its definition of "consumer" was not re-read (unverified).
- S.C. Code § 37-6-120 (2024 Act 159, effective May 20, 2024; search summary read 2026-12-30): renewal notice of a service contract 30–60 days before the cancellation deadline.
- Utah Code § 13-70-201 (search summary only, 2026-12-30; unverified): notice 30–60 days before renewal.
- FTC Negative Option Rule amendments, 16 C.F.R. Part 425: the 2024 amendments were vacated by the Eighth Circuit in July 2025, from an earlier reading not re-read on 2026-12-30 (unverified). These terms meet the vacated rule's substance anyway.
- Owner rulings in force 2026-12-30: renewal notices of 7 days (monthly) and 30 days (annual); annual never charged without its notice; OI-W160-14; OI-W160-4; OI-W160-6 "Keep no clock"; D7.
- Code read at commit `0c9a09152`: `lib/billing/stripe-subscription-ops.ts` (notice leads at lines 391–395, opening 2 days early), `app/actions/billing.ts`, `lib/billing/past-due-clock.ts`, `lib/billing/dunning.ts`.

## Questions for counsel — answered 2026-12-30

1. **Do the consumer automatic-renewal statutes reach a solo licensed agent subscribing for their business?**
   - **Answer.** Mostly not. California's law reaches only "consumers" buying for personal, family or household purposes (§ 17601), and New York's § 527-a and most state laws are written the same way. But New York's § 5-903 reaches business buyers of service contracts for property. South Carolina's § 37-6-120 and a few others are not clearly limited to consumers. A solo agent's business purchase could be argued either way.
   - **Wording.** The owner's ruling stands: the consumer standard applies to every subscriber. The terms meet the strictest window of each statute. §11 keeps any greater state protection. No wording concedes that the buyer is a consumer.
2. **Does a renewal sentence built from the live catalog, shown directly above its own box, satisfy "clear and conspicuous" placement?**
   - **Answer.** Yes, if it is in larger or contrasting type, sits in visual proximity to the consent request, and is recorded word-for-word on the receipt. ROSCA asks for disclosure before billing information is taken, and California's § 17602(a) asks for presentation "in visual proximity" to the request for consent.
   - **Wording.** §3 opens with the bolded renewal sentence and lists what is shown before the first charge. The display rule is clearance memo string B-01.
3. **Is the save offer permitted under the California amendments if the person can decline it and finish in the same visit?**
   - **Answer.** Yes, on one condition from § 17602(e)(2). The offer must be shown beside a cancel option that stays on screen, so the person can finish canceling without first going through the offer.
   - **Wording.** §5 states it. The product change is clearance memo string B-04.
4. **What advance notice of a price change meets the strictest state?**
   - **Answer.** 30 days. California asks for 7–30 days (§ 17602(g)(2)). New York asks for at least 5 business days and no more than 30 days (§ 527-a). Thirty days is the one figure inside both windows that gives the most notice.
   - **Wording.** §4 says "30 days before". A late notice moves the change, per §3.
