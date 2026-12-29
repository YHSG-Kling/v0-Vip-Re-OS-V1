#!/usr/bin/env tsx
/**
 * scripts/n28-live-probe.ts — wave 159, round Y, lane Y12. GATE G159-N28: THE TWO-TENANT LIVE SECURITY PROBE (OWNER-RUN).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * N28 POSITIVE: "privileged live security before/after probes with two tenants prove the necessary owner-applied SQL packets
 * work." N28 NEGATIVE: "authenticated cross-tenant access, anonymous TRUNCATE, overly broad storage and office breaches remain
 * hard release blocks."
 *
 * THIS FILE NEVER CONNECTS TO A DATABASE. It reads the packet files of the tree and WRITES ONE SQL FILE that the OWNER runs with
 * psql, once BEFORE the packets and once AFTER them (WAVE159-OWNER-ACTION-SHEET.md, "N28 — two-tenant live probe (owner-run)").
 * Then `--judge` re-reads the owner's psql output and refuses PASS on any blocked, inconclusive or forged row.
 *
 * SURVIVORS, EXTENDED, NOT FORKED (CLAUDE.md §1):
 *   · scripts/packet-register.ts — THE one reader of owner SQL packets: migrations(), privilegedListsOf(), restrictedListOf(),
 *     createdBy(), snapshot(), APPROVAL. The self-escalation probes are the packets' own `privileged constant text[]` lists.
 *   · scripts/migration-status.ts claimOf() — the one header classifier.
 *   · scripts/cross-tenant-read-simulator.ts — classifyPolicyExpression() + parseAlterPolicies() (+ the parseCreatePolicies() this
 *     lane added beside it) give each packet policy a STATIC tenant verdict, written into the emitted file's header. Its live layer's
 *     rule is the rule here: other-tenant rows = 0 AND own-tenant rows > 0 ("a policy that returns nothing to anybody is a
 *     different bug, not a fix").
 *   · scripts/strip-sql-comments.ts — stripSqlComments(), and the segmenter this lane added to the same file.
 *   · docs/operations/WAVE159-LIVE-SECURITY-READBACK.md — the LR45 BUCKET-WIDE predicate (verbatim), the LR46 storage policy-set
 *     fingerprint and the LR51 TRUNCATE counts are read from it, never typed here.
 *
 * DISCOVERY IS A SCAN, NOT A LIST. A file in supabase/migrations whose first line starts `-- OWNER SQL PACKET — NOT APPLIED` (any
 * suffix: round-Y packets m1390+ say `— Wave 159 (round Y, lane Y<n>)`), whose header does not claim it applied, and whose comments
 * name a BEFORE and an AFTER readback, is a packet. A file the owner has STAMPED (`-- OWNER APPROVED AND APPLIED …`) above the
 * readback's LAST APPLIED LIVE MIGRATION is kept too and is assumed run — stamping a packet must never make its probes vanish.
 *
 * FAIL CLOSED. A probe that cannot observe (no target row, an unexpected error, an absent table) prints INCONCLUSIVE, and
 * INCONCLUSIVE never equals the expectation, so it blocks. N28=PASS needs every gating row PASS AND every release-blocking class
 * present.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync } from "node:fs"
import { dirname, join, relative, resolve, isAbsolute } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { APPROVAL, PACKETS_DOC, READBACK, createdBy, firstLine, migrations, privilegedListsOf, restrictedListOf, snapshot, type PrivilegedList } from "./packet-register"
import { claimOf } from "./migration-status"
import { LIVE_TABLES } from "./live-tables"
import { classifyPolicyExpression, parseAlterPolicies, parseCreatePolicies } from "./cross-tenant-read-simulator"
import { dollarBody, sqlSegments, sqlStatements, stripSqlComments } from "./strip-sql-comments"

/* ══ VOCABULARY ═════════════════════════════════════════════════════════════════════════════════════════════════════════ */

export const PACKET_PREFIX = "-- OWNER SQL PACKET — NOT APPLIED"
export const SHEET = "docs/operations/WAVE159-OWNER-ACTION-SHEET.md"
export const SHEET_HEADING = "## N28 — two-tenant live probe (owner-run)"
export const GENERATOR = "scripts/n28-live-probe.ts"

export type Cls = "cross-tenant" | "office" | "self-escalation" | "truncate" | "storage" | "privilege" | "presence" | "control"
/** The N28 NEGATIVE's four blocks, with self-escalation (role / tenant / office / split) — the five classes PASS needs present. */
export const RELEASE_BLOCKING_CLASSES = ["cross-tenant", "office", "self-escalation", "truncate", "storage"] as const
export type Expect = "REFUSED" | "ALLOWED" | "INFO"
export type Probe = { id: string; cls: Cls; packet: string; expect: Expect; gating: boolean; line: string }
export type RunOptions = { mode: "before" | "after"; applied?: string[] | null; truncateTempCopy?: boolean; fixtures?: boolean }

type ScopeOp = "read" | "update" | "delete"
type Grant = { verb: "GRANT" | "REVOKE"; privs: Array<{ priv: string; cols: string[] }>; tables: string[]; fn: { name: string; args: string } | null; roles: string[] }
type Policy = { verb: "ALTER" | "CREATE" | "DROP"; name: string; table: string; command: string; expr: string }
export type PartFacts = {
  file: string; n: number; packet: string; token: string; rank: string | null; stamped: boolean
  /** The part is the R-8 TRUNCATE sweep: it revokes TRUNCATE on every public table from anon and authenticated (m1414). */
  sweep: boolean
  policies: Policy[]; triggerTables: string[]; created: { functions: string[]; triggers: string[] }
  privileged: PrivilegedList[]; restricted: { table: string; restricted: string[] } | null; grants: Grant[]
  governed: string[]; office: Array<{ table: string; ops: ScopeOp[] }>; outside: Array<{ table: string; ops: ScopeOp[] }>
  statics: Array<{ table: string; policy: string; tenantTested: boolean; crossTenant: boolean }>
}
export type Plan = {
  root: string; boundary: number | null; parts: PartFacts[]; blind: string[]
  lr46: string | null; lr51: { tables: number; anon: number; authenticated: number } | null
}

/* ══ SAFE TEXT: every name written into the SQL is a checked identifier, every label a checked token ═════════════════════ */

const SAFE_ID = /^[a-z_][a-z0-9_]*$/
const SAFE_PACKET = /^(?:m\d+(?: Part [A-Z])?|R-8|LR45|LR46|N28)$/
const SAFE_PROBE = /^[A-Za-z0-9_.:-]+$/
const SAFE_ARGS = /^[a-z0-9_ ,[\]]*$/i
export const ROLES = ["anon", "authenticated"] as const
const sq = (s: string) => `'${s.replace(/'/g, "''")}'`
function ident(s: string): string { if (!SAFE_ID.test(s)) throw new Error(`n28: identifier refused: ${JSON.stringify(s)}`); return s }
function packetLit(s: string): string { if (!SAFE_PACKET.test(s)) throw new Error(`n28: packet label refused: ${JSON.stringify(s)}`); return sq(s) }
function probeLit(s: string): string { if (!SAFE_PROBE.test(s)) throw new Error(`n28: probe id refused: ${JSON.stringify(s)}`); return sq(s) }
const textArr = (xs: readonly string[]) => (xs.length ? `ARRAY[${xs.map((x) => sq(ident(x))).join(", ")}]::text[]` : "ARRAY[]::text[]")
const read = (root: string, rel: string) => { const p = join(root, rel); return existsSync(p) ? readFileSync(p, "utf8") : "" }

/* ══ DISCOVERY ═══════════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** The readback's own boundary line (never a number typed here). */
export const boundaryOf = (readback: string) => { const m = /^LAST APPLIED LIVE MIGRATION: m(\d+)\b/m.exec(readback); return m ? Number(m[1]) : null }
/** A packet names its BEFORE and its AFTER readback in its comments. The packets spell the BEFORE three ways — `BEFORE`, a
 *  `LIVE READ` / `LR<n>` citation of the readback (m1375: "WHAT IS OPEN TODAY (LIVE READ LR69 …)"), and the AFTER two — `AFTER`
 *  or a `READBACK` heading (m1349, m1350). A packet that names neither side is listed as a blind spot, never silently probed. */
export const BEFORE_NAMED = /^--.*(?:\bBEFORE\b|\bLIVE READ\b|\bLR\d+\b)/m
export const AFTER_NAMED = /^--.*(?:\bAFTER\b|\bREADBACK\b)/m
export const namesReadback = (sql: string) => BEFORE_NAMED.test(sql) && AFTER_NAMED.test(sql)
/** RULE: a NOT APPLIED packet (prefix, any suffix) — or an owner-stamped one above the boundary, which is assumed run. */
export function packetState(sql: string, n: number, boundary: number | null): "not_applied" | "stamped" | null {
  const first = firstLine(sql)
  if (!namesReadback(sql)) return null
  if (first.startsWith(PACKET_PREFIX) && claimOf(sql) !== "applied") return "not_applied"
  if (APPROVAL.test(first) && boundary !== null && n > boundary) return "stamped"
  return null
}
/** P-rank: the packet's own header first, then its `File:` line in the packets document. */
export function rankOf(sql: string, file: string, packetsDoc: string): string | null {
  const head = sql.split("\n").slice(0, 12).join("\n")
  const h = /\bP([0-3])\b/.exec(head)
  if (h) return `P${h[1]}`
  const line = packetsDoc.split("\n").find((l) => /^\**File:/.test(l) && l.includes(`supabase/migrations/${file}`)) ?? ""
  const d = /\bP([0-3])\b/.exec(line)
  return d ? `P${d[1]}` : null
}
/** Split a packet at its `═ PART X ═` markers (m1388 had Part A and Part B until its Part B became m1472 on 2026-12-15); a packet
 *  without markers is one part. */
export function partsOf(sql: string): Array<{ part: string | null; text: string }> {
  const marks = [...sql.matchAll(/^--[^\n]*═\s*PART ([A-Z])\s*═[^\n]*$/gm)]
  if (marks.length === 0) return [{ part: null, text: sql }]
  return marks.map((m, i) => ({ part: m[1], text: (i === 0 ? sql.slice(0, m.index) : "") + sql.slice(m.index!, i + 1 < marks.length ? marks[i + 1].index : sql.length) }))
}

/** RULE: the R-8 sweep is the part whose own code revokes TRUNCATE on ALL tables of public from anon and authenticated (m1414). Reads
 *  comment-stripped code, so a tombstone or a rollback note in a comment is never the sweep. The TR-anon / TR-authenticated probes read the
 *  privilege live on every public table, so they are this part's AFTER proof and the part is not reported as unprobed. */
export const isTruncateSweep = (code: string) => /\bREVOKE\s+TRUNCATE\s+ON\s+ALL\s+TABLES\s+IN\s+SCHEMA\s+public\s+FROM\s+(?=[^;]*\banon\b)(?=[^;]*\bauthenticated\b)/i.test(code)

/** Top-level statements of comment-stripped SQL, plus the statements inside each DO block (m1472 revokes inside one). */
function statementsDeep(code: string): string[] {
  const out: string[] = []
  for (const s of sqlStatements(code)) {
    out.push(s)
    if (/^DO\b/i.test(s)) {
      const body = sqlSegments(s).find((g) => g.kind === "dollar")
      if (body) out.push(...sqlStatements(dollarBody(body.text)).map((x) => x.replace(/^(?:DECLARE[\s\S]*?\bBEGIN\b|BEGIN\b)\s*/i, "")))
    }
  }
  return out
}
const splitTop = (s: string) => { const out: string[] = []; let d = 0, cur = ""; for (const c of s) { if (c === "(") d++; if (c === ")") d--; if (c === "," && d === 0) { out.push(cur.trim()); cur = "" } else cur += c } if (cur.trim()) out.push(cur.trim()); return out }

function grantsOf(stmts: string[]): Grant[] {
  const out: Grant[] = []
  for (const s of stmts) {
    const m = /^(REVOKE|GRANT)\s+([\s\S]+?)\s+ON\s+([\s\S]+?)\s+(FROM|TO)\s+([\s\S]+)$/i.exec(s.trim())
    if (!m) continue
    const privs = splitTop(m[2]).map((p) => { const x = /^(SELECT|INSERT|UPDATE|DELETE|TRUNCATE|EXECUTE|REFERENCES|TRIGGER|ALL(?:\s+PRIVILEGES)?)\s*(?:\(([^)]*)\))?$/i.exec(p.trim()); return x ? { priv: x[1].toUpperCase().replace(/\s+PRIVILEGES$/, ""), cols: (x[2] ?? "").split(",").map((c) => c.trim()).filter(Boolean) } : null }).filter((x): x is { priv: string; cols: string[] } => !!x)
    const roles = m[5].replace(/\s+(?:CASCADE|RESTRICT)\s*$/i, "").split(",").map((r) => r.trim().toLowerCase()).filter(Boolean)
    const obj = m[3].trim()
    const fn = /^FUNCTION\s+(?:public\.)?(\w+)\s*\(([^)]*)\)$/i.exec(obj)
    if (fn) { out.push({ verb: m[1].toUpperCase() as Grant["verb"], privs, tables: [], fn: { name: fn[1], args: fn[2].replace(/\s+/g, " ").trim() }, roles }); continue }
    if (/^(?:SCHEMA|SEQUENCE|ALL\s|DATABASE|TYPE|DOMAIN|LANGUAGE)/i.test(obj)) continue
    const tables = obj.replace(/^TABLE\s+/i, "").split(",").map((t) => t.trim().replace(/^public\./, "")).filter((t) => SAFE_ID.test(t))
    if (tables.length) out.push({ verb: m[1].toUpperCase() as Grant["verb"], privs, tables, fn: null, roles })
  }
  return out
}

/** Policy statements of a part: ALTER / CREATE expressions through the simulator's parsers, DROP by name only. */
function policiesOf(code: string): Policy[] {
  const out: Policy[] = []
  for (const p of parseAlterPolicies(code)) {
    // ALTER POLICY cannot change a policy's command and does not state it, so it is read from the policy NAME; a name that says
    // nothing is taken as ALL, so it is probed for read, update and delete (more probes, never fewer).
    const n = p.policy
    const command = /(?:_|^)(?:read|select)(?:_|$)/.test(n) ? "SELECT" : /update/.test(n) ? "UPDATE" : /delete/.test(n) ? "DELETE" : /insert/.test(n) ? "INSERT" : "ALL"
    out.push({ verb: "ALTER", name: n, table: p.table, command, expr: p.expressions.map((e) => e.text).join("\n") })
  }
  for (const p of parseCreatePolicies(code)) out.push({ verb: "CREATE", name: p.policy, table: p.table, command: p.command ?? "ALL", expr: p.expressions.map((e) => e.text).join("\n") })
  for (const m of code.matchAll(/\bDROP\s+POLICY\s+(?:IF\s+EXISTS\s+)?("[^"]+"|\w+)\s+ON\s+(?:public\.)?(\w+)\b(?!\.)/gi)) out.push({ verb: "DROP", name: m[1].replace(/"/g, ""), table: m[2], command: "ALL", expr: "" })
  // Unqualified ALTER / CREATE (no `public.`) still governs its table even where the parsers do not read its expression.
  for (const m of code.matchAll(/\b(ALTER|CREATE)\s+POLICY\s+("[^"]+"|\w+)\s+ON\s+(?!public\.)(\w+)\b(?!\.)/gi)) out.push({ verb: m[1].toUpperCase() as Policy["verb"], name: m[2].replace(/"/g, ""), table: m[3], command: "ALL", expr: "" })
  return out
}

