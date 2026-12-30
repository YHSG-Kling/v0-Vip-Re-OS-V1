#!/usr/bin/env tsx
/**
 * scripts/wave159-xg-guard.ts (npm run test:wave159-xg) — WAVE 159 · ROUND QZ · FIX LANE XG.
 *
 * THE DEFECT. Every ad_performance row is a SNAPSHOT: the ad platform's own total over the trailing 30 days as of the sync that
 * wrote it (lib/ads/ad-performance-ingest.ts asks from 30 days back; Meta `date_preset=last_30d`, Google `DURING LAST_30_DAYS`,
 * ChatGPT / StackAdapt / Vibe / GroundTruth fold their report rows into one total). The cron inserts a NEW row every 6 hours and
 * the table has no report date and no unique key, so one campaign holds up to 120 snapshots of the same 30 days a month. Eleven
 * readers added a campaign's rows together and read live spend up to ~120× too high.
 *
 * THE RULE HELD HERE. A campaign's figure is its NEWEST reading; readings of different campaigns may be added, one campaign's
 * never are. ONE reducer does it — lib/kernel/ads.ts newestAdReadingPerCampaign / totalNewestAdReadings — and every reader of
 * the table goes through it. Each reader is DRIVEN with two snapshot rows of one campaign and must report the newest row, not
 * the sum. The screen says what the figures are ("Last 30 days, as of …"), the workspace read is bounded and says when the bound
 * cut it, and the preview fixture writes snapshots the way the writer does.
 *
 *   K  the reducer: newest by captured_at, a total order at a tie, undated and unattributed rows, totals across campaigns
 *   W  loadAdsWorkspace: one reading per campaign, totals from them, the bound and its note, fail-closed fill-in read
 *   R  every other reader, driven: ROI campaign + channel, Ads Manager deliberation, the lead-quality referral, the budget
 *      rebalance loop, the bundle roll-up, the video-ad learner, the Ads Manager proposer and overrun detector, the broker
 *      objective comparison, the brokerage twin, the ROI ledger
 *   S  the screen words and the rendered card / table; the window constant against the ingest's own literal
 *   F  the preview fixture writes snapshot rows (cumulative within the window; no creative id the writer never sets)
 *   A  census: every file that READS ad_performance goes through the reducer (stripped source; positive control)
 *   AS the writer side: an asset's performance keeps each campaign's newest reading (integrator)
 *   ST STALE READINGS (lane YE, OI-P10-7 — the integrator's ruling under the owner's delegation): a campaign whose newest reading
 *      is older than 48 hours (AD_READING_STALE_AFTER_MS, eight missed 6-hour syncs) leaves every CURRENT total — the workspace
 *      headline figures, the Ads Manager's rebalance, proposer, overrun detector and budget arguments — and still shows with
 *      "Not updated since <date>: …" while the totals say how many campaigns they leave out. HISTORICAL windows (the monthly ROI
 *      recalculation, a closed period's roll-up, the twin, the ROI ledger) read their own window and do not move. Staleness is an
 *      option only a current reader passes, with `now` from the caller; the census classifies every reader as one or the other.
 *   P  registration: package.json runs this guard exactly once in the chain
 *
 * SIMULATED: an in-memory database (scripts/in-memory-supabase.ts) with the live column names; no live row read or written, no
 * provider call, no model, no network. Seams (keyed by the RESOLVED file): server-only, next/*, the two supabase clients, the
 * feature gates, the manager-signal bus (captured), the kernel notification bus, the write sentinel, cron auth and the cron run
 * door, the autonomy envelope (always refuses, so no money moves). Relative dates from NOW only.
 *
 * Red at base:  W159XG_ROOT=<export of 9ea5a9065> npx tsx scripts/wave159-xg-guard.ts
 *               (section ST: W159XG_ROOT=<export of 5cb32e82c>; every ST "NEGATIVE" is red there)
 * Run:          npx tsx scripts/wave159-xg-guard.ts
 * Labels:       "<ID> NEGATIVE" must be red at base; "POSITIVE" and "CONTROL" may hold at base too.
 * Last lines:   N passed, M failed · WAVE159_XG_PASS | WAVE159_XG_FAIL · BLIND SPOTS
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join, relative } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159XG_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Comments removed, strings kept — a tombstone is not a call site (CLAUDE.md §2). */
const code = (f: string) => stripComments(raw(f))
/** Comments AND string contents blanked — for code tokens only. */
const tokens = (s: string) => blankStrings(stripComments(s))
const visible = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim()

// ── env (fixture values; no secret leaves the process) ─────────────────────────────────────────────────────────────────
for (const k of Object.keys(process.env)) if (/API_KEY|_TOKEN|_SECRET|SUPABASE/.test(k)) delete process.env[k]
process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"

// ── seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
type Rule = (table: string, method: string, args: unknown[]) => boolean
const G = globalThis as any
G.__XG = { mem: null as MemClient | null, refuse: null as Rule | null, signals: [] as any[], React: null as any, net: 0 }
const X = G.__XG
;(globalThis as any).fetch = async () => { X.net++; throw new Error("network disabled in the XG proof") }
const REFUSAL = { data: null, error: { message: "permission denied (fixture)", code: "42501" } }
/** The in-memory client does not resolve PostgREST embeds: `alias:table(cols)` is read as the bare key (absent → undefined). */
const rewriteEmbeds = (c: string): string => {
  let s = c, prev = ""
  while (s !== prev) { prev = s; s = s.replace(/(?:(\w+):)?(\w+)(?:!\w+)?\s*\([^()]*\)/g, (_x: string, a: string | undefined, tbl: string) => a ?? tbl) }
  return s
}
/** The client every product module receives: the in-memory database plus a per-query REFUSAL rule (a resolved 42501, as
 *  supabase-js resolves one — CLAUDE.md §3). */
X.client = () => {
  const m: any = X.mem
  if (typeof m.rpc !== "function") m.rpc = async (f: string) => ({ data: null, error: { message: `rpc ${f} is not modelled (refused, not faked)`, code: "42883" } })
  m.auth ??= { getUser: async () => ({ data: { user: null }, error: { message: "no session" } }) }
  return new Proxy(m, {
    get(t: any, k: string | symbol, r: any) {
      if (k !== "from") return Reflect.get(t, k, r)
      return (table: string) => {
        const b: any = t.from(table)
        let refused = false
        const p: any = new Proxy(b, {
          get(bt: any, bk: string | symbol) {
            if (bk === "then") return refused ? (res: any, rej?: any) => Promise.resolve(REFUSAL).then(res, rej) : bt.then.bind(bt)
            if (bk === "maybeSingle" || bk === "single") return refused ? async () => REFUSAL : bt[bk].bind(bt)
            const v = bt[bk]
            if (typeof v !== "function") return v
            return (...args: unknown[]) => {
              const a = bk === "select" && typeof args[0] === "string" ? [rewriteEmbeds(args[0] as string), ...args.slice(1)] : args
              if (X.refuse && (X.refuse as Rule)(table, String(bk), a)) refused = true
              const out = v.apply(bt, a)
              return out === bt ? p : out
            }
          },
        })
        return p
      }
    },
  })
}
const S = "globalThis.__XG"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
/** Each stub re-exports the REAL module and overrides only the names below (a local export wins over `export *`). */
const BY_URL: Record<string, string> = {
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.client() }`,
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.client() }; export async function createServerClient(){ return ${S}.client() }`,
  "lib/billing/billing-access.ts": "export async function mayUseFeature(){ return { allowed: true } }",
  "lib/kernel/0.1-feature-access.ts": "export async function canAccessFeature(){ return { allowed: true } }; export async function incrementFeatureUsage(){ return { success: true } }",
  "lib/kernel/manager-signals.ts": `export async function publishManagerSignal(sig){ ${S}.signals.push(sig); return { ok: true, signalId: 'sig-xg-' + ${S}.signals.length } }`,
  "lib/kernel/notification-engine.ts": "export async function processKernelEvent(){ return {} }",
  "lib/kernel/write-sentinel.ts": "export async function sentinelWrite(_svc, p){ return await p }",
  "lib/cron-auth.ts": "export function verifyCronAuth(){ return null }",
  "lib/kernel/autonomy-budgets.ts": "export async function consumeAutonomyEnvelope(){ return { allowed: false, reason: 'SIMULATED: no envelope in the XG proof' } }; export async function releaseAutonomyEnvelope(){ return { ok: true } }",
}
/** Whole-module replacements (the real module is never loaded). */
const REPLACE_URL: Record<string, string> = {
  "app/actions/cron-kernel.ts": "export async function createCronRunContextAction(){ return { data: { context_id: 'ctx-xg', held: false } } }; export async function recordCronSuccessAction(){ return { data: null } }; export async function recordCronFailureAction(){ return { data: null } }",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export function redirect(u){ throw new Error('NEXT_REDIRECT ' + u) } export function notFound(){ throw new Error('NEXT_NOT_FOUND') }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/image": `export default function Image(p) { const { src, alt, fill, priority, ...rest } = p; return ${S}.React.createElement('img', { src: typeof src === 'string' ? src : '', alt, ...rest }) }`,
}
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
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
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (String(ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    const rep = Object.keys(REPLACE_URL).find((k) => path === realUrl(k))
    if (rep) return { url: dataUrl(REPLACE_URL[rep]), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (key) return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 400) } } }
