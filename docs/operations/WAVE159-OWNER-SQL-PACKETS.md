# Wave 159 — owner SQL packets (lane 159B)

**Status: NOT APPLIED.** Every packet below is staged SQL. No lane, agent or integrator runs it.

- **Who runs it:** the owner, or platform-owner execution with the owner's explicit approval recorded first, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`.
- **What a lane did:** lane 159B only READ the live database, through catalog SELECTs and counts. Every query and every result is in `WAVE159-LIVE-SECURITY-READBACK.md`:
  - Appendix A: LR01–LR31, 2026-12-04.
  - Appendix B: LR45–LR60, 2026-12-07.
- **Who wrote the packets:**
  - Packets 1 and 2: lane 159B.
  - Packets 3–10: other lanes (A0, A4, T, L, D, S and A1).
  - Lane 159B wrote the owner section for each of Packets 3–9 from that file's own header, plus the live reads LR55, LR56 and LR58–LR60 (2026-12-07). The section cites the file's statements by line rather than copying them, so there is one copy of every statement.
  - Lane 159A1 wrote Packet 10's section the same way. Its live reads are labelled in the section and listed in the lane's report.
- **One section per staged file.** The guard reads `supabase/migrations/` and fails until every staged Wave 159 file has its own `## Packet` section here.
  - Numbers are allocated in `$S/wave159/MIGRATION-NUMBERS.md`.
  - Lane V (m1355) is not merged yet. Its section is added when it merges.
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
| 7 | `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql` (L) | Gives each of the ten subscriber legal documents that lack one its own approval type: the `platform_contract_templates` contract-type CHECK grows to 13 values. A document receipt in `platform_tos_acceptances` becomes final: no UPDATE or DELETE. | 0 (LR58: 0 templates, 0 acceptances) | Low. Run it only after counsel has approved the documents' words. Regenerate the vocabulary cache afterwards. |
| 8 | `supabase/migrations/m1354-one-presell-reel-per-section-and-appointment.sql` (D) | Three partial UNIQUE indexes: one part per chapter reel, one released series per appointment and deck kind, and one live meeting CMA reel per presentation. | 0 (LR59: all three tables empty; 0 duplicate groups) | Low. **The file has no rollback**; the exact inverse is in Packet 8. |
| 9 | `supabase/migrations/m1372-a-marketing-asset-may-be-a-draft.sql` (S) | Adds `draft` to `marketing_assets_approval_status_check`, so the column's own default stops being refused. | 0 (LR60: 0 rows) | Low. **The file's rollback is in words only**; the exact inverse is in Packet 9. Regenerate the vocabulary cache afterwards. |
| 10 | `supabase/migrations/m1365-a-vendor-and-a-representation-agreement-record-their-responsible-office.sql` (A1, OC-10 and OC-13) | Records the office that sponsors a vendor (`vendors.sponsor_location_id`) and the office responsible for a buyer's or seller's agreement (`location_id` + `responsible_brokerage` on `buyer_broker_agreements` and `listing_agreements`). Each has a same-tenant trigger. | 0 (LIVE READ 2026-12-07T20:12:51Z: backfill 0 + 0 vendors; 0 + 0 agreements) | Low. Additive columns. The file holds its exact rollback. Code waiting on it is registered under Packet 10. |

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
| `app/actions/contact-reassignment.ts` | `contactHelperAssignmentAction` | read | `contacts.isa_user_id` | `test:wave159-a0` | `§6 D7 ISA PROBE` | It drives the door's read path (the contact's own agent, no `set`) through the exported action on today's live schema, built with `missingColumns: { contacts: ["isa_user_id"] }`. The one isolated probe gets 42703. The action treats only a missing-column error as "not recorded"; any other refusal refuses the whole read. The assertion requires `ok: true`, `isaRecorded: false`, `isaUserId: null` and no ISA choice listed, while the coordinator choices are still offered and a coordinator assignment on the same contact succeeds. `ok: true` with `isaRecorded: false` can only come from that missing-column branch, so the refusal is relayed as a typed flag, not swallowed into an empty list. Assertion `§6 P2 READ` shows `isaRecorded: true` when the column exists. The dialog's words ("Inside sales (ISA) assignment is not recorded yet in this workspace — owner action pending.", `app/crm/components/reassign-contact-dialog.tsx`) are not asserted by this guard. |
| `app/actions/contact-reassignment.ts` | `contactHelperAssignmentAction` | write | `contacts.isa_user_id` | `test:wave159-a0` | `§6 D7 ISA BEFORE m1350` | It drives an ISA assignment through the exported action. The UPDATE naming `isa_user_id` is refused PGRST204 (simulated: "Could not find the 'isa_user_id' column of 'contacts' in the schema cache"), and reads keep the in-memory 42703. The assertion requires `ok: false` with "ISA assignment is not recorded yet in this workspace — owner action pending.". It also requires exactly one PGRST204 write attempt, so the write was reached rather than skipped, and exactly one ledger row `contact.assignment.isa`, settled `failed` / `isa_column_not_recorded`, with no executed row. |

Both `contact-reassignment.ts` rows were verified 2026-12-07 by lane 159B on head `f20fff17d`. Each assertion was read in the stripped source of `scripts/wave159-a0-guard.ts`, the action's code paths were read, and the guard was run: 96 passed, 0 failed.

Until the owner runs this packet:
- an ISA seat sees no assigned contacts and is told why;
- the assignment dialog offers no ISA choice and says why;
- an ISA assignment is refused in words.

After the packet is applied and the caches are regenerated, the reads return that ISA's assigned contacts and the assignment is written. All three rows then go STALE and must be deleted.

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

## Packet 7 — m1353: every subscriber legal document can carry its own recorded approval, and a document receipt is never rewritten (lane L)

File: `supabase/migrations/m1353-platform-legal-document-set-approval-types.sql`.

**Who runs it** (file lines 9–13): the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`, and ONLY after licensed counsel has approved the exact words of the documents. No lane and no integrator applies it.
- Running it approves nothing. It only lets an approval be recorded.
- Until it runs, 10 of the 12 documents in the v2026-12-07 set can never be binding. `legalDocumentBinding` in `lib/legal/subscription-agreement.ts` calls a document with no approval type "not binding". Production sign-up stays held, which is the safe direction.

**BEFORE readback** (cited): the file's two SELECTs (lines 35–37). STOP if either differs. LR58 (2026-12-07) read:
- `platform_contract_templates_contract_type_check` admits the three values `subscription_agreement`, `privacy_notice` and `consent_wording`. The table has 0 rows.
- `platform_tos_acceptances` has no non-internal trigger, and the function `platform_tos_acceptances_document_receipt_is_final` is absent.
- `platform_tos_acceptances`: 7 columns, 0 rows, 0 document receipts (a `tos_version` containing `@`). Row-level security is on, with 0 policies, so only the service role reaches it.
- 0 migration rows after m1346.

**The change** (cited; one transaction, lines 50–83):
1. **Lines 52–59.** The contract-type CHECK gains ten values: each document's own key, from `platform_terms` to `electronic_records_consent`, 13 values in all. The subscription agreement and the platform privacy notice keep their existing types.
2. **Lines 61–62.** A comment on that constraint.
3. **Lines 64–76.** `platform_tos_acceptances_document_receipt_is_final()` raises `check_violation` when the OLD row's `tos_version` contains `@`, which is a document receipt. It is SECURITY INVOKER with a pinned `search_path`.
4. **Lines 78–81.** The trigger of the same name, BEFORE UPDATE OR DELETE, for each row.

No table is created, no column is added, and no policy changes (line 48).

**AFTER readback** (cited): the same two SELECTs (line 38) return thirteen values and one trigger, `platform_tos_acceptances_document_receipt_is_final`.
- **Positive** (inside a transaction that ends in ROLLBACK):
  - a `platform_contract_templates` row with `contract_type = 'platform_terms'` passes the CHECK;
  - a document receipt (`tos_version` like `platform_terms@<label>#<12 hex>`) can be INSERTed;
  - an UPDATE of an older bare-version terms row (no `@`, such as `2026-07-01`) still succeeds, so the existing re-acceptance upsert keeps working (lines 30–31).
- **Negative** (same transaction):
  - an UPDATE or DELETE of that document receipt is refused (23514, "A legal document receipt (…) is final");
  - a `contract_type` outside the thirteen is refused (23514).
- **Not covered:** TRUNCATE is not a row event, so the row trigger does not see it. The only reader that matters is the service role, because row-level security is on with no policy.

**Then the integrator** (lines 39–41):
- regenerates `scripts/check-vocabularies.ts`, because this changes a CHECK;
- sets `approvalContractType` for each of the ten documents in `PLATFORM_LEGAL_DOCUMENT_ROLES` (`lib/legal/subscription-agreement.ts`) to its own key, in the same change.

Until then, all ten carry `approvalContractType: null`, and no code writes a new value (checked by lane 159B on `f20fff17d`).

**Rollback** (cited): the file's ROLLBACK (lines 42–47). It drops the trigger and function, and puts back the three-value CHECK.
- The CHECK part works only while no row uses a new value. If one does, the ADD CONSTRAINT fails and the transaction changes nothing.
- The file writes the rollback with `IN (…)`, which Postgres stores as the same `= ANY (ARRAY[…])` that LR58 read.

## Packet 8 — m1354: one pre-sell reel per section and appointment (lane D)

