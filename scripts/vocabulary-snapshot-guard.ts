#!/usr/bin/env tsx
/**
 * scripts/vocabulary-snapshot-guard.ts   (npm run test:vocabulary-snapshot) — pure, no DB.
 * ─────────────────────────────────────────────────────────────────────────────
 * THE SNAPSHOT MUST NOT ROT.
 *
 * scripts/check-vocabularies.ts is the contract every vocabulary guard in this
 * repo compares source literals against. Its header says "GENERATED from the live
 * database" — but there is no generator: it cannot be regenerated in CI, because
 * regenerating it needs database credentials CI does not have. It was produced
 * once, by hand, through the Supabase MCP.
 *
 * That is a live hazard. Widen a CHECK in a migration, forget the snapshot, and
 * every guard built on it keeps validating against yesterday's contract —
 * reporting a literal as impossible when the database now accepts it, or worse,
 * accepting one it no longer does. The whole vocabulary ratchet quietly becomes
 * a lie, and nothing goes red.
 *
 * WHAT THIS GUARD DOES. It never touches the database. A migration that widens a
 * CHECK *declares* the new vocabulary in SQL, in the repo — so the migration file
 * itself is the second source of truth. This parses the ARRAY[...] out of every
 * `ADD CONSTRAINT … CHECK (col = ANY (ARRAY[…]))` in supabase/migrations, keeps
 * the LAST declaration per (table, column) — later migrations supersede earlier
 * ones — and asserts the snapshot agrees with it.
 *
 * m290 (adding 'zoom' to platform_credentials.platform) is exactly the case this
 * exists to catch: the migration and the snapshot must move together.
 *
 * THE BASELINE. Some columns were altered outside the migrations directory
 * (earlier eras of this project applied SQL directly), so their newest migration
 * declaration is genuinely older than the live CHECK. Those pairs are baselined:
 * a NEW disagreement fails CI, and reconciling an old one shrinks the list.
 * Run UPDATE_VOCAB_SNAPSHOT_BASELINE=1 after deliberately reconciling.
 *
 * THE SECOND CAUSE, DOCUMENTED BECAUSE ONE ENTRY NOW HAS IT AND THE FIRST
 * SENTENCE WOULD HAVE MISDESCRIBED IT. The paragraph above describes a migration
 * OLDER than the live CHECK. A disagreement can also run the other way: a
 * migration that is CORRECT, WRITTEN, and DELIBERATELY NOT APPLIED because it is
 * waiting on a decision only the owner can make. The guard cannot tell the two
 * apart — both are "the file and the database disagree" — but they retire
 * differently, and filing one under the other's rationale would leave a false
 * note beside a real number:
 *
 *   · cause 1 retires by RECONCILING (regenerate the cache; the DB was right)
 *   · cause 2 retires by APPLYING (run the migration; the FILE was right)
 *
 *   RETIRED 2026-08-31 — contacts.contact_persona, the cause-2 entry this
 *   paragraph existed for. It retired by a THIRD route neither cause listed: a
 *   SUCCESSOR migration. m589 (APPLIED) put the CHECK on the live column with
 *   the owner's ruling resolved ("investor is a persona and not a contact
 *   type" — fourteen values), m531's residue rows were normalised along the
 *   way, and the regenerated snapshot agrees with m589 — so the disagreement
 *   dissolved rather than being reconciled or applied as originally framed.
 *   Kept here because the two-cause taxonomy above is incomplete without it.
 *
 * BASELINED 2026-08-31, cause 1 — users.platform_role. Visible only since the
 * parser learned the IN(…) spelling (036 was invisible before that): 036
 * declares ('superadmin','ai_isa_system'), the live CHECK holds five —
 * 'admin', 'marketing' and 'support' are the platform-staff tiers (the same
 * trio platform_role_capability_overrides.role enforces) and were widened onto
 * the column outside the migrations directory. The DB is right; the snapshot
 * carries all five; the newest in-repo declaration is simply older than the
 * live constraint. Retires the day a migration re-declares the five-member
 * list.
 *
 * BASELINED 2026-10-18, cause 2 — users.user_type. m782 (wave 142, lane 142A) is
 * the OWNER's SQL-editor file: it re-declares users_user_type_check WITHOUT
 * 'superadmin' (the dead legacy platform marker — 0 live rows; platform staff
 * live in platform_role since m780) and the Supabase MCP holds the DROP
 * CONSTRAINT for the owner. The FILE is right; the live CHECK (and the snapshot)
 * still carry fourteen values. Retires by APPLYING: once the owner runs m782 the
 * integrator regenerates scripts/check-vocabularies.ts (thirteen values) and this
 * entry dissolves. Entered by hand, not by UPDATE_VOCAB_SNAPSHOT_BASELINE=1.
 * DISSOLVED 2026-10-26 (wave 144): m782 was applied live on 2026-10-19 and the
 * cache regenerated in wave 144 carries thirteen values, so the guard reported
 * the entry reconciled; removed from the baseline by hand, as this note requires.
 *
 * RETIRED DECLARATIONS (wave 144): m847 moved brokerage_required_documents
 * .contract_subtype / .representation from a CHECK onto a trigger and DROPPED
 * both CHECKs. The parser now applies `DROP CONSTRAINT` (see declarationHistory),
 * so a deliberately retired vocabulary is not owed to the snapshot — and a drop
 * that is written but not applied is reported in the other direction.
 *
 * BASELINED 2026-12-08, cause 2 (wave 159, integrator) — two OWNER SQL PACKETS, each WRITTEN and NOT APPLIED, each listed in
 * docs/operations/WAVE159-OWNER-SQL-PACKETS.md with its own regenerate-the-cache step:
 *   · marketing_assets.approval_status — m1372 (Packet 9, lane 159S) adds 'draft', the column's own DEFAULT, which the live CHECK
 *     refuses today. The FILE is right; the live CHECK (and the snapshot) hold pending / approved / rejected.
 *   · platform_contract_templates.contract_type — m1353 (Packet 7, lane 159L) gives the ten subscriber legal documents their own
 *     approval types; the owner runs it only after counsel approves the documents' words.
 * Both retire by APPLYING: once the owner runs a packet, the integrator regenerates scripts/check-vocabularies.ts and the entry
 * dissolves (the guard then reports it reconciled and it is removed by hand, as above). Entered by hand, not by
 * UPDATE_VOCAB_SNAPSHOT_BASELINE=1.
 *
 * BASELINED 2026-12-23, cause 2 (wave 159 Dec 22–23, the integrator merging lane SP) — one OWNER SQL PACKET, WRITTEN and held:
 *   · business_card_scans.routed_entity_type — m1590 (Packet 73) adds 'partner'. The code writes 'none' and names the partner in
 *     extracted_data until a follow-up change writes the typed column, so the packet is held; the FILE is right. It retires by
 *     APPLYING, like the two above. Entered by hand.
 *   In the same edit the two entries this guard reported RECONCILED were removed by hand, as the note above requires:
 *   marketing_assets.approval_status (m1372, applied in round QZ and the cache regenerated) and offers.esign_provider (m672).
 *   8 − 2 + 1 = 7.
 *
 * DO NOT re-run UPDATE_VOCAB_SNAPSHOT_BASELINE=1 to absorb a cause-2 entry
 * without recording it here. A baseline that cannot tell "we accepted this" from
 * "we have not done this yet" is a list of things nobody will ever look at again.
 */
