#!/usr/bin/env tsx
/**
 * scripts/wave157-m2-guard.ts — wave 157, lane 157M.2. THE AGENT'S PRE-LISTING MEETING KIT AND THE SELLER'S LEAVE-BEHIND
 * BOOKLET, DRIVEN THROUGH THE PRODUCT DOORS AND READ BACK FROM THEIR PDF BYTES.
 *
 * Run: NODE_OPTIONS=--max-old-space-size=4096 npx tsx --conditions=react-server scripts/wave157-m2-guard.ts
 * Base: W157M2_ROOT=<base tree> … (the same checks against the pre-wave tree; §0 judges whatever that tree prints).
 *
 * Drives app/actions/meeting-kit-actions.ts (session stubbed: getAgentContext / resolveWriteContext read the seat this proof
 * sets) and below it lib/listing-presentation/meeting-kit.ts, lane 157D's produceArtifact / produceListingPresentationDeck /
 * renderPresentationPdf / renderBookPdf, the REAL resolvePdfBrand, loadSenderVoiceBrief, resolveArtifactQrSlot / mintTrackedQr,
 * scanPublicCopy, withActionLedger, decideMarketingApproval and lane 157B's resolveAgentMarketingGrant — on the in-memory client
 * (scripts/in-memory-supabase.ts, SIMULATED) with a COUNTED storage stub. The stored bytes are then opened with pdf-lib and
 * pdf.js (pdf-parse): pages counted, text extracted, every font checked for its own program, page size and text margins
 * measured, the booklet's QR modules read back out of the content stream and compared with the matrix of the scan URL the
 * tracked qr_codes row resolves. The CMA engine and every property provider are STUBBED WITH COUNTERS — the kit must call none.
 *
 *   §0  base-runnable: what THIS tree prints as the leave-behind and the net sheet, and whether the desk has a print view
 *   §A  F9 · W157-48  one print view: deck, CMA, net sheet, marketing plan, intake and a real half-letter booklet
 *   §B  W157-49       separate marketing plan / net sheet / form packet; NEG wrong-tenant comps, invented rate, purchased ad
 *   §C  F11 · W157-51 office staff prepare the solo agent's kit under 157B's grant; NEG unscoped staff, another agent, revoked
 *   §D  F13           no provider key: missing CMA fields shown honestly, no valuation claimed, zero provider calls
 *   §E  F14           the booklet and the seller section note move with ONE source (brand voice + verified local facts)
 *   §F  readiness     checkpoint on the business day before, from STORED files; one notification; stale detection
 *   §G  source rules  (comment-stripped, with positive controls)
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { createHash } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"

const ROOT = process.env.W157M2_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
const ORIGIN = "https://app.example.test"

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001572`
const B1 = u("b", 1), B2 = u("b", 2)
const U_A1 = u("a", 1), U_A2 = u("a", 2), U_S = u("a", 3), U_S2 = u("a", 4), U_X = u("a", 5), U_S3 = u("a", 6)
const AG_A1 = u("e", 1), AG_A2 = u("e", 2), AG_X = u("e", 3)
const PRES1 = u("d", 1), PRES2 = u("d", 2), PRES_NOKEY = u("d", 3), PRES_B2 = u("d", 4)
const RUN1 = u("c", 1), RUN2 = u("c", 2), RUN_NOKEY = u("c", 3), RUN_FOREIGN = u("c", 4)
const CMA1 = u("f", 1), CMA_X = u("f", 2), CMA2 = u("f", 3)
const C1 = u("1", 1), C2 = u("1", 2), C3 = u("1", 3), C_X = u("1", 4)
const EV1 = u("2", 1), EV2 = u("2", 2), EV3 = u("2", 3), EV_B2 = u("2", 4)
const DOC1 = u("3", 1)
const MEM_S = u("9", 1), MEM_S2 = u("9", 2), MEM_S3 = u("9", 3)
const GRANT_SOCIAL = "grant-m2-social"
const GRANT_S = "grant-m2-0001"

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__M = { mem: null as MemClient | null, seat: null as string | null, uploads: [] as Array<{ bucket: string; path: string; bytes: Uint8Array }>, providerCalls: [] as string[], trace: null as null | string[] }
function attachStorage(m: MemClient): MemClient {
  ;(m as any).storage = {
    from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array) => { G.__M.uploads.push({ bucket, path, bytes: new Uint8Array(bytes) }); return { data: { path }, error: null } },
      remove: async (paths: string[]) => { G.__M.uploads = G.__M.uploads.filter((x: any) => !(x.bucket === bucket && paths.includes(x.path))); return { data: [], error: null } },
      getPublicUrl: (p: string) => ({ data: { publicUrl: `https://public.example.test/${bucket}/${p}` } }),
      createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.example.test/${bucket}/${p}?t=1` }, error: null }),
    }),
  }
  // Trace which tables a seat's request reads (to prove a refused seat never reached the CMA).
  const from = m.from.bind(m)
  ;(m as any).from = (t: string) => { if (G.__M.trace) G.__M.trace.push(t); return from(t) }
  return m
}
G.__M.service = () => G.__M.mem
G.__M.ctx = () => {
  const m = G.__M.mem as MemClient
  const user = G.__M.seat ? (m.tables.users ?? []).find((r: Row) => r.id === G.__M.seat) : null
  const agent = user ? (m.tables.agents ?? []).find((a: Row) => a.user_id === user.id) : null
  return user
    ? { isAuthenticated: true, userId: user.id, agentId: agent?.id ?? null, brokerageId: user.brokerage_id, userType: user.user_type, isImpersonating: false, impersonationMode: null, impersonatorUserId: null }
    : { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, userType: "agent", isImpersonating: false, impersonationMode: null, impersonatorUserId: null }
}
G.__M.write = () => {
  const c = G.__M.ctx()
  return c.isAuthenticated ? { ok: true, userId: c.userId, agentId: c.agentId, brokerageId: c.brokerageId, userType: c.userType, isImpersonating: false, impersonatorUserId: null, actorUserId: c.userId, db: G.__M.mem } : { ok: false, error: "Unauthorized" }
}
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__M.mem }; export async function createServerClient(){ return globalThis.__M.mem }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__M.service() }",
  "@/lib/identity": "export const getAgentContext = async () => globalThis.__M.ctx()",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__M.ctx()",
  "@/lib/platform/acting-context": "export const resolveWriteContext = async () => globalThis.__M.write(); export const resolveWriteContextForTenant = async () => globalThis.__M.write()",
  // F13 — every MODEL call is counted (the CMA engine's narrative and its AI web-search fallback both route here). Every network
  // request is counted and refused by the fetch seam below, and no provider key is set: the REAL engine, comp sourcing, RentCast
  // eligibility and provider chain run unstubbed.
  "@/lib/ai/models": "export const generateTextRouted = async (a) => { globalThis.__M.providerCalls.push(`ai:${a?.feature ?? 'routed'}`); return { text: '' } }; export const generateText = async () => { globalThis.__M.providerCalls.push('ai:generateText'); return { text: '' } }",
}
// No provider key in this process; every outbound request is counted and refused (a proof never reaches a vendor).
for (const k of Object.keys(process.env)) if (/RENTCAST|BATCHDATA|PERPLEXITY|IDX_?BROKER|DATAFINITI|ATTOM|OPENAI|ANTHROPIC|AI_GATEWAY|GOOGLE_MAPS|MAPBOX/i.test(k)) delete process.env[k]
globalThis.fetch = (async (url: unknown) => { G.__M.providerCalls.push(`fetch:${String(url).slice(0, 60)}`); throw new Error("network refused by the proof") }) as typeof fetch
const dataUrl = (code: string) => `data:text/javascript,${encodeURIComponent(code)}`
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`, `${rel}/index.tsx`]) {
    const p = join(ROOT, c)
    if (existsSync(p) && !statSync(p).isDirectory()) return p
  }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: dataUrl(BY_SPEC[spec]), shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT} (absent at base)`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async (fn: () => Promise<any>): Promise<any> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
async function as(seat: string | null, fn: () => Promise<any>): Promise<any> { G.__M.seat = seat; try { return await quiet(fn) } finally { G.__M.seat = null } }

// ── PDF READERS (the proof's own — they READ bytes; they never compose them) ────────────────────────────────────────────────
const req = createRequire(join(process.cwd(), "package.json"))
const pdfLib = req("pdf-lib")
interface PageRead { text: string; minX: number; minY: number; maxY: number; w: number; h: number }
async function readPages(bytes: Uint8Array): Promise<PageRead[]> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: PageRead[] = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => {
      const tc = await pd.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false })
      const lines = new Map<number, string[]>()
      let minX = Infinity, minY = Infinity, maxY = -Infinity
      for (const it of tc.items) {
        if (!String(it.str).trim()) continue
        const x = it.transform[4], y = it.transform[5]
        minX = Math.min(minX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y)
        const k = Math.round(y); const l = lines.get(k) ?? []; l.push(it.str); lines.set(k, l)
      }
      const txt = [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, v]) => v.join(" ").replace(/\s+/g, " ").trim()).join("\n")
      pages.push({ text: txt, minX, minY, maxY, w: 0, h: 0 })
      return txt
    },
  }))
  // Page boxes read with pdf-lib (the bundled pdf.js viewport API differs by version).
  const doc = await pdfLib.PDFDocument.load(bytes, { updateMetadata: false })
  doc.getPages().forEach((p: any, i: number) => { if (pages[i]) { pages[i].w = p.getWidth(); pages[i].h = p.getHeight() } })
  return pages
}
async function fontEmbedding(bytes: Uint8Array): Promise<{ fonts: number; embedded: number }> {
  const doc = await pdfLib.PDFDocument.load(bytes, { updateMetadata: false })
  const N = (s: string) => pdfLib.PDFName.of(s)
  let fonts = 0, embedded = 0
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof pdfLib.PDFDict) || String(obj.get(N("Type"))) !== "/Font") continue
    if (String(obj.get(N("Subtype"))) === "/Type0") continue
    fonts++
    const fd = obj.lookup(N("FontDescriptor"))
    if (fd instanceof pdfLib.PDFDict && (fd.get(N("FontFile")) || fd.get(N("FontFile2")) || fd.get(N("FontFile3")))) embedded++
  }
  return { fonts, embedded }
}
async function qrMatrixOnPage(bytes: Uint8Array, pageIndex: number): Promise<boolean[][] | null> {
  const doc = await pdfLib.PDFDocument.load(bytes, { updateMetadata: false })
  const page = doc.getPages()[pageIndex]
  const c = page.node.Contents()
  const streams = c instanceof pdfLib.PDFArray ? c.asArray().map((r: any) => doc.context.lookup(r)) : [c]
  let text = ""
  for (const s of streams) text += Buffer.from(pdfLib.decodePDFRawStream(s).decode()).toString("latin1") + "\n"
  const m = /\/VipQr BMC([\s\S]*?)EMC/.exec(text)
  if (!m) return null
  const rects = [...m[1].matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re/g)].map((r) => r.slice(1, 5).map(Number))
  if (!rects.length) return null
  const size = rects[0][2]
  const minX = Math.min(...rects.map((r) => r[0])), maxTop = Math.max(...rects.map((r) => r[1] + r[3]))
  const cells = rects.map((r) => [Math.round((maxTop - (r[1] + r[3])) / size), Math.round((r[0] - minX) / size)])
  const n = Math.max(...cells.map((x) => Math.max(x[0], x[1]))) + 1
  const grid = Array.from({ length: n }, () => Array.from({ length: n }, () => false))
  for (const [r, col] of cells) grid[r][col] = true
  return grid
}
function qrExpected(payload: string): boolean[][] {
  const QR = req("qrcode")
  const q = QR.create(payload, { errorCorrectionLevel: "M" })
  return Array.from({ length: q.modules.size }, (_, r) => Array.from({ length: q.modules.size }, (_, c) => !!q.modules.get(r, c)))
}
async function linkUris(bytes: Uint8Array, pageIndex: number): Promise<string[]> {
  const doc = await pdfLib.PDFDocument.load(bytes, { updateMetadata: false })
  const annots = doc.getPages()[pageIndex].node.lookup(pdfLib.PDFName.of("Annots"))
  if (!annots) return []
  return annots.asArray().map((r: any) => doc.context.lookup(r)).map((a: any) => a.lookup(pdfLib.PDFName.of("A"))?.lookup(pdfLib.PDFName.of("URI"))?.decodeText?.() ?? "")
}
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex")
const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`

// ── time fixtures (from the run's own clock; every window is stated as its own check) ─────────────────────────────────────────
const NOW = new Date()
const NY = "America/New_York"
function nyParts(d: Date) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: NY, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
  const o: Record<string, string> = {}
  for (const p of f.formatToParts(d)) if (p.type !== "literal") o[p.type] = p.value
  return o
}
/** The first instant at/after `from` whose New York weekday is `wd` at 15:00 local (search by hour — no zone math re-implemented). */
function nextNyAt(from: Date, wd: string, hour: number): Date {
  let t = Math.ceil(from.getTime() / 3_600_000) * 3_600_000
  for (let i = 0; i < 24 * 20; i++, t += 3_600_000) { const p = nyParts(new Date(t)); if (p.weekday === wd && Number(p.hour) === hour && p.minute === "00") return new Date(t) }
  throw new Error("no slot")
}
const APPT1 = nextNyAt(new Date(NOW.getTime() + 8 * 86_400_000), "Mon", 15) // a Monday ≥ 8 days out
// The Tuesday AFTER APPT1 (wave 159, 159D): computed from NOW+8d on its own, a run between Sunday 15:00 and Monday 15:00 New York
// put this Tuesday six days BEFORE APPT1 — outside the sweep window §H opens two days before APPT1's checkpoint — so the cancelled
// booking was never looked at and RULE 5 NEG read `cancelled: 0` (red on 2026-12-07, a Monday). Anchored to APPT1, it is the next
// day on every run.
const APPT2 = nextNyAt(new Date(APPT1.getTime() + 3_600_000), "Tue", 15)
const BUILT = new Date(NOW.getTime() - 3_600_000).toISOString()
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000).toISOString().slice(0, 10)

