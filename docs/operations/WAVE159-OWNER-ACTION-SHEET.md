# Wave 159 — the owner's work order (2026-12-07)

**For:** the owner (privileged SQL, Vercel, GitHub Actions, counsel, provider accounts, spend). **Drafted by:** wave 159, lane
159O, PASS 1, on 2026-12-07, from the repository and the Wave 159 lane reports available that day. **Lane 159O made no live
read and no write.** This sheet supersedes `WAVE158-OWNER-ACTION-SHEET.md` as the CURRENT list. The Wave 158 file stays as the
dated wave-158 record, and every row still open there is carried forward below. PASS 2 (after every implementation lane has
merged) refreshes the steps, the register and the tables from the final lane reports.

**Only real owner approvals are steps.** A thing the code already does, or that an agent or the integrator can do without the
owner, is not on this sheet as a step. Engineering follow-ups are listed in `WAVE159-OWNER-ITEMS.md` with status ENGINEERING.

**Where each "Live today" fact comes from.** Each one names its date and who read it. The database facts are lane 159B's
read-only SELECTs on project `hrvaqgvukzxfskkcrwbt` on **2026-12-07, 17:54–17:59 UTC** (LR45–LR54, recorded verbatim in
`WAVE159-LIVE-SECURITY-READBACK.md` Appendix B), which found the database unchanged since 2026-12-04. A lane cannot check a
deployment, a Vercel variable, a counsel sign-off or a provider contract; those say "owner step".

Required order (wave 159, lane 159O; the Wave 158 order with the Wave 159 database-hardening findings in place): "critical
Storage/Media policies; §R.6 if not applied; seed accounts; previous wave's migrations; this wave's migrations; database
hardening without a packet; encryption; counsel; provider licenses/contracts; owner product decisions; environment/build/render
hosting; owner-approved manual E2E; first preview and actual smoked customer journeys; public release decision."

`test:release-blockers` §H, `test:wave159-o` and the release rules (`scripts/release-rules.ts` `OWNER_ACTION_SHEET`, which
DERIVES the current sheet as the highest-numbered `WAVE<n>-OWNER-ACTION-SHEET.md`) read this file: the release-state table,
the `- R6 status:`, `- MANUAL-E2E status:` and `- m<NNNN> status:` lines, and every step's fields in the order above.
Executable SQL stays ONCE in `docs/operations/OWNER-SQL.md`, `WAVE159-OWNER-SQL-PACKETS.md` and the files they name. This
sheet cites them by section and pastes none of it. Every open row of the register `WAVE159-OWNER-ITEMS.md` (OI-…) is named on
this sheet.

## The five release states (one source: `lib/platform/go-live-readiness.ts` `RELEASE_STATES`)

The five states are separate. No state implies another, a green CI sets none of the live ones, and the owner alone authorizes
public release. A complete green branch may still be NOT READY for public subscribers.

<!-- release-states:start -->
| State | Status | Date | Origin | Reader | Evidence |
|---|---|---|---|---|---|
| CODE GREEN | NOT MET | 2026-12-29 | — | integrator | wave 160 is integrating product changes after head fcb940be866f9ff734ecc66edbe336a0d525aede (certified 2026-12-29: guards run 52483942971 green, both halves; build run 52483956599 green), so that certification covers an OLDER tree; this row is rewritten MET only by a sheet-only commit after the new head's own full chain (GUARD_EXIT=0), guards and build runs are green |
| SECURITY READBACK GREEN | NOT MET | 2026-12-07 | live_read | lane 159B (postgres, read-only SELECTs) | read 2026-12-07 17:54–17:59 UTC on hrvaqgvukzxfskkcrwbt (LR45–LR54): the five private document buckets have 19 bucket-wide PERMISSIVE policies and 0 RESTRICTIVE; listing-media has 4 PERMISSIVE and 0 RESTRICTIVE; §R.6 not applied (all 10 fingerprints equal 2026-12-04); m1347 and m1348 not applied; 4 portal seed seats unlinked; 0 policies name an office; anon holds TRUNCATE on 809 of 813 public tables; the two-tenant live checks NOT RUN. Open: R-1 … R-8 of WAVE159-OWNER-SQL-PACKETS.md. |
| LEGAL/LICENSING READY | NOT MET | — | — | — | no counsel sign-off of any exact versioned document and no provider licence or contract recorded (steps 9 and 10) |
| PREVIEW LIVE VERIFIED | NOT MET | — | — | — | no deployment exists; the owner-approved manual E2E has not run (steps 13 and 14) |
| PUBLIC RELEASE AUTHORIZED | NOT MET | — | — | — | the owner has not said go; three of the other four states are NOT MET and blockers are open |
<!-- release-states:end -->

### How CODE GREEN is written MET, and what may change after it

- **The row that counts is this sheet's.** The Wave 158, 157 and 156 rows read NOT MET and say they are superseded. The rule
  refuses a superseded row that reads MET (`supersededRowHonest`).
- **The exact form the row must take** (`releaseStateVerdict`, `codeGreenSha`):
  `| CODE GREEN | MET | <YYYY-MM-DD> | ci | integrator | head <full 40-character sha>: guards run <id> green, both halves; build run <id> green; chain log final line GUARD_EXIT=0 |`
  Write `head <sha>` FIRST in the evidence. Use `ci` (or `local_chain`) as the origin, an ISO date, and a run id of nine or
  more digits.
- **The files that may change AFTER the certified commit without making the row stale** (`CODE_GREEN_EXEMPT`, derived):
  `docs/operations/ACTIVATION-CHECKLIST.md` and every `docs/operations/WAVE<n>-OWNER-ACTION-SHEET.md`. Any other change
  makes the row certify an OLDER tree, and it reads NOT MET. That includes the final report, the source map, the register, an
  OWNER-SQL status line or a migration header, so commit those BEFORE the commit you certify.
- **A shallow checkout refuses.** When a checkout does not hold the certified commit, the row reads NOT MET (unknown means
  refused). CI's chain halves check out full history for this reason (CLAUDE.md §8).

### What was run on the certified commit

The final report could not quote these, because it is part of the commit they judge. The integrator records them here on
2026-12-29. Everything below is SIMULATED proof (guards in memory, counted provider stubs), except the CI runs, which are
GitHub's own. CODE GREEN says the code and its guards are green. It does not say the live database is safe, the legal text is
approved, a preview works, or that release is authorized. Those are the four rows below it, and none of them is MET.

- **Certified commit:** `fcb940be866f9ff734ecc66edbe336a0d525aede`, the wave-160 head. It holds the round-QZ head
  `e2bec634b` and its certification, the wave-160 fix lanes F1 (consent), F2 (money), F3 (security) and F4 (signed documents)
  with their integration, and the fixes for the two defects the pull request's automated review found on `61d7b2cdd`:
  - A completed envelope sent from the platform's own DocuSign account kept nothing and answered 500 to every redelivery.
  - A stop whose suppression-list row was refused was acknowledged as honoured, although a send to the bare number or
    address would still have reached the person.

  Each fix has a check that fails on the old code: `test:wave160-f1` 43 passed on this head, and 41 passed with 2 failed on
  `61d7b2cdd`; `test:esign-default-rule` 59 passed on this head, and 56 passed with 3 failed on `61d7b2cdd`.
- **The wave-160 head before it, not certified:** `61d7b2cdd`. Its full chain ended `GUARD_EXIT=0` (2026-12-29 04:28:05 to
  05:31:48 UTC) and its CI was green after one unchanged re-run of the build's `dashboard` half. That half went silent about six
  minutes in and was cancelled at its timeout, with no compile error. But the automated review found the two defects above.
- **The full chain**, alone on a clean tree: `NODE_OPTIONS="--max-old-space-size=14336" npm run guard`, 2026-12-29 05:48:01
  to 06:56:18 UTC, the chain's 1,271 steps (1,274 npm script headers in the log), final line `GUARD_EXIT=0`, and the tree was
  still clean afterwards. Its first step is the type-check, both programs.
- **CI on that exact commit**, all green on the first attempt: guards run 52468607036 (push) and 52468618141 (pull request),
  each with both halves and the verdict job green; build run 52468618187 (both halves and the verdict green; the full build is
  skipped by design). The pull request's automated review (Vercel Agent Review, check run 162314820393) completed on this head
  with 0 suggestions, and the pull request has no open review threads.
- **The certification it replaces:** `e2bec634bdd969a5375618ceda17afbb8a35b270` (2026-12-29), the round-QZ head: guards runs
  52403273597 and 52403286001, build run 52403286073 (green on its sixth unchanged attempt), chain `GUARD_EXIT=0` 2026-12-28
  21:42:09 to 22:54:07 UTC. The local log of that chain was overwritten on 2026-12-29 at 03:25 UTC, after its figures were
  read, when the integrator's chain runner started on the next commit under the same file name; its guards runs are the record
  that survives. Wave 160 changed the tree after it.
- **What CODE GREEN does not cover:**
  - The FAIL, PARTIAL and OWNER-HELD rows of the acceptance ledger stay as they are.
  - The database packets round QZ applied live (2026-12-16 to 2026-12-28, m1570 through m1601) are recorded in their own steps
    below and in OWNER-SQL. CODE GREEN does not certify the live database (that is SECURITY READBACK, NOT MET).
  - The wave-160 provider comparison is a working document, not yet in this repository. Fix lanes F5 and F6, pilots A and B,
    and the owner report are not done.
  - No provider was called, nothing was posted, no ad money was spent and no outreach was sent.
## Step 1 — the five private document buckets (readback R-1; OWNER-SQL §F, then §G, in the order of §N.1)

- **Status (2026-12-16, wave 159 round QZ): DONE through m1570 and m1571** (ledger `20261216162905`, `20261216162940`), applied by the integrator under the owner's §10 authorization after an independent review. §F's four and §G's seven policy statements ran word for word inside them; the 19 bucket-wide signed-in policies are gone; readiness reads `owner_scoped` ×4, `offer-documents` and `documents` `service_only`; 0 objects (round QZ evidence 11-storage-applied.md). Obligation O1 is discharged. The two-tenant N28 storage rows are read in the final N28 run (evidence 13). The text below is the step as written before the apply and is kept as the record.
- **Category:** critical Storage/Media policies
- **Live today (2026-12-07 17:54 UTC, lane 159B, LR45):** `agent-documents`, `brokerage-forms`, `client-documents`,
  `offer-documents` and `transaction-documents` are private buckets with 0 objects, and 19 PERMISSIVE bucket-wide policies for
  `authenticated` name them; 0 are RESTRICTIVE. `documents` has 0 policies (service only). Register OI-01. **Put no customer
  material in these buckets before this step's After read.**
- **Who:** the integrator, under the owner's §10 authorization of 2026-12-15, once the reviewed storage packet exists (lane SQ-ST), or the owner from the Dashboard (Storage → Policies). CORRECTED 2026-12-16: an earlier line said `postgres` is refused; that was never measured and is false — `postgres` creates, alters and drops `storage.objects` policies (round QZ evidence 09-storage-privilege-probe.md, rolled back).
- **Before:** WAVE159-OWNER-SQL-PACKETS.md R-1 "Before": run LR45 and expect 19 bucket-wide policies, 0 RESTRICTIVE and 0
  objects. STOP if any object exists or the read differs.
- **Do:** OWNER-SQL §F, then §G (route B), in the order of §N.1.
- **After:** Positive: LR45 shows 0 bucket-wide rows on the five buckets, and OWNER-SQL §J shows 0 bucket-wide and 11 owner
  policies. Negative, with two tenants: a tenant A seat lists tenant A's object and is REFUSED a read and an upload under tenant
  B's folder, and an anonymous request is REFUSED both.
- **Rollback:** OWNER-SQL §G "Rollback" and §Q.2. They re-open the exposure, so use them only to undo a broken apply, and write
  down that you did.
- **Risk and cost:** no spend. Risk: a wrong policy locks staff out of their own documents; the Before read and the per-bucket
  rollback limit that.
- **Unblocks:** obligation O1; part of SECURITY READBACK GREEN.

## Step 2 — listing-media tenant folders (readback R-2; OWNER-SQL §M.1)

- **Status (2026-12-16, wave 159 round QZ): DONE through m1572** (ledger `20261216163022`), which SUPERSEDES §M.1: the four PERMISSIVE bucket-wide listing-media write policies (and those of agent-media, media and business-cards) were dropped and four path-scoped writes behind `media_bucket_path_writable` took their place, so the RESTRICTIVE block was not run; public reads unchanged. OWNER-SQL §M.1 reads RESOLVED with the date and ledger version. Obligation O1-LM is discharged (round QZ evidence 11-storage-applied.md). The text below is the step as written before the apply and is kept as the record.
- **Category:** critical Storage/Media policies
- **Live today (2026-12-07, lane 159B, LR45):** 4 PERMISSIVE listing-media policies (delete, update and upload for
  `authenticated`; read for `public`), all bucket-wide, and 0 RESTRICTIVE. Register OI-02.
- **Who:** the integrator under the owner's §10 authorization, or the owner — the same correction as Step 1: `postgres` can write these policies (round QZ evidence 09).
- **Before:** LR45. Expect 4 PERMISSIVE and 0 RESTRICTIVE.
- **Do:** OWNER-SQL §M.1 as one transaction. Do not use §L L3, which is superseded and too wide.
- **After:** Positive: §N.1c lists the 3 `listing-media tenant listing folder *` RESTRICTIVE rows beside the 4 permissive ones,
  and the public read still serves a published photo. Negative, with two tenants: a tenant A agent's upload into a tenant B
  listing folder is REFUSED, while the same agent's upload into a tenant A folder succeeds. The integrator then writes §M.1's
  status line `- Status: RESOLVED <date> — N.1c shows the 3 RESTRICTIVE rows`.
- **Rollback:** the §M.1 rollback drops the three RESTRICTIVE policies; the four permissive ones are never touched.
- **Risk and cost:** no spend. Risk: a folder-naming mismatch refuses legitimate uploads; the positive / negative pair shows it.
- **Unblocks:** obligation O1-LM; part of SECURITY READBACK GREEN.

## Step 3 — §R.6, the five deal tables' INSERT side (readback R-3)

- **Category:** §R.6 if not applied
- **Live today (2026-12-16: APPLIED — see the R6 status line below; on 2026-12-07, lane 159B, LR46 and LR51, it read NOT applied):** then, all 10 `trx_agent_*` / `trx_broker_*` fingerprints equaled
  the 2026-12-04 reading and every `trx_agent_*` WITH CHECK was `brokerage_id = current_user_brokerage_id()` only; 0 rows on
  the five tables. After the 2026-12-16 apply every `trx_agent_*` names the deal. Register OI-03.
- **Who:** the owner, in the Supabase SQL editor (`postgres`, the table owner). **Decide first:** the held text keeps the
  transaction coordinator (`tc`) in its tenant-wide broker tier, which conflicts with OC-5 (a coordinator reaches assigned deals
  only). Take the assigned-deal arm m1348 uses, or rule otherwise, before running it.
- **Before:** packet `docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md` §6 step 2, compared with LR46. Save the output,
  which is the rollback text. If it differs, STOP.
- **Do:** the packet's §3 block (OWNER-SQL §R.6), with the coordinator arm the owner chose.
- **After:** packet §6 step 4: 10 rows, every `trx_agent_*` names the deal. Positive: an agent on the deal inserts a
  participant row. Negative, with two tenants: the step-5 two-tenant script ends in ROLLBACK, and its "expect REFUSED" lines
  read REFUSED, including tenant B's broker inserting on tenant A's deal and a coordinator inserting on a deal not assigned to
  them.
- **Rollback:** packet §7, narrowest first (R-1, R-2). R-3 is a full revert, used only on a recorded owner decision.
- **Risk and cost:** no spend. Risk: a seat that should insert is refused; the narrow rollbacks undo one table at a time.
- **Unblocks:** obligation R6; part of SECURITY READBACK GREEN.
- **Status line** (read by `scripts/release-rules.ts` `r6AppliedLive`). It lifts R6 only when it reads `APPLIED LIVE <date> —`
  with the project id, the After read's `10 rows` and the two-tenant `REFUSED` lines.
- R6 status: APPLIED LIVE 2026-12-16 — hrvaqgvukzxfskkcrwbt AFTER read-back 10 rows (every trx_agent_* names the deal; every trx_broker_* is the desk tier with the assigned-only coordinator arm of OC-5, as R-3 directs); two-tenant script (§6 step 5) in one transaction on the live project, 11 of 11 as expected, every expect-REFUSED line REFUSED (tenant B's broker on tenant A's deal, a coordinator on an unassigned deal, a coordinator after its assignment ended), then ROLLBACK; applied by the integrator under the owner's §10 authorization of 2026-12-15 (ledger 20261216033334, round QZ evidence 02-applies.md §25). The packet's role path read 42P17 that day (the recursion m1565 removed); the N28 re-run after m1565 reads m1348's 32 gating checks 32 of 32.

## Step 4 — the four portal seed seats (readback R-6; OWNER-SQL §I)

- **Category:** seed accounts
- **Live today (2026-12-07, lane 159B, LR47):** 4 `contact` seats (…0013–…0016) in tenant `b0000000-…-0001`, all active, all
  unlinked; each has exactly 1 same-tenant unlinked Contact and 0 other-tenant matches. Register OI-06.
- **Who:** the owner (a data decision), in the SQL editor. Route A, LINK, is recommended.
- **Before:** LR47 and OWNER-SQL §K Q8 (`ok_pairs = 4`).
- **Do:** OWNER-SQL §I Remediation A (§N.2 order), which returns exactly 4 rows or raises.
- **After:** Positive: LR47 shows the four seats linked, and each linked seed signs in to its own portal Contact. Negative, with
  two tenants: a seed linked in tenant A cannot open tenant B's portal Contact. The integrator writes §I's status line
  `- Status: RESOLVED <date> — census 0`.
- **Rollback:** §I Rollback A restores exactly what A linked. Nothing is deleted.
- **Risk and cost:** no spend. Risk: a wrong link gives a seat the wrong portal; Remediation A's four-row check refuses any other count.
- **Unblocks:** obligation O2; part of SECURITY READBACK GREEN.

## Step 5 — the Wave 158 migrations: accept or roll back each of the six

- **Category:** previous wave's migrations
- **Live today (2026-12-07, lane 159B, LR50):** m1201, m1202, m1241, m1261, m1291 and m1346 each have their migration-history
  row, and each file's first line reads `APPLIED LIVE 2026-12-03 … AWAITING OWNER ACCEPTANCE`. They agree. The integrator applied
  them on 2026-12-03 without the owner's prior approval. Register OI-09. The Wave 157 acceptance of m1180 and m1190 is carried
  from the Wave 158 sheet (step 5 there) and is still not recorded.
- **Who:** the owner. Acceptance is the owner's own re-read of the live database, not this sheet.
- **Before:** `WAVE159-LIVE-SECURITY-READBACK.md` §3 (the objects each file created, read 2026-12-04 and 2026-12-07), beside the
  Wave 158 sheet's step 6 BEFORE / AFTER for each file.
- **Do:** re-read each file's AFTER on the live project, then write one dated line per file on this sheet: accepted, or rolled
  back with the file's own rollback block.
- **After:** Positive: each re-read matches the readback §3 row. Negative: per the Wave 158 sheet step 6 — for example a second
  open deal-move case for the same deal is REFUSED, and tenant B reads no tenant A consent row.
- **Rollback:** each file's own rollback block (Wave 158 sheet step 6 repeats them). Every table held 0 rows on 2026-12-07.
- **Risk and cost:** no spend. Rolling back m1346 re-opens an opt-out naming a brokerage that is not on file.
- **Unblocks:** the owner's acceptance of the Wave 158 schema. Applying or accepting a migration is not a release state.

## Step 6 — this wave's migrations (Wave 159 owner SQL packets, NOT APPLIED)

