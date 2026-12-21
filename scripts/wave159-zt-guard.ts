#!/usr/bin/env tsx
/**
 * scripts/wave159-zt-guard.ts — wave 159 round Z, lane ZT. THE PRINTED SHEET, THE PRINT CHECK AND THE PREMIUM GALLERY.
 *
 * Gates (named as DIRECTIVE §8 defines them): Z04 — the code and rendered side of the printed tri-fold (the physical print,
 * fold and measure is OWNER-HELD): the printer's real roll-fold sheet (a 3.625 in tuck panel against two 3.6875 in panels,
 * mirrored between the two sides, 0.125 in bleed, safe zones, the fold map, folded and unfolded previews) and THE PRINT CHECK
 * that verifies it before anything is printed (what crosses a crease, the trim or a code's quiet zone, fine print, photo
 * resolution, the imprint — a blocker refuses save, export and approval; a near miss is a warning that never blocks; the
 * panel the editor mounts); Z05 — the tri-fold's structure (§2C: a promise and hero on the cover, contact, code and imprint
 * on the back, five steps on the flap, preparation, market education without invented numbers and the plan inside, a
 * differentiated call to action; a blank panel or fine print on the cover is named); Z06 (at least six template families
 * beyond the tri-fold, every template valid under three unrelated brands with no word clipped, covered or colliding, no
 * tenant identity in code); and the print half of Z17 (the PDF's trim and bleed boxes, the opt-in printer's marks — crop
 * marks and fold marks in a tagged slug — and the box kit's tri-fold panels on the real widths).
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-zt-guard.ts
 * Base: W159ZT_ROOT=<base tree> … (the same checks against the pre-lane tree; every check that needs a ZT module fails there).
 *
 * Every refusal is driven through the real session-door bodies (lib/design-studio/design-store.ts: createDesign, saveDesign,
 * placeDesignQr, requestDesignApproval, exportDesign) on scripts/in-memory-supabase.ts, and the receipts are read back from the
 * rows; the PDFs and PNGs are read back from their BYTES (pdf-lib, pdf-parse, sharp).
 *
 * SIMULATED: in-memory database and storage; every network request is counted and refused; the brands, photos, listings and
 * codes are invented here (none is a real tenant, none is the owner's reference artwork's subscriber).
 */
import { existsSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase } from "./in-memory-supabase"
// PROOF REACH: these modules are loaded at runtime (load() below) so the static import graph cannot see them; the erased
// type-only imports state the dependency (no runtime effect).
import type {} from "../lib/design-studio/design-document"
import type {} from "../lib/design-studio/template-copy"
import type {} from "../lib/documents/artifact-pdf"

const ROOT = process.env.W159ZT_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const codeKeepStrings = (f: string) => stripComments(raw(f))
const code = (f: string) => blankStrings(stripComments(raw(f)))
/** A block that throws (a module or an export absent at base) is ONE failed check named for what it proves — never a silent skip. */
async function guarded(name: string, fn: () => Promise<void>) {
  try { await fn() } catch (e) { check(`${name} — could not run: ${(e as Error)?.message?.slice(0, 160) ?? String(e)}`, false) }
}

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__ZT = { net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
}
globalThis.fetch = (async (url: unknown) => { G.__ZT.net.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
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
const load = async (p: string): Promise<any> => { if (!existsSync(join(ROOT, p))) throw new Error(`${p} does not exist in ${ROOT} (absent at base)`); return import(pathToFileURL(join(ROOT, p)).href) }
const quiet = async <T = any,>(fn: () => Promise<T>): Promise<T> => {
  const w = console.warn, e = console.error, l = console.log
  console.warn = () => {}; console.error = () => {}; console.log = () => {}
  try { return await fn() } finally { console.warn = w; console.error = e; console.log = l }
}
const req = createRequire(join(process.cwd(), "package.json"))
const sharp = req("sharp")
const pdfLib = req("pdf-lib")
/** Every page's words with where they print (x, y in PDF points) — read back from the BYTES. */
async function pdfItems(bytes: Uint8Array): Promise<Array<Array<{ s: string; x: number; y: number; w: number }>>> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: Array<Array<{ s: string; x: number; y: number; w: number }>> = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => { const tc = await pd.getTextContent({ normalizeWhitespace: true }); pages.push(tc.items.filter((i: any) => String(i.str ?? "").trim()).map((i: any) => ({ s: String(i.str), x: i.transform[4], y: i.transform[5], w: Number(i.width) || 0 }))); return "" },
  }))
  return pages
}
const pageText = (items: Array<{ s: string }>) => items.map((i) => i.s).join(" ").replace(/\s+/g, " ")
/** A page's content streams, decoded (pdf-lib), as text — where the marks' operators are read. */
function contentOf(pd: any, page: any): string {
  const c = page.node.get(pdfLib.PDFName.of("Contents"))
  const refs = c instanceof pdfLib.PDFArray ? c.asArray() : [c]
  return refs.map((r: any) => {
    const s = pd.context.lookup(r)
    if (s instanceof pdfLib.PDFRawStream) return Buffer.from(pdfLib.decodePDFRawStream(s).decode()).toString("latin1")
    if (s && typeof s.getUnencodedContents === "function") return Buffer.from(s.getUnencodedContents()).toString("latin1")
    return ""
  }).join("\n")
}
const box = (b: { x: number; y: number; width: number; height: number }) => [b.x, b.y, b.width, b.height].map((v) => Math.round(v * 100) / 100)

// ── fixtures (invented; three unrelated brands, none of them a real tenant) ──────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-00000000159e`
const BA = id("a", 1), BB = id("b", 1), BC = id("c", 1)
const UA = id("1", 1), UB = id("2", 1), UC = id("3", 1)
const LA = id("4", 1), LB = id("4", 2), LC = id("4", 3)
const PHOTOA = id("5", 1), LOWRES = id("5", 2), PHOTOB = id("5", 3), PHOTOC = id("5", 4)
const QR_POOL: Record<string, string[]> = { [BA]: [id("6", 1), id("6", 2), id("6", 3), id("6", 4)], [BB]: [id("6", 5), id("6", 6)], [BC]: [id("6", 7), id("6", 8), id("6", 9)] }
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
const MARKET = { zip: "32550", asOf: "2026-12-01", source: "Market twin reading (fixture)", figures: { active_listings: "142", new_listings_30d: "38", median_asking_price: "$589,000", avg_days_on_market: "41" } }
/** The rule's floor, not today's count: the two tri-folds plus at least six families of at least two pieces each (brief Z06). */
const ZT_FLOOR = 2 + 6 * 2
/** The owner's reference artwork names a subscriber, a brand and a slogan; none may ever reach product code or a template. */
const REF_IDENTITY = /kling|axen|deborah|your\s+home\s+sold\s+guaranteed/i
const scene = (sky: string, ground: string, house: string, w: number, h: number) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 300"><rect width="400" height="300" fill="${sky}"/><rect y="210" width="400" height="90" fill="${ground}"/><polygon points="120,150 200,90 280,150" fill="${house}"/><rect x="135" y="150" width="130" height="80" fill="${house}"/></svg>`)
const jpeg = async (svg: Buffer) => new Uint8Array(await sharp(svg).jpeg({ quality: 85 }).toBuffer())
const logoPng = async () => new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#ffffff"/><path d="M40 150 L100 50 L160 150 Z" fill="#0b3d5c"/></svg>`)).png().toBuffer())

async function world() {
  const files: Record<string, Uint8Array> = {
    [`${STORE}/a/photo.jpg`]: await jpeg(scene("#6fb3d8", "#5a8a4a", "#d9d2c3", 2400, 1800)),
    [`${STORE}/a/lowres.jpg`]: await jpeg(scene("#6fb3d8", "#5a8a4a", "#d9d2c3", 320, 240)),
    [`${STORE}/b/photo.jpg`]: await jpeg(scene("#9cc6a0", "#3f6b3f", "#efe6d6", 2400, 1800)),
    [`${STORE}/c/photo.jpg`]: await jpeg(scene("#c9a0dc", "#6b4f7a", "#fbe7de", 2400, 1800)),
    [`${STORE}/a/logo.png`]: await logoPng(),
  }
  const img = (idv: string, b: string, u: string, url: string) => ({ id: idv, brokerage_id: b, agent_user_id: u, visibility_scope: "agent", asset_type: "image", asset_name: "Fixture photo", asset_url: url, thumbnail_url: null, rights: { source: "tenant_upload", attribution: "Photo taken by the agent (fixture)" }, generation_model: null, metadata: {}, approval_status: "approved" })
  const db = memSupabase({
    marketing_assets: [img(PHOTOA, BA, UA, `${STORE}/a/photo.jpg`), img(LOWRES, BA, UA, `${STORE}/a/lowres.jpg`), img(PHOTOB, BB, UB, `${STORE}/b/photo.jpg`), img(PHOTOC, BC, UC, `${STORE}/c/photo.jpg`)],
    listings: Object.entries(LISTING_FACTS).map(([b, l]) => ({ id: l.id, brokerage_id: b, address: l.address, city: l.city, state: l.state, list_price: l.price, bedrooms: l.beds, bathrooms: l.baths, sqft: l.sqft, deleted_at: null })),
    listing_media: [],
    qr_codes: Object.entries(QR_POOL).flatMap(([b, ids]) => ids.map((q, i) => ({ id: q, slug: `zt-${b.slice(0, 1)}-${i}`, brokerage_id: b, is_active: true }))),
  }, { uuidIds: true })
  const stored: Array<{ path: string; bytes: Uint8Array; contentType: string }> = []
  const brandOverride: Record<string, any> = {}
  const minted: Record<string, number> = {}
  const deps = (over: Record<string, unknown> = {}) => ({
    client: db as any,
    now: new Date("2026-12-12T19:00:00Z"),
    brand: async (actor: any, owner: string) => ({ ...BRANDS[BRAND_OF_USER[owner] ?? actor.brokerageId], ...(brandOverride[owner] ?? {}) }),
    fetchImage: async (u: string) => files[u] ?? null,
    host: async (_s: unknown, path: string, bytes: Uint8Array, contentType: string) => { stored.push({ path, bytes, contentType }); return `docref://documents/${path}` },
    mintQr: async (args: any) => {
      const pool = QR_POOL[args.brokerageId] ?? []
      const n = minted[args.brokerageId] = (minted[args.brokerageId] ?? -1) + 1
      const q = pool[n % pool.length]
      return { status: "placed", qrCodeId: q, slug: `zt-${String(args.brokerageId).slice(0, 1)}-${n % pool.length}`, scanUrl: `https://app.example.test/qr/zt-${String(args.brokerageId).slice(0, 1)}-${n % pool.length}` }
    },
    listingScope: async (_svc: unknown, actor: any) => ({ ok: true, apply: (q: any) => q.eq("brokerage_id", actor.brokerageId) }),
    oversees: async () => ({ ok: false, error: "You can't edit another agent's design." }),
    ...over,
  })
  return { db, files, stored, deps, brandOverride }
}
const actor = (userId: string, brokerageId: string, userType = "agent") => ({ userId, brokerageId, userType, agentId: null })
const rowOf = (db: any, idv: string) => db.tables.marketing_assets.find((r: any) => r.id === idv)
const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x))

