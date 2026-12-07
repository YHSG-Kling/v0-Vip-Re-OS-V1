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
| CODE GREEN | NOT MET | 2026-12-07 | — | integrator | pending: no Wave 159 commit is certified. The last certified commit, 250763069d73a6168cb02d70d3b57bfaa5e7a207, is the PRE-Wave-159 tree (its row in WAVE158-OWNER-ACTION-SHEET.md reads superseded). The integrator alone writes this row MET, in a sheet-only commit, after the full chain ends with its green exit line and CI finishes green, both halves and the build, on the exact pushed Wave 159 commit. |
| SECURITY READBACK GREEN | NOT MET | 2026-12-07 | live_read | lane 159B (postgres, read-only SELECTs) | read 2026-12-07 17:54–17:59 UTC on hrvaqgvukzxfskkcrwbt (LR45–LR54): the five private document buckets have 19 bucket-wide PERMISSIVE policies and 0 RESTRICTIVE; listing-media has 4 PERMISSIVE and 0 RESTRICTIVE; §R.6 not applied (all 10 fingerprints equal 2026-12-04); m1347 and m1348 not applied; 4 portal seed seats unlinked; 0 policies name an office; anon holds TRUNCATE on 809 of 813 public tables; the two-tenant live checks NOT RUN. Open: R-1 … R-8 of WAVE159-OWNER-SQL-PACKETS.md. |
| LEGAL/LICENSING READY | NOT MET | — | — | — | no counsel sign-off of any exact versioned document and no provider licence or contract recorded (steps 9 and 10) |
| PREVIEW LIVE VERIFIED | NOT MET | — | — | — | no deployment exists; the owner-approved manual E2E has not run (steps 13 and 14) |
| PUBLIC RELEASE AUTHORIZED | NOT MET | — | — | — | the owner has not said go; the other four states are NOT MET and blockers are open |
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

## Step 1 — the five private document buckets (readback R-1; OWNER-SQL §F, then §G, in the order of §N.1)

- **Category:** critical Storage/Media policies
- **Live today (2026-12-07 17:54 UTC, lane 159B, LR45):** `agent-documents`, `brokerage-forms`, `client-documents`,
  `offer-documents` and `transaction-documents` are private buckets with 0 objects, and 19 PERMISSIVE bucket-wide policies for
  `authenticated` name them; 0 are RESTRICTIVE. `documents` has 0 policies (service only). Register OI-01. **Put no customer
  material in these buckets before this step's After read.**
- **Who:** the owner, as `supabase_storage_admin` (Dashboard → Storage → Policies, or the SQL editor). `postgres` is refused.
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

- **Category:** critical Storage/Media policies
- **Live today (2026-12-07, lane 159B, LR45):** 4 PERMISSIVE listing-media policies (delete, update and upload for
  `authenticated`; read for `public`), all bucket-wide, and 0 RESTRICTIVE. Register OI-02.
- **Who:** the owner, as `supabase_storage_admin`.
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
- **Live today (2026-12-07, lane 159B, LR46 and LR51; NOT applied):** all 10 `trx_agent_*` / `trx_broker_*` fingerprints equal
  the 2026-12-04 reading; every `trx_agent_*` WITH CHECK is still `brokerage_id = current_user_brokerage_id()` only; 0 rows on
  the five tables. Register OI-03.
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
- R6 status: HELD — not applied on the live project (last read 2026-12-07 17:55 UTC by lane 159B, LR46: every fingerprint equals 2026-12-04); the coordinator arm needs the owner's ruling first (OC-5)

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
  m1346, so none of these packets has been run. Registers OI-04, OI-05, OI-23, OI-24, OI-25 and OI-26.
  `test:wave159-o` fails unless every such file has its status line below and the line's state matches the file's own first
  line. **Two files share the number m1347** (register EN-03); each has its own line naming its file.
- **Who:** the owner, or platform-owner execution with the owner's explicit approval recorded first, in the Supabase SQL editor
  of project `hrvaqgvukzxfskkcrwbt`. No lane, agent or integrator runs a packet.
