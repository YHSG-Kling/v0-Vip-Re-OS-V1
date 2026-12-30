# Electronic Records and Signature Consent

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-12-R2 · Document key: `electronic_records_consent` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is part of the Terms acknowledgment at sign-up. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 12). Main changes:

- the full federal consumer disclosure is kept;
- the scope of the consent is stated;
- paper copies are free;
- the consequence of withdrawal is fixed, with notices still owed;
- a changed hardware or software requirement means asking for consent again.

**Consolidates.** Part B of `docs/legal/drafts/v2026-12-04/17-AGENCY-RELATIONSHIP-AND-E-SIGN-DELEGATION.md` (a consumer's consent to electronic records), adapted to the subscriber's own relationship with VIPAgents.ai. The consumer version stays there.

## In plain English

The subscriber agrees to receive its agreements, notices and invoices electronically and to sign by checking boxes and clicking buttons. It can ask for a paper copy, withdraw the consent, and must keep its email address current. Only the person themselves can sign this way; an AI assistant cannot sign or accept for anyone.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[PLATFORM_NOTICE_EMAIL]]` | Where to ask for paper copies or withdraw consent | OPEN — owner (D9) |
| `[[PAPER_COPY_FEE]]` | Any fee for a paper copy | FILLED: none. Paper copies are free |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### 1. What you are agreeing to

You agree that VIPAgents.ai may provide its agreements, notices, policies, receipts and invoices for your account to you electronically, instead of on paper. It does so in the Service, on its website or by email. You also agree that you may sign and agree electronically, by checking a box or clicking a button.

This consent covers every record about your account, for as long as you have it and afterwards, until you withdraw it. An electronic signature or record has the same effect as one on paper.

### 2. Only you can sign for you

Your electronic signature is made only by your own action. An AI assistant never signs, accepts or agrees to anything on your behalf, and a draft or a proposal is never treated as something you signed.

### 3. Paper copies

You can ask for a paper copy of any record at [[PLATFORM_NOTICE_EMAIL]]. Paper copies are free. You can also download the documents you accepted, with their version and fingerprint, from the Service.

### 4. Withdrawing this consent

You can withdraw this consent by writing to [[PLATFORM_NOTICE_EMAIL]]. Withdrawal takes effect within a reasonable time after we receive it. It does not affect the validity of anything you already signed or received electronically.

The Service can be delivered only online. So withdrawing this consent ends your subscription at the end of the current billing period, with no fee for ending it. Until then, and for any notice the law requires afterwards, we send required notices on paper to the postal address on your account.

### 5. Keeping your details current

Keep your email address current in your account settings so that notices reach you.

### 6. What you need

You need a current web browser, an email account and software that opens PDF files. By opening this document on screen, you show that you can access records in this form.

If a change in these requirements creates a material risk that you cannot open or keep a record, we will tell you what the new requirements are and ask for your consent again. You may then withdraw your consent without any fee.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-12-01 | §1 consent given before records are provided electronically | `app/get-started/trial-funnel-form.tsx` (Terms box, before the account exists) | `compliance_officer` | Present — status label per clearance memo string B-20 |
| PL-12-02 | §2 only the person signs; an AI never does | `lib/legal/subscription-agreement.ts::clickwrapRefusal` | `compliance_officer` | Present |
| PL-12-03 | §3 download the accepted copy with its fingerprint | `lib/legal/subscription-agreement.ts::readAcceptedCopy` | `compliance_officer` | Present — for the in-app subscription signature |

## Sources (read 2026-12-30 for this revision)

- Electronic Signatures in Global and National Commerce Act, 15 U.S.C. § 7001(a) and (c). Subsection (c) lists the consumer disclosures: the right to paper, the right to withdraw and its consequences, the scope of the consent, how to update contact information, how to get a paper copy and any fee, the hardware and software requirements, consent shown electronically, and a renewed consent after a material change. Not re-read 2026-12-30.
- 15 U.S.C. § 7001(c)(4): withdrawal does not affect the legal effect of records given before it takes effect. Not re-read.
- Uniform Electronic Transactions Act § 7, as adopted by the states; New York Electronic Signatures and Records Act (State Technology Law art. 3). Not re-read 2026-12-30.
- The draft v2026-12-04/17 Part B, read at commit `0c9a09152`.

## Questions for counsel — answered 2026-12-30

1. **The federal consumer-consent disclosures apply to consumers, and a subscriber acts for its business. Keep the full disclosure anyway?**
   - **Answer.** Yes. A sole-agent subscriber may be found to act for personal purposes, and the renewal terms already treat every subscriber as a consumer. Giving the full disclosure removes the question and costs nothing.
   - **Wording.** §1, §3, §4 and §6 now carry every element of § 7001(c)(1): scope, paper, fee, withdrawal and its consequence, contact updates, requirements, and renewed consent after a change.
2. **Is "withdrawing may mean we have to end your subscription" acceptable, or must a paper alternative be offered?**
   - **Answer.** Acceptable, if the consequence is stated definitely and fairly. E-SIGN requires disclosing the consequences of withdrawal, not offering a paper service. "May" is vague. The fixed consequence is that the subscription ends at the end of the billing period, with no fee for ending it, and required notices are still sent on paper.
   - **Wording.** §4.
