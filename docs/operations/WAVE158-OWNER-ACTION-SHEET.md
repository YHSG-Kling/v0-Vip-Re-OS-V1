# Wave 158 — the owner's work order (2026-12-03)

**For:** the owner (privileged SQL, Vercel, GitHub Actions, counsel, provider accounts, spend). **Drafted by:** wave 158, lane
158N, from the repository at commit b05ec1aef and the Wave 158 lane reports. **No lane ran anything on this sheet. Lane 158N made
no live read and no write.** This sheet supersedes `WAVE157-OWNER-ACTION-SHEET.md` as the CURRENT list. The Wave 157 file stays
as the dated wave-157 record, and every row still open there is carried forward below.

**Where each "Live today" fact comes from.** Each one names its date and who read it. Most were read by the Wave 157 integrator
on **2026-11-30 22:00:17 UTC** (read-only SELECTs on project `hrvaqgvukzxfskkcrwbt`). Wave 158 has not read them again. A fact
that only the database can answer, and that nobody has read since, says **"needs a live read by the owner/integrator"**. A lane
cannot check a deployment, a Vercel variable, a counsel sign-off or a provider contract; those say "owner step".

Required order (wave 158, lane 158N; the Wave 157 order with the two Wave 158 additions in place): "critical Storage/Media
policies; §R.6 if not applied; seed accounts; previous wave's migrations; this wave's migrations; encryption; counsel; provider
licenses/contracts; owner product decisions; environment/build/render hosting; owner-approved manual E2E; first preview and
actual smoked customer journeys; public release decision."

`test:release-blockers` §H, `test:wave158-n` and the release rules (`scripts/release-rules.ts` `OWNER_ACTION_SHEET`) read this
file: the release-state table, the `- R6 status:`, `- MANUAL-E2E status:` and `- m<NNNN> status:` lines, and every step's
fields in the order above. Executable SQL stays ONCE in `docs/operations/OWNER-SQL.md` and the packets it names. This sheet
cites them by section and pastes none of it.

## The five release states (one source: `lib/platform/go-live-readiness.ts` `RELEASE_STATES`)

The five states are separate. No state implies another, a green CI sets none of the live ones, and the owner alone authorizes
public release.

<!-- release-states:start -->
| State | Status | Date | Origin | Reader | Evidence |
|---|---|---|---|---|---|
| CODE GREEN | NOT MET | 2026-12-03 | ci | integrator | pending: the Wave 158 lanes are still landing, so no Wave 158 commit is certified. The integrator writes this row MET in a sheet-only commit, after the full chain prints its green exit line and CI's guards and build runs finish green on that same commit. |
| SECURITY READBACK GREEN | NOT MET | 2026-11-30 | live_read | Wave 157 integrator | read 2026-11-30 22:00:17 UTC on hrvaqgvukzxfskkcrwbt: five private buckets open, listing-media 0 RESTRICTIVE, §R.6 not applied, 4 seed seats unlinked. Not re-read in Wave 158 (needs a live read by the owner/integrator). |
| LEGAL/LICENSING READY | NOT MET | — | — | — | no counsel sign-off and no provider license or contract recorded |
| PREVIEW LIVE VERIFIED | NOT MET | — | — | — | no deployment exists; the owner-approved manual E2E has not run |
| PUBLIC RELEASE AUTHORIZED | NOT MET | — | — | — | the owner has not said go; every other state is NOT MET and blockers are open |
<!-- release-states:end -->

### How CODE GREEN is written MET, and what may change after it

- **The row that counts is this sheet's.** The Wave 157 and Wave 156 rows read NOT MET and say they are superseded. The rule
  refuses a superseded row that reads MET (`supersededRowHonest`).
- **The exact form the row must take** (`releaseStateVerdict`, `codeGreenSha`):
  `| CODE GREEN | MET | <YYYY-MM-DD> | ci | integrator | head <full 40-character sha>: guards run <id> green, both halves; build run <id> green; chain log final line GUARD_EXIT=0 |`
  Write `head <sha>` FIRST in the evidence. The first `head` / `at` / `sha` / `commit` followed by a hex string is the
  commit the row certifies. Use `ci` (or `local_chain`) as the origin, an ISO date, and a run id of nine or more digits. Do
  not leave the token `GUARD_EXIT=0` out.
- **The files that may change AFTER the certified commit without making the row stale** (`CODE_GREEN_EXEMPT`):
  `docs/operations/ACTIVATION-CHECKLIST.md`, `docs/operations/WAVE158-OWNER-ACTION-SHEET.md`,
  `docs/operations/WAVE157-OWNER-ACTION-SHEET.md` and `docs/operations/WAVE156-OWNER-ACTION-SHEET.md`. Any other change
  makes the row certify an OLDER tree, and it reads NOT MET. That includes the final report, an OWNER-SQL status line or a
  migration header, so commit those BEFORE the commit you certify.
- **A shallow checkout refuses.** When a checkout does not hold the certified commit, the rule cannot compare it with the
  tree. The row then reads NOT MET (unknown means refused), even though the sheet says MET. CI's chain halves check out full
  history for this reason (CLAUDE.md §8).

## Step 1 — the five private document buckets (OWNER-SQL §F, then §G, then §J)

- **Category:** critical Storage/Media policies
- **Live today (2026-11-30, Wave 157 integrator; not re-read — needs a live read by the owner/integrator):**
  `storage_bucket_policy_readiness()`: agent-documents `open` (3 unscoped), brokerage-forms `open` (4), client-documents
  `open` (4), offer-documents `open` (4), transaction-documents `open` (4); documents `service_only`. 39 policies on
  `storage.objects`, 0 RESTRICTIVE. `storage.objects` held 0 rows, so nothing had been stored, which is the only reason nothing
  has leaked. **Directive item 1: put no customer material in these buckets before this step's After read.**
- **Who:** the owner, in Supabase Dashboard → Storage → Policies (route B). Route A, as `postgres`, was refused in wave 155.
- **Before:** OWNER-SQL §G "Before — every line must hold" and §N.1's read. Expect the five `open` buckets above,
  `documents` `service_only` and 0 objects. If the read differs, STOP and record what you saw.
