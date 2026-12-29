/**
 * scripts/wave159-uf-guard.ts (npm run test:wave159-uf)
 *
 * WAVE 159 ROUND QZ, screen pass 7 — FIX LANE UF (settings-users, /settings/users: the owner's people, seats and subscription).
 * The independent reviewer (scores-p6/score-S5.md, ### settings-users, 21/25 FAIL) named five defects; this guard holds each fix
 * to its RULE, driven or rendered through the real product code where it can be, read from comment-stripped source where it cannot
 * (scripts/strip-comments.ts — a tombstone naming the old shape is not a call site, CLAUDE.md §2).
 *
 *   A. ONE SETUP CHECK   the seat ledger door (getSeatLedgerAction) carries who cannot open their workspace yet, from the ONE
 *                        reader User Management reads (lib/kernel/seat-usage.ts readAccountSetupGaps — moved out of
 *                        app/dashboard/admin/users/page.tsx); the people list shows it with the step that closes it; a refused
 *                        check marks nobody either way (fail closed).
 *   B. ONE SEAT RULE     the subscription card states the rule the purchase door applies, once: a custom-priced plan
 *                        (isCustomPricedTier, the door's own predicate) sells no seat package, so no package or spend-cap
 *                        sentence; an unsold package says so once; the "Not counted" tile says only what it counts.
 *   C. EVERY WIDTH FITS  the people table's text cells wrap (TableCell is whitespace-nowrap by default — the 1083px table in a
 *                        958px card at 1280); the settings rail and its strip switch at lg for every /settings page; the facts grid
 *                        is four columns only from xl; the departing-agent pickers stack below lg; the cap box holds its
 *                        placeholder.
 *
 * Every NEGATIVE is red BEFORE — at base-qz6 (4f94162c1) and on this lane's own tree before the change (849a63bc9) — and green on
 * the branch; every POSITIVE CONTROL holds on all three and proves the finder still sees the defect it was written for. The two
 * KEPT checks hold lane TD's pass-6 fixes (green before this change and after it; absent at base-qz6, which predates pass 6).
 *
 * Blind spots (said, not hidden): no browser, so no measured widths — the layout checks read the classes that decide them; effects
 * do not run under react-dom/server; the in-memory database has no RLS.
 *
 * On the branch:  npm run test:wave159-uf   (tsx scripts/wave159-uf-guard.ts)
 * At base:        W159UF_ROOT=<base tree> npx tsx scripts/wave159-uf-guard.ts
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159UF_ROOT || process.cwd()
const AT_BASE = !!process.env.W159UF_ROOT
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
G.__UF = { React: null as any, mem: null as MemClient | null, user: null as { id: string; email: string | null } | null, auth: null as any, pathname: "/settings/users" }
const S = "globalThis.__UF"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const STUBS: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.mem }`,
  "@/lib/supabase/server": `export async function createClient(){ return { auth: { getUser: async () => (${S}.user ? { data: { user: ${S}.user }, error: null } : { data: { user: null }, error: { message: "no session" } }) }, from: (t) => ${S}.mem.from(t), rpc: async () => ({ data: null, error: null }) } }; export async function createServerClient(){ return (await createClient()) }`,
  "@/lib/supabase/client": `export function createClient(){ return { auth: { getUser: async () => ({ data: { user: ${S}.user }, error: null }) }, from: (t) => ${S}.mem.from(t) } }`,
  "next/headers": `export async function headers(){ return new Map([["user-agent", "wave159-uf-guard"]]) } export async function cookies(){ return { get(){ return undefined }, getAll(){ return [] }, set(){}, delete(){} } }`,
  "next/cache": "export function revalidatePath(){} export function revalidateTag(){} export function unstable_noStore(){} export function unstable_cache(f){ return f }",
  "next/navigation": `export function redirect(u){ const e = new Error("NEXT_REDIRECT " + u); e.digest = "NEXT_REDIRECT;" + u; throw e } export function notFound(){ throw new Error("NEXT_NOT_FOUND") } export function useRouter(){ return { push(){}, replace(){}, refresh(){}, prefetch(){}, back(){} } } export function usePathname(){ return ${S}.pathname } export function useSearchParams(){ return new URLSearchParams() }`,
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "@/lib/stripe": "export const STRIPE_API_VERSION = 'fixture'; export const stripe = null; export async function getPlatformStripe(){ return null }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){}",
  "@/lib/providers/dispatch": "export const dispatchEmail = async () => ({ success: false, error: 'mail seam' })",
  "@/lib/ai/models": `const no = async () => { throw new Error("model seam: no model call in this proof") }; export const AI_TASK_ROUTING = {}; export function modelIdentityFor(){ return { provider: "fixture", model: "fixture" } } export function selectModelForTask(){ return "fixture" } export class AIFairUseError extends Error {} export const generateAIResponse = no, generateObjectRouted = no, generateTextRouted = no, streamTextRouted = no, generateSimpleText = no, generatePublicContent = no, generateOutboundMessage = no`,
}
/** Stubs for ONE importer only (the component under test), so the module stays real for everything else. */
const SCOPED: Array<{ parent: RegExp; spec: string; code: string }> = [
  { parent: /app\/components\/settings\/SettingsSidebar\.tsx$/, spec: "@/lib/auth/useAuth", code: `export function useAuth(){ return ${S}.auth }` },
]
/** The server actions this guard DRIVES for real; every other "use server" module is a stub of its exports (a client component
 *  imports actions it only calls on a click). */
