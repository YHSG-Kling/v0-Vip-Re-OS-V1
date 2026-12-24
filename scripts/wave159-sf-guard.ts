#!/usr/bin/env tsx
/**
 * scripts/wave159-sf-guard.ts (npm run test:wave159-sf) — WAVE 159 · ROUND QZ · SCREEN PASS 5 · FIX LANE SF.
 *
 * Plans: campaigns-ads, communications, vendor-portal, lender-portal, title-portal (scores-1d67/score-S6.md), plus the
 * command-center ad card's call-to-action label (score-S1.md). Every check drives the product's own exported function or
 * renders its own component (react-dom/server); the few wiring checks read comment-stripped source.
 *
 *   A. ADS        the call-to-action and objective labels ("SIGN_UP" → "Sign up", "OUTCOME_LEADS" → "Goal: leads"); a live
 *                 campaign on an account that is not connected says so with the last sync date and KEEPS its spend; a
 *                 Google campaign finds its google_ads connection (the launch precheck read "not connected" for every
 *                 Google campaign); the command-center ad card prints the same label.
 *   B. COMMS      "awaiting your reply" is a THREAD whose newest message is the contact's (an answered thread is not
 *                 waiting); the tiles are "Unread" and "Awaiting your reply", one age; a message the model did not read
 *                 says "Not analyzed" and draws no bar; the panels show three rows and "Show all N".
 *   C. VENDOR     the vendor's brief counts THIS vendor's bookings (it counted every vendor_assignment in the brokerage and
 *                 named another vendor's address); the dashboard counts through the same function; one toolbar.
 *   D. LENDER     one application stage for the strip and the pipeline; "Approved volume"; "Open application" is one
 *                 anchor (no button inside a link); the brief's open/stalled rule is the dashboard's (status, not stage).
 *   E. TITLE      the alert names the file and says "this file" for one; the overview carries the count the tiles repeated.
 *
 * Red at base:  W159SF_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-sf-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-sf-guard.ts
 * Last lines:   N passed, M failed · WAVE159_SF_PASS | WAVE159_SF_FAIL · BLIND SPOTS
 * Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159SF_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped — for checks on string literals (labels, hrefs). */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for checks on code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── the fake database: eq / neq / in / not-in / not-is / is / gte / lte / gt / lt / limit / head-count / one level of embeds ──
type Tables = Record<string, any[]>
const EMBED_FK: Record<string, string> = { vendors: "vendor_id", transactions: "transaction_id", contacts: "contact_id", users: "user_id" }
const FK_TABLE: Record<string, string> = { contact_id: "contacts", transaction_id: "transactions", vendor_id: "vendors", user_id: "users" }
function topLevelEmbeds(sel: string): Array<{ key: string; table: string; fk: string; inner: boolean }> {
  const out: Array<{ key: string; table: string; fk: string; inner: boolean }> = []
  let depth = 0, tok = ""
  for (const ch of sel) {
    if (ch === "(") {
      if (depth === 0) {
        const t = tok.trim(); tok = ""
        const [aliasPart, targetPart] = t.includes(":") ? t.split(":") : [null, t]
        const [target, hint] = String(targetPart).split("!")
        const table = target.endsWith("_id") ? FK_TABLE[target] ?? target : target
        const fk = target.endsWith("_id") ? target : EMBED_FK[target] ?? `${target.replace(/s$/, "")}_id`
        out.push({ key: (aliasPart ?? target).trim(), table, fk, inner: hint === "inner" })
      }
      depth++
    } else if (ch === ")") depth--
    else if (depth === 0) { if (ch === ",") tok = ""; else tok += ch }
  }
  return out
}
const parseList = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : String(v).replace(/^\(|\)$/g, "").split(",").map((s) => s.trim()).filter(Boolean))
function fakeDb(tables: Tables, opts: { refuse?: string[] } = {}) {
  const refuse = new Set(opts.refuse ?? [])
  const reads: string[] = []
  const from = (table: string) => {
    const ops: any[][] = []
    let single: "single" | "maybe" | null = null, head = false, wantCount = false, write = false
    const exec = () => {
      reads.push(table)
      if (refuse.has(table)) return { data: null, error: { message: `permission denied for table ${table}`, code: "42501" }, count: null }
      if (write) return { data: null, error: null, count: null }
      let rows = (tables[table] ?? []).map((r) => ({ ...r }))
      const sel = ops.find((o) => o[0] === "select")
      if (sel && typeof sel[1] === "string") {
        for (const e of topLevelEmbeds(sel[1])) {
          rows = rows.map((r) => ({ ...r, [e.key]: (tables[e.table] ?? []).find((x) => x.id === r[e.fk]) ?? null }))
          if (e.inner) rows = rows.filter((r) => r[e.key] !== null)
        }
      }
      for (const [op, col, a, b] of ops) {
        if (op === "eq") rows = rows.filter((r) => r[col] === a)
        else if (op === "neq") rows = rows.filter((r) => r[col] !== a)
        else if (op === "in") { const set = new Set(parseList(a)); rows = rows.filter((r) => set.has(String(r[col]))) }
        else if (op === "is") rows = rows.filter((r) => (r[col] ?? null) === a)
        else if (op === "not" && a === "is") rows = rows.filter((r) => (r[col] ?? null) !== b)
        else if (op === "not" && a === "in") { const set = new Set(parseList(b)); rows = rows.filter((r) => !set.has(String(r[col]))) }
        else if (op === "gte") rows = rows.filter((r) => r[col] != null && r[col] >= a)
        else if (op === "lte") rows = rows.filter((r) => r[col] != null && r[col] <= a)
        else if (op === "gt") rows = rows.filter((r) => r[col] != null && r[col] > a)
        else if (op === "lt") rows = rows.filter((r) => r[col] != null && r[col] < a)
      }
      const lim = ops.find((o) => o[0] === "limit")
      if (lim) rows = rows.slice(0, lim[1])
      if (head) return { data: null, error: null, count: rows.length }
      if (single === "maybe") return { data: rows[0] ?? null, error: null }
      if (single === "single") return rows.length === 1 ? { data: rows[0], error: null } : { data: null, error: { message: "not one row", code: "PGRST116" } }
      return { data: rows, error: null, count: wantCount ? rows.length : null }
    }
    const b: any = new Proxy({}, {
      get(_t, prop: string) {
        if (prop === "then") return (res: any, rej: any) => Promise.resolve().then(exec).then(res, rej)
        if (prop === "maybeSingle") return () => { single = "maybe"; return b }
        if (prop === "single") return () => { single = "single"; return b }
        return (...args: any[]) => {
          ops.push([prop, ...args])
          if (prop === "select" && args[1]?.head) head = true
          if (prop === "select" && args[1]?.count) wantCount = true
          if (["insert", "update", "upsert", "delete"].includes(prop)) write = true
          return b
        }
      },
    })
    return b
  }
  return { from, reads, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }) } }
}

