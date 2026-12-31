# ADS r7 review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** Must-pass 6 fails, and must-pass 3 holds only for Meta.

**Must-pass**
1. **Who pays: PASS.** The tenant and seat come from the session (ads-campaign-actions.ts:134-206). My probe drove 16 cases and all passed:
   - a campaign id from another tenant is refused (1d, 1e);
   - an agent cannot pay for a campaign the broker made or an automatic one, and cannot take another agent's (1f-1h);
   - an agent-paid ad with only the brokerage card on file finds no account, so it never falls back to that card (1c);
   - only the agent can release that spend, using the agent's own account (1k-1m);
   - when the seat cannot be read, nothing is released (1o, 1p).

   The daily-budget cap is one figure per campaign, whoever pays. I found no cap per payer.
2. **Tagging: PASS.** `tagAdDestination` tags the link again at launch (launch-assembler.ts:271), and ChatGPT links also go through it. Links stored untagged (orchestrate-ad-retarget-send.ts:106, ad-creative-engine.ts:361) still pass through that launch step. I could not check `paid-source-owner.ts`: it is not in this worktree.
3. **Logo: PARTIAL.** Meta pictures get the logo from `resolveBrandContext` (meta.ts:76) and are held when none is on file. Google search ads pin the "Presented by" line. ad-creator.ts does not draw the logo; it only holds the ad at approval (:826).
4. **Sealed token: PASS.** The connection step seals the token, older plaintext rows still read (registry.ts:109-113), and the guard's plaintext control goes red. No other reader opens the token.
5. **Fail closed: PASS, harmless.** ctv-campaign.ts:1025 is only reached after the real ZIP check refuses (:984-986; my probe 5a). Nothing reads the stored value. I found no other check in lib/ads that cannot fail.
6. **Fair housing: FAIL.**
7. **Labels: PASS.** The labels are FIXTURE MOVED (xg:251, f5:114) and RULE MOVED BY THE OWNER (f5:242/442, with a control). No assertion was weakened.

**Findings**
- **P1, OBSERVED.** An adversarial AI brief got "Great For Bachelors" and "A safe area away from the inner city crowd." into the plan (probe 6a). Approval runs the same screen (ad-plan.ts:315). The publish check only scans `primary_text` (ad-manager.ts:862), so headlines after the first are never scanned again. A person typing the same lines through `editAdPlan` would pass too. Expected: refused with "Fair housing".
- **P1, OBSERVED, not driven.** The ChatGPT ad uses the listing photo with no logo and no hold (chatgpt-campaign.ts:267, 305). Expected: `adLogoFor` holds it.
- **P2, OBSERVED.** The approval panel shows the brokerage's `logo_url` directly (ad-manager.ts:1388, 1416), even when the ad will carry the team logo.
- **P2, OBSERVED.** A team lead can edit the plan of an agent on another team (ad-plan.ts:195). Separately, `adLoopItems` (:1370) lists proposals without checking whose campaign they belong to.
- **P2, OBSERVED.**
  - f5:499 matches against raw, unstripped source.
  - f5:529 only checks that the picture bytes changed, not that the logo plate is there.
  - The comment at actions:168 contradicts OI-W160-12.

**Guard lines**
- `wave160-f5: 97 passed, 0 failed` (exit 0)
- `wave160-kw: 17 passed, 0 failed` (exit 0)
- `adsr7-probe: 18 passed, 1 failed`

**Evidence label:** SIMULATED (in-memory database, a stubbed AI, no provider calls).

Probe files are in /tmp/claude-0/s/693151051605/scratchpad/probes/adsr7/:
- /tmp/claude-0/s/693151051605/scratchpad/probes/adsr7/probe.ts
- /tmp/claude-0/s/693151051605/scratchpad/probes/adsr7/probe.log
- /tmp/claude-0/s/693151051605/scratchpad/probes/adsr7/f5.log
- /tmp/claude-0/s/693151051605/scratchpad/probes/adsr7/kw.log

## r8-r9 re-check (ac4464f0d): NOT YET

**Verdict: NOT YET.** One P1 remains in the ChatGPT ad. The r7 fair-housing P1 is fixed.

1. **Fair housing: PASS** (SIMULATED, probe 6a re-run, 7 passed, 0 failed). All six bad lines were refused and the AI's refused words went to a person. "wheelchair accessible", "quiet street", "bachelor apartment" and "family room" were kept, and "good schools" passed as a warning. The screen runs at plan, edit, approval and publish: every launch text, ChatGPT copy, TV names and scripts.
   - "Christian Village Homes" is refused in copy. Google's housing policy limits targeting, not ad wording, so this is not Google's rule. HUD's Achtenberg memo says a religious name standing alone may signal a preference unless a disclaimer is added. The refusal is conservative and defensible: P2, for counsel (a disclaimer path).
2. **New hard rows: mostly precise.** Two false positives:
   - P2, OBSERVED: "Tucked away from the city crowds" is refused as coded steering. Only tourist, beach, holiday, weekend, summer, seasonal and spring are exempt (fair-housing-patterns.ts:254).
   - "Perfect for a couple's getaway" is refused. That is defensible.
3. **ChatGPT: FAIL, P1, OBSERVED, not driven.** With no logo on file, staging keeps the bare listing photo in the creative, the CSV and the card, and only adds a warning (chatgpt-campaign.ts:299). Approval holds it and the dispatch path is safe, but the CSV for manual upload is not held. Expected: set the image to null, as the "could not be added" branch at :302 already does.
4. **Earlier P2s: all fixed.** The panel logo now uses `adLogoFor`, team-lead edits go through the one reach rule, `adLoopItems` is limited to campaigns the seat can reach, f5:499 reads stripped source, f5:529 checks the plate's pixels, and the actions:168 comment matches OI-W160-12.
5. **Persona fixture: labelled.** Its control is in F5 ("no logo on file: held"), not in that file.

**Guards:** `wave160-f5: 120 passed, 0 failed`; `wave160-kw: 17 passed, 0 failed`; `persona-compliance: 97 passed, 0 failed`.

Files are in /tmp/claude-0/s/693151051605/scratchpad/probes/adsr7/:
- probe-r9.ts
- probe-r9.log
- f5-r9.log
- kw-r9.log
- persona-r9.log