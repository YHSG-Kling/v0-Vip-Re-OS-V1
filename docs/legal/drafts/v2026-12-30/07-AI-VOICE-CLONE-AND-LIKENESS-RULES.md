# AI, Voice-Clone and Likeness Rules

Version: v2026-12-31 (a revision within the v2026-12-30 set) · Document ID: VIP-LEGAL-W159-SUB-07-R3 · Document key: `ai_voice_likeness_rules` · Company: VIPAgents.ai · Wave 160, legal lane (counsel wording cleared 2026-12-30) · Written against commit `0c9a09152`

**Status.** CLEARED WORDING — HELD for the owner's approval record (index §4 step 5). It is part of the Terms acknowledgment at sign-up. No approval record type exists for it yet: the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one. Release gate G159-R3 is NOT MET until the record exists.

**Revision.** R3, 2026-12-31: the owner ruled (relayed 2026-12-31) that there is no toll-free line, so no voice message that 47 CFR 64.1200(b)(3) reaches is left, and open-deal calls are unaffected. The rest of the text is R2's.

**Revision.** R2, 2026-12-30: counsel wording cleared by owner-directed legal review, from R1 (v2026-12-29). Every change and the authority for it is in `docs/legal/drafts/v2026-12-30/00-CLEARANCE-MEMO.md` (part A, document 07). Main changes:

- the AI disclosure rule is written out: at the start, whenever asked, and with a label shown throughout a chat;
- the voice rules now cover identity, the callback number and the voice-message opt-out, and treat a ringless voice message as a call;
- the written release is required in every state, with a destruction schedule;
- a national rule for labeling digitally altered images;
- a technical block on model-authored messages to appraisers;
- the Utah citation is corrected to § 13-77.

**Consolidates.** Packet 2 (`docs/legal/PACKET-2-AUTONOMOUS-AI-OPERATIONS-AND-AUTHORITY-SCHEDULE.md`), which keeps the gate-by-gate authority schedule, and `docs/legal/drafts/v2026-12-04/06-AI-AND-AUTOMATION-DISCLOSURE.md` Parts A–B, which keep the consumer disclosure and the agent's likeness release.

## In plain English

The Service has AI assistants that can act, not only suggest. These rules say what they may do alone, what always needs a person, and what they never do — above all, an AI never signs, accepts or agrees to anything for a person. They also cover AI and artificial voices on calls (which the Federal Communications Commission treats as "artificial" voices needing prior consent), and voice clones and video likenesses, which may be made only of the person who is using them, with that person's separate permissions, and are deleted when those permissions are withdrawn.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval (index §4 step 5) |
| `[[AI_DISCLOSURE_RULE]]` | State AI-disclosure requirements | FILLED in §4 with one national rule meeting the strictest verified state (Utah Code §§ 13-77-103 and 13-77-104) and California's bot law |
| `[[VOICE_DATA_RETENTION_DAYS]]` | Days a voice or face model is kept after its purpose ends | FILLED: 30, and never later than 3 years after the person's last interaction (740 ILCS 14/15(a); Texas allows up to one year) |
| `[[BIOMETRIC_CONSENT_STATES]]` | States needing a written release | FILLED: every state. The release is required everywhere, so no state list is kept |

## Public text

<!-- PUBLIC TEXT BEGIN -->
Version v2026-12-31. Effective date: [[EFFECTIVE_DATE]].

### 1. What the AI assistants do

The Service includes AI assistants that draft messages and documents, organize records, answer questions and carry out tasks for your business. Each one works at an authority level you set. Anything consequential — a message to a person who has not asked for it, a spend, a change to a transaction, anything that leaves your business — either stays within limits you approved in advance or waits for a person to approve it. You can pause an assistant, lower its authority or turn its autonomy off at any time.

### 2. What an AI assistant never does

An AI assistant never:

- signs, accepts or agrees to any contract, consent, disclosure or other legal document for a person, or treats its own proposal or a draft as something a person signed;
- spends money beyond the limits you set;
- claims to be a person when someone asks whether they are talking to a person or an AI;
- steers anyone toward or away from a home or a neighborhood because of a characteristic protected by fair housing law;
- writes anything that is sent to a licensed appraiser. The Service blocks a message to an appraiser unless a person wrote it.

### 3. A record of what happened

For every consequential action, the Service records who or what started it, why, the evidence it relied on, which rule allowed it, which tool and provider carried it out, what it cost and what happened. You can read the record.

### 4. Telling people they are dealing with AI

Every call, voice message and chat handled by an AI assistant says that it is an AI:

