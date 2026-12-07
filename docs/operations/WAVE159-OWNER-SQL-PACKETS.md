# Wave 159 — owner SQL packets (lane 159B)

**Status: NOT APPLIED.** Every packet below is staged SQL. No lane, agent or integrator runs it.

- **Who runs it:** the owner, or platform-owner execution with the owner's explicit approval recorded first, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`.
- **What a lane did:** lane 159B only READ the live database, through catalog SELECTs and counts. Every query and every result is in `WAVE159-LIVE-SECURITY-READBACK.md`:
  - Appendix A: LR01–LR31, 2026-12-04.
  - Appendix B: LR45–LR57, 2026-12-07.
- **Who wrote the packets:**
  - Packets 1 and 2: lane 159B.
  - Packets 3–6: other lanes (A0, A4 and T).
  - Lane 159B wrote the owner section for each of Packets 3–6 from that file's own header, plus the live reads LR55 and LR56 (2026-12-07). The section cites the file's statements by line rather than copying them, so there is one copy of every statement.
- **One section per staged file.** The guard reads `supabase/migrations/` and fails until every staged Wave 159 file has its own `## Packet` section here.
  - Numbers are allocated in `$S/wave159/MIGRATION-NUMBERS.md`.
  - Lanes L (m1353), D (m1354) and V (m1355) are not merged yet. Their sections are added when they merge.
- **The guard that holds this:** `scripts/wave159-b-guard.ts` fails when:
  - a staged packet loses its `-- OWNER SQL PACKET — NOT APPLIED — Wave 159` header;
  - a migration newer than the last one applied live carries neither that header nor an owner-approval stamp;
  - any code in `app/`, `lib/`, `components/`, `hooks/` or `supabase/functions/` names a table, column or function that exists only in a packet, unless that use is a row under **Code waiting on this packet:** in the packet's own section (below).

**Code waiting on a packet.** Code may use a packet's schema before the owner runs it only when the refusal is read and relayed in words. Such code works before and after the packet; the harm is a refusal that is SWALLOWED (a read that fails a whole list, or a write PostgREST refuses entirely). Each such use is one row in a table under **Code waiting on this packet:** in that packet's section:
- the file, the exported function, read or write, and the packet-only schema it names;
- the proof: a guard key in `package.json` and the id of the assertion that drives the absent-column answer through that function (42703 for a read, PGRST204 for a write) and shows the refusal is relayed.

The guard fails on:
- a use with no row;
- a row whose code is gone;
- a row whose schema is already in `scripts/schema-snapshot.ts` — the packet was applied, so delete the row;
- a row whose guard key or assertion id is missing;
- a row under a packet whose first line no longer says NOT APPLIED.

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
| 3 | `supabase/migrations/m1349-every-owner-of-record-holds-a-recorded-tenant-leadership-grant.sql` (A0, OC-1) | Records a tenant `leadership` grant in `organization_members` for every existing owner of record. | 0 (LR55: would-insert 0, would-upgrade 0) | Low. It is data only. The rollback is keyed on the packet's own evidence markers. |
| 4 | `supabase/migrations/m1350-a-human-isa-is-assigned-a-contact-by-name.sql` (A0, OC-5) | Adds `contacts.isa_user_id`, with a same-tenant trigger. | 0 (additive column) | Low. See the trigger note under Packet 4. |
| 5 | `supabase/migrations/m1351-video-templates-tenant-library.sql` (A4) | Adds a nullable owner column, `video_templates.brokerage_id`. | 0 (LR55: 5 rows, all stay NULL) | Low. No rollback is written in the file; the rollback is in Packet 5. |
| 6 | `supabase/migrations/m1361-contact-type-is-one-of-four.sql` (T) | Tightens `contacts_contact_type_check` to four values or NULL, and sets the AI ISA switch to default ON. | 0 (LR55 census: buyer 2, seller 1, lifetime_customer 1) | Low. The CHECK change needs the vocabulary cache regenerated afterwards. |

The Wave 158 migrations that are already live are NOT packets here. Their acceptance and their exact rollback SQL are in `WAVE159-LIVE-SECURITY-READBACK.md` §3.

---

## Packet 1 — m1347: an opt-out keeps where it came from, and is never erased (acceptance 19)

File: `supabase/migrations/m1347-an-opt-out-keeps-its-origin-and-is-never-erased.sql` (lane 159B).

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
- **Positive:** the SQL above returns:
  - the 2 new columns;
  - the 3 triggers;
  - the unchanged FK;
  - TRUNCATE revoked;
  - the BEFORE row count.
- **Negative:** the rehearsal below shows that DELETE, UPDATE and TRUNCATE are each refused (42501), and that a brokerage deletion leaves the origin in place.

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

