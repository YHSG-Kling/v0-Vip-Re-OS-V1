# LVL r4 re-review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** One deterministic item fails: brokerage totals still include spend paid by agents and teams. The other seven pass.

**Must-pass** (probe cases are in `/tmp/claude-0/s/693151051605/scratchpad/probes/lvlr4/probe-r4.ts` and its `.log`)
1. **Payer rules: PASS.**
   - Agent-paid in a brokerage, on the agent's own account and the agent's own ad, goes to that agent with no exception (1a). The controls go to the brokerage with an exception: brokerage account (1b), broker-made ad (1c), automatic ad (1d).
   - Brokerage-paid uses round robin (1e). Team-paid goes to the teammate first (1f).
   - Malformed payers (`"Agent"`, no `owner_id`, a bare string) raise an exception, stamp no `paid_source`, set `paid_payer_unreadable` and are never relabelled (1g–1i).
   - Inactive payer (1j) and cross-tenant team (1k) raise an exception, and the reason names the agent who got the lead. Code: `paid-source-owner.ts:130-134, 187-199`, `contact-assignment.ts:124`.
2. **Consume mode: PASS.** With the recommender stubbed to pick HOUSE, an agent-paid lead still goes to PAYER and a team-paid lead to TEAMMATE (2a, 2b). Code: `tier-routing.ts:675`.
3. **Meta Page collision: PASS.** In both row orders the lead is `ambiguous_page`, no contact is made, and each tenant gets one exception, which a second delivery does not repeat (3). The webhook parks `ambiguous_page` (`meta-leadgen/route.ts:72`). Connecting a Page another tenant already holds is refused.
4. **Idle re-route: PASS.**
   - Logged calls, notes, showings and agent messages count as touches (4a–4d).
   - The first miss sends one ask, and a second tick sends nothing more. The holder's "I'm working it" tap closes the watch; a tap from another seat is refused (4e).
   - A failed notification after the move does not bounce the lead back: HOUSE→SECOND once, and the failure becomes a needs-a-person exception (4f).
   - With AI off nobody is moved, one needs-a-person exception is raised, and the bell says "needs a person" (4g).
   - The pause clock ignores `updated_at` (4i).
5. **Coverage: PASS.** With 450 closed and 206 open contacts, all 206 open ones are scanned, newest and oldest alike (5a). A refused read writes one `unchecked` ledger row and one exception across two ticks (5b, 5c).
6. **OAuth and widget: PASS (source read).** The callback re-reads `auth.getUser()` and compares it with `stateData.userId` before the code exchange (`oauth/[provider]/route.ts:252`). The widget returns 503 with a generic message, and its catch-all 500 is generic too (`widget/intake/route.ts:155-161, 273`).
7. **Cost per lead: FAIL.** The ROI ledger leaves agent and team ads out of brokerage totals (`roi-ledger.ts:1249-1255`). The brokerage twin and broker objectives do not.
8. **Labels: PASS.** "RULE MOVED BY THE OWNER" appears only for OI-W160-12 (guard lines 125, 194, 463). Each moved case keeps a control: an unpaid lead still goes to the team, brokerage-paid still uses brokerage routing, an unpaid lead is still consumed, and solo still holds.

**Findings**
- **P1 (code OBSERVED; that agent-paid rows land in the table is INFERENCE): the broker is shown a wrong number.**
  - `brokerage-twin.ts:1329` and `broker-objectives.ts:250, 361-363` add up every `ad_performance` row in the tenant. The broker's "ad spend" therefore includes agents' and teams' own money, and "cost per paid lead" mixes everyone's.
  - The ingest reads every live campaign whatever the payer (`ad-performance-ingest.ts:79-83`), so agent-paid spend lands in that table.
  - This breaks OI-W160-12 item 4 and checklist LVL item 4. The figures are advisory: they are not on an invoice and charge nobody, which is why this is P1 and not P0.
  - Expected: filter by `targeting_config.payer` the way `roi-ledger.ts:1255` does.
  - Check: seed one agent-paid campaign with an `ad_performance` row, run the `ads_manager` slice, and expect its spend to be left out.
- **P2 (INFERENCE): a false cost note in the ROI ledger.** In the brokerage view, a campaign whose only ad is agent-paid falls through to "no spend source exists for this campaign and none was entered" (`roi-ledger.ts:1300, 1324`). That is untrue, and ruling 3 keeps the broker's supervisory view of the spend. Expected: a note saying the agent paid and the amount is excluded from brokerage totals.
- **P2 (INFERENCE): a pause with no record of when it happened.** A campaign paused or ended outside the two recorded paths has no pause time. A lead that arrives within 24 hours of such a pause then goes to the brokerage, with a note but no exception (`paid-source-owner.ts:74`). This is a published blind spot.

**Guard lines** (run through the slot runner)
- wave160-lv-leads: 139 passed, 0 failed, `WAVE160_LV_LEADS_PASS`, EXIT=0
- tenant-paid-lead-spend: 33 passed, 0 failed, EXIT=0
- lead-intake-pipeline: 97 passed, 0 failed, EXIT=0
- My probe: EXIT=0

**Evidence label: SIMULATED.** The database is in memory, Meta Graph and the recommender are stubbed, and the bell's session is stubbed.

**Not checked:** the live database (RLS, triggers, CHECKs), live Meta and OAuth, the bell rendered in a browser, type-check, and whether the twin and objectives surfaces are actually rendered to brokers.