# Acceptable Use Policy

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-08-R2 · Document key: `acceptable_use_policy` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is part of the Terms acknowledgment at sign-up. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-07). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 08). Main changes:

- the FCRA clause now names tenant screening and skip-traced contact data;
- the core MLS display and attribution rules are stated, with the MLS's own rules still controlling;
- a repeat-infringer rule is added.

**Consolidates.** Packet 5 (`docs/legal/PACKET-5-ACCEPTABLE-USE-AND-MARKETING-COMPLIANCE.md`) and Part B of `docs/legal/drafts/v2026-12-04/16-DMCA-COPYRIGHT-AND-ACCEPTABLE-USE.md`, cut to the rules a user can read in one pass. Packet 5's detailed marketing-compliance schedule stays the long form.

## In plain English

The things nobody may use the Service to do: break the law, discriminate, deceive, contact people without the consent the law requires, misuse other people's data or likeness, attack the Service, get around its limits or another subscriber's walls, or use property data to decide who gets credit, insurance, a job or a rental.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[ABUSE_CONTACT_EMAIL]]` | Where to report misuse | OPEN — owner (D9) |
| `[[COPYRIGHT_AGENT]]` | Designated agent for copyright notices: name, address, email, as registered | OPEN — owner. The agent must be registered with the U.S. Copyright Office (17 U.S.C. § 512(c)(2)) before this text is approved |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### 1. Who this applies to

Everyone who uses the Service, and anything an AI assistant does on their behalf.

### 2. You may not use the Service to

- break any law or regulation, including real estate license law and the rules of your multiple listing service. For example, you may not show another broker's listing without the attribution your MLS requires, or use MLS data outside the purposes and displays your MLS allows;
- discriminate, or advertise or target in a way that indicates a preference or limitation, because of a characteristic protected by fair housing law;
- make false or misleading claims about a property, a price, a person or yourself, or hide that a communication is an advertisement;
- call, text or email people without the consent and opt-out the law requires, spoof a caller ID or sender, or ignore a request to stop;
- create or use an AI voice or likeness of anyone other than yourself;
- upload photos, video, text or data you do not have the right to use. We end the accounts of repeat infringers in appropriate circumstances;
- collect information from websites or services in breach of their terms, or bypass technical limits on access;
- use property, owner, contact or other enrichment information to decide anyone's eligibility for credit, insurance, employment or a rental (including tenant screening), or for any other purpose the Fair Credit Reporting Act regulates;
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
| PL-08-01 | the whole policy, by exact version | `app/legal/page.tsx` and the Terms box in `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present — status label per clearance memo string B-20 |
| PL-08-02 | §2 contact without consent is blocked | `lib/kernel/compliance/require-contact-consent.ts` | `compliance_officer` | Present |
| PL-08-03 | §4 a registered copyright agent | none | `compliance_officer` | Missing — owner registration |
| PL-08-04 | §2 MLS attribution on another broker's listing | `lib/listings/attribution.ts` | `compliance_officer` | Partial — the generic attribution line is clearance memo string B-43 |

## Sources (read 2026-12-30 for this revision)

- Fair Housing Act, 42 U.S.C. § 3604(c); 24 C.F.R. § 100.75 (read 2026-12-30).
- Telephone Consumer Protection Act, 47 U.S.C. § 227; CAN-SPAM Act, 15 U.S.C. § 7701 et seq.
- Fair Credit Reporting Act, 15 U.S.C. § 1681a(d) (a "consumer report" includes information used for eligibility for credit, insurance, employment or housing) and § 1681b. Not re-read 2026-12-30.
- Digital Millennium Copyright Act, 17 U.S.C. § 512(c)(2) (designated agent) and § 512(i)(1)(A) (repeat-infringer policy). Not re-read 2026-12-30.
- 22 Tex. Admin. Code § 535.155 and 19 NYCRR § 175.25(d)(6) (another broker's listing needs the listing broker's name), read 2026-12-30. The MLS participant rules (the NAR IDX policy) were not re-read (unverified).
- Packet 5 and the draft v2026-12-04/16, read at commit `0c9a09152`.

## Questions for counsel — answered 2026-12-30

1. **Is the Fair Credit Reporting Act clause broad enough, given the enrichment data some providers supply?**
   - **Answer.** Broaden it.
     - Enrichment and skip-trace data can become a "consumer report" if used for an eligibility decision. Tenant screening is the case most likely to arise on a real estate platform.
     - The prohibition must name the use, whatever the data's source.
     - It must say that FCRA-regulated uses are forbidden, not merely discouraged. The Service is not built to be a consumer reporting agency.
   - **Wording.** §2: "property, owner, contact or other enrichment information … (including tenant screening)".
2. **Should the policy list the specific MLS rules, or refer to them generally?**
   - **Answer.** Refer to them generally, with the two rules every MLS shares as examples: attribution for another broker's listing, and use of MLS data only for the permitted displays. MLS rules differ and change. Listing them all would make the policy wrong whenever one changes.
   - **Wording.** §2, first item.
