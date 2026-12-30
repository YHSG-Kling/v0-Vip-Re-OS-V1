> **DRAFT — NOT IN FORCE — requires review by licensed counsel** · **DRAFT — NOT COUNSEL-APPROVED**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# AI, Voice-Clone and Likeness Rules

Version: v2026-12-29-draft · Document ID: VIP-LEGAL-W159-SUB-07-R1 · Document key: `ai_voice_likeness_rules` · Company: VIPAgents.ai · Wave 159, lane 159L (resumed) · Written against commit `bad8b8671`

**Revision.** Rebuilt 2026-12-30 (wave 160, lane LP2) from the served 2026-12-07 text, the packet's corrections and the code as it stands. It is NOT the revision that was lost. The served text is unchanged. No citation was re-read.

**Status.** HELD for licensed counsel. Part of the Terms acknowledgment at sign-up. No approval record type exists for it yet; the owner SQL packet `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (NOT APPLIED) proposes one.

**Consolidates.** Packet 2 (`docs/legal/PACKET-2-AUTONOMOUS-AI-OPERATIONS-AND-AUTHORITY-SCHEDULE.md`), which keeps the gate-by-gate authority schedule, and `docs/legal/drafts/v2026-12-04/06-AI-AND-AUTOMATION-DISCLOSURE.md` Parts A–B, which keep the consumer disclosure and the agent's likeness release.

## In plain English

The Service has AI assistants that can act, not only suggest. These rules say what they may do alone, what always needs a person, and what they never do — above all, an AI never signs, accepts or agrees to anything for a person. They also cover AI and artificial voices on calls (which the Federal Communications Commission treats as "artificial" voices needing prior consent), and voice clones and video likenesses, which may be made only of the person who is using them, with that person's separate permissions, and are deleted when those permissions are withdrawn.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[EFFECTIVE_DATE]]` | Date the approved version takes effect | Set at approval |
| `[[AI_DISCLOSURE_RULE]]` | State-specific AI disclosure requirements | Owner decision D17 — counsel supplies |
| `[[VOICE_DATA_RETENTION_DAYS]]` | Days a voice or face model is kept after permission is withdrawn or the account ends | Owner decision — open |
| `[[BIOMETRIC_CONSENT_STATES]]` | States whose biometric laws need a written release before a voice or face model is made | Counsel — open |

## Public text

<!-- PUBLIC TEXT BEGIN -->
**DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

Version v2026-12-29-draft. Effective date: [[EFFECTIVE_DATE]].

### 1. What the AI assistants do

The Service includes AI assistants that draft messages and documents, organize records, answer questions and carry out tasks for your business. Each one works at an authority level you set. Anything consequential — a message to a person who has not asked for it, a spend, a change to a transaction, anything that leaves your business — either stays within limits you approved in advance or waits for a person to approve it. You can pause an assistant, lower its authority or turn its autonomy off at any time.

### 2. What an AI assistant never does

An AI assistant never:

- signs, accepts or agrees to any contract, consent, disclosure or other legal document for a person, or treats its own proposal or a draft as something a person signed;
- spends money beyond the limits you set;
- claims to be a person when someone asks whether they are talking to a person or an AI;
- steers anyone toward or away from a home or a neighborhood because of a characteristic protected by fair housing law;
- writes anything that is sent to a licensed appraiser.

### 3. A record of what happened

For every consequential action, the Service records who or what started it, why, the evidence it relied on, which rule allowed it, which tool and provider carried it out, what it cost and what happened. You can read the record.

### 4. Telling people they are dealing with AI

Chats, calls and messages handled by an AI assistant say that an AI is involved, at the start and whenever someone asks. State rules may add requirements: [[AI_DISCLOSURE_RULE]]. A person can always ask for a human.

### 5. AI and artificial voices on calls

A call that uses an AI-generated, cloned or prerecorded voice is a call with an "artificial or prerecorded voice" under the Telephone Consumer Protection Act. It may be made only to a person who gave prior express consent — prior express written consent for a marketing call — and it must identify the business at the start and offer a way to opt out. The Calling and Texting Consent Terms apply.

### 6. Voice clones and video likenesses

You may create an AI voice or video likeness only of yourself. You may not create one of any other person, living or dead, including clients, colleagues or public figures. Before a likeness is made, you give four separate permissions, each of which you can refuse: to create it, to use it in recorded marketing, to use it in live conversations, and to keep it. Where a state law treats a voice print or face model as biometric information, a written release is required first: [[BIOMETRIC_CONSENT_STATES]]. You can withdraw any permission at any time; the likeness then stops being used, and it is deleted within [[VOICE_DATA_RETENTION_DAYS]] days. If you leave a brokerage, your likeness leaves with you; the brokerage cannot keep using it.

### 7. AI in advertising

Images and video made or altered with AI are labeled as such where the change matters to a buyer or seller, such as virtual staging. AI-written advertising follows the Fair Housing Statement and your state's advertising rules, and you review it before it is published.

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
| PL-07-05 | §2 nothing model-authored reaches a licensed appraiser | `docs/legal/drafts/v2026-12-04/14-ESTIMATE-AVM-AND-CLOSING-COST-DISCLAIMERS.md` | `compliance_officer` | Not verified |

## Sources (cited 2026-12-07 from the lane's reading; counsel confirms current text)

- Federal Communications Commission, Declaratory Ruling, FCC 24-17, CG Docket No. 23-362 (released February 8, 2024): AI-generated voices are "artificial" voices under 47 U.S.C. § 227(b).
- 47 C.F.R. § 64.1200(b) (identification and opt-out in artificial or prerecorded voice messages).
- California Business and Professions Code §§ 17940–17943 (bot disclosure); Utah Code § 13-75 (Artificial Intelligence Policy Act; counsel confirms the recodification from 13-72); Colorado Senate Bill 24-205 (effective date delayed to June 30, 2026; counsel confirms).
- Tennessee Code Annotated § 47-25-1101 et seq. (Ensuring Likeness, Voice, and Image Security Act of 2024); California Labor Code § 927 and Civil Code § 3344.1 (digital replicas); New York digital replica provisions.
- Illinois Biometric Information Privacy Act, 740 ILCS 14; Texas Business and Commerce Code § 503.001; Washington RCW 19.375.
- Packet 2 and the draft v2026-12-04/06, read at commit `79b5b19e5`.

## Questions for counsel

1. §5: are AI-voice calls to a person who called the brokerage first, about their own request, "informational" calls needing only prior express consent, and how should the consent wording separate them from marketing calls?
2. §6: does a written release in the Service (typed name and checkbox) satisfy the biometric statutes, or must it be a signed document?
3. §2: the owner's rule that nothing model-authored reaches a licensed appraiser — is it enough to state it, or must the Service block it technically before publication?
