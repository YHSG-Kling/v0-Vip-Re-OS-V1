#!/usr/bin/env tsx
/**
 * scripts/wave157-d-guard.ts — wave 157, lane 157D. A REAL BOOK PDF AND A REAL PRESENTATION PDF, DRIVEN AND READ BACK FROM THEIR BYTES.
 *
 * Run: NODE_OPTIONS=--max-old-space-size=4096 npx tsx --conditions=react-server scripts/wave157-d-guard.ts
 * (react-server: the producers reach lib/documents/client-document-producer.ts and lib/marketing/tracked-qr.ts, which import
 * "server-only"; the hook below also stubs it, so either form runs.)
 *
 * Every section DRIVES the product doors — the "use server" actions of app/actions/artifact-pdf-actions.ts (session stubbed:
 * getAgentContext / resolveWriteContext read the seat this proof sets), and below them lib/lead-magnets/book-edition.ts,
 * lib/documents/presentation-deck.ts, lib/documents/artifact-producer.ts and lib/documents/artifact-pdf.ts — on the in-memory
 * client (scripts/in-memory-supabase.ts) with a COUNTED storage stub. The real hostRenderedMedia, resolveArtifactQrSlot /
 * mintTrackedQr, resolvePdfBrand, scanPublicCopy, withActionLedger, reviseBookChapter and the marketing approval rule run.
 * Then the STORED BYTES are opened with pdf-lib and pdf-parse: pages counted, text extracted (searchable), contents page numbers
 * held to the pages the sections really open on, every font checked for an embedded program, the QR's vector modules read back
 * out of the content stream and compared with the matrix of the scan URL the tracked code row resolves.
 *
 *   §A  W157-07  a branded multipage book PDF opens and prints correctly  ·  NEG only an outline / unapproved chapters → nothing
 *                says delivered; a failed render stays failed; an unlicensed photo is refused; a version edit stales the approval
 *   §B  W157-08  a listing deck PDF exists with true numbers and pages  ·  NEG an invented / mismatched CMA is refused; the CMA
 *                leave-behind (a portrait brochure) is not a slide deck; another tenant cannot read or make it; a private CMA is
 *                never delivered through a public lead magnet; the fair-housing gate refuses a steering educational deck
 *   §C  W157-09  a public book carries a tenant-unique QR with a valid destination  ·  NEG no live destination → no QR; two tenants
 *                never share a code
 *   §D  delegation (ONE scope resolver): 157B grants prepare a book / deck for ONE agent; approve never; send separate; revoked → HELD
 *   §F  the print font: a first-party file with a known licence, decoded, read from the repo root and covered by next.config.ts tracing
 *   §G  W157-35 deliveries recorded by the door that delivered (document door portal / share link, email send, mail order) — a draft never
 *   §H  reorder / remove chapters and slides → a new version from the stored structure, approval asked again
 *   §I  the seven printed-page defects (marker through labels, commission not on file, cut licence, doubled tagline, rule over the
 *       CHAPTER label, doubled "Appointment", doubled EHO) — read from the extracted text and the layout's own geometry
 *   §J  round 4 (meeting-kit pages): names never ellipsized at any size · ONE channel truth (connected vs proposed) · no unlabelled
 *       commission · one cover, cover title never cut · no group heading stranded from its list
 *   §E  source rules (comment-stripped, positive controls): every export of the action file is async and session-gated; no public
 *       bucket in the producer; the Create panel is mounted on the Command tab
 *
 * RED AT BASE: W157D_ROOT=<base tree> runs the same checks against the pre-wave commit (the producers are absent there).
 * BLIND SPOTS are printed at the end.
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { createHash } from "node:crypto"
import { stripComments } from "./strip-comments"
import { memSupabase, type MemClient, type Row } from "./in-memory-supabase"
// A type-only reach to the module §F loads by path (erased at run time): the census's reach test sees this proof name the
// print-font licence path (lane 157X3).
import type { PRINT_FONT_LICENSE_PATH } from "../lib/documents/artifact-pdf"

const ROOT = process.env.W157D_ROOT || process.cwd()
let passed = 0, failed = 0
const fails: string[] = []
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; fails.push(name); console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 500)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }

process.env.NEXT_PUBLIC_APP_URL = "https://app.example.test"
// A proof-only passphrase for the share-grant sealer (lib/security/secret-crypto.ts) — not a real secret.
process.env.SECRETS_ENCRYPTION_KEY = "wave157-d-proof-only-passphrase"
const ORIGIN = "https://app.example.test"

// ── ids ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const u = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000000157`
const B1 = u("b", 1), B2 = u("b", 2)
const U_A1 = u("a", 1), U_A2 = u("a", 2), U_BR = u("a", 3), U_D = u("a", 4), U_D2 = u("a", 5), U_X = u("a", 6)
const AG_A1 = u("e", 1), AG_A2 = u("e", 2), AG_X = u("e", 3), AG_D = u("e", 4)
const BOOK1 = u("c", 1), BOOK2 = u("c", 2), BOOK_OUTLINE = u("c", 3)
const FORM1 = u("f", 1), FORM2 = u("f", 2)
const PRES1 = u("d", 1), PRES_BAD = u("d", 2)
const CONTACT1 = u("1", 1)
const MEM_D = u("9", 1), MEM_D2 = u("9", 2)

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__D = { mem: null as MemClient | null, seat: null as string | null, uploads: [] as Array<{ bucket: string; path: string; bytes: Uint8Array }> }
function attachStorage(m: MemClient): MemClient {
  // PostgREST LIKE (the document door's legacy-URL lookup) — the in-memory client has ilike; the patterns it matches carry no case.
  const from0 = m.from.bind(m)
  ;(m as any).from = (t: string) => { const b: any = from0(t); if (!b.like) b.like = (c: string, p: string) => b.ilike(c, p); return b }
  ;(m as any).storage = {
    from: (bucket: string) => ({
      upload: async (path: string, bytes: Uint8Array) => { G.__D.uploads.push({ bucket, path, bytes: new Uint8Array(bytes) }); return { data: { path }, error: null } },
      remove: async (paths: string[]) => { G.__D.uploads = G.__D.uploads.filter((x: any) => !(x.bucket === bucket && paths.includes(x.path))); return { data: [], error: null } },
      getPublicUrl: (p: string) => ({ data: { publicUrl: `https://public.example.test/${bucket}/${p}` } }),
      createSignedUrl: async (p: string) => ({ data: { signedUrl: `https://signed.example.test/${bucket}/${p}?t=1` }, error: null }),
    }),
  }
  return m
}
G.__D.service = () => G.__D.mem
/** The cookie client: the same rows, with auth.getUser answering the seat this proof set (the document door reads it). */
G.__D.cookie = () => ({ ...G.__D.mem, from: (t: string) => G.__D.mem.from(t), storage: G.__D.mem.storage, auth: { getUser: async () => ({ data: { user: G.__D.seat ? { id: G.__D.seat } : null }, error: null }) } })
G.__D.ctx = () => {
  const m = G.__D.mem as MemClient
  const user = G.__D.seat ? (m.tables.users ?? []).find((r: Row) => r.id === G.__D.seat) : null
  const agent = user ? (m.tables.agents ?? []).find((a: Row) => a.user_id === user.id) : null
  return user
    ? { isAuthenticated: true, userId: user.id, agentId: agent?.id ?? null, brokerageId: user.brokerage_id, userType: user.user_type, isImpersonating: false, impersonationMode: null, impersonatorUserId: null }
    : { isAuthenticated: false, userId: "", agentId: null, brokerageId: null, userType: "agent", isImpersonating: false, impersonationMode: null, impersonatorUserId: null }
}
G.__D.write = () => {
  const c = G.__D.ctx()
  return c.isAuthenticated ? { ok: true, userId: c.userId, agentId: c.agentId, brokerageId: c.brokerageId, userType: c.userType, isImpersonating: false, impersonatorUserId: null, actorUserId: c.userId, db: G.__D.mem } : { ok: false, error: "Unauthorized" }
}

const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}; export function unstable_cache(f){ return f }",
  "next/headers": "export async function headers(){ return new Map() }; export async function cookies(){ return { get(){}, getAll(){ return [] }, set(){}, delete(){} } }",
  "@/lib/supabase/server": "export async function createClient(){ return globalThis.__D.cookie() }; export async function createServerClient(){ return globalThis.__D.cookie() }",
  "@/lib/supabase/service": "export function createServiceClient(){ return globalThis.__D.service() }",
  "@/lib/identity": "export const getAgentContext = async () => globalThis.__D.ctx()",
  "@/lib/identity/get-agent-context": "export const getAgentContext = async () => globalThis.__D.ctx()",
  "@/lib/platform/acting-context": "export const resolveWriteContext = async () => globalThis.__D.write(); export const resolveWriteContextForTenant = async () => globalThis.__D.write()",
}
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
async function as(seat: string | null, fn: () => Promise<any>): Promise<any> { G.__D.seat = seat; try { return await quiet(fn) } finally { G.__D.seat = null } }

// ── PDF READERS (the proof's own — they READ bytes; they never compose them) ────────────────────────────────────────────────
const req = createRequire(join(process.cwd(), "package.json"))
const pdfLib = req("pdf-lib")
async function pageTexts(bytes: Uint8Array): Promise<string[]> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: string[] = []
  // pdf.js is handed `{ data: <a fresh Uint8Array> }`, never a Node Buffer: measured here, a small Buffer parsed AFTER larger
  // documents was misread ("Unknown compression method in flate stream" → "Invalid PDF structure") while the same bytes as a
  // plain Uint8Array parse every time. The bytes judged are unchanged — only the container pdf.js receives.
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => {
      const tc = await pd.getTextContent({ normalizeWhitespace: true, disableCombineTextItems: false })
      const lines = new Map<number, string[]>()
      for (const it of tc.items) { const y = Math.round(it.transform[5]); const l = lines.get(y) ?? []; l.push(it.str); lines.set(y, l) }
      const txt = [...lines.entries()].sort((a, b) => b[0] - a[0]).map(([, v]) => v.join(" ").replace(/\s+/g, " ").trim()).join("\n")
      pages.push(txt)
      return txt
    },
  }))
  return pages
}
/** Every font dictionary in the file, and whether it carries its own font program (FontFile / FontFile2 / FontFile3). */
async function fontEmbedding(bytes: Uint8Array): Promise<{ fonts: number; embedded: number; names: string[] }> {
  const doc = await pdfLib.PDFDocument.load(bytes, { updateMetadata: false })
  const N = (s: string) => pdfLib.PDFName.of(s)
  let fonts = 0, embedded = 0
  const names: string[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof pdfLib.PDFDict) || String(obj.get(N("Type"))) !== "/Font") continue
    const sub = String(obj.get(N("Subtype")))
    if (sub === "/Type0") continue // judged through its descendant
    fonts++
    names.push(`${sub}:${String(obj.get(N("BaseFont")))}`)
    const fd = obj.lookup(N("FontDescriptor"))
    if (fd instanceof pdfLib.PDFDict && (fd.get(N("FontFile")) || fd.get(N("FontFile2")) || fd.get(N("FontFile3")))) embedded++
  }
  return { fonts, embedded, names }
}
async function pageSizes(bytes: Uint8Array): Promise<Array<{ w: number; h: number }>> {
  const doc = await pdfLib.PDFDocument.load(bytes, { updateMetadata: false })
  return doc.getPages().map((p: any) => ({ w: p.getWidth(), h: p.getHeight() }))
}
/** The /VipQr marked-content block's module rectangles → a boolean matrix (row 0 = top). */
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
/** TOC check: every "title ....... N" line on the contents pages names the page that section truly OPENS on. */
function tocMismatches(pages: string[], toc: Array<{ title: string; page: number }>, opener: (title: string) => string | null): string[] {
  const out: string[] = []
  const contents = pages.filter((p) => /\nContents\n|^.*Contents\n/.test(p)).join("\n")
  for (const e of toc) {
    const re = new RegExp(`${e.title.slice(0, 18).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\n]*?\\.{3,}\\s*(\\d+)`)
    const hit = re.exec(contents)
    if (!hit) { out.push(`"${e.title}" is not on the contents page`); continue }
    const n = Number(hit[1])
    const pageText = pages[n - 1] ?? ""
    const mark = opener(e.title)
    if (!pageText.includes(mark ?? e.title.split(" · ").pop()!)) out.push(`"${e.title}" → printed ${n}, but page ${n} does not open it`)
    if (mark && pages.slice(0, n - 1).some((p) => p.includes(mark))) out.push(`"${e.title}" → its opener appears before page ${n}`)
  }
  return out
}
const openerOf = (title: string) => { const m = /^Chapter (\d+) · /.exec(title); return m ? `CHAPTER ${m[1]}` : null }

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const RUN_ISO = new Date().toISOString() // the run's own clock — no fixture date is judged against it
const SENTENCES = [
  "Start by writing down what you need the home to do for your daily routine, and what you would simply enjoy.",
  "A lender conversation early on turns a vague budget into a number you can plan around with confidence.",
  "Tour with a short list of questions so each visit compares the same things in the same order.",
  "Inspection reports read best side by side with the disclosure packet, one system at a time.",
  "Your agent's job is to keep the timeline visible, so nothing important waits until the last week.",
  "Ask how the property has been maintained, and ask to see the records rather than a summary.",
  "Negotiation is easier when you know in advance which terms matter most to you and which can flex.",
  "Keep copies of every signed page in one folder, and note when each deadline in the contract falls.",
]
const chapterBody = (seed: number, words = 620) => {
  const out: string[] = []
  let n = 0, i = seed
  while (n < words) { const s = SENTENCES[i % SENTENCES.length]; out.push(s); n += s.split(" ").length; i++; if (out.length % 5 === 0) out.push("\n\n") }
  return out.join(" ").replace(/ \n\n /g, "\n\n")
}
const HEADINGS = ["Knowing what you need", "Planning the money side", "Touring with a purpose", "Reading the paperwork", "Making a confident offer"]
function bookProject(title: string, startedBy: string, chapters = HEADINGS.length): Record<string, unknown> {
  return {
    stage: chapters ? "ready_for_review" : "chapters", concept: "A calm, step-by-step guide for first-time buyers moving to Pace, FL", audience: "buyer", area: "Pace, FL", brand: "Harbor Realty",
    title, subtitle: "A step-by-step guide to buying without the noise", tagline: "Plan it, tour it, own it.",
    introduction: chapterBody(3, 160), closing: "When you are ready to talk it through, reach out — the first conversation is about your plans, not a sale.",
    research: { topics: ["How do I start buying a home?"], bank_topics: [], fetched_at: RUN_ISO },
    outline: HEADINGS.map((h) => ({ heading: h, summary: "", key_points: [] })),
    chapters: HEADINGS.slice(0, chapters).map((h, i) => ({ heading: h, body: chapterBody(i), words: 620, written_at: RUN_ISO, edited: { fact_findings: 0, fair_housing_rewrites: 0, escalated: false, findings: [], ai_tells: [] } })),
    fact_check: { findings: [], checked_at: RUN_ISO }, pdf_url: "docref://documents/client-docs/review.pdf", document_id: null, page_count: null,
    cost: { tokens: 0, model_calls: 0 }, needs_human_review: [], started_by: startedBy, started_at: RUN_ISO, updated_at: RUN_ISO, log: [],
  }
}
// The stored deck, in the shape lib/workflow/intelligence/listing-presentation-builder.ts saves (buildSlideDeck + the cover unshift).
const NET = [
  { pricePoint: "conservative", listPrice: 397900, estimatedCommission: 23874, estimatedClosingCosts: 5585, estimatedSellerProceeds: 368441, breakdown: {} },
  { pricePoint: "target", listPrice: 432500, estimatedCommission: 25950, estimatedClosingCosts: 5828, estimatedSellerProceeds: 400722, breakdown: {} },
  { pricePoint: "aspirational", listPrice: 467100, estimatedCommission: 28026, estimatedClosingCosts: 6070, estimatedSellerProceeds: 433004, breakdown: {} },
]
const PLAN = { comingSoonStrategy: "Launch as Coming Soon for a week while photos are finished.", photographyPlan: "Professional photography and a floor plan.", openHousePlan: "First open house the weekend after going active.", digitalChannels: ["MLS", "Brokerage website"], printChannels: ["Feature sheets"], mlsHighlights: ["Updated kitchen", "Fenced yard"], predictedDom: null, recommendedTier: "essential" }
function deck(low: number, mid: number, high: number) {
  return [
    { title: "12 Oak Street, Pace, FL", layout: "title", content: { coverPhotoUrl: "https://maps.googleapis.com/maps/api/streetview?size=640x400&location=12+Oak", description: "A three-bedroom home on a quiet street, with an updated kitchen.", propertyFacts: { beds: 3, baths: 2, sqft: 1840, yearBuilt: 1998 }, enrichment: { source: "tenant_idx", isEstimate: false, sourceNote: "Tenant IDX record" } } },
    { title: "Pricing Your Home", layout: "title", content: { propertyAddress: "12 Oak Street, Pace, FL", subtitle: "Strategy + Marketing + Net to You" } },
    { title: "Estimated Value Range", layout: "value-range", content: { low, mid, high, narrative: "Recent nearby sales support a range centred on the target. The analysis weighs size, condition and recency." } },
    { title: "Net to You at 3 Price Points", layout: "net-sheet", content: { rows: NET } },
    { title: "Marketing Plan", layout: "marketing", content: PLAN },
    { title: "Required Forms", layout: "next-steps", content: { forms: ["Listing agreement", "Seller's disclosure"], state: "FL", note: "These are the documents we'll execute together to launch your listing." } },
    { title: "Timeline", layout: "timeline", content: { steps: [{ day: "Today", label: "Listing agreement signed" }, { day: "Day 1-3", label: "Photography + final prep" }, { day: "Day 8", label: "MLS active" }] } },
  ]
}
function presentationRow(id: string, tenant: string, agentUser: string, deckLow: number) {
  return { id, brokerage_id: tenant, agent_user_id: agentUser, contact_id: CONTACT1, appointment_id: null, appointment_at: "2026-11-14T16:00:00.000Z", property_address: "12 Oak Street, Pace, FL", state: "FL",
    cma_low_value: 410000, cma_mid_value: 432500, cma_high_value: 455000, cma_confidence: 0.82, cma_narrative: "x", net_sheet: NET, marketing_plan: PLAN, slide_deck: deck(deckLow, 432500, 455000),
    built_at: "2026-11-12T15:00:00.000Z", created_at: "2026-11-12T15:00:00.000Z", status: "ready" }
}

