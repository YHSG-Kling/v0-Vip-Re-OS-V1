# F6 rebuilt-lane review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** Seller truth (item 2) fails outright, and I drove three more failures: a double carrier filing, a stale value emailed as current, and a concurrent double booking.

**Must-pass**

1. **No calendar, no slots: FAIL**, because of concurrent booking only.
   - Without a readable calendar there are no slots and no booking. The estimate page stays live, the homeowner sees an honest line, and the agent gets one notice a day (guard d).
   - A magnet cannot be created without a calendar. There is one insert door (`lib/kernel/lead-magnets.ts:462`), gated at `:443`. Clone, publish, resume, draft, funnel and playbook all pass through it.
   - Sequential overlaps are refused. Concurrent ones are not (see m1603).
2. **Seller truth: FAIL.** `app/actions/home-value.ts:1232-1244` still computes square feet × $200 and shows the range. `requestPropertyValuation` is never called. The homeowner's words no longer say "regional average", so that half passes.
3. **Resume: PASS.** `app/actions/a2p-registration.ts:150` shows the refusal (guard e).
4. **Purchase status: FAIL.**
   - Never says Registered while unpooled: PASS. A toll-free number filed twice: PASS. A null SID locks nothing: PASS.
   - The old `.limit(10)` cut is gone: 11 and 501 lines all join the sender pool. I could not find the levels-evaluation text, so if a hard 10-number cap was meant, nothing enforces one (unresolved).
   - The 10DLC brand can be filed twice (new finding 1).
   - Approved tenants with no attached list: safe. Sends are refused, not queued, until the hourly attach. The refusal reads "registration is registered" (P2).
5. **Mock writes: PASS.** All three runners return before any write (`:678`, `:1033`, `:1225`), and guard e checks each against a real run. The voice-lane reversals follow the fix and keep a control that fails on a real write. But they, and the contingency test, are labelled "RULE MOVED (integrator ruling)", which is not one of the three allowed labels (P2).
6. **Gate before spend: FAIL.** The playbook and the AI draft gate first, and `generic_form` with an address is handled. The funnel does not: when the brief does not read as a home value, the planner AI call runs before the second gate (`magnet-funnel.ts:1104` vs `:1109`). My probe: 1 planner call, then the refusal.
7. **Calendar-broken loop: PASS** (guard j). One alert, the supervisor once after 24 h, closes on reconnect, ledgered, default pages in use watched. 160F6-OL-01 reconciles: its text describes the state before the fix and it is marked closed by `runCalendarBrokenLoop` (`f6rb/cmd059.sh:304,314`). It is not yet in the repo ledger; the integrator adds it.
8. **Unconfirmed-booking loop: PASS with a P1.** Remind, escalate, release and dedupe all hold. In my probe, after the release the staff notice failed, and two later ticks scanned 0 rows. Result: `expire:failed`, 0 staff notices, no exception item. A homeowner with no email is left with only a portal card.

**Effect of the items not rebuilt**
- **Mutation controls:** each check's sensitivity is unproven. A source-order check in guard k passed while my probe showed the funnel spending before the gate. P2.
- **Report-email wording:** a defect. The email says "Your home is worth approximately $X" from any stored estimate. P1, together with the next item.
- **Fresh valuation:** the report skips only when no estimate exists. My probe emailed a 4-year-old flat-rate figure as current. The quarterly cron uses the same builder. `lib/marketing/annual-home-value-report.ts:97-110` has no method, age or address filter. P1.
- **Throw on refused calendar credentials:** `personal-calendar.ts:118` turns a refused read into "not connected". Booking still fails closed, so it is safe, but the loop sends a false reconnect alert and a supervisor escalation instead of "could not check". P2.

**New findings**
1. **P1, OBSERVED: the 10DLC brand can be filed twice.** The save after a fee-bearing POST is not checked (`lib/voice/a2p-registration.ts:791`, `:809`). Saves that take no claim still land while another run holds it: the toll-free poll (`:1216`), the mock (`:679`) and `recordLoopPhase` (`:392`). The claim comment saying otherwise is false. My probe: the run returned `ok:true` with no brand SID saved; after the claim expired there were 2 brand POSTs and 2 messaging-service POSTs.
2. **P1, OBSERVED: m1603 is needed now.** Its header says the code is safe before it is applied. My probe without the index: two simultaneous bookings, both succeed, 2 events.
3. **P2, INFERENCE:** the m1603 key (entity_id, start_at) does not connect an AI ISA hold (entity = contact) to a seller-door booking (entity = agent).
4. **P2, OBSERVED:** the booking door accepts any active agent in the brokerage, not the request's agent (`home-value.ts:1511-1530`).
5. **P2, OBSERVED:** the homeowner's unconfirmed-visit notice shows the time in UTC ("3:00 PM UTC").
6. **P2, OBSERVED:** the daily calendar notice names no homeowner, yet the homeowner is told "Sam will reach out".
7. **P2, INFERENCE:** the loops read with `.limit(5000)` across all tenants and the status reads with `.limit(1000)`, and neither reports "could not check" when cut off.

There are no single-state branches in the diff.

**Guard lines (my runs, under the lock, one at a time)**

| Guard | Result |
|---|---|
| wave160-f6 | 76/0 (base 7bdd21065: 6/47) |
| wave159-tw | 196/0 |
| wave157-m1 | 112/0 |
| voice-lane | 152/0 |
| tenant-scope | PASS |
| os-coverage-ledger | 189/0 |
| open-loop-ledger | 37/0 |
| action-ledger | 259/0 |
| home-value-capture | 2/0 |
| business-registration-loop | PASS |
| phone-a2p-automation | PASS |
| lead-magnet-asset-invariant | 46/0 |

**Evidence label: SIMULATED.** Everything ran on an in-memory database and simulated transports: no database, provider or send. There is no creative artifact to grade on the 25-point rubric.

Files are in /tmp/claude-0/s/693151051605/scratchpad/probes/f6r/:
- f6r-probes.ts
- g-f6.log
- g-f6-base.log
- summary.txt