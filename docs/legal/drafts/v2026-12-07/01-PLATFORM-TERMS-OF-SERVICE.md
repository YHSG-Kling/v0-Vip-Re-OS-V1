> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Platform Terms of Service

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-01 · Document key: `platform_terms` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Outside production (preview and local runs) this text is shown at sign-up and on the public legal page with a visible draft label, and the receipt records that a person acknowledged THIS draft version and its fingerprint. It cannot be treated as the binding version in production: the binding rule (`lib/legal/subscription-agreement.ts::legalDocumentBinding`) admits only a version whose exact text is recorded as approved and active by the owner and counsel, and this text carries the draft banner, which the rule refuses.

**Consolidates.** The master agreement in `docs/legal/PACKET-1-PLATFORM-SUBSCRIPTION-AND-SERVICES-AGREEMENT.md` and the rider `docs/legal/drafts/v2026-12-04/02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md`, cut down to the subscriber-facing terms a person can read before signing up. Packet 1 stays the long-form source counsel redlines; on approval, the approved words of this document and Packet 1 must agree (question 1 below).

## In plain English

These are the general rules for using the software. VIPAgents.ai is the company. The product name is a setting the owner has not chosen yet, so the text says "the Service" and the page shows the current product name beside it. The terms say who may use the Service, that the subscriber owns its data, that the AI works inside limits the subscriber sets and never signs or accepts anything for a person, that the subscriber is the sender of its own messages, and how disputes and changes work. Prices and renewal are in the Subscription Agreement (document 02), not here.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[PLATFORM_LEGAL_ENTITY]]` | The registered legal name of the company that trades as VIPAgents.ai | Owner decision D1 — open |
| `[[PLATFORM_ENTITY_TYPE_AND_STATE]]` | Entity type and state of formation | Owner decision D1 — open |
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[GOVERNING_LAW]]` | State whose law governs | Owner decision D2 — open |
| `[[VENUE]]` | Courts for claims outside arbitration | Owner decision D2 — open |
| `[[DISPUTE_FORUM]]` | Courts or arbitration | Owner decision D2 — open |
| `[[ARBITRATION_PROVIDER]]` | Arbitration body, if arbitration is chosen | Owner decision D2 — open |
| `[[CLASS_WAIVER]]` | Whether claims may be brought only individually | Owner decision D2 — open |
| `[[DISPUTE_INFORMAL_PERIOD_DAYS]]` | Days of informal negotiation before a claim | Owner decision D2 — open |
| `[[LIABILITY_CAP]]` | General cap on liability | Owner decision D3 — open |
| `[[SLA]]` | Service level, if any | Owner decision D4 — default none |
| `[[CROSS_TENANT_AGGREGATE_USE]]` | Whether de-identified, aggregated data across subscribers may be used | Owner decision D10 — default per-subscriber only |
| `[[EXPORT_WINDOW_DAYS]]` | Days after the end of a subscription during which data can be exported | Owner decision D8 — open |
| `[[PLATFORM_NOTICE_ADDRESS]]` | Postal address for legal notices | Owner decision D9 — open |
| `[[PLATFORM_NOTICE_EMAIL]]` | Email address for legal notices | Owner decision D9 — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. Who we are and what these terms cover

VIPAgents.ai ([[PLATFORM_LEGAL_ENTITY]], a [[PLATFORM_ENTITY_TYPE_AND_STATE]]) provides a software platform for real estate brokerages, teams and agents (the "Service"). The Service is offered under the product name shown where you signed up. These Terms apply to everyone who creates an account or uses the Service. They work together with the Subscription Agreement and Automatic Renewal Terms, the Acceptable Use Policy, the AI, Voice-Clone and Likeness Rules, the Calling and Texting Consent Terms, the Fair Housing Statement, the Electronic Records and Signature Consent and, for a business subscriber, the Data Processing Addendum. The Platform Privacy Notice and the Cookie Notice explain how we handle personal information; they are notices, not contracts.

### 2. Who may use the Service

The Service is for business use by real estate professionals and their staff. You must be at least 18 years old. If you accept these Terms for a brokerage, team or other organization, you confirm that you are authorized to bind it. A person who holds an ordinary seat in an organization's account cannot accept the organization's subscription agreement on its behalf; that acceptance is given by the organization's authorized signatory inside the Service.

### 3. Your account

You are responsible for keeping sign-in details private and for the people you invite. Each subscriber's records are kept separate from every other subscriber's. Inside a subscriber's account, the subscriber decides who may see which records, and the Service enforces those roles.

### 4. Your data

Your contacts, leads, documents and content remain yours. We process them only to provide the Service to you, as the Data Processing Addendum describes, and we do not use them to train general-purpose models. Use of de-identified, aggregated data across subscribers: [[CROSS_TENANT_AGGREGATE_USE]]. You may export your records while you subscribe and for [[EXPORT_WINDOW_DAYS]] days after your subscription ends.

### 5. AI features and automation

The Service includes AI assistants that can draft, organize and carry out tasks. They act only within the authority you set, and anything consequential waits for a person to approve it. An AI assistant never signs, accepts or agrees to any contract, consent or legal document for a person, and it never spends money beyond the limits you set. The Service keeps a record of each consequential action: who or what started it, why, which rule allowed it, what it cost and what happened. AI output can be wrong. You remain the licensed professional, and you review what the Service drafts before it reaches a person where these Terms or the AI, Voice-Clone and Likeness Rules require it.

### 6. Messages you send

