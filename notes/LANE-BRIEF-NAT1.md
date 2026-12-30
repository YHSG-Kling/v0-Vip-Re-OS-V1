# Lane NAT-1: the law-rule registry works for every state

**Owner, 2026-12-30:** "note that this os covers all of the us not just florida".

- **Audit:** `/tmp/claude-0/s/693151051605/scratchpad/keep/notes/NAT-AUDIT.md` (its probe files were lost in the container change; re-probe as needed).
- **Worktree:** `/tmp/claude-0/s/693151051605/scratchpad/lanes/nat`, branch `w160-nat`, pinned at `7bdd21065`.
- **Rules:** CLAUDE.md, the skill, `keep/notes/RULINGS.md` and `keep/notes/AUTONOMY-LOOP-RULES.md` all bind (both under `/tmp/claude-0/s/693151051605/scratchpad/`).
- **Survivor:** `lib/compliance-rules/law-rule-registry.ts`, with `lib/kernel/law-rule-healing.ts`. Extend them. Never add a second registry.

## File boundary

Lane LP1 owns the calling-window and frequency rows: their typed rule fields, `call-compliance.ts`, and `tcpa-gate.ts`. Do not edit those.

If you must touch `law-rule-registry.ts`, keep to:
- `LAW_RULE_SCOPES`;
- the expected-scope lists (`:73`);
- the healing-facing exports.

The integrator resolves line conflicts.

## Build

1. **Expected state scopes.**
   - Today the state-level expected scopes leave out `communications`, `privacy` and `wire_fraud` (`law-rule-registry.ts:73`), so healing never researches them for any state.
   - Add all three.
   - Give state findings their own research budget per pass, so federal stale findings cannot starve them. The audit saw all 6 research calls go to federal findings for every tenant.
   - Fix the "exempt" misclassification: real 64.1200 wording ("tax-exempt") reads as "loosen" and loops forever (`law-rule-registry.ts:279`, `law-rule-healing.ts:166`). Match "exempt" only in a repeal context. Mark a code-gate rule verified when its citation matches.
   - A non-executable draft must land as a row with status `unverified`. It must never read as covered.
2. **Tenant isolation (P1).**
   - `state_protected_classes` has no `brokerage_id`. Yet one tenant's compliance officer approving a proposal promotes or DEACTIVATES a class for every tenant in that state (`law-rule-healing.ts:229-257`, `improvement-proposals.ts:859`).
   - Changes to global rows may only be applied by platform staff (`platform_role`).
   - A tenant's officer may add a stricter TENANT overlay that affects only their tenant, if an overlay survivor exists. Check. If none exists, they may only propose.
   - Leave a ledger row for every change.
3. **Fair housing fails closed and names the gap (P1).**
   - `state-fair-housing.ts:38-45` reads `{ data }` only, so a refusal returns `[]`. Read the error and refuse.
   - A state with no rows returns the advisory "no state rule on file for XX: federal classes applied, state classes not yet verified". It must never be silent.
   - The jurisdiction is the PROPERTY's state plus `deriveTenantJurisdictions`, not only the brokerage's state (`compliance-engine.ts:41-44`).
4. **No silent state defaults.** A missing state currently becomes `"FL"` or `"TX"` in:
   - `cma-report-tab.tsx:163`
   - `portal/.../documents/[documentId]/page.tsx:72`
   - `ai-transaction-coordinator.ts:253,372,550`
   - `ai-predictions.ts:2232`

   Show "state unknown" instead, the way `getStateForms` already throws.
5. **Deadline zone.** `milestone-service.ts:281,288` tags every deadline `America/New_York` at 23:00 UTC. Use the property state's zone through `STATE_TO_IANA_TIMEZONE`, the one table. A state with two zones uses the county zone where the code already has it.
6. **Honest prompt.** `marketing-agent.ts:78-80` tells the model Florida's state classes are covered, but the seed has no Florida rows. Correct the claim. Derive it from the registry.

**Out of scope, for the next lane NAT-2:** seeding the 42 states plus DC with researched protected classes, per-state advertising rows, auto-renewal rows, telemarketer registration rows, and the 41 missing required-doc presets.

## Proof (SIMULATED)

- A Texas tenant sees "no state rule on file" where it does today get nothing.
- A Florida tenant is unchanged.
- A refused read refuses.
- A tenant officer's approval cannot deactivate a global class; platform staff can.
- Healing proposes a communications row for a state.
- Every moved fixture is labelled, with a control.

Run each guard that reads these files, one at a time under the lock:
- law-rule healing
- fair-housing
- compliance-rules
- wave guards that pin `state_protected_classes`

Lock command: `flock /tmp/claude-0/s/693151051605/scratchpad/TSX.lock env NODE_OPTIONS=--max-old-space-size=6144 npx tsx <file>`.

Never run type-check or the chain. Commit in the worktree after each item and run `/tmp/claude-0/s/693151051605/scratchpad/backup.sh`; never push.

Reply in under 150 words: the SHA, each item with file:line, and the guard lines.
