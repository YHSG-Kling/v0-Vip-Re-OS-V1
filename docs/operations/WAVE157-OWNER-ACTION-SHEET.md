# Wave 157 — the owner's ordered action sheet (2026-12-01)

> **Superseded on 2026-12-03 by `WAVE158-OWNER-ACTION-SHEET.md`, the owner's CURRENT work order (wave 158, lane 158N).** This file
> stays as the dated wave-157 record; every row still open below is carried forward there. The release rules read the Wave 158 sheet.

**For:** the owner (privileged SQL, Vercel, GitHub Actions, counsel, provider accounts). **Drafted by:** wave 157, lane 157L;
completed by the integrator from the other lanes' reports. **Nothing on this sheet has been run by a lane. The integrator
ran exactly one thing: the six migrations of step 5, each read before and after.** It supersedes `WAVE156-OWNER-ACTION-SHEET.md` as the CURRENT list; that file stays
as the dated wave-156 record (its "Live today" reads are of 2026-11-25).

Every "Live today" fact below is the Wave 157 integrator's live read-back of **2026-11-30 22:00:17 UTC** (database clock),
read-only SELECTs on project `hrvaqgvukzxfskkcrwbt` (scratch note `live-readback-2026-11-30.md`), unless it says otherwise.
A lane can read; it cannot verify a deployment, a Vercel variable, a counsel sign-off or a provider contract — those say
"not verifiable from a lane — owner step". GitHub facts were read on 2026-11-30 with read-only `gh api` GETs.

Required order (wave 157, lane 157L, for the directive's final-report item 6 — one dated owner-action list in actual
release-critical order): "critical Storage/Media policies; §R.6 if not applied; seed accounts; this wave's migrations;
encryption; counsel; provider licenses/contracts; environment/build/render hosting; owner-approved manual E2E; first preview
and actual smoked customer journeys; public release decision."

`test:release-blockers` §H and `test:wave157-l` read this file: the release-state table, the `- R6 status:` and
`- MANUAL-E2E status:` lines, and every step's fields (Category, Live today, Who, Before, Do, After, Rollback, Unblocks), in
the order above. Executable SQL stays ONCE in `docs/operations/OWNER-SQL.md` and the packets it names; this sheet cites them
by section and pastes none of it.

## The five release states (one source: `lib/platform/go-live-readiness.ts` `RELEASE_STATES`)

Distinct; no state implies another. Wave 157 tightened three rules (lane 157L):

- **CODE GREEN certifies ONE EXACT COMMIT.** Its evidence must name the commit (`head <sha>`), the chain's own exit line AND
  a CI run id, and the verdict refuses it unless that commit IS the tree being judged (only this sheet and the ledger may
  have changed since). An older SHA's green is never the latest green. (`scripts/release-rules.ts` `codeShaFreshness`,
  `ciCertifiesSha`, `latestGreenClaim`.)
- **SECURITY READBACK GREEN, LEGAL/LICENSING READY and PUBLIC RELEASE AUTHORIZED refuse a STATIC artifact** — evidence that
  cites a `.sql` / migration file, a test or guard run, a fixture or a dry run is never a live read
  (`STATIC_EVIDENCE_MARKERS`). Every live state also refuses simulated, stubbed, mocked, local, scratch, canary, dry-run,
  fixture, fake, synthetic and emulated evidence (`NOT_LIVE_MARKERS`).
- **PREVIEW LIVE VERIFIED (and so PUBLIC RELEASE AUTHORIZED) is blocked by MANUAL-E2E** until the owner-approved manual run
  is recorded below from its real run id.