File: `supabase/migrations/m1354-one-presell-reel-per-section-and-appointment.sql`.

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt` ("after owner-reviewed migration", file line 2). No lane and no integrator applies it.
- Until it runs, the code enforces each rule itself and fails closed (lines 12–16): `deliverDueSections` → `readDuplicateSeries`, `attachChapterReelsToSections`, and `renderMeetingCmaReelForPresentation`.
- The packet makes a racing second insert a Postgres refusal (23505) instead of a read (lines 27–28).

**Why** (lines 4–10):
- `presentation_sections` is already unique on (presentation_id, section_key) (m179).
- Three things are not: one chapter reel could ride two parts; two released presentations of one kind could run two series for one appointment; and `enqueueCmaReelRender` inserts a fresh meeting CMA reel on every call.

**BEFORE readback** (cited): the file's three PRE-FLIGHT queries (lines 18–25). Each must return zero rows, or the index build fails. Resolve duplicates by hand, never by script. LR59 (2026-12-07) read:
- 0 duplicate groups for each of the three.
- All three tables are empty: `presentation_sections` 0 rows, `listing_presentations` 0, `remotion_composition_renders` 0.
- None of the three new indexes exists, and the m179 UNIQUE (presentation_id, section_key) index is present (1).

**The change** (cited; one transaction, lines 30–47):
1. **Lines 33–35.** UNIQUE `presentation_sections_one_part_per_chapter_reel` on `body->'chapter_video'->>'ai_video_project_id'`, where it is not null.
2. **Lines 38–40.** UNIQUE `listing_presentations_one_released_series_per_appointment` on (brokerage_id, appointment_id, coalesce(presentation_type, 'listing')), where an appointment is set and delivery is approved.
3. **Lines 43–45.** UNIQUE `remotion_renders_one_live_meeting_reel_per_presentation` on (brokerage_id, entity_id), for live `CMAReel` renders of a `listing_presentation` (queued, rendering or succeeded).

The indexes are built without CONCURRENTLY, so each blocks writes to its table while it builds. All three tables are empty today (LR59), so the build is immediate.

**AFTER readback.** `SELECT indexname FROM pg_indexes WHERE schemaname = 'public' AND indexname IN ('presentation_sections_one_part_per_chapter_reel', 'listing_presentations_one_released_series_per_appointment', 'remotion_renders_one_live_meeting_reel_per_presentation');` returns 3 rows.
- **Positive** (inside a transaction that ends in ROLLBACK):
  - a meeting CMA reel whose earlier reel for the same presentation is `failed` or `cancelled` can be inserted;
  - a buyer consultation and a listing presentation released for the same appointment can both exist (the deck kind is part of the key).
- **Negative** (same transaction): each of these is refused (23505):
  - a second part carrying the same chapter reel;
  - a second released presentation of the same kind for the same appointment;
  - a second queued meeting CMA reel for the same presentation.

**Then the integrator** regenerates the schema caches (CLAUDE.md §3; line 27). No CHECK is added, so the vocabulary cache is unchanged.

**Rollback.** The file carries none. This is its exact inverse; lane D should add it to the file:
```sql
BEGIN;
DROP INDEX IF EXISTS public.presentation_sections_one_part_per_chapter_reel;
DROP INDEX IF EXISTS public.listing_presentations_one_released_series_per_appointment;
DROP INDEX IF EXISTS public.remotion_renders_one_live_meeting_reel_per_presentation;
COMMIT;
```
No row is lost. The code's own read-based checks keep enforcing each rule.

## Packet 9 — m1372: a marketing asset may be a draft (lane S, Design Studio)

File: `supabase/migrations/m1372-a-marketing-asset-may-be-a-draft.sql`.

**Who runs it** (file lines 5–6): the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Why** (lines 8–18):
- `marketing_assets.approval_status` defaults to `'draft'`, a value its own CHECK refuses. So an INSERT that leaves the column out is refused (23514), and every writer must name a status.
- The code is fail-closed either way. `lib/design-studio/design-store.ts` writes every design as `'pending'` and records an approval request in `metadata.design.approval_request`. `lib/marketing/content-catalog.ts` shows a pending design with no request as "draft". Nothing in the code writes `'draft'`, so this packet changes no row and no reader.

**BEFORE readback.** The file's two VERIFY queries (lines 31–33), plus a row census:
```sql
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'marketing_assets_approval_status_check';   -- 3 values: pending, approved, rejected
SELECT column_default FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'marketing_assets' AND column_name = 'approval_status';  -- 'draft'::text
SELECT approval_status, count(*) FROM public.marketing_assets GROUP BY 1;                                       -- record it (LR60: no rows)
```
LR60 (2026-12-07) read:
- the CHECK admits `pending`, `approved` and `rejected`;
- the default is `'draft'::text`, and the column is NOT NULL;
- 0 rows, and exactly 1 CHECK names `approval_status`.

STOP if any value differs.

**The change** (cited; one transaction, lines 22–29): **Lines 24–27** drop `marketing_assets_approval_status_check` and add it back with four values: `draft`, `pending`, `approved` and `rejected`.

**AFTER readback.** The same queries: the CHECK lists the four values, and the default still reads `'draft'::text`.
- **Positive** (inside a transaction that ends in ROLLBACK): an INSERT that names every other required column but leaves `approval_status` out is accepted and stored `'draft'`. Today it is refused (23514).
- **Negative** (same transaction): `approval_status = 'archived'` is refused (23514).

**Then the integrator** regenerates `scripts/check-vocabularies.ts` (line 6; CLAUDE.md §3).

**Rollback.** The file states it only in words (line 20: "drop the constraint and re-add the three-value form (only if no row holds 'draft')"). This is its exact inverse, restoring the CHECK exactly as LR60 read it; lane S should add it to the file:
```sql
BEGIN;
ALTER TABLE public.marketing_assets DROP CONSTRAINT IF EXISTS marketing_assets_approval_status_check;
ALTER TABLE public.marketing_assets ADD CONSTRAINT marketing_assets_approval_status_check
  CHECK (approval_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text]));
COMMIT;
```
- If any row holds `'draft'` (`SELECT count(*) FROM public.marketing_assets WHERE approval_status = 'draft'`), the ADD CONSTRAINT fails and the transaction changes nothing.
- The rollback brings back today's contradiction: the default is refused by the CHECK.

## Packet 10 — m1365: a vendor and a representation agreement record their responsible office (lane A1, OC-10 and OC-13)

File: `supabase/migrations/m1365-a-vendor-and-a-representation-agreement-record-their-responsible-office.sql`.

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Why** (file lines 6–31):
- OC-10: an office's broker sees the earnings of the vendors their office sponsors; the owner and finance see the tenant aggregate; the vendor sees its own; an unrelated office sees nothing. Nothing in the live schema says which office sponsors a vendor (LIVE READ 2026-12-07T18:21:24Z: no office, location or sponsor column on any vendor table).
- OC-13: a buyer's or seller's agreement names the LOCATION brokerage that supervises the agent, on the draft, the rendered document and the record. The draft and the document already name it; the record has nowhere to keep it (LIVE READ 2026-12-07T18:35:51Z: no location column on `buyer_broker_agreements` or `listing_agreements`).

**BEFORE readback.** The file's DRY RUN (lines 33–38), plus a catalog check that nothing of the packet exists yet:
```sql
SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public'
  AND ((table_name = 'vendors' AND column_name = 'sponsor_location_id')
    OR (table_name IN ('buyer_broker_agreements','listing_agreements') AND column_name IN ('location_id','responsible_brokerage')));   -- 0
