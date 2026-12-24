#!/usr/bin/env tsx
/**
 * scripts/writerless-read-sweep.ts  (PASS 16)
 * ─────────────────────────────────────────────────────────────────────────────
 * THE "ALWAYS-EMPTY READ" SWEEP — the mirror image of the schema-drift guard.
 * Fifteen passes hardened WRONG queries; this finds RIGHT queries over data
 * that can never exist: tables the code READS but nothing in app/ or lib/
 * ever WRITES. Pre-launch, a writer-less read is a dead feature wearing a
 * working query (the skill-freshness 'completed' filter and the
 * neighborhood_guides read were both this class).
 *
 * Report-only with a committed baseline: NEW writer-less reads fail; the
 * existing list is a burn-down (each entry needs a verdict — build the writer,
 * repoint the read, or delete the dead surface). Seeded/reference tables
 * (populated by migration or superadmin, not runtime code) are exempt.
 *
 * Run: npx tsx scripts/writerless-read-sweep.ts  (npm run test:writerless-reads)
 * Tighten: GUARD_WRITE_BASELINE=1 npx tsx scripts/writerless-read-sweep.ts
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs"
import { walkTs, rootRuntimeFiles } from "./runtime-roots"
import { blankComments, blankStrings } from "./strip-comments"
import { join } from "node:path"

const BASELINE = join(process.cwd(), "scripts/writerless-read-baseline.json")

/** Reference tables seeded by migrations / platform admin — a runtime writer is
 *  not expected, so a read against them is legitimate. */
const SEEDED_REFERENCE = new Set([
  "subscription_tiers", "state_protected_classes", "state_appraiser_adjustment_rates",
  "tax_categories", "global_settings", "platform_settings", "achievements",
  "gamification_badges", "onboarding_steps", "milestone_template_items",
  "training_videos", "onboarding_quizzes", "brokerage_fee_types",
  "compliance_rules", "journey_blueprints",
  "offer_strategy_templates", "listing_task_templates", "transaction_milestone_templates",
  "email_templates", "newsletter_templates", "video_templates", "brand_templates",
  "content_templates", "document_templates", "chat_templates",
  // ai_prompt_templates left this list when m578 dropped the table (2026-08-28;
  // prompts live in code beside their actions — see the migration header).
  "thank_you_note_templates", "remotion_compositions",
  "ai_agent_templates", "template_marketplace", "vendor_plans", "journey_tools",
  "local_news_sources", "neighborhood_data_sources", "market_data_sources",
  "content_topic_sources",
  // Live-verified seeded config (rows exist, written by migration/superadmin):
  "plan_limits", "state_compliance_requirements",
  // Round-3 verdicts (investigated): behavioral_patterns is a pattern-definition
  // CATALOG (its own code comments say so); brokerage_forms is the per-state
  // form-template catalog (degrades to state_required_forms); document_
  // classifications is the routing RULE set (brokerage_id-null global default
  // rows); form_field_maps is per-form-template field mapping.
  "behavioral_patterns", "brokerage_forms", "document_classifications", "form_field_maps",
  // W45 REMOVED prohibited_phrases from this list, and the removal is the point.
  // It sat here honestly for as long as the table was a platform-only catalogue.
  // The owner then ruled that a brokerage may add its own prohibited words in
  // settings, so m454 gave the table a tenant layer and
  // app/actions/compliance-phrases.ts gave it REAL runtime writers. An exemption
  // that says "a runtime writer is not expected" is now false, and a false
  // exemption is worse than none: it would keep passing this table even if every
  // one of those writers were later deleted. Dropping it puts the table back
  // under the guard, which now has something true to check.
  //
  // W44: the THIRD sibling of compliance_rules + prohibited_phrases (the latter
  // has since earned its way off this list, see above). It only escaped this
  // list because lib/seed-compliance-rules.ts was its
  // runtime writer — and that file could never actually run (see m450: zero rows,
  // a severity the CHECK forbids, and an upsert carrying a column that does not
  // exist). Now seeded by m452 and asserted by m453, and the classification is
  // right on its own terms twice over: it has NO brokerage_id, SELECT `true` to
  // authenticated and writes gated on is_platform_admin() — a platform catalogue
  // by construction; and lib/compliance/vendor-respa.ts:294 reads it purely as an
  // OVERRIDE store, with hardcoded fallbacks that guarantee real RESPA language
  // when a row is absent. A runtime writer is not expected here and never was.
  "required_disclosures",
])

/** Database VIEWS — written through their base tables by definition; a read
 *  against a view is never writer-less. Live-verified relkind='v'. */
