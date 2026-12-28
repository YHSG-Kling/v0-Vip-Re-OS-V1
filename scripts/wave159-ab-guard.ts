#!/usr/bin/env tsx
/**
 * scripts/wave159-ab-guard.ts (npm run test:wave159-ab) — WAVE 159 · ROUND QZ · SCREEN PASS 12 · FIX LANE AB (seller-portal).
 *
 * Finding (scores-final3/score-G5.md, correctness 3 at 1440): the floating chat launcher carried a red "1" while the page said
 * "Nothing new yet in showing feedback or messages". What each one counts:
 *   - the launcher's "1" was drawn whenever the launcher had not yet been opened on this page (`!hasOpened`): a count of NOTHING;
 *     its only real count is the AI assistant's replies that finished while its panel was out of view (sessionStorage per tab);
 *   - the sentence reads showing feedback and the Messages thread with the agent (client_portal_messages).
 * They count different things, so: the made-up "1" is gone, the real count is said in words ("1 new reply from your AI
 * assistant") at every width, and the sentence names the thread it measured ("messages with your agent").
 *
 *   L  LAUNCHER   no badge when nothing is unread; the count in words when something is; the count clears whenever the panel is
 *                 in view (restoring a minimized panel kept it); the Live button keeps clear of the labelled button.
 *   M  MESSAGES   the seller home's Messages count reads the CHECK's direction ("agent_to_client"), not "inbound" (no writer
 *                 stores it, so the count was always 0), and says "N new".
 *   Q  QUIET LINE the "Nothing new yet" line names what it measured: "messages with your agent".
 *   N  NEXT       "Next for you" carries its own action where its line asks for one (escrow → the calendar, which lists the
 *                 deal's dates and the documents waiting on the seller); none where nothing is needed.
 *   D  ONE DOOR   with an accepted offer the page links to Messages once (the "Questions about your sale" card), not twice.
 *   V  VENDORS    a pro already on the deal shows once (Active Vendor Team), not again among the recommendations; with an
 *                 accepted offer the recommendations hold no listing-prep pros; the bottom row lays out by the cards it holds.
 *   R  SCRIPT     package.json carries test:wave159-ab (the integrator registers it in the chain).
 *
 * Every check is red at base and green after; each NEGATIVE carries its POSITIVE CONTROL in the same check.
 *
 * Red at base:  W159AB_ROOT=<an export of 8db4dd7a3> npx tsx scripts/wave159-ab-guard.ts
 * Run:          npx tsx scripts/wave159-ab-guard.ts
 * Last lines:   N passed, M failed · WAVE159_AB_PASS | WAVE159_AB_FAIL · BLIND SPOTS
 * Harness: scripts/wave159-ya-guard.ts's (a fake database that honours filters and the select list; react-dom/server; every
 * app/actions/* module stubbed). Writes nothing, calls no provider, touches no database.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159AB_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments removed (strings kept: the copy under test IS strings) — a tombstone naming the old code is not a use. */
const code = (f: string) => stripComments(raw(f))