import { readFileSync, writeFileSync, existsSync, readdirSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { CHECK_VOCABULARIES } from "./check-vocabularies"
import { stripSqlComments } from "./strip-sql-comments"
export { stripSqlComments }

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const MIGRATIONS = join(root, "supabase", "migrations")
const BASELINE_PATH = join(root, "scripts", "vocabulary-snapshot-baseline.json")

let pass = 0, fail = 0
const fails: string[] = []
const check = (n: string, c: boolean, d?: string) => {
  if (c) { pass++; console.log(`  ✓ ${n}`) }
  else { fail++; fails.push(n + (d ? ` — ${d}` : "")); console.log(`  ✗ ${n}${d ? ` — ${d}` : ""}`) }
}

export interface CheckDeclaration {
  table: string
  column: string
  values: string[]
  migration: string
  /** The constraint's own name — what a later `DROP CONSTRAINT` retires it by. */
  constraint: string
  /** Position in the stripped SQL, so a drop and a re-add in ONE migration apply in document order. */
  index: number
}
/** `ALTER TABLE t DROP CONSTRAINT [IF EXISTS] name` — the statement that RETIRES a declaration. */
export interface ConstraintDrop {
  table: string
  constraint: string
  migration: string
  index: number
}

/**
 * Strip SQL comments so a commented-out CHECK is never parsed as a declaration.
 *
 * WAS `.replace(/^[ \t]*--.*$/gm, "")` — anchored to the START of a line, so a
 * TRAILING comment survived:
 *
 *     \'solo_agent\'::text,   -- solo tier: the tenant\'s one agent
 *
 * The apostrophe in "tenant\'s" then acted as a string delimiter for the ARRAY
 * parser, which extracted `::text -- team cascade, s one agent` as a VALUE and
 * reported a migration/snapshot disagreement that did not exist. The guard\'s own
 * self-test used a trailing comment with NO apostrophe, so it passed and gave
 * false confidence.
 *
 * That is the third time this session a parser here has been broken by a legal
 * comment containing a character the parser treats as syntax (the TS block-first
 * stripper, the template-literal masker, now this). Regexes cannot decide it —
 * whether `--` opens a comment depends on whether you are inside a string, and
 * whether a quote opens a string depends on whether you are inside a comment. So
 * this is one left-to-right scan that tracks the state, including the `$$` dollar
 * quoting every `do $$ … $$` migration block in this repo uses.
 */

/**
 * PURE — every `ADD CONSTRAINT … CHECK (<col> = ANY (ARRAY[…]))` AND every
 * `ADD CONSTRAINT … CHECK (<col> IN (…))` in one migration, with the table
 * resolved from the nearest preceding ALTER TABLE.
 *
 * THE IN(…) FORM IS NOT OPTIONAL. Postgres itself normalises `col IN ('a','b')`
 * to `col = ANY (ARRAY['a','b'])` — they are the SAME declaration — but this
 * parser only knew the ANY spelling, so any migration written in the IN spelling
 * was INVISIBLE to it. The failure that exposed it (2026-08-31): m589 and m591
 * widened contact_persona/persona to fourteen values using `IN (…)`; the parser
 * skipped both files, kept m531/m294 as the "latest" declarations, and accused
 * the freshly-regenerated snapshot of drift ("extra [investor]") — a §2 guard
 * blind to the code it judges, going red BECAUSE the work was done correctly.
 * Twenty-six migrations in this repo use the IN spelling.
 *
 * AND THE SCAN IS BOUNDED TO THE CHECK'S OWN PARENTHESES. The first draft of
 * the IN widening searched lazily forward from `CHECK (` with no bound, so an
 * `ADD CONSTRAINT … CHECK (…)` whose body contained neither form let the scan
 * run PAST the closing paren into unrelated SQL — m484's `conname in ('…')`
 * (a pg_constraint verification query inside a DO block) and m573's inline
 * `check (status in ('posted','received','void'))` on a CREATE TABLE both got
 * reported as ALTER-TABLE vocabulary declarations for the wrong table. The
 * parser now extracts the balanced paren group after CHECK (quote-aware) and
 * searches only inside it.
 *
 * Known residuals: (1) the IN value list inside a CHECK is read up to the
 * expression's own parens, so a vocabulary VALUE containing a close-paren
 * would still truncate — no CHECK vocabulary in this repo has one, and the
 * positive controls below would fail the day one appears. (2) Inline
 * `check (col in (…))` column constraints on CREATE TABLE are OUT OF SCOPE by
 * design — this guard reads ALTER TABLE … ADD CONSTRAINT declarations, the
 * form every vocabulary migration here uses; a new table's inline vocabulary
 * reaches the snapshot through regeneration, not through this parser.
 */
/** Balanced paren group starting at sql[open] === "(", respecting '…' strings. */
function balancedParen(sql: string, open: number): string | null {
  let depth = 0, inString = false
  for (let i = open; i < sql.length; i++) {
    const ch = sql[i]
    if (inString) {
      if (ch === "'") {
        if (sql[i + 1] === "'") { i++; continue } // escaped '' stays inside the string
        inString = false
      }
      continue
    }
    if (ch === "'") inString = true
    else if (ch === "(") depth++
    else if (ch === ")") { depth--; if (depth === 0) return sql.slice(open + 1, i) }
  }
  return null
}
export function parseCheckDeclarations(rawSql: string, migration: string): CheckDeclaration[] {
  const sql = stripSqlComments(rawSql)
  const out: CheckDeclaration[] = []
  // Walk ALTER TABLE statements so a file touching several tables attributes
  // each CHECK to the right one.
  const alters = [...sql.matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?["]?(\w+)["]?/gi)]
  for (let i = 0; i < alters.length; i++) {
    const table = alters[i][1]
    const start = alters[i].index! + alters[i][0].length
    const end = i + 1 < alters.length ? alters[i + 1].index! : sql.length
    const body = sql.slice(start, end)
    for (const m of body.matchAll(/ADD\s+CONSTRAINT\s+["]?(\w+)["]?\s+CHECK\s*(?=\()/gi)) {
      const expr = balancedParen(body, m.index! + m[0].length)
      if (expr === null) continue
      const constraint = m[1]
      const index = start + m.index!
      // A CHECK declares a vocabulary only when its WHOLE expression is the
      // membership test, optionally prefixed by `col IS NULL OR`. Matching the
      // membership test anywhere INSIDE the expression mis-read m498's compound
      // coherence constraint — `… OR (status IN ('pending','active') AND
      // price_basis = 'list_price' …)` — as a later, narrower re-declaration of
      // cma_comparables.status, and accused the snapshot of the very value
      // ('closed') the real vocabulary CHECK two statements earlier declares.
      // Conditional membership inside a compound expression constrains a
      // COMBINATION of columns; it does not declare what the column may hold.
      const hit = expr.match(
        /^\s*\(*\s*(?:["]?(\w+)["]?\s+IS\s+NULL\s*\)?\s+OR\s+\(*\s*)?["]?(\w+)["]?\s*(?:\)\s*)?(?:::\w+\s*)?(?:=\s*ANY\s*\(\s*ARRAY\s*\[([\s\S]*?)\]\s*(?:::\w+(?:\[\])?\s*)?\)|IN\s*\(([\s\S]*?)\))\s*\)*\s*$/i,
      )
      if (!hit) continue
      const column = hit[2]
      // The IS-NULL prefix, when present, must guard the SAME column — a
      // `a IS NULL OR b IN (…)` cross-column implication is not a vocabulary.
      if (hit[1] && hit[1].toLowerCase() !== column.toLowerCase()) continue
      const values = [...(hit[3] ?? hit[4]).matchAll(/'((?:[^']|'')*)'/g)].map((v) => v[1].replace(/''/g, "'"))
      if (values.length) out.push({ table, column, values, migration, constraint, index })
    }
  }
  return out
}