SELECT count(*) FROM pg_proc WHERE proname IN ('vendors_sponsor_location_same_tenant','agreement_location_same_tenant');            -- 0
```
LIVE READ 2026-12-07T20:12:51Z (counts only):
- columns 0, functions 0;
- DRY RUN `via_team` 0 and `via_inviter` 0, so the vendor backfill touches 0 rows;
- `buyer_broker_agreements` 0 rows and `listing_agreements` 0 rows, so the agreement backfill touches 0 rows.

STOP if any value differs.

**The change** (cited; one transaction, lines 40–146):
1. **Lines 43–46.** A nullable `vendors.sponsor_location_id uuid → locations(id) ON DELETE SET NULL`, with a partial index.
2. **Lines 49–61.** `vendors_sponsor_location_same_tenant()`, run BEFORE INSERT OR UPDATE OF `sponsor_location_id, brokerage_id`. It refuses an office of another tenant (23514). SECURITY DEFINER with a pinned `search_path`.
3. **Lines 65–79.** Backfill from what the vendor row already holds, same tenant only: the inviting (else owning) team's office, then the inviter's own office pin. Anything else stays NULL (sponsor unknown, fail closed).
4. **Lines 82–91.** Nullable `location_id uuid → locations(id) ON DELETE RESTRICT` and `responsible_brokerage jsonb` on both agreement tables, with partial indexes.
5. **Lines 94–109.** `agreement_location_same_tenant()` on both tables, the same rule as step 2.
6. **Lines 114–144.** Backfill each agreement with the agent's office, else the tenant's only active office. A multi-office tenant's agreement whose agent has no office stays NULL: a person names the office, nothing is guessed.

**AFTER readback.** The file's READBACK (lines 150–155): the catalog check above returns 5 columns and 2 functions, and `cross_tenant` is 0.
- **Positive** (a test tenant, inside a transaction that ends in ROLLBACK): setting a vendor's `sponsor_location_id` to an office of its own tenant succeeds, and so does an agreement's `location_id`.
- **Negative** (same transaction): the same writes naming an office of ANOTHER tenant are refused (23514).

**Then the integrator** regenerates `scripts/schema-snapshot.ts` and the FK map (line 148; CLAUDE.md §3). The rows below then go STALE and must be deleted.

**Rollback** (cited): the file's ROLLBACK (lines 157–170) is the exact inverse. It drops the triggers, functions, indexes and columns. Dropping the columns loses every sponsor and agreement office recorded since; the code then fails closed again, exactly as it does today.

**Code waiting on this packet:**

| File | Exported function | Read or write | Packet-only schema | Guard key | Assertion id | What the assertion drives |
|---|---|---|---|---|---|---|
| `app/actions/buyer-broker-agreements.ts` | `createBBADraftAction` | write | `buyer_broker_agreements.location_id` | `test:wave159-a1` | `T60 NEGATIVE (m1365 NOT applied — today's live schema; RED AT BASE)` | A multi-office tenant's draft through the exported action. The insert naming the office is refused PGRST204 (simulated, exactly as PostgREST words it), reached exactly once. The assertion requires `ok: false` with "cannot yet name the office" and zero agreement rows. `T60 POSITIVE (m1365 NOT applied)` shows a one-office tenant drafting as before after the same refusal. |
| `app/actions/buyer-broker-agreements.ts` | `createBBADraftAction` | write | `buyer_broker_agreements.responsible_brokerage` | `test:wave159-a1` | `T60 NEGATIVE (m1365 NOT applied — today's live schema; RED AT BASE)` | The same insert, which names both columns; the same assertion. |
| `app/actions/listings-kernel.ts` | `sendListingAgreementForSignatureAction` | read | `listing_agreements.location_id` | `test:wave159-a1` | `T61 NEGATIVE (m1365 NOT applied — today's live schema; RED AT BASE)` | The send's one isolated probe gets 42703. The assertion requires blocker `responsible_office` with "cannot yet name the office", zero listing-agreement writes and no e-sign provider reached. `T61 POSITIVE — with m1365 applied` shows a one-office tenant passing the office rule after the same probe. |
| `app/actions/seller-listing/execution-engine.ts` | `markAgreementSigned` | write | `listing_agreements.location_id` | `test:wave159-a1` | `T61 NEGATIVE (m1365 NOT applied — the executed agreement; RED AT BASE)` | A multi-office tenant's executed agreement through the exported action. The insert naming the office is refused PGRST204, reached exactly once. The assertion requires `success: false` with "cannot yet name the office" and zero listing-agreement rows. `T61 POSITIVE (the executed agreement; RED AT BASE)` shows a one-office tenant recording as before after the same refusal. |
| `app/actions/seller-listing/execution-engine.ts` | `markAgreementSigned` | write | `listing_agreements.responsible_brokerage` | `test:wave159-a1` | `T61 NEGATIVE (m1365 NOT applied — the executed agreement; RED AT BASE)` | The same insert, which names both columns; the same assertion. |
| `lib/brokerage/compliance-identity.ts` | `agreementResponsibleOffice` | read | `buyer_broker_agreements.location_id` | `test:wave159-a1` | `T60 POSITIVE — an agreement already drafted names the office recorded on it` | The read of the recorded office gets 42703. Only a missing-column answer falls back to the agent's office now; any other refusal refuses. The assertion requires the agent's office (Harbor) without the column, the recorded office (Summit) with it, and no office for another tenant. |
| `lib/brokerage/compliance-identity.ts` | `agreementResponsibleOffice` | read | `listing_agreements.location_id` | `test:wave159-a1` | `T61 POSITIVE (an executed listing agreement names its office; RED AT BASE)` | The same rule for a listing agreement: 42703 falls back to the agent's office now, the column names the recorded office, and another tenant gets none. |
| `lib/vendors/vendor-scope.ts` | `readVendorSponsorOffices` | read | `vendors.sponsor_location_id` | `test:wave159-a1` | `T62 NEGATIVE (m1365 NOT applied — today's live schema; fail closed)` | The read gets 42703 and returns `recorded: false`. The assertion requires the office-1 broker to read none of the vendor's earnings, told in words that the sponsoring office is not recorded, while the owner still reads them and the billing page says sponsors are not recorded. |
| `lib/vendors/vendor-scope.ts` | `recordVendorSponsorOffice` | write | `vendors.sponsor_location_id` | `test:wave159-a1` | `T62 NEGATIVE (the writer before m1365; RED AT BASE)` | The update is refused PGRST204, reached exactly once. The assertion requires `outcome: not_recorded_yet` with "not recorded yet … owner action pending" and no sponsor written. With the column it records Harbor Office; a second inviter gets `already_sponsored` (the update is selected and counted). `T62 POSITIVE (the writer; RED AT BASE)` drives the same write through `inviteVendorToPlatformAction`. |

Verified 2026-12-07 by lane 159A1: `test:wave159-a1` ran 207 passed, 0 failed (`WAVE159_A1_PASS`), and 88 passed, 119 failed at base `77122101c`.

Until the owner runs this packet:
- an office broker reads none of a vendor's earnings, and is told why;
- a one-office tenant drafts, sends and records agreements exactly as before;
- a multi-office tenant's agreement is refused in words before anything is written or sent.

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

---

The nine sections below are lane 159B2's (money, deal and reach tables the second review proved open). Each packet file carries
its full live read, its exact SQL, its exact rollback and its risk in its header; each section here is what the owner needs to
decide and run it, and cites the file for the rest (one copy of every statement).

**How the live reads were taken (lane 159B2).** One plain `SELECT` per call over `pg_policies`, `pg_class`, `pg_proc`,
`pg_trigger`, `pg_constraint`, `information_schema` and `COUNT(*)`, on project `hrvaqgvukzxfskkcrwbt`, 2026-12-07 (UTC):
- LIVE READ 2026-12-07T21:20:09Z — policies on the five money tables.
- LIVE READ 2026-12-07T21:20:19Z — policies on `vendor_contact_assignments`, `email_campaigns` and the six reach tables.
- LIVE READ 2026-12-07T21:20:34Z — bodies of the policy helpers (`is_tenant_staff_seat`, `is_tenant_staff`,
  `is_brokerage_finance_admin`, `current_user_agent_id`, `has_brokerage_access`, `is_compliance_officer_role`, …).
- LIVE READ 2026-12-07T21:20:43Z — column INSERT/UPDATE privileges of `anon` and `authenticated`.
- LIVE READ 2026-12-07T21:20:56Z — table grants, RLS enabled/forced, triggers.
- LIVE READ 2026-12-07T21:21:14Z — row counts (`agent_cap_tracking` 4; every other table here 0).
- LIVE READ 2026-12-07T21:25:42Z — md5 fingerprints of all 52 policies on these tables.
- LIVE READ 2026-12-07T21:25:04Z / 21:25:15Z / 21:25:25Z / 21:27:12Z / 21:29:28Z — CHECKs, columns, FKs, CDA defaults.
- LIVE READ 2026-12-07T21:27:41Z — the contacts self-read rule (`contact_read_self`: `contact_user_id = auth.uid()`).
- LIVE READ 2026-12-07T21:28:01Z — seats per user_type: 4 contact and 4 vendor seats, 0 of any type linked to a contact.
- LIVE READ 2026-12-07T21:35:36Z — `agent_voice_profiles` policy, grants, triggers, columns, FKs, count (m1387).
- LIVE READ 2026-12-07T21:39:31Z — PARSE PROOF: every new USING / WITH CHECK expression of m1378–m1387 evaluated as a read-only
  `WHERE` on its own table. All parse and resolve their names; with no signed-in user each admits 0 rows (the 4
  `agent_cap_tracking` rows included). The m1380 trigger body is plpgsql and is not parse-proved by a SELECT.

**Why the register below is headed differently.** Every packet here changes who may WRITE; none adds a column, table or function
that code names. The §B register (`Code waiting on this packet:`, held by `scripts/wave159-b-guard.ts`) is for uses of
packet-only SCHEMA and judges each row against one; a row for a door the packet newly refuses would read as STALE there. So the
session-client doors each packet newly refuses are registered under **Code waiting on this packet (session-client writers it
newly refuses):**, held by `scripts/wave159-b2-guard.ts` (`test:wave159-b2`): each row's file and exported function must exist,
and every session-client writer of the table must be either in the register or named in the packet file as kept.

**Why no column REVOKE for `authenticated`.** The grants are TABLE grants (the default every public table has, R-8). Every
signed-in seat is the one database role `authenticated`, so revoking a column from it binds the finance seat too. The per-seat
rule is the policy (and, on the CDA, a trigger). `anon` loses INSERT, UPDATE and DELETE outright on each table here.

## Packet — m1378: an agent's cap counter is kept by finance (lane 159B2)

File: `supabase/migrations/m1378-an-agents-cap-counter-is-kept-by-finance.sql` (lane 159B2; R2A-02, P0).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–21). An agent, or their team lead, can PATCH `cap_paid_to_date` / `cap_amount` on the agent's own cap row
through PostgREST. `createCommissionRecord` (`lib/kernel/financial.ts`) then reads the cap as met and pays the agent the
brokerage's share. 4 rows today.

**BEFORE readback** (file lines 36–39): the four fingerprints (`_delete 53b576d0…`, `_insert abeecf06…`, `_select 8db1e5cb…`,
`_update c3cefeb9…`); anon UPDATE true; 4 rows. STOP if any differs.

**The change** (file lines 66–80, one transaction): INSERT/UPDATE/DELETE become the finance seat only
(`is_brokerage_finance_admin()`); WITH CHECK keeps the row's agent inside the writer's tenant; anon loses INSERT/UPDATE/DELETE.
SELECT unchanged — the agent and team lead still read the cap.

**AFTER readback** (file lines 40–45).
- **Positive:** `_select` unchanged; the three changed policies name `is_brokerage_finance_admin()` only; the finance doors (service
  client) still write; row count unchanged.
- **Negative:** anon UPDATE false; an agent's `PATCH /rest/v1/agent_cap_tracking?agent_id=eq.<own>` returns `[]`; so does a team
  lead's on a member's row.

**Rollback** (file lines 46–57): exact 2026-12-07 text of the three policies, and the anon grant back.

**Risk.** 7 write sites; 6 service client; 1 session client (below), whose refusal is swallowed today and stays swallowed.

**Code waiting on this packet (session-client writers it newly refuses):**