- **Do:** OWNER-SQL §F route B, then §G route B.
- **After:** OWNER-SQL §G "Verify afterwards", then §J steps 1–3. Positive: agent / brokerage-forms / client / transaction
  read `owner_scoped`, documents and offer-documents read `service_only`, and §J shows 0 bucket-wide and 11 owner policies.
  Negative, with two tenants: §J's JWT tests show that a tenant A seat lists tenant A's object and is REFUSED tenant B's
  object, and an anonymous request is REFUSED both.
- **Rollback:** OWNER-SQL §G "Rollback" and §Q.2. They re-open the exposure, so use them only to undo a broken apply, and
  write down that you did.
- **Risk and cost:** no spend. Risk: a wrong policy locks staff out of their own documents. The Before read and the
  per-bucket rollback limit that.
- **Unblocks:** obligation O1; part of SECURITY READBACK GREEN. The integrator then stamps m855 / m875 APPLIED LIVE from the After read.

## Step 2 — listing-media RESTRICTIVE folder policies (OWNER-SQL §M.1, read-back §N.1c)

- **Category:** critical Storage/Media policies
- **Live today (2026-11-30, Wave 157 integrator; not re-read — needs a live read by the owner/integrator):** 4 PERMISSIVE
  listing-media policies (public read; agents upload / update / delete) and 0 RESTRICTIVE.
- **Who:** the owner, in the SQL editor as `supabase_storage_admin` (or Dashboard → Storage → Policies).
- **Before:** OWNER-SQL §N.1c's read. Expect 4 PERMISSIVE and 0 RESTRICTIVE.
- **Do:** OWNER-SQL §M.1 as one transaction. Do not use §L L3, which is superseded and too wide.
- **After:** Positive: §N.1c lists the 3 `listing-media tenant listing folder *` RESTRICTIVE rows beside the 4 permissive ones.
  Negative, with two tenants: a tenant A agent's upload into a tenant B listing folder is REFUSED, while the same agent's
  upload into a tenant A listing folder succeeds. The integrator then writes §M.1's status line
  `- Status: RESOLVED <date> — N.1c shows the 3 RESTRICTIVE rows`.
- **Rollback:** OWNER-SQL §M.1's rollback drops the three RESTRICTIVE policies. The four permissive ones are never touched.
- **Risk and cost:** no spend. Risk: a folder-naming mismatch refuses legitimate uploads. The negative/positive pair shows it
  at once.
- **Unblocks:** obligation O1-LM; part of SECURITY READBACK GREEN.

## Step 3 — §R.6, the five deal tables' INSERT-side policies (if not applied)

- **Category:** §R.6 if not applied
- **Live today (2026-11-30, Wave 157 integrator, NOT applied; not re-read — needs a live read by the owner/integrator):** 10
  policies on the five tables. None of the 10 WITH CHECK clauses names the deal; they check
  `brokerage_id = current_user_brokerage_id()` only. All five tables held 0 rows.
- **Who:** the owner, in the Supabase SQL editor (`postgres`, the table owner).
- **Before:** packet `docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md` §6 step 2. Expect the 10 rows, and save the
  output, which is the rollback text. If it differs, STOP.
- **Do:** run the packet's §3 `begin; … commit;` block verbatim (OWNER-SQL §R.6; its fingerprint is held by `test:deal-desk` §F).
- **After:** packet §6 step 4: 10 rows, every `trx_agent_*` names the deal, and every `trx_broker_*` roster is the desk tier.
  Positive: an agent on the deal inserts a participant row. Negative, with two tenants: the step-5 two-tenant script ends in
  ROLLBACK, and its five "expect REFUSED" lines read REFUSED, including tenant B's broker inserting on tenant A's deal.
- **Rollback:** packet §7, narrowest first (R-1, R-2). R-3 is a full revert, used only on a recorded owner decision.
- **Risk and cost:** no spend. Risk: a seat that should insert is refused. R-1 / R-2 undo one table at a time.
- **Unblocks:** obligation R6; part of SECURITY READBACK GREEN.
- **Status line** (read by `scripts/release-rules.ts` `r6AppliedLive`). It lifts R6 only when it reads `APPLIED LIVE <date> —`
  with the project id, the After read's `10 rows` and the two-tenant `REFUSED` lines. A local or simulated measurement never
  lifts it.
- R6 status: HELD — not applied on the live project (last read 2026-11-30 22:00 UTC by the Wave 157 integrator); the PostgreSQL 16.15 measurement in the packet is evidence for the design, not for production

## Step 4 — the four portal seed identities (OWNER-SQL §I)

- **Category:** seed accounts
- **Live today (2026-11-30, Wave 157 integrator; not re-read — needs a live read by the owner/integrator):** 4 `users` typed
  `contact` with no linked Contact (the same four ids as the §I inventory).
- **Who:** the owner (a data decision), in the SQL editor. Route A, LINK, is recommended. Route B, ARCHIVE, leaves the census at 4 by design.
- **Before:** OWNER-SQL §I "Verify afterwards" census query (expect 4) and §K Q8 (`ok_pairs = 4`).
- **Do:** OWNER-SQL §I Remediation A, which returns exactly 4 rows or raises. For route B: §I Remediation B, then ban the
  four auth users.
- **After:** Positive: the census reads **0** (route A), and each linked seed signs in to its own portal Contact. Negative,
  with two tenants: a seed linked in tenant A cannot open tenant B's portal Contact. The integrator writes §I's status line
  `- Status: RESOLVED <date> — census 0`.
- **Rollback:** §I Rollback A restores exactly what A linked; Rollback B sets `status = 'active'`. Neither deletes anything.
- **Risk and cost:** no spend. Risk: linking a seed to the wrong Contact gives that seat the wrong portal. Remediation A's
  four-row check refuses any other count.
- **Unblocks:** obligation O2; part of SECURITY READBACK GREEN.

## Step 5 — the Wave 157 migrations: accept m1180 and m1190, re-read all six

