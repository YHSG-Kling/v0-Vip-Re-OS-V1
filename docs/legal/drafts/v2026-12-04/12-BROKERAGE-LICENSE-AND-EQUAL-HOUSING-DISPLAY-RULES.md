> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Brokerage License and Equal Housing Display Rules (what every advertising surface must show)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-12 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. These are rules for the product, not consumer-facing text, except the short lines in §3.

**Relationship to existing code.** The product already holds parts of these rules in three places: the brand check for listing media (`lib/kernel/brand-compliance.ts::checkBrandCompliance`), the social-post disclosures (`lib/social/assemble-disclosures.ts::assembleSocialDisclosures`) and the short disclosure in the brand context (`lib/branding/resolve-brand-context.ts`). This draft is the single statement of the rule those three implement; it adds no fourth implementation. On approval, any rule here that none of them holds is assigned to the owning lane in the clause map (draft 01).

## In plain English

- Every ad, post, email, video and listing page must say which licensed brokerage it comes from.
- Where a state requires it, the license number appears too.
- A team's name never appears without the brokerage's name.
- Every ad carries the Equal Housing Opportunity logo or words.
- A brokerage with several offices shows each office's own license details on that office's ads.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The brokerage name exactly as licensed. | PER-SUBSCRIBER |
| `[[BROKERAGE_LICENSE_NUMBER]]` | The brokerage license number. | PER-SUBSCRIBER |
| `[[LICENSING_STATE]]` | The licensing state. | PER-SUBSCRIBER |
| `[[OFFICE_NAME]]` | An office's name (multi-location). | PER-OFFICE |
| `[[OFFICE_ADDRESS]]` | An office's address. | PER-OFFICE |
| `[[OFFICE_LICENSE_NUMBER]]` | An office's branch license number, where its state issues one. | PER-OFFICE |
| `[[AGENT_NAME]]` | The agent's name as licensed. | PER-AGENT |
| `[[AGENT_LICENSE_NUMBER]]` | The agent's license number, where required. | PER-AGENT |
| `[[TEAM_NAME]]` | A team's name. | PER-TEAM |
| `[[STATE_DISPLAY_RULES]]` | The per-state table of what each state requires (brokerage name size, license numbers, team-name rules, required website links). | OPEN — counsel fills per state |

## 1. Rules

L1 **Brokerage identification on every advertisement.** Every advertising surface the product produces (listing page, property website, social post, paid ad, email, printed piece, video, avatar video, open-house sign-in screen, recruiting page) shows `[[BROKERAGE_LEGAL_NAME]]`. Where `[[STATE_DISPLAY_RULES]]` requires it, it also shows `[[BROKERAGE_LICENSE_NUMBER]]` and the office address.

L2 **Agent identification.** Where an agent is named, the name is as licensed (`[[AGENT_NAME]]`), and `[[AGENT_LICENSE_NUMBER]]` is shown where the state requires it.

L3 **Teams.** `[[TEAM_NAME]]` never appears alone. It appears with `[[BROKERAGE_LEGAL_NAME]]` at the size and position `[[STATE_DISPLAY_RULES]]` requires, and a team name may not suggest that the team is itself a brokerage.

L4 **Multi-location.** An office's advertising shows `[[OFFICE_NAME]]`, `[[OFFICE_ADDRESS]]` and, where issued, `[[OFFICE_LICENSE_NUMBER]]`.

L5 **Equal Housing Opportunity.** Every advertising surface carries the Equal Housing Opportunity logo or the words "Equal Housing Opportunity", legible at the size shown. Listing media is checked for the mark (`lib/kernel/brand-compliance.ts::checkBrandCompliance`). The public fair housing statement is draft 09.

L6 **Listing-service attribution.** Listings displayed from a listing service carry the listing brokerage's name and the service's required attribution (`app/components/listings/ListingAttribution.tsx`).

L7 **Required website links.** Where a state requires links on a licensee's website (for example, consumer notices on the home page), they appear in the footer of every page of the subscriber's site, as `[[STATE_DISPLAY_RULES]]` lists.

L8 **No publication without the data.** The product refuses to publish an advertising surface for a subscriber, team or office whose required license data is missing, and says in plain English which field to complete (onboarding collects it — draft 02, R1.5).

L9 **Spelling.** The displayed word is always "License", in American spelling; the British spelling is never used.

## 2. Where each rule is held today

| Rule | Held by | Gap |
|---|---|---|
| L1 on listing media | `lib/kernel/brand-compliance.ts::checkBrandCompliance` | — |
| L1 on social posts | `lib/social/assemble-disclosures.ts::assembleSocialDisclosures` | — |
| L1 and L5 on email | `lib/kernel/communications/assemble-email.ts::assembleEmail` | Shows "Equal Housing Opportunity" but no brokerage license line (draft 08) |
| L3 team names | none found | Assign to the owning lane |
| L4 offices | none found | Assign to the owning lane |
| L7 website links | none found | Assign to the owning lane |
| L8 refusal | partial (listing media only) | Extend to every surface |

## 3. Short display lines (proposed text)

- Standard: "`[[BROKERAGE_LEGAL_NAME]]` · Licensed real estate brokerage in `[[LICENSING_STATE]]` · License `[[BROKERAGE_LICENSE_NUMBER]]` · Equal Housing Opportunity"
- Team: "`[[TEAM_NAME]]` of `[[BROKERAGE_LEGAL_NAME]]` · License `[[BROKERAGE_LICENSE_NUMBER]]` · Equal Housing Opportunity"
- Office: "`[[BROKERAGE_LEGAL_NAME]]` — `[[OFFICE_NAME]]`, `[[OFFICE_ADDRESS]]` · License `[[OFFICE_LICENSE_NUMBER]]` · Equal Housing Opportunity"

## Code this draft describes

- `lib/kernel/brand-compliance.ts::checkBrandCompliance`
- `lib/social/assemble-disclosures.ts::assembleSocialDisclosures`
- `lib/kernel/communications/assemble-email.ts::assembleEmail`
- `app/components/listings/ListingAttribution.tsx`

## Sources (retrieved 2026-12-04)

- State real estate commission advertising rules (brokerage-name, license-number and team-name requirements, and required website notices such as those some states require on a licensee's home page) — vary by state; not re-fetched in this lane. `[[STATE_DISPLAY_RULES]]` is for counsel to fill.
- HUD's equal housing opportunity logo and statement practice under the Fair Housing Act — not re-fetched.

## Questions for counsel

1. Which states served require license numbers in all advertising, which in some media only, and which never?
2. What are the team-name rules (size, placement, prohibited words such as "realty" or "group") in each state served?
3. Is the Equal Housing Opportunity mark required on recruiting pages, which advertise affiliation rather than housing?
4. Which states require specific links or notices on every page of a licensee's website?
