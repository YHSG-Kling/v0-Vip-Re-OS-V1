#!/usr/bin/env tsx
/**
 * scripts/wave159-zt2-guard.ts — wave 159 round Z, lane ZT2. THE GALLERY TO AWARD QUALITY.
 *
 * Gates (named as DIRECTIVE §8 defines them): Z05 — the tri-fold set in the editorial face: a licensed SIL OFL display serif
 * (Newsreader) committed with its licence, measured on the font file's own advances, embedded in the PDF, drawn as the font's own
 * outlines in the PNG, shipped to the studio's function, refused rather than substituted when it cannot be read; the tri-fold's
 * story panel bound to the listing's own description with a held line that invents nothing; and Z06 — every template family at
 * award quality: no placeholder guidance printed, a distinct signature per family (no shared wave), tenant colours driving the
 * colour roles, the agent's own bio and the analysis's own sourced sales read through the export door (a refused read refuses),
 * held states composed only from facts on file, and zero print findings across the WHOLE catalogue under three unrelated brands.
 * Round 2 (integrator, 2026-12-13): the recent-sales list is exactly as long as the record (no empty ruled rows; one designed held
 * panel when there is none), the market letter prints no section's slot description — its event comes from the issue lane ZN's
 * writer stored (newsletter_campaigns.content), read through the export door (a refused read refuses) — and every other section
 * with no verified module prints a held card that says so to the reader.
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zt2-guard.ts
 * Base: W159ZT2_ROOT=<base tree> … (the same checks against the pre-lane tree; every NEGATIVE is red there).
 *
 * Every door gate is driven through the real session-door bodies (lib/design-studio/design-store.ts: createDesign, readDesign,
 * saveDesign, placeDesignQr, exportDesign, renderDesignPng) on scripts/in-memory-supabase.ts; the PDFs are read back from their
 * BYTES (pdf-lib, pdf-parse). Source scans (the editor, next.config.ts) only supplement, and read comment-stripped code.
 *
 * SIMULATED: in-memory database and storage; every network request is counted and refused; brands, photos, listings, bios and
 * sales are invented here (none is a real tenant). Nothing is written in the repository (no file output at all).
 */
import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
// PROOF REACH: these modules are loaded at runtime (load() below) so the static import graph cannot see them; the erased
// type-only imports state the dependency (no runtime effect).
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/design-studio/design-store"
import type {} from "../lib/documents/artifact-pdf"

const ROOT = process.env.W159ZT2_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
/** Comments stripped, string literals kept (a scan that reads a literal's words). */
const codeKeepStrings = (f: string) => stripComments(raw(f))
/** A block that throws (a module or an export absent at base) is ONE failed check named for what it proves — never a silent skip. */
async function guarded(name: string, fn: () => Promise<void>) {
  try { await fn() } catch (e) { check(`${name} — could not run: ${(e as Error)?.message?.slice(0, 160) ?? String(e)}`, false) }
}

