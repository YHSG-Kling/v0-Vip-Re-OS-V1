**Verdict: NOT YET.** Three of the deterministic checks fail outright (payer resolution, cross-tenant Meta isolation, the loop's touch detection), and the loop can silently stop watching new leads.

**How "route to who paid" fits §5 for an agent-paid campaign.** Who paid decides who gets the person; §5 decides when.
- A raw lead stays with the brokerage until it is qualified or shows positive intent, then goes to the payer, not the pool.
- A lead-form fill is already positive intent, so that contact goes straight to the payer.
- Under OI-W160-3, a real agent payer exists only where the agent is the tenant (solo agent). Inside a brokerage tenant an agent payer should be treated as brokerage-paid and raise an exception, unless you rule otherwise.

The code gets the timing right: the qualification gate runs before routing (`tier-routing.ts`, `autoAssignLead`). But it accepts an agent payer in a brokerage tenant (`paid-source-owner.ts:143-165`, no tier check; guard §1 j1 asserts this on plan `brokerage`). The ads lane writes such payers (`lanes/ads/lib/ads/ad-manager.ts:462`). That needs your ruling.

**Must-pass**
1. **Payer resolution**
   - Brokerage tenant: **FAIL** as briefed. Team-paid is honoured correctly; agent-paid is too (see above).
   - Team and solo tenants: **PASS** (`paid-source-owner.ts:130`, solo rung).
   - Missing or unreadable payer: **FAIL**. A malformed payer (`"Agent"`, `"Team"`, no `owner_id`) silently becomes the brokerage: `{kind:"none",note:""}`, round robin (`paid-source-owner.ts:108-109`; probe 1a–1c). A refused read does hold (**PASS**).
2. **Routing**
   - Brokerage-paid and team-paid: **PASS** (guard §1, §3, §3b).
   - Agent-paid: **PASS** on timing, **FAIL** on override. Under tenant policy `lead_assignment_mode=consume` the recommender replaces the payer's pick (probe 7a: `HOUSE`, `ai_recommendation`).
   - Inactive, other-team or cross-tenant payer: **FAIL**. No exception is raised. The record says "→ brokerage lead desk" while round robin picks an agent (probe 2a, `paid-source-owner.ts:125`).
   - Tenant source: **PASS** for web doors, **FAIL** for Meta (3d).
3. **Meta and OAuth**
   - Signature verified: **PASS** (`meta-leadgen/route.ts:39`, unchanged).
   - State nonce: **PARTIAL**, pre-existing. The cookie must match, but the callback never re-reads the session user.
   - Duplicate or concurrent event creates one lead: **PASS**.
   - Cross-tenant isolation: **FAIL**. If two tenants map the same Page, whichever row comes first gets the lead (probe 3a gives B, 3b gives A). A cross-tenant `.limit(1)` replaced a `.maybeSingle()` that used to error and park the lead.
4. **Idle loop**
   - Idempotent, escalates once per stage, 7-day expiry, duplicate tick has no effect: **PASS**.
   - AI off: no AI outreach (**PASS**, `engage-contact.ts:131`). But the re-route is also held (`paid-lead-watch.ts:182/204`), against the brief. It fails safe.
   - Ledger per step: mostly. "Could not check" is only a notification, never a ledger row.
5. **Organic, no eligible agent:** pre-existing, not a regression. A widget visitor gets a 500 carrying an internal message with the brokerage id (`widget/intake/route.ts:154`). Organic Meta leads are now parked and retried instead of dropped, which is an improvement.
6. **Moved fixture: PASS.** It is labelled (`tenant-paid-lead-spend-guard.ts:98`). Its own fixture no longer discriminates; the control is lv-leads §4 P1-3. The new join is correct: `campaign_attribution_id` points to `marketing_campaigns`.

**New findings**
- **P1 OBSERVED — logged calls count as no touch.** A call logged in the CRM Log Call dialog writes only `activities` (`communications.ts:232`). The loop reads only the ledger and messages (`paid-lead-watch.ts:249-256`), so after 15 working minutes it moves a contact the agent is working (probe 4a: moved to SECOND). Unlogged personal-phone calls fail the same way. The customer gets a second agent within minutes, and the first agent loses a live lead.
- **P1 OBSERVED — newest paid leads go unwatched.** The query takes `order asc, limit(200)` and only then drops closed rows (`paid-lead-watch.ts:65,71`). With 200 older closed rows the newest lead is never scanned (probe 5a: `scanned:0`), and nothing reports "could not check".
- **P1 OBSERVED** — Meta Page collision (3d) and consume-mode override (2c).
- **P2 OBSERVED — a re-route can bounce.** The move commits, then the notification throws, so the next tick moves the person back. Probe 6a: SECOND, HOUSE, SECOND, until the ledger cap stops it.
- **P2 OBSERVED — the pause clock is unreliable.** Any campaign edit restamps `updated_at` (`lib/kernel/ads.ts:1103`), but the pause itself does not (`ad-manager.ts:512`). So an unrelated edit after a pause re-opens the 24-hour window. Whether a database trigger also stamps it is unverified.
- **P2 INFERENCE — Pages subscribed before the save.** At OAuth connect every Page is subscribed before the credential is stored; if the store fails, leads arrive for an unmapped Page and park forever.

**Guard lines** (`flock`, one at a time)
- wave160-lv-leads: 82 passed, 0 failed
- tenant-paid-lead-spend: 33/0
- lead-intake-pipeline: 97/0
- speed-to-lead: 88/0
- lead-visibility-roster: 131/0 (there is no plain `lead-visibility` script)
- orphan-exports: pass

**Evidence label: SIMULATED.** In-memory database, Meta Graph stubbed, the recommender stubbed in 7a.

**Not checked:** whether the new guard goes red on the base commit; live database triggers and whether `contacts.agent_id` accepts null; live Meta and OAuth.

Probe files are in `/tmp/claude-0/s/693151051605/scratchpad/probes/lvlr/`:
- `probe-lvl.ts`, `probe-lvl.log`
- `probe-lvl6.ts`, `probe-lvl6.log`