let S: any = null, D: any = null, TC: any = null, AP: any = null
async function modules() {
  if (!S) { S = await load("lib/design-studio/design-store.ts"); D = await load("lib/design-studio/design-document.ts") }
  return { S, D }
}
async function templateCopy() { if (!TC) TC = await load("lib/design-studio/template-copy.ts"); return TC }
async function artifactPdf() { if (!AP) AP = await load("lib/documents/artifact-pdf.ts"); return AP }

/** A design opened through the door, every photo filled from the tenant's own media, the listing bound, every code PLACED
 *  through the one minter door — the state a real agent saves before exporting. Returns the design id and the stored revision. */
async function openFilled(w: any, A: any, templateId: string, photo: string, listingId: string) {
  const c = await S.createDesign(A, { templateId }, w.deps())
  if (!c.ok) return { ok: false as const, error: c.error, step: "create" }
  const r = await S.readDesign(A, c.id, w.deps())
  if (!r.ok) return { ok: false as const, error: r.error, step: "read" }
  const d = clone(r.doc)
  d.bindings.listingId = listingId
  const brand = BRANDS[A.brokerageId]
  for (const p of d.pages) for (const l of p.layers) {
    if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: photo }
    if (l.kind === "image" && l.role === "logo" && !brand.logoUrl) l.hidden = true
  }
  const s = await S.saveDesign(A, { id: c.id, doc: d, baseRevision: r.revision }, w.deps())
  if (!s.ok) return { ok: false as const, error: s.error, errors: s.errors, step: "save" }
  let revision = s.revision
  for (const [pi, p] of d.pages.entries()) for (const l of p.layers) if (l.kind === "qr") {
    const q = await S.placeDesignQr(A, { id: c.id, pageIndex: pi, layerId: l.id, destinationUrl: "https://companion.example.test/seller-plan" }, w.deps())
    if (!q.ok) return { ok: false as const, error: q.error, step: `qr ${l.id}` }
    revision = q.revision
  }
  return { ok: true as const, id: c.id, revision }
}
/** Exactly one reason given — the probe's own (a refusal for some other defect would prove nothing). */
const onlyReason = (s: any, re: RegExp) => !s.ok && (s.errors ?? [s.error]).length === 1 && re.test((s.errors ?? [s.error])[0])
/** Save a mutated copy of the stored design; report whether it was refused and whether the row (and the write log) stayed put.
 *  `isolate`: a probe the door ACCEPTED (as the base tree does) is rolled back on the in-memory row, so the next probe starts
 *  from the same stored design and each refusal is judged on its own defect, never on an earlier probe's leftovers. */
async function trySave(w: any, A: any, designId: string, mutate: (d: any) => void, isolate = false) {
  const row = rowOf(w.db, designId)
  const before = JSON.stringify(row), writes = w.db.writes.length
  const d = clone(row.metadata.design.doc); mutate(d)
  const s = await S.saveDesign(A, { id: designId, doc: d, baseRevision: Number(row.metadata.design.revision ?? 0) }, w.deps())
  const untouched = JSON.stringify(rowOf(w.db, designId)) === before && w.db.writes.length === writes
  if (isolate && s.ok) { const cur = rowOf(w.db, designId); for (const k of Object.keys(cur)) delete cur[k]; Object.assign(cur, JSON.parse(before)) }
  return { s, untouched, text: JSON.stringify(s) }
}
const textLayer = (idv: string, x: number, y: number, w: number, h: number, fontSize = 12, text = "Across the crease") => ({ kind: "text", id: idv, name: `Probe ${idv}`, text, x, y, w, h, fontSize, color: "ink", align: "left" })
/** Push a layer onto one page of a document (drawn last = on top). */
const withLayer = (d: any, pi: number, l: any) => { d.pages[pi].layers.push(l); return d }
/** A template as an agent would have it filled (photos with their pixel size, codes placed, the listing bound) — QA's view. */
function filledLocally(doc: any, listingId: string) {
  const d = clone(doc)
  for (const p of d.pages) for (const l of p.layers) {
    if (l.kind === "qr") { l.scanUrl = "https://app.example.test/qr/zt-fixture-7Hq2"; l.qrCodeId = id("7", 1); l.slug = "zt-fixture-7Hq2" }
    if (l.kind === "image" && l.role === "photo") { l.assetRef = { table: "marketing_assets", id: PHOTOA }; l.src = `${STORE}/a/photo.jpg`; l.naturalWidth = 2400; l.naturalHeight = 1800 }
  }
  d.bindings = { ...d.bindings, listingId }
  return d
}

/** THE PRINT CHECK as the editor shows it — printQaPanelHtml, the one exported surface of the print QA — read back out of its
 *  markup: every finding (page, layer, code, level, words), the pill, the denominator, the folded views and the unfolded view. */
function panelOf(doc: any, brand: any, opts: { pageIndex?: number; listing?: any; facts?: any } = {}) {
  const html: string = D.printQaPanelHtml(doc, brand, opts)
  const unesc = (t: string) => t.replace(/&quot;/g, '"').replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&")
  const findings = [...html.matchAll(/data-qa-page="(\d+)" data-qa-layer="([^"]*)" data-qa-code="([a-z_]+)" data-qa-level="(blocker|warning)"(?: data-qa-area="(layout|content)")?[^>]*>.*?<span><span[^>]*>(?:Fix|Check):<\/span> (.*?)<\/span><\/button>/g)]
    .map((m) => ({ page: Number(m[1]), layerId: m[2] ? unesc(m[2]) : null, code: m[3], level: m[4], area: m[5] ?? null, message: unesc(m[6]) }))
  const figures = [...html.matchAll(/<figure[^>]*>(.*?)<figcaption[^>]*>(.*?)<\/figcaption><\/figure>/g)].map((m) => ({ svg: (/<svg[\s\S]*<\/svg>/.exec(m[1]) ?? [""])[0], label: m[2] }))
  const more = Number(/and (\d+) more/.exec(html)?.[1] ?? 0)
  const checked = /Checked (\d+) layers on (\d+) pages?(?: and (\d+) folds)?/.exec(html)
  return {
    html, findings, more,
    blockers: findings.filter((f) => f.level === "blocker"), warnings: findings.filter((f) => f.level === "warning"),
    ok: !/to fix before export/.test(html), ready: /Ready to print/.test(html),
    checked: checked ? { layers: Number(checked[1]), pages: Number(checked[2]), folds: Number(checked[3] ?? 0) } : null,
    notChecked: /Not checked here: (.*?)\.<\/p>/.exec(html)?.[1] ?? "",
    folded: figures.filter((f) => !/^Unfolded/.test(f.label)), unfolded: figures.find((f) => /^Unfolded/.test(f.label))?.svg ?? null,
  }
}