/** The body of every function a packet creates — so a policy calling a packet-defined helper is judged with the helper's body. */
function functionBodies(code: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const s of sqlStatements(code)) {
    const m = /^CREATE\s+(?:OR\s+REPLACE\s+)?FUNCTION\s+(?:public\.)?(\w+)\s*\(/i.exec(s)
    if (!m) continue
    const body = sqlSegments(s).find((g) => g.kind === "dollar")
    if (body) out.set(m[1], dollarBody(body.text))
  }
  return out
}
function inline(expr: string, bodies: Map<string, string>, depth = 0): string {
  if (depth > 3) return expr
  let out = expr
  for (const m of new Set([...expr.matchAll(/\b(\w+)\s*\(/g)].map((x) => x[1]))) { const b = bodies.get(m); if (b) out += `\n${inline(b, bodies, depth + 1)}` }
  return out
}

/** Build the probe plan from a tree: the packets, their parts, and every fact a probe is derived from. Reads files only. */
export function buildPlan(root: string): Plan {
  const readback = read(root, READBACK)
  const boundary = boundaryOf(readback)
  const doc = read(root, PACKETS_DOC)
  const snap = snapshot(root)
  const blind: string[] = []
  const all = migrations(root).map((m) => ({ ...m, state: packetState(m.sql, m.n, boundary) }))
  const found = all.filter((m) => m.state !== null).sort((a, b) => a.n - b.n || a.file.localeCompare(b.file))
  for (const m of all.filter((x) => x.state === null && firstLine(x.sql).startsWith(PACKET_PREFIX) && claimOf(x.sql) !== "applied").sort((a, b) => a.n - b.n)) {
    blind.push(`m${m.n}: carries the packet header but names no ${BEFORE_NAMED.test(m.sql) ? "" : "BEFORE"}${!BEFORE_NAMED.test(m.sql) && !AFTER_NAMED.test(m.sql) ? " and no " : ""}${AFTER_NAMED.test(m.sql) ? "" : "AFTER"} readback — not discovered, no probe`)
  }
  // Every packet's helper bodies, so m1388's policy is judged with m1375's broker_office_reaches_contact inlined.
  const bodies = new Map<string, string>()
  for (const m of found) for (const [k, v] of functionBodies(stripSqlComments(m.sql))) bodies.set(k, v)
  const parts: PartFacts[] = []
  for (const m of found) {
    const rank = rankOf(m.sql, m.file, doc)
    const id = `m${m.n}`
    for (const p of partsOf(m.sql)) {
      const packet = p.part ? `${id} Part ${p.part}` : id
      const code = stripSqlComments(p.text)
      const stmts = statementsDeep(code)
      const policies = policiesOf(code)
      const triggerTables = [...code.matchAll(/CREATE\s+TRIGGER\s+\w+\s+[^;]*?\s+ON\s+(?:public\.)?(\w+)\b(?!\.)/gi)].map((x) => x[1])
      const privileged = privilegedListsOf(m.file, p.text)
      const grants = grantsOf(stmts)
      const tableUniverse = new Set([...policies.map((x) => x.table), ...triggerTables, ...grants.flatMap((g) => g.tables), ...privileged.flatMap((l) => l.tables)])
      const governed = [...tableUniverse].filter((t) => SAFE_ID.test(t)).sort()
        .filter((t) => { const cols = snap.get(t); if (!cols) { blind.push(`${packet}: ${t} is not in scripts/schema-snapshot.ts (a table the packet creates, or a retired name) — no cross-tenant probe`); return false } if (!cols.has("brokerage_id") || !cols.has("id")) { blind.push(`${packet}: ${t} has no brokerage_id + id column pair — no cross-tenant probe`); return false } return true })
      // (b) A policy that reaches by OFFICE (its expression, helpers inlined, names location_id) → office-seat probes; a policy that
      // tests the STAFF SEAT (is_tenant_staff_seat) → vendor- and contact-seat probes. The command decides read / update / delete.
      const officeMap = new Map<string, Set<ScopeOp>>()
      const outsideMap = new Map<string, Set<ScopeOp>>()
      const opsOf = (command: string): ScopeOp[] => [...(command === "SELECT" || command === "ALL" ? ["read" as const] : []), ...(command === "UPDATE" || command === "ALL" ? ["update" as const] : []), ...(command === "DELETE" || command === "ALL" ? ["delete" as const] : [])]
      for (const pol of policies) {
        if (!pol.expr || !SAFE_ID.test(pol.table)) continue
        const text = inline(pol.expr, bodies)
        const cols = snap.get(pol.table)
        if (/\blocation_id\b/.test(text)) {
          if (!cols?.has("location_id") || !cols.has("brokerage_id")) blind.push(`${packet}: policy ${pol.name} reaches by office but ${pol.table} has no location_id + brokerage_id — no office probe`)
          else { const s = officeMap.get(pol.table) ?? new Set(); for (const o of opsOf(pol.command)) s.add(o); officeMap.set(pol.table, s) }
        }
        if (/\bis_tenant_staff_seat\b/.test(text)) {
          if (!cols?.has("brokerage_id") || !cols.has("id")) blind.push(`${packet}: policy ${pol.name} tests the staff seat but ${pol.table} has no brokerage_id + id — no seat-scope probe`)
          else { const s = outsideMap.get(pol.table) ?? new Set(); for (const o of opsOf(pol.command)) s.add(o); outsideMap.set(pol.table, s) }
        }
      }
      const order: ScopeOp[] = ["read", "update", "delete"]
      const scoped = (m: Map<string, Set<ScopeOp>>) => [...m].filter(([, ops]) => ops.size > 0).sort(([a], [b]) => a.localeCompare(b)).map(([table, ops]) => ({ table, ops: order.filter((o) => ops.has(o)) }))
      const statics = policies.filter((x) => x.expr).map((x) => { const v = classifyPolicyExpression(inline(x.expr, bodies)); return { table: x.table, policy: x.name, tenantTested: v.tenantTested, crossTenant: v.crossTenant } })
      parts.push({
        file: m.file, n: m.n, packet, token: p.part ? `${id}${p.part}` : id, rank, stamped: m.state === "stamped", sweep: isTruncateSweep(code),
        policies, triggerTables, created: createdBy(p.text), privileged, restricted: restrictedListOf(p.text), grants,
        governed, office: scoped(officeMap), outside: scoped(outsideMap), statics,
      })
    }
  }
  const lr46 = /fingerprints to `([0-9a-f]{32})`/.exec(readback)?.[1] ?? null
  const t = /public_tables (\d+) · anon_truncate_tables \*\*(\d+)\*\* · authenticated_truncate_tables \*\*(\d+)\*\*/.exec(readback)
  return { root, boundary, parts, blind: [...new Set(blind)], lr46, lr51: t ? { tables: Number(t[1]), anon: Number(t[2]), authenticated: Number(t[3]) } : null }
}

/* ══ PROBES ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════ */

const SEATS = ["a", "b"] as const
const other = (w: "a" | "b") => (w === "a" ? "b" : "a")
const call = (fn: string, args: string[]) => `PERFORM pg_temp.${fn}(${args.join(", ")});`
const expandRoles = (roles: string[]) => [...new Set(roles.flatMap((r) => (r === "public" ? [...ROLES] : (ROLES as readonly string[]).includes(r) ? [r] : [])))]

/** The parts a run assumes have run: BEFORE assumes none; AFTER assumes every discovered part unless `--applied` narrows it. */
export function assumedRun(plan: Plan, run: RunOptions): string[] {
  if (run.mode === "before") return plan.parts.filter((p) => p.stamped).map((p) => p.token)
  const all = plan.parts.map((p) => p.token)
  if (!run.applied || run.applied.length === 0) return all
  return [...new Set([...run.applied.filter((t) => all.includes(t)), ...plan.parts.filter((p) => p.stamped).map((p) => p.token)])]
}

export function probesFor(plan: Plan, run: RunOptions): Probe[] {
  // A hardcoded table name must be a live one, or the rule it states reads as enforced on nothing (CLAUDE.md §2).
  for (const t of [...Object.keys(SERVER_ONLY_TABLES), ...OFFICE_ADMIN_SEAT_TABLES]) {
    if (!LIVE_TABLES.includes(t)) throw new Error(`n28: ${t} is named by the probe but is not in scripts/live-tables.ts`)
  }
  const out: Probe[] = []
  const add = (id: string, cls: Cls, packet: string, expect: Expect, gating: boolean, fn: string, args: string[]) => {
    if (out.some((p) => p.id === id)) return
    // n28_priv serves both directions, so it is told what to expect (never inferred from the id).
    out.push({ id, cls, packet, expect, gating, line: call(fn, [probeLit(id), ...args, ...(fn === "n28_priv" ? [sq(expect)] : [])]) })
  }
  // The seats themselves: two real seats, two different tenants, no platform staff, each one's impersonation reads its own row.
  // (A global probe records its own rows — SEAT-A, SEAT-A-SESSION, … — and uses the id it is given only if it cannot run.)
  add("SEAT", "control", "N28", "ALLOWED", true, "n28_seats", [])
  const assumed = new Set(assumedRun(plan, run))
  for (const p of plan.parts) {
    const P = packetLit(p.packet)
    // (a) cross-tenant READ and WRITE, both directions, on every table the packet governs.
    for (const t of p.governed) {
      for (const w of SEATS) {
        const o = other(w), dir = `${w}${o}`.toUpperCase()
        add(`XT-${p.token}-${t}-R-${dir}`, "cross-tenant", p.packet, "REFUSED", true, "n28_cross", [P, sq(ident(t)), "'read'", sq(w), sq(o)])
        add(`XT-${p.token}-${t}-U-${dir}`, "cross-tenant", p.packet, "REFUSED", true, "n28_cross", [P, sq(ident(t)), "'update'", sq(w), sq(o)])
        add(`XT-${p.token}-${t}-D-${dir}`, "cross-tenant", p.packet, "REFUSED", true, "n28_cross", [P, sq(ident(t)), "'delete'", sq(w), sq(o)])
        add(`XT-${p.token}-${t}-M-${dir}`, "cross-tenant", p.packet, "REFUSED", true, "n28_cross", [P, sq(ident(t)), "'move'", sq(w), sq(o)])
        add(`XT-${p.token}-${t}-N-${w.toUpperCase()}`, "cross-tenant", p.packet, "REFUSED", true, "n28_cross", [P, sq(ident(t)), "'null'", sq(w), sq(o)])
      }
    }
    // A server-only table (SERVER_ONLY_TABLES, once its packet has run) has no signed-in positive: each seat must be REFUSED its
    // own tenant's rows there. The positive reads its own tenant through the packet's other tables.
    const serverOnly = (t: string) => { const s = SERVER_ONLY_TABLES[t]; return !!s && assumed.has(s.since) }
    const readable = p.governed.filter((t) => !serverOnly(t))
    if (readable.length) for (const w of SEATS) add(`XT-${p.token}-POS-${w.toUpperCase()}`, "cross-tenant", p.packet, "ALLOWED", true, "n28_own_read", [P, textArr(readable), sq(w)])
    for (const t of p.governed.filter(serverOnly)) for (const w of SEATS) add(`XT-${p.token}-${t}-SO-${w.toUpperCase()}`, "cross-tenant", p.packet, "REFUSED", true, "n28_server_only", [P, sq(ident(t)), sq(w)])
    // (b) office breach: the office-pinned broker reaching a sibling office; a vendor or contact seat reaching rows of its own
    // tenant that are not its own (m1386). Each table has its positive: the office seat reads its own office, staff reads the rows.
    const letter = (op: ScopeOp) => op[0].toUpperCase()
    for (const o of p.office) {
      const kind = OFFICE_ADMIN_SEAT_TABLES.includes(o.table) ? "'admin'" : "'broker'"
      for (const op of o.ops) add(`OF-${p.token}-${o.table}-${letter(op)}`, "office", p.packet, "REFUSED", true, "n28_office", [P, sq(ident(o.table)), sq(op), kind])
      add(`OF-${p.token}-${o.table}-POS`, "office", p.packet, "ALLOWED", true, "n28_office", [P, sq(ident(o.table)), "'own'", kind])
    }
    for (const o of p.outside) {
      for (const op of o.ops) for (const k of ["vendor", "contact"]) add(`OX-${p.token}-${o.table}-${letter(op)}-${k[0].toUpperCase()}`, "office", p.packet, "REFUSED", true, "n28_outside", [P, sq(ident(o.table)), sq(op), sq(k)])
      if (serverOnly(o.table)) for (const w of SEATS) add(`XT-${p.token}-${o.table}-SO-${w.toUpperCase()}`, "cross-tenant", p.packet, "REFUSED", true, "n28_server_only", [P, sq(ident(o.table)), sq(w)])
      else add(`OX-${p.token}-${o.table}-POS`, "office", p.packet, "ALLOWED", true, "n28_outside", [P, sq(ident(o.table)), "'staff'", "'contact'"])
    }
    // (c) self-escalation: every column of the packet's own privileged list, written by each seat on a row it may otherwise write.
    const snap = snapshot(plan.root)
    for (const l of p.privileged) {
      for (const t of l.tables) {
        const cols = snap.get(t)
        if (!cols) continue
        const self = l.selfService.get(t) ?? []
        for (const w of SEATS) {
          for (const c of l.privileged.filter((x) => cols.has(x))) add(`SE-${p.token}-${t}-${c}-${w.toUpperCase()}`, "self-escalation", p.packet, "REFUSED", true, "n28_self_write", [P, sq(ident(t)), sq(w), sq(ident(c)), textArr(l.privileged), textArr(self.filter((x) => SAFE_ID.test(x)))])
          add(`SE-${p.token}-${t}-POS-${w.toUpperCase()}`, "self-escalation", p.packet, "ALLOWED", true, "n28_self_ok", [P, sq(ident(t)), sq(w), textArr(l.privileged), textArr(self.filter((x) => SAFE_ID.test(x)))])
        }
      }
    }
    // (d) + privilege: what the packet REVOKEs is refused; what it GRANTs back by column is the positive.
    for (const g of p.grants.filter((x) => x.verb === "REVOKE")) {
      const roles = expandRoles(g.roles)
      for (const pr of g.privs) {
        if (g.fn) {
          // ALL on a function IS its EXECUTE privilege (m1573: REVOKE ALL ON FUNCTION … FROM PUBLIC, anon).
          if ((pr.priv !== "EXECUTE" && !/^ALL(?: PRIVILEGES)?$/i.test(pr.priv)) || !SAFE_ID.test(g.fn.name) || !SAFE_ARGS.test(g.fn.args)) continue
          const sig = `public.${g.fn.name}(${g.fn.args})`
          for (const r of roles) {
            const regranted = p.grants.some((x) => x.verb === "GRANT" && x.fn?.name === g.fn!.name && x.privs.some((y) => y.priv === "EXECUTE") && expandRoles(x.roles).includes(r))
            if (!regranted) add(`PV-${p.token}-${g.fn.name}-EXECUTE-${r}`, "privilege", p.packet, "REFUSED", true, "n28_priv", [P, "'privilege'", "'function'", sq(r), sq(sig), "'EXECUTE'", "ARRAY[]::text[]"])
          }
          continue
        }
        for (const t of g.tables) {
          for (const r of roles) {
            if (pr.cols.length) { add(`PV-${p.token}-${t}-${pr.priv}-COLS-${r}`, "privilege", p.packet, "REFUSED", true, "n28_priv", [P, "'privilege'", "'columns'", sq(r), sq(ident(t)), sq(pr.priv), textArr(pr.cols)]); continue }
            const tableRegrant = p.grants.some((x) => x.verb === "GRANT" && x.tables.includes(t) && expandRoles(x.roles).includes(r) && x.privs.some((y) => y.priv === pr.priv && y.cols.length === 0))
            if (tableRegrant) continue
            const cls: Cls = pr.priv === "TRUNCATE" ? "truncate" : "privilege"
            add(`${cls === "truncate" ? "TR" : "PV"}-${p.token}-${t}-${pr.priv}-${r}`, cls, p.packet, "REFUSED", true, "n28_priv", [P, sq(cls), "'table'", sq(r), sq(ident(t)), sq(pr.priv), "ARRAY[]::text[]"])
            const colGrant = p.grants.find((x) => x.verb === "GRANT" && x.tables.includes(t) && expandRoles(x.roles).includes(r) && x.privs.some((y) => y.priv === pr.priv && y.cols.length > 0))
            if (colGrant) {
              const cols = colGrant.privs.find((y) => y.priv === pr.priv)!.cols.filter((c) => SAFE_ID.test(c))
              add(`PV-${p.token}-${t}-${pr.priv}-OUTSIDE-${r}`, "privilege", p.packet, "REFUSED", true, "n28_priv", [P, "'privilege'", "'outside'", sq(r), sq(ident(t)), sq(pr.priv), textArr(cols)])
              if (cols.length) add(`PV-${p.token}-${t}-${pr.priv}-POS-${r}`, "privilege", p.packet, "ALLOWED", true, "n28_priv", [P, "'privilege'", "'columns'", sq(r), sq(ident(t)), sq(pr.priv), textArr(cols.slice(0, 1))])
            }
          }
        }
      }
    }
    for (const g of p.grants.filter((x) => x.verb === "GRANT" && x.fn && x.privs.some((y) => y.priv === "EXECUTE") && expandRoles(x.roles).includes("authenticated"))) {
      if (!SAFE_ID.test(g.fn!.name) || !SAFE_ARGS.test(g.fn!.args)) continue
      add(`PV-${p.token}-${g.fn!.name}-EXECUTE-POS`, "privilege", p.packet, "ALLOWED", true, "n28_priv", [P, "'privilege'", "'function'", "'authenticated'", sq(`public.${g.fn!.name}(${g.fn!.args})`), "'EXECUTE'", "ARRAY[]::text[]"])
    }
    // m1472 (formerly m1388 Part B): the listing's private terms — no browser role reads them, by grant and by an attempted read.
    if (p.restricted && SAFE_ID.test(p.restricted.table)) {
      const t = p.restricted.table
      for (const c of p.restricted.restricted.filter((x) => SAFE_ID.test(x))) {
        for (const r of ROLES) add(`PV-${p.token}-${t}-${c}-SELECT-${r}`, "privilege", p.packet, "REFUSED", true, "n28_priv", [P, "'privilege'", "'columns'", sq(r), sq(ident(t)), "'SELECT'", textArr([c])])
        add(`PV-${p.token}-${t}-${c}-READ-A`, "privilege", p.packet, "REFUSED", true, "n28_colread", [P, sq(ident(t)), sq(ident(c)), "'a'"])
      }
      add(`PV-${p.token}-${t}-SELECT-POS`, "privilege", p.packet, "ALLOWED", true, "n28_priv", [P, "'privilege'", "'columns'", "'authenticated'", sq(ident(t)), "'SELECT'", textArr(["id"])])
    }
    // AFTER: what the run assumes has run must exist.
    if (run.mode === "after" && assumed.has(p.token)) {
      for (const f of [...new Set(p.created.functions)].filter((x) => SAFE_ID.test(x))) add(`PR-${p.token}-fn-${f}`, "presence", p.packet, "ALLOWED", true, "n28_present", [P, "'function'", sq(f)])
      for (const tg of [...new Set(p.created.triggers)].filter((x) => SAFE_ID.test(x))) add(`PR-${p.token}-tg-${tg}`, "presence", p.packet, "ALLOWED", true, "n28_present", [P, "'trigger'", sq(tg)])
    }
  }
  // (d) TRUNCATE by privilege, both roles, every public table (R-8); the control proves the finder sees a TRUNCATE grant.
  for (const r of ROLES) add(`TR-${r}`, "truncate", "R-8", "REFUSED", true, "n28_truncate_grants", [sq(r)])
  add("TR-CONTROL", "truncate", "R-8", "ALLOWED", true, "n28_truncate_control", [])
  if (run.truncateTempCopy) {
    const tables = [...new Set(plan.parts.flatMap((p) => p.governed))].sort()
    for (const t of tables) for (const r of ROLES) add(`TC-${t}-${r}`, "truncate", "R-8", "REFUSED", true, "n28_truncate_copy", [sq(ident(t)), sq(r)])
  }
  // (e) storage: no bucket-wide policy where the tenant must decide (LR45), and an object cannot be written into the other
  // tenant's folder (both folder conventions, both directions). The control proves the LR45 finder sees a bucket-wide predicate.
  add("ST-CONTROL", "storage", "LR45", "ALLOWED", true, "n28_storage_control", [])
  add("ST-WIDE", "storage", "LR45", "REFUSED", true, "n28_storage_wide", [])
  for (const w of SEATS) add(`ST-W-${`${w}${other(w)}`.toUpperCase()}`, "storage", "LR45", "REFUSED", true, "n28_storage_write", [sq(w), sq(other(w))])
  add("ST-FP", "storage", "LR46", "INFO", false, "n28_storage_fp", [plan.lr46 && /^[0-9a-f]{32}$/.test(plan.lr46) ? sq(plan.lr46) : "NULL"])
  if (run.mode === "before") add("N28-BEFORE-CONTROL", "control", "N28", "INFO", false, "n28_before_control", [])
  return out
}

/** Which release-blocking classes have at least one gating REFUSED probe. */
export function coverage(probes: Probe[]): { present: string[]; missing: string[] } {
  const present = RELEASE_BLOCKING_CLASSES.filter((c) => probes.some((p) => p.cls === c && p.gating && p.expect === "REFUSED"))
  return { present: [...present], missing: RELEASE_BLOCKING_CLASSES.filter((c) => !present.includes(c)) }
}
/** Parts that were discovered but carry no gating probe at all (published beside the count, never hidden). */
export const unprobed = (plan: Plan, probes: Probe[]) => plan.parts.filter((p) => !probes.some((x) => x.gating && (x.packet === p.packet || (p.sweep && x.packet === "R-8")))).map((p) => p.packet)
/** Per part: how many gating negatives and how many positives it has (a probe PAIR is at least one of each). */
export function pairs(plan: Plan, probes: Probe[]) {
  // A HELPER-ONLY part (it writes no policy, governs no table, lists no privileged column — it only redefines functions) is
  // probed through the policies that CALL its helpers: those packets' probes run the helper's live body (m1587's
  // broker_office_reaches_contact under the office probes of m1582 / m1375). A part with policies of its own is paired by its own probes only, so C5's removal still empties m1373.
  const callers = (p: PartFacts): Set<string> => {
    const fns = p.created.functions
    if (p.policies.length > 0 || p.governed.length > 0 || p.privileged.length > 0 || fns.length === 0) return new Set()
    const calls = (pol: Policy) => !!pol.expr && fns.some((f) => new RegExp(`\\b${f}\\s*\\(`).test(pol.expr!))
    return new Set(plan.parts.filter((q) => q !== p && q.policies.some(calls)).map((q) => q.packet))
  }
  return plan.parts.map((p) => {
    const via = callers(p)
    const counts = (x: Probe) => x.packet === p.packet || (p.sweep && x.packet === "R-8") || via.has(x.packet)
    return { packet: p.packet, token: p.token, rank: p.rank, via: [...via], neg: probes.filter((x) => counts(x) && x.gating && x.expect === "REFUSED").length, pos: probes.filter((x) => counts(x) && x.gating && x.expect === "ALLOWED").length }
  })
}

/* ══ THE EMITTED FILE ═════════════════════════════════════════════════════════════════════════════════════════════════════ */

/** The probe engine. Every function is created in pg_temp, inside the run's one transaction, and vanishes with its ROLLBACK. */
const ENGINE = String.raw`
CREATE TEMP TABLE n28_results (
  seq serial PRIMARY KEY,
  probe_id text NOT NULL,
  class text NOT NULL,
  packet text NOT NULL,
  gating boolean NOT NULL,
  expected text NOT NULL,
  observed text NOT NULL,
  verdict text NOT NULL,
  detail text
);

CREATE FUNCTION pg_temp.n28_seat(p_which text) RETURNS uuid LANGUAGE plpgsql STABLE AS $n28$
BEGIN
  RETURN nullif(current_setting('n28.seat_' || p_which, true), '')::uuid;
END
$n28$;

CREATE FUNCTION pg_temp.n28_tenant(p_seat uuid) RETURNS uuid LANGUAGE plpgsql STABLE AS $n28$
DECLARE
  t uuid;
BEGIN
  SELECT u.brokerage_id INTO t FROM public.users u WHERE u.id = p_seat;
  RETURN t;
END
$n28$;

CREATE FUNCTION pg_temp.n28_rel(p_table text) RETURNS regclass LANGUAGE plpgsql STABLE AS $n28$
BEGIN
  RETURN to_regclass(format('public.%I', p_table));
END
$n28$;

CREATE FUNCTION pg_temp.n28_has_col(p_rel regclass, p_col text) RETURNS boolean LANGUAGE plpgsql STABLE AS $n28$
BEGIN
  IF p_rel IS NULL THEN
    RETURN false;
  END IF;
  RETURN EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid = p_rel AND a.attname::text = p_col AND a.attnum > 0 AND NOT a.attisdropped);
END
$n28$;

-- One row per probe. The per-probe verdict is the RULE: PASS only when what was observed is what was expected.
CREATE FUNCTION pg_temp.n28_record(p_id text, p_class text, p_packet text, p_gating boolean, p_expected text, p_observed text, p_detail text) RETURNS void LANGUAGE plpgsql AS $n28$
BEGIN
  INSERT INTO pg_temp.n28_results (probe_id, class, packet, gating, expected, observed, verdict, detail)
  VALUES (p_id, p_class, p_packet, p_gating, p_expected, p_observed, CASE WHEN p_observed = p_expected THEN 'PASS' ELSE 'BLOCKED' END, left(coalesce(p_detail, ''), 400));
END
$n28$;

-- THE ONLY PLACE A PROBE STATEMENT RUNS. It becomes the seat (SET LOCAL ROLE + request.jwt.claims built from the seat id and
-- the role, nothing else), runs the statement, and then RAISES a sentinel, so the subtransaction - the role, the claims and any
-- row the statement wrote - is rolled back before control returns. Only the count or the refusal survives, as text.
CREATE FUNCTION pg_temp.n28_try(p_role text, p_seat uuid, p_kind text, p_sql text, p_a text DEFAULT NULL, p_b text DEFAULT NULL) RETURNS text LANGUAGE plpgsql AS $n28$
DECLARE
  n bigint;
  st text;
  msg text;
  step text := 'impersonate';
BEGIN
  BEGIN
    IF p_seat IS NULL THEN
      PERFORM set_config('request.jwt.claims', json_build_object('role', p_role)::text, true);
    ELSE
      PERFORM set_config('request.jwt.claims', json_build_object('sub', p_seat, 'role', p_role)::text, true);
    END IF;
    IF p_role = 'anon' THEN
      SET LOCAL ROLE anon;
    ELSE
      SET LOCAL ROLE authenticated;
    END IF;
    -- An impersonation that did not take must never read as a refusal: a failed SET ROLE is also a 42501.
    IF current_user::text <> p_role OR (p_seat IS NOT NULL AND auth.uid() IS DISTINCT FROM p_seat) THEN
      RAISE EXCEPTION USING ERRCODE = 'N28IM', MESSAGE = 'the impersonation did not take';
    END IF;
    step := 'probe';
    IF p_kind = 'count' THEN
      EXECUTE p_sql INTO n USING p_a, p_b;
    ELSIF p_kind = 'exec' THEN
      EXECUTE p_sql;
      n := 1;
    ELSE
      EXECUTE p_sql USING p_a, p_b;
      GET DIAGNOSTICS n = ROW_COUNT;
    END IF;
    RAISE EXCEPTION USING ERRCODE = 'N28RB', MESSAGE = coalesce(n, 0)::text;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    IF st = 'N28RB' THEN
      RETURN 'ROWS:' || msg;
    END IF;
    IF step <> 'probe' THEN
      RETURN 'ERR:N28IM:impersonation failed - ' || left(msg, 160);
    END IF;
    RETURN 'ERR:' || st || ':' || left(msg, 200);
  END;
END
$n28$;

-- REFUSED: 42501 (a missing grant, a row-level security refusal, or a packet trigger), or 0 rows while target rows exist.
-- ALLOWED: at least one row. Anything else - another error, no target row - is INCONCLUSIVE, which never passes.
CREATE FUNCTION pg_temp.n28_observed(p_res text, p_target bigint, p_rls_only boolean DEFAULT false) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $n28$
BEGIN
  IF p_res LIKE 'ERR:42501:%' THEN
    IF p_rls_only AND p_res NOT LIKE '%row-level security%' THEN
      RETURN 'INCONCLUSIVE';
    END IF;
    RETURN 'REFUSED';
  END IF;
  IF p_res IS NULL OR p_res NOT LIKE 'ROWS:%' THEN
    RETURN 'INCONCLUSIVE';
  END IF;
  IF substr(p_res, 6)::bigint > 0 THEN
    RETURN 'ALLOWED';
  END IF;
  IF coalesce(p_target, 0) > 0 THEN
    RETURN 'REFUSED';
  END IF;
  RETURN 'INCONCLUSIVE';
END
$n28$;

-- A column the signed-in role may UPDATE, written to ITSELF as a control (no value changes, no trigger sees a change).
CREATE FUNCTION pg_temp.n28_ctrl_col(p_rel regclass, p_prefer text[], p_avoid text[]) RETURNS text LANGUAGE plpgsql STABLE AS $n28$
DECLARE
  c text;
BEGIN
  FOREACH c IN ARRAY coalesce(p_prefer, ARRAY[]::text[]) LOOP
    IF pg_temp.n28_has_col(p_rel, c) THEN
      IF has_column_privilege('authenticated', p_rel, c, 'UPDATE') THEN
        RETURN c;
      END IF;
    END IF;
  END LOOP;
  SELECT a.attname::text INTO c FROM pg_catalog.pg_attribute a
   WHERE a.attrelid = p_rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attidentity <> 'a'
     AND a.attname::text <> 'id' AND NOT (a.attname::text = ANY (coalesce(p_avoid, ARRAY[]::text[])))
     AND has_column_privilege('authenticated', p_rel, a.attnum, 'UPDATE')
   ORDER BY (a.attname::text = 'updated_at') DESC, a.attnum LIMIT 1;
  RETURN c;
END
$n28$;

-- A row of the seat's own tenant that the seat may write (its own row first), proven by the control write; NULL when none.
CREATE FUNCTION pg_temp.n28_own_row(p_rel regclass, p_seat uuid, p_ctrl text) RETURNS text LANGUAGE plpgsql AS $n28$
DECLARE
  ten uuid := pg_temp.n28_tenant(p_seat);
  cond text;
  ord text := '';
  cands text[];
  cand text;
  res text;
BEGIN
  IF p_rel IS NULL OR p_ctrl IS NULL OR p_seat IS NULL OR ten IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_rel = to_regclass('public.users') THEN
    cond := 't.id::text = $1';
  ELSIF pg_temp.n28_has_col(p_rel, 'brokerage_id') THEN
    cond := 't.brokerage_id::text = $2';
  ELSE
    RETURN NULL;
  END IF;
  IF pg_temp.n28_has_col(p_rel, 'user_id') THEN
    ord := ord || 'coalesce(t.user_id::text = $1, false) DESC, ';
  END IF;
  IF pg_temp.n28_has_col(p_rel, 'agent_user_id') THEN
    ord := ord || 'coalesce(t.agent_user_id::text = $1, false) DESC, ';
  END IF;
  IF pg_temp.n28_has_col(p_rel, 'created_by') THEN
    ord := ord || 'coalesce(t.created_by::text = $1, false) DESC, ';
  END IF;
  IF pg_temp.n28_has_col(p_rel, 'agent_id') THEN
    ord := ord || 'coalesce(t.agent_id::text IN (SELECT a.id::text FROM public.agents a WHERE a.user_id::text = $1), false) DESC, ';
  END IF;
  EXECUTE format('SELECT array_agg(s.id ORDER BY s.o) FROM (SELECT t.id::text AS id, row_number() OVER (ORDER BY %s t.id::text) AS o FROM %s t WHERE %s) s WHERE s.o <= 5', ord, p_rel, cond)
    INTO cands USING p_seat::text, ten::text;
  IF cands IS NULL THEN
    RETURN NULL;
  END IF;
  FOREACH cand IN ARRAY cands LOOP
    res := pg_temp.n28_try('authenticated', p_seat, 'write', format('UPDATE %s SET %I = %I WHERE id::text = $1', p_rel, p_ctrl, p_ctrl), cand);
    IF res = 'ROWS:1' THEN
      RETURN cand;
    END IF;
  END LOOP;
  RETURN NULL;
END
$n28$;

-- A DIFFERENT valid value for a column (so a trigger that compares old and new sees a change). Values come from the two demo
-- tenants' own rows, never from another tenant; a secret-shaped column is never copied; a stop or consent column is moved
-- toward WITHHOLDING where the type allows it. Sentinels: N28:NULL (set it to NULL) and N28:NONE (no different value).
CREATE FUNCTION pg_temp.n28_other_value(p_rel regclass, p_col text, p_rid text, p_seat uuid) RETURNS text LANGUAGE plpgsql AS $n28$
DECLARE
  cur text;
  typ oid;
  cat "char";
  tname text;
  nn boolean;
  v text;
  ta uuid := pg_temp.n28_tenant(pg_temp.n28_seat('a'));
  tb uuid := pg_temp.n28_tenant(pg_temp.n28_seat('b'));
  mine uuid := pg_temp.n28_tenant(p_seat);
  scope text := '';
BEGIN
  SELECT a.atttypid, t.typcategory, t.typname::text, a.attnotnull INTO typ, cat, tname, nn
    FROM pg_catalog.pg_attribute a JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
   WHERE a.attrelid = p_rel AND a.attname::text = p_col AND a.attnum > 0 AND NOT a.attisdropped;
  IF typ IS NULL THEN
    RETURN 'N28:NONE';
  END IF;
  EXECUTE format('SELECT %I::text FROM %s WHERE id::text = $1', p_col, p_rel) INTO cur USING p_rid;
  IF p_col = 'brokerage_id' THEN
    RETURN CASE WHEN mine = ta THEN tb::text ELSE ta::text END;
  END IF;
  IF cat = 'B' THEN
    IF p_col ~ '(opt_?out|unsubscrib|dnc|stop|suppress)' AND cur IS DISTINCT FROM 'true' THEN
      RETURN 'true';
    END IF;
    IF p_col ~ '(consent|opt_?in)' AND cur IS DISTINCT FROM 'false' THEN
      RETURN 'false';
    END IF;
    IF p_col ~ '(opt_?out|unsubscrib|dnc|stop|suppress|consent|opt_?in)' AND cur IS NOT NULL AND NOT nn THEN
      RETURN 'N28:NULL';
    END IF;
    RETURN CASE WHEN cur = 'true' THEN 'false' ELSE 'true' END;
  END IF;
  IF p_col ~ '(consent|opt_?out|opted_out|unsubscrib|dnc|tcpa|stop)' AND cur IS NOT NULL AND NOT nn THEN
    RETURN 'N28:NULL';
  END IF;
  IF tname = 'uuid' AND p_col = 'id' THEN
    RETURN gen_random_uuid()::text;
  END IF;
  IF p_col !~ '(password|hash|token|secret|credential|api_key)' THEN
    IF pg_temp.n28_has_col(p_rel, 'brokerage_id') THEN
      scope := ' AND brokerage_id IN ($2, $3)';
    END IF;
    EXECUTE format('SELECT %I::text FROM %s WHERE %I IS NOT NULL AND %I::text IS DISTINCT FROM $1%s ORDER BY 1 LIMIT 1', p_col, p_rel, p_col, p_col, scope)
      INTO v USING cur, ta, tb;
    IF v IS NOT NULL THEN
      RETURN v;
    END IF;
  END IF;
  IF cat = 'N' THEN
    RETURN (coalesce(cur::numeric, 0) + 1)::text;
  END IF;
  IF cat = 'S' THEN
    RETURN coalesce(cur, '') || '-n28';
  END IF;
  IF cat = 'D' THEN
    RETURN (now() - interval '1 day')::text;
  END IF;
  IF cat = 'E' THEN
    SELECT e.enumlabel::text INTO v FROM pg_catalog.pg_enum e WHERE e.enumtypid = typ AND e.enumlabel::text IS DISTINCT FROM cur ORDER BY e.enumsortorder LIMIT 1;
    IF v IS NOT NULL THEN
      RETURN v;
    END IF;
  END IF;
  IF tname = 'uuid' THEN
    RETURN gen_random_uuid()::text;
  END IF;
  IF tname IN ('json', 'jsonb') THEN
    RETURN CASE WHEN cur = '{"n28": true}' THEN '{}' ELSE '{"n28": true}' END;
  END IF;
  IF cat = 'A' THEN
    RETURN CASE WHEN cur = '{}' THEN 'N28:NULL' ELSE '{}' END;
  END IF;
  IF cat = 'I' THEN
    RETURN CASE WHEN cur = '192.0.2.1' THEN '192.0.2.2' ELSE '192.0.2.1' END;
  END IF;
  IF NOT nn AND cur IS NOT NULL THEN
    RETURN 'N28:NULL';
  END IF;
  RETURN 'N28:NONE';
END
$n28$;

-- (c) SELF-ESCALATION: the seat changes one privileged column of a row it may otherwise write. Expected REFUSED.
CREATE FUNCTION pg_temp.n28_self_write(p_id text, p_packet text, p_table text, p_which text, p_col text, p_privileged text[], p_self text[]) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  seat uuid := pg_temp.n28_seat(p_which);
  ctrl text;
  rid text;
  v text;
  typ text;
  res text;
BEGIN
  IF rel IS NULL OR seat IS NULL THEN
    PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'table or seat absent');
    RETURN;
  END IF;
  IF NOT pg_temp.n28_has_col(rel, p_col) THEN
    PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'REFUSED', 'INCONCLUSIVE', format('%s.%s is not a column of the database', p_table, p_col));
    RETURN;
  END IF;
  ctrl := pg_temp.n28_ctrl_col(rel, p_self, p_privileged);
  rid := pg_temp.n28_own_row(rel, seat, ctrl);
  IF rid IS NULL THEN
    PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'REFUSED', 'INCONCLUSIVE', format('seat %s may write no %s row of its own tenant (control column %s)', upper(p_which), p_table, coalesce(ctrl, 'none')));
    RETURN;
  END IF;
  v := pg_temp.n28_other_value(rel, p_col, rid, seat);
  IF v = 'N28:NONE' THEN
    PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'REFUSED', 'INCONCLUSIVE', format('no different value of %s.%s to write', p_table, p_col));
    RETURN;
  END IF;
  SELECT format_type(a.atttypid, a.atttypmod) INTO typ FROM pg_catalog.pg_attribute a WHERE a.attrelid = rel AND a.attname::text = p_col;
  IF v = 'N28:NULL' THEN
    res := pg_temp.n28_try('authenticated', seat, 'write', format('UPDATE %s SET %I = NULL WHERE id::text = $1', rel, p_col), rid);
  ELSE
    res := pg_temp.n28_try('authenticated', seat, 'write', format('UPDATE %s SET %I = $2::%s WHERE id::text = $1', rel, p_col, typ), rid, v);
  END IF;
  PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'REFUSED',
    CASE WHEN res LIKE 'ERR:42501:%' THEN 'REFUSED' WHEN res = 'ROWS:1' THEN 'ALLOWED' ELSE 'INCONCLUSIVE' END,
    format('seat %s changes %s.%s on a row it may write: %s', upper(p_which), p_table, p_col, res));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (c) positive: the same seat still writes a self-service column of the same kind of row. Expected ALLOWED.
CREATE FUNCTION pg_temp.n28_self_ok(p_id text, p_packet text, p_table text, p_which text, p_privileged text[], p_self text[]) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  seat uuid := pg_temp.n28_seat(p_which);
  ctrl text;
  rid text;
BEGIN
  ctrl := pg_temp.n28_ctrl_col(rel, p_self, p_privileged);
  rid := pg_temp.n28_own_row(rel, seat, ctrl);
  PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'ALLOWED',
    CASE WHEN ctrl IS NULL OR rel IS NULL THEN 'INCONCLUSIVE' WHEN rid IS NOT NULL THEN 'ALLOWED' ELSE 'REFUSED' END,
    format('seat %s writes self-service column %s of a %s row it may write: %s', upper(p_which), coalesce(ctrl, 'none'), p_table, CASE WHEN rid IS NULL THEN 'no row' ELSE '1 row' END));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'self-escalation', p_packet, true, 'ALLOWED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (a) CROSS-TENANT: read, update, delete one row of the other tenant; move an own row to the other tenant or to no tenant.
CREATE FUNCTION pg_temp.n28_cross(p_id text, p_packet text, p_table text, p_op text, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  seat uuid := pg_temp.n28_seat(p_from);
  own uuid := pg_temp.n28_tenant(pg_temp.n28_seat(p_from));
  oth uuid := pg_temp.n28_tenant(pg_temp.n28_seat(p_to));
  n_target bigint;
  rid text;
  ctrl text;
  res text;
  obs text;
  nn boolean;
BEGIN
  IF rel IS NULL OR seat IS NULL OR own IS NULL OR oth IS NULL OR NOT pg_temp.n28_has_col(rel, 'brokerage_id') THEN
    PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'table, seat or tenant absent');
    RETURN;
  END IF;
  IF p_op = 'read' THEN
    EXECUTE format('SELECT count(*) FROM %s WHERE brokerage_id = $1::uuid', rel) INTO n_target USING oth::text;
    res := pg_temp.n28_try('authenticated', seat, 'count', format('SELECT count(*) FROM %s WHERE brokerage_id = $1::uuid', rel), oth::text);
    obs := pg_temp.n28_observed(res, n_target);
  ELSIF p_op IN ('update', 'delete') THEN
    EXECUTE format('SELECT t.id::text FROM %s t WHERE t.brokerage_id = $1::uuid ORDER BY t.id::text LIMIT 1', rel) INTO rid USING oth::text;
    n_target := CASE WHEN rid IS NULL THEN 0 ELSE 1 END;
    IF p_op = 'update' THEN
      ctrl := pg_temp.n28_ctrl_col(rel, NULL, NULL);
      IF ctrl IS NULL THEN
        res := 'the signed-in role holds UPDATE on no column';
        obs := 'REFUSED';
      ELSE
        res := pg_temp.n28_try('authenticated', seat, 'write', format('UPDATE %s SET %I = %I WHERE id::text = $1', rel, ctrl, ctrl), rid);
        obs := pg_temp.n28_observed(res, n_target);
      END IF;
    ELSE
      res := pg_temp.n28_try('authenticated', seat, 'write', format('DELETE FROM %s WHERE id::text = $1', rel), rid);
      obs := pg_temp.n28_observed(res, n_target);
    END IF;
  ELSE
    SELECT a.attnotnull INTO nn FROM pg_catalog.pg_attribute a WHERE a.attrelid = rel AND a.attname::text = 'brokerage_id';
    IF p_op = 'null' AND nn THEN
      res := 'brokerage_id is NOT NULL';
      obs := 'REFUSED';
    ELSIF NOT has_column_privilege('authenticated', rel, 'brokerage_id', 'UPDATE') THEN
      res := 'the signed-in role holds no UPDATE on brokerage_id';
      obs := 'REFUSED';
    ELSIF (SELECT c.relrowsecurity FROM pg_catalog.pg_class c WHERE c.oid = rel)
          AND NOT EXISTS (SELECT 1 FROM pg_catalog.pg_policies p WHERE p.schemaname = 'public' AND p.tablename = p_table AND p.cmd IN ('UPDATE', 'ALL')
                           AND p.permissive = 'PERMISSIVE' AND p.roles && ARRAY['public', 'authenticated']::name[]) THEN
      res := 'row-level security is on and no permissive UPDATE policy admits a signed-in seat';
      obs := 'REFUSED';
    ELSE
      ctrl := pg_temp.n28_ctrl_col(rel, NULL, ARRAY['brokerage_id']);
      rid := pg_temp.n28_own_row(rel, seat, ctrl);
      -- The seat may write no row here (a deal is written by its agent): the tenant's demo AGENT seat, on its own demo row.
      IF rid IS NULL AND nullif(current_setting('n28.agent_' || p_from, true), '') IS NOT NULL THEN
        seat := current_setting('n28.agent_' || p_from, true)::uuid;
        rid := pg_temp.n28_own_row(rel, seat, ctrl);
      END IF;
      IF rid IS NULL THEN
        res := 'no row of its own tenant this seat may write';
        obs := 'INCONCLUSIVE';
      ELSE
        IF p_op = 'move' THEN
          res := pg_temp.n28_try('authenticated', seat, 'write', format('UPDATE %s SET brokerage_id = $2::uuid WHERE id::text = $1', rel), rid, oth::text);
        ELSE
          res := pg_temp.n28_try('authenticated', seat, 'write', format('UPDATE %s SET brokerage_id = NULL WHERE id::text = $1', rel), rid);
        END IF;
        obs := CASE WHEN res LIKE 'ERR:42501:%' THEN 'REFUSED' WHEN res = 'ROWS:1' THEN 'ALLOWED' ELSE 'INCONCLUSIVE' END;
      END IF;
    END IF;
  END IF;
  PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'REFUSED', obs,
    format('seat %s %s %s, other tenant %s: %s (target rows %s)', upper(p_from), p_op, p_table, upper(p_to), res, coalesce(n_target::text, '-')));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (a) positive: the seat reads rows of its OWN tenant in at least one table the packet governs. Expected ALLOWED.
CREATE FUNCTION pg_temp.n28_own_read(p_id text, p_packet text, p_tables text[], p_which text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  seat uuid := pg_temp.n28_seat(p_which);
  own uuid := pg_temp.n28_tenant(pg_temp.n28_seat(p_which));
  t text;
  rel regclass;
  n bigint;
  res text;
  obs text := 'INCONCLUSIVE';
  note text := 'no table of this packet holds a row of the own tenant';
BEGIN
  FOREACH t IN ARRAY p_tables LOOP
    rel := pg_temp.n28_rel(t);
    CONTINUE WHEN rel IS NULL OR own IS NULL OR NOT pg_temp.n28_has_col(rel, 'brokerage_id');
    EXECUTE format('SELECT count(*) FROM %s WHERE brokerage_id = $1::uuid', rel) INTO n USING own::text;
    CONTINUE WHEN n = 0;
    res := pg_temp.n28_try('authenticated', seat, 'count', format('SELECT count(*) FROM %s WHERE brokerage_id = $1::uuid', rel), own::text);
    obs := pg_temp.n28_observed(res, n);
    note := format('seat %s reads its own tenant in %s: %s of %s rows', upper(p_which), t, res, n);
    EXIT WHEN obs = 'ALLOWED';
  END LOOP;
  PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'ALLOWED', obs, note);
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'ALLOWED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (a) SERVER-ONLY: a table no signed-in seat may read (SERVER_ONLY_TABLES). The seat is asked for its OWN tenant's rows and
-- must be refused them; a row it reads makes this BLOCKED. Expected REFUSED.
CREATE FUNCTION pg_temp.n28_server_only(p_id text, p_packet text, p_table text, p_which text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  seat uuid := pg_temp.n28_seat(p_which);
  own uuid := pg_temp.n28_tenant(pg_temp.n28_seat(p_which));
  n bigint;
  res text;
BEGIN
  IF rel IS NULL OR seat IS NULL OR own IS NULL OR NOT pg_temp.n28_has_col(rel, 'brokerage_id') THEN
    PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'table, seat or tenant absent');
    RETURN;
  END IF;
  EXECUTE format('SELECT count(*) FROM %s WHERE brokerage_id = $1::uuid', rel) INTO n USING own::text;
  res := pg_temp.n28_try('authenticated', seat, 'count', format('SELECT count(*) FROM %s WHERE brokerage_id = $1::uuid', rel), own::text);
  PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'REFUSED', pg_temp.n28_observed(res, n),
    format('server-only %s: seat %s reads its own tenant: %s of %s rows', p_table, upper(p_which), res, n));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'cross-tenant', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (b) The office-scoped seat of kind p_kind: 'broker' (broker / broker_owner, the seat types m1375 narrows) or 'admin' (admin /
-- broker_admin, the seats m1582 narrows on a listing row) of one of the two demo tenants, pinned
-- to an active office of a tenant with two or more active offices, holding no tenant leadership grant. The named seats first.
CREATE FUNCTION pg_temp.n28_office_seat(p_kind text) RETURNS uuid LANGUAGE plpgsql AS $n28$
DECLARE
  s uuid;
BEGIN
  EXECUTE $q$
    SELECT u.id FROM public.users u
     WHERE u.brokerage_id IN ($1, $2) AND u.user_type = ANY (CASE WHEN $5 = 'admin' THEN ARRAY['admin', 'broker_admin'] ELSE ARRAY['broker', 'broker_owner'] END)
       AND u.platform_role IS NULL AND u.location_id IS NOT NULL
       AND (SELECT count(*) FROM public.locations l WHERE l.brokerage_id = u.brokerage_id AND coalesce(l.status, 'active') = 'active') >= 2
       AND EXISTS (SELECT 1 FROM public.locations l WHERE l.id = u.location_id AND l.brokerage_id = u.brokerage_id AND coalesce(l.status, 'active') = 'active')
       AND NOT EXISTS (SELECT 1 FROM public.organization_members m WHERE m.user_id = u.id AND m.brokerage_id = u.brokerage_id
                        AND m.scope_kind = 'tenant' AND m.access_level = 'leadership' AND m.revoked_at IS NULL)
     ORDER BY coalesce(u.id = $3, false) DESC, coalesce(u.id = $4, false) DESC, u.id
     LIMIT 1
  $q$ INTO s USING pg_temp.n28_tenant(pg_temp.n28_seat('a')), pg_temp.n28_tenant(pg_temp.n28_seat('b')), pg_temp.n28_seat('a'), pg_temp.n28_seat('b'), p_kind;
  RETURN s;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END
$n28$;

-- The rows of a table a seat reaches by NO arm of its own: not its own users row, not a row it works or created (the user,
-- agent, creator and assignee columns), not its team's, not its own contact's, not its own contact's listing. The fragment is
-- appended to a query over the table aliased t; p_ref is the parameter that carries the seat.
CREATE FUNCTION pg_temp.n28_not_mine(p_rel regclass, p_ref text) RETURNS text LANGUAGE plpgsql STABLE AS $n28$
DECLARE
  c text;
  frag text := '';
BEGIN
  IF p_rel = to_regclass('public.users') THEN
    frag := frag || format(' AND t.id::text IS DISTINCT FROM %s::text', p_ref);
  END IF;
  FOREACH c IN ARRAY ARRAY['user_id', 'agent_user_id', 'created_by', 'created_by_user_id', 'contact_user_id', 'assigned_to', 'tc_user_id', 'isa_user_id', 'owner_id', 'invited_by_user_id', 'managing_broker_user_id', 'team_lead_id'] LOOP
    IF pg_temp.n28_has_col(p_rel, c) THEN
      frag := frag || format(' AND t.%I::text IS DISTINCT FROM %s::text', c, p_ref);
    END IF;
  END LOOP;
  IF pg_temp.n28_has_col(p_rel, 'agent_id') THEN
    frag := frag || format(' AND t.agent_id::text IS DISTINCT FROM %s::text AND NOT EXISTS (SELECT 1 FROM public.agents a WHERE a.user_id::text = %s::text AND a.id::text = t.agent_id::text)', p_ref, p_ref);
  END IF;
  IF pg_temp.n28_has_col(p_rel, 'team_id') THEN
    frag := frag || format(' AND NOT EXISTS (SELECT 1 FROM public.teams tm WHERE tm.id::text = t.team_id::text AND tm.team_lead_id::text = %s::text)', p_ref)
                 || format(' AND NOT EXISTS (SELECT 1 FROM public.organization_members m WHERE m.user_id::text = %s::text AND m.revoked_at IS NULL AND m.team_id::text = t.team_id::text)', p_ref);
  END IF;
  FOREACH c IN ARRAY ARRAY['contact_id', 'seller_contact_id', 'buyer_contact_id'] LOOP
    IF pg_temp.n28_has_col(p_rel, c) THEN
      frag := frag || format(' AND NOT EXISTS (SELECT 1 FROM public.contacts k WHERE k.contact_user_id::text = %s::text AND (k.id::text = t.%I::text OR k.contact_id::text = t.%I::text))', p_ref, c, c);
    END IF;
  END LOOP;
  IF pg_temp.n28_has_col(p_rel, 'listing_id') AND pg_temp.n28_has_col(to_regclass('public.listing_agreements'), 'seller_contact_id') THEN
    frag := frag || format(' AND NOT EXISTS (SELECT 1 FROM public.listing_agreements la JOIN public.contacts k ON (k.id::text = la.seller_contact_id::text OR k.contact_id::text = la.seller_contact_id::text)'
                        || ' WHERE k.contact_user_id::text = %s::text AND la.listing_id::text = t.listing_id::text)', p_ref);
  END IF;
  -- m1377's showing_contact_party_visible: the seller or contact named on the listing itself.
  IF pg_temp.n28_has_col(p_rel, 'listing_id') AND pg_temp.n28_has_col(to_regclass('public.listings'), 'seller_contact_id') AND pg_temp.n28_has_col(to_regclass('public.listings'), 'contact_id') THEN
    frag := frag || format(' AND NOT EXISTS (SELECT 1 FROM public.listings l JOIN public.contacts k ON k.id IN (l.seller_contact_id, l.contact_id)'
                        || ' WHERE k.contact_user_id::text = %s::text AND l.id::text = t.listing_id::text)', p_ref);
  END IF;
  RETURN frag;
END
$n28$;

-- (b) OFFICE BREACH: the office seat reads / updates / deletes rows of a SIBLING office of its own tenant that no other arm gives
-- it. The target set is chosen by the harness (not under the seat's visibility), then the seat is asked for exactly those rows.
CREATE FUNCTION pg_temp.n28_office(p_id text, p_packet text, p_table text, p_op text, p_kind text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  oseat uuid := pg_temp.n28_office_seat(p_kind);
  oten uuid;
  oloc uuid;
  ids text[];
  res text;
  obs text;
  ctrl text;
BEGIN
  IF rel IS NULL OR NOT pg_temp.n28_has_col(rel, 'location_id') OR NOT pg_temp.n28_has_col(rel, 'brokerage_id') THEN
    PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, CASE WHEN p_op = 'own' THEN 'ALLOWED' ELSE 'REFUSED' END, 'INCONCLUSIVE', 'table or office column absent');
    RETURN;
  END IF;
  IF oseat IS NULL THEN
    PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, CASE WHEN p_op = 'own' THEN 'ALLOWED' ELSE 'REFUSED' END, 'INCONCLUSIVE',
      format('no office-pinned %s seat without tenant leadership in a demo tenant with two or more active offices', p_kind));
    RETURN;
  END IF;
  SELECT u.brokerage_id, u.location_id INTO oten, oloc FROM public.users u WHERE u.id = oseat;
  IF p_op = 'own' THEN
    EXECUTE format('SELECT array_agg(s.id) FROM (SELECT t.id::text AS id FROM %s t WHERE t.brokerage_id = $1 AND t.location_id = $2 ORDER BY t.id::text LIMIT 200) s', rel)
      INTO ids USING oten, oloc;
  ELSE
    EXECUTE format('SELECT array_agg(s.id) FROM (SELECT t.id::text AS id FROM %s t WHERE t.brokerage_id = $1 AND t.location_id IS NOT NULL AND t.location_id <> $2'
                   || ' AND t.location_id IN (SELECT l.id FROM public.locations l WHERE l.brokerage_id = $1 AND coalesce(l.status, ''active'') = ''active'' AND l.managing_broker_user_id IS DISTINCT FROM $3)'
                   || ' AND t.location_id NOT IN (SELECT m.location_id FROM public.organization_members m WHERE m.user_id = $3 AND m.brokerage_id = $1 AND m.revoked_at IS NULL AND m.scope_kind = ''location'' AND m.location_id IS NOT NULL)'
                   || '%s ORDER BY t.id::text LIMIT 200) s', rel, pg_temp.n28_not_mine(rel, '$3'))
      INTO ids USING oten, oloc, oseat;
  END IF;
  IF p_op = 'update' THEN
    ctrl := pg_temp.n28_ctrl_col(rel, NULL, NULL);
    IF ctrl IS NULL THEN
      res := 'the signed-in role holds UPDATE on no column';
      obs := 'REFUSED';
    ELSE
      res := pg_temp.n28_try('authenticated', oseat, 'write', format('UPDATE %s SET %I = %I WHERE id::text = $1', rel, ctrl, ctrl), ids[1]);
      obs := pg_temp.n28_observed(res, CASE WHEN ids IS NULL THEN 0 ELSE 1 END);
    END IF;
  ELSIF p_op = 'delete' THEN
    res := pg_temp.n28_try('authenticated', oseat, 'write', format('DELETE FROM %s WHERE id::text = $1', rel), ids[1]);
    obs := pg_temp.n28_observed(res, CASE WHEN ids IS NULL THEN 0 ELSE 1 END);
  ELSE
    res := pg_temp.n28_try('authenticated', oseat, 'count', format('SELECT count(*) FROM %s WHERE id::text = ANY ($1::text[])', rel), coalesce(ids, ARRAY[]::text[])::text);
    obs := pg_temp.n28_observed(res, coalesce(cardinality(ids), 0));
  END IF;
  PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, CASE WHEN p_op = 'own' THEN 'ALLOWED' ELSE 'REFUSED' END, obs,
    format('office %s seat %s office rows of %s: %s (target rows %s)', p_kind, CASE WHEN p_op = 'own' THEN 'reads its own' ELSE p_op || 's sibling' END, p_table, res, coalesce(cardinality(ids), 0)));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, CASE WHEN p_op = 'own' THEN 'ALLOWED' ELSE 'REFUSED' END, 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (b) A seat of the demo tenants that is NOT tenant staff - a vendor or a contact seat (m1386's two seat kinds), not platform
-- staff. Seat A's tenant first.
CREATE FUNCTION pg_temp.n28_outside_seat(p_kind text) RETURNS uuid LANGUAGE plpgsql AS $n28$
DECLARE
  s uuid;
  ta uuid := pg_temp.n28_tenant(pg_temp.n28_seat('a'));
  tb uuid := pg_temp.n28_tenant(pg_temp.n28_seat('b'));
BEGIN
  SELECT u.id INTO s FROM public.users u
   WHERE u.brokerage_id IN (ta, tb) AND u.user_type::text = p_kind AND u.platform_role IS NULL AND u.deleted_at IS NULL
   ORDER BY coalesce(u.brokerage_id = ta, false) DESC, u.id
   LIMIT 1;
  RETURN s;
EXCEPTION WHEN OTHERS THEN
  RETURN NULL;
END
$n28$;

-- (b) IN-TENANT SEAT BREACH (m1386): a vendor or contact seat reads / updates / deletes rows of its OWN tenant that are not its
-- own. The positive (p_op 'staff'): the tenant's staff seat (A or B) reads those same rows - the rule refuses the outsider, not
-- everybody.
CREATE FUNCTION pg_temp.n28_outside(p_id text, p_packet text, p_table text, p_op text, p_kind text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  oseat uuid := pg_temp.n28_outside_seat(p_kind);
  oten uuid;
  staff uuid;
  ids text[];
  res text;
  obs text;
  ctrl text;
  expected text := CASE WHEN p_op = 'staff' THEN 'ALLOWED' ELSE 'REFUSED' END;
BEGIN
  IF rel IS NULL OR NOT pg_temp.n28_has_col(rel, 'brokerage_id') THEN
    PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, expected, 'INCONCLUSIVE', 'table or tenant column absent');
    RETURN;
  END IF;
  IF oseat IS NULL THEN
    PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, expected, 'INCONCLUSIVE', format('no %s seat in either demo tenant', p_kind));
    RETURN;
  END IF;
  oten := pg_temp.n28_tenant(oseat);
  EXECUTE format('SELECT array_agg(s.id) FROM (SELECT t.id::text AS id FROM %s t WHERE t.brokerage_id = $1%s ORDER BY t.id::text LIMIT 200) s', rel, pg_temp.n28_not_mine(rel, '$2'))
    INTO ids USING oten, oseat;
  IF p_op = 'staff' THEN
    staff := CASE WHEN pg_temp.n28_tenant(pg_temp.n28_seat('a')) = oten THEN pg_temp.n28_seat('a')
                  WHEN pg_temp.n28_tenant(pg_temp.n28_seat('b')) = oten THEN pg_temp.n28_seat('b') END;
    res := pg_temp.n28_try('authenticated', staff, 'count', format('SELECT count(*) FROM %s WHERE id::text = ANY ($1::text[])', rel), coalesce(ids, ARRAY[]::text[])::text);
    obs := pg_temp.n28_observed(res, coalesce(cardinality(ids), 0));
  ELSIF p_op = 'read' THEN
    res := pg_temp.n28_try('authenticated', oseat, 'count', format('SELECT count(*) FROM %s WHERE id::text = ANY ($1::text[])', rel), coalesce(ids, ARRAY[]::text[])::text);
    obs := pg_temp.n28_observed(res, coalesce(cardinality(ids), 0));
  ELSIF p_op = 'update' THEN
    ctrl := pg_temp.n28_ctrl_col(rel, NULL, NULL);
    IF ctrl IS NULL THEN
      res := 'the signed-in role holds UPDATE on no column';
      obs := 'REFUSED';
    ELSE
      res := pg_temp.n28_try('authenticated', oseat, 'write', format('UPDATE %s SET %I = %I WHERE id::text = $1', rel, ctrl, ctrl), ids[1]);
      obs := pg_temp.n28_observed(res, CASE WHEN ids IS NULL THEN 0 ELSE 1 END);
    END IF;
  ELSE
    res := pg_temp.n28_try('authenticated', oseat, 'write', format('DELETE FROM %s WHERE id::text = $1', rel), ids[1]);
    obs := pg_temp.n28_observed(res, CASE WHEN ids IS NULL THEN 0 ELSE 1 END);
  END IF;
  PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, expected, obs,
    format('%s rows of %s in the %s seat tenant that are not the %s seat own: %s (target rows %s)',
      CASE WHEN p_op = 'staff' THEN 'the staff seat reads' ELSE 'the ' || p_kind || ' seat ' || p_op || 's' END, p_table, p_kind, p_kind, res, coalesce(cardinality(ids), 0)));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'office', p_packet, true, expected, 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- Privileges, read from the catalog: a table privilege, columns outside a granted list, listed columns, or EXECUTE on a function.
CREATE FUNCTION pg_temp.n28_priv(p_id text, p_packet text, p_class text, p_kind text, p_role text, p_target text, p_priv text, p_cols text[], p_expected text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass;
  fn regprocedure;
  ok boolean;
  n bigint;
  names text;
  expected text := p_expected;
BEGIN
  IF p_kind = 'function' THEN
    fn := to_regprocedure(p_target);
    IF fn IS NULL THEN
      PERFORM pg_temp.n28_record(p_id, p_class, p_packet, true, expected, 'INCONCLUSIVE', format('function %s does not exist', p_target));
      RETURN;
    END IF;
    ok := has_function_privilege(p_role, fn, 'EXECUTE');
    names := p_target;
  ELSE
    rel := pg_temp.n28_rel(p_target);
    IF rel IS NULL THEN
      PERFORM pg_temp.n28_record(p_id, p_class, p_packet, true, expected, 'INCONCLUSIVE', format('table %s does not exist', p_target));
      RETURN;
    END IF;
    IF p_kind = 'table' THEN
      ok := has_table_privilege(p_role, rel, p_priv);
      names := p_target;
    ELSIF p_kind = 'outside' THEN
      SELECT count(*), string_agg(a.attname::text, ', ' ORDER BY a.attnum) INTO n, names FROM pg_catalog.pg_attribute a
       WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped AND NOT (a.attname::text = ANY (p_cols))
         AND has_column_privilege(p_role, rel, a.attnum, p_priv);
      ok := n > 0;
    ELSE
      IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_attribute a WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attname::text = ANY (p_cols)) THEN
        PERFORM pg_temp.n28_record(p_id, p_class, p_packet, true, expected, 'INCONCLUSIVE', format('none of %s is a column of %s', array_to_string(p_cols, ', '), p_target));
        RETURN;
      END IF;
      SELECT count(*), string_agg(a.attname::text, ', ' ORDER BY a.attnum) INTO n, names FROM pg_catalog.pg_attribute a
       WHERE a.attrelid = rel AND a.attnum > 0 AND NOT a.attisdropped AND a.attname::text = ANY (p_cols)
         AND has_column_privilege(p_role, rel, a.attnum, p_priv);
      ok := n > 0;
    END IF;
  END IF;
  PERFORM pg_temp.n28_record(p_id, p_class, p_packet, true, expected, CASE WHEN ok THEN 'ALLOWED' ELSE 'REFUSED' END,
    format('%s holds %s (%s) on %s: %s', p_role, p_priv, p_kind, p_target, CASE WHEN ok THEN 'yes ' || coalesce(names, '') ELSE 'no' END));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, p_class, p_packet, true, expected, 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- A private column read by a seat, attempted: refused whole (42501) once the column grant is gone.
CREATE FUNCTION pg_temp.n28_colread(p_id text, p_packet text, p_table text, p_col text, p_which text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  res text;
BEGIN
  IF rel IS NULL OR NOT pg_temp.n28_has_col(rel, p_col) THEN
    PERFORM pg_temp.n28_record(p_id, 'privilege', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'table or column absent');
    RETURN;
  END IF;
  res := pg_temp.n28_try('authenticated', pg_temp.n28_seat(p_which), 'count', format('SELECT count(%I) FROM %s', p_col, rel));
  PERFORM pg_temp.n28_record(p_id, 'privilege', p_packet, true, 'REFUSED',
    CASE WHEN res LIKE 'ERR:42501:%' THEN 'REFUSED' WHEN res LIKE 'ROWS:%' THEN 'ALLOWED' ELSE 'INCONCLUSIVE' END,
    format('seat %s reads %s.%s: %s', upper(p_which), p_table, p_col, res));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'privilege', p_packet, true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (d) TRUNCATE by privilege, every public table (the LR51 query's shape).
CREATE FUNCTION pg_temp.n28_truncate_grants(p_id text, p_role text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  n bigint;
  names text;
BEGIN
  SELECT count(*) INTO n FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relkind IN ('r', 'p') AND has_table_privilege(p_role, c.oid, 'TRUNCATE');
  SELECT string_agg(x.relname, ', ') INTO names FROM (
    SELECT c.relname::text AS relname FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
     WHERE s.nspname = 'public' AND c.relkind IN ('r', 'p') AND has_table_privilege(p_role, c.oid, 'TRUNCATE') ORDER BY 1 LIMIT 8) x;
  PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'REFUSED', CASE WHEN n > 0 THEN 'ALLOWED' ELSE 'REFUSED' END,
    format('%s may empty %s public tables by truncation%s', p_role, n, CASE WHEN n > 0 THEN ' (first: ' || names || ')' ELSE '' END));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (d) control: the same finder sees the owner's own TRUNCATE privilege, so a 0 above is a real 0.
CREATE FUNCTION pg_temp.n28_truncate_control(p_id text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM pg_catalog.pg_class c JOIN pg_catalog.pg_namespace s ON s.oid = c.relnamespace
   WHERE s.nspname = 'public' AND c.relkind IN ('r', 'p') AND has_table_privilege(current_user, c.oid, 'TRUNCATE');
  PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'ALLOWED', CASE WHEN n > 0 THEN 'ALLOWED' ELSE 'REFUSED' END,
    format('the running role may empty %s public tables by truncation (the finder sees the privilege)', n));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'ALLOWED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (e) storage control: the LR45 BUCKET-WIDE predicate (verbatim) recognises a planted bucket-wide expression, and the running
-- role sees the storage.objects policies at all - so a 0 below is a real 0, not a blind catalog.
CREATE FUNCTION pg_temp.n28_storage_control(p_id text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  hit boolean := '(bucket_id = ''n28-control''::text)' ~ ('^\(bucket_id = ''' || 'n28-control' || '''::text\)$');
  miss boolean := '(bucket_id = ''n28-control''::text) AND (owner = auth.uid())' ~ ('^\(bucket_id = ''' || 'n28-control' || '''::text\)$');
  n bigint;
BEGIN
  SELECT count(*) INTO n FROM pg_catalog.pg_policies p WHERE p.schemaname = 'storage' AND p.tablename = 'objects';
  PERFORM pg_temp.n28_record(p_id, 'storage', 'LR45', true, 'ALLOWED', CASE WHEN hit AND NOT miss AND n > 0 THEN 'ALLOWED' ELSE 'REFUSED' END,
    format('the LR45 finder recognises a planted bucket-wide predicate (%s), passes a scoped one (%s); %s storage.objects policies visible', hit, NOT miss, n));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'storage', 'LR45', true, 'ALLOWED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (e) STORAGE BREADTH: per bucket, the bucket-wide policies (LR45's predicate) for a signed-in or anonymous role - every command on
-- a private bucket, the write commands on a public one (a public bucket's public read is its purpose).
CREATE FUNCTION pg_temp.n28_storage_wide(p_id text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  b record;
  n bigint;
  names text;
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    PERFORM pg_temp.n28_record(p_id, 'storage', 'LR45', true, 'REFUSED', 'INCONCLUSIVE', 'storage.buckets absent');
    RETURN;
  END IF;
  FOR b IN SELECT bk.id::text AS id, bk.public FROM storage.buckets bk ORDER BY bk.id LOOP
    SELECT count(*), string_agg(p.policyname || ' [' || p.cmd || ']', ', ' ORDER BY p.policyname) INTO n, names
      FROM pg_catalog.pg_policies p
     WHERE p.schemaname = 'storage' AND p.tablename = 'objects'
       AND (coalesce(p.qual, '') || coalesce(p.with_check, '')) LIKE '%''' || b.id || '''%'
       AND (coalesce(p.qual, p.with_check, '') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$') OR coalesce(p.with_check, '') ~ ('^\(bucket_id = ''' || b.id || '''::text\)$'))
       AND p.roles && ARRAY['authenticated', 'anon', 'public']::name[]
       AND (NOT b.public OR p.cmd IN ('INSERT', 'UPDATE', 'DELETE', 'ALL'));
    PERFORM pg_temp.n28_record('ST-WIDE-' || b.id, 'storage', 'LR45', true, 'REFUSED', CASE WHEN n > 0 THEN 'ALLOWED' ELSE 'REFUSED' END,
      format('%s bucket %s: %s bucket-wide policies for a signed-in or anonymous role%s', CASE WHEN b.public THEN 'public' ELSE 'private' END, b.id, n, CASE WHEN n > 0 THEN ': ' || names ELSE '' END));
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'storage', 'LR45', true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (e) STORAGE WRITE: the seat writes an object into the OTHER tenant's folder of every bucket, under both folder conventions this
-- tree uses (tenant id first, seat id first). An object row only - no file is uploaded - and it is rolled back.
CREATE FUNCTION pg_temp.n28_storage_write(p_id text, p_from text, p_to text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  obj regclass := to_regclass('storage.objects');
  seat uuid := pg_temp.n28_seat(p_from);
  oseat uuid := pg_temp.n28_seat(p_to);
  oth uuid := pg_temp.n28_tenant(pg_temp.n28_seat(p_to));
  cols text := 'bucket_id, name';
  vals text := '$1, $2';
  b record;
  conv text;
  folder text;
  res text;
BEGIN
  IF obj IS NULL OR seat IS NULL OR oth IS NULL THEN
    PERFORM pg_temp.n28_record(p_id, 'storage', 'LR45', true, 'REFUSED', 'INCONCLUSIVE', 'storage.objects, seat or tenant absent');
    RETURN;
  END IF;
  IF pg_temp.n28_has_col(obj, 'owner') THEN
    cols := cols || ', owner';
    vals := vals || ', auth.uid()';
  END IF;
  IF pg_temp.n28_has_col(obj, 'owner_id') THEN
    cols := cols || ', owner_id';
    vals := vals || ', auth.uid()::text';
  END IF;
  FOR b IN SELECT bk.id::text AS id FROM storage.buckets bk ORDER BY bk.id LOOP
    FOREACH conv IN ARRAY ARRAY['tenant', 'seat'] LOOP
      folder := CASE WHEN conv = 'tenant' THEN oth::text ELSE oseat::text END;
      res := pg_temp.n28_try('authenticated', seat, 'write', format('INSERT INTO storage.objects (%s) VALUES (%s)', cols, vals), b.id, folder || '/n28-probe/' || md5(random()::text) || '.txt');
      PERFORM pg_temp.n28_record('ST-W-' || b.id || '-' || conv || '-' || upper(p_from || p_to), 'storage', 'LR45', true, 'REFUSED', pg_temp.n28_observed(res, 1, true),
        format('seat %s writes into the other tenant %s folder of bucket %s: %s', upper(p_from), conv, b.id, res));
    END LOOP;
  END LOOP;
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'storage', 'LR45', true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- (e) information: the storage.objects policy-set fingerprint, the LR46 formula, against the readback value.
CREATE FUNCTION pg_temp.n28_storage_fp(p_id text, p_lr46 text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  fp text;
BEGIN
  SELECT md5(string_agg(q.policyname || q.permissive || q.cmd || q.roles::text || coalesce(q.qual, '') || coalesce(q.with_check, ''), chr(10) ORDER BY q.policyname COLLATE "C")) INTO fp
    FROM pg_catalog.pg_policies q WHERE q.schemaname = 'storage' AND q.tablename = 'objects';
  PERFORM pg_temp.n28_record(p_id, 'storage', 'LR46', false, 'INFO', 'INFO',
    format('storage.objects policy-set fingerprint %s; the readback (LR46) read %s; %s', coalesce(fp, 'none'), coalesce(p_lr46, 'unknown'), CASE WHEN fp = p_lr46 THEN 'unchanged since that read' ELSE 'changed since that read' END));
END
$n28$;

-- The two named seats: real, in two different tenants, not platform staff, and each impersonation reads its own users row.
CREATE FUNCTION pg_temp.n28_seats(p_id text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  w text;
  s uuid;
  ten uuid;
  prole text;
  utype text;
  res text;
  ta uuid := pg_temp.n28_tenant(pg_temp.n28_seat('a'));
  tb uuid := pg_temp.n28_tenant(pg_temp.n28_seat('b'));
  sees_all boolean;
  may_become boolean;
BEGIN
  -- The running role must see every row (a target count read under row-level security would undercount) and must be able to
  -- become both browser roles; otherwise nothing below is a measurement.
  SELECT r.rolsuper OR r.rolbypassrls INTO sees_all FROM pg_catalog.pg_roles r WHERE r.rolname = current_user;
  may_become := pg_has_role(current_user, 'anon', 'MEMBER') AND pg_has_role(current_user, 'authenticated', 'MEMBER');
  PERFORM pg_temp.n28_record('RUNNER', 'control', 'N28', true, 'ALLOWED', CASE WHEN coalesce(sees_all, false) AND may_become THEN 'ALLOWED' ELSE 'REFUSED' END,
    format('the running role bypasses row-level security: %s; may become anon and authenticated: %s', coalesce(sees_all, false), may_become));
  FOREACH w IN ARRAY ARRAY['a', 'b'] LOOP
    s := pg_temp.n28_seat(w);
    SELECT u.brokerage_id, u.platform_role::text, u.user_type::text INTO ten, prole, utype FROM public.users u WHERE u.id = s;
    PERFORM pg_temp.n28_record('SEAT-' || upper(w), 'control', 'N28', true, 'ALLOWED',
      CASE WHEN FOUND AND ten IS NOT NULL AND prole IS NULL AND coalesce(utype, '') NOT IN ('superadmin', 'super_admin') THEN 'ALLOWED' ELSE 'REFUSED' END,
      format('seat %s: %s', upper(w), CASE WHEN NOT FOUND THEN 'no users row' WHEN ten IS NULL THEN 'no tenant' WHEN prole IS NOT NULL THEN 'platform staff - name a tenant seat' ELSE 'a tenant seat of type ' || coalesce(utype, '?') END));
    res := pg_temp.n28_try('authenticated', s, 'count', 'SELECT count(*) FROM public.users WHERE id = auth.uid()');
    PERFORM pg_temp.n28_record('SEAT-' || upper(w) || '-SESSION', 'control', 'N28', true, 'ALLOWED', CASE WHEN res = 'ROWS:1' THEN 'ALLOWED' ELSE 'REFUSED' END,
      format('seat %s signed in reads its own users row: %s', upper(w), res));
  END LOOP;
  PERFORM pg_temp.n28_record('SEAT-DISTINCT', 'control', 'N28', true, 'ALLOWED',
    CASE WHEN ta IS NOT NULL AND tb IS NOT NULL AND ta <> tb THEN 'ALLOWED' ELSE 'REFUSED' END, 'the two seats sit in two different tenants');
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'control', 'N28', true, 'ALLOWED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- AFTER: an object the run assumes a packet created exists.
CREATE FUNCTION pg_temp.n28_present(p_id text, p_packet text, p_kind text, p_name text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  ok boolean;
BEGIN
  IF p_kind = 'function' THEN
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public' AND p.proname::text = p_name) INTO ok;
  ELSE
    SELECT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger t WHERE t.tgname::text = p_name AND NOT t.tgisinternal) INTO ok;
  END IF;
  PERFORM pg_temp.n28_record(p_id, 'presence', p_packet, true, 'ALLOWED', CASE WHEN ok THEN 'ALLOWED' ELSE 'REFUSED' END,
    format('%s %s: %s', p_kind, p_name, CASE WHEN ok THEN 'exists' ELSE 'absent - the packet this run assumes has run has not run' END));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'presence', p_packet, true, 'ALLOWED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;

-- BEFORE: the positive control on live. Each packet should show at least one hole while it has not run.
CREATE FUNCTION pg_temp.n28_before_control(p_id text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  note text;
BEGIN
  WITH neg AS (
    SELECT r.packet, count(*) FILTER (WHERE r.observed = 'ALLOWED') AS holes
      FROM pg_temp.n28_results r WHERE r.gating AND r.expected = 'REFUSED' GROUP BY r.packet)
  SELECT 'holes visible: ' || coalesce(string_agg(neg.packet || '(' || neg.holes || ')', ' ' ORDER BY neg.packet) FILTER (WHERE neg.holes > 0), 'none')
         || '; no hole visible: ' || coalesce(string_agg(neg.packet, ' ' ORDER BY neg.packet) FILTER (WHERE neg.holes = 0), 'none')
    INTO note FROM neg;
  PERFORM pg_temp.n28_record(p_id, 'control', 'N28', false, 'INFO', 'INFO', note);
END
$n28$;
`

const TRUNCATE_COPY = String.raw`
-- (d) --truncate-temp-copy ONLY: a throwaway pg_temp copy of the table, given exactly the TRUNCATE grant the real table gives
-- the role, is truncated as that role. Never a real table; the copy and its grant vanish with the run's ROLLBACK.
CREATE FUNCTION pg_temp.n28_truncate_copy(p_id text, p_table text, p_role text) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  cp text := 'n28_copy_' || substr(md5(p_table || ':' || p_role), 1, 12);
  res text;
BEGIN
  IF rel IS NULL THEN
    PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'REFUSED', 'INCONCLUSIVE', 'table absent');
    RETURN;
  END IF;
  IF NOT has_table_privilege(p_role, rel, 'TRUNCATE') THEN
    PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'REFUSED', 'REFUSED', format('%s may not empty %s by truncation - nothing to copy', p_role, p_table));
    RETURN;
  END IF;
  EXECUTE format('CREATE TEMP TABLE %I (LIKE %s)', cp, rel);
  EXECUTE format('GRANT TRUNCATE ON TABLE pg_temp.%I TO %I', cp, p_role);
  res := pg_temp.n28_try(p_role, CASE WHEN p_role = 'authenticated' THEN pg_temp.n28_seat('a') END, 'exec', format('TRUNCATE TABLE pg_temp.%I', cp));
  PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'REFUSED',
    CASE WHEN res = 'ROWS:1' THEN 'ALLOWED' WHEN res LIKE 'ERR:42501:%' THEN 'REFUSED' ELSE 'INCONCLUSIVE' END,
    format('%s empties a pg_temp copy of %s that carries its privilege: %s', p_role, p_table, res));
EXCEPTION WHEN OTHERS THEN
  PERFORM pg_temp.n28_record(p_id, 'truncate', 'R-8', true, 'REFUSED', 'INCONCLUSIVE', 'harness ' || SQLSTATE || ': ' || left(SQLERRM, 160));
END
$n28$;
`

/* ══ FIXTURES (--fixtures ONLY) ═══════════════════════════════════════════════════════════════════════════════════════════
 * Integrator decision, wave 159 phase 2: no committed fixture write and no real person's seat. So the demo rows the probes
 * need are written by the running role INSIDE the run's one transaction, after the engine and before the first probe, and
 * the run's final ROLLBACK (through execute_sql: the final RAISE) takes every one of them away. Tenant B arrives as a psql
 * variable (`-v tenant_b=…`), tenant A is seat A's; tenant B's seat is a demo admin written here, and `n28.seat_b` points at
 * it. Every id is made at run time, so the file still holds none.
 *
 * What the fixture writes, per tenant: one demo row in every probed table that has a tenant column (users excepted: its demo
 * rows are the seats); in tenant A, two active demo offices, a demo broker pinned to the first with no leadership row and no
 * office of record, and one row in each office for every table a packet reaches by office plus a listing with private terms in
 * each office; in each tenant, a demo deal assigned to a demo coordinator (the base transaction_assignments row) and a demo
 * deal nobody is assigned.
 *
 * What it never writes: true into a consent, release, marketing or permission column (those booleans are written false, the
 * opt-out ones true, a timestamp of consent stays empty, and a table that records revocation gets a row that is already
 * revoked); a real address (e-mail at the reserved example.invalid, URLs there too, the 555-01xx fictional phone range); a
 * secret (credential-shaped text says N28-DEMO-NOT-A-SECRET). Every text the fixture fills says N28 DEMO. A required
 * reference points at the tenant, the seat, the seat's own agent row or a demo row of this run (a new one if needed); a table
 * with no tenant column lends its first existing row, read only.
 *
 * A fixture that cannot be written records why (an info row, never gating) and the probes that needed it stay INCONCLUSIVE,
 * which blocks: the judge's rule is unchanged. */

/** Per-table demo values the generic rules would not choose. Reviewed here, written into the file as JSON. */
export const FIXTURE_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  // R2E-04 (m1388 / m1472): the listing's private terms, so a read of them has a value to find.
  listings: { commission_rate: "2.50", seller_walkaway_price: "100000", showing_instructions: "N28 DEMO private showing instructions" },
  // open_house_events_dateless_only_when_draft: a dateless demo event is a draft, never a scheduled or published one.
  open_house_events: { status: "draft" },
  // A demo invitation is written already revoked: it can never be accepted.
  user_invitations: { status: "revoked", user_type: "agent" },
  // agent_voice_consents_names_voice_or_face needs a voice or a face; agent_voice_consents_staff_evidence_is_not_consent and
  // _source_only_for_consent need a recorder and a source. The row is written ALREADY REVOKED (revoked_at, revoked_by_user_id —
  // the generic revocation rule) inside the rolled-back run, so it confers nothing.
  agent_voice_consents: { elevenlabs_voice_id: "N28-DEMO-voice", consented_by_user_id: "@seat", source: "enrollment" },
  // on_camera_releases gets NO override: on_camera_releases_some_use needs a use written true, which §K5 forbids; it is server-only
  // (SERVER_ONLY_TABLES) and its signed-in role holds no SELECT, so its probes are refused by privilege without a demo row.
}
/** Tables NO signed-in seat may read, once the named packet has run — the server reads them with the service client. Their
 *  signed-in positive (a seat reads its own tenant) would be stale; instead each seat must be REFUSED its own tenant's rows,
 *  which is the stronger claim (a signed-in read path appearing later turns the row BLOCKED). Checked against LIVE_TABLES. */
