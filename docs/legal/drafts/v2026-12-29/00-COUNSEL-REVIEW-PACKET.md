> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Counsel review packet — v2026-12-29

Version: v2026-12-29-draft · Document ID: VIP-LEGAL-W160-PKT-00 · Company: VIPAgents.ai · Wave 160, lane LP2 (packet of lane LG, rebuilt in part)

**Status.** HELD for licensed counsel. Nothing here is approved or binds anyone.

## In plain English

This is the list of points and questions for counsel. It is not a document any subscriber sees. This folder holds
`00-COUNSEL-REVIEW-PACKET.md`, `SUBMITTED-TEXT-SHA256.tsv` and five revised drafts:
`02-SUBSCRIPTION-AGREEMENT-AND-AUTO-RENEWAL-TERMS.md`,
`03-PLATFORM-PRIVACY-NOTICE.md`,
`05-COOKIE-NOTICE.md`,
`07-AI-VOICE-CLONE-AND-LIKENESS-RULES.md`,
`09-CALLING-AND-TEXTING-CONSENT-TERMS.md`.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| (none) | — | — |

**Partial rebuild (2026-12-30).** The first version of this packet, and the revised drafts 01–11 it travelled with, were lost with
the machine that held them. Revisions of 02, 03, 05, 07 and 09 were rebuilt from the served 2026-12-07 text, this list and the code.
**Drafts 01, 04, 06, 08, 10 and 11 were NOT rebuilt**: no record says what their lost revisions changed, so the served
`docs/legal/drafts/v2026-12-07` text is the one to read. No served text is changed. No citation here was re-read.

## 1. Points for counsel

| Row | What is true in the product | Status |
|---|---|---|
| MP-3 | Reply words that stop messages are the list in `lib/ai-isa/opt-out-utils.ts`; counsel reads that list, not a summary of it | Built |
| MP-4 | Holds today: m1408 is applied (ledger `20261216041812`, 2026-12-16), so acceptance receipts are append-only | Built |
| PL-09-08 | Calling hours: the earlier packet said 8 p.m. only for Florida and unverified states, 9 p.m. otherwise. The owner has since ruled national scope — a federal 8 a.m.–9 p.m. floor plus a row per state, and an area code never establishes the state. Counsel reads the state rows | Partial |

## 2. Corrections made in the revisions (the served 2026-12-07 text still lacks them)

1. 02: what the confirmation and renewal notices do today, including the hold when a notice is late. The served 02 never states
   m1408 as pending, so no receipt line needed correcting.
2. 07: Utah's AI disclosure law cited at Utah Code 13-75 (counsel confirms the recodification from 13-72).
3. 09: the calling-hours words match the federal floor and the state rows.
4. 03: the account-deletion request and what the requester is told. 05: the Functional switch and the opt-in regions.
5. Each revision's Document ID ends `-R1`; the fingerprint file's column is the normalized content hash (`agreementContentHash`).

## Questions for counsel

17. **Reach of the automatic-renewal law.** Which state automatic-renewal statutes reach a business subscriber, including a solo
    licensed agent? What the product does today (run only against a simulated Stripe): a renewal notice is sent from 9 days
    before a monthly charge and 32 days before an annual one. If the notice can no longer reach the subscriber 7 days (monthly)
    or 30 days (annual) ahead, collection is paused before the notice is sent, with the invoice kept as a draft, so the notice
    states the moved date; service continues, and collection resumes by itself 7 or 30 days after the first delivery.
    A MONTHLY renewal is held this way only when it changes the price or terms or ends a trial or promotional price; a routine
    one at the same price is charged as planned even if the notice did not arrive, and a receipt states the amount. We follow the
    consumer standard although subscribers are businesses. Counsel confirms this, and whether a change of written terms with no
    price change (not detected) needs the same hold.
    "Delivered" means the email provider accepted the message; no bounce feedback is read. A subscriber who cancels during the
    pause is not charged for that renewal. Is that lead enough, is moving the charge date acceptable, and is it enough for a
    trial's first annual charge 3 days after sign-up, for which no hold applies?
18. **Annual reminder.** Where a statute requires an annual reminder to a monthly subscriber (for example California AB 2863), none
    is built. Is one required for this audience?
19. **Records kept at the platform.** On what basis does the platform keep a departed brokerage's records, for how long, and who may
    order their removal? The procedure is `docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md`.
20. **Voice and face models.** Must they be destroyed when the purpose ends or after a period without use, whichever occurs first
    (not re-read; counsel to confirm 740 ILCS 14/15(a) and any state equivalent)? Today they are deleted by hand on withdrawal or on
    an account deletion request.

## Sources (listed 2026-12-30; NOT re-read; counsel confirms current text)

22 TAC 535.2(h) · Fla. Stat. 475.5015 · Cal. B&P 10148 · 24 CFR 35.92(c) · 740 ILCS 14/15(a) · Utah Code 13-75 · Cal. AB 2863.
