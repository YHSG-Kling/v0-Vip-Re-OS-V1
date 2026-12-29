/**
 * scripts/wave159-wh-guard.ts — `npm run test:wave159-wh` (wave 159 round QZ, screen pass 9f, fix lane WH).
 *
 * The Command Center for the owner (incl. the empty tenant), the office broker and the team lead, from the reviewer's pass-9
 * reading (scores-p9/score-W2f.md). Every check is RED at 57f406ff2 and green after; every absence check carries a positive
 * control that proves its finder still recognises the defect it was written for. Rules, not sentences: each check judges what
 * the markup or the code DOES (a class token, an element's place, a count, a boundary), never a paragraph's wording.
 *
 *   H1  LAYOUT — the floated decision rail keeps no bottom margin inside the work column (Tailwind's space-y gave it 24px, and a
 *       float's margin is part of what the next card narrows beside: "Who may decide" stayed narrow under an empty column).
 *   H2  LAYOUT — "Who may decide" FLOWS around the rail: the panel's `trailing` slot gives it no formatting context, and the
 *       inspector's `reflow` drops its box from 1280px, so its lines take the full width once the rail ends; page.tsx puts it
 *       there (not in `after`, where every card is a flow-root that stays narrow for its whole height).
 *   H3  TASK — the "Viewing" filter sits with the scope it narrows (the masthead's scope block), never alone on the board; only a
 *       seat that may switch has one.
 *   H4  TASK — empty and single-item states: no "Decisions for you 0" control, no zero chips; with one item the hero already
 *       points at (the Approvals page), no masthead control beside it — one route per destination.
 *   H5  RESP — a disclosure's subtitle stacks on its own line below sm (no two-part heading at 390): every <summary> holding a
 *       muted subtitle either wraps as a flex row or sets the subtitle `block … sm:inline`.
 *   H6  CORRECTNESS — "It would go to" is addressed to THIS viewer from the code's own selection: "You" when the pick is the
 *       viewer (approval-authority.ts inspectDecisionAuthority `decidedIsYou`), else the person plus ONE clause saying why it is
 *       not the viewer.
 *   H7  CORRECTNESS — a quarter where nothing ran says "Nothing to review yet": no "The standard held", no "went unread", no
 *       "Steady quarter" (lib/intelligence/quarterly-review.ts `quiet`).
 *   H8  SUBSTANCE — plain words on the decision card: "Proposed" (not "Source freshness"), an unscored confidence says no
 *       estimate was given (the row stays — owner item OI-P7-5), and no rationale says "CTA", "PLS", "+" or "etc.".
 *   H9  SUBSTANCE — the team lead's Approvals-page row says what the code already holds: the subject line and the compliance
 *       check's verdict (none recorded = "not run", never "cleared"); still one link, no button, no heading.
 *   H10 RESP — the newsletter excerpt is cut by code at a paragraph, sentence or word boundary — never mid-word.
 *   H11 SUBSTANCE — two or more areas not shown in a narrower view fold under ONE summary line; the names and the capacity note
 *       are inside it.
 *   H12 A11Y — the "Manager Trust" links are 44px targets.
 *   H13 CHAIN — the guard chain runs this guard exactly once, after test:wave159-vf.
 *
 * Harness: scripts/wave159-wc-guard.ts's — modules load from ROOT through react-dom/server; app/actions are stubs, the Supabase
 * clients are inert, fetch is blocked. ROOT = W159WH_ROOT or the cwd (red-at-base runs against an exported copy of the base
 * tree: `git archive 57f406ff2 | tar -x -C <dir>`, node_modules linked, W159WH_ROOT=<dir>).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, realpathSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159WH_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd() || process.env.W159WH_BASE === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (the WC harness): modules load from ROOT; Next-only specifiers, server actions and the Supabase clients are inert ─────
const G = globalThis as any
G.__WH = { React: null as any }
const S = "globalThis.__WH"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
/** A path's URL under ROOT AND its real path's URL — the base tree is an overlay whose unchanged entries are links into this
 *  tree, and the resolver hands back real paths, so a seam must recognise either spelling of the same file. */
