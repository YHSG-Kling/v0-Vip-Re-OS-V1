# Wave 159 — owner SQL packets (lane 159B)

**Status: NOT APPLIED.** Every packet below is staged SQL. No lane, agent or integrator runs it.

- **Who runs it:** the owner, or platform-owner execution with the owner's explicit approval recorded first, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`.
- **What a lane did:** lane 159B only READ the live database, through catalog SELECTs and counts. Every query and every result is in `WAVE159-LIVE-SECURITY-READBACK.md` Appendix A (LR01–LR31, 2026-12-04).
- **The guard that holds this:** `scripts/wave159-b-guard.ts` fails when:
  - a staged packet loses its `-- OWNER SQL PACKET — NOT APPLIED — Wave 159` header;
  - a migration newer than the last one applied live carries neither that header nor an owner-approval stamp;
  - any code in `app/`, `lib/`, `components/`, `hooks/` or `supabase/functions/` names a table, column or function that exists only in a packet.

**How a packet becomes live.**
1. The owner runs the BEFORE readback. If any value differs from the expectation, STOP.
2. The owner runs the change, then the AFTER readback, and saves both results.
3. The owner replaces the packet's first line with `-- OWNER APPROVED AND APPLIED <date> — <who> — <where the saved result is> — Wave 159`.
   Keep the closing `Wave 159`. `scripts/wave158-n-guard.ts` uses the wave named on a first line to tell this wave's m13NN files from Wave 158's. Without it, an applied packet would be judged as a Wave 158 file.
4. After that, the integrator regenerates the schema caches (CLAUDE.md §3). Only then may code use the new schema.

| # | File | What it does | Rows it touches (LR) | Risk |
|---|---|---|---|---|
| 1 | `supabase/migrations/m1347-an-opt-out-keeps-its-origin-and-is-never-erased.sql` | Adds immutable origin provenance to the platform do-not-contact list. The list can never be deleted from or truncated. **The m1346 FK is kept.** | 0 (LR06) | Low data risk. The superadmin removal door is refused by design. |
| 2 | `supabase/migrations/m1348-three-more-deal-tables-take-a-row-only-onto-a-deal-the-writer-is-on.sql` | Applies the §R.6 fix to the three deal tables OUTSIDE the WAVE156 packet: `closing_checklist_items`, `transaction_lenders`, `transaction_documents`. | 0 (policies only; LR30: 0 / 1 / 0 rows) | Low. A plain agent loses deal-less `transaction_documents` inserts (0 such rows today). |

The Wave 158 migrations that are already live are NOT packets here. Their acceptance and their exact rollback SQL are in `WAVE159-LIVE-SECURITY-READBACK.md` §3.

---

## Packet 1 — m1347: an opt-out keeps where it came from, and is never erased (acceptance 19)

**Who runs it:** the owner. The `data_steward` validates the provenance and the `compliance_officer` validates the never-erase rule.

**Why.** Read live 2026-12-04 (LR06, LR11, LR12, LR28, LR31):
- `platform_suppression_list` has one FK, m1346's `source_brokerage_id → brokerages ON DELETE SET NULL`.
  - A brokerage deletion therefore keeps the opt-out but forgets where it came from.
- Nothing makes the list append-only:
  - `psl_del_p` lets a platform-admin session delete a row.
  - The service role deletes rows in `removeSuppressionEntryAction` (`app/actions/superadmin/suppression.ts:146`).
  - `anon` and `authenticated` hold TRUNCATE on the table, which row security does not govern.

**BEFORE readback** (expected values from 2026-12-04):
```sql
SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_suppression_list';  -- 10
SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.platform_suppression_list'::regclass AND NOT tgisinternal;           -- 0
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'platform_suppression_list_source_brokerage_id_fkey';      -- FOREIGN KEY (source_brokerage_id) REFERENCES brokerages(id) ON DELETE SET NULL
SELECT has_table_privilege('authenticated', 'public.platform_suppression_list', 'TRUNCATE');                                -- true
SELECT count(*) FROM public.platform_suppression_list;                                                                       -- 0 (record it)
```

**The change** (verbatim in the file, one transaction):
1. Two nullable columns are added:
   - `origin_brokerage_id uuid`, with **no** FK;
   - `origin_recorded_at timestamptz`.
   - A backfill sets both from `source_brokerage_id` and `created_at` (0 rows today).