/** PURE — every `DROP CONSTRAINT [IF EXISTS] name` in one migration, attributed to its ALTER TABLE. */
export function parseConstraintDrops(rawSql: string, migration: string): ConstraintDrop[] {
  const sql = stripSqlComments(rawSql)
  const out: ConstraintDrop[] = []
  const alters = [...sql.matchAll(/ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?["]?(\w+)["]?/gi)]
  for (let i = 0; i < alters.length; i++) {
    const table = alters[i][1]
    const start = alters[i].index! + alters[i][0].length
    const end = i + 1 < alters.length ? alters[i + 1].index! : sql.length
    const body = sql.slice(start, end)
    for (const m of body.matchAll(/DROP\s+CONSTRAINT\s+(?:IF\s+EXISTS\s+)?["]?(\w+)["]?/gi)) {
      out.push({ table, constraint: m[1], migration, index: start + m.index! })
    }
  }
  return out
}

/**
 * PURE — the declarations in force (last wins, keyed table.column, migrations in
 * name order, statements in document order) and the ones a LATER `DROP
 * CONSTRAINT` retired. A dropped declaration is not owed to the snapshot: m847
 * (wave 144) moved brokerage_required_documents.contract_subtype / .representation
 * from a CHECK onto the brd_vocabulary_admission trigger, dropped both CHECKs, and
 * the regenerated snapshot rightly lost them — this guard then accused the live
 * database of missing a vocabulary that a migration had deliberately retired.
 * The retired set is kept so the OTHER direction still shows: a drop that was
 * written and not applied leaves the CHECK in the snapshot.
 */
