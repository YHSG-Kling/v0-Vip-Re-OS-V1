> **DRAFT — NOT IN FORCE — requires review by licensed counsel**
>
> **DRAFT — OWNER AND QUALIFIED LEGAL COUNSEL REVIEW — NOT APPROVED FOR USE**

# AI & Automation Disclosure (AI-written content, AI voice, digital avatars and voice clones, human review, appraiser independence)

Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-06 · Wave 159, lane 159L · Written against commit `55dac3d38`

**Status.** HELD for licensed counsel. Not published.

**Relationship to existing text.** The subscriber-facing AI terms already exist: Packet 2 (`docs/legal/PACKET-2-AUTONOMOUS-AI-OPERATIONS-AND-AUTHORITY-SCHEDULE.md`) sets what the AI managers may do and Packet 4 Part D covers AI processing of personal information. This draft does not restate them. It is the **public-facing disclosure** both lack: Part A for consumers on a subscriber's sites and calls, Part B for agents who create a digital avatar or voice clone of themselves. The exact consent and call-opening sentences stay in their stores and are referenced by key, never copied: `ai_voice_call_disclosure` and `voice_clone_owner_consent` in `lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_STORE`, and the agent's attestation in `lib/did/contract.ts::VOICE_CONSENT_WORDING`.

## In plain English

- Some emails, texts, chat answers, calls and videos are written or spoken with AI. We say so where you meet it.
- An automated phone assistant tells you at the start that it is automated and uses an AI-generated voice, and lets you ask for a person or say "stop calling".
- A video showing an agent's face or voice made with AI is labeled, and the agent agreed to it in writing. An agent can only ever clone their own voice, never anyone else's.
- A licensed person is responsible for what is sent to you. AI does not decide who can buy, sell or rent a home.
- Nothing sent to a licensed appraiser is written by AI.

## Variables

| Variable | Meaning | Status |
|---|---|---|
| `[[BROKERAGE_LEGAL_NAME]]` | The subscriber publishing Part A. | PER-SUBSCRIBER |
| `[[AGENT_NAME]]` | The agent whose likeness or voice is used (Part B and the video label). | PER-USE |
| `[[DISCLOSURE_EFFECTIVE_DATE]]` | Effective date. | PER-PUBLICATION |
| `[[AI_CONTACT_EMAIL]]` | Where a consumer asks for a person to review something automated. | PER-SUBSCRIBER |
| `[[BIOMETRIC_DESTRUCTION_DAYS]]` | Destruction deadline for voice and likeness data (shared with draft 04). | OPEN |
| `[[CALL_RECORDING_NOTICE]]` | Whether calls are recorded, and the state-law notice if they are. | OPEN |

## Part A — Consumer disclosure (published by the subscriber)

*Effective `[[DISCLOSURE_EFFECTIVE_DATE]]`.*

### A.1 Where we use AI and automation

`[[BROKERAGE_LEGAL_NAME]]` uses automated tools, including AI, to: draft emails, texts, social posts and property descriptions that our agents review under our rules before they are sent; answer common questions in chat and by phone; sort and prioritize inquiries; schedule appointments; read documents to fill in forms; produce videos in which an agent's digital likeness or voice speaks; and show home value and cost estimates from outside data sources.

### A.2 How you will know

- **Chat and phone.** An automated assistant says it is automated when the conversation starts and again if you ask. On a call it also says it uses an AI-generated voice, offers a person, and accepts "stop calling" as a request never to call that number again. `[[CALL_RECORDING_NOTICE]]`
- **Videos.** A video that uses an agent's AI-generated likeness or voice is labeled on screen and in its caption, for example: "This video uses an AI-generated likeness and voice of `[[AGENT_NAME]]`, made with their permission."
- **Written content.** Messages drafted with AI are sent in a licensed agent's or the brokerage's name, and that person or the brokerage is responsible for them.

### A.3 What AI never does here

