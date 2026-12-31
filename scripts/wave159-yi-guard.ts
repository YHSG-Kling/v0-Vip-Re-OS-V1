#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
/**
 * WAVE 159 ROUND QZ, pass 11 — LANE YI. Owner, verbatim (2026-12-26): "Listing status after a compliance-gate deal should go
 * active-under contract." Lane YD moved the listing to `pending` when its deal is made and labelled it "Under Contract" because
 * nothing recorded a contingency's removal. This lane builds the missing half and the one label rule.
 *
 *   YI1  RECORD A REMOVAL. lib/transactions/contingency-deadlines.ts recordContingencyRemoval — the ONE writer of
 *        transactions.*_contingency_removed_at — run against the in-memory client: the server's clock, the tenant pin, a
 *        compare-and-set counted write, evidence through the ledger seam, an undo only with a reason; every refusal in words.
 *        The deal page's door (app/actions/transactions.ts recordDealContingencyRemoval) is behind the existing deal desk gate and
 *        carries no tenant or time from the body; the deal page renders "Mark removed" / "Undo" and the passed-deadline flag.
 *   YI2  ONE LABEL RULE, IN ONE FUNCTION (underContractLabel): any contingency open → "Active Under Contract"; recorded and all
 *        removed, or all explicitly waived (0 days) → "Pending"; a deal that records nothing → "Under Contract" (fail closed). A
 *        passed deadline with no removal stays open. Every surface that labels a `pending` listing calls it; no second spelling.
 *        The picker keeps ONE value, `pending`, worded "Pending (under contract)".
 *   YI3  THE PUBLIC PAGES (rendered): a SOLD home offers no showing, says Sold and offers "Ask about homes like this" through the
 *        inquiry form; the agent's page shows its under-contract and sold homes in their own bands, worded by the rule, with no
 *        showing button. The consent block and the counsel label are on the page, unchanged.
 *   YI4  THE SERVER MATCHES THE PAGES (run): the public showing door and the outside-agent door refuse a home under contract or
 *        sold in words pointing to the question form, before any write; a hidden status stays "Listing not found".
 *   YI5  THE PREVIEW FIXTURES: 120 Marsh Hawk Lane and 157 Tidewater Drive are `pending` with deals that word them "Active Under
 *        Contract" and "Pending"; Jordan's page still has a home for sale.
 *   YI6  THE BACKFILL PACKET m1600 is an owner packet (its first line one of the two forms scripts/packet-register.ts admits —
 *        unapplied, or the owner's stamp: it was APPLIED 2026-12-27, and a check pinned to "NOT APPLIED" could only pass while
 *        the packet was unapplied, CLAUDE.md §2), that writes what the mover writes, same tenant only, and whose ROLLBACK puts
 *        the stage back BEFORE the status (the live listings trigger rewrites status whenever the stage changes).
 *   YI7  the guard chain runs this guard exactly once, right after test:wave159-yd.
 *
 * BLIND SPOTS (published, §2): YI2's "every surface" list is the surfaces found in this lane (public listing page, agent page,
 * seller portal status and activity cards, agent board, share, seller-updates, analytics); a new badge that prints `pending`
 * through a map of its own is caught only if it spells "Active Under Contract" (the second-spelling finder). The agent board
 * reads deal facts on the agent's session, so a colleague's deal it cannot read words the listing "Under Contract" (fail closed).
 * YI4 runs the two named doors; the buyer portal's self-booking (lib/kernel/self-book.ts) is not a public door and is not judged.
 *
 * Run:          npx tsx scripts/wave159-yi-guard.ts   (judges the tree it is run from)
 * Red at start: W159YI_ROOT=<export of 4f3d663a6> npx tsx scripts/wave159-yi-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"
import { stagedSqlAdmitted } from "./packet-register"

const ROOT: string = process.env.W159YI_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: string): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${detail.slice(0, 700)}`}`) }
}
const say = (v: unknown): string => (typeof v === "string" ? v : JSON.stringify(v) ?? String(v))
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))

// ── seams, installed BEFORE any product module loads (lane YD's harness) ─────────────────────────────────────────────────────
const G = globalThis as any
G.__YI = { React: null as any, pathname: "/", db: null as any, similar: [] as Row[] }
const S = "globalThis.__YI"
const realUrl = (p: string): string => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string): string => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/image": `export default function Image(p) { return ${S}.React.createElement('img', { src: p.src, alt: p.alt }) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export function redirect(u){ throw new Error('redirect:' + u) }; export function permanentRedirect(u){ throw new Error('redirect:' + u) }; export function notFound(){ throw new Error('notFound') }`,
  "@/lib/supabase/server": `export async function createClient() { return ${S}.db }; export { createClient as createServerClient }`,
  "@/lib/supabase/service": `export function createServiceClient() { return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient() { return ${S}.db }`,
  "@/app/actions/listing-landing": `export async function getLandingPageBySlug(){ return null }; export async function getNeighborhoodData(){ return null }; export async function getSimilarListings(){ return ${S}.similar }; export async function incrementLandingPageViews(){}; export async function logLandingSession(){}; export async function trackCtaClick(){}; export async function getListingConsentBrand(){ return null }; export async function submitShowingRequest(){ return { success: false, error: 'guard stub' } }; export async function submitListingInquiry(){ return { success: false, error: 'guard stub' } }`,
  "@/lib/ai/models": "const no = async () => { throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export const streamTextRouted = no; export function selectModelForTask(){ return { model: 'fixture' } }",
}
for (const k of Object.keys(process.env)) if (/(?:_API_KEY|_AUTH_TOKEN|_ACCOUNT_SID|_SECRET_KEY|_SERVICE_ROLE_KEY|_SECRET)$/.test(k)) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the YI guard") }
process.on("unhandledRejection", () => { /* fire-and-forget echoes; fatal to nothing */ })
function actionStub(file: string | URL): string {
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
const SELF = import.meta.url
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:") || parent === SELF) return r // the guard's own imports load for real
    const path = String(r.url ?? "").split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string): any => (m && typeof m[n] === "function" ? m[n] : null)
const decode = (s: string): string => s.replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
const visible = (html: string): string => decode(html.replace(/<script\b[\s\S]*?<\/script>/g, " ").replace(/<!-- -->/g, "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}
const uuid = (n: number): string => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`
function walk(dir: string, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx)$/.test(e.name)) out.push(rel)
  }
  return out
}
/** Files whose code (comments stripped, strings kept) spells the label's words as a literal — the second-spelling finder. */
const SPELLING = /(["'`])Active Under Contract\1|>\s*Active Under Contract\s*</
const spellers = (files: Array<{ path: string; text: string }>): string[] => files.filter((f) => SPELLING.test(stripComments(f.text))).map((f) => f.path)

