# Wave 159 — final report

**Status: FILLED by lane 159O2 (PASS 2) on 2026-12-07, with FOUR PLACEHOLDERS that only the integrator or lane N can fill (named in section 3, 6 and 8).** The owner's work order is `WAVE159-OWNER-ACTION-SHEET.md`; the gate ledger is `WAVE159-ACCEPTANCE-GATE-LEDGER.md` (lane 159N, not on file at this date). This report says what was done and what was not. It certifies nothing: no release state below is written as reached, and every Wave 159 database packet is NOT APPLIED. Evidence words: PASS—CODE, PASS—RENDERED, OWNER-HELD, NOT RUN, NOT PROVEN.

## 1. What Wave 159 set out to do

The owner's correction wave, on top of the certified Wave 158 tree, in nine strands (from the lane reports and `WAVE159-OWNER-RULING-MATRIX.md`):

1. **Reach and security.** One staff-seat floor, office-aware reach for deals, money, people and listings, the confirmed twelve defects, and two hostile review passes with a seat-gate census of every `"use server"` export and session-reading route.
2. **Live security readback and owner SQL.** Read-only readback of the database (lane 159B), the owner SQL packets, and 30 numbered Wave 159 packets written for the owner to apply.
3. **One closing-cost figure** across the net sheet, CMA, PDF and calculators (159C), and a provider and mortgage-amount pilot with a blank owner cap (159H).
4. **Seller and buyer experience:** a them-first consultation, the design studio, the contact portal by kernel persona, the shell and seven journeys (159D, S, K1, K3).
5. **Contacts and leads:** a Lead is not a Contact, auto-enrich once, a recruit becomes an agent, capture forms and unsubscribe links (159T, I, E1, E2).
6. **Media:** the real video pipeline and the receipts for provider billing (159V, M).
7. **Marketing:** one Content and Channel Command Center, lawful community and local-market intelligence (159K2, G).
8. **Legal drafts held for counsel**, and the plain-English copy audit (159L).
9. **The owner's documents:** this report, the sheet, the register, the matrices (159O and 159O2).

## 2. Branch and lineage (PR, backup branch, merged lanes)

- **Working branch:** `claude/compassionate-faraday-q540f9`, draft PR #52 stacked on PR #49 (from the wave directive). The directive's recorded PR head was `55dac3d38a8fc812e658b2a98ee5646020ea1a64`; its Wave 158 CODE GREEN row certifies the earlier product commit `250763069d73a6168cb02d70d3b57bfaa5e7a207`, which is the base of every diff in `WAVE159-SOURCE-MAP.md`. That certified commit is the PRE-Wave-159 tree.
- **Backup:** `wip/wave157-UNVERIFIED-crash-backup` is non-production crash recovery and is NOT certified (directive). Lane worktrees are separate branches merged by the integrator.
- **This lane:** worktree branch `worktree-agent-a2f158675261ed413`, started from the integration branch at `401a30dc2` ("one owner rule for every content_topic_sources cron"). Lane 159O2 commits there and does not push.
- **Merged lanes:** `WAVE159-SOURCE-MAP.md` section 7 lists every lane with its merge commits and file counts, derived from `git`. Nine files were deleted, each with its survivor named (section 6 of that map).
- **Not re-checked by this lane:** the branch's current GitHub state and CI. The integrator re-checks lineage and CI at the moment of the push.

## 3. What was run on the certified commit

**No Wave 159 commit is certified.** The placeholders below stay blank until the integrator runs the chain on the exact commit to be pushed.

| Item | Value |
|---|---|
| Certified Wave 159 commit | PLACEHOLDER — the integrator writes it in a sheet-only commit |
| Full chain `npm run guard` | `GUARD_EXIT=` PLACEHOLDER — grepped from the log by the integrator; nothing in this lane ran the whole chain |
| Whole-project type-check (two programs) | PLACEHOLDER — not run by lane 159O2 |
| CI run ids (guards halves, build) | PLACEHOLDER — none exist for a Wave 159 commit at this date |

