# Wave 159 — final report

**Status: FILLED by the integrator on 2026-12-08, on top of lane 159O2's PASS 2 (2026-12-07).** The owner's work order is `WAVE159-OWNER-ACTION-SHEET.md`; the gate ledger is `WAVE159-ACCEPTANCE-GATE-LEDGER.md` (generated from `scripts/wave159-acceptance-map.ts`, lane 159N). This report says what was done and what was not. It certifies nothing by itself: the one certification is the owner sheet's CODE GREEN row, which by rule is written in a sheet-only commit AFTER this report is committed (a report committed with or after that row makes the certification stale, `test:wave159-o` A7). No release state below is written as reached, and every Wave 159 database packet is NOT APPLIED. Evidence words: PASS—CODE, PASS—RENDERED, PASS—LIVE READ, OWNER-HELD, PARTIAL, NOT RUN, NOT PROVEN, FAIL.

## 1. What Wave 159 set out to do

The owner's correction wave, on top of the certified Wave 158 tree, in nine strands (from the lane reports and `WAVE159-OWNER-RULING-MATRIX.md`):

1. **Reach and security.** One staff-seat floor, office-aware reach for deals, money, people and listings, the confirmed twelve defects, and two hostile review passes with a seat-gate census of every `"use server"` export and session-reading route.
2. **Live security readback and owner SQL.** Read-only readback of the database (lane 159B), and the owner SQL packets: 29 numbered Wave 159 packets (m1349 to m1388) written for the owner to apply, none applied.
3. **One closing-cost figure** across the net sheet, CMA, PDF and calculators (159C), and a provider and mortgage-amount pilot with a blank owner cap (159H).
4. **Seller and buyer experience:** a them-first consultation, the design studio, the contact portal by kernel persona, the shell and seven journeys (159D, S, K1, K3).
5. **Contacts and leads:** a Lead is not a Contact, auto-enrich once, a recruit becomes an agent, capture forms and unsubscribe links (159T, I, E1, E2).
6. **Media:** the real video pipeline and the receipts for provider billing (159V, M).
7. **Marketing:** one Content and Channel Command Center, lawful community and local-market intelligence (159K2, G).
8. **Legal drafts held for counsel**, and the plain-English copy audit (159L).
9. **The owner's documents:** this report, the sheet, the register, the matrices and the gate ledger (159O, O2, N).

## 2. Branch and lineage (PR, backup branch, merged lanes)

- **Working branch:** `claude/compassionate-faraday-q540f9`, draft PR #52 stacked on PR #49. The PR head recorded by the wave directive was `55dac3d38a8fc812e658b2a98ee5646020ea1a64`; its Wave 158 CODE GREEN row certifies the earlier product commit `250763069d73a6168cb02d70d3b57bfaa5e7a207`, the base of every diff in `WAVE159-SOURCE-MAP.md`. PR #52 received no Wave 159 push before the full chain ended green on the exact commit (the directive's rule).
- **Backup:** `wip/wave159-UNVERIFIED-backup`, a named non-production branch labelled UNVERIFIED, pushed after each integration step so no lane's work could be lost to a container restart. It is NOT certified. The older `wip/wave157-UNVERIFIED-crash-backup` is crash recovery from Wave 157 and is not certified either.
- **Size of the wave (git, 2026-12-08, `55dac3d38..HEAD` before this report):** 502 commits, 150 of them merges; 1,189 files changed, 98,411 lines added and 9,354 removed.
- **Merged lanes:** every lane worktree branch was merged by the integrator after a dry run (`git merge-tree`), one at a time, with the lane's own guards re-run on the integrated tree. `WAVE159-SOURCE-MAP.md` section 7 lists the lanes merged up to its own refresh; section 4 below adds the lanes and chats merged after it.
- **Merged chats (the owner's instruction to fold every chat started from this session into the wave):** peaceful-fermi (PDF table wrap), eager-bohr (assignment guard), eager-davinci (the mail campaign preview no longer invents a return), dazzling-maxwell (the AI mail return predictor's invented figures replaced), beautiful-cori (the assumed $8,500 referral value removed from the forecast), jolly-edison (the deal coordinator crossed through one resolver; milestone notices reach people by `users.id`). **Not merged:** kind-mccarthy (broker KPI repair). The owner ruled in that chat that lane 159C's deletion of `lib/data/brokerKPIs.ts` stands; its PR #57 was closed unmerged and merging the branch would revive a deleted file.