// ═══ Z04 — THE PRINTER'S REAL TRI-FOLD SHEET ═════════════════════════════════════════════════════════════════════════════
let PREP_PDF: Uint8Array | null = null
let PREP_DOC: any = null
async function z04() {
  section("Z04 · the letter tri-fold on the printer's real roll-fold sheet: geometry, the fold map, previews, and the door")
  const { S, D } = await modules()
  await guarded("Z04 POSITIVE · the sheet geometry", async () => {
    const T = await templateCopy()
    const sh = T.TRIFOLD_LETTER_SHEET
    const out = T.trifoldPanelWidthsPt("outside") as number[], ins = T.trifoldPanelWidthsPt("inside") as number[]
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0)
    const tuck = Math.min(...out)
    check(`Z04 POSITIVE · the panel widths sum to the 11 in sheet on both sides (outside ${out.map((x) => x / 72).join(" + ")} in; inside ${ins.map((x) => x / 72).join(" + ")} in = ${sum(out) / 72} in)`,
      sh.trimIn.width === 11 && sh.trimIn.height === 8.5 && sum(out) === sh.trimIn.width * 72 && sum(ins) === sh.trimIn.width * 72, { out, ins })
    check("Z04 POSITIVE · the tuck (fold-in) panel is 3.625 in — exactly 1/16 in NARROWER than the other two (3.6875 in), so it folds inside without buckling",
      tuck === 3.625 * 72 && out.filter((x) => x === 3.6875 * 72).length === 2 && out.filter((x) => x === tuck).length === 1 && Math.max(...out) - tuck === 72 / 16, out)
    check("Z04 POSITIVE · the order is MIRRORED: the inside is the outside reversed (the flap is printed on the back of the tuck), and the tuck is the inside's right panel",
      JSON.stringify(ins) === JSON.stringify([...out].reverse()) && sh.sides.outside[0].role === "flap" && sh.sides.inside[2].role === "insideRight" && sh.sides.outside[0].widthIn === sh.sides.inside[2].widthIn, { out, ins })
    const fo = T.trifoldFoldsPt("outside") as number[], fi = T.trifoldFoldsPt("inside") as number[]
    check(`Z04 POSITIVE · the creases are per side (outside at ${fo.map((f) => f / 72).join(" and ")} in; inside at ${fi.map((f) => f / 72).join(" and ")} in) and the studio's size reads them by page`,
      fo.join() === `${out[0]},${out[0] + out[1]}` && fi.join() === `${ins[0]},${ins[0] + ins[1]}` && fo.join() !== fi.join() && JSON.stringify(D.designFolds("trifold_letter", 0)) === JSON.stringify(fo) && JSON.stringify(D.designFolds("trifold_letter", 1)) === JSON.stringify(fi) && JSON.stringify(D.designFolds("trifold_letter", 2)) === JSON.stringify(fo) && D.designFolds("letter", 0).length === 0, { fo, fi })
    const z = D.DESIGN_SIZES.trifold_letter
    check("Z04 POSITIVE · 0.125 in bleed on every edge, a 0.125 in printer's minimum and a 0.1875 in design safe zone (one spec, template-copy)",
      sh.bleedIn === 0.125 && z.bleed === sh.bleedIn * 72 && z.print === true && sh.minSafeIn === 0.125 && sh.designSafeIn === 0.1875 && z.safe >= sh.minSafeIn * 72 && /3\.625/.test(sh.specNote) && /3\.6875/.test(sh.specNote), { bleed: z.bleed, safe: z.safe })
    // the fold map, the folded views and the unfolded view, read from the PRINT CHECK panel the editor mounts (its one exported surface)
    const prep = D.designTemplateById("fp-box-prep-trifold").build()
    const P0 = panelOf(prep, BRANDS[BA], { pageIndex: 0 }), P1 = panelOf(prep, BRANDS[BA], { pageIndex: 1 })
    const inch = (pt: number) => `${(pt / 72).toFixed(4).replace(/0+$/, "")} in`
    const sideLine = (side: "outside" | "inside") => `${side === "outside" ? "Outside" : "Inside"}: ${sh.sides[side].map((pn: any) => `${pn.label} ${inch(pn.widthIn * 72)}`).join(" · ")}`
    check("Z04 POSITIVE · the FOLD MAP the editor shows: each side's panels in reading order (flap · back · cover / inside left · inside middle · inside right (tuck)) with their widths, and each side's own creases",
      P0.html.includes(sideLine("outside")) && P0.html.includes(sideLine("inside")) && P0.html.includes(`Folds: outside at ${fo.map(inch).join(" and ")}; inside at ${fi.map(inch).join(" and ")}`) && !panelOf(D.designTemplateById("fp-flyer-feature").build(), BRANDS[BA]).html.includes("Folds:"),
      P0.html.slice(P0.html.indexOf("Outside:"), P0.html.indexOf("Outside:") + 260))
    const dashedAt = (svg: string) => [...svg.matchAll(/<line x1="([\d.]+)"[^>]*stroke-dasharray="5 3"/g)].map((m) => Number(m[1]))
    const safeRects = (svg: string) => [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)" fill="none" stroke="#d81b60"[^>]*stroke-dasharray="2 2"/g)].map((m) => m.slice(1, 5).map(Number))
    const ds = sh.designSafeIn * 72
    const wantSafe = (ws: number[]) => ws.map((w, i) => [ws.slice(0, i).reduce((a, b) => a + b, 0) + ds, ds, w - 2 * ds, 612 - 2 * ds])
    const sp0 = P0.unfolded ?? "", sp1 = P1.unfolded ?? ""
    check("Z04 POSITIVE · the UNFOLDED view of the page being edited: the bleed, the trim, each panel's 0.1875 in design-safe zone, and THAT side's two creases dashed at the real x, each panel labelled with its width",
      dashedAt(sp0).join() === fo.join() && dashedAt(sp1).join() === fi.join() && JSON.stringify(safeRects(sp0)) === JSON.stringify(wantSafe(out)) && JSON.stringify(safeRects(sp1)) === JSON.stringify(wantSafe(ins))
        && /Outside flap · 3\.625 in/.test(sp0) && /Inside right \(tuck\) · 3\.625 in/.test(sp1) && sp0.includes(`x="-${z.bleed}" y="-${z.bleed}"`) && /Unfolded — Outside/.test(P0.html) && /Unfolded — Inside/.test(P1.html),
      { outside: dashedAt(sp0), inside: dashedAt(sp1), safe0: safeRects(sp0) })
    const views = P0.folded
    const vbw = (s: string | null) => Number(/viewBox="0 0 ([\d.]+) /.exec(s ?? "")?.[1] ?? NaN)
    check("Z04 POSITIVE · the FOLDED views the editor shows: the front cover alone (3.6875 in), the back, the cover opened onto the flap, and the inside opened flat (11 in) — each panel cropped from the page that prints it",
      views.length === 4 && views.map((v) => v.label).join("|") === sh.foldedViews.map((v: any) => v.label).join("|") && vbw(views[0].svg) === out[2] && vbw(views[1].svg) === out[1] && vbw(views[2].svg) === ins[0] + out[0] && vbw(views[3].svg) === 792 && views[0].svg.includes(`viewBox="${fo[1]} 0 ${out[2]} 612"`)
        && panelOf(D.designTemplateById("fp-flyer-feature").build(), BRANDS[BA]).folded.length === 0,
      views.map((v) => [v.label, vbw(v.svg)]))
    const big = views[0]?.svg?.replace(/width="\d+" height="\d+"/, `width="${Math.round((300 * out[2]) / 612)}" height="300"`) ?? ""
    const png = await sharp(Buffer.from(big)).png().toBuffer({ resolveWithObject: true })
    check("Z04 POSITIVE · the folded preview RENDERS (rasterised from the same page SVG the editor and the PNG draw)", png.info.width === Math.round((300 * out[2]) / 612) && png.info.height === 300, png.info)
  })

  await guarded("Z04 POSITIVE · the prep tri-fold through the door", async () => {
    const w = await world()
    const A = actor(UA, BA)
    const o = await quiet(() => openFilled(w, A, "fp-box-prep-trifold", PHOTOA, LA))
    check("Z04 POSITIVE · the prep tri-fold opens, takes the tenant's photos and the listing, and has every code placed through the one minter door", o.ok, o)
    if (!o.ok) return
    const pdf = await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: o.revision }, w.deps()))
    check("Z04 POSITIVE · the PDF exports from the SAVED design through the export door", pdf.ok && pdf.pageCount === 2 && pdf.mime === "application/pdf", pdf.ok ? { warnings: pdf.warnings } : pdf)
    if (!pdf.ok) return
    PREP_PDF = pdf.bytes
    PREP_DOC = rowOf(w.db, o.id).metadata.design.doc
    const pd = await pdfLib.PDFDocument.load(pdf.bytes)
    const pages = pd.getPages()
    check("Z04 POSITIVE · READ BACK (pdf-lib): two sheets, each 11.25 × 8.75 in of media (the 0.125 in bleed all round), a TrimBox of the 11 × 8.5 in trim at (9, 9) and a BleedBox of the media",
      pages.length === 2 && pages.every((p: any) => box(p.getMediaBox()).join() === "0,0,810,630" && box(p.getTrimBox()).join() === "9,9,792,612" && box(p.getBleedBox()).join() === "0,0,810,630"),
      pages.map((p: any) => ({ media: box(p.getMediaBox()), trim: box(p.getTrimBox()), bleed: box(p.getBleedBox()) })))
    const items = await pdfItems(pdf.bytes)
    const b = BRANDS[BA]
    check("Z04 POSITIVE · READ BACK (pdf-parse): both sheets carry the fair-housing line and License #; the brand prints from the brand kit",
      items.length === 2 && items.every((p) => /Equal Housing/.test(pageText(p)) && pageText(p).includes(b.licenseLine)) && items.some((p) => pageText(p).includes(b.displayName) || pageText(p).includes(b.brokerageName)), items.map((p) => pageText(p).slice(0, 120)))
    const receipt = (rowOf(w.db, o.id).metadata.design.exports ?? []).find((x: any) => x.sha256 === pdf.sha256)
    check("Z04 POSITIVE · the export's receipt is on the row (revision, sha256, page count) and the file is stored under the tenant's design path",
      !!receipt && receipt.revision === o.revision && receipt.page_count === 2 && w.stored.some((s: any) => s.path === receipt.path && s.path.startsWith(`client-docs/${BA}/designs/${o.id}/`)), receipt)
    const pngs = await quiet(() => Promise.all([0, 1].map((pi) => S.exportDesign(A, { id: o.id, format: "png", pageIndex: pi, expectRevision: o.revision }, w.deps()))))
    const meta = await Promise.all(pngs.map(async (p: any) => (p.ok ? await sharp(Buffer.from(p.bytes)).metadata() : null)))
    check("Z04 POSITIVE · both sides export as PNG at 150 dpi of the trim (1650 × 1275)", meta.every((m: any) => m && m.width === 1650 && m.height === 1275), meta.map((m: any) => m && [m.width, m.height]))
  })

  await guarded("Z04 NEGATIVE · a word across a REAL crease is refused at the door", async () => {
    const w = await world()
    const A = actor(UA, BA)
    const o = await quiet(() => openFilled(w, A, "fp-box-prep-trifold", PHOTOA, LA))
    if (!o.ok) { check("Z04 NEGATIVE · (the design could not be opened)", false, o); return }
    // 200 → 262 pt crosses the OUTSIDE crease at 3.625 in (261 pt) but no crease of an equal-thirds sheet (264 / 528)
    const outside = await trySave(w, A, o.id, (d) => withLayer(d, 0, textLayer("zprobeo", 200, 16, 62, 14, 9)), true)
    check("Z04 NEGATIVE · a word set across the OUTSIDE's first crease (3.625 in — between the flap and the back) is REFUSED at save and NOTHING is written",
      onlyReason(outside.s, /runs across a fold \(3\.625 in from the left edge, between Outside flap and Back panel\)/) && outside.untouched, outside.s)
    // 264.5 → 364.5 pt crosses the INSIDE crease at 3.6875 in (265.5 pt) — and not 264
    const inside = await trySave(w, A, o.id, (d) => withLayer(d, 1, textLayer("zprobei", 264.5, 16, 100, 14, 9)), true)
    check("Z04 NEGATIVE · a word set across the INSIDE's first crease (3.6875 in — mirrored, not the outside's) is REFUSED at save and NOTHING is written",
      onlyReason(inside.s, /runs across a fold \(3\.6875 in from the left edge, between Inside left and Inside middle\)/) && inside.untouched, inside.s)
    const same = await trySave(w, A, o.id, (d) => withLayer(d, 0, textLayer("zprobeok", 264.5, 16, 100, 14, 9)), true)
    check("[control] the same word at the same x on the OUTSIDE (no crease there) saves — the creases are per side, not one set for both", same.s.ok === true, same.s)
    // a design stored before the rule (written straight into the row) is refused at EXPORT and at APPROVAL, and nothing is recorded
    const row = rowOf(w.db, o.id)
    const stored = clone(row.metadata.design.doc)
    withLayer(stored, 0, textLayer("zprobeold", 200, 16, 62, 14, 9))
    row.metadata = { ...row.metadata, design: { ...row.metadata.design, doc: stored } }
    const exportsBefore = (row.metadata.design.exports ?? []).length
    const rev = Number(row.metadata.design.revision)
    const x = await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: rev }, w.deps()))
    const ap = await quiet(() => S.requestDesignApproval(A, { id: o.id }, w.deps()))
    const after = rowOf(w.db, o.id)
    check("Z04 NEGATIVE · a stored design with a word on a crease is REFUSED at EXPORT and at APPROVAL — no file, no receipt, no approval request",
      onlyReason(x, /runs across a fold/) && onlyReason(ap, /runs across a fold/) && (after.metadata.design.exports ?? []).length === exportsBefore && !after.metadata.design.approval_request, { x, ap })
  })
}

