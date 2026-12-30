# F6 r5 builder report (2026-12-30)

r5 is committed at `ced3e3c30` (not pushed). My lane guard is 115 passed, 0 failed at head, and 12 passed, 62 failed at base `7bdd21065`. The head count includes 7 mutation controls, which don't run at base. Evidence is SIMULATED.

One guard is red and left for you. `test:migration-claim` fails with 9 unapplied files against a ceiling of 7. The two extra are m1603 and the new m1604. I did not raise the baseline.

Paths below are under `/tmp/claude-0/s/693151051605/scratchpad/lanes/f6/`. The letters in brackets are sections of `scripts/wave160-f6-guard.ts`.

| # | Fix | Where | Guard case |
|---|---|---|---|
| 1 | The square-feet × $200 figure is gone, with a tombstone. With no comparable sales, `requestPropertyValuation` is asked. With no answer there is no estimate row or number, the page says "Sam will prepare your value", and the reason is recorded. | `app/actions/home-value.ts:1273`, `:1073` | [d] |
| 2 | The annual and quarterly report asks for a fresh value. A stored one counts only if it is an automated method, at most 30 days old and for the same address. The email says it is an automated model's estimate, with its date. | `lib/marketing/annual-home-value-report.ts:147`, `lib/marketing/home-value-email.ts` | [a] |
| 3 | Saves are refused while another run holds the claim. A lost save after a carrier POST is escalated with the ID and returns `ok:false`. The claim comment is corrected. | `lib/voice/a2p-registration.ts:522`, `:587` | [e]: one brand POST and one messaging-service POST |
| 4 | m1603 is now keyed on `(agent_user_id, start_at)` and says booking is not safe until applied. | `supabase/migrations/m1603-…sql` | [k]: concurrent bookings, and AI ISA hold against seller door |
| 5 | Failed notices are retried three times, then become one exception item. A homeowner with no email, or blocked by consent, gets a "staff must reach them" item. | `lib/kernel/appointment-noshow-autopilot.ts:518`, `:580` | [i] |
| 6 | The calendar gate runs before the planner call. | `lib/lead-magnets/magnet-funnel.ts:1089` | [k]: 0 planner calls, then refusal |
| 7 | A refused credential read is "could not check", with no reconnect alert or escalation. | `lib/providers/calendar/personal-calendar.ts:121`, `lib/home-value/calendar-gate.ts:126` | [j] |
| 8 | Only the request's assigned agent can be booked. | `app/actions/home-value.ts:1609` | [d] |
| 9 | Homeowner times use the listing's zone, then the brokerage's. The daily notice names who is waiting. | `appointment-noshow-autopilot.ts:613`, `home-value.ts:1411` | [i], [d] |
| 10 | The loops read every page. A number list cut off at 1000 is "could not check fully". | `calendar-gate.ts:58`, `lib/voice/carrier-registration-loop.ts:232`, `:379`, `app/actions/phone-test-call.ts:45` | [e], [i], [j]; the phone-test cut-off has no case |
| 11 | The held-text message is in plain words. | `lib/voice/twilio-tenancy.ts:358` | [e] |
| 12 | Labels are now FIXTURE MOVED or WORDING MOVED. | contingency, voice-lane, wave160-b0 and wave159-we guards | controls kept |
| 13 | Mutation controls cover the calendar gate, gate order, seller truth, report address match, both save checks and the booking key. | guard file | all 7 go red |

**For you to do or decide**
- **m1604 (new):** apply it, then regenerate the vocabulary cache. Until then a RentCast or BatchData value is refused by the database and no number is shown. Check that the number doesn't collide with another lane's.
- **Estimate reuse:** it now accepts any stored method except the flat rate, including manual, ATTOM and HouseCanary. Listing only the provider names failed the vocabulary guard before m1604.
- **Funnel trade-off:** without a calendar, a brief that names no particular magnet is now refused, even if it would have become a checklist. Meeting "0 planner calls" required this.
- **Open-loop ledger:** items 160F6-OL-01 and OL-02 still need adding.

**Other guards**
- My last report missed that `test:wave159-we` had 2 failures. It now passes, 49 to 0, after a fixture fix.
- Also green: voice-lane, wave159-tw, wave159-fe, wave160-b0 and check-vocabulary.
- Green on the first r5 commit: phone-a2p-automation, business-registration-loop, tenant-provisioning-loops, contingency-deadlines, appointment-noshow, listing-appointment, self-healing, home-value-capture, magnet-funnel, lead-magnet-creation and orphan-exports. I did not re-run them after two later edits (the reuse filter and the held-text wording).
- Also green: migration-ledger, tenant-scope, use-server-exports, lead-magnet-asset-invariant, calendar-sync-adapter, wave159-za and open-loop-ledger. The two stale documents are regenerated and their guards pass.
- I stopped my earlier broad batch when you asked, so other guards were not re-run this round.

**Still unverified**
- I ran no type-check or full chain. The new "no value yet" result type in the result page is the thing to watch.
- I did not render the pending page or the emails.
- I did not read the live database or call any provider.

Logs are in `/tmp/claude-0/s/693151051605/scratchpad/keep/artifacts/f6/` (`r5-green-head.log`, `r5-red-base.log`).