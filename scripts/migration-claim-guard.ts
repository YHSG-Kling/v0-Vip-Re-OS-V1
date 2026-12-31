#!/usr/bin/env tsx
/**
 * scripts/migration-claim-guard.ts   (npm run test:migration-claim)
 * ─────────────────────────────────────────────────────────────────────────────
 * A MIGRATION FILE MAKES A CLAIM ABOUT ITSELF. THIS CHECKS THE CLAIM.
 *
 * ── THE FINDING THAT MADE THIS EXIST (2026-09-04) ───────────────────────────
 *
 * TWENTY files in supabase/migrations carried a header saying they had NEVER
 * BEEN APPLIED. Every single one had been. Measured against the project's own
 * ledger, `supabase_migrations.schema_migrations`:
 *
 *   m498 m502 m508 m509 m511 m523 m524 m535 m536 m538
 *   m539 m570 m571 m572 m573 m575 m576 m577 m586 m587      → 20 of 20 in the ledger
 *
 * SEVEN MAINTENANCE_DOMAINS entries in lib/kernel/manager-registry.ts repeated
 * those claims in prose ("m575, WRITTEN not applied", "m530 is written and NOT
 * applied", …), and the registry is where a reader goes to find out what is
 * still open. So the repo's own record said twenty defects were outstanding
 * when every one was closed. The cost of that is not cosmetic: the next wave
 * either re-applies an applied migration or designs around a defect that no
 * longer exists, and both are expensive ways to learn the record was stale.
 *
 * NOBODY DID ANYTHING WRONG AT THE TIME. CLAUDE.md §3 says "a migration that
 * exists as a .sql file has not been applied", and a lane writing a migration
 * correctly writes that header. The gap is that nothing ever came back and
 * flipped it, and no check could tell.
 *
 * ── THE ASYMMETRY, STATED FIRST BECAUSE IT IS THE WHOLE DESIGN ──────────────
 *
 * The ledger is EVIDENCE IN ONE DIRECTION ONLY:
 *
 *   PRESENT in the ledger  →  the migration RAN. Certain.
 *   ABSENT from the ledger →  NOTHING follows.
 *
 * Absence proves nothing because the ledger records only what was applied
 * through the migration tool. Measured the same day: m599 and m602, m603, m604
 * and m605 are all applied and NONE of them is in the ledger, because they were
 * executed as direct SQL. A guard that read absence as "not applied" would
 * therefore accuse five correct migrations and would be exactly the shape
 * CLAUDE.md §2 forbids — a check that cannot see what it judges.
 *
 * So this guard only ever fails a file in the direction the evidence supports:
 * a file claiming NOT APPLIED that the ledger positively vouches for. It never
 * fails a file for being absent.
 *
 * ── WHAT IT CHECKS, IN TWO LAYERS ───────────────────────────────────────────
 *
 * OFFLINE (always runs, no credentials):
 *   1. Every migration file states its status in ONE of the two recognised
 *      forms, or states nothing at all — never both at once. A file that says
 *      both "APPLIED LIVE" and "NOT APPLIED" is a record nobody can read.
 *   2. The manager registry does not claim a migration is un-applied while that
 *      migration's own file says it IS applied. Two records in this repo,
 *      disagreeing about the same fact, is catchable without a database.
 *   3. A RATCHET on the count of files claiming NOT APPLIED. That list is real
 *      work-in-flight and it may only SHRINK. A new entry is fine — a lane
 *      wrote a migration — but it must be deliberate, so it lands as a
 *      baseline bump a human writes down.
 *
 * LIVE (only with SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY):
 *   4. No file claiming NOT APPLIED appears in the ledger. This is the check
 *      that would have caught all twenty, and it is the only one that can.
 *
 * A SKIP IS NOT A PASS. When the live layer cannot run, that is printed as a
 * BLIND SPOT beside the result rather than folded into the pass count.
 */

import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { walkTs } from "./runtime-roots"
import { claimOf, type Claim } from "./migration-status"

export { claimOf, type Claim }

const ROOT = process.cwd()
const MIGRATIONS = join(ROOT, "supabase", "migrations")

let pass = 0
let fail = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { pass++; console.log(`  ✓ ${name}`) }
  else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

// claimOf / Claim moved to scripts/migration-status.ts (§1.1, lane 74C,
// 2026-09-18) — the survivor a second script (hidden-wire-census.ts's (d)
// ratchet) can import without executing this file's whole guard suite as a
// side effect. Re-exported above so this file's own behavior is unchanged.

/** `m575-some-slug.sql` → `m575`. Files without an m-prefix are not m-numbered. */
function prefixOf(file: string): string | null {
  const m = file.match(/^(m\d+[a-z]?)-/)
  return m ? m[1] : null
}

console.log("\n══════════════════════════════════════════════════════════")
console.log(" Migration claim guard — does a migration's header tell the truth?")
console.log("══════════════════════════════════════════════════════════")

const files = readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql")).sort()
const claims = new Map<string, Claim>()
for (const f of files) claims.set(f, claimOf(readFileSync(join(MIGRATIONS, f), "utf8")))

const applied = files.filter((f) => claims.get(f) === "applied")
const notApplied = files.filter((f) => claims.get(f) === "not_applied")
const unstated = files.filter((f) => claims.get(f) === "unstated")
const both = files.filter((f) => claims.get(f) === "both")

console.log(`\n[census]`)
console.log(`  ${files.length} migration files · applied ${applied.length} · NOT APPLIED ${notApplied.length} · unstated ${unstated.length} · self-contradictory ${both.length}`)
console.log(`  BLIND SPOT: "unstated" is the overwhelming majority and this guard says NOTHING about those.`)
console.log(`  A file that makes no claim cannot make a false one; requiring a banner on all ${files.length}`)
console.log(`  would be churn, not measurement.`)

// ── 1 · No file contradicts itself ─────────────────────────────────────────
console.log("\n[1 · a file states its status one way, or not at all]")
check(`no migration header claims BOTH applied and not-applied (${both.length})`,
  both.length === 0, both.join(", "))

