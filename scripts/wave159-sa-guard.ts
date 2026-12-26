#!/usr/bin/env tsx
/**
 * scripts/wave159-sa-guard.ts — wave 159 round QZ (screen pass 5), fix lane SA: the command centers (owner, office broker, team
 * lead), the agent home, coaching, the Academy and Intelligence, judged on the defects the independent review saw.
 *
 *   A  a server action that never reaches the server takes ONE card down, never the page (every transition in the Command
 *      Center's client files catches; the benchmarks card degrades with a retry)
 *   B  the team lead's hero and the "Everything that needs a person" rows read the SAME authority answer (the rail's verdict)
 *   C  the office broker's wording: the approval category is not "Opportunities"; "in your office", not "on your office"
 *   D  the agent home: the zero-hours line claims drafts only when there are some; an empty book is not "your contacts and
 *      deals"; no "against this month's expenses" bar over $0 of expenses; the fixture's appraisal deal agrees with itself
 *   E  coaching: the headline's count equals "Fix first" + "Also to fix"; a course focus links to the Academy; the static
 *      playbook differs by stage
 *   F  the Academy: points say their unit; no "Unranked" chip; the month row reads month points only
 *   G  Intelligence: no "Unranked" chip; no raw prediction key; one board per view; grid children may shrink
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-sa-guard.ts
 * Red at base:  W159SA_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-sa-guard.ts
 * The harness (module seams, stubs) is scripts/wave159-qu0-guard.ts's, so a client component renders through react-dom/server
 * with every server action stubbed (nothing is called).
 */
import { registerHooks } from "node:module"
import { readFileSync, readdirSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159SA_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only. */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: the modules load from ROOT; Next-only specifiers and server actions are stubbed (nothing is called) ─────────────
const G = globalThis as any
G.__SA = { React: null as any, svc: null as null | (() => unknown) }
const S = "globalThis.__SA"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/admin/command-center'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
  "@/lib/supabase/service": `import * as real from ${JSON.stringify(realUrl("lib/supabase/service.ts"))}; export function createServiceClient() { const f = ${S}.svc; return f ? f() : real.createServiceClient() }`,
  "@/lib/supabase/server": `import * as real from ${JSON.stringify(realUrl("lib/supabase/server.ts"))}; export async function createClient() { const f = ${S}.svc; return f ? f() : real.createClient() }; export { createClient as createServerClient }`,
  "@radix-ui/react-avatar": `const R = () => ${S}.React; export function Root(p) { const { asChild, ...rest } = p; return R().createElement('span', rest) }; export function Image(p) { return R().createElement('img', p) }; export function Fallback(p) { const { delayMs, asChild, ...rest } = p; return R().createElement('span', rest) }; export const Avatar = Root, AvatarImage = Image, AvatarFallback = Fallback`,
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
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/\s+/g, " ").trim()

/** PURE — every `start…(async …) => { … }` transition body in a source whose comments and strings are blanked, and whether the
 *  body catches. An uncaught rejection inside a transition (a fetch that never reached the server: "TypeError: Failed to fetch at
 *  fetchServerAction") becomes the transition's rejected state, is thrown during render, and takes the page to its error screen. */
