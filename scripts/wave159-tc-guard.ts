#!/usr/bin/env tsx
/**
 * scripts/wave159-tc-guard.ts (npm run test:wave159-tc) — WAVE 159 · ROUND QZ · SCREEN PASS 6 · LANE TC.
 * Listings, Videos, Financials (the brokerage books) and Compliance: the defects the independent reviewer saw on the after-p5
 * captures, each proven gone by DRIVING the product's own modules (the listings page awaited and rendered with
 * react-dom/server on the in-memory supabase client, the YouTube status action called, the client components rendered, the
 * pure folds called) and, where a page is too wide to mount here, by reading its comment-stripped source.
 *
 *   L1 a listing UNDER CONTRACT leads with "Open the deal" (primary); an offer still open on it is a BACKUP offer and says so,
 *      as the secondary action — it read "Review 1 offer" as the primary beside a contract price and a closing date.
 *   L2 with AI off the Market Intelligence card is ONE sentence naming both tools and who turns them on — no disabled buttons.
 *   L3 the toolbar's AI-off notice keeps its sparkle inline, top-aligned left of the wrapped text (no wrapping flex row).
 *   L4 the status picker is labelled "Change status", so it no longer reads as a second "Active" beside the badge.
 *   V1 "Send approved videos to YouTube" reads FINISHED videos from the queue's own reader behind the queue's own gate
 *      (youtubeQueueStatusAction), not the approved-SCRIPT count: an approved script with no video → disabled, "Film your
 *      approved script first"; a viewer the queue would refuse is not offered it; a refused read is said.
 *   V2 the tiles say they count scripts, and an approved script card offers "Film this script".
 *   F1 the banner's figure is named "Company dollar MTD" (it is), not "MTD Revenue".
 *   F2 "Where December's money went" starts from GCI: agent payouts 70 %, company dollar (before expenses) 30 % — not "Agent
 *      Splits 100%"; its labels are a list (no in-ring labels cut at 390).
 *   F3 the margin card's last line says what it subtracted ("…before operating expenses"); its trend is a sentence, not "+0.0%".
 *   F4 no cap on file → one line and "Set caps" (not "$0 of $0 potential"); one action → the banner carries it and lands on it.
 *   F5 the books' three charts show a tooltip only while engaged (recharts 3 opened one on focus and never closed it).
 *   F6 the books stack sits under five headings with a jump row.
 *   C1 the compliance page's visible name is the header bar's (h1 for screen readers); no brokerage name twice below lg.
 *   C2 a quiet day says "nothing" once per subject: no "Nothing new in today's brief…" under a "Quiet day — …" headline; the
 *      "Nothing to report yet" card folds into the banner and still states every measurement.
 *   C3 the brief's counts are plain words and sit in as many columns as there are counts.
 * Every NEGATIVE is red on the base tree; every one has a POSITIVE CONTROL that is green on both.
 *
 * Red at base:  W159TC_ROOT=<base-qz6> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tc-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-tc-guard.ts   (no --conditions=react-server:
 *               react-dom/server refuses to load under it — "react-dom/server is not supported in React Server Components")
 * Last lines:   N passed, M failed · WAVE159_TC_PASS | WAVE159_TC_FAIL · BLIND SPOTS
 *
 * SIMULATED: no live database, no row security, no browser. Stubbed with registerHooks (counted, never a product edit):
 * server-only, next/cache, next/headers, next/link, next/navigation; SEAMS (every export answers through G.__Q.over) for the
 * session and service clients, requireAuth, resolveUserTeam and getAgentContext; every app/actions module but the one under
 * test is a stub answering G.__Q.act; the listings page's wizard button, CMA sheet and CMA scan button are MARKERS. Writes
 * nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159TC_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (the wave159-sc-guard harness, verbatim in shape) ──────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Q = { React: null as any, act: {} as Record<string, (...a: any[]) => any>, over: {} as Record<string, (...a: any[]) => any> }
G.__Q.seam = (file: string, name: string) => {
  const f = (...a: any[]) => { const o = G.__Q.over[`${file}#${name}`]; return o ? o(...a) : undefined }
  return new Proxy(f, { get: (t: any, k: any) => (typeof k === "symbol" || k in t ? Reflect.get(t, k) : String(k)) })
}
const S = "globalThis.__Q"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('REDIRECT ' + u) }; export function notFound(){ throw new Error('NOT_FOUND') }",
}
function exportNames(file: string | URL): string[] {
  const src = stripComments(readFileSync(file, "utf8"))
  const names = new Set<string>()
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) {
    for (const part of m[1].split(",")) {
      const p = part.trim()
      if (!p || /^type\s/.test(p)) continue
      names.add((p.split(/\s+as\s+/)[1] ?? p).trim())
    }
  }
  return [...names].filter((n) => n && n !== "default")
}
const actionStub = (file: string | URL) => exportNames(file).map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return f ? f(...a) : ({ ok: false, success: false, error: "guard stub" }) }`).join("\n") || "export {}"
const SEAMS = ["lib/supabase/server.ts", "lib/supabase/service.ts", "lib/kernel/api-auth.ts", "lib/kernel/resolve-user-team.ts", "lib/identity/get-agent-context.ts"]
const seamStub = (rel: string, file: string | URL) => exportNames(file).map((n) => `export const ${n} = ${S}.seam(${JSON.stringify(rel)}, ${JSON.stringify(n)})`).join("\n") || "export {}"
const marker = (name: string) => `export function ${name}(p) { const R = ${S}.React; return R.createElement('div', { 'data-stub': '${name}' }) }`
const MARKER_FILES: Record<string, string> = {
  "app/dashboard/listings/listings-new-button.tsx": "ListingsNewButton",
  "app/components/dashboard/listings/cma-history-sheet.tsx": "CmaHistorySheet",
  "app/components/dashboard/listings/mass-cma-button.tsx": "MassCMAButton",
}
/** The ONE action module driven for real (V1): every other app/actions module is a stub. */
const REAL_ACTIONS = new Set(["app/actions/youtube-backfill.ts"])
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
    const parent = String(ctx?.parentURL ?? "")
    if (parent.startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    for (const rel of SEAMS) if (path === realUrl(rel)) return { url: dataUrl(seamStub(rel, new URL(path))), shortCircuit: true }
    for (const [f, name] of Object.entries(MARKER_FILES)) if (path === realUrl(f)) return { url: dataUrl(marker(name)), shortCircuit: true }
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && ![...REAL_ACTIONS].some((f) => path === realUrl(f))) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()
/** Text a sighted person reads: the `sr-only` spans removed first. */
const seen = (html: string) => visible(html.replace(/<span class="sr-only">(?:[^<]|<(?!\/?span\b)|<span\b[^>]*>(?:[^<]|<(?!\/?span\b))*<\/span>)*<\/span>/g, " "))
async function quiet<T>(f: () => Promise<T>): Promise<T | { __threw: string }> {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l }
}
const fn = (m: any, n: string) => typeof m?.[n] === "function"

