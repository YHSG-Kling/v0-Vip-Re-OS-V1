/**
 * scripts/wave159-wc-guard.ts — `npm run test:wave159-wc` (wave 159 round QZ, screen pass 9, fix lane WC).
 *
 * The Command Center for the owner (incl. the empty tenant), the office broker and the team lead, from the reviewer's pass-8
 * reading (scores-p8/score-U4.md). Every check is RED at f555f443b and green after; every absence check carries a positive
 * control that proves its finder still recognises the defect it was written for.
 *
 *   WC1  TASK — four manager sections ("Managers and approvals", "Managers on duty", "AI Executive Standup", "Manager standup")
 *        are ONE section under ONE heading, each a part (h3 / the standup's disclosure) of it.
 *   WC2  CORRECTNESS — the board's subtitle states the rail's OWN count of what waits on you and where it is decided (the team
 *        lead read "the approvals waiting on someone else" beside "Waiting on you: 1").
 *   WC3  TASK — "Handled automatically" is said once (the glance tile); the breakdown under it is titled for what it holds.
 *   WC4  TASK — the empty tenant's setup is ONE card: the checklist is inside the setup hero, and its count is said once.
 *   WC5  TASK — two or more areas withheld from a narrower view read as ONE sentence naming each.
 *   WC6  SUBSTANCE — plain words: no "SLA" / "breached" in the exception, the on-duty card or the weekly plan's reason.
 *   WC7  SUBSTANCE / CORRECTNESS — "Who may decide": the answer is shown, the rule folds; the reason never says "tie-break"; no
 *        code name reaches "Where it is decided", and it names the Approvals page when the rail does.
 *   WC8  CORRECTNESS — the compliance line says what the gate checked: the Fair Housing wording scan always; consent only when a
 *        recipient's row was read; never "consent verified" on broadcast copy.
 *   WC9  CORRECTNESS — the role label names the fact the shape reads ("Single-office brokerage"), never "office staff".
 *   WC10 A11Y — a labelled "Decisions for you" control rendered by the page itself, at every width, with the rail's count.
 *   WC11 A11Y — "Send" says why it is off (a hint the input points to).
 *   WC12 TASK — the team lead's rail: one plain link to the Approvals page; the hero keeps the one button.
 *   WC13 SUBSTANCE — the empty trust meter and the empty policy card are one line each; the policy subtitle has no "amber or red
 *        verdict on the policy ledger".
 *   WC14 SUBSTANCE — the quarterly review in plain words: no "cadence engine", "rail", "adoption pulse", "Sitting unused".
 *   WC15 TASK / IDENTITY — the office's scope said once: the "Offices in this view" box moved under the masthead pill; the
 *        board's static scope chip is drawn only when it is a filter; the pill lines up with the headline when it wraps.
 *   WC16 CHAIN — the guard chain runs this guard exactly once.
 *
 * Harness: scripts/wave159-uh-guard.ts's — modules load from ROOT through react-dom/server; app/actions are stubs, the Supabase
 * clients are inert, fetch is blocked. ROOT = W159WC_ROOT or the cwd (red-at-base is run in this tree with its edits stashed).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"

const ROOT = process.env.W159WC_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd() || process.env.W159WC_BASE === "1"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 90)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 700)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams (the UH harness): modules load from ROOT; Next-only specifiers, server actions and the Supabase clients are inert ─────
const G = globalThis as any
G.__WC = { React: null as any }
const S = "globalThis.__WC"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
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
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    const key = Object.keys(BY_URL).find((k) => path === realUrl(k))
    if (key) return { url: dataUrl(BY_URL[key]), shortCircuit: true }
    return r
  },
})
G.fetch = async () => { throw new Error("network blocked by the guard") }
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, " ").trim()
const tagWith = (html: string, attr: RegExp) => [...html.matchAll(/<[a-z0-9]+\b[^>]*>/g)].map((m) => m[0]).find((t) => attr.test(t)) ?? ""
const classOf = (tag: string) => (/class="([^"]*)"/.exec(tag)?.[1] ?? "").replace(/&amp;/g, "&")
const hasClass = (cls: string, c: string) => cls.split(/\s+/).includes(c)
/** The markup of the first element whose opening tag matches `attr`, through its balanced closing tag. */
function elementWith(html: string, attr: RegExp): string {
  const open = [...html.matchAll(/<([a-z0-9]+)\b[^>]*>/g)].find((m) => attr.test(m[0]))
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

const P = {
  CC: "app/dashboard/admin/command-center/command-center-client.tsx",
  EF: "app/dashboard/admin/command-center/exceptions-first-panel.tsx",
  PAGE: "app/dashboard/admin/command-center/page.tsx",
  BAR: "app/dashboard/admin/command-center/command-center-client.tsx",
  TRUST: "app/dashboard/admin/command-center/trust-meter.tsx",
  POLICY: "app/dashboard/admin/command-center/policy-decisions-panel.tsx",
  QRC: "app/dashboard/admin/command-center/quarterly-review-card.tsx",
  METER: "app/components/onboarding/critical-setup-meter.tsx",
  CS: "lib/onboarding/critical-setup.ts",
  EXC: "lib/kernel/exceptions-first.ts",
  LOADER: "lib/kernel/command-center.ts",
  AUTH: "lib/kernel/approval-authority.ts",
  DISSENT: "lib/kernel/manager-dissent.ts",
}

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__WC.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-wc-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  const [CC, EF, BAR, TRUST, POLICY, QRC, METER, CS, EXC] = await Promise.all([P.CC, P.EF, P.BAR, P.TRUST, P.POLICY, P.QRC, P.METER, P.CS, P.EXC].map(load))
  for (const [n, m] of Object.entries({ CC, EF, BAR, TRUST, POLICY, QRC, METER, CS, EXC })) if (m.__err) console.log(`  (load ${n}: ${m.__err})`)

  // ── fixtures (the UH shapes) ─────────────────────────────────────────────────────────────────────────────────────────────
  const NOW = new Date("2026-03-04T12:00:00Z")
  const ORDER: string[] = EXC.EXCEPTION_CATEGORY_ORDER ?? []
  const LABEL = (k: string) => EXC.EXCEPTION_CATEGORIES?.[k]?.label ?? k
  const activity = { status: "counted", total: 7, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }
  const exception = (over: Record<string, unknown> = {}) => ({ rank: 1, key: "human_intervention:sla_breached", category: "human_intervention", severity: "high", title: "2 overdue approvals", why: "Two drafts have waited more than a day.", count: 2, exposureCents: null, oldestAt: "2026-03-02T12:00:00Z", managers: ["campaign_orchestrator"], evidence: { table: "agent_actions", filter: "x", count: 2, via: "x", ids: ["a1", "a2"] }, door: { label: "Decide now", href: "/dashboard/admin/command-center#approval-queue" }, ...over })
  const categories = (published: number, withheld: number) => ORDER.slice(0, published + withheld).map((k, i) => ({ key: k, label: LABEL(k), reader: "", status: i < published ? "published" : "withheld", count: 0, reason: i < published ? null : "covers the whole brokerage" }))
  const view = (over: Record<string, unknown> = {}) => ({ headline: "", scope: "brokerage", activity, exceptions: [exception()], categories: categories(ORDER.length, 0), handledAutomatically: { total: 7, buckets: [{ key: "x", label: "Messages drafted", count: 7, byStatus: { completed: 7 } }], unbucketed: 0 }, ...over })
  const Panel = fn(EF, "ExceptionsFirstPanel")
  const panel = (p: Record<string, unknown>) => (Panel ? render(h(Panel, { view: view(), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, ...p })) : "")

  const act = (over: Record<string, unknown>) => ({ id: "x", brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: "Campaign Orchestrator", proposedAt: "2026-03-03T06:00:00Z", ageHours: 30, slaLevel: "breached", rationale: "The open house is Sunday.", actionInput: {}, compliance: { status: "clear", manager: "compliance_officer", findings: [] }, managedAgentSessionId: null, ...over })
  const AD = act({ id: "a1", queue: "ad_creative", actionType: "ad_creative", actionInput: { headline: "Your first home, step by step", primary_text: "Join the first-home path.", call_to_action: "LEARN_MORE", destination_url: "https://larkhaven.example/first-home", media_asset_url: null } })
  const NL = act({ id: "a2", queue: "newsletter", actionType: "newsletter", actionInput: { subject: "First-home path", body: "Hello." } })
  const CM = act({ id: "a3", queue: "client_message", actionType: "approve_client_message", managerKey: "deal_coordinator", managerLabel: "Deal Coordinator", slaLevel: "ok", actionInput: { audience: "seller", channel: "email", subject: "Inspection", body: "Hi.", recipient_contact_id: "c1" } })
  const railFor = fn(EF, "decisionRailFor"), Rail = fn(CC, "DecisionRail"), Provider = fn(CC, "DecisionQueueProvider"), Client = fn(CC, "CommandCenterClient")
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
    weeklyExecPlan: plan([{ rank: 1, kind: "approval_backlog", title: "Clear Campaign Orchestrator's 2 overdue approvals", managerLabel: "Campaign Orchestrator", manager: "campaign_orchestrator", why: "2 proposals have breached SLA (of 2 pending). Each is a ready deliverable the team is waiting on — a few clicks releases them.", impactBand: "medium", urgency: 90, estimatedImpactCents: null, needsHuman: true, entityId: null }]),
    exceptionsFirst: null, deliverables: null, roiLedger: null, brokerageTwin: null, economicGraph: null, retentionBoard: null, retentionOutcomes: null,
    skillBoard: null, revenueShareBoard: null, curriculumBoard: null, decisionVelocity: null, heldSendTotals: null, allocationBoard: null,
    ...over,
  })
  /** The board inside the page's provider: `initial` is the rail's queue, `live` whether it is this seat's to decide. */
  const board = (initial: any[], live: boolean, extra: Record<string, unknown> = {}) => {
    if (!Client || !Provider) return ""
    return render(h(Provider, { initial, live }, h(Client, { data: boardData(), scope: "brokerage", scopeLabel: "Coastline Collective team", handled: { count: 7, when: "in the last 24 hours" }, ...extra })))
  }

  // ═══ WC1 — one manager section ══════════════════════════════════════════════════════════════════════════════════════════
  section("WC1 · task: the four manager sections are ONE section under ONE heading")
  {
    const html = board([], true)
    const h2s = (s: string) => [...s.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => visible(m[1]))
    // PIN MOVED (wave 159 round QZ pass 9b, lane WF — test:wave159-wf WF1): the one manager heading is "Your AI managers", the
    // summary of ONE closed disclosure (the review: six manager headings restating the same two overdue items). The rule is the
    // same — exactly one h2 among the manager headings, and the roster, the plan and the standup are parts of that one section.
    const MANAGER_H2 = /^(Your AI managers|Managers and approvals|Managers on duty|AI Executive Standup\b.*|Manager standup)$/
    check("WC1 POSITIVE CONTROL the heading finder counts four manager headings in a specimen of the base board",
      h2s("<h2>Managers and approvals</h2><h2>AI Executive Standup — your week</h2><h2>Managers on duty</h2>").filter((t) => MANAGER_H2.test(t)).length === 3)
    const sec = elementWith(html, /<section\b[^>]*aria-labelledby="managers-heading"/)
    const inner = sec ? sec : ""
    check("WC1 POSITIVE the board renders (the fixture is live)", /Your AI managers/.test(visible(html)) && !/^THREW/.test(html), visible(html).slice(0, 200) || absent("CommandCenterClient"))
    check("WC1 NEGATIVE (red at base) — exactly ONE h2 among the manager headings (\"Managers and approvals\"); the on-duty roster, the week's plan and each manager's standup are parts of that one section",
      h2s(html).filter((t) => MANAGER_H2.test(t)).length === 1 && /id="managers-heading"[^>]*>Your AI managers</.test(inner)
        && /data-on-duty="campaign_orchestrator"/.test(inner) && /<h3\b[^>]*>Managers on duty<\/h3>/.test(inner) && /<h3\b[^>]*>AI Executive Standup/.test(inner) && /data-standup=""/.test(inner),
      { h2: h2s(html).filter((t) => MANAGER_H2.test(t)), section: inner.length })
    check("WC1 POSITIVE nothing was dropped: the standup is still the collapsed disclosure (\"Manager standup\"), the roster still counts, the plan still ranks its move",
      /<summary[^>]*>\s*Manager standup/.test(inner) && /Campaign Orchestrator 2 pending/.test(visible(inner)) && /Clear Campaign Orchestrator's 2 overdue approvals/.test(visible(inner)))
  }

  // ═══ WC2 — the subtitle is the rail's count ═════════════════════════════════════════════════════════════════════════════
  section("WC2 · correctness: the board's subtitle states the rail's own count of what waits on you, and where it is decided")
  {
    const sub = (html: string) => visible(elementWith(html, /data-managers-subtitle=""/) || (/<h2[^>]*>Managers and approvals<\/h2>\s*<p[^>]*>([\s\S]*?)<\/p>/.exec(html)?.[1] ?? ""))
    const WRONG = /waiting on someone else/
    check("WC2 POSITIVE CONTROL the finder reads the base subtitle in a specimen (\"… the approvals waiting on someone else\")",
      WRONG.test(sub('<h2 class="x">Managers and approvals</h2><p class="y">Coastline Collective team — the AI managers\' live work and the approvals waiting on someone else</p>')))
    // The team lead: the Command Center door refuses the seat (review rail), the Approvals page admits it for one newsletter.
    const r = railFor ? railFor({ actions: [NL], userType: "team_lead", isPlatform: false, approvalsPage: ["a2"] }) : null
    const lead = r ? board(r.actions, r.authority.mode === "decide", { decide: { canDecide: r.authority.mode === "decide" && r.authority.canDecide, approvalsPage: r.authority.approvalsPage?.yours ?? 0 } }) : ""
    const railLead = railHtml("team_lead", [NL], { approvalsPage: ["a2"] })
    const figure = (html: string) => Number(/Decisions for you\s+(\d+)/.exec(visible(html))?.[1] ?? NaN)
    check("WC2 NEGATIVE (red at base) — team lead: \"1 approval waits on you, decided on the Approvals page\", the SAME 1 the rail's figure shows; never \"waiting on someone else\"",
      /\b1 approval waits on you, decided on the Approvals page\b/.test(sub(lead)) && figure(railLead) === 1 && !WRONG.test(sub(lead)), { sub: sub(lead), rail: figure(railLead) })
    // The owner: the door admits the seat; two cards are this seat's, nothing on the Approvals page.
    const ro = railFor ? railFor({ actions: [AD, NL], userType: "broker_owner", isPlatform: false }) : null
    const owner = ro ? board(ro.actions, true, { decide: { canDecide: true, approvalsPage: 0 } }) : ""
    const railOwner = railHtml("broker_owner", [AD, NL])
    // PIN MOVED (wave 159 round QZ pass 9b, lane WF — test:wave159-wf WF2): the subtitle's "Go to Decisions for you" link is gone
    // (the review, owner: four routes to one rail; the hero's door is the route). The rule is the same — the subtitle states the
    // rail's own count and where it is decided — and it now also holds that the subtitle adds no second route to the rail.
    check("WC2 NEGATIVE (red at base) — owner: \"2 approvals wait on you, decided in Decisions for you\" — the rail's figure (2), and no second link to it",
      /\b2 approvals wait on you, decided in Decisions for you\b/.test(sub(owner)) && figure(railOwner) === 2 && !/href="#approval-queue"/.test(elementWith(owner, /data-managers-subtitle=""/)), { sub: sub(owner), rail: figure(railOwner) })
    const none = board([], false, { decide: { canDecide: false, approvalsPage: 0 } })
    check("WC2 POSITIVE nothing waiting on you says so, and names no approvals the board does not hold", /No approval waits on you/.test(sub(none)) && !/\b\d+ approvals? waits? on you\b/.test(sub(none)), sub(none))
  }

  // ═══ WC3 — "Handled automatically" once ════════════════════════════════════════════════════════════════════════════════
  section("WC3 · task: \"Handled automatically\" is said once — the glance tile; the breakdown is titled for what it holds")
  {
    const html = panel({})
    const count = (s: string) => (visible(s).match(/Handled automatically/g) ?? []).length
    check("WC3 POSITIVE CONTROL the counter sees the base pair (tile + accordion title) in a specimen",
      count("<li><p>Handled automatically</p><p>7</p></li><details><summary>Handled automatically — 7 actions in the last 24 hours</summary></details>") === 2)
    const det = elementWith(html, /<details\b[^>]*data-handled-breakdown=/)
    check("WC3 NEGATIVE (red at base) — the phrase appears ONCE (the tile, with its count), and the breakdown's title is \"What ran, and what was checked\"",
      count(html) === 1 && /Handled automatically 7 Actions in the last 24 hours/.test(visible(html)) && /<summary[^>]*>\s*What ran, and what was checked/.test(det), { count: count(html), summary: visible(/<summary[^>]*>([\s\S]*?)<\/summary>/.exec(det)?.[1] ?? "") })
    check("WC3 POSITIVE the breakdown keeps what it held: the bucket, each area's line and the \"Counted:\" sentence",
      /Messages drafted/.test(visible(det)) && /data-area-line=/.test(det) && /Counted: every action/.test(visible(det)))
  }

  // ═══ WC4 — one setup card ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("WC4 · task: the empty tenant's setup is ONE card — the checklist inside the setup hero, its count said once")
  {
    const readiness = fn(CS, "composeSetupReadiness") && fn(CS, "emptyCriticalSetupFacts") ? CS.composeSetupReadiness({ role: "brokerage_admin", facts: CS.emptyCriticalSetupFacts("brokerage") }) : null
    const lead = fn(EF, "setupLeadFor") && readiness ? EF.setupLeadFor(readiness) : null
    const Meter = fn(METER, "CriticalSetupMeter")
    const card = Meter && readiness ? h(Meter, { readiness, heading: "Finish your setup", foldSteps: true }) : null
    const html = lead && card ? panel({ view: view({ exceptions: [] }), setup: lead, setupCard: card }) : ""
    const art = elementWith(html, /<article\b[^>]*data-hero="setup"/)
    const counted = new RegExp(`\\b${lead?.done ?? "x"} of ${lead?.total ?? "x"}\\b`, "g")
    check("WC4 POSITIVE the fixture is the real readiness (composeSetupReadiness over an empty tenant) and the real checklist", !!lead && lead.total > 0 && /data-testid="critical-setup-meter"/.test(html), { lead, err: METER.__err ?? CS.__err })
    check("WC4 POSITIVE CONTROL the finder sees the base layout in a specimen: the checklist OUTSIDE the hero article",
      !/data-testid="critical-setup-meter"/.test(elementWith('<article data-hero="setup"><h2>Finish setup — 3 of 15 done</h2></article><div data-setup-card=""><div data-testid="critical-setup-meter"></div></div>', /<article\b[^>]*data-hero="setup"/)))
    check("WC4 NEGATIVE (red at base) — the checklist is INSIDE the setup hero, no second card follows it, and \"N of M\" is said once on the page (the checklist's own count line)",
      /data-testid="critical-setup-meter"/.test(art) && (html.match(/data-testid="critical-setup-meter"/g) ?? []).length === 1 && (visible(html).match(counted) ?? []).length === 1,
      { inHero: /critical-setup-meter/.test(art), mentions: visible(html).match(counted) })
    check("WC4 POSITIVE the hero still leads with the next step and its button, and still says what was checked",
      !!lead?.next && visible(art).includes(lead.next.title.charAt(0).toUpperCase() + lead.next.title.slice(1)) && visible(art).includes(lead.next.label) && /data-setup-checked=""/.test(art))
  }

  // ═══ WC5 — withheld areas, one sentence ════════════════════════════════════════════════════════════════════════════════
  section("WC5 · task: two or more areas not shown in a narrower view read as ONE sentence naming each")
  {
    const team = panel({ shape: "team", scopeLabel: "Coastline Collective team", view: view({ scope: "team", categories: categories(ORDER.length - 2, 2) }) })
    const one = panel({ shape: "team", scopeLabel: "Coastline Collective team", view: view({ scope: "team", categories: categories(ORDER.length - 1, 1) }) })
    const list = (html: string) => visible(elementWith(html, /<ul\b[^>]*aria-label="Areas not checked"/))
    const names = ORDER.slice(ORDER.length - 2).map(LABEL)
    check("WC5 POSITIVE CONTROL a single withheld area keeps its own sentence (\"… is not shown in this view\") — the finder reads the per-area wording",
      new RegExp(`${LABEL(ORDER[ORDER.length - 1])} is not shown in this view`).test(list(one)), list(one))
    check("WC5 NEGATIVE (red at base) — two withheld areas: ONE sentence (\"2 areas are not shown in this view\") naming both, and no per-area \"is not shown\" line",
      /^2 areas are not shown in this view/.test(list(team)) && !/is not shown in this view/.test(list(team)) && names.every((n) => list(team).includes(n)), list(team))
  }

  // ═══ WC6 — plain words for "SLA" and "breached" ════════════════════════════════════════════════════════════════════════
  section("WC6 · substance: \"overdue\", the rail's word — no \"SLA\" or \"breached\" in the exception, the roster card or the plan")
  {
    const JARGON = /\bSLA\b|\bbreached\b/
    check("WC6 POSITIVE CONTROL the finder recognises the base words in specimens", JARGON.test("2 approvals past the SLA") && JARGON.test("2 breached") && JARGON.test("2 proposals have breached SLA"))
    const items = fn(EXC, "humanInterventionItems")
    const breached = items ? (items([], [act({ id: "a1" }), act({ id: "a2", managerKey: "ads_manager", managerLabel: "Ads Manager" })], NOW) as any[]).find((x) => x.key === "human_intervention:sla_breached") : null
    check("WC6 NEGATIVE (red at base) — the exception reads \"2 overdue approvals\" and its reason ends \"they are already overdue\"; the key is unchanged (sla_breached — vocabulary, not copy)",
      !!breached && breached.title === "2 overdue approvals" && /already overdue\.$/.test(breached.why) && !JARGON.test(`${breached.title} ${breached.why}`), breached ? { title: breached.title, why: breached.why } : absent("humanInterventionItems"))
    const text = visible(board([], true))
    check("WC6 NEGATIVE (red at base) — the on-duty card says \"2 overdue\" and the weekly plan's reason \"2 proposals are overdue (of 2 pending)\"; no \"SLA\" or \"breached\" anywhere on the board",
      /Campaign Orchestrator 2 pending 2 overdue/.test(text) && /2 proposals are overdue \(of 2 pending\)/.test(text) && !JARGON.test(text), text.slice(0, 500))
  }

  // ═══ WC7 — Who may decide ══════════════════════════════════════════════════════════════════════════════════════════════
  section("WC7 · substance / correctness: \"Who may decide\" — the answer shown, the rule folded; plain reason; role-aware door")
  {
    const Inspector = fn(EF, "AuthorityInspectorPanel")
    const general = { ok: true, domain: "campaign", label: "Tenant, team and office campaigns", who: "A broker, the brokerage owner or an admin approves a campaign for the whole brokerage; a team lead approves their own team's.", protectedRule: "Paid spend obligates the brokerage.", actWords: null, machine: "The AI drafts; it never approves.", door: "Marketing approval (requireMarketingApprover) and standing automation policies", resourceLabel: "", ownerName: null,
      you: { may: false, why: "as a team lead, your team is yours (not the whole brokerage)", within: "your team's campaigns" }, decidedBy: "Dana Whitfield (owner)", reason: "Dana Whitfield (owner) — tied with the other person who may decide it on assignment, skill and recent load, so the fixed tie-break order chose them",
      askWho: "Dana Whitfield (owner)", people: [{ name: "Dana Whitfield", seatWords: "owner", why: "owns the brokerage", may: true, away: false, assigned: false }], lens: { kind: "brokerage", words: "" }, machineGrants: [] }
    const base = { domains: [{ key: "campaign", label: "Tenant, team and office campaigns" }], chosen: "campaign", general, protectedAct: null, refusal: null }
    const shut = Inspector ? render(h(Inspector, { view: { ...base, approvalsPageKinds: "1 newsletter" } })) : ""
    const opened = Inspector ? render(h(Inspector, { view: { ...base, open: true } })) : ""
    const answer = elementWith(shut, /data-inspector-answer=""/), rule = elementWith(shut, /<details\b[^>]*data-inspector-rule=""/)
    const CODE_NAME = /\b[a-z]+[A-Z][A-Za-z]+\b/
    check("WC7 POSITIVE CONTROL the finders recognise the base words in specimens (\"tie-break\", a code name)", /tie-break/.test(general.reason) && CODE_NAME.test(general.door))
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K4): a seat that decides only its part (this fixture: a team
    // lead, `within`) reads its second row as "Rest of the brokerage" — the pick and whom to ask — in place of "It would go to"
    // (the review, office broker: two labelled cases). The rule held here — the answer shown in three rows, the rule folded — is
    // unchanged; a whole-brokerage seat still reads "It would go to" (test:wave159-wh H6).
    check("WC7 NEGATIVE (red at base) — the answer is shown (You · who it would go to · Where it is decided); the rule, the reason and the people fold under ONE closed disclosure",
      /<dt[^>]*>You<\/dt>/.test(answer) && /<dt[^>]*>(?:It would go to|Rest of the brokerage)<\/dt>/.test(answer) && /<dt[^>]*>Where it is decided<\/dt>/.test(answer) && !!rule && !/<details\b[^>]*\bopen\b/.test(tagWith(rule, /data-inspector-rule/))
        && /<dt[^>]*>Who decides<\/dt>/.test(rule) && /<dt[^>]*>Why<\/dt>/.test(rule) && /Dana Whitfield/.test(visible(elementWith(rule, /<ul\b/))), { answer: visible(answer).slice(0, 300), rule: !!rule })
    check("WC7 POSITIVE chosen on arrival (?authority=) the rule opens", /<details\b[^>]*\bopen\b[^>]*data-inspector-rule|<details\b[^>]*data-inspector-rule=""[^>]*\bopen\b/.test(opened))
    const why = visible(/<dt[^>]*>Why<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(shut)?.[1] ?? "")
    const where = visible(/<dt[^>]*>Where it is decided<\/dt><dd[^>]*>([\s\S]*?)<\/dd>/.exec(shut)?.[1] ?? "")
    check("WC7 NEGATIVE (red at base) — the reason never says \"tie-break\": a tie is said as a fixed order that picks the same person every time, and it still names the person first",
      /^Dana Whitfield \(owner\) — tied with/.test(why) && /fixed order chose them, the same person every time\.$/.test(why) && !/tie-break/.test(visible(shut)), why)
    // PIN MOVED (wave 159 round QZ pass 9i, lane WK — test:wave159-wk K5; the review, team lead: "Where it is decided: Marketing
    // approval and standing automation policies" — mechanisms, not a place; its fix: "On the Approvals page"). The rule held here is
    // unchanged — no code name, and what waits on this viewer (1 newsletter) is said to be decided on the Approvals page — now said
    // as places first: the Approvals page for what waits on them, then where other marketing is decided.
    check("WC7 NEGATIVE (red at base) — \"Where it is decided\" carries no code name, and says that what waits on this viewer (1 newsletter) is decided on the Approvals page",
      /^On the Approvals page, for what waits on you now \(1 newsletter\)\./.test(where) && /Marketing Studio/.test(where) && !CODE_NAME.test(where), where)
    // The door's words are the rule's own (DECISION_DOMAINS[domain].door, read through inspection.door): only a code name is cut.
    const auth = code(P.AUTH)
    // The kernel's door string is unchanged (lane WK words it as places in the panel — exceptions-first-panel.tsx DOOR_PLACES).
    check("WC7 FACT the door text is the authority module's own (rule.door, word for word) — the panel only removes the parenthesised code name",
      /door: "Marketing approval \(requireMarketingApprover\) and standing automation policies"/.test(auth) && /door: rule\.door/.test(auth))
  }

  // ═══ WC8 — what the compliance check checked ═══════════════════════════════════════════════════════════════════════════
  section("WC8 · correctness: the compliance line says what the gate checked — never \"consent verified\" where no consent was read")
  {
    const loader = code(P.LOADER), dissent = code(P.DISSENT)
    const OLD = /consent verified/
    check("WC8 POSITIVE CONTROL the finder recognises the base label in a specimen", OLD.test("Compliance check: cleared, consent verified"))
    check("WC8 FACT the gate (compliancePreflight → evaluateCompliance) blocks on the recipient's flags it is given and always scans the copy for Fair Housing wording",
      /FAIR_HOUSING_PATTERNS/.test(dissent) && /recipientWithdrawn/.test(dissent) && /export function compliancePreflight\(/.test(dissent))
    check("WC8 NEGATIVE (red at base) — the loader says what the consent half read: broadcast copy \"none\" (all flags passed false), a client message \"recipient\" only when its row was read, else \"unread\"; the consent read's refusal is READ",
      /consent: "none"/.test(loader) && /consent: read \? "recipient" : "unread"/.test(loader) && /const \{ data: contactRows, error: consentReadError \}/.test(loader) && /if \(consentReadError\)/.test(loader))
    const card = (a: any, userType = "broker_owner") => visible(railHtml(userType, [a]))
    const ad = card({ ...AD, compliance: { status: "clear", manager: "compliance_officer", findings: [], consent: "none" } })
    const unread = railHtml("broker_owner", [{ ...CM, compliance: { status: "clear", manager: "compliance_officer", findings: [], consent: "unread" } }])
    const readOk = card({ ...CM, compliance: { status: "clear", manager: "compliance_officer", findings: [], consent: "recipient" } })
    check("WC8 NEGATIVE (red at base) — the paid ad: \"cleared — the Fair Housing wording check found nothing to change … no one's consent is checked here\", never \"consent verified\"",
      /Compliance check: cleared — the Fair Housing wording check found nothing to change\. It goes to an audience, not one person, so no one's consent is checked here\./.test(ad) && !OLD.test(ad), ad.slice(ad.indexOf("Compliance check"), ad.indexOf("Compliance check") + 220))
    check("WC8 NEGATIVE (red at base) — a client message whose recipient row was not read is a WARNING (\"could not be read — check it\"), never green and never verified",
      /the recipient's consent could not be read — check it before this goes out\./.test(visible(unread)) && /class="font-medium text-warning"[^>]*data-compliance-consent="unread"/.test(unread) && !OLD.test(visible(unread)))
    check("WC8 POSITIVE a client message whose row was read says what was read (withdrawn, and for an email the email opt-out)",
      /Compliance check: cleared — the Fair Housing wording check found nothing to change, and the recipient has not withdrawn or opted out of email\./.test(readOk), readOk.slice(readOk.indexOf("Compliance check"), readOk.indexOf("Compliance check") + 200))
    const blocked = card({ ...CM, compliance: { status: "blocked", manager: "compliance_officer", findings: ["Recipient withdrew consent."], consent: "recipient" } })
    check("WC8 POSITIVE blocked and advisory keep their words (\"Compliance check: blocked\") with the findings under them", /Compliance check: blocked/.test(blocked) && /Recipient withdrew consent\./.test(blocked))
  }

  // ═══ WC9 — the role label ══════════════════════════════════════════════════════════════════════════════════════════════
  section("WC9 · correctness: the role label names the fact the shape reads — one office — never \"office staff\"")
  {
    const shapeOf = fn(EF, "commandCenterRoleShape")
    const empty = shapeOf ? shapeOf({ isPlatform: false, planTier: "brokerage", multiLocation: false, listScopeKind: "tenant", leadsTeam: false }) : null
    check("WC9 FACT the empty single-office tenant's shape is \"brokerage\", reached from what the tenant is NOT (not multi-office, not solo or team plan, no team led) — no roster is read", empty === "brokerage" && !/roster|staffCount|agentCount/.test(code(P.EF).slice(code(P.EF).indexOf("export function commandCenterRoleShape"), code(P.EF).indexOf("export function commandCenterRoleShape") + 900)), empty)
    const text = visible(panel({ view: view({ exceptions: [] }) }))
    check("WC9 POSITIVE CONTROL the finder recognises the base label", /office staff/.test("Brokerage with office staff · Whole brokerage"))
    check("WC9 NEGATIVE (red at base) — the pill reads \"Single-office brokerage\", never \"office staff\"", /Single-office brokerage · Whole brokerage/.test(text) && !/office staff/.test(text), text.slice(0, 300))
  }

  // ═══ WC10 — a labelled Decisions control ═══════════════════════════════════════════════════════════════════════════════
  section("WC10 · a11y: the page's own labelled \"Decisions for you\" control, with the rail's count, at every width")
  {
    const Jump = fn(CC, "DecisionsJump")
    const owner = Jump && Provider ? render(h(Provider, { initial: [AD, NL], live: true }, h(Jump, { canDecide: true }))) : ""
    const lead = Jump && Provider ? render(h(Provider, { initial: [], live: false }, h(Jump, { canDecide: false, approvalsPage: 1 }))) : ""
    const tag = tagWith(owner, /data-decisions-jump=/)
    check("WC10 NEGATIVE (red at base) — a link to the rail (#approval-queue) labelled \"Decisions for you\" with the rail's count: 2 cards for the owner, 1 on the Approvals page for the team lead",
      /href="#approval-queue"/.test(tag) && /^Decisions for you 2\b/.test(visible(owner)) && /^Decisions for you 1\b/.test(visible(lead)) && /data-decisions-jump="2"/.test(owner) && /data-decisions-jump="1"/.test(lead), { owner: visible(owner), lead: visible(lead) || absent("DecisionsJump") })
    check("WC10 NEGATIVE (red at base) — no breakpoint hides it (no hidden / sm:hidden / md:inline …) and it is a 44 px target",
      !!tag && !/(^|\s)(hidden|sr-only)(\s|$)|\b(sm|md|lg|xl):(hidden|inline|flex|block)\b/.test(classOf(tag)) && hasClass(classOf(tag), "min-h-touch"), classOf(tag))
    // PIN MOVED (wave 159 round QZ pass 9b, lane WF — test:wave159-wf WF3): the masthead draws the control when the hero does NOT
    // already link to the rail (one route, one name); this fixture's hero opens the at-risk deals, so the control is drawn. The
    // rule is the same — the page's own labelled control sits beside the scope, with the rail's count, at every width.
    const withJump = Jump && Provider ? render(h(Provider, { initial: [AD], live: true }, h(Panel ?? "div", { view: view({ exceptions: [exception({ key: "transaction_at_risk:1", category: "transaction_at_risk", door: { label: "Open the at-risk deals", href: "/dashboard/transactions" } })] }), shape: "brokerage", scopeLabel: "Whole brokerage", now: NOW, decisionsJump: h(Jump, { canDecide: true }) }))) : ""
    const page = code(P.PAGE)
    check("WC10 NEGATIVE (red at base) — the masthead draws it beside the scope, and page.tsx hands it the rail's own authority (never for platform staff)",
      /data-masthead-scope=""[\s\S]*?data-decisions-jump="1"/.test(withJump) && /decisionsJump=\{isSuperadmin \? null : <DecisionsJump canDecide=\{rail\.authority\.mode === "decide" && rail\.authority\.canDecide\} approvalsPage=\{rail\.authority\.approvalsPage\?\.yours \?\? 0\} \/>\}/.test(page))
  }

  // ═══ WC11 — Send says why it is off ════════════════════════════════════════════════════════════════════════════════════
  section("WC11 · a11y: \"Send\" is off until there is text, and says so")
  {
    const Bar = fn(BAR, "CommandBar")
    const html = Bar ? render(h(Bar, {})) : ""
    const input = tagWith(html, /aria-label="Command your AI team"/)
    const hint = elementWith(html, /id="command-bar-hint"/)
    check("WC11 POSITIVE the bar renders with Send off while the input is empty (the behavior is kept)", /<button[^>]*disabled=""[^>]*>Send<\/button>/.test(html), html.slice(0, 300) || absent("CommandBar"))
    check("WC11 NEGATIVE (red at base) — a hint the input points to (aria-describedby) says Send turns on once there is text",
      /aria-describedby="command-bar-hint"/.test(input) && /Send turns on once there is text/.test(visible(hint)), { input, hint: visible(hint) })
  }

  // ═══ WC12 — one button to the Approvals page ═══════════════════════════════════════════════════════════════════════════
  section("WC12 · task: the team lead's rail has one plain link to the Approvals page; the hero keeps the one button")
  {
    const rail = railHtml("team_lead", [NL], { approvalsPage: ["a2"] })
    const block = elementWith(rail, /data-approvals-page-yours=/)
    const BUTTON = /rounded-full bg-primary/
    check("WC12 POSITIVE CONTROL the finder recognises the base block's button styling in a specimen", BUTTON.test('<a href="/approvals" class="mt-3 inline-flex min-h-touch items-center gap-2 rounded-full bg-primary px-5">'))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K7 / K22 / K23; the review, team lead: the item was "a flat
    // grey text block"; fix: "render the same decision card in read-only form, with 'Open the Approvals page' in place of
    // Approve/Reject"). The block now holds that card, whose own title is a heading; the rule held is the block's: no heading of its
    // own, no button, ONE link to the Approvals page, and "Decide on the Approvals page" (the hero's button) not in the rail.
    const own = block.replace(/<article\b[\s\S]*?<\/article>/g, "")
    check("WC12 NEGATIVE (red at base) — the block draws no heading of its own and no button, and holds ONE link \"Open the Approvals page\" (href=\"/approvals\"); \"Decide on the Approvals page\" is not in the rail",
      !!block && !/<h3\b/.test(own) && !BUTTON.test(block) && (block.match(/<a\b/g) ?? []).length === 1 && /<a href="\/approvals"[^>]*>Open the Approvals page/.test(block) && !/Decide on the Approvals page/.test(visible(rail)), visible(block).slice(0, 400))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K22: "delete … the subtitle sentence"). The rail still counts
    // it as theirs ("Decisions for you 1") and names the Approvals page once — now in the card's link, not in a subtitle.
    check("WC12 POSITIVE the rail still counts it as theirs and names the Approvals page once (\"Decisions for you 1\"; the card's one link)",
      /Decisions for you 1/.test(visible(rail)) && (visible(rail).match(/Approvals page/g) ?? []).length === 1 && !/yours to decide on the Approvals page/.test(visible(rail)), visible(rail).slice(0, 300))
  }

  // ═══ WC13 — the empty cards are one line ═══════════════════════════════════════════════════════════════════════════════
  section("WC13 · substance: the empty trust meter and the empty policy card are one line; the policy subtitle is plain")
  {
    const Trust = fn(TRUST, "TrustMeter"), Policy = fn(POLICY, "PolicyDecisionsPanel")
    const trust = Trust ? render(h(Trust, { outcomes: {}, feedback: {} })) : ""
    check("WC13 NEGATIVE (red at base) — the empty trust meter is one bordered line (data-trust-empty), its words kept, no bottom margin of its own",
      /data-trust-empty=""/.test(trust) && /No approvals or rejections counted yet/.test(visible(trust)) && !/\bmb-4\b/.test(trust), trust.slice(0, 300) || absent("TrustMeter"))
    const scoped = Policy ? render(h(Policy, { groups: [], whole: false })) : ""
    const whole = Policy ? render(h(Policy, { groups: [], whole: true })) : ""
    const rows = Policy ? render(h(Policy, { groups: [{ transactionId: null, label: "Not tied to a deal", rows: [{ id: "p1", createdAt: "2026-03-03T12:00:00Z", transactionId: null, documentId: null, targetType: "newsletter", targetId: "n1", documentType: null, documentCreatedAt: null, decision: "amber", reasons: ["A claim needs a source."], recommendedAction: null, requiredApproverRole: "broker" }] }], whole: true })) : ""
    const LEDGER = /amber or red|policy ledger/
    check("WC13 POSITIVE CONTROL the finder recognises the base words", LEDGER.test("Every amber or red verdict on the policy ledger"))
    check("WC13 NEGATIVE (red at base) — the empty policy card is one line (data-policy-card=\"empty\"); a scoped seat is still told what is not checked here; no \"amber or red\" / \"policy ledger\" in any state",
      /data-policy-card="empty"/.test(scoped) && /not checked here/.test(visible(scoped)) && !/came back clean/.test(visible(scoped)) && /data-policy-empty="whole"/.test(whole) && ![scoped, whole, rows].some((x) => LEDGER.test(visible(x))) && /Needs a look/.test(visible(rows)),
      [visible(scoped), visible(rows).slice(0, 200)])
  }

  // ═══ WC14 — the quarterly review in plain words ════════════════════════════════════════════════════════════════════════
  section("WC14 · substance: the quarterly review in plain words")
  {
    const Card = fn(QRC, "QuarterlyReviewCard")
    const review = { headline: "Apr 14 – Jul 13 review", outcomes: ["3 closings"], trust: [], teamwork: [], gaps: ["Social publishing isn't connected — the cadence engine is idle."], nextMoves: ["Turn on one unused rail this month — the first one on the list is the highest-leverage."] }
    const text = Card ? visible(render(h(Card, { review, pulse: [] }))) : ""
    const JARGON = /cadence engine|\brails?\b|adoption pulse|Sitting unused/
    check("WC14 POSITIVE CONTROL the finder recognises the base words", JARGON.test("Sitting unused Social publishing isn't connected — the cadence engine is idle."))
    check("WC14 NEGATIVE (red at base) — no \"cadence engine\", \"rail\", \"adoption pulse\" or \"Sitting unused\"; the same facts in plain words",
      !!text && !JARGON.test(text) && /Not in use yet/.test(text) && /no social account is connected, so nothing posts on a schedule/.test(text) && /Turn on one unused feature this month/.test(text), text.slice(0, 400) || absent("QuarterlyReviewCard"))
    check("WC14 FACT the social line is the loader's social_media_accounts read (an active account or not) — what the plain words say",
      /svc\.from\("social_media_accounts"\)\.select\("id"\)\.eq\("brokerage_id", brokerageId\)\.eq\("is_active", true\)/.test(code("lib/intelligence/quarterly-review-loader.ts")) && /if \(!social\) unusedRails\.push\("Social publishing isn't connected — the cadence engine is idle\."\)/.test(code("lib/intelligence/quarterly-review-loader.ts")))
  }

  // ═══ WC15 — scope said once; the pill lines up ═════════════════════════════════════════════════════════════════════════
  section("WC15 · task / identity: the office's scope said once; the pill lines up with the headline when it wraps")
  {
    const page = code(P.PAGE)
    check("WC15 POSITIVE CONTROL the finder recognises the base box in a specimen", /aria-label="Offices in this view"/.test('<section aria-label="Offices in this view" className="mx-4 mt-4">'))
    check("WC15 NEGATIVE (red at base) — the \"Offices in this view\" box is gone from the foot of the page; its basis, refusal and door are the masthead's scopeNote",
      !/aria-label="Offices in this view"/.test(page) && /scopeNote=\{scopeNote\}/.test(page) && /href="\/dashboard\/settings\/offices"/.test(page) && /plainScopeBasis\(\[scopeRefusal\], scopeNames\)/.test(page))
    const note = h("span", { "data-offices-in-view": "" }, "Yours because you are its managing broker. ", h("a", { href: "/dashboard/settings/offices" }, "Offices and access"))
    const office = panel({ shape: "office_broker", scopeLabel: "Harbor Office", scopeNote: note })
    const cap = elementWith(office, /data-scope-caption=/)
    check("WC15 NEGATIVE (red at base) — the masthead says WHY under the pill (the basis and the door) in place of the lens; the label itself is said once, by the pill",
      /data-scope-caption="basis"/.test(cap) && /Yours because you are its managing broker\./.test(visible(cap)) && /Offices and access/.test(visible(cap)) && (visible(office).match(/Harbor Office/g) ?? []).length === 1, visible(cap))
    const fixed = board([], true, { scopeLabel: "Harbor Office", canSwitch: false })
    const filter = board([], true, { scopeLabel: "Harbor Office", canSwitch: true, scopeOptions: [{ value: "all", label: "Harbor Office" }, { value: "location:x", label: "North" }] })
    // PIN MOVED (wave 159 round QZ pass 9f, lane WH — test:wave159-wh H3): the filter left the board for the masthead's scope block
    // (the review, owner: "Viewing" floated alone between "More tools" and "Your AI managers"). The rule is the same — the board
    // never restates a fixed scope, and a seat with a filter KEEPS it: page.tsx hands the same ScopeSwitcher (only when canSwitch)
    // to the panel's `scopeFilter`, which draws it inside data-masthead-scope.
    const withFilter = panel({ shape: "office_broker", scopeLabel: "Harbor Office", scopeFilter: h("select", { "aria-label": "Command Center scope" }, h("option", { value: "all" }, "Harbor Office"), h("option", { value: "location:x" }, "North")) })
    check("WC15 NEGATIVE (red at base) — the board does not restate a fixed scope (no static chip); a seat with a filter keeps the filter (in the masthead, beside the scope it narrows)",
      !/Harbor Office/.test(visible(fixed)) && !/Harbor Office/.test(visible(filter)) && /aria-label="Command Center scope"/.test(elementWith(withFilter, /data-masthead-scope=""/))
        && /scopeFilter=\{scopeLabel && canSwitch \? <ScopeSwitcher label=\{scopeLabel\} canSwitch=\{canSwitch\} options=\{scopeOptions\} current=\{currentView\} \/> : null\}/.test(code(P.PAGE)),
      [visible(fixed).slice(0, 200), visible(elementWith(withFilter, /data-masthead-scope=""/)).slice(0, 200)])
    const scopeTag = tagWith(panel({}), /data-masthead-scope=""/) || tagWith(panel({}), /class="flex min-w-0 flex-col items-start gap-1/)
    const PUSHED = (c: string) => /(^|\s)(?:[a-z0-9]+:)?ml-auto(\s|$)/.test(c) || /(^|\s)sm:items-end(\s|$)/.test(c)
    check("WC15 POSITIVE CONTROL the alignment finder flags the base block (sm:ml-auto sm:items-end)", PUSHED("flex min-w-0 flex-col items-start gap-1 sm:ml-auto sm:items-end"))
    check("WC15 NEGATIVE (red at base) — the scope block is never pushed right on a line of its own (no ml-auto at any width): the header's justify-between places it beside the headline, or under it in line",
      !!scopeTag && !PUSHED(classOf(scopeTag)) && /justify-between/.test(classOf(tagWith(panel({}), /<header\b/))), classOf(scopeTag))
  }

  // ═══ WC16 — the chain ══════════════════════════════════════════════════════════════════════════════════════════════════
  section("WC16 · the guard chain runs this guard exactly once")
  {
    const pkg = (() => { try { return JSON.parse(raw("package.json")) } catch { return {} } })()
    const chain = String(pkg?.scripts?.guard ?? "")
    check("WC16 NEGATIVE (red at base) — test:wave159-wc runs this file, and the chain runs it exactly once",
      pkg?.scripts?.["test:wave159-wc"] === "tsx scripts/wave159-wc-guard.ts" && (chain.match(/npm run test:wave159-wc(?![\w-])/g) ?? []).length === 1, { script: pkg?.scripts?.["test:wave159-wc"] ?? null })
  }

  console.log(`\n${failed === 0 ? "WAVE159_WC_PASS" : "WAVE159_WC_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  if (fails.length) console.log(`failed: ${fails.join(" | ")}`)
  console.log("BLIND SPOTS: no browser — layout is judged on the class tokens it rests on (the pill's wrap, the rail float); page.tsx wiring is read from stripped source; the shell header's own Decisions icon and the shell's office banner are not this guard's (CROSS-LANE, report 159WC).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