export function declarationHistory(files: Array<{ name: string; sql: string }>): {
  latest: Map<string, CheckDeclaration>
  retired: Map<string, { decl: CheckDeclaration; droppedIn: string }>
} {
  const latest = new Map<string, CheckDeclaration>()
  const retired = new Map<string, { decl: CheckDeclaration; droppedIn: string }>()
  // APPLIED ORDER BEATS NAME ORDER WHEN BOTH FILES SAY SO (wave 151). Name order is the default because most files carry no
  // date — but two files that BOTH carry a line-1 `APPLIED LIVE <date>` stamp say which one the database ran LAST, and that
  // one is in force. Wave 151's lanes were numbered m955–m986, BELOW wave 150's m99x: m966 (applied 2026-11-09) re-declared
  // listing_media_photo_source_check after m993 (applied 2026-11-06), and name order read m993's older two-value list as
  // the one in force — accusing the live three-value CHECK of an extra value. Only a strictly EARLIER stamped date yields;
  // an unstamped file, or a tie, keeps name order exactly as before.
  // THE RECOGNISER READS EVERY LINE-1 STAMP THE TREE USES (§2): `── APPLIED LIVE <date>` (waves 149–158) and the owner-packet
  // stamp `OWNER APPROVED AND APPLIED <date>` (scripts/packet-register.ts APPROVAL; wave 159 round QZ, 2026-12-16). Reading only
  // the first spelling put m1361 (applied 2026-12-16: contacts.contact_type narrowed to four) BEHIND m935 (applied 2026-11-03,
  // eight values) — "m1361" sorts before "m935" by name — so the guard accused the live four-value CHECK of missing the four
  // values m1361 removed on purpose.
  const appliedOn = new Map<string, string>()
  for (const f of files) {
    const m = /^--\s*(?:── APPLIED LIVE|OWNER APPROVED AND APPLIED) (\d{4}-\d{2}-\d{2})/.exec(f.sql)
    if (m) appliedOn.set(f.name, m[1])
  }
  const appliedBefore = (a: string, b: string) => { const da = appliedOn.get(a), db = appliedOn.get(b); return !!da && !!db && da < db }
  for (const f of [...files].sort(migrationOrder)) {
    const events: Array<{ at: number; add?: CheckDeclaration; drop?: ConstraintDrop }> = [
      ...parseCheckDeclarations(f.sql, f.name).map((d) => ({ at: d.index, add: d })),
      ...parseConstraintDrops(f.sql, f.name).map((d) => ({ at: d.index, drop: d })),
    ].sort((a, b) => a.at - b.at)
    for (const e of events) {
      if (e.add) {
        const key = `${e.add.table}.${e.add.column}`
        const held = latest.get(key)
        if (held && appliedBefore(f.name, held.migration)) continue // this file ran BEFORE the one already in force
        latest.set(key, e.add)
        retired.delete(key)
        continue
      }
      const drop = e.drop!
      for (const [key, d] of latest) {
        if (appliedBefore(f.name, d.migration)) continue // a drop that ran before the declaration it names cannot retire it
        if (d.table.toLowerCase() === drop.table.toLowerCase() && d.constraint.toLowerCase() === drop.constraint.toLowerCase()) {
          latest.delete(key)
          retired.set(key, { decl: d, droppedIn: drop.migration })
        }
      }
    }
  }
  return { latest, retired }
}

