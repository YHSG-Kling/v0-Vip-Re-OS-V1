# Subscription Agreement and Automatic Renewal Terms

Version: v2026-12-31b (a revision within the v2026-12-30 set) · Document ID: VIP-LEGAL-W159-SUB-02-R4 · Document key: `subscription_agreement` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). Not binding until that record exists: `lib/legal/subscription-agreement.ts::legalDocumentBinding` binds a version only when an approved, active `platform_contract_templates` row of type `subscription_agreement` records this exact text, its version label and its fingerprint. That approval type already exists (m481 / m959), so no schema change is needed. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R4, 2026-12-31: the owner approved the business terms (2026-12-31, "Approve the terms"), so §5 states the refund terms in place of the blank: no refund for a partial period; a pro-rata refund when we end the Service without cause or for our uncured breach, after an unresolved subprocessor objection, or after a material adverse change; billing errors refunded within one billing cycle; charges disputed within 60 days; spent pass-through costs not refunded. The optional 14-day first-annual refund is left out (not decided). Every refund is made through the payment processor to the original payment method; a refund the section does not require is at our discretion; none is made automatically (owner, 2026-12-31). The rest of the text is R3's.

**Revision.** R3, 2026-12-31: §3 now says what happens to the annual reminder when the first notice is late (it comes before the moved charge date) and when its window is missed (billing staff are told, and the first notice is the notice for that renewal). The rest of the text is R2's.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-29). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 02). Main changes: a second annual reminder inside the New York window, a monthly notice before every charge that also serves as the yearly reminder, a 30-day price-change notice, the save offer beside a cancel button that stays on screen, consent records kept for the California period, prices left to the catalog (owner decision D7), and the owner's no-deletion-clock ruling in place of a deletion period.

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
| `[[REFUND_POLICY]]` | Refunds | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §5 ("Refunds"), without the optional 14-day first-annual refund the owner has not decided. Refunds are made through the payment processor to the original payment method, at our discretion apart from the refunds §5 requires, and none automatically (owner, 2026-12-31) |
| `[[PLATFORM_NOTICE_EMAIL]]` | Email address for cancellation and notices | OPEN — owner (D9). Recommended default in the clearance memo, part C |
| `[[TRIAL_LENGTH_DAYS]]` | Length of the free trial | FILLED: 14, the value in `app/actions/auth/signup-brokerage.ts` (D6) |
| `[[PAST_DUE_GRACE_DAYS]]` | Days access continues after a failed payment | FILLED: 7, the value in `lib/billing/past-due-clock.ts` (D6) |
| `[[PRICE_CHANGE_NOTICE_DAYS]]` | Days of advance notice of a price change | FILLED: 30, the one figure inside both the California window (7–30 days) and the New York window (5 business days to 30 days) |
| `[[PRICE_SEAT_PACKAGE]]`, `[[PRICE_AI_OVERAGE_PER_UNIT]]` | Prices of seat packages and AI overage | REMOVED from the text (owner decision D7: prices live in the catalog and are shown before purchase) |
| `[[EXPORT_WINDOW_DAYS]]`, `[[POST_TERMINATION_RETENTION_DAYS]]` | Export window and deletion clock after the end | REMOVED: the owner ruled "Keep no clock" (OI-W160-6). Export is available on request; deletion happens only on request |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-31b. Effective date: [[EFFECTIVE_DATE]].

### 1. What you are buying

You are subscribing to the Service provided by VIPAgents.ai on the plan you choose. Each plan includes a number of producing seats. Staff and administrator seats do not count against it. Before you subscribe, the sign-up or checkout page shows your plan, its price, its billing cycle (monthly or annual) and any one-time setup fee. Afterwards your Billing page shows them. Those details form your order. Added seat packages, and AI usage above the amount your plan includes, are charged at the prices shown for your plan on the Billing page before you buy them. Usage charges are added to your next regular invoice, and every regular invoice is emailed to you with the amount paid once it is paid.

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
- that the plan renews automatically until you cancel;
- how to cancel.

Every notice we send about a charge gives the exact amount the payment processor will charge, and gives dates in your business's time zone when you have recorded one (otherwise in UTC, with the time). If part of your plan is charged by usage, the notice gives the amount so far and the date it was counted to, and later usage can change the final total. If we cannot state the exact amount — for example, when the invoice holds a prorated or one-time charge, or plan items billed on different cycles — we do not send a notice with an estimated amount; a person at VIPAgents.ai reviews it, and the rule for a late notice below applies.

We keep the record of your consent to these terms for at least three years, or for one year after your subscription ends, whichever is longer.

**Notices before each renewal:**

- **Monthly plan.** A renewal notice at least 7 days before each charge. It gives your plan, the amount, how often you are charged, the charge date and how to cancel, so it is also your yearly reminder of these terms.
- **Annual plan.** Two notices: the first at least 30 days before the renewal date, and a reminder between 30 and 15 days before it. If the first notice is late, the charge date moves (see below) and the reminder comes between 30 and 15 days before the new charge date. If we cannot send the reminder in its window, for example while a payment is failing, our billing staff are told, and the first notice is the notice for that renewal.

We send these notices by email to the people on your account who manage billing. A notice counts from the time it is sent.

**When a notice is late.** Suppose any of these notices is sent to you less than its stated number of days before the charge:

- the annual renewal notice (30 days);
- a notice of a price change, including a promotional price that ends (30 days).

Then we do not take the charge until that many days after the notice was sent. Your service continues meanwhile and the charge date moves. If you cancel during that time, you are not charged for that renewal.

