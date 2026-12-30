#!/usr/bin/env tsx
/**
 * WAVE 159 ROUND QZ, pass 11 — LANE YD: register row OI-P10-1. Owner, verbatim (2026-12-26): "Listing status after a
 * compliance-gate deal should go active-under contract."
 *
 *   YD1  THE GATE DOOR MOVES THE LISTING, TO THE STATUS EVERY OTHER UNDER-CONTRACT DOOR WRITES. Every door that makes a deal
 *        from an offer passes lib/transactions/offer-bridge.ts createTransactionFromOffer; it now moves the listing through ONE
 *        mover (moveListingUnderContract) once the deal exists. The move is the stage machine's UNDER_CONTRACT, which writes
 *        listings.status 'pending' — statusForStage's value, the one markUnderContract and acceptOffer write. Run against the
 *        in-memory client with the REAL transitionLifecycle.
 *   YD2  ANOTHER TENANT'S LISTING IS NEVER WRITTEN (run).
 *   YD3  A WRITE THAT MATCHED NO ROW IS REPORTED, never success (run); so are a refused read and a throw; a deal with no listing
 *        is not an error; a second door reaching a listing already under contract writes nothing and fans nothing out.
 *   YD4  THE PUBLIC LISTING PAGE NEVER OFFERS A HOME UNDER CONTRACT AS AVAILABLE (rendered): no showing request anywhere on it,
 *        no "InStock" claim; the two questions through the inquiry door instead, its consent block and counsel label unchanged.
 *   YD5  THE LABEL FOLLOWS WHAT THE DEAL RECORDS. "Active Under Contract" / "Pending" need the contingency state; the columns
 *        for it (transactions.*_contingency_removed_at, m214) have NO writer, so every public or seller surface that labels a
 *        pending listing says "Under Contract". The writer count is DERIVED: the day a writer appears this goes red until the
 *        two-word rule is adopted. PIN MOVED (lane YI, same day): the writer and the rule now exist; YD5 keeps the fail-closed
 *        half (a deal that records nothing → "Under Contract" everywhere) and scripts/wave159-yi-guard.ts judges the rest.
 *   YD6  the guard chain runs this guard exactly once.
 *   YD7  ONE LISTING-STATUS VOCABULARY BEFORE THE MARKET (integrator's cross-lane note, from lane YA): the seller's vendor card
 *        reads a status as pre-market from a typed set (app/components/features/portal/portal-facts.ts PRE_MARKET_STATUSES) that
 *        lacked `listing_signed` — the status the lifecycle writes at LISTING_AGREEMENT_SIGNED, before coming_soon. The rule is
 *        DERIVED from the lifecycle (statusForStage): every status it writes before MLS_ACTIVE reads "prep", every one from
 *        MLS_ACTIVE on reads "sale".
 *
 * BLIND SPOTS (published, §2): YD1's bare-move finder reads LITERAL `toState: "UNDER_CONTRACT"` on `listing_stage_machine`; the
 * generic stage doors that take the stage as a parameter (app/actions/listing-lifecycle.ts advanceListingStage,
 * lib/application/listing-lifecycle.ts, the agent's status picker) are not counted — they move a listing a PERSON chose, not a
 * deal. YD5's writer finder reads object keys and SQL assignments in app/ lib/ supabase/migrations; a payload built from a
 * computed key, or a write through an .rpc() whose body is not in a migration file, is invisible to it. (Lane YI: a second
 * finder now reads the computed-key UPDATE shape `.update({ [x]: … })` in a file naming a removal column — the shape of the
 * one writer, lib/transactions/contingency-deadlines.ts recordContingencyRemoval; a key built any other way is still unseen.)
 *
 * Run:          npx tsx scripts/wave159-yd-guard.ts   (judges the tree it is run from)
 * Red at start: W159YD_ROOT=<export of a55eb3161> npx tsx scripts/wave159-yd-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT: string = process.env.W159YD_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown): void {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string): void => console.log(`\n═══ ${s} ═══`)
const raw = (f: string): string => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string): string => stripComments(raw(f))

// ── seams, installed BEFORE any product module loads ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__YD = { React: null as any, pathname: "/", db: null as any, similar: [] as Row[], stored: { __sentinel: "STORED_FACTS_ONLY" }, fanout: [] as Row[], calendar: 0 }
const S = "globalThis.__YD"
const realUrl = (p: string): string => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string): string => `data:text/javascript,${encodeURIComponent(c)}`
/** Every named export of a real module as a no-op, so an importer links; `overrides` replaces the ones a check observes. */
function stubAll(file: string, overrides: Record<string, string>): string {
  const names = new Set<string>()
  for (const m of raw(file).matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/gm)) names.add(m[1])
  for (const n of Object.keys(overrides)) names.delete(n)
  return [...[...names].map((n) => `export async function ${n}(){ return undefined }`), ...Object.values(overrides)].join("\n") || "export {}"
}
const railNames = new Set<string>()
for (const m of raw("lib/ai-isa/property-lookup-rail.ts").matchAll(/^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/gm)) railNames.add(m[1])
railNames.delete("lookupPublicPropertyFacts"); railNames.delete("STORED_FACTS_ONLY")
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/image": `export default function Image(p) { return ${S}.React.createElement('img', { src: p.src, alt: p.alt }) }`,
  "next/navigation": `export const usePathname = () => ${S}.pathname; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect:' + u) }; export function permanentRedirect(u){ throw new Error('redirect:' + u) }; export function notFound(){ throw new Error('notFound') }`,
  "@/lib/supabase/server": `export async function createClient() { return ${S}.db }; export { createClient as createServerClient }`,
  "@/lib/supabase/service": `export function createServiceClient() { return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient() { return ${S}.db }`,
  "@/app/actions/listing-landing": `export async function getLandingPageBySlug(){ return null }; export async function getNeighborhoodData(){ return null }; export async function getSimilarListings(){ return ${S}.similar }; export async function incrementLandingPageViews(){}; export async function logLandingSession(){}; export async function trackCtaClick(){}; export async function getListingConsentBrand(){ return null }; export async function submitShowingRequest(){ return { success: false, error: 'guard stub' } }; export async function submitListingInquiry(){ return { success: false, error: 'guard stub' } }`,
  "@/lib/ai/models": "const no = async () => { throw new Error('model seam') }; export const generateTextRouted = no; export const generateObjectRouted = no; export const streamTextRouted = no; export function selectModelForTask(){ return { model: 'fixture' } }",
  "@/lib/ai-isa/property-lookup-rail": [...[...railNames].map((n) => `export function ${n}(){ throw new Error("rail stub: ${n}") }`), `export const STORED_FACTS_ONLY = ${S}.stored`, `export async function lookupPublicPropertyFacts(){ return { found: false, facts: null, rungsTried: [], skipped: [] } }`].join("\n"),
  "@/lib/kernel/lead-magnets": "export async function leadMagnetConsentBrand(){ return 'Larkhaven Realty' }",
  // The kernel fan-out and the calendar bridge are OBSERVED, never run: a check counts what the listing's move fans out.
  "@/lib/kernel/notification-engine": stubAll("lib/kernel/notification-engine.ts", { processKernelEvent: `export async function processKernelEvent(e){ ${S}.fanout.push(e) }` }),
  "./notification-engine": stubAll("lib/kernel/notification-engine.ts", { processKernelEvent: `export async function processKernelEvent(e){ ${S}.fanout.push(e) }` }),
  "./milestone-calendar-bridge": stubAll("lib/kernel/milestone-calendar-bridge.ts", { createTransactionMilestoneCalendarEvents: `export async function createTransactionMilestoneCalendarEvents(){ ${S}.calendar++ }` }),
  "@/lib/kernel/milestone-calendar-bridge": stubAll("lib/kernel/milestone-calendar-bridge.ts", { createTransactionMilestoneCalendarEvents: `export async function createTransactionMilestoneCalendarEvents(){ ${S}.calendar++ }` }),
}
// Credential-shaped variables are cleared by SHAPE (never a vendor list), and fetch is refused: no provider call leaves here.
for (const k of Object.keys(process.env)) if (/(?:_API_KEY|_AUTH_TOKEN|_ACCOUNT_SID|_SECRET_KEY|_SERVICE_ROLE_KEY|_SECRET)$/.test(k)) delete process.env[k]
G.fetch = async () => { throw new Error("no network in the YD guard") }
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
    // the two relative seams are taken only from lib/kernel/lifecycle.ts's own imports
    if ((spec === "./notification-engine" || spec === "./milestone-calendar-bridge") && !parent.endsWith("/lib/kernel/lifecycle.ts")) return next(spec, ctx)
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
/** Runs `f` with the console captured; returns its value (or the throw) and every console.error line it wrote. */
const captured = async <T,>(f: () => Promise<T>): Promise<{ value: T | { __threw: string }; errors: string[] }> => {
  const e = console.error, w = console.warn, l = console.log
  const errors: string[] = []
  console.error = (...a: unknown[]) => { errors.push(a.map(String).join(" ")) }; console.warn = () => {}; console.log = () => {}
  try { return { value: await f(), errors } } catch (x) { return { value: { __threw: String((x as Error)?.message ?? x) }, errors } } finally { console.error = e; console.warn = w; console.log = l }
}
const uuid = (n: number): string => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`

/** The body of `export async function <name>(` up to the next top-level export (stripped source). */
function fnBody(src: string, name: string): string {
  const at = src.search(new RegExp(`export\\s+async\\s+function\\s+${name}\\s*\\(`))
  if (at < 0) return ""
  const next = src.slice(at + 10).search(/\nexport\s/)
  return next < 0 ? src.slice(at) : src.slice(at, at + 10 + next)
}
/** Every `transitionLifecycle(` call whose argument block names the listing stage machine and the literal UNDER_CONTRACT. */
function bareListingMoves(src: string): number {
  let n = 0
  for (const m of src.matchAll(/transitionLifecycle\s*\(/g)) {
    const arg = src.slice(m.index!, m.index! + 700)
    const close = arg.indexOf("})")
    const block = close > 0 ? arg.slice(0, close) : arg
    if (/["']listing_stage_machine["']/.test(block) && /toState:\s*["']UNDER_CONTRACT["']/.test(block)) n++
  }
  return n
}
function walk(dir: string, out: string[] = []): string[] {
  const abs = join(ROOT, dir)
  if (!existsSync(abs)) return out
  for (const e of readdirSync(abs, { withFileTypes: true })) {
    if (e.name === "node_modules" || e.name.startsWith(".")) continue
    const rel = `${dir}/${e.name}`
    if (e.isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx|sql)$/.test(e.name)) out.push(rel)
  }
  return out
}

// ── YD5's writer finder: a WRITE of a contingency-removal column — an object key that is not a type annotation, or a SQL
//    assignment / insert column list. A reader's select string, a `!!t.col`, an interface field or a `removedKey: "col"` is not. ─
const CONTINGENCY_COLS = ["inspection_contingency_removed_at", "appraisal_contingency_removed_at", "financing_contingency_removed_at"]
const COL = `(?:${CONTINGENCY_COLS.join("|")})`
const TS_WRITE = new RegExp(`(?:^|[{,\\s])["']?${COL}["']?\\s*:(?!\\s*(?:string|null|number|boolean|Date|undefined)\\b)(?!\\s*["']?${COL})`, "m")
const SQL_WRITE = new RegExp(`(?:\\bSET\\b[^;]*\\b${COL}\\s*=|\\bNEW\\.${COL}\\s*:?=|\\bINSERT\\s+INTO\\s+(?:public\\.)?transactions\\s*\\([^)]*\\b${COL}\\b)`, "i")
function contingencyWriters(files: Array<{ path: string; text: string }>): string[] {
  const hits: string[] = []
  for (const f of files) {
    if (f.path.endsWith(".sql")) {
      const sql = f.text.replace(/--[^\n]*/g, "")
      if (SQL_WRITE.test(sql)) hits.push(f.path)
    } else {
      const ts = stripComments(f.text)
      if (TS_WRITE.test(ts.replace(/\binterface\s+\w+[^{]*\{[^}]*\}/g, "").replace(/\btype\s+\w+\s*=\s*\{[^}]*\}/g, ""))) hits.push(f.path)
    }
  }
  return hits
}

async function main(): Promise<void> {
  console.log(`root: ${ROOT}`)
  const bridgeSrc = code("lib/transactions/offer-bridge.ts")
  const BRIDGE = await load("lib/transactions/offer-bridge.ts")
  const SYNC = await load("lib/listings/listing-status-sync.ts")
  const move = fn(BRIDGE, "moveListingUnderContract")
  const PENDING = fn(SYNC, "statusForStage") ? SYNC.statusForStage("UNDER_CONTRACT") : undefined

  // ═══ YD1 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YD1 · the gate door moves the listing — to the status every other under-contract door writes")
  {
    const create = fnBody(bridgeSrc, "createTransactionFromOffer")
    const order = (body: string): boolean => {
      const iInsert = body.search(/\.from\(\s*["']transactions["']\s*\)\s*\.insert\(/)
      const iReplay = body.indexOf("if (replayed) return replayed")
      const iMove = body.indexOf("moveListingUnderContract(")
      return iInsert > 0 && iReplay > iInsert && iMove > iReplay && /return\s*\{[\s\S]{0,400}?\blistingMove\b/.test(body.slice(iMove))
    }
    check("YD1 POSITIVE CONTROL: the ordering rule refuses a move placed before the deal's INSERT",
      !order(`export async function createTransactionFromOffer(p) { await moveListingUnderContract(s, {}); const { data } = await s.from("transactions").insert({}); if (replayed) return replayed; return { success: true, listingMove } }`)
      && order(`export async function createTransactionFromOffer(p) { const { data } = await s.from("transactions").insert({}); if (replayed) return replayed; const listingMove = await moveListingUnderContract(s, {}); return { success: true, listingMove } }`))
    check("YD1 NEGATIVE (red at start: the bridge never touched the listing) — createTransactionFromOffer moves the listing through moveListingUnderContract AFTER the deal's INSERT and its replay return, and returns the outcome",
      !!create && order(create), { found: !!create, moveAt: create.indexOf("moveListingUnderContract(") })

    // Every product door that turns an offer into a deal (derived: every caller of createTransactionFromOffer in app/ lib/).
    const product = [...walk("app"), ...walk("lib")].filter((p) => /\.tsx?$/.test(p))
    const callers = product.filter((p) => p !== "lib/transactions/offer-bridge.ts" && /createTransactionFromOffer\s*\(/.test(code(p)))
    const gate = fnBody(code("app/actions/buyer-offer/submit-to-compliance.ts"), "submitOfferToCompliance")
    check("YD1 POSITIVE CONTROL: the doors are found — the compliance gate, the conditional accept, the converter and acceptOffer all call the bridge",
      ["app/actions/buyer-offer/submit-to-compliance.ts", "lib/kernel/transactions.ts", "app/actions/buyer-offer/convert-to-transaction.ts", "app/actions/seller-offers.ts"].every((f) => callers.includes(f)), callers)
    check("YD1 NEGATIVE (red at start) — the gate door (submitOfferToCompliance) reaches the mover through the bridge, names who made the deal, and RETURNS the listing's move to its caller",
      /createTransactionFromOffer\(\{[\s\S]*?actorUserId:\s*userId[\s\S]*?\}\)/.test(gate) && /listing_move:\s*["']listingMove["']\s+in\s+result\s*\?\s*result\.listingMove/.test(gate), gate ? "gate found" : "gate absent")

    const bare = (p: string): number => bareListingMoves(code(p))
    check("YD1 POSITIVE CONTROL: the bare-move finder counts a planted acceptOffer-style call, and not a transaction's own UNDER_CONTRACT event",
      bareListingMoves(`await transitionLifecycle({ brokerageId, entityType: "listing_stage_machine", entityId: listingId, fromState: "", toState: "UNDER_CONTRACT", actorUserId: a, eventType: "UNDER_CONTRACT" })`) === 1
      && bareListingMoves(`await transitionLifecycle({ brokerageId, entityType: "transaction", entityId: t, fromState: "offer_accepted", toState: "UNDER_CONTRACT", actorUserId: "", eventType: "contract_date.set" })`) === 0)
    const moverFiles = product.filter((p) => bare(p) > 0).map((p) => `${p}×${bare(p)}`)
    const mover = fnBody(bridgeSrc, "moveListingUnderContract")
    check("YD1 NEGATIVE (red at start: acceptOffer moved the listing twice by itself, unread) — ONE survivor moves a listing to UNDER_CONTRACT for a deal: the mover (through its transition seam, transitionLifecycle by default); beside it only the listing-only recorder markUnderContract — no door does it on its own",
      JSON.stringify(moverFiles.sort()) === JSON.stringify(["app/actions/seller-listing/execution-engine.ts×1"])
        && /transition:\s*typeof transitionLifecycle\s*=\s*transitionLifecycle/.test(mover) && /entityType:\s*"listing_stage_machine"/.test(mover) && /toState:\s*"UNDER_CONTRACT"/.test(mover),
      { moverFiles, mover: !!mover })
    const so = code("app/actions/seller-offers.ts")
    const accept = fnBody(so, "acceptOffer")
    const confirms = (accept.match(/moveListingUnderContract\(supabase,/g) ?? []).length
    check("YD1 NEGATIVE (red at start) — the other door, acceptOffer, confirms through the SAME mover on both of its paths and reads the outcome (a listing that did not move is said)",
      confirms === 2 && (accept.match(/"error" in listingMove/g) ?? []).length === 2, { confirms })

    // RUN — the real transitionLifecycle on an in-memory tenant.
    const A = uuid(1), B = uuid(2), LA = uuid(3), LB = uuid(4), OFFER = uuid(5), DEAL = uuid(6), AGENT_USER = uuid(7)
    const world = (): MemClient => memSupabase({
      listings: [
        { id: LA, brokerage_id: A, status: "active", lifecycle_stage: "MLS_ACTIVE", deleted_at: null },
        { id: LB, brokerage_id: B, status: "active", lifecycle_stage: "MLS_ACTIVE", deleted_at: null },
      ],
      lifecycle_events: [],
    }, { uuidIds: true })
    G.__YD.world = world
    G.__YD.ids = { A, B, LA, LB, OFFER, DEAL, AGENT_USER }
    const db = world(); G.__YD.db = db; G.__YD.fanout = []
    const r = move ? await captured(() => move(db, { brokerageId: A, listingId: LA, offerId: OFFER, transactionId: DEAL, actorUserId: AGENT_USER, via: "offer_bridge" })) : { value: { __threw: String(BRIDGE.__err ?? "moveListingUnderContract absent") }, errors: [] }
    const rowA = db.tables.listings.find((x: Row) => x.id === LA) ?? {}
    const ev = db.tables.lifecycle_events ?? []
    check("YD1 POSITIVE CONTROL: the status the stage machine writes at UNDER_CONTRACT is 'pending' (statusForStage — what markUnderContract and acceptOffer's move write; the IDX importer's value for an MLS \"Active Under Contract\")", PENDING === "pending", PENDING)
    check("YD1 NEGATIVE (RUN; red at start) — a deal on tenant A's active listing moves it: outcome 'moved', the row now reads status 'pending' at stage UNDER_CONTRACT, one lifecycle event naming the offer, the deal and who made it, one CONTRACT_SIGNED fan-out",
      (r.value as any)?.outcome === "moved" && rowA.status === PENDING && rowA.lifecycle_stage === "UNDER_CONTRACT" && ev.length === 1
        && ev[0].event_type === "lifecycle.UNDER_CONTRACT" && ev[0].metadata?.winning_offer_id === OFFER && ev[0].metadata?.transaction_id === DEAL && ev[0].actor_user_id === AGENT_USER
        && G.__YD.fanout.length === 1 && G.__YD.fanout[0]?.event === "contract_signed",
      { r: r.value, row: rowA, events: ev.length, fanout: G.__YD.fanout.map((f: Row) => f.event) })
  }

  // ═══ YD2 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YD2 · another tenant's listing is never written")
  {
    const { A, LB, OFFER, DEAL } = G.__YD.ids
    const db = G.__YD.world(); G.__YD.db = db; G.__YD.fanout = []
    const r = move ? await captured(() => move(db, { brokerageId: A, listingId: LB, offerId: OFFER, transactionId: DEAL, via: "offer_bridge" })) : { value: { __threw: "moveListingUnderContract absent" }, errors: [] }
    const rowB = db.tables.listings.find((x: Row) => x.id === LB) ?? {}
    check("YD2 NEGATIVE (RUN; red at start) — tenant A's deal naming tenant B's listing: outcome 'not_found' in words, B's row unchanged (active, MLS_ACTIVE), no write, no event, no fan-out",
      (r.value as any)?.outcome === "not_found" && /no listing in the deal's brokerage/.test(String((r.value as any)?.error)) && rowB.status === "active" && rowB.lifecycle_stage === "MLS_ACTIVE"
        && db.writes.filter((w: Row) => w.matched > 0).length === 0 && G.__YD.fanout.length === 0,
      { r: r.value, rowB, writes: db.writes.length })
    check("YD2 NEGATIVE (RUN) — the refusal is said where it happens (logged), never silent", r.errors.some((l) => /NOT moved under contract \(not_found\)/.test(l)), r.errors)
  }

  // ═══ YD3 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YD3 · a write that matched no row is reported; so are a refused read and a throw; no listing is not an error")
  {
    const { A, LA, OFFER, DEAL } = G.__YD.ids
    // (a) the read sees the listing, the UPDATE matches no row — what row security or a concurrent move looks like (§3).
    const base: MemClient = G.__YD.world()
    const zeroRow: any = new Proxy(base as any, {
      get: (t: any, k: string | symbol) => (k === "from" ? (tb: string) => {
        const b = t.from(tb)
        return tb !== "listings" ? b : new Proxy(b, { get: (bt: any, bk: string | symbol) => (bk === "update" ? (p: Row) => bt.update(p).eq("id", "__no_such_row__") : (typeof bt[bk] === "function" ? bt[bk].bind(bt) : bt[bk])) })
      } : t[k]),
    })
    G.__YD.db = zeroRow; G.__YD.fanout = []
    const z = move ? await captured(() => move(zeroRow, { brokerageId: A, listingId: LA, offerId: OFFER, transactionId: DEAL, via: "offer_bridge" })) : { value: { __threw: "absent" }, errors: [] }
    check("YD3 NEGATIVE (RUN; red at start) — the stage UPDATE matched NO row: outcome 'refused' with the stage machine's words, no event written, nothing fanned out, and it is logged",
      (z.value as any)?.outcome === "refused" && /not changed/.test(String((z.value as any)?.error)) && (base.tables.lifecycle_events ?? []).length === 0 && G.__YD.fanout.length === 0
        && z.errors.some((l) => /NOT moved under contract \(refused\)/.test(l)),
      { z: z.value, events: (base.tables.lifecycle_events ?? []).length, errors: z.errors.slice(0, 3) })
    // (b) a refused read
    const refused = memSupabase({ listings: [{ id: LA, brokerage_id: A, status: "active", lifecycle_stage: "MLS_ACTIVE" }], lifecycle_events: [] }, { refuse: { listings: "permission denied for table listings" } })
    const rr = move ? await captured(() => move(refused, { brokerageId: A, listingId: LA, offerId: OFFER, transactionId: DEAL, via: "offer_bridge" })) : { value: { __threw: "absent" }, errors: [] }
    check("YD3 NEGATIVE (RUN; red at start) — a refused read is 'refused' with the database's words, never 'not found' and never a move",
      (rr.value as any)?.outcome === "refused" && /could not be read: .*permission denied/.test(String((rr.value as any)?.error)) && (refused.tables.lifecycle_events ?? []).length === 0, rr.value)
    // (c) a throw inside the move never escapes into the made deal
    const thrown = G.__YD.world()
    const tt = move ? await captured(() => move(thrown, { brokerageId: A, listingId: LA, offerId: OFFER, transactionId: DEAL, via: "offer_bridge" }, async () => { throw new Error("planted throw") })) : { value: { __threw: "absent" }, errors: [] }
    check("YD3 NEGATIVE (RUN; red at start) — a throw in the move comes back as 'refused' with its words; the deal's caller is never thrown at",
      (tt.value as any)?.outcome === "refused" && /planted throw/.test(String((tt.value as any)?.error)), tt.value)
    // (d) no listing on the deal
    const none = G.__YD.world()
    const nn = move ? await captured(() => move(none, { brokerageId: A, listingId: null, offerId: OFFER, transactionId: DEAL, via: "offer_bridge" })) : { value: { __threw: "absent" }, errors: [] }
    check("YD3 NEGATIVE (RUN; red at start) — a deal with no listing (an outside property) is 'no_listing': not an error, nothing read or written, nothing logged",
      (nn.value as any)?.outcome === "no_listing" && none.writes.length === 0 && nn.errors.length === 0, { nn: nn.value, errors: nn.errors })
    // (e) the second door: already under contract
    const twice = G.__YD.world(); G.__YD.fanout = []
    twice.tables.listings.find((x: Row) => x.id === LA)!.status = "pending"
    twice.tables.listings.find((x: Row) => x.id === LA)!.lifecycle_stage = "UNDER_CONTRACT"
    const tw = move ? await captured(() => move(twice, { brokerageId: A, listingId: LA, offerId: OFFER, transactionId: DEAL, via: "accept_offer" })) : { value: { __threw: "absent" }, errors: [] }
    check("YD3 NEGATIVE (RUN; red at start) — a listing already under contract (acceptOffer confirming after the gate moved it) is 'already': no write, no second event, no second CONTRACT_SIGNED",
      (tw.value as any)?.outcome === "already" && twice.writes.filter((w: Row) => w.matched > 0).length === 0 && (twice.tables.lifecycle_events ?? []).length === 0 && G.__YD.fanout.length === 0, { tw: tw.value, writes: twice.writes.length })
  }

  // ═══ YD4 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YD4 · the public listing page never offers a home under contract as available")
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__YD.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const CC = await load("lib/kernel/compliance/consent-component.ts")
  const LABEL = String(CC.CONSENT_COUNSEL_REVIEW_LABEL ?? "")
  const brokerageRow = { id: "b1", name: "Larkhaven Realty", phone: "(850) 555-0142", email: "hello@larkhaven.example", logo_url: null, primary_color: "#1d4ed8", slug: "larkhaven", widget_enabled: false, status: "active", deleted_at: null }
  const LP = await load("app/listings/[listingId]/page.tsx")
  const listingPage = async (status: string, metadata: Record<string, unknown> = {}, transactions: Row[] = []): Promise<string> => {
    const row = { id: uuid(9), address: "231 Old Ferry Road", city: "Port Wren", state: "FL", zip: "34203", list_price: 612000, bedrooms: 4, bathrooms: 3, sqft: 2410, description: "A home.", property_type: "single_family", year_built: 2004, mls_number: "PW9", status, agent_id: null, brokerage_id: "b1", go_live_date: null, deleted_at: null, metadata }
    G.__YD.db = pageDb({ listings: [row], listing_media: [], brokerages: [brokerageRow], transactions })
    if (!fn(LP, "default")) return `NOT RENDERED ${LP?.__err ?? ""}`
    const el = await captured(() => LP.default({ params: Promise.resolve({ listingId: uuid(9) }), searchParams: Promise.resolve({}) }))
    return el.value && !(el.value as any).__threw ? render(el.value) : `NOT RENDERED ${(el.value as any)?.__threw ?? ""}`
  }
  const active = await listingPage("active"), pending = await listingPage("pending")
  const ldOf = (html: string): string => [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => decode(m[1])).join("\n")
  const OUTSIDE = "I'm a real estate agent representing a buyer"
  check("YD4 POSITIVE CONTROL: an ACTIVE listing offers the showing — the header link, the hero link, the card's request and its form, the outside-agent form — and its schema.org Offer claims InStock",
    (visible(active).match(/Request a showing/g) ?? []).length >= 3 && /Request a showing to see it in person/.test(visible(active)) && active.includes('id="showing-date"') && visible(active).includes(OUTSIDE) && /schema\.org\/InStock/.test(ldOf(active)),
    visible(active).slice(0, 300))
  check("YD4 NEGATIVE (rendered; red at start) — a listing UNDER CONTRACT offers no showing anywhere: no \"Request a showing\" (header, hero, card), no showing form, no outside-agent showing form, no \"Book a private tour\"",
    !pending.startsWith("NOT RENDERED") && !/Request a showing|Book a private tour/i.test(visible(pending)) && !pending.includes('id="showing-date"') && !visible(pending).includes(OUTSIDE),
    pending.startsWith("NOT RENDERED") ? pending.slice(0, 300) : visible(pending).match(/.{0,60}(Request a showing|Book a private tour|representing a buyer).{0,60}/i)?.[0])
  // RULE MOVED BY THE OWNER (owner, 2026-12-29, typed into the Pilot A lane, verbatim "active under contract does not mean that the property is still being shown or accepting back up offers. it means that there are contigecies that need to be cleared first"): a backup offer is invited only on the seller's recorded yes while a
  // contingency is open. The control keeps both halves: invited with the yes, not invited without it.
  const invited = await listingPage("pending", { backup_offers: { accepting: true } }, [{ id: uuid(7), listing_id: uuid(9), brokerage_id: "b1", status: "under_contract", deleted_at: null, created_at: "2026-12-01", inspection_period_days: 10, inspection_deadline: "2027-01-10" }])
  check("YD4 NEGATIVE (rendered; red at start) — it offers the question through the inquiry door (header link and card), adds \"Ask about backup offers\" only on the seller's recorded yes, and the inquiry form is the one on the page",
    (visible(pending).match(/Ask about this home/g) ?? []).length >= 2 && !visible(pending).includes("Ask about backup offers") && visible(invited).includes("Ask about backup offers") && pending.includes('id="info-message"') && visible(pending).includes("This home is under contract"),
    visible(pending).slice(0, 400))
  check("YD4 NEGATIVE (rendered; red at start) — its schema.org Offer keeps the price and makes no InStock claim",
    /"price":\s*612000/.test(ldOf(pending)) && !/InStock/.test(ldOf(pending)), ldOf(pending).slice(0, 300))
  const consentAt = pending.indexOf("data-consent-component=")
  check("YD4 POSITIVE (OWNER-held, unchanged) — the inquiry's consent block is on the under-contract page with the counsel label and the Terms link",
    consentAt > 0 && !!LABEL && visible(pending).includes(LABEL) && /data-terms-link/.test(pending), { consentAt, label: LABEL })
  const IF = await load("app/listings/[listingId]/public-info-form.tsx")
  const plain = fn(IF, "PublicInfoForm") ? render(h(IF.PublicInfoForm, { listingId: uuid(9) })) : "", backup = fn(IF, "PublicInfoForm") ? render(h(IF.PublicInfoForm, { listingId: uuid(9), backupOffer: true })) : ""
  const textarea = (html: string): string => /<textarea\b[^>]*id="info-message"[^>]*>([\s\S]*?)<\/textarea>/.exec(html)?.[1] ?? "∅"
  check("YD4 POSITIVE CONTROL: a plain question starts empty (unchanged)", textarea(plain) === "", textarea(plain))
  check("YD4 NEGATIVE (red at start) — \"Ask about backup offers\" starts the message with that request, so the agent knows what is asked",
    /backup offer/i.test(decode(textarea(backup))), textarea(backup))
  const P = await load("app/p/[agentSlug]/page.tsx")
  G.__YD.db = pageDb({
    agents: [{ id: "a1", public_slug: "jordan-reyes", user_id: "u1", brokerage_id: "b1", license_number: null, license_state: null, photo_url: null, bio: null, specializations: null, years_experience: 4, phone_mobile: null, phone_office: null, total_sales_lifetime: null }],
    users: [{ id: "u1", first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example", phone: null }], brokerages: [brokerageRow], agent_reviews: [],
    listings: [
      { id: uuid(6), agent_id: "a1", address: "9 Osprey Lane", city: "Port Wren", state: "FL", list_price: 389000, bedrooms: 2, bathrooms: 2, sqft: 1320, status: "active", deleted_at: null, primary_photo_url: null },
      { id: uuid(8), agent_id: "a1", address: "120 Marsh Hawk Lane", city: "Port Wren", state: "FL", list_price: 405000, bedrooms: 3, bathrooms: 3, sqft: 1680, status: "pending", deleted_at: null, primary_photo_url: null },
    ],
  })
  const ag = fn(P, "default") ? await captured(() => P.default({ params: Promise.resolve({ agentSlug: "jordan-reyes" }) })) : { value: null, errors: [] }
  const agHtml = ag.value && !(ag.value as any).__threw ? render(ag.value) : ""
  // PIN MOVED (wave 159 round QZ, lane YI — owner ruling 2026-12-26: an agent's page shows active, under-contract AND sold homes,
  // its track record): the pin read "the home under contract is nowhere on the page". The RULE it guarded is that a home under
  // contract is never presented among the homes for sale — so it now reads the ACTIVE band, and the home under contract sits in
  // its own band (lane YI's guard, YI3, judges that band's words and that no band offers a showing).
  const activeBand = ((): string => { const at = agHtml.indexOf('data-agent-home-band="active"'); if (at < 0) return visible(agHtml); const end = agHtml.indexOf("data-agent-home-band=", at + 30); return visible(agHtml.slice(at, end < 0 ? undefined : end)) })()
  check("YD4 POSITIVE CONTROL (holds at start too) — the agent page's \"Active Listings\" shows the active home and not the one under contract (it reads status 'active')",
    activeBand.includes("9 Osprey Lane") && !activeBand.includes("120 Marsh Hawk Lane") && activeBand.includes("Active Listings (1)"), activeBand.slice(0, 200))
  check("YD4 REGRESSION CONTROL (PIN MOVED, lane YI) — the home under contract is on the page in its OWN band, never among the active homes",
    !agHtml.includes('data-agent-home-band="active"') || (visible(agHtml).includes("120 Marsh Hawk Lane") && !activeBand.includes("120 Marsh Hawk Lane")), activeBand.slice(0, 200))

  // ═══ YD5 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YD5 · the label follows what the deal records")
  {
    check("YD5 POSITIVE CONTROL: the writer finder flags a planted update payload, a quoted key and a SQL assignment — and none of the live readers' shapes",
      contingencyWriters([{ path: "a.ts", text: `await s.from("transactions").update({ inspection_contingency_removed_at: now }).eq("id", t)` }]).length === 1
      && contingencyWriters([{ path: "b.ts", text: `const patch = { "financing_contingency_removed_at": new Date().toISOString() }` }]).length === 1
      && contingencyWriters([{ path: "c.sql", text: `UPDATE public.transactions SET appraisal_contingency_removed_at = now() WHERE id = $1;` }]).length === 1
      && contingencyWriters([{ path: "d.ts", text: [
        `{ kind: "inspection", date: t.inspection_deadline, covered: !!t.inspection_contingency_removed_at },`,
        `interface X { inspection_contingency_removed_at: string | null; appraisal_contingency_removed_at?: string | null }`,
        `{ type: "inspection", deadlineKey: "inspection_deadline", removedKey: "inspection_contingency_removed_at" },`,
        `.select("id, inspection_contingency_removed_at, appraisal_contingency_removed_at")`,
        `inspectionContingencyRemovedAt: t.inspection_contingency_removed_at,`,
      ].join("\n") }, { path: "e.sql", text: "ALTER TABLE transactions ADD COLUMN IF NOT EXISTS inspection_contingency_removed_at timestamptz;" }]).length === 0)
    const corpus = [...walk("app"), ...walk("lib"), ...walk("supabase/migrations")].map((p) => ({ path: p, text: raw(p) })).filter((f) => CONTINGENCY_COLS.some((c) => f.text.includes(c)))
    const writers = contingencyWriters(corpus)
    console.log(`  · contingency-removal columns: named in ${corpus.length} files; written by ${writers.length}${writers.length ? `: ${writers.join(", ")}` : ""}`)
    // PIN MOVED (wave 159 round QZ, lane YI): this read "NO writer, so every surface says Under Contract" — a waypoint (§2): it
    // said itself it would go red the day a writer appeared, until the owner's two-word rule was adopted. Lane YI built the writer
    // (lib/transactions/contingency-deadlines.ts recordContingencyRemoval — a COMPUTED key, `{ [spec.removedAt]: … }`, which
    // the object-key finder above cannot see: YD's published blind spot) and the rule (underContractLabel). The RULE this kept is
    // unchanged and still asserted here: a pending listing whose deal records NOTHING reads "Under Contract" on every public and
    // seller surface — never "Pending", never "Active Under Contract". The rule's other two words are YI2 / YI3 in
    // scripts/wave159-yi-guard.ts. The seller activity card's own label map is gone (one vocabulary — it reads the status card's).
    const computedWriter = (files: Array<{ path: string; text: string }>): string[] => files.filter((f) => !f.path.endsWith(".sql") && CONTINGENCY_COLS.some((c) => f.text.includes(c)) && /\.update\(\s*\{\s*\[[^\]]+\]\s*:/.test(stripComments(f.text))).map((f) => f.path)
    check("YD5 POSITIVE CONTROL (PIN MOVED, lane YI): the computed-key finder flags a planted `.update({ [spec.removedAt]: … })` in a file naming the column, and not a literal-key one",
      computedWriter([{ path: "w.ts", text: `const c = "inspection_contingency_removed_at"; await s.from("transactions").update({ [c]: now })` }]).length === 1 && computedWriter([{ path: "v.ts", text: `s.update({ inspection_contingency_removed_at: now })` }]).length === 0)
    const allWriters = [...new Set([...writers, ...computedWriter(corpus)])]
    console.log(`  · with the computed-key finder: written by ${allWriters.length}${allWriters.length ? `: ${allWriters.join(", ")}` : ""}`)
    const SCP = await load("lib/portal/seller-context-presentation.ts")
    const sellerPending = fn(SCP, "sellerStageLabel") ? String(SCP.sellerStageLabel("pending", null)) : String(SCP.LISTING_STATUS_CONFIG?.pending?.label ?? "")
    const AC = await load("app/portal/[contactId]/components/seller-mode/listing-activity-card.tsx")
    const acHtml = fn(AC, "ListingActivityCard") ? render(h(AC.ListingActivityCard, { contactId: "c1", listingStatus: "pending", showingsThisWeek: 0, totalShowings: 0, totalViews: 0, photoCount: 0, isPublished: false, launchDate: null })) : ""
    const activityPending = decode(/<span\b[^>]*data-slot="badge"[^>]*>([^<]*)<\/span>/.exec(acHtml)?.[1] ?? /<(?:span|div)\b[^>]*class="[^"]*inline-flex[^"]*"[^>]*>([^<]*)<\/(?:span|div)>/.exec(acHtml)?.[1] ?? "").trim()
    const badge = /<span\b[^>]*data-listing-status=""[^>]*>([^<]*)<\/span>/.exec(pending)?.[1] ?? /<span class="inline-block text-xs font-semibold px-2\.5 py-0\.5 rounded-full border mb-2[^"]*">([^<]*)<\/span>/.exec(pending)?.[1] ?? ""
    const labels = { publicListing: decode(badge).trim(), sellerPortal: sellerPending, sellerActivityCard: activityPending }
    check(`YD5 NEGATIVE (red at start: the seller portal said "Pending") — a pending listing whose deal records nothing reads "Under Contract" on every public and seller surface (${allWriters.length} writers of the removal columns)`,
      Object.values(labels).every((l) => l === "Under Contract"), JSON.stringify(labels))
    check("YD5 REGRESSION CONTROL (PIN MOVED, lane YI) — the writer exists and the words come from the ONE rule, so \"Pending\" / \"Active Under Contract\" follow a deal that records them",
      allWriters.includes("lib/transactions/contingency-deadlines.ts") && /\bunderContractLabel\s*\(/.test(code("app/listings/[listingId]/page.tsx")) && /\bunderContractLabel\s*\(/.test(code("lib/portal/resolve-seller-context.ts")), allWriters.join(", "))
  }

  // ═══ YD7 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YD7 · the seller's vendor card reads every pre-market status the lifecycle writes as pre-market")
  {
    const PF = await load("app/components/features/portal/portal-facts.ts")
    const team = fn(PF, "sellerVendorTeam")
    const sfs = fn(SYNC, "statusForStage")
    const vendors = [{ name: "Stager", category: "stager" }, { name: "Lender", category: "lender" }]
    const stageOf = (status: string): string => (team ? String(team(status, vendors)?.stage) : `absent ${PF?.__err ?? ""}`)
    const before = sfs ? ["LISTING_AGREEMENT_SIGNED", "COMING_SOON_ACTIVE"].map((st) => String(sfs(st))) : []
    const onMarket = sfs ? ["MLS_ACTIVE", "UNDER_CONTRACT", "CLOSED"].map((st) => String(sfs(st))) : []
    check("YD7 POSITIVE CONTROL (holds at start) — the statuses are derived (listing_signed, coming_soon before the market; active, pending, sold on it), and a home on the market reads \"sale\" with every pro kept",
      JSON.stringify(before) === JSON.stringify(["listing_signed", "coming_soon"]) && JSON.stringify(onMarket) === JSON.stringify(["active", "pending", "sold"])
        && onMarket.every((st) => stageOf(st) === "sale") && stageOf("coming_soon") === "prep" && (team ? team("active", vendors).vendors.length === 2 : false),
      { before, onMarket, stages: onMarket.map(stageOf) })
    check("YD7 NEGATIVE (red at start: listing_signed read as \"on the market\") — every status the lifecycle writes before MLS_ACTIVE reads \"prep\", and the prep team leaves the lender for later",
      before.length === 2 && before.every((st) => stageOf(st) === "prep") && (team ? team(before[0], vendors).vendors.map((v: { name: string }) => v.name).join() === "Stager" : false),
      before.map((st) => `${st}→${stageOf(st)}`))
  }

  // ═══ YD6 ══════════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("YD6 · this guard runs in the chain")
  const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })() as { scripts?: Record<string, string> }
  const once = (c: string): boolean => c.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, "")).filter((x) => x === "test:wave159-yd").length === 1
  check("YD6 POSITIVE CONTROL: the rule refuses a missing or doubled step", !once("npm run test:wave159-xg") && !once("npm run test:wave159-yd && npm run test:wave159-yd") && once("npm run test:wave159-yd"))
  check("YD6 NEGATIVE (red at start) — test:wave159-yd runs this file, and the chain runs it exactly once",
    /tsx scripts\/wave159-yd-guard\.ts/.test(pkg.scripts?.["test:wave159-yd"] ?? "") && once(pkg.scripts?.guard ?? ""))

  console.log(`\nWAVE159-YD: ${passed} passed, ${failed} failed`)
  process.exit(failed ? 1 : 0)
}

// ── the page reads' fake client (lane YB's harness): whole rows, the filters these pages use, an exact count before the limit ─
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