| File | Exported function | Read or write | What it does after the packet | What must change |
|---|---|---|---|---|
| `lib/application/transactions.ts` | `calculateCommissions` | write | an agent or team lead running it has the cap update (line 1411) refused; the try/catch swallows it | move onto the deal-desk service context behind the finance tier (lane 159F1 is doing this) |

**Owner one-liner.** An agent can raise their own cap counter and get paid the brokerage's share early. This packet stops that.
Until you run it, any agent (or their team lead) can do it through the API.

## Packet — m1380: a CDA is approved and signed by its approvers, not its agent (lane 159B2)

File: `supabase/migrations/m1380-a-cda-is-approved-and-signed-by-its-approvers-not-its-agent.sql` (lane 159B2; R2A-13, P0).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–27). The CDA's own agent can PATCH `status='approved'`, `broker_approved_at` and `agent_net` on their CDA;
`sendCdaToTitleAction` trusts exactly those columns, so the disbursement authorization goes to title without compliance approval or
a broker signature. 50 columns UPDATE-granted, 0 triggers, 0 rows.

**BEFORE readback** (file lines 56–59): six fingerprints (`_compliance_insert e26dd40f…`, `_compliance_update a6a98e4c…`,
`_tenant_delete 13d33f71…`, `_tenant_insert 5f85178d…`, `_tenant_select 240c1f6f…`, `_tenant_update 4f450261…`); 0 triggers;
0 rows.

**The change** (file lines 89–165).
1. `_tenant_delete`: finance seat only.
2. `_tenant_insert` / `_tenant_update` WITH CHECK: the deal is the tenant's, and on the agent arm the deal's own agent is the writer.
3. A BEFORE INSERT OR UPDATE trigger, `closing_disclosure_agreement_approval_is_the_approvers()`. For a signed-in caller who is not
   an approver (`is_platform_admin()`, `is_brokerage_finance_admin()`, `is_compliance_officer_role()` — the live mirror of
   `CDA_APPROVE_ROLES`), it refuses (42501): creating a CDA past draft or with approval fields filled; changing any approval,
   signature-check, override, changes-request, send-to-title or close field, or the agent, tenant or deal; moving status except
   draftable → `drafting`/`submitted`; changing the money figures once the CDA is decided. The service client is not judged.
4. anon loses INSERT/UPDATE/DELETE.

**AFTER readback** (file lines 60–64).
- **Positive:** the compliance and select fingerprints unchanged; the trigger listed; the agent still drafts money figures and
  submits; a broker still approves and signs.
- **Negative:** anon UPDATE false; the agent's `PATCH … {"status":"approved","broker_approved_at":…}` is refused 42501, and so is
  `{"agent_net":1}` on an approved CDA.

**Rollback** (file lines 64–77): drops the trigger and function, restores the three policies' exact text and the anon grant.

**Risk.** 26 write sites; 21 session client (19 in `app/actions/cda-portal.ts`, 2 in `cda-template-field-actions.ts`), 5
service. The approver doors run as approvers and pass. Two doors an AGENT runs are newly refused (below). A `tc` on the deal desk
was already refused by today's policy (neither agent arm nor finance) and is unchanged.

**Code waiting on this packet (session-client writers it newly refuses):**

| File | Exported function | Read or write | What it does after the packet | What must change |
|---|---|---|---|---|
| `app/actions/cda-portal.ts` | `returnExternallySignedCdaAction` | write | the agent's write of `status='approved'` + `broker_approved_at` (line 2553) is refused 42501; the error is returned | write that one row update on the service client after the door's own gates (agent of the CDA, external-form route, status submitted, signed document filed) |
| `app/actions/cda-portal.ts` | `runSignatureCheckForCdaAction` | write | when the agent runs the scan, the write of `signature_check_passed` / `missing_docs` (line 1497) is refused 42501; the error is returned | write the scan result on the service client after the desk gate |

**Owner one-liner.** An agent can mark their own commission statement approved and broker-signed and change their payout, and the
system would send it to title. This packet stops that. Until you run it, the only protection is the screens.

## Packet — m1381: an agent does not mark their own fee paid (lane 159B2)

File: `supabase/migrations/m1381-an-agent-does-not-mark-their-own-fee-paid.sql` (lane 159B2; R2A-14, P1).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–22). An agent can PATCH their own brokerage fee charge to `paid`, `waived` or a smaller amount, or delete
it, around `markChargePaid` / `waiveCharge`. 0 rows.

**BEFORE readback** (file lines 31–34): four fingerprints (`_delete 087a40e8…`, `_insert 0377e8b4…`, `_select 3aad1fad…`,
`_update ed1a06b4…`); anon UPDATE true; 0 rows.

**The change** (file lines 58–72): INSERT/UPDATE/DELETE finance seat only, the charged agent inside the writer's tenant; anon loses
writes. SELECT unchanged.

**AFTER readback** (file lines 35–41).
- **Positive:** `_select` unchanged; the broker's `markChargePaid` still works.
- **Negative:** anon UPDATE false; the charged agent's `PATCH … {"status":"paid"}` and `DELETE` each return `[]`.

**Rollback** (file lines 42–53): exact text and the anon grant.

**Risk.** None to a working door: 3 write sites, all service client (`app/actions/brokerage-fees.ts:327`, `:354`;
`lib/billing/brokerage-fee-charges.ts:83`). No session-client writer, so no register rows.

**Owner one-liner.** An agent can mark their own brokerage fee paid or waived. This packet stops that. Until you run it, fees can
disappear from the books without the broker doing anything.

## Packet — m1382: a commission distribution is written by finance (lane 159B2)

File: `supabase/migrations/m1382-a-commission-distribution-is-written-by-finance.sql` (lane 159B2; R2A-15, P0).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–27). The write policies admit `is_tenant_staff()` — agent, ISA, TC, compliance officer and more. Any of
them can add a referral or team payee to any deal of the tenant, or zero or delete the real payee while it is pending; the CDA
disburse instruction reads it as a payee. 0 rows.

**BEFORE readback** (file lines 37–41): four fingerprints (`_delete 95c5a9a4…`, `_insert bd7fe3c4…`, `_select 8dc2c265…`,
`_update e006930b…`); the append-only trigger alone; 0 rows.

**The change** (file lines 71–85): INSERT/UPDATE/DELETE finance seat only; WITH CHECK keeps the deal and the agent inside the
tenant; anon loses writes. The append-only trigger and SELECT are untouched.

**AFTER readback** (file lines 42–48).
- **Positive:** `_select` and the trigger unchanged; the finance doors (service client) still write; a broker's session insert onto
  a deal of the tenant succeeds.
- **Negative:** anon INSERT false; an agent's, ISA's and TC's `POST` of a referral row is refused 42501; `PATCH` of a pending row
  returns `[]`.

**Rollback** (file lines 49–60): exact text and the anon grant.

**Risk.** Lane 159F1's writer list (`$S/wave159/reports/159F1-money-writers.md`), three rows re-verified by lane 159B2 (its #1
`addCommission` on `actingWriteContext` → session `gate.db`; its #4 `markCommissionPaid` on `dealDeskWriteContext` →
`createServiceClient()` at `lib/application/transactions.ts:3574`; its #18 browser button on `@/lib/supabase/client`): 11 writer
rows on this table, 9 service client, 2 session client (below).

**Code waiting on this packet (session-client writers it newly refuses):**

| File | Exported function | Read or write | What it does after the packet | What must change |
|---|---|---|---|---|
| `lib/application/transactions.ts` | `calculateCommissions` | write | a non-finance seat's insert of the distributions (line 1396) is refused and SWALLOWED (try/catch, "Silent fail") | move onto the deal-desk service context behind the finance tier (lane 159F1) |
| `app/dashboard/transactions/[id]/cda/cda-workflow-client.tsx` | `default` | write | the browser "mark agent paid" button (line 958), shown to broker, admin and compliance_officer: a compliance officer's click is refused; the error is shown | hide it from compliance_officer, or route it through `lib/commission/payment-tracker.ts` (finance door) |

**Owner one-liner.** Any agent, ISA or coordinator can add themselves as a payee on any deal, or remove the real payee. This
packet stops that. Until you run it, the disbursement instruction can name a payee nobody in finance approved.

## Packet — m1383: a transaction commission is written by finance (lane 159B2)

File: `supabase/migrations/m1383-a-transaction-commission-is-written-by-finance.sql` (lane 159B2; R2A-08, P1).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–21). `trx_agent_transaction_commissions` (FOR ALL) lets the deal's agent write the commission lines, with a
WITH CHECK that never names the deal; `trx_broker_transaction_commissions` (FOR ALL) lets broker, admin and `tc` write
tenant-wide. 0 rows.

**BEFORE readback** (file lines 38–40): `trx_agent_… ea9a9e01…` and `trx_broker_… ebd81ef9…`, both ALL; 0 rows.

**The change** (file lines 72–94): both policies are re-created FOR SELECT with their USING text unchanged (every read stays,
including `tc`'s tenant-wide READ — that is the OC-5 question, not this packet's); three new write policies,
`transaction_commissions_finance_insert` / `_update` / `_delete`, admit the finance seat on a deal of its tenant; anon loses writes.

**AFTER readback** (file lines 41–48).
- **Positive:** five policies; the two `trx_*` now SELECT with the same qual; the finance door and a broker's session insert work;
  the deal's agent still reads the deal's lines.
- **Negative:** anon INSERT false; the deal's agent's and a `tc`'s `POST` is refused 42501; `PATCH … {"status":"paid"}` returns `[]`.

**Rollback** (file lines 44–61): drops the three new policies and re-creates both FOR ALL policies with the exact 2026-12-07 text;
the anon grant back.

**Risk.** 159F1's list: 7 writer rows on this table, 5 service, 2 session (below).