function world(): MemClient {
  G.__D.uploads = []
  const m = memSupabase({
    brokerages: [{ id: B1, name: "Harbor Realty", primary_color: "#1f4e79", license_number: "BK3001", license_state: "FL", is_demo: false }, { id: B2, name: "Summit Homes", primary_color: "#7a1f3d", license_number: "BK9002", license_state: "FL", is_demo: false }],
    users: [
      { id: U_A1, brokerage_id: B1, user_type: "agent", first_name: "Dana", last_name: "Reyes", email: "dana@harbor.test", phone: "555-0100", location_id: null, deleted_at: null },
      { id: U_A2, brokerage_id: B1, user_type: "agent", first_name: "Sam", last_name: "Lee", email: "sam@harbor.test", phone: "555-0101", location_id: null, deleted_at: null },
      { id: U_BR, brokerage_id: B1, user_type: "broker", first_name: "Pat", last_name: "Broker", email: "pat@harbor.test", phone: null, location_id: null, deleted_at: null },
      { id: U_D, brokerage_id: B1, user_type: "tc", first_name: "Office", last_name: "Helper", email: "help@harbor.test", phone: null, location_id: null, deleted_at: null, status: null },
      { id: U_D2, brokerage_id: B1, user_type: "agent", first_name: "Brokerage", last_name: "Delegate", email: "bd@harbor.test", phone: null, location_id: null, deleted_at: null },
      { id: U_X, brokerage_id: B2, user_type: "agent", first_name: "Xen", last_name: "Other", email: "x@summit.test", phone: null, location_id: null, deleted_at: null },
    ],
    agents: [
      { id: AG_A1, user_id: U_A1, brokerage_id: B1, team_id: null }, { id: AG_A2, user_id: U_A2, brokerage_id: B1, team_id: null },
      { id: AG_X, user_id: U_X, brokerage_id: B2, team_id: null },
    ],
    agent_licenses: [{ agent_id: AG_A1, license_number: "SL0012345", license_state: "FL" }],
    organization_members: [
      // The office helper's ACTIVE placement — no grant on it: grants are written only by 157B's own grantAgentDelegation below.
      { id: MEM_D, brokerage_id: B1, user_id: U_D, scope_kind: "tenant", team_id: null, location_id: null, revoked_at: null, permissions: {} },
      { id: MEM_D2, brokerage_id: B1, user_id: U_D2, scope_kind: "tenant", team_id: null, revoked_at: null, permissions: { marketing_delegation: { may: ["prepare", "approve"] } } },
    ],
    book_projects: [
      { id: BOOK1, brokerage_id: B1, owner_scope: "agent", team_id: null, agent_id: AG_A1, created_by: U_A1, title: "The Calm Buyer's Guide to Pace", audience: "buyer", publication_context: "lead_magnet", stage: "ready_for_review", project: bookProject("The Calm Buyer's Guide to Pace", U_A1), publishing: null, distribution_form_id: FORM1 },
      { id: BOOK2, brokerage_id: B2, owner_scope: "agent", team_id: null, agent_id: AG_X, created_by: U_X, title: "Summit Buyer Basics", audience: "buyer", publication_context: "lead_magnet", stage: "ready_for_review", project: bookProject("Summit Buyer Basics", U_X), publishing: null, distribution_form_id: FORM2 },
      { id: BOOK_OUTLINE, brokerage_id: B1, owner_scope: "agent", team_id: null, agent_id: AG_A1, created_by: U_A1, title: "Only an outline", audience: "buyer", publication_context: "lead_magnet", stage: "chapters", project: bookProject("Only an outline", U_A1, 0), publishing: null, distribution_form_id: null },
    ],
    lead_capture_forms: [
      { id: FORM1, brokerage_id: B1, agent_id: AG_A1, name: "Calm Buyer's Guide", slug: "calm-buyers-guide", is_active: true, settings: { book_id: BOOK1 }, landing_content: null, magnet_type: "buyer_guide" },
      { id: FORM2, brokerage_id: B2, agent_id: AG_X, name: "Summit Buyer Basics", slug: "summit-buyer-basics", is_active: true, settings: { book_id: BOOK2 }, landing_content: null, magnet_type: "buyer_guide" },
    ],
    listing_presentations: [presentationRow(PRES1, B1, U_A1, 410000), presentationRow(PRES_BAD, B1, U_A1, 401000)],
    contacts: [{ id: CONTACT1, contact_id: u("2", 1), brokerage_id: B1, first_name: "Jane", last_name: "Seller", agent_id: AG_A1 }],
    generated_documents: [], qr_codes: [], agent_action_ledger: [], lead_magnet_promises: [], team_members: [], user_role_assignments: [], locations: [], teams: [],
    transaction_coordinators: [], brokerage_settings: [], older_persons_verifications: [], social_posts: [], notifications: [],
  }, { uuidIds: true })
  G.__D.mem = attachStorage(m)
  return m
}
const docs = (m: MemClient, kind?: string) => (m.tables.generated_documents ?? []).filter((r) => !kind || r.document_type === kind)
const ledger = (m: MemClient, action: string) => (m.tables.agent_action_ledger ?? []).filter((l) => l.action === action)
const storedBytes = (ref: string): Uint8Array | null => {
  const m = /^docref:\/\/([^/]+)\/(.+)$/.exec(ref)
  if (!m) return null
  return (G.__D.uploads as Array<{ bucket: string; path: string; bytes: Uint8Array }>).find((x) => x.bucket === m[1] && x.path === m[2])?.bytes ?? null
}
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex")

// ═══ §0 — THE TREE'S OWN PRODUCERS, judged by their bytes (runs on the base tree too: red there, by what it produces) ══════
async function section0() {
  section("§0 · whatever book / presentation producer THIS tree has, judged by its bytes (at base: client-pdf's bookPdfSpec and the CMA leave-behind)")
  const cp = await load("lib/documents/client-pdf.ts")
  const hasNew = existsSync(join(ROOT, "lib/documents/artifact-pdf.ts"))
  const ap = hasNew ? await load("lib/documents/artifact-pdf.ts") : null
  const brand = { brokerageName: "Harbor Realty", agentName: "Dana Reyes", licenseLine: "Lic #SL0012345 (FL)", primaryColor: "#1f4e79" }
  const chapters = HEADINGS.map((h, i) => ({ heading: h, body: chapterBody(i) }))
  const scanUrl = `${ORIGIN}/api/qr/scan?slug=abcdefghijklmnopqrstuv`
  const book: Uint8Array = ap
    ? (await ap.renderBookPdf({ title: "The Calm Buyer's Guide to Pace", brand, pageSize: "letter", edition: { version: 1, dateLabel: "label", copyrightYear: 2000 }, introduction: chapterBody(3, 160), chapters, disclaimers: ["General information only."], attributions: [], qr: { scanUrl, caption: "Scan" } }, { font: await ap.loadPrintFont() })).bytes
    : await cp.renderClientPdf(cp.bookPdfSpec({ title: "The Calm Buyer's Guide to Pace", introduction: chapterBody(3, 160), chapters }, brand, "label"))
  const pages = await pageTexts(book)
  const contents = pages.find((p) => /Contents/i.test(p)) ?? ""
  const numbered = HEADINGS.filter((h) => new RegExp(`${h}[^\\n]*?\\.{3,}\\s*\\d+`).test(contents))
  check(`W157-07 · this tree's book PDF has a contents page whose entries carry page numbers (${numbered.length}/${HEADINGS.length}) — red at base: client-pdf lists headings with no numbers`, numbered.length === HEADINGS.length, contents.slice(0, 300))
  const fonts = await fontEmbedding(book)
  check(`W157-07 · this tree's book PDF embeds every font (${fonts.embedded}/${fonts.fonts}) — red at base: standard fonts, not embedded`, fonts.fonts > 0 && fonts.embedded === fonts.fonts, fonts)
  const qrFound = (await Promise.all(pages.map((_, i) => qrMatrixOnPage(book, i)))).some((g) => !!g)
  check("W157-09 · this tree's book PDF can carry a tracked QR (a /VipQr block) — red at base: the book layout has no QR", qrFound)
  // The presentation: this tree's producer, or — at base — what the builder files as "listing_presentation" (the CMA leave-behind).
  const deckBytes: Uint8Array = ap
    ? (await ap.renderPresentationPdf({ title: "t", brand, pageSize: "slide_16x9", preparedDateLabel: "November 12, 2026", slides: [{ layout: "title", title: "Pricing Your Home" }, { layout: "value-range", title: "Estimated Value Range", low: 410000, mid: 432500, high: 455000 }] })).bytes
    : await cp.renderClientPdf(cp.cmaPdfSpec({ propertyAddress: "12 Oak Street", valueLow: 410000, valueMid: 432500, valueHigh: 455000 }, brand, "November 12, 2026"))
  const sizes = await pageSizes(deckBytes)
  const dpages = await pageTexts(deckBytes)
  check("W157-08 · this tree's presentation PDF is a SLIDE deck (landscape pages, one titled slide per page) — red at base: the 'listing_presentation' document is a portrait CMA brochure",
    sizes.every((s) => s.w > s.h) && dpages[0]?.split("\n")[0].includes("Pricing Your Home") && dpages[1]?.split("\n")[0].includes("Estimated Value Range"), { sizes: sizes[0], first: dpages.map((p) => p.split("\n")[0]) })
}