- **Category:** this wave's migrations
- **Live today:** the list of files comes from **reading the directory** `supabase/migrations/` for files whose first line names
  Wave 159, or whose number is above the last migration applied live (m1346, applied live 2026-12-03, per the readback). A directory read **says
  nothing about the database**. The database read is lane 159B's of 2026-12-07 (LR50): 0 migration-history rows newer than
  m1346, so none of these packets had been run on that date. **Round QZ status (re-read live 2026-12-16):** under the owner's §10
  authorization of 2026-12-15 the integrator applied 52 of these files live (and owner-sheet Step 3 with the R6 correction), each
  after its own BEFORE and with its AFTER readback and rolled-back probes; the ledger holds 1062 rows, head `20261216043543` m1414,
  applied last. Three stay HELD and NOT APPLIED: m1353 (counsel), m1500 (the owner's call), m1510 (`team_members` holds 0 rows).
  m1369 and m1472 were HELD for their code precondition only; once `test:wave159-b` §H read PART B is READY and `test:wave159-qr`
  read 0 signed-in readers on the integration head, both were applied live on 2026-12-16 (ledger `20261216144833` m1472 and
  `20261216145025` m1369, 1065 rows; round QZ evidence 08-m1472-m1369-applied.md). N28 after the batch is still BLOCKED
  (PASS 666 of 1302; 56 ALLOWED-where-refused, all named to a held packet, a privileged storage step or a follow-up), and the AFTER
  probe found a P0, a 42P17 recursion in the `users` policies, whose fix is a new packet, m1565, proven in a rolled-back transaction, independently reviewed and applied live on 2026-12-16. There were 31 files then; each has its own line below, and the
  integrator's allocation of numbers is in the lane report (no two files share a number; the video-templates packet first
  filed as m1347 is m1351, register EN-03, closed). `test:wave159-o` fails unless every such file has its status line below and
  the line's state matches the file's own first line; a packet a later lane brings turns it red until its line is added.
  **Apply order, safest first:** (1) the database locks that stop one signed-in person rewriting their own role, split, vendor
  or money rows, in this order: m1373, m1374, m1376, m1370, m1371, m1380, m1382, m1378, m1387, m1379; (2) the narrower reach and
  money locks, **m1415 FIRST** (moved here from group (4), lane QS 2026-12-15: m1383, m1348, m1398 and m1388 read `transaction_assignments.ended_at`, which m1415 adds, and each one's step 0 refuses without it; m1415 depends on nothing), then m1381, m1383, m1384, m1385, m1386, m1377, m1347, m1348, then round Y's coordinator reach, m1398 and m1399, then round Z's team-lead contact reach, m1465 (after m963 and m431); (3) packets with a dependency: m1349 before m1375, then
  m1350, m1361, m1351, m1365; m1388 (the reach rule and the read door only — its former Part B is m1472 since 2026-12-15) after m1375, m1386 and m1415; m1369 only after the reads named in Packet 19 move to the service path; round Y's: m1400 after m1349 and m1375, then m1401; m1404, then m1405 (its Part B ends the sessions of the connections it quarantines); m1406, then m1407; and LATER, m1472 (the column revoke on the listing's private terms) after m1388 and only once the code table in Packet — m1472 has no BREAKS row left (`test:wave159-b` prints READY; lane QR is moving the sites); (4) feature packets that
  change no reach: m1372, m1354, m1355, m1360, m1402, m1403, m1408, and round Z's m1470 and m1471 (independent of each other); (5) m1353 last among the packets that change behaviour, and only after counsel approves the exact words (step 9); (6) m1414, Step 7's TRUNCATE sweep, after every packet above has run and its AFTER passed, so the N28 AFTER run finds it last. Each
  line's "Needs first" names its own dependency. Registers: every OI-SEC row, OI-04, OI-05, OI-19, OI-23 to OI-26, OI-A0-2, OI-A1-1,
  OI-D-2, OI-K2-1, OI-L-1, OI-S-1 and OI-V-1 (the register says which packet each belongs to).
- **Who:** the owner, or platform-owner execution with the owner's explicit approval recorded first, in the Supabase SQL editor
  of project `hrvaqgvukzxfskkcrwbt`. No lane, agent or integrator runs a packet.
- **Before:** for each file, the BEFORE in its sub-list below. If any value differs, STOP.
- **Do:** run one packet at a time in the order above, then its AFTER read, and save both results. Replace the packet's first line with
  `-- OWNER APPROVED AND APPLIED <date> — <who> — <where the saved result is> — Wave 159` (WAVE159-OWNER-SQL-PACKETS.md, "How
  a packet becomes live"), and tell the integrator, who updates the status line below and regenerates the schema caches.
- **After:** Positive: per file below. Negative: per file below, each with two tenants (tenant A and tenant B) where the packet
  touches tenant data. The two-tenant checks in the lane guards are **SIMULATED**; nobody has run them with real sessions.
- **Rollback:** each file's own rollback block, cited below.
- **Risk and cost:** no spend. Until a packet runs, the code that needs it refuses or degrades in words, as each line says.
- **Unblocks:** the doors below. Running a packet is not a release state.

- m1373 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1373-a-user-cannot-rewrite-their-own-role-tenant-or-office.sql` (159B finding A, P0; register OI-SEC-1; readback LR61, LR73, LR79); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025538` `m1373_a_user_cannot_rewrite_their_own_role_tenant_or_office`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §1; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a signed-in user can no longer rewrite their own account row's role, tenant, office, team or platform-staff marker straight through the database; those columns are changed by the server only, and the identity-repointing function stops answering a browser.
  - Needs first: none; run first.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 13 (LR61: the row policy and the table-wide update grant are open to anon and authenticated).
  - AFTER: Positive: a test user still updates their own first name; the server (service role) still changes role, team and status. Negative: the same test user setting their own `user_type` to `admin` is REFUSED (42501), and a public sign-up of a new e-mail that asks for `admin` and a tenant lands as a plain contact with no tenant. Run each as tenant A's seat and as tenant B's seat.
  - ROLLBACK: the file's own ROLLBACK (restores the LR61, LR73 and LR79 state), WAVE159-OWNER-SQL-PACKETS.md Packet 13 "Rollback".
- m1374 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1374-an-agent-cannot-rewrite-their-own-split-fees-team-or-office.sql` (159B finding B, P0; register OI-SEC-2; readback LR61, LR65, LR66, LR73); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025644` `m1374_an_agent_cannot_rewrite_their_own_split_fees_team_or_office`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §2; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: an agent can no longer rewrite their own commission split, desk, transaction, technology or E and O fees, autopay, brokerage, team or office; contact seats can no longer insert an agent row.
  - Needs first: none.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 14.
  - AFTER: Positive: a test agent still updates their own bio; the server still changes the split. Negative: the same agent setting `commission_split` to 100 is REFUSED (42501), and a contact seat inserting an agent row is REFUSED. Run each for tenant A's seat and tenant B's seat.
  - ROLLBACK: the file's own ROLLBACK (restores the LR61 and LR73 state), Packet 14 "Rollback".
- m1376 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1376-a-vendor-row-is-changed-only-by-tenant-staff.sql` (159B finding R2E-01, P0; register OI-SEC-4 and OI-SEC-14; readback LR72 to LR86); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025714` `m1376_a_vendor_row_is_changed_only_by_tenant_staff`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §3; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a vendor row is changed or deleted only by tenant staff, and a vendor or client seat can no longer give itself a wider access level, expiry, status, category or brokerage by editing its own row.
  - Needs first: none.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 16 (0 vendors held the paid tenant-wide level on 2026-12-07).
  - AFTER: Positive: a test agent of the vendor's tenant still edits a vendor's notes; the server still changes its access level. Negative: the vendor's own seat setting its `access_level` is REFUSED (42501), a client-portal seat deleting a vendor matches 0 rows, and a seat of tenant B changes nothing in tenant A's vendors.
  - ROLLBACK: the file's own ROLLBACK (restores the LR83 and LR84 state), Packet 16 "Rollback".
- m1370 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1370-a-lead-score-is-moved-only-by-staff-of-the-contacts-tenant.sql` (159B catalog sweep, P0; register OI-SEC-19; readback LR82, LR89, LR92); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025758` `m1370_a_lead_score_is_moved_only_by_staff_of_the_contacts_tenant`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §4; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the lead-score function stops answering the public and anonymous roles; a signed-in seat can move a score only for a contact of its own tenant.
  - Needs first: none.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 20 (LR92: the function is open to every role, with no tenant check).
  - AFTER: Positive: a test agent of tenant A moves tenant A's contact score by one; the server still calls it. Negative: an anonymous caller is REFUSED (42501), a seat of tenant B moving tenant A's contact is REFUSED, and a client or vendor seat is REFUSED.
  - ROLLBACK: the file's own ROLLBACK (restores the LR92 state), Packet 20 "Rollback".
- m1371 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1371-an-invitation-never-seats-someone-above-what-its-inviter-may-assign.sql` (159B catalog sweep, P0 role; register OI-SEC-20 and OI-B-1; readback LR90, LR93); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025803` `m1371_an_invitation_never_seats_someone_above_what_its_inviter_may_assign`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §5; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: an invitation row can never seat someone above what its inviter may assign: a team lead is bounded to the invite roles the product allows, and `superadmin` is never inviteable.
  - Needs first: none.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 21 (0 invitations on 2026-12-07).
  - AFTER: Positive: a test team lead of tenant A invites an `agent`; a test admin invites a `broker`; the server's own invite door still writes its row. Negative: the team lead inviting `admin` is REFUSED (42501), inviting as another user is REFUSED, and the admin inviting `superadmin` is REFUSED. Run each for tenant A and tenant B.
  - ROLLBACK: the file's own ROLLBACK (restores the LR93 text), Packet 21 "Rollback".
- m1380 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1380-a-cda-is-approved-and-signed-by-its-approvers-not-its-agent.sql` (159B2 R2A-13; register OI-SEC-7); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025828` `m1380_a_cda_is_approved_and_signed_by_its_approvers_not_its_agent`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §6; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: an agent can no longer mark their own closing disbursement form approved or broker-signed, or change its payout figures once approved; only the approvers do.
  - Needs first: none; the code's send-to-title check already refuses a self-approved form.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1380.
  - AFTER: Positive: the deal's agent still drafts and submits a form; a broker still approves and signs it. Negative: the agent setting `status` to approved on their own form is REFUSED (42501), and so is changing `agent_net` on an approved form. Run each for tenant A's agent and tenant B's agent.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1382 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1382-a-commission-distribution-is-written-by-finance.sql` (159B2 R2A-15; register OI-SEC-8); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025841` `m1382_a_commission_distribution_is_written_by_finance`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §7; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: who gets paid and how much on a deal is written by finance only, no longer by any agent, ISA or coordinator.
  - Needs first: none.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1382.
  - AFTER: Positive: the finance doors still write distributions; a broker's own session still adds one to a deal of its tenant. Negative: an agent, an ISA and a coordinator each posting a distribution are REFUSED (42501), and changing a pending row matches 0 rows. Run each in tenant A and tenant B.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1378 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1378-an-agents-cap-counter-is-kept-by-finance.sql` (159B2 R2A-02; register OI-SEC-6); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025845` `m1378_an_agents_cap_counter_is_kept_by_finance`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §8; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: an agent's commission-cap counter is changed by finance only, no longer by the agent or their team lead.
  - Needs first: none.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1378 (4 rows on 2026-12-07).
  - AFTER: Positive: the three changed policies name the finance check and the row count equals the BEFORE count; the finance door still updates a counter. Negative: an agent setting their own `cap_paid_to_date` to 999999 matches 0 rows, and a team lead on a member's row matches 0 rows; anonymous holds no update right.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1387 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1387-a-voice-profile-is-written-only-by-the-person-whose-voice-it-is.sql` (159B2 R3-02; register OI-SEC-16); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025851` `m1387_a_voice_profile_is_written_only_by_the_person_whose_voice_it_is`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §9; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a voice profile is written only by the agent whose voice it is; tenant staff read it but can no longer write another agent's.
  - Needs first: none.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1387.
  - AFTER: Positive: an agent creates, updates and defaults their own profile; the render cron still updates rows. Negative: agent B updating or inserting agent A's profile is REFUSED, and a vendor seat reads 0 rows. Run it in tenant A and tenant B.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1388 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1388-a-listings-private-terms-are-read-only-by-those-who-work-the-listing.sql` (159W R2E-04, P1; register OI-SEC-25); applied live (Part A only; Part B is m1472, held) by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216034350` `m1388_a_listings_private_terms_are_read_only_by_those_who_work_the_listing`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §32; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: one reach rule for a listing's private terms (its own agent, the team lead, an office broker, compliance, a coordinator ONLY on a listing it is assigned, platform), a reach-gated read door, a coordinator reading only its assigned listings (OC-5), and listing agreements following the same rule. It hides nothing by itself and breaks no reader; the column revoke that hides the terms is m1472 (its former Part B, split 2026-12-15).
  - Needs first: m1349, m1375, m1386 and m1415 (step 0 refuses without m1375, m1386 and `transaction_assignments.ended_at`).
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1388 (3 listings, 0 listing agreements on 2026-12-08).
  - AFTER: Positive: an agent reads its own listing's terms through `listing_private_terms`, and a coordinator reads exactly the one listing it is assigned. Negative: a colleague's listing returns no terms, an unassigned coordinator reads 0 listings (and so does one whose assignment ENDED), and a contact or vendor seat reads 0 rows from the door.
  - ROLLBACK: the file's own ROLLBACK (m1472's first, if it ran; restores the 2026-12-08 text), that packet's "Rollback".
- m1472 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1472-a-browser-role-reads-a-listings-private-terms-only-through-the-door.sql` (159W R2E-04, P1, formerly m1388 Part B; register OI-SEC-25); released from HOLD when `test:wave159-b` §H read PART B is READY and `test:wave159-qr` §A read 0 SESSION readers (21 SERVICE) on the integration head, then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216144833` `m1472_a_browser_role_reads_a_listings_private_terms_only_through_the_door`; BEFORE/AFTER readback and 9 rolled-back probes in round QZ evidence 08-m1472-m1369-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: revokes browser SELECT on `commission_rate`, `seller_walkaway_price` and `showing_instructions` of `listings`, so m1388's read door is the only way a signed-in session reads them; every other column is granted back by name.
  - Needs first: m1388 (step 0 refuses without its read door), and the code: 54 session-client sites in 29 files were refused whole at the split (2026-12-15), 0 on the integration head of 2026-12-16; the table is in WAVE159-OWNER-SQL-PACKETS.md Packet — m1472 and `test:wave159-b` prints whether it is READY or BLOCKED. Do not run it while BLOCKED.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1472 (the door exists; the three column privileges read t, t, t).
  - AFTER: Positive: every agent still reads the public facts of every listing, the door returns the agent's own listing's terms, and the service role still reads `commission_rate`. Negative: `select commission_rate` and `select *` on `listings` as an agent are refused (42501), for tenant A's agent and tenant B's agent.
  - ROLLBACK: the file's own ROLLBACK (run it before m1388's), that packet's "Rollback".
- m1379 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1379-a-stop-or-consent-flag-is-written-only-by-the-consent-door.sql` (159B from 159A0's P0; register OI-A0-2); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030023` `m1379_a_stop_or_consent_flag_is_written_only_by_the_consent_door`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §12; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a stop-calling or consent flag is changed only by the server's consent door; a signed-in or anonymous browser can no longer clear a person's own STOP.
  - Needs first: lane 159A0's server doors, which the file's header says are on the integration branch; without them the ISA hold toggle and the resume button are refused in words.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 18 (LR78).
  - AFTER: Positive: a test agent still edits a contact's notes and re-saves the same flag value; the server's consent door still sets or clears a flag. Negative: the same agent clearing a flag whose value is true is REFUSED (42501), setting `tcpa_consent` to true is REFUSED, and an ISA clearing a lead's text opt-out is REFUSED.
  - ROLLBACK: the file's own ROLLBACK (restores the LR78 state), Packet 18 "Rollback".
- m1381 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1381-an-agent-does-not-mark-their-own-fee-paid.sql` (159B2 R2A-14; register OI-SEC-9); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030338` `m1381_an_agent_does_not_mark_their_own_fee_paid`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §14; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: an agent can no longer mark their own brokerage fee paid, waived or smaller; the broker's finance door does.
  - Needs first: none.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1381.
  - AFTER: Positive: the broker's mark-paid door still marks a charge paid. Negative: the charged agent setting `status` to paid matches 0 rows, and deleting the charge matches 0 rows. Run each for tenant A's agent and tenant B's agent.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1383 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1383-a-transaction-commission-is-written-by-finance.sql` (159B2 R2A-08; register OI-SEC-10 and OI-SEC-22); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030343` `m1383_a_transaction_commission_is_written_by_finance`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §15; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a deal's commission lines are written by finance only; the deal's agent and a coordinator keep reading them.
  - Needs first: none.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1383.
  - AFTER: Positive: the finance door still marks a commission paid, and the deal's agent still reads the deal's lines. Negative: the deal's agent and a coordinator posting a commission line are REFUSED (42501), and changing a line's status matches 0 rows.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1384 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1384-a-vendor-grant-is-written-by-the-seat-that-oversees-the-contact.sql` (159B2 R2E-03; register OI-SEC-11); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030346` `m1384_a_vendor_grant_is_written_by_the_seat_that_oversees_the_contact`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §16; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a vendor's grant to a contact is written only by the seat that oversees that contact, no longer by any agent, team lead or broker for any contact of the brokerage.
  - Needs first: none.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1384.
  - AFTER: Positive: the vendor-access doors still grant and revoke, and an agent's own insert for their own contact succeeds. Negative: agent A granting a vendor access to agent B's contact is REFUSED (42501), and a compliance officer doing so is REFUSED.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1385 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1385-a-campaign-is-changed-by-its-owner-or-its-approver.sql` (159B2 R2D-02; register OI-SEC-12); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030349` `m1385_a_campaign_is_changed_by_its_owner_or_its_approver`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §17; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: an e-mail campaign is changed or deleted only by its owner or the seats that oversee them.
  - Needs first: none.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1385.
  - AFTER: Positive: the owner agent edits, schedules and deletes their own campaign; a broker does the same for an agent's. Negative: agent B (not on agent A's team) setting another agent's campaign to approved matches 0 rows, and deleting it matches 0 rows; the same for an ISA and a contact seat.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1386 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1386-a-contact-or-vendor-seat-does-not-read-listing-terms-or-showings.sql` (159B2 R2E-15; register OI-SEC-13); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030541` `m1386_a_contact_or_vendor_seat_does_not_read_listing_terms_or_showings`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §18; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a vendor or client seat no longer reads listing commission terms or other people's showing data; a linked buyer or seller still reads its own.
  - Needs first: none; it does not touch the four tables of m1377.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1386.
  - AFTER: Positive: an agent of the tenant reads and updates showing requests and reads the listing agreement; a linked buyer reads its own request. Negative: a vendor seat reading the commission rate gets 0 rows, and a contact seat reading another buyer's request gets none.
  - ROLLBACK: the file's own ROLLBACK (restores the 2026-12-07 text), that packet's "Rollback".
- m1377 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1377-a-showing-or-open-house-row-never-leaves-its-tenant.sql` (159B finding R2E-02, P1 latent; register OI-SEC-5; readback LR75 to LR86); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030726` `m1377_a_showing_or_open_house_row_never_leaves_its_tenant`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §20; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a showing or open-house row can no longer be re-pointed to another tenant or to no tenant, and only the right seats read it (visitor names, e-mails and phones).
  - Needs first: none.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 17 (0 rows on 2026-12-07).
  - AFTER: Positive: a test agent of the tenant reads and updates a showing the service wrote; the linked client-portal seat reads its own. Negative: the agent setting `brokerage_id` to empty is REFUSED (42501); a vendor seat reads 0 attendees; a coordinator not assigned reads 0; an agent of tenant B reads 0 of tenant A's rows.
  - ROLLBACK: the file's own ROLLBACK (restores the LR84 text), Packet 17 "Rollback".
- m1347 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1347-an-opt-out-keeps-its-origin-and-is-never-erased.sql` (159B Packet 1; readback R-5; register OI-05); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030546` `m1347_an_opt_out_keeps_its_origin_and_is_never_erased`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §19; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the platform do-not-contact list keeps where each opt-out came from, immutably, and can never be deleted from or truncated. The m1346 foreign key is kept.
  - Needs first: none.
  - BEFORE: WAVE159-OWNER-SQL-PACKETS.md Packet 1 "Before" (LR50: the two origin columns and the two functions absent; 0 rows).
  - AFTER: Positive: an opt-out recorded through tenant A keeps its origin after tenant A's brokerage row is removed. Negative: a delete or a truncate of the list is REFUSED, for tenant A's seat and tenant B's alike.
  - ROLLBACK: WAVE159-OWNER-SQL-PACKETS.md Packet 1 "Rollback".
- m1348 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1348-three-more-deal-tables-take-a-row-only-onto-a-deal-the-writer-is-on.sql` (159B Packet 2; readback R-4; register OI-04); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216032308` `m1348_three_more_deal_tables_take_a_row_only_onto_a_deal_the_writer_is_on`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §21; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the §R.6 fix on the three deal tables outside the WAVE156 packet (`closing_checklist_items`, `transaction_lenders`, `transaction_documents`), with the assigned-deal arm for a coordinator (OC-5).
  - Needs first: none.
  - BEFORE: WAVE159-OWNER-SQL-PACKETS.md Packet 2 "Before" (LR46 fingerprints; LR51: 0 / 1 / 0 rows).
  - AFTER: Positive: an agent on the deal writes a row on it. Negative: tenant B's seat, and a coordinator not assigned to the deal, are REFUSED on tenant A's deal.
  - ROLLBACK: WAVE159-OWNER-SQL-PACKETS.md Packet 2 "Rollback".