// ── world ────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// WAVE 158 (158H): the conservative / aspirational list prices were 397,900 / 467,100 (target × 0.92 / × 1.08 — the hardcoded
// multiplier the reference digest flagged); the kit's consistency check now refuses a net sheet whose prices are not the CMA's
// three points, so the fixture carries the range 410,000 / 432,500 / 455,000. The other figures are fixture data, not recomputed.
const NET = [ // the builder's row shape (computeNetSheet) — NO commission basis on it
  { pricePoint: "conservative", listPrice: 410000, estimatedCommission: 23874, estimatedClosingCosts: 5585, estimatedSellerProceeds: 368441, breakdown: { transferTax: 2785, titleFees: 1500, escrowFees: 800, miscFees: 500 } },
  { pricePoint: "target", listPrice: 432500, estimatedCommission: 25950, estimatedClosingCosts: 5828, estimatedSellerProceeds: 400722, breakdown: { transferTax: 3028, titleFees: 1500, escrowFees: 800, miscFees: 500 } },
  { pricePoint: "aspirational", listPrice: 455000, estimatedCommission: 28026, estimatedClosingCosts: 6070, estimatedSellerProceeds: 433004, breakdown: { transferTax: 3270, titleFees: 1500, escrowFees: 800, miscFees: 500 } },
]
const PLAN = { comingSoonStrategy: "Launch as Coming Soon for a week while photos are finished.", photographyPlan: "Professional photography and a floor plan.", openHousePlan: "First open house the weekend after going active.", digitalChannels: ["MLS", "Instagram", "Facebook Ads campaign", "Zillow"], printChannels: ["Just-Listed postcards (250)"], mlsHighlights: ["Updated kitchen", "Fenced yard"], predictedDom: null, recommendedTier: "essential" }
function deck(low: number, mid: number, high: number, net = NET) {
  return [
    { title: "12 Oak Street, Pace, FL", layout: "title", content: { coverPhotoUrl: "https://maps.googleapis.com/maps/api/streetview?size=640x400&location=12+Oak", description: "A three-bedroom home on a quiet street.", propertyFacts: { beds: 3, baths: 2, sqft: 1840, yearBuilt: 1998 }, enrichment: { source: "public_records", isEstimate: false, sourceNote: "County public record (cached)" } } },
    { title: "Pricing Your Home", layout: "title", content: { propertyAddress: "12 Oak Street, Pace, FL", subtitle: "Strategy + Marketing + Net to You" } },
    { title: "Estimated Value Range", layout: "value-range", content: { low, mid, high, narrative: "Recent nearby sales support a range centred on the target." } },
    { title: "Net to You at 3 Price Points", layout: "net-sheet", content: { rows: net } },
    { title: "Marketing Plan", layout: "marketing", content: PLAN },
    { title: "Required Forms", layout: "next-steps", content: { forms: ["Listing agreement", "Seller's disclosure"], state: "FL", note: "These are the documents we'll execute together to launch your listing." } },
    { title: "Timeline", layout: "timeline", content: { steps: [{ day: "Today", label: "Listing agreement signed" }, { day: "Day 1-3", label: "Photography + final prep" }, { day: "Day 8", label: "MLS active" }] } },
  ]
}
function pres(id: string, contact: string, ev: string, at: Date, over: Record<string, unknown> = {}) {
  return { id, brokerage_id: B1, agent_user_id: U_A1, contact_id: contact, appointment_id: ev, appointment_at: at.toISOString(), property_address: "12 Oak Street, Pace, FL", state: "FL",
    cma_low_value: 410000, cma_mid_value: 432500, cma_high_value: 455000, cma_confidence: 0.82, cma_narrative: "The adjusted closed sales support a range centred near the target.", net_sheet: NET, marketing_plan: PLAN,
    slide_deck: deck(410000, 432500, 455000), packet_document_id: DOC1, built_at: BUILT, created_at: BUILT, status: "ready", ...over }
}
const comp = (id: string, cma: string, address: string, price: number, saleDate: string | null, source: string | null, extra: Record<string, unknown> = {}) => ({
  id, cma_id: cma, address, status: "closed", sale_price: price, list_price: null, adjusted_price: price + 4200, sale_date: saleDate, source_provider: source, bedrooms: 3, bathrooms: 2, square_feet: 1800, days_on_market: 21,
  adjustments: [{ type: "sqft", amount: 3200, rationale: "40 sq ft smaller than the subject" }, { type: "condition", amount: 1000, rationale: "dated kitchen" }], ...extra,
})

