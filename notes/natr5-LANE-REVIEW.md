# NAT r3-r5 review (2026-12-30), verdict NOT YET

**Verdict: NOT YET.** The compliance work holds up. The owner's logo rule does not: ad creatives are never held for a missing logo, and the census does not list them.

**Must-pass** (all SIMULATED)
1. **r2 findings closed: PASS.** I re-ran the r2 probes (`r2-p1-doors.log`). The CA SMS "Your agent…" is now allowed, with no fair-housing finding. The r2 P2s are fixed in code: tenantless staff are now told (`platform-staff.ts:87`) and the rollback request is kept. The r2 probe never passes `listingId`, so only the lane guard proves the listing-state fix.
2. **Hard block vs advisory: PASS.** "No Section 8" blocks at all three doors. "family room / master bedroom / walking distance" gets no state finding at any door. Bare "age" is an advisory, and so is "55 and older".
3. **m1606: PASS.** Every column it touches exists (`scripts/schema-snapshot.ts:666`, with `evidence` NOT NULL at `m744:38`). Ordinary listing copy: 1 hit in 15 lines. All 9 discriminatory phrases are caught. The sources are real: HUD's Achtenberg memo of 9 Jan 1995, 42 U.S.C. 3604(c) and real state agencies. The agency titles are generic, though, and NY/MA/CO/NJ carry no URL.
4. **Logo rule: FAIL.** The gate behaves well:
   - an image post, a flyer, an Instagram post, a page with no logo, and a refused read are all held with "Add your logo";
   - another tenant's team logo is not used, and an own-team logo passes;
   - "[logo]" in the text does not count as a logo;
   - text posts and SMS carry the brokerage name.

   But see P1-a and P1-b.
5. **Census: FAIL.**
   - The denominator checks out: 54 = 37 judged + 9 other lanes + 8 excluded.
   - The two built-in controls pass.
   - No `lib/ads/*` file is in the denominator.
   - Detection is by token: any file that mentions both a logo field and a cascade function counts as covered. I drove two planted files that use the logo wrongly, and both counted as covered. This blind spot is not published.
6. **Fixture moves: PASS.** Each guard only gains a fixture logo and a held control; no assertion is weakened. k3 lacks the "FIXTURE MOVED" tag. I did not run those five guards.

**Findings**
- **P1-a, OBSERVED.** Ad creatives are gated only by `evaluateOutbound` (`lib/ads/ad-creator.ts:388`). Nothing in `lib/ads` resolves a logo or holds without one. Expected: held with "Add your logo", and listed in the census.
- **P1-b, OBSERVED.** The listing plan is held only when the seller opens it (`app/portal/listing-plan/[id]/page.tsx:247-248`), after the agent approved it. The seller sees "isn't available", and the "add your logo" step goes only to `console.warn`. Expected: hold at approval, with the step shown to the agent.
- **P2, OBSERVED.** The military pattern flags "no veterans day closures".
- **P2, INFERENCE.** The tenant site (`app/site/[slug]`) counts as covered but publishes without a logo when none is on file.
- **P2, OBSERVED, pre-existing and outside this lane.** "active adult community" blocks (`fair-housing-patterns.ts:46`), and a bare "familial status" blocks outbound messages (`rule-evaluators.ts:95`).

**Guard lines**
- law-rule-healing: 121 passed, 0 failed
- compliance-gate: 27 passed, 0 failed
- brand-cascade: 28 passed, 0 failed (54 modules; judged 37/37; other lanes 2/9)

**Evidence label:** SIMULATED only: in-memory client, no live rows, nothing rendered and opened. I could not check whether live `notifications.brokerage_id` accepts null.

