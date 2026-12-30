# Cookie Notice

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-05-R2 · Document key: `cookie_notice` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is acknowledged at sign-up together with the Platform Privacy Notice. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-29). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 05). Main changes:

- the advertising statement is filled (none, on a code search);
- the lifetimes the code sets are stated, and the network-address retention period is named;
- the full list stays open until engineering reads it from the live sites.

**Consolidates.** `docs/legal/drafts/v2026-12-04/05-COOKIE-NOTICE-AND-PREFERENCES.md`. Its section 5 ("required product changes before publication") still governs when this text may be published: the categories below must match what the sites actually set.

## In plain English

The platform's website and the app use cookies and similar storage.

- Some are necessary to sign in and keep the Service secure.
- Others remember preferences or count visits, using our own tools only.
- There are no advertising cookies.

A cookie choice is only a cookie choice. It is never permission to call or text anyone, and it never turns an anonymous visitor into a named person. On a brokerage's website, the brokerage is responsible for its cookies.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[COOKIE_INVENTORY]]` | Where the full list is published: every cookie and storage item, by category, with its purpose and lifetime | OPEN — engineering reads it from the live sites before approval. Recommended: a table on the legal page, linked here |
| `[[ADVERTISING_TECHNOLOGY_STATEMENT]]` | Whether advertising technology is used | FILLED: none. No advertising tag or pixel configuration was found under `app/` or `lib/` (code search 2026-12-30). Re-check against the live sites with the inventory |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### 1. What this notice covers

This notice explains how VIPAgents.ai uses cookies and similar technology, such as browser storage, on the platform's own website and in the Service. A real estate brokerage's website that runs on the Service is the brokerage's responsibility, and its own cookie notice applies there.

### 2. The kinds we use

- **Strictly necessary.** These sign you in, keep your session secure, protect forms from abuse and remember your cookie choices. Your choices are remembered for 180 days. These cannot be switched off, because the Service does not work without them.
- **Functional.** These remember settings, such as the layout you chose, and features, such as a partner link you followed. You can switch them off.
- **Measurement.** These count visits and show which pages are used, with our own first-party tools. They do not pass information to advertisers. The visit identifier lasts up to 90 days. Raw network addresses from visits are kept for 30 days by default, and never longer than 90 days.
- **Advertising.** We do not use advertising cookies, pixels or similar technology on the platform's own website or in the Service.

The full list, with each item's purpose and how long it lasts, is here: [[COOKIE_INVENTORY]].

### 3. Your choices

You can change your choices at any time in the cookie preferences panel, which has a separate switch for Functional.

- If you are in Europe, the United Kingdom or Switzerland, or we cannot tell where you are, Functional stays off until you choose.
- If you chose necessary-only before that switch existed, Functional stays off.
- If your browser sends a Global Privacy Control signal, we treat it as an opt-out of any sale or sharing of personal information and of targeted advertising. We also switch off measurement for that browser.

You can also block or delete cookies in your browser settings, but some features may then stop working.

### 4. What a cookie choice does not do

Accepting cookies is not permission to call or text you, and it does not tell us who you are. A visitor stays anonymous unless they choose to give us their details or sign in.

### 5. Changes

We will update this notice, with a new version label and fingerprint, before the technology we use changes.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-05-01 | §2 the categories match what the sites set | `docs/legal/drafts/v2026-12-04/05-COOKIE-NOTICE-AND-PREFERENCES.md` (section 5, required changes) | `data_steward` | Not verified — the inventory is open |
| PL-05-02 | §3 a preferences panel and Global Privacy Control handling | `lib/kernel/compliance/consent-component.ts::siteTrackingChoices` | `data_steward` | Partial — the choice, the switch and the signal are built; the cookie list is not |
| PL-05-03 | §4 a cookie choice is not phone consent and does not identify a person | `lib/kernel/compliance/consent-component.ts` (phone consent is its own optional box) | `compliance_officer` | Present |
| PL-05-04 | §2 lifetimes: choices 180 days, visit identifier 90 days, raw network addresses 30 days by default (7–90) | `lib/kernel/compliance/consent-component.ts::SITE_CHOICES_MAX_AGE_DAYS`, `lib/kernel/compliance/consent-component.ts::SITE_VISITOR_ID_MAX_AGE_DAYS`, `lib/kernel/compliance/consent-component.ts::TRACKING_RAW_IDENTIFIER_RETENTION` | `data_steward` | Present |
| PL-05-05 | §3 Functional stays off in Europe, the United Kingdom, Switzerland or an unknown region until chosen; a necessary-only choice made before the switch existed keeps Functional off | `lib/kernel/compliance/consent-component.ts::siteTrackingChoices` (`parseSiteChoices` reads a choice with no Functional flag as off when analytics and marketing were off) | `data_steward` | Present — SIMULATED (wave160-lp2 guard 3e, 3h). Such a visitor is not asked again until the acknowledgment wording changes (wave159-e1 guard T46), so the text does not promise a new question |

## Sources (read 2026-12-30 for this revision)

- Cal. Code Regs. tit. 11, § 7025 (opt-out preference signals); Colorado universal opt-out mechanism rules, 4 Colo. Code Regs. § 904-3, Rule 5. Not re-read 2026-12-30.
- California Invasion of Privacy Act, Cal. Penal Code §§ 631 and 638.51, raised in recent litigation over third-party website tracking. First-party measurement with no third-party recipient lowers that exposure. Litigation was not re-read 2026-12-30.
- Code read at commit `0c9a09152`: `lib/kernel/compliance/consent-component.ts` (lines 858–882 set the three lifetimes). A code search found no advertising tag or pixel configuration under `app/` or `lib/`.

## Questions for counsel — answered 2026-12-30

1. **Does any measurement or chat tool on the platform site make this a "sale" or "sharing" under state law?**
   - **Answer.** No, on the code as it stands. Measurement is first-party. The chat is the Service's own assistant, run through providers bound by contract to use the data only for us. The answer changes if a provider may use the data for its own purposes. The provider review in the DPA (document 06) is where that is checked.
   - **Wording.** §2 ("They do not pass information to advertisers") and the filled advertising statement.
2. **Is a consent banner needed before measurement cookies in any US state, or is a notice with opt-out enough?**
   - **Answer.** For first-party measurement, a notice with opt-out is enough in every US state: no state requires opt-in for it. Opt-in stays in place for visitors in Europe, the United Kingdom and Switzerland, or of unknown location, as built. The litigation risk sits with third-party trackers, and the site has none.
   - **Wording.** §3, unchanged in substance.
3. **Does first-party visit tracking that records a network address need its own retention period in the inventory?**
   - **Answer.** Yes. A network address is personal information, so its retention must be stated (Cal. Civ. Code § 1798.100(a)(3)).
   - **Wording.** §2: 30 days by default, never longer than 90 (`TRACKING_RAW_IDENTIFIER_RETENTION`).
