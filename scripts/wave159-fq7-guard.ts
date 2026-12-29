/**
 * WAVE 159 ROUND QZ — SCREEN LANE FQ7 GUARD: three billing surfaces speak ONE billing vocabulary and lead with the plan.
 *
 * From the independent reviewers' scores of the running app (scores-after/score-S5.md — settings-billing, admin-billing,
 * superadmin-subscriptions). The same tenant read "Custom pricing" on its own billing page and "No price on record" on the
 * platform console; "Trial" / "In trial" / "On trial"; "producers seated" beside "revenue seats"; a DISABLED "Change plan" as the
 * page's main action; an empty bar for an unlimited plan; "No invoices found for this period." with no period chosen; a menu with
 * no Billing entry; the plan as the 4th card under a destructive "Stop sponsoring this team…"; and a console that named a
 * missing price with no control to set it, over a chart of six flat $0 bars.
 *
 *   A. WORDS        the ONE vocabulary (lib/billing/plan-catalog.ts, lib/kernel/tier-role-matrix.ts revenueSeatWords) — pure.
 *   B. TENANT CARD  /settings/billing's plan card: the price on record or "No price on record — contact support", the status in
 *                   the shared words, the action that works when payment is off, Cancel as the quiet way out.
 *   C. USAGE        an unlimited plan draws no bar and says "no cap".
 *   D. INVOICES     an empty history says why and when the first one comes.
 *   E. MENU         the settings menu has Billing, lit on its page.
 *   F. ADMIN        Business administration's billing: the plan card first, with renewal, revenue seats and price; one billing
 *                   button; vendor earnings in plain words; the seat card's term and controls.
 *   G. CONSOLE      the subscriptions console: the scope chip, a door to set a missing price, the empty states on one line, no
 *                   chart of nothing.
 *
 * Every NEGATIVE is red at base-qz2 and every positive control proves the finder still sees what it looks for.
 * Run:          NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-fq7-guard.ts
 * At base:      W159FQ7_ROOT=<base worktree> npx tsx scripts/wave159-fq7-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FQ7_PASS | WAVE159_FQ7_FAIL · BLIND SPOTS
 * Writes nothing. No live database, no provider, no model, no network.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { blankComments } from "./strip-comments"
import { join } from "node:path"
import { type MemClient, type Row } from "./in-memory-supabase"
import { world, id, at, BA, BB, BDEMO, U_OWN, U_AG1, U_SUPER } from "./wave159-qp-world"

const ROOT = process.env.W159FQ7_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const logged: string[] = []
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = (...a: unknown[]) => { logged.push(a.map(String).join(" ")) }; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x) } } finally { console.error = e; console.warn = w; console.log = l }
}

// ── seams (installed BEFORE any product module loads) ───────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__FQ7 = { React: null as any, mem: null as MemClient | null, authUser: null as any, pathname: "/", auth: null as any, officeView: null as any, billingView: null as any }
const S = "globalThis.__FQ7"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.authUser }, error: null }) }, from: (t) => ${S}.mem.from(t) } }; export async function createServerClient(){ return (await createClient()) }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-fq7-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return ${S}.pathname } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam: no model call in this proof") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
  "@/lib/teams/team-scope": `export async function leadsAgentsTeam(){ return { ok: true, leads: false, ledTeamId: null } }`,
}
/** Stubs that apply only to ONE importer — the component or page under test — so every other module keeps its real import. */
const SCOPED: Array<{ parent: RegExp; spec: string; code: string }> = [
  // The settings menu reads the signed-in seat from useAuth; the guard hands it one (the roles a broker owner or an agent holds).
  { parent: /app\/components\/settings\/SettingsSidebar\.tsx$/, spec: "@/lib/auth/useAuth", code: `export function useAuth(){ return ${S}.auth }` },
  // Business administration's billing page: the ONE billing reader and the office view are fixtures here (their own guards
  // drive them — test:wave159-fj, the 159A1 office proofs); this guard judges what the PAGE does with them.
  { parent: /app\/dashboard\/admin\/billing\/page\.tsx$/, spec: "@/app/actions/billing",
    code: `export async function getOfficeBillingViewAction(){ return ${S}.officeView } export async function getBillingAdminAction(){ return ${S}.billingView }` },
]
/** The server actions this guard DRIVES for real; every other app/actions module is a stub of its exports (a client component
 *  imports actions it only calls on a click). */