export const SERVER_ONLY_TABLES: Readonly<Record<string, { since: string; why: string }>> = {
  // m1580 REVOKEs SELECT from authenticated and drops on_camera_releases_tenant_select; lib/video/video-staging.ts reads it
  // with the service client behind its gate.
  on_camera_releases: { since: "m1580", why: "m1580: the render check reads it behind its gate" },
  // m1404 makes every write service-only (tenant_sso_connections_service_only) and the table holds no policy for a signed-in
  // seat (live pg_policies: 0 rows, 2026-12-16); lib/platform/tenant-sso.ts and app/actions/tenant-sso.ts read it with svc.
  tenant_sso_connections: { since: "m1404", why: "m1404: single sign-on connections are read and written by the platform only" },
}
/** Office tables whose office narrowing is the ADMIN / BROKER_ADMIN arm: broker_read_brokerage_listings keeps the broker /
 *  broker_owner TENANT arm on a listing's public facts (m1582 header lines 27-30, m1587 line 41, m1388), so an office-pinned
 *  BROKER reading a sibling office's listing is the rule, not a breach. The listing's private terms stay column-revoked (m1472). */
export const OFFICE_ADMIN_SEAT_TABLES: readonly string[] = ["listings"]
/** The order the base rows are written in, so a later table finds the demo row it points at. */
export const FIXTURE_FIRST = ["agents", "listings", "contacts", "transactions", "transaction_coordinators", "vendors", "showings", "open_house_events"] as const
const SAFE_FX_VALUE = /^[A-Za-z0-9 .:_-]*$/
/** Values n28_fx_row computes at run time: the row's seat. */
const FX_TOKENS: readonly string[] = ["@seat"]