// ── 2 · Every PROSE claim in the repo agrees with the migration's own file ──
//
// The claim is read comment-stripped from .ts files whose payload is string
// literals; blankStrings is deliberately NOT used, because here the string
// literals ARE the payload.
//
// THE CORPUS IS WIDER THAN THE REGISTRY, AND IT HAD TO BECOME SO (2026-09-05).
// This layer originally read exactly one file — lib/kernel/manager-registry.ts —
// because that was where the twenty stale claims had been found. Scoping a
// finder to the place a defect was last seen is how the next instance survives:
// on 2026-09-05 `scripts/writerless-arrivals-simulator.ts:583` was printing
// "m515 is written and NOT applied" in its published blind-spot block, and m515
// had in fact landed (verified live: idx_comp_risk_flags_open and
// idx_compliance_alerts_open both present in pg_indexes). A GUARD'S OWN OUTPUT
// is exactly where a stale claim does the most damage, because a blind-spot
// note is what the next reader trusts when the number looks clean.
//
// So the corpus is now every .ts under scripts/ and lib/kernel/ — the two places
// this repo keeps its record of what is still open. Migration FILES are excluded
// (layer 1 already adjudicates those, and their headers legitimately discuss
// other migrations' status in prose).
console.log("\n[2 · no prose claim in the repo contradicts a migration's own file]")
const CLAIM_NOT_APPLIED_A = /\b(m\d+[a-z]?)\b[^.]{0,80}?\b(?:is\s+)?(?:WRITTEN|written)[,\s]+(?:and\s+)?(?:NOT|not)\s+(?:APPLIED|applied)/g
const CLAIM_NOT_APPLIED_B = /\b(m\d+[a-z]?)\b[^.]{0,40}?\((?:WRITTEN|written)[,\s]+(?:NOT|not)\s+(?:APPLIED|applied)\)/g

// TOMBSTONE (orphan doctrine §1.1) — the private `walk()` that stood here was
// one of the readdirSync walkers merged onto scripts/runtime-roots.ts:walkTs.
// It skipped ALL dot-directories, broader than walkTs's NEVER_WALK list, but
// neither scripts/ nor lib/kernel/ contains a dot-subdirectory (verified),
// so the wider list narrows nothing here in practice.
function claimCorpus(): string[] {
  return [...walkTs(join(ROOT, "scripts")), ...walkTs(join(ROOT, "lib", "kernel"))]
}

const appliedPrefixes = new Set(applied.map(prefixOf).filter(Boolean) as string[])
// migration -> the files claiming it un-applied
const proseClaims = new Map<string, string[]>()
for (const file of claimCorpus()) {
  // This guard's OWN header quotes both claim shapes as specimens. Reading it
  // would make the guard accuse itself forever — a tombstone is not a call site
  // (§2), and neither is a documented specimen.
  if (file.endsWith("migration-claim-guard.ts")) continue
  const src = stripComments(readFileSync(file, "utf8"))
  const rel = file.slice(ROOT.length + 1)
  for (const re of [CLAIM_NOT_APPLIED_A, CLAIM_NOT_APPLIED_B]) {
    for (const m of src.matchAll(new RegExp(re.source, "g"))) {
      const list = proseClaims.get(m[1]) ?? []
      if (!list.includes(rel)) list.push(rel)
      proseClaims.set(m[1], list)
    }
  }
}
const contradicted = [...proseClaims.keys()].filter((p) => appliedPrefixes.has(p)).sort()
console.log(`  ${claimCorpus().length} file(s) scanned · prose claims ${proseClaims.size} migration(s) un-applied: ${[...proseClaims.keys()].sort().join(", ") || "none"}`)
check(`no prose claim contradicts a migration file that says it IS applied (${contradicted.length})`,
  contradicted.length === 0,
  contradicted.length
    ? contradicted.map((p) => `${p} — the ledger vouches it RAN, but ${(proseClaims.get(p) ?? []).join(" + ")} says not`).join("; ")
    : undefined)

// ── CONTROLS ON THE STATUS RECOGNISER ITSELF ───────────────────────────────
// claimOf decides which side of layer 2 a file lands on, so a gap in it makes
// the whole layer report "no contradiction" for files it simply cannot read.
// That is exactly what happened to m601. Each spelling the tree actually uses
// gets a control, and each is paired with the near-miss it must still refuse.
check("recogniser: the banner form",            claimOf("-- ✅ APPLIED LIVE 2026-01-01 to x") === "applied")
check("recogniser: APPLIED + a date (m601's form, which it used to miss)",
  claimOf("-- APPLIED 2026-09-03 by the integrator (MCP apply_migration)") === "applied")
check("NEGATIVE CONTROL recogniser: NOT APPLIED is never read as applied",
  claimOf("-- WRITTEN, NOT APPLIED — the integrator applies it") === "not_applied")
check("NEGATIVE CONTROL recogniser: 'not applied 2026-09-03' does not slip through the dated form",
  claimOf("-- this is NOT APPLIED 2026-09-03") === "not_applied")
check("NEGATIVE CONTROL recogniser: a header stating nothing stays unstated",
  claimOf("-- m999 adds a column and an index") === "unstated")
check("NEGATIVE CONTROL recogniser: saying both at once is still 'both', not a silent pick",
  claimOf("-- ✅ APPLIED LIVE … and also NOT APPLIED") === "both")

// POSITIVE CONTROL — a finder that matched nothing would pass layer 2 vacuously.
check("POSITIVE CONTROL — the claim-finder recognises the shape it hunts",
  /\b(m\d+[a-z]?)\b[^.]{0,80}?\b(?:is\s+)?(?:WRITTEN|written)[,\s]+(?:and\s+)?(?:NOT|not)\s+(?:APPLIED|applied)/
    .test("m999 is written and NOT applied"))
check("…and the parenthesised spelling too",
  /\b(m\d+[a-z]?)\b[^.]{0,40}?\((?:WRITTEN|written)[,\s]+(?:NOT|not)\s+(?:APPLIED|applied)\)/
    .test("m999 (written, not applied) adds the column"))
