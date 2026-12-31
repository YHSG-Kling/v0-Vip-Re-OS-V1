# Wave 159 — owner SQL packets (lane 159B)

**Status: per packet.** Each section's own Status line says whether that packet is staged or applied. No lane or agent runs a packet; the integrator applies a reviewed packet only under the owner's written §10 authorization of 2026-12-15, and the register of every applied packet (ledger row, digests, evidence) is `docs/operations/WAVE159-OWNER-RULING-MATRIX.md`; an applied file's first line carries the owner's stamp.

- **Who runs it:** the owner, or platform-owner execution with the owner's explicit approval recorded first, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`.
- **What a lane did:** lane 159B only READ the live database, through catalog SELECTs and counts. Every query and every result is in `WAVE159-LIVE-SECURITY-READBACK.md`:
  - Appendix A: LR01–LR31, 2026-12-04.
  - Appendix B: LR45–LR93, 2026-12-07.
- **Who wrote the packets:**
  - Packets 1 and 2: lane 159B.
  - Packets 3–10: other lanes (A0, A4, T, L, D, S and A1).
  - Packets 11 and 12: lanes V and K2 wrote the files; lane 159B wrote their sections from the files and LR70 / LR71.
  - Packets 13–18 (m1373–m1377, m1379): lane 159B, from the independent review's live-reach findings (A, B, C, R2E-01, R2E-02) and lane 159A0's consent finding. Each section carries its column split, its census of session-client writers, and its read-backs.
  - The sections headed `## Packet — m13NN` near the end: lane 159B2 (m1378, m1380–m1387); the m1388 section is lane 159W's (R2E-04), and the m1472 section after it is m1388's former Part B (split by lane QS, 2026-12-15). They carry no ordinal, so they are never renumbered.
  - Packet 19 (m1369): lane 159A4 wrote the file and its section. It was headed "Packet 11" when it landed; lane 159B renumbered it to 19 (file order) so every ordinal is unique.
  - Packets 20 and 21 (m1370, m1371): lane 159B, from the catalog sweep (LR89, LR90, LR92, LR93).
  - Lane 159B wrote the owner section for each of Packets 3–9 from that file's own header, plus the live reads LR55, LR56 and LR58–LR60 (2026-12-07). The section cites the file's statements by line rather than copying them, so there is one copy of every statement.
  - Lane 159A1 wrote Packet 10's section the same way. Its live reads are labelled in the section and listed in the lane's report.
- **One section per staged file.** The guard reads `supabase/migrations/` and fails until every staged Wave 159 file has its own `## Packet` section here.
  - Numbers are allocated in `$S/wave159/MIGRATION-NUMBERS.md`.
  - Lane V (m1355) and lane K2 (m1360) are merged; their sections are Packets 11 and 12.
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
| 11 | `supabase/migrations/m1355-the-full-presentation-is-a-registered-composition.sql` (V) | Registers the `FullListingPresentation` composition (one row). Until then the render and queue doors refuse. | 1 inserted (LR70: 0 such rows, 34 compositions) | Low. Rollback deletes the row. |
| 12 | `supabase/migrations/m1360-an-email-handed-to-the-provider-is-not-a-delivery.sql` (K2) | Adds `email_campaigns.accepted_count` (handed to the provider, not delivered), with a CHECK and a ledger backfill. | 0 (LR71: 0 campaigns) | Low. Additive column. |
| 13 | `supabase/migrations/m1373-a-user-cannot-rewrite-their-own-role-tenant-or-office.sql` | **P0.** A signed-in user can no longer change their own role, platform role, tenant, office, team or status. No end-user insert. `repoint_user_identity` becomes server-only. A sign-up can no longer pick its tenant or role. | 0 (LR61, LR66, LR73, LR79, LR90) | Medium. It narrows writes the code no longer makes; the invitation re-send now writes the seat itself (same commit). |
| 14 | `supabase/migrations/m1374-an-agent-cannot-rewrite-their-own-split-fees-team-or-office.sql` | **P0.** An agent can no longer change their own split, fees, autopay, payment identity, tier, team, office, tenant or activation. No end-user insert. | 0 (LR61, LR65, LR66, LR73) | Medium. certifyAgent moved to the service client (317974fb0). |
| 15 | `supabase/migrations/m1375-contacts-reach-follows-assignment-and-office.sql` | **P1.** A coordinator reads only its assigned contacts (OC-5); a broker reaches by office, an owner by recorded grant (OC-2). **Apply after m1349**; it refuses itself otherwise. | 0 (LR69) | Medium. The code's doors already apply the same rule. |
| 16 | `supabase/migrations/m1376-a-vendor-row-is-changed-only-by-tenant-staff.sql` | **P0.** Only tenant staff change or delete a vendor; nobody signed in changes its access, category, status, verification or placement. | 0 (LR72, LR75, LR83, LR84) | Low. Every writer is on the service client. |
| 17 | `supabase/migrations/m1377-a-showing-or-open-house-row-never-leaves-its-tenant.sql` | **P1 (latent).** Drops the NULL-tenant arm on four tables; staff and assigned-coordinator reach; the portal keeps its own showings; the tenant of a row never moves. | 0 (LR75: 0 rows in all four) | Low. The ShowingTime sync passes (same value). |
| 18 | `supabase/migrations/m1379-a-stop-or-consent-flag-is-written-only-by-the-consent-door.sql` | **P0.** No signed-in user changes a stop, opt-out, DNC or TCPA column on contacts or leads; the consent doors (service role) do. | 0 (LR78, LR87, LR88) | Low. The two browser writers moved (A0, e0d13fbab). |
| 19 | `supabase/migrations/m1369-a-stored-secret-is-not-readable-by-a-signed-in-browser.sql` (A4) | Revokes browser SELECT on the provider-secret columns of nine tables (see the section). | 0 (grants only) | See Packet 19. |
| 20 | `supabase/migrations/m1370-a-lead-score-is-moved-only-by-staff-of-the-contacts-tenant.sql` | **P0.** `adjust_lead_score` is no longer callable signed out, and a signed-in caller must be tenant staff of the contact's tenant. `search_path` pinned. | 0 (LR89, LR92) | Low. The one caller (a staff seat's feedback analysis) is unchanged. |
| 21 | `supabase/migrations/m1371-an-invitation-never-seats-someone-above-what-its-inviter-may-assign.sql` | **P0 role.** A team lead's invitation is only of a type a team lead may assign (the `inviteUser` bound) and names the team lead as inviter; nobody writes a `superadmin` invitation. | 0 (LR90, LR93: 0 invitations) | Low. Every writer is on the service client. |
| 22 | `supabase/migrations/m1388-a-listings-private-terms-are-read-only-by-those-who-work-the-listing.sql` (159W, R2E-04) | **P1.** One reach rule for a listing's private terms (own agent, team lead, office broker, compliance, an ASSIGNED coordinator, platform), a reach-gated read door, a coordinator reads only its assigned listings (OC-5), listing agreements follow the same rule. Its former Part B — the browser SELECT revoke on `commission_rate`, `seller_walkaway_price`, `showing_instructions` — is its own packet since 2026-12-15: **m1472** (lane QS split, integrator decision). | 0 (LR-W1 to LR-W12, 2026-12-08: 3 listings, 0 agreements, 0 coordinators) | Low; breaks no reader. Apply after m1349, m1375, m1386 and m1415. **m1472 is blocked by 54 session-client sites in 29 files** (the table in Packet m1472) and runs after m1388. |

