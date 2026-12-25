/**
 * scripts/wave159-wk-guard.ts — `npm run test:wave159-wk` (wave 159 round QZ, screen pass 9i, fix lane WK).
 *
 * The Command Center for the owner, the office broker and the team lead, from the reviewer's pass-9 reading
 * (scores-p9/score-W2k.md), plus the shell those screens sit in. Every check is RED at cb87771c9 and green after; every absence
 * check carries a positive control proving its finder still recognises the defect it was written for. Rules, not sentences:
 * each check judges what the markup or the code DOES (a row that is or is not drawn, a class token, a count, a boundary, where a
 * value comes from), never a paragraph's wording.
 *
 *   K1  SUBSTANCE — "Why, in the manager's words" is drawn only where a reason was RECORDED (an agent_actions queue's own
 *       rationale, the send gate's, a client message's producer's — actionInput.briefing); a sentence the loader COMPOSED from row
 *       fields (every CONTENT_SOURCES toAction) is never quoted as the manager's words. The briefing is said once.
 *   K2  OWNER-HELD — every card keeps its Confidence row: the manager's own figure, or "No estimate given by the manager" (owner item
 *       OI-P7-5 is OPEN, held default "The row is shown"; the integrator restored the row this lane had left out — a held default,
 *       not a fix, so K2 is a POSITIVE check now and is green at base by design).
 *   K3  TASK — the "Your AI managers" caret stays on the title's line below 768px (flex order), the subtitle takes the next line.
 *   K4  CORRECTNESS — "Who may decide", for a seat that decides only its part: two labelled cases ("You" — its part; "Rest of the
 *       brokerage" — the selection's pick, and whom to ask), never "You may decide this" over "It would go to <someone else>".
 *   K5  SUBSTANCE — "Where it is decided" for campaigns names places a person can find (the Approvals page first when something
 *       waits on this seat there; the Marketing Studio and Settings → Campaign Bundles — the only callers of the door's function),
 *       never the names of mechanisms, and claims no signer roster.
 *   K6  TASK — the hero says the one action once: its note names no decider roster ("In the Command Center … decides it").
 *   K7  SUBSTANCE — the team lead's Approvals-page row shows the newsletter's OPENING: bounded on the item (APPROVALS_PAGE_OPENING),
 *       cut at a word in the row, only for an item the Approvals page admits, never a card.
 *   K8  CORRECTNESS — "The standard held" only for a quarter in which AI-prepared work was reviewed (an approval or an act under a
 *       grant); the quarter review's lines are body-sized.
 *   K9  RESP — three glance tiles make one row from @lg (the column beside the rail at 1280); four keep @2xl.
 *   K10 IDENTITY — the masthead is a two-column grid from 1280px with the scope stack on the headline's top line, right-aligned;
 *       with a filter the pill names the role only (the scope is stated once in the masthead).
 *   K11 A11Y — 44px, body-sized targets: the command bar's example chips at every width, "Read the whole newsletter", "Offices and
 *       access".
 *   K12 SUBSTANCE — the policy card's warning edge follows the state: plain when nothing is flagged, amber (and marked as needing a
 *       person) when something is.
 *   K13 TASK — the owner's lower blocks fold under ONE disclosure below 1024px, closed on arrival and naming what it holds; the
 *       hero, the rail and the setup checklist never fold; anything needing a person never folds; other seats are unchanged.
 *   K14 CORRECTNESS — the accuracy glance says its counts cover the whole brokerage (its loader reads the tenant only).
 *   K15 IDENTITY — the shell names the brokerage before the badge route answers, from the page's SESSION-read name.
 *   K16 RESP — the settings strip never draws a label under a scroll arrow: it fades out before each drawn arrow (and, before it
 *       is measured, at the right edge only, as it always did), and its scroll padding keeps a snapped or focused label clear of
 *       the arrow zones.
 *   K17 CHAIN — the guard chain runs this guard exactly once, after test:wave159-vf.
 *
 * Harness: scripts/wave159-wh-guard.ts's — modules load from ROOT through react-dom/server; app/actions are stubs, the Supabase
 * clients are inert, fetch is blocked. ROOT = W159WK_ROOT or the cwd (red-at-base runs against an exported copy of the base
 * tree: `git archive cb87771c9 <paths> | tar -x -C <dir>`, node_modules linked, W159WK_ROOT=<dir>).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync, realpathSync, readdirSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159WK_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd() || process.env.W159WK_BASE === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (the WH harness): modules load from ROOT; Next-only specifiers, server actions and the Supabase clients are inert ─────
const G = globalThis as any
G.__WK = { React: null as any }
const S = "globalThis.__WK"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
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
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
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
const tagsWith = (html: string, attr: RegExp) => [...html.matchAll(/<[a-z0-9]+\b[^>]*>/g)].map((m) => m[0]).filter((t) => attr.test(t))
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
/** Every .ts / .tsx file under a directory of ROOT (node_modules and dot-directories skipped). Entries are stat'ed through
 *  links — the base overlay's unchanged entries are symlinks into this tree, and a link to a directory must still be walked. */
function filesUnder(dir: string): string[] {
  const out: string[] = []
  const walk = (rel: string) => {
    let names: string[] = []
    try { names = readdirSync(join(ROOT, rel)) } catch { return }
    for (const name of names) {
      if (name.startsWith(".") || name === "node_modules") continue
      const p = `${rel}/${name}`
      let isDir = false
      try { isDir = statSync(join(ROOT, p)).isDirectory() } catch { continue }
      if (isDir) walk(p)
      else if (/\.tsx?$/.test(name)) out.push(p)
    }
  }
  walk(dir)
  return out
}