/**
 * PURE — the order migrations were WRITTEN in: by their m-NUMBER, not by their name as a string. Name order held while every
 * file was m1–m999; from m1000 on it put every four-digit file BEFORE every m2xx–m9xx file ("m1361" < "m539" as strings), so an
 * older unstamped re-declaration (m539, m563, m593, m595 for contacts.contact_type) silently outranked a newer one (m1361,
 * applied live 2026-12-16), and the guard accused the live CHECK of missing the values the newer migration removed. Files
 * that carry no m-number (the 0xx legacy files) keep name order and come first, exactly as they did. A suffix letter (m531a)
 * follows its number.
 */
export function migrationOrder(a: { name: string }, b: { name: string }): number {
  const ma = /^m(\d+)([a-z]*)/.exec(a.name), mb = /^m(\d+)([a-z]*)/.exec(b.name)
  if (ma && mb) return Number(ma[1]) - Number(mb[1]) || ma[2].localeCompare(mb[2], "en") || a.name.localeCompare(b.name, "en")
  return a.name.localeCompare(b.name, "en")
}

/** PURE — last declaration wins, keyed table.column, over migrations in number order (drops retire). */
export function latestDeclarations(files: Array<{ name: string; sql: string }>): Map<string, CheckDeclaration> {
  return declarationHistory(files).latest
}

/** PURE — set difference both ways, sorted. */
export function compareVocabularies(declared: string[], snapshot: string[]) {
  const d = new Set(declared), s = new Set(snapshot)
  return {
    missingFromSnapshot: [...d].filter((v) => !s.has(v)).sort(),
    extraInSnapshot: [...s].filter((v) => !d.has(v)).sort(),
  }
}

console.log("══════════════════════════════════════════════════")
console.log(" Vocabulary snapshot guard (migrations vs the snapshot)")
console.log("══════════════════════════════════════════════════")