**Apply order for Packets 13–18:** m1373, then m1374, m1376, m1377 and m1379 (any order; m1379's code precondition is met at e0d13fbab), then m1375 only after m1349 (Packet 3). The P0s first: m1373, m1374, m1376, m1379. **Packets 20 and 21** (m1370, m1371) depend on nothing and may run any time; both are P0.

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

**Who runs it:** the owner, with or after the WAVE156 §R.6 packet (still HELD; LR04 and LR46 show it unapplied), and **after m1415** (lane QS correction, 2026-12-15): a step 0 refuses, changing nothing, until `transaction_assignments.ended_at` exists. The agent statements are the §R.6 text verbatim, applied to three more tables. The broker statements follow §R.6 except for one difference, required by OC-5: `tc` reaches only assigned deals.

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
  - **Lane QS correction (2026-12-15, owner R6 ruling "a TC reaches only ASSIGNED deals").** The first text admitted an inactive coordinator row, a coordinator row of another tenant, and an ENDED assignment. Each arm now also requires `c.brokerage_id = current_user_brokerage_id()` and `c.is_active is not false`, and the assignment half requires `ta.brokerage_id = current_user_brokerage_id()` and `ta.ended_at is null`. That is exactly `readLiveAssignmentRows` / `resolveAssignedWork` in `lib/auth/agent-work-oversight.ts`: an inactive coordinator counts for nothing, and an ended row admits nobody. The broker expressions now sit at file lines 109 (USING) and 110 (WITH CHECK) for the checklist, 115 and 116 for lenders.
  - This is the rule `lib/auth/deal-work-ownership.ts` already applies in code.
  - LR52 (2026-12-07) counted 1 `tc` seat, 0 coordinator rows, 0 assignment rows and 0 deals with a coordinator. Today that seat reaches no checklist or lender row by its own session until a deal is assigned to it.
  - LR54 (2026-12-07) evaluated every USING and WITH CHECK expression of this file as a read-only `WHERE` clause on its own table. All seven parse and resolve their names on the live database. Read with no signed-in user, they admit 0 rows, including the 1 live `transaction_lenders` row. That parse proof was taken on the first text; the corrected arms name `transaction_assignments.ended_at`, which exists only once m1415 has run, so they parse only after m1415 (step 0 checks exactly that).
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
  - After a service write ENDS the seat's assignment on D (`ended_at = now()`, `coordinator_id` cleared), and again after its coordinator row is set `is_active = false`, the seat reads no checklist or lender row of D.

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

**Code waiting on this packet:** none now. m1350 was applied live on 2026-12-16 (ledger 20261216033949, round QZ evidence 02-applies.md §28) and the schema caches were regenerated from live (§57), so `contacts.isa_user_id` is in `scripts/schema-snapshot.ts`. The 3 register rows that waited here (`contactHelperAssignmentAction`, `resolveAssignedWork`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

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

**Code waiting on this packet:** none now. m1365 was applied live on 2026-12-16 (ledger 20261216034226, round QZ evidence 02-applies.md §31) and the schema caches were regenerated from live (§57), so `buyer_broker_agreements.location_id`, `buyer_broker_agreements.responsible_brokerage`, `listing_agreements.location_id`, `listing_agreements.responsible_brokerage`, `vendors.sponsor_location_id` are in `scripts/schema-snapshot.ts`. The 9 register rows that waited here (`agreementResponsibleOffice`, `createBBADraftAction`, `markAgreementSigned`, `readVendorSponsorOffices`, `recordVendorSponsorOffice`, `sendListingAgreementForSignatureAction`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

Verified 2026-12-07 by lane 159A1: `test:wave159-a1` ran 207 passed, 0 failed (`WAVE159_A1_PASS`), and 88 passed, 119 failed at base `77122101c`.

Until the owner runs this packet:
- an office broker reads none of a vendor's earnings, and is told why;
- a one-office tenant drafts, sends and records agreements exactly as before;
- a multi-office tenant's agreement is refused in words before anything is written or sent.

## Packet 11 — m1355: the full presentation is a registered composition (lane V, gate G159-08)

File: `supabase/migrations/m1355-the-full-presentation-is-a-registered-composition.sql` (lane 159V; section written by lane 159B from the file and LR70).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Why** (file lines 2–19). The whole pre-listing presentation — the approved chapter clips in deck order, the tenant's brand cards and a call to action — has a composition (`remotion/FullListingPresentation.tsx`) but no row in `remotion_compositions`. Until the row exists, nothing renders, nothing is charged and nothing is sent: both doors that would use it refuse first.

**BEFORE readback.** LIVE READ LR70 2026-12-07T20:57:53Z (counts and catalog only):
```sql
SELECT count(*) FROM public.remotion_compositions WHERE composition_id = 'FullListingPresentation';   -- 0
SELECT count(*) FROM public.remotion_compositions;                                                   -- 34
SELECT count(*) FROM public.remotion_compositions WHERE composition_id = 'VideoCoverThumb';          -- 1 (the thumbnail it names)
SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conrelid = 'public.remotion_compositions'::regclass AND contype IN ('c','p');
-- category CHECK admits 'presentation'; orientation CHECK admits 'horizontal'; PRIMARY KEY (composition_id)
```
All 19 columns the INSERT names exist (LR70). STOP if the first count is not 0 or a CHECK no longer admits the two values.

**The change** (cited; file lines 20–35). One INSERT of the `FullListingPresentation` row: 1920×1080, 30 fps, `duration_frames` 16530 (the CAP: 540 s of body plus 11 s of cards, mirrored in `lib/remotion/composition-geometry.ts` and `remotion/Root.tsx`), `tier_access` `{solo_agent}` like `ListingSectionReel`, no stock bookends, thumbnail `VideoCoverThumb`. `ON CONFLICT (composition_id) DO UPDATE` re-activates it if a row appears first. It adds no column, table or function, so no code is registered under the schema register.

**AFTER readback.**
```sql
SELECT composition_id, category, orientation, duration_frames, is_active, thumbnail_composition_id
  FROM public.remotion_compositions WHERE composition_id = 'FullListingPresentation';   -- 1 row: presentation, horizontal, 16530, true, VideoCoverThumb
SELECT count(*) FROM public.remotion_compositions;                                      -- 35
```
- **Positive:** the row reads back as above, and queueing a full presentation for a test listing whose chapters are approved returns `queued: true` (one render row, `render_status` queued).
- **Negative:** queueing for a listing with an unapproved chapter still returns `state: refused` with the planner's reasons. The planner, not the registry, decides what is assembled. A second queue for the same presentation finds the first render and does not add another.

**Rollback** (exact inverse; nothing else writes this row):
```sql
DELETE FROM public.remotion_compositions WHERE composition_id = 'FullListingPresentation';
```
Both doors then refuse again, exactly as today.

**Code that waits on this row (not on schema):**

| File | Exported function | What it does before the row exists |
|---|---|---|
| `app/api/internal/remotion/render-composition/route.ts` | `POST` | Throws `composition_not_registered` before any provider call (line 126). |
| `lib/video/playable-video.ts` | `queueFullPresentation` | Reads the registry row before queueing and returns `state: "owner_held"` with "its composition is not registered (owner SQL packet m1355). Nothing was queued." (lines 621–624). |

## Packet 12 — m1360: an e-mail handed to the provider is not a delivery (lane K2)

File: `supabase/migrations/m1360-an-email-handed-to-the-provider-is-not-a-delivery.sql` (lane 159K2; section written by lane 159B from the file and LR71).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Why** (file lines 3–27). The campaign sender used to store the number of messages the mail provider ACCEPTED in `email_campaigns.delivered_count`, and the Command Center read `delivered_count > 0` as "Delivered". The sender no longer writes it. `delivered_count` is now written only from the provider's own delivery events. The accepted number is derived from the outcome ledger and stored nowhere. This packet gives it its own column.

**BEFORE readback.** The file's BEFORE (lines 29–35). LIVE READ LR71 2026-12-07T20:57:55Z:
- `email_campaigns` has `delivered_count`, `recipient_count`, `status` and `brokerage_id`, and **no** `accepted_count`;
- 0 campaigns, 0 sent, 0 campaign claims in `outcome_reconciliations`;
- the CHECK is not present.

So the backfill touches 0 rows today. STOP if `accepted_count` already exists.

**The change** (cited; one transaction, lines 37–60):
1. Lines 40–46: a nullable `accepted_count integer`, a CHECK that it is NULL or ≥ 0, and a column comment. NULL means "not recorded", never zero.
2. Lines 48–58: backfill from the ledger, one claim per accepted message, same tenant only. A campaign with no claim keeps NULL.

**AFTER readback.** The file's AFTER (lines 62–74): the column is integer, nullable, with no default; the CHECK text reads back.
- **Positive:** `delivered_exceeds_ledger` is 0 — no campaign claims more confirmed deliveries than the ledger holds claims for it.
- **Negative:** inside `BEGIN … ROLLBACK`, `UPDATE public.email_campaigns SET accepted_count = -1 WHERE id = '<test campaign>'` is refused by `email_campaigns_accepted_count_nonnegative` (23514).

**Rollback** (cited): the file's ROLLBACK (lines 76–82, commented) drops the CHECK and the column. Only the backfill is lost, and the ledger can recompute it.

No code names `accepted_count` today (the guard's §B scan finds no use), so no row is registered. After the owner applies it and the integrator regenerates `scripts/schema-snapshot.ts`, the sender may write `accepted_count: sent` (file lines 24–27).

## Packet 13 — m1373: a user cannot rewrite their own role, tenant or office (lane 159B, review finding A, P0)

File: `supabase/migrations/m1373-a-user-cannot-rewrite-their-own-role-tenant-or-office.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** first of the reach packets. It depends on nothing. The code change it needs (the invitation re-send, below) is in the same commit as the packet.

**What is open today** (LIVE READS LR61 2026-12-07T20:16:24Z, LR62 20:17:18Z, LR63 20:17:37Z, LR73 20:58:37Z, LR79 21:03:23Z, LR90 21:44:03Z):
1. Policy "Users can update own row" is PERMISSIVE UPDATE for `authenticated`, USING and WITH CHECK `id = auth.uid()`. Both `authenticated` and `anon` hold table-level INSERT, UPDATE, DELETE and TRUNCATE (ACL `arwdDxtm`), and there is no trigger on `public.users`. So any signed-in user can `PATCH /rest/v1/users?id=eq.<self>` and make themselves platform staff (`platform_role`), change `user_type`, or move their own tenant, office or team.
2. Policy "Users can insert own row" (INSERT, `id = auth.uid()`): a user whose row is absent inserts it with any role and tenant.
3. `repoint_user_identity(p_from, p_to)` is SECURITY DEFINER, and EXECUTE is granted to `anon` and `authenticated` (LR62). It copies one users row onto another id, repoints every foreign key and deletes the original: any caller can take over any identity.
4. `handle_new_auth_user()` (AFTER INSERT ON `auth.users`) seeds `brokerage_id` and `user_type` from `raw_user_meta_data`. The PUBLIC sign-up endpoint lets the person set that, so a sign-up can name its own tenant and role, and the default type was `agent`.

**The end-user test, and why it is not `current_user` alone.** The trigger treats a statement as an end user's when `current_user` is `authenticated`/`anon` **or** the PostgREST JWT role claim is `authenticated`/`anon`.
- Inside a SECURITY DEFINER function `current_user` is the owner (`postgres`), so a `current_user`-only test would let every definer rpc an end user can call rewrite these columns for them. The claim half refuses that.
- service_role passes (every server door built on `lib/supabase/service.ts`), and so do pg_cron, the SQL editor and GoTrue (no claim).
- The public functions whose bodies write `public.users` today (LR62) are:
  - `repoint_user_identity` — closed to end users by step 4;
  - `handle_new_auth_user` — runs under GoTrue with no claim, so it passes;
  - the invoker self-tests `assert_cross_tenant_read_isolation` and `assert_tenant_isolation`. Their users INSERTs run before they set any claim (LR68 20:55:37Z), so the owner can still run them from the SQL editor.

**The column split** (the packet's `privileged` array and its `GRANT UPDATE (…)` list are the only copies; `scripts/wave159-b-guard.ts` §F checks the two are disjoint and together are exactly the 29 columns in `scripts/schema-snapshot.ts`):

| Privileged — the server only (18) | Why |
|---|---|
| `id`, `created_at`, `created_by` | Identity and provenance never change. |
| `email` | Identity. It changes through Supabase Auth (`auth.users`), and `users_email_key` is unique (LR65); the server's `repoint_user_identity` is the door. |
| `username`, `password_hash` | A unique login handle (`users_username_key`) and a credential. |
| `user_type`, `role` | The seat's role — the tenant roster (CLAUDE.md §4). |
| `platform_role` | Platform staff. |
| `brokerage_id`, `brokerage` | The tenant (CLAUDE.md §4: tenant comes from the session, never from the user). |
| `location_id` | The office — OC-2 office scope reads it. |
| `team_id` | The team — a team lead's board reads it. |
| `status` | Suspension and deactivation. |
| `deleted_at` | A deleted seat must not undelete itself. |
| `is_contact`, `contact_type`, `contact_persona` | Whether the seat is a client. Portal and staff reach both read it. |

| Self-service — the person, through the existing policy (11) | Why |
|---|---|
| `first_name`, `last_name`, `email_signature`, `personal_website_url`, `presentation_take`, `assistant_wake_name` | The person's own name and presentation. |
| `phone` | The person's own number. **Decision:** it stays self-service, because the person must be able to correct it, and SQL cannot tell a correction from a redirect. **Code-side constraint for lane E1** (not blocked in SQL): the whisper bridge dials `users.phone` (lane R), and `lib/voice/text-command.ts:69` resolveStaffByPhone authenticates an inbound text command by matching `users.phone`, first match wins. A staff seat that sets its phone to another staff member's number would take that member's text commands. Both doors must refuse an ambiguous match and dial or trust only a verified number. |
| `communication_preferences`, `predictive_auto_send_opt_out` | The person's own preferences, including opting themselves out of a feature. |
| `updated_at`, `last_dashboard_visit_at` | Timestamps the person's own edits and visits set. |

**BEFORE readback** (file lines 35–40; STOP if any differs):
```sql
SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND NOT tgisinternal;          -- 0
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'users' ORDER BY 1;  -- 3 rows
SELECT has_table_privilege('anon', 'public.users', 'UPDATE'), has_table_privilege('authenticated', 'public.users', 'UPDATE'),
       has_function_privilege('anon', 'public.repoint_user_identity(uuid, uuid)', 'EXECUTE');           -- t, t, t
SELECT count(*) FROM public.users WHERE platform_role IS NOT NULL;                                      -- 3 (LR66)
```
Rows this packet changes: 0. The `handle_new_auth_user` replacement affects only future sign-ups.

**The change** (cited; one transaction, file lines 42–148):
1. Lines 45–76: `users_privileged_columns_are_server_only()`, BEFORE INSERT OR UPDATE. For an end user it refuses any INSERT and any CHANGE of a privileged column (42501, with words). A write that carries the same value passes.
2. Lines 80–82: revoke table-level INSERT, UPDATE, DELETE and TRUNCATE from `anon` and `authenticated`, then grant UPDATE back to `authenticated` on the 11 self-service columns by name. A column REVOKE alone does nothing while the table-level grant stands, because the table grant covers every column. The trigger is the rule; the grants are defence in depth.
3. Line 85: drop "Users can insert own row". No end-user insert path exists in the code (census below).
4. Lines 88–89: `repoint_user_identity` executes for `service_role` only.
5. Lines 97–146: `handle_new_auth_user()` seeds `brokerage_id` and `user_type` only from `raw_app_meta_data`, which only the service role can set. A seat no server door has typed yet is seeded as `contact` with no tenant, never `agent`. LR90 shows `users.user_type` is NOT NULL with no default, so the trigger must name a value. On conflict the existing tenant wins (`COALESCE(public.users.brokerage_id, EXCLUDED.brokerage_id)`).

The LR79 text this replaces, quoted in full so the rollback is exact:
```sql
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  meta_full_name text;
  parsed_first   text;
  parsed_last    text;
BEGIN
  meta_full_name := COALESCE(
    NEW.raw_user_meta_data->>'full_name',
    NEW.raw_user_meta_data->>'name',
    NULLIF(TRIM(BOTH ' ' FROM
      COALESCE(NEW.raw_user_meta_data->>'first_name','') ||
      ' ' ||
      COALESCE(NEW.raw_user_meta_data->>'last_name','')
    ), '')
  );
  parsed_first := COALESCE(
    NEW.raw_user_meta_data->>'first_name',
    split_part(COALESCE(meta_full_name, ''), ' ', 1)
  );
  parsed_last := COALESCE(
    NEW.raw_user_meta_data->>'last_name',
    NULLIF(
      regexp_replace(COALESCE(meta_full_name, ''), '^\S+\s*', ''),
      ''
    )
  );
  INSERT INTO public.users (
    id, email, first_name, last_name, brokerage_id, user_type, is_contact, created_at, updated_at
  ) VALUES (
    NEW.id, NEW.email,
    COALESCE(NULLIF(parsed_first, ''), ''), COALESCE(NULLIF(parsed_last, ''), ''),
    NULLIF(NEW.raw_user_meta_data->>'brokerage_id', '')::uuid,
    COALESCE(NEW.raw_user_meta_data->>'user_type', 'agent'),
    false, NOW(), NOW()
  )
  ON CONFLICT (id) DO UPDATE SET
    email        = EXCLUDED.email,
    first_name   = COALESCE(NULLIF(EXCLUDED.first_name, ''), public.users.first_name),
    last_name    = COALESCE(NULLIF(EXCLUDED.last_name, ''),  public.users.last_name),
    brokerage_id = COALESCE(EXCLUDED.brokerage_id, public.users.brokerage_id),
    user_type    = COALESCE(public.users.user_type, EXCLUDED.user_type),
    updated_at   = NOW();
  RETURN NEW;
END;
$function$
```

**The invite census** (why step 5 breaks no invite). Every door that creates an auth user, and who writes the users row:

| Door | Writes the users row? |
|---|---|
| `lib/kernel/users.ts` inviteUser (`inviteUserByEmail` at line 1017) and the bulk door (line 1418) | Yes, on the service client, right after the invite. |
| `lib/kernel/users.ts` redispatchInvitation (line 1211) | **Changed in this pass.** It leaned on the metadata seed. It now writes `user_type`, `role`, `brokerage_id` and `team_id` itself on the service client, only onto a row with no tenant and no platform role (`.is("brokerage_id", null).is("platform_role", null)`). A refused write is reported and returned as "Sent, but the member's user row was refused". Callers: `app/actions/admin/invitations.ts:151` (tenant from the session) and `app/actions/superadmin/tenant-users.ts:397`. |
| `app/actions/superadmin/platform-staff.ts:92` | Yes, on the service client. |
| `lib/auth/provision-isa-actor.ts:51` (`createUser`) | Yes, on the service client. |
| `app/actions/demo-auth.ts:190` (`signUp`) | Yes: provisionDemoProfile on the service client. |
| `app/actions/vendor-invite.ts:232` | At acceptance (acceptVendorInvitation, service client). Until the vendor accepts, the row reads `contact` with no tenant. That is safe: the auth callback honours `next` first, and the accept flow refuses only a tenant mismatch. |
| `app/actions/admin/create-subscriber.ts:271` | Re-invites a seat whose row is already written; its metadata seed becomes moot. |
| `app/login/page.tsx:167`, `app/portal/login/page.tsx:42`, `lib/portal/portal-invite-core.ts:257` (`signInWithOtp`) | A self-created account is a `contact` with no tenant until a server door types it. |
| `lib/assets/screenshot-capture.ts:796` (`generateLink`) | An existing demo owner; it creates nobody. |

**AFTER readback** (file lines 150–165):
```sql
SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.users'::regclass AND NOT tgisinternal;   -- users_privileged_columns_are_server_only
SELECT has_table_privilege('anon', 'public.users', 'UPDATE'), has_table_privilege('authenticated', 'public.users', 'UPDATE'),
       has_column_privilege('authenticated', 'public.users', 'first_name', 'UPDATE'),
       has_column_privilege('authenticated', 'public.users', 'platform_role', 'UPDATE'),
       has_function_privilege('anon', 'public.repoint_user_identity(uuid, uuid)', 'EXECUTE');  -- f, f, t, f, f
```
Run the rest as the owner, inside `BEGIN … ROLLBACK`. For a signed-in test user: `SET LOCAL ROLE authenticated`, then `set_config('request.jwt.claims', '{"sub":"<id>","role":"authenticated"}', true)`.
- **Positive:** a signed-in test user's `UPDATE public.users SET first_name = first_name WHERE id = '<self>'` updates 1 row.
- **Positive:** as `service_role`, `UPDATE … SET status = status, team_id = team_id` updates 1 row.
- **Positive:** an admin invite of a new test e-mail through the product (Users › Invite) yields the invited type and the tenant.
- **Negative:** the same signed-in user's `UPDATE public.users SET user_type = 'admin' WHERE id = '<self>'` is refused 42501.
- **Negative:** `SELECT public.repoint_user_identity('<a>', '<b>')` as `authenticated` is refused 42501.
- **Negative:** a public sign-up of a new test e-mail sending `data: {user_type: 'admin', brokerage_id: '<a tenant>'}` yields `contact, NULL`.

**Rollback** (file lines 167–177, exact inverse): drop the trigger and its function; revoke the 11 column grants; grant INSERT, UPDATE, DELETE and TRUNCATE back to `anon` and `authenticated`; recreate "Users can insert own row"; grant EXECUTE on `repoint_user_identity` back to PUBLIC, `anon` and `authenticated`; re-run the LR79 `handle_new_auth_user` text quoted above.

**Session-client writers of these columns:**

| File | Function | Columns | Client | Once applied |
|---|---|---|---|---|
| (none) | — | — | — | The census (`scripts/wave159-b-guard.ts` §F) finds 0 end-user session writes of a privileged `users` column. |
| `app/actions/user-profile.ts` (lines 26, 98, 227, 243) | profile actions | self-service only | act-as seam (`resolveWriteContext().db`) | Unaffected. |
| `app/actions/agent-settings.ts:93`, `app/actions/settings/reputation-preferences.ts:58` | settings | `assistant_wake_name`, preferences | session | Unaffected. |
| `app/api/agent/update-video-profile/route.ts:76` | `POST` | `users.elevenlabs_voice_id` | session | That column is ABSENT live, and the write is best-effort today (incidental finding, listed OPEN below). |

**Code waiting on this packet:** none. The packet adds no column; its new functions are named by no code.

**Open code-side finding (P0, needs a lane, not SQL):** `lib/identity/get-agent-context.ts:141` and `:150`, and `lib/auth/useAuth.ts:121` and `:202`, fall back to the auth user's `user_metadata` for `user_type` and `brokerage_id` when the users row lacks them. The person can write `user_metadata` themselves (`auth.updateUser`). This packet stops the ROW from being rewritten, but those readers would still trust a self-written claim. They must read only the users row (or `app_metadata`) and fail closed.

## Packet 14 — m1374: an agent cannot rewrite their own split, fees, team or office (lane 159B, review finding B, P0)

File: `supabase/migrations/m1374-an-agent-cannot-rewrite-their-own-split-fees-team-or-office.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** after m1373 (same end-user test; either order works, but m1373 first closes the row the agents row hangs off).

**What is open today** (LIVE READS LR61 2026-12-07T20:16:24Z, LR65 20:54:55Z, LR66 20:55:17Z, LR73 20:58:37Z):
1. Policy `agents_update_own` is PERMISSIVE UPDATE, roles `public`, USING and WITH CHECK `user_id = auth.uid()`. `authenticated` and `anon` hold table-level INSERT, UPDATE, DELETE and TRUNCATE. The only triggers are:
   - `agents_gamification_points_server_only`, which guards `gamification_points` alone and lets any statement with `auth.uid()` NULL through;
   - `agents_start_date_from_agreement`, which validates `start_date`.

   So an agent can set their own `commission_split`, every fee, `team_id`, `location_id`, `brokerage_id` and `is_active`.
2. Policy `agents_insert_own` (INSERT, `user_id = auth.uid()`) with `agents_user_id_key` UNIQUE (LR65): any signed-in user with no agents row can insert ONE, naming any tenant and any split. LR66 counts 18 of 23 live users with no agents row, among them 4 contact seats and 4 vendor seats.

**The end-user test** is m1373's, for the same reason. The public functions whose bodies write `public.agents` (LR62, LR67):
- `award_agent_points` and `award_agent_points_once`: SECURITY DEFINER, EXECUTE for `service_role` only, reached from `lib/gamification/award-points.ts` on the service client — claim `service_role`, so they pass;
- the invoker self-test `assert_cross_tenant_read_isolation`, which inserts before it sets any claim (LR68).

**The column split** (the packet's `privileged` array and `GRANT UPDATE (…)` list are the only copies; together exactly the 59 columns in the snapshot):

| Privileged — the brokerage's door only (43) | Why |
|---|---|
| `id`, `user_id`, `created_at` | Identity, and the one link to the seat (`agents_user_id_key`). |
| `brokerage_id`, `team_id`, `location_id` | Tenant, team and office — reach. |
| `is_active`, `onboarding_status` | Activation is the brokerage's certification (certifyAgent). |
| `commission_split`, `transaction_fee`, `desk_fee`, `technology_fee`, `eo_insurance_fee`, `royalty_percent` | The money terms of the agent's agreement. |
| `fees_autopay_enabled` | **Decision: privileged.** No code writes it (census: 0 writers in `app/`, `lib/`, `components/`). It tells the brokerage whether to charge the agent's saved card automatically, which is a payment instruction. An agent choosing autopay is legitimate, but that choice must come through a server door that records consent, and none exists yet. |
| `default_payment_method_id`, `stripe_customer_id` | Payment identity, written by the billing door. A self-set customer id points billing at another customer. |
| `anniversary_date`, `start_date`, `start_date_source` | Cap-year anchors: the cap resolver reads them. |
| `career_tier`, `tier_updated_at` | The tier the career-tier door sets; it drives plan terms. |
| `gamification_points`, `ytd_gci`, `ytd_transactions`, `total_sales_lifetime`, `listings_active`, `transactions_ytd` | Production and points computed by the server; leaderboards and tiers read them. |
| `ethics_completed_at`, `ethics_due_date`, `ce_hours_required`, `ce_hours_completed`, `ce_cycle_end_date` | Compliance records. A self-set completion is a false compliance record. |
| `covering_agent_id`, `coverage_until` | Who covers the agent's work — reach to their contacts. |
| `conv_ai_agent_id`, `voice_id`, `avatar_id`, `assistant_voice_id`, `assistant_avatar_id`, `prospect_voice_id`, `voice_preference` | Provider resources bound to paid accounts and recorded voice consent, written by the voice and avatar doors. |
| `public_slug` | The agent's public address, unique (`agents_public_slug_key`). A self-set slug can take another agent's page address. |

| Self-service — the agent, through `agents_update_own` (16) | Why |
|---|---|
| `bio`, `profile_image_url`, `photo_url`, `languages`, `specializations`, `years_experience` | The agent's own profile. |
| `phone_mobile`, `phone_office` | The agent's own numbers (the same E1 constraint as `users.phone` applies to text-command's second door, `lib/voice/text-command.ts:91`). |
| `license_number`, `license_state`, `license_expiry` | The agent's own license details, entered in onboarding (`app/actions/onboarding/license.ts:369`, session client). Verification lives in `license_verifications`, not here. |
| `widget_embed_enabled`, `widget_position`, `direct_mail_size_prefs`, `notification_preferences` | The agent's own display and notification preferences. |
| `updated_at` | Timestamp. |

**BEFORE readback** (file lines 26–29; STOP if any differs):
```sql
SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.agents'::regclass AND NOT tgisinternal ORDER BY 1;   -- 2 rows
SELECT policyname, cmd FROM pg_policies WHERE schemaname = 'public' AND tablename = 'agents' ORDER BY 1;     -- 4 rows
SELECT has_table_privilege('anon', 'public.agents', 'UPDATE'), has_table_privilege('authenticated', 'public.agents', 'INSERT');  -- t, t
```
Rows this packet changes: 0.

**The change** (cited; one transaction, file lines 31–75):
1. Lines 33–64: `agents_privileged_columns_are_server_only()`, BEFORE INSERT OR UPDATE. For an end user it refuses any INSERT and any CHANGE of a privileged column (42501). A write of the same value passes.
2. Lines 68–70: revoke the table-level write grants from `anon` and `authenticated`; grant UPDATE back on the 16 self-service columns.
3. Line 73: drop `agents_insert_own`. Both agents INSERTs in the code run on the service client.

**AFTER readback** (file lines 77–87):
```sql
SELECT tgname FROM pg_trigger WHERE tgrelid = 'public.agents'::regclass AND NOT tgisinternal ORDER BY 1;     -- 3 rows
SELECT has_table_privilege('authenticated', 'public.agents', 'INSERT'),
       has_column_privilege('authenticated', 'public.agents', 'bio', 'UPDATE'),
       has_column_privilege('authenticated', 'public.agents', 'commission_split', 'UPDATE'),
       has_table_privilege('anon', 'public.agents', 'UPDATE');                                                 -- f, t, f, f
```
- **Positive:** a signed-in test agent's `UPDATE public.agents SET bio = bio WHERE user_id = '<self>'` updates 1 row.
- **Positive:** as `service_role`, `UPDATE … SET commission_split = commission_split` updates 1 row.
- **Negative:** the same test agent's `UPDATE public.agents SET commission_split = 100 WHERE user_id = '<self>'` is refused 42501.
- **Negative:** a signed-in contact seat with no agents row: `INSERT INTO public.agents (user_id, brokerage_id) VALUES ('<seat>', '<any>')` is refused 42501.

**Rollback** (file lines 89–96, exact inverse): drop the trigger and function; revoke the 16 column grants; grant the table-level writes back to `anon` and `authenticated`; recreate `agents_insert_own`.

**Session-client writers of these columns:**

| File | Function | Columns | Client | Once applied |
|---|---|---|---|---|
| `app/actions/ai-agent-onboarding.ts` | `certifyAgent` | `is_active`, `onboarding_status` | was the session client; **moved to the service client** behind its existing gate (commit 317974fb0) | Unaffected. |
| `app/actions/onboarding/license.ts:369` | license step | `license_number`, `license_state`, `license_expiry` (self-service) | session | Unaffected. |
| (none other) | — | — | — | The census finds 0 remaining end-user session writes of a privileged `agents` column. |

**Code waiting on this packet:** none (no column added).

## Packet 15 — m1375: a contact is reached by assignment and by office, not by seat type (lane 159B, review finding C, P1; OC-5 and OC-2)

File: `supabase/migrations/m1375-contacts-reach-follows-assignment-and-office.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order: after m1349 (Packet 3).** The packet's step 0 (file lines 30–40) refuses the whole packet, changing nothing, while any owner of record lacks a tenant leadership grant. So a tenant owner is never narrowed to one office for want of the grant row. It does not use m1350 (`contacts.isa_user_id`). A human ISA has no contacts policy today and gets none here; that fails closed, and the ISA's doors read through the service client.

**Which existing packet covers contacts?** None of R-1…R-8 touches `public.contacts` (R-3 and m1348 are deal tables; R-7 says office scope has no packet). This packet is the one.

**What is open today** (LIVE READ LR69 2026-12-07T20:55:45Z):
- `tc_read_brokerage_contacts` admits a seat typed `tc` / `transaction_coordinator` to EVERY contact of its tenant. **OC-5:** a coordinator (and a human ISA) reaches only what it is assigned.
- `broker_read_brokerage_contacts`, `broker_update_brokerage_contacts` and `broker_delete_brokerage_contacts` admit a seat typed `broker` / `broker_owner` to the whole tenant. **OC-2:** an owner reaches the whole tenant only on recorded owner-of-record evidence; an office broker reaches its own office.
- `agent_update_own_contacts` is fine and is not touched.

**The rule is the code's.** For a broker or broker_owner seat of the contact's tenant, the packet's `broker_office_reaches_contact()` (file lines 44–88) admits the contact when ANY of these holds; everything else, and any missing fact, is no row:
- (a) the tenant has fewer than two active offices;
- (b) the seat holds an active tenant leadership grant (m1349);
- (c) the contact is the seat's own work;
- (d) the contact's office is one the seat holds. The office is the contact's own office, else its team's office, else its agent's office. The seat holds it by an office grant, as its managing broker, or as its own `users.location_id`;
- (e) the contact's team is one the seat leads or holds a team grant for.

This is the rule `lib/kernel/resolve-user-office.ts` resolveRecordGateScope / resolveHierarchyScope / resolveRecordOffice / recordInScope apply in code (asked by `lib/auth/contact-access.ts`). The coordinator arm is `contacts.tc_user_id = auth.uid()`, the column `lib/auth/agent-work-oversight.ts` resolveAssignedWork reads.

**BEFORE readback.** Record the four policies' text and expect it to equal the LR69 text quoted in the file's rollback (lines 117–129):
```sql
SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'contacts'
   AND policyname IN ('tc_read_brokerage_contacts','broker_read_brokerage_contacts','broker_update_brokerage_contacts','broker_delete_brokerage_contacts');
SELECT count(*) FROM pg_proc WHERE proname = 'broker_office_reaches_contact';   -- 0
```
STOP if the text differs. Rows this packet changes: 0 (policies and one function only).

**The change** (cited): step 0 (lines 30–40); the helper, SECURITY DEFINER with a pinned `search_path`, EXECUTE for `authenticated` and `service_role` only (lines 44–88); `tc_read_brokerage_contacts` gains `tc_user_id = auth.uid()` (lines 91–92); the three broker policies become the helper (lines 95–101). The UPDATE policy gains a WITH CHECK, so a broker cannot move a contact out of its reach either.

**AFTER readback** (file lines 105–113). Run as the owner, inside `BEGIN … ROLLBACK`:
- **Positive:** a single-office test tenant's broker reads every contact of the tenant.
- **Positive:** a coordinator seat reads exactly 1 contact after a service write assigns it one (`tc_user_id`).
- **Positive:** a broker_owner seat reads office B's contact after its tenant leadership grant row is written.
- **Negative (OC-5):** the same coordinator with no contact assigned reads 0 rows.
- **Negative (OC-2):** in a two-office test tenant, a broker pinned to office A reads office B's contact: 0 rows.
- **Negative (OC-2, m1349):** a seat typed broker_owner WITHOUT a recorded tenant leadership grant, pinned to office A, reads office B's contact: 0 rows (own office only).

**Rollback** (file lines 115–131, exact inverse): restores the LR69 text of all four policies. `broker_update_brokerage_contacts` is dropped and recreated, because `ALTER POLICY` cannot remove a WITH CHECK. Then the helper is dropped.

**What the code sees once applied.** The contact doors already gate on the same rule in code before they read or write (`lib/auth/contact-access.ts`), so an out-of-reach request is refused in words before the query. A session-client read by a coordinator or office broker that skipped the gate would now return only in-reach rows, and an update outside reach matches 0 rows. Row security does not raise an error; the doors that write contacts count what came back (CLAUDE.md §3).

**Code waiting on this packet:** none (no column is added; the helper is named by no code).

## Packet 16 — m1376: a vendor row is changed only by tenant staff (lane 159B, review finding R2E-01, P0)

File: `supabase/migrations/m1376-a-vendor-row-is-changed-only-by-tenant-staff.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** any time; it depends on no other packet. With m1365 it composes either way: `vendors.sponsor_location_id` is in neither list here, so once the table-level grant is gone it is granted to no end user, whichever lands first.

**What is open today** (LIVE READS LR72 2026-12-07T20:58:06Z, LR73 20:58:37Z, LR82 21:13:25Z, LR83 21:15:44Z, LR84 21:16:15Z, LR86 21:17:03Z):
1. `vendors_tenant_update` (UPDATE, roles `public`, USING and WITH CHECK `brokerage_id = current_user_brokerage_id()`) and `vendors_tenant_delete` (DELETE, same USING) carry no seat predicate. `vendors_tenant_insert` does carry `is_tenant_staff_seat()`.
2. `authenticated` and `anon` hold table-level INSERT, UPDATE, DELETE and TRUNCATE, so column UPDATE on all 29 columns (LR83). RLS is enabled and not forced.
3. There is no trigger on `public.vendors`, and no public function writes it (LR82).

**Consequence:** a vendor seat PATCHes its OWN row to the paid tenant-wide `access_level`. `vendor_has_contact_access()` then returns true for every contact of the tenant, and `listVendorAssignedContactsAction` (`app/actions/vendor-contact-access.ts`) lists up to 500 contacts with name, e-mail and phone. Any seat of the tenant, a client-portal seat included, can do the same for any vendor, flip a paid placement, re-categorise a vendor as a lender (a role change, CLAUDE.md §4), or delete it. This breaks the owner ruling that a vendor sees only its assigned contacts.

**`is_tenant_staff_seat()`** (LR86) admits `users.user_type` IN agent, isa, tc, team_lead, broker, broker_admin, broker_owner, admin, compliance_officer, title_agent, support, superadmin. It does not admit vendor or contact seats. (`title_agent` left the CHECK in m307 and no live row is `superadmin`: both are dead arms, not widened here.)

**Decision — does a vendor keep UPDATE on its own profile? No, not through REST.** No code path lets a vendor seat edit its vendors row (census below: 19 writers, none a vendor's session). The vendor's self-described profile lives in `vendor_marketplace_profiles`. A vendor-profile editor, when one is built, is a server door.

**The column split** (the packet's `privileged` array and `GRANT UPDATE (…)` list are the only copies; together exactly the 29 snapshot columns):

| Privileged — the vendor door on the service role only (19) | Why |
|---|---|
| `id`, `created_at` | Identity. |
| `brokerage_id` | The tenant. |
| `category` | A lender or title agent is a vendor category (CLAUDE.md §4), so a self-set category is a role change. Staff still NAME it when creating a vendor (INSERT grant; the insert policy pins the tenant). |
| `access_level`, `access_expires_at` | Decides contact reach (`vendor_has_contact_access()`); the paid level is billed. |
| `status` | Active or suspended — reach. |
| `ai_verification_score`, `verification_flags`, `verified_at`, `verified_by`, `compliance_credentials` | Verification and compliance evidence, written by the verification doors. |
| `invited_by_user_id`, `invited_by_team_id`, `team_id` | Sponsorship and team: office/team reach (OC-10). |
| `platform_vendor_id` | The link to the platform marketplace record. |
| `preferred`, `display_priority`, `visible_in_portal` | Paid placement (`lib/vendors/premium-placement.ts`). |

| Self-service — tenant staff curation (10) | Why |
|---|---|
| `name`, `email`, `phone`, `website` | The directory entry staff keep. |
| `rating`, `notes` | Staff's own assessment (the agent-side rating rollup writes `rating`). |
| `estimated_turnaround_days`, `audience_tags`, `stage_tags` | Staff's matching hints. |
| `updated_at` | Timestamp. |

**BEFORE readback** (file lines 32–38; STOP if any differs):
```sql
SELECT count(*) FROM pg_trigger WHERE tgrelid = 'public.vendors'::regclass AND NOT tgisinternal;                       -- 0
SELECT policyname, cmd, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendors' ORDER BY 1;          -- 4 rows (LR84)
SELECT has_column_privilege('authenticated', 'public.vendors', 'access_level', 'UPDATE'),
       has_column_privilege('anon', 'public.vendors', 'access_level', 'UPDATE');                                     -- t, t
SELECT access_level, count(*) FROM public.vendors GROUP BY 1;                                                         -- transaction_only 1 (LR75)
```
Rows this packet changes: **0**. It changes policies and grants and adds a trigger; it writes no row.

**The change** (cited; one transaction, file lines 40–86):
1. Lines 42–69: `vendors_privileged_columns_are_server_only()`, BEFORE UPDATE, with the m1373 end-user test. It refuses an end user's CHANGE of a privileged column (42501); the same value passes.
2. Lines 72–76: UPDATE and DELETE require `is_tenant_staff_seat()` of the vendor's tenant, exactly as INSERT already does.
3. Lines 81–84: revoke the table-level writes from `anon`, and INSERT, UPDATE and TRUNCATE from `authenticated`. Then grant back UPDATE on the 10 curation columns and INSERT on those plus `category` and `brokerage_id`. `access_level` and `status` then take their defaults on a staff insert (`transaction_only`, `active`, LR83).

**AFTER readback** (file lines 88–99):
```sql
SELECT policyname, qual FROM pg_policies WHERE schemaname = 'public' AND tablename = 'vendors' AND cmd IN ('UPDATE','DELETE');  -- both name is_tenant_staff_seat()
SELECT has_column_privilege('authenticated', 'public.vendors', 'access_level', 'UPDATE'),
       has_column_privilege('authenticated', 'public.vendors', 'notes', 'UPDATE'),
       has_table_privilege('anon', 'public.vendors', 'UPDATE');                                                      -- f, t, f
```
- **Positive:** a test agent of the vendor's tenant: `UPDATE public.vendors SET notes = notes WHERE id = '<test vendor>'` updates 1 row.
- **Positive:** as `service_role`: `UPDATE … SET access_level = access_level` updates 1 row (`setVendorAccessLevelAction` keeps working).
- **Negative:** the vendor's own seat: `UPDATE public.vendors SET access_level = 'brokerage_full_access' WHERE id = '<its vendor>'` is refused 42501.
- **Negative:** the vendor's own seat: `UPDATE … SET notes = 'x'` matches 0 rows (not staff).
- **Negative:** a test agent: `UPDATE … SET preferred = true` is refused 42501.
- **Negative:** a client-portal seat: `DELETE FROM public.vendors WHERE id = '<test vendor>' RETURNING id` returns 0 rows.

**Rollback** (file lines 101–111, exact inverse): drop the trigger and function; restore the two LR84 policies; revoke the column grants; grant the table-level writes back to `anon` and `authenticated`.

**Session-client writers of these columns:**

| File | Function | Columns | Client | Once applied |
|---|---|---|---|---|
| (none) | — | — | — | 0 end-user session writes of a privileged `vendors` column. |
| `app/actions/vendor-contact-access.ts:436` | `setVendorAccessLevelAction` | `access_level` | service | Unaffected. |
| `app/actions/vendor-verification.ts` (43, 61, 111, 226, 278), `lib/kernel/vendor-verification.ts:160`, `lib/kernel/vendor-doc-compliance.ts` (146, 161) | verification doors | verification and status columns | service (direct or passed by a service caller) | Unaffected. |
| `lib/vendors/premium-placement.ts` (360, 446) | placement | `preferred`, `display_priority`, `visible_in_portal` | service | Unaffected. |
| `app/actions/vendor-invite.ts` (56, 499) | invite / link | `invited_by_*`, `platform_vendor_id` | service | Unaffected. |
| `lib/vendors/vendor-scope.ts:295` | `recordVendorSponsorOffice` | `sponsor_location_id` (m1365) | service | Unaffected. |
| `lib/vendor-marketplace/vendor-ratings.ts:104` | rating rollup | `rating` (curation) | passed in by the caller | Unaffected (not a privileged column). |
| `lib/kernel/vendors.ts` (433, 504), `app/actions/business-card/business-card-actions.ts:446`, `lib/ai-isa/user-type-tools.ts:228` | create / patch | curation columns, plus category and tenant at insert | service | Unaffected. |

**Code waiting on this packet:** none (no column added).

## Packet 17 — m1377: a showing or open-house row never leaves its tenant (lane 159B, review finding R2E-02, P1 latent)

File: `supabase/migrations/m1377-a-showing-or-open-house-row-never-leaves-its-tenant.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** any time; it depends on no other packet. It is latent today (0 rows), so this is the cheapest moment.

**What is open today** (LIVE READS LR75 2026-12-07T21:00:34Z, LR82 21:13:25Z, LR84 21:16:15Z, LR85 21:16:54Z, LR86 21:17:03Z, LR87 21:23:43Z), on `showings`, `open_house_attendees`, `showing_feedback_requests` and `open_house_events`:
1. `<table>_tenant_update` and `<table>_tenant_delete` (roles `authenticated`) are `(brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())`: no seat predicate, and a NULL-tenant arm.
2. `<table>_tenant_select` is the same on the first three (`open_house_events` SELECT is tenant-only). `<table>_tenant_insert` carries `is_tenant_staff_seat()` but keeps the NULL arm.
3. `authenticated` and `anon` hold table-level UPDATE, so UPDATE(`brokerage_id`), on all four (LR87; the reviewer's `tours` is listed OPEN in the sweep below). There is no trigger, and no public function writes them (LR82).

**Consequence:** any seat of a tenant, vendor and client-portal seats included, can set `brokerage_id` to NULL on a row. After that, every signed-in user of every tenant can read, change and delete it (visitor name, e-mail and phone; showing notes and access codes). Even without the move, any vendor or client seat reads every showing and open-house visitor of its tenant. LIVE: 0 rows in all four tables, 0 with `brokerage_id` NULL (LR75).

**What a NULL `brokerage_id` would mean:** an unstamped write. Every insert in the code names `brokerage_id` (census). The one historical NULL writer, the ShowingTime sync, already stamps the listing's tenant (`app/actions/seller-showings.ts:187–207`). After this packet a NULL row is reachable by no signed-in user at all (only the service role), never by every tenant.

**The reach rule** (one helper, `showing_family_reach()`, file lines 52–75, used by SELECT, UPDATE and DELETE):
- A staff seat of the row's tenant (`is_tenant_staff_seat()`) reaches the row, with two exceptions:
  - **OC-5:** a `tc` seat reaches only a row whose contact is assigned to it (`contacts.tc_user_id = auth.uid()`);
  - a human ISA reaches none through REST, because its assignment column (m1350) is not applied — fail closed.
- Vendor and contact seats are not staff.
- A client-portal seat keeps reading the showings of ITS OWN contact or of the listing it sells, through `showing_contact_party_visible()` (lines 77–92). That is the party test `offer_contact_party_visible()` uses for offers (LR86), minus its `document_account_active()` gate, which today's showings read does not have either; adding it is an owner decision.

**Why a trigger rather than REVOKE UPDATE(`brokerage_id`).** `syncShowingTimeShowings` upserts on the session client with `ON CONFLICT (showingtime_id) DO UPDATE`, which names every inserted column, `brokerage_id` included. Postgres checks column UPDATE privilege for that statement when it is planned, conflict or not, so a column REVOKE would refuse every ShowingTime sync. Instead, `row_tenant_is_server_only()` (lines 95–129) refuses an end user's CHANGE of `id`, `brokerage_id` or `created_at`. The same value passes, and the trigger binds any future SECURITY DEFINER path too.

**BEFORE readback** (file lines 40–48; STOP if any differs):
```sql
SELECT 'showings', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.showings
UNION ALL SELECT 'open_house_attendees', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.open_house_attendees
UNION ALL SELECT 'showing_feedback_requests', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.showing_feedback_requests
UNION ALL SELECT 'open_house_events', count(*), count(*) FILTER (WHERE brokerage_id IS NULL) FROM public.open_house_events;  -- 0/0 ×4 (LR75)
SELECT tablename, policyname, cmd FROM pg_policies WHERE schemaname = 'public'
   AND tablename IN ('showings','open_house_attendees','showing_feedback_requests','open_house_events') ORDER BY 1, 2;  -- 16 rows (LR84)
```
If any NULL row exists, STOP: stamp it from its listing, event or showing on the service role first. Rows this packet changes: **0**.

**The change** (cited; one transaction, file lines 50–175): the two helpers; the trigger function and its four BEFORE UPDATE triggers; 16 `ALTER POLICY` statements that drop every NULL arm and put the reach rule on SELECT, UPDATE and DELETE and the staff seat on INSERT (lines 131–169); `anon` loses every write grant and `authenticated` loses TRUNCATE (lines 172–173).

**AFTER readback** (file lines 177–189). Run as the owner, inside `BEGIN … ROLLBACK`, with a test showing written first by the service role:
```sql
SELECT tablename, policyname, qual FROM pg_policies WHERE schemaname = 'public'
   AND tablename IN ('showings','open_house_attendees','showing_feedback_requests','open_house_events') AND qual ILIKE '%IS NULL%';  -- 0 rows
SELECT count(*) FROM pg_trigger WHERE tgname LIKE '%row_tenant_is_server_only' AND NOT tgisinternal;               -- 4
```
- **Positive:** a test agent of tenant T reads the showing (1) and `UPDATE … SET notes = notes` updates 1 row.
- **Positive:** the client-portal seat whose contact is the showing's contact reads it (1).
- **Negative:** the same agent's `UPDATE public.showings SET brokerage_id = NULL` is refused 42501.
- **Negative:** a vendor seat of T reads 0 `open_house_attendees`.
- **Negative:** a client-portal seat of T that is not the showing's party reads 0 showings.
- **Negative:** a `tc` seat of T whose contact is not assigned reads 0 showings.
- **Negative:** an agent of ANOTHER tenant, after the service role sets one test row's `brokerage_id` NULL, reads 0.

**Rollback** (file lines 191–218, exact inverse): drop the four triggers; restore all 16 LR84 policy texts; drop the three functions; grant the writes back to `anon` and TRUNCATE back to `authenticated`.

**Session-client writers of these columns:**

| File | Function | Columns | Client | Once applied |
|---|---|---|---|---|
| `app/actions/seller-showings.ts:202–207` | `syncShowingTimeShowings` | `showings.brokerage_id` (upsert, `ON CONFLICT (showingtime_id) DO UPDATE`) | session (server) | **Passes.** It writes the listing's own `brokerage_id`, the value the row already holds, so the trigger sees no change. It would be refused only for a legacy NULL-tenant row (0 live, LR75; the BEFORE step requires any to be stamped first). A `tc` seat running the sync on an unassigned contact's showing is refused by the WITH CHECK (OC-5). |

Readers on the session client that keep working: the portal pages (`app/portal/[contactId]/showings/page.tsx:81`, `properties/page.tsx:189/194`, `buyer-home.tsx:168`, `lib/portal/resolve-seller-context.ts:119/162`) read through the party arm; the staff pages read as staff. The other session writers of the family (`app/actions/open-house-automation.ts`, `seller-open-house.ts`, `ai-showing-management.ts`, `showings.ts`, `smart-insights.ts`, `copilot.ts:1111`, `app/api/open-house/convert-attendee`) write no privileged column in an UPDATE (the census reads only the write payload).

**Code waiting on this packet:** none (no column added).

## Packet 18 — m1379: a stop or consent flag is written only by the consent door (lane 159B, from lane 159A0's P0)

File: `supabase/migrations/m1379-a-stop-or-consent-flag-is-written-only-by-the-consent-door.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** after lane 159A0's server doors replaced the two browser writers. **MET** on the integration branch at e0d13fbab: both now call `app/actions/contacts/update-channel-controls.ts` setCallStopHold, which writes through `lib/lead-intent/lead-opt-out.ts` applyCallStopHold / liftCallStopHold on the service client. The consent rule is that a person's STOP is lifted only by the person's own message.

**What is open today** (LIVE READS LR78 2026-12-07T21:02:41Z, LR82 21:13:25Z, LR87 21:23:43Z, LR88 21:23:52Z):
- Across the schema, LR78 found 83 stop/consent columns on 27 tables, and `authenticated` and `anon` may each UPDATE 80 of them.
- On `public.contacts` (27 such columns) and `public.leads` (16), the column UPDATE comes from the table-level grant (`arwdDxtm`, LR87). The UPDATE policies say nothing about these columns:
  - contacts: `agent_update_own_contacts`, `broker_update_brokerage_contacts`, `platform_admin_update_contacts`;
  - leads: `leads_update`.

  So any seat that may update a contact or lead over REST can lift a person's STOP, clear an opt-out or a DNC mark, or write a TCPA consent the person never gave.
- No trigger guards them. contacts has one trigger, `trg_contacts_emit_agent_assigned` (AFTER INSERT OR UPDATE OF `agent_id`; it reads no consent column, LR88); leads has none.
- The public functions that write contacts or leads (LR82) are `adjust_lead_score` (`engagement_score` only; see the sweep) and the two invoker self-tests. None writes a consent column.
- The REST hole stays open until this packet runs, even though the two browser writers are gone.

**The lists are derived, not chosen.** Each trigger's `privileged` array is every column of its table whose name matches `call_stop_*`, `*opt_out*`, `opted_out*`, `*dnc*`, `tcpa_*`, `*consent*` or `*unsubscri*`. `scripts/wave159-b-guard.ts` §F re-derives the set from `scripts/schema-snapshot.ts` and fails if a list differs, so a new consent column fails the guard until it is listed.
- contacts (27): `call_stop_flag`, `direct_mail_opt_out`, `dnc_status`, `dnc_verified_at`, `email_opt_out`, `email_unsubscribed`, `email_unsubscribed_at`, `opt_out_channels`, `opt_out_reason`, `opt_out_source`, `opted_out_at`, `phone_opt_out`, `phone_secondary_dnc_status`, `phone_secondary_opt_out`, `sms_opt_out`, `sms_unsubscribed`, `sms_unsubscribed_at`, `tcpa_consent`, `tcpa_consent_at`, `tcpa_consent_date`, `tcpa_consent_ip`, `tcpa_consent_source`, `tcpa_consent_text`, `tcpa_marked_at`, `tcpa_marked_by`, `unsubscribe_token`, `video_opt_out`.
- leads (16): `call_stop_flag`, `direct_mail_opt_out`, `dnc_status`, `email_opt_out`, `opt_out_channels`, `opt_out_reason`, `opt_out_source`, `opted_out_at`, `phone_opt_out`, `sms_opt_out`, `tcpa_consent`, `tcpa_consent_at`, `tcpa_consent_ip`, `tcpa_consent_source`, `tcpa_consent_text`, `tcpa_consent_user_agent`.
- Not in the derived set and therefore not locked (owner decision): `contacts.isa_reengage_allowed`.

**Why a trigger rather than REVOKE UPDATE (column).** Revoking these columns would mean revoking the table-level UPDATE grant and granting back about 170 (contacts) and 100 (leads) columns by name. That is a frozen list that would silently refuse every column added later. And the capture door's merge (a session-client UPDATE) names these columns in its SET with their existing values. Postgres checks column UPDATE privilege for every column a statement names, so a column REVOKE would refuse that merge although it changes nothing. The trigger refuses only a CHANGE by an end user (the m1373 test, so a SECURITY DEFINER rpc called by an end user is refused too). `anon` loses every write grant on both tables (defence in depth: anon has no tenant).

**Setting a stop keeps working, through the server doors** (all on the service role, so they pass):
- `app/actions/contacts/update-channel-controls.ts` (contacts and leads channel controls);
- `lib/kernel/compliance/check-suppression.ts` addSuppression;
- `lib/kernel/compliance/require-contact-consent.ts` persistContactConsent;
- `lib/ai-isa/post-call-outcome.ts` and `lib/kernel/ai-sentinel.ts`;
- the unsubscribe and inbound-STOP routes.

From a session client, setting a stop is refused just like lifting one. One rule: the consent door writes consent.

**BEFORE readback** (file lines 43–47; STOP if any differs):
```sql
SELECT tgname FROM pg_trigger WHERE tgrelid IN ('public.contacts'::regclass, 'public.leads'::regclass) AND NOT tgisinternal ORDER BY 1;  -- trg_contacts_emit_agent_assigned only
SELECT has_column_privilege('authenticated', 'public.contacts', 'call_stop_flag', 'UPDATE'),
       has_column_privilege('anon', 'public.leads', 'call_stop_flag', 'UPDATE');                                    -- t, t
```
Rows this packet changes: **0**.

**The change** (cited; one transaction, file lines 49–111): the two trigger functions (lines 51–97), the two BEFORE UPDATE triggers (lines 99–106), and `REVOKE INSERT, UPDATE, DELETE, TRUNCATE … FROM anon` on both tables (line 109).

**AFTER readback** (file lines 113–122). Run as the owner, inside `BEGIN … ROLLBACK`:
```sql
SELECT tgname FROM pg_trigger WHERE tgname LIKE '%consent_columns_are_server_only' AND NOT tgisinternal;          -- 2 rows
SELECT has_table_privilege('anon', 'public.contacts', 'UPDATE'), has_table_privilege('anon', 'public.leads', 'UPDATE');  -- f, f
```
- **Positive:** a test agent who owns a test contact: `UPDATE … SET notes = notes` updates 1 row.
- **Positive:** the same agent: `UPDATE … SET call_stop_flag = call_stop_flag` updates 1 row (same value).
- **Positive:** as `service_role`: `UPDATE … SET call_stop_flag = NOT coalesce(call_stop_flag, false)` updates 1 row.
- **Negative:** the agent: `SET call_stop_flag = false` on a contact whose flag is true is refused 42501.
- **Negative:** the agent: `SET tcpa_consent = true` on a contact without consent is refused 42501.
- **Negative:** an ISA seat: `UPDATE public.leads SET sms_opt_out = false` on an opted-out lead is refused 42501.

**Rollback** (file lines 124–131, exact inverse): drop both triggers and functions; grant the writes back to `anon`.

**Session-client writers of these columns:**

| File | Function | Columns | Client | Once applied |
|---|---|---|---|---|
| `app/dashboard/communications/handoffs/handoffs-cockpit-client.tsx` | handleRemoveCallStop | `contacts.call_stop_flag` | was the BROWSER client; **moved** by lane 159A0 to setCallStopHold (service) — tombstone at line 305 | Unaffected. |
| `app/dashboard/isa/ai-isa-console-client.tsx` | handleComplianceHold | `leads.call_stop_flag` | was the BROWSER client; **moved** by lane 159A0 to setCallStopHold (service) — tombstone at line 371 | Unaffected. |
| `lib/contact-pipeline/contact-capture.ts` (insert 579–580; merge 775–781; intake 881–887) | the one contact writer | `tcpa_consent`, `tcpa_consent_date`, source, text, ip | the caller's client (`opts.client ?? createServiceClient()`). Session callers: `lib/kernel/listings.ts:386`, `lib/application/lead-application-service.ts:406`, `lib/kernel/crm.ts:344`, `lib/kernel/open-house.ts:193` | **Passes.** An INSERT is not checked by an UPDATE trigger. On a merge, a seat-supplied consent is forced to `false` and kept as a staff-attestation note (R2B-07, lines 443–461), so the merge writes `existing.tcpa_consent` / `existing.tcpa_consent_date`, the same values. |
| `lib/application/lead-application-service.ts:406` | lead application | consent via contact-capture | session | Passes, as above. |

Blind spot: session writers of contacts or leads whose payload is a variable built elsewhere were checked by hand (no consent column found). The census cannot read a payload held in an identifier.

**Code waiting on this packet:** none (no column added).

## The catalog sweep: the same shape on every public table (lane 159B, 2026-12-07)

Read-only catalog SELECTs, one per call, on project `hrvaqgvukzxfskkcrwbt`. Every query and its result head is in `WAVE159-LIVE-SECURITY-READBACK.md` Appendix B (LR64, LR74, LR78, LR81, LR90). No live read was refused for permission. LR74's result exceeded the tool's output size and was read from the saved result file.

**Four variants, one family** (plus the money variant the integrator asked for):
- **V1 — self- or tenant-match write with no role.** An UPDATE, DELETE or ALL policy for an end-user role whose predicate is only "my own row" (`auth.uid()`, `current_user_agent_id()`, `is_own_agent_id`) or only "my tenant", with no role or seat predicate.
- **V2 — column grants on a reach, money or role column.** `authenticated` or `anon` may UPDATE a column that carries tenant, office, team, owner, role, status, approval, verification or money.
- **V3 — the NULL-tenant arm.** `brokerage_id IS NULL OR …` in an end-user policy.
- **V4 — stop and consent columns.** A browser or session client may write them.

**Denominators.**

| Read | What it counted |
|---|---|
| LR64 2026-12-07T20:19:19Z | 813 public tables; 624 with an end-user UPDATE/ALL policy; 31 whose only end-user UPDATE predicate is self-match; 30 of those carry a reach, money or role column. |
| LR74 2026-12-07T20:59:36Z | 813 tables; 2,067 policies; 2,040 end-user PERMISSIVE; 1,054 end-user write policies. V1: 387 tables. V3: 173 tables (136 on UPDATE/DELETE/ALL, 37 on SELECT/INSERT only). 425 tables hit by V1 or V3; on 418 of them `anon` also holds UPDATE on an exposed column (V2). |
| LR78 2026-12-07T21:02:41Z | V4: 27 tables, 83 stop/consent columns; `authenticated` 80 updatable, `anon` 80. |
| LR81 2026-12-07T21:05:40Z | Money variant: 96 tables, 175 policies whose write arm admits the row's own subject. |

**Exclusions** (§2: published beside the number). A policy whose text names any of these counts as role-gated and is NOT a hit: `user_type`, `current_user_type`, `is_tenant_staff_seat`, `is_platform`, `platform_role`, `is_tenant_principal`, `team_lead_id`, `_admin(`, `is_admin`, `is_broker`, `role()`, `service_role`, `is_lead_visible_role`, `organization_members`, `is_tenant_admin`, `can_*(`.

**Blind spots:**
- A helper on that list that does not really check a role makes the sweep undercount.
- A role check hidden in a helper NOT on the list makes it overcount.
- Exposed columns are found by NAME (tenant, team, location, owner, role, status, approval, verified, amount, price, budget, fee, stripe, subscription); a money column with another name is missed.
- RESTRICTIVE policies are not subtracted. LR51 found 4 in `public`, all DELETE-only, on `tier_budgets`, `transaction_cost_breakdown`, `tier_distributions` and `business_expenses`; a V1 hit on those four tables' DELETE is narrower than it reads.
- Row counts per hit table were not read; most are latent or small.

**Ranked.**
- **P0, role, tenant or money (26 tables).** V1 with a money or role column:
  - drafted here: `users` (m1373), `agents` (m1374), `vendors` (m1376);
  - drafted by lane 159B2: `listing_agreements` (m1386), `transaction_commissions` (m1383);
  - **no packet yet:** `ai_assistant_notes`, `buyer_financial_profiles`, `client_documents`, `client_gifts`, `cma_price_adjustments`, `collaborative_search_members`, `contact_vendors`, `cost_breakdown_tracking`, `lead_intelligence`, `marketing_campaigns`, `offers`, `pricing_history`, `team_heatmap_snapshots`, `team_performance`, `title_company_users`, `transaction_lenders`, `transaction_participants`, `transaction_title_escrow`, `transaction_vendor_services`, `vendor_bookings`, `vendor_marketplace_profiles`.
- **P1, approval or verification (18 tables).** V1 on an approval column:
  - drafted by lane 159B2: `email_campaigns` (m1385);
  - **no packet yet:** `ad_creative_variations`, `agent_avatar_assets`, `ai_video_projects`, `blog_posts`, `brokerage_required_documents`, `direct_mail_campaigns`, `document_checklist`, `license_verifications`, `listing_media`, `marketing_assets`, `newsletter_brokers_templates`, `newsletter_campaigns`, `podcast_episodes`, `repurposed_content_log`, `social_posts`, `video_scripts_library`, `video_snippets`.
- **V3 on a write policy (136 tables)**, OPEN, read 2026-12-07T20:59:36Z:
  - the four of m1377 are drafted;
  - the entitlement and money tables in this list are P0-shaped: `ai_tool_usage` (the AI cost ledger, CLAUDE.md §5), `ai_subscription_tier`, `feature_access_overrides`, `tenant_phone_numbers`, `credit_status`;
  - the full list is in `$S/wave159/159B/rp0/sweep-ranked.txt`.
- **V3 on read or insert only (37 tables)**, OPEN, same read time; `offers` and `vendors` among them.
- **V4:** `contacts` and `leads` are drafted (m1379). The other 25 consent tables are OPEN, same read time (LR78 by_table).

**Packets drafted by lane 159B2** (counted here, not redone): m1378 `agent_cap_tracking`, m1380 `closing_disclosure_agreement`, m1381 `agent_fee_charges`, m1382 `commission_distributions`, m1383 `transaction_commissions`, m1384 `vendor_contact_assignments`, m1385 `email_campaigns`, m1386 `listing_agreements` / `showing_requests` / `showing_feedback` / `showing_analytics` / `calendar_sync_conflicts` / `calendar_sync_logs` / `calendar_sync_mappings`, m1387 `agent_voice_profiles`.

**The money variant** — the 21 of LR81's 96 tables that a money computation READS, with the sink that trusts each:

| Table | Sink that reads it | Packet |
|---|---|---|
| `activities` | `lib/kernel/financial.ts`, `app/actions/cda-portal.ts` | none |
| `agent_cap_tracking` | `lib/kernel/financial.ts`, waterfall step 11, `lib/commission/cap-resolver.ts` | 159B2 (m1378) |
| `agent_commission_profiles` | `lib/kernel/financial.ts`, agreement onboarding and terms | none (led-team arm only, m473's ruling) |
| `agent_earnings` | `lib/kernel/financial.ts` | none |
| `agent_fee_assignments` | `lib/billing/brokerage-fee-charges` | none |
| `agent_fee_charges` | brokerage fee charges, `cda-portal` | 159B2 (m1381) |
| `agents` | `lib/kernel/financial.ts`, settlement ledger, commission-term change | m1374 |
| `business_expenses` | `lib/kernel/financial.ts`, quarterly tax concierge, QuickBooks reconciliation | none |
| `buyer_broker_agreements` | waterfall step 01 (rate), closing verification, client agreement fees | none |
| `closing_disclosure_agreement` | `lib/kernel/financial.ts`, commission-term change, CDA correction | 159B2 (m1380) |
| `commission_calculations` | `lib/kernel/financial.ts`, waterfall step 11, closing verification | none |
| `contacts` | finance invoice draft | m1375 (reach), m1379 (consent) |
| `listings` | commission-term change | none |
| `offers` | agent concession, commission-term change | none |
| `referral_partners` | settlement ledger, waterfall step 03b, closing verification | none |
| `referrals` | waterfall steps 03b and 11, closing verification | none |
| `team_members` | waterfall step 08 (team split), team P&L writer | none |
| `transaction_commissions` | `lib/kernel/financial.ts`, tracking reconciliation, ledger sync | 159B2 (m1383) |
| `transaction_documents` | CDA correction, `cda-portal` | m1348 (deal-bound) |
| `transaction_title_escrow` | settlement ledger, `cda-portal` | R-3 (WAVE156 §R.6) |
| `transactions` | `lib/kernel/financial.ts`, agent concession, settlement ledger | none |

These are listed, not adjudicated. Each needs a read of whose subject arm writes which money column before a packet is drafted.

**Further hits — the integrator allocates a number before any packet is written** (ranked by exposure):
1. `adjust_lead_score(uuid, integer, text)` (LR82 21:13:25Z, LR89 21:13:33Z) — SECURITY DEFINER, EXECUTE for PUBLIC, `anon` and `authenticated`, body `UPDATE public.contacts SET engagement_score = … WHERE id = p_contact_id` with no tenant check. Anyone, signed in or not, can move any tenant's contact score. P0. **Packet drafted: m1370 (Packet 20).**
2. `vendor_marketplace_profiles` (`vendor_profiles_self_update`): Stripe account, payout method, subscription tier and status, category. P0 money.
3. `title_company_users` (self update): `access_level`, `brokerage_id`. P0 reach.
4. `vendor_bookings` (`vendor_update_own`): budget and approval columns. P0 money.
5. `buyer_financial_profiles` (`bfp_agent_own`): pre-approval and down-payment amounts, verified flags. P0 money.
6. `user_invitations` (`user_invitations_tenant_write`, ALL; LR90 21:44:03Z): admits `team_lead` with no limit on the invited `user_type`, so a team lead can write an invitation row for an admin or broker seat. P0 role: the resend door honours the row today (Packet 21). **Packet drafted: m1371 (Packet 21).**
7. `tours` (`tours_agent_own`, ALL): `agent_id`, `status` and `brokerage_id` updatable. P1.
8. The V3 entitlement tables: `ai_tool_usage`, `ai_subscription_tier`, `feature_access_overrides`, `tenant_phone_numbers`. P0-shaped; NULL-row counts not yet read.
9. The rest of the P0 list above, then the P1 list.

**Other OPEN findings from this pass** (no packet; code-side or latent):
- `lib/identity/get-agent-context.ts:141`/`:150` and `lib/auth/useAuth.ts:121`/`:202` trust user-writable `user_metadata` for `user_type` and `brokerage_id` (P0, code; Packet 13).
- `vendor_has_contact_access()` ignores `access_expires_at`, so an expired grant still reaches.
- `showings.access_code` is readable through the party arm of Packet 17. That is the same as today, but worth an owner decision.
- `is_self_contact(contact_id)` shadows its argument name with the column (latent; LR76 21:01:35Z, LR77 21:01:48Z: 0 portal-linked contacts today). STILL OPEN after m1601 (2026-12-28): its `id = contact_id` compares `contacts.id` with the column `contacts.contact_id` and ignores the argument; m1601's read rule avoids it, and repairing it needs the owner's decision (it would let a client read every `documents` row of their contact) — register EN-26.
- `users.elevenlabs_voice_id` is absent live, but `app/api/agent/update-video-profile/route.ts:76` writes it best-effort.
- The `agent_cap_tracking` double count (`lib/application/transactions.ts:1411` calculateCommissions re-adds `cap_paid_to_date` on every recalculation, and its error is swallowed) is handed to lane 159B2 with m1378.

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
    - m1348 line 109 for USING;
    - m1348 line 110 for WITH CHECK.
    - Neither expression names its table: each reads only the row's `brokerage_id` and `transaction_id`. So the text is the same on all five tables. LR54 parse-proved the first text; the corrected text (lane QS, 2026-12-15) names `transaction_assignments.ended_at`, so it parses only once m1415 has run — run R-3 after m1415, as m1348 now must.
    - That means:
      - `'tc'` leaves the array, which becomes `broker, broker_owner, broker_admin, admin, compliance_officer`;
      - WITH CHECK keeps "the deal is in the tenant" for that tier;
      - a new OR-arm admits `current_user_type() = 'tc'` only when `transaction_id` is a deal of the tenant whose `coordinator_id` is one of the caller's ACTIVE (`is_active is not false`) `transaction_coordinators` rows of the same tenant, or that has a not-ENDED (`ended_at is null`) `transaction_assignments` row of the same tenant naming one (the owner R6 ruling; `readLiveAssignmentRows` in `lib/auth/agent-work-oversight.ts`).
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

**Who runs it:** the owner, **after m1415** (lane QS correction, 2026-12-15: a step 0 refuses, changing nothing, until
`transaction_assignments.ended_at` exists). No lane and no integrator applies it.

**Why** (file lines 8–21). `trx_agent_transaction_commissions` (FOR ALL) lets the deal's agent write the commission lines, with a
WITH CHECK that never names the deal; `trx_broker_transaction_commissions` (FOR ALL) lets broker, admin and `tc` write
tenant-wide. 0 rows.

**BEFORE readback** (file lines 39–44): `trx_agent_… ea9a9e01…` and `trx_broker_… ebd81ef9…`, both ALL; 0 rows; and
`transaction_assignments.ended_at` present (1 — m1415 applied first). Re-read live 2026-12-15 (lane QS): both fingerprints MATCH,
0 rows.

**The change** (file lines 86–117): both policies are re-created FOR SELECT. The agent's USING is unchanged. The broker tier's
USING keeps broker, admin and the dead `super_admin` tenant-wide, but **`tc` is no longer tenant-wide** (lane QS correction,
2026-12-15, owner R6 ruling "a TC reaches only ASSIGNED deals", OC-5, and CLAUDE.md §5 "never another agent's private payout"):
`'tc'` leaves the array and the same assigned-deal arm as m1348 is OR-ed in — an ACTIVE coordinator row of the caller in the deal's
tenant is the deal's `coordinator_id`, or holds a not-ENDED (`ended_at is null`) `transaction_assignments` row on it. The first
text re-created the tenant-wide `tc` read verbatim. **Owner question left open:** whether an assigned `tc` should read its deal's
commission lines at all; this text is strictly narrower than today and the arm can be dropped. Three new write policies,
`transaction_commissions_finance_insert` / `_update` / `_delete`, admit the finance seat on a deal of its tenant; anon loses writes.

**AFTER readback** (file lines 45–57).
- **Positive:** five policies; `trx_agent_*` now SELECT with the same qual; `trx_broker_*` SELECT naming `transaction_assignments`
  and `ended_at`, `'tc'` gone from the array; the finance door and a broker's session insert work; the deal's agent still reads
  the deal's lines; a `tc` that is the coordinator of one test deal reads that deal's lines and no other's.
- **Negative:** anon INSERT false; the deal's agent's and a `tc`'s `POST` is refused 42501; `PATCH … {"status":"paid"}` returns `[]`;
  a `tc` with no active coordinator row, or whose only assignment is ENDED, reads 0 lines.

**Rollback** (file lines 58–74): drops the three new policies and re-creates both FOR ALL policies with the exact 2026-12-07 text
(tenant-wide `tc` included — the rollback restores today, it does not keep the correction); the anon grant back.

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

## Packet — m1388: a listing's private terms are read only by those who work the listing (lane 159W, R2E-04, P1)

File: `supabase/migrations/m1388-a-listings-private-terms-are-read-only-by-those-who-work-the-listing.sql` (lane 159W; R2E-04, P1). This section replaces the earlier "Owner question — every agent reads every listing's private terms" (lane 159B2, no packet drafted). The question is answered by the owner's own rulings, quoted in the file's header: OC-5 ("transaction coordinators and human isas have access to the contacts, listings and deals they are assigned to"), CLAUDE.md §5 (commission shown to the agent's own and the team lead's teams', never another agent's), OC-2 ("owners should be tenant wide and brokers should be per location") and OC-4 (compliance reviews tenant-wide).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. No lane and no integrator applies it. **One transaction:** the reach rule, the read door and two row policies. It changes no column grant and breaks no reader. The column revoke that actually hides the three terms was this file's Part B; since 2026-12-15 it is its own packet, **m1472** (next section), so this one can be applied and stamped while the revoke still waits for its code precondition (lane QS split, integrator decision). **Apply order:** m1349, m1375, m1386, m1415, then m1388 (step 0 refuses without m1375, without m1386, and — lane QS correction, 2026-12-15 — without `transaction_assignments.ended_at` from m1415); m1472 later, once its census reads 0.

**How it extends m1386 (one canonical path).** m1386 restricts contact and vendor seats on `listing_agreements` and the showing tables by `ALTER POLICY … is_tenant_staff_seat()`. It does not touch `public.listings` (the earlier brief said it did; it does not), and a staff seat, every agent, still reads every agreement. m1388 uses the same style (a policy predicate over a `SECURITY DEFINER` helper with a pinned `search_path`, as m1375 does), supersedes exactly one of m1386's eighteen policies (`listing_agreements_tenant_select`) and takes the office arm from m1375's `broker_office_reaches_contact()` rather than writing a second office resolver. m1386 is not edited: it stays a correct first step and runs first. The column mechanism is m1369's (a table-level REVOKE cannot be narrowed by a column REVOKE, so the table grant goes and every other column is granted back by name).

**Why** (file header). LIVE READ 2026-12-08T01:05:44Z (`pg_policies` on `listings`, 15 policies; 3 rows): `agent_read_own_listings` is `user_type = 'agent' AND brokerage_id = <the caller's tenant>`, so every agent reads every listing row, `commission_rate`, `seller_walkaway_price` and `showing_instructions` included; `tc_read_brokerage_listings` reads the whole tenant (OC-5 says assigned only). LIVE READ 2026-12-08T01:05:57Z: `anon` and `authenticated` hold SELECT on all 73 columns at table level. LIVE READ 2026-12-08T01:09:36Z: 6 agent, 1 broker, 1 tc, 1 team_lead, 1 compliance_officer, 3 admin, 4 contact, 4 vendor, 2 system seats.

**The rule.** Who may read a listing's private terms: (1) its own agent; (2) the team lead of its team or its agent's team; (3) a broker or broker_owner by office (m1375's rule); (4) a compliance officer, tenant-wide; (5) a coordinator only on a listing it is assigned (an active `transaction_coordinators` row, on a transaction of the listing, by `transactions.coordinator_id` or a `transaction_assignments` row that has not ENDED, `ended_at IS NULL` — exactly `resolveAssignedWork` / `readLiveAssignmentRows`; the ended-row clause is the lane QS correction of 2026-12-15, owner R6 ruling); (6) platform staff (`is_platform_admin()`). A human ISA has no listing assignment anywhere in the repo (`resolveAssignedWork` returns `listingIds: []` for the ISA seat), so it reads no listing's terms: fail closed. A contact or a vendor seat matches none. Everyone else in the tenant still reads the public facts. The rule lives in ONE function, `listing_private_terms_reachable(listing_id)`; `listing_private_terms(uuid[])` is the read door and the `listing_agreements` select policy asks the same function.

**BEFORE readback** (file header). Expect, and STOP if any differs:
```sql
SELECT policyname, md5(policyname || cmd || coalesce(qual,'') || coalesce(with_check,'')) FROM pg_policies
 WHERE schemaname = 'public' AND tablename = 'listings' AND policyname = 'tc_read_brokerage_listings';   -- 658e31ae2a93d58207314f1f203fc6a1
SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'
   AND p.proname IN ('listing_private_terms','listing_private_terms_reachable','tc_assigned_to_listing');   -- 0
SELECT has_column_privilege('authenticated','public.listings','commission_rate','SELECT');                  -- t
SELECT count(*) FROM public.listing_agreements;                                                             -- 0
SELECT count(*) FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'transaction_assignments'
   AND column_name = 'ended_at';                                                                            -- 1 (m1415 applied)
```
Also m1375, m1386 and m1415 applied (the file's step 0 checks all three and refuses otherwise). Re-read live 2026-12-15 (lane QS): the fingerprint MATCHES `658e31ae…`, 0 of the three functions, the three column privileges t/t/t, 0 agreements; m1375, m1386 and m1415 are NOT applied, so step 0 refuses today — that is the dependency, not drift.

**The change.** Three `SECURITY DEFINER` functions (`tc_assigned_to_listing`, `listing_private_terms_reachable`, `listing_private_terms`), EXECUTE for `authenticated` and `service_role` only; `tc_read_brokerage_listings` gains the assigned-listing arm; `listing_agreements_tenant_select` becomes tenant AND (the listing's terms reachable OR the agreement's own agent OR the seller's own agreement). The read door's return list must equal m1472's `restricted constant text[]`, the one list; `scripts/wave159-b-guard.ts` section H holds the two together.

**AFTER readback.**
- **Positive:** a test agent reads exactly its own listing through `listing_private_terms(ARRAY[<own listing>])`; a coordinator seat reads exactly 1 listing after a service write assigns it a transaction on one test listing.
- **Negative:** the same agent reads 0 rows for a colleague's listing; an unassigned coordinator reads 0 listings (OC-5), and so does that coordinator once a service write ENDS its assignment (`ended_at = now()`); a contact seat and a vendor seat read 0 rows from the door; a second agent reads 0 `listing_agreements` for the first agent's listing.

**Rollback** (file header, exact). If m1472 ran, roll it back first (its own rollback). Then: `tc_read_brokerage_listings` back to `(is_tc_role() AND has_brokerage_access(brokerage_id))`; `listing_agreements_tenant_select` back to m1386's text; drop the three functions.

**What stays open (not decided here).** Row reach for the PUBLIC facts of a listing is unchanged: every agent still reads every listing of the tenant (showings and co-op need it), a broker reads across offices (OC-2) on the listing row, and an `admin` / `broker_admin` seat has no listing policy at all. `marketing_budget`, `appointment_notes` and `metadata` are not restricted. `showing_instructions` is on the list because the earlier owner question named it; if the owner rules that a colleague's agent must read it to book a showing, remove it from the `restricted` list and from the door's return list before m1472 runs.

**CODE PRECONDITION:** none — m1388 changes no column grant, so no reader breaks (a coordinator and a listing agreement see fewer ROWS, never an error). The census of session-client readers belongs to the column revoke and moved with it to Packet m1472.

**Code waiting on this packet:** none. Code that reads the private terms through the door (`listing_private_terms`) before this packet runs is the move m1472 waits for; it is judged by that packet's census, not here.

**Owner one-liner.** Every agent in your brokerage can read every listing's commission rate and the seller's walk-away price, and your transaction coordinator can read the whole book. This packet makes a coordinator see only the listings it is assigned, ties the listing agreements to the same rule, and opens the one door through which the private terms will be read. It hides nothing by itself: m1472 does, and it cannot run until the code that reads the terms is moved.

---

## Packet — m1472: a browser role reads a listing's private terms only through the door (lane 159W R2E-04, P1; split from m1388 by lane QS)

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, once `test:wave159-b` section H read `PART B is READY — no BREAKS row left` and `test:wave159-qr` §A traced 21 of 21 readers to the service client on the integration head; ledger `20261216144833`; BEFORE, AFTER and 9 rolled-back probes in round QZ evidence 08-m1472-m1369-applied.md. The census below is kept: it now guards against a NEW signed-in reader, which this packet would refuse.

File: `supabase/migrations/m1472-a-browser-role-reads-a-listings-private-terms-only-through-the-door.sql` (lane 159W's former m1388 Part B; moved into its own file by lane QS on 2026-12-15, integrator decision on the phase-1 findings; R2E-04, P1).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. No lane and no integrator applies it. One transaction. **Apply order:** after m1388 — step 0 refuses, changing nothing, until m1388's read door `public.listing_private_terms(uuid[])` exists — and **not before the CODE PRECONDITION table below has no BREAKS row left**: `scripts/wave159-b-guard.ts` section H prints `PART B is READY` for this file only then. Lane QR is moving the breaking sites; this packet waits for that guard to read 0.

**Why.** m1388's reach rule decides who may read a listing's three private terms, but while `anon` and `authenticated` hold SELECT on `public.listings` at table level (LIVE READ 2026-12-08T01:05:57Z, LR-W3; LR-W11: `has_column_privilege` t for all three columns) every agent still reads them straight from the table. This packet takes the three columns away from the browser roles, so the door is the only way an end-user session reads them. LR-W5 (2026-12-08T01:09:49Z): no policy, public function body or view names the three columns, so the revoke breaks no database object — only the client reads in the census below.

**BEFORE readback** (file header). Expect, and STOP if any differs: `to_regprocedure('public.listing_private_terms(uuid[])') IS NOT NULL` → t (m1388 applied); `has_column_privilege` SELECT on the three columns for `authenticated` / `anon` / `authenticated` → t, t, t; 73 SELECT column privileges for `authenticated` (the table grant) and 73 live columns.

**The change.** Inside one `DO` block: step 0 (the door exists; every `restricted` name is a column of `public.listings`), then `REVOKE SELECT ON public.listings` from `anon` and `authenticated`, then `GRANT SELECT (<the 70 other columns>)`, the column list derived from the catalog at run time, never typed. The one list is `restricted constant text[]` here; section H checks it against the snapshot and against m1388's door return list.

**AFTER readback.**
- **Positive:** `SELECT id, list_price, address FROM public.listings` as an agent still returns every listing of the tenant (public facts); `commission_rate` through the door returns 1 row for the agent's own listing; `service_role` still reads `commission_rate`; `authenticated` holds exactly 70 SELECT columns.
- **Negative:** as an agent, `SELECT commission_rate FROM public.listings` and `SELECT * FROM public.listings` are refused with 42501; `has_column_privilege` is false for the three columns for `authenticated` and `anon`, true for `service_role`.

**Rollback** (file header, exact; run it before m1388's rollback, which drops the door): revoke the column grants, grant table-level SELECT back to `anon` and `authenticated`.

**Code waiting on this packet:** none in the register's sense (it creates no schema). What waits is the census below: every session-client read of a restricted column or `*` of `listings` must move first.

**CODE PRECONDITION** (m1472 only; m1388 breaks nothing). This is not a pending-use register: the packet creates no table or column. It is a census of every chain that asks for a restricted column, or for `*`, of `listings` — directly, embedded in another table's select (by table name OR by a foreign-key column, `listing:listing_id(*)`), in a write that asks for its row back, or in a filter or an order. The database expands `*` to every column, so ONE revoked column refuses the whole request (42501, not a trimmed row). **Lane QR (round QZ) moved every breaking site; m1472 is code-ready.**
- **Before** (lane 159W's census at the round-QZ base, re-derived by lane QR with the same finder and the client traced through the syntax tree): 54 sites in 29 files broke — 61 chains not provably on the service client by their own file's binding, of which the trace put 54 on a signed-in client and 7 on the service client.
- **The moves.** 48 `select("*")` / `listings(*)` / `returning *` sites name `LISTING_PUBLIC_COLUMNS` instead (`lib/constants/index.ts`: the snapshot's 73 columns minus the three restricted, held equal to the snapshot by `test:wave159-qr` §C). The five sites that NEED a term read it on the service path after their own gate: `app/actions/mls-check.ts`, `app/dashboard/listings/[id]/offers/page.tsx`, `app/dashboard/listings/[id]/showings/page.tsx` and `lib/agent-action-queue/composer.ts` through the ONE read door `readListingPrivateTerms` (`lib/auth/agent-work-oversight.ts`: the packet's rule arm for arm — own agent, team lead, m1375's broker / broker_owner office arm, compliance tenant-wide, assigned coordinator; the seat is read inside the SESSION tenant, no platform arm, fail closed); `lib/listing-lifecycle/readiness-checker.ts` and `lib/kernel/compliance/representation-gate.ts` (system steps that compare or test a term and show no person the value) through `readListingPrivateTermsAsSystem`, the one service-path reader of the three columns.
- **After** (comment-stripped, `scripts/strip-comments.ts`; 5,470 files in `app/ lib/ components/ hooks/ supabase/functions/`): **21 chains** ask for a restricted column or `*` of `listings`, in 18 files: 13 on a client their own file binds to the service client, 8 on a client passed in (the table below) — and the trace puts all 21 on the service client. **0 SESSION, 0 UNRESOLVED.**

The table is re-derived by `scripts/wave159-b-guard.ts` section H (the file list and the counts) and by `scripts/wave159-qr-guard.ts` §A (the VERDICT, traced — no longer written by hand): a file, a count or a verdict that differs fails them.

**Session-client readers of the restricted columns:**

| file | sites | client | what the site asks for | verdict once SELECT on the restricted columns is revoked |
|---|---|---|---|---|
| `lib/auth/agent-work-oversight.ts` | 1 | unresolved | named | keeps working — the one system reader (readListingPrivateTermsAsSystem); traced to the service client on every path (the door, the readiness check, the representation loader) |
| `lib/commission/commission-term-change.ts` | 1 | unresolved | named | keeps working — traced: every caller passes createServiceClient() (app/actions/transactions.ts) |
| `lib/kernel/appraiser-packet.ts` | 1 | unresolved | star | keeps working — traced: the client defaults to createServiceClient() and no caller passes another |
| `lib/kernel/offer-net-sheet.ts` | 1 | unresolved | named | keeps working — traced: present-to-seller, the offer-net-sheet and manager-signals crons and the demo seeder pass createServiceClient() |
| `lib/listings/expiry-decision.ts` | 1 | unresolved | named | keeps working — traced: the one caller is the cron route on createServiceClient() |
| `lib/managers/deliberation.ts` | 1 | unresolved | named | keeps working — traced to the service client (Svc is ReturnType<typeof createServiceClient>; every caller passes one) |
| `lib/offers/closing-cost-accuracy.ts` | 1 | unresolved | named | keeps working — traced: scan-uploaded-document.ts and stage-progression.ts pass createServiceClient() |
| `lib/transactions/closing-compliance.ts` | 1 | unresolved | named | keeps working — traced: every caller (closing review, document scan, stage progression, outside-offer loop, e-sign crons and webhooks) passes createServiceClient() |

**0 sites in 0 files BREAK.** m1472 may run once m1388 has run (the owner's call, as `postgres`); `test:wave159-qr` keeps it that way — a new session-client reader fails it.

**Blind spots (published beside the number).** The scan reads supabase-js chains whose table is a string literal: `.from("listings")` and an embed written `listings(...)`, `alias:listings(...)`, `listings!fk(...)` or through a foreign-key column (`listing_id(...)`, `listing:listing_id(...)`, `scripts/schema-fk-map.ts`). It does NOT see a `.from(<variable>)`, a view or an RPC that selects from `listings` on the session client (none exists in the catalog: LIVE READ 2026-12-08, no public view or function body names the three columns), or a PostgREST call made from outside this repository. A column list the scan cannot read (a variable, a spread) is counted `dynamic`, never guessed; a constant (this file's, or an imported `export const`, a template of constants, a `+` concatenation) is read. The client a parameter holds is TRACED (`scripts/packet-register.ts` makeClientTracer: parameters to every call site, imports static and dynamic, object maps, `??`, conditionals, locals); a use it cannot follow (a function handed away, a class method, `export *`) is UNRESOLVED with its location, and there is none here. Writers need no census: m1472 revokes SELECT only, so an INSERT or UPDATE that does not ask for its row back keeps working; one that does (`returning-star`) is counted. `listing_agreements` and `tc_read_brokerage_listings` change ROWS, not columns, so a reader there sees fewer rows, never an error. SIMULATED, not LIVE: the census and the driven rows run over the repository and `scripts/in-memory-supabase.ts`; the AFTER readback above is the live half.

**Owner one-liner.** This is the switch that actually hides a listing's commission rate, walk-away price and showing instructions from everyone the rule does not name. It runs after m1388. The code that read the terms has been moved (round QZ, lane QR: 54 sites in 29 files before, 0 now), so it can run right after m1388; until it runs, the private terms are readable through the API.

---

## Packet — m1398: a coordinator reads only the deals assigned to it (lane Y5)

File: `supabase/migrations/m1398-a-coordinator-reads-only-the-deals-assigned-to-it.sql` (round Y, lane Y5, gate G159-N12).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. One transaction. Independent of m1399. **After m1415** (lane QS correction, 2026-12-15): step 0 refuses, changing nothing, until `transaction_assignments.ended_at` exists.

**Why.** OC-5: "transaction coordinators and human isas have access to the contacts, listings and deals they are assigned to." G159-N12's negative: two coordinators of one office must not read each other's unassigned deals by virtue of the same-office role alone. LIVE READ LR18: `transactions_brokerage_staff_read` is `has_brokerage_access(brokerage_id) AND (can_read_brokerage_books() OR is_tc_role())`, so every coordinator reads every deal of the tenant through PostgREST. LIVE READ LR52: 1 `tc` seat, 0 coordinator rows, 0 assignments.

**BEFORE readback.** `transactions_brokerage_staff_read` exists and its qual names `is_tc_role()`; no function `tc_assigned_to_transaction`; 1 `tc` seat; 0 coordinator rows; `transaction_assignments.ended_at` present (m1415). The file's step 0 refuses otherwise. Re-read live 2026-12-15 (lane QS): the qual is `(has_brokerage_access(brokerage_id) AND (can_read_brokerage_books() OR is_tc_role()))`, 0 functions, 1 `tc` seat, 0 coordinator rows — MATCH; `ended_at` absent, so m1415 runs first.

**The change.** One `SECURITY DEFINER` function, `tc_assigned_to_transaction(transaction_id, brokerage_id)` (an active coordinator row of the caller, in the deal's tenant, is the deal's `coordinator_id` or holds a `transaction_assignments` row on it that has not ENDED, `ended_at IS NULL` — the same "assigned" as `resolveAssignedWork` / `readLiveAssignmentRows` and m1388's `tc_assigned_to_listing`; the ended-row clause is the lane QS correction of 2026-12-15, owner R6 ruling — the first text let a reassigned coordinator keep reading through its ended row), EXECUTE for `authenticated` and `service_role` only. `transactions_brokerage_staff_read` becomes `has_brokerage_access(brokerage_id) AND (can_read_brokerage_books() OR tc_assigned_to_transaction(id, brokerage_id))`.

**AFTER readback.**
- **Positive:** a coordinator assigned one test deal reads exactly 1 transaction; a broker still reads every deal of the tenant.
- **Negative:** a second coordinator of the same office with no assignment reads 0 transactions, and 0 when it names the first one's deal; the first coordinator reads 0 once a service write ENDS its assignment row and clears `coordinator_id`.

**Rollback** (file header, exact). Put the policy's USING back to the `is_tc_role()` arm, then drop the function.

**Not changed here.** `users_insert_transactions` keeps its `is_tc_role()` arm (a coordinator can still open a deal file; that is a product decision). The deal-document tables carry their own coordinator arms (m1348, Packet 2).

**Owner one-liner.** Today every transaction coordinator in your brokerage can read every deal through the API. After this runs, a coordinator reads only the deals you assigned to it; brokers and finance staff still read every deal.

---

## Packet — m1399: the coordinator roster and deal assignments are written by admins (lane Y5)

File: `supabase/migrations/m1399-the-coordinator-roster-and-deal-assignments-are-written-by-admins.sql` (round Y, lane Y5, gate G159-N12).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. One transaction. Independent of m1398.

**Why.** LIVE READ LR52: `transaction_assignments.tca_brokerage` and `transaction_coordinators.tc_brokerage` are each the table's only policy — ALL, PERMISSIVE, `{public}`, qual `(brokerage_id = current_user_brokerage_id())`. Any signed-in seat of the tenant, a coordinator included, can insert an assignment row naming itself on any deal, or edit the roster, whatever the app's gate says. The app now assigns only through `lib/transactions/tc-pool.ts` (seat gate first, then the service client).

**BEFORE readback.** Exactly 2 policies on the two tables, `tca_brokerage` and `tc_brokerage`, each qual and with_check `(brokerage_id = current_user_brokerage_id())`; 0 coordinators and 0 assignments (LR52; re-read live 2026-12-15 by lane QS — MATCH). The file's step 0 refuses otherwise.

**The change.** Each table: the ALL policy is replaced by a tenant SELECT policy and an ALL policy for `brokerage_id = current_user_brokerage_id() AND is_brokerage_admin()` in both USING and WITH CHECK. `is_brokerage_admin()` is the SQL mirror of `TENANT_ADMIN_USER_TYPES` (m602), the same roster the roster page's gate (`isAdminOrBroker`) reads.

**AFTER readback.**
- **Positive:** a coordinator still reads its own roster row; a broker inserts an assignment for a coordinator of its tenant (1 row).
- **Negative:** a coordinator's INSERT of an assignment naming itself is refused (42501); an agent's UPDATE of a roster row changes 0 rows.

**Rollback** (file header, exact). Drop the four new policies and recreate `tca_brokerage` and `tc_brokerage` as LR52 read them — with BOTH `USING` and `WITH CHECK (brokerage_id = public.current_user_brokerage_id())`. Lane QS correction, 2026-12-15: the live re-read shows both policies carry that `with_check`; the first rollback text omitted it. (A FOR ALL policy without WITH CHECK falls back to its USING, the same expression here, so the effect was equal; the text now restores the catalog as read.)

**Code precondition** (session-client writers of the two tables, this lane's scan): `app/dashboard/settings/team/tc/tc-actions.ts` (create, update and delete a coordinator, unassign) writes on the session client behind `requireTcAdmin`, whose roster is `is_brokerage_admin()`'s, so it keeps working. `lib/transactions/tc-pool.ts` and `lib/kernel/users.ts` write on the service client and are unaffected. No other file writes either table.

**Owner one-liner.** Today anyone signed in to your brokerage can put themselves on a deal as its coordinator through the API. After this runs, only your admins can change who coordinates a deal or who is on the coordinator list.

---

## Packet — m1414: signed-in and anonymous seats can no longer truncate a table (lane Y12, R-8, register OI-08)

File: `supabase/migrations/m1414-signed-in-and-anonymous-seats-can-no-longer-truncate-a-table.sql` (Wave 159 round Y, lane Y12; Step 7 of the owner sheet; no P-rank, it is hardening).

**Who runs it:** the owner, as the `postgres` role, in the SQL editor. No lane and no integrator applies it. Nothing in the file has been run: it was only parsed outside the repository.

**Why** (file lines 9–17). TRUNCATE is not a row-level-security command, so no policy can refuse it. LR51 (2026-12-07) read `anon` holding it on 809 of 813 public tables and `authenticated` on 810, with 0 public function bodies naming it. The public API exposes no TRUNCATE and no code here sends one (guard `test:wave159-y12` section J scans `app/`, `lib/`, `scripts/` and `supabase/functions`), so today it is an unused default; it stays a hole for any future path to a role that holds it. The default comes from the default table privileges of the roles that create tables in `public`, so every new table gets it again until those are changed too.

**BEFORE readback** (file lines 31–43): LR51's SQL verbatim; STOP unless `anon_truncate_tables` and `authenticated_truncate_tables` are above 0 and `public_functions_mentioning_truncate` is 0 (a function body naming it needs a lane to say whether it runs as the caller). Then read which roles hand TRUNCATE out by default (`pg_default_acl`) and save the names of the tables that do not hold the privilege today (4 for `anon` and 3 for `authenticated` on 2026-12-07), so a rollback can be exact.

**The change** (file lines 65–155), one transaction.
- **Step 0** refuses, changing nothing, when a role other than `postgres` or `supabase_admin` hands TRUNCATE to `anon`, `authenticated` or PUBLIC by default (it names each such role and never guesses), when the person running the file may not act as a role whose default must change, or when a table that exposes TRUNCATE belongs to a role the person may not revoke for (a silent no-op otherwise). It records how many tables `service_role` holds TRUNCATE on.
- **Step 1** `REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated, PUBLIC`.
- **Scope correction (integrator, 2026-12-09, read-only live read).**
  - **What the live database showed.** TRUNCATE is handed out by default in five schemas, not one: postgres's defaults in `public` and `storage`, and `supabase_admin`'s in `public`, `graphql`, `graphql_public` and `supabase_functions`. `postgres` may not act as `supabase_admin` (`pg_has_role` false). All 813 public tables are owned by `postgres`.
  - **Why the first version could not run.** Its Step 0 refused on `supabase_admin`, and its post-check counted every schema and every grantor, so it could only roll itself back.
  - **What the packet does now.** It checks and changes exactly what the runner can change: schema `public` (or global defaults), for grantors it may act as, which live means `postgres`.
  - **The named residual.** `supabase_admin`'s default is reported with `RAISE NOTICE` and is neither refused on nor passed silently. A table the platform role later creates in `public` would still hand TRUNCATE to `anon` and `authenticated`. None of the 813 is its today, and the N28 probe counts every public table live.
  - **Guard.** `test:wave159-y12` J22, with positive control J23, holds this rule.
- **Step 2** for each role step 0 found handing it out, `ALTER DEFAULT PRIVILEGES … IN SCHEMA public` (and global where the default is global) `REVOKE TRUNCATE ON TABLES FROM anon, authenticated, PUBLIC`, so a table created later does not re-acquire it.
- **Step 3** a post-check raises, and so undoes everything, unless `anon` and `authenticated` hold it on 0 tables, no default grants it, and `service_role` holds it on as many tables as before. `service_role` and `postgres` are never named. Every other privilege is untouched.

**AFTER readback** (file lines 44–51).
- **Positive:** `service_role` still holds TRUNCATE on the same number of tables; `authenticated` still holds select, insert, update and delete where it did; a table created by `postgres` in a non-production branch does not give `anon` or `authenticated` TRUNCATE; `scripts/n28-live-probe.ts --mode after` reports `TR-anon` and `TR-authenticated` PASS (the probe discovers this file like any packet and reads the privilege live on every public table).
- **Negative:** the LR51 SQL reads `anon_truncate_tables` 0 and `authenticated_truncate_tables` 0; the default-privilege read returns no row for `anon`, `authenticated` or PUBLIC; the N28 `--truncate-temp-copy` run reports every governed table REFUSED, for tenant A's seat and tenant B's.

**Rollback** (file lines 52–59): `GRANT TRUNCATE ON ALL TABLES IN SCHEMA public TO anon, authenticated` plus the default-privilege grants for the roles step 0 named. That is slightly wider than 2026-12-07 (it also reaches the 4 and 3 tables that never held it), so re-run the REVOKE for the table names saved at BEFORE to restore the exact shape.

**Risk.** No spend. Proof that no code needs TRUNCATE through `anon` or `authenticated`: guard section J reads comment-stripped source and finds 0 string literals in `app/`, `lib/` and `supabase/functions` that send a TRUNCATE statement or call a function named for one, with a planted statement as its positive control. The scripts that hold the word are guards and the probe generator, none of which opens a database client. Blind spots: SQL assembled from fragments, functions in the database (LR51 counted 0 on 2026-12-07, a read the owner repeats at BEFORE), and anything run as `service_role` or `postgres`, which this packet does not touch. A table created later by a role step 0 did not find is not covered by step 2; the AFTER read catches that.

**Owner one-liner.** Any signed-in person, and any anonymous visitor, is allowed by default to empty a whole table for every brokerage at once, if a way to ask ever appears. Nothing here asks today. This packet takes the permission away, and stops new tables from getting it back.

---

## Packet 19 — m1369: a stored secret is not readable by a signed-in browser (lane 159A4)

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, once `test:wave159-qr` §B traced 0 signed-in readers of a secret column on the integration head (67 service, 2 published escapes reached only from service roots); ledger `20261216145025`; Part 2 (`config`) stays HELD and was not sent; BEFORE (167 columns = the GRANT lists plus the 24 secrets, exactly), AFTER and 12 rolled-back probes over two tenants in round QZ evidence 08-m1472-m1369-applied.md.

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

**Code waiting on this packet — the session-client readers that stopped working when it ran, and where each one went (round QZ, lane QR).** Each line below read, filtered on or upserted a secret column through a session client: the signed-in user's own role. After the packet the database would refuse each one with 42501 (an upsert too: `ON CONFLICT DO UPDATE` reads `EXCLUDED.<col>`, which needs SELECT). Every one is MOVED: the gate stays on the session (tenant from the session, every error read), then the secret is read or written on the service client pinned to that tenant. `test:wave159-qr` §B re-derives the census and traces every client, and §E drives the ShowingTime and ISA doors with the packet emulated.

| Secret column | Code (file) | Exported function | Where it went |
|---|---|---|---|
| `platform_credentials.api_key` | `app/actions/seller-showings.ts` | `syncShowingTimeShowings`, `showingTimeConfirm`, `showingTimeReschedule`, `showingTimeDecline` | ONE module-private reader `showingTimeCredential(brokerageId, credentialId)` on the service client, pinned to the SESSION's brokerage, called only after the listing reach (`showingListingReach`) and the tenant check; a refused read says so in words ("could not be read — nothing was sent") instead of the old swallowed "not configured". Another tenant's credential id reads nothing (no row in the tenant). |
| `platform_credentials.api_key`, `.access_token` (presence filters `IS NOT NULL`) | `app/actions/settings/integrations.ts` | `getPlatformCredentials` | the two presence reads run on the service client after `getBrokerageId()` (the CREDENTIAL_ADMIN_ROLES gate), pinned to the tenant; the list itself stays on the acting client. |
| `platform_credentials.api_key`, `.access_token` | `lib/blog/wordpress-connection.ts` (`resolveWordPressCredential`), called by `app/actions/blog.ts` | `publishToWordPress` | called with the service client after `resolveBlogActor` (staff gate) and the tenant-pinned post read. Still dormant (no `cms` domain). |
| `integration_credentials.api_key` | `lib/content-intel/newsapi-ai.ts` (`resolveNewsApiAiKey`), called by `app/actions/newsletter/fetch-local-news.ts` | `fetchLocalNews` | the tenant's own key is read on the service client only for a staff seat (`isCrmContactStaff`) of the session's tenant; any other seat gets no tenant key read at all (`null` reader). Before, a refused read silently fell back to the platform's billed key. |
| `integration_credentials.api_key`, `.api_secret` (upsert) | `app/actions/crm-connect.ts` | `connectCrmAction` (brokerage branch) | upsert on the service client after the session gate and a staff-seat gate (`isCrmContactStaff`); `brokerage_id` from the session. |
| `agent_api_credentials.api_key`, `.api_secret` (upsert) | `app/actions/crm-connect.ts` | `connectCrmAction` (agent branch) | the same gates; a service pre-read refuses when the agent's row for that provider sits in another tenant, then the upsert runs on the service client keyed by the session's own agent. |
| `agent_api_credentials.access_token`, `.refresh_token` (upsert) | `app/api/integrations/oauth/[provider]/route.ts` | `GET` (OAuth callback, agent mailbox mirror) | stays on the SESSION client (row security still decides), as an UPDATE … `.select("id")` (needs SELECT on `id` only) then an INSERT when no row matched; a 23505 race retries the update, and a retry that matches nothing is reported, never read as success. |
| `social_media_accounts.access_token`, `.refresh_token` (upsert) | `app/api/social/oauth/[platform]/route.ts` | `GET` (social OAuth callback) | a new session gate first (the signed-in user must be the user the OAuth state names), then a staff-seat gate on the user's own row, then the upsert on the service client (`tokenWriter`), tenant from that row. |
| `social_media_accounts.access_token` | `lib/connections/resolve-scoped.ts` (`readSocialAccountCredential`) through `chooseTenantMetaPage` | `GET` (social OAuth callback) | `chooseTenantMetaPage` is handed the same gated service client. |
| `platform_credentials.access_token` | `lib/voice/twilio-tenancy.ts` (`resolveTenantTwilioCreds`), called by `lib/voice/isa-readiness.ts` (`resolveIsaCallingReadiness`) from the ISA pages (`app/dashboard/isa/calling/page.tsx`, `app/dashboard/isa/page.tsx`, `app/dashboard/voice/isa/page.tsx`) with the signed-in client | (page loaders) | NEW in round QZ (the earlier table missed it): every working brokerage would have been told "no Twilio" and the AI-call button hidden. The credentials are read on the service client, gated by step 1 (the caller's own client must read an active number of the tenant); only a yes / no leaves the function. |

That is 10 rows, 14 statements in 11 exported functions; every one is moved. **After the moves** (comment-stripped, `scripts/strip-comments.ts`; 5,470 files): **69 chains** read, filter on or upsert one of the 24 secret columns, in 44 files — the trace puts **67 on the service client, 0 on a session client, 2 UNRESOLVED**. The two unresolved sites are published escapes, each reached only from roots that build the service client:
- `lib/voice/twilio-tenancy.ts` (`platform_credentials`): reached through `lib/kernel/manager-signals.ts` SIGNAL_HANDLERS (an `Object.fromEntries` spread), `lib/intelligence/reaper-net.ts` lanes (`runReaperNet` uses `client ?? createServiceClient()`) and `lib/kernel/self-healing.ts` repairs — cron and worker objects the tracer does not follow; the ISA readiness caller above is traced and is service.
- `lib/social/inbound-social.ts` (`social_media_accounts`): reached through `lib/communications/inbound-record.ts` `inboundCompletionRedrivers()`, an object the completion supervisor's roots (the manager-signals cron, the completion-watch workflow, the twilio-sms-status webhook) call with the service client.
No browser component reads a secret column. Every other reader of these 24 columns uses the service client and is unaffected, including the census doors (`ai-listing-intake.ts`, `ai-offer-creation.ts`, `crm-pull-actions.ts`, `image-library.ts`, `social-dm.ts`, `tenant-connections.ts`, `tenant-webhooks.ts`, `api/workflow/trigger/route.ts`, the cron and webhook routes) and the lib readers whose client is a parameter, each traced to its callers.

**Narrower, never wider.** The row policies admit any `is_tenant_staff_seat()` (which includes `support` and `title_agent`); the moved doors gate on `isCrmContactStaff` (`lib/auth/crm-contact-staff.ts`), which drops `support`. A support seat connecting a CRM or a social account, or fetching local news with the tenant's key, is refused in words — the owner may widen it; no seat gained a read.

**`config` — Part 2, held.** `config` stays readable by the browser, because a column privilege cannot hide one jsonb key. It can carry a provider key: the IDX partner key, a Twilio auth token, or the Google Ads developer token copied from the environment. The session readers of `config`, and their state after this commit:
- `app/dashboard/settings/integrations/idx-broker/page.tsx`: **closed in this commit (SM-2).** The page no longer reads `platform_credentials` from the browser. It asks `getIdxBrokerCredentialView` in `app/actions/settings/integrations.ts`, which checks the session's tenant-admin seat and returns only the masked partner key and whether an API key is stored. A new key typed in the page replaces the stored one; the stored key never reaches the browser. The page's Disconnect button still updates the row from the browser and keeps working after this packet: it filters on `brokerage_id` and `platform` and sets `is_active` and `updated_at`, all non-secret columns.
- `app/actions/settings/integrations.ts` `getPlatformCredentials` (`:169`) and `app/actions/onboarding/tech-stack.ts` `getMaskedCredentials` (`:404`): server reads that mask `config` before returning it (`redactConfigSecrets`; `maskStaffSecret`).
- `app/api/integrations/test/[provider]/route.ts:94`: a server read that uses `config` to call the provider and does not return it.

**What changes for later work:**
- A column added to one of these nine tables is not readable by `anon` or `authenticated` until a `GRANT SELECT (<column>)` names it. A later migration that adds a non-secret column must grant it, or a browser read naming it is refused 42501.
- The schema-cache generators must read `information_schema.columns` as `postgres`, as they do today. That view lists only the columns the reading role may use.

**Blind spots of the census:**
- A table name held in a variable (`.from(table)`) is not found. The store-driven sweeps that do this run on the service client.
- A client is TRACED through the syntax tree (`scripts/packet-register.ts` makeClientTracer: parameters to every call site, static and dynamic imports, object maps, `??`, conditionals, locals). A use it cannot follow (a function handed away, an object returned to a caller, a class method) is UNRESOLVED with its location; the two such sites are the published escapes above. An upsert is counted (it reads `EXCLUDED`); a plain INSERT or UPDATE SET is not.
- Row-security policy expressions and SECURITY DEFINER functions are not subject to the caller's column privileges. 0 views and 0 public functions reference these tables' secret columns (LIVE READ 2026-12-07T21:25Z).
- No browser realtime subscription to these tables was found.
- jsonb keys inside `brokerage_settings.settings` / `social_accounts` and `global_settings.additional_settings` are not column-protected. Like `config`, they are held.

**Why the list above is not under the guard's register heading.** The guard (`scripts/wave159-b-guard.ts` §B) reads a table under the exact heading "Code waiting on this packet:" as code that uses schema only this packet creates. It marks any row STALE whose column is already in `scripts/schema-snapshot.ts`. Every column above is live, and this packet takes access away rather than creating schema. So a register row here would always read as STALE. This packet creates no schema, so it has no register rows; the list keeps the same name with a suffix, so the guard does not parse it.

## Packet 20 — m1370: a lead score is moved only by staff of the contact's tenant (lane 159B, from the catalog sweep, P0)

File: `supabase/migrations/m1370-a-lead-score-is-moved-only-by-staff-of-the-contacts-tenant.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** any time; it depends on no other packet.

**What is open today** (LIVE READS LR82 2026-12-07T21:13:25Z, LR89 21:13:33Z, LR92 22:20:20Z):
1. `public.adjust_lead_score(p_contact_id uuid, p_adjustment integer, p_reason text)` is SECURITY DEFINER, owned by `postgres`, with no `search_path` setting.
2. EXECUTE is granted to PUBLIC, `anon`, `authenticated` and `service_role`.
3. Its whole body adds `p_adjustment` to `contacts.engagement_score` WHERE `id = p_contact_id`. It has no tenant, seat or reach check, and as `postgres` no contacts policy holds it.
4. One overload. No public function calls it. 4 contacts, all 4 with a score.

**Consequence:** anyone with the project's public key, signed in or not, can call `/rest/v1/rpc/adjust_lead_score` and move any tenant's contact score by any amount. The score feeds lead ranking and routing.

**Callers in the repository** (comment-stripped search of app, lib, components, hooks, supabase/functions and services): one.

| File | Function | Client | Once applied |
|---|---|---|---|
| `app/actions/ai-showing-management.ts:1047` | `aiAnalyzeShowingFeedback` | session (signed-in user) | **Unchanged for a staff seat of the contact's tenant.** The contact comes from a feedback row the caller just read through RLS. A non-staff seat, or a contact of another tenant, is refused 42501. |

No cron, webhook or service-role path calls it. `scripts/555-create-advanced-ai-systems-schema.sql` is a script, not a caller.

**Code follow-up (not a register row; the function is live, so nothing waits on schema):** `aiAnalyzeShowingFeedback` does not read the rpc's `{ error }`. After this packet a refusal leaves the score unmoved while the analysis is still returned. It should read and relay the refusal (CLAUDE.md §3).

**BEFORE readback** (file lines 41–47; STOP if any differs):
```sql
SELECT p.prosecdef, p.proconfig, p.proacl::text FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'adjust_lead_score';                    -- t | NULL | {=X/postgres,…,anon=X/postgres,authenticated=X/postgres,…}
SELECT has_function_privilege('anon', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE');   -- t
SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = 'public' AND p.proname = 'adjust_lead_score';                    -- 1
```
Rows this packet changes: **0**. It replaces a function body and changes grants; it writes no row.

**The change** (one transaction, file lines 49–81):
1. Lines 51–75: the same signature, return type and arithmetic. An END-USER caller is refused 42501 unless it is a tenant staff seat (`is_tenant_staff_seat()`, LR86: no vendor, no contact) AND the contact is in its tenant (`contacts.brokerage_id = current_user_brokerage_id()`). `search_path` is pinned.
   - The end user is marked by the JWT role claim (`authenticated` / `anon`). Inside a SECURITY DEFINER function `current_user` is the owner, so the claim decides; PostgREST sets it on every request.
   - `service_role` and the SQL editor are not end users and pass.
2. Lines 77–79: revoke EXECUTE from PUBLIC and `anon`; `authenticated` and `service_role` keep it.

**AFTER readback** (file lines 83–94):
```sql
SELECT has_function_privilege('anon', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE'),
       has_function_privilege('authenticated', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE'),
       has_function_privilege('service_role', 'public.adjust_lead_score(uuid,integer,text)', 'EXECUTE');      -- f, t, t
```
- **Positive:** a test agent of tenant A (`BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = '{"sub":"<agent>","role":"authenticated"}'; … ROLLBACK`): `SELECT public.adjust_lead_score('<tenant A contact>', 1)` returns and the score moves by 1.
- **Positive:** as `service_role`: `SELECT public.adjust_lead_score('<any contact>', 0)` returns.
- **Negative:** as `anon`: the same call is refused (permission denied, 42501).
- **Negative:** a test agent of tenant B on tenant A's contact: 42501 "That contact is not in your brokerage."
- **Negative:** a client-portal (contact) or vendor seat of tenant A: 42501.

**Rollback** (file lines 96–112, exact inverse): restore the LR92 body (quoted in the file), reset `search_path`, and grant EXECUTE back to PUBLIC, `anon`, `authenticated` and `service_role`.

**Code waiting on this packet:** none (no schema added; the function already exists live).

## Packet 21 — m1371: an invitation never seats someone above what its inviter may assign (lane 159B, from the catalog sweep, P0 role)

File: `supabase/migrations/m1371-an-invitation-never-seats-someone-above-what-its-inviter-may-assign.sql` (lane 159B).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** any time; it depends on no other packet. It composes with m1373 either way.

**What is open today** (LIVE READS LR90 2026-12-07T21:44:03Z, LR93 22:20:25Z):
1. `user_invitations_tenant_write` (ALL, roles `public`) is, for USING and WITH CHECK alike, `brokerage_id = current_user_brokerage_id() AND current_user_type() IN ('broker','broker_admin','admin','team_lead')`. It does not bound the invited `user_type`.
2. `user_invitations.user_type` has no CHECK. `authenticated` and `anon` hold `arwdDxtm`. The one trigger touches `updated_at` only. 0 invitations.

**Consequence (P0, a working path today):**
1. A team lead POSTs a `user_invitations` row with `user_type` `admin` (or `broker`) and `invited_by` = themselves.
2. `resendInvitationAction` (`app/actions/admin/invitations.ts:143`) admits a team lead and reaches an invitation that seat sent.
3. `redispatchInvitation` (`lib/kernel/users.ts`) sends the auth invite with the row's `user_type` in its metadata. `handle_new_auth_user` seeds `users.user_type` from it (LR79), and the redispatch writes the same type onto the user row.

So a team lead can mint a tenant admin. The resend door trusts the row; it does not re-check the type against the resender.

**The app door that already bounds it:** `app/actions/admin/invite-user.ts` `inviteUser`.
- A team lead may assign only `BROKERAGE_ASSIGNABLE_ROLES` (agent, tc, team_lead, compliance_officer, vendor; line 62).
- Only platform staff may assign `SUPERADMIN_ONLY_ROLES` (superadmin; line 69).

This packet writes that same bound into the policy, so the REST door and the app door agree. The tenant-admin arm stays the policy's own roster (broker, broker_admin, admin); each is in `TENANT_ADMIN_USER_TYPES` (`lib/auth/resolve-user-role.ts`). `broker_owner` is absent from the live policy and is not added, because no code writes this table on a session client.

**Owner question (not changed here):** the app lets a team lead invite a `compliance_officer`, a seat ranked above `team_lead` (`ROLE_AUTHORITY_RANK`, `lib/auth/role-grants.ts:98`). The packet mirrors the app; narrowing it is the owner's ruling.

**Writers and readers in the repository:** every one uses the service client and is not judged by this policy.
- Writers: `lib/kernel/users.ts` (insert, update, redispatch, reopen), `lib/kernel/sponsor-conversion.ts:994`, `app/actions/admin/invitations.ts:188` (revoke), `app/actions/superadmin/tenant-users.ts:412`, `lib/onboarding/state-machine.ts` (first-login acceptance).
- Readers: `app/actions/admin/invitations.ts:95`, `app/actions/onboarding/ensure-agent-brokerage.ts:115`, `app/actions/superadmin/tenant-users.ts:104`.

No working path changes; only a seat's REST write is narrowed.

**Code follow-up:** `resendInvitationAction` should re-check the invitation's `user_type` against the resender's tier (the `inviteUser` bound). After this packet no seat can write such a row, but a row written before it, or by a future door, would still be honoured.

**BEFORE readback** (file lines 43–48; STOP if any differs):
```sql
SELECT policyname, cmd, qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_invitations' ORDER BY 1;  -- 2 rows (LR93)
SELECT count(*) FROM public.user_invitations;                                                                         -- 0
SELECT count(*) FROM pg_constraint WHERE conrelid = 'public.user_invitations'::regclass AND contype = 'c'
   AND pg_get_constraintdef(oid) ILIKE '%user_type%';                                                                 -- 0
```
Rows this packet changes: **0**. It changes one policy; it writes no row.

**The change** (one transaction, file lines 50–72): `ALTER POLICY user_invitations_tenant_write`.
- **USING:** a team lead reaches only invitations of a type a team lead may assign; tenant admins reach every invitation of the tenant.
- **WITH CHECK:** the written row is never `superadmin`. A team lead's row must be of a team-lead type AND name the team lead as `invited_by`, so a forged inviter cannot place the row in someone else's reach.

**AFTER readback** (file lines 74–86):
```sql
SELECT qual, with_check FROM pg_policies WHERE schemaname = 'public' AND tablename = 'user_invitations'
   AND policyname = 'user_invitations_tenant_write';                                   -- both name team_lead with the five types
```
- **Positive:** a test team lead of tenant A (`BEGIN; SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claims = …; … ROLLBACK`) inserts a row with `user_type` `agent` and `invited_by` = themselves: 1 row.
- **Positive:** a test admin of tenant A inserts `user_type` `broker`: 1 row.
- **Positive:** the app's own invite (`inviteUser` → `lib/kernel/users.ts`, service role) is unchanged.
- **Negative:** the team lead inserts `user_type` `admin`: "new row violates row-level security policy" (42501).
- **Negative:** the team lead inserts `agent` with `invited_by` = another user: 42501.
- **Negative:** the admin inserts `superadmin`: 42501.
- **Negative:** the team lead updates an `admin` invitation: 0 rows.

**Rollback** (file lines 88–93, exact inverse): restore the LR93 text of `user_invitations_tenant_write`.

**Code waiting on this packet:** none (no schema added).

## Packet — m1400: a compliance correction is appended in jurisdiction and never rewrites a signed original (lane Y6, gate G159-N13)

File: `supabase/migrations/m1400-a-compliance-correction-is-appended-in-jurisdiction-and-never-rewrites-a-signed-original.sql` (wave 159 round Y, lane Y6; owner addendum 2026-12-09 §2D).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** after m1349 and m1375. It creates no table and no column.

**Why** (file lines 3–27). The code already holds the rule: the deal desk and the deal-work rule admit a compliance officer only on a deal inside the officer's current compliance grant; the deal record door saves the officer's change through the one compliance write (reason, version, audit row) and, once the deal is closed, appends a `transaction_corrected` line to the deal's history; the document door never deletes a signed original or a closed deal's document. A signed-in browser's client does not pass through those doors, so this packet is the database's half.

**BEFORE readback** (file lines 29–37; STOP if a precondition in STEP 0, lines 39–54, refuses): the policies, row security and triggers of `transactions`, `transaction_timeline` and `transaction_documents`; the type of `transaction_documents.signature_status`; the count of `transaction_corrected` lines (0 before the code ships).

**The change** (one transaction, file lines 56–191):
1. `deal_correction_is_append_only` on `transaction_timeline`: a `transaction_corrected` line refuses UPDATE, and DELETE while its deal exists.
2. `signed_original_is_kept` on `transaction_documents`: a signed original is never deleted and its file is never swapped; no document of a closed or ended deal is deleted (all while the deal exists — a deal's own purge still cascades).
3. `compliance_officer_changes_deals_in_jurisdiction` — a RESTRICTIVE UPDATE policy on `transactions`: a `compliance_officer` seat changes a deal only inside its recorded jurisdiction (the `placeInGrant` rule: fewer than two active offices, a tenant grant, its own deal, an office or team its grant or its own office names). It narrows only that seat; it widens nothing.

**AFTER readback** (file lines 193–204, each probe inside `BEGIN … ROLLBACK` on a test tenant):
- **Positive:** an officer granted office A updates a deal of office A: 1 row. The tenant owner (leadership grant) updates a deal of office B: 1 row (unchanged). The service role deletes an unsigned draft of an open deal: 1 row.
- **Negative:** the same officer updates a deal of office B: 0 rows. The service role changes a `transaction_corrected` line, deletes a signed document of a live deal, or swaps its `storage_url`: each an error naming the rule.

**Rollback** (file lines 206–216, exact inverse — the packet only adds objects): drop the policy, the two triggers and their four functions.

**Not changed here (owner decisions):** what a compliance officer READS (the reviewer's tenant-wide read, R2A-06 / OI-F2-3) and who approves or signs a CDA (OI-Q-1).

**Code waiting on this packet:** none (no schema added; no code names an object this packet creates).

## Packet — m1401: a platform write to a tenant's seller decisions needs an independently approved grant (lane Y6, gate G159-N25)

File: `supabase/migrations/m1401-a-platform-write-to-a-tenants-seller-decisions-needs-an-independently-approved-grant.sql` (wave 159 round Y, lane Y6; owner addendum 2026-12-09 DG-09).

**Who runs it:** the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it.

**Apply order:** any time after m1400. It creates no table and no column.

**Why** (file lines 3–27). The code already holds the rule: `decideSupportGrant` (`lib/platform/impersonation.ts`) decides the grant — an active full support session in this tenant with a reason and a bounded duration, and either another staff member's standing approval or a bounded break-glass no independent reviewer rejected; the grant doors refuse self-approval; the seller-decision doors write a platform staff member's entry only under that grant, carrying `acted_as` (before and after), tell the audience, and record every refused attempt. This packet is the database's half.

**BEFORE readback** (file lines 29–37; STOP if a precondition in STEP 0, lines 39–51, refuses): the policies and row security of `activities` and `superadmin_audit_log`, the triggers on `superadmin_audit_log`, the count of `support_grant.%` rows (none before the code ships), and the count of seller-decision rows already written by a platform seat outside its own tenant.

**The change** (one transaction, file lines 53–114):
1. `support_grant_rows_are_honest_history` / `support_grant_rows_are_append_only` on `superadmin_audit_log`: a support-grant row is never changed or deleted; an approval or a review names an existing session and a named platform staff member who is NOT the session's actor; a break-glass is declared only by the session's actor.
2. Three RESTRICTIVE policies on `activities` for `authenticated`: a `seller.%` row is inserted only into the writer's own tenant, and never updated or deleted. They narrow; they widen nothing.

**AFTER readback** (file lines 116–130, each probe inside `BEGIN … ROLLBACK`):
- **Positive:** another platform staff member's approval row for a test session: 1 row. The listing's own agent inserts a seller-decision row in their tenant: 1 row (unchanged).
- **Negative:** the session's own actor approves it: error. An approval with no actor: error. An UPDATE of a support-grant row: error. A platform staff member's browser inserts a seller-decision row into a tenant that is not its own: refused by row security. The agent deletes a seller-decision row: 0 rows.

**Rollback** (file lines 132–140, exact inverse — the packet only adds objects): drop the three policies, the two triggers and their function.

**Code waiting on this packet:** none (no schema added; no code names an object this packet creates).

## Packet — m1402: a website runs the live agent only after its owner proves it (lane Y7A, round Y, G159-N16 / N19)

File: `supabase/migrations/m1402-a-website-runs-the-live-agent-only-after-its-owner-proves-it.sql` (wave 159 round Y, lane Y7A).

**Who runs it:** the owner, in the SQL editor, as postgres. No lane and no integrator applies it. No live read was made by the lane.

**Why** (file lines 10–22). The code already fails closed without it. The live agent runs on a website outside the platform only
when the widget's tenant has PROVED that exact host and, for an agent's or a team's embed, GRANTED it for live voice. The record is
`tenant_custom_domains.verification.ownership` / `.grants`, an existing jsonb column. Every website already typed into
`embed_widgets.allowed_domains` is held to text chat until a new proof. This packet adds the database's half of three of those rules.

**BEFORE readback** (file lines 24–39):
- B1: RLS is on for both tables.
- B2: the ownership states stored.
- B3: rows STEP 1 would reject (must be 0).
- B4: duplicate ticket ids STEP 2 would reject (must be 0).
- B5: the legacy inventory, meaning every embed that lists a website.

Rows this packet changes: **0** on `tenant_custom_domains` and `embed_sessions`. It adds one `audit_log` line per B5 row.

**The change** (one transaction, file lines 41–78):
- **STEP 1:** a CHECK that a `proved` ownership record carries the person who ran the check, a sha-256 of its evidence and a
  lapse date. Added NOT VALID, then VALIDATE.
- **STEP 1b:** a CHECK on the ownership state vocabulary.
- **STEP 2:** a unique index `(embed_widget_id, metadata->>'ticket_jti')` that closes the race between the session route's replay
  read and its insert.
- **STEP 3:** the legacy inventory, written as `embed_origins_quarantined` audit lines with `user_id` NULL. No person or scheduler
  is recorded as having approved anything, and nothing on `embed_widgets` changes.

**AFTER readback** (file lines 80–101):
- **Positive:** A1 shows both constraints validated.
- **Positive:** A2 shows the index exists.
- **Positive:** A3 equals B5's count.
- **Positive:** A4, a proved row with its person, evidence and lapse date, inserts (rolled back).
- **Negative:** A5, a row saying `proved` with no person and no evidence, is refused 23514.
- **Negative:** A6, a second session row with the same ticket id for the same embed, is refused 23505.
- After applying, the integrator regenerates the CHECK vocabulary cache (CLAUDE.md §3).

**Rollback** (file lines 103–111): drop both constraints and the index; the audit lines are history and stay. The code keeps
enforcing every rule. Only the STEP 2 race reopens, bounded by the per-IP and per-widget throttles.

**Code waiting on this packet:** none. The code names nothing the packet creates. It reads `23505` generically, and its
replay read uses the existing `embed_sessions.metadata` column.

**Owner one-liner.** A widget used to run the paid live video agent on any website typed into it. Now a website must be proved
by its owner (a DNS record or a file) and granted to the agent before that happens. This packet makes the database refuse a proof
with no evidence, and a credential used twice.

## Packet — m1403: one active row per phone number (lane Y7A, round Y, G159-N26)

File: `supabase/migrations/m1403-one-active-row-per-phone-number.sql` (wave 159 round Y, lane Y7A).

**Who runs it:** the owner, in the SQL editor, as postgres. No lane and no integrator applies it. No live read was made by the lane.

**Why** (file lines 9–15). Every door that adds a number the tenant already holds goes through
`lib/voice/number-provisioning.ts` `attachOwnedNumber`:
- GUARD 1 refuses a number that is active anywhere on the platform.
- GUARD 2 refuses a number that is not in THIS tenant's own carrier account. That includes a port that has not landed.
- The SID stored is the carrier's. A typed SID that differs is refused.

The code cannot close the race between GUARD 1's read and the insert. This index does.

**BEFORE readback** (file lines 17–29):
- B1: numbers active more than once (must be 0; STEP 1 refuses otherwise).
- B2: scoped lines with no owner (must be 0).
- B3: active lines of a tenant that has left. This is owner review; a carrier release is a provider action, never SQL.
- B4: RLS is on.

Rows this packet changes: **0**.

**The change** (file lines 31–51):
- **STEP 1:** a guard block that refuses while B1 has rows.
- **STEP 2:** `create unique index concurrently … (phone_digits) where is_active and phone_digits is not null`. Run it on its own,
  outside a transaction.
- **STEP 3:** a CHECK that a team line names its team and an agent line names its agent. Added NOT VALID, then VALIDATE.

**AFTER readback** (file lines 53–70):
- **Positive:** A1–A3 show the index exists and is valid, and the constraint is validated.
- **Positive:** A4, the same number stored INACTIVE beside its active row, is admitted (rolled back).
- **Negative:** A5, the same number stored ACTIVE a second time, is refused 23505.
- **Negative:** A6, a team line with no team, is refused 23514.
- After applying, the integrator regenerates the CHECK vocabulary cache.

**Rollback** (file lines 71–75): drop the index (concurrently) and the constraint. GUARD 1 and GUARD 2 still refuse in code. Only
the read-then-insert race reopens.

**Code waiting on this packet:** none. `attachOwnedNumber` already reads a `23505` from its insert as "already in use on this
platform".

**Owner one-liner.** A phone number can be live in one workspace only, and only once the carrier confirms the workspace holds it.
This packet makes the database refuse a second live copy, even when two requests arrive at the same moment.

## Packet — m1404: an SSO domain routes logins only once its tenant proves it by DNS (lane Y7B)

File: `supabase/migrations/m1404-an-sso-domain-routes-logins-only-once-its-tenant-proves-it-by-dns.sql` (round Y, lane Y7B; owner ruling Q3, addendum DG-03).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. No lane and no integrator applies it. Run m1405 right after it.

**Why** (file header). Ruling Q3: the platform hosts no tenant domain; a tenant proves it controls its own e-mail domain, it does not point that domain at us. Until now the only "proof" was an active custom domain of the same name (R2C-07, lane 159F4), and `UNIQUE(email_domain)` let the first tenant to TYPE a domain hold it forever, unproven. There is no column that records a proof.

**BEFORE readback** (file lines 37–48): `domain_proof` absent; the unique constraints (record `UNIQUE (email_domain)`'s name); the indexes, policies and anon/authenticated grants of the table (record them); the status inventory; no duplicate `email_domain`.

**The change.** (1) `domain_proof jsonb` with a shape CHECK (NULL or an object with `v = 1`): the one-time TXT challenge, its status, the authoritative name servers, the stored evidence of every check, the pinned issuer and audience, the subdomains approved by name, the quarantine record. (2) `UNIQUE(email_domain)` becomes a partial unique index on proven domains (`domain_proof->'primary'->>'status' = 'verified'`): unproven claims coexist, the first proof holds the domain. (3) Trigger `tenant_sso_identity_domain_free`: one workspace per identity domain, primary or approved subdomain (23505). (4) Trigger `tenant_sso_connections_service_only`: anon and authenticated never insert, update or delete a connection, so a browser session cannot forge a proof (42501). The product writes the table only on the service client (2 files).

**AFTER readback** (file lines 49–58).
- **Positive:** the column exists; the partial index and both triggers exist; `UNIQUE (brokerage_id)` remains; in a rolled-back transaction two unproven claims of one domain by two test brokerages both insert.
- **Negative:** the second of two proven claims of one domain is refused 23505; a malformed `domain_proof` is refused 23514; a signed-in browser's `PATCH` or `POST` on the table is refused 42501.

**Rollback** (file lines 59–73, exact): drop both triggers, both functions and the partial index; restore `UNIQUE (email_domain)` under its recorded name; drop the CHECK and the column. Every SSO sign-in is then refused again by the code (absent column, fail closed).

**Risk.** None for password, magic-link or OAuth sign-in. Before the packet the code refuses every SSO sign-in and the card says why (`SSO_PROOF_UNAVAILABLE`); after it, SSO works only for domains proven by DNS.

**Code waiting on this packet:** none now. m1404 was applied live on 2026-12-16 (ledger 20261216035026, round QZ evidence 02-applies.md §35) and the schema caches were regenerated from live (§57), so `tenant_sso_connections.domain_proof` is in `scripts/schema-snapshot.ts`. The 2 register rows that waited here (`readSsoConnections`, `writeSsoDomainProof`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

Every other door reaches the column only through these two functions (`app/actions/tenant-sso.ts`, `app/auth/callback/route.ts`); before the packet the read answers "proof unavailable" in words and the write answers `SSO_PROOF_UNAVAILABLE` — nothing is saved and no sign-in is routed.

**Owner one-liner.** Today a workspace can type a company's e-mail domain and, on a project with SAML on, send that company's sign-ins to an identity provider it chose. After this packet a domain signs in only once its owner has published our one-time DNS record — and nobody has to point a website at us.

## Packet — m1405: a legacy SSO connection is quarantined until its domain is proven (lane Y7B)

File: `supabase/migrations/m1405-a-legacy-sso-connection-is-quarantined-until-its-domain-is-proven.sql` (round Y, lane Y7B; addendum DG-05, owner ruling Q5). Data only; needs m1404.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor, right after m1404. Two parts, each its own transaction: Part A records the quarantine; Part B (recommended) ends the sessions a quarantined connection admitted.

**Why.** Every existing connection was saved before proof was required; an `active` one routes its domain's sign-ins with no proof. The code already refuses them at `/auth/callback` (fail closed); this packet records it per row, without deleting anything, and issues each a fresh challenge.

**BEFORE readback** (file lines 36–44): m1404 applied (1 row); the status inventory; the rows Part A changes (`domain_proof IS NULL`); the SSO sessions Part B ends, by provider.

**The change.** Part A: each row with no proof gets a `domain_proof` with a fresh 64-hex-character challenge for its own `email_domain` (7-day expiry), and — when it was `active`/`error` or holds a provider — a quarantine record holding what it was (status, provider id, activation time, error); `active`/`error` become `pending` with a plain sentence saying how to re-prove; the provider id is KEPT so the proven connection adopts it and its users keep their sign-in identities. Part B: deletes from `auth.sessions` the sessions of SSO identities whose provider belongs to a quarantined connection.

**How a broker re-proves it.** Settings → Users → SSO / SAML shows "Paused for re-proof" and the record `_vipagents-sso.<domain>` with its value. Publish it at the domain's DNS provider, press Verify: the platform reads it from the domain's authoritative name servers, stores the evidence, adopts the kept provider (or registers a new one for the proven domain only), pins issuer and audience, and sets the row active; the quarantine record keeps its history with `released_at`.

**AFTER readback** (file lines 45–53).
- **Positive:** no row has a NULL `domain_proof`; the row count is unchanged; every formerly active/error row is `pending`, quarantined, with its provider id kept in both places; tokens are distinct.
- **Negative:** no row is `active` without a verified proof; after Part B no session remains for a quarantined provider; an SSO sign-in on a quarantined domain lands on `/login?sso=refused`.

**Rollback** (file lines 54–65, exact for Part A): each row restored from its own quarantine record and `domain_proof` set back to NULL; Part B cannot be undone (people sign in again). A rolled-back row is still refused by the code.

**Code waiting on this packet:** none (it adds no schema; the code already treats every unproven row as quarantined).

**Owner one-liner.** Every SSO connection set up before today stops signing people in until its workspace proves it owns the domain; nothing is deleted, and the broker turns it back on from the same settings card.

## Packet — m1415: a reassigned coordinator's assignment is ended, not deleted (lane Y5 follow-up)

File: `supabase/migrations/m1415-a-reassigned-coordinators-assignment-is-ended-not-deleted.sql` (round Y follow-up, lane Y5; gate G159-N12, owner ruling §2C: an assigned TC sees only the deals actually assigned to them). **Apply it FIRST of the coordinator packets** (lane QS correction, 2026-12-15): m1398, m1388 Part A, m1348 and m1383 — and the corrected R-3 text — read `transaction_assignments.ended_at` so that an ENDED assignment admits nobody, and each of their step 0 blocks refuses, changing nothing, until this column exists. Independent of m1399. It was written as m1404 and renumbered by the integrator: m1404 is the SSO packet above.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why.** When a deal's primary coordinator is reassigned, `lib/transactions/tc-pool.ts` `writeCoordinatorAssignment` ends the previous coordinator's `transaction_assignments` row (`ended_at` / `ended_by`, never deleted). Every access reader goes through the one read `lib/auth/agent-work-oversight.ts` `readLiveAssignmentRows`, which ignores an ended row. The admin may instead keep them as a named helper (`is_primary = false`, `ended_at` NULL), and the choice is recorded on the same receipt (`previous_coordinator: access_ended | kept_as_named_helper`).

**The change.** It adds `ended_at timestamptz` and `ended_by uuid` (FK to `users.id`, on delete set null). The backfill marks every existing `is_primary = false` row as ended, because before this column the single writer only ever demoted a primary and never added helpers. LR52 counted 0 assignment rows live.

**BEFORE readback** (file lines 22–25): the two columns are absent (0 rows), and `is_primary = false` rows number 0.

**AFTER readback** (file lines 27–29):
- **Positive:** the column query returns 2 rows.
- **Negative:** no `is_primary = false` row has `ended_at` NULL.
- Then regenerate the schema caches so `transaction_assignments` lists `ended_at` and `ended_by`.

**Rollback** (file lines 31–39, exact): drop both columns. The code keeps working because it fails closed without them. **Order:** roll back m1348, m1383, m1388 Part A and m1398 first. A policy naming `ended_at` makes the DROP COLUMN refuse (2BP01); a `LANGUAGE sql` function body records no dependency, so with m1398 still in place the drop would succeed and every read of `public.transactions` reaching `tc_assigned_to_transaction()` would then ERROR 42703.

**BEFORE re-read live 2026-12-15 (lane QS):** `ended_at` / `ended_by` absent (0 rows); `is_primary = false` rows 0 — MATCH.

**Code waiting on this packet:** none now. m1415 was applied live on 2026-12-16 (ledger 20261216030208, round QZ evidence 02-applies.md §13) and the schema caches were regenerated from live (§57), so `transaction_assignments.ended_at`, `transaction_assignments.ended_by` are in `scripts/schema-snapshot.ts`. The 4 register rows that waited here (`endCoordinatorAssignment`, `writeCoordinatorAssignment`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

Until the packet is applied, a non-primary row admits nobody (fail closed), and a named-helper request is refused. Ending a previous primary works either way: it is demoted, and the live read keeps primaries only.

**Owner one-liner.** When you hand a deal to a different coordinator, the old one stops seeing it, unless you choose to keep them on as a named helper. Nothing is deleted, and the history stays.

---

## Packet — m1406: a twin is used only within the grant its owner gave (lane Y8, DG-02, gate G159-N15)

File: `supabase/migrations/m1406-a-twin-is-used-only-within-the-grant-its-owner-gave.sql` (wave 159 round Y, lane Y8; addendum 2026-12-09 §3 DG-02).

**Who runs it:** the owner, in the Supabase SQL editor. No lane and no integrator applies it. **Apply order:** m1406, then m1407.

**Why** (file lines 7–35). `agent_voice_consents` records that a person consented to their cloned voice, for which uses and
until when. It does not record where the twin may appear (in the app, the client portal, email, text, inbound or outbound
calls, a named website), to whom (self, own team, known contacts, leads, the public), with which words (reviewed by a person,
an approved template, written by the AI), the device and network the grant came from, who recorded it and how, a fingerprint
of the evidence, or which faces it covers. DG-02 needs all of that in one versioned ledger, asked at every render, call and
playback (`lib/did/speech-route.ts` `checkTwinGrant`). The packet extends the existing table; it does not add a second one.

**BEFORE readback** (file lines 49–65; STOP if any differs): the column query returns 3 rows (`consented_by_user_id` NO,
`elevenlabs_voice_id` NO, `source` NO; the three new columns absent); 29 columns; the `agent_voice_consents_one_live` index is
`WHERE (revoked_at IS NULL)`; record the row and live-row counts; the six constraint names return 0 rows.

**The change** (one transaction, file lines 118–197):
- three columns: `twin_grant jsonb` (the terms, exactly `lib/did/contract.ts` `TwinGrantTerms`), `evidence_sha256 text` (the
  fingerprint the one writer computes), `likeness_ids text[] NOT NULL DEFAULT '{}'` (the faces it covers, GIN-indexed);
- `elevenlabs_voice_id`, `consented_by_user_id` and `source` lose NOT NULL — a face-only grant names no voice, and STAFF
  EVIDENCE IS NOT CONSENT: a row staff record has no consenter and no door, so it is never live;
- six CHECKs hold that shape in the database: a null consenter exists only on a `staff_recorded_evidence` row; a consent row's
  grant names the consenter as both the identity and the hand that recorded it; a staff row's recorder is not the person; the
  terms carry a method, an identity and non-empty channels / audiences / script kinds; the fingerprint is 64 hex; a row names a
  voice or a face;
- `agent_voice_consents_one_live` is re-created so an evidence row and a face-only row never collide with the one live consent.
Nothing is backfilled; every existing row satisfies every new CHECK.

**AFTER readback** (file lines 67–89): 6 column rows (the three NOT NULLs dropped, the three columns present), 32 columns, 6
constraints, the new index predicate, `agent_voice_consents_likeness_ids` present, row counts unchanged.
- **Positive:** inside `BEGIN … ROLLBACK`, a face-only grant by its owner inserts 1 row; a staff evidence row (no consenter, no
  source, recorded by a staff user) inserts 1 row.
- **Negative:** each refused 23514 — a null consenter with no grant; a consenter on a `staff_recorded_evidence` row; a grant
  whose identity is not the consenter; a staff row recorded by the person themself; no voice and no face; a malformed
  fingerprint; terms with no fingerprint or an empty channel list; a consent row with no source.

**Rollback** (file lines 91–116, run after m1407's rollback): refuses itself while any face-only or staff-evidence row exists
(export them first — consent history is evidence), then drops the indexes, constraints and columns and restores the three NOT
NULLs and the m1125 index. Destructive: every grant's terms and fingerprint are lost; the consent rows stay.

**Until the owner runs it** (the code fails closed and says so): the grant reader gets 42703 and every surface says the grant
record "isn't switched on yet"; the writer gets PGRST204 and records nothing (it never retries without the grant, which would
record a wider consent than the person gave); a person's grant is refused BEFORE their existing consent is withdrawn; a website
widget in a twin's voice or face is refused; a face with no ledger row is judged by the pre-ledger rules (tenant, ready, its
agent still active). Voice consents recorded before the ledger keep working within their wording, never on a website
(`PRE_LEDGER_CONSENT_DECISION`, the owner's switch). A licensed stock voice needs none of this.

**Owner-held beside the SQL:** counsel's grant wording (`TWIN_GRANT_WORDING`, version `twin-grant-2026-12-09.pending`), the
pre-ledger switch, and the provider-side deletion of a withdrawn voice or face (a human task row is written today).

**Code waiting on this packet:** none now. m1406 was applied live on 2026-12-16 (ledger 20261216035241, round QZ evidence 02-applies.md §37) and the schema caches were regenerated from live (§57), so `agent_voice_consents.evidence_sha256`, `agent_voice_consents.likeness_ids`, `agent_voice_consents.twin_grant` are in `scripts/schema-snapshot.ts`. The 6 register rows that waited here (`readTwinGrantTerms`, `writeTwinGrantRow`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

`test:wave159-y8` is not yet a script in `package.json` (an integrator file). Until the integrator adds
`"test:wave159-y8": "tsx scripts/wave159-y8-guard.ts"`, rule (3) of the register reports these six rows as unproven.

## Packet — m1407: a twin grant is never rewritten, and its evidence is not read tenant-wide (lane Y8, DG-02)

File: `supabase/migrations/m1407-a-twin-grant-is-never-rewritten-and-its-evidence-is-not-read-tenant-wide.sql` (wave 159 round Y, lane Y8).

**Who runs it:** the owner, in the Supabase SQL editor, AFTER m1406. No lane and no integrator applies it.

**Why** (file lines 7–30). (1) Nothing in the database stops a consent row being edited or deleted — a service-role write could
widen a recorded grant, move it to another person, un-withdraw it or erase it, and the record would show only the result. The
code never does (every grant is a new row; the old one is stamped withdrawn), but "the code never does" is not evidence. (2)
The m1125 read policy lets every member of the tenant read every row; after m1406 a row holds the grantor's network address and
device and staff evidence notes.

**BEFORE readback** (file lines 32–42; STOP if any differs): one policy, `agent_voice_consents_tenant_read` (tenant only); no
user trigger; record the two privilege checks; `twin_grant` exists (m1406 applied); the three helper functions exist.

**The change** (one transaction, file lines 73–133): a trigger function and two triggers make the table append-only — UPDATE may
change only the one-time withdrawal stamp (`revoked_at`, `revoked_by_user_id`) and its reach (`revocation_reach`); a withdrawal
is final; DELETE is refused except the cascade from deleting the tenant or the agent (`pg_trigger_depth() > 1`); TRUNCATE is
refused. The read policy is re-created: the row's tenant AND (the row's own person — voice owner, consenter or the agent's own
seat — OR a tenant admin seat, exactly `TENANT_ADMIN_USER_TYPES`). `anon` and `authenticated` lose INSERT, UPDATE, DELETE and
TRUNCATE.

**AFTER readback** (file lines 44–59): one policy naming the four helpers; both triggers present; both privilege checks false.
- **Positive:** inside `BEGIN … ROLLBACK`, the withdrawal stamp on a live row (1 row), a `revocation_reach` stamp (1 row), deleting
  a test tenant (its rows cascade); the row's own agent and a compliance officer of the tenant each read the row.
- **Negative:** each refused 42501 — changing `allowed_uses`, widening `twin_grant`, un-withdrawing a withdrawn row, deleting a row,
  truncating the table; another agent of the same tenant reads 0 rows.

**Rollback** (file lines 61–71, exact inverse): drops both triggers and the function, re-creates the m1125 policy, restores the
grants to the values the BEFORE readback recorded.

**Writers and readers it keeps working** (read 2026-12-09): every write is the service client in `lib/did/voice-consent.ts` —
inserts (`recordVoiceOnlyConsent`, `writeTwinGrantRow`), the withdrawal stamp (`withdrawRowsById`, `withdrawVoiceConsent`, both
`.is("revoked_at", null)`), the reach stamp (`revokeClonedVoiceEverywhere`). No code path deletes a row. Every reader is the
service client; `app/actions/privacy/data-subject-requests.ts:488` reads only.

**Code waiting on this packet:** none (no column added).

---

## Packet — m1408: a legal acceptance receipt is an append-only event (round Y, lane Y9, DG-04, G159-N18)

File: `supabase/migrations/m1408-legal-acceptance-receipts-are-append-only.sql` (round Y, lane Y9). Binding text: addendum 2026-12-09 §3 DG-04 — append-only acceptance events, revisions distinguishable, "the `(email, tos_version)` upsert goes".

**Who runs it** (file lines 6–7): the owner, as `postgres`, in the Supabase SQL editor. No lane and no integrator applies it. It approves no legal text.

**Why** (file lines 9–18). The table's unnamed `UNIQUE (email, tos_version)` (from `scripts/l23-s01-tos-revenue.sql`) let the old upsert overwrite a person's earlier receipt from the signed-in banner, and refuses a second acceptance of the same version. The code already inserts only (`app/actions/public/tos-acceptance.ts` `appendReceipts`) and works before and after this packet: before it, a repeat is refused 23505, the earlier receipt is kept, and an older bare-version terms row is written under its text key (`<version>#<first twelve characters of the fingerprint>`).

**BEFORE readback** (file lines 34–45). STOP if any differs: the primary key, exactly one `UNIQUE (email, tos_version)` and the m1066 `content_sha256` CHECK; no trigger, or only m1353's `platform_tos_acceptances_document_receipt_is_final`; row-level security on; record the receipt counts (all, document receipts, text-keyed terms receipts).

**The change** (one transaction):
1. Drops every UNIQUE constraint and unique index whose columns are exactly `(email, tos_version)`, found from the catalog (the name was chosen by Postgres). A check refuses the whole packet if a non-primary unique index remains.
2. Adds the NON-unique lookup index `platform_tos_acceptances_email_version_idx`.
3. `platform_tos_acceptances_receipt_is_final()` (pinned `search_path`) refuses UPDATE and DELETE on every row and TRUNCATE on the table (23514). It extends m1353, which covered document receipts only; m1353's trigger and function are dropped if present. Running m1353 later re-adds its narrower trigger beside this one, which is harmless.
No table, column or policy is added.

**AFTER readback** (file lines 47–62), in one transaction that ends in ROLLBACK:
- **Positive:** two receipts of the same email and version insert (2 rows) — a repeat acceptance is its own event.
- **Negative:** an UPDATE of either receipt is refused 23514 ("A legal acceptance receipt is final … (UPDATE)"); a DELETE is refused 23514.

**Rollback** (file lines 64–74): only while no `(email, tos_version)` pair repeats (the file's first SELECT must return 0 rows; otherwise STOP — restoring the index would mean deleting acceptance evidence). Drop both triggers, the function and the lookup index; re-add `UNIQUE (email, tos_version)`; re-run m1353 lines 64–81 if it had been applied.

**Then the integrator:** regenerate `scripts/unique-indexes.ts` (its `platform_tos_acceptances` entry loses `email,tos_version`). No CHECK changes.

**Code waiting on this packet:** none (no schema added; the code inserts only and works with the index present or dropped).

---

## Packet — m1465: a team lead reads a contact by the team its agent is on now (round Z, lane ZA2, team-transfer reach)

File: `supabase/migrations/m1465-a-team-lead-reads-a-contact-by-the-team-its-agent-is-on-now.sql` (Wave 159 round Z, lane ZA2).

**Who runs it** (file line 4): the owner, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. No lane and no integrator applies it. Apply after m963 and m431; Step 0 (file lines 36–48) refuses the whole packet, changing nothing, when either is missing.

**Why** (file lines 8–22). The live policy `contacts.team_lead_read_team_contacts` (m963) admits a contact to a team lead on the team STAMPED on it at conversion, and on a STALE active `team_members` row. After an agent moves teams the old team's lead keeps reading that agent's contacts, while the app's gate (`lib/auth/contact-access.ts`) refuses them. A `team_lead` seat has no other SELECT policy on `contacts`, so every session read it makes follows this predicate.

**BEFORE readback** (file lines 36–48): Step 0 confirms m963 and m431 are applied (it refuses the whole packet, changing nothing, when either is missing); then read the current text of `contacts.team_lead_read_team_contacts` — it names `team_members` (the m963 rule).

**The change** (file lines 50–106, one transaction): the policy is rewritten to the code's rule (`lib/auth/lead-visibility.ts` over `lib/kernel/resolve-user-team.ts`, the app twin of `public.agent_team_id()`). A contact is in reach for a team lead of its tenant when the caller is the tenant principal, OR its agent is the lead's own agents row, OR its agent is on a led team NOW (one precedence rule), OR its stamped team is a led team AND its agent is not on some other team now. No table, column or CHECK is added.

**AFTER readback** (file lines 108–125): the policy text (it names `agent_team_id` and `is_tenant_principal_team_lead()` and no longer `team_members`), then probes on a TEST tenant, each inside BEGIN … ROLLBACK so nothing persists. Negative: after the agent moves teams (stale roster row left active) the old lead reads 0 rows of the contact. Positive: the new lead reads 1. Positive control: with no move the lead reads it, and an unassigned stamped contact is read only by its stamped team's lead.

**Rollback** (file lines 127–150): the exact inverse; restores the m963 policy text.

**Then the integrator:** no cache regeneration (no column or CHECK changes).

**Code waiting on this packet:** none. The app's gate, search, list, detail and team queue already apply the rule (`test:wave159-za2`, items 1–2 of its follow-up); until m1465 is applied, a team lead's own browser reads still follow m963.

---

## Packet — m1470: a real person on camera is filmed only with a recorded release (round Z, lane ZV, Z17 / RA06)

File: `supabase/migrations/m1470-a-real-person-on-camera-is-filmed-only-with-a-recorded-release.sql` (wave 159 round Z, lane ZV; owner request 2026-12-13: professional video posts and ads, with an on-camera release signed digitally on the spot and a guardian's consent for a minor). Independent of every other packet.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it. **Also owner-held, separately:** counsel reviews the release wording (`lib/video/video-staging.ts` `ON_CAMERA_RELEASE_TEXT`, version `2026-12-v1`) before the first real signature. This packet does not approve that text.

**Why** (file lines 13–19). A client giving a testimonial, or a local answering an interview question, is a real person on camera who is not the agent. The code checks for a recorded release before any render (`lib/video/video-render-hold.ts` `evaluateVideoRenderHold`), any post (`lib/video/video-staging.ts` staging rights check) and any paid ad (`lib/ads/launch-assembler.ts` `assembleAdFromCampaign`, `lib/ads/ad-creative-engine.ts` `packageVideoAdCreative`). Before this packet the only "consent" was a `video_metadata.testimonial_consent.verified` flag that nothing wrote and any editor of the project row could set. It is now a tombstone naming the survivor.

**Evaluated first** (file lines 21–26). `contact_consent_events` is the permission-to-contact ledger. `lib/kernel/compliance/check-suppression.ts` counts any consented row on a contact as the person's own consent to be messaged, so a media release written there would become permission to text that person. `agent_voice_consents` and `agent_did_consents` cover the agent's own likeness only. No survivor records a third party's release, so the missing half is built. The packet is additive only.

**The change** (file lines 28–38, SQL lines 102–181): one table, `public.on_camera_releases`, with 21 columns: who, the uses agreed (organic, paid or both), the release text version and SHA-256, how and when it was signed, a minor's guardian and their signature, who recorded it, and a withdrawal stamp. CHECKs: at least one use; an adult signs in their own name; a minor's release carries the guardian's name and signature; the fingerprint is 64 hex characters; a withdrawal is stamped whole; `signature_method` is one of `typed_name`, `drawn` or `e_sign_provider`. Row-level security: tenant staff read their own brokerage's rows, and only the service role writes. anon and authenticated lose INSERT, UPDATE, DELETE and TRUNCATE. The function `on_camera_release_is_final()` (pinned `search_path`) refuses DELETE and TRUNCATE, and allows one UPDATE only: the withdrawal stamp, changing nothing else.

**The foreign-key rule** (file lines 39–50, trigger in the SQL after line 135; wave 159 round Z, lane ZRA, review finding B2). The references are `ON DELETE SET NULL` (video, contact, the recording and withdrawing users) and `ON DELETE CASCADE` (brokerage), and Postgres runs those actions as ordinary UPDATE and DELETE statements, which the "a release is final" trigger used to refuse — so erasing a referenced contact, video or user, or rolling back a tenant, aborted. The trigger now admits exactly two more changes, and only when the row they answer for is already gone: a reference column going NULL because the video, contact or user it named no longer exists (the release, the signed name, the text and the uses stay — erasing the contact unlinks the record, never destroys it), and a DELETE when the release's brokerage row no longer exists (a tenant rollback takes its releases with it, never one alone). `ON DELETE RESTRICT` was the other choice and was not taken: it would block a contact's erasure and a tenant rollback outright. The rule was run in a throwaway PostgreSQL 16 cluster by the lane (`test:wave159-zra` B2), never against the live database.

**BEFORE readback** (file lines 52–60): the table and function are absent; the four referenced tables and the two helper functions exist.

**AFTER readback** (file lines 61–121):
- **Positive:** 21 columns, row security on, 2 policies; authenticated cannot insert, anon cannot read. In a rolled-back transaction an adult's release inserts, and a withdrawal stamps once.
- **Negative:** a minor with no guardian signature is refused (23514). Changing who signed is refused (23514). A direct delete, with the brokerage still present, is refused (23514). Unlinking the person by hand while their contact still exists is refused (23514). A second withdrawal is refused (23514).
- **Positive (B2):** erasing the contact a release names succeeds and the release stays, unlinked (inside BEGIN … ROLLBACK, so the contact is not lost). A brokerage delete is not read back, because that would delete a real tenant.
- Then the integrator regenerates the schema caches (snapshot, foreign-key map, live tables, vocabulary — `signature_method` is a CHECK) and removes the rows below.

**Rollback** (file lines 123–133): only while no real release is signed. A release is evidence, so export every row first if any exist. The rollback drops both triggers, the function and the table. The code keeps holding.

**Code waiting on this packet:** none now. m1470 was applied live on 2026-12-16 (ledger 20261216041920, round QZ evidence 02-applies.md §46) and the schema caches were regenerated from live (§57), so `on_camera_releases` is in `scripts/schema-snapshot.ts`. The 5 register rows that waited here (`attachOnCameraReleaseToVideo`, `readOnCameraReleaseOwnership`, `recordOnCameraRelease`, `revokeOnCameraRelease`, `verifyOnCameraReleases`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

Until the packet is applied, nothing with a real person on camera other than the agent is rendered, posted or advertised. Every check says why.

**Owner one-liner.** Before a client or a local appears in one of your videos, they sign a short release on the spot — on your phone or tablet — choosing posts, ads or both, and a parent signs for a minor. Without it, the video waits.

---

## Packet — m1471: a video ad's hook and hold are counted, not guessed (round Z, lane ZV, RA08)

File: `supabase/migrations/m1471-a-video-ads-hook-and-hold-are-counted-not-guessed.sql` (wave 159 round Z, lane ZV; owner request 2026-12-13: video creative is judged by hook rate, hold rate and link CTR). Independent of every other packet, m1470 included.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why** (file lines 10–19). A video ad is judged by three counts the ad platforms report on each reading: 3-second plays (the hook), complete views (the hold) and clicks on the link itself (link CTR). `ad_performance` stores impressions, clicks, leads and spend only, so a hook rate cannot be computed and link CTR can only be inferred from all clicks. The reader (`lib/video/format-learning.ts` `loadVideoAdOutcomes` → `scoreVideoAdOutcomes` → `recommendNextVideoAd`, used by `lib/ads/creative-fatigue-runner.ts` `proposeFatigueRefreshCreative`) already asks for the counts. While they are absent it reads without them and labels hook and hold "not measured" and link CTR "inferred from all clicks". It never invents a number.

**The change** (file lines 21–23, SQL lines 48–59): three nullable integer columns on `ad_performance` — `video_plays_3s`, `video_thruplays` and `link_clicks` — with one CHECK that none is negative. NULL means "not reported", never zero. No backfill, and no policy change.

**BEFORE readback** (file lines 25–28): the three columns are absent (0 rows); record the row count.

**AFTER readback** (file lines 30–38):
- **Positive:** the column query returns 3 integer, nullable rows, and the row count is unchanged.
- **Negative:** no row carries a value yet, and a negative count is refused (23514).
- Then the integrator regenerates the schema snapshot and removes the rows below.

**Rollback** (file lines 40–45, exact): drop the three columns. The reader labels the rates "not measured" again.

**Code waiting on this packet:** none now. m1471 was applied live on 2026-12-16 (ledger 20261216042048, round QZ evidence 02-applies.md §47) and the schema caches were regenerated from live (§57), so `ad_performance.link_clicks`, `ad_performance.video_plays_3s`, `ad_performance.video_thruplays` are in `scripts/schema-snapshot.ts`. The 3 register rows that waited here (`loadVideoAdOutcomes`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

One more use, which the finder counts as unresolved (the row is built in `toAdPerformanceRow` and inserted through a variable): `lib/ads/ad-performance-ingest.ts` `insertAdPerformanceReading` writes the three counts when a provider reports them. On today's schema the write is refused PGRST204 and the reading is re-written without them; the caller is told `videoCountsDropped`. The reading is never lost. The guard drives this path too, under `RA08 PACKET-ONLY WRITE (m1471 NOT applied)`.

**Owner one-liner.** Once this runs, every video ad shows how many people watched the first three seconds, how many watched to the end, and how many clicked your link. Before it, those numbers are marked "not measured" and are never made up.

---

## Packet — m1510: a roster row left behind by a team move is ended, not deleted (round QZ, lane QM2, QZ11 / QZ36)

File: `supabase/migrations/m1510-a-roster-row-left-behind-by-a-team-move-is-ended-not-deleted.sql` (wave 159 round QZ, lane QM2). Independent of every other packet. It complements m1465: m1465 stops the team lead's contact policy from trusting a stale roster row, and m1510 ends the rows themselves.

**Who runs it** (file line 5): the owner, as `postgres`, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. One transaction. No lane and no integrator applies it. Step 0 (file lines 84–103) refuses the whole packet, changing nothing, when a column it reads is missing.

**Why** (file lines 9–20). `team_members` is the commission roster: each row carries the split terms. Before this round, the three team writers moved `users.team_id` and `agents.team_id` and left the old team's roster row active, a sponsored seat's conversion left its old tenant's row active, and switching an agent off left their rows active. The code now ends that row in the same action (`lib/kernel/tenant-creation.ts` `moveSeatToTeam`; the `team_members` steps in `lib/kernel/sponsor-conversion.ts` and `lib/agents/agent-deactivation.ts` `executeAgentDeactivation`). Rows left behind earlier still give the old team's lead reach through three readers: `public.agent_team_id()` (its membership step, which wins when `users.team_id` is empty), `lib/kernel/approval-authority.ts` `approverFor`, and the team's member list.

**BEFORE readback** (file lines 44–82): query 1 counts the active rows each rule would end (read only). Query 2 records the active total. Query 3 lists the rows left for the owner: roster-only memberships, and rows on a deleted team. Query 3b lists the rows an adoption left behind: their team and their agent both moved to the adopting brokerage, so they are that team's live roster in the wrong tenant, not stale, and they are not ended. Query 4 confirms the evidence table is absent.

**The change** (file lines 105–151, one transaction). An active row is ended when one of these holds:
- its agent is gone from the tenant;
- its person now belongs to another tenant;
- its person leads another live team of the tenant;
- its person leads no team and `users.team_id` names another team;
- its agent row is switched off (`agents.is_active = false`): the agent left, or stopped producing.

"Ended" is exactly what `removeTeamMember` writes: `is_active = false` and `effective_to` = today. Nothing is deleted, and the split terms are untouched. Every ended row is first copied into `public.team_members_ended_by_m1510`, a service-only table: row security is on, it has no policy, and anon and authenticated hold no privilege. A second run changes nothing.

**AFTER readback** (file lines 153–173):
- **Positive:** the evidence table's counts per rule equal BEFORE query 1. Every saved row reads `is_active = false`. No saved row's `split_percent` changed. The roster-only rows of query 3 and the adopted rows of query 3b are still active.
- **Negative:** BEFORE query 1 returns 0 rows. No ended row of a working agent still steers `public.agent_team_id()` to its old team (0); a switched-off agent's team columns are history, and its reach ended with the agent row. The evidence table has row security on, and anon and authenticated cannot read it.
- Then the integrator regenerates `scripts/live-tables.ts` and the schema snapshot (one new service-only table; no CHECK).

**Rollback** (file lines 175–183, exact): re-activate exactly the saved rows with their previous `effective_to`, then drop the evidence table. File lines 185–186 say how to retire the evidence once the owner is satisfied.

**Code waiting on this packet:** none. The code ends the roster row on every new move and every new departure whether or not this packet is applied (`test:wave159-qm2`, QZ11). Until the packet runs, rows left behind earlier keep `approverFor` and the team's member list pointing at the old team.

**Owner one-liner.** When an agent changed teams or left before this fix, their old team still listed them as a member, and the old team lead could still act on their work. This marks those old memberships as ended — keeping the split history — so only the current team lead has reach.

---

## Packet — m1511: a closed deal stays with the brokerage it closed in (round QZ, lane QM2, QZ12)

File: `supabase/migrations/m1511-a-closed-deal-stays-with-the-brokerage-it-closed-in.sql` (wave 159 round QZ, lane QM2). Independent of every other packet.

**Who runs it** (file line 5): the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why** (file lines 8–16). Owner: "closed deals and their commission attribution stay with the origin". The adoption rail (`lib/kernel/brokerage-transfer.ts` `runBrokerageTransferMigration`) used to move every deal of an adopted workspace, closed ones included. The commission records keyed to those deals never moved, so the origin's books named deals that lived in another tenant. The code now keeps closed and funded deals, with their linked rows, in the origin (`planDealRetention`, `moveFamilyKeeping`). The departing-agent rail (`decideOpenDealMobility`) already kept them. This packet makes the database refuse the move for every writer.

**BEFORE readback** (file lines 26–30): the list of triggers on `transactions` (it does not name the new trigger), the count of closed and funded deals, and confirmation that the function is absent.

**The change** (file lines 41–68, one transaction): the function `transactions_closed_deal_stays_home()` (pinned `search_path`; no execute privilege for anon or authenticated) and a `BEFORE UPDATE OF brokerage_id` trigger. Together they refuse (42501) any change to the brokerage of a deal whose status is `closed` or `funded`. They do not refuse:
- an open deal's move;
- `brokerage_id` going NULL, or any change made by a foreign key's own action;
- a deliberate owner repair, made after `SET LOCAL vip.closed_deal_move = 'owner_repair'` in the same transaction. No code sets it.

**AFTER readback** (file lines 70–98; every probe is inside BEGIN … ROLLBACK):
- **Positive:** the trigger is listed, and the closed and funded counts are unchanged. An open test deal still moves. The owner's repair setting still moves a closed test deal.
- **Negative:** moving a closed test deal is refused with 42501, and so is a bulk move that includes one closed deal. Nothing moves.
- The integrator regenerates nothing (no table, column or CHECK).

**Rollback** (file lines 100–105, exact): drop the trigger and the function. The code keeps retaining closed deals without them.

**Code waiting on this packet:** none. The adoption rail already keeps closed deals in the origin (`test:wave159-qm2`, QZ12). The trigger is the database's second line of defense.

**Owner one-liner.** A deal that has closed stays on the books of the brokerage it closed in — even if the agent's workspace later joins another brokerage. The database itself now refuses to move it.

---

## Packet — m1500: a support view of a customer's business is on the record, and the record is history (round QZ, lane QP, QZ06 / EV-PRIV-01, EV-PRIV-02)

File: `supabase/migrations/m1500-a-support-view-of-a-customers-business-is-on-the-record-and-the-record-is-history.sql` (wave 159 round QZ, lane QP). Independent of every other packet; m1401 adds triggers to the same table whose WHEN clauses never overlap with these.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. One transaction. No lane and no integrator applies it.

**Why** (file lines 3–30). Platform support now reads a customer's business only under a recorded grant that names a purpose and a case (`openTenantSupportGrantFormAction`, `app/actions/superadmin/brokerage-management.ts`). Every drill-in view and every "what this user sees" comparison writes a `tenant_access.view` row naming that grant before any tenant row is read, and every directory page writes a `tenant_directory.view` row. The code only ever inserts these rows and refuses to show anything when the insert fails. This packet is the database's half: the rows cannot be rewritten or removed afterwards, and a row that does not tell the truth (no staff member, no purpose, no case, a view under someone else's grant, an expired or closed grant) is refused.

**BEFORE readback** (file lines 32–38; STEP 0, lines 40–52, refuses the whole packet if a precondition fails): the triggers on `superadmin_audit_log` and whether row security is on; the count of `tenant_access.%` and `tenant_directory.view` rows (none before the code ships); and the platform staff accounts attached to a brokerage (expected 0 rows). If that last query returns a row, STOP: re-save that account through the platform staff page (it writes `brokerage_id` null), then run the packet. The code already refuses such an account on the support view, in words.

**The change** (one transaction, file lines 54–138):
1. `tenant_access_row_is_honest_history()` (SECURITY DEFINER, pinned `search_path`, EXECUTE revoked from `PUBLIC`, `anon` and `authenticated`).
2. `tenant_access_rows_are_honest` (BEFORE INSERT): the actor is a named platform staff member (`superadmin`, `admin`, `marketing`, `support`) who belongs to no brokerage. A grant names one brokerage, one of the five purposes, one of the four case kinds, a case reference, a note of at least 10 characters, and an expiry in the future no more than 61 minutes away. A view names a grant the same staff member opened on the same brokerage, unexpired and not closed. A close names a grant the same staff member opened on the same brokerage.
3. `tenant_access_rows_are_append_only` (BEFORE UPDATE OR DELETE): any of these rows is refused (23514).
No table, column or policy is added. Every other audit row is untouched.

**AFTER readback** (file lines 140–157, inside `BEGIN … ROLLBACK`):
- **Positive:** a grant by a tenantless staff member inserts (1 row); a view by the same member under it inserts (1 row); a directory view inserts (1 row).
- **Negative:** a grant by a tenant user is refused; a grant with an unknown purpose, a short note or a one-day expiry is refused; a view under another member's grant, on another brokerage, or after the grant was closed is refused; an UPDATE or DELETE of any of these rows is refused (23514).
- **Control:** an unrelated audit row (`brokerage.suspended`) inserts, updates and deletes exactly as before.

**Rollback** (file lines 159–164, exact inverse; the packet only adds objects): drop the two triggers and the function.

**Code waiting on this packet:** none (no schema added; the code inserts only and works the same before and after).

**Owner one-liner.** Once this runs, the record of every time platform staff looked into a customer's business, and why, can no longer be edited or erased, even by someone holding the service key.

---

## Packet — m1505: a lead keeps each telephone line's facts the way a contact does (round QZ, lane QM1, QZ10)

File: `supabase/migrations/m1505-a-lead-keeps-each-telephone-lines-facts-the-way-a-contact-does.sql` (wave 159 round QZ, lane QM1; owner: "fields in contact needs to be in leads and vise versa"). Independent of m1506–m1508.

**Who runs it** (file line 6): the owner, as `postgres`, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. One transaction. No lane and no integrator applies it.

**Why** (file lines 10–16). A contact keeps, for EACH of its two numbers, the line type (mobile, landline, VoIP), whether it is valid or reassigned, whether and when it was verified, and for the second line its own do-not-call mark and opt-out. A lead keeps the two numbers and nothing about either, so the conversion cannot carry those facts line to line. Today the conversion (`lib/contact-promotion/contact-creator.ts` `createContactFromLead`, dictionary `LEAD_CONTACT_FIELD_DICTIONARY.pending`) carries both numbers, lists these eleven facts as not carried yet on its result, and never moves a fact from one line to the other.

**The change** (file lines 17–23, SQL lines 54–71): eleven columns on `leads`, named and typed as `contacts` holds them: `phone_type`, `phone_status` (NOT NULL, default `unknown`, CHECK `invalid | reassigned | unknown | valid`), `phone_verified` (default false), `phone_validated_at`, `phone_verification_date`, `dnc_verified_at`, `phone_secondary_type`, `phone_secondary_status`, `phone_secondary_verified`, `phone_secondary_dnc_status`, `phone_secondary_opt_out`. No backfill. No policy change: the table's row-level security already covers new columns.

**Meets m1379 (the consent-door trigger, not applied).** Three of the new columns are stop columns by m1379's naming rule (`dnc_verified_at`, `phone_secondary_dnc_status`, `phone_secondary_opt_out`). m1379's lists are derived from the schema cache, so once this packet is applied and the cache is regenerated, `test:wave159-b` names them for m1379's `leads` list. If m1379 is applied first, re-run its `leads` trigger function with the three names added.

**BEFORE readback** (file lines 25–33): the eleven columns are absent from `leads` (0 rows); the same eleven exist on `contacts` (record type, nullability and default, and STOP if `contacts.phone_status` is not NOT NULL with default `unknown`); read the `contacts` phone-status CHECK; record the lead count.

**AFTER readback** (file lines 35–41):
- **Positive:** the column query returns 11 rows with the same types as `contacts`, and the lead count is unchanged.
- **Negative:** no lead carries a line type or a non-`unknown` status yet (0 rows), and a status outside the vocabulary is refused (23514) inside a transaction that ends in ROLLBACK.
- Then the integrator regenerates the schema snapshot and the vocabulary cache (a CHECK was added).

**Rollback** (file lines 43–51, exact): drop the CHECK and the eleven columns. The conversion lists the eleven facts as not carried again.

**Code waiting on this packet:** none the register's finder can resolve. One use it counts as unresolved: `lib/contact-promotion/contact-creator.ts` `createContactFromLead` reads these facts off the lead row it is handed (`select("*")`), only when the row holds the key, so before this packet nothing is read that could be refused. `test:wave159-qm1` `QZ10 POSITIVE — both lines carry` drives it on both schemas.

**Owner one-liner.** Once this runs, a lead remembers which of its numbers is a cell phone, which was verified and which said "do not call", and a converted client keeps that, line by line.

---

## Packet — m1506: a contact keeps the device its consent was given from (round QZ, lane QM1, QZ10)

File: `supabase/migrations/m1506-a-contact-keeps-the-device-its-consent-was-given-from.sql` (wave 159 round QZ, lane QM1). Independent of m1505, m1507 and m1508.

**Who runs it** (file line 6): the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why** (file lines 10–16). A lead's consent record has six parts: the agreement, when, from which address, through which door, the words shown, and the browser it was given from. A contact has the first five, so a converted person's consent evidence lost one part. The conversion writes it when the lead holds one. While the column is absent, the insert is refused naming it (42703 / PGRST204); the contact is written without it and the result lists it as not carried. The contact is never lost, and no consent is ever created.

**The change** (file lines 17–19, SQL lines 37–41): one nullable text column, `contacts.tcpa_consent_user_agent`, the name and type `leads` holds it under. No backfill.

**Meets m1379.** The new column is a consent column by m1379's naming rule. Once applied and the cache regenerated, `test:wave159-b` names it for m1379's `contacts` list; if m1379 is applied first, re-run its `contacts` trigger function with it added.

**BEFORE readback** (file lines 20–23): the column exists on `leads` only (1 row, text); record the contact count.

**AFTER readback** (file lines 25–29):
- **Positive:** the column exists on both tables as text, and the contact count is unchanged.
- **Negative:** no contact carries a value yet (0 rows) — nothing is invented for a historic contact.
- Then the integrator regenerates the schema snapshot.

**Rollback** (file lines 31–35, exact): drop the column, after exporting any value it holds (it is consent evidence).

**Code waiting on this packet:** none the register's finder can resolve. One use it counts as unresolved: `createContactFromLead` inserts the contact through a payload variable, naming the column only when the lead holds a value. `test:wave159-qm1` `QZ10 POSITIVE — consent evidence carries whole, and a missing contact column is named, not fatal` drives the refusal (42703) and reads back the contact written without it.

**Owner one-liner.** Once this runs, a client's consent record says which device they agreed from, exactly as their lead record did.

---

## Packet — m1507: a contact keeps where it came from the way its lead did (round QZ, lane QM1, QZ10)

File: `supabase/migrations/m1507-a-contact-keeps-where-it-came-from-the-way-its-lead-did.sql` (wave 159 round QZ, lane QM1). Independent of m1505, m1506 and m1508.

**Who runs it** (file line 6): the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why** (file lines 10–16). A lead records who acquired it (brokerage or platform), the page it arrived on, the campaign tags on that visit, the property it asked about and the map position of its address. A contact has none of these, so "which page and which campaign brought this client" could be answered only from the retired lead.

**The change** (file lines 18–22, SQL lines 46–70): eight nullable columns on `contacts`. Five are text (`source_origin`, `source_page_url`, `utm_source`, `utm_medium`, `utm_campaign`). `property_interest`, `lat` and `lng` are created with exactly the type `leads` holds them under, read from the catalog inside the transaction; a missing lead column stops the whole packet with nothing changed. No default (the lead side's `'brokerage'` default is not copied: NULL is the honest value for a historic contact). No backfill.

**BEFORE readback** (file lines 24–30): the eight columns exist on `leads` only (8 rows); record each type and the contact count.

**AFTER readback** (file lines 32–37):
- **Positive:** 16 rows, each `contacts` type equal to its `leads` type; the contact count is unchanged.
- **Negative:** no contact carries any of the eight yet (0 rows) — nothing is invented.
- Then the integrator regenerates the schema snapshot.

**Rollback** (file lines 39–44, exact): drop the eight columns.

**Code waiting on this packet:** none the register's finder can resolve. One use it counts as unresolved: `createContactFromLead` names a column in its insert payload only when the lead holds a value, and a refusal naming it re-writes the contact without it and lists it as not carried (`test:wave159-qm1`, the same QZ10 check as m1506).

**Owner one-liner.** Once this runs, a client keeps the page, the campaign and the property that first brought them in.

---

## Packet — m1508: a lead keeps how a person likes to be reached the way a contact does (round QZ, lane QM1, QZ10)

File: `supabase/migrations/m1508-a-lead-keeps-how-a-person-likes-to-be-reached-the-way-a-contact-does.sql` (wave 159 round QZ, lane QM1). Independent of m1505–m1507.

**Who runs it** (file line 6): the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why** (file lines 10–16). A contact keeps the name a person goes by, their language, the time of day they like to be called, their time zone and when their email was verified. The AI ISA learns these while the person is still a lead, and a lead has nowhere to keep them.

**The change** (file lines 17–19, SQL lines 43–55): five nullable columns on `leads` with the `contacts` names and types — `preferred_name`, `preferred_language` (with the same 23-code CHECK `contacts` carries), `preferred_contact_time`, `time_zone`, `email_verification_date`. No backfill.

**BEFORE readback** (file lines 21–27): the five exist on `contacts` only; read the `contacts` language CHECK and STOP if it is not the 23 codes.

**AFTER readback** (file lines 29–34):
- **Positive:** 10 rows, each column on both tables with the same type.
- **Negative:** no lead carries a language or time zone yet (0 rows), and a language outside the 23 codes is refused (23514) inside a transaction that ends in ROLLBACK.
- Then the integrator regenerates the schema snapshot and the vocabulary cache (a CHECK was added).

**Rollback** (file lines 36–41, exact): drop the CHECK and the five columns.

**Code waiting on this packet:** none the register's finder can resolve. One use it counts as unresolved: `createContactFromLead` reads these facts off the lead row it is handed, only when the row holds the key; before the packet the result lists the five as not carried (`test:wave159-qm1`, `QZ10 POSITIVE — both lines carry`).

**Owner one-liner.** Once this runs, what the ISA learns about how a person likes to be reached is kept on the lead and arrives with them when they become a client.

---

## Packet — m1495: an office's telephone number names its office (round QZ, lane QC2, QZ08)

File: `supabase/migrations/m1495-an-office-number-names-its-office.sql` (wave 159 round QZ, lane QC2; owner request: "an area for their website that gets created when they purchase the subscription and numbers. their users (agents or team leads) get websites and number options and each branch location too"). Independent of every other packet. It can run before or after m1403, because m1403's "a scoped line names its owner" CHECK is a different constraint and this packet does not touch the `scope_type` CHECK.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why** (file lines 11–17). `tenant_phone_numbers` has a column for an agent's line (`agent_user_id`) and a team's line (`team_id`), but none for an office (`locations.id`). A branch office's number can only be saved as a plain brokerage line. The Website and telephone page (`/settings/phone`, `lib/kernel/tenant-creation.ts` `buildPresenceBoard`) would then list it as the brokerage's main number, and the office would read "no number". The packet adds the missing half: ONE column that names the office.

An office's number stays a `brokerage` line, and `scope_type` is not widened. So every reader of `scope_type` (inbound routing, carrier registration, the voice lane) keeps treating it as the brokerage's line, which is what an office line is. `location_id` only says which office it answers for.

**Until it is applied** (file lines 18–24), the code holds visibly and never passes silently:
- every office's Telephone line is ON HOLD with the sentence "Office telephone numbers are not switched on yet (owner packet m1495 is not applied).";
- an office's number request is recorded HELD, never pending;
- the purchase core refuses an office number BEFORE anything is bought.

**The change** (STEP 0–2, SQL lines 36–69):
- **Step 0** refuses the whole packet if either table is missing.
- **Step 1** adds `location_id uuid references public.locations(id) on delete set null`, a partial index (IF NOT EXISTS) and a column comment. A deleted office leaves its number as the brokerage's line, never a dangling id.
- **Step 2** adds `tenant_phone_numbers_office_line_is_brokerage`, `check (location_id is null or scope_type = 'brokerage')`: only a brokerage line names an office, never an agent's or a team's. It is added NOT VALID and then validated (every existing row has no office, so validation is instant). It declares no `IN` / `ANY` vocabulary, so `scripts/check-vocabularies.ts` does not change.

There is no new table and no policy change. The existing tenant policies on `tenant_phone_numbers` already pin every read and write to the caller's brokerage.

**BEFORE readback** (file lines 26–34), all three must hold before running it:
- B1: the column is absent.
- B2: the office CHECK is absent.
- B3: row security is on and `public.locations` exists.

**AFTER readback** (file lines 71–91):
- **Positive:**
  - A1: `location_id` is a nullable uuid.
  - A2: the foreign key is SET NULL.
  - A3: the office CHECK is validated.
  - A4: row security is still on.
  - A5: a brokerage line naming an office inserts, inside BEGIN … ROLLBACK.
- **Negative:**
  - A6: an agent's line naming an office is refused (23514).
  - A7: an office that does not exist is refused (23503).
  - Both run inside BEGIN … ROLLBACK.
- Then the integrator regenerates `scripts/schema-snapshot.ts` (the column) and `scripts/schema-fk-map.ts` (the foreign key), and removes the rows below.

**Rollback** (file lines 92–99). It is safe at any time: an office line simply becomes the brokerage's line again. It drops the office CHECK, the index and the column. The code then holds again, and numbers already bought for an office keep answering as brokerage lines.

**Code waiting on this packet:** none now. m1495 was applied live on 2026-12-16 (ledger 20261216042358, round QZ evidence 02-applies.md §48) and the schema caches were regenerated from live (§57), so `tenant_phone_numbers.location_id` is in `scripts/schema-snapshot.ts`. The 3 register rows that waited here (`readPresenceFacts` read, `provisionNumber` read and write) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

**Owner one-liner.** Once this runs, each branch office can have its own local number, shown under that office. Before it, office numbers say "on hold", and nothing is ever bought for an office.

---

## Packet — m1535: a compliance-written newsletter is sent only once a named seat takes it over (round QZ, lane QN, QZ18)

File: `supabase/migrations/m1535-a-compliance-written-newsletter-is-sent-only-once-a-named-seat-takes-it-over.sql` (wave 159 round QZ, lane QN; DIRECTIVE §7: "allow an authorized takeover of a compliance-written edition by an active scoped agent, admin, compliance seat or campaign delegate; preserve the creator and the editor; re-approve the exact revision; never silently rebrand or re-target"). Independent of every other packet.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor. One transaction. No lane and no integrator applies it.

**Why** (file lines 12–20). A brokerage edition that the compliance officer WROTE has no audience of its own. A compliance officer reviews newsletters and does not send them in the brokerage's name (`lib/kernel/newsletter/assemble.ts` `resolveEditionAudience`), so the edition was held for good. The only way out was to re-create it from another account, which lost who wrote it and its review. The takeover is now a real action, `app/actions/ai-newsletter.ts` `takeOverNewsletterEdition`. An authorized seat takes the edition over EXPLICITLY:
- an active agent, as their own edition;
- a broker, the owner, an admin or a team lead, as the brokerage edition to their own offices or teams. Lane QA's `resolveActingSender` decides whether the seat may send in the brokerage's name, so in a tenant with more than one office an office broker without a marketing delegation is refused;
- a campaign delegate, for the brokerage.

The creator stays `newsletter_campaigns.created_by`. The taker is recorded as the edition's owner and editor. The record names:
- the basis;
- the authority's own words;
- the audience and the brand, before → after;
- the revision taken over.

Approval goes back to review, and the approval binds that exact revision: an edit after the takeover holds the issue at send. Each takeover leaves an action-ledger receipt (`marketing.newsletter.edition_takeover`). `newsletter_campaigns` has no column for the owner or the record, so the action has nowhere to write them.

**The change** (file lines 22–29, SQL lines 70–102). Everything uses `IF NOT EXISTS`.
- Two nullable columns on `newsletter_campaigns`:
  - `edition_owner_user_id uuid` → `public.users(id) ON DELETE SET NULL`. A deleted taker un-owns the edition, which is then held again. It is never sent under a seat that no longer exists.
  - `edition_takeover jsonb`, the record (format `newsletter_edition_takeover_v1`).
- A partial index on `edition_owner_user_id`, covering taken-over rows only.
- The function `newsletter_edition_takeover_is_server_written()` (pinned `search_path`) and a trigger of the same name. A browser session (`current_user` is `authenticated` or `anon`) may not write either column (42501). Only the server action writes them, on the service role, after its authority check and with its receipt. A takeover is never forged by a direct table update.

No new table is added, so there is no new RLS. The table's existing row-level security is unchanged and covers both columns for reads.

**The embed note (CLAUDE.md §3, PGRST201).** The new column is a SECOND foreign key from `newsletter_campaigns` to `users`. Any bare `users(…)` embed from `newsletter_campaigns` becomes ambiguous and is refused once the packet is applied. A search of `app/`, `lib/` and `hooks/` found no such embed today, and no `newsletter_campaigns(…)` embed from `users` (the one `newsletter_campaigns(…)` embed, in `app/dashboard/marketing/studio/marketing-studio-client.tsx`, is from `newsletter_scheduled_sends`, which has one foreign key to it). The code reads the owner by id in a separate query. Any future embed must name its foreign key.

**BEFORE readback** (file lines 31–37):
- the two columns are absent (0 rows);
- record the row count;
- row security is on;
- the function is absent (0).

**AFTER readback** (file lines 39–57):
- **Positive:** the column query returns 2 rows (`edition_owner_user_id` uuid, nullable; `edition_takeover` jsonb, nullable). The row count is unchanged, no row is taken over yet (0), row security is still on, and the trigger exists (1 row). As `postgres`, in a transaction that ends in ROLLBACK, an update of `edition_takeover` returns its row.
- **Negative:** as `authenticated`, in a transaction that ends in ROLLBACK, the same update is refused 42501, or matches 0 rows under row security.
- Then the integrator regenerates the schema caches (snapshot, foreign-key map, live tables) so that `newsletter_campaigns` lists the two columns, and removes the rows below.

**Rollback** (file lines 59–68, exact). Run it only while nothing has been taken over. Export any row that has `edition_takeover` first, because it is the record of who took an edition over. The rollback drops the trigger, the function, the index and the two columns. The code keeps working: the action refuses in words naming this packet, and a compliance-written edition stays held.

**Code waiting on this packet:** none now. m1535 was applied live on 2026-12-16 (ledger 20261216042840, round QZ evidence 02-applies.md §52) and the schema caches were regenerated from live (§57), so `newsletter_campaigns.edition_owner_user_id` and `newsletter_campaigns.edition_takeover` are in `scripts/schema-snapshot.ts`. The 7 register rows that waited here (`takeOverNewsletterEdition` read and writes, `resolveEditionAudience` and `resolveNewsletterSendFrame` reads) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guards they named still drive the same code with the column simulated absent.

Until the packet is applied, a newsletter that the compliance officer wrote is held, and the takeover action says why. Nothing is sent under the brokerage's name without a named seat.

**Owner one-liner.** When your compliance officer drafts a brokerage newsletter, you — or a seat you have given marketing authority for the brokerage — can take it over in one step. It keeps who wrote it, records who took it over and why, and goes back for approval before it is sent.

---

## Packet — m1565: a signed-in read of users asks one definer helper and never loops (round QZ, live-SQL lane, the N28 AFTER P0)

File: `supabase/migrations/m1565-a-signed-in-read-of-users-asks-one-definer-helper-and-never-loops.sql` (wave 159 round QZ, the live-SQL lane; the P0 the N28 AFTER run of 2026-12-16 found, round QZ evidence 02-applies.md §55). It depends only on packets already applied live (m964's policy and the five definer helpers it calls), and no other packet depends on it. The number was claimed by derivation: m1535 was the highest file on every branch and worktree, the lane reservations ran to m1564 (round QZ lane QX held m1560–m1564; Batch C holds m1590–m1594), and m1565 was the first number neither a file nor a reservation held. `scripts/schema-drift-guard.ts` layer 4 holds it unique.

**Status: APPLIED 2026-12-16** by the integrator after the independent review passed (APPLY AS IS), ledger `20261216064022`; AFTER in round QZ evidence 06-m1565-applied.md.

**Who runs it:** the integrator ran it, after the independent review the integrator ordered had passed. The integrator runs it through the Supabase MCP as `postgres` under the owner's §10 authorization of 2026-12-15, or the owner runs it in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. One transaction. Step 0 (file lines 80–97) refuses the whole packet, changing nothing, if the live policy is not the m964 text it was proven against (md5 of its qual `72ce6331db3522c67685c60223a832f3`), if the helper already exists, or if any of the five helpers it calls is missing or is not SECURITY DEFINER.

**Why** (file lines 10–20). `users.users_same_brokerage_select` (m964) reads `vendor_bookings`, `user_role_assignments` and `vendor_assignments` JOIN `agents` AS THE CALLER. Their own read policies therefore run inside it, and two of them read `users` again:
- `agents.agents_read_brokerage` reads the caller's `users` row for its type;
- `user_role_assignments.user_role_assignments_select_brokerage` reads the caller's `users` row for its brokerage.

PostgreSQL sees the loop when it plans the query and refuses with 42P17, "infinite recursion detected in policy for relation users", before any row is judged. Every read policy that asks `users` for the caller's type inherits the loop. The N28 AFTER run measured 21 of 21 signed-in reads failing for three product seats (agent …0005, admin …0001, broker …0002) on `users` (the seat's own row), `agents`, `contacts`, `listings`, `listing_agreements`, `transactions` and `showing_requests`. It fails closed, so no row leaks, but every browser-session read of those tables is broken.

**The change** (file lines 22–41, SQL lines 101–155).
- One function, `public.vendor_seat_counterpart_user_ids()`: STABLE, SECURITY DEFINER, `search_path` pinned to `''`, no parameter (it answers for `auth.uid()` and nobody else). EXECUTE is revoked from PUBLIC and `anon` and granted to `authenticated`. It returns the two sets the policy computed inline: the people who booked one of the caller's vendors, and the agents who assigned one of the caller's vendors.
- `ALTER POLICY users_same_brokerage_select`: the same name, command (SELECT) and role (`authenticated`), and every other arm unchanged. Only the two inline subqueries become `id IN (SELECT public.vendor_seat_counterpart_user_ids())`.
- The rows admitted are exactly the same. Read as the caller, each inner read was filtered by that table's own read policies (no RESTRICTIVE policy exists on any of the five tables). The helper keeps every filter that could drop a row: `vendor_assignments_tenant_select` and `agents_read_own` / `agents_read_brokerage` are carried into its WHERE clause verbatim. The `user_role_assignments` and `vendor_bookings` reads ask only for rows their own policies already admit.

No table, column or CHECK changes, so there is no cache to regenerate.

**BEFORE readback** (file lines 72–78):
- query 1: `users` has two policies, `"Users can update own row"` (UPDATE) and `users_same_brokerage_select` (SELECT, `authenticated`, md5(qual) `72ce6331db3522c67685c60223a832f3`);
- query 2: `to_regprocedure('public.vendor_seat_counterpart_user_ids()')` is NULL;
- query 3: as a signed-in product seat, inside BEGIN … ROLLBACK, reading the seat's own `users` row fails with 42P17 (this packet's reason).

**AFTER readback** (file lines 159–177). Every probe runs inside BEGIN … ROLLBACK, so nothing persists.
- **Positive:**
  - the policy is still SELECT for `authenticated`, and its qual names the helper and none of `vendor_bookings`, `vendor_assignments`, `agents` or `user_role_assignments`;
  - the function is SECURITY DEFINER, STABLE, `search_path=""`, with no argument, and `authenticated` may execute it;
  - each product seat's reads of the seven tables return counts, not 42P17;
  - for EVERY `users` row taken as the seat, the ids it now reads equal the ids the m964 predicate, evaluated verbatim as that seat, admits;
  - a vendor seat reads exactly its own row plus the booker and the assigning agent of its own tenant.
- **Negative:**
  - `anon` may not execute the helper (42501);
  - each seat of tenant A reads 0 of tenant B's rows in the seven tables, and updates or deletes 0 of them; tenant B's seat gets the same against tenant A;
  - an office-pinned broker with no tenant leadership grant reads, updates and deletes 0 contacts of a sibling office;
  - the vendor seat does not read a tenant-B person who booked the same vendor, or a tenant-B agent who assigned it.

**Proof, 2026-12-16 (one rolled-back transaction on the live database; NOT applied).** The integrator ordered it, and it is recorded in round QZ evidence 04-recursion-fix.md. One DO block checked the three literals it executes against this file, then:
1. measured R0 (21 of 21 reads fail 42P17);
2. ran Step 0 and the body;
3. read the DDL back;
4. ran the reads on live rows and with demo fixtures: two offices in tenant A, a broker pinned to one of them, and tenant-A and tenant-B rows in each of the seven tables plus a vendor, a booking and an assignment, including a tenant-B booking and assignment of the same vendor;
5. ran the exactness test, the vendor probe, and the cross-tenant and cross-office negatives;
6. ran this file's rollback text;
7. ended in RAISE, so every effect was undone.

The results:
- 0 of 21 reads failed, both on live rows and with fixtures.
- The new policy and the m964 predicate admit the same set for all 23 `users` rows.
- The vendor seat read exactly {…0004, …0005, …0010}.
- `anon` was refused 42501.
- All 51 cross-tenant read/update/delete negatives (3 seats × 7 reads, 5 updates and 5 deletes) were PASS, each against a target row that existed, so none was INCONCLUSIVE.
- The office negatives and the agent's own-contact positive were PASS.
- The rollback text restored md5(qual) `72ce6331db3522c67685c60223a832f3`, and with it the 42P17.

A separate read afterwards found the live policy, the ledger (1062, head `20261216043543`) and every fixture table unchanged.

**Rollback** (file lines 179–192, exact). Run it for a wrong row set only, because it brings back the 42P17 loop. It restores the policy to the m964 expression with each name schema-qualified (PostgreSQL stores the same expression: md5(qual) `72ce6331db3522c67685c60223a832f3` again, as the proof measured) and then drops the function.

**Code waiting on this packet:** none. No code change goes with it, and the code is the same before and after. Until it runs, browser-session reads of the seven tables keep failing closed with 42P17.

**Owner one-liner.** Once this runs, signed-in people can read their own profile, their contacts, listings, deals and showings again. Today every one of those reads is refused by a loop in the database's own rules. Nobody sees anything they could not see before.

## Packet — m1570: a signed-in seat reaches brokerage-forms only under its own form paths (round QZ, lane SQ-ST, N28 storage)

File: `supabase/migrations/m1570-a-signed-in-seat-reaches-brokerage-forms-only-under-its-own-form-paths.sql` (wave 159 round QZ, lane SQ-ST; the storage half of N28, round QZ evidence 10-sqst.md). It supersedes the staged `m855-brokerage-forms-storage-policies-owner.sql`, OWNER-SQL §F and §Q.2: its four CREATE POLICY statements are m855's, word for word. It depends on no other packet, and no packet depends on it.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (round QZ sqst/REVIEW-independent.md: APPROVE after the CRM-page door fix), ledger `20261216162905` (owner ruling matrix register row 56; round QZ evidence 11-storage-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16).

**Who runs it:** the integrator, through the Supabase MCP as `postgres` under the owner's §10 authorization of 2026-12-15, or the owner in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. `postgres` may create and drop policies on `storage.objects` (round QZ evidence 09). One transaction. Step 0 (file lines 58–95) refuses the whole packet, changing nothing, in any of these cases:
- the brokerage-forms policy fingerprint is not `30ef4750143d76bacece65c2ad23f7c1` (the four bucket-wide policies measured 2026-12-16);
- the bucket is missing or public;
- any of the ten rule functions it relies on is missing, is not SECURITY DEFINER, or has drifted from its measured md5(pg_get_functiondef).

**Why** (file lines 17–31). brokerage-forms is a private bucket of broker paperwork and filled offer forms. Today any signed-in seat of any tenant may read, write, overwrite or delete every object in it. N28 measured both tenants writing into each other's folders (ST-W-brokerage-forms-*: 4 rows ALLOWED), and the bucket carries 4 bare bucket-wide policies (ST-WIDE-brokerage-forms). The only session door is FormWizard.tsx, under `agents/<own uid>/`; every other reader uses the service client behind its own gate.

**The change** (SQL lines 97–149).
- DROP the four `auth read|upload|update|delete brokerage-forms` policies.
- CREATE four path-scoped policies TO `authenticated`. Reads ask `brokerage_forms_path_readable(name)`; insert, update (USING and WITH CHECK) and delete ask `brokerage_forms_path_writable(name)`.
- A POSTCONDITION inside the transaction checks three things: the exact four names, 0 bucket-wide policies, and `storage_bucket_policy_readiness()` = `owner_scoped`.

No table, column or CHECK changes, so there is no cache to regenerate.

**BEFORE readback** (file lines 49–56):
- query 1: 4 policies, fingerprint `30ef4750143d76bacece65c2ad23f7c1`;
- query 2: readiness `open`;
- query 3: the bucket is private.

The whole `storage.objects` set is 39 policies, fingerprint `053b80074c5ead76b923c77888605197`.

**AFTER readback** (file lines 151–166). Every probe runs inside BEGIN … ROLLBACK.
- **Positive:**
  - the 4 owner policies are present and readiness reads `owner_scoped`;
  - an agent of tenant A and the admin of tenant B each insert (with RETURNING), read, list, update and delete under `agents/<own uid>/`: 8/8.
- **Negative:**
  - each writes into, reads, updates or deletes the other tenant's folder → 42501 (row-level security), or 0 rows while the object exists;
  - a same-tenant agent reaches another agent's folder → refused;
  - a contact seat writes → 42501;
  - anon writes → 42501 and reads 0 rows: 11/11;
  - the N28 rows ST-WIDE-brokerage-forms and ST-W-brokerage-forms-{tenant,seat}-{AB,BA}: 5/5 PASS.

**Proof, 2026-12-16** (one rolled-back DO block, round QZ evidence 10-sqst.md; NOT applied).
- The block executed this file's Step 0, body and rollback texts, and checked their md5 in the database: `d25331eb…`, `8354ddc3…`, `e8dbcbc3…`.
- It ran the packet alone on the BEFORE state, then together with m1571 and m1572, using demo fixtures for both tenants.
- BEFORE, 9 of the 11 negatives were ALLOWED (the defect, seen), and all 8 positives were ALLOWED.
- AFTER, POS 8/8 and NEG 11/11.
- The rollback restored the bucket fingerprint and the global fingerprint byte for byte.
- A read afterwards found the live state unchanged: 39 policies, the same fingerprint, 0 objects, ledger 1065.

**Rollback** (file lines 168–178, exact). It drops the four owner policies and recreates the four bucket-wide ones. Use it for a broken form flow only, because it brings back the exposure.

**Code waiting on this packet:** none.

**Owner one-liner.** Once this runs, a person can open and upload broker forms only in their own folder. Today anyone with an account, in any brokerage, can read or replace every form in that bucket.

## Packet — m1571: a private document is reached only through the deal, contact or license it belongs to (round QZ, lane SQ-ST, N28 storage)

File: `supabase/migrations/m1571-a-private-document-is-reached-only-through-the-deal-contact-or-license-it-belongs-to.sql` (wave 159 round QZ, lane SQ-ST; round QZ evidence 10-sqst.md). It supersedes the staged `m875-document-bucket-storage-policies-owner.sql` and OWNER-SQL §G: its seven CREATE POLICY statements are m875's, word for word. It depends on no other packet, and no packet depends on it.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (APPROVE), ledger `20261216162940` (owner ruling matrix register row 57; round QZ evidence 11-storage-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16).

**Who runs it:** the integrator, through the Supabase MCP as `postgres` under the owner's §10 authorization of 2026-12-15, or the owner in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. One transaction. Step 0 (file lines 54–110) refuses the whole packet, changing nothing, in any of these cases:
- any of the four buckets is missing or public;
- any bucket does not carry the measured bucket-wide policies (fingerprints `ab8782ae…`, `3c0c2883…`, `c8085ced…`, `8a142b01…`);
- any of the 23 rule functions is missing, has changed its definer flag, or has drifted from its measured md5.

**Why** (file lines 18–34). client-documents, transaction-documents, agent-documents and offer-documents are private buckets of IDs, pre-approvals, deal files, offers and licenses. Today any signed-in seat of any tenant may read, write, overwrite or delete every object in them. N28 measured 16 cross-tenant writes ALLOWED, and the buckets carry 15 bare bucket-wide policies.

**The change** (SQL lines 112–193).
- DROP the 15 bucket-wide policies. agent-documents never had a delete policy.
- CREATE m875's seven policies:
  - client-documents: read and upload;
  - transaction-documents: read, upload and delete;
  - agent-documents: read and upload.
- The policies ask `document_bucket_path_readable/_writable` and `document_bucket_object_deletable`.
- offer-documents keeps NO signed-in policy (service only).
- A POSTCONDITION checks three things: the exact seven names, 0 bucket-wide policies, and readiness `owner_scoped` ×3 with `service_only` for offer-documents.

No table, column or CHECK changes.

**BEFORE readback** (file lines 46–53):
- query 1: client-documents 4 `ab8782ae…`, offer-documents 4 `3c0c2883…`, transaction-documents 4 `c8085ced…`, agent-documents 3 `8a142b01…`;
- query 2: all four read `open`.

**AFTER readback** (file lines 195–216). Every probe runs inside BEGIN … ROLLBACK.
- **Positive:**
  - transaction-documents: the deal's agent, the tenant's broker and tenant B's admin upload into their own deal; read, list, and delete by the deal agent: 7/7;
  - client-documents: own contact and own deal upload, read, list: 7/7;
  - agent-documents: own license and E&O upload, read, list; the broker reads an agent's license in its own tenant: 7/7;
  - readiness reads `owner_scoped` ×3 and `service_only`.
- **Negative:**
  - the other tenant's deal, contact or seat folder → 42501, or 0 rows while the object exists;
  - an agent not on the deal → 42501;
  - an update (there is no UPDATE policy), and a client-documents delete → 0 rows;
  - a contact seat and anon → refused;
  - offer-documents: every signed-in insert, read and delete is refused, while the fixture offer exists (control 1/1);
  - the totals are transaction-documents 11/11, client-documents 11/11, agent-documents 10/10 and offer-documents 8/8;
  - N28 ST-WIDE and ST-W-*-{tenant,seat}-{AB,BA} on the four buckets: 20/20 PASS.

**Proof, 2026-12-16** (one rolled-back DO block, round QZ evidence 10-sqst.md; NOT applied).
- The block executed the file's three texts, md5 `e7f89a87…`, `395c79ea…` and `398d87f6…`.
- BEFORE, 32 of the 40 negatives were ALLOWED, and all 21 positives were ALLOWED.
- AFTER, every POS and NEG passed.
- The rollback alone restored all four bucket fingerprints and the global fingerprint.

**Rollback** (file lines 217–241, exact). It drops the seven owner policies and recreates the 15 bucket-wide ones. Use it for a broken document flow only.

**Code waiting on this packet:** none. The session doors (transactions page, CDA workflow, title, lender and vendor portals, documents.ts, license intake) each already meet an arm of `document_bucket_path_access`. test:transfer-classification holds that census (146 passed).

**Owner one-liner.** Once this runs, a client's documents, a deal's files and an agent's license can be opened only by the people on that deal, contact or seat. Offers are reachable only through the server. Today anyone with an account can read all of them.

## Packet — m1572: a signed-in seat writes public media only into its own tenant listing or seat folder (round QZ, lane SQ-ST, N28 storage)

File: `supabase/migrations/m1572-a-signed-in-seat-writes-public-media-only-into-its-own-tenant-listing-or-seat-folder.sql` (wave 159 round QZ, lane SQ-ST; round QZ evidence 10-sqst.md). It supersedes OWNER-SQL §L3 and §M.1, the listing-media RESTRICTIVE policies, which never ran. It keeps §M.1's seat rule and reconciles it with today's code in four ways (file lines 7–15). It depends on no other packet, and no packet depends on it.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (APPROVE), ledger `20261216163022` (owner ruling matrix register row 58; round QZ evidence 11-storage-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16).

**Who runs it:** the integrator, through the Supabase MCP as `postgres` under the owner's §10 authorization of 2026-12-15, or the owner in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`. One transaction. Step 0 (file lines 63–111) refuses the whole packet, changing nothing, in any of these cases:
- any of the four buckets is missing or private;
- any bucket does not carry the measured policies (fingerprints `14a5aa5f…`, `fec54200…`, `b5827c2a…`, `1f9aa8fc…`);
- `media_bucket_path_writable` already exists;
- any of the four helpers it calls has drifted;
- any of the 12 columns it reads is missing.

**Why** (file lines 22–26). listing-media, agent-media, media and business-cards are public buckets, so reads by URL are their purpose and stay. Writes are another matter. Today any signed-in seat of any tenant may also write, overwrite or delete any object in them: N28 measured 16 cross-tenant writes ALLOWED, and each bucket carries three bare bucket-wide write policies. Another tenant's seat, a contact or a vendor could replace or delete a tenant's listing photos.

**The change** (SQL lines 113–241).
- DROP the 12 bucket-wide write policies. The four public read policies stay.
- CREATE `public.media_bucket_path_writable(p_bucket, p_name, p_op)`: SQL, STABLE, SECURITY DEFINER, `search_path` pinned to `public, pg_temp`, answering for `auth.uid()` only. EXECUTE is revoked from PUBLIC and `anon` and granted to `authenticated` and `service_role`. Every write must be exactly three path segments deep, contain no `..`, and come from an active account. The rule then admits only these writes:
  - listing-media `<brokerage>/<listing>/<file>`, where the listing belongs to that brokerage: a staff seat of that brokerage may insert, update and delete. A vendor seat may insert only, and only when its vendor grant in that brokerage holds a confirmed or completed, not declined, booking of a photographer for that listing.
  - listing-media `stock-clips/<agent|team|brokerage>/<file>`: a staff insert.
  - listing-media `video-backgrounds/<own uid>/<file>`: a staff insert or update (the upsert).
  - agent-media `videos/<own uid>/<file>`: a staff insert.
  - Anything else is refused. media and business-cards get no signed-in write.
- CREATE four policies TO `authenticated` that ask the rule: listing-media scoped upload, update and delete, and agent-media scoped upload.
- A POSTCONDITION checks three things: the exact eight names, 0 bucket-wide write policies, and that `authenticated` may execute the rule and `anon` may not.

No table, column or CHECK changes. No code names the function.

**BEFORE readback** (file lines 55–62):
- query 1: each bucket has 4 policies with the fingerprints above;
- query 2: `to_regprocedure('public.media_bucket_path_writable(text,text,text)')` is NULL.

**AFTER readback** (file lines 243–266). Every probe runs inside BEGIN … ROLLBACK.
- **Positive** (listing-media 14/14, agent-media 3/3, media 1/1, business-cards 1/1, plus `authenticated` may execute the rule):
  - staff of tenant A (agent and broker) and tenant B's admin upload into their own tenant's listing folder;
  - a photographer under a confirmed booking uploads into that listing's folder;
  - stock-clips upload;
  - video-backgrounds upsert, over an own object and fresh;
  - staff update and delete of own-tenant listing objects;
  - agent-media `videos/<own uid>/` upload;
  - anon reads of all four public buckets.
- **Negative** (listing-media 23/23, agent-media 7/7, media 5/5, business-cards 5/5, plus `anon` may not execute the rule):
  - a cross-tenant listing, the own tenant with another tenant's listing, and the own tenant with a uuid that is no listing → 42501;
  - the photographer on another listing or the other tenant, and any photographer update or delete;
  - a stager with a confirmed booking, and a photographer whose booking is only `booked`;
  - a contact on listings, on stock-clips and on its own video-backgrounds folder;
  - an upsert over, or an insert into, another seat's video-backgrounds folder;
  - cross-tenant update and delete; a stock-clip delete; a stock-clips path with a non-scope segment;
  - agent-media cross-seat writes;
  - every signed-in write to media and business-cards;
  - anon insert and delete;
  - N28 ST-WIDE and ST-W-*-{tenant,seat}-{AB,BA} on the four buckets: 20/20 PASS.

**Proof, 2026-12-16** (one rolled-back DO block, round QZ evidence 10-sqst.md; NOT applied).
- The block executed the file's three texts, md5 `8c407c84…`, `305001b2…` and `03d5395b…`.
- BEFORE, 35 of the 40 negatives were ALLOWED, and all 19 positives were ALLOWED.
- AFTER, every POS and NEG passed.
- The rollback alone restored all four bucket fingerprints, the global fingerprint, and the function's absence.
- With m1570 and m1571, the storage set went from 39 to 23 policies and back to 39, `053b8007…`.

**Rollback** (file lines 268–287, exact). It drops the four scoped policies and the function, then recreates the 12 bucket-wide write policies. Use it for a broken upload only.

**Code waiting on this packet:** none for the doors that exist. Follow-ups:
- stock-clips/ has no tenant segment, so a staff seat of any tenant may add (never overwrite or delete) a clip there. Putting the brokerage in that path is a code change.
- OWNER-SQL §M.1's Status line, read by test:release-blockers B′ and test:production-readiness O1-LM, is rewritten to name this packet once it runs.
- business-cards staying public is the owner's question.

**Owner one-liner.** Once this runs, listing photos and videos can be changed only by the listing's own brokerage staff and the booked photographer. Today any account in any brokerage can overwrite or delete them. Nobody loses the ability to view public media.

---

## Packet — m1573: a filled offer copy is reached only by a seat that may read its offer (round QZ, lane SQ-FL, m1570 review P1; m1573 review P1-1)

File: `supabase/migrations/m1573-a-filled-offer-copy-is-reached-only-by-a-seat-that-may-read-its-offer.sql` (wave 159 round QZ, lane SQ-FL). It closes the m1570 independent review's "P1 (residual, not a regression)", and the m1573 independent review's P1-1 (the user-id / offer-id folder collision).
- It narrows ONE arm of the live `brokerage_forms_path_readable(text)`, the `filled/{offerId}/…` arm, and adds one SECURITY DEFINER helper, `offer_own_agent_visible(uuid)`.
- It must come after m1570, which is in the ledger since 2026-12-16: m1570's "brokerage-forms owner read" policy is what puts this function in front of every signed-in storage read.
- It is independent of every other packet, and no packet depends on it.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (P1-1 and P2-3 fixed before apply; AFTER probe 33/33), ledger `20261216180942` (owner ruling matrix register row 65; round QZ evidence 13-m1573-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16, round 2 after the independent review; lane SQ-FL proof.md). File md5 `9e1c5350b44e508bf048c36732a90c7a` (287 lines). Section md5s, as executed by the proof: Step 0 `0eb1cc8796651496e21ae2bc8a0816ec`, body `26214ed4c57c18810ec8997fe905b09a`, rollback `2d9a59e011fe67208af06b90d15012c0`.

**Who runs it:** the owner in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt` as `postgres`, or the integrator through the Supabase MCP under the owner's written authorization.

It is one transaction. Step 0 (file lines 156–195) sits INSIDE it, after `BEGIN;` (review P2-3), so a refusal aborts the transaction even where the client keeps going after an error, as `psql` does without `ON_ERROR_STOP`. Step 0 refuses the whole packet, changing nothing, in any of these cases:
- the `md5(pg_get_functiondef)` of any of the four functions it builds on is not the value measured 2026-12-16, or the function is missing:
  - `brokerage_forms_path_readable(text)` `588f907620748f5ddbb15d39a45273ce`;
  - `offer_staff_visible(uuid)` `961e0af3c97a2fb118fd31cf0f00cecc`;
  - `brokerage_forms_seat_active()` `3b320b0b3b221b973bae393bc60f51c1`;
  - `current_user_brokerage_id()` `ca32e0e6ba3688065ebcfe698c69c4ac`;
- `offer_own_agent_visible(uuid)` already exists (drift, or already run);
- the grants on `brokerage_forms_path_readable` are not `{=X/postgres,postgres=X/postgres,anon=X/postgres,authenticated=X/postgres,service_role=X/postgres}`;
- fewer or more than the 11 columns the own-agent rule reads exist (offers `agent_id`, `listing_id`, `transaction_id`, `brokerage_id`; listings `agent_id`; transactions `agent_id`, `buyer_agent_id`, `seller_agent_id`; agents `user_id`, `brokerage_id`, `is_active`);
- `auth.users.id` is missing, or the role running the packet (which will own the function) cannot read it.

**Why** (file lines 11–25).
- A filled offer copy lives in the private brokerage-forms bucket at `filled/{offerId}/…`. Its writer is `app/actions/buyer-offer/prefill-storage-form.ts`, and the copy carries the buyer's name, price and terms.
- The live `filled/` arm admits it whenever the offer is in the seat's brokerage. So ANY active staff seat of the tenant reads EVERY filled copy of the tenant, and listing `filled/` enumerates them; that includes another team's agent and another team's lead.
- The offer ROW is narrower: `offers_tenant_select` is `offer_staff_visible(id) OR offer_contact_party_visible(id)`, and `agent_manage_offers` admits the offer's own agent.
- The code twin, `lib/forms/form-path-scope.ts checkFormPathsInScope`, read offers on the service client filtered by brokerage only, so it was just as wide.
- **Part 2, the m1573 review's P1-1:**
  - `filled/{userId}/…` (a copy with no offer; the writer falls back to the user's id) and `filled/{offerId}/…` share ONE folder namespace.
  - A signed-in staff seat may INSERT an offers row choosing its id: `authenticated` holds INSERT on `offers.id`, and `agent_manage_offers` is FOR ALL with no WITH CHECK.
  - The reviewer planted an offer whose id IS another user's id, a colleague's and a tenant-B user's. It then read that user's own folder through the offer branch, before AND after the packet's first text (1 → 1), across tenants.

**The rule** (file lines 27–38). A filled copy is reached exactly by:
- the user whose own id is the folder (unchanged);
- platform staff (unchanged);
- an active staff seat that may read the offer row:
  - as STAFF, through `offer_staff_visible`: a brokerage admin who is not a team lead, a TC, or the lead of the team of an agent on the offer, its listing or its transaction;
  - or as the offer's OWN AGENT, through the new `offer_own_agent_visible`: the session user's agents row, pinned to the offer's brokerage and not deactivated, named as the offer's agent, its listing's agent, or its transaction's agent, buyer's agent or seller's agent.

In that offer branch the folder id is never an auth user's id: `NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = o.id)`. So a planted offer cannot open another user's own folder, and no `filled/` branch except platform staff's reaches another tenant. A contact party stays out, because the whole function still sits behind the staff-seat gate.

**The change** (SQL lines 154–287).
- The helper `public.offer_own_agent_visible(uuid)` is SECURITY DEFINER, STABLE, with `search_path = public, pg_temp`. EXECUTE is revoked from PUBLIC and anon, and granted to authenticated and service_role.
- `CREATE OR REPLACE` of `brokerage_forms_path_readable` differs from the live text in ONE line, which becomes three:
  ```
  -   WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id())))
  +   WHERE o.id::text = split_part(p_name, '/', 2) AND o.brokerage_id = public.current_user_brokerage_id()
  +     AND NOT EXISTS (SELECT 1 FROM auth.users au WHERE au.id = o.id)
  +     AND (public.offer_staff_visible(o.id) OR public.offer_own_agent_visible(o.id)))))
  ```
  The `agents/`, `brokerage/`, packets and `teams/` arms, the `..` refusal, the seat gate and the platform arm are byte-identical. `CREATE OR REPLACE` keeps the grants, and none are restated.
- A POSTCONDITION inside the transaction checks all of these, or nothing persists:
  - readable md5 `adfd86ae094fca963469745688bd01ff`;
  - helper md5 `22cf815833a2746506cd6373c0682ef3`;
  - the readable ACL is unchanged;
  - the helper is SECURITY DEFINER with its `search_path` pinned;
  - anon may not execute the helper, and authenticated may.

No table, column or CHECK changes, so there is no cache to regenerate.

**BEFORE readback** (file lines 59–63): `brokerage_forms_path_readable(text)` `588f907620748f5ddbb15d39a45273ce`, `offer_staff_visible(uuid)` `961e0af3c97a2fb118fd31cf0f00cecc`, and no `offer_own_agent_visible` row.

Live counts, 2026-12-16 (read-only):
- 0 offers;
- 0 brokerage-forms objects (0 under `filled/`);
- 0 transactions naming a buyer's or seller's agent;
- 0 contacts linked to a `users` row;
- `agents.user_id` is UNIQUE;
- `auth.users` 20, `public.users` 23 (1 auth user with no users row, 4 users rows with no auth user);
- 0 offers whose id is an auth user's id.

So applying it changes no live object's reach today. The rule is proven on fixture rows.

**AFTER readback** (file lines 65–82).
- **Read-back:** readable `adfd86ae094fca963469745688bd01ff`, `offer_staff_visible` unchanged, helper `22cf815833a2746506cd6373c0682ef3`; `has_function_privilege('anon', 'public.offer_own_agent_visible(uuid)', 'EXECUTE')` = false.
- **Positive (15):** each of these reads the filled copy of a tenant-A offer through `storage.objects` → 1:
  - the offer's own agent;
  - the listing's agent;
  - the transaction's agent, buyer's agent and seller's agent;
  - the tenant admin, broker, compliance officer and TC;
  - the lead of the offer agent's team;
  - platform staff.

  Also → 1: a seat reading its own `filled/{uid}/` folder; a tenant-B admin reading a tenant-B offer's copy; and each victim of the planted-offer attack reading its own folder.
- **Negative (18):** each of these → 0:
  - an agent of another team in the same brokerage;
  - the lead of another team;
  - an agent with no part in the offer;
  - the offer's contact party (a contact seat);
  - a tenant-B admin and agent;
  - tenant-A seats reading a tenant-B offer's copy;
  - another user's `filled/{uid}/` folder;
  - a tenant-A seat whose agents row, the one the offer names, sits in tenant B (the brokerage pin);
  - **the planted-offer attack:**
    - an agent inserts, through its own row security, offers whose ids are a colleague's user id and a tenant-B user's id;
    - that agent then reads the colleague's own folder and the tenant-B user's folder;
    - its team's lead and the tenant admin read the tenant-B user's folder.

**Proof, 2026-12-16, round 2** (one rolled-back DO block, lane SQ-FL proof.md; NOT applied).
- The block executed this file's Step 0, body and rollback texts: `0eb1cc87…`, `26214ed4…`, `2d9a59e0…`.
- It created 6 offers and 9 filled objects as fixtures inside the block, and planted the two offers through the attacker's own row security (`OK rows=1` each).
- BEFORE, 12 of the 18 negatives were ALLOWED: every same-tenant agent or lead seat, and all four planted-offer reads, including the cross-tenant ones. That is the defect, seen.
- AFTER, the verdict is 33/33 PASS: positives 15/15 and negatives 18/18. (Round 1 printed 27 probes, 13 and 14, and wrongly reported them as "28 of 28"; the packet header now says so.)
- Victim-folder listing: before, the attacker, its lead and the tenant admin each listed 2; after, each lists 0, and each victim still lists its own.
- The function diff is exactly the one line above, which becomes three.
- The packet's own ROLLBACK restored `588f907620748f5ddbb15d39a45273ce` and dropped the helper, and the old reach came back: N01, N02, N03 and the planted reads X01 and X02 were ALLOWED again.
- A read afterwards found the live state clean: readable `588f9076…`, no helper, 0 offers, 0 objects, 0 fixture rows.

**Rollback** (file lines 84–121, exact). It recreates the live `pg_get_functiondef` text byte for byte (md5 `588f907620748f5ddbb15d39a45273ce`), then runs `DROP FUNCTION public.offer_own_agent_visible(uuid);`. It brings back the tenant-wide reach of filled copies and the planted-offer reach, so use it for a broken offer-form flow only.

**Code waiting on this packet:** none. The code twin ships in the same lane and is correct with or without the packet.
- `lib/forms/form-path-scope.ts checkFormPathsInScope` makes two reads, both failing closed, for a `filled/{offerId}` path:
  1. On the SERVICE client, the id must not be a `users.id`, because another user's own folder is never an offer folder.
  2. The offer must be readable through the caller's SESSION client (row security decides), still pinned to the session's brokerage.
- The session reader is a required argument. None, or a refused read, refuses the path.
- Its callers pass their session client: `prefill-storage-form.ts` ×2, `esign-anchor-plan.ts`, `submit-for-signature.ts` and `listings-kernel.ts` `sendListingAgreementForSignatureAction`.
- The twin follows the offers ROW policies, so it differs from this rule in FOUR shapes. Live rows of each: 0.
  - **Narrower** (it refuses where storage allows; fail closed):
    1. a transaction's buyer's or seller's agent;
    2. an own agent typed other than `agent` who leads no team of the offer.
  - **Wider** (it allows where storage refuses):
    3. an agents row in another tenant than the offer;
    4. a staff seat that is also the offer's linked contact.
- It also reads a different namespace: `public.users` where storage reads `auth.users`.
  - 1 live auth user has no users row, so the twin does not exclude it. No form door can write that user's folder.
  - 4 live users rows have no auth user, so the twin excludes them and storage does not.

**Not changed (reported, each its own packet).**
- `agent_manage_offers`, the offers row policy for an offer's own agent, has four gaps:
  - it requires `user_type = 'agent'`;
  - it names no brokerage;
  - it has no WITH CHECK;
  - it reads `transactions.agent_id` only.

  Also, `authenticated` may choose or change `offers.id`. That is the root of P1-1, closed here at the reader, not at the writer.
- `offer_staff_visible` takes one led team (`LIMIT 1`, no ORDER), so a lead of two teams reaches only one team's copies (review P2-2). The offers row agrees, and 0 live users lead two teams.
- `current_user_brokerage_id()`, `current_user_type()` and `is_platform_admin()` have no pinned `search_path` (review P2-5). This packet calls them only from pinned callers.
- The m1570 `..` refusal (m1570 review P2) is unchanged.
- The offer id lookup cannot use the primary key (review P2-6); there are 0 rows today.

**Owner one-liner.** Once this runs, a filled offer (the buyer's name, price and terms) opens only for the staff who oversee that offer and the agents on it. Nobody can use a made-up offer to open another person's own forms folder. Today any agent in the brokerage can open, and list, every filled offer.

## Packet — m1580: a signed-in seat never reads an on-camera release; the render check reads it behind its gate (round QZ, lane SQ-RS, m1470 F3)

File: `supabase/migrations/m1580-a-signed-in-seat-never-reads-an-on-camera-release-the-render-check-reads-it-behind-its-gate.sql` (wave 159 round QZ, lane SQ-RS; m1470 review finding F3; N28 row PV-m1470-on_camera_releases-SELECT-authenticated). It is independent of every other packet. It must run only AFTER lane SQ-RS's code commit `538e41ba4` is deployed.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (round QZ sqrs/REVIEW-independent.md: APPLY), ledger `20261216170135` (owner ruling matrix register row 59; round QZ evidence 12-policy-residue-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16, round QZ evidence 10-sqrs.md §2).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor of project `hrvaqgvukzxfskkcrwbt`, or the integrator through the Supabase MCP under the owner's §10 authorization of 2026-12-15. No lane applies it. It is one transaction.

Step 0 (file lines 60–74) refuses the whole packet, changing nothing, in three cases:
- the table is missing;
- `on_camera_releases_tenant_select` is not the m1470 text (md5(qual) `a7405170b6f551c8fda57792150b3ee8`);
- the service-role policy is missing.

**Why** (file lines 12–25). m1470 gave `authenticated` SELECT on `on_camera_releases`, with the row policy `tenant AND is_tenant_staff_seat()`. So every staff seat of the tenant, every agent included, reads every release:
- the subject's name;
- a minor's guardian's name and relationship;
- the signed name;
- the revocation reason.

Nobody ruled that, and no screen reads it. All five code sites that touch the table are in `lib/video/video-staging.ts` and use its `svc` parameter. The two callers that handed it a SESSION client now pass the service client after the gate they already pass (`app/api/did/generate-video/route.ts`; `lib/kernel/video.ts` `submitVideoGenerationJob`; `lib/video/video-render-hold.ts` `releaseReader`). No session-client path reads the table, so the narrowest correct reach is none.

**The change** (SQL lines 76–81): `REVOKE SELECT ON public.on_camera_releases FROM authenticated;` and `DROP POLICY on_camera_releases_tenant_select`. The service-role policy and both triggers stay. There is no table, column or CHECK change, so there is no cache to regenerate. Tombstone (file lines 54–56): the survivor for every legitimate read is the service-client path in `lib/video/video-staging.ts`.

**BEFORE readback** (file lines 34–36):
- query 1: two policies:
  - `on_camera_releases_tenant_select`: SELECT, `{authenticated}`, md5(qual) `a7405170…`;
  - `service_role_on_camera_releases`: ALL, `{service_role}`;
- query 2: `has_table_privilege('authenticated', 'public.on_camera_releases', 'SELECT')` = t.

The table has 0 rows live.

**AFTER readback** (file lines 38–44):
- **Positive:** `service_role` holds SELECT, its policy is unchanged, and a release written in a rolled-back block is read back by the service role (1).
- **Negative:** `authenticated` and `anon` hold no SELECT. A signed-in agent, broker and admin of the release's own tenant each get 42501. `on_camera_releases_tenant_select` no longer exists. N28's PV-m1470-on_camera_releases-SELECT-authenticated reads REFUSED.

**Proof, 2026-12-16** (round QZ evidence 10-sqrs.md §2; NOT applied). One DO block executed this file's Step 0 (md5 `46d07faa…`), body (`575ef797…`) and rollback (`5f9a102b…`) on a fixture release in tenant A.
- BEFORE, the agent read the release (1): the hole, seen.
- AFTER, A4–A12 were all PASS: service_role reads 1; agent, broker and admin get 42501; one policy is left; the triggers are kept.
- Step 0 refused a rerun.
- The rollback restored the qual md5 and the grant.

The proof ended in RAISE: 35 PASS / 0 FAIL across m1580 and m1581.

**Rollback** (file lines 46–52, exact): GRANT SELECT back to `authenticated` and recreate the m1470 policy. Use it only if a release read breaks, because it brings the exposure back.

**Code waiting on this packet:** none. The code it needs is already committed (`538e41ba4`). Applied before that code is deployed, a render with a real person on camera is HELD ("the on-camera releases could not be read"). That fails closed, never as a leak, but a legitimate render waits.

**Owner one-liner.** Once this runs, an on-camera release (who appeared, a minor's guardian, the signature) is read only by the system when it checks a video. Today every agent in the brokerage can read every release.

---

## Packet — m1581: a newsletter row stays in the tenant of the seat that writes it (round QZ, lane SQ-RS, N28 XT-m1535 N-A / N-B)

File: `supabase/migrations/m1581-a-newsletter-row-stays-in-the-tenant-of-the-seat-that-writes-it.sql` (wave 159 round QZ, lane SQ-RS; N28 rows XT-m1535-newsletter_campaigns-N-A and N-B). It is independent of every other packet and does not touch m1535's columns or trigger.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (APPLY), ledger `20261216170148` (owner ruling matrix register row 60; round QZ evidence 12-policy-residue-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16, round QZ evidence 10-sqrs.md §2).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor, or the integrator through the Supabase MCP under the owner's §10 authorization. It is one transaction.

Step 0 (file lines 63–78) refuses in two cases:
- the four policies are not the measured text (md5 `7d8b833e…` ×3 qual, update with_check `7d8b833e…`, insert with_check `d01c7751…`);
- any row with `brokerage_id IS NULL` exists, since that row would vanish from every seat.

**Why** (file lines 9–22). All four row policies of `newsletter_campaigns` carry `(brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())`, in USING and in WITH CHECK. So a seat may:
- set its own row's tenant to NULL (N28 N-A / N-B: ALLOWED);
- insert a tenant-less row.

Every seat of EVERY tenant then reads, updates and deletes that row. The code has no tenant-less newsletter. The comment-stripped census found 87 `.from("newsletter_campaigns")` sites in 37 files, with no `brokerage_id.is.null` read and no `brokerage_id: null` write. Every writer stamps the actor's tenant.

**The change** (SQL lines 80–95). ALTER POLICY on all four, to `brokerage_id = public.current_user_brokerage_id()`, in USING and WITH CHECK. The insert keeps `AND public.is_tenant_staff_seat()`. There is no table, column or CHECK change, so there is no cache to regenerate.

**BEFORE readback** (file lines 34–37):
- query 1: the four policies with the md5s above;
- query 2: rows with no tenant = 0.

Live: 0 rows.

**AFTER readback** (file lines 39–45):
- **Positive:** a staff seat reads, inserts, updates and deletes a newsletter row of its own tenant (1 each).
- **Negative:** the same seat setting its own row to `brokerage_id = NULL` is refused (42501), as is inserting a row with no tenant (42501) and moving its row to the other tenant (42501). A seat of the other tenant reads, updates and deletes 0 of that tenant's rows, and 0 of a tenant-less row written by the server. N28's XT-m1535-newsletter_campaigns-N-A and N-B read REFUSED.

**Proof, 2026-12-16** (round QZ evidence 10-sqrs.md §2; NOT applied). One DO block executed this file's Step 0 (`266470c8…`), body (`ee3df19d…`) and rollback (`f1fd20cc…`).
- BEFORE: N1–N4 ALLOWED, the hole seen four ways.
- AFTER: N5–N16 PASS.
- Step 0 refused a rerun.
- The rollback restored all four md5s.

The proof ended in RAISE: 35 PASS / 0 FAIL across m1580 and m1581.

**Rollback** (file lines 46–57, exact): it restores the four null-tenant arms, and with them the cross-tenant row.

**Code waiting on this packet:** none.

Same shape elsewhere, not changed here: `ai_video_projects` carries the identical null-tenant arm on its four policies. It needs its own census and packet.

**Owner one-liner.** Once this runs, a newsletter always belongs to the brokerage that wrote it. Today a newsletter can be set to "no brokerage", and every other brokerage can then read, change or delete it.

---

## Packet — m1582: an office admin reaches the contacts and listings of its office, and never a listing's private terms (round QZ, lane SQ-RS, N28 seat-B rows)

File: `supabase/migrations/m1582-an-office-admin-reaches-the-contacts-and-listings-of-its-office-and-never-a-listings-private-terms.sql` (wave 159 round QZ, lane SQ-RS; N28 rows XT-m1350-POS-B, XT-m1375-POS-B, XT-m1472-POS-B, SE-m1379-contacts-POS-B and the 27 "seat B may write no contacts row of its own tenant" rows). It runs after m1375, m1388 and m1472, which are all in the ledger. It is independent of m1580, m1581 and m1583–m1585.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (APPLY), ledger `20261216170211` (owner ruling matrix register row 61; round QZ evidence 12-policy-residue-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16, round QZ evidence 10-sqrs.md §3).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor, or the integrator through the Supabase MCP under the owner's §10 authorization. It is one transaction.

Step 0 (file lines 148–164) refuses in four cases:
- `broker_office_reaches_contact` is not m1375's text (md5(pg_get_functiondef) `63f3a5a1…`);
- `listing_private_terms_reachable` is not m1388's (`86c1d52a…`);
- `broker_read_brokerage_listings` is not the measured qual (`b54e2273…`);
- `authenticated` can read `listings.commission_rate`, which means m1472 is not in force.

**Why** (file lines 11–39). A tenant seat typed `admin` or `broker_admin` reads 0 of its own tenant's contacts and listings, and writes none (N28 after m1565). No listings SELECT policy admits it, and m1375's office predicate admits `broker` / `broker_owner` only. The rule is already decided:
- OC-2 (owner, 2026-12-03): "owners should be tenant wide and brokers should be per location".
- Wave 158 (W157 §9 #10) admitted admin / broker_admin to `lib/auth/contact-access.ts` `RECORD_ADMIN_USER_TYPES`, judged by the ONE office scope, `resolveRecordGateScope`.
- m1375's own header says "THE RULE IS THE CODE'S", but its SQL kept two of the code's four seats.
- `lib/auth/agent-work-oversight.ts` applies the same office scope to listings for "broker / broker admin / owner / admin", and keeps `PRIVATE_TERMS_OFFICE_SEATS` to broker / broker_owner.

Nothing new is decided here. The SQL is made to hold the code's seat set.

**The change** (SQL lines 166–245):
- `broker_office_reaches_contact()` admits `admin`, `broker`, `broker_admin` and `broker_owner`, with the office scope unchanged. This is the USING of the contacts read, update and delete policies, so an admin seat may now read, update and delete the contacts of its office scope, exactly as the server already lets it.
- `listing_private_terms_reachable()`: its office arm names `current_user_type() IN ('broker', 'broker_owner')` itself, so its answer is unchanged. Private terms do not widen, and m1472's column REVOKE is untouched.
- `broker_read_brokerage_listings` keeps its broker / broker_owner tenant arm and gains `OR broker_office_reaches_contact(…)`.
- Contact INSERT and every listing write are NOT changed.
- There is no table, column or CHECK change, so there is no cache to regenerate.

**BEFORE readback** (file lines 52–56):
- md5(pg_get_functiondef) of `broker_office_reaches_contact` = `63f3a5a1…`;
- md5(pg_get_functiondef) of `listing_private_terms_reachable` = `86c1d52a…`;
- md5(qual) of `broker_read_brokerage_listings` = `b54e2273…`.

**AFTER readback** (file lines 58–68):
- **Positive:**
  - a tenant admin seat (one office in its tenant) reads its tenant's contact and listing (1 each), and updates and deletes the contact (1);
  - an admin and a broker_admin pinned to office 1 of a two-office tenant read office 1's contact and listing;
  - a broker's counts are unchanged, and a broker still reaches private terms in its office scope.
- **Negative:**
  - the admin reads 0 contacts and 0 listings of the other tenant;
  - the office-1 seats read and update 0 of office 2;
  - admin and broker_admin do NOT reach a listing's private terms (`listing_private_terms_reachable` = f) except on their own listing;
  - SELECT of `commission_rate` is refused 42501;
  - contact INSERT is still refused 42501;
  - moving a contact to another tenant is refused 42501;
  - an admin's listing UPDATE matches 0.

**Proof, 2026-12-16** (round QZ evidence 10-sqrs.md §3; NOT applied). One DO block executed this file's Step 0 (`af8c654f…`), body (`962336de…`) and rollback (`b5cb488d…`), using two-office fixtures in tenant A and fixtures in tenant B.
- BEFORE: B1/B2 showed the gap (0), and B4/B5 showed that a broker fixture reads the same rows (1).
- AFTER: P1–P15 and N1–N16 all PASS.
- Step 0 refused a rerun.
- The rollback restored all three md5s, and R4 shows the gap back.

The proof ended in RAISE: 50 PASS / 0 FAIL.

**Rollback** (file lines 69–141, exact): it restores m1375's and m1388's bodies byte for byte, and the listings policy's measured text.

**Code waiting on this packet:** none. After it is stamped, `scripts/wave159-qr-guard.ts` C3 should read the private-terms seat pair from this file's `listing_private_terms_reachable` instead of m1375's seat arm.

Not closed here:
- the seat-B listings and transactions WRITE rows: no ruling gives an admin seat listing or deal write reach through the session;
- an UNPINNED admin in a tenant with two or more offices still reaches nothing by office (m1375's rule). A tenant-wide owner seated as `admin` needs the tenant leadership grant (m1349).

**Owner one-liner.** Once this runs, your office admins see the contacts and listings of the office they run, as the app already allows, and still never see a listing's private commission or walk-away terms. Today the database shows them nothing.

---

## Packet — m1583: a vendor seat reads only the bookings of its own tenant (round QZ, lane SQ-RS, m1565 review F7 (a))

File: `supabase/migrations/m1583-a-vendor-seat-reads-only-the-bookings-of-its-own-tenant.sql` (wave 159 round QZ, lane SQ-RS; the m1565 independent review, finding F7 (a), evidence 05-m1565-independent-review.md). It runs BEFORE m1585, whose Step 0 refuses until this policy reads the text below. It is independent of m1584.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (APPLY), ledger `20261216170219` (owner ruling matrix register row 62; round QZ evidence 12-policy-residue-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16, round QZ evidence 10-sqrs.md §4).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor, or the integrator through the Supabase MCP under the owner's §10 authorization. It is one transaction.

Step 0 (file lines 47–57) refuses in two cases:
- `vendor_bookings_vendor_read_own` is not the measured qual (`6d064c83…`);
- `is_current_user_vendor(uuid)` has drifted (`5830c22f…`).

**Why** (file lines 9–16). `vendor_bookings_vendor_read_own` is `vendor_id IN (the caller's vendor ids)`, with no tenant predicate. A platform vendor (`vendors.brokerage_id` NULL, live `d0…25`) is shared across tenants. So a tenant-B vendor seat linked to it reads every tenant's bookings of that vendor: who booked, the cost, notes, the contact. The sibling `vendor_bookings_vendor_update_own` (m965) already pins the tenant.

**The change** (SQL lines 59–64). `ALTER POLICY vendor_bookings_vendor_read_own USING ((brokerage_id = current_user_brokerage_id()) AND is_current_user_vendor(vendor_id))`, which is the update policy's predicate word for word. There is no table, column or CHECK change.

**BEFORE readback** (file lines 27–29): the three `vendor_bookings` policies:
- `vb_brokerage` `a7405170…`;
- `vendor_bookings_vendor_read_own` `6d064c83…`;
- `vendor_bookings_vendor_update_own` `ba80dc7c…`/`ba80dc7c…`.

Live: 0 bookings.

**AFTER readback** (file lines 31–35):
- **Positive:** md5(qual) of read_own = `ba80dc7c…`. A vendor seat reads its vendor's booking in its own tenant (1), and a staff seat of that tenant still reads it (1).
- **Negative:** a vendor seat of the OTHER tenant, linked to the same shared vendor, reads 0 of that booking.

**Proof, 2026-12-16** (round QZ evidence 10-sqrs.md §4; NOT applied). One DO block executed Step 0 (`2f00a94f…`), body (`1d11d18a…`) and rollback (`349d3805…`).
- BEFORE: K1/K2 showed the cross-tenant read (1 each).
- AFTER: K5–K11 all PASS.
- Step 0 refused a rerun.
- The rollback restored `6d064c83…`, and R7 shows the hole back.

The proof ended in RAISE: 59 PASS / 0 FAIL across m1583–m1585.

**Rollback** (file lines 37–43, exact). Run m1585's rollback FIRST if m1585 is in force.

**Code waiting on this packet:** none.

**Owner one-liner.** Once this runs, a vendor that works for several brokerages sees only the bookings of the brokerage the person signing in belongs to. Today it sees every brokerage's bookings of that vendor.

---

## Packet — m1584: a vendor seat reaches a deal or a contact only in its own tenant (round QZ, lane SQ-RS, m1565 review F7 (b))

File: `supabase/migrations/m1584-a-vendor-seat-reaches-a-deal-or-a-contact-only-in-its-own-tenant.sql` (wave 159 round QZ, lane SQ-RS; the m1565 independent review, finding F7 (b), and its twin on contacts). It is independent of every other packet.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (APPLY), ledger `20261216170231` (owner ruling matrix register row 63; round QZ evidence 12-policy-residue-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16, round QZ evidence 10-sqrs.md §4).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor, or the integrator through the Supabase MCP under the owner's §10 authorization. It is one transaction.

Step 0 (file lines 120–129) refuses unless both of these hold:
- `vendor_has_transaction_access` is the measured text (`41ff964f…`);
- `vendor_has_contact_access` is the measured text (`74b9e729…`).

**Why** (file lines 9–21). `transactions_vendor_scoped_read` and `contacts_vendor_scoped_read` have no outer tenant predicate. Their functions pin each arm to the ROW's tenant, never the SEAT's. The review saw it live: a tenant-B vendor seat linked to the shared vendor read a tenant-A deal through tenant A's assignment row. `vendor_has_contact_access` also ran without a pinned `search_path`. `documents_tenant_select` calls the transaction function under an outer tenant pin, so it is not open, and it is unchanged.

**The change** (SQL lines 131–206). Both functions first require that the deal or the contact is in the SEAT's tenant (`current_user_brokerage_id()`, from `auth.uid()`). Every existing arm is kept exactly. `vendor_has_contact_access` also refuses a NULL id and gains `SET search_path = public, pg_temp`. There is no table, column or CHECK change.

**BEFORE readback** (file lines 31–33):
- `vendor_has_transaction_access` md5(pg_get_functiondef) `41ff964f…`, proconfig `search_path=public, pg_temp`;
- `vendor_has_contact_access` `74b9e729…`, proconfig NULL.

**AFTER readback** (file lines 35–41):
- **Positive:** a tenant-A vendor seat linked to the shared vendor reads tenant A's deal through tenant A's assignment (1), and tenant A's contact through its active grant (1). A tenant-A seat of a full-access tenant-A vendor reads its own tenant's deal and contact (1).
- **Negative:** a tenant-B seat linked to the same vendor reads 0 of that deal and 0 of that contact. A tenant-B seat of the tenant-A full-access vendor reads 0 of both. `vendor_has_contact_access(NULL)` = f.

**Proof, 2026-12-16** (round QZ evidence 10-sqrs.md §4; NOT applied). One DO block executed Step 0 (`b3a9f1af…`), body (`b118d7ea…`) and rollback (`23786799…`).
- BEFORE: T1, T3, C1 and C3 showed the holes (1 each).
- AFTER: T5–T9 and C4–C8 all PASS.
- Step 0 refused a rerun.
- The rollback restored both md5s and proconfig NULL, and R8 shows the hole back.

The proof ended in RAISE: 59 PASS / 0 FAIL across m1583–m1585.

**Rollback** (file lines 43–109, exact): the live bodies, byte for byte. The contact function's search_path is unpinned again.

**Code waiting on this packet:** none.

Not changed here: `transaction_milestones_tenant_insert`'s WITH CHECK is `((brokerage_id IS NULL) OR (brokerage_id = current_user_brokerage_id())) AND (is_tenant_staff_seat() OR (transaction_id IS NOT NULL AND is_assigned_vendor_on_transaction(transaction_id)))`. By its text, a vendor seat could insert a tenant-less milestone on another tenant's deal assigned to its shared vendor. That was read from the policy, NOT probed, and it needs its own probe, census and packet.

**Owner one-liner.** Once this runs, a vendor sees a deal or a client only inside the brokerage its user belongs to. Today a vendor shared by two brokerages can open one brokerage's deal from the other brokerage's account.

---

## Packet — m1585: a vendor seat reads no agents row, and still sees the agent who assigned it (round QZ, lane SQ-RS, m1565 review F7 (c))

File: `supabase/migrations/m1585-a-vendor-seat-reads-no-agents-row-and-still-sees-the-agent-who-assigned-it.sql` (wave 159 round QZ, lane SQ-RS; the m1565 independent review, finding F7 (c)). It runs AFTER m1583: Step 0 refuses until `vendor_bookings_vendor_read_own` reads m1583's text.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (APPLY after the vendor portals' agent card moved behind the gate), ledger `20261216170253` (owner ruling matrix register row 64; round QZ evidence 12-policy-residue-applied.md). Before that it was proven inside one rolled-back transaction (2026-12-16, round QZ evidence 10-sqrs.md §4).

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor, or the integrator through the Supabase MCP under the owner's §10 authorization. It is one transaction.

Step 0 (file lines 94–108) refuses in three cases:
- `agents_read_brokerage` is not the measured qual (`b3e6f364…`);
- `vendor_seat_counterpart_user_ids()` is not m1565's text (`c40cdc30…`);
- m1583 is not in force (read_own `ba80dc7c…`).

**Why** (file lines 10–27). `agents_read_brokerage` admits a seat typed `vendor` (and `lender`, which is no user type, per CLAUDE.md §4 and m603) to every agents row of its tenant. That includes `commission_split`, `transaction_fee`, `desk_fee` and `ytd_gci`. CLAUDE.md §5: "Contacts, lenders and vendors see no financials — only their own." The review measured vendor seats reading agents = 4.

A comment-stripped census of 1,014 `.from("agents")` sites found no vendor or lender session path that reads agents. The one dependent is m1565's helper: it copied the policy's list so that a vendor still sees the ASSIGNING agent's users row. So the helper is restated:
- the booker arm takes m1583's tenant pin;
- the assigner arm pins the agent's tenant directly.

**The change** (SQL lines 110–151):
- `agents_read_brokerage` drops `'lender'` and `'vendor'`, with every other seat unchanged;
- `CREATE OR REPLACE vendor_seat_counterpart_user_ids()`, with the same signature, SECURITY DEFINER and `search_path=''`, and a new COMMENT.

There is no table, column or CHECK change.

**BEFORE readback** (file lines 37–39):
- md5(qual) of `agents_read_brokerage` = `b3e6f364…`;
- md5(pg_get_functiondef) of `vendor_seat_counterpart_user_ids()` = `c40cdc30…`.

**AFTER readback** (file lines 41–46):
- **Positive:** an agent, a broker and the tenant-B admin read the same agents rows as before (4 / 4 / 1). A vendor seat reads the same users rows as before (3), including the booker and the assigning agent.
- **Negative:** each vendor seat reads 0 agents rows. Its helper no longer returns a booker of another tenant, and it reads 0 of tenant B's booker.

**Proof, 2026-12-16** (round QZ evidence 10-sqrs.md §4; NOT applied). One DO block executed Step 0 (`e535b32a…`), body (`279a3b34…`) and rollback (`9f41d6fa…`).
- This Step 0 run BEFORE m1583 refused (the order guard).
- BEFORE: G1/G2 showed vendors reading 4 and 1 agents rows.
- AFTER: G6–G11 and H6–H11 all PASS.
- Step 0 refused a rerun.
- The rollback restored both md5s, and R9 shows the hole back.

The proof ended in RAISE: 59 PASS / 0 FAIL across m1583–m1585.

**Rollback** (file lines 48–90, exact). It restores m1565's helper byte for byte and the 13-name policy. Run it BEFORE m1583's rollback.

**Code waiting on this packet:** none.

**Owner one-liner.** Once this runs, a vendor no longer sees your agents' splits, fees or production. It still sees the name of the agent who hired it. Today any vendor account can read every agent's money in the brokerage.

## Packet — m1586: an offer request is written only by the server, never by a signed-in seat (round QZ, lane SQ-R2, SQ-RS review P2-1)

File: `supabase/migrations/m1586-an-offer-request-is-written-only-by-the-server-never-by-a-signed-in-seat.sql` (wave 159 round QZ, lane SQ-R2; the SQ-RS independent review, finding P2-1). Independent of every other packet.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1), ledger `20261216195238` (owner ruling matrix register row 66; round QZ evidence 14-m1586-m1589-applied.md). Before that it was proven inside one rolled-back transaction (round QZ sqr2/raise-results.txt: 16 PASS / 0 FAIL). Step 0 and the body ran in one transaction; the BEFORE read equalled the packet's live read, the AFTER read equalled its expected texts, and the rolled-back two-tenant probe against the live rule read 14 PASS / 0 FAIL.

**Who runs it:** the owner, as `postgres`, in the Supabase SQL editor, or the integrator through the Supabase MCP under the owner's §10 authorization. It is one transaction.

**Why** (file header, "THE FINDING" and "THE CENSUS"). `offer_intents_insert` (m619) admits a signed-in row through three arms: platform support; any seat that can SEE the contact (an EXISTS that runs under the contacts policies, so m1582 widened it to the office admin); and the contact's own portal seat with no tenant pin, so a portal seat may name any brokerage. The comment-stripped census finds ONE writer, `recordOfferIntent` in `app/actions/buyer-offer-tools.ts`, on the SERVICE client after the portal door's gate; every update, read, move and archive is on the service client too; no RPC, function, trigger or view touches the table. No signed-in seat needs either tenant arm.

**The change:** the INSERT check keeps the platform arm alone, the arm all four `offer_intents` policies already carry. There is no table, column or CHECK change; the select, update and delete policies are untouched.

**BEFORE readback:** md5(with_check) of `offer_intents_insert` = `ca83a89c…` (m619's text); `is_platform_admin()` md5 `ce372af0…`; 0 rows.

**AFTER readback:**
- **Positive:** the check reads `is_platform_admin()`; a platform admin seat and the service role each insert (1); the contact's agent and the tenant admin still read the row.
- **Negative:** the tenant admin, a broker, the contact's own agent and the contact's portal seat each get 42501; a portal seat naming another tenant's brokerage gets 42501; the other tenant's admin gets 42501.

**Rollback** (file header, exact): restores m619's three-arm text.

**Not changed here — owner question.** `client_portal_activity_insert`, the review's other half of P2-1, is written by `requestShowing` (`app/actions/showings.ts`) on the SESSION client after the contact gate with intent "write", which admits the office admin m1582 widened. Whether an office admin may log a showing request for a client of its office is the owner's call (owner ruling matrix, SQ-RS review P2-1).

**Code waiting on this packet:** none.

**Owner one-liner.** Once this runs, nobody signed in can add an offer request by talking to the database directly; the buyer portal's own button still works.

## Packet — m1587: an office admin reaches a contact or listing through its agent's current office (round QZ, lane SQ-R2, SQ-RS review P2-2)

File: `supabase/migrations/m1587-an-office-admin-reaches-a-contact-or-listing-through-its-agents-current-office.sql`. It runs AFTER m1582 (applied; Step 0 checks its live text).

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1), ledger `20261216195302` (owner ruling matrix register row 67; round QZ evidence 14-m1586-m1589-applied.md). Before that it was proven inside one rolled-back transaction with two demo offices in tenant b0…01 (round QZ sqr2/raise-results.txt: 24 PASS / 0 FAIL). Step 0 and the body ran in one transaction; the BEFORE read equalled the packet's live read, the AFTER read equalled its expected texts, and the rolled-back two-tenant probe against the live rule read 19 PASS / 0 FAIL, two offices, two tenants.

**Who runs it:** as m1586.

**Why** (file header, "THE FINDING"). m1582's office predicate `broker_office_reaches_contact()` places a record by its STAMP first. The server gate (`lib/auth/contact-access.ts`, the owner's Z11 office-transfer ruling) judges an ASSIGNED record by the office its agent works out of NOW; the stamp decides only an unassigned record. After an agent moves offices the database kept the OLD office's admin on that agent's clients and shut the NEW office's admin out — the reverse of the server. Two answers to one question (CLAUDE.md §6).

**The change** (file header, "THE RULE IS THE CODE'S"): the function reads the agent's current office and team first and falls back to the stamp, with scope offices and scope teams as `resolveHierarchyScope` counts them. The seat set, every tenant pin, the signature, SECURITY DEFINER and `search_path` are kept word for word. The code half — ONE kernel function, `resolveAssignedRecordOffice` in `lib/kernel/resolve-user-office.ts`, asked by the contact gate and the listing private-terms door — ships in the same commit.

**BEFORE readback** (file header, LR-R2-9): `broker_office_reaches_contact` md5 `aeb8e280…`; `listing_private_terms_reachable` md5 `2ee42755…`; the three contacts policies `a9a8abe8…`; `broker_read_brokerage_listings` `b2127aaa…`; the m1472 column privileges still revoked.

**AFTER readback:**
- **Positive:** the new office's broker reads and updates the moved agent's contact and reaches its listing's private terms; an admin pinned to the new office reads the listing row; an unassigned contact is still placed by its stamp; a single-office tenant answers tenant-wide as before (every live tenant today — LR-R2-10).
- **Negative:** the old office's admin reaches neither the contact nor the listing; an admin still reads no private term of a listing that is not its own.

**Rollback** (file header, exact): restores m1582's body of `broker_office_reaches_contact` byte for byte (the AFTER read showed `listing_private_terms_reachable` unchanged, `2ee42755…`).

**Not closed here, reported:** the code's owner-of-record tenant arm has no SQL twin (the database is narrower there, failing closed; owner ruling matrix, SQ-R2 review B-1); grant placement (`placeInGrant`, kind "contact") still places by the stamp first — placement, not reach.

**Owner one-liner.** Once this runs, when an agent changes offices their clients move with them for the office admins too, exactly as the app already shows it.

## Packet — m1588: a vendor seat reads only the contact assignments of its own tenant (round QZ, lane SQ-R2, SQ-RS review P2-4 (a))

File: `supabase/migrations/m1588-a-vendor-seat-reads-only-the-contact-assignments-of-its-own-tenant.sql`. Independent of every other packet.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1), ledger `20261216195307` (owner ruling matrix register row 68; round QZ evidence 14-m1586-m1589-applied.md). Before that it was proven inside one rolled-back transaction (round QZ sqr2/raise-results.txt: 15 PASS / 0 FAIL). Step 0 and the body ran in one transaction; the BEFORE read equalled the packet's live read, the AFTER read equalled its expected texts, and the rolled-back two-tenant probe against the live rule read 13 PASS / 0 FAIL.

**Who runs it:** as m1586.

**Why.** `vca_vendor_read_own` is "the vendor ids of the caller's role grants" with no tenant predicate — the shape m1583 removed from vendor bookings. A shared platform vendor (`vendors.brokerage_id` NULL) can carry seats in two tenants, and each then reads the other tenant's assignment rows: which client, which deal, the scope, notes and who assigned it.

**The change:** the predicate m1583 gave `vendor_bookings_vendor_read_own`, word for word — the row is in the seat's own tenant AND is for one of the seat's vendors (`is_current_user_vendor`). Staff policies, grants, table, columns and CHECKs are untouched.

**Code, same commit:** the server half closed alongside. `listVendorAssignedContactsAction` (`app/actions/vendor-contact-access.ts`) reads the seat's tenant by the session's user id and lists door-1 assignments of that tenant only, and opens door 2 only when the vendor row is anchored to the seat's tenant; the per-contact gate (`lib/vendor/assignment-access.ts`, `vendorContactAccessVerdict`) refuses any contact outside the seat's tenant and reads assignments of that tenant only. Proven by `test:wave159-a1` T66 (a tenant-B seat on the same vendor row is refused tenant A's assigned contact and, after a paid grant, A's other contact; tenant A's seat opens both) and `test:vendor-service-area` A7b–A7d.

**BEFORE readback:** md5(qual) of `vca_vendor_read_own` = `6d064c83…`; `is_current_user_vendor` `5830c22f…`; `current_user_brokerage_id` `ca32e0e6…`; 0 assignment rows.

**AFTER readback:**
- **Positive:** md5(qual) = `ba80dc7c…` (m1583's text); a vendor seat reads its own tenant's assignment; that tenant's staff still read it.
- **Negative:** a vendor seat of the other tenant, on the same shared vendor, reads 0 of it; a seat with no link reads 0.

**Rollback** (file header, exact): restores the tenant-less subquery.

**Blind spot:** live data holds 0 assignment rows and 0 vendor role grants, so neither door is exercised by a live row; the proof and the guards use fixtures.

**Owner one-liner.** Once this runs, a vendor working for two brokerages sees each brokerage's client list only from that brokerage's account.

## Packet — m1589: a video project stays in the tenant of the seat that writes it (round QZ, lane SQ-R2, SQ-RS review P2-4 (b))

File: `supabase/migrations/m1589-a-video-project-stays-in-the-tenant-of-the-seat-that-writes-it.sql`. Independent of every other packet; no column, CHECK or trigger of the table is touched.

**Status: APPLIED 2026-12-16** by the integrator under the owner's §10 authorization of 2026-12-15, after the independent review (round QZ sqr2/REVIEW-independent.md: APPLY, no P1), ledger `20261216195323` (owner ruling matrix register row 69; round QZ evidence 14-m1586-m1589-applied.md). Before that it was proven inside one rolled-back transaction (round QZ sqr2/raise-results.txt: 24 PASS / 0 FAIL, then 25 PASS / 0 FAIL once the review's D-3 lock and re-check were added to the body). Step 0 and the body ran in one transaction; the BEFORE read equalled the packet's live read, the AFTER read equalled its expected texts, and the rolled-back two-tenant probe against the live rule read 22 PASS / 0 FAIL.

**Who runs it:** as m1586.

**Why.** All four row policies of `ai_video_projects` carry the null-tenant arm m1581 removed from newsletters, in USING and in WITH CHECK, and `brokerage_id` is nullable. A seat may move its own video to no tenant, or add one that way, and every seat of every tenant then reads, rewrites and deletes it. The comment-stripped census (316 sites in 140 files) finds no code that reads or writes a tenant-less video; its positive control finds the 12 known tenant-less reads of `content_topic_bank`.

**The change:** the null arm is dropped from all four policies — m1581's text, word for word; the insert check keeps its staff-seat gate. The body first holds the table against writes and re-runs the no-tenant-row test under that hold (the review's D-3), so a row added after Step 0 cannot vanish.

**BEFORE readback:** select, update and delete `7d8b833e…`; insert `d01c7751…`; 0 rows, 0 with no tenant (Step 0 refuses while any exists).

**AFTER readback:**
- **Positive:** the four policies read m1581's texts (`5ce777b4…`, insert `a7405170…`); a staff seat reads, inserts, updates and deletes its own tenant's video.
- **Negative:** moving its own video to no tenant, or inserting one with none, is refused (42501); the other tenant reads, updates and deletes 0 of them and 0 of a tenant-less row the server wrote.

**Rollback** (file header, exact): restores the four LR-R2-7 texts.

**Not changed here — owner question.** `ai_video_projects_tenant_update` and `_delete` are tenant-wide (any staff seat of a tenant may edit or delete another agent's video row) and `agent_id` is writable by the session. The code no longer trusts `agent_id`: a release counts only by its own pin to the video, and the D-ID render door renders a seat onto its own video only (the SQ-R2 review's C-1, closed in code). Who may edit or delete a video is the owner's call (owner ruling matrix, SQ-R2 review D-1).

**Owner one-liner.** Once this runs, every video belongs to one brokerage and no other brokerage can see or change it.

## Packet — m1590: a scanned card can say it became a partner (Dec 22, lane SP)

File: `supabase/migrations/m1590-a-scanned-card-can-say-it-became-a-partner.sql`. Independent of every other packet.

**Status: OWNER SQL PACKET — NOT APPLIED — held deliberately.** The code works against the live CHECK without it: it writes `routed_entity_type` 'none' and names the partner inside the `extracted_data` jsonb (`routed_to` 'referral_partner', `referral_partner_id`), and `getRecentScans` reads that back as the 'partner' entity. Applying it changes nothing until a follow-up code change writes the typed column.

**Who runs it:** the owner in the Supabase SQL editor of project hrvaqgvukzxfskkcrwbt as postgres, or the integrator through the Supabase MCP under the owner's authorization. One transaction.

**Why.** The owner ruled that a scanned card files a PARTNER unless the person is already a contact ("There are many partners including when a busienss card is scanned"). `business_card_scans.routed_entity_type`'s live CHECK admits only contact / vendor / recruit / none, so the typed column says "nothing" about a card that became a partner, and the partner link lives in jsonb with no foreign key.

**BEFORE readback** (2026-12-22): the CHECK reads exactly `routed_entity_type IS NULL OR routed_entity_type = ANY (contact, vendor, recruit, none)` (Step 0 refuses any other text); `business_card_scans` has no `referral_partner_id` column; `referral_partners` holds 0 rows, so the backfill touches 0 rows today.

**The change:** adds 'partner' to the CHECK (every value kept); adds a nullable `referral_partner_id` FK to `referral_partners(id)` ON DELETE SET NULL with a partial index; backfills it from the jsonb for rows already routed that way, same tenant only. No RLS, grant or other column changes.

**AFTER readback (expected; to be run at apply):**
- **Positive:** the CHECK admits 'partner' and still admits contact / vendor / recruit / none / null; the column and index exist; every row routed to a partner in the same tenant carries the typed link.
- **Negative:** a value outside the six is still refused (23514); a backfill never links a partner of another tenant (0 cross-tenant links); a `referral_partner_id` naming no partner is refused (23503).

**Rollback** (one transaction, only while no row reads 'partner'): `drop index if exists business_card_scans_referral_partner_id_idx; alter table public.business_card_scans drop column referral_partner_id;` then drop and re-add `business_card_scans_routed_entity_type_check` with the four original values.

**Owner one-liner.** Once this runs, the scan history says in its own column that a card became a partner, and links to that partner.

## Packet — m1591: sphere of influence is its own partner kind, and a sphere partner never carries money (Dec 22)

File: `supabase/migrations/m1591-sphere-is-its-own-partner-kind.sql`. Independent of every other packet.

**Status: APPLIED 2026-12-22** by the integrator under the owner's ruling "Add sphere type", ledger `20261222224615` `m1591_sphere_is_its_own_partner_kind` (register row 70; round QZ evidence 15-m1591-m1595-applied.md). The vocabulary cache was regenerated in the same commit.

**Who runs it:** the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as postgres. One transaction.

**Why.** 'informal' meant both "a sphere friend" and "a professional with no standing arrangement" (CLAUDE.md §6). The kind of partner is partner_type's job. A referral fee goes only to a licensee under a written agreement (state license law; RESPA §8 for settlement-service business), so a friend or family member never carries one.

**BEFORE readback** (2026-12-22): `referral_partners_partner_type_check` admits nine values (attorney, contractor, home_inspector, insurance_agent, mortgage_broker, other, property_manager, real_estate_agent, title_company) — Step 0 pins that definition; no money constraint exists; 0 partner rows.

**The change:** partner_type's CHECK gains 'sphere'; a new CHECK `referral_partners_sphere_carries_no_money` refuses a 'paid' agreement, a commission split or a flat fee on a sphere row.

**AFTER readback** (live, 2026-12-22; probes rolled back):
- **Positive:** both constraints present; a sphere partner with no money is accepted; a licensed agent on a 'paid' agreement is still accepted.
- **Negative:** a sphere partner on a 'paid' agreement, with a flat fee, or with a split is refused (23514); 0 partner rows remain after the probes.

**Rollback** (one transaction, only while no row reads 'sphere'): `alter table public.referral_partners drop constraint referral_partners_sphere_carries_no_money;` then drop and re-add `referral_partners_partner_type_check` with the nine values above.

**Owner one-liner.** A friend, neighbor or family member is filed as sphere of influence, and the system can never record a referral fee for them.

## Packet — m1595: a vendor's rating and reviews are written only by the server (Dec 22–23, integrator)

File: `supabase/migrations/m1595-a-vendor-rating-is-written-only-by-the-server.sql`. Independent of every other packet; its code half (rateVendorBooking on the service client behind the staff-seat floor; both rollup writers never move another brokerage's row; one rating per rater per booking) is in the same tree.

**Status: APPLIED 2026-12-23** by the integrator, ledger `20261223022050` `m1595_a_vendor_rating_is_written_only_by_the_server` (register row 71; round QZ evidence 15-m1591-m1595-applied.md), after the independent review (APPLY AFTER FIXES, no P1; every fix made before apply).

**Who runs it:** the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as postgres. One transaction.

**Why.** `vendor_ratings` and `vendor_reviews` each had one ALL policy on `current_user_brokerage_id()`, and anon and authenticated held write grants. Vendor seats and client seats carry their brokerage (4 + 4 live). Since round QZ's lane VR, `vendor_ratings.review_avg` is the one star a vendor shows and the floor auto-booking selects on, and rating governance benches vendors off the same rows.

**BEFORE readback** (2026-12-22/23): one policy per table, `vr_brokerage` / `vrev_brokerage`, ALL to {public}, `brokerage_id = current_user_brokerage_id()` in USING and WITH CHECK; RLS on; anon and authenticated hold SELECT, INSERT, UPDATE, DELETE, REFERENCES, TRIGGER on both; 0 rows in each. A rolled-back probe as a vendor seat inserted an approved 5-star review of its own vendor and a rollup row (both accepted) — the defect.

**The change:** each ALL policy becomes a SELECT-only policy to authenticated with the same predicate; INSERT / UPDATE / DELETE / TRUNCATE / TRIGGER / REFERENCES are revoked from anon and authenticated. The server (service role) is the only writer; every seat keeps exactly the reads it had.

**AFTER readback** (live, 2026-12-23; probes rolled back, 0 probe rows remain):
- **Positive:** `vr_brokerage_read` and `vrev_brokerage_read` are SELECT to {authenticated}; a service-role write lands; the vendor seat still reads its brokerage's 1 review and 1 rollup row.
- **Negative:** the vendor seat's review insert, review delete and rollup update are refused (42501); anon and authenticated hold SELECT only on both tables; a seat of no brokerage reads 0 reviews.

**Rollback** (exact, one transaction): drop `vr_brokerage_read` and `vrev_brokerage_read`; recreate `vr_brokerage` and `vrev_brokerage` FOR ALL TO public USING and WITH CHECK `brokerage_id = public.current_user_brokerage_id()`; grant insert, update, delete, references, trigger on both tables to anon, authenticated.

**Owner one-liner.** Once this runs, no vendor, client or agent can change a star rating or a review from a browser; only the platform writes them, after its checks.

**Not closed here — owner item (independent review P2).** The live policy `vendor_bookings_vendor_update_own` lets a vendor seat set `agent_rating` / `client_rating` on its own bookings from a browser; the next server recompute copies those into `avg_agent_rating` and `five_star_count`, which procurement and rating governance read. `review_avg` (the star shown and the auto-book floor) is computed from `vendor_reviews` only and is not reached. A follow-up packet would limit that policy's writable columns.

## Packet — m1596: no AI seat may approve a support grant (Dec 23, lane AU — gate N25)

File: `supabase/migrations/m1596-no-ai-seat-may-approve-a-support-grant.sql`. Independent of every other packet (after m1401, applied 2026-12-16). It creates no table, column, policy or trigger, so nothing in code waits on it: the code half (`lib/kernel/approval-authority.ts` `machineDeciderRefusal`, asked by every tenant approval, signature and decision door; `requirePlatformCapability("impersonate")` already refuses `ai_isa_system` at the support-grant doors) is in the same tree.

**Status: APPLIED 2026-12-29** by the integrator on the owner's instruction of 2026-12-29 ("Apply m1596") — ledger `20261229120349 m1596_no_ai_seat_may_approve_a_support_grant`. Before applying: the live BEFORE state read back exactly as Step 0 pins (md5 `853f76c0c48ee235ea968784927c2aee`, SECURITY DEFINER, `search_path=public, pg_temp`, both m1401 triggers enabled and unchanged, 0 support-grant rows, 0 support sessions, 2 `ai_isa_system` seats, 1 human staff). AFTER readback: md5 `7f29454376d2b6047c59a643261eba7c`, the body contains "An AI seat never approves", both triggers enabled. One rolled-back probe block on the applied rule: human approve ACCEPTED; AI approve, break-glass and review REFUSED with the AI-seat message; a human named as a tenant's AI ISA REFUSED; the machine's `support_grant.write_refused` ACCEPTED; a NULL author, a self-approval and an UPDATE REFUSED; afterwards 0 support-grant rows, 0 sessions, no tenant names a human as its AI ISA. Written by lane AU.

**Who runs it:** the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as postgres. One transaction.

**Why.** Architectural law 4: an AI seat is a machine actor — it executes and never authorises. `public.support_grant_row_is_honest()` (m1401) admits the author of a support-grant approval, break-glass or review with `u.platform_role IS NOT NULL`. `ai_isa_system` is a platform role, so both live AI ISA seats (user_type `system`, platform_role `ai_isa_system`, each named by a tenant's `brokerages.ai_isa_system_user_id`) pass it. It is the only public function whose staff test is "any platform role"; `is_platform_staff()`, `is_platform_admin()` and `can_read_tenant_financials()` name human roles. Live today: 0 support-grant rows and 0 support sessions, so the defect has never been used.

**BEFORE readback** (live, read-only, 2026-12-23): the md5 of `pg_get_functiondef` is `853f76c0c48ee235ea968784927c2aee`; SECURITY DEFINER; `search_path=public, pg_temp`. `support_grant_rows_are_append_only` (md5 `bdcc6b15…`) and `support_grant_rows_are_honest_history` (md5 `63e1101a…`) are both enabled. Users with a platform role: 1 human (`superadmin`) and 2 `ai_isa_system`, both named by a tenant. Step 0 refuses unless all of this still holds. In the rolled-back probe against the live function, a `support_grant.approve` and a `support_grant.break_glass` written as an AI ISA seat were both **ACCEPTED**. That is the defect.

**The change:** one function body. (1) New: an author whose `platform_role = 'ai_isa_system'`, OR whose `user_type = 'system'`, OR who is named by any tenant's `ai_isa_system_user_id`, is refused: "An AI seat never approves: …". (2) Changed: the staff test names the human roles (`superadmin`, `admin`, `marketing`, `support`, the same as `PLATFORM_STAFF_ROLES` and `is_platform_staff()`). A non-human role added later is therefore refused by default. Unchanged: the history rule, the session check, the self-approval and break-glass author rules, every other audit row, both triggers.

**AFTER readback.** Proved in one rolled-back live DO block (2026-12-23). It created two test sessions, ran the BEFORE probes, ran this packet's body, ran the AFTER probes, ran the ROLLBACK text, re-probed, and ended in `RAISE EXCEPTION 'rollback probe: …'`. Afterwards the function md5 was `853f76c0…`, there were 0 support-grant rows and 0 sessions, and the brokerage's AI ISA id was unchanged:
- **Positive:** a human platform staff member's `support_grant.approve` of another person's session is ACCEPTED. `support_grant.write_refused` written as the AI ISA seat is still ACCEPTED (other audit rows pass). The new body's md5 is `7f29454376d2b6047c59a643261eba7c`.
- **Negative:** the AI ISA seat's `support_grant.approve`, `support_grant.break_glass` (on its own session) and `support_grant.break_glass_review` are each refused with "An AI seat never approves". A human staff member is refused the same way while a tenant names them as its AI ISA, which proves the named-machine branch alone. The m1401 refusals still hold: a NULL author is "named platform staff member", and an UPDATE of a support-grant row is "never changed".

**Rollback** (exact, one transaction): `CREATE OR REPLACE FUNCTION public.support_grant_row_is_honest()` with m1401's body byte for byte. The text is in the packet's ROLLBACK block; `test:wave159-au` holds it equal to the m1401 file's body. In the probe, the ROLLBACK text restored md5 `853f76c0c48ee235ea968784927c2aee`, and the machine's approval was ACCEPTED again: the defect came back, which proves the inverse.

**Owner one-liner.** Once this runs, the database itself refuses a support-session approval, break-glass or review that names the AI ISA (or any machine seat) as its author, whatever path wrote it.

**Not closed here.** This is the only database function found that judges an approval by platform role. The tenant decision doors are application code, and lane AU closed them in code (`machineDeciderRefusal`).

## Packet — m1597: a photo presenter's on-camera consent can be withdrawn (Dec 23, lane MD2c — owner ruling 2026-12-23)

File: `supabase/migrations/m1597-photo-presenter-consent-can-be-withdrawn.sql`. Independent of every other packet. Additive and idempotent: two nullable columns, one shape CHECK, one partial unique index replaced. No data is rewritten.

**Status: APPLIED 2026-12-23** by the integrator on the owner's ruling of 2026-12-23 — ledger `20261223180125 m1597_photo_presenter_consent_can_be_withdrawn`. Before applying: the live BEFORE state matched this section, and the body ran twice inside one rolled-back transaction (14 columns; a second live verified consent refused 23505; the withdrawal stamp 1 row, then 0; a new consent after a withdrawal accepted; a half-stamped withdrawal refused 23514; afterwards 12 columns, 0 rows, the original indexes). AFTER readback: 14 columns, the shape CHECK and the users FK present, `agent_did_consents_one_live_verified` present and `agent_did_consents_one_verified` absent, 0 rows.

**Who runs it:** the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as postgres. One transaction.

**Why.** Owner ruling 2026-12-23: "an agent can withdraw their own photo-presenter on-camera consent". `public.agent_did_consents` holds the consent an agent records on camera before a photo or video of them may drive a talking avatar (`lib/did/avatar-consent-gate.ts`). Its status CHECK holds `pending` / `verified` / `failed` only, so it could not record a withdrawal (lane MD2b reported it as an owner item).

**The vocabulary (CLAUDE.md §6).** A withdrawal is already spelled on `agent_voice_consents` as `revoked_at timestamptz` and `revoked_by_user_id uuid → users(id)`, held together by `agent_voice_consents_revocation_shape`. This packet mirrors all three by name. No status value is added, so `scripts/check-vocabularies.ts` does not move (the shape CHECK holds no value list).

**The index.** `agent_did_consents_one_verified` is UNIQUE (agent_id) WHERE status = 'verified'. A withdrawn consent keeps status 'verified', so with that index an agent who withdrew could never record a new one (the verify route's UPDATE would be refused, 23505). It is replaced by the same index over consents still standing (`… AND revoked_at IS NULL`): still at most one live consent per agent. The new index is created before the old one is dropped.

**The change:** (1) `ALTER TABLE public.agent_did_consents ADD COLUMN IF NOT EXISTS revoked_at timestamptz` and `… revoked_by_user_id uuid REFERENCES public.users(id)`, each with a comment naming `agent_voice_consents` as the vocabulary; (2) the shape CHECK `agent_did_consents_revocation_shape ((revoked_at IS NULL) = (revoked_by_user_id IS NULL))`, added only when absent; (3) `agent_did_consents_one_live_verified` UNIQUE (agent_id) WHERE status = 'verified' AND revoked_at IS NULL is created, then `agent_did_consents_one_verified` is dropped.

**BEFORE readback** (live, read-only, 2026-12-23): 12 columns (id, agent_id, brokerage_id nullable, did_consent_id, consent_text, language, status, failure_reason, source_url, verified_at, created_at, updated_at); 0 rows; indexes `agent_did_consents_pkey`, `agent_did_consents_did_id_key`, `agent_did_consents_one_verified`, `agent_did_consents_agent`; FKs to agents (CASCADE) and brokerages (RESTRICT); status CHECK; one SELECT policy `agent_did_consents_tenant_read`.

**AFTER readback.** Proved in one rolled-back live DO block (2026-12-23, lane MD2c). It ran the packet body TWICE (idempotent), then the probes, and ended in `RAISE EXCEPTION 'rollback probe: …'`: `cols=14 fks=3 idx=agent_did_consents_agent,agent_did_consents_did_id_key,agent_did_consents_one_live_verified,agent_did_consents_pkey pos-withdraw=1 cas-second=0 pos-new-after-withdraw=ok neg-second-live=23505 neg-shape=23514`. Read afterwards: 12 columns, 0 rows, the original four indexes.
- **Positive:** a verified row is stamped `revoked_at` + `revoked_by_user_id` (1 row); the same compare-and-set a second time changes 0; a new verified consent for the same agent is then accepted.
- **Negative:** a second LIVE verified consent for one agent is refused (23505); `revoked_at` without `revoked_by_user_id` is refused (23514).

**Rollback** (exact, one transaction; the text is in the file header). PRECONDITION: no row has `revoked_at` set, otherwise rolling back would turn a withdrawn consent back into a live one.

**Code waiting on this packet:** none now. m1597 was applied live on 2026-12-23 (ledger 20261223180125) and the schema caches were regenerated from live (input proven equal to live by digest), so `agent_did_consents.revoked_at` and `revoked_by_user_id` are in `scripts/schema-snapshot.ts`. The 3 register rows that waited here (`readOnCameraConsent`, `withdrawMyOnCameraConsent`) were retired as `scripts/wave159-b-guard.ts` §B requires of an applied packet; the guard they named (`test:wave159-md2`) still drives the same code with the columns simulated absent (42703 / PGRST204 → "could not be read" / "isn't available yet").

**Before it ran** (true until 2026-12-23). Every on-camera consent read names `revoked_at`, so it is refused and read as "could not be read": the D-ID mint, the Simli face and the avatar gate refuse (fail closed), and the render door holds a photo video and retries. Live holds 0 consent rows today, so nothing visible changes. It was applied together with the merge of the code that reads it.

**Owner one-liner.** Once this runs, an agent can withdraw the on-camera consent behind their photo presenter in Twin Studio, and can later record a new one.

## Packet — m1598: a deal-health intervention is changed only by its deal's agent or a tenant admin (Dec 25, round QZ lane SQ-PI — owner register EN-14)

File: `supabase/migrations/m1598-a-deal-health-intervention-is-changed-only-by-its-deals-agent-or-a-tenant-admin.sql`. Apply ONLY after its code half (branch `w159qz-sqpi`: `app/actions/deal-health-actions.ts` resolveInterventionAction, `app/dashboard/transactions/[id]/health/page.tsx` and `app/dashboard/coaching/coaching-dashboard-client.tsx`) is merged AND every deployment pointed at hrvaqgvukzxfskkcrwbt runs it — a build still on the old code answers a coordinator's "Mark resolved" with success while the narrowed UPDATE matches 0 rows. Independent of every other packet. It creates no table, column, function or trigger.

**Status: NOT APPLIED.** Written by lane SQ-PI; only the integrator or the owner applies it.

**Who runs it:** the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as postgres. One transaction; Step 0 refuses on drift.

**Why.** EN-14: `public.proactive_interventions` carried one policy, `brok_proactive_interventions`, FOR ALL to {public} on `brokerage_id = current_user_brokerage_id()`, and anon + authenticated held INSERT / UPDATE / DELETE — so any signed-in member of a brokerage (another agent, a vendor or client seat) could resolve, rewrite, delete or forge any deal's intervention. The row names no agent; it reaches its agent through `transaction_id` → `transactions.agent_id` / `buyer_agent_id` / `seller_agent_id` → `agents.user_id`.

**BEFORE readback** (live, read-only, 2026-12-25): 11 columns (md5 `e9a7414f82652a4cf11ce74e92c561b8`); RLS on, not forced; no trigger; one policy, qual = with_check md5 `5ce777b496caa9d8033cb27bf5f043ab`; ACL `{postgres=arwdDxtm/postgres,anon=arwdxtm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}`; 0 rows. Helpers: `is_brokerage_admin()` `521166fc…`, `current_user_brokerage_id()` `ca32e0e6…`, `document_deal_in_tenant(uuid,uuid)` `f9cdf6b0…`.

**The change:** drop `brok_proactive_interventions`; `proactive_interventions_tenant_read` (SELECT to authenticated, the same predicate); `proactive_interventions_deal_agent_or_admin_update` and `…_delete` (to authenticated: same brokerage AND (`is_brokerage_admin()` OR an agent on the deal through `agents.user_id = auth.uid()`); UPDATE's WITH CHECK also requires `document_deal_in_tenant(transaction_id, brokerage_id)` and `resolved_by IS NULL OR = auth.uid()`); revoke INSERT, TRUNCATE, REFERENCES, TRIGGER from anon and authenticated, and UPDATE, DELETE from anon.

**AFTER readback.** Proved in one rolled-back two-tenant live DO block (2026-12-25), pass=48 fail=0. ACL after: `{postgres=arwdDxtm/postgres,anon=rm/postgres,authenticated=rwdm/postgres,service_role=arwdDxtm/postgres}`.
- **Positive:** the deal's agent, the seller-side agent on its deal, two tenant admins, the broker and the compliance officer each resolve 1 row; the other tenant's admin resolves its own row; own-agent and admin deletes 1 row; the service role inserts and updates; another agent and the deal's agent still read the row.
- **Negative:** another agent of the brokerage updates / deletes 0 rows; a team-leading agent whose team the deal's agent is not on, the coordinator, a vendor and a client seat update 0 rows; the vendor deletes 0; cross-tenant updates / deletes 0 rows both ways; a signed-in insert and anon writes are refused 42501 permission denied; a forged `resolved_by` and moving a row to another deal or tenant are refused 42501 by RLS.
- **Not probed (named):** the buyer-side arm, the `team_lead` user_type and the role-grant branch of `is_brokerage_admin()`, a coordinator's / client's / team-leading agent's DELETE, vendor and client reads.
- **The app door** (the code half): `test:wave159-sqpi` drives `resolveInterventionAction` — an assigned coordinator (named on the deal or by an assignment row), the deal's agent on either side and a tenant admin land exactly one stamped row; an unassigned coordinator, another agent, a vendor and a contact are refused with 0 writes and no executed ledger receipt.
- **Positive control:** with the old policy the same peer, coordinator and vendor writes, the signed-in insert, the forged resolver and the move were each ALLOWED (1 row).

**Rollback** (exact, one transaction): drop the three policies; `CREATE POLICY brok_proactive_interventions … FOR ALL TO public USING (…) WITH CHECK (…)`; `GRANT INSERT, REFERENCES, TRIGGER … TO anon, authenticated`; `GRANT UPDATE, DELETE … TO anon`. Proven in the probe to restore the exact policy md5 and ACL.

**Owner one-liner.** Once this runs, only the deal's own agent or a tenant admin can mark a deal-health problem resolved or delete it from the API; everyone else goes through the app's deal-work gate.

**Not closed here.** Reads stay brokerage-wide (vendor and client seats included); the roster arm is brokerage-wide for team_lead and compliance_officer; `detectTransactionIssues` sends no brokerage_id (refused on a session, a tenantless row under a FULL support grant); the deal's agent and the roster can still rewrite a row's other columns or delete it directly through the API (no worse than live — with no session writer left, a follow-up packet can revoke signed-in UPDATE / DELETE).

## Packet — m1599: a vendor states its own availability (Dec 26, round QZ lane YG — owner register OI-P6-3)

File: `supabase/migrations/m1599-a-vendor-states-its-own-availability.sql`. Independent of every other packet; no code reads or writes the column yet, so it may run at any time.

**Status: NOT APPLIED.** Written by lane YG; only the integrator or the owner applies it.

**Who runs it:** the integrator through the Supabase MCP (project hrvaqgvukzxfskkcrwbt), or the owner in the SQL editor as postgres. One transaction; Step 0 refuses on drift.

**Why.** A vendor may set its weekdays, hours and blackout dates from its portal, and no column holds them.

**BEFORE readback:** not taken on the live database (lane YG did not query it; `scripts/schema-snapshot.ts` lists no `vendors.availability`). Before running: `select column_name from information_schema.columns where table_schema='public' and table_name='vendors' and column_name='availability';` must return 0 rows.

**The change:** `public.vendors.availability jsonb` (NULL = not stated) with `vendor_availability_ok()` and the CHECK `vendors_availability_shape`. No trigger; no booking is moved or cancelled.

**AFTER readback.** Run so far only on a local throwaway PostgreSQL 16 with a stand-in `vendors` table. After applying, the query above returns 1 row.
- **Positive:** a row with weekdays [1,5], 09:00 to 17:00 and one blackout date is accepted.
- **Negative:** weekday 8, an end before the start, a non-date blackout and a missing key are refused by `vendors_availability_shape`; a second run is refused by Step 0.

**After it runs:** regenerate the schema cache, then build the portal form (own row, through requireVendorActor) and the staff display.

**Rollback:** drop the constraint, the column and the function (exact statements in the file header).

## Packet — m1600: a listing with a deal under contract is pending (Dec 26, round QZ lane YI — owner ruling 2026-12-26)

File: `supabase/migrations/m1600-a-listing-with-a-deal-under-contract-is-pending.sql`. Independent of every other packet. DATA only — no schema change, no schema cache to regenerate, and no code waits on it.

**Status: APPLIED 2026-12-27** by the integrator under the owner's written authorization of 2026-12-15, on the owner's ruling of 2026-12-26 — ledger `20261227171523 m1600_a_listing_with_a_deal_under_contract_is_pending`. Before applying: an independent review (APPLY WITH THESE CHANGES — the one-UPDATE rollback would have let `trg_sync_listing_status_to_stage` return a listing withdrawn at `MLS_ACTIVE` as `active`; all four edits taken in commit e37012fb5), the BEFORE reads below, and two rolled-back live proofs. AFTER readback: moved 1, pending_now 1, events 1; BEFORE query 1 now 0; outside the rule 0; the evidence table holds 1 row, row security on, no anon / authenticated SELECT.

**Who runs it:** the owner in the SQL editor as postgres, or the integrator through the Supabase MCP once the owner has read BEFORE query 1. One transaction.

**Why.** The owner: "Listing status after a compliance-gate deal should go active-under contract." The offer bridge moves a listing to `UNDER_CONTRACT` / `pending` when its deal is made (`lib/transactions/offer-bridge.ts` moveListingUnderContract). A deal made before that mover existed, or whose move was refused, left its listing `active` beside a deal in escrow. The code words a `pending` listing by its deal's contingencies ("Active Under Contract" / "Pending" / "Under Contract"), so the listing must be `pending` first.

**The change:** exactly the mover's rule and writes, once. A listing (not archived) with a deal in escrow (`under_contract`, `pending`, `clear_to_close`; not deleted) in the SAME tenant, that the mover would not skip (status not `pending` / `sold`, stage not `UNDER_CONTRACT`), gets `lifecycle_stage = 'UNDER_CONTRACT'`, `status = 'pending'`, `updated_at = now()`, and one `lifecycle_events` row (`listing_stage_machine`, `lifecycle.UNDER_CONTRACT`, actor NULL, metadata from_state / to_state / winning_offer_id / transaction_id / `via: m1600_backfill` / from_status). The CONTRACT_SIGNED fan-out is not run — nobody is notified.

**BEFORE readback:** read 2026-12-27 on the live database — query 1: 1 listing (demo listing e0000000-…-0001, `active` / `MLS_ACTIVE`, beside deal f0000000-…-0001 `under_contract`); query 2 (cross-tenant links): 0; query 3 (two deals in escrow): 0; query 4 (stage `UNDER_CONTRACT` with another status): 0. The live listings table carries a BEFORE trigger the local proof did not have, `trg_sync_listing_status_to_stage` (it maps `UNDER_CONTRACT` to `pending`, agreeing with the move); `lifecycle_events.source` defaults to `system`.

**Step 0:** refuses the whole packet, changing nothing, when a column it reads is missing, when the evidence table already exists (a second run), when the count was not typed, or when the live count differs from it. Step 4 refuses unless exactly that many listings moved and each has its event.

**AFTER readback.** Run first on a local throwaway PostgreSQL 16 with stand-in tables, then on 2026-12-27 in two rolled-back live blocks (a staged cross-tenant deal moved nothing and every other listing was unchanged; the two-UPDATE ROLLBACK returned a listing staged withdrawn at `MLS_ACTIVE` to `withdrawn` with its `updated_at`, and left a listing that moved on, its event and its evidence row alone), then read back live after the apply.
- **Positive:** moved = pending_now = events (the local run read `2|2|2`).
- **Negative:** BEFORE query 1 again returns 0; no moved listing's deal is in another tenant or out of escrow (0). A cross-tenant deal, a lost deal, a deleted deal, an archived listing, a sold listing and a listing already at `UNDER_CONTRACT` did not move.

**Rollback:** two UPDATEs, stage first and then status, because `trg_sync_listing_status_to_stage` rewrites status whenever the stage changes; only listings still at `pending` / `UNDER_CONTRACT` are restored, their events deleted and their evidence rows removed; rows that moved on stay in `public.listings_moved_by_m1600` (exact statements in the file header).

## Packet — m1601: a portal message thread is read only by its contact and staff (Dec 28, round QZ integration)

File: `supabase/migrations/m1601-a-portal-message-thread-is-read-only-by-its-contact-and-staff.sql`. Independent of every other packet. POLICY + GRANT only — no column, no row, no schema cache to regenerate, and no code waits on it.

**Status: APPLIED 2026-12-28** by the integrator under the owner's written authorization of 2026-12-15 — ledger `20261228132430 m1601_a_portal_message_thread_is_read_only_by_its_contact_and_staff`. BEFORE read back exactly as Step 0 pins (the four policies, the ACL above, 0 messages, 0 linked contacts); AFTER read back: `client_portal_messages_own_thread_or_staff_read` SELECT, `client_portal_messages_staff_update` UPDATE, `client_portal_messages_staff_delete` DELETE (all `{authenticated}`), `client_portal_messages_tenant_insert` unchanged; ACL `{postgres=arwdDxtm/postgres,anon=rm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}`; row security on, not forced; 0 rows.**

**Who runs it:** the owner in the SQL editor as postgres, or the integrator through the Supabase MCP under the owner's written authorization of 2026-12-15 (as on 2026-12-28). One transaction.

**Why.** `public.client_portal_messages` holds the Messages thread between a client and their agent. Read live 2026-12-28: its SELECT, UPDATE and DELETE policies (`client_portal_messages_tenant_select` / `_update` / `_delete`) checked only `brokerage_id = current_user_brokerage_id()`, so any signed-in client seat of a brokerage could read, rewrite and delete every other client's thread in that brokerage. Latent today: 0 rows and 0 contacts with a portal login. `anon` also held INSERT / UPDATE / DELETE / REFERENCES / TRIGGER (row security refused it, but the grant was open).

**The change:** drop the three brokerage-only policies; READ = same brokerage AND (tenant staff, `is_tenant_staff_seat()`, OR the thread's own contact — a `contacts` row with that id, in the same brokerage, linked to the seat by `contact_user_id`, read under the caller's own row security through `contacts.contact_read_self`); UPDATE and DELETE = same brokerage AND tenant staff (USING and WITH CHECK); the INSERT policy is untouched; `anon` keeps SELECT and MAINTAIN only. It deliberately does not use `public.is_self_contact()`, which ignores its argument: its `id = contact_id` compares `contacts.id` with the column `contacts.contact_id` (LR76 / LR77). That matches nothing today (0 of 4 linked rows has `id = contact_id`; both columns default to independent random uuids), but for a seat whose linked row ever had them equal it would match every thread.

**Code census (2026-12-28, this tree and origin/main):** session readers — the portal buyer home (contact or staff; it reads the contact row on the session client first and leaves when it is not the seat's), the seller communication history, the inbox, communications, the tool-call route and the admin audit events (staff). Service-client readers — portal messages (the Messages page and, from this packet's commit, the seller home's three-message preview), portal lifetime, the lender portal, showing lifecycle, inbound reply executors, the message-needs-response cron, the showings feedback token route, fatigue. Every client send uses the service client; mark-read uses the service client (portal) or a staff session (inbox, gated by `isCrmContactStaff`, which admits only seats `is_tenant_staff_seat()` admits); the contact-merge re-point and the demo reset's delete use the service client. No session UPDATE by a contact and no session DELETE anywhere.

**BEFORE readback (2026-12-28):** 12 columns (md5 `0822650e0afde9ebfc1b7f1e00a65548`); four policies (SELECT / UPDATE / DELETE qual md5 `5ce777b496caa9d8033cb27bf5f043ab`, INSERT `{public}` with_check md5 `6420a49d7226e906e61e0cbb27918178`); ACL `{postgres=arwdDxtm/postgres,anon=arwdxtm/postgres,authenticated=arwdxtm/postgres,service_role=arwdDxtm/postgres}`; no trigger; 0 rows. Step 0 refuses on any drift, including the helpers' bodies and `contacts.contact_read_self`.

**AFTER readback.** Read back live after the apply as in Status above. Before it, proved 2026-12-28 in one rolled-back two-tenant live block, pass=35 fail=0, then read back: 0 messages, 0 probe seats, 0 contacts touched, BEFORE policies and ACL in place.
- **Positive control (BEFORE):** client A1 reads, rewrites and deletes client A2's thread (1 row each).
- **Positive (AFTER):** A1 reads exactly its own thread; tenant A's agent reads both, marks one read, deletes one and sends a reply that returns its row; tenant B's admin and client each read B's one thread.
- **Negative (AFTER):** A1 reads 0 of A2's and of tenant B's; a vendor reads, updates, deletes 0; a client rewrites or deletes 0 of any thread; cross-tenant staff read / update / delete 0; moving a row to another tenant, a client writing into another thread and every anon write are refused (42501); anon reads 0; a client linked to another tenant's contact row reads 0 of that tenant's thread.
- **Unchanged (named):** a client's own session INSERT is refused before and after (the INSERT policy's `is_self_contact()` matches nothing today); the app sends through the service client.

**Rollback:** the file's own ROLLBACK block re-creates the three brokerage-only policies and re-grants anon; the proof ran it and read back the BEFORE policy list and ACL exactly.

**Independent review (2026-12-28, read-only against live):** no blockers. Step 0 passes on live today; no function, view or policy names the table, so the new read cannot recurse; the contact arm binds on `contact_user_id = auth.uid()` and `contacts` row security can only narrow it; the ROLLBACK restores the BEFORE ACL exactly. One should-fix, FIXED in the same commit: the seller home's preview read the thread on the session client, and the app's own contact gate also admits a seat by email match or accepted invite (the layout writes the link in parallel with the page), so under the new rule that preview would have read an empty thread with no error — it now reads through `getPortalMessages`, the Messages page's gated reader. Header corrections taken: `is_self_contact`'s defect described as above, the UPDATE and DELETE census completed, `has_vendor_seat()` pinned in Step 0.

**Left open (owner):** `is_self_contact(contact_id)` still ignores its argument and matches nothing today, so the INSERT policies of `client_portal_messages`, `client_documents`, `notifications`, `portal_access_logs` and the contact arm of `documents_tenant_select` admit no contact seat. Fixing it makes all five behave as written — including letting a client read every `documents` row attached to their contact, a table with no client-visibility column — so it needs its own owner decision and packet. Staff still read every thread of the brokerage (code narrows by work scope); `is_tenant_staff_seat()` counts a `support` seat as staff, a type `users_user_type_check` can store (0 live rows). **Pre-existing, not this packet:** the vendor portal's message insert (`app/actions/vendor-portal.ts`) names neither `contact_id` nor `agent_id`, both NOT NULL, so it always fails 23502 (engineering register).

## Packet — m1605: an acceptance receipt names the signed-in person (Dec 30, wave 160 lane LP2)

File: `supabase/migrations/m1605-an-acceptance-receipt-names-the-signed-in-person.sql`. Independent of every other packet.

**Status: NOT APPLIED.** Written 2026-12-30; nothing was run against any database.

**Who runs it:** the integrator through the Supabase MCP, or the owner in the SQL editor as postgres. One transaction.

**BEFORE readback:** not read by this lane. Before applying, the columns of `platform_tos_acceptances` must not include `actor_user_id` (query in the file header); note the row count.

**The change:** one nullable column `platform_tos_acceptances.actor_user_id uuid REFERENCES public.users(id)` and its partial index. No row is rewritten. After applying, regenerate `scripts/schema-snapshot.ts` and `scripts/schema-fk-map.ts`.

**AFTER readback:**
- **Positive:** the column is last in the column query, its foreign key is in `pg_constraint`, the row count is unchanged, and a signed-in acceptance stores the signer's `users.id`.
- **Negative:** an `actor_user_id` that names no `users` row is refused (23503), and an UPDATE of an existing receipt is still refused (m1408).

**Rollback:** `ALTER TABLE public.platform_tos_acceptances DROP COLUMN actor_user_id;` — the recorded signer ids are lost; the code then writes receipts without the column again.

**Consequence:** a `users` row that a receipt names cannot be removed (receipts are final, m1408); account deletion anonymises it.

**Code waiting on this packet:** none that needs a row. The only write (`app/actions/public/tos-acceptance.ts` appendReceipts) stores the same receipt without the column while it is absent (PGRST204 / 42703), driven by `test:wave160-lp2` check 4c.

## Packet — m1606: phrase patterns for the state fair-housing rows that had none (Dec 30, lane NAT-1 — owner: the OS covers all of the US)

`supabase/migrations/m1606-phrase-patterns-for-the-patternless-state-fair-housing-rows.sql`. WRITTEN, NOT APPLIED. It adds
phrase patterns to 37 `state_protected_classes` rows, so only an exclusionary phrase (never a bare class name) holds a piece.
Tested with its rollback in a local Postgres 16 sandbox only. Until it is applied those rows raise advisories, not holds.

## Packet — m1611: a subscription agreement is signed again under a new legal name (Dec 31, wave 160 lane LEGAL r3b / r4 — owner ruling 2026-12-31)

File: `supabase/migrations/m1611-a-subscription-agreement-is-signed-again-under-a-new-legal-name.sql`. Independent of every other packet.

**Status: NOT APPLIED.** Written 2026-12-31 and rewritten the same day (legal r4); nothing was run against any database.

**Who runs it:** the integrator through the Supabase MCP, or the owner in the SQL editor as postgres.

**BEFORE readback:** not read by this lane. Before applying, `tenant_contract_signatures` must carry `tenant_contract_signatures_once` (unique on brokerage and template, m481) and no index `tenant_contract_signatures_once_after_each`; note the row count and confirm no brokerage holds two signatures of one template (`select brokerage_id, template_id, count(*) from public.tenant_contract_signatures group by 1, 2 having count(*) > 1;` returns no row).

**The change:** drops `tenant_contract_signatures_once`, drops the first draft's `tenant_contract_signatures_once_per_legal_name` if it exists, and creates the unique index `tenant_contract_signatures_once_after_each` on (brokerage, template, `signature ->> 'supersedes_signature_id'`, empty for the first signature). Each new signature names the brokerage's latest signature of the template as the one it follows (`lib/legal/subscription-agreement.ts` buildAcceptanceRow, from the sign door's read). Re-signing is keyed on that chain, never on the name string, so a name changed A → B → A is signed again each time. No row is rewritten, updated or deleted (m959's immutability is unchanged). Nothing a schema cache records changes.

**AFTER readback:**
- **Positive:** a brokerage whose record now names another legal entity signs the same template again, and both signatures are kept; a name changed back is signed a third time.
- **Negative:** a second signature that follows the same earlier signature (a double click, a second tab) is refused (23505), and the door answers with the signature already recorded.

**Rollback:** `drop index if exists public.tenant_contract_signatures_once_after_each;` then `alter table public.tenant_contract_signatures add constraint tenant_contract_signatures_once unique (brokerage_id, template_id);` — this fails while a brokerage holds two signatures of one template; those rows are signed records and are not deleted to make it pass.

**Code waiting on this packet:** none that needs a row. Until it is applied the second signature is refused by m481's constraint; the door (`app/actions/admin/subscription-agreement.ts` signSubscriptionAgreementAction) says the signature was not recorded and the banner keeps asking. It never shows as signed.

## Packet — m1612: the platform company is organized in Florida, with its main office in Santa Rosa County, on its own legal record (Dec 31, wave 160 lane LEGAL r3c / r3e / r4 — owner 2026-12-31)

File: `supabase/migrations/m1612-the-platform-company-is-organized-in-florida.sql`. Independent of every other packet. The owner said "I'll set the live settings row after merge"; this packet is that row, for the integrator or the owner to run. Apply it BEFORE any legal approval is recorded in the product: an approval needs the new fingerprint column (below), and until it exists the approval door refuses.

**Status: NOT APPLIED.** Written 2026-12-31 and rewritten the same day (legal r4); nothing was run against any database.

**Who runs it:** the integrator through the Supabase MCP, or the owner in the SQL editor as postgres.

**BEFORE readback:** not read by this lane. Read `select id, product_brand, legal_record from public.platform_settings order by created_at asc nulls last limit 1;` (before this packet the `legal_record` column does not exist — read `id, product_brand` then) and keep the result: it is the rollback's input. Confirm `platform_contract_templates` has no `platform_values_sha256` column.

**The change:** two columns and one row. (1) adds `platform_settings.legal_record` (jsonb) — the platform company's legal record, written only by a superadmin after a fresh sign-in (`app/actions/superadmin/platform-legal-record.ts`), never by the marketing brand door. (2) adds `platform_contract_templates.platform_values_sha256` (text, null or a lowercase sha256) with the CHECK `platform_contract_templates_platform_values_sha256_format` — the fingerprint of the approved text filled with the record's values; a version binds and can be accepted only while the record still makes it (`lib/legal/subscription-agreement.ts` approvedPlatformValuesRefusal). (3) writes the first settings row's record: `stateOfOrganization` 'Florida', `mainOfficeCounty` 'Santa Rosa' and `federalDistrictCourt` 'United States District Court for the Northern District of Florida' (its district includes Santa Rosa County, 28 U.S.C. § 89(a), read 2026-12-31), and carries over `legalEntityName` from `product_brand.legalName` and `noticeAddress` from `product_brand.postalAddress` where present. (4) removes the brand kit's copies (`product_brand` minus `legalName` and the three forum keys); `postalAddress` stays on the brand as the mailing address printed on email. `entityTypeAndState` and `noticeEmail` are not written — the owner gives them (OI-LG-2).

**AFTER readback:**
- **Positive:** the same query returns `legal_record` holding the three forum values (and the carried-over name and address, where the brand held them) and `product_brand` without those keys; once the owner's approval is recorded in the product, the approved version binds with "Santa Rosa County, Florida" in the courts sentence and the arbitration seat.
- **Negative:** no other settings row changed; a value that is not a lowercase sha256 is refused by the CHECK (inside `begin; … rollback;`, `update public.platform_contract_templates set platform_values_sha256 = 'not-a-hash' where id = (select id from public.platform_contract_templates limit 1);` fails with 23514); an approval recorded before this packet has no fingerprint, so its version binds no one until the owner approves it again (fail closed); with the county or the court removed from the record, the Platform Terms refuse to bind, never printing a blank.

**Rollback:** write back the kept `product_brand` (`update public.platform_settings set product_brand = '<kept json>'::jsonb where id = '<kept id>';`), then `alter table public.platform_contract_templates drop constraint if exists platform_contract_templates_platform_values_sha256_format;`, `alter table public.platform_contract_templates drop column if exists platform_values_sha256;` and `alter table public.platform_settings drop column if exists legal_record;`. Every approval's fingerprint is lost with the column; no version binds until the packet is applied again and the owner approves again.

Until it is applied the record reads as not on file and no approval records a fingerprint, so every text that names a platform field binds no one and no approval can be recorded (fail closed). Each use below is driven with its column absent by `test:wave159-l` R4, and the refusal is relayed in words.

**Code waiting on this packet:**

| file | exported function | read or write | packet-only schema | guard key | assertion id |
|---|---|---|---|---|---|
| `lib/platform/platform-legal-record.ts` | loadPlatformLegalRecord | read | platform_settings.legal_record | test:wave159-l | R4-m1612-absent-legal_record-read |
| `app/actions/superadmin/platform-legal-record.ts` | setPlatformLegalRecordAction | write | platform_settings.legal_record | test:wave159-l | R4-m1612-absent-legal_record-write |
| `lib/legal/subscription-agreement.ts` | readApprovedPlatformFingerprint | read | platform_contract_templates.platform_values_sha256 | test:wave159-l | R4-m1612-absent-platform_values_sha256-read |
| `lib/legal/subscription-agreement.ts` | approveSubscriptionTemplate | write | platform_contract_templates.platform_values_sha256 | test:wave159-l | R4-m1612-absent-platform_values_sha256-write |

## Packet — m1613: a refund is booked once (Dec 31, wave 160 lane LEGAL r3e — owner 2026-12-31)

File: `supabase/migrations/m1613-a-refund-is-booked-once.sql`. Independent of every other packet. Apply it BEFORE the billing webhook endpoint is subscribed to the refund events (register OI-LG-1).

**Status: NOT APPLIED.** Written 2026-12-31; nothing was run against any database.

**Who runs it:** the integrator through the Supabase MCP, or the owner in the SQL editor as postgres. One transaction.

**BEFORE readback:** not read by this lane. `public.billing_refunds` must not exist and `billing_invoices` must have no `refunded_cents` column; note the `billing_invoices` row count.

**The change:** the table `public.billing_refunds` (one row per Stripe refund, keyed `stripe_key` = the refund id; one per credit note's balance credit or credit outside Stripe), with CHECKs on `kind`, `status` and `source`, an index on (brokerage, invoice), and RLS on with no policy (service client only); and the column `billing_invoices.refunded_cents integer not null default 0`. After applying, regenerate `scripts/schema-snapshot.ts`, `scripts/live-tables.ts`, `scripts/schema-fk-map.ts` and `scripts/check-vocabularies.ts`, remove the rows below, and give the table its owner in `lib/kernel/manager-registry.ts` TABLE_MANAGER (`billing_refunds: "finance_manager"`, beside `billing_invoices`): `test:manager-ownership` requires an owner for every table in the regenerated snapshot, and code may not name the table before the packet runs.

**AFTER readback:**
- **Positive:** a staff refund from the console books one row (`source` 'staff_button'); the webhook's later `refund.created` for the same refund changes that row and adds none; the invoice's `refunded_cents` equals the succeeded rows.
- **Negative:** a second row with the same `stripe_key` is refused (23505); a `kind`, `status` or `source` outside its list is refused (23514); a signed-in tenant session reads no row of `billing_refunds` (RLS, no policy).

**Rollback:** `alter table public.billing_invoices drop column if exists refunded_cents; drop table if exists public.billing_refunds;` — the booked refunds are lost from the OS (Stripe keeps its own record); the code then refuses the booking in words again.

**Code waiting on this packet:**

| file | exported function | read or write | packet-only schema | guard key | assertion id |
|---|---|---|---|---|---|
| `lib/billing/stripe-subscription-ops.ts` | recordStripeRefund | write | billing_refunds | test:wave160-lp2 | 10k-m1613-absent-billing_refunds-write |
| `lib/billing/stripe-subscription-ops.ts` | recordStripeRefund | read | billing_refunds | test:wave160-lp2 | 10k-m1613-absent-billing_refunds-read |
| `lib/billing/stripe-subscription-ops.ts` | recordStripeRefund | write | billing_invoices.refunded_cents | test:wave160-lp2 | 10k-m1613-absent-refunded_cents-write |

Until it is applied, a refund made with the console button is still made in Stripe, and its booking is refused in words that name the table; the door returns that as its warning and writes it into the audit row. A refund event from Stripe is refused the same way, the webhook answers 5xx, and Stripe sends it again.