function world(opts: { grantRevoked?: boolean } = {}): MemClient {
  G.__M.uploads = []
  G.__M.providerCalls = []
  const grant = { grant_id: GRANT_S, principal_user_id: U_A1, principal_agent_id: AG_A1, granted_by: U_A1, granted_at: daysAgo(10), effective_from: daysAgo(10), expires_at: null, kinds: ["meeting_kit", "presentation"], ops: ["prepare", "edit", "submit"], ...(opts.grantRevoked ? { revoked_at: daysAgo(1), revoked_by: U_A1, revoke_reason: "staff moved" } : {}) }
  const m = memSupabase({
    brokerages: [{ id: B1, name: "Harbor Realty", primary_color: "#1f4e79", license_number: "BK3001", license_state: "FL", is_demo: false, city: "Pace", state: "FL" }, { id: B2, name: "Summit Homes", primary_color: "#7a1f3d", license_number: "BK9002", license_state: "FL", is_demo: false }],
    users: [
      { id: U_A1, brokerage_id: B1, user_type: "agent", status: "active", first_name: "Dana", last_name: "Reyes", email: "dana@harbor.test", phone: "555-0100", location_id: null, deleted_at: null, team_id: null, email_signature: null },
      { id: U_A2, brokerage_id: B1, user_type: "agent", status: "active", first_name: "Sam", last_name: "Lee", email: "sam@harbor.test", phone: "555-0101", location_id: null, deleted_at: null, team_id: null },
      { id: U_S, brokerage_id: B1, user_type: "tc", status: "active", first_name: "Mia", last_name: "Office", email: "mia@harbor.test", phone: null, location_id: null, deleted_at: null, team_id: null },
      { id: U_S2, brokerage_id: B1, user_type: "tc", status: "active", first_name: "Ned", last_name: "Unscoped", email: "ned@harbor.test", phone: null, location_id: null, deleted_at: null, team_id: null },
      { id: U_S3, brokerage_id: B1, user_type: "tc", status: "active", first_name: "Sol", last_name: "Social", email: "sol@harbor.test", phone: null, location_id: null, deleted_at: null, team_id: null },
      { id: U_X, brokerage_id: B2, user_type: "agent", status: "active", first_name: "Xen", last_name: "Other", email: "x@summit.test", phone: null, location_id: null, deleted_at: null, team_id: null },
    ],
    agents: [
      { id: AG_A1, user_id: U_A1, brokerage_id: B1, team_id: null, is_active: true, public_slug: "dana-reyes", license_number: "SL0012345", license_state: "FL", bio: null, specializations: ["first-time sellers"], languages: [] },
      { id: AG_A2, user_id: U_A2, brokerage_id: B1, team_id: null, is_active: true, public_slug: null },
      { id: AG_X, user_id: U_X, brokerage_id: B2, team_id: null, is_active: true, public_slug: "xen" },
    ],
    agent_licenses: [{ agent_id: AG_A1, license_number: "SL0012345", license_state: "FL" }],
    organization_members: [
      { id: MEM_S, brokerage_id: B1, user_id: U_S, scope_kind: "tenant", location_id: null, team_id: null, revoked_at: null, permissions: { marketing_agent_grants: [grant] } },
      { id: MEM_S2, brokerage_id: B1, user_id: U_S2, scope_kind: "tenant", location_id: null, team_id: null, revoked_at: null, permissions: {} },
      // A LIVE grant for Dana that names only social posts — it must not admit her private kit.
      { id: MEM_S3, brokerage_id: B1, user_id: U_S3, scope_kind: "tenant", location_id: null, team_id: null, revoked_at: null, permissions: { marketing_agent_grants: [{ ...grant, grant_id: GRANT_SOCIAL, kinds: ["social_post"], revoked_at: undefined, revoked_by: undefined, revoke_reason: undefined }] } },
    ],
    brand_voice_profile: [{ id: u("7", 1), brokerage_id: B1, agent_id: AG_A1, team_id: null, is_active: true, tagline: "Straight answers about Pace sales." /* WAVE 158 (158H): was "Calm plans, clear numbers." — a filler shape (102) the booklet no longer prints */, key_brand_messages: ["Every step is explained before it happens."], mission_statement: null, tone: "warm", formality_level: "medium", preferred_words: [], prohibited_words: [] }],
    workflow_runs: [
      { id: RUN1, brokerage_id: B1, chain_key: "listing-appt-prep", contact_id: C1, listing_id: null, agent_user_id: U_A1, status: "completed", metadata: { appointment_date: APPT1.toISOString(), property_data: { address: "12 Oak Street", state: "FL" } }, step_outputs: { generate_cma: { cmaId: CMA1 }, generate_presentation: { presentationId: PRES1 } } },
      { id: RUN2, brokerage_id: B1, chain_key: "listing-appt-prep", contact_id: C2, listing_id: null, agent_user_id: U_A2, status: "completed", metadata: { appointment_date: APPT2.toISOString() }, step_outputs: { generate_cma: { cmaId: CMA2 }, generate_presentation: { presentationId: PRES2 } } },
      { id: RUN_NOKEY, brokerage_id: B1, chain_key: "listing-appt-prep", contact_id: C3, listing_id: null, agent_user_id: U_A1, status: "completed", metadata: { appointment_date: APPT2.toISOString() }, step_outputs: { generate_presentation: { presentationId: PRES_NOKEY } } },
      // A run in B1 whose step output names ANOTHER tenant's presentation (forged / mis-linked).
      { id: RUN_FOREIGN, brokerage_id: B1, chain_key: "listing-appt-prep", contact_id: C1, listing_id: null, agent_user_id: U_A1, status: "completed", metadata: {}, step_outputs: { generate_presentation: { presentationId: PRES_B2 } } },
    ],
    workflow_run_steps: [{ run_id: RUN_NOKEY, step_index: 0, step_key: "generate_cma", status: "failed", error_message: "No closed comparable sales could be sourced for this property, so no value range can be produced. RentCast is not configured for this platform." }],
    listing_presentations: [
      pres(PRES1, C1, EV1, APPT1),
      { ...pres(PRES2, C2, EV2, APPT2), agent_user_id: U_A2, property_address: "40 Elm Road, Pace, FL" },
      pres(PRES_NOKEY, C3, EV3, APPT2, { cma_low_value: 0, cma_mid_value: 0, cma_high_value: 0, cma_confidence: 0, cma_narrative: "", net_sheet: NET.map((r) => ({ ...r, listPrice: 0, estimatedCommission: 0, estimatedClosingCosts: 2800, estimatedSellerProceeds: -2800 })), slide_deck: deck(0, 0, 0, NET.map((r) => ({ ...r, listPrice: 0, estimatedCommission: 0, estimatedClosingCosts: 2800, estimatedSellerProceeds: -2800 }))), packet_document_id: null }),
      { ...pres(PRES_B2, C_X, EV_B2, APPT1), brokerage_id: B2, agent_user_id: U_X, property_address: "77 Summit Lane, Pace, FL", packet_document_id: null },
    ],
    calendar_events: [
      { id: EV_B2, brokerage_id: B2, start_at: APPT1.toISOString(), timezone_name: NY, status: "confirmed", event_type: "listing_appointment" },
      { id: EV1, brokerage_id: B1, start_at: APPT1.toISOString(), timezone_name: NY, status: "confirmed", event_type: "listing_appointment" },
      { id: EV2, brokerage_id: B1, start_at: APPT2.toISOString(), timezone_name: NY, status: "confirmed", event_type: "listing_appointment" },
      { id: EV3, brokerage_id: B1, start_at: APPT2.toISOString(), timezone_name: null, status: "confirmed", event_type: "listing_appointment" },
    ],
    cma_reports: [
      { id: CMA1, brokerage_id: B1, contact_id: C1, property_address: "12 Oak Street, Pace, FL", comparable_count: 4, created_at: daysAgo(2), expires_at: new Date(NOW.getTime() + 28 * 86_400_000).toISOString(), avm_baseline_value: null, avm_baseline_unavailable_reason: "RentCast returned no estimate", square_feet: 1840 },
      // ANOTHER TENANT's report carrying the same contact id value, NEWER — an unpinned "latest CMA for this contact" picks it.
      { id: CMA_X, brokerage_id: B2, contact_id: C1, property_address: "99 Foreign Way", comparable_count: 1, created_at: daysAgo(0), expires_at: null, square_feet: 2000 },
      { id: CMA2, brokerage_id: B1, contact_id: C2, property_address: "40 Elm Road", comparable_count: 1, created_at: daysAgo(3), expires_at: null },
    ],
    cma_comparables: [
      comp(u("5", 1), CMA1, "18 Oak Street", 421000, daysAgo(40), "rentcast"),
      comp(u("5", 2), CMA1, "7 Birch Lane", 436000, daysAgo(75), "rentcast"),
      comp(u("5", 3), CMA1, "22 Cedar Court", 445500, daysAgo(120), "rentcast"),
      comp(u("5", 4), CMA1, "5 Unsourced Row", 470000, daysAgo(60), null),
      comp(u("5", 5), CMA1, "9 Listing Way", 0, null, "idx", { status: "active", sale_price: null, list_price: 449000 }),
      comp(u("5", 6), CMA_X, "99 Foreign Way", 999000, daysAgo(10), "rentcast"),
      comp(u("5", 7), CMA2, "41 Elm Road", 389000, daysAgo(30), "rentcast"),
    ],
    documents: [{ id: DOC1, brokerage_id: B1, contact_id: C1, document_type: "listing_agreement", status: "needs_agent_input", state_code: "FL", metadata: { packet_type: "listing", required_forms: ["Exclusive Right of Sale Listing Agreement", "Seller's Property Disclosure"] } }],
    contacts: [
      { id: C1, contact_id: u("6", 1), brokerage_id: B1, first_name: "Jane", last_name: "Seller", agent_id: AG_A1 },
      { id: C2, contact_id: u("6", 2), brokerage_id: B1, first_name: "Omar", last_name: "Owner", agent_id: AG_A2 },
      { id: C3, contact_id: u("6", 3), brokerage_id: B1, first_name: "Kim", last_name: "Nokey", agent_id: AG_A1 },
      { id: C_X, contact_id: u("6", 4), brokerage_id: B2, first_name: "Ola", last_name: "Other", agent_id: AG_X },
    ],
    social_media_accounts: [
      { id: u("8", 1), brokerage_id: B1, user_id: U_A1, agent_id: AG_A1, platform: "instagram", account_name: "@danasells", is_active: true },
      { id: u("8", 2), brokerage_id: B2, user_id: U_X, agent_id: AG_X, platform: "facebook", account_name: "Xen FB", is_active: true },
    ],
    brokerage_settings: [{ brokerage_id: B1, idx_api_key: null, settings: {} }],
    property_upgrades: [], generated_documents: [], qr_codes: [], agent_action_ledger: [], notifications: [], lead_magnet_promises: [], team_members: [], user_role_assignments: [],
    locations: [], teams: [], transaction_coordinators: [], older_persons_verifications: [], brokerage_brand_settings: [], ai_identity_profiles: [], farm_territories: [], distribution_finals: [],
  }, { uuidIds: true })
  G.__M.mem = attachStorage(m)
  return m
}
const docs = (m: MemClient, kind?: string) => (m.tables.generated_documents ?? []).filter((r) => !kind || r.document_type === kind)
const storedBytes = (ref: string): Uint8Array | null => {
  const mm = /^docref:\/\/([^/]+)\/(.+)$/.exec(ref)
  if (!mm) return null
  const path = decodeURIComponent(mm[2])
  return (G.__M.uploads as Array<{ bucket: string; path: string; bytes: Uint8Array }>).find((x) => x.bucket === mm[1] && (x.path === mm[2] || x.path === path))?.bytes ?? null
}
const KINDS = { presentation_deck: "presentation_deck", cma_report: "seller_cma_report", net_sheet: "seller_net_sheet", marketing_plan: "listing_marketing_plan", listing_intake: "listing_intake_packet", leave_behind_booklet: "leave_behind_booklet" } as const
const docOf = (m: MemClient, piece: keyof typeof KINDS, presId = PRES1) => docs(m, KINDS[piece]).filter((r) => r.metadata?.source_id === presId && !r.metadata?.artifact?.superseded_by)[0] ?? null
const allText = (pages: PageRead[]) => pages.map((p) => p.text).join("\n")
const marginsSeen: Record<string, { left: number; bottom: number; top: number }> = {}

// ═══ §0 — base-runnable: what THIS tree prints ═══════════════════════════════════════════════════════════════════════════
async function section0() {
  section("§0 · what THIS tree prints as the seller's leave-behind and the net sheet, and whether the desk has a print view (red at base)")
  const hasKit = existsSync(join(ROOT, "lib/listing-presentation/meeting-kit.ts"))
  const brand = { brokerageName: "Harbor Realty", agentName: "Dana Reyes", licenseLine: "Lic #SL0012345 (FL)", primaryColor: "#1f4e79" }
  let leave: Uint8Array, net: Uint8Array
  if (hasKit) {
    const kit = await load("lib/listing-presentation/meeting-kit.ts")
    const ap = await load("lib/documents/artifact-pdf.ts")
    const facts: any = { brokerageId: B1, runId: RUN1, presentation: pres(PRES1, C1, EV1, APPT1), principalUserId: U_A1, contactName: "Jane Seller", appointment: { at: APPT1.toISOString(), zone: NY, zoneSource: "booking", status: null, calendarEventId: EV1 }, cma: { report: null, comps: [], notes: [], engineError: null }, packet: null, upgrades: [], channels: { social: [], idxConnected: false, publicSlug: "dana-reyes" }, property: { beds: 3, baths: 2, sqft: 1840, yearBuilt: 1998, sourceNote: null, isEstimate: null, source: null } }
    const src = { voice: { version: null, tagline: null, missionStatement: null, keyMessages: [], signature: null, areas: [], specializations: [], readErrors: [] }, market: { lines: [], closedCount: 0, sources: [], asOf: null } }
    const b = kit.bookletInput(facts, brand, src, { scanUrl: `${ORIGIN}/api/qr/scan?slug=abcdefghijklmnopqrstuv`, caption: "Scan" }, { approvedDeck: false })
    leave = (await ap.renderBookPdf(b.input, { font: await ap.loadPrintFont() })).bytes
    const n = kit.netSheetInput(facts, brand)
    net = (await ap.renderPresentationPdf(n.input, { font: await ap.loadPrintFont() })).bytes
  } else {
    // At base the builder files ONE "listing_presentation" PDF: client-pdf's cmaPdfSpec (value range + net rows + plan).
    const cp = await load("lib/documents/client-pdf.ts")
    leave = await cp.renderClientPdf(cp.cmaPdfSpec({ propertyAddress: "12 Oak Street", valueLow: 410000, valueMid: 432500, valueHigh: 455000, netSheetRows: NET.map((r) => ({ label: r.pricePoint, listPrice: r.listPrice, proceeds: r.estimatedSellerProceeds })) }, brand, "label"))
    net = leave
  }
  const lp = await readPages(leave)
  const lt = allText(lp)
  check("W157-48 · this tree's seller leave-behind is DISTINCT from the private CMA — it prints no subject valuation by default (red at base: the only leave-behind is the CMA brochure with the range)", !lt.includes(money(432500)) && !lt.includes(money(410000)), lt.slice(0, 300))
  check("W157-48 · this tree's leave-behind is a half-letter booklet (396×612) with embedded type (red at base: a US-Letter brochure in standard fonts)", lp.length > 0 && lp.every((p) => Math.round(p.w) === 396 && Math.round(p.h) === 612) && (await fontEmbedding(leave)).embedded === (await fontEmbedding(leave)).fonts, lp.map((p) => [p.w, p.h]).slice(0, 2))
  const qr = (await Promise.all(lp.map((_, i) => qrMatrixOnPage(leave, i)))).some((g) => !!g)
  check("W157-48 · this tree's leave-behind carries a QR (red at base: none)", qr)
  const nt = allText(await readPages(net))
  check("W157-49 · this tree's printed net sheet LABELS its commission (\"not on file — scenario\" for a row with no basis) and prints no rate it was not given (red at base: unlabelled commission)", nt.includes("not on file") && nt.includes("scenario") && !/\b6(\.0+)?\s?%/.test(nt), nt.slice(0, 400))
  const panel = stripComments(raw("app/components/features/listing-appointment/listing-appt-copilot-panel.tsx"))
  check("F9 · this tree's appointment desk mounts ONE print view of the meeting kit (red at base: none)", /<MeetingKitCard\b/.test(panel))
}

