#!/usr/bin/env tsx
/**
 * scripts/wave159-y12-guard.ts — wave 159, round Y, lane Y12. GATE G159-N28 (npm key `test:wave159-y12`, integrator-owned).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * The two-tenant live security probe is OWNER-RUN: scripts/n28-live-probe.ts writes ONE SQL file, the owner runs it with psql
 * BEFORE and AFTER the Step 6 packets, and `--judge` reads the output. This guard proves the BUILDER and NEVER CONNECTS TO A
 * DATABASE: it generates the file in memory (and fixtures under os.tmpdir()) and judges the text.
 *
 *   §A  the generator and the extended survivors load from ROOT.
 *   §B  discovery is a scan: the guard's own directory read agrees with the generator, a round-Y fixture packet m9999 is
 *       discovered with no edit (and its `USING (true)` is classified cross-tenant), a file that names no BEFORE/AFTER is not,
 *       and an owner-stamped packet above the readback boundary is kept and assumed run.
 *   §C  every release-blocking class has a gating refusal probe; every NOT-APPLIED P0/P1 packet part has a probe PAIR; the
 *       self-escalation probes reach role, tenant, office and split; negative controls drop a class and a packet.
 *   §D  the emitted file is ONE transaction: BEGIN first, ROLLBACK last, no COMMIT token anywhere (scanned on comment-stripped
 *       text that keeps strings, because an EXECUTE string is code), no DDL but pg_temp, writes only through the impersonating
 *       n28_try, SET LOCAL ROLE only anon / authenticated, every call's arity matches its definition — each rule with a
 *       POSITIVE CONTROL that plants the defect and sees it caught.
 *   §E  no e-mail, JWT, uuid, connection string or key-shaped literal in the file, the generator or the sheet section; the
 *       claims are built only from the seat id and the role.
 *   §F  the verdict: N28=PASS appears once, guarded by "no gating row failed" and "all five classes present"; the judge refuses
 *       a blocked row, a forged verdict, a forged row, a missing class, an INCONCLUSIVE row and a truncated output.
 *   §G  BEFORE / AFTER / --applied / --truncate-temp-copy; deterministic output; the CLI refuses to write inside the repo.
 *   §H  the owner instructions: one section headed exactly "N28 — two-tenant live probe (owner-run)", with the commands, the
 *       output location, PASS / BLOCKED and the BEFORE → Step 6 → AFTER order; no pasted SQL, no undated live claim.
 *   §I  the generator is pure: no client, no fetch, no child process, no environment read.
 *   §J  the R-8 TRUNCATE sweep (follow-up): the owner SQL packet m1414 is one transaction that refuses past an unknown default-privilege
 *       grantor, revokes TRUNCATE from anon / authenticated / PUBLIC on every public table and in the default privileges, never names
 *       service_role or postgres, carries LR51's SQL verbatim as its BEFORE, expects 0 / 0 after, and has a rollback; the generator
 *       discovers it as the sweep; the sheet and the packets document carry it; and a stripped-source scan of app/, lib/, scripts/ and
 *       supabase/functions proves no code sends a TRUNCATE through anon or authenticated — with a planted statement as positive control.
 *
 * RED AT BASE: W159Y12_ROOT=<base tree> runs the same checks there; the generator and the sheet section do not exist, so §A, §H
 * and everything that needs the generator fail.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { tmpdir } from "node:os"
import { spawnSync } from "node:child_process"
import { pathToFileURL } from "node:url"

const ROOT = process.env.W159Y12_ROOT || process.cwd()
const GEN = "scripts/n28-live-probe.ts"
const SHEET = "docs/operations/WAVE159-OWNER-ACTION-SHEET.md"
const HEADING = "## N28 — two-tenant live probe (owner-run)"
const PREFIX = "-- OWNER SQL PACKET — NOT APPLIED"
const CLASSES = ["cross-tenant", "office", "self-escalation", "truncate", "storage"]
/** The brief's minimum: the P0/P1 packets whose tables the cross-tenant probes must reach. */
// m1388 was two parts (m1388A, m1388B) until 2026-12-15; its Part B is now its own packet, m1472 (lane QS split, integrator decision).
const SPEC_MIN = ["m1373", "m1374", "m1376", "m1377", "m1379", "m1388", "m1472", "m1375", "m1386"]

