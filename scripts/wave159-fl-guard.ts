#!/usr/bin/env tsx
/**
 * scripts/wave159-fl-guard.ts (npm run test:wave159-fl) — WAVE 159 · ROUND QZ · FIX LANE FL.
 *
 * WHAT IT PROVES, by DRIVING the product's own functions and components (react-dom/server for components, the in-memory
 * supabase client — scripts/in-memory-supabase.ts, which RESOLVES a refusal as { data: null, error } and returns only the
 * selected columns — for reads), and by stripped-source wiring checks where a client page cannot be rendered with data:
 *
 *   P · the listing page's payment card names THIS form's field ("Down payment (%)"), never the engine's dollar unit.
 *   V · the seller's vendor page is titled by the listing's real stage (a refused read → a neutral title), and drops nobody.
 *   T · getContacts returns contacts.phone_secondary (and finds a contact by it); the list row and the header show both.
 *   M · the studio's dashboard action carries no counter the studio no longer shows, and a refused read is an error.
 *   S · one name for the sendable deck copy in every sentence a person reads: "shareable copy".
 *   F · the team books read this month's team revenue and expenses (team-scoped), "—" with a reason when unread.
 *   C · ONE vendor-category label map (the kernel's), read by every portal screen; the plain-label duplicate is gone.
 *   H · Market Intelligence says "Find underpriced homes" and says when AI is unavailable; the assistant bar shows no
 *       example on an empty book; a deal the health scan has not reached has a real "Score now".
 *   X · the preview fixture: a deal on a listing is priced like that listing; the Academy, Jordan's scripts, help articles
 *       and the books carry rows in the writers' own vocabularies; the Academy counts modules in the page's vocabulary.
 *
 * Red at base:  W159FL_ROOT=<the round-QZ base tree> NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fl-guard.ts
 * Run:          NODE_OPTIONS=--max-old-space-size=2048 npx tsx scripts/wave159-fl-guard.ts
 * Last lines:   N passed, M failed · WAVE159_FL_PASS | WAVE159_FL_FAIL · BLIND SPOTS
 *
 * SIMULATED: no live database, no row security, no browser (client effects and clicks do not run). Stubbed with registerHooks
 * (counted, never a product edit): server-only, next/cache, next/headers, next/link, next/navigation; @/lib/supabase/server,
 * @/lib/supabase/service and @/lib/supabase/client (the in-memory client); @/lib/identity and @/lib/identity/get-agent-context
 * (the seat); every app/actions module except app/actions/contacts.ts (a failing stub carrying the real export names); and four
 * heavy write-path libraries getContacts imports but does not call (acting-context, crm sync, kernel crm, contact-management),
 * each a stub carrying the real export names. Writes nothing.
 */