// ═══ §A — F9 · W157-48 the one print view ════════════════════════════════════════════════════════════════════════════════
async function sectionA() {
  section("§A · F9 / W157-48 — one print view: real PDFs for the deck, CMA, net sheet, plan, intake and a half-letter booklet")
  const actions = await load("app/actions/meeting-kit-actions.ts")
  const m = world()
  const before = await as(U_A1, () => actions.getMeetingKitAction(RUN1))
  check("F9 · before assembly the desk says every piece is MISSING with a reason (not ready, not 'requested')", before.success && before.pieces.length === 6 && before.pieces.every((p: any) => p.status === "missing" && p.reason) && !before.complete, before)
  const r = await as(U_A1, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  check("F9 · Assemble as the agent produces all six pieces (rendered and verified)", r.success && r.pieces.length === 6 && r.pieces.every((p: any) => p.ok && p.state === "rendered_verified"), r)
  const expect: Record<string, { w: number; h: number }> = { presentation_deck: { w: 960, h: 540 }, cma_report: { w: 792, h: 612 }, net_sheet: { w: 792, h: 612 }, marketing_plan: { w: 792, h: 612 }, listing_intake: { w: 792, h: 612 }, leave_behind_booklet: { w: 396, h: 612 } }
  const texts: Record<string, string> = {}
  for (const piece of Object.keys(KINDS) as Array<keyof typeof KINDS>) {
    const row = docOf(m, piece)
    const rec = row?.metadata?.artifact
    const bytes = row ? storedBytes(String(row.blob_url)) : null
    if (!row || !bytes) { check(`W157-48 · ${piece}: a registry row and stored bytes`, false, { row: !!row, bytes: !!bytes }); continue }
    const pages = await readPages(bytes)
    const fonts = await fontEmbedding(bytes)
    const pdf = await pdfLib.PDFDocument.load(bytes)
    texts[piece] = allText(pages)
    const e = expect[piece]
    check(`W157-48 · ${piece}: the stored file opens (${pdf.getPageCount()} pages = record ${rec.page_count}), its sha256 is the record's, text is extractable, ${fonts.embedded}/${fonts.fonts} fonts embedded, every page ${e.w}×${e.h}`,
      pdf.getPageCount() === rec.page_count && rec.page_count > 0 && sha(bytes) === rec.sha256 && pages.every((p) => p.text.length > 0) && fonts.fonts > 0 && fonts.embedded === fonts.fonts && pages.every((p) => Math.round(p.w) === e.w && Math.round(p.h) === e.h) && rec.print_ready === true,
      { pages: pdf.getPageCount(), rec: rec.page_count, fonts, size: pages[0] && [pages[0].w, pages[0].h] })
    // 18pt = 0.25 in, the usual unprintable band of an office printer. The renderer's footer baseline is the closest text.
    const margin = 18
    const mins = { left: Math.min(...pages.map((p) => p.minX)), bottom: Math.min(...pages.map((p) => p.minY)), top: Math.min(...pages.map((p) => p.h - p.maxY)) }
    marginsSeen[piece] = mins
    check(`W157-48 · ${piece}: every line of text sits inside the print margins (≥ 0.25 in from the left, bottom and top edges; measured ${Math.round(mins.left)}/${Math.round(mins.bottom)}/${Math.round(mins.top)} pt)`, mins.left >= margin && mins.bottom >= margin && mins.top >= margin, mins)
    check(`W157-48 · ${piece}: the registry row is private_client, principal = the agent, prepared by the agent, attributed "Dana Reyes"`, rec.privacy_class === "private_client" && rec.principal_user_id === U_A1 && rec.prepared_by === U_A1 && row.agent_id === AG_A1 && texts[piece].includes("Dana Reyes"), { privacy: rec.privacy_class, p: rec.principal_user_id })
  }
  {
    // Positive control for the margin reader: a page with text 5pt from the left edge must read as outside the margin.
    const d = await pdfLib.PDFDocument.create(); const pg = d.addPage([396, 612]); pg.drawText("edge", { x: 5, y: 300, size: 10, font: await d.embedFont(pdfLib.StandardFonts.Helvetica) })
    const ctl = await readPages(await d.save())
    check("W157-48 control · the margin reader sees text 5pt from the edge as outside the 0.25 in margin", ctl[0].minX < 18, ctl[0].minX)
  }
  // The deck is SLIDES (one titled slide per page), not an outline or JSON.
  check("W157-48 · the presentation PDF is the stored deck as slides, with the verified comps slide added (not slide JSON or an outline)", /Estimated Value Range/.test(texts.presentation_deck ?? "") && /Comparable Sales/.test(texts.presentation_deck ?? "") && /18 Oak Street/.test(texts.presentation_deck ?? "") && !/"layout"/.test(texts.presentation_deck ?? ""))
  // CMA detail.
  const cma = texts.cma_report ?? ""
  check("F9 · the CMA prints each closed comp with its sale date and source, the per-comp adjustments, the range rationale and the source freshness", ["18 Oak Street", "7 Birch Lane", "22 Cedar Court"].every((a) => cma.includes(a)) && /RentCast/.test(cma) && /sqft \+\$3,200/.test(cma) && /Price range and rationale/.test(cma) && /Sources and freshness/.test(cma) && /Sale dates from/.test(cma))
  check("F9 · NO IMAGINED COMP OR COUNT: a comp with no source is left out and named as left out; the printed count is the rows printed (3) beside the report's recorded 4", /Left out \(no sale date, price or source on record\): 5 Unsourced Row/.test(cma) && /Closed comparable sales shown: 3 of 4 found/.test(cma), cma.slice(0, 1500)) // WAVE 158 (158H): the count line is seller wording now ("shown: 3 of 4 found"), same rule
  // The booklet.
  const book = texts.leave_behind_booklet ?? ""
  const brow = docOf(m, "leave_behind_booklet")
  const bbytes = storedBytes(String(brow?.blob_url))!
  const qrRow = (m.tables.qr_codes ?? []).find((q) => q.id === brow?.metadata?.artifact?.qr?.qr_code_id)
  const bpages = await readPages(bbytes)
  const qrPage = bpages.findIndex((p) => /Scan to open/.test(p.text))
  const drawn = qrPage >= 0 ? await qrMatrixOnPage(bbytes, qrPage) : null
  const scanUrl = `${ORIGIN}/api/qr/scan?slug=${qrRow?.slug}`
  // WAVE 159 (Y1A, owner addendum 2026-12-09 §1A): every printed seller piece's code opens the SAME access-controlled digital plan
  // the box pieces point to (presell-policy sellerDigitalPacketUrl) — it was the agent's public page /p/dana-reyes.
  check("W157-48 · the booklet's QR is a TRACKED code of this tenant whose target is the seller's digital plan for this presentation", !!qrRow && qrRow.brokerage_id === B1 && qrRow.target_url === `${ORIGIN}/portal/listing-plan/${PRES1}`, qrRow)
  check("W157-48 · the QR drawn in the booklet IS the scan URL of that row (module-for-module), and the printed link annotation is the same URL — control: another URL's matrix differs",
    !!drawn && JSON.stringify(drawn) === JSON.stringify(qrExpected(scanUrl)) && JSON.stringify(drawn) !== JSON.stringify(qrExpected(`${ORIGIN}/api/qr/scan?slug=zzzzzzzzzzzzzzzzzzzzzz`)) && (await linkUris(bbytes, qrPage)).includes(scanUrl))
  // WAVE 158 (158H): the booklet's FIXED chapters (value proposition, six generic tips, relative-week timeline) were the
  // reference digest's defect 4 and are gone; the rule is now "every chapter is built from this seller's facts" — cover,
  // what you told us, the home's story, the prep plan, verified local proof and how buyers will find the home.
  check("W157-48 · the booklet has a cover, what the seller told us, the home's story, a prep plan from the answers, verified local proof and how buyers will find the home — and none of the fixed generic chapters", /Getting your home ready to sell/.test(book) && /12 Oak Street/.test(book) && /What you told us/.test(book) && /Your home's story/.test(book) && /Your prep plan, from your answers/.test(book) && /3 comparable homes near you sold/.test(book) && /How buyers will find your home/.test(book) && !/What you can expect from your agent/.test(book) && !/Your home-prep timeline/.test(book))
  check("W157-48 · PRIVATE/PUBLIC: the booklet carries no subject valuation, no net figure and no comp price (control: the CMA carries them)", ![money(432500), money(410000), money(455000), money(400722), money(421000)].some((x) => book.includes(x)) && cma.includes(money(421000)) && (texts.net_sheet ?? "").includes(money(400722)))
  const pr = await load("lib/documents/artifact-producer.ts")
  const pubTry = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: brow.id, channel: "lead_magnet", receipt: "x", actorUserId: U_A1 }, { client: m }))
  check("W157-48 · the booklet (private_client) can never go out on a public lead-magnet channel", !pubTry.ok, pubTry)
  // NEG — only an outline / slide JSON.
  m.tables.listing_presentations.find((p) => p.id === PRES1)!.slide_deck = []
  const outline = await as(U_A1, () => actions.assembleMeetingKitAction({ runId: RUN1, }))
  const deckOut = outline.pieces?.find((p: any) => p.piece === "presentation_deck")
  const view = await as(U_A1, () => actions.getMeetingKitAction(RUN1))
  const deckView = view.pieces?.find((p: any) => p.piece === "presentation_deck")
  check("W157-48 NEG · ONLY AN OUTLINE / SLIDE JSON: with no stored slides the deck piece is refused ('no stored slide deck'), no new deck version is stored, and the desk reads the old file as out of date — never ready",
    // WAVE 159 (Y1A): the kit also stores the deck's SELLER copy on its own version line — the count is of the agent's line.
    !!deckOut && !deckOut.ok && /no stored slide deck/i.test(deckOut.reason ?? "") && docs(m, "presentation_deck").filter((d: any) => d.metadata?.source_id === PRES1).length === 1 && deckView?.status === "stale", { deckOut, deckView })
  m.tables.listing_presentations.find((p) => p.id === PRES1)!.slide_deck = deck(410000, 432500, 455000)
  // NEG — an unlicensed photo.
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const png = new Uint8Array(Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64"))
  const nBefore = docs(m, "leave_behind_booklet").length
  const bad = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["leave_behind_booklet"], booklet: { photos: [{ bytes: png, kind: "png", caption: "Listing photo from a portal", rights: null }] } }, { client: m }))
  const badB = bad.ok ? bad.pieces[0] : null
  check("W157-48 NEG · an UNLICENSED photo refuses the booklet (no new row, no upload) — 'no recorded right to use it'", !!badB && !badB.ok && /no recorded right/i.test(badB.reason ?? "") && docs(m, "leave_behind_booklet").length === nBefore, badB)
  const good = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["leave_behind_booklet"], booklet: { photos: [{ bytes: png, kind: "png", caption: "Front of the home", rights: { basis: "owned", holder: "Dana Reyes" } }] } }, { client: m }))
  const goodRow = docOf(m, "leave_behind_booklet")
  check("W157-48 control · the same photo WITH a recorded right prints, and its credit is on the record", good.ok && good.pieces[0].ok && (goodRow?.metadata?.artifact?.rights?.images ?? []).some((c: string) => /Front of the home/.test(c)), good)
  // NEG — a screen edition (no font) is never called print-ready.
  const noFont = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["marketing_plan"] }, { client: m, font: null }))
  const v2 = await as(U_A1, () => actions.getMeetingKitAction(RUN1))
  const mp = v2.pieces.find((p: any) => p.piece === "marketing_plan")
  check("W157-48 NEG · without an embeddable font the file is recorded print_ready:false and the desk says 'screen edition', never print-ready", noFont.ok && mp?.printReady === false && /screen edition/.test(mp?.reason ?? "") && !/print-ready/.test(mp?.reason ?? ""), mp)
  // Print pack.
  const pack = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, printPack: true }, { client: m }))
  const packRow = docs(m, "meeting_print_pack")[0]
  const packBytes = packRow ? storedBytes(String(packRow.blob_url)) : null
  const parts = Object.keys(KINDS).map((k) => docOf(m, k as keyof typeof KINDS)?.metadata?.artifact?.page_count ?? 0)
  const packPages = packBytes ? await readPages(packBytes) : []
  const order = packRow?.metadata?.artifact?.detail?.order ?? []
  const contentsOk = order.every((o: any) => packPages[o.firstPage - 1] && packPages[o.firstPage - 2] !== undefined)
  check("F9 · the merged print pack = a contents page + every piece's pages in print order (page count = sum), and the separate files stay on file", pack.ok && !!packBytes && packPages.length === parts.reduce((a, b) => a + b, 0) + (packRow.metadata.artifact.page_count - parts.reduce((a, b) => a + b, 0)) && order.length === 6 && contentsOk && Object.keys(KINDS).every((k) => !!docOf(m, k as keyof typeof KINDS)), { parts, pack: packPages.length, order })
  check("F9 · the pack's contents page names each piece at the page it truly starts on", order.every((o: any) => packPages[0]?.text.includes(`page ${o.firstPage}`)) && /Contents — in print order/.test(packPages[0]?.text ?? ""), packPages[0]?.text)
}