<!-- release-states:start -->
| State | Status | Date | Origin | Reader | Evidence |
|---|---|---|---|---|---|
| CODE GREEN | NOT MET | 2026-12-03 | ci | integrator | superseded (wave 158, lane 158N): this sheet is the dated wave-157 record and its row certifies nothing. The last certified commit is 37d3bb83fa51b38f10f205ab1b6fd227a3343fd5 (guards run 46647984982 and build run 46647985033), which is the PRE-Wave-158 tree; Wave 158 code has landed on top of it. The row that counts is the CODE GREEN row of WAVE158-OWNER-ACTION-SHEET.md, written MET only after the chain prints its green exit line on the Wave 158 commit and CI finishes green on that same commit. |
| SECURITY READBACK GREEN | NOT MET | 2026-11-30 | live_read | Wave 157 integrator | read 2026-11-30 22:00:17 UTC on hrvaqgvukzxfskkcrwbt: five private buckets open, listing-media 0 RESTRICTIVE, §R.6 not applied, 4 seed seats unlinked — unchanged since 2026-11-25 |
| LEGAL/LICENSING READY | NOT MET | — | — | — | no counsel sign-off and no provider license or contract recorded |
| PREVIEW LIVE VERIFIED | NOT MET | — | — | — | no deployment exists; the owner-approved manual E2E has not run |
| PUBLIC RELEASE AUTHORIZED | NOT MET | — | — | — | the owner has not said go; blockers are open |
<!-- release-states:end -->

The board at `/dashboard/superadmin/connectors` (Go-live readiness) answers configuration only and names these five states.
Nothing in the product or these documents may announce the OS as releasable while a blocker is open.

## Step 1 — the five private document buckets (OWNER-SQL §F, then §G, then §J)

- **Category:** critical Storage/Media policies
- **Live today (2026-11-30):** `storage_bucket_policy_readiness()`: agent-documents `open` (3 unscoped), brokerage-forms
  `open` (4), client-documents `open` (4), offer-documents `open` (4), transaction-documents `open` (4); documents
  `service_only`. 39 policies on `storage.objects`, 0 RESTRICTIVE. `storage.objects` holds 0 rows — nothing stored yet, the
  only reason nothing has leaked. Unchanged since 2026-11-25.
- **Who:** the owner, Supabase Dashboard → Storage → Policies (route B; route A as `postgres` was refused in wave 155).
- **Before:** OWNER-SQL §G "Before — every line must hold" and §N.1's read (expect the five `open` above, `documents`
  `service_only`, 0 objects).
- **Do:** OWNER-SQL §F route B, then §G route B.
- **After:** OWNER-SQL §G "Verify afterwards" (agent / brokerage-forms / client / transaction = `owner_scoped`; documents,
  offer-documents = `service_only`; every array empty), then §J steps 1–3 (0 bucket-wide, 11 owner policies).
- **Rollback:** OWNER-SQL §G "Rollback" and §Q.2 — they re-open the exposure; use them only to undo a broken apply, and say so.
- **Unblocks:** obligation O1; part of SECURITY READBACK GREEN. The integrator then stamps m855 / m875 APPLIED LIVE from the After read.

## Step 2 — listing-media RESTRICTIVE folder policies (OWNER-SQL §M.1, read-back §N.1c)

- **Category:** critical Storage/Media policies
- **Live today (2026-11-30):** 4 PERMISSIVE listing-media policies (public read; agents upload / update / delete), 0 RESTRICTIVE.
- **Who:** the owner, SQL editor as `supabase_storage_admin` (or Dashboard → Storage → Policies).
- **Before:** OWNER-SQL §N.1c's read (expect 4 PERMISSIVE, 0 RESTRICTIVE).
- **Do:** OWNER-SQL §M.1 as one transaction (not §L L3 — superseded, too wide).
- **After:** §N.1c lists the 3 `listing-media tenant listing folder *` RESTRICTIVE rows beside the 4 permissive ones; write
  §M.1's status line `- Status: RESOLVED <date> — N.1c shows the 3 RESTRICTIVE rows` (integrator edits OWNER-SQL).
- **Rollback:** OWNER-SQL §M.1's rollback (drop the three RESTRICTIVE policies; the four permissive ones were never touched).
- **Unblocks:** obligation O1-LM; part of SECURITY READBACK GREEN.