const DB_VIEWS = new Set([
  "contact_lead_history", "social_post_baselines_28d", "sphere_engagement_scores",
  "v_brokerage_ai_quota", "v_brokerage_onboarding_progress", "v_platform_margin",
])

/** Tables written through a VARIABLE table name the static scan can't see —
 *  each entry names its canonical writer so the exemption stays auditable. */
const VARIABLE_TABLE_WRITERS: Record<string, string> = {
  email_presets: "app/actions/campaign-presets.ts (CHANNEL_TABLE)",
  sms_presets: "app/actions/campaign-presets.ts (CHANNEL_TABLE)",
  voicedrop_presets: "app/actions/campaign-presets.ts (CHANNEL_TABLE)",
  social_post_presets: "app/actions/campaign-presets.ts (CHANNEL_TABLE)",
  portal_push_presets: "app/actions/campaign-presets.ts (CHANNEL_TABLE)",
  podcast_episode_presets: "app/actions/campaign-presets.ts (CHANNEL_TABLE)",
  ad_retarget_presets: "app/actions/campaign-presets.ts (CHANNEL_TABLE)",
  newsletter_cadence_policy: "app/actions/marketing-cadence-policy.ts (CHANNEL_TABLE upsert)",
  social_cadence_policy: "app/actions/marketing-cadence-policy.ts (CHANNEL_TABLE upsert)",
}

/** Tables whose writer is a DATABASE FUNCTION the app calls through .rpc(), which
 *  a `.from("x").insert(` scan cannot see by construction. Each entry names both
 *  the function and the module that calls it, so the exemption stays auditable. */
const DB_FUNCTION_WRITERS: Record<string, string> = {
  // m484 moved the points award into ONE transaction inside the database, because
  // six app writers advancing agents.gamification_points by read-modify-write could
  // never keep the total and the ledger in agreement. The app no longer inserts into
  // this table anywhere — that is the fix, not a missing writer.
  agent_points_log: "public.award_agent_points() (m484), called via lib/gamification/award-points.ts",
}

/** Tables whose writer is a DATABASE TRIGGER — CLAUDE.md §3: "a column written only by a migration backfill, an .rpc(), or a
 *  DB trigger reads as writerless without being writerless". Each entry names the trigger; the sweep re-reads the migrations
 *  and the exemption holds ONLY while a `CREATE TRIGGER <name>` is actually there (wave 143, lane 143C: the agreement history
 *  is written by the trigger on agent_commission_profiles / teams, never by app code — an app writer would let a caller
 *  rewrite history), so it cannot outlive the writer it names. */
const DB_TRIGGER_WRITERS: Record<string, string> = {
  agent_commission_profile_versions: "record_agent_commission_profile_version (AFTER INSERT OR UPDATE on agent_commission_profiles, m812)",
  team_commission_profiles: "record_team_commission_profile_version (AFTER INSERT OR UPDATE on teams, m812)",
}
function triggerWriterProved(entry: string): boolean {
  const name = entry.split(" ")[0]
  const dir = join(process.cwd(), "supabase/migrations")
  return readdirSync(dir).some((f) => f.endsWith(".sql") && new RegExp(`CREATE TRIGGER\\s+${name}\\b`, "i").test(readFileSync(join(dir, f), "utf8")))
}

// TOMBSTONE (orphan doctrine §1.1) — the private `walk(dir, acc)` that stood here
// was one of 82 copies of the same readdirSync walker. Survivor:
// scripts/runtime-roots.ts:61 (`walkTs`), imported above.
//
// This sweep decides whether a column is READ WITH NO WRITER. A file it cannot
// open therefore produces a PHANTOM finding, not a gap — and the one file it could
// never open is `proxy.ts`, the edge middleware, which reads blog_posts,
// brokerages, users and tenant_custom_domains with a SERVICE client on every
// request. `walk()` enumerated DIRECTORIES and a root FILE is not a directory.
// `rootRuntimeFiles()` from the same survivor supplies them.