What lane 159O2 itself ran, one at a time (a docs-and-scripts lane): `test:wave159-o`, `test:wave158-n`, `test:wave157-l`, `test:release-blockers`, `scripts/operations-docs-guard.ts`, `test:legal-packets`, and `test:seat-gate-census` (27 passed, 0 failed). The last lines are in the lane's own report and are not repeated here as a result of the chain. The lane guards each repair lane ran are in that lane's report, run at its own base, not at the certified commit.

## 4. Per-lane changes and the accountable manager

One row per lane. The accountable manager for each owner ruling is the one `WAVE159-OWNER-RULING-MATRIX.md` and `WAVE159-SOURCE-MAP.md` sections 2 to 5 name (a lane may touch several managers, so this table names the strand and the ruling matrix names the manager).

| Lane | What it did | Where the manager and guards are read |
|---|---|---|
| 159A0, A0b | shared reach primitives (the agents.id gate, list scope, office-aware deal desk); the confirmed twelve and the secrets findings | ruling matrix OC-2 to OC-6; reconciliation section 2 |
| 159A1 to A4 | money, deal, people, staff and admin doors on the reach rule | ruling matrix OC-1 to OC-5; reconciliation lane ledger |
| 159B, B2 | live readback, reconciliation, owner SQL packets, RLS adjudication | owner sheet steps 1 to 6; `WAVE159-LIVE-SECURITY-READBACK.md` |
| 159C | one estimated closing cost | ruling matrix OC-14 to OC-20 |
| 159D, S | them-first consultation, seven-piece box kit, design studio | OC-27, OC-29, OC-30 |
| 159E1, E2 | capture forms, cookie and QR identity, unsubscribe links | OC-21 to OC-26 |
| 159F1 to F6 | repair of the review's findings; the staff-seat floor on 272 doors | reconciliation sections 3 and 4 |
| 159G, H | community and local-market intelligence; provider and mortgage pilot | `WAVE159-PROVIDER-MATRIX.md` |
| 159I, T | recruit is an agent; Lead is not a Contact; auto-enrich once | OC-14 to OC-20 |
| 159J | domain graph, the ruling matrix, driven negative controls | `WAVE159-OWNER-RULING-MATRIX.md` |
| 159K1 to K3 | shell and journeys, Command Center, contact portal | OC-8, OC-28 |
| 159L | legal drafts held for counsel, plain-English audit | `LEGAL-REVIEW-PACKET.md` |
| 159M, V | provider billing and receipts; the real video pipeline | OC-9, OC-31 |
| 159P | import-budget headroom; nine duplicate files merged and deleted | source map section 6 |
| 159R, R2-A to R2-E, R3 | independent hostile review, two passes, and the seat-gate census | reconciliation sections 3 and 4 |
| 159X1 to X5 | collisions, leftovers of F1 to F5, the embed census | exception ledger |
| 159O, O2 | the owner sheet, register, legal packet and these documents | `WAVE159-OWNER-ACTION-SHEET.md` |

## 5. The 60 owner-correction canaries and the original 75 cases

The canaries are the owner's correction tests; each lane reports the ones it drove in an "OWNER CANARIES" section of its own report. Lane 159O2 did not re-drive any canary.

- **Canaries named by some lane.** A text search of those sections finds numbers 1 to 13, 16, 20 to 22, 29, 36 to 48, 51 to 58 and 60, 40 of the 60. The search is a heuristic (it matches "canary N" and "CN" in text), so it can miss a canary a lane named another way. The numbers it did not find are 14, 15, 17 to 19, 23 to 28, 30 to 35, 49, 50 and 59; for those NO lane evidence is cited here, so they are NOT PROVEN by this report, not failed.
- **Canary 60** (every consequential action leaves evidence) is PASS—CODE (lane 159J), but the ledger it reads was empty at the lane's read on 2026-12-07, so there is no live proof of it.
- **Original 75 cases.** The wave's case list is not copied into any lane report in a form this lane could tabulate; per-case results are NOT PROVEN by this report. The ruling matrix (31 rulings, OC-1 to OC-31) is the nearest complete table and each row names its positive and negative guard.
- **Two-tenant checks with real sessions:** NOT RUN (register OI-10); every two-tenant proof in the wave is simulated in a lane guard.