- **Category:** previous wave's migrations
- **Live today:** the six Wave 157 migrations (m1115, m1120, m1125, m1180, m1185, m1190) were applied by the Wave 157
  integrator through the Supabase MCP on 2026-11-30 and 2026-12-01, and read back by that integrator in the same session.
  Each file's own first line records this (`APPLIED LIVE 2026-11-30` / `2026-12-01`). **The owner has not accepted m1180 (an
  existing policy changed) or m1190 (a NOT NULL removed).** Wave 158 has not read them again (needs a live read by the
  owner/integrator).
- **Who:** the owner, in the SQL editor (read-only for the re-read). The decision to accept or roll back is the owner's.
- **Before:** `WAVE157-OWNER-ACTION-SHEET.md` Step 5 "Before" and "After" give the recorded read-backs. Keep them beside you.
- **Do:** re-read each of the six on the live project. That means the three tables `sponsor_conversion_offers`,
  `commission_settlement_payments` and `agent_voice_consents` (row security on), `commission_distributions.team_line_role`,
  the `privacy_acceptances` evidence columns, the template CHECK, `bba_tenant_write` and
  `lead_idx_property_interactions.lead_id`. Then write one line per migration on this sheet: accepted, or rolled back with the
  file's own rollback block.
- **After:** Positive: the six readings match the Wave 157 sheet's After. Negative, with two tenants: for m1180, a tenant A
  agent's write to another agent's buyer agreement is REFUSED and tenant B's broker cannot write tenant A's agreement at all.
  For m1190, a contact-keyed row is accepted and a row naming neither a lead nor a contact is REFUSED by the one-entity rule.
- **Rollback:** each file's own rollback block. m1180's restores the earlier policy text. m1190's is valid only while no
  contact-keyed row exists.
- **Risk and cost:** no spend. Rolling back m1180 re-opens one agent writing another agent's agreement. Rolling back m1190
  makes the external-activity door's contact-keyed row fail again.
- **Unblocks:** directive item 5. Applying or accepting a migration is not a release state.

## Step 6 — this wave's migrations (written, NOT applied)

- **Category:** this wave's migrations
- **Live today:** this list comes from **reading the directory** `supabase/migrations/` (files `m12NN` / `m13NN`) at commit
  b05ec1aef on 2026-12-03. **It says nothing about the database.** Each file's first line says `WRITTEN, NOT APPLIED`.
  Whether any of them exists on the live project needs a live read by the owner/integrator. Batch 2 lanes (158H m1271–m1280,
  158I m1281–m1290, 158J m1291–m1300, 158K m1301–m1310, 158L m1311–m1320, 158M m1321–m1335, 158N m1336–m1345, none used) and
  158D (m1231–m1240) may add files. `test:wave158-n` fails until every `m12NN` / `m13NN` file has its status line here, and
  the line's state matches the file's own first line.
- **Who:** the integrator applies an additive migration only after the owner says additive migrations may be applied. The
  owner re-reads each one. None of the three below needs the owner's privileged role.
- **Before:** for each file, the BEFORE read in its sub-list below.
- **Do:** apply each file verbatim from `supabase/migrations/`, one at a time and in number order. Flip the file's first line
  to `APPLIED LIVE <date> via …` with the read-back, update its status line below in the same commit, and regenerate the
  schema caches (`schema-snapshot.ts`, `live-tables.ts`, `schema-fk-map.ts`) and the CHECK vocabulary cache (CLAUDE.md §3).
- **After:** Positive: per file below. Negative: per file below, each with two tenants (tenant A and tenant B).
- **Rollback:** each file's own rollback line. All three are destructive: they drop what the file added and the evidence
  written under it.
- **Risk and cost:** no spend. Until a file is applied, its doors refuse in words and nothing pretends the table exists. That
  is honest, but those features do not work yet.
- **Unblocks:** the doors below. A migration that exists as a file has not been applied (CLAUDE.md §3).

- m1201 status: WRITTEN, NOT APPLIED — directory read 2026-12-03; the file's first line says so; no live read
  - `m1201-deal-mobility-cases.sql` (158A) adds the table `deal_mobility_cases`: one case per departing agent's open deal,
    with two brokerages' attestations, the client's authorization and the lineage. It is additive (one table, CHECKs,
    indexes, row security, one trigger).
  - BEFORE: `deal_mobility_cases` does not exist (needs a live read by the owner/integrator).
  - AFTER: Positive: the table exists with row security on, and the former brokerage (tenant A) and the new brokerage
    (tenant B) both read the case. Negative: a third tenant reads no row, a second open case for the same source deal is
    REFUSED by the database, and an executed case's lineage cannot be changed.
  - ROLLBACK: drop the table (owner SQL, destructive: the attestation evidence and the lineage are lost).
  - Until applied: the deal-move door refuses in words (42P01). No deal moves.
- m1241 status: WRITTEN, NOT APPLIED — directory read 2026-12-03; the file's first line says so; no live read
  - `m1241-one-seller-intake-per-seller-asked-at-booking-every-answer-with-provenance.sql` (158E) adds the table
    `seller_intakes`: one intake per seller per tenant, asked at booking, with provenance for every answer.
  - BEFORE: `seller_intakes` does not exist (needs a live read by the owner/integrator).
  - AFTER: Positive: tenant A staff read tenant A's intake, and a seller's bearer link records answers. Negative: tenant B
    staff read no tenant A intake, a second OPEN intake for the same seller is REFUSED (partial unique index), and a stale
    seller token is refused.
  - ROLLBACK: drop the table (owner SQL, destructive: the answers are seller-provided facts).
  - Until applied: every booking still lands, and the intake writer says the intake cannot be recorded yet.
- m1261 status: WRITTEN, NOT APPLIED — directory read 2026-12-03; the file's first line says so; no live read
  - `m1261-a-cloned-voice-consent-names-its-provider-challenge-uses-and-expiry.sql` (158G) adds nullable columns and shape
    CHECKs on `agent_voice_consents`: voice owner, allowed uses, expiry, provider challenge, provider verification and
    revocation reach.
  - BEFORE: `agent_voice_consents` has the m1125 columns only (needs a live read by the owner/integrator).
  - AFTER: Positive: the new columns exist, and a tenant A consent recorded with a provider answer reads back with its uses.
    Negative: tenant B reads no tenant A consent row, and a row claiming a provider-verified kind without the provider's
    answer is REFUSED by the CHECK.
  - ROLLBACK: drop the constraints and columns (owner SQL, destructive: provider evidence and grants recorded under it are lost).
  - **Until applied, every existing clone reads as a held Instant clone, and the labelled neutral voice speaks.** No cloned
    voice is used.

