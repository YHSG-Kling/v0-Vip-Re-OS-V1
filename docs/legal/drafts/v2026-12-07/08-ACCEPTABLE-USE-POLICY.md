> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Acceptable Use Policy

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-08 · Document key: `acceptable_use_policy` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Part of the Terms acknowledgment at sign-up. No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** Packet 5 (`docs/legal/PACKET-5-ACCEPTABLE-USE-AND-MARKETING-COMPLIANCE.md`) and Part B of `docs/legal/drafts/v2026-12-04/16-DMCA-COPYRIGHT-AND-ACCEPTABLE-USE.md`, cut to the rules a user can read in one pass. Packet 5's detailed marketing-compliance schedule stays the long form.

## In plain English

The things nobody may use the Service to do: break the law, discriminate, deceive, contact people without the consent the law requires, misuse other people's data or likeness, attack the Service, get around its limits or another subscriber's walls, or use property data to decide who gets credit, insurance, a job or a rental.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[ABUSE_CONTACT_EMAIL]]` | Where to report misuse | Owner decision D9 — open |
| `[[COPYRIGHT_AGENT]]` | Designated agent for copyright notices | Owner decision — open (registration with the Copyright Office required) |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. Who this applies to

Everyone who uses the Service, and anything an AI assistant does on their behalf.

### 2. You may not use the Service to

- break any law or regulation, including real estate license law and the rules of your multiple listing service;
- discriminate, or advertise or target in a way that indicates a preference or limitation, because of a characteristic protected by fair housing law;
- make false or misleading claims about a property, a price, a person or yourself, or hide that a communication is an advertisement;
- call, text or email people without the consent and opt-out the law requires, spoof a caller ID or sender, or ignore a request to stop;
- create or use an AI voice or likeness of anyone other than yourself;
- upload photos, video, text or data you do not have the right to use;
- collect information from websites or services in breach of their terms, or bypass technical limits on access;
- use property, owner or contact information to decide anyone's eligibility for credit, insurance, employment or a rental, or for any purpose the Fair Credit Reporting Act regulates;
- access another subscriber's records, or try to get around the separation between subscribers, roles or offices;
- probe, scan or test the Service's security without our written permission, or introduce malicious code;
- resell, sublicense or share access to the Service, or use it to build a competing product;
- harass, threaten or abuse anyone, including our staff and assistants.

### 3. What we may do

We may remove content, block a message, suspend a feature or an account, or report unlawful activity to the authorities, where use breaks this policy. Where we can, we tell you first and give you a chance to fix it.

### 4. Reporting

Report misuse to [[ABUSE_CONTACT_EMAIL]]. Copyright notices go to our designated agent, [[COPYRIGHT_AGENT]], and are handled under our notice-and-takedown policy.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-08-01 | the whole policy, by exact version | `app/legal/page.tsx` and the Terms box in `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present — draft label |
| PL-08-02 | §2 contact without consent is blocked | `lib/kernel/compliance/require-contact-consent.ts` | `compliance_officer` | Present |
| PL-08-03 | §4 a registered copyright agent | none | `compliance_officer` | Missing |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Fair Housing Act, 42 U.S.C. § 3604(c); 24 C.F.R. § 100.75.
- Telephone Consumer Protection Act, 47 U.S.C. § 227; CAN-SPAM Act, 15 U.S.C. § 7701 et seq.
- Fair Credit Reporting Act, 15 U.S.C. § 1681 et seq.
- Digital Millennium Copyright Act, 17 U.S.C. § 512.
- Packet 5 and the draft v2026-12-04/16, read at commit `79b5b19e5`.

## Questions for counsel

1. Is the Fair Credit Reporting Act clause broad enough given the enrichment data some providers supply?
2. Should the policy list the specific multiple listing service rules (display, attribution, data use) or refer to them generally?