When you use the Service to email, text or call people, you are the sender. You are responsible for having the consent the law requires, for honoring opt-outs and for following the Calling and Texting Consent Terms, the Fair Housing Statement and the advertising rules of your state and your multiple listing service. The Service blocks some messages it can tell are not permitted, but its checks do not replace your own obligations.

### 7. Third-party services

Some features connect to services run by other companies, such as payment, messaging, data and video providers. Their terms also apply to your use of them. We are not responsible for a third-party service's availability or for content it supplies.

### 8. Acceptable use

You agree to follow the Acceptable Use Policy. We may remove content or suspend a feature that breaks it.

### 9. Our property

The Service, its software, design and content belong to us or our licensors and are protected by copyright and other laws. The copyright and licensing notice on our legal page applies. Your subscription gives you a limited, non-exclusive, non-transferable right to use the Service for your business while you subscribe. If you send us suggestions, we may use them without obligation to you.

### 10. Availability and support

We use commercially reasonable efforts to keep the Service available and to fix problems. Service level: [[SLA]]. We may change features; we will not remove a core feature you are paying for during a paid period without telling you in advance.

### 11. Suspension and ending

We may suspend access if a payment is overdue as the Subscription Agreement describes, if your use breaks these Terms or the law, or if it threatens the security of the Service or other subscribers. Suspension never switches off consumer protections: opt-out requests and privacy requests are still honored. You may end your subscription as the Subscription Agreement describes.

### 12. Disclaimers

Home value estimates, net sheets and closing-cost figures in the Service are estimates, not appraisals, Loan Estimates or Closing Disclosures (see the Property Estimate, Net Sheet and Home Value Disclaimers). The Service does not give legal, tax or lending advice. To the extent the law allows, the Service is provided "as is" and "as available", without implied warranties.

### 13. Limits on liability

To the extent the law allows, neither party is liable for indirect, special or consequential damages, and each party's total liability is limited to [[LIABILITY_CAP]]. These limits do not apply where the law does not allow them.

### 14. Responsibility for claims

You will defend us against claims arising from your content, your messages and your breach of these Terms. We will defend you against claims that the Service itself infringes someone else's intellectual property.

### 15. Disputes

These Terms are governed by the law of [[GOVERNING_LAW]]. Before starting a claim, each party will try to resolve the dispute informally for [[DISPUTE_INFORMAL_PERIOD_DAYS]] days. Claims are decided by [[DISPUTE_FORUM]] in [[VENUE]], administered by [[ARBITRATION_PROVIDER]] if arbitration applies. Individual or class claims: [[CLASS_WAIVER]].

### 16. Changes to these Terms

Each version of these Terms has a version label and a fingerprint (a SHA-256 hash of its text), both shown on our legal page. When we make a material change, we will tell you before it takes effect and ask you to accept the new version; it does not bind you until you do. The version you accepted, and the fingerprint of its text, stay on record.

### 17. Notices

We send notices electronically, as the Electronic Records and Signature Consent describes. Legal notices to us go to [[PLATFORM_NOTICE_ADDRESS]] or [[PLATFORM_NOTICE_EMAIL]].

### 18. General

If documents conflict, this order applies: an order form or quote you signed, the Subscription Agreement, the Data Processing Addendum (for personal information), these Terms, then the policies they name. You may not transfer your account without our consent. Neither party is responsible for delays caused by events beyond its reasonable control. If a provision is unenforceable, the rest remains in effect. These documents are the entire agreement about the Service.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-01-01 | §1–§18 the whole text, by exact version | `app/legal/page.tsx` (document view) and `app/get-started/trial-funnel-form.tsx` (link beside the Terms box) | `compliance_officer` | Present — draft label; not binding |
| PL-01-02 | §2 a seat user cannot bind the organization | `lib/legal/subscription-agreement.ts::assessSignatoryAuthority` | `compliance_officer` | Present |
| PL-01-03 | §5 an AI assistant never accepts or signs for a person | `lib/legal/subscription-agreement.ts::clickwrapRefusal` (only a person's own browser submission is accepted) | `compliance_officer` | Present |
| PL-01-04 | §16 version, fingerprint and re-acceptance | `app/actions/public/tos-acceptance.ts::checkCurrentUserTosStatusAction` and `app/components/layout/tos-reacceptance-banner.tsx` | `compliance_officer` | Present — documents are prompted only where binding in production |
| PL-01-05 | §11 consumer protections continue during suspension | `docs/legal/drafts/v2026-12-04/02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md` (R8) | `compliance_officer` | Not verified |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Electronic Signatures in Global and National Commerce Act, 15 U.S.C. § 7001 (formation of contracts electronically).
- Uniform Electronic Transactions Act as adopted by the states.
- Copyright Act, 17 U.S.C. § 101 et seq.
- The existing long-form draft, Packet 1, and the rider v2026-12-04/02, read at commit `79b5b19e5`.

## Questions for counsel

1. Packet 1 is the long-form agreement; this document is the short form a person reads at sign-up. Should the approved set be this short form with Packet 1 incorporated by reference, or should Packet 1 be retired in favor of documents 01, 02 and 06?
2. Is a clickwrap with separate required boxes (terms, subscription, privacy, data processing) sufficient assent for a business subscriber in every state where subscribers are licensed?
3. §15: arbitration and a class waiver for business subscribers — recommended, and with which carve-outs?
4. §13: the cap amount, and whether data-protection obligations carry the separate, higher cap the Data Processing Addendum proposes (document 06).
