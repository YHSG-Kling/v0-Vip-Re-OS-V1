#!/usr/bin/env tsx
/**
 * scripts/wave159-broker-kpis-guard.ts — wave 159. BROKER KPIs: GCI THROUGH THE ONE LADDER, AND NO FIGURE NOBODY MEASURED.
 *
 * Run: `NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-broker-kpis-guard.ts`
 * (key `test:wave159-broker-kpis`; a lane does not edit package.json, so the key is not registered there — the integrator adds it).
 *
 * THE DEFECT. lib/data/brokerKPIs.ts priced a closing as list_price × Number(commission_rate). listings.commission_rate is a
 * PERCENT (3 means 3 %), so a $500,000 listing at 3 read as $1,500,000 of GCI — 100 times too high. The same file returned a net
 * margin of GCI × 0.35, a speed-to-lead of 15 minutes for every lead, and a response time of 12 minutes: three constants.
 *
 * What runs is the PRODUCT: getBrokerKPIs and getAgentPerformance, through their real session gate (requireCallerTenant), on the
 * in-memory database (scripts/in-memory-supabase.ts). Every case is asserted in BOTH folds — the brokerage total and the agent's
 * own row — and every case carries a positive control.
 *   K1  rate 3 on $500,000 is $15,000 (never $1,500,000); the figure moves with the rate and with the window
 *   K2  a commission RECORDED on the listing's closed deal wins over the rate; an open deal, a DEFAULT-0 amount, a deleted deal
 *       and another listing's deal do not
 *   K3  nothing entered → $0, COUNTED, and the count is said in words (closedWithoutCommissionNote)
 *   K4  another tenant's listings, deals, contacts and conversations are never counted: at the door (a seat naming another
 *       brokerage is refused), in the predicates, and in the re-check after the read (a client that ignores the tenant filter)
 *   K5  net margin and appointments are null with "not measured" in words; speed-to-lead and reply time are read from the rows
 *       that record them (contacts.first_touched_at, conversation_insights.response_time_avg_seconds) or are null with the words
 *   K6  a REFUSED read is null and named in `refused` — never $0, never an empty board
 *   K7  every status the module filters on is in the live CHECK vocabulary, and every column it names is a live column
 *   K8  the ladder is the only pricing in the module, and every surface that reads these KPIs prints the note
 *
 * RED AT BASE: W159KPI_ROOT=<base tree> runs the same checks against the tree before the fix.
 * Writes nothing. BLIND SPOTS: printed at the end.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks } from "node:module"
import { randomUUID } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
import { SCHEMA_SNAPSHOT } from "./schema-snapshot"
import { CHECK_VOCABULARIES } from "./check-vocabularies"

const ROOT = process.env.W159KPI_ROOT || process.cwd()
const MODULE = "lib/data/brokerKPIs.ts"
const BARREL = "lib/data/index.ts"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

// ── seams (installed BEFORE any product module loads) ─────────────────────────────────────────────────────────────────
// The session and the database are the in-memory client seated per call; with none seated a read throws. The gate itself
// (lib/auth/require-caller.ts requireCallerTenant → lib/platform/acting-context.ts decideClaimedTenant) is the REAL one.
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ const c = globalThis.__KPI159.client; if (!c) throw new Error('no session client in this guard'); return c }",
  "@/lib/supabase/service": "export function createServiceClient(){ const c = globalThis.__KPI159.client; if (!c) throw new Error('no service client in this guard'); return c }",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__KPI159.ctx",
  "@/lib/identity": "export const getAgentContext = async () => globalThis.__KPI159.ctx",
}
const TA = randomUUID(), TB = randomUUID()
const SEAT = randomUUID()
const G = globalThis as any
G.__KPI159 = { client: null, ctx: { isAuthenticated: true, userId: SEAT, agentId: null, brokerageId: TA, userType: "broker", role: "broker", isImpersonating: false } }
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} is absent in this tree`); return {} }
  try { return await quiet(() => import(pathToFileURL(join(ROOT, p)).href)) } catch (e) { console.log(`  · ${p} could not be loaded here: ${(e as Error)?.message?.slice(0, 300)}`); return {} }
}

// ── the fixture world: two tenants, a broker seat in A, two agents in A, one in B ───────────────────────────────────────
type Row = Record<string, any>
const AG1 = randomUUID(), AG2 = randomUUID(), AGX = randomUUID()
const U1 = randomUUID(), U2 = randomUUID(), UX = randomUUID()
const DAY = 86_400_000
/** Inside every window (7d / 30d / 90d) on any run date: yesterday. The assertions are dollars, counts and words — never a date. */
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString()
const RECENT = daysAgo(1)
const LONG_AGO = daysAgo(400)
const PRICE = 500000