// ═══ §A — W157-07 THE BOOK ═══════════════════════════════════════════════════════════════════════════════════════════════
async function sectionA(ctx: { bookDoc?: string; bookBytes?: Uint8Array }) {
  section("§A · W157-07 a branded multipage book PDF opens and prints correctly — NEG: only an outline / unapproved chapters never read delivered")
  const actions = await load("app/actions/artifact-pdf-actions.ts")
  const m = world()

  // NEG — an OUTLINE is not a book; unapproved chapters do not print.
  const outlineOnly = await as(U_A1, () => actions.createBookEditionAction({ bookId: BOOK_OUTLINE, pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: false }))
  const unapproved = await as(U_A1, () => actions.createBookEditionAction({ bookId: BOOK1, pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: true }))
  check("W157-07 NEG · an outline-only book is refused (\"an outline is not a book\") and an unapproved book is refused — no file, no upload, nothing listed as delivered",
    !outlineOnly.success && /outline is not a book|no written chapters/i.test(outlineOnly.error ?? "") && !unapproved.success && /Approve every chapter/.test(unapproved.error ?? "") && docs(m).length === 0 && G.__D.uploads.length === 0,
    { outlineOnly, unapproved })

  // Chapter approvals: a plain agent who is not the author cannot approve; the author can, one chapter at a time.
  const stranger = await as(U_A2, () => actions.approveBookChapterAction(BOOK1, 1))
  check("NEG · another agent of the same brokerage cannot approve the author's chapter", !stranger.success, stranger)
  const approvals = [] as any[]
  for (let c = 1; c <= HEADINGS.length; c++) approvals.push(await as(U_A1, () => actions.approveBookChapterAction(BOOK1, c)))
  check("POSITIVE · the author approves each of the 5 chapters (v1 each, one ledger row per approval)", approvals.every((a) => a.success && a.version === 1) && ledger(m, "marketing.book.chapter_approve").length === 5, approvals)

  const made = await as(U_A1, () => actions.createBookEditionAction({ bookId: BOOK1, pageSize: "letter", purpose: "buyer_education", audience: "first-time buyers", includeQr: true }))
  const row = docs(m, "book_edition")[0]
  const rec = row?.metadata?.artifact
  const bytes = row ? storedBytes(row.blob_url) : null
  check("W157-07 POSITIVE · Create → Book renders ONE edition: one generated_documents row (book_edition), one upload, state rendered_verified", made.success && made.state === "rendered_verified" && docs(m, "book_edition").length === 1 && G.__D.uploads.filter((x: any) => /\.pdf$/.test(x.path)).length === 1 && !!bytes, made) // wave 159 QZ (lane QV): one PDF upload — its preview image (Z17) is stored beside it
  if (!bytes || !rec) return
  ctx.bookDoc = row.id; ctx.bookBytes = bytes
  const up = G.__D.uploads[0]
  check("the bytes are stored in the document-class `documents` bucket under client-docs/<tenant>/ and the row holds a docref (sign on read), never a URL", up.bucket === "documents" && up.path.startsWith(`client-docs/${B1}/artifacts/book_edition/${BOOK1}/v1-`) && /^docref:\/\/documents\//.test(row.blob_url), { bucket: up.bucket, path: up.path, ref: row.blob_url })
  check("the registry record carries producer/version, sha256 OF THE STORED BYTES, page count, byte size, page size, embedded fonts, privacy class, sources, approver slot and storage path",
    rec.producer === "vipagents-artifact-pdf" && !!rec.producer_version && rec.sha256 === sha(bytes) && rec.byte_size === bytes.length && rec.page_size?.name === "letter" && rec.fonts_embedded === true && rec.privacy_class === "public_marketing"
    && Array.isArray(rec.rights?.sources) && rec.rights.sources.length > 0 && rec.approval === null && rec.storage?.path === up.path, { ...rec, toc: undefined, rights: rec.rights })

  const doc = await pdfLib.PDFDocument.load(bytes)
  const pages = await pageTexts(bytes)
  check(`the stored file OPENS as a PDF: %PDF header, ${doc.getPageCount()} pages = the record's page count, ≥ 12 pages`, Buffer.from(bytes.slice(0, 5)).toString() === "%PDF-" && doc.getPageCount() === rec.page_count && rec.page_count >= 12 && pages.length === rec.page_count, { pages: doc.getPageCount(), rec: rec.page_count, text: pages.length })
  check("SEARCHABLE · the chapter prose is extractable text (a sentence of chapter 3 is found on a page)", pages.some((p) => p.includes("Tour with a short list of questions")), pages[6]?.slice(0, 200))
  check("COVER + AUTHOR IDENTITY · page 1 carries the title and the agent · brokerage; the licence line prints", /The Calm Buyer's Guide/.test(pages[0]) && /Dana Reyes · Harbor Realty/.test(pages[0]) && /License #SL0012345 \(FL\)/.test(pages.join("\n")) && !/Lic #/.test(pages.join("\n")) /* WAVE 158 (158H, T18): the producer prints "License #" in full */, pages[0])
  const tocErr = tocMismatches(pages, rec.toc, openerOf)
  check(`TOC · every contents line names the page its section truly opens on (${rec.toc.length} entries: intro, 5 chapters, next step, sources, disclaimers)`, rec.toc.length === 9 && tocErr.length === 0, tocErr)
  const shifted = tocMismatches(pages.map((_, i) => pages[(i + 1) % pages.length]), rec.toc, openerOf)
  check("POSITIVE CONTROL · the same TOC check fails when the pages are shifted by one (it can see a wrong number)", shifted.length > 0, shifted.slice(0, 2))
  check("CHAPTERS · each chapter opens on its own page with a CHAPTER n opener and its heading", HEADINGS.every((h, i) => pages.some((p) => p.includes(`CHAPTER ${i + 1}`) && p.includes(h))))
  const inner = pages.slice(1)
  check("HEADERS/FOOTERS · every inner page carries the book title (running header), its own page number and the author attribution + EHO footer",
    inner.every((p, i) => p.includes("The Calm Buyer's Guide to Pace") && new RegExp(`Equal Housing Opportunity · ${i + 2}(\\b|$)`).test(p.replace(/\s+/g, " ")) && p.includes("Dana Reyes")), inner.find((p, i) => !new RegExp(`Equal Housing Opportunity · ${i + 2}`).test(p.replace(/\s+/g, " ")))?.slice(-200))
  check("DISCLAIMERS + ATTRIBUTIONS · the disclaimers page and the sources & attributions page print their content", pages.some((p) => p.includes("not legal, tax, or lending advice")) && pages.some((p) => /Sources & attributions/.test(p) && /approved by a person/.test(p)))
  const fonts = await fontEmbedding(bytes)
  check(`FONTS · every font in the file carries its own program (${fonts.embedded}/${fonts.fonts}: ${fonts.names.join(", ")})`, fonts.fonts > 0 && fonts.embedded === fonts.fonts, fonts)
  const cp = await load("lib/documents/client-pdf.ts")
  const plain = await cp.renderClientPdf(cp.guideBookletSpec({ kind: "buyer_guide", title: "x", chapters: [{ heading: "h", body: "b" }] }, { brokerageName: "Harbor Realty" }, "today"))
  const plainFonts = await fontEmbedding(plain)
  check("POSITIVE CONTROL · the font check reports the standard-font booklet (client-pdf) as NOT embedded", plainFonts.fonts > 0 && plainFonts.embedded === 0, plainFonts)

  // APPROVAL is bound to the bytes previewed.
  const wrongSha = await as(U_A1, () => actions.approveArtifactAction({ documentId: row.id, sha256: "0".repeat(64) }))
  const otherAgent = await as(U_A2, () => actions.approveArtifactAction({ documentId: row.id, sha256: rec.sha256 }))
  check("NEG · approving with a checksum other than the file's is refused; another agent cannot approve it", !wrongSha.success && /not the file on record/.test(wrongSha.error ?? "") && !otherAgent.success, { wrongSha, otherAgent })
  const listedBefore = await as(U_A1, () => actions.getArtifactStudioAction())
  const before = listedBefore.artifacts?.find((a: any) => a.documentId === row.id)
  check("W157-07 NEG · before approval and any receipt, the shelf says rendered & verified — NOT delivered", before?.state === "rendered_verified", before?.state)
  const ok = await as(U_A1, () => actions.approveArtifactAction({ documentId: row.id, sha256: rec.sha256 }))
  const book = (m.tables.book_projects ?? []).find((b) => b.id === BOOK1)
  check("POSITIVE · the author approves the previewed file → approved; the edition becomes the PDF the book's existing lead-magnet delivery ships (project.document_id)", ok.success && /now the book's delivered PDF/.test(ok.promoted ?? "") && book?.project?.document_id === row.id && ledger(m, "marketing.artifact.approve").length === 1, { ok, doc: book?.project?.document_id })
  const pr = await load("lib/documents/artifact-producer.ts")
  const prem = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: row.id, channel: "email", receipt: "", recipient: `contact:${CONTACT1}`, actorUserId: U_A1, door: "guard" }, { client: m }))
  check("NEG · a delivery with no channel receipt is not recorded", !prem.ok, prem)
  m.tables.lead_magnet_promises.push({ id: u("7", 1), brokerage_id: B1, status: "delivered", delivered_at: RUN_ISO, delivered_via: "email", asset_ref: { table: "book_projects", document_id: row.id } })
  const after = (await as(U_A1, () => actions.getArtifactStudioAction())).artifacts?.find((a: any) => a.documentId === row.id)
  check("W157-07 POSITIVE · DELIVERED only from evidence: a lead-magnet promise delivered WITH this document flips the shelf to delivered", after?.state === "delivered" && after?.deliveries === 1, after)
}

// ═══ §A2 — failures, rights, regeneration ════════════════════════════════════════════════════════════════════════════════
async function sectionA2() {
  section("§A2 · a render failure stays failed · an unlicensed photo is refused · one chapter regenerates without touching the others · a version edit stales approval")
  const ed = await load("lib/lead-magnets/book-edition.ts")
  const pdf = await load("lib/documents/artifact-pdf.ts")
  const pr = await load("lib/documents/artifact-producer.ts")
  const creator = await load("lib/lead-magnets/book-creator.ts")
  const actions = await load("app/actions/artifact-pdf-actions.ts")
  const m = world()
  for (let c = 1; c <= HEADINGS.length; c++) await as(U_A1, () => actions.approveBookChapterAction(BOOK1, c))

  // A render that THROWS, and one whose bytes are not a PDF: render_failed, nothing stored, the ledger says failed.
  const thrown = await quiet(() => ed.produceBookEdition({ brokerageId: B1, bookId: BOOK1, actorUserId: U_A1, actorUserType: "agent", pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: false }, { client: m, render: async () => { throw new Error("renderer crashed") } }))
  const garbage = await quiet(() => ed.produceBookEdition({ brokerageId: B1, bookId: BOOK1, actorUserId: U_A1, actorUserType: "agent", pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: false }, { client: m, render: async () => ({ bytes: new Uint8Array([60, 104, 116, 109, 108, 62]), pageCount: 12, sha256: "x", byteSize: 6, pageSize: { name: "letter", width: 612, height: 792 }, fontsEmbedded: true, toc: [], producer: "p", producerVersion: "1", imageCredits: [] }) }))
  const failedRows = ledger(m, "marketing.artifact.produce").filter((l) => l.status === "failed")
  check("W157-07 NEG · a render that throws and a render whose bytes are not a PDF both stay render_failed — no row, no upload, nothing approvable; the ledger records both failures",
    !thrown.ok && thrown.state === "render_failed" && !garbage.ok && garbage.state === "render_failed" && /did not verify/.test(garbage.error) && docs(m).length === 0 && G.__D.uploads.length === 0 && failedRows.length === 2, { thrown, garbage, failed: failedRows.length })

  // An unlicensed photo is refused; a photo with a recorded right prints with its credit.
  const QR = (await import("qrcode")).default as any
  const png = new Uint8Array(await QR.toBuffer("photo", { type: "png", width: 120 }))
  const brand = { brokerageName: "Harbor Realty", agentName: "Dana Reyes" }
  const base = { title: "Rights test", brand, pageSize: "letter", edition: { version: 1, dateLabel: "label", copyrightYear: 2000 }, disclaimers: ["d"], attributions: [] }
  let refused: string | null = null
  try { await pdf.renderBookPdf({ ...base, chapters: [{ heading: "One", body: "Text.", images: [{ bytes: png, kind: "png", caption: "Front porch", rights: null }] }] }) } catch (e) { refused = (e as Error).message }
  let licensed: any = null
  try { licensed = await pdf.renderBookPdf({ ...base, chapters: [{ heading: "One", body: "Text.", images: [{ bytes: png, kind: "png", caption: "Front porch", rights: { basis: "owned", holder: "Dana Reyes", credit: "Photo © Dana Reyes" } }] }] }) } catch (e) { licensed = { error: (e as Error).message } }
  const licensedText = licensed?.bytes ? (await pageTexts(licensed.bytes)).join("\n") : ""
  const viaProducer = await quiet(() => pr.produceArtifact({ brokerageId: B1, kind: "book_edition", title: "x", source: { table: "book_projects", id: BOOK1 }, privacyClass: "public_marketing", principalUserId: U_A1, principalAgentId: AG_A1, preparedBy: U_A1, purpose: "guide", audience: "a", rights: { sources: [] }, render: () => pdf.renderBookPdf({ ...base, chapters: [{ heading: "One", body: "Text.", images: [{ bytes: png, kind: "png", caption: "MLS photo", rights: { basis: "scraped", holder: "someone" } }] }] }) }, { client: m }))
  check("UNLICENSED PHOTO · an image with no recorded right is refused (the render fails with the reason); a bogus basis is refused through the producer (render_failed, no row)",
    !!refused && /Unlicensed image refused/.test(refused) && !viaProducer.ok && viaProducer.state === "render_failed" && /unrecognized rights basis/.test(viaProducer.error) && docs(m).length === 0, { refused, viaProducer })
  check("POSITIVE CONTROL · an image with a recorded right (owned, holder named) prints, and its credit appears in the text", !!licensed?.bytes && /Photo © Dana Reyes/.test(licensedText), licensed?.error ?? licensedText.slice(0, 200))

  // Version 1 → approve → regenerate ONE chapter (the real reviseBookChapter) → others stay approved → v2 needs its own approval.
  const v1 = await quiet(() => ed.produceBookEdition({ brokerageId: B1, bookId: BOOK1, actorUserId: U_A1, actorUserType: "agent", pageSize: "trade_6x9", purpose: "guide", audience: "buyers", includeQr: false }, { client: m }))
  const v1again = await quiet(() => ed.produceBookEdition({ brokerageId: B1, bookId: BOOK1, actorUserId: U_A1, actorUserType: "agent", pageSize: "trade_6x9", purpose: "guide", audience: "buyers", includeQr: false }, { client: m }))
  check("IDEMPOTENT · asking again with nothing changed returns the same edition (no second render, no second upload)", v1.ok && v1again.ok && v1again.reused && v1again.documentId === v1.documentId && G.__D.uploads.filter((x: any) => /\.pdf$/.test(x.path)).length === 1, { v1: v1.ok, again: v1again })
  if (!v1.ok) return
  const ap1 = await quiet(() => pr.approveArtifact({ brokerageId: B1, documentId: v1.documentId, approverUserId: U_A1, approverUserType: "agent", expectSha256: v1.record.sha256 }, { client: m }))
  const revised = chapterBody(5, 300).replace("Start by writing", "Begin by listing")
  const rev = await quiet(() => creator.reviseBookChapter({ brokerageId: B1, bookId: BOOK1, chapter: 3, body: revised, actorUserId: U_A1 }, { client: m }))
  const proj = (m.tables.book_projects ?? []).find((b) => b.id === BOOK1)!.project
  const ready = ed.bookEditionReadiness(proj)
  check("REGENERATE ONE CHAPTER · after the real reviseBookChapter on chapter 3, chapters 1,2,4,5 are still approved and current; chapter 3 keeps its approved text and reads 'newer draft not approved'",
    ap1.ok && rev.success && ready.ready && ready.newerDrafts.join() === "3" && ready.chapters.filter((c: any) => c.chapter !== 3).every((c: any) => c.approved && c.currentMatchesApproved), { ap1: ap1.ok, rev: rev.error, ready })
  const stillV1 = await quiet(() => ed.produceBookEdition({ brokerageId: B1, bookId: BOOK1, actorUserId: U_A1, actorUserType: "agent", pageSize: "trade_6x9", purpose: "guide", audience: "buyers", includeQr: false }, { client: m }))
  check("THE EDITION PRINTS APPROVED VERSIONS ONLY · with chapter 3's new draft unapproved, the edition is still v1 (the approved text) — not re-rendered from the draft", stillV1.ok && stillV1.documentId === v1.documentId && stillV1.reused, stillV1)
  const ap3 = await as(U_A1, () => actions.approveBookChapterAction(BOOK1, 3))
  const v2 = await quiet(() => ed.produceBookEdition({ brokerageId: B1, bookId: BOOK1, actorUserId: U_A1, actorUserType: "agent", pageSize: "trade_6x9", purpose: "guide", audience: "buyers", includeQr: false }, { client: m }))
  const v2text = v2.ok ? (await pageTexts(storedBytes(v2.record.storage.ref)!)).join("\n") : ""
  const v1row = docs(m, "book_edition").find((r) => r.id === v1.documentId)
  const digests = (r: any) => (r.detail.chapter_versions as any[]).map((c) => `${c.chapter}:${c.version}:${c.digest.slice(0, 8)}`)
  check("VERSION 2 · re-approving chapter 3 (v2) and asking again renders v2 FROM THE SNAPSHOTS: the revised text prints, chapters 1,2,4,5 keep v1 and their digests",
    ap3.success && ap3.version === 2 && v2.ok && v2.record.version === 2 && /Begin by listing/.test(v2text) && digests(v2.record).filter((d: string) => !d.startsWith("3:")).join() === digests(v1.record).filter((d: string) => !d.startsWith("3:")).join(), { ap3, v2: v2.ok ? digests(v2.record) : v2 })
  if (!v2.ok) return
  const st2 = pr.artifactStateOf(v2.record)
  const oldApproval = await quiet(() => pr.approveArtifact({ brokerageId: B1, documentId: v2.documentId, approverUserId: U_A1, approverUserType: "agent", expectSha256: v1.record.sha256 }, { client: m }))
  const deliverOld = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: v1.documentId, channel: "email", receipt: "msg-1", recipient: `contact:${CONTACT1}`, actorUserId: U_A1, door: "guard" }, { client: m }))
  const deliverNew = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: v2.documentId, channel: "email", receipt: "msg-2", recipient: `contact:${CONTACT1}`, actorUserId: U_A1, door: "guard" }, { client: m }))
  check("W157-07 / VERSION EDIT STALES APPROVAL · v2 is rendered_verified (v1's approval does not cover it); approving v2 with v1's checksum is refused; v1 is superseded and cannot be delivered; v2 cannot be delivered unapproved",
    st2.state === "rendered_verified" && !oldApproval.ok && !!v1row?.metadata?.artifact?.superseded_by && !deliverOld.ok && /newer version/.test(deliverOld.error) && !deliverNew.ok && /rendered_verified/.test(deliverNew.error), { st2, oldApproval, deliverOld, deliverNew })
  const staleRec = { ...v2.record, approval: { ...v1.record.approval, by: U_A1, at: RUN_ISO, sha256: v1.record.sha256, version: 1, basis: "x" } }
  check("PURE · an approval recorded on different bytes reads as STALE, never approved (artifactStateOf)", pr.artifactStateOf(staleRec).state === "rendered_verified" && pr.artifactStateOf(staleRec).staleApproval === true)
}