function transitions(src: string): Array<{ at: number; caught: boolean }> {
  const out: Array<{ at: number; caught: boolean }> = []
  const re = /\bstart[A-Za-z]*\(\s*async\b[^{]*?=>\s*\{/g
  let m: RegExpExecArray | null
  while ((m = re.exec(src))) {
    let depth = 1, i = m.index + m[0].length
    for (; i < src.length && depth > 0; i++) { if (src[i] === "{") depth++; else if (src[i] === "}") depth-- }
    const body = src.slice(m.index + m[0].length, i - 1)
    out.push({ at: m.index, caught: /\btry\s*\{[\s\S]*\}\s*catch\b/.test(body) })
  }
  return out
}
const lineOf = (src: string, at: number) => src.slice(0, at).split("\n").length

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__SA.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-sa-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  // ═══ A. ONE FAILED CALL TAKES ONE CARD DOWN ══════════════════════════════════════════════════════════════════════════════
  section("A · a server action that never reaches the server degrades one card, never the whole Command Center")
  {
    const bare = "const go = () => { startTransition(async () => { const r = await save(x); setNote(r.ok ? 'Saved' : r.error) }) }"
    const held = "const go = () => { startTransition(async () => { try { const r = await save(x) } catch { setNote('x') } }) }"
    check("A1 POSITIVE CONTROL the finder flags an uncaught transition and passes a caught one",
      transitions(bare).length === 1 && !transitions(bare)[0].caught && transitions(held).length === 1 && transitions(held)[0].caught)
    const DIR = "app/dashboard/admin/command-center"
    const files = existsSync(join(ROOT, DIR)) ? readdirSync(join(ROOT, DIR)).filter((f) => /\.tsx$/.test(f)).map((f) => `${DIR}/${f}`) : []
    const client = files.filter((f) => /^\s*["']use client["']/.test(stripComments(raw(f))))
    const uncaught: string[] = []
    let counted = 0
    for (const f of client) {
      const src = tokens(f)
      for (const t of transitions(src)) { counted++; if (!t.caught) uncaught.push(`${f}:${lineOf(src, t.at)}`) }
    }
    console.log(`    (scanned ${client.length} client files of ${files.length} in ${DIR}; ${counted} transitions; blind spot: a call outside a transition, or a transition whose catch rethrows)`)
    check("A2 POSITIVE the scan sees the Command Center's transitions (a blind scan would report zero)", counted >= 10, counted)
    check("A3 NEGATIVE (red at base) — every transition in the Command Center's client files catches a call that never reached the server",
      uncaught.length === 0, uncaught.slice(0, 12))
    const nb = code(`${DIR}/network-benchmarks-card.tsx`)
    check("A4 NEGATIVE (red at base) — the benchmarks card (it loads on mount) degrades to its own retry, saying the rest of the page is unaffected",
      /data-card-unreachable="network-benchmarks"/.test(nb) && /Try again/.test(nb) && /The rest of this page is unaffected/.test(nb))
    const EC = await load("lib/errors/error-classifier.ts")
    check("A5 the one sentence for a call that never reached the server says nothing changed and to try again",
      typeof EC.SERVER_UNREACHABLE_LINE === "string" && /nothing was changed/.test(EC.SERVER_UNREACHABLE_LINE) && /Try again/.test(EC.SERVER_UNREACHABLE_LINE), EC.SERVER_UNREACHABLE_LINE ?? absent("SERVER_UNREACHABLE_LINE"))
  }

  // ═══ B. THE HERO AND THE ROWS READ ONE AUTHORITY ANSWER ═════════════════════════════════════════════════════════════════
  section("B · team lead: the hero and every row read the rail's verdict — never \"Not yours to decide\" over \"Decide now\"")
  const EXC = await load("lib/kernel/exceptions-first.ts")
  const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
  const MR = await load("lib/kernel/manager-registry.ts")
  if (fn(EXC, "humanInterventionItems") && fn(EF, "ExceptionsFirstPanel") && MR.MANAGERS) {
    const NOW = new Date("2026-03-04T12:00:00Z")
    const action = (id: string) => ({ id, brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: MR.MANAGERS.campaign_orchestrator.label, proposedAt: "2026-03-02T12:00:00Z", ageHours: 48, slaLevel: "breached", rationale: "Open house Sunday.", actionInput: { platform: "instagram", caption: "Open house Sunday (fake)" }, compliance: { status: "clear", findings: [] }, managedAgentSessionId: null })
    const items = EXC.humanInterventionItems([], [action("a1"), action("a2")], NOW) as any[]
    const sla = items.find((x) => x.key === "human_intervention:sla_breached")
    const view = { headline: "", scope: "team", activity: { status: "counted", total: 3, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }, exceptions: sla ? [{ ...sla, rank: 1 }] : [], categories: [], handledAutomatically: { total: 3, buckets: [], unbucketed: 0 } }
    const panel = (verdict: any, notYours: string[]) => render(h(EF.ExceptionsFirstPanel, { view, shape: "team", scopeLabel: "Team — Harbor", now: NOW, verdict, notYours }))
    const theirs = visible(panel({ mayDecide: false, mine: 0, of: 2, decidedBy: "the office broker" }, sla ? [sla.key] : []))
    const mine = visible(panel({ mayDecide: true, mine: 2, of: 2, decidedBy: null }, []))
    check("B1 POSITIVE the item renders in the hero and the table (the fixture is live)", !!sla && /Everything that needs a person/.test(theirs) && !/^THREW/.test(theirs), theirs.slice(0, 300))
    check("B2 NEGATIVE (red at base) — an item the rail hands to someone else: the hero is \"Waiting on someone else\", not \"Next best action\", and its urgency is not an order",
      /Waiting on someone else/.test(theirs) && !/Next best action/.test(theirs) && !/Act today|Needs you now/.test(theirs), theirs.slice(0, 600))
    check("B3 NEGATIVE (red at base) — its row says \"Follow only\" and opens \"See who decides\"; no \"Approve or decline\", no \"Decide now\"",
      /Follow only — someone else decides/.test(theirs) && /See who decides/.test(theirs) && !/Approve or decline/.test(theirs) && !/Decide now/.test(theirs),
      (theirs.match(/.{0,80}(Approve or decline|Decide now).{0,40}/) ?? [theirs.slice(-300)])[0])
    // PIN MOVED (wave 159 round QZ pass 8, lane VE — test:wave159-ve VE3): a list of ONE item that is the viewer's own no longer draws
    // the "Everything that needs a person" table (its one row only repeated the hero), so the ask is read where it now stands — the
    // hero's "Your part: approve or decline". The rule is unchanged: the viewer's own item still asks them to decide, and opens the door.
    check("B4 POSITIVE an item this viewer may decide still reads \"Next best action\", \"Approve or decline\" and \"Decide now\"",
      /Next best action/.test(mine) && /Approve or decline|Your part: approve or decline/.test(mine) && /Decide now/.test(mine) && !/Follow only/.test(mine) && !/Waiting on someone else/.test(mine), mine.slice(0, 400))
  } else check("B the panel and the exception items load", false, EF.__err ?? EXC.__err ?? absent("ExceptionsFirstPanel"))

  // ═══ C. THE OFFICE BROKER'S WORDS ══════════════════════════════════════════════════════════════════════════════════════
  section("C · office broker: an approval is a decision, not an \"opportunity\"; \"in your office\"")
  {
    const label = String(EXC?.EXCEPTION_CATEGORIES?.human_intervention?.label ?? "")
    check("C1 NEGATIVE (red at base) — the approval category is named for what it holds (\"Decisions needing a person\"), not \"Opportunities needing a human\"",
      /Decision/.test(label) && !/Opportunit/.test(label), label)
    const QR = await load("app/dashboard/admin/command-center/quarterly-review-card.tsx")
    if (fn(QR, "YourAgentsCard")) {
      const card = (unit: string, pulse: any[] = []) => visible(render(h(QR.YourAgentsCard, { pulse, refused: false, unit, coachHref: null, teamHref: null })))
      const office = card("office"), team = card("team")
      check("C2 NEGATIVE (red at base) — the office reads \"Who in your office\" and \"No one in your office\"; never \"on your office\"",
        /Who in your office/.test(office) && /No one in your office/.test(office) && !/on your office/.test(office), office)
      check("C3 POSITIVE the team still reads \"Who on your team\"", /Who on your team/.test(team) && /No one on your team/.test(team), team)
    } else check("C2 YourAgentsCard loads", false, QR.__err)
  }

  // ═══ D. THE AGENT HOME SAYS ONLY WHAT IS TRUE ══════════════════════════════════════════════════════════════════════════
  section("D · agent home: drafts named only when they exist; an empty book; no ratio over $0 of expenses; the appraisal deal")
  {
    const TV = await load("lib/intelligence/time-to-value-radar.ts")
    if (fn(TV, "composeTimeToValueLine")) {
      const zero = { hoursSaved: 0, minutesSaved: 0, counts: {} } as any
      const none = TV.composeTimeToValueLine(zero, { draftsWaiting: 0 }), three = TV.composeTimeToValueLine(zero, { draftsWaiting: 3 }), unread = TV.composeTimeToValueLine(zero, { draftsWaiting: null })
      const kept = [none, three, unread].every((l: string) => l.includes("hasn't saved you measurable time"))
      check("D1 NEGATIVE (red at base) — with nothing drafted the line says so and does not send the agent to approve drafts \"from the queue\"",
        /nothing is drafted for you yet/.test(none) && !/drafted messages from the queue|a few of its drafted/.test(none), none)
      check("D2 NEGATIVE (red at base) — with 3 waiting it names them; unread it claims neither a count nor \"nothing\" (a failed read is not zero)",
        /3 drafted messages waiting/.test(three) && !/nothing is drafted/.test(unread) && !/\d+ drafted messages? waiting/.test(unread), [three, unread])
      check("D3 POSITIVE every zero-hours line keeps \"hasn't saved you measurable time\" (scripts/doc-kernel-simulator.ts reads it)", kept)
      check("D4 the waiting-drafts count reads its error (null on refusal, never 0)", typeof TV.countDraftsWaiting === "function" && /if \(error\)[\s\S]{0,120}return null/.test(code("lib/intelligence/time-to-value-radar.ts")), absent("countDraftsWaiting"))
    } else check("D1 composeTimeToValueLine loads", false, TV.__err)
    const CS = await load("app/dashboard/agent/components/agent-command-strip.tsx")
    if (fn(CS, "AgentCommandStrip")) {
      const strip = (bookSize: any) => visible(render(h(CS.AgentCommandStrip, { briefing: {}, onRefreshBriefing: () => {}, refreshing: false, bookSize })))
      const empty = strip({ contacts: 0, activeDeals: 0 }), full = strip({ contacts: 12, activeDeals: 2 }), unknown = strip(undefined)
      check("D5 NEGATIVE (red at base) — with no contacts and no deals the strip does not say the briefing \"has your contacts and deals\"",
        !/has your contacts and deals/.test(empty) && /add your first contact/.test(empty), empty)
      // PIN MOVED (wave 159 round QZ pass 8, lane VF — the review: the blue banner's "Today's briefing has your contacts and deals in
      // one place" said nothing). The strip is a quiet text link now; with a book (or before it is known) it keeps the LINK to the
      // full briefing and never the empty-book line. D5's rule (no "has your contacts and deals" for an empty book) is unchanged.
      check("D6 POSITIVE with a book (or before it is known) the strip keeps its link to the full briefing, and never says the empty book's line",
        /View full briefing/.test(full) && /View full briefing/.test(unknown) && !/add your first contact/.test(full) && !/add your first contact/.test(unknown), [full, unknown])
    } else check("D5 AgentCommandStrip loads", false, CS.__err)
    const FI = await load("app/dashboard/agent/components/agent-financial-intelligence.tsx")
    if (fn(FI, "AgentFinancialIntelligence")) {
      const money = (monthlyExpenses: any[]) => visible(render(h(FI.AgentFinancialIntelligence, { pendingGCI: 12000, ytdGCI: 30000, pendingDeals: [], awaitingPayout: [], monthlyExpenses, loading: false })))
      const noExp = money([]), withExp = money([{ amount: 1200, category: "marketing", description: "Mailers" }])
      check("D7 NEGATIVE (red at base) — no \"Pending commission against this month's expenses\" bar when this month has no expenses (it read 100% over $0)",
        !/against this month's expenses/.test(noExp) && !/^THREW/.test(noExp), noExp.slice(0, 300))
      check("D8 POSITIVE with an expense recorded the bar is back", /against this month's expenses/.test(withExp), withExp.slice(0, 300))
    } else check("D7 AgentFinancialIntelligence loads", false, FI.__err)
    // FIXTURE (rules-5 item 4): the preview's appraisal deal said a financing deadline nine days out beside a closing four days out,
    // and its task "Confirm appraisal appointment" beside "Appraisal is not ordered". A live finding is derived from the deal.
    const fx = code("scripts/preview/fixtures.ts")
    check("D9 FIXTURE (red at base) — the preview's appraisal deal agrees with itself: no canned \"financing deadline is in 9 days\", no \"Confirm appraisal appointment\" for an unordered appraisal",
      // PIN MOVED (wave 159 round QZ pass 8, lane VF): the task now carries the live rule's verb — the lender orders the appraisal —
      // "Ask the lender to order the appraisal for 157 Tidewater Drive". Same rule: a task that orders the unordered appraisal.
      fx.length > 0 && !/financing deadline is in 9 days/.test(fx) && !/Confirm appraisal appointment/.test(fx) && /Ask the lender to order the appraisal for 157 Tidewater Drive/.test(fx))
  }

  // ═══ E. COACHING ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · coaching: the count adds up, a course focus links to the Academy, the static playbook differs by stage")
  {
    const AC = await load("lib/kernel/agent-coaching.ts")
    if (fn(AC, "briefToWeeklyReport") && fn(AC, "composeCoachingBrief")) {
      const stats = { agentId: "c0000000-0000-4000-8000-000000000002", name: "Jordan Reyes", ytdGci: 22572, closings: 2, activeDeals: 1, avgHealthScore: null, tours: 0, offers: 0, appointments: 0, noShows: 0, staleContacts: 0, lessonsAssigned: 0, lessonsCompleted: 0, educationCompletionPct: null }
      const brief = AC.composeCoachingBrief(stats, {})
      const two = { ...brief, notEnoughData: false, leaks: ["Training is unfinished", "Contacts are going stale"], ranked: [{ ...(brief.ranked?.[0] ?? {}), key: "education", text: "Training is unfinished" }], focusThisWeek: "Finish your assigned training this week." }
      const r = AC.briefToWeeklyReport(stats, two)
      const said = (r.focus_is_fix ? 1 : 0) + (r.gaps?.length ?? 0)
      check("E1 NEGATIVE (red at base) — \"2 things to fix this week\" is the focus (Fix first) plus one more (Also to fix): the two add up to the headline",
        /^2 things to fix/.test(r.headline) && r.focus_is_fix === true && said === 2, { headline: r.headline, focus_is_fix: r.focus_is_fix, gaps: r.gaps })
      check("E2 NEGATIVE (red at base) — a course focus carries its door to the Academy", r.focus_door?.href === "/academy" && /Academy/.test(r.focus_door?.label ?? ""), r.focus_door)
      const routine = AC.briefToWeeklyReport(stats, { ...two, ranked: [{ ...(brief.ranked?.[0] ?? {}), key: "follow_up", text: "Contacts are going stale" }] })
      check("E3 POSITIVE a routine focus has no Academy door", routine.focus_door === null && routine.focus_is_fix === true, routine.focus_door)
    } else check("E1 briefToWeeklyReport is a callable mapping", false, AC.__err ?? absent("briefToWeeklyReport (module-private at base)"))
    const CE = await load("lib/intelligence/coaching-engine.ts")
    if (fn(CE, "staticBuyerCoaching")) {
      const stages = ["BUYER_SEARCHING", "BUYER_TOURING", "BUYER_OFFER_ELIGIBLE", "BUYER_UNDER_CONTRACT"]
      const plays = stages.map((s) => CE.staticBuyerCoaching(s, null))
      const sig = (p: any) => JSON.stringify([p.suggested_talking_points, p.next_action_prompt, p.success_signals])
      check("E4 NEGATIVE (red at base) — with no AI provider, buyers at different stages get different talking points, signals and next step",
        new Set(plays.map(sig)).size === stages.length && plays.every((p: any) => p.ai_generated === false), plays.map((p: any) => p.next_action_prompt))
      check("E5 POSITIVE an unknown stage keeps the general playbook, its headline naming the stage", /Coaching for some stage/.test(CE.staticBuyerCoaching("SOME_STAGE", null).coaching_headline))
    } else check("E4 staticBuyerCoaching is callable", false, CE.__err ?? absent("staticBuyerCoaching (module-private at base)"))
    const cl = code("app/dashboard/coaching/coaching-dashboard-client.tsx")
    // PIN MOVED (wave 159 round QZ pass 9, lane XA — the review: "Fix first" claimed first place over a deal at risk): the focus is
    // titled "Coaching focus this week". Same rule — when the focus is a fix it has its own title and the rest is "Also to fix", so
    // the two still add up to the headline's count (E1), and the focus door renders.
    check("E6 NEGATIVE (red at base) — the card titles the focus \"Coaching focus this week\" and the rest \"Also to fix\" when the focus is a fix, and renders the focus door",
      /focus_is_fix \? "Also to fix"/.test(cl) && /focus_is_fix \? "Coaching focus this week"/.test(cl) && /weeklyReport\.focus_door\.href/.test(cl))
  }

  // ═══ F. THE ACADEMY ════════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · Academy: points say their unit, no \"Unranked\" chip, the month row reads month points")
  {
    const TR = await load("lib/gamification/tiers.ts")
    check("F1 NEGATIVE (red at base) — the tier chip is null for the ladder's floor and the label otherwise",
      fn(TR, "tierChipLabel") !== null && TR.tierChipLabel("Unranked") === null && TR.tierChipLabel("") === null && TR.tierChipLabel(null) === null && TR.tierChipLabel("Bronze") === "Bronze", absent("tierChipLabel"))
    const ST = await load("app/academy/components/os/academy-command-strip.tsx")
    if (fn(ST, "AcademyCommandStrip")) {
      const props = { agentName: "Jordan Reyes", onGenerateLearningPath: () => {}, generating: false, completedCount: 1, totalContent: 4 }
      const below = visible(render(h(ST.AcademyCommandStrip, { ...props, currentPoints: 230, currentTier: "Unranked" })))
      const bronze = visible(render(h(ST.AcademyCommandStrip, { ...props, currentPoints: 600, currentTier: "Bronze" })))
      check("F2 NEGATIVE (red at base) — 230 points below the first rung: \"230 pts all time\" and \"270 pts to Bronze\", never \"Unranked\"",
        /230 pts all time/.test(below) && /270 pts to Bronze/.test(below) && !/Unranked/.test(below), below.slice(0, 300))
      check("F3 NEGATIVE (red at base) — a tier is a chip: \"600 pts all time\" · \"Bronze tier\"", /600 pts all time/.test(bronze) && /Bronze tier/.test(bronze), bronze.slice(0, 300))
    } else check("F2 the Academy strip loads", false, ST.__err)
    const wt = tokens("app/academy/components/os/embedded-leaderboard-widget.tsx")
    check("F4 NEGATIVE (red at base) — the month row carries no tier chip and reads the leader's MONTH points (metric_value), not all-time gamification_points",
      wt.length > 0 && !/\bBadge\b/.test(wt) && !/\.tier\b/.test(wt) && !/gamification_points/.test(wt) && /metric_value/.test(wt))
  }

  // ═══ G. INTELLIGENCE ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · Intelligence: no \"Unranked\" chip, no raw prediction key, one board per view, cards fit the column")
  {
    const LB = await load("app/dashboard/intelligence/components/os/leaderboard-panel.tsx")
    if (fn(LB, "LeaderboardPanel")) {
      const row = (tier: string) => ({ rank: 1, agentId: "a1", agentName: "Jordan Reyes", points: 300, tier, metricValue: 300 })
      const floor = visible(render(h(LB.LeaderboardPanel, { rankings: [row("Unranked")], currentUserRank: { ...row("Unranked"), rank: 4, isCurrentUser: true }, metricType: "points", periodLabel: "This month" })))
      const gold = visible(render(h(LB.LeaderboardPanel, { rankings: [row("Gold")], currentUserRank: null, metricType: "points", periodLabel: "This month" })))
      check("G1 NEGATIVE (red at base) — the month's #1 below the first rung carries no \"Unranked\" chip", /Jordan Reyes/.test(floor) && !/Unranked/.test(floor), floor.slice(0, 300))
      check("G2 POSITIVE a real tier is still shown", /Gold/.test(gold), gold.slice(0, 200))
    } else check("G1 LeaderboardPanel loads", false, LB.__err)
    const TH = await load("app/dashboard/intelligence/components/os/team-heatmap-panel.tsx")
    if (fn(TH, "TeamHeatmapPanel")) {
      const heat = visible(render(h(TH.TeamHeatmapPanel, { teamMembers: [{ id: "m1", name: "Avery Lane", points: 120, tier: "Unranked", activityScore: 40, trend: "stable", alertCount: 0 }], totalAgents: 1, averageActivityScore: 40 })))
      check("G3 NEGATIVE (red at base) — the team heatmap carries no \"Unranked\" chip", /Avery Lane/.test(heat) && !/Unranked/.test(heat), heat.slice(0, 300))
    } else check("G3 TeamHeatmapPanel loads", false, TH.__err)
    const BP = await load("app/dashboard/intelligence/components/os/behavior-patterns-panel.tsx")
    if (fn(BP, "BehaviorPatternsPanel")) {
      const pat = (extra: any) => ({ id: "p1", patternName: "Offer likely", patternSlug: "offer_imminent", entityType: "contact", entityId: "c1", entityName: "Olivia Bennett", confidence: 0.82, status: "active", recommendedAction: "Call today", predictedEvent: "offer_imminent", predictedWithinDays: 7, ...extra })
      const keyOnly = render(h(BP.BehaviorPatternsPanel, { patterns: [pat({})] }))
      const named = visible(render(h(BP.BehaviorPatternsPanel, { patterns: [pat({ predictionLabel: "Likely to make an offer" })] })))
      check("G4 NEGATIVE (red at base) — the internal prediction key never prints; the card says when (\"within 7 days\")",
        !/offer_imminent/.test(visible(keyOnly)) && /within 7 days/.test(visible(keyOnly)), visible(keyOnly).slice(0, 300))
      check("G5 NEGATIVE (red at base) — with a label the card says the prediction in words", /Likely to make an offer within 7 days/.test(named), named.slice(0, 300))
      const actionRow = (() => { const at = keyOnly.indexOf("Investigate"); const open = keyOnly.lastIndexOf('<div class="', keyOnly.lastIndexOf("Acknowledge", at)); return keyOnly.slice(open, keyOnly.indexOf(">", open) + 1) })()
      check("G6 LAYOUT the three actions wrap inside the card (flex-wrap), so \"Investigate\" never spills past its edge", /flex-wrap/.test(actionRow), actionRow)
    } else check("G4 BehaviorPatternsPanel loads", false, BP.__err)
    const IC = await load("app/dashboard/intelligence/intelligence-os-client.tsx")
    if (fn(IC, "IntelligenceOSClient")) {
      const base = {
        trustCapitalScore: null, totalValueDelivered: null, exceptionsChecked: true, activePatternCount: 0, highPriorityPatterns: 0,
        accuracyStats: { correct: 0, incorrect: 0, pending: 0, accuracy_rate: 0 }, patterns: [],
        leaderboardRankings: [{ rank: 1, agentId: "a1", agentName: "Jordan Reyes", points: 300, tier: "Bronze", metricValue: 300 }],
        currentUserRank: null, periodLabel: "This month",
        aiQualityMetrics: { thisWeekMetrics: { totalFeedback: 0, positiveRate: 0, avgRating: 0, editedResponses: 0, rejectedResponses: 0 }, weekOverWeekChange: { positiveRate: 0, avgRating: 0 }, recentIssues: [] },
        teamMembers: [], totalAgents: 0, averageActivityScore: 0, pointsData: null, recentBadges: [], nextBadgeProgress: null, pointDrivers: [], operationalInsights: [], brokerageId: "b1",
      }
      const html = render(h(IC.IntelligenceOSClient, base))
      const names = (visible(html).match(/Jordan Reyes/g) ?? []).length
      check("G7 NEGATIVE (red at base) — the owner's overview lists the month's agents ONCE (Top agents this month), not again in a Leaderboard below it",
        /Top agents this month/.test(visible(html)) && names === 1, { names, head: visible(html).slice(0, 200) })
      const grids = [...html.matchAll(/<div class="(grid [^"]*)"/g)].map((m) => m[1]).filter((c) => /lg:grid-cols-/.test(c))
      check("G8 LAYOUT the overview grid is one column below lg and its children may shrink (min-w-0), so no card is wider than a 390 px screen",
        grids.length > 0 && grids.every((c) => /\bgrid-cols-1\b/.test(c) && c.replace(/&amp;/g, "&").replace(/&gt;/g, ">").includes("[&>*]:min-w-0")), grids)
    } else check("G7 IntelligenceOSClient loads", false, IC.__err)
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_SA_OK" : "WAVE159_SA_FAIL")
  console.log(`
Blind spots:
  · A is a SOURCE scan of the Command Center's client files (comments and strings blanked, scripts/strip-comments.ts): a server
    action called outside a transition, or a catch that rethrows, is not judged. A1 proves the finder; A2 proves it sees code.
  · B renders the real panel with the verdict the page computes (nextActionVerdictFor over the rail); that page.tsx computes
    notYours from the same rail is read in the source by scripts/wave159-qa-guard.ts, not here.
  · D9 and E6 are source checks (a fixture file; the client's wiring of fields E1-E3 prove on the pure mapping).
  · F4 reads the widget's source (its state is set in an effect SSR never runs); scripts/wave159-fq6-guard.ts B6 renders it.
  · G6 / G8 are layout: they prove the classes, not the browser's measured width.`)
  process.exit(failed === 0 ? 0 : 1)
}

void main().catch((e) => { console.log(`CRASH ${String((e as Error)?.stack ?? e).slice(0, 800)}`); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_SA_FAIL"); process.exit(1) })