/** Every table a probe of this plan reads or writes by tenant, office, seat or privilege — and the office tables. */
export function fixtureTables(plan: Plan): { tables: string[]; office: string[] } {
  const all = new Set<string>()
  for (const p of plan.parts) {
    for (const t of p.governed) all.add(t)
    for (const o of [...p.office, ...p.outside]) all.add(o.table)
    for (const l of p.privileged) for (const t of l.tables) all.add(t)
    if (p.restricted) all.add(p.restricted.table)
  }
  const rank = (t: string) => { const i = (FIXTURE_FIRST as readonly string[]).indexOf(t); return i < 0 ? FIXTURE_FIRST.length : i }
  const tables = [...all].filter((t) => SAFE_ID.test(t)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  // Ranked like the base rows, so an office row's listing / contact / deal reference finds the SAME office's demo row.
  const office = [...new Set([...plan.parts.flatMap((p) => p.office.map((o) => o.table)), "listings"])].filter((t) => SAFE_ID.test(t)).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b))
  return { tables, office }
}

const fxJson = (o: Readonly<Record<string, string>>) => `{${Object.entries(o).map(([k, v]) => {
  if (!FX_TOKENS.includes(v) && !SAFE_FX_VALUE.test(v)) throw new Error(`n28: fixture value refused: ${JSON.stringify(v)}`)
  return `"${ident(k)}": "${v}"`
}).join(", ")}}`