async function main(): Promise<void> {
  const CD = await load("lib/transactions/contingency-deadlines.ts")
  const label = fn(CD, "underContractLabel"), states = fn(CD, "dealContingencyStates"), writer = fn(CD, "recordContingencyRemoval")

  // ═══ YI1 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YI1 · the deal page records a removal — the one writer, behind the existing gate")
  {
    const A = "aaaaaaaa-0000-4000-8000-000000000001", B = "bbbbbbbb-0000-4000-8000-000000000002", U = "cccccccc-0000-4000-8000-000000000003"
    const T1 = uuid(1), T2 = uuid(2), T3 = uuid(3)
    const seed = (): Record<string, Row[]> => ({ transactions: [
      { id: T1, brokerage_id: A, status: "under_contract", updated_at: "2026-12-01T00:00:00Z", financing_type: "conventional", inspection_period_days: 10, inspection_deadline: "2026-12-20", inspection_contingency_removed_at: null, appraisal_contingency_days: null, appraisal_deadline: null, appraisal_contingency_removed_at: null, financing_contingency_days: 21, financing_deadline: "2027-01-05", financing_contingency_removed_at: null },
      { id: T2, brokerage_id: B, status: "under_contract", updated_at: "2026-12-01T00:00:00Z", inspection_period_days: 10, inspection_deadline: "2026-12-20", inspection_contingency_removed_at: null },
      { id: T3, brokerage_id: A, status: "closed", updated_at: "2026-12-01T00:00:00Z", inspection_period_days: 10, inspection_deadline: "2026-12-20", inspection_contingency_removed_at: null },
    ] })
    const ledgered: Row[] = []
    const ledger = async (ctx: Row, run: () => Promise<any>, hooks: { settle: (r: any) => Row }) => { const r = await run(); ledgered.push({ ...ctx, settlement: hooks.settle(r) }); return r }
    const NOW = new Date("2026-12-26T18:00:00Z")
    const go = async (db: any, input: Row) => (writer ? await quiet(() => writer(db, { brokerageId: A, actorUserId: U, now: NOW, ...input }, { ledger })) : { ok: false, error: "recordContingencyRemoval absent" }) as Row
    check("YI1 POSITIVE CONTROL: the state reader sees the deal's two contingencies as open and its appraisal as not in the contract",
      !!states && say(states(seed().transactions[0], "2026-12-26").map((s: Row) => [s.kind, s.inContract, s.open])) === say([["inspection", true, true], ["appraisal", false, false], ["financing", true, true]]),
      states ? say(states(seed().transactions[0], "2026-12-26")) : "dealContingencyStates absent")
    const db1 = memSupabase(seed())
    const r1 = await go(db1, { transactionId: T1, kind: "inspection", action: "remove" })
    const row1 = (db1.tables.transactions as Row[]).find((t) => t.id === T1)!
    check("YI1 NEGATIVE (run; red at start: nothing wrote the column) — \"Mark removed\" stamps the inspection removal with the SERVER's clock on the tenant's deal, and the listing still reads \"Active Under Contract\" (financing is open)",
      r1.ok === true && row1.inspection_contingency_removed_at === NOW.toISOString() && r1.label === "Active Under Contract", say({ r1, at: row1?.inspection_contingency_removed_at }))
    const ev = ledgered[0] ?? {}
    check("YI1 NEGATIVE (run; red at start) — the removal leaves evidence through the ledger: who, which contingency, before and after, settled executed",
      ev.action === "transaction.contingency_removal.record" && ev.actor?.userId === U && ev.subject?.id === T1 && ev.detail?.kind === "inspection" && ev.detail?.before === null && ev.detail?.after === NOW.toISOString() && ev.settlement?.status === "executed", say(ev))
    const r2 = await go(db1, { transactionId: T1, kind: "financing", action: "remove" })
    check("YI1 NEGATIVE (run; red at start) — once every contingency in the contract is removed the listing reads \"Pending\"", r2.ok === true && r2.label === "Pending", say(r2))
    const again = await go(db1, { transactionId: T1, kind: "inspection", action: "remove" })
    const notIn = await go(db1, { transactionId: T1, kind: "appraisal", action: "remove" })
    check("YI1 NEGATIVE (run; red at start) — an already-removed contingency and one the contract does not have are refused in words, nothing written",
      again.ok === false && /already recorded as removed/.test(String(again.error)) && notIn.ok === false && /no appraisal contingency/.test(String(notIn.error)) && db1.writes.filter((w) => w.op === "update").length === 2, say({ again, notIn }))
    const undoBare = await go(db1, { transactionId: T1, kind: "inspection", action: "undo", reason: "oops" })
    const undo = await go(db1, { transactionId: T1, kind: "inspection", action: "undo", reason: "Recorded on the wrong deal — the buyer has not signed the removal." })
    check("YI1 NEGATIVE (run; red at start) — \"Undo\" needs a reason (a short one is refused); with one it clears the moment, the ledger carries the reason, and the label is open again",
      undoBare.ok === false && /why the removal is being undone/.test(String(undoBare.error)) && undo.ok === true && (db1.tables.transactions as Row[]).find((t) => t.id === T1)!.inspection_contingency_removed_at === null
        && /wrong deal/.test(String(ledgered[ledgered.length - 1]?.detail?.reason)) && undo.label === "Active Under Contract", say({ undoBare, undo }))
    const db2 = memSupabase(seed())
    const cross = await go(db2, { transactionId: T2, kind: "inspection", action: "remove" })
    const closed = await go(db2, { transactionId: T3, kind: "inspection", action: "remove" })
    check("YI1 NEGATIVE (run; red at start) — another tenant's deal is \"not found in your brokerage\" and a deal out of escrow is refused; neither row changes",
      cross.ok === false && /not found in your brokerage/.test(String(cross.error)) && closed.ok === false && /not under contract/.test(String(closed.error)) && db2.writes.length === 0, say({ cross, closed, writes: db2.writes.length }))
    // A RACE: someone records the same removal between this writer's read and its write — the compare-and-set matches no row.
    const race = memSupabase(seed()) as any
    const realFrom = race.from.bind(race)
    race.from = (t: string) => {
      const q = realFrom(t)
      if (t !== "transactions") return q
      const upd = q.update.bind(q)
      q.update = (p: Row) => { (race.tables.transactions as Row[]).find((r) => r.id === T1)!.inspection_contingency_removed_at = "2026-12-25T09:00:00Z"; return upd(p) }
      return q
    }
    const raced = await go(race, { transactionId: T1, kind: "inspection", action: "remove" })
    const refusedRead = await go(memSupabase(seed(), { refuse: { transactions: "permission denied for table transactions" } }), { transactionId: T1, kind: "inspection", action: "remove" })
    check("YI1 NEGATIVE (run; red at start) — a write that matched no row is said, never success; a refused read is said with the database's words",
      raced.ok === false && /did not change/.test(String(raced.error)) && refusedRead.ok === false && /could not be read: permission denied/.test(String(refusedRead.error)), say({ raced, refusedRead }))
    const act = code("app/actions/transactions.ts")
    const at = act.search(/export\s+async\s+function\s+recordDealContingencyRemoval\s*\(/)
    const body = at < 0 ? "" : act.slice(at, at + 1800)
    check("YI1 POSITIVE CONTROL: the deal page's existing door gate is the one the closing-date door uses (requireTransactionActor)", /export\s+async\s+function\s+recordClosingDateChange[\s\S]{0,1500}requireTransactionActor\(/.test(act))
    check("YI1 NEGATIVE (red at start) — the door is a public async export behind requireTransactionActor FIRST, takes tenant and actor from the gate (no brokerage, user or time in its input), and passes the ledger",
      at >= 0 && body.indexOf("requireTransactionActor(") > 0 && body.indexOf("requireTransactionActor(") < body.indexOf("recordContingencyRemoval(") && /brokerageId:\s*gate\.brokerageId/.test(body) && /actorUserId:\s*gate\.userId/.test(body)
        && /ledger:\s*withActionLedger/.test(body) && !/params\.(?:brokerageId|brokerage_id|userId|now)\b/.test(body), body.slice(0, 400) || "recordDealContingencyRemoval absent")
    const React = await import("react")
    const { renderToStaticMarkup } = await import("react-dom/server")
    G.__YI.React = React; (globalThis as any).React ??= React
    const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
    const PANEL = await load("app/dashboard/transactions/[id]/closing-dates-panel.tsx")
    const view = (live: boolean) => ({ live, label: "Active Under Contract", states: [
      { kind: "inspection", label: "Inspection", days: 10, deadline: "2026-12-20", removedAt: null, inContract: true, waived: false, open: true, deadlinePassed: true },
      { kind: "appraisal", label: "Appraisal", days: 0, deadline: "2026-11-30", removedAt: null, inContract: false, waived: true, open: false, deadlinePassed: false },
      { kind: "financing", label: "Financing", days: 21, deadline: "2027-01-05", removedAt: "2026-12-22T15:00:00Z", inContract: true, waived: false, open: false, deadlinePassed: false },
    ] })
    const live = fn(PANEL, "ContingenciesPanel") ? visible(render(React.createElement(PANEL.ContingenciesPanel, { transactionId: T1, initial: view(true) }))) : ""
    const dead = fn(PANEL, "ContingenciesPanel") ? visible(render(React.createElement(PANEL.ContingenciesPanel, { transactionId: T1, initial: view(false) }))) : ""
    check("YI1 NEGATIVE (rendered; red at start) — the deal page offers \"Mark removed\" on the open contingency and \"Undo\" on the removed one, flags the passed deadline, names the waived one and the listing's words",
      (live.match(/Mark removed/g) ?? []).length === 1 && (live.match(/\bUndo\b/g) ?? []).length === 1 && live.includes("Deadline passed: record the removal or an extension") && live.includes("Waived in the contract (0 days)") && live.includes("The listing reads: Active Under Contract"),
      live.slice(0, 400) || "ContingenciesPanel absent")
    check("YI1 NEGATIVE (rendered; red at start) — on a deal out of escrow nothing is offered, and it says why", dead.length > 0 && !/Mark removed|\bUndo\b/.test(dead) && dead.includes("not under contract"), dead.slice(0, 300))
    check("YI1 NEGATIVE (red at start) — the deal page mounts the panel", /<ContingenciesPanel\s+transactionId=\{transaction\.id\}/.test(code("app/dashboard/transactions/[id]/transaction-detail-client.tsx")))
  }

  // ═══ YI2 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YI2 · one label rule, in one function, on every surface that labels a `pending` listing")
  {
    const L = (d: Row | null) => (label ? label(d) : "absent")
    const cases: Array<[string, Row | null, string]> = [
      ["inspection open", { inspection_period_days: 10, inspection_deadline: "2027-01-02" }, "Active Under Contract"],
      ["past deadline, no removal (stays open)", { inspection_period_days: 10, inspection_deadline: "2026-01-02" }, "Active Under Contract"],
      ["recorded and all removed", { inspection_period_days: 10, inspection_contingency_removed_at: "2026-12-01T00:00:00Z", financing_contingency_days: 21, financing_contingency_removed_at: "2026-12-10T00:00:00Z" }, "Pending"],
      ["all explicitly waived (0 days, the bridge's derived deadline)", { inspection_period_days: 0, inspection_deadline: "2026-11-01", appraisal_contingency_days: 0, financing_contingency_days: 0 }, "Pending"],
      ["a cash deal's financing is not a contingency", { financing_type: "Cash", financing_contingency_days: 21, financing_deadline: "2027-01-05" }, "Under Contract"],
      ["the deal records nothing", {}, "Under Contract"],
      ["no deal read", null, "Under Contract"],
    ]
    check("YI2 POSITIVE CONTROL: a deal with an open inspection is not worded like one with nothing recorded", L(cases[0][1]) !== L({}), `${L(cases[0][1])} vs ${L({})}`)
    const wrong = cases.filter(([, d, want]) => L(d) !== want).map(([n, d]) => `${n}: ${L(d)}`)
    check("YI2 NEGATIVE (red at start: no rule) — the owner's rule: open → \"Active Under Contract\"; all removed or all waived → \"Pending\"; nothing recorded → \"Under Contract\"; a passed deadline stays open; cash has no financing contingency",
      !!label && wrong.length === 0, wrong.join("; ") || "underContractLabel absent")
    const lapsed = states ? states({ inspection_period_days: 10, inspection_deadline: "2026-12-20" }, "2026-12-26")[0] : null
    check("YI2 NEGATIVE (red at start) — a deadline that passed with no removal is flagged, and stays open", !!lapsed && lapsed.open === true && lapsed.deadlinePassed === true, say(lapsed))
    const SURFACES = ["app/listings/[listingId]/page.tsx", "app/p/[agentSlug]/page.tsx", "lib/portal/resolve-seller-context.ts", "app/dashboard/listings/page.tsx", "app/dashboard/listings/[id]/share/page.tsx", "app/dashboard/listings/[id]/seller-updates/page.tsx", "app/dashboard/listings/analytics/page.tsx"]
    const callsRule = (src: string) => /\bunderContractLabel\s*\(/.test(src)
    check("YI2 POSITIVE CONTROL: the call finder sees a call, and not a comment naming the function", callsRule("x = underContractLabel(d)") && !callsRule(stripComments("// underContractLabel(d) is the rule")))
    const missing = SURFACES.filter((f) => !callsRule(code(f)))
    check(`YI2 NEGATIVE (red at start) — every surface that labels a pending listing calls the one rule (${SURFACES.length} surfaces)`, missing.length === 0, missing.join(", "))
    const corpus = [...walk("app"), ...walk("lib"), ...walk("components")].map((p) => ({ path: p, text: raw(p) }))
    check("YI2 POSITIVE CONTROL: the second-spelling finder flags a planted literal and not a comment", spellers([{ path: "x.ts", text: `const a = "Active Under Contract"` }, { path: "j.tsx", text: `<b>Active Under Contract</b>` }, { path: "y.ts", text: `// "Active Under Contract"` }]).join() === "x.ts,j.tsx")
    const extra = spellers(corpus).filter((p) => p !== "lib/transactions/contingency-deadlines.ts")
    check(`YI2 NEGATIVE (red at start: the words had no home) — the words are spelled once, in lib/transactions/contingency-deadlines.ts (${corpus.length} files read)`,
      spellers(corpus).includes("lib/transactions/contingency-deadlines.ts") && extra.length === 0, extra.join(", ") || "not spelled in contingency-deadlines.ts")
    // ONE COLUMN LIST: DEAL_CONTINGENCY_COLUMNS is spelled as a literal (so the column-grant census can read the selects that use it)
    // and must be exactly financing_type then STANDARD_CONTINGENCIES' days / deadline / removedAt, in order — derived from the table.
    const cdSrc = code("lib/transactions/contingency-deadlines.ts")
    const tableCols = (src: string): string[] => [...(/const STANDARD_CONTINGENCIES = \[([\s\S]*?)\] as const/.exec(src)?.[1] ?? "").matchAll(/days:\s*"(\w+)",\s*deadline:\s*"(\w+)",\s*removedAt:\s*"(\w+)"/g)].flatMap((m) => [m[1], m[2], m[3]])
    check("YI2 POSITIVE CONTROL: the table reader takes a specimen's columns in order",
      tableCols(`const STANDARD_CONTINGENCIES = [\n { kind: "a", label: "A", days: "a_days", deadline: "a_deadline", removedAt: "a_removed_at" },\n] as const`).join() === "a_days,a_deadline,a_removed_at")
    const listed = typeof CD?.DEAL_CONTINGENCY_COLUMNS === "string" ? String(CD.DEAL_CONTINGENCY_COLUMNS).split(",").map((s: string) => s.trim()) : []
    check("YI2 NEGATIVE (red at start) — the select list is one literal (the census reads it) and is exactly financing_type then the table's nine columns",
      /export const DEAL_CONTINGENCY_COLUMNS: string = "[^"]+"/.test(cdSrc) && tableCols(cdSrc).length === 9 && listed.join() === ["financing_type", ...tableCols(cdSrc)].join(), say({ listed, table: tableCols(cdSrc) }))
    const board = code("app/dashboard/listings/page.tsx")
    check("YI2 NEGATIVE (red at start) — the agent board reads its deals' contingency columns and words an in-escrow deal by the rule",
      /\$\{DEAL_CONTINGENCY_COLUMNS\}/.test(board) && /underContractLabel\(deal\.contingencies\)/.test(board), "board does not read the deal's contingencies")
    const seller = code("lib/portal/resolve-seller-context.ts")
    check("YI2 NEGATIVE (red at start) — the seller portal's deal read carries the contingency columns and returns only the LABEL (contractStageLabel), which both seller cards print",
      /\$\{DEAL_CONTINGENCY_COLUMNS\}/.test(seller) && /contractStageLabel\s*=\s*underContractLabel\(/.test(seller) && /contractStageLabel=\{dashboard\.contractStageLabel\}/.test(code("app/portal/[contactId]/seller-home.tsx")) && /contractStageLabel=\{context\.contractStageLabel\}/.test(code("app/portal/[contactId]/listing/page.tsx")))
    const React = G.__YI.React
    const { renderToStaticMarkup } = await import("react-dom/server")
    const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
    const LSC = await load("app/components/portal/ListingStatsCard.tsx"), LAC = await load("app/portal/[contactId]/components/seller-mode/listing-activity-card.tsx")
    const listing = { id: uuid(4), seller_contact_id: "c1", address: "120 Marsh Hawk Lane", city: "Port Wren", state: "FL", list_price: 389000, status: "pending", listing_status: "pending", listing_date: "2026-11-01", go_live_date: "2026-11-02", dom: 50, bedrooms: 3, bathrooms: 2, square_feet: 1680, description: null, primary_photo_url: null }
    const stats = (stageLabel?: string) => fn(LSC, "ListingStatsCard") ? visible(render(React.createElement(LSC.ListingStatsCard, { listing, metrics: null, stage: "under_contract", contractStageLabel: stageLabel, contactId: "c1" }))) : ""
    const activity = (stageLabel?: string) => fn(LAC, "ListingActivityCard") ? visible(render(React.createElement(LAC.ListingActivityCard, { contactId: "c1", listingStatus: "pending", contractStageLabel: stageLabel, showingsThisWeek: 0, totalShowings: 0, totalViews: 0, photoCount: 0, isPublished: false, launchDate: null }))) : ""
    check("YI2 POSITIVE CONTROL: with no label judged, both seller cards still say \"Under Contract\" (unchanged)", stats().includes("Under Contract") && activity().includes("Under Contract"), `${stats().slice(0, 160)} | ${activity().slice(0, 160)}`)
    check("YI2 NEGATIVE (rendered; red at start) — both seller cards print the label the server judged by the rule",
      stats("Active Under Contract").includes("Active Under Contract") && activity("Pending").includes("Pending") && !activity("Pending").includes("Under Contract"), `${stats("Active Under Contract").slice(0, 160)} | ${activity("Pending").slice(0, 160)}`)
    const SEL = code("app/components/dashboard/listings/listing-status-select.tsx")
    const CONST = await load("lib/constants/index.ts")
    check("YI2 POSITIVE CONTROL: the canonical listing label for `pending` is unchanged (\"Pending\") and the CHECK still has one value for it",
      CONST?.LISTING_STATUS_LABELS?.pending === "Pending" && (CONST?.LISTING_STATUSES ?? []).filter((s: string) => /pending|contract/i.test(s)).join() === "pending", say(CONST?.LISTING_STATUS_LABELS?.pending))
    check("YI2 NEGATIVE (red at start) — the picker keeps ONE value, `pending`, and words it \"Pending (under contract)\"",
      /value === "pending" \? `\$\{LISTING_STATUS_LABELS\.pending\} \(under contract\)`/.test(SEL) && !/["']under_contract["']/.test(SEL), "the picker does not word pending as \"Pending (under contract)\"")
  }

  // ═══ YI3 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YI3 · the public pages: a sold home offers no showing; the agent's page shows its track record")
  const React = G.__YI.React
  const { renderToStaticMarkup } = await import("react-dom/server")
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const COUNSEL = String(CC.CONSENT_COUNSEL_REVIEW_LABEL ?? "")
  const brokerageRow = { id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", email: "hello@larkhaven.example", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */, primary_color: "#1d4ed8", slug: "larkhaven", widget_enabled: false, status: "active", deleted_at: null }
  const LP = await load("app/listings/[listingId]/page.tsx")
  const listingPage = async (status: string, deals: Row[] = []): Promise<string> => {
    const row = { id: uuid(9), address: "231 Old Ferry Road", city: "Port Wren", state: "FL", zip: "34203", list_price: 612000, bedrooms: 4, bathrooms: 3, sqft: 2410, description: "A home.", property_type: "single_family", year_built: 2004, mls_number: "PW9", status, agent_id: null, brokerage_id: "b1", go_live_date: null, deleted_at: null }
    G.__YI.db = pageDb({ listings: [row], listing_media: [], brokerages: [brokerageRow], transactions: deals })
    if (!fn(LP, "default")) return `NOT RENDERED ${LP?.__err ?? ""}`
    const el: any = await quiet(() => LP.default({ params: Promise.resolve({ listingId: uuid(9) }), searchParams: Promise.resolve({}) }))
    return el && !el.__threw ? render(el) : `NOT RENDERED ${el?.__threw ?? ""}`
  }
  const OUTSIDE = "I'm a real estate agent representing a buyer"
  const ldOf = (html: string): string => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => decode(m[1])).join("\n")
  const badge = (html: string): string => decode(/<span class="inline-block text-xs font-semibold px-2\.5 py-0\.5 rounded-full border mb-2[^"]*">([^<]*)<\/span>/.exec(html)?.[1] ?? "").trim()
  {
    const active = await listingPage("active"), sold = await listingPage("sold")
  brokerageRow.logo_url = null as never
  const bareListing = await listingPage("active")
  brokerageRow.logo_url = "https://cdn.example.test/logo.png" as never
  check("OI-W160-13 control — the same listing page with no logo on file is held", /This page is on hold/.test(bareListing) && !bareListing.includes("231 Old Ferry Road"))
    check("YI3 POSITIVE CONTROL: an ACTIVE home still offers the showing (header, hero, card, form) and the outside-agent form",
      (visible(active).match(/Request a showing/g) ?? []).length >= 3 && active.includes('id="showing-date"') && visible(active).includes(OUTSIDE), visible(active).slice(0, 300))
    check("YI3 NEGATIVE (rendered; red at start: a sold home offered a showing) — a SOLD home offers no showing anywhere: no \"Request a showing\", no showing form, no outside-agent form, no InStock",
      !sold.startsWith("NOT RENDERED") && !/Request a showing|Book a private tour/i.test(visible(sold)) && !sold.includes('id="showing-date"') && !visible(sold).includes(OUTSIDE) && !/InStock/.test(ldOf(sold)),
      sold.startsWith("NOT RENDERED") ? sold.slice(0, 300) : (visible(sold).match(/.{0,60}(Request a showing|representing a buyer).{0,60}/i)?.[0] ?? ldOf(sold).slice(0, 200)))
    const msg = /<textarea\b[^>]*id="info-message"[^>]*>([\s\S]*?)<\/textarea>/.exec(sold)?.[1] ?? ""
    check("YI3 NEGATIVE (rendered; red at start) — it says Sold and offers \"Ask about homes like this\" through the inquiry form (header link and card), the message started with that request",
      badge(sold) === "Sold" && (visible(sold).match(/Ask about homes like this/g) ?? []).length >= 2 && sold.includes('id="info-message"') && /homes like it/i.test(decode(msg)), `${badge(sold)} | ${visible(sold).slice(0, 300)}`)
    check("YI3 POSITIVE (OWNER-held, unchanged) — the inquiry's consent block is on the sold page with the counsel label and the Terms link",
      sold.indexOf("data-consent-component=") > 0 && !!COUNSEL && visible(sold).includes(COUNSEL) && /data-terms-link/.test(sold), COUNSEL)
    const deal = (more: Row): Row => ({ id: uuid(7), listing_id: uuid(9), brokerage_id: "b1", status: "under_contract", deleted_at: null, created_at: "2026-12-01", ...more })
    const open = await listingPage("pending", [deal({ inspection_period_days: 10, inspection_deadline: "2027-01-03" })])
    const cleared = await listingPage("pending", [deal({ inspection_period_days: 10, inspection_contingency_removed_at: "2026-12-10T00:00:00Z" })])
    const foreign = await listingPage("pending", [deal({ brokerage_id: "b2", inspection_period_days: 10, inspection_deadline: "2027-01-03" })])
    const none = await listingPage("pending")
    check("YI3 POSITIVE CONTROL: a home under contract with no deal read says \"Under Contract\" (lane YD's words, fail closed)", badge(none) === "Under Contract", badge(none))
    check("YI3 NEGATIVE (rendered; red at start) — the public page words a home under contract by its deal: open → \"Active Under Contract\", cleared → \"Pending\"; another tenant's deal is never read (\"Under Contract\")",
      badge(open) === "Active Under Contract" && badge(cleared) === "Pending" && badge(foreign) === "Under Contract", say({ open: badge(open), cleared: badge(cleared), foreign: badge(foreign) }))
  }
  {
    const P = await load("app/p/[agentSlug]/page.tsx")
    const agentListing = (n: number, address: string, status: string): Row => ({ id: uuid(n), agent_id: "a1", address, city: "Port Wren", state: "FL", list_price: 389000 + n, bedrooms: 3, bathrooms: 2, sqft: 1600, status, deleted_at: null, primary_photo_url: null })
    G.__YI.db = pageDb({
      agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: null, license_state: null, photo_url: null, bio: null, specializations: null, years_experience: 4, phone_mobile: null, phone_office: null, total_sales_lifetime: null }],
      users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: null }], brokerages: [brokerageRow], agent_reviews: [],
      listings: [agentListing(6, "9 Osprey Lane", "active"), agentListing(8, "120 Marsh Hawk Lane", "pending"), agentListing(5, "77 Heron Bay Way", "sold"), agentListing(4, "5 Hidden Draft Road", "draft")],
      transactions: [{ id: uuid(3), listing_id: uuid(8), brokerage_id: "b1", status: "under_contract", deleted_at: null, created_at: "2026-12-01", inspection_period_days: 10, inspection_deadline: "2027-01-02" }],
    })
    const el: any = fn(P, "default") ? await quiet(() => P.default({ params: Promise.resolve({ agentSlug: "jordan-reyes" }) })) : null
    const html = el && !el.__threw ? render(el) : ""
    const band = (key: string): string => { const at = html.indexOf(`data-agent-home-band="${key}"`); if (at < 0) return ""; const end = html.indexOf("data-agent-home-band=", at + 30); return visible(html.slice(at, end < 0 ? html.indexOf("data-agent-brokerage-card", at) : end)) }
    check("YI3 POSITIVE CONTROL (holds at start too) — the agent page renders, its \"Active Listings (1)\" holds the active home and never a draft",
      visible(html).includes("Active Listings (1)") && visible(html).includes("9 Osprey Lane") && !visible(html).includes("5 Hidden Draft Road"), visible(html).slice(0, 200) || el?.__threw)
    check("YI3 NEGATIVE (rendered; red at start: the agent page hid every home but the active ones) — the home under contract has its own band, worded by the rule, and is not among the active homes",
      band("under_contract").includes("Under Contract (1)") && band("under_contract").includes("120 Marsh Hawk Lane") && band("under_contract").includes("Active Under Contract") && !band("active").includes("120 Marsh Hawk Lane"), band("under_contract") || "no under-contract band")
    check("YI3 NEGATIVE (rendered; red at start) — the sold home has its own band, says Sold, and no band offers a showing",
      band("sold").includes("77 Heron Bay Way") && band("sold").includes("Sold") && !/showing/i.test(band("active") + band("under_contract") + band("sold")), band("sold") || "no sold band")
  }

  // ═══ YI4 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YI4 · the server matches the pages: the two public showing doors refuse a home under contract or sold")
  {
    const LL = await load("app/actions/listing-landing.ts"), OA = await load("app/actions/outside-agent-showing.ts")
    const ids = { active: uuid(1), pending: uuid(2), sold: uuid(3), withdrawn: uuid(4) }
    const rows = (): Row[] => Object.entries(ids).map(([status, id]) => ({ id, brokerage_id: "b1", agent_id: null, seller_contact_id: null, address: `${status} home`, city: "Port Wren", state: "FL", status, deleted_at: null }))
    const buyer = async (id: string) => { G.__YI.db = memSupabase({ listings: rows(), showing_requests: [], contacts: [] }); const r: any = fn(LL, "submitShowingRequest") ? await quiet(() => LL.submitShowingRequest({ listingId: id, firstName: "Mia", lastName: "Hollis", email: "mia@example.test", phone: "8505550100", preferredDateTime: "2027-01-05T10:00" })) : { error: "absent" }; return { r, writes: (G.__YI.db.writes as Row[]).length } }
    const agent = async (id: string) => { G.__YI.db = memSupabase({ listings: rows(), showing_requests: [], notifications: [], agents: [] }); const r: any = fn(OA, "submitOutsideAgentShowingRequest") ? await quiet(() => OA.submitOutsideAgentShowingRequest({ listingId: id, buyerAgentName: "Sam", buyerAgentEmail: "sam@example.test", buyerAgentPhone: "5550000000", preferredDate: "2027-01-05", preferredStartTime: "10:00" })) : { error: "absent" }; return { r, writes: (G.__YI.db.writes as Row[]).filter((w) => w.table === "showing_requests").length } }
    const QUESTION = /question form/
    const bActive = await buyer(ids.active), bPending = await buyer(ids.pending), bSold = await buyer(ids.sold), bHidden = await buyer(ids.withdrawn)
    check("YI4 POSITIVE CONTROL: the buyer's door does not refuse an ACTIVE home for its status (it goes on to ask for the consent tick), and a withdrawn home stays \"Listing not found\"",
      !QUESTION.test(String(bActive.r?.error)) && /consent/i.test(String(bActive.r?.error)) && /^Listing not found/.test(String(bHidden.r?.error)), say({ active: bActive.r, hidden: bHidden.r }))
    check("YI4 NEGATIVE (run; red at start: the door took a request on a home under contract) — the buyer's showing door refuses a home under contract and a sold home in words pointing to the question form, writing nothing",
      bPending.r?.success === false && /under contract/.test(String(bPending.r?.error)) && QUESTION.test(String(bPending.r?.error)) && bSold.r?.success === false && /has sold/.test(String(bSold.r?.error)) && QUESTION.test(String(bSold.r?.error)) && bPending.writes === 0 && bSold.writes === 0,
      say({ pending: bPending, sold: bSold }))
    const aActive = await agent(ids.active), aPending = await agent(ids.pending), aSold = await agent(ids.sold), aHidden = await agent(ids.withdrawn)
    check("YI4 POSITIVE CONTROL: the outside-agent door takes a request on an ACTIVE home (one row), and a withdrawn home stays \"Listing not found\"",
      aActive.r?.success === true && aActive.writes === 1 && aHidden.r?.error === "Listing not found", say({ active: aActive, hidden: aHidden.r }))
    check("YI4 NEGATIVE (run; red at start) — the outside-agent door refuses a home under contract and a sold home in the same words, with no request row",
      aPending.r?.success === false && QUESTION.test(String(aPending.r?.error)) && aSold.r?.success === false && QUESTION.test(String(aSold.r?.error)) && aPending.writes === 0 && aSold.writes === 0, say({ pending: aPending, sold: aSold }))
    const asks = (src: string): boolean => /(?<!function\s)\bpublicShowingRefusal\s*\(/.test(src)
    check("YI4 POSITIVE CONTROL: the caller finder counts a call and not the definition", asks("const x = publicShowingRefusal(s)") && !asks("export function publicShowingRefusal(status) {"))
    const users = [...walk("app"), ...walk("lib")].filter((p) => asks(code(p))).sort()
    check("YI4 NEGATIVE (red at start) — ONE refusal rule (publicShowingRefusal), asked by the two public doors only: the agent's own scheduling is untouched",
      users.join() === ["app/actions/listing-landing.ts", "app/actions/outside-agent-showing.ts"].join(), users.join() || "publicShowingRefusal absent")
  }

  // ═══ YI5 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YI5 · the preview fixtures leave the two homes where the product leaves them")
  {
    const FX = await load("scripts/preview/fixtures.ts")
    const db = fn(FX, "buildFixtures") ? (FX.buildFixtures() as Record<string, Row[]>) : {}
    const listings = (db.listings ?? []).filter((l) => l.brokerage_id === FX.TENANT)
    const deals = (db.transactions ?? []).filter((t) => t.brokerage_id === FX.TENANT && !t.deleted_at)
    const ESCROW = new Set(["under_contract", "pending", "clear_to_close"])
    const at = (street: string) => listings.find((l) => String(l.address).endsWith(street))
    const dealOn = (l: Row | undefined) => (l ? deals.find((t) => t.listing_id === l.id && ESCROW.has(String(t.status))) : undefined)
    const marsh = at("120 Marsh Hawk Lane") ?? at("Marsh Hawk Lane"), tide = at("157 Tidewater Drive") ?? at("Tidewater Drive")
    check("YI5 POSITIVE CONTROL: the fixture builds, and both homes carry a deal in escrow", listings.length >= 8 && !!dealOn(marsh) && !!dealOn(tide), say({ listings: listings.length }))
    check("YI5 NEGATIVE (red at start: both read \"active\" beside a deal under contract) — 120 Marsh Hawk Lane and 157 Tidewater Drive are `pending` at UNDER_CONTRACT, as the mover leaves them",
      [marsh, tide].every((l) => l?.status === "pending" && l?.lifecycle_stage === "UNDER_CONTRACT"), say([marsh?.status, tide?.status]))
    check("YI5 NEGATIVE (red at start) — their deals word them by the rule: Marsh Hawk \"Active Under Contract\" (its inspection is open), Tidewater \"Pending\" (every contingency removed)",
      !!label && label(dealOn(marsh)) === "Active Under Contract" && label(dealOn(tide)) === "Pending" && !!states && states(dealOn(marsh)).some((s: Row) => s.kind === "inspection" && s.open), label ? say([label(dealOn(marsh)), label(dealOn(tide))]) : "underContractLabel absent")
    const jordan = FX.PERSONAS?.agent?.agentId
    const jordansActive = listings.filter((l) => l.agent_id === jordan && l.status === "active" && !dealOn(l))
    check("YI5 NEGATIVE (red at start: Jordan's only homes for sale were these two, each beside a deal) — Jordan (who listed both) still has at least one home for sale, with no deal on it, for the agent page", jordansActive.length >= 1, say(listings.filter((l) => l.agent_id === jordan).map((l) => [l.address, l.status])))
    const stale = (db.saved_properties ?? []).filter((s) => { const l = listings.find((x) => x.id === s.listing_id); return l && s.last_verified_status !== l.status }).map((s) => s.property_address)
    check("YI5 NEGATIVE (red at start) — a saved home's last verified status is its listing's own status (a home under contract was \"verified active\")", stale.length === 0, stale.join(", "))
    const left = listings.filter((l) => !["pending", "sold"].includes(String(l.status)) && l.lifecycle_stage !== "UNDER_CONTRACT" && dealOn(l)).map((l) => `${l.address} (${l.status}, deal ${dealOn(l)?.status})`)
    console.log(`  · published: fixture listings beside a deal in escrow that the mover's rule would move (not named by the ruling, left as they are): ${left.join("; ") || "none"}`)
  }

  // ═══ YI6 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YI6 · the backfill packet m1600 writes what the mover writes, same tenant only; its ROLLBACK restores stage, then status")
  {
    const dir = join(ROOT, "supabase/migrations")
    const file = existsSync(dir) ? readdirSync(dir).find((f) => /^m1600-/.test(f)) : undefined
    const sql = file ? raw(`supabase/migrations/${file}`) : ""
    const body = sql.replace(/--[^\n]*/g, "")
    const LSS = await load("lib/listings/listing-status-sync.ts")
    const pendingAt = fn(LSS, "statusForStage") ? LSS.statusForStage("UNDER_CONTRACT") : null
    const mover = code("lib/transactions/offer-bridge.ts"), lifecycle = code("lib/kernel/lifecycle.ts")
    /** Every JOIN of transactions to listings in the packet's code pins the tenant. */
    const unpinned = (s: string): number => [...s.matchAll(/JOIN\s+public\.transactions\s+t\s+ON\s+([^\n]*)/gi)].filter((m) => !/t\.brokerage_id\s*=\s*l\.brokerage_id/.test(m[1])).length
    check("YI6 POSITIVE CONTROL: the tenant-pin finder flags a planted join without the brokerage, and passes a pinned one",
      unpinned("JOIN public.transactions t ON t.listing_id = l.id\n") === 1 && unpinned("JOIN public.transactions t ON t.listing_id = l.id AND t.brokerage_id = l.brokerage_id\n") === 0)
    check("YI6 POSITIVE CONTROL: the mover's writes are what the packet copies — status from statusForStage(\"UNDER_CONTRACT\"), the event `lifecycle.${eventType}` on the listing stage machine",
      pendingAt === "pending" && /entityType:\s*"listing_stage_machine"/.test(mover) && /eventType:\s*"UNDER_CONTRACT"/.test(mover) && /event_type:\s*`lifecycle\.\$\{eventType\}`/.test(lifecycle), say(pendingAt))
    check("YI6 POSITIVE CONTROL: the header rule admits the unapplied header and the owner's stamp, and refuses a near miss",
      stagedSqlAdmitted("-- OWNER SQL PACKET — NOT APPLIED — Wave 159\n") && stagedSqlAdmitted("-- OWNER APPROVED AND APPLIED 2026-12-27 via Supabase MCP — Wave 159\n")
        && !stagedSqlAdmitted("-- OWNER SQL PACKET - NOT APPLIED - Wave 159\n") && !stagedSqlAdmitted("-- m1600 backfill\n"))
    check("YI6 NEGATIVE (red at start: no packet) — m1600's first line is a form the packet register admits; Step 0 ships refusing (-1) and refuses on a count that no longer matches",
      !!file && stagedSqlAdmitted(sql) && /m1600_expected integer := -1;/.test(body) && /IF live_count <> m1600_expected THEN\s+RAISE EXCEPTION/.test(body), file ?? "m1600 absent")
    /** The ROLLBACK block (it lives in the header comments): the first listings UPDATE sets the stage alone, and a later one sets the status. */
    const stageFirst = (s: string): boolean => {
      const rb = s.slice(Math.max(0, s.indexOf("-- ROLLBACK")))
      const ups = [...rb.matchAll(/UPDATE public\.listings l\s+SET ([^\n]*)/g)].map((m) => m[1])
      return ups.length >= 2 && /^lifecycle_stage = /.test(ups[0]) && !/\bstatus\b/.test(ups[0]) && /^status = /.test(ups[1])
    }
    check("YI6 POSITIVE CONTROL: the stage-first finder refuses a one-UPDATE rollback and passes a two-UPDATE one",
      !stageFirst("-- ROLLBACK\n--   UPDATE public.listings l\n--      SET status = m.old_status, lifecycle_stage = m.old_lifecycle_stage, updated_at = m.old_updated_at\n")
        && stageFirst("-- ROLLBACK\n--   UPDATE public.listings l SET lifecycle_stage = m.old_lifecycle_stage\n--   UPDATE public.listings l SET status = m.old_status, updated_at = m.old_updated_at\n"))
    check("YI6 NEGATIVE (red at start) — the ROLLBACK puts the stage back first and the status second (trg_sync_listing_status_to_stage rewrites status on a stage change, so one UPDATE would return a withdrawn listing as active)",
      stageFirst(sql), file ?? "m1600 absent")
    check("YI6 NEGATIVE (red at start) — it writes what the mover writes (stage UNDER_CONTRACT, status from statusForStage, updated_at, the event with from/to/offer/deal/via/from_status, actor NULL), pinned to id AND brokerage_id, same tenant only",
      new RegExp(`SET lifecycle_stage = 'UNDER_CONTRACT', status = '${pendingAt}', updated_at = now\\(\\)`).test(body) && /WHERE l\.id = m\.listing_id AND l\.brokerage_id = m\.brokerage_id/.test(body)
        && /'listing_stage_machine', m\.listing_id, 'lifecycle\.UNDER_CONTRACT', NULL/.test(body) && ["from_state", "to_state", "winning_offer_id", "transaction_id", "via", "from_status"].every((k) => body.includes(`'${k}'`))
        && /JOIN\s+public\.transactions\s+t/i.test(body) && unpinned(body) === 0, `unpinned joins: ${unpinned(body)}`)
    check("YI6 NEGATIVE (red at start) — it carries BEFORE, AFTER (positive and negative) and an exact ROLLBACK, and is indexed: the acceptance map, the packets document and the claim baseline",
      /-- BEFORE/.test(sql) && /-- AFTER/.test(sql) && /Positive/.test(sql) && /Negative/.test(sql) && /-- ROLLBACK \(exact/.test(sql)
        && /"m1600"/.test(raw("scripts/wave159-acceptance-map.ts")) && /## Packet — m1600/.test(raw("docs/operations/WAVE159-OWNER-SQL-PACKETS.md")) && /m1600-a-listing-with-a-deal-under-contract-is-pending\.sql/.test(raw("scripts/migration-claim-guard.ts")))
  }

  // ═══ YI7 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YI7 · this guard runs in the chain, once, right after lane YD's")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
    const steps = (c: string): string[] => c.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, ""))
    const placed = (c: string): boolean => { const s = steps(c); return s.filter((x) => x === "test:wave159-yi").length === 1 && s.indexOf("test:wave159-yi") === s.indexOf("test:wave159-yd") + 1 }
    check("YI7 POSITIVE CONTROL: the rule refuses a missing, doubled or misplaced step", !placed("npm run test:wave159-yd") && !placed("npm run test:wave159-yd && npm run test:wave159-yi && npm run test:wave159-yi") && !placed("npm run test:wave159-yi && npm run test:wave159-yd") && placed("npm run test:wave159-yd && npm run test:wave159-yi"))
    check("YI7 NEGATIVE (red at start) — test:wave159-yi runs this file, and the chain runs it exactly once, right after test:wave159-yd",
      /tsx scripts\/wave159-yi-guard\.ts/.test(pkg.scripts?.["test:wave159-yi"] ?? "") && placed(pkg.scripts?.guard ?? ""))
  }

  console.log(`\nWAVE159-YI: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

// ── the page reads' fake client (lane YB's harness, as lane YD carries it): whole rows, the filters these pages use, an exact
//    count before the limit. Ordering is not modelled (each check seeds one deal per listing). ─────────────────────────────────
type Op = [string, string, unknown]
function pageDb(tables: Record<string, Row[]>) {
  const from = (table: string) => {
    const filters: Op[] = []
    let single: "none" | "maybe" | "one" = "none"
    let lim: number | null = null
    const run = () => {
      const rows = (tables[table] ?? []).filter((r) => filters.every(([op, col, v]) =>
        op === "eq" ? r[col] === v : op === "neq" ? r[col] !== v : op === "is" ? (r[col] ?? null) === v : op === "notis" ? (r[col] ?? null) !== v
          : op === "gte" ? r[col] != null && String(r[col]) >= String(v) : op === "lte" ? r[col] != null && String(r[col]) <= String(v) : (v as unknown[]).includes(r[col])))
      const out = lim === null ? rows : rows.slice(0, lim)
      if (single !== "none") return { data: out[0] ?? null, error: single === "one" && !out[0] ? { message: "no rows", code: "PGRST116" } : null }
      return { data: out, error: null, count: rows.length }
    }
    const b: any = {
      select: () => b, order: () => b, or: () => b, range: () => b, filter: () => b, ilike: () => b, contains: () => b, overlaps: () => b, match: () => b,
      limit: (n: number) => { lim = n; return b },
      eq: (c: string, v: unknown) => { filters.push(["eq", c, v]); return b },
      neq: (c: string, v: unknown) => { filters.push(["neq", c, v]); return b },
      is: (c: string, v: unknown) => { filters.push(["is", c, v]); return b },
      not: (c: string, op: string, v: unknown) => { if (op === "is") filters.push(["notis", c, v]); return b },
      gte: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lte: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      gt: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lt: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      in: (c: string, v: unknown[]) => { filters.push(["in", c, v]); return b },
      maybeSingle: () => { single = "maybe"; return Promise.resolve(run()) },
      single: () => { single = "one"; return Promise.resolve(run()) },
      insert: () => b, update: () => b, upsert: () => b, delete: () => b,
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    }
    return b
  }
  return { from, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }), getSession: async () => ({ data: { session: null } }) }, storage: { from: () => ({ getPublicUrl: () => ({ data: { publicUrl: "" } }) }) } }
}

main().catch((e) => { console.error(e); process.exit(1) })