const SEAMS = new Map<string, string[]>()
const seamUrls = (p: string): string[] => {
  const hit = SEAMS.get(p)
  if (hit) return hit
  const u = [realUrl(p)]
  try { const rp = pathToFileURL(realpathSync(join(ROOT, p))).href; if (!u.includes(rp)) u.push(rp) } catch { /* absent */ }
  SEAMS.set(p, u)
  return u
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const INERT_CLIENT = `(() => { const refuse = () => { throw new Error("the guard reaches no database") }; return new Proxy({}, { get: () => refuse }) })()`
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${INERT_CLIENT} }; export async function createServerClient(){ return ${INERT_CLIENT} }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${INERT_CLIENT} }`,
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
}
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
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (seamUrls("app/actions").some((u) => path.startsWith(`${u}/`)) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => seamUrls(k).includes(path))
    if (key) return { url: dataUrl(BY_URL[key]), shortCircuit: true }
    return r
  },
})
G.fetch = async () => { throw new Error("network blocked by the guard") }
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const decode = (s: string) => s.replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
const visible = (html: string) => decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()
const tagWith = (html: string, attr: RegExp) => [...html.matchAll(/<[a-z0-9]+\b[^>]*>/g)].map((m) => m[0]).find((t) => attr.test(t)) ?? ""
const classOf = (tag: string) => decode(/class="([^"]*)"/.exec(tag)?.[1] ?? "")
const hasClass = (cls: string, c: string) => cls.split(/\s+/).includes(c)
/** The markup of the first element whose opening tag matches `attr`, through its balanced closing tag. */
function elementWith(html: string, attr: RegExp, from = 0): string {
  const open = [...html.matchAll(/<([a-z0-9]+)\b[^>]*>/g)].find((m) => m.index! >= from && attr.test(m[0]))
  if (!open) return ""
  const tag = open[1], start = open.index!
  const re = new RegExp(`<${tag}\\b[^>]*>|</${tag}>`, "g")
  re.lastIndex = start
  let depth = 0
  for (let m = re.exec(html); m; m = re.exec(html)) {
    if (m[0].startsWith("</")) { depth--; if (depth === 0) return html.slice(start, m.index + m[0].length) }
    else if (!m[0].endsWith("/>")) depth++
  }
  return html.slice(start)
}
/** Every element of `html` with its opening tag matching `attr` (each through its balanced close). */
function elementsWith(html: string, attr: RegExp): string[] {
  const out: string[] = []
  for (const m of html.matchAll(/<([a-z0-9]+)\b[^>]*>/g)) if (attr.test(m[0])) out.push(elementWith(html, attr, m.index!))
  return out
}
/** The opening tags of an element's DIRECT children (its own tag excluded). */
function childTags(el: string): string[] {
  const out: string[] = []
  let depth = 0
  const VOID = /^<(br|hr|img|input|meta|link|source|wbr|area|col|embed|track|param)\b/
  for (const m of el.matchAll(/<\/?[a-z0-9]+\b[^>]*>/g)) {
    const t = m[0]
    if (t.startsWith("</")) { depth--; continue }
    if (depth === 1) out.push(t)
    if (!t.endsWith("/>") && !VOID.test(t)) depth++
  }
  return out
}

const P = {
  CC: "app/dashboard/admin/command-center/command-center-client.tsx",
  EF: "app/dashboard/admin/command-center/exceptions-first-panel.tsx",
  PAGE: "app/dashboard/admin/command-center/page.tsx",
  SW: "app/dashboard/admin/command-center/scope-switcher.tsx",
  QRC: "app/dashboard/admin/command-center/quarterly-review-card.tsx",
  ACC: "app/dashboard/admin/command-center/autonomy-accuracy-card.tsx",
  ALLOC: "app/dashboard/admin/command-center/allocation-card.tsx",
  QR: "lib/intelligence/quarterly-review.ts",
  SRC: "lib/kernel/approval-sources.ts",
  EXC: "lib/kernel/exceptions-first.ts",
  AUTH: "lib/kernel/approval-authority.ts",
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WH.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-wh-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  const [CC, EF, SW, QRC, ACC, ALLOC, QR, EXC, SRC] = await Promise.all([P.CC, P.EF, P.SW, P.QRC, P.ACC, P.ALLOC, P.QR, P.EXC, P.SRC].map(load))
  for (const [n, m] of Object.entries({ CC, EF, SW, QRC, ACC, ALLOC, QR, EXC, SRC })) if (m.__err) console.log(`  (load ${n}: ${m.__err})`)

  // ── fixtures (the WC shapes) ─────────────────────────────────────────────────────────────────────────────────────────────
  const NOW = new Date("2026-03-04T12:00:00Z")
  const ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const LABEL = (k: string) => EXC.EXCEPTION_CATEGORIES?.[k]?.label ?? k
  const activity = { status: "counted", total: 7, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }
  const exception = (over: Record<string, unknown> = {}) => ({ rank: 1, key: "human_intervention:sla_breached", category: "human_intervention", severity: "high", title: "2 overdue approvals", why: "Two drafts have waited more than a day.", count: 2, exposureCents: null, oldestAt: "2026-03-02T12:00:00Z", managers: ["campaign_orchestrator"], evidence: { table: "agent_actions", filter: "x", count: 2, via: "x", ids: ["a1", "a2"] }, door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, ...over })
  const categories = (published: number, withheld: number, keys: string[] = ORDER) => keys.slice(0, published + withheld).map((k, i) => ({ key: k, label: LABEL(k), reader: "", status: i < published ? "published" : "withheld", count: 0, reason: i < published ? null : "covers the whole brokerage" }))
  const view = (over: Record<string, unknown> = {}) => ({ headline: "", scope: "brokerage", activity, exceptions: [exception()], categories: categories(ORDER.length, 0), handledAutomatically: { total: 7, buckets: [{ key: "x", label: "Messages drafted", count: 7, byStatus: { completed: 7 } }], unbucketed: 0 }, ...over })
  const Panel = fn(EF, "ExceptionsFirstPanel")
  const panel = (p: Record<string, unknown>) => (Panel ? render(h(Panel, { view: view(), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, ...p })) : "")

  const act = (over: Record<string, unknown>) => ({ id: "x", brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: "2026-03-03T06:00:00Z", ageHours: 30, slaLevel: "breached", rationale: "The open house is Sunday.", actionInput: {}, compliance: { status: "clear", manager: "compliance_officer", findings: [] }, managedAgentSessionId: null, ...over })
  const AD = act({ id: "a1", queue: "ad_creative", actionType: "ad_creative", actionInput: { headline: "Your first home, step by step", primary_text: "Join the first-home path.", call_to_action: "LEARN_MORE", destination_url: "https://larkhaven.example/first-home", media_asset_url: null } })
  const railFor = fn(EF, "decisionRailFor"), Rail = fn(CC, "DecisionRail"), Provider = fn(CC, "DecisionQueueProvider"), Client = fn(CC, "CommandCenterClient"), Jump = fn(CC, "DecisionsJump")
  const railHtml = (userType: string, actions: any[], extra: Record<string, unknown> = {}) => {
    if (!railFor || !Rail || !Provider) return ""
    const r = railFor({ actions, userType, isPlatform: false, ...extra })
    return render(h(Provider, { initial: r.actions, live: r.authority.mode === "decide" }, h(Rail, { authority: r.authority, heldSendTotals: null, autoHandled: null })))
  }
  const plan = (moves: any[] = []) => ({ headline: "One move needs you this week.", totalKnownImpactCents: 0, moves, oneAsk: null })
  const boardData = (over: Record<string, unknown> = {}) => ({
    summary: { activeSessions: 1, idleSessions: 1, erroredSessions: 0, pendingApprovals: 2, breachedApprovals: 2, totalSessions: 2 },
    managerBreakdown: [{ key: "campaign_orchestrator", label: "Campaign Orchestrator", count: 2, breached: 2 }],
    sessions: [{ id: "s1", agentKind: "campaign_orchestrator", status: "running" }],
    pendingActions: [], clientDecisions: [], dialBatches: [], managerTalk: [], managerActivity: [], weeklyPnl: [], cronOwners: [],
    standup: [{ manager: "campaign_orchestrator", label: "Campaign Orchestrator", activity_24h: 4, needs_human: 2, reaped_24h: 0, headline: "Two campaigns are drafted." }],
    weeklyExecPlan: plan([{ rank: 1, kind: "approval_backlog", title: "Clear Campaign Orchestrator's 2 overdue approvals", managerLabel: "Campaign Orchestrator", manager: "campaign_orchestrator", why: "2 proposals are overdue (of 2 pending).", impactBand: "medium", urgency: 90, estimatedImpactCents: null, needsHuman: true, entityId: null }]),
    exceptionsFirst: null, deliverables: null, roiLedger: null, brokerageTwin: null, economicGraph: null, retentionBoard: null, retentionOutcomes: null,
    skillBoard: null, revenueShareBoard: null, curriculumBoard: null, decisionVelocity: null, heldSendTotals: null, allocationBoard: null,
    ...over,
  })
  const board = (extra: Record<string, unknown> = {}) => (Client && Provider ? render(h(Provider, { initial: [], live: true }, h(Client, { data: boardData(), scope: "brokerage", handled: { count: 7, when: "in the last 24 hours" }, ...extra }))) : "")
  const page = code(P.PAGE)

  // ═══ H1 — the rail keeps no bottom margin ══════════════════════════════════════════════════════════════════════════════
  section("H1 · layout: the floated rail ends where its cards end — no 24px margin the next card must narrow beside")
  {
    const html = panel({ rail: h("div", null, "RAIL"), after: h(React.Fragment, null, h("p", null, "CARD-ONE"), h("p", null, "CARD-TWO")) })
    const col = elementWith(html, /data-work-column=""/)
    const cls = classOf(tagWith(html, /data-work-column=""/))
    const railIsChild = childTags(col).some((t) => /data-decision-rail=""/.test(t) && hasClass(classOf(t), "xl:float-right"))
    const SPACED = (c: string) => hasClass(c, "xl:space-y-6")
    const CLEARED = (c: string) => c.split(/\s+/).some((t) => /^xl:\[&>\[data-decision-rail\]\]:mb-0$/.test(t))
    check("H1 POSITIVE CONTROL the finder sees the defect in the base column's classes: spaced children and nothing clearing the rail's margin",
      SPACED("flex flex-col gap-6 xl:flow-root xl:space-y-6") && !CLEARED("flex flex-col gap-6 xl:flow-root xl:space-y-6"))
    check("H1 NEGATIVE (red at base) — the work column still spaces its cards (xl:space-y-6), the floated rail is its DIRECT child, and the rail's own bottom margin is cleared from 1280px",
      railIsChild && SPACED(cls) && CLEARED(cls) && hasClass(cls, "xl:flow-root"), { cls, railIsChild })
  }

  // ═══ H2 — "Who may decide" flows around the rail ═══════════════════════════════════════════════════════════════════════
  section("H2 · layout: \"Who may decide\" flows around the rail and takes the full width once the rail ends")
  {
    const html = panel({ rail: h("div", null, "RAIL"), after: h(React.Fragment, null, h("p", null, "CARD-ONE"), h("p", null, "CARD-TWO")), trailing: h("p", { "data-trailing-probe": "" }, "TRAILING") })
    const col = elementWith(html, /data-work-column=""/)
    const kids = childTags(col)
    const lastBeside = kids.map((t) => /data-beside-rail=""/.test(t)).lastIndexOf(true)
    const at = kids.findIndex((t) => /data-reflows-beside-rail=""/.test(t))
    const FORMATTING = /(^|\s)((?:[a-z0-9]+:)*(?:flow-root|flex|inline-flex|grid|inline-grid|inline-block|table|overflow-hidden|overflow-auto|contain-\w+|@container|isolate))(\s|$)/
    check("H2 POSITIVE CONTROL the formatting-context finder flags the beside-rail wrapper (flow-root) — the shape that stayed narrow for its whole height",
      FORMATTING.test("min-w-0 xl:flow-root") && !FORMATTING.test("min-w-0"))
    check("H2 NEGATIVE (red at base) — the panel's `trailing` content is a direct child of the work column, after every beside-rail card, in a wrapper with NO formatting context",
      at >= 0 && at > lastBeside && lastBeside >= 0 && !FORMATTING.test(classOf(kids[at] ?? "")) && /TRAILING/.test(elementWith(col, /data-reflows-beside-rail=""/)), { at, lastBeside, wrapper: kids[at] ?? null })
    const Inspector = fn(EF, "AuthorityInspectorPanel")
    const general = { domain: "routine_message", label: "Routine client messages", who: "The client's assigned agent.", protectedRule: "", actWords: null, machine: "The AI ISA may release…", door: "Command Center decision cards", resourceLabel: "", ownerName: null,
      you: { may: true, why: "as the owner, the whole brokerage is yours", within: null }, decidedBy: "Dana Whitfield (owner)", decidedIsYou: true, reason: "Dana Whitfield (owner) — the only person who may decide it",
      askWho: null, people: [{ name: "Dana Whitfield", seatWords: "owner", may: true, why: "owner", away: false, assigned: false, within: null }], lens: { kind: "brokerage", words: "" }, machineGrants: [] }
    const iview = (g: Record<string, unknown>) => ({ domains: [{ key: "routine_message", label: "Routine client messages" }, { key: "campaign", label: "Campaigns" }], chosen: "routine_message", general: { ...general, ...g }, protectedAct: null, refusal: null })
    const reflowed = Inspector ? render(h(Inspector, { view: iview({}), reflow: true })) : ""
    const boxed = Inspector ? render(h(Inspector, { view: iview({}) })) : ""
    const sec = classOf(tagWith(reflowed, /id="authority-inspector"/)), boxedSec = classOf(tagWith(boxed, /id="authority-inspector"/))
    const nav = classOf(tagWith(reflowed, /aria-label="Kinds of decision"/)), answer = classOf(tagWith(reflowed, /data-inspector-answer=""/))
    const UNBOXED = (c: string) => ["xl:border-0", "xl:bg-transparent", "xl:p-0", "xl:shadow-none", "xl:rounded-none"].every((t) => hasClass(c, t))
    check("H2 POSITIVE the inspector without `reflow` is the card it was (border, card background, padding) — nothing changed where it is not reflowed",
      hasClass(boxedSec, "border") && hasClass(boxedSec, "bg-card") && hasClass(boxedSec, "p-5") && !UNBOXED(boxedSec), boxedSec)
    check("H2 NEGATIVE (red at base) — with `reflow` the inspector keeps its card below 1280px and drops the box from 1280px; its chip row and its answer list are plain blocks there (no flex or grid row the width of the rail's gap)",
      UNBOXED(sec) && hasClass(sec, "border") && hasClass(sec, "bg-card") && hasClass(nav, "xl:block") && hasClass(answer, "xl:block") && /data-inspector-reflow=""/.test(reflowed), { sec, nav, answer })
    const afterOf = (src: string) => { const i = src.indexOf("after={<>"); const j = i < 0 ? -1 : src.indexOf("</>}", i); return i < 0 || j < 0 ? "" : src.slice(i, j) }
    const SPECIMEN = 'after={<>\n {agentsCard}\n {inspector ? <AuthorityInspectorPanel view={inspector} /> : null}\n </>}'
    check("H2 POSITIVE CONTROL the `after` reader finds the inspector in the base wiring's shape", /<AuthorityInspectorPanel\b/.test(afterOf(SPECIMEN)))
    check("H2 NEGATIVE (red at base) — page.tsx hands the inspector to `trailing` with `reflow`, and no longer as a card of `after`",
      !!afterOf(page) && !/<AuthorityInspectorPanel\b/.test(afterOf(page)) && /trailing=\{inspector \? <AuthorityInspectorPanel view=\{inspector\} reflow \/> : null\}/.test(page), afterOf(page).slice(-300))
  }

  // ═══ H3 — the filter sits with the scope ══════════════════════════════════════════════════════════════════════════════
  section("H3 · task: the \"Viewing\" filter sits with the scope it narrows — in the masthead, not alone on the board")
  {
    const Switcher = fn(SW, "ScopeSwitcher")
    const options = [{ value: "all", label: "Whole brokerage" }, { value: "location:x", label: "Office — Harbor Office" }]
    const filter = Switcher ? h(Switcher, { label: "Whole brokerage", canSwitch: true, options, current: "all" }) : null
    const html = panel({ scopeFilter: filter, scopeNote: "You lead the whole brokerage." })
    const scope = elementWith(html, /data-masthead-scope=""/)
    const kids = childTags(scope)
    const caption = kids.findIndex((t) => /data-scope-caption=/.test(t)), filt = kids.findIndex((t) => /data-masthead-filter=""/.test(t))
    check("H3 NEGATIVE (red at base) — the masthead's scope block holds the filter (\"Viewing\" and the scope select), right after the scope's reason",
      /aria-label="Command Center scope"/.test(scope) && /Viewing/.test(visible(scope)) && caption >= 0 && filt === caption + 1, { caption, filt, scope: visible(scope).slice(0, 200) })
    const SELECT = /aria-label="Command Center scope"/
    check("H3 POSITIVE CONTROL the finder sees the base board's filter row in a specimen", SELECT.test('<div class="flex justify-end" data-board-filter=""><div><span>Viewing</span><select aria-label="Command Center scope"></select></div></div>'))
    const b = board({ scopeLabel: "Whole brokerage", canSwitch: true, scopeOptions: options, currentView: "all" })
    check("H3 NEGATIVE (red at base) — the board draws no scope filter of its own (no data-board-filter row, no scope select), even handed the base props",
      !!b && !/^THREW/.test(b) && !SELECT.test(b) && !/data-board-filter=/.test(b), b.slice(0, 200))
    const cc = (() => { const i = page.indexOf("<CommandCenterClient"); const j = i < 0 ? -1 : page.indexOf("/>", i); return i < 0 || j < 0 ? "" : page.slice(i, j) })()
    check("H3 NEGATIVE (red at base) — page.tsx gives the filter to the masthead only for a seat that may switch, and the board no scope props",
      /scopeFilter=\{scopeLabel && canSwitch \? <ScopeSwitcher label=\{scopeLabel\} canSwitch=\{canSwitch\} options=\{scopeOptions\} current=\{currentView\} \/> : null\}/.test(page) && !!cc && !/\b(scopeOptions|canSwitch|currentView|scopeLabel)=/.test(cc), cc)
  }

  // ═══ H4 — empty and single-item states ═════════════════════════════════════════════════════════════════════════════════
  section("H4 · task: no zero pill, no zero chips, and no extra route to the one item the hero already points at")
  {
    const jump = (initial: any[], canDecide: boolean, approvalsPage = 0) => (Jump && Provider ? render(h(Provider, { initial, live: true }, h(Jump, { canDecide, approvalsPage }))) : "THREW no DecisionsJump")
    check("H4 POSITIVE CONTROL one waiting draws the control with its count (the finder sees the control it judges)", /data-decisions-jump="1"/.test(jump([AD], true)), jump([AD], true))
    check("H4 NEGATIVE (red at base) — nothing waiting on this seat draws no \"Decisions for you\" control at all",
      jump([], true) === "" && jump([AD], false) === "", [jump([], true), jump([AD], false)])
    const chips = (html: string) => /aria-label="Decision status"/.test(html)
    const ownerEmpty = railHtml("broker_owner", [])
    const leadWaiting = railHtml("team_lead", [AD])
    check("H4 POSITIVE CONTROL a review seat with one item waiting on someone else keeps its chips (\"Waiting on someone else: 1\")",
      chips(leadWaiting) && /Waiting on someone else: 1/.test(visible(leadWaiting)), visible(leadWaiting).slice(0, 300))
    check("H4 NEGATIVE (red at base) — an empty rail draws no zero chips (no \"Waiting on you: 0\", no \"Overdue: 0\"); its heading still says its count",
      !!ownerEmpty && !chips(ownerEmpty) && !/Waiting on you: 0|Overdue: 0/.test(visible(ownerEmpty)) && /Decisions for you 0/.test(visible(ownerEmpty)), visible(ownerEmpty).slice(0, 300))
    // The team lead's one newsletter, decided on the Approvals page: the hero's door is that page.
    const NL = act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", actionInput: { campaign_name: "First-home path", subject_line: "First-home path" } })
    const leadView = view({ exceptions: [exception({ evidence: { table: "agent_actions", filter: "x", count: 1, via: "x", ids: ["a2"] }, count: 1, title: "1 overdue approval" })] })
    const verdict = fn(EF, "nextActionVerdictFor") && railFor ? EF.nextActionVerdictFor({ item: leadView.exceptions[0], rail: railFor({ actions: [NL], userType: "team_lead", isPlatform: false, approvalsPage: ["a2"] }), approvalsPage: ["a2"] }) : null
    const lead = (yours: number | undefined) => (Panel && Jump && Provider ? render(h(Provider, { initial: [], live: false }, h(Panel, { view: leadView, shape: "team", scopeLabel: "Coastline Collective team", now: NOW, verdict, queueWaiting: 0, ...(yours === undefined ? {} : { approvalsPageYours: yours }), decisionsJump: h(Jump, { canDecide: false, approvalsPage: yours ?? 1 }) }))) : "")
    const inMasthead = (html: string) => /data-decisions-jump=/.test(elementWith(html, /data-masthead-scope=""/))
    check("H4 POSITIVE CONTROL the hero's door IS the Approvals page for the team lead's one newsletter (the fixture is the reviewed shape)",
      !!verdict?.door && verdict.door.href === "/approvals" && verdict.mayDecide === true && /href="\/approvals"/.test(lead(1)), verdict)
    check("H4 POSITIVE a second item waiting there, or a count not known, keeps the masthead control (it is then more than the hero's one item)",
      inMasthead(lead(2)) && inMasthead(lead(undefined)), { two: inMasthead(lead(2)), unknown: inMasthead(lead(undefined)) })
    check("H4 NEGATIVE (red at base) — with ONE item, the one the hero already points at, the masthead draws no \"Decisions for you 1\" beside it",
      !inMasthead(lead(1)) && /href="\/approvals"/.test(lead(1)), visible(elementWith(lead(1), /data-masthead-scope=""/)))
  }

  // ═══ H5 — disclosure subtitles stack below sm ══════════════════════════════════════════════════════════════════════════
  section("H5 · resp: a disclosure's subtitle stacks on its own line at 390 — never a broken two-part heading")
  {
    const summaries = (html: string) => elementsWith(html, /^<summary\b/)
    const subtitleOf = (s: string) => childTags(s).filter((t) => /^<span\b/.test(t) && hasClass(classOf(t), "text-muted-foreground"))
    const BROKEN = (s: string) => {
      const cls = classOf(tagWith(s, /^<summary\b/))
      const wraps = (hasClass(cls, "flex") || hasClass(cls, "inline-flex")) && hasClass(cls, "flex-wrap")
      return !wraps && subtitleOf(s).some((t) => !(hasClass(classOf(t), "block") && hasClass(classOf(t), "sm:inline")))
    }
    check("H5 POSITIVE CONTROL the finder flags the base shape (\"More insight\" + an inline `ml-2` subtitle)",
      BROKEN('<summary class="cursor-pointer font-display">More insight<span class="ml-2 font-sans text-sm text-muted-foreground">earnings</span></summary>'))
    const all = [...summaries(panel({})), ...summaries(board())].filter((s) => subtitleOf(s).length > 0)
    const broken = all.filter(BROKEN).map((s) => visible(s).slice(0, 60))
    const names = all.map((s) => visible(s).slice(0, 24))
    check(`H5 NEGATIVE (red at base) — every disclosure summary with a subtitle stacks it below sm (${all.length} found: "What ran", "More insight", "Manager standup" among them)`,
      all.length >= 3 && broken.length === 0 && ["What ran", "More insight", "Manager standup"].every((n) => names.some((x) => x.startsWith(n))), { broken, names })
  }

  // ═══ H6 — "It would go to", for this viewer ═══════════════════════════════════════════════════════════════════════════
  section("H6 · correctness: \"It would go to\" is addressed to this viewer, from the code's own selection")
  {
    const Inspector = fn(EF, "AuthorityInspectorPanel")
    const base = { domain: "routine_message", label: "Routine client messages", who: "The client's assigned agent.", protectedRule: "", actWords: null, machine: "The AI ISA may release…", door: "Command Center decision cards", resourceLabel: "", ownerName: null,
      decidedBy: "Dana Whitfield (owner)", reason: "Dana Whitfield (owner) — the only person who may decide it", askWho: null, people: [], lens: { kind: "brokerage", words: "" }, machineGrants: [] }
    const goes = (g: Record<string, unknown>) => {
      const html = Inspector ? render(h(Inspector, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }], chosen: "routine_message", general: { ...base, ...g }, protectedAct: null, refusal: null } })) : ""
      return { goes: visible(/<dt[^>]*>It would go to<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? ""), why: visible(/<dt[^>]*>Why<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? ""), you: visible(/<dt[^>]*>You<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? ""), rest: visible(/<dt[^>]*>Rest of the brokerage<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? "") }
    }
    const SELF_IN_THIRD_PERSON = (r: { goes: string; you: string }, name: string) => /^You may decide this/.test(r.you) && r.goes === name
    check("H6 POSITIVE CONTROL the finder flags the reviewed pair: \"You may decide this …\" over the viewer's own name in the third person",
      SELF_IN_THIRD_PERSON({ you: "You may decide this — as the owner, the whole brokerage is yours.", goes: "Dana Whitfield (owner)" }, "Dana Whitfield (owner)"))
    const owner = goes({ you: { may: true, why: "as the owner, the whole brokerage is yours", within: null }, decidedIsYou: true })
    check("H6 NEGATIVE (red at base) — the owner, who IS the selection's pick: \"It would go to: You\", and the folded reason says \"You — …\"",
      owner.goes === "You" && /^You — the only person who may decide it\.$/.test(owner.why) && !SELF_IN_THIRD_PERSON(owner, "Dana Whitfield (owner)"), owner)
    const office = goes({ you: { may: false, why: "as a broker, this office is yours (not the whole brokerage)", within: "clients in your office" }, decidedIsYou: false })
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K4; the review, office broker: "You may decide this for clients
    // in your office" over "It would go to: Dana Whitfield (owner)" still read as two answers to one question; its fix: two labelled
    // cases). The rule held here is unchanged — the office broker is told the owner's name, as the selection's pick, and that the
    // question is wider than their office — now as TWO labelled rows: "You" (their office) and "Rest of the brokerage" (the pick).
    check("H6 NEGATIVE (red at base) — the office broker, who decides inside their office: \"You\" is their office alone, and \"Rest of the brokerage\" names the owner — the selection's pick — never under \"It would go to\" beside a \"You may decide this\"",
      /^You may decide this for clients in your office — as a broker, this office is yours \(not the whole brokerage\)\.$/.test(office.you) && /^It would go to Dana Whitfield \(owner\)\.$/.test(office.rest) && office.goes === "", office)
    const peer = goes({ you: { may: true, why: "as a broker admin, the whole brokerage is yours", within: null }, decidedIsYou: false })
    check("H6 NEGATIVE (red at base) — a seat that may decide but is not the pick: the pick, and that the viewer may decide it too",
      /^Dana Whitfield \(owner\) — the one the selection picks; you may decide it too$/.test(peer.goes), peer)
    const auth = code(P.AUTH)
    const inspect = /export async function inspectDecisionAuthority\([\s\S]*?\n\}\n/.exec(auth)?.[0] ?? ""
    check("H6 FACT (red at base) — `decidedIsYou` is the SAME selection's pick compared with the SESSION's user (inspectDecisionAuthority: decidedBy and decidedIsYou both read `sel.decided`)",
      /const sel = await selectDecisionActor\(svc, \{ brokerageId: session\.brokerageId/.test(inspect) && /decidedBy: sel\.decided \?/.test(inspect) && /decidedIsYou: !!sel\.decided && sel\.decided\.userId === session\.userId,/.test(inspect))
  }

  // ═══ H7 — a quiet quarter ══════════════════════════════════════════════════════════════════════════════════════════════
  section("H7 · correctness: a quarter where nothing ran says \"Nothing to review yet\" and claims nothing")
  {
    const compose = fn(QR, "composeQuarterlyReview"), Card = fn(QRC, "QuarterlyReviewCard")
    const facts = (over: Record<string, unknown> = {}) => ({ windowLabel: "Oct 1 – Dec 25", planTier: null, closedDeals: 0, closedVolume: 0, activeDeals: 0, newContacts: 0, approvals: 0, autonomousActs: 0, grantsHeld: 0, conflictsCaught: 0, giftsOrdered: 0, briefingsOpened: 0, unusedRails: ["Gift Studio — order one gift to start"], trustIncidents: 0, expansion: null, ...over })
    const CLAIMS = /The standard held|went unread|Steady quarter/
    const lines = (r: any) => (r ? [...r.outcomes, ...r.trust, ...r.gaps, ...r.nextMoves].join(" | ") : "")
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K8; the review, owner: "The standard held" praised a quarter in
    // which nothing AI-prepared was reviewed). The praise now needs work that was reviewed (an approval, or an act under a grant), so
    // the control's real quarter carries an approval; the rule held here — a real quarter keeps both lines — is unchanged.
    const real = compose ? compose(facts({ closedDeals: 1, activeDeals: 2, approvals: 3 })) : null
    check("H7 POSITIVE CONTROL a quarter with a closing keeps both lines (\"The standard held\", \"went unread\") — the finder sees them, and nothing was dropped from a real quarter",
      !!real && /The standard held/.test(lines(real)) && /went unread/.test(lines(real)) && !real.quiet, lines(real))
    const empty = compose ? compose(facts()) : null
    const html = empty && Card ? render(h(Card, { review: empty, pulse: [] })) : ""
    check("H7 NEGATIVE (red at base) — the empty tenant's quarter: the composer marks it quiet and writes no line that claims something ran",
      !!empty && empty.quiet === true && !CLAIMS.test(lines(empty)) && empty.gaps.includes("Gift Studio — order one gift to start"), lines(empty))
    check("H7 NEGATIVE (red at base) — the card says \"Nothing to review yet\" once, keeps what is not in use yet, and prints none of the claims",
      /Nothing to review yet\./.test(visible(html)) && (visible(html).match(/Nothing to review yet/g) ?? []).length === 1 && !CLAIMS.test(visible(html)) && /Not in use yet/.test(visible(html)), visible(html).slice(0, 400))
  }

  // ═══ H8 — plain words on the decision card ═════════════════════════════════════════════════════════════════════════════
  section("H8 · substance: \"Proposed\", an unscored confidence in words, and rationales without jargon")
  {
    const html = railHtml("broker_owner", [AD, act({ id: "a3", actionInput: { confidence: 0.82, content: "Open house Sunday." } })])
    const fields = (s: string) => [...s.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [visible(m[1]), visible(m[2])] as const)
    const f = fields(html)
    const JARGON_FIELD = /^(Source freshness)$|^Not scored$/
    check("H8 POSITIVE CONTROL the finder flags the base card's fields", [["Source freshness", "Proposed 30 hours ago"], ["Confidence", "Not scored"]].some(([dt, dd]) => JARGON_FIELD.test(dt) || JARGON_FIELD.test(dd)))
    // RESTORED (integration, pass 9i): lane WK moved this pin to "an unscored card shows no confidence row". That is the question owner
    // item OI-P7-5 asks, OPEN with the held default "The row is shown" — so the rule is back to the held default: the row stays and
    // says in words that no estimate was given.
    check("H8 NEGATIVE (red at base) — the card says when it was proposed under \"Proposed\" (the loader's age), and an unscored confidence says no estimate was given; a given estimate is still the manager's own figure",
      f.some(([dt, dd]) => dt === "Proposed" && dd === "30 hours ago") && f.some(([dt, dd]) => dt === "Confidence" && dd === "No estimate given by the manager") && f.some(([dt, dd]) => dt === "Confidence" && dd === "82%, the manager's own estimate")
        && !f.some(([dt, dd]) => JARGON_FIELD.test(dt) || JARGON_FIELD.test(dd)), f.slice(0, 8))
    // Every source's OWN sentence, as the loader builds it: each CONTENT_SOURCES entry's toAction run on a full row and a sparse
    // one (both branches of every optional part — a score present and absent, a quantity present and absent).
    const SOURCES = (SRC.CONTENT_SOURCES ?? {}) as Record<string, { toAction?: (r: any, now: Date) => any }>
    const FULL = { id: "r1", brokerage_id: "b-fake", created_at: "2026-03-03T06:00:00Z", content: "Open house Sunday.", media_urls: [], hashtags: [], platform: "instagram", post_type: "post", scheduled_for: null, listing_id: "l1", ai_generated: true, is_ai_generated: true, campaign_name: "First-home path", subject_line: "Your first home", send_date: null, status: "draft", piece_type: "postcard", quantity: 250, headline: "Your first home", variation_name: "A", channel: "email", triggering_pls_score: 72, title: "Inspection follow-up", severity: "high", priority: "high", action_type: "call", contact_id: "c1" }
    const SPARSE = { id: "r2", brokerage_id: "b-fake", created_at: "2026-03-03T06:00:00Z" }
    const rationales: string[] = []
    let threw = 0
    for (const [q, srcDef] of Object.entries(SOURCES)) for (const row of [FULL, SPARSE]) {
      try { const r = srcDef.toAction?.(row, NOW)?.rationale; if (typeof r === "string") rationales.push(`${q}: ${r}`) } catch { threw++ }
    }
    const JARGON = /\bCTA\b|\bPLS\b|\s\+\s|\betc\.|Spotify\/Apple|\?\)/
    check("H8 POSITIVE CONTROL the rationale finder flags the base ad's \"headline + copy + CTA\" and the predicted-seller \"(PLS ?)\"",
      JARGON.test("— review the headline + copy + CTA before it can run as a paid ad.") && JARGON.test("Predicted-seller email (PLS ?) — review") && !JARGON.test("Predicted-seller email (likely-to-list score 72) — review before it reaches the homeowner."))
    check(`H8 NEGATIVE (red at base) — no rationale a decision card shows says "CTA", "PLS", "+", "etc." or "?" for a missing figure (${rationales.length} built by ${Object.keys(SOURCES).length} sources' toAction, full and sparse rows; ${threw} threw)`,
      Object.keys(SOURCES).length >= 8 && rationales.length >= 16 && !rationales.some((r) => JARGON.test(r)), rationales.filter((r) => JARGON.test(r)))
  }

  // ═══ H9 — the team lead's Approvals-page row ═══════════════════════════════════════════════════════════════════════════
  section("H9 · substance: the team lead's decision row says its subject line and the compliance check's verdict")
  {
    const nl = (over: Record<string, unknown> = {}) => act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", actionInput: { campaign_name: "First-home path — January", subject_line: "Your first home in 2027" }, ...over })
    const row = (a: any) => elementWith(railHtml("team_lead", [a], { approvalsPage: ["a2"] }), /data-approvals-page-yours=/)
    const advisory = row(nl({ compliance: { status: "advisory", manager: "compliance_officer", findings: ["\"exclusive\" may read as steering"] } }))
    const unchecked = row(nl({ compliance: undefined }))
    const same = row(nl({ actionInput: { campaign_name: "First-home path", subject_line: "First-home path" } }))
    check("H9 POSITIVE CONTROL the finder reads the item: its campaign name in the block",
      /First-home path — January/.test(visible(advisory)), visible(advisory))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K7 / K23; the review, team lead: "the decision item is a flat
    // grey text block"; fix: "render the same decision card in read-only form"). The pins read the grey row's words ("Subject line:",
    // "Compliance check: advisory — 1 finding", "not run"); the RULE held — the item says the subject line subscribers see and the
    // compliance check's verdict, in words, and no verdict recorded reads "not run", never "cleared" — is read on the card: its
    // preview's "Subject:", its compliance line with the findings listed, and "not run" (merged onto the card from the row).
    check("H9 NEGATIVE (red at base) — the item says the subject line subscribers see and the compliance check's verdict, in words, with its finding",
      /Subject: Your first home in 2027/.test(visible(advisory)) && /Compliance check: advisory/.test(visible(advisory)) && /"exclusive" may read as steering/.test(visible(advisory)), visible(advisory).slice(0, 500))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2): "a subject line that IS the name is not repeated" was the grey row's own
    // economy; the card shows the Approvals page's two fields as every seat's card does — the title (the campaign) and "Subject:".
    check("H9 NEGATIVE (red at base) — no verdict recorded reads \"not run\", never \"cleared\" (fail closed); a recorded clear verdict reads cleared",
      /Compliance check: not run/.test(visible(unchecked)) && !/cleared/.test(visible(unchecked)) && /Compliance check: cleared/.test(visible(same)), [visible(unchecked).slice(0, 300), visible(same).slice(0, 300)])
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K23): the block holds the read-only card (its title is a
    // heading; the issue's text is behind "Read the whole newsletter" when long). The rule held: ONE link to the Approvals page, and
    // no button that decides.
    check("H9 POSITIVE the block is still ONE link to the Approvals page — no button that decides, no heading of the block's own (lane WC)",
      (advisory.match(/<a\b/g) ?? []).length === 1 && /<a href="\/approvals"/.test(advisory) && ![...advisory.matchAll(/<button\b[^>]*>([\s\S]*?)<\/button>/g)].some((m) => /^(?:Approve|Reject|Edit|Send|Release)\b/.test(visible(m[1]))) && !/<h3\b/.test(advisory.replace(/<article\b[\s\S]*?<\/article>/g, "")))
  }

  // ═══ H10 — the newsletter excerpt ══════════════════════════════════════════════════════════════════════════════════════
  section("H10 · resp: the newsletter excerpt ends at a paragraph, sentence or word — never mid-word")
  {
    const excerptOf = (html: string) => decode(/<p id="[^"]+"[^>]*data-newsletter-excerpt=""[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? "")
    const CUT_MID_WORD = (excerpt: string, body: string) => {
      const kept = excerpt.replace(/…$/, "")
      return !body.startsWith(kept) || (body.length > kept.length && /[A-Za-z0-9]/.test(body.charAt(kept.length)) && /[A-Za-z0-9]$/.test(kept))
    }
    check("H10 POSITIVE CONTROL the finder flags the reviewed cut, \"pre-approv…\"", CUT_MID_WORD("Start with the monthly payment. A pre-approv…", "Start with the monthly payment. A pre-approval turns it into a range."))
    const word = "Start with the monthly payment you are comfortable with, not the price of the home you saw last weekend, because a pre-approval turns that payment into a range a lender will stand behind and a seller will take seriously when you write"
    const longBody = `${word} ${word} and then the rest of this single paragraph keeps going without a full stop so that no sentence ends inside the budget`
    const paras = "A note from Jordan\nBuying your first home comes down to three steps.\n\nStep 1 — Know your monthly number\nStart with the monthly payment you are comfortable with, not the price.\n\nA pre-approval turns it into a range.\n\nStep 3 — Read the market\nHomes sold in a median of 21 days last month.\n\nReady?\nReply and I will set up a call.\nBook a call — https://larkhaven.example/contact"
    const card = (body: string) => railHtml("broker_owner", [act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", actionInput: { subject_line: "Your first home in 2027", body_text: body, body_truncated: false } })])
    const one = card(longBody), many = card(paras)
    const e1 = excerptOf(one), e2 = excerptOf(many)
    check("H10 NEGATIVE (red at base) — one long paragraph: the excerpt is a prefix of the body that ends on a whole word, marked with an ellipsis",
      !!e1 && e1.endsWith("…") && !CUT_MID_WORD(e1, longBody) && e1.length < longBody.length, { e1: e1.slice(-80) })
    check("H10 NEGATIVE (red at base) — paragraphs: the excerpt is whole paragraphs from the top (it ends where a paragraph ends), with no CSS clamp on it",
      !!e2 && paras.startsWith(e2) && paras.slice(e2.length).startsWith("\n\n") && !/line-clamp/.test(tagWith(many, /data-newsletter-excerpt=""/)), { e2: e2.slice(-80) })
    const toggle = tagWith(many, /aria-controls=/)
    const controls = /aria-controls="([^"]+)"/.exec(toggle)?.[1] ?? ""
    check("H10 POSITIVE the whole issue is still one press away: \"Read the whole newsletter\" controls the body it expands",
      /Read the whole newsletter/.test(visible(many)) && !!controls && new RegExp(`<p id="${controls}"`).test(many) && /aria-expanded="false"/.test(toggle), toggle)
  }

  // ═══ H11 — the areas fold ══════════════════════════════════════════════════════════════════════════════════════════════
  section("H11 · substance: several areas not shown in a narrower view fold under ONE summary line")
  {
    const keys = ORDER.includes("agent_capacity") ? [...ORDER.filter((k) => k !== "agent_capacity"), "agent_capacity"] : ORDER
    const office = panel({ shape: "office_broker", scopeLabel: "Harbor Office", agentsUnit: "office", view: view({ scope: "narrow", categories: categories(keys.length - 3, 3, keys) }) })
    const single = panel({ shape: "office_broker", scopeLabel: "Harbor Office", view: view({ scope: "narrow", categories: categories(keys.length - 1, 1, keys) }) })
    const fold = elementWith(office, /data-areas-fold=""/)
    const summary = visible(elementWith(fold, /^<summary\b/))
    const names = keys.slice(keys.length - 3).map(LABEL)
    check("H11 POSITIVE CONTROL a single area keeps its own line, with no fold (the finder reads the per-area wording)",
      !/data-areas-fold=/.test(single) && /is not shown in this view/.test(visible(elementWith(single, /aria-label="Areas not checked"/))))
    check("H11 NEGATIVE (red at base) — three areas: ONE disclosure whose summary is the count and why; every name and the capacity note are inside it, not in the summary",
      /^3 areas are not shown in this view — each covers the whole brokerage, not one office\b/.test(summary) && names.every((n) => visible(fold).includes(n) && !summary.includes(n))
        && (!ORDER.includes("agent_capacity") || /data-capacity-vs-agents="office"/.test(fold)) && hasClass(classOf(tagWith(fold, /^<summary\b/)), "min-h-touch"), { summary, fold: visible(fold).slice(0, 300) })
  }

  // ═══ H12 — touch targets ══════════════════════════════════════════════════════════════════════════════════════════════
  section("H12 · a11y: the \"Manager Trust\" links are 44px targets")
  {
    const Acc = fn(ACC, "AutonomyAccuracyCard"), Alloc = fn(ALLOC, "AllocationCard")
    const acc = Acc ? render(h(Acc, { summary: { earned: 0, supervised: 1, gathering: 0, held: 0, heldCounted: true, holdWindowDays: 30, hasSignal: true } })) : ""
    const alloc = Alloc ? render(h(Alloc, { board: { degraded: false, open: 0, byKind: { lead_assignment: 0, marketing_allocation: 0 }, latest: [] } })) : ""
    const links = [acc, alloc].map((s) => tagWith(s, /href="\/dashboard\/admin\/manager-trust"/))
    const TOUCH = (t: string) => hasClass(classOf(t), "min-h-touch") && (hasClass(classOf(t), "inline-flex") || hasClass(classOf(t), "flex"))
    check("H12 POSITIVE CONTROL the finder flags the base link (\"text-xs underline\", no touch height)", !TOUCH('<a href="/dashboard/admin/manager-trust" class="text-xs text-primary underline">'))
    check("H12 NEGATIVE (red at base) — both \"Manager Trust\" links (the trust card's and the allocation card's) are 44px targets",
      links.every((t) => !!t && TOUCH(t)), links)
  }

  // ═══ H13 — chain ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("H13 · the guard chain runs this guard exactly once, after test:wave159-vf")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })()
    const chain = String(pkg?.scripts?.guard ?? "")
    // PIN MOVED (integration, after lanes WB/WI): "immediately after test:wave159-vf" was a WAYPOINT — every later lane is inserted
    // right after vf too, so the adjacency was true only until the next merge (CLAUDE.md §2). The RULE kept: exactly once, and after vf.
    const steps = chain.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, ""))
    check("H13 NEGATIVE (red at base) — test:wave159-wh runs this file, and the chain runs it exactly once, after test:wave159-vf",
      pkg?.scripts?.["test:wave159-wh"] === "tsx scripts/wave159-wh-guard.ts" && steps.filter((s) => s === "test:wave159-wh").length === 1 && steps.indexOf("test:wave159-vf") >= 0 && steps.indexOf("test:wave159-wh") > steps.indexOf("test:wave159-vf"),
      { script: pkg?.scripts?.["test:wave159-wh"] ?? null })
  }

  console.log(`\n${failed === 0 ? "WAVE159_WH_PASS" : "WAVE159_WH_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: no browser — the float, the reflow and the stacking are judged on the markup and class tokens they rest on, not on pixels; page.tsx wiring is read from stripped source; the inspector's selection is judged on the panel's rendering of the kernel's fields plus the kernel's stripped source (the selection itself runs in test:wave159-qa / -ve); the shell's banner, top bar and sidebar are lane WS's (CROSS-LANE, report 159WH).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