## Step 7 — `SECRETS_ENCRYPTION_KEY`

- **Category:** encryption
- **Live today:** not re-read since 2026-11-25, when the four secret stores held 0 rows, 0 sealed and 0 legacy plaintext
  (needs a live read by the owner/integrator). Whether the variable is set in Vercel cannot be checked from a lane; owner step.
- **Who:** the owner only. Generate it with `openssl rand -hex 32`. Never paste it into chat, a ticket or the repository.
- **Before:** WAVE156-OWNER-ACTION-SHEET step 5's counts-only Before query (counts, never values).
- **Do:** Vercel → Settings → Environment Variables: `SECRETS_ENCRYPTION_KEY`, Sensitive, Production and Preview. Keep one offline copy.
- **After:** Positive: on the preview (step 13), a lead-magnet share link opens with no session (302). Negative: one changed
  character gives 404, and tenant B's share link opened with tenant A's session reveals nothing of tenant A. Write the
  wave-155 packet's `- SEK status: RESOLVED <date> — dpl_<id> share link 302, tampered 404`.
- **Rollback:** never delete the key once anything is sealed. Rotate through `SECRETS_ENCRYPTION_KEY_PREVIOUS`.
- **Risk and cost:** no spend. Losing the key makes every sealed credential unreadable, so keep the offline copy.
- **Unblocks:** obligation SEK; storing any provider credential; part of PREVIEW LIVE VERIFIED.

## Step 8 — counsel: agreements, privacy, consent wording, voice, forms, gifts, presell, fonts

- **Category:** counsel
- **Live today:** `platform_tos_acceptances` held 0 rows and `tos_version = '2026-07-01'` on 2026-11-25 (not re-read; needs a
  live read by the owner/integrator). The drafts under `docs/legal/` and `LEGAL-REVIEW-PACKET.md` are unreviewed. Whether
  counsel signed off cannot be checked from a lane; owner step. Every item below stays **NOT MET** until counsel approves it
  in writing. The model can draft; it cannot certify legal compliance.
