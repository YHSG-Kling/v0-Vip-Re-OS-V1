# LP2 r9 review (2026-12-30), verdict INTEGRATE with P2s

**Verdict: INTEGRATE.** The r8 P1 is fixed. What is left is P2. HEAD is still 4dea1acbb and the tree is clean. I ran the guard and the probes before the pause and did not re-run them.

**Must-pass**
1. **Late notice: PASS.** The renewal is held before the email is written (`stripe-subscription-ops.ts:1136-1149, :1546-1547`). Probe A2 passes: the only email says "moved to January 29" and "Charge date: on or after". My monthly case, 4 days out, states the date 7 days on (R1). The on-time controls keep the original date: guard 9t-12 and my R1c.
2. **New behaviour: PASS.** An annual notice that fails 3 days out is paused once, with no email and billing told once. The next tick sends one email with the moved wording, with no second pause and no second email (my R2a and R2b).
3. **Builder's open item: P2, OBSERVED, and narrower than described.** I refused the pause once before the send (R3). The email kept the original date and staff were told to pause by hand. Later runs never tried the pause again: one Stripe call, no pause, no resume through day 30.1. So the charge lands on the date in the email (truthful), but the subscriber gets only 20 days of a 30-day annual lead unless staff act. I did not find why the failed hold is not retried. **Fix:** retry the pause on each tick until the original date. If a hold lands after an email that gave the original date, send one corrected "moved" email, keyed on the hold, in the same wording.
4. **The three P2s: PASS.**
   - Both stores refuse: `could_not_escalate` and staff are rung (guard 9p-5). In my probe B, each run rings once (B1 fails); my r8 assertion was pinned to the old rule.
   - Hold release: the guard puts the unreleased hold oldest (9t-14, control 9t-15). I put it mid-history among 7 subscriptions and it resumed once (R4).
   - Withdrawal key: guard 7w, control 7x.
5. **Labels: PASS, with one P2.** The new `.range()` slices correctly. The fakes keep only the last `.order()`, which hides nothing because every page is read.
   - P2, OBSERVED: 9p, 9w and r4 are labelled "stricter assertion" but flip the expected value from 0 to 1. The rule moved, and no owner ruled it.
   - P2, OBSERVED: who made the rule was deleted from the code comments (`:393`, `:1195`).

**Other finding: P2, INFERENCE.** The release reads every hold ever made on every tick. Its `.in("subject_id")` can carry up to 500 ids, about 18 KB of URL, which may hit a request-size limit. If it does, it fails closed: holds stay paused and staff are rung. **Fix:** split the ids into chunks of about 100.

**Guard lines**
- `wave160-lp2`: RESULT 146 passed, 0 failed
- `billing-convergence`: 60 passed, 0 failed, BILLING_CONVERGENCE_PASS
- `coupons-and-handoff`: 61 passed, 0 failed, COUPONS_AND_HANDOFF_PASS
- r8 probe: 13 passed, 1 failed (B1, as explained in item 4)
- My r9 probe: 6 passed, 1 failed (R3b, the finding in item 3)

**Evidence label:** SIMULATED (in-memory database, stubbed Stripe and mail). I could not check how real Stripe behaves while paused, or PostgREST's URL limit.

Files are in /tmp/claude-0/s/693151051605/scratchpad/probes/lp2r9:
- probe.ts
- probe.log