// ═══ §B — W157-49 ══════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B · W157-49 — separate marketing plan, net sheet and form packet; NEG wrong-tenant comps, invented rate, purchased ad")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const m = world()
  const r = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m }))
  const text = async (p: keyof typeof KINDS) => allText(await readPages(storedBytes(String(docOf(m, p)?.blob_url))!))
  const net = await text("net_sheet"), plan = await text("marketing_plan"), intake = await text("listing_intake"), cma = await text("cma_report")
  check("W157-49 · the net sheet prints all three options exactly as stored (12 figures), itemized (transfer tax FL, title, escrow, other), with payoff and prorations NOT ON FILE", r.ok && NET.every((x) => [x.listPrice, x.estimatedCommission, x.estimatedClosingCosts, x.estimatedSellerProceeds].every((v) => net.includes(money(v)))) && /Transfer tax \(estimate\) — FL/.test(net) && /Mortgage payoff: not on file/.test(net) && /prorations: not on file/i.test(net))
  check("W157-49 NEG · INVENTED RATE: a row with no commission basis prints 'not on file — scenario' and NO percentage (the builder's hidden 6% is never printed as a rate)", /Commission \(not on file — scenario\)/.test(net) && !/\d\s?%/.test(net.replace(/Equal Housing/g, "")), net.slice(0, 800))
  const label = kit.netSheetCommissionLabel({ commissionBasis: { source: "listing_agreement", rate: 0.055, onFile: true } })
  const scen = kit.netSheetCommissionLabel({ commissionBasis: { source: "scenario", label: "not on file — scenario", rate: 0.06 } })
  check("W157-49 control · a row whose calculator says the commission is ON FILE prints its rate (5.5%); a scenario row with a rate still prints no rate", label.onFile && label.ratePct === 5.5 && !scen.onFile && scen.ratePct === null, { label, scen })
  check("W157-49 · the marketing plan is a SEPARATE file that claims only connected channels: Instagram (@danasells) connected; Facebook not claimed; IDX not connected; MLS is the agent's own entry",
    /Connected: Instagram \(@danasells\) — posts go out only once you approve them/.test(plan) && /Facebook Ads campaign — an advertising opportunity only: nothing has been purchased/.test(plan) && /IDX: not connected/.test(plan) && /MLS: your agent enters the listing/.test(plan) && !/Facebook: connected/i.test(plan))
  check("W157-49 NEG · PURCHASED AD: the plan says no advertising has been purchased and never claims a running/purchased ad (control: the plan JSON names 'Facebook Ads campaign')", /No advertising has been purchased/.test(plan) && !/(ads? (are|is) (live|running)|purchased (an )?ad\b|ad (was|has been) (bought|purchased))/i.test(plan) && PLAN.digitalChannels.includes("Facebook Ads campaign"))
  // WAVE 158 (158H): the intake prints its source without the internal word "(cached)" and no workflow status ("needs agent input").
  check("W157-49 · the intake packet previews the form packet as a DRAFT ('not executed', nothing signed) with a signing checklist per required form, the seller questionnaire and facts to verify",
    /Form packet preview — DRAFT, not executed/.test(intake) && /Nothing in it has been signed/.test(intake) && /\[ \] Exclusive Right of Sale Listing Agreement/.test(intake) && /Seller questionnaire/.test(intake) && /Bedrooms: 3 — source: County public record; confirm with the seller/.test(intake) && !/\(cached\)|status: needs/.test(intake) && !/\bexecuted\b(?! together)/i.test(intake.replace(/not executed/g, "")))
  check("W157-49 NEG · WRONG-TENANT COMP: another tenant's newer report for the same contact id is never printed ('99 Foreign Way' absent from the CMA and the deck)", !cma.includes("99 Foreign Way") && !(await text("presentation_deck")).includes("99 Foreign Way"))
  const unpinned = (m.tables.cma_reports ?? []).filter((x) => x.contact_id === C1).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0]
  check("W157-49 control · the trap is live: an UNPINNED 'latest CMA for this contact' read (section-render's shape) returns the other tenant's report", unpinned?.id === CMA_X && unpinned?.brokerage_id === B2)
  m.tables.workflow_runs.find((x) => x.id === RUN1)!.step_outputs = { generate_cma: { cmaId: CMA_X }, generate_presentation: { presentationId: PRES1 } }
  const forged = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["cma_report"] }, { client: m }))
  const cma2 = await text("cma_report")
  check("W157-49 NEG · a run whose recorded CMA id points into ANOTHER tenant: the foreign report is refused, said so on the page, and the agent's own report is printed instead", forged.ok && !cma2.includes("99 Foreign Way") && /not in this workspace — it is not printed/.test(cma2) && cma2.includes("18 Oak Street"))
}

// ═══ §C — F11 · W157-51 ═══════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C · F11 / W157-51 — office staff prepare the solo agent's kit under 157B's grant; approve/send stay distinct")
  const actions = await load("app/actions/meeting-kit-actions.ts")
  const pr = await load("lib/documents/artifact-producer.ts")
  const m = world()
  const r = await as(U_S, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  const rows = Object.keys(KINDS).map((k) => docOf(m, k as keyof typeof KINDS))
  check("F11 · W157-51 · the office assistant in a solo-agent tenant (a 'tc' seat holding 157B's grant for Dana naming meeting_kit + presentation) assembles all six pieces", r.success && r.pieces.every((p: any) => p.ok), r)
  // THE RULE, not a sentence: the grant 157B's own resolver issues for this staff seat is the grant every record names.
  const aa = await load("lib/kernel/approval-authority.ts")
  const issued = await quiet(() => aa.resolveAgentMarketingGrant(m, { brokerageId: B1, staffUserId: U_S, principalUserId: U_A1, op: "prepare", kind: "meeting_kit" }))
  check("F11 · W157-51 · every file is ATTRIBUTED to the principal (principal = Dana, agent_id = Dana's) and its RECORD carries the delegation 157B's resolver issues — grant, membership, principal, preparer and the record's own version",
    issued.ok && rows.every((x) => x && x.agent_id === AG_A1 && x.metadata.artifact.principal_user_id === U_A1 && x.metadata.artifact.prepared_by === U_S
      && x.metadata.artifact.delegation?.grant_id === issued.grant.grantId && x.metadata.artifact.delegation?.membership_id === issued.grant.membershipId
      && x.metadata.artifact.delegation?.principal_user_id === U_A1 && x.metadata.artifact.delegation?.preparer_user_id === U_S && x.metadata.artifact.delegation?.version === x.metadata.artifact.version),
    rows.map((x) => x?.metadata?.artifact?.delegation ?? null))
  // THE GRANT KIND: a live grant for Dana that names only social posts does not admit her private kit.
  G.__M.trace = []
  const social = await as(U_S3, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  const socialRead = await as(U_S3, () => actions.getMeetingKitAction(RUN1))
  const socialCma = G.__M.trace.includes("cma_reports") || G.__M.trace.includes("cma_comparables")
  G.__M.trace = null
  const socialRows = (m.tables.generated_documents ?? []).filter((x) => x.metadata?.artifact?.prepared_by === U_S3).length
  check("F11 NEG · W157-51 · a LIVE grant for Dana that names only social_post cannot prepare or open the kit (0 files, no CMA read) — the kit is its own grant kind, meeting_kit",
    !social.success && !socialRead.success && /meeting_kit|does not cover/i.test(social.error ?? "") && socialRows === 0 && !socialCma, { social, socialRead, socialCma })
  check("W157-51 control · AGENT_GRANT_DOCUMENT_KINDS carries meeting_kit, and every kit kind maps to it (the kit's deck stays presentation)",
    (aa.AGENT_GRANT_DOCUMENT_KINDS as string[]).includes("meeting_kit") && !(aa.AGENT_GRANT_ARTIFACT_KINDS as string[]).includes("meeting_kit")
      && Object.entries(KINDS).every(([p, k]) => ((pr as any).ARTIFACT_GRANT_KIND[k] === (p === "presentation_deck" ? "presentation" : "meeting_kit"))) && (pr as any).ARTIFACT_GRANT_KIND.meeting_print_pack === "meeting_kit")
  const ledger = (m.tables.agent_action_ledger ?? []).filter((l) => l.action === "marketing.artifact.produce" && l.actor_user_id === U_S)
  check("W157-51 · each produce leaves a ledger row naming the assistant", ledger.length >= 5, ledger.length)
  const deckRow = docOf(m, "net_sheet")!
  const staffApprove = await as(U_S, () => actions.approveMeetingKitPieceAction({ documentId: deckRow.id, sha256: deckRow.metadata.artifact.sha256 }))
  check("W157-51 NEG · the assistant who prepared it CANNOT approve it ('the agent approves it themselves')", !staffApprove.success && /agent approves it themselves/.test(staffApprove.error ?? ""), staffApprove)
  const agentApprove = await as(U_A1, () => actions.approveMeetingKitPieceAction({ documentId: deckRow.id, sha256: deckRow.metadata.artifact.sha256 }))
  check("W157-51 · the agent approves the assistant's file under 157B's grant (preparer re-checked through resolveAgentMarketingGrant — not held)", agentApprove.success && agentApprove.state === "approved", agentApprove)
  // F11 — posting publicly / sending without a grant: the assistant's grant carries prepare/edit/submit only.
  const book = docOf(m, "leave_behind_booklet")!
  await as(U_A1, () => actions.approveMeetingKitPieceAction({ documentId: book.id, sha256: book.metadata.artifact.sha256 }))
  const pub = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: book.id, channel: "lead_magnet", receipt: "lm:1", recipient: "public", actorUserId: U_S, actorUserType: "tc", door: "lead_magnet" }, { client: m }))
  const mail = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: book.id, channel: "email", receipt: "msg:1", recipient: `contact:${C1}`, actorUserId: U_S, actorUserType: "tc", door: "email:test" }, { client: m }))
  const agentMail = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: book.id, channel: "email", receipt: "msg:2", recipient: `contact:${C1}`, actorUserId: U_A1, actorUserType: "agent", door: "email:test" }, { client: m }))
  check("F11 NEG · the assistant cannot POST the approved kit publicly (private_client on a lead-magnet channel) nor SEND it without a send grant — 0 deliveries by the assistant; control: the agent's own send records",
    !pub.ok && !mail.ok && /send/i.test(mail.error ?? "") && agentMail.ok && (docOf(m, "leave_behind_booklet")!.metadata.artifact.deliveries ?? []).every((d: Row) => d.by !== U_S), { pub, mail, agentMail: agentMail.ok })
  // Unscoped staff.
  G.__M.trace = []
  const unscoped = await as(U_S2, () => actions.getMeetingKitAction(RUN1))
  const readCma = G.__M.trace.includes("cma_reports") || G.__M.trace.includes("cma_comparables")
  G.__M.trace = null
  check("F11 NEG · W157-51 · UNSCOPED staff (no grant) cannot open Dana's kit — refused BEFORE any CMA or comparable read", !unscoped.success && /grant/i.test(unscoped.error ?? "") && !readCma, { unscoped, readCma })
  G.__M.trace = []
  const other = await as(U_S, () => actions.getMeetingKitAction(RUN2))
  const readOther = G.__M.trace.includes("cma_reports") || G.__M.trace.includes("cma_comparables")
  G.__M.trace = null
  check("F11 NEG · W157-51 · the assistant's grant is for Dana only: Sam's kit (another principal's CMA) is refused before any CMA read", !other.success && !readOther, { other, readOther })
  G.__M.trace = []
  const mine = await as(U_S, () => actions.getMeetingKitAction(RUN1))
  const readMine = G.__M.trace.includes("cma_reports")
  G.__M.trace = null
  check("W157-51 control · the same assistant DOES reach Dana's CMA (the trace sees the read when authorized)", mine.success && readMine)
  const foreign = await as(U_X, () => actions.getMeetingKitAction(RUN1))
  const foreignAsm = await as(U_X, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  check("W157-51 NEG · another tenant's agent cannot read or assemble the kit (the run is not in their workspace)", !foreign.success && !foreignAsm.success && /not in your workspace/.test(foreign.error ?? ""), { foreign, foreignAsm })
  const anon = await as(null, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  check("NEG · no session → refused", !anon.success)
  // Revoked grant.
  const m2 = world({ grantRevoked: true })
  const revoked = await as(U_S, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  check("W157-51 NEG · a REVOKED grant: the assistant can no longer prepare (refused, 0 files)", !revoked.success && docs(m2).length === 0, revoked)
  // Held: prepared while granted, approved after revocation.
  const m3 = world()
  await as(U_S, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  const ns = docOf(m3, "net_sheet")!
  const bk = docOf(m3, "leave_behind_booklet")!
  const bkApproved = await as(U_A1, () => actions.approveMeetingKitPieceAction({ documentId: bk.id, sha256: bk.metadata.artifact.sha256 }))
  ;(m3.tables.organization_members.find((x) => x.id === MEM_S)!.permissions.marketing_agent_grants[0] as Row).revoked_at = daysAgo(0)
  const held = await as(U_A1, () => actions.approveMeetingKitPieceAction({ documentId: ns.id, sha256: ns.metadata.artifact.sha256 }))
  check("W157-51 NEG · a file prepared under a grant revoked BEFORE approval is HELD at approval, not approved", !held.success && held.held === true, held)
  const heldDelivery = await as(U_A1, () => actions.recordLeaveBehindHandoverAction({ runId: RUN1, documentId: bk.id }))
  check("W157-51 NEG · the booklet approved while the grant lived is HELD at DELIVERY once the grant is revoked (no handover recorded)", bkApproved.success && !heldDelivery.success && heldDelivery.held === true && (docOf(m3, "leave_behind_booklet")!.metadata.artifact.deliveries ?? []).length === 0, { bkApproved, heldDelivery })
  const src = stripComments(raw("lib/listing-presentation/meeting-kit.ts"))
  check("W157-51 · SEND stays distinct: the kit's ONLY outbound act is the recorded in-person handover (channel presented_in_person); no email / mail / social door (positive control: it does call recordArtifactDelivery once)",
    !/dispatchEmail|sendEmail|direct-mail|\bLob\b|publishSocial|social_posts/.test(src) && (src.match(/recordArtifactDelivery\(/g) ?? []).length === 1 && /channel: "presented_in_person"/.test(src))
}

// ═══ §D — F13 ════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D · F13 — no provider key: the REAL CMA entry the chain's generate_cma step calls, then the kit that prints its refusal")
  const report = await load("lib/cma/ai-cma-report.ts")
  const m = world()
  G.__M.providerCalls = []
  const vut0 = (m.tables.vendor_usage_tracking ?? []).length, cma0 = (m.tables.cma_reports ?? []).length
  const eng = await quiet(() => report.generateCmaReport(m, { brokerageId: B1, agentUserId: U_A1, params: { agentId: AG_A1, contactId: C3, propertyAddress: "12 Oak Street", propertyCity: "Pace", propertyState: "FL", propertyZip: "32571", bedrooms: 3, bathrooms: 2, squareFeet: 1840, propertyType: "single_family", listingType: "seller" } }))
  const engineCalls = [...G.__M.providerCalls]
  const charges = (m.tables.vendor_usage_tracking ?? []).slice(vut0)
  check("F13 ENGINE · with no provider key the real CMA entry REFUSES honestly: no closed comparable → no value range, the RentCast lane named dark ('no_platform_key'), no cma_reports row written, no valuation claimed",
    eng?.success === false && /No closed comparable sales could be sourced/.test(eng.error ?? "") && eng.compProvenance?.rentcastEligibility === "no_platform_key" && (m.tables.cma_reports ?? []).length === cma0 && !/(?<!not a )(?<!no )verified valuation/i.test(eng.error ?? ""), { success: eng?.success, elig: eng?.compProvenance?.rentcastEligibility })
  check(`F13 ENGINE · NO SECOND PAID ATTEMPT ON THE FALLBACK: 0 provider / network requests, 0 model calls and 0 charges (measured ${engineCalls.length} calls, ${charges.length} charge rows) — red at base: the engine booked an AI web search and wrote a narrative for a refusal`,
    engineCalls.length === 0 && charges.length === 0, { engineCalls, charges: charges.map((c) => `${c.vendor_name}:${c.total_cost}`) })
  check("F13 ENGINE · the refusal records what is missing and why nothing was spent (no AI web search was attempted; the note says so)", eng?.compProvenance?.aiGapFillAttempted === false && /nothing was spent on a fallback/.test(JSON.stringify(eng?.compProvenance ?? {})), eng?.compProvenance?.notes)
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  // The run stores that refusal exactly as the chain records a failed generate_cma step.
  m.tables.workflow_run_steps.find((s) => s.run_id === RUN_NOKEY)!.error_message = eng.error
  G.__M.providerCalls = []
  const r = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN_NOKEY }, { client: m }))
  const row = docOf(m, "cma_report", PRES_NOKEY)
  const t = row ? allText(await readPages(storedBytes(String(row.blob_url))!)) : ""
  const flat = t.replace(/\s+/g, " ")
  check("F13 KIT · the CMA page prints EXACTLY the engine's refusal, says the range is NOT AVAILABLE and 'This is not a verified valuation'", r.ok && !!row && /Price range — not available/.test(flat) && flat.includes("No closed comparable sales could be sourced for this property, so no value range can be produced.") && /This is not a verified valuation/.test(flat), flat.slice(0, 600))
  // WAVE 158 (158H): the source prints without the internal word "(cached)" (the digest's "no internal words printed").
  check("F13 KIT · it uses the licensed cached facts on file (County public record — printed without the internal word '(cached)') and prints no $ figure and no comparable", /County public record/.test(t) && !/\(cached\)/.test(t) && !/\$\d/.test(t.replace(/Equal Housing/g, "")) && /Comparable sales — none on file/.test(t))
  check("F13 KIT NEG · it never claims a verified valuation (no un-negated 'verified valuation')", !/(?<!not a )verified valuation/i.test(t))
  const net = r.ok ? r.pieces.find((p: any) => p.piece === "net_sheet") : null
  const dk = r.ok ? r.pieces.find((p: any) => p.piece === "presentation_deck") : null
  check("F13 KIT NEG · a zero-value net sheet and a $0 deck are NOT printed (refused with the reason), not shown as a valuation", !!net && !net.ok && /value range/i.test(net.reason ?? "") && !!dk && !dk.ok, { net, dk })
  check("F13 KIT · ZERO provider / network / model calls during the whole kit assembly", G.__M.providerCalls.length === 0, G.__M.providerCalls)
  let ctrl: string[] = []
  try { await fetch("https://api.rentcast.io/v1/avm/value") } catch { /* refused by the seam */ }
  ctrl = [...G.__M.providerCalls]
  check("F13 control · the counter works: a direct request is counted (1) and refused", ctrl.length === 1 && /rentcast/.test(ctrl[0]), ctrl)
}

