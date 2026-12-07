> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Data Processing Addendum

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-06 · Document key: `data_processing_addendum` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Required at sign-up for every business subscriber (every self-serve plan is a business plan). No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** Packet 4 Part B (`docs/legal/PACKET-4-PRIVACY-NOTICE-DPA-AND-SUBPROCESSORS.md`) and its supplement `docs/legal/drafts/v2026-12-04/11-DATA-PROCESSING-ADDENDUM-SUPPLEMENT.md`. The subprocessor list stays in Packet 4 Part C, derived from the code's registries and held by `scripts/legal-packets-guard.ts`.

## In plain English

Two roles, kept apart. For a subscriber's own clients, leads and website visitors, the subscriber is the responsible business (the controller) and VIPAgents.ai is its service provider (the processor): VIPAgents.ai uses that information only to run the Service for the subscriber and never sells it, shares it for advertising or uses it for itself. For the subscriber's own account, its users and its billing, VIPAgents.ai is a controller in its own right and the Platform Privacy Notice applies.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[SUBPROCESSOR_NOTICE_DAYS]]` | Days of notice before a new subprocessor | Owner decision D13 — open |
| `[[INCIDENT_NOTICE_HOURS]]` | Hours to notify the subscriber of a security incident | Owner decision D9 — open |
| `[[AUDIT_RIGHTS_SCOPE]]` | How the subscriber may verify compliance | Owner decision D13 — open |
| `[[HOSTING_REGION]]` | Where data is hosted | Owner decision D12 — read from the hosting consoles |
| `[[POST_TERMINATION_RETENTION_DAYS]]` | Days before deletion after the end | Owner decision D8 — open |
| `[[SUPER_CAP]]` | Liability cap for data-protection obligations | Owner decision D3 — open |
| `[[SECURITY_CONTACT_EMAIL]]` | Security contact | Owner decision D9 — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. Roles

This Addendum is between the subscriber ("you") and VIPAgents.ai. For personal information about your clients, leads, website visitors and other people whose information you put into the Service ("Customer Personal Information"), you are the business and controller and VIPAgents.ai is your service provider and processor. For information about your account, your users and your billing, VIPAgents.ai is an independent controller and its Platform Privacy Notice applies.

### 2. Instructions and limits

VIPAgents.ai processes Customer Personal Information only to provide the Service to you, on your documented instructions (these terms and your use of the Service's settings are those instructions), and as the law requires. VIPAgents.ai will not sell or share Customer Personal Information for cross-context behavioral advertising; will not retain, use or disclose it for any purpose other than providing the Service to you, or outside the direct business relationship with you; will not combine it with personal information it receives from others except as the law permits a service provider to do; and will tell you if it can no longer meet these obligations. VIPAgents.ai certifies that it understands and will comply with these restrictions.

### 3. Confidentiality and people

Only personnel who need access to provide the Service may access Customer Personal Information, and they are bound to confidentiality. Platform support staff access a subscriber's account only for a support investigation the subscriber requested or the law requires, and that access is recorded.

### 4. Subprocessors

You authorize VIPAgents.ai to use the subprocessors on its published list. VIPAgents.ai gives you [[SUBPROCESSOR_NOTICE_DAYS]] days' notice before adding or replacing one, and you may object on reasonable data-protection grounds. Each subprocessor is bound by written terms at least as protective as these.

### 5. Security

VIPAgents.ai maintains administrative, technical and physical safeguards appropriate to the information, including keeping each subscriber's records separate from every other subscriber's, encryption in transit, access controls and logging. Data is hosted in [[HOSTING_REGION]].

### 6. Security incidents

VIPAgents.ai notifies you without undue delay, and within [[INCIDENT_NOTICE_HOURS]] hours, after confirming a security incident affecting Customer Personal Information, with the information you need to meet your own notice obligations. Security contact: [[SECURITY_CONTACT_EMAIL]].

### 7. Helping you meet requests

VIPAgents.ai helps you answer requests from people exercising their privacy rights (to know, correct, delete, opt out and appeal), passes on requests it receives directly, and supports opt-out preference signals in the parts of the Service it operates for you. VIPAgents.ai also gives you the information you reasonably need for data protection assessments and for any assessment of automated decision-making the law requires of you.

### 8. Voice and likeness information

Voice samples, voice models and face models used for an AI likeness are processed only for the person whose likeness they are, with that person's own permission, and are deleted when that permission is withdrawn, as the AI, Voice-Clone and Likeness Rules describe.

### 9. Verification

VIPAgents.ai makes available the information reasonably needed to show compliance with this Addendum: [[AUDIT_RIGHTS_SCOPE]].

### 10. End of the Service

When your subscription ends, you can export Customer Personal Information as the Subscription Agreement describes. After [[POST_TERMINATION_RETENTION_DAYS]] days VIPAgents.ai deletes or de-identifies it, except copies the law requires it to keep, which remain protected by this Addendum.

### 11. Liability

Liability under this Addendum is subject to [[SUPER_CAP]].

### 12. Order of precedence

For Customer Personal Information, this Addendum controls over the Platform Terms of Service and the Subscription Agreement.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-06-01 | §1 two roles: brokerage controller for its consumers; VIPAgents.ai controller for subscribers | `lib/legal/subscription-agreement.ts::resolvePrivacyController` | `data_steward` | Present |
| PL-06-02 | the Addendum is a required box for a business sign-up | `lib/legal/subscription-agreement.ts::planSignupClickwrap` and `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present — draft label |
| PL-06-03 | §4 the subprocessor list is derived from the code's registries | `scripts/legal-packets-guard.ts` | `data_steward` | Present |
| PL-06-04 | §6 incident notice within a stated number of hours | none (manual procedure) | `data_steward` | Missing |
| PL-06-05 | §10 deletion after the end of the Service | none (no post-termination deletion job) | `data_steward` | Missing |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Cal. Civ. Code § 1798.100(d) and § 1798.140(ag) (service provider contract terms); Cal. Code Regs. tit. 11, § 7051.
- Virginia Consumer Data Protection Act, Va. Code § 59.1-579 (processor contracts), and the matching processor provisions of the other state comprehensive privacy laws.
- Packet 4 Part B and the v2026-12-04/11 supplement, read at commit `79b5b19e5`.

## Questions for counsel

1. Is a single Addendum, accepted by clickwrap at sign-up, an adequate written contract for service-provider status under each state law, or does a larger brokerage need a signed copy?
2. Should the subscriber's account and billing information be described as controlled by VIPAgents.ai in this Addendum, or only in the Platform Privacy Notice?
3. §6 and §10 describe commitments the code cannot yet meet automatically (no incident-notification workflow, no post-termination deletion job). Publish with manual procedures, or wait for the jobs?