**Code waiting on this packet (session-client writers it newly refuses):**

| File | Exported function | Read or write | What it does after the packet | What must change |
|---|---|---|---|---|
| `lib/application/transactions.ts` | `addCommission` | write | the deal's agent or a `tc` adding a line (line 1264) is refused 42501; the error is returned | move onto the deal-desk service context behind the finance tier (lane 159F1) |
| `lib/application/transactions.ts` | `calculateCommissions` | write | the recalculated amount (line 1437) is refused for the same seats; the error is returned | the same (lane 159F1) |

**Owner one-liner.** A deal's agent, or any coordinator, can write and mark paid the commission lines the books reconcile from.
This packet keeps that with finance. Until you run it, the lines are only as safe as the screen in front of them.

## Packet — m1384: a vendor grant is written by the seat that oversees the contact (lane 159B2)

File: `supabase/migrations/m1384-a-vendor-grant-is-written-by-the-seat-that-oversees-the-contact.sql` (lane 159B2; R2E-03, P1).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–23). `vca_tenant_write` (FOR ALL) admits any agent or team lead of the tenant for ANY contact, at any scope
up to `financial`, around `assertOverseesAgentWork`. 0 rows.

**BEFORE readback** (file lines 37–39): `vca_tenant_read 9bfc9ed3…`, `vca_tenant_write 42f17cc1…`, `vca_vendor_read_own 2b68a86c…`;
0 rows.

**The change** (file lines 56–64): `vca_tenant_write` keeps name, command and roles; USING and WITH CHECK require the contact to be
one the caller oversees (broker tier: any tenant contact; team lead: their team's; agent: their own) and the deal (if named) to be
the tenant's; anon loses writes. The two read policies are untouched.

**AFTER readback** (file lines 40–42).
- **Positive:** the read policies unchanged; the vendor-access doors still grant and revoke; an agent's REST grant on their own
  contact succeeds.
- **Negative:** anon INSERT false; agent A's grant on agent B's contact is refused 42501, and a compliance officer's is refused.

**Rollback** (file lines 43–50): exact text and the anon grant.

**Risk.** None to a working door: 3 write sites, all service client (`app/actions/vendor-contact-access.ts:240`, `:261`, `:343`).
No register rows.

**Owner one-liner.** Any agent can give a vendor access to any client's file, financials included. This packet limits that to the
client's own agent, their team lead and the broker. Until you run it, the screen's check is the only check.

## Packet — m1385: a campaign is changed by its owner or its approver (lane 159B2)

File: `supabase/migrations/m1385-a-campaign-is-changed-by-its-owner-or-its-approver.sql` (lane 159B2; R2D-02, P1).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–22). UPDATE and DELETE on `email_campaigns` check the tenant only (and admit tenant-less rows to every
tenant): any seat can schedule, approve, rewrite or delete another agent's campaign through PostgREST. 0 rows, 0 tenant-less.

**BEFORE readback** (file lines 43–45): four fingerprints (`_delete 9d565a7d…`, `_insert df9bcb9b…`, `_select 866e8e87…`,
`_update 58066b8e…`); 0, 0.

**The change** (file lines 72–83): UPDATE and DELETE require a staff seat that owns the campaign (its agent or its creator), the
broker tier, the campaign agent's team lead, or — for a campaign with no agent — any staff seat; the tenant-less arm goes; anon
loses writes. No trigger on `approval_status`: the database holds no mirror of `approverFor` (the C5 decision lets the owner
approve), and a second resolver would be a second vocabulary.

**AFTER readback** (file lines 46–48).
- **Positive:** `_insert` and `_select` unchanged; the owner and the broker edit, schedule and delete.
- **Negative:** anon UPDATE false; agent B's `PATCH`/`DELETE` on agent A's campaign returns `[]`; so do an ISA's and a contact
  seat's.

**Rollback** (file lines 49–58): exact text and the anon grant.

**Risk.** 21 write sites; 16 service client or inserts; 5 session client in `app/actions/email-campaigns.ts`. Three are registered.

**Code waiting on this packet (session-client writers it newly refuses):**

| File | Exported function | Read or write | What it does after the packet | What must change |
|---|---|---|---|---|
| `app/actions/email-campaigns.ts` | `updateEmailCampaign` | write | a roster-granted approver who is neither owner, broker tier nor team lead: the decision write (line 427) matches 0 rows and returns "Update was refused" | write the decision on the service client, as the compliance branch already does |
| `app/actions/email-campaigns.ts` | `deleteEmailCampaign` | write | a non-overseer's delete (line 478) matches 0 rows and the door still says success | `.select()` the delete, treat 0 rows as refused, and check work reach |
| `app/actions/email-campaigns.ts` | `scheduleEmailCampaign` | write | a non-overseer's schedule (line 758) matches 0 rows and the door still says success | check work reach, and treat a null row as refused |

**Owner one-liner.** Any seat in the brokerage can schedule, approve or delete another agent's email campaign. This packet stops
that. Until you run it, a campaign can go to an agent's audience without that agent or their broker doing anything.

## Packet — m1386: a contact or vendor seat does not read listing terms or showings (lane 159B2)

File: `supabase/migrations/m1386-a-contact-or-vendor-seat-does-not-read-listing-terms-or-showings.sql` (lane 159B2; R2E-15, P1).

**Who runs it:** the owner. No lane and no integrator applies it. The showings and open-house tables are lane 159B's m1377.

**Why** (file lines 10–22). On `listing_agreements`, `showing_requests`, `showing_feedback`, `showing_analytics`,
`calendar_sync_logs` and `calendar_sync_mappings`, SELECT, UPDATE and DELETE are `brokerage_id = tenant` with no seat: a vendor or
contact seat reads every agreement's commission terms and every showing request and feedback, and can change them. All six empty.

**BEFORE readback** (file lines 37–43). The 24 fingerprints (LIVE READ 2026-12-07T21:25:42Z):

| policy | fp | policy | fp |
|---|---|---|---|
| calendar_sync_logs_tenant_delete | 305bfe8eaae24fb9e9f4fc2ff8538446 | showing_analytics_tenant_delete | ea28a936e07d7ef538ffa7bb2689e1d8 |
| calendar_sync_logs_tenant_insert (kept) | 7b69e389043871c7e00a15cffae9a496 | showing_analytics_tenant_insert (kept) | 2cc70a84d532cf31224d0d091ebfd66e |
| calendar_sync_logs_tenant_select | 77a530e24f71d2a1541d445918f6af7a | showing_analytics_tenant_select | 37c86f43035844f8d4c856539e0ca29e |
| calendar_sync_logs_tenant_update | 90f11a427a7328f0b6ee17ea32f91c0f | showing_analytics_tenant_update | 0f431505a0cf147bb744d5beba7414f3 |
| calendar_sync_mappings_tenant_delete | f0ad6ba3c3d5df93a9d54798bf9589b5 | showing_feedback_tenant_delete | 91256289809492e87475594995e854fd |
| calendar_sync_mappings_tenant_insert (kept) | b9c7e8e612f6201b71cc1f8626c1a8f6 | showing_feedback_tenant_insert (kept) | acb99667ecd77a07b3511d08f50050c0 |
| calendar_sync_mappings_tenant_select | e56a1678f575daa85b9a094ec9594ee7 | showing_feedback_tenant_select | cfbfcd45ee6a77e62264277beff5b517 |
| calendar_sync_mappings_tenant_update | 6ba907cbdd2dc28eb2cfaf0e0508ca33 | showing_feedback_tenant_update | 5bef5e7f06747f49af57058fa3514c5e |
| listing_agreements_tenant_delete | 19042f3a33e61ef5fe6692c61827f903 | showing_requests_tenant_delete | f7f5452aedf8e9d6b71bd9befd6ed8f7 |
| listing_agreements_tenant_insert (kept) | 798f76dc49f4d8d1bcfe0be027e78a7f | showing_requests_tenant_insert (kept) | 9dbb02e9d74afed99acca696403b1e09 |
| listing_agreements_tenant_select | 5d4ab3fd2d1d8b78fe62a67be511a172 | showing_requests_tenant_select | c93ba703b0fc33f21de5e4143d7f445b |
| listing_agreements_tenant_update | 17781d72c300fc3800fc07af042e13cf | showing_requests_tenant_update | de25a1e1f40313f6df70c30f582c80ef |