## Step 3 — §R.6, the five deal tables' INSERT-side policies (if not applied)

- **Category:** §R.6 if not applied
- **Live today (2026-11-30, NOT applied):** 10 policies on the five tables; none of the 10 WITH CHECK clauses names the deal
  (`brokerage_id = current_user_brokerage_id()` only); 0 rows in all five tables. Last recorded migration 20261125182138 —
  nothing applied since wave 156, so nothing supersedes §R.6.
- **Who:** the owner, Supabase SQL editor (`postgres`, the table owner).
- **Before:** packet `docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md` §6 step 2 (expect the 10 rows; save the output
  — it is the rollback text; if it differs, STOP).
- **Do:** the packet's §3 `begin; … commit;` block verbatim (OWNER-SQL §R.6; fingerprint held by `test:deal-desk` §F).
- **After:** packet §6 step 4 (10 rows, every `trx_agent_*` names the deal, every `trx_broker_*` roster is the desk tier), then
  the step-5 two-tenant script, which ends in ROLLBACK: the five "expect REFUSED" lines must read REFUSED.
- **Rollback:** packet §7, narrowest first (R-1, R-2; R-3 is a full revert, only on a recorded owner decision).
- **Unblocks:** obligation R6; part of SECURITY READBACK GREEN.
- **Status line** (read by `scripts/release-rules.ts` `r6AppliedLive`; it lifts R6 only when it reads `APPLIED LIVE <date> —`
  with the project id, the After read's `10 rows` and the two-tenant `REFUSED` lines; a local or simulated measurement never
  lifts it):
- R6 status: HELD — not applied on the live project (read 2026-11-30 22:00 UTC); the PostgreSQL 16.15 measurement in the packet is evidence for the design, not for production

## Step 4 — the four portal seed identities (OWNER-SQL §I)

- **Category:** seed accounts
- **Live today (2026-11-30):** 4 `users` typed `contact` with no linked Contact (the same four ids as the §I inventory).
- **Who:** the owner (data decision), SQL editor. Route A LINK is recommended; route B ARCHIVE leaves the census at 4 by design.
- **Before:** OWNER-SQL §I "Verify afterwards" census query (expect 4) and §K Q8 (`ok_pairs = 4`).
- **Do:** OWNER-SQL §I Remediation A (returns exactly 4 rows or raises). Route B: §I Remediation B, then ban the four auth users.
- **After:** the census reads **0** (route A); write §I's status line `- Status: RESOLVED <date> — census 0`.
- **Rollback:** §I Rollback A (restores exactly what A linked) or B (`status = 'active'`). Neither deletes anything.
- **Unblocks:** obligation O2; part of SECURITY READBACK GREEN.

## Step 5 — this wave's migrations (applied by the integrator on 2026-11-30 and 2026-12-01 and read back; the owner re-reads)

- **Category:** this wave's migrations
- **Live today (read 2026-11-30, database clock UTC, project `hrvaqgvukzxfskkcrwbt`):** the six Wave 157 migrations below are
  **APPLIED** — applied by the integrator through the Supabase MCP and read back by the integrator in the same session. 811
  public tables (808 before the wave). Last recorded migration before the wave: 20261125182138.
- **Who:** applied by the integrator; re-read by the owner. All six are ADDITIVE, narrowing or (m1190) the removal of one
  leftover NOT NULL on an empty table; none touches `storage.*` or
  a table the integrator's role does not own. `m1180` changes an existing policy on an existing table, which the lane first
  listed as owner SQL; the integrator applied it after reading the live policy (same user types as before, narrowed only;
  the table held 0 rows; precedent: m781, a change to this same policy applied by the integrator on 2026-10-19). **The
  owner should confirm that reading or run its rollback.**