check("NEGATIVE CONTROL …and does NOT fire on a migration merely being mentioned",
  !/\b(m\d+[a-z]?)\b[^.]{0,80}?\b(?:is\s+)?(?:WRITTEN|written)[,\s]+(?:and\s+)?(?:NOT|not)\s+(?:APPLIED|applied)/
    .test("m999 applied the canonical CHECK and is the survivor"))

// THE CORPUS CONTROL — this is the assertion that would have caught the 2026-09-05
// miss, and it asserts the RULE (the record of what is open is searched wherever
// this repo keeps it) rather than the waypoint (a hardcoded file list). Scoping
// layer 2 to lib/kernel/manager-registry.ts alone let a stale "m515 is written
// and NOT applied" sit in a GUARD'S published blind-spot text for several waves.
{
  const corpus = claimCorpus().map((f) => f.slice(ROOT.length + 1))
  check("the claim corpus reaches BOTH places this repo records open work, not just the registry",
    corpus.some((f) => f === "lib/kernel/manager-registry.ts") &&
    corpus.some((f) => f.startsWith("scripts/")),
    `${corpus.length} files`)
  check("…and it reaches guard scripts specifically, where a stale claim reads as a clean bill of health",
    corpus.includes("scripts/writerless-arrivals-simulator.ts"))
}

