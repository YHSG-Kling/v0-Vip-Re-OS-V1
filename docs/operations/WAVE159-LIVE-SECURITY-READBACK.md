# Wave 159 — live security readback and migration governance (lane 159B, read-only)

**What was done.** Every claim below rests on a LIVE READ of project `hrvaqgvukzxfskkcrwbt` on 2026-12-04, LR01–LR31, 16:50–17:18 UTC.
- Each read was a single SELECT over catalogs, metadata or counts.
- No personal data was selected. Seed identities appear only as ids, types, tenant and linkage booleans.
- Nothing was written. No migration was applied, and nothing in this document is stamped APPLIED LIVE.
- Every query is recorded verbatim, with its timestamp and result, in **Appendix A**.
- **§8 is a fresh readback of 2026-12-07** (LR45–LR54, 17:54–17:59 UTC), recorded verbatim in **Appendix B**. It found the database unchanged.

LAST APPLIED LIVE MIGRATION: m1346 (LR09: `supabase_migrations.schema_migrations` holds no row after `20261203134223 m1346_…`)

## 1. Acceptance 13–19 — MET / NOT MET

| # | Row | Verdict | The read that proves it |
|---|---|---|---|
| 13 | Five private document buckets closed to their owners | **NOT MET** | **LR01:** all six document buckets are `public = false`, and every bucket holds 0 objects.<br>**LR02/LR03:** storage.objects has 39 policies, all PERMISSIVE, with 0 RESTRICTIVE and 0 owner policies. 19 bucket-wide `authenticated` policies remain on the five (agent-documents 3, brokerage-forms 4, client-documents 4, offer-documents 4, transaction-documents 4).<br>**Positive control:** the same regex counted 19 on 2026-11-03.<br>**LR20:** by hand, `storage_bucket_policy_readiness` reads all five as `open` and documents as `service_only`. The function was not called. |
| 14 | listing-media tenant-folder RESTRICTIVE policy | **NOT MET** | **LR02/LR03:** listing-media has 4 PERMISSIVE policies (3 bucket-wide for authenticated, plus public read). `listing_media_restrictive_named` = 0 and restrictive = 0. |
| 15 | §R.6, the five deal tables' INSERT side | **NOT MET** (not applied) | **LR04:** all 10 policies are byte-identical to WAVE156 packet §2's BEFORE text. Every `trx_agent_*` WITH CHECK is `(brokerage_id = current_user_brokerage_id())`.<br>**LR05:** row security is on but not forced, and authenticated may INSERT.<br>**LR06:** 0 rows on all five tables. |
| 16 | Four portal seed seats linked | **NOT MET** (ready to fix) | **LR07:** 4 users typed `contact` (…0013–…0016), tenant b0000000-…-0001, active, `linked_to_contact = false`. Each has exactly one unlinked same-tenant, same-email contact.<br>**LR08:** `ok_pairs = 4`. The OWNER-SQL §I Remediation A pairings have not drifted. |
| 17 | Staged SQL denied until owner approval | **MET in the repository** | Every Wave 159 packet carries `-- OWNER SQL PACKET — NOT APPLIED — Wave 159`.<br>`scripts/wave159-b-guard.ts` fails if a migration newer than m1346 lacks that header or an owner-approval stamp, or if code names schema that exists only in a packet. Both rules have positive controls.<br>The database side is unchanged: nothing was applied (LR09). |
| 18 | Old migration status reconciled | **MET for presence; owner ACCEPTANCE pending** | §3 below. All six Wave 158 files have a `schema_migrations` row (LR09), and every object they create is live under the file's own name (LR10, LR11, LR28). All six were applied without prior owner approval, and their file headers say so. |
| 19 | Opt-out provenance survives | **NOT MET** (packet staged) | §4 below. The opt-out ROW survives a brokerage deletion, a tenant cancellation and an agent transfer.<br>Its ORIGIN does not survive a brokerage deletion, because the m1346 FK sets it NULL. Nothing stops a platform admin, the service role or TRUNCATE from erasing the row.<br>Packet 1 (m1347) closes both gaps. |

**SECURITY READBACK GREEN stays NOT MET** while rows 13, 14, 15 and 16 are NOT MET.

## 2. What changed since the 2026-12-03 sheet
Nothing on the database side. The bucket, listing-media, §R.6 and seed readings are identical to the Wave 158 sheet's BEFORE values, and no migration row is dated 2026-12-04 (LR09). The four security lanes' new input is §5.

## 3. Wave 158 migration reconciliation (owner reviews before any further live change)

All six were applied by the integrator on 2026-12-03 **without prior owner approval**. Each file's first line says so. The owner should accept or roll back each one individually.