- It never decides whether you can see, buy, sell or rent a home, or on what terms.
- It never uses race, color, religion, sex, disability, familial status, national origin, or any other characteristic protected where you live, or a stand-in for one. Our writing tools are given fair-housing rules before they write, not only checked afterwards.
- It never writes anything sent to a licensed appraiser.
- It never claims to be a person when you sincerely ask.

### A.4 Asking for a person

You can ask for a person at any time in chat or on a call, or at `[[AI_CONTACT_EMAIL]]`, and you can ask a person to review and correct anything an automated tool did with your information (draft 04 §1.9).

### A.5 Calls with AI-generated voices

We place a marketing call that uses an artificial or AI-generated voice only to a number whose owner gave us prior express written consent for such calls, through the separate consent box on our forms (draft 07). Informational calls about a request you made follow the consent you gave for that request.

## Part B — Agent likeness and voice-clone disclosure (for the agent, before any recording)

### B.1 Four separate permissions

The product keeps four kinds of consent apart, and one never stands in for another (`lib/did/contract.ts::CONSENT_KINDS`): the agent's own consent to clone their voice and likeness; a contact's consent to be contacted; a contact's consent to marketing calls and texts; and a site visitor's privacy choices. An agent's consent to their own clone says nothing about whom it may call.

### B.2 What the agent is told before recording

Before an agent records a voice sample or a consent video, the Service shows, in writing: what is collected (voice recordings, the consent recording, images or video of their face, and the voice or avatar model made from them); which uses they are turning on, each chosen separately (`lib/did/contract.ts::CLONED_VOICE_USES`: video narration, presentation clips, marketing reels, stand-alone speech, phone assistant calls, a live avatar agent); who builds and stores the model; that it is never sold; how long it is kept and when it is destroyed (`[[BIOMETRIC_DESTRUCTION_DAYS]]` days after consent ends — see draft 04 §2.5); and how to revoke.

### B.3 Proposed written release (next version of the agent attestation)

> **Drafting note.** The current attestation is `voice-consent-2026-11-30.pending` in `lib/did/contract.ts::VOICE_CONSENT_WORDING`, held. The text below is proposed as its next version for counsel. On approval it replaces the attestation there, under a new version label, and is hashed and approved through the store's rule; it is never shown from this file.

"I am `[[AGENT_NAME]]`. The voice and face I am recording are my own. I agree that my brokerage's software provider and the voice and video providers it names may use these recordings to build a digital model of my voice and appearance, and may use that model only for the uses I have switched on, in content my brokerage and I approve. I understand that some states treat voice recordings and voice models as biometric information. I have been told how long they are kept and when they will be destroyed. I can switch any use off, or withdraw this permission completely, at any time in my settings; when I do, no new content will be made with my likeness or voice, and the recordings and model will be destroyed as described. This permission is not a condition of my license, my brokerage relationship or my compensation."

### B.4 The provider's own words

Some providers require their own consent words, recorded or attested exactly as they publish them. Those words are the providers', are quoted verbatim and versioned in `lib/did/contract.ts::VOICE_CLONE_PROVIDER_REQUIREMENTS`, and are never edited by the platform or by this draft. One provider refuses to clone another person's voice even with that person's consent, and the Service shows that provider's sentence when it refuses (`lib/did/contract.ts::DELEGATED_PVC_REFUSAL`). The instant-clone attestation path remains held by owner decision (`lib/did/contract.ts::IVC_OWNER_DECISION`).

### B.5 Only your own voice and face

An agent may create a clone only of themselves. No one may clone a client's, a colleague's or a public figure's voice or face through the Service. Where a clone is unavailable, the Service uses a standard AI voice and says it is not the agent's own (`lib/did/speech-route.ts::NEUTRAL_STOCK_VOICE_LABEL`).

### B.6 Withdrawal and leaving the brokerage

