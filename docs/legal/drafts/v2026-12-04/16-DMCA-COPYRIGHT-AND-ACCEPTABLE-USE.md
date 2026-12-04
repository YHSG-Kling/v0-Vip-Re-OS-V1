> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Copyright Notice-and-Takedown (DMCA) Policy and Acceptable Use Additions

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-16 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not published.

**Relationship to existing text (extend the survivor).** The acceptable use policy is Packet 5 (`docs/legal/PACKET-5-ACCEPTABLE-USE-AND-MARKETING-COMPLIANCE.md`); Part B below adds rules to it and is merged into it on approval. The platform's existing copyright and licensing notice is shown at `/legal` (`app/legal/page.tsx`, text from `lib/branding/platform-rights-notice.ts::platformRightsNotice`) and stays the one copyright notice; Part A is the takedown procedure that notice lacks and is linked from it on approval.

## In plain English

- If you think something on a site we host copies your work without permission, send us a notice with the details the law asks for, and we will take it down while it is sorted out.
- If your content was taken down by mistake, you can send a counter-notice.
- We close the accounts of people who infringe again and again.
- Listing photos belong to whoever took them or licensed them; agents may only use photos they have the right to use.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[PLATFORM_LEGAL_ENTITY]]` | The platform operator. | OPEN |
| `[[DMCA_AGENT_NAME]]` | The designated agent registered with the U.S. Copyright Office. | OPEN — registration required |
| `[[DMCA_AGENT_ADDRESS]]` | The agent's postal address. | OPEN |
| `[[DMCA_AGENT_EMAIL]]` | The agent's email address. | OPEN |
| `[[DMCA_AGENT_PHONE]]` | The agent's phone number (for the registration; never required of a complainant). | OPEN |
| `[[DMCA_REGISTRATION_NUMBER]]` | The Copyright Office designation number. | OPEN |
| `[[REPEAT_INFRINGER_THRESHOLD]]` | The number of upheld notices that ends an account's access. | OPEN |

## Part A — Notice-and-takedown policy

A.1 **Where to send.** `[[PLATFORM_LEGAL_ENTITY]]` has designated an agent to receive notices of claimed infringement: `[[DMCA_AGENT_NAME]]`, `[[DMCA_AGENT_ADDRESS]]`, `[[DMCA_AGENT_EMAIL]]` (designation `[[DMCA_REGISTRATION_NUMBER]]`).

A.2 **What a notice must include.** (1) Your physical or electronic signature; (2) identification of the copyrighted work; (3) identification of the material you say infringes, with enough detail (such as the page address) for us to find it; (4) your contact details; (5) a statement that you believe in good faith the use is not authorized by the owner, its agent or the law; and (6) a statement, under penalty of perjury, that the notice is accurate and that you are the owner or authorized to act for the owner.

A.3 **What we do.** We remove or disable access to the material promptly, tell the subscriber or user who posted it, and give them a copy of the notice.

A.4 **Counter-notice.** A user who believes the material was removed by mistake or misidentification may send our agent a counter-notice with: their signature; identification of the material and where it appeared; a statement under penalty of perjury that they believe in good faith it was removed by mistake or misidentification; their name, address and phone number; and consent to the jurisdiction of the federal court for their address (or, outside the United States, any district where we may be found) and to accept service from the person who sent the notice. We forward it to the complainant and restore the material in 10 to 14 business days unless the complainant tells us it has filed a court action.

A.5 **Repeat infringers.** We end the access of an account holder whose content is the subject of `[[REPEAT_INFRINGER_THRESHOLD]]` upheld notices, in appropriate circumstances.

A.6 **Misrepresentation.** A person who knowingly misrepresents that material infringes, or that it was removed by mistake, may be liable for damages.

## Part B — Acceptable use additions (merge into Packet 5)

Subscribers and their users must not use the Service to:

B.1 **Use listing content without rights.** Post listing photos, virtual tours, floor plans or descriptions they do not have the right to use, including another brokerage's listing media, or remove a photographer's or listing service's notice.

B.2 **Copy listing-service data beyond its rules.** Scrape, bulk-export or redistribute listing-service data beyond what the subscriber's listing-service agreements allow.

B.3 **Clone anyone else.** Create or try to create a voice clone, digital avatar or likeness of anyone other than themselves, or make content that suggests a real person said or endorsed something they did not.

B.4 **Deceive about AI.** Present an automated assistant as a human when someone sincerely asks, or advertise that AI produces guaranteed results.

B.5 **Fake reviews and testimonials.** Write, buy or post reviews or testimonials that are fake, that misrepresent who wrote them, or that come from the subscriber's own staff without saying so; or suppress honest negative reviews.

B.6 **Screen tenants or decide credit.** Use the Service's data, scores or estimates to decide anyone's eligibility for credit, insurance, employment or a rental — the Service is not a consumer reporting product.

B.7 **Defeat consent or opt-outs.** Upload contact lists the subscriber has no consent to message, re-add a person who opted out, or route messages around the Service's consent and suppression checks.

B.8 **Discriminate.** Create content, targeting or workflows that discriminate or steer on any protected characteristic (draft 09).

B.9 **Recruit with consumer data.** Use consumer contacts or leads for recruiting, or recruits' information for consumer marketing.

B.10 **Pay for referrals through the Service.** Arrange through the Service any payment or thing of value for referrals of settlement-service business (draft 02, R5.2).

## Code this draft describes

- `lib/branding/platform-rights-notice.ts::platformRightsNotice` — the existing copyright notice at `/legal`.
- `lib/did/contract.ts::DELEGATED_PVC_REFUSAL` — the product's refusal to clone another person's voice (B.3).
- `lib/kernel/compliance/check-suppression.ts::checkSuppression` — the opt-out check B.7 forbids routing around.

## Sources (retrieved 2026-12-04)

- Digital Millennium Copyright Act, 17 U.S.C. §512(c)(2)–(3), (g) and (i), and the Copyright Office's designated-agent directory rules (37 CFR 201.38) — not re-fetched.
- FTC rule on the use of consumer reviews and testimonials, 16 CFR Part 465 — not re-fetched.
- Fair Credit Reporting Act, 15 U.S.C. §1681 et seq. (B.6) — not re-fetched.

## Questions for counsel

1. Should the platform register as a service provider for subscriber sites it hosts under subscribers' own domains, and is one designation enough for all of them?
2. What `[[REPEAT_INFRINGER_THRESHOLD]]` is appropriate, and should a brokerage account be ended for one agent's repeated infringement?
3. Is B.6 enough to keep the platform outside consumer-reporting obligations, given the home value and lead scores it computes?
