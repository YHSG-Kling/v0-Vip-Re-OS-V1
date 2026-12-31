> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Platform legal agreements — draft packet index

Version: 0.2.0-draft (2026-12-04) · Document ID: VIP-LEGAL-INDEX · Wave 151, lane 151A2; drafts folder added in wave 159, lane 159L

These files are the complete first drafts of the platform's customer-facing legal agreements and the schedules that hang off them. They were written from the code as it stands at commit `b2c93720` (wave 150 closed), so every statement about what the system does, holds, gates or records is a statement about an implementation that exists, cited to the file that implements it. Where the law or the business has not yet decided something, the text carries a marked variable such as `[[GOVERNING_LAW]]` rather than a guess.

None of these documents has been reviewed by counsel. None is approved for publication. Publishing any of them as enforceable customer terms before the owner and qualified legal counsel have signed off is prohibited by the review procedure in `docs/operations/LEGAL-REVIEW-PACKET.md`, and the proof `scripts/legal-packets-guard.ts` (`npm run test:legal-packets`) fails the build if the DRAFT banner is removed from any file in this folder.

## The six packets

| # | File | What it is | Depends on |
|---|---|---|---|
| 1 | `PACKET-1-PLATFORM-SUBSCRIPTION-AND-SERVICES-AGREEMENT.md` | The master subscription and services agreement between the platform entity and a subscribing brokerage, team or solo agent. | Packets 2–6 are schedules to it (order of precedence in Packet 1 §24). |
| 2 | `PACKET-2-AUTONOMOUS-AI-OPERATIONS-AND-AUTHORITY-SCHEDULE.md` | What the AI managers may do unattended, what needs a human, and the code gate that enforces each line. | Packet 1 §7 (responsibilities) and §8 (human approval). |
| 3 | `PACKET-3-ACQUISITION-ENRICHMENT-DATA-RIGHTS-AND-INTEGRATION-SCHEDULE.md` | Lead acquisition and enrichment as an included subscription capability: territories, who owns and pays for each provider, scraping rules, freshness, dedup, suppression, data-subject requests. | Packet 1 §9 (data), Packet 4 (privacy), Packet 6 (tenant-owned providers). |
| 4 | `PACKET-4-PRIVACY-NOTICE-DPA-AND-SUBPROCESSORS.md` | The public privacy notice, the data processing addendum / service-provider terms, the subprocessor list (by name, from the code's own registries), AI processing, retention and deletion, incident handling, export. | Packet 1 §9, §12, §13. |
| 5 | `PACKET-5-ACCEPTABLE-USE-AND-MARKETING-COMPLIANCE.md` | What a subscriber and its users may and may not do with sources, outreach channels, housing advertising, content, listing photos and provider accounts. | Packet 1 §6, §11. |
| 6 | `PACKET-6-TENANT-OWNED-PROVIDER-CONNECTION-SCHEDULE.md` | The reusable schedule a subscriber completes when it connects its own provider account, with per-provider variations only where the provider's terms or the code require one. | Packet 3 §5, Packet 4 §8. |

## Wave 159 drafts (`drafts/v2026-12-04/`) — HELD for licensed counsel

A second set of drafts fills what the six packets leave out: consumer-facing terms and notices, messaging and email disclosures, AI and likeness consents, display rules, estimate labels, the wire fraud warning, the recruiting notice, copyright takedown and agency and e-sign text. Every file carries "DRAFT — NOT IN FORCE — requires review by licensed counsel" on line 1 and the banner above on line 3, and a `Version:` line (`v2026-12-04-draft`). None is in force; none is read by any code; LEGAL/LICENSING READY remains NOT MET. Each draft names the existing packet or code it extends, so on approval it merges into that survivor rather than standing beside it. The proof is `scripts/wave159-l-guard.ts`.

| ID | File | What it is |
|---|---|---|
| W159-00 | `drafts/v2026-12-04/00-README-INDEX-AND-STATUS.md` | Index, inventory of the legal text the product shows today, gaps by audience, status |
| W159-01 | `drafts/v2026-12-04/01-CLAUSE-MAP.md` | Each clause → product surface → owning manager → whether it exists today |
| W159-02 | `drafts/v2026-12-04/02-TERMS-OF-SERVICE-PLATFORM-TENANT-RIDER.md` | Rider to Packet 1 |
| W159-03 | `drafts/v2026-12-04/03-CONSUMER-TERMS-OF-USE.md` | Consumer terms of use |
| W159-04 | `drafts/v2026-12-04/04-PRIVACY-NOTICE.md` | Consumer and platform privacy notice (supersedes Packet 4 Part A on approval) |
| W159-05 | `drafts/v2026-12-04/05-COOKIE-NOTICE-AND-PREFERENCES.md` | Cookie notice and preferences |
| W159-06 | `drafts/v2026-12-04/06-AI-AND-AUTOMATION-DISCLOSURE.md` | AI and automation disclosure; likeness and voice consent |
| W159-07 | `drafts/v2026-12-04/07-MESSAGING-CONSENT-SMS-AND-VOICE.md` | Text and call consent, AI voice |
| W159-08 | `drafts/v2026-12-04/08-EMAIL-MARKETING-DISCLOSURES-AND-FOOTERS.md` | Email classification and footers |
| W159-09 | `drafts/v2026-12-04/09-FAIR-HOUSING-AND-ADVERTISING-STATEMENT.md` | Fair housing and advertising statement |
| W159-10 | `drafts/v2026-12-04/10-ACCESSIBILITY-STATEMENT.md` | Accessibility statement |
| W159-11 | `drafts/v2026-12-04/11-DATA-PROCESSING-ADDENDUM-SUPPLEMENT.md` | Supplement to Packet 4 Part B |
| W159-12 | `drafts/v2026-12-04/12-BROKERAGE-LICENSE-AND-EQUAL-HOUSING-DISPLAY-RULES.md` | Brokerage license and Equal Housing display rules |
| W159-13 | `drafts/v2026-12-04/13-WIRE-FRAUD-WARNING.md` | Wire fraud warning |
| W159-14 | `drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md` | Estimate, home value and closing-cost labels |
| W159-15 | `drafts/v2026-12-04/15-RECRUITING-PRIVACY-NOTICE.md` | Recruiting privacy notice |
| W159-16 | `drafts/v2026-12-04/16-DMCA-COPYRIGHT-AND-ACCEPTABLE-USE.md` | Copyright takedown and acceptable use additions |
| W159-17 | `drafts/v2026-12-04/17-AGENCY-RELATIONSHIP-AND-E-SIGN-DELEGATION.md` | Relationship status and e-sign delegation |

## Counsel review packet (`drafts/v2026-12-29/`) — HELD for licensed counsel

`drafts/v2026-12-29/00-COUNSEL-REVIEW-PACKET.md` — points, corrections still owed to the 2026-12-07 drafts, and questions.
Rebuilt in part on 2026-12-30; it changes no served text. Revised drafts beside it: `drafts/v2026-12-29/02-SUBSCRIPTION-AGREEMENT-AND-AUTO-RENEWAL-TERMS.md`, `drafts/v2026-12-29/03-PLATFORM-PRIVACY-NOTICE.md`, `drafts/v2026-12-29/05-COOKIE-NOTICE.md`, `drafts/v2026-12-29/07-AI-VOICE-CLONE-AND-LIKENESS-RULES.md`, `drafts/v2026-12-29/09-CALLING-AND-TEXTING-CONSENT-TERMS.md`. Drafts 01, 04, 06, 08, 10 and 11 were not rebuilt.

## Subscriber legal document set, wording cleared (`drafts/v2026-12-30/`) — the set the product serves; HELD for the owner's approval record

The same twelve documents, revised to final wording on 2026-12-30 under the owner's ruling to clear the counsel wording. Each Document ID ends `-R2`, and the `Version:` line is `v2026-12-30`, except where a later revision within the set is marked: documents 02, 03, 07, 09 and 10 are `-R3`, `v2026-12-31` (03, 07, 09: the owner's ruling that there is no toll-free line; 02: the annual reminder when the first notice is late or its window is missed; 10: who can appear in an ad, as the Service enforces it). The documents carry no draft banner: line 1 of the index records the clearance, and states that nothing binds anyone until the owner records an approval of the exact words (index §4 step 5). Release gate G159-R3 stays NOT MET until that record exists. `scripts/generate-platform-legal-texts.ts` serves this folder, and every earlier version stays in its published record, so earlier receipts still read. `drafts/v2026-12-30/SUBMITTED-TEXT-SHA256.tsv` records the fingerprint of each file.