console.log("\n[pure — the SQL parser]")
{
  const sql = `
    ALTER TABLE public.widgets DROP CONSTRAINT IF EXISTS widgets_kind_check;
    ALTER TABLE public.widgets
      ADD CONSTRAINT widgets_kind_check CHECK (
        kind = ANY (ARRAY['alpha', 'beta',  -- a trailing comment with the tenant's apostrophe
          'gamma'])
      );
    ALTER TABLE public.gadgets
      ADD CONSTRAINT gadgets_size_check CHECK (size = ANY (ARRAY['s','m']));
  `
  const decls = parseCheckDeclarations(sql, "m999.sql")
  check("finds both declarations", decls.length === 2)
  check("attributes each CHECK to its own ALTER TABLE",
    decls[0]?.table === "widgets" && decls[1]?.table === "gadgets")
  check("reads the column name", decls[0]?.column === "kind")
  check("reads a multi-line array with an inline comment in it",
    JSON.stringify(decls[0]?.values) === JSON.stringify(["alpha", "beta", "gamma"]))
  check("a commented-out CHECK is not a declaration",
    parseCheckDeclarations("-- ALTER TABLE public.x ADD CONSTRAINT c CHECK (y = ANY (ARRAY['z']))", "m.sql").length === 0)

  // The IN(…) spelling — the form m589/m591 used and this parser was blind to.
  const inForm = parseCheckDeclarations(`
    ALTER TABLE public.contacts
      ADD CONSTRAINT contacts_contact_persona_check
      CHECK (contact_persona IS NULL OR contact_persona IN (
        'first_time', 'investor', 'other'
      ));
  `, "m589.sql")
  check("reads the IN(…) form, through an IS NULL OR prefix",
    inForm.length === 1 && inForm[0].table === "contacts" && inForm[0].column === "contact_persona" &&
    JSON.stringify(inForm[0].values) === JSON.stringify(["first_time", "investor", "other"]))
  check("a NOT IN exclusion list is not a vocabulary declaration",
    parseCheckDeclarations(
      `ALTER TABLE public.x ADD CONSTRAINT c CHECK (y NOT IN ('banned','words'))`, "m.sql").length === 0)
  // The m484/m573 shape: an IN list AFTER the CHECK's closing paren (a DO-block
  // verification query, an inline CREATE TABLE check) must not be attributed to
  // the ALTER TABLE. This is the bounded-scan control.
  check("SQL after the CHECK's closing paren is not scanned",
    parseCheckDeclarations(`
      ALTER TABLE public.x ADD CONSTRAINT c CHECK (y > 0);
      do $$ begin
        perform 1 from pg_constraint where conname in ('c_check','d_check');
      end $$;
    `, "m.sql").length === 0)
  const mixed = latestDeclarations([
    { name: "m001.sql", sql: `ALTER TABLE public.widgets ADD CONSTRAINT c CHECK (kind = ANY (ARRAY['a']))` },
    { name: "m002.sql", sql: `ALTER TABLE public.widgets ADD CONSTRAINT c CHECK (kind IN ('a','b'))` },
  ])
  check("a later IN-form migration supersedes an earlier ANY-form one",
    JSON.stringify(mixed.get("widgets.kind")?.values) === JSON.stringify(["a", "b"]))

  const later = latestDeclarations([
    { name: "m002.sql", sql: `ALTER TABLE public.widgets ADD CONSTRAINT c CHECK (kind = ANY (ARRAY['a','b']))` },
    { name: "m001.sql", sql: `ALTER TABLE public.widgets ADD CONSTRAINT c CHECK (kind = ANY (ARRAY['a']))` },
  ])
  check("a later migration supersedes an earlier one",
    JSON.stringify(later.get("widgets.kind")?.values) === JSON.stringify(["a", "b"]))

  // DROP CONSTRAINT retires (m847 moved two vocabularies onto a trigger) — and the
  // controls that keep a drop from retiring more than its own declaration.
  const add1 = { name: "m001.sql", sql: `ALTER TABLE public.widgets ADD CONSTRAINT widgets_kind_check CHECK (kind IN ('a'))` }
  const dropped = declarationHistory([add1,
    { name: "m002.sql", sql: `ALTER TABLE public.widgets DROP CONSTRAINT IF EXISTS widgets_kind_check;` }])
  check("a later DROP CONSTRAINT retires the declaration and records where",
    !dropped.latest.has("widgets.kind") && dropped.retired.get("widgets.kind")?.droppedIn === "m002.sql")
  const readded = declarationHistory([add1, { name: "m002.sql", sql: `
    ALTER TABLE public.widgets DROP CONSTRAINT IF EXISTS widgets_kind_check;
    ALTER TABLE public.widgets ADD CONSTRAINT widgets_kind_check CHECK (kind IN ('a','b'));` }])
  check("a drop-then-re-add in one migration keeps the re-added declaration",
    JSON.stringify(readded.latest.get("widgets.kind")?.values) === JSON.stringify(["a", "b"]) && !readded.retired.has("widgets.kind"))
  check("a DROP on another table or of another constraint name retires nothing",
    declarationHistory([add1, { name: "m002.sql", sql: `ALTER TABLE public.gadgets DROP CONSTRAINT widgets_kind_check;` }]).latest.has("widgets.kind")
    && declarationHistory([add1, { name: "m002.sql", sql: `ALTER TABLE public.widgets DROP CONSTRAINT widgets_other_check;` }]).latest.has("widgets.kind"))
  check("a commented-out DROP retires nothing",
    declarationHistory([add1, { name: "m002.sql", sql: `-- ALTER TABLE public.widgets DROP CONSTRAINT widgets_kind_check;` }]).latest.has("widgets.kind"))
  // APPLIED ORDER (wave 151): the m966-after-m993 inversion, and the controls that keep it from reordering anything else.
  const stamp = (d: string) => `-- ── APPLIED LIVE ${d} via Supabase MCP (project x) ──\n`
  const reDecl = (vals: string) => `ALTER TABLE public.widgets DROP CONSTRAINT IF EXISTS widgets_kind_check;\nALTER TABLE public.widgets ADD CONSTRAINT widgets_kind_check CHECK (kind IN (${vals}));`
  const inverted = declarationHistory([
    { name: "m993.sql", sql: stamp("2026-11-06") + reDecl("'a','b'") },
    { name: "m966.sql", sql: stamp("2026-11-09") + reDecl("'a','b','c'") },
  ])
  check("a lower-numbered file APPLIED LATER (both stamped) stays in force — its re-declaration is not undone by the name-later, applied-earlier file's DROP + ADD",
    JSON.stringify(inverted.latest.get("widgets.kind")?.values) === JSON.stringify(["a", "b", "c"]) && inverted.latest.get("widgets.kind")?.migration === "m966.sql" && !inverted.retired.has("widgets.kind"))
  const unstamped = declarationHistory([{ name: "m993.sql", sql: reDecl("'a','b'") }, { name: "m966.sql", sql: stamp("2026-11-09") + reDecl("'a','b','c'") }])
  const tied = declarationHistory([{ name: "m993.sql", sql: stamp("2026-11-09") + reDecl("'a','b'") }, { name: "m966.sql", sql: stamp("2026-11-09") + reDecl("'a','b','c'") }])
  check("migrations are ordered by m-NUMBER (m539 before m1361, m531a after m531, legacy 0xx first), never by name as a string",
    JSON.stringify(["m1361-z.sql", "m539-a.sql", "023-x.sql", "m531a-b.sql", "m531-c.sql"].map((name) => ({ name })).sort(migrationOrder).map((f) => f.name)) ===
      JSON.stringify(["023-x.sql", "m531-c.sql", "m531a-b.sql", "m539-a.sql", "m1361-z.sql"]))
  const fourDigit = declarationHistory([
    { name: "m1361.sql", sql: reDecl("'a','b'") },
    { name: "m539.sql", sql: reDecl("'a','b','c','d'") },
  ])
  check("an UNSTAMPED four-digit migration re-declaring a CHECK stays in force over an older three-digit one (number order, not name order)",
    fourDigit.latest.get("widgets.kind")?.migration === "m1361.sql")
  const ownerStamp = (d: string) => `-- OWNER APPROVED AND APPLIED ${d} via Supabase MCP (project x) by the integrator — ledger 1 x\n`
  const narrowed = declarationHistory([
    { name: "m1361.sql", sql: ownerStamp("2026-12-16") + reDecl("'a','b'") },
    { name: "m935.sql", sql: stamp("2026-11-03") + reDecl("'a','b','c','d'") },
  ])
  check("an owner-STAMPED packet (OWNER APPROVED AND APPLIED <date>) applied later stays in force over a name-later file applied earlier",
    JSON.stringify(narrowed.latest.get("widgets.kind")?.values) === JSON.stringify(["a", "b"]) && narrowed.latest.get("widgets.kind")?.migration === "m1361.sql")
  check("CONTROL: with ONE file unstamped, or a tie on the date, name order holds exactly as before (the name-later file wins)",
    unstamped.latest.get("widgets.kind")?.migration === "m993.sql" && tied.latest.get("widgets.kind")?.migration === "m993.sql")

  const cmp = compareVocabularies(["a", "b", "c"], ["a", "c", "d"])
  check("reports what the snapshot is missing", JSON.stringify(cmp.missingFromSnapshot) === JSON.stringify(["b"]))
  check("reports what the snapshot has too much of", JSON.stringify(cmp.extraInSnapshot) === JSON.stringify(["d"]))
}