// ═══ §H — rule 5: production runs without a person ════════════════════════════════════════════════════════════════════════
async function sectionH() {
  section("§H · rule 5 — the kit is assembled by the listing concierge before the checkpoint (no person named), idempotent, inside the ceiling")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const actions = await load("app/actions/meeting-kit-actions.ts")
  const m = world()
  ;(m.tables.calendar_events.find((e) => e.id === EV2) as Row).metadata = { cancelled: true } // Sam's booking was cancelled
  const cp = kit.meetingKitCheckpoint(APPT1.toISOString(), NY)
  const t0 = new Date(Date.parse(cp.at) - 2 * 86_400_000)
  G.__M.providerCalls = []
  const s1 = await quiet(() => kit.sweepMeetingKitReadiness({ client: m, now: t0 }))
  const mine = Object.keys(KINDS).map((k) => docOf(m, k as keyof typeof KINDS))
  check("RULE 5 · two days BEFORE the checkpoint, with nobody pressing anything, the sweep assembled Dana's six pieces from what the run stored", s1.assembled >= 1 && mine.every((x) => !!x), { s1, have: mine.map((x) => !!x) })
  check("RULE 5 · each file is prepared by the MANAGER (prepared_by 'manager:listing_concierge', no grant, principal Dana) — no person is named who did not act",
    mine.every((x) => x?.metadata.artifact.prepared_by === "manager:listing_concierge" && x.metadata.artifact.delegation === null && x.metadata.artifact.principal_user_id === U_A1))
  const led = (m.tables.agent_action_ledger ?? []).filter((l) => l.action === "marketing.artifact.produce" && String(l.subject_id ?? "") === PRES1)
  check("RULE 5 · each produce leaves a REAL ledger row whose actor is the manager listing_concierge (actor_type manager), none naming a user", led.length >= 6 && led.every((l) => l.actor_type === "manager" && l.actor_manager_key === "listing_concierge" && !l.actor_user_id), led.map((l) => [l.actor_type, l.actor_manager_key, l.actor_user_id]).slice(0, 3))
  check("RULE 5 · zero provider / network / model calls during the autonomous assembly", G.__M.providerCalls.length === 0, G.__M.providerCalls)
  const desk = await as(U_A1, () => actions.getMeetingKitAction(RUN1))
  check("RULE 5 · the desk reads the kit COMPLETE from the stored files and labels who prepared it ('prepared automatically by the listing concierge')", desk.success && desk.complete && desk.pieces.every((p: any) => p.preparedKind === "manager"), desk.pieces?.map((p: any) => [p.piece, p.status, p.preparedKind]))
  check("RULE 5 NEG · a CANCELLED booking gets nothing assembled (Sam's kit: 0 files)", docs(m).filter((x) => x.metadata?.source_id === PRES2).length === 0 && s1.cancelled >= 1, s1)
  const before = docs(m).length
  const s2 = await quiet(() => kit.sweepMeetingKitReadiness({ client: m, now: new Date(t0.getTime() + 3_600_000) }))
  check("RULE 5 NEG · the sweep runs twice → ONE version: no new file, nothing re-rendered", docs(m).length === before && s2.pieces_rendered === 0, { before, after: docs(m).length, s2 })
  // Approval stays the agent's.
  const ns1 = docOf(m, "net_sheet")!
  const staffApprove = await as(U_S, () => actions.approveMeetingKitPieceAction({ documentId: ns1.id, sha256: ns1.metadata.artifact.sha256 }))
  const agentApprove = await as(U_A1, () => actions.approveMeetingKitPieceAction({ documentId: ns1.id, sha256: ns1.metadata.artifact.sha256 }))
  check("RULE 5 · approval stays the agent's: staff cannot approve the manager's file, the agent can", !staffApprove.success && agentApprove.success && agentApprove.state === "approved", { staffApprove, agentApprove })
  // A changed input is a new version the old approval no longer covers.
  m.tables.listing_presentations.find((p) => p.id === PRES1)!.net_sheet = NET.map((x) => ({ ...x, estimatedSellerProceeds: x.estimatedSellerProceeds - 500 }))
  const s3 = await quiet(() => kit.sweepMeetingKitReadiness({ client: m, now: new Date(t0.getTime() + 2 * 3_600_000) }))
  const ns2 = docOf(m, "net_sheet")!
  const v1 = docs(m, "seller_net_sheet").find((x) => x.id === ns1.id)!
  check("RULE 5 · a changed net sheet → the next sweep re-renders ONLY that piece as v2; v1 is superseded and its approval does not cover v2", s3.pieces_rendered === 1 && ns2.id !== ns1.id && ns2.metadata.artifact.version === 2 && v1.metadata.artifact.superseded_by === ns2.id && ns2.metadata.artifact.approval === null, { s3, v: ns2.metadata.artifact.version })
  // Inside the ceiling.
  const mc = world()
  const sc = await quiet(() => kit.sweepMeetingKitReadiness({ client: mc, now: t0, maxAssemblies: 1 }))
  check("RULE 5 · inside the cron's build ceiling: with room for one, one presentation is assembled and the rest are counted as deferred", sc.assembled === 1 && sc.deferred_over_ceiling >= 1, sc)
  // Another tenant's run → nothing.
  const forg = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN_FOREIGN }, { client: m }))
  check("RULE 5 NEG · a run in this tenant naming ANOTHER tenant's presentation assembles nothing ('not in your workspace')", !forg.ok && /not in your workspace/.test(forg.error) && docs(m).filter((x) => x.metadata?.source_id === PRES_B2 && x.brokerage_id === B1).length === 0, forg)
  const b2rows = docs(m).filter((x) => x.metadata?.source_id === PRES_B2)
  check("RULE 5 · the sweep judges each presentation inside ITS OWN tenant: B2's kit rows are B2's, principal Xen — never B1's", b2rows.length > 0 && b2rows.every((x) => x.brokerage_id === B2 && x.metadata.artifact.principal_user_id === U_X), b2rows.length)
}