// ═══ §B — W157-08 THE PRESENTATION ═══════════════════════════════════════════════════════════════════════════════════════
async function sectionB() {
  section("§B · W157-08 a listing deck PDF exists with true numbers and pages — NEG: invented CMA, a brochure renamed presentation, another tenant, a public channel")
  const actions = await load("app/actions/artifact-pdf-actions.ts")
  const pr = await load("lib/documents/artifact-producer.ts")
  const m = world()
  const made = await as(U_A1, () => actions.createListingPresentationPdfAction({ presentationId: PRES1, pageSize: "slide_16x9" }))
  const row = docs(m, "presentation_deck")[0]
  const rec = row?.metadata?.artifact
  const bytes = row ? storedBytes(row.blob_url) : null
  check("W157-08 POSITIVE · the stored deck becomes ONE presentation_deck file (private_client, the seller's contact on the row), rendered and verified", made.success && made.state === "rendered_verified" && !!bytes && rec?.privacy_class === "private_client" && row.contact_id === CONTACT1, made)
  if (!bytes || !rec) return
  const pages = await pageTexts(bytes)
  const sizes = await pageSizes(bytes)
  // WAVE 159 (Y1A, owner addendum 2026-12-09 §1B — the FULL deck): every stored slide still prints, in order; the chapters the stored
  // deck lacks (the local market, comparable sales) are added in their place as MARKED discussion items, never invented.
  // WAVE 159 (ZD2, P5 net-sheet provenance): the net sheet is followed by HOW its figures were made (lib/offers/net-sheet-calc.ts
  // netSheetProvenance — version, assumptions, dates, the fees the agent confirms), so the deck carries one more page in that place.
  const titles = ["Pricing Your Home", "Estimated Value Range", "Your local market", "Comparable sales", "Net to You at 3 Price Points", "How these figures were made", "Marketing Plan", "Required Forms", "Timeline", "Your agent", "Disclosures"]
  const isDeck = (pg: string[], sz: Array<{ w: number; h: number }>, want: string[]) => sz.length >= want.length && sz.every((s) => s.w > s.h) && want.every((t, i) => (pg[i] ?? "").split("\n")[0].includes(t.slice(0, 20)))
  check(`SLIDES · ${sizes.length} landscape 16:9 pages, one per stored slide in order (the two stored title slides are ONE cover), then the agent and disclosures slides; the record's page count matches`, isDeck(pages, sizes, titles) && sizes.every((s) => s.w === 960 && s.h === 540) && rec.page_count === sizes.length && rec.toc.length === titles.length, { first: pages.map((p) => p.split("\n")[0]), sizes: sizes[0] })
  const cp = await load("lib/documents/client-pdf.ts")
  const leave = await cp.renderClientPdf(cp.cmaPdfSpec({ propertyAddress: "12 Oak Street, Pace, FL", valueLow: 410000, valueMid: 432500, valueHigh: 455000 }, { brokerageName: "Harbor Realty" }, "November 12, 2026"))
  check("W157-08 NEG · the CMA leave-behind the builder files as 'listing_presentation' (a portrait brochure) FAILS the same slide-deck test — a brochure is not a presentation", !isDeck(await pageTexts(leave), await pageSizes(leave), titles))
  const all = pages.join("\n")
  const money = (n: number) => `$${Math.round(n).toLocaleString("en-US")}`
  const allowed = new Set([410000, 432500, 455000, ...NET.flatMap((r) => [r.listPrice, r.estimatedCommission, r.estimatedClosingCosts, r.estimatedSellerProceeds])].map(money))
  const printed = [...new Set(all.match(/\$[\d,]+/g) ?? [])]
  check(`TRUE NUMBERS · the exact CMA range and all 12 net-sheet figures print, and EVERY dollar figure in the PDF (${printed.length}) is one of the record's`, [...allowed].every((f) => all.includes(f)) && printed.every((f) => allowed.has(f)), { missing: [...allowed].filter((f) => !all.includes(f)), extra: printed.filter((f) => !allowed.has(f)) })
  check("EXACT KNOWN DATES + AUDIENCE + SPEAKER · 'Prepared November 12, 2026' (the row's built_at) on every slide, the appointment date and 'Prepared for Jane Seller' on the cover, the agent's name/licence/phone on the contact slide",
    pages.every((p) => p.includes("Prepared November 12, 2026")) && pages[0].includes("Appointment November 14, 2026") && pages[0].includes("Prepared for Jane Seller") && /Dana Reyes[\s\S]*License #SL0012345 \(FL\)[\s\S]*555-0100/.test(pages[titles.indexOf("Your agent")]), pages[0])
  check("CHARTS · the value-range slide draws its range chart labels (low / Target mid / high) and the net-sheet slide its proceeds bars, from the same figures", /Target \$432,500/.test(pages[1]) && (pages[titles.indexOf("Net to You at 3 Price Points")] ?? "").includes("Estimated net proceeds by scenario"))
  check("UNLICENSED PHOTO · the stored Street View cover is NOT printed (no image in the file) and its omission is recorded in the artifact's rights", rec.rights.refused.some((r: string) => /cover photo/.test(r)) && !/\/Subtype\s*\/Image/.test(Buffer.from(bytes).toString("latin1")), rec.rights)
  const fonts = await fontEmbedding(bytes)
  check("FONTS · every font in the deck is embedded", fonts.fonts > 0 && fonts.embedded === fonts.fonts, fonts)

  // NEG — a deck whose value range disagrees with the recorded CMA is refused, nothing stored.
  const uploads0 = G.__D.uploads.length
  const bad = await as(U_A1, () => actions.createListingPresentationPdfAction({ presentationId: PRES_BAD, pageSize: "slide_16x9" }))
  check("W157-08 NEG · INVENTED CMA: a stored deck whose value range ($401,000) differs from the recorded CMA ($410,000) is refused — no file, no upload", !bad.success && /does not match the presentation's recorded CMA/.test(bad.error ?? "") && docs(m, "presentation_deck").length === 1 && G.__D.uploads.length === uploads0, bad)

  // NEG — another tenant cannot make it, read it, approve it; a non-principal agent cannot make it either.
  const xMake = await as(U_X, () => actions.createListingPresentationPdfAction({ presentationId: PRES1, pageSize: "slide_16x9" }))
  const xList = await as(U_X, () => actions.getArtifactStudioAction())
  const xApprove = await as(U_X, () => actions.approveArtifactAction({ documentId: row.id, sha256: rec.sha256 }))
  const a2Make = await as(U_A2, () => actions.createListingPresentationPdfAction({ presentationId: PRES1, pageSize: "slide_16x9" }))
  const a2List = await as(U_A2, () => actions.getArtifactStudioAction())
  check("NEG · ANOTHER TENANT cannot make, list or approve it (not in your workspace / 0 artifacts / refused)", !xMake.success && /not in your workspace/.test(xMake.error ?? "") && xList.success && xList.artifacts.length === 0 && !xApprove.success, { xMake, xList: xList.artifacts?.length, xApprove })
  check("NEG · another agent of the SAME brokerage cannot make the principal's private deck and does not see it on their shelf", !a2Make.success && a2List.success && a2List.artifacts.length === 0, { a2Make, a2: a2List.artifacts?.length })
  const brList = await as(U_BR, () => actions.getArtifactStudioAction())
  check("POSITIVE CONTROL · the brokerage's broker (admin roster) sees it", brList.success && brList.artifacts.some((a: any) => a.documentId === row.id), brList.error)

  // NEG — a private CMA deck never goes to a public lead magnet; never to a public bucket.
  const ap = await as(U_A1, () => actions.approveArtifactAction({ documentId: row.id, sha256: rec.sha256 }))
  const toMagnet = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: row.id, channel: "lead_magnet", receipt: "form-1", recipient: "lead:x", actorUserId: U_A1, door: "guard" }, { client: m }))
  const toEmail = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: row.id, channel: "email", receipt: "provider-msg-77", recipient: `contact:${CONTACT1}`, actorUserId: U_A1, door: "guard" }, { client: m }))
  const buckets = await load("lib/storage/document-buckets.ts")
  const privatePaths = G.__D.uploads.filter((x: any) => x.path.includes("presentation_deck"))
  check("NEG · PRIVATE CMA ≠ PUBLIC LEAD MAGNET: the approved private deck is refused on the lead-magnet channel; every private upload sits in a document-class bucket, none in PUBLIC_MEDIA_BUCKETS; approval did NOT promote it to any book",
    ap.success && ap.promoted === null && !toMagnet.ok && /never goes to a public/.test(toMagnet.error) && privatePaths.length === 1 && privatePaths.every((x: any) => buckets.isDocumentClassBucket(x.bucket) && !(x.bucket in buckets.PUBLIC_MEDIA_BUCKETS)), { ap, toMagnet, buckets: privatePaths.map((x: any) => x.bucket) })
  check("POSITIVE · the same approved deck IS delivered by email with the provider's receipt → delivered", toEmail.ok && pr.artifactStateOf(toEmail.record).state === "delivered", toEmail)

  // Educational / consultation deck: the agent's own outline; the fair-housing gate runs before anything renders.
  const clean = await as(U_A1, () => actions.createEducationalDeckAction({ title: "Your buyer consultation", purpose: "buyer_consultation", audience: "buyers at a consultation", pageSize: "letter_landscape", slides: [{ title: "How we search together", points: ["What you need the home to do", "How tours are planned"] }, { title: "The steps to an offer", points: ["Pre-approval with a lender you choose"] }] }))
  const steer = await as(U_A1, () => actions.createEducationalDeckAction({ title: "Neighborhood tour", purpose: "buyer_education", audience: "buyers", pageSize: "slide_16x9", slides: [{ title: "Why this area", points: ["Perfect for families", "A safe neighborhood"] }] }))
  const eduRow = docs(m, "presentation_deck").find((r) => r.metadata?.artifact?.purpose === "buyer_consultation")
  const eduPages = eduRow ? await pageTexts(storedBytes(eduRow.blob_url)!) : []
  check("EDUCATIONAL DECK · a consultation outline renders as landscape slides (public_marketing), with the agent's words verbatim", clean.success && eduRow?.metadata?.artifact?.privacy_class === "public_marketing" && eduPages.some((p) => p.includes("How we search together")), clean)
  check("NEG · FAIR HOUSING: a steering educational deck is refused by the existing gate before any render (no row)", !steer.success && /Fair-housing review/.test(steer.error ?? "") && docs(m, "presentation_deck").every((r) => r.metadata?.artifact?.title !== "Neighborhood tour"), steer)
}