// ═══ Z04 (the check) — THE PRINT CHECK: what the printer would do to the design, before it is printed ══════════════════════
async function z04check() {
  section("Z04 · the print check (the code side of the crease, safe-zone, fine-print, bleed and QR verification): blockers refuse save, export and approval; near misses warn and never block; the panel the editor mounts")
  const { S, D } = await modules()
  const brandA = BRANDS[BA]
  await guarded("Z04 · the report", async () => {
    const prep = D.designTemplateById("fp-box-prep-trifold").build()
    const filled = filledLocally(prep, LA)
    const r = panelOf(filled, brandA, { listing: LISTING_FACTS[BA] })
    check("Z04 POSITIVE · the panel reads READY TO PRINT for the filled prep tri-fold: 0 blockers, 0 warnings, with its denominator (2 pages, 4 creases) and what it cannot judge (the physical fold, ink and paper)",
      r.ready && r.findings.length === 0 && r.more === 0 && r.checked?.pages === 2 && r.checked?.folds === 4 && (r.checked?.layers ?? 0) > 40 && /physical fold/.test(r.notChecked), { findings: r.findings, checked: r.checked, notChecked: r.notChecked })
    const empty = panelOf(prep, brandA, {})
    check("Z04 POSITIVE · the template as built names what an export would refuse: every empty photo slot and every unplaced code is a CONTENT blocker (each naming its page and layer, so a click selects it)",
      !empty.ok && empty.blockers.some((f) => f.code === "photo_missing" && f.area === "content" && f.layerId) && empty.blockers.some((f) => f.code === "qr_unplaced" && f.area === "content") && empty.blockers.every((f) => f.area === "content"), empty.blockers.map((f) => f.code))
    const qa = (mut: (d: any) => void, brand: any = brandA) => { const d = clone(filled); mut(d); return panelOf(d, brand, { listing: LISTING_FACTS[BA] }) }
    const codes = (p: ReturnType<typeof panelOf>, level: string) => (level === "blocker" ? p.blockers : p.warnings).map((f) => f.code)
    const qrIdx = filled.pages[0].layers.findIndex((l: any) => l.kind === "qr")
    const qrL = filled.pages[0].layers[qrIdx]
    const logoIdx = filled.pages[0].layers.findIndex((l: any) => l.kind === "image" && l.role === "logo")
    const fo = D.designFolds("trifold_letter", 0)
    const BLOCKERS: Array<[string, string, (d: any) => void, any?]> = [
      ["fold_cross", "words across a crease", (d) => withLayer(d, 0, textLayer("b1", 200, 300, 62, 20))],
      ["trim_cross", "words running off the trim", (d) => withLayer(d, 0, textLayer("b2", -30, 300, 120, 20))],
      ["qr_quiet", "a shape drawn over a code's quiet zone", (d) => withLayer(d, 0, { kind: "shape", id: "b3", name: "Sticker", shape: "rect", x: qrL.x + 4, y: qrL.y + 4, w: 20, h: 20, fill: "brand:accent", stroke: null, opacity: 1 })],
      ["fine_print", "5 pt type", (d) => withLayer(d, 1, textLayer("b4", 30, 400, 150, 20, 5, "Small words"))],
      ["mark_fold", "the logo across a crease", (d) => { const l = d.pages[0].layers[logoIdx]; l.x = fo[0] - l.w / 2 }],
      ["face_fold", "a portrait across a crease", (d) => withLayer(d, 0, { kind: "image", id: "b6", name: "Probe portrait", role: "photo", mask: "circle", assetRef: null, src: null, x: fo[1] - 40, y: 60, w: 80, h: 80, fit: "cover" })],
      ["low_ppi", "a 320 × 240 photo across a panel (under 150 ppi)", (d) => { for (const p of d.pages) for (const l of p.layers) if (l.kind === "image" && l.role === "photo") { l.naturalWidth = 320; l.naturalHeight = 240 } }],
      ["license_missing", "no License # in the brand kit", () => {}, { ...brandA, licenseLine: null, brokerageLicenseLine: null }],
    ]
    for (const [want, what, mut, brand] of BLOCKERS) {
      const rr = qa(mut, brand ?? brandA)
      check(`Z04 POSITIVE · ${what} → a BLOCKER (${want}) in the panel naming its page, and the pill says it must be fixed before export`, !rr.ok && codes(rr, "blocker").includes(want) && rr.blockers.some((f) => f.code === want && Number.isInteger(f.page) && f.message.length > 20), { blockers: codes(rr, "blocker"), warnings: codes(rr, "warning") })
    }
    const fine = qa((d) => withLayer(d, 1, textLayer("w1", 30, 400, 150, 20, 6.5, "Small words")))
    check("Z04 POSITIVE · 6.5 pt type is a WARNING (at the edge of legible), not a blocker — the pill still says ready", fine.ok && !fine.ready && codes(fine, "warning").includes("fine_print") && fine.blockers.length === 0, codes(fine, "warning"))
    const fi = D.designFolds("trifold_letter", 1)
    const near = qa((d) => withLayer(d, 1, textLayer("w2", fi[0] - 6 - 100, 300, 100, 20, 12, "Near the fold")))
    check("Z04 POSITIVE · words 6 pt clear of the inside crease (inside the 0.1875 in design zone, outside the line) are a NEAR MISS: a fold_near WARNING", near.ok && codes(near, "warning").includes("fold_near"), codes(near, "warning"))
    const tn = qa((d) => withLayer(d, 1, textLayer("w3", 30, 612 - 5 - 20, 150, 20, 12, "Near the trim")))
    check("Z04 POSITIVE · words 5 pt inside the trim are a trim_near WARNING (inside the printer's minimum, said so)", tn.ok && tn.warnings.some((f) => f.code === "trim_near" && /minimum/.test(f.message)), codes(tn, "warning"))
    const covered = qa((d) => { const l = d.pages[1].layers.find((x: any) => x.kind === "text" && x.text?.length > 20); withLayer(d, 1, { kind: "shape", id: "w4", name: "Covering card", shape: "rect", x: l.x, y: l.y, w: l.w, h: Math.max(10, l.h), fill: "brand:primary", stroke: null, opacity: 1 }) })
    check("Z04 POSITIVE · a card drawn over words is a text_covered WARNING (the words would be hidden)", codes(covered, "warning").includes("text_covered"), codes(covered, "warning"))
    const collide = qa((d) => { const l = d.pages[1].layers.find((x: any) => x.kind === "text" && x.text?.length > 20); withLayer(d, 1, textLayer("w5", l.x, l.y, l.w, l.h, l.fontSize, "Words set on top of other words")) })
    check("Z04 POSITIVE · words printed on top of other words are a text_collide WARNING", codes(collide, "warning").includes("text_collide"), codes(collide, "warning"))
    const ctl = qa(() => {})
    check("[control] the untouched document reports none of the probes' codes (each finder fires only on its defect)", ctl.ready && ctl.findings.length === 0, { findings: ctl.findings })
    // every LAYOUT blocker the panel raises is exactly what the save rule refuses (one rule, two readers)
    const probe = clone(prep); withLayer(probe, 0, textLayer("b9", 200, 300, 62, 20)); withLayer(probe, 1, textLayer("b10", 30, 400, 150, 20, 5, "Small"))
    const lay = panelOf(probe, brandA, {}).blockers.filter((f) => f.area === "layout").map((f) => f.message)
    const v = D.validateDesignStructure(probe, brandA)
    check("Z04 POSITIVE · the panel's LAYOUT blockers and the save rule agree word for word (the validator refuses with the same messages)", lay.length === 2 && !v.ok && lay.every((m: string) => v.errors.includes(m)), { lay, errors: v.errors })
    // a finding is a button that names its page and layer — the editor's one mount line selects the layer from these attributes
    const b1 = qa((d) => withLayer(d, 0, textLayer("b1", 200, 300, 62, 20))).findings.find((f) => f.code === "fold_cross")
    check("Z04 POSITIVE · each finding in the panel carries the page, the layer id and the area of what it names (data-qa-page / data-qa-layer / data-qa-area) — what the editor's mount line reads to select it",
      b1?.page === 0 && b1?.layerId === "b1" && b1?.area === "layout", b1)
  })

  await guarded("Z04 · the door", async () => {
    const w = await world()
    const A = actor(UA, BA)
    const o = await quiet(() => openFilled(w, A, "fp-box-prep-trifold", PHOTOA, LA))
    if (!o.ok) { check("Z04 · (the design could not be opened)", false, o); return }
    const qrL = rowOf(w.db, o.id).metadata.design.doc.pages[0].layers.find((l: any) => l.kind === "qr")
    const NEG: Array<[string, (d: any) => void, RegExp]> = [
      ["words running off the trim", (d) => withLayer(d, 0, textLayer("n1", -30, 300, 120, 20)), /trim would cut it/],
      ["5 pt type (fine print under 6 pt)", (d) => withLayer(d, 1, textLayer("n2", 30, 400, 150, 20, 5, "Small words")), /too small to print legibly/],
      ["a shape over a code's quiet zone", (d) => withLayer(d, 0, { kind: "shape", id: "n3", name: "Sticker", shape: "rect", x: qrL.x + 4, y: qrL.y + 4, w: 20, h: 20, fill: "brand:accent", stroke: null, opacity: 1 }), /quiet zone/],
      ["a portrait across a crease", (d) => withLayer(d, 0, { kind: "image", id: "n4", name: "Probe portrait", role: "photo", mask: "circle", assetRef: null, src: null, x: D.designFolds("trifold_letter", 0)[1] - 40, y: 60, w: 80, h: 80, fit: "cover" }), /through a face/],
    ]
    for (const [what, mut, re] of NEG) {
      const t = await trySave(w, A, o.id, mut, true)
      check(`Z04 NEGATIVE · ${what} is REFUSED at save (for that defect alone) and NOTHING is written`, onlyReason(t.s, re) && t.untouched, t.s)
    }
    // a stored design carrying a layout blocker is refused at export and at approval
    const row = rowOf(w.db, o.id)
    const good = clone(row.metadata.design.doc)
    const bad = clone(good); withLayer(bad, 1, textLayer("n5", 30, 400, 150, 20, 5, "Small words"))
    row.metadata = { ...row.metadata, design: { ...row.metadata.design, doc: bad } }
    const rev = Number(row.metadata.design.revision), n0 = (row.metadata.design.exports ?? []).length
    const x = await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: rev }, w.deps()))
    const ap = await quiet(() => S.requestDesignApproval(A, { id: o.id }, w.deps()))
    check("Z04 NEGATIVE · a stored design with 5 pt fine print is REFUSED at export and at approval (no receipt, no request)", onlyReason(x, /too small/) && onlyReason(ap, /too small/) && (rowOf(w.db, o.id).metadata.design.exports ?? []).length === n0 && !rowOf(w.db, o.id).metadata.design.approval_request, { x, ap })
    row.metadata = { ...row.metadata, design: { ...row.metadata.design, doc: good } }
    // content blockers the export reads from the files and the brand kit
    const lowSave = await trySave(w, A, o.id, (d) => { for (const p of d.pages) for (const l of p.layers) if (l.kind === "image" && l.role === "photo" && l.mask !== "circle") l.assetRef = { table: "marketing_assets", id: LOWRES } })
    const lowX = lowSave.s.ok ? await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: lowSave.s.revision }, w.deps())) : lowSave.s
    check("[regression] a 320 × 240 photo saves (resolution is read from the file at export) and the PRINT export REFUSES it, naming the pixels per inch (the report's low_ppi blocker above names the same defect before export)", lowSave.s.ok && !lowX.ok && /pixels per inch/.test(lowX.error), lowX)
    const back = await trySave(w, A, o.id, (d) => { for (const p of d.pages) for (const l of p.layers) if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: PHOTOA } })
    w.brandOverride[UA] = { licenseLine: null, brokerageLicenseLine: null }
    const noLic = back.s.ok ? await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: back.s.revision }, w.deps())) : back.s
    delete w.brandOverride[UA]
    check("[regression] no License # in the brand kit REFUSES the print export (the report's license_missing blocker above names it first)", back.s.ok && !noLic.ok && /License #/.test(noLic.error), noLic)
    const noImprint = await trySave(w, A, o.id, (d) => { d.pages[1].layers = d.pages[1].layers.filter((l: any) => l.kind !== "imprint") }, true)
    const hidImprint = await trySave(w, A, o.id, (d) => { const l = d.pages[0].layers.find((x: any) => x.kind === "imprint"); l.hidden = true }, true)
    check("[regression] removing or hiding the imprint (which carries the brokerage, License # and Equal Housing Opportunity) is refused, nothing written", !noImprint.s.ok && noImprint.untouched && !hidImprint.s.ok && hidImprint.untouched, { noImprint: noImprint.s.error, hidImprint: hidImprint.s.error })
    // near misses NEVER block: a design with three warnings saves, exports and goes for approval
    const fi = D.designFolds("trifold_letter", 1)
    const warn = await trySave(w, A, o.id, (d) => {
      withLayer(d, 1, textLayer("k1", fi[0] - 6 - 100, 300, 100, 20, 12, "Near the fold"))
      withLayer(d, 1, textLayer("k2", 30, 612 - 5 - 20, 150, 20, 12, "Near the trim"))
      withLayer(d, 1, textLayer("k3", 30, 470, 150, 20, 6.5, "Small but legible"))
    })
    const wr = warn.s.ok ? panelOf(warn.s.doc, brandA, { listing: LISTING_FACTS[BA] }) : null
    const wx = warn.s.ok ? await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: warn.s.revision }, w.deps())) : warn.s
    const wa = warn.s.ok ? await quiet(() => S.requestDesignApproval(A, { id: o.id }, w.deps())) : warn.s
    check("Z04 POSITIVE · near misses never block: a design with a fold_near, a trim_near and a fine_print WARNING saves, EXPORTS and goes for APPROVAL",
      warn.s.ok && !!wr && wr.ok && wr.blockers.length === 0 && ["fold_near", "trim_near", "fine_print"].every((c) => wr.warnings.some((f) => f.code === c)) && wx.ok && wa.ok && !!rowOf(w.db, o.id).metadata.design.approval_request, { save: warn.s.ok ? "ok" : warn.s, warnings: wr?.warnings?.map((f) => f.code), x: wx.ok ? "ok" : wx, a: wa })
  })

  await guarded("Z04 · the panel the editor mounts", async () => {
    const prep = D.designTemplateById("fp-box-prep-trifold").build()
    const filled = filledLocally(prep, LA)
    const ok = D.printQaPanelHtml(filled, brandA, { pageIndex: 0, listing: LISTING_FACTS[BA] })
    const badDoc = clone(filled); withLayer(badDoc, 1, { ...textLayer("evil", 30, 400, 150, 20, 5, "Small words"), name: `<img src=x onerror=alert(1)>` })
    const bad = D.printQaPanelHtml(badDoc, brandA, { pageIndex: 1, listing: LISTING_FACTS[BA] })
    const dashes = (h: string) => [...h.matchAll(/<line x1="([\d.]+)"[^>]*stroke-dasharray="5 3"/g)].map((m) => Number(m[1])).join()
    check("Z04 POSITIVE · the PRINT CHECK panel: ready state, both sides' panel widths and creases, four FOLDED previews and the UNFOLDED view of the page being edited (its own creases), and its denominator",
      /Print check/.test(ok) && /Ready to print/.test(ok) && /3\.625 in/.test(ok) && /3\.6875 in/.test(ok) && (ok.match(/<figure/g) ?? []).length === 5 && /Folded — front cover/.test(ok) && /Unfolded — Outside/.test(ok) && dashes(ok) === D.designFolds("trifold_letter", 0).join()
        && /Unfolded — Inside/.test(bad) && dashes(bad) === D.designFolds("trifold_letter", 1).join() && /Checked \d+ layers on 2 pages and 4 folds/.test(ok), { head: ok.slice(0, 200), outside: dashes(ok), inside: dashes(bad) })
    check("Z04 POSITIVE · with a blocker the panel says how many to FIX BEFORE EXPORT, and each finding is a button carrying its page and layer (a click selects it)",
      /1 to fix before export/.test(bad) && /data-qa-page="1" data-qa-layer="evil"/.test(bad), bad.slice(0, 400))
    check("Z04 NEGATIVE · a layer name carrying markup is ESCAPED in the panel (it is mounted as HTML) — no tag reaches the page", bad.includes("&lt;img src=x onerror=alert(1)&gt;") && !bad.includes("<img src=x"), bad.slice(bad.indexOf("Fix:"), bad.indexOf("Fix:") + 200))
    const ED = "app/dashboard/marketing/studio/components/design-studio-editor.tsx"
    const e = code(ED), ek = codeKeepStrings(ED)
    const calls = (e.match(/\bprintQaPanelHtml\(/g) ?? []).length
    check("Z04 POSITIVE · the editor mounts the panel through ONE line (one call, imported from the design document; a finding's click selects its page and layer)",
      calls === 1 && /import \{[^}]*\bprintQaPanelHtml\b[^}]*\} from "@\/lib\/design-studio\/design-document"/.test(ek) && /closest\("\[data-qa-page\]"\)/.test(ek) && /\b(setSelectedId|setSel)\(/.test(e), { calls })
  })
}

