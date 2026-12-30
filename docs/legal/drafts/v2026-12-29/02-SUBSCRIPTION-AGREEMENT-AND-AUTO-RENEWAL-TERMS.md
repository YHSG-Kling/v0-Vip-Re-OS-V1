> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Subscription Agreement and Automatic Renewal Terms

Version: v2026-12-29-draft · Document ID: VIP-LEGAL-W159-SUB-02-R1 · Document key: `subscription_agreement` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `bad8b8671`

**Revision.** Rebuilt 2026-12-30 (wave 160, lane LP2) from the served 2026-12-07 text, the packet's corrections and the code as it stands. It is NOT the revision that was lost. The served text is unchanged. No citation was re-read.

**Status.** HELD for licensed counsel. Outside production it is shown at sign-up and on the public legal page with a draft label; in production it is not shown as published until approved. The approval record type for this document already exists (`platform_contract_templates.contract_type = 'subscription_agreement'`, the m481 / m959 template machinery), so once counsel approves the exact public text below, the owner can record and activate it without a schema change; until then the binding rule refuses it.

**Consolidates.** Packet 1 §4–§5 and §14 (`docs/legal/PACKET-1-PLATFORM-SUBSCRIPTION-AND-SERVICES-AGREEMENT.md`) and rider R4 (`docs/legal/drafts/v2026-12-04/02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md`). The price, the billing cycle and the trial length are never written here: the sign-up page shows them from the plan catalog in one sentence built by `lib/platform/public-tiers.ts::subscriptionRenewalTerms`, and the receipt records that exact sentence.

## In plain English