const fn = (m: any, n: string): ((...a: any[]) => any) | null => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
async function quiet<R>(f: () => Promise<R> | R): Promise<{ r: R | undefined; threw: string | null }> {
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return { r: await f(), threw: null } } catch (x) { return { r: undefined, threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}
/** Make `seed` the database every seam answers from (and, optionally, a refusal rule); return the client a module gets. */
function use(seed: Record<string, Row[]>, refuse: Rule | null = null): any {
  X.mem = memSupabase(seed, { uuidIds: true }); X.refuse = refuse; X.signals = []
  return X.client()
}

// ── ids, clock, the two snapshots ─────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const NOW = new Date()
const DAY = 86_400_000
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString()
const B = id("a", 1), OTHER = id("b", 1), USER = id("c", 1)
const C1 = id("d", 1), C2 = id("d", 2), MC = id("e", 1)
/** Two syncs of ONE campaign, a day apart. Each is the platform's last-30-days total as of its captured_at, so the campaign's
 *  figure is the NEWER one (spend $500), never the two added ($800). The older row is written FIRST, so row order never helps. */
const OLD = { spend: 300, leads: 6, clicks: 150, impressions: 9000, conversions: 2 }
const NEW = { spend: 500, leads: 10, clicks: 250, impressions: 15000, conversions: 4 }
const reading = (rid: string, campaign: string, at: string, f: typeof OLD, extra: Row = {}): Row => ({
  id: rid, brokerage_id: B, ad_campaign_id: campaign, creative_variation_id: null, captured_at: at, ...f,
  ctr: Math.round((f.clicks / f.impressions) * 10000) / 100, link_clicks: f.clicks, cost_per_lead: f.leads > 0 ? Math.round((f.spend / f.leads) * 100) / 100 : null,
  revenue_attributed: null, video_plays_3s: 4000, video_thruplays: 1500, ...extra,
})
const OLD_ID = id("f", 1), NEW_ID = id("f", 2)
const twoSnapshots = (campaign = C1): Row[] => [reading(OLD_ID, campaign, ago(2 * DAY), OLD), reading(NEW_ID, campaign, ago(1 * DAY), NEW)]

async function main() {
  console.log(`root: ${AT_BASE ? `${ROOT} (BASE)` : "this tree"}`)
  const ADS = await load("lib/kernel/ads.ts")

  // ═══ K. THE REDUCER ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("K · lib/kernel/ads.ts — the ONE reduction: each campaign's newest reading")
  {
    const newest = fn(ADS, "newestAdReadingPerCampaign"), total = fn(ADS, "totalNewestAdReadings")
    const rows = [
      { id: "r1", ad_campaign_id: "a", captured_at: "2026-12-01T00:00:00Z", spend: 100 },
      { id: "r3", ad_campaign_id: "b", captured_at: "2026-12-03T00:00:00Z", spend: 70 },
      { id: "r2", ad_campaign_id: "a", captured_at: "2026-12-05T00:00:00Z", spend: 140 },
      { id: "r4", ad_campaign_id: "b", captured_at: "2026-12-02T00:00:00Z", spend: 60 },
    ]
    const k1 = newest ? newest(rows) : null
    check("K1 NEGATIVE — each campaign keeps its NEWEST reading by captured_at, whatever order the rows came in; the readings are newest first",
      !!k1 && k1.byCampaign.get("a")?.id === "r2" && k1.byCampaign.get("b")?.id === "r3" && k1.readings.map((r: any) => r.id).join() === "r2,r3" && k1.rowsRead === 4,
      k1 ? { a: k1.byCampaign.get("a")?.id, b: k1.byCampaign.get("b")?.id, order: k1.readings.map((r: any) => r.id) } : absent(`newestAdReadingPerCampaign ${ADS.__err ?? ""}`))
    const tie = [
      { id: "t-1", ad_campaign_id: "a", captured_at: "2026-12-05T00:00:00Z", spend: 10 },
      { id: "t-9", ad_campaign_id: "a", captured_at: "2026-12-05T00:00:00Z", spend: 90 },
    ]
    const ta = newest ? newest(tie).byCampaign.get("a")?.id : null, tb = newest ? newest([...tie].reverse()).byCampaign.get("a")?.id : null
    const sameId = [{ id: "s", ad_campaign_id: "a", captured_at: "2026-12-05T00:00:00Z", spend: 1 }, { id: "s", ad_campaign_id: "a", captured_at: "2026-12-05T00:00:00Z", spend: 2 }]
    const sa = newest ? newest(sameId).byCampaign.get("a")?.spend : null, sb = newest ? newest([...sameId].reverse()).byCampaign.get("a")?.spend : null
    check("K2 NEGATIVE — a tie at the newest captured_at is decided by the READER (the higher id, then the row itself), so both orders give the same reading",
      ta === "t-9" && tb === "t-9" && sa != null && sa === sb, { ta, tb, sa, sb })
    const undated = newest ? newest([{ id: "u1", ad_campaign_id: "a", captured_at: null, spend: 5 }, { id: "u2", ad_campaign_id: "c", captured_at: null, spend: 7 }, { id: "d1", ad_campaign_id: "c", captured_at: "2026-12-01T00:00:00Z", spend: 8 }]) : null
    check("K3 NEGATIVE — an undated reading is still a campaign's only reading; a dated one outranks it",
      !!undated && undated.byCampaign.get("a")?.id === "u1" && undated.byCampaign.get("c")?.id === "d1", undated ? [...undated.byCampaign.entries()].map(([k, v]: any) => [k, v.id]) : null)
    const orphan = newest ? newest([{ id: "o1", ad_campaign_id: null, captured_at: "2026-12-09T00:00:00Z", spend: 999 }, ...rows]) : null
    check("K4 NEGATIVE — a reading that names no campaign is counted as unattributed and never added to a campaign",
      !!orphan && orphan.unattributed === 1 && orphan.byCampaign.size === 2 && ![...orphan.byCampaign.values()].some((r: any) => r.id === "o1"), orphan ? { unattributed: orphan.unattributed, size: orphan.byCampaign.size } : null)
    const tt = total ? total([...twoSnapshots(C1), reading(id("f", 3), C2, ago(DAY), { ...NEW, spend: null as unknown as number })]) : null
    check("K5 NEGATIVE — totals add each campaign's newest reading ACROSS campaigns: $500 from the snapshotted campaign, the other's missing spend counted as unpriced (never $0); a filter narrows the campaigns",
      !!tt && tt.spend === 500 && tt.leads === 20 && tt.campaigns === 2 && tt.unpriced === 1 && tt.rowsRead === 3 && total!(twoSnapshots(C1), (c: string) => c === C2).campaigns === 0,
      tt ? { spend: tt.spend, leads: tt.leads, campaigns: tt.campaigns, unpriced: tt.unpriced } : absent("totalNewestAdReadings"))
    const summed = twoSnapshots().reduce((s, r) => s + Number(r.spend), 0)
    check("K6 POSITIVE CONTROL — the fixture IS the defect: adding the two snapshots gives $800, not the campaign's $500", summed === 800 && summed !== NEW.spend)
  }

  // ═══ W. THE WORKSPACE ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("W · lib/kernel/ads.ts loadAdsWorkspace — one reading per campaign, totals from those, a bounded read that says when it is cut")
  {
    const loadWs = fn(ADS, "loadAdsWorkspace")
    const camp = (cid: string, name: string, status = "live"): Row => ({ id: cid, brokerage_id: B, campaign_name: name, platform: "facebook", objective: "leads", status, daily_budget: 25, created_at: ago(40 * DAY), targeting_config: {} })
    // PIN MOVED (wave 159 round QZ, lane YE): loadAdsWorkspace takes the CALLER's clock (`now`, required — OI-P10-7 decides which
    // readings are current from it). The guard's clock is NOW; without it the load refuses (section ST, ST2d).
    const run = async (seed: Record<string, Row[]>, refuse: Rule | null = null) => {
      // FIXTURE MOVED (ads r7): the workspace now scopes by the viewer's seat, so the broker's users row is seeded
      use({ users: [{ id: USER, brokerage_id: B, user_type: "broker" }], ...seed }, refuse)
      return (await quiet(() => loadWs!({ ctx: { brokerageId: B, userId: USER, agentId: null }, now: NOW }))).r as any
    }
    if (!loadWs) check("W1 NEGATIVE loadAdsWorkspace loads", false, absent(`loadAdsWorkspace ${ADS.__err ?? ""}`))
    else {
      const w1 = await run({ ad_campaigns: [camp(C1, "Open house weekend")], ad_performance: twoSnapshots() })
      const ws = w1?.workspace
      check("W1 NEGATIVE — two snapshots of one campaign → ONE reading (the newer) and totals of $500 spend / 10 leads / 15,000 impressions — never $800",
        w1?.success === true && ws.performance.length === 1 && ws.performance[0].id === NEW_ID && ws.performanceSummary.totalSpend === 500 && ws.performanceSummary.totalLeads === 10 && ws.performanceSummary.totalImpressions === 15000,
        ws ? { rows: ws.performance.length, summary: ws.performanceSummary } : w1)
      check("W2 NEGATIVE — an uncut read says so: performanceReadCut is null (not missing)", ws?.performanceReadCut === null, ws ? { cut: ws.performanceReadCut } : w1)
      // 1,000 fresher readings of one live campaign, and ONE older reading of a campaign whose account stopped syncing.
      const flood: Row[] = []
      for (let n = 0; n < 1000; n++) flood.push(reading(`flood-${String(n).padStart(4, "0")}`, C1, ago(n * 60_000), NEW))
      // PIN MOVED (wave 159 round QZ, lane YE): C2's reading was 5 days old. A reading older than 48 hours now leaves the CURRENT
      // totals (OI-P10-7; section ST holds that), so W3 — which proves the bounded read, not staleness — puts it 20 hours back:
      // still past every one of the 1,000 flood readings (they span 16.65 hours), still current, so both campaigns count ($800).
      flood.push(reading(id("f", 9), C2, ago(20 * 3_600_000), OLD))
      const w3 = await run({ ad_campaigns: [camp(C1, "Open house weekend"), camp(C2, "Market report", "paused")], ad_performance: flood })
      const ws3 = w3?.workspace
      check("W3 NEGATIVE — past the 1,000-reading bound, a campaign whose newest reading fell beyond it is read on its own: both campaigns show their reading, and the cut is SAID",
        w3?.success === true && ws3.performance.length === 2 && ws3.performance.some((r: any) => r.ad_campaign_id === C2 && r.id === id("f", 9))
          && ws3.performanceReadCut?.limit === 1000 && ws3.performanceReadCut?.campaignsReadAlone === 1 && /read on its own/.test(ws3.performanceReadCut?.note ?? "") && ws3.performanceSummary.totalSpend === 800,
        ws3 ? { rows: ws3.performance.length, cut: ws3.performanceReadCut, spend: ws3.performanceSummary.totalSpend } : w3)
      const refuseFill: Rule = (table, method, args) => table === "ad_performance" && method === "eq" && args[0] === "ad_campaign_id"
      const w4 = await run({ ad_campaigns: [camp(C1, "Open house weekend"), camp(C2, "Market report", "paused")], ad_performance: flood }, refuseFill)
      check("W4 NEGATIVE — FAIL CLOSED: when the campaign-by-campaign read is refused, the workspace read fails — it never shows a campaign as having no results",
        w4?.success === false, w4 ? { success: w4.success, error: w4.error } : null)
    }
  }

  // ═══ R. EVERY OTHER READER, DRIVEN ══════════════════════════════════════════════════════════════════════════════════
  section("R · every reader of ad_performance, driven with two snapshots of one campaign — the newest reading, never the sum")
  {
    // R1 / R2 — the ROI calculator: the campaign arm and the channel roll-up.
    const ROI = await load("lib/campaigns/roi-calculator.ts")
    const campRoi = fn(ROI, "recalculateCampaignROI"), chanRoi = fn(ROI, "recalculateChannelPerformance")
    const roiSeed = () => ({
      marketing_campaigns: [{ id: MC, brokerage_id: B, campaign_name: "Spring sellers", campaign_type: "ad", budget_spent: 0, budget_total: 2000, status: "active" }],
      ad_campaigns: [{ id: C1, brokerage_id: B, marketing_campaign_id: MC, status: "live" }],
      ad_performance: twoSnapshots(), campaign_roi: [], channel_performance: [],
    })
    if (campRoi) {
      use(roiSeed())
      const r = (await quiet(() => campRoi(MC, B, true))).r as any
      check("R1 NEGATIVE — recalculateCampaignROI: the derived ad spend is the campaign's newest reading ($500, 10 leads, 4 conversions), never the snapshots added ($800)",
        r?.success === true && r.roi.derived_channel_spend === 500 && r.roi.total_leads === 10 && r.roi.total_conversions === 4 && /newest/.test(String(r.roi.spend_note ?? "")),
        r?.roi ? { spend: r.roi.derived_channel_spend, leads: r.roi.total_leads, conv: r.roi.total_conversions, note: r.roi.spend_note } : r)
    } else check("R1 NEGATIVE recalculateCampaignROI loads", false, absent(`roi-calculator ${ROI.__err ?? ""}`))
    if (chanRoi) {
      const client = use(roiSeed())
      const day = (ms: number) => new Date(NOW.getTime() + ms).toISOString().slice(0, 10)
      const r = (await quiet(() => chanRoi(B, day(-10 * DAY), day(2 * DAY), true, client))).r as any
      const ad = (r?.channels ?? []).find((c: any) => c.channel_type === "ad")
      check("R2 NEGATIVE — recalculateChannelPerformance: the ad channel's spend in the window is the newest reading inside it ($500, 10 leads), never the window's rows added",
        r?.success === true && ad?.spend === 500 && ad?.leads === 10, ad ?? r)
      // R2b (integrator; lane XG CROSS-LANE 7) — the window's LAST DAY counts. The newest reading is taken at 15:00 on the
      // day the window ends; `.lte(captured_at, "YYYY-MM-DD")` read that as midnight and left the older reading standing.
      const lastDay = day(-1 * DAY)
      const late = use({ ...roiSeed(), ad_performance: [reading(OLD_ID, C1, ago(2 * DAY), OLD), reading(NEW_ID, C1, `${lastDay}T15:00:00.000Z`, NEW)] })
      const r2 = (await quiet(() => chanRoi(B, day(-10 * DAY), lastDay, true, late))).r as any
      const ad2 = (r2?.channels ?? []).find((c: any) => c.channel_type === "ad")
      check("R2b NEGATIVE — a reading taken during the window's last day is inside the window (the month's last day is not dropped)",
        r2?.success === true && ad2?.spend === 500 && ad2?.leads === 10, ad2 ?? r2)
    } else check("R2 NEGATIVE recalculateChannelPerformance loads", false, absent("recalculateChannelPerformance"))

    // R3 — the Ads Manager's deliberation facts.
    const DL = await load("lib/managers/deliberation.ts")
    const adsFacts = DL?.MANAGER_FACT_LOADERS?.ads_manager
    if (typeof adsFacts === "function") {
      const svc = use({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house weekend", status: "live", daily_budget: 25 }], ad_performance: twoSnapshots() })
      const r = (await quiet(() => adsFacts(svc, { brokerageId: B, ask: "x", entityType: null, entityId: null }))).r as any
      const cites = (r?.citations ?? []).join(" | "), facts = (r?.facts ?? []).join(" | ")
      check("R3 NEGATIVE — the Ads Manager argues from the newest reading: spend_30d=500 leads=10, citing that reading — never $800 / 16 leads",
        /ad_performance\.spend_30d=500 leads=10\b/.test(cites) && cites.includes(NEW_ID) && !/\$800|spend_30d=800/.test(facts + cites), { facts, cites })
    } else check("R3 NEGATIVE the ads_manager fact loader loads", false, absent(`deliberation ${DL.__err ?? ""}`))

    // R4 — the lead-quality referral (the AI ISA raises the CPL dispute into the Ads Manager's domain).
    const XR = await load("lib/managers/cross-referral.ts")
    const sweep = XR?.REFERRAL_EMITTERS?.lead_quality_sweep?.run
    if (typeof sweep === "function") {
      const svc = use({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house weekend", status: "live" }], ad_performance: twoSnapshots(), ai_isa_qualifications: [], manager_signals: [] })
      const r = (await quiet(() => sweep(svc))).r as any
      const sig = X.signals.find((s: any) => s.payload?.collab_domain === "lead_quality_spend")
      check("R4 NEGATIVE — the lead-quality dispute carries the newest reading: spend_30d 500, ad_leads_30d 10 — never 800 / 16",
        sig?.payload?.spend_30d === 500 && sig?.payload?.ad_leads_30d === 10, sig?.payload ?? r)
    } else check("R4 NEGATIVE the lead-quality sweep loads", false, absent(`cross-referral ${XR.__err ?? ""}`))

    // R5 — the budget rebalance loop. Campaign A's newest reading spent $40 (below the $50 floor), its older one $400; B spent
    // $500 for 5 leads. The newest readings leave ONE campaign over the floor → no comparison. Added together, A reads $440 for 20
    // leads ($22/lead vs $100) and money is proposed to move on dollars counted twice.
    const LOOP = await load("lib/ads/ad-outcome-loop.ts")
    const runLoop = fn(LOOP, "runAdOutcomeLoop")
    if (runLoop) {
      const loopSeed = (aNewest: Partial<typeof OLD>) => ({
        ad_campaigns: [
          { id: C1, brokerage_id: B, campaign_name: "Producer", status: "live", daily_budget: 40, targeting_config: {} },
          { id: C2, brokerage_id: B, campaign_name: "Lagging", status: "live", daily_budget: 40, targeting_config: {} },
        ],
        ad_performance: [
          reading(id("f", 11), C1, ago(3 * DAY), { ...OLD, spend: 400, leads: 10, clicks: 300 }),
          reading(id("f", 12), C1, ago(1 * DAY), { ...OLD, spend: 40, leads: 10, clicks: 300, ...aNewest }),
          reading(id("f", 13), C2, ago(1 * DAY), { ...OLD, spend: 500, leads: 5, clicks: 300 }),
        ],
        manager_signals: [],
      })
      use(loopSeed({}))
      const neg = (await quiet(() => runLoop(X.client()))).r as any
      const negSignals = X.signals.filter((s: any) => s.signalType === "budget_rebalance").length
      use(loopSeed({ spend: 400, leads: 20 }))
      const pos = (await quiet(() => runLoop(X.client()))).r as any
      const posSignals = X.signals.filter((s: any) => s.signalType === "budget_rebalance").length
      check("R5 NEGATIVE — the rebalance loop judges each campaign by its newest reading: A's newest is $40 (under the $50 floor), so nothing is compared and no money is proposed to move",
        neg?.rebalancesProposed === 0 && negSignals === 0, { neg, negSignals })
      check("R5 POSITIVE CONTROL — the same two campaigns with A's newest reading at $400 for 20 leads ($20 vs $100 a lead) → one gated proposal (the finder still proposes)",
        pos?.rebalancesProposed === 1 && posSignals === 1, { pos, posSignals })
    } else check("R5 NEGATIVE runAdOutcomeLoop loads", false, absent(`ad-outcome-loop ${LOOP.__err ?? ""}`))

    // R6 — the bundle attribution roll-up's AD_RETARGET channel.
    const ROLL = await load("app/api/cron/bundle-attribution-rollup/route.ts")
    const GET = fn(ROLL, "GET")
    if (GET) {
      const D = id("9", 1)
      const seed = () => ({
        campaign_bundle_dispatches: [{ id: D, brokerage_id: B, bundle_id: id("9", 2), contact_id: null, lead_id: null, channel_outcomes: { ad_retarget: { message_id: C1 } }, dispatched_at: ago(3 * DAY) }],
        ad_performance: twoSnapshots(), direct_mail_campaigns: [],
      })
      use(seed())
      const res = (await quiet(() => GET(new Request("https://app.example.test/api/cron/bundle-attribution-rollup")))).r as any
      const row = (X.mem.tables.campaign_bundle_dispatches ?? []).find((r: Row) => r.id === D)
      check("R6 NEGATIVE — the bundle roll-up counts the campaign's newest reading: 15,000 impressions and 4 conversions on the dispatch — never 24,000 / 6",
        row?.scans_count === 15000 && row?.leads_count === 4, row ? { scans: row.scans_count, leads: row.leads_count } : res?.status)
      use(seed(), (table) => table === "ad_performance")
      const res2 = (await quiet(() => GET(new Request("https://app.example.test/api/cron/bundle-attribution-rollup")))).r as any
      const body = res2 && typeof res2.json === "function" ? await res2.json() : null
      const row2 = (X.mem.tables.campaign_bundle_dispatches ?? []).find((r: Row) => r.id === D)
      check("R6 NEGATIVE — a REFUSED ad read is counted and said (ad_read_refusals: 1) and adds nothing — never read as zero impressions in silence",
        body?.ad_read_refusals === 1 && row2?.scans_count === 0, { refusals: body?.ad_read_refusals, scans: row2?.scans_count })
    } else check("R6 NEGATIVE the bundle roll-up route loads", false, absent(`bundle-attribution-rollup ${ROLL.__err ?? ""}`))

    // R7 — the video-ad learner (it already kept the newest; it now goes through the one reducer, tie-break included).
    const FL = await load("lib/video/format-learning.ts")
    const loadOut = fn(FL, "loadVideoAdOutcomes")
    if (loadOut) {
      const MA = id("7", 1)
      const flSeed = (perf: Row[]) => ({
        ad_creative_variations: [{ id: id("7", 2), brokerage_id: B, ad_campaign_id: C1, source_marketing_asset_id: MA, approval_status: "approved" }],
        marketing_assets: [{ id: MA, brokerage_id: B, metadata: { video_ad: { format: "market_update", hook_angle: "value", hook: "What a home here sold for" } } }],
        ad_performance: perf,
      })
      const r = (await quiet(() => loadOut(use(flSeed(twoSnapshots())), B))).r as any
      check("R7 POSITIVE — the video-ad learner scores the campaign's newest reading (15,000 impressions), never the two added (24,000)",
        r?.ok === true && r.rows.length === 1 && r.rows[0].impressions === 15000, r ? { ok: r.ok, rows: (r.rows ?? []).map((x: any) => x.impressions) } : null)
      const at = ago(DAY)
      const lowFirst = [reading(id("f", 21), C1, at, { ...NEW, impressions: 3000 }), reading(id("f", 22), C1, at, { ...NEW, impressions: 4000 })]
      const a = (await quiet(() => loadOut(use(flSeed(lowFirst)), B))).r as any
      const b = (await quiet(() => loadOut(use(flSeed([...lowFirst].reverse())), B))).r as any
      check("R7 NEGATIVE — two readings at the SAME captured_at: the reader's tie-break decides (the higher id, 4,000), in either row order — not the database's row order",
        a?.rows?.[0]?.impressions === 4000 && b?.rows?.[0]?.impressions === 4000, { a: a?.rows?.[0]?.impressions, b: b?.rows?.[0]?.impressions })
    } else check("R7 NEGATIVE loadVideoAdOutcomes loads", false, absent(`format-learning ${FL.__err ?? ""}`))

    // R8 / R9 — the Ads Manager proposer and the overrun detector.
    const AM = await load("lib/ads/ad-manager.ts")
    const propose = fn(AM, "proposeAdOptimizations"), overruns = fn(AM, "loadCampaignOverruns")
    const winner = { spend: 150, impressions: 5000, clicks: 200, leads: 6, conversions: 2 }, loser = { spend: 220, impressions: 900000, clicks: 5000, leads: 0, conversions: 0 }
    if (propose) {
      const amSeed = (perf: Row[]) => ({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house", status: "live", daily_budget: 100 }], ad_performance: perf, ad_manager_actions: [] })
      const actionsFor = () => (X.mem.tables.ad_manager_actions ?? []).filter((a: Row) => a.action_input?.campaign_id === C1).map((a: Row) => a.action_type)
      use(amSeed([reading(id("f", 31), C1, ago(2 * DAY), loser), reading(id("f", 32), C1, ago(DAY), winner)]))
      await quiet(() => propose(B, X.client()))
      const two = actionsFor()
      check("R8 POSITIVE — the Ads Manager proposer judges the newest reading (a producer → scale), not the older one",
        two.length === 1 && two[0] === "scale_ad_creative", two)
      const at = ago(DAY)
      use(amSeed([reading(id("f", 33), C1, at, winner), reading(id("f", 34), C1, at, loser)]))
      await quiet(() => propose(B, X.client()))
      const tie = actionsFor()
      check("R8 NEGATIVE — a tie at the newest captured_at is the reader's (the higher id: the non-producer → pause), not whichever row the database returned first",
        tie.length === 1 && tie[0] === "pause_ad_campaign", tie)
    } else check("R8 NEGATIVE proposeAdOptimizations loads", false, absent(`ad-manager ${AM.__err ?? ""}`))
    if (overruns) {
      const ovSeed = (perf: Row[]) => ({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house", status: "live", daily_budget: 10 }], ad_performance: perf })
      const big = { ...NEW, spend: 900 }, small = { ...NEW, spend: 100 }
      const two = (await quiet(() => overruns(B, {}, use(ovSeed([reading(id("f", 41), C1, ago(2 * DAY), big), reading(id("f", 42), C1, ago(DAY), small)]))))).r as any
      check("R9 POSITIVE — the overrun detector reads the newest reading ($100 against a $300 month: no overrun), not the older $900",
        two?.ok === true && two.overruns.length === 0, two)
      const at = ago(DAY)
      const tie = (await quiet(() => overruns(B, {}, use(ovSeed([reading(id("f", 43), C1, at, small), reading(id("f", 44), C1, at, big)]))))).r as any
      check("R9 NEGATIVE — at a tie the reader decides (the higher id: $900, an overrun), not the row order",
        tie?.ok === true && tie.overruns.length === 1 && tie.overruns[0].spend === 900, tie)
    } else check("R9 NEGATIVE loadCampaignOverruns loads", false, absent("loadCampaignOverruns"))

    // R10 — the broker objective's window-to-window comparison (a TIME COMPARISON: each window's newest reading).
    const BO = await load("lib/kernel/broker-objectives.ts")
    const submit = fn(BO, "submitBrokerObjective")
    if (submit) {
      const FIXED = new Date(NOW.getTime())
      const at = (days: number) => new Date(FIXED.getTime() - days * DAY).toISOString()
      const seed: Record<string, Row[]> = { farm_territories: [{ id: id("5", 1), brokerage_id: B, name: "Cedar Hollow", city: "Cedarville", state: "XX", is_active: true }] }
      const push = (tb: string, r: Row) => (seed[tb] ??= []).push({ id: `${tb}-${(seed[tb]?.length ?? 0) + 1}`, brokerage_id: B, ...r })
      for (let i = 0; i < 20; i++) push("listing_presentations", { appointment_at: at(45) })
      for (let i = 0; i < 10; i++) push("listing_presentations", { appointment_at: at(10) })
      push("ad_performance", { ad_campaign_id: C1, spend: 1000, leads: 30, conversions: 3, captured_at: at(35) })
      push("ad_performance", { ad_campaign_id: C1, spend: 600, leads: 6, conversions: 1, captured_at: at(9) })
      push("ad_performance", { ad_campaign_id: C1, spend: 900, leads: 10, conversions: 1, captured_at: at(5) })
      const ledger: any[] = []
      const mission = { now: () => FIXED, afford: async () => ({ allowed: true, reason: "active" }), authority: async () => 6, ledger: async (c: any) => { ledger.push(c); return `ml-${ledger.length}` }, emit: async () => {}, signal: async () => {} }
      const delegation = { ...mission, ledger: async (c: any) => { ledger.push(c); return `dl-${ledger.length}` }, mission }
      const deps = { now: () => FIXED, mission, delegation, twin: async () => null }
      const r = (await quiet(() => submit({ brokerageId: B, text: "Find out why listing appointments dropped last month", actorUserId: USER }, use(seed), deps))).r as any
      const cause = r?.ok && r.outcome?.kind === "investigation" ? r.outcome.report.causes.find((c: any) => c.key === "ad_leads") : null
      check("R10 NEGATIVE — the broker objective compares each window's NEWEST reading: paid leads 30 → 10 — never 30 → 16 (two snapshots of the same 30 days added)",
        cause?.previous === 30 && cause?.current === 10, cause ?? (r?.ok ? r.outcome?.report?.causes?.map((c: any) => [c.key, c.previous, c.current]) : r))
    } else check("R10 NEGATIVE submitBrokerObjective loads", false, absent(`broker-objectives ${BO.__err ?? ""}`))

    // R11 — the brokerage twin's ads slice.
    const TW = await load("lib/kernel/brokerage-twin.ts")
    const build = fn(TW, "buildBrokerageTwin")
    if (build) {
      const svc = use({ ad_campaigns: [{ id: C1, brokerage_id: B, status: "live" }], ad_performance: twoSnapshots() })
      const capacityFor = async () => ({ band: "available", load: 5, headroom: 20, reasons: [] as string[], index: { followUpDebt: 0 } })
      const r = (await quiet(() => build(B, NOW, { svc, capacityFor, competencyFor: async () => ({ gaps: [], refusedRails: [] }), persist: false }))).r as any
      const ads = r?.twin?.slices?.ads_manager
      check("R11 NEGATIVE — the brokerage twin's ads slice: 30-day spend is the campaign's newest reading (50,000 cents, 10 leads) — never 80,000",
        ads?.measures?.spendCents30d === 50000 && ads?.measures?.leads30d === 10 && ads?.measures?.conversions30d === 4, ads ? { status: ads.status, measures: ads.measures } : r)
    } else check("R11 NEGATIVE buildBrokerageTwin loads", false, absent(`brokerage-twin ${TW.__err ?? ""}`))

    // R12 — the ROI ledger's ad cost per marketing campaign.
    const RL = await load("lib/intelligence/roi-ledger.ts")
    const ledgerFn = fn(RL, "loadRoiOutcomeLedger")
    if (ledgerFn) {
      const sinceDay = new Date(NOW.getTime() - 10 * DAY).toISOString().slice(0, 10), untilDay = new Date(NOW.getTime() + DAY).toISOString().slice(0, 10)
      const svc = use({
        brokerages: [{ id: B, plan_tier: "brokerage" }],
        users: [{ id: USER, brokerage_id: B, user_type: "broker", location_id: null, team_id: null }],
        marketing_campaigns: [{ id: MC, brokerage_id: B, campaign_name: "Spring sellers", campaign_type: "ad", agent_user_id: USER, team_id: null, budget_spent: 0 }],
        ad_campaigns: [{ id: C1, brokerage_id: B, marketing_campaign_id: MC }],
        ad_performance: twoSnapshots(),
      })
      const r = (await quiet(() => ledgerFn(svc, { userId: USER, brokerageId: B }, { sinceDay, untilDay }))).r as any
      const row = r?.ok ? r.ledger.campaigns.find((c: any) => c.campaignId === MC) : null
      check("R12 NEGATIVE — the ROI ledger's ad cost is the campaign's newest reading in the window (50,000 cents, citing that reading) — never 80,000",
        row?.cost?.cents === 50000 && (row.cost.refs ?? []).includes(`ad_performance:${NEW_ID}`) && !(row.cost.refs ?? []).includes(`ad_performance:${OLD_ID}`),
        row ? row.cost : r?.ok === false ? r.error : r)
    } else check("R12 NEGATIVE loadRoiOutcomeLedger loads", false, absent(`roi-ledger ${RL.__err ?? ""}`))
  }

  // ═══ S. THE SCREEN ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("S · the Ads Manager screen says what the figures are: each campaign's last 30 days, as of its latest reading")
  {
    const AT = await load("lib/ads/ad-creator-types.ts")
    const ingest = code("lib/ads/ad-performance-ingest.ts")
    const windowFinder = (src: string): number | null => { const m = /sinceIso\s*:\s*new Date\(\s*Date\.now\(\)\s*-\s*(\d+)\s*\*\s*86_400_000\s*\)/.exec(src); return m ? Number(m[1]) : null }
    check("S1 POSITIVE CONTROL — the window finder reads a planted ingest literal (45 days) and finds none where there is none",
      windowFinder("fetchPerformance({ sinceIso: new Date(Date.now() - 45 * 86_400_000).toISOString() })") === 45 && windowFinder("const x = 1") === null)
    const days = windowFinder(ingest)
    check("S1 NEGATIVE — AD_READING_WINDOW_DAYS is the window the ingest actually asks every platform for (its own literal, read from stripped source)",
      days !== null && AT?.AD_READING_WINDOW_DAYS === days, { ingest: days, constant: AT?.AD_READING_WINDOW_DAYS ?? absent("AD_READING_WINDOW_DAYS") })
    const label = fn(AT, "adReadingWindowLabel")
    const synced = label ? label({ capturedAt: "2026-12-10T23:00:00Z", targetingConfig: {} }) : null
    const imported = label ? label({ capturedAt: "2026-12-10T23:00:00Z", targetingConfig: { performance_provenance: { source: "report_import", platform: "chatgpt", at: "2026-12-10T23:00:00Z" } } }) : null
    check("S2 NEGATIVE — a campaign's figures are labelled with their period: \"Last 30 days, as of Dec 10, 2026\"; an imported report says it covers its own dates, never \"last 30 days\"",
      synced === "Last 30 days, as of Dec 10, 2026" && !!imported && /imported Dec 10, 2026/.test(imported) && !/30 days/.test(imported) && label!({ capturedAt: null }) === null,
      { synced, imported } )
    const scope = fn(AT, "adResultsScopeLine")
    const C = (cid: string, status: string, platform = "facebook", targeting_config: unknown = {}) => ({ id: cid, status, platform, targeting_config })
    const rows = [{ ad_campaign_id: "c2", captured_at: "2026-12-23T23:00:00Z" }, { ad_campaign_id: "c3", captured_at: "2026-12-18T23:00:00Z" }, { ad_campaign_id: "c5", captured_at: "2026-12-25T23:00:00Z" }]
    const line = scope ? scope({ campaigns: [C("c2", "live"), C("c3", "paused"), C("c5", "live", "google")], rows, accountTruth: { c2: "not_configured", c3: "not_configured", c5: "confirmed" } }) : null
    check("S3 NEGATIVE — the line above the tiles says they add each campaign's LAST 30 DAYS as of its own latest reading (not \"every result synced\"), and the stopped campaigns' figures end at their older readings",
      !!line && /last 30 days/.test(line.totals) && /all 3 campaigns/.test(line.totals) && /Dec 25, 2026/.test(line.totals) && !/every result/i.test(line.totals)
        && /2 campaigns have stopped syncing/.test(line.stale ?? "") && /last 30 days as of those readings/.test(line.stale ?? ""), line)
    const withImport = scope ? scope({ campaigns: [C("c2", "live", "chatgpt", { performance_provenance: { source: "report_import", at: "2026-12-20T00:00:00Z" } }), C("c5", "live", "google")], rows, accountTruth: {} }) : null
    check("S3 NEGATIVE — a campaign whose figures come from an imported report is said to cover that report's own dates",
      !!withImport && /imported report/.test(withImport.totals), withImport)

    // The rendered card and table, given the server's readings newest first.
    const React = await import("react")
    const { renderToStaticMarkup } = await import("react-dom/server")
    X.React = React
    ;(globalThis as any).React ??= React
    const AD = await load("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    const Client = AD?.AdsDashboardClient
    const campaigns = [{ id: C1, campaign_name: "Open house weekend", platform: "facebook", objective: "leads", status: "live", daily_budget: 25, lifetime_budget: null, start_date: null, end_date: null, targeting_config: null, created_at: "2026-11-01T00:00:00Z",
      ad_creative_variations: [{ id: "v1", variation_name: "A", headline: "Open Saturday", primary_text: "Four bedrooms", description: null, call_to_action: "SIGN_UP", media_asset_url: null, destination_url: null, approval_status: "approved" }] }]
    const perf = [reading(NEW_ID, C1, "2026-12-25T23:00:00Z", NEW), reading(OLD_ID, C1, "2026-12-24T23:00:00Z", OLD)]
    const props = { userId: "u1", brokerageId: B, userRole: "broker_owner", agentName: "Dana", campaigns, performanceData: perf, audiences: [],
      adConnections: [{ platform: "facebook", connected: true, truth: "confirmed", accountId: "a1" }], campaignAccountTruth: { [C1]: "confirmed" },
      kpis: { tiles: [{ key: "spend", label: "Total spend", value: "$500.00", measured: true }], note: null } }
    let html = ""
    try { html = Client ? renderToStaticMarkup(React.createElement(Client, props)) : "" } catch (e) { html = `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` }
    const text = visible(html)
    const card = /data-ad-reading-window[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1] ?? ""
    check("S4 NEGATIVE (rendered) — the campaign card prints its newest reading, labelled \"Last 30 days, as of Dec 25, 2026\": $500.00 spent and 15,000 impressions — never $800.00 / 24,000",
      /\$500\.00 spent/.test(text) && !/\$800\.00/.test(text) && /15,000 impressions/.test(text) && /Last 30 days, as of Dec 25, 2026/.test(visible(card)),
      Client ? (/^THREW/.test(html) ? html : { card: visible(card).slice(0, 200), text: text.slice(0, 300) }) : absent(`AdsDashboardClient ${AD?.__err ?? ""}`))
    let cutHtml = ""
    try { cutHtml = Client ? renderToStaticMarkup(React.createElement(Client, { ...props, performanceReadCut: { note: "Only the newest 1,000 results were read at once; 1 campaign whose latest result is older was read on its own, so every campaign still shows its latest result." } })) : "" } catch (e) { cutHtml = `THREW ${String((e as Error)?.message ?? e)}` }
    check("S5 NEGATIVE (rendered) — when the bounded read was cut, the screen prints the note above the tiles",
      /data-ads-read-cut[^>]*>[^<]*read on its own/.test(cutHtml) && cutHtml.indexOf("data-ads-read-cut") < cutHtml.indexOf("Total spend"), visible(cutHtml).slice(0, 300))
    // No surface adds one campaign's readings together (stripped source; the finder is proven on a specimen first).
    const sumsReadings = (src: string): string[] => [...tokens(src).matchAll(/\.reduce\s*\(\s*\(\s*\w+\s*,\s*(\w+)\s*\)\s*=>\s*\w+\s*\+\s*\(?\s*\1\s*\.\s*(spend|clicks|impressions|leads|conversions|revenue_attributed)\b/g)].map((m) => m[0])
    check("S6 POSITIVE CONTROL — the summing finder catches a planted `perf.reduce((sum, p) => sum + (p.spend || 0), 0)` and passes a find",
      sumsReadings("const s = perf.reduce((sum, p) => sum + (p.spend || 0), 0)").length === 1 && sumsReadings("const r = perf.find((p) => p.ad_campaign_id === id)").length === 0)
    const clientSums = sumsReadings(raw("app/dashboard/campaigns/ads/ads-dashboard-client.tsx"))
    check("S6 NEGATIVE — the Ads Manager client never adds a campaign's readings together (it prints the one reading the server kept)",
      raw("app/dashboard/campaigns/ads/ads-dashboard-client.tsx").length > 0 && clientSums.length === 0, clientSums)
  }

  // ═══ F. THE PREVIEW FIXTURE ═════════════════════════════════════════════════════════════════════════════════════════
  section("F · scripts/preview/fixtures.ts writes SNAPSHOT readings, the way the writer does")
  {
    const FX = await load("scripts/preview/fixtures.ts")
    const db = fn(FX, "buildFixtures") ? (await quiet(() => FX.buildFixtures())).r as any : null
    const perf: Row[] = db?.ad_performance ?? []
    const byCampaign = new Map<string, Row[]>()
    for (const r of perf) byCampaign.set(r.ad_campaign_id, [...(byCampaign.get(r.ad_campaign_id) ?? []), r])
    /** A trailing-30-day total over a span that still holds every delivery can only grow from one reading to the next. */
    const shrinks = (series: Row[]): number => {
      const s = [...series].sort((a, b) => (a.captured_at < b.captured_at ? -1 : 1))
      const first = Date.parse(s[0]?.captured_at ?? "")
      let n = 0
      for (let i = 1; i < s.length; i++) if (Date.parse(s[i].captured_at) - first < 29 * DAY && Number(s[i].spend) < Number(s[i - 1].spend)) n++
      return n
    }
    check("F1 POSITIVE CONTROL — the snapshot finder flags a planted daily-increment series ($10, $12, $9 on three days) and passes a running 30-day total",
      shrinks([{ captured_at: "2026-12-01T23:00:00Z", spend: 10 }, { captured_at: "2026-12-02T23:00:00Z", spend: 12 }, { captured_at: "2026-12-03T23:00:00Z", spend: 9 }]) === 1
        && shrinks([{ captured_at: "2026-12-01T23:00:00Z", spend: 10 }, { captured_at: "2026-12-02T23:00:00Z", spend: 22 }, { captured_at: "2026-12-03T23:00:00Z", spend: 31 }]) === 0)
    const bad = [...byCampaign.entries()].map(([c, s]) => [c, shrinks(s)] as const).filter(([, n]) => n > 0)
    check("F1 NEGATIVE — every fixture campaign's readings are trailing-30-day totals: none shrinks while its window still holds every delivery (they were daily increments)",
      byCampaign.size >= 3 && bad.length === 0, { campaigns: byCampaign.size, shrinking: bad })
    const withCreative = perf.filter((r) => r.creative_variation_id != null).length
    check("F2 NEGATIVE — no fixture reading names a creative variation, because the writer never sets one (lib/ads/ad-performance-ingest.ts toAdPerformanceRow)",
      perf.length > 0 && withCreative === 0, { rows: perf.length, withCreative })
    const newestOf = (c: string) => [...(byCampaign.get(c) ?? [])].sort((a, b) => (a.captured_at < b.captured_at ? 1 : -1))[0]
    const sane = [...byCampaign.keys()].every((c) => { const r = newestOf(c); return r.impressions > 0 && Math.abs(r.ctr - (r.clicks / r.impressions) * 100) < 0.01 && (r.leads > 0 ? Math.abs(r.cost_per_lead - r.spend / r.leads) < 0.01 : r.cost_per_lead === null) })
    check("F3 POSITIVE — each campaign's newest reading agrees with itself (ctr = clicks ÷ impressions, cost per lead = spend ÷ leads), the figures a card prints", byCampaign.size >= 3 && sane)
  }

  /** A READ of the table in stripped source: `.from("ad_performance")` not followed by an insert, or a helper handed the name.
   *  (Hoisted out of section A by lane YE so section ST classifies the same reader set; the finder is unchanged.) */
  const readSites = (src: string): number => {
    const s = stripComments(src)
    let n = 0
    for (const m of s.matchAll(/\.from\(\s*["'`]ad_performance["'`]\s*\)([\s\S]{0,40})/g)) if (!/^\s*\.\s*(insert|upsert|update|delete)\b/.test(m[1])) n++
    n += (s.match(/readByIds\([^)]*?["'`]ad_performance["'`]/g) ?? []).length
    return n
  }
  /** Every .ts/.tsx under app/, lib/, components/ (the census corpus of section A, reused by section ST). */
  const censusFiles = (): string[] => {
    const files: string[] = []
    const walk = (dir: string) => {
      const abs = join(ROOT, dir)
      if (!existsSync(abs)) return
      for (const e of readdirSync(abs, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name.startsWith(".")) continue
        const rel = join(dir, e.name)
        if (e.isDirectory()) walk(rel)
        else if (/\.(ts|tsx)$/.test(e.name)) files.push(rel)
      }
    }
    for (const d of ["app", "lib", "components"]) walk(d)
    return files
  }

  // ═══ A. THE CENSUS ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · census: every file that READS ad_performance goes through the one reducer")
  {
    const usesReducer = (src: string) => /\b(newestAdReadingPerCampaign|totalNewestAdReadings)\s*\(/.test(tokens(src))
    check("A1 POSITIVE CONTROL — the finder sees a planted summing read (and not a write, nor a tombstone naming the table)",
      readSites(`const { data } = await svc.from("ad_performance").select("spend").eq("ad_campaign_id", id)`) === 1 && !usesReducer(`const { data } = await svc.from("ad_performance").select("spend")`)
        && readSites(`await svc.from("ad_performance").insert(row)`) === 0 && readSites(`// TOMBSTONE: svc.from("ad_performance").select("spend") lived here`) === 0)
    const files = censusFiles()
    const readers = files.map((f) => ({ f, src: raw(f) })).filter((x) => x.src.includes("ad_performance") && readSites(x.src) > 0)
    const missing = readers.filter((x) => !usesReducer(x.src)).map((x) => relative(ROOT, join(ROOT, x.f)))
    check("A2 CONTROL — the census finds the readers (≥ 10 files read ad_performance)", readers.length >= 10, readers.map((x) => x.f))
    check("A2 NEGATIVE — every one of them reduces through lib/kernel/ads.ts newestAdReadingPerCampaign / totalNewestAdReadings (none adds snapshots on its own)",
      readers.length >= 10 && missing.length === 0, { readers: readers.length, missing })
    console.log(`  · census: ${readers.length} reader file(s) of ${files.length} scanned under app/, lib/, components/`)
  }

  // ═══ AS. THE WRITER SIDE: an asset's performance (integrator, after lane XG's CROSS-LANE 3) ═══
  section("AS · marketing_assets.performance takes each campaign's newest reading")
  {
    const mi = await load("lib/kernel/media-intelligence.ts")
    const fold = mi.foldPerformance as undefined | ((p: any, s: any, now: Date) => any)
    const now = new Date("2026-12-26T12:00:00Z")
    if (!fold) check("AS0 the fold loads", false, mi.__err)
    else {
      const snap = { impressions: 1000, clicks: 40, leads: 4, spendUsd: 300, source: "ad_performance:meta", snapshotKey: "ad_campaign:C1" }
      const twice = fold(fold(null, snap, now), { ...snap, impressions: 1100, clicks: 44, leads: 5, spendUsd: 330 }, now)
      check("AS1 NEGATIVE — two 30-day readings of ONE campaign leave the newest, not their sum", twice.impressions === 1100 && twice.leads === 5 && twice.spend_usd === 330, twice)
      const two = fold(fold(null, snap, now), { ...snap, snapshotKey: "ad_campaign:C2" }, now)
      check("AS2 CONTROL — readings of TWO campaigns on one asset add", two.impressions === 2000 && two.spend_usd === 600, two)
      const inc = fold(fold(null, { impressions: 10, clicks: 1, leads: 0, spendUsd: 1 }, now), { impressions: 90, clicks: 9, leads: 2, spendUsd: 9 }, now)
      check("AS3 CONTROL — a sample with no snapshot key is an increment and still adds", inc.impressions === 100 && inc.leads === 2 && inc.spend_usd === 10, inc)
      const legacy = fold({ impressions: 50, clicks: 5, leads: 1, spend_usd: 5, samples: 2 }, snap, now)
      check("AS4 NEGATIVE — a row written before snapshot keys keeps its totals once, plus the campaign's newest reading", legacy.impressions === 1050 && legacy.spend_usd === 305 && fold(legacy, snap, now).impressions === 1050, legacy)
      const red = mi.redactForAudience?.({ performance: twice }, "agent")?.performance ?? {}
      check("AS5 HOLD (green at base too: the old shape kept no per-campaign spend) — an agent sees no spend anywhere in the performance, per-campaign readings included", !JSON.stringify(red).includes("spend_usd") && Object.keys(red).length > 0, red)
      check("AS5 CONTROL — the admin view keeps the spend", JSON.stringify(mi.redactForAudience?.({ performance: twice }, "admin") ?? {}).includes("spend_usd"))
    }
    const ingest = stripComments(raw("lib/ads/ad-performance-ingest.ts"))
    check("AS6 NEGATIVE — the 6-hour ingest files each campaign's reading under its own snapshot key",
      /learnFromPerformance\([\s\S]{0,400}?snapshotKey:\s*`ad_campaign:\$\{c\.id\}`/.test(ingest))
  }

  // ═══ ST. STALE READINGS LEAVE CURRENT TOTALS; HISTORICAL WINDOWS DO NOT MOVE (lane YE · OI-P10-7) ═══════════════════════
  section("ST · a campaign whose newest reading is older than 48 hours leaves the CURRENT totals — and no historical window moves")
  {
    const H48 = 48 * 3_600_000
    const STALE_MS: number | undefined = ADS?.AD_READING_STALE_AFTER_MS
    const cur = { now: NOW, staleAfterMs: STALE_MS ?? H48 }
    const stCamp = (cid: string, name: string, status = "live"): Row => ({ id: cid, brokerage_id: B, campaign_name: name, platform: "facebook", objective: "leads", status, daily_budget: 25, created_at: ago(40 * DAY), targeting_config: {} })
    const STALE_ID = id("f", 52), FRESH_ID = id("f", 51)
    const staleAt = ago(3 * DAY), freshAt = ago(1 * DAY)
    const loadWs = fn(ADS, "loadAdsWorkspace"), total = fn(ADS, "totalNewestAdReadings"), newest = fn(ADS, "newestAdReadingPerCampaign")
    check("ST0 NEGATIVE — ONE threshold constant in the ads kernel: AD_READING_STALE_AFTER_MS is 48 hours (eight missed 6-hour syncs)",
      STALE_MS === H48, STALE_MS ?? absent("AD_READING_STALE_AFTER_MS"))

    // ST1 / ST2 — the workspace headline totals, driven through loadAdsWorkspace with the caller's clock.
    const wsRun = async (c2At: string) => {
      use({ users: [{ id: USER, brokerage_id: B, user_type: "broker" }], ad_campaigns: [stCamp(C1, "Open house weekend"), stCamp(C2, "Market report")], ad_performance: [reading(FRESH_ID, C1, freshAt, NEW), reading(STALE_ID, C2, c2At, OLD)] })
      return loadWs ? ((await quiet(() => loadWs({ ctx: { brokerageId: B, userId: USER, agentId: null }, now: NOW }))).r as any) : null
    }
    const w3d = await wsRun(staleAt), w1d = await wsRun(ago(1 * DAY - 60_000))
    const s3 = w3d?.workspace, s1 = w1d?.workspace
    check("ST1 NEGATIVE — a 3-day-old reading is OUT of the current totals ($500 from the 1-day-old campaign only, 1 counted, 1 left out) and still LISTED as stale with its own date; the campaign keeps its reading on screen",
      w3d?.success === true && s3.performanceSummary.totalSpend === 500 && s3.performanceSummary.totalLeads === 10 && s3.performanceSummary.campaignsCounted === 1 && s3.performanceSummary.campaignsLeftOut === 1
        && s3.readingCurrency?.staleAfterHours === 48 && s3.readingCurrency.staleCampaigns.length === 1 && s3.readingCurrency.staleCampaigns[0].campaignId === C2 && s3.readingCurrency.staleCampaigns[0].capturedAt === staleAt
        && s3.performance.some((r: any) => r.id === STALE_ID),
      s3 ? { summary: s3.performanceSummary, currency: s3.readingCurrency, shown: s3.performance.map((r: any) => r.id) } : (w3d ?? absent("loadAdsWorkspace")))
    check("ST2 NEGATIVE — POSITIVE CONTROL for ST1: the same two campaigns with BOTH readings a day old → both count ($800, 2 counted, 0 left out, nothing listed stale)",
      w1d?.success === true && s1.performanceSummary.totalSpend === 800 && s1.performanceSummary.campaignsCounted === 2 && s1.performanceSummary.campaignsLeftOut === 0 && s1.readingCurrency?.staleCampaigns?.length === 0,
      s1 ? { summary: s1.performanceSummary, currency: s1.readingCurrency } : w1d)
    // The pure reducer the workspace goes through, and its edges.
    const rows3 = [reading(FRESH_ID, C1, freshAt, NEW), reading(STALE_ID, C2, staleAt, OLD)]
    const t3 = total ? total(rows3, undefined, cur) : null, t1 = total ? total([reading(FRESH_ID, C1, freshAt, NEW)], undefined, cur) : null
    check("ST2b NEGATIVE — totalNewestAdReadings with the currency option: the 3-day reading is left out and counted (stale 1), the 1-day reading counts (stale 0)",
      t3?.spend === 500 && t3?.campaigns === 1 && t3?.stale === 1 && (t3?.staleReadings ?? []).length === 1 && t1?.spend === 500 && t1?.campaigns === 1 && t1?.stale === 0,
      { t3: t3 && { spend: t3.spend, campaigns: t3.campaigns, stale: t3.stale }, t1: t1 && { spend: t1.spend, stale: t1.stale } })
    const edge = (at: string | null) => newest ? newest([{ id: "e", ad_campaign_id: "x", captured_at: at }], cur).stale?.has("x") : null
    const at48 = new Date(NOW.getTime() - H48).toISOString(), past48 = new Date(NOW.getTime() - H48 - 60_000).toISOString(), ahead = new Date(NOW.getTime() + DAY).toISOString()
    check("ST2c NEGATIVE — the edges: exactly 48 hours is current, 48 hours and a minute is stale, an UNDATED reading is stale (nobody can say it is current), a reading dated ahead of now is current",
      edge(at48) === false && edge(past48) === true && edge(null) === true && edge(ahead) === false, { at48: edge(at48), past48: edge(past48), undated: edge(null), ahead: edge(ahead) })
    let threw = false
    try { newest?.([{ id: "e", ad_campaign_id: "x", captured_at: freshAt }], { now: "not a date", staleAfterMs: H48 }) } catch { threw = true }
    const noClock = loadWs ? ((await (async () => { use({ ad_campaigns: [stCamp(C1, "Open house weekend")], ad_performance: [reading(FRESH_ID, C1, freshAt, NEW)] }); return (await quiet(() => loadWs({ ctx: { brokerageId: B, userId: USER, agentId: null } }))).r })()) as any) : null
    check("ST2d NEGATIVE — FAIL CLOSED, one clock: the workspace without the caller's `now` refuses (errorKind input) rather than reading a clock of its own; a current total asked for with an unreadable `now` throws",
      noClock?.success === false && noClock?.errorKind === "input" && threw, { noClock: noClock && { success: noClock.success, errorKind: noClock.errorKind }, threw })
    const histTotal = total ? total(rows3) : null
    check("ST2e CONTROL — the same reducer WITHOUT the option is a window: both readings count however old ($800, stale 0)", histTotal?.spend === 800 && (histTotal?.stale ?? 0) === 0, histTotal && { spend: histTotal.spend, stale: histTotal.stale })

    // ST3 — historical windows: the same stale reading, unchanged, while the current total leaves it out.
    const ROI = await load("lib/campaigns/roi-calculator.ts"), TW = await load("lib/kernel/brokerage-twin.ts"), RL = await load("lib/intelligence/roi-ledger.ts")
    const campRoi = fn(ROI, "recalculateCampaignROI"), chanRoi = fn(ROI, "recalculateChannelPerformance"), build = fn(TW, "buildBrokerageTwin"), ledgerFn = fn(RL, "loadRoiOutcomeLedger")
    const staleTwo = (o = 3 * DAY) => [reading(OLD_ID, C1, ago(o + DAY), OLD), reading(NEW_ID, C1, ago(o), NEW)]
    const roiSeed = (perf: Row[]) => ({
      marketing_campaigns: [{ id: MC, brokerage_id: B, campaign_name: "Spring sellers", campaign_type: "ad", budget_spent: 0, budget_total: 2000, status: "active" }],
      ad_campaigns: [{ id: C1, brokerage_id: B, marketing_campaign_id: MC, status: "live" }], ad_performance: perf, campaign_roi: [], channel_performance: [],
    })
    use(roiSeed(staleTwo()))
    const roi = campRoi ? ((await quiet(() => campRoi(MC, B, true))).r as any) : null
    const dayOf = (ms: number) => new Date(NOW.getTime() + ms).toISOString().slice(0, 10)
    const closed = chanRoi ? ((await quiet(() => chanRoi(B, dayOf(-40 * DAY), dayOf(-31 * DAY), true, use(roiSeed(staleTwo(33 * DAY)))))).r as any) : null
    const closedAd = (closed?.channels ?? []).find((c: any) => c.channel_type === "ad")
    const capacityFor = async () => ({ band: "available", load: 5, headroom: 20, reasons: [] as string[], index: { followUpDebt: 0 } })
    const twin = build ? ((await quiet(() => build(B, NOW, { svc: use({ ad_campaigns: [{ id: C1, brokerage_id: B, status: "live" }], ad_performance: staleTwo() }), capacityFor, competencyFor: async () => ({ gaps: [], refusedRails: [] }), persist: false }))).r as any) : null
    const twinAds = twin?.twin?.slices?.ads_manager?.measures
    const ledger = ledgerFn ? ((await quiet(() => ledgerFn(use({
      brokerages: [{ id: B, plan_tier: "brokerage" }], users: [{ id: USER, brokerage_id: B, user_type: "broker", location_id: null, team_id: null }],
      marketing_campaigns: [{ id: MC, brokerage_id: B, campaign_name: "Spring sellers", campaign_type: "ad", agent_user_id: USER, team_id: null, budget_spent: 0 }],
      ad_campaigns: [{ id: C1, brokerage_id: B, marketing_campaign_id: MC }], ad_performance: staleTwo(),
    }), { userId: USER, brokerageId: B }, { sinceDay: dayOf(-10 * DAY), untilDay: dayOf(DAY) }))).r as any) : null
    const ledgerRow = ledger?.ok ? ledger.ledger.campaigns.find((c: any) => c.campaignId === MC) : null
    const curOfSame = total ? total(staleTwo(), undefined, cur) : null
    check("ST3 NEGATIVE — HISTORICAL WINDOWS ARE NOT CURRENT TOTALS: with the campaign's newest reading 3 days old, the monthly ROI recalculation ($500), a CLOSED period's channel roll-up (40–31 days ago: $500), the brokerage twin (50,000 cents) and the ROI ledger window (50,000 cents) all still read it — while the CURRENT total of the very same rows leaves it out (0 counted, 1 stale)",
      roi?.success === true && roi.roi.derived_channel_spend === 500 && closed?.success === true && closedAd?.spend === 500 && twinAds?.spendCents30d === 50000 && ledgerRow?.cost?.cents === 50000
        && curOfSame?.campaigns === 0 && curOfSame?.stale === 1 && curOfSame?.spend === 0,
      { roi: roi?.roi?.derived_channel_spend ?? roi, closed: closedAd ?? closed, twin: twinAds?.spendCents30d, ledger: ledgerRow?.cost?.cents ?? ledger?.error, current: curOfSame && { campaigns: curOfSame.campaigns, stale: curOfSame.stale } })

    // ST4 — the Ads Manager never rebalances on a stale campaign.
    const LOOP = await load("lib/ads/ad-outcome-loop.ts")
    const runLoop = fn(LOOP, "runAdOutcomeLoop")
    const loopSeed = (producerAt: string) => ({
      ad_campaigns: [
        { id: C1, brokerage_id: B, campaign_name: "Producer", status: "live", daily_budget: 40, targeting_config: {} },
        { id: C2, brokerage_id: B, campaign_name: "Lagging", status: "live", daily_budget: 40, targeting_config: {} },
      ],
      ad_performance: [reading(id("f", 61), C1, producerAt, { ...OLD, spend: 400, leads: 20, clicks: 300 }), reading(id("f", 62), C2, ago(1 * DAY), { ...OLD, spend: 500, leads: 5, clicks: 300 })],
      manager_signals: [],
    })
    use(loopSeed(staleAt))
    const neg = runLoop ? ((await quiet(() => runLoop(X.client(), NOW))).r as any) : null
    const negSig = X.signals.filter((s: any) => s.signalType === "budget_rebalance").length
    use(loopSeed(freshAt))
    const pos = runLoop ? ((await quiet(() => runLoop(X.client(), NOW))).r as any) : null
    const posSig = X.signals.filter((s: any) => s.signalType === "budget_rebalance").length
    check("ST4 NEGATIVE — the Ads Manager REFUSES to rebalance on a stale campaign: the producer's newest reading ($20 a lead against $100) is 3 days old, so no money is proposed to move, and the loop counts the campaign it left out",
      neg?.rebalancesProposed === 0 && negSig === 0 && neg?.staleCampaignsLeftOut === 1, { neg, negSig })
    check("ST4 POSITIVE CONTROL — the same two campaigns with the producer's reading a day old → one gated proposal (the finder still proposes), nothing left out",
      pos?.rebalancesProposed === 1 && posSig === 1 && pos?.staleCampaignsLeftOut === 0, { pos, posSig })

    // ST5 / ST6 — the proposer and the overrun detector judge no stale reading.
    const AM = await load("lib/ads/ad-manager.ts")
    const propose = fn(AM, "proposeAdOptimizations"), overruns = fn(AM, "loadCampaignOverruns")
    const winner = { spend: 150, impressions: 5000, clicks: 200, leads: 6, conversions: 2 }
    const amSeed = (at: string) => ({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house", status: "live", daily_budget: 100 }], ad_performance: [reading(id("f", 71), C1, at, winner)], ad_manager_actions: [] })
    const actions = () => (X.mem.tables.ad_manager_actions ?? []).filter((a: Row) => a.action_input?.campaign_id === C1).map((a: Row) => a.action_type)
    use(amSeed(staleAt))
    const pStale = propose ? ((await quiet(() => propose(B, X.client(), NOW))).r as any) : null
    const aStale = actions()
    use(amSeed(freshAt))
    const pFresh = propose ? ((await quiet(() => propose(B, X.client(), NOW))).r as any) : null
    const aFresh = actions()
    check("ST5 NEGATIVE — the Ads Manager proposer scales or pauses nothing on a 3-day-old reading: the campaign is skipped and counted (staleSkipped 1)",
      aStale.length === 0 && pStale?.staleSkipped === 1 && pStale?.scanned === 0, { actions: aStale, result: pStale })
    check("ST5 POSITIVE CONTROL — the same producer read a day ago → a scale proposal", aFresh.length === 1 && aFresh[0] === "scale_ad_creative" && pFresh?.staleSkipped === 0, { actions: aFresh, result: pFresh })
    const ovSeed = (at: string) => ({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house", status: "live", daily_budget: 10 }], ad_performance: [reading(id("f", 72), C1, at, { ...NEW, spend: 900 })] })
    const ovStale = overruns ? ((await quiet(() => overruns(B, { now: NOW }, use(ovSeed(staleAt))))).r as any) : null
    const ovFresh = overruns ? ((await quiet(() => overruns(B, { now: NOW }, use(ovSeed(freshAt))))).r as any) : null
    check("ST6 NEGATIVE — the overrun detector does not judge a stale reading ($900 against a $300 month, 3 days old: no overrun) and its blind spot says the campaign was not judged",
      ovStale?.ok === true && ovStale.overruns.length === 0 && /not judged/.test(String(ovStale.blindSpot ?? "")), ovStale)
    check("ST6 POSITIVE CONTROL — the same $900 read a day ago IS an overrun", ovFresh?.ok === true && ovFresh.overruns.length === 1 && ovFresh.overruns[0].spend === 900, ovFresh)

    // ST7 / ST8 — the Ads Manager's arguments: deliberation facts and the lead-quality budget dispute.
    const DL = await load("lib/managers/deliberation.ts")
    const adsFacts = DL?.MANAGER_FACT_LOADERS?.ads_manager
    const factsFor = async (at: string) => typeof adsFacts === "function"
      ? ((await quiet(() => adsFacts(use({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house weekend", status: "live", daily_budget: 25 }], ad_performance: [reading(id("f", 81), C1, at, NEW)] }), { brokerageId: B, ask: "x", entityType: null, entityId: null, now: NOW }))).r as any)
      : null
    const fStale = await factsFor(staleAt), fFresh = await factsFor(freshAt)
    const fsText = [...(fStale?.facts ?? []), ...(fStale?.citations ?? [])].join(" | "), ffText = [...(fFresh?.facts ?? []), ...(fFresh?.citations ?? [])].join(" | ")
    check("ST7 NEGATIVE — the Ads Manager never argues a stale reading as current: the fact says \"not updated since\" and no spend_30d is cited",
      /not updated since/.test(fsText) && !/spend_30d=/.test(fsText), fsText || (typeof adsFacts === "function" ? fStale : absent("ads_manager fact loader")))
    check("ST7 POSITIVE CONTROL — the same reading a day old is argued with its spend_30d", /ad_performance\.spend_30d=500 leads=10\b/.test(ffText) && !/not updated since/.test(ffText), ffText)
    const XR = await load("lib/managers/cross-referral.ts")
    const sweep = XR?.REFERRAL_EMITTERS?.lead_quality_sweep?.run
    if (typeof sweep === "function") {
      const svc = use({ ad_campaigns: [{ id: C1, brokerage_id: B, campaign_name: "Open house weekend", status: "live" }, { id: C2, brokerage_id: B, campaign_name: "Market report", status: "live" }],
        ad_performance: [reading(FRESH_ID, C1, freshAt, NEW), reading(STALE_ID, C2, staleAt, OLD)], ai_isa_qualifications: [], manager_signals: [] })
      await quiet(() => sweep(svc, NOW))
      const sig = X.signals.find((s: any) => s.payload?.collab_domain === "lead_quality_spend")
      check("ST8 NEGATIVE — the lead-quality budget dispute leaves the stale campaign out: spend_30d 500 and 10 leads from the current campaign (never 800 / 16), and it says it left 1 out",
        sig?.payload?.spend_30d === 500 && sig?.payload?.ad_leads_30d === 10 && sig?.payload?.stale_campaigns_left_out === 1, sig?.payload ?? X.signals.length)
    } else check("ST8 NEGATIVE the lead-quality sweep loads", false, absent(`cross-referral ${XR.__err ?? ""}`))

    // ST9 — the screen: the stale campaign still shows its figures with its line, and the totals say how many they leave out.
    const AT = await load("lib/ads/ad-creator-types.ts")
    const notice = fn(AT, "adReadingStaleNotice")
    const liveLine = notice ? notice({ status: "live", capturedAt: "2026-12-22T23:00:00Z" }) : null
    const pausedLine = notice ? notice({ status: "paused", capturedAt: "2026-12-18T23:00:00Z" }) : null
    check("ST9 NEGATIVE — the stale line: \"Not updated since Dec 22, 2026: reconnect the ad account\" for a campaign the ingest syncs; a paused campaign is told what would update it (results sync only while live — lib/ads/ad-performance-ingest.ts reads live/launching only), never a reconnect that changes nothing",
      /^Not updated since Dec 22, 2026: reconnect the ad account\./.test(liveLine ?? "") && /^Not updated since Dec 18, 2026: results sync only while a campaign is live\./.test(pausedLine ?? "") && !/reconnect/.test(pausedLine ?? ""),
      { liveLine, pausedLine } )
    const ingestSrc = stripComments(raw("lib/ads/ad-performance-ingest.ts"))
    check("ST9 CONTROL — the statuses the stale line calls synced are the ingest's own: `.in(\"status\", [\"live\", \"launching\"])` in lib/ads/ad-performance-ingest.ts (stripped source)",
      // WORDING MOVED (wave 160 F5): the ingest also reads 'paused' rows, but ONLY those awaiting switch-on at the platform (they
      // have no results), so the statuses whose results sync are unchanged. Both halves are asserted.
      /\.in\(\s*"status"\s*,\s*\[\s*"live"\s*,\s*"launching"\s*,\s*"paused"\s*\]\s*\)/.test(ingestSrc) && /c\.status !== "paused" \|\| c\.targeting_config\?\.provider_activation === "awaiting"/.test(ingestSrc) && /AD_STATUSES_SYNCED[^\n]*new Set\(\["live", "launching"\]\)/.test(stripComments(raw("lib/ads/ad-creator-types.ts"))))
    const kpis = fn(ADS, "presentAdsKpis")
    const allStale = kpis ? kpis({ totalSpend: 0, totalImpressions: 0, totalClicks: 0, totalLeads: 0, avgCtr: 0, avgCpl: 0, campaignsCounted: 0, campaignsLeftOut: 2 }, 2) : null
    const someFresh = kpis ? kpis({ totalSpend: 500, totalImpressions: 15000, totalClicks: 250, totalLeads: 10, avgCtr: 1.67, avgCpl: 50, campaignsCounted: 1, campaignsLeftOut: 1 }, 2) : null
    check("ST9b NEGATIVE — when EVERY reading is stale the tiles count nothing current: all \"—\", and the note says no campaign updated in the last 48 hours (not \"No ad results yet\")",
      !!allStale && allStale.tiles.every((t: any) => t.measured === false) && /No campaign has updated in the last 48 hours/.test(String(allStale.note ?? "")) && !/No ad results yet/.test(String(allStale.note ?? "")), allStale)
    check("ST9b POSITIVE CONTROL — one current campaign → the tiles are measured ($500.00)", !!someFresh && someFresh.tiles.every((t: any) => t.measured) && someFresh.tiles[0].value === "$500.00", someFresh)
    const React = await import("react")
    const { renderToStaticMarkup } = await import("react-dom/server")
    X.React = React
    ;(globalThis as any).React ??= React
    const AD = await load("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    const Client = AD?.AdsDashboardClient
    const C3 = id("d", 3)
    const cv = (cid: string, name: string, status: string) => ({ id: cid, campaign_name: name, platform: "facebook", objective: "leads", status, daily_budget: 25, lifetime_budget: null, start_date: null, end_date: null, targeting_config: null, created_at: "2026-11-01T00:00:00Z",
      ad_creative_variations: [{ id: `v-${cid}`, variation_name: "A", headline: "Open Saturday", primary_text: "Four bedrooms", description: null, call_to_action: "SIGN_UP", media_asset_url: null, destination_url: null, approval_status: "approved" }] })
    const props = { userId: "u1", brokerageId: B, userRole: "broker_owner", agentName: "Dana",
      campaigns: [cv(C3, "Seminar sign-ups", "live"), cv(C1, "Open house weekend", "live"), cv(C2, "Cedar Hills listings", "paused")],
      performanceData: [reading(id("f", 93), C3, "2026-12-25T23:00:00Z", NEW), reading(id("f", 91), C1, "2026-12-22T23:00:00Z", { ...OLD, spend: 321 }), reading(id("f", 92), C2, "2026-12-18T23:00:00Z", OLD)],
      audiences: [], adConnections: [{ platform: "facebook", connected: true, truth: "confirmed", accountId: "a1" }], campaignAccountTruth: { [C1]: "confirmed", [C2]: "confirmed", [C3]: "confirmed" },
      kpis: { tiles: [{ key: "spend", label: "Total spend", value: "$500.00", measured: true }], note: null } }
    const currency = { asOf: "2026-12-26T12:00:00Z", staleAfterHours: 48, staleCampaigns: [{ campaignId: C1, capturedAt: "2026-12-22T23:00:00Z" }, { campaignId: C2, capturedAt: "2026-12-18T23:00:00Z" }] }
    const render = (p: any) => { try { return Client ? renderToStaticMarkup(React.createElement(Client, p)) : "" } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
    const withCur = render({ ...props, readingCurrency: currency }), without = render(props)
    const staleLines = [...withCur.matchAll(/data-ad-reading-stale[^>]*>([^<]*)</g)].map((m) => m[1])
    const scopeText = visible(/data-ads-results-scope[^>]*>([\s\S]*?)<\/div>/.exec(withCur)?.[1] ?? "")
    check("ST9c NEGATIVE (rendered) — each stale campaign still prints its own figures ($321.00 spent) beside \"Not updated since …\", and the line above the tiles says the totals cover 1 of the 3 campaigns and leave out 2",
      /\$321\.00 spent/.test(visible(withCur)) && staleLines.some((l) => /^Not updated since Dec 22, 2026: reconnect the ad account\./.test(l)) && staleLines.some((l) => /^Not updated since Dec 18, 2026: results sync only while a campaign is live\./.test(l))
        && /1 of your 3 campaigns/.test(scopeText) && /They leave out 2 campaigns not updated in the last 48 hours/.test(scopeText) && /data-ads-left-out/.test(withCur),
      Client ? (/^THREW/.test(withCur) ? withCur : { staleLines, scope: scopeText.slice(0, 400) }) : absent(`AdsDashboardClient ${AD?.__err ?? ""}`))
    check("ST9c POSITIVE CONTROL (rendered) — without the server's currency verdict nothing is called stale and nothing is said to be left out (the client reads no clock of its own)",
      without.length > 0 && !/^THREW/.test(without) && !/Not updated since/.test(without) && !/data-ads-left-out/.test(without) && /all 3 campaigns/.test(visible(without)), visible(without).slice(0, 300))

    // ST10 — the census: every reader of ad_performance is CURRENT (passes the option) or HISTORICAL (never names it).
    const CURRENT_READERS: Record<string, string> = {
      "lib/kernel/ads.ts": "loadAdsWorkspace — the ads workspace headline totals",
      "lib/ads/ad-manager.ts": "proposeAdOptimizations (scale / pause) and loadCampaignOverruns (live budget)",
      "lib/ads/ad-outcome-loop.ts": "proposeBudgetRebalance via runAdOutcomeLoop (rebalance)",
      "lib/managers/deliberation.ts": "the Ads Manager's deliberation facts (live budget argument)",
      "lib/managers/cross-referral.ts": "the lead-quality budget dispute raised into the Ads Manager",
    }
    const HISTORICAL_READERS: Record<string, string> = {
      "lib/campaigns/roi-calculator.ts": "the monthly ROI recalculation and the channel roll-up for a period",
      "app/api/cron/bundle-attribution-rollup/route.ts": "a dispatch's attribution roll-up",
      "lib/video/format-learning.ts": "the video-ad format learner's outcomes",
      "lib/kernel/broker-objectives.ts": "the objective's two windows as of `at`",
      "lib/kernel/brokerage-twin.ts": "the brokerage twin's history slice (its own SLICE_STALE_DAYS)",
      "lib/intelligence/roi-ledger.ts": "the ROI ledger's window",
    }
    const passesCurrency = (src: string) => /staleAfterMs\s*:\s*AD_READING_STALE_AFTER_MS\b/.test(tokens(src))
    const namesThreshold = (src: string) => /\bAD_READING_STALE_AFTER_MS\b|\bstaleAfterMs\b/.test(tokens(src))
    check("ST10 POSITIVE CONTROL — the finder sees a planted currency option, and not one inside a comment or a string",
      passesCurrency("newestAdReadingPerCampaign(rows, { now, staleAfterMs: AD_READING_STALE_AFTER_MS })") && !passesCurrency("// newestAdReadingPerCampaign(rows, { now, staleAfterMs: AD_READING_STALE_AFTER_MS })")
        && !passesCurrency('const s = "{ now, staleAfterMs: AD_READING_STALE_AFTER_MS }"') && namesThreshold("const x = AD_READING_STALE_AFTER_MS") && !namesThreshold("/** AD_READING_STALE_AFTER_MS */ const y = 1"))
    const census = censusFiles().filter((f) => { const s0 = raw(f); return s0.includes("ad_performance") && readSites(s0) > 0 })
    const unclassified = census.filter((f) => !(f in CURRENT_READERS) && !(f in HISTORICAL_READERS))
    const currentMissing = Object.keys(CURRENT_READERS).filter((f) => !passesCurrency(raw(f)))
    const historicalNaming = Object.keys(HISTORICAL_READERS).filter((f) => namesThreshold(raw(f)))
    check(`ST10 NEGATIVE — every reader of ad_performance (${census.length}) is classified: each CURRENT one passes the currency option with AD_READING_STALE_AFTER_MS, and no HISTORICAL window names it (so none can pick it up by accident)`,
      census.length >= 10 && unclassified.length === 0 && currentMissing.length === 0 && historicalNaming.length === 0 && Object.keys(HISTORICAL_READERS).every((f) => census.includes(f)),
      { readers: census.length, unclassified, currentMissing, historicalNaming })
    const page = tokens(raw("app/dashboard/campaigns/ads/page.tsx")), route = tokens(raw("app/api/cron/ads-manager-sweep/route.ts")), ef = tokens(raw("lib/kernel/exceptions-first.ts"))
    check("ST10b NEGATIVE — 'now' comes from the caller, one read each: the page passes its one `new Date()` to loadAdsWorkspace, the sweep passes one clock to the proposer and the rebalance loop, the exceptions-first load passes its own `now` to the overrun detector",
      /const now = new Date\(\)/.test(page) && /loadAdsWorkspace\(\{[\s\S]{0,400}?\bnow,?\s*\}\)/.test(page)
        && /const now = new Date\(\)/.test(route) && /proposeAdOptimizations\(bid, svc, now\)/.test(route) && /runAdOutcomeLoop\(svc, now\)/.test(route)
        && /loadCampaignOverruns\(brokerageId, \{[^}]*\bnow\b[^}]*\}, svc\)/.test(ef),
      { page: /loadAdsWorkspace\(\{[\s\S]{0,400}?\bnow,?\s*\}\)/.test(page), route: /runAdOutcomeLoop\(svc, now\)/.test(route), ef: /loadCampaignOverruns\(brokerageId, \{[^}]*\bnow\b/.test(ef) })
  }

  // ═══ P. REGISTRATION ════════════════════════════════════════════════════════════════════════════════════════════════
  section("P · registration")
  {
    let pkg: any = null
    try { pkg = JSON.parse(raw("package.json")) } catch { pkg = null }
    const chain = String(pkg?.scripts?.guard ?? "")
    check("P1 NEGATIVE — test:wave159-xg runs this file, and the guard chain runs it exactly once",
      pkg?.scripts?.["test:wave159-xg"] === "tsx scripts/wave159-xg-guard.ts" && (chain.match(/npm run test:wave159-xg(?![\w-])/g) ?? []).length === 1)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_XG_PASS" : "WAVE159_XG_FAIL")
  console.log(`BLIND SPOTS
  · SIMULATED: an in-memory database with the live column names; no live row was read or written, no row security ran, no SQL
    applied, no provider was called. No live ad account is connected, so no real snapshot series was observed.
  · "Newest" is the newest captured_at the table holds. The table has no report-date column: a reading's 30 days are the platform's
    own trailing window at sync time, so a stopped campaign's figures are its last 30 days as of its LAST sync, not of today.
  · Time comparisons (the broker objective's two windows, the ROI channel window, the ROI ledger window, the twin's 30 days, the
    managers' 30 days) take each campaign's newest reading INSIDE the window; a snapshot's 30 days need not line up with the
    window's dates. A lifetime spend is not derivable from trailing snapshots at all.
  · The workspace bound is 1,000 (PostgREST's default max-rows). A project whose max-rows is set LOWER would cut the read below the
    bound without a word, and this guard cannot see that.
  · A ChatGPT report a person imported covers whatever dates the CSV covered — the import does not record them; it is labelled as
    an imported report, never as "last 30 days".
  · The rendered checks use react-dom/server; no browser ran.
  · ST (staleness) measures from the CALLER's clock. The ads page reads the real clock; a preview capture whose fixture "today"
    (PREVIEW_NOW) is more than ~2 days behind the capture's real date shows every fixture campaign as stale — that is the
    fixture's clock, not the rule. The census classifies the 11 reader files of today by hand-kept lists; a NEW reader fails
    ST10 until someone decides whether it is a current total or a historical window. Undated readings count as stale.`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_XG_FAIL"); process.exit(1) })
