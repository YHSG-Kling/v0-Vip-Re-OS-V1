# LVC review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** All named guards are green and the red-at-base result reproduces. But my probes show three blocking defects: the owner can be permanently locked out of their own phone line, a WhatsApp STOP gets the wrong channel and scope, and the team-name rule is lost and its Florida remainder is a state branch.

**Must-pass**
1. **STOP channel: FAIL.** The number-keyed site writes `source: "sms_stop"` for any Twilio sender (`app/api/providers/inbound/route.ts:97`). The contact site writes `inbound_sms` (`:568`). RCS is labelled `sms`, because the normaliser maps anything that isn't WhatsApp to sms (`lib/providers/inbound-router.ts:252`). A WhatsApp "STOP" from a known contact goes through `inbound-record.ts:547` as `inbound_social` and blocks email, mail and do-not-contact, against OI-W160-10 (probe1). Voice doors are not on this route and carry `inbound_call` correctly.
2. **Duplicate STOP: FAIL as written.** A redelivered message id adds nothing (2→2 on both doors). A second STOP message from a known contact adds rows (list 2→4, consent 2→4). For an unknown number, a repeat is deduped by the number.
3. **Two doors agree: PASS** for "STOP", "stop texting me", "unsubscribe" and "stop by Tuesday", for unknown and known senders. It FAILS for "Mailers are fine. Stop texting me": only the old door blocks mail. The prefix added at `inbound-optout/route.ts:170` is parsed again by `opt-out-writer.ts:180-181`.
4. **Platform number: PASS.** The stop is saved before "unsubscribed" is said. A refused write answers 503 and claims nothing, on both doors.
5. **Previous holder: PASS** (driven both ways). The case of a reassigned *sender* number is not covered; it is COMMS-X's Lookup item.
6. **Rank: FAIL.**
   - Approver-over-requester: PASS (compliance officer to broker_admin refused; broker_admin to compliance officer allowed).
   - Cross-tenant approval: refused, PASS.
   - Top seat (Q3f): FAIL, OBSERVED. With the approval policy on, the owner of record's own Connect account goes `approval_pending`. Every tenant seat is refused ("Only platform support…", `lib/auth/role-grants.ts:332`). The owner turning the policy off and reconnecting still leaves it pending, because `twilio-tenancy.ts:733` keeps the prior approval (probe3).
7. **Levels: PARTIAL.**
   - Team-2 member cannot use team-1's line: PASS. Social G4: PASS.
   - Tenant identity comes from the session; the body `teamId` is checked again by `authorizeTelephoneOwner`.
   - Email sender per level: not built here (G10 limits who a campaign reaches, not which sender it uses).
   - Solo-agent tenant: not driven by the lane or by me.
8. **Hold loop: FAIL.**
   - Once per stage on sequential ticks: PASS. The 96-hold cap: PASS.
   - Two ticks at the same moment wrote 4 reminder rows instead of 2 (OBSERVED).
   - `requeueHeldPosts` (`lib/social/coordinated-posting.ts:997`) has no ledger entry. It also releases a parked post with no AI/autonomy read and no re-approval.
   - Staff lift: the server actions do admit platform staff. The only screen is the tenant phone-settings card, so a hold or a pending owner approval cannot be lifted at all in practice. That is P1 together with item 6.
9. **Lost check: MISSING.**
   - It lived only in commit 0dc6dba50, which is in no ref: `git cat-file` rejects it, and `log -S` on likely names finds only the rebuild and the keep notes. So I cannot give a survivor file:line.
   - Round 1 (Texas and Florida team-name-with-brokerage rules) was replaced by a national "sounds like a brokerage" regex (`lib/kernel/tenant-provisioning-spec.ts:43-49`, refused at `app/actions/multi-persona.ts:928`). That is a non-federal rule applied nationwide, outside the registry.
   - Round 4 (Florida placement must not leak to Texas) survives as a Florida branch (`lib/social/assemble-disclosures.ts:49-51,61,74`), which OI-W160-11 forbids.
   - `lib/compliance-rules/law-rule-registry.ts` has no team-name or firm-placement rows. Both rules must return there as Texas and Florida rows with citation, effective date and last-verified date, plus the "no state rule on file" advisory.
10. **Fixtures: mostly PASS.**
    - "RULE MOVED (integrator ruling…)" at `one-door-consent-guard.ts:435`, `suppression-everywhere-guard.ts:142` and `next-action-follow-on-guard.ts:658` is not one of the three labels. It is honest, though: it does not claim the owner. The `:658` move has no control.
    - The 415→416 and 1339→1340 pins in `manager-duplicate-proof-guard.ts:82-90` and `wave155-uncalled-platform-doors-guard.ts:59-60` are unlabelled.
    - The maturity generator says "PIN MOVED" (`wave159-retrospective-maturity.ts:275`): labelled, but not one of the three labels.

**Ownership of the STOP files** (LP1's worktree already holds a superset of the LVC hunks)
- `opt-out-utils.ts`, `opt-out-writer.ts`, `check-suppression.ts`, `inbound-record.ts` (LP1 is mid-merge on it, `UU`) and the f1 guard: all LP1's. Take LP1's versions.
- `inbound-optout/route.ts`: the tenant set, previous holder and platform record are LVC's; the refused-write reply and channel set are LP1's. LP1 has rewritten it; keep `stopTenantsFor` and `recordPlatformStop`, and drop the unreachable second return at `:151`.
- `providers/inbound/route.ts` and `lib/voice/sms-inbound.ts`: LVC's. Both lanes edit the `numberKeyedStop` hunk (LP1 `:107`), so merge by hand.

**New findings**
- **P1, OBSERVED:** the owner lock-out in item 6.
- **P1, OBSERVED:** the WhatsApp channel and scope in item 1.
- **P1, OBSERVED:** the Florida branch and missing registry rows in item 9.
- **P2, OBSERVED:** a STOP to the platform number writes `explicit_opt_out` (`sms-inbound.ts:55`). That reason binds every channel (`check-suppression.ts:146-148`), so every tenant's email and mail to that person are refused.
- **P2, OBSERVED:** concurrent ticks double the notices (`mobile-approval-queue.ts:260`, check-then-insert with no unique key).
- **P2, OBSERVED:** "Letters are fine but stop texting" blocks mail on both doors. This is detector precision, so LP1's.
- **P2, INFERENCE:** a post re-queued after a lift publishes late with stale content.
- **P2, OBSERVED:** commit trailers read "Claude Sonnet 5.6", not the required trailer.

**Guard lines** (all under the lock, one at a time)
- wave160-lv-comms 153/0; base 34/119 reproduced from a base archive
- wave159-tw 196/0
- wave160-f1 43/0
- suppression-everywhere 36/0
- one-door-consent 116/0
- next-action-follow-on 151/0
- open-loop-ledger 37/0
- wave159-za (maturity) 48/0
- inbound-sms-arbiter 47/0
- voice-tenancy: no such script exists, not run

**Evidence: SIMULATED** (in-memory database, no provider). Probes and logs are in `/tmp/claude-0/s/693151051605/scratchpad/probes/lvcr/` (`probe1.ts`, `probe2.ts`, `probe3.ts`, plus `*.log`).