/** The text right after a `.from("t")`: is the FIRST call on the chain a write? */
function isWriteOnFrom(after: string): boolean { return /^\s*\.(insert|upsert|update|delete)\s*\(/.test(after) }

const FROM_CALL = /\.from\(\s*["'`]([a-z_][a-z0-9_]*)["'`]\s*\)/g

/**
 * Every `.from("t")` in one file that is CODE, with whether it reads and whether it writes.
 *
 * A SPECIMEN IN A STRING IS NOT A CALL SITE (integrator, 2026-12-08; CLAUDE.md §2). A proof-ownership entry in
 * lib/kernel/manager-registry.ts describes the embed census in prose — "the census reads every .from('t')...select(...)
 * chain" — inside a double-quoted `what:` string. Read with comments blanked but strings intact, that sentence was a live
 * reader of a table named `t`, and the sweep went red on a NEW writer-less read that no code performs. The match is still
 * found on the comment-blanked text (the table name IS a string literal and must stay readable), but it is kept only when
 * its `.from(` token survives `blankStrings` — i.e. the call is code, not quoted text — and the verb and `.select(` windows
 * are judged on the string-blanked text too, so a quoted ".insert(" or ".select(" beside a real call cannot decide it.
 * `blankStrings` keeps every offset, the quote delimiters and each `${…}` interpolation (code), so a call inside a template
 * interpolation is still seen. Controls: SCAN_CONTROLS below.
 */
function scanFromCalls(src: string): Array<{ table: string; reads: boolean; writes: boolean }> {
  const text = blankComments(src)
  const code = blankStrings(text)
  const out: Array<{ table: string; reads: boolean; writes: boolean }> = []
  const re = new RegExp(FROM_CALL.source, "g")
  let m: RegExpExecArray | null
  while ((m = re.exec(text))) {
    if (code.slice(m.index, m.index + 6) !== ".from(") continue
    const after = code.slice(m.index + m[0].length, m.index + m[0].length + 160)
    out.push({ table: m[1], writes: isWriteOnFrom(after), reads: /\.select\s*\(/.test(code.slice(m.index, m.index + m[0].length + 160)) })
  }
  return out
}

function main() {
  const files: string[] = [
    ...walkTs(join(process.cwd(), "app")),
    ...walkTs(join(process.cwd(), "lib")),
    ...rootRuntimeFiles(process.cwd()),
  ]

  const readers = new Map<string, Set<string>>()
  const writers = new Set<string>()
  for (const f of files) {
    // `blankComments`, NOT the raw source, and NOT `stripComments`.
    //
    // WHY IT MUST BE STRIPPED AT ALL: this sweep decides whether a table has a
    // reader with no writer. A §1 TOMBSTONE — the comment naming a survivor that
    // the orphan doctrine REQUIRES when a read is re-pointed — contains the very
    // `.from("x").select(…)` text it retired. Read raw, the tombstone counts as a
    // live reader, so a table correctly moved OFF becomes a "NEW writer-less
    // read" and the sweep accuses the repo of the thing the comment records
    // having fixed. lib/listing-health/health-scorer.ts:207 is exactly that: a
    // JSDoc block explaining that OPEN_HOUSE is now scored off
    // `open_house_events`, quoting the old query verbatim.
    //
    // WHY `blankComments` SPECIFICALLY: this scanner is POSITION-DEPENDENT — it
    // slices a 160-char window from `m.index` to decide whether the verb beside a
    // `.from()` is a write or a read. `stripComments` REMOVES bytes and would
    // shift every subsequent offset, pulling unrelated code into that window and
    // silently reclassifying reads as writes. `blankComments` overwrites comment
    // bodies with spaces, so every offset is preserved (CLAUDE.md §2 names which
    // helper each case wants; this is the match-index case). scanFromCalls adds `blankStrings` on top, for the same
    // position-preserving reason: a specimen quoted in a string is not a call site either.
    //
    // A WRITE IS THE VERB ON THIS `.from()` — NOT ANY WRITE VERB NEARBY (wave 155). The verb was looked for anywhere in the
    // 160-character window, so `.from("title_company_users").select(…).single()` followed by an insert into ANOTHER table on the
    // next statement counted as a writer of title_company_users. That table has no writer anywhere — app code, trigger or
    // database function, 0 rows live — and the gate of the whole title portal reads it; the sweep reported it clean until a
    // lane moved the neighboring insert. supabase-js writes are always `.from(t).insert|upsert|update|delete(`, so the verb
    // must be the FIRST call on the chain (whitespace and a line break allowed). Measured on the same tree: 718 tables have
    // a writer by either rule — the bleed credited exactly one table, and it is now visible. Controls: isWriteOnFrom below.
    for (const c of scanFromCalls(readFileSync(f, "utf8"))) {
      if (c.writes) writers.add(c.table)
      if (c.reads) {
        const set = readers.get(c.table) ?? new Set<string>()
        set.add(f.replace(process.cwd() + "/", ""))
        readers.set(c.table, set)
      }
    }
  }

  // CONTROLS for the writer rule (CLAUDE.md §2 — an absence finder must still see what it was written for).
  const controls: Array<[string, boolean]> = [
    ["a write chained on its own .from() is a writer (same line)", isWriteOnFrom(`.insert({ a: 1 })`)],
    ["…and across a line break", isWriteOnFrom(`\n      .update({ a: 1 })\n      .eq("id", id)`)],
    ["POSITIVE CONTROL: a .select() chain is NOT a writer because the NEXT statement inserts into another table", !isWriteOnFrom(`.select("company_name").eq("id", x).single()\n  const { error } = await supabase.from("client_portal_messages").insert({`)],
    ["a read-back after a write (.insert(…).select()) is still a writer", isWriteOnFrom(`.insert(row).select("id").single()`)],
    // The string-specimen rule (scanFromCalls). Each specimen line is the shape that went red on 2026-12-08.
    ["SPECIMEN: a .from('t')…select(…) quoted inside a string is NOT a reader", !scanFromCalls(`const w = { what: "reads every .from('t')...select('...rel(...)...') chain" }`).some((c) => c.table === "t")],
    ["POSITIVE CONTROL: the same text as CODE is a reader", scanFromCalls(`await db.from('t').select('id')`).some((c) => c.table === "t" && c.reads)],
    ["a real read whose table is a template literal is still seen", scanFromCalls("await db.from(`deals`).select(`id`)").some((c) => c.table === "deals" && c.reads)],
    ["a real read inside a template interpolation is still seen", scanFromCalls("const q = `x ${await db.from(\"inner_t\").select(\"id\")}`").some((c) => c.table === "inner_t" && c.reads)],
    ["a quoted \".insert(\" beside a real read does not make it a writer", scanFromCalls(`await db.from("r_t").select("x") /* */; const s = ".from(\\"r_t\\").insert("`).every((c) => c.table !== "r_t" || !c.writes)],
    ["a real write is still a writer after the string blanking", scanFromCalls(`await db.from("w_t").insert({ note: "a .select( inside a value" })`).some((c) => c.table === "w_t" && c.writes)],
  ]
  const badControls = controls.filter(([, ok]) => !ok).map(([n]) => n)
  if (badControls.length) { console.error(`✗ writer-rule control(s) failed: ${badControls.join(" | ")}`); process.exit(1) }

  const offenders = [...readers.keys()]
    .filter((t) => !writers.has(t) && !SEEDED_REFERENCE.has(t) && !DB_VIEWS.has(t) && !(t in VARIABLE_TABLE_WRITERS) && !(t in DB_FUNCTION_WRITERS) && !(t in DB_TRIGGER_WRITERS && triggerWriterProved(DB_TRIGGER_WRITERS[t])))
    .sort()

  if (process.env.GUARD_WRITE_BASELINE === "1") {
    writeFileSync(BASELINE, JSON.stringify(offenders, null, 2) + "\n")
    console.log(`⚙ wrote baseline: ${offenders.length} writer-less reads (burn-down list)`)
  }
  const baseline = new Set<string>(existsSync(BASELINE) ? JSON.parse(readFileSync(BASELINE, "utf8")) : [])
  const fresh = offenders.filter((t) => !baseline.has(t))
  const fixed = [...baseline].filter((t) => !offenders.includes(t))

  console.log("══════════════════════════════════════════════════")
  console.log(" PASS 16 — writer-less read sweep (dead features wearing working queries)")
  console.log("══════════════════════════════════════════════════")
  console.log(` reads over ${readers.size} tables · ${writers.size} tables have runtime writers`)
  console.log(` writer-less reads: ${offenders.length} (baseline ${baseline.size}, burn-down)`)
  for (const t of offenders.slice(0, 100)) {
    const mark = baseline.has(t) ? "·" : "✗ NEW"
    console.log(`  ${mark} ${t} ← ${[...(readers.get(t) ?? [])].slice(0, 2).join(", ")}`)
  }
  if (fixed.length > 0) console.log(` ↘ ${fixed.length} baseline entries now have writers — tighten with GUARD_WRITE_BASELINE=1`)
  if (fresh.length > 0) {
    console.log(` ✗ ${fresh.length} NEW writer-less read(s): ${fresh.join(", ")}`)
    console.log("   Give each a verdict: build the writer, repoint the read, or delete the dead surface.")
    process.exit(1)
  }
  // POSITIVE CONTROL for the trigger exemption: a trigger name no migration creates is NOT proved — the finder still rejects.
  if (triggerWriterProved("no_such_trigger_zz9 (control)")) {
    console.log(" ✗ the trigger-writer finder accepted a trigger that does not exist — the exemption proves nothing")
    process.exit(1)
  }
  console.log(" ✅ no NEW writer-less reads")
}

main()