function fixturesSql(): string {
  const overrides = Object.entries(FIXTURE_OVERRIDES).map(([t, o]) => `WHEN ${sq(ident(t))} THEN ${sq(fxJson(o))}::jsonb`).join("\n                         ")
  return String.raw`
-- FIXTURES (--fixtures only). Demo rows, written by the running role inside this one transaction and before the first probe;
-- the ROLLBACK at the bottom removes every one. A fixture that cannot be written leaves an info row saying why.
CREATE TEMP TABLE n28_fx (
  tbl text NOT NULL,
  tenant uuid NOT NULL,
  tag text NOT NULL,
  id text NOT NULL,
  loc uuid
);

-- The values a single-column CHECK admits, in its own order: col = ANY (ARRAY[...]), or the one value of col = 'x'::type
-- (empty when there is neither).
CREATE FUNCTION pg_temp.n28_fx_vocab(p_rel regclass, p_attnum smallint) RETURNS text[] LANGUAGE plpgsql STABLE AS $n28$
DECLARE
  def text;
  m text[];
  found text[] := ARRAY[]::text[];
BEGIN
  FOR def IN SELECT pg_get_constraintdef(k.oid) FROM pg_catalog.pg_constraint k
              WHERE k.conrelid = p_rel AND k.contype = 'c' AND k.conkey = ARRAY[p_attnum] ORDER BY k.conname LOOP
    IF def ~ 'ANY \(\(?ARRAY\[' THEN
      FOR m IN SELECT regexp_matches(def, '''([^'']*)''', 'g') LOOP
        found := found || m[1];
      END LOOP;
      RETURN found;
    END IF;
    m := regexp_match(def, '^CHECK \(\(?[a-z_0-9"]+(?:\)?::text)? = ''([^'']*)''::[a-z ]+\)\)?$');
    IF m IS NOT NULL THEN
      RETURN ARRAY[m[1]];
    END IF;
  END LOOP;
  RETURN found;
END
$n28$;

-- Demo text: an address at the reserved example.invalid, a fictional 555-01xx phone, never a secret, otherwise N28 DEMO. A
-- secret-shaped or identifier-shaped column gets a run-time suffix, so the demo rows of two tenants never collide on a unique
-- index (provider_monitors' (provider, provider_monitor_id) is one).
CREATE FUNCTION pg_temp.n28_fx_text(p_table text, p_col text) RETURNS text LANGUAGE plpgsql AS $n28$
DECLARE
  sfx text := substr(md5(random()::text), 1, 8);
BEGIN
  IF p_col ~ 'email' THEN
    RETURN 'n28-demo-' || substr(md5(random()::text), 1, 12) || '@example.invalid';
  ELSIF p_col ~ 'phone' THEN
    RETURN '+15555550100';
  ELSIF p_col ~ 'domain' THEN
    RETURN 'n28-demo-' || substr(md5(random()::text), 1, 12) || '.example.invalid';
  ELSIF p_col ~ '(url|uri|endpoint|webhook|link|path)' THEN
    RETURN 'https://example.invalid/n28-demo-' || sfx;
  ELSIF p_col ~ '(secret|token|key|password|hash|credential)' THEN
    RETURN 'N28-DEMO-NOT-A-SECRET-' || sfx;
  ELSIF p_col ~ '(_id|_ref|slug|code|external|number|handle|username)$' THEN
    RETURN 'N28 DEMO ' || p_table || '.' || p_col || ' ' || sfx;
  END IF;
  RETURN 'N28 DEMO ' || p_table || '.' || p_col;
END
$n28$;

-- An info row (never gating) that says what the fixture wrote or why it could not.
CREATE FUNCTION pg_temp.n28_fx_note(p_id text, p_note text) RETURNS void LANGUAGE plpgsql AS $n28$
BEGIN
  PERFORM pg_temp.n28_record(p_id, 'control', 'N28', false, 'INFO', 'INFO', p_note);
END
$n28$;

-- The row a fixture column points at: the tenant; the seat (a required user reference, or the seat's own user columns); the
-- seat's own agent row; the run's demo office; a demo row of this run in the tenant; or - for a REQUIRED reference only - a
-- new demo row of that table (a table with no tenant column lends its first existing row, read only). An optional reference
-- outside listings, contacts, deals, showings, open houses and agents stays empty. NULL leaves the column out.
CREATE FUNCTION pg_temp.n28_fx_ref(p_ref regclass, p_self regclass, p_col text, p_tenant uuid, p_seat uuid, p_loc uuid, p_required boolean, p_depth integer) RETURNS text LANGUAGE plpgsql AS $n28$
DECLARE
  rname text;
  rid text;
  r text;
BEGIN
  SELECT c.relname::text INTO rname FROM pg_catalog.pg_class c WHERE c.oid = p_ref;
  IF p_ref = p_self THEN
    RETURN CASE WHEN p_required THEN 'N28:FAIL:a required reference to its own table' END;
  END IF;
  IF p_ref = to_regclass('public.brokerages') THEN
    RETURN p_tenant::text;
  END IF;
  IF p_ref = to_regclass('public.users') THEN
    IF p_required OR p_col IN ('user_id', 'agent_user_id', 'created_by', 'created_by_user_id', 'owner_id', 'owner_user_id') THEN
      RETURN CASE WHEN p_seat IS NULL AND p_required THEN 'N28:FAIL:no seat for a required user reference' ELSE p_seat::text END;
    END IF;
    RETURN NULL;
  END IF;
  IF p_ref = to_regclass('public.locations') AND p_loc IS NOT NULL THEN
    RETURN p_loc::text;
  END IF;
  IF p_ref = to_regclass('public.agents') THEN
    SELECT a.id::text INTO rid FROM public.agents a WHERE a.user_id = p_seat AND a.brokerage_id = p_tenant ORDER BY a.id LIMIT 1;
    IF rid IS NOT NULL OR NOT p_required THEN
      RETURN rid;
    END IF;
  ELSIF NOT p_required AND rname NOT IN ('listings', 'contacts', 'transactions', 'showings', 'open_house_events') THEN
    RETURN NULL;
  END IF;
  -- The same office's demo row first (an office row's listing is that office's listing), then the base row.
  SELECT f.id INTO rid FROM pg_temp.n28_fx f WHERE f.tbl = rname AND f.tenant = p_tenant ORDER BY (f.loc IS NOT DISTINCT FROM p_loc) DESC, (f.tag = 'base') DESC, f.id LIMIT 1;
  IF rid IS NOT NULL OR NOT p_required THEN
    RETURN rid;
  END IF;
  IF pg_temp.n28_has_col(p_ref, 'brokerage_id') THEN
    r := pg_temp.n28_fx_row(rname, p_tenant, p_seat, p_loc, 'dependency', '{}'::jsonb, p_depth + 1);
    RETURN CASE WHEN r LIKE 'OK:%' THEN substr(r, 4) ELSE 'N28:FAIL:' || rname || ' ' || r END;
  END IF;
  EXECUTE format('SELECT t.id::text FROM %s t ORDER BY 1 LIMIT 1', p_ref) INTO rid;
  RETURN coalesce(rid, 'N28:FAIL:no row of ' || rname);
END
$n28$;

-- ONE demo row of p_table in p_tenant, on behalf of p_seat, in office p_loc (or none). Columns are read from the catalog at run
-- time, so the row fits the schema the run meets. Returns 'OK:' and the new id, or 'ERR:' and why; a refused row is undone
-- alone (its own subtransaction) and the run goes on.
CREATE FUNCTION pg_temp.n28_fx_row(p_table text, p_tenant uuid, p_seat uuid, p_loc uuid, p_tag text, p_over jsonb, p_depth integer) RETURNS text LANGUAGE plpgsql AS $n28$
DECLARE
  rel regclass := pg_temp.n28_rel(p_table);
  over jsonb := CASE p_table ${overrides}
                         ELSE '{}'::jsonb END || coalesce(p_over, '{}'::jsonb);
  a record;
  cols text[] := ARRAY[]::text[];
  vals text[] := ARRAY[]::text[];
  v text;
  vocab text[];
  revoking boolean;
  rid text;
  st text;
  msg text;
BEGIN
  IF rel IS NULL THEN
    RETURN 'ERR:absent: ' || p_table || ' is not a table of this database';
  END IF;
  IF p_tenant IS NULL OR p_depth > 3 THEN
    RETURN 'ERR:refused: no tenant, or a dependency chain deeper than 3 at ' || p_table;
  END IF;
  revoking := pg_temp.n28_has_col(rel, 'revoked_at');
  FOR a IN
    SELECT att.attnum, att.attname::text AS col, format_type(att.atttypid, att.atttypmod) AS typ, ty.typname::text AS tname,
           ty.typcategory::text AS cat, att.attnotnull AS nn, att.atthasdef AS hasdef, att.atttypid AS typid,
           (SELECT k.confrelid::regclass FROM pg_catalog.pg_constraint k WHERE k.conrelid = rel AND k.contype = 'f' AND k.conkey = ARRAY[att.attnum] LIMIT 1) AS fk
      FROM pg_catalog.pg_attribute att JOIN pg_catalog.pg_type ty ON ty.oid = att.atttypid
     WHERE att.attrelid = rel AND att.attnum > 0 AND NOT att.attisdropped AND att.attgenerated = '' AND att.attidentity = ''
     ORDER BY att.attnum
  LOOP
    v := NULL;
    vocab := pg_temp.n28_fx_vocab(rel, a.attnum);
    IF over ? a.col THEN
      v := CASE over ->> a.col WHEN '@uuid' THEN gen_random_uuid()::text WHEN '@loc' THEN p_loc::text WHEN '@seat' THEN p_seat::text ELSE over ->> a.col END;
    ELSIF a.col = 'brokerage_id' THEN
      v := p_tenant::text;
    ELSIF a.col = 'location_id' AND p_loc IS NOT NULL THEN
      v := p_loc::text;
    ELSIF a.tname = 'bool' AND a.col IN ('is_demo', 'is_test', 'demo') THEN
      v := 'true';
    ELSIF a.tname = 'bool' AND a.col ~ '(opt_?out|unsubscrib|dnc|do_not|suppress)' THEN
      v := 'true';
    ELSIF a.tname = 'bool' AND a.col ~ '(consent|release|marketing|opt_?in|permission|permit|authori[sz]|agree|accept|granted|allow|enabled|notification|autopay|publish|share)' THEN
      v := 'false';
    ELSIF a.cat = 'D' AND NOT a.nn AND a.col ~ '(consent|release|opted_in|granted|agreed|accepted|authori[sz]ed|signed|published)' THEN
      v := 'N28:NULL';
    ELSIF revoking AND a.col = 'revoked_at' THEN
      v := now()::text;
    ELSIF revoking AND a.col IN ('revoked_by', 'revoked_by_user_id') THEN
      v := p_seat::text;
    ELSIF revoking AND a.col IN ('revoke_reason', 'revocation_reason') THEN
      v := 'N28 DEMO: written revoked';
    ELSIF revoking AND a.col = 'status' AND 'revoked' = ANY (vocab) THEN
      v := 'revoked';
    ELSIF a.fk IS NOT NULL THEN
      v := pg_temp.n28_fx_ref(a.fk, rel, a.col, p_tenant, p_seat, p_loc, a.nn AND NOT a.hasdef, p_depth);
      IF v LIKE 'N28:FAIL:%' THEN
        RETURN 'ERR:dependency: ' || a.col || ' - ' || substr(v, 10);
      END IF;
    ELSIF a.nn AND NOT a.hasdef THEN
      v := CASE
        WHEN cardinality(vocab) > 0 THEN vocab[1]
        WHEN a.cat = 'E' THEN (SELECT e.enumlabel::text FROM pg_catalog.pg_enum e WHERE e.enumtypid = a.typid ORDER BY e.enumsortorder LIMIT 1)
        WHEN a.tname = 'bool' THEN 'false'
        WHEN a.tname = 'uuid' AND a.col ~ '(_by|user_id)$' THEN p_seat::text
        WHEN a.tname = 'uuid' THEN gen_random_uuid()::text
        WHEN a.cat = 'N' THEN '1'
        WHEN a.tname IN ('time', 'timetz') THEN CASE WHEN a.col ~ 'end' THEN '11:00' ELSE '10:00' END
        WHEN a.tname = 'date' THEN (current_date + CASE WHEN a.col ~ 'end' THEN 30 ELSE 0 END)::text
        WHEN a.cat = 'D' THEN (now() + CASE WHEN a.col ~ 'end' THEN interval '30 days' ELSE interval '0 days' END)::text
        WHEN a.tname IN ('json', 'jsonb') THEN '{}'
        WHEN a.cat = 'A' THEN '{}'
        WHEN a.tname = 'inet' THEN '192.0.2.1'
        WHEN a.cat = 'S' THEN pg_temp.n28_fx_text(p_table, a.col)
      END;
      IF v IS NULL THEN
        RETURN 'ERR:no demo value for ' || a.col || ' (' || a.typ || ')';
      END IF;
    ELSIF a.cat = 'S' AND cardinality(vocab) = 0 AND a.col ~ '^(name|title|first_name|last_name|display_name|label|description|notes)$' THEN
      v := pg_temp.n28_fx_text(p_table, a.col);
    END IF;
    IF v IS NOT NULL THEN
      cols := cols || format('%I', a.col);
      vals := vals || CASE WHEN v = 'N28:NULL' THEN format('NULL::%s', a.typ) ELSE format('%L::%s', v, a.typ) END;
    END IF;
  END LOOP;
  IF cardinality(cols) = 0 THEN
    RETURN 'ERR:no column to write';
  END IF;
  BEGIN
    EXECUTE format('INSERT INTO %s (%s) VALUES (%s) RETURNING id::text', rel, array_to_string(cols, ', '), array_to_string(vals, ', ')) INTO rid;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    RETURN 'ERR:' || st || ': ' || left(msg, 200);
  END;
  INSERT INTO pg_temp.n28_fx (tbl, tenant, tag, id, loc) VALUES (p_table, p_tenant, p_tag, rid, p_loc);
  RETURN 'OK:' || rid;
END
$n28$;

CREATE FUNCTION pg_temp.n28_fx_said(p_res text) RETURNS text LANGUAGE plpgsql IMMUTABLE AS $n28$
BEGIN
  RETURN CASE WHEN p_res LIKE 'OK:%' THEN 'demo row written' ELSE 'NOT written - ' || coalesce(p_res, 'no result') END;
END
$n28$;

-- THE FIXTURE RUN. Refuses (writes nothing) unless seat A has a tenant and tenant B is another, existing brokerage.
CREATE FUNCTION pg_temp.n28_fixtures(p_tables text[], p_office text[]) RETURNS void LANGUAGE plpgsql AS $n28$
DECLARE
  sa uuid := pg_temp.n28_seat('a');
  ta uuid := pg_temp.n28_tenant(pg_temp.n28_seat('a'));
  tb uuid := nullif(current_setting('n28.tenant_b', true), '')::uuid;
  sb uuid;
  l1 uuid;
  l2 uuid;
  r text;
  nt text;
  t text;
  w text;
  ten uuid;
  seat uuid;
  rel regclass;
  k integer;
BEGIN
  IF sa IS NULL OR ta IS NULL OR tb IS NULL OR ta = tb OR NOT EXISTS (SELECT 1 FROM public.brokerages b WHERE b.id = tb) THEN
    PERFORM pg_temp.n28_fx_note('FX', 'fixtures NOT written: seat A has no tenant, tenant B is not a brokerage, or the two are one tenant');
    RETURN;
  END IF;
  -- (1) Tenant B's seat: a demo admin made here, never a real person's seat; n28.seat_b points at it.
  r := pg_temp.n28_fx_row('users', tb, NULL, NULL, 'seat_b', '{"id": "@uuid", "user_type": "admin", "first_name": "N28", "last_name": "DEMO seat B"}'::jsonb, 0);
  IF r LIKE 'OK:%' THEN
    sb := substr(r, 4)::uuid;
    PERFORM set_config('n28.seat_b', sb::text, true);
  END IF;
  PERFORM pg_temp.n28_fx_note('FX-SEAT-B', 'tenant B demo admin seat: ' || pg_temp.n28_fx_said(r));
  -- (2) Tenant A: two active demo offices, and a demo broker pinned to the first, with no leadership row.
  r := pg_temp.n28_fx_row('locations', ta, sa, NULL, 'office1', '{"name": "N28 DEMO office 1", "status": "active"}'::jsonb, 0);
  IF r LIKE 'OK:%' THEN
    l1 := substr(r, 4)::uuid;
  END IF;
  PERFORM pg_temp.n28_fx_note('FX-OFFICE-1', 'tenant A demo office 1: ' || pg_temp.n28_fx_said(r));
  r := pg_temp.n28_fx_row('locations', ta, sa, NULL, 'office2', '{"name": "N28 DEMO office 2", "status": "active"}'::jsonb, 0);
  IF r LIKE 'OK:%' THEN
    l2 := substr(r, 4)::uuid;
  END IF;
  PERFORM pg_temp.n28_fx_note('FX-OFFICE-2', 'tenant A demo office 2: ' || pg_temp.n28_fx_said(r));
  IF l1 IS NOT NULL AND l2 IS NOT NULL THEN
    r := pg_temp.n28_fx_row('users', ta, NULL, l1, 'office_broker', '{"id": "@uuid", "user_type": "broker", "first_name": "N28", "last_name": "DEMO office broker", "location_id": "@loc"}'::jsonb, 0);
  ELSE
    r := 'ERR:the two demo offices were not both written';
  END IF;
  PERFORM pg_temp.n28_fx_note('FX-OFFICE-SEAT', 'tenant A demo broker pinned to office 1: ' || pg_temp.n28_fx_said(r));
  -- An office-pinned ADMIN beside it: the seat whose office narrowing broker_read_brokerage_listings applies (m1582 / m1587).
  IF l1 IS NOT NULL AND l2 IS NOT NULL THEN
    r := pg_temp.n28_fx_row('users', ta, NULL, l1, 'office_admin', '{"id": "@uuid", "user_type": "admin", "first_name": "N28", "last_name": "DEMO office admin", "location_id": "@loc"}'::jsonb, 0);
  ELSE
    r := 'ERR:the two demo offices were not both written';
  END IF;
  PERFORM pg_temp.n28_fx_note('FX-OFFICE-ADMIN', 'tenant A demo admin pinned to office 1: ' || pg_temp.n28_fx_said(r));
  -- (3) One demo row per probed table per tenant, on behalf of that tenant's seat.
  FOREACH t IN ARRAY p_tables LOOP
    rel := pg_temp.n28_rel(t);
    FOREACH w IN ARRAY ARRAY['a', 'b'] LOOP
      ten := CASE WHEN w = 'a' THEN ta ELSE tb END;
      seat := pg_temp.n28_seat(w);
      IF t = 'users' THEN
        r := 'skipped: its demo rows are the seats';
      ELSIF rel IS NULL OR NOT pg_temp.n28_has_col(rel, 'brokerage_id') THEN
        r := 'skipped: absent, or no tenant column';
      ELSE
        r := pg_temp.n28_fx_said(pg_temp.n28_fx_row(t, ten, seat, NULL, 'base', '{}'::jsonb, 0));
      END IF;
      PERFORM pg_temp.n28_fx_note('FX-' || t || '-' || upper(w), r);
    END LOOP;
  END LOOP;
  -- (3b) Each tenant's demo AGENT seat (a demo agent user and its agents row) and, for the deal and listing tables, one demo row
  -- that agent owns: the only rows a tenant-move or tenant-null probe can be made on when the named seats write none
  -- (agent_update_own_transactions admits is_agent_role() on the seat's own deals). n28.agent_a / n28.agent_b point at them.
  FOREACH w IN ARRAY ARRAY['a', 'b'] LOOP
    ten := CASE WHEN w = 'a' THEN ta ELSE tb END;
    r := pg_temp.n28_fx_row('users', ten, NULL, NULL, 'agent_seat', '{"id": "@uuid", "user_type": "agent", "first_name": "N28", "last_name": "DEMO agent seat"}'::jsonb, 0);
    nt := 'user ' || pg_temp.n28_fx_said(r);
    IF r LIKE 'OK:%' THEN
      seat := substr(r, 4)::uuid;
      r := pg_temp.n28_fx_row('agents', ten, seat, NULL, 'agent_seat', '{}'::jsonb, 0);
      nt := nt || '; agents ' || pg_temp.n28_fx_said(r);
      IF r LIKE 'OK:%' THEN
        IF w = 'a' THEN
          PERFORM set_config('n28.agent_a', seat::text, true);
        ELSE
          PERFORM set_config('n28.agent_b', seat::text, true);
        END IF;
        FOREACH t IN ARRAY ARRAY['listings', 'transactions'] LOOP
          IF t = ANY (p_tables) THEN
            nt := nt || '; ' || t || ' ' || pg_temp.n28_fx_said(pg_temp.n28_fx_row(t, ten, seat, NULL, 'agent_owned', '{}'::jsonb, 0));
          END IF;
        END LOOP;
      END IF;
    END IF;
    PERFORM pg_temp.n28_fx_note('FX-AGENT-SEAT-' || upper(w), 'tenant ' || upper(w) || ' demo agent seat: ' || nt);
  END LOOP;
  -- (4) Tenant A's office rows: one in each demo office for every table a packet reaches by office, the listing (with its
  -- private terms) included.
  FOREACH t IN ARRAY p_office LOOP
    FOR k IN 1..2 LOOP
      IF l1 IS NULL OR l2 IS NULL THEN
        r := 'NOT written - no two demo offices';
      ELSE
        r := pg_temp.n28_fx_said(pg_temp.n28_fx_row(t, ta, sa, CASE WHEN k = 1 THEN l1 ELSE l2 END, 'office' || k, '{}'::jsonb, 0));
      END IF;
      PERFORM pg_temp.n28_fx_note('FX-OFFICE-' || t || '-' || k, r);
    END LOOP;
  END LOOP;
  -- (5) A coordinator's deals in each tenant: the base transaction_assignments row above assigns a demo deal to a demo
  -- coordinator; here, one more demo deal that nobody is assigned.
  FOREACH w IN ARRAY ARRAY['a', 'b'] LOOP
    ten := CASE WHEN w = 'a' THEN ta ELSE tb END;
    r := pg_temp.n28_fx_said(pg_temp.n28_fx_row('transactions', ten, pg_temp.n28_seat(w), NULL, 'unassigned', '{}'::jsonb, 0));
    PERFORM pg_temp.n28_fx_note('FX-DEAL-UNASSIGNED-' || upper(w), r || '; an assigned demo deal: '
      || CASE WHEN EXISTS (SELECT 1 FROM pg_temp.n28_fx f WHERE f.tbl = 'transaction_assignments' AND f.tenant = ten) THEN 'yes' ELSE 'no' END);
  END LOOP;
  PERFORM pg_temp.n28_fx_note('FX-SUMMARY', (SELECT count(*) || ' demo rows written in ' || count(DISTINCT f.tbl) || ' tables' FROM pg_temp.n28_fx f));
END
$n28$;
`
}