- m1349 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1349-every-owner-of-record-holds-a-recorded-tenant-leadership-grant.sql` (159A0, OC-1; register OI-24); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216033515` `m1349_every_owner_of_record_holds_a_recorded_tenant_leadership_grant`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §26; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: every owner of record holds a recorded tenant leadership grant (a validated backfill).
  - Needs first: none; m1375 needs it first.
  - BEFORE: the file's own BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 3 (expected effect today: 0 rows).
  - AFTER: Positive: an owner of record of tenant A reads every office of tenant A. Negative: a seat that merely claims the owner type with no owner-of-record evidence gets no grant, and nobody gains reach into tenant B.
  - ROLLBACK: the file's own ROLLBACK (removes only the grant rows this packet wrote, by their evidence markers), Packet 3 "Rollback".
- m1375 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1375-contacts-reach-follows-assignment-and-office.sql` (159B finding C, P1; owner rulings OC-5 and OC-2; register OI-SEC-3); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216033806` `m1375_contacts_reach_follows_assignment_and_office`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §27; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the contact rules follow assignment and office instead of seat type: a coordinator reads only contacts assigned to it, and an office broker reads and changes only its own office's contacts.
  - Needs first: m1349 first (hard: step 0 of the file refuses otherwise).
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 15. Step 0 of the file refuses to run unless m1349 is already in place.
  - AFTER: Positive: in a single-office tenant a broker reads every contact of the tenant; a coordinator reads the one contact assigned to it. Negative: a coordinator with no assigned contact reads 0; a broker pinned to office A reads 0 of office B's contacts in a two-office tenant; a seat typed `broker_owner` with no recorded grant is held to its own office.
  - ROLLBACK: the file's own ROLLBACK (restores the LR69 text), Packet 15 "Rollback".
- m1350 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1350-a-human-isa-is-assigned-a-contact-by-name.sql` (159A0, OC-5; register OI-25); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216033949` `m1350_a_human_isa_is_assigned_a_contact_by_name`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §28; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a human ISA is assigned a Contact by name, in the same tenant only.
  - Needs first: none.
  - BEFORE: the file's own BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 4 (the column is absent; a human ISA is refused in words).
  - AFTER: Positive: an ISA of tenant A assigned to a tenant A Contact reads it. Negative: assigning a tenant B Contact to a tenant A ISA is REFUSED by the same-tenant trigger, and an unassigned ISA reads nothing.
  - ROLLBACK: the file's own ROLLBACK, Packet 4 "Rollback".
- m1361 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1361-contact-type-is-one-of-four.sql` (159T, OC-14 and OC-15; register OI-26); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216034048` `m1361_contact_type_is_one_of_four`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §29; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the contact type is one of Buyer, Seller, Buyer and Seller, Lifetime Customer; every other value becomes a persona with the original kept; the AI ISA defaults ON for new settings rows.
  - Needs first: none.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 6 (the database accepts eight contact types, read 2026-12-07 by lane 159T).
  - AFTER: Positive: tenant A's Contact typed `buyer` saves. Negative: a Contact typed `investor` is REFUSED by the CHECK in tenant A and tenant B alike, and its earlier value reads back as a persona.
  - ROLLBACK: the file's ROLLBACK (restores the earlier CHECK and the kept values), Packet 6 "Rollback". Regenerate the vocabulary cache once it runs.
- m1351 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1351-video-templates-tenant-library.sql` (159A4; register OI-23); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216034120` `m1351_video_templates_tenant_library`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §30; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a brokerage can own its video templates (`video_templates.brokerage_id`, empty means the platform's shared library).
  - Needs first: none.
  - BEFORE: the file's header and WAVE159-OWNER-SQL-PACKETS.md Packet 5 (LR55: no `brokerage_id`, 5 rows).
  - AFTER: Positive: the column reads back and the row count equals the BEFORE count; every existing row stays in the shared library. Negative: an insert naming a brokerage that does not exist is REFUSED (23503); once the code follow-up ships, tenant B does not list tenant A's template.
  - ROLLBACK: the exact inverse in WAVE159-OWNER-SQL-PACKETS.md Packet 5 "Rollback". (the file carries none).
- m1365 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1365-a-vendor-and-a-representation-agreement-record-their-responsible-office.sql` (159A1, OC-10 and OC-13; register OI-A1-1 and OI-F1-1); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216034226` `m1365_a_vendor_and_a_representation_agreement_record_their_responsible_office`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §31; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a vendor records the office that sponsors it, and a buyer or seller representation agreement records the location responsible for it; the office must belong to the same tenant.
  - Needs first: none; until it runs only owner and finance seats see or pay any vendor.
  - BEFORE: the file's own BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 10 (expected backfill effect today: 0 rows).
  - AFTER: Positive: the sponsored-vendor and named-agreement counts read back; the count of vendors whose office belongs to another tenant is 0. Negative: pointing a vendor or an agreement at another tenant's office is REFUSED (23514), checked with tenant A's vendor and tenant B's office.
  - ROLLBACK: the file's own ROLLBACK (exact inverse), Packet 10 "Rollback".
- m1369 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1369-a-stored-secret-is-not-readable-by-a-signed-in-browser.sql` (159A4; register OI-SEC-17); released from HOLD when `test:wave159-qr` §B read 0 SESSION readers of a secret column (67 SERVICE, 2 published service-only escapes) on the integration head, then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216145025` `m1369_a_stored_secret_is_not_readable_by_a_signed_in_browser`; Part 2 (`config`) stays HELD and was not sent; BEFORE/AFTER readback and 12 rolled-back probes (two tenants) in round QZ evidence 08-m1472-m1369-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: 24 stored provider-secret columns on nine tables stop being readable by a signed-in browser; only server code (service role) reads them.
  - Needs first: the 13 older session-client reads named in Packet 19 moved to the service path, or the owner accepting them failing.
  - BEFORE: the file's three BEFORE queries and WAVE159-OWNER-SQL-PACKETS.md Packet 19 (all nine tables held 0 rows on 2026-12-07).
  - AFTER: Positive: the server still reads the secret columns through its own gate. Negative: a browser seat of tenant A asking for `api_key` is REFUSED (42501), and so is `select *` on those nine tables; tenant B's seat likewise.
  - ROLLBACK: the file's ROLLBACK (exact inverse; the table grant returns), Packet 19 "Rollback".
- m1372 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1372-a-marketing-asset-may-be-a-draft.sql` (159S, OC-29; register OI-S-1); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216040750` `m1372_a_marketing_asset_may_be_a_draft`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §39; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a marketing asset's approval status may be `draft`, which the column's own default already names but its CHECK refuses.
  - Needs first: none.
  - BEFORE: the file's two VERIFY queries and WAVE159-OWNER-SQL-PACKETS.md Packet 9 (LR60: three values, default `draft`, 0 rows).
  - AFTER: Positive: an insert that leaves the status out is accepted and stored as `draft`. Negative: a status of `archived` is REFUSED (23514), in tenant A and tenant B alike.
  - ROLLBACK: the exact inverse in WAVE159-OWNER-SQL-PACKETS.md Packet 9 "Rollback". (only while no row holds `draft`). Regenerate the vocabulary cache once it runs.
- m1354 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1354-one-presell-reel-per-section-and-appointment.sql` (159D; register OI-D-2); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216040851` `m1354_one_presell_reel_per_section_and_appointment`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §40; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: one pre-sell reel per section and appointment: three unique indexes make a racing second insert a database refusal instead of a read.
  - Needs first: none.
  - BEFORE: the file's three pre-flight queries and WAVE159-OWNER-SQL-PACKETS.md Packet 8 (LR59: 0 duplicates, all three tables empty).
  - AFTER: Positive: a meeting reel whose earlier reel failed can be inserted; a buyer consultation and a listing presentation for one appointment can both exist. Negative: a second part carrying the same chapter reel, a second released presentation of one kind for one appointment, and a second queued meeting reel are each REFUSED (23505).
  - ROLLBACK: the exact inverse in WAVE159-OWNER-SQL-PACKETS.md Packet 8 "Rollback". (drops the three indexes; no row is lost).
- m1355 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1355-the-full-presentation-is-a-registered-composition.sql` (159V, G159-08; register OI-V-1); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216041048` `m1355_the_full_presentation_is_a_registered_composition`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §41; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the full listing presentation becomes a registered composition, so the render door stops answering `composition_not_registered`.
  - Needs first: none; paid rendering also needs step 10 and step 12.
  - BEFORE: the file's header and WAVE159-OWNER-SQL-PACKETS.md Packet 11 (LR70: 0 matching rows of 34).
  - AFTER: Positive: the row reads back as presentation, horizontal, 16530 frames, active, and the registry count is 35. Negative: queueing for a listing with an unapproved chapter is still REFUSED with the planner's reasons; nothing renders until the owner also settles the render host (step 12).
  - ROLLBACK: the single-row inverse in WAVE159-OWNER-SQL-PACKETS.md Packet 11 "Rollback".
- m1360 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1360-an-email-handed-to-the-provider-is-not-a-delivery.sql` (159K2; register OI-K2-1); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216041134` `m1360_an_email_handed_to_the_provider_is_not_a_delivery`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §42; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: email_campaigns gets a column for the number the mail provider accepted, so that number never again lives in the delivered count.
  - Needs first: none.
  - BEFORE: the file's BEFORE and WAVE159-OWNER-SQL-PACKETS.md Packet 12 (LR71: the column is absent, 0 campaigns).
  - AFTER: Positive: the column reads back as a nullable integer and no campaign claims more confirmed deliveries than the ledger holds. Negative: setting the accepted count to -1 is REFUSED (23514), tested with a tenant A campaign and again with a tenant B campaign.
  - ROLLBACK: the file's commented ROLLBACK (drops the CHECK and the column), Packet 12 "Rollback".
- m1353 status: NOT APPLIED — `m1353-platform-legal-document-set-approval-types.sql` (159L, G159-R3; register OI-19 and OI-L-1); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: each subscriber legal document can carry its own recorded approval, and a document receipt is never rewritten. Running it approves nothing.
  - Needs first: licensed counsel approving the exact words (step 9); legal documents stay OWNER-HELD until then.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet 7 (three values and no trigger; STOP if either differs).
  - AFTER: Positive: the CHECK lists thirteen values and the one receipt trigger reads back. Negative: rewriting a stored receipt is REFUSED, for tenant A's and tenant B's receipts alike.
  - ROLLBACK: the file's own ROLLBACK (the CHECK part only while no row uses a new value), Packet 7 "Rollback". Regenerate the vocabulary cache once it runs.
- m1402 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1402-a-website-runs-the-live-agent-only-after-its-owner-proves-it.sql` (round Y, lane Y7A, G159-N16 and G159-N19); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216041437` `m1402_a_website_runs_the_live_agent_only_after_its_owner_proves_it`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §43; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the database refuses a website "proof" stored with no person who ran the check and no evidence, and refuses a second live session made from the same embed credential. It also writes the legacy inventory down: one history line for each embed that lists a website. The code already holds those websites to text chat until they are proved again.
  - Needs first: none. The code already enforces every rule without it; this is the database's half.
  - BEFORE: the file's BEFORE readback (B1–B5) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1402. B3 and B4 must be 0; B5 is the list of legacy embed websites.
  - AFTER: Positive: both rules and the index read back, there is one inventory line per B5 row, and a proved record with its person and evidence is admitted. Negative: a record that says "proved" with no person or evidence is REFUSED (23514), and a second session with the same credential is REFUSED (23505). Run the proof checks with a tenant A row and again with a tenant B row.
  - ROLLBACK: the file's own ROLLBACK (drops both rules and the index; the inventory lines are history and stay), that packet's "Rollback". Regenerate the vocabulary cache once it runs.
- m1403 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1403-one-active-row-per-phone-number.sql` (round Y, lane Y7A, G159-N26); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216041629` `m1403_one_active_row_per_phone_number`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §44; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a phone number can be active on one row only, platform-wide. That closes the moment when two workspaces add the same number at once. It also makes every team line name its team and every agent line name its agent.
  - Needs first: none. B1 must be 0, and the file refuses to continue otherwise. STEP 2 runs on its own, outside a transaction.
  - BEFORE: the file's BEFORE readback (B1–B4) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1403. B3 lists active lines of tenants that have left; release those through the product, never by SQL.
  - AFTER: Positive: the index is valid, the rule is validated, and the same number stored inactive beside its active row is admitted. Negative: the same number stored active a second time is REFUSED (23505), and a team line with no team is REFUSED (23514). Try the second copy from tenant B for tenant A's number.
  - ROLLBACK: the file's own ROLLBACK (drops the index concurrently, then the rule), that packet's "Rollback". Regenerate the vocabulary cache once it runs.
- m1414 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1414-signed-in-and-anonymous-seats-can-no-longer-truncate-a-table.sql` (Wave 159 round Y lane Y12; readback R-8, LR51; register OI-08; Step 7); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216043543` `m1414_signed_in_and_anonymous_seats_can_no_longer_truncate_a_table`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §54; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: `anon` and `authenticated` lose the TRUNCATE privilege on every public table, and the default table privileges of the roles that create tables stop handing it out again. `service_role` and `postgres` are never named and keep theirs.
  - Needs first: none for correctness; run it last so the N28 AFTER run covers it. Step 0 of the file refuses, changing nothing, if a role it does not know hands TRUNCATE out by default, if the person running it may not act as such a role (the platform role `supabase_admin` excepted: postgres may not act as it, so its default is reported as a named residual, not refused on — integrator correction 2026-12-09 from a read-only live read), or if a table that exposes TRUNCATE belongs to a role the person may not revoke for.
  - BEFORE: the file's BEFORE readback, which is LR51's SQL verbatim, and WAVE159-OWNER-SQL-PACKETS.md Packet — m1414 (LR51: anon 809 and authenticated 810 of 813 public tables, 0 public functions naming TRUNCATE). Save the names of the tables that do not hold it today.
  - AFTER: Positive: `service_role` still holds TRUNCATE on the same number of tables as before, `authenticated` still holds select, insert, update and delete where it did, and `scripts/n28-live-probe.ts --mode after` reports `TR-anon` and `TR-authenticated` PASS. Negative: the LR51 SQL reads 0 and 0; the default-privilege read returns no row granting TRUNCATE to `anon`, `authenticated` or PUBLIC; a table made in a non-production branch gives neither role TRUNCATE. Run the N28 probe with tenant A's seat and tenant B's seat.
  - ROLLBACK: the file's own ROLLBACK (grants TRUNCATE back; re-revoke the table names saved at BEFORE to restore the exact shape), Packet — m1414 "Rollback".
- m1398 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1398-a-coordinator-reads-only-the-deals-assigned-to-it.sql` (round Y lane Y5, G159-N12; LR18, LR52); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216032332` `m1398_a_coordinator_reads_only_the_deals_assigned_to_it`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §22; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a transaction coordinator reads a deal only when its own active coordinator row is the deal's coordinator or holds an assignment row on it; finance admins and the compliance officer keep reading every deal of the tenant.
  - Needs first: nothing (independent of m1399 and m1415). The app's coordinator door already writes on the service client after its gate.
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1398 (LR18 policy text names is_tc_role(); LR52: 1 tc seat, 0 coordinators, 0 assignments).
  - AFTER: Positive: a tc seat assigned one test deal reads exactly that deal; a broker still reads every deal of tenant A. Negative: a second tc seat of the same tenant and office with no assignment reads 0 deals, and 0 when it names the first one's deal; a tc seat of tenant B reads none of tenant A's.
  - ROLLBACK: the file's own ROLLBACK (restores the LR18 text and drops the function), Packet — m1398 "Rollback".
- m1399 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1399-the-coordinator-roster-and-deal-assignments-are-written-by-admins.sql` (round Y lane Y5, G159-N12; LR52); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216032350` `m1399_the_coordinator_roster_and_deal_assignments_are_written_by_admins`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §23; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: every seat of a tenant still reads the coordinator roster and assignment rows; only a brokerage admin of that tenant inserts, updates or deletes them. The service role (pool sweep, seat provisioning) is unaffected.
  - Needs first: nothing (independent of m1398).
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1399 (exactly tca_brokerage and tc_brokerage, ALL; 0 and 0 rows).
  - AFTER: Positive: a tc seat reads its own coordinator row; a broker of tenant A inserts an assignment for a coordinator of tenant A. Negative: a tc seat inserting an assignment naming itself is refused (42501); an agent updating the roster changes 0 rows; a broker of tenant B writing tenant A's row is refused.
  - ROLLBACK: the file's own ROLLBACK (restores LR52's two ALL policies), Packet — m1399 "Rollback".
- m1415 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1415-a-reassigned-coordinators-assignment-is-ended-not-deleted.sql` (round Y lane Y5 follow-up, G159-N12, owner ruling §2C; written as m1404 and renumbered by the integrator); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216030208` `m1415_a_reassigned_coordinators_assignment_is_ended_not_deleted`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §13; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a reassigned coordinator's assignment row is ended (`ended_at`, `ended_by`), never deleted, so the old coordinator stops seeing the deal and the history stays; the admin may instead keep them as a named helper. Until it runs, the code fails closed: a non-primary row admits nobody and a named-helper request is refused.
  - Needs first: nothing (independent of m1398 and m1399).
  - BEFORE: the file's BEFORE readback (the two columns absent; 0 rows with `is_primary = false`) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1415.
  - AFTER: Positive: the column query returns 2 rows, and reassigning a test deal of tenant A ends the previous coordinator's row (1 row with `ended_at` set). Negative: no `is_primary = false` row has `ended_at` NULL, and the ended coordinator of tenant A reads 0 rows of that deal; a coordinator of tenant B reads none of it. Then regenerate the schema caches.
  - ROLLBACK: the file's own ROLLBACK (drops both columns; the code fails closed without them), Packet — m1415 "Rollback".
- m1400 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1400-a-compliance-correction-is-appended-in-jurisdiction-and-never-rewrites-a-signed-original.sql` (round Y lane Y6, G159-N13); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216034608` `m1400_a_compliance_correction_is_appended_in_jurisdiction_and_never_rewrites_a_signed_original`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §33; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a deal's correction line is append-only; a signed original, or any document of a closed deal, is never deleted or swapped; a compliance officer's browser changes a deal only inside the officer's recorded office jurisdiction (RESTRICTIVE: it narrows that seat and widens nothing).
  - Needs first: m1349 and m1375. No code waits on it.
  - BEFORE: the file's BEFORE readback (STEP 0 refuses if a precondition is missing) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1400.
  - AFTER: Positive: an officer of tenant A granted office A updates an office-A deal (1 row); the tenant owner updates an office-B deal (1 row); the service role deletes an unsigned draft of an open deal (1 row). Negative: the same officer updates an office-B deal (0 rows) and a tenant B deal (0 rows); changing a `transaction_corrected` line, deleting a signed document of a live deal, or swapping its `storage_url` each errors.
  - ROLLBACK: the file's own ROLLBACK (the exact inverse), that packet's "Rollback".
- m1401 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1401-a-platform-write-to-a-tenants-seller-decisions-needs-an-independently-approved-grant.sql` (round Y lane Y6, G159-N25); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216034745` `m1401_a_platform_write_to_a_tenants_seller_decisions_needs_an_independently_approved_grant`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §34; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a support-grant row is honest, append-only history (an approval or review names an existing session and a staff member who is NOT the session's actor; a break-glass is declared only by the session's actor); a browser writes a `seller.%` decision row only into its own tenant and never updates or deletes one.
  - Needs first: any time after m1400. No code waits on it.
  - BEFORE: the file's BEFORE readback (STEP 0 refuses if a precondition is missing) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1401.
  - AFTER: Positive: another platform staff member's approval row for a test session (1 row); the listing's own agent inserts a seller-decision row in tenant A (1 row). Negative: the session's own actor approves it (error); an approval with no actor (error); an UPDATE of a support-grant row (error); a platform staff member's browser inserts a seller-decision row into tenant B, which is not its own (error).
  - ROLLBACK: the file's own ROLLBACK (the exact inverse), that packet's "Rollback".
- m1404 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1404-an-sso-domain-routes-logins-only-once-its-tenant-proves-it-by-dns.sql` (round Y lane Y7B, ruling Q3 / DG-03); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216035026` `m1404_an_sso_domain_routes_logins_only_once_its_tenant_proves_it_by_dns`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §35; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: an SSO e-mail domain routes sign-ins only once its tenant proved it by a DNS TXT record; one tenant per proven identity domain; a browser can no longer write an SSO connection. Until it runs, SAML sign-in is refused (fail closed).
  - Needs first: none (step 0 refuses if tenant_sso_connections is absent).
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1404.
  - AFTER: Positive: the service role writes domain_proof for tenant A and a verified domain is unique. Negative: tenant B marking the same domain verified is REFUSED (23505), and an authenticated session updating a connection is REFUSED (42501).
  - ROLLBACK: the file's own ROLLBACK, that packet's "Rollback".
