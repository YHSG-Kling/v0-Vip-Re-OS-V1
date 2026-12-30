# Calling and Texting Consent Terms

Version: v2026-12-30 · Document ID: VIP-LEGAL-W159-SUB-09-R2 · Document key: `calling_texting_consent_terms` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is part of the Terms acknowledgment at sign-up, and Part A binds the subscriber. Part B is the PATTERN for the consumer consent boxes. The exact words consumers see live in the consent component (`lib/kernel/compliance/consent-component.ts`), and each wording there is activated separately, by an approval of its own exact words. Nothing in this document activates a consent wording. No approval record type exists for this document yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-29; its public text carried the label v2026-12-09-draft). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 09). Main changes:

- one national calling window of 8 a.m. to 8 p.m., with at most three marketing contacts in 24 hours;
- stops honored as soon as practicable and within 10 business days, with a confirmation text;
- consent evidence kept at least five years;
- voice-call identity, callback and opt-out rules;
- the hand-dialed transaction call after a stop;
- Box B reworded to meet Florida's written-consent elements (voicemail, and systems that select and dial numbers). The component must move to that wording before approval (clearance memo string B-13).

**Consolidates.** `docs/legal/drafts/v2026-12-04/07-MESSAGING-CONSENT-SMS-AND-VOICE.md` and `docs/legal/TCPA-REPRESENTATION-CONSENT-COUNSEL-MEMO-DRAFT.md`.

## In plain English