## 6. The five release states

Read from `WAVE159-OWNER-ACTION-SHEET.md` (the one source is `lib/platform/go-live-readiness.ts` `RELEASE_STATES`; the guard `test:wave159-o` judges the table). This report quotes it and does not write any row.

| State | Status | What stands behind it |
|---|---|---|
| CODE GREEN | NOT MET | no Wave 159 commit is certified; the integrator alone writes the row, in a sheet-only commit, after the full chain ends with its green exit line and CI is green on the exact pushed commit |
| SECURITY READBACK GREEN | NOT MET | read 2026-12-07 17:54 to 17:59 UTC on the live project (lane 159B, read-only SELECTs, LR45 to LR54): the five private document buckets have 19 bucket-wide PERMISSIVE policies and 0 RESTRICTIVE; listing-media has 4 PERMISSIVE and 0 RESTRICTIVE; §R.6 not applied (all 10 fingerprints equal 2026-12-04); m1347 and m1348 not applied; 4 portal seed seats unlinked; 0 policies name an office; anon holds TRUNCATE on 809 of 813 public tables; the two-tenant live checks NOT RUN. Open items R-1 to R-8 of `WAVE159-OWNER-SQL-PACKETS.md`. |
| LEGAL/LICENSING READY | NOT MET | no counsel sign-off of any exact versioned document and no provider licence or contract recorded (owner steps 9 and 10); the legal documents are drafts, OWNER-HELD |
| PREVIEW LIVE VERIFIED | NOT MET | no deployment exists and the owner-approved manual end-to-end has not run (steps 13 and 14); the running-app gate for lane 159N has no report on file |
| PUBLIC RELEASE AUTHORIZED | NOT MET | the owner has not said go, the other four states are NOT MET, and blockers are open |

A complete green branch may still be NOT READY for public subscribers. The 30 Wave 159 packets (all NOT APPLIED) are in owner step 6, in a safe apply order with each packet's dependencies, its before and after, and its rollback.

## 7. What is still the owner's

Everything on the sheet, by step, and nothing is done for the owner. The register `WAVE159-OWNER-ITEMS.md` holds 109 OPEN rows (counted by lane 159O2 at this refresh), ranked with the OI-SEC items first, and every OPEN row is on the sheet at the step that settles it (the table "Where each open register item is handled"). In short:

- apply the database packets in the order of owner step 6 (and the earlier security steps 1 to 5);
- counsel's review of the legal documents, and the consent and wire-fraud wording;
- provider licences, contracts and dollar caps (`WAVE159-PROVIDER-MATRIX.md` section 6), with no paid call before they exist;
- the product decisions held in code (for example OI-12: identity matches are stored unverified and outreach is held);
- the manual end-to-end and the release call.

## 8. Token and credit summary

PLACEHOLDER — the integrator fills this from the session usage. Lane 159O2 has no verified token or credit figure and writes none. Provider spend in this wave is zero by design: no paid call was made by any lane at this date.

## 9. Blind spots

- **Nothing here was run on the certified commit,** because there is none. Lane guards ran at each lane's own base; the integration branch moved afterwards (lanes F1 to F6, X1 to X4, review fixes).
- **The live database was not read by this lane.** The readback is lane 159B's, dated 2026-12-07, and a database changes; read it again before applying a packet.
- **The acceptance-gate ledger (lane N) is not on file.** The running application was never driven in any lane; every render is a component or fixture render (`WAVE159-UX-VISUAL-ACCEPTANCE.md`).
- **245 seat-gate findings are open** of 3,329 doors (shrink-only ledger); the census is a floor, not proof of reach on each door.
- **The canary and case tabulation is partial** (section 5).
- **Counts that moved:** the seat-gate findings fell from 548 to 254 (245 open and 9 adjudicated), the denominator rose from 3,327 to 3,329 doors, and the register grew with the repair lanes' questions. Fewer findings here means the census accused fewer doors after the staff-seat floor, not that the rest were proven safe.