// ── the fake database (wave159-ya's): filters applied, the SELECT LIST HONOURED ──────────────────────────────────────────────
type Row = Record<string, any>
type Op = ["eq" | "neq" | "gte" | "lte" | "in", string, unknown]
function splitTop(s: string): string[] {
  const out: string[] = []; let d = 0, cur = ""
  for (const ch of s) { if (ch === "(") d++; if (ch === ")") d--; if (d === 0 && ch === ",") { out.push(cur); cur = ""; continue } cur += ch }
  if (cur.trim()) out.push(cur)
  return out.map((x) => x.trim()).filter(Boolean)
}
function project(row: Row, sel: string | null): Row {
  if (!sel || splitTop(sel).some((i) => i === "*")) return { ...row }
  const out: Row = {}
  for (const item of splitTop(sel.replace(/\s+/g, " "))) {
    const embed = /^(?:([A-Za-z_]\w*)\s*:\s*)?([A-Za-z_]\w*)(?:!\w+)?\s*\(/.exec(item)
    if (embed) { const name = embed[1] ?? embed[2]; out[name] = row[name] ?? row[embed[2]] ?? null; continue }
    const m = /^(?:([A-Za-z_]\w*)\s*:\s*)?([A-Za-z_]\w*)(?:::\w+)?$/.exec(item)
    if (m) out[m[1] ?? m[2]] = row[m[2]] === undefined ? null : row[m[2]]
  }
  return out
}
function fakeDb(tables: Record<string, Row[]>, refuse: ReadonlySet<string> = new Set()) {
  const refusal = (table: string) => ({ data: null, error: { message: `permission denied for table ${table}`, code: "42501" } })
  const from = (table: string) => {
    const filters: Op[] = []
    let single: "none" | "maybe" | "one" = "none"
    let sel: string | null = null
    const match = (r: Row) => filters.every(([op, col, v]) =>
      op === "eq" ? r[col] === v : op === "neq" ? r[col] !== v : op === "gte" ? String(r[col]) >= String(v) : op === "lte" ? String(r[col]) <= String(v) : (v as unknown[]).includes(r[col]))
    const run = () => {
      if (refuse.has(table)) return refusal(table)
      const rows = (tables[table] ?? []).filter(match).map((r) => project(r, sel))
      if (single !== "none") return { data: rows[0] ?? null, error: single === "one" && !rows[0] ? { message: "no rows", code: "PGRST116" } : null }
      return { data: rows, error: null }
    }
    const noop = () => b
    const b: any = {
      select: (s?: string) => { sel = s ?? "*"; return b },
      order: noop, limit: noop, or: noop, not: noop, is: noop, range: noop, filter: noop, contains: noop, overlaps: noop, ilike: noop, match: noop, textSearch: noop,
      eq: (c: string, v: unknown) => { filters.push(["eq", c, v]); return b },
      neq: (c: string, v: unknown) => { filters.push(["neq", c, v]); return b },
      gte: (c: string, v: unknown) => { filters.push(["gte", c, v]); return b },
      lte: (c: string, v: unknown) => { filters.push(["lte", c, v]); return b },
      in: (c: string, v: unknown[]) => { filters.push(["in", c, v]); return b },
      maybeSingle: () => { single = "maybe"; return Promise.resolve(run()) },
      single: () => { single = "one"; return Promise.resolve(run()) },
      then: (res: any, rej: any) => Promise.resolve(run()).then(res, rej),
    }
    return b
  }
  return { from, tables, rpc: async () => ({ data: null, error: null }), auth: { getUser: async () => ({ data: { user: null }, error: null }) } }
}

// ── seams: modules load from ROOT; Next-only specifiers and server actions are stubbed ────────────────────────────────────────
const G = globalThis as any
G.__AB = { React: null as any, db: fakeDb({}), act: {} as Record<string, unknown>, toolkit: null as any, vendors: [] as Row[] }
const S = "globalThis.__AB"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export function redirect(to){ throw new Error('redirect ' + to) }; export function notFound(){ throw new Error('notFound') }",
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.db }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.db }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.db }`,
}
const SELLER_HOME = "app/portal/[contactId]/seller-home.tsx"
const ASSISTANT = "app/components/features/portal/ai/PortalAIAssistant.tsx"
const LAUNCHER = "app/components/features/portal/ai/PortalChatLauncher.tsx"
const TOOLKIT = "app/components/portal/ContactVendorToolkitCard.tsx"
const FACTS = "app/components/features/portal/portal-facts.ts"
const PARENT_STUBS: Array<{ parent: string; spec: string; code: () => string }> = [
  // the seller home: its async server children are judged by their own guards; the toolkit RECORDS the props it was handed
  ...["./components/seller-mode/ShareMyHomeCard:ShareMyHomeCard", "@/app/components/portal/HomeValueReportCard:HomeValueReportCard",
    "@/app/components/negotiation/negotiation-mirror-panel:NegotiationMirrorPanel", "@/app/components/portal/milestone-education-panel:MilestoneEducationPanel"].map((x) => {
    const [spec, name] = x.split(":"); return { parent: SELLER_HOME, spec, code: () => `export function ${name}(){ return null }; export default ${name}` }
  }),
  { parent: SELLER_HOME, spec: "@/app/components/portal/ContactVendorToolkitCard", code: () => `export function ContactVendorToolkitCard(p){ ${S}.toolkit = p; return null }; export default ContactVendorToolkitCard` },
  { parent: SELLER_HOME, spec: "@/lib/kernel/portal", code: () => "export function selectClientMilestones(rows){ return rows ?? [] }" },
  // the assistant: the AI SDK's chat hook answers "nothing said yet" (server rendering runs no effect and sends nothing)
  { parent: ASSISTANT, spec: "@ai-sdk/react", code: () => "export function useChat(){ return { messages: [], sendMessage(){}, status: 'ready', setMessages(){} } }" },
  { parent: ASSISTANT, spec: "ai", code: () => "export class DefaultChatTransport { constructor(o){ this.o = o } }" },
  { parent: LAUNCHER, spec: "@/app/components/features/ai-avatar-chat/AgentsWidget", code: () => "export function AgentsWidget(){ return null }" },
  // the vendor toolkit, DRIVEN: the resolver answers from the fixture
  { parent: TOOLKIT, spec: "@/lib/vendor-marketplace/resolve-contact-vendors",
    code: () => `export function buildVendorAudienceTags(){ return { audienceTags: [], stage: 'listing' } }; export async function resolveContactVendors(){ return ${S}.vendors }` },
]
function actionStub(file: string | URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return typeof f === "function" ? f(...a) : f !== undefined ? f : { ok: false, success: false, error: "guard stub" } }`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
function alias(spec: string): string {
  const a = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`)) : aliasPath(spec.slice(2))
  return a ? pathToFileURL(a).href : realUrl(spec.slice(2))
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    for (const p of PARENT_STUBS) if (spec === p.spec && parent === realUrl(p.parent)) return { url: dataUrl(p.code()), shortCircuit: true }
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:")) return r
    const url = String(r.url ?? "")
    const path = url.split("?")[0]
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
const quiet = async <T>(f: () => Promise<T>): Promise<T | { threw: string }> => {
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (err) { return { threw: String((err as Error)?.message ?? err).slice(0, 300) } } finally { console.error = e; console.warn = w }
}
/** the opening tag of the first element carrying `attr` (and its markup up to the matching close of the same tag name, shallow) */
const tagWith = (html: string, attr: string) => { const at = html.indexOf(attr); if (at < 0) return null; const s = html.lastIndexOf("<", at); return html.slice(s, html.indexOf(">", at) + 1) }

const B1 = "11111111-1111-4111-8111-111111111111"
const C1 = "f0000000-0000-4000-8000-000000000001", L1 = "d0000000-0000-4000-8000-000000000001", T1 = "c0000000-0000-4000-8000-000000000001"

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__AB.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (err) { return `THREW ${String((err as Error)?.message ?? err).slice(0, 300)}` } finally { console.error = e } }
  const renderPage = async (Page: any, props: any = {}): Promise<string> => {
    if (typeof Page !== "function") return "NOT LOADED"
    const r = await quiet(async () => render(await Page(props)))
    return typeof r === "string" ? r : `THREW ${r.threw}`
  }
  console.log(`wave159-ab-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  // ═══ L. THE LAUNCHER ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("L · the chat launcher counts only what it opens, and says what the count is")
  const AS = await load(ASSISTANT)
  const LA = await load(LAUNCHER)
  {
    const Assistant = AS.default
    const props = { contact: { id: C1, first_name: "Helen" }, contactId: C1, isBuyer: false, isSeller: true, persona: "downsizer" }
    const fresh = Assistant ? render(h(Assistant, props)) : `NOT LOADED ${AS.__err}`
    const docked = Assistant ? render(h(Assistant, { ...props, dockedBelowSm: true })) : ""
    const closedButton = (html: string) => { const t = tagWith(html, 'aria-label="Open AI assistant'); if (!t) return null; const s = html.indexOf(t); return html.slice(s, html.indexOf("</button>", s) + 9) }
    const hasCount = (html: string | null) => !!html && /\d/.test(visible(html))
    const label = fn(AS, "assistantUnreadLabel")
    const ac = code(ASSISTANT)
    // The labelled branch cannot be RENDERED here: server rendering runs no effect, so the count restored from sessionStorage is
    // always 0 (the closed button is the component's own, not an export — orphan-exports). Its rule is read from stripped source:
    // the closed launcher is AssistantClosedButton fed the one count, and its LAST return (the labelled one) prints the label's
    // badge and words, names the button with label.full, and carries no `hidden` class.
    const fnBody = (src: string, name: string) => { const s = src.search(new RegExp(`function ${name}\\b`)); if (s < 0) return ""; const e = src.indexOf("\n}\n", s); return src.slice(s, e < 0 ? undefined : e) }
    const labelledBranch = (src: string) => { const b = fnBody(src, "AssistantClosedButton"); const i = b.lastIndexOf("return ("); return i < 0 || !/if \(!label\)/.test(b) ? "" : b.slice(i) }
    const labelledOk = (seg: string) => !!seg && /\{label\.badge\}/.test(seg) && /\{label\.words\}/.test(seg) && /aria-label=\{`[^`]*\$\{label\.full\}`\}/.test(seg) && !/\bhidden\b/.test(/className="([^"]*)"/.exec(seg)?.[1] ?? "hidden")
    const seg = labelledBranch(ac)
    const SPECIMEN_HIDDEN = "function AssistantClosedButton({ unread }) {\n  const label = assistantUnreadLabel(unread)\n  if (!label) { return (<b/>) }\n  return (\n    <button className=\"hidden sm:flex\" aria-label={`Open AI assistant — ${label.full}`}><span>{label.badge}</span><span>{label.words}</span></button>\n  )\n}\n"
    check("L1 NEGATIVE (red at base: the closed launcher drew \"1\" until first opened — a count of nothing) — with nothing unread the closed launcher, docked or not, carries no number, and its count is the assistant's own: its words come from assistantUnreadLabel (\"1 new reply from your AI assistant\", \"2 new replies …\", 12 → \"9+\", 0 → no label at all); POSITIVE CONTROL: the count finder sees the base's badge in a specimen",
      !!closedButton(fresh) && !hasCount(closedButton(fresh)) && !!closedButton(docked) && !hasCount(closedButton(docked))
        && hasCount(`<button aria-label="Open AI assistant"><svg></svg><span class="absolute bg-destructive">1</span></button>`)
        && !!label && label(0) === null && label(-1) === null && label(1)?.full === "1 new reply from your AI assistant" && label(1)?.badge === "1"
        && label(2)?.full === "2 new replies from your AI assistant" && label(2)?.short === "2 new replies" && label(12)?.badge === "9+" && label(12)?.full === "12 new replies from your AI assistant"
        && /<AssistantClosedButton unread=\{unreadCount\}/.test(ac),
      { fresh: closedButton(fresh) ?? fresh.slice(0, 300), label: label ? label(2) : absent("assistantUnreadLabel") })
    const dockedTag = tagWith(docked, 'aria-label="Open AI assistant"') ?? ""
    const header = fn(LA, "PortalAssistantHeaderButton") ? render(h(LA.PortalAssistantHeaderButton)) : `NOT LOADED ${LA.__err}`
    const lc = code(LAUNCHER)
    check("L2 NEGATIVE — an unread reply is said at EVERY width: the labelled button prints the label's count and words, is named \"Open AI assistant — <label.full>\", and is never hidden below sm (where the header's plain icon has no room for words); the header's icon carries no number; the Live button leaves the corner exactly when the labelled button is drawn (assistantUnreadLabel's rule, not a restated one); POSITIVE CONTROL: with nothing unread the docked button is still hidden below sm (rendered: hidden sm:flex — lane SC1's dock unchanged), and the branch reader refuses a specimen whose labelled button is hidden below sm",
      labelledOk(seg) && !labelledOk(labelledBranch(SPECIMEN_HIDDEN)) && !!labelledBranch(SPECIMEN_HIDDEN)
        && /\bhidden sm:flex\b/.test(dockedTag) && !/\bhidden\b/.test(tagWith(fresh, 'aria-label="Open AI assistant"') ?? "hidden") && !/\d/.test(visible(header)) && /data-portal-assistant-header/.test(header)
        && /onUnreadChange=\{setAssistantUnread\}/.test(lc) && /liveInCorner\s*=\s*headerDock && !assistantUnreadLabel\(assistantUnread\)/.test(lc) && /\$\{liveInCorner \? "bottom-4 sm:bottom-24" : "bottom-24"\}/.test(lc),
      { labelled: seg.slice(0, 300) || absent("AssistantClosedButton"), dockedTag, header: visible(header) })
    const CLEARS_IN_VIEW = /useEffect\(\(\) => \{\s*if \(!isOpen \|\| isMinimized\) return\s*setUnreadCount\(0\)[\s\S]{0,200}?\}, \[isOpen, isMinimized/
    check("L3 NEGATIVE — the count clears whenever the panel is IN VIEW (open and not minimized), not only in handleOpen: restoring a minimized panel shows the replies, and closing it afterwards drew a count of replies already read; the minimized bar says an unread reply in the same words; nothing reads `hasOpened`; POSITIVE CONTROL: the finder rejects the base's handleOpen-only clearing in a specimen and still counts replies only while the panel is out of view",
      CLEARS_IN_VIEW.test(ac) && !/\bhasOpened\b/.test(ac) && /unreadLabel\.short/.test(ac) && /if \(!isOpen \|\| isMinimized\) \{\s*setUnreadCount/.test(ac)
        && !CLEARS_IN_VIEW.test("const handleOpen = useCallback(() => { setIsOpen(true); setIsMinimized(false); setUnreadCount(0) }, [unreadStorageKey])"),
      { clears: CLEARS_IN_VIEW.test(ac), hasOpened: /\bhasOpened\b/.test(ac) })
  }

  // ═══ THE SELLER HOME, rendered on its own code with its data doors answering from a fixture (wave159-ya's way) ═══════════
  const HOME = await load(SELLER_HOME)
  const listing = { id: L1, seller_contact_id: C1, address: "120 Marsh Hawk Lane", city: "Destin", state: "FL", list_price: 389000, status: "active", listing_status: "active",
    listing_date: "2026-11-17", go_live_date: "2026-11-17", dom: 40, bedrooms: 3, bathrooms: 2, square_feet: 1800, description: null, primary_photo_url: null }
  const dashboard = (over: Row = {}) => ({ contactId: C1, contactName: "Helen", listing, metrics: null, transactionId: null, agentId: null,
    showingStats: { thisWeek: 0, total: 0, avgRating: null }, recentFeedback: [], offerSummary: { total: 0, highest: null, accepted: null, pending: 0 },
    accessDenied: false, feedbackUnavailable: false, dealStatus: null, dealUnavailable: false, ...over })
  const VENDORS = [
    { id: "va1", status: "confirmed", assignment_type: "lender", vendor: { id: "v-lend", business_name: "Harborline Lending", vendor_type: "lender" } },
    { id: "va2", status: "in_progress", assignment_type: "title", vendor: { id: "v-title", business_name: "Keystone Title & Escrow", vendor_type: "title" } },
  ]
  const ESCROW = { transactionId: T1, dealStatus: "under_contract" }
  const home = async (dashOver: Row = {}, opts: { messages?: Row[]; vendors?: { assignments: Row[]; error: string | null } } = {}): Promise<string> => {
    G.__AB.db = fakeDb({ client_portal_messages: opts.messages ?? [], learning_assignments: [], transparency_updates: [] })
    G.__AB.toolkit = null
    // the preview reads through the Messages page's gated reader (getPortalMessages, oldest first, as the action returns them)
    const thread = [...(opts.messages ?? [])].sort((x: any, y: any) => String(x.created_at).localeCompare(String(y.created_at)))
    G.__AB.act = { getSellerDashboardData: dashboard(dashOver), getMarketPosition: { report: null, comparison: null }, getSellerVendors: opts.vendors ?? { assignments: VENDORS, error: null }, getShowingInsights: null,
      getPortalMessages: { success: true, messages: thread } }
    const out = HOME.default ? await renderPage(HOME.default, { contactId: C1 }) : `NOT LOADED ${HOME.__err}`
    G.__AB.act = {}
    return out
  }
  const quietLine = (t: string) => t.match(/Nothing new yet in [^—]*—/)?.[0] ?? ""

  // ═══ M. MESSAGES COUNT ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("M · the Messages card counts the agent's unread messages in the CHECK's own spelling")
  {
    const msg = (over: Row) => ({ id: `m-${Math.random().toString(36).slice(2, 8)}`, contact_id: C1, body: "The inspection is on Tuesday at 10.", created_at: "2026-12-20T10:00:00Z", read_at: null, direction: "agent_to_client", ...over })
    const unread = await home({}, { messages: [msg({})] })
    const read = await home({}, { messages: [msg({ read_at: "2026-12-21T09:00:00Z" }), msg({ direction: "client_to_agent" })] })
    const vocab = (await load("scripts/check-vocabularies.ts"))?.CHECK_VOCABULARIES?.client_portal_messages?.direction as string[] | undefined
    const literals = (src: string) => [...src.matchAll(/\.direction\s*===\s*"([^"]+)"/g)].map((m) => m[1])
    const used = literals(code(SELLER_HOME))
    check("M1 NEGATIVE (red at base: it compared \"inbound\", which no writer stores, so the count was always 0) — an unread message FROM the agent puts \"1 new\" on the Messages card, and every direction the seller home compares is in the CHECK's vocabulary (scripts/check-vocabularies.ts: agent_to_client, client_to_agent); POSITIVE CONTROL: a read message and the seller's own message put no count on the card, and the literal finder sees \"inbound\" in a specimen as outside the vocabulary",
      /data-unread-agent-messages="1"/.test(unread) && /Messages 1 new/.test(visible(unread)) && !/data-unread-agent-messages/.test(read) && /Messages/.test(visible(read))
        && !!vocab && used.length > 0 && used.every((d) => vocab.includes(d)) && literals(`m.direction === "inbound"`).join() === "inbound" && !vocab.includes("inbound"),
      { used, vocab, unread: visible(unread).match(/Messages.{0,30}/)?.[0] ?? HOME.__err ?? visible(unread).slice(0, 200) })
  }

  // ═══ Q. THE QUIET LINE ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("Q · the \"Nothing new yet\" line names what it measured — the thread with the agent, not the AI assistant's chat")
  const activeHtml = await home()
  const escrowHtml = await home(ESCROW)
  {
    const withMessage = await home({}, { messages: [{ id: "m1", contact_id: C1, body: "Hi Helen", direction: "agent_to_client", read_at: "2026-12-21T09:00:00Z", created_at: "2026-12-20T10:00:00Z" }] })
    const qa = quietLine(visible(activeHtml)), qe = quietLine(visible(escrowHtml)), qm = quietLine(visible(withMessage))
    check("Q1 NEGATIVE (red at base: \"…or messages —\") — with nothing in the thread the line says \"messages with your agent\" (active and in escrow); POSITIVE CONTROL: with a message in the thread the line names no messages and the Messages card renders instead",
      /messages with your agent —/.test(qa) && /Nothing new yet in showing feedback or messages with your agent —/.test(qe) && !!qm && !/messages/.test(qm) && /data-unread-agent-messages|View All/.test(withMessage),
      { qa, qe, qm })
  }

  // ═══ N. NEXT FOR YOU ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("N · \"Next for you\" carries its own action where its line asks for one")
  {
    const actionTag = (html: string) => tagWith(html, "data-next-for-you-action")
    const cal = raw("app/portal/[contactId]/calendar/page.tsx")
    check("N1 NEGATIVE (red at base: no action of its own) — in escrow \"Next for you\" (watch the dates, answer document requests) links to the seller's calendar, the page that lists the deal's dates and the documents waiting on them; POSITIVE CONTROL: an active listing's line (\"nothing else is needed from you today\") carries no button, and the calendar page does read transaction_milestones, transaction_deadlines and client_documents",
      !!actionTag(escrowHtml) && new RegExp(`href="/portal/${C1}/calendar"`).test(actionTag(escrowHtml) ?? "") && /See your dates and requests/.test(visible(escrowHtml))
        && !actionTag(activeHtml) && /data-next-for-you=""/.test(activeHtml) && /transaction_milestones/.test(cal) && /transaction_deadlines/.test(cal) && /from\("client_documents"\)/.test(cal),
      { escrow: actionTag(escrowHtml), active: actionTag(activeHtml) })
  }

  // ═══ D. ONE DOOR TO MESSAGES ═══════════════════════════════════════════════════════════════════════════════════════════
  section("D · with an accepted offer the page links to Messages once")
  {
    const doors = (html: string) => (html.match(new RegExp(`href="/portal/${C1}/messages"`, "g")) ?? []).length
    check("D1 NEGATIVE (red at base: the \"Questions about your sale\" card AND Quick links' \"Message your agent\") — in escrow the page has ONE link to Messages, the card's \"Ask about the contract or closing\"; POSITIVE CONTROL: an active listing (whose request card holds no Messages link) keeps \"Message your agent\" in Quick links, and the counter sees two links in a specimen",
      doors(escrowHtml) === 1 && /Ask about the contract or closing/.test(visible(escrowHtml)) && !/Message your agent/.test(visible(escrowHtml))
        && doors(activeHtml) === 1 && /Message your agent/.test(visible(activeHtml)) && doors(`<a href="/portal/${C1}/messages">a</a><a href="/portal/${C1}/messages">b</a>`) === 2,
      { escrow: doors(escrowHtml), active: doors(activeHtml) })
  }

  // ═══ V. VENDORS ONCE ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("V · a pro on the deal shows once; with an accepted offer no listing-prep pro is recommended")
  {
    await home(ESCROW)
    const handed = G.__AB.toolkit?.excludeVendorIds
    await home(ESCROW, { vendors: { assignments: [], error: "permission denied for table vendor_assignments" } })
    const handedRefused = G.__AB.toolkit?.excludeVendorIds
    const TK = await load(TOOLKIT)
    const pros = [{ id: "v-lend", name: "Harborline Lending", category: "lender", preferred: true }, { id: "v-photo", name: "Lumen Coastal Photography", category: "photographer" },
      { id: "v-title", name: "Keystone Title & Escrow", category: "title" }, { id: "v-move", name: "Bayside Movers", category: "mover" }]
    G.__AB.vendors = pros
    const card = async (p: Row) => { G.__AB.db = fakeDb({ contacts: [{ id: C1, brokerage_id: B1, team_id: null, contact_type: "seller", contact_persona: null, buyer_stage: null }], vendor_ratings: [] }); return TK.ContactVendorToolkitCard ? visible(render(await TK.ContactVendorToolkitCard({ contactId: C1, portalView: "seller", ...p }))) : `NOT LOADED ${TK.__err}` }
    const without = await card({ listingStatus: "active", excludeVendorIds: ["v-lend", "v-title"] })
    const all = await card({ listingStatus: "active" })
    const PF = await load(FACTS)
    const team = fn(PF, "sellerVendorTeam")
    const uc = team ? team("under_contract", pros).vendors.map((v: Row) => v.id).join() : "", pend = team ? team("pending", pros).vendors.map((v: Row) => v.id).join() : ""
    const act = team ? team("active", pros).vendors.map((v: Row) => v.id).join() : ""
    check("V1 NEGATIVE (red at base: Harborline Lending and Keystone Title & Escrow in both adjacent cards) — the seller home hands the recommendations card the ids of the pros already on the deal (getSellerVendors), the card leaves them out, and with an accepted offer it recommends no listing-prep pro (the vocabulary's \"Listing prep & marketing\" group — a photographer \"through inspections, the appraisal and closing\"); POSITIVE CONTROL: with nothing handed the card lists every pro, a refused assignments read leaves nothing out, and an active listing keeps the photographer",
      JSON.stringify(handed) === JSON.stringify(["v-lend", "v-title"]) && Array.isArray(handedRefused) && handedRefused.length === 0
        && !/Harborline|Keystone/.test(without) && /Lumen Coastal Photography/.test(without) && /Harborline Lending/.test(all) && /Keystone Title/.test(all)
        && uc === "v-lend,v-title,v-move" && pend === uc && act === "v-lend,v-photo,v-title,v-move",
      { handed, handedRefused, without: without.slice(0, 200), uc, act })
    const row = tagWith(activeHtml, "data-seller-bottom-row") ?? ""
    check("V2 NEGATIVE (red at base: the row was sized by a count that took the toolkit as always drawn) — the bottom row lays out by the cards it actually holds (auto-fit columns, each at least 18rem), so when the toolkit draws nothing the Active Vendor Team spans the row; POSITIVE CONTROL: the main row keeps its exact count (rowCols), and the class reader sees auto-fit in a specimen",
      /md:grid-cols-\[repeat\(auto-fit,minmax\(18rem,1fr\)\)\]/.test(row) && !/\bbottomCount\b/.test(code(SELLER_HOME)) && /rowCols\(mainCount\)/.test(code(SELLER_HOME))
        && /md:grid-cols-\[repeat\(auto-fit,minmax\(18rem,1fr\)\)\]/.test(`<div class="grid gap-6 md:grid-cols-[repeat(auto-fit,minmax(18rem,1fr))]">`),
      row || visible(activeHtml).slice(0, 200))
  }

  // ═══ R. SCRIPT ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("R · package.json carries the guard (the integrator registers it in the chain)")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return null } })()
    check("R1 NEGATIVE — package.json has test:wave159-ab → tsx scripts/wave159-ab-guard.ts; POSITIVE CONTROL: the reader sees test:wave159-ya's entry",
      pkg?.scripts?.["test:wave159-ab"] === "tsx scripts/wave159-ab-guard.ts" && pkg?.scripts?.["test:wave159-ya"] === "tsx scripts/wave159-ya-guard.ts", pkg?.scripts?.["test:wave159-ab"] ?? null)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_AB_PASS" : "WAVE159_AB_FAIL")
  console.log("BLIND SPOTS: no browser runs here. Server rendering runs no effect, so the count restored from sessionStorage is always 0 when",
    "rendered: the unlabelled launcher is RENDERED (docked and not), the label's words are the pure assistantUnreadLabel, and the labelled",
    "branch and the clear-on-view effect are read from stripped source (L2, L3) — a visual regression inside that branch is not seen. Widths are judged on",
    "class tokens, not pixels. The seller home is rendered with its action doors answering from a fixture; its async children are stubbed",
    "(the toolkit records its props and is driven separately). The AI chat's own replies are not generated here (no provider call).")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_AB_FAIL"); process.exit(1) })
