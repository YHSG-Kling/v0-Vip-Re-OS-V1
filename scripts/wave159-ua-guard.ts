#!/usr/bin/env tsx
/**
 * scripts/wave159-ua-guard.ts — wave 159 round QZ (screen pass 7), fix lane UA: the agent home, judged on the defects the
 * independent review named (scores-p6, slice S1, "agent-home" — 19/25, substance 3).
 *
 *   A  one "Nothing to show yet" strip: a card with nothing to show is ONE row there (its name, one line, its one step), never a
 *      whole card; "Run first scan" / "Run first forecast" keep their buttons on their rows; a refused read is never a quiet row
 *   B  AI planning off is said ONCE on the page (the Weekly Plan's row), not again in This Week Preview
 *   C  System Readiness is folded into "Complete your setup": one line built from the checklist's own live detections, never
 *      five hard-coded "Not confirmed" rows in a card of its own
 *   D  Today's focus: "1 Deal at risk" is one visible link and opens THAT deal; a lone "0 Hot contacts" is not drawn
 *   E  the appraisal deal says ONE next step (FIXTURE): the finding feeding the Action Queue and the coaching Intervention card
 *      agrees with the task "Order the appraisal …" instead of asking to "confirm the appraisal order"
 *   F  the 0–10 scale at 360 is two rows (0–5, 6–10), never "10" alone on a third
 *
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ua-guard.ts
 * Red at base:  W159UA_ROOT=<the round-QZ pass-7 base tree> NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-ua-guard.ts
 * Result:       WAVE159_UA_OK | WAVE159_UA_FAIL — N passed, M failed.
 *
 * The harness is scripts/wave159-r1-fq13-guard.ts's: client components render through react-dom/server over the in-memory
 * database (scripts/in-memory-supabase.ts), every server action stubbed, the model, sends and the kernel emitter blocked.
 *
 * BLIND SPOTS (published beside the numbers): react-dom/server runs no effects, so a card's hand-off of its row to the strip
 * (an effect) is read from stripped source, while what each card draws BEFORE it hands off (nothing, where the page has the
 * strip) is rendered; the agent page is too large for this harness, so its wiring is read from stripped source; nothing here
 * runs a browser — the balanced columns and the 360 scale are judged on the class tokens and the arithmetic they rest on, not on
 * measured pixels; the brief is driven over the in-memory database, which has no row security.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

process.env.TZ = "America/New_York"

const ROOT = process.env.W159UA_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)

// ── seams (before any product module loads) ─────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__UA = { mem: null as MemClient | null, seat: null as string | null, React: null as any, calls: { model: 0, sends: 0, emit: 0, lifecycle: 0, callbacks: 0 } }
const F = G.__UA
F.client = () => {
  const m = F.mem as MemClient
  const c: any = Object.create(m)
  const seat = F.seat as string | null
  c.auth = { getUser: async () => ({ data: { user: seat ? { id: seat, email: `${seat.slice(0, 4)}@staff.example.test`, user_metadata: {}, app_metadata: {} } : null }, error: seat ? null : { message: "no session" } }) }
  c.rpc = async (fn: string) => ({ data: null, error: { message: `rpc ${fn} is not modeled (refused, not faked)`, code: "42883" } })
  return c
}
G.fetch = async () => { throw new Error("network blocked by the guard") }
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const S = "globalThis.__UA"
const BY_URL: Record<string, string> = {
  "lib/supabase/server.ts": `export async function createClient(){ return ${S}.client() }; export async function createServerClient(){ return ${S}.client() }`,
  "lib/supabase/service.ts": `export function createServiceClient(){ return ${S}.client() }`,
  "lib/ai/models.ts": `export async function generateTextRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }; export async function generateObjectRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }; export async function streamTextRouted(){ ${S}.calls.model++; throw new Error("model blocked by the guard") }`,
  "lib/ai/generate.ts": `export async function generateAIJSON(){ ${S}.calls.model++; return { data: null } }; export async function generateAIText(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateChatResponse(){ ${S}.calls.model++; return { text: "stub" } }; export async function generateAIObject(){ ${S}.calls.model++; return { success: true, object: {} } }`,
  "lib/providers/dispatch.ts": `const s = () => { ${S}.calls.sends++; return { success: true, providerKey: 'simulated', messageId: 'sim-' + ${S}.calls.sends } }; export async function dispatchEmail(){ return s() }; export async function dispatchPlatformEmail(){ return s() }; export async function dispatchSms(){ return s() }; export async function dispatchDirectMail(){ return s() }; export async function dispatchVideo(){ return s() }`,
  "lib/kernel/emit.ts": `export async function emitKernelEvent(){ ${S}.calls.emit++; return { inserted: true, lifecycleEventId: 'ev-' + ${S}.calls.emit, fanOutOk: true, error: null } }`,
  "lib/kernel/lifecycle.ts": `export async function transitionLifecycle(){ ${S}.calls.lifecycle++; return { success: true } }`,
  "lib/kernel/approval-queue-aggregator.ts": `export async function pendingApprovalsForViewer(){ return { ok: true, items: [] } }`,
  "lib/ai-isa/callback-task.ts": `export async function createCallbackTask(){ ${S}.calls.callbacks++; return { ok: true, taskId: 'cb-' + ${S}.calls.callbacks } }`,
  "lib/identity/ensure-agent-context.ts": "export async function ensureAgentContextInPlace(){}",
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }; export async function draftMode(){ return { isEnabled: false } }",
  "next/server": "export class NextResponse { static json(body, init){ return { status: init?.status ?? 200, body, json: async () => body } } static redirect(u){ return { status: 307, body: null, location: String(u) } } static next(){ return { status: 200, body: null } } }; export class NextRequest {}; export function after(){}; export function userAgent(){ return {} }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export const usePathname = () => '/dashboard/agent'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect (fixture) ' + u) }; export function notFound(){ throw new Error('notFound (fixture)') }",
}
BY_URL["lib/supabase/client.ts"] = `export function createClient(){ return ${S}.client() }`
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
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
    if (!key) return r
    return { url: dataUrl(`export * from ${JSON.stringify(realUrl(key))}; ${BY_URL[key]}`), shortCircuit: true }
  },
})
delete process.env.AI_GATEWAY_API_KEY
const load = async (p: string): Promise<any> => { try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const read = (p: string) => { const f = join(ROOT, p); return existsSync(f) ? readFileSync(f, "utf8") : "" }
/** Comments stripped (a tombstone is not a call site — CLAUDE.md §2). */
const code = (p: string) => stripComments(read(p))
/** Comments stripped AND string contents blanked: for code TOKENS only. */
const tokens = (p: string) => blankStrings(code(p))
const plainText = (html: string) => html.replace(/<!--[\s\S]*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()

// ── the world: one tenant, one agent ───────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p.repeat(8).slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, "0")}`
const BA = id("1", 1), UAG = id("a", 6), AAG = id("c", 3)
const today = new Date().toISOString().split("T")[0]
function fresh(extra: Record<string, Row[]> = {}): MemClient {
  const m = memSupabase({
    brokerages: [{ id: BA, plan_tier: "multi_location", name: "Larkhaven Realty", ai_isa_system_user_id: null, billing_metadata: {} }],
    brokerage_settings: [], locations: [], teams: [],
    users: [{ id: UAG, brokerage_id: BA, user_type: "agent", platform_role: null, location_id: null, team_id: null, team_role: null, first_name: "Ava", last_name: "Reed", email: "ava@staff.example.test", status: "active", deleted_at: null }],
    organization_members: [], agents: [{ id: AAG, user_id: UAG, brokerage_id: BA, team_id: null, location_id: null, is_active: true, coverage_until: null, covering_agent_id: null }],
    contacts: [], team_members: [], user_role_assignments: [], transaction_coordinators: [], transaction_assignments: [], listings: [], transactions: [], leads: [],
    agent_client_messages: [], agent_action_ledger: [], action_ledger: [], notifications: [], lifecycle_events: [], managed_agents: [], impersonation_sessions: [],
    agent_vacation_coverage: [], portal_contact_invites: [], tasks: [], ai_daily_briefings: [],
    ...extra,
  }, { uuidIds: true, stampCreatedAt: true }) as any
  F.mem = m
  return m as MemClient
}
async function as<R>(seat: string | null, f: () => Promise<R>): Promise<R | undefined> {
  F.seat = seat
  const e = console.error, w = console.warn, l = console.log, i = console.info
  console.error = () => {}; console.warn = () => {}; console.log = () => {}; console.info = () => {}
  try { return await f() } catch { return undefined } finally { console.error = e; console.warn = w; console.log = l; console.info = i }
}

async function main() {
  console.log(`\nwave159-ua-guard — the agent home (modules from ${AT_BASE ? ROOT : "this tree"})`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  F.React = React; G.React = React
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `<render-threw>${String((x as Error)?.message ?? x).slice(0, 200)}</render-threw>` } finally { console.error = e } }
  const h = React.createElement
  fresh()

  const PAGE = code("app/dashboard/agent/page.tsx")
  const PAGE_T = tokens("app/dashboard/agent/page.tsx")
  const flowAt = PAGE.indexOf("data-agent-home-flow"), npsAt = PAGE.indexOf("<NpsSurveyCard")

  // ═══ A. ONE STRIP ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · a card with nothing to show is one row in ONE \"Nothing to show yet\" strip, its step kept")
  {
    const RG = await load("app/components/shared/role-gate-notice.tsx")
    const Strip = fn(RG, "NothingToShowYetStrip"), RowC = fn(RG, "NotRunningRow")
    const strip = Strip && RowC ? render(h(Strip, null,
      h(RowC, { key: "a", title: "This week", line: "No showings booked for the rest of the week.", action: { label: "Open calendar", href: "/dashboard/calendar" } }),
      h(RowC, { key: "b", title: "Weekly plan", line: "AI planning is turned off for your brokerage — ask your broker to turn it on." }))) : ""
    check("A1 NEGATIVE (red at base) — the strip is one section headed \"Nothing to show yet\" holding one row per quiet card: its name, its one line, its one step as a 44 px link",
      /<section[^>]*data-nothing-to-show-yet/.test(strip) && /<h2[^>]*>Nothing to show yet<\/h2>/.test(strip) && (strip.match(/data-quiet-row/g) ?? []).length === 2
      && /This week — No showings booked/.test(plainText(strip)) && /<a(?=[^>]*href="\/dashboard\/calendar")(?=[^>]*min-h-touch)[^>]*>Open calendar/.test(strip),
      strip.slice(0, 400) || absent("NothingToShowYetStrip / NotRunningRow"))

    const RP = await load("app/dashboard/agent/components/revenue-protection-hero.tsx")
    const IF = await load("app/dashboard/agent/components/income-forecast-card.tsx")
    const Hero = fn(RP, "RevenueProtectionHero"), Fc = fn(IF, "IncomeForecastCard")
    const base = { brokerageId: BA, agentUserId: UAG }
    const heroRow = Hero ? render(h("ul", null, h(Hero, { ...base, data: null, asRow: true }))) : ""
    const heroRefused = Hero ? render(h("ul", null, h(Hero, { ...base, data: null, asRow: true, refused: true }))) : ""
    const heroCard = Hero ? render(h(Hero, { ...base, data: null })) : ""
    check("A2 NEGATIVE (red at base) — Revenue protection with no snapshot is ONE row (\"Not scanned yet — …\") with its own \"Run first scan\" button, not a whole card",
      /data-quiet-row/.test(heroRow) && /Revenue protection — Not scanned yet/.test(plainText(heroRow)) && /<button[^>]*>[\s\S]*Run first scan<\/button>/.test(heroRow) && !/<h3|class="[^"]*rounded-xl border/.test(heroRow.replace(/<li[\s\S]*<\/li>/, "")),
      plainText(heroRow).slice(0, 300))
    check("A2 NEGATIVE (red at base) — a REFUSED snapshot read says it could not be read — never \"Not scanned yet\" (nobody checked ≠ nothing there)",
      /could not be read/.test(plainText(heroRefused)) && !/Not scanned yet/.test(plainText(heroRefused)) && /<button/.test(heroRefused), plainText(heroRefused).slice(0, 300))
    check("A2 POSITIVE CONTROL without the strip the full first-run card is still drawn, button and all (the capability is kept, not deleted)",
      /Run first scan/.test(heroCard) && /<button/.test(heroCard) && !/data-quiet-row/.test(heroCard), plainText(heroCard).slice(0, 200))
    const fcRow = Fc ? render(h("ul", null, h(Fc, { ...base, data: null, asRow: true }))) : ""
    const fcCard = Fc ? render(h(Fc, { ...base, data: null })) : ""
    check("A3 NEGATIVE (red at base) — Income forecast with no forecast is ONE row (\"Not run yet — …\") with its own \"Run first forecast\" button",
      /data-quiet-row/.test(fcRow) && /Income forecast \(30 \/ 60 \/ 90\) — Not run yet/.test(plainText(fcRow)) && /<button[^>]*>[\s\S]*Run first forecast<\/button>/.test(fcRow), plainText(fcRow).slice(0, 300))
    check("A3 POSITIVE CONTROL without the strip the full first-run card is still drawn", /Run first forecast/.test(fcCard) && !/data-quiet-row/.test(fcCard), plainText(fcCard).slice(0, 200))

    // What each self-loading card draws while it loads, WITH the strip (nothing — it hands its row up once it knows) and without.
    const WP = await load("app/dashboard/agent/components/weekly-plan-widget.tsx")
    const TW = await load("app/dashboard/calendar/components/os/this-week-preview.tsx")
    const HO = await load("app/dashboard/agent/components/handoff/new-contact-handoff-panel.tsx")
    const NC = await load("app/dashboard/agent/components/conversion/newly-converted-contacts-panel.tsx")
    const quietCards: Array<[string, any, Record<string, unknown>]> = [
      ["WeeklyPlanWidget", fn(WP, "WeeklyPlanWidget"), { agentId: AAG }],
      ["ThisWeekPreview", fn(TW, "ThisWeekPreview"), { agentId: AAG }],
      ["NewContactHandoffPanel", fn(HO, "NewContactHandoffPanel"), {}],
      ["NewlyConvertedContactsPanel", fn(NC, "NewlyConvertedContactsPanel"), { agentId: AAG, brokerageId: BA }],
    ]
    const onQuiet = () => {}
    const drawn = quietCards.map(([n, C, p]) => [n, C ? render(h(C, p)) : "", C ? render(h(C, { ...p, onQuiet })) : ""] as const)
    check("A4 NEGATIVE (red at base) — with the strip (onQuiet), Weekly Plan, This Week, New contacts and Newly converted draw NOTHING while they load: no skeleton card that then turns into a card of \"nothing\"",
      drawn.every(([, , withStrip]) => withStrip === ""), drawn.map(([n, , w]) => [n, w.slice(0, 80)]))
    check("A4 POSITIVE CONTROL without the strip each still draws its own loading card (other pages are unchanged)",
      drawn.every(([, alone]) => alone.length > 40 && !/render-threw/.test(alone)), drawn.map(([n, a]) => [n, a.slice(0, 80)]))

    // The hand-off rule in each card (stripped source): quiet = loaded, NOT failed, nothing there; then null in place.
    const quietRule: Array<[string, string, RegExp]> = [
      ["weekly plan: only AI-planning OFF is quiet (a failure keeps its card and \"Try again\")", "app/dashboard/agent/components/weekly-plan-widget.tsx",
        /const offLine = !loading && failed \? plainAiOffLine\(unavailableReason\) : null[\s\S]*onQuiet\?\.\(QUIET_KEY, offLine \?[\s\S]*if \(onQuiet && \(!settled \|\| offLine\)\) return null/],
      ["this week: no showings, no plan, no read error", "app/dashboard/calendar/components/os/this-week-preview.tsx",
        /const quiet = !loading && !readError && upcomingEvents\.length === 0 && !weeklyPlan && !planError && !aiOff && !isPending[\s\S]*if \(onQuiet && \(loading \|\| quiet\)\) return null/],
      ["new contacts: no error, none waiting", "app/dashboard/agent/components/handoff/new-contact-handoff-panel.tsx",
        /const quiet = !loading && !error && handoffs\.length === 0[\s\S]*if \(onQuiet && \(loading \|\| quiet\)\) return null/],
      ["newly converted: the read did not fail, none in 7 days", "app/dashboard/agent/components/conversion/newly-converted-contacts-panel.tsx",
        /const quiet = !loading && !readFailed && contacts\.length === 0[\s\S]*if \(onQuiet && \(loading \|\| quiet\)\) return null/],
    ]
    for (const [what, file, re] of quietRule) check(`A5 NEGATIVE (red at base) — ${what}`, re.test(code(file)))
    check("A5 POSITIVE CONTROL the quiet-rule finder rejects a specimen where an error counts as quiet",
      !quietRule[2][2].test("const quiet = !loading && handoffs.length === 0\n if (onQuiet && (loading || quiet)) return null"))
    const NCs = code("app/dashboard/agent/components/conversion/newly-converted-contacts-panel.tsx")
    check("A6 NEGATIVE (red at base) — a refused converted-contacts read is SAID (\"could not be read\") — it fell through to \"No new conversions in the last 7 days\"",
      /if \(error\) \{[\s\S]{0,200}setReadFailed\(true\)/.test(NCs) && /readFailed \? "Your converted contacts could not be read just now/.test(NCs))
    const TWs = code("app/dashboard/calendar/components/os/this-week-preview.tsx")
    check("A6 NEGATIVE (red at base) — a refused showings read is SAID, never \"No showings booked\" (the error is destructured and read)",
      /const \{ data: showings, error: showingsError \} = await supabase/.test(TWs) && /setReadError\(!!showingsError\)/.test(TWs) && /readError \? \(/.test(TWs))

    const strip7 = PAGE.indexOf("<NothingToShowYetStrip>")
    check("A7 NEGATIVE (red at base) — the page draws the strip ONCE, full width after the two-column flow and before the NPS card, only when it holds a row",
      strip7 > flowAt && flowAt > 0 && strip7 < npsAt && PAGE.split("<NothingToShowYetStrip>").length === 2
      && /if \(!quietRows\["weekly-plan"\] && !revenueRow && !forecastRow && rowsAfter\.length === 0\) return null/.test(PAGE), { flowAt, strip7, npsAt })
    check("A7 NEGATIVE (red at base) — the four self-loading cards hand their row to the page (onQuiet={reportQuiet}) and the first runs render as rows in the strip",
      ["<WeeklyPlanWidget agentId={agentId} onQuiet={reportQuiet} />", "<ThisWeekPreview agentId={agentId} onQuiet={reportQuiet} />", "<NewContactHandoffPanel onQuiet={reportQuiet} />",
        "<NewlyConvertedContactsPanel agentId={agentId} brokerageId={brokerageId} onQuiet={reportQuiet} />"].every((t) => PAGE.includes(t))
      && /<RevenueProtectionHero data=\{null\}[^>]*asRow refused=\{revenueProtectionRefused\} \/>/.test(PAGE) && /<IncomeForecastCard data=\{null\}[^>]*asRow refused=\{incomeForecastRefused\} \/>/.test(PAGE))
    check("A7 NEGATIVE (red at base) — in their own places the two first-run cards are drawn only WITH data (a snapshot / a forecast)",
      /\{brokerageId && userId && revenueProtection && \(\s*<RevenueProtectionHero/.test(PAGE) && /\{brokerageId && userId && incomeForecast && \(\s*<IncomeForecastCard/.test(PAGE))
    check("A7 NEGATIVE (red at base) — a refused read is remembered as refused (r.success false / a throw), so its row can say so",
      /setRevenueProtectionRefused\(!r\.success\)/.test(PAGE) && /setRevenueProtectionRefused\(true\)/.test(PAGE) && /setIncomeForecastRefused\(!r\.success\)/.test(PAGE) && /setIncomeForecastRefused\(true\)/.test(PAGE))
    check("A7 NEGATIVE (red at base) — the strip's pieces come from the ONE shared state module (app/components/shared/role-gate-notice.tsx), not a second system",
      /import \{ SurfaceState, NothingToShowYetStrip, NotRunningRow, type QuietRow \} from ""/.test(PAGE_T) || /NothingToShowYetStrip, NotRunningRow, type QuietRow \} from "@\/app\/components\/shared\/role-gate-notice"/.test(PAGE))
  }

  // ═══ B. AI OFF ONCE ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · AI planning off is said once on the page")
  {
    const TWs = code("app/dashboard/calendar/components/os/this-week-preview.tsx")
    const listener = /window\.addEventListener\(AI_PLANNING_OFF_EVENT, (\w+)\)/.exec(TWs)?.[1] ?? ""
    const handler = listener ? (new RegExp(`const ${listener} = ([^\\n]*)`).exec(TWs)?.[1] ?? "") : ""
    check("B1 NEGATIVE (red at base) — This Week Preview, told by the Weekly Plan card that AI planning is off, drops its button WITHOUT printing the sentence again",
      !!handler && !/setAiOff\(/.test(handler) && /setAiOffSaidElsewhere\(true\)/.test(handler) && /: aiOffSaidElsewhere \? null : \(/.test(TWs), handler || "(no listener)")
    check("B1 POSITIVE CONTROL the finder sees the old double-say in a specimen",
      /setAiOff\(/.test("(e: Event) => setAiOff(String((e as CustomEvent).detail ?? \"\") || AI_PLANNING_OFF)"))
    check("B2 POSITIVE learned from its OWN attempt, This Week Preview still says it (nobody else has)",
      /const off = plainAiOffLine\(res\.error \?\? null\)\s*if \(off\) setAiOff\(off\)/.test(TWs) && /aiOff \? \(\s*<p role="status"[^>]*data-ai-off="">\{aiOff\}<\/p>/.test(TWs))
    const AIE = await load("lib/ai/ai-error.ts")
    const off = fn(AIE, "plainAiOffLine")
    check("B3 POSITIVE the Weekly Plan's row is the ONE sentence (plainAiOffLine) and a content failure is not \"off\" (it keeps its card)",
      !!off && /AI planning is turned off for your brokerage/.test(off("AI is not configured — the AI gateway API key is missing") ?? "") && off("The model returned an empty plan") === null)
  }

  // ═══ C. SYSTEM READINESS FOLDED ══════════════════════════════════════════════════════════════════════════════════════════
  section("C · System Readiness is one live line inside \"Complete your setup\"")
  {
    const SR = await load("app/dashboard/agent/components/agent-system-readiness.tsx")
    const SV = await load("app/components/onboarding/setup-readiness-view.tsx")
    const Line = fn(SR, "AgentSystemReadiness"), View = fn(SV, "SetupReadinessCardView")
    const item = (key: string, label: string, category: string, done: boolean, required = false) => ({ key, label, category, done, required, roles: ["agent"], why: "w", href: "/settings/connections" })
    const readiness = (items: any[]) => ({
      role: "agent", tier: "brokerage", items, requiredTotal: items.filter((i) => i.required).length, requiredDone: items.filter((i) => i.required && i.done).length,
      optionalTotal: items.filter((i) => !i.required).length, optionalDone: items.filter((i) => !i.required && i.done).length, pct: 11,
      nextAction: items.find((i) => i.required && !i.done) ?? null, isComplete: false, overview: { mission: "m", aiTeam: [], youCanNow: [] },
    })
    const r = readiness([item("license", "Add your real-estate license", "compliance", false, true), item("outreach_channel", "Connect email or phone", "integrations", false, true),
      item("calendar", "Connect your calendar", "integrations", true), item("mls", "Connect your MLS / IDX", "integrations", true), item("crm", "Connect your CRM", "integrations", false),
      item("finance", "Connect finance / expense software", "integrations", false), item("voice", "Create your voice twin", "ai", false, true)])
    const line = Line ? render(h(Line, { readiness: r })) : ""
    check("C1 NEGATIVE (red at base) — the connections line is read from the checklist's own detections: \"Connections: 2 of 5 connected — not yet: email or phone, CRM, finance / expense software.\" — never \"Not confirmed\"",
      /Connections: 2 of 5 connected — not yet: email or phone, CRM, finance \/ expense software\./.test(plainText(line)) && !/Not confirmed/.test(line) && /href="\/settings\/connections"/.test(line),
      plainText(line).slice(0, 300))
    check("C1 NEGATIVE (red at base) — a role with no integration items gets no line (nothing to say is not \"Not confirmed\")",
      !!Line && render(h(Line, { readiness: readiness([item("license", "Add your license", "compliance", false, true)]) })) === "")
    check("C1 POSITIVE the line's door exists (every integration item opens /settings/connections)", existsSync(join(ROOT, "app/settings/connections/page.tsx")))
    const card = View && Line ? render(h(View, { readiness: r, footer: h(Line, { readiness: r }) })) : ""
    const close = card.lastIndexOf("</div>")
    check("C2 NEGATIVE (red at base) — the setup card draws that line INSIDE itself, after its guide link (one card, not two)",
      /Complete your setup/.test(card) && card.indexOf("data-system-readiness") > card.indexOf("View your full setup guide") && card.indexOf("data-system-readiness") < close, plainText(card).slice(-260))
    check("C3 NEGATIVE (red at base) — on the page System Readiness is the setup card's footer, not a card in the flow",
      /footer=\{\(readiness\) => <AgentSystemReadiness readiness=\{readiness\} \/>\}/.test(PAGE) && !(PAGE.indexOf("<AgentSystemReadiness", flowAt) > flowAt && PAGE.indexOf("<AgentSystemReadiness", flowAt) < npsAt))
    check("C3 NEGATIVE (red at base) — the client card hands the same readiness read to the footer", /<SetupReadinessCardView readiness=\{readiness\} footer=\{footer\?\.\(readiness\)\} \/>/.test(code("app/components/onboarding/setup-readiness-card-client.tsx")))
  }

  // ═══ D. TODAY'S FOCUS ═════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · Today's focus: \"1 Deal at risk\" opens that deal; no lone \"0 Hot contacts\"")
  {
    const BRIEFS = await load("lib/intelligence/user-type-briefs/index.ts")
    const FOCUS = await load("app/components/shell/todays-focus-card.tsx")
    const gen = fn(BRIEFS, "generateUserTypeBrief"), Card = fn(FOCUS, "TodaysFocusCard")
    check("D0 the brief orchestrator and Today's focus load", !!gen && !!Card, { b: BRIEFS.__err, f: FOCUS.__err })
    const deal = (n: number, health: number) => ({ id: id("f", n), brokerage_id: BA, agent_id: AAG, status: "under_contract", health_score: health, deal_name: `Deal ${n}` })
    const brief = async (hot: Row[], deals: Row[]) => {
      fresh({
        ai_daily_briefings: [{ id: id("f", 90), user_id: UAG, brokerage_id: BA, briefing_date: today, summary: "One deal today.", top_priority_actions: [], hot_leads: hot, tasks_overdue: 0, deals_at_risk: [], market_pulse: "", generated_at: `${today}T08:00:00.000Z` }],
        transactions: deals,
      })
      return gen ? ((await as(UAG, () => gen({ userType: "agent", userId: UAG, brokerageId: BA }))) as any) : null
    }
    const metric = (b: any, label: string) => (b?.metrics ?? []).find((m: any) => m.label === label)
    const one = await brief([], [deal(2, 67), deal(3, 90)])
    const two = await brief([{ name: "Jamie" }], [deal(2, 67), deal(3, 45)])
    check("D1 NEGATIVE (red at base) — ONE deal at risk links to THAT deal (/dashboard/transactions/<its id>)",
      metric(one, "Deals at risk")?.value === 1 && metric(one, "Deals at risk")?.href === `/dashboard/transactions/${id("f", 2)}`, metric(one, "Deals at risk"))
    check("D1 POSITIVE CONTROL two deals at risk open the list (?risk=high), count 2",
      metric(two, "Deals at risk")?.value === 2 && metric(two, "Deals at risk")?.href === "/dashboard/transactions?risk=high", metric(two, "Deals at risk"))
    check("D2 NEGATIVE (red at base) — no hot contact → no \"Hot contacts\" figure (the lone \"0 / Hot contacts\" under the five questions)",
      !!one && !metric(one, "Hot contacts"), (one?.metrics ?? []).map((m: any) => `${m.value} ${m.label}`))
    check("D2 POSITIVE CONTROL one hot contact → \"1 Hot contact\" is shown, linked to the hot segment", metric(two, "Hot contacts")?.value === 1 && metric(two, "Hot contacts")?.href === "/crm?filter=hot", metric(two, "Hot contacts"))

    const html = Card && one ? render(h(Card, { brief: one })) : ""
    const stuck = (html.match(/<section[^>]*data-outcome-lens="stuck"[^>]*>([\s\S]*?)<\/section>/) ?? ["", ""])[1]
    const link = new RegExp(`<a[^>]*href="/dashboard/transactions/${id("f", 2)}"[^>]*>([\\s\\S]*?)</a>`).exec(stuck)
    check("D3 NEGATIVE (red at base) — \"Where it is stuck\" shows \"1 Deal at risk\" as ONE visible link — the words inside it, not only the number — to the deal",
      !!link && plainText(link[1]) === "1 Deal at risk" && /class="[^"]*\bunderline\b/.test(link[0]) && /class="[^"]*text-primary/.test(link[0]), link?.[0]?.slice(0, 300) ?? stuck.slice(0, 300))
    const plain = Card ? render(h(Card, { brief: { ...one, metrics: [{ lens: "stuck", label: "Deals at risk", labelOne: "Deal at risk", value: "Not checked" }] } })) : ""
    const plainStuck = (plain.match(/<section[^>]*data-outcome-lens="stuck"[^>]*>([\s\S]*?)<\/section>/) ?? ["", ""])[1]
    check("D3 POSITIVE CONTROL a figure with no destination is plain text, not a link", /Not checked/.test(plainText(plainStuck)) && !/<a[^>]*>[^<]*Not checked/.test(plainStuck), plainText(plainStuck).slice(0, 200))
    check("D3 POSITIVE wave158-k §F holds: all five questions are drawn when any one has content", (html.match(/data-outcome-lens="/g) ?? []).length === 5, (html.match(/data-outcome-lens="[a-z]+"/g) ?? []))
  }

  // ═══ E. THE APPRAISAL DEAL (FIXTURE) ═════════════════════════════════════════════════════════════════════════════════════
  section("E · the appraisal deal says one next step (FIXTURE)")
  {
    const FX = await load("scripts/preview/fixtures.ts")
    const db = fn(FX, "buildFixtures") ? (await as(null, async () => FX.buildFixtures())) as any : null
    // PIN MOVED (wave 159 round QZ pass 8, lane VF): the task carries the live rule's verb — "Ask the lender to order the appraisal
    // for 157 Tidewater Drive" — and the finding NAMES it instead of restating the step in a second sentence with a frozen "is due".
    const task = (db?.tasks ?? []).find((t: any) => /^Ask the lender to order the appraisal for 157 Tidewater Drive$/.test(String(t.title)))
    const finding = (db?.proactive_interventions ?? []).find((r: any) => r.transaction_id === task?.transaction_id && /Appraisal is not ordered/.test(String(r.issue_detected)))
    const due = task?.due_date ? new Date(`${task.due_date}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "?"
    const rec = String(finding?.ai_recommendation ?? "")
    const CONTRA = /confirm the appraisal order/i
    check("E1 NEGATIVE (red at base) — the finding on the appraisal deal (read by the Action Queue and the coaching Intervention card) no longer asks to \"confirm the appraisal order\" for an appraisal it says was never ordered",
      !!finding && !CONTRA.test(rec), rec || "(no finding)")
    // PIN MOVED (wave 159 round QZ pass 9, lane XA): the finding no longer stores the task's name and due date (a stored date cannot
    // keep its tense — the review read "due Dec 24" on Dec 25); the coaching card names the open task on the deal with its due date
    // worked out when the page is read (app/dashboard/coaching/page.tsx → taskDueWords). Same rule: ONE step — the task's (the
    // lender orders it) — and the finding is never a second, contradicting one.
    check("E1 NEGATIVE (red at base) — its step is the task's step: order the appraisal (through the lender, the live rule); the finding restates no step and no due date, and the card names the task",
      /^Ask the lender to order the appraisal\b/.test(String(task?.title)) && !/^Ask the lender/.test(rec) && !rec.includes(`due ${due}`) && !/\b(?:is|was) due\b/.test(rec) && /taskDueWords\(t\.due_date, today\)/.test(code("app/dashboard/coaching/page.tsx")), { rec, due })
    check("E1 POSITIVE CONTROL the contradiction finder matches the old copy", CONTRA.test("Ask the lender to confirm the appraisal order today."))
    check("E1 POSITIVE the live rule it follows exists: an unordered appraisal is the lender's to order (Ping the lender)",
      /detail:\s*`Lender hasn't recorded an appraisal-ordered date\.[^`]*Ping the lender now\.`/.test(code("lib/transactions/closing-orchestration.ts")) && /suggestedRecipient: "lender",\s*bucketKey:\s*"appraisal"/.test(code("lib/transactions/closing-orchestration.ts")))
    check("E2 POSITIVE lane SA's D9 holds: the task is \"Ask the lender to order the appraisal for 157 Tidewater Drive\", the finding still says the appraisal is not ordered", !!task && !!finding)
  }

  // ═══ F. THE 0–10 SCALE AT 360 ════════════════════════════════════════════════════════════════════════════════════════════
  section("F · the 0–10 scale at 360 is two rows, 0–5 and 6–10")
  {
    const N = code("app/dashboard/agent/components/nps-survey-card.tsx")
    const wrap = /<div className="(mt-3 [^"]*)"[^>]*>\s*\{Array\.from\(\{ length: 11 \}/.exec(N)?.[1] ?? ""
    const btn = /"(h-11 [^"]*)" \+/.exec(N)?.[1] ?? ""
    const cols = Number(/(?:^|\s)grid-cols-(\d+)(?:\s|$)/.exec(wrap)?.[1] ?? 0)
    const rows = (n: number, perRow: number) => Array.from({ length: Math.ceil(n / perRow) }, (_, i) => Math.min(perRow, n - i * perRow))
    check("F1 NEGATIVE (red at base) — below sm the scale is a six-column grid: rows of 6 and 5, no lone button; from sm the wrapping row it was",
      cols === 6 && /^(?!.*(?:^|\s)flex(?:\s|$)).*\bsm:flex\b/.test(wrap) && rows(11, cols).at(-1)! > 1 && /\bw-full\b/.test(btn) && /\bsm:w-11\b/.test(btn) && /\bh-11\b/.test(btn), { wrap, btn })
    // 278 px of content at 360 (measured on the pass-6 capture), 44 px buttons, 6 px gap: the old wrap fits 5 per row.
    const perRowOld = Math.floor((278 + 6) / (44 + 6))
    check("F1 POSITIVE CONTROL the arithmetic sees the old 5 + 5 + 1 (\"10\" alone) at 360", rows(11, perRowOld).join("+") === "5+5+1")
    const gap = Number(/(?:^|\s)gap-(\d+(?:\.\d+)?)(?:\s|$)/.exec(wrap)?.[1] ?? 99) * 4
    check("F2 NEGATIVE (red at base) — in that grid each cell stays a 44 px target at 360 (278 px across six columns)", cols === 6 && (278 - gap * 5) / 6 >= 44, { gap, cell: (278 - gap * 5) / 6 })
  }

  console.log(`\nBLIND SPOTS: effects do not run (hand-off read from source); the page's wiring and the scale's layout are read from stripped source and class tokens, not measured in a browser.`)
  console.log(`\n${failed === 0 ? "WAVE159_UA_OK" : "WAVE159_UA_FAIL"} — ${passed} passed, ${failed} failed${AT_BASE ? " (BASE tree)" : ""}`)
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("WAVE159_UA_FAIL — the guard itself threw"); process.exit(1) })
