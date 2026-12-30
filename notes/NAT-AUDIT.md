## National-coverage audit: the OS still behaves as if it serves one state

I read the registry and the healing runner first, then ran three probes. Each probe has a positive control, and the controls passed. Probes are in `/tmp/claude-0/-home-user-v0-Vip-Re-OS-V1/143341a3-3158-546e-a637-0e8308751cbe/scratchpad/nat-audit/`. A stripped-source scan found 103 Florida-related code lines across 2,783 files. There are no database credentials here, so live `state_protected_classes` rows are unverified. The seed has 49 rows covering 8 states: CA, CO, IL, MA, MD, NJ, NY and WA. Where a finding states what a law requires, the law is INFERENCE from my own knowledge, not checked against primary text.

### 1. Findings

| file:line | Class | What it does now | Fix | Sev |
|---|---|---|---|---|
| lp1 `call-compliance.ts:213-219`, `tcpa-gate.ts:465-468` | B | The 8pm end and the 3-per-24h cap apply only when the state is `"FL"` or unverified. My probe placed a call at 20:30 local to a verified Oklahoma and a verified Maryland address: both were **allowed** (OBSERVED). A Texas call on Sunday at 10:00 was also allowed (OBSERVED; Texas's no-calls-before-noon-Sunday rule is INFERENCE). | Add state calling-window and frequency rows. The gate takes the strictest of the federal floor and the verified state's row; when the state is unverified, the strictest across the tenant's states. | P1 |
| main `call-compliance.ts:142,164` | B | The window is hard-coded 8am–9pm, and a verified state maps to one time zone. A verified Florida panhandle address at 07:30 Central and El Paso at 07:30 Mountain were both **allowed** (OBSERVED, a breach of the federal floor). lp1 fixes the zones. | Land lp1's per-state zone list as a table. | P1 |
| `consent-component.ts:475,521-527` | B | The jurisdiction type allows only `'US'`, `'US-FL'` and `'US-CA'`. The Florida consent line promises 8am–8pm and three calls per 24 hours, which main does not enforce. The line is held and nothing renders it (OBSERVED). | Make jurisdiction a state code read from the registry. | P2 |
| `law-rule-registry.ts:73` | C | The state-level expected scopes leave out communications, privacy and wire_fraud, so healing never researches those for any state (probe, OBSERVED). | Add the three scopes. | P1 |
| `law-rule-registry.ts:279`, `law-rule-healing.ts:166` | B | Real 47 CFR 64.1200 wording ("tax-exempt") classifies the federal TCPA rule as "loosen". It goes to a proposal that `applyLawRuleProposal` refuses for a code gate, so the rule is never marked verified (OBSERVED). All 5 tenants I probed get federal stale findings for all 6 research calls of a pass (OBSERVED), so state findings starve week after week (INFERENCE). | Give state findings their own budget, and match "exempt" only in a repeal context. | P2 |
| `law-rule-healing.ts:229-257`, `improvement-proposals.ts:859` | B | `state_protected_classes` has no `brokerage_id` (`schema-snapshot.ts:666`). One tenant's compliance officer approving a proposal promotes or **deactivates** a protected class for every tenant in that state (OBSERVED in code, not run). | Restrict global-row changes to `platform_role` staff, or use tenant overlays. | P1 |
| `state-fair-housing.ts:38-45` | B | It reads `{ data }` only, so a database refusal returns `[]`, the same as "no rule" (fails open). A missing state is silent. | Read the error and refuse; return "no state rule on file for XX". | P1 |
| `compliance-engine.ts:41-44` | B | The jurisdiction is the brokerage's state only, never the property's. | Use the listing's state plus `deriveTenantJurisdictions`. | P2 |
| `tcpa-gate.ts:152-170` | B | A second "states the tenant works in" derivation, from `locations`, where the registry's uses farm territories and licenses (a §6 split). | Call `deriveTenantJurisdictions`. | P2 |
| lvc `assemble-disclosures.ts:59,72` | B | The Florida firm-name-beside-contacts rule is triggered by a `/^(fl\|florida)$/` match. | Add per-state advertising rows (placement, license number, team name). | P2 |
| ads `ad-payload.ts:128,724` | A/C | "Presented by {brokerage}" goes on every ad nationally (good). No state advertising rows; whether ad copy reaches the state fair-housing check is unresolved. | Same advertising rows. | P2 |
| `net-sheet-calc.ts:955,1468` | B | A Miami-Dade regex and a Florida seller-recording branch, while county rows exist for 13 localities. | Resolve county and municipality rows generically. | P2 |
| `ai-cma-orchestrator.ts:871-876` | B | Caveat branches for California and Florida only. | Derive caveats from the state-forms row. | P2 |
| `cma-report-tab.tsx:163`, `portal/.../documents/[documentId]/page.tsx:72`, `ai-transaction-coordinator.ts:253,372,550`, `ai-predictions.ts:2232` | B | A missing state silently becomes `"FL"` (or `"TX"`). | No default: show "state unknown", the way `getStateForms` already throws. | P2 |
| `milestone-service.ts:281,288` | B | Every deadline is tagged `America/New_York` at 23:00 UTC. | Use the property state's zone. | P2 |
| `marketing-agent.ts:78-80` | B | The prompt tells the model Florida's state classes are covered. The seed has no Florida rows. | Correct the claim. | P2 |
| `state-forms/registry.ts`, `state-license-registry.ts`, `regional-closing-costs.ts`, `STATE_TO_IANA_TIMEZONE` | A | 51 rows each, all states plus DC. `required-doc-presets.ts` has 10 states. `rate-sources.ts` covers 51 jurisdictions (Florida 11 rows, Texas 6). | Fill the remaining 41 states in `required-doc-presets.ts`. | — |

### 2. Rule-family coverage in the registry

- **Calling hours and frequency limits:** partial. Federal floor only; Florida is hard-coded in lp1, outside the registry.
- **State do-not-call lists:** partial. A BatchData "national/state" check; which state lists it covers is unknown.
- **Mini-TCPA written consent:** partial. A federal written-consent box everywhere; the Florida line is held.
- **Telemarketer registration and bonding:** absent.
- **Call-recording consent:** present as a uniform always-announce policy, with no registry row.
- **AI or bot disclosure:** present for voice as a uniform policy; chat and SMS unverified.
- **License-law advertising:** partial. Name, license number and Equal Housing everywhere; the Florida placement rule hard-coded; the licensing scope is never executable.
- **State protected classes:** partial. 8 states seeded; 42 states and DC have nothing.
- **Agency disclosure forms:** present in the per-state table, absent from the registry (permanent "missing" findings).
- **Privacy and deletion deadlines:** partial. One 45-day clock (trigger m582); the California notice only.
- **Auto-renewal notices:** absent. Uniform 3/7/30-day lead times (lp2 `stripe-subscription-ops.ts:391-394`).
- **Wire fraud and earnest money:** partial. Federal sentinel only; no state trust-deposit deadlines.

### 3. What a Texas tenant gets today

It gets the federal floor plus **nothing**, not "no state rule on file" (OBSERVED).
- **Registry:** 0 Texas rules. Healing spends its first pass on federal rules. Researching Texas advertising later only re-adds "familial status", a federal class. The probe showed that draft is drafted and would auto-enable in warn mode, after which Texas advertising reads as covered.
- **Fair housing:** the evaluator returns `[]` silently.
- **Calls:** 8am–9pm, no Sunday rule, no 9am start (INFERENCE as to Texas law).
- **After lp1 lands:** a Texas contact with an unverified address gets Florida's 8pm end and 3-call cap.
- **Correct for Texas today:** the TREC forms and the Texas agency-disclosure form (IABS) come from the per-state table, and Texas closing costs come from cited rows.

### 4. Five highest-value fixes, in order

1. **lp1:** before it lands, replace `strictCallState` and `MAX_CALLS_PER_24H` with calling-window and frequency rows in the registry survivor, keeping one table and adding typed rule fields. Seed FL, OK, MD and TX. Log "no state rule on file".
2. **NAT-1 (new), law-rule healing:** add communications, privacy and wire_fraud to the state scopes; give state findings their own budget; fix the "exempt" loop; make non-executable drafts land as rows.
3. **NAT-1:** global-row changes approved by platform staff only (P1, tenant isolation).
4. **NAT-2 (new), fair housing:** read the error and fail closed; add the "no state rule on file" advisory; use the property state as the jurisdiction; seed the remaining 42 states plus DC, giving states with no extra classes an explicit verified federal-only row. ads consumes it.
5. **lvc + ads, then lp2:** per-state advertising rows (move the Florida placement rule there); remove the silent `"FL"` defaults (NAT-2); lp2 adds auto-renewal and retention rows.

**Not checked:** live database rows, the primary text of each state statute, and the uncommitted changes in the lane worktrees.