// ── 3 · The un-applied list may only shrink ────────────────────────────────
//
// 20 → 0 in this wave, because all twenty were measured live and found applied.
// A NEW entry is legitimate work — a lane writing a migration the integrator has
// not run — so this is a ratchet with a written-down number, not a zero-forever
// invariant.
//
// 0 → 1 (wave 61, lane 61C): m625-review-response-auto-publish.sql, WRITTEN NOT
// APPLIED — adds agent_reviews.auto_publish_at for the reputation "review"-mode
// approval-hours auto-publish. Deliberate bump, named per this guard's own
// instruction ("raise the baseline deliberately and say which"); drops back to 0
// once the integrator applies it and flips the header.
//
// 0 → 1 (wave 64, lane 64D — scraping audit): m628-scraping-child-tables.sql,
// WRITTEN NOT APPLIED — adds the 9 lead_id -> leads foreign keys the orphaned-
// child census's OC1 category flags on the scraping/intelligence child tables
// (google_search_activity, lead_behavioral_data, lead_intelligence,
// lead_osint_data, lead_people_data, lead_property_ownership,
// lead_property_searches, motivated_seller_signals, nextdoor_activity) — the 9
// m608 froze and m611 deliberately left untouched as the real scraping
// surface. Deliberate bump, named per this guard's own instruction; drops
// back to 0 once the integrator applies it and flips the header.
//
// 0 → 1 (wave 65, lane 65D — lead intelligence / lead-cost tracking):
// m634-lead-acquisition-cost.sql, WRITTEN NOT APPLIED — adds
// leads.acquisition_cost + contacts.acquisition_cost (cost_per_record +
// enrichment spend + campaign cost share; lib/contact-promotion/
// acquisition-cost.ts). Deliberate bump, named per this guard's own
// instruction; drops back to 0 once the integrator applies it and flips the
// header.
//
// 0 → 1 (wave 70, lane 70A — comps/CMA): m645-cma-comp-supplement-cache.sql,
// WRITTEN NOT APPLIED — adds cma_comp_supplement_cache(address_key,
// fetched_on, payload, cost_cents), the same-day cache for the BatchData CMA
// sold-comp supplement pull (lib/cma/comp-supplement-cache.ts). Deliberate
// bump, named per this guard's own instruction; drops back to 0 once the
// integrator applies it and flips the header.
//
// 0 → 1 (wave 77, lane 77C — rental alerts): m657-property-alerts-listing-type.sql,
// WRITTEN NOT APPLIED — adds property_alerts.listing_type (CHECK sale|rent,
// default sale) so lib/ai-isa/customer-context-tools.ts can enroll a renter's
// standing alert and lib/property-alerts/idx-alert-search.ts can sweep it
// against RentCast's RENTAL endpoint instead of for-sale list prices.
// Deliberate bump, named per this guard's own instruction; drops back to 0
// once the integrator applies it and flips the header. Wave-77 sibling lanes
// (77A m655, 77B m656, 77D m658) each bump this line for their own file — the
// integrator sums them when merging.
// 1 → 2 (wave 92, lane 92B): m680-market-active-listings-off-market-status.sql — WRITTEN NOT
// APPLIED, widens market_active_listings.current_status for the RentCast discovery feed's
// 'off_market' rows (beside m681, wave 91D, still waiting on the Supabase connector). Deliberate
// bump, named; drops by one as the integrator applies each.
// 2 → 0 (wave 93): m679, m680 and m681 applied live 2026-10-01 via the Supabase MCP.
// 0 → 1 (wave 93, lane 93D — full-platform walk): m684-parked-platform-leads-and-name-less-sign-ups.sql,
// WRITTEN NOT APPLIED — §1 leads.brokerage_id admits NULL for a platform-origin (parked) lead only
// (CHECK); §2 handle_new_auth_user writes '' for an absent name so a metadata-less portal OTP
// sign-in can create its users row. Deliberate bump, named per this guard's own instruction; drops
// back to 0 once the integrator applies it and flips the header. Sibling wave-93 lanes bump this
// line for their own files — the integrator sums them when merging.
// 1 → 0 (wave 93 integrator): m684 applied live 2026-10-01 via the Supabase MCP.
// 0 → 1 (wave 97, lane 97C — commission ledger append-only):
// m689-a-posted-commission-entry-is-corrected-by-a-new-row-never-edited.sql, WRITTEN NOT APPLIED —
// BEFORE UPDATE OR DELETE trigger on commission_distributions refusing a direct edit of a POSTED
// (paid) entry. Deliberate bump, named per this guard's own instruction; drops back to 0 once the
// integrator applies it and flips the header. Sibling wave-97 lanes (97A m687, 97B m688) bump this
// line for their own files — the integrator sums them when merging.
// 1 → 0 (wave 97 integrator): m687 (97A) and m689 applied live 2026-10-02 via the Supabase MCP; 97B wrote none.
// 0 → 1 (wave 101, lane 101A — versioned tenant operating policy): m696-tenant-policy-versions-append-only.sql,
// WRITTEN NOT APPLIED — tenant_policy_versions + its append-only trigger. Deliberate bump, named per this
// guard's own instruction; drops back to 0 once the integrator applies it and flips the header. Sibling
// wave-101 lanes (101B m697, 101C m698) bump this line for their own files — the integrator sums them.
// 1 → 0 (wave 101 integrator): m696 applied live 2026-10-04.
// Wave 102 (lane 102A): m697 (person identity + evidence) was APPLIED LIVE 2026-10-05 by the integrator
// applies it and drops this back to 0 (the vocabulary cache, snapshot, LIVE_TABLES and FK map follow).
// 0 → 1 (wave 104, lane 104C — controlled learning): m709-improvement-proposals-controlled-learning.sql,
// WRITTEN NOT APPLIED — improvement_proposals (the one proposal object, tenant RLS) + LEARNED_IMPROVEMENT
// in the agent_action_ledger reason-code CHECK. Deliberate bump, named per this guard's own instruction;
// drops back to 0 once the integrator applies it and flips the header. Sibling wave-104 lanes (104A m707,
// 104B m708, 104D m710, 104E m711) bump this line for their own files — the integrator sums them.
// 0 → 1 (wave 137, integrator): m739-drop-retired-skill-listing-indexes.sql, WRITTEN NOT APPLIED — the
// three DROP INDEX statements retiring m727's skill-listing indexes (m738's re-keyed replacements are live).
// The Supabase MCP holds destructive statements for the OWNER's confirmation; the integrator's session
// could not give it. Deliberate bump, named per this guard's instruction; drops back to 0 once applied.
// (wave 139: lane 139E bumped this to 2 for m752; the integrator applied m752 live the same day, so it drops back to 1.)
// (wave 139: lane 139C bumped this for m750; the integrator applied m750 live the same day — no net change.)
// 1 → 2 (wave 141, lane 141C — legal description on the canonical property records):
// m768-legal-description-on-the-canonical-property-records.sql, WRITTEN NOT APPLIED — listings /
// transactions legal_description + legal_description_source (CHECK agent | rentcast). Deliberate bump,
// named per this guard's own instruction; drops back once the integrator applies it and flips the
// header. Sibling wave-141 lanes bump this line for their own files — the integrator sums them.
// Wave 141 integration (2026-10-14): m765, m768, m777, m779 applied live via MCP; m739 (3 × DROP INDEX) and m771 (DROP COLUMN) are
// held by the MCP for the owner's confirmation — both remain the owner's SQL-editor action, so two files still claim NOT APPLIED.
// 2 → 4 (wave 142, lane 142A — legacy superadmin cleanup): m781-legacy-superadmin-user-type-arms-leave-
// the-live-policies.sql (37 ALTER POLICY rewrites, MCP-applicable one statement per call) and m782-owner-
// sql-users-user-type-check-without-superadmin.sql (OWNER SQL editor: the DROP CONSTRAINT the MCP holds),
// both WRITTEN NOT APPLIED. Deliberate bump, named per this guard's instruction; drops back as the
// integrator applies m781 and the owner runs m782 (and flips each header). Sibling wave-142 lanes bump
// this line for their own files — the integrator sums them.
// 2 → 3 (wave 142, lane 142D — business-card typed entity linkage): m789-business-card-scans-typed-entity-
// linkage.sql, WRITTEN NOT APPLIED — business_card_scans.vendor_id (FK vendors) / recruit_id (FK recruits) /
// routed_entity_type (CHECK contact | vendor | recruit | none) beside contact_id, so a scan says which domain
// entity it became (owner 2026-10-18: "why is the business card being saved as a contactid?"). Deliberate
// bump, named per this guard's own instruction; drops back once the integrator applies it and flips the header.
// Wave 142 integration sum: 2 (m739, m771 owner SQL) + 2 (142A: m781, m782) + 1 (142D: m789) + the other lanes'
// written-not-applied files (142B m783, 142C m786-788, 142E m791-792 as they land) — set to the exact count of files
// claiming NOT APPLIED at integration time; lowered again as the integrator applies them via MCP.
// 5 → 7 (wave 145, lane 145C — agreement-driven compensation): the tree at b364eb4b holds 3 files claiming NOT
// APPLIED; this lane adds four — m858-agent-agreement-effective-date-start-date-and-terms-provenance.sql,
// m859-client-agreement-fees.sql, m860-executed-referral-agreement-of-record.sql, m861-offer-anchored-agent-
// concessions.sql — all WRITTEN NOT APPLIED, all MCP-applicable (no DROP INDEX / DROP COLUMN / storage policy).
// 3 + 4 = 7. Deliberate bump, named per this guard's own instruction; drops by one as the integrator applies each
// and flips its header. Sibling wave-145 lanes bump this line for their own files — the integrator sums them.
// 7 → 8 (wave 151, lane 151H — direct mail): the tree at WIP 7 (c0584cd3) holds 6 files claiming NOT APPLIED; this lane adds
// two — m980-direct-mail-sender-addresses-the-tenant-return-address.sql and m981-direct-mail-delivery-truth-spend-preview-
// and-returned-mail.sql — both WRITTEN NOT APPLIED, both MCP-applicable (no DROP INDEX / DROP COLUMN / storage policy).
// 6 + 2 = 8, the exact count. Sibling wave-151 batch-2 lanes bump this line for their own files — the integrator sums them.
// wave 157 lane 157G: raised 5 → 6 DELIBERATELY for m1125-a-cloned-voice-is-used-only-under-a-recorded-revocable-consent.sql
// (written by the lane, applied only by the integrator) — lower it back to 5 when m1125 is applied and its header restamped.
// 5 → 7 (wave 159, lane 159B — owner SQL packets, NOT APPLIED; the OWNER runs them, no lane or integrator does):
// m1347-an-opt-out-keeps-its-origin-and-is-never-erased.sql (immutable origin provenance + never-erase triggers on
// platform_suppression_list; keeps the m1346 FK) and m1348-three-more-deal-tables-take-a-row-only-onto-a-deal-the-writer-is-on.sql
// (the WAVE156 §R.6 text on closing_checklist_items / transaction_lenders / transaction_documents). The tree at 55dac3d38 holds 5;
// 5 + 2 = 7, the exact count. Deliberate bump, named per this guard's own instruction; it drops by one as the owner applies each
// and restamps its first line `-- OWNER APPROVED AND APPLIED …` (scripts/wave159-b-guard.ts holds that form). Sibling wave-159
// lanes bump this line for their own packets — the integrator sums them.
// 7 → 36 (wave 159 integrator, 2026-12-08 — the sum the lines above ask for): the tree at 0d67c11a1 + lane 159W holds 36 files
// claiming NOT APPLIED. The 7 already counted (m739, m771, m795, m855, m875, m1347, m1348) plus the 29 wave-159 packets below, each
// WRITTEN NOT APPLIED for the OWNER to run in the SQL editor (no lane and no integrator applies them — the addendum withholds live
// writes): m1349, m1350, m1351, m1353, m1354, m1355, m1360, m1361, m1365, m1369, m1370, m1371, m1372, m1373, m1374, m1375, m1376,
// m1377, m1378, m1379, m1380, m1381, m1382, m1383, m1384, m1385, m1386, m1387, m1388 (lane 159W, R2E-04 listing private terms).
// 7 + 29 = 36, the exact count, every file named. It drops by one as the owner applies each and restamps its first line
// `-- OWNER APPROVED AND APPLIED …`. The packet register is docs/operations/WAVE159-OWNER-SQL-PACKETS.md.
// 36 → 44 (wave 159 round Y — owner SQL packets, NOT APPLIED; the OWNER runs them; summed by the integrator): the tree at
// 697aa7fc0 holds 36. Lane Y5: m1398-a-coordinator-reads-only-the-deals-assigned-to-it.sql and
// m1399-the-coordinator-roster-and-deal-assignments-are-written-by-admins.sql. Lane Y6:
// m1400-a-compliance-correction-is-appended-in-jurisdiction-and-never-rewrites-a-signed-original.sql and
// m1401-a-platform-write-to-a-tenants-seller-decisions-needs-an-independently-approved-grant.sql. Lane Y7A:
// m1402-a-website-runs-the-live-agent-only-after-its-owner-proves-it.sql (a proof needs its person and evidence, one session per
// embed credential, the legacy embed inventory) and m1403-one-active-row-per-phone-number.sql. Lane Y7B (owner ruling Q3/Q5,
// addendum DG-03/DG-05): m1404-an-sso-domain-routes-logins-only-once-its-tenant-proves-it-by-dns.sql and
// m1405-a-legacy-sso-connection-is-quarantined-until-its-domain-is-proven.sql. 36 + 8 = 44, the exact count, every file named.
// 44 → 45 (round Y follow-up, lane Y5, owner ruling §2C): m1415-a-reassigned-coordinators-assignment-is-ended-not-deleted.sql
// (ended_at / ended_by on transaction_assignments; the code fails closed without it). 44 + 1 = 45, every file named.
// 45 → 46 (round Y follow-up, lane Y12, R-8 / OI-08): m1414-signed-in-and-anonymous-seats-can-no-longer-truncate-a-table.sql
// (anon and authenticated lose TRUNCATE on public tables; Step 7 of the owner sheet). 45 + 1 = 46, every file named.
// 46 → 48 (round Y, lane Y8, addendum DG-02): m1406-a-twin-is-used-only-within-the-grant-its-owner-gave.sql and
// m1407-a-twin-grant-is-never-rewritten-and-its-evidence-is-not-read-tenant-wide.sql. 46 + 2 = 48, every file named.
// 48 → 49 (round Y, lane Y9, addendum DG-04): m1408-legal-acceptance-receipts-are-append-only.sql. 48 + 1 = 49, every file named.
// 49 → 50 (round Z, lane ZA2, team-transfer reach): m1465-a-team-lead-reads-a-contact-by-the-team-its-agent-is-on-now.sql. 49 + 1 = 50, every file named.
// 50 → 52 (round Z, lane ZV — professional video posts and ads; owner SQL packets, NOT APPLIED; the OWNER runs them):
// m1470-a-real-person-on-camera-is-filmed-only-with-a-recorded-release.sql (on_camera_releases — the versioned on-camera
// release, guardian for a minor, append-only once signed) and m1471-a-video-ads-hook-and-hold-are-counted-not-guessed.sql
// (ad_performance video_plays_3s / video_thruplays / link_clicks). 50 + 2 = 52, every file named.
// 52 → 53 (wave 159 final round, lane QS, 2026-12-15, integrator decision): m1472-a-browser-role-reads-a-listings-private-terms-only-
// through-the-door.sql — m1388's former Part B (the column revoke on listings' private terms), moved into its own NOT APPLIED file so
// m1388 can be applied and stamped while this one waits for its code census. 52 + 1 = 53, every file named.
// 53 → 55 (round QZ, lane QM2 — membership transfer, closed-deal history; owner SQL packets, NOT APPLIED; the OWNER runs them):
// m1510-a-roster-row-left-behind-by-a-team-move-is-ended-not-deleted.sql (stale active team_members rows ended, split terms kept,
// rollback evidence in a service-only table) and m1511-a-closed-deal-stays-with-the-brokerage-it-closed-in.sql (a trigger refuses
// re-homing a closed or funded deal). 53 + 2 = 55, every file named.
// 55 → 56 (round QZ, lane QP — QZ06 support view; owner SQL packet, NOT APPLIED; the OWNER runs it):
// m1500-a-support-view-of-a-customers-business-is-on-the-record-and-the-record-is-history.sql (the tenant_access.* and
// tenant_directory.view audit rows are honest and append-only). 55 + 1 = 56, every file named. Sibling round-QZ lanes bump
// this line for their own packets — the integrator sums them.
// 56 → 60 (round QZ, lane QM1 — the lead↔contact field dictionary, gate QZ10; owner SQL packets, NOT APPLIED; the OWNER runs
// them): m1505-a-lead-keeps-each-telephone-lines-facts-the-way-a-contact-does.sql (eleven per-line telephone columns on leads),
// m1506-a-contact-keeps-the-device-its-consent-was-given-from.sql (contacts.tcpa_consent_user_agent),
// m1507-a-contact-keeps-where-it-came-from-the-way-its-lead-did.sql (eight provenance / intent / map columns on contacts) and
// m1508-a-lead-keeps-how-a-person-likes-to-be-reached-the-way-a-contact-does.sql (five preference columns on leads).
// 56 + 4 = 60, every file named.
// 60 → 61 (round QZ, lane QC2 — QZ08 office telephone numbers; owner SQL packet, NOT APPLIED; the OWNER runs it):
// m1495-an-office-number-names-its-office.sql (tenant_phone_numbers.location_id and a CHECK that only a brokerage line
// may name an office). 60 + 1 = 61, every file named.
// 61 → 62 (wave 159 round QZ, lane QN — gate QZ18, the newsletter edition takeover; owner SQL packet, NOT APPLIED; the OWNER
// runs it): m1535-a-compliance-written-newsletter-is-sent-only-once-a-named-seat-takes-it-over.sql (newsletter_campaigns
// edition_owner_user_id / edition_takeover, written only by the server action). 61 + 1 = 62, every file named. Sibling QZ lanes
// bump this line for their own packets — the integrator sums them.
// 62 → 10 (wave 159 round QZ, 2026-12-16 — the integrator applied the reviewed owner SQL packets live under the owner's
// §10 authorization of 2026-12-15 and stamped each applied file's first line `-- OWNER APPROVED AND APPLIED …` only after
// its readback; 52 files left the NOT APPLIED census that way). DERIVED, not chosen: claimOf() over supabase/migrations
// counts exactly these 10 — the five round-QZ packets HELD (m1353 counsel approval of the legal document set;
// m1369 its readers are not moved; m1472 = m1388 Part B, after every reader migration; m1500 the owner's call;
// m1510 team_members holds 0 rows) and the five owner storage / retired-index packets from earlier waves
// (m739, m771, m795, m855, m875). 62 − 52 = 10, every file named.
// 10 → 11 (wave 159 round QZ, the live-SQL lane, 2026-12-16 — the P0 its N28 AFTER run found; owner SQL packet, NOT APPLIED,
// proven only inside one rolled-back transaction and held for independent review before any apply):
// m1565-a-signed-in-read-of-users-asks-one-definer-helper-and-never-loops.sql (users_same_brokerage_select reads a vendor
// seat's counterparts through one SECURITY DEFINER helper, so a signed-in read of users no longer recurses, 42P17).
// 10 + 1 = 11, every file named.
// 11 → 10 (wave 159 round QZ, 2026-12-16): m1565 APPLIED live after its independent review (APPLY AS IS) — ledger 20261216064022,
// line 1 stamped OWNER APPROVED AND APPLIED; round QZ evidence 06-m1565-applied.md. The ten left are the ten named above.
// 10 → 8 (wave 159 round QZ, 2026-12-16): m1472 and m1369 left HOLD once their code precondition read 0 on the integration head
// (test:wave159-b §H "PART B is READY"; test:wave159-qr §A 0 SESSION of 21, §B 0 SESSION of 69) and were APPLIED live — ledger
// 20261216144833 m1472_… and 20261216145025 m1369_…, each line 1 stamped OWNER APPROVED AND APPLIED after its readback; round QZ
// evidence 08-m1472-m1369-applied.md. The eight left: m1353, m1500, m1510, m739, m771, m795, m855, m875.
// 8 → 11 (wave 159 round QZ, lane SQ-ST, 2026-12-16 — the storage-policy packets for N28's 45 open storage rows; owner SQL
// packets, NOT APPLIED, each proven only inside one rolled-back transaction; the OWNER runs them):
// m1570-a-signed-in-seat-reaches-brokerage-forms-only-under-its-own-form-paths.sql (supersedes the staged m855),
// m1571-a-private-document-is-reached-only-through-the-deal-contact-or-license-it-belongs-to.sql (supersedes the staged m875),
// m1572-a-signed-in-seat-writes-public-media-only-into-its-own-tenant-listing-or-seat-folder.sql (OWNER-SQL §L3 / §M.1).
// 8 + 3 = 11, every file named. When the integrator retires m855 and m875 in favor of m1570 and m1571, this drops by two.
// 8 → 14 (wave 159 round QZ, lane SQ-RS, 2026-12-16 — six owner SQL packets, NOT APPLIED, each proven only inside a rolled-back
// transaction; the OWNER runs them): m1580-a-signed-in-seat-never-reads-an-on-camera-release-the-render-check-reads-it-behind-its-gate.sql,
// m1581-a-newsletter-row-stays-in-the-tenant-of-the-seat-that-writes-it.sql,
// m1582-an-office-admin-reaches-the-contacts-and-listings-of-its-office-and-never-a-listings-private-terms.sql,
// m1583-a-vendor-seat-reads-only-the-bookings-of-its-own-tenant.sql,
// m1584-a-vendor-seat-reaches-a-deal-or-a-contact-only-in-its-own-tenant.sql,
// m1585-a-vendor-seat-reads-no-agents-row-and-still-sees-the-agent-who-assigned-it.sql. 8 + 6 = 14, every file named. Sibling QZ
// lanes bump this line for their own packets — the integrator sums them.
// 11 + 6 = 17 after the integrator merged both lanes (SQ-ST m1570-m1572, SQ-RS m1580-m1585), every file named above.
// 17 → 12 (wave 159 round QZ, the integrator, 2026-12-16): m1570, m1571 and m1572 were applied live after an independent review and
// stamped (register rows 56–58, round QZ evidence 11-storage-applied.md); m855 and m875 now read APPLIED LIVE THROUGH ITS SUCCESSOR —
// m1570 and m1571 ran their CREATE POLICY statements word for word — so 17 − 3 − 2 = 12, every remaining file named by the census.
// 12 → 4 (wave 159 round QZ, the integrator, 2026-12-16): m1580, m1581, m1582, m1583, m1584 and m1585 were applied live after the
// independent review (sqrs/REVIEW-independent.md) and stamped OWNER APPROVED AND APPLIED (register rows 59–64); m739 and m771, the
// older owner-held DDL, were applied behind precondition blocks and their line 1 now reads APPLIED LIVE (round QZ evidence
// 12-policy-residue-applied.md). 12 − 6 − 2 = 4, every file named: m795 (the tenant-safety decision), m1353 (counsel's approval),
// m1500 (the owner's call), m1510 (team_members holds 0 rows).
// 4 → 5 (wave 159 round QZ, the integrator merging lane SQ-FL, 2026-12-16): the lane wrote 12 → 13 against the tree before the
// applies above; on this tree it is 4 + 1: m1573-a-filled-offer-copy-is-reached-only-by-a-seat-that-may-read-its-offer.sql, an owner
// SQL packet, NOT APPLIED, proven only inside a rolled-back transaction. Every file named: m795, m1353, m1500, m1510, m1573.
// 5 → 4 (wave 159 round QZ, the integrator, 2026-12-16): m1573 was applied live after its independent review (P1-1, P2-3 fixed),
// ledger 20261216180942, register row 65, and its line 1 now reads OWNER APPROVED AND APPLIED; the rolled-back two-tenant probe
// against the live rule read 33/33 (round QZ evidence 13-m1573-applied.md). Every file named: m795, m1353, m1500, m1510.
// 4 → 5 (wave 159 Dec 22–23, the integrator merging lanes SP and FX-A/B/C): lane SP wrote
// m1590-a-scanned-card-can-say-it-became-a-partner.sql, an owner SQL packet, WRITTEN, NOT APPLIED, held deliberately: the code
// works against the live CHECK without it (it writes routed_entity_type 'none' and names the partner in extracted_data), and
// applying it changes nothing until a follow-up code change writes the typed column. m1591 (sphere partner kind) and m1595
// (vendor ratings and reviews written only by the server) were written and applied live in the same round, so neither counts.
// 4 + 1 = 5, every file named: m795, m1353, m1500, m1510, m1590.
// 5 → 6 (wave 159 Dec 23, lane AU — gate N25): m1596-no-ai-seat-may-approve-a-support-grant.sql, an owner SQL packet, NOT
// APPLIED, proven only inside one rolled-back transaction on the live database (BEFORE: a machine's approval is ACCEPTED; AFTER:
// refused for every machine shape, a human approval still accepted; the rollback text restores m1401's md5). Lanes write, the
// integrator applies; applying it brings this back to 5. Every file named: m795, m1353, m1500, m1510, m1590, m1596.
// 6 → 7 (wave 159 Dec 23, lane MD2c — owner ruling 2026-12-23, an agent can withdraw their own on-camera consent):
// m1597-photo-presenter-consent-can-be-withdrawn.sql, an owner SQL packet, NOT APPLIED — two nullable columns mirroring
// agent_voice_consents' revoked_at / revoked_by_user_id, a shape CHECK and the one-live-verified index; proven only inside one
// rolled-back live transaction (docs/operations/WAVE159-OWNER-SQL-PACKETS.md, "Packet — m1597"). The coordinator applies it;
// applying it brings this back to 6. Every file named: m795, m1353, m1500, m1510, m1590, m1596, m1597.
// 7 → 6 (wave 159 Dec 23, integrator): m1597 APPLIED 2026-12-23 on the owner's ruling (ledger 20261223180125, header stamped,
// BEFORE/AFTER readback in its header and in WAVE159-OWNER-SQL-PACKETS.md). Every file named: m795, m1353, m1500, m1510, m1590, m1596.
// 6 → 7 (wave 159 Dec 25, round QZ lane SQ-PI — owner register EN-14): m1598-a-deal-health-intervention-is-changed-only-by-its-
// deals-agent-or-a-tenant-admin.sql, an owner SQL packet, NOT APPLIED — public.proactive_interventions' one FOR ALL policy is
// split: SELECT unchanged, UPDATE / DELETE to the deal's agent (agents.user_id) or is_brokerage_admin() inside the brokerage,
// signed-in INSERT revoked; proven only inside one rolled-back two-tenant live transaction (48 pass, 0 fail, the old policy as
// the positive control). The integrator applies it after its code half; applying it brings this back to 6. Every file named:
// m795, m1353, m1500, m1510, m1590, m1596, m1598.
// 7 → 8 (wave 159 Dec 26, round QZ lane YG — owner register OI-P6-3): m1599-a-vendor-states-its-own-availability.sql, an owner
// SQL packet, NOT APPLIED — public.vendors.availability and its shape CHECK; no code reads or writes it yet. Applying it brings
// this back to 7. Every file named: m795, m1353, m1500, m1510, m1590, m1596, m1598, m1599.
// 8 → 9 (wave 159 Dec 26, round QZ lane YI — owner: "Listing status after a compliance-gate deal should go active-under
// contract"): m1600-a-listing-with-a-deal-under-contract-is-pending.sql, an owner SQL packet, NOT APPLIED — a one-time DATA
// backfill (no schema change): a listing with a same-tenant deal in escrow that the offer bridge's mover would have moved is set
// to UNDER_CONTRACT / pending with the mover's lifecycle event; Step 0 refuses unless the owner-typed count still matches.
// Applying it brings this back to 8. Every file named: m795, m1353, m1500, m1510, m1590, m1596, m1598, m1599, m1600.
// 9 → 7 (wave 160, the integrator, 2026-12-29 — owner: "Apply m1596"): two files left the list. m1600 was applied 2026-12-27
// (ledger 20261227171523, line 1 stamped) and this baseline was not lowered then; m1596 was applied today after its BEFORE read back
// exactly as Step 0 pins (ledger 20261229120349, line 1 stamped OWNER APPROVED AND APPLIED; AFTER md5 7f294543…, the rolled-back
// probe block read 9 of 9 as expected). 9 − 2 = 7, every file named: m795, m1353, m1500, m1510, m1590, m1598, m1599.
// 7 → 13 (wave 160 INT, 2026-12-31, on the integrator's instruction to claim this lane's own packets only; owner SQL packets,
// NOT APPLIED, the OWNER runs them): m1602-a-texted-stop-is-its-own-platform-suppression-reason.sql,
// m1603-one-live-listing-appointment-per-entity-and-start.sql, m1604-a-home-value-estimate-names-the-provider-model.sql,
// m1607-a-social-post-brief-is-jsonb.sql, m1608-a-texted-stop-may-widen-to-a-full-opt-out.sql and
// m1610-the-brokerage-ai-quota-view-reads-the-ai-ledger.sql. 7 + 6 = 13. NOT claimed here, so the ratchet stays red until
// their lanes claim them: m1605 and m1606.
const NOT_APPLIED_BASELINE = 13 // wave 151 lane 151L: m967's stamp reconciled with the live catalog (its columns and CHECK values are in the regenerated caches) — the ratchet tightens to the 5 files still pending (m739, m771, m795, m855, m875)
// 1 → 2 (wave 141, lane 141B — immediate operations): m779-user-invitations-failed-dispatch-status.sql,
// WRITTEN NOT APPLIED — user_invitations.status admits 'failed' (an invite whose email could not be dispatched
// in the creating request is shown to the admin as FAILED with a Resend, owner ruling 2026-10-14). Deliberate
// bump, named per this guard's instruction; drops back once the integrator applies it and flips the header.
// wave 141H: +1 for m777 (coupon reconciliation columns — billing_invoices.discount_cents,
// platform_coupon_redemptions.stripe_discount_id / stripe_applied_at), written, not applied;
// the integrator lowers this as it applies.
// 1 → 2 (wave 141, lane 141A — brokerage identity): m765-brokerage-identity-declared-affiliation-and-
// transfer-requests.sql, WRITTEN NOT APPLIED — brokerages.declared_affiliation (context only) +
// brokerage_transfer_requests (the ONE subscriber → brokerage-location transfer rail's request/evidence
// row, two CHECKs, tenant RLS). Deliberate bump, named per this guard's instruction; drops back to 1 once
// the integrator applies it and flips the header (m739 stays the owner's SQL-editor action).
// 1 → 2 (wave 141, lane 141D): m771-airtable-retired-drop-global-settings-airtable-api-key.sql, WRITTEN NOT
// APPLIED — drops global_settings.airtable_api_key (Airtable retired; 0 values live, no reader, no writer).
// Deliberate bump, named per this guard's instruction; drops back once the integrator applies it and flips
// the header. Sibling wave-141 lanes bump this line for their own files — the integrator sums them.
console.log("\n[3 · the work-in-flight list only shrinks]")
if (notApplied.length) for (const f of notApplied) console.log(`     · ${f}`)
check(`files claiming NOT APPLIED at or below ${NOT_APPLIED_BASELINE} (found ${notApplied.length})`,
  notApplied.length <= NOT_APPLIED_BASELINE,
  notApplied.length > NOT_APPLIED_BASELINE
    ? `${notApplied.length} > ${NOT_APPLIED_BASELINE} — if a lane wrote a new migration, raise the baseline deliberately and say which`
    : undefined)

