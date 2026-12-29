#!/usr/bin/env tsx
/**
 * scripts/wave159-fx-guard.ts (npm run test:wave159-fx) — WAVE 159 · ROUND QZ · FIX LANE FX (preview fixtures only).
 *
 * WHAT IT PROVES. Six "data" captures rendered like the EMPTY tenant, so a reviewer could not score them. This guard starts
 * the preview fixture backend (scripts/preview/fixture-server.ts — the same PostgREST engine and live-schema refusals the
 * capture renders against), opens the REAL supabase-js client on it as the screen's own seat, and drives each screen's own
 * loader (or, for a client component, the read it makes) over the fixture rows:
 *
 *   S   · every column the fixtures write exists in the schema snapshot, and every vocabulary-bound value is one the live
 *         CHECK admits (postgrest.ts checkWriteColumns — the PGRST204 / 23514 finder). The fixture server STRIPS an unknown
 *         column silently (cleanFixtures), so without this a typo would pass and the screen would quietly lose the field.
 *   FX1 · Ads — lib/kernel/ads.ts loadAdsWorkspace as the broker owner: campaigns in draft, live and ended (and more), each
 *         with creatives, results rows, and every KPI tile measured.
 *   FX2 · Lender and title portals — the vendor seats resolve (lender-linkage / portal-auth), each is ASSIGNED to deals,
 *         the lender's applications hold approved, denied and pending, and one title order is at `issue`.
 *   FX3 · Communications (Jordan Reyes) — app/actions/communications.ts getCommunicationStats measures a reply-gap average
 *         from real inbound→outbound gaps in both directions, and the page's sequence-enrollment read finds Jordan's.
 *   FX4 · Intelligence (broker owner) — getActivePatterns, getPatternAccuracyStats (some scored, some pending) and this
 *         month's brokerage points board (getLeaderboard), the board folded from the points ledger by the populator's rule.
 *   FX5 · the brokerage licence number reads as a real Florida brokerage number, not a run of zeros.
 *   FX6 · the stored listing presentation pitches a listing that belongs to the agent who presents it.
 *   C   · the lane marks nobody consented.
 *
 * Every NEGATIVE is red at the round-QZ base (00e170099) and green on the branch; every POSITIVE CONTROL holds on both
 * (the EMPTY tenant run through the same finder proves "non-empty" is a measurement, not a constant).
 *
 * Red at base:  W159FX_ROOT=<base-qz4 tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fx-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fx-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FX_PASS | WAVE159_FX_FAIL · BLIND SPOTS
 *
 * SIMULATED (counted, never a product edit): no live database and no network beyond 127.0.0.1 — every SUPABASE env var is
 * pointed at the in-process fixture backend before anything loads. Stubbed with registerHooks: server-only, next/cache,
 * next/headers, next/navigation; @/lib/supabase/server|service|client (the real supabase-js client on the fixture backend,
 * as the seat under test / the service key); @/lib/identity and get-agent-context (the seat); every app/actions module the
 * three loaded actions do not need (a refusing stub carrying the real export names). auth.getUser() answers the seat (the
 * capture's cookie session does the same). Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159FX_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__FX = { client: null as any, svc: null as any, ctx: null as any }
const S = "globalThis.__FX"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/navigation": "export function redirect(u){ throw new Error('redirect ' + u) }; export function notFound(){ throw new Error('notFound') }; export const usePathname = () => '/'; export const useRouter = () => ({ push(){}, replace(){}, refresh(){} }); export const useSearchParams = () => new URLSearchParams()",
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.client }; export async function createServerClient(){ return ${S}.client }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.svc }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.client }`,
}
const IDENTITY = `export async function getAgentContext(){ return ${S}.ctx }`
/** The actions this guard drives — every other app/actions module is a refusing stub carrying its real export names. */
const REAL_ACTIONS = ["app/actions/communications.ts", "app/actions/pattern-actions.ts", "app/actions/gamification.ts"]
function namesStub(file: string | URL): string {
  const names = new Set<string>()
  const src = existsSync(file) ? readFileSync(file, "utf8") : ""
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !n.startsWith("type ")) names.add(n) }
  return [...names].filter((n) => n !== "default").map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