import { registerHooks } from "node:module"
import { readFileSync, existsSync, statSync } from "node:fs"
import { pathToFileURL } from "node:url"
import { join } from "node:path"
import { stripComments, stringLiterals } from "./strip-comments"
import { memSupabase, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159FL_ROOT || process.cwd()
const AT_BASE = ROOT !== process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; console.log(`  ✗ ${name}${detail === undefined ? "" : ` — ${String(typeof detail === "string" ? detail : JSON.stringify(detail)).slice(0, 600)}`}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => stripComments(raw(f))

// ── seams ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__FL = { React: null as any, client: null as any, ctx: null as any }
const S = "globalThis.__FL"
const realUrl = (p: string) => pathToFileURL(join(ROOT, p)).href
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "next/link": `export default function Link(p) { const R = ${S}.React; const { href, children, prefetch, replace, scroll, shallow, passHref, legacyBehavior, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '#') }, children) }`,
  "next/navigation": "export const usePathname = () => '/crm'; export const useRouter = () => ({ push() {}, replace() {}, refresh() {}, prefetch() {}, back() {} }); export const useSearchParams = () => new URLSearchParams(); export function redirect(u){ throw new Error('redirect ' + u) }; export function notFound(){ throw new Error('notFound') }",
  "@/lib/supabase/server": `export async function createClient(){ return ${S}.client }`,
  "@/lib/supabase/service": `export function createServiceClient(){ return ${S}.client }`,
  "@/lib/supabase/client": `export function createClient(){ return ${S}.client }`,
}
/** A module stub carrying the REAL module's export names (so every named import links), each a refusing function. */
function namesStub(file: string | URL): string {
  const names = new Set<string>()
  const src = existsSync(file) ? readFileSync(file, "utf8") : ""
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z0-9_$]+)/g)) names.add(m[1])
  for (const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for (const part of m[1].split(",")) { const n = part.trim().split(/\s+as\s+/).pop()?.trim(); if (n && !n.startsWith("type ")) names.add(n) }
  return [...names].filter((n) => n !== "default").map((n) => `export const ${n} = async () => ({ ok: false, success: false, error: "guard stub" })`).join("\n") || "export {}"
}
const IDENTITY = `export async function getAgentContext(){ return ${S}.ctx }`
const STUB_LIBS = ["lib/platform/acting-context.ts", "lib/crm/sync.ts", "lib/kernel/crm.ts", "lib/services/contact-management.service.ts"]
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
    if (spec === "@/lib/identity" || spec === "@/lib/identity/get-agent-context") return { url: dataUrl(IDENTITY), shortCircuit: true }
    const r = next(spec.startsWith("@/") ? alias(spec) : spec, ctx)
    if ((ctx?.parentURL ?? "").startsWith("data:")) return r
    const path = String(r.url ?? "").split("?")[0]
    if (path === realUrl("lib/identity/get-agent-context.ts") || path === realUrl("lib/identity/index.ts")) return { url: dataUrl(IDENTITY), shortCircuit: true }
    for (const f of STUB_LIBS) if (path === realUrl(f)) return { url: dataUrl(namesStub(new URL(path))), shortCircuit: true }
    if (path.startsWith(realUrl("app/actions/")) && /\.tsx?$/.test(path) && path !== realUrl("app/actions/contacts.ts")) return { url: dataUrl(namesStub(new URL(path))), shortCircuit: true }
    return r
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) return { __err: `${p} absent` }; try { return await import(realUrl(p)) } catch (e) { return { __err: String((e as Error)?.message ?? e).slice(0, 300) } } }
const fn = (m: any, n: string) => (m && typeof m[n] === "function" ? m[n] : null)
const absent = (what: string) => `${what} absent${AT_BASE ? " (expected at base)" : ""}`
const visible = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, '"').replace(/&ldquo;|&rdquo;/g, '"').replace(/\s+/g, " ").trim()
const quiet = async <T,>(f: () => Promise<T>): Promise<T | { __threw: string }> => {
  const e = console.error, w = console.warn, l = console.log
  console.error = () => {}; console.warn = () => {}; console.log = () => {}
  try { return await f() } catch (x) { return { __threw: String((x as Error)?.message ?? x).slice(0, 300) } } finally { console.error = e; console.warn = w; console.log = l }
}

const TENANT = "00000000-0000-4000-8000-0000000000c1", OTHER_TENANT = "00000000-0000-4000-8000-0000000000c2"
const USER = "00000000-0000-4000-8000-0000000000a1", AGENT = "00000000-0000-4000-8000-0000000000b1"
const TEAM = "00000000-0000-4000-8000-0000000000d1", OTHER_TEAM = "00000000-0000-4000-8000-0000000000d2"

async function main() {
  console.log(`wave159-fl-guard — ROOT=${ROOT}${AT_BASE ? "  (RED-AT-BASE RUN)" : ""}`)
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  G.__FL.React = React
  ;(globalThis as any).React ??= React
  const h = React.createElement
  const render = (el: any): string => { const e = console.error; console.error = () => {}; try { return renderToStaticMarkup(el) } catch (x) { return `THREW ${String((x as Error)?.message ?? x).slice(0, 300)}` } finally { console.error = e } }

  // ═══ P · the payment card's hint ═════════════════════════════════════════════════════════════════════════════════════
  section("P · PropertyPaymentCard — the hint names this form's \"Down payment (%)\", never the engine's \"($)\"")
  {
    const card = code("app/components/listing-landing/PropertyPaymentCard.tsx")
    check("P1 NEGATIVE (red at base) — the card renders the form's own hint (loanAssumptionsHint), not the engine's calculatorNeeds lines",
      !/\bcalculatorNeeds\(/.test(card) && /\bloanAssumptionsHint\(/.test(card), { calculatorNeeds: /\bcalculatorNeeds\(/.test(card), hint: /\bloanAssumptionsHint\(/.test(card) })
    const BP = await load("lib/calculators/buyer-payment.ts"), LA = await load("app/components/calculators/LoanAssumptionsFields.tsx")
    const pay = fn(BP, "buyerPaymentFor"), needs = fn(BP, "calculatorNeeds"), hint = fn(LA, "loanAssumptionsHint")
    if (pay && needs) {
      const o = pay(450500, {})
      if (hint) {
        const said = String(hint(o, "see this home's monthly payment") ?? "")
        check("P2 the hint the card now prints for blank assumptions names \"Down payment (%)\" and no dollar unit", /Down payment \(%\)/.test(said) && !/\(\$\)/.test(said), said)
      } else check("P2 the form's hint helper (loanAssumptionsHint) loads", false, LA.__err ?? "loanAssumptionsHint absent")
      check("P2 POSITIVE CONTROL — the engine's own lines (what the card printed) DO say \"Down payment ($)\": the finder sees the defect", needs(o).some((n: string) => /Down payment \(\$\)/.test(n)), needs(o))
    } else check("P2 the calculator engine loads", false, BP.__err)
  }

  // ═══ V · the seller's vendor page ═══════════════════════════════════════════════════════════════════════════════════
  section("V · /portal/[contactId]/vendors — the seller's heading follows the listing's real stage")
  {
    const PF = await load("app/components/features/portal/portal-facts.ts")
    const page = fn(PF, "sellerVendorPage")
    const vendors = [{ id: "v1", category: "stager" }, { id: "v2", category: "photographer" }, { id: "v3", category: "lender" }, { id: "v4", category: "title" }]
    if (page) {
      const active = page({ ok: true, status: "active" }, vendors), prep = page({ ok: true, status: null }, vendors), refused = page({ ok: false }, vendors)
      check("V1 NEGATIVE (red at base) — an ACTIVE listing's page is \"Your Listing Team\" with every pro, never \"Pre-Listing Vendor Team\"",
        active.title === "Your Listing Team" && active.stage === "sale" && active.sections.length === 1 && active.sections[0].vendors.length === 4, active)
      check("V2 NEGATIVE — a REFUSED listing read is a neutral heading with every pro (no stage nobody read)",
        refused.title === "Your Vendor Team" && refused.stage === "unknown" && refused.sections[0].vendors.length === 4, refused)
      check("V3 POSITIVE CONTROL — before listing the page is the prep team, and the lender and title company are kept in \"later\" (nothing dropped)",
        prep.title === "Pre-Listing Vendor Team" && prep.sections[0].vendors.every((v: any) => ["stager", "photographer"].includes(v.category)) && prep.sections.find((s: any) => s.key === "later")?.vendors.length === 2, prep)
    } else check("V1 NEGATIVE (red at base) — sellerVendorPage exists", false, absent("sellerVendorPage"))
    const RS = await load("lib/portal/resolve-seller-context.ts")
    const read = fn(RS, "readSellerListing")
    if (read) {
      const ok = await read(memSupabase({ listings: [{ id: "l1", seller_contact_id: "c1", status: "active", listing_date: "2026-11-01", brokerage_id: TENANT }] }) as any, "c1")
      const no = await read(memSupabase({ listings: [] }, { refuse: { listings: "permission denied for table listings" } }) as any, "c1")
      check("V4 NEGATIVE — a refused listings read comes back as an ERROR (never as \"no listing\", which would title the page \"Pre-Listing\")", no.listing === null && typeof no.error === "string" && no.error.length > 0, no)
      check("V4 POSITIVE CONTROL — an answered read returns the listing and no error", ok.error === null && ok.listing?.status === "active", ok)
    } else check("V4 NEGATIVE — readSellerListing exists", false, absent("readSellerListing"))
    const vp = code("app/portal/[contactId]/vendors/page.tsx")
    const hard = /"Pre-Listing Vendor Team"/
    check("V5 NEGATIVE (red at base) — the page holds no hard-coded \"Pre-Listing Vendor Team\" and takes its heading from sellerVendorPage over readSellerListing",
      !hard.test(vp) && /\bsellerVendorPage\(/.test(vp) && /\breadSellerListing\(/.test(vp), { hard: hard.test(vp) })
    check("V5 POSITIVE CONTROL — the finder sees a hard-coded heading in a specimen", hard.test(`const HEADLINES = { seller: "Pre-Listing Vendor Team" }`))
  }

  // ═══ T · both phones ═════════════════════════════════════════════════════════════════════════════════════════════════
  section("T · contacts.phone_secondary — returned by getContacts, searchable, shown in the list row and the header")
  {
    const C = await load("app/actions/contacts.ts")
    const get = fn(C, "getContacts")
    const db = () => memSupabase({
      contacts: [
        { id: "k1", contact_id: "k1b", brokerage_id: TENANT, agent_id: AGENT, first_name: "Olivia", last_name: "Bennett", email: "olivia@example.invalid", phone: "(555) 010-0101", phone_secondary: "(555) 010-0177", contact_type: "buyer", status: "active", deleted_at: null, last_contacted_at: "2026-12-01T00:00:00Z", created_at: "2026-10-01T00:00:00Z" },
        { id: "k2", contact_id: "k2b", brokerage_id: TENANT, agent_id: AGENT, first_name: "Mateo", last_name: "Alvarez", email: "mateo@example.invalid", phone: "(555) 010-0102", phone_secondary: null, contact_type: "seller", status: "active", deleted_at: null, last_contacted_at: "2026-11-01T00:00:00Z", created_at: "2026-10-02T00:00:00Z" },
        { id: "k9", contact_id: "k9b", brokerage_id: OTHER_TENANT, agent_id: AGENT, first_name: "Other", last_name: "Tenant", phone: "(555) 010-0199", phone_secondary: "(555) 010-0177", deleted_at: null },
      ],
    })
    G.__FL.ctx = { isAuthenticated: true, userId: USER, agentId: AGENT, brokerageId: TENANT, userType: "agent", role: "agent" }
    if (get) {
      G.__FL.client = db()
      const all = (await quiet(() => get({}))) as any
      const rows = (all?.contacts ?? []) as Row[]
      const olivia = rows.find((r) => r.id === "k1")
      check("T1 NEGATIVE (red at base) — the list read carries phone_secondary, so the row can show the second number", all?.success === true && olivia?.phone_secondary === "(555) 010-0177", { success: all?.success, olivia })
      check("T1 POSITIVE CONTROL — the same read carries the primary phone (the projection finder works) and stays in the session's tenant",
        olivia?.phone === "(555) 010-0101" && rows.length === 2 && rows.every((r) => r.id !== "k9"), rows.map((r) => r.id))
      G.__FL.client = db()
      const found = (await quiet(() => get({ search: "0177" }))) as any
      check("T2 NEGATIVE (red at base) — searching the SECOND number finds the contact (only in this tenant)",
        found?.success === true && (found.contacts ?? []).map((r: Row) => r.id).join(",") === "k1", found?.contacts?.map((r: Row) => r.id) ?? found)
      G.__FL.client = db()
      const byFirst = (await quiet(() => get({ search: "0102" }))) as any
      check("T2 POSITIVE CONTROL — searching a primary number still finds its contact", (byFirst?.contacts ?? []).map((r: Row) => r.id).join(",") === "k2", byFirst?.contacts?.map((r: Row) => r.id) ?? byFirst)
    } else check("T1 the contacts actions load", false, C.__err)
    const HC = await load("app/crm/components/contact-header-card.tsx")
    const phones = fn(HC, "contactPhoneNumbers")
    if (phones) {
      const two = phones({ phone: "(555) 010-0101", phone_secondary: "555.010.0177" }), same = phones({ phone: "(555) 010-0101", phone_secondary: "555-010-0101" }), onlySecond = phones({ phone: " ", phone_secondary: "(555) 010-0177" })
      check("T3 NEGATIVE (red at base) — ONE rule for both phones: two different numbers are both shown",
        two.primary === "(555) 010-0101" && two.secondary === "555.010.0177", two)
      check("T3 POSITIVE CONTROL — the same number listed twice is shown once; a blank primary leaves the second as the one number shown",
        same.secondary === null && onlySecond.primary === null && onlySecond.secondary === "(555) 010-0177", { same, onlySecond })
    } else check("T3 NEGATIVE (red at base) — contactPhoneNumbers exists", false, absent("contactPhoneNumbers"))
    const crm = code("app/crm/page.tsx")
    check("T4 NEGATIVE (red at base) — the CRM list row renders the second phone through the same rule (contactPhoneNumbers … data-second-phone)",
      /contactPhoneNumbers\(contact\)\.secondary\s*&&\s*\(\s*<span[^>]*data-second-phone/.test(crm))
  }

  // ═══ M · the studio dashboard action ═══════════════════════════════════════════════════════════════════════════════
  section("M · getMarketingStudioDashboard — no counter nobody shows; a refused read is an error, not an empty week")
  {
    const ms = code("app/actions/marketing-studio.ts")
    const start = ms.indexOf("export async function getMarketingStudioDashboard")
    const body = start >= 0 ? ms.slice(start, ms.indexOf("\nexport ", start + 10) > 0 ? ms.indexOf("\nexport ", start + 10) : undefined) : ""
    const COUNTERS = /\b(campaignsByStatus|assetsByApproval|totalCampaigns|totalAssets)\b/
    check("M1 NEGATIVE (red at base) — the action computes none of the four counters the studio stopped showing (one source each: the Command Center's stage strip, the Ops health strip)",
      body.length > 0 && !COUNTERS.test(body), body.match(COUNTERS)?.[0] ?? (body ? "none" : "action absent"))
    check("M1 POSITIVE CONTROL — the counter finder sees the base shape", COUNTERS.test(`const campaignsByStatus: Record<string, number> = {}; totalAssets: allAssets.length`))
    check("M2 NEGATIVE (red at base) — both Overview reads' errors are read (a refused calendar or task read fails the action) and no tenant fails closed",
      /upcomingEventsResult\.error/.test(body) && /pendingTasksResult\.error/.test(body) && /if \(!brokerageId\) return \{ success: false/.test(body))
    const client = code("app/dashboard/marketing/studio/marketing-studio-client.tsx")
    const iface = client.slice(client.indexOf("interface DashboardData"), client.indexOf("}", client.indexOf("interface DashboardData")) + 1)
    check("M3 NEGATIVE (red at base) — the studio's DashboardData type no longer declares the four counters", iface.length > 20 && !COUNTERS.test(iface), iface.slice(0, 300))
  }

  // ═══ S · one name for the sendable copy ════════════════════════════════════════════════════════════════════════════
  section("S · \"shareable copy\" — the sentences a person reads name the sendable deck copy as the studio does")
  {
    const FILES = ["lib/documents/artifact-producer.ts", "app/actions/artifact-pdf-actions.ts", "lib/listing-presentation/meeting-kit.ts", "lib/documents/presentation-deck.ts"]
    const SAID = /\bseller copy\b/i
    const hits: string[] = []
    for (const f of FILES) for (const lit of stringLiterals(raw(f))) if (SAID.test(lit.text)) hits.push(`${f}: "${lit.text.slice(0, 90)}"`)
    check(`S1 NEGATIVE (red at base) — no string a person reads in the deck door's ${FILES.length} files says "seller copy" (the studio's label is "Shareable copy")`, hits.length === 0 && FILES.every((f) => raw(f).length > 0), hits)
    check("S1 POSITIVE CONTROL — the finder reads string literals and sees the old sentence in a specimen", stringLiterals(`const R = "never sent by any channel. Send the seller copy instead"`).some((l) => SAID.test(l.text))
      && !stringLiterals(`// the seller copy (a comment is not a sentence a person reads)\nconst x = 1`).some((l) => SAID.test(l.text)))
    const ap = raw("lib/documents/artifact-producer.ts")
    check("S2 the private-copy refusal tells the agent to \"Send the shareable copy instead\"", /PRIVATE_MEETING_COPY_REFUSAL = "[^"]*Send the shareable copy instead"/.test(ap))
  }

  // ═══ F · the team books ═══════════════════════════════════════════════════════════════════════════════════════════
  section("F · /dashboard/financials/team — this month's team revenue and expenses, read team-scoped; unread is said")
  {
    const W = await load("lib/finance/team-pl-writer.ts")
    const books = fn(W, "readTeamMonthBooks")
    const D = await load("lib/format/dates.ts")
    const now = new Date("2026-12-14T15:00:00Z")
    const period = fn(D, "monthLabel") ? D.monthLabel(now) : "2026-12"
    const seed = () => ({
      team_earnings: [
        { id: "e1", brokerage_id: TENANT, team_id: TEAM, period_type: "mtd", period_label: period, gross_commission: 18450 },
        { id: "e2", brokerage_id: TENANT, team_id: OTHER_TEAM, period_type: "mtd", period_label: period, gross_commission: 99999 },
        { id: "e3", brokerage_id: OTHER_TENANT, team_id: TEAM, period_type: "mtd", period_label: period, gross_commission: 77777 },
      ],
      business_expenses: [
        { id: "x1", brokerage_id: TENANT, team_id: TEAM, agent_id: null, amount: 1200.5, expense_date: "2026-12-03" },
        { id: "x2", brokerage_id: TENANT, team_id: TEAM, agent_id: null, amount: 300, expense_date: "2026-12-10" },
        { id: "x3", brokerage_id: TENANT, team_id: TEAM, agent_id: AGENT, amount: 5000, expense_date: "2026-12-05" },
        { id: "x4", brokerage_id: TENANT, team_id: OTHER_TEAM, agent_id: null, amount: 4000, expense_date: "2026-12-05" },
        { id: "x5", brokerage_id: TENANT, team_id: null, agent_id: null, amount: 6000, expense_date: "2026-12-05" },
        { id: "x6", brokerage_id: TENANT, team_id: TEAM, agent_id: null, amount: 700, expense_date: "2026-11-28" },
        { id: "x7", brokerage_id: OTHER_TENANT, team_id: TEAM, agent_id: null, amount: 900, expense_date: "2026-12-05" },
      ],
    })
    if (books) {
      const r = await books(memSupabase(seed()) as any, { brokerageId: TENANT, teamId: TEAM, now })
      check("F1 NEGATIVE (red at base) — this team's month: revenue 18,450 and expenses 1,500.50 (not another team's, the brokerage's, an agent's, last month's or another tenant's)",
        r.grossCommissionMtd === 18450 && r.expensesMtd === 1500.5 && r.unread.length === 0, r)
      const refused = await books(memSupabase(seed(), { refuse: { business_expenses: "permission denied for table business_expenses" } }) as any, { brokerageId: TENANT, teamId: TEAM, now })
      check("F2 NEGATIVE — a refused expenses read is null with a sentence (never $0), and the revenue still reads", refused.expensesMtd === null && refused.grossCommissionMtd === 18450 && refused.unread.some((s: string) => /expenses couldn.t be read/.test(s)), refused)
      const none = await books(memSupabase({ team_earnings: [], business_expenses: [] }) as any, { brokerageId: TENANT, teamId: TEAM, now })
      check("F2 POSITIVE CONTROL — no summary row yet is null revenue (not computed), while zero logged expenses is a real $0", none.grossCommissionMtd === null && none.expensesMtd === 0 && none.unread.length === 0, none)
    } else check("F1 NEGATIVE (red at base) — readTeamMonthBooks exists", false, absent("readTeamMonthBooks"))
    const tp = code("app/dashboard/financials/team/page.tsx")
    const ZERO = /\b(pendingCommissions|expensesMTD)\s*:\s*0\b/
    check("F3 NEGATIVE (red at base) — the team page hard-codes no 0 for pending commissions or expenses and reads readTeamMonthBooks", !ZERO.test(tp) && /\breadTeamMonthBooks\(/.test(tp), tp.match(ZERO)?.[0] ?? "none")
    check("F3 POSITIVE CONTROL — the finder sees the base literal", ZERO.test(`pendingCommissions: 0, expensesMTD: 0`))
  }

  // ═══ C · one vendor-category label map ══════════════════════════════════════════════════════════════════════════════
  section("C · vendor categories — ONE label map (lib/kernel/vendor-categories.ts VENDOR_CATEGORY_LABELS), read by every portal screen")
  {
    const VC = await load("lib/kernel/vendor-categories.ts"), PL = await load("app/components/layout/plain-label.ts")
    const pl = fn(PL, "plainLabel")
    const kernel: Record<string, string> | null = VC.VENDOR_CATEGORY_LABELS ?? null
    if (pl && kernel && Array.isArray(VC.VENDOR_CATEGORIES)) {
      const portalMap = PL.VENDOR_CATEGORY_LABEL ?? kernel // what the portal reads: plain-label's map where one stands, else the kernel's
      const disagree = (VC.VENDOR_CATEGORIES as string[]).filter((c) => pl(portalMap, c) !== kernel[c]).map((c) => `${c}: portal "${pl(portalMap, c)}" vs "${kernel[c]}"`)
      check("C1 NEGATIVE (red at base) — every category reads the same on the portal as in the vendor directory (base: title \"Title\" vs \"Title Company\", surveyor, …)", disagree.length === 0, disagree.slice(0, 6))
      check("C1 POSITIVE CONTROL — the comparison sees a disagreement when two maps differ", pl({ title: "Title" }, "title") !== kernel.title)
      check("C2 the survivor is complete (a label for each of the CHECK's categories) and in the shell's sentence case, acronyms kept",
        (VC.VENDOR_CATEGORIES as string[]).every((c) => typeof kernel[c] === "string" && kernel[c].length > 0) && kernel.pest_control === "Pest control" && kernel.title === "Title company" && kernel.hvac === "HVAC" && kernel["3d_tour"] === "3D tour")
    } else check("C1 the label modules load", false, VC.__err ?? PL.__err)
    const DUP = /export const VENDOR_CATEGORY_LABEL\b/
    const plSrc = code("app/components/layout/plain-label.ts")
    check("C3 NEGATIVE (red at base) — the duplicate map is gone from plain-label.ts and its tombstone names the survivor at file:line",
      !DUP.test(plSrc) && /lib\/kernel\/vendor-categories\.ts:\d+ VENDOR_CATEGORY_LABELS/.test(raw("app/components/layout/plain-label.ts")))
    check("C3 POSITIVE CONTROL — the duplicate finder sees the base declaration", DUP.test(`export const VENDOR_CATEGORY_LABEL: Readonly<Record<string, string>> = {}`))
    const readers = ["app/components/portal/ContactVendorToolkitCard.tsx", "app/portal/[contactId]/lifetime-home.tsx", "app/portal/[contactId]/vendors/page.tsx"]
    const off = readers.filter((f) => !/plainLabel\(VENDOR_CATEGORY_LABELS,/.test(code(f)))
    check("C4 NEGATIVE (red at base) — the three portal screens that print a vendor category read the ONE map", off.length === 0, off)
    const vp = code("app/portal/[contactId]/vendors/page.tsx")
    check("C5 NEGATIVE (red at base) — the vendor page's category heading is words, never the raw key (\"pest_control\")", !/>\s*\{category\}\s*</.test(vp) && /plainLabel\(VENDOR_CATEGORY_LABELS, category/.test(vp))
  }

  // ═══ H · Market Intelligence, the assistant bar, deal health ═══════════════════════════════════════════════════════════
  section("H · plain words and live affordances on the listings, contacts and transactions screens")
  {
    const MI = await load("app/components/dashboard/listings/market-intelligence-panel.tsx")
    if (typeof MI.MarketIntelligencePanel === "function") {
      const off = render(h(MI.MarketIntelligencePanel, { city: "Port Wren", state: "FL", agentId: AGENT, aiConfigured: false }))
      const on = render(h(MI.MarketIntelligencePanel, { city: "Port Wren", state: "FL", agentId: AGENT, aiConfigured: true }))
      const disabled = (html: string) => (html.match(/<button[^>]*disabled=""/g) ?? []).length
      check("H1 NEGATIVE (red at base) — the button says \"Find underpriced homes\" (no \"Arbitrage\" anywhere a person reads)", /Find underpriced homes/.test(visible(on)) && !/arbitrage/i.test(visible(on)), visible(on).slice(0, 200))
      // Wave 159 round QZ (lane FR-C): the pin moved from "no AI provider is configured" (implementation wording, no next step) to
      // the ONE AI-off notice, which names who can turn it on. The rule is unchanged: off → the card says so, both buttons disabled.
      // Wave 159 round QZ pass 6 (lane TC): the pin moved again, to the stronger form of the same rule. The reviewer read a card of
      // two buttons that could never be pressed and a note naming only one of the two tools; off, the card is now ONE sentence
      // naming BOTH tools (aiOffNotice's plural form) and holds no button at all — nothing to press is stricter than two disabled.
      check("H2 NEGATIVE (red at base) — with no AI provider the card says so, naming both tools, and offers nothing to press", /Market predictions and underpriced-home scans are turned off for your brokerage — ask your broker to turn them on/.test(visible(off)) && (off.match(/<button\b/g) ?? []).length === 0, { text: visible(off).slice(0, 300), buttons: (off.match(/<button\b/g) ?? []).length })
      check("H2 POSITIVE CONTROL — with a provider, no unavailable line and both buttons live", !/turned off for/.test(visible(on)) && disabled(on) === 0, { disabled: disabled(on) })
    } else check("H1 the Market Intelligence panel loads", false, MI.__err)
    check("H2b the listings page tells the panel whether AI is configured (decided on the server)", /<MarketIntelligencePanel[\s\S]{0,200}aiConfigured=\{/.test(code("app/dashboard/listings/page.tsx")))
    const IA = await load("app/components/shared/intent-affordance.tsx")
    if (typeof IA.IntentAffordance === "function") {
      const empty = render(h(IA.IntentAffordance, { screen: "contacts", title: "Ask about your contacts", emptyBook: true }))
      const full = render(h(IA.IntentAffordance, { screen: "contacts", title: "Ask about your contacts" }))
      // Wave 159 round QZ (lane SC): the pin moved from "add or import your first records" to "add your first records" — the one
      // screen that passes emptyBook offers no import. The rule is unchanged: an empty book shows no example and says what to do first.
      check("H3 NEGATIVE (red at base) — on an EMPTY book the bar offers no example about records that do not exist (no \"follow up about the open house\") and says what to do first",
        !/open house/i.test(empty) && /add your first records/.test(visible(empty)), visible(empty).slice(0, 300))
      check("H3 POSITIVE CONTROL — with contacts, the bar still shows its example", /for example/.test(visible(full)) && /open house/i.test(full))
    } else check("H3 the assistant bar loads", false, IA.__err)
    check("H3b the CRM page tells the bar when the book is empty", /<IntentAffordance screen="contacts"[^>]*emptyBook=\{/.test(code("app/crm/page.tsx")))
    const SB = await load("app/dashboard/transactions/score-deal-button.tsx")
    if (typeof SB.ScoreDealButton === "function") {
      const html = render(h(SB.ScoreDealButton, { transactionId: "00000000-0000-4000-8000-000000000212" }))
      check("H4 NEGATIVE (red at base) — \"Not scored yet\" comes with a live \"Score now\" button", /Not scored yet/.test(visible(html)) && /<button[^>]*>[\s\S]*Score now/.test(html) && !/<button[^>]*disabled=""/.test(html), visible(html))
    } else check("H4 NEGATIVE (red at base) — the Score-now control exists", false, absent("ScoreDealButton"))
    const sbSrc = code("app/dashboard/transactions/score-deal-button.tsx"), tpage = code("app/dashboard/transactions/page.tsx")
    check("H5 the button is the deal page's own rescan door (rescanDealHealthAction — session caller, deal-work gate, tenant-pinned), and the table renders it where \"Not scored yet\" stood",
      /rescanDealHealthAction\(\{ transactionId \}\)/.test(sbSrc) && /<ScoreDealButton transactionId=\{tx\.id\}/.test(tpage) && !/<span[^>]*>Not scored yet<\/span>/.test(tpage))
    check("H5 POSITIVE CONTROL — the finder sees the base's bare span", /<span[^>]*>Not scored yet<\/span>/.test(`<span className="text-xs text-muted-foreground">Not scored yet</span>`))
  }

  // ═══ X · the preview fixture ═══════════════════════════════════════════════════════════════════════════════════════
  section("X · scripts/preview/fixtures.ts — consistent prices; the Academy, scripts, help and books in the writers' vocabularies")
  {
    const FX = await load("scripts/preview/fixtures.ts")
    const VOC = await load("scripts/check-vocabularies.ts")
    const DF = await load("lib/education/delivery-format.ts")
    const kind = fn(DF, "academyResourceType")
    if (fn(FX, "buildFixtures")) {
      const db = FX.buildFixtures() as Record<string, Row[]>
      const T = FX.TENANT, jordan = FX.PERSONAS?.agent
      const listingById = new Map((db.listings ?? []).map((l) => [l.id, l]))
      const OFF = (deal: Row, listing: Row | undefined) => !!listing && Math.abs(Number(deal.purchase_price) - Number(listing.list_price)) / Number(listing.list_price) > 0.05
      const bad = (db.transactions ?? []).filter((t) => t.listing_id && OFF(t, listingById.get(t.listing_id))).map((t) => `${t.property_address}: deal ${t.purchase_price} vs listed ${listingById.get(t.listing_id)?.list_price}`)
      check("X1 NEGATIVE (red at base) — every deal on a listing is priced within 5% of that listing (157 Tidewater Drive was $649,000 against $450,500)", bad.length === 0, bad)
      check("X1 POSITIVE CONTROL — the price finder flags the base pair", OFF({ purchase_price: 649000 }, { list_price: 450500 }))
      const cv = VOC.CHECK_VOCABULARIES ?? VOC.CHECK_VOCABULARY ?? VOC.default ?? null
      const allowed = (t: string, c: string) => (cv?.[t]?.[c] as string[] | undefined) ?? []
      const mods = (db.learning_modules ?? []).filter((m) => m.brokerage_id === T && m.status === "published")
      const WRITER_CHANNELS = ["article", "video"]
      check("X2 NEGATIVE (red at base) — Larkhaven's Academy has 4-6 published modules, each in a channel the writers produce (lib/education/delivery-format.ts) and a status the CHECK admits",
        mods.length >= 4 && mods.length <= 6 && mods.every((m) => (m.channels ?? []).every((c: string) => WRITER_CHANNELS.includes(c)) && allowed("learning_modules", "status").includes(m.status)), mods.map((m) => [m.title, m.channels, m.status]))
      const assigned = (db.learning_assignments ?? []).filter((a) => a.agent_user_id === jordan?.userId && mods.some((m) => m.id === a.module_id))
      check("X3 NEGATIVE (red at base) — some of them are assigned to Jordan, in the assignment CHECK's statuses", assigned.length >= 1 && assigned.every((a) => allowed("learning_assignments", "status").includes(a.status)), assigned.map((a) => a.status))
      const scripts = (db.video_scripts_library ?? []).filter((s) => s.brokerage_id === T && s.agent_id === jordan?.agentId && s.is_active === true)
      check("X4 NEGATIVE (red at base) — Jordan has three active video scripts: draft, pending_review and approved (CHECK vocabularies)",
        ["draft", "pending_review", "approved"].every((st) => scripts.some((s) => s.approval_status === st)) && scripts.every((s) => allowed("video_scripts_library", "script_type").includes(s.script_type)), scripts.map((s) => [s.approval_status, s.script_type]))
      const arts = (db.knowledge_articles ?? []).filter((a) => a.brokerage_id === T && a.status === "published")
      check("X5 NEGATIVE (red at base) — Larkhaven has 3-4 published help articles in the CHECK's categories", arts.length >= 3 && arts.length <= 4 && arts.every((a) => allowed("knowledge_articles", "category").includes(a.category)), arts.map((a) => a.category))
      const year = String(new Date(FX.NOW).getUTCFullYear())
      const ytdGross = (db.transactions ?? []).filter((t) => t.status === "closed" && String(t.actual_close_date) >= `${year}-01-01`).reduce((s, t) => s + Math.round(Number(t.purchase_price) * 0.03), 0)
      const annual = (db.brokerage_earnings ?? []).find((e) => e.brokerage_id === T && e.period_type === "annual")
      check("X6 the books' annual summary is folded from the fixture's own closings (gross 3%, 70/30) — the summary and the ledger agree",
        !!annual && annual.gross_commission_income === ytdGross && Math.abs(annual.agent_splits_paid + annual.brokerage_net - ytdGross) < 0.01 && allowed("brokerage_earnings", "period_type").includes(annual.period_type), { annual, ytdGross })
      const emails = JSON.stringify(Object.values(db)).match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/g) ?? []
      check("X7 the fixture writes no real-looking address (every email is on a reserved example domain)", emails.length > 0 && emails.every((e) => /\.example(\.invalid)?$|\.invalid$/.test(e)), emails.filter((e) => !/\.example(\.invalid)?$|\.invalid$/.test(e)).slice(0, 5))
      if (kind) {
        const counts = { sop: mods.filter((m) => kind(m.channels) === "sop").length, loom_link: mods.filter((m) => kind(m.channels) === "loom_link").length }
        check("X8 NEGATIVE (red at base) — the Academy page's category counts see the published modules (SOPs & Guides from article, Video Training from video)", counts.sop >= 1 && counts.loom_link >= 1, counts)
      } else check("X8 NEGATIVE (red at base) — academyResourceType exists", false, absent("academyResourceType"))
    } else check("X the fixture builds", false, FX.__err)
    if (kind) {
      check("X9 academyResourceType: video → loom_link, article or none → sop, a legacy old-vocabulary value passes through",
        kind(["video"]) === "loom_link" && kind(["article", "video"]) === "sop" && kind([]) === "sop" && kind(null) === "sop" && kind(["case_study"]) === "case_study")
    }
    check("X10 NEGATIVE (red at base) — getAcademyContent hands the page the page's vocabulary (academyResourceType), not the raw channel", /type:\s*academyResourceType\(/.test(code("app/actions/academy.ts")))
  }

  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_FL_PASS" : "WAVE159_FL_FAIL")
  console.log(`BLIND SPOTS: no browser — clicks, effects and the CRM page's own fetch do not run (the list row and the bar's emptyBook wiring are
  stripped-source checks over the real files); the team page, the studio dashboard action and the vendors page are judged by
  stripped source (their modules pull the whole app graph); the announcement door (item FA) is held by test:wave159-fa FA2, not here;
  the stale-vs-stalled rule (item 7) is not changed by this lane and so is not asserted.`)
  process.exit(failed === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); console.log("WAVE159_FL_FAIL"); process.exit(1) })