## 3. What was run on the certified commit

The certification is not in this file. The integrator writes it, after this report is committed, as the CODE GREEN row of `WAVE159-OWNER-ACTION-SHEET.md` in a sheet-only commit, and that row is the one source for each value below.

| Item | Where the value is |
|---|---|
| Certified Wave 159 commit | the CODE GREEN row of `WAVE159-OWNER-ACTION-SHEET.md` (the head it names; `test:wave157-l` diffs it against the tree) |
| Full chain `NODE_OPTIONS="--max-old-space-size=14336" npm run guard` (1,105 steps) | `GUARD_EXIT=` as written in that row, grepped from the chain's log (the log says "fail" hundreds of times in prose, so only the exit line counts) |
| Whole-project type-check (`tsconfig.app.json` then `tsconfig.scripts.json`, one after the other) | run on its own, each program alone, before this report was committed: both programs 0 errors. The first run (on `1f249aee3`) found 37 errors in the app program that the merges had accumulated; each was fixed against its own context in `b4645e253`, none silenced, and the app program then passed. The scripts program, which runs only after the app program passes, then found 258 errors in 10 guard scripts; they were fixed at the type level only in `b3492e761`, and it passed with 0. It runs again as the chain's first step on the certified commit |
| CI run ids (the two guard halves and their verdict, the build) | the CI ids written in that row, read on the exact pushed head |

**What the integrator ran before the chain, one heavy job at a time (2026-12-08):** a serial run of every light guard on the integrated tree (200 of 205 green before the census documents were regenerated; the 5 reds were exactly those documents, all green after regeneration), then each heavy guard alone at 6 GB: `test:writerless-gate` 96/0, `test:opposite-missing` pass, `test:parent-child-graph` 44/0, `test:hidden-wires` pass, `test:production-readiness` 174/0, `test:wave145-canaries` exit 0, `test:act-as-read-path` 92/0, `test:readerless-writes` exit 0, `test:orphan-exports` (re-baselined; section 4). After the type fixes, the 153 light guards that read a changed file ran again, one at a time: 150 green and 3 red, none in product code (commit `4151f0384`). `test:wave159-e1` failed two checks only at night: the send gate's quiet-hours rule reads the real clock, and the fixtures' numbers are Florida's, so the guard now moves the clock forward to midday for that one call and proves it did. In `test:channel-provider-matrix`, a launch fixture still carrying ZIPs was refused by the R2D-06 rule before its approval checks could run, so it is now targeted by city. `test:ui-capability-surface` had two line anchors moved by the type fixes. Then, each alone at 6 GB: `test:parent-child-graph` 44/0, `test:production-readiness` 174/0, `test:writerless-gate` 96/0. **The first full chain after that (on `44dfda68c`, 2026-12-08 02:28 to 02:40 UTC) ended `GUARD_EXIT=1` at step 267 of 1,105**, `test:writerless-reads`. The red was a finder defect: a proof-ownership description in `lib/kernel/manager-registry.ts` quotes `.from('t')...select(...)` as prose inside a string, and the sweep counted that sentence as a live reader of a table named `t`. The sweep now keeps only a `.from(` that survives `blankStrings`, with six controls (CLAUDE.md section 2), in `4011dc1e5`. Every remaining step was then run once, one at a time, without stopping (steps 266 to 1,104): 837 green and 2 red. `test:tv-spot` had the same stale ZIP launch fixture as `test:channel-provider-matrix` and is now targeted by city (107/0). `test:open-loop-ledger` had two line anchors moved by the type fixes (37/0). These are the integrator's pre-checks; they are not the certification.

