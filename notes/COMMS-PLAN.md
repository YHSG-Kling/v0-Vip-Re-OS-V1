# COMMS plan: voicemail drops and Twilio additions (owner approved 2026-12-30)

The owner approved the plan on 2026-12-30: "Approve the plan" / "but note that this os covers all of the us not just florida".

This document was rewritten on 2026-12-30 after the container change lost the original. The content is the approved plan as summarized at the time.

It is the brief for lane COMMS-X, which starts once LP1 is integrated.

## National scope
- Every rule is a federal floor plus state rows in `lib/compliance-rules/law-rule-registry.ts`.
- No single-state branch.
- A state with no row reads "no state rule on file".
- Proof always runs a Texas tenant beside a Florida tenant.

## Three kinds of voicemail drop
1. **Deal-update drops** go first. These go to the parties of an active transaction: a closing date moved, a document is ready to sign, an inspection is booked. They are informational, and consent and STOP still apply.
2. **Service drops**, such as an appointment reminder. These are informational and need prior express consent.
3. **Marketing or campaign drops** need prior express WRITTEN consent (47 CFR 64.1200(a)(2)/(a)(3)).
   - They stay HELD until the shared toll-free opt-out line is live.
   - LP1 already queues each held campaign as an exception-centre item.

## Consolidate the drop path
- The ringless vendor path (`lib/voicedrop/orchestrate-voicedrop-send.ts`) has never been live: `VOICEDROP_API_KEY` was never set, and a lead never gets a drop.
- Consolidate it onto Twilio answering-machine detection, which is the survivor. The leg in `lib/voice/twilio-outbound.ts` and `lib/providers/twilio/client.ts` plays `renderVoiceDrop` when a machine answers.
- Tombstone the vendor path, naming the survivor at file:line.
- The FCC's ringless-voicemail-is-a-call ruling (2022) was not re-verified. Counsel should confirm it.

## Federal rules every drop meets (64.1200, eCFR text downloaded 2026-12-22)
- **Identity:** the caller's identity at the start (b)(1).
- **Callback number:** included (b)(2).
- **Opt-out:** for telemarketing, an automated opt-out (b)(3). On a voicemail, this means a toll-free number that reaches the automated opt-out and records to the do-not-call list.
- **Calling hours:** 8 a.m. to 9 p.m. at the called party's location (c)(1), plus stricter state rows.
- **Unanswered calls:** never disconnect before 15 seconds or 4 rings (a)(6).
- **Abandonment:** at most 3% of live-answered calls per 30-day campaign (a)(7). An abandonment meter auto-pauses the campaign at the threshold. Pausing is a protective action.

## The shared toll-free opt-out line
- One platform toll-free number, configured once and shared by every brokerage.
- **The voice menu:** the caller presses 1 or says "stop". Their number is opted out of automated calls and texts from EVERY brokerage that dropped a voicemail to it in the last 90 days.
- **Another phone:** the caller can enter that number on the keypad, then confirm it by voice.
- **Evidence:** every opt-out leaves an evidence row with the time, the number, the brokerages covered and a recording reference. It is recorded through the one STOP vocabulary and the one opt-out writer.
- **Refused writes:** if the write is refused, the line never claims the removal was saved. It says a person will confirm the request, and files the exception.
- **Campaign drops** release only when the line is live and the campaign has written consent on file.

## Twilio additions, in priority order
1. **Branded calling, SHAKEN/STIR and Voice Integrity.** Onboard through Trust Hub (direct, subaccount or ISV guides).
2. **Reassigned-number check.** Use Lookup v2 with `Fields=reassigned_number` and `LastVerifiedDate`; it is US only and needs carrier registration.
   - Today `tcpa-gate.ts` blocks `phone_status === 'reassigned'`, but nothing sets that status from a lookup. Wire the lookup to set it.
   - Test magic numbers: +12345678904 returns yes, +12345678900 returns no.
3. **Messaging Service with branded links and click tracking.** This is the Engagement Suite. It needs a Twilio Organization and an owned domain, and there is no `messagingServiceSid` in the code today.
4. **Wire-fraud defense.** Use Verify plus a SIM-swap check before any wiring-instruction change is confirmed by phone.
5. **RCS pilot.** A branded sender with rich cards, a carousel and suggested actions, falling back to SMS through the Messaging Service. Onboarding takes 4–6+ weeks per brokerage, which is an owner action.
6. **Call-analysis extension** on Voice Intelligence (`lib/voice/call-analysis.ts`).

Skip TaskRouter and Flex: the existing routing survives.

## Proof
- **SIMULATED:**
  - each drop kind;
  - the toll-free journey, including another-phone entry and a refused write;
  - the abandonment auto-pause;
  - the reassigned-number block.
- **Adverse cases:** wrong seat, revoked consent, a duplicate callback, provider failure, AI off.
- **National:** a Texas tenant beside a Florida tenant.