console.log("\n[repo — every migration-declared vocabulary vs the snapshot]")
const files = existsSync(MIGRATIONS)
  ? readdirSync(MIGRATIONS).filter((f) => f.endsWith(".sql"))
      .map((name) => ({ name, sql: readFileSync(join(MIGRATIONS, name), "utf8") }))
  : []
const { latest: declared, retired } = declarationHistory(files)
console.log(`  · ${files.length} migrations · ${declared.size} table.column vocabularies declared in SQL · ${retired.size} retired by a later DROP CONSTRAINT`)

// Debug affordance: dump the attribution map so a parser change can be diffed
// key-by-key instead of judged from the count alone (§2: a count that moves is
// the finding — this shows WHICH keys moved).
if (process.env.VOCAB_DECLS_OUT) {
  writeFileSync(process.env.VOCAB_DECLS_OUT,
    [...declared.entries()].sort().map(([k, d]) => `${k} <- ${d.migration}`).join("\n") + "\n")
}

const disagreements: string[] = []
for (const [key, decl] of [...declared.entries()].sort()) {
  const snapshot = CHECK_VOCABULARIES[decl.table]?.[decl.column]
  if (!snapshot) { disagreements.push(`${key} (absent from snapshot, declared in ${decl.migration})`); continue }
  const { missingFromSnapshot, extraInSnapshot } = compareVocabularies(decl.values, snapshot)
  if (missingFromSnapshot.length || extraInSnapshot.length) {
    disagreements.push(
      `${key} (${decl.migration}: snapshot missing [${missingFromSnapshot.join(", ")}]` +
      `, extra [${extraInSnapshot.join(", ")}])`,
    )
  }
}
// The other direction for a RETIRED declaration: a DROP that was written and not
// applied leaves the CHECK in the snapshot (files are not the database).
for (const [key, { decl, droppedIn }] of [...retired.entries()].sort()) {
  if (CHECK_VOCABULARIES[decl.table]?.[decl.column]) {
    disagreements.push(`${key} (dropped in ${droppedIn}, still in snapshot — the drop was not applied)`)
  }
}