**The change** (file lines 84–134): 18 `ALTER POLICY` statements. UPDATE/DELETE on all six, and SELECT on the two calendar tables:
tenant AND `is_tenant_staff_seat()`. SELECT on the four listing/showing tables: tenant AND (a staff seat OR the contact seat's OWN
row — the seller's own agreement; the buyer's own showing request; feedback and analytics on the seller's own listing). "Own" uses
the live `contact_read_self` rule (`contacts.contact_user_id = auth.uid()`). A vendor seat gets no arm. No grant changes.

**AFTER readback** (file lines 44–50).
- **Positive:** the six `_insert` fingerprints unchanged; every changed policy names `is_tenant_staff_seat()`; an agent reads and
  updates a showing request; a linked buyer reads their own request; a linked seller reads their own agreement.
- **Negative:** a vendor seat's `GET …/listing_agreements?select=listing_commission_rate` and `GET …/showing_requests` return
  `[]`; a contact seat sees no other buyer's request, and its `PATCH` of its own request returns `[]`.

**Rollback** (file lines 51–72): the 18 policies back to `(brokerage_id = current_user_brokerage_id())`.

**Risk.** 0 rows. 36 write sites, 21 session client; every session UPDATE/DELETE sits behind a dashboard (staff) page
(`app/actions/seller-showings.ts`, `app/actions/showings.ts` `cancelShowing`, `lib/kernel/calendar-sync.ts`); inserts keep their
policy. Contact-session readers (`app/portal/[contactId]/showings`, `properties`, `calendar`, `calendar.ics`) filter by the
contact's own id and are kept by the own-row arm once the seat is linked; today's 4 contact seats are unlinked (R-6), and the tables
are empty. `app/actions/portal-seller.ts` reads terms on the service client. No register rows.

**Owner one-liner.** A vendor or client logged into your brokerage can read every listing's commission terms and every showing
request. This packet stops that, while a client still sees their own. Until you run it, those terms are visible to them through
the API.

## Packet — m1387: a voice profile is written only by the person whose voice it is (lane 159B2)

File: `supabase/migrations/m1387-a-voice-profile-is-written-only-by-the-person-whose-voice-it-is.sql` (lane 159B2; seat-gate census).

**Who runs it:** the owner. No lane and no integrator applies it.

**Why** (file lines 7–17). One policy, `avp_brokerage`, FOR ALL, tenant only: any seat can insert, change or delete another
agent's voice profile; `app/api/elevenlabs/voice-clone/route.ts` writes it on the session client and `lib/voice/sync-voice-id.ts`
then sets that agent's `agents.voice_id` on the service client. 0 rows.

**BEFORE readback** (file lines 33–35): `avp_brokerage` ALL `bafdd57af2678d670f10b3e2c91f5525`; 0 rows.

**The change** (file lines 66–84): `avp_brokerage` re-created FOR SELECT for staff seats (`is_tenant_staff_seat()`) and a contact
seat reading its own agent's profile (the contact portal layout reads the agent's D-ID fields); `avp_own_insert` / `_update` /
`_delete` admit the platform admin or the agent whose profile it is, and WITH CHECK keeps the row on that agent and tenant; anon
loses writes.

**AFTER readback** (file lines 36–42).
- **Positive:** four policies; an agent writes their own profile; the D-ID cron and rehost sweep (service client) still write.
- **Negative:** anon UPDATE false; agent B's `PATCH` of agent A's profile returns `[]` and a `POST` naming agent A is refused
  42501; a vendor seat's `GET` returns `[]`.

**Rollback** (file lines 43–54): drops the four policies and re-creates `avp_brokerage` FOR ALL with the exact text; anon grant back.

**Risk.** 16 write sites; 6 service client; 10 session client. Own-profile writers keep working (`app/actions/agent-settings.ts`
`updateAgentSettings`, `app/api/agent/update-video-profile/route.ts`). Newly refused for anyone but that agent (below).

**Code waiting on this packet (session-client writers it newly refuses):**

| File | Exported function | Read or write | What it does after the packet | What must change |
|---|---|---|---|---|
| `app/api/elevenlabs/voice-clone/route.ts` | `POST` | write | the update by request-supplied profile id (line 302) matches 0 rows for another agent's profile | lane 159F4 is binding it to the caller's own profile in code |
| `app/actions/video-voice.ts` | `createVoiceProfile` | write | a caller-supplied `agentId` that is not the caller (lines 195, 211) is refused | bind to the caller's own agent, or say in words why a broker acts for an agent; count the rows |
| `app/actions/video-voice.ts` | `updateVoiceProfileSamples` | write | another agent's profile (line 284) matches 0 rows | the same |
| `app/actions/video-voice.ts` | `setDefaultVoiceProfile` | write | another agent's profiles (lines 360, 366) match 0 rows | the same |
| `app/actions/video-voice.ts` | `startVoiceCloneTraining` | write | another agent's profile (line 473) matches 0 rows | the same |

**Owner one-liner.** Anyone in the brokerage can replace an agent's cloned voice, and the system then speaks as that agent in that
voice. This packet stops that. Until you run it, an agent's voice is only as safe as the screen.

## Owner question — every agent reads every listing's private terms (lane 159B2, R2E-04; no packet drafted)

LIVE READ 2026-12-07T21:25:32Z (`pg_policies` on `listings`, 15 policies; 3 rows in `listings`):
- `agent_read_own_listings` (SELECT) is `user_type = 'agent' AND brokerage_id = <the caller's tenant>` — despite its name, every
  agent reads EVERY listing of the tenant, `commission_rate`, `seller_walkaway_price` and `showing_instructions` included.
- `broker_read_brokerage_listings`, `broker_update_brokerage_listings`, `broker_delete_brokerage_listings`: broker and
  broker_owner read, change and delete every listing of the tenant, across offices (OC-2).
- `tc_read_brokerage_listings`: a TC reads tenant-wide (OC-5 says assigned deals only). `compliance_read_brokerage_listings`:
  tenant-wide read (OC-4 read-only — consistent). `team_leader_read_team_listings`: led team only (correct).
- `agent_update_own_listings` / `agent_delete_own_listings` are truly own (`agent_id = the caller's agents.id`).

**What a fix would cost, and what it would break.**
1. *A column-safe view.* Leave row reach as it is (agents of a tenant do need to see each other's listings for showings and
   co-op), but stop selecting the three private columns from the table: a `listings_public` view without them, and REVOKE SELECT
   on those three columns from `authenticated` (with the table SELECT replaced by a column list). Cost: every session-client
   reader that selects `*` or those columns must move to the view or the service client — the listings table has many readers
   (not counted here; a lane must census them first). Breaks: any screen that shows an agent their OWN walk-away price through a
   session `select("*")` until it reads it on the service client after an ownership check.
2. *A policy by assignment and office.* Agent reads own listings + listings marked shareable; broker by office; TC by assigned
   deal. Cost: there is no office anchor on `listings` in the database (R-7: 0 policies name a location), so the office half needs
   a column and a backfill first. Breaks: the agent-side "all brokerage listings" lists, buyer-side showing booking on a
   colleague's listing, and the broker's cross-office view — each needs a ruling.
Recommendation: rule first whether agents may see colleagues' listings at all (product), then option 1 for the three private
columns (small, does not change who sees which listing). Nothing is drafted blind.

---

## Packet 11 — m1369: a stored secret is not readable by a signed-in browser (lane 159A4)

File: `supabase/migrations/m1369-a-stored-secret-is-not-readable-by-a-signed-in-browser.sql`.

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`, as `postgres`. `postgres` owns all nine tables and granted every grant this packet revokes (BEFORE query 1). No lane and no integrator applies it.

**Why** (file lines 8–13):
- `anon` and `authenticated` hold TABLE-level SELECT on nine tables that store provider secrets.
- Row security decides which ROWS a seat reads. It never decides which COLUMNS. So any seat a table's SELECT policy admits can ask for a secret column straight from the browser (`?select=api_key`). The server-side masker (`maskStaffSecret`, `lib/platform/staff-action-gate.ts:176`) never sees that request.
- On `global_settings` the SELECT policy admits every seat in the brokerage.
- Nothing is exposed today: all nine tables hold 0 rows (LIVE READ 2026-12-07T21:27Z). The grant is latent, and it opens the moment a tenant saves a key.

**How it handles the table grant** (file lines 15–20). A column REVOKE cannot narrow a table-level grant: `REVOKE SELECT (api_key)` removes only a column grant, and there are none. So for each table the packet:
1. revokes table-level SELECT from `anon` and `authenticated`;
2. grants SELECT back on every column except the secret ones.

INSERT, UPDATE, DELETE and the other grants are not touched. `service_role` and `postgres` are not touched. The non-secret columns are granted back to `anon` too, so a logged-out reader keeps exactly today's reach on them. Dropping `anon` from the re-grant is a stronger choice the owner may make.

**The 24 secret columns** (167 columns on the nine tables; the other 143 are granted back):

| Table | Secret columns (no SELECT for `anon` / `authenticated`) | Granted back |
|---|---|---|
| `agent_api_credentials` | `access_token`, `api_key`, `api_secret`, `refresh_token` | 13 |
| `brokerage_settings` | `dotloop_access_token`, `esign_api_key`, `ghl_api_key`, `google_calendar_token`, `idx_api_key` | 10 |
| `global_settings` | `airtable_api_key` (retired; live until m771), `ghl_api_key`, `smtp_password` | 26 |
| `integration_credentials` | `api_key`, `api_secret` | 7 |
| `platform_credentials` | `access_token`, `api_key`, `refresh_token` | 19 |
| `provider_monitors` | `webhook_secret_ciphertext` | 17 (`secret_env` holds an environment variable NAME, not a secret) |
| `social_media_accounts` | `access_token`, `refresh_token` | 12 |
| `tenant_webhook_subscriptions` | `previous_secret`, `secret` | 17 |
| `vendor_marketplace_profiles` | `api_key`, `api_key_encrypted` | 22 |

**BEFORE readback.** Run all three; STOP if any value differs. All three were run live, exactly as written here, by lane 159A4 (read-only catalog SELECTs; no value read).

Query 1 — who granted what. Expect 9 rows, each: owner `postgres`, row security on, `browser_select_grants` 2, `granted_by_owner` 2, `service_reads` true, `column_acls` 0.
```sql
SELECT c.relname AS table_name,
       pg_get_userbyid(c.relowner) AS owner,
       c.relrowsecurity AS row_security,
       count(a.grantee) FILTER (WHERE a.privilege_type = 'SELECT' AND pg_get_userbyid(a.grantee) IN ('anon', 'authenticated')) AS browser_select_grants,
       count(a.grantee) FILTER (WHERE a.privilege_type = 'SELECT' AND pg_get_userbyid(a.grantee) IN ('anon', 'authenticated') AND a.grantor = c.relowner) AS granted_by_owner,
       has_table_privilege('service_role', c.oid, 'SELECT') AS service_reads,
       (SELECT count(*) FROM pg_attribute x WHERE x.attrelid = c.oid AND x.attnum > 0 AND NOT x.attisdropped AND x.attacl IS NOT NULL) AS column_acls
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
LEFT JOIN LATERAL aclexplode(c.relacl) a ON true
WHERE n.nspname = 'public'
  AND c.relname IN ('agent_api_credentials', 'brokerage_settings', 'global_settings', 'integration_credentials', 'platform_credentials',
                    'provider_monitors', 'social_media_accounts', 'tenant_webhook_subscriptions', 'vendor_marketplace_profiles')
