> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Wire Fraud Warning (consumer warning, acknowledgment, and where it must appear)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-13 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not shown to anyone.

**Relationship to existing code.** The product already requires a blocking compliance check named "Wire Fraud Warning Acknowledged" on every transaction (`app/actions/transaction-compliance.ts`, check type `wire_fraud_disclosure`) and runs a wire-fraud detector over transaction messages (`lib/wire-fraud/wire-fraud-sentinel.ts::detectWireFraudRisk`, run by `lib/wire-fraud/wire-fraud-runner.ts::runWireFraudSentinel`). But no warning text exists for the client to read and acknowledge: the check can be marked without any wording having been shown. This draft is that wording. It adds no second check; on approval its text is what the existing check records as acknowledged, by version and hash.

## In plain English

- Criminals pretend to be your agent, title company or lender and send fake wiring instructions.
- We will never send you wiring instructions by email or text, and we will never change them at the last minute.
- Before you send any money, call your title or escrow company at a phone number you found yourself.
- If something seems wrong, stop and call your bank right away.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber. | PER-SUBSCRIBER |
| `[[BROKERAGE_CONTACT_PHONE]]` | The brokerage's main office number, published on its website. | PER-SUBSCRIBER |
| `[[TITLE_COMPANY_NAME]]` | The title, escrow or closing company for this transaction. | PER-TRANSACTION |
| `[[TITLE_COMPANY_VERIFIED_PHONE]]` | That company's number as verified from an independent source (its public website or the executed contract), never from an email. | PER-TRANSACTION |
| `[[WIRE_WARNING_VERSION]]` | The version label recorded with each acknowledgment. | OPEN |

## 1. Short warning (shown in every transactional email footer and on every transaction screen a client sees)

> **Wire fraud warning:** `[[BROKERAGE_LEGAL_NAME]]` will never send you wiring instructions by email or text, and will never ask you to change them. Before you send money, call `[[TITLE_COMPANY_NAME]]` at a number you found yourself.

## 2. Full warning (shown for acknowledgment when a transaction opens, and again before any closing-funds step)

**Protect your money from wire fraud.**

Criminals hack or imitate email accounts of real estate agents, title and escrow companies, lenders and attorneys. They send messages that look real, with new or "updated" wiring instructions, sometimes just days before closing. Money wired to a criminal is usually lost for good.

1. **`[[BROKERAGE_LEGAL_NAME]]` and its agents will never send you wiring instructions** by email, text or voicemail, and will never ask you to change instructions you already have.
2. **Only your title, escrow or closing company gives wiring instructions.** For this transaction that is `[[TITLE_COMPANY_NAME]]`.
3. **Before you wire any money, call `[[TITLE_COMPANY_NAME]]` at `[[TITLE_COMPANY_VERIFIED_PHONE]]`** or at a number you find yourself on their official website, and confirm the account number, the account name and the amount. Do not use a phone number or link from the email, text or document that sent the instructions.
4. **Treat any change as fraud until proven otherwise:** a new bank, a new account name, a request to hurry, or a message from an email address that is slightly different.
5. **After you wire, call again** to confirm the money arrived.
6. **If you think you were targeted or sent money to the wrong place,** call your bank immediately and ask it to recall the wire, then call `[[TITLE_COMPANY_NAME]]` and us at `[[BROKERAGE_CONTACT_PHONE]]`, and report it to the FBI's Internet Crime Complaint Center.

> ☐ I have read this warning. I understand that `[[BROKERAGE_LEGAL_NAME]]` will never send me wiring instructions and that I must verify any wiring instructions by phone with the title or escrow company before sending money.

## 3. Where it must appear

| Surface | Which warning | Moment |
|---|---|---|
| Client portal, transaction view | Full, with acknowledgment | When the transaction opens for the client |
| Closing timeline and any closing-funds step | Full, re-shown (no new acknowledgment needed unless the version changed) | Before the step |
| Every transactional email to a buyer or seller | Short | Every send (draft 08 §4) |
| Title portal page that holds wire instructions | Short, plus "verify by phone" beside the instructions | Every view |
| Offer acceptance confirmation | Short | On acceptance |
| A message the detector flags | The detector's own alert to the agent, plus the short warning to the client | On flag |

## 4. What the acknowledgment records

Who acknowledged (the client), for which transaction, when, `[[WIRE_WARNING_VERSION]]`, and the SHA-256 hash of the exact warning text shown. The existing compliance check is satisfied only by such a record, never by staff marking it done.

## Code this draft describes

- `app/actions/transaction-compliance.ts` — the blocking "Wire Fraud Warning Acknowledged" check.
- `lib/wire-fraud/wire-fraud-sentinel.ts::detectWireFraudRisk` and `lib/wire-fraud/wire-fraud-runner.ts::runWireFraudSentinel`.
- `app/actions/title-portal.ts` — the title portal, where wire instructions are held behind an access gate.
- `lib/kernel/communications/assemble-email.ts::assembleEmail` — where the short warning joins the transactional footer.

## Sources (retrieved 2026-12-04)

- FBI Internet Crime Complaint Center public service announcements on business email compromise and real estate wire fraud — general reference; not re-fetched in this lane.

## Questions for counsel

1. Should the acknowledgment be signed as part of the brokerage's transaction documents rather than in the portal, in states where a wire-fraud advisory form is customary?
2. Does showing this warning create any duty for the brokerage to verify the title company's instructions itself?
3. Should the short warning appear on every email from the brokerage during a transaction, including marketing, or only on transactional email?