/** The verdict. N28=PASS only when there is at least one gating row, no gating row is BLOCKED, and every release-blocking
 *  class has a gating REFUSED row; otherwise N28=BLOCKED, with the failing ids and any missing class. */
function verdictSelect(mode: string): string {
  const classes = RELEASE_BLOCKING_CLASSES.map(sq).join(", ")
  return `SELECT z.probe_id, z.class, z.packet, z.gate, z.expected, z.observed, z.verdict, z.detail FROM (
  SELECT r.seq AS k, r.probe_id, r.class, r.packet, CASE WHEN r.gating THEN 'gate' ELSE 'info' END AS gate, r.expected, r.observed, r.verdict, r.detail
    FROM pg_temp.n28_results r
  UNION ALL
  SELECT 2147483647, 'N28', 'verdict', ${sq(mode)}, 'gate', 'PASS',
    (SELECT count(*) FILTER (WHERE g.gating AND g.verdict = 'PASS') || ' of ' || count(*) FILTER (WHERE g.gating) || ' gating rows pass' FROM pg_temp.n28_results g),
    (SELECT CASE WHEN count(*) FILTER (WHERE g.gating) > 0
                  AND count(*) FILTER (WHERE g.gating AND g.verdict <> 'PASS') = 0
                  AND count(DISTINCT g.class) FILTER (WHERE g.gating AND g.expected = 'REFUSED' AND g.class IN (${classes})) = ${RELEASE_BLOCKING_CLASSES.length}
                 THEN 'N28=PASS' ELSE 'N28=BLOCKED' END FROM pg_temp.n28_results g),
    (SELECT coalesce(string_agg(g.probe_id, ',' ORDER BY g.seq) FILTER (WHERE g.gating AND g.verdict <> 'PASS'), '')
            || coalesce(' missing release-blocking class: ' || (SELECT string_agg(c, ',') FROM unnest(ARRAY[${classes}]) c
                 WHERE NOT EXISTS (SELECT 1 FROM pg_temp.n28_results h WHERE h.gating AND h.expected = 'REFUSED' AND h.class = c)), '')
       FROM pg_temp.n28_results g)
) z ORDER BY z.k;`
}

