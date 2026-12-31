#!/usr/bin/env tsx
import "./logo-fetch-stub" // FIXTURE MOVED (OI-W160-13): the fixture logo stands for a readable image object in our bucket (sandbox storage, nothing fetched)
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
 *       is refused; the seller's own share link and the seller's own signed-in session are recognised as the seller (appointment,
 *       persona) and — WAVE 159 round Y (Y1A, owner addendum §1E: the plan page IS the QR-accessible digital kit) — see NO estimate
 *       link and no figure, even with the approved estimate shared (the figures are staff-only: scripts/wave159-y1a-guard.ts §1E); a
 *       version never printed opens nothing; a chapter whose clip is not verified playable reads "being prepared".
 *   §C  the 159D handoff (2) — once the home is public, the Just Listed postcard / sign code opens the PUBLIC listing (the same code
 *       row, re-routed by the scan door); before that, or for any other piece, or another tenant's listing, it does not.
 *   §D  the 159D handoff (3) — approving the LAST printed box-kit piece (the seven and, since wave 159 round Y, the inserts:
 *       box-kit-pieces SELLER_BOX_KIT_PRINTED) through the ONE approval door (approveArtifact) re-enters the booking chain's order
 *       step: every earlier approval → no order; the last → ONE order naming every approved file and the
 *       versioned packet; a second approval run → no second order; with no contracted provider (the production default) → no paid
 *       print, the agent told why. The provider is a COUNTED, SIMULATED fixture.
 *   §E  G159-18 — the portal answer door (lib/portal/question-answer-decision.ts, wave 155F, the survivor): a grounded question is
 *       answered from verified knowledge; an unknown one ABSTAINS (a fabricated figure is stripped) and the assigned agent is
 *       notified with one task; a question about one's own deal never reads another contact's or another tenant's deal; a
 *       general question may count toward a topic, a personal one never does.
 *   §F  wiring (stripped source): the buyer pack's button and server door, the seller share link on the agent's plan screen.
 *   FOLLOW-UP (coordinator, after 159V and 159L merged):
 *   §V  the plan page's chapter clip comes from the ONE rendition reader (lib/video/playable-video.ts videoForChannels, 159V): a
 *       probed portal rendition plays with its thumbnail; still being made, a missing file, another tenant's render and another
 *       seller's render read "being prepared" and link nothing (with a positive control that the ownership rule is what refuses).
 *   §W  the HELD wire-fraud draft (docs/legal/drafts/v2026-12-04/13 §2) is shown WHERE the blocking check is, labelled a draft
 *       awaiting counsel, verbatim from the file, with no handler that could mark the check.
 *   §R  the relationship card (CM-17-01): lib/kernel/compliance/active-representation.ts readRepresentationStatus driven over an
 *       in-memory tenant — the recorded agreement and its location brokerage, "Not recorded" in words, refused read → "could not
 *       be read", tenant-pinned — and the card rendered.
 *   §T  G159-18 topic pool: the REAL considerCustomerQuestion with the REAL intake — three contacts of one tenant → one topic
 *       (a replay merges), one contact repeating → below the floor, another tenant never counts, the topic is `fresh` (unpublished).
 *   §L  COPY-AUDIT rows in these files print plain words (plainLabel); the plan page carries no estimate link (§1E), so no sign-in
 *       sentence for one.
 *
 * SIMULATED: the database is scripts/in-memory-supabase.ts; the session is a stub; the box-kit provider is a counted fixture; the
 * knowledge base and the model draft are fixtures. No send, no provider, no charge, no network.
 * RED AT BASE: W159K3_ROOT=<pre-lane tree>.
 * Run: NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-k3-guard.ts
 */
import { existsSync, readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs"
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
const R1 = u("9", 1), R2 = u("9", 2), R3 = u("9", 3), R4 = u("9", 4), R5 = u("9", 5)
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
BY_SPEC["@/app/actions/portal-loan-checklist"] = "export async function loadBuyerLoanChecklist(){ return null }"
BY_SPEC["@/app/actions/transaction-compliance"] = "export async function updateComplianceCheck(){ throw new Error('no write in the k3 guard') }; export async function batchPassComplianceChecks(){ throw new Error('no write in the k3 guard') }"
BY_SPEC["@/app/actions/compliance-monitoring"] = "const no = async () => { throw new Error('no action in the k3 guard') }; export const exportAuditTrail = no, monitorTRIDCompliance = no, checkComplianceStatus = no, resolveComplianceAlert = no, createTRIDTimeline = no, updateTRIDMilestone = no"
BY_SPEC["sonner"] = "export const toast = Object.assign(() => {}, { success(){}, error(){}, info(){}, warning(){} })"
const dataUrl = (c: string) => `data:text/javascript,${encodeURIComponent(c)}`
// ── stored files, served with HTTP Range semantics (the 159V reader PROBES them); nothing else is reachable — no network ──
G.__K3.files = {} as Record<string, { status: number; type: string; bytes: Buffer }>
G.__K3.fetched = [] as string[]
G.fetch = async (url: string, init?: any) => {
  const u0 = String(url).split("#")[0]
  G.__K3.fetched.push(u0)
  const f = G.__K3.files[u0]
  if (!f) throw new Error(`SIMULATED: no network in the k3 guard (${u0})`)
  if (f.status !== 200) return new Response("missing", { status: f.status })
  const range = init?.headers?.Range ?? init?.headers?.range
  const m = range ? /bytes=(\d+)-(\d+)/.exec(range) : null
  if (!m) return new Response(f.bytes, { status: 200, headers: { "content-type": f.type, "content-length": String(f.bytes.length) } })
  const a = Number(m[1]), e = Math.min(Number(m[2]), f.bytes.length - 1)
  return new Response(f.bytes.subarray(a, e + 1), { status: 206, headers: { "content-type": f.type, "content-range": `bytes ${a}-${e}/${f.bytes.length}` } })
}
// genuine ISO BMFF containers (the same construction as scripts/wave159-v-guard.ts), so the real probe reads them
const box = (type: string, ...payload: Buffer[]) => { const body = Buffer.concat(payload); const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length, 0); h.write(type, 4, "latin1"); return Buffer.concat([h, body]) }
const fullbox = (type: string, ...payload: Buffer[]) => box(type, Buffer.from([0, 0, 0, 0]), ...payload)
const mvhd = (ms: number) => { const b = Buffer.alloc(96); b.writeUInt32BE(1000, 8); b.writeUInt32BE(ms, 12); return fullbox("mvhd", b) }
const tkhd = (w: number, h: number) => { const b = Buffer.alloc(80); b.writeUInt32BE(1, 8); b.writeUInt32BE(w * 65536, 72); b.writeUInt32BE(h * 65536, 76); return fullbox("tkhd", b) }
const trak = (hd: "vide" | "soun", w = 0, h = 0) => { const x = Buffer.alloc(20); x.write(hd, 4, "latin1"); return box("trak", tkhd(w, h), box("mdia", fullbox("hdlr", x))) }
const mp4 = () => Buffer.concat([box("ftyp", Buffer.from("isom\0\0\0\x01isomavc1", "latin1")), box("moov", mvhd(31000), trak("vide", 1920, 1080), trak("soun")), box("mdat", Buffer.alloc(200_000, 7))])
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1])
const serveFile = (url: string, bytes: Buffer, type = "video/mp4", status = 200) => { G.__K3.files[url] = { status, type, bytes } }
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

