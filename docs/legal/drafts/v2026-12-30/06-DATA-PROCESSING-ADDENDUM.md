# Data Processing Addendum

Version: v2026-12-31 (a revision within the v2026-12-30 set) · Document ID: VIP-LEGAL-W159-SUB-06-R3 · Document key: `data_processing_addendum` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). Every business subscriber must accept it at sign-up (every self-serve plan is a business plan). No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R3, 2026-12-31: the owner approved the business terms (2026-12-31, "Approve the terms"): 30 days' subprocessor notice with a right to object (§4), 72-hour incident notice (§6), the verification scope (§9), and the higher limit of the Platform Terms (§11). The rest of the text is R2's.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 06). Main changes:

- the business purposes are stated;
- the subscriber's right to stop unauthorized use is added;
- the deletion clock is replaced by deletion or return on the subscriber's instruction (owner ruling OI-W160-6), with a 30-day completion;
- voice and likeness destruction follows the statutory schedule;
- incident notice now has a manual procedure until a workflow exists.

**Consolidates.** Packet 4 Part B (`docs/legal/PACKET-4-PRIVACY-NOTICE-DPA-AND-SUBPROCESSORS.md`) and its supplement `docs/legal/drafts/v2026-12-04/11-DATA-PROCESSING-ADDENDUM-SUPPLEMENT.md`. The subprocessor list stays in Packet 4 Part C, derived from the code's registries and held by `scripts/legal-packets-guard.ts`.

## In plain English

Two roles, kept apart. For a subscriber's own clients, leads and website visitors, the subscriber is the responsible business (the controller) and VIPAgents.ai is its service provider (the processor): VIPAgents.ai uses that information only to run the Service for the subscriber and never sells it, shares it for advertising or uses it for itself. For the subscriber's own account, its users and its billing, VIPAgents.ai is a controller in its own right and the Platform Privacy Notice applies.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[SUBPROCESSOR_NOTICE_DAYS]]` | 30 days, with the right to object | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §4 |
| `[[INCIDENT_NOTICE_HOURS]]` | 72 hours | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §6. The notice step itself is still clause-map row PL-06-04 (Missing): no customer-notice step exists in the code (string B-33) |
| `[[AUDIT_RIGHTS_SCOPE]]` | Yearly questionnaire and controls summary; an audit only after a confirmed incident or on a regulator's demand | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §9 |
| `[[HOSTING_REGION]]` | Where data is hosted | OPEN — owner (D12): read from the hosting and database consoles, never assumed |
| `[[SUPER_CAP]]` | Two times the 12-month fees, set in the Platform Terms §13 | FILLED — the owner approved the value 2026-12-31 ("Approve the terms"); written into §11 |
| `[[SECURITY_CONTACT_EMAIL]]` | Security contact | OPEN — owner (D9) |
| `[[POST_TERMINATION_RETENTION_DAYS]]` | Deletion clock after the end | REMOVED: the owner ruled "Keep no clock" (OI-W160-6). Deletion or return happens on the subscriber's instruction, completed within 30 days |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-31. Effective date: [[EFFECTIVE_DATE]].

### 1. Roles

This Addendum is between the subscriber ("you") and VIPAgents.ai. For personal information about your clients, leads, website visitors and other people whose information you put into the Service ("Customer Personal Information"), you are the business and controller and VIPAgents.ai is your service provider and processor. For information about your account, your users and your billing, VIPAgents.ai is an independent controller and its Platform Privacy Notice applies.

### 2. Instructions and limits

VIPAgents.ai processes Customer Personal Information only for these business purposes, and as the law requires:

- to provide the Service features you use;
- to keep the Service secure;
- to give you support;
- to fix errors.

Your documented instructions are these terms and your use of the Service's settings.

VIPAgents.ai will not:

- sell Customer Personal Information, or share it for cross-context behavioral advertising;
- retain, use or disclose it for any other purpose, or outside its direct business relationship with you;
- combine it with personal information it receives from others, except as the law permits a service provider to do.

VIPAgents.ai will tell you if it can no longer meet these obligations. You may then take reasonable and appropriate steps to stop and correct any unauthorized use. VIPAgents.ai certifies that it understands and will comply with these restrictions.

### 3. Confidentiality and people

Only personnel who need access to provide the Service may access Customer Personal Information, and they are bound to confidentiality. Platform support staff access a subscriber's account only for a support investigation the subscriber requested or the law requires, and that access is recorded.

### 4. Subprocessors

You authorize VIPAgents.ai to use the subprocessors on its published list. VIPAgents.ai gives you 30 days' notice before adding or replacing one, and you may object on reasonable data-protection grounds. If your objection is not resolved, you may end the affected part of the Service and receive a pro-rata refund of the fees you prepaid for it. Each subprocessor is bound by written terms at least as protective as these.

### 5. Security

VIPAgents.ai maintains administrative, technical and physical safeguards appropriate to the information, including keeping each subscriber's records separate from every other subscriber's, encryption in transit, access controls and logging. Data is hosted in [[HOSTING_REGION]].

### 6. Security incidents

VIPAgents.ai notifies you without undue delay after confirming a security incident affecting Customer Personal Information, and in any case within 72 hours. The notice gives you the information you need to meet your own notice obligations, and it is updated as more becomes known. VIPAgents.ai keeps a record of every incident.

You give the notices the law requires to the people affected and to regulators, and VIPAgents.ai helps. If VIPAgents.ai cannot reach you within 48 hours after its notice, it may give those notices on your behalf. Security contact: [[SECURITY_CONTACT_EMAIL]].

### 7. Helping you meet requests

VIPAgents.ai helps you answer requests from people exercising their privacy rights (to know, correct, delete, opt out and appeal), passes on requests it receives directly, and supports opt-out preference signals in the parts of the Service it operates for you. VIPAgents.ai also gives you the information you reasonably need for data protection assessments and for any assessment of automated decision-making the law requires of you.

### 8. Voice and likeness information

Voice samples, voice models and face models used for an AI likeness are processed only for the person whose likeness they are, and only with that person's own written release. They are destroyed within 30 days after the release is withdrawn, the person's seat ends or the person asks, and in any case no later than 3 years after the person's last interaction with the Service, as the AI, Voice-Clone and Likeness Rules describe.

### 9. Verification

VIPAgents.ai makes available the information reasonably needed to show compliance with this Addendum: once a year, on your request, a completed security questionnaire and a summary of its controls, and its latest independent audit report once one exists. An on-site or remote audit is allowed only after a confirmed security incident affecting your data, or when a regulator requires one. An audit needs 30 days' notice, takes place during business hours, is kept confidential, is at your cost, and is limited to the systems that hold your data.

### 10. End of the Service

Ending your subscription does not delete Customer Personal Information. VIPAgents.ai keeps it, protected by this Addendum, until you instruct it to return or delete it. You can ask for an export at any time.

On your instruction, VIPAgents.ai acknowledges within 2 business days and returns or deletes the information within 30 days. It keeps only the copies the law requires it to keep, and those remain protected by this Addendum.

### 11. Liability

Liability under this Addendum is subject to the higher limit in section 13 of the Platform Terms of Service: two times the fees you paid or owed for the Service in the 12 months before the event that gave rise to the claim.

### 12. Order of precedence

For Customer Personal Information, this Addendum controls over the Platform Terms of Service and the Subscription Agreement.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-06-01 | §1 two roles: brokerage controller for its consumers; VIPAgents.ai controller for subscribers | `lib/legal/subscription-agreement.ts::resolvePrivacyController` | `data_steward` | Present |
| PL-06-02 | the Addendum is a required box for a business sign-up | `lib/legal/subscription-agreement.ts::planSignupClickwrap` and `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present — status label per clearance memo string B-20 |
| PL-06-03 | §4 the subprocessor list is derived from the code's registries | `scripts/legal-packets-guard.ts` | `data_steward` | Present |
| PL-06-04 | §6 incident notice within a stated number of hours | none — a written manual procedure is required before approval (clearance memo string B-33) | `data_steward` | Missing |
| PL-06-05 | §10 return or deletion on instruction, acknowledged in 2 business days, done in 30 days | `docs/operations/POST-TERMINATION-DATA-DELETION-PROCEDURE.md` | `data_steward` | Partial — the deletion request is a task and a ledger row; return (export) is staff-assisted |
| PL-06-06 | §8 voice and likeness destroyed within 30 days after the purpose ends, and within 3 years of the last interaction | none — destruction task per clearance memo string B-31 | `compliance_officer` | Missing |