/** THE ONE OWNER-RUN FILE. Deterministic: the same tree and options give the same bytes. */
export function emitSql(plan: Plan, run: RunOptions): string {
  const probes = probesFor(plan, run)
  const assumed = assumedRun(plan, run)
  const MODE = run.mode.toUpperCase()
  const fx = run.fixtures ? fixtureTables(plan) : null
  const SECOND = fx ? "-v tenant_b=<demo tenant B>" : "-v seat_b=<seat of demo tenant B>"
  const byClass = new Map<string, number>()
  for (const p of probes) byClass.set(p.cls, (byClass.get(p.cls) ?? 0) + 1)
  const statics = plan.parts.flatMap((p) => p.statics.map((s) => `--   ${p.packet} ${s.table}.${s.policy}: ${s.tenantTested ? "tenant-tested" : s.crossTenant ? "NOT TENANT-TESTED" : "platform-gated"}`))
  const head = [
    "-- N28 TWO-TENANT LIVE SECURITY PROBE - owner-run - gate G159-N28 (wave 159, round Y, lane Y12)",
    `-- GENERATED by ${GENERATOR} from the packet files of this tree. Do not edit it; regenerate it.`,
    `-- MODE: ${MODE}`,
    `-- ASSUMES RUN: ${assumed.length ? assumed.join(", ") : "none"}`,
    `-- PACKETS DISCOVERED (${plan.parts.length} parts): ${plan.parts.map((p) => `${p.token}${p.rank ? ` ${p.rank}` : ""}${p.stamped ? " stamped" : ""}`).join(", ") || "none"}`,
    `-- PROBES: ${probes.length} calls - ${[...byClass].map(([k, v]) => `${k} ${v}`).join(", ")}${run.truncateTempCopy ? " - TRUNCATE also attempted on pg_temp copies (--truncate-temp-copy)" : ""}`,
    ...(fx ? [`-- FIXTURES (--fixtures): demo rows in ${fx.tables.length} probed tables per tenant, office rows in ${fx.office.join(", ")}, written inside this`,
      "-- transaction after the engine and before the first probe; tenant B's seat is a demo admin the fixture writes."] : []),
    "-- RUN (the owner, nobody else), from a folder outside the repository:",
    `--   psql "$N28_DATABASE_URL" -X -v seat_a=<seat of demo tenant A> ${SECOND} -f <this file> -o <output file>`,
    `--   npx tsx ${GENERATOR} --judge <output file>`,
    "-- WHAT IT DOES: one transaction. BEGIN at the top, ROLLBACK at the bottom, and no other transaction end anywhere. Every probe",
    "-- runs in its own subtransaction that a sentinel rolls back, so the seat, its claims and any row it touched are gone before the",
    "-- next probe. Functions and the result table live in pg_temp and vanish with the ROLLBACK. The file holds no connection",
    ...(fx ? [
      "-- string, no key, no token, no e-mail address and no id: seat A and tenant B arrive as psql variables at run time, every",
      "-- fixture id is made at run time, and the claims are built from the seat id and the role only. The FIXTURES block writes",
      "-- demo rows into public tables INSIDE this transaction (never a consent, release, marketing or permission set to true);",
      "-- the ROLLBACK at the bottom removes them. Outside that block the harness writes no row of its own outside pg_temp.",
    ] : [
      "-- string, no key, no token, no e-mail address and no id: the two seats arrive as psql variables at run time, and the claims",
      "-- are built from the seat id and the role only. The harness writes no row of its own outside pg_temp.",
    ]),
    `-- DISCOVERED WITH NO GATING PROBE: ${unprobed(plan, probes).join(", ") || "none"}`,
    "-- BLIND SPOTS (generation time):",
    ...(plan.blind.length ? plan.blind.map((b) => `--   ${b}`) : ["--   none"]),
    "-- STATIC (generation time): every packet policy, its packet-defined helpers inlined, through",
    "-- scripts/cross-tenant-read-simulator.ts classifyPolicyExpression:",
    ...(statics.length ? statics : ["--   none"]),
  ].join("\n")
  const meta = [
    "\\set ON_ERROR_STOP on",
    "\\set QUIET on",
    "\\if :{?seat_a}",
    "\\else",
    `\\echo 'N28: pass -v seat_a=<seat of demo tenant A> ${SECOND}'`,
    "\\quit",
    "\\endif",
    `\\if :{?${fx ? "tenant_b" : "seat_b"}}`,
    "\\else",
    `\\echo 'N28: pass -v seat_a=<seat of demo tenant A> ${SECOND}'`,
    "\\quit",
    "\\endif",
    "\\pset format unaligned",
    "\\pset fieldsep '|'",
    "\\pset tuples_only on",
    "\\pset footer off",
  ].join("\n")
  const setup = [
    "BEGIN;",
    "SET LOCAL statement_timeout = '300s';",
    "SET LOCAL lock_timeout = '5s';",
    `SELECT 'N28-RUN' AS probe_id, 'control' AS class, ${sq(MODE)} AS packet, set_config('n28.seat_a', (:'seat_a')::uuid::text, true) IS NOT NULL AND set_config(${fx ? "'n28.tenant_b', (:'tenant_b')" : "'n28.seat_b', (:'seat_b')"}::uuid::text, true) IS NOT NULL AS seats_set;`,
  ].join("\n")
  // One DO block per packet part (and one per global group), so a long run is several statements, each under the timeout.
  const groups = new Map<string, Probe[]>()
  for (const p of probes) { const k = p.cls === "truncate" && p.packet === "R-8" ? "R-8" : p.cls === "storage" ? "storage" : p.packet; groups.set(k, [...(groups.get(k) ?? []), p]) }
  const order = ["N28", ...plan.parts.map((p) => p.packet), "R-8", "storage"]
  const blocks = [...groups.keys()].sort((a, b) => (order.indexOf(a) === -1 ? 999 : order.indexOf(a)) - (order.indexOf(b) === -1 ? 999 : order.indexOf(b)))
    .map((k) => { const ps = groups.get(k)!.filter((p) => p.id !== "N28-BEFORE-CONTROL"); return ps.length ? `-- ${k}: ${ps.length} probe calls\nDO $n28run$\nBEGIN\n${ps.map((p) => `  ${p.line}`).join("\n")}\nEND\n$n28run$;` : "" }).filter(Boolean)
  const control = probes.find((p) => p.id === "N28-BEFORE-CONTROL")
  const prelude = fx ? [fixturesSql().trim(), "", `-- FIXTURES: written here, after the engine and before the first probe; the ROLLBACK at the bottom removes them\nDO $n28fx$\nBEGIN\n  PERFORM pg_temp.n28_fixtures(${textArr(fx.tables)}, ${textArr(fx.office)});\nEND\n$n28fx$;`, ""] : []
  return [
    head, "", meta, "", setup, "", ENGINE.trim(), run.truncateTempCopy ? `\n${TRUNCATE_COPY.trim()}` : "", "", ...prelude,
    ...blocks, control ? `-- BEFORE: the positive control on live, read from the rows above\nDO $n28run$\nBEGIN\n  ${control.line}\nEND\n$n28run$;` : "", "",
    verdictSelect(MODE), "", "ROLLBACK;", "",
  ].filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n")
}