- m1405 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1405-a-legacy-sso-connection-is-quarantined-until-its-domain-is-proven.sql` (round Y lane Y7B, ruling Q5 / DG-05); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216035144` `m1405_a_legacy_sso_connection_is_quarantined_until_its_domain_is_proven`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §36; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: every SSO connection never proven is paused (quarantined, not deleted, provider kept) with a fresh challenge; Part B ends the sessions those connections issued.
  - Needs first: m1404 (Part A's step 0 refuses without it).
  - BEFORE: the file's BEFORE readback and WAVE159-OWNER-SQL-PACKETS.md Packet — m1405.
  - AFTER: Positive: every row has a domain_proof with a challenge and the legacy rows carry a quarantine block, none deleted. Negative: no quarantined row is active, and no auth session remains for a quarantined provider.
  - ROLLBACK: the file's own ROLLBACK (restores status from the quarantine block), that packet's "Rollback".
- m1406 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1406-a-twin-is-used-only-within-the-grant-its-owner-gave.sql` (round Y lane Y8, DG-02, G159-N15); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216035241` `m1406_a_twin_is_used_only_within_the_grant_its_owner_gave`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §37; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the existing `agent_voice_consents` table records the whole twin grant: where the twin may appear, to whom, with which words, the device and network the grant came from, who recorded it and how, a fingerprint of the evidence, and which faces it covers. Staff evidence is not consent: a staff-recorded row has no consenter and is never live. Nothing is backfilled.
  - Needs first: none. Apply m1406, then m1407.
  - BEFORE: the file's BEFORE readback (3 column rows, 29 columns, the `agent_voice_consents_one_live` predicate, the six constraint names absent; record the row counts) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1406. Live read 2026-12-09: 0 rows.
  - AFTER: Positive: inside BEGIN … ROLLBACK, a face-only grant by its owner in tenant A inserts 1 row, and a staff evidence row recorded by a staff user inserts 1 row. Negative: each refused 23514 — a null consenter with no grant; a consenter on a staff evidence row; a grant whose identity is not the consenter; a staff row recorded by the person themself; no voice and no face; a malformed fingerprint; a consent row with no source.
  - ROLLBACK: the file's own ROLLBACK, run after m1407's (it refuses itself while a face-only or staff-evidence row exists; export them first), Packet — m1406 "Rollback".
- m1407 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1407-a-twin-grant-is-never-rewritten-and-its-evidence-is-not-read-tenant-wide.sql` (round Y lane Y8, DG-02); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216035607` `m1407_a_twin_grant_is_never_rewritten_and_its_evidence_is_not_read_tenant_wide`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §38; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: the consent table becomes append-only (an UPDATE may only stamp the one-time withdrawal and its reach; DELETE only by cascade; TRUNCATE refused), and a row is read only by its own person or a tenant admin seat of its tenant, no longer by every member.
  - Needs first: m1406 (the BEFORE readback checks `twin_grant` exists).
  - BEFORE: the file's BEFORE readback (one policy `agent_voice_consents_tenant_read`; no user trigger; record the two privilege checks) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1407.
  - AFTER: Positive: inside BEGIN … ROLLBACK, the withdrawal stamp on a live row (1 row), a reach stamp (1 row); the row's own agent and a compliance officer of tenant A each read the row. Negative: each refused 42501 — changing `allowed_uses`, widening `twin_grant`, un-withdrawing, deleting a row, truncating; another agent of tenant A reads 0 rows, and a seat of tenant B reads 0 rows.
  - ROLLBACK: the file's own ROLLBACK (drops both triggers and the function, re-creates the m1125 policy, restores the recorded grants), Packet — m1407 "Rollback".
- m1408 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1408-legal-acceptance-receipts-are-append-only.sql` (round Y lane Y9, DG-04, G159-N18); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216041812` `m1408_legal_acceptance_receipts_are_append_only`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §45; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a legal acceptance receipt is an append-only event: the `(email, tos_version)` uniqueness goes (a repeat acceptance is its own receipt), a non-unique lookup index replaces it, and UPDATE, DELETE and TRUNCATE are refused on every receipt. It approves no legal text. The code inserts only and works before and after it.
  - Needs first: none. If m1353 is applied later its narrower trigger sits beside this one, harmlessly.
  - BEFORE: the file's BEFORE readback (the primary key, exactly one `UNIQUE (email, tos_version)`, the m1066 CHECK; row-level security on; record the receipt counts) and WAVE159-OWNER-SQL-PACKETS.md Packet — m1408.
  - AFTER: Positive: inside one transaction that ends in ROLLBACK, two receipts of the same email and version insert (2 rows). Negative: an UPDATE of either receipt is refused 23514, and a DELETE is refused 23514. Then regenerate `scripts/unique-indexes.ts`.
  - ROLLBACK: the file's own ROLLBACK, only while no `(email, tos_version)` pair repeats (otherwise STOP: restoring the index would mean deleting acceptance evidence), Packet — m1408 "Rollback".
- m1465 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1465-a-team-lead-reads-a-contact-by-the-team-its-agent-is-on-now.sql` (round Z lane ZA2, team-transfer reach, G159-Z02); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216032405` `m1465_a_team_lead_reads_a_contact_by_the_team_its_agent_is_on_now`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §24; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: rewrites the live policy `contacts.team_lead_read_team_contacts` (m963) to the app's rule: a team lead reads a contact when its agent is on a team they lead NOW (or its stamped team is led and its agent is on no other team now), not by the team stamped at conversion or a stale roster row. No table, column or CHECK.
  - Needs first: m963 and m431 (the file's Step 0 refuses the whole packet, changing nothing, when either is missing).
  - BEFORE: the file's Step 0 and the current policy text (it names `team_members`), and WAVE159-OWNER-SQL-PACKETS.md Packet — m1465.
  - AFTER: Positive: the policy text names `agent_team_id` and `is_tenant_principal_team_lead()`; on a TEST tenant inside BEGIN … ROLLBACK the new lead reads the moved agent's contact (1 row). Negative: the old lead, with the stale roster row left active, reads 0 rows. Positive control: with no move the lead reads it.
  - ROLLBACK: the file's own ROLLBACK (the exact inverse; restores the m963 policy text), Packet — m1465 "Rollback".
- m1470 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1470-a-real-person-on-camera-is-filmed-only-with-a-recorded-release.sql` (round Z lane ZV, Z17 / RA06, owner request 2026-12-13); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216041920` `m1470_a_real_person_on_camera_is_filmed_only_with_a_recorded_release`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §46; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds `public.on_camera_releases`, the recorded release of a real person on camera who is not the agent (uses agreed, text version and fingerprint, signature, a minor's guardian, who recorded it, a withdrawal stamp), with tenant-staff SELECT only, service-role writes, and a trigger that keeps a release final except its one withdrawal. It approves no release wording: counsel reviews `ON_CAMERA_RELEASE_TEXT` first (step 9).
  - Needs first: none (independent of every other packet).
  - BEFORE: the file's BEFORE readback (the table and function absent; the referenced tables and helper functions present) and Packet — m1470.
  - AFTER: Positive: the file's AFTER readback (the columns, row security on, the policies; authenticated cannot insert, anon cannot read); in a rolled-back transaction an adult's release inserts and a withdrawal stamps once. Negative: a minor with no guardian signature, a change of who signed, and a second withdrawal are each refused 23514. Then regenerate the schema caches and lift the two OWNER_HELD rows in `scripts/os-coverage-ledger.ts`.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1470 "Rollback" (only while no real release has been recorded: a recorded release is evidence).
- m1471 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1471-a-video-ads-hook-and-hold-are-counted-not-guessed.sql` (round Z lane ZV, RA08); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216042048` `m1471_a_video_ads_hook_and_hold_are_counted_not_guessed`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §47; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds three nullable non-negative integer counts to `ad_performance` (`video_plays_3s`, `video_thruplays`, `link_clicks`) so a video ad's hook rate, hold rate and link CTR are counted, not inferred. NULL means not reported. No backfill, no policy change.
  - Needs first: none (independent of m1470).
  - BEFORE: the file's BEFORE readback (the three columns absent; record the row count) and Packet — m1471.
  - AFTER: Positive: the three columns read back integer and nullable, and the row count is unchanged. Negative: no row carries a value yet, and a negative count is refused 23514. Then regenerate the schema snapshot.
  - ROLLBACK: the file's own ROLLBACK (drop the three columns), Packet — m1471 "Rollback".
- m1495 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1495-an-office-number-names-its-office.sql` (round QZ lane QC2, QZ08); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216042358` `m1495_an_office_number_names_its_office`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §48; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds `tenant_phone_numbers.location_id` (an office's number names its office) with a same-tenant foreign key, and a CHECK that only a brokerage line may name an office. No policy change.
  - Needs first: none (independent of every other packet).
  - BEFORE: the file's BEFORE readback (the column and the office CHECK absent; row security on; `locations` present) and Packet — m1495.
  - AFTER: Positive: the column reads back a nullable uuid, the foreign key is SET NULL, the CHECK is validated, and a brokerage line naming its own office inserts inside BEGIN … ROLLBACK. Negative: an agent's line naming an office is refused 23514, and an office that does not exist (or another tenant's) is refused 23503.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1495 "Rollback" (an office line becomes the brokerage's line again).
- m1500 status: NOT APPLIED — `m1500-a-support-view-of-a-customers-business-is-on-the-record-and-the-record-is-history.sql` (round QZ lane QP, QZ06); HELD in round QZ: the owner's call on the support-view audit rows has not been made; first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: two triggers on `superadmin_audit_log` make a `tenant_access.*` or `tenant_directory.view` row honest (a named tenantless platform staff member, a real grant) and append-only.
  - Needs first: none (its WHEN clauses never overlap m1401's triggers on the same table).
  - BEFORE: the file's BEFORE readback (the triggers on `superadmin_audit_log`, row security, the count of those rows) and Packet — m1500.
  - AFTER: Positive: a grant and a view by a tenantless staff member insert, inside BEGIN … ROLLBACK. Negative: a grant by a tenant user, an unknown purpose, a view under another member's grant or after it closed, and any UPDATE or DELETE are refused.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1500 "Rollback" (drop the two triggers and the function).
- m1505 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1505-a-lead-keeps-each-telephone-lines-facts-the-way-a-contact-does.sql` (round QZ lane QM1, QZ10); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025937` `m1505_a_lead_keeps_each_telephone_lines_facts_the_way_a_contact_does`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §10; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds eleven per-line telephone columns to `leads`, the same as `contacts`, with the status CHECK. No backfill, no policy change.
  - Needs first: none (independent of the other three field-dictionary packets).
  - BEFORE: the file's BEFORE readback and Packet — m1505.
  - AFTER: Positive: the columns read back on both tables with the same types, and the row count is unchanged. Negative: no lead carries a line type or a non-`unknown` status yet, and a status outside the vocabulary is refused 23514.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1505 "Rollback".
- m1506 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1506-a-contact-keeps-the-device-its-consent-was-given-from.sql` (round QZ lane QM1, QZ10); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216025939` `m1506_a_contact_keeps_the_device_its_consent_was_given_from`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §11; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds `contacts.tcpa_consent_user_agent`, the device a contact's consent was given from, as `leads` already has. No backfill, no policy change.
  - Needs first: none (independent of the other three field-dictionary packets).
  - BEFORE: the file's BEFORE readback and Packet — m1506.
  - AFTER: Positive: the columns read back on both tables with the same types, and the row count is unchanged. Negative: no contact carries a value yet — nothing is invented for a historic contact.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1506 "Rollback".
- m1507 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1507-a-contact-keeps-where-it-came-from-the-way-its-lead-did.sql` (round QZ lane QM1, QZ10); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216042533` `m1507_a_contact_keeps_where_it_came_from_the_way_its_lead_did`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §49; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds the eight provenance, intent and map columns `leads` has to `contacts`, with the source_origin CHECK. No backfill, no policy change.
  - Needs first: none (independent of the other three field-dictionary packets).
  - BEFORE: the file's BEFORE readback and Packet — m1507.
  - AFTER: Positive: the columns read back on both tables with the same types, and the row count is unchanged. Negative: no contact carries any of the eight yet — nothing is invented.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1507 "Rollback".
- m1508 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1508-a-lead-keeps-how-a-person-likes-to-be-reached-the-way-a-contact-does.sql` (round QZ lane QM1, QZ10); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216042627` `m1508_a_lead_keeps_how_a_person_likes_to_be_reached_the_way_a_contact_does`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §50; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds the five contact-preference columns `contacts` has to `leads`, with the 23-code language CHECK. No backfill, no policy change.
  - Needs first: none (independent of the other three field-dictionary packets).
  - BEFORE: the file's BEFORE readback and Packet — m1508.
  - AFTER: Positive: the columns read back on both tables with the same types, and the row count is unchanged. Negative: no lead carries a language or time zone yet, and a language outside the 23 codes is refused 23514.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1508 "Rollback".
- m1510 status: NOT APPLIED — `m1510-a-roster-row-left-behind-by-a-team-move-is-ended-not-deleted.sql` (round QZ lane QM2, QZ11 / QZ36); HELD in round QZ: `team_members` holds 0 rows live, so there is no roster row for it to end; first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: ends (never deletes) an active `team_members` row a team move left behind, keeps its split terms, and saves rollback evidence in a service-only table.
  - Needs first: none (complements m1465).
  - BEFORE: the file's BEFORE readback (query 1 counts the rows each rule would end; query 3 lists the rows left for the owner) and Packet — m1510.
  - AFTER: Positive: the evidence table's counts equal BEFORE query 1, every saved row reads inactive, and no split changed. Negative: BEFORE query 1 then returns 0 rows, and no ended row still steers `agent_team_id()` to its old team.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1510 "Rollback" (re-activate exactly the saved rows, then drop the evidence table).
- m1511 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1511-a-closed-deal-stays-with-the-brokerage-it-closed-in.sql` (round QZ lane QM2, QZ12); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216042731` `m1511_a_closed_deal_stays_with_the_brokerage_it_closed_in`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §51; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: a `BEFORE UPDATE OF brokerage_id` trigger on `transactions` refuses (42501) moving a closed or funded deal out of the brokerage it closed in.
  - Needs first: none (independent of every other packet).
  - BEFORE: the file's BEFORE readback (the triggers on `transactions`, the closed and funded counts, the function absent) and Packet — m1511.
  - AFTER: Positive: the trigger is listed, the counts are unchanged, and an open test deal still moves inside BEGIN … ROLLBACK. Negative: moving a closed test deal, alone or in a bulk move, is refused 42501.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1511 "Rollback" (drop the trigger and the function).
- m1535 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1535-a-compliance-written-newsletter-is-sent-only-once-a-named-seat-takes-it-over.sql` (round QZ lane QN, QZ18); applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216042840` `m1535_a_compliance_written_newsletter_is_sent_only_once_a_named_seat_takes_it_over`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 02-applies.md §52; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: adds `newsletter_campaigns.edition_owner_user_id` and `edition_takeover`, written only by the server action, so a compliance-written edition is sent only once a named seat takes it over.
  - Needs first: none (independent of every other packet).
  - BEFORE: the file's BEFORE readback (both columns absent, the row count, row security on) and Packet — m1535.
  - AFTER: Positive: the two columns read back nullable, the row count is unchanged, no row is taken over, and the trigger exists. Negative: as `authenticated`, inside BEGIN … ROLLBACK, the takeover update is refused 42501 or matches 0 rows.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1535 "Rollback" (only while nothing has been taken over; export any taken-over row first).
- m1565 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1565-a-signed-in-read-of-users-asks-one-definer-helper-and-never-loops.sql` (round QZ, the live-SQL lane; the P0 the N28 AFTER run found); proven inside one rolled-back transaction (round QZ evidence 04-recursion-fix.md), independently reviewed (05-m1565-independent-review.md: APPLY AS IS), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216064022` `m1565_a_signed_in_read_of_users_asks_one_definer_helper_and_never_loops`; BEFORE/AFTER readback and rolled-back probes in round QZ evidence 06-m1565-applied.md (42P17 0 of 814 tables × 4 seats; 0 cross-tenant rows for 11 seats over 2 tenants); first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 …` after its readback
  - What it does: `users_same_brokerage_select` asks one SECURITY DEFINER helper (no parameter, `auth.uid()` only, `search_path` pinned) for a vendor seat's counterparts instead of reading four tables as the caller, so a signed-in read of `users` and of every table whose policy asks `users` no longer fails 42P17. It admits exactly the same rows.
  - Needs first: the independent review — passed 2026-12-16 (APPLY AS IS). Nothing else: every packet it builds on is applied live.
  - BEFORE: the file's BEFORE readback (the two `users` policies with md5(qual) `72ce6331db3522c67685c60223a832f3`, the helper absent, a signed-in own-row read failing 42P17) and Packet — m1565.
  - AFTER: Positive: each product seat's reads of `users`, `agents`, `contacts`, `listings`, `listing_agreements`, `transactions` and `showing_requests` return counts, and every seat reads exactly the `users` rows the m964 rule admitted. Negative: `anon` may not run the helper; each tenant reads, updates and deletes 0 of the other tenant's rows in those tables; an office-pinned broker reaches 0 sibling-office contacts.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1565 "Rollback" (it restores the m964 policy, and with it the 42P17, so it is for a wrong row set only).
- m1570 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1570-a-signed-in-seat-reaches-brokerage-forms-only-under-its-own-form-paths.sql` (round QZ lane SQ-ST, N28 storage; supersedes m855, OWNER-SQL §F and §Q.2); proven inside one rolled-back transaction (round QZ evidence 10-sqst.md), independently reviewed (round QZ sqst/REVIEW-independent.md: APPROVE after the CRM form-wizard actor fix, commit 0cf3a1a11), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216162905` `m1570_a_signed_in_seat_reaches_brokerage_forms_only_under_its_own_form_paths`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback in round QZ evidence 11-storage-applied.md (storage policies 39 → 23; 0 bucket-wide writes on nine buckets, 0 bucket-wide reads on five private buckets); first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: the brokerage-forms bucket stops admitting every signed-in seat of every tenant. The four bucket-wide policies go, and four path-scoped policies ask the live `brokerage_forms_path_readable/_writable` rules, so a seat reaches only its own `agents/<uid>/` folder plus what the read rule grants its tenant.
  - Needs first: nothing. It depends on no other packet.
  - BEFORE: 4 brokerage-forms policies, fingerprint `30ef4750143d76bacece65c2ad23f7c1`; readiness `open`; the bucket is private. Packet — m1570.
  - AFTER: Positive: the 4 owner policies are present and readiness reads `owner_scoped`; an agent of tenant A and the admin of tenant B upload, read, list, update and delete their own form objects (8/8). Negative: the other tenant's folder, another agent's folder, a contact seat and anon are refused, 42501 or 0 rows with the target present (11/11); N28 ST-WIDE-brokerage-forms and ST-W-brokerage-forms-* are 5/5 PASS.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1570 "Rollback". It restores the four bucket-wide policies, and with them the exposure, so use it for a broken form flow only.
- m1571 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1571-a-private-document-is-reached-only-through-the-deal-contact-or-license-it-belongs-to.sql` (round QZ lane SQ-ST, N28 storage; supersedes m875 and OWNER-SQL §G); proven inside one rolled-back transaction (round QZ evidence 10-sqst.md), independently reviewed (round QZ sqst/REVIEW-independent.md: APPROVE), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216162940` `m1571_a_private_document_is_reached_only_through_the_deal_contact_or_license_it_belongs_to`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback in round QZ evidence 11-storage-applied.md (storage policies 39 → 23; 0 bucket-wide writes on nine buckets, 0 bucket-wide reads on five private buckets); first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: the four private document buckets stop admitting every signed-in seat. The 15 bucket-wide policies go, and seven owner policies ask the live `document_bucket_*` rules: client documents through the contact or deal, deal files through the deal team, licenses through the seat. offer-documents keeps no signed-in policy (service only).
  - Needs first: nothing. It depends on no other packet.
  - BEFORE: client-documents 4 `ab8782ae…`, offer-documents 4 `3c0c2883…`, transaction-documents 4 `c8085ced…`, agent-documents 3 `8a142b01…`; readiness `open` ×4. Packet — m1571.
  - AFTER: Positive: readiness reads `owner_scoped` ×3 and `service_only` for offers; the deal team uploads, reads, lists and deletes deal files; staff upload and read contact and deal documents; an agent uploads its license and E&O and its broker reads them (21/21). Negative: the other tenant's deal, contact or seat folder, an agent not on the deal, any update, a client-document delete, a contact seat, anon, and every signed-in offer-documents read or write are refused (40/40); N28 rows on the four buckets are 20/20 PASS.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1571 "Rollback". It restores the 15 bucket-wide policies, and the exposure with them, so use it for a broken document flow only.
- m1572 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1572-a-signed-in-seat-writes-public-media-only-into-its-own-tenant-listing-or-seat-folder.sql` (round QZ lane SQ-ST, N28 storage; supersedes OWNER-SQL §L3 and §M.1); proven inside one rolled-back transaction (round QZ evidence 10-sqst.md), independently reviewed (round QZ sqst/REVIEW-independent.md: APPROVE), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216163022` `m1572_a_signed_in_seat_writes_public_media_only_into_its_own_tenant_listing_or_seat_folder`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback in round QZ evidence 11-storage-applied.md (storage policies 39 → 23; 0 bucket-wide writes on nine buckets, 0 bucket-wide reads on five private buckets); first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: the four public media buckets keep their public reads but stop admitting every signed-in write. The 12 bucket-wide write policies go, and one SECURITY DEFINER rule, `media_bucket_path_writable`, decides each signed-in write:
    - staff write their own tenant's listing folders;
    - the booked photographer uploads into its listing's folder;
    - staff add stock clips;
    - staff upsert their own video backgrounds;
    - staff upload their own agent-media videos;
    - nothing else.
  - Needs first: nothing. It depends on no other packet.
  - BEFORE: listing-media `14a5aa5f…`, agent-media `fec54200…`, media `b5827c2a…`, business-cards `1f9aa8fc…`, 4 policies each; `media_bucket_path_writable` absent. Packet — m1572.
  - AFTER: Positive: every session door in the census still writes (listing upload by staff and photographer, stock clip, video-background upsert, staff update and delete, agent-media video), anon still reads all four buckets, and `authenticated` may execute the rule (20/20). Negative: cross-tenant and wrong-listing writes; a stager, an unconfirmed photographer, a contact; another seat's folders; media and business-cards writes; anon writes; and anon executing the rule are all refused (41/41). N28 rows on the four buckets are 20/20 PASS.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1572 "Rollback". It drops the four scoped policies and the rule and restores the 12 bucket-wide write policies, so use it for a broken upload only.
- m1573 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1573-a-filled-offer-copy-is-reached-only-by-a-seat-that-may-read-its-offer.sql` (round QZ lane SQ-FL; m1570 independent review P1 residual, the `filled/` arm; m1573 independent review P1-1, the user-id / offer-id collision); proven inside one rolled-back transaction (lane SQ-FL proof.md, round 2), independently reviewed (P1-1 and P2-3 fixed before apply), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216180942` `m1573_a_filled_offer_copy_is_reached_only_by_a_seat_that_may_read_its_offer`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (33/33) in round QZ evidence 13-m1573-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does:
    - Today a filled offer copy (`brokerage-forms` `filled/{offerId}/…`: buyer name, price, terms) is readable, and listable, by every active staff seat of the brokerage. A seat may also plant an offer whose id is another user's id and so open that user's own `filled/{uid}/` folder, in any tenant.
    - After this packet a filled copy is readable only by:
      - the staff who may read that offer row (`offer_staff_visible`: admin, TC, the lead of the agent's team);
      - the offer's own agent (`offer_own_agent_visible`: the agent of the offer, its listing, or its transaction as agent, buyer's agent or seller's agent, pinned to the offer's brokerage);
      - platform staff;
      - the user whose id is the folder.

      An offers row whose id is an auth user's id is never an offer folder.
    - One line of `brokerage_forms_path_readable` becomes three, and one SECURITY DEFINER helper is added. Grants are unchanged, and Step 0 runs inside the transaction.
    - The code twin (`lib/forms/form-path-scope.ts`: a user-id test on the service client, then the offer read through the session client) ships in the same lane and needs no packet.
  - Needs first: m1570 applied live (it is: in the ledger since 2026-12-16). It is independent of every other packet.
  - BEFORE: `brokerage_forms_path_readable(text)` `588f907620748f5ddbb15d39a45273ce`, `offer_staff_visible(uuid)` `961e0af3c97a2fb118fd31cf0f00cecc`, no `offer_own_agent_visible` row. Live: 0 offers, 0 filled objects, 0 offers whose id is a user's id. Packet — m1573.
  - AFTER:
    - Read-back: readable `adfd86ae094fca963469745688bd01ff`, helper `22cf815833a2746506cd6373c0682ef3`, anon may not execute the helper.
    - Positive (15/15): the offer's own, listing and transaction agents (agent, buyer's agent, seller's agent); the admin, broker, compliance officer, TC and the lead of the agent's team; platform staff; the seat's own `filled/{uid}/` folder; tenant B on its own offer; each planted-offer victim on its own folder.
    - Negative (18/18): another team's agent or lead, an agent with no part in the offer, the contact party, tenant B on tenant A and the reverse, another user's folder, an agents row in the other tenant, and the planted-offer attack (the attacker, its lead and the tenant admin on a colleague's and a tenant-B user's own folder). 12 of the 18 were ALLOWED before.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1573 "Rollback". It restores the live text byte for byte (`588f9076…`) and drops the helper, bringing back tenant-wide reach of filled copies and the planted-offer reach. Use it for a broken offer-form flow only.
- m1580 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1580-a-signed-in-seat-never-reads-an-on-camera-release-the-render-check-reads-it-behind-its-gate.sql` (round QZ lane SQ-RS, m1470 F3; N28 PV-m1470-on_camera_releases-SELECT-authenticated); proven inside one rolled-back transaction (round QZ evidence 10-sqrs.md §2), independently reviewed (round QZ sqrs/REVIEW-independent.md: APPLY once the render check reads behind its gate, which it does on this branch), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216170135` `m1580_a_signed_in_seat_never_reads_an_on_camera_release_the_render_check_reads_it_behind_its_gate`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe in round QZ evidence 12-policy-residue-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: no signed-in seat reads `on_camera_releases` any more. It revokes `authenticated` SELECT and drops `on_camera_releases_tenant_select`, so every agent of the tenant no longer reads every subject's, minor's and guardian's release. The render, post and paid-use check reads the table on the service client behind its own gate (commit `538e41ba4`).
  - Needs first: commit `538e41ba4` DEPLOYED (the render check's `releaseReader`). Applied earlier, a render with a real person on camera is held (fail-closed). It is independent of every other packet.
  - BEFORE: `on_camera_releases_tenant_select` md5(qual) `a7405170b6f551c8fda57792150b3ee8`; `has_table_privilege('authenticated', 'public.on_camera_releases', 'SELECT')` = t. Packet — m1580.
  - AFTER: Positive: `service_role` holds SELECT, its policy is unchanged, and it reads a release (1). Negative: `authenticated` and `anon` hold no SELECT; an agent, a broker and an admin of the release's own tenant each get 42501; the tenant policy is gone; N28 PV-m1470-on_camera_releases-SELECT-authenticated reads REFUSED.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1580 "Rollback" (re-grant SELECT and recreate the m1470 policy). It brings the exposure back.
- m1581 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1581-a-newsletter-row-stays-in-the-tenant-of-the-seat-that-writes-it.sql` (round QZ lane SQ-RS; N28 XT-m1535-newsletter_campaigns-N-A / N-B); proven inside one rolled-back transaction (round QZ evidence 10-sqrs.md §2), independently reviewed (round QZ sqrs/REVIEW-independent.md: APPLY), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216170148` `m1581_a_newsletter_row_stays_in_the_tenant_of_the_seat_that_writes_it`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe in round QZ evidence 12-policy-residue-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: the four `newsletter_campaigns` policies lose their `brokerage_id IS NULL` arm. A seat can no longer set its row to "no tenant" or insert one, and no seat of another tenant reads, changes or deletes a tenant-less row.
  - Needs first: nothing. Step 0 refuses while any tenant-less newsletter row exists (live: 0).
  - BEFORE: the four policies at md5 `7d8b833e…` (×3 qual, update with_check) / `d01c7751…` (insert with_check); rows with no tenant = 0. Packet — m1581.
  - AFTER: Positive: a staff seat reads, inserts, updates and deletes its own tenant's newsletter (1 each). Negative: setting `brokerage_id = NULL`, inserting with no tenant and moving to another tenant are each refused 42501; the other tenant reads, updates and deletes 0; N28 N-A / N-B read REFUSED.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1581 "Rollback" (restores the four null-tenant arms).
- m1582 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1582-an-office-admin-reaches-the-contacts-and-listings-of-its-office-and-never-a-listings-private-terms.sql` (round QZ lane SQ-RS; N28 XT-m1350/m1375/m1472-POS-B, SE-m1379-contacts-POS-B and the 27 seat-B contacts write rows; OC-2); proven inside one rolled-back transaction (round QZ evidence 10-sqrs.md §3), independently reviewed (round QZ sqrs/REVIEW-independent.md: APPLY; Step 0 also asserts the two other private-term columns are revoked), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216170211` `m1582_an_office_admin_reaches_the_contacts_and_listings_of_its_office_and_never_a_listings_private_terms`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe in round QZ evidence 12-policy-residue-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: the one office predicate (`broker_office_reaches_contact`) holds the code's seat set: admin, broker, broker_admin and broker_owner (`lib/auth/contact-access.ts` `RECORD_ADMIN_USER_TYPES`, OC-2). An office admin then reads, updates and deletes the contacts of its office scope and reads the listings of its office scope. A listing's private terms stay broker / broker_owner (`PRIVATE_TERMS_OFFICE_SEATS`), and m1472's column revoke is untouched. Contact INSERT and every listing write are not changed.
  - Needs first: m1375, m1388 and m1472 (all applied; Step 0 checks their live text). It is independent of m1580, m1581 and m1583–m1585.
  - BEFORE: md5(pg_get_functiondef) `broker_office_reaches_contact` `63f3a5a1…` and `listing_private_terms_reachable` `86c1d52a…`; `broker_read_brokerage_listings` md5(qual) `b54e2273…`. Packet — m1582.
  - AFTER: Positive: the tenant admin reads its tenant's contact and listing (1 each) and updates and deletes the contact; office-1 admin and broker_admin read office 1; brokers are unchanged. Negative: the admin reads 0 of the other tenant; office-1 seats read and update 0 of office 2; admin and broker_admin reach no listing's private terms (except their own listing); `commission_rate` SELECT is 42501; contact INSERT is still 42501; an admin listing UPDATE matches 0.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1582 "Rollback" (m1375's and m1388's bodies byte for byte, and the listings policy's measured text).
- m1583 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1583-a-vendor-seat-reads-only-the-bookings-of-its-own-tenant.sql` (round QZ lane SQ-RS; m1565 review F7 (a)); proven inside one rolled-back transaction (round QZ evidence 10-sqrs.md §4), independently reviewed (round QZ sqrs/REVIEW-independent.md: APPLY), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216170219` `m1583_a_vendor_seat_reads_only_the_bookings_of_its_own_tenant`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe in round QZ evidence 12-policy-residue-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: `vendor_bookings_vendor_read_own` takes its update sibling's predicate word for word, `brokerage_id = current_user_brokerage_id() AND is_current_user_vendor(vendor_id)`. A vendor shared across tenants no longer reads another tenant's bookings.
  - Needs first: nothing. It must run BEFORE m1585.
  - BEFORE: `vendor_bookings_vendor_read_own` md5(qual) `6d064c8345a863846150440c6a4d1c30`; `vendor_bookings_vendor_update_own` `ba80dc7c…`. Packet — m1583.
  - AFTER: Positive: read_own md5(qual) = `ba80dc7c5436ddc2ec22a61f556f2cc3`; a vendor seat reads its own tenant's booking (1); staff still read it. Negative: the other tenant's vendor seat on the same shared vendor reads 0.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1583 "Rollback". Run m1585's rollback first if m1585 ran.
- m1584 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1584-a-vendor-seat-reaches-a-deal-or-a-contact-only-in-its-own-tenant.sql` (round QZ lane SQ-RS; m1565 review F7 (b) and its contacts twin); proven inside one rolled-back transaction (round QZ evidence 10-sqrs.md §4), independently reviewed (round QZ sqrs/REVIEW-independent.md: APPLY), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216170231` `m1584_a_vendor_seat_reaches_a_deal_or_a_contact_only_in_its_own_tenant`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe in round QZ evidence 12-policy-residue-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: `vendor_has_transaction_access` and `vendor_has_contact_access` first require the deal or contact to be in the SEAT's own tenant, with every existing arm kept. The contact function also refuses a NULL id and pins its `search_path`. A tenant-B vendor seat no longer opens a tenant-A deal or client through a shared vendor.
  - Needs first: nothing. It is independent of every other packet.
  - BEFORE: md5(pg_get_functiondef) `vendor_has_transaction_access` `41ff964f…`, `vendor_has_contact_access` `74b9e729…` (proconfig NULL). Packet — m1584.
  - AFTER: Positive: an own-tenant vendor seat reads its deal and contact (1 each); an own-tenant full-access vendor seat reads its tenant's deal and contact (1). Negative: the other tenant's seat on the same vendor reads 0 of both; a tenant-B seat of a tenant-A full-access vendor reads 0; `vendor_has_contact_access(NULL)` = f.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1584 "Rollback" (the live bodies byte for byte).
- m1585 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1585-a-vendor-seat-reads-no-agents-row-and-still-sees-the-agent-who-assigned-it.sql` (round QZ lane SQ-RS; m1565 review F7 (c)); proven inside one rolled-back transaction (round QZ evidence 10-sqrs.md §4), independently reviewed (round QZ sqrs/REVIEW-independent.md: APPLY after the vendor portals' agent card moved behind the gate, lib/portal/deal-agent-card.ts), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216170253` `m1585_a_vendor_seat_reads_no_agents_row_and_still_sees_the_agent_who_assigned_it`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe in round QZ evidence 12-policy-residue-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: `agents_read_brokerage` drops `'vendor'` and `'lender'`, so a vendor seat reads no agent's split, fees or production (CLAUDE.md §5). m1565's helper `vendor_seat_counterpart_user_ids()` is restated with tenant pins, so a vendor still sees the users row of the agent who assigned it and of whoever booked it in its own tenant.
  - Needs first: m1583 (Step 0 refuses until it is in force).
  - BEFORE: `agents_read_brokerage` md5(qual) `b3e6f364963c59a3c878a9879392b50b`; helper md5(pg_get_functiondef) `c40cdc3014f45208f529722d4bd34775`. Packet — m1585.
  - AFTER: Positive: agent, broker and admin read the same agents rows as before; a vendor seat reads the same users rows as before, including its assigner and booker. Negative: vendor seats read 0 agents rows; the helper returns no other tenant's booker.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1585 "Rollback" (m1565's helper byte for byte and the 13-name policy). Run it BEFORE m1583's.

- m1586 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1586-an-offer-request-is-written-only-by-the-server-never-by-a-signed-in-seat.sql` (round QZ lane SQ-R2; the SQ-RS review's P2-1); proven inside one rolled-back transaction (round QZ sqr2/raise-results.txt: 16 PASS / 0 FAIL), independently reviewed (round QZ sqr2/REVIEW-independent.md: APPLY, no P1), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216195238` `m1586_an_offer_request_is_written_only_by_the_server_never_by_a_signed_in_seat`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (14/14) in round QZ evidence 14-m1586-m1589-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: a signed-in seat can no longer add an offer request straight through the database. Only platform support can, and the server's own door (the buyer portal's "help me make an offer", which checks the portal seat first) is unchanged. Before it, a tenant admin, a broker or the contact's own portal seat could add one, and the portal seat could name another brokerage on it.
  - Needs first: nothing. It is independent of every other packet.
  - BEFORE: read 2026-12-16, equal to the packet — `offer_intents_insert` md5(with_check) `ca83a89c…` (m619's text); 0 offer requests live. Packet — m1586.
  - AFTER: read back live — the insert check is the platform arm alone (md5 `1dfc9b27…`); select, update and delete unchanged. Positive: platform support and the server still add one; the contact's agent and the tenant's staff still read it. Negative: a tenant admin, a broker, the contact's agent and the contact's portal seat are each refused, including a portal seat naming another brokerage, and the other brokerage's admin.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1586 "Rollback" (m619's text); the AFTER probe ran it inside its rolled-back transaction and read the old widening back.
  - OWNER QUESTION, not in this packet: a showing request (`client_portal_activity`) is written on the signed-in seat after the contact gate, which m1582 opened to an office admin. Whether an office admin may log a showing request for a client of its office is the owner's call (owner ruling matrix, SQ-RS review P2-1, the open half).
- m1587 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1587-an-office-admin-reaches-a-contact-or-listing-through-its-agents-current-office.sql` (round QZ lane SQ-R2; the SQ-RS review's P2-2); proven inside one rolled-back transaction with two demo offices (round QZ sqr2/raise-results.txt: 24 PASS / 0 FAIL), independently reviewed (round QZ sqr2/REVIEW-independent.md: APPLY, no P1), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216195302` `m1587_an_office_admin_reaches_a_contact_or_listing_through_its_agents_current_office`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (19/19, two offices, two tenants) in round QZ evidence 14-m1586-m1589-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: the database places a contact or listing the way the server already does. An assigned record follows the office and team its agent works out of NOW; the office written on the record decides only an unassigned record. After an agent moves offices, the new office's admin reaches that agent's clients and the old office's admin no longer does. The code half (one kernel rule, `resolveAssignedRecordOffice`) ships in the same commit.
  - Needs first: m1582 (applied; Step 0 checked its live text).
  - BEFORE: read 2026-12-16, equal to the packet — `broker_office_reaches_contact` md5 `aeb8e280…`; `listing_private_terms_reachable` md5 `2ee42755…`; the three contacts office policies `a9a8abe8…` and the listings read `b2127aaa…`; the three private-term columns not readable by a signed-in seat. Packet — m1587, LR-R2-9.
  - AFTER: read back live — `broker_office_reaches_contact` md5 `cc261286…`, still definer with its search path pinned and no anonymous execute; the private-terms function and the four policies unchanged. Positive: the new office's broker reads and updates the moved agent's contact and reaches its listing's private terms; a contact whose agent's team sits in the office is reached; an unassigned contact and one whose agent has no office are still placed by their stamp. Negative: the old office's admin reads and updates none of the moved agent's contact and reads none of its listing; an admin still reaches no private term; the other brokerage's admin reads none.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1587 "Rollback" (m1582's function body byte for byte); the AFTER probe ran it inside its rolled-back transaction and read the stamp-first answer back.
  - OPEN, not in this packet: the code's owner-of-record arm has no database twin yet; the database is narrower there, so it fails closed (owner ruling matrix, SQ-R2 review B-1; 0 tenants affected today).
- m1588 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1588-a-vendor-seat-reads-only-the-contact-assignments-of-its-own-tenant.sql` (round QZ lane SQ-R2; the SQ-RS review's P2-4 (a)); proven inside one rolled-back transaction (round QZ sqr2/raise-results.txt: 15 PASS / 0 FAIL), independently reviewed (round QZ sqr2/REVIEW-independent.md: APPLY; its E-1, the server half, closed in code before apply), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216195307` `m1588_a_vendor_seat_reads_only_the_contact_assignments_of_its_own_tenant`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (13/13) in round QZ evidence 14-m1586-m1589-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: a vendor seat reads only the client assignments recorded in its OWN brokerage. Before it, a vendor seat linked to a shared vendor read every brokerage's assignments for that vendor: which client, which deal, what scope. The server half shipped in the same commit: the vendor's client list and the per-client gate stop at the seat's own brokerage too.
  - Needs first: nothing.
  - BEFORE: read 2026-12-16, equal to the packet — `vca_vendor_read_own` md5(qual) `6d064c83…`; 0 assignment rows live. Packet — m1588.
  - AFTER: read back live — `vca_vendor_read_own` md5(qual) `ba80dc7c…`, m1583's vendor-bookings text word for word. Positive: a vendor seat reads its own brokerage's assignment; that brokerage's staff still read it. Negative: a vendor seat of the other brokerage, on the same shared vendor, reads none of it; a vendor seat reads none of a vendor it is not linked to.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1588 "Rollback"; the AFTER probe ran it inside its rolled-back transaction and read the cross-tenant read back.
- m1589 status: OWNER APPROVED AND APPLIED 2026-12-16 — `m1589-a-video-project-stays-in-the-tenant-of-the-seat-that-writes-it.sql` (round QZ lane SQ-R2; the SQ-RS review's P2-4 (b)); proven inside one rolled-back transaction (round QZ sqr2/raise-results.txt: 24 PASS / 0 FAIL, then 25 PASS / 0 FAIL after the review's D-3 write lock and in-transaction re-check were added to the body), independently reviewed (round QZ sqr2/REVIEW-independent.md: APPLY; its C-1 closed in code before apply), then applied live by the integrator via Supabase MCP under the owner's §10 authorization of 2026-12-15, ledger `20261216195323` `m1589_a_video_project_stays_in_the_tenant_of_the_seat_that_writes_it`; Step 0 and the body ran in one transaction; BEFORE/AFTER readback and the rolled-back two-tenant probe against the live rule (22/22) in round QZ evidence 14-m1586-m1589-applied.md; first line stamped `-- OWNER APPROVED AND APPLIED 2026-12-16 via Supabase MCP (project hrvaqgvukzxfskkcrwbt) … — Wave 159`
  - What it does: a video project always belongs to the brokerage of the seat that writes it. Before it, a seat could move its own video to "no brokerage", or create one that way, and every seat of every brokerage could then read, rewrite and delete it. Same change m1581 made for newsletters.
  - Needs first: nothing. Step 0 refused while any video had no brokerage (0 live), and the body re-checked under a write lock.
  - BEFORE: read 2026-12-16, equal to the packet — the four `ai_video_projects` policies (select, update, delete `7d8b833e…`; insert `d01c7751…`); 0 videos live, 0 with no brokerage. Packet — m1589.
  - AFTER: read back live — select, update and delete `5ce777b4…`, insert `a7405170…` — m1581's newsletter texts. Positive: a staff seat reads, adds, edits and deletes its own brokerage's videos; the server still reads a video with no brokerage. Negative: moving a video to no brokerage, or adding one with none or naming the other brokerage, is refused; the other brokerage reads, edits and deletes none of them and cannot adopt a video with no brokerage.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1589 "Rollback"; the AFTER probe ran it inside its rolled-back transaction and read the null arm back.
  - OWNER QUESTION, not in this packet: any staff seat of a brokerage may still edit or delete another agent's video, and the video's agent can be rewritten by the signed-in seat. The code no longer trusts that field for releases or renders (round QZ, the SQ-R2 review's C-1: a release counts only by its own pin to the video, and the render door renders a seat onto its own video only). Who may edit or delete a video is the owner's call (owner ruling matrix, SQ-R2 review D-1).

- m1590 status: NOT APPLIED — `m1590-a-scanned-card-can-say-it-became-a-partner.sql` (Wave 159 Dec 22, lane SP; held deliberately — the code works against the live CHECK without it: it writes `routed_entity_type` 'none' and names the partner inside `extracted_data`, and the scan history reads that back as the 'partner' entity).
  - What it does: lets a scanned card's own column say it became a partner (the owner's ruling that a card scan files a partner), and adds a typed link to that partner. Packet — m1590.
  - Needs first: nothing; `referral_partners` holds 0 rows, so the backfill touches 0 rows today.
  - BEFORE: read 2026-12-22 — the CHECK admits contact / vendor / recruit / none (Step 0 refuses any other text); no `referral_partner_id` column. Packet — m1590 "BEFORE readback".
  - AFTER: to be read back at apply. Positive: the CHECK admits 'partner' and every earlier value, the column and index exist, every same-tenant partner-routed row carries the link. Negative: a value outside the six is still refused (23514); no backfill links another tenant's partner; a link naming no partner is refused (23503).
  - ROLLBACK: the file's own ROLLBACK, Packet — m1590 "Rollback" (one transaction, only while no row reads 'partner').
- m1591 status: OWNER APPROVED AND APPLIED 2026-12-22 — `m1591-sphere-is-its-own-partner-kind.sql` (Wave 159 Dec 22, lane FX-B, under the owner's ruling "Add sphere type"; ledger `20261222224615`, register row 70; round QZ evidence 15-m1591-m1595-applied.md).
  - What it does: sphere of influence is its own partner kind, and a sphere partner can never carry money (no paid agreement, split or flat fee). Packet — m1591.
  - Needs first: nothing; 0 partner rows live.
  - BEFORE: read 2026-12-22 — `referral_partners_partner_type_check` admits the nine earlier values; no money constraint. Packet — m1591 "BEFORE readback".
  - AFTER: read back live 2026-12-22, probes rolled back. Positive: both constraints present; a sphere partner with no money is accepted; a licensed agent on a paid agreement still is. Negative: a sphere partner on a paid agreement, with a flat fee or with a split, is refused (23514); 0 partner rows remain.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1591 "Rollback" (one transaction, only while no row reads 'sphere').
- m1595 status: OWNER APPROVED AND APPLIED 2026-12-23 — `m1595-a-vendor-rating-is-written-only-by-the-server.sql` (Wave 159 Dec 22, lane VR follow-up; independently reviewed, APPLY AFTER FIXES, every fix made before apply; ledger `20261223022050`, register row 71; round QZ evidence 15-m1591-m1595-applied.md).
  - What it does: no vendor, client or agent can change a star rating or a review from a browser; only the server writes them. Packet — m1595.
  - Needs first: nothing; 0 rows in either table.
  - BEFORE: read 2026-12-22/23 — one ALL policy per table on the seat's brokerage; anon and authenticated hold write grants on both. Packet — m1595 "BEFORE readback".
  - AFTER: read back live 2026-12-23, probes rolled back, 0 probe rows remain. Positive: both read policies are SELECT to authenticated; a server write lands; the vendor seat still reads its brokerage's review and rollup. Negative: the vendor seat's review insert, review delete and rollup update are refused (42501); anon and authenticated hold SELECT only; a seat of no brokerage reads 0 reviews.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1595 "Rollback" (exact, one transaction).
  - OWNER QUESTION, not in this packet: `vendor_bookings_vendor_update_own` still lets a vendor seat set `agent_rating` / `client_rating` on its own bookings from a browser (independent review P2; owner items).
- m1596 status: OWNER APPROVED AND APPLIED 2026-12-29 — `m1596-no-ai-seat-may-approve-a-support-grant.sql` (Wave 159 Dec 23, lane AU; gate N25, the residual of m1401; owner: "Apply m1596"; ledger `20261229120349`).
  - What it does: the database refuses a support-session approval, break-glass or review whose author is the AI ISA or any machine seat (architectural law 4: a machine executes and never authorises). Packet — m1596.
  - Needs first: nothing; m1401 was applied live on 2026-12-16; 0 support-grant rows and 0 support sessions live.
  - BEFORE: read 2026-12-23 — the function's md5 is `853f76c0c48ee235ea968784927c2aee` and its staff test is `platform_role IS NOT NULL`, so both `ai_isa_system` seats pass it; in a rolled-back probe the AI ISA's approval and break-glass were ACCEPTED. Packet — m1596 "BEFORE readback".
  - AFTER: proved in one rolled-back live block 2026-12-23, 0 rows remain and the function is unchanged. Positive: a human staff member's approval of another person's session is accepted; other audit rows written by the machine still pass. Negative: the AI ISA's approval, break-glass and review are refused ("An AI seat never approves"), and so is a staff member while a tenant names them as its AI ISA; a NULL author and an UPDATE are still refused.
  - APPLIED 2026-12-29: the live BEFORE read back exactly as Step 0 pins (md5 `853f76c0c48ee235ea968784927c2aee`, SECURITY DEFINER, search_path `public, pg_temp`, both m1401 triggers enabled and unchanged, 0 support-grant rows, 0 support sessions, 2 `ai_isa_system` seats, 1 human staff). AFTER: md5 `7f29454376d2b6047c59a643261eba7c` (the body proven 2026-12-23), both triggers enabled. One rolled-back probe block: human approve ACCEPTED; AI approve, break-glass and review REFUSED ("An AI seat never approves"); a human named as a tenant's AI ISA REFUSED; the machine's `write_refused` row ACCEPTED; a NULL author, a self-approval and an UPDATE still REFUSED by m1401's rules. Afterwards 0 support-grant rows, 0 sessions, no tenant names a human as its AI ISA.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1596 "Rollback" (m1401's body byte for byte; in the probe it restored md5 `853f76c0…`).
- m1597 status: OWNER APPROVED AND APPLIED 2026-12-23 — `m1597-photo-presenter-consent-can-be-withdrawn.sql` (Wave 159 Dec 23, lane MD2; owner ruling 24, "photo presenter consent - yes"; ledger `20261223180125`).
  - What it does: an agent can withdraw their own photo-presenter on-camera consent. `agent_did_consents` gains `revoked_at` and `revoked_by_user_id` (the users FK), mirroring `agent_voice_consents`; a shape CHECK keeps the two together; the one-consent-per-agent unique index now ignores withdrawn rows, so a new consent can follow a withdrawal (owner ruling 29). Packet — m1597.
  - Needs first: nothing; 0 consent rows live.
  - BEFORE: read 2026-12-23 — 12 columns, 0 rows, indexes pkey / did_id_key / one_verified / agent. Packet — m1597 "BEFORE readback".
  - AFTER: proved 2026-12-23 in one rolled-back live block before apply (14 columns; a second live verified row refused 23505; one withdrawal stamped once and a repeat stamped nothing; a new consent after the withdrawal accepted; a half-stamped row refused 23514; afterwards 12 columns, 0 rows, the original indexes), then read back live after apply. Positive: 14 columns, `revoked_at` and `revoked_by_user_id` nullable, `agent_did_consents_revocation_shape` and `agent_did_consents_revoked_by_user_id_fkey` present, `agent_did_consents_one_live_verified` present. Negative: `agent_did_consents_one_verified` absent; 0 rows.
  - ROLLBACK: the file's own ROLLBACK, Packet — m1597 "Rollback" (one transaction, only while no row is withdrawn).
- m1598 status: NOT APPLIED — `m1598-a-deal-health-intervention-is-changed-only-by-its-deals-agent-or-a-tenant-admin.sql` (round QZ lane SQ-PI, EN-14); APPLY AFTER MERGE AND DEPLOY — not applied this wave: main's deployment does not carry the code half until the owner merges PR #52; first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: splits `proactive_interventions`' one FOR ALL policy — reads stay brokerage-wide; marking resolved, editing or deleting a deal-health intervention is limited to an agent on that deal (any side) or the tenant-admin roster (`is_brokerage_admin()`), inside the same brokerage; a signed-in seat can no longer create one (every real writer is the server).
  - Needs first: its code half on branch `w159qz-sqpi` (`resolveInterventionAction` behind the deal-work gate; the deal page, the deal health page and the coaching dashboard all call it) merged — through PR #52 — AND every deployment pointed at hrvaqgvukzxfskkcrwbt running it, so an assigned coordinator keeps "Mark resolved". A build still on the old code would answer a coordinator's "Mark resolved" with success while nothing changes.
  - BEFORE: the file's LIVE BEFORE readback (one policy `brok_proactive_interventions` ALL {public}, md5 `5ce777b4…`; ACL `{postgres=arwdDxtm/postgres,anon=arwdxtm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}`; 0 rows) and Packet — m1598.
  - AFTER: Positive: the deal's agent, the seller-side agent on its deal, two tenant admins, the broker and the compliance officer each resolve 1 row; the deal's agent and the admin delete 1 row; another agent and the deal's agent still read it; the service role inserts and updates. Negative: another agent of the same brokerage updates and deletes 0 rows; a team-leading agent whose team the deal's agent is not on, the coordinator (directly), a vendor and a client seat update 0 rows; the vendor deletes 0; another tenant's admin 0 rows both ways; a signed-in insert, an anon write, a forged resolver, or moving a row to another deal or tenant is refused 42501. Rolled-back live proof 2026-12-25: pass=48 fail=0, 0 fixture rows left. The app door (coordinator keeps "Mark resolved"; every other seat refused) is driven by `test:wave159-sqpi`.
  - ROLLBACK: the file's own ROLLBACK (drop the three policies; recreate `brok_proactive_interventions` FOR ALL TO public; re-grant INSERT, REFERENCES, TRIGGER to anon and authenticated, UPDATE and DELETE to anon), proven to restore the exact policy md5 and ACL. The code half keeps working after a rollback.
- m1599 status: NOT APPLIED — `m1599-a-vendor-states-its-own-availability.sql` (round QZ lane YG, OI-P6-3); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: adds `vendors.availability` (weekdays, hours, blackout dates; NULL = not stated) with a shape CHECK. No trigger; no booking moves. No code reads or writes it yet.
  - Needs first: nothing.
  - BEFORE: not read live; `vendors.availability` must not exist (Step 0 refuses if it does). Packet — m1599.
  - AFTER: Positive: a well-formed value is accepted. Negative: weekday 8, end before start, a non-date blackout or a missing key is refused. Run only on a local PostgreSQL so far.
  - ROLLBACK: drop `vendors_availability_shape`, the column and `vendor_availability_ok(jsonb)` (exact statements in the file header).
- m1600 status: OWNER APPROVED AND APPLIED 2026-12-27 — `m1600-a-listing-with-a-deal-under-contract-is-pending.sql` (round QZ lane YI, owner ruling 2026-12-26 "Listing status after a compliance-gate deal should go active-under contract"); ledger `20261227171523`).
  - What it does: a one-time DATA backfill, no schema change. A listing with a same-tenant deal in escrow that the offer bridge's mover would have moved goes to `UNDER_CONTRACT` / `pending`, with the mover's one `lifecycle.UNDER_CONTRACT` event (`via: m1600_backfill`). Nobody is notified (the CONTRACT_SIGNED fan-out is not run).
  - Needs first: nothing; it was applied 2026-12-27. BEFORE query 1 read 1 on 2026-12-27 and that count was typed into `m1600_expected`.
  - BEFORE: read 2026-12-27 — query 1: 1 listing (demo listing e0000000-…-0001, active / MLS_ACTIVE, beside deal f0000000-…-0001 under contract); queries 2, 3 and 4: 0. Packet — m1600.
  - AFTER: proved 2026-12-27 in two rolled-back live blocks before apply (a staged cross-tenant deal moved nothing; the two-UPDATE ROLLBACK returned a listing staged withdrawn at MLS_ACTIVE to withdrawn, and left a listing that moved on alone), then read back live after apply. Positive: moved 1 = pending_now 1 = events 1. Negative: BEFORE query 1 now 0; a moved listing whose deal is in another tenant or out of escrow: 0; the evidence table has row security on and no anon / authenticated SELECT.
  - ROLLBACK: the file's own two-UPDATE ROLLBACK (stage first, then status — the listings status trigger rewrites status whenever the stage changes); it restores only a listing still at pending / UNDER_CONTRACT, and leaves the evidence row of one that moved on.

- m1601 status: OWNER APPROVED AND APPLIED 2026-12-28 — `m1601-a-portal-message-thread-is-read-only-by-its-contact-and-staff.sql` (round QZ integration, found while reviewing lane AB's seller portal); ledger `20261228132430`.
  - What it does: POLICY and GRANT only. A client's Messages thread with their agent is read only by that client (the contacts row linked to their login) and the brokerage's staff; only staff mark messages read or delete them; `anon`'s unused write grants are revoked. Before it, any signed-in client of a brokerage could read, rewrite or delete every other client's thread there (latent: 0 rows, 0 portal logins).
  - Needs first: nothing; it was applied 2026-12-28. The seller home's message preview moved to the gated reader in the same change (commit c22c88d38), so no screen goes blank.
  - BEFORE: read 2026-12-28 — the three brokerage-only SELECT / UPDATE / DELETE policies and the INSERT policy, ACL with `anon=arwdxtm`, 0 rows, 0 linked contacts. Packet — m1601.
  - AFTER: proved 2026-12-28 in one rolled-back two-tenant live block before apply (pass=35 fail=0), reviewed independently (no blockers), then read back live after apply: the four policies, ACL with `anon=rm`, row security on, 0 rows. Positive: a client reads exactly their own thread; staff read, mark read, delete and reply. Negative: a client reads 0 of another client's or another tenant's thread and rewrites or deletes nothing; a vendor and cross-tenant staff reach nothing; anon writes are refused.
  - ROLLBACK: the file's own ROLLBACK block (re-creates the three brokerage-only policies and re-grants `anon`); the proof ran it and read the BEFORE state back exactly.
  - Left for you: `is_self_contact()` still ignores its argument, so four INSERT policies and one documents read admit no client seat; repairing it would let a client read every document of their contact (register EN-26).
- m1602 status: NOT APPLIED — `m1602-a-texted-stop-is-its-own-platform-suppression-reason.sql` (wave 160, texted stop); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: widens the platform suppression reason CHECK to admit `sms_stop`.
  - Needs first: nothing.
  - BEFORE: not read live; the queries are in the packet. Packet — m1602.
  - AFTER: Positive: the constraint names `sms_stop` and row counts are unchanged. Negative: an unknown reason is refused.
  - ROLLBACK: restore the previous list after rewriting `sms_stop` rows.
- m1603 status: NOT APPLIED — `m1603-one-live-listing-appointment-per-entity-and-start.sql` (wave 160, lane F6); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: a unique index: one live listing appointment per agent user and start time.
  - Needs first: the preflight query must return 0 rows.
  - BEFORE: not read live; the queries are in the packet. Packet — m1603.
  - AFTER: Positive: the index exists. Negative: a second live appointment at the same start is refused (23505).
  - ROLLBACK: drop the index.
- m1604 status: NOT APPLIED — `m1604-a-home-value-estimate-names-the-provider-model.sql` (wave 160, lane F6); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: widens the home value methodology CHECK to admit `rentcast` and `batchdata`.
  - Needs first: nothing.
  - BEFORE: not read live; the queries are in the packet. Packet — m1604.
  - AFTER: Positive: the definition names all seven values. Negative: an unknown value is refused.
  - ROLLBACK: restore the previous definition.
- m1605 status: NOT APPLIED — `m1605-an-acceptance-receipt-names-the-signed-in-person.sql` (wave 160, lane LP2); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: adds `platform_tos_acceptances.actor_user_id`.
  - Needs first: nothing.
  - BEFORE: not read live; the queries are in the packet. Packet — m1605.
  - AFTER: Positive: a signed-in acceptance stores the signer. Negative: an id naming no user is refused (23503).
  - ROLLBACK: drop the column.
- m1606 status: NOT APPLIED — `m1606-phrase-patterns-for-the-patternless-state-fair-housing-rows.sql` (wave 160, lane NAT-1); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: adds phrase patterns to 37 state protected-class rows.
  - Needs first: nothing.
  - BEFORE: not read live; the queries are in the packet. Packet — m1606.
  - AFTER: Positive: an exclusionary phrase holds a piece. Negative: a bare class name does not.
  - ROLLBACK: the rollback in the migration file.
- m1607 status: NOT APPLIED — `m1607-a-social-post-brief-is-jsonb.sql` (wave 160, lane LV-COMMS); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: makes `social_posts.post_brief` jsonb.
  - Needs first: the two preflight queries return 0 rows.
  - BEFORE: not read live; the queries are in the packet. Packet — m1607.
  - AFTER: Positive: the type is jsonb and counts are unchanged. Negative: invalid JSON text is refused.
  - ROLLBACK: alter the column back to text (statement in the packet).
- m1608 status: NOT APPLIED — `m1608-a-texted-stop-may-widen-to-a-full-opt-out.sql` (wave 160, lane LV-COMMS); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: lets a texted stop widen to a full opt-out, never narrow.
  - Needs first: m1602 and m1607.
  - BEFORE: not read live; the queries are in the packet. Packet — m1608.
  - AFTER: Positive: `sms_stop` moves to `explicit_opt_out`. Negative: the reverse, a phone change and DELETE are refused.
  - ROLLBACK: re-create the BEFORE function.
- m1610 status: NOT APPLIED — `m1610-the-brokerage-ai-quota-view-reads-the-ai-ledger.sql` (wave 160, integration); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: the brokerage AI quota view reads the AI ledger.
  - Needs first: nothing; never executed against a database.
  - BEFORE: not read live; the queries are in the packet. Packet — m1610.
  - AFTER: Positive: columns are unchanged and the ledger reconciliation returns 0 rows. Negative: `anon` cannot read the view.
  - ROLLBACK: replace the view with the BEFORE definition.

## Step 7 — database hardening found by the 2026-12-07 readback (no packet yet)

- **Category:** database hardening without a packet
- **Live today (2026-12-07, lane 159B, LR49 and LR51):** 0 policies name an office, a location, `organization_members` or a
  managing broker (the positive control found 8 naming a team lead), so office scope (OC-2) lives in application code only
  (readback R-7, register OI-07). `anon` holds TRUNCATE on 809 of 813 public tables and `authenticated` on 810; the public API
  exposes no TRUNCATE and no public function names it (R-8, register OI-08). `is_compliance_officer_role` is SECURITY DEFINER
  with no `search_path` setting and is used by 10 policies (readback §8.1).
- **Who:** the owner decides; a lane then drafts the packet; the owner runs it.
- **Before:** LR49 and LR51 as recorded in readback Appendix B.
- **Do:** decide (a) whether offices get an anchor column on deals, vendors and both agreement tables so a policy can name the
  office, (b) whether to run a `REVOKE TRUNCATE` sweep from `anon` and `authenticated` (drafted since 2026-12-09 as the packet
  m1414, not applied: its status line is in Step 6, and it runs last in Step 6's apply order), (c) whether to pin the helper's
  `search_path`. Each becomes a drafted packet, never SQL typed on this sheet.
- **After:** Positive: the re-read shows the chosen change (an office-naming policy; 0 TRUNCATE grants to `anon`). Negative,
  with two tenants: an office broker of tenant A office 1 is REFUSED tenant A office 2's deal and every tenant B row at the
  database, not only in code.
- **Rollback:** each drafted packet's own rollback.
- **Risk and cost:** no spend. Risk: an office anchor backfilled wrongly narrows a legitimate seat; no live tenant had two
  offices on 2026-12-07 (the 159A4 read).
- **Unblocks:** OC-2 enforced at the database; defence in depth for SECURITY READBACK GREEN.

## Step 8 — `SECRETS_ENCRYPTION_KEY`

- **Category:** encryption
- **Live today:** whether the variable is set in Vercel cannot be checked from a lane; owner step. The secret stores held 0
  rows when last read (2026-11-25, Wave 156). Register OI-29. Lane 159E2 refuses a marketing send for a tenant with no postal
  address or licence number and needs this key (OI-13).
- **Who:** the owner only. Generate it with `openssl rand -hex 32`. Never paste it into chat, a ticket or the repository.
- **Before:** WAVE156-OWNER-ACTION-SHEET step 5's counts-only Before query (counts, never values).
- **Do:** Vercel → Settings → Environment Variables: `SECRETS_ENCRYPTION_KEY`, Sensitive, Production and Preview. Keep one
  offline copy. Also confirm (OI-13) that a tenant with no postal address or licence number should stay refused marketing sends.
- **After:** Positive: on the preview (step 14), a lead-magnet share link opens with no session (302). Negative: one changed
  character gives 404, and tenant B's share link opened with tenant A's session reveals nothing of tenant A.
- **Rollback:** never delete the key once anything is sealed. Rotate through `SECRETS_ENCRYPTION_KEY_PREVIOUS`.
- **Risk and cost:** no spend. Losing the key makes every sealed credential unreadable, so keep the offline copy.
- **Unblocks:** obligation SEK; storing any provider credential; part of PREVIEW LIVE VERIFIED.

## Step 9 — counsel: the subscriber legal set, consent words, cookies, and the Wave 158 items

- **Category:** counsel
- **Live today:** every subscriber legal document (privacy, terms, subscription and auto-renewal, data processing, AI and
  voice, acceptable use) is a versioned draft with a sign-up clickwrap that records the exact version (OC-24, lane 159L); each
  reads OWNER-HELD. Whether counsel signed off cannot be checked from a lane; owner step. Registers OI-19, OI-28 and the counsel
  half of OI-30.
- **Who:** the owner with counsel. No lane edits or publishes legal text.
- **Before:** each document's version reads held; the Wave 158 sheet's step 8 list is unchanged and carried here.
- **Do:** counsel reviews and signs off, each with its own reference: the subscriber legal set (OI-19), including whether the
  cookie banner has four categories or three; the exact consent words, whether functional cookies get an off switch, and the
  visit-linking default (OI-28); and every Wave 158 step 8 item (agreements, privacy notice, consent texts, GPC, voice consent
  `voice-consent-2026-11-30.pending`, D-ID's non-English phrase, form consent `draft_requires_approval`, the commission
  "example only" label, statute rows, RESPA and gift limits, the presell window, the embedded font licence).
- **After:** Positive: the approved version is what the product shows and records (the clickwrap stores that exact version).
  Negative: a consent captured under a draft version still reads held, in tenant A and tenant B alike.
- **Rollback:** restore the previous text and version. Never run billing or a regulated send on an unreviewed text.
- **Risk and cost:** counsel fees (the owner's estimate; not known to this lane). Risk: a regulated send on draft words; the held
  state prevents that today.
- **Unblocks:** LEGAL; half of LEGAL/LICENSING READY.

## Step 10 — provider licences, contracts and dollar caps

- **Category:** provider licenses/contracts
- **Live today:** no provider licence or contract is recorded in the repository, and no paid call was made in Wave 159 (lane
  159H read only public pages, 2026-12-04). Which keys are set in Vercel cannot be checked from a lane; owner step. Registers
  OI-20, OI-18, OI-11 and the licence half of OI-30. Every row of the provider table below is **PENDING OWNER / COMMERCIAL
  APPROVAL**.
- **Who:** the owner. A paid smoke call happens only with your explicit approval, one lawful query per provider, inside a cap you write down.
- **Before:** `WAVE159-PROVIDER-PILOT.md` §6 ("What the owner signs") and the Wave 158 sheet's provider questions (§8 Q…).
- **Do:** for each row below record the contract or plan, the answers and the dollar cap: the contract into
  `PROVIDER_CONTRACTED_RIGHTS`, the activation into `PROVIDER_CONNECTION_ACTIVATIONS`, the ceiling on the connector console,
  the pilot cap into `FIELD_PILOT_DESIGN.dollarCapUsd`. Decide the two Apify rows (OI-11): switch off, or allow.
- **After:** Positive: the console shows your ceilings and the recorded rights. Negative: a provider with no recorded contract
  still refuses its paid door with its reason, and a call above the cap is held for approval, in tenant A and tenant B alike.
- **Rollback:** clear the ceiling (back to the code default). Unset a key, and its door refuses with its reason.
- **Risk and cost:** published prices only, each with its read date in the table. BatchData ToS §32 sets liquidated damages of
  at least $50,000 per incident for supplying its data to an AI system without written approval, so BatchData stays held.
- **Unblocks:** LICENSES; the other half of LEGAL/LICENSING READY.

## Step 11 — owner product decisions the code holds today

- **Category:** owner product decisions
- **Live today:** each decision below is HELD in code with the narrower reading; nothing acts beyond it. Registers OI-12, OI-14,
  OI-15, OI-16, OI-17, OI-21 and OI-22. The Wave 158 decisions are carried in the table "Owner decisions held in code" below;
  the ones the owner ruled on 2026-12-07 say so.
- **2026-12-11:** the owner handed the remaining product decisions back to engineering, to be settled from earlier answers and
  the business process ("resolve the owner decision with previous answers and business processes"). Every OPEN register row was
  settled in `WAVE159-OWNER-ITEMS.md`: each settled row starts "Resolved 2026-12-11" or "Decided 2026-12-11" and keeps its old
  text as "(Was: …)". Rows still OPEN are the owner's own actions (owner SQL, credentials, contracts, spend, the release go) or
  counsel items, and settling them on paper does not perform them. One decision changed code: the CDA money-gate override
  (OI-Q-1, `manualOverrideCdaAction`) now admits only the brokerage's finance admins, not compliance (`test:wave156-n`).
  No decision here authorizes a deploy, a live database change, provider spend or outreach.
- **Who:** the owner. Each answer is a recorded decision (a reviewed code or setting change), never a lane's guess.
- **Before:** the row's "Today" in the table below.
- **Do:** answer each row. The integrator lands the change and its guard.
- **After:** Positive: the row's guard proves the chosen behaviour. Negative: the rejected behaviour is refused in its guard, in
  tenant A and tenant B.
- **Rollback:** a code revert of the decision's change.
- **Risk and cost:** no spend unless the row says so.
- **Unblocks:** the features each row names.

## Step 12 — environment, build machine and render hosting

- **Category:** environment/build/render hosting
- **Live today:** no deployment exists. ACTIVATION-CHECKLIST §6.7 rows M1 and M2 read NOT OBSERVED. Vercel settings cannot be
  checked from a lane; owner step. Register OI-31.
- **Who:** the owner (Vercel login; machine pricing is yours). No purchase and no public-domain change without your approval.
- **Before:** `test:release-blockers` prints O3 and O4 RELEASE-BLOCKING, with their open parts named.
- **Do:** WAVE156-OWNER-ACTION-SHEET step 8, unchanged; render hosting per `WAVE156-RENDER-AND-QUEUE.md`. Keep the preview behind
  Deployment Protection.
  Also (OI-RA-1): in Supabase → Authentication, switch off every sign-in provider the product does not use (legacy SSO
  included) and limit the redirect allow-list to `/auth/callback` on the production domain(s).
- **After:** Positive: ledger rows M1 and M2 written OBSERVED with a date, and O3 / O4 print discharged. Negative: an
  unauthenticated request to the protected preview is refused, and tenant B's session sees none of tenant A's data on it.
- **Rollback:** a preview is never public. Revert a setting in Vercel.
- **Risk and cost:** Vercel machine and render-hosting costs (vendor pricing; PENDING OWNER / COMMERCIAL APPROVAL).
- **Unblocks:** O3, O4; the build half of PREVIEW LIVE VERIFIED.

## Step 13 — the owner-approved MANUAL E2E against the certified Wave 159 commit

- **Category:** owner-approved manual E2E
- **Live today (GitHub, last read 2026-11-30 by the Wave 157 integrator; not re-read by lane 159O):** no `workflow_dispatch`
  run of the current `e2e.yml` exists. Register OI-32.
- **Who:** the owner, or someone the owner authorizes, in GitHub → Actions. A lane may not dispatch, re-run or cancel a workflow.
- **Before:** (1) CODE GREEN above reads MET for the pushed head (`ciCertifiesSha`). (2) The repository secrets exist. (3) Steps
  1–4 are done, or you accept that the live flows run against the unremediated policies. (4) No other e2e run is in progress.
  (5) The provider call budget is zero.
- **Do:** Actions → `e2e` → Run workflow → the PR head branch. Run exactly one dispatch.
- **After:** Positive: the run's `head_sha` is the certified head and every required job is `success`, the halves one at a time
  (`manualE2EVerdict`). Negative: the seed and cleanup counts show tenant A's and tenant B's seeded rows removed, with no residue.
- **Rollback:** nothing to undo in GitHub. If a step leaves residue, remove only the rows the log names, with a before / after count.
- **Risk and cost:** no provider spend (budget zero). Risk: the live halves write to the one live database, so never two at once.
- **Unblocks:** obligation MANUAL-E2E; part of PREVIEW LIVE VERIFIED.
- **Status line** (read by `scripts/release-rules.ts` `manualE2ERecorded`). Only a dated PASSED line with the real run id,
  `workflow_dispatch`, the head and the no-overlap fact lifts it.
- MANUAL-E2E status: NOT RUN — last read 2026-11-30 from GitHub by the Wave 157 integrator: no workflow_dispatch run of the current e2e.yml exists; no Wave 159 commit is certified yet

## Step 14 — first preview, the two-tenant live checks and the smoked customer journeys

- **Category:** first preview and actual smoked customer journeys
- **Live today:** no deployment. Every Wave 159 lane proof is SIMULATED (in-memory database, counted provider stubs) or a
  read-only catalog read; none is evidence for this step. The two-tenant live checks are NOT RUN (OI-10). The trigger, topic and
  usage tables are empty live, so the content-intelligence gate needs a tenant with content (OI-27). Register OI-33.
- **Who:** the owner, signed in, on a preview deployed from the commit CODE GREEN certifies.
- **Before:** ledger rows R4–R8 NOT OBSERVED; this sheet's PREVIEW LIVE VERIFIED row NOT MET.
- **Do:** the Wave 158 sheet's step 13 list, plus the Wave 159 owner corrections: a broker owner sees every office and an
  office broker only their own (OC-1, OC-2); a compliance officer corrects and sends within scope (OC-4); an assigned coordinator
  and a human ISA see only their assigned records (OC-5); the four contact types (OC-14); a capture form with a phone field and
  separate unchecked consent boxes (OC-22); the 48-hour audio link (OC-9). Name or authorize a test tenant with content (OI-27).
  Stop at the first failure and record it.
- **After:** Positive: ledger R4–R8 read OBSERVED with `dpl_` / run ids, and the PREVIEW LIVE VERIFIED row is written MET with
  origin `deployment`. Negative: tenant B's seat is refused tenant A's Contact, deal and document, and the office broker is
  refused the other office's record.
- **Rollback:** Vercel → Deployments → previous READY → Instant Rollback. Stay preview-only before the first promotion.
- **Risk and cost:** an avatar test spends provider credit only inside a budget you set. Risk: a real customer message from a
  preview; use test Contacts only.
- **Unblocks:** LIVE-PROBES and PREVIEW LIVE VERIFIED.

## Step 15 — the public release decision

- **Category:** public release decision
- **Live today:** NOT MET. No state above reads MET, and nothing is deployed. Register OI-34.
- **Who:** the owner only. A green CI, a green chain or an optimistic provider status never writes this row.
- **Before:** `test:release-blockers` prints 0 owner obligations open and the four other states MET.
- **Do:** write the PUBLIC RELEASE AUTHORIZED row MET, origin `owner`, in your own words.
- **After:** Positive: `test:release-blockers` §H reads all five states MET. Negative: the same row written with origin `ci`, or
  with only CI evidence, reads NOT MET.
- **Rollback:** write the row NOT MET. Use Vercel Instant Rollback for any promotion.
- **Risk and cost:** the cost of the launch is the owner's. Nothing before this step may claim the OS is released.
- **Unblocks:** the claim that the OS is released.

---

## Where each open register item is handled

`WAVE159-OWNER-ITEMS.md` is the register. Its OPEN rows are all named here, each at the step that settles it. A row names the owner's
decision or action; the step says how, with its read-back. Engineering rows (EN-…) and information rows (IN-…) are not steps.

| Step | Register rows it settles |
|---|---|
| 1 | OI-01 |
| 2 | OI-02 |
| 3 | OI-03 |
| 4 | OI-06 |
| 5 | OI-09 |
| 6 — packets, one status line each | OI-SEC-1, OI-SEC-2, OI-SEC-3, OI-SEC-4, OI-SEC-5, OI-SEC-6, OI-SEC-7, OI-SEC-8, OI-SEC-9, OI-SEC-10, OI-SEC-11, OI-SEC-12, OI-SEC-13, OI-SEC-14, OI-SEC-16, OI-SEC-17, OI-SEC-19, OI-SEC-20, OI-SEC-22, OI-SEC-25; OI-04, OI-05, OI-23, OI-24, OI-25, OI-26; OI-A0-2, OI-A1-1, OI-D-2, OI-K2-1, OI-S-1, OI-V-1; OI-L-1 (m1353 waits on counsel) |
| 7 — hardening with no packet yet | OI-07, OI-08, OI-SEC-15, OI-SEC-18, OI-SEC-21, OI-SEC-23, OI-SEC-24, OI-A2-4, OI-F6-1, OI-Y12-1, OI-Y11-2 |
| 8 | OI-13, OI-29 |
| 9 — counsel | OI-19, OI-28, OI-30, OI-L-2, OI-E1-2, OI-X3-2 |
| 10 — providers, contracts, caps | OI-11, OI-18, OI-20, OI-D-1, OI-F3-1, OI-F4-1, OI-F5-1, OI-T-1, OI-X3-1, OI-N-1, OI-RB-1 |
| 11 — decisions the code holds today | OI-12, OI-14, OI-15, OI-16, OI-17, OI-21, OI-22, OI-A0-1, OI-A1-2, OI-A2-1, OI-A2-3, OI-A3-1, OI-A3-2, OI-B-1, OI-C-1, OI-E1-1, OI-E1-3, OI-F1-1, OI-F1-2, OI-F2-1, OI-F2-2, OI-F2-3, OI-F3-2, OI-F4-2, OI-F4-3, OI-F5-2, OI-F5-4, OI-G-1, OI-I-1, OI-I-3, OI-K3-1, OI-R3-1, OI-Q-1, OI-Q-2, OI-Q-3, OI-Q-4, OI-VOICE-1, OI-X2-3, OI-X2-4, OI-Y3-1, OI-Y3-2, OI-Y4-1, OI-Y5-1, OI-Y7-1, OI-Y8-1, OI-Y11-1, OI-RC-1, OI-RD-1, OI-P6-1, OI-P6-2, OI-P6-3, OI-P7-1, OI-P7-2, OI-P7-3, OI-P7-4, OI-P7-5, OI-P7-6, OI-P7-7, OI-P7-8, OI-P7-9, OI-P7-10, OI-P9-1, OI-P9-2, OI-P9-3, OI-P9-4, OI-P9-5, OI-P9-6, OI-P9-7, OI-P9-8, OI-P9-9, OI-P9-10, OI-P10-1, OI-P10-2, OI-P10-3, OI-P10-4, OI-P10-5, OI-P10-6, OI-P10-7 |
| 12 — environment, sender, build, render | OI-31, OI-A2-5, OI-E2-1, OI-I-2, OI-Y7-2, OI-RA-1 |
| 13 | OI-32 |
| 14 | OI-10, OI-27, OI-33 |
| 15 | OI-34 |

## The Wave 159 release gates (GATES.md G159-R1 … R5) — where each is decided

| Gate | Release state | Steps | State today |
|---|---|---|---|
| G159-R1 | CODE GREEN | the integrator's certification (table above) | MET 2026-12-14 — head `f9d0c7d2`; guards runs 49256729851 (push) and 49256745419 (pull request) green, both halves; build run 49256745406 green; the full chain ended `GUARD_EXIT=0`. Previous MET 2026-12-12 — head `38917f73`, superseded by round Z |
| G159-R2 | SECURITY READBACK GREEN | 1, 2, 3, 4, 6, 7, 14 (two-tenant checks) | NOT MET — read 2026-12-07 by lane 159B |
| G159-R3 | LEGAL/LICENSING READY | 9, 10 | NOT MET — no counsel sign-off, no licence |
| G159-R4 | PREVIEW LIVE VERIFIED | 8, 12, 13, 14 | NOT MET — no deployment |
| G159-R5 | PUBLIC RELEASE AUTHORIZED | 15 | NOT MET — the owner has not said go |

## Provider and contract table (every row PENDING OWNER / COMMERCIAL APPROVAL)

"Configured" (a key is set) is never "connected" and never "licensed". The tenant panels say Connected only for a connection
the provider confirmed. Nothing below authorizes a charge. Prices are the vendor's published prices as read on 2026-12-03 (§2
of `research/PROVIDER-EVIDENCE.md`) or on 2026-12-04 (`WAVE159-PROVIDER-PILOT.md` §9). Carried from the Wave 158 sheet, with
the Wave 159 rows added at the end. "§8 Qn" names that file's question to send the vendor.

| Provider / item | What must be recorded | Questions to send | Dollar cap | Who acts | Status |
|---|---|---|---|---|---|
| BatchData and PeopleData | BatchData: a written §32 AI-use approval and a §6.25 Reseller Addendum; the held add-ons "Demographics" and "History (Deed)"; a contract in `PROVIDER_ACTIVATION` or `survivorDoors` closed (D04). PeopleData: its Acceptable Data Use terms | §8 Q1–Q7, Q13–Q17, Q21 | blank — PENDING OWNER / COMMERCIAL APPROVAL (plans from $1,000 a month, published, read 2026-12-03) | owner (commercial) | NOT MET — property data held in code (158C) |
| Versium | the REACH data license / terms (not public); whether mortgage, lender and LTV fields are recorded or modelled (treated as `modeled_or_unknown_provenance`); whether a no-match is charged; reseller rights and billing | §8 Q1–Q12 | blank — PENDING OWNER / COMMERCIAL APPROVAL (credits from $250, published, read 2026-12-03) | owner | NOT MET — terms not found (158C) |
| Datafiniti | the price list and billing terms; SaaS display license; the lien kind in `involuntaryLienJudgement` | §8 Q1–Q7, Q18–Q19 | blank — PENDING OWNER / COMMERCIAL APPROVAL (pricing page unreachable 2026-12-03) | owner | NOT MET |
| RentCast | the spend allowed past the plan-included requests (D27: "up to 100 successful calls" is a planning ceiling, not permission); that the resale / AI-use grants apply to our plan | §8 Q1–Q7, Q20 | blank — PENDING OWNER / COMMERCIAL APPROVAL (Foundation $74 a month, published, read 2026-12-03) | owner | NOT MET |
| The bounded paid field pilot | `FIELD_PILOT_DESIGN.dollarCapUsd`, and the ≥200-record no-cost samples with field-level provenance from each vendor first | §8 Q7 | blank — no paid call was made | owner | NOT MET |
| D-ID | the plan terms (whether integrated ElevenLabs voices are included) and the invoices that show ElevenLabs-through-D-ID speech; whether the spoken consent phrase suffices for an uploaded agent voice, and whether the consent audio is retained | §8 Q22 | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner (commercial) | NOT MET |
| ElevenLabs (direct) | whether an external ElevenLabs key is used at all; whether a voice owner's shared PVC is usable by our workspace through the API, and the captcha reading window; **the Instant clone (IVC) path stays held** (`IVC_OWNER_DECISION = "held"`, 158G); **provider-side voice deletion is not implemented** (no deletion endpoint confirmed by the vendor; a person's task is written instead) | §8 Q23 | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner + counsel | NOT MET |
| Closing-gift provider (D30 `budgeted_provider`) | a gift provider contract; the per-gift budget and overall cap; whether the platform plan-tier vendor ceiling must be asked before a TENANT-PAID gift | — | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner + counsel (step 9) | NOT MET |
| Pre-listing box kit (158H) | the tenant setting's budget, a contracted print / mail provider (Lob or another), and the rule that a kit ships only to an address checked before shipping; no paid print, mail or render until then | — | blank — PENDING OWNER / COMMERCIAL APPROVAL (Lob postcards from $0.615, read 2026-12-03) | owner | NOT MET |
| Xara (if wanted, 158H) | five open questions: whether its Client API / Server Export API is publicly available in 2026; partner key issuance and its terms; SaaS seat rights (may each tenant user open the editor under one partner agreement?); embed sign-on (can our session sign a user into the embedded editor without a second login?); template pricing and data-processing terms. No Xara code is in the product; with Xara absent, every PDF still renders | §8 Q24 | blank — custom pricing | owner | NOT MET — not contracted |
| Remotion | that the Automators company License fits server-side renders per tenant; real render hosting | §8 Q25 | blank — PENDING OWNER / COMMERCIAL APPROVAL ($100 a month minimum on Automators, published, read 2026-12-03) | owner | NOT MET |
| Meta (Pages publishing) | app approval for `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish` | — | n/a | owner | NOT MET |
| Social-source authorizations (158B) | one owner-recorded authorization per public source the signal lanes read; a source authorization is not a consumer consent | — | n/a | owner | NOT MET — none recorded |
| E-sign initials (DocuSign) | a live account that reports initials tabs; until then, an addendum with initial fields waits for a reviewer's initials check | — | n/a | owner | NOT MET |
| IDX Broker / media rights | the live saved-property row shape and the IDX photo rights | — | n/a | owner | NOT MET |
| USPS / direct mail, settlement vendors | contracts carried from `WAVE156-PROVIDER-DECISION-PACKET.md` | — | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner | NOT MET |
| Visitor-identification supplier | none contracted; first-party observed identity only (D19) | — | n/a | owner + counsel (step 9) | NOT MET |
| Leadpipe | **REFERENCE ONLY — NEVER INTEGRATED.** Supplied only as evidence that the technology category exists; no code, key, pixel, call or contract | — | n/a | — | not a provider |
| Embedded PDF font | the License (Inter, SIL OFL 1.1) and its production packaging for the book / presentation PDF producer | — | n/a | owner | NOT MET |
| PropertyRadar (Wave 159, 159H) | partner and embedding rights (unverified); the field names, read from a sample; the SaaS display, storage and AI terms in writing | WAVE159-PROVIDER-PILOT.md §6 | blank — PENDING OWNER / COMMERCIAL APPROVAL (Solo $119 a month for 10,000 exports, published, read 2026-12-04 — WAVE159-PROVIDER-PILOT.md) | owner | NOT MET — not integrated |
| RealEstateAPI (Wave 159, 159H) | the terms for SaaS display and AI processing; a reviewed integration change | WAVE159-PROVIDER-PILOT.md §6 | blank — PENDING OWNER / COMMERCIAL APPROVAL (pay-as-you-go $0.10 a property, no minimum, published, read 2026-12-04 — WAVE159-PROVIDER-PILOT.md) | owner | NOT MET — not integrated |
| County recorder feeds (Wave 159, 159H) | the bulk price and whether each county index carries the loan amount (Okaloosa, Santa Rosa, Escambia, Walton publish no bulk price) | WAVE159-PROVIDER-PILOT.md §10 | blank — unpriced | owner | NOT MET |
| Simli (Wave 159, 159M) | the key, the plan and the custom-avatar face slots; the turn-relay key; the simli-client upgrade | — | blank — PENDING OWNER / COMMERCIAL APPROVAL (the monthly plan figures written here on 2026-12-04 were damaged by a shell when this row was added and are NOT restated; the per-minute rates read 2026-10-23 are Hobby $0.01, Pro $0.0095, Scale $0.009 a streamed minute, 50 minutes free a month — docs/commercial/PROVIDER-COST-REPORT.md; re-read simli.com/pricing before choosing a plan) | owner | NOT MET |
| Apify — the platform Google Trends scraper rows (Wave 159, 159G) | two active platform rows name a scraper actor that has never run and would run once an Apify key exists: switch off, or allow with a cap | — | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner | NOT MET — no key, nothing runs |

## Owner decisions held in code (step 11)

Carried from the Wave 158 sheet (its step 10), with the Wave 159 rows added at the end. A row the owner ruled on 2026-12-07
says so in its "Today" cell.

| Decision | Raised by | Today (held default) | Proposed decision | Risk if left |
|---|---|---|---|---|
| Is a `broker_owner` alone tenant-wide, or only with a recorded tenant leadership grant? | 158A | RULED by the owner on 2026-12-07 (OC-1): the owner of record is tenant-wide, and the grant is recorded automatically at tenant creation and by the m1349 backfill (step 6, not run) | keep the grant rule; grant it at tenant creation (Settings → Offices) | none today (0 multi-office tenants, 0 `broker_owner` users on 2026-12-03) |
| A deal-move case must be opened before the agent leaves | 158A | once the former agents row is unlinked, the door cannot tie the person to the former deal; it refuses in words | keep; tell brokerages to open the case first | a late request needs a manual fix |
| Carry the governing executed offer into the destination, or have the destination re-file it | 158A | carried (terms and signature stamps, no party id) | keep carrying | none known |
| The seller's copy shows commission as an example only | 158F (owner ruling 2026-12-03) | every seller-facing commission figure is labelled an example | keep; counsel confirms the label (step 9) | — |
| Comparable sale prices stay out of the pre-meeting reel | 158E | done in code: a pre-meeting touch carries counts, sale dates and days on market, never a price; the priced reel is the agent's meeting material and is attached to no touch | keep; the owner confirms sellers should not see comparable prices before the meeting | if the owner wants prices shown earlier, the touch needs an approved variant |
| The ElevenLabs Instant clone path | 158G | held (`IVC_OWNER_DECISION = "held"`); the labelled neutral voice speaks | keep held until counsel and the owner decide | — |
| D-ID consent phrase in languages other than English | 158G | English only (the phrase matched D-ID's table on 2026-12-03); other languages held | keep held; pin each language's phrase from D-ID's table with its retrieval date | non-English agents cannot enrol a clone |
| Provider-side voice deletion | 158G | not called (no deletion endpoint confirmed by the vendor); a person's task is written | keep the task until the vendor documents deletion | a withdrawn voice may remain on the provider's side |
| BatchData property data for AI / agent use | 158C | held until the §32 approval and a sample proof are recorded | keep held | — |
| Versium mortgage facts: recorded vs modelled | 158C | treated as `modeled_or_unknown_provenance`, priced per record asked | keep until Versium answers §8 Q9 / Q11 | — |
| The meeting's comparable-sales reel is stored in the public `video-assets` bucket | integration | the Meeting Kit's Open link is a public address of a video that shows comparable sale prices; this was already so before the wave | move presentation renders to a private bucket with signed links (a bucket policy for the owner, then a code change) | anyone holding the link can watch the reel |
| "Permits and pcs bulletins should be a persons signals" (owner, 2026-12-03) — is the narrower build right? | 158B | a permit is a property signal first and becomes a person signal only when its address matches the address a person the tenant already holds gave, at a stated confidence of 0.85 or more; a PCS bulletin is a topic signal and never a person signal; a PCS person signal comes only from the person's own first-person statement | confirm the build. A base bulletin names no person, and tying one to a named contact would infer military status, which the directive forbids. If the permit match should be looser, the owner names the confidence. | none while held; a looser match writes a renovation note onto the wrong person |
| Two enrollments of one presentation at the same instant could each queue a meeting reel | integration | the one-reel rule is a read before the insert, with no unique index behind it | add a partial unique index on the render table (owner accepts the migration) | one extra render, rarely |
| **Security.** Who reaches an appointment that is not theirs? | review of 2026-12-03 (final report, section 5, row 37) | fixed in code on 2026-12-03: a team lead reaches the teams they lead; a broker or admin their office scope; the tenant owner and a compliance officer the whole tenant | accept the rule; say whether a compliance officer should read a seller's answers without being able to correct them | the rule stands on the integrator's reading of the owner's words until the owner confirms it |
| **Security.** Twelve defects the audit of 2026-12-03 confirmed in the code, outside the reach question: three writes across tenants, two reads across tenants, the brokerage's net shown to any signed-in member, and six more (final report, section 9; the audit's own files were given to the owner and are not in the repository) | the owner's audit request | nothing was changed; every one is open | fix the three cross-tenant writes and the two cross-tenant reads first, then the money doors with no role check, each with a positive and a negative control | high: the cross-tenant items need only two tenants, and the database held two on 2026-12-03 |
| **Security.** 381 audited rows where a door admits by user type and then acts on another team's or another office's record. They wait on five rulings: are the books per office (90 rows); is the support desk tenant-wide (5); which of the two deal rules decides (26); are routing rules, territories and training modules a team's records; may any agent act on any contact or deal (at least 20) | the owner's audit request | no door was changed | books tenant-wide; support desk tenant-wide; the deal rule that asks the office; a team's records; no. Then fix the rest cluster by cluster, each row confirmed as it is fixed | the cross-office rows reach nobody until a tenant has two active offices (none did on 2026-12-03); the cross-team rows may be reachable now |
| Does the owner accept the six additive migrations the integrator applied on 2026-12-03 (m1201, m1202, m1241, m1261, m1291, m1346)? | integrator | applied and read back without the owner's prior approval, under CLAUDE.md §3 and the Wave 157 precedent (step 5). m1346 is on a table older than this wave (the do-not-contact list) and carries a choice the owner may make differently: `ON DELETE SET NULL`, or no foreign key at all | accept after the owner's own re-read; each has its rollback in the Wave 158 sheet's step 6 (this sheet's step 5) | until accepted, six schema changes are live on the integrator's word alone |
| Reddit handle → a real identity through PeopleDataLabs (OI-12) | 159G | a vendor match is STORED only at the vendor's top confidence tier, labelled "inferred" and never marked verified; outreach to an address known only by that inference is HELD (policy `identity_inferred_outreach`, `lib/kernel/compliance/check-suppression.ts` line 411; owner switch `IDENTITY_INFERRED_OUTREACH_POLICY`, `lib/lead-pipeline/social-identity-resolve.ts` line 124); a staff member's own manual send to such an address is refused too, because the gate cannot tell manual from automated; Reddit stays as a research source (OC-25) and the vendor path is dormant (off, never metered) | keep: a person signal needs the person's own words, so contact waits until the person identifies themselves. The owner's question: may a match be stored at all, and only at the top tier, labelled inferred? | an inferred identity attached to the wrong person and contacted |
| The TCPA dashboard's reach; grant-only administrators and deal mobility (OI-14) | 159A2 | the narrower reading | PASS 2 names the proposal from the final 159A2 report | — |
| A tenant with no plan tier (OI-15) | 159A0b | refused the tiered features (fail closed), no longer treated as solo | name the default tier for an untiered tenant | an untiered tenant cannot use a tiered feature |
| Money decisions and the partners-meeting side effect (OI-16) | 159A1 | the narrower reading; OC-2, OC-10 and OC-11 answer the office billing, vendor earnings and accountant questions | PASS 2 lists only what the rulings leave open | — |
| May an approver of the agent type override an approval? (OI-17) | 159A3 | refused | keep refused | — |
| The 159C follow-up (OI-21) | 159C | pending | PASS 2 fills this row | — |
| May an office broker run the coordinated-posting settings for their own office? (OI-22) | 159A4 | refused to the office broker | the owner says yes or no | an office broker asks a tenant admin to change it |

## Also — owner SQL that does not block release (carried from waves 156, 157 and 158; not re-read unless dated)

### Also A — `compliance_events` approval rows append-only (OWNER-SQL §S.1)

- **Who:** the owner, SQL editor (`postgres`). **Live today:** as read 2026-11-25 (four tenant policies; 0 `representation_review` rows).
- **Before / Do / After / Rollback:** OWNER-SQL §S.1 and WAVE156-OWNER-ACTION-SHEET "Also A".

### Also B — `brokerage_form_library` office and agent scope (OWNER-SQL §S.2)

- **Who:** the owner, SQL editor. **Live today:** as read 2026-11-25 (m1005 applied; the policy does not read the columns yet).
- **Before / Do / After / Rollback:** OWNER-SQL §S.2 and WAVE156-OWNER-ACTION-SHEET "Also B".

### Also C — the retired global competitor-ads index (OWNER-SQL §P.1, two-tenant check §Q.3)

- **Who:** the owner, SQL editor. **Live today:** both indexes present on 2026-11-25; 0 rows.
- **Before / Do / After / Rollback:** OWNER-SQL §P.1 read-back, then §Q.3.

### Also D — `notification_rules.trigger_event` without the three retired events (OWNER-SQL §R.2)

- **Who:** the owner, then the integrator regenerates the CHECK vocabulary cache. **Before / Do / After / Rollback:** §R.2.

### Also E — `campaign_sequence_steps.channel` (OWNER-SQL §R.1) — HELD, code first

- **Who:** the owner, after the code lands the `step_kind` readers. **Before / Do / After / Rollback:** §R.1.

### Also F — training progress server-written only; `recruits` limited to the tenant-admin roster (OWNER-SQL §S.3)

- **Who:** the owner, SQL editor (`postgres`). **Before / Do / After / Rollback:** §S.3.

### Also G — the Fraud Network's private evidence bucket (OWNER-SQL §S.4)

- **Who:** the owner, SQL editor. Not before counsel signs the posting rules (step 9). **Before / Do / After / Rollback:** §S.4.

### Also H — a team lead's Contacts read at the database (OWNER-SQL §L4)

- **Who:** the owner (decision), then SQL editor. **Live today:** not re-read since Wave 157 (needs a live read by the
  owner/integrator). The application gate (`lib/auth/contact-access.ts`) is narrower than the database policy.
  **Before / Do / After / Rollback:** OWNER-SQL §L4.

## N28 — two-tenant live probe (owner-run)

- **Gate:** G159-N28. Positive: privileged before/after probes with two tenants prove the owner-applied packets work.
  Negative: authenticated cross-tenant access, anonymous TRUNCATE, overly broad storage and office breaches stay hard release
  blocks. Lane Y12 built the probe generator `scripts/n28-live-probe.ts` and its pure guard (`test:wave159-y12`, which never
  touches a database). The integrator ran it live under the owner's §10 authorization (2026-12-15), as `postgres` through the Supabase MCP,
  every run rolled back.
- **Status (2026-12-16, final2, round QZ evidence 16): `N28=BLOCKED` on 4 of 1,479 gating rows; 1,475 PASS.** 0 ALLOWED where
  they must be refused, 0 REFUSED where they must be allowed. By class: cross-tenant 732/732, self-escalation 296/296, office
  96/96, presence 75/75, storage 61/61, truncate 25/25, control 6/6, privilege 184/188. The 4 are INCONCLUSIVE, not failed:
  PV-m1500 ×2 and PV-m1510 ×2 probe a function and a table that do not exist because m1500 and m1510 are OWNER-HELD (m1500: your
  call on the support-view audit rows; m1510: `team_members` holds 0 rows live). **Your action:** rule on m1500 and m1510;
  each approved packet is applied with BEFORE/AFTER readback (a withdrawn one has its probe rows removed with the reason),
  then N28 re-runs. Only `N28=PASS` clears G159-N28, G159-Z23, G159-QZ28 and G159-R2.
- **Who:** the owner only, from the owner's own machine, as the `postgres` role of project `hrvaqgvukzxfskkcrwbt`. The run needs
  a role that bypasses row-level security and may become `anon` and `authenticated`; the file checks both (row `RUNNER`) and
  prints BLOCKED if either is missing. The connection string stays in the owner's environment variable `N28_DATABASE_URL`; it
  is never written into a file, a sheet or a commit, and neither are the two seat ids.
- **Before you run it:** choose two demo tenants, A and B, and in tenant A a tenant staff seat (an agent or broker seat, not
  platform staff). The probes need demo rows to observe; there are two ways to give them some.
  - **With `--fixtures`:** the file writes its own demo rows inside its one transaction, after its helpers and before the first
    probe, and the rollback at the bottom removes every one of them. It writes tenant B's seat (a demo admin made in the run,
    never a real person's seat), two active demo offices in tenant A with a demo broker pinned to one of them and holding no
    leadership, and one demo row per probed table per tenant (a listing with private terms in each office, an unassigned demo
    deal, and so on). Every text says N28 DEMO, addresses use the reserved example.invalid and the fictional 555-01xx range, no
    consent, release, marketing or permission flag is ever set true, and a revocable row (a consent ledger, a vendor's access
    grant) is written already revoked. Pass tenant B instead of a seat: `-v tenant_b=<demo tenant B id>` replaces
    `-v seat_b=`. The file refuses to start without it, and writes nothing unless tenant B is another existing brokerage. A
    fixture the schema refuses prints an info row saying why, and the probes that needed it stay INCONCLUSIVE.
  - **Without `--fixtures`:** choose a tenant staff seat in tenant B too, and seed through the product, never by SQL: a few demo
    rows in each tenant in the tables the packets govern (users, agents, contacts, leads, listings, listing agreements, showings
    and open houses, vendors, campaigns, commission and fee rows), one vendor seat and one contact seat, and in one tenant two
    active offices with an office-pinned broker seat that holds no tenant leadership. Without `--fixtures` the probe writes no
    row of its own.

  Either way, a table with no demo row prints INCONCLUSIVE, which blocks. Nothing the run writes survives it, and a demo row
  never stands in for anyone's consent.
- **Do — three commands, run once BEFORE and once AFTER:**
  1. Generate: `npx tsx scripts/n28-live-probe.ts --mode before --out <owner folder outside the repository>/n28-before.sql`,
     adding `--fixtures` for the demo rows above.
  2. Run: `psql "$N28_DATABASE_URL" -X -v seat_a=<tenant A staff seat id> -v seat_b=<tenant B staff seat id> -f <owner folder>/n28-before.sql -o <owner folder>/n28-before.out`.
     For a `--fixtures` file, use `-v tenant_b=<demo tenant B id>` in place of `-v seat_b=…`.
  3. Judge: `npx tsx scripts/n28-live-probe.ts --judge <owner folder>/n28-before.out`

  Then run the packets of Step 6 in its apply order ("Apply order, safest first"), each with its own BEFORE and AFTER as Step 6
  says, and repeat the three commands with `--mode after` (files `n28-after.sql` and `n28-after.out`). When only some packets
  have run, name them: `--mode after --applied m1373,m1374` — the file header records which packets the run assumes. The flag
  `--truncate-temp-copy` also empties a throwaway temporary copy of each governed table as `anon` and as `authenticated`; it
  never touches a real table.
- **Where the output goes:** the generated file and the psql output stay in the owner's folder outside the repository. The
  generator refuses to write inside the repository, and the output is never committed.
- **What the file does:** one transaction that begins at the top and is rolled back at the bottom, with no commit anywhere.
  Every probe runs in its own rolled-back subtransaction as `anon` or as a signed-in seat, whose claims are built from the seat
  id and the role only. Its helper functions and result table live in the session's temporary schema and vanish with the
  rollback. With `--fixtures`, the demo rows are written in that same transaction and are rolled back with it, together with
  anything the tables' own insert triggers write for them. Probe classes: cross-tenant, office, self-escalation, truncate,
  storage (the five release blocks), plus privilege, presence and control rows.
- **Reading the output:** one row per probe — id, class, packet, gate or info, expected, observed, verdict, detail — and a last
  row `N28|verdict|<mode>|…`. REFUSED means the seat was turned away (42501, or zero rows while target rows exist); ALLOWED
  means it got through; INCONCLUSIVE means the probe could not observe (no demo row, a seat missing, an unexpected error) and
  counts as a failure.
- **PASS and BLOCKED:** `N28=PASS` prints only when every gating row is PASS and each of the five release-blocking classes has a
  gating refusal row; anything else prints `N28=BLOCKED` followed by the failing probe ids. The judge re-reads the output,
  re-derives every verdict, refuses a PASS the rows do not support, and exits 0 only on PASS.
- **Expected BEFORE:** `N28=BLOCKED`, listing the known holes; the last BEFORE row counts the holes seen per packet. This is the
  positive control on the live database: a BEFORE run that shows no hole means the probe is blind, not that the database is
  safe — STOP and report it.
- **Expected AFTER:** `N28=PASS` only once every packet the file assumes has run and the TRUNCATE sweep has a packet and has run.
  Rows `TR-anon` and `TR-authenticated` read the TRUNCATE privilege on every public table (LR51 on 2026-12-07: 809 and 810 of
  813), and Step 7's sweep is the packet m1414, applied 2026-12-16 (truncate 25/25 in final2). The storage rows waited on the
  storage packets m1570–m1573, applied 2026-12-16 (storage 61/61 in final2).
- **Save:** both output files and both judge lines, in the owner folder; name where they are in the Step 6 status lines of the
  packets the AFTER run covered, the way Step 6 records a packet's AFTER.
- **Rollback:** none needed; the run leaves nothing behind. If psql stops on an error, the disconnect rolls the transaction back.
- **Risk and cost:** no spend. Each probe's row locks are released when its subtransaction rolls back; the reads hold shared
  locks until the end of the run, so run it in a quiet window.