- **Before:** for each file, the BEFORE in its sub-list below. If any value differs, STOP.
- **Do:** run the packet, then its AFTER read, and save both results. Replace the packet's first line with
  `-- OWNER APPROVED AND APPLIED <date> — <who> — <where the saved result is> — Wave 159` (WAVE159-OWNER-SQL-PACKETS.md, "How
  a packet becomes live"), and tell the integrator, who updates the status line below and regenerates the schema caches.
- **After:** Positive: per file below. Negative: per file below, each with two tenants (tenant A and tenant B) where the packet
  touches tenant data. The two-tenant checks in the lane guards are **SIMULATED**; nobody has run them with real sessions.
- **Rollback:** each file's own rollback block, cited below.
- **Risk and cost:** no spend. Until a packet runs, the code that needs it refuses or degrades in words, as each line says.
- **Unblocks:** the doors below. Running a packet is not a release state.

- m1347 status: NOT APPLIED — `m1347-an-opt-out-keeps-its-origin-and-is-never-erased.sql` (159B, Packet 1; readback R-5); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`; shares its number with the video-templates file below
  - What it does: the platform do-not-contact list keeps where each opt-out came from, immutably, and can never be deleted
    from or truncated. The m1346 foreign key is kept.
  - BEFORE: WAVE159-OWNER-SQL-PACKETS.md Packet 1 "Before" (LR50: the two origin columns and the two functions absent; 0 rows).
  - AFTER: Packet 1 "After". Positive: an opt-out recorded through tenant A keeps its origin after tenant A's brokerage row is
    removed. Negative: a delete or a truncate of the list is REFUSED, for tenant A's seat and tenant B's alike.
  - ROLLBACK: Packet 1 "Rollback".
- m1347 status: NOT APPLIED — `m1347-video-templates-tenant-library.sql` (159A4; register OI-23); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`; shares its number with the opt-out packet above and is to be renumbered m1351 before any run (EN-03)
  - What it does: a brokerage can own its video templates (`video_templates.brokerage_id`, empty = the platform's shared library).
  - BEFORE: the file's own header: the column is absent and every template is platform-wide.
  - AFTER: the file's own header. Positive: tenant A writes a template it alone reads. Negative: tenant B neither reads nor
    writes tenant A's template.
  - ROLLBACK: the file's own rollback (drop the column; the platform library is unchanged).
- m1348 status: NOT APPLIED — `m1348-three-more-deal-tables-take-a-row-only-onto-a-deal-the-writer-is-on.sql` (159B, Packet 2; readback R-4; register OI-04); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: the §R.6 fix on the three deal tables outside the WAVE156 packet (`closing_checklist_items`,
    `transaction_lenders`, `transaction_documents`), with the assigned-deal arm for a coordinator (OC-5).
  - BEFORE: Packet 2 "Before" (LR46 fingerprints; LR51: 0 / 1 / 0 rows).
  - AFTER: Packet 2 "After". Positive: an agent on the deal writes a row on it. Negative: tenant B's seat, and a coordinator not
    assigned to the deal, are REFUSED on tenant A's deal.
  - ROLLBACK: Packet 2 "Rollback".
- m1349 status: NOT APPLIED — `m1349-every-owner-of-record-holds-a-recorded-tenant-leadership-grant.sql` (159A0, OC-1; register OI-24); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: every owner of record holds a recorded tenant leadership grant (a validated backfill).
  - BEFORE: the file's own BEFORE (expected effect today: 0 rows).
  - AFTER: the file's READBACK. Positive: an owner of record of tenant A reads every office of tenant A. Negative: a seat that
    merely claims the owner type with no owner-of-record evidence gets no grant, and nobody gains reach into tenant B.
  - ROLLBACK: the file's own ROLLBACK (removes only the grant rows this packet wrote, by their evidence markers).
- m1350 status: NOT APPLIED — `m1350-a-human-isa-is-assigned-a-contact-by-name.sql` (159A0, OC-5; register OI-25); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: a human ISA is assigned a Contact by name, in the same tenant only.
  - BEFORE: the column is absent; a human ISA is refused in words.
  - AFTER: Positive: an ISA of tenant A assigned to a tenant A Contact reads it. Negative: assigning a tenant B Contact to a
    tenant A ISA is REFUSED by the same-tenant trigger, and an unassigned ISA reads nothing.
  - ROLLBACK: the file's own ROLLBACK.
- m1361 status: NOT APPLIED — `m1361-contact-type-is-one-of-four.sql` (159T, OC-14 and OC-15; register OI-26); first line `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`
  - What it does: the contact type is one of Buyer, Seller, Buyer and Seller, Lifetime Customer; every other value becomes a
    persona with the original kept; the AI ISA defaults ON for new settings rows.
  - BEFORE: the file's BEFORE (the live database accepts eight contact types, read 2026-12-07 by lane 159T).
  - AFTER: the file's AFTER. Positive: tenant A's Contact typed `buyer` saves. Negative: a Contact typed `investor` is REFUSED
    by the CHECK in tenant A and tenant B alike, and its earlier value reads back as a persona.
  - ROLLBACK: the file's ROLLBACK (restores the earlier CHECK and the kept values).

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
  office, (b) whether to run a `REVOKE TRUNCATE` sweep from `anon` and `authenticated`, (c) whether to pin the helper's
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

## The Wave 159 release gates (GATES.md G159-R1 … R5) — where each is decided

| Gate | Release state | Steps | State today |
|---|---|---|---|
| G159-R1 | CODE GREEN | the integrator's certification (table above) | NOT MET — no Wave 159 commit certified |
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
| PropertyRadar (Wave 159, 159H) | partner and embedding rights (unverified); the field names, read from a sample; the SaaS display, storage and AI terms in writing | WAVE159-PROVIDER-PILOT.md §6 | blank — PENDING OWNER / COMMERCIAL APPROVAL (Solo 19 a month for 10,000 exports, published, read 2026-12-04) | owner | NOT MET — not integrated |
| RealEstateAPI (Wave 159, 159H) | the terms for SaaS display and AI processing; a reviewed integration change | WAVE159-PROVIDER-PILOT.md §6 | blank — PENDING OWNER / COMMERCIAL APPROVAL (pay-as-you-go /bin/bash.10 a property, published, read 2026-12-04) | owner | NOT MET — not integrated |
| County recorder feeds (Wave 159, 159H) | the bulk price and whether each county index carries the loan amount (Okaloosa, Santa Rosa, Escambia, Walton publish no bulk price) | WAVE159-PROVIDER-PILOT.md §10 | blank — unpriced | owner | NOT MET |
| Simli (Wave 159, 159M) | the key, the plan and the custom-avatar face slots; the turn-relay key; the simli-client upgrade | — | blank — PENDING OWNER / COMMERCIAL APPROVAL (Free /bin/bash, Hobby 0, Pro 9, Scale 49 a month, published, read 2026-12-04) | owner | NOT MET |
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
| Reddit handle → a real identity through PeopleDataLabs (OI-12) | 159G | no identity is attached from a handle (the 159G follow-up's safe default); Reddit stays as a research source (OC-25) | keep: a person signal needs the person's own words; the precise question is in the 159G report | a guessed identity attached to the wrong person |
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
