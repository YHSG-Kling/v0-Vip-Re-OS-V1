/**
 * scripts/wave159-td-guard.ts (npm run test:wave159-td)
 *
 * WAVE 159 ROUND QZ, screen pass 6 — FIX LANE TD. The independent reviewer's scores of the running app (score-S4: settings-billing,
 * superadmin-subscriptions; score-S5: settings-users, website-settings) named defects; this guard holds each fix to its RULE,
 * rendered or driven through the real product code where it can be, read from comment-blanked source where it cannot
 * (scripts/strip-comments.ts — a tombstone naming the old shape is not a call site, CLAUDE.md §2).
 *
 *   A. SETTINGS-BILLING   one portal door, offered only where it can open · no usage card that repeats the plan card's seat
 *                         sentence · the price line left-aligned below 640px, in plain words · whose settings, as whom
 *   B. SUBSCRIPTIONS      the scope said once (the header chip) · the missing price said once, with one door · no claim of a
 *                         charge the records do not hold · "Revenue this month" in one line when nothing was collected
 *   C. SETTINGS-USERS     deal mobility by pickers, never typed ids (agents → open deals → a brokerage with an open transfer
 *                         request; a competitor's invitations are not read) · the empty-role sentence said once · one Invite
 *                         someone · the seat words, the cap placeholder, the actions on one line at lg
 *   D. WEBSITE-SETTINGS   the form shows what the website renders, and a save reaches the website (brokerages.primary_color /
 *                         logo_url) · a live header preview · the texting gap at the top · readable warning text
 *
 * Every NEGATIVE is red at base (the tree before this lane) and green on the branch; every POSITIVE CONTROL holds on both and
 * proves the finder still sees the defect it was written for.
 *
 * On the branch:  npx tsx --conditions=react-server scripts/wave159-td-guard.ts
 * At base:        W159TD_ROOT=<base tree> npx tsx --conditions=react-server scripts/wave159-td-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { blankComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
import { world, at, BB, BDEMO, U_SUPER } from "./wave159-qp-world"

const ROOT = process.env.W159TD_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  PASS  ${name}`) }
  else { failed++; console.log(`  FAIL  ${name}${detail === undefined ? "" : `\n        ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const quiet = async <T,>(f: () => Promise<T> | T): Promise<any> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ──────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__TD = { React: null as any, mem: null as any, authUser: null as any, act: {} as Record<string, unknown> }
const S = "globalThis.__TD"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.mem.from(t), rpc: async () => ({ data: null, error: null }) } }; export async function createServerClient(){ return (await createClient()) }`,
  "@/lib/supabase/client": `export function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.mem.from(t) } }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-td-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return "/" } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam: no model call in this proof") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
}
/** The server action this guard DRIVES for real (the subscriptions console's reader); every other app/actions module is a stub
 *  of its exports that answers from __TD.act[name] when a check set it, else refuses — a client component imports actions it only
 *  calls on a click. */