function world(seed: Record<string, Row[]> = {}, opts: Record<string, unknown> = {}) {
  const m: any = memSupabase({
    brokerages: [{ id: TA }, { id: TB }],
    users: [
      { id: SEAT, brokerage_id: TA, user_type: "broker", platform_role: null, team_id: null, first_name: "Bea", last_name: "Broker", email: "bea@example.test" },
      { id: U1, brokerage_id: TA, user_type: "agent", platform_role: null, team_id: null, first_name: "Ada", last_name: "One", email: "ada@example.test" },
      { id: U2, brokerage_id: TA, user_type: "agent", platform_role: null, team_id: null, first_name: "Ben", last_name: "Two", email: "ben@example.test" },
      { id: UX, brokerage_id: TB, user_type: "agent", platform_role: null, team_id: null, first_name: "Cy", last_name: "Other", email: "cy@example.test" },
    ],
    agents: [
      { id: AG1, user_id: U1, brokerage_id: TA, is_active: true },
      { id: AG2, user_id: U2, brokerage_id: TA, is_active: true },
      { id: AGX, user_id: UX, brokerage_id: TB, is_active: true },
    ],
    listings: [], transactions: [], contacts: [], conversation_insights: [],
    ...seed,
  }, { uuidIds: true, ...opts })
  m.auth = { getUser: async () => ({ data: { user: { id: SEAT, email: "bea@example.test", user_metadata: {} } }, error: null }) }
  return m
}
const sold = (over: Row = {}): Row => ({ id: randomUUID(), brokerage_id: TA, agent_id: AG1, status: "sold", lifecycle_stage: "CLOSED", list_price: PRICE, commission_rate: 3, created_at: daysAgo(40), updated_at: RECENT, deleted_at: null, ...over })
const deal = (listingId: string, over: Row = {}): Row => ({ id: randomUUID(), brokerage_id: TA, agent_id: AG1, listing_id: listingId, status: "closed", stage: "CLOSED", commission_amount: 12000, purchase_price: PRICE, close_date: RECENT.slice(0, 10), deleted_at: null, ...over })
const contact = (over: Row = {}): Row => ({ id: randomUUID(), contact_id: randomUUID(), brokerage_id: TA, agent_id: AG1, created_at: RECENT, first_touched_at: null, first_touch_channel: null, ...over })
const touchedAfter = (seconds: number, over: Row = {}): Row => contact({ first_touched_at: new Date(Date.parse(RECENT) + seconds * 1000).toISOString(), first_touch_channel: "sms", ...over })
const insight = (seconds: number | null, over: Row = {}): Row => ({ id: randomUUID(), brokerage_id: TA, agent_id: AG1, conversation_id: randomUUID(), response_time_avg_seconds: seconds, updated_at: RECENT, created_at: RECENT, ...over })

/** A client that IGNORES the tenant filter on every table but the seat's own row: the "looser client" the re-check stands over. */
function loosened(m: any) {
  return {
    auth: m.auth, tables: m.tables,
    from(table: string) {
      const b = m.from(table)
      const eq = b.eq.bind(b)
      b.eq = (col: string, v: unknown) => (col === "brokerage_id" ? b : eq(col, v))
      return b
    },
  }
}

let KPI: any = {}
type Driven = { __threw?: string } & Row
async function drive(client: any, fn: () => Promise<any>): Promise<any> {
  G.__KPI159.client = client
  try { return await quiet(fn) } catch (e) { return { __threw: (e as Error)?.message ?? String(e) } } finally { G.__KPI159.client = null }
}
const kpis = (client: any, brokerage: string = TA, range = "30d"): Promise<Driven> =>
  typeof KPI.getBrokerKPIs === "function" ? drive(client, () => KPI.getBrokerKPIs(brokerage, range)) : Promise.resolve({ __threw: "getBrokerKPIs absent" })
const board = (client: any, brokerage: string = TA, range = "30d"): Promise<any> =>
  typeof KPI.getAgentPerformance === "function" ? drive(client, () => KPI.getAgentPerformance(brokerage, range)) : Promise.resolve({ __threw: "getAgentPerformance absent" })
const rowOf = (b: any, agentId: string): Row | null => (Array.isArray(b) ? b.find((r: Row) => r.agentId === agentId) ?? null : null)
/** Both folds for one seed: the brokerage total, and agent one's row on the board. */
async function both(seed: Record<string, Row[]>, opts: Record<string, unknown> = {}, range = "30d") {
  const k = await kpis(world(seed, opts), TA, range)
  const b = await board(world(seed, opts), TA, range)
  return { k, b, a: rowOf(b, AG1) }
}
const brief = (r: { k: Driven; b: any; a: Row | null }) => ({ brokerage: r.k, agentOne: r.a ?? r.b })
const gciIs = (r: { k: Driven; a: Row | null }, dollars: number | null) => r.k?.gci === dollars && !!r.a && r.a.gci === dollars
const countsAre = (x: Row | null | undefined, recorded: number, rate: number, without: number) => !!x && x.gciFromRecorded === recorded && x.gciFromEnteredRate === rate && x.closedWithoutCommission === without

const NOTE_ONE = "1 closed deal has no commission recorded, so it is not counted in this revenue."
const NOTE_TWO = "2 closed deals have no commission recorded, so they are not counted in this revenue."