// ═══ §C — W157-09 THE PUBLIC BOOK'S QR ═══════════════════════════════════════════════════════════════════════════════════
async function sectionC() {
  section("§C · W157-09 a public book includes a tenant-unique QR with a valid destination — NEG: no live destination, a code shared across tenants")
  const actions = await load("app/actions/artifact-pdf-actions.ts")
  const m = world()
  for (let c = 1; c <= HEADINGS.length; c++) { await as(U_A1, () => actions.approveBookChapterAction(BOOK1, c)); await as(U_X, () => actions.approveBookChapterAction(BOOK2, c)) }
  // NEG first: an unpublished lead magnet is no live destination.
  m.tables.lead_capture_forms.find((f) => f.id === FORM1)!.is_active = false
  const dead = await as(U_A1, () => actions.createBookEditionAction({ bookId: BOOK1, pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: true }))
  check("W157-09 NEG · no live destination (the book's lead magnet is unpublished) → refused, NO code minted, no file", !dead.success && /publish the book's lead magnet/.test(dead.error ?? "") && m.tables.qr_codes.length === 0 && docs(m).length === 0, dead)
  m.tables.lead_capture_forms.find((f) => f.id === FORM1)!.is_active = true
  const b1 = await as(U_A1, () => actions.createBookEditionAction({ bookId: BOOK1, pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: true }))
  const b2 = await as(U_X, () => actions.createBookEditionAction({ bookId: BOOK2, pageSize: "a4", purpose: "guide", audience: "buyers", includeQr: true }))
  const r1 = docs(m, "book_edition").find((r) => r.brokerage_id === B1), r2 = docs(m, "book_edition").find((r) => r.brokerage_id === B2)
  const q1 = m.tables.qr_codes.find((q) => q.brokerage_id === B1), q2 = m.tables.qr_codes.find((q) => q.brokerage_id === B2)
  check("W157-09 POSITIVE · each tenant's book edition mints its OWN tracked code through the one minter (qr_codes: one per tenant, own brokerage_id, label naming the book)",
    b1.success && b2.success && m.tables.qr_codes.length === 2 && !!q1 && !!q2 && String(q1.label).includes(BOOK1) && String(q2.label).includes(BOOK2), { b1, b2, qr: m.tables.qr_codes.map((q) => ({ b: q.brokerage_id, label: q.label })) })
  if (!r1 || !r2 || !q1 || !q2) return
  check("NEG · TENANT-UNIQUE: the two codes share no slug and no row; each record's QR names its own tenant's code", q1.slug !== q2.slug && q1.id !== q2.id && r1.metadata.artifact.qr.qr_code_id === q1.id && r2.metadata.artifact.qr.qr_code_id === q2.id)
  check("VALID DESTINATION · each code's target is ITS tenant's published lead-magnet landing (/lm/<slug>) and that form is active in the same tenant",
    q1.target_url === `${ORIGIN}/lm/calm-buyers-guide` && q2.target_url === `${ORIGIN}/lm/summit-buyer-basics` && m.tables.lead_capture_forms.every((f) => f.is_active === true), { t1: q1.target_url, t2: q2.target_url })
  const bytes1 = storedBytes(r1.blob_url)!
  const pages1 = await pageTexts(bytes1)
  const qrPage = r1.metadata.artifact.toc.find((t: any) => t.title === "Your next step").page - 1
  const scanUrl = `${ORIGIN}/api/qr/scan?slug=${q1.slug}`
  const drawn = await qrMatrixOnPage(bytes1, qrPage)
  const expect = qrExpected(scanUrl)
  const same = (a: boolean[][] | null, b: boolean[][]) => !!a && a.length === b.length && a.every((row, i) => row.every((v, j) => v === b[i][j]))
  check(`DECODED · the QR drawn on page ${qrPage + 1} is, module for module, the code for ${scanUrl.replace(ORIGIN, "")} (the tracked row's own slug)`, same(drawn, expect), { drawn: drawn?.length, expected: expect.length })
  check("POSITIVE CONTROL · the same matrix does NOT match the OTHER tenant's scan URL", !same(drawn, qrExpected(`${ORIGIN}/api/qr/scan?slug=${q2.slug}`)))
  const uris = await linkUris(bytes1, qrPage)
  check("ACTIVE · the printed scan URL is the tracked one, and the digital copy carries a tappable link annotation to it", pages1[qrPage].includes(scanUrl) && uris.includes(scanUrl), { uris, page: pages1[qrPage].slice(0, 200) })
  check("PUBLIC BOOK CARRIES NO PRIVATE DEAL DATA · the public edition's text names no seller, no contact and no CMA figure", !/Jane Seller|\$4\d\d,\d{3}/.test(pages1.join("\n")))
}

// ═══ §D — delegated preparation, revoked → held ══════════════════════════════════════════════════════════════════════════
async function sectionD() {
  section("§D · ONE SCOPE RESOLVER: grants written by 157B's grantAgentDelegation, decided by resolveAgentMarketingGrant — prepare yes, approve never, send separate, revoked → HELD")
  const actions = await load("app/actions/artifact-pdf-actions.ts")
  const pr = await load("lib/documents/artifact-producer.ts")
  const dw = await load("lib/marketing/agent-delegated-work.ts")
  const aa = await load("lib/kernel/approval-authority.ts")
  const m = world()
  check("157B's grant vocabulary admits the two printed kinds (book, presentation) beside the marketing_assets kinds", ["book", "presentation"].every((k) => (aa.AGENT_GRANT_KINDS as string[]).includes(k)) && !(aa.AGENT_GRANT_ARTIFACT_KINDS as string[]).includes("book"), aa.AGENT_GRANT_KINDS)
  // Dana (the principal) grants her office helper — through 157B's OWN grant function, never a hand-built JSON.
  const g = await quiet(() => dw.grantAgentDelegation(m, { userId: U_A1, brokerageId: B1, userType: "agent" }, { staffUserId: U_D, principalUserId: U_A1 }))
  const stored = (m.tables.organization_members.find((x) => x.id === MEM_D)?.permissions?.marketing_agent_grants ?? [])[0]
  check("SETUP · 157B's grantAgentDelegation writes the grant (default kinds include book + presentation; ops are authoring only)", g.success && !!stored && stored.kinds.includes("book") && stored.kinds.includes("presentation") && !stored.ops.includes("send"), { g, stored })
  for (let c = 1; c <= HEADINGS.length; c++) await as(U_A1, () => actions.approveBookChapterAction(BOOK1, c))
  const helperChapter = await as(U_D, () => actions.approveBookChapterAction(BOOK1, 1))
  check("NEG · the helper's grant does NOT let them approve a chapter (a grant never confers approval)", !helperChapter.success && /approv/i.test(helperChapter.error ?? ""), helperChapter)
  const book = await as(U_D, () => actions.createBookEditionAction({ bookId: BOOK1, pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: false }))
  const row = docs(m, "book_edition").find((r) => r.metadata?.artifact?.prepared_by === U_D)
  const del = row?.metadata?.artifact?.delegation
  check("POSITIVE · the helper with a grant for Dana prepares DANA's book: principal Dana, preparer the helper, grant reference + version recorded on the artifact",
    book.success && row?.metadata?.artifact?.principal_user_id === U_A1 && del?.grant_id === stored?.grant_id && del?.preparer_user_id === U_D && del?.version === 1, { book, del })
  const slides = [{ title: "What to expect", points: ["We meet, listen, and plan the search together"] }]
  const forSam = await as(U_D, () => actions.createEducationalDeckAction({ title: "For Sam", purpose: "buyer_consultation", audience: "buyers", pageSize: "slide_16x9", principalUserId: U_A2, slides }))
  check("NEG · the same helper for agent B (Sam, no grant) is refused by the resolver — rights do not flow to every agent", !forSam.success && /no delegated marketing grant/.test(forSam.error ?? ""), forSam)
  const wide = await as(U_D2, () => actions.createEducationalDeckAction({ title: "Wide grant", purpose: "buyer_consultation", audience: "buyers", pageSize: "slide_16x9", principalUserId: U_A1, slides }))
  check("NEG · a brokerage-wide marketing delegation (wave 155 rail) does not let someone prepare one agent's piece", !wide.success, wide)
  if (!row) return
  const sha = row.metadata.artifact.sha256
  const selfApprove = await as(U_D, () => actions.approveArtifactAction({ documentId: row.id, sha256: sha }))
  check("NEG · THE PREPARER NEVER APPROVES their own piece prepared for the agent", !selfApprove.success && /never the preparer/.test(selfApprove.error ?? ""), selfApprove)
  // REVOKE through 157B's own door → the draft is HELD at approval.
  const rv = await quiet(() => dw.revokeAgentDelegation(m, { userId: U_A1, brokerageId: B1, userType: "agent" }, { staffUserId: U_D, grantId: stored.grant_id, reason: "proof" }))
  const held = await as(U_A1, () => actions.approveArtifactAction({ documentId: row.id, sha256: sha }))
  check("REVOKED GRANT → HELD AT APPROVAL: 157B's revokeAgentDelegation, then Dana's approval is refused held:true with the resolver's reason; nothing written",
    rv.success && held.success === false && held.held === true && /revoked/.test(held.error ?? "") && docs(m, "book_edition").find((r) => r.id === row.id)?.metadata?.artifact?.approval === null, { rv, held })
  // A FRESH grant does not adopt the old draft (pinned to the grant it was prepared under).
  const g2 = await quiet(() => dw.grantAgentDelegation(m, { userId: U_A1, brokerageId: B1, userType: "agent" }, { staffUserId: U_D, principalUserId: U_A1 }))
  const stillHeld = await as(U_A1, () => actions.approveArtifactAction({ documentId: row.id, sha256: sha }))
  check("a NEW grant does not silently adopt the old draft — still HELD (re-checked against the grant it was prepared under)", g2.success && stillHeld.held === true, stillHeld)
  // Delivery: the old draft is held at delivery too; a fresh draft under the new grant is approved by Dana, then SEND is separate.
  const helperBook2 = await as(U_D, () => actions.createEducationalDeckAction({ title: "Consultation for Dana", purpose: "buyer_consultation", audience: "buyers", pageSize: "slide_16x9", principalUserId: U_A1, slides }))
  const row2 = docs(m, "presentation_deck").find((r) => r.metadata?.artifact?.prepared_by === U_D)
  const ap2 = row2 ? await as(U_A1, () => actions.approveArtifactAction({ documentId: row2.id, sha256: row2.metadata.artifact.sha256 })) : null
  const helperSend = row2 ? await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: row2.id, channel: "email", receipt: "provider-1", recipient: "lead:1", actorUserId: U_D, actorUserType: "tc", door: "guard" }, { client: m })) : null
  const danaSend = row2 ? await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: row2.id, channel: "email", receipt: "provider-1", recipient: "lead:1", actorUserId: U_A1, actorUserType: "agent", door: "guard" }, { client: m })) : null
  check("SEND IS DISTINCT FROM PREPARE · the helper (grant without 'send') cannot record a send of the approved piece; Dana can", helperBook2.success && !!ap2?.success && !!helperSend && !helperSend.ok && /send/.test(helperSend.error) && !!danaSend?.ok, { helperBook2, ap2, helperSend, danaSend })
  const lastGrant = (m.tables.organization_members.find((x) => x.id === MEM_D)?.permissions?.marketing_agent_grants ?? []).find((x: any) => !x.revoked_at)
  await quiet(() => dw.revokeAgentDelegation(m, { userId: U_A1, brokerageId: B1, userType: "agent" }, { staffUserId: U_D, grantId: lastGrant?.grant_id, reason: "proof 2" }))
  const heldDelivery = row2 ? await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: row2.id, channel: "email", receipt: "provider-2", recipient: "lead:2", actorUserId: U_A1, actorUserType: "agent", door: "guard" }, { client: m })) : null
  check("REVOKED GRANT → HELD AT DELIVERY: after the grant it was prepared under is revoked, even Dana's send of the helper's approved piece is held", !!heldDelivery && !heldDelivery.ok && heldDelivery.held === true, heldDelivery)
}