### 4. Price changes and changes to these terms

If we change your price, we tell you at least 30 days before the new price applies to a renewal. The notice gives the new price, the date it applies and how to cancel. If you cancel before the new price applies, you are not charged it.

A new version of these terms applies to you only once you accept it. Until then, the version you accepted continues to govern your subscription.

### 5. How to cancel

You can cancel online at any time from the Billing page, without calling us. We may offer you something to stay. If we do, the button that finishes canceling stays on the screen beside the offer, and you can decline the offer and finish canceling in the same visit.

You can also cancel by emailing [[PLATFORM_NOTICE_EMAIL]].

Cancellation stops the next renewal. You keep access until the end of the period you have paid for. Canceling deletes nothing (section 10). We confirm every cancellation by email.

**Refunds.** Cancellation takes effect at the end of the current billing period, and no refund is given for a partial period. We refund the prepaid fees for the unused part of the period, pro rata, if:

- we end the Service without cause, or for our own breach that we do not cure;
- you end the affected part of the Service because your objection to a new subprocessor was not resolved (Data Processing Addendum, section 4); or
- you end your subscription because of a material adverse change to these terms.

We refund a billing error within one billing cycle. To dispute a charge, tell us within 60 days of the invoice. AI usage already used, postage and other pass-through costs are not refunded once spent. Ad spend is paid directly to the ad platform, not to us.

We make every refund through our payment processor, to the original payment method. Apart from the refunds this section requires, any refund is at our discretion. No refund is made automatically.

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
| PL-02-04 | §3 confirmation email with the plan, amount, cadence, next charge date, automatic renewal and how to cancel; exact amounts; dates in the business's time zone; usage wording; no estimated amount | `lib/billing/stripe-subscription-ops.ts::sendSubscriptionConfirmation`, `::chargeNoticeEmail`, `::judgeRenewalCharge`, `::noticeWhen` | `finance_manager` | Present — SIMULATED (a simulated payment processor; wave 160 LP2 guard 9) |
| PL-02-05 | §3 the 7-day monthly notice before every charge (also the yearly reminder), the first annual notice, counted from sending, and the hold when the annual notice or a price-change notice is late | `lib/billing/stripe-subscription-ops.ts::runSubscriptionLifecycleSweep`, `::guardRenewal` | `finance_manager` | Present — SIMULATED (wave 160 LP2 guard 9); a notice counts from the time it is sent, as §3 now says |
| PL-02-06 | §3 the second annual reminder, 30 to 15 days before the renewal, or before the moved charge date; billing staff told when its window closes without one | `lib/billing/stripe-subscription-ops.ts::planLifecycleReminder` (its `"second"` branch), `::sendSecondAnnualNotice` and `::heldSecondNotice` (string B-02, built 2026-12-30, widened 2026-12-31) | `finance_manager` | Present — SIMULATED (wave 160 LP2 guard 9t-6a to 9t-6d and 9t-6i: the window, sent once after an on-time first notice; after a late one, sent once against the moved date and stating it; the missed window told once, a failing payment included); sent on the same rail as the first notice |
| PL-02-07 | §4 price-change notice 30 days before, and the hold when it is late; a new version applies only once accepted | `lib/billing/stripe-subscription-ops.ts::guardRenewal` (`PRICE_CHANGE_NOTICE_DAYS`, string B-03, built 2026-12-30); acceptance receipts per version (`lib/legal/subscription-agreement.ts::readLegalReceipts`) | `finance_manager` | Present — SIMULATED (wave 160 LP2 guard 9t-6e and 9t-6f: held at a 7.5-day notice and released 30 days after it; the same price is not held; and 9w); receipts per version, and none taken before the approval counts after it (wave159-l guard section O2) |
| PL-02-08 | §5 online cancellation; the button that finishes canceling beside the save offer; the cancellation confirmed by email | `app/settings/billing/current-plan-card.tsx` (string B-04, built 2026-12-30), `app/actions/billing.ts::cancelSubscription`, `lib/billing/stripe-subscription-ops.ts::sendCancellationConfirmation` | `finance_manager` | Present — RENDERED-OPENED is pending (the dialog was not rendered in this lane); the email is SIMULATED (wave 160 LP2 guard 9t-6g and 9t-6h: once, and held when no end date is recorded) |
| PL-02-09 | §6 failed payments, grace and dunning | `lib/billing/past-due-clock.ts` and `lib/billing/dunning.ts` | `finance_manager` | Present |
| PL-02-10 | §9 the authorized signatory and the acceptance record | `lib/legal/subscription-agreement.ts::assessSignatoryAuthority` and `lib/legal/subscription-agreement.ts::buildAcceptanceRow` | `compliance_officer` | Present |
| PL-02-11 | §10 no deletion on a timer; acknowledge in 2 business days, complete or explain in 30 days | `app/actions/support.ts::requestAccountDeletion` (fixed acknowledgment on receipt), `lib/support/support-sla.ts` (the targets, with reminders to platform staff), `docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md` | `data_steward` | Present — the 30-day target is a staffed procedure with reminders before and at the target (wave 160 lane LP2) |
| PL-02-12 | §1 usage added to the next regular invoice; every paid regular invoice emailed with its amount | `lib/billing/ai-overage.ts` (usage as invoice items on the next invoice), `app/api/billing/webhook/route.ts` → `lib/billing/stripe-subscription-ops.ts::sendPaymentReceipt` (`subscription_cycle` invoices) | `finance_manager` | Present — SIMULATED (wave 160 LP2 guard 9w-5) |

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