Files are in `/tmp/claude-0/s/693151051605/scratchpad/probes/natr5/`:
- `p-natr5.ts` (my probe for items 2 and 4) and `p-natr5.log`
- `r2-p1-doors.log`, `r2-p2-zone-heal.log`, `r2-p3-dissent.log`
- `g-law-rule-healing.log`, `g-compliance-gate.log`, `g-brand-cascade.log`
## r6 re-check (11649f184 + 5fdfc8297): NOT YET
- P1-b closed. P2: marketing-agent-actions.ts:133 ignores the read error, so a refused read lets the approval through.
- Census: the second plant (logo taken from the cascade, published bare with no hold when none is on file) still counts as covered, and the blind spots don't name it. Blog, agent, team, recruiting, listing, form and event pages publish bare yet count as covered.
- Tenant site: the hold is in code but not driven.
- False positives: PASS.
- za 46/2: all seven stale citations are the lane's line moves, including improvement-proposals.ts:536, which NAT-1.2 moved. Re-anchor them in the lane.


## r8-r12 final re-check (2bde66b1c): NOT YET

**Verdict: NOT YET.** One P1 remains: r8 broke the regeneration of MLS images. The fix is one line.

**Must-pass** (driven cases are SIMULATED)
1. **Logo validation reads only our storage: PASS.** Seven outside addresses are held with zero fetch calls, zero storage clients and zero downloads, my own fetch spy included (`lib/branding/logo-readable.ts:21-46`). These are refused: a plain `..`, `%2e%2e`, an encoded slash with `..`, the wrong scheme, a look-alike host and a signed URL. A non-image object in our bucket is held. Nothing is fetched, so no redirect surface remains. The team path cannot escape: the team id must match a row in the tenant, and the file extension cannot contain a dot. See P2-a for the one gap.
2. **Team logo upload: PASS, except one case not driven.** The guard drives:
   - a lead uploading their own team's logo;
   - a lead refused for another team;
   - another tenant's team refused;
   - an owner uploading for any team;
   - a non-image refused.

   The tenant comes from the session, and read-only acting is refused (`brand.ts:310`). Typed logo fields are gone, and the save action no longer writes `logo_url`. The office-broker limit rests on `agentWorkInListScope` and is read from code only.
3. **Brokerage logo: PASS.** On a brokerage tier the team lead is refused; on a team tier the lead may; a broker may; an unreadable tier refuses. It reuses `resolveTenantPayer` (`logo-authority.ts:7-11`).
4. **Gate's team logo: PASS.** A team member, a lead who is not a member, a passed `teamId`, and the no-team control all get the right logo. There is no second resolver.
5. **`noLogo`: FAIL,** because of P1 below. The guard's MLS case sets `mlsClean` itself, so it never exercises the cron.
6. **Labels: PASS.** Three checks now read RULE MOVED BY THE OWNER (OI-W160-13) and one is a typed field removed under the same ruling. The rest are FIXTURE MOVED. No assertion was weakened and no baseline raised.
7. **migration-claim limit: PASS.** `NOT_APPLIED_BASELINE = 7` (`migration-claim-guard.ts:484`), unchanged since before the lane. The red is unapplied migrations, which is the integrator's to resolve.

**Findings**
- **P1, OBSERVED.** The MLS regeneration cron sends `noLogo: isMls` and never `mlsClean` (`app/api/cron/marketing-image-regen/route.ts:130`). Since r8, `generateImage` therefore refuses it with "add your logo", and the asset is marked failed. My probe p2 drove this. Fix: send `mlsClean: isMls`.
- **P2-a, OBSERVED.** `logoStoragePath` accepts any tenant's object, so `b2/logo.png` passes for tenant b1. `global-settings.ts:357` saves whatever logo address a request sends. A tenant can therefore carry another tenant's logo. Expected: the path must start with the tenant's own folder or its own team's.
- **P2, OBSERVED.** No test drives the office broker.
- **P2, OBSERVED.** The fixture label says "fetchable image", but nothing is fetched.

**Guard lines**
- brand: 79 passed, 0 failed
- os-coverage-ledger: 189 passed, 0 failed
- law-rule-healing: 124 passed, 0 failed

Files are in `/tmp/claude-0/s/693151051605/scratchpad/probes/natr12/`:
- `p1-logo-ssrf.ts` and `p1-logo-ssrf.log`
- `p2-mls-regen.ts` and `p2-mls-regen.log`
- `g-brand.log`, `g-os-coverage-ledger.log`, `g-law-rule-healing.log`