// ═══ §F — the print font ships with the function that renders ════════════════════════════════════════════════════════════
async function sectionF() {
  section("§F · the print font is a first-party file with a known licence, readable from the repository root AND traced into the rendering function")
  const ap = await load("lib/documents/artifact-pdf.ts")
  const fontPath: string = ap.PRINT_FONT_PATH, licPath: typeof PRINT_FONT_LICENSE_PATH = ap.PRINT_FONT_LICENSE_PATH
  check(`the producer's font path (${fontPath}) resolves from the repository root, beside its licence (${licPath}: SIL Open Font License)`, existsSync(join(ROOT, fontPath)) && /SIL OPEN FONT LICENSE/i.test(raw(licPath)), { fontPath, licPath })
  const ttf = await ap.loadPrintFont(ROOT)
  const face = ttf ? ap.readTrueTypeFace(ttf) : null
  check("the WOFF2 decodes in process to an embeddable TrueType program (head/hhea/hmtx/cmap read; 'A' and '0' have glyphs)", !!face && face.advance1000(0x41) > 0 && face.advance1000(0x30) > 0, { bytes: ttf?.length })
  const w2 = await load("lib/documents/woff2-to-ttf.ts")
  const whole = new Uint8Array(readFileSync(join(ROOT, fontPath))); const bad = whole.slice(0, Math.floor(whole.length / 2))
  check("POSITIVE CONTROL · a corrupted WOFF2 is refused (null → 'screen edition', never a broken program embedded)", w2.woff2ToTtf(bad) === null || ap.readTrueTypeFace(w2.woff2ToTtf(bad)) === null)
  const missing = await ap.loadPrintFont(join(ROOT, "does-not-exist"))
  const screen = await ap.renderPresentationPdf({ title: "t", brand: { brokerageName: "Harbor Realty" }, pageSize: "slide_16x9", preparedDateLabel: "x", slides: [{ layout: "content", title: "One" }] }, { font: missing })
  check("HONEST LABEL · with the font genuinely missing the render still works and says fontsEmbedded:false", missing === null && screen.fontsEmbedded === false)
  // THE TRACING ENTRY — next.config.ts read through the TypeScript AST and matched the way Next matches it (picomatch, contains).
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
  const ROUTE = "/dashboard/marketing/studio" // the page whose server actions (app/actions/artifact-pdf-actions.ts) render
  const covered = (inc: Record<string, string[]>, file: string) => Object.entries(inc).filter(([k]) => picomatch(k, { dot: true, contains: true })(ROUTE)).flatMap(([, v]) => v.map((g) => g.replace(/^\.\//, ""))).some((g) => picomatch(g, { dot: true })(file))
  const cfg = raw("next.config.ts")
  const inc = includesOf(cfg)
  check(`TRACED · next.config.ts outputFileTracingIncludes ships ${fontPath} (and its licence) to ${ROUTE}`, covered(inc, fontPath) && covered(inc, licPath), Object.keys(inc))
  const removed = includesOf(cfg.replace(/"\/dashboard\/marketing\/studio":\s*\[[^\]]*\],?/, ""))
  check("POSITIVE CONTROL · the same check catches the entry being removed", !covered(removed, fontPath), Object.keys(removed))
  const servesStudio = /import\("\.\/components\/artifact-pdf-studio"\)/.test(stripComments(raw("app/dashboard/marketing/studio/marketing-studio-client.tsx"))) && existsSync(join(ROOT, "app/dashboard/marketing/studio/page.tsx"))
  check(`the rendering doors are reached from ${ROUTE} (the page that mounts the Create panel) — so that is the route the entry must name`, servesStudio)
}

// ═══ §G — a delivery is recorded by the door that delivers ══════════════════════════════════════════════════════════════
async function sectionG() {
  section("§G · W157-35 a delivery is recorded BY THE DOOR THAT DELIVERED, with its real receipt, once per version + recipient + channel — NEG: a draft is never delivered")
  const actions = await load("app/actions/artifact-pdf-actions.ts")
  const pr = await load("lib/documents/artifact-producer.ts")
  const sdu = await load("lib/storage/signed-doc-url.ts")
  const route = await load("app/api/documents/open/route.ts")
  const m = world()
  const U_C = u("a", 9)
  m.tables.users.push({ id: U_C, brokerage_id: B1, user_type: "contact", first_name: "Jane", last_name: "Seller", email: "jane@example.test", deleted_at: null, status: null })
  m.tables.contacts.find((c) => c.id === CONTACT1)!.contact_user_id = U_C
  const made = await as(U_A1, () => actions.createListingPresentationPdfAction({ presentationId: PRES1, pageSize: "slide_16x9" }))
  // WAVE 159 round Z (lane ZRA, C1) — THE RULE, not the old waypoint: the Create door makes the agent's private MEETING copy (it
  // prints the seller's net sheet and the value range), and that copy is never delivered to anyone outside the seats. This
  // section used to deliver it to the seller, which is the defect C1 closed. Deliveries are proven on the SELLER copy
  // (seller_distribution — no figure slide), produced by the same producer the meeting kit calls
  // (lib/listing-presentation/meeting-kit.ts), and the meeting copy is proven refused below.
  const pd = await load("lib/documents/presentation-deck.ts")
  const sellerMade = await quiet(() => pd.produceListingPresentationDeck({ brokerageId: B1, presentationId: PRES1, actorUserId: U_A1, actorUserType: "agent", pageSize: "slide_16x9", audience: "seller_distribution" }, { client: m }))
  const audienceOf = (r: any) => r?.metadata?.artifact?.detail?.deck_audience
  const meeting = docs(m, "presentation_deck").find((r) => audienceOf(r) === "agent_meeting")
  const row = docs(m, "presentation_deck").find((r) => audienceOf(r) === "seller_distribution")
  if (!made.success || !sellerMade?.ok || !row || !meeting) { check("setup: the meeting copy and the seller copy of one presentation exist", false, { made, sellerMade }); return }
  const open = async (seat: string | null, ref: string, g?: string) => { G.__D.seat = seat; try { return await quiet(() => route.GET(new Request(`${ORIGIN}/api/documents/open?ref=${encodeURIComponent(ref)}${g ? `&g=${encodeURIComponent(g)}` : ""}`))) } finally { G.__D.seat = null } }
  const deliveriesOf = () => docs(m, "presentation_deck").find((r) => r.id === row.id)?.metadata?.artifact?.deliveries ?? []
  // NEG — before approval: the seller's portal open of the DRAFT is refused and nothing is delivered; an email naming it records nothing.
  const draftOpen = await open(U_C, row.blob_url)
  const draftBody = await quiet(() => pr.recordArtifactDeliveriesInSentBody(m, { brokerageId: B1, body: `Your deck: ${ORIGIN}/api/documents/open?ref=${encodeURIComponent(row.blob_url)}`, channel: "email", recipient: `contact:${CONTACT1}`, providerMessageId: "msg-draft", actorUserId: U_A1, door: "guard" }))
  check("W157-35 NEG · a DRAFT is never delivered: the seller's portal open of the unapproved deck is refused (404) and an email that links it records nothing", draftOpen.status === 404 && draftBody.recorded === 0 && deliveriesOf().length === 0, { status: draftOpen.status, draftBody })
  const staff = await open(U_A1, row.blob_url)
  check("NEG · the agent's own preview opens the draft (302) and is NOT a delivery", staff.status === 302 && deliveriesOf().length === 0, staff.status)
  await as(U_A1, () => actions.approveArtifactAction({ documentId: row.id, sha256: row.metadata.artifact.sha256 }))
  // PORTAL — the signed document door: the seller (contact seat) opens it; that read is the receipt. Twice → one delivery.
  const o1 = await open(U_C, row.blob_url)
  const o2 = await open(U_C, row.blob_url)
  const portal = deliveriesOf().filter((d: any) => d.channel === "portal")
  check("PORTAL DOOR · the seller opening the APPROVED deck through /api/documents/open records ONE delivery (channel portal, receipt = the door read, recipient = the contact); a second open adds none",
    o1.status === 302 && o2.status === 302 && portal.length === 1 && /^document_door:portal_session:/.test(portal[0].receipt) && portal[0].recipient === `contact:${CONTACT1}` && portal[0].door === "document_door", portal)
  // EMAIL LINK — the sender upgrades the link with a contact-pinned share grant; the recipient opens it with no session.
  const sealer = { seal: (await load("lib/security/secret-crypto.ts")).encryptSecret, open: (await load("lib/security/secret-crypto.ts")).decryptSecret, isSealed: (await load("lib/security/secret-crypto.ts")).isEncrypted }
  const toSeller = await sdu.grantDoorLinksInText(m, `See ${row.blob_url}`, { brokerageId: B1, recipientContactId: CONTACT1, sealer, origin: ORIGIN })
  const toStranger = await sdu.grantDoorLinksInText(m, `See ${row.blob_url}`, { brokerageId: B1, recipientContactId: u("1", 9), sealer, origin: ORIGIN })
  check("SHARE GRANT · a client deck is granted ONLY to the contact it is addressed to (another recipient gets the sign-in door, no grant)", toSeller.ok && toSeller.granted === 1 && toStranger.ok && toStranger.granted === 0, { s: toSeller.ok && toSeller.granted, x: toStranger.ok && toStranger.granted })
  const gParam = toSeller.ok ? new URL(toSeller.text.split(" ")[1]).searchParams.get("g") : null
  const viaLink = await open(null, row.blob_url, gParam ?? undefined)
  const email = deliveriesOf().filter((d: any) => d.channel === "email")
  check("EMAIL LINK · the seller opening the emailed share link (no session) is a 302 and records ONE email delivery whose receipt is the door read", viaLink.status === 302 && email.length === 1 && /^document_door:share_grant:/.test(email[0].receipt), { status: viaLink.status, email })
  // C1 (wave 159 round Z, lane ZRA): the MEETING copy, approved too, is never delivered — no portal open, no grant.
  await as(U_A1, () => actions.approveArtifactAction({ documentId: meeting.id, sha256: meeting.metadata.artifact.sha256 }))
  const meetingApproved = docs(m, "presentation_deck").find((r) => r.id === meeting.id)?.metadata?.artifact?.approval?.sha256 === meeting.metadata.artifact.sha256
  const meetingOpen = await open(U_C, meeting.blob_url)
  const meetingGrant = await sdu.grantDoorLinksInText(m, `See ${meeting.blob_url}`, { brokerageId: B1, recipientContactId: CONTACT1, sealer, origin: ORIGIN })
  const meetingDeliveries = docs(m, "presentation_deck").find((r) => r.id === meeting.id)?.metadata?.artifact?.deliveries ?? []
  check("C1 NEG · the agent's private MEETING copy (net sheet + value range), even APPROVED, is never delivered: the seller's portal open is refused (404), an email that links it gets no share grant, and nothing is recorded",
    meetingApproved && meetingOpen.status === 404 && meetingGrant.ok && meetingGrant.granted === 0 && meetingDeliveries.length === 0, { approved: meetingApproved, status: meetingOpen.status, granted: meetingGrant.ok && meetingGrant.granted, deliveries: meetingDeliveries.length })
  // EMAIL SEND — the message door records with the PROVIDER'S message id (idempotent per version + recipient + channel).
  const sent1 = await quiet(() => pr.recordArtifactDeliveriesInSentBody(m, { brokerageId: B1, body: `Your deck: ${row.blob_url}`, channel: "email", recipient: "contact:other-recipient", providerMessageId: "sg-msg-123", actorUserId: U_A1, actorUserType: "agent", door: "email:guard" }))
  const sent2 = await quiet(() => pr.recordArtifactDeliveriesInSentBody(m, { brokerageId: B1, body: `Again: ${row.blob_url}`, channel: "email", recipient: "contact:other-recipient", providerMessageId: "sg-msg-124", actorUserId: U_A1, actorUserType: "agent", door: "email:guard" }))
  const byProvider = deliveriesOf().filter((d: any) => d.receipt === "sg-msg-123")
  check("EMAIL SEND · recordArtifactDeliveriesInSentBody records the linked artifact with the provider message id once; the same version to the same recipient on the same channel is not counted twice", sent1.recorded === 1 && sent2.recorded === 0 && byProvider.length === 1 && deliveriesOf().filter((d: any) => d.recipient === "contact:other-recipient").length === 1, { sent1, sent2 })
  // LOB — the mail step's call shape (no door mails an artifact today): the order id is the receipt.
  const mail = await quiet(() => pr.recordArtifactDelivery({ brokerageId: B1, documentId: row.id, channel: "direct_mail", receipt: "ltr_4868c3b754655f90", recipient: "address:12-oak", actorUserId: U_A1, actorUserType: "agent", door: "lob_letter" }, { client: m }))
  check("DIRECT MAIL · a mail order id records one direct_mail delivery", mail.ok && deliveriesOf().some((d: any) => d.channel === "direct_mail" && d.receipt === "ltr_4868c3b754655f90"), mail)
  const listed = (await as(U_A1, () => actions.getArtifactStudioAction())).artifacts?.find((a: any) => a.documentId === row.id)
  check("the shelf reads DELIVERED from those receipts only (portal + email link + email send + mail = 4)", listed?.state === "delivered" && listed?.deliveries === 4, listed && { state: listed.state, n: listed.deliveries })
}

// ═══ §H — edit without re-authoring ═════════════════════════════════════════════════════════════════════════════════════
async function sectionH() {
  section("§H · reorder / remove chapters and slides as a change to the stored structure → a NEW version, approval asked again")
  const actions = await load("app/actions/artifact-pdf-actions.ts")
  const pr = await load("lib/documents/artifact-producer.ts")
  const m = world()
  for (let c = 1; c <= HEADINGS.length; c++) await as(U_A1, () => actions.approveBookChapterAction(BOOK1, c))
  const v1 = await as(U_A1, () => actions.createBookEditionAction({ bookId: BOOK1, pageSize: "letter", purpose: "guide", audience: "buyers", includeQr: false }))
  const r1 = docs(m, "book_edition")[0]
  await as(U_A1, () => actions.approveArtifactAction({ documentId: r1.id, sha256: r1.metadata.artifact.sha256 }))
  const re = await as(U_A1, () => actions.restructureArtifactAction({ documentId: r1.id, order: [2, 1, 3, 4] }))
  const r2 = docs(m, "book_edition").find((r) => r.metadata?.artifact?.version === 2)
  const pages = r2 ? await pageTexts(storedBytes(r2.blob_url)!) : []
  const opener1 = pages.find((p) => p.includes("CHAPTER 1")) ?? ""
  check("BOOK · reorder (2,1,3,4) and remove chapter 5 → version 2: CHAPTER 1 now opens with the manuscript's chapter 2, chapter 5's heading is gone, the contents follow",
    v1.success && re.success && !!r2 && opener1.includes(HEADINGS[1]) && !pages.join("\n").includes(HEADINGS[4]) && r2.metadata.artifact.toc.filter((t: any) => /^Chapter/.test(t.title)).length === 4, { re, toc: r2?.metadata?.artifact?.toc?.map((t: any) => t.title) })
  check("APPROVAL ASKED AGAIN · v2 is rendered_verified (v1's approval does not cover it); v1 is superseded", !!r2 && pr.artifactStateOf(r2.metadata.artifact).state === "rendered_verified" && !!docs(m, "book_edition").find((r) => r.id === r1.id)?.metadata?.artifact?.superseded_by)
  const book = (await as(U_A1, () => actions.getArtifactStudioAction())).books.find((b: any) => b.id === BOOK1)
  check("the stored layout is on the book (order 2,1,3,4; chapter 5 left out, still approved — nothing re-authored)", book?.order?.join() === "2,1,3,4" && book.chapters.find((c: any) => c.chapter === 5)?.included === false && book.chapters.every((c: any) => c.approved), book?.order)
  const bad = await as(U_A1, () => actions.setBookEditionLayoutAction(BOOK1, [1, 1]))
  const other = await as(U_A2, () => actions.setBookEditionLayoutAction(BOOK1, [1]))
  check("NEG · a duplicate chapter is refused; another agent cannot change Dana's layout", !bad.success && !other.success, { bad, other })
  // DECK — remove the Marketing Plan slide and move Timeline before the value range.
  await as(U_A1, () => actions.createListingPresentationPdfAction({ presentationId: PRES1, pageSize: "slide_16x9" }))
  const d1 = docs(m, "presentation_deck")[0]
  const reorder = [0, 1, 6, 2, 3, 5]
  const rd = await as(U_A1, () => actions.restructureArtifactAction({ documentId: d1.id, order: reorder }))
  const d2 = docs(m, "presentation_deck").find((r) => r.metadata?.artifact?.version === 2)
  const firstLines = d2 ? (await pageTexts(storedBytes(d2.blob_url)!)).map((p) => p.split("\n")[0]) : []
  check("DECK · the stored deck is untouched; version 2 prints the new order (Timeline right after the one cover) without the Marketing Plan, and its figures still match the record",
    rd.success && !!d2 && firstLines[1]?.includes("Timeline") && !firstLines.some((l) => l.includes("Marketing Plan")) && d2.metadata.artifact.detail.slide_order.join() === reorder.join() && m.tables.listing_presentations.find((p) => p.id === PRES1)!.slide_deck.length === 7, firstLines)
  const eduMade = await as(U_A1, () => actions.createEducationalDeckAction({ title: "Buyer basics", purpose: "buyer_education", audience: "buyers", pageSize: "slide_16x9", slides: [{ title: "Alpha step", points: ["a"] }, { title: "Beta step", points: ["b"] }, { title: "Gamma step", points: ["c"] }] }))
  const e1 = docs(m, "presentation_deck").find((r) => r.metadata?.artifact?.title === "Buyer basics")
  const re2 = e1 ? await as(U_A1, () => actions.restructureArtifactAction({ documentId: e1.id, order: [2, 0] })) : null
  const e2 = docs(m, "presentation_deck").find((r) => r.metadata?.artifact?.title === "Buyer basics" && r.metadata?.artifact?.version === 2)
  const eLines = e2 ? (await pageTexts(storedBytes(e2.blob_url)!)).map((p) => p.split("\n")[0]) : []
  check("EDUCATIONAL DECK · reorder from the STORED outline (Gamma, Alpha; Beta removed) → version 2, nothing re-typed", eduMade.success && !!re2?.success && eLines[1]?.includes("Gamma step") && eLines[2]?.includes("Alpha step") && !eLines.some((l) => l.includes("Beta step")), eLines)
}


// ═══ §I — the seven printed defects the integrator saw on real pages (text extraction + the layout's own geometry) ═════════
async function sectionI() {
  section("§I · printed-page defects: marker through labels · commission not on file as -$0 · cut licence · doubled tagline · rule over CHAPTER · 'Appointment Appointment' · doubled EHO")
  const ap = await load("lib/documents/artifact-pdf.ts")
  const pd = await load("lib/documents/presentation-deck.ts")
  const font = await ap.loadPrintFont(ROOT)
  const LIC = "Lic #SAMPLE-0000 (FL)"
  const brand = { primaryColor: "#1f3a5f", accentColor: "#c8a24a", brokerageName: "Sample Coast Realty", agentName: "Dana Sample", agentPhone: "(555) 010-0142", agentEmail: "dana@example.com", licenseLine: LIC, showEhoMark: true, tagline: "Local knowledge, plainly told" }
  const overlap = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad
  const bookOf = (pageSize: string, b: Record<string, unknown>) => ap.renderBookPdf({
    title: "Selling Your Home on the Sample Coast", subtitle: "A plain-language guide", tagline: brand.tagline, brand: b, pageSize,
    edition: { version: 1, dateLabel: "label", copyrightYear: 2000 }, introduction: chapterBody(1, 80),
    chapters: [{ heading: "Before you list: what to do in the first week", body: chapterBody(2, 300) }, { heading: "How pricing really works", body: chapterBody(3, 300) }],
    disclaimers: ["Educational only.", "Equal Housing Opportunity."], attributions: [],
  }, { font })

  // 4 · 5 · 7 · 3 — the half-letter book, then letter.
  for (const size of ["half_letter", "letter"]) {
    const r = await bookOf(size, brand)
    const pages = await pageTexts(r.bytes)
    const tagCount = (pages[0].match(/Local knowledge, plainly told/g) ?? []).length
    check(`#4 ${size} · the cover prints the tagline ONCE when the caller passes the same words as the book's tagline and the brand's`, tagCount === 1, tagCount)
    const geo = (r.geometry ?? []) as Array<any>
    const rules = geo.filter((g) => g.role === "opener_rule"), texts = geo.filter((g) => g.role === "opener_label" || g.role === "opener_heading")
    const hits = rules.flatMap((ru) => texts.filter((t) => t.page === ru.page && overlap(ru, t, 2)).map((t) => `p${ru.page}: rule × "${t.text}"`))
    check(`#5 ${size} · no opener's accent rule comes within 2 pt of its CHAPTER label or heading (${rules.length} openers, ${texts.length} text boxes)`, rules.length >= 4 && texts.some((t) => t.role === "opener_label") && hits.length === 0, hits)
    const lbl = texts.find((t) => t.role === "opener_label")
    // CONTROL: the pre-fix placement (rule bottom = label baseline − size·2 + size + 6) is caught by the same test.
    if (lbl && size === "half_letter") { const base = lbl.y + 10 * 0.22; const old = { x: lbl.x, y: base - 20 + 16, w: 36, h: 3 }; check("#5 POSITIVE CONTROL · the old rule position overlaps the CHAPTER label under the same test", overlap(old, lbl, 2)) }
    const disc = pages[pages.length - 1]
    check(`#7 ${size} · the disclaimers page states "Equal Housing Opportunity." once (the standard statement), even though the caller also supplied it`, (disc.match(/Equal Housing Opportunity\./g) ?? []).length === 1 && /We are pledged to the letter and spirit/.test(disc), disc.slice(0, 200))
    const inner = pages.slice(1)
    check(`#3 ${size} · the FULL licence line is extractable from every inner page's footer (${inner.length} pages), never "…"`, inner.every((p) => p.includes(LIC)) && !inner.some((p) => /Lic #[^\n]*…/.test(p)), inner.find((p) => !p.includes(LIC))?.slice(-160))
  }
  const LONG = "Lic #FL-SL3456789012 · Broker Associate · Sample Coast Realty LLC · expires 2027-12-31 (FL)"
  const longBook = await bookOf("half_letter", { ...brand, licenseLine: LONG })
  const longPages = await pageTexts(longBook.bytes)
  const flat = (t: string) => t.replace(/\s+/g, " ")
  check("#3 CONTROL · a long licence line on a half-letter page is wrapped, never cut: every inner page and the cover carry it whole", longPages.every((p) => flat(p).includes(LONG)), flat(longPages[2]).slice(-220))

  // 1 · 2 · 6 · 7 — the deck.
  const deckR = await ap.renderPresentationPdf({
    title: "Listing Presentation — 12 Sample Lane", brand, pageSize: "slide_16x9", audienceLine: "Prepared for a sample seller", preparedDateLabel: "November 30, 2026", appointmentLabel: "Appointment: December 8, 2026",
    slides: [
      { layout: "title", title: "12 Sample Lane", address: "12 Sample Lane" },
      { layout: "comps", title: "Comparable sales", subjectValue: 428000, comps: [{ address: "8 Sample Lane", soldDate: "2026-10-14", soldPrice: 419000, source: "SAMPLE" }, { address: "31 Example Ct", soldDate: "2026-09-02", soldPrice: 436500, source: "SAMPLE" }, { address: "5 Demo Way", soldDate: "2026-08-21", soldPrice: 411000, source: "SAMPLE" }] },
      { layout: "net-sheet", title: "Three price scenarios", rows: [{ label: "Low", listPrice: 412000, commission: null, commissionBasis: "not on file", closingCosts: 8240, proceeds: 403760 }, { label: "Mid", listPrice: 428000, commission: 25680, commissionBasis: "scenario input", closingCosts: 8560, proceeds: 393760 }, { label: "High", listPrice: 441000, commission: 0, commissionBasis: "scenario input", closingCosts: 0, proceeds: 441000 }] },
    ],
    disclaimers: ["Sample.", "Equal Housing Opportunity."],
  }, { font })
  const dp = await pageTexts(deckR.bytes)
  const geo = (deckR.geometry ?? []) as Array<any>
  const markers = geo.filter((g) => g.role === "target_marker"), labels = geo.filter((g) => g.role === "bar_value_label" && g.page === 2)
  const struck = markers.flatMap((m) => labels.filter((l) => l.page === m.page && overlap(m, l)).map((l) => l.text))
  check(`#1 · the target marker crosses NO value label (${markers.length} marker segment(s) vs ${labels.length} labels on the comps slide)`, markers.length > 0 && labels.length === 3 && struck.length === 0, struck)
  const full = markers.length ? { x: markers[0].x, w: markers[0].w, y: Math.min(...markers.map((m) => m.y)), h: Math.max(...markers.map((m) => m.y + m.h)) - Math.min(...markers.map((m) => m.y)) } : null
  check("#1 POSITIVE CONTROL · an unbroken line at the same x would strike at least one label (the case is really exercised)", !!full && labels.some((l) => overlap(full, l)), labels.filter((l) => full && overlap(full, l)).map((l) => l.text))
  const ns = dp[2] ?? ""
  check("#2 · a commission NOT ON FILE reads 'not on file' — never \"-$0\"; and no negative zero anywhere in the deck", /not on file/.test(ns) && !/-\$0\b|\$-0\b/.test(dp.join("\n")), ns.slice(0, 300))
  // WAVE 158 (158F, coordinator defect 3 "one chart mixes rows with and without commission"): the header reads "Est. proceeds*"
  // (they are proceeds BEFORE what is missing, not a net), and a chart over rows that do not share one commission basis is NOT drawn
  // and says why — this fixture mixes "not on file" with scenario rows, so the old caption "excludes commission where it is not on
  // file" (a chart that mixed them) is replaced by the refusal line. The rule kept: the proceeds SAY they exclude it.
  check("#2 · with a commission not on file the proceeds SAY they exclude it (column header *, the line under the table) and a mixed-basis chart is not drawn", /Est\. (?:net )?proceeds\*/.test(ns) && /net proceeds exclude commission/.test(ns) && /Proceeds are not charted: the options do not share one commission basis/.test(ns), ns)
  check("#2 · a labelled scenario figure prints its amount and its basis label; a scenario zero is \"$0\"", /-\$25,680/.test(ns) && /scenario input/.test(ns) && /\$0\b/.test(ns), ns)
  const legacy = pd.presentationFromListingPresentation({ ...presentationRow(PRES1, B1, U_A1, 410000), net_sheet: NET.map((r) => ({ ...r, estimatedCommission: 0 })), slide_deck: deck(410000, 432500, 455000).map((sl: any) => sl.layout === "net-sheet" ? { ...sl, content: { rows: NET.map((r) => ({ ...r, estimatedCommission: 0 })) } } : sl) }, brand, { pageSize: "slide_16x9" })
  const legacyRows = legacy.ok ? legacy.input.slides.find((x: any) => x.layout === "net-sheet")?.rows ?? [] : []
  check("#2 NEG · a stored 0 commission with no basis is NOT a $0 commission: it reaches the slide as not on file (null), and is not a disagreement", legacy.ok && legacyRows.length === 3 && legacyRows.every((r: any) => r.commission === null), legacy.ok ? legacyRows : legacy.error)
  const labelled = pd.presentationFromListingPresentation({ ...presentationRow(PRES1, B1, U_A1, 410000), net_sheet: NET.map((r) => ({ ...r, commissionBasis: "term on file" })), slide_deck: deck(410000, 432500, 455000).map((sl: any) => sl.layout === "net-sheet" ? { ...sl, content: { rows: NET.map((r) => ({ ...r, commissionBasis: "term on file" })) } } : sl) }, brand, { pageSize: "slide_16x9" })
  const lr = labelled.ok ? labelled.input.slides.find((x: any) => x.layout === "net-sheet")?.rows ?? [] : []
  check("#2 POSITIVE · a commission with its basis label on the stored rows reaches the slide with that label (printed as given)", labelled.ok && lr.every((r: any) => r.commission > 0 && r.commissionBasis === "term on file"), lr)
  check("#6 · the appointment prints once as 'Appointment December 8, 2026' though the label already carried the word", /Appointment December 8, 2026/.test(dp[0]) && !/Appointment\s+Appointment/.test(dp[0]) && ap.appointmentText("December 8, 2026") === "Appointment December 8, 2026" && ap.appointmentText("appointment:  Dec 8") === "Appointment Dec 8", dp[0].slice(0, 300))
  const disc = dp[dp.length - 1]
  check("#7 · the deck's disclosures state 'Equal Housing Opportunity.' once when the caller supplied it too", (disc.match(/Equal Housing Opportunity\./g) ?? []).length === 1, disc)
  check("#3 · the deck footer carries the full licence line on every slide", dp.every((p) => p.includes(LIC)))
}


// ═══ §J — round 4: what reached a seller on the meeting-kit pages ══════════════════════════════════════════════════════════
async function sectionJ() {
  section("§J · round 4: names never cut · one channel truth · no unlabelled commission · one cover, title never cut · no stranded heading")
  const ap = await load("lib/documents/artifact-pdf.ts")
  const pd = await load("lib/documents/presentation-deck.ts")
  const kit = await load("lib/listing-presentation/meeting-kit.ts")
  const font = await ap.loadPrintFont(ROOT)
  const flat = (t: string) => t.replace(/\s+/g, " ")
  const AGENT = "Dana Reyes-Montgomery", BROK = "Harbor Realty Group of Northwest Florida and the Emerald Coast", LIC = "Lic #SL3456789012 (FL)"
  const brand = { primaryColor: "#1f3a5f", brokerageName: BROK, agentName: AGENT, agentPhone: "(555) 010-0142", agentEmail: "dana@example.com", licenseLine: LIC, showEhoMark: true }
  const whole = (t: string) => [AGENT, BROK, LIC].every((n) => flat(t).includes(n))
  const cut = (t: string) => /(Dana Reyes-Montgomery|Harbor Realty Group[^\n…]*|Lic #[^\n…]*)(…|\.\.\.)/.test(t)
  check("#1 CONTROL · the names test flags a footer that cuts the brokerage ('Harbor Realty Group of…')", !whole(`${AGENT} · Harbor Realty Group of… ${LIC}`) && cut("Dana Reyes-Montgomery · Harbor Realty Group of…"))
  for (const size of ["half_letter", "trade_6x9", "letter", "a4"]) {
    const r = await ap.renderBookPdf({ title: "Getting your home ready to sell", brand, pageSize: size, edition: { version: 1, dateLabel: "label", copyrightYear: 2000 },
      chapters: [{ heading: "What you can expect from your agent", body: chapterBody(1, 260) }], disclaimers: ["General information."], attributions: [] }, { font })
    const pages = await pageTexts(r.bytes)
    const bad = pages.map((p, i) => (whole(p) && !cut(p) ? null : i + 1)).filter((x) => x != null)
    check(`#1 ${size} · the agent's name, the FULL brokerage name and the licence line are whole on the cover and every footer page (${pages.length} pages), never ellipsized`, bad.length === 0, { bad, sample: flat(pages[bad[0] ?? 1] ?? "").slice(-260) })
  }

  // The kit's own fixture shape: builder net sheet (no commission basis), a plan naming connected AND unconnected channels and an ad.
  const ADDR = "SAMPLE DATA — 12345 Old Magnolia Plantation Boulevard, Unit 4B, Pace, FL 32571"
  const PLAN2 = { ...PLAN, digitalChannels: ["MLS", "Instagram", "LinkedIn", "Facebook Ads campaign", "TikTok", "Zillow"], printChannels: ["Just-Listed postcards (250)", "Premium feature sheets"], mlsHighlights: ["Renovated kitchen (2022)", "Screened lanai", "Half-acre lot", "New roof (2021)"], predictedDom: 24 }
  const base = presentationRow(PRES1, B1, U_A1, 410000)
  const stored = (deck(410000, 432500, 455000) as any[]).map((sl, i) => i === 0 ? { ...sl, title: ADDR } : sl.layout === "marketing" ? { ...sl, content: PLAN2 } : sl)
  const row = { ...base, property_address: ADDR, marketing_plan: PLAN2, slide_deck: stored }
  const connected = { social: [{ platform: "instagram", accountName: "@danasellsplace" }, { platform: "linkedin", accountName: "Dana Reyes-Montgomery" }], idxConnected: true, publicSlug: "dana" }
  const render = async (opts: Record<string, unknown>) => {
    const m = pd.presentationFromListingPresentation(row, brand, { pageSize: "slide_16x9", preparedFor: "Jane Seller", ...opts })
    if (!m.ok) throw new Error(m.error)
    return { input: m.input, pages: await pageTexts((await ap.renderPresentationPdf(m.input, { font })).bytes) }
  }
  check("#2 ONE channel truth · the meeting kit's marketingChannelTruth IS the deck adapter's (one function, re-exported), and one commission wording", kit.marketingChannelTruth === pd.marketingChannelTruth && kit.netSheetCommissionLabel === pd.netSheetCommissionLabel && kit.COMMISSION_NOT_ON_FILE === ap.COMMISSION_NOT_ON_FILE)
  const kitRun = await render({ channels: connected })
  const studio = await render({})
  const mkt = (r: { pages: string[] }) => r.pages.filter((p) => /^Marketing Plan/.test(p)).join("\n")
  const groupOf = (r: { input: any }, item: RegExp) => (r.input.slides.find((x: any) => x.layout === "marketing")?.groups ?? []).find((g: any) => g.items.some((i: string) => item.test(i)))?.heading ?? null
  check("#2 NEG · no heading reads as the plan in force: 'Digital channels' is gone; the ad, TikTok and Zillow sit under 'Proposed — not yet connected' with the truth's own words",
    !/Digital channels/.test(mkt(kitRun)) && groupOf(kitRun, /^Facebook Ads/) === "Proposed — not yet connected" && groupOf(kitRun, /^TikTok/) === "Proposed — not yet connected" && groupOf(kitRun, /^Zillow/) === "Proposed — not yet connected"
    && /Facebook Ads campaign — an advertising opportunity only: nothing has been purchased/.test(flat(mkt(kitRun))) && /No advertising has been purchased/.test(flat(mkt(kitRun))), flat(mkt(kitRun)).slice(0, 600))
  check("#2 POSITIVE · a CONNECTED channel prints as a channel (Instagram, LinkedIn, IDX, the public page under 'Connected channels')", groupOf(kitRun, /^Instagram/) === "Connected channels" && groupOf(kitRun, /^IDX feed/) === "Connected channels" && /Instagram \(@danasellsplace\) — posts go out only once you approve them/.test(flat(mkt(kitRun))))
  const tiktokOn = await render({ channels: { ...connected, social: [...connected.social, { platform: "tiktok", accountName: "@dana" }] } })
  check("#2 CONTROL · the same slide with TikTok connected prints TikTok under 'Connected channels'", groupOf(tiktokOn, /^TikTok/) === "Connected channels" && /TikTok \(@dana\) — posts go out only once you approve them/.test(flat(mkt(tiktokOn))))
  check("#2 STUDIO (no connection facts handed in) · nothing is presented as connected: Instagram too is 'Proposed channels — not yet connected'", groupOf(studio, /^Instagram/) === "Proposed channels — not yet connected" && !/Connected channels/.test(mkt(studio)))

  const ns = (r: { pages: string[] }) => r.pages.find((p) => /^Net to You/.test(p)) ?? ""
  const labels = (ns(kitRun).match(/not on file — scenario/g) ?? []).length
  check(`#3 · a stored commission with NO basis prints with the shared label "not on file — scenario" under each figure (${labels}/3) — never an unlabelled deduction`, labels === 3 && /-\$23,874/.test(ns(kitRun)), ns(kitRun).slice(0, 400))
  const agreeRow = { ...row, net_sheet: NET.map((r) => ({ ...r, commissionBasis: "brokerage_agreement" })), slide_deck: stored.map((sl: any) => sl.layout === "net-sheet" ? { ...sl, content: { rows: NET.map((r) => ({ ...r, commissionBasis: "brokerage_agreement" })) } } : sl) }
  const agree = pd.presentationFromListingPresentation(agreeRow, brand, { pageSize: "slide_16x9" })
  const agreePages = agree.ok ? await pageTexts((await ap.renderPresentationPdf(agree.input, { font })).bytes) : []
  const ans = agreePages.find((p) => /^Net to You/.test(p)) ?? ""
  check("#3 CONTROL · a row carrying `brokerage_agreement` prints that basis's label (the kit's wording 'on file: brokerage agreement') instead", (ans.match(/on file: brokerage agreement/g) ?? []).length === 3 && !/not on file — scenario/.test(ans), ans.slice(0, 400))

  const covers = kitRun.pages.filter((p) => /Prepared for Jane Seller/.test(p))
  check("#4 ONE COVER · the stored address cover and the 'Pricing Your Home' title slide become ONE cover carrying the title, subtitle and the property", covers.length === 1 && /^Pricing Your Home/.test(kitRun.pages[0]) && /Strategy \+ Marketing \+ Net to You/.test(kitRun.pages[0]) && flat(kitRun.pages[0]).includes(ADDR) && /BEDS/.test(kitRun.pages[0]), kitRun.pages.slice(0, 2).map((p) => p.split("\n")[0]))
  const single = await ap.renderPresentationPdf({ title: ADDR, brand, pageSize: "slide_16x9", preparedDateLabel: "x", slides: [{ layout: "title", title: ADDR, address: ADDR }] }, { font })
  const sp = (await pageTexts(single.bytes))[0]
  check("#4 · a cover title is never cut (wraps) and an address equal to the title is not printed twice", !/…|\.\.\./.test(sp) && flat(sp).split(ADDR).length - 1 === 1, flat(sp).slice(0, 300))

  const strandedIn = (pages: string[], groups: Array<{ heading: string; items: string[] }>) => groups.flatMap((g) => {
    const pi = pages.findIndex((p) => p.split("\n").some((l) => l.trim() === g.heading))
    if (pi < 0) return []
    const after = pages[pi].split("\n").slice(pages[pi].split("\n").findIndex((l) => l.trim() === g.heading) + 1)
    const with_ = g.items.filter((it) => after.some((l) => { const t = flat(l).replace(/^[•\s]+/, "").trim(); return t.length > 3 && flat(it).startsWith(t.slice(0, 18)) })).length
    return with_ >= Math.min(2, g.items.length) ? [] : [`"${g.heading}" has ${with_} of its items with it`]
  })
  const groups = kitRun.input.slides.find((x: any) => x.layout === "marketing").groups
  const stranded = strandedIn(kitRun.pages, groups)
  check(`#5 · every marketing group heading keeps at least two of its items (or all, if fewer) on its page (${groups.length} groups)`, groups.length >= 6 && stranded.length === 0, stranded)
  check("#5 CONTROL · the test flags a heading left at the foot of a page with one item", strandedIn(["Marketing Plan\nListing highlights\nRenovated kitchen (2022)", "Marketing Plan (continued)\nScreened lanai"], [{ heading: "Listing highlights", items: ["Renovated kitchen (2022)", "Screened lanai", "Half-acre lot"] }]).length === 1)
}

// ═══ §E — source rules ═══════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionE() {
  section("§E · source rules (comment-stripped; each with a positive control)")
  const exportsOf = (src: string) => [...src.matchAll(/^export\s+(async\s+)?(function|const|let|class)\s+(\w+)/gm)].map((m) => ({ name: m[3], async: !!m[1], kind: m[2] }))
  const actSrc = stripComments(raw("app/actions/artifact-pdf-actions.ts"))
  const ex = exportsOf(actSrc)
  check(`"use server" · every export of app/actions/artifact-pdf-actions.ts is an async function (${ex.length} exports)`, /^"use server"/.test(raw("app/actions/artifact-pdf-actions.ts")) && ex.length >= 6 && ex.every((e) => e.kind === "function" && e.async), ex)
  const specimen = exportsOf('"use server"\nexport function leaky() { return 1 }\nexport async function ok() {}')
  check("POSITIVE CONTROL · the export rule sees a non-async export", specimen.some((e) => !e.async))
  // Each door = the text from its `export async function` to the next one (signatures hold no `await`, so order is the body's).
  const doors = (src: string) => src.split(/(?=export async function )/).filter((c) => c.startsWith("export async function ")).map((chunk) => ({ name: /export async function (\w+)/.exec(chunk)?.[1] ?? "?", body: chunk }))
  const ungatedOf = (src: string) => doors(src).filter(({ body }) => { const gate = Math.min(...["await writer()", "await getAgentContext()"].map((g) => (body.indexOf(g) < 0 ? 1e9 : body.indexOf(g)))); const svc = body.indexOf("await service()"); return gate === 1e9 || (svc >= 0 && svc < gate) }).map((d) => d.name)
  const bodies = doors(actSrc)
  const ungated = ungatedOf(actSrc)
  check(`GATE FIRST · every door resolves the session (writer / getAgentContext) before the service client, and no door reads a tenant from its input (${bodies.length} doors)`, bodies.length >= 6 && ungated.length === 0 && !/input\??\.brokerageId|input\??\.tenant/.test(actSrc), ungated)
  check("POSITIVE CONTROL · the gate rule flags a door that opens the service client before the session", ungatedOf('export async function a() {\n  const s = await service()\n  const w = await writer()\n}\nexport async function b() {\n  const w = await writer()\n  const s = await service()\n}').join() === "a")
  const prodSrc = stripComments(raw("lib/documents/artifact-producer.ts"))
  const buckets = await load("lib/storage/document-buckets.ts").catch(() => ({ PUBLIC_MEDIA_BUCKETS: {} }))
  const publicNamed = Object.keys(buckets.PUBLIC_MEDIA_BUCKETS).filter((b) => prodSrc.includes(`"${b}"`))
  check("NO PUBLIC BUCKET · the artifact producer names no public-media bucket and stores only to GENERATED_DOCUMENT_BUCKET", prodSrc.length > 0 && publicNamed.length === 0 && /ARTIFACT_STORAGE_BUCKET = GENERATED_DOCUMENT_BUCKET/.test(prodSrc), publicNamed)
  check("POSITIVE CONTROL · the bucket scan sees a public bucket literal in a specimen", Object.keys(buckets.PUBLIC_MEDIA_BUCKETS).filter((b) => `host(svc, "video-assets", p)`.includes(`"${b}"`)).length === 1)
  const studio = stripComments(raw("app/dashboard/marketing/studio/marketing-studio-client.tsx"))
  // round QZ pass 2 (lane FQ2): the panel is handed to the Command tab's catalog (createPanel), which draws it under its heading
  // instead of under the whole catalog — the same rule (ONE mount, on the Command tab of the existing studio), the pin moved to
  // the shape it has now, and it still refuses a second mount
  check("ONE CREATE PATH · the Create → Book / Presentation panel is mounted on the Command tab of the existing Marketing Studio, beside the Content and Channel Command Center", /import\("\.\/components\/artifact-pdf-studio"\)/.test(studio) && /activeTab === "command" && <ContentCommandCenter [^>]*createPanel=\{<ArtifactPdfStudio \/>\}/.test(studio) && (studio.match(/<ArtifactPdfStudio \/>/g) ?? []).length === 1)
  const panel = stripComments(raw("app/dashboard/marketing/studio/components/artifact-pdf-studio.tsx"))
  check("the panel offers purpose, principal agent, audience and page size for both products, preview, download and approve", ["Purpose", "Principal agent", "Audience", "Page size", "Slide size", "Preview every page", "Download print-ready PDF", "Approve this file"].every((w) => panel.includes(w)))
}

async function main() {
  console.log(`wave157-d-guard — ROOT=${ROOT}`)
  const ctx: { bookDoc?: string; bookBytes?: Uint8Array } = {}
  for (const [name, fn] of [["§0", section0], ["§A", () => sectionA(ctx)], ["§A2", sectionA2], ["§B", sectionB], ["§C", sectionC], ["§D", sectionD], ["§F", sectionF], ["§G", sectionG], ["§H", sectionH], ["§I", sectionI], ["§J", sectionJ], ["§E", sectionE]] as Array<[string, () => Promise<void>]>) {
    try { await fn() } catch (e) { check(`${name} ran to completion`, false, (e as Error)?.stack?.split("\n").slice(0, process.env.W157D_DEBUG ? 40 : 5).join(" | ")) }
  }
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed ? "WAVE157_D_FAIL" : "WAVE157_D_PASS")
  if (failed) console.log(`FAILED:\n  - ${fails.join("\n  - ")}`)
  console.log(`BLIND SPOTS:
  - SIMULATED storage and database: the in-memory client and a counted storage stub; no live bucket, policy or RLS is exercised.
  - The QR is verified STRUCTURALLY (its vector modules equal the qrcode matrix of the tracked scan URL), not by an optical decoder.
  - Text is extracted with pdf-parse (pdf.js 1.10); print fidelity on a physical press / KDP preflight is not exercised.
  - The embedded face is the repository's own Inter (public/fonts/inter, SIL OFL 1.1), decoded from WOFF2 in process; bold is fill+outline. Whether the deployed function contains the file is held by the tracing ENTRY (§F), not by a build — confirm with next build (see the 157D report).
  - Delivery receipts: the lead-magnet promise is SEEDED as delivered; the real email send is not driven here.
  - Delegation: grants are written by 157B's grantAgentDelegation / revokeAgentDelegation and decided by resolveAgentMarketingGrant; the office / team scope variants of a grant are 157B's proof, not re-driven here.
  - Delivery doors: the document door is driven through its real route; the email / Lob doors are driven through the ONE function they call (recordArtifactDeliveriesInSentBody / recordArtifactDelivery) — no provider is called.`)
  if (failed) process.exit(1)
}
main().catch((e) => { console.error(e); process.exit(1) })
