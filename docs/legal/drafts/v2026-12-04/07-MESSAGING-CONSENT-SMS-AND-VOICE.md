> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# Messaging Consent — consent choices, texts and calls (TCPA), AI and artificial voice, opt-out handling

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-07 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. No wording in this file is shown to anyone.

**Relationship to existing text (one vocabulary per function).** The exact sentences a person sees live in ONE place, the consent-wording store (`lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_STORE`), each with a key, a version, a status and the questions counsel must answer. A store entry becomes active only when an approval of that exact version and the SHA-256 of that exact text is recorded with a named approver (`lib/kernel/compliance/consent-component.ts::consentWordingActivation`). This draft does not copy those sentences. It sets out (1) the consent choices every capture surface offers, (2) the rules that apply after consent, and (3) the changes proposed for the next versions of three store entries. The legal analysis behind the representation question stays in `docs/legal/TCPA-REPRESENTATION-CONSENT-COUNSEL-MEMO-DRAFT.md`.

## In plain English

- When you fill in a form, sending it is your request: a short notice, with no box, says the business will reply about it. Texts, calls and email are each a separate box that is optional, unchecked, and never required to get help.
- Giving a phone number is not permission to market to you by text or phone.
- Marketing calls that use an AI or recorded voice need your written permission first.
- You can stop texts by replying STOP (or quit, end, revoke, opt out, cancel or unsubscribe). Stopping marketing stops all marketing; stopping a reminder only stops that kind of reminder.
- We keep a record of exactly what you agreed to, the version of the words and a fingerprint (hash) of them.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[SELLER_OF_RECORD]]` | The brokerage (or the agent, if counsel requires the agent named) the person agrees to hear from; the store's `{brand}` placeholder. | PER-SUBSCRIBER |
| `[[EXCLUSIVE_OPT_OUT_METHODS]]` | The opt-out methods the subscriber designates as exclusive, if any, which must then be disclosed on every call and text. | OPEN — default is none designated |
| `[[QUIET_HOURS_START]]` | Earliest local time for a marketing call or text (federal floor; stricter states override). | OPEN |
| `[[QUIET_HOURS_END]]` | Latest local time for a marketing call or text. | OPEN |
| `[[OPT_OUT_HONOR_BUSINESS_DAYS]]` | Outside limit for honoring an opt-out (the product suppresses at once). | OPEN |
| `[[CONSENT_RECORD_RETENTION_YEARS]]` | How long consent records are kept after the consent ends. | OPEN |

## 1. The consent choices on every capture surface

Every public form renders the ONE consent component (`app/components/forms/ConsentBoxes.tsx`), and `scripts/one-door-consent-guard.ts` holds the census of capture surfaces to it. The choices are:

| Choice | Store key | Default | Required? |
|---|---|---|---|
| A reply about this request — a NOTICE, not a box | `c15_service_notice_next`, shown by the C15 component (`c15_form_consent`, version `c15:2026-12-07`) | Shown, no box | Sending the form is the request. Covers a reply by email or a call from a person at the number given — never texts, automated, prerecorded or AI-voice calls, or marketing |
| Texts, including texts sent with automated technology | the C15 text box (`c15_form_consent`, `c15:2026-12-07`) | Unticked | Optional; names the sender, "Message frequency varies", message and data rates, reply STOP / HELP, and that agreeing is not a condition of any purchase or service |
| Calls, including automated technology or an artificial or prerecorded voice, which can include an AI-generated voice | the C15 call box (`c15_form_consent`, `c15:2026-12-07`) | Unticked | Optional; names how often, the carrier's rates, how to stop (say so on any call, or reply STOP to any text), that consent can be withdrawn any time, and that agreeing is not a condition |
| Email | the C15 email box (`c15_form_consent`, `c15:2026-12-07`) | Unticked | Optional; every email has an unsubscribe link |
| Marketing email from the brokerage | `email_marketing_opt_in` | Unticked | Optional |
| Marketing texts and calls, including autodialed and artificial or AI-voice calls | `tcpa_express_written_consent` | Unticked | Optional; never a condition of any purchase or service |
| Florida timing and frequency statement | `tcpa_express_written_consent_fl` | Shown, not a box | Shown with the marketing box to Florida numbers |
| Platform product email (to subscribers and prospects, not consumers) | `platform_marketing_email_opt_in` | Unticked | Optional |
| Notice at collection (short privacy layer under the form) | `notice_at_collection` | Shown | Not a consent |
| AI-voice call opening | `ai_voice_call_disclosure` | Spoken at call start | Not a consent |

**The C15 component as it is (re-read 2026-12-07 at integration head `c2dd4c53b`, after lane 159E1's version bump).** Since `c15:2026-12-07` the single required box of `c15:2026-11-01` ("…may contact me about [the request] by email, phone call or text message…") is gone. Each form shows the notice above without a box, then the text, call and email choices as separate, unchecked, optional boxes (mail too where a form offers it). The structure is the owner's ruling (G159-14); every line is still a draft pending counsel and shows the held label. Receipts stored under `c15:2026-11-01` keep the words that page showed and nobody is asked again. An automated follow-up text about a request now needs the text box: the notice never covers a text. The marketing store entries in the rows after the C15 rows (`email_marketing_opt_in`, `tcpa_express_written_consent`, `tcpa_express_written_consent_fl`) are separate held drafts; the C15 boxes do not read them.

The phone field is always present (owner ruling) and is never treated as permission to text or call by itself.

## 2. What is recorded

For each consent given: who (the contact, or no party for a recruit); which subscriber; the channel; the purpose; the exact sentence shown, its version and its hash (`lib/kernel/compliance/require-contact-consent.ts::consentTextHash`); the door; the time; and the network address and browser where the law requires proof of a signature. The browser never supplies the wording or the hash; the server rebuilds the sentence from the door and brand and hashes that (`lib/kernel/compliance/require-contact-consent.ts::persistContactConsent`). Records are kept `[[CONSENT_RECORD_RETENTION_YEARS]]` years after the consent ends.

## 3. Rules after consent

3.1 **Every send checks first.** Before any promotional text, call or email, the product checks suppression and consent for that channel and purpose (`lib/kernel/compliance/check-suppression.ts::checkSuppression`, `lib/kernel/compliance/require-contact-consent.ts::decidePromotionalContact`). A missing or unreadable answer refuses the send.

3.2 **Identify the sender.** Every text and call names `[[SELLER_OF_RECORD]]`.

3.3 **Quiet hours.** No marketing call or text before `[[QUIET_HOURS_START]]` or after `[[QUIET_HOURS_END]]` at the recipient's location, and the stricter state window wins (Florida: 8 a.m. to 8 p.m., no more than three calls on the same subject in 24 hours; other states' limits to be confirmed by counsel).

3.4 **Do-not-call lists.** Marketing calls and texts to numbers on the National Do Not Call Registry or a state list go only where the person gave prior express written consent or another exemption applies. The subscriber's internal do-not-call list is honored across every agent and team of that subscriber.

3.5 **Opting out.** A reply of stop, quit, end, revoke, opt out, cancel or unsubscribe, or any other reasonable way of saying no, is an opt-out. The product suppresses at once; the outside legal limit is `[[OPT_OUT_HONOR_BUSINESS_DAYS]]` business days. One confirmation text may be sent, with no marketing in it.

3.6 **Scope of an opt-out.** Opting out of marketing stops all marketing calls and texts from that subscriber. Opting out of an informational message (a showing reminder, a document request) stops that category only, and the confirmation says so and says how to stop everything.

3.7 **Exclusive methods.** If a subscriber designates `[[EXCLUSIVE_OPT_OUT_METHODS]]`, every call and text must say, clearly, how to opt out by those methods. Until then, every reasonable method counts.

3.8 **AI and artificial voices.** A call using an AI-generated, cloned or prerecorded voice is an artificial-voice call. A marketing call of that kind needs prior express written consent naming that kind of call. The call opens with the store's AI-voice disclosure and offers a person.

3.9 **Carrier registration.** Business texting runs only on registered sender brands and campaigns, with sample messages and the opt-in wording on file as the carriers require.

## 4. Proposed next versions of three store entries

These are proposals for counsel. On approval, each is entered in the store under a new version label and approved through the store's own rule; nothing here is ever shown.

4.1 **C15 voice line (`c15_form_consent`).** The live phone line names "automated technology or a prerecorded voice" and does not say "artificial voice" or that it can be AI-generated. Proposed change: name "an artificial or prerecorded voice, which can include an AI-generated voice", matching the draft marketing entry and FCC 24-17. Counsel also decides whether consents already collected under `c15:2026-11-01` cover AI-voice calls about the person's own request. The proposed line is held in the consent wording store as `c15_form_consent_next`, version `c15:2026-12-04.draft`; nothing shows it, and the live version is unchanged until an approval of that exact version and text is recorded.

*Status 2026-12-07 (after lane 159E1's bump).* The proposed sentence now ships, word for word, in the call box of `c15:2026-12-07` ("including calls made with automated technology or an artificial or prerecorded voice, which can include an AI-generated voice"), on the owner's ruling that the structure ships while the words stay pending counsel. Nothing proposed here is missing from the call box. Still open for counsel: (a) whether consents collected under `c15:2026-11-01` cover any artificial-voice call — the code answers no, fail closed (a service record never covers an artificial voice); (b) the text box names only "Reply STOP to opt out, HELP for help", while §3.5 counts any reasonable way of saying no — whether the box must add "or tell us any other way" (proposal 4.2's sentence was written for the marketing entries, not for C15); (c) the request notice and the phone-field note (`phone_field_note`) now say nearly the same thing one after the other — which one survives.

4.2 **Opt-out sentence in the marketing entries (`tcpa_express_written_consent`, `tcpa_express_written_consent_fl`).** Proposed addition: "Reply STOP, QUIT, END, REVOKE, OPT OUT, CANCEL or UNSUBSCRIBE to stop texts, or tell us any other way." If exclusive methods are later designated, the sentence must name them.

4.3 **Email entries (`email_marketing_opt_in`, `platform_marketing_email_opt_in`).** Both drafts promise that every email carries the sender's postal address. The email assembler does not add one today (draft 08 §4). Either the assembler adds it before approval, or the promise is removed.

## 5. The question the store asks about the October 2026 amendment

The store entry `tcpa_express_written_consent` asks whether an amendment published at 91 FR 67219 (October 26, 2026) changes its text. Research for this lane (search results and public summaries, retrieved 2026-12-04; the Federal Register text itself was not read in full) indicates that publication is the FCC's revocation-of-consent order (FCC 26-67), effective November 25, 2026, which: lets a caller designate exclusive opt-out methods only if it discloses them clearly on each call and text; standardizes the reply words in §3.5; keeps an outside limit of ten business days to honor an opt-out; and narrows "revoke all" so that an opt-out of an informational message covers that category only while a marketing opt-out covers all marketing. If counsel confirms that reading, §3.5 to §3.7 and proposal 4.2 are the changes it calls for; the consent sentence itself would not change.

## Code this draft describes

- `lib/kernel/compliance/consent-component.ts::consentComponentWording` — the live C15 sentences.
- `lib/kernel/compliance/consent-component.ts::CONSENT_COMPONENT_VERSION` — `c15:2026-12-09` (since 2026-12-09, owner ruling Q4 and addendum §4: two unchecked, optional boxes — Box A, messages about the person's own request; Box B, marketing calls and texts, naming automated technology and artificial, prerecorded or AI-generated voices — plus a separate marketing-email choice, each naming one sender; COUNSEL REVIEW REQUIRED. `c15:2026-12-07` and `c15:2026-11-01` are kept in `CONSENT_COMPONENT_PREVIOUS_VERSIONS` and still render word for word for the receipts stored under them).
- `lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_HELD_LABEL` — what a held wording shows.
- `lib/kernel/compliance/consent-component.ts::CONSENT_DOOR_COLLECTS` — the capture doors (web form, lead magnet, QR landing, embed widget, chat widget, home value, showing request, listing inquiry, agent profile, open house kiosk, event registration).
- `lib/kernel/compliance/check-suppression.ts::addSuppression` — how an opt-out is stored.

## Sources (retrieved 2026-12-04)

- FCC Declaratory Ruling FCC 24-17 (February 8, 2024): AI-generated voices are artificial voices under the TCPA — retrieved 2026-12-04 through search results.
- FCC Report and Order FCC 26-67 on revocation of consent (adopted September 30, 2026; published October 26, 2026 at 91 FR 67219; effective November 25, 2026) — retrieved 2026-12-04 through search results and public summaries; not read in full.
- Insurance Marketing Coalition v. FCC, 127 F.4th 303 (11th Cir. January 24, 2025) — vacated the FCC's one-to-one consent rule, which the FCC later removed — retrieved 2026-12-04.
- Florida Telephone Solicitation Act, Fla. Stat. §501.059, as amended in 2023 (a checkbox can serve as the signature for prior express written consent) — retrieved 2026-12-04.
- Texas SB 140 (effective September 1, 2025), extending Texas telephone-solicitation rules to texts; consent-based texting reported as not requiring registration under Secretary of State guidance; a reported exemption for real estate licensees was not verified — retrieved 2026-12-04.
- 47 U.S.C. §227 and 47 CFR 64.1200 — not re-fetched.
- CTIA Messaging Principles and Best Practices — not re-fetched (cited in the store's own evidence).

## Questions for counsel

1. Does proposal 4.1 require re-collecting consent from people who ticked the phone box under `c15:2026-11-01`, for calls about their own request that use an AI voice? (Since `c15:2026-12-07` the call box names the AI voice; the product treats the older consents as not covering any artificial voice until counsel says otherwise.)
2. Is §5's reading of 91 FR 67219 correct, and does it require any change to the consent sentence itself?
3. Should the subscriber be allowed to designate exclusive opt-out methods at all, given the disclosure burden on every message?
4. Is the Texas real estate licensee exemption reported for SB 140 real, and does it reach texts sent by a platform on a licensee's behalf?
5. Which other state telephone-solicitation laws (quiet hours, call frequency, registration) apply to the subscribers' markets, and should §3.3 take the strictest everywhere?
6. Is naming the brokerage enough as seller of record when an individual agent's number sends the text (the store's own open question)?
