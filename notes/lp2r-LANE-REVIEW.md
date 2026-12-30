**Verdict: NOT YET.** Must-pass items 3, 4 and 7 fail.

Lane root: `/tmp/claude-0/s/693151051605/scratchpad/lanes/lp2`. My probes are in `/tmp/claude-0/s/693151051605/scratchpad/probes/lp2r/lp2r-probe.ts` and their output in `/tmp/claude-0/s/693151051605/scratchpad/probes/lp2r/probe.log`.

**Must-pass**
1. **Monthly notice — PASS.** My probe: 7.5 days out sends nothing, 6.9 days out sends one email.
2. **Annual notice — PARTIAL.** The 30-day notice holds (30.5 days out sends nothing, 29.5 sends; guard 9l). The T-3 escalation fires once on the clean path (guard 9p). It fires **twice** across two ticks when the `self_heal_events` read or insert is refused, because the refused dedupe read only logs and carries on (`stripe-subscription-ops.ts:733`). Two concurrent ticks also give 2 rows.
3. **Annual hold — FAIL.**
   - These hold: the pause is read back, a failed pause is reported "COULD NOT CHECK OR HOLD", and billing is told (guard 9q, 9u, 9v).
   - Release does not exist. After the hold I made mail work: 0 emails, still paused, no Stripe update. A paused subscription reads as nothing due (`:571`), so the notice can never go out while held. Staff are told "After the notice reaches them, a person resumes it", which cannot be followed.
4. **Unreadable record — FAIL.**
   - With the `subscriptions` read refused: errors only, 0 bells, 0 exception rows, 0 pause attempts (`:1103`). The cron then records success (`billing-dunning/route.ts:69`).
   - With the send ledger unreadable (`:944`): an annual plan 10 days out and a monthly plan 5 days out send nothing and alert nobody.
   - Guard 9u is labelled "unreadable subscription" but drives an unreachable Stripe, not an unreadable record.
5. **Duplicate ticks — PASS for emails and the pause; FAIL for escalation** under the refusals in item 2.
6. **Deletion SLA — PASS.**
   - The stages, once each with a ledger row, close by staff with a reason, and nothing deletes on a timer (guard 9a–9g). The weekly `document-retention-scan` only surfaces documents to a person.
   - Holidays are counted as business days. Thanksgiving gives a deadline of 11-27 instead of 11-30. That is one day early, never late, so it is conservative rather than wrong, but the label overstates it.
7. **AI off — FAIL.** `requestAccountDeletion` leaves no triage record (`support.ts:630`). The hourly `support-sla` cron then re-triages the ticket after 15 minutes (my probe, D1). On the platform lane the tenant's AI gate is skipped (`ticket-triage.ts:371`). Driven with that gate refusing: the gate was consulted 0 times, the model was called once, and an AI answer, "deleting removes your data", reached the requester. That answer also contradicts the keep rules. The billing hold itself calls no model.
8. **Emails — PASS** (guard 1a–1v, 2a, 6e).
9. **Cookies — PASS, with a gap.** The partner-link cookie is not set when Functional is off (guard 3d, driven). The two server doors never pass the opt-in-region signal (`ref/route.ts:39`, `signup-brokerage.ts:340`). So a European visitor with no choice still gets the cookie, though the banner and the counsel text say Functional starts off there.
10. **Receipts — PARTIAL.**
    - The id recorded is the session's auth id, which is `users.id` (`superadmin_audit_log.actor_user_id` references `users`), not `agents.id`. That is the right id.
    - It lands only on the evidence row. The receipt row in `platform_tos_acceptances` has no user column and keeps only the email.
    - The guard's 4a/4b is a text match, not a driven case.
11. **Visit linking — PASS.** Driven across two tenants: email, phone, consented email and portal session from the other tenant are all refused; the own tenant links. This file is not in the diff.
12. **Appraiser — PASS for the doors I found.** The binder's appraiser section, the defense package and the packet send door are covered (guard 7a–7o). Gap: the defense package keeps comparables whose source is NULL (`appraisal-defense.ts:170`), while the send door refuses unknown provenance.

**What the docs claim that the code does not do**
- **Counsel question 17** says the annual charge is held if the notice is undelivered. It does not say that a notice first delivered at T-2.5 lets the charge go after about 2 days' notice. Guard 9t (T-1.5, no hold) encodes that late case as a pass. Counsel is being asked whether 30 days is enough on a false premise. P1.
- **The packet** says "The only file in this folder is 00-COUNSEL-REVIEW-PACKET.md"; the folder also holds the fingerprint TSV. The TSV column says `sha256`, but its value is the normalized hash (368da26e…, which matches; the raw file hash is 15ff9915…). The packet's own correction 4 asks for that column to say so. P2.
- **The deletion procedure** says the holder "is told what goes and what the law keeps". The card says only "Some records must be kept by law". P2.
- **"The requester is told"**: only by an in-app bell (`support-console.ts:224`). If that bell fails, the staff action still returns ok. P2.
- **Packet question 20** says provider deletions are done "by hand on withdrawal". When staff are reached, the work becomes a bell only, with no task row and no ledger entry (`voice-consent.ts:907`). P2.
- **The m1408 date** I could not check (no database).

**New findings**
- P1 OBSERVED: AI triage reaches deletion requests with the tenant's AI off (item 7).
- P1 OBSERVED: a held renewal has no release path (item 3).
- P1 OBSERVED: an unreadable `subscriptions` table or send ledger goes silent (item 4).
- P1 OBSERVED: late-notice floor of about 2 days, not told to counsel.
- P2 OBSERVED: the escalation dedupe fails open when its table is refused. INFERENCE: overlapping cron runs are possible; I did not verify the cron's overlap protection.
- P2 OBSERVED: the wave159-e1 rewrite (`wave159-e1-guard.ts:1377-1380`) carries none of the required labels (RULE MOVED BY THE OWNER, WORDING MOVED, FIXTURE MOVED), has no control, and its "honours" check is only a type check that the decision returns a true/false value.
- P2 OBSERVED: guard blind spots. It stubs `ticket-triage.ts` (guard line 51), which hides the AI path. 9k and 9t also pass on the base commit, so neither separates the change from the old code.

**Guard lines** (each run under the lock, one at a time)
- test:wave160-lp2: RESULT 87 passed, 0 failed.
- The same guard on the base commit: 17 passed, 70 failed, so it does go red at base.
- support-lane: SUPPORT_LANE_PASS
- billing-convergence: BILLING_CONVERGENCE_PASS
- coupons-and-handoff: COUPONS_AND_HANDOFF_PASS
- wave159-l: 210 passed, 0 failed, WAVE159_L_PASS
- wave159-e1: WAVE159_E1_PASS
- billing-access: BILLING_ACCESS_PASS
- legal-packets: 133 passed, 0 failed
- ui-capability-surface: UI_CAPABILITY_SURFACE_PASS

**Evidence label:** SIMULATED throughout (in-memory database, stubbed Stripe, mail and model). Nothing was rendered, opened, sandboxed or live.