// ── seams (installed BEFORE any app module loads) ────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZT2 = { net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
}
globalThis.fetch = (async (url: unknown) => { G.__ZT2.net.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
function aliasPath(rel: string): string | null {
  for (const c of [rel, `${rel}.ts`, `${rel}.tsx`, `${rel}/index.ts`]) { const p = join(ROOT, c); if (existsSync(p) && !statSync(p).isDirectory()) return p }
  return null
}
registerHooks({
  resolve(spec: string, ctx: any, next: any) {
    if (BY_SPEC[spec] !== undefined) return { url: `data:text/javascript,${encodeURIComponent(BY_SPEC[spec])}`, shortCircuit: true }
    const aliased = spec.startsWith("@/") ? aliasPath(spec.slice(2)) : null
    return aliased ? { url: pathToFileURL(aliased).href, shortCircuit: true } : next(spec, ctx)
  },
})
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT}`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <T = any,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const req = createRequire(join(process.cwd(), "package.json"))
const sharp = req("sharp")
const pdfLib = req("pdf-lib")
/** Every page's words, joined, read back from the PDF BYTES. */
async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: string[] = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => { const tc = await pd.getTextContent({ normalizeWhitespace: true }); pages.push(tc.items.map((i: any) => String(i.str ?? "")).join(" ").replace(/\s+/g, " ")); return "" },
  }))
  return pages
}
/** The FontName of every embedded font program (FontFile2) in a PDF. */
async function embeddedFaces(bytes: Uint8Array): Promise<string[]> {
  const FF2 = pdfLib.PDFName.of("FontFile2"), FN = pdfLib.PDFName.of("FontName")
  const pd = await pdfLib.PDFDocument.load(bytes)
  return pd.context.enumerateIndirectObjects().filter(([, o]: [unknown, any]) => o instanceof pdfLib.PDFDict && o.get(FF2) !== undefined).map(([, o]: [unknown, any]) => String(o.get(FN)))
}
const norm = (s: string) => s.replace(/\s+/g, " ").trim()

// ── fixtures (invented; three unrelated brands, none of them a real tenant) ──────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-0000000159f2`
const BA = id("a", 1), BB = id("b", 1), BC = id("c", 1)
const UA = id("1", 1), UB = id("2", 1), UC = id("3", 1)
const LA = id("4", 1), LB = id("4", 2), LC = id("4", 3)
const PHOTOA = id("5", 1), PHOTOB = id("5", 3), PHOTOC = id("5", 4)
const CMA_A = id("8", 1), CMA_OTHER = id("8", 2)
const QR_POOL: Record<string, string[]> = { [BA]: [id("6", 1), id("6", 2), id("6", 3), id("6", 4)], [BB]: [id("6", 5), id("6", 6), id("6", 7)], [BC]: [id("6", 8), id("6", 9)] }
const STORE = "https://store.fixture.test"
const BRANDS: Record<string, any> = {
  [BA]: { brokerageName: "Harborline Realty Partners LLC", displayName: "Harborline Home Group", agentName: "Morgan Avery", phone: "(555) 010-2244", website: "harborline.example", tagline: "Coastal homes, plainly told", licenseLine: "License # SA-0099887 (FL)", brokerageLicenseLine: "Brokerage License # BK-1122334 (FL)", primary: "#0b3d5c", secondary: "#c2a060", accent: "#2f8f83", logoUrl: `${STORE}/a/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  [BB]: { brokerageName: "Cedar and Stone Realty Inc.", displayName: "Cedar & Stone Realty", agentName: "Priya Okafor", phone: "(555) 014-7788", website: "cedarstone.example", tagline: null, licenseLine: "License # ER-100245 (CO)", brokerageLicenseLine: null, primary: "#1f4d3a", secondary: "#e8dcc8", accent: "#c0582f", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  [BC]: { brokerageName: "Lumen Bay Properties", displayName: "Lumen Bay Properties", agentName: "Diego Marsh", phone: "(555) 019-3300", website: "lumenbay.example", tagline: "Light-filled living", licenseLine: "DRE License # 02199887 (CA)", brokerageLicenseLine: "Brokerage DRE # 01987654", primary: "#4a1f5c", secondary: "#f2c6b4", accent: "#e0644c", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
}
const BRAND_OF_USER: Record<string, string> = { [UA]: BA, [UB]: BB, [UC]: BC }
const LISTING_FACTS: Record<string, any> = {
  [BA]: { id: LA, address: "12 Pier Road", city: "Seaview", state: "FL", price: 615000, beds: 3, baths: 2, sqft: 1840, zip: "32550" },
  [BB]: { id: LB, address: "48 Aspen Way", city: "Granite Falls", state: "CO", price: 729000, beds: 4, baths: 3, sqft: 2410, zip: "80401" },
  [BC]: { id: LC, address: "7 Lantern Court", city: "Bayside", state: "CA", price: 1185000, beds: 3, baths: 2.5, sqft: 1960, zip: "94002" },
}
const DESC_A = "Morning light fills the open kitchen, where a long island faces the back garden. The primary suite sits at the end of the hall with a walk-in closet. A covered porch and a fenced yard finish the lot."
/** A description far longer than any box: the print must cut it at a whole sentence, never mid-word, never past its box. */
const LONG_C = Array.from({ length: 40 }, (_, i) => `Room ${["one", "two", "three", "four", "five"][i % 5]} opens onto the courtyard through tall glass doors and a deep sill.`).join(" ") + " Lantern harbor finale closes the tour."
const BIO_A = "Morgan has walked these streets for eleven years and spent a decade before that inspecting roofs, wiring and windows. Every showing starts with the bones of the house."
const OTHER_TENANT_BIO = "This bio belongs to another brokerage and must never print here."
const MARKET = { zip: "32550", asOf: "2026-12-01", source: "Market twin reading (fixture)", figures: { active_listings: "142", new_listings_30d: "38", median_asking_price: "$589,000", avg_days_on_market: "41" } }
const ZT_AUTHOR = "lane 159ZT"
/** The rule's floor: two tri-folds plus six families of at least two pieces (Z06), the catalogue at least the 30 pieces it holds. */
const ZT_FLOOR = 2 + 6 * 2, CATALOGUE_FLOOR = 30
const REF_IDENTITY = /kling|axen|deborah|your\s+home\s+sold\s+guaranteed/i
/** Words that instruct the agent instead of informing the reader — the copy an award gallery never prints. */
const PLACEHOLDER_GUIDANCE = [/replace with/i, /describe the\b/i, /saturday 1[–-]4/i, /fill each row/i, /photos: replace/i, /start with the one number/i, /a feature a buyer/i, /your opening note/i, /walk the reader/i, /your title here/i, /feature (one|two|three|four)\b/i, /lorem ipsum/i, /write the chapter/i, /as the seller recorded it/i]
/** Round 2: the issue lane ZN's writer stored on newsletter_campaigns.content — one section carrying the editorial record (format
 *  newsletter_editorial_v1): a verified event, and the listing card HELD with the sentence a reader sees. Invented. */
const ISSUE_A = id("d", 1), ISSUE_PLAIN = id("d", 2)
const EVENT = { topicId: "t-zt2-1", title: "Harbor Lights Boat Parade", date: "2026-12-19", endDate: null, place: "Seaview Marina", sourceName: "City of Seaview events calendar", sourceUrl: "https://seaview.example/events", confidence: 0.92 }
const ZN_HELD_LISTING = "No listing of the sender's with a verified price is in this issue, so its card waits for the next one."
/** The slot lines the letter printed in rounds Y and Z1 — words asking the agent for a section (the defect this round removes). The
 *  finder also reads the section model's own descriptions (the slots' fallback) and any layer still named as a slot. */
const SLOT_SPECIMENS = [
  "One local news item in your own words, with its public source named.",
  "One neighborhood's parks, shops, roads or new building, from public sources. Describe places, never the people who live there.",
  "A current rate from a named lender source, with its date. A rate shown here is not an offer of credit; a licensed loan officer quotes terms.",
  "A past client's own words, quoted with their written permission, and their name only if they agree to it.",
  "A local café or restaurant you like, with its street and hours from its own listing.",
  "Each new listing from its record: the address, the price and one fact. A home that is no longer active comes out before sending.",
  "Event name · day and time · place",
]
const storedIssue = (event: Record<string, unknown> | null) => JSON.stringify([{ type: "market_update", title: "Market pulse", content: "<p>The market this month.</p>", editorial: { issue: { format: "newsletter_editorial_v1", edition: "agent", thesis: { key: "supply_shift", title: "Supply shifted", angle: "More homes listed", cta: { label: "Ask", outcome: "A review" }, variants: [] }, pulse: null, held: [{ module: "active_listing", label: "Featured listing", reason: "no_source", sentence: ZN_HELD_LISTING }], event, spotlight: null, qa: null } } }])
const DISPLAY_SHA256 = "1d90689c09f33ebf0b19f294047d9a21767bb3d505012eb75d88e303ac94c8ef"
const DISPLAY_MAX_BYTES = 80_000

const scene = (sky: string, ground: string, house: string, w: number, h: number) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 300"><rect width="400" height="300" fill="${sky}"/><rect y="210" width="400" height="90" fill="${ground}"/><polygon points="120,150 200,90 280,150" fill="${house}"/><rect x="135" y="150" width="130" height="80" fill="${house}"/></svg>`)
const jpeg = async (svg: Buffer) => new Uint8Array(await sharp(svg).jpeg({ quality: 85 }).toBuffer())
const logoPng = async () => new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#ffffff"/><path d="M40 150 L100 50 L160 150 Z" fill="#0b3d5c"/></svg>`)).png().toBuffer())

interface WorldOpts { refuse?: Record<string, string>; remarks?: Record<string, string | null>; openHouse?: Record<string, string | null>; refuseIssueContent?: string }
async function world(o: WorldOpts = {}) {
  const files: Record<string, Uint8Array> = {
    [`${STORE}/a/photo.jpg`]: await jpeg(scene("#6fb3d8", "#5a8a4a", "#d9d2c3", 2400, 1800)),
    [`${STORE}/b/photo.jpg`]: await jpeg(scene("#9cc6a0", "#3f6b3f", "#efe6d6", 2400, 1800)),
    [`${STORE}/c/photo.jpg`]: await jpeg(scene("#c9a0dc", "#6b4f7a", "#fbe7de", 2400, 1800)),
    [`${STORE}/a/logo.png`]: await logoPng(),
  }
  const img = (idv: string, b: string, u: string, url: string) => ({ id: idv, brokerage_id: b, agent_user_id: u, visibility_scope: "agent", asset_type: "image", asset_name: "Fixture photo", asset_url: url, thumbnail_url: null, rights: { source: "tenant_upload", attribution: "Photo taken by the agent", license: "owned", recorded_at: "2026-12-01T00:00:00Z" }, metadata: { width: 2400, height: 1800 }, created_at: "2026-12-01T00:00:00Z", deleted_at: null })
  const remarks = o.remarks ?? { [BA]: DESC_A }
  const db = memSupabase({
    marketing_assets: [img(PHOTOA, BA, UA, `${STORE}/a/photo.jpg`), img(PHOTOB, BB, UB, `${STORE}/b/photo.jpg`), img(PHOTOC, BC, UC, `${STORE}/c/photo.jpg`)],
    listings: Object.entries(LISTING_FACTS).map(([b, l]) => ({ id: l.id, brokerage_id: b, address: l.address, city: l.city, state: l.state, zip: l.zip, list_price: l.price, bedrooms: l.beds, bathrooms: l.baths, sqft: l.sqft, public_remarks: remarks[b] ?? null, open_house_event_date: o.openHouse?.[b] ?? null, deleted_at: null })),
    listing_media: [],
    qr_codes: Object.entries(QR_POOL).flatMap(([b, ids]) => ids.map((q, i) => ({ id: q, slug: `zt2-${b.slice(0, 1)}-${i}`, brokerage_id: b, is_active: true }))),
    // the design owner's own bio (tenant A) — and a row for the SAME user under another brokerage that must never be read
    agents: [{ id: id("9", 1), brokerage_id: BA, user_id: UA, bio: BIO_A }, { id: id("9", 2), brokerage_id: BB, user_id: UA, bio: OTHER_TENANT_BIO }],
    // tenant A's analysis of its listing — and a NEWER report on the same listing id under another brokerage (tenant pin)
    cma_reports: [{ id: CMA_A, brokerage_id: BA, listing_id: LA, created_at: "2026-12-02T10:00:00Z" }, { id: CMA_OTHER, brokerage_id: BB, listing_id: LA, created_at: "2026-12-09T10:00:00Z" }],
    cma_comparables: [
      { id: id("7", 1), cma_id: CMA_A, address: "18 Pier Road", sale_price: 598000, sale_date: "2026-11-14", bedrooms: 3, bathrooms: 2, source_provider: "rentcast" },
      { id: id("7", 2), cma_id: CMA_A, address: "4 Gull Lane", sale_price: 642500, sale_date: "2026-10-30", bedrooms: 4, bathrooms: 2, source_provider: "rentcast" },
      { id: id("7", 3), cma_id: CMA_A, address: "5 Unsourced Way", sale_price: 701000, sale_date: "2026-11-20", bedrooms: 3, bathrooms: 2, source_provider: null },
      { id: id("7", 4), cma_id: CMA_A, address: "6 Noneprovider Court", sale_price: 703000, sale_date: "2026-11-21", bedrooms: 3, bathrooms: 2, source_provider: "none" },
      { id: id("7", 5), cma_id: CMA_A, address: "3 Nodate Street", sale_price: 655000, sale_date: null, bedrooms: 3, bathrooms: 2, source_provider: "rentcast" },
      { id: id("7", 6), cma_id: CMA_A, address: "9 Noprice Row", sale_price: null, sale_date: "2026-11-02", bedrooms: 3, bathrooms: 2, source_provider: "rentcast" },
      { id: id("7", 7), cma_id: CMA_OTHER, address: "77 Othertenant Lane", sale_price: 999000, sale_date: "2026-12-01", bedrooms: 5, bathrooms: 4, source_provider: "rentcast" },
    ],
    // round 2: tenant A's office (the market letter prints its mailing address) and its issues — one carrying ZN's editorial record,
    // one of plain prose (no record) — and, listed FIRST, a row with the same issue id under another brokerage (the tenant pin)
    brokerages: [{ id: BA, name: "Harborline Realty Partners LLC", dba: null, address: "1 Harbor Street", address_line2: null, city: "Seaview", state: "FL", zip: "32550" }],
    newsletter_campaigns: [
      { id: ISSUE_A, brokerage_id: BB, agent_id: null, campaign_name: "Foothill letter", send_date: null, status: "draft", created_at: "2026-12-03T10:00:00Z", content: storedIssue({ ...EVENT, title: "Othertenant Regatta", place: "Another Harbor" }) },
      { id: ISSUE_A, brokerage_id: BA, agent_id: null, campaign_name: "Harbor notes", send_date: "2027-01-15", status: "scheduled", created_at: "2026-12-02T10:00:00Z", content: storedIssue(EVENT) },
      { id: ISSUE_PLAIN, brokerage_id: BA, agent_id: null, campaign_name: "Harbor notes (prose)", send_date: null, status: "draft", created_at: "2026-12-01T10:00:00Z", content: "<p>A prose issue with no planner record.</p>" },
    ],
  }, { uuidIds: true, refuse: o.refuse })
  // a refusal of exactly ONE read — the issue's stored content — while the issue list (the same table, other columns) still answers
  const client = o.refuseIssueContent ? new Proxy(db as any, { get(tgt, k) {
    if (k !== "from") return Reflect.get(tgt, k)
    return (t: string) => {
      const q = (tgt as any).from(t)
      if (t !== "newsletter_campaigns") return q
      return new Proxy(q, { get(qt, m) {
        if (m !== "select") return typeof qt[m] === "function" ? qt[m].bind(qt) : qt[m]
        return (cols: string, ...rest: unknown[]) => {
          if (!/\bcontent\b/.test(String(cols))) return qt.select(cols, ...rest)
          const refused: any = new Proxy({}, { get(_r, mm) { return mm === "then" ? (res: any) => res({ data: null, error: { message: o.refuseIssueContent, code: "42501" } }) : () => refused } })
          return refused
        }
      } })
    }
  } }) : db
  const stored: Array<{ path: string; bytes: Uint8Array; contentType: string }> = []
  const minted: Record<string, number> = {}
  const deps = (over: Record<string, unknown> = {}) => ({
    client: client as any,
    now: new Date("2026-12-12T19:00:00Z"),
    brand: async (actor: any, owner: string) => ({ ...BRANDS[BRAND_OF_USER[owner] ?? actor.brokerageId] }),
    fetchImage: async (u: string) => files[u] ?? null,
    host: async (_s: unknown, path: string, bytes: Uint8Array, contentType: string) => { stored.push({ path, bytes, contentType }); return `docref://documents/${path}` },
    mintQr: async (args: any) => {
      const pool = QR_POOL[args.brokerageId] ?? []
      const n = minted[args.brokerageId] = (minted[args.brokerageId] ?? -1) + 1
      const q = pool[n % pool.length]
      return { status: "placed", qrCodeId: q, slug: `zt2-${String(args.brokerageId).slice(0, 1)}-${n % pool.length}`, scanUrl: `https://app.example.test/qr/zt2-${String(args.brokerageId).slice(0, 1)}-${n % pool.length}` }
    },
    listingScope: async (_svc: unknown, actor: any) => ({ ok: true, apply: (q: any) => q.eq("brokerage_id", actor.brokerageId) }),
    oversees: async () => ({ ok: false, error: "You can't edit another agent's design." }),
    marketTwin: async () => null,
    ...over,
  })
  return { db, files, stored, deps }
}
const actor = (userId: string, brokerageId: string, userType = "agent") => ({ userId, brokerageId, userType, agentId: null })
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))
const rowOf = (db: any, idv: string) => db.tables.marketing_assets.find((r: any) => r.id === idv)

