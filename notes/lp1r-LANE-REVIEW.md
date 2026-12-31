**Verdict: NOT YET.** Two of the nine must-pass items fail (F2 and #9), test:wave160-f3 is now red, and I found five more P1 defects. Code references are in the lp1 worktree at 83dff11c5. Everything below is SIMULATED.

**Must-pass**
1. **F1: PASS.** `opt-out-writer.ts:210`. The guard's control (guard :187) goes red when the gate is removed.
2. **F2: FAIL.**
   - The brief's three phrasings stop. A refused write on both tenant transports promises nothing and files the exception.
   - The detector (`opt-out-utils.ts:37-39`) misses 10 of my 15 phrasings, for example "I don't want any more calls", "put me on your no-call list" and "stop bothering me".
   - 18 of 21 everyday phrases trigger, for example "don't text me the address, email it" and "don't call me before 10". "Do not reach out to the seller yet" stops every channel and sets do-not-call.
   - `claimsRemoval` (:44) misses 13 of 15 removal claims, for example "We'll take you off our list" and "Your request is recorded".
   - On the platform line (turn :57, relay :60) the caller hears "a team member will confirm it" and nothing is filed. A model claim it misses is spoken word for word. `platform-reception.ts:165` still tells the model "their request is recorded".
3. **F3: PASS.** `reception-brain.ts:274`, with a working control.
4. **F4: PASS.**
   - I drove the writer into the gates. After a stop, a person's dial to an open-deal party passes both gates. With no deal it is refused, and an AI call is refused.
   - The warning names 2026-12-20 and 12 Oak St. Warn then acknowledge places one leg; declining the confirm places none.
   - Refusing the copilot dial is the right default, because a person must read the warning. Its message reads like an instruction, though; it should say "Not dialed".
   - Any all-channel stop, including F2's false positives, also blocks the open-deal dial.
5. **State rows: PASS.**
   - FL, OK and MD are refused at 20:30 and 07:30. TX is refused at 07:30 and open at 20:30; TX Sunday 10:00 and 11:45 are refused.
   - A state with no row gets the federal floor and is logged "no state rule on file". An unverified address in a FL+TX tenant gets 9 a.m.–8 p.m. with Sunday from noon, and a 305 number in a NY tenant is not pulled into Florida.
   - The Panhandle at 07:30 Central and El Paso at 07:30 Mountain are both refused.
   - The old session's replay shows the FL, MD and TX texts were read; I did not see Oklahoma's.
   - `tcpa-gate.ts:173` now uses `deriveTenantJurisdictions`, but its loader (:158) still reads its own tables (P2).
6. **Held-drop loop: PASS on the main journey; two edges fail (P2).** With no releaser, the item has no owner and no ledger row for 72 hours (`held-drop-exceptions.ts:76`). An unreadable list at open creates a duplicate item (:71). Nothing releases.
7. **Florida limits: PASS.** The 8 p.m. end, the 3-call cap, the campaign hold and the per-brokerage stop scope all hold.
8. **Key 9: PASS on tenant lines.** It is a stop: it writes through `honorSpokenStop`, then confirms. The only other key is "Press 1" on the agent's whisper leg, so nothing collides.
9. **FAIL.** `call-compliance.ts:74,207-208` is Florida-only. A verified OK address with an explicit Pacific zone is ALLOWED at 20:30 Central.

**Coverage lost; restore it**
- Old checks (replay calls 2, 27 and 36):
  - The turn-route refused-claim and model-claim checks; the relay half is kept.
  - "No single-state branch".
  - A no-row state refused at 21:30, plus its "silence about the missing row" control.
  - "An area code never establishes the state" for an unverified address.
  - The "tenant's rows ignored" and "no state rows applied" controls.
  - The loop controls: "no dedupe", "never escalates", "nothing closes", "a refused campaign read reads as cancelled".
  - "A spoken unsubscribe stops calls and texts, not e-mail".
- Built but never asserted:
  - The outbound-route hold and the platform-line wording.
  - The confirm dialogs and the server action passing the warning through.
  - The companion's key-press forwarding: only a text check (:183).
  - The stop's action-ledger row.
  - Wrong seat, AI-off and expired-request cases for the loop.
- Hygiene:
  - Waypoint pins at guard :268 and :281.
  - Unstripped source scans at :183 and :332.
  - Absence checks with no control at :144, :215 and :326.
  - The labels "ASSERTION / ANCHOR / PIN MOVED" are not among the allowed three.
  - `call-compliance.ts:164` names `jurisdiction-engine.ts`, which does not exist.

**New findings**
- **P1, OBSERVED: wave160-f3 is red (57 passed, 1 failed).** Commit 83dff11c5 rewrote the companion's `askApp({ ...session,` line, so f3's control has nothing to mutate.
- **P1, OBSERVED: any key except 9 on a tenant call hangs up** with "call back any time. Goodbye!" (`turn/route.ts:104`, `reception-brain.ts:354`).
- **P1, OBSERVED: a telemarketing call answered "unknown" is hung up silently and recorded as "voicemail"** (`outbound/route.ts:96`). A transactional "unknown" gets the opener. INFERENCE: hanging up silently on a live answer is an abandoned call under 64.1200(a)(7). Hold only machine and fax answers.
- **P1, OBSERVED: the text door is a second STOP vocabulary.**
  - A texted "STOP" stops every channel and sets do-not-call.
  - A texted "stop texting me" stops texts only, so automated calls continue. This contradicts OI-W160-10.
- **P1, OBSERVED: the voicemail speaks consent wording that is still a draft held for counsel** (`twilio-outbound.ts:98`, `consent-component.ts:431,556`). The approval hash covers only `template`, so the voicemail words can never be approved.
- **P2, INFERENCE:** the autonomy gate writes its release receipt before the hold (`orchestrate-voicedrop-send.ts:282` vs :315). A held drop counts against the daily cap.
- **P2, OBSERVED:** the hand-dial ledger row does not record the acknowledgement, the stop date or the deal (`twilio-outbound.ts:442`).
- **P2, OBSERVED:** a caller with no record who says "do not contact me" hears "we won't contact you again", but only phone and text are saved.

**Guard lines** (each run under the lock):

| Guard | Passed | Failed |
|---|---|---|
| wave160-lp1 | 73 | 0 |
| voice-lane | 151 | 0 |
| wave159-tw | 196 | 0 |
| wave159-e1 | 282 | 0 |
| wave159-al | 259 | 0 |
| wave160-f1 | 42 | 0 |
| **wave160-f3** | 57 | **1** |
| doc-kernel | 267 | 0 |
| contact-channel | 62 | 0 |
| outbound-call-gates | 58 | 0 |
| law-rule-healing | 52 | 0 |

Probes are in `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r/`: `p1-detector.ts`, `p2-routes.ts` and `p3-states.ts`, with their output in `out_p1-detector.log`, `out_p2-routes.log` and `out_p3-states.log`.

**Evidence label: SIMULATED** (in-memory database, stubbed Twilio). Not checked: live Twilio, the rendered confirm dialogs, the shape of Twilio's key-press message, and Oklahoma's primary text.