- **Before:** (read 22:45:39 and 22:49) none of `sponsor_conversion_offers`, `commission_settlement_payments`, `agent_voice_consents`
  existed; `commission_distributions` had 26 columns, 0 rows and no `team_line_role`; `privacy_acceptances` had 11 columns and
  0 rows; the `platform_contract_templates` CHECK admitted `subscription_agreement` only; `bba_tenant_write` admitted
  broker / broker_admin / admin / team_lead / agent tenant-wide and `buyer_broker_agreements` held 0 rows.
- **Do:** nothing remains to apply. The owner re-reads the six results below on the live project and confirms or rolls
  back `m1180` and `m1190`. What was applied, in this order, each file verbatim from `supabase/migrations/`:
  - `m1115-sponsor-conversion-offers.sql` — recorded as 20261130224609 — the table `sponsor_conversion_offers` (D13
    sponsored-seat conversion offers);
  - `m1120-commission-settlement-payments-attested-payer-to-payee-ledger.sql` — 20261130224643 — the table
    `commission_settlement_payments` (D15 attested payer-to-payee commission ledger) and `commission_distributions.team_line_role`;
  - `m1125-a-cloned-voice-is-used-only-under-a-recorded-revocable-consent.sql` — 20261130224658 — the table
    `agent_voice_consents` (a cloned voice is used only under a recorded, revocable consent);
  - `m1180-one-agent-cannot-write-another-agents-buyer-agreement.sql` — 20261130225031 — the policy `bba_tenant_write` on
    `buyer_broker_agreements` (D10);
  - `m1185-privacy-notice-evidence-shown-acknowledged-consented-revoked.sql` — 20261130225359 — the evidence columns on
    `privacy_acceptances` (shown / acknowledged / consented / revoked) and the `platform_contract_templates` vocabulary admitting
    `privacy_notice`;
  - `m1190-an-idx-interaction-row-is-keyed-by-a-lead-or-a-contact-so-lead-id-is-optional.sql` — 20261201004132 —
    `lead_idx_property_interactions.lead_id` may be empty. Found at integration by reading the live table: the column was
    required while the table's own rule (`lead_idx_property_interactions_one_entity`) says a row carries a lead OR a contact,
    so the external-activity door's contact-keyed row would have been refused every time. Before (2026-12-01 00:40:58): 0
    rows, `lead_id` required. After (00:41:37): 0 rows, `lead_id` optional, the one-entity rule unchanged, 5 constraints, 1
    policy. **The owner should confirm this reading or run its rollback** (valid while no contact-keyed row exists).
- **After:** (read back 22:47:12, 22:50:40, 22:54:10) the three new tables are present with row security on (21 / 25 / 12
  columns, 0 rows each); `sponsor_conversion_offers_select` admits the platform admin or the subject user and has no payer
  clause; `commission_settlement_payments` has a tenant SELECT policy, a service-role policy and its append-only trigger;
  `agent_voice_consents` has a tenant read policy; `bba_tenant_write` USING = WITH CHECK = tenant AND (broker / broker_admin /
  admin OR (team_lead / agent AND (own agreement OR an agent on the team it leads))); `privacy_acceptances` has 15 columns
  with its two CHECKs and its one-revocation-per-consent index; the template CHECK admits `subscription_agreement` and
  `privacy_notice`. The schema caches (`schema-snapshot.ts`, `schema-fk-map.ts`, `live-tables.ts`) and the CHECK vocabulary
  cache were regenerated from one live read taken after the last migration: 822 live relations, 2,208 FK edges, 499
  vocabulary tables.
- **Rollback:** each file's own rollback block (the four table / column files are additive: the rollback drops what the file
  added, and only while the new table / column holds no row a person depends on; `m1180`'s rollback restores the earlier
  policy text).
- **Unblocks:** the doors that write and read the new tables: sponsored-seat conversion (m1115), commission settlement
  records (m1120), voice-clone use (m1125), the buyer-agreement write rule (m1180), the privacy-notice acceptance writer
  (m1185), the external-activity evidence row (m1190). Applying a migration is not a release state: SECURITY READBACK GREEN is judged by Steps 1–4.

## Step 6 — `SECRETS_ENCRYPTION_KEY`