const P = {
  CC: "app/dashboard/admin/command-center/command-center-client.tsx",
  EF: "app/dashboard/admin/command-center/exceptions-first-panel.tsx",
  PAGE: "app/dashboard/admin/command-center/page.tsx",
  BAR: "app/dashboard/admin/command-center/command-bar.tsx",
  QRC: "app/dashboard/admin/command-center/quarterly-review-card.tsx",
  ACC: "app/dashboard/admin/command-center/autonomy-accuracy-card.tsx",
  PD: "app/dashboard/admin/command-center/policy-decisions-panel.tsx",
  QR: "lib/intelligence/quarterly-review.ts",
  SRC: "lib/kernel/approval-sources.ts",
  EXC: "lib/kernel/exceptions-first.ts",
  AUTH: "lib/kernel/approval-authority.ts",
  SHELL: "app/components/layout/app-shell.tsx",
  STRIP: "app/components/settings/SettingsSidebar.tsx",
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WK.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-wk-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  const [CC, EF, BAR, QRC, ACC, PD, QR, EXC, SRC] = await Promise.all([P.CC, P.EF, P.BAR, P.QRC, P.ACC, P.PD, P.QR, P.EXC, P.SRC].map(load))
  for (const [n, m] of Object.entries({ CC, EF, BAR, QRC, ACC, PD, QR, EXC, SRC })) if (m.__err) console.log(`  (load ${n}: ${m.__err})`)

  // ── fixtures (the WH shapes) ─────────────────────────────────────────────────────────────────────────────────────────────
  const NOW = new Date("2026-03-04T12:00:00Z")
  const ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const LABEL = (k: string) => EXC.EXCEPTION_CATEGORIES?.[k]?.label ?? k
  const activity = { status: "counted", total: 7, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }
  const exception = (over: Record<string, unknown> = {}) => ({ rank: 1, key: "human_intervention:sla_breached", category: "human_intervention", severity: "high", title: "2 overdue approvals", why: "Two drafts have waited more than a day.", count: 2, exposureCents: null, oldestAt: "2026-03-02T12:00:00Z", managers: ["campaign_orchestrator"], evidence: { table: "agent_actions", filter: "x", count: 2, via: "x", ids: ["a1", "a2"] }, door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, ...over })
  const categories = (published: number) => ORDER.slice(0, published).map((k) => ({ key: k, label: LABEL(k), reader: "", status: "published", count: 0, reason: null }))
  const view = (over: Record<string, unknown> = {}) => ({ headline: "", scope: "brokerage", activity, exceptions: [exception()], categories: categories(ORDER.length), handledAutomatically: { total: 7, buckets: [{ key: "x", label: "Messages drafted", count: 7, byStatus: { completed: 7 } }], unbucketed: 0 }, ...over })
  const Panel = fn(EF, "ExceptionsFirstPanel")
  const panel = (p: Record<string, unknown>) => (Panel ? render(h(Panel, { view: view(), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, ...p })) : "")
  const act = (over: Record<string, unknown>) => ({ id: "x", brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: "2026-03-03T06:00:00Z", ageHours: 30, slaLevel: "breached", rationale: "The open house is Sunday.", actionInput: {}, compliance: { status: "clear", manager: "compliance_officer", findings: [] }, managedAgentSessionId: null, ...over })
  const railFor = fn(EF, "decisionRailFor"), Rail = fn(CC, "DecisionRail"), Provider = fn(CC, "DecisionQueueProvider"), Client = fn(CC, "CommandCenterClient")
  const railHtml = (userType: string, actions: any[], extra: Record<string, unknown> = {}) => {
    if (!railFor || !Rail || !Provider) return ""
    const r = railFor({ actions, userType, isPlatform: false, ...extra })
    return render(h(Provider, { initial: r.actions, live: r.authority.mode === "decide" }, h(Rail, { authority: r.authority, heldSendTotals: null, autoHandled: null })))
  }
  /** The decision cards of a rail, each as its own markup (an <article> per card). */
  const cardsOf = (html: string) => elementsWith(html, /^<article aria-labelledby="decision-/)
  const WHY_CAPTION = /Why, in the manager(?:'|&#x27;|&#39;)s words/
  const whyOf = (card: string) => { const i = visible(card).search(WHY_CAPTION); return i < 0 ? null : visible(card).slice(i) }
  const page = code(P.PAGE)

  // ═══ K1 — the Why block is the RECORDED reason ═════════════════════════════════════════════════════════════════════════
  section("K1 · substance: \"Why, in the manager's words\" only where a reason was recorded — never a sentence the loader composed")
  {
    check("K1 POSITIVE CONTROL the finder reads the base card's Why block in a specimen (the content queue's composed sentence)",
      whyOf('<article aria-labelledby="decision-x"><figure><figcaption>Why, in the manager&#x27;s words</figcaption><blockquote>AI-drafted social post — review its caption.</blockquote></figure></article>') !== null)
    const social = act({ id: "k1-social", rationale: "AI-drafted instagram post — review its caption before it publishes.", actionInput: { platform: "instagram", content: "Open house Sunday." } })
    const client = act({ id: "k1-client", queue: "client_message", actionType: "client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator",
      rationale: "Why now: Milestone update · deal coordinator drafted a seller update via email — review/edit before it reaches the client.",
      actionInput: { briefing: "BRIEF-MARK the seller has not heard from us in four days.", audience: "seller", channel: "email", subject: "Subject one", body: "Hello — an update on your sale.", recipient_contact_id: "c1", agent_kind: "deal_coordinator" } })
    const held = act({ id: "k1-held", queue: "held_send", actionType: "held_send", managerKey: "ai_isa", managerLabel: "AI ISA", rationale: "Held by the send gate: GATE-MARK outside the recipient's quiet hours.",
      actionInput: { channel: "sms", to: "Fixture Buyer", body: "Hi — are you still looking?", expires_at: "2026-03-05T12:00:00Z", review_window_days: 3, proposed_by: "ai_isa" } })
    const html = railHtml("broker_owner", [social, client, held])
    const cards = cardsOf(html)
    const byId = (id: string) => cards.find((c) => c.includes(`decision-${id}`)) ?? ""
    const [cs, cc, ch] = [byId("k1-social"), byId("k1-client"), byId("k1-held")]
    check("K1 NEGATIVE (red at base) — a content queue's card (its rationale composed by the loader) draws NO Why block; the client message's Why is its producer's recorded reason (actionInput.briefing) and the held send's is the gate's",
      cards.length === 3 && whyOf(cs) === null && /^Why, in the manager's words BRIEF-MARK the seller has not heard from us in four days\./.test(whyOf(cc) ?? "") && /^Why, in the manager's words Held by the send gate: GATE-MARK/.test(whyOf(ch) ?? ""),
      { cards: cards.length, social: whyOf(cs), client: whyOf(cc)?.slice(0, 120), held: whyOf(ch)?.slice(0, 120) })
    check("K1 NEGATIVE (red at base) — the loader's composed client-message sentence is never on the card, and the producer's reason is said ONCE (no second \"Note for the agent\" line)",
      !/review\/edit before it reaches the client/.test(visible(cc)) && (visible(cc).match(/BRIEF-MARK/g) ?? []).length === 1, visible(cc).slice(0, 500))
    // Every source the loader COMPOSES a rationale for (approval-sources.ts CONTENT_SOURCES — toAction builds it from row fields):
    // each built card, drawn for the owner, carries no Why block. Rows: the WH full row (both branches of every optional part).
    const SOURCES = (SRC.CONTENT_SOURCES ?? {}) as Record<string, { toAction?: (r: any, now: Date) => any }>
    const FULL = { id: "r1", brokerage_id: "b-fake", created_at: "2026-03-03T06:00:00Z", content: "Open house Sunday.", media_urls: [], hashtags: [], platform: "instagram", post_type: "post", scheduled_for: null, listing_id: "l1", ai_generated: true, is_ai_generated: true, campaign_name: "First-home path", subject_line: "Your first home", send_date: null, status: "draft", piece_type: "postcard", quantity: 250, headline: "Your first home", variation_name: "A", channel: "email", triggering_pls_score: 72, title: "Inspection follow-up", severity: "high", priority: "high", action_type: "call", contact_id: "c1" }
    const built: any[] = []
    let threw = 0
    for (const [q, srcDef] of Object.entries(SOURCES)) {
      try { const a = srcDef.toAction?.({ ...FULL, id: `src-${q}` }, NOW); if (a && typeof a.rationale === "string" && a.rationale.trim()) built.push({ ...a, id: `src-${q}`, managerKey: a.managerKey ?? "campaign_orchestrator", managerLabel: a.managerLabel ?? "Campaign Orchestrator", status: a.status ?? "proposed", compliance: { status: "clear", manager: "compliance_officer", findings: [] } }) } catch { threw++ }
    }
    const builtHtml = railHtml("broker_owner", built)
    const builtCards = cardsOf(builtHtml)
    const quoted = builtCards.filter((c) => whyOf(c) !== null).map((c) => /decision-(src-[a-z_]+)/.exec(c)?.[1] ?? "?")
    check(`K1 NEGATIVE (red at base) — no card built from a composed rationale quotes it as the manager's words (${built.length} built by ${Object.keys(SOURCES).length} sources' toAction, ${builtCards.length} drawn; ${threw} threw)`,
      Object.keys(SOURCES).length >= 8 && built.length >= 8 && builtCards.length >= 3 && quoted.length === 0, { quoted, drawn: builtCards.length })
  }

  // ═══ K2 — Confidence only with a figure ════════════════════════════════════════════════════════════════════════════════
  section("K2 · owner-held: every card keeps its Confidence row (OI-P7-5 OPEN, held default \"The row is shown\")")
  {
    const fields = (s: string) => [...s.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [visible(m[1]), visible(m[2])] as const)
    const unscored = act({ id: "k2-a", actionInput: { content: "Open house Sunday." } }), scored = act({ id: "k2-b", actionInput: { confidence: 0.82, content: "Open house Sunday." } })
    const f = fields(railHtml("broker_owner", [unscored, scored]))
    const rows = f.filter(([dt]) => dt === "Confidence").map(([, dd]) => dd)
    check("K2 POSITIVE CONTROL the finder reads the rail's facts — both cards draw their Proposed row", f.filter(([dt]) => dt === "Proposed").length === 2, f.filter(([dt]) => /Proposed/.test(dt)))
    check("K2 POSITIVE (OI-P7-5 held default) — two cards, two Confidence rows: the scored card's own figure, and the unscored card says in words that none was given (never invented, never \"Not scored\")",
      rows.length === 2 && rows.some((d) => /^82%/.test(d)) && rows.includes("No estimate given by the manager") && !rows.some((d) => /Not scored/.test(d)), rows)
  }

  // ═══ K3 — the managers caret ═══════════════════════════════════════════════════════════════════════════════════════════
  section("K3 · resp: the \"Your AI managers\" caret stays on the title's line at 360 / 390")
  {
    const plan = { headline: "One move needs you this week.", totalKnownImpactCents: 0, moves: [], oneAsk: null }
    const data = { summary: { activeSessions: 1, idleSessions: 1, erroredSessions: 0, pendingApprovals: 0, breachedApprovals: 0, totalSessions: 2 }, managerBreakdown: [], sessions: [{ id: "s1", agentKind: "campaign_orchestrator", status: "running" }],
      pendingActions: [], clientDecisions: [], dialBatches: [], managerTalk: [], managerActivity: [], weeklyPnl: [], cronOwners: [], standup: [{ manager: "campaign_orchestrator", label: "Campaign Orchestrator", activity_24h: 4, needs_human: 0, reaped_24h: 0, headline: "Two campaigns are drafted." }],
      weeklyExecPlan: plan, exceptionsFirst: null, deliverables: null, roiLedger: null, brokerageTwin: null, economicGraph: null, retentionBoard: null, retentionOutcomes: null, skillBoard: null, revenueShareBoard: null, curriculumBoard: null, decisionVelocity: null, heldSendTotals: null, allocationBoard: null }
    const board = Client && Provider ? render(h(Provider, { initial: [], live: true }, h(Client, { data, scope: "brokerage", handled: { count: 7, when: "in the last 24 hours" } }))) : ""
    const summary = elementWith(elementWith(board, /data-managers-fold=""/), /^<summary\b/)
    const kids = childTags(summary)
    const caretAt = kids.findIndex((t) => /aria-hidden="true"/.test(t) && /group-open:rotate-180/.test(t))
    const subAt = kids.findIndex((t) => /data-managers-count=/.test(t))
    const ORPHANABLE = (caret: string, sub: string) => !/(^|\s)max-md:order-1(\s|$)/.test(classOf(caret)) || !/(^|\s)max-md:order-2(\s|$)/.test(classOf(sub)) || !/(^|\s)max-md:basis-full(\s|$)/.test(classOf(sub))
    check("K3 POSITIVE CONTROL the finder flags the base shape: title, subtitle, caret in source order with no reordering",
      ORPHANABLE('<span aria-hidden="true" class="ml-auto text-sm text-muted-foreground group-open:rotate-180">', '<span class="text-sm text-muted-foreground" data-managers-count="1">'))
    check("K3 NEGATIVE (red at base) — below 768px the caret is ordered right after the heading (order-1) and the subtitle takes the next line whole (order-2, basis-full); the summary still wraps",
      !!summary && caretAt >= 0 && subAt >= 0 && !ORPHANABLE(kids[caretAt], kids[subAt]) && hasClass(classOf(tagWith(summary, /^<summary\b/)), "flex-wrap"), { caret: kids[caretAt], sub: kids[subAt] })
  }

  // ═══ K4 — "Who may decide": two labelled cases ═════════════════════════════════════════════════════════════════════════
  section("K4 · correctness: a seat that decides only its part reads \"You\" and \"Rest of the brokerage\" — two cases, two labels")
  {
    const Inspector = fn(EF, "AuthorityInspectorPanel")
    const base = { domain: "routine_message", label: "Routine client messages", who: "The client's assigned agent.", protectedRule: "", actWords: null, machine: "The AI ISA may release…", door: "Command Center decision cards and mobile approvals", resourceLabel: "", ownerName: null,
      decidedBy: "Dana Whitfield (owner)", decidedIsYou: false, reason: "Dana Whitfield (owner) — the only person who may decide it", askWho: null, people: [], lens: { kind: "brokerage", words: "" }, machineGrants: [] }
    const rows = (g: Record<string, unknown>) => {
      const html = Inspector ? render(h(Inspector, { view: { domains: [{ key: "routine_message", label: "Routine client messages" }], chosen: "routine_message", general: { ...base, ...g }, protectedAct: null, refusal: null } })) : ""
      const answer = elementWith(html, /data-inspector-answer=""/)
      return [...answer.matchAll(/<dt[^>]*>([\s\S]*?)<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [visible(m[1]), visible(m[2])] as const)
    }
    const dd = (r: ReadonlyArray<readonly [string, string]>, dt: string) => r.find(([d]) => d === dt)?.[1] ?? null
    /** The reviewed defect: "You may decide this …" and, beside it, "It would go to <someone who is not you>". */
    const TWO_ANSWERS = (r: ReadonlyArray<readonly [string, string]>) => /^You may decide this/.test(dd(r, "You") ?? "") && dd(r, "It would go to") !== null && dd(r, "It would go to") !== "You"
    check("K4 POSITIVE CONTROL the finder flags the reviewed pair (office broker: \"You may decide this for clients in your office\" over \"It would go to: Dana Whitfield (owner)\")",
      TWO_ANSWERS([["You", "You may decide this for clients in your office — as a broker, this office is yours."], ["It would go to", "Dana Whitfield (owner) — this question covers the whole brokerage"]]))
    const within = { you: { may: false, why: "as a broker, this office is yours (not the whole brokerage)", within: "clients in your office" } }
    const asked = rows({ ...within, askWho: "Dana Whitfield (owner)" }), plain = rows(within), nobody = rows({ ...within, decidedBy: null })
    check("K4 NEGATIVE (red at base) — the office broker: \"You\" is their office (one sentence, no second answer in it) and \"Rest of the brokerage\" names the selection's pick and whom to ask; no \"It would go to\" beside a \"You may decide this\"",
      !TWO_ANSWERS(asked) && /^You may decide this for clients in your office — [^.]*\.$/.test(dd(asked, "You") ?? "") && !/\bAsk\b/.test(dd(asked, "You") ?? "")
        && dd(asked, "Rest of the brokerage") === "It would go to Dana Whitfield (owner) — ask them about anything outside clients in your office." && dd(asked, "It would go to") === null, asked)
    check("K4 NEGATIVE (red at base) — the second row says only what the kernel returned: no ask clause without askWho, and \"Nobody\" (escalated, never the owner by default) when the selection picked no one",
      dd(plain, "Rest of the brokerage") === "It would go to Dana Whitfield (owner)." && /^Nobody — it would be escalated/.test(dd(nobody, "Rest of the brokerage") ?? ""), { plain, nobody })
    const owner = rows({ you: { may: true, why: "as the owner, the whole brokerage is yours", within: null }, decidedIsYou: true })
    check("K4 POSITIVE a seat that decides the whole question keeps the one-row answer (\"It would go to: You\") — nothing else changed",
      dd(owner, "It would go to") === "You" && dd(owner, "Rest of the brokerage") === null, owner)
  }

  // ═══ K5 — "Where it is decided" names places ═══════════════════════════════════════════════════════════════════════════
  section("K5 · substance: \"Where it is decided\" for campaigns names places a person can find, from the code's own callers")
  {
    const Inspector = fn(EF, "AuthorityInspectorPanel")
    const general = { ok: true, domain: "campaign", label: "Tenant, team and office campaigns", who: "A broker, the brokerage owner or an admin approves a campaign for the whole brokerage; a team lead approves their own team's.", protectedRule: "", actWords: null, machine: "The AI drafts; it never approves.", door: "Marketing approval (requireMarketingApprover) and standing automation policies", resourceLabel: "", ownerName: null,
      you: { may: false, why: "as a team lead, your team is yours (not the whole brokerage)", within: "your team's campaigns" }, decidedBy: "Dana Whitfield (owner)", decidedIsYou: false, reason: "Dana Whitfield (owner) — the only person who may decide it", askWho: "Dana Whitfield (owner)", people: [], lens: { kind: "brokerage", words: "" }, machineGrants: [] }
    const where = (g: Record<string, unknown>, kinds: string | null) => {
      const html = Inspector ? render(h(Inspector, { view: { domains: [{ key: String(g.domain), label: "x" }], chosen: String(g.domain), general: g, protectedAct: null, refusal: null, ...(kinds ? { approvalsPageKinds: kinds } : {}) } })) : ""
      return visible(/<dt[^>]*>Where it is decided<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(html)?.[1] ?? "")
    }
    const MECHANISM = /^Marketing approval|^Standing automation polic/
    const SIGNERS = /\bsigned\b|\ba broker or admin\b/
    check("K5 POSITIVE CONTROL the finder flags the base line (\"Marketing approval and standing automation policies. …\") as a mechanism, not a place",
      MECHANISM.test("Marketing approval and standing automation policies. What waits on you now — 1 newsletter — is decided on the Approvals page."))
    const lead = where(general, "1 newsletter"), alone = where(general, null)
    // The places named are the code's: requireMarketingApprover is called by app/actions/marketing-studio.ts approveAsset /
    // rejectAsset only, and every file importing those two lives in the Marketing Studio or Settings → Campaign Bundles.
    const callers = filesUnder("app").concat(filesUnder("lib")).filter((f) => /\brequireMarketingApprover\s*\(/.test(code(f)) && !/export (?:async )?function requireMarketingApprover/.test(code(f)))
    const importers = filesUnder("app").filter((f) => /import\s*\{[^}]*\b(?:approveAsset|rejectAsset)\b[^}]*\}\s*from\s*["']@\/app\/actions\/marketing-studio["']/.test(code(f)))
    const PLACES_ARE_THE_CODE = callers.length >= 1 && callers.every((f) => f === "app/actions/marketing-studio.ts") && importers.length >= 1 && importers.every((f) => /^app\/dashboard\/marketing\/studio\/|^app\/settings\/campaign-bundles\//.test(f))
    check("K5 POSITIVE CONTROL the importer scan finds the Marketing Studio's own client (the scan is not blind)", importers.some((f) => /^app\/dashboard\/marketing\/studio\//.test(f)), importers)
    check("K5 NEGATIVE (red at base) — with something waiting on this seat there, the line STARTS with the Approvals page and what waits (1 newsletter); the rest of marketing is placed after it, in the places the code decides it (the door's only caller is app/actions/marketing-studio.ts, imported only under the Marketing Studio and Settings → Campaign Bundles)",
      /^On the Approvals page, for what waits on you now \(1 newsletter\)\. /.test(lead) && /Marketing Studio/.test(lead) && /Campaign Bundles/.test(lead) && !MECHANISM.test(lead) && !SIGNERS.test(lead) && PLACES_ARE_THE_CODE, { lead, callers, importers })
    check("K5 NEGATIVE (red at base) — alone, the line names the places (the Marketing Studio, Settings → Campaign Bundles) and a policy on record — no mechanism name, no signer roster restated",
      /^In the Marketing Studio or Settings → Campaign Bundles\b/.test(alone) && !MECHANISM.test(alone) && !SIGNERS.test(alone) && PLACES_ARE_THE_CODE, alone)
    const routine = where({ ...general, domain: "routine_message", door: "Command Center decision cards and mobile approvals" }, null)
    check("K5 POSITIVE a door that is a place already reads as the kernel wrote it (routine messages)", routine === "Command Center decision cards and mobile approvals.", routine)
  }

  // ═══ K6 — the hero says the one action once ════════════════════════════════════════════════════════════════════════════
  section("K6 · task: the team lead's hero says the one action once — its note names no decider roster")
  {
    const Jump = fn(CC, "DecisionsJump")
    const NL = act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", actionInput: { campaign_name: "First-home path", subject_line: "First-home path" } })
    const leadView = view({ exceptions: [exception({ evidence: { table: "agent_actions", filter: "x", count: 1, via: "x", ids: ["a2"] }, count: 1, title: "1 overdue approval" })] })
    const verdict = fn(EF, "nextActionVerdictFor") && railFor ? EF.nextActionVerdictFor({ item: leadView.exceptions[0], rail: railFor({ actions: [NL], userType: "team_lead", isPlatform: false, approvalsPage: ["a2"] }), approvalsPage: ["a2"] }) : null
    const html = Panel && Jump && Provider ? render(h(Provider, { initial: [], live: false }, h(Panel, { view: leadView, shape: "team", scopeLabel: "Coastline Collective team", now: NOW, verdict, queueWaiting: 0, approvalsPageYours: 1, decisionsJump: h(Jump, { canDecide: false, approvalsPage: 1 }) }))) : ""
    const hero = visible(elementWith(html, /^<article aria-labelledby="next-best-action"/))
    const ROSTER = /In the Command Center|\bdecides (?:it|these)\b/
    check("K6 POSITIVE CONTROL the finder flags the base note (\"… In the Command Center a broker, the brokerage owner or an admin decides it.\")",
      ROSTER.test("Your part: approve or decline on the Approvals page. In the Command Center a broker, the brokerage owner or an admin decides it."))
    check("K6 NEGATIVE (red at base) — the hero's door is the Approvals page, its note says the action and the page, and it names no roster (who decides is \"Who may decide\"'s to say)",
      !!verdict?.door && /data-verdict="decide-elsewhere"/.test(html) && /on the Approvals page\./.test(hero) && !ROSTER.test(hero), hero.slice(0, 400))
  }

  // ═══ K7 — the Approvals-page row shows the opening ═════════════════════════════════════════════════════════════════════
  section("K7 · substance: the team lead's Approvals-page row shows the newsletter's opening — bounded, cut at a word, admitted items only")
  {
    const body = "A note from Jordan\nBuying your first home comes down to three steps, and the first is knowing the monthly number you are comfortable with before you look at a single listing or call a lender about a range.\n\nStep 1 — Know your monthly number\nStart with the payment, not the price. A pre-approval turns it into a range a seller will take seriously.\n\nStep 2 — Read the market\nHomes sold in a median of 21 days last month, so the second showing is often too late.\n\nReady?\nReply and I will set up a call."
    const NL = act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", actionInput: { campaign_name: "First-home path", subject_line: "Your first home in 2027", body_text: body, body_truncated: false } })
    const AD = act({ id: "a1", queue: "ad_creative", actionType: "ad_creative", actionInput: { headline: "Your first home, step by step", primary_text: "Join the first-home path.", call_to_action: "LEARN_MORE", destination_url: "https://larkhaven.example/first-home" } })
    const r = railFor ? railFor({ actions: [NL, AD], userType: "team_lead", isPlatform: false, approvalsPage: ["a2", "a1"] }) : null
    const items: any[] = r?.authority?.approvalsPage?.items ?? []
    const bound = Number(EF.APPROVALS_PAGE_OPENING ?? 0)
    const nl = items.find((i) => /First-home path/.test(String(i.subject))), ad = items.find((i) => i !== nl)
    check("K7 NEGATIVE (red at base) — the admitted newsletter's item carries its opening: a prefix of the issue, at most APPROVALS_PAGE_OPENING characters; the ad's item carries none; still no card",
      !!r && r.actions.length === 0 && bound > 0 && typeof nl?.opening === "string" && nl.opening.length > 0 && nl.opening.length <= bound && body.startsWith(nl.opening) && !!ad && !ad.opening,
      { bound, items: items.map((i) => ({ subject: i.subject, opening: typeof i.opening === "string" ? i.opening.length : i.opening })) })
    const notAdmitted = railFor ? railFor({ actions: [NL], userType: "team_lead", isPlatform: false }) : null
    check("K7 NEGATIVE (red at base) — an item the Approvals page does not admit carries nothing of the draft (no item at all); the positive case above is not vacuous",
      !!notAdmitted && notAdmitted.actions.length === 0 && !notAdmitted.authority.approvalsPage && typeof nl?.opening === "string", notAdmitted?.authority?.approvalsPage ?? null)
    const row = elementWith(railHtml("team_lead", [NL], { approvalsPage: ["a2"] }), /data-approvals-page-yours=/)
    const opening = decode(/<span[^>]*data-approvals-page-opening=""[^>]*>([\s\S]*?)<\/span>/.exec(row)?.[1] ?? "")
    const kept = opening.replace(/…$/, "")
    const MID_WORD = kept.length > 0 && body.length > kept.length && /[A-Za-z0-9]/.test(body.charAt(kept.length)) && /[A-Za-z0-9]$/.test(kept)
    check("K7 POSITIVE CONTROL the opening finder reads a row specimen", /data-approvals-page-opening=""/.test('<span class="mt-1 block" data-approvals-page-opening="">A note from Jordan</span>'))
    check("K7 NEGATIVE (red at base) — the row shows the opening: whole words from the top of the issue, a few lines, never mid-word; still ONE link, no button",
      !!opening && body.startsWith(kept) && kept.length <= 241 && kept.length < body.length && !MID_WORD && /^A note from Jordan/.test(kept) && (row.match(/<a\b/g) ?? []).length === 1 && /<a href="\/approvals"/.test(row) && !/<button\b/.test(row),
      { opening: opening.slice(-80), length: opening.length })
  }

  // ═══ K8 — the quarter review ═══════════════════════════════════════════════════════════════════════════════════════════
  section("K8 · correctness: \"The standard held\" only when AI-prepared work was reviewed; the review's lines are body-sized")
  {
    const compose = fn(QR, "composeQuarterlyReview"), Card = fn(QRC, "QuarterlyReviewCard")
    const facts = (over: Record<string, unknown> = {}) => ({ windowLabel: "Oct 1 – Dec 25", planTier: null, closedDeals: 0, closedVolume: 0, activeDeals: 0, newContacts: 0, approvals: 0, autonomousActs: 0, grantsHeld: 0, conflictsCaught: 0, giftsOrdered: 0, briefingsOpened: 0, unusedRails: ["Gift Studio — order one gift to start"], trustIncidents: 0, expansion: null, ...over })
    const lines = (r: any) => (r ? [...r.outcomes, ...r.trust, ...r.gaps, ...r.nextMoves].join(" | ") : "")
    const PRAISE = /The standard held/
    const unreviewed = compose ? compose(facts({ closedDeals: 1, activeDeals: 2 })) : null
    const approved = compose ? compose(facts({ closedDeals: 1, activeDeals: 2, approvals: 3 })) : null
    const granted = compose ? compose(facts({ closedDeals: 1, activeDeals: 2, autonomousActs: 2 })) : null
    check("K8 POSITIVE CONTROL a quarter with approvals keeps the praise and the zero-incident line (the finder sees it)", !!approved && PRAISE.test(lines(approved)) && /Zero trust incidents/.test(lines(approved)), lines(approved))
    check("K8 NEGATIVE (red at base) — a quarter with a closing but NOTHING reviewed (no approval, no act under a grant) keeps the zero-incident fact and drops the praise; an act under a grant counts as reviewed work",
      !!unreviewed && !unreviewed.quiet && /Zero trust incidents/.test(lines(unreviewed)) && !PRAISE.test(lines(unreviewed)) && !!granted && PRAISE.test(lines(granted)), lines(unreviewed))
    const html = approved && Card ? render(h(Card, { review: approved, pulse: [] })) : ""
    const lists = tagsWith(html, /^<ul\b/).map(classOf)
    // A line of the review is body text (14px, text-sm — never text-xs); a label is never under the caption token (12px): an
    // arbitrary pixel size under 12 is what the base drew (text-[11px] labels, a text-[10px] badge).
    const LINE_SMALL = (cls: string) => !hasClass(cls, "text-sm") || hasClass(cls, "text-xs")
    const UNDER_CAPTION = (cls: string) => /(^|\s)text-\[(?:[0-9]|1[01])px\](\s|$)/.test(cls)
    check("K8 POSITIVE CONTROL the size finders flag the base list (\"space-y-0.5 text-xs\"), the base label (\"text-[11px]\") and the base badge (\"text-[10px]\")",
      LINE_SMALL("mt-1 space-y-0.5 text-xs") && UNDER_CAPTION("text-[11px] font-medium uppercase") && UNDER_CAPTION("bg-emerald-100 text-emerald-800 text-[10px]"))
    const under = tagsWith(html, /^<(?:p|ul|li|span|div)\b/).filter((t) => UNDER_CAPTION(classOf(t)))
    check("K8 NEGATIVE (red at base) — every list of the quarter review is body-sized (text-sm) and no label or badge of it is drawn under the caption token",
      lists.length >= 2 && !lists.some(LINE_SMALL) && under.length === 0, { lists, under: under.slice(0, 3) })
  }

  // ═══ K9 — three tiles, one row ═════════════════════════════════════════════════════════════════════════════════════════
  section("K9 · resp: three glance tiles make one row from @lg (the column beside the rail at 1280); four keep @2xl")
  {
    const glance = (html: string) => classOf(tagWith(html, /aria-label="At a glance"/))
    const tiles = (html: string) => (elementWith(html, /aria-label="At a glance"/).match(/<li\b/g) ?? []).length
    const three = panel({}), four = panel({ view: view({ exceptions: [exception({ exposureCents: 1_250_000 })] }) })
    const ROW_FROM = (cls: string, n: number) => (cls.match(new RegExp(`(?:^|\\s)@([a-z0-9]+):grid-cols-${n}(?=\\s|$)`)) ?? [])[1] ?? null
    check("K9 POSITIVE CONTROL the finder reads the base three-tile row as starting at @2xl (672px — wider than the column beside the rail)", ROW_FROM("grid grid-cols-2 @2xl:grid-cols-3", 3) === "2xl")
    check("K9 NEGATIVE (red at base) — three tiles: one row from @lg, never two-over-one at the rail's column width; the odd last tile spans its row only at two to a row",
      tiles(three) === 3 && ROW_FROM(glance(three), 3) === "lg" && hasClass(glance(three), "@lg:[&>*:last-child:nth-child(odd)]:col-span-1"), glance(three))
    check("K9 POSITIVE four tiles keep their @2xl row (nothing else moved)", tiles(four) === 4 && ROW_FROM(glance(four), 4) === "2xl" && ROW_FROM(glance(four), 3) === null, glance(four))
  }

  // ═══ K10 — the masthead ════════════════════════════════════════════════════════════════════════════════════════════════
  section("K10 · identity: the masthead's scope stack aligns with the headline from 1280px; the scope is stated once")
  {
    const html = panel({ scopeLabel: "Harbor Office", scopeNote: "Yours because you lead Harbor Office.", scopeFilter: h("select", { "aria-label": "Command Center scope" }) })
    const header = classOf(tagWith(html, /^<header\b/)), stack = classOf(tagWith(html, /data-masthead-scope=""/))
    const LOOSE = (hd: string, st: string) => !(hasClass(hd, "xl:grid") && hasClass(hd, "xl:items-start") && hasClass(st, "xl:items-end") && hasClass(st, "xl:text-right"))
    check("K10 POSITIVE CONTROL the finder flags the base header (a wrapping flex row, items-end) and its left-aligned stack", LOOSE("flex flex-wrap items-end justify-between gap-x-8 gap-y-4", "flex min-w-0 flex-col items-start gap-2"))
    check("K10 NEGATIVE (red at base) — from 1280px the header is two columns on the eyebrow's line (grid, items-start) and the scope stack's lines end on the content column's right edge",
      !LOOSE(header, stack) && hasClass(header, "xl:grid-cols-[minmax(0,1fr)_auto]") && hasClass(header, "flex-wrap"), { header, stack })
    const pill = (p: string) => visible(elementWith(elementWith(p, /data-masthead-scope=""/), /^<p\b/))
    const without = panel({ scopeLabel: "Harbor Office", scopeNote: "Yours because you lead Harbor Office." })
    check("K10 POSITIVE CONTROL without a filter the pill still states the scope (\"· Harbor Office\") — the masthead's only statement of it", /· Harbor Office/.test(pill(without)), pill(without))
    check("K10 NEGATIVE (red at base) — with the Viewing filter below it, the pill names the role only: the scope is stated once in the masthead, by the control that changes it",
      !!pill(html) && !/Harbor Office/.test(pill(html)) && /aria-label="Command Center scope"/.test(elementWith(html, /data-masthead-scope=""/)), pill(html))
  }

  // ═══ K11 — 44px, body-sized targets ════════════════════════════════════════════════════════════════════════════════════
  section("K11 · a11y: the example chips, \"Read the whole newsletter\" and \"Offices and access\" are 44px, body-sized targets")
  {
    const TARGET = (cls: string) => hasClass(cls, "min-h-touch") && !cls.split(/\s+/).some((t) => /^(?:sm|md|lg|xl):min-h-0$/.test(t)) && hasClass(cls, "text-sm") && !hasClass(cls, "text-xs")
    check("K11 POSITIVE CONTROL the finder flags the base chip (\"min-h-touch … text-xs … lg:min-h-0\") and the base toggle (text-xs)",
      !TARGET("min-h-touch rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-600 hover:bg-slate-200 lg:min-h-0") && !TARGET("inline-flex min-h-touch items-center rounded-md text-xs font-medium"))
    const Bar = fn(BAR, "CommandBar")
    const bar = Bar ? render(h(Bar, {})) : ""
    const chips = tagsWith(bar, /^<button\b/).filter((t) => /rounded-full/.test(t) && /bg-slate-100/.test(t)).map(classOf)
    check("K11 NEGATIVE (red at base) — every example chip of the command bar is 44px at every width, with 14px words", chips.length >= 3 && chips.every(TARGET), chips.slice(0, 2))
    const long = "A note from Jordan\nBuying your first home comes down to three steps.\n\nStep 1 — Know your monthly number\nStart with the monthly payment you are comfortable with, not the price.\n\nA pre-approval turns it into a range.\n\nStep 3 — Read the market\nHomes sold in a median of 21 days last month.\n\nReady?\nReply and I will set up a call to walk through the numbers together, at a time that suits you this week or next."
    const card = railHtml("broker_owner", [act({ id: "a2", queue: "newsletter", actionType: "approve_newsletter", actionInput: { subject_line: "Your first home in 2027", body_text: long, body_truncated: false } })])
    const toggle = classOf(tagWith(card, /aria-controls=/))
    check("K11 NEGATIVE (red at base) — \"Read the whole newsletter\" is a 44px target with body-sized words", /Read the whole newsletter/.test(visible(card)) && TARGET(toggle), toggle)
    const link = /<Link\b[^>]*href="\/dashboard\/settings\/offices"[^>]*className="([^"]*)"[^>]*>\s*Offices and access/.exec(page)?.[1] ?? ""
    check("K11 NEGATIVE (red at base) — the masthead's \"Offices and access\" link is a 44px target with body-sized words (page.tsx, stripped source)", !!link && TARGET(link), link)
  }

  // ═══ K12 — the policy card's edge ══════════════════════════════════════════════════════════════════════════════════════
  section("K12 · substance: the policy card's warning edge follows the state")
  {
    const Policy = fn(PD, "PolicyDecisionsPanel")
    const AMBER = (tag: string) => /(^|\s)border-l-amber-500(\s|$)/.test(classOf(tag))
    check("K12 POSITIVE CONTROL the finder flags the base empty line's amber edge", AMBER('<div class="rounded-panel border border-border border-l-4 border-l-amber-500 bg-card px-4 py-3" data-policy-card="empty">'))
    const scoped = Policy ? render(h(Policy, { groups: [], whole: false })) : "", whole = Policy ? render(h(Policy, { groups: [], whole: true })) : ""
    const rows = Policy ? render(h(Policy, { groups: [{ transactionId: null, label: "Not tied to a deal", rows: [{ id: "p1", createdAt: "2026-03-03T12:00:00Z", transactionId: null, documentId: null, targetType: "newsletter", targetId: "n1", documentType: null, documentCreatedAt: null, decision: "amber", reasons: ["A claim needs a source."], recommendedAction: null, requiredApproverRole: "broker" }] }], whole: true })) : ""
    check("K12 NEGATIVE (red at base) — nothing flagged (scoped or whole) draws the plain line, no warning edge",
      [scoped, whole].every((x) => /data-policy-card="empty"/.test(x) && !AMBER(tagWith(x, /data-policy-card="empty"/))), [tagWith(scoped, /data-policy-card=/), tagWith(whole, /data-policy-card=/)])
    const flagged = tagWith(rows, /data-policy-card="flagged"/)
    check("K12 NEGATIVE (red at base) — something flagged keeps the amber edge and is marked as needing a person (data-needs-person — the fold never hides it)",
      !!flagged && AMBER(flagged) && /data-needs-person=""/.test(flagged) && /Needs a look/.test(visible(rows)), flagged)
  }

  // ═══ K13 — the owner's lower fold ══════════════════════════════════════════════════════════════════════════════════════
  section("K13 · task: the owner's lower blocks fold under ONE disclosure below 1024px — closed, named, nothing needing a person hidden")
  {
    const FOLD: string = typeof EF.LOWER_FOLD === "string" ? EF.LOWER_FOLD : ""
    const folds = (tag: string, F = FOLD) => !!F && hasClass(classOf(tag), F)
    const SPECIMEN = "max-lg:[body:has([data-lower-fold]:not([open]))_&]:hidden"
    check("K13 POSITIVE CONTROL the fold finder recognises a fold class on a specimen and not on a plain card", folds(`<div class="min-w-0 ${SPECIMEN}">`, SPECIMEN) && !folds('<div class="min-w-0 xl:flow-root">', SPECIMEN))
    check("K13 NEGATIVE (red at base) — the fold's rule: below 1024px only, while the disclosure is closed, and never for a block that is the link's target or holds something needing a person",
      /^max-lg:\[/.test(FOLD) && /\[data-lower-fold\]:not\(\[open\]\)/.test(FOLD) && /:not\(:target\)/.test(FOLD) && /:not\(:has\(:target\)\)/.test(FOLD) && /:not\(:has\(\[data-needs-person\]\)\)/.test(FOLD) && /\]:hidden$/.test(FOLD), FOLD)
    const props = { rail: h("div", null, "RAIL"), setupCard: h("p", null, "SETUP"), workspaces: { tiles: [{ key: "deals", label: "Deals", href: "/dashboard/transactions", destination: "the deals board", blurb: "Every deal in flight.", signal: null }], absent: [], platform: false }, after: h(React.Fragment, null, h("p", null, "CARD-ONE"), h("p", null, "CARD-TWO")), trailing: h("p", null, "TRAILING") }
    const owner = panel({ ...props, foldLower: { also: ["the quarter review", "who may decide"] } })
    const other = panel(props)
    const details = tagWith(owner, /data-lower-fold=""/)
    const holds = visible(elementWith(owner, /data-lower-fold-holds=/))
    const lowered = tagsWith(owner, /data-lower="/)
    const kinds = lowered.map((t) => /data-lower="([^"]+)"/.exec(t)?.[1])
    check("K13 NEGATIVE (red at base) — the owner's panel draws ONE disclosure, closed, hidden from 1024px, naming what it holds (its own numbers and what ran, then the page's blocks)",
      tagsWith(owner, /data-lower-fold=""/).length === 1 && /^<details\b/.test(details) && !/\bopen\b/.test(details.replace(/data-[a-z-]+="[^"]*"/g, "")) && hasClass(classOf(details), "lg:hidden")
        && /^The numbers\b/.test(holds) && /your workspaces/.test(holds) && /what ran/.test(holds) && /the quarter review/.test(holds) && /who may decide/.test(holds), { details, holds })
    check("K13 NEGATIVE (red at base) — every block the summary names carries the fold's class (numbers, what ran, each card, the trailing block), and the hero, the rail and the setup checklist never do",
      ["numbers", "workspaces", "what-ran", "card", "trailing"].every((k) => kinds.includes(k)) && lowered.every((t) => folds(t)) && kinds.filter((k) => k === "card").length === 2
        && !folds(tagWith(owner, /data-decision-rail=""/)) && !folds(tagWith(owner, /data-setup-card=""/)) && !folds(tagWith(owner, /^<article aria-labelledby="next-best-action"/)),
      { kinds, unfolded: lowered.filter((t) => !folds(t)).map((t) => classOf(t).slice(0, 160)), fold: FOLD.slice(0, 60) })
    check("K13 POSITIVE every other seat's panel is unchanged: no disclosure, no folded block", !/data-lower-fold=/.test(other) && !(FOLD && other.includes(FOLD)) && !/data-lower="/.test(other))
    const fold = /const foldLower = ([^\n]+)\n([^\n]*)\n([^\n]*)/.exec(page)
    const trust = /\{trustShown && <div className=\{foldLower \? LOWER_FOLD : undefined\}/.test(page)
    check("K13 NEGATIVE (red at base) — page.tsx folds only the tenant principal's page (tenantPrincipalView, never platform staff), names the agents card, the quarter review, an unflagged policy card, \"who may decide\" and manager trust, and folds the trust card with the same rule",
      !!fold && /^tenantPrincipalView && !isSuperadmin$/.test(fold[1].trim()) && ["\"your agents\"", "\"the quarter review\"", "\"policy decisions\"", "\"who may decide\"", "\"manager trust\""].every((n) => fold[2].includes(n)) && /!policyFlagged/.test(fold[2]) && /foldLower=\{foldLower\}/.test(page) && trust,
      fold ? fold.slice(1).join(" / ").slice(0, 400) : "no foldLower")
  }

  // ═══ K14 — the accuracy glance's scope ═════════════════════════════════════════════════════════════════════════════════
  section("K14 · correctness: the accuracy glance says its counts cover the whole brokerage — the loader reads the tenant only")
  {
    const Acc = fn(ACC, "AutonomyAccuracyCard")
    const html = Acc ? render(h(Acc, { summary: { earned: 1, supervised: 2, gathering: 0, held: 0, heldCounted: true, holdWindowDays: 30, hasSignal: true } })) : ""
    const UNSCOPED = (t: string) => /kinds? of work (?:a person approves|runs? on (?:its|their) own)(?! across the brokerage)/.test(t)
    check("K14 POSITIVE CONTROL the finder flags the base count (\"2 kinds of work a person approves\", no scope)", UNSCOPED("2 kinds of work a person approves"))
    // What the words rest on: the page loads the gate for the tenant alone (loadAccuracyGateReport(brokerageId) — no office, team
    // or agent argument), so "across the brokerage" is what was counted.
    const TENANT_ONLY = /loadAccuracyGateReport\(brokerageId\)/.test(page) && !/loadAccuracyGateReport\(brokerageId,/.test(page)
    check("K14 NEGATIVE (red at base) — both counts say they cover the whole brokerage, and the block is marked so — true to the loader, which reads the tenant alone",
      /2 kinds of work a person approves across the brokerage/.test(visible(html)) && /1 kind of work runs on its own across the brokerage/.test(visible(html)) && !UNSCOPED(visible(html)) && /data-accuracy-scope="brokerage"/.test(html) && TENANT_ONLY, { text: visible(html).slice(0, 300), TENANT_ONLY })
  }

  // ═══ K15 — the brokerage named before the badge route answers ══════════════════════════════════════════════════════════
  section("K15 · identity: the shell names the brokerage from the page's SESSION-read name until the badge route answers")
  {
    const shell = code(P.SHELL)
    const ONLY_ROUTE = (src: string) => /const tenantName = badgeCounts\?\.tenant_name \?\? null\b/.test(src)
    check("K15 POSITIVE CONTROL the finder flags the base shell (the brokerage's name read from the badge route alone)", ONLY_ROUTE("  const tenantName = badgeCounts?.tenant_name ?? null\n"))
    const hookAt = shell.search(/const pageTenantName = usePageTenantName\(/), firstReturn = shell.search(/if \(shouldBypass\) \{/)
    check("K15 NEGATIVE (red at base) — the shell falls back to the page's declared name (data-session-tenant-name inside #main-content), read by a hook called before any early return; the route's answer still wins",
      !ONLY_ROUTE(shell) && /const tenantName = badgeCounts\?\.tenant_name \?\? pageTenantName\b/.test(shell) && /getElementById\('main-content'\)/.test(shell) && /querySelector<HTMLElement>\('\[data-session-tenant-name\]'\)/.test(shell)
        && hookAt >= 0 && firstReturn >= 0 && hookAt < firstReturn && /new MutationObserver\(/.test(shell), { hookAt, firstReturn })
    const masthead = panel({ tenantName: "Larkhaven Realty Group" }), none = panel({})
    // What it declares is the SESSION's brokerage: page.tsx reads brokerages by the session's brokerageId — never a request value.
    const SESSION_NAME = /from\("brokerages"\)\.select\("name"\)\.eq\("id", brokerageId\)/.test(page) && /tenantName=\{tenantName\}/.test(page)
    check("K15 NEGATIVE (red at base) — the Command Center declares the name it rendered (the masthead's tenant line, read from the session's brokerage), and declares nothing when it has none",
      /data-session-tenant-name="Larkhaven Realty Group"/.test(masthead) && !/data-session-tenant-name/.test(none) && SESSION_NAME, { SESSION_NAME })
  }

  // ═══ K16 — the settings strip's arrows ═════════════════════════════════════════════════════════════════════════════════
  section("K16 · resp: the settings strip never draws a label under a scroll arrow (the review of /settings/phone at 390)")
  {
    const strip = code(P.STRIP)
    const rem = (s: string | undefined) => (s === undefined ? NaN : Number(s))
    /** For one source: the cue's width (rem), the fade before the left arrow and before the right one (rem of full transparency),
     *  and the strip's scroll padding (rem). A side with no fade reads 0. */
    const measure = (src: string) => {
      const cueW = rem(/const CUE = '[^']*\bw-(\d+)\b/.exec(src)?.[1]) / 4
      const masks = [...src.matchAll(/\[mask-image:linear-gradient\(to_right,([^\]]*)\)\]/g)].map((m) => m[1])
      const left = Math.max(0, ...masks.map((m) => rem(/^transparent_([\d.]+)rem\b/.exec(m)?.[1])).filter((n) => !Number.isNaN(n)))
      const right = Math.max(0, ...masks.map((m) => rem(/transparent_calc\(100%_-_([\d.]+)rem\)$/.exec(m)?.[1])).filter((n) => !Number.isNaN(n)))
      const pad = rem(/\bscroll-px-\[([\d.]+)rem\]/.exec(src)?.[1]) || (rem(/\bscroll-px-(\d+)\b/.exec(src)?.[1]) / 4) || 0
      return { cueW, left, right, pad }
    }
    const COVERS = (m: ReturnType<typeof measure>) => !(m.cueW > 0 && m.left >= m.cueW && m.right >= m.cueW && m.pad >= m.cueW)
    const BASE = "const CUE = 'absolute inset-y-0 flex w-12 items-center text-gray-700';\n<ul className=\"flex gap-1 px-3 py-1 whitespace-nowrap overflow-x-auto snap-x scroll-px-3 [mask-image:linear-gradient(to_right,black_88%,transparent)] pr-10\">"
    check("K16 POSITIVE CONTROL the finder flags the base strip: 3rem arrows over a strip with no fade on the left and a scroll padding of 0.75rem", COVERS(measure(BASE)), measure(BASE))
    const m = measure(strip)
    check("K16 NEGATIVE (red at base) — under each drawn arrow the strip is faded out for at least the arrow's width, and its scroll padding keeps a snapped or focused label clear of it",
      !COVERS(m), m)
    // The fade is judged by RUNNING the strip's own fade expression (fadeAfter / STRIP_FADE, read from stripped source) on every
    // state the strip can be in — not by its spelling. Measured: a left fade exactly while the left arrow is drawn, a right fade
    // exactly while the right one is. Not yet measured (the server's paint, no arrow drawn): the right edge fades, the left does not.
    const fadeAfterExpr = /const fadeAfter = ([^;]+);/.exec(strip)?.[1]
    const fadeExpr = /const STRIP_FADE = ([^;]+);/.exec(strip)?.[1]
    let fadeOf: ((beyond: { before: boolean; after: boolean }, measured: boolean) => string) | null = null
    try { fadeOf = fadeExpr ? (new Function("beyond", "measured", `const fadeAfter = ${fadeAfterExpr ?? "beyond.after"}; return ${fadeExpr};`) as any) : null } catch { fadeOf = null }
    const sides = (cls: string) => ({ left: /linear-gradient\(to_right,transparent_/.test(cls), right: /transparent_calc\(100%_-_[\d.]+rem\)\)\]/.test(cls) })
    const states = [[false, false], [true, false], [false, true], [true, true]].map(([before, after]) => ({ before, after, got: fadeOf ? sides(fadeOf({ before, after }, true)) : null }))
    const first = fadeOf ? sides(fadeOf({ before: false, after: false }, false)) : null
    check("K16 POSITIVE CONTROL the side finder reads a left-only, a right-only and a two-sided fade class for what they are",
      JSON.stringify([sides("[mask-image:linear-gradient(to_right,transparent_3rem,black_4.5rem)]"), sides("[mask-image:linear-gradient(to_right,black_calc(100%_-_4.5rem),transparent_calc(100%_-_3rem))]"), sides("[mask-image:linear-gradient(to_right,black_88%,transparent)]")])
        === JSON.stringify([{ left: true, right: false }, { left: false, right: true }, { left: false, right: false }]))
    check("K16 NEGATIVE (red at base) — the fade follows the arrows: measured, a fade on the left exactly while the left arrow is drawn and on the right exactly while the right one is; before the strip is measured (no arrow drawn) the right edge fades and the left does not",
      !!fadeOf && states.every((st) => st.got?.left === st.before && st.got?.right === st.after) && first?.left === false && first?.right === true
        && /\$\{STRIP_FADE\}/.test(strip) && /\{beyond\.before && \(\s*<button\b[^>]*data-strip-cue="before"/.test(strip) && /\{beyond\.after && \(\s*<button\b[^>]*data-strip-cue="after"/.test(strip),
      { states, first })
    check("K16 POSITIVE every label is still reachable: the arrows still move the strip (scrollBy), it still scrolls (overflow-x-auto), and every section is still a link",
      /scrollBy\(\{/.test(strip) && /overflow-x-auto/.test(strip) && /<Link\b/.test(strip))
  }

  // ═══ K17 — the chain ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("K17 · chain: the guard chain runs this guard exactly once, after test:wave159-vf")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })()
    const chain = String(pkg?.scripts?.guard ?? "")
    const steps = chain.split("&&").map((s) => s.trim().replace(/^npm run (?:-s )?/, ""))
    check("K17 NEGATIVE (red at base) — test:wave159-wk runs this file, and the chain runs it exactly once, after test:wave159-vf",
      pkg?.scripts?.["test:wave159-wk"] === "tsx scripts/wave159-wk-guard.ts" && steps.filter((s) => s === "test:wave159-wk").length === 1 && steps.indexOf("test:wave159-vf") >= 0 && steps.indexOf("test:wave159-wk") > steps.indexOf("test:wave159-vf"),
      { script: pkg?.scripts?.["test:wave159-wk"] ?? null })
  }

  console.log(`\n${failed === 0 ? "WAVE159_WK_PASS" : "WAVE159_WK_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: no browser — the fold, the caret's order, the grid at 1280 and the strip's fade are judged on the markup and class tokens they rest on, not on pixels (Tailwind's compiled CSS is not read); page.tsx, app-shell.tsx and SettingsSidebar.tsx are read from stripped source, not rendered; the shell's fallback is not run in a DOM; the quarter review is judged on the composer's lines and the card's markup; the Approvals page itself is not loaded.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