let S: any = null, D: any = null, AP: any = null
async function modules() {
  if (!S) { S = await load("lib/design-studio/design-store.ts"); D = await load("lib/design-studio/design-document.ts") }
  return { S, D }
}
async function artifactPdf() { if (!AP) AP = await load("lib/documents/artifact-pdf.ts"); return AP }

/** A design opened through the door, photos filled from the tenant's own media, the listing bound, every code PLACED. */
async function openFilled(w: any, A: any, templateId: string, photo: string, listingId: string, bind?: (d: any) => void) {
  const c = await S.createDesign(A, { templateId }, w.deps())
  if (!c.ok) return { ok: false as const, error: c.error, step: "create" }
  const r = await S.readDesign(A, c.id, w.deps())
  if (!r.ok) return { ok: false as const, error: r.error, step: "read" }
  const d = clone(r.doc)
  d.bindings.listingId = listingId
  bind?.(d)
  const brand = BRANDS[A.brokerageId]
  for (const p of d.pages) for (const l of p.layers) {
    if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: photo }
    if (l.kind === "image" && l.role === "logo" && !brand.logoUrl) l.hidden = true
  }
  const s = await S.saveDesign(A, { id: c.id, doc: d, baseRevision: r.revision }, w.deps())
  if (!s.ok) return { ok: false as const, error: s.error, errors: s.errors, step: "save" }
  let revision = s.revision
  for (const [pi, p] of d.pages.entries()) for (const l of p.layers) if (l.kind === "qr") {
    const q = await S.placeDesignQr(A, { id: c.id, pageIndex: pi, layerId: l.id, destinationUrl: "https://companion.example.test/plan" }, w.deps())
    if (!q.ok) return { ok: false as const, error: q.error, step: `qr ${l.id}` }
    revision = q.revision
  }
  return { ok: true as const, id: c.id, revision }
}
/** Open, fill and export one template as PDF through the door; the words and faces read back from the bytes. */
async function exportPdf(w: any, A: any, templateId: string, photo: string, listingId: string, over: Record<string, unknown> = {}, bind?: (d: any) => void) {
  const o = await quiet(() => openFilled(w, A, templateId, photo, listingId, bind))
  if (!o.ok) return { ok: false as const, error: `${o.step}: ${o.error ?? ""} ${JSON.stringify((o as any).errors ?? "")}`, hosted: 0, untouched: false }
  const before = JSON.stringify(rowOf(w.db, o.id)), hostedBefore = w.stored.length
  const x = await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: o.revision }, w.deps(over)))
  const untouched = JSON.stringify(rowOf(w.db, o.id)) === before
  if (!x.ok) return { ok: false as const, error: String(x.error ?? ""), hosted: w.stored.length - hostedBefore, untouched }
  return { ok: true as const, pages: await pdfPages(x.bytes), faces: await embeddedFaces(x.bytes), warnings: (x.warnings ?? []) as string[], hosted: w.stored.length - hostedBefore, untouched, designId: o.id }
}
/** A template as an agent would have it filled (photos with their pixel size, codes placed, the listing bound) — QA's view. */
function filledLocally(doc: any, listingId: string) {
  const d = clone(doc)
  for (const p of d.pages) for (const l of p.layers) {
    if (l.kind === "qr") { l.scanUrl = "https://app.example.test/qr/zt2-fixture"; l.qrCodeId = id("7", 9); l.slug = "zt2-fixture" }
    if (l.kind === "image" && l.role === "photo") { l.assetRef = { table: "marketing_assets", id: PHOTOA }; l.src = `${STORE}/a/photo.jpg`; l.naturalWidth = 2400; l.naturalHeight = 1800 }
  }
  d.bindings = { ...d.bindings, listingId }
  return d
}
/** THE PRINT CHECK as the editor shows it (printQaPanelHtml), read back out of its markup. */
function panelOf(doc: any, brand: any, opts: { pageIndex?: number; listing?: any; facts?: any } = {}) {
  const html: string = D.printQaPanelHtml(doc, brand, opts)
  const unesc = (t: string) => t.replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&")
  const findings = [...html.matchAll(/data-qa-page="(\d+)" data-qa-layer="([^"]*)" data-qa-code="([a-z_]+)" data-qa-level="(blocker|warning)"[^>]*>.*?<span><span[^>]*>(?:Fix|Check):<\/span> (.*?)<\/span><\/button>/g)]
    .map((m) => ({ page: Number(m[1]), layerId: m[2] ? unesc(m[2]) : null, code: m[3], level: m[4], message: unesc(m[5]) }))
  return { html, findings, more: Number(/and (\d+) more/.exec(html)?.[1] ?? 0) }
}
/** The narrowest whole-point width at which `s` sits on ONE line on `face`, read through layoutText (the one line breaker). */
const oneLineW = (s: string, size: number, face: string | null) => { let w = 1; while (w < 4000 && D.layoutText(s, size, w, face).length > 1) w++; return w }
/** A paragraph field's HELD line, read through fieldShown (the reading every surface uses) on a box too large to cut it: the line
 *  it prints when the record holds no words — null when the field is not held or prints nothing. */
const heldOf = (field: string, brand: any, listing: any): string | null => { const r = D.fieldShown({ field, fontSize: 10, w: 5000, h: 5000 }, brand, listing); return r && r.held ? r.text : null }
/** Digit runs (thousands separators dropped) a held line prints that the facts on file do not hold — the invention finder. */
function inventedNumbers(text: string, facts: Array<string | number | null | undefined>): string[] {
  const have = new Set(facts.filter((f) => f != null).flatMap((f) => String(f).replace(/,/g, "").match(/\d+(?:\.\d+)?/g) ?? []))
  return (text.replace(/(\d),(\d{3})/g, "$1$2").match(/\d+(?:\.\d+)?/g) ?? []).filter((n) => !have.has(n))
}
const familyOf = (t: any): string => (/^([A-Z][a-z]+(?: [A-Za-z]+)?) family\./.exec(String(t.description ?? ""))?.[1]) ?? (t.build().size === "trifold_letter" ? "Tri-fold" : "(none)")