// ── 4 · LIVE — the ledger is the only thing that can catch the real defect ──
console.log("\n[4 · live — no file claiming NOT APPLIED is in the migration ledger]")
const url = process.env.SUPABASE_URL ?? process.env.NEXT_PUBLIC_SUPABASE_URL
const key = process.env.SUPABASE_SERVICE_ROLE_KEY
if (!url || !key) {
  console.log("  ⊘ SKIPPED — no SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY in env.")
  console.log("    A SKIP IS NOT A PASS: this is the ONLY layer that can catch the defect")
  console.log("    this guard was written for (a header saying 'never ran' about a migration")
  console.log("    that ran). The offline layers above catch self-contradiction and")
  console.log("    registry drift, which is strictly less.")
  console.log("    To run it:")
  console.log("      select name from supabase_migrations.schema_migrations where name like 'm575\\_%';")
} else {
  const run = async () => {
    const { createClient } = await import("@supabase/supabase-js")
    const svc = createClient(url, key, { auth: { persistSession: false } })
    // The ledger lives outside the `public` schema, so PostgREST cannot reach it
    // through .from(). It is queried through the same RPC door the schema caches
    // use, or not at all — and "not at all" is reported, never assumed clean.
    const { data, error } = await svc.rpc("live_migration_ledger_json")
    if (error) {
      console.log(`  ⊘ UNAVAILABLE — the ledger RPC is absent or refused (${error.message}).`)
      console.log("    NOT scored as a pass. Create it, or run the SQL above by hand.")
      return
    }
    const names = new Set<string>((data as { name: string }[] ?? []).map((r) => r.name))
    const vouchedFor = notApplied
      .map((f) => ({ file: f, prefix: prefixOf(f) }))
      .filter((x) => x.prefix && [...names].some((n) => n.startsWith(`${x.prefix}_`)))
    for (const v of vouchedFor) console.log(`     ✗ ${v.file} — the ledger has ${v.prefix}_…, so it RAN`)
    check(`no file claiming NOT APPLIED is vouched for by the ledger (${vouchedFor.length})`,
      vouchedFor.length === 0)
    check("POSITIVE CONTROL — the ledger read returned rows (an empty read would pass the line above vacuously)",
      names.size > 0, `${names.size} ledger rows`)
  }
  await run()
}

console.log(`\n${"─".repeat(58)}`)
console.log(` RESULT: ${pass} passed, ${fail} failed`)
if (fail) {
  console.log(" ✗ Failures:")
  for (const f of failures) console.log(`   - ${f}`)
  console.log(" ❌ MIGRATION_CLAIM_FAIL — a migration file's claim about itself is not true")
  process.exit(1)
}
console.log(" ✅ MIGRATION_CLAIM_PASS — every migration that states its status states it once, the registry agrees, and nothing claims to be un-applied")