const DRIVE = ["app/actions/billing.ts"].map((p) => pathToFileURL(join(ROOT, p)).href)
const USE_SERVER = /^(?:\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*["']use server["']/
function actionStub(file: URL): string {
  const names = new Set<string>()
  for (const m of readFileSync(file, "utf8").matchAll(/export\s+(?:async\s+)?(?:function|const|let)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  return [...names].map((n) => `export const ${n} = Object.assign(async () => ({ ok: false, success: false, error: "guard stub" }), { $$typeof: Symbol.for("react.server.reference"), $$id: "guard#${n}" })`).join("\n") || "export {}"
}
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (STUBS[spec] !== undefined) return { url: dataUrl(STUBS[spec]), shortCircuit: true }
    const parent = String(ctx?.parentURL ?? "")
    const scoped = SCOPED.find((s) => s.spec === spec && s.parent.test(parent.split("?")[0]))
    if (scoped) return { url: dataUrl(scoped.code), shortCircuit: true }
    let target = spec
    if (spec.startsWith("@/components/")) { const a = aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(`components/${spec.slice(13)}`); if (a) target = pathToFileURL(a).href }
    else if (spec.startsWith("@/")) { const a = aliasPath(spec.slice(2)); if (a) target = pathToFileURL(a).href }
    const r = next(target, ctx)
    const path = String(r?.url ?? "").split("?")[0]
    if (path.startsWith("file:") && /\.tsx?$/.test(path) && !DRIVE.includes(path) && !path.includes("/node_modules/")) {
      try { if (USE_SERVER.test(readFileSync(new URL(path), "utf8"))) return { url: dataUrl(actionStub(new URL(path))), shortCircuit: true } } catch { /* not readable: leave it */ }
    }
    return r
  },
})
for (const k of ["STRIPE_SECRET_KEY", "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY", "TWILIO_ACCOUNT_SID", "SENDGRID_API_KEY", "RESEND_API_KEY", "ANTHROPIC_API_KEY", "OPENAI_API_KEY"]) delete process.env[k]
globalThis.fetch = (async (u: unknown) => { throw new Error(`network refused in proof: ${String(u).slice(0, 80)}`) }) as typeof fetch
process.on("unhandledRejection", () => { /* fire-and-forget echoes in the doors; fatal to nothing */ })
const load = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } }
}
const raw = (p: string) => (existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p), "utf8") : "")
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim()
const count = (s: string, re: RegExp) => (s.match(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g")) ?? []).length
const absent = (what: string) => (AT_BASE ? `ABSENT AT BASE (${what})` : `${what} did not load`)

const uid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`
const B1 = uid(1), B2 = uid(2)
const U_OWN = uid(11), U_LENA = uid(12), U_TARA = uid(13), U_ANN = uid(14), U_NOEL = uid(15), U_GONE = uid(16), U_X = uid(17)

/** The fixture tenant, as the capture's: Larkhaven Realty Group on the Multi-Location plan. Lena Brandt is a coordinator with no
 *  coordinator profile; Tara has one; Ann is an agent with an agent record; Noel an agent without one; Gail was removed. */
function world(opts: { refuse?: Record<string, string>; tier?: string } = {}): MemClient {
  const u = (id: string, b: string, t: string, first: string, last: string, extra: Row = {}) => ({ id, brokerage_id: b, user_type: t, first_name: first, last_name: last, email: `${first.toLowerCase()}@larkhaven.example`, status: "active", deleted_at: null, platform_role: null, location_id: null, team_id: null, ...extra })
  return memSupabase({
    brokerages: [
      { id: B1, name: "Larkhaven Realty Group", plan_tier: opts.tier ?? "multi_location", billing_metadata: { provisioning: { owner_user_id: U_OWN } } },
      { id: B2, name: "Ridge Homes", plan_tier: "brokerage", billing_metadata: {} },
    ],
    users: [
      u(U_OWN, B1, "broker_owner", "Olivia", "Grant"),
      u(U_LENA, B1, "tc", "Lena", "Brandt"),
      u(U_TARA, B1, "tc", "Tara", "Closer"),
      u(U_ANN, B1, "agent", "Ann", "Agent"),
      u(U_NOEL, B1, "agent", "Noel", "North"),
      u(U_GONE, B1, "tc", "Gail", "Gone", { deleted_at: "2026-10-01T00:00:00Z" }),
      u(U_X, B2, "tc", "Xena", "Ridge"),
    ],
    agents: [{ id: uid(21), user_id: U_ANN, brokerage_id: B1, is_active: true }],
    transaction_coordinators: [
      { id: uid(31), user_id: U_TARA, brokerage_id: B1, is_active: true },
      // Lena's coordinator row exists — but in ANOTHER tenant: it is not this tenant's profile for her.
      { id: uid(32), user_id: U_LENA, brokerage_id: B2, is_active: true },
    ],
    subscription_tiers: [],
  }, { refuse: opts.refuse })
}

type Row2 = Record<string, any>
const ledgerRow = (userId: string, name: string, roles: string[], seatClass: string, extra: Row2 = {}): Row2 => ({
  userId, name, email: `${name.split(" ")[0].toLowerCase()}@larkhaven.example`, primaryRole: roles[0], roles, state: "active", seatClass,
  countsTowardLimit: seatClass === "revenue", payer: seatClass === "revenue" ? "sponsored" : null, invite: null, deactivatedProducerStillSeated: false,
  locationId: null, teamId: null, ...extra,
})
const ROWS = [
  ledgerRow(U_ANN, "Ann Agent", ["agent", "team_lead"], "revenue", { email: "ann.agent.with.a.long.address@larkhaven.example" }),
  ledgerRow(U_OWN, "Olivia Grant", ["broker_owner"], "revenue", { payer: "account_holder" }),
  ledgerRow(U_LENA, "Lena Brandt", ["tc"], "staff"),
  ledgerRow(U_TARA, "Tara Closer", ["tc"], "staff"),
]
const ledgerView = (extra: Row2 = {}) => ({
  ok: true, scope: "tenant", officeNames: {}, teamNames: {},
  ledger: { ok: true, tier: "multi_location", rows: ROWS, revenueSeats: 2, revenueActive: 2, revenueInvited: 0, sponsoredSeats: 1, accountHolderSeats: 1, staffSeats: 2, partners: 0, notCounted: 0, extraAssignmentsAbsorbed: 1, usageAgrees: true, usage: {} },
  ...extra,
})
const LENA_SENTENCE = "Lena Brandt can't open the coordinator workspace yet — the coordinator profile is missing."
const billingView = (extra: Row2 = {}) => ({
  ok: true, mode: "unknown", payerName: "Larkhaven Realty Group", tierLabel: "Multi-Location", tier: "multi_location", status: "active", renewsOn: "2027-01-01T00:00:00Z", cancelAt: null,
  seatPackages: 0, extraSeats: 0, packageSize: null, packagePriceCents: null, packagesOnSale: false, seatLimit: null, seatsInUse: 9, capCents: null, canSetCap: true,
  invoices: [], receipts: [], ...extra,
})
const boardView = { ok: true, aggregate: true, offices: [], teams: [], roles: [] }

async function main() {
  console.log(`WAVE 159 ROUND QZ — FIX LANE UF GUARD  root: ${AT_BASE ? ROOT : "worktree"}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__UF.React = React
  G.React = React
  const h = React.createElement
  const render = (el: any): string => { try { return renderToStaticMarkup(el) } catch (e) { return `THREW ${String((e as Error)?.message ?? e).slice(0, 300)}` } }

  const UM = await load("app/settings/users/users-management-client.tsx")
  const people = (ledger: any) => UM.UsersManagementClient
    ? render(h(UM.UsersManagementClient, { ledger, notCountedIds: [], currentUserId: U_OWN, tier: "multi_location", storableUserTypes: ["agent", "tc", "broker_owner"], words: { payer: "Larkhaven Realty Group" } }))
    : `NOT LOADED ${UM.__err ?? ""}`
  const hub = (billing: any) => UM.BusinessAdminHub
    ? render(h(UM.BusinessAdminHub, { ledger: ledgerView(), billing, board: boardView, viewerId: U_OWN, tenantName: "Larkhaven Realty Group", notCountedIds: [] }))
    : `NOT LOADED ${UM.__err ?? ""}`
  const sectionOf = (html: string, id: string) => { const i = html.indexOf(`aria-labelledby="${id}"`); if (i < 0) return ""; const j = html.indexOf("<section", i + 10); return html.slice(i, j < 0 ? undefined : j) }

  // ═══ A. ONE SETUP CHECK ═══════════════════════════════════════════════════════════════════════════════════════════════
  section("A · one setup check: Business administration flags who User Management flags, from the same reader, in the same words")
  {
    const SU = await load("lib/kernel/seat-usage.ts")
    const sibling = raw("app/dashboard/admin/users/page.tsx")
    check("A0 POSITIVE CONTROL — the blocker is real on both trees: User Management says \"… can't open the coordinator workspace yet — the coordinator profile is missing\" (in its page, or in the reader it now composes)",
      /can't open the coordinator workspace yet — the coordinator profile is missing/.test(sibling + raw("lib/kernel/seat-usage.ts")) && /Set up coordinator profile/.test(sibling))

    const read = typeof SU.readAccountSetupGaps === "function" ? SU.readAccountSetupGaps : null
    const peopleOf = [{ id: U_LENA, userType: "tc" }, { id: U_TARA, userType: "tc" }, { id: U_ANN, userType: "agent" }, { id: U_NOEL, userType: "agent" }, { id: U_OWN, userType: "broker_owner" }]
    const gaps = read ? await quiet(() => read(world(), B1, peopleOf)) : null
    const g = gaps?.ok ? Object.fromEntries(gaps.gaps) : null
    check("A1 NEGATIVE (red before: the check lived inline in the sibling page) — the ONE reader: Lena (coordinator, no profile in THIS tenant) and Noel (agent, no record) are gaps; Tara, Ann and the owner are not",
      !!g && g[U_LENA] === "coordinator_profile" && g[U_NOEL] === "agent_record" && !(U_TARA in g) && !(U_ANN in g) && !(U_OWN in g), g ?? gaps ?? absent("readAccountSetupGaps"))
    const refusedRead = read ? await quiet(() => read(world({ refuse: { transaction_coordinators: "permission denied for table transaction_coordinators" } }), B1, peopleOf)) : null
    check("A2 NEGATIVE (red before) — a refused read is { ok: false } in words, never \"everyone is set up\" (CLAUDE.md §3)",
      refusedRead?.ok === false && /permission denied/.test(String(refusedRead.error)), refusedRead ?? absent("readAccountSetupGaps"))

    const sib = stripComments(sibling)
    check("A3 NEGATIVE (red before: the page read agents and transaction_coordinators itself) — User Management reads the setup check through the ONE reader and names neither table",
      /readAccountSetupGaps\(\s*service\s*,/.test(sib) && !/\.from\(\s*["'](?:agents|transaction_coordinators)["']\s*\)/.test(sib) && /ACCOUNT_SETUP_GAP_WORDS\.coordinator_profile/.test(sib),
      { reader: /readAccountSetupGaps\(/.test(sib), readsTables: sib.match(/\.from\(\s*["'](?:agents|transaction_coordinators)["']\s*\)/g) })

    // The door, driven for real on the in-memory tenant.
    const BL = await load("app/actions/billing.ts")
    const door = typeof BL.getSeatLedgerAction === "function" ? BL.getSeatLedgerAction : null
    G.__UF.user = { id: U_OWN, email: "olivia@larkhaven.example" }
    G.__UF.mem = world()
    const view = door ? await quiet(() => door()) : null
    check("A4 POSITIVE CONTROL — the door still answers the owner with the whole tenant's ledger (the read this lane extends)",
      view?.ok === true && view.scope === "tenant" && (view.ledger?.rows ?? []).some((r: any) => r.userId === U_LENA), view?.error ?? view?.__threw ?? (BL.__err || absent("getSeatLedgerAction")))
    const lena = view?.setupGaps?.[U_LENA]
    check("A5 NEGATIVE (red before: the view carried no setup check, so Lena read as a plain green \"Active\") — the door names Lena's blocker in User Management's words and the step that closes it",
      lena?.sentence === LENA_SENTENCE && lena?.action?.href === "/dashboard/settings/team/tc" && lena?.action?.label === "Set up coordinator profile"
        && /^Noel North can't own contacts, deals or commissions until an agent record exists\.$/.test(view?.setupGaps?.[U_NOEL]?.sentence ?? "")
        && !view?.setupGaps?.[U_TARA] && !view?.setupGaps?.[U_ANN] && !view?.setupGaps?.[U_GONE] && view?.setupCheckError === null,
      view?.setupGaps ?? absent("setupGaps"))
    G.__UF.mem = world({ refuse: { transaction_coordinators: "permission denied for table transaction_coordinators" } })
    const refusedView = door ? await quiet(() => door()) : null
    check("A6 NEGATIVE (red before) — a refused setup check keeps the roster and marks NOBODY either way, and says so (fail closed)",
      refusedView?.ok === true && (refusedView.ledger?.rows ?? []).length > 0 && Object.keys(refusedView.setupGaps ?? { x: 1 }).length === 0 && /could not be read/.test(String(refusedView.setupCheckError ?? "")),
      { ok: refusedView?.ok, gaps: refusedView?.setupGaps, err: refusedView?.setupCheckError })

    // The people list, rendered.
    const withGap = people(ledgerView({ setupGaps: { [U_LENA]: { sentence: LENA_SENTENCE, action: { label: "Set up coordinator profile", href: "/dashboard/settings/team/tc" } } }, setupCheckError: null }))
    const v = visible(withGap)
    check("A7 NEGATIVE (red before) — Lena's row says Setup incomplete, the blocker, and links the fix, in the stacked list AND the table (2 of each); nobody else is flagged",
      count(v, /Setup incomplete/) === 2 && count(v, new RegExp(LENA_SENTENCE.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))) === 2
        && count(withGap, /<a[^>]*href="\/dashboard\/settings\/team\/tc"[^>]*>Set up coordinator profile<\/a>/) === 2 && count(withGap, /data-setup-incomplete=""/) === 2,
      { chips: count(v, /Setup incomplete/), sentences: count(v, /coordinator profile is missing/), links: count(withGap, /href="\/dashboard\/settings\/team\/tc"/) })
    check("A8 NEGATIVE (red before) — the fix link is a keyboard stop with a visible focus ring",
      /<a[^>]*href="\/dashboard\/settings\/team\/tc"[^>]*class="[^"]*focus-visible:outline-2[^"]*"/.test(withGap) || /<a[^>]*class="[^"]*focus-visible:outline-2[^"]*"[^>]*href="\/dashboard\/settings\/team\/tc"/.test(withGap))
    const cannot = visible(people(ledgerView({ setupGaps: {}, setupCheckError: "the account setup check could not be read (refused)" })))
    check("A9 NEGATIVE (red before) — when the check could not run, the list says so and flags no one",
      /We couldn't check whether every account is fully set up, so no account is marked complete or incomplete\./.test(cannot) && !/Setup incomplete/.test(cannot))
  }

  // ═══ B. ONE SEAT RULE ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("B · the subscription card states the purchase door's rule once")
  {
    const bl = raw("app/actions/billing.ts")
    check("B0 POSITIVE CONTROL — the rule is the purchase door's own: it refuses a custom-priced plan's seat purchase with \"priced for you — contact us to add more\" (both trees)",
      /priced for you — contact us to add more/.test(bl) && /function loadSeatPurchase/.test(bl))
    const blc = stripComments(bl)
    check("B1 NEGATIVE (red before) — the billing view and the purchase door read ONE predicate for a custom-priced plan (isCustomPricedTier)",
      /seatsCustomPriced:\s*isCustomPricedTier\(tier\)/.test(blc) && /if \(isCustomPricedTier\(tier\)\) return fail\(/.test(blc) && !/if \(tier === "multi_location"\) return fail\(/.test(blc))

    const custom = sectionOf(hub(billingView({ seatsCustomPriced: true })), "subscription")
    const cv = visible(custom)
    check("B2 NEGATIVE (red before: \"no seat cap on this plan\" beside \"live seat purchases are refused until one is set\" and \"not on sale yet — contact us to add seats\") — a custom-priced, uncapped plan states ONE rule",
      count(cv, /Seats on this plan are priced for you, so there are no seat packages to buy here\./) === 1
        && !/refused until one is set|not on sale yet|contact us to add seats|Monthly seat-spend cap/.test(cv) && !/id="seat-cap"/.test(custom) && /no seat cap on this plan/.test(cv),
      cv.slice(0, 700))
    const capped = visible(sectionOf(hub(billingView({ seatsCustomPriced: true, seatLimit: 40 })), "subscription"))
    check("B3 NEGATIVE (red before) — a custom-priced plan WITH a seat count says the kernel's own next step (contact us to add more), once",
      count(capped, /Seats on this plan are priced for you, so there are no seat packages to buy here — contact us to add more\./) === 1 && !/not on sale yet/.test(capped), capped.slice(0, 500))
    const unsold = sectionOf(hub(billingView({ tier: "brokerage", tierLabel: "Brokerage", seatsCustomPriced: false, seatLimit: 30 })), "subscription")
    const uv = visible(unsold)
    check("B4 NEGATIVE (red before: \"refused until one is set\" beside \"not on sale yet\") — an unsold package says so ONCE, with when the cap is needed; the cap line says what it is for",
      count(uv, /Seat packages for this plan are not on sale yet — contact us to add seats; once they are, a live purchase needs the seat-spend cap set first\./) === 1
        && /Monthly seat-spend cap None recorded — a live seat purchase needs one first/.test(uv) && !/refused until one is set/.test(uv), uv.slice(0, 700))
    const tiles = visible(hub(billingView({ seatsCustomPriced: true })))
    check("B5 NEGATIVE (red before: \"1 extra role on seated people added no charge\" in the Not counted tile) — the tile says only what it counts; the one-seat rule is on the Revenue seats tile",
      /Not counted 0 Access removed, inactive, or invitation revoked\./.test(tiles) && !/on seated people added no charge/.test(tiles) && /Each person counts once, however many roles they hold\./.test(tiles),
      tiles.match(/Not counted[^.]*\.[^.]*\./)?.[0] ?? tiles.slice(0, 300))
  }

  // ═══ C. EVERY WIDTH FITS ══════════════════════════════════════════════════════════════════════════════════════════════
  section("C · every width fits: no inner scroll at 1280, no rail at 768, a facts grid and pickers that do not squeeze")
  {
    const TB = await load("app/components/ui/table.tsx")
    const lone = TB.TableCell ? render(h("table", null, h("tbody", null, h("tr", null, h(TB.TableCell, null, "x"))))) : ""
    check("C0 POSITIVE CONTROL — the cause is real on both trees: TableCell is whitespace-nowrap unless a cell says otherwise",
      /<td[^>]*class="[^"]*whitespace-nowrap/.test(lone), lone.slice(0, 200))
    const html = people(ledgerView({ setupGaps: {}, setupCheckError: null }))
    const tbody = html.slice(html.indexOf("<tbody"), html.indexOf("</tbody>"))
    const rows = tbody.split("<tr").slice(1).map((r) => [...r.matchAll(/<td[^>]*class="([^"]*)"/g)].map((m) => m[1]))
    check("C1 NEGATIVE (red before: the name, role and seat cells did not wrap — a 1083px table in a 958px card, \"Actions\" at right 1372 on a 1280 viewport) — every text cell wraps",
      rows.length === ROWS.length && rows.every((cells) => cells.length === 4 && cells.slice(0, 3).every((c) => /\bwhitespace-normal\b/.test(c) && !/\bwhitespace-nowrap\b/.test(c))),
      rows.map((cells) => cells.map((c) => (/whitespace-normal/.test(c) ? "wrap" : "nowrap"))))
    check("C2 KEPT (lane TD, pass 6 — absent at base-qz6, which predates pass 6) — the actions cell alone stays on one line (w-px whitespace-nowrap)",
      rows.length > 0 && rows.every((cells) => /\bw-px\b/.test(cells[3] ?? "") && /\bwhitespace-nowrap\b/.test(cells[3] ?? "")))

    const SB = await load("app/components/settings/SettingsSidebar.tsx")
    G.__UF.auth = { user: { id: U_OWN }, userContext: { roles: ["broker_owner"], platformRole: null }, loading: false }
    G.__UF.pathname = "/settings/users"
    const menu = SB.SettingsSidebar ? render(h(SB.SettingsSidebar)) : `NOT LOADED ${SB.__err ?? ""}`
    const stripBp = /<nav[^>]*class="[^"]*\b(sm|md|lg|xl|2xl):hidden\b/.exec(menu)?.[1] ?? null
    const railBp = /<aside[^>]*class="[^"]*\bhidden (sm|md|lg|xl|2xl):block\b/.exec(menu)?.[1] ?? null
    const layoutBp = /flex flex-col (sm|md|lg|xl|2xl):flex-row/.exec(stripComments(raw("app/settings/layout.tsx")))?.[1] ?? null
    check("C3 POSITIVE CONTROL — the finder reads the strip's, the rail's and the layout's breakpoints on both trees, and they agree (every width has exactly one of strip and rail)",
      !!stripBp && stripBp === railBp && railBp === layoutBp, { stripBp, railBp, layoutBp })
    check("C4 NEGATIVE (red before: md — at 768 the 256px rail left ~480px and the facts broke into 1–2-word lines) — every /settings page shows the rail only from lg (1024px)",
      ["lg", "xl", "2xl"].includes(stripBp ?? "") && stripBp === railBp && railBp === layoutBp, { stripBp, railBp, layoutBp })

    const sub = sectionOf(hub(billingView({ tier: "brokerage", tierLabel: "Brokerage", seatsCustomPriced: false, seatLimit: 30 })), "subscription")
    const dl = /<dl class="([^"]*)"/.exec(sub)?.[1] ?? ""
    check("C5 NEGATIVE (red before: sm:grid-cols-4) — the subscription facts are four columns only from xl; two below",
      /\bgrid-cols-2\b/.test(dl) && /\bxl:grid-cols-4\b/.test(dl) && !/\b(?:sm|md|lg):grid-cols-4\b/.test(dl), dl)
    const box = /<input[^>]*id="seat-cap"[^>]*>/.exec(sub)?.[0] ?? ""
    const w = /(?:^|\s)w-(\d+)(?=\s|$)/.exec(/class="([^"]*)"/.exec(box)?.[1] ?? "")?.[1]
    check("C6 NEGATIVE (red before: w-36 cut \"Set a cap, e.g. 500\" to \"…e.g. 50\" at every width) — the cap box is at least 12rem and keeps lane TD's placeholder",
      !!w && Number(w) >= 48 && /placeholder="Set a cap, e\.g\. 500"/.test(box), box)

    const AD = await load("app/settings/users/brokerage-adoption-card.tsx")
    const mob = AD.DealMobilityCard ? render(h(AD.DealMobilityCard, { choices: { ok: true, choices: [{ userId: U_ANN, name: "Ann Agent", deals: [{ id: uid(41), label: "12 Harbor Way — Jane Buyer" }], destinations: [] }] } })) : `NOT LOADED ${AD.__err ?? ""}`
    const grid = /<div class="(grid[^"]*)"><div class="space-y-1"><label[^>]*for="mob-agent"/.exec(mob)?.[1] ?? null
    check("C7 KEPT (lane TD, pass 6 — absent at base-qz6, which predates pass 6) — the departing-agent card still offers its three pickers by name (agent, deal, brokerage) in one grid",
      !!grid && /id="mob-agent"/.test(mob) && /id="mob-deal"/.test(mob) && /id="mob-target"/.test(mob), grid ?? mob.slice(0, 300))
    check("C8 NEGATIVE (red before: sm:grid-cols-3 — at 768 \"Choose an ag…\" and a misaligned third picker) — one picker per row below lg, aligned at the bottom from lg",
      !!grid && /\blg:grid-cols-3\b/.test(grid) && !/\b(?:sm|md):grid-cols-3\b/.test(grid) && /\blg:items-end\b/.test(grid), grid)
  }

  console.log(`\n${passed} passed, ${failed} failed · ${failed === 0 ? "WAVE159_UF_PASS" : "WAVE159_UF_FAIL"}`)
  console.log("Blind spots: no browser (widths are read from the classes that decide them, not measured); effects do not run under react-dom/server; the in-memory database has no RLS.")
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