// ── the world ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const USER = uuid(0xa1), AGENT = uuid(0xb1), TENANT = uuid(0xc1), OTHER_TENANT = uuid(0xc2), LISTING = uuid(0xd1)
const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString()
const dayAhead = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
function client(tables: Record<string, Row[]>, refuse: Record<string, string> = {}, userType = "agent") {
  const c: any = memSupabase({
    users: [{ id: USER, first_name: "Jordan", last_name: "Reyes", brokerage_id: TENANT, user_type: userType }],
    agents: [{ id: AGENT, user_id: USER, brokerage_id: TENANT }],
    brokerages: [{ id: TENANT, name: "Larkhaven Realty Group", logo_url: null }],
    user_role_assignments: [],
    ...tables,
  }, { refuse })
  c.auth = { getUser: async () => ({ data: { user: { id: USER } }, error: null }) }
  return c
}
const DENIED = "permission denied for table"

async function main() {
  console.log(`wave159-tc-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__Q.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any) => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `THREW ${String((x as Error)?.message ?? x).slice(0, 300)}` } finally { console.error = e } }
  const useSession = (c: any) => { G.__Q.over["lib/supabase/server.ts#createClient"] = async () => c; G.__Q.over["lib/supabase/server.ts#createServerClient"] = async () => c }
  G.__Q.over["lib/kernel/resolve-user-team.ts#resolveUserTeam"] = async () => ({ teamId: null })
  const drivePage = async (Page: any, c: any) => {
    useSession(c)
    const el = await quiet(() => Promise.resolve(Page()))
    if (el && typeof el === "object" && "__threw" in (el as any)) return { html: `THREW ${(el as any).__threw}`, text: `THREW ${(el as any).__threw}` }
    const html = render(el)
    return { html, text: visible(html) }
  }
  /** The <a …> that opens `href`, and the <button …> inside it. */
  const linkButton = (html: string, href: string) => {
    const at = html.indexOf(`href="${href}"`)
    if (at < 0) return { a: "", button: "", text: "" }
    const open = html.lastIndexOf("<a", at), close = html.indexOf("</a>", at)
    const a = html.slice(open, close + 4)
    return { a, button: (a.match(/<button[^>]*>/) ?? [""])[0], text: visible(a) }
  }
  const PRIMARY = /bg-primary\b/, OUTLINE = /\bborder\b[^"]*bg-background|bg-background[^"]*\bborder\b/

  // ═══ L · LISTINGS ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("L · /dashboard/listings — the deal leads; a backup offer says so; AI-off is one sentence; the picker says what it does")
  const LP = await load("app/dashboard/listings/page.tsx")
  check("[load] the listings page loads from ROOT", fn(LP, "default"), LP.__err)
  const listing = (over: Row = {}): Row => ({ id: LISTING, agent_id: AGENT, address: "157 Tidewater Drive", city: "Port Wren", state: "FL", list_price: 450500, status: "active", lifecycle_stage: "UNDER_CONTRACT", bedrooms: 3, bathrooms: 2, sqft: 1840, created_at: daysAgo(60), stage_updated_at: daysAgo(10), showing_count: 0, deleted_at: null, primary_photo_url: null, ...over })
  const deal = (over: Row = {}): Row => ({ id: uuid(0x5001), listing_id: LISTING, agent_id: AGENT, buyer_agent_id: null, seller_agent_id: null, brokerage_id: TENANT, status: "under_contract", purchase_price: 446000, estimated_close_date: dayAhead(12), close_date: null, actual_close_date: null, contract_closing_date: null, deleted_at: null, created_at: daysAgo(4), ...over })
  const offer = (n: number): Row => ({ id: uuid(0x7000 + n), listing_id: LISTING, status: "submitted", offer_price: 441000 })
  if (fn(LP, "default")) {
    const escrow = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal()], offers: [offer(1)] }))
    const dealLink = linkButton(escrow.html, `/dashboard/transactions/${uuid(0x5001)}`)
    const offerLink = linkButton(escrow.html, `/dashboard/listings/${LISTING}/offers`)
    check("L1 NEGATIVE (red at base) — under contract with an offer still open: \"Open the deal\" is the PRIMARY action and the offer reads \"Review 1 backup offer\" (outline), never \"Review 1 offer\" as the primary beside a contract price",
      /Open the deal/.test(dealLink.text) && PRIMARY.test(dealLink.button) && /Review 1 backup offer/.test(offerLink.text) && !PRIMARY.test(offerLink.button) && OUTLINE.test(offerLink.button) && !/Review 1 offer\b/.test(escrow.text),
      { deal: dealLink.button.slice(0, 200), offer: offerLink.text, offerButton: offerLink.button.slice(0, 200) })
    const two = await drivePage(LP.default, client({ listings: [listing()], transactions: [deal()], offers: [offer(1), offer(2)] }))
    check("L1 NEGATIVE (red at base) — two open offers on the deal read \"Review 2 backup offers\"", /Review 2 backup offers/.test(two.text), two.text.slice(0, 400))
    check("L1 POSITIVE CONTROL — the deal still drives the row: its contract price ($446,000) and \"Open the deal\"", /\$446,000/.test(two.text) && /Open the deal/.test(two.text), two.text.slice(0, 400))
    const active = await drivePage(LP.default, client({ listings: [listing({ lifecycle_stage: "ACTIVE" })], transactions: [], offers: [offer(1)] }))
    const activeOffer = linkButton(active.html, `/dashboard/listings/${LISTING}/offers`)
    check("L1 POSITIVE CONTROL — an ACTIVE listing with an offer still leads with \"Review 1 offer\" (primary) — the finder sees the base wording",
      /Review 1 offer\b/.test(activeOffer.text) && PRIMARY.test(activeOffer.button) && !/backup/.test(active.text), activeOffer.button.slice(0, 200))

    // L2 — the Market Intelligence card, rendered inside the page (AI off: no AI_GATEWAY_API_KEY).
    const mi = (() => {
      const html = active.html, at = html.indexOf("Market Intelligence")
      if (at < 0) return ""
      const open = html.lastIndexOf('<div data-slot="card"', at), next = html.indexOf('<div data-slot="card"', at)
      return html.slice(open >= 0 ? open : at, next > at ? next : html.length)
    })()
    const buttons = (mi.match(/<button\b/g) ?? []).length
    check("L2 NEGATIVE (red at base) — with AI off the Market Intelligence card is ONE sentence naming BOTH tools and who turns them on, with no button at all (it held two that could never be pressed)",
      /Market predictions and underpriced-home scans are turned off for Larkhaven Realty Group — ask your broker to turn them on\./.test(visible(mi)) && buttons === 0, { buttons, text: visible(mi).slice(0, 300) })
    const MI = await load("app/components/dashboard/listings/market-intelligence-panel.tsx")
    if (fn(MI, "MarketIntelligencePanel")) {
      const on = render(h(MI.MarketIntelligencePanel, { city: "Port Wren", state: "FL", agentId: AGENT, aiConfigured: true }))
      check("L2 POSITIVE CONTROL — with AI on both buttons are there and live (\"Predict Market Shifts\" / \"Find underpriced homes\") — the finder counts buttons",
        (on.match(/<button\b/g) ?? []).length === 2 && !/disabled=""/.test(on) && /Find underpriced homes/.test(visible(on)), visible(on).slice(0, 200))
    } else check("[load] the Market Intelligence panel loads", false, MI.__err)
    const AE = await load("lib/ai/ai-error.ts")
    check("L2 POSITIVE CONTROL — the ONE AI-off notice still says it in the singular for one tool", fn(AE, "aiOffNotice") && AE.aiOffNotice("AI price analysis") === "AI price analysis is turned off for your brokerage — ask your broker to turn it on.", AE.__err)

    // L3 — the toolbar notice (layout, measured on the rendered markup).
    const off = (active.html.match(/<p class="[^"]*"[^>]*data-ai-off[^>]*>[\s\S]*?<\/p>/) ?? [""])[0]
    const offClass = (off.match(/class="([^"]*)"/) ?? ["", ""])[1]
    check("L3 NEGATIVE (red at base) — the AI-off notice is NOT a wrapping flex row (the sparkle sat alone above the text at 390): no flex-wrap, top-aligned, the sentence in one span beside the icon",
      off.length > 0 && !/flex-wrap/.test(offClass) && /items-start/.test(offClass) && /<\/svg><span class="min-w-0">AI price analysis is turned off/.test(off), off.slice(0, 300))
    check("L3 POSITIVE CONTROL — the finder flags the base row", /flex-wrap/.test("flex flex-wrap items-center gap-x-2 gap-y-1 self-center text-xs text-muted-foreground"))

    // L4 — the status picker, rendered for the ACTIVE listing (no deal → the picker shows).
    const trigger = (active.html.match(/<button[^>]*role="combobox"[^>]*>[\s\S]*?<\/button>/) ?? [""])[0]
    check("L4 NEGATIVE (red at base) — the picker beside the \"Active\" badge is labelled \"Change status\" (it read \"Active\" — a second status)",
      trigger.length > 0 && /^Change status\b/.test(seen(trigger)) && !/\bActive\b/.test(seen(trigger)), { seen: seen(trigger), trigger: trigger.slice(0, 300) })
    check("L4 POSITIVE CONTROL — under contract the row still shows no picker (its status follows the deal)", !/role="combobox"/.test(escrow.html))
  }

  // ═══ V · VIDEOS ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("V · /dashboard/videos/library — the YouTube queue waits for a FINISHED video; the tiles count scripts")
  const VH = await load("app/components/features/video/VideosDashboard.tsx")
  if (fn(VH, "VideoLibraryHeader") && fn(VH, "youtubeQueueGate")) {
    const ytButton = (html: string) => { const at = html.indexOf("Send approved videos to YouTube"); if (at < 0) return ""; const open = html.lastIndexOf("<button", at); return html.slice(open, html.indexOf(">", open) + 1) }
    const ready = (finished: number, notYet = finished) => ({ success: true, canQueue: true, finishedVideos: finished, notYetQueued: notYet })
    // approvedCount is the base tree's prop (1 approved SCRIPT); the branch reads approvedScripts + the queue's own status.
    const oneScript = render(h(VH.VideoLibraryHeader, { approvedCount: 1, approvedScripts: 1, queueStatus: ready(0), onCreate: () => {}, onQueueYouTube: () => {} }))
    check("V1 NEGATIVE (red at base) — one approved SCRIPT and no finished video: the queue button is disabled and says \"Film your approved script first\" (it stood enabled beside \"No AI video made yet\")",
      /\bdisabled=""/.test(ytButton(oneScript)) && /Film your approved script first/.test(visible(oneScript)), { button: ytButton(oneScript), text: visible(oneScript).slice(0, 300) })
    const g = (st: any, scripts: number) => VH.youtubeQueueGate(st, scripts)
    check("V1 NEGATIVE (red at base) — the gate: not answered → not drawn; refused → disabled and SAID; a viewer the queue refuses → not drawn; all already queued → disabled and said",
      g(undefined, 1)?.show === false && g({ success: false, error: "x" }, 1)?.disabled === true && /Couldn't check/.test(g({ success: false, error: "x" }, 1)?.hint ?? "")
        && g({ success: true, canQueue: false, finishedVideos: null, notYetQueued: null }, 1)?.show === false && g(ready(2, 0), 2)?.disabled === true && /already queued/.test(g(ready(2, 0), 2)?.hint ?? ""),
      [g(undefined, 1), g({ success: false, error: "x" }, 1), g({ success: true, canQueue: false }, 1), g(ready(2, 0), 2)])
    const two = render(h(VH.VideoLibraryHeader, { approvedCount: 2, approvedScripts: 2, queueStatus: ready(2), onCreate: () => {}, onQueueYouTube: () => {} }))
    check("V1 POSITIVE CONTROL — two finished approved videos: the button is enabled with no hint (the finder reads `disabled`)",
      ytButton(two).length > 0 && !/\sdisabled=""/.test(ytButton(two)) && !/first/.test(visible(two)), ytButton(two))
  } else check("[load] the video library header and its gate", false, VH.__err)

  const YB = await load("app/actions/youtube-backfill.ts")
  if (fn(YB, "youtubeQueueStatusAction")) {
    const proj = (id: number, over: Row = {}): Row => ({ id: uuid(id), brokerage_id: TENANT, agent_id: AGENT, video_type: "agent_intro", contact_id: null, learning_module_id: null, audience_type: null, usage_intent: null, approval_status: "approved", status: "completed", compliance_status: "passed", video_url: `https://cdn.example/${id}.mp4`, video_metadata: null, created_at: daysAgo(id % 7), ...over })
    const ask = async (userType: string, rows: Row[], refuse = false) => {
      G.__Q.over["lib/identity/get-agent-context.ts#getAgentContext"] = async () => ({ isAuthenticated: true, userId: USER, brokerageId: TENANT, agentId: AGENT, userType })
      useSession(client({}, {}, userType))
      G.__Q.over["lib/supabase/service.ts#createServiceClient"] = () => memSupabase({ ai_video_projects: rows }, { refuse: refuse ? { ai_video_projects: `${DENIED} ai_video_projects` } : {} })
      return quiet(() => YB.youtubeQueueStatusAction())
    }
    const scriptOnly = await ask("broker", [proj(0x101, { video_url: null, status: "draft" })]) as any
    check("V1 NEGATIVE (red at base) — the status read: an approved project with NO rendered file is not a finished video (0, not 1)",
      scriptOnly?.success === true && scriptOnly.canQueue === true && scriptOnly.finishedVideos === 0, scriptOnly)
    const mixed = await ask("broker", [proj(0x101, { video_url: null, status: "draft" }), proj(0x102), proj(0x103, { video_metadata: { youtube: { queued_social_post_id: "sp1" } } }), proj(0x104, { brokerage_id: OTHER_TENANT }), proj(0x105, { contact_id: uuid(0x9) })]) as any
    check("V1 POSITIVE CONTROL — two finished public videos of THIS brokerage (one already queued); another tenant's and a contact's video are not counted",
      mixed?.success === true && mixed.finishedVideos === 2 && mixed.notYetQueued === 1, mixed)
    const refused = await ask("broker", [proj(0x102)], true) as any
    check("V1 NEGATIVE (red at base) — a REFUSED read is an error the button says, never a 0", refused?.success === false && /Couldn't check/.test(String(refused?.error)), refused)
    const agent = await ask("agent", [proj(0x102)]) as any
    check("V1 NEGATIVE (red at base) — an agent (not on the tenant-admin roster the queue requires) is told canQueue false, and nothing is counted for them",
      agent?.success === true && agent.canQueue === false && agent.finishedVideos === null, agent)
  } else check("V1 NEGATIVE (red at base) — app/actions/youtube-backfill.ts exports youtubeQueueStatusAction (the queue's own reader behind its own gate)", false, YB.__err ?? "absent")
  check("V1 POSITIVE CONTROL — the queue's candidate read takes only rendered files (.not(\"video_url\", \"is\", null)) — the reader the button now asks",
    /\.not\("video_url", "is", null\)/.test(code("lib/video/youtube-publish.ts")))
  const lib = code("app/dashboard/videos/library/page.tsx")
  check("V1 NEGATIVE (red at base) — the library hands the header the queue's own status (youtubeQueueStatusAction), not the approved-script count alone",
    /youtubeQueueStatusAction\(\)/.test(lib) && /queueStatus=\{youtubeQueueStatus\}/.test(lib) && !/approvedCount=\{stats\.approved\}/.test(lib))
  const TILES = ["All scripts", "Approved scripts", "Scripts pending review", "Draft scripts"]
  check("V2 NEGATIVE (red at base) — the tiles say they count SCRIPTS (\"Approved 1\" read as an approved video on a page titled My Videos)",
    TILES.every((t) => lib.includes(`>${t}</p>`)) && !/>Total Scripts<\/p>|>Approved<\/p>|>Pending Review<\/p>|>Drafts<\/p>/.test(lib), TILES.filter((t) => !lib.includes(`>${t}</p>`)))
  const film = (lib.match(/\{script\.approval_status === "approved" && \(\s*<Button\b(?:(?!<\/Button>)[\s\S]){0,600}?\{FILM_SCRIPT_LABEL\}/g) ?? []).length
  check("V2 NEGATIVE (red at base) — an approved script card (grid and list) offers \"Film this script\", which opens it at \"Generate video\"",
    film === 2 && VH.FILM_SCRIPT_LABEL === "Film this script" && /openScriptDetail\(script, \{ toFilm: true \}\)/.test(lib) && /id="script-generate-video"/.test(lib), { film })
  check("V2 POSITIVE CONTROL — the film step is still gated on approval inside the drawer (an unapproved script never reaches a paid render)",
    /selectedScript\.approval_status === "approved" \? \(\s*<VideoGenerationButtons/.test(lib))

  // ═══ F · FINANCIALS ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · /dashboard/financials/brokerage — every figure named for what it is; the ring starts from GCI; one copy of an action")
  const FS = await load("app/dashboard/financials/components/os/financial-command-strip.tsx")
  if (fn(FS, "FinancialCommandStrip")) {
    const books = visible(render(h(FS.FinancialCommandStrip, { priority: null, periodSummary: { mtdRevenue: 8721, pendingCommissions: 0, mtdLabel: "Company dollar MTD", pendingLabel: "Owed to agents" }, role: "broker" })))
    check("F1 NEGATIVE (red at base) — the banner names the brokerage's figure \"Company dollar MTD\" (it read \"MTD Revenue $8,721\" beside \"GCI MTD $29,070\")",
      /Company dollar MTD \$8,721/.test(books) && !/MTD Revenue/.test(books) && /Owed to agents/.test(books), books.slice(0, 300))
    const agentStrip = visible(render(h(FS.FinancialCommandStrip, { priority: null, periodSummary: { mtdRevenue: 5000 }, role: "agent" })))
    check("F1 POSITIVE CONTROL — a caller that names nothing keeps \"MTD Revenue\" (the agent and team books are untouched)", /MTD Revenue \$5,000/.test(agentStrip), agentStrip.slice(0, 200))
  } else check("[load] the financial command strip", false, FS.__err)
  const fp = code("app/dashboard/financials/brokerage/page.tsx")
  check("F1 NEGATIVE (red at base) — the books page labels its company dollar as such", /mtdRevenue:\s*figures\.companyDollarMtd,[\s\S]{0,400}mtdLabel:\s*"Company dollar MTD"/.test(fp))

  const PE = await load("app/dashboard/financials/brokerage/pl-expense-chart.tsx")
  const NONE = [{ label: "Operating expenses", value: null }, { label: "Technology", value: null }, { label: "Marketing", value: null }, { label: "Office", value: null }]
  if (fn(PE, "moneyWentSlices")) {
    const r = PE.moneyWentSlices({ gci: 29070, agentPayouts: 20349, expenses: NONE })
    const by = Object.fromEntries(r.slices.map((s: any) => [s.name, Math.round(s.pct)]))
    check("F2 NEGATIVE (red at base) — December: $20,349 of $29,070 to agents is 70 %, and the $8,721 kept is a slice of its own, \"Company dollar (before expenses)\" 30 % — not \"Agent Splits 100%\"",
      by["Agent payouts"] === 70 && by["Company dollar (before expenses)"] === 30 && r.slices.length === 2 && r.expensesLogged === false, r)
    const logged = PE.moneyWentSlices({ gci: 29070, agentPayouts: 20349, expenses: [{ label: "Office", value: 2000 }, { label: "Technology", value: null }] })
    const over = PE.moneyWentSlices({ gci: 10000, agentPayouts: 9000, expenses: [{ label: "Office", value: 3000 }] })
    check("F2 POSITIVE CONTROL — a logged $2,000 office bill is its own slice and what is left is \"Kept after expenses\" $6,721; spending past the GCI is said ($2,000), never a negative slice",
      logged.slices.some((s: any) => s.name === "Office" && s.value === 2000) && logged.slices.some((s: any) => s.name === "Kept after expenses" && Math.abs(s.value - 6721) < 0.01)
        && over.spentPastGci === 2000 && over.slices.every((s: any) => s.value > 0) && !over.slices.some((s: any) => /Kept|Company dollar/.test(s.name)), { logged: logged.slices, over })
  } else check("F2 NEGATIVE (red at base) — the ring's slices come from the month's GCI (moneyWentSlices)", false, PE.__err ?? "absent")
  if (fn(PE, "PLExpenseChart")) {
    const html = render(h(PE.PLExpenseChart, { gci: 29070, agentPayouts: 20349, expenses: NONE, agentSplits: 20349, techExpenses: 0, marketingExpenses: 0, officeExpenses: 0, operatingExpenses: 0 }))
    check("F2 NEGATIVE (red at base) — the card's labels are a list with amounts and shares (\"Agent payouts $20,349 · 70%\"), not in-ring labels; no \"100%\"",
      /Agent payouts \$20,349 · 70%/.test(visible(html)) && /Company dollar \(before expenses\) \$8,721 · 30%/.test(visible(html)) && !/100%/.test(visible(html)) && /data-money-went-legend/.test(html), visible(html).slice(0, 300))
  } else check("[load] the money-went chart", false, PE.__err)
  check("F2 NEGATIVE (red at base) — the page feeds the ring the month's GCI and draws it when GCI alone is non-zero",
    /<PLExpenseChart gci=\{figures\.gciMtd\} agentPayouts=\{figures\.agentPayoutsMtd\} expenses=\{expenseBuckets\} \/>/.test(fp) && /figures\.gciMtd \+ figures\.agentPayoutsMtd \+ \(expensesLoggedThisMonth \?\? 0\) > 0/.test(fp))

  const BB = await load("lib/finance/brokerage-books-figures.ts")
  if (fn(BB, "marginLeftLabel") && fn(BB, "marginTrendSentence")) {
    check("F3 NEGATIVE (red at base) — the margin card's last line names what it subtracted and that operating expenses are NOT in it (\"Left after payouts and costs\" read as net profit)",
      BB.marginLeftLabel({ otherShares: false, ledgerCosts: false }) === "Left after agent payouts, before operating expenses"
        && BB.marginLeftLabel({ otherShares: true, ledgerCosts: true }) === "Left after agent payouts, referral and fee shares and ledger costs, before operating expenses")
    check("F3 NEGATIVE (red at base) — the trend is a sentence with its unit and its comparison (\"+0.0%\" named neither); no trend → nothing",
      BB.marginTrendSentence(0) === "Margin unchanged from the previous month with closings." && BB.marginTrendSentence(-2.34) === "Margin down 2.3 points from the previous month with closings." && BB.marginTrendSentence(undefined) === null)
  } else check("F3 NEGATIVE (red at base) — marginLeftLabel / marginTrendSentence", false, BB.__err ?? "absent")
  const MB = await load("app/dashboard/financials/components/os/margin-breakdown-panel.tsx")
  if (fn(MB, "MarginBreakdownPanel")) {
    const props = { grossIncome: 156837, breakdown: [{ label: "Agent payouts", value: 109786, percentOfGross: 70 }], netMargin: 30, netMarginTrend: 0 }
    const noted = visible(render(h(MB.MarginBreakdownPanel, { ...props, netMarginTrendNote: "Margin unchanged from the previous month with closings.", netLabel: "Left after agent payouts, before operating expenses", description: "Year to date, from GCI to what is left before operating expenses" })))
    check("F3 NEGATIVE (red at base) — given the sentence, the panel shows it and drops the bare chip; the subtitle is the caller's",
      /Margin unchanged from the previous month/.test(noted) && !/\+0\.0%/.test(noted) && /before operating expenses \$47,051/.test(noted) && /Year to date, from GCI/.test(noted) && !/From gross to net/.test(noted), noted.slice(0, 300))
    const chip = visible(render(h(MB.MarginBreakdownPanel, props)))
    check("F3 POSITIVE CONTROL — a caller that passes only the number still gets the chip (\"+0.0%\") — the finder sees it", /\+0\.0%/.test(chip) && /From gross to net/.test(chip), chip.slice(0, 200))
  } else check("[load] the margin panel", false, MB.__err)
  check("F3 NEGATIVE (red at base) — the books page passes the label, the sentence and its own subtitle, and no longer the bare trend number",
    /netLabel=\{marginLeftLabel\(/.test(fp) && /netMarginTrendNote=\{marginTrendSentence\(marginTrendPoints\(figures\.months\)\)\}/.test(fp) && !/netMarginTrend=\{/.test(fp) && !/Left after payouts and costs/.test(fp))

  if (fn(BB, "noCapsSetLine") && fn(BB, "booksActionsLayout")) {
    const none = { belowCap: 0, atCap: 0, totalAgents: 7, capLedgerUnavailable: false }
    check("F4 NEGATIVE (red at base) — no cap on file for any of 7 agents is said in one line (not \"$0 of $0 potential\" over a 0% bar)",
      BB.noCapsSetLine(none) === "No caps set for your 7 agents — the brokerage keeps its full split on every closing all year.")
    check("F4 POSITIVE CONTROL — a REFUSED cap read is never \"no caps\" (null), one capped agent brings the tiles back (null), no agents → null",
      BB.noCapsSetLine({ ...none, capLedgerUnavailable: true }) === null && BB.noCapsSetLine({ ...none, belowCap: 1 }) === null && BB.noCapsSetLine({ ...none, totalAgents: 0 }) === null)
    const exp = { id: "log-expenses", title: "Log December's operating expenses", description: "Nothing logged", priority: "medium", type: "expense", href: "#log-expense" }
    const pay = { id: "owed", title: "Pay agents", description: "2 agents owed", priority: "high", type: "payout", href: "/dashboard/financials/payouts" }
    const one = BB.booksActionsLayout([exp]), many = BB.booksActionsLayout([pay, exp]), zero = BB.booksActionsLayout([])
    const banner = BB.bannerFromActions([exp], one.anchor)
    check("F4 NEGATIVE (red at base) — ONE action: the banner carries it and \"See it\" lands on the expense form (#log-expense); the list holding the same one action is not drawn",
      one.anchor === "#log-expense" && one.showList === false && banner?.ctaHref === "#log-expense" && /Log December's operating expenses/.test(banner?.description ?? ""), { one, banner })
    check("F4 POSITIVE CONTROL — two actions: the banner links to the list, which is drawn; none: no list", many.anchor === "#financial-actions" && many.showList === true && zero.showList === false, { many, zero })
  } else check("F4 NEGATIVE (red at base) — noCapsSetLine / booksActionsLayout", false, BB.__err ?? "absent")
  check("F4 NEGATIVE (red at base) — the books page draws the line with a link to where caps are set, and asks booksActionsLayout for the banner's anchor and the list",
    /noCapsSetLine\(capSummary\) \? \(/.test(fp) && /href="\/dashboard\/settings#commission-caps"/.test(fp) && /<Card id="commission-caps"/.test(code("app/dashboard/settings/components/os/accounting-commission-panel.tsx"))
      && /bannerFromActions\(brokerActions, booksLayout\.anchor\)/.test(fp) && /\{booksLayout\.showList && \(\s*<div id="financial-actions"/.test(fp) && (fp.match(/<FinancialActionStack\b/g) ?? []).length === 1)

  const CHARTS = ["app/dashboard/financials/brokerage/pl-trend-chart.tsx", "app/dashboard/financials/brokerage/forecast-chart.tsx", "app/dashboard/financials/brokerage/pl-expense-chart.tsx"]
  const bound = (src: string) => /<Tooltip\s+active=\{engaged\.active\}/.test(src) && /\{\.\.\.engaged\.bind\}/.test(src) && /useEngagedTooltip\(\)/.test(src)
  check("F5 POSITIVE CONTROL — the finder flags a chart whose Tooltip is left to recharts (the base forecast chart's)", !bound(`<div className="h-64">\n<Tooltip\n  formatter={f}\n/>`))
  check("F5 NEGATIVE (red at base) — each of the books' three charts shows its tooltip only while engaged (recharts 3 opened one on keyboard focus and never closed it: \"Jan 26\" and \"Dec 26\" stayed over the data)",
    CHARTS.every((f) => bound(code(f))), CHARTS.filter((f) => !bound(code(f))))
  const TC = await load("app/dashboard/financials/brokerage/pl-trend-chart.tsx")
  if (fn(TC, "useEngagedTooltip")) {
    const Probe = () => { const e = TC.useEngagedTooltip(); return h("i", { "data-active": String(e.active), "data-binds": Object.keys(e.bind).sort().join(",") }) }
    const probe = render(h(Probe))
    check("F5 NEGATIVE (red at base) — the hook starts DISENGAGED (active false: no tooltip until pointed at, touched or focused) and binds enter/leave/touch/focus/blur",
      /data-active="false"/.test(probe) && /data-binds="onBlur,onFocus,onMouseEnter,onMouseLeave,onTouchStart"/.test(probe), probe)
  } else check("F5 NEGATIVE (red at base) — pl-trend-chart.tsx exports useEngagedTooltip", false, TC.__err ?? "absent")

  const GROUPS = ["books-month", "books-year", "books-offices", "books-expenses", "books-ledger"]
  const at = GROUPS.map((g) => fp.indexOf(`id="${g}"`))
  const expensesAt = fp.indexOf('id="books-expenses"'), ledgerAt = fp.indexOf('id="books-ledger"')
  const inExpenses = expensesAt > 0 ? fp.indexOf("<ScopedExpenseEntry", expensesAt) : -1
  check("F6 NEGATIVE (red at base) — the long stack sits under five headings, in page order, with a jump row to each; the expense form is under \"Expenses\"",
    at.every((i, k) => i > 0 && (k === 0 || i > at[k - 1])) && (fp.match(/<h2 id="books-[a-z]+-heading"/g) ?? []).length === 5 && /<nav aria-label="On this page"/.test(fp)
      && inExpenses > expensesAt && inExpenses < ledgerAt && GROUPS.every((g) => fp.includes(`{ id: "${g}", label:`)), at)

  // ═══ C · COMPLIANCE ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · /dashboard/compliance — said once: the name, the brokerage, and each \"nothing\"")
  const cp = code("app/dashboard/compliance/page.tsx")
  const h1 = (cp.match(/<h1\b[^>]*>[\s\S]*?<\/h1>/g) ?? [])
  check("C1 NEGATIVE (red at base) — the page's only h1 is for screen readers (the header bar already shows \"Compliance Command\"), with the menu's words",
    h1.length === 1 && /<h1 className="sr-only">Compliance Command<\/h1>/.test(h1[0]), h1)
  check("C1 NEGATIVE (red at base) — below 1024px the scope line says \"Whole brokerage\" (the bar names the brokerage there); from 1024px it names it; no tagline",
    /<span className="hidden lg:inline">\{brokerageName\} · whole brokerage<\/span>/.test(cp) && /<span className="lg:hidden">Whole brokerage<\/span>/.test(cp) && !/Risk-first compliance monitoring/.test(cp))
  const HDR = code("app/components/layout/header.tsx")
  check("C1 POSITIVE CONTROL — the header bar does name the tenant below lg (the repeat the scope line yields to)", /data-tenant-name=""[^>]*lg:hidden/.test(HDR))

  const FC = await load("app/components/shell/todays-focus-card.tsx")
  if (fn(FC, "TodaysFocusCard")) {
    const base = { userId: "u", userType: "compliance_officer", brokerageId: "b", briefingDate: "2026-12-24", generatedAt: "2026-12-24T00:00:00Z", priorities: [], metrics: [] }
    const quietDay = render(h(FC.TodaysFocusCard, { brief: { ...base, summary: "Quiet day — nothing is waiting on a compliance decision. Good time to review policies or upcoming certification renewals." } }))
    check("C2 NEGATIVE (red at base) — under a \"Quiet day — …\" headline the card does not add \"Nothing new in today's brief…\" (the same news twice)",
      /Quiet day — nothing is waiting/.test(visible(quietDay)) && !/outcome-lenses-quiet/.test(quietDay) && !/Nothing new in today/.test(visible(quietDay)), visible(quietDay).slice(0, 300))
    const plain = render(h(FC.TodaysFocusCard, { brief: { ...base, summary: "A quiet day." } }))
    check("C2 POSITIVE CONTROL — a headline that does not say it (\"A quiet day.\") still gets the one \"nothing new\" line (wave159-sh SH10 holds)",
      (plain.match(/data-testid="outcome-lenses-quiet"/g) ?? []).length === 1, visible(plain).slice(0, 200))
    const metrics = [{ label: "Checks awaiting review", value: 0, href: "/dashboard/compliance" }, { label: "Open checks", value: 0 }, { label: "Flags, last 7 days", value: 0 }]
    const three = render(h(FC.TodaysFocusCard, { brief: { ...base, summary: "Quiet day — x", metrics } }))
    const grid = (three.match(/<div class="grid gap-3 [^"]*"[^>]*data-metrics-strip/) ?? [""])[0]
    const tiles = three.includes("data-metrics-strip") ? three.slice(three.indexOf("data-metrics-strip")) : ""
    check("C3 NEGATIVE (red at base) — three counts sit in three equal columns at every width (\"Flags 7d\" sat alone on a second row at 390, and a fourth column stood empty at 1440), each tile centered at the same height",
      /grid-cols-3/.test(grid) && !/sm:grid-cols-4/.test(grid) && (tiles.match(/class="flex min-h-touch items-center justify-center/g) ?? []).length === 3, { grid, tiles: tiles.slice(0, 300) })
    const four = render(h(FC.TodaysFocusCard, { brief: { ...base, summary: "x", metrics: [...metrics, { label: "Fourth", value: 1 }] } }))
    check("C3 POSITIVE CONTROL — four counts keep the 2 × 2 → 4 grid (the finder reads the strip's classes)", /<div class="grid [^"]*grid-cols-2[^"]*sm:grid-cols-4/.test(four), (four.match(/<div class="grid[^"]*"/g) ?? []).slice(-1))
  } else check("[load] the Today's focus card", false, FC.__err)
  const brief = code("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts")
  check("C3 NEGATIVE (red at base) — the compliance brief's counts are plain words: \"Checks awaiting review\", \"Open checks\", \"Flags, last 7 days\" (not \"Open total\", \"Flags 7d\")",
    /\{ label: "Checks awaiting review", value: pendingCount/.test(brief) && /\{ label: "Open checks", value: openCount \}/.test(brief) && /\{ label: "Flags, last 7 days", value: violations\.length \}/.test(brief) && !/"Open total"|"Flags 7d"/.test(brief))
  const TY = await load("lib/intelligence/user-type-briefs/types.ts")
  const quietLines = [...brief.matchAll(/:\s*"(Quiet day — [^"]*)"/g)].map((m) => m[1])
  check("C2 POSITIVE CONTROL — the role briefs' quiet-day headlines (four, and the fallback) all open \"Quiet day — \" — the finder sees them", quietLines.length >= 4 && /`Quiet day — nothing critical/.test(brief), quietLines)
  check("C2 NEGATIVE (red at base) — the card reads that opening through ONE predicate (types.ts summarySaysQuietDay): every quiet headline matches it, \"A quiet day.\" does not",
    fn(TY, "summarySaysQuietDay") && quietLines.every((l) => TY.summarySaysQuietDay(l)) && !TY.summarySaysQuietDay("A quiet day.") && TY.QUIET_DAY_PREFIX === "Quiet day — ", TY.__err ?? "absent")

  const CS = await load("app/dashboard/compliance/components/os/compliance-command-strip.tsx")
  if (fn(CS, "ComplianceCommandStrip")) {
    const quietProps = { pendingApprovalsCount: 0, criticalViolations: 0, complianceRate: null, totalCommunications: 0, blockingIssues: 0, quiet: { clear: ["Exceptions", "Audit feed"], unread: ["Document access"] }, anchorId: "cda-queue" }
    const folded = render(h(CS.ComplianceCommandStrip, quietProps))
    check("C2 NEGATIVE (red at base) — the quiet window's \"Nothing to report yet\" card is folded INTO the banner, which still states every measurement: score and radar not measured, what is clear, what could not be read (not counted as clear); it answers for #cda-queue",
      /Nothing checked yet/.test(visible(folded)) && /risk score and the risk radar are not measured/.test(visible(folded)) && /Nothing open in: Exceptions · Audit feed/.test(visible(folded))
        && /Couldn't load: Document access — not counted as clear/.test(visible(folded)) && /^<div[^>]*id="cda-queue"/.test(folded), visible(folded).slice(0, 400))
    const busy = render(h(CS.ComplianceCommandStrip, { pendingApprovalsCount: 3, criticalViolations: 0, complianceRate: null, totalCommunications: 0, blockingIssues: 0 }))
    check("C2 POSITIVE CONTROL — outside the quiet window the banner carries no fold (\"Review Content\" for 3 waiting)", /Review Content/.test(visible(busy)) && !/compliance-quiet-fold/.test(busy))
  } else check("[load] the compliance banner", false, CS.__err)
  check("C2 NEGATIVE (red at base) — the page hands the banner the quiet window and draws no separate \"Nothing to report yet\" card",
    /quiet=\{quietWindow \? \{ clear: nothingOpenIn, unread \} : null\}/.test(cp) && !/Nothing to report yet/.test(cp) && /anchorId=\{quietWindow && !show\.cda \? "cda-queue" : undefined\}/.test(cp))
  const POL = await load("app/dashboard/compliance/components/os/policy-reporting-panel.tsx")
  if (fn(POL, "PolicyReportingPanel")) {
    const off = visible(render(h(POL.PolicyReportingPanel, { complianceRate: null, totalViolations: 0, criticalViolations: 0, totalCommunications: 0, measured: false })))
    check("C2 NEGATIVE (red at base) — the report's empty line says only what is new (\"the report starts with the first review\"), not the banner's \"no communication was reviewed\" again",
      /Nothing to export yet — the report starts with the first review\./.test(off) && !/no communication was reviewed/.test(off), off.slice(0, 300))
  } else check("[load] the policy panel", false, POL.__err)

  section("Z · integrator, from this lane's cross-lane notes: one active mobile tab; a refused compliance read is not a clear queue")
  {
    // The one-active rule, run on the compliance bar's real items (two tabs share /dashboard/compliance).
    const nav = code("app/config/navigation-config.ts")
    // the compliance officer's bar: the mobileBottomNav block that holds the Audits tab (/compliance/audits)
    const bars = [...nav.matchAll(/mobileBottomNav:\s*\[([\s\S]*?)\n\s*\]/g)].map((m) => m[1])
    const bar = bars.find((b) => b.includes("href: '/compliance/audits'")) ?? ""
    const items = [...bar.matchAll(/id: '([^']+)'[^}]*?href: '([^']+)'/g)].map((m) => ({ id: m[1], href: m[2] }))
    const lit = (path: string, rule: "every" | "first") => {
      const first = items.find((i) => i.href === path)?.id
      return items.filter((i) => (rule === "every" ? i.href === path : i.id === first)).map((i) => i.id)
    }
    check("POSITIVE CONTROL — the compliance bar really has two tabs on /dashboard/compliance (matching every tab lights both)",
      lit("/dashboard/compliance", "every").length === 2, items)
    const mb = code("app/components/layout/mobile-bottom-nav.tsx")
    check("Z1 NEGATIVE (red at base) — the bar lights the FIRST tab whose href is this page, never two (so on the compliance home only Dashboard is lit)",
      /const activeId = items\.find\(\(i\) => i\.href && pathname === i\.href\)\?\.id/.test(mb) && /const isActive = item\.id === activeId/.test(mb) &&
      !/const isActive = pathname === item\.href/.test(mb) && lit("/dashboard/compliance", "first").join() === "dashboard", mb.match(/const isActive[^\n]*/)?.[0])
    // The compliance brief: each of its three reads' errors is read, and a refusal returns the "could not be read" brief
    // BEFORE any count is taken as `?? 0`.
    const brief = code("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts")
    const fnAt = brief.indexOf("export async function generateComplianceBrief")
    const fn = brief.slice(fnAt, brief.indexOf("export async function", fnAt + 10))
    const refusedAt = fn.indexOf("const refused = [pendingApprovalsRes.error, criticalViolationsRes.error, openComplianceCheckRes.error]")
    const countAt = fn.indexOf("const pendingCount = pendingApprovalsRes.count ?? 0")
    check("Z2 NEGATIVE (red at base) — the compliance brief reads all three errors and says the queue could not be read before any count defaults to 0",
      refusedAt > 0 && countAt > refusedAt && /could not be read just now, so this is not a clear day/.test(fn.slice(refusedAt, countAt)) &&
      !/persistBrief/.test(fn.slice(refusedAt, countAt)), { refusedAt, countAt })
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_TC_PASS" : "WAVE159_TC_FAIL")
  console.log(`BLIND SPOTS: no live database and no row security — the listings page and the YouTube status action are driven on the in-memory
  client (the action's tenant-admin gate is the real resolveTenantAdmin; the live row policies are not run). The video library and the
  brokerage books pages are too wide to mount here (many client hooks / many readers): V1's wiring, V2, F1–F6's page wiring and C1 are
  read from comment-stripped source; the components and pure folds they call are rendered and called. F5 proves the hook starts
  disengaged and that each chart binds it — the blur/leave transitions need a browser. No browser at all: layout at 360–1440 (L3, C3's
  columns, F6's headings) is judged on the rendered classes, not measured — the integrator re-captures the running app.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