2. `platform_suppression_list_origin_stamp()` is a BEFORE INSERT trigger. It stamps the origin from the row being written, so a caller cannot supply or forge it.
3. `platform_suppression_list_never_erased()` runs as a BEFORE UPDATE OR DELETE row trigger and as a BEFORE TRUNCATE statement trigger.
   - It refuses every DELETE and TRUNCATE (42501).
   - It refuses every UPDATE except the one the FK itself performs: `source_brokerage_id` set to NULL, with every other column unchanged.
   - The service role is bound too.
4. `REVOKE TRUNCATE … FROM anon, authenticated`.

**AFTER readback:**
```sql
SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'platform_suppression_list'
  AND column_name IN ('origin_brokerage_id', 'origin_recorded_at');                                                         -- 2 rows
SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.platform_suppression_list'::regclass AND NOT tgisinternal ORDER BY 1;  -- never_erased, never_truncated, origin_stamp
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'platform_suppression_list_source_brokerage_id_fkey';      -- unchanged (the FK is kept)
SELECT has_table_privilege('authenticated', 'public.platform_suppression_list', 'TRUNCATE');                                -- false
SELECT count(*) FROM public.platform_suppression_list;                                                                       -- the BEFORE number
```

**Two-tenant rehearsal.** Run it in ONE transaction that ends in `ROLLBACK`, and save the output:
1. Insert a throw-away brokerage and one suppression row naming it.
2. Delete that brokerage. Expect `source_brokerage_id` NULL and `origin_brokerage_id` equal to its id.
3. `DELETE` the row. Expect 42501.
4. `UPDATE … SET reason = 'manual_admin'`. Expect 42501.
5. `TRUNCATE`. Expect 42501.
6. `ROLLBACK`.

**Rollback** (exact; it keeps the two columns because they hold provenance):
```sql
BEGIN;
DROP TRIGGER IF EXISTS platform_suppression_list_never_truncated ON public.platform_suppression_list;
DROP TRIGGER IF EXISTS platform_suppression_list_never_erased ON public.platform_suppression_list;
DROP TRIGGER IF EXISTS platform_suppression_list_origin_stamp ON public.platform_suppression_list;
DROP FUNCTION IF EXISTS public.platform_suppression_list_never_erased();
DROP FUNCTION IF EXISTS public.platform_suppression_list_origin_stamp();
GRANT TRUNCATE ON public.platform_suppression_list TO anon, authenticated;
COMMIT;
-- destructive, separate: ALTER TABLE public.platform_suppression_list DROP COLUMN origin_recorded_at, DROP COLUMN origin_brokerage_id;
```

**What the owner accepts by applying.**
- `removeSuppressionEntryAction` (superadmin) stops working. Its DELETE is refused, and it returns `{ ok: false }` with the refusal text, so nothing reports a removal that did not happen.
- An entry recorded in error becomes an owner decision with its own evidence, never a delete.
- Once m1347 is live and the schema cache is regenerated, a code lane may build a lift-as-evidence path. **No code may name the two columns before then.** The guard enforces this.

**Not covered by this packet** (owner decision, LR31):
- The TENANT-level list `contact_suppression_list` cascades away with its brokerage: `contact_suppression_list_brokerage_id_fkey ON DELETE CASCADE`.
- Today that is reachable only through the creation rollback of a seconds-old tenant (`lib/kernel/tenant-creation-rollback.ts`).
- `reopenLeadOnInboundConsent` (`lib/lead-intent/lead-opt-out.ts:749`) deletes tenant rows when the person consents again. That is a consented lift, not an erasure of the platform wall.

## Packet 2 — m1348: three more deal tables take a row only onto a deal the writer is on

**Who runs it:** the owner, with or after the WAVE156 §R.6 packet (still HELD; LR04 and LR46 show it unapplied). The agent statements are the §R.6 text verbatim, applied to three more tables. The broker statements follow §R.6 except for one difference, required by OC-5: `tc` reaches only assigned deals.

**Why.**
- LR29 shows `trx_agent_closing_checklist_items`, `trx_agent_transaction_lenders` and `trx_agent_transaction_documents` with `WITH CHECK (brokerage_id = current_user_brokerage_id())`.
  - That CHECK never names the deal, so any seat can insert onto any deal id, including another tenant's.
- `RLS-ADJUDICATION.tsv` marks these doors NOT_CONFINED: rows 224, 225, 227, 229, 231 and 235 (`transaction_documents`), and row 590 (`transaction_lenders`).

