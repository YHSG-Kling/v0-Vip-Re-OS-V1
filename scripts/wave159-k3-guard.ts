#!/usr/bin/env tsx
/**
 * scripts/wave159-k3-guard.ts — wave 159, lane 159K3. THE CONTACT PORTAL BY KERNEL PERSONA, AND THE SELLER PLAN DOOR.
 *
 * Owner, 2026-12-07 (OC-19): "make sure that the contact portals layout and education is by the kernel personas listed." A contact
 * has ONE type (Buyer · Seller · Buyer and Seller · Lifetime Customer); everything else is a PERSONA from the kernel union
 * (lib/kernel/types.ts Persona). A persona shapes what the portal shows and teaches; it never widens access.
 *
 * DRIVEN (real modules of the tree under test, ROOT):
 *   §A  OC-19 — lib/portal/persona-config.ts resolvePortalExperience for the four types × personas, the registry covers every
 *       kernel persona (derived from the union's own source, never hand-listed), a persona never widens (the kernel's layout
 *       resolver reads no persona; the experience carries words only), fair-housing words absent (with a positive control), and
 *       the REAL PortalPersonaGuide / MilestoneEducationPanel rendered to markup.
 *   §B  the 159D handoff (1) — the REAL page app/portal/listing-plan/[id]/page.tsx rendered over an in-memory tenant: an anonymous
 *       scan sees no pricing, no appointment time, no persona; another tenant's / another plan's / an expired / a forged share token
 *       is refused; the seller's own share link and the seller's own signed-in session see the private estimate; a version never
 *       printed opens nothing; a chapter whose clip is not verified playable reads "being prepared".
 *   §C  the 159D handoff (2) — once the home is public, the Just Listed postcard / sign code opens the PUBLIC listing (the same code
 *       row, re-routed by the scan door); before that, or for any other piece, or another tenant's listing, it does not.
 *   §D  the 159D handoff (3) — approving the seventh box-kit piece through the ONE approval door (approveArtifact) re-enters the
 *       booking chain's order step: six approvals → no order; the seventh → ONE order naming the seven approved files and the
 *       versioned packet; a second approval run → no second order; with no contracted provider (the production default) → no paid
 *       print, the agent told why. The provider is a COUNTED, SIMULATED fixture.
 *   §E  G159-18 — the portal answer door (lib/portal/question-answer-decision.ts, wave 155F, the survivor): a grounded question is
 *       answered from verified knowledge; an unknown one ABSTAINS (a fabricated figure is stripped) and the assigned agent is
 *       notified with one task; a question about one's own deal never reads another contact's or another tenant's deal; a
 *       general question may count toward a topic, a personal one never does.
 *   §F  wiring (stripped source): the buyer pack's button and server door, the seller share link on the agent's plan screen.
 *
 * SIMULATED: the database is scripts/in-memory-supabase.ts; the session is a stub; the box-kit provider is a counted fixture; the
 * knowledge base and the model draft are fixtures. No send, no provider, no charge, no network.
 * RED AT BASE: W159K3_ROOT=<pre-lane tree>.
 * Run: NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-k3-guard.ts
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W159K3_ROOT || process.cwd()
const ORIGIN = "https://app.test"
process.env.NEXT_PUBLIC_APP_URL = ORIGIN
process.env.SECRETS_ENCRYPTION_KEY = "k3-guard-test-key-not-a-secret-0123456789"
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const src = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? stripComments(readFileSync(p, "utf8")) : "" }
const code = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? blankStrings(stripComments(readFileSync(p, "utf8"))) : "" }

// ── ids (fake) ───────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001593`
const B1 = u("b", 1), B2 = u("b", 2)
const U_AGENT = u("a", 1), U_AGENT2 = u("a", 2), A1 = u("e", 1)
const C1 = u("c", 1), C2 = u("c", 2), C3 = u("c", 3)
const P1 = u("f", 1), P2 = u("f", 2), P3 = u("f", 3)
const E1 = u("d", 1), E3 = u("d", 3)
const R1 = u("9", 1)
const L1 = u("1", 1), L2 = u("1", 2)
const T1 = u("7", 1), T2 = u("7", 2)
const NOW = new Date(Math.floor(Date.now() / 3_600_000) * 3_600_000)
const iso = (h: number) => new Date(NOW.getTime() + h * 3_600_000).toISOString()

// ── seams ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__K3 = { mem: null as MemClient | null, authUser: null as null | { id: string; email: string } }
const REACT_URL = JSON.stringify(pathToFileURL(createRequire(join(ROOT, "package.json")).resolve("react")).href)
const real = (rel: string) => JSON.stringify(pathToFileURL(join(ROOT, rel)).href)
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__K3.mem }",
  "@/lib/supabase/server": "export async function createClient(){ const K = globalThis.__K3; return { auth: { getUser: async () => ({ data: { user: K.authUser }, error: null }) }, from: (t) => K.mem.from(t) } }",
  "next/link": `import * as R from ${REACT_URL}; export default function Link(p){ const { href, children, prefetch, ...rest } = p; return R.createElement('a', { ...rest, href: typeof href === 'string' ? href : String(href?.pathname ?? '') }, children) }`,
  "next/navigation": "export function notFound(){ throw new Error('NOT_FOUND') }; export function redirect(u){ throw new Error('REDIRECT ' + u) }; export const usePathname = () => '/'; export const useRouter = () => ({ push(){}, refresh(){} }); export const useSearchParams = () => new URLSearchParams()",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}",
  "@/lib/learning-router/milestone-gated-modules": "export async function resolveMilestoneGatedFeed(){ return { unlocked: [], upcoming: [], currentMilestone: null } }",
  "@/lib/providers/dispatch": "export async function dispatchEmail(){ throw new Error('no send in the k3 guard') }",
  "@/lib/storage/signed-doc-url": `export * from ${real("lib/storage/signed-doc-url.ts")}; export async function grantDoorLinksInText(_s, t){ return { ok: true, text: t } }`,
  "@/lib/platform/site-url": `export function siteUrl(){ return ${JSON.stringify(ORIGIN)} }`,
  "@/lib/kernel/event-fanout": "export async function writePortalUpdate(){}",
  "@/lib/events/lifecycle-event-core": "export async function recordLifecycleEvent(){ return { ok: true, deduped: false, event: { id: 'evt' }, dispatched: true } }",
  "@/lib/events/dispatcher-registry": "export function getRegisteredEventDispatcher(){ return async () => {} }",
  "@/lib/orchestrator/internal": "export async function orchestrateEvent(){}",
  "@/lib/workflow-orchestrator/engine": "export async function cancelRun(){ return { success: true } }",
  "@/lib/kernel/notification-engine": "export async function processKernelEvent(){ return {} }",
  "@/lib/kernel/write-sentinel": "export async function sentinelWrite(_s, q){ const r = await q; return !r.error }; export async function recordBestEffortLoss(){}",
  "@/lib/billing/billing-access": "export async function mayUseAndAfford(){ return { allowed: true, reason: 'ok', plan: null, remainingBudget: null } }; export const BILLING_NOTICE_SOURCES = new Set()",
  "@/lib/ai/generate": "export async function generateAIText(){ throw new Error('no model in the k3 guard') }",
  "@/lib/video/cma-reel-orchestrator": "export const CMA_REEL_COMPOSITION_ID = 'CMAReel'; export async function enqueueCmaReelRender(){ return { ok: false } }",
}
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/components/") ? (aliasPath(`app/components/${spec.slice(13)}`) ?? aliasPath(spec.slice(2))) : spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? next(pathToFileURL(aliased).href, ctx) : next(spec, ctx)
  },
})
const tryLoad = async (p: string): Promise<any> => {
  if (!existsSync(join(ROOT, p))) { console.log(`  · ${p} does not exist in ${ROOT}`); return null }
  try { return await import(pathToFileURL(join(ROOT, p)).href) } catch (e) { console.log(`  · ${p} not loadable here (${(e as Error).message.slice(0, 300)})`); return null }
}
let quietDepth = 0
let saved: any = null
const quiet = async <T = any,>(f: () => Promise<T>): Promise<T> => {
  if (quietDepth++ === 0) { saved = [console.warn, console.error, console.log]; console.warn = () => {}; console.error = () => {}; console.log = () => {} }
  try { return await f() } finally { if (--quietDepth === 0) { [console.warn, console.error, console.log] = saved } }
}
async function drive(f: () => Promise<any>): Promise<{ r: any; threw: string | null }> {
  try { return { r: await quiet(f), threw: null } } catch (e) { return { r: undefined, threw: (e as Error)?.message ?? String(e) } }
}
const fn = (m: any, k: string) => (m && typeof m[k] === "function" ? m[k] : null)
/** Visible text of rendered markup (tags dropped, entities decoded). */
const textOf = (html: string) => html.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<[^>]+>/g, " ").replace(/&#x27;|&#39;/g, "'").replace(/&quot;/g, "\"").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim()

/** Fair-housing steering words a portal's education must never carry (the copy audit's own example first). */
const STEERING = [/good schools/i, /safe (?:neighbou?rhood|area)/i, /family[- ]friendly/i, /\bchurch/i, /\bethnic/i, /\bexclusive (?:community|neighbou?rhood)/i, /\byoung (?:families|couples)\b/i, /\bcrime\b/i]
const steeringHits = (s: string) => STEERING.filter((re) => re.test(s)).map(String)

async function main() {
  const React = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  const html = (el: any) => renderToStaticMarkup(el)
  // A tree outside this checkout (the base) compiles JSX with the classic runtime: give it the one React.
  G.React = (React as any).default ?? React

  const pc = await tryLoad("lib/portal/persona-config.ts")
  const panel = await tryLoad("app/components/portal/milestone-education-panel.tsx")
  const pp = await tryLoad("lib/listing-presentation/presell-policy.ts")
  const bkp = await tryLoad("lib/listing-presentation/box-kit-pieces.ts")
  const planPage = await tryLoad("app/portal/listing-plan/[id]/page.tsx")
  const prod = await tryLoad("lib/documents/artifact-producer.ts")
  const chain = await tryLoad("lib/workflow-orchestrator/chains/listing-appt-prep.ts")
  const qad = await tryLoad("lib/portal/question-answer-decision.ts")
  const qrc = await tryLoad("lib/marketing/qr-contract.ts")
  const lss = await tryLoad("lib/listings/listing-status-sync.ts")

  // ═══ §A — OC-19: THE PORTAL'S LAYOUT AND EDUCATION BY KERNEL PERSONA ═══════════════════════════════════════════════════
  section("§A OC-19 — contact portal layout and education by the kernel persona registry")
  const kernelUnion = (() => {
    const t = src("lib/kernel/types.ts")
    const m = /export type Persona\s*=([\s\S]*?)(?:\n\n|\nexport )/.exec(t)
    return m ? [...m[1].matchAll(/"([a-z_]+)"/g)].map((x) => x[1]) : []
  })()
  check("CONTROL — the kernel Persona union is read from its own source (≥ 14 members, investor and military among them)", kernelUnion.length >= 14 && kernelUnion.includes("investor") && kernelUnion.includes("military"), kernelUnion)
  const resolve = fn(pc, "resolvePortalExperience")
  const guideReg = pc?.PERSONA_PORTAL_GUIDE as Record<string, { label: string; needs: string[]; terms: Array<{ term: string; plain: string }> }> | undefined
  check("OC-19 (red at base) — the portal guide registry EXTENDS the kernel persona union: every kernel persona has an entry, and no entry names a persona the kernel lacks",
    !!guideReg && kernelUnion.every((p) => !!guideReg[p]) && Object.keys(guideReg).every((k) => kernelUnion.includes(k)), guideReg ? Object.keys(guideReg) : "absent")
  check("OC-19 (red at base) — every situation persona (all but `other`) carries real needs and plain-English terms — no empty education",
    !!guideReg && kernelUnion.filter((p) => p !== "other").every((p) => guideReg[p].needs.length >= 2 && guideReg[p].terms.length >= 2 && guideReg[p].terms.every((t) => t.plain.length >= 40)),
    guideReg ? kernelUnion.filter((p) => p !== "other" && !(guideReg[p]?.needs.length >= 2 && guideReg[p]?.terms.length >= 2)) : null)
  check("OC-19 (red at base) — the registry is keyed by the kernel type (Record<Persona, …>) and imports it — no second persona list (stripped source)",
    /PERSONA_PORTAL_GUIDE\s*:\s*Readonly<Record<Persona,/.test(code("lib/portal/persona-config.ts")) && /type Persona\b/.test(code("lib/portal/persona-config.ts").split("\n").find((l) => /lib\/kernel\/types/.test(src("lib/portal/persona-config.ts")) && /^import/.test(l) && /Persona/.test(l)) ?? ""))
  const types = ["buyer", "seller", "both", "lifetime_customer"]
  const exp = (contactType: string | null, persona: string | null, view?: string) => (resolve ? resolve({ contactType, persona, view }) : null)
  const titles = types.map((t) => exp(t, null)?.title)
  check("OC-19 (red at base) — the four contact types drive four different journeys (Buyer · Seller · Buyer and Seller · Lifetime Customer)",
    new Set(titles).size === 4 && titles.every(Boolean) && exp("both", null)?.contactType === "buyer_and_seller" && exp("lifetime_customer", null)?.contactType === "lifetime_customer", titles)
  const mil = exp("buyer", "military"), inv = exp("buyer", "investor"), ft = exp("buyer", "first_time"), divS = exp("seller", "divorce"), relS = exp("seller", "relocated"), proS = exp("seller", "probate")
  const terms = (e: any) => (e?.terms ?? []).map((t: any) => t.term)
  check("OC-19 POSITIVE (red at base) — persona shapes the education: a military buyer is taught PCS / VA loan / BAH; an investor cap rate / cash flow / 1031; a first-time buyer down payment assistance / PMI",
    terms(mil).includes("VA loan") && terms(mil).some((t: string) => /^PCS/.test(t)) && terms(inv).includes("Cap rate") && terms(inv).includes("1031 exchange") && terms(ft).includes("Down payment assistance") && mil?.personaLabel === "Military move (PCS)",
    { mil: terms(mil), inv: terms(inv), ft: terms(ft) })
  check("OC-19 POSITIVE (red at base) — the same persona on another TYPE keeps the persona and changes the journey (military buyer vs military lifetime customer)",
    exp("lifetime_customer", "military")?.title === "Your home, after closing" && terms(exp("lifetime_customer", "military")).includes("VA loan") && mil?.title === "Your home search")
  check("OC-19 POSITIVE (red at base) — the persona's own words lead, then the journey's; each term once (a seller during a separation, relocating, inherited)",
    terms(divS)[0] === "Both signatures" && terms(relS)[0] === "Remote online notarization" && terms(proS)[0] === "Personal representative (executor)" && new Set(terms(divS).map((t: string) => t.toLowerCase())).size === terms(divS).length)
  check("OC-19 — a stored layout key resolves to the same kernel persona (military_buyer → military; empty_nester → downsize); an unknown persona is none, never guessed",
    exp("buyer", "military_buyer")?.persona === "military" && exp("seller", "empty_nester")?.persona === "downsize" && exp("buyer", "astronaut")?.persona === null && (exp("buyer", "astronaut")?.needs ?? [1]).length === 0)
  const allowedKeys = ["contactType", "persona", "personaLabel", "layoutKey", "title", "intro", "needs", "terms", "journeyTools"].sort()
  const allExp = resolve ? kernelUnion.flatMap((p) => types.map((t) => exp(t, p))) : []
  check("OC-19 NEGATIVE (red at base) — a persona NEVER widens access: for every kernel persona × every type the experience carries words only (no layouts, modules, scope, tenant or record ids)",
    allExp.length === kernelUnion.length * 4 && allExp.every((e) => JSON.stringify(Object.keys(e).sort()) === JSON.stringify(allowedKeys)), allExp[0] ? Object.keys(allExp[0]) : null)
  const portalSrc = code("lib/kernel/portal.ts")
  const personaReaders = (s: string) => (s.match(/contact_persona|\bpersona\b/g) ?? []).length
  check("CONTROL — the persona-reader finder sees a persona read when one is there", personaReaders(blankStrings(stripComments('const x = row.contact_persona; if (persona) {}'))) >= 2)
  check("OC-19 NEGATIVE — the kernel's layout resolver (lib/kernel/portal.ts: which layouts and modules a contact may open) reads NO persona — type and deals decide access, the persona only the words",
    portalSrc.length > 1000 && personaReaders(portalSrc) === 0, personaReaders(portalSrc))
  check("OC-19 NEGATIVE — a non-consumer stored type (vendor / sphere / referral partner) is not one of the four: it gets the journey of the layout the kernel already chose, never a wider one",
    fn(pc, "portalContactTypeOf")?.("vendor") === null && fn(pc, "portalContactTypeOf")?.("sphere") === null && exp("vendor", "investor", "lifetime")?.contactType === "lifetime_customer")
  const allText = guideReg ? JSON.stringify(guideReg) + JSON.stringify(pc?.JOURNEY_PORTAL_GUIDE ?? {}) : ""
  check("CONTROL — the steering finder flags the copy audit's own example (\"near good schools\") and a safe-neighbourhood phrase", steeringHits("homes near good schools in a safe neighborhood").length >= 2)
  check("OC-19 / fair housing NEGATIVE — no portal education text steers by schools, safety, family status, religion or ethnicity", allText.length > 2000 && steeringHits(allText).length === 0, steeringHits(allText))
  check("OC-26 — nationwide: a rule that differs by place says so (state / county) rather than stating one state's rule", /differ[s]? by state/.test(allText) && /county/i.test(allText))

  const Guide = fn(panel, "PortalPersonaGuide")
  if (Guide && mil && divS) {
    const m1 = html(Guide({ experience: mil }))
    const t1 = textOf(m1)
    check("OC-19 RENDERED (red at base) — the REAL PortalPersonaGuide draws the military buyer's journey, needs and plain-English terms, as a labelled landmark with a definition list",
      /Your home search/.test(t1) && /Military move \(PCS\)/.test(t1) && /VA loan/.test(t1) && /<section aria-labelledby="portal-guide-buyer"/.test(m1) && /<dl/.test(m1) && /<h2 id="portal-guide-buyer"/.test(m1), t1.slice(0, 300))
    const m2 = textOf(html(Guide({ experience: exp("lifetime_customer", null) })))
    check("OC-19 RENDERED — with no persona the guide still teaches the journey and shows no situation section", /Your home, after closing/.test(m2) && /Homestead exemption/.test(m2) && !/What we will focus on/.test(m2))
  } else check("OC-19 RENDERED (red at base) — PortalPersonaGuide exists", false)

  // The education panel the three homes render — the REAL server component over the in-memory tenant.
  const Panel = fn(panel, "MilestoneEducationPanel")
  G.__K3.mem = memSupabase({ contacts: [{ id: C3, brokerage_id: B1, contact_type: "buyer", contact_persona: "investor", email: "buyer.three@example.test" }] })
  if (Panel) {
    const el = await drive(() => Panel({ contactId: C3, view: "buyer" }))
    const t = el.r ? textOf(html(el.r)) : ""
    check("OC-19 RENDERED (red at base) — the REAL MilestoneEducationPanel on the buyer home leads with THIS contact's guide (type buyer, persona investor, read with the session)",
      /Your home search/.test(t) && /Buying as an investment/.test(t) && /Cap rate/.test(t), el.threw ?? t.slice(0, 300))
    const noView = await drive(() => Panel({ contactId: C3 }))
    check("OC-19 — without a view the panel is the lessons only (unchanged for any caller that did not opt in)", noView.r === null)
  } else check("OC-19 RENDERED (red at base) — MilestoneEducationPanel loads", false)
  const homes = ["buyer", "seller", "lifetime"].map((v) => [v, src(`app/portal/[contactId]/${v}-home.tsx`)] as const)
  check("OC-19 WIRING (red at base) — the buyer, seller and lifetime homes each pass their kernel view to the education panel (stripped source)",
    homes.every(([v, s]) => new RegExp(`<MilestoneEducationPanel[^>]*view="${v}"`).test(s)), homes.map(([v, s]) => [v, /view="/.test(s)]))

  // ═══ §B — THE SELLER PLAN DOOR: WHO IS LOOKING ═══════════════════════════════════════════════════════════════════════════
  section("§B the seller plan page (handoff 1): anonymous scan, share tokens, the seller's session")
  const netSheet = [
    { pricePoint: "conservative", listPrice: 405000, estimatedCommission: null, estimatedClosingCosts: 9100, estimatedSellerProceeds: 171234, totalsExcludeCommission: true },
    { pricePoint: "target", listPrice: 425000, estimatedCommission: null, estimatedClosingCosts: 9500, estimatedSellerProceeds: 187654, totalsExcludeCommission: true },
    { pricePoint: "aspirational", listPrice: 445000, estimatedCommission: null, estimatedClosingCosts: 9900, estimatedSellerProceeds: 204321, totalsExcludeCommission: true },
  ]
  const seedPlan = (): Record<string, Row[]> => ({
    listing_presentations: [
      { id: P1, brokerage_id: B1, contact_id: C1, agent_user_id: U_AGENT, property_address: "12 Harbor Lane, Fairview", state: "NC", appointment_at: iso(400), appointment_id: E1, presentation_type: "listing", status: "ready", delivery_approved_at: iso(-24), slide_deck: [{ title: "Welcome", layout: "title", content: {} }], net_sheet: netSheet },
      { id: P2, brokerage_id: B1, contact_id: C2, agent_user_id: U_AGENT, property_address: "9 Elm Court, Fairview", state: "NC", appointment_at: iso(220), appointment_id: null, presentation_type: "listing", status: "ready", delivery_approved_at: iso(-24), slide_deck: [], net_sheet: netSheet },
    ],
    presentation_sections: [
      { id: u("5", 1), brokerage_id: B1, presentation_id: P1, section_key: "welcome", section_order: 1, title: "Welcome to your plan", body: { note: "We start with you." }, status: "delivered", channel: "portal", render_id: R1 },
      { id: u("5", 2), brokerage_id: B1, presentation_id: P1, section_key: "marketing", section_order: 2, title: "How we will market your home", body: {}, status: "delivered", channel: "both", render_id: null },
    ],
    remotion_composition_renders: [{ id: R1, brokerage_id: B1, render_status: "succeeded", output_url: "https://media.test/welcome.mp4", thumbnail_url: "https://media.test/welcome.jpg", input_props: { bullets: ["A plan built around your goals"] } }],
    calendar_events: [{ id: E1, brokerage_id: B1, status: "confirmed" }],
    contacts: [
      { id: C1, brokerage_id: B1, email: "seller.one@example.test", contact_type: "seller", contact_persona: "divorce", deleted_at: null },
      { id: C2, brokerage_id: B1, email: "seller.two@example.test", contact_type: "seller", contact_persona: null, deleted_at: null },
    ],
    seller_intakes: [], property_upgrades: [], qr_codes: [], generated_documents: [],
    users: [{ id: U_AGENT, brokerage_id: B1, first_name: "Jordan", last_name: "Rivera", user_type: "agent" }],
    brokerages: [{ id: B1, name: "Harbourview Homes" }, { id: B2, name: "Other Tenant Realty" }],
  })
  G.__K3.mem = memSupabase(seedPlan())
  const mem = G.__K3.mem as MemClient
  const acc0 = fn(bkp, "readSellerPacketAccess") ? await drive(() => bkp.readSellerPacketAccess(mem, { presentationId: P1, linkVersion: null })) : { r: null, threw: "absent" }
  const v: string | null = acc0.r?.currentVersion ?? null
  check("FIXTURE — the plan's current kit version is read by 159D's own reader (not computed here)", !!v && /^[a-f0-9]{16}$/.test(v), acc0)
  if (v) {
    mem.tables.qr_codes.push({ id: u("8", 1), brokerage_id: B1, slug: "sign-p1", label: `artifact:listing_presentations:${P1}:mail_panel:tenant:box_kit:just_listed_sign:x`, target_url: `${ORIGIN}/portal/listing-plan/${P1}?v=${v}`, mint_context: { variant: `box_kit:just_listed_sign:${E1}`, contact_id: C1, source_table: "listing_presentations", asset_id: P1 } })
    mem.tables.generated_documents.push({ id: u("6", 90), brokerage_id: B1, document_type: "seller_net_sheet", metadata: { artifact: { kind: "seller_net_sheet", sha256: "ab".repeat(32), version: 1, approval: { sha256: "ab".repeat(32), version: 1, at: iso(-30) }, superseded_by: null, storage: { bucket: "documents", path: "est/p1.pdf", ref: "docref://documents/est/p1.pdf" }, detail: { presentation_id: P1 }, deliveries: [{ channel: "portal", recipient: `contact:${C1}`, receipt: v, sha256: "ab".repeat(32) }] } } })
  }
  const Page = planPage?.default
  const render = async (q: Record<string, string>, user: null | { id: string; email: string } = null) => {
    G.__K3.authUser = user
    const d = await drive(async () => html(await Page({ params: Promise.resolve({ id: P1 }), searchParams: Promise.resolve(q) })))
    G.__K3.authUser = null
    return { html: d.r ?? "", text: textOf(d.r ?? ""), threw: d.threw }
  }
  const sign = fn(pp, "signSellerPlanShare")
  const tok = (o: Partial<{ brokerageId: string; presentationId: string; contactId: string; kitVersion: string; now: Date }>) => sign ? sign({ brokerageId: B1, presentationId: P1, contactId: C1, kitVersion: v ?? "", now: NOW, ...o }) : null
  const PRICE = /Your private estimate|Open your estimate|est%2Fp1\.pdf|est\/p1\.pdf/
  if (Page && v) {
    const anon = await render({ v })
    check("HANDOFF 1 — an anonymous scan of the yard sign / postcard opens the price-free plan (the chapters render)", /Welcome to your plan/.test(anon.text) && /How we will market your home/.test(anon.text), anon.threw ?? anon.text.slice(0, 200))
    check("HANDOFF 1 NEGATIVE — the anonymous scan sees NO pricing and NO net scenarios (the share IS recorded for this version, so only WHO is looking holds it back)",
      anon.html.length > 500 && !PRICE.test(anon.text) && !/\$4[0-4]5,000/.test(anon.text), anon.text.slice(0, 400))
    check("HANDOFF 1 NEGATIVE (red at base) — the anonymous scan sees no appointment time and no private situation (the persona label of a seller during a separation)",
      anon.html.length > 500 && !/We meet/.test(anon.text) && !/Selling during a separation/.test(anon.text) && !/Both signatures/.test(anon.text), anon.text.slice(0, 400))
    const own = await render({ v, s: tok({}) ?? "" })
    check("HANDOFF 1 POSITIVE (red at base) — the seller's own share link (issued by the agent for THIS plan, seller and version) links the APPROVED estimate file the agent shared, through the one document door, labelled an estimate",
      /Your private estimate/.test(own.text) && /href="\/api\/documents\/open\?ref=docref%3A%2F%2Fdocuments%2Fest%2Fp1\.pdf"/.test(own.html) && /Estimate/.test(own.text) && /We meet/.test(own.text), own.threw ?? own.text.slice(0, 400))
    check("HANDOFF 1 NEGATIVE — the plan's raw net_sheet column (seeded with figures) reaches NO viewer, the seller included: pricing is only the approved file", !/187,654|204,321|171,234/.test(own.text + anon.text))
    const doc = mem.tables.generated_documents.find((d) => d.document_type === "seller_net_sheet")!
    doc.metadata.artifact.sha256 = "cd".repeat(32)
    const stale = await render({ v, s: tok({}) ?? "" })
    doc.metadata.artifact.sha256 = "ab".repeat(32)
    check("HANDOFF 1 NEGATIVE — an estimate whose bytes changed after approval (approval no longer covers them) is not linked, even to the seller", PRICE.test(own.text) && !PRICE.test(stale.text))
    check("OC-19 POSITIVE (red at base) — the seller's plan teaches by THEIR persona once it is the seller looking (separation: both signatures, court order)",
      /Selling during a separation/.test(own.text) && /Both signatures/.test(own.text) && /Your home sale/.test(own.text))
    const other = await render({ v, s: tok({ brokerageId: B2 }) ?? "" })
    const otherPlan = await render({ v, s: tok({ presentationId: P2 }) ?? "" })
    const otherSeller = await render({ v, s: tok({ contactId: C2 }) ?? "" })
    const expired = await render({ v, s: tok({ now: new Date(NOW.getTime() - 40 * 86_400_000) }) ?? "" })
    const forged = await render({ v, s: String(tok({}) ?? "x.y").replace(/.$/, (c: string) => (c === "A" ? "B" : "A")) })
    check("HANDOFF 1 NEGATIVE — another TENANT's share token is refused: no pricing, no persona (paired with the positive above, red at base through it)",
      !!own.text && PRICE.test(own.text) && !PRICE.test(other.text) && !/Selling during a separation/.test(other.text) && /Welcome to your plan/.test(other.text), other.text.slice(0, 200))
    check("HANDOFF 1 NEGATIVE — another plan's token, another seller's token, an expired token and a forged token are each refused (no pricing)",
      PRICE.test(own.text) && [otherPlan, otherSeller, expired, forged].every((x) => !PRICE.test(x.text) && x.html.length > 500), [otherPlan, otherSeller, expired, forged].map((x) => PRICE.test(x.text)))
    const session = await render({ v }, { id: u("a", 9), email: "Seller.One@example.test" })
    const wrongSession = await render({ v }, { id: U_AGENT2, email: "someone.else@example.test" })
    check("HANDOFF 1 POSITIVE (red at base) — the seller's own signed-in session (e-mail match, same tenant) sees the private estimate", PRICE.test(session.text), session.threw ?? session.text.slice(0, 300))
    check("HANDOFF 1 NEGATIVE — another signed-in person (not the seller) sees no pricing", PRICE.test(session.text) && !PRICE.test(wrongSession.text))
    const share = mem.tables.generated_documents.pop()
    const unshared = await render({ v, s: tok({}) ?? "" })
    mem.tables.generated_documents.push(share!)
    check("HANDOFF 1 NEGATIVE — the seller's valid link before the agent shared the approved estimate for this version: the plan, no pricing", /Welcome to your plan/.test(unshared.text) && !PRICE.test(unshared.text) && PRICE.test(own.text))
    const never = await render({ v: "0123456789abcdef", s: tok({}) ?? "" })
    check("HANDOFF 1 NEGATIVE (red at base) — a version never printed for this plan opens NOTHING (159D's packet decision at the door), even with a valid share token",
      /isn.t available|isn&#x27;t available/.test(never.html) && !/Welcome to your plan/.test(never.text), never.text.slice(0, 200))
    check("OC-28 — a chapter whose clip is verified plays; one with no verified clip reads \"being prepared\", never a dead player",
      /<video[^>]*src="https:\/\/media\.test\/welcome\.mp4"/.test(anon.html) && /Being prepared/.test(anon.text))
    const decide = fn(pp, "decideSellerPlanPricing")
    check("HANDOFF 1 (pure, red at base) — the decision names the viewer: anonymous / refused link / the seller's link / the seller's session",
      !!decide && decide({ access: { open: true, pricing: true }, plan: { brokerageId: B1, presentationId: P1, contactId: C1, currentVersion: v }, shareClaim: null, shareTokenPresent: false, sessionIsSeller: false }).viewer === "anonymous"
      && decide({ access: { open: true, pricing: true }, plan: { brokerageId: B1, presentationId: P1, contactId: C1, currentVersion: v }, shareClaim: null, shareTokenPresent: true, sessionIsSeller: false }).viewer === "refused_share_link"
      && decide({ access: { open: false, pricing: false }, plan: { brokerageId: B1, presentationId: P1, contactId: C1, currentVersion: v }, shareClaim: null, shareTokenPresent: false, sessionIsSeller: true }).showPricing === false)
    const url = fn(pp, "sellerPlanShareUrl")?.(ORIGIN, P1, v, tok({}))
    check("HANDOFF 1 — the agent's private link is the versioned plan address plus the token (one address, never a second page)", typeof url === "string" && url.startsWith(`${ORIGIN}/portal/listing-plan/${P1}?v=${v}&s=`))
  } else check("HANDOFF 1 (red at base) — the plan page and the kit version are drivable", false, { page: !!Page, v })

  // ═══ §C — THE POSTCARD / SIGN QR OPENS THE PUBLIC LISTING ONCE LIVE ═══════════════════════════════════════════════════════
  section("§C Just Listed postcard / sign code → the public listing once live (handoff 2)")
  const readLive = fn(pp, "readBoxKitLiveDestination")
  const pub = fn(lss, "publiclyVisibleListingStatuses")?.() ?? ["coming_soon", "active", "pending", "sold"]
  const mc = (piece: string) => ({ variant: `box_kit:${piece}:${E1}`, contact_id: C1, source_table: "listing_presentations", asset_id: P1 })
  if (readLive) {
    G.__K3.mem = memSupabase({ ...seedPlan(), listings: [{ id: L1, brokerage_id: B1, appointment_event_id: E1, seller_contact_id: C1, status: "draft", deleted_at: null }, { id: L2, brokerage_id: B2, appointment_event_id: E1, seller_contact_id: C1, status: "active", deleted_at: null }] })
    const m2 = G.__K3.mem as MemClient
    const before = await readLive(m2, { brokerageId: B1, mintContext: mc("just_listed_sign"), publicStatuses: pub })
    m2.tables.listings[0].status = "active"
    const sign1 = await readLive(m2, { brokerageId: B1, mintContext: mc("just_listed_sign"), publicStatuses: pub })
    const card = await readLive(m2, { brokerageId: B1, mintContext: mc("just_listed_postcard"), publicStatuses: pub })
    const lid = await readLive(m2, { brokerageId: B1, mintContext: mc("vip_pre_listing_experience"), publicStatuses: pub })
    const otherTenant = await readLive(m2, { brokerageId: B2, mintContext: mc("just_listed_sign"), publicStatuses: pub })
    m2.tables.listings[0].status = "withdrawn"
    const pulled = await readLive(m2, { brokerageId: B1, mintContext: mc("just_listed_sign"), publicStatuses: pub })
    check("HANDOFF 2 POSITIVE (red at base) — once the listing is public, the sign's and the postcard's code open the PUBLIC listing page", sign1 === `/listings/${L1}` && card === `/listings/${L1}`, { sign1, card })
    check("HANDOFF 2 NEGATIVE — before the listing is public (draft) and after it is pulled (withdrawn) the code keeps opening the plan (null = unchanged)", before === null && pulled === null, { before, pulled })
    check("HANDOFF 2 NEGATIVE — only the postcard and the sign follow the listing: the box lid's code stays on the seller's plan", lid === null)
    check("HANDOFF 2 NEGATIVE — tenant-pinned: under another tenant the plan is not found and another tenant's live listing on the same appointment id is never chosen", otherTenant === null)
    const dest = fn(qrc, "resolveQrScanDestination")?.({ slug: "sign-p1", targetUrl: sign1, appOrigins: [ORIGIN] })
    check("HANDOFF 2 — the scan door's own router sends the re-routed code in-app to the listing (allow-listed, attribution kept)", dest?.kind === "in_app" && dest.path === `/listings/${L1}?qr=sign-p1`, dest)
  } else check("HANDOFF 2 (red at base) — the box-kit live destination reader exists", false)
  const scan = code("app/api/qr/scan/route.ts")
  check("HANDOFF 2 WIRING (red at base) — the ONE scan door asks the reader and routes `liveTarget ?? target_url` — no second code is minted (stripped source)",
    /readBoxKitLiveDestination\(/.test(scan) && /targetUrl:\s*liveTarget\s*\?\?\s*qr\.target_url/.test(scan) && !/mintTrackedQr\(|resolveArtifactQrSlot\(/.test(scan))

  // ═══ §D — APPROVING THE SEVENTH PIECE RE-ENTERS THE ORDER STEP ═══════════════════════════════════════════════════════════
  section("§D approve the seventh box-kit piece → the chain's order step (handoff 3), SIMULATED provider")
  const PIECES: string[] = pp?.BOX_KIT_PIECES ? [...pp.BOX_KIT_PIECES] : []
  const approve = fn(prod, "approveArtifact"), reenter = fn(prod, "reenterBoxKitOrder")
  if (approve && reenter && PIECES.length === 7) {
    const kv = "0f1e2d3c4b5a6978"
    const sha = (i: number) => String(i).repeat(64).slice(0, 64)
    const docRow = (i: number, piece: string) => ({ id: u("6", i + 1), brokerage_id: B1, document_type: "seller_box_kit_piece", contact_id: C1, metadata: { artifact: {
      kind: "seller_box_kit_piece", title: piece, producer: "box-kit-pieces", producer_version: "1", version: 1, version_key: piece, source: { table: "listing_presentations", id: P1 }, sha256: sha(i + 1), page_count: 1, byte_size: 1000,
      page_size: { name: "letter", width: 612, height: 792 }, fonts_embedded: true, print_ready: true, privacy_class: "private_client", purpose: `box_kit:${piece}`, audience: "the seller",
      principal_user_id: U_AGENT, prepared_by: "manager:listing_concierge", prepared_at: iso(-2), storage: { bucket: "b", path: `p${i}`, ref: `ref${i}` }, rights: { sources: [], images: [], refused: [] },
      verification: { ok: true, page_count: 1, sha256: sha(i + 1), byte_size: 1000, at: iso(-2), problems: [] }, approval: null, deliveries: [], qr: null, toc: [], superseded_by: null, delegation: null,
      detail: { piece, kit_version: kv, packet_url: `${ORIGIN}/portal/listing-plan/${P1}?v=${kv}`, presentation_id: P1, appointment_id: E1 } } } })
    const seedKit = (boxKitEnabled: boolean): Record<string, Row[]> => ({
      ...seedPlan(), generated_documents: PIECES.map((p, i) => docRow(i, p)), agent_action_ledger: [], notifications: [], expenses: [], brokerage_expenses: [], transactions: [],
      brokerage_settings: [{ brokerage_id: B1, settings: { prelisting_presell: { box_kit: { enabled: boxKitEnabled, max_usd_per_kit: 60, provider_contract_ref: "contract-1" } } } }],
    })
    /** The live table's UNIQUE (idempotency_key) — agent_action_ledger_idempotency_key_key, read live 2026-12-07 — modelled so the
     *  ledger's claim → 23505 → replay path runs for real. */
    const LEDGER_UNIQUE = { unique: { agent_action_ledger: [["idempotency_key"]] } }
    const orders: Row[] = []
    const provider = { key: "fixture_box_provider", contracted: true, quoteUsd: 42, ship: async (o: Row) => { orders.push(o); return { ok: true as const, orderId: `box-ord-${orders.length}`, carrierReceipt: null, tracking: null, chargedUsd: 41.5 } } }
    const allow = async () => ({ ok: true as const, basis: "fixture: the agent", grant: null })
    const runApprovals = async (m: MemClient, prov: any) => {
      const notes: string[] = []
      for (const d of [...m.tables.generated_documents].filter((x) => x.document_type === "seller_box_kit_piece")) {
        const r = await drive(() => approve({ brokerageId: B1, documentId: d.id, approverUserId: U_AGENT, approverUserType: "agent", expectSha256: d.metadata.artifact.sha256 }, { client: m, now: NOW, authorize: allow, onBoxKitPieceApproved: (s: any, b: string, rec: any) => reenter(s, b, rec, { now: NOW, provider: prov }) }))
        notes.push(r.r?.promoted?.note ?? r.threw ?? JSON.stringify(r.r))
      }
      return notes
    }
    G.__K3.mem = memSupabase(seedKit(true), LEDGER_UNIQUE)
    const mk = G.__K3.mem as MemClient
    const notes = await runApprovals(mk, provider)
    check("HANDOFF 3 NEGATIVE (red at base) — approvals one to six re-enter and HOLD: no order, the pending pieces named", orders.length <= 1 && notes.slice(0, 6).every((n) => /waiting for approval/.test(n)), notes.slice(0, 6))
    check("HANDOFF 3 POSITIVE (red at base) — the SEVENTH approval re-enters the chain's order step: ONE order naming all seven approved files and the versioned packet (SIMULATED provider)",
      orders.length === 1 && (orders[0].documents ?? []).length === 7 && orders[0].qrDestination === `${ORIGIN}/portal/listing-plan/${P1}?v=${kv}` && /order step ran/.test(notes[6] ?? ""), { orders: orders.length, note: notes[6], order: orders[0] && { q: orders[0].qrDestination, docs: (orders[0].documents ?? []).length } })
    const again = await drive(() => reenter(mk, B1, mk.tables.generated_documents.find((d) => d.document_type === "seller_box_kit_piece")!.metadata.artifact, { now: NOW, provider }))
    check("HANDOFF 3 NEGATIVE — a second re-entry for the same appointment places NO second order (the chain's one-order-per-appointment ledger)", orders.length === 1, { orders: orders.length, again: again.r ?? again.threw })
    G.__K3.mem = memSupabase(seedKit(true), LEDGER_UNIQUE)
    const md = G.__K3.mem as MemClient
    const dormant = await runApprovals(md, undefined)
    check("HANDOFF 3 NEGATIVE — with no contracted provider (the production default) all seven approved → no paid print; the agent is told the kit goes digital",
      orders.length === 1 && /held/.test(dormant[6] ?? "") && (md.tables.notifications ?? []).some((n) => n.type === "prelisting_box_kit_digital" && n.user_id === U_AGENT), { note: dormant[6], n: (md.tables.notifications ?? []).map((n) => n.type) })
    G.__K3.mem = memSupabase(seedKit(false), LEDGER_UNIQUE)
    const mo = G.__K3.mem as MemClient
    const off = await runApprovals(mo, provider)
    check("HANDOFF 3 NEGATIVE — the tenant has the box kit OFF: seven approvals still place no order", orders.length === 1 && !/order step ran$/.test(off[6] ?? "") && /held/.test(off[6] ?? ""), off[6])
  } else check("HANDOFF 3 (red at base) — the approval door re-enters the box-kit order step (reenterBoxKitOrder)", false, { approve: !!approve, reenter: !!reenter, pieces: PIECES.length })
  check("HANDOFF 3 WIRING (red at base) — approveArtifact hands a seller_box_kit_piece to the chain (reenterBoxKitAfterApproval → planBoxKitForChain with the APPROVED files, no re-render) (stripped source)",
    /seller_box_kit_piece[\s\S]{0,120}onBoxKitPieceApproved\s*\?\?\s*reenterBoxKitOrder/.test(code("lib/documents/artifact-producer.ts").replace(/"[^"]*"/g, (m) => m)) || (/onBoxKitPieceApproved \?\? reenterBoxKitOrder/.test(src("lib/documents/artifact-producer.ts")) && /approvedKit:\s*\{/.test(src("lib/workflow-orchestrator/chains/listing-appt-prep.ts")) && /if \(opts\?\.approvedKit\)/.test(src("lib/workflow-orchestrator/chains/listing-appt-prep.ts"))))

  // ═══ §E — G159-18: GROUNDED ANSWER vs ABSTAIN + NOTIFY; NEVER ANOTHER CONTACT'S OR TENANT'S RECORDS ══════════════════════
  section("§E G159-18 — the portal answer door (the survivor, lib/portal/question-answer-decision.ts) driven")
  const decideAns = fn(qad, "decidePortalAnswer"), ding = fn(qad, "fileQuestionDing"), classify = fn(qad, "classifyPortalQuestion")
  if (decideAns && ding && classify) {
    const kbRow = { id: "kb-1", source: "kb", title: "What is earnest money", excerpt: "Earnest money is a good-faith deposit held by a neutral party and credited to the buyer at closing.", version: "v3", score: 6, maxScore: 6 }
    const grounded = await decideAns(memSupabase({}), { brokerageId: B1, contactId: C3, question: "What is earnest money?", agentName: "Jordan", deterministicWhenConfident: true }, { knowledge: async () => [kbRow] })
    check("G159-18 POSITIVE — a question backed by verified knowledge is answered from it, with the source and its version, no model call, no bell",
      grounded.answered === "sourced" && /good-faith deposit/.test(grounded.text) && grounded.sources[0]?.version === "v3" && grounded.modelCalls === 0 && grounded.plan.notify === false)
    const unknown = await decideAns(memSupabase({}), { brokerageId: B1, contactId: C3, question: "How does the new county transfer program work for my street?", agentName: "Jordan", generalAnswer: async () => "The county program refunds 3.2% of the price within 14 days." }, { knowledge: async () => [] })
    check("G159-18 NEGATIVE — an unknown question ABSTAINS: the fabricated figure is stripped, the answer says it is passed to the agent, nothing invented",
      ["held", "uncertain"].includes(unknown.answered) && !/3\.2%|14 days/.test(unknown.text) && /passed it to Jordan|Jordan can confirm/.test(unknown.text), unknown.text)
    const dm = memSupabase({ tasks: [], notifications: [], agents: [{ id: A1, brokerage_id: B1, user_id: U_AGENT }], users: [], contacts: [] })
    const filed = await ding(dm, { brokerageId: B1, contactId: C3, sessionId: null, agentId: A1, question: "How does the new county transfer program work for my street?", decision: unknown, surface: "portal_tutor", now: NOW }, { ledger: async (_m: any, f: any) => f() })
    check("G159-18 POSITIVE — the abstention notifies the ASSIGNED agent (their user, this tenant) with ONE task, the question preserved",
      filed.filed === true && (dm.tables.tasks ?? []).length === 1 && (dm.tables.notifications ?? []).some((n) => n.user_id === U_AGENT && n.brokerage_id === B1), { filed, n: dm.tables.notifications })
    const filedAgain = await ding(dm, { brokerageId: B1, contactId: C3, sessionId: null, agentId: A1, question: "How does the new county transfer program work for my street?", decision: unknown, surface: "portal_tutor", now: NOW }, { ledger: async (_m: any, f: any) => f() })
    check("G159-18 NEGATIVE — the same question again collapses onto the open task (no second task)", (dm.tables.tasks ?? []).length === 1 && filedAgain.taskId === filed.taskId, filedAgain)
    const deals = memSupabase({
      contacts: [{ id: C1, brokerage_id: B1, agent_id: A1 }, { id: C2, brokerage_id: B1, agent_id: A1 }, { id: C3, brokerage_id: B2, agent_id: null }],
      transactions: [{ id: T1, brokerage_id: B1, contact_id: C1, buyer_contact_id: null, seller_contact_id: null, status: "under_contract", stage: "UNDER_CONTRACT", property_address: "12 Harbor Lane", contract_closing_date: "2027-01-15", contract_closing_terms: "on", contract_closing_source: "executed_contract", deleted_at: null, updated_at: iso(-1) },
        { id: T2, brokerage_id: B2, contact_id: C3, buyer_contact_id: null, seller_contact_id: null, status: "under_contract", stage: "UNDER_CONTRACT", property_address: "77 Other Tenant Rd", contract_closing_date: "2027-02-20", contract_closing_terms: "on", contract_closing_source: "executed_contract", deleted_at: null, updated_at: iso(-1) }],
      transaction_coordinators: [], transaction_lenders: [], transaction_title_escrow: [], transaction_milestones: [], trid_disclosure_receipts: [], vendor_assignments: [], user_role_assignments: [], contact_memory: [], transaction_participants: [],
    })
    const mine = await decideAns(deals, { brokerageId: B1, contactId: C1, question: "When is my closing date?", agentName: "Jordan" })
    const notMine = await decideAns(deals, { brokerageId: B1, contactId: C2, question: "When is my closing date?", agentName: "Jordan" })
    const crossTenant = await decideAns(deals, { brokerageId: B1, contactId: C3, question: "When is my closing date?", agentName: "Jordan" })
    check("G159-18 POSITIVE — a question about one's OWN deal is answered from that deal's record", /2027-01-15/.test(mine.text), mine.text)
    check("G159-18 NEGATIVE — another contact in the same tenant never receives that deal's facts; a contact of another tenant asked under this tenant gets nothing of either",
      !/2027-01-15|12 Harbor Lane/.test(notMine.text) && !/2027-01-15|2027-02-20|Harbor|Other Tenant/.test(crossTenant.text) && /2027-01-15/.test(mine.text), { notMine: notMine.text, crossTenant: crossTenant.text })
    check("G159-18 — repeated general questions may become a de-identified Topic Pool proposal; a question about one's own deal never does",
      classify("What is earnest money?").topicEligible === true && classify("When is my closing date?").topicEligible === false)
  } else check("G159-18 — the portal answer door loads", false)

  // ═══ §F — WIRING ══════════════════════════════════════════════════════════════════════════════════════════════════════════
  section("§F wiring — the buyer pack's button, the seller's private link on the agent screen")
  const actions = src("app/actions/artifact-pdf-actions.ts")
  const viewer = src("app/dashboard/listings/presentations/[id]/presentation-viewer.tsx")
  check("HANDOFF (159D c) (red at base) — the buyer consultation screen has the buyer pack's button, calling a session-gated server door that runs shopping_agent's producer (stripped source)",
    /export async function createBuyerConsultationPackAction\(/.test(actions) && /createBuyerConsultationPackAction[\s\S]{0,400}await writer\(\)[\s\S]{0,400}produceBuyerConsultationPack\(\{ brokerageId: w\.brokerageId/.test(actions) && /createBuyerConsultationPackAction\(\{ presentationId: presentation\.id \}\)/.test(viewer) && /Prepare the buyer's pack/.test(viewer))
  check("HANDOFF 1 (red at base) — the agent's plan screen issues the seller's private link from the CURRENT version (readSellerPacketAccess → signSellerPlanShare), never for a buyer consultation (stripped source)",
    /signSellerPlanShare\(/.test(src("app/dashboard/listings/presentations/[id]/page.tsx")) && /isBuyerConsultationType\(pres\.presentation_type\)\) return \{ sellerShareUrl: null/.test(src("app/dashboard/listings/presentations/[id]/page.tsx")))
  check("HANDOFF 1 — the plan page reads the packet decision and decides pricing per viewer (stripped source)",
    /readSellerPacketAccess\(/.test(code("app/portal/listing-plan/[id]/page.tsx")) && /decideSellerPlanPricing\(/.test(code("app/portal/listing-plan/[id]/page.tsx")))

  console.log(`\n[blind spots]`)
  console.log("  · §B renders the REAL plan page server-side with react-dom/server over an in-memory tenant and a stubbed session; Next.js, cookies and the real auth server are NOT RUN.")
  console.log("  · §D's provider is a counted SIMULATED fixture; the dormant (production) provider path is driven too. No paid print was ordered.")
  console.log("  · §E drives the wave-155F answer door (the survivor); the model draft and the knowledge rows are fixtures. A chat surface's own prompt is not run.")
  console.log("  · Video: lane 159V's report was not present, so the plan page keeps the existing resolver-verified clip link (evaluateRenderReadiness); a probed rendition is 159V's.")
  console.log("  · The persona guide's words are judged by the steering finder (a fixed word list with a positive control), not by counsel.")
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log(fails.map((f) => `  - ${f}`).join("\n")); console.log("WAVE159_K3_FAIL"); process.exit(1) }
  console.log("WAVE159_K3_PASS")
}
main().catch((e) => { console.error(e); console.log("WAVE159_K3_FAIL"); process.exit(1) })
