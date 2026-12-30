> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Counsel review packet — v2026-12-29

Version: v2026-12-29-draft · Document ID: VIP-LEGAL-W160-PKT-00 · Company: VIPAgents.ai · Wave 160, lane LP2 (packet of lane LG, rebuilt in part)

**Status.** HELD for licensed counsel. Nothing here is approved or binds anyone.

## In plain English

This is the list of points and questions for counsel. It is not a document any subscriber sees. The only file in this folder is
`00-COUNSEL-REVIEW-PACKET.md`.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| (none) | — | — |

**Partial rebuild (2026-12-30).** The first version of this packet, and the revised drafts 01–11 it travelled with, were lost with
the machine that held them. What follows is only what could be rebuilt. **The revised drafts were NOT rebuilt**: the served set is
still `docs/legal/drafts/v2026-12-07`, unchanged, and the corrections listed in section 2 are still owed to it. No citation here
was re-read for this rebuild.

## 1. Points for counsel

| Row | What is true in the product | Status |
|---|---|---|
| MP-3 | Reply words that stop messages are the list in `lib/ai-isa/opt-out-utils.ts`; counsel reads that list, not a summary of it | Built |
| MP-4 | Holds today: m1408 is applied (ledger `20261216041812`, 2026-12-16), so acceptance receipts are append-only | Built |
| PL-09-08 | Calling hours: the earlier packet said 8 p.m. only for Florida and unverified states, 9 p.m. otherwise. The owner has since ruled national scope — a federal 8 a.m.–9 p.m. floor plus a row per state, and an area code never establishes the state. Counsel reads the state rows | Partial |

## 2. Corrections still owed to the drafts

1. 02: record m1408 as applied, with its date; no line may still treat it as pending.
2. 07: cite Utah's AI disclosure law at Utah Code 13-75 (the draft cites 13-72; counsel confirms the recodification).
3. 09: the calling-hours words must match the federal floor and the state rows.
4. Each revised document carries its own Document ID ending `-R1`, and the fingerprint file's column names the normalized content
   hash (`agreementContentHash`).

## Questions for counsel

17. **Reach of the automatic-renewal law.** Which state automatic-renewal statutes reach a business subscriber, including a solo
    licensed agent? What the product does today (run only against a simulated Stripe): a renewal notice is sent from 9 days
    before a monthly charge and 32 days before an annual one. If the notice is first delivered with less than 7 days (monthly) or
    30 days (annual) left, or has not been delivered 2 days before the charge, collection is paused with the invoice kept as a
    draft, service continues, and collection resumes by itself 7 or 30 days after the first delivery, so the charge date moves.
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