const baseline: string[] = existsSync(BASELINE_PATH) ? JSON.parse(readFileSync(BASELINE_PATH, "utf8")) : []

if (process.env.UPDATE_VOCAB_SNAPSHOT_BASELINE === "1") {
  writeFileSync(BASELINE_PATH, JSON.stringify(disagreements.sort(), null, 2) + "\n")
  console.log(`  · baseline rewritten with ${disagreements.length} entries`)
  process.exit(0)
}

const known = new Set(baseline)
const fresh = disagreements.filter((d) => !known.has(d))
const reconciled = baseline.filter((b) => !disagreements.includes(b))

check(`no NEW migration/snapshot disagreement (${baseline.length} baselined)`,
  fresh.length === 0, fresh.slice(0, 5).join(" | "))
check(`the disagreement list only shrinks (${reconciled.length} reconciled since the baseline)`, true)
// §2: a count that moves is the finding — name what dissolved, so a reconciliation
// can be told from a parser that went blind.
for (const r of reconciled) console.log(`    · reconciled: ${r}`)

// The migration this guard was written for.
{
  const zoom = declared.get("platform_credentials.platform")
  check("m290's zoom widening is declared in a migration",
    !!zoom && zoom.values.includes("zoom"))
  check("…and the snapshot agrees",
    (CHECK_VOCABULARIES.platform_credentials?.platform ?? []).includes("zoom"))
}

console.log("\n──────────────────────────────────────────────────")
console.log(` RESULT: ${pass} passed, ${fail} failed`)
if (fail > 0) {
  console.log(" ✗ Failures:")
  for (const f of fails) console.log(`   - ${f}`)
  console.log(" ❌ VOCAB_SNAPSHOT_FAIL — a migration changed a CHECK; re-sync scripts/check-vocabularies.ts")
  process.exit(1)
}
console.log(" ✅ VOCAB_SNAPSHOT_PASS — the snapshot still matches what the migrations declare")