| ID | File | What it is |
|---|---|---|
| SUB-00 | `drafts/v2026-12-30/00-INDEX-PUBLICATION-STATUS-AND-FLIP-PROCEDURE.md` | Index, publication status, how the words reach the product, the procedure the owner follows to approve, owner decisions |
| CLR-00 | `drafts/v2026-12-30/00-CLEARANCE-MEMO.md` | Clearance memo: every counsel question answered with its authority and wording, the product strings with their code locations, the blanks only the owner can fill, the ranked residual risk, and the spouse-joinder answer for Pilot A |
| SUB-01 | `drafts/v2026-12-30/01-PLATFORM-TERMS-OF-SERVICE.md` | Platform terms of service |
| SUB-02 | `drafts/v2026-12-30/02-SUBSCRIPTION-AGREEMENT-AND-AUTO-RENEWAL-TERMS.md` | Subscription agreement with automatic-renewal and cancellation terms |
| SUB-03 | `drafts/v2026-12-30/03-PLATFORM-PRIVACY-NOTICE.md` | Privacy notice for subscribers and their users (VIPAgents.ai responsible) |
| SUB-04 | `drafts/v2026-12-30/04-CONSUMER-PRIVACY-NOTICE-TEMPLATE.md` | Consumer privacy notice template a brokerage adopts (the brokerage responsible) |
| SUB-05 | `drafts/v2026-12-30/05-COOKIE-NOTICE.md` | Cookie notice, including browser privacy signals |
| SUB-06 | `drafts/v2026-12-30/06-DATA-PROCESSING-ADDENDUM.md` | Data processing addendum (the brokerage controls its clients' data; VIPAgents.ai processes it) |
| SUB-07 | `drafts/v2026-12-30/07-AI-VOICE-CLONE-AND-LIKENESS-RULES.md` | AI, voice-clone and likeness rules |
| SUB-08 | `drafts/v2026-12-30/08-ACCEPTABLE-USE-POLICY.md` | Acceptable use policy |
| SUB-09 | `drafts/v2026-12-30/09-CALLING-AND-TEXTING-CONSENT-TERMS.md` | Calling and texting consent terms, including artificial and AI voice |
| SUB-10 | `drafts/v2026-12-30/10-FAIR-HOUSING-STATEMENT.md` | Fair housing statement |
| SUB-11 | `drafts/v2026-12-30/11-PROPERTY-ESTIMATE-NET-SHEET-AND-AVM-DISCLAIMERS.md` | Property estimate, net sheet and automated valuation labels |
| SUB-12 | `drafts/v2026-12-30/12-ELECTRONIC-RECORDS-AND-SIGNATURE-CONSENT.md` | Electronic records and signature consent |

## Subscriber legal document set (`drafts/v2026-12-07/`) — HELD for licensed counsel

Superseded as the served set by `drafts/v2026-12-30/` above. These versions stay in the generator's published record.

The documents a person sees and accepts when signing up for the software, written for a nationwide multi-tenant service with AI managers. VIPAgents.ai is the company; the product name is a setting, so the texts say "the Service". Each file carries the same three header lines and a `Version:` line (`v2026-12-07-draft`), a Document key, a clause map and the block of public text between PUBLIC TEXT markers. No application code reads this folder: the public blocks reach the product only through the generated module `lib/legal/platform-legal-texts.generated.ts` (written by `scripts/generate-platform-legal-texts.ts`). Outside production the sign-up and the legal page run on these drafts, labeled as not binding; in production nothing here is offered or binding until counsel approves the exact words. Release gate G159-R3 remains NOT MET. The publication procedure (before, do, after, rollback) is section 4 of the index. The proof is `scripts/wave159-l-guard.ts`.

| ID | File | What it is |
|---|---|---|
| SUB-00 | `drafts/v2026-12-07/00-INDEX-PUBLICATION-STATUS-AND-FLIP-PROCEDURE.md` | Index, publication status, how the words reach the product, the publication procedure, owner decisions |
| SUB-01 | `drafts/v2026-12-07/01-PLATFORM-TERMS-OF-SERVICE.md` | Platform terms of service |
| SUB-02 | `drafts/v2026-12-07/02-SUBSCRIPTION-AGREEMENT-AND-AUTO-RENEWAL-TERMS.md` | Subscription agreement with automatic-renewal and cancellation terms |
| SUB-03 | `drafts/v2026-12-07/03-PLATFORM-PRIVACY-NOTICE.md` | Privacy notice for subscribers and their users (VIPAgents.ai responsible) |
| SUB-04 | `drafts/v2026-12-07/04-CONSUMER-PRIVACY-NOTICE-TEMPLATE.md` | Consumer privacy notice template a brokerage adopts (the brokerage responsible) |
| SUB-05 | `drafts/v2026-12-07/05-COOKIE-NOTICE.md` | Cookie notice, including browser privacy signals |
| SUB-06 | `drafts/v2026-12-07/06-DATA-PROCESSING-ADDENDUM.md` | Data processing addendum (the brokerage controls its clients' data; VIPAgents.ai processes it) |
| SUB-07 | `drafts/v2026-12-07/07-AI-VOICE-CLONE-AND-LIKENESS-RULES.md` | AI, voice-clone and likeness rules |
| SUB-08 | `drafts/v2026-12-07/08-ACCEPTABLE-USE-POLICY.md` | Acceptable use policy |
| SUB-09 | `drafts/v2026-12-07/09-CALLING-AND-TEXTING-CONSENT-TERMS.md` | Calling and texting consent terms, including artificial and AI voice |
| SUB-10 | `drafts/v2026-12-07/10-FAIR-HOUSING-STATEMENT.md` | Fair housing statement |
| SUB-11 | `drafts/v2026-12-07/11-PROPERTY-ESTIMATE-NET-SHEET-AND-AVM-DISCLAIMERS.md` | Property estimate, net sheet and automated valuation labels |
| SUB-12 | `drafts/v2026-12-07/12-ELECTRONIC-RECORDS-AND-SIGNATURE-CONSENT.md` | Electronic records and signature consent |

The owner and attorney delivery packet — cover memorandum, decision table, placeholders, state checklist, risk summary, redline ledger, status, sign-off sheet, publication procedure and the example tenant-facing packet — is `docs/operations/LEGAL-REVIEW-PACKET.md`.

## Conventions used in every packet

- **Banner.** The first line of every file is the DRAFT banner. It stays until the sign-off sheet in the review packet is complete for that document.
- **Variables.** Anything the owner or counsel must decide is written `[[LIKE_THIS]]` and listed in the file's variables table with its status. A price is never written; it is always a `[[PRICE_*]]` variable.
- **Drafting notes.** Text in a blockquote beginning **Drafting note** is for the owner and counsel and is not contract text. It explains why a clause reads the way it does, which code it reflects, or which decision it waits on.
- **Code citations.** `path/to/file.ts::symbolName` names the function, constant or type that enforces or records the thing the clause describes. The proof checks that each cited file exists and that each cited symbol is defined in it.
- **American English** throughout (license, organization, honor, canceled); the proof refuses the British spelling of license anywhere in this folder.
- **No model names.** The AI gateway and the vendors behind it are named as companies and services, never as model identifiers.

## What is deliberately not here

- Consumer-facing marketing consent language for a brokerage's own Contacts. That is a different consent from the subscriber's contract and is recorded by `lib/kernel/compliance/require-contact-consent.ts`; Packet 5 explains the subscriber's obligations around it, but the words a Contact agrees to belong to the brokerage and its counsel.
- Brokerage listing agreements, buyer representation agreements, referral agreements and commission disclosures. Those are the subscriber's instruments with its clients; the platform stores and routes them, it does not author them.
- Pricing. The catalog (`subscription_tiers`, administered through `lib/billing/plan-catalog.ts`) is the only place a price lives.