Withdrawing consent, or leaving the brokerage that used the clone, stops every use the brokerage controlled (`lib/did/voice-consent.ts::revokeClonedVoiceEverywhere`). Content already published with the agent's approval is not recalled automatically; the agent may ask the brokerage to take it down.

### B.7 Contracts that ask for a digital replica

A brokerage's agreement with an agent must not require the agent to allow a digital replica of their voice or likeness as a condition of affiliation, and any clause that grants such a right must describe the intended uses specifically.

## Part C — Rules the product holds (not published text)

1. **Human review.** Packet 2 sets which AI actions need a person's approval; every consequential action leaves evidence of who approved it (`lib/kernel/action-ledger.ts::withActionLedger`).
2. **Compliance-first writing.** Fair-housing rules are in the writing instructions, not only in the after-the-fact scan. A warning passes through to the reviewer; only a hard fair-housing flag stops the content and sends it to a person (`lib/compliance-rules/fair-housing-patterns.ts::detectFairHousingViolations`).
3. **Appraiser independence.** Anything reaching a licensed appraiser must not be model-authored (`lib/vendors/appraiser-independence.ts::APPRAISER_INDEPENDENCE_RULE`, enforced by `lib/vendors/appraiser-independence.ts::appraiserPacketSendVerdict`).
4. **Truthful claims about AI.** Neither the platform nor a subscriber may advertise that AI "does everything", is "fully autonomous", replaces licensed people, or guarantees an outcome. Claims about what AI does must match what it does. (The copy audit filed with this lane found no such claim in displayed text; its blind spots are listed in the lane report.)
5. **Cloned-voice gate.** A cloned voice speaks only when the owner's consent covers that use (`lib/did/speech-route.ts::gateClonedVoice`).

## Code this draft describes

- `lib/kernel/compliance/consent-component.ts::CONSENT_WORDING_STORE` — holds `ai_voice_call_disclosure` (the call opening) and points to the agent attestation.
- `lib/did/contract.ts::VOICE_CONSENT_WORDING`, `lib/did/contract.ts::CLONED_VOICE_USES`, `lib/did/contract.ts::CONSENT_KINDS`.
- `lib/did/voice-consent.ts::recordVoiceConsent` and `lib/did/voice-consent.ts::readVoiceConsent` — the consent record.
- `lib/did/consent.ts` — the provider consent video record for a likeness.

## Sources (retrieved 2026-12-04)

- FCC Declaratory Ruling FCC 24-17 (February 8, 2024): AI-generated and cloned voices are an "artificial voice" under the TCPA, so the TCPA's consent rules for artificial-voice calls apply — retrieved 2026-12-04 (the FCC document page refused automated retrieval; content confirmed through search results).
- Tennessee ELVIS Act (2024), New York digital replica contract law (S.7676B, effective January 1, 2025), California AB 2602 and AB 1836 (2024) — retrieved 2026-12-04 through public summaries.
- Illinois Biometric Information Privacy Act, 740 ILCS 14 — statute known; not re-fetched.
- California bot disclosure law, Cal. Bus. & Prof. Code §17940 et seq. — not re-fetched.
- Colorado's 2026 automated-decision act (effective January 1, 2027) and the California automated-decision rules (compliance from 2027) — retrieved 2026-12-04; see draft 04.
- FTC Act §5 (deceptive claims about AI) — not re-fetched.

## Questions for counsel

1. Is the call opening in the store entry `ai_voice_call_disclosure` sufficient under FCC 24-17 and the state laws that require AI disclosure on calls?
2. Does the B.3 release meet the written-release requirement of the Illinois act and the comparable Texas and Washington laws for voice models?
3. Is B.7 needed in the platform's terms, in the brokerage's independent contractor agreement, or both, given the New York and California digital-replica contract laws?
4. Should the on-screen label in A.2 be mandatory on every avatar video regardless of state, and in what minimum size and duration?
5. Is a lead priority score a "consequential decision" or "significant decision" under the Colorado or California rules when it only orders follow-up?
