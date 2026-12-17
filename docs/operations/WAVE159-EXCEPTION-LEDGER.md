# Wave 159 — exception ledger

**Status: FILLED by lane 159O2 (PASS 2) on 2026-12-07** from the repair lanes' ledgers (`159F1` to `159F5`, `159X2`, `159X3`, `159A*`), the lane reports, and `WAVE159-OWNER-ITEMS.md`. An exception is something the wave did NOT do, or did only in part. A lane that reports after this date adds a row; the integrator may resume lane 159O2 once to refresh it. Evidence words: PASS—CODE, OWNER-HELD, PARTIAL, NOT RUN, NOT PROVEN. Nothing here says a database packet has run: every Wave 159 packet is NOT APPLIED.

## 1. How an exception is recorded

Every row names four things, in this order, so the owner can read it without the lane report:
1. **What was not done** (or only partly), in plain English, with the file and line where a person can see the gap.
2. **Why** it was not done: it needs the owner, counsel or a provider contract; it needs a database packet; it was found too late for its lane; or it is real engineering that a later lane takes.
3. **The safe behaviour meanwhile**: what the product does today (refuses in words, holds, reads narrower), taken from the lane report, never from a hope.
4. **Who decides**: the owner (a register row `OI-…` in `WAVE159-OWNER-ITEMS.md`), counsel, or the integrator (an engineering row `EN-…`).

A row is an exception, not an excuse: if the safe behaviour is "none", the row says so and the exposure is in the register ranked first (the OI-SEC rows). An exception closed during the wave moves to section 4 and keeps its row.

## 2. Engineering exceptions

Each is work an agent or the integrator can do without the owner. The register carries the ENGINEERING ones as `EN-…`.

| Exception | What was not done | Why | Safe behaviour meanwhile | Who decides |
|---|---|---|---|---|
| R2A-06 (159F2) | `decideDealDesk` in `lib/transactions/role-guard.ts` line 119 still admits the compliance officer through the stage tier | the act is a review act by the owner's rulings; narrowing it would block the compliance officer's reviews (guard `test:deal-desk` pins it) | the compliance officer is admitted on the review basis; money gates are separate | owner ruling OI-Q-1 and OI-F2-3 |
| R2E-12 (159F2) | `getTours` and `getAIShowingInsights` (`app/actions/ai-showing-management.ts` line 50) read for a caller-chosen agent id | left open by lane 159F2 | tenant-scoped; no cross-tenant read | integrator, next lane |
| R2E-13 (159F2) | `aiSendShowingConfirmation` (line 717) and `sendOpenHouseInvites` (`app/actions/open-house.ts` line 742) record "sent" with no dispatch | left open by lane 159F2 | the record says sent although nothing left; no outbound is sent by this wave | integrator, next lane |
| R2E-14 (159F2) | `setContactFatigueWeights` (`app/actions/buyer-fatigue.ts` line 311) uses the tenant-admin roster on a tenant setting | owner question OI-F2-2 | only the seats that may commit the brokerage's money | owner |
| R2E-10b (159F3) | `shareNetSheetToPortal` (`app/actions/cma-presentation/net-sheet-calculator.ts` line 468): the figures shown on the portal still come from the caller; there is no server-side recompute | not done in lane 159F3 | the portal shows the caller's figures labelled as an estimate | integrator (EN-05) |
| R2C-11 (159F4) | sign-up re-pinning an existing login that has no tenant | open at lane 159F4; the live count of such users was 0 | none needed while the count is 0 | integrator (EN-07) |
| R2C-13 (159F4) | self-reported quiz score and watch percentage can reach certification | open at lane 159F4 | certification is not automatic | integrator (EN-07) |
| R2C-12b (159F4) | carrier proof that a workspace owns a phone number; the 10/11-digit stored spelling (`app/actions/isa-phone-numbers.ts` line 196) | the one-spelling and one-workspace rules are done (159X3); ownership proof needs a paid carrier lookup | a number another workspace holds is refused before any carrier call | owner (OI-X3-1) |
| R2C-14b (159F4, X3) | other secret compares; about 20 actions accept the cron secret as an argument (`lib/cron-auth.ts` line 49 is the survivor to adopt) | a follow-up lane: move them behind internal routes | compares are constant-time; the argument form stays until the move | integrator (EN-09, OI-X3-3 text in the register) |
| R2C-08b, R2C-07b (159F4) | existing embeds already fronting another agent's twin, and existing single-sign-on rows with no domain proof | a data question for the owner; no live count read | new rows are refused without the proof; old rows are treated as unverified | owner (OI-F4-2, OI-F4-3) |
| R2D-06 (159F5) | launch of old staged TV-ad drafts that already carry ZIP codes is not gated; the live count was not taken | owner question OI-F5-2 | housing ads never target by ZIP; the launch path refuses at the new gate | owner |
| R2D-P2e (159F5) | fetch-time DNS-rebinding protection for `lib/content-intel/local-intel.ts` line 841 | open at lane 159F5 | fetches go through the allow-list | integrator |
| X2-06b (159X2) | `aiSendShowingConfirmation` embeds `users(first_name…)` but `showings.agent_id` references agents, so the embed has no foreign-key path (a possible PGRST error or an empty agent name) | found late in lane 159X2 | an empty agent name | integrator |
| X2-12b (159X2) | the document-to-deal branch of `preflightSubjectReach` still admits on read capability regardless of the act | found late in lane 159X2 | admitted by capability | integrator |
| R-09 (review) | `lib/kernel/resolve-user-office.ts` line 197: a non-multi-location tenant makes a roster seat tenant-wide by seat type alone | no lane report names a change | m1373 closes the self-escalation route | integrator |
| R2A-01 to R2E-08 ids not named in any repair ledger | R2B-02, R2C-10, R2C-18, R2E-04, R2E-06 and R2E-08 are findings of review pass 2 that no F or X ledger names | not proven either way here | read `WAVE159-SECURITY-REACH-RECONCILIATION.md` section 3 | integrator (NOT PROVEN, not known open) |
| Seat-gate census | 245 OPEN findings of 3,329 doors in `scripts/seat-gate-census-ledger.json`, each with a suggested lane | per-door reach work; the census is shrink-only | the staff-seat floor keeps client and vendor logins out of 272 more doors | integrator (OI-F6-1) |
| EN-01 (159A4) | MX-4 waits for the assigned-coordinator rule; the revoked-staff-grant negative test is NOT RUN | held in code | held | integrator |
| EN-02 (159T) | 159T could not type-check its changes (out of memory at 3 GB); social DM stubs (Twitter, Meta, LinkedIn) are not wired to enrichment | the whole-project type-check is the integrator's | the integrator's type-check covers it | integrator |
| EN-10 (159I) | 19 files in other lanes still print a retired product name | an engineering sweep before release (listed in `159I.md`) | text only | integrator |
| EN-11 (159A2, A3) | a compliance officer correcting a contact record, or moving a deal stage as a correction, is not built (no compliance act names it) | routed to lane A0 | not available | integrator |
| Two-tenant checks | the two-tenant live negative checks with real sessions have NOT been run | need real sessions | every two-tenant proof in this wave is simulated in a lane guard | owner (OI-10) |

