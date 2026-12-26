#!/usr/bin/env tsx
/**
 * scripts/wave159-ub-guard.ts — wave 159 round QZ (screen pass 7), fix lane UB: the agent's Training & Coaching page
 * (/dashboard/coaching), judged on the defects the independent review named (scores-p6, slice S1, "### coaching").
 *
 *   A  CORRECTNESS — what "AI is off" switches off, told exactly. The flag is the page's `!process.env.AI_GATEWAY_API_KEY`
 *      (app/dashboard/coaching/page.tsx); with it, every model call throws (lib/ai/generate.ts resolveGatewayModel). On this page
 *      three things call a model: refreshing a stage playbook, goal coaching (app/actions/ai-agent-goals.ts aiCoachGoalProgress),
 *      and the call / conversation analysis that writes Call Behavior's notes and the insights tab's rows. The Weekly Report calls
 *      none (lib/kernel/agent-coaching.ts). So: the banner names exactly those three; the goal-coaching tab is not offered; the
 *      insights tab and Call Behavior say their real source (AI analysis made before it was turned off) and that nothing new
 *      arrives; the Weekly Report says its real source and its button stays live (it is not refused). The rule's evidence is
 *      checked too (POSITIVE CONTROLS): the real generateObject refuses without a key, goal coaching calls it, the report path
 *      calls no model.
 *   B  TASK — one filled primary (the Academy fix); "Add as task", "Mark done" and "Mark resolved" are compact text buttons
 *      (no w-full / flex-1, not primary); an empty Interventions / Suggestions card says so with a next step, no "(0)".
 *   C  IDENTITY — the Interventions card sits under the Weekly Report in its column; nothing in the grid sticks.
 *   D  RESP/A11Y — a playbook card's name and stage badge wrap with a gap; the dismiss icon button has a name.
 *   E  SUBSTANCE — "What's working" links to "Your articles" (#your-articles), and the articles card carries that id.
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ub-guard.ts
 * Red at base:  W159UB_ROOT=<the round-QZ pass-6 base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ub-guard.ts
 * Last lines:   N passed, M failed · WAVE159_UB_PASS | WAVE159_UB_FAIL
 * The harness is scripts/wave159-fq6-guard.ts's: client components render through react-dom/server with every server action
 * stubbed (nothing is called, nothing reaches a database). Reads only; writes nothing.
 *
 * BLIND SPOTS (published beside the numbers): nothing here runs a browser — the layout claims (the report column, the wrap and
 * gap, compact buttons) are judged on the rendered class tokens and the render order, not on measured pixels; client effects do
 * not run in a server render, so the goal-coaching tab's "no call when AI is off" and the insights tab's "no score over zero
 * conversations" are judged on stripped source (with a positive control that the finder sees the defect); a Radix tab panel
 * renders only when active, so the insights tab's source line is judged on stripped source; the page's banner sentence is read
 * from the page's stripped source and built with the REAL aiOffNotice — the page itself is not rendered here (test:wave159-zrc C9
 * drives it with no provider and holds that it carries one AI-off line).
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL, fileURLToPath } from "node:url"
import { join, relative, sep } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"

const ROOT = process.env.W159UB_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; fails.push(name.slice(0, 60)); console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 500)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** comments stripped, strings kept — class names and copy live in string literals (CLAUDE.md §2: never hand-roll a stripper). */
const code = (f: string) => stripComments(raw(f))
/** comments AND string contents blanked — for scans that look for code tokens only (a tombstone or a quoted name is no call). */
const tokens = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams: modules load from ROOT; Next-only specifiers and the supabase clients are stubbed; server actions are stubs ─────
const G = globalThis as any
G.__UB = { React: null as any }
const S = "globalThis.__UB"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/coaching'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export const useParams = () => ({}); export function redirect(u) { throw new Error('REDIRECT ' + u) }; export function notFound() { throw new Error('NOT_FOUND') }",
}
const FULL: Record<string, string> = {
  "lib/supabase/server.ts": "export const createClient = async () => ({}); export const createServerClient = createClient",
  "lib/supabase/service.ts": "export const createServiceClient = () => ({})",
  "lib/supabase/client.ts": "export const createClient = () => ({}); export const supabase = {}; export default supabase; export const isSupabaseConfigured = () => false",
}
function actionStub(file: string): string {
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
const relOf = (url: string): string | null => {
  if (!url.startsWith("file:")) return null
  const r = relative(ROOT, fileURLToPath(url.split("?")[0]))
  return r.startsWith("..") ? null : r.split(sep).join("/")
}
registerHooks({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- node:module's ResolveHookSync shape (the repo's idiom)
  resolve(spec: string, ctx: any, next: any) {
    const parent = String(ctx?.parentURL ?? "")
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if (parent.startsWith("data:")) return r
    const url = String(r.url ?? "")
    const rel = relOf(url)
    if (!rel) return r
    if (FULL[rel] !== undefined) return { url: dataUrl(FULL[rel]), shortCircuit: true }
    if (rel.startsWith("app/actions/") && /\.tsx?$/.test(rel)) return { url: dataUrl(actionStub(fileURLToPath(url.split("?")[0]))), shortCircuit: true }
    return r
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim()
const classTokens = (html: string): string[] => [...html.matchAll(/\bclass="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/).filter(Boolean))
/** The opening tag of the nearest `<tag` before the first match of `text` (a string or a pattern). */
function openTagBefore(html: string, text: string | RegExp, tag: string): string {
  const at = typeof text === "string" ? html.indexOf(text) : (text.exec(html)?.index ?? -1)
  if (at < 0) return ""
  const open = html.lastIndexOf(`<${tag}`, at)
  return open < 0 ? "" : html.slice(open, html.indexOf(">", open) + 1)
}
/** A shadcn Button rendered with the default variant carries `bg-primary text-primary-foreground`; ghost / outline do not. */
const isPrimary = (tag: string) => /(^|\s|")bg-primary(\s|")/.test(tag) && /\btext-primary-foreground\b/.test(tag)
const wide = (tag: string) => /(^|\s|")(w-full|flex-1)(\s|")/.test(tag)
const quiet = async <T>(f: () => Promise<T>): Promise<T | { threw: string }> => {
  const e = console.error, w = console.warn; console.error = () => {}; console.warn = () => {}
  try { return await f() } catch (err) { return { threw: String((err as Error)?.message ?? err).slice(0, 300) } } finally { console.error = e; console.warn = w }
}

/** The page's banner feature names exactly what the flag switches off on this page (the three model calls), in the plural. */
const OFF_FEATURES = "AI playbook updates, goal coaching and conversation analysis"
/** Model-call tokens: a module that holds none of these calls no model (the report path); a refused one holds one. */
const MODEL_CALL = /\b(generateObject|generateText|generateAIJSON|generateTextRouted|generateObjectRouted|streamText|gatewayChat)\s*\(/

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__UB.React = React
  // A tree outside this checkout is compiled without its tsconfig (classic JSX on a global React) — give it the same React.
  G.React ??= React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  console.log(`wave159-ub-guard — tree: ${ROOT}${AT_BASE ? " (BASE)" : ""}`)

  const AE = await load("lib/ai/ai-error.ts")
  const CC = await load("app/dashboard/coaching/coaching-dashboard-client.tsx")
  const Client = fn(CC, "CoachingDashboardClient")
  const offLine = fn(AE, "aiOffNotice") ? AE.aiOffNotice(OFF_FEATURES, { plural: true, brokerageName: "Larkhaven Realty Group" }) : "AI is turned off."
  const playbook = (headline: string, next: string) => ({ coaching_headline: headline, suggested_talking_points: ["What is the most you would pay for the right home?"], common_objections: [], next_action_prompt: next, success_signals: ["Price ceiling agreed"], risk_signals: ["Pre-approval older than 60 days"] })
  const report = {
    id: "r1", overall_score: 68, score_basis: "Weekly coaching score: starts at 92 …", headline: "2 things to fix this week",
    wins: ["2 closings booked this year ($22,572 GCI year-to-date) — real production on the board."], gaps: ["Only 33% of your assigned training is complete (1 of 3)."],
    top_recommendation: "Do this first: your buyer consultation score is 60/100.", recommended_actions: [], deal_focus: "", created_at: "2026-12-24T12:00:00Z",
    focus_is_fix: true, focus_door: { label: "Open your training in the Academy", href: "/academy" },
  }
  const full = {
    agentId: "c0000000-0000-4000-8000-000000000002", brokerageId: "11111111-1111-4111-8111-111111111111", userId: "a0000000-0000-4000-8000-000000000002",
    weeklyReport: report, moments: [], teamMoments: null, sellerCoaching: [],
    buyerCoaching: [
      { contact: { id: "b1", first_name: "Grace", last_name: "Abernathy", buyer_stage: "BUYER_OFFER_ELIGIBLE", contact_persona: null }, coaching: playbook("Prepare the offer before the house appears", "Confirm the price ceiling and deposit in writing.") },
      { contact: { id: "b2", first_name: "Aisha", last_name: "Morgan", buyer_stage: "BUYER_TOURING", contact_persona: null }, coaching: playbook("Turn showings into a short list", "Send a two-line recap of the last showing.") },
    ],
    interventions: [{ id: "i1", severity: "high", issue_detected: "A deal is set to close Jan 7 with an open item.", ai_recommendation: "Clear the open item today.", created_at: "2026-12-23T12:00:00Z" }],
    suggestions: [
      { id: "s1", title: "Call Olivia Bennett — pre-approval expires in 9 days", description: "", priority: "high", status: "pending" },
      { id: "s2", title: "Send the Morgans a recap of Tidewater Drive", description: "", priority: "medium", status: "pending" },
      { id: "s3", title: "Ask Hannah Kowalski for a review — closed 38 days ago", description: "", priority: "low", status: "pending" },
    ],
    callCoachingTips: [
      { category: "objection_handling", priority: "high", tip: "You answered the rate objection with a number before asking what payment they are comfortable with.", improvement_area: "Handling objections" },
      { category: "strength", priority: "low", tip: "Strong open on the Delgado call.", improvement_area: "What is working" },
    ],
  }
  const off = { line: offLine, supportHref: null }
  const htmlOff = Client ? render(h(Client, { ...full, aiOff: off })) : ""
  const htmlOn = Client ? render(h(Client, { ...full, aiOff: null })) : ""
  const vOff = visible(htmlOff), vOn = visible(htmlOn)
  check("[control] the coaching client renders with AI off and on (a blind render would pass anything)",
    !!Client && !htmlOff.startsWith("THREW") && !htmlOn.startsWith("THREW") && /Weekly Report/.test(vOff) && /Stage Playbooks/.test(vOn), Client ? [htmlOff.slice(0, 200), htmlOn.slice(0, 200)] : CC.__err)

  // ═══ A. CORRECTNESS ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · AI off: the banner names exactly what is off; a refused AI action is not offered; the rest says its real source")
  {
    // The RULE is the code's, not this lane's — its evidence first (POSITIVE CONTROLS).
    const GEN = await load("lib/ai/generate.ts")
    const refused = fn(GEN, "generateObject") ? await quiet(async () => GEN.generateObject({ model: "guard/no-such-model", schema: (await import("zod")).z.object({}), prompt: "x" })) : { threw: "generateObject did not load" }
    check("A0 POSITIVE CONTROL (the flag) — with no AI_GATEWAY_API_KEY the REAL generateObject refuses before any network call",
      typeof (refused as { threw?: string })?.threw === "string" && /AI_GATEWAY_API_KEY is not configured/.test((refused as { threw: string }).threw), refused)
    const goals = tokens("app/actions/ai-agent-goals.ts")
    const goalFn = goals.slice(goals.indexOf("export async function aiCoachGoalProgress"), goals.indexOf("export async function", goals.indexOf("export async function aiCoachGoalProgress") + 10))
    check("A0 POSITIVE CONTROL (refused) — goal coaching is a model call: aiCoachGoalProgress calls generateObject, bound to lib/ai/generate's booked shim",
      MODEL_CALL.test(goalFn) && /bookedGenerateObject/.test(goals) && /@\/lib\/ai\/generate/.test(code("app/actions/ai-agent-goals.ts")), goalFn.slice(0, 120))
    const reportPath = [tokens("lib/kernel/agent-coaching.ts"), tokens("app/actions/coaching.ts")]
    check("A0 POSITIVE CONTROL (not refused) — the Weekly Report path calls no model: lib/kernel/agent-coaching.ts and app/actions/coaching.ts hold no model call (the same finder sees goal coaching's)",
      reportPath.every((t) => t.length > 1000 && !MODEL_CALL.test(t)) && MODEL_CALL.test(goalFn))
    const analysers = ["lib/voice/call-analysis.ts", "app/actions/ai-voice-transcription.ts"].map(tokens)
    check("A0 POSITIVE CONTROL (Call Behavior's source) — both writers of call_coaching_insights hand it a call's AI analysis: each calls writeCallCoachingInsights AND a model",
      analysers.every((t) => /writeCallCoachingInsights/.test(t) && MODEL_CALL.test(t)))
    const pred = tokens("app/actions/ai-predictions.ts")
    const analyze = pred.slice(pred.indexOf("export async function analyzeConversation"), pred.indexOf("export async function getConversationIntelligence"))
    check("A0 POSITIVE CONTROL (the insights tab's source) — conversation_intelligence is written by analyzeConversation, which calls a model",
      analyze.length > 0 && MODEL_CALL.test(analyze) && /conversation_intelligence/.test(code("app/actions/ai-predictions.ts")))

    // The banner.
    const page = code("app/dashboard/coaching/page.tsx")
    const call = /aiOffNotice\(\s*"([^"]+)"\s*,\s*\{([^}]*)\}/.exec(page)
    check("A1 POSITIVE CONTROL the ONE AI-off sentence (lib/ai/ai-error.ts aiOffNotice) builds the singular line the base page showed",
      fn(AE, "aiOffNotice") && AE.aiOffNotice("AI coaching", { brokerageName: "Larkhaven Realty Group" }) === "AI coaching is turned off for Larkhaven Realty Group — ask your broker to turn it on.", AE.__err)
    check("A1 NEGATIVE (red at base) — the page's banner names exactly what the flag switches off on this page (playbook updates, goal coaching, conversation analysis), in the plural (\"… are turned off … turn them on.\"), never the blanket \"AI coaching\"",
      !!call && call[1] === OFF_FEATURES && /\bplural:\s*true\b/.test(call[2]) && !/aiOffNotice\(\s*"AI coaching"/.test(page) &&
        offLine === `${OFF_FEATURES} are turned off for Larkhaven Realty Group — ask your broker to turn them on.`, { call: call ? call[0].slice(0, 160) : "no aiOffNotice call in the page", offLine })
    check("A1 POSITIVE the page still raises the banner only when no provider is configured (the flag is unchanged)", /if\s*\(\s*!process\.env\.AI_GATEWAY_API_KEY\s*\)/.test(page))

    // The client, AI off vs on.
    /** A tab trigger (role="tab") by its visible label — the label, not a data attribute a tree may not carry. */
    const tabByLabel = (html: string, label: RegExp) => [...html.matchAll(/<button\b[^>]*role="tab"[^>]*>[\s\S]*?<\/button>/g)].map((m) => m[0]).find((b) => label.test(visible(b))) ?? ""
    const openOf = (b: string) => b.slice(0, b.indexOf(">") + 1)
    const goalTabOff = openOf(tabByLabel(htmlOff, /Goal Coaching/))
    const goalTabOn = openOf(tabByLabel(htmlOn, /Goal Coaching/))
    check("[control] the finder sees the goal-coaching tab in both renders", !!goalTabOff && !!goalTabOn, { off: goalTabOff.slice(0, 80), on: goalTabOn.slice(0, 80) })
    check("A2 NEGATIVE (red at base) — AI off: the goal-coaching tab (a model call the flag refuses) is not offered: its trigger is disabled",
      /\sdisabled=""/.test(goalTabOff), goalTabOff.slice(0, 300))
    check("A2 POSITIVE CONTROL AI on: the same tab is offered (enabled)", !!goalTabOn && !/\sdisabled=""/.test(goalTabOn), goalTabOn.slice(0, 200))
    const insightsTabOff = tabByLabel(htmlOff, /insights/i)
    const insightsTabOn = tabByLabel(htmlOn, /insights/i)
    check("A3 NEGATIVE (red at base) — AI off: the insights tab does not read \"AI Insights\" (it only shows analyses made while AI was on): \"Past insights\"",
      /Past insights/.test(visible(insightsTabOff)) && !/AI Insights/.test(visible(insightsTabOff)), visible(insightsTabOff))
    check("A3 POSITIVE CONTROL AI on: the tab is \"AI Insights\"", /AI Insights/.test(visible(insightsTabOn)), visible(insightsTabOn))
    const cc = code("app/dashboard/coaching/coaching-dashboard-client.tsx")
    check("A3 NEGATIVE (red at base) — AI off: the insights tab's rows say their real source (AI analysis made before it was turned off; nothing new until it is back on)",
      /aiOff && !aiInsightsLoading && aiInsights \?/.test(cc) && /From the AI analysis of your conversations, made before it was turned off\. New conversations are not analyzed until it is back on\./.test(cc))
    const notesOff = /<div[^>]*data-slot="card-description"[^>]*>([^<]*the last 7 days[^<]*)</.exec(htmlOff)?.[1] ?? ""
    const notesOn = /<div[^>]*data-slot="card-description"[^>]*>([^<]*the last 7 days[^<]*)</.exec(htmlOn)?.[1] ?? ""
    check("[control] the finder sees Call Behavior's description in both renders", !!notesOff && !!notesOn, { notesOff, notesOn })
    check("A4 NEGATIVE (red at base) — AI off: Call Behavior says its real source (the AI analysis of your calls in the last 7 days, made before it was turned off) and that new calls are not analyzed — not \"patterns across the calls analyzed\"",
      /^From the AI analysis of your calls in the last 7 days, made before it was turned off\. New calls are not analyzed until it is back on\.$/.test(notesOff.trim()) && !/Patterns across/i.test(vOff), notesOff)
    check("A4 NEGATIVE (red at base) — AI on: the same real source, without the off clause (\"patterns across the calls\" was untrue on either side: each note is one call's)", /^From the AI analysis of your calls in the last 7 days$/.test(notesOn.trim()), notesOn)
    const srcOff = /<div[^>]*data-weekly-report-source=""[^>]*>([\s\S]*?)<\/div>/.exec(htmlOff)?.[1] ?? ""
    check("A5 NEGATIVE (red at base) — AI off: the Weekly Report says its real source and that it needs no AI (so it keeps updating)",
      /Worked out from your own deals, showings, calls and training\. No AI writes it, so it keeps updating while AI is off\./.test(visible(srcOff)), visible(srcOff))
    const gen = openTagBefore(htmlOff, "Generate New Report", "button")
    check("A5 POSITIVE the report button is NOT refused by the flag (A0), so it stays live with AI off", !!gen && !/\sdisabled=""/.test(gen), gen.slice(0, 200))
    const playbooksOff = /Stage Playbooks<\/div><div[^>]*data-slot="card-description"[^>]*>([^<]*)</.exec(htmlOff)?.[1] ?? ""
    check("A6 NEGATIVE (red at base) — AI off: the playbook line says what is shown (the playbook on file, or the standard one) — not \"A standard playbook\", which was true only of the second",
      /^The playbook on file for each client(&#x27;|')s journey stage, or the standard one where none is on file$/.test(playbooksOff), playbooksOff)
    check("A7 NEGATIVE (red at base) — AI off: goal coaching is never asked for (loadGoalCoaching returns on aiOff before the model action)",
      /function loadGoalCoaching\(force = false\)\s*\{\s*if \(aiOff\) return/.test(cc))
    const ZERO = /const rollup = res && !Array\.isArray\(res\) \? res : null/
    check("A8 POSITIVE CONTROL the finder sees the old rollup that drew a score over zero conversations (\"0/100 across 0\")", ZERO.test("      const rollup = res && !Array.isArray(res) ? res : null"))
    check("A8 NEGATIVE (red at base) — an insights rollup over no conversation is none (not a 0/100 score), and a refused read is said as unread",
      !ZERO.test(cc) && /conversations\?\.length \?\? 0\) > 0/.test(cc) && /could not be read just now/.test(cc))
  }

  // ═══ B. TASK ════════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · one filled primary; compact text buttons; empty cards name the next step")
  {
    const buttons = [...htmlOff.matchAll(/<(a|button)\b[^>]*>/g)].map((m) => m[0])
    const primaries = buttons.filter(isPrimary)
    check("B1 POSITIVE CONTROL the primary finder sees a default-variant button in a specimen and not an outline one",
      isPrimary('<button class="inline-flex bg-primary text-primary-foreground hover:bg-primary/90">') && !isPrimary('<button class="border bg-background shadow-xs">'))
    check("B1 NEGATIVE (red at base) — the page has exactly ONE filled primary, and it is the Academy fix (\"Open your training in the Academy\")",
      primaries.length === 1 && /data-focus-door/.test(primaries[0] ?? ""), primaries.map((t) => t.slice(0, 120)))
    const addTask = openTagBefore(htmlOff, "Add as task", "button")
    const markDone = openTagBefore(htmlOff, "Mark done", "button")
    const resolve = openTagBefore(htmlOff, /Mark [Rr]esolved/, "button")
    check("[control] the finders see all three buttons", !!addTask && !!markDone && !!resolve, { addTask: addTask.slice(0, 80), markDone: markDone.slice(0, 80), resolve: resolve.slice(0, 80) })
    check("B2 NEGATIVE (red at base) — \"Add as task\", \"Mark done\" and \"Mark resolved\" are compact text buttons: not full width (no w-full / flex-1) and not filled",
      [addTask, markDone, resolve].every((t) => !!t && !wide(t) && !isPrimary(t)), { addTask, markDone, resolve })
    check("B2 POSITIVE CONTROL the width finder sees w-full and flex-1 in specimens", wide('<button class="inline-flex w-full">') && wide('<button class="flex-1 h-8">') && !wide('<button class="-ml-2 h-auto px-2">'))

    const empty = Client ? render(h(Client, { ...full, interventions: [], suggestions: [], callCoachingTips: [], aiOff: null })) : ""
    const vEmpty = visible(empty)
    check("B3 NEGATIVE (red at base) — empty: no \"Interventions (0)\" / \"Suggestions (0)\" over \"No active …\" / \"No pending …\"",
      !!empty && !/Interventions \(0\)|Suggestions \(0\)|No active interventions|No pending suggestions/.test(vEmpty), vEmpty.slice(0, 300))
    const nextSteps = [...empty.matchAll(/<p[^>]*data-empty-next-step=""[^>]*>([\s\S]*?)<\/p>/g)].map((m) => m[1])
    check("B3 NEGATIVE (red at base) — empty: each card says so in one line with a next step — the deals (/dashboard/transactions) and the contacts (/crm)",
      nextSteps.length === 2 && nextSteps.some((p) => /No deal needs you to step in/.test(visible(p)) && /href="\/dashboard\/transactions"/.test(p)) &&
        nextSteps.some((p) => /No suggestion is waiting/.test(visible(p)) && /href="\/crm"/.test(p)), nextSteps.map((p) => visible(p)))
    check("B3 POSITIVE with items the counts still show (\"Interventions (1)\", \"Suggestions (3)\")", /Interventions \(1\)/.test(vOff) && /Suggestions \(3\)/.test(vOff))
  }

  // ═══ C. IDENTITY ════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · the report column carries the Interventions; nothing sticks")
  {
    const iGen = vOff.indexOf("Generate New Report"), iInt = vOff.indexOf("Interventions (1)"), iPlay = vOff.indexOf("Stage Playbooks"), iCall = vOff.indexOf("Call Behavior")
    // PIN MOVED (wave 159 round QZ pass 9, lane XA — the review: a HIGH deal finding sat below the fold under a training fix): this
    // fixture's one intervention is "high", so the card now LEADS the report column, above "Weekly Report". Same rule — the
    // Interventions card is in the report column, before "Stage Playbooks" and the right column's "Call Behavior";
    // test:wave159-xa C1 holds that a medium finding still sits after "Generate New Report".
    const iRep = vOff.indexOf("Weekly Report")
    check("C1 NEGATIVE (red at base) — the Interventions card sits in the Weekly Report's column (leading it, for this high finding), before \"Stage Playbooks\"",
      iGen > 0 && iInt > 0 && iInt < iRep && iPlay > iGen && iPlay > iInt && iCall > iPlay, { iGen, iInt, iRep, iPlay, iCall })
    const cls = classTokens(htmlOff)
    check("C2 POSITIVE CONTROL the class reader sees sticky tokens in a specimen", classTokens('<div class="lg:sticky lg:top-6"></div>').includes("lg:sticky"))
    check("C2 NEGATIVE (red at base) — nothing in the grid sticks at any width (the report card is taller than a laptop viewport, so a stuck card hid its own bottom)",
      cls.length > 0 && !cls.some((c) => /(^|:)sticky$/.test(c)), cls.filter((c) => /sticky/.test(c)))
  }

  // ═══ D. RESP / A11Y ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · the playbook card header wraps with a gap; the dismiss icon has a name")
  {
    const head = /<div class="([^"]*)"[^>]*>\s*<div data-slot="card-title"[^>]*>Grace Abernathy</.exec(htmlOff)?.[1] ?? ""
    check("[control] the finder sees the playbook card's header row", !!head, htmlOff.slice(htmlOff.indexOf("Grace Abernathy") - 300, htmlOff.indexOf("Grace Abernathy")))
    check("D1 NEGATIVE (red at base) — the name and the stage badge wrap with a gap (at 360 \"Grace Abernathy\" touched \"Ready to offer\")",
      /(^|\s)flex-wrap(\s|$)/.test(head) && /(^|\s)gap-(x-)?\d/.test(head), head)
    const dismiss = [...htmlOff.matchAll(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*?<\/button>/g)].map((m) => m[0]).filter((b) => !visible(b) && /<svg/.test(b) && !/role="tab"/.test(b))
    check("[control] the finder sees the three icon-only dismiss buttons", dismiss.length === 3, dismiss.length)
    check("D2 NEGATIVE (red at base) — every icon-only button has an accessible name (aria-label)", dismiss.length > 0 && dismiss.every((b) => /aria-label="[^"]+"/.test(b)), dismiss.map((b) => b.slice(0, 120)))
  }

  // ═══ E. SUBSTANCE ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · \"What's working\" links to \"Your articles\"")
  {
    const EX = await load("app/dashboard/coaching/coaching-extras.tsx")
    const arts = fn(EX, "MyArticlesPanel") ? render(h(EX.MyArticlesPanel, { articles: [] })) : ""
    check("E1 NEGATIVE (red at base) — the Weekly Report's \"What's working\" links down to the articles card, and the card carries that id",
      /href="#your-articles"/.test(htmlOff) && /\bid="your-articles"/.test(arts), { link: /href="#your-articles"/.test(htmlOff), id: /\bid="your-articles"/.test(arts), arts: arts.slice(0, 120) || EX.__err })
  }

  // ═══ F. THE AGENT'S OWN DEALS (integrator, from lane UB's unresolved note) ═════════════════════════════════════════════
  section("F · Interventions are the agent's own deals, and a refused read says so")
  {
    // proactive_interventions' one live policy (brok_proactive_interventions) admits the whole brokerage, so the page must
    // narrow to transactions.agent_id = agents.id itself — the way lib/agent-action-queue/composer.ts already does.
    const narrows = (src: string) => {
      const at = src.indexOf('.from("proactive_interventions")')
      if (at < 0) return false
      const after = src.slice(at)
      return /\.from\("transactions"\)\s*\.select\("id"\)\s*\.in\("id",\s*txnIds\)\s*\.eq\("agent_id",\s*agentId\)/.test(after) &&
        /\.filter\([\s\S]{0,200}?own\.has\(/.test(after) && /interventionsUnread\s*=\s*true/.test(after)
    }
    const page = code("app/dashboard/coaching/page.tsx")
    check("F0 POSITIVE CONTROL — the narrowing finder rejects the brokerage-wide read (a bare .from(\"proactive_interventions\") with no deal filter)",
      !narrows('supabase.from("proactive_interventions").select("*").eq("brokerage_id", brokerageId).limit(10)'))
    check("F1 NEGATIVE (red before: the read stopped at brokerage_id) — the page keeps only interventions on deals whose agent_id is this agent, and marks a refused read",
      narrows(page) && /interventionsUnread=\{interventionsUnread\}/.test(page))
    const htmlUnread = Client ? render(h(Client, { ...full, interventions: [], interventionsUnread: true, aiOff: null })) : ""
    const htmlEmpty = Client ? render(h(Client, { ...full, interventions: [], aiOff: null })) : ""
    check("F2 NEGATIVE (red before: an unread list rendered \"No deal needs you to step in\") — a refused read says it could not be read; a read empty list still says nothing needs you",
      /data-interventions-unread=""/.test(htmlUnread) && !/No deal needs you to step in/.test(visible(htmlUnread)) &&
        /No deal needs you to step in/.test(visible(htmlEmpty)) && !/data-interventions-unread/.test(htmlEmpty),
      { unread: visible(htmlUnread).slice(0, 200), empty: /No deal needs you/.test(visible(htmlEmpty)) })
  }

  console.log(`\n${passed} passed, ${failed} failed${fails.length ? `\n  failed: ${fails.join(" | ")}` : ""}`)
  console.log(failed === 0 ? "WAVE159_UB_PASS" : "WAVE159_UB_FAIL")
  console.log("BLIND SPOTS: no browser (layout judged on class tokens and render order); client effects and inactive tab panels judged on stripped source; the page's banner judged on its stripped source plus the real aiOffNotice (test:wave159-zrc C9 renders the page with no provider).")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_UB_FAIL"); process.exit(1) })