**A green chain is not a review.** The chain then ended `GUARD_EXIT=0` on `61359bc92` (2026-12-08 04:02 to 05:23 UTC), and that commit was pushed to PR #52. The pull request's automated review on that head found two real defects in this wave's own code (items 1 and 2). Their fix (`f84b4f0f5`) at first turned `test:swallowed-refusal-census` red (19 passed, 1 failed): the census could not see a query builder held in a variable behind an awaited ternary. It was rewritten as one chain that reads its error and counts its rows (`c446f4ca9`, census 20/0). The chain then ended `GUARD_EXIT=0` on `c446f4ca9` (2026-12-08 07:27:53 to 08:50:46 UTC), and that commit was pushed. The review of that head found a third real defect of the same family (item 3). All three were fixed before the head the CODE GREEN row names:

1. **The Design Studio save lost edits under a race.** It compared the revision it had read, then wrote without it. So two saves started from the same revision (two tabs, or an autosave racing an explicit save) both reported success, and the later one silently replaced the other's edit. The write now matches only while the stored revision is still the one read, and the losing save is told it conflicted. `test:wave159-s` has a deterministic race check: red at the old code (106 passed, 1 failed), green with the fix (107/0).
2. **The private video player admitted reviewers by user type.** Any seat on the tenant admin roster kept watching after a link expired, so a team lead, or a broker pinned to one office, could watch another team's or another office's personal video. The player now asks the one reach rule (`assertOverseesAgentWork`) about the video's agent, from the session seat, and fails closed. `test:wave159-v` PLAYER-REACH: red at the old code (66/6), green (72/0). **Whether this is closed is the owner's decision.** This fix did not re-sweep other doors for the same shape; the seat-gate census in section 9 is the standing count.
3. **A Design Studio export, named version or approval request could undo an autosave.** Item 1 put the revision check into the save, but the other writes to a design row did not have one. The design lives inside `marketing_assets.metadata`, and each of those writes rewrote the whole metadata from what it had READ. An export receipt recorded after an autosave landed mid-render therefore put the older document back and rolled the revision back. The Command Center's `approveAsset` and `rejectAsset` did the same from their own read. The reverse also happened: a save that landed after one of those writes dropped what it had recorded. Now one write lock covers every writer of a design row (`designWriteLock`, `lib/design-studio/design-store.ts`): `metadata.design.seq` advances on every write, and each write matches only while the stored seq is still the one it read. A write that loses the row re-reads and re-applies itself. An approval request whose revision moved refuses, and so does a version number taken at the same moment. A row with no design is written exactly as before. `test:wave159-s` §K drives each race deterministically (the export case lands a real save while the file is being stored): red at the old code (111 passed, 8 failed), green with the fix (121/0). `test:tenant-screenshot-door` holds the approval and rejection updates COUNTED; its rule wants the tenant predicate right before `.select("id")`, so the lock filter sits before that predicate, and the guard itself is unchanged (79/0).

## 4. Per-lane changes and the accountable manager

One row per lane. The accountable manager for each owner ruling is the one `WAVE159-OWNER-RULING-MATRIX.md` and `WAVE159-SOURCE-MAP.md` sections 2 to 5 name (a lane may touch several managers, so this table names the strand and the ruling matrix names the manager).