Part A: what a subscriber must do before the Service calls or texts anyone for it — have the right consent, check do-not-call lists, respect quiet hours, honor "stop" quickly, and keep the proof. Part B: what the consent choices on a brokerage's form look like — a plain notice (no box) that the brokerage will reply about the person's own request, then two separate, unchecked, optional boxes: Box A for messages about what the person asked for (the appointment, the inquiry, the property updates), and Box B for marketing calls and texts, which names the technology (including AI and artificial voices), how often, the cost, how to stop, and that agreeing is not required to buy anything. Marketing email is its own separate choice. Every box names the one business that sends: the brokerage on its own forms, the software company on the software company's forms — never one for the other. A phone number typed into a form is never, by itself, permission.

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

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[BROKERAGE_LEGAL_NAME]]` | The sending brokerage in the consumer box | Filled per subscriber |
| `[[CONSENT_PURPOSES]]` | What the calls and texts are about | Filled per form |
| `[[QUIET_HOURS_WINDOW]]` | Calling and texting hours | FILLED in A4: 8 a.m. to 8 p.m. local time as the national floor (Florida, Fla. Stat. § 501.616(6), the strictest verified), narrower where a state sets less |
| `[[STATE_SMS_RULES]]` | State telemarketing and text-message laws | FILLED in A1 and A4: one national floor meeting the strictest verified state, with state rows in `lib/compliance-rules/law-rule-registry.ts` where stricter |
| `[[REVOCATION_HONOR_DAYS]]` | Time within which an opt-out is honored | FILLED: as soon as practicable, and no later than 10 business days (47 C.F.R. § 64.1200(a)(10)) |
| `[[CONSENT_RECORD_RETENTION_YEARS]]` | Years consent evidence is kept | FILLED: at least five years after the last call or text made under it. The federal limitations period is four years. The owner's no-clock ruling means it is not deleted on a timer after that either |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-30. Effective date: [[EFFECTIVE_DATE]].

### Part A — Your obligations when the Service calls or texts for you

**A1. You are the caller.** Calls and texts the Service places for your business are yours. You are responsible for complying with:

- the Telephone Consumer Protection Act;
- the Federal Communications Commission's rules;
- the Telemarketing Sales Rule;
- the telemarketing and text-message laws of each state where a recipient is. Several are stricter than federal law, and the Service applies the strictest rule it knows of where it cannot tell which state applies.

**A2. The right consent.** You may send marketing texts or make marketing calls using automated technology, or make any call using an artificial, prerecorded or AI-generated voice, only to a person who has given you the consent the law requires. For marketing, that is prior express written consent that names:

- your business;
- the number;
- the use of automated technology and of artificial or AI voices.

Consent is never a condition of buying anything.

**A3. A phone number is not consent.** A phone number entered on a form, a cookie choice, a QR scan or a visit is not consent to automated calls or texts. Only a separate, optional box described in Part B, checked by the person, is consent:

- **Box A** covers messages about the person's own request. It never covers marketing.
- **Box B** covers marketing calls and texts, including calls using automated technology or an artificial, prerecorded or AI-generated voice.

The notice on a form covers only a reply about the person's own request, by email or by a call from a person. An automated follow-up text needs Box A.

**A4. Do-not-call lists, hours and frequency.** You honor the National Do Not Call Registry, state lists and your own do-not-call list.

Marketing calls and texts, and every automated call or text that is not a direct reply to a message the person has just sent, are made only between 8 a.m. and 8 p.m. in the recipient's local time. Where the recipient's state sets fewer hours, or excludes days, its rule applies. Where you have not verified where a person is, the window must hold in every time zone the person may be in. A telephone area code never decides which state a person is in.

You make no more than three marketing calls or texts to the same person in any 24 hours about the same subject.

**A5. Stopping.** A person may withdraw consent in any reasonable way, including replying STOP or another word such as quit, end, revoke, opt out, cancel or unsubscribe, saying so on a call, or writing to you.

A withdrawal is honored as soon as practicable, and no later than 10 business days after it is received. Within five minutes, the person may receive one text confirming it, with no marketing in it.

A stop given by text or call blocks every automated call and text from your business to that number. It does not end email unless the person says so.

The Service never tells a person a stop was saved unless it was.

**A6. Proof.** For each consent, the Service records:

- the exact wording and its version;
- the time;
- where the consent was given;
- the phone number.

Keep that evidence for at least five years after the last call or text made under it. The Service does not delete it on a timer. A legacy yes-or-no flag without that evidence is not proof of consent.

**A7. Voice calls and voice messages.** A message left in a voicemail box without ringing the phone is a call. Every call or message that uses an artificial, prerecorded or AI-generated voice:

- states at the start your brokerage's licensed name and that the voice is AI-generated;
- gives a callback number that reaches your brokerage during business hours and accepts do-not-call requests. That number is never the number of the dialing system.

A marketing call also offers an automated way to opt out during the call. A marketing voice message also gives a toll-free number that reaches that automated opt-out. The Service holds marketing voice messages until that number is available.

**A8. A call a person dials by hand.** After a stop, an agent may still dial by hand a person who is a party to an active transaction with your brokerage, about that transaction. The Service shows the date of the stop before the call. Automated calls and texts stay blocked.

### Part B — The consent choices on a brokerage's form

**B1. The request needs no box.** Sending a form is the person's request. The form says, without a checkbox, that the brokerage will reply about that request using the email address or phone number given. It also says that giving a phone number does not sign the person up for automated or prerecorded calls or texts, or for marketing. That reply is an email or a call from a person. It is never a text, an automated or artificial-voice call, or marketing.

**B2. Two boxes, and marketing email on its own.** Box A (messages about the person's own request) and Box B (marketing calls and texts) are separate boxes, and marketing email is a separate choice.

- None is checked in advance, each is optional, and the form works without any of them.
- Each names the one business that sends: the brokerage on its own forms, and the software company, by its own name, on the software company's forms. One business's permission is never used for another.
- Box B names the purpose, the technology, how often, the cost, how to stop, and that agreeing is not required to buy anything.

The pattern, which is adapted to each form:

> When you send this form, [[BROKERAGE_LEGAL_NAME]] will reply about your request using the email address or phone number you gave. Giving a phone number does not sign you up for automated or prerecorded calls or texts, or for marketing; only the separate boxes below do that, and they are optional.
>
> ☐ (Optional) Box A — messages about my request: I agree that [[BROKERAGE_LEGAL_NAME]] may contact me at the email address and phone number I provided about the appointment, inquiry, property updates or services I requested, including by email, phone call or text message when permitted. Message frequency may vary. Message and data rates may apply. For texts, reply STOP to opt out or HELP for help. See the Privacy Notice and Terms.
>
> ☐ (Optional) Box B — marketing calls and texts: By checking this box, I expressly agree to receive marketing and promotional calls and texts, and voicemail messages, about [[CONSENT_PURPOSES]] from [[BROKERAGE_LEGAL_NAME]] at the phone number I entered on this form, including where permitted using an automated system that selects and dials numbers and artificial, prerecorded or AI-generated voices. My consent is not required to purchase a property or receive services. Message frequency varies; message and data rates may apply. Reply STOP to opt out or HELP for assistance. See the Privacy Notice and Terms.
>
> ☐ (Optional) Marketing email: I would like [[BROKERAGE_LEGAL_NAME]] to email me about [[CONSENT_PURPOSES]]. Every marketing email names [[BROKERAGE_LEGAL_NAME]] as the sender, carries its postal address and a working unsubscribe link, and I can unsubscribe at any time.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-09-01 | A3 a phone number is not consent | `lib/kernel/compliance/consent-component.ts` | `compliance_officer` | Present |
| PL-09-02 | A5 stop handling and suppression | `lib/kernel/compliance/require-contact-consent.ts` | `compliance_officer` | Present |
| PL-09-03 | A6 the evidence recorded with each consent | `lib/kernel/compliance/consent-component.ts` | `compliance_officer` | Present — wordings held until approved |
| PL-09-04 | the subscriber's acknowledgment of Part A at sign-up | `app/get-started/trial-funnel-form.tsx` (Terms box) | `compliance_officer` | Present — status label per clearance memo string B-20 |
| PL-09-05 | B1 the request notice with no box; B2 two unchecked, optional boxes (A: the person's own request; B: marketing calls and texts) and a separate marketing-email choice, one sender named in each (C15 version `c15:2026-12-09`) | `lib/kernel/compliance/consent-component.ts::consentComponentWording`, `app/components/forms/ConsentBoxes.tsx` | `compliance_officer` | Defect — the structure is present, but the component's Box B still carries the c15:2026-12-09 words. The cleared Box B (voicemail; systems that select and dial numbers) is clearance memo string B-13. Receipts under earlier versions keep those pages' words |
| PL-09-06 | B1 the notice never covers a text or an artificial-voice call; Box A never covers marketing | `lib/kernel/compliance/require-contact-consent.ts::phoneConsentEvidenceFor` | `compliance_officer` | Present — an automated follow-up text needs Box A; marketing needs Box B |
| PL-09-07 | A4 the 8 a.m. to 8 p.m. floor in every zone the person may be in | `lib/communication/call-compliance.ts::checkQuietHours` | `compliance_officer` | Defect — the window ends at 9 p.m. today (line 141); the 8 p.m. floor is clearance memo string B-14 |
| PL-09-08 | A4 no more than three marketing contacts in 24 hours about one subject | `lib/compliance-rules/law-rule-registry.ts` (state rows) | `compliance_officer` | Not verified — clearance memo string B-15 |
| PL-09-09 | A5 the stop vocabulary, the 10-business-day maximum and the confirmation text | `lib/ai-isa/opt-out-utils.ts` | `compliance_officer` | Partial — the vocabulary is one list (OI-W160-10); the confirmation text is not verified |
| PL-09-10 | A7 identity, callback number and opt-out in AI voice calls and messages | `lib/communication/call-disclosures.ts::withAiCallDisclosures` and `lib/voice/render-voice-drop.ts::renderVoiceDrop` | `compliance_officer` | Partial — clearance memo strings B-10 to B-12; campaign drops held for the toll-free line |
| PL-09-11 | A8 the hand-dialed call after a stop, to an active-transaction party only | the dialer warning (OI-W160-8) | `compliance_officer` | Present — per the owner's ruling; not re-run in this lane |

## Sources (read 2026-12-30 for this revision)

- 47 C.F.R. § 64.1200, read on eCFR 2026-12-22 text, 2026-12-30:
  - (a)(10)–(12): revocation by any reasonable means; the stop words; honored within 10 business days; one confirmation text within 5 minutes;
  - (b)(1)–(3): identity, callback number, automated opt-out, and a toll-free number in marketing voice messages;
  - (c)(1): 8 a.m. to 9 p.m. for telephone solicitations;
  - (f)(9): prior express written consent.
- FCC 24-17 (AI voices are artificial voices) and FCC 22-85 (ringless voicemail is a call), read 2026-12-30.
- FCC 24-24 (revocation): the status of its remaining "revoke all" provision was not re-read 2026-12-30 (unverified). The owner's rule (a stop blocks all automated calls and texts from the brokerage) meets it either way.
- Fla. Stat. § 501.059, read 2026-12-30: the (1) definition of prior express written consent names text messages, voicemail transmissions and an "automated system for the selection and dialing of telephone numbers"; (8)(a) requires that consent for automated sales calls. Fla. Stat. § 501.616(6), read 2026-12-30: no commercial solicitation calls before 8 a.m. or after 8 p.m., and no more than three in 24 hours on the same subject.
- Other states' hours and day limits were not re-read 2026-12-30 (unverified). Examples from earlier reading: Oklahoma, Maryland, Texas, Connecticut, Alabama, Louisiana, Mississippi and Rhode Island. They belong in the state rows. The 8 p.m. floor and the "fewer hours or days" rule cover them in the meantime.
- Insurance Marketing Coalition v. FCC (11th Cir. January 24, 2025), vacating the one-to-one consent rule (not re-read); McLaughlin Chiropractic Associates v. McKesson Corp., 606 U.S. 146 (2025).
- Telemarketing Sales Rule, 16 C.F.R. Part 310. 28 U.S.C. § 1658(a), the four-year federal limitations period.
- Owner rulings in force 2026-12-30: OI-W160-7 (one shared toll-free line; campaign drops held until it is live), OI-W160-8 (hand dial), OI-W160-10 (one stop vocabulary), OI-W160-11 (national scope; area code never decides).

## Questions for counsel — answered 2026-12-30

1. **Does one Box B covering automated technology and artificial, prerecorded and AI-generated voices meet every state law, or must AI-voice calls have their own box?**
   - **Answer.** One box is enough. FCC 24-17 treats AI voices as artificial voices, so naming them inside the same consent is correct, and no state found requires a separate AI box. But the c15 words fall short of Florida's definition, which must name voicemail transmissions and an automated system that selects and dials numbers. Because an area code never establishes the state, Florida's elements are the national floor.
   - **Wording.** Box B above, string B-13. Consents collected under earlier words stay valid federally. Florida-or-unknown recipients of automated marketing need the new words (part B of the memo).
2. **What is the right default for honoring an opt-out across channels?**
   - **Answer.** Every automated call and text from that brokerage. Email is untouched unless the person names it. This is the owner's OI-W160-10 rule, and it meets the federal any-reasonable-means rule.
   - **Wording.** A5.
3. **Should consent evidence be kept longer than the four-year federal limitations period?**
   - **Answer.** Yes, at least five years after the last call or text under it. The federal period runs four years from each call. Some state claims may run longer (state periods not re-read). Under the owner's ruling, nothing is deleted on a timer anyway.
   - **Wording.** A6.
4. **Is the notice enough for an automated informational text about the person's own request, or must that text wait for Box A?**
   - **Answer.** Keep Box A. Giving a number for a callback is arguably prior express consent to informational texts about the request. Since McLaughlin, courts read the statute themselves, so an express box is the defensible proof.
   - **Wording.** A3 and B1, unchanged.
5. **Must Box B add "or tell us any other way"?**
   - **Answer.** No. The rule requires honoring any reasonable means, not listing them in the box. STOP and HELP are the carrier-required words. A5 binds the subscriber to honor every reasonable means, and the product does.
   - **Wording.** Box B keeps "Reply STOP to opt out or HELP for assistance".
6. **On the forms the notice sits right after a phone-field note that says nearly the same thing. Which wording survives?**
   - **Answer.** The notice survives. The phone-field note shrinks to one short line, so the form does not say the same thing twice in two wordings.
   - **Wording.** String B-16 in the clearance memo.
