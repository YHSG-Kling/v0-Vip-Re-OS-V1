# LP1 r5 re-review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** All six guards I ran are green, and every LP1 item from the last review is fixed. Two P1 scope defects remain, plus a P1 conflict with a migration already applied live (m1347). Everything below is SIMULATED.

**Must-pass**
1. **Prior findings: PASS.** I re-ran last round's probes on 1adca2d48:
   - The detector now catches 18 of 18 stops, fires on 0 of 21 everyday phrases, and catches 0-missed of 15 removal claims.
   - Oklahoma with a Pacific zone is refused. A key other than 9 re-prompts. An "unknown" answer hears the opener.
   - The held-drop edges are fixed, and wave160-f3 is green.
   - One remark is still open (P2): the copilot's refusal still reads like an instruction instead of saying "Not dialed".
2. **STOP scope: FAIL.**
   - These pass: a texted STOP blocks texts and calls with `opted_out_at` unstamped; WhatsApp blocks texts and calls; a social DM blocks everything; a second STOP leaves the list at 2 rows.
   - P1 OBSERVED: "unsubscribe me from your emails", texted or spoken, blocks texts, calls and email and stamps `opted_out_at`. The cause is the pattern at `opt-out-utils.ts:59`.
   - P1 OBSERVED: any email-only ask texted to the platform number goes on the platform list as `explicit_opt_out` (`inbound-optout/route.ts:147`; `providers/inbound/route.ts:136` does the same). Every tenant's texts, calls and email to that number are then refused, and the reply says "no more messages from this number".
   - P2 OBSERVED: after a WhatsApp STOP, the open-deal hand dial is refused. The stop's source `inbound_social` is not in `STOP_REQUEST_SOURCES` (`active-representation.ts:258`).
   - Before m1602 is applied it fails closed, but the report is not honest. Nothing writes `sms_stop`: `sms-inbound.ts:55` still passes `explicit_opt_out`, so applying m1602 changes nothing.
   - P1 INFERENCE: the widening branch (`suppression-list.ts:148-153`) updates `reason`, which m1347's trigger refuses live (`m1347:107-123`, applied 2026-12-16). The guard check at `wave160-lp1-guard.ts:466-472` passes only because its stub allows the update.
3. **One detector: FAIL (P2 OBSERVED).**
   - `stopRequestChannels` keeps its own list of words meaning "everything" (`opt-out-utils.ts:178`: dnc, from everything, unsubscribe all, stop all). "DNC" alone is not a stop, but "stop texting me. DNC" stops every channel.
   - The writer keeps a third such list (`opt-out-writer.ts:339`).
   - The check for which channels the words name (`:186-200`) duplicates EMAIL_STOPS/MAIL_STOPS (`:44-45`). That duplication is why the two disagree on the email phrase above.
   - There is no tombstone for LVC's list.
   - The lane moved the list and the detector, which left three tombstones stale: `ingest-message-service.ts:116` and `kernel/ai-isa.ts:1293` say `:22` (now `:33`), and `webhooks/inbound-suppression/route.ts:26` says `:30` (now `:135`).
4. **Calls: PASS.**
   - The opener gives the business, the AI voice, the number and how to stop, then the recording notice.
   - A call with no callback number is refused (`twilio-outbound.ts:253`). Key 9 records a stop. The voicemail is fixed words and is held while they are a draft. The call is on the ledger before it dials.
   - Quiet hours use the verified address: a 305 number is not pulled into Florida. An unknown location must hold in every zone.
   - P2 OBSERVED: a held voicemail is recorded as `outcome=voicemail` although nothing was left.
   - P2 INFERENCE: if the brokerage name is unresolved, the opener says "your real estate office" (`call-disclosures.ts:75`), which does not identify the caller.
5. **m1602: PASS on the schema.**
   - It keeps the six cached values (`check-vocabularies.ts:1459`) and adds `sms_stop`.
   - The constraint name is Postgres's default for the inline CHECK at `scripts/1000-isa-pipeline-phase3-foundations.sql:48`.
   - It has no writer (see item 2).
6. **Labels: PASS with one P2.** No assertion was weakened. Two labels read "RULE MOVED (integrator ruling…)" in `one-door-consent-guard.ts` and `suppression-everywhere-guard.ts`; they should read RULE MOVED BY THE OWNER (OI-W160-10). I did not check the 100/64 base.

**Guard lines**

| Guard | Passed | Failed |
|---|---|---|
| wave160-lp1 | 166 | 0 |
| suppression-everywhere | 36 | 0 |
| wave159-al | 259 | 0 |
| contact-channel | 62 | 0 |
| law-rule-healing | 52 | 0 |
| wave160-f3 | 58 | 0 |

**To fix**
- Make `:59` refuse a phrase that names email. Have both platform doors skip the phone row for an email or mail ask and file it for a person instead.
- Fold or delete the list at `:178` and `writer:339`, with tombstones.
- Either LVC's `recordPlatformStop` writes `sms_stop`, or the owner approves an m1347 amendment that allows the `sms_stop` to `explicit_opt_out` widening. Otherwise withdraw m1602 and the widening branch.

**Evidence: SIMULATED** (in-memory database, stubbed Twilio and signature check). I did not check the live trigger, live Twilio, or whether the brokerage name can be null.

Files are in `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r5/`:
- `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r5/p5-scope.ts` and its output `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r5/out_p5-scope.log`
- the re-runs: `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r5/out_rerun-p1-detector.log`, `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r5/out_rerun-p2-routes.log`, `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r5/out_rerun-p3-states.log`
- the guard logs: `/tmp/claude-0/s/693151051605/scratchpad/probes/lp1r5/g_lp1.log`, `g_suppression-everywhere.log`, `g_al.log`, `g_contact-channel.log`, `g_law-rule-healing.log`, `g_f3.log` (same folder)