| File | schema_migrations row (LR09) | Live objects (LR10, LR11, LR28) | Rows (LR06) |
|---|---|---|---|
| `m1201-deal-mobility-cases.sql` | `20261203110923 m1201_deal_mobility_cases` | Table `deal_mobility_cases`: 23 columns (22 + m1202's), row security on, 6 CHECKs, 9 FKs, 6 indexes.<br>Policies: `deal_mobility_cases_select` (authenticated SELECT) and `deal_mobility_cases_service` (service_role ALL).<br>Trigger `deal_mobility_cases_lineage_immutable`, with its function. | 0 |
| `m1202-deal-mobility-waits-on-the-destination-compliance-gate.sql` | `20261203111234 m1202_…` | `staged_evidence` is present.<br>`deal_mobility_cases_status_check` admits `awaiting_destination_compliance`.<br>`deal_mobility_cases_one_live_per_source` includes it. | 0 |
| `m1241-one-seller-intake-per-seller-asked-at-booking-every-answer-with-provenance.sql` | `20261203111300 m1241_…` | Table `seller_intakes`: 14 columns, 5 CHECKs, 4 indexes.<br>Policies: `seller_intakes_tenant_select` and `service_role_seller_intakes`. | 0 |
| `m1261-a-cloned-voice-consent-names-its-provider-challenge-uses-and-expiry.sql` | `20261203111316 m1261_…` | On `agent_voice_consents`: all 17 added columns are present, and all 8 added CHECKs are present (11 in total). | 0 |
| `m1291-a-consent-wording-version-is-approved-as-a-template-row-before-it-goes-live.sql` | `20261203111321 m1291_…` | `platform_contract_templates_contract_type_check` admits subscription_agreement, privacy_notice and consent_wording. | 0 |
| `m1346-the-do-not-contact-list-names-a-real-brokerage-or-none.sql` | `20261203134223 m1346_…` | `platform_suppression_list_source_brokerage_id_fkey` → brokerages ON DELETE SET NULL, validated.<br>`platform_suppression_list_source_brokerage_idx` is partial. | 0 |

What each one changed, how reversible it is, the exact rollback, and the risk:

**m1201 — new table (lane 158A)**
- **Changed:** case rows for moving a deal between brokerages, with an immutable lineage trigger.
- **Reversibility:** reversible while the table holds 0 rows. Rolling back is destructive once cases exist.
- **Rollback:** do m1202's first, or drop the table, which subsumes it.
  ```sql
  BEGIN;
  DROP TABLE public.deal_mobility_cases;
  DROP FUNCTION IF EXISTS public.deal_mobility_cases_lineage_immutable();
  COMMIT;
  ```
  No FK points at the table (LR28).
- **Risk:** low. It is additive. The read policy was narrowed before apply.

**m1202 — additive on m1201**
- **Changed:** one nullable jsonb column, one widened CHECK, and one partial unique index recreated.
- **Reversibility:** reversible only while no row has `status = 'awaiting_destination_compliance'`.
- **Rollback:**
  ```sql
  BEGIN;
  ALTER TABLE public.deal_mobility_cases DROP CONSTRAINT deal_mobility_cases_status_check;
  ALTER TABLE public.deal_mobility_cases ADD CONSTRAINT deal_mobility_cases_status_check CHECK (status IN ('open','held','executed','retained','reconcile_required'));
  DROP INDEX public.deal_mobility_cases_one_live_per_source;
  CREATE UNIQUE INDEX deal_mobility_cases_one_live_per_source ON public.deal_mobility_cases (source_transaction_id) WHERE status IN ('open','held','executed','reconcile_required');
  ALTER TABLE public.deal_mobility_cases DROP COLUMN staged_evidence;
  COMMIT;
  ```
- **Risk:** low.

**m1241 — new table (lane 158E)**
- **Changed:** one seller intake per seller, with an answer and its provenance for every question.
- **Reversibility:** reversible while 0 rows exist. Destructive afterwards, because the answers are facts the seller provided.
- **Rollback:**
  ```sql
  DROP TABLE public.seller_intakes;
  ```
- **Risk:** low. The read policy is tenant staff only.

**m1261 — additive columns (lane 158G)**
- **Changed:** 17 nullable columns and 8 shape CHECKs on `agent_voice_consents`. `voice_owner_user_id` references `users(id)`.
- **Reversibility:** reversible while 0 rows exist. Destructive afterwards, because provider evidence is lost.
- **Rollback:**
  ```sql
  BEGIN;
  ALTER TABLE public.agent_voice_consents
    DROP CONSTRAINT IF EXISTS agent_voice_consents_allowed_uses_check, DROP CONSTRAINT IF EXISTS agent_voice_consents_provider_check,
    DROP CONSTRAINT IF EXISTS agent_voice_consents_provider_product_check, DROP CONSTRAINT IF EXISTS agent_voice_consents_challenge_kind_check,
    DROP CONSTRAINT IF EXISTS agent_voice_consents_capture_method_check, DROP CONSTRAINT IF EXISTS agent_voice_consents_clone_account_check,
    DROP CONSTRAINT IF EXISTS agent_voice_consents_verification_status_check, DROP CONSTRAINT IF EXISTS agent_voice_consents_verified_has_response,
    DROP COLUMN IF EXISTS voice_owner_user_id, DROP COLUMN IF EXISTS allowed_uses, DROP COLUMN IF EXISTS expires_at, DROP COLUMN IF EXISTS provider,
    DROP COLUMN IF EXISTS provider_product, DROP COLUMN IF EXISTS challenge_kind, DROP COLUMN IF EXISTS challenge_version,
    DROP COLUMN IF EXISTS challenge_language, DROP COLUMN IF EXISTS challenge_text_shown, DROP COLUMN IF EXISTS capture_method,
    DROP COLUMN IF EXISTS clone_account, DROP COLUMN IF EXISTS provider_verification_status, DROP COLUMN IF EXISTS provider_verification_id,
    DROP COLUMN IF EXISTS provider_verified_voice_id, DROP COLUMN IF EXISTS provider_response, DROP COLUMN IF EXISTS provider_verified_at,
    DROP COLUMN IF EXISTS revocation_reach;
  COMMIT;
  ```
- **Risk:** low.

**m1291 — widened CHECK (lane 158J)**
- **Changed:** `platform_contract_templates.contract_type` now also admits `consent_wording`.
- **Reversibility:** reversible only while no `consent_wording` row exists.
- **Rollback:**
  ```sql
  BEGIN;
  ALTER TABLE public.platform_contract_templates DROP CONSTRAINT platform_contract_templates_contract_type_check;
  ALTER TABLE public.platform_contract_templates ADD CONSTRAINT platform_contract_templates_contract_type_check CHECK (contract_type IN ('subscription_agreement','privacy_notice'));
  COMMIT;
  ```
- **Risk:** low. Two FKs RESTRICT deletion of a referenced template (LR28). That is unaffected.

**m1346 — FK and index (integrator)**
- **Changed:** `source_brokerage_id` must name a real brokerage or be NULL. Deleting the brokerage sets it NULL.
- **Reversibility:** reversible.
- **Rollback:**
  ```sql
  ALTER TABLE public.platform_suppression_list DROP CONSTRAINT platform_suppression_list_source_brokerage_id_fkey;
  ```
  This touches no row.
- **Risk:** low.
- **Recommendation: KEEP IT (directive), and add Packet 1.**
- Finding: `lib/platform/suppression-list.ts:127` still calls this migration "m1292", its pre-renumber name. That is one vocabulary (§6). The integrator should correct it.

## 4. Do-not-contact survival (directive; acceptance 19)

**Platform list (`platform_suppression_list`, cross-tenant).** Read in LR11, LR12, LR28 and LR31.
- **Brokerage deletion:** the row SURVIVES. The only FK is SET NULL, and no FK points into the table. The ORIGIN is lost, because the pointer goes NULL and only `notes` may still name it.
  - In code, a brokerage is hard-deleted only by the creation rollback of a tenant made seconds earlier (`lib/kernel/tenant-creation-rollback.ts`).
- **Tenant cancellation:** the row SURVIVES. Cancellation deletes no brokerage, and no database function names the table (LR28).
- **Agent transfer:** the row SURVIVES. The table has no agent column. `added_by_user_id`, `source_contact_id` and `source_lead_id` carry no FK, so no deletion reaches the row.
- **Erasable today by:**
  - a platform-admin session, through `psl_del_p` and `psl_upd_p`;
  - the service role, through `removeSuppressionEntryAction` at `app/actions/superadmin/suppression.ts:146`;
  - TRUNCATE. `anon` and `authenticated` hold the privilege (LR12), and row security does not govern TRUNCATE.
- **Recommendation:**
  - Keep the m1346 FK nullable with SET NULL.
  - Apply Packet 1 (m1347). It adds an immutable `origin_brokerage_id` with no FK, stamped at insert, and refuses every delete, truncate and non-FK update, the service role included.

**Tenant list (`contact_suppression_list`).** Read in LR31.
- `brokerage_id` → brokerages **ON DELETE CASCADE**. A brokerage deletion ERASES that tenant's do-not-contact rows. 0 rows exist today, and the only deleting path is the creation rollback above.
- A contact deletion keeps the row (SET NULL).
- No agent column exists, so an agent transfer cannot reach the row.
- **Owner decision, not drafted:** RESTRICT, or SET NULL plus origin, mirrors Packet 1.

## 5. RLS adjudication of the 123 RLS_DECIDES rows (input for the four security lanes)
The file is `$S/wave159/live/RLS-ADJUDICATION.tsv`. Its README sits beside it, and `$S/wave159/159B/adjudicate.py` reproduces it.

| Verdict | Rows |
|---|---|
| TENANT_ONLY | 75 |
| TEAM | 22 |
| OWN | 6 |
| NOT_CONFINED | 20 |
| OFFICE | 0 |
| UNRESOLVED | 0 |

**No office is enforced anywhere in row security.**
- LR22 found 0 of 2,067 `public` policies naming an office. Its positive control, "officer", counted 23.
- LR23: the 2 functions that name an office are called by 0 policies.
- Every office rule therefore lives in code, and an office-scoped seat reaches its whole tenant through the session client.

**The NOT_CONFINED rows:**
- 219, 220, 221, 226, 232, 235: `closing_disclosure_agreement_revisions` INSERT admits any user.
- 224, 225, 227, 229, 231, 235: `transaction_documents`, the §R.6 shape, which Packet 2 fixes.
- 512, 515, 516, 537: `marketing_campaigns` has no tenant predicate.
- 590: `transaction_lenders`, which Packet 2 fixes.
- 685: the client-documents bucket is bucket-wide.
- 1172: `automation_logs` INSERT CHECK is `true`.
- 1179: `conversation_intelligence` INSERT and UPDATE CHECK are `true`.
- 1311: `tenant_safety_findings` has no tenant column (LR24 returned 42703).

LR30 counts 0 cross-tenant rows today. These are standing shapes, not incidents.

## 6. Owner steps that no code build satisfies (directive)
None of these is proven by a green build. Each needs the owner, and each was **not checked by this lane**: they are outside the read-only database exception.

1. **`SECRETS_ENCRYPTION_KEY`**
   - Set in every deployed environment.
   - Read by `lib/security/secret-crypto.ts`, `lib/security/secret-migration.ts`, `lib/security/credential-rotation.ts`, `lib/storage/signed-doc-url.ts`, `lib/providers/tenant-provider-connections.ts`, `lib/platform/launch-checklist.ts` and `lib/platform/os-sentinel.ts`.
   - Without it, stored provider secrets cannot be decrypted.
2. **Environment inventory.**
   - A dated list of every variable per environment: production, preview and the `e2e` workflow.
   - Each with its owner and rotation date.
3. **Webhook validation.**
   - Every provider webhook verifies its signature with a configured secret, and the secret is present in production.
4. **Deployment protection.**
   - Preview deployments are protected.
   - Production promotion is gated.
5. **Build-host resources.**
   - CLAUDE.md §7–§8: the type check needs a 14336 MB heap cap on a 16 GB box, and `next-build` halves run on swap.
   - The `BUILD_RUNNER` choice is the owner's.
6. **A provisioned video render worker.**
7. **The owner-run two-tenant seat test** for Packets 1 and 2, and the bucket and listing-media SQL in the Wave 158 sheet:
   - positive and negative,
   - with the result saved.

## 7. What this readback does NOT claim
**Policy behaviour was derived from policy TEXT and helper source.**
- No query ran as a real seat: `SET ROLE` and impersonation are outside the exception.
- §5's "matches 0 rows" and "refused" are inferences from that text, until the §6 item 7 test runs.

**Nothing was applied, and no file is stamped APPLIED LIVE.**
- Packets 1 and 2 are staged.
- The WAVE156 §R.6 packet stays HELD.

## 8. FRESH LIVE READBACK — 2026-12-07 (owner request; read-only)

**What was done.** The owner asked for a fresh read. This section rests on LR45–LR54, read from project `hrvaqgvukzxfskkcrwbt` on 2026-12-07 between 17:54 and 17:59 UTC.
- **Reader:** `postgres`, through `mcp__Supabase__execute_sql` (LR32 recorded `current_user`).
- **Environment:** the live production project. No branch or preview was read.
- Each read was one SELECT over catalogs, metadata or counts. No personal data was selected. Seed seats appear only as ids, types, tenant and linkage booleans; an email was used only inside a count (LR47, the same shape as LR07).
- **Nothing was written.** No migration was applied, and no file is stamped APPLIED LIVE.
- **No read was refused for missing rights.** Two reads were refused by the database for this lane's own SQL errors, and nothing ran: LR48 (42725) and LR53 (42601). Each was re-run corrected, as LR49 and LR54.
- LR32–LR44 (17:47–17:53 UTC) are the schema reads behind the live schema digest. They are listed in §8.4.
- Every query from LR45 to LR54 is recorded verbatim, with its timestamp and result, in **Appendix B**.
- LR55 and LR56 (18:48 and 18:51 UTC) are also in Appendix B. They read the BEFORE state of the other lanes' Packets 3–6 for `WAVE159-OWNER-SQL-PACKETS.md`. LR55 again found 0 migration rows after m1346.
- LR57 (19:07 UTC) is also in Appendix B. It found that `contacts.tc_user_id` is a writer-less read: the column exists, but no public function, policy or trigger names it, and 0 of 4 contacts carry a coordinator. Wave 159 closes it in code.
- LR58–LR60 (19:25 UTC) are also in Appendix B. They read the BEFORE state of Packets 7–9 (m1353, m1354, m1372). The tables those packets touch are all empty, LR58 again found 0 migration rows after m1346, and none of the three packets' changes is live.

**What changed since 2026-12-04: nothing on the database side.**
- Every §R.6 and m1348 policy fingerprint equals its 2026-12-04 value (LR46 against LR04 and LR29).
- The bucket policies are the same 39 rows (LR45 against LR02).
- No migration row is newer than m1346 (LR50).

LAST APPLIED LIVE MIGRATION stays m1346.

### 8.1 Verdicts

The exact owner action for every row (before / do / after / rollback) is in `docs/operations/WAVE159-OWNER-SQL-PACKETS.md`, under "Owner actions behind the 2026-12-07 live readback" (R-1 … R-8) and Packets 1–2.

| Item | Verdict | The 2026-12-07 read that proves it | Owner action |
|---|---|---|---|
| Five private document buckets (acceptance 13) | **NOT MET — OWNER-HELD** | **LR45:** `agent-documents`, `brokerage-forms`, `client-documents`, `offer-documents` and `transaction-documents`:<br>- All are `public = false` with 0 objects.<br>- 19 policies name them, every one PERMISSIVE for `{authenticated}` and BUCKET-WIDE (the predicate is only `bucket_id = '<b>'`).<br>- 0 are RESTRICTIVE.<br>`documents` has 0 policies, so it is service-only.<br>Fingerprints are in §8.2. | R-1 |
| `listing-media` tenant folders (14) | **NOT MET — OWNER-HELD** | **LR45:** 4 PERMISSIVE policies — delete, update and upload for `{authenticated}`, and read for `{public}` — all BUCKET-WIDE. 0 are RESTRICTIVE. | R-2 |
| §R.6, the five deal tables' INSERT side (15) | **NOT MET — OWNER-HELD** (WAVE156 packet not applied) | **LR46:** all 10 `trx_agent_*` / `trx_broker_*` fp_v1 values equal LR04's. Every `trx_agent_*` WITH CHECK is still `(brokerage_id = current_user_brokerage_id())`.<br>**LR51:** 0 rows across the five tables. | R-3 (plus the OC-5 `tc` conflict noted there) |
| m1348's three deal tables (Packet 2) | **NOT MET — OWNER-HELD** (staged, not applied) | **LR46:** the five fp_v1 values equal LR29's. `trx_broker_transaction_documents` still reads `92f8469918a08193d54504f9e9f52e33` (already deal-bound). `trx_agent_transaction_documents` (ALL) is still tenant-only beside the deal-bound `transaction_documents_party_*` policies.<br>**LR51:** transaction_documents 0, transaction_lenders 1, closing_checklist_items 0, transactions 2.<br>**LR52:** 1 `tc` seat, 0 `transaction_coordinators` rows, 0 `transaction_assignments` rows, 0 deals with a coordinator.<br>**LR54:** every USING / WITH CHECK expression of the OC-5-revised packet parses and name-resolves live, read as a WHERE clause. It admits 0 rows to a reader with no `auth.uid()`. | R-4 |
| Four portal seed seats (16) | **NOT MET — OWNER-HELD** (ready to fix) | **LR47:** 4 `contact` seats (…0013–…0016), tenant `b0000000-…-0001`, all active and all `linked_to_contact = false`. Each has exactly 1 same-tenant, same-email, unlinked contact and 0 other-tenant matches. 15 seed ids in all. | R-6 |
| Staged SQL denied until owner approval (17) | **MET in the repository** | Unchanged from §1. `scripts/wave159-b-guard.ts` re-ran green: 37 passed, 0 failed. The database side is unchanged (LR50). | — |
| Applied-vs-file status of m1201, m1202, m1241, m1261, m1291, m1346 (18) | **MET for presence; owner ACCEPTANCE OWNER-HELD** | **LR50:** each of the six has its `schema_migrations` row (`20261203110923` … `20261203134223`). Each file's first line reads `APPLIED LIVE 2026-12-03 … AWAITING OWNER ACCEPTANCE`. They agree. | §3 (accept or roll back each) |
| m1347 / m1348 applied-vs-file | **NOT APPLIED — they agree** | **LR50:** 0 history rows for m1347 or m1348, and 0 rows newer than `20261203134223`. Both files' first line reads `OWNER SQL PACKET — NOT APPLIED — Wave 159`. | R-4, R-5 |
| m1346 opt-out provenance (19) | **NOT MET — OWNER-HELD** (m1347 staged) | **LR50:**<br>- `platform_suppression_list_source_brokerage_id_fkey` is ON DELETE SET NULL and validated.<br>- 0 of the two origin columns exist, and 0 of the two m1347 functions.<br>- Neither suppression table has a trigger.<br>- `anon` and `authenticated` hold TRUNCATE on the table, and `authenticated` holds DELETE.<br>- The tenant list (`contact_suppression_list`) still CASCADEs with its brokerage.<br>- 0 rows on both lists. | R-5 |
| Office scope at the database layer (OC-2) | **NOT MET — OWNER-HELD** (no packet; needs an office anchor first) | **LR49:**<br>- 0 policies name `location_id`, an office, `organization_members` or a managing broker. The positive control (`team_lead_id`, same finder) finds 8.<br>- `tenant_scope_facts` is SECURITY DEFINER with `search_path` pinned, and 0 policies use it.<br>**Finding:** `is_compliance_officer_role` is SECURITY DEFINER with **no `search_path` setting** and is used by 10 policies. | R-7 |
| Default TRUNCATE grants (hardening) | **NOT MET — OWNER-HELD** (finding; no packet) | **LR51:** `anon` holds TRUNCATE on 809 of 813 public tables, and `authenticated` on 810. 0 public function bodies name TRUNCATE. `public` has 4 RESTRICTIVE policies, all `*_delete_needs_write_role`. | R-8 |
| Two-tenant / two-principal live checks | **NOT RUN** | They need real sessions or `SET ROLE`, which are outside the read-only exception. | §6 item 7 |
| **SECURITY READBACK GREEN (G159-R2)** | **NOT MET** | Rows 13, 14, 15, 16 and 19 are NOT MET, and the two-tenant checks are NOT RUN. | All of the above |

### 8.2 Exact storage policy fingerprints (LR45, LR46)

`fp_full` is the first 12 hex digits of `md5(policyname || permissive || cmd || roles::text || qual || with_check)`. Every row below is PERMISSIVE and BUCKET-WIDE.

| Bucket | Policy (cmd, roles) → fp_full |
|---|---|
| agent-documents | auth read (SELECT, authenticated) `75be2336b120` · auth update (UPDATE) `a0267c06c971` · auth upload (INSERT) `9c29b8818aa1` |
| brokerage-forms | auth delete `54880317fe3f` · auth read `cd1f25515ac4` · auth update `d443a9828053` · auth upload `624ba27c1364` |
| client-documents | auth delete `517191df765c` · auth read `3ded6b032ba1` · auth update `2ae952af1005` · auth upload `735945b6233c` |
| offer-documents | auth delete `1fa42fced8b3` · auth read `0307ac0c9f21` · auth update `7bde916c70b4` · auth upload `2b828f8014fc` |
| transaction-documents | auth delete `8780e3eb943e` · auth read `f8101f8cfb16` · auth update `f61e12ea3d24` · auth upload `b18225c77a51` |
| listing-media | Agents can delete `512775cf5786` · Agents can update `5afaadb64f3b` · Agents can upload `b24b5e7a56b8` · Public can read (public) `5211810a6637` |

**The whole storage.objects policy set (39 policies)** fingerprints to `053b80074c5ead76b923c77888605197`. That is md5 over every policy's name, permissive, cmd, roles, qual and with_check, ordered by name in C collation (LR46). Any change to any storage policy changes this one value, so an AFTER readback compares one string.

### 8.3 Generated schema caches — NO regeneration needed

Live and every cache agree: 0 tables, 0 columns, 0 CHECK values and 0 FK edges are present on one side only (LR33, LR34, LR38). The method is a per-first-letter md5 bucket comparison, which pulls no data.
- **Positive control:** dropping `agents` from bucket `a` changed the hash (LR34).
- **Vocabulary positive control:** a looser CHECK shape flagged two jsonb-path CHECKs that the repo rule (`parseCheckVocabulary`) deliberately excludes (LR35–LR37).

Detail and blind spots are in the digest, §3. If a later migration does change the schema, the integrator regenerates by piping the header SQL's JSON into each generator (`npm run schema:regen`). Never hand-edit a cache.

| Cache | Generator | Header SQL |
|---|---|---|
| `scripts/schema-snapshot.ts` and `scripts/live-tables.ts` | `scripts/generate-schema-snapshot.ts` (`schema:regen:snapshot`) | lines 17–19: `SELECT json_object_agg(table_name, cols) … FROM information_schema.columns WHERE table_schema='public' GROUP BY table_name` |
| `scripts/check-vocabularies.ts` | `scripts/generate-check-vocabularies.ts` (`schema:regen:vocabularies`) | lines 20–29: `jsonb_agg` of (table, column, name, def) from `pg_constraint` `contype='c'`, `relkind='r'`, public |
| `scripts/schema-fk-map.ts` | `scripts/generate-schema-fk-map.ts` (`schema:regen:fk-map`) | lines 20–33: `jsonb_agg` of (src_table, src_col, tgt_table, name) from `pg_constraint` `contype='f'`, public → public |

### 8.4 The schema-digest reads, 2026-12-07 (LR32–LR44)

These read schema and counts only. The digest that other lanes build against records each one with what it showed: `$S/wave159/live/LIVE-SCHEMA-DIGEST-2026-12-07.md` §9, where `$S` is the Wave 159 scratch directory.

| Read | UTC | What |
|---|---|---|
| LR32 | 17:47:31Z | reader; counts of tables, columns, policies, CHECKs, FKs and buckets; the 12 newest migration versions |
| LR33 | 17:48:25Z | bucket hashes for live-tables and the snapshot, compared with the caches |
| LR34 | 17:49:18Z | bucket hashes for vocabularies and FKs, with the positive control |
| LR35–LR38 | 17:50:30Z–17:51:02Z | the vocabulary-shape follow-up (two jsonb-path CHECKs) |
| LR39–LR44 | 17:51:25Z–17:53:11Z | contacts and leads vocabularies; leadership, owner and office anchors; agreements; campaign purpose; consent; audio brief; voice consent |

### 8.5 What this section does NOT claim
- No query ran as a real seat. All policy behaviour is read from policy TEXT.
- LR54 proves the m1348 text parses and resolves live. It does not prove what a `tc` or agent session is admitted. That is the owner-run two-tenant test.
- **G159-03 is OWNER-HELD, not PASS.** The readback itself earns PASS—LIVE READ. The gate needs the owner's SQL applied and read back, plus two-principal tests.

---

## Appendix A — every LIVE READ, verbatim (2026-12-04 UTC)
# Lane 159B — LIVE READ log (project hrvaqgvukzxfskkcrwbt; mcp__Supabase__execute_sql; one SELECT per call; catalogs/metadata/counts only)

## LR01 — LIVE READ 2026-12-04T16:50:03Z
```sql
SELECT b.id, b.public, (SELECT count(*) FROM storage.objects o WHERE o.bucket_id = b.id) AS objects FROM storage.buckets b ORDER BY b.public, b.id
```
Result: agent-documents f 0 · brokerage-forms f 0 · client-documents f 0 · documents f 0 · offer-documents f 0 · transaction-documents f 0 · agent-media t 0 · brokerage-assets t 0 · business-cards t 0 · listing-media t 0 · media t 0 · video-assets t 0 (12 buckets, 0 objects anywhere)

## LR02 — LIVE READ 2026-12-04T16:50:17Z (OWNER-SQL §K Q4, with permissive + qual/with_check added)
```sql
SELECT policyname, permissive, cmd, roles::text AS roles, CASE WHEN coalesce(qual,'') ~ '^\(bucket_id = ''[a-z-]+''::text\)$' OR coalesce(with_check,'') ~ '^\(bucket_id = ''[a-z-]+''::text\)$' THEN 'BUCKET-WIDE' WHEN policyname ~ ' owner (read|upload|update|delete)$' THEN 'owner' ELSE 'other' END AS class, qual, with_check FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects' ORDER BY class, policyname
```
Result: 39 rows, ALL `PERMISSIVE` (0 RESTRICTIVE). 36 BUCKET-WIDE, 0 owner, 3 other (`Brokerage members can {delete,update,upload} assets`, brokerage-assets, first folder = caller's users.brokerage_id).
Bucket-wide rows on the five private buckets (role `authenticated`, predicate is only `bucket_id = '<b>'`):
- agent-documents: `auth read` (SELECT), `auth update` (UPDATE), `auth upload` (INSERT) — 3
- brokerage-forms: `auth delete`, `auth read`, `auth update`, `auth upload` — 4
- client-documents: `auth delete`, `auth read`, `auth update`, `auth upload` — 4
- offer-documents: `auth delete`, `auth read`, `auth update`, `auth upload` — 4
- transaction-documents: `auth delete`, `auth read`, `auth update`, `auth upload` — 4
listing-media: `Agents can upload listing media` (INSERT, authenticated, with_check `(bucket_id = 'listing-media'::text)`), `Agents can update listing media` (UPDATE, qual same), `Agents can delete listing media` (DELETE, qual same), `Public can read listing media` (SELECT, public) — 4 PERMISSIVE, 0 RESTRICTIVE.
No policy names `documents` (the sixth private bucket) → service_only.
Other bucket-wide rows (public buckets): agent-media ×4 (public read + auth delete/update/upload), business-cards ×4, media ×4, brokerage-assets public read ×1.

## LR03 — LIVE READ 2026-12-04T16:50:34Z (OWNER-SQL §K Q5 / §N.1b counts + listing-media counts; positive control for the regex)
```sql
SELECT count(*) AS total_policies, count(*) FILTER (WHERE permissive = 'RESTRICTIVE') AS restrictive, count(*) FILTER (WHERE qual ~ '^\(bucket_id = ''(brokerage-forms|client-documents|offer-documents|transaction-documents|agent-documents)''::text\)$' OR with_check ~ '^\(bucket_id = ''(brokerage-forms|client-documents|offer-documents|transaction-documents|agent-documents)''::text\)$') AS bucket_wide_on_five, count(*) FILTER (WHERE policyname ~ '^(brokerage-forms|client-documents|transaction-documents|agent-documents) owner ') AS owner_policies, count(*) FILTER (WHERE policyname LIKE 'listing-media tenant listing folder%') AS listing_media_restrictive_named, count(*) FILTER (WHERE coalesce(qual,'') ILIKE '%listing-media%' OR coalesce(with_check,'') ILIKE '%listing-media%') AS listing_media_rows FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
```
Result: total_policies 39 · restrictive 0 · bucket_wide_on_five 19 · owner_policies 0 · listing_media_restrictive_named 0 · listing_media_rows 4.
Positive control: bucket_wide_on_five = 19 equals the 2026-11-03 live count while the buckets are still open, so the regex is not blind (and LR02 lists the same 19 rows by name).

## LR04 — LIVE READ 2026-12-04T16:50:47Z (§R.6 Before read, WAVE156-R6 packet §6 step 2, with qual + an md5 of name||cmd||qual||with_check)
```sql
select tablename, policyname, cmd, permissive, roles::text as roles, qual, with_check, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) as fp from pg_policies where schemaname = 'public' and tablename in ('transaction_participants', 'transaction_deadlines', 'transaction_title_escrow', 'transaction_repair_negotiations', 'transaction_timeline') order by 1, 2
```
Result: 10 rows, every one ALL / PERMISSIVE / {public}.
- every `trx_agent_<t>`: qual = `transaction_id IN (SELECT transactions.id FROM transactions WHERE agent_id|buyer_agent_id|seller_agent_id IN (SELECT agents.id FROM agents WHERE agents.user_id = auth.uid()))`; **with_check = `(brokerage_id = current_user_brokerage_id())`** (tenant only — the deal is not named).
- every `trx_broker_<t>`: qual = with_check = `((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker','admin','super_admin','tc'])))`.
- fp (this lane's own md5 formula, not the packet's): deadlines agent ac0db877… broker 583818b2…; participants agent 98db089f… broker ea83eb6d…; repair_negotiations agent 95d795ca… broker 7f6df21c…; timeline agent 24b95275… broker 5b962ab6…; title_escrow agent 22a6fca6… broker 53e567ac….
Verdict: the text is byte-for-byte the packet's §2 BEFORE text → §R.6 is NOT applied.

## LR05 — LIVE READ 2026-12-04T16:51:00Z (§R.6 table state)
```sql
select c.relname, c.relrowsecurity, c.relforcerowsecurity, (select count(*) from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies, has_table_privilege('authenticated', c.oid, 'INSERT') as authenticated_may_insert, c.reltuples::bigint as est_rows from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relname in ('transaction_participants','transaction_deadlines','transaction_title_escrow','transaction_repair_negotiations','transaction_timeline') order by 1
```
Result: all five: relrowsecurity true, relforcerowsecurity false, policies 2, authenticated_may_insert true, reltuples -1 (never analyzed; exact counts in LR06).

## LR06 — LIVE READ 2026-12-04T16:51:09Z (row COUNTS only)
```sql
select (select count(*) from public.transaction_participants) as participants, (select count(*) from public.transaction_deadlines) as deadlines, (select count(*) from public.transaction_title_escrow) as title_escrow, (select count(*) from public.transaction_repair_negotiations) as repair_negotiations, (select count(*) from public.transaction_timeline) as timeline, (select count(*) from public.transactions) as transactions, (select count(*) from public.deal_mobility_cases) as deal_mobility_cases, (select count(*) from public.seller_intakes) as seller_intakes, (select count(*) from public.agent_voice_consents) as agent_voice_consents, (select count(*) from public.platform_contract_templates) as platform_contract_templates, (select count(*) from public.platform_suppression_list) as platform_suppression_list, (select count(*) from public.platform_suppression_list where source_brokerage_id is not null) as psl_with_source, (select count(*) from public.brokerages) as brokerages
```
Result: participants 0 · deadlines 0 · title_escrow 0 · repair_negotiations 0 · timeline 0 · transactions 2 · deal_mobility_cases 0 · seller_intakes 0 · agent_voice_consents 0 · platform_contract_templates 0 · platform_suppression_list 0 · psl_with_source 0 · brokerages 2.

## LR07 — LIVE READ 2026-12-04T16:51:28Z (OWNER-SQL §I census, ids/type/role/tenant/linkage only; email used only inside a count, never selected)
```sql
SELECT u.id, u.user_type, u.platform_role, u.brokerage_id, u.status, EXISTS (SELECT 1 FROM public.contacts c WHERE c.contact_user_id = u.id) AS linked_to_contact, (SELECT count(*) FROM public.contacts c WHERE c.brokerage_id = u.brokerage_id AND c.contact_user_id IS NULL AND lower(c.email) = lower(u.email)) AS same_tenant_same_email_unlinked_contacts FROM public.users u WHERE u.user_type = 'contact' ORDER BY u.id
```
Result: 4 rows (every `users` row typed contact):
| id | user_type | platform_role | brokerage_id | status | linked_to_contact | same-tenant same-email unlinked contacts |
|---|---|---|---|---|---|---|
| a0000000-0000-0000-0000-000000000013 | contact | null | b0000000-0000-0000-0000-000000000001 | active | false | 1 |
| a0000000-0000-0000-0000-000000000014 | contact | null | b0000000-0000-0000-0000-000000000001 | active | false | 1 |
| a0000000-0000-0000-0000-000000000015 | contact | null | b0000000-0000-0000-0000-000000000001 | active | false | 1 |
| a0000000-0000-0000-0000-000000000016 | contact | null | b0000000-0000-0000-0000-000000000001 | active | false | 1 |

## LR08 — LIVE READ 2026-12-04T16:51:46Z (OWNER-SQL §K Q8 drift guard; count only)
```sql
WITH seed_link(user_id, contact_id) AS (VALUES ('a0000000-0000-0000-0000-000000000013'::uuid, '50000000-0000-0000-0000-000000000001'::uuid), ('a0000000-0000-0000-0000-000000000014'::uuid, '50000000-0000-0000-0000-000000000002'::uuid), ('a0000000-0000-0000-0000-000000000015'::uuid, '50000000-0000-0000-0000-000000000003'::uuid), ('a0000000-0000-0000-0000-000000000016'::uuid, '50000000-0000-0000-0000-000000000004'::uuid)) SELECT count(*) AS ok_pairs FROM seed_link l JOIN public.users u ON u.id = l.user_id AND u.user_type = 'contact' JOIN public.contacts c ON c.id = l.contact_id AND c.brokerage_id = u.brokerage_id AND lower(c.email) = lower(u.email) AND c.contact_user_id IS NULL WHERE NOT EXISTS (SELECT 1 FROM public.contacts x WHERE x.contact_user_id = u.id)
```
Result: ok_pairs = 4 (the §I Remediation A pairings have not drifted).

## LR09 — LIVE READ 2026-12-04T16:51:58Z (migration history since 2026-11-25)
```sql
SELECT version, name FROM supabase_migrations.schema_migrations WHERE version >= '20261125' OR name ~* '^m?(1[12][0-9][0-9]|13[0-9][0-9])' ORDER BY version
```
Result: 24 rows. Wave 158 (2026-12-03): 20261203110923 m1201_deal_mobility_cases · 20261203111234 m1202_deal_mobility_waits_on_the_destination_compliance_gate · 20261203111300 m1241_one_seller_intake_per_seller_asked_at_booking_every_answer_with_provenance · 20261203111316 m1261_a_cloned_voice_consent_names_its_provider_challenge_uses_and_expiry · 20261203111321 m1291_a_consent_wording_version_is_approved_as_a_template_row_before_it_goes_live · 20261203134223 m1346_the_do_not_contact_list_names_a_real_brokerage_or_none. Nothing recorded after 20261203134223 (no row dated 2026-12-04). Wave 157: m1115, m1120, m1125, m1180, m1185 (20261130), m1190 (20261201). Earlier: m1001, m1003, m1011, m1019, m1005, m1010, m1006, m1012, m1035, m1066, m1036, m1030 (20261125).

## LR10 — LIVE READ 2026-12-04T16:52:10Z (object presence for the Wave 158 tables)
```sql
SELECT c.relname, c.relrowsecurity, (SELECT count(*) FROM information_schema.columns ic WHERE ic.table_schema = 'public' AND ic.table_name = c.relname) AS columns, (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'c') AS checks, (SELECT count(*) FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'f') AS fks, (SELECT count(*) FROM pg_index i WHERE i.indrelid = c.oid) AS indexes, (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies, (SELECT count(*) FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal) AS triggers FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname IN ('deal_mobility_cases','seller_intakes','agent_voice_consents','platform_contract_templates','platform_suppression_list') ORDER BY 1
```
Result:
| table | rls | columns | checks | fks | indexes | policies | triggers |
|---|---|---|---|---|---|---|---|
| agent_voice_consents | t | 29 | 11 | 5 | 4 | 1 | 0 |
| deal_mobility_cases | t | 23 | 6 | 9 | 6 | 2 | 1 |
| platform_contract_templates | t | 18 | 4 | 3 | 2 | 4 | 0 |
| platform_suppression_list | t | 10 | 1 | 1 | 6 | 4 | 0 |
| seller_intakes | t | 14 | 5 | 5 | 4 | 2 | 0 |

## LR11 — LIVE READ 2026-12-04T16:52:23Z (the m1202 / m1291 / m1346 objects themselves)
```sql
SELECT 'constraint' AS kind, c.relname AS tbl, k.conname AS name, pg_get_constraintdef(k.oid) AS def, k.convalidated AS validated FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND ((c.relname = 'platform_suppression_list') OR (c.relname = 'platform_contract_templates' AND k.contype = 'c') OR (c.relname = 'deal_mobility_cases' AND k.contype = 'c' AND pg_get_constraintdef(k.oid) ILIKE '%status%')) UNION ALL SELECT 'index', i.tablename, i.indexname, i.indexdef, NULL FROM pg_indexes i WHERE i.schemaname = 'public' AND i.tablename IN ('platform_suppression_list','deal_mobility_cases') ORDER BY 1, 2, 3
```
Result (constraints):
- deal_mobility_cases_status_check: `CHECK ((status = ANY (ARRAY['open','held','awaiting_destination_compliance','executed','retained','reconcile_required'])))` validated
- deal_mobility_cases_executed_has_target: `CHECK (((status <> 'executed') OR (target_transaction_id IS NOT NULL)))`
- platform_contract_templates_contract_type_check: `CHECK ((contract_type = ANY (ARRAY['subscription_agreement','privacy_notice','consent_wording'])))` validated
- platform_contract_templates_active_is_approved, _approval_status_check (`draft`,`approved`), _body_present
- platform_suppression_list_source_brokerage_id_fkey: `FOREIGN KEY (source_brokerage_id) REFERENCES brokerages(id) ON DELETE SET NULL` validated true
- platform_suppression_list_pkey; platform_suppression_list_reason_check (`explicit_opt_out`,`tcpa_violation`,`federal_dnc`,`spam_complaint`,`litigator`,`manual_admin`)

Result (indexes):
- deal_mobility_cases_one_live_per_source: UNIQUE (source_transaction_id) WHERE status IN ('open','held','awaiting_destination_compliance','executed','reconcile_required')
- deal_mobility_cases_one_case_per_target, _pkey, _source_status_idx, _subject_idx, _target_status_idx (6 total)
- platform_suppression_list_source_brokerage_idx: (source_brokerage_id) WHERE source_brokerage_id IS NOT NULL
- idx_suppression_email, idx_suppression_phone, uq_suppression_email (UNIQUE on email where not null), uq_suppression_phone (UNIQUE on the phone column where not null), _pkey (6 total)

## LR12 — LIVE READ 2026-12-04T16:52:36Z (platform_suppression_list shape: columns, policies, grants — no row selected)
```sql
SELECT 'column' AS kind, column_name AS name, data_type || CASE WHEN is_nullable = 'NO' THEN ' not null' ELSE '' END || coalesce(' default ' || column_default, '') AS detail FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_suppression_list' UNION ALL SELECT 'policy', policyname, permissive || ' ' || cmd || ' ' || roles::text || ' USING ' || coalesce(qual, '-') || ' CHECK ' || coalesce(with_check, '-') FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_suppression_list' UNION ALL SELECT 'grant', grantee, string_agg(privilege_type, ',' ORDER BY privilege_type) FROM information_schema.role_table_grants WHERE table_schema = 'public' AND table_name = 'platform_suppression_list' GROUP BY grantee ORDER BY 1, 2
```
Result: 10 columns — id uuid not null default gen_random_uuid(), email text, phone_digits text, reason text not null, source_brokerage_id uuid, source_contact_id uuid, source_lead_id uuid, added_by_user_id uuid, notes text, created_at timestamptz default now().
Policies (4, all PERMISSIVE, role public): psl_select_p SELECT USING is_platform_admin(); psl_ins_p INSERT CHECK is_platform_admin(); psl_upd_p UPDATE USING/CHECK is_platform_admin(); psl_del_p DELETE USING is_platform_admin().
Grants: anon, authenticated, postgres, service_role each hold DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE (row security narrows anon/authenticated to platform admins; service_role bypasses it).
Note: the table has NO trigger (LR10) and its UPDATE/DELETE policies admit a platform admin — so an opt-out row is today mutable and deletable by a platform-admin session and by the service role. Nothing in the database makes it append-only.

## LR13 — LIVE READ 2026-12-04T16:54:09Z (the 87 tables named by the 123 RLS_DECIDES rows: existence, row security, policy counts, grants)
```sql
WITH t(name) AS (SELECT unnest(ARRAY['activities','agent_certifications','agent_commissions','agent_earnings','agent_monthly_earnings','agent_onboarding','agent_quiz_attempts','agent_reviews','agent_step_completions','agents','ai_search_citation_observations','ai_search_landing_citation_observations','ai_video_projects','automation_logs','brokerage_earnings','brokerage_intelligence_insights','brokerage_p_l','business_expenses','calendar_events','calendar_provider_accounts','calendar_sync_logs','calendar_sync_mappings','campaign_calendar','client_portal_activity','client_portal_messages','closing_checklist_items','closing_disclosure_agreement','closing_disclosure_agreement_revisions','compliance_events','compliance_flags','contact_notes','contacts','conversation_insights','conversation_intelligence','conversations','credit_accounts','documents','fatigue_alerts','lead_scraping_markets','leads','learning_assignments','lifecycle_events','listing_agreements','listing_stage_history','listings','marketing_asset_qr_links','marketing_assets','marketing_campaign_comments','marketing_campaign_tasks','marketing_campaigns','messages','negotiation_strategies','newsletter_brokers_templates','notifications','offers','podcast_distribution_channels','property_interests','qr_codes','qr_scan_events','recruiting_analytics','recruiting_costs','recruiting_roi','referrals','review_requests','showings','social_media_analytics','social_posts','tasks','team_cap_tracking','team_members','teams','tenant_safety_findings','tours','transaction_assignments','transaction_coordinators','transaction_deadlines','transaction_documents','transaction_lenders','transaction_milestones','transaction_title_escrow','transactions','vendor_bookings','vendors','video_engagement_events','video_performance_tracking','workflow_automations','workflow_runs'])) SELECT t.name, c.relkind, c.relrowsecurity AS rls, c.relforcerowsecurity AS forced, (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.name) AS policies, (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.name AND p.permissive = 'RESTRICTIVE') AS restrictive, has_table_privilege('authenticated', c.oid, 'SELECT') AS auth_select, has_table_privilege('authenticated', c.oid, 'INSERT') AS auth_insert FROM t LEFT JOIN pg_class c ON c.relname = t.name AND c.relnamespace = 'public'::regnamespace ORDER BY 1
```
Result: all 87 exist as ordinary tables (relkind r), every one has row security ON, none FORCED, `authenticated` holds SELECT and INSERT on all 87.
Policy counts: activities 8 · agent_certifications 3 · agent_commissions 4 · agent_earnings 4 · agent_monthly_earnings 4 · agent_onboarding 4 · agent_quiz_attempts 4 · agent_reviews 2 · agent_step_completions 1 · agents 4 · **ai_search_citation_observations 0** (row security on, no policy → every session read returns 0 rows) · ai_search_landing_citation_observations 1 · ai_video_projects 4 · automation_logs 4 · brokerage_earnings 4 · brokerage_intelligence_insights 2 · brokerage_p_l 4 · business_expenses 2 (**1 RESTRICTIVE** — the only restrictive policy among the 87) · calendar_events 4 · calendar_provider_accounts 4 · calendar_sync_logs 4 · calendar_sync_mappings 4 · campaign_calendar 1 · client_portal_activity 4 · client_portal_messages 4 · closing_checklist_items 2 · closing_disclosure_agreement 6 · closing_disclosure_agreement_revisions 2 · compliance_events 4 · compliance_flags 3 · contact_notes 4 · contacts 16 · conversation_insights 3 · conversation_intelligence 4 · conversations 4 · credit_accounts 4 · documents 5 · fatigue_alerts 1 · lead_scraping_markets 2 · leads 4 · learning_assignments 2 · lifecycle_events 3 · listing_agreements 4 · listing_stage_history 4 · listings 15 · marketing_asset_qr_links 1 · marketing_assets 1 · marketing_campaign_comments 1 · marketing_campaign_tasks 1 · marketing_campaigns 3 · messages 1 · negotiation_strategies 4 · newsletter_brokers_templates 4 · notifications 4 · offers 5 · podcast_distribution_channels 1 · property_interests 4 · qr_codes 4 · qr_scan_events 4 · recruiting_analytics 4 · recruiting_costs 4 · recruiting_roi 4 · referrals 4 · review_requests 1 · showings 4 · social_media_analytics 4 · social_posts 4 · tasks 4 · team_cap_tracking 4 · team_members 4 · teams 4 · tenant_safety_findings 2 · tours 2 · transaction_assignments 1 · transaction_coordinators 1 · transaction_deadlines 2 · transaction_documents 4 · transaction_lenders 2 · transaction_milestones 4 · transaction_title_escrow 2 · transactions 8 · vendor_bookings 3 · vendors 4 · video_engagement_events 1 · video_performance_tracking 1 · workflow_automations 1 · workflow_runs 4. Total 301 policies.

## LR14 — LIVE READ 2026-12-04T16:54:43Z (policy text, group 1 of 5: 17 tables)
```sql
SELECT tablename AS t, policyname AS p, cmd, CASE WHEN permissive = 'RESTRICTIVE' THEN 'R' ELSE 'P' END AS k, roles::text AS r, regexp_replace(coalesce(qual,'-'), '\s+', ' ', 'g') AS u, regexp_replace(coalesce(with_check,'-'), '\s+', ' ', 'g') AS c FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('activities','agent_certifications','agent_commissions','agent_earnings','agent_monthly_earnings','agent_onboarding','agent_quiz_attempts','agent_reviews','agent_step_completions','agents','ai_search_landing_citation_observations','ai_video_projects','automation_logs','brokerage_earnings','brokerage_intelligence_insights','brokerage_p_l','business_expenses') ORDER BY 1, 2
```
Result (58 rows; P = permissive, R = restrictive; USING / CHECK whitespace-collapsed):
- activities: `activities_select_own` SELECT USING agent_id IN (agents of auth.uid()); **`activities_tenant_select` SELECT USING brokerage_id = current_user_brokerage_id()**; `activities_tenant_update` UPDATE USING/CHECK tenant; `activities_tenant_delete` DELETE USING tenant; `activities_tenant_insert` INSERT CHECK tenant AND is_tenant_staff_seat(); `activities_insert_own` INSERT CHECK own agent AND tenant; `activities_update_own`, `activities_delete_own` (own agent).
- agent_certifications: `Agent certifications viewable by owner or admin` SELECT is_platform_admin() OR agent_id = current_user_agent_id() OR (is_brokerage_admin() AND has_brokerage_access(brokerage_id)); `agent_certifications_all` ALL USING own agent OR brokerage_id IN (caller's brokerage when user_type IN ('admin','broker')); **`agent_certifications_brokerage_isolation` ALL USING brokerage_id = current_user_brokerage_id()** (CHECK none → USING doubles as CHECK).
- agent_commissions: `_tenant_select` SELECT can_read_tenant_financials() OR (is_brokerage_finance_admin() AND has_brokerage_access(brokerage_id)) OR (has_brokerage_access(brokerage_id) AND agent_team_id(agent_id) IS NOT NULL AND agent_team_id(agent_id) = current_user_led_team_id()) OR (is_agent_role() AND agent_id = current_user_agent_id()); `_tenant_insert/_update/_delete` is_platform_admin() OR (is_brokerage_finance_admin() AND has_brokerage_access(brokerage_id)).
- agent_earnings: `_tenant_select` can_read_tenant_financials() OR (has_brokerage_access(brokerage_id) AND can_read_agent_books(agent_id)); insert/update/delete: platform admin OR (has_brokerage_access AND (finance admin OR own agent)).
- agent_monthly_earnings: `ame_select` same shape as agent_earnings select; `ame_insert`/`ame_update` platform OR (has_brokerage_access AND (finance admin OR own agent)); `ame_delete` is_platform_admin().
- agent_onboarding / agent_quiz_attempts: `_tenant_select`/`_tenant_update`/`_tenant_delete` brokerage_id = current_user_brokerage_id(); `_tenant_insert` tenant AND is_tenant_staff_seat().
- agent_reviews: `agent_reviews_brokerage_isolation` ALL USING tenant; `agent_reviews_pol` ALL USING/CHECK tenant.
- agent_step_completions: `agent_step_completions_brokerage_isolation` ALL USING tenant.
- agents: `agents_read_brokerage` SELECT tenant AND caller user_type IN ('agent','broker','broker_owner','admin','tc','transaction_coordinator','team_lead','team_leader','compliance_officer','compliance_manager','isa','lender','vendor'); `agents_read_own` SELECT user_id = auth.uid(); `agents_update_own` UPDATE own; `agents_insert_own` INSERT CHECK user_id = auth.uid().
- ai_search_landing_citation_observations: `_tenant_select` SELECT brokerage_id IS NULL OR tenant.
- ai_video_projects: `_tenant_select/_update/_delete` brokerage_id IS NULL OR tenant; `_tenant_insert` that AND is_tenant_staff_seat().
- automation_logs: `automation_logs_select` is_platform_admin() OR user_id = auth.uid() OR (brokerage_id IS NOT NULL AND has_brokerage_access(brokerage_id)); **`automation_logs_insert` INSERT {authenticated} CHECK `true`**; update/delete is_platform_admin().
- brokerage_earnings / brokerage_p_l: `_tenant_select` can_read_tenant_financials() OR (has_brokerage_access(brokerage_id) AND can_read_brokerage_books()); insert/update/delete platform OR (has_brokerage_access AND is_brokerage_finance_admin()).
- brokerage_intelligence_insights: `bii_admin_select` SELECT tenant AND current_user_type() IN ('broker','broker_admin','admin','team_lead'); `bii_admin_update` UPDATE USING tenant AND type IN ('broker','broker_admin','admin'), CHECK tenant.
- business_expenses: `business_expenses_tenant` ALL P USING can_read_tenant_financials() OR (has_brokerage_access AND can_read_agent_books(agent_id)), CHECK platform OR (has_brokerage_access AND (finance admin OR own agent)); `business_expenses_delete_needs_write_role` DELETE **R** USING platform OR (has_brokerage_access AND is_tenant_staff()).

## LR15 — LIVE READ 2026-12-04T16:55:17Z (policy text, group 2 of 5: 19 tables)
```sql
SELECT tablename AS t, policyname AS p, cmd, CASE WHEN permissive = 'RESTRICTIVE' THEN 'R' ELSE 'P' END AS k, roles::text AS r, regexp_replace(coalesce(qual,'-'), '\s+', ' ', 'g') AS u, regexp_replace(coalesce(with_check,'-'), '\s+', ' ', 'g') AS c FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('calendar_events','calendar_provider_accounts','calendar_sync_logs','calendar_sync_mappings','campaign_calendar','client_portal_activity','client_portal_messages','closing_checklist_items','closing_disclosure_agreement','closing_disclosure_agreement_revisions','compliance_events','compliance_flags','contact_notes','conversation_insights','conversation_intelligence','conversations','credit_accounts','documents','fatigue_alerts') ORDER BY 1, 2
```
Result (64 rows, all PERMISSIVE):
- calendar_events / calendar_sync_logs / calendar_sync_mappings: `_tenant_select`/`_update`/`_delete` brokerage_id = current_user_brokerage_id(); `_tenant_insert` tenant AND is_tenant_staff_seat().
- calendar_provider_accounts: all four commands tenant AND is_tenant_staff_seat().
- campaign_calendar: `brok_campaign_calendar` ALL USING/CHECK tenant.
- client_portal_activity: select is_platform_admin() OR (is_lead_visible_role() AND has_brokerage_access(brokerage_id)) OR (is_agent_role() AND agent_id = current_user_agent_id()) OR the contact's own portal seat; insert platform OR AI-ISA system in tenant OR tenant + contact in tenant OR own contact; update/delete platform OR (is_brokerage_admin() AND has_brokerage_access).
- client_portal_messages: select/update/delete tenant; insert tenant AND (is_tenant_staff_seat() OR is_self_contact(contact_id) OR has_vendor_seat()).
- closing_checklist_items: `trx_agent_closing_checklist_items` ALL USING agent on the deal, CHECK tenant only; `trx_broker_closing_checklist_items` ALL tenant AND type IN ('broker','admin','super_admin','tc') (the §R.6 shape, a sixth table not in the packet).
- closing_disclosure_agreement: `_tenant_select` can_read_tenant_financials() OR (has_brokerage_access(brokerage_id) AND can_read_agent_books(agent_id)); `_tenant_insert/_update/_delete` platform OR (has_brokerage_access AND (is_brokerage_finance_admin() OR agent_id = current_user_agent_id())); `_compliance_insert/_update` has_brokerage_access AND is_compliance_officer_role().
- closing_disclosure_agreement_revisions: `cda_revisions_select` platform staff OR (parent CDA in tenant AND caller type IN ('compliance_officer','admin','broker','broker_admin')) OR caller is the CDA's agent; `cda_revisions_insert` CHECK any signed-in users row (EXISTS users where id = auth.uid()).
- compliance_events: select/update/delete brokerage_id IS NULL OR tenant; insert that AND is_tenant_staff_seat().
- compliance_flags: `agent_read_own_compliance_flags` SELECT tenant AND (type IN ('broker','admin','compliance_officer') OR own agent OR user_id = auth.uid()); `broker_update_compliance_flags` UPDATE tenant AND type IN ('broker','admin','compliance_officer') (CHECK none); `agent_insert_compliance_flags` INSERT authenticated AND tenant.
- contact_notes: select platform OR has_brokerage_access(brokerage_id) OR the contact's own seat (non-private); insert platform OR brokerage_id IS NULL OR tenant; update/delete platform OR author OR (is_brokerage_admin() AND has_brokerage_access).
- conversation_insights: `Users can view insights for their conversations` SELECT own agent or own contacts; `conversation_insights_tenant` ALL brokerage_id IS NULL OR tenant; `System can insert insights` INSERT CHECK `true`.
- conversation_intelligence: `ci_select` platform OR has_brokerage_access(brokerage_id) OR own agent; `ci_insert` CHECK `true`; `ci_update` USING platform OR has_brokerage_access, CHECK `true`; `ci_delete` platform.
- conversations: select/update/delete brokerage_id IS NULL OR tenant; insert that AND is_tenant_staff_seat().
- credit_accounts: select (has_brokerage_access AND (can_read_brokerage_books() OR agent_id = auth.uid() OR the contact's agent is the caller)) OR is_current_user_lender_for_contact(contact_id); insert/update/delete has_brokerage_access AND (finance admin OR agent_id = auth.uid() OR contact's agent is caller).
- documents: select tenant AND (is_tenant_staff_seat() OR own contact OR assigned vendor on the deal); insert/update/delete tenant AND is_tenant_staff_seat(); `service_role_documents` ALL {service_role} true.
- fatigue_alerts: `fatigue_alerts_access` ALL USING agent_user_id = auth.uid() OR contact led-team subquery OR tenant when type IN ('broker','admin') OR platform_role = 'super_admin'.

## LR16 — LIVE READ 2026-12-04T16:55:46Z (policy text, group 3 of 5: 14 tables)
```sql
SELECT tablename AS t, policyname AS p, cmd, CASE WHEN permissive = 'RESTRICTIVE' THEN 'R' ELSE 'P' END AS k, roles::text AS r, regexp_replace(coalesce(qual,'-'), '\s+', ' ', 'g') AS u, regexp_replace(coalesce(with_check,'-'), '\s+', ' ', 'g') AS c FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('contacts','lead_scraping_markets','leads','learning_assignments','lifecycle_events','listing_agreements','listing_stage_history','listings','marketing_asset_qr_links','marketing_assets','marketing_campaign_comments','marketing_campaign_tasks','marketing_campaigns','messages') ORDER BY 1, 2
```
Result (57 rows, all PERMISSIVE):
- contacts (16): `agent_read_own_contacts` SELECT type='agent' AND agent_id = caller's agents.id; `agent_insert_own_contacts`/`agent_update_own_contacts` (own); `broker_read_brokerage_contacts`/`broker_update_brokerage_contacts`/`broker_delete_brokerage_contacts`/`broker_insert_contacts` type IN ('broker','broker_owner') AND caller's tenant (UPDATE has no CHECK); `compliance_read_brokerage_contacts` tenant AND type IN ('compliance_officer','compliance_manager'); `tc_read_brokerage_contacts` tenant AND type IN ('tc','transaction_coordinator'); `team_lead_read_team_contacts` tenant AND (is_tenant_principal_team_lead() OR (caller leads a live team of the tenant [teams.team_lead_id = auth.uid()] AND (team_id IN led teams OR agent_id IN own/led-team agents OR agent_id IN active team_members of led teams))); `contact_read_self` type='contact' AND contact_user_id = auth.uid(); `contacts_vendor_scoped_read` type='vendor' AND vendor_has_contact_access(id); `platform_admin_{read,insert,update,delete}_contacts` is_platform_admin(). **No `admin` / `broker_admin` / `isa` read policy: those seats read no contact through the session client.**
- lead_scraping_markets: `lead_scraping_markets_brokerage_isolation` ALL USING tenant; `scraping_markets_pol` ALL USING/CHECK tenant.
- leads: select platform OR (is_lead_visible_role() AND has_brokerage_access); insert platform OR AI-ISA system in tenant OR lead-visible role in tenant; update same shape; delete platform OR (is_brokerage_admin() AND has_brokerage_access).
- learning_assignments: `la_agent_self` SELECT own (agent_user_id / staff_user_id / own contact) OR (tenant AND current_user_type() IN ('broker','broker_admin','admin','team_lead')); `la_self_update` own AND has_brokerage_access.
- lifecycle_events: `le_brokerage_select` / `le_brokerage_insert` brokerage_id = caller's users.brokerage_id; `le_service_all` auth.role() = 'service_role'.
- listing_agreements: select/update/delete tenant; insert tenant AND is_tenant_staff_seat().
- listing_stage_history: select/update/delete brokerage_id IS NULL OR tenant; insert that AND is_tenant_staff_seat().
- listings (15): **`agent_read_own_listings` SELECT type='agent' AND brokerage_id = caller's tenant (the name says own; the predicate is the whole tenant)**; `agent_update_own_listings`/`agent_delete_own_listings`/`agent_insert_own_listings` own agent; `broker_{read,update,delete,insert}_brokerage_listings` type IN ('broker','broker_owner') AND tenant; `compliance_read_brokerage_listings` is_compliance_officer_role() AND has_brokerage_access; `tc_read_brokerage_listings` is_tc_role() AND has_brokerage_access; `team_leader_read_team_listings` current_user_led_team_id() IS NOT NULL AND has_brokerage_access AND agent_team_id(agent_id) = current_user_led_team_id(); `platform_admin_*_listings` is_platform_admin().
- marketing_asset_qr_links / marketing_assets / marketing_campaign_comments / marketing_campaign_tasks: one `brok_<table>` ALL USING/CHECK tenant each.
- marketing_campaigns: `brok_marketing_campaigns` ALL USING/CHECK tenant; `Agents can manage own campaigns` ALL USING agent_user_id = auth.uid() OR created_by = auth.uid() (no CHECK → USING applies to new rows); `Brokers can manage brokerage campaigns` ALL USING brokerage_id IN (user_role_assignments of the caller with role IN ('broker','admin','superadmin')).
- messages: `messages_tenant` ALL brokerage_id IS NULL OR tenant.

## LR17 — LIVE READ 2026-12-04T16:56:15Z (policy text, group 4 of 5: 17 tables)
```sql
SELECT tablename AS t, policyname AS p, cmd, CASE WHEN permissive = 'RESTRICTIVE' THEN 'R' ELSE 'P' END AS k, roles::text AS r, regexp_replace(coalesce(qual,'-'), '\s+', ' ', 'g') AS u, regexp_replace(coalesce(with_check,'-'), '\s+', ' ', 'g') AS c FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('negotiation_strategies','newsletter_brokers_templates','notifications','offers','podcast_distribution_channels','property_interests','qr_codes','qr_scan_events','recruiting_analytics','recruiting_costs','recruiting_roi','referrals','review_requests','showings','social_media_analytics','social_posts','tasks') ORDER BY 1, 2
```
Result (62 rows, all PERMISSIVE):
- negotiation_strategies: `ns_agent_self` SELECT agent_user_id = auth.uid(); `ns_agent_update` UPDATE own; `ns_broker_all` SELECT tenant AND current_user_type() IN ('broker','broker_admin','admin','team_lead'); `ns_contact_self` SELECT contact_id IN (contacts where contacts.user_id = auth.uid()).
- newsletter_brokers_templates: select/update/delete tenant; insert tenant AND is_tenant_staff_seat().
- notifications: select/update/delete brokerage_id IS NULL OR tenant; insert that AND (is_tenant_staff_seat() OR own contact OR is_own_agent_user_id(user_id)).
- offers: `offers_tenant_select` offer_staff_visible(id) OR offer_contact_party_visible(id); `offers_tenant_update` USING offer_staff_visible(id), CHECK tenant AND brokerage_forms_seat_active(); `offers_tenant_delete` offer_staff_visible(id); `offers_tenant_insert` (brokerage_id IS NULL OR tenant) AND is_tenant_staff_seat(); `agent_manage_offers` ALL type='agent' AND (own agent_id OR own deal OR own listing).
- podcast_distribution_channels: `brok_podcast_distribution_channels` ALL USING/CHECK tenant.
- property_interests / showings / social_posts: select/update/delete brokerage_id IS NULL OR tenant; insert that AND is_tenant_staff_seat().
- qr_codes / qr_scan_events / tasks: select/update/delete tenant; insert tenant AND is_tenant_staff_seat().
- recruiting_analytics / recruiting_costs / recruiting_roi: select can_read_tenant_financials() OR (has_brokerage_access AND can_read_brokerage_books()); insert/update/delete platform OR (has_brokerage_access AND is_brokerage_finance_admin()).
- referrals: select can_read_tenant_financials() OR (has_brokerage_access AND can_read_agent_books(agent_id)); insert/update/delete platform OR (has_brokerage_access AND (finance admin OR own agent)).
- review_requests: `review_requests_brokerage_isolation` ALL USING brokerage_id = caller's users.brokerage_id.
- social_media_analytics: `sma_select` platform OR has_brokerage_access(brokerage_id); `sma_insert` CHECK `true`; `sma_update` USING platform OR has_brokerage_access, CHECK `true`; `sma_delete` platform.

## LR18 — LIVE READ 2026-12-04T16:56:32Z (policy text, group 5 of 5: 17 tables; transaction_deadlines / transaction_title_escrow are in LR04; ai_search_citation_observations has 0 policies per LR13)
```sql
SELECT tablename AS t, policyname AS p, cmd, CASE WHEN permissive = 'RESTRICTIVE' THEN 'R' ELSE 'P' END AS k, roles::text AS r, regexp_replace(coalesce(qual,'-'), '\s+', ' ', 'g') AS u, regexp_replace(coalesce(with_check,'-'), '\s+', ' ', 'g') AS c FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('team_cap_tracking','team_members','teams','tenant_safety_findings','tours','transaction_assignments','transaction_coordinators','transaction_documents','transaction_lenders','transaction_milestones','transactions','vendor_bookings','vendors','video_engagement_events','video_performance_tracking','workflow_automations','workflow_runs') ORDER BY 1, 2
```
Result (50 rows, all PERMISSIVE):
- team_cap_tracking: `_tenant_select` tenant; `_admin_insert/_update/_delete` tenant AND is_brokerage_finance_admin().
- team_members: `_tenant_select` tenant; insert/update/delete tenant AND (is_brokerage_finance_admin() OR team_id = current_user_led_team_id()).
- teams: `teams_tenant_select` tenant; `teams_tenant_update` tenant AND (is_brokerage_finance_admin() OR team_lead_id = auth.uid()); `teams_tenant_insert`/`teams_tenant_delete` tenant AND is_brokerage_finance_admin().
- **tenant_safety_findings: `tenant_safety_findings_admin_select` SELECT and `_admin_update` UPDATE USING `current_user_type() IN ('superadmin','broker','broker_admin','admin','compliance_officer','compliance_manager')` — NO brokerage predicate.**
- tours: `tours_agent_own` ALL agent_id = current_user_agent_id(); `tours_broker_admin` ALL type IN ('broker','admin','super_admin') AND tenant.
- transaction_assignments: `tca_brokerage` ALL tenant. transaction_coordinators: `tc_brokerage` ALL tenant.
- transaction_documents: `trx_agent_transaction_documents` ALL USING agent on deal, CHECK tenant only; `trx_broker_transaction_documents` ALL USING document_staff_on_transaction(transaction_id) OR (deal-less, tenant, forms seat, admin-not-team_lead or tc), CHECK tenant AND same; `transaction_documents_party_select` party on deal AND (uploader OR CDA delivered to caller); `transaction_documents_party_insert` uploader = caller AND deal in tenant AND party on deal.
- transaction_lenders: `trx_agent_transaction_lenders` (agent on deal / CHECK tenant only); `trx_broker_transaction_lenders` tenant AND type IN ('broker','admin','super_admin','tc') — the §R.6 shape, not in the packet.
- transaction_milestones: select/update/delete brokerage_id IS NULL OR tenant; insert that AND (is_tenant_staff_seat() OR assigned vendor on deal).
- transactions (8): `agent_read_own_transactions` type='agent' AND own (agent/seller/buyer agent); `team_leader_read_team_transactions` led team AND has_brokerage_access AND an agent of the deal on the led team; `transactions_brokerage_staff_read` has_brokerage_access AND (can_read_brokerage_books() OR is_tc_role()); `transactions_vendor_scoped_read` type='vendor' AND vendor_has_transaction_access(id); `platform_admin_view_transactions`; `agent_update_own_transactions` own, CHECK has_brokerage_access AND own; `agent_insert_own_transactions` type='agent' AND tenant AND own; `users_insert_transactions` has_brokerage_access AND (can_read_brokerage_books() OR is_tc_role()). **No broker/admin UPDATE policy on transactions.**
- vendor_bookings: `vb_brokerage` ALL tenant AND is_tenant_staff_seat(); `vendor_bookings_vendor_read_own` vendor_id IN caller's user_role_assignments.vendor_id; `vendor_bookings_vendor_update_own` tenant AND is_current_user_vendor(vendor_id).
- vendors: select brokerage_id IS NULL OR tenant; insert tenant AND staff seat; update/delete tenant.
- video_engagement_events: `_tenant` ALL brokerage_id IS NULL OR tenant.
- video_performance_tracking: `vpt_brokerage` ALL brokerage_id IN (caller's users.brokerage_id) OR caller platform_role IN ('superadmin','admin').
- workflow_automations: `workflow_automations_brokerage_access` ALL USING brokerage_id IN (caller's users.brokerage_id) (no CHECK → USING applies to new rows).
- workflow_runs: select/update/delete tenant; insert tenant AND is_tenant_staff_seat().

## LR19 — LIVE READ 2026-12-04T16:57:00Z (prosrc of the policy helpers, group 1)
```sql
SELECT p.proname AS f, pg_get_function_identity_arguments(p.oid) AS args, p.provolatile AS v, p.prosecdef AS secdef, regexp_replace(p.prosrc, '\s+', ' ', 'g') AS src FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN ('current_user_brokerage_id','current_user_type','is_tenant_staff_seat','has_brokerage_access','is_brokerage_admin','is_brokerage_finance_admin','can_read_tenant_financials','can_read_agent_books','can_read_brokerage_books','agent_team_id','current_user_led_team_id','is_agent_role','current_user_agent_id','is_platform_admin','is_tenant_staff','is_lead_visible_role','is_compliance_officer_role','is_platform_staff','is_tenant_principal_team_lead','is_tc_role') ORDER BY 1
```
Result (20 functions, every one STABLE and SECURITY DEFINER):
- current_user_brokerage_id(): `SELECT brokerage_id FROM users WHERE id = auth.uid()`. current_user_type(): `SELECT user_type FROM users WHERE id = auth.uid()`. current_user_agent_id(): `SELECT id FROM agents WHERE user_id = auth.uid() LIMIT 1`.
- has_brokerage_access(b): `is_platform_admin() OR (b IS NOT NULL AND b = current_user_brokerage_id())` — a TENANT test, nothing narrower.
- is_platform_admin(): users.platform_role = 'superadmin'. is_platform_staff(): platform_role IN ('superadmin','admin','marketing','support'). can_read_tenant_financials(): platform_role IN ('superadmin','admin','support') OR user_type IN ('superadmin','super_admin') — **platform-wide, no tenant predicate (by design for platform staff)**.
- is_brokerage_admin(): user_type (or a same-tenant user_role_assignments role) IN ('admin','broker','broker_admin','broker_owner','**team_lead**','compliance_officer').
- is_brokerage_finance_admin(): user_type / same-tenant role IN ('admin','broker','broker_admin','broker_owner') OR is_tenant_principal_team_lead().
- can_read_brokerage_books(): user_type / same-tenant role IN ('admin','broker','broker_owner','broker_admin','compliance_officer') OR is_tenant_principal_team_lead() — no tenant predicate inside (every policy pairs it with has_brokerage_access).
- can_read_agent_books(a): can_read_tenant_financials() OR can_read_brokerage_books() OR a = current_user_agent_id() OR (current_user_led_team_id() IS NOT NULL AND agent_team_id(a) = current_user_led_team_id()) — **the one helper that confines a team lead to the led team**.
- current_user_led_team_id(): `teams.id WHERE team_lead_id = auth.uid() AND deleted_at IS NULL LIMIT 1` (team_lead_id holds users.id). agent_team_id(a): resolve_team_id(agents.user_id, a).
- is_tenant_principal_team_lead(): the caller leads the ONLY live team of a brokerage whose plan_tier IN ('team','solo_agent') (a team that IS the tenant).
- is_tenant_staff_seat(): user_type IN ('agent','isa','tc','team_lead','broker','broker_admin','broker_owner','admin','compliance_officer','title_agent','support','superadmin'). is_tenant_staff(): a similar list incl. 'team_leader','transaction_coordinator','coordinator','system'.
- is_lead_visible_role(): user_type IN ('broker','broker_admin','broker_owner','admin','team_lead','superadmin') OR any user_role_assignments row with such a role (**no brokerage predicate on that EXISTS**) OR is_ai_isa_system() OR is_platform_admin().
- is_agent_role(): user_type = 'agent'. is_compliance_officer_role(): user_type IN ('compliance_officer','compliance_manager'). is_tc_role(): user_type IN ('tc','transaction_coordinator','coordinator').
**No helper and no policy among the 87 tables names an office.** Office scope is never enforced by row security on these tables.

## LR20 — LIVE READ 2026-12-04T16:57:30Z (prosrc of the policy helpers, group 2, and of the storage readiness function — read, NOT called)
```sql
SELECT p.proname AS f, pg_get_function_identity_arguments(p.oid) AS args, p.provolatile AS v, p.prosecdef AS secdef, regexp_replace(p.prosrc, '\s+', ' ', 'g') AS src FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname IN ('offer_staff_visible','offer_contact_party_visible','document_staff_on_transaction','vendor_has_transaction_access','vendor_has_contact_access','is_self_contact','is_ai_isa_system','resolve_team_id','brokerage_forms_seat_active','is_current_user_vendor','has_vendor_seat','is_own_agent_user_id','is_current_user_lender_for_contact','storage_bucket_policy_readiness','is_tenant_staff_seat') ORDER BY 1
```
Result (15 functions, all STABLE, SECURITY DEFINER):
- offer_staff_visible(o): forms seat active AND offer in caller's tenant AND ((is_brokerage_admin() AND type <> 'team_lead') OR is_tc_role() OR current_user_led_team_id() IN agent_team_id(offer/listing/deal agents)) — **team lead confined to the led team; admins/TC tenant-wide; a plain agent is NOT admitted here (agents enter via `agent_manage_offers`: own agent / own deal / own listing)**.
- offer_contact_party_visible(o): the offer's contact or the listing's seller contact is the caller, same tenant.
- document_staff_on_transaction(t): forms seat active AND deal in tenant AND ((is_brokerage_admin() AND type <> 'team_lead') OR TC OR agent on the deal OR led team owns an agent of the deal).
- vendor_has_transaction_access(t) / vendor_has_contact_access(c): an active vendor assignment for that record, or the vendor's `access_level = 'brokerage_full_access'` in the record's tenant.
- is_self_contact(c): contacts.id = c AND contact_user_id = auth.uid(). is_ai_isa_system(): platform_role = 'ai_isa_system'. has_vendor_seat(): any user_role_assignments row with a vendor_id. is_current_user_vendor(v); is_own_agent_user_id(u); is_current_user_lender_for_contact(c): lender vendor AND vendor_has_contact_access(c).
- resolve_team_id(u, a): led team, else users.team_id, else current active team_members row, else agents.team_id.
- brokerage_forms_seat_active(): live, active, tenant-bound seat typed admin/broker/broker_admin/broker_owner/team_lead/compliance_officer/agent/tc with an active agents row where one exists.
- storage_bucket_policy_readiness(): STABLE SECURITY DEFINER; reads pg_policies + storage.buckets only. **This lane did not call it (calling a function is outside the read-only exception); its verdict was derived by hand from LR02:** a bucket whose policies mention it without the bucket's rule function is `open`. agent-documents `open` (3 unscoped), brokerage-forms `open` (4), client-documents `open` (4), offer-documents `open` (4), transaction-documents `open` (4), documents `service_only` (no policy names it). Identical to the 2026-11-30 reading.

## LR21 — LIVE READ 2026-12-04T16:57:54Z (does any public policy name an office? — first finder, found BLIND to the 'officer' collision)
```sql
SELECT count(*) AS policies_on_public, count(*) FILTER (WHERE coalesce(qual,'') ILIKE '%office%' OR coalesce(with_check,'') ILIKE '%office%') AS naming_office, count(*) FILTER (WHERE coalesce(qual,'') ILIKE '%current_user_led_team_id%' OR coalesce(with_check,'') ILIKE '%current_user_led_team_id%' OR coalesce(qual,'') ILIKE '%team_lead_id%') AS naming_led_team, count(*) FILTER (WHERE coalesce(qual,'') ILIKE '%current_user_brokerage_id%' OR coalesce(with_check,'') ILIKE '%current_user_brokerage_id%') AS naming_current_tenant, (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosrc ILIKE '%office_id%') AS functions_naming_office_id, (SELECT string_agg(DISTINCT tablename, ',') FROM pg_policies WHERE schemaname = 'public' AND (coalesce(qual,'') ILIKE '%office%' OR coalesce(with_check,'') ILIKE '%office%')) AS tables_naming_office FROM pg_policies WHERE schemaname = 'public'
```
Result: policies_on_public 2,067 · naming_office 23 · naming_led_team 28 · naming_current_tenant 1,109 · functions_naming_office_id 0 · tables: agents, cda_comparison_results, closing_disclosure_agreement, closing_disclosure_agreement_revisions, compliance_flags, contacts, conversation_audit_flags, conversation_logs, data_subject_requests, fair_housing_logs, fraud_bulletins, listings, prohibited_phrases, tenant_safety_findings, transparency_updates.
Reading: these 23 are the substring `office` inside `compliance_officer` — a false finder. Re-run as LR22 with a word rule.

## LR22 — LIVE READ 2026-12-04T16:58:07Z (office, excluding 'officer'; with a positive control)
```sql
SELECT count(*) FILTER (WHERE (coalesce(qual,'') || ' ' || coalesce(with_check,'')) ~* 'office(?!r)') AS naming_office_not_officer, count(*) FILTER (WHERE (coalesce(qual,'') || ' ' || coalesce(with_check,'')) ~* 'officer') AS naming_officer_positive_control, (SELECT string_agg(DISTINCT tablename || ':' || policyname, ' | ') FROM pg_policies WHERE schemaname = 'public' AND (coalesce(qual,'') || ' ' || coalesce(with_check,'')) ~* 'office(?!r)') AS office_policies, (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosrc ~* 'office(?!r)') AS functions_naming_office FROM pg_policies WHERE schemaname = 'public'
```
Result: naming_office_not_officer **0** · naming_officer_positive_control 23 (the same 23 rows LR21 counted, so the regex sees the text) · office_policies null · functions_naming_office 2.

## LR23 — LIVE READ 2026-12-04T16:58:17Z (the two functions that name an office — are they used by any policy?)
```sql
SELECT p.proname, (SELECT count(*) FROM pg_policies pp WHERE (coalesce(pp.qual,'') || ' ' || coalesce(pp.with_check,'')) ILIKE '%' || p.proname || '(%') AS policies_calling_it FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.prosrc ~* 'office(?!r)' ORDER BY 1
```
Result: business_expense_allocations_balance_check 0 · business_expenses_location_tenant_check 0.
**Conclusion: of 2,067 row-security policies in `public`, none confines anything to an office, and no helper a policy calls names one. Office scope is enforced nowhere in the database; every office rule must live in code.**

## LR24 — REFUSED BY THE DATABASE 2026-12-04T17:00:09Z (nothing ran; recorded because it failed)
The first form of LR25 named `tenant_safety_findings.brokerage_id`; the database answered `42703: column "brokerage_id" does not exist`. `scripts/schema-snapshot.ts:698` agrees: `tenant_safety_findings` has no tenant column at all (it is the platform scanner's findings table; OWNER-SQL §C, m795, is the decision-gated move to platform-staff-only). Re-run without it as LR25.

## LR25 — LIVE READ 2026-12-04T17:00:49Z (COUNTS: rows exposed by the `brokerage_id IS NULL OR tenant` policy shape, and two cross-tenant preconditions)
```sql
SELECT (SELECT count(*) FROM public.conversations WHERE brokerage_id IS NULL) AS conversations_null, (SELECT count(*) FROM public.messages WHERE brokerage_id IS NULL) AS messages_null, (SELECT count(*) FROM public.notifications WHERE brokerage_id IS NULL) AS notifications_null, (SELECT count(*) FROM public.compliance_events WHERE brokerage_id IS NULL) AS compliance_events_null, (SELECT count(*) FROM public.ai_video_projects WHERE brokerage_id IS NULL) AS ai_video_projects_null, (SELECT count(*) FROM public.transaction_milestones WHERE brokerage_id IS NULL) AS transaction_milestones_null, (SELECT count(*) FROM public.property_interests WHERE brokerage_id IS NULL) AS property_interests_null, (SELECT count(*) FROM public.showings WHERE brokerage_id IS NULL) AS showings_null, (SELECT count(*) FROM public.social_posts WHERE brokerage_id IS NULL) AS social_posts_null, (SELECT count(*) FROM public.video_engagement_events WHERE brokerage_id IS NULL) AS video_engagement_events_null, (SELECT count(*) FROM public.listing_stage_history WHERE brokerage_id IS NULL) AS listing_stage_history_null, (SELECT count(*) FROM public.conversation_insights WHERE brokerage_id IS NULL) AS conversation_insights_null, (SELECT count(*) FROM public.vendors WHERE brokerage_id IS NULL) AS vendors_null, (SELECT count(*) FROM public.ai_search_landing_citation_observations WHERE brokerage_id IS NULL) AS landing_citations_null, (SELECT count(*) FROM public.contact_notes WHERE brokerage_id IS NULL) AS contact_notes_null, (SELECT count(*) FROM public.tenant_safety_findings) AS tenant_safety_findings_rows, (SELECT count(*) FROM public.user_role_assignments ura JOIN public.users u ON u.id = ura.user_id WHERE ura.brokerage_id IS NOT NULL AND ura.brokerage_id IS DISTINCT FROM u.brokerage_id) AS role_assignments_in_another_tenant, (SELECT count(*) FROM public.marketing_campaigns) AS marketing_campaigns_rows, (SELECT count(*) FROM public.automation_logs) AS automation_logs_rows, (SELECT count(*) FROM public.users) AS users_rows
```
Result: every `*_null` count is 0 except **vendors_null 1** (one platform-wide vendor row, visible to every tenant by design of `vendors_tenant_select`); tenant_safety_findings_rows 0; role_assignments_in_another_tenant 0; marketing_campaigns_rows 0; automation_logs_rows 0; users_rows 23.
Reading: the NULL-tenant read arm exposes nothing today (0 rows) but is a standing shape: any staff seat may INSERT a row with `brokerage_id = NULL` (the insert CHECKs admit NULL), and every tenant then reads it. No user holds a role assignment in a tenant other than their own, so the `user_role_assignments` arms of `marketing_campaigns` / `is_lead_visible_role()` admit no other tenant TODAY; nothing in the schema prevents it.

## LR26 — LIVE READ 2026-12-04T17:04:36Z (exact policy NAMES per table for the 87 tables, so the adjudication cites names the database holds, not names this lane summarized)
```sql
SELECT tablename AS t, string_agg(policyname || ':' || cmd || CASE WHEN permissive = 'RESTRICTIVE' THEN ':R' ELSE '' END, ' | ' ORDER BY policyname) AS policies FROM pg_policies WHERE schemaname = 'public' AND tablename IN (<the same 87 names as LR13>) GROUP BY 1 ORDER BY 1
```
Result: 86 table rows (ai_search_citation_observations has no policy, so it forms no group — consistent with LR13's 0). Every name below in RLS-ADJUDICATION.tsv's `policy_names` column is copied from this result. The one RESTRICTIVE policy is `business_expenses_delete_needs_write_role:DELETE:R` (LR13 agrees). Total names returned 301 (LR13 agrees).

## LR27 — REFUSED BY THE DATABASE 2026-12-04T17:13:01Z (nothing ran; recorded because it failed)
The first form of LR28 concatenated `pg_constraint.confdeltype` (type "char") with text. The database answered `42725: operator is not unique: text || "char"`. It was re-run with `confdeltype::text` as LR28.

## LR28 — LIVE READ 2026-12-04T17:13:30Z (object NAMES for the Wave 158 tables: policies, triggers, CHECKs, the m1261 columns, staged_evidence, functions naming each table, and FKs pointing at each)
```sql
SELECT c.relname AS tbl, (SELECT string_agg(p.policyname || ':' || p.cmd || ':' || p.roles::text, ', ' ORDER BY p.policyname) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname) AS policies, (SELECT string_agg(t.tgname, ', ' ORDER BY t.tgname) FROM pg_trigger t WHERE t.tgrelid = c.oid AND NOT t.tgisinternal) AS triggers, (SELECT string_agg(k.conname, ', ' ORDER BY k.conname) FROM pg_constraint k WHERE k.conrelid = c.oid AND k.contype = 'c') AS checks, (SELECT count(*) FROM information_schema.columns ic WHERE ic.table_schema = 'public' AND ic.table_name = c.relname AND ic.column_name IN ('voice_owner_user_id','allowed_uses','expires_at','provider','provider_product','challenge_kind','challenge_version','challenge_language','challenge_text_shown','capture_method','clone_account','provider_verification_status','provider_verification_id','provider_verified_voice_id','provider_response','provider_verified_at','revocation_reach')) AS m1261_columns_present, (SELECT count(*) FROM information_schema.columns ic WHERE ic.table_schema = 'public' AND ic.table_name = c.relname AND ic.column_name = 'staged_evidence') AS staged_evidence_present, (SELECT string_agg(DISTINCT pr.proname, ', ') FROM pg_proc pr JOIN pg_namespace pn ON pn.oid = pr.pronamespace WHERE pn.nspname = 'public' AND pr.prosrc ILIKE '%' || c.relname || '%') AS functions_naming_table, (SELECT string_agg(k2.conrelid::regclass::text || '.' || k2.conname || ' ON DELETE ' || k2.confdeltype::text, ', ') FROM pg_constraint k2 WHERE k2.contype = 'f' AND k2.confrelid = c.oid) AS fks_pointing_here FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname IN ('deal_mobility_cases','seller_intakes','agent_voice_consents','platform_contract_templates','platform_suppression_list') ORDER BY 1
```
Result:

**agent_voice_consents**
- Policies: `agent_voice_consents_tenant_read:SELECT`.
- Triggers: none.
- CHECKs (11): allowed_uses, capture_method, challenge_kind, clone_account, provider, provider_product, revocation_shape, source, verification_status, verified_has_response, wording_status.
- **m1261_columns_present 17/17.**
- staged_evidence 0. Functions naming it: none. FKs pointing here: none.

**deal_mobility_cases**
- Policies: `deal_mobility_cases_select:SELECT:{authenticated}`, `deal_mobility_cases_service:ALL:{service_role}`.
- Triggers: `deal_mobility_cases_lineage_immutable`.
- CHECKs (6): decision, executed_has_target, moves_somewhere, new_deal_is_new, owner_is_source, status.
- **staged_evidence_present 1** (m1202).
- Functions naming it: `deal_mobility_cases_lineage_immutable`. FKs pointing here: none.

**platform_contract_templates**
- Policies: `_delete`, `_insert`, `_read`, `_update` (authenticated).
- Triggers: none.
- CHECKs (4): active_is_approved, approval_status, body_present, contract_type.
- FKs pointing here:
  - `platform_contract_templates.supersedes_template_id_fkey` ON DELETE n (SET NULL)
  - `tenant_contract_signatures.template_id_fkey` ON DELETE r (RESTRICT)
  - `privacy_acceptances.notice_template_id_fkey` ON DELETE r (RESTRICT)

**platform_suppression_list**
- Policies: `psl_del_p`, `psl_ins_p`, `psl_select_p`, `psl_upd_p` (role public).
- Triggers: **none**.
- CHECKs: `platform_suppression_list_reason_check`.
- Functions naming it: **none**. FKs pointing here: **none**.

**seller_intakes**
- Policies: `seller_intakes_tenant_select:SELECT:{authenticated}`, `service_role_seller_intakes:ALL:{service_role}`.
- Triggers: none.
- CHECKs (5): answers_object, opened_door, requests_array, status, token_hash.
- Functions naming it: none.

**Reading.** Every object the six Wave 158 files create is present under the file's own name. No database function writes or deletes `platform_suppression_list`, and no FK cascades into it. Its only FK is its own `source_brokerage_id` → brokerages, ON DELETE SET NULL (LR11).

## LR29 — LIVE READ 2026-12-04T17:14:22Z (exact text and fingerprint of the §R.6-shape policies on the three deal tables OUTSIDE the WAVE156 packet)
```sql
SELECT tablename, policyname, cmd, permissive, roles::text AS roles, qual, with_check, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) AS fp FROM pg_policies WHERE schemaname = 'public' AND tablename IN ('closing_checklist_items','transaction_lenders','transaction_documents') AND policyname LIKE 'trx\_%' ORDER BY 1, 2
```
Result: 6 rows, every one ALL / PERMISSIVE / {public}.

**The three `trx_agent_*` policies:**
- `trx_agent_closing_checklist_items` (fp 661d0f78f20bd64963089c673ea40f33)
- `trx_agent_transaction_documents` (fp 83b4d9ad3621fe3d3ce9c85e2926b98f)
- `trx_agent_transaction_lenders` (fp 271508dc18a45b1cc2f6b389a0587258)

Each has:
- qual = `(transaction_id IN ( SELECT transactions.id FROM transactions WHERE ((transactions.agent_id IN ( SELECT agents.id FROM agents WHERE (agents.user_id = auth.uid()))) OR (transactions.buyer_agent_id IN (…same…)) OR (transactions.seller_agent_id IN (…same…)))))`
- **with_check = `(brokerage_id = current_user_brokerage_id())`**. This is the same text as the five WAVE156 tables (LR04).

**`trx_broker_closing_checklist_items`** (fp 76197bd93fd6d36018d91562964de6e3) and **`trx_broker_transaction_lenders`** (fp 5074ce042a7dfd95a86e70637b07db82):
- qual = with_check = `((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])))`

**`trx_broker_transaction_documents`** (fp 92f8469918a08193d54504f9e9f52e33):
- qual = `(document_staff_on_transaction(transaction_id) OR ((transaction_id IS NULL) AND (brokerage_id = current_user_brokerage_id()) AND brokerage_forms_seat_active() AND ((is_brokerage_admin() AND (COALESCE(current_user_type(), ''::text) <> 'team_lead'::text)) OR is_tc_role())))`
- with_check = `((brokerage_id = current_user_brokerage_id()) AND (document_staff_on_transaction(transaction_id) OR ((transaction_id IS NULL) AND brokerage_forms_seat_active() AND ((is_brokerage_admin() AND (COALESCE(current_user_type(), ''::text) <> 'team_lead'::text)) OR is_tc_role()))))`
- This policy is already deal-bound: document_staff_on_transaction checks the deal's tenant (LR20).

Reading: the defect is the same on all three tables, and it is in the three `trx_agent_*` WITH CHECKs only. This is the BEFORE text for Packet 2 (m1348).

## LR30 — LIVE READ 2026-12-04T17:17:17Z (COUNTS behind the NOT_CONFINED write tables; Packet 2 pre-check)
```sql
SELECT (SELECT count(*) FROM public.transaction_documents) AS transaction_documents_rows, (SELECT count(*) FROM public.transaction_documents WHERE transaction_id IS NULL) AS transaction_documents_dealless, (SELECT count(*) FROM public.transaction_documents d JOIN public.transactions t ON t.id = d.transaction_id WHERE t.brokerage_id IS DISTINCT FROM d.brokerage_id) AS transaction_documents_tenant_mismatch, (SELECT count(*) FROM public.transaction_lenders) AS transaction_lenders_rows, (SELECT count(*) FROM public.closing_checklist_items) AS closing_checklist_items_rows, (SELECT count(*) FROM public.closing_disclosure_agreement_revisions) AS cda_revisions_rows, (SELECT count(*) FROM public.conversation_intelligence) AS conversation_intelligence_rows, (SELECT count(*) FROM public.social_media_analytics) AS social_media_analytics_rows
```
Result:

| count | value |
|---|---|
| transaction_documents_rows | 0 |
| transaction_documents_dealless | 0 |
| transaction_documents_tenant_mismatch | 0 |
| transaction_lenders_rows | 1 |
| closing_checklist_items_rows | 0 |
| cda_revisions_rows | 0 |
| conversation_intelligence_rows | 0 |
| social_media_analytics_rows | 0 |

Reading:
- No cross-tenant row exists today on the tables that admit one. The NOT_CONFINED verdicts are standing SHAPES, not incidents.
- Packet 2 moves no row.

## LR31 — LIVE READ 2026-12-04T17:17:57Z (the TENANT-level do-not-contact list: its FKs, columns, trigger, policy and row COUNT; plus contacts' FKs)
```sql
SELECT 'fk' AS kind, k.conrelid::regclass::text AS tbl, k.conname AS name, k.confrelid::regclass::text || ' ON DELETE ' || k.confdeltype::text AS detail FROM pg_constraint k WHERE k.contype = 'f' AND k.conrelid IN ('public.contact_suppression_list'::regclass, 'public.contacts'::regclass) AND k.confrelid IN ('public.brokerages'::regclass, 'public.agents'::regclass, 'public.users'::regclass, 'public.contacts'::regclass, 'public.leads'::regclass) UNION ALL SELECT 'column', table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'contact_suppression_list') OR (table_name = 'contacts' AND column_name IN ('do_not_contact','do_not_call','do_not_email','do_not_text','brokerage_id','agent_id'))) UNION ALL SELECT 'trigger', c.relname, t.tgname, NULL FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid WHERE c.relname = 'contact_suppression_list' AND NOT t.tgisinternal UNION ALL SELECT 'policy', tablename, policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'contact_suppression_list' UNION ALL SELECT 'count', 'contact_suppression_list', 'rows', (SELECT count(*)::text FROM public.contact_suppression_list) ORDER BY 1, 2, 3
```
Result:

**contact_suppression_list**
- Columns (10): id, brokerage_id, contact_id, channel, email, phone, mailing_address_key, source, suppression_reason, created_at.
- Rows: 0.
- Triggers: none.
- Policy: `csl_brokerage_isolation` (ALL).
- **FK `contact_suppression_list_brokerage_id_fkey` → brokerages ON DELETE CASCADE.**
- FK `contact_suppression_list_contact_id_fkey` → contacts ON DELETE SET NULL.

**contacts**
- `contacts_brokerage_id_fkey` → brokerages ON DELETE RESTRICT.
- `contacts_agent_id_fkey` → agents ON DELETE SET NULL.
- The FKs to users are SET NULL or NO ACTION.
- No `do_not_*` column exists on contacts.

Reading:
- The PLATFORM list survives a brokerage deletion: the m1346 FK is SET NULL (LR11).
- The TENANT list does not. Its rows CASCADE away with the brokerage.
- In code, a brokerage is hard-deleted only by the creation rollback of a tenant made seconds earlier (lib/kernel/tenant-creation-rollback.ts:5-16).
- Tenant cancellation deletes no brokerage.
- An agent transfer cannot reach either list, because neither carries an agent column.
- A contact deletion keeps the tenant row (SET NULL).

## Appendix B — every LIVE READ of the 2026-12-07 fresh readback, verbatim (§8)
Project `hrvaqgvukzxfskkcrwbt`. Each read is `mcp__Supabase__execute_sql`, one SELECT per call, catalogs, metadata and counts only. The reader is `postgres` (LR32). Each timestamp is the database's own `now()`, or for a refusal, when the refusal came back.

## LR45 — LIVE READ 2026-12-07T17:54:55Z (the twelve buckets: public flag, object count, every storage policy naming each bucket, RESTRICTIVE count, a 12-digit fingerprint and BUCKET-WIDE / scoped)
```sql
SELECT now() AS read_at, b.id AS bucket, b.public, b.file_size_limit, (SELECT count(*) FROM storage.objects o WHERE o.bucket_id = b.id) AS objects, (SELECT count(*) FROM pg_policies p WHERE p.schemaname='storage' AND p.tablename='objects' AND (coalesce(p.qual,'')||coalesce(p.with_check,'')) LIKE '%''' || b.id || '''%') AS policies_naming_it, (SELECT count(*) FROM pg_policies p WHERE p.schemaname='storage' AND p.tablename='objects' AND p.permissive='RESTRICTIVE' AND (coalesce(p.qual,'')||coalesce(p.with_check,'')) LIKE '%''' || b.id || '''%') AS restrictive_naming_it, (SELECT string_agg(p.policyname||' ['||p.cmd||','||p.permissive||','||p.roles::text||'] '||left(md5(p.policyname||p.permissive||p.cmd||p.roles::text||coalesce(p.qual,'')||coalesce(p.with_check,'')),12)||CASE WHEN coalesce(p.qual,p.with_check,'') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$') OR coalesce(p.with_check,'') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$') THEN ' BUCKET-WIDE' ELSE ' scoped' END, ' | ' ORDER BY p.policyname) FROM pg_policies p WHERE p.schemaname='storage' AND p.tablename='objects' AND (coalesce(p.qual,'')||coalesce(p.with_check,'')) LIKE '%''' || b.id || '''%') AS policies FROM storage.buckets b ORDER BY b.public, b.id
```
Result: 12 buckets; every `read_at` 2026-12-07 17:54:55 UTC; **0 objects in every bucket**.
- Private (`public = false`):
  - agent-documents: 3 policies, 0 RESTRICTIVE.
  - brokerage-forms: 4, 0 RESTRICTIVE.
  - client-documents: 4, 0 RESTRICTIVE.
  - offer-documents: 4, 0 RESTRICTIVE.
  - transaction-documents: 4, 0 RESTRICTIVE.
  - Every one of those 19 is `[<cmd>,PERMISSIVE,{authenticated}] … BUCKET-WIDE`. The fingerprints are in §8.2.
  - documents: 0 policies.
- Public (`public = true`):
  - agent-media: 4, all BUCKET-WIDE.
  - brokerage-assets: 4 — the public read is BUCKET-WIDE; delete, update and upload are `scoped` to the tenant folder.
  - business-cards: 4, all BUCKET-WIDE.
  - listing-media: 4, all BUCKET-WIDE, 0 RESTRICTIVE. Fingerprints in §8.2.
  - media: 4, all BUCKET-WIDE.
  - video-assets: 0.
- Total: 39 policies. 36 are BUCKET-WIDE and 3 scoped, the same as LR02.

## LR46 — LIVE READ 2026-12-07T17:55:07Z (the §R.6 five tables and the m1348 three: every policy, fp_v1 (the LR04 / LR29 formula), fp_full, and the storage.objects policy-set fingerprint)
```sql
SELECT now() AS read_at, p.tablename, p.policyname, p.cmd, p.permissive, p.roles::text AS roles, md5(p.policyname || p.cmd || coalesce(p.qual,'') || coalesce(p.with_check,'')) AS fp_v1, left(md5(p.policyname||p.permissive||p.cmd||p.roles::text||coalesce(p.qual,'')||coalesce(p.with_check,'')),12) AS fp_full, CASE WHEN coalesce(p.with_check, p.qual, '') ~ 'transaction_id' THEN 'deal-bound' ELSE 'tenant-only' END AS insert_check, CASE WHEN p.with_check IS NULL THEN '(using) '||left(coalesce(p.qual,''),160) ELSE left(p.with_check,160) END AS check_text, (SELECT md5(string_agg(q.policyname||q.permissive||q.cmd||q.roles::text||coalesce(q.qual,'')||coalesce(q.with_check,''), E'\n' ORDER BY q.policyname COLLATE "C")) FROM pg_policies q WHERE q.schemaname='storage' AND q.tablename='objects') AS storage_objects_policy_set_fp FROM pg_policies p WHERE p.schemaname='public' AND p.tablename IN ('transaction_participants','transaction_deadlines','transaction_title_escrow','transaction_repair_negotiations','transaction_timeline','closing_checklist_items','transaction_lenders','transaction_documents') ORDER BY 2,3
```
Result: 18 policies.
- **§R.6 five tables.** Every fp_v1 equals LR04:
  - deadlines `ac0db8775da24b7df7be6f0f7cd00d06` / `583818b20ab51f78c76acf33b8302c8e`
  - participants `98db089fa6681c3b6e99989206808494` / `ea83eb6db82bab675189f57a9fbc57d7`
  - repair_negotiations `95d795cada754dae7ecb43b7917e0c0f` / `7f6df21c3eb12ceb619e167cf1aae095`
  - timeline `24b9527475130ec58666e2ac13838df1` / `5b962ab6de912b27a8799f6dabae11f8`
  - title_escrow `22a6fca6b776cff73895cbdd0ffe2f21` / `53e567ac170bfbeaba2d2157b5e4c6ac`
  - Every `trx_agent_*` check is `(brokerage_id = current_user_brokerage_id())`, classed tenant-only.
- **m1348 three tables.** Every fp_v1 equals LR29:
  - trx_agent_closing_checklist_items `661d0f78f20bd64963089c673ea40f33`
  - trx_broker_closing_checklist_items `76197bd93fd6d36018d91562964de6e3`
  - trx_agent_transaction_lenders `271508dc18a45b1cc2f6b389a0587258`
  - trx_broker_transaction_lenders `5074ce042a7dfd95a86e70637b07db82`
  - trx_agent_transaction_documents `83b4d9ad3621fe3d3ce9c85e2926b98f`
  - trx_broker_transaction_documents `92f8469918a08193d54504f9e9f52e33` (deal-bound, unchanged)
  - transaction_documents also carries `transaction_documents_party_insert` (INSERT, `{authenticated}`, deal-bound) and `transaction_documents_party_select`.
- Every broker-tier check still lists `ARRAY['broker','admin','super_admin','tc']`.
- `storage_objects_policy_set_fp` = `053b80074c5ead76b923c77888605197`.

## LR47 — LIVE READ 2026-12-07T17:55:18Z (the portal seed seats: ids, type, tenant, linkage booleans; email used only inside a count, never selected)
```sql
SELECT now() AS read_at, u.id, u.user_type, u.platform_role, u.brokerage_id, u.status, EXISTS (SELECT 1 FROM public.contacts c WHERE c.contact_user_id = u.id) AS linked_to_contact, (SELECT count(*) FROM public.contacts c WHERE c.brokerage_id = u.brokerage_id AND c.contact_user_id IS NULL AND lower(c.email) = lower(u.email)) AS same_tenant_same_email_unlinked_contacts, (SELECT count(*) FROM public.contacts c WHERE c.brokerage_id IS DISTINCT FROM u.brokerage_id AND lower(c.email) = lower(u.email)) AS other_tenant_same_email_contacts, (SELECT count(*) FROM public.users x WHERE x.user_type = 'contact') AS all_contact_seats, (SELECT count(*) FROM public.users x WHERE x.id::text LIKE 'a0000000-0000-0000-0000-%') AS all_seed_ids FROM public.users u WHERE u.user_type = 'contact' ORDER BY u.id
```
Result: 4 rows — ids `a0000000-0000-0000-0000-000000000013` … `…0016`.
- Every row: `user_type` contact, `platform_role` null, tenant `b0000000-0000-0000-0000-000000000001`, status active, `linked_to_contact` **false**.
- Every row: `same_tenant_same_email_unlinked_contacts` 1 and `other_tenant_same_email_contacts` 0.
- `all_contact_seats` 4; `all_seed_ids` 15.

## LR48 — REFUSED BY THE DATABASE 2026-12-07T17:55:31Z (nothing ran; recorded because it failed)
The first form of LR49 concatenated `pg_proc.provolatile` (type "char") with text. The database answered `42725: operator is not unique: text || "char"`. It was re-run with `provolatile::text` as LR49.

## LR49 — LIVE READ 2026-12-07T17:55:42Z (office-scope helpers and policies, with a positive control)
```sql
SELECT now() AS read_at, 'function' AS kind, p.proname::text AS name, pg_get_function_identity_arguments(p.oid) AS args, CASE WHEN p.prosecdef THEN 'definer' ELSE 'invoker' END||' '||p.provolatile::text||' '||coalesce(array_to_string(p.proconfig, ';'),'no-config') AS props, (SELECT count(*) FROM pg_policies q WHERE (coalesce(q.qual,'')||coalesce(q.with_check,'')) ~ ('\m' || p.proname::text || '\(')) AS policies_using_it FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname ~ '(office|location|hierarch|scope|leadership|managing_broker|org_member|organization_member|team_lead|same_team|is_team)' UNION ALL SELECT now(), 'policy_count', 'policies naming location_id / office (not officer) / organization_members / managing_broker', NULL, NULL, (SELECT count(*) FROM pg_policies q WHERE (coalesce(q.qual,'')||coalesce(q.with_check,'')) ~ '(location_id|\moffice(s|_id)?\M|organization_members|managing_broker)') UNION ALL SELECT now(), 'positive_control', 'policies naming team_lead_id (same finder shape)', NULL, NULL, (SELECT count(*) FROM pg_policies q WHERE (coalesce(q.qual,'')||coalesce(q.with_check,'')) ~ '(team_lead_id)') ORDER BY 2, 3
```
Result:
- **Functions:**
  - `business_expense_allocations_balance_check`: definer, volatile, `search_path=public, pg_temp`, 0 policies.
  - `business_expenses_location_tenant_check`: definer, volatile, pinned, 0 policies.
  - **`is_compliance_officer_role`: definer, stable, `no-config` (no search_path), 10 policies.**
  - `is_tenant_principal_team_lead`: definer, stable, pinned, 1 policy.
  - `tenant_scope_facts`: definer, volatile, `search_path=public, pg_catalog`, 0 policies.
- **policy_count**, for policies naming `location_id`, an office (not "officer"), `organization_members` or a managing broker: **0**.
- **positive_control** (`team_lead_id`, the same finder shape): **8**.

## LR50 — LIVE READ 2026-12-07T17:55:59Z (m1346 opt-out provenance, and applied-vs-file for m1201 … m1348)
```sql
SELECT now() AS read_at, 'fk' AS kind, k.conrelid::regclass::text AS obj, k.conname::text AS name, pg_get_constraintdef(k.oid) || ' / confdeltype=' || k.confdeltype::text || ' / validated=' || k.convalidated::text AS detail FROM pg_constraint k WHERE k.contype='f' AND k.conrelid IN ('public.platform_suppression_list'::regclass, 'public.contact_suppression_list'::regclass) UNION ALL SELECT now(), 'columns', 'platform_suppression_list', NULL, string_agg(column_name::text, ',' ORDER BY ordinal_position) FROM information_schema.columns WHERE table_schema='public' AND table_name='platform_suppression_list' UNION ALL SELECT now(), 'origin_columns_present', 'platform_suppression_list', NULL, (SELECT count(*)::text FROM information_schema.columns WHERE table_schema='public' AND table_name='platform_suppression_list' AND column_name IN ('origin_brokerage_id','origin_recorded_at')) UNION ALL SELECT now(), 'triggers', c.relname::text, NULL, coalesce(string_agg(t.tgname::text, ','), 'none') FROM pg_class c LEFT JOIN pg_trigger t ON t.tgrelid=c.oid AND NOT t.tgisinternal WHERE c.oid IN ('public.platform_suppression_list'::regclass, 'public.contact_suppression_list'::regclass) GROUP BY c.relname UNION ALL SELECT now(), 'functions_m1347', 'public', NULL, (SELECT count(*)::text FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname IN ('platform_suppression_list_origin_stamp','platform_suppression_list_never_erased')) UNION ALL SELECT now(), 'truncate_grant', 'platform_suppression_list', NULL, 'anon=' || has_table_privilege('anon','public.platform_suppression_list','TRUNCATE')::text || ' authenticated=' || has_table_privilege('authenticated','public.platform_suppression_list','TRUNCATE')::text || ' authenticated_delete=' || has_table_privilege('authenticated','public.platform_suppression_list','DELETE')::text UNION ALL SELECT now(), 'counts', 'rows', NULL, 'platform_suppression_list=' || (SELECT count(*) FROM public.platform_suppression_list) || ' psl_source_null=' || (SELECT count(*) FROM public.platform_suppression_list WHERE source_brokerage_id IS NULL) || ' contact_suppression_list=' || (SELECT count(*) FROM public.contact_suppression_list) UNION ALL SELECT now(), 'migration', m.version::text, m.name::text, 'APPLIED (history row present)' FROM supabase_migrations.schema_migrations m WHERE m.name ~ '^m(1201|1202|1241|1261|1291|1346|1347|1348)_' UNION ALL SELECT now(), 'migration_rows_m1347_m1348', NULL, NULL, (SELECT count(*)::text FROM supabase_migrations.schema_migrations WHERE name ~ '^m134[78]' OR version > '20261203134223') ORDER BY 2,3,4
```
Result:
- **platform_suppression_list**
  - Columns: id, phone_digits, email, reason, source_lead_id, source_contact_id, source_brokerage_id, added_by_user_id, notes, created_at.
  - `origin_columns_present` 0. `functions_m1347` 0. Triggers: none.
  - FK `platform_suppression_list_source_brokerage_id_fkey`: `FOREIGN KEY (source_brokerage_id) REFERENCES brokerages(id) ON DELETE SET NULL / confdeltype=n / validated=true`.
  - Grants: `anon=true authenticated=true authenticated_delete=true` (TRUNCATE for both roles; DELETE for authenticated).
- **contact_suppression_list**
  - Triggers: none.
  - FK `contact_suppression_list_brokerage_id_fkey`: `… REFERENCES brokerages(id) ON DELETE CASCADE / confdeltype=c / validated=true`.
  - FK `contact_suppression_list_contact_id_fkey`: `… REFERENCES contacts(id) ON DELETE SET NULL`.
- **Counts:** `platform_suppression_list=0 psl_source_null=0 contact_suppression_list=0`.
- **Migrations, `APPLIED (history row present)`:**
  - `20261203110923 m1201_deal_mobility_cases`
  - `20261203111234 m1202_deal_mobility_waits_on_the_destination_compliance_gate`
  - `20261203111300 m1241_one_seller_intake_per_seller_asked_at_booking_every_answer_with_provenance`
  - `20261203111316 m1261_a_cloned_voice_consent_names_its_provider_challenge_uses_and_expiry`
  - `20261203111321 m1291_a_consent_wording_version_is_approved_as_a_template_row_before_it_goes_live`
  - `20261203134223 m1346_the_do_not_contact_list_names_a_real_brokerage_or_none`
- **`migration_rows_m1347_m1348`: 0.** No m1347 or m1348 row, and no row newer than m1346.

## LR51 — LIVE READ 2026-12-07T17:56:16Z (default TRUNCATE grants, RESTRICTIVE policies in public, and deal-table row COUNTS)
```sql
SELECT now() AS read_at, (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p')) AS public_tables, (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND has_table_privilege('anon', c.oid, 'TRUNCATE')) AS anon_truncate_tables, (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relkind IN ('r','p') AND has_table_privilege('authenticated', c.oid, 'TRUNCATE')) AS authenticated_truncate_tables, (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.prosrc ~* '\mtruncate\M') AS public_functions_mentioning_truncate, (SELECT count(*) FROM public.transaction_documents) AS transaction_documents, (SELECT count(*) FROM public.transaction_lenders) AS transaction_lenders, (SELECT count(*) FROM public.closing_checklist_items) AS closing_checklist_items, (SELECT count(*) FROM public.transactions) AS transactions, (SELECT count(*) FROM public.transaction_participants) + (SELECT count(*) FROM public.transaction_deadlines) + (SELECT count(*) FROM public.transaction_title_escrow) + (SELECT count(*) FROM public.transaction_repair_negotiations) + (SELECT count(*) FROM public.transaction_timeline) AS r6_five_tables_rows, (SELECT count(*) FROM pg_policies WHERE schemaname='public' AND permissive='RESTRICTIVE') AS public_restrictive, (SELECT string_agg(tablename||'.'||policyname, ', ') FROM pg_policies WHERE schemaname='public' AND permissive='RESTRICTIVE') AS restrictive_names
```
Result:
- public_tables 813 · anon_truncate_tables **809** · authenticated_truncate_tables **810** · public_functions_mentioning_truncate 0.
- Deal tables: transaction_documents 0 · transaction_lenders 1 · closing_checklist_items 0 · transactions 2 · r6_five_tables_rows 0.
- public_restrictive 4: `tier_budgets.tier_budgets_delete_needs_write_role`, `transaction_cost_breakdown.transaction_cost_breakdown_delete_needs_write_role`, `tier_distributions.tier_distributions_delete_needs_write_role`, `business_expenses.business_expenses_delete_needs_write_role`.

## LR52 — LIVE READ 2026-12-07T17:57:58Z (the transaction-coordinator assignment tables behind the OC-5 arm: policies and COUNTS)
```sql
SELECT now() AS read_at, tablename, policyname, cmd, permissive, roles::text AS roles, left(coalesce(qual,''),260) AS qual, (SELECT count(*) FROM public.transaction_coordinators) AS tc_rows, (SELECT count(*) FROM public.transaction_assignments) AS assignment_rows, (SELECT count(*) FROM public.transactions WHERE coordinator_id IS NOT NULL) AS deals_with_coordinator, (SELECT count(*) FROM public.users WHERE user_type='tc') AS tc_seats FROM pg_policies WHERE schemaname='public' AND tablename IN ('transaction_coordinators','transaction_assignments') ORDER BY 2,3
```
Result: 2 policies.
- `transaction_assignments.tca_brokerage` (ALL, PERMISSIVE, `{public}`, qual `(brokerage_id = current_user_brokerage_id())`).
- `transaction_coordinators.tc_brokerage` (ALL, PERMISSIVE, `{public}`, the same qual).
- Counts: tc_rows 0 · assignment_rows 0 · deals_with_coordinator 0 · tc_seats 1.

Reading: every seat of a tenant can read both tables, so Packet 2's tc arm can see the caller's own assignment.

## LR53 — REFUSED BY THE DATABASE 2026-12-07T17:58:59Z (nothing ran; recorded because it failed)
A hand-written first form of LR54 had unbalanced parentheses. The database answered `42601: syntax error at or near ")"`. The SELECT was then generated mechanically from the packet file (each USING / WITH CHECK expression extracted by balanced parentheses) and re-run as LR54.

## LR54 — LIVE READ 2026-12-07T17:59:28Z (parse proof: every USING / WITH CHECK expression of the OC-5-revised m1348, read as a WHERE clause on its own table)
```sql
SELECT now() AS read_at, (SELECT count(*) FROM public.closing_checklist_items WHERE (brokerage_id = current_user_brokerage_id() and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.buyer_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.seller_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()))))) AS trx_agent_closing_checklist_items_with_check, (SELECT count(*) FROM public.closing_checklist_items WHERE (brokerage_id = current_user_brokerage_id() and (current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid()) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid()))))))) AS trx_broker_closing_checklist_items_using, (SELECT count(*) FROM public.closing_checklist_items WHERE (brokerage_id = current_user_brokerage_id() and ((current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id())) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid()) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid()))))))) AS trx_broker_closing_checklist_items_with_check, (SELECT count(*) FROM public.transaction_lenders WHERE (brokerage_id = current_user_brokerage_id() and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.buyer_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.seller_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()))))) AS trx_agent_transaction_lenders_with_check, (SELECT count(*) FROM public.transaction_lenders WHERE (brokerage_id = current_user_brokerage_id() and (current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid()) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid()))))))) AS trx_broker_transaction_lenders_using, (SELECT count(*) FROM public.transaction_lenders WHERE (brokerage_id = current_user_brokerage_id() and ((current_user_type() = any (array['broker','broker_owner','broker_admin','admin','compliance_officer']) and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id())) or (current_user_type() = 'tc' and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.coordinator_id in (select c.id from public.transaction_coordinators c where c.user_id = auth.uid()) or t.id in (select ta.transaction_id from public.transaction_assignments ta join public.transaction_coordinators c on c.id = ta.coordinator_id where c.user_id = auth.uid()))))))) AS trx_broker_transaction_lenders_with_check, (SELECT count(*) FROM public.transaction_documents WHERE (brokerage_id = current_user_brokerage_id() and transaction_id in (select t.id from public.transactions t where t.brokerage_id = current_user_brokerage_id() and (t.agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.buyer_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()) or t.seller_agent_id in (select a.id from public.agents a where a.user_id = auth.uid()))))) AS trx_agent_transaction_documents_with_check, auth.uid() IS NULL AS reader_has_no_auth_uid
```
Result: all 7 counts are 0 and `reader_has_no_auth_uid` is true.
- trx_agent_closing_checklist_items_with_check
- trx_broker_closing_checklist_items_using
- trx_broker_closing_checklist_items_with_check
- trx_agent_transaction_lenders_with_check
- trx_broker_transaction_lenders_using
- trx_broker_transaction_lenders_with_check
- trx_agent_transaction_documents_with_check

Reading:
- Every expression the OC-5-revised m1348 stages parses and name-resolves against the live schema: `transaction_coordinators.user_id`, `transaction_assignments.coordinator_id` and `transactions.coordinator_id` all exist.
- With no `auth.uid()`, no expression admits a row.
- This is a parse proof, not a session test.

## LR55 — LIVE READ 2026-12-07T18:48:27Z (BEFORE state for Packets 3–6: the m1349 dry-run counts, contacts.isa_user_id, video_templates.brokerage_id, the contact-type CHECK and census, the AI ISA default; counts only)
```sql
SELECT now() AS read_at, current_user AS reader, (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='video_templates' AND column_name='brokerage_id') AS video_templates_brokerage_id_col, (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='video_templates') AS video_templates_cols, (SELECT count(*) FROM public.video_templates) AS video_templates_rows, (SELECT count(*) FROM pg_indexes WHERE schemaname='public' AND indexname IN ('video_templates_brokerage_id_idx','contacts_isa_user_id_idx')) AS packet_indexes_present, (SELECT count(*) FROM information_schema.columns WHERE table_schema='public' AND table_name='contacts' AND column_name='isa_user_id') AS contacts_isa_user_id_col, (SELECT count(*) FROM pg_trigger WHERE tgrelid='public.contacts'::regclass AND tgname='contacts_isa_user_same_tenant') AS isa_trigger_present, (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname='public' AND p.proname='contacts_isa_user_same_tenant') AS isa_function_present, (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname='contacts_contact_type_check') AS contact_type_check, (SELECT string_agg(coalesce(contact_type,'NULL')||'='||n, ', ' ORDER BY contact_type) FROM (SELECT contact_type, count(*) AS n FROM public.contacts GROUP BY contact_type) s) AS contact_type_census, (SELECT column_default FROM information_schema.columns WHERE table_schema='public' AND table_name='ai_isa_settings' AND column_name='is_active') AS ai_isa_is_active_default, (SELECT count(*) FROM public.ai_isa_settings) AS ai_isa_settings_rows, (SELECT count(*) FROM public.organization_members) AS organization_members_rows, (SELECT count(*) FROM public.organization_members WHERE scope_kind='tenant' AND access_level='leadership' AND revoked_at IS NULL) AS active_tenant_leadership_rows, (SELECT count(*) FROM public.brokerages WHERE billing_metadata->'provisioning' ? 'owner_user_id') AS brokerages_with_provisioning_owner, (SELECT count(*) FROM public.brokerages b JOIN public.users u ON u.id::text = b.billing_metadata->'provisioning'->>'owner_user_id' AND u.brokerage_id = b.id WHERE b.deleted_at IS NULL AND u.user_type IN ('admin','broker','broker_owner','broker_admin') AND NOT EXISTS (SELECT 1 FROM public.organization_members m WHERE m.brokerage_id = b.id AND m.user_id = u.id AND m.scope_kind = 'tenant' AND m.revoked_at IS NULL)) AS m1349_would_insert, (SELECT count(*) FROM public.organization_members m JOIN public.brokerages b ON b.id = m.brokerage_id JOIN public.users u ON u.id = m.user_id AND u.brokerage_id = b.id WHERE m.scope_kind = 'tenant' AND m.revoked_at IS NULL AND m.access_level = 'member' AND u.id::text = b.billing_metadata->'provisioning'->>'owner_user_id' AND u.user_type IN ('admin','broker','broker_owner','broker_admin')) AS m1349_would_upgrade, (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version > '20261203134223') AS migrations_after_m1346
```
Result: reader `postgres`.
- video_templates: `brokerage_id` column 0 · 13 columns · 5 rows.
- Packet indexes present: 0.
- contacts: `isa_user_id` column 0 · trigger `contacts_isa_user_same_tenant` 0 · its function 0.
- `contacts_contact_type_check` = `CHECK ((contact_type = ANY (ARRAY['buyer'::text, 'seller'::text, 'both'::text, 'lifetime_customer'::text, 'sphere'::text, 'vendor'::text, 'referral_partner'::text, 'other'::text])))`.
- Census: buyer=2, lifetime_customer=1, seller=1.
- ai_isa_settings: `is_active` default `false` · 0 rows.
- organization_members: 0 rows · 0 active tenant leadership rows.
- Brokerages with a provisioning owner record: 0.
- **m1349_would_insert 0 · m1349_would_upgrade 0.**
- schema_migrations rows after m1346: **0**.

## LR56 — LIVE READ 2026-12-07T18:51:40Z (column nullability, defaults and constraints behind the Packet 3 INSERT and the Packet 6 UPDATEs)
```sql
SELECT now() AS read_at, c.table_name, c.column_name, c.data_type, c.is_nullable, left(coalesce(c.column_default,''),60) AS column_default, (SELECT string_agg(k.conname || ': ' || left(pg_get_constraintdef(k.oid),160), ' | ') FROM pg_constraint k JOIN pg_attribute a ON a.attrelid = k.conrelid AND a.attnum = ANY (k.conkey) WHERE k.conrelid = ('public.' || c.table_name)::regclass AND a.attname = c.column_name AND k.contype IN ('c','f','u')) AS constraints_on_column FROM information_schema.columns c WHERE c.table_schema = 'public' AND ((c.table_name = 'organization_members') OR (c.table_name = 'contacts' AND c.column_name IN ('tags','metadata','contact_type','updated_at')) OR (c.table_name = 'video_templates' AND c.column_name IN ('id','is_active'))) ORDER BY c.table_name, c.ordinal_position
```
Result:
- **organization_members**
  - Every column the m1349 INSERT names exists.
  - `brokerage_id`, `user_id`, `role` (default `'member'`, no CHECK), `scope_kind`, `access_level`, `source`, `evidence` (default `'{}'`) and `updated_at` are NOT NULL. The INSERT supplies each.
  - `organization_id` and `organization_type` are nullable. The INSERT omits them.
  - CHECKs: `access_level` ∈ {member, leadership}; `scope_kind` ∈ {tenant, location, team}; `source` ∈ {provisioning, invite, transfer, admin_grant}.
  - `organization_members_scope_shape_check` requires tenant scope to have NULL `location_id` and `team_id`, which the INSERT supplies.
- **contacts**
  - `contact_type` is nullable text with the 8-value CHECK.
  - `tags` is a nullable array with no default.
  - `metadata` is nullable jsonb, default `'{}'`.
  - `updated_at` defaults to `now()`.
- **video_templates**
  - `id` is uuid, default `gen_random_uuid()`.
  - `is_active` defaults to `true`.

## LR57 — LIVE READ 2026-12-07T19:07:10Z (`contacts.tc_user_id`: the column, every public function and policy that names it, the triggers on contacts, and how many contacts carry a coordinator; counts and names only)
```sql
WITH col AS (SELECT count(*)::int AS n, coalesce(max(data_type), '') AS data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'tc_user_id'), fns AS (SELECT count(*)::int AS n FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace WHERE ns.nspname = 'public' AND p.prosrc ILIKE '%tc_user_id%'), pols AS (SELECT count(*)::int AS n FROM pg_policies WHERE schemaname = 'public' AND (coalesce(qual, '') ILIKE '%tc_user_id%' OR coalesce(with_check, '') ILIKE '%tc_user_id%')), trg AS (SELECT count(*)::int AS n, coalesce(string_agg(t.tgname::text || ' -> ' || t.tgfoid::regproc::text, ', ' ORDER BY t.tgname), '') AS names FROM pg_trigger t WHERE t.tgrelid = 'public.contacts'::regclass AND NOT t.tgisinternal), cnt AS (SELECT count(*)::int AS total, count(*) FILTER (WHERE tc_user_id IS NOT NULL)::int AS with_coordinator FROM public.contacts) SELECT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS read_at, col.n AS tc_user_id_column, col.data_type, fns.n AS public_functions_naming_tc_user_id, pols.n AS public_policies_naming_tc_user_id, trg.n AS non_internal_triggers_on_contacts, trg.names AS trigger_names, cnt.total AS contacts_total, cnt.with_coordinator AS contacts_with_tc_user_id FROM col, fns, pols, trg, cnt
```
Result:
- `contacts.tc_user_id` exists: 1 column, `uuid`.
- Public functions whose source names `tc_user_id`: **0**. Public policies whose USING or WITH CHECK names it: **0**.
- Non-internal triggers on `contacts`: **1**, `trg_contacts_emit_agent_assigned` → `emit_contact_agent_assigned`. That trigger function does not name `tc_user_id`, because the function count above is 0.
- Contacts: 4 in total; **0** carry a coordinator (`tc_user_id IS NOT NULL`).
- **Finding:** a WRITER-LESS READ. Code reads `contacts.tc_user_id` (for example `lib/auth/agent-work-oversight.ts`, `resolveAssignedWork`, the coordinator branch). No function, trigger or policy writes it, and no row carries a value. So every coordinator's assigned-contact list is empty today. Wave 159 closes it in code: lane A0 adds the one write door, assigning a coordinator or a human ISA to a contact. The ISA branch of that door is a registered pending WRITE under Packet 4 (m1350) of `WAVE159-OWNER-SQL-PACKETS.md`.
- This read cannot see a write made from code, such as a service-client UPDATE. Lane 159B checked the code on head `c84c59cd3`: every mention of `tc_user_id` in `app/` and `lib/` is a read (`select` / `eq`) or prose. That includes the readers in `representation-review.ts`, `representation-gate.ts`, `notification-engine.ts`, `approval-authority.ts` and `agent-work-oversight.ts`. The one other key named `tc_user_id`, in `lib/esign/addendum-signature-request.ts:1333`, is a field inside a proposal's JSON `attention` object, not a write to the contacts column.
- **Closed in code on head `f20fff17d`.** Lane A0's `contactHelperAssignmentAction` (`app/actions/contact-reassignment.ts`) is now the one writer of `contacts.tc_user_id`, and the ISA write is registered under Packet 4. The live count stays 0 until someone assigns a coordinator.

## LR58 — LIVE READ 2026-12-07T19:25:41Z (BEFORE state for Packet 7, m1353: the contract-type CHECK, the receipts table's triggers, function, rows, row security and policies; counts and names only)
```sql
SELECT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS read_at, current_user AS reader, (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'platform_contract_templates_contract_type_check') AS contract_type_check, (SELECT count(*) FROM public.platform_contract_templates) AS templates_rows, (SELECT coalesce(string_agg(contract_type || '=' || n, ', ' ORDER BY contract_type), '') FROM (SELECT contract_type, count(*) AS n FROM public.platform_contract_templates GROUP BY contract_type) s) AS templates_by_type, (SELECT coalesce(string_agg(tgname::text, ', ' ORDER BY tgname), '') FROM pg_trigger WHERE tgrelid = 'public.platform_tos_acceptances'::regclass AND NOT tgisinternal) AS tos_triggers, (SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid = p.pronamespace WHERE ns.nspname = 'public' AND p.proname = 'platform_tos_acceptances_document_receipt_is_final') AS receipt_function_present, (SELECT count(*) FROM public.platform_tos_acceptances) AS tos_rows, (SELECT count(*) FROM public.platform_tos_acceptances WHERE position('@' IN tos_version) > 0) AS tos_document_receipt_rows, (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.platform_tos_acceptances'::regclass) AS tos_rls_on, (SELECT count(*) FROM pg_policies WHERE schemaname = 'public' AND tablename = 'platform_tos_acceptances') AS tos_policies, (SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_tos_acceptances') AS tos_columns, (SELECT count(*) FROM supabase_migrations.schema_migrations WHERE version > '20261203134223') AS migrations_after_m1346
```
Result: reader `postgres`.
- `platform_contract_templates_contract_type_check` = `CHECK ((contract_type = ANY (ARRAY['subscription_agreement'::text, 'privacy_notice'::text, 'consent_wording'::text])))`.
- `platform_contract_templates`: 0 rows, so the by-type census is empty.
- `platform_tos_acceptances`: 7 columns, 0 rows, 0 document receipts (a `tos_version` containing `@`). Row security is ON with 0 policies.
- Non-internal triggers on `platform_tos_acceptances`: none. Function `platform_tos_acceptances_document_receipt_is_final`: 0.
- schema_migrations rows after m1346: **0**.

## LR59 — LIVE READ 2026-12-07T19:25:51Z (BEFORE state for Packet 8, m1354: the three new indexes, the file's three pre-flight duplicate checks as group COUNTS, the row counts, and the m179 unique index)
```sql
SELECT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS read_at, (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('presentation_sections_one_part_per_chapter_reel', 'listing_presentations_one_released_series_per_appointment', 'remotion_renders_one_live_meeting_reel_per_presentation')) AS packet_indexes_present, (SELECT count(*) FROM public.presentation_sections) AS sections_rows, (SELECT count(*) FROM public.presentation_sections WHERE body->'chapter_video'->>'ai_video_project_id' IS NOT NULL) AS sections_with_chapter_reel, (SELECT count(*) FROM (SELECT 1 FROM public.presentation_sections WHERE body->'chapter_video'->>'ai_video_project_id' IS NOT NULL GROUP BY body->'chapter_video'->>'ai_video_project_id' HAVING count(*) > 1) s) AS preflight1_duplicate_groups, (SELECT count(*) FROM public.listing_presentations) AS presentations_rows, (SELECT count(*) FROM public.listing_presentations WHERE appointment_id IS NOT NULL AND delivery_approved_at IS NOT NULL) AS released_with_appointment, (SELECT count(*) FROM (SELECT 1 FROM public.listing_presentations WHERE appointment_id IS NOT NULL AND delivery_approved_at IS NOT NULL GROUP BY brokerage_id, appointment_id, coalesce(presentation_type, 'listing') HAVING count(*) > 1) s) AS preflight2_duplicate_groups, (SELECT count(*) FROM public.remotion_composition_renders) AS renders_rows, (SELECT count(*) FROM public.remotion_composition_renders WHERE entity_type = 'listing_presentation' AND composition_id = 'CMAReel' AND render_status IN ('queued', 'rendering', 'succeeded')) AS live_meeting_cma_reels, (SELECT count(*) FROM (SELECT 1 FROM public.remotion_composition_renders WHERE entity_type = 'listing_presentation' AND composition_id = 'CMAReel' AND render_status IN ('queued', 'rendering', 'succeeded') GROUP BY brokerage_id, entity_id HAVING count(*) > 1) s) AS preflight3_duplicate_groups, (SELECT count(*) FROM pg_indexes WHERE schemaname = 'public' AND tablename = 'presentation_sections' AND indexdef ILIKE '%UNIQUE%' AND indexdef ILIKE '%presentation_id%' AND indexdef ILIKE '%section_key%') AS m179_unique_section_index
```
Result:
- Packet indexes present: **0** of 3.
- Pre-flight duplicate groups: **0 / 0 / 0**.
- Row counts:
  - `presentation_sections`: 0 rows, 0 with a chapter reel.
  - `listing_presentations`: 0 rows, 0 released with an appointment.
  - `remotion_composition_renders`: 0 rows, 0 live meeting CMA reels.
- The m179 UNIQUE (presentation_id, section_key) index: present, 1.
- Every column the packet's index predicates name exists: the read names each one, and a missing column would have refused it (42703).

## LR60 — LIVE READ 2026-12-07T19:25:54Z (BEFORE state for Packet 9, m1372: the approval-status CHECK, the column's default and nullability, and a status census)
```sql
SELECT to_char(now() AT TIME ZONE 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS read_at, (SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'marketing_assets_approval_status_check') AS approval_status_check, (SELECT column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'marketing_assets' AND column_name = 'approval_status') AS approval_status_default, (SELECT is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'marketing_assets' AND column_name = 'approval_status') AS approval_status_nullable, (SELECT count(*) FROM public.marketing_assets) AS assets_rows, (SELECT coalesce(string_agg(coalesce(approval_status, 'NULL') || '=' || n, ', ' ORDER BY approval_status), '') FROM (SELECT approval_status, count(*) AS n FROM public.marketing_assets GROUP BY approval_status) s) AS assets_by_status, (SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.marketing_assets'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) ILIKE '%approval_status%') AS checks_naming_approval_status
```
Result:
- `marketing_assets_approval_status_check` = `CHECK ((approval_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text])))`.
- Default `'draft'::text`, NOT NULL. The default is a value the CHECK refuses: an INSERT that leaves the column out is refused (23514).
- `marketing_assets`: 0 rows, so the status census is empty.
- CHECKs that name `approval_status`: 1.
