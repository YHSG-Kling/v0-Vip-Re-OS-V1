# LP2 r8 re-review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** The money engine works. What blocks integration is that a late renewal email states a date that is no longer true, and the moved rules carry the wrong labels.

**Must-pass**
1. **Prior findings: PASS.**
   - **Held renewal released once.** It resumes exactly once, 30 days after the notice first reached the subscriber (probe A3; guard 9t-2, 9t-4).
   - **Paused subscription.** It is not read as "nothing due": while the loop holds it, the amount comes from a separate reader (`readHeldCharge`, `stripe-subscription-ops.ts:657`).
   - **Unreadable records.** Each one files a "could not check" item, and the cron returns 500 (`billing-dunning/route.ts:71`; guard 9u-2..4).
   - **AI triage.** A deletion ticket skips both the AI gate and the model (`ticket-triage.ts:373-391`; guard 6z, 6z-3).
   - **Escalation dedupe.** It never rings twice (probe B; guard 9p-2..4).
   - **Cookie region.** An unknown region keeps Functional off: no header, blank, XX and T1 all count as opt-in (probe D1-D3).
   - **Receipts.** They carry the signer's `users.id` (guard 4a-4c).
   - **Appraiser comparables.** One rule covers both doors, and a comparable with no recorded source is excluded (probe E1; guard 7i-2..5).
2. **Money: FAIL.**
   - These pass, driven by my own values:
     - $199.20 with a coupon, $344.00 for 5 seats, $268.92 with tax;
     - tax not finished and CAD currency are both held;
     - usage-billed shows $87.15 split into $49.00 fixed and $38.15 usage.
   - A duplicate Stripe notice is guard 1c only; I did not drive it.
   - A late notice does move the charge. But the email does not say so (P1 below).
3. **m1604: PASS.**
   - It adds one nullable `uuid` column that references `public.users(id)`, which is the right table under CLAUDE.md §3 (not `agents`).
   - It has no default and no backfill, and it leaves the m1408 trigger alone.
   - It has BEFORE and AFTER readbacks and a rollback.
4. **Deletion requests: PASS.** The wording is fixed and never reaches a model. A face-model deletion goes to platform staff and also writes a task row and a ledger row (7u, 7v). A ticket planted in the brokerage queue cannot block a request (`support.ts:586`, `:620-624`). Two simultaneous requests make one ticket (6e).
5. **Rules moved: FAIL on labels only.** Guard 8a (`wave160-lp2-guard.ts`) is labelled "RULE MOVED (r8)" and `ai-by-your-side` r4 is labelled "RULE MOVED (integrator ruling)". 9w and 9t cite an "integrator practice ruling" too. None of these is an owner ruling, so none of the three allowed labels fits. No assertion was weakened:
   - 8a is stricter, but has no planted-file control.
   - r4 is stricter, and guard 6z-2 is its control.

**New findings**
- **P1, OBSERVED.** A notice first delivered late is held correctly, but its email still gives the original dates.
  - **Case:** an annual plan first emailed 20 days before renewal, driven through to the resume.
  - **What happened:** the only email sent said "renews on January 19" and "To cancel online before January 19". Collection resumed on day 30 after delivery, about January 29. No email ever gave that date.
  - **Expected:** the "moved" wording, which the never-delivered path already uses (9t-3).
  - **Check:** `/tmp/claude-0/s/693151051605/scratchpad/probes/lp2r8/probe.ts`, check A2. The cause is that the late-delivery check (`guardRenewal`) runs after the send, while the moved wording (`movedFrom`) is passed only on the release path (`:1209`).
- **P2, INFERENCE.** If the ledger and the exception store both refuse while a platform-staff user exists, the escalation's fallback (`raiseOnce`, `:204-206`) returns "known" and rings nothing. The failed cron is then the only signal.
- **P2, INFERENCE.** The release reads holds with `.limit(1000)` across every tenant, with no status filter (`:1185`). Once enough old holds pile up, an unreleased one drops out of the window and is never resumed.
- **P2, INFERENCE.** The provider-deletion task is keyed on the brokerage and its wording (`voice-consent.ts:908`). A second withdrawal of the same face would replay the first and write no new task.

**Guard lines**
- `wave160-lp2`: RESULT 137 passed, 0 failed
- `wave159-e1`: 284 passed, 0 failed, WAVE159_E1_PASS
- `legal-packets`: RESULT 133 passed, 0 failed
- `wave157-m3`: 79 passed, 0 failed, WAVE157_M3_PASS
- `wave159-k3`: 105 passed, 0 failed, WAVE159_K3_PASS
- `ai-by-your-side`, run with its npm `--conditions=react-server` flag: 122 passed, 0 failed, AI_BY_YOUR_SIDE_PASS. My first run left that flag off and showed 15 failures, the same at round 7.
- My probe: 13 passed, 1 failed (A2). Log: `/tmp/claude-0/s/693151051605/scratchpad/probes/lp2r8/probe.log`

I could not check the live schema, real Stripe behaviour while collection is paused, or whether any code deletes `users` rows.

**Evidence label:** SIMULATED throughout (in-memory database, stubbed Stripe, mail and model).