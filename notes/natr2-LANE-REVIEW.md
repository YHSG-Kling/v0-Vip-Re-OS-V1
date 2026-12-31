# NAT r2 re-review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** Round 2 fixed all four round-1 P1s. But the Gate 4 change (P2-G) adds a new P1: ordinary outbound messages are now blocked for tenants in states that have rows.

**Must-pass** (all SIMULATED; my probes are in `/tmp/claude-0/s/693151051605/scratchpad/probes/natr2/`)

1. **P1-A: PASS.** The door checks sentinel write then step-up (`state-rules.ts:19,21`). Probe p1 refused six seats, each with 0 writes: support, marketing, tenant broker, tenant compliance officer, admin with a read-only override, and a superadmin whose session was 3 hours old. A fresh admin and a fresh superadmin both apply.
2. **P1-B: PASS for labels.** In the Texas tenant with a Florida licence, the gate says "(FL", adds "(GA" when Georgia is a territory, and gives the TX advisory. Dissent matches (p3). Gap (P2, OBSERVED): the listing's own state never reaches either door. `runComplianceGate` reads only the brokerage's state, so Georgia's rules are skipped unless Georgia is a licence or territory state.
3. **P1-C: PASS.** An Ohio clean post is `scheduled/approved` and carries `state_advisories`. A hard flag is blocked as `draft/pending`.
4. **P1-D: PASS under the ruling.** A Tennessee deadline with no county lands at 17:00 Eastern. Knoxville sees 17:00 and Nashville 16:00, so it is early, never late. The basis label is written at `milestone-service.ts:306`.
   - **LP1:** the import still resolves; LP1 still exports the table at `lp1/lib/communication/call-compliance.ts:38`.
   - **Conflict 1:** LP1's `state-zones.json` plus `zonesForState` covers the same 15 states, and refines Florida by ZIP. `split-state-zones.ts` is a second table (§6), and Michigan is spelled differently in the two.
   - **Conflict 2:** both lanes edit `loadTenantJurisdictions`. LP1's two new reads do not set NAT's `unread` flag, so a merge as-is fails open on them.
5. **P2-E: PASS.** The survivor is the exception-center ledger (`self_heal_events`, flow `shared_state_rule`), folded on `continuity/page.tsx:61`. The old Sentinel list is tombstoned at `sentinel/page.tsx:78`.
6. **P2-G: PASS in code** (`compliance.ts:250`), but see the new P1 below.
7. **P2-H: PASS.** Guard checks H-1 to H-3 pass.
8. **Unknown state: PASS.** Contract review refuses with "no property state on file". The disclosure check runs federal only and says "state unknown".
9. **Healing loop: partial.**
   - Bounded: PASS.
   - Two ticks on day 8 give one escalation; two ticks on day 31 give one expiry and one notice: PASS.
   - Unreadable read: recorded, but not escalated. The run status never mentions it, and the cron files it in metadata only.
   - Escalation fires once, but often to nobody (finding 2).
   - AI-off: there is no model in the loop and spend follows the tenant's healing policy, but nothing tests this.
   - Ledger: expiry writes 0 action-ledger rows.
   - **Rollback only after a tenant asks: a gap (P2).** Nothing lists applied shared rules. Only the tenant that proposed a rule can ask to roll it back, so a wrong statewide deactivation has no platform door.
10. **Fixtures: PASS.** Only `law-rule-healing-guard.ts` changed, with one FIXTURE MOVED label (control L8). L11 and L19 were replaced by stricter rules, each with a control, and L13 was strengthened; nothing was weakened. 99 checks = 71 from round 1 + 28 new, so the 21 failures on round-1 code are new assertions. I did not reproduce the 75/21 run; 75+21 = 96, so 3 checks did not run there.

**New findings**

1. **P1, OBSERVED (live row is INFERENCE).** `state-fair-housing.ts:121` matches the bare class name with `lower.includes`. The seed has an "age" class for CA, NY and MA (`scripts/1065-state-protected-classes.sql:64,72,79`), and "age" sits inside "agent", "message", "page", "garage" and "mortgage". Gate 4 now turns that match into a hard block in `evaluateOutbound`. That gate covers ISA SMS and email, inbox replies, calls, voicedrops, direct mail, ads and scripts.
   - Probe D: a CA email "Hi Sam, your agent here…" and an SMS "Your agent: the open house page is live." both come back `allowed:false`.
   - At round 1 this gate had no state check.
   - Expected: ordinary words never match a class. Only the row's patterns, or a word-boundary phrase, block. Add a positive control such as "adults only, no kids".
2. **P2, OBSERVED.** The sweep ignores how many staff `notifyPlatformStaff` reached (`law-rule-healing.ts:415`), and that function only notifies staff seats that belong to a brokerage (`platform-staff.ts:85`). With a tenantless superadmin, 0 are told, the item is still marked overdue and never retried. A staff seat with a brokerage gets 1 (control).
3. **P2, OBSERVED.** Two tenants approve the same shared rule and platform staff apply A's. B's proposal is then auto-rejected with "platform staff did not decide it… The rule is unchanged", which is false.
4. **P2, OBSERVED.** `recordSelfHeal` never throws, so a refused insert reads as "raised". A refused rollback request is lost: the sweep only backfills approvals.
5. **P2, OBSERVED.** No caller reads `evaluateOutbound`'s `advisories`, so script approvers never see warn-mode findings or the "no state rule on file" note.
6. **P2, INFERENCE.** `post_brief` is TEXT according to `social-cadence.ts:151` and `add-social-posts-ai-columns.sql`, so the dashboard badge at `social-dashboard-client.tsx:775` would never render. The `time_zone_basis` label has no reader anywhere.

**Guard lines** (run one at a time on the old lock, before the coordinator's switch)
- law-rule-healing: 99 passed, 0 failed
- controlled-learning: 58 passed, 0 failed
- manager-dissent: 18 passed, 0 failed (live layer skipped)
- compliance-gate: 27 passed, 0 failed (live layer skipped)
- state-fair-housing: 6 passed, 0 failed (live arm skipped)
- orphan-exports: PASS, 15068 exported functions, 1528 unreferenced (baseline 1528)
- ui-wiring-census: 39 passed, 0 failed
- Extra runs, because Gate 4 changed: tenant-config-reads 71/0, script-compliance-first 90/0, video-script-compliance 43/0, unread-compliance-verdict PASS.
- I stopped voice-stage-doors, wave157-b and identity-class-tool-context after your message; they are not on the must-pass list. There is no compliance-rules guard script.

**Evidence label:** all SIMULATED (in-memory client, faked session). Nothing was RENDERED-OPENED or LIVE. I did not check live rows, the live `post_brief` column type, the boards as rendered, or type-check.