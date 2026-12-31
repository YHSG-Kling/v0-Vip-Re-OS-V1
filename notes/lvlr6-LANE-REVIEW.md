# LVL r6 review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** Must-passes 3 and 5 fail, and an autonomous budget shift can move an agent's own money without the agent's say.

**Must-pass** (all SIMULATED: one in-memory probe plus the lane guard)
1. **Routing: PASS.** The tag is read the same way on any page (`paid-source-owner.ts:130-171`), and the landing page's agent is dropped when the ad was paid for (`contact-capture.ts` paidSource block). An inactive seat raises an exception and the brokerage's rules decide, with the reason in the record (`:238`, `:185-188`). Probe 1a, 1b and 1c: OK.
2. **Tenant: PASS.** The campaign read is scoped to the tenant (`:131`). The tenant comes from the widget session (`widget/intake/route.ts:97`) or the listing row (`listing-landing.ts:652`). Probe 2: another tenant's campaign is ignored and raised in the caller's tenant only.
3. **Abuse: FAIL (P1, OBSERVED).** A web tag only has to name a campaign whose status is live (`:152`). Dates and platform click ids are never checked. Because r6 removed the page match, anyone can add an agent's tag to any brokerage URL and the brokerage's organic leads go to that agent. Probes 3a (past end date) and 3b (not yet started) both still routed to the agent. Smallest fix: for agent- or team-paid web tags, require a platform click id (fbclid, gclid, ttclid or msclkid) and a capture time inside start_date−1d to end_date+1d. Otherwise use the page rules and raise an exception.
4. **Totals: PARTIAL FAIL.**
   - The six named reads all use `adSpendCounts` or `brokerageAdReadings`.
   - `kernel/ads.ts:776` writes the "not brokerage-paid" check a second time (P2).
   - `ad-outcome-loop.ts:203-205` and `executeAutonomousBudgetShift` (`ad-manager.ts:557`) never read who paid. The autonomous shift can move daily budget into or out of an agent-paid campaign with no human, which breaks "the agent releases agent-paid spend" (P1, OBSERVED in code).
   - `cross-referral.ts:290-310` puts agent money into the brokerage's cost per lead (P2).
   - I agree with leaving `bundle-attribution-rollup:307` (one dispatch, one campaign) and `format-learning:1077` (learning, not money) unfiltered.
   - `ad-manager.ts:126` (overrun alert): I agree. `ad-manager.ts:190`: I disagree. It proposes *scale* actions on agent-paid campaigns that a broker could approve; it should be pause-only, or sent to the payer (P2, INFERENCE).
5. **Privacy: FAIL (P1).** In a team-plan tenant, `adSpendCounts` returns true for an agent-paid ad (`:69`). So `kernel/ads.ts:791` skips it and other agents in the team see that agent's spend. Probe 5 returned true (OBSERVED). Whether team-plan agents can create own-account campaigns at all is INFERENCE. On the brokerage plan, the hidden set works.
6. **Labels: PARTIAL (P2, OBSERVED).** The moved loop carries RULE MOVED BY THE OWNER and cites "Route to who paid". Three checks were deleted without a label:
   - "§10: CONTROL: another listing's page is not that ad"
   - "§10: an agent-paid ad to the listing's own page routes to that agent"
   - "/listing/<slug> resolves to that listing's door", whose door clause was dropped

   I did not audit the baseline files.

**Guard:** `RESULT: 161 passed, 0 failed ... WAVE160_LV_LEADS_PASS` (rc=0).

**Not checked:** live data, the scale-approval gate in the UI, and whether team-plan agents can connect their own ad account.

**Probe** (a FAIL line in the log marks a defect still present):
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvlr6/probe-routing.ts
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvlr6/probe-routing.log
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvlr6/guard.log

## r9-r10 final re-check (4f6feb3c8): INTEGRATE

**Verdict: INTEGRATE.** The r8 P1 is closed. One small gap (P2) remains, and it cannot move anyone's money.

1. **Payer-only approval: PASS (SIMULATED).** My probe drove the shared payer check that both approval doors and the budget write use:
   - A broker who approves or rejects a scale or a budget shift is refused, and the reason says they may pause.
   - A pause goes through the normal approval path.
   - The payer is allowed. On a team-paid ad, the team lead is allowed.
   - When the payer cannot be read, everyone is refused and the write re-check throws (`ad-manager.ts:533`).

   I did not drive the private budget-write function itself; I read that check.
2. **Reachability: PARTIAL (P2, OBSERVED).** An agent seat can load the ads page; it only redirects to login or onboarding (`page.tsx:128,146`). But if that user lacks the ads feature, the page stops at "unavailable" (`page.tsx:172`) before the payer's waiting changes render (`:248`). Proposals are still created without that check, so the bell leads nowhere. It is safe: nobody else can approve, so no money moves.
3. **Comment at `ad-manager.ts:579-581`:** now true.

**Lane guard:** `RESULT: 193 passed, 0 failed ... WAVE160_LV_LEADS_PASS` (exit code 0).

Probe and logs: /tmp/claude-0/s/693151051605/scratchpad/probes/lvlr6/probe-payer-approval.ts, /tmp/claude-0/s/693151051605/scratchpad/probes/lvlr6/probe-payer-approval.log, /tmp/claude-0/s/693151051605/scratchpad/probes/lvlr6/guard-r10.log