// ═══ Z05 — THE DISPLAY FACE: LICENSED, COMMITTED, MEASURED, SHIPPED ════════════════════════════════════════════════════════
async function z05Face() {
  section("Z05 · the display serif: licensed, committed with its licence, measured on its own file, shipped, never fetched")
  await guarded("Z05 POSITIVE · the display face file", async () => {
    const A = await artifactPdf()
    const p = A.DISPLAY_FONT_PATH as string, lic = A.DISPLAY_FONT_LICENSE_PATH as string
    const bytes = existsSync(join(ROOT, p)) ? readFileSync(join(ROOT, p)) : null
    const sha = bytes ? createHash("sha256").update(bytes).digest("hex") : null
    const ofl = raw(lic)
    check(`Z05 POSITIVE · the display face is COMMITTED with its licence: ${p} (${bytes?.length ?? 0} bytes ≤ ${DISPLAY_MAX_BYTES}, sha256 pinned) beside ${lic} — the SIL Open Font License 1.1 naming Newsreader (no paid asset, no download)`,
      !!bytes && bytes.length <= DISPLAY_MAX_BYTES && sha === DISPLAY_SHA256 && /SIL OPEN FONT LICENSE/i.test(ofl) && /Version 1\.1/.test(ofl) && /Newsreader/.test(ofl), { size: bytes?.length, sha })
    const ttf = await A.loadDisplayFont(ROOT)
    const face = ttf ? A.readTrueTypeFace(ttf) : null
    const diff: string[] = []
    if (face) {
      for (let c = 32; c <= 126; c++) if (Math.round(face.advance1000(c)) !== D.DISPLAY_FACE_ASCII_ADVANCE[c - 32]) diff.push(String.fromCharCode(c))
      for (const [ch, v] of Object.entries(D.DISPLAY_HIGH_ADVANCE as Record<string, number>)) if (Math.round(face.advance1000(ch.codePointAt(0)!)) !== v) diff.push(ch)
    }
    const ascentOk = !!face && Math.abs(face.ascent / 1000 - D.DISPLAY_FACE_ASCENT) < 0.002
    check(`Z05 POSITIVE · METRICS FROM THE FILE: every display advance the layout measures (${D.DISPLAY_FACE_ASCII_ADVANCE?.length ?? 0} ASCII + ${Object.keys(D.DISPLAY_HIGH_ADVANCE ?? {}).length} punctuation) and its ascent equal the font file's own hmtx/hhea, read through readTrueTypeFace`,
      !!face && D.DISPLAY_FACE_ASCII_ADVANCE.length === 95 && diff.length === 0 && ascentOk, { diff: diff.slice(0, 10), ascent: face?.ascent })
    // positive control: the comparison sees a table that drifts from the file
    const drifted = [...D.DISPLAY_FACE_ASCII_ADVANCE]; drifted[33] += 7
    check("POSITIVE CONTROL: the metrics comparison catches a display advance that drifts from the file by 7/1000 em", !!face && Math.round(face.advance1000(65)) !== drifted[33])
    // measured through layoutText (the line breaker every surface reads): at some width the same words break on a different count
    const words = "Harborline Home Group, coastal homes plainly told"
    const splitAt = Array.from({ length: 300 }, (_, i) => 80 + i * 4).filter((w) => D.layoutText(words, 40, w, "display").length !== D.layoutText(words, 40, w).length)
    check(`Z05 POSITIVE · the layout measures a display line on the display face (the same words at 40 pt break differently on the serif than on the text face at ${splitAt.length} of 300 widths)`,
      typeof D.layoutText === "function" && splitAt.length >= 10, splitAt.slice(0, 5))
  })
  await guarded("Z05 POSITIVE · shipped and never fetched", async () => {
    const A = await artifactPdf()
    const nc = codeKeepStrings("next.config.ts")
    const entry = /"\/dashboard\/marketing\/studio"\s*:\s*\[([^\]]*)\]/.exec(nc)?.[1] ?? ""
    check(`Z05 POSITIVE · SHIPPED: next.config.ts outputFileTracingIncludes for the studio's function carries the display face (${A.DISPLAY_FONT_PATH}) AND its licence (${A.DISPLAY_FONT_LICENSE_PATH}) beside the text face`,
      entry.includes(`./${A.DISPLAY_FONT_PATH}`) && entry.includes(`./${A.DISPLAY_FONT_LICENSE_PATH}`) && entry.includes("./public/fonts/inter/inter-latin-wght-normal.woff2"), entry.slice(0, 300))
    const ed = codeKeepStrings("app/dashboard/marketing/studio/components/design-studio-editor.tsx")
    const faceRule = /@font-face\{font-family:"Newsreader";src:url\("([^"]+)"\)/.exec(ed)?.[1] ?? null
    check(`Z05 POSITIVE · NO NETWORK FOR TYPE: the editor declares the display face from the repository's own file (${faceRule}) — same origin, no font service; no next/font/google, no fonts.googleapis.com in the studio editor or next.config.ts`,
      faceRule === `/${String(A.DISPLAY_FONT_PATH).replace(/^public\//, "")}` && !/fonts\.googleapis\.com|fonts\.gstatic\.com|next\/font\/google/.test(ed + nc), faceRule)
    check("POSITIVE CONTROL: the font-service finder catches a Google Fonts link and a next/font/google import in a specimen",
      /fonts\.googleapis\.com|next\/font\/google/.test(`<link href="https://fonts.googleapis.com/css2?family=Newsreader">`) && /fonts\.googleapis\.com|next\/font\/google/.test(`import { Newsreader } from "next/font/google"`))
  })
}