## Sources (read 2026-12-30 for this revision)

- Cal. Civ. Code § 1798.100(d) and § 1798.140(ag) (service-provider contract terms); Cal. Code Regs. tit. 11, § 7051(a): the contract must specify the business purposes, give the business the right to stop and fix unauthorized use, and require notice when the provider can no longer comply. Not re-read 2026-12-30.
- Virginia Consumer Data Protection Act, Va. Code § 59.1-579 (processor contracts: deletion or return at the controller's direction at the end of services, unless the law requires retention), and the matching processor provisions of the other state comprehensive privacy laws. Not re-read 2026-12-30.
- Illinois Biometric Information Privacy Act, 740 ILCS 14/15(a). The statute site failed to load 2026-12-30, so this is from an earlier reading (unverified).
- Electronic Signatures in Global and National Commerce Act, 15 U.S.C. § 7001(a): an electronic record satisfies a writing requirement.
- Owner ruling OI-W160-6 "Keep no clock" (acknowledge in 2 business days; complete or explain in 30 days).
- Packet 4 Part B and the v2026-12-04/11 supplement, read 2026-12-30 at commit `0c9a09152`.

## Questions for counsel — answered 2026-12-30

1. **Is a single Addendum accepted by clickwrap at sign-up an adequate written contract for service-provider status, or does a larger brokerage need a signed copy?**
   - **Answer.** Adequate. The state laws ask for a written contract with set terms. E-SIGN makes an electronic record accepted by an authorized person a writing. The receipt proves the exact text, the signer, the time and the place.
   - **Wording.** No signed copy is needed. A brokerage that wants one downloads the accepted text with its receipt from the Service, and a countersignature changes nothing.
2. **Should the subscriber's account and billing information be described as controlled by VIPAgents.ai in this Addendum, or only in the Platform Privacy Notice?**
   - **Answer.** In both, briefly. The Addendum must say what it does not cover, so that the processor terms are not read to reach VIPAgents.ai's own account data. The notice carries the detail.
   - **Wording.** §1, unchanged.
3. **§6 and §10 describe commitments the code cannot yet meet automatically. Publish with manual procedures, or wait?**
   - **Answer.** Publish once each commitment has a written, staffed procedure. A contract may be met by people. It may not promise what no procedure performs.
     - §10 no longer promises a timed deletion. Deletion or return on instruction is already a task and a ledger row.
     - §6 needs the written incident procedure (string B-33) and the owner's hours figure before approval.
   - **Wording.** §6 and §10 as revised.