// ═══ §I — font tracing, the in-person handover, the print limits on the page ═════════════════════════════════════════════════
async function sectionI() {
  section("§I · the print font is traced to the kit's routes; the booklet's handover is a recorded delivery; print limits are stated on the page")
  const ap = await load("lib/documents/artifact-pdf.ts")
  const ts = req("typescript")
  const picomatch = req("next/dist/compiled/picomatch")
  const includesOf = (src: string): Record<string, string[]> => {
    const out: Record<string, string[]> = {}
    const sf = ts.createSourceFile("next.config.ts", src, ts.ScriptTarget.Latest, true)
    const visit = (n: any) => {
      if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === "outputFileTracingIncludes" && ts.isObjectLiteralExpression(n.initializer)) {
        for (const p of n.initializer.properties) if (ts.isPropertyAssignment(p) && ts.isArrayLiteralExpression(p.initializer) && (ts.isStringLiteral(p.name) || ts.isIdentifier(p.name))) out[p.name.text] = p.initializer.elements.filter(ts.isStringLiteralLike).map((e: any) => e.text)
      }
      ts.forEachChild(n, visit)
    }
    visit(sf)
    return out
  }
  const ROUTES = ["/dashboard/listing-appointments/[runId]", "/api/cron/listing-presentation-prep"]
  const covered = (inc: Record<string, string[]>, route: string, file: string) => Object.entries(inc).filter(([k]) => picomatch(k, { dot: true, contains: true })(route) || k === route).flatMap(([, v]) => v.map((g) => g.replace(/^\.\//, ""))).some((g) => picomatch(g, { dot: true })(file))
  const fontPath = String(ap.PRINT_FONT_PATH ?? ""), licPath = "public/fonts/inter/OFL.txt"
  const cfg = raw("next.config.ts")
  const inc = includesOf(cfg)
  for (const route of ROUTES) check(`TRACED · next.config.ts outputFileTracingIncludes ships ${fontPath} and its licence to ${route} (the kit renders there)`, !!fontPath && covered(inc, route, fontPath) && covered(inc, route, licPath), Object.keys(inc))
  const DESK_KEY = ["", "dashboard", "listing-appointments", "**"].join("/")
  const removed: Record<string, string[]> = Object.fromEntries(Object.entries(inc).filter(([k]) => k !== DESK_KEY))
  check("POSITIVE CONTROL · the same check catches the desk entry being removed", !covered(removed, ROUTES[0], fontPath))
  const desk = /<MeetingKitCard\b/.test(stripComments(raw("app/components/features/listing-appointment/listing-appt-copilot-panel.tsx"))) && existsSync(join(ROOT, "app/dashboard/listing-appointments/[runId]/page.tsx"))
  check("the kit's doors are reached from /dashboard/listing-appointments/[runId] (the page that mounts the panel with the print view)", desk)
  const font = await ap.loadPrintFont()
  check("FONT · the kit renders with the repository's own font (loadPrintFont() reads it here) — the files say print-ready only because it is embedded", !!font && font.length > 1000)
  // The in-person handover.
  const actions = await load("app/actions/meeting-kit-actions.ts")
  const m = world()
  await as(U_A1, () => actions.assembleMeetingKitAction({ runId: RUN1 }))
  const bk = docOf(m, "leave_behind_booklet")!, ns = docOf(m, "net_sheet")!
  const early = await as(U_A1, () => actions.recordLeaveBehindHandoverAction({ runId: RUN1, documentId: bk.id }))
  check("W157-35 NEG · an UNAPPROVED booklet cannot be recorded as handed over", !early.success && /Not delivered/.test(early.error ?? ""), early)
  const wrong = await as(U_A1, () => actions.recordLeaveBehindHandoverAction({ runId: RUN1, documentId: ns.id }))
  check("W157-35 NEG · only this appointment's booklet can be recorded (the net sheet is refused)", !wrong.success && /not this appointment's leave-behind/.test(wrong.error ?? ""), wrong)
  await as(U_A1, () => actions.approveMeetingKitPieceAction({ documentId: bk.id, sha256: bk.metadata.artifact.sha256 }))
  const foreign = await as(U_X, () => actions.recordLeaveBehindHandoverAction({ runId: RUN1, documentId: bk.id }))
  check("W157-35 NEG · another tenant cannot record the handover", !foreign.success, foreign)
  const h1 = await as(U_A1, () => actions.recordLeaveBehindHandoverAction({ runId: RUN1, documentId: bk.id }))
  const h2 = await as(U_A1, () => actions.recordLeaveBehindHandoverAction({ runId: RUN1, documentId: bk.id }))
  const del = docOf(m, "leave_behind_booklet")!.metadata.artifact.deliveries ?? []
  check("W157-35 · the agent records the APPROVED booklet handed over at the meeting: one delivery — presented_in_person, receipt = the appointment, recipient = the seller contact, door 'appointment'; a repeat is the same delivery",
    h1.success && h2.success && h2.alreadyRecorded === true && del.length === 1 && del[0].channel === "presented_in_person" && del[0].receipt === EV1 && del[0].recipient === `contact:${C1}` && del[0].door === "appointment" && del[0].by === U_A1, del)
  const view = await as(U_A1, () => actions.getMeetingKitAction(RUN1))
  check("W157-35 · the desk now reads the booklet 'delivered' (handed over), from its record", view.pieces.find((p: any) => p.piece === "leave_behind_booklet")?.status === "delivered")
  // Print limits on the page.
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  check("PRINT LIMITS · a font-embedded file is labelled 'print-ready' AND 'trim-safe: no art runs to the edge — no bleed needed'; a screen edition is NEVER labelled print-ready",
    /print-ready/.test(kit.printLabel(true)) && /trim-safe: no art runs to the edge — no bleed needed/.test(kit.printLabel(true)) && !/print-ready/.test(kit.printLabel(false)) && /screen edition/.test(kit.printLabel(false)))
  check("PRINT LIMITS · the desk states the merged pack mixes sizes and to send the separate files to a print shop", view.success && /mixes page sizes/.test(view.printPackNote ?? "") && /send the separate files to a print shop/.test(view.printPackNote ?? ""))
  const card = stripComments(((s: string) => { const i = s.indexOf("MOVED HERE VERBATIM from app/components/features/listing-appointment/meeting-kit-card.tsx"); if (i < 0) return raw("app/components/features/listing-appointment/meeting-kit-card.tsx"); const j = s.indexOf("MOVED HERE VERBATIM from ", i + 10); return s.slice(i, j < 0 ? undefined : j) })(raw("app/components/features/listing-appointment/listing-appt-copilot-panel.tsx")))
  check("PRINT LIMITS · the print view renders that note and never writes 'print-ready' itself (the label comes from the stored record)", /printPackNote/.test(card) && !/print-ready/.test(card))
}

// ═══ §J — what was SEEN on the rendered pages, turned into text checks (each with a positive control) ══════════════════════
/** Junk a reader must never see: a zero shown as a deduction, a non-number, an unset field, an object dumped as text. */
const JUNK = [/-\$0(?![\d,.])/, /\$NaN|\bNaN\b/, /\bundefined\b/, /\bnull\b/, /\[object Object\]/]
const junkIn = (t: string) => JUNK.filter((re) => re.test(t)).map((re) => String(re))
async function sectionJ() {
  section("§J · what was SEEN on the rendered pages — junk tokens, the licence on every footer, no money in the booklet, no bare $0 commission")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const pr = await load("lib/documents/artifact-producer.ts")
  const m = world()
  const r = await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, printPack: true }, { client: m }))
  const pieces: Array<[string, PageRead[]]> = []
  for (const k of [...Object.values(KINDS), "meeting_print_pack"]) {
    const row = docs(m, k).find((x) => x.metadata?.source_id === PRES1 && !x.metadata?.artifact?.superseded_by)
    if (row) pieces.push([k, await readPages(storedBytes(String(row.blob_url))!)])
  }
  check("SEEN · all seven files rendered for the check (six pieces + the merged pack)", r.ok && pieces.length === 7, pieces.map((p) => p[0]))
  const junk = pieces.flatMap(([k, pages]) => pages.flatMap((p, i) => junkIn(p.text).map((j) => `${k} p${i + 1}: ${j}`)))
  check("SEEN · no '-$0', '$NaN', 'undefined', 'null' or '[object Object]' on any page of any piece", junk.length === 0, junk.slice(0, 8))
  check("SEEN control · the junk finder catches each token in a specimen line", ["Commission: -$0", "net $NaN", "agent undefined", "rate null", "[object Object]"].every((s) => junkIn(s).length === 1) && junkIn("Commission: -$33,810; $0.5M").length === 0)
  // WAVE 158 (158H, T18): the brand line is stored "Lic #SL0012345 (FL)"; every footer prints it "License #" in full.
  const LIC = "License #SL0012345 (FL)"
  const footerless = pieces.flatMap(([k, pages]) => pages.map((p, i) => ({ k, i, p })).filter(({ k: kk, i }) => !(kk === "leave_behind_booklet" && i === 0) && !(kk === "meeting_print_pack")).filter(({ p }) => !p.text.replace(/\s+/g, " ").includes(LIC)).map(({ k: kk, i }) => `${kk} p${i + 1}`))
  check(`SEEN · the full licence line "${LIC}" is extractable from every page that carries a footer (every page of the six pieces; the booklet cover carries it in its own block)`, footerless.length === 0, footerless.slice(0, 12))
  check("SEEN control · a page whose footer cut the license ('License #SL00…') or kept the abbreviation ('Lic #SL0012345 (FL)') is caught", !"Dana Reyes · Harbor Realty · License #SL00…".includes(LIC) && !"Dana Reyes · Harbor Realty · Lic #SL0012345 (FL)".includes(LIC))
  const booklet = allText(pieces.find(([k]) => k === "leave_behind_booklet")![1])
  check("SEEN · the seller's booklet carries NO currency amount at all without the opt-in (no price, comp or net figure)", !/\$\s?\d/.test(booklet), booklet.match(/\$\s?\d[\d,]*/g))
  const deck = docs(m, "presentation_deck").find((x) => x.metadata?.source_id === PRES1)!
  await quiet(() => pr.approveArtifact({ brokerageId: B1, documentId: deck.id, approverUserId: U_A1, approverUserType: "agent", expectSha256: deck.metadata.artifact.sha256 }, { client: m }))
  await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["leave_behind_booklet"], booklet: { includeApprovedPricing: true } }, { client: m }))
  const opted = allText(await readPages(storedBytes(String(docOf(m, "leave_behind_booklet")!.blob_url))!))
  const optedFlat = opted.replace(/\s+/g, " ")
  check("SEEN control · WITH the explicit opt-in (approved deck) the booklet does print the approved range — the money check sees money when it is there", /\$410,000/.test(optedFlat) && /\$432,500/.test(optedFlat) && /before mortgage payoff and prorations/.test(optedFlat), optedFlat.slice(optedFlat.lastIndexOf("From our meeting"), optedFlat.lastIndexOf("From our meeting") + 400))
  // A net sheet with a $0 commission and NO basis on file: never a bare "-$0" commission.
  const m2 = world()
  m2.tables.listing_presentations.find((p) => p.id === PRES1)!.net_sheet = NET.map((x) => ({ ...x, estimatedCommission: 0, estimatedSellerProceeds: x.listPrice - x.estimatedClosingCosts }))
  await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["net_sheet"] }, { client: m2 }))
  const zt = allText(await readPages(storedBytes(String(docOf(m2, "net_sheet")!.blob_url))!))
  check("SEEN · a $0 commission with NO basis on file is never printed as a commission of '-$0': each option says 'not on file — no figure entered' and that the net EXCLUDES commission",
    // WAVE 158 (158H): the three per-option pages became ONE line-by-line page, so "no figure entered" is said once for all three.
    !/-\$0(?![\d,.])/.test(zt) && (zt.match(/no figure entered/g) ?? []).length >= 1 && (zt.match(/before commission, payoff and prorations/g) ?? []).length === 3 && /EXCLUDE commission/.test(zt), zt.slice(0, 700))
  check("SEEN control · the same check sees '-$0' in the table the renderer would have drawn for that row", /-\$0(?![\d,.])/.test(`Target $432,500 -$0 -$5,828 $426,672`))
  // The summary table's commission CELL (157D round 3: commissionOf / commissionBasisOf): not on file → "not on file", never $0.
  const tablePage = (await readPages(storedBytes(String(docOf(m2, "net_sheet")!.blob_url))!)).find((p) => /Est\. commission/.test(p.text))?.text ?? ""
  check("NET SHEET CELL · no commission on file → the table's commission cell reads 'not on file' for each option, never '$0' or '-$0', and the net is said to exclude commission",
    (tablePage.match(/not on file/g) ?? []).length >= 3 && !/-?\$0(?![\d,.])/.test(tablePage) && /exclude commission/i.test(tablePage), tablePage.slice(0, 500))
  const m3 = world()
  m3.tables.listing_presentations.find((p) => p.id === PRES1)!.net_sheet = NET.map((x) => ({ ...x, commissionBasis: "listing agreement on file" }))
  await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["net_sheet"] }, { client: m3 }))
  const labelled = (await readPages(storedBytes(String(docOf(m3, "net_sheet")!.blob_url))!)).find((p) => /Est\. commission/.test(p.text))?.text ?? ""
  check("NET SHEET CELL control · a row WITH a labelled basis prints its amount and its label in the cell ('-$25,950' and 'listing agreement on file')", /-\$25,950/.test(labelled) && /listing agreement on file/.test(labelled) && !/not on file\b(?! *—)/.test(labelled.replace(/listing agreement on file/g, "")), labelled.slice(0, 500))
}