**BEFORE readback.** Expect exactly these fingerprints, and STOP if any differs:
```sql
SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
 WHERE schemaname = 'public' AND tablename IN ('closing_checklist_items','transaction_lenders','transaction_documents')
   AND policyname LIKE 'trx\_%' ORDER BY 1;
-- trx_agent_closing_checklist_items   661d0f78f20bd64963089c673ea40f33
-- trx_agent_transaction_documents     83b4d9ad3621fe3d3ce9c85e2926b98f
-- trx_agent_transaction_lenders       271508dc18a45b1cc2f6b389a0587258
-- trx_broker_closing_checklist_items  76197bd93fd6d36018d91562964de6e3
-- trx_broker_transaction_documents    92f8469918a08193d54504f9e9f52e33   (NOT changed by this packet)
-- trx_broker_transaction_lenders      5074ce042a7dfd95a86e70637b07db82
```

**The change** (verbatim in the file): five `ALTER POLICY` statements in one transaction.
- **Agent WITH CHECK.** The deal must be in the writer's tenant AND the writer must be an agent on it.
- **Broker policy** (checklist and lenders only):
  - It names `broker, broker_owner, broker_admin, admin, compliance_officer`.
  - It drops the dead name `super_admin`.
  - On write it requires the deal to be in the tenant.
- **Transaction coordinators** (owner correction OC-5, 2026-12-07; revised the same day):
  - `tc` is no longer tenant-wide on these two tables. A `tc` seat reads and writes a row only when the row's deal is assigned to it, through `transactions.coordinator_id` or a `transaction_assignments` row whose `transaction_coordinators.user_id` is the caller.
  - This is the rule `lib/auth/deal-work-ownership.ts` already applies in code.
  - LR52 (2026-12-07) counted 1 `tc` seat, 0 coordinator rows, 0 assignment rows and 0 deals with a coordinator. Today that seat reaches no checklist or lender row by its own session until a deal is assigned to it.
  - LR54 (2026-12-07) evaluated every USING and WITH CHECK expression of this file as a read-only `WHERE` clause on its own table. All seven parse and resolve their names on the live database. Read with no signed-in user, they admit 0 rows, including the 1 live `transaction_lenders` row.
- No USING clause on an agent policy changes.

**AFTER readback:**
- Run the same SELECT.
  - Five fingerprints change.
  - `trx_broker_transaction_documents` still reads `92f84699…`.
- Then sign in as a contact seat and as a vendor seat of a test tenant. An INSERT into each table must be refused (42501).
- Sign in as an agent on deal D of tenant A. Inserting onto deal D succeeds. Inserting onto a deal of tenant B is refused.
- Assign deal D to a test `tc` seat of tenant A. That seat must:
  - succeed inserting a checklist row onto D;
  - be refused (42501) inserting onto an unassigned deal E of tenant A;
  - read no checklist or lender row of E (OC-5).

**Rollback** (exact; restores the LR29 text; reopens cross-tenant inserts, so use it only to undo a measured breakage):
```sql
BEGIN;
ALTER POLICY trx_agent_closing_checklist_items ON public.closing_checklist_items WITH CHECK (brokerage_id = current_user_brokerage_id());
ALTER POLICY trx_agent_transaction_lenders ON public.transaction_lenders WITH CHECK (brokerage_id = current_user_brokerage_id());
ALTER POLICY trx_agent_transaction_documents ON public.transaction_documents WITH CHECK (brokerage_id = current_user_brokerage_id());
ALTER POLICY trx_broker_closing_checklist_items ON public.closing_checklist_items
  USING ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])))
  WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])));
ALTER POLICY trx_broker_transaction_lenders ON public.transaction_lenders
  USING ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])))
  WITH CHECK ((brokerage_id = current_user_brokerage_id()) AND (current_user_type() = ANY (ARRAY['broker'::text, 'admin'::text, 'super_admin'::text, 'tc'::text])));
COMMIT;
```

## Owner actions behind the 2026-12-07 live readback
None of these adds new SQL. Each cites the owner SQL that already exists, so there is one copy of every statement.

The verdicts are in `docs/operations/WAVE159-LIVE-SECURITY-READBACK.md` §8. Every action below runs on project `hrvaqgvukzxfskkcrwbt`, by the owner only.

**R-1 — Five private document buckets.** `agent-documents`, `brokerage-forms`, `client-documents`, `offer-documents` and `transaction-documents`.
- **Before:** run LR45 (readback §8). Expect 19 BUCKET-WIDE PERMISSIVE `authenticated` policies, 0 RESTRICTIVE and 0 objects. STOP if objects > 0.
- **Do:** OWNER-SQL.md §F / §G, in the order of §N.1.
  - Run it as `supabase_storage_admin` (Dashboard → Storage → Policies, or the SQL editor). `postgres` is refused 42501.