const DRIVE = ["app/actions/superadmin/subscription-oversight.ts"].map((p) => pathToFileURL(join(ROOT, p)).href)
const ACTIONS_DIR = pathToFileURL(join(ROOT, "app/actions/")).href
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    const parent = decodeURIComponent(String(ctx?.parentURL ?? "")).split("?")[0]
    for (const s of SCOPED) if (s.spec === spec && s.parent.test(parent)) return { url: dataUrl(s.code), shortCircuit: true }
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
delete process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY
const load = async (p: string, query = ""): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href + query) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const call = async (f: any, ...a: any[]): Promise<any> => (f ? quiet(() => f(...a)) : { absent: true })
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

/** Sign a person in (the cookie client's auth user) on world `w` for the length of `f`. */
async function as<R>(w: MemClient, uid: string | null, f: () => Promise<R>): Promise<R> {
  const prev = { mem: G.__FQ7.mem, authUser: G.__FQ7.authUser }
  G.__FQ7.mem = w
  G.__FQ7.authUser = uid ? { id: uid, email: `seat-${uid.slice(-2)}@example.test`, last_sign_in_at: new Date().toISOString() } : null
  try { return await f() } finally { G.__FQ7.mem = prev.mem; G.__FQ7.authUser = prev.authUser }
}
async function main() {
  console.log(`WAVE 159 ROUND QZ — SCREEN LANE FQ7 GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FQ7.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }
  const page = async (f: any, props: any): Promise<string> => {
    if (!f) return "NOT LOADED"
    const el = await quiet(() => f(props))
    if (el && typeof el === "object" && "__threw" in (el as any)) return `THREW ${(el as any).__threw}`
    return render(h("main", null, el as any))
  }
  const later = new Date(Date.now() + 20 * 86_400_000).toISOString()

  // ═══ A. WORDS ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("A · one vocabulary for price, status and seats")
  {
    const PC = await load("lib/billing/plan-catalog.ts")
    const TRM = await load("lib/kernel/tier-role-matrix.ts")
    const pw = fn(PC, "planPriceWords"), sw = fn(PC, "subscriptionStatusWords"), mp = fn(PC, "monthlyPriceOnRecord"), ni = fn(PC, "noInvoicesYetWords")
    const rs = fn(TRM, "revenueSeatWords")
    check("A1 NEGATIVE (red at base: no shared price words — one page said \"Custom pricing\", another \"No price on record\") — no price is SAID, a quoted plan with no amount says so too, a price reads per month",
      !!pw && pw(null) === "No price on record" && pw(0) === "No price on record" && pw(null, { customPriced: true }) === "No price on record" && pw(29900) === "$299/month" && pw(4950) === "$49.50/month",
      pw ? [pw(null), pw(0), pw(null, { customPriced: true }), pw(29900), pw(4950)] : absent("planPriceWords"))
    check("A1 POSITIVE CONTROL — a quoted plan WITH an amount on record still shows no catalogue figure (the finder tells the two apart)",
      !!pw && pw(199900, { customPriced: true }) === "Custom pricing", pw ? pw(199900, { customPriced: true }) : absent("planPriceWords"))
    check("A2 NEGATIVE (red at base: \"Trial\", \"In trial\" and \"On trial\" for one status) — one set of status words; no row reads as a status it is not",
      !!sw && sw("trialing") === "On trial" && sw("past_due") === "Payment past due" && sw("canceled") === "Cancelled" && sw(null) === "No subscription" && sw("bogus") === "Status not recognized",
      sw ? [sw("trialing"), sw("past_due"), sw("canceled"), sw(null), sw("bogus")] : absent("subscriptionStatusWords"))
    check("A3 NEGATIVE (red at base: the sentence lived inline in one card) — revenue seats in one sentence: capped, unlimited, and not yet counted",
      !!rs && rs(true, 10, 9) === "9 of 10 revenue seats in use" && rs(true, null, 9) === "9 revenue seats in use · no seat cap on this plan" && /not counted yet/.test(rs(true, 10, null)),
      rs ? [rs(true, 10, 9), rs(true, null, 9), rs(true, 10, null)] : absent("revenueSeatWords"))
    check("A3 POSITIVE CONTROL — no plan never borrows \"Unlimited\" (the absent entitlement is not the largest one)",
      !!rs && !/unlimited|no seat cap/i.test(rs(false, null, 9)), rs ? rs(false, null, 9) : absent("revenueSeatWords"))
    const tiers = [{ id: "t-team", tier_name: "team", monthly_price_cents: 9900 }, { id: "t-multi", tier_name: "multi_location", monthly_price_cents: 0 }]
    check("A4 NEGATIVE (red at base: no shared rule) — the price on record: the subscription's catalogue row first, else the plan's; an unset 0 is no price",
      !!mp && mp(tiers, { tierId: "t-team", planTier: "multi_location" }) === 9900 && mp(tiers, { tierId: null, planTier: "multi_location" }) === null && mp(tiers, { tierId: null, planTier: "team" }) === 9900,
      mp ? [mp(tiers, { tierId: "t-team", planTier: "multi_location" }), mp(tiers, { planTier: "multi_location" }), mp(tiers, { planTier: "team" })] : absent("monthlyPriceOnRecord"))
    check("A5 NEGATIVE (red at base: \"No invoices found for this period.\") — an empty history says when the first invoice comes",
      !!ni && /first one is issued when your plan renews on /.test(ni({ renewsOn: later, status: "active" })) && /when your trial ends/.test(ni({ status: "trialing" })) && /when you choose a plan/.test(ni({ planChosen: false })),
      ni ? [ni({ renewsOn: later, status: "active" }), ni({ status: "trialing" }), ni({ planChosen: false })] : absent("noInvoicesYetWords"))
  }

  // ═══ B. TENANT CARD ═══════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · /settings/billing's plan card")
  const PCARD = await load("app/settings/billing/current-plan-card.tsx")
  const facts = { label: "Multi-Location", tierKey: "multi_location", status: "active", renewsOn: later, cancelAt: null, seatsInUse: 9, seatLimit: null }
  const sub = { id: "sub-fq7-1", status: "active", current_period_end: later, subscription_tiers: null }
  const cardHtml = (props: any) => PCARD.CurrentPlanCard ? render(h(PCARD.CurrentPlanCard, { tier: null, tiers: [], brokerageId: BA, subscription: sub, ...props })) : "NOT LOADED"
  {
    const unpriced = visible(cardHtml({ plan: { ...facts, monthlyPriceCents: null } }))
    check("B1 NEGATIVE (red at base: \"Custom pricing\" for a plan whose records hold no price — the platform said \"No price on record\") — the card says no price is on record and where to ask",
      /No price on record — contact support/.test(unpriced) && !/Custom pricing/.test(unpriced) && /9 revenue seats in use · no seat cap on this plan/.test(unpriced), unpriced.slice(0, 500))
    const priced = visible(cardHtml({ plan: { ...facts, label: "Team", tierKey: "team", monthlyPriceCents: 29900, seatLimit: 10 } }))
    check("B1 POSITIVE CONTROL — with a price on record the card prints it, per month, and the seat count against the cap",
      /\$299(\.00)? ?\/ ?month/.test(priced) && !/No price on record/.test(priced) && /9 of 10 revenue seats in use/.test(priced), priced.slice(0, 500))
    const html = cardHtml({ plan: facts })
    const v = visible(html)
    const disabledMain = /<button[^>]*disabled[^>]*>\s*Change plan\s*<\/button>/.test(html)
    check("B2 NEGATIVE (red at base: a DISABLED \"Change plan\" was the main action; \"Online payment is not set up in this environment\") — with payment off, the action is the one that works, to the support desk, and the note speaks to the customer",
      !disabledMain && /<a[^>]*href="\/support"[^>]*>Contact us to change your plan<\/a>/.test(html) && /Online payment isn't switched on for your account yet/.test(v) && !/in this environment/.test(v), v.slice(0, 600))
    const cancelAt = v.indexOf("Cancel subscription"), noteAt = v.indexOf("switched on")
    check("B3 NEGATIVE (red at base: an outline \"Cancel subscription\" button beside \"Change plan\") — Cancel is the quiet way out under the card: a link-styled control after the note, still a touch target",
      cancelAt > noteAt && noteAt > 0 && /<button[^>]*class="[^"]*min-h-touch[^"]*text-muted-foreground[^"]*"[^>]*>Cancel subscription<\/button>/.test(html), { cancelAt, noteAt })
    const noSub = visible(cardHtml({ subscription: null, plan: facts }))
    check("B3 POSITIVE CONTROL — Cancel is offered over a subscription row only (the finder sees it with one, not without)", cancelAt > 0 && !/Cancel subscription/.test(noSub))
    const trial = visible(cardHtml({ plan: { ...facts, status: "trialing" } }))
    check("B4 NEGATIVE (red at base: the badge read \"Trial\") — the status reads in the shared words", /On trial/.test(trial) && !/\bTrial\b(?! ends)/.test(trial.replace(/On trial/g, "")), trial.slice(0, 300))
  }

  // ═══ C. USAGE ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("C · an unlimited plan draws no bar")
  {
    const US = await load("app/settings/billing/usage-section.tsx")
    const usage = (maxAgents: number | null) => US.UsageSection ? render(h(US.UsageSection, { overview: { metrics: [] }, error: null, maxAgents, hasTier: true, seatsInUse: 9 })) : "NOT LOADED"
    const unl = usage(null), capped = usage(10)
    const bar = /role="progressbar"/
    check("C1 NEGATIVE (red at base: an EMPTY bar under an unlimited plan read as \"0% used\") — no bar, and the words say \"9 seats in use · no cap\"",
      !bar.test(unl) && /9 seats in use · no cap/.test(visible(unl)), visible(unl).slice(0, 300))
    check("C1 POSITIVE CONTROL — a capped plan still draws its bar (the finder sees one) and reads 9 / 10", bar.test(capped) && /9 \/ 10/.test(visible(capped)), visible(capped).slice(0, 300))
  }

  // ═══ D. INVOICES ══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("D · an empty invoice history says why")
  {
    const IT = await load("app/settings/billing/invoice-history-table.tsx")
    const empty = visible(IT.InvoiceHistoryTable ? render(h(IT.InvoiceHistoryTable, { invoices: [], emptyWords: "No invoices yet — your first one is issued when your plan renews on Jan 5, 2027." })) : "NOT LOADED")
    check("D1 NEGATIVE (red at base: \"No invoices found for this period.\" with no period chosen) — the page's own sentence: none yet, and when the first comes",
      /your first one is issued when your plan renews on Jan 5, 2027/.test(empty) && !/found for this period/.test(empty), empty.slice(0, 300))
    const one = visible(IT.InvoiceHistoryTable ? render(h(IT.InvoiceHistoryTable, { invoices: [{ id: "i1", invoice_date: later, amount_cents: 29900, status: "paid", pdf_url: null }] })) : "NOT LOADED")
    check("D1 POSITIVE CONTROL — with an invoice the list shows it, not the empty sentence", /\$299\.00/.test(one) && !/No invoices/.test(one), one.slice(0, 300))
    const PG = readFileSync(join(ROOT, "app/settings/billing/page.tsx"), "utf8")
    check("D2 the billing page hands the list the shared sentence (noInvoicesYetWords, from the plan the billing reader reports)", /emptyWords=\{noInvoicesYetWords\(/.test(PG))
  }

  // ═══ E. MENU ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("E · the settings menu has Billing, lit on its page")
  {
    const SB = await load("app/components/settings/SettingsSidebar.tsx")
    const menu = (roles: string[], path: string) => {
      G.__FQ7.auth = { user: { id: U_OWN }, userContext: { roles, platformRole: null }, loading: false }
      G.__FQ7.pathname = path
      return SB.SettingsSidebar ? render(h(SB.SettingsSidebar)) : "NOT LOADED"
    }
    const owner = menu(["broker_owner"], "/settings/billing")
    const lit = owner.match(/<a[^>]*aria-current="page"[^>]*href="\/settings\/billing"|<a[^>]*href="\/settings\/billing"[^>]*aria-current="page"/g) ?? []
    check("E1 NEGATIVE (red at base: no Billing entry — on /settings/billing nothing in the menu was lit) — Billing is listed and lit, in the phone strip and the rail",
      lit.length === 2, { lit: lit.length, hasBilling: /href="\/settings\/billing"/.test(owner) })
    const agent = menu(["agent"], "/settings/general")
    check("E1 POSITIVE CONTROL — an agent's menu has no Billing (the brokerage-wide section stays admin-only) and still lists the personal sections",
      !/href="\/settings\/billing"/.test(agent) && /href="\/settings\/general"/.test(agent))
    const sub = menu(["broker_owner"], "/settings/billing/history")
    check("E2 a page under a section lights the section; the Settings home lights only on itself",
      /href="\/settings\/billing"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/settings\/billing"/.test(sub) && !/href="\/settings"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/settings"[ >]/.test(sub))
    const strip = owner.match(/<nav aria-label="Settings sections"[\s\S]*?<\/nav>/)?.[0] ?? ""
    check("E3 NEGATIVE (red at base: 28px chips cut mid-word at the 360 edge, no sign the strip scrolls) — the phone strip's chips are touch targets and its edge fades",
      /min-h-touch/.test(strip) && /mask-image/.test(strip), strip.slice(0, 300))
  }

  // ═══ F. ADMIN ═════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("F · Business administration's billing: the plan first")
  {
    const STC = await load("app/components/features/admin/subscription-tier-card.tsx")
    const tfacts = { tierKey: "multi_location", renewsOn: later, cancelAt: null, seatsInUse: 9, seatLimit: null, monthlyPriceCents: null }
    const tenant = visible(STC.SubscriptionTierCard ? render(h(STC.SubscriptionTierCard, { brokerageId: BA, tierName: "Multi-Location", status: "active", facts: tfacts })) : "NOT LOADED")
    check("F1 NEGATIVE (red at base: \"Subscription plan · Multi-Location · Active\" — no price, no renewal date, and a second \"Manage subscription\" button) — \"Your plan\" with renewal, revenue seats and price; a plain link to the plan page",
      /Your plan/.test(tenant) && /Renews/.test(tenant) && /9 revenue seats in use · no seat cap on this plan/.test(tenant) && /No price on record — contact support/.test(tenant) && !/Manage subscription/.test(tenant) && /Plan details, invoices and plan changes/.test(tenant), tenant.slice(0, 500))
    const staff = visible(STC.SubscriptionTierCard ? render(h(STC.SubscriptionTierCard, { brokerageId: BA, tierName: "Multi-Location", status: "active", platformControls: true })) : "NOT LOADED")
    check("F1 POSITIVE CONTROL — a platform viewer inspecting a tenant gets no fact lines (never another tenant's facts) and keeps Cancel",
      !/Renews|revenue seats/.test(staff) && /Cancel subscription/.test(staff), staff.slice(0, 300))

    const ADMIN = (await load("app/dashboard/admin/billing/page.tsx")).default
    G.__FQ7.officeView = { ok: true, scope: "tenant", sponsorRecorded: true, offices: [{ id: "o1", name: "Pace office", activeAgents: 4, seatCap: null, vendorEarnings: { vendors: 0, net: 0, pending: 0, available: 0, paidOut: 0 } }],
      tenantVendorAggregate: { vendors: 3, gross: 0, net: 0, unsponsoredVendors: 3 } }
    G.__FQ7.billingView = { ok: true, tier: "multi_location", tierLabel: "Multi-Location", status: "active", renewsOn: later, cancelAt: null, seatsInUse: 9, seatLimit: null, monthlyPriceCents: null }
    const adminPage = visible(await as(world(), U_OWN, () => page(ADMIN, { searchParams: Promise.resolve({}) })))
    const planAt = adminPage.indexOf("Your plan"), officesAt = adminPage.indexOf("Offices")
    check("F2 NEGATIVE (red at base: the plan was the 4th card, after the sponsor and office cards) — the page opens on the plan, before the offices",
      planAt > 0 && officesAt > planAt && /9 revenue seats in use/.test(adminPage), { planAt, officesAt, head: adminPage.slice(0, 400) })
    check("F2 POSITIVE CONTROL — the offices card is still on the page (the order check is not passing on an absent card)", officesAt > 0)
    check("F3 NEGATIVE (red at base: \"3 vendors: earned $0.00 gross, $0.00 net — … (shown here only)\") — vendor earnings say what they are, in words",
      /The 3 vendors this account sponsors have earned nothing yet/.test(adminPage) && !/\$0\.00 gross/.test(adminPage) && /counted here and in no office above/.test(adminPage), adminPage.slice(adminPage.indexOf("Vendor"), adminPage.indexOf("Vendor") + 300))
    // Pin updated (wave 159 round QZ, lane SD): "What your plan includes" now reads plan_limits and says what is on record (this
    // world holds none: "No allowances are on record for the Multi-Location plan yet"). Same rule — the plan's words keep their spaces.
    check("F4 the plan's words carry their spaces (\"the Multi-Location plan\" — the reviewer read \"Multi-Locationplan's\")",
      /the Multi-Location plan|The Multi-Location plan/.test(adminPage) && !/Locationplan/.test(adminPage))
    const src = blankComments(readFileSync(join(ROOT, "app/dashboard/admin/billing/page.tsx"), "utf8"))
    check("F5 NEGATIVE (red at base: the right rail held one short card above ~1,000px of blank at 1440) — \"What your plan includes\" sits in the right rail",
      src.indexOf("What your plan includes") > src.indexOf("<OverageCalculator") - 2000 && src.indexOf("What your plan includes") > src.indexOf("lg:col-span-2") && src.lastIndexOf("</div>", src.indexOf("What your plan includes")) > src.indexOf("<FeatureEntitlementList"),
      { includes: src.indexOf("What your plan includes"), overage: src.indexOf("<OverageCalculator"), list: src.indexOf("<FeatureEntitlementList") })
    const seat = blankComments(readFileSync(join(ROOT, "app/dashboard/admin/billing/seat-door-card.tsx"), "utf8"))
    check("F6 NEGATIVE (red at base: \"Producer seats … producers seated\", a 24px select at 390, \"Mark non-producing\" as bare text, raw role keys) — one seat term, touch-sized controls, role labels",
      /Revenue seats/.test(seat) && /revenue seat\{/.test(seat) && !/producers? seated|producer\{door/.test(seat) && !/<select[^>]*className="h-6/.test(seat) && /<select[\s\S]{0,200}min-h-touch/.test(seat)
        && /variant="outline" className="min-h-touch"[^>]*disabled=\{pending\}/.test(seat) && !/\.role\.replace\(/.test(seat) && /userTypeLabel\(p\.role\)/.test(seat))
    check("F6 POSITIVE CONTROL — the seat rule's sentence is kept (the managing-broker and producer-role guards read it)", /brokers and broker owners are producer seats/.test(readFileSync(join(ROOT, "app/dashboard/admin/billing/seat-door-card.tsx"), "utf8")))
  }

  // ═══ G. CONSOLE ═══════════════════════════════════════════════════════════════════════════════════════════════════════
  section("G · the subscriptions console: a door to fix what it names")
  {
    const calm = (s: Record<string, Row[]>) => {
      for (const r of s.subscriptions) { r.status = "active"; r.current_period_end = at(60 * 24 * 40); r.trial_end = null }
      s.billing_invoices = []
    }
    const SUBS = (await load("app/dashboard/superadmin/subscriptions/page.tsx")).default
    const unpricedHtml = await as(world(calm), U_SUPER, () => page(SUBS, undefined))
    const unpriced = visible(unpricedHtml)
    check("G1 NEGATIVE (red at base: \"2 active subscriptions have no price on record — check plan pricing\" with no control to do it) — a \"Set plan prices\" door to the plan catalogue, and one per unpriced row",
      /<a[^>]*href="\/dashboard\/superadmin\/plans"[^>]*>Set plan prices<\/a>/.test(unpricedHtml) && (unpricedHtml.match(/>Set price<\/a>/g) ?? []).length >= 2, unpriced.slice(0, 500))
    // Pin updated (wave 159 round QZ, lane TD): the scope is said ONCE — by the shell's header chip, navScopeChip
    // (app/config/navigation-config.ts, PLATFORM_SCOPE_WORDS for platform staff), drawn on every platform page. The page's own copy
    // of the words sat directly under it (the reviewer: "the pill appears twice"). Same rule — the console says whose view it is,
    // in the shared words — held where the words are drawn, and the page no longer says them a second time.
    const NAVC = await load("app/config/navigation-config.ts")
    const chip = typeof NAVC.navScopeChip === "function" ? NAVC.navScopeChip({ kind: "platform" }, []) : null
    check("G2 NEGATIVE (red at base: no scope chip; its sibling All brokerages shows one) — the console says whose view it is, in the shared words (the header chip), once",
      chip?.label === "Platform staff · all tenants" && chip?.label === NAVC.PLATFORM_SCOPE_WORDS?.label && !/Platform staff · all tenants/.test(unpriced), { chip, page: unpriced.slice(0, 200) })
    check("G3 NEGATIVE (red at base: six flat $0 bars labelled 07–12, no year) — no chart of nothing: the months are named and the reason is said",
      /No revenue was collected in the last \d+ months \([A-Z][a-z]{2} \d{4} to [A-Z][a-z]{2} \d{4}\)/.test(unpriced) && !/bg-emerald-500\/70/.test(unpricedHtml), unpriced.slice(unpriced.indexOf("Revenue trend"), unpriced.indexOf("Revenue trend") + 300))
    check("G4 NEGATIVE (red at base: seven tiles, six reading 0) — states with subscriptions get a tile; the empty ones are named on one line",
      /None in these states: [^.]+\./.test(unpriced) && !/<div class="text-2xl font-bold tabular-nums">0<\/div>/.test(unpricedHtml),
      unpriced.slice(unpriced.indexOf("None in these"), unpriced.indexOf("None in these") + 200))
    check("G5 NEGATIVE (red at base: \"In trial\" and \"Past due\" beside the tenant page's \"On trial\") — no console-only spelling of a stored status",
      !/In trial|\bPast due\b/.test(unpriced) && !/>Platform<\/a>/.test(unpricedHtml) && /Margins and platform costs/.test(unpriced))
    const wP = world((s) => {
      calm(s)
      s.brokerages = s.brokerages.filter((b) => b.id !== BDEMO)
      s.subscription_tiers = [["team", "Team", 9900], ["brokerage", "Brokerage", 9900], ["multi_location", "Multi-Location", 9900], ["solo_agent", "Solo", 4900]]
        .map(([name, display, cents], i) => ({ id: id("7", 40 + i), tier_name: name, display_name: display, monthly_price_cents: cents }))
    })
    const pricedHtml = await as(wP, U_SUPER, () => page(SUBS, undefined))
    check("G1 POSITIVE CONTROL — with every plan priced there is no price door and no per-row \"Set price\" (the finder is not matching always-present text)",
      !/Set plan prices|>Set price</.test(pricedHtml) && /\$99\/mo/.test(visible(pricedHtml)), visible(pricedHtml).slice(0, 300))
    const paid = world((s) => { calm(s); s.billing_invoices = [{ id: id("9", 1), brokerage_id: BB, amount_cents: 9900, status: "paid", invoice_date: at(-60 * 24 * 3), paid_at: at(-60 * 24 * 3), created_at: at(-60 * 24 * 3) }] })
    const paidHtml = await as(paid, U_SUPER, () => page(SUBS, undefined))
    const trend = (html: string) => { const v = visible(html); const i = v.indexOf("Revenue trend"); return i < 0 ? "" : v.slice(i, v.indexOf("Needs attention") > i ? v.indexOf("Needs attention") : i + 600) }
    check("G3 POSITIVE CONTROL — with revenue collected the chart still draws (the finder sees bars when there is money)", /bg-emerald-500\/70/.test(paidHtml), trend(paidHtml))
    check("G6 NEGATIVE (red at base: bars labelled \"07\"–\"12\" with no year) — a month on the chart is named with its year",
      /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4}\b/.test(trend(paidHtml)), trend(paidHtml))
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_FQ7_PASS" : "WAVE159_FQ7_FAIL"}${AT_BASE ? ` (ROOT=${ROOT})` : ""}`)
  console.log("BLIND SPOTS: rendered under react-dom/server — no browser, so widths (360/390/1440), the strip's fade and scroll-into-view,")
  console.log("  wrapping and the right rail's height are not measured here (the capture and its scores judge those); effects do not run;")
  console.log("  the admin page's billing reader and office view are fixtures (test:wave159-fj and the 159A1 proofs drive them); F5 and F6")
  console.log("  read stripped source; the in-memory database stands in for PostgREST (RLS not modelled).")
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed · WAVE159_FQ7_FAIL`); process.exit(1) })
