# F6 r5 review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** The m1603 booking key does not cover bookings made from the seller's result page. Everything else passes, with P2s.

**Must-pass**
1. **Seller truth: PASS.** The tombstone is at `app/actions/home-value.ts:1182-1186`. The no-comparables path asks `requestPropertyValuation` (`:1274`). With no answer there is no number, no estimate row, and the page says "Sam will prepare your value" (guard lines 49-50). My scan found no other fallback number; the scan's control works. The one remaining price-per-square-foot use (`:1248`) is a comparable sale's own figure.
2. **Report: PASS.** The value is fresh, or stored, at most 30 days old, same address, and an automated method (`lib/marketing/annual-home-value-report.ts:141-180`). The email says "automated model" and gives the date (`home-value-email.ts:93-96`). The report rejects manual values (`:143`). Reuse does accept manual (`home-value.ts:752`), but labels it "manual valuation method", never automated, so it is truthful.
3. **10DLC: PASS.** Saves without the claim are refused (`a2p-registration.ts:520-526`). A save lost after the carrier accepted a filing escalates with the carrier ID and returns ok:false (`:585-599`). The first-run race is closed by the m104 unique index.
4. **m1603: FAIL (P1).** The index covers only rows where `status <> 'cancelled'`, and Postgres leaves rows with no status out. The seller-page booking writes no status (`home-value.ts:1634-1655`), and m210:12 adds `status text` with no default. In my local Postgres probe, two seller-page bookings at the same time both landed (2 rows), and so did an AI ISA hold plus a seller-page booking (2 rows). AI ISA holds alone were refused correctly. The guard cannot see this: its stand-in database at `wave160-f6-guard.ts:59` counts a missing status as a live booking. **Fix:** write `status:'scheduled'` on the seller page, or use `status is distinct from 'cancelled'` in the index and the preflight. The SQL matches the columns in `schema-snapshot.ts:178`, and its header is honest.
5. **m1604: PASS.** It only adds rentcast and batchdata to the allowed methods. No other m1604 is in the lane or on main.
6. **No-show loop: PASS.** Three tries, then one exception item. A homeowner with no email, or refused by `compliance_gate`, is escalated and sent nothing.
7. **Gate order: PASS.** The calendar gate runs before the planner (`magnet-funnel.ts:1089`). A refused credential read is reported as "could not check" (`personal-calendar.ts:118-122`, `calendar-gate.ts:44,126`).
8. **Labels: P2.** These are stricter assertions mislabelled as "WORDING MOVED" or "FIXTURE MOVED": `wave160-b0-guard.ts:83` and the contingency and voice-lane relabels. No assertion is weakened and no baseline or migration-claim file changed.

**Findings**
- P1, OBSERVED: m1603 coverage gap (item 4).
- P2, OBSERVED: until m1604 is applied, the RentCast call is paid for and its answer thrown away (`:595`).
- P2, OBSERVED: reuse (`.neq`) and the report (`.in`) keep two different lists of acceptable methods.
- P2, INFERENCE: `consent_purpose_gate` and `lead_channel_gate` refusals are retried three times before escalating. A failed save after a sent email could send it again.

**Guards:** wave160-f6 115/0 `WAVE160_F6_PASS`. I skipped check-vocabulary, as you asked.

**Evidence: SIMULATED.** The guard runs on an in-memory database. The probe ran on a throwaway local Postgres 16, deleted afterwards. I could not check the live `status` default, so that part is INFERENCE.

Files are in /tmp/claude-0/s/693151051605/scratchpad/probes/f6r5/:
- g-f6.log
- m1603-probe.sql
- m1603-probe.out
- item1-scan.txt