GROUP BY c.oid, c.relname, c.relowner, c.relrowsecurity
ORDER BY 1;
```
LIVE READ 2026-12-07T21:44:39Z: exactly that, on all nine tables. If `granted_by_owner` is ever less than 2, a REVOKE run as `postgres` would not remove that grant: STOP.

Query 2 — the packet names every live column, and only live columns. Expect `live_but_unnamed` 0 and `named_but_absent` 0 on every row, and `secret_present` = `secret_named`. A column added since this was written makes `live_but_unnamed` 1: STOP, because that column would lose browser SELECT without being judged. If m771 was applied first, `global_settings` shows `named_but_absent` 1 and `secret_present` 2; that one difference is expected.
```sql
WITH packet(t, secret, regrant) AS (VALUES
  ('agent_api_credentials', ARRAY['access_token','api_key','api_secret','refresh_token'],
   ARRAY['agent_id','brokerage_id','config','created_at','error_message','id','is_active','is_verified','last_verified_at','service_name','service_type','token_expires_at','updated_at']),
  ('brokerage_settings', ARRAY['dotloop_access_token','esign_api_key','ghl_api_key','google_calendar_token','idx_api_key'],
   ARRAY['active_listing_sources','brokerage_id','created_at','esign_provider','id','live_agent_face_provider_order','review_request_delay_days','settings','social_accounts','updated_at']),
  ('global_settings', ARRAY['airtable_api_key','ghl_api_key','smtp_password'],
   ARRAY['additional_settings','agent_notification_enabled','app_logo_url','app_name','brokerage_id','buyer_notification_enabled','created_at','created_by_user_id','currency_symbol','date_format','email_notifications_enabled','fiscal_year_start','font_family','from_email','from_name','id','primary_color','push_notifications_enabled','secondary_color','seller_notification_enabled','sms_notifications_enabled','smtp_host','smtp_port','smtp_username','timezone','updated_at']),
  ('integration_credentials', ARRAY['api_key','api_secret'],
   ARRAY['brokerage_id','created_at','id','is_active','provider_name','updated_at','webhook_url']),
  ('platform_credentials', ARRAY['access_token','api_key','refresh_token'],
   ARRAY['account_id','account_name','agent_user_id','api_url','brokerage_id','config','created_at','id','is_active','last_synced_at','last_tested_at','owner_id','owner_type','platform','scope','sync_error','test_status','token_expires_at','updated_at']),
  ('provider_monitors', ARRAY['webhook_secret_ciphertext'],
   ARRAY['brokerage_id','cadence','created_at','created_by_user_id','deliveries','id','last_delivery_at','last_delivery_event_id','market_id','play_key','provider','provider_monitor_id','search','secret_env','status','updated_at','webhook_path']),
  ('social_media_accounts', ARRAY['access_token','refresh_token'],
   ARRAY['account_id','account_name','agent_id','brokerage_id','created_at','id','is_active','platform','scope','token_expires_at','updated_at','user_id']),
  ('tenant_webhook_subscriptions', ARRAY['previous_secret','secret'],
   ARRAY['active','brokerage_id','consecutive_failures','created_at','created_by','description','disabled_at','disabled_reason','events','failure_count','id','last_failure_at','last_success_at','previous_secret_expires_at','secret_rotated_at','updated_at','url']),
  ('vendor_marketplace_profiles', ARRAY['api_key','api_key_encrypted'],
   ARRAY['api_endpoint','category','company_name','created_at','default_revenue_share_percent','description','id','logo_url','payout_method','revenue_share_percent','status','stripe_account_id','stripe_customer_id','stripe_onboarding_complete','stripe_subscription_id','subscription_status','subscription_tier','support_email','support_phone','updated_at','user_id','website'])
), live AS (
  SELECT c.relname::text AS t, array_agg(a.attname::text) AS cols
  FROM pg_attribute a
  JOIN pg_class c ON c.oid = a.attrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND a.attnum > 0 AND NOT a.attisdropped AND c.relname IN (SELECT t FROM packet)
  GROUP BY c.relname
)
SELECT p.t AS table_name,
       cardinality(l.cols) AS live_columns,
       (SELECT count(*) FROM unnest(l.cols) x WHERE x <> ALL (p.secret || p.regrant)) AS live_but_unnamed,
       (SELECT count(*) FROM unnest(p.secret || p.regrant) x WHERE x <> ALL (l.cols)) AS named_but_absent,
       (SELECT count(*) FROM unnest(p.secret) x WHERE x = ANY (l.cols)) AS secret_present,
       cardinality(p.secret) AS secret_named
FROM packet p LEFT JOIN live l ON l.t = p.t
ORDER BY 1;
```
LIVE READ 2026-12-07T21:45Z: 0 and 0 on all nine rows. Live columns: 17, 15, 29, 9, 22, 18, 14, 19, 24. `secret_present` = `secret_named` on every row, 24 in all. That non-zero match is the query's positive control: the same comparison that finds nothing unnamed does find each secret column.

Query 3 — the privilege counts. This is the same query as the AFTER readback below. Expect `24 | 24 | 24 | 24 | 143 | 143 | 143 | 9` today.
LIVE READ 2026-12-07T21:45:16Z: exactly `24 | 24 | 24 | 24 | 143 | 143 | 143 | 9`.

**The change** (cited; the file runs as one transaction, lines 47–101):
- Lines 49–99: for each of the nine tables, one `REVOKE SELECT ON TABLE … FROM anon, authenticated` and one `GRANT SELECT (<the columns granted back>) … TO anon, authenticated`.
- Lines 103–108: Part 2 (`config`), held and commented out. It is not part of this packet.

**What it does to `select("*")` callers.** Once a role holds only column grants, `*` (and supabase-js `.select()` with no argument) is refused 42501 "permission denied for table …" for that role. So are a filter, an ORDER BY or an upsert that names a secret column (`ON CONFLICT DO UPDATE SET col = EXCLUDED.col` reads the column). A plain INSERT, and an UPDATE that does not return the secret, still work. Count per table, census of 441 reads and writes in 205 files (`app/`, `lib/`, `components/`, `hooks/`, `services/`, `supabase/functions/`):

| Table | `*` through a session or browser client (refused after the packet) | `*` through the service client (unaffected) |
|---|---|---|
| `global_settings` | 0 | 5: `app/dashboard/settings/page.tsx:83`; `lib/kernel/global-settings.ts:161`, `:192` (insert returning `*`), `:207`; `lib/platform/config-snapshots.ts:110` (its one caller, `app/actions/superadmin/config-snapshots.ts:79`, passes the service client) |
| `vendor_marketplace_profiles` | 0 | 1: `app/actions/vendor-billing.ts:25` |
| the other seven | 0 | 0 |

Embeds of these tables inside another select: 5. Each names its columns. The one naming a secret (`lib/platform/tenant-webhooks.ts:527`) runs on the service client.

**AFTER readback.** One query. The owner saves the result.
```sql
WITH secret(t, cols) AS (VALUES
  ('agent_api_credentials',        ARRAY['access_token','api_key','api_secret','refresh_token']),
  ('brokerage_settings',           ARRAY['dotloop_access_token','esign_api_key','ghl_api_key','google_calendar_token','idx_api_key']),
  ('global_settings',              ARRAY['airtable_api_key','ghl_api_key','smtp_password']),
  ('integration_credentials',      ARRAY['api_key','api_secret']),
  ('platform_credentials',         ARRAY['access_token','api_key','refresh_token']),
  ('provider_monitors',            ARRAY['webhook_secret_ciphertext']),
  ('social_media_accounts',        ARRAY['access_token','refresh_token']),
  ('tenant_webhook_subscriptions', ARRAY['previous_secret','secret']),
  ('vendor_marketplace_profiles',  ARRAY['api_key','api_key_encrypted'])
), col AS (
  SELECT c.oid, a.attname::text AS column_name, (a.attname::text = ANY (x.cols)) AS is_secret
  FROM secret x
  JOIN pg_class c ON c.relname = x.t
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = 'public'
  JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
)
SELECT
  count(*) FILTER (WHERE is_secret)                                                                    AS secret_columns,
  count(*) FILTER (WHERE is_secret AND has_column_privilege('service_role', oid, column_name, 'SELECT'))  AS secret_service_reads,
  count(*) FILTER (WHERE is_secret AND has_column_privilege('authenticated', oid, column_name, 'SELECT')) AS secret_browser_reads,
  count(*) FILTER (WHERE is_secret AND has_column_privilege('anon', oid, column_name, 'SELECT'))          AS secret_anon_reads,
  count(*) FILTER (WHERE NOT is_secret)                                                                AS other_columns,
  count(*) FILTER (WHERE NOT is_secret AND has_column_privilege('authenticated', oid, column_name, 'SELECT')) AS other_browser_reads,
  count(*) FILTER (WHERE NOT is_secret AND has_column_privilege('anon', oid, column_name, 'SELECT'))          AS other_anon_reads,
  count(DISTINCT oid) FILTER (WHERE has_table_privilege('authenticated', oid, 'SELECT') OR has_table_privilege('anon', oid, 'SELECT')) AS tables_with_browser_table_select