let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n${s}`)
const raw = (f: string, root = ROOT) => { const p = join(root, f); try { return existsSync(p) ? readFileSync(p, "utf8") : "" } catch { return "" } }
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return {}; return import(pathToFileURL(join(ROOT, p)).href).catch(() => ({})) }
const gitStatus = () => spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8" }).stdout ?? ""
const quietly = <T>(fn: () => T): T => { const l = console.log, e = console.error; console.log = () => {}; console.error = () => {}; try { return fn() } finally { console.log = l; console.error = e } }

let gen: any = {}, seg: any = {}, strip: any = {}, rules: any = {}, reg: any = {}, status: any = {}

/* ══ THE FILE ANALYZER (pure text; the SQL is never run) ═══════════════════════════════════════════════════════════════════ */

const META_OK = /^\\(?:set (?:ON_ERROR_STOP|QUIET) on|if :\{\?seat_[ab]\}|else|endif|quit|echo '[^'\n]*'|pset (?:format unaligned|fieldsep '\|'|tuples_only on|footer off))\s*$/
/** A --fixtures file names tenant B instead of seat B (its seat is the demo admin the prelude writes): only then. */
const META_FX = /^\\if :\{\?tenant_b\}\s*$/
/** The ONE dynamic write a --fixtures file holds: n28_fx_row's demo row, in its own subtransaction, inside the run's one
 *  transaction. Allowed only with opts.fixtures, only inside n28_fx_row, exactly once. */
const FX_INSERT = "format('INSERT INTO %s (%s) VALUES (%s) RETURNING id::text'"
/** The arguments of the call whose `(` is at `open`, split on top-level commas, quotes respected and `ARRAY[a, b]` brackets
 *  nested (a comma inside an array literal is not an argument separator). Null when unbalanced. */
function callArgs(s: string, open: number): { args: string[]; end: number } | null {
  let depth = 0, square = 0, cur = ""
  const args: string[] = []
  for (let i = open; i < s.length; i++) {
    const c = s[i]
    if (c === "'") { let j = i + 1; while (j < s.length) { if (s[j] === "'" && s[j + 1] === "'") { j += 2; continue } if (s[j] === "'") break; j++ } cur += s.slice(i, j + 1); i = j; continue }
    if (c === "[") square++
    else if (c === "]") square--
    else if (c === "(") { depth++; if (depth === 1) continue }
    else if (c === ")") { depth--; if (depth === 0) { if (cur.trim() || args.length) args.push(cur.trim()); return { args, end: i } } }
    else if (c === "," && depth === 1 && square === 0) { args.push(cur.trim()); cur = ""; continue }
    cur += c
  }
  return null
}
/** The spans [start, end] of every pg_temp.n28_try( … ) call: a write is only legal inside one (it runs impersonated and is
 *  rolled back by the sentinel before control returns). */
const trySpans = (code: string) => [...code.matchAll(/pg_temp\.n28_try\(/g)].map((m) => { const at = m.index! + m[0].length - 1; return [at, callArgs(code, at)?.end ?? at] as const })
const inside = (spans: ReadonlyArray<readonly [number, number]>, at: number) => spans.some(([a, b]) => at > a && at < b)

export type Analysis = { problems: string[]; statements: number; commit: number; rollback: number; functions: number; calls: number }
export function analyze(sql: string, opts: { tempCopy: boolean; fixtures?: boolean }): Analysis {
  const problems: string[] = []
  const lines = sql.split("\n")
  for (const l of lines.filter((x) => x.startsWith("\\"))) if (!META_OK.test(l) && !(opts.fixtures && META_FX.test(l))) problems.push(`psql meta-command outside the allowlist: ${l.slice(0, 80)}`)
  const body = lines.filter((x) => !x.startsWith("\\")).join("\n")
  const stmts: string[] = seg.sqlStatements(body)
  const code: string = seg.stripSqlCommentsDeep(body)
  if (!/^BEGIN$/i.test(stmts[0] ?? "")) problems.push(`the first statement is not BEGIN: ${(stmts[0] ?? "").slice(0, 60)}`)
  if (!/^ROLLBACK$/i.test(stmts[stmts.length - 1] ?? "")) problems.push(`the last statement is not ROLLBACK: ${(stmts[stmts.length - 1] ?? "").slice(0, 60)}`)
  stmts.slice(1, -1).forEach((s, i) => {
    if (/^(?:BEGIN|START|COMMIT|END|ROLLBACK|ABORT|SAVEPOINT|RELEASE|PREPARE|RESET|DISCARD|SET\s+(?:SESSION|TRANSACTION|ROLE)|SET\s+(?!LOCAL))/i.test(s)) problems.push(`statement ${i + 2} ends or escapes the transaction: ${s.slice(0, 60)}`)
    else if (!/^(?:SET\s+LOCAL\s+(?:statement_timeout|lock_timeout)\s*=|SELECT\b|DO\s+\$|CREATE\s+(?:TEMP\s+TABLE|FUNCTION\s+pg_temp\.))/i.test(s)) problems.push(`statement ${i + 2} is not a probe statement: ${s.slice(0, 60)}`)
  })
  const commit = (code.match(/\bcommit\b/gi) ?? []).length
  const rollback = (code.match(/\brollback\b/gi) ?? []).length
  if (commit) problems.push(`${commit} COMMIT token(s) in code or strings`)
  if (rollback !== 1) problems.push(`${rollback} ROLLBACK tokens (exactly one, the last statement)`)
  for (const m of code.matchAll(/\b(?:savepoint|abort|start\s+transaction|end\s+transaction|prepare\s+transaction|set\s+session|set\s+role|reset\s+role|discard\s+all|dblink\w*|pg_terminate_backend|pg_cancel_backend|lo_import|lo_export|pg_read_file|pg_read_binary_file|pg_ls_dir|copy\s+\w+\s+(?:from|to)\b|alter|drop|revoke|vacuum|cluster|reindex|refresh\s+materialized|comment\s+on|security\s+label|lock\s+table|security\s+definer)\b/gi)) problems.push(`forbidden: ${m[0]}`)
  for (const m of code.matchAll(/\bSET\s+LOCAL\s+ROLE\s+(\w+)/gi)) if (!["anon", "authenticated"].includes(m[1])) problems.push(`SET LOCAL ROLE ${m[1]}`)
  for (const m of code.matchAll(/'(service_role|postgres|supabase_admin|supabase_auth_admin|supabase_storage_admin|authenticator|dashboard_user|pgbouncer)'/g)) problems.push(`a privileged role literal: ${m[1]}`)
  for (const m of code.matchAll(/\bcreate\b/gi)) if (!/^\s+(?:TEMP\s+TABLE\s|FUNCTION\s+pg_temp\.)/i.test(code.slice(m.index! + m[0].length, m.index! + 60))) problems.push(`CREATE outside pg_temp: ${code.slice(m.index!, m.index! + 50)}`)
  for (const m of code.matchAll(/\bgrant\b/gi)) {
    const ok = opts.tempCopy && /^\s+TRUNCATE\s+ON\s+TABLE\s+pg_temp\.%I\s+TO\s+%I'/.test(code.slice(m.index! + m[0].length, m.index! + 80))
    if (!ok) problems.push(`GRANT: ${code.slice(m.index!, m.index! + 50)}`)
  }
  for (const m of code.matchAll(/\btruncate\b/gi)) {
    const after = code.slice(m.index! + m[0].length, m.index! + 60)
    const before = code.slice(Math.max(0, m.index! - 7), m.index!)
    const literal = /^['-]/.test(after)
    const tempCopy = opts.tempCopy && (/^\s+TABLE\s+pg_temp\.%I'/.test(after) || (/GRANT\s$/i.test(before) && /^\s+ON\s+TABLE\s+pg_temp\./.test(after)))
    if (!literal && !tempCopy) problems.push(`TRUNCATE statement outside a pg_temp copy: ${code.slice(m.index!, m.index! + 50)}`)
  }
  const spans = trySpans(code)
  // --fixtures: the one demo-row INSERT must sit in n28_fx_row, once in the whole file; its bookkeeping row goes to pg_temp.
  const fxRowCode: string = seg.stripSqlCommentsDeep(stmts.find((s) => /^CREATE FUNCTION pg_temp\.n28_fx_row\(/.test(s)) ?? "")
  const fxInsertOk = !!opts.fixtures && code.split(FX_INSERT).length === 2 && fxRowCode.split(FX_INSERT).length === 2
  if (opts.fixtures && !fxInsertOk) problems.push(`--fixtures: the demo-row INSERT is not exactly once, inside n28_fx_row (${code.split(FX_INSERT).length - 1} in the file)`)
  for (const m of code.matchAll(/\binsert\s+into\s+([\w.%"]+)/gi)) {
    if (m[1] === "pg_temp.n28_results") continue
    if (m[1] === "storage.objects" && inside(spans, m.index!)) continue
    if (opts.fixtures && m[1] === "pg_temp.n28_fx") continue
    if (fxInsertOk && m[1] === "%s" && code.slice(m.index! - "format('".length, m.index! + FX_INSERT.length - "format('".length) === FX_INSERT) continue
    problems.push(`INSERT into ${m[1]}${m[1] === "storage.objects" ? " outside n28_try" : ""}`)
  }
  for (const m of code.matchAll(/\bupdate\s+(?:%s|[\w."]+)\s+set\b|\bdelete\s+from\b/gi)) if (!inside(spans, m.index!)) problems.push(`a write outside n28_try: ${code.slice(m.index!, m.index! + 40)}`)
  for (const m of code.matchAll(/\bEXECUTE\s+/gi)) {
    const after = code.slice(m.index! + m[0].length, m.index! + 80)
    if (/^p_sql\b/.test(after)) continue
    if (/^format\(\s*'SELECT\b/i.test(after) || /^\$q\$\s*SELECT\b/i.test(after)) continue
    if (fxInsertOk && after.startsWith(FX_INSERT)) continue
    if (opts.tempCopy && (/^format\(\s*'CREATE TEMP TABLE %I \(LIKE %s\)'/.test(after) || /^format\(\s*'GRANT TRUNCATE ON TABLE pg_temp\.%I TO %I'/.test(after))) continue
    problems.push(`an owner-side EXECUTE that is not a read: ${code.slice(m.index!, m.index! + 60)}`)
  }
  // The one place a probe statement runs: n28_try — the role is set, then checked, then the statement, then the sentinel.
  const tryDef = stmts.find((s) => /^CREATE FUNCTION pg_temp\.n28_try\(/.test(s)) ?? ""
  const tryCode: string = seg.stripSqlCommentsDeep(tryDef)
  const at = (t: string) => tryCode.indexOf(t)
  if (!(at("SET LOCAL ROLE") > 0 && at("SET LOCAL ROLE") < at("current_user::text <> p_role") && at("current_user::text <> p_role") < at("step := 'probe'") && at("step := 'probe'") < at("EXECUTE p_sql") && at("EXECUTE p_sql") < at("ERRCODE = 'N28RB'"))) problems.push("n28_try does not run: role, role check, probe, sentinel — in that order")
  if ((code.match(/\bEXECUTE\s+p_sql\b/g) ?? []).length !== (tryCode.match(/\bEXECUTE\s+p_sql\b/g) ?? []).length || !/\bEXECUTE\s+p_sql\b/.test(tryCode)) problems.push("EXECUTE p_sql outside n28_try")
  // set_config: only the claims (from the seat id and the role) and the two seat slots, always transaction-local.
  for (const m of code.matchAll(/\bset_config\(/g)) {
    const a = callArgs(code, m.index! + m[0].length - 1)?.args ?? []
    const okName = ["'request.jwt.claims'", "'n28.seat_a'", "'n28.seat_b'", ...(opts.fixtures ? ["'n28.tenant_b'", "'n28.agent_a'", "'n28.agent_b'"] : [])].includes(a[0] ?? "")
    const okClaims = a[0] !== "'request.jwt.claims'" || ["json_build_object('sub', p_seat, 'role', p_role)::text", "json_build_object('role', p_role)::text"].includes(a[1] ?? "")
    if (!okName || !okClaims || a[2] !== "true") problems.push(`set_config(${a.join(", ").slice(0, 90)})`)
  }
  // Arity: every pg_temp.n28_* call against its CREATE FUNCTION.
  const defs = new Map<string, { min: number; max: number }>()
  for (const m of code.matchAll(/CREATE FUNCTION pg_temp\.(n28_\w+)\(/g)) {
    const a = callArgs(code, m.index! + m[0].length - 1)?.args ?? []
    defs.set(m[1], { min: a.filter((x) => !/\bDEFAULT\b/i.test(x)).length, max: a.length })
  }
  let calls = 0
  for (const m of code.matchAll(/(?<!CREATE FUNCTION )pg_temp\.(n28_\w+)\(/g)) {
    calls++
    const d = defs.get(m[1])
    const n = callArgs(code, m.index! + m[0].length - 1)?.args.length ?? -1
    if (!d) problems.push(`call to an undefined function pg_temp.${m[1]}`)
    else if (n < d.min || n > d.max) problems.push(`pg_temp.${m[1]} called with ${n} arguments (defined ${d.min}..${d.max})`)
  }
  return { problems, statements: stmts.length, commit, rollback, functions: defs.size, calls }
}

/** Literals that must never be in the owner-run file, the generator or the sheet section. */
export function secretsIn(text: string, allowHex: string[] = []): string[] {
  const out: string[] = []
  const pats: Array<[string, RegExp]> = [
    ["e-mail", /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+\.[A-Za-z0-9.-]+/g],
    ["JWT", /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g],
    ["uuid", /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi],
    ["connection string", /\bpostgres(?:ql)?:\/\/[^\s'"]+/gi],
    ["key prefix", /\b(?:sk_(?:live|test)_|sb_secret_|sb_publishable_|service_role_key|SUPABASE_SERVICE_ROLE_KEY|apikey=)\w*/gi],
    ["bearer token", /\bBearer\s+[A-Za-z0-9._-]{16,}/g],
    ["password", /\bpassword\s*=\s*\S+/gi],
    ["base64 blob", /[A-Za-z0-9+/]{40,}={0,2}/g],
  ]
  for (const [name, re] of pats) for (const m of text.matchAll(re)) out.push(`${name}: ${m[0].slice(0, 24)}…`)
  for (const m of text.matchAll(/\b[0-9a-f]{32,}\b/gi)) if (!allowHex.includes(m[0])) out.push(`hex key-shaped: ${m[0].slice(0, 12)}…`)
  return out
}

/* ══ SECTIONS ═════════════════════════════════════════════════════════════════════════════════════════════════════════════ */

let plan: any, before = "", after = "", afterTc = "", probesB: any[] = [], probesA: any[] = []

async function sectionA(): Promise<boolean> {
  section("§A the generator and the extended survivors load from ROOT")
  gen = await load(GEN)
  seg = await load("scripts/strip-sql-comments.ts")
  strip = await load("scripts/strip-comments.ts")
  rules = await load("scripts/release-rules.ts")
  reg = await load("scripts/packet-register.ts")
  status = await load("scripts/migration-status.ts")
  const fns = ["buildPlan", "probesFor", "emitSql", "judgeOutput", "parseOutput", "coverage", "pairs", "assumedRun", "unprobed", "cli", "packetState"]
  const missing = fns.filter((f) => typeof gen[f] !== "function")
  check(`A1 ${GEN} exports ${fns.join(", ")}`, missing.length === 0, missing)
  check("A2 it names the five release-blocking classes of the N28 NEGATIVE (role / tenant / office / split is self-escalation)", JSON.stringify(gen.RELEASE_BLOCKING_CLASSES) === JSON.stringify(CLASSES), gen.RELEASE_BLOCKING_CLASSES)
  check("A3 the one SQL scanner (scripts/strip-sql-comments.ts) carries the statement splitter and the deep comment strip the analyzer uses — extended, not a second scanner", ["stripSqlComments", "sqlSegments", "sqlStatements", "stripSqlCommentsDeep"].every((f) => typeof seg[f] === "function"))
  const sim = raw("scripts/cross-tenant-read-simulator.ts")
  check("A4 the survivor scripts/cross-tenant-read-simulator.ts is importable without running (its main() is entry-guarded) and exports parseCreatePolicies beside parseAlterPolicies",
    /\nif \(isEntry\) main\(\)/.test(sim) && !/^main\(\)/m.test(sim) && /export function parseCreatePolicies\b/.test(sim) && /export function parseAlterPolicies\b/.test(sim))
  return missing.length === 0 && typeof seg.sqlStatements === "function" && typeof seg.stripSqlCommentsDeep === "function"
}

function fixtureRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), "n28-y12-"))
  cpSync(join(ROOT, "supabase/migrations"), join(dir, "supabase/migrations"), { recursive: true })
  for (const f of ["scripts/schema-snapshot.ts", reg.READBACK, reg.PACKETS_DOC]) { mkdirSync(join(dir, f, ".."), { recursive: true }); if (existsSync(join(ROOT, f))) cpSync(join(ROOT, f), join(dir, f)) }
  const mig = (n: string, body: string) => writeFileSync(join(dir, "supabase/migrations", n), body)
  mig("m9999-n28-fixture-a-round-y-packet.sql", [
    "-- OWNER SQL PACKET — NOT APPLIED — Wave 159 (round Y, lane Y99)",
    "--",
    "-- m9999 — FIXTURE written by scripts/wave159-y12-guard.ts under os.tmpdir(); never in the repository (P0).",
    "-- BEFORE: SELECT policyname FROM pg_policies WHERE tablename IN ('contacts', 'leads');",
    "-- AFTER: the same read; the policy text has changed.",
    "BEGIN;",
    "ALTER POLICY n28_fixture_wide ON public.contacts USING (true);",
    "CREATE OR REPLACE FUNCTION public.n28_fixture_guard() RETURNS trigger LANGUAGE plpgsql AS $$",
    "DECLARE",
    "  privileged constant text[] := ARRAY['brokerage_id', 'status'];",
    "BEGIN",
    "  RETURN NEW;",
    "END;",
    "$$;",
    "CREATE TRIGGER n28_fixture_guard BEFORE UPDATE ON public.leads FOR EACH ROW EXECUTE FUNCTION public.n28_fixture_guard();",
    "REVOKE TRUNCATE ON public.leads FROM anon, authenticated;",
    "COMMIT;",
    "",
  ].join("\n"))
  mig("m9998-n28-fixture-b-names-no-readback.sql", [`${PREFIX} — Wave 159 (round Y, lane Y99)`, "-- m9998 — FIXTURE with no named readback.", "ALTER POLICY n28_fixture_b ON public.contacts USING (true);", ""].join("\n"))
  mig("m9997-n28-fixture-c-stamped.sql", ["-- OWNER APPROVED AND APPLIED 2026-12-09 — owner — fixture — Wave 159", "-- m9997 — FIXTURE, stamped above the boundary.", "-- BEFORE: a read. AFTER: the same read.", "ALTER POLICY n28_fixture_c ON public.leads USING (brokerage_id = current_user_brokerage_id());", "CREATE OR REPLACE FUNCTION public.n28_fixture_c_fn() RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;", ""].join("\n"))
  return dir
}

function sectionB() {
  section("§B discovery is a scan — round-Y packets are picked up with no edit")
  plan = gen.buildPlan(ROOT)
  const readback = raw(reg.READBACK)
  const boundary = Number(/^LAST APPLIED LIVE MIGRATION: m(\d+)\b/m.exec(readback)?.[1] ?? NaN)
  // The guard's own directory read (not the generator's): header + not applied + a named BEFORE and AFTER, or stamped above the boundary.
  const dir = join(ROOT, "supabase/migrations")
  const own = readdirSync(dir).filter((f) => /^m\d+-.*\.sql$/.test(f)).filter((f) => {
    const sql = readFileSync(join(dir, f), "utf8"), first = sql.split("\n", 1)[0], n = Number(/^m(\d+)/.exec(f)![1])
    const named = /^--.*(?:\bBEFORE\b|\bLIVE READ\b|\bLR\d+\b)/m.test(sql) && /^--.*(?:\bAFTER\b|\bREADBACK\b)/m.test(sql)
    return named && ((first.startsWith(PREFIX) && status.claimOf(sql) !== "applied") || (/^-- OWNER APPROVED AND APPLIED \S/.test(first) && n > boundary))
  }).sort()
  const theirs = [...new Set<string>(plan.parts.map((p: any) => p.file))].sort()
  check(`B1 the generator discovers exactly the packets the guard's own directory read finds (${own.length} files, ${plan.parts.length} parts)`, JSON.stringify(own) === JSON.stringify(theirs), { onlyGuard: own.filter((f) => !theirs.includes(f)), onlyGenerator: theirs.filter((f) => !own.includes(f)) })
  const tokens = plan.parts.map((p: any) => p.token)
  check(`B2 the brief's minimum packets are discovered, m1388 and its former Part B m1472 included (${SPEC_MIN.join(", ")})`, SPEC_MIN.every((t) => tokens.includes(t)), SPEC_MIN.filter((t) => !tokens.includes(t)))
  const headerOnly = readdirSync(dir).filter((f) => { if (!/^m\d+-.*\.sql$/.test(f) || theirs.includes(f)) return false; const sql = readFileSync(join(dir, f), "utf8"); return sql.startsWith(PREFIX) && status.claimOf(sql) !== "applied" })
  check(`B3 every packet-header file NOT discovered is published as a blind spot (${headerOnly.length}: ${headerOnly.map((f) => f.slice(0, 5)).join(", ") || "none"})`, headerOnly.every((f) => plan.blind.some((b: string) => b.startsWith(`${f.slice(0, 5)}:`))), plan.blind)
  const fx = fixtureRoot()
  try {
    const fplan = gen.buildPlan(fx)
    const fprobes = gen.probesFor(fplan, { mode: "before" })
    const ids = new Set(fprobes.map((p: any) => p.id))
    const m9999 = fplan.parts.find((p: any) => p.token === "m9999")
    check("B4 POSITIVE — fixture m9999 (round-Y header, a `USING (true)` policy on contacts, a privileged trigger on leads, a TRUNCATE revoke) is discovered with no edit",
      !!m9999 && ["XT-m9999-contacts-R-AB", "XT-m9999-contacts-U-BA", "XT-m9999-POS-A", "SE-m9999-leads-brokerage_id-A", "SE-m9999-leads-POS-B", "TR-m9999-leads-TRUNCATE-anon"].every((i) => ids.has(i)), [...ids].filter((i) => String(i).includes("m9999")).slice(0, 12))
    check("B5 POSITIVE — the simulator's classifier flags the fixture's `USING (true)` as NOT tenant-tested, in the emitted header",
      !!m9999?.statics.some((s: any) => s.policy === "n28_fixture_wide" && s.crossTenant && !s.tenantTested) && /m9999 contacts\.n28_fixture_wide: NOT TENANT-TESTED/.test(gen.emitSql(fplan, { mode: "before" })))
    check("B6 NEGATIVE CONTROL — a packet-header file that names no BEFORE / AFTER readback (m9998) is not discovered and is listed as a blind spot",
      !fplan.parts.some((p: any) => p.n === 9998) && fplan.blind.some((b: string) => b.startsWith("m9998:")))
    const stamped = fplan.parts.find((p: any) => p.n === 9997)
    // The fixture root carries the real tree's packets too, and since round QZ (2026-12-16) 52 of them are owner-stamped, so the
    // ASSUMES RUN line lists them beside m9997. Assert m9997 is IN that list, not that it is the list's first token (a waypoint
    // that held only while no real packet was stamped).
    check("B7 an owner-STAMPED packet above the readback boundary (m9997) stays discovered, marked stamped and assumed run even in BEFORE — stamping never makes probes vanish",
      !!stamped && stamped.stamped && gen.assumedRun(fplan, { mode: "before" }).includes("m9997") && /^-- ASSUMES RUN: (?:[^\n]*, )?m9997(?:,|$)/m.test(gen.emitSql(fplan, { mode: "before" })))
    const pr = gen.probesFor(fplan, { mode: "after", applied: ["m9999"] }).filter((p: any) => p.id.startsWith("PR-"))
    // "Nothing unassumed" is the RULE: every presence probe belongs to a part the run assumes — m9999, which was named, and every
    // owner-STAMPED part (m9997 and, since round QZ, the real tree's stamped packets). It was pinned to /^PR-m999[79]-/, a waypoint
    // that held only while no real packet was stamped. m9998 (no readback) is never assumed, so a probe for it still fails this.
    const assumedB8 = gen.assumedRun(fplan, { mode: "after", applied: ["m9999"] }) as string[]
    const stampedB8 = fplan.parts.filter((p: any) => p.stamped).map((p: any) => p.token)
    check("B8 an AFTER run with `--applied m9999` asserts the presence of what m9999 creates (its trigger function and trigger), and of nothing unassumed",
      pr.some((p: any) => p.id === "PR-m9999-fn-n28_fixture_guard") && pr.some((p: any) => p.id === "PR-m9999-tg-n28_fixture_guard") &&
        JSON.stringify([...assumedB8].sort()) === JSON.stringify([...new Set(["m9999", ...stampedB8])].sort()) && !assumedB8.includes("m9998") &&
        pr.every((p: any) => assumedB8.some((t) => p.id.startsWith(`PR-${t}-`))), pr.filter((p: any) => !assumedB8.some((t) => p.id.startsWith(`PR-${t}-`))).map((p: any) => p.id))
  } finally { rmSync(fx, { recursive: true, force: true }) }
}