File: `supabase/migrations/m1348-three-more-deal-tables-take-a-row-only-onto-a-deal-the-writer-is-on.sql` (lane 159B).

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
- **Positive:**
  - Signed in as an agent on deal D of tenant A, inserting onto deal D succeeds.
  - With deal D assigned to a test `tc` seat of tenant A, that seat succeeds inserting a checklist row onto D.
- **Negative:**
  - Signed in as a contact seat and as a vendor seat of a test tenant, an INSERT into each table is refused (42501).
  - The agent's insert onto a deal of tenant B is refused.
  - The `tc` seat's insert onto an unassigned deal E of tenant A is refused (42501), and that seat reads no checklist or lender row of E (OC-5).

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

## Packet 3 — m1349: every owner of record holds a recorded tenant leadership grant (lane A0, OC-1)

File: `supabase/migrations/m1349-every-owner-of-record-holds-a-recorded-tenant-leadership-grant.sql`.

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it. The `data_steward` validates that each grant names its record.

**Why** (file lines 6–17):
- A new tenant's owner already gets the grant from the one creation sink (`lib/kernel/tenant-creation.ts`).
- This packet records the same grant for every EXISTING owner of record.
- The only owner-of-record fact the live schema holds is `brokerages.billing_metadata.provisioning.owner_user_id`. A seat that merely claims `broker_owner` with no record is not granted (fail closed), and nothing is granted across tenants.
- Meanwhile `lib/kernel/resolve-user-office.ts` already treats the owner of record as tenant-wide, so no legitimate owner waits on this packet.

**BEFORE readback.** Run the file's DRY RUN (lines 22–33): two counts, `would_insert` and `would_upgrade`. Quote them, and STOP if either differs from what you expect.
- LR55 (2026-12-07 18:48 UTC) read them as 0 and 0.
- The same read found: `organization_members` 0 rows; 0 active tenant leadership rows; 0 brokerages carrying a provisioning owner record.
- LR56 confirmed every column the INSERT names exists live:
  - `organization_id` and `organization_type`, which it omits, are nullable;
  - `access_level`, `scope_kind` and `source` CHECKs admit `leadership`, `tenant` and `provisioning`.

**The change** (cited; one transaction, lines 35–64):
1. **Lines 37–49.** An owner of record already holding an ACTIVE tenant `member` row has THAT row raised to `leadership`. The prior level is kept in `evidence.m1349_upgraded_from`.
2. **Lines 51–62.** An owner of record with no active tenant row gets one tenant `leadership` row, with `source = 'provisioning'`. Its evidence is `{basis: owner_of_record, record: …, m1349_backfill: true}`.
3. Both steps require the user's `brokerage_id` to equal the brokerage's, the brokerage not to be deleted, and the seat to be one of admin / broker / broker_owner / broker_admin.

**AFTER readback.** Run the file's READBACK (lines 66–69). `inserted` must equal the BEFORE `would_insert` and `upgraded` the BEFORE `would_upgrade` — 0 and 0 on today's data.
- **Positive** (on a test tenant, inside a transaction that ends in ROLLBACK): a brokerage whose provisioning record names its `broker_owner` seat gets one active tenant `leadership` row for that seat.
- **Negative:** each of these gets NO row:
  - a seat typed `broker_owner` with no provisioning record;
  - a provisioning owner whose `users.brokerage_id` is another tenant;
  - a `team_lead` or `compliance_officer` seat.

**Rollback** (cited, exact inverse): the file's ROLLBACK (lines 71–77).
- It deletes the rows marked `m1349_backfill`.
- It restores each upgraded row's level from `m1349_upgraded_from`.
- **Note:** step 1 overwrites any `basis` / `record` keys a row's evidence already held, and the rollback removes those keys. A row that carried its own `basis` before this packet would lose it. LR55 counts 0 such rows today.

## Packet 4 — m1350: a human ISA is assigned a Contact by name (lane A0, OC-5)

File: `supabase/migrations/m1350-a-human-isa-is-assigned-a-contact-by-name.sql`.

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Why** (file lines 4–16):
- OC-5: a named human ISA works only the Contacts explicitly assigned to them.
- The live schema records a coordinator's assignment, but not a human ISA's. `contacts`, `listings` and `leads` carry no ISA user column.

**BEFORE readback.** Run the file's READBACK queries (lines 38–39) before applying. Both must return 0 rows.
- LR55 (2026-12-07): `contacts.isa_user_id` 0; trigger `contacts_isa_user_same_tenant` 0; its function 0; index `contacts_isa_user_id_idx` 0.