- **Category:** encryption
- **Live today:** not re-read this wave (2026-11-25: the four secret stores held 0 rows, 0 sealed, 0 legacy plaintext). Whether
  the variable is set in Vercel is not verifiable from a lane — owner step.
- **Who:** the owner only. Generate with `openssl rand -hex 32`; never paste it into chat, a ticket or the repository.
- **Before:** WAVE156-OWNER-ACTION-SHEET step 5's counts-only Before query (counts, never values).
- **Do:** Vercel → Settings → Environment Variables: `SECRETS_ENCRYPTION_KEY`, Sensitive, Production and Preview. Keep one offline copy.
- **After:** on the preview (step 11) a lead-magnet share link opens with no session (302) and one changed character gives 404;
  write the wave-155 packet's `- SEK status: RESOLVED <date> — dpl_<id> share link 302, tampered 404`.
- **Rollback:** never delete the key once anything is sealed; rotate through `SECRETS_ENCRYPTION_KEY_PREVIOUS`.
- **Unblocks:** obligation SEK; storing any provider credential; part of PREVIEW LIVE VERIFIED.

## Step 7 — counsel: agreements, privacy notice, consent texts, identity pilot, sponsored-seat conversion, commission disbursement, Fraud Network rules

- **Category:** counsel
- **Live today (2026-11-25, not re-read):** `platform_tos_acceptances` 0 rows, `tos_version = '2026-07-01'`; m1066's
  `content_sha256` columns present; the drafts under `docs/legal/` and `LEGAL-REVIEW-PACKET.md` are unreviewed. Counsel
  sign-off is not verifiable from a lane — owner step. Everything below stays **NOT MET** until counsel approves it in writing.