// ── seams: modules load from ROOT; Next-only specifiers, the model, the database and every "use server" module are stubbed ──
const G = globalThis as any
G.__SF = { React: null as any, db: null as any }
const S = "globalThis.__SF"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const DB = `export function createServiceClient(){ return ${S}.db } export async function createClient(){ return ${S}.db } export { createClient as createServerClient }`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() } export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('NEXT_REDIRECT ' + u) } export function notFound(){ throw new Error('NEXT_NOT_FOUND') }",
  "next/image": `export default function Image(p) { const { src, alt, fill, priority, ...rest } = p; return ${S}.React.createElement('img', { src: typeof src === 'string' ? src : '', alt, ...rest }) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
  "@/lib/supabase/service": DB,
  "@/lib/supabase/server": DB,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
}
const useServer = new Map<string, boolean>()
function isUseServer(path: string): boolean {
  if (!useServer.has(path)) {
    let v = false
    try { v = /^\s*["']use server["']/.test(stripComments(readFileSync(path, "utf8"))) } catch {}
    useServer.set(path, v)
  }
  return useServer.get(path)!
}
function actionStub(path: string): string {
  const names = new Set<string>()
  for (const m of readFileSync(path, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    let target = spec
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const url = String(r?.url ?? "")
    if (url.startsWith("file:")) {
      const path = decodeURIComponent(new URL(url).pathname)
      if (path.startsWith(ROOT) && /\.tsx?$/.test(path) && isUseServer(path)) return { url: dataUrl(actionStub(path)), shortCircuit: true }
    }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

const DAY = 86_400_000
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString().slice(0, 10)
const isoAt = (offsetDays: number) => new Date(Date.now() + offsetDays * DAY).toISOString()

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__SF.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const noop = () => {}

  // ═══ A. ADS ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · campaigns-ads: plain labels, an honest disconnected campaign, the Google connection, one CTA formatter")
  {
    const T = await load("lib/ads/ad-creator-types.ts")
    const cta = fn(T, "adCallToActionLabel"), goal = fn(T, "adObjectiveLabel"), notice = fn(T, "adCampaignAccountNotice")
    check("NEGATIVE (red at base) — the call-to-action enum prints as words: SIGN_UP → \"Sign up\", LEARN_MORE → \"Learn more\"",
      !!cta && cta("SIGN_UP") === "Sign up" && cta("LEARN_MORE") === "Learn more" && cta("BOOK_TRAVEL") === "Book travel", cta ? [cta("SIGN_UP"), cta("LEARN_MORE")] : absent("adCallToActionLabel"))
    check("and free text the agent typed is left as written; an empty CTA prints nothing",
      !!cta && cta("Call us today") === "Call us today" && cta("") === null && cta(null) === null, cta ? [cta("Call us today"), cta("")] : absent("adCallToActionLabel"))
    check("NEGATIVE (red at base) — the objective prints as \"Goal: leads\" (it printed \"leads·\")",
      !!goal && goal("leads") === "Goal: leads" && goal("OUTCOME_LEADS") === "Goal: leads" && goal("brand_awareness") === "Goal: brand awareness" && goal("") === null,
      goal ? [goal("leads"), goal("OUTCOME_LEADS")] : absent("adObjectiveLabel"))
    const off = notice ? notice({ status: "live", platform: "facebook", accountTruth: "not_configured", lastResultAt: "2026-12-10T12:00:00Z" }) : null
    check("NEGATIVE (red at base) — a LIVE campaign on an account that is not connected says \"Account disconnected\" and the last sync date",
      !!off && off.badge === "Account disconnected" && /Meta account is not connected/.test(off.detail) && /Results as of Dec 10, 2026/.test(off.detail) && /Last known status: live/.test(off.detail),
      off ?? absent("adCampaignAccountNotice"))
    const ok = notice ? notice({ status: "live", platform: "facebook", accountTruth: "confirmed", lastResultAt: null }) : "absent"
    const draft = notice ? notice({ status: "draft", platform: "google", accountTruth: "not_configured", lastResultAt: null }) : "absent"
    check("and a confirmed account, or a draft that never ran, carries no notice", ok === null && draft === null, { ok, draft })

    const CS = await load("lib/ads/connection-status.ts")
    const forCampaign = fn(CS, "adConnectionForCampaign")
    const conns = [{ platform: "facebook", truth: "confirmed" }, { platform: "google_ads", truth: "saved_unconfirmed" }]
    check("NEGATIVE (red at base) — a Google campaign finds the google_ads connection (the launch precheck compared \"google\" to \"google_ads\")",
      !!forCampaign && forCampaign(conns, "google")?.truth === "saved_unconfirmed" && forCampaign(conns, "instagram")?.truth === "confirmed", forCampaign ? null : absent("adConnectionForCampaign"))
    check("and a platform with no connection row finds none", !!forCampaign && forCampaign(conns, "tiktok") === null)
    check("the launch precheck asks through adConnectionForCampaign (one lookup for the badge and the gate)",
      /\bisAdPlatformConnected\b[\s\S]*\badConnectionForCampaign\(/.test(tokens("lib/ads/connection-status.ts")) && /\badConnectionForCampaign\(/.test(tokens("app/dashboard/campaigns/ads/page.tsx")))

    const AD = await load("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")
    const Client = AD.AdsDashboardClient
    const campaigns = [{
      id: "c1", campaign_name: "What is my home worth? — winter", platform: "facebook", objective: "leads", status: "live", daily_budget: 25, lifetime_budget: null,
      start_date: null, end_date: null, targeting_config: null, created_at: "2026-11-01T00:00:00Z",
      ad_creative_variations: [{ id: "v1", variation_name: "A", headline: "Know your number", primary_text: "Free estimate", description: null, call_to_action: "SIGN_UP", media_asset_url: null, destination_url: null, approval_status: "approved" }],
    }]
    const perf = [{ id: "p1", ad_campaign_id: "c1", creative_variation_id: null, impressions: 1200, clicks: 30, ctr: 2.5, spend: 186.4, conversions: 0, leads: 3, cost_per_lead: null, revenue_attributed: null, captured_at: "2026-12-10T12:00:00Z" }]
    const html = Client ? render(h(Client, {
      userId: "u1", brokerageId: "b1", userRole: "broker_owner", agentName: "Dana", campaigns, performanceData: perf, audiences: [],
      adConnections: [{ platform: "facebook", connected: false, truth: "not_configured", accountId: null }, { platform: "google_ads", connected: false, truth: "not_configured", accountId: null }],
      campaignAccountTruth: { c1: "not_configured" },
    })) : ""
    const t = visible(html)
    // PIN MOVED (wave 159 round QZ, lane TF): the spend prints to the cent now ("$186.40", lib/ads/ad-creator-types.ts adSpendLabel —
    // the review read "$207.9 spent"); the rule held is unchanged — the spend still shows on a disconnected account's card.
    check("NEGATIVE (red at base) — the rendered campaign card: \"Account disconnected\", results as of the last sync, \"Goal: leads\", \"Sign up\" — and the spend still shows",
      /Account disconnected/.test(t) && /Results as of Dec 10, 2026/.test(t) && /Goal: leads/.test(t) && /\bSign up\b/.test(t) && /\$186\.40 spent/.test(t) && !/SIGN_UP/.test(t) && !/leads·/.test(t),
      Client ? (/^THREW/.test(html) ? html : t.slice(0, 400)) : absent(`AdsDashboardClient ${AD.__err ?? ""}`))
    check("POSITIVE CONTROL — the same card with its account confirmed shows the campaign's own status, no notice",
      !!Client && !/Account disconnected/.test(visible(render(h(Client, { userId: "u1", brokerageId: "b1", userRole: "broker_owner", agentName: "Dana", campaigns, performanceData: perf, audiences: [], campaignAccountTruth: { c1: "confirmed" } })))))

    check("NEGATIVE (red at base) — the command-center ad card prints its CTA through the same formatter",
      /\badCallToActionLabel\(/.test(tokens("app/dashboard/admin/command-center/command-center-client.tsx")) && /\badCallToActionLabel\(\s*creative\.call_to_action\s*\)/.test(tokens("app/dashboard/campaigns/ads/ads-dashboard-client.tsx")))
  }

  // ═══ B. COMMUNICATIONS ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · communications: one awaiting-reply rule, tiles named for what they count, \"Not analyzed\" over a meaningless bar")
  {
    const CI = await load("lib/intelligence/conversation-insights.ts")
    const awaiting = fn(CI, "threadsAwaitingReply")
    const msgs = [
      { id: "m1", conversation_id: "c-answered", direction: "inbound", sender_type: "contact", created_at: isoAt(-20) },
      { id: "m2", conversation_id: "c-answered", direction: "outbound", sender_type: "agent", created_at: isoAt(-19.9) },
      { id: "m3", conversation_id: "c-waiting", direction: "outbound", sender_type: "agent", created_at: isoAt(-5) },
      { id: "m4", conversation_id: "c-waiting", direction: "inbound", sender_type: "contact", created_at: isoAt(-2) },
      { id: "m5", conversation_id: "c-waiting", direction: "inbound", sender_type: "contact", created_at: isoAt(-1) },
      { id: "m6", conversation_id: null, contact_id: "p-only", direction: "inbound", created_at: isoAt(-3) },
      { id: "m7", conversation_id: "c-ai", direction: "inbound", sender_type: "contact", created_at: isoAt(-4) },
      { id: "m8", conversation_id: "c-ai", direction: "outbound", sender_type: "ai", created_at: isoAt(-3.9) },
    ]
    const out = awaiting ? awaiting(msgs) : null
    check("NEGATIVE (red at base) — only threads whose newest message is the contact's are waiting; oldest wait first, from the FIRST unanswered message",
      !!out && out.length === 2 && out[0].latest.id === "m6" && out[1].latest.id === "m5" && out[1].waitingSince === msgs[3].created_at && out[1].unanswered === 2,
      out ? out.map((o: any) => [o.latest.id, o.unanswered]) : absent("threadsAwaitingReply"))
    check("and a thread answered by the agent or by the AI is not waiting", !!out && !out.some((o: any) => ["m1", "m2", "m7", "m8"].includes(o.latest.id)))
    check("prioritizeInbox lists the awaiting threads (not every inbound message) and the page reads the message body (it read a `content` column)",
      /\bthreadsAwaitingReply\(/.test(tokens("app/actions/ai-communication-hub.ts")) && /\bmsg\.body\b/.test(tokens("app/dashboard/communications/page.tsx")) && !/\bmsg\.content\b/.test(tokens("app/dashboard/communications/page.tsx")))

    const IR = await load("app/dashboard/communications/components/os/inbox-radar.tsx")
    const radarProps = { totalUnread: 4, emailUnread: 1, smsUnread: 3, voicemailCount: null, avgResponseTime: 42, responseTimeTrend: null, awaitingReply: { count: 2, oldestHours: 26 } }
    const radar = IR.InboxRadar ? visible(render(h(IR.InboxRadar, radarProps))) : ""
    check("NEGATIVE (red at base) — the tiles are \"Unread\" and \"Awaiting your reply\" (2, oldest waiting 1d); no \"Total Inbox\", no unmeasured \"Urgent 0\"",
      /\bUnread 4\b/.test(radar) && /Awaiting your reply 2 oldest waiting 1d/.test(radar) && !/Total Inbox/.test(radar) && !/\bUrgent\b/.test(radar), radar.slice(0, 400) || absent("InboxRadar"))
    check("POSITIVE CONTROL — the radar renders on both trees (its Email tile prints the 1 unread email)", /\bEmail 1 unread emails\b/.test(radar), radar.slice(0, 200))
    const radarUnknown = IR.InboxRadar ? visible(render(h(IR.InboxRadar, { ...radarProps, awaitingReply: null }))) : ""
    check("an unread awaiting list says so — never a 0", /Awaiting your reply — could not be read just now/.test(radarUnknown), radarUnknown.slice(0, 300))

    const SU = await load("app/dashboard/communications/components/os/sentiment-urgency-panel.tsx")
    const items = (sent: any) => [1, 2, 3, 4, 5].map((i) => ({ id: `s${i}`, contactName: `Contact ${i}`, contactId: `k${i}`, sentiment: sent, urgency: sent ? "medium" : null, trend: "stable", lastMessage: `Hello ${i}`, requiresAction: true }))
    const su = SU.SentimentUrgencyPanel ? render(h(SU.SentimentUrgencyPanel, { items: items(null), onViewConversation: noop, onPrioritize: noop })) : ""
    check("NEGATIVE (red at base) — messages the model did not read say \"Not analyzed\" and draw no tone bar",
      /Not analyzed/.test(visible(su)) && /Tone not analyzed/.test(visible(su)) && !/role="progressbar"/.test(su), visible(su).slice(0, 400) || absent("SentimentUrgencyPanel"))
    // PIN MOVED (wave 159 round QZ, lane TF): a panel with NO message read for tone is now one line and lists no contact (the
    // rows repeated Response Pressure — scripts/wave159-tf-guard.ts C2). The control and the three-rows rule below are held on the
    // ANALYZED render, where the panel still lists rows; the "Not analyzed" rule above stays on the unread render.
    const su2 = SU.SentimentUrgencyPanel ? visible(render(h(SU.SentimentUrgencyPanel, { items: items("positive"), onViewConversation: noop, onPrioritize: noop }))) : ""
    check("POSITIVE CONTROL — the sentiment panel renders on both trees (it names Contact 1)", /Contact 1\b/.test(su2), su2.slice(0, 200))
    check("and analyzed messages print their tone", /Tone: Positive/i.test(su2) && !/Tone not analyzed/.test(su2), su2.slice(0, 300))
    check("NEGATIVE (red at base) — the panel shows three rows and \"Show all 5 contacts\" (it was a fixed-height scroller cutting a row in half)",
      (su2.match(/Contact \d/g) ?? []).length === 3 && /Show all 5 contacts/.test(su2), su2.slice(0, 300))

    const RP = await load("app/dashboard/communications/components/os/response-pressure-panel.tsx")
    const pressure = [1, 2, 3, 4].map((i) => ({ id: `r${i}`, contactName: `Person ${i}`, channel: "sms", preview: `Is the house still available ${i}?`, waitingHours: 10 * i, urgency: null, sentiment: null, contactId: `k${i}`, conversationId: `c${i}` }))
    const rp = RP.ResponsePressurePanel ? render(h(RP.ResponsePressurePanel, { items: pressure, onReply: noop, onGenerateResponse: noop, onMarkRead: noop })) : ""
    check("NEGATIVE (red at base) — each row shows its message and a named Reply / AI draft pair; the three longest waits, then \"Show all 4 waiting\"",
      /Is the house still available 4\?/.test(visible(rp)) && /aria-label="Reply to Person 4"/.test(rp) && /aria-label="AI draft a reply to Person 4"/.test(rp) && !/Person 1\b/.test(visible(rp)) && /Show all 4 waiting/.test(visible(rp)),
      visible(rp).slice(0, 400) || absent("ResponsePressurePanel"))
    check("POSITIVE CONTROL — the pressure panel renders on both trees (it names Person 4)", /Person 4\b/.test(visible(rp)), visible(rp).slice(0, 200))
  }

  // ═══ C. VENDOR ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · vendor portal: the brief counts THIS vendor's jobs, through the dashboard's own counter")
  {
    const U1 = "00000000-0000-4000-8000-0000000000a1", V1 = "00000000-0000-4000-8000-0000000000b1", V2 = "00000000-0000-4000-8000-0000000000b2", B1 = "00000000-0000-4000-8000-0000000000c1"
    const T1 = "00000000-0000-4000-8000-0000000000d1", T2 = "00000000-0000-4000-8000-0000000000d2", T3 = "00000000-0000-4000-8000-0000000000d3"
    const world = (refuse: string[] = []) => fakeDb({
      user_role_assignments: [{ user_id: U1, role: "vendor", vendor_id: V1, brokerage_id: B1, agent_id: null }],
      vendors: [{ id: V1, name: "Lumen Photo", category: "photographer" }, { id: V2, name: "Harborline Lending", category: "lender" }],
      transactions: [{ id: T1, property_address: "12 Elm St" }, { id: T2, property_address: "4 Oak Ave" }, { id: T3, property_address: "9 Other Vendor Way" }],
      // the leak bait: ANOTHER vendor's assignments in the same brokerage
      vendor_assignments: [1, 2, 3].map((i) => ({ id: `va${i}`, vendor_id: V2, brokerage_id: B1, transaction_id: T3, status: "confirmed", scheduled_date: isoDay(2) })),
      vendor_bookings: [
        { id: "bk1", vendor_id: V1, brokerage_id: B1, transaction_id: T1, service_type: "photography", status: "booked", scheduled_date: isoDay(1), created_at: isoAt(-1) },
        { id: "bk2", vendor_id: V1, brokerage_id: B1, transaction_id: T2, service_type: "photography", status: "confirmed", scheduled_date: isoDay(-1), created_at: isoAt(-3) },
        { id: "bk3", vendor_id: V1, brokerage_id: B1, transaction_id: T2, service_type: "drone", status: "completed", scheduled_date: isoDay(-9), created_at: isoAt(-12) },
        { id: "bk4", vendor_id: V2, brokerage_id: B1, transaction_id: T3, service_type: "appraisal", status: "booked", scheduled_date: isoDay(2), created_at: isoAt(-1) },
        { id: "bk5", vendor_id: V2, brokerage_id: B1, transaction_id: T3, service_type: "appraisal", status: "confirmed", scheduled_date: isoDay(3), created_at: isoAt(-1) },
      ],
      ai_daily_briefings: [],
    }, { refuse })
    const probe = world()
    const bait = await probe.from("vendor_assignments").select("id", { count: "exact", head: true }).eq("brokerage_id", B1)
    check("POSITIVE CONTROL — the world holds the leak bait (3 vendor_assignments of ANOTHER vendor in the brokerage)", bait.count === 3, bait)

    const TY = await load("lib/intelligence/user-type-briefs/types.ts")
    const counts = fn(TY, "vendorJobCounts")
    const c = counts ? counts([{ status: "booked", scheduled_date: isoDay(1) }, { status: "confirmed", scheduled_date: isoDay(-1) }, { status: "completed" }, { status: "requested" }, { status: "active" }, { status: "pending" }], new Date()) : null
    check("NEGATIVE (red at base) — one counter over the live vocabulary: booked + confirmed are open, 'active' / 'pending' are not statuses a booking holds",
      !!c && c.open === 2 && c.awaitingReply === 1 && c.overdue === 1 && c.dueSoon === 1 && c.completed === 1 && c.total === 6, c ?? absent("vendorJobCounts"))

    const BR = await load("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts")
    const vendorBrief = fn(BR, "generateVendorBrief")
    G.__SF.db = world()
    const brief: any = vendorBrief ? await quiet(() => vendorBrief({ userId: U1, brokerageId: B1, forceRegenerate: true })) : null
    const metric = (label: string) => (brief?.metrics ?? []).find((m: any) => m.label === label)?.value
    const leaks = (b: unknown) => /Other Vendor Way|appraisal/i.test(JSON.stringify(b ?? {}))
    check("NEGATIVE (red at base) — the photographer's brief counts its own 2 open jobs (it counted the brokerage's 3 vendor_assignments of the lender)",
      metric("Open jobs") === 2 && metric("Overdue") === 1 && metric("Due 7d") === 1, brief?.metrics ?? brief ?? absent("generateVendorBrief"))
    check("NEGATIVE (red at base) — no other vendor's job or address reaches the brief, and the request waiting on it names its own address",
      !!brief && !leaks(brief) && (brief.priorities ?? []).some((p: any) => /waiting on your reply/.test(p.title) && /12 Elm St/.test(p.body)), brief?.priorities ?? brief)
    check("POSITIVE CONTROL — the leak finder fires on a brief carrying another vendor's address", leaks({ priorities: [{ body: "9 Other Vendor Way" }] }) && !leaks({ priorities: [{ body: "12 Elm St" }] }))
    G.__SF.db = world(["vendor_bookings"])
    const refused: any = vendorBrief ? await quiet(() => vendorBrief({ userId: U1, brokerageId: B1, forceRegenerate: true })) : null
    check("NEGATIVE (red at base) — a refused bookings read says the jobs could not be read, with no metrics (not a quiet day of zeros)",
      !!refused && /could not be read/i.test(refused.summary ?? "") && (refused.metrics ?? []).length === 0, refused)

    const page = code("app/vendor/dashboard/page.tsx"), pageTok = tokens("app/vendor/dashboard/page.tsx")
    check("NEGATIVE (red at base) — the dashboard counts through vendorJobCounts and prints the brief's metrics from it (one count for Today's focus and the tiles)",
      /\bvendorJobCounts\(/.test(pageTok) && /\bvendorJobBriefMetrics\(/.test(pageTok))
    check("NEGATIVE (red at base) — one toolbar and no Quick Navigation: no ExternalPartnerCommandStrip, no \"Client Portal\" link",
      !/\bExternalPartnerCommandStrip\b/.test(pageTok) && !/Quick Navigation/.test(page) && !/['"]\/portal\/vendor['"]/.test(page))
    check("POSITIVE CONTROL — the toolbar finder sees the strip in a specimen", /\bExternalPartnerCommandStrip\b/.test(blankStrings(stripComments("<ExternalPartnerCommandStrip partnerType=\"vendor\" />"))))
  }

  // ═══ D. LENDER ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · lender portal: one stage per application, \"Approved volume\", one anchor per control, the dashboard's open rule")
  {
    const P = await load("app/lender/components/os/lender-pipeline-panel.tsx")
    const stage = fn(P, "lenderApplicationStage"), metricsOf = fn(P, "lenderPipelineMetrics")
    // the fixture's five applications (scripts/preview/fixtures.ts FX2): underwriting, approved, pending, closed, denied
    const apps = [
      { id: "a1", status: "underwriting", loan_amount: 400000, created_at: "2026-11-01T00:00:00Z" },
      { id: "a2", status: "approved", loan_amount: 406000, created_at: "2026-11-01T00:00:00Z", approved_at: "2026-11-05T00:00:00Z" },
      { id: "a3", status: "pending", loan_amount: 300000, created_at: "2026-11-02T00:00:00Z" },
      { id: "a4", status: "closed", loan_amount: 344000, created_at: "2026-10-01T00:00:00Z", approved_at: "2026-10-19T00:00:00Z" },
      { id: "a5", status: "denied", loan_amount: 332000, created_at: "2026-11-03T00:00:00Z" },
    ]
    const m = metricsOf ? metricsOf(apps) : null
    check("NEGATIVE (red at base) — stages: 1 needs review, 1 in progress, 2 approved (a closed loan was approved), 1 denied; approved volume counts both",
      !!stage && !!m && m.pending === 1 && m.inProgress === 1 && m.approved === 2 && m.denied === 1 && m.totalVolume === 750000,
      m ? { pending: m.pending, inProgress: m.inProgress, approved: m.approved, volume: m.totalVolume } : absent("lenderPipelineMetrics"))
    const decided = metricsOf ? metricsOf([{ id: "x1", status: "approved", created_at: "2026-11-01T00:00:00Z", approved_at: "2026-11-05T00:00:00Z" }, { id: "x2", status: "denied" }]) : null
    check("POSITIVE CONTROL (the r5-s7 pin, held) — one approved, one denied → 50% and 4.0 days", !!decided && decided.approvalRate === 50 && Math.abs((decided.avgProcessingDays ?? 0) - 4) < 0.01, decided)

    // The strip these checks drove (app/lender/components/os/lender-command-strip.tsx) was retired after lane TG unmounted it:
    // its survivor is Today's focus (withLenderApplicationFocus, lib/intelligence/user-type-briefs/types.ts), which counts
    // through the same lenderApplicationStage rule, with the in-progress count on the pipeline panel below. The rule kept:
    // the review count the lender is asked for is the pipeline's Pending, and the application opens through ONE link.
    const TY = await load("lib/intelligence/user-type-briefs/types.ts")
    const focus = fn(TY, "withLenderApplicationFocus")
    const rows = apps.map((a, i) => ({ id: a.id, status: a.status, applicationUrl: i === 2 ? "https://apply.example/loans/HL-1" : null, borrower: `Borrower ${i + 1}` }))
    const quietLenderBrief = { userId: "u-lender", userType: "lender", brokerageId: "b-1", briefingDate: "2026-11-05", summary: "Quiet day.", priorities: [], metrics: [], generatedAt: "2026-11-05T00:00:00Z" }
    const led: any = focus ? focus(quietLenderBrief, { ok: true, rows }) : null
    const review = (led?.priorities ?? []).filter((p: any) => String(p.id).endsWith("review"))
    check("NEGATIVE (red at base) — Today's focus (the retired strip's survivor) asks for the pipeline's Pending reviews: one review priority for its 1 Pending, naming Borrower 3",
      !!led && !!m && m.pending === 1 && review.length === 1 && review[0].title === "Review Borrower 3's application", led?.priorities ?? absent("withLenderApplicationFocus"))
    const opens = (review[0]?.ctas ?? []).filter((c: any) => c.label === "Open application")
    check("NEGATIVE (red at base) — \"Open application\" is ONE link, to the lender's own page",
      opens.length === 1 && opens[0].href === "https://apply.example/loans/HL-1", review[0]?.ctas ?? absent("withLenderApplicationFocus"))

    const MV = P.LenderPipelineMetricsView
    const mv = MV && m ? visible(render(h(MV, { metrics: m }))) : ""
    check("NEGATIVE (red at base) — the pipeline prints \"Approved volume\" (it printed the approved loans as \"Total Volume\") and the four stage tiles",
      /Approved volume \$750,000/.test(mv) && !/Total Volume/.test(mv) && /1 Needs review/.test(mv) && /1 In progress/.test(mv) && /2 Approved/.test(mv) && /1 Denied/.test(mv), mv.slice(0, 400) || absent("LenderPipelineMetricsView"))

    // the lender brief, driven: open = status not terminal (the dashboard's "Open files"), not stage ∉ (closed, cancelled)
    const UL = "00000000-0000-4000-8000-0000000000e1", L1 = "00000000-0000-4000-8000-0000000000e2", B1 = "00000000-0000-4000-8000-0000000000c1"
    const tx = (n: number, status: string, stage: string, updatedDays: number, address: string, close: number | null) =>
      ({ id: `00000000-0000-4000-8000-0000000000f${n}`, status, stage, updated_at: isoAt(updatedDays), property_address: address, close_date: close === null ? null : isoDay(close) })
    G.__SF.db = fakeDb({
      user_role_assignments: [{ user_id: UL, role: "vendor", vendor_id: L1, brokerage_id: B1 }],
      vendors: [{ id: L1, name: "Harborline Lending", category: "lender" }],
      vendor_assignments: [1, 2, 3].map((n) => ({ id: `la${n}`, vendor_id: L1, brokerage_id: B1, transaction_id: `00000000-0000-4000-8000-0000000000f${n}` })),
      transactions: [tx(1, "closed", "closing", -10, "1 Closed Ct", null), tx(2, "under_contract", "under_contract", -10, "2 Stalled St", null), tx(3, "under_contract", "under_contract", 0, "3 Fresh Ln", 3)],
      ai_daily_briefings: [],
    })
    const lenderBrief = fn(await load("lib/intelligence/user-type-briefs/tc-compliance-lender-vendor.ts"), "generateLenderBrief")
    const lb: any = lenderBrief ? await quiet(() => lenderBrief({ userId: UL, brokerageId: B1, forceRegenerate: true })) : null
    const lm = (label: string) => (lb?.metrics ?? []).find((x: any) => x.label === label)?.value
    const stuck = (lb?.priorities ?? []).find((p: any) => /stalled/.test(p.title))
    check("NEGATIVE (red at base) — a CLOSED loan whose stage was never moved is neither active nor stalled (Active loans 2, one stalled, named, opening the pipeline)",
      lm("Active loans") === 2 && lm("Stalled (5d+)") === 1 && !!stuck && /2 Stalled St/.test(stuck.body) && !/1 Closed Ct/.test(JSON.stringify(lb)) && stuck.ctas?.[0]?.href === "/lender/pipeline",
      lb ? { metrics: lb.metrics, stuck } : absent("generateLenderBrief"))
    check("POSITIVE CONTROL (the r5-s7 pin, held) — a closing this week still opens the lender's own closing file",
      (lb?.priorities ?? []).some((p: any) => /3 Fresh Ln/.test(p.title) && /^\/lender\/underwriting\//.test(p.ctas?.[0]?.href ?? "")), lb?.priorities)
  }

  // ═══ E. TITLE ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · title portal: the alert names its file in the right number; the overview carries the count")
  {
    const TO = await load("app/title/components/os/title-operations-panel.tsx")
    const banner = fn(TO, "titleBanner"), buckets = fn(TO, "titleFileBuckets"), open = fn(TO, "openFileCount")
    const bk = buckets ? buckets([{ status: "under_contract", hasTitleIssue: true }, { status: "under_contract" }, { status: "closed" }]) : null
    const one = banner && bk ? banner(bk, { issuesChecked: true, closingSoon: 0, issueAddresses: ["210 Gulf Breeze Pkwy"] }) : null
    check("NEGATIVE (red at base) — one file with a title issue: \"this file\", named by its address (it said \"these files\" and named none)",
      !!one && /this file/.test(one.detail) && /210 Gulf Breeze Pkwy/.test(one.detail) && !/these files/.test(one.detail), one ?? absent("titleBanner"))
    const two = banner && bk ? banner({ ...bk, issue: 2 }, { issuesChecked: true, closingSoon: 0, issueAddresses: ["1 A St", "2 B St"] }) : null
    check("and two files keep the plural and name both", !!two && /these files/.test(two.detail) && /1 A St; 2 B St/.test(two.detail), two)
    const Panel = TO.TitleOperationsPanel
    const ov = Panel && bk && open ? visible(render(h(Panel, { buckets: bk, closingSoon: 0 }))) : ""
    check("the overview states the assigned and open counts the removed tiles repeated (3 files assigned · openFileCount open)",
      !!open && !!bk && new RegExp(`3 files assigned to you · ${open(bk)} open`).test(ov), ov.slice(0, 300))
    const page = code("app/title/dashboard/page.tsx")
    check("NEGATIVE (red at base) — no stat tiles repeating the overview, and the /portal/title link is named for what it opens (not \"Client portal\")",
      !/label:\s*['"]Files assigned['"]/.test(page) && !/Client portal/i.test(page) && /issueAddresses/.test(page))

    const AF = await load("app/(external-portal)/components/os/external-active-files-panel.tsx")
    const af = AF.ExternalActiveFilesPanel ? visible(render(h(AF.ExternalActiveFilesPanel, { partnerType: "title", partnerId: "t", files: [{ id: "f1", transactionId: "x", propertyAddress: "1 Main St", status: "pending", actionRequired: true }] }))) : ""
    check("POSITIVE CONTROL — the active-files panel renders on both trees (it lists 1 Main St)", /1 Main St/.test(af), af.slice(0, 200))
    check("NEGATIVE (red at base) — one file needing action reads \"1 needs action\" (the badge read \"1 Need Action\")", /1 needs action/.test(af) && !/Need Action/.test(af), af.slice(0, 300))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_SF_PASS" : "WAVE159_SF_FAIL")
  console.log("BLIND SPOTS: server render only — client effects (the panels' own reads, clicks, \"Show all\" expanding) do not run; the fake database implements eq/neq/in/not-in/not-is/is/gte/lte/gt/lt/limit/head-count and ONE level of embeds, and ignores order/or/range; the vendor and title dashboards are judged by their source and by the functions and components they render (the page functions are rendered whole by test:wave159-r5-s7); layout at 390 px (min-w-0, wrapping) is not measured here — it is listed file:line in the lane report; prioritizeInbox (a \"use server\" action) is judged by source, its rule by threadsAwaitingReply driven.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_SF_FAIL"); process.exit(1) })