// ═══ Z05 — THE TRI-FOLD'S STORY, PANEL BY PANEL (§2C) ═════════════════════════════════════════════════════════════════════
async function z05() {
  section("Z05 · the tri-fold's structure: a promise and hero on the cover, contact + code + imprint on the back, five steps on the flap, preparation, market education and the plan inside")
  const { D } = await modules()
  await guarded("Z05 · distinct panel roles (§2C)", async () => {
    const T = await templateCopy()
    // the panels, derived from the ONE geometry (template-copy's widths and side order; page 0 prints the outside, page 1 the inside)
    const fm = (["outside", "inside"] as const).map((side, page) => { const ws = T.trifoldPanelWidthsPt(side) as number[]; return { side, page, panels: T.TRIFOLD_LETTER_SHEET.sides[side].map((pn: any, i: number) => ({ role: pn.role, label: pn.label, x: ws.slice(0, i).reduce((a, b) => a + b, 0), w: ws[i] })) } })
    const inPanel = (l: any, pn: any) => l.x >= pn.x - 0.5 && l.x + l.w <= pn.x + pn.w + 0.5
    const panelsOf = (d: any) => fm.flatMap((s: any) => s.panels.map((pn: any) => ({ side: s.side, page: s.page, role: pn.role, label: pn.label, pn,
      layers: d.pages[s.page].layers.filter((l: any) => !l.hidden && inPanel(l, pn)),
      words: d.pages[s.page].layers.filter((l: any) => !l.hidden && (l.kind === "text" || l.kind === "field" || l.kind === "qr" || l.kind === "imprint") && inPanel(l, pn)).map((l: any) => l.kind === "text" ? l.text : l.kind === "field" ? `{${l.field}}` : `[${l.kind}]`) })))
    // the seller's prep piece keeps a code on the inside tuck (the next step, §2C); the listing brochure keeps it on the back
    for (const [tid, codeOn] of [["fp-box-prep-trifold", "insideRight"], ["fp-brochure-trifold-listing", "back"]] as const) {
      const per = panelsOf(D.designTemplateById(tid).build())
      const long = per.map((p: any) => p.words.filter((s: string) => s.length > 24))
      const dup = long.flatMap((ws: string[], i: number) => ws.filter((s) => long.some((o: string[], j: number) => j !== i && o.includes(s))))
      const role = (r: string) => per.find((p: any) => p.role === r)?.words ?? []
      check(`Z05 POSITIVE · ${tid}: all six panels carry words, each panel's sentences are its own (no sentence repeated on another panel), the back carries the imprint and the ${codeOn === "back" ? "back" : "inside tuck"} a code, the cover no fine print`,
        per.length === 6 && per.every((p: any) => p.words.length >= 2) && dup.length === 0 && role("back").includes("[imprint]") && role(codeOn).includes("[qr]") && !role("cover").includes("[imprint]") && !role("cover").includes("[qr]"), { per: per.map((p: any) => [p.role, p.words.length]), dup })
    }
    const prep = D.designTemplateById("fp-box-prep-trifold").build()
    const per = panelsOf(prep)
    const P = (r: string) => per.find((p: any) => p.role === r)!
    const said = (r: string) => P(r).words.join(" \n ")
    const C = T.PREP_TRIFOLD_COPY
    check("Z05 POSITIVE · the prep tri-fold tells the seller's story panel by panel, in template-copy's original words: the COVER is the promise over a hero photo; the FLAP the five steps; INSIDE LEFT room-by-room preparation; INSIDE MIDDLE how a price is set; INSIDE RIGHT the launch plan with its code; the BACK a person to call",
      said("cover").includes(C.coverTitle) && said("cover").includes(C.coverDeck) && P("cover").layers.some((l: any) => l.kind === "image" && l.role === "photo" && l.mask !== "circle")
        && C.flapSteps.every((s: any) => said("flap").includes(s.title)) && C.flapSteps.length === 5
        && said("insideLeft").includes(C.prepTitle) && C.prepRooms.every((s: any) => said("insideLeft").includes(s.title))
        && said("insideMiddle").includes(C.marketTitle) && C.marketNumbers.every((s: any) => said("insideMiddle").includes(s.title))
        && said("insideRight").includes(C.planTitle) && C.planSteps.every((s: any) => said("insideRight").includes(s.title))
        && said("back").includes(C.backTitle) && /\{agent\.phone\}|\{brand\.phone\}|phone/.test(said("back")),
      Object.fromEntries(per.map((p: any) => [p.role, p.words.slice(0, 3)])))
    check("Z05 POSITIVE · the market-education panel teaches without inventing a number: no price, percentage or count is printed there (a figure appears only from a dated, sourced reading in the market families)",
      !/\$\s?\d|\d\s?%|\d{1,3},\d{3}/.test(said("insideMiddle")) && !/\$\d|\b20\d\d\b/.test(JSON.stringify(C)), said("insideMiddle").slice(0, 200))
    const L = T.LISTING_TRIFOLD_COPY
    check("Z05 POSITIVE · each tri-fold asks for its OWN next step (a differentiated call to action): the seller's guide → the home's plan online; the listing brochure → photos, the floor plan and showing times",
      C.backQr !== L.backQr && /plan/i.test(C.backQr) && /floor plan|showing/i.test(L.backQr) && said("back").includes(C.backQr), { prep: C.backQr, listing: L.backQr })
    // NEGATIVES — the print check the editor mounts names a panel that lost its job, and fine print moved onto the cover
    const brandA = BRANDS[BA]
    const filled = filledLocally(prep, LA)
    const mid = P("insideMiddle")
    const emptied = clone(filled); emptied.pages[mid.page].layers = emptied.pages[mid.page].layers.filter((l: any) => !((l.kind === "text" || l.kind === "field" || l.kind === "qr" || l.kind === "imprint") && inPanel(l, mid.pn)))
    const pe = panelOf(emptied, brandA, { listing: LISTING_FACTS[BA] })
    check("Z05 NEGATIVE · a tri-fold whose INSIDE MIDDLE panel is left blank (a grid with no story) is NAMED by the print check: a panel_empty finding that names the panel and the job it was given",
      pe.warnings.some((f) => f.code === "panel_empty" && f.page === mid.page && f.message.includes(mid.label)) && !pe.ready, pe.findings.map((f) => `${f.code}: ${f.message.slice(0, 90)}`))
    const cov = P("cover")
    const moved = clone(filled); const imp = moved.pages[cov.page].layers.find((l: any) => l.kind === "imprint"); imp.x = cov.pn.x + 24; imp.w = Math.min(imp.w, cov.pn.w - 48)
    const pm = panelOf(moved, brandA, { listing: LISTING_FACTS[BA] })
    check("Z05 NEGATIVE · the imprint (brokerage, License #, Equal Housing Opportunity) moved onto the FRONT COVER is NAMED by the print check (imprint_panel) — the back or the flap is where a reader and a regulator look",
      pm.findings.some((f) => f.code === "imprint_panel" && f.layerId === imp.id), pm.findings.map((f) => `${f.code}: ${f.message.slice(0, 90)}`))
    const ctl = panelOf(filled, brandA, { listing: LISTING_FACTS[BA] })
    check("[control] the untouched prep tri-fold raises neither finding (each finder fires only on its defect)", !ctl.findings.some((f) => f.code === "panel_empty" || f.code === "imprint_panel") && ctl.ready, ctl.findings)
  })
}