- **Who:** the owner with counsel. No lane edits or publishes legal text.
- **Before:** the wave-155 packet's `- LEGAL status:` line reads HELD / OPEN.
- **Do:** counsel reviews and signs off, each item with its own reference. Each line is **NOT MET** and names who acts:
  - the Platform Subscription and Services Agreement and its five schedules (carried from wave 156 step 6) — owner + counsel;
  - **the privacy notice text and the consent statements** (D07; the m1185 evidence columns record which version was
    shown / acknowledged / consented / revoked) — counsel writes, the owner publishes; and the owner's DECISION whether the
    outbound gates should read `privacy_acceptances` before a send — owner;
  - **consent texts** — servicing vs promotional authority (D11) — counsel;
  - **the voice-consent wording**, version `voice-consent-2026-11-30.pending` (m1125: a cloned voice is used only under a
    recorded, revocable consent) — counsel approves the words; the owner replaces the `.pending` version — NOT MET;
  - **the Global Privacy Control policy** (honoring the browser's opt-out signal) — counsel + owner;
  - **any visitor-identification supplier agreement** (D19, `WAVE156-VISITOR-IDENTITY-DECISION.md`) — none exists; only
    first-party, observed identity is used. Leadpipe is **REFERENCE ONLY — NEVER INTEGRATED** — counsel + owner, before any
    supplier is even evaluated;
  - **the sponsored-seat conversion consent wording and tier prices** (D13: 30 days, affirmative agreement before any
    charge; m1115) — counsel (wording) + owner (prices) — NOT MET;
  - **the team-agreement field that records who pays commissions** (D15: direct vs brokerage → team → agent, per executed
    agreements; m1120) — counsel (what the field must capture) + owner;
  - **tax / 1099 responsibility** for each commission topology (who issues the 1099 when a team pays its own agents) —
    counsel / the owner's accountant;
  - **RESPA and gift legal limits** for the closing-gift policy (D30) — counsel;
  - **the "seven full days" reading** for the pre-listing presell window: the code reads it as *the appointment's local day
    is at least eight days after the confirmation's local day* — counsel confirms or corrects that reading;
  - **the embedded PDF font's licence and its production packaging** (the book / presentation PDF producer) — owner
    (licence) + counsel if the licence restricts embedding;
  - book / presell material, the Fraud Network posting rules (`docs/legal/PACKET-7-FRAUD-COMMUNITY-POSTING-RULES.md`) and
    the TCPA representation-consent memo (`docs/legal/TCPA-REPRESENTATION-CONSENT-COUNSEL-MEMO-DRAFT.md`) — counsel.
- **After:** the wave-155 packet's `- LEGAL status: RESOLVED <date> — counsel sign-off <reference>, versions published`; the
  published version is what `platform_settings.tos_version` reads.
- **Rollback:** restore the previous text and version; never activate live billing on an unreviewed text.
- **Unblocks:** LEGAL; half of LEGAL/LICENSING READY.

## Step 8 — provider licenses, contracts and spend ceilings

- **Category:** provider licenses/contracts
- **Live today:** `platform_settings.provider_request_caps` NULL on 2026-11-25 (not re-read); no provider license or contract
  recorded anywhere. Which keys are set in Vercel is not verifiable from a lane — owner step. Every item below is **PENDING
  OWNER / COMMERCIAL APPROVAL**; no lane incurs a billable call.
- **Who:** the owner. A paid smoke call happens only with your explicit approval, one lawful query per provider.
- **Before:** the wave-155 packet's `- LICENSES status:` line reads HELD / OPEN.
- **Do:** record, per provider, the contract or plan and the ceiling — see the provider and contract table below. Each row
  is **NOT MET** until the owner records the contract; no lane has incurred or may incur a billable call for it.
  IDX photo rights, real Remotion render hosting, USPS / direct mail, Meta Pages authorizations and settlement vendors are
  carried from `WAVE156-PROVIDER-DECISION-PACKET.md`.
- **After:** the console shows your ceilings; the wave-155 packet's `- LICENSES status: RESOLVED <date> — license <providers> recorded, ceilings set`.
- **Rollback:** clear the ceiling on the console (back to the code default); unset a key and its door refuses with its reason.
- **Unblocks:** LICENSES; the other half of LEGAL/LICENSING READY.

## Step 9 — environment, build machine and render hosting

- **Category:** environment/build/render hosting
- **Live today:** no deployment; `ACTIVATION-CHECKLIST.md` §6.7 rows M1 (build machine RAM) and M2 (custom domain) NOT
  OBSERVED. Vercel project settings are not verifiable from a lane — owner step.
- **Who:** the owner (Vercel login; machine pricing is yours).
- **Before:** `test:release-blockers` prints O3 and O4 RELEASE-BLOCKING with their open parts named.
- **Do:** WAVE156-OWNER-ACTION-SHEET step 8 unchanged (Node 22.x; `vercel.json` build and install; a machine above the compile
  heap plus 5120 MB off-heap; the custom domain outside Deployment Protection; `ENVIRONMENT-INVENTORY.md` names); render
  hosting per `WAVE156-RENDER-AND-QUEUE.md`. No infrastructure is bought without your approval (D29).
- **After:** ACTIVATION-CHECKLIST §6.7 rows M1 and M2 written OBSERVED with a date; O3 / O4 print discharged.
- **Rollback:** a preview is never live; revert a setting in Vercel.
- **Unblocks:** O3, O4; the build half of PREVIEW LIVE VERIFIED.

## Step 10 — the owner-approved MANUAL E2E (W157-31)

- **Category:** owner-approved manual E2E
- **Live today (GitHub, read 2026-11-30 with `gh api` GETs):** `e2e.yml` has 134 runs; **exactly one** is a
  `workflow_dispatch` — run 29818531549 of 2026-07-21 on `claude/serene-hawking-FXAN0` at f18bce18, which ran ONLY the old
  `e2e-flows` job (5 min 32 s): it predates the flows → half → half → verdict workflow. No run is queued, in progress or
  waiting; no e2e run exists on `claude/compassionate-faraday-q540f9` or `claude/settings-consolidation-ui-0cd7lo`. The
  nightly `schedule` runs fire on `main` at f18bce18 (latest: run 46499521069, 2026-11-30 19:50–19:55 UTC, success) — `main`'s
  workflow file still has only the `e2e-flows` job, and its log shows `SUPABASE_URL:` empty and every live layer printing
  "Skipped — SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set". **The approved manual E2E has NOT RUN, and no nightly run has
  exercised a live layer.**
- **Who:** the owner (or someone the owner authorizes) in GitHub → Actions. A lane may not dispatch, re-run or cancel a workflow.
- **Before:** (1) the merged Wave 157 head is pushed and its per-push `guards` and `build` runs are green on THAT SHA
  (`ciCertifiesSha`); (2) Settings → Secrets and variables → Actions holds `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` (repository secrets — never per-push CI, which carries none); (3) owner Steps 1–4 are done or
  you accept that the live flows run against the unremediated policies; (4) no other e2e run is in progress.
- **Do:** Actions → `e2e` → Run workflow → branch `claude/compassionate-faraday-q540f9` (the PR head) → `ui_smoke_base_url`
  empty unless a preview exists → Run. Exactly one dispatch. Equivalent REST call, for whoever holds the token:
  `POST /repos/YHSG-Kling/v0-Vip-Re-OS-V1/actions/workflows/e2e.yml/dispatches` with `{"ref":"claude/compassionate-faraday-q540f9"}`.
- **After:** read `GET …/actions/workflows/e2e.yml/runs?event=workflow_dispatch&per_page=1` and that run's `/jobs`; the run
  passes only when `e2e-flows`, `guard-chain-half (first)`, `guard-chain-half (second)` and `guard-chain` are all `success`,
  its `head_sha` is the pushed head, the first half started after the flows finished and the second half after the first
  (`manualE2EVerdict` — the two credentialed halves share ONE live database and must never overlap). Record durations of the
  flows job and both halves, then rewrite the status line below as
  `- MANUAL-E2E status: PASSED <date> — run <id> workflow_dispatch head <sha>; flows <m> min, first half <m> min, second half <m> min, verdict success; halves did not overlap`.
  A failed or overlapping run is recorded as FAILED with its run id and the first red step.
- **Rollback:** nothing to undo in GitHub; each live step seeds and cleans its own rows. If a step leaves residue, the run's
  log names it; remove only those rows, with a before / after count.
- **Unblocks:** obligation MANUAL-E2E; part of PREVIEW LIVE VERIFIED.
- **Status line** (read by `scripts/release-rules.ts` `manualE2ERecorded`; only a dated PASSED line with the real run id,
  `workflow_dispatch`, the head and the no-overlap fact lifts it; NOT RUN, PENDING or a `schedule` run never does):
- MANUAL-E2E status: NOT RUN — read 2026-11-30 from GitHub: no workflow_dispatch run of the current e2e.yml (flows → half → half → verdict) exists; the only dispatch, run 29818531549 (2026-07-21, f18bce18), ran the old single-job workflow

## Step 11 — first preview and the smoked customer journeys

- **Category:** first preview and actual smoked customer journeys
- **Live today:** no deployment; ACTIVATION-CHECKLIST ledger rows R4–R8 NOT OBSERVED.
- **Who:** the owner, signed in, on a preview deployed from the commit CODE GREEN certifies.
- **Before:** ledger rows R4–R8 NOT OBSERVED; this sheet's PREVIEW LIVE VERIFIED row NOT MET.
- **Do:** WAVE156-OWNER-ACTION-SHEET step 9 unchanged (health, admin health, one browser sign-in, one cron tick, the storage
  JWT tests, one linked seed sign-in, the share link 302 / tampered 404, the `WAVE155-DEMO-SCRIPT.md` journeys), plus the
  four tenant shapes in real seats: a solo agent with an assistant seat, a team sponsoring its members, a brokerage admin,
  and a multi-location brokerage with a delegated office — each confirming an agent sees Contacts and no Leads, and a team
  lead sees no other team's Contacts. Stop at the first failure and record it. A Chromium run against stubbed server actions
  does not count.
- **After:** ledger R4–R8 OBSERVED with `dpl_` / run ids; the wave-155 packet's `- LIVE-PROBES status: RESOLVED <date> — dpl_<id> …`;
  the PREVIEW LIVE VERIFIED row written MET with origin `deployment`.
- **Rollback:** Vercel → Deployments → previous READY → Instant Rollback; stay preview-only before the first promotion.
- **Unblocks:** LIVE-PROBES and PREVIEW LIVE VERIFIED.

## Step 12 — the public release decision

- **Category:** public release decision
- **Live today:** NOT MET — every state above is NOT MET; PR #49 / #52 are not merged and nothing is deployed.
- **Who:** the owner only.
- **Before:** `test:release-blockers` prints 0 owner obligations open and the four other states MET.
- **Do:** write the PUBLIC RELEASE AUTHORIZED row MET, origin `owner`, in your own words.
- **After:** `test:release-blockers` §H reads all five states MET.
- **Rollback:** write the row NOT MET; Vercel Instant Rollback for any promotion.
- **Unblocks:** the claim that the OS is released — nothing before this step may make it.

---

## Provider and contract table (wave 157 — step 8's rows; every row NOT MET until the owner records it)

"Configured" (a key is set) is never "connected" and never "licensed": the tenant panels say Connected only for a connection
the provider confirmed, and an Included lane whose platform check failed says it isn't working (lane 157L). Nothing below
authorizes a charge.

| Provider / item | What must be recorded | Who acts | Status |
|---|---|---|---|
| D-ID | the plan terms — whether the plan includes integrated ElevenLabs voices — and the D-ID invoices that show ElevenLabs-through-D-ID speech | owner (commercial) | NOT MET |
| ElevenLabs (direct) | whether an external ElevenLabs key is used at all; one speech generation is metered once, never under both D-ID and ElevenLabs | owner | NOT MET |
| Closing-gift provider (D30 `budgeted_provider`) | a gift provider contract; per-gift budget and overall cap; and the owner's answer whether the platform plan-tier vendor ceiling must be asked before a TENANT-PAID gift | owner (commercial) + counsel (RESPA / gift limits, step 7) | NOT MET |
| BatchData and PeopleData | record a contract in `PROVIDER_ACTIVATION`, or close their `survivorDoors` (D04: no dormant failover) | owner | NOT MET |
| RentCast | the spend allowed past the plan-included requests (D27: "up to 100 successful calls" is a planning ceiling, not permission to spend); set on `/dashboard/superadmin/connector-healing` (receipted `platform.provider_caps.set`) | owner | NOT MET |
| Datafiniti | the quote and billing terms (no assumed billing) | owner | NOT MET |
| Versium | reseller rights and billing terms (no assumed billing) | owner | NOT MET |
| Visitor-identification supplier | none contracted; first-party observed identity only (D19) | owner + counsel (step 7) | NOT MET |
| Leadpipe | **REFERENCE ONLY — NEVER INTEGRATED.** Supplied only as evidence that the technology category exists; no code, key, pixel, call or contract | — | not a provider |
| Embedded PDF font | the licence and its production packaging for the book / presentation PDF producer | owner | NOT MET |

## Also — owner SQL that does not block release (carried from wave 156; not re-read this wave unless dated)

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

- **Who:** the owner, SQL editor. Not before counsel signs the posting rules (step 7). **Before / Do / After / Rollback:** §S.4.

### Also H — a team lead's Contacts read at the database (OWNER-SQL §L4)

- **Who:** the owner (decision), then SQL editor. **Live today:** not re-read this wave. Wave 157 (lane 157L) narrowed the
  APPLICATION gate (`lib/auth/contact-access.ts`: a team lead acts only on the Contacts of the teams they lead); the
  database read policy §L4 describes is still the owner's. **Before / Do / After / Rollback:** OWNER-SQL §L4.
