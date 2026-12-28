#!/usr/bin/env tsx
/**
 * scripts/wave159-ta-guard.ts — wave 159 round QZ (screen pass 6), fix lane TA: the agent home, coaching, the team lead's
 * Command Center and the studio, judged on the defects the independent review named (scores-p5, slice S1).
 *
 *   A  agent home: one closing date (a date-only value read as a calendar date in every zone); the time-saved card reads the
 *      same approval queue as Today's focus; the next best action is drawn once; one primary per card; an empty "Next Best
 *      Actions" card is not drawn; "1 Deal at risk"; no trend arrow without a trend; "Scripts ready to post"; an empty
 *      gameplan says so; the cards below fill two balanced columns
 *   B  team lead Command Center: whose approvals the header counts; a hero the lead can act on when nothing is theirs to
 *      decide; the rail's sentence; the fifth tile spans its row
 *   C  coaching: the fixture's praise is a strength (FIXTURE); the Academy fix is the one primary; plain words for the focus
 *      and why it comes first; the Academy button pads its wrapped label
 *   D  studio: "Approval and next steps" leads; the pieces in the viewer's own approval queue are named as theirs
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ta-guard.ts
 * Red at base:  W159TA_ROOT=<the round-QZ pass-6 base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ta-guard.ts
 * The harness (module seams, stubs) is scripts/wave159-sa-guard.ts's: client components render through react-dom/server with
 * every server action stubbed (nothing is called, nothing reaches a database).
 *
 * BLIND SPOTS (published beside the numbers): nothing here runs a browser — layout claims (two balanced columns, the spanning
 * tile, the studio order) are judged on the class tokens and the source order they rest on, not on measured pixels; the Action
 * Queue's own "set to close" wording comes from server data and is not rendered here; the agent page and the Command Center page
 * are too large to render in this harness, so their wiring is read from stripped source.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

// A US zone, set before any date is made: a date-only string parsed by `new Date()` is UTC midnight, which is the evening BEFORE
// in every US zone — the review saw "Jan 6" beside "Jan 7" for one closing. Under UTC the defect cannot show, so the guard
// would be blind to it there.
process.env.TZ = "America/New_York"

const ROOT = process.env.W159TA_ROOT || process.cwd()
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
G.__TA = { React: null as any }
const S = "globalThis.__TA"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/agent'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(){ throw new Error('redirect') }; export function notFound(){ throw new Error('notFound') }",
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
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, " ").trim()
const occurrences = (hay: string, needle: string) => (needle ? hay.split(needle).length - 1 : 0)
/** The opening tag of every element carrying `attr` — its classes and attributes, for "which button is primary". */
const tagsWith = (html: string, attr: RegExp) => [...html.matchAll(/<(a|button)\b[^>]*>/g)].map((m) => m[0]).filter((t) => attr.test(t))
/** A shadcn Button rendered with the default variant carries `bg-primary text-primary-foreground`; outline does not. */
const isPrimary = (tag: string) => /\bbg-primary\b/.test(tag) && /\btext-primary-foreground\b/.test(tag)

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__TA.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-ta-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""} · TZ=${process.env.TZ} (UTC offset now ${-new Date().getTimezoneOffset() / 60}h)`)

  // ═══ A. THE AGENT HOME ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("A1 · agent home: one closing, one date — a date-only value is a calendar date in every zone")
  {
    check("A1 POSITIVE CONTROL the defect is reproducible here: in this zone `new Date(\"2027-01-07\")` prints Jan 6 (a guard under UTC would be blind)",
      new Date("2027-01-07").toLocaleDateString("en-US", { month: "short", day: "numeric" }) === "Jan 6")
    const D = await load("lib/format/dates.ts")
    const md = fn(D, "formatCalendarMonthDay"), until = fn(D, "calendarDaysUntil")
    check("A1 NEGATIVE (absent at base) — the one formatter reads a date-only value as its calendar day (Jan 7 here; a timestamp keeps its date part; garbage is null)",
      !!md && md("2027-01-07") === "Jan 7" && md("2027-01-07T00:00:00+00:00") === "Jan 7" && md(null) === null && md("soon") === null, absent("formatCalendarMonthDay"))
    check("A1 NEGATIVE (absent at base) — days until a calendar date count calendar days from today's local date (late evening Dec 24 → Jan 7 is 14), never a fraction of a UTC day",
      !!until && until("2027-01-07", new Date(2026, 11, 24, 23, 30)) === 14 && until("2026-12-24", new Date(2026, 11, 24, 8)) === 0 && until(null) === null, absent("calendarDaysUntil"))
    const FIN = await load("app/dashboard/agent/components/agent-financial-intelligence.tsx")
    if (fn(FIN, "AgentFinancialIntelligence")) {
      const v = visible(render(h(FIN.AgentFinancialIntelligence, { commissions: [], monthlyExpenses: [], awaitingPayout: [], activeTransactionCount: 1, loading: false,
        pendingGCI: 19470, pendingNote: null, ytdGCI: null, ytdNote: "1 closed deal has no commission recorded.",
        pendingDeals: [{ id: "00000000-0000-4000-8000-000000000157", address: "157 Tidewater Drive", closeDate: "2027-01-07", figure: { amount: 19470, basis: "estimated" } }] })))
      check("A1 POSITIVE the card renders the deal in escrow (the fixture is live)", v.includes("157 Tidewater Drive") && !/^THREW/.test(v), v.slice(0, 300))
      // PIN MOVED (wave 159 round QZ pass 9, lane XA — the review: the "Soonest expected closing" box repeated the escrow row): the
      // soonest closing is now its own escrow row ("Jan 7 · in N days"), so the date is printed once. Same rule: a Jan 7 closing
      // reads Jan 7 wherever it is printed, never Jan 6.
      check("A1 NEGATIVE (red at base) — \"Deals in escrow\" (which now carries the soonest closing's day count) says Jan 7 for a Jan 7 closing; never Jan 6",
        occurrences(v, "Jan 7") >= 1 && /Jan 7 · (in \d+ days?|closes today|\d+ days? past that date)/.test(v) && !/Jan 6/.test(v), v.slice(0, 600))
    } else check("A1 the financial card loads", false, FIN.__err)
  }

  section("A2 · agent home: the time-saved card reads the approval queue Today's focus reads")
  {
    const TV = await load("lib/intelligence/time-to-value-radar.ts")
    if (fn(TV, "composeTimeToValueLine")) {
      const zero = { hoursSaved: 0, minutesSaved: 0, counts: {} } as any
      const line = (o: any) => TV.composeTimeToValueLine(zero, o) as string
      const three = line({ draftsWaiting: 0, approvalsWaiting: 3 }), one = line({ draftsWaiting: 0, approvalsWaiting: 1 })
      const none = line({ draftsWaiting: 0, approvalsWaiting: 0 }), refused = line({ draftsWaiting: 0, approvalsWaiting: null }), old = line({ draftsWaiting: 0 })
      // PIN MOVED (wave 159 round QZ pass 9, lane XA — the review: this card repeated Today's focus' "3 items waiting for your
      // approval"): the count is printed once, above it, and this line points there. Same rule — with items in the queue the card
      // speaks of THEM, never "nothing is drafted for you yet".
      check("A2 NEGATIVE (red at base) — with 3 items in the approval queue and no message drafts, the card points at them (\"waiting for your approval above\") and never says \"nothing is drafted for you yet\"",
        /waiting for your approval above/.test(three) && !/nothing is (drafted|waiting)/.test(three) && /waiting for your approval above/.test(one), [three, one])
      check("A2 NEGATIVE (red at base) — \"nothing\" only when BOTH reads came back empty; a refused queue claims neither a count nor \"nothing\"",
        /nothing is waiting for your approval/.test(none) && !/nothing is/.test(refused) && !/\d+ items? (is|are) waiting/.test(refused), [none, refused])
      check("A2 POSITIVE CONTROL lane SA's readings hold: drafts only (no queue read) still says \"nothing is drafted for you yet\", and every zero-hours line keeps \"hasn't saved you measurable time\"",
        /nothing is drafted for you yet/.test(old) && [three, one, none, refused, old].every((l) => l.includes("hasn't saved you measurable time")), old)
    } else check("A2 composeTimeToValueLine loads", false, TV.__err)
    const ACT = code("app/actions/time-to-value.ts")
    check("A2 NEGATIVE (red at base) — the action reads THE one queue (pendingApprovalsForViewer) for the session's own user and tenant, a refusal is null, and the count reaches the line",
      /pendingApprovalsForViewer\(\{\s*userId:\s*user\.id,\s*brokerageId:\s*\(profile as any\)\.brokerage_id,\s*userType:\s*"agent"\s*\}\)/.test(ACT)
      && /pending\.ok \? pending\.items\.length : null/.test(ACT) && /composeTimeToValueLine\(read, \{ draftsWaiting, approvalsWaiting \}\)/.test(ACT), ACT.slice(-900))
    check("A2 POSITIVE CONTROL Today's focus reads the same helper for the same seat (lib/intelligence/user-type-briefs/index.ts)",
      /pendingApprovalsForViewer\(\{ userId: seat\.userId, brokerageId: seat\.brokerageId, userType: "agent" \}\)/.test(code("lib/intelligence/user-type-briefs/index.ts")))
  }

  section("A3 · agent home: the next best action is drawn once, one primary, no empty \"Next Best Actions\" card")
  const FC = await load("app/components/shell/todays-focus-card.tsx")
  if (fn(FC, "TodaysFocusCard")) {
    const TITLE = "Confirm appraisal appointment for 157 Tidewater Drive"
    const brief = (top: any) => ({ userType: "agent", greeting: "Good morning", summary: "s", generatedAt: "2026-12-24T12:00:00Z", metrics: [],
      priorities: [top, { id: "pending-approvals", title: "3 items waiting for your approval", body: "Content and offers your AI team staged.", severity: "high", ctas: [{ label: "Review them", href: "/approvals" }] }] })
    const todayTop = { id: "task-1", title: TITLE, body: "Set to close Jan 7.", severity: "high", ctas: [{ label: "Complete task", href: "/dashboard/tasks" }] }
    const html = render(h(FC.TodaysFocusCard, { brief: brief(todayTop) }))
    const v = visible(html)
    const lenses = [...html.matchAll(/data-outcome-lens="([a-z_]+)"/g)].map((m) => m[1])
    const today = (html.match(/<section[^>]*data-outcome-lens="today"[^>]*>([\s\S]*?)<\/section>/) ?? ["", ""])[1]
    check("A3 POSITIVE the card renders the five questions, in order (wave158-k §F)", lenses.join(",") === "today,ai_can_do,needs_judgment,stuck,value", lenses)
    check("A3 NEGATIVE (red at base) — a next best action that answers \"What matters today\" is drawn ONCE, inside that question; no \"— your next best action, above.\" repeat",
      occurrences(v, TITLE) === 1 && /data-next-best-action/.test(today) && !/your next best action, above/.test(v), { n: occurrences(v, TITLE), inToday: /data-next-best-action/.test(today) })
    const ctas = tagsWith(html, /href="\/(dashboard\/tasks|approvals)"/)
    const primaries = ctas.filter(isPrimary)
    check("A3 NEGATIVE (red at base) — one primary on the card: \"Complete task\" is primary, \"Review them\" is secondary",
      ctas.length === 2 && primaries.length === 1 && /href="\/dashboard\/tasks"/.test(primaries[0] ?? ""), ctas)
    const aiTop = { id: "nurture-1", title: "Send the Hollis follow-up", body: "b", severity: "medium", manager: "campaign_orchestrator", ctas: [{ label: "Open", href: "/crm" }] }
    const v2 = visible(render(h(FC.TodaysFocusCard, { brief: brief(aiTop) })))
    check("A3 POSITIVE CONTROL a next best action under another question still leads above the questions and is named, not repeated, under its own",
      occurrences(v2, "Send the Hollis follow-up") === 2 && /your next best action, above/.test(v2), v2.slice(0, 400))
  } else check("A3 TodaysFocusCard loads", false, FC.__err)
  {
    const NBA = await load("app/dashboard/agent/components/agent-next-best-actions.tsx")
    if (fn(NBA, "AgentNextBestActions")) {
      const nba = (p: any) => render(h(NBA.AgentNextBestActions, { briefingActions: [], dealsAtRisk: [], upcomingShowings: [], actionPlans: [], ...p }))
      const clear = nba({ bookSize: { contacts: 4, activeDeals: 1 } }), stated = nba({ briefingActions: [{ priority: "high", action: "Confirm appraisal appointment" }], excludeTitles: ["Confirm appraisal appointment"], bookSize: { contacts: 4, activeDeals: 1 } })
      const fresh = visible(nba({ bookSize: { contacts: 0, activeDeals: 0 } })), some = visible(nba({ briefingActions: [{ priority: "high", action: "Call Bea back" }], bookSize: { contacts: 4, activeDeals: 1 } }))
      check("A3 NEGATIVE (red at base) — with nothing to add (nothing at all, or only what Today's focus already states) \"Next Best Actions\" is not drawn",
        clear === "" && stated === "", [clear.slice(0, 160), stated.slice(0, 160)])
      check("A3 POSITIVE CONTROL a brand-new account keeps its first step, and a real item still draws the card",
        /No contacts yet\./.test(fresh) && /Add your first contact/.test(fresh) && /Next Best Actions/.test(some) && /Call Bea back/.test(some), [fresh.slice(0, 160), some.slice(0, 160)])
    } else check("A3 Next Best Actions loads", false, NBA.__err)
  }

  section("A4 · agent home: \"1 Deal at risk\"; no trend arrow without a trend; scripts say they are scripts")
  if (fn(FC, "TodaysFocusCard")) {
    const m = (value: number) => ({ userType: "agent", greeting: "g", summary: "s", generatedAt: "2026-12-24T12:00:00Z", priorities: [],
      metrics: [{ lens: "stuck", label: "Deals at risk", labelOne: "Deal at risk", value }, { lens: "stuck", label: "Tasks overdue", labelOne: "Task overdue", value: 2 }] })
    const one = visible(render(h(FC.TodaysFocusCard, { brief: m(1) }))), two = visible(render(h(FC.TodaysFocusCard, { brief: m(2) })))
    check("A4 NEGATIVE (red at base) — a count of 1 takes the singular in the question and the strip (\"1 Deal at risk\"), never \"1 Deals at risk\"",
      /1 Deal at risk/.test(one) && !/1 Deals at risk/.test(one), one.slice(0, 300))
    check("A4 POSITIVE CONTROL any other count keeps the plural (\"2 Deals at risk\", \"2 Tasks overdue\")", /2 Deals at risk/.test(two) && /2 Tasks overdue/.test(two), two.slice(0, 300))
  }
  {
    const IX = tokens("lib/intelligence/user-type-briefs/index.ts"), IXc = code("lib/intelligence/user-type-briefs/index.ts")
    check("[control] the brief's metric finder sees the agent's four labelled metrics (a blind scan would pass anything)",
      ["Hot contacts", "Deals at risk", "Tasks overdue", "ISA handoffs"].every((l) => IXc.includes(`label: "${l}"`)) && IX.length > 0)
    check("A4 NEGATIVE (red at base) — each of the agent's counted metrics carries its singular (labelOne), keeping its label as the key callers find it by",
      [["Hot contacts", "Hot contact"], ["Deals at risk", "Deal at risk"], ["Tasks overdue", "Task overdue"], ["ISA handoffs", "ISA handoff"]].every(([l, o]) => IXc.includes(`label: "${l}", labelOne: "${o}"`)))
    const SW = tokens("app/components/dashboard/smarter-widget/smarter-widget.tsx"), SWc = code("app/components/dashboard/smarter-widget/smarter-widget.tsx")
    const arrowWithoutTrend = /<TrendIcon[\s\S]{0,200}deltaPercent != null\s*\?[\s\S]{0,160}:\s*"—"/
    check("[control] the arrow finder sees the old tile (an arrow drawn, then a dash when there is no delta) in a specimen",
      arrowWithoutTrend.test(`<TrendIcon className="h-3 w-3" />\n {metric.deltaPercent != null\n ? \`x\`\n : "—"}`))
    check("A4 NEGATIVE (red at base) — \"Smarter This Week\" draws no arrow and no dash without a trend; a count that started this week says \"none last week\"",
      SW.length > 0 && !arrowWithoutTrend.test(SWc) && /metric\.deltaPercent != null \? \(\s*<span[\s\S]{0,200}<TrendIcon/.test(SWc) && /none last week/.test(SWc), SWc.slice(SWc.indexOf("formatted}"), SWc.indexOf("formatted}") + 500))
    const PAGE = code("app/dashboard/agent/page.tsx")
    check("A4 NEGATIVE (red at base) — the gameplan's content list says what it holds (\"Scripts ready to post\"), not only when (\"Post Today\")",
      /Scripts ready to post/.test(PAGE) && /Script ready to post/.test(PAGE) && !/>Post Today</.test(PAGE))

    section("A5 · agent home: an empty gameplan says so and offers the first step")
    // PIN MOVED (wave 159 round QZ pass 8, lane VF — the review: the empty home offered "add a contact" twice). The empty gameplan still
    // says so; its own "Add a contact" button is gone — the page's ONE add-a-contact button is Next Best Actions' "Add your first
    // contact" (wave159-fb I2 holds it). Same rule: an empty gameplan says it is empty and where it fills in from.
    const empty = /data-gameplan-empty=""[\s\S]{0,400}Nothing on today&apos;s gameplan yet\. It fills in from your contacts and deals\./.exec(PAGE)?.[0] ?? ""
    const guardIdx = PAGE.indexOf("!(gameplan.people_to_call?.length > 0) && !(gameplan.deals_to_protect?.length > 0) && !(gameplan.content_to_post?.length > 0) && !gameplan.ai_summary && nextActions.length === 0 ?")
    check("A5 NEGATIVE (red at base) — with nothing to call, protect, post or tie up and no summary, the gameplan card says \"Nothing on today's gameplan yet…\" — and adds no second add-a-contact button",
      !!empty && guardIdx > 0 && guardIdx < PAGE.indexOf("data-gameplan-empty") && !/href="\/crm\/contacts\/new"/.test(PAGE), { empty: !!empty, guardIdx })
    check("A5 POSITIVE the add-a-contact route exists", existsSync(join(ROOT, "app/crm/contacts/new/page.tsx")))

    section("A6 · agent home: the cards below fill two balanced columns, so neither ends far above the other")
    const flowAt = PAGE.indexOf("data-agent-home-flow"), npsAt = PAGE.indexOf("<NpsSurveyCard")
    const flowTag = /<div className="([^"]*)" data-agent-home-flow="">/.exec(PAGE)?.[1] ?? ""
    const inside = (needle: string) => { const i = PAGE.indexOf(needle, flowAt); return flowAt > 0 && i > flowAt && i < npsAt }
    check("A6 NEGATIVE (red at base) — one flow, two columns from lg, every card kept whole (lg:columns-2 · break-inside-avoid), and the old narrow right column is gone",
      /\blg:columns-2\b/.test(flowTag) && /\[&>\*\]:break-inside-avoid/.test(flowTag) && !/lg:col-span-2 space-y-6 min-w-0/.test(PAGE), flowTag)
    check("A6 NEGATIVE (red at base) — every card that sat in either column is in the one flow, in the old reading order",
      ["<AgentNextBestActions", "<AgentDealIntelligence", "<AgentFinancialIntelligence", "<AgentSuperpowersPanel", "<MarketInsightWidget", "My Source Performance"].every(inside)
      && PAGE.indexOf("<AgentFinancialIntelligence", flowAt) < PAGE.indexOf("<AgentSuperpowersPanel", flowAt)
      // PIN MOVED (wave 159 round QZ pass 7, lane UA): System Readiness is no longer a card in this flow — it is the last line of
      // "Complete your setup" (the setup card's `footer`), read from that checklist's live detections. The rule held is the same:
      // the card is still on the page, once, and not as a second card beside the checklist it repeated.
      && /footer=\{\(readiness\) => <AgentSystemReadiness readiness=\{readiness\} \/>\}/.test(PAGE) && !inside("<AgentSystemReadiness"))
  }

  // ═══ B. THE TEAM LEAD'S COMMAND CENTER ═════════════════════════════════════════════════════════════════════════════════
  section("B · team lead: whose approvals; a hero the lead can act on; the rail's sentence; the fifth tile")
  {
    const CL = code("app/dashboard/admin/command-center/command-center-client.tsx")
    // PIN MOVED (wave 159 round QZ pass 7, lane UH): the board's summary tiles were deleted — the pending tile restated the rail's
    // own figure (tombstone in command-center-client.tsx names the survivors). The rule is unchanged: when the rail is not this
    // seat's to decide, every place that names the waiting work says "someone else" — the header, and now the rail's own chip
    // (with no tile left to say "Waiting on you"), and the status chip on each card.
    check("B1 NEGATIVE (red at base) — when the rail is not this seat's to decide (queue.live false) the header says \"the approvals waiting on someone else\" and the rail's chip \"Waiting on someone else: N\"; \"waiting on you\" only when it is",
      // PIN MOVED (wave 159 round QZ pass 9, lane WC — the review, team lead: "the approvals waiting on someone else" in the header
      // while the rail said "Waiting on you: 1"). The header no longer words it from `othersDecide` alone: it states the rail's OWN
      // count (waitingOnYouCount — the rail's figure reads the same function) and where those approvals are decided. The rule —
      // "waiting on you" only when the rail says so — is judged rendered in test:wave159-wc; here, the wiring.
      /const othersDecide = !!queue && !queue\.live/.test(CL) && /managersSubtitle\(\{ platform: scope === "platform", canDecide: decide\?\.canDecide \?\? !othersDecide, cards: queue \? queue\.actions\.length : 0, approvalsPage: decide\?\.approvalsPage \?\? 0 \}\)/.test(CL)
      && /const yours = waitingOnYouCount\(\{ canDecide, cards: actions\.length, approvalsPage: elsewhere\?\.yours \?\? 0 \}\)/.test(CL) && !/<Stat\b/.test(CL) && />Waiting on someone else: \{waiting\}/.test(CL) && /const yours = canDecide \|\| !!door\b/.test(CL) && /yours \? "Waiting on you" : "Waiting on someone else"/.test(CL) && !/approvals waiting on you`\}/.test(CL) && !/approvalsWhose/.test(CL))
    // PIN MOVED (wave 159 round QZ pass 9k, lane WK2 — test:wave159-wk K23; the review, team lead: the Approvals-page item is now
    // the same DecisionCard, read-only, with that page's link as its door). The card's status said "Waiting on you" on canDecide;
    // it now says so on `yours` = canDecide || door — a door is drawn only for an item the Approvals page's own gate admits this
    // seat to decide, the same item the rail's figure counts as theirs (waitingOnYouCount's approvalsPage). The rule is unchanged:
    // "waiting on you" only when it is.
    // PIN MOVED (wave 159 round QZ pass 7, lane UH — the review's "Unresolved" note): the sentence now names the Command Center
    // door's whole roster (AGENT_ACTION_APPROVER_USER_TYPES admits the admin too, which the old sentence left out) and says
    // where. Still one plain sentence; the old "Each one opens from its own page" line is still gone.
    // PIN MOVED (wave 159 round QZ pass 11, lane YL — the integrator's ruling: the deciders sentence "is written from the code's role
    // sets, never typed"). The client no longer types the sentence: it draws the one page.tsx asks the kernel for
    // (lib/kernel/approval-authority.ts commandCenterDecidersSentence — the Command Center door's roster, AGENT_ACTION_APPROVER_USER_TYPES,
    // in the decision vocabulary, for the items that door decides; the reach rule's seats for a marketing piece). The rule is
    // unchanged: one plain sentence says who decides, and "Each one opens from its own page" is still gone. Rendered and judged
    // seat by seat in test:wave159-yl YL-2 and test:wave159-uh U11.
    const KER = code("lib/kernel/approval-authority.ts")
    check("B3 NEGATIVE (red at base) — the review rail says who decides in one plain sentence; \"Each one opens from its own page, with its reason, for …\" is gone",
      /data-deciders="">\{authority\.deciders\}</.test(CL) && /export async function commandCenterDecidersSentence\([\s\S]*?`In the Command Center \$\{seatListWords\(AGENT_ACTION_APPROVER_USER_TYPES\)\} decides [^`]*so their drafts are not sent to your screen\.`/.test(KER) && !/Each one opens from its own page/.test(CL))
    // PIN MOVED (wave 159 round QZ pass 7, lane UH): the board's five-tile row was deleted (it restated the roster and the
    // approvals). The rule — no odd tile leaves a blank cell at two to a row — now rides on the screen's one surviving tile grid,
    // the panel's "At a glance" row (three or four tiles: the last odd one spans its row, back to one cell from @2xl).
    const EFP = code("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
    const tiles = /aria-label="At a glance"[^>]*className=\{`([^`]*)`\}/.exec(EFP)?.[1] ?? /className=\{`([^`]*)`\}[^>]*aria-label="At a glance"/.exec(EFP)?.[1] ?? ""
    check("B4 NEGATIVE (red at base) — at two to a row the odd last tile spans its row (last odd child col-span-2), and back to one cell from @2xl; the board keeps no summary-tile row of its own",
      /\[&>\*:last-child:nth-child\(odd\)\]:col-span-2/.test(tiles) && /@2xl:\[&>\*:last-child:nth-child\(odd\)\]:col-span-1/.test(tiles) && !/<Stat\b/.test(CL) && !/md:grid-cols-5 gap-4 \[&>\*:last-child/.test(CL), tiles)
    const CCP = code("app/dashboard/admin/command-center/page.tsx")
    check("B2 NEGATIVE (red at base) — the page hands the hero suggestion the lead's own step: \"Plan a coaching session\" to the seat's coaching link",
      /action: coachHref \? \{ href: coachHref, label: "Plan a coaching session" \} : null/.test(CCP))
  }
  {
    const EXC = await load("lib/kernel/exceptions-first.ts")
    const EF = await load("app/dashboard/admin/command-center/exceptions-first-panel.tsx")
    const MR = await load("lib/kernel/manager-registry.ts")
    if (fn(EXC, "humanInterventionItems") && fn(EF, "ExceptionsFirstPanel") && MR.MANAGERS) {
      const NOW = new Date("2026-03-04T12:00:00Z")
      const action = (id: string) => ({ id, brokerageId: "b-fake", status: "proposed", queue: "social", actionType: "publish_social_post", managerKey: "campaign_orchestrator", managerLabel: MR.MANAGERS.campaign_orchestrator.label, proposedAt: "2026-03-02T12:00:00Z", ageHours: 48, slaLevel: "breached", rationale: "Open house Sunday.", actionInput: { platform: "instagram", caption: "Open house Sunday (fake)" }, compliance: { status: "clear", findings: [] }, managedAgentSessionId: null })
      const items = EXC.humanInterventionItems([], [action("a1")], NOW) as any[]
      const sla = items.find((x) => x.key === "human_intervention:sla_breached")
      const view = { headline: "", scope: "team", activity: { status: "counted", total: 3, windowStart: "2026-03-03T12:00:00Z", windowEnd: "2026-03-04T12:00:00Z", windowSource: "default_24h", denominator: "governed actions", buckets: [], unbucketed: 0, blindSpots: [] }, exceptions: sla ? [{ ...sla, rank: 1 }] : [], categories: [], handledAutomatically: { total: 3, buckets: [], unbucketed: 0 } }
      const suggestion = { title: "check in with Dana Reyes", why: "No contact logged in 9 days.", href: "#your-agents", label: "See your agents", action: { href: "/dashboard/coaching/sessions", label: "Plan a coaching session" } }
      const theirs = { mayDecide: false, mine: 0, of: 1, decidedBy: "the office broker" }
      const panel = (p: any) => render(h(EF.ExceptionsFirstPanel, { view, shape: "team", scopeLabel: "Team — Harbor", now: NOW, ...p }))
      const lead = panel({ verdict: theirs, notYours: sla ? [sla.key] : [], suggestion })
      const vLead = visible(lead)
      const hero = (lead.match(/<article[^>]*data-hero="others-decide"[^>]*>([\s\S]*?)<\/article>/) ?? ["", ""])[0]
      check("B2 POSITIVE the item renders (the fixture is live) and still sits in \"Everything that needs a person\"", !!sla && /Everything that needs a person/.test(vLead) && !/^THREW/.test(lead), vLead.slice(0, 300))
      check("B2 NEGATIVE (red at base) — nothing ranked is the lead's to decide: the hero leads with \"Check in with Dana Reyes\" and a primary \"Plan a coaching session\", not the item waiting on someone else",
        !!hero && /Check in with Dana Reyes/.test(visible(hero)) && isPrimary(tagsWith(hero, /href="\/dashboard\/coaching\/sessions"/)[0] ?? "") && /See your agents/.test(visible(hero)), visible(hero).slice(0, 400) || vLead.slice(0, 400))
      check("B2 NEGATIVE (red at base) — the item waiting on someone else is ONE line in the hero that points to its row (#decisions-heading)",
        /Waiting on someone else:/.test(visible(hero)) && /href="#decisions-heading"/.test(hero) && /id="decisions-heading"/.test(lead), visible(hero).slice(0, 400))
      const noSuggestion = visible(panel({ verdict: theirs, notYours: sla ? [sla.key] : [] }))
      const mine = visible(panel({ verdict: { mayDecide: true, mine: 1, of: 1, decidedBy: null }, notYours: [], suggestion }))
      check("B2 POSITIVE CONTROL lane SA's hero holds: with no suggestion the item leads as \"Waiting on someone else\"; with an item the lead MAY decide it leads as \"Next best action\" with \"Decide now\"",
        /Waiting on someone else/.test(noSuggestion) && !/Check in with Dana/.test(noSuggestion) && /Next best action/.test(mine) && /Decide now/.test(mine) && !/Nothing here is yours to decide/.test(mine), [noSuggestion.slice(0, 200), mine.slice(0, 200)])
    } else check("B2 the panel and the exception items load", false, EF.__err ?? EXC.__err ?? absent("ExceptionsFirstPanel"))
  }

  // ═══ C. COACHING ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · coaching: the praise is a strength; one primary; plain words; a padded label")
  {
    const FX = code("scripts/preview/fixtures.ts")
    check("C1 FIXTURE (red at base) — the Delgado note praises the call, so the fixture files it the way the one writer does (`strength`, `low`), not as an improvement note",
      /\["strength", "low", "Strong open on the Delgado call/.test(FX) && !/\["rapport", "medium", "Strong open on the Delgado call/.test(FX))
    const CALL = code("lib/voice/call-coaching.ts"), RADAR = code("lib/education/skill-freshness-radar.ts")
    check("C1 POSITIVE CONTROL the one writer files praise as `strength` at `low`, and the scorer counts `strength` as a strength",
      /insight_type:\s*"strength",\s*priority:\s*"low"/.test(CALL) && /STRENGTH_INSIGHT_TYPES[^\n]*"strength"/.test(RADAR), { writer: /insight_type:\s*"strength"/.test(CALL), scorer: /STRENGTH_INSIGHT_TYPES[^\n]*"strength"/.test(RADAR) })
    const CC = code("app/dashboard/coaching/coaching-dashboard-client.tsx")
    const door = /<Button\b[^>]*>\s*<Link href=\{weeklyReport\.focus_door\.href\}>/.exec(CC)?.[0] ?? ""
    // the opening of the Button whose label is "Mark done" (its onClick holds an arrow, so `[^>]*` cannot find the tag's end)
    const markAt = CC.indexOf("Mark done"), markOpen = CC.lastIndexOf("<Button", markAt)
    const markDone = markAt > 0 && markOpen > 0 && !CC.slice(markOpen, markAt).includes("</Button>") ? CC.slice(markOpen, markAt) : ""
    check("[control] the finders see both buttons (a blind scan would pass anything)", !!door && !!markDone, { door: door.slice(0, 120), markDone: markDone.slice(0, 120) })
    // PIN MOVED (wave 159 round QZ pass 7, lane UB): "Mark done" went from outline to a compact ghost text button (the review: three
    // full-width "Mark done" buttons still competed with the one primary). The rule is unchanged — the Academy fix is the primary and
    // "Mark done" is NOT (any non-default variant) — and test:wave159-ub B1 counts exactly one filled primary in the rendered page.
    check("C2 NEGATIVE (red at base) — the \"Fix first\" Academy action is the page's primary (no outline variant) and \"Mark done\" is secondary (outline or a ghost text button, never the default fill)",
      !/variant=/.test(door) && /variant="(outline|ghost|link)"/.test(markDone), { door, markDone: markDone.slice(0, 200) })
    check("C4 NEGATIVE (red at base) — the Academy button's wrapped label sits inside its own padding (h-auto, py-2, leading-snug, a 44 px floor)",
      /h-auto/.test(door) && /\bpy-2\b/.test(door) && /leading-snug/.test(door) && /min-h-touch/.test(door), door)
    // PIN MOVED (wave 159 round QZ pass 7, lane UB): the report column no longer sticks — it carries the Interventions card under
    // the report (the sticky card was taller than a laptop viewport and hid its own bottom; every capture drew the blank). Same
    // control, its subject moved: the column beside the playbooks is still the report's, now with the card that fills it.
    check("C2 POSITIVE CONTROL the report column beside the playbooks carries the Interventions card under the report (lane UB; it replaced lane FQ6's lg:sticky lg:top-6)",
      // PIN MOVED (wave 159 round QZ pass 9, lane XA): the card is one component (InterventionsCard, end of the file) that the report
      // column draws ABOVE the report when a high or critical finding is open and UNDER it otherwise. Same control: the column
      // beside the playbooks carries the Interventions card, and nothing sticks.
      /data-coaching-report-column=""/.test(CC) && (() => { const col = CC.slice(CC.indexOf('data-coaching-report-column=""'), CC.indexOf("Stage Playbooks")); return (col.match(/<InterventionsCard /g) ?? []).length === 2 && col.indexOf("<InterventionsCard ") < col.indexOf("Weekly Report") && col.lastIndexOf("<InterventionsCard ") > col.indexOf("Generate New Report") })() && /data-coaching-interventions=""/.test(CC) && !/lg:sticky/.test(CC))

    const AC = await load("lib/kernel/agent-coaching.ts")
    if (fn(AC, "composeCoachingBrief")) {
      const stats = (score: number) => ({ agentId: "a", name: "Dana", ytdGci: 0, closings: 0, activeDeals: 0, avgHealthScore: null, tours: 0, offers: 0, appointments: 0, noShows: 0, staleContacts: 0,
        lessonsAssigned: 3, lessonsCompleted: 1, educationCompletionPct: 33, competencyGaps: [{ skill: "buyer_consultation", label: "Buyer consultation", score, evidence: "0 strengths vs 3 improvement notes from coached calls in the last 90 days" }] })
      const b = AC.composeCoachingBrief(stats(40)) as any
      const said = `${b.focusThisWeek} ¶ ${b.whyThisFocus}`
      check("C3 POSITIVE the brief ranks the competency gap first and assigned training second (the review's screen)", b.ranked?.[0]?.key === "competency_gap" && b.ranked?.[1]?.key === "education", b.ranked?.map((r: any) => r.key))
      // PIN MOVED (wave 159 round QZ pass 9, lane XA — the review: "Fix first / Do this first:" competed with a deal at risk): the
      // card titles the focus "Coaching focus this week", so the sentence drops "Do this first:". Same rule: plain words — the score,
      // the line it is flagged at, the one thing to do — no "the week's one rep".
      check("C3 NEGATIVE (red at base) — the focus says it plainly: \"Your buyer consultation score is 40/100, and we flag anything at 60/100 or below.\" — no \"the week's one rep\"",
        /^Your buyer consultation score is 40\/100, and we flag anything at 60\/100 or below\. Take the Academy module assigned for it this week\.$/.test(b.focusThisWeek) && !/one rep/.test(said), b.focusThisWeek)
      // PIN MOVED (wave 159 round QZ pass 8, lane VF — the review: the why still exposed the ranking: "<Top> first: … (33%; we flag
      // anything at or below 50%) is further off, but …, so it comes second."). Same rule — plain words and TRUE, the same reason
      // from the same values — now "Chosen over <runner-up> (<its number>) because …", the flag line left to "How this is scored".
      check("C3 NEGATIVE (red at base) — why it comes first, in plain words and TRUE: training is further off but rests on 3 lessons; no \"further past its line\" / \"flag point\" scoring language",
        /^Chosen over assigned training \(33%\) because that rests on only 3 assigned lessons so far\.$/.test(b.whyThisFocus ?? "")
        && !/further past its line|flag point|against a flag/.test(said), b.whyThisFocus)
      check("C3 NEGATIVE (red at base) — with a runner-up the focused score is said ONCE across the focus and why (wave159-fb-guard G3's rule; the old why repeated \"40/100\")", occurrences(said, "40/100") === 1, said)
      const plain = AC.composeCoachingBrief({ ...stats(40), lessonsAssigned: 12, lessonsCompleted: 5, educationCompletionPct: 42, competencyGaps: [{ skill: "buyer_consultation", label: "Buyer consultation", score: 20, evidence: "e" }] }) as any
      check("C3 NEGATIVE (red at base) — when the focus IS further from its mark, the why says so in the same plain words (\"Chosen over <runner-up>\", wave159-zd3-guard Z21)",
        /^Chosen over assigned training \(42%\) because this one is further from where it should be\.$/.test(plain.whyThisFocus ?? ""), plain.whyThisFocus)
    } else check("C3 composeCoachingBrief loads", false, AC.__err)
  }

  // ═══ D. STUDIO ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · studio: the next step leads; the viewer's own approval queue is named as theirs")
  {
    const CCC = await load("app/dashboard/marketing/studio/components/content-command-center.tsx")
    const seam = CCC?.contentCommandCenterProofSeam ?? {}
    const line = typeof seam.decisionsEmptyLine === "function" ? seam.decisionsEmptyLine : null
    if (line) {
      const yours3 = line(3, 3), yours1 = line(3, 1), unread = line(3, null), theirs = line(3, 0), old = line(3), none = line(0, 0)
      check("D4 NEGATIVE (red at base) — 3 pieces in the viewer's own approval queue read \"3 pieces are waiting for your approval.\", never \"Nothing is waiting on your decision\"",
        yours3 === "3 pieces are waiting for your approval." && yours1 === "1 piece is waiting for your approval. 2 more are with their approver.", [yours3, yours1])
      check("D4 NEGATIVE (red at base) — a queue not read claims neither: \"3 pieces are awaiting approval.\"", unread === "3 pieces are awaiting approval.", unread)
      check("D4 POSITIVE CONTROL lane FD's lines hold: none in the viewer's queue (or no queue handed in) → \"… with their approver\"; nothing awaiting → \"Nothing is waiting on your decision.\"",
        /^Nothing is waiting on your decision — 3 pieces are with their approver\.$/.test(theirs) && theirs === old && none === "Nothing is waiting on your decision.", [theirs, old, none])
    } else check("D4 decisionsEmptyLine loads", false, CCC?.__err ?? absent("decisionsEmptyLine"))
    const ids = typeof seam.queueSourceIds === "function" ? seam.queueSourceIds : null
    check("D4 NEGATIVE (red at base) — the queue's prefixed ids (\"nl:…\", \"acv:…\") match the catalog's bare source ids; an unread queue is null, never an empty set",
      !!ids && ids({ items: [{ id: "nl:abc" }, { id: "acv:def" }, { id: "vsn:ghi" }] }).has("abc") && ids({ items: [{ id: "acv:def" }] }).has("def")
      && ids({ items: [{ id: "0b6c", linkedId: "script-1" }] }).has("script-1") && ids(null) === null && ids({ error: "x" }) === null, absent("queueSourceIds"))
    check("D4 NEGATIVE (red at base) — a legacy approval_items row (a video script reaches the queue that way) names the record it stands for (linkedId = approval_items.item_id)",
      /linkedId: row\.item_id \? String\(row\.item_id\) : null,\s*type: "legacy"/.test(code("lib/kernel/approval-queue-aggregator.ts")))
    const C = code("app/dashboard/marketing/studio/components/content-command-center.tsx")
    // PIN MOVED (round QZ pass 12, lane AA — the owner, 2026-12-26: "an agent can approve their video script"; the queue holds no
    // script, so the queue's count told the agent their own script was someone else's): the count handed in is approvalTally's —
    // each piece by the decision its own door makes for the seat (test:wave159-aa drives that on the fixture's three seats) — and,
    // for a piece that carries no decision, still the awaiting pieces found in the SAME queue, driven here so that half cannot drift.
    const tallyOf = typeof seam.approvalTally === "function" ? seam.approvalTally : null
    const undecided = (id: string) => ({ title: id, sourceType: "social_posts", sourceId: id, lifecycle: { stage: "awaiting_approval" } })
    const fromQueue = tallyOf ? tallyOf([undecided("a"), undecided("b"), undecided("c")], new Set(["a", "c"])) : null
    check("D4 NEGATIVE (red at base) — the card reads the SAME queue the agent's home counts (/api/approvals/pending) and opens it (/approvals); for a piece that carries no door decision the count handed in is the awaiting pieces found there, and an unread queue claims none",
      /fetch\("\/api\/approvals\/pending"\)/.test(C) && /href="\/approvals"/.test(C) && /const tally = approvalTally\(shown, queueIds\)/.test(C) && /decisionsEmptyLine\(awaitingShown, tally\.yours, tally\.elsewhere, tally\.where\)/.test(C)
        && fromQueue?.yours === 2 && fromQueue?.where?.approvals === 2 && fromQueue?.elsewhere?.length === 1 && tallyOf!([undecided("a")], undefined).yours === null && tallyOf!([undecided("a")], null).yours === null, fromQueue ?? absent("approvalTally")) /* PIN MOVED (round QZ pass 8, lane VA): the card also hands in the awaiting pieces the queue does NOT hold, so it can name them and their approver (test:wave159-va drives that); the rule held here — the count handed in is the queue's — is unchanged */
    check("D4 POSITIVE CONTROL that route lists the viewer's queue through the one helper", /pendingApprovalsForViewer\(\{ userId, brokerageId, userType \}\)/.test(code("app/api/approvals/pending/route.ts")) && existsSync(join(ROOT, "app/approvals/page.tsx")))
    const decAt = C.indexOf('aria-labelledby="ccc-decisions"'), flowAt = C.indexOf('aria-labelledby="ccc-flow"'), artAt = C.indexOf('aria-labelledby="ccc-artifacts"'), emptyAt = C.indexOf('data-surface-state="empty"')
    // PIN MOVED (round QZ pass 8, lane VA — reviewer T2: the card still sat below the Catalog intro, search, the Create card and
    // the status chips). The rule this check holds is unchanged — "Approval and next steps" comes before "From a client's
    // question…", which comes before the pieces, and it is never drawn over the one empty state. It was read as SOURCE ORDER
    // after the empty state's block (the card sat in that block's else-branch); the card now comes straight after the Catalog
    // heading, before the Create panel, drawn only once a reading exists (`ready` excludes the error, the first load and `empty`).
    const createAt = C.indexOf("{createPanel}")
    check("D3 NEGATIVE (red at base) — \"Approval and next steps\" comes before \"From a client's question…\" (at 390 and at 1440), before the Create panel, and never over the one empty state",
      emptyAt > 0 && decAt > 0 && createAt > decAt && flowAt > decAt && artAt > flowAt
        && /const ready = !error && !\(loading && rows\.length === 0\) && !empty\b/.test(C) && /\{ready \? \(\s*<section aria-labelledby="ccc-decisions"/.test(C), { emptyAt, decAt, createAt, flowAt, artAt })
    const detail = /<section aria-labelledby="ccc-detail" className="([^"]*)"/.exec(C)?.[1] ?? ""
    check("D3 NEGATIVE (red at base) — the piece's story sits beside the list at its top (one grid row) and still sticks", /lg:row-start-1/.test(detail) && /lg:sticky/.test(detail) && !/lg:grid-rows-\[auto_1fr\]/.test(C), detail)
  }

  console.log(`\n${failed === 0 ? "WAVE159_TA_OK" : "WAVE159_TA_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_TA_FAIL — the guard itself threw"); process.exit(1) })
