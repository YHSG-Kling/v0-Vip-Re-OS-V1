> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Calling and Texting Consent Terms

Version: v2026-12-07-draft · Document ID: VIP-LEGAL-W159-SUB-09 · Document key: `calling_texting_consent_terms` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `79b5b19e5`

**Status.** HELD for licensed counsel. Part of the Terms acknowledgment at sign-up (Part A binds the subscriber). Part B is the PATTERN for the consumer consent boxes; the exact wordings consumers see live in the consent store (`lib/kernel/compliance/consent-component.ts`) and each is activated separately by an approval of its own exact words. Nothing in this document activates a consent wording. Part B was re-read on 2026-12-07 at integration head `c2dd4c53b` against the consumer form component as it now ships, C15 version `c15:2026-12-07` (lane 159E1): a notice with no box for the reply about the person's own request, then separate, unchecked, optional boxes for texts, calls and email; every line is still a draft pending counsel and shows the held label. No approval record type exists for this document yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** `docs/legal/drafts/v2026-12-04/07-MESSAGING-CONSENT-SMS-AND-VOICE.md` and `docs/legal/TCPA-REPRESENTATION-CONSENT-COUNSEL-MEMO-DRAFT.md`.

## In plain English

Part A: what a subscriber must do before the Service calls or texts anyone for it — have the right consent, check do-not-call lists, respect quiet hours, honor "stop" quickly, and keep the proof. Part B: what the consent choices on a brokerage's form look like — a plain notice (no box) that the brokerage will reply about the person's own request, then a separate, unchecked, optional box for texts and another for calls (and one for email), each naming the brokerage, the technology (including AI and artificial voices), how often, the cost, how to stop, and that agreeing is not a condition of buying anything. A phone number typed into a form is never, by itself, permission.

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

**A3. A phone number is not consent.** A phone number entered on a form, or a cookie choice, is not consent to automated calls or texts. Only a separate, optional box described in Part B, checked by the person, is: the text box for texts, and the call box for calls using automated technology or an artificial, prerecorded or AI-generated voice. The notice on a form covers only a reply about the person's own request, by email or by a call from a person; an automated follow-up text needs the text box.

**A4. Do-not-call lists and quiet hours.** You honor the National Do Not Call Registry, state lists and your own do-not-call list, and you call and text only within [[QUIET_HOURS_WINDOW]] in the recipient's local time.

**A5. Stopping.** A person may withdraw consent in any reasonable way, including replying STOP, saying so on a call or writing to you. Withdrawal is honored within [[REVOCATION_HONOR_DAYS]] at the latest, across every channel it covers, and the Service suppresses further marketing to that number.

**A6. Proof.** The Service records, for each consent, the exact wording and its version, the time, where it was given and the phone number. Keep that evidence for [[CONSENT_RECORD_RETENTION_YEARS]] years. A legacy yes-or-no flag without that evidence is not proof of consent.

### Part B — The consent choices on a brokerage's form

**B1. The request needs no box.** Sending a form is the person's request. The form says, without a checkbox, that the brokerage will reply about that request using the email address or phone number given, and that giving a phone number does not sign the person up for automated or prerecorded calls or texts, or for marketing. That reply is an email or a call from a person; it is never a text, an automated or artificial-voice call, or marketing.

**B2. Every other permission is its own box.** Texts, calls and email are each a separate box. Each is not checked in advance, is optional, and the form works without it. Each names the brokerage, the purpose, the technology, how often, the cost, how to stop, and that agreeing is not a condition of buying anything. A pattern, which counsel adapts to each form:

> When you send this form, [[BROKERAGE_LEGAL_NAME]] will reply about your request using the email address or phone number you gave. Giving a phone number does not sign you up for automated or prerecorded calls or texts, or for marketing; only the separate boxes below do that, and they are optional.
>
> ☐ (Optional) By text message: [[BROKERAGE_LEGAL_NAME]] may text me at the number I entered about [[CONSENT_PURPOSES]], including texts sent with automated technology. Message frequency varies. Message and data rates may apply. Reply STOP to opt out, HELP for help. Agreeing is not a condition of any purchase or service.
>
> ☐ (Optional) By phone call: [[BROKERAGE_LEGAL_NAME]] may call me at the number I entered about [[CONSENT_PURPOSES]], including calls made with automated technology or an artificial or prerecorded voice, which can include an AI-generated voice. Call frequency varies. My carrier's call, message and data rates may apply. To stop, say so on any call or reply STOP to any text; I can withdraw this consent at any time. Agreeing is not a condition of any purchase or service.
>
> ☐ (Optional) By email: [[BROKERAGE_LEGAL_NAME]] may email me about [[CONSENT_PURPOSES]]. Every email has an unsubscribe link.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-09-01 | A3 a phone number is not consent | `lib/kernel/compliance/consent-component.ts` | `compliance_officer` | Present |
| PL-09-02 | A5 stop handling and suppression | `lib/kernel/compliance/require-contact-consent.ts` | `compliance_officer` | Present |
| PL-09-03 | A6 the evidence recorded with each consent | `lib/kernel/compliance/consent-component.ts` | `compliance_officer` | Present — wordings held until approved |
| PL-09-04 | the subscriber's acknowledgment of Part A at sign-up | `app/get-started/trial-funnel-form.tsx` (Terms box) | `compliance_officer` | Present — draft label |
| PL-09-05 | B1 the request notice with no box; B2 separate, unchecked, optional text, call and email boxes (C15 version `c15:2026-12-07`) | `lib/kernel/compliance/consent-component.ts::consentComponentWording`, `app/components/forms/ConsentBoxes.tsx` | `compliance_officer` | Present (structure) — words draft, pending counsel; the held label shows. Receipts under `c15:2026-11-01` keep that page's words |
| PL-09-06 | B1 the notice never covers a text or an artificial-voice call | `lib/kernel/compliance/require-contact-consent.ts::phoneConsentEvidenceFor` | `compliance_officer` | Present — an automated follow-up text needs the text box |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Telephone Consumer Protection Act, 47 U.S.C. § 227; 47 C.F.R. § 64.1200, including § 64.1200(f)(9) (prior express written consent) and § 64.1200(c) (time-of-day and do-not-call).
- Federal Communications Commission, Declaratory Ruling, FCC 24-17 (February 8, 2024) (AI-generated voices are artificial voices).
- Federal Communications Commission, Report and Order on revocation of consent, FCC 24-24 (effective dates staged from April 11, 2025; counsel confirms the status of the remaining provision).
- Insurance Marketing Coalition v. FCC (11th Cir. January 24, 2025) (vacating the one-to-one consent rule).
- Telemarketing Sales Rule, 16 C.F.R. Part 310; state laws such as the Florida Telephone Solicitation Act, Fla. Stat. § 501.059, and the Oklahoma Telephone Solicitation Act.
- The draft v2026-12-04/07 and the counsel memo draft, read at commit `79b5b19e5`.

## Questions for counsel

1. Part B: texts and calls are now separate boxes. Does the one call box, covering automated technology and artificial, prerecorded and AI-generated voices together, meet every applicable state law, or must AI-voice calls be a box of their own?
2. A5: what is the right default for honoring an opt-out across channels — every channel from that brokerage, or only the one used?
3. A6: should consent evidence be kept longer than the four-year federal limitations period?
4. B1: is the notice enough for an automated informational text about the person's own request (prior express consent), or must that text wait for the text box, as the product requires today?
5. B2: the text box names only "Reply STOP to opt out, HELP for help", while A5 counts any reasonable way of saying no. Must the box add "or tell us any other way"?
6. B1: on the forms the notice sits right after a phone-field note that says nearly the same thing. Which wording survives?