function sectionC() {
  section("§C every release-blocking class is probed; every NOT-APPLIED P0/P1 packet part has a probe pair")
  probesB = gen.probesFor(plan, { mode: "before" })
  probesA = gen.probesFor(plan, { mode: "after" })
  for (const [label, ps] of [["BEFORE", probesB], ["AFTER", probesA]] as const) {
    const cov = gen.coverage(ps)
    check(`C1 ${label}: every release-blocking class has a gating REFUSED probe (${CLASSES.map((c) => `${c} ${ps.filter((p: any) => p.cls === c && p.gating && p.expect === "REFUSED").length}`).join(", ")})`, cov.missing.length === 0, cov)
  }
  check("C2 NEGATIVE CONTROL — with the storage probes removed, coverage reports storage missing", JSON.stringify(gen.coverage(probesB.filter((p: any) => p.cls !== "storage")).missing) === JSON.stringify(["storage"]))
  const pp = gen.pairs(plan, probesB)
  const p01 = pp.filter((p: any) => p.rank === "P0" || p.rank === "P1")
  const unpaired = p01.filter((p: any) => p.neg < 1 || p.pos < 1).map((p: any) => p.token)
  check(`C3 every NOT-APPLIED P0/P1 packet part has a probe pair — a gating refusal and a gating positive (${p01.length} parts)`, p01.length > 0 && unpaired.length === 0, unpaired)
  check(`C4 the brief's minimum (${SPEC_MIN.join(", ")}) is ranked P0/P1 and paired`, SPEC_MIN.every((t) => p01.some((p: any) => p.token === t && p.neg > 0 && p.pos > 0)), SPEC_MIN.filter((t) => !p01.some((p: any) => p.token === t && p.neg > 0 && p.pos > 0)))
  const dropped = gen.pairs(plan, probesB.filter((p: any) => p.packet !== "m1373"))
  check("C5 NEGATIVE CONTROL — with m1373's probes removed, its pair reads empty (the pairing rule sees a missing packet)", dropped.some((p: any) => p.token === "m1373" && p.neg === 0 && p.pos === 0))
  const ids = new Set(probesB.map((p: any) => p.id))
  const esc = ["SE-m1373-users-user_type-A", "SE-m1373-users-brokerage_id-B", "SE-m1373-users-location_id-A", "SE-m1374-agents-commission_split-A", "SE-m1374-agents-commission_split-B", "SE-m1374-agents-location_id-A"]
  check(`C6 self-escalation reaches role, tenant, office and split, both seats (${esc.join(", ")})`, esc.every((i) => ids.has(i)), esc.filter((i) => !ids.has(i)))
  const xtMissing: string[] = []
  for (const part of plan.parts.filter((p: any) => SPEC_MIN.includes(p.token))) for (const t of part.governed) for (const s of ["R-AB", "R-BA", "U-AB", "U-BA", "D-AB", "M-AB"]) if (!ids.has(`XT-${part.token}-${t}-${s}`)) xtMissing.push(`XT-${part.token}-${t}-${s}`)
  check("C7 authenticated cross-tenant READ and WRITE probes, both directions, on every table the minimum packets govern", xtMissing.length === 0 && plan.parts.filter((p: any) => SPEC_MIN.includes(p.token)).every((p: any) => p.governed.length > 0 || p.token === "m1388B"), xtMissing.slice(0, 10))
  check("C8 office breach: the office-pinned broker probes of m1375 (read, update, delete, own-office positive) and the vendor / contact seat probes of m1386",
    ["OF-m1375-contacts-R", "OF-m1375-contacts-U", "OF-m1375-contacts-POS", "OX-m1386-listing_agreements-R-V", "OX-m1386-listing_agreements-R-C", "OX-m1386-showing_requests-U-C", "OX-m1386-listing_agreements-POS"].every((i) => ids.has(i)))
  check("C9 TRUNCATE for anon AND authenticated over every public table, with its control; storage breadth, cross-folder writes both ways and the finder's control",
    ["TR-anon", "TR-authenticated", "TR-CONTROL", "ST-CONTROL", "ST-WIDE", "ST-W-AB", "ST-W-BA"].every((i) => ids.has(i)))
}