FROM col;
```
Expect `24 | 24 | 0 | 0 | 143 | 143 | 143 | 0`.
- **Positive** (the service path still reads): `secret_service_reads` is 24. The server doors keep every secret column, and the browser keeps every other column (`other_browser_reads` and `other_anon_reads` are 143).
- **Negative** (the browser role cannot): `secret_browser_reads` and `secret_anon_reads` are 0, and `tables_with_browser_table_select` is 0. If it is not 0, a table grant survived, and the column REVOKE did nothing on that table.
- **Optional behavioural check**, each block inside a transaction that ends in ROLLBACK:
  ```sql
  BEGIN; SET LOCAL ROLE authenticated; SELECT id, platform, account_name FROM public.platform_credentials LIMIT 0; ROLLBACK;  -- succeeds
  BEGIN; SET LOCAL ROLE authenticated; SELECT api_key FROM public.platform_credentials LIMIT 0; ROLLBACK;                    -- 42501
  BEGIN; SET LOCAL ROLE authenticated; SELECT * FROM public.platform_credentials LIMIT 0; ROLLBACK;                          -- 42501
  ```

**Rollback** (the file carries the same text at lines 110–122). A table-level REVOKE also clears the column grants, then the table grant returns:
```sql
BEGIN;
REVOKE SELECT ON TABLE public.agent_api_credentials        FROM anon, authenticated;  GRANT SELECT ON TABLE public.agent_api_credentials        TO anon, authenticated;
REVOKE SELECT ON TABLE public.brokerage_settings           FROM anon, authenticated;  GRANT SELECT ON TABLE public.brokerage_settings           TO anon, authenticated;
REVOKE SELECT ON TABLE public.global_settings              FROM anon, authenticated;  GRANT SELECT ON TABLE public.global_settings              TO anon, authenticated;
REVOKE SELECT ON TABLE public.integration_credentials      FROM anon, authenticated;  GRANT SELECT ON TABLE public.integration_credentials      TO anon, authenticated;
REVOKE SELECT ON TABLE public.platform_credentials         FROM anon, authenticated;  GRANT SELECT ON TABLE public.platform_credentials         TO anon, authenticated;
REVOKE SELECT ON TABLE public.provider_monitors            FROM anon, authenticated;  GRANT SELECT ON TABLE public.provider_monitors            TO anon, authenticated;
REVOKE SELECT ON TABLE public.social_media_accounts        FROM anon, authenticated;  GRANT SELECT ON TABLE public.social_media_accounts        TO anon, authenticated;
REVOKE SELECT ON TABLE public.tenant_webhook_subscriptions FROM anon, authenticated;  GRANT SELECT ON TABLE public.tenant_webhook_subscriptions TO anon, authenticated;
REVOKE SELECT ON TABLE public.vendor_marketplace_profiles  FROM anon, authenticated;  GRANT SELECT ON TABLE public.vendor_marketplace_profiles  TO anon, authenticated;
COMMIT;
```
After the rollback, the AFTER readback returns the BEFORE numbers: `24 | 24 | 24 | 24 | 143 | 143 | 143 | 9`.

**Code waiting on this packet — the session-client readers that stop working when it runs.** Each line below reads, filters on or upserts a secret column through a session client: the signed-in user's own role. After the packet, the database refuses each one with 42501. Move each one to the service client behind its existing gate before running the packet, or accept the loss.

| Secret column | Code (file:line) | Exported function | What the person sees after the packet |
|---|---|---|---|
| `platform_credentials.api_key` | `app/actions/seller-showings.ts:85` | `syncShowingTimeShowings` | "ShowingTime credentials not configured". The refusal is swallowed (`{ data: cred }`, no error read), so the message is wrong. |
| `platform_credentials.api_key` | `app/actions/seller-showings.ts:206` | `showingTimeConfirm` | the same wrong "not configured" |
| `platform_credentials.api_key` | `app/actions/seller-showings.ts:257` | `showingTimeReschedule` | the same wrong "not configured" |
| `platform_credentials.api_key` | `app/actions/seller-showings.ts:309` | `showingTimeDecline` | the same wrong "not configured" |
| `platform_credentials.api_key`, `.access_token` (filters: `IS NOT NULL`) | `app/actions/settings/integrations.ts:170`, `:171` | `getPlatformCredentials` | the integrations settings list fails to load ("permission denied for table platform_credentials"). Under a support grant the read uses the service client and keeps working. |
| `platform_credentials.api_key`, `.access_token` | `lib/blog/wordpress-connection.ts:113` (`resolveWordPressCredential`), called with the session client by `app/actions/blog.ts:377` | `publishToWordPress` | Nothing today: WordPress is not a connectable provider (`lib/connections/scope.ts` has no `cms` domain), so the read is never reached. Once it is connectable: "WordPress credentials not configured". The refusal is swallowed, so that message would be wrong. |
| `integration_credentials.api_key` | `lib/content-intel/newsapi-ai.ts:38` (`resolveNewsApiAiKey`), called with the session client by `app/actions/newsletter/fetch-local-news.ts:29` | `fetchLocalNews` | nothing visible. The refusal is swallowed, the tenant's own key is ignored, and the platform's licensed key is used and billed. |
| `integration_credentials.api_key`, `.api_secret` (upsert) | `app/actions/crm-connect.ts:152` | `connectCrmAction` (brokerage branch) | connecting a brokerage CRM fails with "permission denied for table integration_credentials" |
| `agent_api_credentials.api_key`, `.api_secret` (upsert) | `app/actions/crm-connect.ts:131` | `connectCrmAction` (agent branch) | connecting an agent's own CRM fails with "permission denied for table agent_api_credentials" |
| `agent_api_credentials.access_token`, `.refresh_token` (upsert) | `app/api/integrations/oauth/[provider]/route.ts:461` | `GET` (OAuth callback, agent mailbox mirror) | the mailbox connects (the owner-scoped token is saved by plain insert and update), but the agent's personal mail no longer sends from their mailbox. The failure appears only in the server log. |
| `social_media_accounts.access_token`, `.refresh_token` (upsert) | `app/api/social/oauth/[platform]/route.ts:340` | `GET` (social OAuth callback) | "Failed to save credentials". Connecting any social account fails. |
| `social_media_accounts.access_token` | `lib/connections/resolve-scoped.ts:376` (`readSocialAccountCredential`), reached with the session client through `chooseTenantMetaPage` from `app/api/social/oauth/[platform]/route.ts:370` | `GET` (social OAuth callback) | "That connection could not be read right now" (reached only once the line above is fixed) |

That is 12 rows: 13 statements in 10 exported functions, one of them dormant. No browser component reads a secret column. Every other reader of these 24 columns uses the service client and is unaffected, including:
- the census doors: `ai-listing-intake.ts:617`/`:728`, `ai-offer-creation.ts:390`, `crm-pull-actions.ts:131`, `image-library.ts:48`, `social-dm.ts:100`/`:131`, `tenant-connections.ts:222`, `tenant-webhooks.ts:129`/`:264`/`:338`, `api/workflow/trigger/route.ts:124`/`:145`, and the cron and webhook routes;
- the lib readers whose client is a parameter, each followed to its callers: the ads connectors (two cron routes), `accounting-scopes`, `zoom`, `meeting-kit`, `platform-social`, `provider-posture`, `tenant-webhooks`, `exa/monitors`, `analytics-sync`, `inbound-social`, `token-refresh`, `twilio-tenancy` and `resolve-user-provider`.

**`config` — Part 2, held.** `config` stays readable by the browser, because a column privilege cannot hide one jsonb key. It can carry a provider key: the IDX partner key, a Twilio auth token, or the Google Ads developer token copied from the environment. The session readers of `config`, and their state after this commit:
- `app/dashboard/settings/integrations/idx-broker/page.tsx`: **closed in this commit (SM-2).** The page no longer reads `platform_credentials` from the browser. It asks `getIdxBrokerCredentialView` in `app/actions/settings/integrations.ts`, which checks the session's tenant-admin seat and returns only the masked partner key and whether an API key is stored. A new key typed in the page replaces the stored one; the stored key never reaches the browser. The page's Disconnect button still updates the row from the browser and keeps working after this packet: it filters on `brokerage_id` and `platform` and sets `is_active` and `updated_at`, all non-secret columns.
- `app/actions/settings/integrations.ts` `getPlatformCredentials` (`:169`) and `app/actions/onboarding/tech-stack.ts` `getMaskedCredentials` (`:404`): server reads that mask `config` before returning it (`redactConfigSecrets`; `maskStaffSecret`).
- `app/api/integrations/test/[provider]/route.ts:94`: a server read that uses `config` to call the provider and does not return it.

**What changes for later work:**
- A column added to one of these nine tables is not readable by `anon` or `authenticated` until a `GRANT SELECT (<column>)` names it. A later migration that adds a non-secret column must grant it, or a browser read naming it is refused 42501.
- The schema-cache generators must read `information_schema.columns` as `postgres`, as they do today. That view lists only the columns the reading role may use.

**Blind spots of the census:**
- A table name held in a variable (`.from(table)`) is not found. The store-driven sweeps that do this run on the service client.
- A client is resolved by its declaration in the file. Every secret read whose client is a function parameter was followed to its callers: two levels deep for the ads connectors, one level elsewhere.
- Row-security policy expressions and SECURITY DEFINER functions are not subject to the caller's column privileges. 0 views and 0 public functions reference these tables' secret columns (LIVE READ 2026-12-07T21:25Z).
- No browser realtime subscription to these tables was found.
- jsonb keys inside `brokerage_settings.settings` / `social_accounts` and `global_settings.additional_settings` are not column-protected. Like `config`, they are held.

**Why the list above is not under the guard's register heading.** The guard (`scripts/wave159-b-guard.ts` §B) reads a table under the exact heading "Code waiting on this packet:" as code that uses schema only this packet creates. It marks any row STALE whose column is already in `scripts/schema-snapshot.ts`. Every column above is live, and this packet takes access away rather than creating schema. So a register row here would always read as STALE. This packet creates no schema, so it has no register rows; the list keeps the same name with a suffix, so the guard does not parse it.
