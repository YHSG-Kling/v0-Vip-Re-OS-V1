> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Fair Housing Statement

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-10 · Document key: `fair_housing_statement` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Part of the Terms acknowledgment at sign-up. No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** `docs/legal/drafts/v2026-12-04/09-FAIR-HOUSING-AND-ADVERTISING-STATEMENT.md` (the subscriber-site statement and the advertising rules) and the display rules in `docs/legal/drafts/v2026-12-04/12-BROKERAGE-LICENSE-AND-EQUAL-HOUSING-DISPLAY-RULES.md`.

## In plain English

VIPAgents.ai and every subscriber commit to fair housing. The AI writes with fair housing rules in its instructions, not only checked afterwards; ads are not targeted by protected characteristics; and anyone can report a concern.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[STATE_PROTECTED_CLASSES]]` | Additional protected characteristics under state and local law in the footprint | Counsel supplies |
| `[[FAIR_HOUSING_CONTACT_EMAIL]]` | Where to report a concern to VIPAgents.ai | Owner decision — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. Our commitment

VIPAgents.ai supports equal housing opportunity. The Service must not be used to discriminate in the sale, rental or financing of housing, or in advertising or services connected with it, because of race, color, religion, sex (including sexual orientation and gender identity), disability, familial status or national origin, or any characteristic protected by state or local law, including [[STATE_PROTECTED_CLASSES]].

### 2. What every subscriber agrees to

You will follow the Fair Housing Act and the fair housing laws of your state and city in everything you do with the Service: listings, advertising, messages, showings and how you respond to people. You will not ask the Service to describe, target or exclude people by a protected characteristic, or to steer anyone toward or away from a home or a neighborhood.

### 3. How the Service is built for it

AI assistants are instructed to follow fair housing rules when they write, not only checked afterwards. Advertising tools do not offer targeting by protected characteristics. Content that may raise a fair housing concern is flagged for a person to review before it is used; a clear concern is held until a person decides.

### 4. Equal housing opportunity

Subscribers display the Equal Housing Opportunity statement or logo, and their license information, where the law or their multiple listing service requires.

### 5. Reporting a concern

Report a concern about the Service to [[FAIR_HOUSING_CONTACT_EMAIL]]. Anyone who believes they have experienced housing discrimination may also contact the U.S. Department of Housing and Urban Development at 1-800-669-9777 or their state fair housing agency.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-10-01 | the statement, by exact version | `app/legal/page.tsx` and the Terms box in `app/get-started/trial-funnel-form.tsx` | `compliance_officer` | Present — draft label |
| PL-10-02 | §3 fair housing in the writing instructions, with escalation of a hard flag | `docs/legal/drafts/v2026-12-04/09-FAIR-HOUSING-AND-ADVERTISING-STATEMENT.md` (code references there) | `compliance_officer` | Not verified |
| PL-10-03 | §4 Equal Housing Opportunity and license display | `docs/legal/drafts/v2026-12-04/12-BROKERAGE-LICENSE-AND-EQUAL-HOUSING-DISPLAY-RULES.md` | `compliance_officer` | Partial |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Fair Housing Act, 42 U.S.C. §§ 3601–3619; 24 C.F.R. Part 100, including § 100.75 (discriminatory advertisements); 24 C.F.R. Part 110 (Equal Housing Opportunity poster and logo).
- U.S. Department of Housing and Urban Development housing discrimination hotline, 1-800-669-9777 (counsel confirms it is current).
- The drafts v2026-12-04/09 and v2026-12-04/12, read at commit `79b5b19e5`.

## Questions for counsel

1. Should §1 list sexual orientation and gender identity under "sex" federally, given the agency's changing interpretation, or only through state law?
2. Should the statement reference agency guidance on AI and algorithmic advertising, some of which has been withdrawn?