**The change** (cited; one transaction, lines 18–36):
1. **Lines 20–21.** A nullable `contacts.isa_user_id uuid → users(id) ON DELETE SET NULL`, with a partial index on `(brokerage_id, isa_user_id)`.
2. **Lines 23–34.** `contacts_isa_user_same_tenant()`, run BEFORE INSERT OR UPDATE OF `isa_user_id, brokerage_id`. It refuses an assignee who is not a user of the row's brokerage (23503).

**AFTER readback.** The same two queries: 1 column row (`uuid`) and 1 trigger row.
- **Positive** (a test tenant, inside a transaction that ends in ROLLBACK): assigning a tenant-A contact to a tenant-A ISA seat succeeds.
- **Negative:**
  - Assigning a tenant-A contact to a tenant-B user is refused (23503).
  - Signed in as that ISA seat, no unassigned contact is listed.
- **Risk to read before applying:** the trigger function is SECURITY INVOKER. Its same-tenant lookup on `public.users` therefore sees only the users rows the WRITER may read. A session-client writer who cannot read the assignee's row would be refused a legitimate assignment. Service-client writes are not affected. The owner may want it SECURITY DEFINER with a pinned `search_path` — A0's lane to decide.

**Rollback** (cited): the file's ROLLBACK (lines 42–48) drops the trigger, function, index and column. Dropping the column loses every assignment recorded since.

**Code waiting on this packet:**

| File | Exported function | Read or write | Packet-only schema | Guard key | Assertion id | What the assertion drives |
|---|---|---|---|---|---|---|
| `lib/auth/agent-work-oversight.ts` | `resolveAssignedWork` | read | `contacts.isa_user_id` | `test:wave159-a0` | `CANARY 11 DENIED` | It drives an ISA seat through `resolveAssignedWork` on today's live schema, built with `missingColumns: { contacts: ["isa_user_id"] }`. The read gets 42703. The assertion requires `ok: false` with "not recorded yet": the refusal is relayed in words and no contact is listed. Verified 2026-12-07 by lane 159B: the guard ran 82 passed, 0 failed. |

Until the owner runs this packet, an ISA seat sees no assigned contacts and is told why. After the packet is applied and the caches are regenerated, the read returns that ISA's assigned contacts, and this row goes STALE and must be deleted.

## Packet 5 — m1351: a brokerage can own its video templates (lane A4)

File: `supabase/migrations/m1351-video-templates-tenant-library.sql`.

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Why** (file lines 5–15):
- `video_templates` has no tenant column, so every row is in every tenant's template picker.
- Wave 159 closed tenant writes to it (fail closed).
- This packet is the missing half: a nullable owner column. NULL keeps today's meaning, the platform's shared library. A value makes the row that brokerage's own.

**BEFORE readback.** Both must hold; STOP if either differs.
```sql
SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'video_templates' AND column_name = 'brokerage_id';  -- 0
SELECT count(*) FROM public.video_templates;                                                                                                       -- record it (LR55: 5)
```
LR55 (2026-12-07): 13 columns, no `brokerage_id`, 5 rows, and index `video_templates_brokerage_id_idx` absent.

**The change** (cited; three idempotent statements):
1. **Lines 20–21.** `brokerage_id uuid NULL → brokerages(id) ON DELETE CASCADE`.
2. **Lines 23–25.** A partial index where `brokerage_id IS NOT NULL`.
3. **Lines 27–28.** A column comment.

The file has no BEGIN/COMMIT. Run it as one script. No row changes, and RLS on `video_templates` is unchanged.

**AFTER readback.**
- **Positive:** the first query returns 1; the row count equals the BEFORE number; `SELECT count(*) FROM public.video_templates WHERE brokerage_id IS NULL` equals it too (every existing row stays in the shared library).
- **Negative** (inside a transaction that ends in ROLLBACK): an INSERT naming a brokerage id that does not exist is refused (23503).
- **After the integrator regenerates the caches and A4's code follow-up lands**, a template saved by tenant A is not listed in tenant B's picker.

