**Verdict: NOT YET.** I found four P1s. All evidence is SIMULATED: an in-memory client, a fake PostgREST behind `fetch`, and injected search. Nothing was RENDERED-OPENED or run LIVE.

**Must-pass**
1. **Scopes: PASS.**
   - The scope list at `law-rule-registry.ts:73` includes communications, privacy and wire_fraud for TX and OK (probe 1a).
   - Healing proposes a TX communications rule (1d).
   - Research split, `law-rule-healing.ts:166-180`: with 6 federal stale findings plus 14 state findings at the production caps, each side gets 3 calls (1b).
   - The real 64.1200(a)(2), (a)(3) and (f)(15) "tax-exempt" text now verifies, with a citation match at both cited hosts. My vacated, rescinded and "hereby exempts" controls still loosen.
   - After two weekly passes there is one inactive `unverified` row. The scope still reads missing, and the TX advisory still shows.
2. **Tenant isolation: FAIL.**
   - Officer promote of a loosen or an add, and officer rollback, are all held with zero writes: PASS.
   - Platform promote through the kernel deactivates the row and writes a `learning.proposal.promote` ledger row, and rollback restores it: PASS.
   - "Only platform staff": FAIL (P1-A).
   - No second approval or queue system: FAIL (P2-E).
3. **Fair housing: PASS.**
   - A Texas tenant with no rows gets the exact advisory text.
   - A Florida tenant against the real seed (no FL rows) now gets the advisory too, so "Florida unchanged" holds only for the fixture row. Florida with a row is flagged and gets no advisory.
   - Each of the four refused reads throws, the engine verdict is fail, and a refusal is not cached as "no rows".
   - Property CA plus brokerage TX plus territory NY covers all three states.
4. **No silent defaults: PASS for the listed sites.** My stripped-source scan of app/ and lib/ (5/5 positive controls, plus a comment-only negative) found 13 hits at base and 5 at head.
   - Left over, P2: `contract-review/page.tsx:65` and `transactions/[id]/transaction-detail-client.tsx:1366` both default to `"CA"`. The second feeds the disclosure check.
   - `go-live-readiness.ts:315` (`"TX"`) is a provider canary and harmless. The two `"OK"` hits are false positives.
5. **Deadline zone: PASS for the one table** (`milestone-service.ts:278-291`). Yes, a two-zone state is off by an hour. 11 such states get it an hour early, which is safe. East Tennessee, Malheur County OR, West Wendover NV and the Navajo Nation (AZ, in summer) get it an hour LATE (P1-D).
6. **Honest prompt: FAIL (P2-G).** The Florida claim is gone, but the replacement still overclaims and nothing in it is derived from the registry.
7. **File boundary: PASS.** One integration risk: `milestone-service` now imports LP1's zone table.

The other checks pass. One FIXTURE MOVED label (guard line 243, control L8) and no RULE MOVED BY THE OWNER. No new single-state branch, no new module directory.

**Findings**
- **P1-A, OBSERVED.** `app/actions/superadmin/state-rules.ts:16` uses `requirePlatformStaff`, which admits marketing and support (probe 2, ROLE lines). The page itself requires `sentinel`, and sibling writes use `requirePlatformCapability(..., {requireWrite:true})` with step-up. A support seat can call the server action and deactivate a protected class for a whole state. Expected: sentinel write capability plus `requirePlatformStepUp`.
- **P1-B, OBSERVED.** `manager-dissent.ts:289` labels every violation "the brokerage's states". The nightly live check at `state-fair-housing-simulator.ts:91` expects `(CA` and will fail; locally it was skipped for lack of credentials, so the green run proves nothing. The ads gate (`real-estate-compliance-gate.ts:176`) labels a NY-territory violation "TX" (probe 3d'). Expected: each violation carries its own state.
- **P1-C, OBSERVED.** At `real-estate-compliance-gate.ts:177,192` the advisory sets `requiresHumanReview`. A clean TX post comes back review=true; the same post in CA comes back false. `create-social-post-draft.ts:97` and `coordinated-posting.ts:488` then hold every post in about 43 jurisdictions and override `auto_approve`. compliance-engine treats the same advisory as non-blocking, so the two doors disagree (§6). Nothing tests or discloses this.
- **P1-D, OBSERVED.** A Knoxville 5pm deadline shows at 18:00 local. Base showed 19:00 in summer, so this is better but still late. A notice timed by the calendar can miss a contingency deadline with the earnest money at stake. Expected: a split state with no county row takes its earliest zone, labelled as such.
- **P2-E, OBSERVED.** The Sentinel list (`page.tsx:81-87`) shows APPROVED plus PROMOTED, oldest first, capped at 50.
  - A non-executable approval can never be promoted. Probe 2c: officer and staff are both refused, the proposal stays APPROVED, and each click writes a failed ledger row. Yet it shows an "Apply to every brokerage" button.
  - Once 50 rows pile up, newer proposals are hidden without notice.
  - There is no expiry or escalation.
  - The new authority rule lives outside `DECISION_DOMAINS.high_risk`, and the list sits outside exception-center.
- **P2-G, OBSERVED.** `marketing-agent.ts:79-83` says a state check speaks up on the `evaluateOutbound` chain. That chain's Gate 4 (`lib/kernel/compliance.ts:231`) checks federal classes only, and the video reactor's gate is `evaluateOutbound` (`intro-video-reactor.ts:705`). So scripts get no state classes at all, even in CA. The comment at `intro-video-reactor.ts:661` names a check that isn't there. Test L19 pins a phrase rather than the rule.
- **P2-H, INFERENCE.** With `maxCalls=1` the only call goes to a state (probe 1b'). Pending state findings never close and are re-researched weekly (1d), so the federal gates would stop re-verifying for that tenant.
- **P2, OBSERVED.** L13 never asserts `compliance_status`, and L11 has no positive control.

**Guard lines** (each run alone under the lock)
- law-rule-healing: 71 passed, 0 failed.
- controlled-learning: 58 passed, 0 failed.
- state-fair-housing: 6 passed, 0 failed; the live arm was SKIPPED.
- wave157-r1: 87 passed, 0 failed.
- compliance-gate: 27 passed, 0 failed; the live layer was skipped.
- orphan-exports: PASS (15064 exported functions against a baseline of 15041).
- ui-wiring-census: 39 passed, 0 failed.
- client-server-only: PASS.

In probe 1, check 3c failed only because of my own cache; re-run in a fresh process (probe 2), it passes.

**Not checked:** live rows, the live arm of state-fair-housing, a rendered Sentinel page, the platform door driven through a real session, and type-check (not allowed here).

Probes and logs are in /tmp/claude-0/s/693151051605/scratchpad/probes/nat1r/:
- p1-nat1.ts and p1.log
- p2-gate-zone.ts and p2.log
- p3-state-defaults.ts and p3.log
- guard logs g-*.log