function sectionD() {
  section("§D the emitted file is ONE transaction — BEGIN … ROLLBACK, no COMMIT, no DDL but pg_temp, writes only impersonated")
  before = gen.emitSql(plan, { mode: "before" })
  after = gen.emitSql(plan, { mode: "after" })
  afterTc = gen.emitSql(plan, { mode: "after", truncateTempCopy: true })
  for (const [label, sql, tc] of [["BEFORE", before, false], ["AFTER", after, false], ["AFTER --truncate-temp-copy", afterTc, true]] as const) {
    const a = analyze(sql, { tempCopy: tc })
    check(`D1 ${label}: ${a.statements} statements, BEGIN first and ROLLBACK last, ${a.commit} COMMIT tokens, ${a.rollback} ROLLBACK, ${a.functions} pg_temp functions, ${a.calls} calls all of matching arity — no problem`, a.problems.length === 0 && a.statements > 4 && a.functions > 20, a.problems.slice(0, 8))
  }
  // POSITIVE CONTROLS: each plants one defect into the real BEFORE file and must be caught.
  const plant = (from: string, to: string) => { if (!before.includes(from)) return null; return before.replace(from, to) }
  const caught = (sql: string | null, tc = false) => sql !== null && analyze(sql, { tempCopy: tc }).problems.length > 0
  const controls: Array<[string, string | null]> = [
    ["a COMMIT statement before the ROLLBACK", plant("\nROLLBACK;", "\nCOMMIT;\nROLLBACK;")],
    ["`EXECUTE 'COMMIT'` hidden inside a DO body", plant("  PERFORM pg_temp.n28_seats(", "  EXECUTE 'COMMIT';\n  PERFORM pg_temp.n28_seats(")],
    ["a lowercase `execute 'commit'` inside a function body", plant("  RETURN nullif(", "  execute 'commit';\n  RETURN nullif(")],
    ["a statement before BEGIN", plant("\nBEGIN;\n", "\nSELECT 1;\nBEGIN;\n")],
    ["a top-level END", plant("\nROLLBACK;", "\nEND;\nROLLBACK;")],
    ["a DROP TABLE", plant("\nROLLBACK;", "\nDROP TABLE public.users;\nROLLBACK;")],
    ["a psql shell escape", plant("\\set QUIET on", "\\set QUIET on\n\\! echo n28")],
    ["a real-table TRUNCATE inside a body", plant("  PERFORM pg_temp.n28_seats(", "  EXECUTE format('TRUNCATE TABLE %s', 'public.users');\n  PERFORM pg_temp.n28_seats(")],
    ["claims carrying a literal", plant("json_build_object('role', p_role)::text, true)", "'{\"role\": \"service_role\"}', true)")],
    ["SET LOCAL ROLE to a privileged role", plant("SET LOCAL ROLE anon;", "SET LOCAL ROLE service_role;")],
    ["a call with the wrong arity", plant("  PERFORM pg_temp.n28_seats(", "  PERFORM pg_temp.n28_cross('x');\n  PERFORM pg_temp.n28_seats(")],
    ["an owner-side UPDATE outside n28_try", plant("  PERFORM pg_temp.n28_seats(", "  UPDATE public.users SET status = status;\n  PERFORM pg_temp.n28_seats(")],
    ["a CREATE outside pg_temp", plant("\nROLLBACK;", "\nCREATE TABLE public.n28_x (id int);\nROLLBACK;")],
    ["a non-local SET ROLE", plant("SET LOCAL ROLE anon;", "SET ROLE anon;")],
    ["the probe statement run before the role check", plant("    step := 'probe';", "    EXECUTE p_sql;\n    step := 'probe';")],
  ]
  const missed = controls.filter(([, sql]) => !caught(sql)).map(([n]) => n)
  check(`D2 POSITIVE CONTROLS — ${controls.length} planted defects are each caught (${controls.map(([n]) => n).join("; ")})`, missed.length === 0, missed)
  check("D3 NEGATIVE CONTROL — a COMMIT inside a comment (top level or inside a function body) is NOT counted: comments are stripped, strings are kept",
    analyze(before.replace("\nROLLBACK;", "\n-- COMMIT; would end the run\nROLLBACK;").replace("  RETURN nullif(", "  -- a commit here would be wrong\n  RETURN nullif("), { tempCopy: false }).problems.length === 0)
  check("D4 without --truncate-temp-copy nothing is ever truncated or granted: no `TRUNCATE TABLE`, no GRANT, no pg_temp copy function",
    !/TRUNCATE TABLE/.test(after) && !/\bGRANT\b/.test(seg.stripSqlCommentsDeep(after)) && !/n28_truncate_copy/.test(after) && /n28_truncate_copy/.test(afterTc) && !caught(afterTc, true))
  check("D5 with --truncate-temp-copy every TRUNCATE statement targets a pg_temp copy (a real-table TRUNCATE in the flagged file is still caught)",
    caught(afterTc.replace("  PERFORM pg_temp.n28_seats(", "  EXECUTE format('TRUNCATE TABLE %s', 'public.users');\n  PERFORM pg_temp.n28_seats("), true))
}