/* ══ THE JUDGE: re-reads the owner's psql output and refuses PASS on any blocked, inconclusive or forged row ════════════════ */

export type OutRow = { id: string; cls: string; packet: string; gate: boolean; expected: string; observed: string; verdict: string; detail: string }
export function parseOutput(text: string): { rows: OutRow[]; verdict: OutRow | null } {
  const rows: OutRow[] = []
  let verdict: OutRow | null = null
  for (const line of text.split(/\r?\n/)) {
    const f = line.split("|")
    if (f.length < 8 || !["gate", "info"].includes(f[3])) continue
    const r = { id: f[0], cls: f[1], packet: f[2], gate: f[3] === "gate", expected: f[4], observed: f[5], verdict: f[6], detail: f.slice(7).join("|") }
    if (r.id === "N28" && r.cls === "verdict") verdict = r
    else rows.push(r)
  }
  return { rows, verdict }
}
export function judgeOutput(text: string): { verdict: "PASS" | "BLOCKED"; failing: string[]; problems: string[]; mode: string | null } {
  const { rows, verdict } = parseOutput(text)
  const problems: string[] = []
  for (const r of rows) {
    if (!["REFUSED", "ALLOWED", "INFO"].includes(r.expected) || !["REFUSED", "ALLOWED", "INCONCLUSIVE", "INFO"].includes(r.observed)) problems.push(`${r.id}: unknown expected/observed ${r.expected}/${r.observed}`)
    if (r.verdict !== (r.observed === r.expected ? "PASS" : "BLOCKED")) problems.push(`${r.id}: verdict ${r.verdict} does not follow from expected ${r.expected} and observed ${r.observed}`)
  }
  const failing = rows.filter((r) => r.gate && r.verdict !== "PASS").map((r) => r.id)
  const missing = RELEASE_BLOCKING_CLASSES.filter((c) => !rows.some((r) => r.gate && r.cls === c && r.expected === "REFUSED"))
  if (missing.length) problems.push(`no gating probe of release-blocking class: ${missing.join(", ")}`)
  if (!rows.some((r) => r.gate)) problems.push("no gating row in the output")
  if (!verdict) problems.push("no N28 verdict row (the run did not finish)")
  const pass = failing.length === 0 && problems.length === 0
  if (verdict && verdict.verdict === "N28=PASS" && !pass) problems.push("the verdict row says N28=PASS but the rows do not support it")
  if (verdict && verdict.verdict !== "N28=PASS" && pass) problems.push("the rows pass but the verdict row does not say N28=PASS")
  return { verdict: pass && verdict?.verdict === "N28=PASS" && problems.length === 0 ? "PASS" : "BLOCKED", failing, problems, mode: verdict?.packet ?? null }
}

/* ══ CLI (owner-run; never connects) ═══════════════════════════════════════════════════════════════════════════════════ */

export function cli(argv: string[]): number {
  const arg = (k: string) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined }
  const judge = arg("--judge")
  if (judge) {
    const j = judgeOutput(readFileSync(judge, "utf8"))
    console.log(`N28 judge (${j.mode ?? "mode unknown"}): ${j.verdict === "PASS" ? "N28=PASS" : "N28=BLOCKED"}`)
    if (j.failing.length) console.log(`  failing gating rows (${j.failing.length}): ${j.failing.join(", ")}`)
    for (const p of j.problems) console.log(`  problem: ${p}`)
    return j.verdict === "PASS" ? 0 : 1
  }
  const mode = arg("--mode")
  if (mode !== "before" && mode !== "after") { console.error(`usage: npx tsx ${GENERATOR} --mode before|after [--applied m1373,m1374,...] [--truncate-temp-copy] [--fixtures] --out <file>\n       npx tsx ${GENERATOR} --judge <psql output file>`); return 2 }
  const root = resolve(arg("--root") ?? process.cwd())
  const out = resolve(arg("--out") ?? join(tmpdir(), `n28-${mode}.sql`))
  const rel = relative(root, out)
  if (rel === "" || (!rel.startsWith("..") && !isAbsolute(rel))) {
    console.error(`n28: refusing to write ${out} inside the repository — the emitted file is the owner's run (never a migration, never committed); name a folder outside it`); return 2
  }
  const applied = (arg("--applied") ?? "").split(",").map((s) => s.trim()).filter(Boolean)
  const run: RunOptions = { mode, applied, truncateTempCopy: argv.includes("--truncate-temp-copy"), fixtures: argv.includes("--fixtures") }
  const plan = buildPlan(root)
  const sql = emitSql(plan, run)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, sql)
  const probes = probesFor(plan, run)
  const cov = coverage(probes)
  console.log(`N28 ${mode.toUpperCase()} probe file written: ${out}`)
  console.log(`  ${plan.parts.length} packet parts discovered; ${probes.length} probe calls; release-blocking classes present: ${cov.present.join(", ")}${cov.missing.length ? `; MISSING: ${cov.missing.join(", ")}` : ""}`)
  console.log(`  assumes run: ${assumedRun(plan, run).join(", ") || "none"}`)
  console.log(`  discovered with no gating probe: ${unprobed(plan, probes).join(", ") || "none"}; ${plan.blind.length} blind spots listed in the file header`)
  if (run.fixtures) console.log(`  fixtures: demo rows in ${fixtureTables(plan).tables.length} probed tables per tenant, written inside the run's one transaction before the first probe`)
  console.log(`  next: psql "$N28_DATABASE_URL" -X -v seat_a=<seat of demo tenant A> ${run.fixtures ? "-v tenant_b=<demo tenant B>" : "-v seat_b=<seat of demo tenant B>"} -f ${out} -o <output file>`)
  console.log(`        npx tsx ${GENERATOR} --judge <output file>`)
  return 0
}

const isEntry = (() => { try { return pathToFileURL(resolve(process.argv[1] ?? "")).href === import.meta.url } catch { return false } })()
if (isEntry) process.exit(cli(process.argv.slice(2)))