const DRIVE = ["app/actions/superadmin/subscription-oversight.ts"].map((p) => pathToFileURL(join(ROOT, p)).href)
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = Object.assign(async (...a) => { const f = ${S}.act[${JSON.stringify(n)}]; return typeof f === "function" ? f(...a) : f !== undefined ? f : { ok: false, success: false, error: "guard stub" } }, { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${n}" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    let target = spec
    // tsconfig: "@/components/*" → ./app/components/* (the more specific pattern), every other "@/" → ./
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const path = String(r?.url ?? "").split("?")[0]
    if (path.startsWith(ACTIONS_DIR) && /\.tsx?$/.test(path) && !DRIVE.includes(path)) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true }
    return r
  },
})
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
// Online payment OFF (no publishable key): the state the reviewer's captures were taken in.
delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
const load = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
/** Comment-blanked source: strings are kept — the copy IS what several checks judge. */
const code = (p: string) => blankComments(raw(p))
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim()
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
const UUID = /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/i

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = uid(1), B2 = uid(2), B3 = uid(3), B4 = uid(4), B5 = uid(5), B6 = uid(6)
const U_OWN = uid(11), U_A1 = uid(12), U_A2 = uid(13), U_X = uid(14)
const A1 = uid(21), A2 = uid(22), AX = uid(23)
const T1 = uid(31), T2 = uid(32), T3 = uid(33), T4 = uid(34), T5 = uid(35)

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE TD GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__TD.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const page = async (f: any, props: any): Promise<string> => {
    if (!f) return "NOT LOADED"
    const el = await quiet(() => f(props))
    if (el && typeof el === "object" && "__threw" in el) return `THREW ${el.__threw}`
    return render(h("main", null, el))
  }

  // ═══ A. SETTINGS-BILLING ══════════════════════════════════════════════════════════════════════════════════════════════
  section("A · settings-billing: one portal door where it can open, no repeated seat card, a plain price line, whose settings")
  {
    const PCARD = await load("app/settings/billing/current-plan-card.tsx")
    const US = await load("app/settings/billing/usage-section.tsx")
    const ML = await load("lib/usage/metric-labels.ts")
    const later = new Date(Date.now() + 20 * 86_400_000).toISOString()
    const facts = { label: "Multi-Location", tierKey: "multi_location", status: "active", renewsOn: later, cancelAt: null, seatsInUse: 9, seatLimit: null, monthlyPriceCents: null }
    const sub = { id: "sub-td-1", status: "active", current_period_end: later, subscription_tiers: null, stripe_customer_id: "cus_TD0001" }
    const portal = h("button", { type: "button", "data-td": "portal" }, "Manage billing")
    const card = (props: any) => PCARD.CurrentPlanCard ? render(h(PCARD.CurrentPlanCard, { tier: null, tiers: [], brokerageId: B1, subscription: sub, plan: facts, manageBilling: portal, ...props })) : `NOT LOADED ${PCARD.__err ?? ""}`

    const pageSrc = code("app/settings/billing/page.tsx")
    check("A0 POSITIVE CONTROL — the tenant billing page still renders the portal button (billing-convergence's pin: lane SD moved it here)",
      /<ManageBillingButton \/>/.test(pageSrc))
    const headerBlock = pageSrc.slice(pageSrc.indexOf("Billing & Subscription"), pageSrc.indexOf("<CurrentPlanCard"))
    check("A1 NEGATIVE (red at base: \"Manage billing\" sat in the page header above \"Online payment isn't switched on\", a third billing action) — the header carries no portal button; the plan card is handed it",
      !/<ManageBillingButton/.test(headerBlock) && /manageBilling=\{<ManageBillingButton \/>\}/.test(pageSrc), headerBlock.slice(-400))
    const pco = PCARD.portalCanOpen
    check("A2 NEGATIVE (red at base: no rule) — the portal is offered only where it can open: online payment on AND a Stripe-linked subscription",
      !!pco && pco(false, { stripe_customer_id: "cus_1" }) === false && pco(true, { stripe_customer_id: " " }) === false && pco(true, null) === false && pco(true, { stripe_customer_id: "cus_1" }) === true,
      pco ? [pco(false, { stripe_customer_id: "cus_1" }), pco(true, { stripe_customer_id: " " }), pco(true, null), pco(true, { stripe_customer_id: "cus_1" })] : absent("portalCanOpen"))
    const off = card({})
    check("A3 with online payment off, the card shows the note and no portal button — one action, \"Contact us to change your plan\"",
      /Online payment isn't switched on/.test(visible(off)) && !/data-td="portal"/.test(off) && /Contact us to change your plan/.test(visible(off)), visible(off).slice(0, 400))

    const unpriced = visible(off)
    check("A4 POSITIVE CONTROL — the plan card still says \"No price on record — contact support\" (test:wave159-fq7 B1's words, kept)", /No price on record — contact support/.test(unpriced), unpriced.slice(0, 300))
    check("A5 NEGATIVE (red at base: a \"contact support\" link beside the price — a second door next to \"Contact us to change your plan\") — the price line is plain words",
      !/>contact support<\/a>/.test(off), off.match(/.{0,120}contact support.{0,40}/)?.[0])
    const cp = code("app/settings/billing/current-plan-card.tsx")
    check("A6 NEGATIVE (red at base: right-aligned in a wrapping row, the price broke into a ragged block at 360/390) — the price stacks under the plan, left-aligned, until sm",
      /className="flex flex-col gap-3 rounded-lg bg-muted p-4 sm:flex-row sm:items-start sm:justify-between"/.test(cp) && /className="sm:text-right"/.test(cp) && !/className="text-right"/.test(cp))

    // The usage card repeated the plan card's seat sentence and held nothing else.
    const usageOnly = US.UsageSection ? visible(render(h(US.UsageSection, { overview: { metrics: [] }, error: null, maxAgents: null, hasTier: true, seatsInUse: 9 }))) : "NOT LOADED"
    check("A7 POSITIVE CONTROL — the duplication is real on both trees: an uncapped plan's usage card says only \"9 seats in use · no cap\", the plan card \"9 revenue seats in use · no seat cap on this plan\"",
      /9 seats in use · no cap/.test(usageOnly) && /9 revenue seats in use · no seat cap on this plan/.test(unpriced), { usageOnly: usageOnly.slice(0, 200) })
    const rule = ML.usageCardAddsToPlanCard
    const base = { usageReadFailed: false, metrics: [] as Array<{ metric: string }>, planChosen: true, planUnreadable: false, seatCap: null as number | null }
    check("A8 NEGATIVE (red at base: no rule — the card was always drawn) — an uncapped plan with nothing else to show draws no usage card",
      !!rule && rule(base) === false, rule ? rule(base) : absent("usageCardAddsToPlanCard"))
    check("A9 …and it IS drawn whenever it says more: a seat cap (the bar), another allowance on the plan, a failed usage read, no plan chosen, a plan that could not be read",
      !!rule && rule({ ...base, seatCap: 10 }) && rule({ ...base, metrics: [{ metric: "ai_tokens_monthly" }] }) && rule({ ...base, usageReadFailed: true }) && rule({ ...base, planChosen: false }) && rule({ ...base, planUnreadable: true })
        && rule({ ...base, metrics: [{ metric: "active_users" }] }) === false,
      rule ? [rule({ ...base, seatCap: 10 }), rule({ ...base, metrics: [{ metric: "ai_tokens_monthly" }] }), rule({ ...base, usageReadFailed: true }), rule({ ...base, planChosen: false }), rule({ ...base, planUnreadable: true })] : absent("usageCardAddsToPlanCard"))
    check("A10 NEGATIVE (red at base) — the page draws the usage card only under that rule, and reads the plan's metrics through the one entitlement list (PLAN_CARD_METRICS, lane SD)",
      /const showUsageCard = usageCardAddsToPlanCard\(/.test(pageSrc) && /\{showUsageCard && \(\s*<UsageSection/.test(pageSrc) && /PLAN_CARD_METRICS\.includes\(m\.metric\)/.test(code("lib/usage/metric-labels.ts")))
    const linked = card({ usageLink: true }), unlinked = card({ usageLink: false })
    check("A11 NEGATIVE (red at base: with the usage card gone the \"every metric\" page had no door) — the plan card carries the link when the page drew no usage card",
      /<a[^>]*href="\/dashboard\/settings\/usage"[^>]*>See every metric<\/a>/.test(linked) && !/\/dashboard\/settings\/usage/.test(unlinked), linked.match(/.{0,80}settings\/usage.{0,60}/)?.[0])

    const TRM = await load("lib/kernel/tier-role-matrix.ts")
    check("A12 POSITIVE CONTROL — the one role label map names the owner \"Broker Owner\"", TRM.userTypeLabel?.("broker_owner") === "Broker Owner", TRM.userTypeLabel?.("broker_owner"))
    check("A13 NEGATIVE (red at base: no \"Settings\" label and no role at 360/390) — the page says whose settings, as whom: \"Settings · {the viewer's role}\" above the title, from the viewer's own users row",
      /Settings · \{userTypeLabel\(profile\.user_type\)\}/.test(pageSrc) && pageSrc.indexOf("billing-eyebrow") < pageSrc.indexOf("Billing & Subscription</h1>") && /\.select\("id, user_type, brokerage_id"\)/.test(pageSrc))
  }

  // ═══ B. SUPERADMIN SUBSCRIPTIONS ══════════════════════════════════════════════════════════════════════════════════════
  section("B · superadmin-subscriptions: the scope once, the missing price once, no unsupported claim, one line for no revenue")
  {
    const calm = (s: Record<string, Row[]>) => {
      for (const r of s.subscriptions) { r.status = "active"; r.current_period_end = at(60 * 24 * 40); r.trial_end = null }
      s.billing_invoices = []
    }
    const SUBS = (await load("app/dashboard/superadmin/subscriptions/page.tsx")).default
    const as = async (w: MemClient, f: () => Promise<string>) => {
      G.__TD.mem = w; G.__TD.authUser = { id: U_SUPER, email: "staff@example.test", last_sign_in_at: new Date().toISOString() }
      try { return await f() } finally { G.__TD.authUser = null }
    }
    const unpricedHtml = await as(world(calm), () => page(SUBS, undefined))
    const unpriced = visible(unpricedHtml)
    check("B0 the console rendered (an unpriced, nothing-collected world)", /Subscriptions — every tenant/.test(unpriced), unpriced.slice(0, 300))
    const NAV = await load("app/config/navigation-config.ts")
    const chip = typeof NAV.navScopeChip === "function" ? NAV.navScopeChip({ kind: "platform" }, []) : null
    check("B1 POSITIVE CONTROL — the header chip (navScopeChip, drawn by the shell on every platform page) says \"Platform staff · all tenants\" on both trees",
      chip?.label === "Platform staff · all tenants", chip)
    check("B2 NEGATIVE (red at base: the same pill again directly under the header's) — the page does not say the scope a second time",
      !/Platform staff · all tenants/.test(unpriced), unpriced.slice(0, 200))
    // Integrator, pass 6: All brokerages carried the same pair (its h1 badge under the header chip). Read from the page's code
    // (comments blanked), so a tombstone naming the words cannot count, and a literal of the words anywhere in the page's JSX does.
    const brokeragesPage = code("app/dashboard/superadmin/brokerages/page.tsx")
    check("B2b NEGATIVE (red at base: the h1 badge \"Platform staff · all tenants\" under the header's chip) — All brokerages does not say the scope a second time",
      brokeragesPage.length > 0 && /All brokerages/.test(brokeragesPage) && !/Platform staff · all tenants|PLATFORM_SCOPE_WORDS/.test(brokeragesPage))
    check("B2b POSITIVE CONTROL — the same finder flags the base page's badge line",
      /Platform staff · all tenants|PLATFORM_SCOPE_WORDS/.test('<Badge variant="outline" className="text-[11px] font-medium">Platform staff · all tenants</Badge>'))
    check("B3 NEGATIVE (red at base: the no-price fact in the header amber line, the read, the trend paragraph and the rows) — no header \"Leaves out …\" line, no \"Plans being charged have no price on record\" in the trend",
      !/Leaves out \d+ active subscriptions? with no price on record/.test(unpriced) && !/Plans being charged have no price on record/.test(unpriced), unpriced.match(/Leaves out[^.]*\.|Plans being charged[^.]*\./g))
    check("B4 NEGATIVE (red at base: two \"Set plan prices\" controls) — one \"Set plan prices\" door (the read's); the per-row \"Set price\" links stay (test:wave159-fq7 G1)",
      count(unpricedHtml, />Set plan prices<\/a>/) === 1 && count(unpricedHtml, />Set price<\/a>/) >= 2, { plans: count(unpricedHtml, />Set plan prices<\/a>/), rows: count(unpricedHtml, />Set price<\/a>/) })
    check("B5 NEGATIVE (red at base: \"…so it is lower than what is being charged\" over $0 collected and no invoice paid) — the read claims no charge; it says what a missing price means",
      !/being charged|lower than what/.test(unpriced) && /no price on record \([^)]+\), so no monthly revenue can be calculated for (it|them)\./.test(unpriced), unpriced.match(/[^.]*no price on record[^.]*\.[^.]*\./)?.[0])
    check("B6 POSITIVE CONTROL — the missing price is still raised (test:wave159-fj G2): \"no price on record\" is on the page and nothing reads \"collecting cleanly\"",
      /no price on record/i.test(unpriced) && !/collecting cleanly/.test(unpriced))
    check("B7 NEGATIVE (red at base: a \"Revenue trend\" card with no trend — six empty months, \"not measured\") — nothing collected is one line, \"Revenue this month\", with the months named",
      /data-testid="revenue-this-month"/.test(unpricedHtml) && !/Revenue trend/.test(unpriced) && /Revenue this month \$0 ?\. No revenue was collected in the last \d+ months \([A-Z][a-z]{2} \d{4} to [A-Z][a-z]{2} \d{4}\) — no invoice was paid\./.test(unpriced),
      unpriced.match(/Revenue (this month|trend).{0,240}/)?.[0])
    const paid = world((s) => { calm(s); s.billing_invoices = [{ id: "inv-td-1", brokerage_id: BB, amount_cents: 9900, status: "paid", invoice_date: at(-60 * 24 * 3), paid_at: at(-60 * 24 * 3), created_at: at(-60 * 24 * 3) }] })
    const paidHtml = await as(paid, () => page(SUBS, undefined))
    check("B8 POSITIVE CONTROL — with money collected the \"Revenue trend\" card and its bars are drawn, and no one-line card (the finder is keyed to nothing collected)",
      /Revenue trend/.test(visible(paidHtml)) && /bg-emerald-500\/70/.test(paidHtml) && !/data-testid="revenue-this-month"/.test(paidHtml), visible(paidHtml).match(/Revenue trend.{0,200}/)?.[0])
    void BDEMO
  }

  // ═══ C. SETTINGS-USERS ════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · settings-users: deal mobility by pickers, each sentence once, plain seat words")
  {
    // C1 — the choices, read by the kernel from the source tenant only.
    const BT = await load("lib/kernel/brokerage-transfer.ts")
    check("C0 POSITIVE CONTROL — the opener the pickers feed is on both trees and its open-request statuses are the ones the picker reads",
      typeof BT.openDealMobilityCase === "function" && JSON.stringify(BT.OPEN_TRANSFER_STATUSES) === JSON.stringify(["requested", "consented", "migrating"]), BT.__err ?? BT.OPEN_TRANSFER_STATUSES)
    const seed = (): Record<string, Row[]> => ({
      agents: [{ id: A1, user_id: U_A1, brokerage_id: B1 }, { id: A2, user_id: U_A2, brokerage_id: B1 }, { id: AX, user_id: U_X, brokerage_id: B2 }],
      users: [
        { id: U_A1, brokerage_id: B1, first_name: "Jordan", last_name: "Reyes", email: "jordan@larkhaven.example" },
        { id: U_A2, brokerage_id: B1, first_name: "Priya", last_name: "Shah", email: "priya@larkhaven.example" },
        { id: U_X, brokerage_id: B2, first_name: "Other", last_name: "Tenant", email: "x@other.example" },
      ],
      transactions: [
        { id: T1, brokerage_id: B1, agent_id: A1, buyer_agent_id: null, seller_agent_id: null, status: "under_contract", property_address: "12 Harbor Way", property_city: "Port Wren", client_name: "Jane Buyer", deal_name: null, deleted_at: null },
        { id: T2, brokerage_id: B1, agent_id: A1, buyer_agent_id: null, seller_agent_id: null, status: "closed", property_address: "9 Closed Ct", property_city: "Port Wren", client_name: "Old Client", deal_name: null, deleted_at: null },
        { id: T3, brokerage_id: B1, agent_id: null, buyer_agent_id: A2, seller_agent_id: null, status: "active", property_address: null, property_city: null, client_name: "Sam Seller", deal_name: "Bayview listing", deleted_at: null },
        { id: T4, brokerage_id: B2, agent_id: AX, buyer_agent_id: null, seller_agent_id: null, status: "active", property_address: "1 Elsewhere", property_city: "Far", client_name: "Not Yours", deal_name: null, deleted_at: null },
        { id: T5, brokerage_id: B1, agent_id: A1, buyer_agent_id: null, seller_agent_id: null, status: "active", property_address: "3 Deleted Dr", property_city: "Port Wren", client_name: "Gone", deal_name: null, deleted_at: "2026-12-01T00:00:00Z" },
      ],
      brokerage_transfer_requests: [
        { id: uid(41), brokerage_id: B3, target_brokerage_id: B3, source_brokerage_id: B1, subject_user_id: U_A1, status: "requested" },
        { id: uid(42), brokerage_id: B4, target_brokerage_id: B4, source_brokerage_id: B1, subject_user_id: U_A1, status: "completed" },
        { id: uid(43), brokerage_id: B5, target_brokerage_id: B5, source_brokerage_id: B1, subject_user_id: U_A1, status: "consented" },
      ],
      user_invitations: [{ id: uid(51), brokerage_id: B6, email: "priya@larkhaven.example", status: "pending", expires_at: "2099-01-01T00:00:00Z", accepted_user_id: null }],
      brokerages: [
        { id: B1, name: "Larkhaven Realty", status: "active", deleted_at: null }, { id: B3, name: "Coastline Realty", status: "active", deleted_at: null },
        { id: B4, name: "Finished Realty", status: "active", deleted_at: null }, { id: B5, name: "Closed Doors Realty", status: "suspended", deleted_at: null },
        { id: B6, name: "Recruiting Realty", status: "active", deleted_at: null },
      ],
    })
    const choose = BT.listDealMobilityChoices
    const r = choose ? await quiet(() => choose(memSupabase(seed()), { brokerageId: B1 })) : null
    const jordan = r?.choices?.find((c: any) => c.userId === U_A1), priya = r?.choices?.find((c: any) => c.userId === U_A2)
    check("C1 NEGATIVE (red at base: no reader — the card asked for a typed \"Deal ID\" and \"account ID\") — each departing agent's OPEN deals, by address and client; closed, deleted and other tenants' deals are not offered",
      r?.ok === true && jordan?.name === "Jordan Reyes" && JSON.stringify(jordan?.deals) === JSON.stringify([{ id: T1, label: "12 Harbor Way, Port Wren — Jane Buyer" }])
        && JSON.stringify(priya?.deals) === JSON.stringify([{ id: T3, label: "Bayview listing — Sam Seller" }]) && !r.choices.some((c: any) => c.userId === U_X),
      r ?? absent("listDealMobilityChoices"))
    check("C2 NEGATIVE (red at base) — the brokerage they are joining is one with an OPEN transfer request for them (a completed request, an inactive brokerage are not offered)",
      JSON.stringify(jordan?.destinations) === JSON.stringify([{ id: B3, name: "Coastline Realty" }]), jordan?.destinations ?? absent("listDealMobilityChoices"))
    check("C3 NEGATIVE (red at base) — another brokerage's invitation of the agent's email is ITS recruiting record and is not listed to this tenant",
      r?.ok === true && Array.isArray(priya?.destinations) && priya.destinations.length === 0, priya ?? absent("listDealMobilityChoices"))
    const refused = choose ? await quiet(() => choose(memSupabase(seed(), { refuse: { transactions: "permission denied for table transactions" } }), { brokerageId: B1 })) : null
    check("C4 NEGATIVE (red at base) — a refused read refuses in words, never \"no deals\" (CLAUDE.md §3)",
      refused?.ok === false && /open deals could not be read \(permission denied/.test(refused.error ?? ""), refused ?? absent("listDealMobilityChoices"))
    const act = code("app/actions/brokerage-transfer.ts")
    const door = act.slice(act.indexOf("export async function listDealMobilityChoicesAction"), act.indexOf("export async function listDealMobilityChoicesAction") + 1800)
    check("C5 NEGATIVE (red at base: no door) — the door takes NOTHING from the caller (the tenant is the session's) and gates as the case list does: tenant admin, else own deals; the roster seat to its oversight; fail closed",
      /export async function listDealMobilityChoicesAction\(\): Promise/.test(act) && /requireCaller\(\)/.test(door) && /resolveTenantAdmin\(/.test(door) && /brokerageId: caller\.brokerageId/.test(door)
        && /c\.userId === caller\.userId/.test(door) && /resolveAgentWorkListScope\(/.test(door) && /if \(!admin\.ok\) return \{ ok: false/.test(door), door.slice(0, 300))
    const users = code("app/settings/users/page.tsx")
    check("C6 NEGATIVE (red at base) — the page reads the choices only for the whole-tenant view and hands them to the card",
      /const mobilityChoices = tenantWide \? await listDealMobilityChoicesAction\(\) : null/.test(users) && /<DealMobilityCard choices=\{mobilityChoices\} \/>/.test(users))

    // C7 — the card, rendered.
    const AD = await load("app/settings/users/brokerage-adoption-card.tsx")
    const mob = (choices: any) => AD.DealMobilityCard ? render(h(AD.DealMobilityCard, { choices })) : `NOT LOADED ${AD.__err ?? ""}`
    const one = mob({ ok: true, choices: [{ userId: U_A1, name: "Jordan Reyes", deals: [{ id: T1, label: "12 Harbor Way, Port Wren — Jane Buyer" }], destinations: [{ id: B3, name: "Coastline Realty" }] }] })
    check("C7 POSITIVE CONTROL — the card is still the departing-agent card with its \"Open the case\" action (test:wave159-fi F10's finder)",
      /A departing agent/.test(visible(one)) && /Open the case/.test(visible(one)), visible(one).slice(0, 300))
    check("C8 NEGATIVE (red at base: \"Deal ID (from the deal's page)\" and \"The new brokerage's account ID\" — two raw-id text boxes) — three pickers, by name; no id is printed or typed",
      !/Deal ID|account ID/.test(visible(one)) && !/<input[^>]*id="mob-(deal|target)"/.test(one) && /<select[^>]*id="mob-agent"/.test(one) && /<select[^>]*id="mob-deal"/.test(one) && /<select[^>]*id="mob-target"/.test(one)
        && />Jordan Reyes<\/option>/.test(one) && />12 Harbor Way, Port Wren — Jane Buyer<\/option>/.test(one) && />Coastline Realty<\/option>/.test(one) && !UUID.test(visible(one)),
      visible(one).slice(0, 500))
    const none = mob({ ok: true, choices: [{ userId: U_A2, name: "Priya Shah", deals: [{ id: T3, label: "Bayview listing — Sam Seller" }], destinations: [] }] })
    check("C9 NEGATIVE (red at base) — with no brokerage asking for the agent, the card says so and what makes one appear (no blank picker)",
      /No brokerage has sent a transfer request for Priya Shah yet/.test(visible(none)) && /<button[^>]*disabled=""[^>]*>Open the case<\/button>/.test(none), visible(none).slice(0, 500))
    const unread = mob({ ok: false, error: "permission denied for table transactions" })
    check("C10 NEGATIVE (red at base) — a refused read says so, and offers nothing to pick", /could not be read, so none are offered/.test(visible(unread)) && !/<select[^>]*id="mob-agent"/.test(unread), visible(unread).slice(0, 400))

    // C11 — the hub: each sentence once, plain seat words.
    const TRM = await load("lib/kernel/tier-role-matrix.ts")
    const UM = await load("app/settings/users/users-management-client.tsx")
    const row = (userId: string, name: string, roles: string[], seatClass: string): Row => ({ userId, name, email: `${name.split(" ")[0].toLowerCase()}@larkhaven.example`, primaryRole: roles[0], roles, state: "active", seatClass,
      countsTowardLimit: seatClass === "revenue", payer: seatClass === "revenue" ? "sponsored" : null, invite: null, deactivatedProducerStillSeated: false, locationId: null, teamId: null })
    const ledger = (rows: Row[]) => ({ ok: true, scope: "tenant", officeNames: {}, teamNames: {}, ledger: { ok: true, tier: "multi_location", rows,
      revenueSeats: rows.filter((r) => r.countsTowardLimit).length, revenueActive: rows.filter((r) => r.countsTowardLimit).length, revenueInvited: 0, sponsoredSeats: rows.filter((r) => r.countsTowardLimit).length,
      accountHolderSeats: 1, staffSeats: 0, partners: 0, notCounted: 0, extraAssignmentsAbsorbed: 0, usageAgrees: true, usage: {} } })
    const billing = { ok: true, mode: "unknown", payerName: "Larkhaven Realty", tierLabel: "Multi-Location", status: "active", renewsOn: "2027-01-01T00:00:00Z", cancelAt: null, seatPackages: 0, extraSeats: 0,
      packageSize: null, packagePriceCents: null, packagesOnSale: false, seatLimit: null, seatsInUse: 9, capCents: null, canSetCap: true, invoices: [], receipts: [] }
    const board = (roles: string[]) => ({ ok: true, aggregate: false, offices: [], teams: [], roles: roles.map((role) => ({ role, eligible: [], holders: [] })) })
    const invite = { callerRole: "broker_owner", brokerageId: B1, tier: "multi_location", storableUserTypes: ["agent", "broker_owner", "transaction_coordinator", "compliance_officer", "broker_admin"] }
    const hub = (rows: Row[], roles: string[]) => UM.BusinessAdminHub
      ? render(h(UM.BusinessAdminHub, { ledger: ledger(rows), billing, board: board(roles), viewerId: U_OWN, tenantName: "Larkhaven Realty", notCountedIds: [], invite }))
      : `NOT LOADED ${UM.__err ?? ""}`
    const sparseRows = [row(U_OWN, "Olivia Grant", ["broker_owner"], "account"), row(U_A1, "Jordan Reyes", ["agent"], "revenue")]
    const three = hub(sparseRows, ["broker_admin", "transaction_coordinator", "compliance_officer"])
    const threeV = visible(three)
    check("C11 NEGATIVE (red at base: three role cards each repeated \"Nobody holds this role yet — invite one with Invite someone at the top of this page, or change a person's role in People and seats\") — said once, above the cards",
      count(threeV, /invite one with Invite someone/) === 0 && count(three, /data-testid="roles-nobody-holds"/) === 1 && count(threeV, /Nobody holds this role yet\./) === 3
        && threeV.includes(`Nobody holds ${["broker_admin", "transaction_coordinator", "compliance_officer"].map((t) => TRM.userTypeLabel(t)).join(", ").replace(/, ([^,]*)$/, " and $1")} yet — invite them with Invite someone`), threeV.match(/Nobody holds[^.]*\./g))
    const oneRole = visible(hub(sparseRows, ["broker_admin"]))
    check("C12 POSITIVE CONTROL — one empty role keeps its full sentence (test:wave159-sd G1/G2's finder): \"change a person's role in People and seats\"",
      /Nobody holds this role yet — invite one with Invite someone at the top of this page, or change a person's role in People and seats\./.test(oneRole), oneRole.match(/Nobody holds[^.]*\./g))
    check("C13 NEGATIVE (red at base: two identical \"Invite someone\" buttons on the empty state) — one, in the \"Add your team\" banner",
      count(threeV, /Invite someone(?! at| with)/) === 1 && /Add your team Invite agents, a transaction coordinator or a compliance officer/.test(threeV), { invites: count(threeV, /Invite someone(?! at| with)/) })
    check("C14 NEGATIVE (red at base: \"Only producing agents use a revenue seat\" over the owner's \"Revenue seat · account holder\") — the banner says who uses one",
      /Producing agents and account holders use a revenue seat\./.test(threeV) && !/Only producing agents use a revenue seat/.test(threeV))
    check("C15 NEGATIVE (red at base: \"9 (custom)\") — an uncapped plan reads in the one spelling the billing card uses", /Revenue seats in use 9 · no seat cap on this plan/.test(threeV) && !/\(custom\)/.test(threeV),
      threeV.match(/Revenue seats in use [^A-Z]{0,60}/)?.[0])
    check("C16 NEGATIVE (red at base: the cap box read \"No cap\" under \"purchases are refused until a cap is set\") — the placeholder asks for a cap",
      /placeholder="Set a cap, e\.g\. 500"/.test(three) && !/placeholder="No cap"/.test(three), three.match(/placeholder="[^"]*"/g))
    const um = code("app/settings/users/users-management-client.tsx")
    check("C17 NEGATIVE (red at base: at 1280 \"Change role\" and \"Remove access\" stacked) — the row's actions stay on one line at lg",
      /className="flex flex-wrap items-center gap-2 lg:flex-nowrap lg:justify-end"/.test(um) && /<TableCell className="w-px whitespace-nowrap align-top text-right">\{actions\(r\)\}<\/TableCell>/.test(um))
  }

  // ═══ D. WEBSITE-SETTINGS ══════════════════════════════════════════════════════════════════════════════════════════════
  section("D · website-settings: the form shows what the website renders, and a save reaches the website")
  {
    const BF = await load("app/components/settings/BrandingForm.tsx")
    const form = (props: any) => BF.BrandingForm ? render(h(BF.BrandingForm, props)) : `NOT LOADED ${BF.__err ?? ""}`
    const hexOf = (html: string, label: string) => html.match(new RegExp(`<input(?=[^>]*aria-label="${label}")[^>]*value="([^"]*)"`))?.[1] ?? html.match(new RegExp(`<input(?=[^>]*value="([^"]*)")[^>]*aria-label="${label}"`))?.[1] ?? null
    const teal = form({ initialData: { id: "gs-1", primary_color: null, secondary_color: null, font_family: "Inter", app_logo_url: null }, site: { storedColor: "#1F4E5F", logoUrl: null, name: "Larkhaven Realty" } })
    check("D1 NEGATIVE (red at base: \"#3B82F6\" and \"#10B981\" — form defaults no record held — while the website was the tenant's #1F4E5F) — the primary is the website's own color; no invented secondary",
      hexOf(teal, "Primary color hex value") === "#1F4E5F" && hexOf(teal, "Secondary color hex value") === "" && !/#3B82F6|#10B981/i.test(teal), { primary: hexOf(teal, "Primary color hex value"), secondary: hexOf(teal, "Secondary color hex value") })
    check("D2 NEGATIVE (red at base: no preview — the right half of the card blank at 1440) — a live preview of the website's header in the brand color, with the tenant's name",
      /data-testid="brand-preview"/.test(teal) && /background-color:#1F4E5F/i.test(teal) && /Your website's header Larkhaven Realty/.test(visible(teal)) && /lg:grid-cols-\[minmax\(0,1fr\)_minmax\(0,24rem\)\]/.test(teal),
      visible(teal).match(/Your website's header.{0,120}/)?.[0])
    const unset = form({ initialData: { id: "gs-1", primary_color: "#3B82F6", secondary_color: "#10B981" }, site: { storedColor: null, logoUrl: null, name: "Larkhaven Realty" } })
    check("D3 NEGATIVE (red at base) — a website with no stored color: the field is empty and the form says which color the website uses meanwhile (#0F172A, the website's own default)",
      hexOf(unset, "Primary color hex value") === "" && /Not set — your website currently uses #0F172A, the default\./.test(visible(unset)), visible(unset).match(/Not set[^.]*\./)?.[0])
    const PB = await load("lib/platform/product-brand.ts")
    const site = raw("app/site/[slug]/page.tsx")
    // PIN MOVED, ASSERTION KEPT (integrator, pass 6): the website wrote this rule inline, and so did its lead-magnet and event pages
    // and the agent profile (which painted any stored string). They now all call siteBrandColor, which D5 judges; this control
    // accepts the rule in either home — inline (the base tree) or the one helper (this tree) — and still requires the default.
    const INLINE_RULE = /\/\^#\[0-9a-fA-F\]\{6\}\$\/\.test\(b\.primary_color \?\? ""\) \? \(b\.primary_color as string\) : "#0F172A"/
    check("D4 POSITIVE CONTROL — the website's own rule is a #rrggbb brokerages.primary_color, else #0F172A (app/site/[slug] on both trees, inline at base, siteBrandColor here), and that default is the platform's mark color",
      (INLINE_RULE.test(site) || /const primary = siteBrandColor\(b\.primary_color\)\.color/.test(site)) && PB.safeBrandColor?.(null) === "#0F172A",
      { site: site.match(/const primary = .*$/m)?.[0], mark: PB.safeBrandColor?.(null) })
    const brandHomes = ["app/site/[slug]/page.tsx", "app/site/[slug]/lm/[formSlug]/page.tsx", "app/site/[slug]/events/[eventId]/page.tsx", "app/p/[agentSlug]/page.tsx"]
    const inlineBrand = brandHomes.filter((p) => /"#0[fF]172[aA]"/.test(code(p)) || !/siteBrandColor\(/.test(code(p)))
    check("D4b NEGATIVE (red at base: four public pages each wrote the default navy, and the agent profile painted any stored string) — every public page reads its brand color through siteBrandColor, none restates the default",
      inlineBrand.length === 0, inlineBrand)
    check("D4b POSITIVE CONTROL — the same finder flags the base agent profile's line", /"#0[fF]172[aA]"/.test('primaryColor: brokerage?.primary_color ?? "#0f172a",'))
    const sbc = PB.siteBrandColor
    check("D5 NEGATIVE (red at base: no shared rule) — siteBrandColor follows it: #rrggbb is the tenant's, anything else is the default and \"not set\"",
      !!sbc && sbc("#1F4E5F").color === "#1F4E5F" && sbc("#1F4E5F").isSet && sbc("teal").color === "#0F172A" && !sbc("teal").isSet && !sbc(null).isSet && !sbc("#123").isSet,
      sbc ? [sbc("#1F4E5F"), sbc("teal"), sbc(null)] : absent("siteBrandColor"))
    const saved = form({ initialData: { id: "gs-1", primary_color: "#123456", secondary_color: "#654321" }, site: null })
    check("D6 POSITIVE CONTROL — when the website's brand cannot be read, the saved settings values still show (on both trees)",
      hexOf(saved, "Primary color hex value") === "#123456" && hexOf(saved, "Secondary color hex value") === "#654321", { p: hexOf(saved, "Primary color hex value"), s: hexOf(saved, "Secondary color hex value") })
    check("D7 …and the form does not claim it is the website's color", /Your website's current color could not be read\./.test(visible(saved)), visible(saved).match(/[^.]*could not be read[^.]*\./)?.[0])

    // D8 — a branding save reaches the website: the kernel writer carries the color and logo onto the brokerage row.
    const GS = await load("lib/kernel/global-settings.ts")
    const gsSeed = (): Record<string, Row[]> => ({
      users: [{ id: U_OWN, brokerage_id: B1, user_type: "broker_owner", platform_role: null }],
      global_settings: [{ id: "gs-1", brokerage_id: B1, app_name: "Larkhaven Realty", primary_color: "#3B82F6", app_logo_url: null }, { id: "gs-2", brokerage_id: B2, app_name: "Other", primary_color: "#222222", app_logo_url: null }],
      brokerages: [{ id: B1, name: "Larkhaven Realty", primary_color: "#1F4E5F", logo_url: null }, { id: B2, name: "Other", primary_color: "#3B5B4A", logo_url: null }],
    })
    const run = async (seedRows: Record<string, Row[]>, updates: Row) => {
      const w = memSupabase(seedRows, { stampCreatedAt: true }); G.__TD.mem = w
      const out = GS.updateGlobalSettings ? await quiet(() => GS.updateGlobalSettings({ userId: U_OWN, db: w, updates })) : { __threw: absent("updateGlobalSettings") }
      return { w, out, b1: w.tables.brokerages?.find((b: Row) => b.id === B1), b2: w.tables.brokerages?.find((b: Row) => b.id === B2) }
    }
    const saveBrand = await run(gsSeed(), { primary_color: "#0A2540", app_logo_url: "https://cdn.example.test/lark.png", font_family: "Inter" })
    check("D8 NEGATIVE (red at base: the form saved to global_settings and the website, which reads brokerages, never changed — \"The branding you save here updates it\" was false) — the save reaches the website's row, for this tenant only",
      !saveBrand.out?.__threw && saveBrand.b1?.primary_color === "#0A2540" && saveBrand.b1?.logo_url === "https://cdn.example.test/lark.png" && saveBrand.b2?.primary_color === "#3B5B4A",
      { out: saveBrand.out, b1: saveBrand.b1, b2: saveBrand.b2 })
    const general = await run(gsSeed(), { timezone: "America/New_York" })
    check("D9 POSITIVE CONTROL — a save that names no brand field (the general and notification forms) leaves the website's row alone, on both trees",
      !general.out?.__threw && general.b1?.primary_color === "#1F4E5F" && general.b1?.logo_url === null, { out: general.out, b1: general.b1 })
    const odd = await run(gsSeed(), { primary_color: "rgb(1,2,3)" })
    check("D10 a color the website would ignore (not #rrggbb) is not carried onto its row", odd.b1?.primary_color === "#1F4E5F", odd.b1)
    const gone = gsSeed(); gone.brokerages = gone.brokerages.filter((b) => b.id !== B1)
    const lost = await run(gone, { primary_color: "#0A2540" })
    check("D11 NEGATIVE (red at base) — a website write that matched no row is refused, never reported as saved (CLAUDE.md §3: .select() and count)",
      !!lost.out?.__threw && /brokerage record was not found/.test(lost.out.__threw), lost.out)
    const bf = code("app/components/settings/BrandingForm.tsx")
    check("D12 NEGATIVE (red at base: an empty field saved as \"#000000\" through sanitizeCssColor) — an empty or malformed color is never sent; a malformed one is refused in words",
      /\.\.\.\(formData\.primary_color \? \{ primary_color: formData\.primary_color \} : \{\}\)/.test(bf) && /enter a color as #RRGGBB, or leave it empty\./.test(bf))
    const psl = code("app/actions/settings/public-site-links.ts")
    const pg = code("app/settings/branding/page.tsx")
    check("D13 NEGATIVE (red at base) — the page reads the website's brand from the columns the website reads, and hands it to the form",
      /\.select\("slug, name, primary_color, logo_url"\)/.test(psl) && /links\.siteBrand = \{ storedColor:/.test(psl) && /<BrandingForm initialData=\{settings\} site=\{site\} \/>/.test(pg))
    check("D14 NEGATIVE (red at base: the missing texting items sat at the very bottom of the page) — \"N items needed for texting\" under the intro, to the registration form",
      /href="#business-registration"/.test(pg) && /pluralize\(textingMissing, 'item'\)\} needed for texting/.test(pg) && /registration\.view\.missing\.length/.test(pg) && /id="business-registration"/.test(code("app/components/settings/BusinessRegistrationCard.tsx")))
    const yw = code("app/components/settings/YourWebsiteCard.tsx")
    check("D15 POSITIVE CONTROL — the domain card still says why Connect is disabled (test:wave159-sd H3)", /Enter a domain to connect\./.test(yw))
    check("D16 NEGATIVE (red at base: the domain warning and helper text at 11px) — no 11px text in the website card",
      count(yw, /text-\[11px\]/) === 0 && /text-sm text-amber-700 bg-amber-50/.test(yw), count(yw, /text-\[11px\]/))
    check("D17 NEGATIVE (red at base) — the card's claim is now what the writer does: the brand color and logo saved below are what the website shows",
      /The brand color and logo you save\s+below are what it shows\./.test(yw) && !/The branding you save\s+here updates it/.test(yw))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_TD_PASS" : "WAVE159_TD_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (360/390/1280/1440), wrapping and the stacking of")
  console.log("  the price line and the row actions are judged from the classes that decide them (A6, C17), not measured; effects do not")
  console.log("  run (the branding page and the website card load in effects, so D13/D14/D16 read comment-blanked source); the tenant")
  console.log("  billing page and the users page are server pages read from source (A1, A10, A13, C6), their pieces rendered; the")
  console.log("  online-payment-ON branch of the plan card is judged through portalCanOpen (A2), not rendered (the key is read once at")
  console.log("  module load); the in-memory database stands in for PostgREST (no RLS, no embeds).")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_TD_FAIL`); process.exit(1) })