// ═══ Z06 — THE PREMIUM FAMILIES ══════════════════════════════════════════════════════════════════════════════════════════
async function z06() {
  section("Z06 · at least six curated families beyond the tri-fold: valid under three brands, nothing clipped, covered or colliding, no tenant identity")
  const { S, D } = await modules()
  await guarded("Z06 · the families", async () => {
    const zt = D.DESIGN_TEMPLATES.filter((t: any) => t.author === "lane 159ZT")
    const fam = new Map<string, string[]>()
    for (const t of zt) { const m = /^([A-Z][A-Za-z ]+?) family\./.exec(t.description); if (m) fam.set(m[1], [...(fam.get(m[1]) ?? []), t.id]) }
    const trifolds = zt.filter((t: any) => t.size === "trifold_letter").map((t: any) => t.id)
    check(`Z06 POSITIVE · ${fam.size} named families beyond the tri-fold, each with at least two pieces (${[...fam].map(([k, v]) => `${k}: ${v.length}`).join("; ")}), plus ${trifolds.length} tri-folds`,
      fam.size >= 6 && [...fam.values()].every((v) => v.length >= 2) && trifolds.length === 2 && zt.every((t: any) => t.size === "trifold_letter" || [...fam.values()].some((v) => v.includes(t.id))), Object.fromEntries(fam))
    const sizes = new Set(zt.map((t: any) => t.size))
    check(`Z06 POSITIVE · the families span print and screen (${[...sizes].join(", ")})`, ["letter", "half_letter", "postcard_6x9", "sign_18x24", "sign_24x18", "square_1080", "slide_16x9"].every((s) => sizes.has(s)), [...sizes])
    const bad: string[] = [], warn: string[] = []
    for (const b of [BA, BB, BC]) for (const t of zt) {
      const raw0 = t.build()
      const v = D.validateDesignStructure(raw0, BRANDS[b])
      if (!v.ok) bad.push(`${t.id}@${BRANDS[b].displayName}: ${v.errors[0]}`)
      // (round QZ pass 2, lane FQ2: a template is filled from the design the store CREATES for that kit — createDesign hides the logo
      // slots of a kit with no logo (designWithoutMissingLogo), and the print check now names a SHOWN empty logo slot, which the export
      // always refused. The assertion — zero findings — is unchanged.)
      const q = panelOf(filledLocally(typeof D.designWithoutMissingLogo === "function" ? D.designWithoutMissingLogo(raw0, BRANDS[b]) : raw0, LISTING_FACTS[b].id), BRANDS[b], { listing: LISTING_FACTS[b], facts: { market: MARKET } })
      for (const f of q.findings) warn.push(`${t.id}@${BRANDS[b].displayName}: ${f.level} ${f.code} — ${f.message.slice(0, 90)}`)
      if (q.more || !q.ready) warn.push(`${t.id}@${BRANDS[b].displayName}: the panel does not read "Ready to print" (${q.more} more unshown)`)
    }
    check(`Z06 POSITIVE · every ZT template (${zt.length}) passes the save rule under all three unrelated brands (${3 * zt.length} checks)`, zt.length >= ZT_FLOOR && bad.length === 0, bad.slice(0, 4))
    check(`Z06 POSITIVE · filled, every ZT template under all three brands has ZERO print findings — no blocker, and no overflow, broken word, covered or colliding words, low contrast, words on a photo, or near miss (${3 * zt.length} reports)`, zt.length >= ZT_FLOOR && warn.length === 0, warn.slice(0, 6))
    // the CLIPPING CHECK, re-derived from the shared line breaker (not from the report): every word box holds its lines
    const clip = (doc: any, brand: any, listing: any) => {
      const out: string[] = []
      const z = D.DESIGN_SIZES[doc.size]
      for (const [pi, p] of doc.pages.entries()) for (const l of p.layers) {
        if (l.hidden || (l.kind !== "text" && l.kind !== "field")) continue
        // a field reads what the page prints (bound value, or a held line clamped to its box — D.fieldShown), else its label
        const value = l.kind === "text" ? (l.caps ? l.text.toUpperCase() : l.text) : (D.fieldShown(l, brand, listing, { market: MARKET })?.text ?? D.DESIGN_FIELDS[l.field])
        if (!value?.trim()) continue
        const lh = l.kind === "text" ? l.lineHeight ?? 1.25 : l.lineHeight ?? 1.2
        const lines = D.layoutText(value, l.fontSize, l.w, l.face)
        const need = lines.length * l.fontSize * lh - (lh - 1) * l.fontSize
        const placed = D.placeLines(lines, l, l.fontSize, l.align ?? "left", lh, !!l.bold, l.face)
        if (need > l.h + 0.5) out.push(`p${pi + 1} "${l.name}": needs ${need.toFixed(1)} of ${l.h}`)
        if (placed.some((x: any) => x.x < -0.5 || x.x > z.width + 0.5)) out.push(`p${pi + 1} "${l.name}": a line starts off the page`)
        if (l.x < -0.5 || l.y < -0.5 || l.x + l.w > z.width + 0.5 || l.y + l.h > z.height + 0.5) out.push(`p${pi + 1} "${l.name}": the box leaves the page`)
      }
      return out
    }
    const clipped = zt.flatMap((t: any) => [BA, BB, BC].flatMap((b) => clip(t.build(), BRANDS[b], LISTING_FACTS[b]).map((m) => `${t.id}@${b.slice(0, 1)}: ${m}`)))
    check(`Z06 POSITIVE · CLIPPING CHECK (layoutText metrics, the same breaker the editor, the PNG and the PDF use): every word box holds its lines and stays on the page, under all three brands (${zt.length} templates)`, zt.length >= ZT_FLOOR && clipped.length === 0, clipped.slice(0, 6))
    const squeezed = clone(D.designTemplateById("fp-flyer-feature").build())
    const head = squeezed.pages[0].layers.filter((l: any) => l.kind === "text" && l.text.length > 30)[0]
    head.h = head.fontSize * 0.8
    const sq = panelOf(filledLocally(squeezed, LA), BRANDS[BA], { listing: LISTING_FACTS[BA] })
    check("Z06 NEGATIVE · a word box squeezed below its lines is CAUGHT by the clipping check and by the print check panel (text_overflow, naming the layer) — the finders see the defect they were written for",
      clip(squeezed, BRANDS[BA], LISTING_FACTS[BA]).length >= 1 && sq.warnings.some((f) => f.code === "text_overflow" && f.layerId === head.id), sq.warnings.map((f) => f.code))
  })

  await guarded("Z06 · renders, fonts, images, identity", async () => {
    const zt = D.DESIGN_TEMPLATES.filter((t: any) => t.author === "lane 159ZT")
    let pages = 0
    const expected = zt.reduce((a: number, t: any) => a + t.build().pages.length, 0)
    const wrong: string[] = []
    for (const t of zt) {
      const doc = t.build()
      const z = D.DESIGN_SIZES[doc.size]
      for (let i = 0; i < doc.pages.length; i++) {
        const r = await S.renderDesignPng(doc, i, { brand: BRANDS[BC], listing: LISTING_FACTS[BC], facts: { market: MARKET }, images: {} })
        const wantW = z.print ? Math.round((z.width / 72) * 150) : z.width
        if (r.width !== wantW || r.height !== Math.round((wantW * z.height) / z.width)) wrong.push(`${t.id} p${i + 1}: ${r.width}×${r.height}`)
        pages++
      }
    }
    check(`Z06 POSITIVE · every page of every ZT template RENDERS to PNG at its size (${pages} of ${expected} pages; print at 150 dpi of the trim)`, pages > 0 && pages === expected && wrong.length === 0, wrong.slice(0, 4))
    const svgFonts = new Set<string>()
    for (const t of zt) { const d = filledLocally(t.build(), LA); for (let i = 0; i < d.pages.length; i++) for (const m of D.pageSvg(d, i, { brand: BRANDS[BA], listing: LISTING_FACTS[BA], images: {}, mode: "export" }).matchAll(/font-family="([^"]+)"/g)) svgFonts.add(m[1]) }
    // 159ZT2 added the display serif (Newsreader, SIL OFL, committed with its licence): every face seen must be one of the
    // two licensed faces, and EACH face seen must have its licence text on disk — a third face, or a face without its
    // OFL.txt, still fails.
    const LICENSED_FACES: [RegExp, string][] = [[/^Inter\b/, "public/fonts/inter/OFL.txt"], [/^Newsreader\b/, "public/fonts/newsreader/OFL.txt"]]
    const licenceOf = (f: string) => LICENSED_FACES.find(([re]) => re.test(f))?.[1] ?? null
    check(`Z06 POSITIVE · LICENSED FONTS: every word in every template is set in a licensed face (Inter or Newsreader, SIL OFL — public/fonts/{inter,newsreader}/OFL.txt) — faces seen: ${[...svgFonts].join(" | ")}`,
      svgFonts.size >= 1 && [...svgFonts].every((f) => { const lic = licenceOf(f); return lic !== null && existsSync(join(ROOT, lic)) && /SIL OPEN FONT LICENSE/i.test(raw(lic)) }), [...svgFonts])
    check("POSITIVE CONTROL: the licensed-face finder refuses an unlicensed face (Georgia, Arial, a system serif) and accepts both licensed stacks", licenceOf("Georgia, serif") === null && licenceOf("Arial") === null && licenceOf("serif") === null && licenceOf("Inter, sans-serif") !== null && licenceOf("Newsreader, Georgia, serif") !== null && [...svgFonts].some((f) => /^Newsreader\b/.test(f)))
    const docs = zt.map((t: any) => t.build())
    check("Z06 POSITIVE · LICENSED IMAGES: no template carries a photo, a URL or a logo of its own — every slot is empty until the tenant fills it from its own rights-recorded media",
      docs.length >= ZT_FLOOR && docs.every((d: any) => d.pages.every((p: any) => p.layers.every((l: any) => l.kind !== "image" || (l.role === "photo" ? l.src === null && l.assetRef === null : l.src === "brand:logo" && l.assetRef === null)))) && !docs.some((d: any) => /https?:\/\//.test(JSON.stringify(d.pages))))
    check("POSITIVE CONTROL: the identity finder catches the reference artwork's subscriber, brand and slogan in a specimen", REF_IDENTITY.test("Presented by Deborah Kling") && REF_IDENTITY.test("AXEN Realty") && REF_IDENTITY.test("Your Home Sold Guaranteed") && !REF_IDENTITY.test("Your home, sold with a plan"))
    const files = ["lib/design-studio/template-copy.ts", "lib/design-studio/design-document.ts", "lib/documents/artifact-pdf.ts", "app/dashboard/marketing/studio/components/design-studio-editor.tsx"]
    const hits = files.filter((f) => !raw(f) || REF_IDENTITY.test(codeKeepStrings(f)))
    check("Z06 POSITIVE · NO HARDCODED TENANT IDENTITY: the template words, the studio, the print renderer and the editor (comments stripped, strings kept) name no reference subscriber, brand or slogan", hits.length === 0, hits)
    const fixtureNames = Object.values(BRANDS).flatMap((b: any) => [b.displayName, b.brokerageName, b.agentName, b.licenseLine])
    const leaked = docs.filter((d: any) => REF_IDENTITY.test(JSON.stringify(d)) || fixtureNames.some((n) => JSON.stringify(d).includes(n)))
    check("Z06 POSITIVE · every built template carries NO identity of its own — the tenant's name, agent and License # arrive only through the brand fields at render", docs.length >= ZT_FLOOR && leaked.length === 0, leaked.map((d: any) => d.title))
    const specimen = clone(D.DESIGN_TEMPLATES[0].build()); specimen.pages[0].layers.push(textLayer("ref", 40, 40, 200, 20, 12, "Deborah Kling · Your Home Sold Guaranteed"))
    check("[control] a template carrying a reference identity in its words is CAUGHT by the same finder", REF_IDENTITY.test(JSON.stringify(specimen)))
  })

  await guarded("Z06 NEGATIVE · a heading pushed off a screen canvas is refused at the door", async () => {
    const w = await world()
    const A = actor(UB, BB)
    const c = await S.createDesign(A, { templateId: "fp-social-square-listing" }, w.deps())
    if (!c.ok) { check("Z06 NEGATIVE · (the design could not be opened)", false, c); return }
    const t = await trySave(w, A, c.id, (d) => { const l = d.pages[0].layers.find((x: any) => x.kind === "text"); l.x = 1080 - l.w / 2 })
    check("Z06 NEGATIVE · words pushed half off a square social canvas are REFUSED at save (they would be clipped) and NOTHING is written", onlyReason(t.s, /clipped/) && t.untouched, t.s)
    const ok = await trySave(w, A, c.id, () => {})
    check("[control] the untouched carousel saves through the same door", ok.s.ok === true, ok.s)
  })

  await guarded("Z06 POSITIVE · another tenant's tri-fold through the door", async () => {
    const w = await world()
    const A = actor(UC, BC)
    const o = await quiet(() => openFilled(w, A, "fp-brochure-trifold-listing", PHOTOC, LC))
    const pdf = o.ok ? await quiet(() => S.exportDesign(A, { id: o.id, format: "pdf", expectRevision: o.revision }, w.deps())) : o
    const text = pdf.ok ? (await pdfItems(pdf.bytes)).map(pageText).join(" ") : ""
    const b = BRANDS[BC]
    const others = [BRANDS[BA], BRANDS[BB]].flatMap((x) => [x.displayName, x.brokerageName, x.agentName])
    check("Z06 POSITIVE · an unrelated tenant's listing tri-fold prints ITS brand, agent, License # and listing from the records — and no other tenant's, and no reference identity",
      pdf.ok && text.includes(b.displayName) && text.includes(b.agentName) && text.includes(b.licenseLine) && text.includes("7 Lantern Court") && !others.some((n) => text.includes(n)) && !REF_IDENTITY.test(text), pdf.ok ? text.slice(0, 240) : pdf)
  })
}

// ═══ Z17 (print) — THE PDF A PRINTER RECEIVES ════════════════════════════════════════════════════════════════════════════
async function z17() {
  section("Z17 (print) · the PDF's trim and bleed, the printer's marks, the box kit's tri-fold panels, and PNG/PDF agreement")
  const { S, D } = await modules()
  await guarded("Z17 · printer's marks", async () => {
    const A = await artifactPdf()
    const T = await templateCopy()
    const font = await A.loadPrintFont(ROOT)
    const brand = { primaryColor: "#21445e", accentColor: "#b8873b", brokerageName: "Northgate Home Partners", agentName: "Casey Lindqvist", agentPhone: "555-0142", agentEmail: "casey@northgate.test", licenseLine: "License #SL0055501 (FL)", showEhoMark: true }
    const panels = [1, 2, 3, 4, 5, 6].map((n) => ({ heading: `Panel ${n}`, blocks: [{ kind: "paragraphs", items: ["A short paragraph for the panel."] }] }))
    const piece = (over: Record<string, unknown>) => A.renderPrintPiecePdf({ title: "Marks probe", size: "trifold_letter", layout: "panels", brand, disclaimers: [], createdAt: new Date("2026-12-12T19:00:00Z"), pages: panels, bleed: true, ...over }, { font })
    const hasMarks = (pd: any) => pd.getPages().some((p: any) => /\/VipPrintMarks BMC/.test(contentOf(pd, p)))
    const plain = await pdfLib.PDFDocument.load((await piece({})).bytes)
    const studio = PREP_PDF ? await pdfLib.PDFDocument.load(PREP_PDF) : null
    check("POSITIVE CONTROL: a bleed sheet that does not ask for marks carries NO marks block and its MediaBox is its BleedBox — and neither does the studio's exported tri-fold (the marks are opt-in)",
      !hasMarks(plain) && plain.getPages().every((p: any) => box(p.getMediaBox()).join() === box(p.getBleedBox()).join()) && !!studio && !hasMarks(studio))
    const r = await piece({ marks: true })
    const pd = await pdfLib.PDFDocument.load(r.bytes)
    const pages = pd.getPages()
    check("Z17 POSITIVE · with `marks: true` the media grows a 0.5 in slug around the bleed (negative origin, so nothing on the sheet moves) and the TrimBox and BleedBox are KEPT",
      r.pageCount === 2 && pages.length === 2 && pages.every((p: any) => box(p.getMediaBox()).join() === "-36,-36,882,702" && box(p.getCropBox()).join() === "-36,-36,882,702" && box(p.getTrimBox()).join() === "9,9,792,612" && box(p.getBleedBox()).join() === "0,0,810,630"),
      pages.map((p: any) => ({ media: box(p.getMediaBox()), trim: box(p.getTrimBox()), bleed: box(p.getBleedBox()) })))
    const block = (d: any, p: any) => { const c = contentOf(d, p); const i = c.indexOf("/VipPrintMarks BMC"); return i < 0 ? "" : c.slice(i, c.indexOf("EMC", i) + 3) }
    const marks = pages.map((p: any) => block(pd, p))
    const strokes = (blk: string) => blk.split(/\bQ\b/).filter((s) => /\bS\b/.test(s))
    const moves = (blk: string, dashed: boolean) => strokes(blk).filter((s) => /\[3 2\] 0 d/.test(s) === dashed).map((s) => { const m = /(-?[\d.]+) (-?[\d.]+) m\b/.exec(s); return m ? [Number(m[1]), Number(m[2])] : [NaN, NaN] })
    const foldX = (i: number) => [...new Set(moves(marks[i], true).map(([x]) => x))].sort((a, b) => a - b)
    const want = (side: "outside" | "inside") => T.trifoldFoldsPt(side).map((f: number) => 9 + f)
    check("Z17 POSITIVE · every mark sits in ONE marked-content block tagged VipPrintMarks, in registration colour (all four inks) — 8 crop strokes and 4 dashed fold strokes a sheet",
      marks.every((m: string) => m.length > 0 && strokes(m).length === 12 && moves(m, false).length === 8 && moves(m, true).length === 4 && (m.match(/1 1 1 1 K/g) ?? []).length >= 12), marks.map((m: string) => ({ strokes: strokes(m).length, k: (m.match(/1 1 1 1 K/g) ?? []).length })))
    check(`Z17 POSITIVE · the fold marks stand on each sheet's OWN creases (outside at x ${want("outside").join(", ")}; inside at x ${want("inside").join(", ")} — mirrored)`,
      foldX(0).join() === want("outside").join() && foldX(1).join() === want("inside").join(), { outside: foldX(0), inside: foldX(1) })
    const allEnds: Array<[number, number]> = marks.flatMap((m: string) => strokes(m).flatMap((s) => [...s.matchAll(/(-?[\d.]+) (-?[\d.]+) [ml]\b/g)].map((x) => [Number(x[1]), Number(x[2])])))
    check("Z17 POSITIVE · no crop or fold mark prints into the art: every mark point lies outside the bleed box", allEnds.length >= 48 && allEnds.every(([x, y]) => x < 0 || x > 810 || y < 0 || y > 630), allEnds.filter(([x, y]) => !(x < 0 || x > 810 || y < 0 || y > 630)).slice(0, 4))
    const ev = await A.verifyPdfBytes(r.bytes, { pageCount: 2, sha256: r.sha256 })
    check("Z17 POSITIVE · the marked file still verifies as a whole PDF (the producer's own byte check)", ev.ok, ev.problems)
    const slug = (await pdfItems(r.bytes)).map(pageText)
    check("Z17 POSITIVE · the slug carries the roll fold's spec for the press (from the one geometry), sheet by sheet, below the marks", slug.length === 2 && slug.every((t, i) => t.includes("3.625 in") && t.includes(`sheet ${i + 1}`)), slug.map((t) => t.slice(-160)))
    const items = await pdfItems(r.bytes)
    const xs = [1, 2, 3, 4, 5, 6].map((n) => items[(n - 1) < 3 ? 0 : 1]?.find((i) => i.s.trim() === `Panel ${n}`)?.x ?? NaN)
    const xs0 = await pdfItems((await piece({})).bytes).then((it) => [1, 2, 3, 4, 5, 6].map((n) => it[(n - 1) < 3 ? 0 : 1]?.find((i) => i.s.trim() === `Panel ${n}`)?.x ?? NaN))
    check("Z17 POSITIVE · the marks move nothing on the sheet: every panel heading prints at the same x with and without them", xs.every((x, i) => Math.abs(x - xs0[i]) < 0.01 && Number.isFinite(x)), { xs, xs0 })
    const noBleed = await pdfLib.PDFDocument.load((await piece({ bleed: false, marks: true })).bytes)
    check("Z17 NEGATIVE · marks asked for WITHOUT the bleed are NOT drawn (a crop mark needs the bleed between it and the art — it fails closed rather than print into the trim): no marks block, the page is the trim", !hasMarks(noBleed) && noBleed.getPages().every((p: any) => box(p.getMediaBox()).join() === "0,0,792,612"), noBleed.getPages().map((p: any) => box(p.getMediaBox())))
    const flat = await A.renderPrintPiecePdf({ title: "Flat probe", size: "postcard_6x9", layout: "faces", brand, disclaimers: [], createdAt: new Date("2026-12-12T19:00:00Z"), pages: [{ heading: "Face", blocks: [{ kind: "paragraphs", items: ["A short line."] }] }], bleed: true, marks: true }, { font })
    const fd = await pdfLib.PDFDocument.load(flat.bytes)
    const fblk = block(fd, fd.getPages()[0])
    check("Z17 NEGATIVE · a flat postcard gets its 8 crop strokes and NO fold mark and no tri-fold spec — a crease is never marked where the piece has none (the creases come from the piece's size)", fblk.length > 0 && strokes(fblk).length === 8 && !/\[3 2\] 0 d/.test(fblk) && !(await pdfItems(flat.bytes)).map(pageText).join(" ").includes("3.625 in"), strokes(fblk).length)
  })

  await guarded("Z17 · PNG / PDF agreement", async () => {
    if (!PREP_PDF || !PREP_DOC) { check("Z17 · (no exported tri-fold to compare — see Z04)", false); return }
    const items = await pdfItems(PREP_PDF)
    const cmp: string[] = []
    let seen = 0
    for (const [pi, p] of PREP_DOC.pages.entries()) for (const l of p.layers) {
      if (l.kind !== "text" || l.hidden || !l.text.trim()) continue
      const s = l.caps ? l.text.toUpperCase() : l.text
      const placed = D.placeLines(D.layoutText(s, l.fontSize, l.w, l.face), l, l.fontSize, l.align ?? "left", l.lineHeight ?? 1.25, !!l.bold, l.face)
      const ln = placed.find((x: any) => x.text && x.text.length >= 6)
      if (!ln) continue
      const it = items[pi].find((i) => i.s.trim() === ln.text.trim())
      if (!it) { cmp.push(`p${pi + 1} "${ln.text}" not found`); continue }
      seen++
      if (Math.abs(it.x - (9 + ln.x)) > 1 || Math.abs(it.y - (630 - (9 + ln.baseline))) > 1) cmp.push(`p${pi + 1} "${ln.text}": pdf (${it.x.toFixed(1)}, ${it.y.toFixed(1)}) vs layout (${(9 + ln.x).toFixed(1)}, ${(630 - 9 - ln.baseline).toFixed(1)})`)
    }
    check(`Z17 POSITIVE · the PDF sets every line where the shared layout (the editor's and the PNG's) puts it — ${seen} lines compared within 1 pt`, seen >= 20 && cmp.length === 0, cmp.slice(0, 5))
    const fresh = await S.renderDesignPng(PREP_DOC, 0, { brand: BRANDS[BA], listing: LISTING_FACTS[BA], images: {} })
    const svg = D.pageSvg(PREP_DOC, 0, { brand: BRANDS[BA], listing: LISTING_FACTS[BA], images: {}, mode: "export" }, { pixelWidth: 1650 })
    check("Z17 POSITIVE · the PNG is the same page SVG the editor draws, rasterised at 150 dpi (one renderer for screen and print preview)", fresh.width === 1650 && fresh.height === 1275 && /<svg/.test(svg) && svg.includes('width="1650"'), { w: fresh.width, h: fresh.height })
    const FF2 = pdfLib.PDFName.of("FontFile2"), FN = pdfLib.PDFName.of("FontName")
    const pd = await pdfLib.PDFDocument.load(PREP_PDF)
    const faces = pd.context.enumerateIndirectObjects().filter(([, o]: [unknown, any]) => o instanceof pdfLib.PDFDict && o.get(FF2) !== undefined).map(([, o]: [unknown, any]) => String(o.get(FN)))
    check(`Z17 POSITIVE · the print face is EMBEDDED (FontFile2) and it is the licensed one (${faces.join(", ")})`, faces.length >= 1 && faces.every((f: string) => /Inter|Newsreader/i.test(f)), faces)
  })

  await guarded("Z17 · the box kit's tri-fold on the real widths", async () => {
    const A = await artifactPdf()
    const T = await templateCopy()
    const font = await A.loadPrintFont(ROOT)
    const brand = { primaryColor: "#21445e", accentColor: "#b8873b", brokerageName: "Northgate Home Partners", agentName: "Casey Lindqvist", agentPhone: "555-0142", agentEmail: "casey@northgate.test", licenseLine: "License #SL0055501 (FL)", showEhoMark: true }
    const pages = [1, 2, 3, 4, 5, 6].map((n) => ({ heading: `Panel ${n}`, blocks: [{ kind: "paragraphs", items: ["A short paragraph for the panel."] }] }))
    const r = await A.renderPrintPiecePdf({ title: "Panel probe", size: "trifold_letter", layout: "panels", brand, disclaimers: [], createdAt: new Date("2026-12-12T19:00:00Z"), pages, bleed: true }, { font })
    const items = await pdfItems(r.bytes)
    const xs = [1, 2, 3, 4, 5, 6].map((n) => items[(n - 1) < 3 ? 0 : 1]?.find((i) => i.s.trim() === `Panel ${n}`)?.x ?? NaN)
    const at = (side: "outside" | "inside") => { const ws = T.trifoldPanelWidthsPt(side); return [0, ws[0], ws[0] + ws[1]].map((x) => 9 + x + 20) }
    const want = [...at("outside"), ...at("inside")]
    check(`Z17 POSITIVE · the box kit's printed tri-fold (artifact-pdf, layout panels) sets each panel on the roll fold's real widths — headings at x ${want.join(", ")}`,
      r.pageCount === 2 && xs.every((x, i) => Math.abs(x - want[i]) < 1), { xs: xs.map((x) => Math.round(x * 10) / 10), want })
    const crosses = items.flatMap((p, i) => (T.trifoldFoldsPt(i % 2 === 0 ? "outside" : "inside") as number[]).map((f: number) => 9 + f).flatMap((f: number) => p.filter((t) => t.x < f - 0.5 && t.x + t.w > f + 0.5).map((t) => `sheet ${i + 1}: "${t.s.slice(0, 30)}" over ${f}`)))
    check("Z17 POSITIVE · no printed word of that tri-fold crosses one of its sheet's real creases", crosses.length === 0, crosses.slice(0, 3))
  })
}

async function main() {
  console.log(`wave159-zt-guard — root: ${ROOT}`)
  await z04()
  await z04check()
  await z05()
  await z06()
  await z17()
  const net = G.__ZT.net.length
  check("NO NETWORK: every outbound request is refused by the proof, and none was attempted", net === 0, G.__ZT.net.slice(0, 5))
  console.log(`\n${failed === 0 ? "WAVE159_ZT_PASS" : "WAVE159_ZT_FAIL"}`)
  console.log(`${passed} passed, ${failed} failed`)
  console.log([
    "BLIND SPOTS:",
    " - SIMULATED: in-memory database and storage (scripts/in-memory-supabase.ts); invented brands, photos, listings and codes; no live row, no provider.",
    " - The PHYSICAL fold, ink, paper and colour on press are not checked here (OWNER-HELD: a proof print is the only check of those).",
    " - What is inside a photo (a face, a subject) is judged only from the focal point and the portrait mask; an unbound field's collisions are judged on its label as placeholder.",
    " - The printer's marks are opt-in (renderPrintPiecePdf with bleed + marks); no product caller asks for them yet — the box kit's vendor PDF and a studio printer's PDF are CROSS-LANE.",
    " - Clipping is proven by the shared line breaker's metrics and the rendered PNG sizes; the PNG pixels are not diffed against the PDF raster (no PDF rasteriser in the tree).",
  ].join("\n"))
  process.exit(failed === 0 ? 0 : 1)
}
main().catch((e) => { console.error(e); console.log("\nWAVE159_ZT_FAIL"); console.log(`${passed} passed, ${failed + 1} failed`); process.exit(1) })