- **Who:** the owner with counsel. No lane edits or publishes legal text.
- **Before:** the wave-155 packet's `- LEGAL status:` line reads HELD / OPEN.
- **Do:** counsel reviews and signs off each item with its own reference. Carried from Wave 157 (each NOT MET):
  - the Platform Subscription and Services Agreement and its five schedules — owner + counsel;
  - **the privacy notice text and the consent statements** (D07; the m1185 evidence columns record which version was shown,
    acknowledged, consented to or revoked) — counsel writes, the owner publishes. Also the owner's DECISION whether the
    outbound gates should read `privacy_acceptances` before a send — owner;
  - **consent texts**: servicing vs promotional authority, and the 26 SMS sender classifications (D11) — counsel;
  - **the Global Privacy Control policy** — counsel + owner;
  - **any visitor-identification supplier agreement** — none exists; only first-party, observed identity is used. Counsel +
    owner, before any supplier is even evaluated;
  - Leadpipe is **REFERENCE ONLY — NEVER INTEGRATED** (supplied only as evidence that the category exists);
  - **the sponsored-seat conversion consent wording and tier prices** (D13; m1115) — counsel (wording) + owner (prices);
  - **the team-agreement field that records who pays commissions** (D15; m1120) and **tax / 1099 responsibility** for each
    topology — counsel / the owner's accountant;
  - **RESPA and gift legal limits** for the closing-gift policy (D30) — counsel;
  - **the "seven full days" reading** for the presell window (the appointment's local day is at least eight days after the
    confirmation's local day) — counsel confirms or corrects it;
  - **the embedded PDF font's License** (Inter, SIL OFL 1.1) and its production packaging — owner, plus counsel if the
    License restricts embedding;
  - book and presell material, the Fraud Network posting rules and the TCPA representation-consent memo — counsel.
  Added in Wave 158 (each NOT MET):
  - **the platform's own voice-consent wording**, version `voice-consent-2026-11-30.pending` (158G). Counsel approves the
    words; the owner replaces the `.pending` version and decides whether consents given under it must be re-confirmed;
  - **D-ID's spoken consent phrase in languages other than English.** 158G uses only the English phrase, which matched D-ID's
    published table on 2026-12-03 (PROVIDER-EVIDENCE §6). Every other language is held — counsel + owner;
  - **form consent wording** for TCPA express written consent, e-mail, data collection and the privacy notice at collection
    (158J: drafts are versioned with status `draft_requires_approval`). Nothing regulated goes live before a recorded
    owner/counsel approval of that exact version. Regulatory references for counsel are in PROVIDER-EVIDENCE §7 (FCC 24-17,
    47 CFR 64.1200(f)(9), CAN-SPAM, CTIA, Florida FTSA / FIPA, CCPA notice at collection) — counsel;
  - **the seller's copy shows commission as an example only** (owner ruling 2026-12-03, "commission rate should only be for
    an example", 158F). Counsel confirms the example label wording on printed seller documents — counsel;
  - **statute rows marked `counsel_owner_to_confirm`** in `lib/calculators/rate-sources.ts` (158F: no effective date where the
    source states none) — counsel.
- **After:** Positive: the wave-155 packet's `- LEGAL status: RESOLVED <date> — counsel sign-off <reference>, versions
  published`, and the published version is what `platform_settings.tos_version` reads. Negative: a consent captured under a
  `.pending` or `draft_requires_approval` version is still shown as held. In both tenant A and tenant B, the held state is
  what the person sees.
- **Rollback:** restore the previous text and version. Never activate live billing or a regulated send on an unreviewed text.
- **Risk and cost:** counsel fees (the owner's estimate; not known to this lane). Risk: running a regulated send on draft
  wording. The held state prevents that today.
- **Unblocks:** LEGAL; half of LEGAL/LICENSING READY.

## Step 9 — provider licenses, contracts and dollar caps

- **Category:** provider licenses/contracts
- **Live today:** `platform_settings.provider_request_caps` was NULL on 2026-11-25 (not re-read; needs a live read by the
  owner/integrator). No provider license or contract is recorded anywhere in the repository (`PROVIDER_CONTRACTED_RIGHTS`
  is empty for every vendor; `FIELD_PILOT_DESIGN.dollarCapUsd` is blank). Which keys are set in Vercel cannot be checked from
  a lane; owner step. **No paid call was made in Wave 158.** Every row of the provider table below is **PENDING OWNER /
  COMMERCIAL APPROVAL**.
- **Who:** the owner. A paid smoke call happens only with your explicit approval, one lawful query per provider, inside a cap you write down.
- **Before:** the wave-155 packet's `- LICENSES status:` line reads HELD / OPEN. Send each vendor the questions in
  `research/PROVIDER-EVIDENCE.md` §8 (common questions 1–7 plus the vendor's own) before any paid use.
- **Do:** for each provider in the table below, record the contract or plan, the answers, and the dollar cap.
  - The contract goes into `PROVIDER_CONTRACTED_RIGHTS` (`lib/ai-isa/property-lookup-rail.ts`) as a reviewed code change.
  - The ceiling is set on `/dashboard/superadmin/connector-healing` (receipted `platform.provider_caps.set`).
  - The bounded pilot's cap goes into `FIELD_PILOT_DESIGN.dollarCapUsd`.
- **After:** Positive: the console shows your ceilings, and the wave-155 packet reads `- LICENSES status: RESOLVED <date> —
  license <providers> recorded, ceilings set`. Negative: a provider with no recorded contract still refuses its paid door
  with its reason. A call above the cap is held for approval, in tenant A and in tenant B alike, and neither tenant's cap
  spends the other's budget.
- **Rollback:** clear the ceiling on the console (back to the code default). Unset a key, and its door refuses with its reason.
- **Risk and cost:** every figure is the vendor's published price, read 2026-12-03 (PROVIDER-EVIDENCE §2). BatchData plans
  start at $1,000 a month; Versium credits start at $250. RentCast's Foundation plan is $74 a month; its Developer plan is
  $0 for 50 requests and $0.20 per request after that. Risk: BatchData ToS §32 sets liquidated damages of at least $50,000 per
  incident for supplying its data to an AI or agent system without written approval. That is why BatchData stays held.
- **Unblocks:** LICENSES; the other half of LEGAL/LICENSING READY.

## Step 10 — owner product decisions the code holds today

- **Category:** owner product decisions
- **Live today:** each decision below is HELD in code with the proposed default, and nothing acts beyond it. Per the
  integrator's live read of 2026-12-03 (reported in the 158N brief, not read by this lane), there are 2 tenants, 0
  multi-office tenants, 0 `broker_owner` users and 0 tenant leadership grants. Nobody is affected by the tenant-wide
  question today.
- **Who:** the owner. Each answer is a recorded decision (a reviewed code or setting change), never a lane's guess.
- **Before:** read the row's "Today" in the table "Owner decisions held in code" below.
- **Do:** answer each row with the proposed decision or another one. The integrator lands the change and its guard.
- **After:** Positive: the row's guard proves the chosen behaviour. Negative: the rejected behaviour is refused in its guard,
  in tenant A and tenant B.
- **Rollback:** a code revert of the decision's change.
- **Risk and cost:** no spend. The risk of each row is stated in its line.
- **Unblocks:** the features each row names. None of them is a release blocker unless the row says so.

## Step 11 — environment, build machine and render hosting

- **Category:** environment/build/render hosting
- **Live today:** no deployment exists. `ACTIVATION-CHECKLIST.md` §6.7 rows M1 (build machine RAM) and M2 (custom domain)
  read NOT OBSERVED. Vercel project settings cannot be checked from a lane; owner step. The render worker is not assumed to fit
  Vercel serverless (`WAVE156-RENDER-AND-QUEUE.md`).
- **Who:** the owner (Vercel login; machine pricing is yours). No purchase and no public-domain change happens without your
  explicit approval (D29).
- **Before:** `test:release-blockers` prints O3 and O4 RELEASE-BLOCKING, with their open parts named.
- **Do:** WAVE156-OWNER-ACTION-SHEET step 8, unchanged: Node 22.x; `vercel.json` build and install; a machine above the
  compile heap plus 5120 MB off-heap; the custom domain outside Deployment Protection; the `ENVIRONMENT-INVENTORY.md`
  names. Render hosting per `WAVE156-RENDER-AND-QUEUE.md`. Keep the preview behind Deployment Protection.
- **After:** Positive: ACTIVATION-CHECKLIST §6.7 rows M1 and M2 written OBSERVED with a date, and O3 / O4 print discharged.
  Negative: an unauthenticated request to the protected preview is refused, and tenant B's session sees none of tenant A's
  data on it.
- **Rollback:** a preview is never live. Revert a setting in Vercel.
- **Risk and cost:** Vercel machine and render-hosting costs (vendor pricing; the owner's estimate, PENDING OWNER /
  COMMERCIAL APPROVAL). Remotion's company License is from $100 a month on Automators (read 2026-12-03).
- **Unblocks:** O3, O4; the build half of PREVIEW LIVE VERIFIED.

## Step 12 — the owner-approved MANUAL E2E against the newly certified commit

- **Category:** owner-approved manual E2E
- **Live today (GitHub, read 2026-11-30 by the Wave 157 integrator with `gh api` GETs; not re-read):** `e2e.yml` has exactly
  one `workflow_dispatch` run, run 29818531549 of 2026-07-21, and it ran only the old single-job workflow. The nightly
  `schedule` runs never exercised a live layer (`SUPABASE_URL` empty). **The approved manual E2E has NOT RUN.** The prior
  acceptance to run E2E is not a blanket permission for destructive or paid production tests.
- **Who:** the owner, or someone the owner authorizes, in GitHub → Actions. A lane may not dispatch, re-run or cancel a workflow.
- **Before:** (1) CODE GREEN above reads MET for the pushed head, and its per-push `guards` and `build` runs are green on THAT
  commit (`ciCertifiesSha`). (2) The repository secrets `SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_URL` and
  `SUPABASE_SERVICE_ROLE_KEY` exist. (3) Steps 1–4 are done, or you accept that the live flows run against the unremediated
  policies. (4) No other e2e run is in progress. (5) The provider call budget is zero: no paid provider key is in the
  workflow's environment.
- **Do:** Actions → `e2e` → Run workflow → the PR head branch. Leave `ui_smoke_base_url` empty unless a preview exists. Run
  exactly one dispatch.
- **After:** Positive: the run's `head_sha` is the certified head. `e2e-flows`, `guard-chain-half (first)`,
  `guard-chain-half (second)` and `guard-chain` are all `success`, and the halves ran one at a time (`manualE2EVerdict`).
  Negative: the seed and cleanup counts in the log show tenant A's and tenant B's seeded rows removed, with no residue. Record
  the run id, the job outcomes, the commit, the durations and the cleanup counts, then rewrite the status line below. A failed
  or overlapping run is recorded as FAILED, with its run id and the first red step.
- **Rollback:** nothing to undo in GitHub. Each live step seeds and cleans its own rows. If a step leaves residue, remove only
  the rows the log names, with a before / after count.
- **Risk and cost:** no provider spend (budget zero). GitHub Actions minutes are included in the plan (owner to confirm).
  Risk: the live halves write to the one live database, so never run two at once.
- **Unblocks:** obligation MANUAL-E2E; part of PREVIEW LIVE VERIFIED.
- **Status line** (read by `scripts/release-rules.ts` `manualE2ERecorded`). Only a dated PASSED line with the real run id,
  `workflow_dispatch`, the head and the no-overlap fact lifts it. NOT RUN, PENDING or a `schedule` run never does.
- MANUAL-E2E status: NOT RUN — last read 2026-11-30 from GitHub by the Wave 157 integrator: no workflow_dispatch run of the current e2e.yml (flows → half → half → verdict) exists; no Wave 158 commit is certified yet

## Step 13 — first preview and the smoked customer journeys

- **Category:** first preview and actual smoked customer journeys
- **Live today:** no deployment. ACTIVATION-CHECKLIST ledger rows R4–R8 read NOT OBSERVED. Every Wave 158 lane proof is
  SIMULATED (in-memory database, counted provider stubs). None of it is evidence for this step.
- **Who:** the owner, signed in, on a preview deployed from the commit CODE GREEN certifies.
- **Before:** ledger rows R4–R8 NOT OBSERVED; this sheet's PREVIEW LIVE VERIFIED row NOT MET.
- **Do:** WAVE156-OWNER-ACTION-SHEET step 9, unchanged: health, admin health, one browser sign-in, one cron tick, the
  storage JWT tests, one linked seed sign-in, and the share link 302 / tampered 404. Then, in real seats, the journeys of
  directive item 9:
  - the four tenant shapes: a solo agent with an assistant seat; a team sponsoring its members; a brokerage admin; and a
    multi-office brokerage with an office broker. Each confirms that an agent sees Contacts and no Leads, a team lead sees
    no other team's Contacts, and an office broker sees no other office;
  - the seller presell flow from booking: the intake is asked, and the chapters are spaced over seven full days;
  - a moved agent's open transaction, case by case (m1201 applied first);
  - a portal / form consent captured under an approved version;
  - one live test agent-avatar, only with the provider's permission and a budget you set;
  - a real PDF opened from the preview;
  - one action whose receipt you read, and one rollback.
  Stop at the first failure and record it. A Chromium run against stubbed server actions does not count.
- **After:** Positive: ledger R4–R8 read OBSERVED with `dpl_` / run ids. The wave-155 packet reads `- LIVE-PROBES status:
  RESOLVED <date> — dpl_<id> …`, and the PREVIEW LIVE VERIFIED row is written MET with origin `deployment`. Negative: tenant
  B's seat is refused tenant A's Contact, deal and document, and the office broker is refused the other office's record.
- **Rollback:** Vercel → Deployments → previous READY → Instant Rollback. Stay preview-only before the first promotion.
- **Risk and cost:** the avatar test spends provider credit only inside the budget you set (D-ID / ElevenLabs prices were not
  confirmed on 2026-12-03). Risk: a real customer message from a preview. Use test Contacts only.
- **Unblocks:** LIVE-PROBES and PREVIEW LIVE VERIFIED.

## Step 14 — the public release decision

- **Category:** public release decision
- **Live today:** NOT MET. Every state above is NOT MET, and nothing is deployed.
- **Who:** the owner only. A green CI, a green chain or an optimistic provider status never writes this row.
- **Before:** `test:release-blockers` prints 0 owner obligations open and the four other states MET.
- **Do:** write the PUBLIC RELEASE AUTHORIZED row MET, origin `owner`, in your own words.
- **After:** Positive: `test:release-blockers` §H reads all five states MET. Negative: the same row written with origin `ci`,
  or with only CI evidence, reads NOT MET.
- **Rollback:** write the row NOT MET. Use Vercel Instant Rollback for any promotion.
- **Risk and cost:** the cost of the launch is the owner's. Nothing before this step may claim the OS is released.
- **Unblocks:** the claim that the OS is released.

---

## Directive 158N items 1–10 — the state read from the repository on 2026-12-03

"Repository" means the files at b05ec1aef. Nothing here was read from the live database, Vercel, GitHub or a vendor.

| # | Directive item | Step | State today | How it was read |
|---|---|---|---|---|
| D1 | Five private document buckets open; owner SQL and live read-back before customer material | 1 | NOT MET — open per the 2026-11-30 read; needs a live read by the owner/integrator | Wave 157 sheet Step 1; m855 / m875 headers |
| D2 | listing-media restrictive per-listing folder policy | 2 | NOT MET — OWNER-SQL §M.1 status line not RESOLVED (`listingMediaPoliciesResolved`) | OWNER-SQL.md §M.1 |
| D3 | §R.6 deal-table INSERT-side policies | 3 | NOT MET — R6 status HELD (`r6AppliedLive` false) | this sheet's R6 line |
| D4 | Four orphan portal seed identities | 4 | NOT MET — §I not RESOLVED; needs a live read by the owner/integrator | OWNER-SQL.md §I |
| D5 | Owner acceptance of m1180 and m1190; re-read the six Wave 157 migrations | 5 | NOT MET — applied by the integrator per the file headers; owner acceptance not recorded | migration file first lines |
| D6 | Encryption key, legal / privacy / voice / script templates, licenses and caps, Meta permissions, e-sign initials, IDX / media rights, gifts / mailing, PDF / Xara / font | 7, 8, 9 | NOT MET — no key observed, no counsel sign-off, no contract recorded | this sheet; `PROVIDER_CONTRACTED_RIGHTS` empty |
| D7 | Preview behind access, a real render worker, Vercel env, a memory-sized build runner | 11 | NOT MET — M1 / M2 NOT OBSERVED; O3 / O4 open | ACTIVATION-CHECKLIST §6.7 |
| D8 | Manual E2E against the newly certified commit, serial live halves, provider budget zero | 12 | NOT RUN — MANUAL-E2E line NOT RUN; no certified Wave 158 commit | this sheet's MANUAL-E2E line |
| D9 | Four tenant shapes, presell, moved agent, consent, avatar, PDF, receipt and rollback in preview | 13 | NOT MET — no deployment; every lane proof is SIMULATED | lane reports 158A–158G |
| D10 | Five release states, judged separately; the owner alone authorizes | table above | NOT MET ×5 | the release-state table |

## Provider and contract table (every row PENDING OWNER / COMMERCIAL APPROVAL)

"Configured" (a key is set) is never "connected" and never "licensed". The tenant panels say Connected only for a connection
the provider confirmed. Nothing below authorizes a charge. Prices are the vendor's published prices as read on 2026-12-03 (§2
of `research/PROVIDER-EVIDENCE.md`). "§8 Qn" names that file's question to send the vendor.

| Provider / item | What must be recorded | Questions to send | Dollar cap | Who acts | Status |
|---|---|---|---|---|---|
| BatchData and PeopleData | BatchData: a written §32 AI-use approval and a §6.25 Reseller Addendum; the held add-ons "Demographics" and "History (Deed)"; a contract in `PROVIDER_ACTIVATION` or `survivorDoors` closed (D04). PeopleData: its Acceptable Data Use terms | §8 Q1–Q7, Q13–Q17, Q21 | blank — PENDING OWNER / COMMERCIAL APPROVAL (plans from $1,000 a month) | owner (commercial) | NOT MET — property data held in code (158C) |
| Versium | the REACH data license / terms (not public); whether mortgage, lender and LTV fields are recorded or modelled (treated as `modeled_or_unknown_provenance`); whether a no-match is charged; reseller rights and billing | §8 Q1–Q12 | blank — PENDING OWNER / COMMERCIAL APPROVAL (credits from $250) | owner | NOT MET — terms not found (158C) |
| Datafiniti | the price list and billing terms; SaaS display license; the lien kind in `involuntaryLienJudgement` | §8 Q1–Q7, Q18–Q19 | blank — PENDING OWNER / COMMERCIAL APPROVAL (pricing page unreachable 2026-12-03) | owner | NOT MET |
| RentCast | the spend allowed past the plan-included requests (D27: "up to 100 successful calls" is a planning ceiling, not permission); that the resale / AI-use grants apply to our plan | §8 Q1–Q7, Q20 | blank — PENDING OWNER / COMMERCIAL APPROVAL (Foundation $74 a month) | owner | NOT MET |
| The bounded paid field pilot | `FIELD_PILOT_DESIGN.dollarCapUsd`, and the ≥200-record no-cost samples with field-level provenance from each vendor first | §8 Q7 | blank — no paid call was made | owner | NOT MET |
| D-ID | the plan terms (whether integrated ElevenLabs voices are included) and the invoices that show ElevenLabs-through-D-ID speech; whether the spoken consent phrase suffices for an uploaded agent voice, and whether the consent audio is retained | §8 Q22 | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner (commercial) | NOT MET |
| ElevenLabs (direct) | whether an external ElevenLabs key is used at all; whether a voice owner's shared PVC is usable by our workspace through the API, and the captcha reading window; **the Instant clone (IVC) path stays held** (`IVC_OWNER_DECISION = "held"`, 158G); **provider-side voice deletion is not implemented** (no deletion endpoint confirmed by the vendor; a person's task is written instead) | §8 Q23 | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner + counsel | NOT MET |
| Closing-gift provider (D30 `budgeted_provider`) | a gift provider contract; the per-gift budget and overall cap; whether the platform plan-tier vendor ceiling must be asked before a TENANT-PAID gift | — | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner + counsel (step 8) | NOT MET |
| Pre-listing box kit (158H) | the tenant setting's budget, a contracted print / mail provider (Lob or another), and the rule that a kit ships only to an address checked before shipping; no paid print, mail or render until then | — | blank — PENDING OWNER / COMMERCIAL APPROVAL (Lob postcards from $0.615, read 2026-12-03) | owner | NOT MET |
| Xara (if wanted, 158H) | whether its Client API / Server Export API is available in 2026, a partner key, pricing and data-processing terms; with Xara absent, every PDF still renders | §8 Q24 | blank — custom pricing | owner | NOT MET — not contracted |
| Remotion | that the Automators company License fits server-side renders per tenant; real render hosting | §8 Q25 | blank — PENDING OWNER / COMMERCIAL APPROVAL ($100 a month minimum on Automators) | owner | NOT MET |
| Meta (Pages publishing) | app approval for `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish` | — | n/a | owner | NOT MET |
| Social-source authorizations (158B) | one owner-recorded authorization per public source the signal lanes read; a source authorization is not a consumer consent | — | n/a | owner | NOT MET — none recorded |
| E-sign initials (DocuSign) | a live account that reports initials tabs; until then, an addendum with initial fields waits for a reviewer's initials check | — | n/a | owner | NOT MET |
| IDX Broker / media rights | the live saved-property row shape and the IDX photo rights | — | n/a | owner | NOT MET |
| USPS / direct mail, settlement vendors | contracts carried from `WAVE156-PROVIDER-DECISION-PACKET.md` | — | blank — PENDING OWNER / COMMERCIAL APPROVAL | owner | NOT MET |
| Visitor-identification supplier | none contracted; first-party observed identity only (D19) | — | n/a | owner + counsel (step 8) | NOT MET |
| Leadpipe | **REFERENCE ONLY — NEVER INTEGRATED.** Supplied only as evidence that the technology category exists; no code, key, pixel, call or contract | — | n/a | — | not a provider |
| Embedded PDF font | the License (Inter, SIL OFL 1.1) and its production packaging for the book / presentation PDF producer | — | n/a | owner | NOT MET |

## Owner decisions held in code (step 10)

| Decision | Raised by | Today (held default) | Proposed decision | Risk if left |
|---|---|---|---|---|
| Is a `broker_owner` alone tenant-wide, or only with a recorded tenant leadership grant? | 158A | tenant-wide = a recorded tenant leadership grant; a `broker_owner` without one in a multi-office tenant is narrowed to their own work and pinned office | keep the grant rule; grant it at tenant creation (Settings → Offices) | none today (0 multi-office tenants, 0 `broker_owner` users on 2026-12-03) |
| A deal-move case must be opened before the agent leaves | 158A | once the former agents row is unlinked, the door cannot tie the person to the former deal; it refuses in words | keep; tell brokerages to open the case first | a late request needs a manual fix |
| Carry the governing executed offer into the destination, or have the destination re-file it | 158A | carried (terms and signature stamps, no party id) | keep carrying | none known |
| The seller's copy shows commission as an example only | 158F (owner ruling 2026-12-03) | every seller-facing commission figure is labelled an example | keep; counsel confirms the label (step 8) | — |
| Comparable sale prices stay out of the pre-meeting reel | 158E | the CMA reel still burns comparable prices; the presell touch's reel is the open item | drop the reel from the presell, or use a counts / dates / days-on-market variant | a seller sees comp prices before the meeting |
| The ElevenLabs Instant clone path | 158G | held (`IVC_OWNER_DECISION = "held"`); the labelled neutral voice speaks | keep held until counsel and the owner decide | — |
| D-ID consent phrase in languages other than English | 158G | English only (the phrase matched D-ID's table on 2026-12-03); other languages held | keep held; pin each language's phrase from D-ID's table with its retrieval date | non-English agents cannot enrol a clone |
| Provider-side voice deletion | 158G | not called (no deletion endpoint confirmed by the vendor); a person's task is written | keep the task until the vendor documents deletion | a withdrawn voice may remain on the provider's side |
| BatchData property data for AI / agent use | 158C | held until the §32 approval and a sample proof are recorded | keep held | — |
| Versium mortgage facts: recorded vs modelled | 158C | treated as `modeled_or_unknown_provenance`, priced per record asked | keep until Versium answers §8 Q9 / Q11 | — |
| May additive migrations be applied live by the integrator? | integrator | no; written, not applied (step 6) | the owner answers once for the wave | the doors of step 6 stay refusing |

## Legal and licensing risk (severity × likelihood)

This is a framework for the owner and counsel to rank the open rows. It is not a certification, and the model cannot certify
legal compliance. Severity: 3 = regulatory or contractual penalty, 2 = customer harm or rework, 1 = inconvenience. Likelihood
is rated as of today, with the held states in place.

| Open row | Severity | Likelihood today | Why |
|---|---|---|---|
| BatchData data reaching an AI / agent path without §32 approval | 3 | low | the field arbiter and the paid door hold it in code (158C, 158D) |
| A regulated SMS / voice send on draft consent wording | 3 | low | 158J keeps drafts at `draft_requires_approval`; the TCPA gate reads recorded consent |
| A cloned voice used without its owner's provider-verified consent | 3 | low | 158G's one gate; held until m1261 is applied |
| Customer documents stored in an open bucket | 3 | medium | the buckets are open per the 2026-11-30 read; nothing stored then; step 1 closes it |
| Reselling vendor data to tenants without a reseller addendum | 3 | medium | no vendor addendum recorded; RentCast's terms allow it, BatchData's forbid it, Versium's are not found |
| A seller document that reads a commission as a quote | 2 | low | the example label (158F) |
| Font License or embedding terms | 1 | low | Inter is SIL OFL 1.1 (to confirm) |

## Rows the Batch 2 lanes will hold for the owner (filled at integration from each lane's report)

These lanes were still running when this sheet was written. The integrator adds each lane's owner rows from its report and
keeps the lane's own wording. Until then, each row is NOT MET.

| Lane | What it is expected to hold for the owner | Status |
|---|---|---|
| 158H | the box-kit budget and print / mail provider, and the Xara evaluation (provider table above); any MeetingKit legal disclaimer text | NOT MET — awaiting the lane's report |
| 158I | none for counsel on lifetime touchpoints, review requests and property alerts (owner ruling 2026-12-03: these "does not need counsel"); consent, suppression and TCPA still apply | NOT MET — awaiting the lane's report |
| 158J | the form consent wording versions at `draft_requires_approval` (step 8), and the privacy-notice approval | NOT MET — awaiting the lane's report |
| 158K | any copy lexicon or footer wording that names a brand or office (tenant-scoped) | NOT MET — awaiting the lane's report |
| 158L | owner-held manager-map items, if any | NOT MET — awaiting the lane's report |
| 158M | the exception ledger's owner-held rows (W157 §9 items 2 and 11, the manual live E2E and the live unique / FK / RLS proof; IDX payload; e-sign initials; gift provider) | NOT MET — awaiting the lane's report |
| 158D | MCP / provider-hub activations that need a vendor answer or a key | NOT MET — awaiting the lane's report |

## Also — owner SQL that does not block release (carried from waves 156 and 157; not re-read unless dated)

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

- **Who:** the owner, SQL editor. Not before counsel signs the posting rules (step 8). **Before / Do / After / Rollback:** §S.4.

### Also H — a team lead's Contacts read at the database (OWNER-SQL §L4)

- **Who:** the owner (decision), then SQL editor. **Live today:** not re-read since Wave 157 (needs a live read by the
  owner/integrator). The application gate (`lib/auth/contact-access.ts`) is narrower than the database policy.
  **Before / Do / After / Rollback:** OWNER-SQL §L4.