| Lane | What it did | Where the manager and guards are read |
|---|---|---|
| 159A0, A0b | shared reach primitives (the agents.id gate, list scope, office-aware deal desk); the confirmed twelve and the secrets findings | ruling matrix OC-2 to OC-6; reconciliation section 2 |
| 159A1 to A4 | money, deal, people, staff and admin doors on the reach rule | ruling matrix OC-1 to OC-5; reconciliation lane ledger |
| 159B, B2 | live readback, reconciliation, owner SQL packets, RLS adjudication | owner sheet steps 1 to 6; `WAVE159-LIVE-SECURITY-READBACK.md` |
| 159C | one estimated closing cost; the broker KPI file with the 100x commission figure deleted (owner ruling: the deletion stands) | ruling matrix OC-14 to OC-20 |
| 159D, S | them-first consultation, seven-piece box kit, design studio | OC-27, OC-29, OC-30 |
| 159E1, E2 | capture forms, cookie and QR identity, unsubscribe links; the warm-transfer whisper now carries a per-call token, not a shared secret | OC-21 to OC-26 |
| 159F1 to F6 | repair of the review's findings; the staff-seat floor on 272 doors | reconciliation sections 3 and 4 |
| 159G, H | community and local-market intelligence; provider and mortgage pilot | `WAVE159-PROVIDER-MATRIX.md` |
| 159I, T | recruit is an agent; Lead is not a Contact; auto-enrich once | OC-14 to OC-20 |
| 159J | domain graph, the ruling matrix, driven negative controls | `WAVE159-OWNER-RULING-MATRIX.md` |
| 159K1 to K3 | shell and journeys, Command Center, contact portal | OC-8, OC-28 |
| 159L | legal drafts held for counsel, plain-English audit | `LEGAL-REVIEW-PACKET.md` |
| 159M, V | provider billing and receipts; the real video pipeline | OC-9, OC-31 |
| 159N | the acceptance map (75 cases, 60 owner canaries, 23 gates, 5 release states = 163 rows), `test:wave159-canaries`, and the generated gate ledger | `WAVE159-ACCEPTANCE-GATE-LEDGER.md` |
| 159P | import-budget headroom; nine duplicate files merged and deleted | source map section 6 |
| 159Q | proof-ownership entries for the guards the wave added | the proof-ownership register |
| 159R, R2-A to R2-E, R3 | independent hostile review, two passes, and the seat-gate census | reconciliation sections 3 and 4 |
| 159U | the one-sided halves the wave left: the opposite-missing census 23 to 0 new, readerless writes 1 to 0 | `test:opposite-missing`, `test:readerless-writes` |
| 159W | owner packet m1388 for finding R2E-04 (a listing's private terms read only by those who work the listing), NOT APPLIED, and a read-side census in `test:wave159-b` §H that re-derives the 55 session-client sites in 30 files that must move before the packet's Part B can run | `WAVE159-OWNER-SQL-PACKETS.md` "Packet — m1388"; register OI-SEC-25 |
| 159X1 to X5 | collisions, leftovers of F1 to F5, the embed census (753 embeds, no-path 8 to 0) | exception ledger |
| 159O, O2 | the owner sheet, register, legal packet and these documents | `WAVE159-OWNER-ACTION-SHEET.md` |
| chats (six merged) | section 2: PDF table wrap, assignment guard, mail preview and mail return figures, the $8,500 referral assumption, the coordinator resolver and milestone notices by `users.id` | each chat's own guard, registered in the chain |
| integrator (2026-12-08) | real defects: a call-stop rollback that left the linked lead held now reports it and names the compliance officer; buyer portal match reasons read both stored shapes; the product-name module is traced into the video render routes; the terms-of-service upsert names its conflict target; a legacy CTV draft still carrying ZIP targeting is refused at the broadcast gate (R2D-06); the Simli speech door states its origin trust. Finder blind spots fixed narrowly, each with a positive control (the shared constant-time compare, the staff session gate, the per-call purpose token). The NOT APPLIED ratchet names all 36 packets. The orphan-export ratchet was re-based after five removals, each with a named survivor: `queueNewsletterForContact` to `lib/workflow/adapters/newsletter.ts` `newsletterAdapter.execute`; `getBrokerKPIs` and `getAgentPerformance` deleted on the owner's ruling (tombstone `lib/data/index.ts`); `maskWebhookSecret` to `lib/platform/staff-action-gate.ts`; `whisperToken` to the per-call token in `lib/voice/warm-transfer.ts`. Two of the 37 app type errors were behaviour defects, fixed in behaviour as well as type. First, the listing launch now stops in words when the agreement insert returns no row, instead of writing the rest of the launch against nothing. Second, the seller execution engine's four kernel actor stamps now carry a kernel role mapped from the session seat (the broker tiers become `broker`, any other seat is left unset), never a seat name the kernel would default to `agent`. The other 35, including the call-stop lift, changed types only: same codes, same words | commit messages on the branch; the guards named there |

## 5. The 60 owner-correction canaries and the original 75 cases

The gate ledger now exists and is generated, not hand-written: `scripts/wave159-acceptance-map.ts` is the one map, `npx tsx scripts/wave159-canaries-guard.ts --write-doc` renders `WAVE159-ACCEPTANCE-GATE-LEDGER.md`, and `test:wave159-canaries` (47 passed, 0 failed on 2026-12-08) fails when a row cites a guard assertion that is not a literal in that guard, when an OWNER-HELD row lacks its owner action and safe blocked behaviour, or when the rendered ledger drifts from the map.

**Ledger totals (163 rows, rendered 2026-12-08):** PASS—CODE 116, PARTIAL 14, OWNER-HELD 21, NOT RUN 3, NOT PROVEN 2, FAIL 6, and one row (G159-R1, CODE GREEN) left open for the chain and CI. No row is PASS—RENDERED of the running application or PASS—LIVE READ.

- **FAIL (6):** G159-02 (owner, office, team, compliance and platform reach: the database half is in packets m1373 to m1377), G159-03 (storage, row security and suppression provenance), G159-05 (buyer tours, agreements and settlement boundaries), G159-22 (open P1 findings R2E-04 and the R2A-06 residual), G159-R2 (security readback), and OC-C60 (every completed action has an owner, an arbiter, a sink, a readback, a retry and an audit row: the coverage ledger still counts 59 frozen missing rows).
- **NOT RUN (3):** G159-12 and W159-67 (the running application and twelve real screenshots: no environment file and no database credentials exist in this sandbox, so the app was never started; component renders are not the app), and G159-R4 (no preview was authorised).
- **NOT PROVEN (2):** W159-66 (the admin audit question cluster) and OC-C17 (a vendor never promoted to a Contact by being attached to a deal).
- **PARTIAL (14)** includes G159-20, whose three guards are green (`test:os-coverage-ledger` 173/0, `test:manager-ownership-matrix` 123/0 with both adverse checks passing) while the ledger's own count is 3,137 rows, 3,015 working, 59 missing (each frozen and named) and 63 owner-held.
- **Two-tenant checks with real sessions:** NOT RUN (register OI-10); every two-tenant proof in the wave is simulated in a lane guard.

## 6. The five release states

Read from `WAVE159-OWNER-ACTION-SHEET.md` (the one source is `lib/platform/go-live-readiness.ts` `RELEASE_STATES`; `test:wave159-o` judges the table). This report quotes the sheet as it stood when this report was committed, which by rule is BEFORE the CODE GREEN row is written; once that row is written the sheet, not this table, is current.

| State | Status when this report was committed | What stands behind it |
|---|---|---|
| CODE GREEN | NOT MET | the integrator alone writes the row, in a sheet-only commit, after the full chain ends with `GUARD_EXIT=0` on the exact commit and CI is green on the exact pushed head |
| SECURITY READBACK GREEN | NOT MET | read 2026-12-07 17:54 to 17:59 UTC on the live project (lane 159B, read-only SELECTs): the five private document buckets have 19 bucket-wide PERMISSIVE policies and 0 RESTRICTIVE; anon holds TRUNCATE on 809 of 813 public tables; 0 policies name an office; m1347 and m1348 not applied. Read again 2026-12-08 01:05 to 01:12 UTC (lane 159W, catalog and counts only): `broker_office_reaches_contact` is absent, so m1375 is not applied; every agent reads every listing row and every listing column. The live users and agents self-update holes (m1373, m1374) stand until the owner runs the packets. |
| LEGAL/LICENSING READY | NOT MET | no counsel sign-off of any exact versioned document and no provider licence or contract recorded (owner steps 9 and 10); the legal documents are drafts, OWNER-HELD |
| PREVIEW LIVE VERIFIED | NOT MET | no deployment exists and the owner-approved manual end-to-end has not run (steps 13 and 14) |
| PUBLIC RELEASE AUTHORIZED | NOT MET | the owner has not said go, the other four states are NOT MET, and blockers are open |

A complete green branch may still be NOT READY for public subscribers. The 36 packets claiming NOT APPLIED (29 of them Wave 159's) are in owner step 6, in a safe apply order with each packet's dependencies, its before and after, and its rollback.

## 7. What is still the owner's

Everything on the sheet, by step, and nothing is done for the owner. The register `WAVE159-OWNER-ITEMS.md` holds 112 rows, 110 of them OPEN (counted by the integrator on 2026-12-08), ranked with the OI-SEC items first, and every OPEN row is on the sheet at the step that settles it. In short:

- apply the database packets in the order of owner step 6 (and the earlier security steps 1 to 5); m1373 to m1377 and m1379 first, because each closes a hole no code change can close;
- m1388 (lane 159W) runs in two parts: Part A can run alone, Part B must wait until the 55 session-client sites in 30 files listed in the packets document have moved (three chains there are still unresolved);
- counsel's review of the legal documents, and the consent and wire-fraud wording;
- provider licences, contracts and dollar caps (`WAVE159-PROVIDER-MATRIX.md` section 6), with no paid call before they exist;
- the product decisions held in code: OI-X2-1 to 4, OI-X3-1 to 3, OI-N-1 (the bounded $0 ladder is by design), the R2A-06 residual, the two R2E-04 rulings (may colleagues' agents read `showing_instructions` to book a showing; do a listing's public facts stay tenant-wide), and OI-12 (identity matches are stored unverified and outreach is held);
- an unbuilt capability, recorded rather than hidden: `lib/security/rbac.ts` `decideResourcePermission` expects `unified_lead_profile` rows that carry no contact, and nothing creates them (lane 159U's finding);
- the manual end-to-end, an isolated preview, and the release call.

## 8. Token and credit summary

Read on 2026-12-08 from the session records, not estimated.

- **The coordinating session** (`session_01GdDuXsLVyoQdZMvF46GBZk`): $3,107.19, 32.05 M output tokens, 3.70 M input, 8.54 B cache read, 128.2 M cache write. The figure is cumulative since 2026-11-30 and covers Waves 157, 158 and 159 together; the session's records cannot split it by wave.
- **The chats started from it**, each its own session: jolly-edison $49.50, beautiful-cori $34.98, dazzling-maxwell $33.05, eager-davinci $23.51, kind-mccarthy $20.53 (not merged); $161.57 for these five. peaceful-fermi and eager-bohr were not read for this report.
- **Lane agents, by the token count each reported on completion:** U 315,912; N 357,949; Q 269,443; W 356,030; F6 PASS 2 298,036; F6 193,129; X1 205,495; X2 335,633; X3 169,198; X4 130,415; X5 194,503; O2 188,785; C follow-up 4 129,775; together 3,144,303 tokens for these 13. Lanes that reported before this window carry their counts in their own reports and are not re-summed here.
- **Model use:** coordination on the session's model; the later lanes on a smaller model to save credits (the owner's instruction), with the same guards, controls and review applied to their output.
- **Provider spend:** zero by design. No lane and no integrator made a paid provider call, sent a message, published, or wrote to the live database.

## 9. Blind spots

- **This report precedes the certification by rule,** so the chain result, the certified commit and the CI ids are read from the owner sheet's CODE GREEN row, not from here.
- **The running application was never driven.** No environment file and no database credentials exist in this sandbox; every render is a component or fixture render (`WAVE159-UX-VISUAL-ACCEPTANCE.md`), and the twelve real screenshots are NOT RUN.
- **The live database reads are dated** (lane 159B on 2026-12-07, lane 159W on 2026-12-08) and read-only; a database changes, so read it again before applying any packet.
- **A guard that reads the real clock can be green by day and red at night.** One such check was found this wave, because the post-type-fix run happened after 9pm Eastern, and it was pinned. The other 1,100-odd steps were not swept under a shifted clock in this wave, as they were in Wave 157, so any other dependence on the hour shows up only when the chain or CI happens to run at that hour.
- **The m1388 read census does not see** foreign-key-name embeds (`listing:listing_id(*)`), `.from(<variable>)`, clients passed as parameters (hand verdicts), or callers outside the repository.
- **245 seat-gate findings are open** of 3,329 doors (shrink-only ledger); the census is a floor, not proof of reach on each door.
- **Counts that moved:** the NOT APPLIED ratchet rose from 7 to 36 (29 new owner packets, each named; it falls as the owner applies them); the orphan-export ratchet was re-based after five removals, each with a named survivor; the open-loop and coverage ledgers moved by line anchors after the last merges; the coverage ledger's partial rows fell from 1 to 0 and its working rows rose from 3,012 to 3,015; the writer-less read sweep's count of tables read fell from 757 to 756 (the prose specimen `t`, no longer counted), with tables written unchanged at 731 and writer-less reads 1 to 0 against a baseline of 0. Fewer findings anywhere here means a census accused fewer doors, not that the rest were proven safe.