- **After:**
  - Positive: LR45 shows 0 BUCKET-WIDE rows on the five buckets, with each bucket's policies naming the tenant folder.
  - Negative: a seat of tenant A is refused a read and an upload under tenant B's folder.
- **Rollback:** OWNER-SQL.md §Q.2 (`brokerage-forms`), and the per-bucket rollbacks under §F / §G.

**R-2 — `listing-media` tenant folders.**
- **Before:** LR45 shows 4 PERMISSIVE, 0 RESTRICTIVE.
- **Do:** OWNER-SQL.md §M.1 (the L3 verdict), as `supabase_storage_admin`.
- **After:**
  - Positive: LR45 shows the RESTRICTIVE tenant-folder policy present.
  - Negative: tenant A's seat is refused an upload into tenant B's listing folder. The public read still serves a published photo.
- **Rollback:** the §M.1 rollback block.

**R-3 — §R.6 on the five deal tables.**
- **Before:** LR46 fingerprints, equal to LR04 (2026-12-04).
- **Do:** `docs/operations/WAVE156-R6-DEAL-TABLE-POLICY-PACKET.md` (OWNER-SQL §R.6).
- **After:** the packet's own AFTER and two-tenant script.
- **Rollback:** the packet's own rollback.
- **OC-5 conflict:** that held text keeps `tc` in its tenant-wide broker tier. Under OC-5, a `tc` reaches only assigned deals. Before running it, the owner should take the same assigned-deal arm Packet 2 now uses, or rule otherwise.

**R-4 — m1348** (Packet 2 above).

**R-5 — m1347** (Packet 1 above).
- Separate finding, LR50: `anon` and `authenticated` hold TRUNCATE and DELETE on `platform_suppression_list`. TRUNCATE ignores row security.
- Packet 1's `REVOKE TRUNCATE` closes the TRUNCATE half for this table.

**R-6 — Four portal seed seats.**
- **Before:** LR47. Expect 4 unlinked `contact` seats (…0013–…0016), each with exactly 1 same-tenant same-email unlinked contact and 0 other-tenant matches.
- **Do:** OWNER-SQL.md §I Remediation A (§N.2 order).
- **After:**
  - Positive: LR47 shows `linked_to_contact = true` ×4.
  - Negative: each seed seat signed in is refused another tenant's portal.
- **Rollback:** the §I rollback block.

**R-7 — Office scope at the database layer. NO PACKET YET.**
- LR49: 0 policies name a location, office, `organization_members` or managing broker. The positive control (`team_lead_id`) found 8.
- Office scope (OC-2) exists only in application code: `lib/kernel/resolve-user-office.ts`, which uses the service client.
- `transactions`, `vendors` and both agreement tables carry no `location_id` (digest §5–§6). An office-scope RLS packet first needs an office anchor on those tables. A lane must draft it; nothing is staged here.

**R-8 — Default TRUNCATE grants** (hardening; no packet).
- LR51: `anon` holds TRUNCATE on 809 of 813 public tables, and `authenticated` on 810.
- PostgREST exposes no TRUNCATE, and no public function body names TRUNCATE (0). So today the API does not reach these grants.
- A `REVOKE TRUNCATE … FROM anon, authenticated` sweep is the owner's choice.

## Other cross-tenant shapes found, with no packet drafted
These are from `RLS-ADJUDICATION.tsv`. They are listed for the security lanes and the owner. No SQL is staged for them.

**`closing_disclosure_agreement_revisions`**
- `cda_revisions_insert` admits any signed-in user, for any `cda_id`.
- Rows affected: 219, 220, 221, 226, 232, 235.

**`marketing_campaigns`**
- `Agents can manage own campaigns` has no tenant predicate.
- Rows affected: 512, 515, 516, 537.

**`automation_logs`, `conversation_insights`, `conversation_intelligence`, `social_media_analytics`**
- Their INSERT CHECK is the constant `true`.
- `conversation_intelligence` and `social_media_analytics` also have an UPDATE CHECK of `true`.
- Rows affected: 1172, 1179.

**`tenant_safety_findings`**
- Its SELECT and UPDATE are gated by user_type only, and the table has no tenant column.
- Row affected: 1311.
- The decision-gated fix is already OWNER-SQL §C (m795).

**The `client-documents` bucket and the four other private buckets**
- Their policies are bucket-wide `authenticated`.
- Row affected: 685.
- The fix is already OWNER-SQL §N.1 / Step 1 of the Wave 158 sheet.
