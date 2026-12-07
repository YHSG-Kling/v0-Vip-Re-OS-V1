> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Calling and Texting Consent Terms

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-09 · Document key: `calling_texting_consent_terms` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Part of the Terms acknowledgment at sign-up (Part A binds the subscriber). Part B is the PATTERN for the consumer consent boxes; the exact wordings consumers see live in the consent store (`lib/kernel/compliance/consent-component.ts`) and each is activated separately by an approval of its own exact words. Nothing in this document activates a consent wording. No approval record type exists for this document yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** `docs/legal/drafts/v2026-12-04/07-MESSAGING-CONSENT-SMS-AND-VOICE.md` and `docs/legal/TCPA-REPRESENTATION-CONSENT-COUNSEL-MEMO-DRAFT.md`.

## In plain English

Part A: what a subscriber must do before the Service calls or texts anyone for it — have the right consent, check do-not-call lists, respect quiet hours, honor "stop" quickly, and keep the proof. Part B: what a lawful consent box looks like on a brokerage's form — separate, unchecked, optional, naming the brokerage, the channels, the technology (including AI and artificial voices) and how to stop. A phone number typed into a form is never, by itself, permission.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[QUIET_HOURS_WINDOW]]` | Calling and texting hours, including stricter state windows | Owner decision D17 — counsel supplies |
| `[[STATE_SMS_RULES]]` | State telemarketing and text-message laws in the footprint | Owner decision D17 — counsel supplies |
| `[[REVOCATION_HONOR_DAYS]]` | Days within which an opt-out is honored | Counsel — federal rule sets a maximum |
| `[[CONSENT_RECORD_RETENTION_YEARS]]` | Years consent evidence is kept | Owner decision — open |
| `[[BROKERAGE_LEGAL_NAME]]` | The sending brokerage in the consumer box | Filled per subscriber |
| `[[CONSENT_PURPOSES]]` | What the calls and texts are about | Filled per form |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-07-draft. Effective date: [[EFFECTIVE_DATE]].

### Part A — Your obligations when the Service calls or texts for you

**A1. You are the caller.** Calls and texts the Service places for your business are yours. You are responsible for complying with the Telephone Consumer Protection Act, the Federal Communications Commission's rules, the Telemarketing Sales Rule and state law: [[STATE_SMS_RULES]].

**A2. The right consent.** You may send marketing texts or make marketing calls using automated technology, or any call using an artificial, prerecorded or AI-generated voice, only to a person who has given you the consent the law requires — for marketing, prior express written consent that names your business, the number, and the use of automated technology and artificial or AI voices. Consent is never a condition of buying anything.

**A3. A phone number is not consent.** A phone number entered on a form, or a cookie choice, is not consent to automated calls or texts. Only the separate, optional consent box described in Part B, checked by the person, is.

**A4. Do-not-call lists and quiet hours.** You honor the National Do Not Call Registry, state lists and your own do-not-call list, and you call and text only within [[QUIET_HOURS_WINDOW]] in the recipient's local time.

**A5. Stopping.** A person may withdraw consent in any reasonable way, including replying STOP, saying so on a call or writing to you. Withdrawal is honored within [[REVOCATION_HONOR_DAYS]] at the latest, across every channel it covers, and the Service suppresses further marketing to that number.

**A6. Proof.** The Service records, for each consent, the exact wording and its version, the time, where it was given and the phone number. Keep that evidence for [[CONSENT_RECORD_RETENTION_YEARS]] years. A legacy yes-or-no flag without that evidence is not proof of consent.

### Part B — The consent box on a brokerage's form

A lawful consent box is separate from every other choice, is not checked in advance, is optional, and the form works without it. Its words name the brokerage, the channels, the technology, the purpose, and how to stop. A pattern, which counsel adapts to each form:

> ☐ (Optional) I agree that [[BROKERAGE_LEGAL_NAME]] may call and text me at the number I entered about [[CONSENT_PURPOSES]], including marketing, using automated technology and artificial or AI-generated voices. I don't have to agree to buy anything. Message frequency varies. Message and data rates may apply. Reply STOP to stop texts or HELP for help, and tell us anytime to stop calling.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-09-01 | A3 a phone number is not consent | `lib/kernel/compliance/consent-component.ts` | `compliance_officer` | Present |
| PL-09-02 | A5 stop handling and suppression | `lib/kernel/compliance/require-contact-consent.ts` | `compliance_officer` | Present |
| PL-09-03 | A6 the evidence recorded with each consent | `lib/kernel/compliance/consent-component.ts` | `compliance_officer` | Present — wordings held until approved |
| PL-09-04 | the subscriber's acknowledgment of Part A at sign-up | `app/get-started/trial-funnel-form.tsx` (Terms box) | `compliance_officer` | Present — draft label |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Telephone Consumer Protection Act, 47 U.S.C. § 227; 47 C.F.R. § 64.1200, including § 64.1200(f)(9) (prior express written consent) and § 64.1200(c) (time-of-day and do-not-call).
- Federal Communications Commission, Declaratory Ruling, FCC 24-17 (February 8, 2024) (AI-generated voices are artificial voices).
- Federal Communications Commission, Report and Order on revocation of consent, FCC 24-24 (effective dates staged from April 11, 2025; counsel confirms the status of the remaining provision).
- Insurance Marketing Coalition v. FCC (11th Cir. January 24, 2025) (vacating the one-to-one consent rule).
- Telemarketing Sales Rule, 16 C.F.R. Part 310; state laws such as the Florida Telephone Solicitation Act, Fla. Stat. § 501.059, and the Oklahoma Telephone Solicitation Act.
- The draft v2026-12-04/07 and the counsel memo draft, read at commit `79b5b19e5`.

## Questions for counsel

1. Part B: does one box covering calls and texts with automated technology and AI voices meet every applicable state law, or must texts and AI-voice calls be separate boxes?
2. A5: what is the right default for honoring an opt-out across channels — every channel from that brokerage, or only the one used?
3. A6: should consent evidence be kept longer than the four-year federal limitations period?