- **Calls and voice messages:** in the first sentence, before anything else.
- **Chats:** in the first message, with a label that stays on screen for the whole conversation.
- **Whenever someone asks:** the assistant says again that it is an AI, truthfully.

A person can always ask for a human, and is told how to reach one.

### 5. AI and artificial voices on calls

A call or voice message that uses an AI-generated, cloned or prerecorded voice is a call with an "artificial or prerecorded voice" under the Telephone Consumer Protection Act. A message left in a voicemail box without ringing the phone counts as such a call.

Such a call may be made only to a person who gave prior express consent, and a marketing call only to a person who gave prior express written consent. Every such call or message:

- begins with the name under which the brokerage is registered to do business, and offers right after it an automated way to opt out;
- says that the voice is AI-generated;
- gives a callback number that reaches the brokerage during business hours and accepts do-not-call requests. It is never the number of the system that dialed the call.

A voice message left in a voicemail box uses fixed wording. Where the law would require it to give a toll-free opt-out number (47 CFR 64.1200(b)(3): a marketing message, or one left under an exemption without the person's consent), no message is left, because the Service has no toll-free line. Part A7 of the Calling and Texting Consent Terms sets these rules out in full and applies.

### 6. Voice clones and video likenesses

You may create an AI voice or video likeness only of yourself. You may not create one of any other person, living or dead, including clients, colleagues or public figures. Before a likeness is made, you give four separate permissions, each of which you can refuse: to create it, to use it in recorded marketing, to use it in live conversations, and to keep it. Because state laws treat a voice print or face model as biometric information, a written release is required first, in every state. You sign it in the Service with your typed name. The release states:

- what the likeness is for;
- which providers will process it;
- how long it is kept;
- that it is never sold.

You can withdraw any permission at any time, and the likeness then stops being used. A voice or face model, and the recordings used to make it, are destroyed within 30 days after:

- you withdraw your release;
- your seat ends;
- you ask.

They are destroyed in any case no later than 3 years after your last interaction with the Service.

If you leave a brokerage, your likeness leaves with you, and the brokerage cannot keep using it.

### 7. AI in advertising

An image or video of a property is labeled "Digitally altered" if it was changed by AI or any other tool beyond ordinary adjustments. Ordinary adjustments are changes of lighting, white balance, color, angle, straightening, cropping or exposure. Virtual staging, removed objects, a replaced sky or added landscaping are not ordinary.

The label sits on or beside the altered image, or on the altered shot in a video. It comes with a link or QR code to the unaltered original.

AI-written advertising follows the Fair Housing Statement and your state's advertising rules, and you review it before it is published.

### 8. Our rights

We may suspend an AI feature, or a likeness, that is used in breach of these rules or the law.
<!-- PUBLIC TEXT END -->

## Clause map

| ID | Clause | Where it shows | Owner manager | Today |
|---|---|---|---|---|
| PL-07-01 | §2 an AI never accepts or signs for a person | `lib/legal/subscription-agreement.ts::clickwrapRefusal` and the AI tool census in `scripts/wave159-l-guard.ts` | `compliance_officer` | Present |
| PL-07-02 | §3 the record of consequential actions | `lib/kernel/action-ledger.ts` | `compliance_officer` | Present |
| PL-07-03 | §5 AI voice calls need prior express consent | `lib/kernel/compliance/require-contact-consent.ts` | `compliance_officer` | Present — consent wordings held |
| PL-07-04 | §6 four separate likeness permissions and withdrawal | `docs/legal/drafts/v2026-12-04/06-AI-AND-AUTOMATION-DISCLOSURE.md` (Part B) | `compliance_officer` | Partial |
| PL-07-05 | §2 nothing model-authored reaches a licensed appraiser; the Service blocks it | `docs/legal/drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md` (rule); block per clearance memo string B-34 | `compliance_officer` | Not verified |
| PL-07-06 | §4 AI disclosure at the start of every AI call and chat | `lib/communication/call-disclosures.ts::withAiCallDisclosures` and `lib/communication/call-disclosures.ts::ensureAiDisclosure` | `compliance_officer` | Partial — calls disclose; the brokerage name, the callback number and the chat label are clearance memo strings B-10 to B-12 |
| PL-07-07 | §5 voice messages: identity, callback, fixed wording, toll-free opt-out where required | `lib/voice/render-voice-drop.ts::renderVoiceDrop`, `lib/voicedrop/orchestrate-voicedrop-send.ts`; the campaign-drop hold of lane LP1 on the integration branch (`lib/communication/call-disclosures.ts` CAMPAIGN_DROP_HOLD_IN_FORCE) | `compliance_officer` | Partial — joins at integration: LP1's hold keeps every ringless drop and every marketing voicemail back for good, because there is no toll-free line (owner ruling relayed 2026-12-31); the widening to non-marketing messages left under an exemption is clearance memo string B-11. No hold is in this worktree |
| PL-07-08 | §6 destruction within 30 days after the purpose ends, and within 3 years of the last interaction | none — clearance memo string B-31 | `compliance_officer` | Missing |
| PL-07-09 | §7 "Digitally altered" label on or beside the image, with the original linked | `remotion/components/EndCard.tsx` (end card) and the listing photo pipeline | `compliance_officer` | Missing — clearance memo strings B-41 and B-42 |

## Sources (read 2026-12-30 for this revision)

- Federal Communications Commission, Declaratory Ruling, FCC 24-17, CG Docket No. 23-362 (adopted February 2, released February 8, 2024), read 2026-12-30. It holds that AI-generated voices are "artificial" voices under 47 U.S.C. § 227(b), so consent, identification and opt-out rules apply.
- FCC 22-85 (87 FR 76425, effective November 21, 2022): a ringless voicemail to a wireless number is a call needing consent.
- 47 C.F.R. § 64.1200, read on eCFR 2026-12-30:
  - (b)(1) identity at the start, with the registered name;
  - (b)(2) a callback number that takes do-not-call requests in business hours, and is not the dialer's number;
  - (b)(3) an automated opt-out within two seconds of the identification, in marketing calls and in calls made under a residential-line exemption, and a toll-free number reaching it when such a message is left in a voicemail box (re-read on law.cornell.edu 2026-12-30).
- McLaughlin Chiropractic Associates v. McKesson Corp., 606 U.S. 146 (2025): district courts are not bound by the FCC's interpretations. Read as a reason to meet the statute's text and the rules together.
- Utah Code § 13-77-103 and § 13-77-104 (read 2026-12-30): disclose generative AI when asked, disclose "high-risk" interactions in regulated occupations prominently at the start, and a safe harbor for clear disclosure at the outset and throughout. Citation corrected from "§ 13-75", which was not found.
- Cal. Bus. & Prof. Code §§ 17940–17943 (bot disclosure). Colorado SB 24-205; its delayed effective date was not re-read 2026-12-30 (unverified).
- Cal. Bus. & Prof. Code § 10140.8 (AB 723, effective January 1, 2026), read 2026-12-30: digitally altered images in advertising carry a statement and a link to the unaltered image, on or adjacent to the image. Ordinary adjustments are excluded. Applied here as the national floor.
- Illinois BIPA, 740 ILCS 14/10 and 14/15 (written release, retention schedule, no sale); its 2024 amendment adding electronic signatures to "written release". The statute site failed to load 2026-12-30 (unverified). Texas Business and Commerce Code § 503.001 and Washington RCW 19.375 (not re-read).
- Tennessee Code Annotated § 47-25-1101 et seq. (ELVIS Act, 2024); California Labor Code § 927 and Civil Code § 3344.1 (digital replicas). Not re-read 2026-12-30.
- Truth in Lending Act § 129E and 12 C.F.R. § 1026.42 (appraiser independence). Not re-read 2026-12-30.

## Questions for counsel — answered 2026-12-30

1. **Are AI-voice calls to a person who called the brokerage first, about their own request, "informational" calls needing only prior express consent? How should the wording separate them from marketing calls?**
   - **Answer.** Yes, within the scope of the request. A person who gives a number and asks to be called back consents to calls about that request. The call may not market anything beyond it. Because courts now read the statute for themselves (McLaughlin), the product relies on the form's service box (Box A), not on implied consent alone.
   - **Wording.** The separation is by purpose. Box A covers "about my request" and never says marketing. Box B is the separate marketing consent. §5 here and document 09 Part B carry it.
2. **Does a written release in the Service (typed name and checkbox) satisfy the biometric statutes, or must it be a signed paper document?**
   - **Answer.** It satisfies them if it is a real electronic signature: a release screen of its own, the full release text, a typed full name, an unchecked box, and a receipt. E-SIGN gives that signature legal effect. Illinois' 2024 amendment brought electronic signatures within "written release" (not re-read). Texas and Washington ask for consent, not a particular form.
   - **Wording.** §6: "You sign it in the Service with your typed name", with the release's four statements.
3. **Is it enough to state the owner's rule that nothing model-authored reaches a licensed appraiser, or must the Service block it?**
   - **Answer.** Block it. The rule protects appraiser independence (TILA § 129E). A stated rule that the product does not enforce is the failure the owner's ruling on appraiser messages (repository working rules, product rulings) exists to prevent.
   - **Wording.** §2 adds "The Service blocks a message to an appraiser unless a person wrote it." The product change is clearance memo string B-34.