// ── K7's reader: every .from("table") chain in a source text, with the columns and status literals it names ────────────────
interface Chain { table: string; columns: string[]; literals: Array<{ column: string; value: string }> }
function chainsOf(source: string): Chain[] {
  const text = stripComments(source)
  const out: Chain[] = []
  const starts = [...text.matchAll(/\.from\(\s*"([a-z_0-9]+)"\s*\)/g)]
  for (let i = 0; i < starts.length; i++) {
    const body = text.slice(starts[i].index!, i + 1 < starts.length ? starts[i + 1].index! : text.length)
    const columns = new Set<string>()
    for (const s of body.matchAll(/\.select\(\s*"([^"]*)"/g)) {
      // An embed (`users(first_name, …)`) names ANOTHER table's columns; this reader checks the chain's own.
      for (const c of s[1].replace(/\w+\([^)]*\)/g, "").split(",").map((x) => x.trim()).filter(Boolean)) columns.add(c)
    }
    for (const f of body.matchAll(/\.(?:eq|neq|in|is|not|gte|lte|gt|lt|order)\(\s*"([a-z_0-9]+)"/g)) columns.add(f[1])
    const literals: Chain["literals"] = []
    for (const f of body.matchAll(/\.eq\(\s*"([a-z_0-9]+)"\s*,\s*"([^"]*)"\s*\)/g)) literals.push({ column: f[1], value: f[2] })
    for (const f of body.matchAll(/\.in\(\s*"([a-z_0-9]+)"\s*,\s*\[([^\]]*)\]/g)) for (const v of f[2].matchAll(/"([^"]*)"/g)) literals.push({ column: f[1], value: v[1] })
    out.push({ table: starts[i][1], columns: [...columns], literals })
  }
  return out
}
function judgeChains(chains: Chain[]): { badColumns: string[]; badLiterals: string[]; judgedLiterals: string[] } {
  const badColumns: string[] = [], badLiterals: string[] = [], judgedLiterals: string[] = []
  for (const c of chains) {
    const cols = SCHEMA_SNAPSHOT[c.table]
    if (!cols) { badColumns.push(`${c.table} (not a table in the schema snapshot)`); continue }
    for (const col of c.columns) if (!cols.includes(col)) badColumns.push(`${c.table}.${col}`)
    for (const l of c.literals) {
      const vocab = CHECK_VOCABULARIES[c.table]?.[l.column]
      if (!vocab) continue // no CHECK on this column: any text is storable, so there is no vocabulary to hold it to
      judgedLiterals.push(`${c.table}.${l.column}=${l.value}`)
      if (!vocab.includes(l.value)) badLiterals.push(`${c.table}.${l.column}=${l.value}`)
    }
  }
  return { badColumns, badLiterals, judgedLiterals }
}

// ── K5 / K8's finders, each run on comment- AND string-blanked source (a tombstone that quotes the old line is not code) ─────
/** A KPI name given a bare number: `netMargin = gci * 0.35` is caught by FRACTION_TIMES; this one sees `avgResponseTime = 12`. */
const KPI_CONSTANT = /\b(?:netMargin|speedToLead|avgResponseTime|appointmentsSet)\b\s*[:=]\s*-?\d/
/** A fractional multiplier (`* 0.35`, `0.35 *`): an assumed share of something. */
const FRACTION_TIMES = /\*\s*0?\.\d+|(?<![\w.])0?\.\d+\s*\*/
/** A fixed amount added per row (`sum + 15`). */
const PER_ROW_CONSTANT = /\bsum\s*\+\s*\d/
/** A price multiplied by a rate outside the ladder — the defect's own shape. */
const PRICE_TIMES_RATE = /\b\w*price\b\s*\*|\*\s*(?:Number\(\s*)?[\w.]*commission_rate/
const sees = (re: RegExp, source: string) => re.test(blankStrings(source))

const SURFACE_ROOTS = ["app", "lib", "components", "services", "hooks", "contexts", "constants", "workflows", "remotion", "supabase/functions", "plugins", "tools", "types"]
const READS_KPIS = /\b(?:getBrokerKPIs|getAgentPerformance)\b/
/** A file that reads these KPIs and never reads the note. */
const surfaceWithoutNote = (source: string) => { const code = blankStrings(source); return READS_KPIS.test(code) && !/\bgciNote\b/.test(code) }

async function main() {
  console.log(`wave159-broker-kpis guard — ROOT=${ROOT}`)
  KPI = await tryLoad(MODULE)
  const CLP = await tryLoad("lib/finance/commission-leak-policy.ts")
  const TS = await tryLoad("lib/transactions/transaction-status.ts")
  check("the two KPI readers load: lib/data/brokerKPIs.ts exports getBrokerKPIs and getAgentPerformance", typeof KPI.getBrokerKPIs === "function" && typeof KPI.getAgentPerformance === "function")
  check("the ONE ladder loads: lib/finance/commission-leak-policy.ts exports dealCommissionFigure, recordedCommission and closedWithoutCommissionNote", typeof CLP.dealCommissionFigure === "function" && typeof CLP.recordedCommission === "function" && typeof CLP.closedWithoutCommissionNote === "function")

  // ═══ K1 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K1 — rate 3 on $500,000 is $15,000")
  const k1 = await both({ listings: [sold()] })
  check("K1 a sold $500,000 listing with commission_rate 3 and no deal row is $15,000 of GCI in the brokerage total AND on the agent's row", gciIs(k1, 15000), brief(k1))
  check("K1 …never the percent-as-a-fraction figure ($1,500,000), in either fold", k1.k?.gci !== 1500000 && k1.a?.gci !== 1500000 && k1.k?.gci != null, brief(k1))
  check("K1 …it is ONE closing, priced from the entered rate, with nothing left out and so no note", k1.k?.closings === 1 && k1.a?.closedDeals === 1 && countsAre(k1.k, 0, 1, 0) && countsAre(k1.a, 0, 1, 0) && k1.k?.gciNote === null && k1.a?.gciNote === null, brief(k1))
  const k1six = await both({ listings: [sold({ commission_rate: 6 })] })
  const k1other = await both({ listings: [sold({ commission_rate: 2.5, list_price: 400000 })] })
  const k1text = await both({ listings: [sold({ commission_rate: "3", list_price: "500000" })] })
  check("K1 POSITIVE CONTROL: the figure is the RATE's — 6 on $500,000 is $30,000 and 2.5 on $400,000 is $10,000 (a constant could not move)", gciIs(k1six, 30000) && gciIs(k1other, 10000), { six: brief(k1six), other: brief(k1other) })
  check("K1 a numeric column that arrives as text (PostgREST numeric → \"3\", \"500000\") reads the same $15,000", gciIs(k1text, 15000), brief(k1text))
  const k1old = await both({ listings: [sold({ updated_at: LONG_AGO })] })
  const k1pending = await both({ listings: [sold({ status: "pending" })] })
  check("K1 POSITIVE CONTROL: the fixture reaches the query — the same listing last updated 400 days ago, or still pending, is not a closing ($0, 0 closings)", gciIs(k1old, 0) && k1old.k?.closings === 0 && k1old.a?.closedDeals === 0 && gciIs(k1pending, 0) && k1pending.k?.closings === 0, { old: brief(k1old), pending: brief(k1pending) })
  const k1week = await both({ listings: [sold(), sold({ updated_at: daysAgo(20) })] }, {}, "7d")
  const k1month = await both({ listings: [sold(), sold({ updated_at: daysAgo(20) })] }, {}, "30d")
  check("K1 the window is honoured: of two such listings (updated 1 and 20 days ago) 7d counts one ($15,000) and 30d counts both ($30,000)", gciIs(k1week, 15000) && gciIs(k1month, 30000), { week: brief(k1week), month: brief(k1month) })

  // ═══ K2 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K2 — a commission RECORDED on the closed deal wins over the rate")
  const L = sold()
  const k2 = await both({ listings: [L], transactions: [deal(L.id)] })
  check("K2 the same listing (rate 3 → $15,000) with $12,000 recorded on its closed deal is $12,000 in both folds — the recorded commission wins", gciIs(k2, 12000) && countsAre(k2.k, 1, 0, 0) && countsAre(k2.a, 1, 0, 0), brief(k2))
  const k2funded = await both({ listings: [L], transactions: [deal(L.id, { status: "funded" })] })
  check("K2 CLOSED is the canonical column: a FUNDED deal's recorded commission wins the same way", gciIs(k2funded, 12000) && countsAre(k2funded.k, 1, 0, 0), brief(k2funded))
  const k2norate = await both({ listings: [sold({ id: L.id, commission_rate: null })], transactions: [deal(L.id, { commission_amount: 9000 })] })
  check("K2 a recorded commission needs no rate: no rate entered + $9,000 recorded is $9,000, and nothing is counted as left out", gciIs(k2norate, 9000) && countsAre(k2norate.k, 1, 0, 0) && k2norate.k?.gciNote === null, brief(k2norate))
  const k2two = await both({ listings: [L], transactions: [deal(L.id, { commission_amount: 7000 }), deal(L.id, { commission_amount: 5000, status: "funded" })] })
  check("K2 two closed deals on one listing: their recorded commissions add ($7,000 + $5,000 = $12,000), still one closing", gciIs(k2two, 12000) && k2two.k?.closings === 1 && countsAre(k2two.k, 1, 0, 0), brief(k2two))
  const notRecorded: Array<[string, Row]> = [
    ["an OPEN deal (under_contract) with $12,000 on it", deal(L.id, { status: "under_contract", stage: "UNDER_CONTRACT" })],
    ["a LOST deal with $12,000 on it", deal(L.id, { status: "lost", stage: "LOST" })],
    ["a closed deal whose amount is the column DEFAULT 0", deal(L.id, { commission_amount: 0 })],
    ["a closed deal with no amount", deal(L.id, { commission_amount: null })],
    ["a closed deal that was deleted", deal(L.id, { deleted_at: RECENT })],
    ["a closed deal on ANOTHER listing", deal(randomUUID())],
  ]
  for (const [label, tx] of notRecorded) {
    const r = await both({ listings: [L], transactions: [tx] })
    check(`K2 POSITIVE CONTROL: ${label} is not "recorded on this closing" — the entered rate answers ($15,000), so the win above is the record's`, gciIs(r, 15000) && countsAre(r.k, 0, 1, 0) && countsAre(r.a, 0, 1, 0), brief(r))
  }

  // ═══ K3 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K3 — nothing entered: $0, COUNTED, and said in words")
  const wordsOk = typeof CLP.closedWithoutCommissionNote === "function" && CLP.closedWithoutCommissionNote(1) === NOTE_ONE && CLP.closedWithoutCommissionNote(2) === NOTE_TWO && CLP.closedWithoutCommissionNote(0) === null
  check("K3 the one wording (closedWithoutCommissionNote): 1 → the singular sentence, 2 → the plural, 0 → no words", wordsOk)
  const k3 = await both({ listings: [sold({ commission_rate: null })] })
  check("K3 a sold listing with no rate entered and no commission recorded adds $0, is still ONE closing, and is COUNTED (1) in both folds", gciIs(k3, 0) && k3.k?.closings === 1 && k3.a?.closedDeals === 1 && countsAre(k3.k, 0, 0, 1) && countsAre(k3.a, 0, 0, 1), brief(k3))
  check("K3 …and both folds carry the words, exactly the ladder's: \"1 closed deal has no commission recorded, so it is not counted in this revenue.\"", k3.k?.gciNote === NOTE_ONE && k3.a?.gciNote === NOTE_ONE, brief(k3))
  const k3two = await both({ listings: [sold({ commission_rate: null }), sold({ commission_rate: null })] })
  check("K3 two of them: counted 2, and the plural words", gciIs(k3two, 0) && countsAre(k3two.k, 0, 0, 2) && k3two.k?.gciNote === NOTE_TWO && k3two.a?.gciNote === NOTE_TWO, brief(k3two))
  const nothingEntered: Array<[string, Row]> = [
    ["a rate of 0", { commission_rate: 0 }],
    ["a rate above 100 (300 — not a percent anyone entered)", { commission_rate: 300 }],
    ["a rate of 3 with no list price", { list_price: null }],
    ["a rate that is not a number", { commission_rate: "three" }],
  ]
  for (const [label, over] of nothingEntered) {
    const r = await both({ listings: [sold(over)] })
    check(`K3 ${label} is "nothing entered": $0, counted, with the words — never a guessed figure`, gciIs(r, 0) && countsAre(r.k, 0, 0, 1) && countsAre(r.a, 0, 0, 1) && r.k?.gciNote === NOTE_ONE, brief(r))
  }
  const M1 = sold(), M2 = sold(), M3 = sold({ commission_rate: null })
  const k3mixed = await both({ listings: [M1, M2, M3], transactions: [deal(M1.id)] })
  check("K3 three closings — $12,000 recorded, $15,000 from the entered rate, one with nothing: GCI is $27,000, counted 1 / 1 / 1, and the note says one is left out", gciIs(k3mixed, 27000) && k3mixed.k?.closings === 3 && countsAre(k3mixed.k, 1, 1, 1) && countsAre(k3mixed.a, 1, 1, 1) && k3mixed.k?.gciNote === NOTE_ONE && k3mixed.a?.gciNote === NOTE_ONE, brief(k3mixed))
  check("K3 POSITIVE CONTROL: the count is what is MISSING — the same listing with its rate entered (K1) is counted 0 and carries no note", countsAre(k1.k, 0, 1, 0) && k1.k?.gciNote === null && k1.a?.gciNote === null)
  const k3open = await both({ listings: [sold({ commission_rate: null, status: "pending" }), sold({ commission_rate: null, status: "active" })] })
  check("K3 POSITIVE CONTROL: the count is CLOSINGS only — a pending and an active listing with no rate are not \"closed deals with no commission\"", gciIs(k3open, 0) && countsAre(k3open.k, 0, 0, 0) && k3open.k?.gciNote === null && k3open.k?.closings === 0, brief(k3open))

  // ═══ K4 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K4 — another tenant's rows are never counted")
  const mine = sold()
  const theirs = sold({ brokerage_id: TB, agent_id: AGX, list_price: 900000 })               // tenant B's own closing
  const theirsMyAgent = sold({ brokerage_id: TB, agent_id: AG1, list_price: 700000 })       // tenant B's row carrying tenant A's agent id
  const theirDealOnMine = deal(mine.id, { brokerage_id: TB, commission_amount: 50000 })      // tenant B's deal row pointing at A's listing
  const signedMine = sold({ status: "listing_signed", lifecycle_stage: "LISTING_AGREEMENT_SIGNED", created_at: RECENT })
  const crossSeed = {
    listings: [mine, theirs, theirsMyAgent, signedMine,
      sold({ brokerage_id: TB, agent_id: AG1, status: "listing_signed", lifecycle_stage: "LISTING_AGREEMENT_SIGNED", created_at: RECENT }), // B's signed listing
      sold({ brokerage_id: TB, agent_id: AG1, status: "pending" }),                                                                         // B's pending listing
      sold({ brokerage_id: TB, agent_id: AG1, status: "active" })],                                                                          // B's active listing
    transactions: [theirDealOnMine],
    contacts: [contact(), contact({ brokerage_id: TB })],
  }
  const k4 = await both(crossSeed)
  check("K4 tenant A's total is A's one closing — $15,000, 1 closing: B's $900,000 listing, B's listing carrying A's agent id, and B's $50,000 deal row on A's listing add nothing", gciIs(k4, 15000) && k4.k?.closings === 1 && k4.a?.closedDeals === 1 && countsAre(k4.k, 0, 1, 0) && countsAre(k4.a, 0, 1, 0), brief(k4))
  check("K4 the board is A's roster only: B's agent has no row", Array.isArray(k4.b) && k4.b.length === 2 && !rowOf(k4.b, AGX) && !!rowOf(k4.b, AG2), k4.b)
  const countsOnlyMine = (k: Row, a: Row | null) => k?.newLeads7Days === 1 && k?.signedListings === 1 && k?.fallThroughRate === 0 && a?.newLeads === 1 && a?.activeDeals === 0
  check("K4 the counts are A's too: 1 new contact, 1 signed listing, 0 pending of 1 (0 %), and agent one has 1 new contact and 0 active listings — B's contact and B's signed / pending / active listings carrying A's agent id add nothing", countsOnlyMine(k4.k, k4.a), brief(k4))
  const inA = (r: Row) => ({ ...r, brokerage_id: TA })
  const k4control = await both({ listings: crossSeed.listings.map(inA), transactions: crossSeed.transactions.map(inA), contacts: crossSeed.contacts.map(inA) })
  check("K4 POSITIVE CONTROL: the SAME rows, once they are tenant A's, ARE counted — $50,000 recorded + $27,000 + $21,000 = $98,000 over 3 closings; agent one's row $71,000 over 2", k4control.k?.gci === 98000 && k4control.k?.closings === 3 && k4control.a?.gci === 71000 && k4control.a?.closedDeals === 2, brief(k4control))
  check("K4 …and so are the counts: 2 new contacts, 2 signed listings, 1 pending of 4 (25 %), and agent one has 2 new contacts and 2 active listings", k4control.k?.newLeads7Days === 2 && k4control.k?.signedListings === 2 && k4control.k?.fallThroughRate === 25 && k4control.a?.newLeads === 2 && k4control.a?.activeDeals === 2, brief(k4control))
  const doorK = await kpis(world(crossSeed), TB), doorB = await board(world(crossSeed), TB)
  check("K4 THE DOOR: a seat in tenant A that names tenant B is REFUSED by both readers (the tenant is the session's) — no figure comes back", typeof doorK.__threw === "string" && /not yours/i.test(doorK.__threw) && typeof doorB?.__threw === "string" && /not yours/i.test(doorB.__threw), { doorK, doorB })
  const anon = world(crossSeed); anon.auth = { getUser: async () => ({ data: { user: null }, error: null }) }
  const anonK = await kpis(anon), anonB = await board(anon)
  check("K4 THE DOOR: no session → refused (never an empty board, never a $0)", typeof anonK.__threw === "string" && typeof anonB?.__threw === "string", { anonK, anonB })
  check("K4 POSITIVE CONTROL: the same seat naming its OWN tenant is served (the K4 figures above came through this door)", k4.k?.__threw === undefined && Array.isArray(k4.b))
  const looseProbe = await (loosened(world(crossSeed)) as any).from("listings").select("id").eq("brokerage_id", TA)
  const looseK = await kpis(loosened(world(crossSeed))), looseB = await board(loosened(world(crossSeed)))
  check("K4 THE RE-CHECK: on a client that IGNORES the tenant filter, both folds still read $15,000 over 1 closing, the counts are still A's, and the board is still A's two agents", looseK.gci === 15000 && looseK.closings === 1 && rowOf(looseB, AG1)?.gci === 15000 && rowOf(looseB, AG1)?.closedDeals === 1 && countsOnlyMine(looseK, rowOf(looseB, AG1)) && Array.isArray(looseB) && looseB.length === 2 && !rowOf(looseB, AGX), { looseK, looseB })
  check("K4 POSITIVE CONTROL: that client really is loose — a read filtered to tenant A returns all 7 listings, B's five included", Array.isArray(looseProbe?.data) && looseProbe.data.length === 7, looseProbe)

  // ═══ K5 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K5 — no figure nobody measured: net margin, appointments, speed-to-lead, reply time")
  const NOT = typeof KPI.KPI_NOT_MEASURED === "string" ? KPI.KPI_NOT_MEASURED : "\u0000absent"
  check("K5 net margin is NOT a share of GCI: on $15,000 of GCI it is null (not $5,250) and carries words that begin \"Not measured\"", k1.k?.netMargin === null && k1.k?.netMargin !== 5250 && typeof k1.k?.netMarginNote === "string" && k1.k.netMarginNote.startsWith(NOT) && k1.k.netMarginNote === KPI.NET_MARGIN_NOT_MEASURED, { netMargin: k1.k?.netMargin, note: k1.k?.netMarginNote })
  check("K5 appointments set is null with words (it was a constant 0, which reads as \"nobody booked\")", k1.k?.appointmentsSet === null && typeof k1.k?.appointmentsSetNote === "string" && k1.k.appointmentsSetNote.startsWith(NOT), { appointmentsSet: k1.k?.appointmentsSet, note: k1.k?.appointmentsSetNote })
  const k5seed = {
    contacts: [touchedAfter(120), touchedAfter(600), contact(), contact({ agent_id: AG2 }), contact({ agent_id: AG2 }),
      touchedAfter(5, { brokerage_id: TB }),                       // tenant B's contact carrying A's agent id
      touchedAfter(5, { created_at: LONG_AGO, first_touched_at: new Date(Date.parse(LONG_AGO) + 5000).toISOString() })], // outside the window
    conversation_insights: [insight(300), insight(900), insight(null), insight(6, { brokerage_id: TB }), insight(6, { updated_at: LONG_AGO })],
  }
  const k5 = await both(k5seed)
  const a5 = k5.a, b5 = rowOf(k5.b, AG2)
  check("K5 speed-to-lead is MEASURED: agent one's contacts were first touched 120 s and 600 s after creation → median 360 s = 6 minutes (not 15), from 2 of 3 new contacts", a5?.speedToLead === 6 && a5?.speedToLeadNote === "Median time to the first recorded touch, from 2 of this agent's 3 new contacts." && a5?.newLeads === 3, a5)
  check("K5 …an agent whose 2 new contacts have NO first touch recorded: null, with the words — never a stand-in minute", !!b5 && b5.speedToLead === null && b5.speedToLeadNote === `${NOT} — no first touch is recorded on this agent's 2 new contacts.` && b5.newLeads === 2, b5)
  const k5moved = await both({ ...k5seed, contacts: [...k5seed.contacts, touchedAfter(60)] })
  check("K5 POSITIVE CONTROL: it moves with the rows — one more contact touched at 60 s makes the median 120 s = 2 minutes, from 3 of 4", k5moved.a?.speedToLead === 2 && k5moved.a?.speedToLeadNote === "Median time to the first recorded touch, from 3 of this agent's 4 new contacts.", k5moved.a)
  check("K5 reply time is MEASURED: two analysed conversations at 300 s and 900 s → 600 s = 10 minutes (not 12); a conversation with no reply time is not a 0", a5?.avgResponseTime === 10 && a5?.avgResponseTimeNote === "Average reply time across 2 analysed conversations.", a5)
  check("K5 …an agent with no analysed conversation: null, with the words", !!b5 && b5.avgResponseTime === null && b5.avgResponseTimeNote === `${NOT} — no analysed conversation in this window has a reply time recorded.`, b5)
  const k5none = await both({})
  check("K5 an agent with no new contacts at all: null — \"no new contacts in this window\" (0 leads never averaged to 0 minutes)", k5none.a?.speedToLead === null && k5none.a?.speedToLeadNote === `${NOT} — no new contacts in this window.` && k5none.a?.newLeads === 0 && k5none.a?.avgResponseTime === null, k5none.a)
  check("K5 POSITIVE CONTROL: tenant B's contact and conversation carrying agent one's id (5 s, 6 s) and the rows from 400 days ago are in the database and did NOT pull the 6 and 10 minutes down", k5seed.contacts.length === 7 && k5seed.conversation_insights.length === 5 && a5?.speedToLead === 6 && a5?.avgResponseTime === 10)
  const moduleSource = raw(MODULE)
  check("K5 SOURCE: no KPI is given a bare number, nothing is multiplied by a fraction, nothing adds a fixed amount per row (comment- and string-blanked)", moduleSource.length > 0 && !sees(KPI_CONSTANT, moduleSource) && !sees(FRACTION_TIMES, moduleSource) && !sees(PER_ROW_CONSTANT, moduleSource), { kpiConstant: sees(KPI_CONSTANT, moduleSource), fractionTimes: sees(FRACTION_TIMES, moduleSource), perRow: sees(PER_ROW_CONSTANT, moduleSource) })
  const OLD_LINES = ["  const netMargin = gci * 0.35", "      ? leads.reduce((sum: number, _lead: any) => sum + 15, 0) / leads.length", "    const avgResponseTime = 12 // minutes", "    appointmentsSet: 0,"]
  check("K5 POSITIVE CONTROL: the finders see the four lines this replaced (× 0.35, sum + 15, = 12, appointmentsSet: 0) and miss the same text in a comment or a string", sees(FRACTION_TIMES, OLD_LINES[0]) && sees(PER_ROW_CONSTANT, OLD_LINES[1]) && sees(KPI_CONSTANT, OLD_LINES[2]) && sees(KPI_CONSTANT, OLD_LINES[3])
    && !sees(FRACTION_TIMES, "// const netMargin = gci * 0.35\nconst x = 1") && !sees(KPI_CONSTANT, "const s = \"avgResponseTime = 12\"") && !sees(KPI_CONSTANT, "const out = { netMargin: null, speedToLead: speed.minutes }"))

  // ═══ K6 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K6 — a refused read is not a zero")
  const k6deals = await both({ listings: [sold()] }, { refuse: { transactions: "permission denied for table transactions" } })
  check("K6 the deals read REFUSED: GCI is null in both folds — not $15,000 (a recorded commission may exist unseen) and not $0 — and `refused` names the read", gciIs(k6deals, null) && k6deals.k?.closings === 1 && Array.isArray(k6deals.k?.refused) && k6deals.k.refused.some((s: string) => /closed deals/.test(s) && /permission denied/.test(s)) && Array.isArray(k6deals.a?.refused) && k6deals.a.refused.some((s: string) => /permission denied/.test(s)), brief(k6deals))
  const k6listings = await kpis(world({ listings: [sold()] }, { refuse: { listings: "permission denied for table listings" } }))
  check("K6 the listings read REFUSED: GCI is null and each refused read is named (sold, signed and pending listings)", k6listings.gci === null && Array.isArray(k6listings.refused) && k6listings.refused.length === 3 && k6listings.refused.every((s: string) => /permission denied/.test(s)), k6listings)
  const k6insights = await both(k5seed, { refuse: { conversation_insights: "permission denied for table conversation_insights" } })
  check("K6 the conversations read REFUSED: reply time is null and says it could not be read; speed-to-lead (a different read) is still 6 minutes", k6insights.a?.avgResponseTime === null && /could not be read/.test(String(k6insights.a?.avgResponseTimeNote)) && k6insights.a?.speedToLead === 6 && k6insights.a?.refused?.length === 1, k6insights.a)
  const k6roster = await board(world({ listings: [sold()] }, { refuse: { agents: "permission denied for table agents" } }))
  check("K6 the roster read REFUSED: the board is a refusal (thrown), not an empty list that reads as \"no agents\"", typeof k6roster?.__threw === "string" && /roster could not be read/.test(k6roster.__threw), k6roster)
  check("K6 POSITIVE CONTROL: the same world with nothing refused answers $15,000 with an empty `refused` in both folds", gciIs(k1, 15000) && Array.isArray(k1.k?.refused) && k1.k.refused.length === 0 && Array.isArray(k1.a?.refused) && k1.a.refused.length === 0, brief(k1))

  // ═══ K7 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K7 — the statuses and columns the module names are the live ones")
  const chains = chainsOf(moduleSource)
  const judged = judgeChains(chains)
  const tablesRead = [...new Set(chains.map((c) => c.table))].sort()
  console.log(`  · ${chains.length} read chains over ${tablesRead.join(", ") || "(none)"}; status literals judged: ${judged.judgedLiterals.join(", ") || "(none)"}`)
  check("K7 the reader found the module's reads: listings, transactions, contacts, conversation_insights and agents are each read", ["agents", "contacts", "conversation_insights", "listings", "transactions"].every((t) => tablesRead.includes(t)), tablesRead)
  check("K7 every status / stage literal the module filters on is in the live CHECK vocabulary of its own table (scripts/check-vocabularies.ts)", chains.length > 0 && judged.badLiterals.length === 0, judged.badLiterals)
  check("K7 …\"sold\" (a closing) and \"pending\" are both listings.status values, and the signed stage is a listings.lifecycle_stage value — each found in the module, not assumed", ["listings.status=sold", "listings.status=pending", "listings.lifecycle_stage=LISTING_AGREEMENT_SIGNED"].every((l) => judged.judgedLiterals.includes(l)), judged.judgedLiterals)
  check("K7 every column the module selects or filters on is a live column of its table (scripts/schema-snapshot.ts)", chains.length > 0 && judged.badColumns.length === 0, judged.badColumns)
  const closedSet: string[] = Array.isArray(TS.PIPELINE_COLUMN_STATUSES?.closed) ? [...TS.PIPELINE_COLUMN_STATUSES.closed] : []
  check("K7 the deal statuses read as CLOSED come from the canonical column (PIPELINE_COLUMN_STATUSES.closed) and each is a live transactions.status", closedSet.length > 0 && closedSet.every((s) => (CHECK_VOCABULARIES.transactions?.status ?? []).includes(s)) && /PIPELINE_COLUMN_STATUSES\.closed/.test(stripComments(moduleSource)), closedSet)
  const specimen = judgeChains(chainsOf('const q = db.from("listings").select("id, list_price, no_such_column").eq("status", "contingent").in("status", ["active_listing", "pending"]).eq("lifecycle_stage", "signed_agreement")\n// db.from("listings").eq("status", "in_a_comment")\n'))
  check("K7 POSITIVE CONTROL: the same reader flags the four spellings this file once used (contingent, active_listing, signed_agreement) and an absent column, passes \"pending\", and ignores a comment", specimen.badLiterals.length === 3 && ["listings.status=contingent", "listings.status=active_listing", "listings.lifecycle_stage=signed_agreement"].every((l) => specimen.badLiterals.includes(l)) && specimen.badColumns.length === 1 && specimen.badColumns[0] === "listings.no_such_column" && specimen.judgedLiterals.includes("listings.status=pending"), specimen)

  // ═══ K8 ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("K8 — the ladder is the only pricing, and every surface that reads these KPIs prints the note")
  const moduleCode = stripComments(moduleSource)
  check("K8 the module prices a closing through the ladder: it calls dealCommissionFigure, recordedCommission and closedWithoutCommissionNote from lib/finance/commission-leak-policy.ts", /\bdealCommissionFigure\(/.test(moduleCode) && /\brecordedCommission\(/.test(moduleCode) && /\bclosedWithoutCommissionNote\(/.test(moduleCode) && /from\s+"@\/lib\/finance\/commission-leak-policy"/.test(moduleCode))
  check("K8 …and nowhere multiplies a price by a rate itself (comment- and string-blanked)", moduleSource.length > 0 && !sees(PRICE_TIMES_RATE, moduleSource))
  check("K8 POSITIVE CONTROL: that finder sees the line this replaced (`listing.list_price * Number(listing.commission_rate)`) and the older `* (listing.commission_rate || 0.03)`, and not a tombstone quoting them", sees(PRICE_TIMES_RATE, "return sum + (listing.commission_rate == null ? 0 : listing.list_price * Number(listing.commission_rate))") && sees(PRICE_TIMES_RATE, "return sum + listing.list_price * (listing.commission_rate || 0.03)") && !sees(PRICE_TIMES_RATE, "// TOMBSTONE: list_price * Number(commission_rate)\nconst x = 1"))
  check("K8 the tenant is the SESSION's: both readers pass the brokerage argument to requireCallerTenant before any read", (moduleCode.match(/\bsessionTenant\(claimedBrokerageId\)/g) ?? []).length === 2 && /\brequireCallerTenant\(claimedBrokerageId\)/.test(moduleCode))
  const surfaceFiles: string[] = []
  const walk = (d: string) => {
    for (const n of readdirSync(join(ROOT, d))) {
      if (n === "node_modules" || n.startsWith(".")) continue
      const rel = `${d}/${n}`
      if (statSync(join(ROOT, rel)).isDirectory()) walk(rel)
      else if (/\.(ts|tsx|js|jsx|mjs)$/.test(n) && !n.endsWith(".d.ts")) surfaceFiles.push(rel)
    }
  }
  for (const r of SURFACE_ROOTS) if (existsSync(join(ROOT, r))) walk(r)
  // Raw text first (cheap), then the blanked source: a name only in a comment or a string is not a reader.
  const readers = surfaceFiles.filter((f) => { if (f === MODULE || f === BARREL) return false; const text = raw(f); return READS_KPIS.test(text) && READS_KPIS.test(blankStrings(text)) })
  const silent = readers.filter((f) => surfaceWithoutNote(raw(f)))
  console.log(`  · ${surfaceFiles.length} product files scanned under ${SURFACE_ROOTS.join(", ")}; files that read these KPIs (other than the module and its barrel): ${readers.length}${readers.length ? ` — ${readers.join(", ")}` : ""}`)
  check(`K8 every file that reads getBrokerKPIs / getAgentPerformance also reads gciNote (the words beside the total) — ${readers.length} reader${readers.length === 1 ? "" : "s"} today, 0 without the note`, surfaceFiles.length > 1000 && silent.length === 0, silent)
  check("K8 …the scan can see the module and its barrel themselves (so 0 readers is the tree's answer, not a blind walk)", surfaceFiles.includes(MODULE) && surfaceFiles.includes(BARREL) && READS_KPIS.test(blankStrings(raw(MODULE))) && READS_KPIS.test(blankStrings(raw(BARREL))))
  check("K8 POSITIVE CONTROL: a surface that prints the total without the note is flagged; one that reads gciNote passes; a name in a comment or a string is not a reader",
    surfaceWithoutNote('import { getBrokerKPIs } from "@/lib/data"\nexport async function Tile() { const k = await getBrokerKPIs(id); return k.gci }\n')
    && !surfaceWithoutNote('import { getBrokerKPIs } from "@/lib/data"\nexport async function Tile() { const k = await getBrokerKPIs(id); return [k.gci, k.gciNote] }\n')
    && surfaceWithoutNote('const rows = await getAgentPerformance(id)\n// gciNote is mentioned only here\nexport const total = rows[0].gci\n')
    && !READS_KPIS.test(blankStrings('// getBrokerKPIs was here\nconst s = "getAgentPerformance"\n')))

  console.log("\n──────────────────────────────────────────────────")
  if (fails.length) { console.log("FAILURES:"); for (const f of fails) console.log(`  - ${f}`) }
  console.log(`${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_BROKER_KPIS_PASS" : "WAVE159_BROKER_KPIS_FAIL")
  console.log(`
BLIND SPOTS (stated, not hidden):
  · NO SURFACE READS THESE KPIs TODAY (${readers.length} readers; the count is printed above). getBrokerKPIs and getAgentPerformance are
    exported and re-exported by lib/data/index.ts, and nothing imports either. So "every surface prints the note" is held as a
    RULE on whoever wires one (K8), not proven on a rendered page. The brokerage dashboard's own GCI comes from the commission
    ledger (agent_commissions, via getBrokerageStats / getBrokerageDashboard), not from here. K8 sees a reader by NAME; a
    surface that reads the result through a wrapper with another name is not seen.
  · The in-memory database does not model RLS, row limits or the agents → users embed (agent names are not judged here). Who may
    SEE a brokerage's GCI or another agent's row is a role question; the module pins the TENANT and no role, and this guard
    judges the tenant only.
  · A "closing" is a listing whose status is sold and whose updated_at is in the window. Nothing in the product stamps the day a
    listing sold (sold_date is written by the MLS sync, not by the close), so a later edit of a sold listing brings it back
    into the window. The window reads the clock; fixtures sit 1 day and 400 days back and only dollars, counts and words are
    asserted.
  · The entered-rate rung is commission_rate × LIST price (the figure somebody entered). It is not the commission on the sale
    price; only a commission recorded on the closed deal is that. gciFromRecorded / gciFromEnteredRate say how many of each.
  · A recorded commission is found through transactions.listing_id. A closed deal that does not carry its listing's id is not
    seen: that closing is priced from the entered rate, or counted as having nothing. How many closed deals in the live
    database carry a listing id is not measured here.
  · commission_rate is read as a PERCENT (lane 159C's reading of the live column). A row holding a fraction (0.03) would read
    as 0.03 % — $150 on $500,000. This guard does not read the live column.
  · Only MONEY is null on a refused read. The counts (new contacts, signed listings, closings, active listings) stay 0 and the
    refusal is named in \`refused\`; a surface that prints a count without reading \`refused\` prints that 0.
  · fallThroughRate is still "listings pending now ÷ (sold + pending)". Both literals are live listings.status values (K7), but
    the figure does not measure deals that fell through; the rows that record that are transactions with status lost
    (lost_at, lost_category). Left as it is, reported to the owner.
  · Speed-to-lead is contacts.first_touched_at − created_at: the first touch by ANYONE (the speed-to-lead engine or the welcome
    sequence stamp it), on the agent's contacts created in the window. Reply time is the plain average of each analysed
    conversation's own average, not weighted by how many replies each holds.
`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