## 3. Owner-held exceptions (cross-referenced to `WAVE159-OWNER-ITEMS.md`)

The register holds 109 OPEN rows, 11 ENGINEERING, 5 INFORMATION and 6 answered or resolved at this refresh (counts read from the file by lane 159O2). Every OPEN row is on `WAVE159-OWNER-ACTION-SHEET.md` at the step that settles it (the table "Where each open register item is handled"). The exceptions below are the ones the lanes marked OWNER-HELD:

| Exception | Register row | Safe behaviour meanwhile |
|---|---|---|
| every Wave 159 database packet (30 files) | OI-SEC-1 to OI-SEC-24 and the packet rows | NOT APPLIED; the code refuses in words or reads narrower where it needs one |
| submit an offer to compliance: whose act is it (R2A-06, `submit-to-compliance.ts` line 165) | OI-F2-3 | the agent on the deal and its overseers send; the compliance officer reviews |
| calendar sync delegation (R2E-11, `lib/kernel/calendar-sync.ts` line 112) | OI-F2-1 | a person syncs only their own |
| the database half of the campaign policy (R2D-02) | OI-SEC-12 (m1385) | app doors refuse |
| governing-terms confirm, assigning a lender, stage moves (X2-05b) | OI-Q-1 | the compliance officer is still admitted; the owner rules which |
| a human ISA assigned a contact by name (`contacts.isa_user_id`) | OI-25 (m1350) | a human ISA is refused in words |
| legal documents, consent words, the wire-fraud warning | OI-19, OI-28, OI-L-1, OI-L-2 | OWNER-HELD; nothing is shown as approved |
| provider licences, contracts and dollar caps | OI-18, OI-20, OI-30 | no paid call is made |
| every live-state release row | `WAVE159-OWNER-ACTION-SHEET.md` release table | NOT MET |

## 4. Exceptions closed during the wave

| Exception | How it closed | Evidence |
|---|---|---|
| EN-03: two files shared the number m1347 | the video-templates packet is m1351; every Wave 159 packet has its own number (the integrator's allocation) | PASS—CODE (`test:wave159-o` B8 reads the directory) |
| the sheet named the wrong tree for CODE GREEN | the Wave 158 row reads NOT MET and superseded; the Wave 159 row reads NOT MET until the integrator certifies | PASS—CODE (`test:wave159-o`, `test:wave158-n`) |
| OI-C-2: should the mail preview show a dollar return | the owner answered in the chat that raised it: no dollar return, words only | recorded in the register as answered |
| nine duplicate files | each merged onto its survivor first and deleted with a tombstone (`WAVE159-SOURCE-MAP.md` section 6) | PASS—CODE |
| review findings R-03, R-04, R-06, R-07, R-10, R-11, R-12 | closed in code by lanes 159E1, 159T, 159A3 and 159A0b (`WAVE159-SECURITY-REACH-RECONCILIATION.md` section 3) | PASS—CODE (lane guards; not re-run by lane 159O2) |
| 272 session-only doors | swapped onto the one staff-seat floor by lane 159F6 | PASS—CODE (`test:wave159-f6`; `test:seat-gate-census` re-run by lane 159O2: 27 passed, 0 failed) |