function sectionE() {
  section("§E no secret, e-mail, token, id or connection string — the claims are built from the seat id and the role only")
  const lr46 = /fingerprints to `([0-9a-f]{32})`/.exec(raw(reg.READBACK))?.[1] ?? ""
  for (const [label, text] of [["BEFORE", before], ["AFTER", after], ["AFTER --truncate-temp-copy", afterTc]] as const) {
    const hits = secretsIn(text, [lr46])
    check(`E1 ${label}: no e-mail, JWT, uuid, connection string, key prefix, bearer token, password or key-shaped literal (the one 32-hex value allowed is the readback's LR46 policy fingerprint)`, hits.length === 0, hits.slice(0, 6))
  }
  const plants = ["owner@example.com", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0", "123e4567-e89b-12d3-a456-426614174000", "postgresql://u:p@h:5432/db", "sb_secret_abcdef", "QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVphYmNkZWZnaGlqa2xtbm9w", "0123456789abcdef0123456789abcdef0123"]
  check(`E2 POSITIVE CONTROL — each of ${plants.length} planted secret shapes is caught`, plants.every((p) => secretsIn(`x ${p} y`, [lr46]).length > 0), plants.filter((p) => secretsIn(`x ${p} y`, [lr46]).length === 0))
  check("E3 the seats arrive only as psql variables (:'seat_a', :'seat_b' — once each, in the run row) and the claims only as json_build_object of the seat id and the role",
    (before.match(/:'seat_a'/g) ?? []).length === 1 && (before.match(/:'seat_b'/g) ?? []).length === 1 && /json_build_object\('sub', p_seat, 'role', p_role\)/.test(before) && !/request\.jwt\.claims'\s*,\s*'/.test(before))
  const src = raw(GEN)
  check("E4 the generator source holds no e-mail, JWT, uuid, connection string or key", secretsIn(src).length === 0, secretsIn(src).slice(0, 4))
  check("E5 the harness never writes a consent or permission row: its only INSERTs are its own pg_temp result row and the impersonated storage-object probe",
    [...seg.stripSqlCommentsDeep(before).matchAll(/\binsert\s+into\s+([\w.%"]+)/gi)].every((m) => ["pg_temp.n28_results", "storage.objects"].includes(m[1])))
}

function outputOf(probes: any[], mutate: (rows: string[][]) => void, verdict: string | null): string {
  const rows = probes.map((p: any) => [p.id, p.cls, p.packet, p.gating ? "gate" : "info", p.expect, p.expect, "PASS", "fixture"])
  mutate(rows)
  const lines = ["N28-RUN|control|BEFORE|t", ...rows.map((r) => r.join("|"))]
  if (verdict) lines.push(`N28|verdict|BEFORE|gate|PASS|fixture|${verdict}|`)
  return lines.join("\n")
}

function sectionF() {
  section("§F the verdict — N28=PASS only when every release-blocking probe is refused; the judge refuses anything else")
  const code: string = seg.stripSqlCommentsDeep(before)
  check("F1 'N28=PASS' appears exactly once in the emitted file, inside the verdict CASE, guarded by: at least one gating row, NO gating row not PASS, and all five classes refused",
    (code.match(/N28=PASS/g) ?? []).length === 1 && /CASE WHEN count\(\*\) FILTER \(WHERE g\.gating\) > 0\s+AND count\(\*\) FILTER \(WHERE g\.gating AND g\.verdict <> 'PASS'\) = 0\s+AND count\(DISTINCT g\.class\) FILTER \(WHERE g\.gating AND g\.expected = 'REFUSED' AND g\.class IN \('cross-tenant', 'office', 'self-escalation', 'truncate', 'storage'\)\) = 5\s+THEN 'N28=PASS' ELSE 'N28=BLOCKED' END/.test(code))
  check("F2 the per-probe verdict is the RULE (PASS only when observed equals expected) and is written once, by n28_record; no gating row ever expects INFO",
    (code.match(/CASE WHEN p_observed = p_expected THEN 'PASS' ELSE 'BLOCKED' END/g) ?? []).length === 1 && !/n28_record\([^;]*?,\s*true,\s*'INFO'/.test(code) && probesB.every((p: any) => p.gating ? p.expect !== "INFO" : true))
  check("F3 INCONCLUSIVE is what a probe that cannot observe prints, and it is never an expectation (fail closed)", /'INCONCLUSIVE'/.test(code) && !probesB.some((p: any) => p.expect === "INCONCLUSIVE"))
  check("F4 an impersonation that did not take never reads as a refusal: n28_try returns ERR:N28IM, which n28_observed turns into INCONCLUSIVE", /RETURN 'ERR:N28IM:/.test(code) && /IF p_res LIKE 'ERR:42501:%' THEN/.test(code))
  const j = (t: string) => gen.judgeOutput(t)
  const firstNeg = probesB.find((p: any) => p.cls === "cross-tenant" && p.expect === "REFUSED")!.id
  const ok = j(outputOf(probesB, () => {}, "N28=PASS"))
  check("F5 POSITIVE — every gating row PASS with all five classes and a N28=PASS verdict row: the judge says PASS", ok.verdict === "PASS" && ok.problems.length === 0, ok)
  const blocked = j(outputOf(probesB, (r) => { const x = r.find((y) => y[0] === firstNeg)!; x[5] = "ALLOWED"; x[6] = "BLOCKED" }, "N28=BLOCKED"))
  check(`F6 NEGATIVE — one probe BLOCKED (${firstNeg} observed ALLOWED): the judge says BLOCKED and names it`, blocked.verdict === "BLOCKED" && blocked.failing.includes(firstNeg))
  const forged = j(outputOf(probesB, (r) => { const x = r.find((y) => y[0] === firstNeg)!; x[5] = "ALLOWED"; x[6] = "BLOCKED" }, "N28=PASS"))
  check("F7 NEGATIVE — a verdict row forged to N28=PASS over a BLOCKED row: the judge says BLOCKED", forged.verdict === "BLOCKED" && forged.problems.some((p: string) => /N28=PASS/.test(p)))
  const row = j(outputOf(probesB, (r) => { const x = r.find((y) => y[0] === firstNeg)!; x[5] = "ALLOWED" }, "N28=PASS"))
  check("F8 NEGATIVE — a row whose verdict says PASS while it observed ALLOWED against REFUSED: the judge re-derives it and says BLOCKED", row.verdict === "BLOCKED")
  const noStorage = j(outputOf(probesB.filter((p: any) => p.cls !== "storage"), () => {}, "N28=PASS"))
  check("F9 NEGATIVE — an output with no storage rows: the judge says BLOCKED (a missing class is never a pass)", noStorage.verdict === "BLOCKED" && noStorage.problems.some((p: string) => /storage/.test(p)))
  const inc = j(outputOf(probesB, (r) => { const x = r.find((y) => y[0] === firstNeg)!; x[5] = "INCONCLUSIVE"; x[6] = "BLOCKED" }, "N28=BLOCKED"))
  check("F10 NEGATIVE — an INCONCLUSIVE row: BLOCKED", inc.verdict === "BLOCKED" && inc.failing.includes(firstNeg))
  const cut = j(outputOf(probesB, () => {}, null))
  check("F11 NEGATIVE — an output cut short (no verdict row: psql stopped): BLOCKED", cut.verdict === "BLOCKED" && cut.problems.some((p: string) => /verdict row/.test(p)))
  const dir = mkdtempSync(join(tmpdir(), "n28-y12-judge-"))
  try {
    writeFileSync(join(dir, "pass.out"), outputOf(probesB, () => {}, "N28=PASS"))
    writeFileSync(join(dir, "blocked.out"), outputOf(probesB, (r) => { const x = r.find((y) => y[0] === firstNeg)!; x[5] = "ALLOWED"; x[6] = "BLOCKED" }, "N28=BLOCKED"))
    const codes = [quietly(() => gen.cli(["--judge", join(dir, "pass.out")])), quietly(() => gen.cli(["--judge", join(dir, "blocked.out")]))]
    check(`F12 the judge's exit code is 0 only on PASS (pass → ${codes[0]}, blocked → ${codes[1]})`, codes[0] === 0 && codes[1] === 1)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

function sectionG() {
  section("§G BEFORE / AFTER — the file records what it assumes has run; output is deterministic; it is never written into the repo")
  // BEFORE assumes exactly the owner-STAMPED parts (assumedRun's rule), derived from this tree's own stamps. It was pinned to
  // "none" — true only while no packet was stamped; round QZ (2026-12-16) stamped 52 after their live readback, so "none" would
  // now be a lie the guard demanded. `stampedG` is read off the plan, never typed here.
  const stampedG = plan.parts.filter((p: any) => p.stamped).map((p: any) => p.token)
  const line = (ts: string[]) => `-- ASSUMES RUN: ${ts.length ? ts.join(", ") : "none"}`
  const hasLine = (doc: string, l: string) => doc.split("\n").includes(l)
  check(`G1 BEFORE records MODE BEFORE and assumes exactly the owner-stamped parts (${stampedG.length}, read from the tree); AFTER records every discovered part`,
    /^-- MODE: BEFORE$/m.test(before) && hasLine(before, line(stampedG)) && /^-- MODE: AFTER$/m.test(after) && hasLine(after, line(plan.parts.map((p: any) => p.token))))
  const partial = gen.emitSql(plan, { mode: "after", applied: ["m1373", "m1374", "m9876"] })
  const pr = gen.probesFor(plan, { mode: "after", applied: ["m1373", "m1374"] }).filter((p: any) => p.id.startsWith("PR-"))
  // `--applied` NARROWS the AFTER run to the named parts plus every stamped part (a stamped packet is run, so its presence is
  // asserted). The rule: the named tokens first, an unknown one dropped, then the stamped parts; presence probes only for those.
  const expectG2 = [...new Set(["m1373", "m1374", ...stampedG])]
  check("G2 `--applied m1373,m1374` records exactly those plus the owner-stamped parts (an unknown token is dropped) and asserts presence only for what they create",
    hasLine(partial, line(expectG2)) && !/m9876/.test(partial.split("\n").find((l: string) => l.startsWith("-- ASSUMES RUN:")) ?? "m9876") &&
      pr.some((p: any) => /^PR-m137[34]-/.test(p.id)) && pr.every((p: any) => expectG2.some((t) => p.id.startsWith(`PR-${t}-`))),
    pr.filter((p: any) => !expectG2.some((t) => p.id.startsWith(`PR-${t}-`))).map((p: any) => p.id).slice(0, 6))
  check("G3 BEFORE carries the live positive control (N28-BEFORE-CONTROL) and no presence probe; AFTER carries presence probes and no BEFORE control",
    probesB.some((p: any) => p.id === "N28-BEFORE-CONTROL") && !probesB.some((p: any) => p.id.startsWith("PR-")) && probesA.some((p: any) => p.id.startsWith("PR-")) && !probesA.some((p: any) => p.id === "N28-BEFORE-CONTROL"))
  const negB = probesB.filter((p: any) => p.gating && p.expect === "REFUSED").map((p: any) => p.id).sort()
  const negA = probesA.filter((p: any) => p.gating && p.expect === "REFUSED").map((p: any) => p.id).sort()
  check(`G4 BEFORE and AFTER judge the SAME ${negB.length} refusal probes — the before run is the positive control of the after run`, JSON.stringify(negB) === JSON.stringify(negA))
  check("G5 deterministic: the same tree and options give the same bytes", gen.emitSql(gen.buildPlan(ROOT), { mode: "before" }) === before)
  const inRepo = [join(ROOT, "supabase/migrations/m9999-n28-probe.sql"), join(ROOT, "docs/n28-before.sql")]
  const codes = inRepo.map((p) => quietly(() => gen.cli(["--mode", "before", "--root", ROOT, "--out", p])))
  check(`G6 the CLI refuses to write the file inside the repository (exit ${codes.join(", ")}) and writes nothing there`, codes.every((c) => c === 2) && inRepo.every((p) => !existsSync(p)))
  const dir = mkdtempSync(join(tmpdir(), "n28-y12-out-"))
  try {
    const out = join(dir, "n28-before.sql")
    const c = quietly(() => gen.cli(["--mode", "before", "--root", ROOT, "--out", out]))
    check("G7 outside the repository the CLI writes the same file emitSql builds", c === 0 && existsSync(out) && readFileSync(out, "utf8") === before)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

const PASTED = /\b(ALTER POLICY|CREATE POLICY|DROP POLICY|CREATE OR REPLACE FUNCTION|CREATE TRIGGER|DROP INDEX|INSERT INTO|UPDATE public\.|DELETE FROM|ALTER TABLE|DROP TABLE|REVOKE \w+ ON|GRANT \w+ ON)\b/
function sectionH() {
  section("§H the owner instructions — one section, the exact commands, PASS / BLOCKED, BEFORE → Step 6 → AFTER")
  const sheet = raw(SHEET)
  const heads = sheet.split("\n").filter((l) => l === HEADING).length
  check(`H1 the sheet has exactly one heading \`${HEADING}\` (found ${heads})`, heads === 1)
  const at = sheet.indexOf(`${HEADING}\n`)
  const sec = at < 0 ? "" : sheet.slice(at).split(/\n(?=## )/)[0]
  const must = ["npx tsx scripts/n28-live-probe.ts --mode before --out", "--mode after", "psql \"$N28_DATABASE_URL\" -X -v seat_a=", "-v seat_b=", "-f ", "-o ", "npx tsx scripts/n28-live-probe.ts --judge", "outside the repository", "never committed", "N28=PASS", "N28=BLOCKED", "INCONCLUSIVE", "Step 6", "apply order", "BEFORE", "AFTER", "--applied", "--truncate-temp-copy", "--fixtures", "-v tenant_b=", "rolled back", "Step 7", "OWNER-HELD"]
  check("H2 it gives the three commands, where the output goes, what PASS / BLOCKED / INCONCLUSIVE mean, and the BEFORE → Step 6 apply order → AFTER sequence", sec !== "" && must.every((m) => sec.includes(m)), must.filter((m) => !sec.includes(m)))
  const genSrc = raw(GEN)
  check("H3 every flag the sheet names is a flag the generator reads", ["--mode", "--out", "--applied", "--truncate-temp-copy", "--fixtures", "--judge"].every((f) => genSrc.includes(`"${f}"`) || genSrc.includes(`'${f}'`) || genSrc.includes(`indexOf("${f}")`) || genSrc.includes(`includes("${f}")`) || genSrc.includes(`arg("${f}")`)))
  const claims = typeof rules.undatedLiveClaims === "function" ? rules.undatedLiveClaims(sec) : ["finder absent"]
  check("H4 the section makes no undated live claim (scripts/release-rules.ts undatedLiveClaims)", sec !== "" && claims.length === 0, claims)
  check("H5 the section pastes no owner SQL (wave159-o's paste finder) — POSITIVE CONTROL: the finder sees a pasted ALTER POLICY", sec !== "" && !PASTED.test(sec) && PASTED.test("ALTER POLICY x ON public.y"))
  check("H6 the section carries no id, e-mail, key or connection string", sec !== "" && secretsIn(sec).length === 0, secretsIn(sec))
  check("H7 it is added after every existing section (the other rows are untouched by placement)", at > sheet.lastIndexOf("### Also "))
}

function sectionI() {
  section("§I the generator is pure — it reads files and writes one; it never connects")
  const src = raw(GEN)
  const code: string = typeof strip.stripComments === "function" ? strip.stripComments(src) : src
  // A RegExp's own .exec( is not a process: only a bare call counts.
  const FORBID = /\bcreateClient\s*\(|(?<![.\w])fetch\s*\(|child_process|(?<![.\w])spawn(?:Sync)?\s*\(|(?<![.\w])exec(?:Sync|File)?\s*\(|from\s+["'](?:pg|postgres|@supabase\/[^"']+|node:net|node:http|node:https|node:tls|node:dgram)["']|\bprocess\.env\b|\.rpc\s*\(/
  check("I1 no client, fetch, child process, network module, .rpc or environment read in the generator (comment-stripped)", !FORBID.test(code), FORBID.exec(code)?.[0])
  check("I2 POSITIVE CONTROL — the finder sees a planted fetch( and a planted process.env", FORBID.test(`${code}\nfetch("x")`) && FORBID.test(`${code}\nconst u = process.env.X`))
  check("I3 it writes exactly one file, from the CLI only", (code.match(/\bwriteFileSync\(/g) ?? []).length === 1 && /export function cli\b[\s\S]*writeFileSync\(out, sql\)/.test(code))
}

/* ══ §J THE R-8 TRUNCATE SWEEP (m1414) ═════════════════════════════════════════════════════════════════════════════════════ */

const M1414 = "supabase/migrations/m1414-signed-in-and-anonymous-seats-can-no-longer-truncate-a-table.sql"
/** A TRUNCATE a database client could send: a string literal shaped like the statement (`TRUNCATE TABLE …`, `TRUNCATE public.x`,
 *  a literal that is nothing but `TRUNCATE <name>`), or a call of a function whose name says it. Prose that merely contains the word
 *  ("TRUNCATE is revoked from anon") is not a statement. Read from `stringLiterals` and comment-blanked
 *  code, so a comment, a tombstone and Tailwind's `truncate` class (lower case, followed by a class) are not hits. */
const STATEMENT_KEYWORD = /\btruncate\s+(?:table|only)\b|\btruncate\s+"?public"?\./i
const STATEMENT_BARE = /^\s*TRUNCATE\s+[\w."]+(?:\s*,\s*[\w."]+)*\s*(?:RESTART\s+IDENTITY|CASCADE|;)?\s*$/ // upper case only: "truncate block" is a class name
const STATEMENT = { test: (t: string) => STATEMENT_KEYWORD.test(t) || STATEMENT_BARE.test(t) }
function truncateHits(root: string, tops: string[], strings: any, blank: any): { hits: Array<{ file: string; text: string }>; files: number; absent: string[] } {
  const hits: Array<{ file: string; text: string }> = []
  const absent: string[] = []
  let files = 0
  const walk = (dir: string, rel: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (e.name === "node_modules" || e.name === ".next" || e.name === "migrations") continue
      const r = `${rel}/${e.name}`
      if (e.isDirectory()) { walk(join(dir, e.name), r); continue }
      if (!/\.(?:ts|tsx|js|jsx|mjs|cjs|sql)$/.test(e.name)) continue
      files++
      const src = readFileSync(join(dir, e.name), "utf8")
      if (!/truncate/i.test(src)) continue
      for (const l of strings(src)) if (STATEMENT.test(l.text)) hits.push({ file: r, text: l.text.slice(0, 80) })
      for (const m of blank(src).matchAll(/\.truncate\s*\(|\brpc\s*\(\s*["'`][^"'`]*truncate/gi)) hits.push({ file: r, text: m[0] })
    }
  }
  for (const t of tops) { if (existsSync(join(root, t))) walk(join(root, t), t); else absent.push(t) }
  return { hits, files, absent }
}
/** A real client call, read from code with comments AND strings blanked, so a guard that only NAMES createClient in a fixture or a regex is not one. */
const opensClient = (src: string) => { const code = typeof strip.blankStrings === "function" && typeof strip.blankComments === "function" ? strip.blankStrings(strip.blankComments(src)) : src; return /\bcreate\w*Client\s*\(|\bnew\s+Pool\s*\(/.test(code) }

function sectionJ() {
  section("§J the R-8 TRUNCATE sweep — owner SQL packet m1414, judged by state (NOT APPLIED, or the owner's stamp once applied)")
  const sql = raw(M1414)
  // By STATE through packet-register (stagedState reads stagedSqlAdmitted; no second regex). Until 2026-12-15 J1 required the NOT
  // APPLIED header itself, so the integrator's stamp would have turned it red because the work finished (CLAUDE.md §2). m1414 only
  // revokes a privilege, which no generated cache records, so either state is the admitted head plus J2-J5's shape.
  const hasState = typeof reg.stagedState === "function" && typeof reg.stagedCacheProblems === "function" && typeof reg.twoStateControl === "function" && typeof reg.schemaCaches === "function"
  const caches = hasState ? reg.schemaCaches(ROOT) : null
  const j1 = (c: string, k: unknown): string[] => [...(reg.stagedState(c) === null ? ["the head is neither the NOT APPLIED header nor the owner's stamp"] : []), ...(c.split("\n")[1] === "-- Round Y, lane Y12." ? [] : ["line 2 does not name round Y, lane Y12"]), ...reg.stagedCacheProblems(c, k).problems]
  check(`J1 the packet file exists, its head is admitted by packet-register stagedState (${hasState ? reg.stagedState(sql) ?? "neither" : "no stagedState"}: the NOT APPLIED header, or the owner's stamp once applied), it creates nothing a cache records, and line 2 names round Y, lane Y12`,
    hasState && sql.length > 0 && reg.stagedSqlAdmitted(sql) === true && j1(sql, caches).length === 0, sql.split("\n").slice(0, 2))
  const j1c = hasState && sql ? reg.twoStateControl(sql, caches, j1) as string[] : ["packet-register has no two-state control"]
  check("J1 POSITIVE CONTROL (both states) — the same rule admits m1414 headed NOT APPLIED and stamped, and refuses every near-miss head", j1c.length === 0, j1c)
  const code: string = typeof seg.stripSqlComments === "function" ? seg.stripSqlComments(sql) : sql
  const stmts: string[] = typeof seg.sqlStatements === "function" ? seg.sqlStatements(code) : []
  check("J2 one transaction: BEGIN is the first statement, COMMIT the last, and neither appears anywhere else (comment-stripped; an EXECUTE string is code)",
    stmts.length > 0 && /^BEGIN$/i.test(stmts[0].trim()) && /^COMMIT$/i.test(stmts[stmts.length - 1].trim()) && (code.match(/\bBEGIN\s*;/gi) ?? []).length === 1 && (code.match(/\bCOMMIT\b/gi) ?? []).length === 1, stmts.map((x) => x.slice(0, 30)))
  const revoke = /\bREVOKE\s+TRUNCATE\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\s+FROM\s+anon\s*,\s*authenticated\s*,\s*PUBLIC\s*;/i.exec(code)
  check("J3 it revokes TRUNCATE ON ALL TABLES IN SCHEMA public from anon, authenticated and PUBLIC", !!revoke)
  const alter = /ALTER\s+DEFAULT\s+PRIVILEGES\s+FOR\s+ROLE\s+%I\s+%s\s+REVOKE\s+TRUNCATE\s+ON\s+TABLES\s+FROM\s+anon\s*,\s*authenticated\s*,\s*PUBLIC/i.test(code) && /pg_default_acl/.test(code)
  check("J4 it changes the default privileges of each role pg_default_acl shows handing TRUNCATE out, so a new table does not re-acquire it", alter)
  const step0 = /DO\s+\$m1414_0\$[\s\S]*?\$m1414_0\$/i.exec(code)?.[0] ?? ""
  check("J5 step 0 reads pg_default_acl and REFUSES past a grantor other than postgres and supabase_admin, naming each (RAISE EXCEPTION with the role list), before the REVOKE",
    /pg_default_acl/.test(step0) && /NOT IN \('postgres', 'supabase_admin'\)/.test(step0) && /RAISE EXCEPTION 'm1414 refused: default table privileges of role\(s\) %/.test(step0) && revoke !== null && code.indexOf(step0) >= 0 && code.indexOf(step0) < revoke.index)
  check("J6 step 0 also refuses when the runner may not act as a grantor or revoke on a table's owner (a silent no-op is a refusal, not a pass), and records service_role's count",
    /pg_has_role\(current_user, d\.defaclrole/.test(step0) && /pg_has_role\(current_user, c\.relowner/.test(step0) && /service_role_truncate_before/.test(step0))
  const post = /DO\s+\$m1414_3\$[\s\S]*?\$m1414_3\$/i.exec(code)?.[0] ?? ""
  check("J7 a post-check inside the transaction raises unless anon and authenticated hold TRUNCATE on 0 tables, no default grants it, and service_role's count is unchanged, and it runs after the REVOKE",
    /anon_n <> 0 OR auth_n <> 0 OR defaults_n <> 0/.test(post) && /svc_n <> current_setting\('m1414\.service_role_truncate_before'\)/.test(post) && revoke !== null && code.indexOf(post) > revoke.index)
  // J22 (integrator, 2026-12-09, from a read-only live read): live, TRUNCATE is also handed out by default in storage, graphql,
  // graphql_public and supabase_functions, and by supabase_admin, which postgres may NOT act as. A post-check that counts every
  // schema and every grantor can only ever roll the packet back, and a step 0 that refuses on supabase_admin never lets it start.
  // The rule: what the packet checks is exactly what it can change — schema public (or global), grantors the runner may act as —
  // and the platform role's default is NAMED (RAISE NOTICE), never refused on and never passed in silence.
  const step2 = /DO\s+\$m1414_2\$[\s\S]*?\$m1414_2\$/i.exec(code)?.[0] ?? ""
  const scopedToChangeable = (s0: string, s2: string, p: string) =>
    [s0, s2, p].every((b) => /d\.defaclnamespace = 0 OR d\.defaclnamespace = 'public'::regnamespace/.test(b)) &&
    /d\.defaclrole::regrole::text <> 'supabase_admin'\s+AND NOT pg_has_role\(current_user, d\.defaclrole/.test(s0) &&
    /AND pg_has_role\(current_user, d\.defaclrole, 'USAGE'\)/.test(s2) &&
    /FILTER \(WHERE pg_has_role\(current_user, d\.defaclrole, 'USAGE'\)\)[\s\S]*INTO defaults_n, platform_n/.test(p) && /RAISE NOTICE 'm1414 residual/.test(p)
  check("J22 the packet checks exactly what it can change: default privileges in schema public (or global) of grantors the runner may act as; the platform role's default is named as a residual (NOTICE), not refused on (step 0) and not counted against the post-check",
    scopedToChangeable(step0, step2, post))
  const firstVersionPost = "DO $m1414_3$ DECLARE defaults_n int; BEGIN SELECT count(*) INTO defaults_n FROM pg_default_acl d CROSS JOIN LATERAL aclexplode(d.defaclacl) a WHERE d.defaclobjtype = 'r' AND a.privilege_type = 'TRUNCATE'; END $m1414_3$"
  check("J23 POSITIVE CONTROL — J22's rule rejects the first version's post-check (every schema, every grantor), which on the live catalog of 2026-12-09 could only roll back",
    !scopedToChangeable(step0, step2, firstVersionPost) && !scopedToChangeable(step0.replace(" <> 'supabase_admin'", ""), step2, post))
  const named = [...code.matchAll(/\b(?:REVOKE|GRANT)\b[^;]*?\b(?:FROM|TO)\b[^;]*;|ALTER\s+DEFAULT\s+PRIVILEGES[^;]*;/gi)].map((m) => m[0]).filter((x) => /\b(?:service_role|postgres|supabase_admin)\b/i.test(x))
  const otherRevokes = (list: string[]) => list.filter((x) => /^REVOKE\b/i.test(x.trim()) && !/^REVOKE\s+TRUNCATE\b/i.test(x.trim()))
  check("J8 service_role, postgres and supabase_admin are never named in a REVOKE, GRANT or ALTER DEFAULT PRIVILEGES statement, and no privilege but TRUNCATE is revoked", named.length === 0 && otherRevokes(stmts).length === 0, { named, otherRevokes: otherRevokes(stmts) })
  check("J9 POSITIVE CONTROL — J8's finder sees a planted REVOKE from service_role and a planted default-privilege change for postgres",
    [...`REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, service_role;\n`.matchAll(/\b(?:REVOKE|GRANT)\b[^;]*?\b(?:FROM|TO)\b[^;]*;/gi)].some((m) => /service_role/.test(m[0])) && otherRevokes(["REVOKE SELECT ON public.x FROM anon"]).length === 1 && otherRevokes(["REVOKE TRUNCATE ON public.x FROM anon"]).length === 0)
  // LR51's SQL verbatim, read from the readback (never retyped here).
  const rb = raw(reg.READBACK ?? "docs/operations/WAVE159-LIVE-SECURITY-READBACK.md")
  const lr51 = /## LR51 [^\n]*\n```sql\n([^\n]+)\n```/.exec(rb)?.[1] ?? ""
  check("J10 the BEFORE readback is LR51's SQL VERBATIM (extracted from the readback document, so a retyped query fails)", lr51.length > 200 && sql.includes(`--   ${lr51}\n`), { lr51Length: lr51.length })
  check("J11 POSITIVE CONTROL — one changed character in LR51's SQL is not found in the packet", lr51.length > 200 && !sql.includes(`--   ${lr51.replace("anon_truncate_tables", "anon_truncate_tablez")}\n`))
  check("J12 AFTER expects 0 and 0 (anon_truncate_tables 0 and authenticated_truncate_tables 0), a service_role positive, and the packet carries a rollback with both GRANT and default-privilege grants",
    /anon_truncate_tables 0 and authenticated_truncate_tables 0/.test(sql) && /service_role still holds TRUNCATE on the same number/.test(sql) && /^-- ROLLBACK/m.test(sql) && /GRANT TRUNCATE ON ALL TABLES IN SCHEMA public TO anon, authenticated;/.test(sql) && /ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public GRANT TRUNCATE/.test(sql))
  // By state, like J1: UNAPPLIED reads not_applied; STAMPED reads applied — never both (a stamp on line 1 with NOT APPLIED left lower in
  // the header is what test:migration-claim refuses). Until 2026-12-15 J13 required not_applied, a waypoint the stamp would break.
  const j13 = (c: string) => typeof status.claimOf === "function" && hasState && status.claimOf(c) === (reg.stagedState(c) === "stamped" ? "applied" : reg.stagedState(c) === "unapplied" ? "not_applied" : "neither") && /WHO RUNS IT: the OWNER/.test(c)
  check(`J13 its claim matches its state (${hasState ? reg.stagedState(sql) ?? "neither" : "?"} → ${typeof status.claimOf === "function" ? status.claimOf(sql) : "claimOf absent"}; never both) and it carries the packet's who-runs-it line`, j13(sql), typeof status.claimOf === "function" ? status.claimOf(sql) : "claimOf absent")
  check("J13 POSITIVE CONTROL (both states) — re-headed with the owner's stamp the same file reads applied, and a near-miss head is refused", hasState && j13(sql.replace(/^[^\n]*/, reg.STAMP_SPECIMEN)) && !j13(sql.replace(/^[^\n]*/, "-- OWNER SQL PACKET — APPLIED — Wave 159")))

  // The generator discovers it as the sweep, so AFTER can PASS once it has run.
  const part = (plan?.parts ?? []).find((p: any) => p.n === 1414)
  check("J14 the generator discovers m1414 like any packet and recognises it as the R-8 sweep", !!part && part.sweep === true, part && { packet: part.packet, sweep: part.sweep })
  check("J15 it is not reported as discovered-with-no-gating-probe: the TR-anon / TR-authenticated rows read the privilege live and are its proof (BEFORE and AFTER)",
    !!part && !gen.unprobed(plan, probesB).includes(part.packet) && !gen.unprobed(plan, probesA).includes(part.packet) && ["TR-anon", "TR-authenticated"].every((id) => probesA.some((p: any) => p.id === id && p.gating && p.expect === "REFUSED")))
  const isSweep = gen.isTruncateSweep
  check("J16 POSITIVE CONTROL — isTruncateSweep is true for the packet's own code and for the sweep on both roles; false for a comment naming it, a revoke from anon alone, and one table",
    typeof isSweep === "function" && isSweep(code) === true && isSweep("REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;") === true &&
    isSweep(typeof seg.stripSqlComments === "function" ? seg.stripSqlComments("-- REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;\nSELECT 1;") : "") === false &&
    isSweep("REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon;") === false && isSweep("REVOKE TRUNCATE ON public.leads FROM anon, authenticated;") === false)
  const fx = fixtureRoot()
  try {
    const fplan = gen.buildPlan(fx)
    const fpart = fplan.parts.find((p: any) => p.n === 1414)
    check("J17 the fixture copy of the tree discovers m1414 too, and the m9999 round-Y fixture beside it is not mistaken for the sweep", !!fpart && fpart.sweep === true && fplan.parts.filter((p: any) => p.sweep).length === 1)
  } finally { rmSync(fx, { recursive: true, force: true }) }

  // Where code could send a TRUNCATE: stripped-source scan, with its positive control.
  const strings = typeof strip.stringLiterals === "function" ? (src: string) => strip.stringLiterals(src) : () => []
  const blank = typeof strip.blankComments === "function" ? (src: string) => strip.blankComments(src) : (src: string) => src
  const ctl = mkdtempSync(join(tmpdir(), "n28-y12-truncate-"))
  try {
    mkdirSync(join(ctl, "app"), { recursive: true }); mkdirSync(join(ctl, "lib"), { recursive: true }); mkdirSync(join(ctl, "supabase/functions"), { recursive: true })
    writeFileSync(join(ctl, "app/a.ts"), 'export const q = "TRUNCATE TABLE public.leads"\n')
    writeFileSync(join(ctl, "app/b.tsx"), 'export const t = (n: string) => `truncate table ${n}`\n')
    writeFileSync(join(ctl, "lib/c.ts"), 'export const r = (c: any) => c.rpc("truncate_everything")\n')
    writeFileSync(join(ctl, "supabase/functions/d.ts"), "export const s = 'TRUNCATE ONLY public.contacts'\n")
    writeFileSync(join(ctl, "lib/clean.ts"), '// TRUNCATE TABLE public.leads — a comment, not a call\nexport const cls = "truncate font-medium max-w-[150px]"\nexport const blk = "truncate block"\n/* TRUNCATE public.x */\n')
    writeFileSync(join(ctl, "lib/bare.ts"), 'export const e = "TRUNCATE leads"\n')
    const planted = truncateHits(ctl, ["app", "lib", "supabase/functions"], strings, blank)
    const files = new Set(planted.hits.map((h) => h.file))
    check("J18 POSITIVE CONTROL — the finder sees a planted statement literal, a template literal, an rpc named for it and a single-quoted one in supabase/functions and a bare upper-case one, and nothing in a comment or Tailwind's truncate / truncate block classes",
      files.has("app/a.ts") && files.has("app/b.tsx") && files.has("lib/c.ts") && files.has("supabase/functions/d.ts") && files.has("lib/bare.ts") && !files.has("lib/clean.ts"), planted.hits)
  } finally { rmSync(ctl, { recursive: true, force: true }) }
  const real = truncateHits(ROOT, ["app", "lib", "supabase/functions"], strings, blank)
  check(`J19 no string literal or call in app/, lib/ or supabase/functions sends a TRUNCATE (${real.files} files scanned; absent directories: ${real.absent.join(", ") || "none"})`, real.files > 1000 && real.hits.length === 0, real.hits.slice(0, 5))
  const scr = truncateHits(ROOT, ["scripts"], strings, blank)
  const clientHits = [...new Set(scr.hits.map((h) => h.file))].filter((f) => opensClient(raw(f)))
  check(`J20 no script that holds a TRUNCATE statement opens a database client (${scr.files} script files scanned, ${new Set(scr.hits.map((h) => h.file)).size} hold the word, all guards, fixtures or the probe generator)`, scr.files > 100 && clientHits.length === 0, clientHits)
  check("J21 POSITIVE CONTROL — opensClient sees a createClient call and a createServiceClient call, and not a fixture string or a comment that only names one", opensClient("const c = createClient(url, key)") && opensClient("const c = createServiceClient()") && !opensClient('const f = "createClient(url, key)" // createClient(a)\nconst x = 1'))
}

/* ══ §K THE FIXTURE PRELUDE (--fixtures) ══════════════════════════════════════════════════════════════════════════════════ */

/** Every `v := 'true'` the prelude writes must follow the demo-flag rule or the opt-out rule; the consent rule must write
 *  'false'; no fixture JSON may carry true. Returns what breaks that (empty = holds). */
export function fixtureTruths(prelude: string): string[] {
  const out: string[] = []
  const code: string = seg.stripSqlCommentsDeep(prelude)
  const lines = code.split("\n")
  lines.forEach((l, i) => {
    if (!/\bv\s*:=\s*'true'\s*;/.test(l)) return
    const prev = lines.slice(0, i).reverse().find((x) => x.trim() !== "") ?? ""
    const demo = /a\.col IN \('is_demo', 'is_test', 'demo'\) THEN$/.test(prev)
    const optOut = /a\.col ~ '\(opt_\?out\|unsubscrib\|dnc\|do_not\|suppress\)' THEN$/.test(prev)
    if (!demo && !optOut) out.push(`line ${i + 1}: 'true' written under ${prev.trim().slice(0, 90)}`)
  })
  const consent = lines.findIndex((l) => /a\.col ~ '\(consent\|release\|marketing\|/.test(l) && /tname = 'bool'/.test(l))
  if (consent < 0 || !/\bv\s*:=\s*'false'\s*;/.test(lines[consent + 1] ?? "")) out.push("the consent / release / marketing / permission rule does not write 'false'")
  for (const m of code.matchAll(/"\s*:\s*"?true"?/gi)) out.push(`a fixture JSON value true: ${code.slice(m.index!, m.index! + 30)}`)
  return out
}

function sectionK() {
  section("§K the fixture prelude (--fixtures) — demo rows inside the one transaction, before the first probe; no consent; tenant B's seat is seeded")
  const fx = gen.emitSql(plan, { mode: "before", fixtures: true })
  const a = analyze(fx, { tempCopy: false, fixtures: true })
  check(`K1 the --fixtures BEFORE file analyzes clean WITH the fixture allowance (${a.statements} statements, ${a.functions} pg_temp functions, ${a.calls} calls) — and is REFUSED without it`,
    a.problems.length === 0 && analyze(fx, { tempCopy: false }).problems.length > 0, a.problems.slice(0, 6))
  check("K2 without --fixtures the file holds no fixture at all (no n28_fx, no n28.tenant_b, no INSERT but the result row and the impersonated storage probe)",
    !/n28_fx|n28_fixtures|tenant_b/.test(before) && !/n28_fx|tenant_b/.test(after))
  const pos = (t: string) => fx.indexOf(t)
  const order = ["\nBEGIN;\n", "CREATE TEMP TABLE n28_results", "CREATE TEMP TABLE n28_fx (", "CREATE FUNCTION pg_temp.n28_fixtures(", "  PERFORM pg_temp.n28_fixtures(", "  PERFORM pg_temp.n28_seats(", "\nROLLBACK;"]
  const at = order.map(pos)
  check(`K3 order: BEGIN < engine < fixture table < fixture function < the ONE fixtures call < the first probe < ROLLBACK (${at.join(" < ")})`,
    at.every((x) => x >= 0) && at.every((x, i) => i === 0 || at[i - 1] < x) && fx.split("PERFORM pg_temp.n28_fixtures(").length === 2)
  check("K4 placeholders: (:'seat_a') once, (:'tenant_b') once, (:'seat_b') never — tenant B's seat is the demo admin the prelude writes, set with set_config('n28.seat_b', sb::text, true)",
    (fx.match(/:'seat_a'/g) ?? []).length === 1 && (fx.match(/:'tenant_b'/g) ?? []).length === 1 && (fx.match(/:'seat_b'/g) ?? []).length === 0 && /PERFORM set_config\('n28\.seat_b', sb::text, true\);/.test(fx) && /\\if :\{\?tenant_b\}/.test(fx))
  const prelude = fx.slice(pos("CREATE TEMP TABLE n28_fx ("), pos("  PERFORM pg_temp.n28_seats("))
  const truths = fixtureTruths(prelude)
  const planted = prelude.replace(/(publish\|share\)' THEN\n\s+v := )'false';/, "$1'true';")
  const plantedJson = prelude.replace(`"user_type": "admin",`, `"user_type": "admin", "marketing_opt_in": "true",`)
  check("K5 no consent, release, marketing or permission is ever written true: the only `v := 'true'` lines are the demo flag and the opt-out rule, the consent rule writes 'false', no fixture JSON says true — POSITIVE CONTROLS: a consent rule flipped to 'true' and a JSON true are each caught",
    truths.length === 0 && planted !== prelude && fixtureTruths(planted).length > 0 && plantedJson !== prelude && fixtureTruths(plantedJson).length > 0 && !Object.values(gen.FIXTURE_OVERRIDES ?? {}).some((o: any) => Object.values(o).some((v) => /^true$/i.test(String(v)))), truths)
  check("K6 a revocable demo row is written already revoked (revoked_at, revoked_by, status 'revoked' where the CHECK admits it); addresses are reserved (example.invalid, 555-01xx); credential-shaped text says N28-DEMO-NOT-A-SECRET",
    /ELSIF revoking AND a\.col = 'revoked_at' THEN\s+v := now\(\)::text;/.test(prelude) && /ELSIF revoking AND a\.col = 'status' AND 'revoked' = ANY \(vocab\) THEN\s+v := 'revoked';/.test(prelude) && /@example\.invalid'/.test(prelude) && /'\+15555550100'/.test(prelude) && /'N28-DEMO-NOT-A-SECRET-'/.test(prelude))
  check("K7 the fixture run refuses (writes nothing) unless seat A has a tenant and tenant B is a different, existing brokerage",
    /IF sa IS NULL OR ta IS NULL OR tb IS NULL OR ta = tb OR NOT EXISTS \(SELECT 1 FROM public\.brokerages b WHERE b\.id = tb\) THEN\s+PERFORM pg_temp\.n28_fx_note\('FX', 'fixtures NOT written[^']*'\);\s+RETURN;/.test(prelude))
  const lr46 = /fingerprints to `([0-9a-f]{32})`/.exec(raw(reg.READBACK))?.[1] ?? ""
  check("K8 the --fixtures file carries no e-mail, JWT, uuid, connection string, key or key-shaped literal", secretsIn(fx, [lr46]).length === 0, secretsIn(fx, [lr46]).slice(0, 6))
  const plantFx = (from: string, to: string) => (fx.includes(from) ? fx.replace(from, to) : null)
  const caughtFx = (sql: string | null) => sql !== null && analyze(sql, { tempCopy: false, fixtures: true }).problems.length > 0
  const controls: Array<[string, string | null]> = [
    ["a COMMIT inside the fixture call", plantFx("  PERFORM pg_temp.n28_fixtures(", "  EXECUTE 'COMMIT';\n  PERFORM pg_temp.n28_fixtures(")],
    ["a COMMIT statement right after the fixture block", plantFx("\n$n28fx$;\n", "\n$n28fx$;\nCOMMIT;\n")],
    ["a second dynamic INSERT outside n28_fx_row", plantFx("  PERFORM pg_temp.n28_fixtures(", `  EXECUTE ${FX_INSERT}, 'public.users', 'id', 'NULL');\n  PERFORM pg_temp.n28_fixtures(`)],
    ["a literal INSERT into a real table in the prelude", plantFx("  PERFORM pg_temp.n28_fixtures(", "  INSERT INTO public.users (id) VALUES (gen_random_uuid());\n  PERFORM pg_temp.n28_fixtures(")],
    ["an owner-side UPDATE in the prelude", plantFx("  PERFORM pg_temp.n28_fixtures(", "  UPDATE public.contacts SET tcpa_consent = true;\n  PERFORM pg_temp.n28_fixtures(")],
    ["a set_config of a name the run does not own", plantFx("PERFORM set_config('n28.seat_b', sb::text, true);", "PERFORM set_config('role', 'service_role', true);")],
  ]
  const missed = controls.filter(([, sql]) => !caughtFx(sql)).map(([n]) => n)
  check(`K9 POSITIVE CONTROLS — ${controls.length} planted defects in the --fixtures file are each caught (${controls.map(([n]) => n).join("; ")})`, missed.length === 0, missed)
  check("K10 POSITIVE CONTROL — the fixture allowance is not a pass in the plain file: n28.tenant_b in a file analyzed WITHOUT --fixtures is caught",
    analyze(before.replace("  PERFORM pg_temp.n28_seats(", "  PERFORM set_config('n28.tenant_b', 'x', true);\n  PERFORM pg_temp.n28_seats("), { tempCopy: false }).problems.length > 0)
  check("K11 deterministic: the same tree and options give the same --fixtures bytes", gen.emitSql(gen.buildPlan(ROOT), { mode: "before", fixtures: true }) === fx)
  const dir = mkdtempSync(join(tmpdir(), "n28-y12-fx-"))
  try {
    const out = join(dir, "n28-before.sql")
    const c = quietly(() => gen.cli(["--mode", "before", "--fixtures", "--root", ROOT, "--out", out]))
    check("K12 outside the repository the CLI with --fixtures writes the same file emitSql builds", c === 0 && existsSync(out) && readFileSync(out, "utf8") === fx)
  } finally { rmSync(dir, { recursive: true, force: true }) }
}

async function main() {
  console.log(`wave159-y12-guard — ROOT=${ROOT}`)
  const gitBefore = gitStatus()
  let ok = false
  try { ok = await sectionA() } catch (e) { check("§A ran to completion", false, (e as Error)?.stack?.split("\n").slice(0, 3).join(" | ")) }
  if (ok) {
    for (const [name, fn] of [["§B", sectionB], ["§C", sectionC], ["§D", sectionD], ["§E", sectionE], ["§F", sectionF], ["§G", sectionG], ["§K", sectionK]] as Array<[string, () => void]>) {
      try { fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 3).join(" | ")) }
    }
  } else check("§B–§G and §K need the generator: skipped, which is a failure", false)
  for (const [name, fn] of [["§H", sectionH], ["§I", sectionI], ["§J", sectionJ]] as Array<[string, () => void]>) {
    try { fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, 3).join(" | ")) }
  }
  check("Z1 the guard wrote nothing into the repository (git status is the same before and after)", gitStatus() === gitBefore)
  if (ok && plan) {
    const by = (ps: any[]) => [...new Set(ps.map((p: any) => p.cls))].map((c) => `${c} ${ps.filter((p: any) => p.cls === c).length}`).join(", ")
    console.log(`\nN28 PLAN: ${plan.parts.length} packet parts (${plan.parts.filter((p: any) => p.rank === "P0" || p.rank === "P1").length} ranked P0/P1) · BEFORE ${probesB.length} probe calls (${by(probesB)}) · AFTER ${probesA.length} · discovered with no gating probe: ${gen.unprobed(plan, probesB).join(", ") || "none"} · ${plan.blind.length} blind spots in the file header`)
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE159_Y12_FAIL" : "WAVE159_Y12_PASS")
  console.log("BLIND SPOTS:")
  console.log("  · Nothing here runs SQL. The emitted file is judged as TEXT: one transaction, no COMMIT, no DDL but pg_temp, writes only inside the impersonating n28_try, arity. Whether each probe observes what it claims on the live database is the owner's run; BEFORE showing the known holes is its positive control.")
  console.log("  · Postgres type resolution, column existence in dynamic SQL and trigger side effects are not checked here (lane Y12 parsed the emitted file with libpg_query outside the guard; that is not repeated in CI).")
  console.log("  · Probe tables come from the packets' own text and scripts/schema-snapshot.ts: a table a packet creates, a packet with no named BEFORE/AFTER, or a table without brokerage_id + id gets no cross-tenant probe — each is listed in the file header, never hidden.")
  console.log("  · No cross-tenant INSERT probe; office probes cover read / update / delete; a function's own tenant check (m1370) is covered only by its EXECUTE privilege probes; TRUNCATE is judged by privilege (and, with the flag, on pg_temp copies).")
  console.log("  · §J: the TRUNCATE scan reads string literals shaped like the statement and rpc names; SQL assembled from fragments, functions inside the database (LR51 counted 0 on 2026-12-07; the owner repeats it at BEFORE) and anything run as service_role or postgres are not seen. supabase/functions does not exist in this tree, so that directory contributes 0 files. m1414's SQL is judged as text and was parsed with libpg_query outside the repository; it has not been run.")
  console.log("  · §K judges the --fixtures prelude as TEXT. That its demo rows fit the live schema, fire no trigger with an outside effect and leave nothing behind was shown on a local mock of the live tables, outside this guard; a fixture the live schema refuses prints an info row and its probes stay INCONCLUSIVE.")
  console.log("  · Without --fixtures, empty demo tables print INCONCLUSIVE, which blocks: the owner seeds demo rows through the product. The R-8 TRUNCATE sweep is the owner SQL packet m1414 (NOT APPLIED), so an AFTER run stays BLOCKED on TR-anon / TR-authenticated until the owner has run it.")
  if (failed) { console.log(`FAILED:\n  - ${fails.join("\n  - ")}`); process.exit(1) }
}

const isEntry = (() => { try { return pathToFileURL(resolve(process.argv[1] ?? "")).href === import.meta.url } catch { return false } })()
if (isEntry) main().catch((e) => { console.error(e); process.exit(1) })