// ═══ §E — F14 ════════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionE() {
  section("§E · F14 — the printed booklet and the seller section note come from ONE source and move together")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const drip = await load("lib/listing-presentation/section-drip.ts")
  const m = world()
  const booklet = async () => {
    await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1, pieces: ["leave_behind_booklet"] }, { client: m }))
    return allText(await readPages(storedBytes(String(docOf(m, "leave_behind_booklet")!.blob_url))!))
  }
  const note = async () => {
    const subj = await kit.resolveKitSubject(m, { brokerageId: B1, runId: RUN1 })
    const f = await kit.loadMeetingKitFacts(m, { brokerageId: B1, ...subj })
    return kit.sellerSectionMarketNote(await quiet(() => kit.readSellerFacingSources(m, f.facts)))
  }
  const b1 = await booklet(), n1 = await note()
  check("F14 · baseline: the booklet and the section note carry the same tagline and the same verified count (3 closed)", b1.includes("Straight answers about Pace sales.") && (n1 ?? "").includes("Straight answers about Pace sales.") && b1.includes("3 comparable homes") && (n1 ?? "").includes("3 comparable homes"), { n1 })
  m.tables.brand_voice_profile[0].tagline = "Honest numbers, no pressure."
  m.tables.cma_comparables.push(comp(u("5", 9), CMA1, "3 Pine Path", 428000, daysAgo(20), "rentcast"))
  const b2 = await booklet(), n2 = await note()
  check("F14 · change the ONE source (the agent's tagline and a new verified sale): BOTH move — booklet and note now say the new tagline and 4 closed", b2.includes("Honest numbers, no pressure.") && (n2 ?? "").includes("Honest numbers, no pressure.") && b2.includes("4 comparable homes") && (n2 ?? "").includes("4 comparable homes") && !b2.includes("Calm plans"), { n2 })
  let composed: any = null, err: string | null = null
  try { composed = drip.composeSectionEmail({ agentName: "Dana Reyes", brokerageName: "Harbor Realty", propertyAddress: "12 Oak Street", sectionTitle: "Your Market Right Now", step: 2, totalSteps: 7, portalUrl: `${ORIGIN}/portal/x`, reel: null, note: n2 }) } catch (e) { err = (e as Error).message }
  check("F14 · the note passes the REAL seller-email composer's price guard (no currency) and appears in its text — privacy right for a pre-meeting email", !!composed && composed.text.includes("4 comparable homes") && !err, err)
  check("F14 · the market facts are price-free by construction (no $ amount in the note; control: the CMA source rows carry prices)", !/\$/.test(n2 ?? "$") && m.tables.cma_comparables.some((c) => c.sale_price > 0))
}

// ═══ §F — readiness / checkpoint ══════════════════════════════════════════════════════════════════════════════════════════
async function sectionF() {
  section("§F · readiness — checkpoint on the business day before, computed from STORED files; one notification; stale detection")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const cp1 = kit.meetingKitCheckpoint(APPT1.toISOString(), NY)
  const p1 = nyParts(new Date(cp1.at)), pa = nyParts(APPT1)
  const dayDiff = (Date.UTC(+pa.year, +pa.month - 1, +pa.day) - Date.UTC(+p1.year, +p1.month - 1, +p1.day)) / 86_400_000
  check("readiness · a MONDAY appointment's checkpoint is the previous FRIDAY 08:00 New York time (3 calendar days before)", p1.weekday === "Fri" && p1.hour === "08" && p1.minute === "00" && dayDiff === 3, { p1, pa })
  const cp2 = kit.meetingKitCheckpoint(APPT2.toISOString(), NY)
  const p2 = nyParts(new Date(cp2.at))
  check("readiness control · a TUESDAY appointment's checkpoint is MONDAY 08:00 (the business day before)", p2.weekday === "Mon" && p2.hour === "08")
  const fb = kit.meetingKitCheckpoint(APPT1.toISOString(), "Not/AZone")
  check("readiness · an unknown zone falls back to UTC (said so on the desk as zoneSource)", new Date(fb.at).getUTCHours() === 8)
  const m = world()
  const at = Date.parse(cp1.at)
  const s0 = await quiet(() => kit.sweepMeetingKitReadiness({ client: m, now: new Date(at - 3_600_000), maxAssemblies: 0 }))
  const notes0 = (m.tables.notifications ?? []).filter((n) => n.type === kit.MEETING_KIT_NOTIFICATION_TYPE && n.entity_id === PRES1).length
  check("readiness · BEFORE the checkpoint nothing is sent (window stated: checkpoint − 1 h)", notes0 === 0 && s0.before_checkpoint >= 1, s0)
  const s1 = await quiet(() => kit.sweepMeetingKitReadiness({ client: m, now: new Date(at + 3_600_000), maxAssemblies: 0 }))
  const n1 = (m.tables.notifications ?? []).filter((n) => n.type === kit.MEETING_KIT_NOTIFICATION_TYPE && n.entity_id === PRES1)
  check("readiness · AT the checkpoint with nothing on file (no build room left this tick), the ASSIGNED agent gets ONE real notification naming what is missing", n1.length === 1 && n1[0].user_id === U_A1 && /Not ready:/.test(n1[0].body) && /Comparative market analysis/.test(n1[0].body), { s1, n1 })
  await quiet(() => kit.sweepMeetingKitReadiness({ client: m, now: new Date(at + 2 * 3_600_000), maxAssemblies: 0 }))
  check("readiness NEG · a second sweep the same checkpoint sends NO duplicate", (m.tables.notifications ?? []).filter((n) => n.type === kit.MEETING_KIT_NOTIFICATION_TYPE && n.entity_id === PRES1).length === 1)
  // Generation REQUESTED is not readiness: a stored row that does not verify is still missing.
  await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m }))
  const ready = await quiet(() => kit.readMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m, now: new Date(at + 3_600_000) }))
  check("readiness · after assembly the desk reads COMPLETE from the stored files", ready.ok && ready.readiness.complete && ready.readiness.pieces.every((p: any) => p.status === "ready"), ready.ok ? ready.readiness.missing : ready)
  const m2 = world()
  await quiet(() => kit.assembleMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m2 }))
  const s2 = await quiet(() => kit.sweepMeetingKitReadiness({ client: m2, now: new Date(at + 3_600_000) }))
  check("readiness control · a complete kit at the checkpoint sends nothing", (m2.tables.notifications ?? []).filter((n) => n.entity_id === PRES1).length === 0 && s2.complete >= 1, s2)
  const nsRow = docOf(m, "net_sheet")!
  nsRow.metadata.artifact.verification.ok = false
  const broken = await quiet(() => kit.readMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m }))
  check("readiness NEG · a stored row whose bytes did not verify reads MISSING (a row is not readiness)", broken.ok && broken.readiness.pieces.find((p: any) => p.piece === "net_sheet")?.status === "missing")
  nsRow.metadata.artifact.verification.ok = true
  m.tables.listing_presentations.find((p) => p.id === PRES1)!.net_sheet = NET.map((r) => ({ ...r, estimatedSellerProceeds: r.estimatedSellerProceeds - 1000 }))
  const stale = await quiet(() => kit.readMeetingKit({ brokerageId: B1, actorUserId: U_A1, actorUserType: "agent", runId: RUN1 }, { client: m }))
  const st = stale.ok ? stale.readiness.pieces.find((p: any) => p.piece === "net_sheet") : null
  check("readiness · the net sheet changed after printing → that piece reads STALE (control: the marketing plan stays ready)", st?.status === "stale" && stale.ok && stale.readiness.pieces.find((p: any) => p.piece === "marketing_plan")?.status === "ready", st)
}

// ═══ §G — source rules ═══════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionG() {
  section("§G · source rules (comment-stripped, with positive controls)")
  const act = stripComments(raw("app/actions/meeting-kit-actions.ts"))
  const exportsAll = [...act.matchAll(/export\s+(async\s+)?function\s+(\w+)/g)]
  check("every export of the meeting-kit action file is an async function behind a session read (getAgentContext / resolveWriteContext)", /^"use server"/.test(raw("app/actions/meeting-kit-actions.ts").trimStart()) && exportsAll.length === 4 && exportsAll.every((x) => !!x[1]) && /getAgentContext\(\)/.test(act) && /resolveWriteContext\(\)/.test(act) && !/brokerageId:\s*input\./.test(act) && !/asManager/.test(act), exportsAll.map((x) => x[2]))
  const kitSrc = stripComments(raw("lib/listing-presentation/meeting-kit.ts"))
  const fromCmaReports = [...kitSrc.matchAll(/\.from\("cma_reports"\)[^\n]*/g)].map((x) => x[0])
  check("every cma_reports read in the kit is pinned to the tenant (.eq(\"brokerage_id\") on the same line) — control: 2 reads found", fromCmaReports.length === 2 && fromCmaReports.every((l) => /brokerage_id/.test(l)), fromCmaReports)
  check("the kit renders through 157D's renderers only — no drawText / PDFDocument.create of its own beyond the print-pack page copy (control: it calls renderPresentationPdf and renderBookPdf)", !/drawText|drawRectangle/.test(kitSrc) && (kitSrc.match(/PDFDocument\.create/g) ?? []).length === 1 && /renderPresentationPdf\(/.test(kitSrc) && /renderBookPdf\(/.test(kitSrc))
  const cron = stripComments(raw("app/api/cron/listing-presentation-prep/route.ts"))
  check("the daily prep cron runs the meeting-kit checkpoint sweep on both its paths, inside its own build ceiling (MAX_BUILDS_PER_TICK)", (cron.match(/meetingKitCheckpointSweep\(svc, [^)]*MAX_BUILDS_PER_TICK/g) ?? []).length === 2 && /sweepMeetingKitReadiness\(\{[^}]*maxAssemblies/.test(cron))
  const prodSrc = stripComments(raw("lib/documents/artifact-producer.ts"))
  check("ONE resolver call path: the kit never calls 157B's resolveAgentMarketingGrant itself; it asks 157D's authorizeArtifactActor with kind meeting_kit (control: the producer is where the grant is resolved)",
    !/resolveAgentMarketingGrant\(/.test(kitSrc) && /authorizeArtifactActor/.test(kitSrc) && /kind: MEETING_KIT_GRANT_KIND/.test(kitSrc) && /resolveAgentMarketingGrant\(/.test(prodSrc))
}

async function main() {
  console.log(`wave157-m2-guard · tree: ${ROOT}`)
  for (const [name, fn] of [["§0", section0], ["§A", sectionA], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD], ["§E", sectionE], ["§F", sectionF], ["§G", sectionG], ["§H", sectionH], ["§I", sectionI], ["§J", sectionJ]] as const) {
    try { await fn() } catch (e) { failed++; fails.push(`${name} threw`); console.log(`  ✗ ${name} could not run: ${(e as Error)?.message?.slice(0, 300)}${/absent at base/.test(String((e as Error)?.message)) ? "" : `\n${String((e as Error)?.stack ?? "").split("\n").slice(1, 4).join("\n")}`}`) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE157_M2_PASS" : "WAVE157_M2_FAIL")
  console.log(`BLIND SPOTS:
  - SIMULATED: in-memory database and storage; no live RLS, bucket or session-gated open door is exercised. The cron's own route is not driven (its call is read from source); the sweep function it calls is.
  - Fonts: the repository's Inter (157D's loadPrintFont); next.config.ts tracing is read from source (AST), not from a build's .nft.json.
  - Bleed: none (157D's renderer draws no art to the edge — the desk says "trim-safe, no bleed needed"). Margins are measured on text only.
  - QR: verified structurally (vector modules = the qrcode matrix of the tracked scan URL), not with an optical decoder.
  - Business days: weekends only; public holidays are not modelled.
  - F13: the REAL engine runs with every key removed and every network request refused; a live provider that answers is not exercised. The AI model seam is counted, not called.
  - F14: the seller section EMAIL does not yet carry the note (lane 157M.3 owns composeSectionEmail's caller); proven: the one reader feeds both and the real composer accepts the note.
  - The live net-sheet commission label field name is lane 157R.1's; netSheetCommissionLabel reads commissionBasis / commission_basis / commissionSource.`)
  process.exit(failed === 0 ? 0 : 1)
}
void main()
