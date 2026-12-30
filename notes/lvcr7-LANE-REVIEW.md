# LVC r6-r7 review (4f98c31c2): NOT YET

**Verdict: NOT YET.** Two must-pass items hold up. The logo hold is missing on the ordinary scheduling path, and a texted STOP can block a later all-channel opt-out.

**Must-pass**
1. **Texted STOP: PASS, with two notes.** Driven SIMULATED: the STOP records `sms_stop`, which blocks texts and automated calls (that follows OI-W160-10). Email and mail stay allowed. An existing row is never rewritten: the insert comes back as a duplicate (23505) and keeps its old reason, and no update is issued.
   - **Before m1602**, the fallback writes `explicit_opt_out`. That over-blocks email, and m1347 makes the row permanent. It is legally safe but contradicts the owner's rule, so apply m1602 before deploying.
   - **WhatsApp and RCS STOPs** also block plain SMS. `SuppressionChannel` has no whatsapp value (`check-suppression.ts:28`). This over-blocks, which is the safe direction.
2. **m1607: PASS.** Run in a throwaway Postgres 16: JSON objects stay objects, other text becomes a JSON string, `->>` works, and a malformed `{` rolls back the whole migration. After the change, `= 'video_project:x'` errors 22P02, but no `.eq`, `.like` or `.ilike` on `post_brief` remains in lib or app.
3. **Logo: FAIL.** Coordinated posts resolve the logo through `resolveBrandContext`, hold with no logo, and are checked again at publish (`coordinated-posting.ts:500-505, 664`). But `social-publishing.service.ts:171-176` passes `mediaUrls` to `runComplianceGate`, whose parameters have no media field (`real-estate-compliance-gate.ts:125-131`). Text-only posts do get the brokerage name, through `assemble-disclosures.ts`.
4. **Seats: PASS.** The account is read inside the post's tenant (`publish-social-posts/route.ts:442`), every door uses `postingAccountVerdict`, and a hold is deferred at most 96 times (about one day) before the post is parked.
5. **Labels: PASS.** In r6 and r7 no `check(` line was removed and no baseline was raised. The labels are FIXTURE MOVED, WORDING MOVED and one stricter fake. One nit: the lane guard's own line 329 says "RULE MOVED (integrator ruling)" rather than BY THE OWNER.

**Findings**
- **P1, OBSERVED.** At the gate in `social-publishing.service.ts`, an image post with no logo returns `passed=true`. My probe shows it. Expected: held with "Add your logo". The lane guard misses it because it swaps in a fake gate (`wave160-lv-comms-guard.ts:845`) and only regex-checks the source (`:851`).
- **P1, INFERENCE (depends on a live unique index on the phone).** If someone texts STOP and later says "never contact me" by phone only, the second write reports success but the row stays `sms_stop`, so email stays open. My probe reproduces this with a modelled unique key.
- **P2, OBSERVED.** A logo can be applied twice. `generateImage` already puts a logo at the bottom (`image-generation.ts:330`), and coordinated posting adds one at the top (`:390`), with no marker to stop the second.
- **P2, OBSERVED.** A video link with no file extension is treated as a picture, so the post is held when it need not be.
- **P2, OBSERVED.** `certification-issued-simulator.ts:59` ignores a read error.
- **Unresolved.** The fallback matches on `/reason_check/`, and m1602 drops a constraint by that name. Neither name was checked against the live database.

**Guard lines**
- `wave160-lv-comms-guard: 221 passed, 0 failed · evidence SIMULATED`, LANE_EXIT=0
- `RESULT: 80 passed, 0 failed ✅ CHECK_VOCABULARY_PASS`, VOCAB_EXIT=0

**Probes** (SIMULATED): 16 checks passed, and several of them pin the defects above. The Postgres 16 cluster used for m1607 is still running on port 55437 under `/tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/pg`.
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/probe-stop-logo.mts
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/probe-stop-logo.out
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/m1607-probe.sql
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/m1607-probe.out
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/lane-guard.out
- /tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/check-vocab.out

## r8-r9 re-check (544cf5cdd): INTEGRATE with conditions

**Verdict: INTEGRATE**, on three conditions. The migrations must be applied in order (m1602, then m1607, then m1608) before this code is relied on. The NAT gate canary must run. The two P2s below are carried to the next round. Lane guard at 544cf5cdd: `238 passed, 0 failed · evidence SIMULATED`, LANE_EXIT=0.

1. **STOP, then full opt-out: fixed.** In local Postgres 16, m1608 refuses to run before m1602. Widening `sms_stop` to `explicit_opt_out` succeeds. Narrowing, moving off a terminal reason, `federal_dnc` to `sms_stop`, and moving `manual_admin` are all refused. A change to any other column is refused, including a widen that also edits `notes`, and so are DELETE and TRUNCATE. Provenance stays as it was, and the m1346 clear of `source_brokerage_id` still works. In the in-memory probe, the full opt-out widens the row and email is blocked.
   - **New P2 (OBSERVED):** the writer treats `spam_complaint` as channel-scoped and skips it behind an `sms_stop` row (`suppression-list.ts:34`), so email stays open. The reader treats `spam_complaint` as binding every channel (`check-suppression.ts:147`). `TELEPHONE_ONLY` (`:32`) is never used; the skip set should be built from it.
2. **Double logo: same logo is fixed.** A picture already carrying the same logo is no longer stamped again. A different logo's marker still gets the sender's logo, so one image ends up with two logos. That is a bug, not correct behaviour: the rule is one logo per picture.
   - **P2:** carousel slides draw the logo themselves (`remotion/CarouselSlide.tsx:89`) and carry no marker, so a coordinated carousel would be stamped twice. This is inferred from the code paths; I did not drive it.
3. **Video type: PASS.** It comes from the tenant's media records, then the stored file's metadata, then the file extension. The URL itself is never fetched.
4. **Simulator and label: PASS.** The simulator now throws on a refused read. The label now says integrator ruling OI-W160-10, and no check was removed.
5. **Gate fields: PASS.** LVC sends exactly `mediaUrls` and `platforms` (`social-publishing.service.ts:173`, `coordinated-posting.ts:447` and `:561`), which match the NAT gate's parameters. The canary should also check the team logo for each sender.

The throwaway Postgres cluster is stopped and removed. Files are in `/tmp/claude-0/s/693151051605/scratchpad/probes/lvcr7/`:
- `m1608-probe.sql`
- `m1608-probe.out`
- `probe-r9.mts`
- `probe-r9.out`
- `lane-guard-r9.out`