// ═══ Z05 — THE TRI-FOLD IN THE EDITORIAL FACE, THROUGH THE DOOR ══════════════════════════════════════════════════════════
async function z05Door() {
  section("Z05 · the listing tri-fold through the export door: both faces embedded, the description bound, a held line that invents nothing")
  const { S, D } = await modules()
  await guarded("Z05 POSITIVE · tri-fold export", async () => {
    const w = await world()
    const A = actor(UA, BA)
    const x = await exportPdf(w, A, "fp-brochure-trifold-listing", PHOTOA, LA)
    const text = x.ok ? norm(x.pages.join(" ")) : ""
    check(`Z05 POSITIVE · the tri-fold exports through createDesign → saveDesign → placeDesignQr → exportDesign and its PDF EMBEDS both licensed programs as FontFile2 — the text face and the display serif (${x.ok ? x.faces.join(", ") : x.error})`,
      x.ok && x.faces.some((f: string) => /Inter/i.test(f)) && x.faces.some((f: string) => /Newsreader/i.test(f)) && x.faces.every((f: string) => /Inter|Newsreader/i.test(f)), x.ok ? x.faces : x.error)
    check("Z05 POSITIVE · the tri-fold's story panel prints the LISTING'S OWN DESCRIPTION (listings.public_remarks) read back from the PDF — not a line asking the agent to describe the home",
      x.ok && text.includes("Morning light fills the open kitchen") && !PLACEHOLDER_GUIDANCE.some((re) => re.test(text)), x.ok ? text.slice(0, 200) : x.error)
    // tenant B has no description on file: the held line is composed only from its facts
    const wb = await world({ remarks: {} })
    const B = actor(UB, BB)
    const xb = await exportPdf(wb, B, "fp-brochure-trifold-listing", PHOTOB, LB)
    const tb = xb.ok ? norm(xb.pages.join(" ")) : ""
    const held = D.fieldShown ? heldOf("listing.description", BRANDS[BB], LISTING_FACTS[BB]) : null
    const lf = LISTING_FACTS[BB]
    check(`Z05 POSITIVE · NO DESCRIPTION ON FILE: the panel prints the HELD line (${JSON.stringify(held?.slice(0, 80))}) — composed only from the beds, baths, size, place and agent on file`,
      xb.ok && !!held && tb.includes(norm(held).slice(0, 60)), xb.ok ? tb.slice(0, 160) : xb.error)
    check("Z05 NEGATIVE · the held description INVENTS NOTHING: no dollar sign, no number the listing does not hold, no feature named",
      !!held && !/\$/.test(held) && inventedNumbers(held, [lf.beds, lf.baths, lf.sqft, lf.zip]).length === 0 && !/kitchen|pool|garage|view|renovat|updated/i.test(held), held)
    check("POSITIVE CONTROL: the invention finder names a price and a bedroom count the facts do not hold", inventedNumbers("Five bedrooms near $650,000 with 5 baths", [3, 2, 1840]).join(",") === "650000,5")
  })
  await guarded("Z05 NEGATIVE · the display program unreadable", async () => {
    const w = await world()
    const A = actor(UA, BA)
    const x = await exportPdf(w, A, "fp-brochure-trifold-listing", PHOTOA, LA, { displayFont: null })
    check("Z05 NEGATIVE · FAIL CLOSED: with the display program unreadable, the export REFUSES (naming the typeface) — nothing is hosted and the design row is untouched; a headline is never set in a face nobody measured",
      !x.ok && /typeface|display face/i.test(x.error) && x.hosted === 0 && x.untouched, { ok: x.ok, error: (x as any).error, hosted: x.hosted })
  })
  await guarded("Z05 · the PNG draws the display face as its own outlines", async () => {
    const AP = await artifactPdf()
    const doc = filledLocally(D.designTemplateById("fp-flyer-feature").build(), LA)
    const ctx = { brand: BRANDS[BA], listing: LISTING_FACTS[BA], images: {}, mode: "export" }
    const outline = AP.trueTypeOutliner(await AP.loadDisplayFont(ROOT))
    const withOutlines: string = D.pageSvg(doc, 0, { ...ctx, outline })
    const plain: string = D.pageSvg(doc, 0, ctx)
    const serifText = (s: string) => (s.match(/font-family="Newsreader/g) ?? []).length
    check(`Z05 POSITIVE · the export PNG's page SVG draws every display line as the embedded font's own glyph outlines (${serifText(withOutlines)} serif text runs left, ${(withOutlines.match(/<path/g) ?? []).length - (plain.match(/<path/g) ?? []).length} outline paths added) — the raster never depends on the server's fonts`,
      !!outline && serifText(plain) >= 2 && serifText(withOutlines) === 0 && (withOutlines.match(/<path/g) ?? []).length > (plain.match(/<path/g) ?? []).length)
    const png = await quiet(() => S.renderDesignPng(doc, 0, { ...ctx, images: {} }))
    check("Z05 POSITIVE · renderDesignPng rasterises a display-face page with the repository's display program (150 dpi of the trim)", png?.width === 1275, png?.width)
    let refused = "", rendered = false
    try { await quiet(() => S.renderDesignPng(doc, 0, { ...ctx, images: {}, displayFont: null })); rendered = true } catch (e) { refused = String((e as Error)?.message ?? e) }
    check("Z05 NEGATIVE · FAIL CLOSED: with the display program unreadable the PNG REFUSES (naming the typeface) instead of drawing the headline in a substitute face", !rendered && /typeface|display face/i.test(refused), refused || "rendered")
  })
  await guarded("Z05 · the print check and the save rule know the face", async () => {
    const s = "Coastal light, plainly told"
    const base = clone(D.designTemplateById("fp-flyer-feature").build())
    const probe = (face: "display" | null) => {
      const d = clone(base)
      // the probe stands alone on the page (the imprint kept): the only finding it can draw is its own measurement
      d.pages[0].layers = d.pages[0].layers.filter((l: any) => l.kind === "imprint")
      const lid = `zt2-probe-${face ?? "text"}`
      d.pages[0].layers.push({ kind: "text", id: lid, name: "Probe headline", text: s, x: 40, y: 300, w: oneLineW(s, 30, "display") + 2, h: 30 * 1.25, fontSize: 30, color: "ink", align: "left", ...(face ? { face } : {}) })
      return panelOf(filledLocally(d, LA), BRANDS[BA], { listing: LISTING_FACTS[BA], facts: { market: MARKET } }).findings.filter((f) => f.layerId === lid).map((f) => f.code)
    }
    const serif = probe("display"), sans = probe(null)
    check("Z05 POSITIVE · THE PRINT CHECK MEASURES THE SERIF: a headline sized to one line of the display face reads clean when set in it", serif.length === 0, serif)
    check("Z05 NEGATIVE · the same box set in the wider text face is CAUGHT as overflow — the check measures the face the line prints in, not one face for all", sans.includes("text_overflow"), sans)
    const w = await world()
    const A = actor(UA, BA)
    const c = await S.createDesign(A, { templateId: "fp-flyer-feature" }, w.deps())
    const r = c.ok ? await S.readDesign(A, c.id, w.deps()) : c
    const d = r.ok ? clone(r.doc) : null
    const target = d?.pages[0].layers.find((l: any) => l.kind === "text")
    if (target) target.face = "comic"
    const sv = d ? await S.saveDesign(A, { id: c.id, doc: d, baseRevision: r.revision }, w.deps()) : { ok: true }
    check("Z05 NEGATIVE · THE SAVE RULE refuses a typeface outside the two licensed faces, naming the layer — no unlicensed face can reach print", !sv.ok && /typeface/i.test(JSON.stringify(sv)) && !!target && JSON.stringify(sv).includes(target.name), sv.ok ? "accepted" : (sv.errors ?? [sv.error]).slice(0, 2))
  })
}

// ═══ Z06 — THE GALLERY ══════════════════════════════════════════════════════════════════════════════════════════════════
async function z06Gallery() {
  section("Z06 · every family: no guidance copy, a distinct signature, tenant colours, no tenant identity, zero findings across the catalogue")
  const { D } = await modules()
  await guarded("Z06 · copy", async () => {
    const all = D.DESIGN_TEMPLATES as any[]
    const hits = all.flatMap((t: any) => { const words = D.designWords(t.build()); return PLACEHOLDER_GUIDANCE.filter((re) => re.test(words)).map((re) => `${t.id}: ${re.source}`) })
    check(`Z06 POSITIVE · NO GUIDANCE COPY OF THE KINDS REMOVED: none of the ${all.length} templates prints one of the ${PLACEHOLDER_GUIDANCE.length} instruction patterns this lane replaced with bound fields or reader-facing words (e.g. "Describe the…", "Saturday 1–4 pm", "Your opening note", "Walk the reader…") — the slots with no record behind them are listed in BLIND SPOTS, not claimed`,
      all.length >= CATALOGUE_FLOOR && hits.length === 0, hits.slice(0, 8))
    check("POSITIVE CONTROL: the guidance finder catches each pattern's specimen", ["Replace with your photo", "Describe the home", "Saturday 1–4 pm", "Fill each row", "Photos: replace", "Start with the one number", "A feature a buyer can see", "Your opening note: two lines", "Walk the reader through", "Your title here", "Feature one", "Lorem ipsum", "Write the chapter here", "What and when, as the seller recorded it."].every((s) => PLACEHOLDER_GUIDANCE.some((re) => re.test(s))))
    const ids = new Set(D.DESIGN_TEMPLATES.map((t: any) => t.id))
    const nl = D.designTemplateById("fp-newsletter-market-letter")?.build()
    const sheet = D.designTemplateById("fp-property-sheet")?.build()
    // round 2 — NO SLOT DESCRIPTION: the letter prints none of the section model's own descriptions of a slot
    const ST = await load("lib/kernel/newsletter/section-types.ts")
    const descs = [...ST.ALL_SECTION_TYPES].filter((d: any) => d.key !== "custom").map((d: any) => String(d.description))
    const slotHits = (doc: any) => {
      const w = norm(D.designWords(doc))
      const named = doc.pages.flatMap((p: any) => p.layers.filter((l: any) => /^Slot: /.test(String(l.name))).map((l: any) => `layer ${l.name}`))
      return [...descs, ...SLOT_SPECIMENS].filter((dsc) => w.includes(norm(dsc))).concat(named)
    }
    const nlHits = nl ? slotHits(nl) : ["(no letter)"]
    check(`Z06 NEGATIVE · NO SLOT DESCRIPTION: the market letter prints none of the ${descs.length} section descriptions of the platform's section model nor any of the ${SLOT_SPECIMENS.length} slot lines it used to print, and no layer is a "Slot:" — each section prints its verified module (the issue's event and listing) or a held card in the reader's words`,
      descs.length >= 5 && nlHits.length === 0, nlHits.slice(0, 3))
    const specimen = nl ? { ...nl, pages: [{ ...nl.pages[0], layers: [...nl.pages[0].layers, { kind: "text", id: "slotprobe", name: "Slot probe", text: descs[0], x: 40, y: 40, w: 200, h: 20, fontSize: 10, color: "ink", align: "left" }] }, ...nl.pages.slice(1)] } : null
    const specimen2 = nl ? { ...nl, pages: [{ ...nl.pages[0], layers: [...nl.pages[0].layers, { kind: "text", id: "slotprobe2", name: "Slot: Local news", text: SLOT_SPECIMENS[0], x: 40, y: 80, w: 200, h: 20, fontSize: 10, color: "ink", align: "left" }] }, ...nl.pages.slice(1)] } : null
    check("POSITIVE CONTROL: the slot finder catches a section description, a slot line and a layer named as a slot, each set in a specimen page", !!specimen && slotHits(specimen).includes(descs[0]) && !!specimen2 && slotHits(specimen2).includes(SLOT_SPECIMENS[0]) && slotHits(specimen2).some((h: string) => h.startsWith("layer Slot:")))
    const home = D.designTemplateById("fp-box-home-description")?.build()
    const binds = (doc: any, f: string) => !!doc && doc.pages.some((p: any) => p.layers.some((l: any) => l.kind === "field" && l.field === f))
    check("Z06 POSITIVE · BOUND, NOT TYPED: the newsletter's note binds the agent's own bio, the property sheet and the home-description rooms page bind the listing's own description, the open-house sign binds the open-house date",
      ids.size >= CATALOGUE_FLOOR && binds(nl, "agent.bio") && binds(sheet, "listing.description") && binds(home, "listing.description") && binds(D.designTemplateById("fp-open-house-sign")?.build(), "listing.open_house"))
  })
  await guarded("Z06 · no empty rows", async () => {
    const cma = D.designTemplateById("fp-cma-slides")?.build()
    const rowLines = (doc: any) => doc.pages.flatMap((p: any) => p.layers.filter((l: any) => l.kind === "shape" && /^Row line/i.test(String(l.name))))
    // anchored on the record-shaped sales field being there: slides with no sales at all carry no rows and prove nothing
    const salesBound = !!cma && cma.pages.some((p: any) => p.layers.some((l: any) => l.kind === "field" && l.field === "cma.sales"))
    check("Z06 NEGATIVE · NO EMPTY RULED ROWS: the analysis slides carry no fixed table of ruled rows (the old five 'Row line' rules that printed blank under two sales) — the sales are ONE record-shaped field (cma.sales) whose rows are the record's",
      salesBound && rowLines(cma).length === 0, cma ? { rows: rowLines(cma).length, salesBound } : "no template")
    const spec = cma ? { ...cma, pages: [{ ...cma.pages[0], layers: [...cma.pages[0].layers, ...[1, 2, 3, 4, 5].map((i) => ({ kind: "shape", shape: "rule", id: `rowprobe${i}`, name: `Row line ${i}`, x: 0, y: 0, w: 10, h: 1, fill: "muted" }))] }, ...cma.pages.slice(1)] } : null
    check("POSITIVE CONTROL: the row finder counts the five ruled rows set in a specimen slide (on top of any the template has)", !!spec && !!cma && rowLines(spec).length === rowLines(cma).length + 5)
    const salesLayer = cma?.pages.flatMap((p: any) => p.layers).find((l: any) => l.kind === "field" && l.field === "cma.sales")
    const comp = (i: number) => ({ address: `${i} Fixture Row`, sold: `Nov ${i}, 2026`, price: `$${600 + i * 7},000`, rooms: "3 bd · 2 ba" })
    const marks = (n: number) => (D.expandDesignLayers([salesLayer], BRANDS[BA], LISTING_FACTS[BA], { cma: { asOf: "2026-12-01", attribution: "Sales records: RentCast", comps: Array.from({ length: n }, (_, i) => comp(i + 1)) } }, true) as any[])
    const markCount = (ls: any[]) => ls.filter((l) => /\.mark-\d+$/.test(String(l.id))).length
    const m2 = salesLayer ? marks(2) : [], m4 = salesLayer ? marks(4) : [], m0 = salesLayer ? marks(0) : []
    const heldTitle = (await load("lib/design-studio/template-copy.ts")).FAMILY_COPY?.market?.cmaHeldTitle
    check("Z06 POSITIVE · THE LIST IS AS LONG AS THE RECORD: two sourced sales draw two numbered rows, four draw four, none draws ZERO rows and one designed held panel (its title in the serif) — never blank rows",
      !!salesLayer && markCount(m2) === 2 && markCount(m4) === 4 && markCount(m0) === 0 && m0.some((l) => l.kind === "text" && l.text === heldTitle && l.face === "display") && m2.every((l) => /^[A-Za-z0-9_-]+\.[A-Za-z0-9-]+$/.test(String(l.id))),
      { m2: markCount(m2), m4: markCount(m4), m0: markCount(m0) })
  })
  await guarded("Z06 · held states", async () => {
    const heldKeys = [...(D.DESIGN_HELD_FIELDS ?? [])] as string[]
    const bad: string[] = []
    for (const b of [BA, BB, BC]) for (const f of heldKeys) for (const lst of [LISTING_FACTS[b], null]) {
      const h = heldOf(f, BRANDS[b], lst)
      if (h == null) continue
      const facts = lst ? [lst.beds, lst.baths, lst.sqft, lst.zip, BRANDS[b].phone] : [BRANDS[b].phone]
      if (/\$/.test(h) || inventedNumbers(h, facts).length || /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b\d{1,2}(:\d{2})?\s*(am|pm)\b/i.test(h)) bad.push(`${f}@${b.slice(0, 1)}: ${h}`)
    }
    check(`Z06 NEGATIVE · EVERY HELD LINE INVENTS NOTHING (${heldKeys.join(", ")} × three brands × with and without a listing): no dollar figure, no number off the record, no weekday or hour`,
      heldKeys.length >= 4 && ["listing.description", "agent.bio", "listing.open_house", "cma.source"].every((k) => heldKeys.includes(k)) && bad.length === 0, bad.slice(0, 4))
    const day = D.resolveField("listing.open_house", BRANDS[BA], { ...LISTING_FACTS[BA], openHouse: "2026-12-19" })
    check(`Z06 POSITIVE · the open-house date prints from the listing's record ("${day}") — computed from the stored date, never from today's clock`, day === "Saturday, December 19")
    const lid = D.designTemplateById("fp-property-sheet").build().pages[0].layers.find((l: any) => l.kind === "field" && l.field === "listing.description")
    const shown = lid ? D.fieldShown(lid, BRANDS[BC], { ...LISTING_FACTS[BC], description: LONG_C }) : null
    const lines = shown ? D.layoutText(shown.text, lid.fontSize, lid.w, lid.face).length : 999
    const lh = lid?.lineHeight ?? 1.2
    check(`Z06 POSITIVE · A LONG DESCRIPTION (${LONG_C.length} characters) is cut at a whole sentence to its box (${lines} lines in ${lid?.h} pt) — never mid-word, never past the box, the last sentence dropped`,
      !!shown && shown.cut === true && /[.!?]["”’)]*$/.test(shown.text) && !shown.text.includes("finale") && lines * lid.fontSize * lh - (lh - 1) * lid.fontSize <= lid.h + 0.5, shown ? { cut: shown.cut, tail: shown.text.slice(-60), lines } : null)
  })
  await guarded("Z06 · signatures", async () => {
    const zt = D.DESIGN_TEMPLATES.filter((t: any) => t.author === ZT_AUTHOR)
    const tok = (l: any): string[] => {
      const o: string[] = []
      if (l.kind === "shape") o.push(`shape:${l.shape}`)
      if (l.kind === "shape" && l.gradient) o.push("gradient")
      if (l.kind === "image" && l.role === "photo") o.push(`mask:${l.mask ?? "rect"}`)
      if (l.rotation) o.push("rotated")
      if ((l.kind === "text" || l.kind === "field") && l.face === "display") o.push(l.fontSize >= 200 ? "display:street" : l.fontSize >= 60 ? "display:poster" : "display")
      if (l.kind === "field" && /^(market|cma)\./.test(l.field)) o.push("bound:market")
      if (l.kind === "text" && /postage/i.test(l.text)) o.push("mailing-panel")
      return o
    }
    const fam: Record<string, Set<string>> = {}
    const per: Record<string, Array<Set<string>>> = {}
    for (const t of zt) { const f = familyOf(t); const s = new Set<string>(); for (const p of t.build().pages) for (const l of p.layers) for (const k of tok(l)) s.add(k); (fam[f] ??= new Set()); for (const k of s) fam[f].add(k); (per[f] ??= []).push(s) }
    const names = Object.keys(fam)
    const band = zt.filter((t: any) => t.build().pages.some((p: any) => p.layers.some((l: any) => l.kind === "shape" && /^(band|wave)$/.test(l.shape)))).map((t: any) => t.id)
    check(`Z06 NEGATIVE · NO SHARED MOTIF: no piece of the ${zt.length} premium templates draws the one wave band every family used to share`, zt.length >= ZT_FLOOR && band.length === 0, band)
    check("POSITIVE CONTROL: the motif finder sees a wave band in a specimen layer", [{ kind: "shape", shape: "band" }].some((l: any) => l.kind === "shape" && /^(band|wave)$/.test(l.shape)))
    const SIG: Record<string, (s: Set<string>) => boolean> = {
      "Signature Listing": (s) => s.has("gradient") && [...s].some((k) => k.startsWith("display")),
      "Guide Library": (s) => s.has("mask:arch"),
      "Presentation": (s) => s.has("display:poster") || s.has("rotated"),
      "Market Pulse": (s) => s.has("bound:market"),
      "Neighbor Mail": (s) => s.has("mailing-panel") && s.has("display"),
      "Street Signage": (s) => s.has("display:street"),
      "Tri-fold": (s) => s.has("display") && s.has("shape:icon"),
    }
    const missing = Object.entries(SIG).flatMap(([f, ok]) => (per[f]?.length && fam[f] ? (ok(fam[f]) ? [] : [f]) : [`${f} (no piece)`]))
    const pieceGaps = Object.entries(SIG).flatMap(([f, ok]) => (per[f] ?? []).filter((s) => !ok(s)).map(() => f))
    check(`Z06 POSITIVE · EACH FAMILY CARRIES ITS OWN DEVICE (judged on the family; pieces without it: ${pieceGaps.join(", ") || "none"}) — Signature Listing: a gradient scrim under a serif address; Guide Library: the arch-masked photograph; Presentation: poster serif or a turned spine; Market Pulse: figures bound to records; Neighbor Mail: a serif masthead and the mailing panel; Street Signage: the serif at street scale (≥ 200 pt); the tri-folds: serif heads over iconography (${names.length} families: ${names.join(", ")})`,
      names.length >= 7 && missing.length === 0, missing)
    const fp = names.map((f) => [...fam[f]].sort().join("|"))
    check("Z06 POSITIVE · DISTINCT SIGNATURES: no two families share the same visual fingerprint (shapes, masks, gradients, rotation, type scale, bound records)", new Set(fp).size === names.length && names.length >= 7, Object.fromEntries(names.map((f, i) => [f, fp[i]])))
  })
  await guarded("Z06 · colour roles and identity", async () => {
    const zt = D.DESIGN_TEMPLATES.filter((t: any) => t.author === ZT_AUTHOR)
    const leak: string[] = [], absent: string[] = []
    const hexes = (b: any) => [b.primary, b.secondary, b.accent].map((h: string) => h.toLowerCase())
    for (const t of zt) for (const [b, other] of [[BA, BB], [BB, BC], [BC, BA]]) {
      const d = filledLocally(t.build(), LISTING_FACTS[b].id)
      const svg = d.pages.map((_: any, i: number) => D.pageSvg(d, i, { brand: BRANDS[b], listing: LISTING_FACTS[b], images: {}, mode: "export" })).join("").toLowerCase()
      if (!svg.includes(BRANDS[b].primary.toLowerCase())) absent.push(`${t.id}@${b.slice(0, 1)}`)
      for (const h of hexes(BRANDS[other])) if (svg.includes(h)) leak.push(`${t.id}@${b.slice(0, 1)} carries ${h}`)
    }
    check(`Z06 POSITIVE · TENANT COLOURS DRIVE THE ROLES: every premium piece (${zt.length}) under each of three brands draws in its OWN primary and carries none of another brand's three colours`, zt.length >= ZT_FLOOR && absent.length === 0 && leak.length === 0, { absent: absent.slice(0, 4), leak: leak.slice(0, 4) })
    const src = codeKeepStrings("lib/design-studio/design-document.ts")
    const builders = ["signatureFlyer", "signatureCarousel", "signatureStory", "signatureThumb", "signatureSheet", "marketInfographic", "marketSlides", "marketEmailHeader", "mailNeighbor", "mailJustListed", "guideBooklet", "guideMagnet", "presentationDeck", "presentationBuyer", "signageOpenHouse", "signageJustListed"]
    const bodyOf = (name: string) => { const i = src.indexOf(`function ${name}(`); if (i < 0) return null; const j = src.indexOf("\nfunction ", i + 10); return src.slice(i, j < 0 ? undefined : j) }
    const bodies = builders.map((n) => [n, bodyOf(n)] as const)
    const HEX = /["'`]#[0-9a-fA-F]{3,8}["'`]/
    const hard = bodies.filter(([, b]) => b && HEX.test(b)).map(([n]) => n)
    check(`Z06 POSITIVE · NO HARDCODED COLOUR in the ${builders.length} family builders — every fill is a brand token (brand:primary|secondary|accent, ink, paper, muted, white)`, bodies.every(([, b]) => !!b) && hard.length === 0, { missing: bodies.filter(([, b]) => !b).map(([n]) => n), hard })
    check("POSITIVE CONTROL: the colour finder catches a quoted hex colour in a specimen builder", HEX.test(`shp("Band", "rect", 0, 0, 10, 10, "#0b3d5c")`) && !HEX.test(`shp("Band", "rect", 0, 0, 10, 10, "brand:primary")`))
    const words = D.DESIGN_TEMPLATES.map((t: any) => D.designWords(t.build())).join(" ") + raw("lib/design-studio/template-copy.ts")
    check("Z06 POSITIVE · NO TENANT IDENTITY (kept) in the catalogue's words or its copy module (the reference artwork's subscriber, brand and slogan)", !REF_IDENTITY.test(words))
    check("POSITIVE CONTROL: the identity finder catches the reference artwork's names in a specimen", REF_IDENTITY.test("Presented by Deborah Kling") && REF_IDENTITY.test("AXEN Realty") && REF_IDENTITY.test("Your Home Sold Guaranteed"))
  })
  await guarded("Z06 · the whole catalogue prints clean", async () => {
    const all = D.DESIGN_TEMPLATES as any[]
    const bad: string[] = []
    let reports = 0
    for (const t of all) for (const b of [BA, BB, BC]) {
      const raw0 = t.build()
      const v = D.validateDesignStructure(raw0, BRANDS[b])
      if (!v.ok) bad.push(`${t.id}@${b.slice(0, 1)} SAVE ${v.errors[0]}`)
      // (round QZ pass 2, lane FQ2: a template is filled from the design the store CREATES for that kit — createDesign hides the logo
      // slots of a kit with no logo (designWithoutMissingLogo), and the print check now names a SHOWN empty logo slot, which the export
      // always refused. The assertion — zero findings — is unchanged.)
      const q = panelOf(filledLocally(typeof D.designWithoutMissingLogo === "function" ? D.designWithoutMissingLogo(raw0, BRANDS[b]) : raw0, LISTING_FACTS[b].id), BRANDS[b], { listing: LISTING_FACTS[b], facts: { market: MARKET } })
      reports++
      for (const f of q.findings) bad.push(`${t.id}@${b.slice(0, 1)} p${f.page} ${f.level} ${f.code}`)
      if (q.more) bad.push(`${t.id}@${b.slice(0, 1)} …${q.more} more`)
    }
    check(`Z06 POSITIVE · THE WHOLE CATALOGUE (${all.length} templates, the older guides, kits and newsletters included) passes the save rule and reads "no finding" on the print check under three unrelated brands — no overflow, collision, covered word or low contrast (${reports} reports)`,
      all.length >= CATALOGUE_FLOOR && bad.length === 0, bad.slice(0, 8))
    const d = clone(D.designTemplateById("fp-seller-guide").build())
    const tl = d.pages[1].layers.find((l: any) => l.kind === "text" && l.fontSize >= 14)
    if (tl) tl.color = "brand:secondary"
    const q = panelOf(filledLocally(d, LA), BRANDS[BB], { listing: LISTING_FACTS[BB], facts: { market: MARKET } })
    check("POSITIVE CONTROL: the same check names a heading recoloured to a pale brand colour on paper (low contrast) — the finder sees the defect it was written for", !!tl && q.findings.some((f) => f.code === "contrast" && f.layerId === tl.id), q.findings.map((f) => f.code))
  })
}

// ═══ Z06 — THE AGENT'S BIO AND THE ANALYSIS'S SALES, THROUGH THE DOOR ═══════════════════════════════════════════════════════
async function z06Door() {
  section("Z06 · the agent's own bio and the analysis's own sourced sales, read by the export door — a refused read refuses")
  const { S, D } = await modules()
  await guarded("Z06 · bio", async () => {
    const w = await world()
    const x = await exportPdf(w, actor(UA, BA), "fp-postcard-neighbor", PHOTOA, LA)
    const t = x.ok ? norm(x.pages.join(" ")) : ""
    check("Z06 POSITIVE · the neighbor postcard prints the AGENT'S OWN BIO (agents.bio for the design's owner, pinned to the session's brokerage) — and never the same user's row under another brokerage",
      x.ok && t.includes("Morgan has walked these streets for eleven years") && !t.includes("another brokerage"), x.ok ? t.slice(0, 200) : x.error)
    const wr = await world({ refuse: { agents: "permission denied for table agents" } })
    const xr = await exportPdf(wr, actor(UA, BA), "fp-postcard-neighbor", PHOTOA, LA)
    check("Z06 NEGATIVE · FAIL CLOSED: the bio read REFUSED → the export refuses saying so; nothing is hosted, the row is untouched (a refusal never prints as 'no bio')",
      !xr.ok && /bio could not be read/i.test(xr.error) && xr.hosted === 0 && xr.untouched, { ok: xr.ok, error: (xr as any).error })
    const xb = await exportPdf(await world(), actor(UB, BB), "fp-postcard-neighbor", PHOTOB, LB)
    const tb = xb.ok ? norm(xb.pages.join(" ")) : ""
    const held = D.fieldShown ? heldOf("agent.bio", BRANDS[BB], LISTING_FACTS[BB]) : null
    check(`Z06 POSITIVE · NO BIO ON FILE: the card prints the held line (${JSON.stringify(held?.slice(0, 70))}) — never a line asking the agent to write one`, xb.ok && !!held && tb.includes(norm(held).slice(0, 40)) && !PLACEHOLDER_GUIDANCE.some((re) => re.test(tb)), xb.ok ? tb.slice(0, 160) : xb.error)
  })
  await guarded("Z06 · sales", async () => {
    const w = await world()
    const x = await exportPdf(w, actor(UA, BA), "fp-cma-slides", PHOTOA, LA)
    const t = x.ok ? norm(x.pages.join(" ")) : ""
    check("Z06 POSITIVE · THE RECENT SALES print from tenant A's own analysis (cma_reports → cma_comparables): address, sale date, recorded sale price and rooms, with the source's attribution line",
      x.ok && ["18 Pier Road", "Nov 14, 2026", "$598,000", "4 Gull Lane", "$642,500"].every((s) => t.includes(s)) && /RentCast/i.test(t), x.ok ? t.slice(0, 260) : x.error)
    const leaked = ["Unsourced Way", "Noneprovider Court", "Nodate Street", "Noprice Row", "Othertenant Lane", "$999,000", "$701,000"].filter((s) => t.includes(s))
    // anchored on the sourced rows printing: an export that prints no table at all proves nothing about which rows it drops
    check("Z06 NEGATIVE · THE VERIFIED-FIELD CONTRACT: beside the sourced sales, a sale with no recorded source, the 'none' provider, no sale date or no sale price NEVER prints — and another brokerage's newer analysis of the same listing id is never read",
      x.ok && t.includes("18 Pier Road") && t.includes("4 Gull Lane") && leaked.length === 0, leaked)
    const dollars = [...t.matchAll(/\$\s?[\d,]{4,}/g)].map((m) => m[0].replace(/\s/g, ""))
    check(`Z06 NEGATIVE · NO SELLER-SPECIFIC DOLLAR FIGURE: every dollar amount on the analysis slides is a recorded sale of ANOTHER home (${dollars.join(", ")}) — no estimate, range or net for the seller's home is printed`,
      x.ok && dollars.length >= 2 && dollars.every((d) => ["$598,000", "$642,500"].includes(d)), dollars)
    check("POSITIVE CONTROL: the dollar finder reads a seller's figure in a specimen", [..."Your home: $615,000 to $640,000".matchAll(/\$\s?[\d,]{4,}/g)].length === 2)
    const wr = await world({ refuse: { cma_comparables: "permission denied for table cma_comparables" } })
    const xr = await exportPdf(wr, actor(UA, BA), "fp-cma-slides", PHOTOA, LA)
    check("Z06 NEGATIVE · FAIL CLOSED: the sales read REFUSED → the export refuses saying so; nothing is hosted (a refusal never prints as an empty table)",
      !xr.ok && /recent sales could not be read/i.test(xr.error) && xr.hosted === 0 && xr.untouched, { ok: xr.ok, error: (xr as any).error })
    const xn = await exportPdf(await world(), actor(UB, BB), "fp-cma-slides", PHOTOB, LB)
    const tn = xn.ok ? norm(xn.pages.join(" ")) : ""
    const heldTitle = (await load("lib/design-studio/template-copy.ts")).FAMILY_COPY?.market?.cmaHeldTitle as string | undefined
    check("Z06 POSITIVE · NO ANALYSIS ON FILE: the slide prints the designed held panel with the held source line (never blank ruled rows), and the export warns why — no figure is typed in",
      xn.ok && tn.includes("No recent sale with a recorded price, date and source is on file") && !!heldTitle && tn.includes(norm(heldTitle)) && !/\$\s?[\d,]{4,}/.test(tn) && xn.warnings.some((s: string) => /No recent sale/i.test(s)), xn.ok ? { t: tn.slice(0, 200), warnings: xn.warnings } : xn.error)
  })
  await guarded("Z06 · the issue's verified sections through the door", async () => {
    const C = await load("lib/design-studio/template-copy.ts")
    const ST = await load("lib/kernel/newsletter/section-types.ts")
    const bindIssue = (issueId: string) => (d: any) => { d.bindings.issueId = issueId }
    const x = await exportPdf(await world(), actor(UA, BA), "fp-newsletter-market-letter", PHOTOA, LA, {}, bindIssue(ISSUE_A))
    const t = x.ok ? norm(x.pages.join(" ")) : ""
    check("Z06 POSITIVE · THE ISSUE'S VERIFIED EVENT prints from the record lane ZN's writer stored on the bound issue (newsletter_campaigns.content → editorialFromStoredIssue): its title, its exact day, its place and 'Source: <the public source>' — and the listing card prints the HELD sentence ZN stored for it, word for word",
      x.ok && [EVENT.title, EVENT.place, `Source: ${EVENT.sourceName}`, "December 19", ZN_HELD_LISTING].every((w) => t.includes(norm(w))), x.ok ? t.slice(0, 300) : x.error)
    check("Z06 NEGATIVE · THE TENANT PIN: a row with the SAME issue id under another brokerage (listed first) is never read — its event never prints",
      x.ok && t.includes(EVENT.title) && !t.includes("Othertenant Regatta") && !t.includes("Another Harbor"))
    const descs = [...ST.ALL_SECTION_TYPES].filter((d: any) => d.key !== "custom").map((d: any) => String(d.description))
    const printed = [...descs, ...SLOT_SPECIMENS].filter((dsc) => t.includes(norm(dsc)))
    check(`Z06 NEGATIVE · NO SLOT DESCRIPTION IN THE EXPORT: none of the ${descs.length} section descriptions of the platform's section model and none of the ${SLOT_SPECIMENS.length} old slot lines prints on the exported letter (a section prints its verified module or a held card that speaks to the reader)`,
      x.ok && descs.length >= 5 && printed.length === 0, printed.slice(0, 3))
    const wr = await world({ refuseIssueContent: "permission denied for column content" })
    const xr = await exportPdf(wr, actor(UA, BA), "fp-newsletter-market-letter", PHOTOA, LA, {}, bindIssue(ISSUE_A))
    check("Z06 NEGATIVE · FAIL CLOSED: the issue's stored sections REFUSED (the issue list still answers) → the export refuses saying so; nothing is hosted, the row is untouched (a refusal never prints as 'nothing verified')",
      !xr.ok && /verified sections could not be read/i.test(xr.error) && xr.hosted === 0 && xr.untouched, { ok: xr.ok, error: (xr as any).error })
    const xp = await exportPdf(await world(), actor(UA, BA), "fp-newsletter-market-letter", PHOTOA, LA, {}, bindIssue(ISSUE_PLAIN))
    const tp = xp.ok ? norm(xp.pages.join(" ")) : ""
    const heldEvent = C.NEWSLETTER_COPY?.held?.local_event as string | undefined
    check("Z06 POSITIVE · AN ISSUE WITH NO RECORD: the event section prints the studio's held sentence (never an invented event, never the slot's description) and the export warns that the issue carries no verified sections",
      xp.ok && !!heldEvent && tp.includes(norm(heldEvent).slice(0, 48)) && !tp.includes(EVENT.title) && xp.warnings.some((w: string) => /no verified sections/i.test(w)), xp.ok ? { t: tp.slice(0, 200), warnings: xp.warnings } : xp.error)
  })
  await guarded("Z06 · open house through the door", async () => {
    const x = await exportPdf(await world({ openHouse: { [BA]: "2026-12-19" } }), actor(UA, BA), "fp-open-house-sign", PHOTOA, LA)
    const t = x.ok ? norm(x.pages.join(" ")) : ""
    const xn = await exportPdf(await world(), actor(UB, BB), "fp-open-house-sign", PHOTOB, LB)
    const tn = xn.ok ? norm(xn.pages.join(" ")) : ""
    check("Z06 POSITIVE · the open-house sign prints the listing's stored open-house day (listings.open_house_event_date) in the serif — and with none on file, an invitation that claims no day and no hour",
      x.ok && t.includes("Saturday, December 19") && xn.ok && tn.includes("Come in and look around") && !/\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b|\b\d{1,2}\s*(am|pm)\b/i.test(tn), { a: x.ok ? t.slice(0, 120) : x.error, b: xn.ok ? tn.slice(0, 120) : xn.error })
  })
  await guarded("Z06 · the editor previews what prints", async () => {
    const w = await world()
    const A = actor(UA, BA)
    const c = await S.createDesign(A, { templateId: "fp-cma-slides" }, w.deps())
    const r0 = c.ok ? await S.readDesign(A, c.id, w.deps()) : c
    const d = r0.ok ? clone(r0.doc) : null
    if (d) d.bindings.listingId = LA
    const s = d ? await S.saveDesign(A, { id: c.id, doc: d, baseRevision: r0.revision }, w.deps()) : { ok: false }
    const r = s.ok ? await S.readDesign(A, c.id, w.deps()) : s
    check("Z06 POSITIVE · readDesign hands the editor a PREVIEW of the bound listing's recent sales (the same sourced rows the export prints), keyed to the listing it was read for",
      r.ok && r.preview?.listingId === LA && (r.preview?.cma?.comps ?? []).map((x: any) => x.address).join("|") === "18 Pier Road|4 Gull Lane", r.ok ? r.preview : r.error)
    const wr = await world({ refuse: { cma_comparables: "permission denied for table cma_comparables" } })
    const c2 = await S.createDesign(A, { templateId: "fp-cma-slides" }, wr.deps())
    const r2a = c2.ok ? await S.readDesign(A, c2.id, wr.deps()) : c2
    const d2 = r2a.ok ? clone(r2a.doc) : null
    if (d2) d2.bindings.listingId = LA
    const s2 = d2 ? await S.saveDesign(A, { id: c2.id, doc: d2, baseRevision: r2a.revision }, wr.deps()) : { ok: false }
    const r2 = s2.ok ? await S.readDesign(A, c2.id, wr.deps()) : s2
    check("Z06 NEGATIVE · an unreadable sales read PREVIEWS BLANK (preview.cma null) and the design still opens — the preview never invents rows, and the export door re-reads and refuses (above)",
      r2.ok && r2.preview?.listingId === LA && r2.preview?.cma === null, r2.ok ? r2.preview : r2.error)
    const ed = blankStrings(stripComments(raw("app/dashboard/marketing/studio/components/design-studio-editor.tsx")))
    const edS = codeKeepStrings("app/dashboard/marketing/studio/components/design-studio-editor.tsx")
    const calls = (ed.match(/printQaPanelHtml\(/g) ?? []).length
    check("Z06 POSITIVE · (source supplement) the editor's print check is MEMOISED and measured on the preview's facts: one printQaPanelHtml call, inside useMemo, given { pageIndex, listing, facts }; the facts come from the opened preview only when it was read for the bound listing",
      calls === 1 && /useMemo\(\s*\(\)\s*=>\s*\(?[^;]*printQaPanelHtml\(\s*doc,\s*brand,\s*\{[^}]*\bfacts\b/.test(ed) && /preview[^;]*listingId\s*===\s*listing\.id/.test(ed), { calls })
    // The Typeface control's options come from the ONE face vocabulary (CLAUDE.md §6): DESIGN_FACES, each named by FACE_LABEL in
    // design-document.ts. Before round Z's integration the editor spelled the pair inline ([["text","Inter"],["display","Serif"]]) while
    // FACE_LABEL sat unread beside it — two spellings of one list. The check reads the editor's options AND the vocabulary they name.
    const ddS = codeKeepStrings("lib/design-studio/design-document.ts")
    const faceOptions = /label="Typeface"[^\n]*options=\{DESIGN_FACES\.map\([^\n]*FACE_LABEL\[f\]/.test(edS)
      && /DESIGN_FACES\s*=\s*\[\s*"text"\s*,\s*"display"\s*\]/.test(ddS) && /FACE_LABEL\b[^=\n]*=\s*\{[^}]*\bdisplay:\s*"Serif"/.test(ddS)
    check("Z06 POSITIVE · (source supplement) the editor offers the TYPEFACE choice (the text face or the serif) and draws an edited line in its own face", /face:\s*"display"/.test(edS) && faceOptions && /faceFamily\(editLayer\.face\)/.test(ed), { faceOptions })
  })
}

async function main() {
  console.log(`wave159-zt2-guard — root: ${ROOT}`)
  await modules().catch(() => null)
  await z05Face()
  await z05Door()
  await z06Gallery()
  await z06Door()
  const net = G.__ZT2.net.length
  check("NO NETWORK: every outbound request is refused by the proof, and none was attempted", net === 0, G.__ZT2.net.slice(0, 5))
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_ZT2_PASS" : "WAVE159_ZT2_FAIL")
  console.log([
    "BLIND SPOTS:",
    " - SIMULATED: in-memory database and storage (scripts/in-memory-supabase.ts); invented brands, photos, listings, bios and sales; no live row, no provider.",
    " - AWARD QUALITY IS A JUDGEMENT: this guard proves the measurable half (no guidance copy, a declared device per family, distinct fingerprints, tenant colours, zero print findings); the 25-point scores are a reviewer's, in the lane report, re-scored from the renders.",
    " - The serif's look on press (ink spread at small sizes, paper) is OWNER-HELD: a proof print is the only check of that.",
    " - Distinct signatures are judged on declared devices and layer fingerprints, not on pixels; two families could still read alike to a person.",
    " - HELD, NOT BOUND: the market letter's local news, neighborhood spotlight, mortgage rates, client testimonial and community sections have no verified module in lane ZN's editorial record (its record carries an event and a listing only), and the home description's updates have no structured record in the studio — each prints a HELD card in the reader's words, never a slot description; they fill only when a record exists for them.",
    " - The editor's preview of the issue's event and listing shows their held state: the issue's stored sections are read by the export door, not by readDesign's preview.",
    " - The event's day is the record's YYYY-MM-DD formatted in the studio; whether that day is still ahead at print time is the newsletter writer's check (ZN), not re-judged here.",
  ].join("\n"))
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log(`\n${passed} passed, ${failed + 1} failed`); console.log("WAVE159_ZT2_FAIL"); process.exit(1) })
