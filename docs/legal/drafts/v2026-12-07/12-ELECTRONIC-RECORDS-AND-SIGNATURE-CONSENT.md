> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Electronic Records and Signature Consent

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-12 · Document key: `electronic_records_consent` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Part of the Terms acknowledgment at sign-up. No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** Part B of `docs/legal/drafts/v2026-12-04/17-AGENCY-RELATIONSHIP-AND-E-SIGN-DELEGATION.md` (a consumer's consent to electronic records), adapted to the subscriber's own relationship with VIPAgents.ai. The consumer version stays there.

## In plain English

The subscriber agrees to receive its agreements, notices and invoices electronically and to sign by checking boxes and clicking buttons. It can ask for a paper copy, withdraw the consent, and must keep its email address current. Only the person themselves can sign this way; an AI assistant cannot sign or accept for anyone.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[PAPER_COPY_FEE]]` | Any fee for a paper copy | Owner decision — default none |
| `[[PLATFORM_NOTICE_EMAIL]]` | Where to ask for paper copies or withdraw consent | Owner decision D9 — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. What you are agreeing to

You agree that VIPAgents.ai may provide its agreements, notices, policies, receipts and invoices for your account to you electronically — in the Service, on its website or by email — instead of on paper, and that you may sign and agree electronically by checking a box or clicking a button. An electronic signature or record has the same effect as one on paper.

### 2. Only you can sign for you

Your electronic signature is made only by your own action. An AI assistant never signs, accepts or agrees to anything on your behalf, and a draft or a proposal is never treated as something you signed.

### 3. Paper copies

You can ask for a paper copy of any record at [[PLATFORM_NOTICE_EMAIL]]. Fee: [[PAPER_COPY_FEE]]. You can also download the documents you accepted, with their version and fingerprint, from the Service.

### 4. Withdrawing this consent

You can withdraw this consent by writing to [[PLATFORM_NOTICE_EMAIL]]. Withdrawal does not affect anything you already signed electronically. Because the Service is delivered online, withdrawing may mean we have to end your subscription.

### 5. Keeping your details current

Keep your email address current in your account settings so that notices reach you.

### 6. What you need

A current web browser, an email account and software that opens PDF files. By opening this document on screen, you show that you can access records in this form. If these requirements change in a way that affects your ability to access records, we will tell you.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-12-01 | §1 consent given before records are provided electronically | `app/get-started/trial-funnel-form.tsx` (Terms box, before the account exists) | `compliance_officer` | Present — draft label |
| PL-12-02 | §2 only the person signs; an AI never does | `lib/legal/subscription-agreement.ts::clickwrapRefusal` | `compliance_officer` | Present |
| PL-12-03 | §3 download the accepted copy with its fingerprint | `lib/legal/subscription-agreement.ts::readAcceptedCopy` | `compliance_officer` | Present — for the in-app subscription signature |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Electronic Signatures in Global and National Commerce Act, 15 U.S.C. § 7001(a) and (c) (consumer disclosures: right to paper, withdrawal, scope, hardware and software, reasonable demonstration).
- Uniform Electronic Transactions Act as adopted by the states; New York Electronic Signatures and Records Act.
- The draft v2026-12-04/17 Part B, read at commit `79b5b19e5`.

## Questions for counsel

1. The federal consumer-consent disclosures apply to consumers; a subscriber acts for its business. Keep the full disclosure anyway, as drafted?
2. Is "withdrawing may mean we have to end your subscription" acceptable, or must a paper alternative be offered?
