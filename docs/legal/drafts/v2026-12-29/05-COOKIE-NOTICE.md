> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Cookie Notice

Version: v2026-12-29-draft · Document ID: VIP-LEGAL-W159-SUB-05-R1 · Document key: `cookie_notice` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `bad8b8671`

**Revision.** Rebuilt 2026-12-30 (wave 160, lane LP2) from the served 2026-12-07 text, the packet's corrections and the code as it stands. It is NOT the revision that was lost. The served text is unchanged. No citation was re-read.

**Status.** HELD for licensed counsel. Acknowledged at sign-up together with the Platform Privacy Notice. No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** `docs/legal/drafts/v2026-12-04/05-COOKIE-NOTICE-AND-PREFERENCES.md`, whose section 5 ("required product changes before publication") still governs when this text may be published: the categories below must match what the sites actually set.

## In plain English

The platform's website and the app use cookies and similar storage. Some are necessary to sign in and keep the Service secure; others remember preferences or measure visits. A cookie choice is only a cookie choice: it is never permission to call or text anyone, and it never turns an anonymous visitor into a named person. On a brokerage's website, the brokerage is responsible for its cookies.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[COOKIE_INVENTORY]]` | The list of cookies and storage items, by category, with purpose and lifetime | Engineering produces it from the live sites; counsel reviews |
| `[[ADVERTISING_TECHNOLOGY_STATEMENT]]` | Whether advertising pixels or similar technology are used, and by whom | Owner and counsel — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-29-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. What this notice covers

This notice explains how VIPAgents.ai uses cookies and similar technology (such as browser storage) on the platform's own website and in the Service. A real estate brokerage's website that runs on the Service is the brokerage's responsibility, and its own cookie notice applies there.

### 2. The kinds we use

- **Strictly necessary**: to sign you in, keep your session secure, protect forms from abuse and remember your cookie choices. These cannot be switched off, because the Service does not work without them.
- **Functional**: to remember settings such as the layout you chose, and features such as a partner link you followed. You can switch these off.
- **Measurement**: to count visits and see which pages are used, using our own first-party tools. This can include your network address.
- **Advertising**: [[ADVERTISING_TECHNOLOGY_STATEMENT]]

The full list, with each item's purpose and how long it lasts, is here: [[COOKIE_INVENTORY]].

### 3. Your choices

You can change your choices at any time in the cookie preferences panel, which has a separate switch for Functional. If you are in Europe, the United Kingdom or Switzerland, or we cannot tell where you are, Functional stays off until you choose. If you chose necessary-only before that switch existed, Functional stays off. If your browser sends a Global Privacy Control signal, we treat it as an opt-out of advertising and of any sale or sharing of personal information for that browser. You can also block or delete cookies in your browser settings; some features may then stop working.

### 4. What a cookie choice does not do

Accepting cookies is not permission to call or text you, and it does not tell us who you are. A visitor stays anonymous unless they choose to give us their details or sign in.

### 5. Changes

We will update this notice, with a new version label and fingerprint, when the technology we use changes.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-05-01 | §2 the categories match what the sites set | `docs/legal/drafts/v2026-12-04/05-COOKIE-NOTICE-AND-PREFERENCES.md` (section 5, required changes) | `data_steward` | Not verified |
| PL-05-02 | §3 a preferences panel and Global Privacy Control handling | `lib/kernel/compliance/consent-component.ts::siteTrackingChoices` | `data_steward` | Partial — the choice, the switch and the signal are built; the cookie list is not |
| PL-05-03 | §4 a cookie choice is not phone consent and does not identify a person | `lib/kernel/compliance/consent-component.ts` (phone consent is its own optional box) | `compliance_officer` | Present |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Cal. Code Regs. tit. 11, § 7025 (opt-out preference signals); Colorado universal opt-out mechanism rules, 4 Colo. Code Regs. § 904-3, Rule 5.
- California Invasion of Privacy Act, Cal. Penal Code §§ 631 and 638.51, as raised in recent litigation over website tracking technology (counsel assesses exposure).
- The draft v2026-12-04/05, read at commit `79b5b19e5`.

## Questions for counsel

1. Does any measurement or chat tool on the platform site make this a "sale" or "sharing" under state law?
2. Is a consent banner needed before measurement cookies in any state where subscribers' visitors are, or is a notice with opt-out enough?
3. Does the first-party visit tracking that records a network address need its own retention period in the inventory?