This is the paid-subscription contract. It says what a plan includes, that the price and cadence are the ones shown at sign-up and checkout, that the free trial does not turn into a paid plan by itself, that a paid plan renews automatically until canceled, how to cancel online without calling anyone, what happens when a payment fails, and that only the organization's authorized signatory can sign for it. It is written to meet the federal Restore Online Shoppers' Confidence Act (clear terms before billing, express consent, a simple way to stop) and the stricter state automatic-renewal laws, subject to counsel confirming which apply to business subscribers.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[TRIAL_LENGTH_DAYS]]` | Length of the free trial | Code: 14 days in the sign-up action; owner confirms (D6) |
| `[[PRICE_AI_OVERAGE_PER_UNIT]]` | Price of AI usage above the plan's included amount | Owner decision D7 — catalog only |
| `[[PRICE_SEAT_PACKAGE]]` | Price of an added seat package | Owner decision D7 — catalog only |
| `[[PRICE_CHANGE_NOTICE_DAYS]]` | Days of advance notice before a price change applies | Owner decision — open (state laws set minimums) |
| `[[REFUND_POLICY]]` | Refunds for partial periods | Owner decision — open |
| `[[PAST_DUE_GRACE_DAYS]]` | Days access continues after a failed payment | Code: seven days (`lib/billing/past-due-clock.ts`); owner confirms (D6) |
| `[[EXPORT_WINDOW_DAYS]]` | Days after the end during which records can be exported | Owner decision D8 — open |
| `[[POST_TERMINATION_RETENTION_DAYS]]` | Days records are kept after the end before deletion | Owner decision D8 — open |
| `[[PLATFORM_NOTICE_EMAIL]]` | Email address for cancellation and notices | Owner decision D9 — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-29-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. What you are buying

You are subscribing to the Service provided by VIPAgents.ai for the plan you choose. Each plan includes a number of producing seats; staff and administrator seats do not count against it. Your plan, its price, its billing cycle (monthly or annual) and any one-time setup fee are shown to you before you subscribe, on the sign-up page or the checkout page, and afterwards on your Billing page. Those details form your order. Added seat packages cost [[PRICE_SEAT_PACKAGE]]; AI usage above your plan's included amount costs [[PRICE_AI_OVERAGE_PER_UNIT]].

### 2. The free trial

A free trial lasts [[TRIAL_LENGTH_DAYS]] days. No payment method is taken to start it, and nothing is charged during it. A trial does not turn into a paid subscription by itself: you are charged only if you add a payment method and confirm a paid plan.

### 3. Automatic renewal

**A paid subscription renews automatically at the end of each billing period — every month or every year, as you chose — and your payment method is charged the plan's price for the next period, until you cancel.** Before we charge you for the first time we show you, in one place: the plan, the price, the billing cycle, any setup fee, the date of the first charge and how to cancel. You agree to these automatic renewal terms by checking a box yourself; the box is never checked for you and it is separate from your agreement to anything else. After you subscribe, we email you a confirmation that states the plan, the amount, how often you are charged, the next charge date and how to cancel. We send a renewal notice before each renewal: at least 7 days before a monthly charge and 30 days before an annual one. If our notice of an annual renewal, or of a monthly renewal that changes your price or ends a trial or promotional price, reaches you later than that, we do not take the charge until that many days after it reached you; your service continues meanwhile and the charge date moves. If you cancel during that time you are not charged for that renewal.

### 4. Price changes

We will tell you about a price change at least [[PRICE_CHANGE_NOTICE_DAYS]] days before it applies to your next renewal, with the new price, the date and how to cancel. You can cancel before the change applies and you will not be charged the new price.

### 5. How to cancel

You can cancel online at any time from the Billing page, without calling us. If we offer you something to stay, you can decline it and finish canceling in the same visit. You can also cancel by emailing [[PLATFORM_NOTICE_EMAIL]]. Cancellation stops the next renewal; you keep access until the end of the period you have paid for, and we confirm the cancellation by email. Refunds: [[REFUND_POLICY]].

### 6. Failed payments

If a payment fails, we tell you the same day and retry over the following two weeks. Your access continues for [[PAST_DUE_GRACE_DAYS]] days, and nothing is deleted because a payment failed.

### 7. Changing plans

You can move to a larger or smaller plan from the Billing page. Any proration is shown before you confirm.

### 8. Custom pricing

Multi-location plans and custom contracts are priced by a person. Nothing is created or charged until you accept a written quote.

### 9. Who signs for an organization

For a brokerage or other organization, this agreement is accepted by its authorized signatory: a person with authority over the organization's billing and, where the organization has several offices, over the organization as a whole. A person with an ordinary seat cannot accept it for the organization. Each acceptance is recorded with the signer, their authority, the organization, the version label and the fingerprint of the text, the time, the network address and the browser used. A copy of the accepted text can be downloaded from the Service. An AI assistant never accepts this agreement for anyone.

### 10. When the subscription ends

You can export your records while you subscribe and for [[EXPORT_WINDOW_DAYS]] days after your subscription ends. After [[POST_TERMINATION_RETENTION_DAYS]] days we delete or de-identify them, except what the law requires us to keep.

### 11. State law

Where the law of your state gives you more protection for automatic renewals or cancellation than these terms, that law applies.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-02-01 | §1, §3 the price, cadence, setup fee and renewal shown before consent | `app/get-started/trial-funnel-form.tsx` (subscription box) built by `lib/platform/public-tiers.ts::subscriptionRenewalTerms` | `finance_manager` | Present — draft label |
| PL-02-02 | §3 a separate, unchecked box the person checks | `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present |
| PL-02-03 | §3 the receipt records the exact renewal sentence | `app/actions/public/tos-acceptance.ts::recordTosAcceptanceAction` | `compliance_officer` | Present — evidence row details |
| PL-02-04 | §3 confirmation email with the renewal terms and how to cancel | `lib/billing/stripe-subscription-ops.ts::sendSubscriptionConfirmation` | `finance_manager` | Present — run only against a simulated Stripe |
| PL-02-05 | §3 renewal notice, and the hold when it is late | `lib/billing/stripe-subscription-ops.ts::runSubscriptionLifecycleSweep` | `finance_manager` | Partial — run only against a simulated Stripe; no bounce feedback |
| PL-02-06 | §5 online cancellation from the Billing page | `app/actions/billing.ts::cancelSubscription` and `app/settings/billing/current-plan-card.tsx` | `finance_manager` | Present — the save offer's interaction with cancellation is question 3 |
| PL-02-07 | §6 failed payments, grace and dunning | `lib/billing/past-due-clock.ts` and `lib/billing/dunning.ts` | `finance_manager` | Present |
| PL-02-08 | §9 the authorized signatory and the acceptance record | `lib/legal/subscription-agreement.ts::assessSignatoryAuthority` and `lib/legal/subscription-agreement.ts::buildAcceptanceRow` | `compliance_officer` | Present |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Restore Online Shoppers' Confidence Act, 15 U.S.C. §§ 8401–8405 (clear and conspicuous disclosure of material terms before obtaining billing information; express informed consent before charging; simple mechanisms to stop recurring charges).
- Federal Trade Commission, Negative Option Rule amendments, 16 C.F.R. Part 425 (the 2024 "click-to-cancel" amendments were vacated by the U.S. Court of Appeals for the Eighth Circuit in July 2025; counsel confirms the current status).
- California Business and Professions Code §§ 17600–17606, as amended by Assembly Bill 2863 (effective July 1, 2025: express affirmative consent, online cancellation, notice of price changes, annual reminders).
- New York General Business Law § 527-a; other state automatic renewal laws in the subscriber footprint (counsel lists them).
- Code read at commit `79b5b19e5`: `app/actions/auth/signup-brokerage.ts` (trial length), `lib/billing/past-due-clock.ts`, `lib/billing/dunning.ts`, `app/actions/billing.ts`.

## Questions for counsel

1. Do the consumer automatic-renewal statutes reach a solo licensed agent subscribing for their business? The draft is written to meet them either way.
2. Does a renewal sentence built from the live catalog (price, cadence, setup fee, trial length) and recorded on the receipt satisfy "clear and conspicuous" placement when shown directly above its own box?
3. The cancellation flow shows a save offer first (`app/actions/billing.ts::getCancellationSaveOfferAction`). Is that permitted under the California amendments if the person can decline it and finish in the same visit?
4. What advance notice of a price change should `[[PRICE_CHANGE_NOTICE_DAYS]]` carry to meet the strictest applicable state?