/** A query chain that answers every call with a refusal (supabase-js RESOLVES refusals — CLAUDE.md §3). */
const refusedQuery = (): any => {
  const res = Promise.resolve({ data: null, error: { message: "SIMULATED refusal", code: "42501" } })
  const p: any = new Proxy(function () {}, { get: (_t, k) => (k === "then" ? res.then.bind(res) : k === "catch" ? res.catch.bind(res) : () => p), apply: () => p })
  return p
}
/** Rendered markup the screenshot pass reads (scratch only — W159K3_ARTIFACTS; nothing is written without it). */
const writeArtifact = (name: string, markup: string) => {
  const dir = process.env.W159K3_ARTIFACTS
  if (!dir) return
  try { mkdirSync(dir, { recursive: true }); writeFileSync(join(dir, name), markup) } catch { /* scratch output only */ }
}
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
  const renderRow = (id: string, b: string, st: string, name: string, props: Record<string, unknown> = { bullets: [] }) => ({
    id, brokerage_id: b, agent_user_id: U_AGENT, render_status: st, output_url: `https://media.test/${name}.mp4`, thumbnail_url: `https://media.test/${name}.jpg`,
    input_props: props, is_published: false, public_slug: null, used_voiceover: false, used_did_avatar: false })
  for (const n of ["welcome", "pricing", "tenant2", "seller2"]) { serveFile(`https://media.test/${n}.mp4`, mp4()); serveFile(`https://media.test/${n}.jpg`, JPG, "image/jpeg") }
  serveFile("https://media.test/gone.mp4", Buffer.alloc(0), "video/mp4", 404)
  const seedPlan = (): Record<string, Row[]> => ({
    listing_presentations: [
      { id: P1, brokerage_id: B1, contact_id: C1, agent_user_id: U_AGENT, property_address: "12 Harbor Lane, Fairview", state: "NC", appointment_at: iso(400), appointment_id: E1, presentation_type: "listing", status: "ready", delivery_approved_at: iso(-24), slide_deck: [{ title: "Welcome", layout: "title", content: {} }], net_sheet: netSheet },
      { id: P2, brokerage_id: B1, contact_id: C2, agent_user_id: U_AGENT, property_address: "9 Elm Court, Fairview", state: "NC", appointment_at: iso(220), appointment_id: null, presentation_type: "listing", status: "ready", delivery_approved_at: iso(-24), slide_deck: [], net_sheet: netSheet },
    ],
    presentation_sections: [
      { id: u("5", 1), brokerage_id: B1, presentation_id: P1, section_key: "welcome", section_order: 1, title: "Welcome to your plan", body: { note: "We start with you." }, status: "delivered", channel: "portal", render_id: R1 },
      { id: u("5", 2), brokerage_id: B1, presentation_id: P1, section_key: "marketing", section_order: 2, title: "How we will market your home", body: {}, status: "delivered", channel: "both", render_id: null },
      // §V — one chapter per refusal: still being made · another tenant's render · another seller's render · a file that is gone
      { id: u("5", 3), brokerage_id: B1, presentation_id: P1, section_key: "pricing", section_order: 3, title: "Pricing your home", body: {}, status: "delivered", channel: "portal", render_id: R2 },
      { id: u("5", 4), brokerage_id: B1, presentation_id: P1, section_key: "prep", section_order: 4, title: "Preparing your home", body: {}, status: "delivered", channel: "portal", render_id: R3 },
      { id: u("5", 5), brokerage_id: B1, presentation_id: P1, section_key: "showings", section_order: 5, title: "Showings and feedback", body: {}, status: "delivered", channel: "portal", render_id: R4 },
      { id: u("5", 6), brokerage_id: B1, presentation_id: P1, section_key: "offers", section_order: 6, title: "Offers and negotiation", body: {}, status: "delivered", channel: "portal", render_id: R5 },
      { id: u("5", 9), brokerage_id: B1, presentation_id: P2, section_key: "showings", section_order: 1, title: "Showings and feedback", body: {}, status: "delivered", channel: "portal", render_id: R4 },
    ],
    remotion_composition_renders: [
      renderRow(R1, B1, "succeeded", "welcome", { bullets: ["A plan built around your goals"], narrationScript: "We start with what matters to you and build the plan from there." }),
      renderRow(R2, B1, "rendering", "pricing"),
      renderRow(R3, B2, "succeeded", "tenant2"),
      renderRow(R4, B1, "succeeded", "seller2"),
      renderRow(R5, B1, "succeeded", "gone"),
    ],
    // WAVE 159 (Y1A, G159-N01): a box ships only for a SELLER listing appointment on file (box-kit-order boxKitSubjectOf) — the
    // booking the seven pieces belong to is a listing appointment, so the fixture says so.
    calendar_events: [{ id: E1, brokerage_id: B1, status: "confirmed", event_type: "listing_appointment" }],
    contacts: [
      { id: C1, brokerage_id: B1, email: "seller.one@example.test", contact_type: "seller", contact_persona: "divorce", deleted_at: null },
      { id: C2, brokerage_id: B1, email: "seller.two@example.test", contact_type: "seller", contact_persona: null, deleted_at: null },
    ],
    seller_intakes: [], property_upgrades: [], qr_codes: [], generated_documents: [],
    users: [{ id: U_AGENT, brokerage_id: B1, first_name: "Jordan", last_name: "Rivera", user_type: "agent" }],
    brokerages: [{ id: B1, name: "Harbourview Homes", logo_url: "https://cdn.example.test/logo.png" /* FIXTURE MOVED (OI-W160-13) */ }, { id: B2, name: "Other Tenant Realty" }],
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
    const firm = mem.tables.brokerages.find((b) => b.id === B1)!, keptLogo = firm.logo_url
    firm.logo_url = null
    const bare = await render({ v })
    firm.logo_url = keptLogo
    check("HANDOFF 1 NEGATIVE (OI-W160-13 control) — with no logo on file the same plan is held: no chapter renders", !/Welcome to your plan/.test(bare.text) && /isn.{1,6}t available/.test(bare.text), bare.text.slice(0, 200))
    check("HANDOFF 1 NEGATIVE — the anonymous scan sees NO pricing and NO net scenarios (the share IS recorded for this version, so only WHO is looking holds it back)",
      anon.html.length > 500 && !PRICE.test(anon.text) && !/\$4[0-4]5,000/.test(anon.text), anon.text.slice(0, 400))
    check("HANDOFF 1 NEGATIVE (red at base) — the anonymous scan sees no appointment time and no private situation (the persona label of a seller during a separation)",
      anon.html.length > 500 && !/We meet/.test(anon.text) && !/Selling during a separation/.test(anon.text) && !/Both signatures/.test(anon.text), anon.text.slice(0, 400))
    const own = await render({ v, s: tok({}) ?? "" })
    // WAVE 159 round Y (Y1A, owner addendum §1E): this page IS the QR-accessible digital kit — the seller's own link is RECOGNISED
    // (appointment, persona) and still gets no estimate link and no figure, although the agent approved and shared one for this
    // version (the fixture above). These checks pinned the 159K3 behaviour (the link was shown); they now pin the owner's rule.
    check("HANDOFF 1 POSITIVE (red at base) — the seller's own share link (issued by the agent for THIS plan, seller and version) is recognised as the seller (their appointment shows) and — §1E — links NO estimate file, even with the approved estimate shared for this version",
      /We meet/.test(own.text) && /Welcome to your plan/.test(own.text) && !PRICE.test(own.text) && !PRICE.test(own.html), own.threw ?? own.text.slice(0, 400))
    check("HANDOFF 1 NEGATIVE — the plan's raw net_sheet column (seeded with figures) reaches NO seller-side viewer, the seller included", !/187,654|204,321|171,234/.test(own.html + anon.html))
    const doc = mem.tables.generated_documents.find((d) => d.document_type === "seller_net_sheet")!
    doc.metadata.artifact.sha256 = "cd".repeat(32)
    const stale = await render({ v, s: tok({}) ?? "" })
    doc.metadata.artifact.sha256 = "ab".repeat(32)
    check("HANDOFF 1 NEGATIVE — whether or not the approval covers the estimate's bytes, the seller's link carries no estimate (§1E: the page links none) and is still recognised as the seller", /We meet/.test(stale.text) && !PRICE.test(stale.html) && !PRICE.test(own.html))
    check("OC-19 POSITIVE (red at base) — the seller's plan teaches by THEIR persona once it is the seller looking (separation: both signatures, court order)",
      /Selling during a separation/.test(own.text) && /Both signatures/.test(own.text) && /Your home sale/.test(own.text))
    const other = await render({ v, s: tok({ brokerageId: B2 }) ?? "" })
    const otherPlan = await render({ v, s: tok({ presentationId: P2 }) ?? "" })
    const otherSeller = await render({ v, s: tok({ contactId: C2 }) ?? "" })
    const expired = await render({ v, s: tok({ now: new Date(NOW.getTime() - 40 * 86_400_000) }) ?? "" })
    const forged = await render({ v, s: String(tok({}) ?? "x.y").replace(/.$/, (c: string) => (c === "A" ? "B" : "A")) })
    // Re-anchored on WHO is recognised (the persona / the appointment) — the estimate link they were anchored on is gone (§1E).
    check("HANDOFF 1 NEGATIVE — another TENANT's share token is refused: not recognised (no persona), no pricing (paired with the seller's own link, which IS recognised)",
      /Selling during a separation/.test(own.text) && !/Selling during a separation/.test(other.text) && !/We meet/.test(other.text) && !PRICE.test(other.html) && /Welcome to your plan/.test(other.text), other.text.slice(0, 200))
    check("HANDOFF 1 NEGATIVE — another plan's token, another seller's token, an expired token and a forged token are each refused (not recognised as the seller, no pricing)",
      /We meet/.test(own.text) && [otherPlan, otherSeller, expired, forged].every((x) => !/We meet/.test(x.text) && !PRICE.test(x.html) && x.html.length > 500), [otherPlan, otherSeller, expired, forged].map((x) => [/We meet/.test(x.text), PRICE.test(x.html)]))
    const session = await render({ v }, { id: u("a", 9), email: "Seller.One@example.test" })
    const wrongSession = await render({ v }, { id: U_AGENT2, email: "someone.else@example.test" })
    check("HANDOFF 1 POSITIVE (red at base) — the seller's own signed-in session (e-mail match, same tenant) is recognised as the seller (appointment, persona) and — §1E — sees no estimate link and no figure",
      /We meet/.test(session.text) && /Selling during a separation/.test(session.text) && !PRICE.test(session.html) && !/187,654|204,321|171,234/.test(session.html), session.threw ?? session.text.slice(0, 300))
    check("HANDOFF 1 NEGATIVE — another signed-in person (not the seller) is not recognised as the seller and sees no pricing", /We meet/.test(session.text) && !/We meet/.test(wrongSession.text) && !PRICE.test(wrongSession.html))
    const share = mem.tables.generated_documents.pop()
    const unshared = await render({ v, s: tok({}) ?? "" })
    mem.tables.generated_documents.push(share!)
    check("HANDOFF 1 NEGATIVE — the seller's valid link before the agent shared the approved estimate for this version: the plan, recognised, no pricing — the same as after the share (§1E)", /Welcome to your plan/.test(unshared.text) && /We meet/.test(unshared.text) && !PRICE.test(unshared.html) && !PRICE.test(own.html))
    const never = await render({ v: "0123456789abcdef", s: tok({}) ?? "" })
    check("HANDOFF 1 NEGATIVE (red at base) — a version never printed for this plan opens NOTHING (159D's packet decision at the door), even with a valid share token",
      /isn.t available|isn&#x27;t available/.test(never.html) && !/Welcome to your plan/.test(never.text), never.text.slice(0, 200))
    // ═══ §V — VIDEO: THE ONE RENDITION READER (159V) ═══
    const chapter = (t: string, title: string) => (new RegExp(`\\b\\d+ ${title} (Watch|Being prepared · read)`).exec(t) ?? [])[1] ?? null
    check("§V POSITIVE (red at base) — a READY portal rendition (the stored file PROBED by 159V's reader) plays inline with its thumbnail and its words as text",
      /<video[^>]*src="https:\/\/media\.test\/welcome\.mp4"/.test(anon.html) && /poster="https:\/\/media\.test\/welcome\.jpg"/.test(anon.html) && chapter(anon.text, "Welcome to your plan") === "Watch"
        && /Read the video as text/.test(anon.text) && G.__K3.fetched.includes("https://media.test/welcome.mp4"), { ch: chapter(anon.text, "Welcome to your plan"), fetched: G.__K3.fetched.slice(0, 8) })
    check("§V NEGATIVE — a render still being made reads \"being prepared\" and links nothing (its output address is never put on the page)",
      chapter(anon.text, "Pricing your home") === "Being prepared · read" && !/pricing\.mp4/.test(anon.html))
    check("§V NEGATIVE — a stored file that is gone (404 at the probe) is never a dead link: \"being prepared\", the address absent",
      chapter(anon.text, "Offers and negotiation") === "Being prepared · read" && !/gone\.mp4/.test(anon.html))
    check("§V NEGATIVE (red at base) — ANOTHER TENANT's render named by this plan's chapter is refused (tenant-pinned read), its file never linked",
      chapter(anon.text, "Preparing your home") === "Being prepared · read" && !/tenant2\.(mp4|jpg)/.test(anon.html) && !/tenant2/.test(own.html))
    check("§V NEGATIVE (red at base) — ANOTHER SELLER's render (named by another plan) is refused here, on the seller's own link too",
      chapter(anon.text, "Showings and feedback") === "Being prepared · read" && !/seller2\.(mp4|jpg)/.test(anon.html + own.html))
    check("§V — exactly one chapter of six counts as a video", /6 chapters · 1 video\b/.test(anon.text), anon.text.match(/\d+ chapters[^A-Z]*/)?.[0])
    const p2s = mem.tables.presentation_sections.findIndex((x) => x.presentation_id === P2)
    const p2row = mem.tables.presentation_sections.splice(p2s, 1)[0]
    const soleOwner = await render({ v })
    mem.tables.presentation_sections.push(p2row)
    check("§V POSITIVE CONTROL — the same render with NO other plan naming it plays: the refusal above is the ownership rule, not a broken file",
      chapter(soleOwner.text, "Showings and feedback") === "Watch", chapter(soleOwner.text, "Showings and feedback"))
    const planCode = code("app/portal/listing-plan/[id]/page.tsx")
    check("§V ONE PATH (red at base) — the page calls videoForChannels with the portal channel and no longer calls evaluateRenderReadiness, whose remaining caller is the release proposal (stripped source)",
      /videoForChannels\(\s*\{\s*renderId\s*\}\s*,\s*\[\s*\{\s*channel:/.test(planCode) && !/evaluateRenderReadiness/.test(planCode) && /evaluateRenderReadiness\(rows\)/.test(code("lib/listing-presentation/prelisting-delivery.ts")))
    check("§V TOMBSTONE — the page names the survivor at file:line (lib/video/playable-video.ts:<n> videoForChannels) and that line declares it",
      (() => { const m = /lib\/video\/playable-video\.ts:(\d+) videoForChannels/.exec(readFileSync(join(ROOT, "app/portal/listing-plan/[id]/page.tsx"), "utf8")); const lines = readFileSync(join(ROOT, "lib/video/playable-video.ts"), "utf8").split("\n"); return !!m && /export async function videoForChannels\(/.test(lines[Number(m[1]) - 1] ?? "") })())
    // §L — the 159K3 estimate link and its sign-in sentence are gone (§1E); the seller is told the numbers are walked through in person.
    // (The document door stays as it is: no seller_net_sheet share purpose.)
    check("§L — no estimate link, so no sign-in sentence for one, for any seller-side viewer; the seller is told in plain words that their home's specific numbers are walked through in person",
      ![own, session, anon].some((x) => /You will be asked to sign in/.test(x.text)) && /specific numbers are walked through in person/.test(own.text) && /specific numbers are walked through in person/.test(session.text))
    check("§L — the document door is unchanged: seller_net_sheet is NOT a share-grant purpose (the sign-in door stays the only way in)",
      !/seller_net_sheet\s*:\s*\{\s*ttlSeconds/.test(code("lib/storage/signed-doc-url.ts")) && /personal_video\s*:\s*\{\s*ttlSeconds/.test(code("lib/storage/signed-doc-url.ts")))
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
  section("§D approve the last printed box-kit piece → the chain's order step (handoff 3), SIMULATED provider")
  // THE PRINTED SET, DERIVED (wave 159 round Y, lane Y2): the owner's seven plus the inserts the box now carries
  // (box-kit-pieces SELLER_BOX_KIT_PRINTED), so "the LAST approval places the order" holds for whatever the box prints — never a
  // count pinned to the day it had seven (CLAUDE.md §2). The print grant waits on every printed piece.
  const PIECES: string[] = Array.isArray(bkp?.SELLER_BOX_KIT_PRINTED) ? [...bkp.SELLER_BOX_KIT_PRINTED] : pp?.BOX_KIT_PIECES ? [...pp.BOX_KIT_PIECES] : []
  const N = PIECES.length
  const approve = fn(prod, "approveArtifact"), reenter = fn(prod, "reenterBoxKitOrder")
  if (approve && reenter && N >= 7 && PIECES.slice(0, 7).join(",") === [...(pp?.BOX_KIT_PIECES ?? [])].join(",")) {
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
    check(`HANDOFF 3 NEGATIVE (red at base) — approvals one to ${N - 1} re-enter and HOLD: no order, the pending pieces named`, orders.length <= 1 && notes.length === N && notes.slice(0, N - 1).every((n) => /waiting for approval/.test(n)), notes.slice(0, N - 1))
    check(`HANDOFF 3 POSITIVE (red at base) — the LAST approval (${N} of ${N}: the seven and the inserts) re-enters the chain's order step: ONE order naming every approved file and the versioned packet (SIMULATED provider)`,
      orders.length === 1 && (orders[0].documents ?? []).length === N && orders[0].qrDestination === `${ORIGIN}/portal/listing-plan/${P1}?v=${kv}` && /order step ran/.test(notes[N - 1] ?? ""), { orders: orders.length, note: notes[N - 1], order: orders[0] && { q: orders[0].qrDestination, docs: (orders[0].documents ?? []).length } })
    const again = await drive(() => reenter(mk, B1, mk.tables.generated_documents.find((d) => d.document_type === "seller_box_kit_piece")!.metadata.artifact, { now: NOW, provider }))
    check("HANDOFF 3 NEGATIVE — a second re-entry for the same appointment places NO second order (the chain's one-order-per-appointment ledger)", orders.length === 1, { orders: orders.length, again: again.r ?? again.threw })
    G.__K3.mem = memSupabase(seedKit(true), LEDGER_UNIQUE)
    const md = G.__K3.mem as MemClient
    const dormant = await runApprovals(md, undefined)
    check("HANDOFF 3 NEGATIVE — with no contracted provider (the production default) every printed piece approved → no paid print; the agent is told the kit goes digital",
      orders.length === 1 && /held/.test(dormant[N - 1] ?? "") && (md.tables.notifications ?? []).some((n) => n.type === "prelisting_box_kit_digital" && n.user_id === U_AGENT), { note: dormant[N - 1], n: (md.tables.notifications ?? []).map((n) => n.type) })
    G.__K3.mem = memSupabase(seedKit(false), LEDGER_UNIQUE)
    const mo = G.__K3.mem as MemClient
    const off = await runApprovals(mo, provider)
    check("HANDOFF 3 NEGATIVE — the tenant has the box kit OFF: every approval still places no order", orders.length === 1 && !/order step ran$/.test(off[N - 1] ?? "") && /held/.test(off[N - 1] ?? ""), off[N - 1])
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


  // ═══ §W — THE HELD WIRE-FRAUD DRAFT WHERE THE CHECK BLOCKS ═══════════════════════════════════════════════════════════════
  section("§W the held wire-fraud wording (draft 13 §2) on the blocking check — a draft, verbatim, never a pass")
  {
    const draftPath = "docs/legal/drafts/v2026-12-04/13-WIRE-FRAUD-WARNING.md"
    const draft = existsSync(join(ROOT, draftPath)) ? readFileSync(join(ROOT, draftPath), "utf8") : ""
    const tabRaw = existsSync(join(ROOT, "app/components/compliance/transaction-compliance-tab.tsx")) ? readFileSync(join(ROOT, "app/components/compliance/transaction-compliance-tab.tsx"), "utf8") : ""
    const block = /const WIRE_FRAUD_DRAFT = Object\.freeze\(\{([\s\S]*?)\n\}\)/.exec(tabRaw)?.[1] ?? ""
    const lits = [...block.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g)].map((m) => (m[1] ?? m[2]).replace(/\\"/g, "\"")).filter((x) => x.length >= 30 && !/^docs\//.test(x) && !/^[a-f0-9]{64}$/.test(x))
    check("§W (red at base) — the wording is embedded at the check: heading, introduction, six points and the acknowledgment (≥ 9 passages)", lits.length >= 9, lits.length)
    check("§W VERBATIM — every embedded passage appears word for word in the held draft file of the merged tree", lits.length >= 9 && lits.every((x) => draft.includes(x)), lits.filter((x) => !draft.includes(x)))
    check("§W POSITIVE CONTROL — the verbatim finder catches one changed word", lits.length > 1 && lits[1] !== lits[1].replace("criminal", "crimnal") && !draft.includes(lits[1].replace("criminal", "crimnal")))
    // The register's own normal form (lib/legal/subscription-agreement.ts agreementContentHash — what wave159-l's §F checks).
    const agr = await tryLoad("lib/legal/subscription-agreement.ts")
    const sha: string = fn(agr, "agreementContentHash")?.(draft) ?? "agreementContentHash-unavailable"
    const tsv = existsSync(join(ROOT, "docs/legal/drafts/v2026-12-04/SUBMITTED-TEXT-SHA256.tsv")) ? readFileSync(join(ROOT, "docs/legal/drafts/v2026-12-04/SUBMITTED-TEXT-SHA256.tsv"), "utf8") : ""
    const shown = /sha256:\s*"([a-f0-9]{64})"/.exec(block)?.[1]
    check("§W — the hash shown is the draft file's agreementContentHash as registered in SUBMITTED-TEXT-SHA256.tsv, and the version / document id are the file's own",
      !!shown && shown === sha && tsv.includes(sha) && /v2026-12-04-draft/.test(block) && /VIP-LEGAL-W159-13/.test(block) && draft.includes("Version: v2026-12-04-draft · Document ID: VIP-LEGAL-W159-13"), { shown, sha })
    const tabMod = await tryLoad("app/components/compliance/transaction-compliance-tab.tsx")
    const Tab = fn(tabMod, "TransactionComplianceTab")
    const logRow = (id: string, type: string, label: string, status: string) => ({ id, transaction_id: T1, brokerage_id: B1, check_type: type, check_label: label, status, is_blocking: true, checked_at: null, checked_by: null, resolved_at: null, failure_reason: null, created_at: iso(-5), transaction: { property_address: "12 Harbor Lane", stage: "under_contract", agent_id: A1 } })
    if (Tab) {
      const r1 = await drive(async () => html(React.createElement(Tab, { initialLogs: [logRow("l1", "wire_fraud_disclosure", "Wire Fraud Warning Acknowledged", "pending"), logRow("l2", "agency_disclosure", "Agency Disclosure Signed", "pending")] })))
      const m = r1.r ?? ""
      const t = textOf(m)
      check("§W RENDERED (red at base) — the blocking wire-fraud row shows the held wording labelled DRAFT awaiting counsel, not final legal text, with version, id and hash",
        /Draft — not in force until VIPAgents\.ai records its approval of this wording/.test(t) && !/awaiting licensed counsel/.test(t) && /Only your title, escrow or closing company gives wiring instructions\./.test(t) && /v2026-12-04-draft/.test(t) && /VIP-LEGAL-W159-13/.test(t) && sha.length === 64 && t.includes(sha), r1.threw ?? t.slice(0, 300))
      check("§W — it says viewing does not acknowledge or pass the check; the [[...]] variables stay unfilled (a draft is not filled in)",
        /viewing it here does not acknowledge or pass this check/.test(t) && /\[\[TITLE_COMPANY_NAME\]\]/.test(t))
      check("§W NEGATIVE — only the wire-fraud check carries it (one panel for two blocking rows)", (m.match(/data-wire-fraud-draft=/g) ?? []).length === 1)
      check("COPY-AUDIT — the check's type is shown in words (\"Wire fraud disclosure\"), not as the stored key", /Wire fraud disclosure/.test(t) && !/>wire_fraud_disclosure</.test(m) && !/>agency_disclosure</.test(m))
      const r2 = await drive(async () => html(React.createElement(Tab, { initialLogs: [logRow("l1", "wire_fraud_disclosure", "Wire Fraud Warning Acknowledged", "pass")] })))
      check("§W — once the check has passed the row no longer carries the draft panel", !!r2.r && !/data-wire-fraud-draft=/.test(r2.r), r2.threw)
      writeArtifact("wire-fraud-draft-row.html", m)
    } else check("§W RENDERED (red at base) — the compliance tab loads", false)
    const tabCode = code("app/components/compliance/transaction-compliance-tab.tsx")
    const panelCode = /function WireFraudDraftPanel[\s\S]*?(?=interface TransactionComplianceTabProps)/.exec(tabCode)?.[0] ?? ""
    const HANDLER = /\bon[A-Z]\w*\s*=|updateComplianceCheck|batchPassComplianceChecks|startTransition|fetch\(/
    check("§W POSITIVE CONTROL — the handler finder sees a click handler and a write call in a specimen", HANDLER.test(blankStrings(stripComments("<button onClick={() => updateComplianceCheck(x)} />"))))
    check("§W NEVER AUTO-ACCEPTED (red at base) — the draft panel has no handler, calls no action and writes nothing (stripped source)", panelCode.length > 300 && !HANDLER.test(panelCode), panelCode.length)
    const portalFiles = ["app/portal/[contactId]/transaction/[transactionId]/page.tsx", "app/portal/[contactId]/buyer-home.tsx", "app/portal/[contactId]/seller-home.tsx"]
    check("§W NEGATIVE — the held wording reaches no consumer screen (it waits for counsel)", portalFiles.every((f) => !/WIRE_FRAUD_DRAFT|Protect your money from wire fraud/.test(src(f))))
  }

  // ═══ §R — THE RELATIONSHIP CARD (CM-17-01) ═══════════════════════════════════════════════════════════════════════════════
  section("§R the relationship card — the recorded agreement and its location brokerage; \"not recorded\" in words; fail closed")
  {
    const ar = await tryLoad("lib/kernel/compliance/active-representation.ts")
    const readRep = fn(ar, "readRepresentationStatus")
    const LOC1 = u("4", 1), LOC2 = u("4", 2), A2 = u("e", 2), C4 = u("c", 4), C5 = u("c", 5), C6 = u("c", 6)
    const seedRep = (): Record<string, Row[]> => ({
      buyer_broker_agreements: [
        { id: u("3", 1), brokerage_id: B1, buyer_contact_id: C1, agent_id: A1, status: "active", signed_at: "2026-10-01T15:00:00.000Z" },
        { id: u("3", 2), brokerage_id: B1, buyer_contact_id: C4, agent_id: A1, status: "cancelled", signed_at: "2026-09-01T15:00:00.000Z" },
        { id: u("3", 3), brokerage_id: B2, buyer_contact_id: C3, agent_id: A2, status: "active", signed_at: "2026-10-02T15:00:00.000Z" },
        { id: u("3", 5), brokerage_id: B1, buyer_contact_id: C5, agent_id: A1, status: "active", signed_at: "2026-10-03T15:00:00.000Z" },
      ],
      listing_agreements: [
        { id: u("2", 1), brokerage_id: B1, seller_contact_id: C2, agent_user_id: U_AGENT, listing_id: L1, esign_status: "fully_signed", fully_executed_at: "2026-11-02T15:00:00.000Z" },
        { id: u("2", 4), brokerage_id: B1, seller_contact_id: C4, agent_user_id: U_AGENT, listing_id: null, esign_status: "sent", fully_executed_at: null },
        { id: u("2", 5), brokerage_id: B1, seller_contact_id: C5, agent_user_id: U_AGENT, listing_id: null, esign_status: "fully_signed", fully_executed_at: "2026-11-03T15:00:00.000Z" },
        { id: u("2", 6), brokerage_id: B1, seller_contact_id: C6, agent_user_id: U_AGENT2, listing_id: null, esign_status: "fully_signed", fully_executed_at: "2026-11-04T15:00:00.000Z" },
      ],
      agents: [
        { id: A1, brokerage_id: B1, user_id: U_AGENT, location_id: LOC1 },
        { id: A2, brokerage_id: B2, user_id: U_AGENT2, location_id: LOC2 },
        { id: u("e", 3), brokerage_id: B1, user_id: U_AGENT2, location_id: null },
      ],
      locations: [
        { id: LOC1, brokerage_id: B1, legal_name: "Harbourview Homes of Fairview LLC", dba: null, name: "Fairview", license_state: "NC", license_number: "C12345" },
        { id: LOC2, brokerage_id: B2, legal_name: "Other Tenant Realty Inc", dba: null, name: "Elsewhere", license_state: "SC", license_number: "X9" },
      ],
    })
    if (readRep) {
      const db = memSupabase(seedRep())
      const buyer = await readRep(db, { brokerageId: B1, contactId: C1 })
      const seller = await readRep(db, { brokerageId: B1, contactId: C2, listingId: L1 })
      const both = await readRep(db, { brokerageId: B1, contactId: C5 })
      const none = await readRep(db, { brokerageId: B1, contactId: C4 })
      const noOffice = await readRep(db, { brokerageId: B1, contactId: C6 })
      const otherTenant = await readRep(db, { brokerageId: B1, contactId: C3 })
      const crossAsk = await readRep(db, { brokerageId: B2, contactId: C1 })
      check("§R POSITIVE (red at base) — a buyer with an active signed agreement: \"Represented buyer — signed agreement on file\", tied to the agent's LOCATION brokerage (legal name, state, license)",
        buyer.kind === "recorded" && buyer.lines.length === 1 && buyer.lines[0].label === "Represented buyer — signed agreement on file" && buyer.lines[0].office?.name === "Harbourview Homes of Fairview LLC" && buyer.lines[0].office?.licenseState === "NC", buyer)
      check("§R POSITIVE — a seller with a fully signed listing agreement for this deal's listing: the seller label and the same location (listing agent by users.id → agents.user_id)",
        seller.kind === "recorded" && seller.lines[0]?.side === "seller" && seller.lines[0].label === "Represented seller — signed listing agreement on file" && seller.lines[0].office?.name === "Harbourview Homes of Fairview LLC", seller)
      check("§R — a contact who is buyer AND seller shows both agreements (never a dual-agency label the record does not support)", both.kind === "recorded" && both.lines.map((l: any) => l.side).join(",") === "buyer,seller", both)
      check("§R NEGATIVE — a cancelled buyer agreement and an unsigned listing agreement are NOT representation: \"Not recorded\" in words, never a guess",
        none.kind === "not_recorded" && none.label === "Not recorded" && /No signed representation agreement is recorded/.test(none.detail), none)
      check("§R — an agreement whose agent has no location says the office is not recorded (null), never borrows another office", noOffice.kind === "recorded" && noOffice.lines[0].office === null, noOffice)
      check("§R NEGATIVE (tenant) — another tenant's agreement is never read under this tenant, and this tenant's agreement never under another (both \"not recorded\")",
        otherTenant.kind === "not_recorded" && crossAsk.kind === "not_recorded" && buyer.kind === "recorded")
      const refusing = (table: string) => ({ from: (t: string) => (t === table ? refusedQuery() : (db as any).from(t)) })
      const r1 = await readRep(refusing("listing_agreements"), { brokerageId: B1, contactId: C1 })
      const r2 = await readRep(refusing("locations"), { brokerageId: B1, contactId: C1 })
      const r3 = await readRep(db, { brokerageId: null, contactId: C1 })
      check("§R FAIL CLOSED — a refused agreement read, a refused location read, or no tenant is \"could not be read\" — never \"not recorded\", never a guessed office",
        [r1, r2, r3].every((x: any) => x.kind === "unavailable" && /could not be read/i.test(x.detail)), [r1, r2, r3].map((x: any) => x.kind))
      const cardMod = await tryLoad("app/portal/[contactId]/transaction/[transactionId]/loan-checklist-card.tsx")
      const Card = fn(cardMod, "RelationshipCard")
      if (Card) {
        const h1 = html(React.createElement(Card, { relationship: both }))
        const h2 = textOf(html(React.createElement(Card, { relationship: none })))
        const h3 = textOf(html(React.createElement(Card, { relationship: undefined })))
        const h4 = textOf(html(React.createElement(Card, { relationship: noOffice })))
        check("§R RENDERED (red at base) — the card names each agreement and its location brokerage with its license, as a labelled region",
          /Your relationship with the brokerage/.test(textOf(h1)) && /Represented buyer — signed agreement on file/.test(textOf(h1)) && /With Harbourview Homes of Fairview LLC \(licensed in NC, license C12345\)/.test(textOf(h1)) && /aria-labelledby="relationship-card-title"/.test(h1), textOf(h1).slice(0, 300))
        check("§R RENDERED — none recorded reads \"Not recorded\"; an absent answer reads \"could not be read\"; a missing office reads \"Office: not recorded\"",
          /Not recorded/.test(h2) && /Could not be read/.test(h3) && /Office: not recorded/.test(h4))
        writeArtifact("relationship-card.html", h1 + html(React.createElement(Card, { relationship: none })) + html(React.createElement(Card, { relationship: undefined })))
      } else check("§R RENDERED (red at base) — RelationshipCard exists", false)
    } else check("§R (red at base) — readRepresentationStatus exists beside the gate", false)
    const loader = code("lib/application/transactions.ts")
    const lcd = /export async function loadClientDashboard[\s\S]*?\n}\n/.exec(loader)?.[0] ?? ""
    check("§R WIRING (red at base) — loadClientDashboard proves the session IS the contact (contacts.user_id = auth user, on the caller's client) BEFORE the service client, and returns `relationship` (stripped source)",
      /readRepresentationStatus\(/.test(lcd) && /\.eq\("user_id",\s*uid\)[\s\S]*?if \(provenContact\)[\s\S]*?createServiceClient\(\)/.test(src("lib/application/transactions.ts")) && /\brelationship,/.test(lcd))
    check("§R FAIL CLOSED (stripped source) — a viewer not proven to be the contact reads on its own RLS client, where \"nothing found\" is shown as \"could not be read\"",
      /seen\.kind === "not_recorded" \? unavailable : seen/.test(src("lib/application/transactions.ts")))
    check("§R WIRING (red at base) — the consumer deal view renders the card from the loader's answer", /<RelationshipCard relationship=\{data\.relationship\}/.test(src("app/portal/[contactId]/transaction/[transactionId]/page.tsx")))
  }

  // ═══ §T — G159-18: THE TOPIC POOL FEEDER, ON THE REAL FUNCTION ═══════════════════════════════════════════════════════════
  section("§T G159-18 — repeated questions → ONE topic in the pool (real considerCustomerQuestion, real intake)")
  {
    const wq = await tryLoad("lib/customer-intelligence/website-question-topics.ts")
    const consider = fn(wq, "considerCustomerQuestion")
    if (consider) {
      const db = memSupabase({ chat_sessions: [], chat_messages: [], content_topic_bank: [], tasks: [] })
      const T = db.tables as Record<string, Row[]>
      const joinReader = (_d: unknown, a: { brokerageId: string; since: string }) => {
        const sess = new Map(T.chat_sessions.filter((x) => x.brokerage_id === a.brokerageId && ["website_widget", "portal_widget"].includes(x.session_type)).map((x) => [x.id, x]))
        return Promise.resolve({ rows: T.chat_messages.filter((m) => m.role === "user" && sess.has(m.session_id) && (m.created_at ?? "") >= a.since).map((m) => { const x = sess.get(m.session_id)!; return { askerKey: x.contact_id ? `c:${x.contact_id}` : `s:${x.id}`, content: m.content, createdAt: m.created_at, channel: x.session_type === "portal_widget" ? "portal" as const : "website" as const } }) })
      }
      let n = 0
      const ask = (b: string, contact: string, text: string) => { n++; T.chat_sessions.push({ id: `s-${n}`, brokerage_id: b, contact_id: contact, session_type: "portal_widget", created_at: iso(-n) }); T.chat_messages.push({ id: `m-${n}`, session_id: `s-${n}`, role: "user", content: text, created_at: iso(-n) }) }
      const Q = "How much earnest money is typical?"
      const before = JSON.stringify(Object.fromEntries(Object.entries(T).map(([k, v]) => [k, (v as Row[]).length])))
      ask(B1, C1, Q); ask(B1, C1, Q); ask(B1, C1, "how much earnest money do buyers usually put down?")
      const one = await quiet(() => consider(db, { brokerageId: B1, text: Q, now: NOW }, { readQuestions: joinReader }))
      check("§T NEGATIVE — ONE contact asking three times is one asker: below the floor, nothing in the pool", one.status === "below_floor" && one.askers === 1 && T.content_topic_bank.length === 0, one)
      ask(B2, C2, Q); ask(B2, u("c", 7), Q); ask(B2, u("c", 8), Q)
      ask(B1, C2, Q)
      const two = await quiet(() => consider(db, { brokerageId: B1, text: Q, now: NOW }, { readQuestions: joinReader }))
      check("§T NEGATIVE (tenant) — three askers in ANOTHER tenant never lift this one (still 2 here), and that tenant's pool stays empty too", two.status === "below_floor" && two.askers === 2 && T.content_topic_bank.length === 0, two)
      ask(B1, C3, Q)
      const three = await quiet(() => consider(db, { brokerageId: B1, text: Q, now: NOW }, { readQuestions: joinReader }))
      const bank = T.content_topic_bank
      check("§T POSITIVE — three DISTINCT contacts of ONE tenant → ONE topic proposed to this tenant's pool through the real intake", three.status === "submitted" && three.askers === 3 && bank.length === 1 && bank[0].brokerage_id === B1, { three, bank: bank.length })
      const replay = await quiet(() => consider(db, { brokerageId: B1, text: Q, now: NOW }, { readQuestions: joinReader }))
      const replay2 = await quiet(() => consider(db, { brokerageId: B1, text: Q, now: NOW }, { readQuestions: joinReader }))
      check("§T IDEMPOTENT — replaying the same evaluation twice merges into the SAME topic (still one row)", replay.status === "submitted" && replay2.status === "submitted" && T.content_topic_bank.length === 1, { replay, rows: T.content_topic_bank.length })
      const after = Object.fromEntries(Object.entries(T).map(([k, v]) => [k, (v as Row[]).length]))
      const grown = Object.keys(after).filter((k) => (after[k] ?? 0) > (JSON.parse(before)[k] ?? 0) && !["chat_sessions", "chat_messages"].includes(k))
      // WAVE 159 round Z (lane ZD3, P15): the same crossing now also opens ONE knowledge-article DRAFT for a person to answer
      // (website-question-topics.ts draftFaqArticle). A draft is not published, so the rule below is unchanged — nothing
      // published, no post, no send: the only other table that may grow is learning_modules, by one row, in status draft.
      const drafts = T.learning_modules ?? []
      check("§T NOTHING PUBLISHED — the topic waits as `fresh` in the pool; the only tables written are the pool, its source record and one unpublished FAQ draft (no content published, no post, no send)",
        bank[0]?.status === "fresh" && grown.length >= 1 && grown.every((k) => k === "content_topic_bank" || k === "content_topic_sources" || k === "learning_modules") && drafts.length <= 1 && drafts.every((d) => d.status === "draft"), { status: bank[0]?.status, grown, drafts: drafts.map((d) => d.status) })
      const IDENT = new RegExp(`${C1}|${C2}|${C3}|"s-\\d+"|"m-\\d+"|usually put down`)
      check("§T POSITIVE CONTROL — the identity finder sees a contact id, a session id and the asked words", IDENT.test(`{"c":"${C2}"}`) && IDENT.test('{"session":"s-4"}') && IDENT.test("do buyers usually put down"))
      check("§T — the proposal (pool row, its source record and the FAQ draft) carries no asker identity or words (no contact id, no session id, not the asked sentence)",
        !IDENT.test(JSON.stringify([bank[0] ?? {}, T.content_topic_sources ?? [], drafts])), JSON.stringify([bank[0] ?? {}, T.content_topic_sources ?? [], drafts]).slice(0, 600))
    } else check("§T — considerCustomerQuestion loads", false)
  }

  // ═══ §L — COPY-AUDIT rows in this lane's files ═══════════════════════════════════════════════════════════════════════════
  section("§L COPY-AUDIT — stored keys shown as words (plainLabel), in this lane's files")
  {
    // THE one display vocabulary is app/components/layout/plain-label.ts (159K1). This lane's maps were MERGED onto it (§1 case 1).
    const PL = await tryLoad("app/components/layout/plain-label.ts"); const VCL = (await tryLoad("lib/kernel/vendor-categories.ts"))?.VENDOR_CATEGORY_LABELS // QZ FL: the vendor-category words moved to THE one map (same assertion, same sentence)
    const pl = fn(PL, "plainLabel")
    check("§L (red at base) — the ONE label map (plain-label.ts) writes this lane's stored keys as English: a status, a stage in capitals, a party role, a vendor category, an acronym kept; absent → the fallback",
      !!pl && !!PL.STAGE_LABEL && !!PL.PARTY_ROLE_LABEL && !!VCL && pl(PL.STATUS_LABEL, "countered") === "Countered" && pl(PL.STAGE_LABEL, "UNDER_CONTRACT") === "Under contract"
        && pl(PL.PARTY_ROLE_LABEL, "buyer_attorney") === "Buyer's attorney" && pl(VCL, "pest_control") === "Pest control" && pl(PL.WORDS_ONLY, "hoa_review") === "HOA review"
        && pl(PL.STAGE_LABEL, null, "Stage not recorded") === "Stage not recorded",
      pl ? [pl(PL.STATUS_LABEL ?? {}, "countered"), pl(PL.WORDS_ONLY ?? {}, "hoa_review")] : null)
    const utilsCode = code("lib/utils.ts")
    check("§L ONE VOCABULARY (§6) — the second label map is gone from lib/utils.ts (its tombstone names the survivor), and no file imports plainLabel from it",
      !/\bplainLabel\b/.test(utilsCode) && /plain-label\.ts:\d+ plainLabel/.test(existsSync(join(ROOT, "lib/utils.ts")) ? readFileSync(join(ROOT, "lib/utils.ts"), "utf8") : "")
        && ["app/portal/[contactId]/buyer-home.tsx", "app/portal/[contactId]/seller-home.tsx", "app/portal/[contactId]/lifetime-home.tsx", "app/portal/[contactId]/transaction/[transactionId]/page.tsx", "app/components/compliance/transaction-compliance-tab.tsx"].every((f) => !/plainLabel[^\n]*from "@\/lib\/utils"/.test(src(f))))
    const rows: Array<[string, RegExp, RegExp]> = [
      ["app/portal/[contactId]/buyer-home.tsx", /plainLabel\(STAGE_LABEL, m\.milestone_name\)/, /\{m\.milestone_name\?\.replace\(/],
      ["app/portal/[contactId]/buyer-home.tsx", /plainLabel\(STATUS_LABEL, offer\.status\)/, />\{offer\.status\}</],
      ["app/portal/[contactId]/seller-home.tsx", /plainLabel\(STAGE_LABEL, m\.milestone_name\)/, /\{m\.milestone_name\?\.replace\(/],
      ["app/portal/[contactId]/seller-home.tsx", /plainLabel\(STATUS_LABEL, va\.status\)/, />\{va\.status\}</],
      ["app/portal/[contactId]/lifetime-home.tsx", /plainLabel\(VENDOR_CATEGORY_LABELS, v\.category\)/, /^\s*\{v\.category\}\s*$/m],
      ["app/portal/[contactId]/transaction/[transactionId]/page.tsx", /plainLabel\(PARTY_ROLE_LABEL, item\.category\)/, />\{item\.category\}</],
      ["app/portal/[contactId]/transaction/[transactionId]/page.tsx", /plainLabel\(PARTY_ROLE_LABEL, member\.role\)/, />\{member\.role\}</],
      ["app/components/compliance/transaction-compliance-tab.tsx", /plainLabel\(SEVERITY_LABEL, v\.severity\)/, /\[\{v\.severity\}\]/],
      ["app/components/compliance/transaction-compliance-tab.tsx", /plainLabel\(STAGE_LABEL, log\.transaction\?\.stage/, /stage\?\.replace\(\/_\/g/],
    ]
    check("§L POSITIVE CONTROL — the raw-key finder sees the audited shape in a specimen", rows[1][2].test('<Badge>{offer.status}</Badge>') && rows[8][2].test('log.transaction?.stage?.replace(/_/g, " ")'))
    const bad = rows.filter(([f, good, raw]) => !good.test(src(f)) || raw.test(src(f)))
    check("§L (red at base) — all nine COPY-AUDIT rows in this lane's files print through plainLabel, with no raw key and no underscore trick left (stripped source)", bad.length === 0, bad.map(([f, g]) => `${f} ${g}`))
  }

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
  console.log("  · §V: the stored files are SIMULATED (byte-built MP4 containers served with Range semantics by a stubbed fetch); the real 159V probe reads them. No storage, no network.")
  console.log("  · §W renders the compliance tab with its server actions stubbed to throw: a click is not simulated; the panel is proven handler-free by its stripped source.")
  console.log("  · §R drives the reader over an in-memory tenant; the RLS policies that make the gate necessary were read live (names and quals, no rows). loadClientDashboard itself is judged by stripped source.")
  console.log("  · §T uses the join seam of scripts/portal-answer-guard.ts (chat_messages ⋈ chat_sessions in memory); the intake and the repair hold are the real defaults.")
  console.log("  · The persona guide's words are judged by the steering finder (a fixed word list with a positive control), not by counsel.")
  console.log(`\n${passed} passed, ${failed} failed`)
  if (failed) { console.log(fails.map((f) => `  - ${f}`).join("\n")); console.log("WAVE159_K3_FAIL"); process.exit(1) }
  console.log("WAVE159_K3_PASS")
}
main().catch((e) => { console.error(e); console.log("WAVE159_K3_FAIL"); process.exit(1) })