**Rollback** (the file carries none; this is its exact inverse — A4's lane should add it to the file):
```sql
BEGIN;
DROP INDEX IF EXISTS public.video_templates_brokerage_id_idx;
ALTER TABLE public.video_templates DROP COLUMN IF EXISTS brokerage_id;
COMMIT;
```
Dropping the column loses every tenant's ownership of its own templates. The template rows themselves survive.
- **ON DELETE CASCADE note:** while the column exists, deleting a brokerage deletes that brokerage's own templates. Shared (NULL) rows are untouched.

## Packet 6 — m1361: a contact's type is one of four (lane T)

File: `supabase/migrations/m1361-contact-type-is-one-of-four.sql`.

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt` (file lines 5–6). No lane and no integrator applies it.
- The code written by lane T works before and after it.
- `lib/contact-types.ts` `classifyContactType` is the one mapper.

**BEFORE readback** (cited): the file's three BEFORE queries (lines 30–34). LR55 (2026-12-07) read:
- `contacts_contact_type_check` admits the eight values `buyer, seller, both, lifetime_customer, sphere, vendor, referral_partner, other`.
- Census: buyer 2, lifetime_customer 1, seller 1. 0 sphere, vendor, referral_partner, other or NULL.
- `ai_isa_settings.is_active` defaults to `false`, and the table has 0 rows.

So the backfill is expected to touch 0 rows. STOP if the census shows a value you did not expect.

**The change** (cited; one transaction, lines 36–77):
1. **Lines 39–47.** `sphere` and `referral_partner` become a TAG, and the type becomes NULL.
2. **Lines 49–58.** `vendor` becomes NULL plus the tag `vendor_review`. The row is not deleted.
3. **Lines 60–65.** `other` becomes NULL.
4. Each of steps 1–3 keeps the original in `metadata.contact_type_before_m1361`.
5. **Lines 67–70.** The CHECK becomes `contact_type IS NULL OR contact_type IN ('buyer','seller','both','lifetime_customer')`.
6. **Lines 72–75.** `ai_isa_settings.is_active` defaults to `true`. Existing rows are not changed.

**AFTER readback** (cited): the file's AFTER queries (lines 79–86).
- **Positive:** the census shows only the four values or NULL; the CHECK reads as in line 82; the default reads `true`.
- **Negative** (inside a transaction that ends in ROLLBACK): an INSERT or UPDATE setting `contact_type = 'sphere'` is refused (23514). A tenant row in `ai_isa_settings` that was `false` stays `false`.

**Then the integrator** regenerates `scripts/check-vocabularies.ts` from live (CLAUDE.md §3) and does the code follow-ups the file names (lines 87–92).

**Rollback** (cited): the file's ROLLBACK (lines 94–106).
- It restores the eight-value CHECK and each original type from `metadata.contact_type_before_m1361`.
- It sets the default back to `false`.
- The tags added in steps 1–2 stay. They are true.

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
- **OC-5 conflict — resolve it IN the packet text before the owner runs it.**
  - The held text (WAVE156 packet §3, and OWNER-SQL §R.6, from which it is copied) gives `tc` TENANT-WIDE reach on five deal tables: `tc` is the last entry of the broker-tier array in both USING and WITH CHECK. OC-5 says a coordinator reaches only the deals assigned to it.
  - Running the text as written would make the tenant-wide `tc` reach the owner's own signed policy. Exactly these five policies change, and nothing else:
    1. `trx_broker_transaction_participants` on `public.transaction_participants` (WAVE156 §3 lines 67–69);
    2. `trx_broker_transaction_deadlines` on `public.transaction_deadlines` (lines 72–74);
    3. `trx_broker_transaction_title_escrow` on `public.transaction_title_escrow` (lines 77–79);
    4. `trx_broker_transaction_repair_negotiations` on `public.transaction_repair_negotiations` (lines 82–84);
    5. `trx_broker_transaction_timeline` on `public.transaction_timeline` (lines 87–89).
  - **How.** In each of the five, replace the USING and the WITH CHECK with exactly the two expressions of Packet 2's `trx_broker_closing_checklist_items`:
    - m1348 line 90 for USING;
    - m1348 line 91 for WITH CHECK.
    - Neither expression names its table: each reads only the row's `brokerage_id` and `transaction_id`. So the text is the same on all five tables, and is already parse-proved live by LR54.
    - That means:
      - `'tc'` leaves the array, which becomes `broker, broker_owner, broker_admin, admin, compliance_officer`;
      - WITH CHECK keeps "the deal is in the tenant" for that tier;
      - a new OR-arm admits `current_user_type() = 'tc'` only when `transaction_id` is a deal of the tenant whose `coordinator_id` is one of the caller's `transaction_coordinators` rows, or that has a `transaction_assignments` row naming one.
  - **Unchanged:** the five `trx_agent_*` statements, the BEFORE read and the rollback text.
  - **Also re-run with the change:** the packet's §4 seat table measures `tc` as tenant-wide ("allowed" on every operation). Re-measure it, expecting a `tc` seat to be allowed on an assigned deal and refused (42501) on an unassigned deal of the same tenant.
  - The owner may instead rule that `tc` keeps tenant-wide reach on these five. Either way the ruling is recorded in the packet before it runs. `scripts/wave159-b-guard.ts` §E fails while any WAVE156 broker statement listing `tc` tenant-wide is not named here.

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