const alias = (spec: string): string => {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    if (spec === "@/lib/identity" || spec === "@/lib/identity/get-agent-context") return { url: dataUrl(IDENTITY), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path === realUrl("lib/identity/get-agent-context.ts") || path === realUrl("lib/identity/index.ts")) return { url: dataUrl(IDENTITY), shortCircuit: true }
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && !REAL_ACTIONS.some((f) => path === realUrl(f))) return { url: dataUrl(namesStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
const threw = (v: any): string | null => (v && typeof v === "object" && "__threw" in v ? String(v.__threw) : null)

/** The QueryError code a finder raised, or null when it passed. */
const codeOf = (f: () => void): string | null => { try { f(); return null } catch (e) { return String((e as any)?.code ?? (e as Error)?.message ?? e) } }

async function main() {
  console.log(`wave159-fx-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const FX = await load("scripts/preview/fixtures.ts")
  const FS = await load("scripts/preview/fixture-server.ts")
  const SESS = await load("scripts/preview/session.ts")
  const PG = await load("scripts/preview/postgrest.ts")
  const SNAP = await load("scripts/schema-snapshot.ts")
  const VOC = await load("scripts/check-vocabularies.ts")
  if (!fn(FX, "buildFixtures") || !fn(FS, "createFixtureServer") || !SESS.STUB_SERVICE_KEY || !fn(PG, "checkWriteColumns")) {
    check("the preview harness loads (fixtures, fixture server, session, postgrest)", false, FX.__err ?? FS.__err ?? SESS.__err ?? PG.__err)
    return finish()
  }
  const db = FX.buildFixtures() as Record<string, any[]>
  const P = FX.PERSONAS as Record<string, any>
  const TENANT: string = FX.TENANT, EMPTY: string = FX.EMPTY_TENANT, NOW: number = FX.NOW
  const SNAPSHOT: Record<string, string[]> = SNAP.SCHEMA_SNAPSHOT ?? {}
  const CHECKS: Record<string, Record<string, string[]>> = VOC.CHECK_VOCABULARIES ?? {}
  const admits = (t: string, c: string, v: unknown) => (CHECKS[t]?.[c] ?? []).includes(String(v))

  // ═══ S · the columns and values the fixtures write ═══════════════════════════════════════════════════════════════════
  section("S · every fixture column exists in the schema snapshot, every vocabulary-bound value is one the live CHECK admits")
  {
    const extra: Set<string> = FX.EXTRA_TABLES ?? new Set()
    const problems: string[] = []
    let rows = 0, columns = 0
    for (const [table, list] of Object.entries(db)) {
      if (!SNAPSHOT[table] && !extra.has(table)) { problems.push(`${table}: table absent from the snapshot`); continue }
      rows += list.length
      columns += new Set(list.flatMap((r) => Object.keys(r))).size
      const c = codeOf(() => PG.checkWriteColumns(table, list))
      if (c) problems.push(`${table}: ${c}`)
    }
    check(`S1 every one of ${Object.keys(db).length} fixture tables (${rows} rows, ${columns} table-columns) names only snapshot columns and admitted CHECK values`, problems.length === 0 && rows > 0, problems)
    check("S1 POSITIVE CONTROL — the finder refuses an invented column (PGRST204), the way live refuses the whole INSERT",
      codeOf(() => PG.checkWriteColumns("ad_campaigns", [{ id: "x", campaign_name: "x", invented_fx_column: 1 }])) === "PGRST204")
    check("S1 POSITIVE CONTROL — the finder refuses a value the CHECK does not admit (ad_campaigns.status \"active\" → 23514; the CHECK says \"live\")",
      codeOf(() => PG.checkWriteColumns("ad_campaigns", [{ id: "x", status: "active" }])) === "23514" && codeOf(() => PG.checkWriteColumns("ad_campaigns", [{ id: "x", status: "live" }])) === null)
  }

  // ── the fixture backend, and the real supabase-js client on it ──────────────────────────────────────────────────────
  const { createClient } = await import("@supabase/supabase-js")
  const { server } = FS.createFixtureServer({ port: 0 })
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()))
  const url = `http://127.0.0.1:${(server.address() as any).port}`
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"]) process.env[k] = url
  for (const k of ["SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_SERVICE_KEY"]) process.env[k] = SESS.STUB_SERVICE_KEY
  for (const k of ["NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_ANON_KEY"]) process.env[k] = SESS.STUB_ANON_KEY ?? SESS.STUB_SERVICE_KEY
  const opts = { auth: { persistSession: false, autoRefreshToken: false } }
  const svc = createClient(url, SESS.STUB_SERVICE_KEY, opts)
  const asSeat = (key: string) => {
    const p = P[key]
    const s = SESS.mintSession({ id: p.userId, email: p.email })
    const c: any = createClient(url, SESS.STUB_ANON_KEY ?? SESS.STUB_SERVICE_KEY, { ...opts, global: { headers: { Authorization: `Bearer ${s.access_token}` } } })
    c.auth.getUser = async () => ({ data: { user: { id: p.userId, email: p.email } }, error: null })
    return c
  }
  const seat = (key: string) => {
    const p = P[key]
    G.__FX.client = asSeat(key)
    G.__FX.svc = svc
    G.__FX.ctx = { isAuthenticated: true, userId: p.userId, brokerageId: p.brokerageId, agentId: p.agentId, locationId: p.locationId, teamId: p.teamId, userType: p.userType, role: p.userType, email: p.email }
    return G.__FX.client
  }

  try {
    // ═══ FX1 · Ads ═══════════════════════════════════════════════════════════════════════════════════════════════════
    section("FX1 · /dashboard/campaigns/ads — loadAdsWorkspace (lib/kernel/ads.ts) as the broker owner")
    {
      const ADS = await load("lib/kernel/ads.ts")
      const loadWs = fn(ADS, "loadAdsWorkspace"), kpis = fn(ADS, "presentAdsKpis")
      if (loadWs && kpis) {
        // PIN MOVED (wave 159 round QZ, lane YE): loadAdsWorkspace takes the caller's clock (`now`, required — OI-P10-7 leaves a
        // campaign whose newest reading is older than 48 hours out of the current totals). Here the caller is the preview clock.
        const run = async (key: string) => { const p = P[key]; seat(key); return quiet(() => loadWs({ ctx: { brokerageId: p.brokerageId, agentId: p.userId, userId: p.userId }, now: new Date(NOW) })) }
        const r: any = await run("owner")
        const ws = r?.workspace
        const campaigns: any[] = ws?.campaigns ?? [], perf: any[] = ws?.performance ?? []
        const states = [...new Set(campaigns.map((c) => c.status))]
        check("FX1 the workspace read succeeds over the fixture backend (entitlement and every read answered)", !threw(r) && r?.success === true, threw(r) ?? r?.error)
        check("FX1 NEGATIVE (red at base) — Larkhaven's campaigns cover draft, live and ended, each a status the live CHECK admits",
          ["draft", "live", "ended"].every((s) => states.includes(s)) && states.every((s) => admits("ad_campaigns", "status", s)), states)
        const runs = campaigns.filter((c) => c.status !== "draft")
        const resultsOf = (id: string) => perf.filter((p) => p.ad_campaign_id === id)
        check("FX1 NEGATIVE (red at base) — every campaign that ran has results rows and an approved creative; the draft has its draft creative",
          runs.length >= 2 && runs.every((c) => resultsOf(c.id).length > 0 && (c.ad_creative_variations ?? []).some((v: any) => v.approval_status === "approved"))
            && campaigns.filter((c) => c.status === "draft").every((c) => (c.ad_creative_variations ?? []).length > 0),
          runs.map((c) => [c.campaign_name, resultsOf(c.id).length, (c.ad_creative_variations ?? []).map((v: any) => v.approval_status)]))
        check("FX1 NEGATIVE (red at base) — each campaign carries what its card prints: name, platform, objective and a budget",
          campaigns.length >= 3 && campaigns.every((c) => c.campaign_name && c.platform && c.objective && (c.daily_budget ?? c.lifetime_budget) > 0 && admits("ad_campaigns", "platform", c.platform)), campaigns.map((c) => [c.campaign_name, c.platform, c.objective, c.daily_budget, c.lifetime_budget]))
        const tiles = kpis(ws?.performanceSummary ?? null, perf.length)?.tiles ?? []
        check("FX1 NEGATIVE (red at base) — every KPI tile is MEASURED (spend, impressions, clicks, CTR, leads, cost per lead)",
          tiles.length === 6 && tiles.every((t: any) => t.measured === true), tiles.map((t: any) => `${t.label}: ${t.value}`))
        const sane = perf.every((p) => p.impressions > 0 && p.clicks <= p.impressions && Math.abs(p.ctr - (p.clicks / p.impressions) * 100) < 0.01 && (p.leads > 0 ? Math.abs(p.cost_per_lead - p.spend / p.leads) < 0.01 : p.cost_per_lead === null))
        check("FX1 the results rows agree with themselves (ctr = clicks ÷ impressions; cost per lead = spend ÷ leads, null with no lead)", perf.length > 0 && sane)
        const empty: any = await run("emptyOwner")
        check("FX1 POSITIVE CONTROL — the same read for the EMPTY tenant succeeds with no campaign and every tile unmeasured (the finder sees an empty workspace)",
          empty?.success === true && (empty.workspace?.campaigns ?? []).length === 0 && (kpis(empty.workspace?.performanceSummary ?? null, 0)?.tiles ?? []).every((t: any) => t.measured === false), threw(empty) ?? empty?.error)
      } else check("FX1 lib/kernel/ads.ts loads", false, ADS.__err)
    }

    // ═══ FX2 · Lender and title portals ══════════════════════════════════════════════════════════════════════════════
    section("FX2 · /lender/dashboard and /title/dashboard — the vendor seats on Larkhaven deals")
    {
      const LL = await load("lib/kernel/lender-linkage.ts")
      const PA = await load("lib/kernel/portal-auth.ts")
      const forUser = fn(LL, "lenderVendorForUser"), assigned = fn(LL, "vendorAssignedTransactionIds"), titleIds = fn(LL, "titleVendorTransactionIds"), titleGate = fn(PA, "resolveTitleVendorActor")
      if (forUser && assigned && titleIds && titleGate) {
        // the lender dashboard, as app/lender/dashboard/page.tsx reads it
        const lc = seat("lender")
        const lseat: any = await quiet(() => forUser(lc, P.lender.userId))
        check("FX2 the lender seat resolves to its lending company (a vendor CATEGORY on a vendor seat — CLAUDE.md §4)", lseat?.vendorId === P.lender.vendorId && lseat?.brokerageId === TENANT, lseat)
        const lids: any = lseat?.vendorId ? await quiet(() => assigned(lc, lseat.vendorId, lseat.brokerageId)) : null
        const ltx = lids?.ok && lids.ids.length ? await lc.from("transactions").select("id, property_address, status, client_name, close_date, transaction_type:deal_type").in("id", lids.ids) : { data: [], error: null }
        check("FX2 NEGATIVE (red at base) — the lender is assigned to Larkhaven deals, and the dashboard's deal read returns them",
          lids?.ok === true && lids.ids.length >= 2 && !ltx.error && (ltx.data ?? []).length === lids.ids.length && (ltx.data ?? []).every((t: any) => t.property_address), { ids: lids?.ids?.length, err: lids?.error ?? ltx.error?.message })
        // the pipeline panel's read (app/lender/components/os/lender-pipeline-panel.tsx), as the lender's own session
        const panelSrc = code("app/lender/components/os/lender-pipeline-panel.tsx")
        check("FX2 the pipeline panel still reads lender_applications by lender_id (the read replayed below is the panel's)", /\.from\("lender_applications"\)/.test(panelSrc) && /\.eq\("lender_id", lenderId\)/.test(panelSrc))
        const apps = lseat?.vendorId ? await lc.from("lender_applications").select("id, status, loan_amount, created_at, approved_at, application_url, contact:contact_id(first_name, last_name), transaction:transaction_id(id, deal_name, property_address)").eq("lender_id", lseat.vendorId).order("created_at", { ascending: false }) : { data: [], error: null }
        const st = (apps.data ?? []).map((a: any) => a.status)
        check("FX2 NEGATIVE (red at base) — the lender's applications hold one approved, one denied and one pending, each named by its borrower",
          !apps.error && ["approved", "denied", "pending"].every((s) => st.includes(s)) && st.every((s: string) => admits("lender_applications", "status", s)) && (apps.data ?? []).every((a: any) => a.contact?.first_name && a.loan_amount > 0), { st, err: apps.error?.message })
        check("FX2 the applications on a deal name that deal, and the approved one carries its approval time",
          (apps.data ?? []).filter((a: any) => a.status !== "denied").every((a: any) => a.transaction?.property_address) && (apps.data ?? []).filter((a: any) => a.status === "approved").every((a: any) => !!a.approved_at))
        // the title dashboard, as app/title/dashboard/page.tsx reads it
        const tc = seat("titleAgent")
        const gate: any = await quiet(() => titleGate(tc, null))
        check("FX2 the title seat passes the one title gate (portal-auth resolveTitleVendorActor)", gate?.ok === true && gate.actor?.vendorId === P.titleAgent.vendorId, gate?.reason ?? threw(gate))
        const tids: any = gate?.ok ? await quiet(() => titleIds(tc, gate.actor.vendorId, gate.actor.brokerageId)) : null
        const tOrders = tids?.ok && tids.ids.length ? await tc.from("title_orders").select("transaction_id, status").eq("vendor_id", gate.actor.vendorId).eq("brokerage_id", gate.actor.brokerageId).in("transaction_id", tids.ids) : { data: [], error: null }
        const ost = (tOrders.data ?? []).map((o: any) => o.status)
        check("FX2 NEGATIVE (red at base) — the title company is assigned to Larkhaven deals, has an order on each, and one order is at `issue`",
          tids?.ok === true && tids.ids.length >= 3 && !tOrders.error && ost.includes("issue") && ost.every((s: string) => admits("title_orders", "status", s)) && new Set((tOrders.data ?? []).map((o: any) => o.transaction_id)).size === tids.ids.length, { ids: tids?.ids?.length, ost, err: tids?.error ?? tOrders.error?.message })
        const issueSrc = code("app/title/components/os/title-operations-panel.tsx")
        check("FX2 `issue` is one of the statuses the title dashboard flags (TITLE_ORDER_ISSUE_STATUSES)", /TITLE_ORDER_ISSUE_STATUSES[^=]*=\s*\[[^\]]*"issue"/.test(issueSrc))
        // POSITIVE CONTROL: the photographer seat — a vendor, but neither a lender nor a title company — resolves to neither
        const vc = seat("vendor")
        const notLender: any = await quiet(() => forUser(vc, P.vendor.userId))
        const notTitle: any = await quiet(() => titleGate(vc, null))
        check("FX2 POSITIVE CONTROL — the photographer seat is no lender and fails the title gate in words (the reads can say no)", notLender === null && notTitle?.ok === false && notTitle?.reason === "not_title_vendor", { notLender, notTitle: notTitle?.reason })
      } else check("FX2 lib/kernel/lender-linkage.ts and lib/kernel/portal-auth.ts load", false, LL.__err ?? PA.__err)
    }

    // ═══ FX3 · Communications ════════════════════════════════════════════════════════════════════════════════════════
    section("FX3 · /dashboard/communications as Jordan Reyes — the 30-day ledger, the reply-gap average, the sequence panel")
    {
      const COMM = await load("app/actions/communications.ts")
      const CI = await load("lib/intelligence/conversation-insights.ts")
      const stats = fn(COMM, "getCommunicationStats"), avg = fn(CI, "averageReplyMinutes")
      if (stats && avg) {
        const jordan = P.agent
        seat("agent")
        // the page asks for the last 30 days of real time; the fixture's clock is NOW (the capture day)
        const since = new Date(NOW - 30 * 86_400_000).toISOString()
        const r: any = await quiet(() => stats({ startDate: since, agentId: jordan.agentId }))
        const s = r?.stats
        check("FX3 getCommunicationStats reads the messages ledger for Jordan without a refusal", r?.success === true, threw(r) ?? r?.error)
        const mine = (db.messages ?? []).filter((m) => m.agent_id === jordan.agentId && m.brokerage_id === TENANT && m.created_at >= since)
        const dirs = new Set(mine.map((m) => m.direction))
        check("FX3 NEGATIVE (red at base) — Jordan has messages in BOTH directions, by text and by email, inside the 30-day window",
          dirs.has("inbound") && dirs.has("outbound") && (s?.sms ?? 0) > 0 && (s?.email ?? 0) > 0 && s?.total === mine.length, { dirs: [...dirs], total: s?.total, sms: s?.sms, email: s?.email })
        const expected = avg(mine)
        check("FX3 NEGATIVE (red at base) — the reply-gap average is MEASURED from real gaps (several replies, a non-null minute count) and is the one rule's answer over the same rows",
          (s?.repliesMeasured ?? 0) >= 3 && typeof s?.avgResponseMinutes === "number" && s.avgResponseMinutes > 0 && s.avgResponseMinutes === expected.avgMinutes && s.repliesMeasured === expected.replies,
          { got: [s?.avgResponseMinutes, s?.repliesMeasured], rule: expected })
        check("FX3 POSITIVE CONTROL — the same rule over outbound-only rows measures nothing (null, never 0), so a null above would be caught",
          avg([{ conversation_id: "x", direction: "outbound", created_at: "2026-12-01T10:00:00Z" }, { conversation_id: "x", direction: "outbound", created_at: "2026-12-01T11:00:00Z" }]).avgMinutes === null)
        const latest = Math.max(...mine.map((m) => Date.parse(m.created_at)), 0), earliest = Math.min(...mine.map((m) => Date.parse(m.created_at)), Infinity)
        check("FX3 every message sits on or before the capture day and within 16 days of it (a capture up to two weeks later still has them in its window)",
          mine.length > 0 && latest <= NOW && (NOW - earliest) / 86_400_000 <= 16, { days: Math.round((NOW - earliest) / 86_400_000) })
        // the sequence panel's read, exactly as app/dashboard/communications/page.tsx makes it for an agent (service client)
        const pageSrc = code("app/dashboard/communications/page.tsx")
        check("FX3 the page still reads active enrollments of the agent's own contacts (contacts!inner on contacts.agent_id)", /\.from\("sequence_enrollments"\)/.test(pageSrc) && /q\.eq\("contacts\.agent_id", agentId\)/.test(pageSrc))
        const enr = await svc.from("sequence_enrollments").select("id, status, current_step, enrolled_at, sequence_id, contact_id, contacts!inner(first_name, last_name, agent_id), campaign_sequences(name, id, campaign_sequence_steps(count))")
          .eq("brokerage_id", TENANT).eq("status", "active").eq("contacts.agent_id", jordan.agentId).order("enrolled_at", { ascending: false }).limit(20)
        check("FX3 NEGATIVE (red at base) — the sequence panel lists Jordan's own contacts in active sequences, each with its sequence's name and step count",
          !enr.error && (enr.data ?? []).length >= 2 && (enr.data ?? []).every((e: any) => e.contacts?.agent_id === jordan.agentId && e.campaign_sequences?.name && (e.campaign_sequences?.campaign_sequence_steps?.[0]?.count ?? 0) >= (e.current_step ?? 1)),
          enr.error?.message ?? (enr.data ?? []).map((e: any) => [e.campaign_sequences?.name, e.current_step, e.campaign_sequences?.campaign_sequence_steps]))
        const other = await svc.from("sequence_enrollments").select("id, contacts!inner(agent_id)").eq("brokerage_id", TENANT).eq("status", "active").eq("contacts.agent_id", P.agentCedar.agentId)
        check("FX3 POSITIVE CONTROL — the same read for an agent with no enrolled contact returns none (the inner filter really narrows)", !other.error && (other.data ?? []).length === 0, other.error?.message ?? (other.data ?? []).length)
      } else check("FX3 app/actions/communications.ts and conversation-insights load", false, COMM.__err ?? CI.__err)
    }

    // ═══ FX4 · Intelligence ═════════════════════════════════════════════════════════════════════════════════════════
    section("FX4 · /dashboard/intelligence as the broker owner — patterns, predictions, this month's points")
    {
      const PAT = await load("app/actions/pattern-actions.ts")
      const GAM = await load("app/actions/gamification.ts")
      const LB = await load("lib/recruiting/leaderboard.ts")
      const VOCAB = await load("lib/gamification/leaderboard-vocabulary.ts")
      const AP = await load("lib/gamification/award-points.ts")
      const active = fn(PAT, "getActivePatterns"), accuracy = fn(PAT, "getPatternAccuracyStats"), board = fn(GAM, "getLeaderboard"), rankPoints = fn(LB, "rankPoints")
      if (active && accuracy && board && rankPoints) {
        seat("owner")
        const pats: any = await quiet(() => active("all"))
        check("FX4 NEGATIVE (red at base) — getActivePatterns finds Larkhaven's active detections, each with its pattern's name and recommended action",
          Array.isArray(pats) && pats.length >= 2 && pats.every((p: any) => p.pattern_name && p.recommended_action && admits("pattern_detections", "status", p.status)), threw(pats) ?? (Array.isArray(pats) ? pats.map((p: any) => p.pattern_name) : pats))
        const acc: any = await quiet(() => accuracy())
        check("FX4 NEGATIVE (red at base) — predictions are on record: some scored (correct and incorrect) and some still pending",
          (acc?.correct ?? 0) >= 1 && (acc?.incorrect ?? 0) >= 1 && (acc?.pending ?? 0) >= 1 && acc.accuracy_rate > 0 && acc.accuracy_rate < 100, acc)
        const evidence = await G.__FX.client.from("pattern_detections").select("id", { count: "exact", head: true }).eq("brokerage_id", TENANT)
        check("FX4 the page's \"a pattern check ran\" evidence read counts detections (so Exception Patterns is a result, not \"Not checked yet\")", !evidence.error && (evidence.count ?? 0) >= 1, evidence.error?.message ?? evidence.count)
        const monthLabel = fn(VOCAB, "defaultPeriodLabel")?.(new Date(NOW)) ?? new Date(NOW).toISOString().slice(0, 7)
        const pageAsks = fn(VOCAB, "defaultPeriodLabel")?.(new Date())
        const lb: any = await quiet(() => board({ scope: "brokerage", metricType: "points", periodLabel: monthLabel, limit: 10 }))
        check("FX4 NEGATIVE (red at base) — this month's brokerage points board has standings (getLeaderboard, the page's call)",
          lb?.ok === true && (lb.rankings ?? []).length >= 3 && lb.periodLabel === monthLabel, threw(lb) ?? lb?.error ?? { asked: monthLabel, got: lb?.periodLabel, rows: (lb?.rankings ?? []).length })
        // a NOTE, never a check: an assertion on the wall clock would turn red on the 1st of a month with no change to judge
        console.log(`  · NOTE the page asks for ${pageAsks}; the fixture's boards are stamped ${monthLabel}${pageAsks === monthLabel ? " (they agree today)" : " — a capture taken today renders an EMPTY month board"}`)
        const ledger = (db.agent_points_log ?? []).filter((l) => l.brokerage_id === TENANT)
        const monthStart = new Date(Date.UTC(new Date(NOW).getUTCFullYear(), new Date(NOW).getUTCMonth(), 1))
        const folded = rankPoints(ledger, monthStart).map((r: any) => `${r.agent_id}#${r.rank_position}=${r.metric_value}`)
        const stored = (db.leaderboard_rankings ?? []).filter((r) => r.brokerage_id === TENANT && r.scope === "brokerage" && r.metric_type === "points" && r.period_label === monthLabel).sort((a, b) => a.rank_position - b.rank_position).map((r) => `${r.agent_id}#${r.rank_position}=${r.metric_value}`)
        check("FX4 NEGATIVE (red at base) — the stored board IS the populator's fold of the points ledger (lib/recruiting/leaderboard.ts rankPoints), not typed-in numbers",
          folded.length >= 3 && JSON.stringify(folded) === JSON.stringify(stored), { folded: folded.length, stored: stored.length })
        const POINTS: Record<string, number> = AP.POINT_VALUES ?? {}
        check("FX4 every ledger row pays a reason POINT_VALUES names, at the amount it names", ledger.length > 0 && ledger.every((l) => POINTS[l.reason] === l.points), ledger.filter((l) => POINTS[l.reason] !== l.points).slice(0, 3))
        const agents = (db.agents ?? []).filter((a) => a.brokerage_id === TENANT)
        check("FX4 NEGATIVE (red at base) — agents.gamification_points is the ledger's sum for every agent (award-points keeps the two equal), and the team rail has points to rank",
          agents.length > 0 && agents.every((a) => a.gamification_points === ledger.filter((l) => l.agent_id === a.id).reduce((s, l) => s + l.points, 0)) && agents.some((a) => a.gamification_points > 0), agents.map((a) => [a.id.slice(-2), a.gamification_points]))
        seat("emptyOwner")
        const lbEmpty: any = await quiet(() => board({ scope: "brokerage", metricType: "points", periodLabel: monthLabel, limit: 10 }))
        const patsEmpty: any = await quiet(() => active("all"))
        check("FX4 POSITIVE CONTROL — the EMPTY tenant's owner gets no standing and no pattern through the same calls", lbEmpty?.ok === true && (lbEmpty.rankings ?? []).length === 0 && Array.isArray(patsEmpty) && patsEmpty.length === 0, { lb: (lbEmpty?.rankings ?? []).length, pats: patsEmpty?.length ?? threw(patsEmpty) })
      } else check("FX4 pattern-actions, gamification and the leaderboard populator load", false, PAT.__err ?? GAM.__err ?? LB.__err)
    }
  } finally {
    await new Promise<void>((r) => server.close(() => r()))
  }

  // ═══ FX5 · the brokerage licence ═════════════════════════════════════════════════════════════════════════════════════
  section("FX5 · the brokerage profile's licence number")
  {
    const placeholder = (v: unknown) => { const s = String(v ?? ""); const digits = s.replace(/\D/g, ""); return !/^(CQ|BK)\d{7}$/.test(s) || /^(\d)\1+$/.test(digits) }
    const b = (db.brokerages ?? []).find((r) => r.id === TENANT)
    check("FX5 NEGATIVE (red at base) — Larkhaven's licence reads as a Florida brokerage licence (CQ or BK and seven digits, not one repeated digit)", !!b && !placeholder(b.license_number) && b.license_state === "FL", b?.license_number)
    check("FX5 POSITIVE CONTROL — the finder flags the old \"BK-0000000\" and a run of one digit", placeholder("BK-0000000") && placeholder("BK0000000") && !placeholder("CQ1059159"))
  }

  // ═══ FX6 · the listing presentation ══════════════════════════════════════════════════════════════════════════════════
  section("FX6 · the stored listing presentation pitches the presenting agent's own listing")
  {
    const agentsById = new Map((db.agents ?? []).map((a) => [a.id, a]))
    const listingFor = (address: string) => (db.listings ?? []).find((l) => address.startsWith(`${l.address}, ${l.city}`))
    const notOwn = (pres: any, listing: any) => !listing || agentsById.get(listing.agent_id)?.user_id !== pres.agent_user_id || (pres.agent_id != null && pres.agent_id !== listing.agent_id)
    const pres = (db.listing_presentations ?? []).filter((p) => p.brokerage_id === TENANT)
    const bad = pres.filter((p) => notOwn(p, listingFor(String(p.property_address))))
    check("FX6 NEGATIVE (red at base) — every presentation's property is a listing whose agent is the presenter (agents.user_id = agent_user_id)", pres.length > 0 && bad.length === 0, bad.map((p) => p.property_address))
    const l0 = (db.listings ?? [])[0]
    const seller = (db.contacts ?? []).find((c) => c.id === l0?.seller_contact_id)
    check("FX6 the seller's listing is listed by the seller's own agent (contacts.agent_id = listings.agent_id)", !!seller && seller.agent_id === l0.agent_id, { seller: seller?.agent_id, listing: l0?.agent_id })
    check("FX6 NEGATIVE (red at base) — the listing appointment came before the listing went live (built_at ≤ listing_date)", pres.length > 0 && pres.every((p) => { const l = listingFor(String(p.property_address)); return !!l && String(p.built_at).slice(0, 10) <= String(l.listing_date) }), pres.map((p) => [p.built_at, listingFor(String(p.property_address))?.listing_date]))
    const priya = P.teamLead
    check("FX6 POSITIVE CONTROL — the finder flags the base pairing (Jordan presenting a listing whose agent is Priya)", notOwn({ agent_user_id: P.agent.userId }, { agent_id: priya.agentId }) && !notOwn({ agent_user_id: P.agent.userId }, { agent_id: P.agent.agentId }))
  }

  // ═══ C · consent ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the fixture marks nobody consented in the rows this lane adds, or on any contact")
  {
    const LANE_TABLES = ["ad_campaigns", "ad_creative_variations", "ad_performance", "vendor_assignments", "lender_applications", "title_orders", "conversations", "messages", "campaign_sequences", "campaign_sequence_steps", "sequence_enrollments", "behavioral_patterns", "pattern_detections", "pattern_predictions", "agent_points_log", "leaderboard_rankings"]
    const CONSENT = /consent|opt_?in|opted_?in/i
    const marks = (rows: any[]) => rows.flatMap((r) => Object.entries(r).filter(([k, v]) => CONSENT.test(k) && v !== null && v !== false && v !== undefined).map(([k]) => k))
    const found = [...LANE_TABLES.flatMap((t) => marks(db[t] ?? []).map((k) => `${t}.${k}`)), ...marks(db.contacts ?? []).map((k) => `contacts.${k}`)]
    check("C1 no row in the lane's tables, and no contact, carries a consent mark", found.length === 0, [...new Set(found)])
    check("C1 POSITIVE CONTROL — the finder sees a consent mark when one is there", marks([{ tcpa_consent: true }, { sms_opt_in: "yes" }]).length === 2 && marks([{ tcpa_consent: false, consent_basis: null }]).length === 0)
  }

  return finish()
}

function finish() {
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FX_PASS" : "WAVE159_FX_FAIL")
  console.log(`BLIND SPOTS: no browser and no next dev — the pages' own server components are not rendered (each screen is judged by
  the loader it calls, or, for the lender pipeline and the communications sequence panel, by the read it makes, replayed with the
  same select over the same backend); the fixture backend emulates TENANT row security only (finer policies are not emulated);
  the capture's clock is real time while the fixture's is NOW (2026-12-14), so a capture more than about two weeks later loses
  messages from the 30-day window and, in a later month, the month's points board (FX3 and FX4 report both); the "this week"
  points board is not seeded (the page reads the month).`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_FX_FAIL"); process.exit(1) })
