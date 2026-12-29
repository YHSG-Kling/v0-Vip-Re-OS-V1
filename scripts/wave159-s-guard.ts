#!/usr/bin/env tsx
/**
 * scripts/wave159-s-guard.ts — wave 159, lane 159S. THE FIRST-PARTY DESIGN STUDIO (OC-29, gate G159-11; accountable manager
 * asset_manager with campaign_orchestrator). Drives lib/design-studio/design-store.ts — the body of every session door in
 * app/actions/marketing-studio.ts — end to end on an in-memory database, and reads the PDF and PNG it exports back from BYTES.
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-s-guard.ts
 * Base: W159S_ROOT=<base tree> … (the same checks against the pre-lane tree; every section needing a 159S module fails there).
 *
 * Owner canaries: 47 (the editor really changes text, photo and placement, and saves) · 48 (the PDF and PNG carry the latest
 * edits) · 49 (a new branded template works for a tenant unrelated to the reference brand) · 50 (no unlicensed marketplace
 * content is copied). Negative controls, each on the door: saving without rights, another tenant's media / design / listing /
 * QR code, a hidden / removed / covered imprint, an unapproved logo, a pasted photo, the wrong disclaimer, a low-resolution
 * print export, an edit that never persisted, a stale save, a fair-housing flag, no License #, a vendor-editor call with the
 * flag off.
 *
 * SIMULATED: in-memory database and storage (scripts/in-memory-supabase.ts); every network request is counted and refused; the
 * fixture brands, photos and listings are invented here (none is a real tenant, none is the reference subscriber's brand).
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { createHash } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { bodyClaimsApplied, schemaCaches, stagedCacheProblems, stagedState, twoStateControl } from "./packet-register"
// PROOF REACH (lane 159U): this guard loads lib/design-studio/design-document.ts at runtime (load() below), so the static import graph cannot see it; this
// erased type-only import states the dependency (no runtime effect) so scripts/opposite-missing-census.ts counts BOX_KIT_DESIGN_TYPES as read by a proof.
import type {} from "../lib/design-studio/design-document"

const ROOT = process.env.W159S_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 700)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const codeKeepStrings = (f: string) => stripComments(raw(f))
const code = (f: string) => blankStrings(stripComments(raw(f)))

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__S = { net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
}
for (const k of Object.keys(process.env)) if (/CANVA|XARA|DESIGN_STUDIO_VENDOR/i.test(k)) delete process.env[k]
globalThis.fetch = (async (url: unknown) => { G.__S.net.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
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
async function pdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdfParse = req("pdf-parse/lib/pdf-parse.js")
  const pages: string[] = []
  await quiet(() => pdfParse({ data: new Uint8Array(bytes) } as never, {
    pagerender: async (pd: any) => { const tc = await pd.getTextContent({ normalizeWhitespace: true }); const t = tc.items.map((i: any) => i.str).join(" ").replace(/\s+/g, " "); pages.push(t); return t },
  }))
  return pages
}

// ── fixtures (invented; three unrelated brands, none of them the reference subscriber) ──────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000001599`
const BA = id("a", 1), BB = id("b", 1), BC = id("c", 1)
const UA = id("1", 1), UA2 = id("1", 2), UADMIN = id("1", 3), UB = id("2", 1), UC = id("3", 1)
const LA = id("4", 1), LB = id("4", 2), LC = id("4", 3)
const PHOTO1 = id("5", 1), PHOTO2 = id("5", 2), NORIGHTS = id("5", 3), OTHERTENANT = id("5", 4), LOWRES = id("5", 5), PHOTOB = id("5", 6), PHOTOC = id("5", 7), PHOTOA_PDF = id("5", 8)
const QRA = id("6", 1), QRB = id("6", 2), QRC = id("6", 3)
const STORE = "https://store.fixture.test"
const BRANDS: Record<string, any> = {
  [BA]: { brokerageName: "Harborline Realty Partners LLC", displayName: "Harborline Home Group", agentName: "Morgan Avery", phone: "(555) 010-2244", website: "harborline.example", tagline: "Coastal homes, plainly told", licenseLine: "License # SA-0099887 (FL)", brokerageLicenseLine: "Brokerage License # BK-1122334 (FL)", primary: "#0b3d5c", secondary: "#c2a060", accent: "#2f8f83", logoUrl: `${STORE}/a/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  [BB]: { brokerageName: "Cedar and Stone Realty Inc.", displayName: "Cedar & Stone Realty", agentName: "Priya Okafor", phone: "(555) 014-7788", website: "cedarstone.example", tagline: null, licenseLine: "License # ER-100245 (CO)", brokerageLicenseLine: null, primary: "#1f4d3a", secondary: "#e8dcc8", accent: "#c0582f", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  [BC]: { brokerageName: "Lumen Bay Properties", displayName: "Lumen Bay Properties", agentName: "Diego Marsh", phone: "(555) 019-3300", website: "lumenbay.example", tagline: "Light-filled living", licenseLine: "DRE License # 02199887 (CA)", brokerageLicenseLine: "Brokerage DRE # 01987654", primary: "#4a1f5c", secondary: "#f2c6b4", accent: "#e0644c", logoUrl: null, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
}
const BRAND_OF_USER: Record<string, string> = { [UA]: BA, [UA2]: BA, [UADMIN]: BA, [UB]: BB, [UC]: BC }
const scene = (sky: string, ground: string, house: string, w: number, h: number) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 300"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${sky}"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs><rect width="400" height="300" fill="url(#s)"/><rect y="210" width="400" height="90" fill="${ground}"/><polygon points="120,150 200,90 280,150" fill="${house}"/><rect x="135" y="150" width="130" height="80" fill="${house}" opacity="0.85"/><rect x="185" y="185" width="30" height="45" fill="#3b2a1a"/></svg>`)
const jpeg = async (svg: Buffer) => new Uint8Array(await sharp(svg).jpeg({ quality: 88 }).toBuffer())
const logoPng = async () => new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#ffffff"/><path d="M40 150 L100 50 L160 150 Z" fill="#0b3d5c"/><text x="190" y="125" font-family="Inter, sans-serif" font-size="64" fill="#0b3d5c">Harborline</text></svg>`)).png().toBuffer())

async function world() {
  const files: Record<string, Uint8Array> = {
    [`${STORE}/a/photo1.jpg`]: await jpeg(scene("#6fb3d8", "#5a8a4a", "#d9d2c3", 2400, 1800)),
    [`${STORE}/a/photo2.jpg`]: await jpeg(scene("#f08a3c", "#7a5a3a", "#f4e9d8", 2400, 1800)),
    [`${STORE}/a/norights.jpg`]: await jpeg(scene("#999999", "#666666", "#bbbbbb", 2400, 1800)),
    [`${STORE}/b/other.jpg`]: await jpeg(scene("#aa22aa", "#222222", "#ffffff", 2400, 1800)),
    [`${STORE}/a/lowres.jpg`]: await jpeg(scene("#6fb3d8", "#5a8a4a", "#d9d2c3", 320, 240)),
    [`${STORE}/b/photo.jpg`]: await jpeg(scene("#9cc6a0", "#3f6b3f", "#efe6d6", 2400, 1800)),
    [`${STORE}/c/photo.jpg`]: await jpeg(scene("#c9a0dc", "#6b4f7a", "#fbe7de", 2400, 1800)),
    [`${STORE}/a/logo.png`]: await logoPng(),
  }
  const img = (idv: string, b: string, u: string, url: string, rights: any, extra: any = {}) => ({ id: idv, brokerage_id: b, agent_user_id: u, visibility_scope: "agent", asset_type: "image", asset_name: "Fixture photo", asset_url: url, thumbnail_url: null, rights, generation_model: null, metadata: {}, approval_status: "approved", ...extra })
  const own = { source: "tenant_upload", attribution: "Photo taken by the agent (fixture)" }
  const db = memSupabase({
    marketing_assets: [
      img(PHOTO1, BA, UA, `${STORE}/a/photo1.jpg`, own), img(PHOTO2, BA, UA, `${STORE}/a/photo2.jpg`, own),
      img(NORIGHTS, BA, UA, `${STORE}/a/norights.jpg`, {}), img(OTHERTENANT, BB, UB, `${STORE}/b/other.jpg`, own),
      img(LOWRES, BA, UA, `${STORE}/a/lowres.jpg`, own), img(PHOTOB, BB, UB, `${STORE}/b/photo.jpg`, own), img(PHOTOC, BC, UC, `${STORE}/c/photo.jpg`, own),
    ],
    listings: [
      { id: LA, brokerage_id: BA, address: "12 Pier Road", city: "Seaview", state: "FL", list_price: 615000, bedrooms: 3, bathrooms: 2, sqft: 1840, deleted_at: null },
      { id: LB, brokerage_id: BB, address: "48 Aspen Way", city: "Granite Falls", state: "CO", list_price: 729000, bedrooms: 4, bathrooms: 3, sqft: 2410, deleted_at: null },
      { id: LC, brokerage_id: BC, address: "7 Lantern Court", city: "Bayside", state: "CA", list_price: 1185000, bedrooms: 3, bathrooms: 2.5, sqft: 1960, deleted_at: null },
    ],
    listing_media: [], qr_codes: [
      { id: QRA, slug: "hbr-flyer", brokerage_id: BA, is_active: true }, { id: QRB, slug: "cds-flyer", brokerage_id: BB, is_active: true }, { id: QRC, slug: "lbp-box", brokerage_id: BC, is_active: true },
    ],
  }, { uuidIds: true })
  const stored: Array<{ path: string; bytes: Uint8Array; contentType: string }> = []
  const brandOverride: Record<string, any> = {}
  const deps = (over: Record<string, unknown> = {}) => ({
    client: db as any,
    now: new Date("2026-12-07T19:00:00Z"),
    brand: async (actor: any, owner: string) => ({ ...BRANDS[BRAND_OF_USER[owner] ?? actor.brokerageId], ...(brandOverride[owner] ?? {}) }),
    fetchImage: async (u: string) => files[u] ?? null,
    host: async (_s: unknown, path: string, bytes: Uint8Array, contentType: string) => { stored.push({ path, bytes, contentType }); return `docref://documents/${path}` },
    mintQr: async (args: any) => (args.brokerageId === BA ? { status: "placed", qrCodeId: QRA, slug: "hbr-flyer", scanUrl: "https://app.example.test/qr/hbr-flyer" } : args.brokerageId === BC ? { status: "placed", qrCodeId: QRC, slug: "lbp-box", scanUrl: "https://app.example.test/qr/lbp-box" } : { status: "placed", qrCodeId: QRB, slug: "cds-flyer", scanUrl: "https://app.example.test/qr/cds-flyer" }),
    listingScope: async (_svc: unknown, actor: any) => ({ ok: true, apply: (q: any) => q.eq("brokerage_id", actor.brokerageId) }),
    oversees: async (_svc: unknown, actor: any) => (actor.userType === "broker" || actor.userType === "broker_admin" ? { ok: true } : { ok: false, error: "You can't edit another agent's design." }),
    ...over,
  })
  return { db, files, stored, deps, brandOverride }
}
const actor = (userId: string, brokerageId: string, userType = "agent") => ({ userId, brokerageId, userType, agentId: null })
const updatesTo = (db: MemClient, id: string) => db.writes.filter((w) => w.table === "marketing_assets" && w.op === "update" && w.matched > 0 && (db.tables.marketing_assets.find((r) => r.id === id) ? true : false)).length
const rowOf = (db: MemClient, id: string) => db.tables.marketing_assets.find((r) => r.id === id)
async function pixel(png: Uint8Array, x: number, y: number): Promise<[number, number, number]> {
  const { data, info } = await sharp(Buffer.from(png)).raw().toBuffer({ resolveWithObject: true })
  const i = (Math.round(y) * info.width + Math.round(x)) * info.channels
  return [data[i], data[i + 1], data[i + 2]]
}
const near = (a: number[], b: number[], tol = 40) => a.every((v, i) => Math.abs(v - b[i]) <= tol)
const hexRgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))

let S: any = null, D: any = null
async function modules() {
  if (!S) { S = await load("lib/design-studio/design-store.ts"); D = await load("lib/design-studio/design-document.ts") }
  return { S, D }
}

// ═══ §T TEMPLATES, THE SCHEMA, THE TEXT METRICS ══════════════════════════════════════════════════════════════════════════
async function sectionTemplates() {
  section("T · the original gallery (one per artifact type + the seven seller box-kit pieces) and the one document schema")
  const { D } = await modules()
  const types = Object.keys(D.DESIGN_ARTIFACT_TYPES)
  const byType = new Map<string, number>()
  for (const t of D.DESIGN_TEMPLATES) byType.set(t.artifactType, (byType.get(t.artifactType) ?? 0) + 1)
  check(`exactly one template per artifact type (${types.length} types, ${D.DESIGN_TEMPLATES.length} templates)`, types.length >= 23 && D.DESIGN_TEMPLATES.length === types.length && types.every((t) => byType.get(t) === 1), Object.fromEntries(byType))
  // Rule, not waypoint (round QZ, lane QT): the box's pieces are DERIVED from the survivor (presell-policy BOX_KIT_PIECES — the
  // first piece was renamed to the Seller Prep Booklet in round QZ), never restated here, so a rename cannot leave this list behind.
  const boxKit: string[] = [...((await load("lib/listing-presentation/presell-policy.ts")).BOX_KIT_PIECES ?? [])]
  check(`the seller box-kit pieces (OC-30, read from presell-policy BOX_KIT_PIECES: ${boxKit.length}) each have a template, and the studio's box list is exactly that list in that order`,
    boxKit.length === 7 && boxKit.every((k) => byType.get(k) === 1) && JSON.stringify([...D.BOX_KIT_DESIGN_TYPES]) === JSON.stringify(boxKit), { boxKit, studio: D.BOX_KIT_DESIGN_TYPES })
  // Rule, not waypoint (wave 159 round Y, lane Y2 added and rewrote templates): every first-party template names the wave-159 lane
  // that wrote it, and the original 159S gallery keeps its author on every template Y2 did not rewrite.
  const Y2_IDS = new Set(["fp-box-seller-prep-booklet", "fp-box-seller-discovery", "fp-box-home-description", "fp-box-welcome-note", "fp-agent-team-brochure", "fp-property-showcase", "fp-seller-guide", "fp-buyer-guide", "fp-buyer-consultation-worksheet", "fp-newsletter-market-letter"])
  // Round Z (lane ZT) rebuilt the two tri-folds on the printer's real sheet and the six families in place (same ids, same types).
  const ZT_IDS = new Set(["fp-box-prep-trifold", "fp-brochure-trifold-listing", "fp-flyer-feature", "fp-social-square-listing", "fp-story-cover-arch", "fp-thumb-bold", "fp-property-sheet", "fp-infographic-glance", "fp-cma-slides", "fp-email-header", "fp-postcard-neighbor", "fp-box-just-listed-postcard", "fp-book-booklet", "fp-lead-magnet-guide", "fp-deck-clean", "fp-buyer-consult", "fp-open-house-sign", "fp-box-just-listed-sign"])
  check("every template is tagged origin: first-party with its author lane (159S, 159Y2 for the round-Y templates, 159ZT for the round-Z rebuilds)", D.DESIGN_TEMPLATES.every((t: any) => t.origin === "first-party" && /^lane 159[A-Z0-9]+$/.test(t.author) && t.build().template?.author === t.author && (ZT_IDS.has(t.id) ? t.author === "lane 159ZT" : Y2_IDS.has(t.id) || t.author === "lane 159S")))
  const bad: string[] = []
  for (const b of [BA, BB, BC]) for (const t of D.DESIGN_TEMPLATES) { const v = D.validateDesignStructure(t.build(), BRANDS[b]); if (!v.ok) bad.push(`${t.id}@${BRANDS[b].displayName}: ${v.errors[0]}`) }
  check(`every template passes the save-time structure rules under all three fixture brands (${3 * D.DESIGN_TEMPLATES.length} checks)`, bad.length === 0, bad.slice(0, 5))
  {
    // FOLDS AND FINE PRINT (owner, 2026-12-11: "be sure that the fine print doesn't interfere with the dimension"). On the tri-fold
    // (a roll fold: its creases are DERIVED from template-copy's one sheet geometry, and the outside's are not the inside's) a word, a code or the imprint set across a crease is REFUSED, and so is the fine print set on top
    // of other words; the same placements on a flat Letter page are not fold errors. The tri-fold templates pass (above), and
    // every tri-fold template's words and imprint each sit inside one panel.
    const tri = D.designTemplateById("fp-box-prep-trifold")!.build()
    const foldErr = (d: any) => (D.validateDesignStructure(d, BRANDS[BA]).errors as string[]).filter((e) => /runs across a fold/.test(e))
    const withText = (d: any, x: number) => ({ ...d, pages: d.pages.map((p: any, i: number) => i ? p : { ...p, layers: [{ kind: "text", id: "foldprobe", name: "Fold probe", text: "Across the crease", x, y: 40, w: 120, h: 20, fontSize: 12, color: "ink", align: "left" }, ...p.layers] }) })
    const imprintAt = (d: any, x: number, w: number) => ({ ...d, pages: d.pages.map((p: any, i: number) => i !== 1 ? p : { ...p, layers: p.layers.map((l: any) => l.kind === "imprint" ? { ...l, x, w } : l) }) })
    const flat = { ...withText(tri, 220), size: "letter" }
    const TC = await load("lib/design-studio/template-copy.ts")
    const outF = TC.trifoldFoldsPt("outside") as number[], inF = TC.trifoldFoldsPt("inside") as number[]
    const panelsOk = D.DESIGN_TEMPLATES.filter((t: any) => t.size === "trifold_letter").every((t: any) => t.build().pages.every((p: any, pi: number) => p.layers.every((l: any) => !["text", "field", "qr", "imprint"].includes(l.kind) || (D.designFolds(t.size, pi) as number[]).every((f) => !(l.x < f - 0.5 && l.x + l.w > f + 0.5)))))
    const underErr = (D.validateDesignStructure({ ...tri, pages: tri.pages.map((p: any, i: number) => i !== 1 ? p : { ...p, layers: [{ kind: "text", id: "underprobe", name: "Words under the fine print", text: "Hidden words", x: 560, y: 540, w: 150, h: 20, fontSize: 10, color: "ink", align: "left" }, ...p.layers] }) }, BRANDS[BA]).errors as string[]).filter((e) => /fine print sits on top of/.test(e))
    check(`FOLDS — the tri-fold size declares each side's two creases from the one sheet geometry (outside ${outF.join(", ")} pt; inside ${inF.join(", ")} pt — mirrored, so they differ) and a flat size none; every tri-fold template's words, codes and imprint sit inside one panel of their own side`,
      outF.length === 2 && inF.length === 2 && JSON.stringify(D.designFolds("trifold_letter", 0)) === JSON.stringify(outF) && JSON.stringify(D.designFolds("trifold_letter", 1)) === JSON.stringify(inF) && JSON.stringify(outF) !== JSON.stringify(inF) && D.designFolds("letter").length === 0 && panelsOk, { outF, inF })
    check("FOLDS — a word set across a crease is REFUSED; the same word inside a panel is not; the same word at the same x on a flat Letter page is not a fold error",
      foldErr(withText(tri, 220)).length === 1 && foldErr(withText(tri, 30)).length === 0 && foldErr(flat).length === 0, { across: foldErr(withText(tri, 220)), inside: foldErr(withText(tri, 30)), flat: foldErr(flat) })
    check("FOLDS — the fine print stretched across the inside's three panels (the old 756 pt imprint) is REFUSED; set whole on one panel it is not",
      foldErr(imprintAt(tri, 18, 756)).some((e) => /imprint/i.test(e)) && foldErr(imprintAt(tri, 546, 228)).length === 0, foldErr(imprintAt(tri, 18, 756)))
    check("FINE PRINT — the imprint set on top of other words is REFUSED (it would cover them)", underErr.length === 1, underErr)
  }
  const docs = D.DESIGN_TEMPLATES.map((t: any) => t.build())
  check("no template carries a photo, a URL or a pasted logo — every image slot is empty until the tenant fills it from its own media", docs.every((d: any) => d.pages.every((p: any) => p.layers.every((l: any) => l.kind !== "image" || (l.role === "photo" ? l.src === null && l.assetRef === null : l.src === "brand:logo" && l.assetRef === null)))))
  const pageSigs = new Set(docs.map((d: any) => JSON.stringify(d.pages[0].layers.map((l: any) => [l.kind, Math.round(l.x / 20), Math.round(l.y / 20)]))))
  check("templates are genuinely different (distinct first-page layer layouts)", pageSigs.size === docs.length, `${pageSigs.size} distinct of ${docs.length}`)
  // the reference subscriber's brand is never hard-coded (positive control on a specimen)
  const REF = /kling|axen/i
  check("POSITIVE CONTROL: the brand finder catches the reference brand in a specimen", REF.test("Presented by The Kling Group"))
  const mine = ["lib/design-studio/design-document.ts", "lib/design-studio/design-store.ts", "app/dashboard/marketing/studio/components/design-studio-editor.tsx"]
  const hits = mine.filter((f) => REF.test(raw(f)) || !raw(f))
  check("the reference subscriber's brand appears nowhere in the studio's code or templates (canary 50)", hits.length === 0 && docs.every((d: any) => !REF.test(JSON.stringify(d))), hits)
  // the shared Inter advance table equals the font file the PDF embeds
  const AP = await load("lib/documents/artifact-pdf.ts")
  const font = await AP.loadPrintFont(process.cwd())
  const face = font ? AP.readTrueTypeFace(font) : null
  const diff: number[] = []
  if (face) for (let c = 32; c <= 126; c++) if (Math.round(face.advance1000(c)) !== D.PRINT_FACE_ASCII_ADVANCE[c - 32]) diff.push(c)
  check("the editor's text metrics are the embedded print face's own advances (32–126) — the editor, the PNG and the PDF break lines alike", !!face && diff.length === 0, { face: !!face, diff })
  // escaping: a typed string never becomes markup
  const doc = D.DESIGN_TEMPLATES[0].build()
  const t = doc.pages[0].layers.find((l: any) => l.kind === "text")
  t.text = `<script>alert(1)</script>"><img src=x onerror=alert(2)>`
  const svg = D.pageSvg(doc, 0, { brand: BRANDS[BA], listing: null, images: {}, mode: "editor" })
  check("typed text is escaped in the page SVG the editor injects (no <script>, no live attribute)", !/<script/i.test(svg) && !/<img/i.test(svg) && /&lt;script&gt;/i.test(svg))
  const bad2 = D.pageSvg(D.DESIGN_TEMPLATES[0].build(), 0, { brand: { ...BRANDS[BA], primary: `#fff" onload="alert(1)` }, listing: null, images: { x: { href: "javascript:alert(1)", width: 1, height: 1 } }, mode: "editor" })
  check("a hostile brand colour or image href never reaches the SVG", !bad2.includes("onload") && !bad2.includes("javascript:"))
}

// ═══ §R THE ROUND TRIP (canaries 47 and 48) ══════════════════════════════════════════════════════════════════════════════
async function sectionRoundTrip() {
  section("R · edit → save → reload → export: the PDF text and the PNG pixels carry the LATEST saved edit (canaries 47, 48)")
  const { S, D } = await modules()
  const w = await world()
  const A = actor(UA, BA)
  const c = await S.createDesign(A, { templateId: "fp-flyer-feature" }, w.deps())
  check("a design is created from a first-party template as a marketing_assets row the agent owns (approval pending, a draft)", c.ok && rowOf(w.db, c.id)?.agent_user_id === UA && rowOf(w.db, c.id)?.approval_status === "pending" && !rowOf(w.db, c.id)?.metadata?.design?.approval_request, c)
  const r1 = await S.readDesign(A, c.id, w.deps())
  check("reading it returns the saved document at revision 1, the brand kit, the rights-recorded media (the no-rights photo is NOT offered) and the listings in scope",
    r1.ok && r1.revision === 1 && r1.media.some((m: any) => m.id === PHOTO1) && !r1.media.some((m: any) => m.id === NORIGHTS) && !r1.media.some((m: any) => m.id === OTHERTENANT) && r1.listings.length === 1, r1.ok ? { media: r1.media.map((m: any) => m.id) } : r1)
  const original = JSON.parse(JSON.stringify(r1.doc))
  const doc = JSON.parse(JSON.stringify(r1.doc))
  const p0 = doc.pages[0]
  const photo = p0.layers.find((l: any) => l.kind === "image" && l.role === "photo")
  const kicker = p0.layers.find((l: any) => l.kind === "text")
  const rule = p0.layers.find((l: any) => l.kind === "shape" && l.shape === "rule")
  doc.bindings.listingId = LA
  photo.assetRef = { table: "marketing_assets", id: PHOTO2 }; photo.src = "https://attacker.example/ignored.jpg"; photo.rights = { basis: "owned", holder: "typed by the client", source: "marketing_assets" }
  kicker.text = "OPEN SUNDAY 1-3 PM"
  const movedFrom = { x: rule.x, y: rule.y }
  rule.y = rule.y + 40; rule.h = Math.max(rule.h, 4)
  const s1 = await S.saveDesign(A, { id: c.id, doc, baseRevision: 1 }, w.deps())
  check("the save writes revision 2", s1.ok && s1.revision === 2, s1)
  const stampedPhoto = s1.ok ? s1.doc.pages[0].layers.find((l: any) => l.id === photo.id) : null
  check("the server stamps the photo's URL and rights from the TENANT'S media record — the client's typed URL and rights are ignored", stampedPhoto?.src === `${STORE}/a/photo2.jpg` && stampedPhoto?.rights?.holder === BRANDS[BA].brokerageName && stampedPhoto?.rights?.source === "marketing_assets", stampedPhoto)
  const row = rowOf(w.db, c.id)
  check("the save re-opens the approval fingerprint (variants.design.revision) and gives the approval's content gate the words (preview_text)", row?.variants?.design?.revision === 2 && /OPEN SUNDAY 1-3 PM/.test(row?.preview_text ?? ""))
  // reload
  const r2 = await S.readDesign(A, c.id, w.deps())
  const rl = r2.ok ? r2.doc.pages[0].layers : []
  check("RELOAD: the stored document carries the text, the photo and the placement edits (canary 47)",
    r2.ok && r2.revision === 2 && rl.find((l: any) => l.id === kicker.id)?.text === "OPEN SUNDAY 1-3 PM" && rl.find((l: any) => l.id === photo.id)?.assetRef?.id === PHOTO2 && rl.find((l: any) => l.id === rule.id)?.y === movedFrom.y + 40)
  // an edit that NEVER persisted
  const unsaved = JSON.parse(JSON.stringify(r2.doc)); unsaved.pages[0].layers.find((l: any) => l.id === kicker.id).text = "NEVER SAVED"
  const stale = await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: 3 }, w.deps())
  check("NEGATIVE · an export asked for an edit that never persisted (editor at revision 3, store at 2) is refused", !stale.ok && stale.conflict === true && /not saved/.test(stale.error), stale)
  // QR from the one minter
  const qrl = rl.find((l: any) => l.kind === "qr")
  const q = qrl ? await S.placeDesignQr(A, { id: c.id, pageIndex: 0, layerId: qrl.id, destinationUrl: "https://harborline.example/12-pier-road" }, w.deps()) : { ok: false, error: "no QR layer" }
  check("a QR code is placed from the canonical minter onto the saved design (revision 3)", q.ok && q.revision === 3 && /\/qr\/hbr-flyer$/.test(q.scanUrl), q)
  const pdf = await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: 3 }, w.deps())
  check("the PDF exports from the SAVED design", pdf.ok && pdf.mime === "application/pdf" && pdf.revision === 3, pdf.ok ? { warnings: pdf.warnings } : pdf)
  if (pdf.ok) {
    const text = (await pdfPages(pdf.bytes)).join(" ")
    check("PDF TEXT (decoded from bytes): the latest edit is there and the never-saved one is not (canary 48)", text.includes("OPEN SUNDAY 1-3 PM") && !text.includes("NEVER SAVED"), text.slice(0, 200))
    check("PDF TEXT: the bound listing fields, the agent and the brand print from the records", text.includes("12 Pier Road") && text.includes("$615,000") && text.includes("Morgan Avery") && text.includes("Harborline Home Group"))
    check("PDF TEXT: the locked imprint prints the brokerage, License #, the fair-housing line and the flyer's disclaimer", text.includes("Harborline Realty Partners LLC") && text.includes("License # SA-0099887 (FL)") && text.includes("Equal") && /reliable but not guaranteed/.test(text))
    const pd = await pdfLib.PDFDocument.load(pdf.bytes)
    const pg = pd.getPage(0), trim = pg.getTrimBox(), bleed = pg.getBleedBox(), sz = pg.getSize()
    check("PRINT-READY: the page carries the 0.125 in bleed (630×810 pt media), a TrimBox of the 612×792 trim and a BleedBox of the media", Math.round(sz.width) === 630 && Math.round(sz.height) === 810 && Math.round(trim.width) === 612 && Math.round(trim.x) === 9 && Math.round(bleed.width) === 630, { sz, trim, bleed })
    const FF2 = pdfLib.PDFName.of("FontFile2")
    const embeddedFace = pd.context.enumerateIndirectObjects().some(([, o]: [unknown, any]) => o instanceof pdfLib.PDFDict && o.get(FF2) !== undefined)
    check("PRINT-READY: the print face is embedded (a FontFile2 font program, not a standard-14 stand-in)", embeddedFace)
    const ctl = await pdfLib.PDFDocument.create(); const cp = ctl.addPage(); cp.drawText("x", { font: await ctl.embedFont(pdfLib.StandardFonts.Helvetica) })
    const ctlDoc = await pdfLib.PDFDocument.load(await ctl.save())
    check("POSITIVE CONTROL: the same finder reports NO embedded face on a standard-14 Helvetica PDF", !ctlDoc.context.enumerateIndirectObjects().some(([, o]: [unknown, any]) => o instanceof pdfLib.PDFDict && o.get(FF2) !== undefined))
    check("the export is stored in the document-class bucket path and recorded on the row with its hash", w.stored.some((s) => s.path === `client-docs/${BA}/designs/${c.id}/r3-${pdf.sha256.slice(0, 12)}.pdf`) && rowOf(w.db, c.id)?.metadata?.design?.exports?.some((x: any) => x.sha256 === pdf.sha256 && x.revision === 3))
    check("the export ran under the action ledger (law 5: who, what, why, outcome)", Object.values(w.db.tables).some((rows: any) => Array.isArray(rows) && rows.some((r: any) => r.action === "marketing.design.export")))
  }
  const png = await S.exportDesign(A, { id: c.id, format: "png", expectRevision: 3 }, w.deps())
  check("the PNG exports from the SAVED design (print pieces at 150 dpi: 1275×1650)", png.ok && png.mime === "image/png", png.ok ? undefined : png)
  if (png.ok && r2.ok) {
    const meta = await sharp(Buffer.from(png.bytes)).metadata()
    check("PNG size is the trim at 150 dpi", meta.width === 1275 && meta.height === 1650, meta)
    const k = 1275 / 612
    const ph = r2.doc.pages[0].layers.find((l: any) => l.id === photo.id)
    // the two fixture scenes differ in their sky: photo1's is blue (blue > red), photo2's — the replacement — is orange (red ≫ blue)
    const sky = await pixel(png.bytes, (ph.x + ph.w * 0.15) * k, (ph.y + ph.h * 0.12) * k)
    check("PNG PIXELS: the photo frame shows the REPLACED photo (the orange-sky scene), not the original blue-sky one", sky[0] - sky[2] > 60, { sky })
    const rr = r2.doc.pages[0].layers.find((l: any) => l.id === rule.id)
    const accent = hexRgb(BRANDS[BA].accent)
    const at = await pixel(png.bytes, (rr.x + rr.w / 2) * k, (rr.y + rr.h / 2) * k)
    const was = await pixel(png.bytes, (rr.x + rr.w / 2) * k, (movedFrom.y + rr.h / 2) * k)
    check("PNG PIXELS: the moved rule is drawn at its NEW place in the brand accent, and no longer at the old one", near(at, accent, 50) && !near(was, accent, 50), { at, was, accent })
    // the PNG equals a fresh render of the reloaded document, and differs from the template as it was
    const fresh = await S.renderDesignPng(r2.doc, 0, { brand: BRANDS[BA], listing: { id: LA, address: "12 Pier Road", city: "Seaview", state: "FL", price: 615000, beds: 3, baths: 2, sqft: 1840 }, images: {} }).catch(() => null)
    check("the original template render differs from the export (the edit is in the bytes)", !!fresh && (await S.renderDesignPng(original, 0, { brand: BRANDS[BA], listing: null, images: {} }).catch(() => ({ sha256: "x" }))).sha256 !== png.sha256)
  }
  // low resolution (print)
  const lowDoc = JSON.parse(JSON.stringify((await S.readDesign(A, c.id, w.deps())).doc))
  lowDoc.pages[0].layers.find((l: any) => l.id === photo.id).assetRef = { table: "marketing_assets", id: LOWRES }
  const sLow = await S.saveDesign(A, { id: c.id, doc: lowDoc, baseRevision: 3 }, w.deps())
  const pLow = sLow.ok ? await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: sLow.revision }, w.deps()) : sLow
  check("NEGATIVE · a low-resolution photo (320×240 across a letter page) refuses the PRINT PDF and says the pixels per inch", sLow.ok && !pLow.ok && /pixels per inch/.test(pLow.error), pLow)
  const gLow = sLow.ok ? await S.exportDesign(A, { id: c.id, format: "png", expectRevision: sLow.revision }, w.deps()) : sLow
  check("[control] the same design still exports a screen PNG (resolution is a print rule)", gLow.ok === true, gLow.ok ? undefined : gLow)
  return { w, designId: c.id }
}

// ═══ §N NEGATIVE CONTROLS ON THE DOOR ════════════════════════════════════════════════════════════════════════════════════
async function sectionNegatives() {
  section("N · every refusal writes NOTHING")
  const { S } = await modules()
  const w = await world()
  const A = actor(UA, BA)
  const c = await S.createDesign(A, { templateId: "fp-flyer-feature" }, w.deps())
  const r = await S.readDesign(A, c.id, w.deps())
  const base = () => JSON.parse(JSON.stringify(r.doc))
  const photoId = r.doc.pages[0].layers.find((l: any) => l.kind === "image" && l.role === "photo").id
  const imprintId = r.doc.pages[0].layers.find((l: any) => l.kind === "imprint").id
  const refused = async (name: string, mut: (d: any) => void, re: RegExp, who = A, idv = c.id) => {
    const before = JSON.stringify(rowOf(w.db, idv)), writes = w.db.writes.length
    const d = base(); mut(d)
    const s = await S.saveDesign(who, { id: idv, doc: d, baseRevision: Number(rowOf(w.db, idv)?.metadata?.design?.revision ?? 0) }, w.deps())
    check(`NEGATIVE · ${name}`, !s.ok && re.test(JSON.stringify(s)) && JSON.stringify(rowOf(w.db, idv)) === before && w.db.writes.length === writes, s)
  }
  await refused("saving a photo with NO recorded right is refused", (d) => { d.pages[0].layers.find((l: any) => l.id === photoId).assetRef = { table: "marketing_assets", id: NORIGHTS } }, /recorded right/)
  await refused("another tenant's media id is refused", (d) => { d.pages[0].layers.find((l: any) => l.id === photoId).assetRef = { table: "marketing_assets", id: OTHERTENANT } }, /recorded right/)
  await refused("a photo pasted by URL (no media record) is refused", (d) => { const l = d.pages[0].layers.find((x: any) => x.id === photoId); l.assetRef = null; l.src = "https://example.com/found-online.jpg" }, /own media|media library|pasted/i)
  await refused("a HIDDEN imprint is refused", (d) => { d.pages[0].layers.find((l: any) => l.id === imprintId).hidden = true }, /imprint/i)
  await refused("a REMOVED imprint is refused", (d) => { d.pages[0].layers = d.pages[0].layers.filter((l: any) => l.id !== imprintId) }, /imprint/i)
  await refused("an UNLOCKED imprint is refused", (d) => { d.pages[0].layers.find((l: any) => l.id === imprintId).locked = false }, /imprint/i)
  await refused("an imprint COVERED by a later shape is refused", (d) => { const im = d.pages[0].layers.find((l: any) => l.id === imprintId); d.pages[0].layers.push({ kind: "shape", id: "cover1", name: "Cover", shape: "rect", x: im.x - 2, y: im.y - 2, w: im.w + 4, h: im.h + 4, fill: "white" }) }, /cover/i)
  await refused("an unapproved logo (a logo layer carrying its own URL) is refused", (d) => { const lg = d.pages[0].layers.find((l: any) => l.kind === "image" && l.role === "logo"); lg.src = "https://example.com/some-logo.png" }, /logo/i)
  await refused("the WRONG disclaimer for the artifact type (a flyer carrying the CMA disclaimer instead of the listing one) is refused", (d) => { d.pages[0].layers.find((l: any) => l.id === imprintId).disclaimers = ["cma"] }, /disclaimer/i)
  await refused("a listing outside the seat's scope (another tenant's) is refused", (d) => { d.bindings.listingId = LB }, /listing/i)
  await refused("another tenant's QR code is refused", (d) => { const q = d.pages[0].layers.find((l: any) => l.kind === "qr"); Object.assign(q, { qrCodeId: QRB, slug: "cds-flyer", scanUrl: "https://app.example.test/qr/cds-flyer", destinationUrl: "https://x.example" }) }, /QR/)
  await refused("a change of artifact type on an existing design is refused", (d) => { d.artifactType = "postcard" }, /type/i)
  // stale save
  const before = JSON.stringify(rowOf(w.db, c.id))
  const stale = await S.saveDesign(A, { id: c.id, doc: base(), baseRevision: 0 }, w.deps())
  check("NEGATIVE · a stale save (the editor started from an older revision) is refused as a conflict and overwrites nothing", !stale.ok && stale.conflict === true && JSON.stringify(rowOf(w.db, c.id)) === before, stale)
  // another tenant / another agent
  const B = actor(UB, BB)
  const rb = await S.readDesign(B, c.id, w.deps()), sb = await S.saveDesign(B, { id: c.id, doc: base(), baseRevision: 1 }, w.deps()), eb = await S.exportDesign(B, { id: c.id, format: "png", expectRevision: 1 }, w.deps())
  check("NEGATIVE · another tenant's seat cannot read, save or export this design (its id does not exist in their workspace)", !rb.ok && !sb.ok && !eb.ok && /not in your workspace/.test(rb.error + sb.error + eb.error) && JSON.stringify(rowOf(w.db, c.id)) === before, { rb, sb, eb })
  const A2 = actor(UA2, BA)
  const s2 = await S.saveDesign(A2, { id: c.id, doc: base(), baseRevision: 1 }, w.deps())
  check("NEGATIVE · another agent in the same tenant who does not oversee the owner cannot edit it", !s2.ok && /another agent/.test(s2.error) && JSON.stringify(rowOf(w.db, c.id)) === before, s2)
  const ok2 = await S.saveDesign(actor(UADMIN, BA, "broker"), { id: c.id, doc: base(), baseRevision: 1 }, w.deps())
  check("[control] a seat that oversees the owner's work CAN save it (the refusal above is the oversight rule, not a broken save)", ok2.ok === true, ok2)
  // RACE (the PR review's finding on 61359bc92, 2026-12-08): another save lands BETWEEN this save's read and its write — two tabs,
  // or an autosave racing an explicit save. Driven deterministically: the client lands the other save at the moment this save
  // issues its UPDATE, so both saves read the same revision and both pass the read-time check.
  {
    const cur = Number(rowOf(w.db, c.id)?.metadata?.design?.revision ?? 0)
    let interleaved = false
    const racing = new Proxy(w.db as any, {
      get(t, p) {
        if (p !== "from") { const v = Reflect.get(t, p); return typeof v === "function" ? v.bind(t) : v }
        return (table: string) => {
          const q = t.from(table)
          if (table !== "marketing_assets" || interleaved) return q
          return new Proxy(q, {
            get(qt, qp) {
              if (qp !== "update") { const v = Reflect.get(qt, qp); return typeof v === "function" ? v.bind(qt) : v }
              return (...args: unknown[]) => {
                interleaved = true
                const r = rowOf(w.db, c.id) as any
                r.metadata = { ...r.metadata, design: { ...r.metadata.design, revision: cur + 1, saved_by: "the-other-tab" } }
                return qt.update(...args)
              }
            },
          })
        }
      },
    })
    const lost = await S.saveDesign(actor(UADMIN, BA, "broker"), { id: c.id, doc: base(), baseRevision: cur }, { ...w.deps(), client: racing })
    const landed = rowOf(w.db, c.id) as any
    check("RACE · NEGATIVE (red at the previous code: both saves reported revision N+1 and the later replaced the other's edit) a save whose revision moved between its read and its write is refused as a conflict and writes nothing",
      interleaved && !lost.ok && lost.conflict === true && landed?.metadata?.design?.saved_by === "the-other-tab" && Number(landed?.metadata?.design?.revision) === cur + 1,
      { interleaved, lost, savedBy: landed?.metadata?.design?.saved_by, revision: landed?.metadata?.design?.revision })
    const reloaded = await S.saveDesign(actor(UADMIN, BA, "broker"), { id: c.id, doc: base(), baseRevision: cur + 1 }, w.deps())
    check("RACE · POSITIVE CONTROL the same save, reloaded at the revision that landed, saves and moves the revision on by one (the refusal is the race, not a broken save)",
      reloaded.ok === true && reloaded.revision === cur + 2, reloaded)
  }
  const badId = await S.readDesign(A, "not-a-uuid", w.deps())
  check("NEGATIVE · a malformed design id is refused before any read", !badId.ok)
  // fair housing
  const fh = await S.readDesign(A, c.id, w.deps())
  const fdoc = JSON.parse(JSON.stringify(fh.doc)); fdoc.pages[0].layers.find((l: any) => l.kind === "text").text = "Perfect for young families"; fdoc.bindings.listingId = LA
  for (const l of fdoc.pages[0].layers) if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: PHOTO1 }
  for (const l of fdoc.pages[0].layers) if (l.kind === "qr") l.hidden = true
  const fs1 = await S.saveDesign(A, { id: c.id, doc: fdoc, baseRevision: fh.revision }, w.deps())
  const fx = fs1.ok ? await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: fs1.revision }, w.deps()) : fs1
  const fa = fs1.ok ? await S.requestDesignApproval(A, { id: c.id }, w.deps()) : fs1
  check("NEGATIVE · a fair-housing steering phrase saves with a warning but refuses export AND the approval request", fs1.ok && fs1.warnings.some((x: string) => x.startsWith("FAIR_HOUSING")) && !fx.ok && /protected class/.test(fx.error) && !fa.ok && !rowOf(w.db, c.id)?.metadata?.design?.approval_request, { fx, fa })
  // clean it, then: no License # on a print piece
  fdoc.pages[0].layers.find((l: any) => l.kind === "text").text = "Now available"
  const fs2 = await S.saveDesign(A, { id: c.id, doc: fdoc, baseRevision: fs1.ok ? fs1.revision : 0 }, w.deps())
  w.brandOverride[UA] = { licenseLine: null, brokerageLicenseLine: null }
  const nl = fs2.ok ? await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: fs2.revision }, w.deps()) : fs2
  check("NEGATIVE · with no License # in the brand kit, a PRINT piece is refused", !nl.ok && /License #/.test(nl.error), nl)
  delete w.brandOverride[UA]
  // logo missing from the brand kit
  w.brandOverride[UA] = { logoUrl: null }
  const nlogo = fs2.ok ? await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: fs2.revision }, w.deps()) : fs2
  check("NEGATIVE · a logo layer with no logo in the brand kit refuses the export (no stand-in logo is drawn)", !nlogo.ok && /logo/.test(nlogo.error), nlogo)
  delete w.brandOverride[UA]
  const okx = fs2.ok ? await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: fs2.revision }, w.deps()) : fs2
  check("[control] the same design exports once the brand kit carries the License # and the logo", okx.ok === true, okx.ok ? undefined : okx)
  // unbound field
  const ub = await S.readDesign(A, c.id, w.deps())
  const udoc = JSON.parse(JSON.stringify(ub.doc)); udoc.bindings.listingId = null
  const us = await S.saveDesign(A, { id: c.id, doc: udoc, baseRevision: ub.revision }, w.deps())
  const ux = us.ok ? await S.exportDesign(A, { id: c.id, format: "png", expectRevision: us.revision }, w.deps()) : us
  check("NEGATIVE · listing fields with no listing bound refuse the export (nothing is printed in their place)", !ux.ok && /bind the design to a listing/.test(ux.error), ux)
  // approval request → the catalog reads it awaiting approval; an edit after approval re-opens it
  const ab = await S.readDesign(A, c.id, w.deps())
  const adoc = JSON.parse(JSON.stringify(ab.doc)); adoc.bindings.listingId = LA
  const as = await S.saveDesign(A, { id: c.id, doc: adoc, baseRevision: ab.revision }, w.deps())
  const ar = as.ok ? await S.requestDesignApproval(A, { id: c.id }, w.deps()) : as
  check("REQUEST APPROVAL records the request on the saved revision (the row stays pending for the EXISTING approver door)", ar.ok && rowOf(w.db, c.id)?.metadata?.design?.approval_request?.revision === (as.ok ? as.revision : -1) && rowOf(w.db, c.id)?.approval_status === "pending", ar)
  // versions
  const v = await S.saveDesignVersion(A, { id: c.id, name: "Before the open house" }, w.deps())
  const vr = v.ok ? await S.readDesignVersion(A, { id: c.id, n: v.n }, w.deps()) : v
  check("a NAMED VERSION is saved and read back", v.ok && vr.ok && vr.name === "Before the open house" && vr.doc.pages.length === adoc.pages.length, vr)
  check("NEGATIVE · another tenant cannot read a version", !(await S.readDesignVersion(B, { id: c.id, n: 1 }, w.deps())).ok)
}

// ═══ §V VENDOR EDITORS (flag off) ════════════════════════════════════════════════════════════════════════════════════════
async function sectionVendor() {
  section("V · a vendor editor stays behind a flag that is OFF; no credential reaches the browser; never the retired Canva Button")
  const { S } = await modules()
  const net = G.__S.net.length
  const off = S.vendorEditorGate("canva", {})
  check("NEGATIVE · a vendor-editor call with the flag OFF is refused and makes ZERO calls", off.ok === false && off.calls === 0 && /turned off/.test(off.error) && G.__S.net.length === net)
  const on = S.vendorEditorGate("xara", { [S.DESIGN_VENDOR_EDITOR_FLAG]: "on" })
  check("even with the flag ON, no vendor is contracted — the gate still refuses and sends nothing", on.ok === false && on.calls === 0 && /not contracted/.test(on.error))
  const files = ["lib/design-studio/design-document.ts", "lib/design-studio/design-store.ts", "app/dashboard/marketing/studio/components/design-studio-editor.tsx"]
  const VENDOR = /canva\.com|xara\.com|@canva\/|canva-button|designbutton|NEXT_PUBLIC_[A-Z_]*(CANVA|XARA)/i
  check("POSITIVE CONTROL: the vendor finder catches a Canva Button SDK load in a specimen", VENDOR.test(`<script src="https://sdk.canva.com/designbutton/v2/api.js">`))
  const hits = files.filter((f) => !raw(f) || VENDOR.test(codeKeepStrings(f)))
  check("no studio file loads a vendor SDK, names a vendor host, or reads a browser-exposed vendor key", hits.length === 0, hits)
  check("the editor reaches the server only through the session doors (no fetch of its own)", !!raw(files[2]) && !/\bfetch\(/.test(code(files[2])))
}

// ═══ §B CANARY 49 — THREE UNRELATED TENANTS, THEIR OWN BRAND, A NEW TENANT TEMPLATE ═══════════════════════════════════════
async function sectionBrands() {
  section("B · three unrelated fixture tenants: each one's brand prints; a tenant template works only inside its tenant (canary 49)")
  const { S } = await modules()
  const w = await world()
  const plan: Array<[string, string, string, string, string]> = [[UA, BA, "fp-postcard-neighbor", PHOTO1, LA], [UB, BB, "fp-social-square-listing", PHOTOB, LB], [UC, BC, "fp-box-lid", PHOTOC, LC]]
  for (const [u, b, tpl, ph, li] of plan) {
    const A = actor(u, b)
    const c = await S.createDesign(A, { templateId: tpl }, w.deps())
    const r = c.ok ? await S.readDesign(A, c.id, w.deps()) : c
    if (!r.ok) { check(`${BRANDS[b].displayName}: the design opens`, false, r); continue }
    const sellerPiece = tpl === "fp-box-lid"
    const d = JSON.parse(JSON.stringify(r.doc)); d.bindings.listingId = li
    for (const p of d.pages) for (const l of p.layers) { if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: ph }; if (l.kind === "image" && l.role === "logo" && !BRANDS[b].logoUrl) l.hidden = true; if (l.kind === "qr" && !sellerPiece) l.hidden = true }
    let s = await S.saveDesign(A, { id: c.id, doc: d, baseRevision: r.revision }, w.deps())
    // Round Y (G159-N01): a SELLER piece may not leave the studio without its code (the export door refuses a hidden or unplaced one),
    // so the box lid has its code PLACED through the studio's one minter door instead of hidden; every other template hides it.
    if (s.ok && sellerPiece) {
      const ql = d.pages.flatMap((p: any) => p.layers).find((l: any) => l.kind === "qr")
      const q = ql ? await S.placeDesignQr(A, { id: c.id, pageIndex: 0, layerId: ql.id, destinationUrl: "https://lumenbay.example/seller-plan" }, w.deps()) : { ok: false, error: "no QR layer" }
      s = q.ok ? { ...s, revision: q.revision } : q
    }
    const pdf = s.ok ? await S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: s.revision }, w.deps()) : s
    const png = s.ok ? await S.exportDesign(A, { id: c.id, format: "png", expectRevision: s.revision }, w.deps()) : s
    const text = pdf.ok ? (await pdfPages(pdf.bytes)).join(" ") : ""
    const others = Object.values(BRANDS).filter((x: any) => x !== BRANDS[b]).map((x: any) => x.displayName)
    check(`${BRANDS[b].displayName}: the PDF prints ITS brand and License # and no other tenant's`, pdf.ok && text.includes(BRANDS[b].displayName) && text.includes(BRANDS[b].licenseLine) && !others.some((o) => text.includes(o)), pdf.ok ? text.slice(0, 160) : pdf)
    if (png.ok) {
      const { data, info } = await sharp(Buffer.from(png.bytes)).raw().toBuffer({ resolveWithObject: true })
      const want = hexRgb(BRANDS[b].primary); let hit = 0
      for (let i = 0; i < data.length; i += info.channels * 7) if (near([data[i], data[i + 1], data[i + 2]], want, 12)) hit++
      check(`${BRANDS[b].displayName}: the PNG is drawn in ITS primary colour (${BRANDS[b].primary})`, hit > 200, hit)
    } else check(`${BRANDS[b].displayName}: the PNG exports`, false, png)
  }
  // a tenant template: saved by the tenant admin → shared with the workspace → usable by a colleague, invisible to another tenant
  const ADM = actor(UADMIN, BA, "broker")
  const c = await S.createDesign(ADM, { templateId: "fp-property-sheet" }, w.deps())
  const t = c.ok ? await S.saveDesignAsTemplate(ADM, { id: c.id, name: "Harborline open-house sheet" }, w.deps()) : c
  check("a tenant admin saves a design as a WORKSPACE template (visibility brokerage, photos and codes cleared)", t.ok && t.shared === true && rowOf(w.db, t.templateId)?.visibility_scope === "brokerage" && rowOf(w.db, t.templateId)?.asset_type === "template", t)
  const colleague = t.ok ? await S.createDesign(actor(UA2, BA), { templateId: t.templateId }, w.deps()) : t
  check("a colleague in the same tenant starts a design from that template", colleague.ok === true && rowOf(w.db, colleague.id)?.metadata?.design?.doc?.template?.origin === "tenant", colleague)
  const outsider = t.ok ? await S.createDesign(actor(UB, BB), { templateId: t.templateId }, w.deps()) : t
  check("NEGATIVE · another tenant cannot start from it", outsider.ok === false, outsider)
  const own = c.ok ? await S.saveDesignAsTemplate(actor(UA, BA), { id: (await S.createDesign(actor(UA, BA), { templateId: "fp-flyer-feature" }, w.deps())).id, name: "Mine" }, w.deps()) : c
  check("an agent's template stays the agent's (visibility agent)", own.ok && own.shared === false && rowOf(w.db, own.templateId)?.visibility_scope === "agent", own)
  const studio = await S.loadDesignStudio(actor(UB, BB), w.deps())
  check(`the outsider's studio lists every first-party template (${(await modules()).D.DESIGN_TEMPLATES.length}, at least the original 23) and none of the other tenant's`, studio.ok && studio.templates.length === (await modules()).D.DESIGN_TEMPLATES.length && studio.templates.length >= 23 && studio.tenantTemplates.length === 0, studio.ok ? studio.tenantTemplates : studio)
}

// ═══ §W WIRING — the doors, the one mount point, the catalog ═══════════════════════════════════════════════════════════════
// ═══ §L LAW 5 — EVERY SESSION DOOR'S ACT LEAVES ITS EVIDENCE ROW ═════════════════════════════════════════════════════════
async function sectionLedger() {
  section("L · law 5: each of the six session-write doors leaves exactly ONE evidence row naming the seat and the session tenant; autosaves coalesce; another tenant → refused, 0 rows; a refusing ledger refuses the act")
  const { S } = await modules()
  const w = await world()
  const A = actor(UA, BA)
  const led = () => ((w.db.tables as any).agent_action_ledger ?? []) as any[]
  const T0 = new Date("2026-12-07T19:00:00Z")
  const at = (min: number) => new Date(T0.getTime() + min * 60000)
  const one = (label: string, action: string, subject: string, before: number) => {
    const rs = led().filter((r) => r.action === action && r.subject_id === subject)
    const fresh = led().length - before
    check(`${label}: exactly one evidence row (${action}) naming the session seat and tenant, the rule that permitted it, settled executed`,
      fresh === 1 && rs.length === 1 && rs[0].actor_user_id === UA && rs[0].brokerage_id === BA && rs[0].subject_type === "marketing_assets" && rs[0].detail?.seat?.user_id === UA && rs[0].detail?.tenant_source === "session" && /openDesignRow/.test(rs[0].detail?.permitted_by ?? "") && rs[0].status === "executed",
      { fresh, rows: rs.map((r) => ({ status: r.status, actor: r.actor_user_id, brokerage: r.brokerage_id, outcome: r.outcome })) })
  }
  // POSITIVE CONTROL: the finder recognises an evidence row (a planted one, removed again) — a finder that saw nothing would pass "0 rows"
  ;(w.db.tables as any).agent_action_ledger = [{ action: "marketing.design.create", subject_id: "planted", actor_user_id: UA, brokerage_id: BA }]
  check("POSITIVE CONTROL: the row finder sees a planted evidence row", led().filter((r) => r.action === "marketing.design.create" && r.subject_id === "planted").length === 1)
  ;(w.db.tables as any).agent_action_ledger = []

  let n = led().length
  const c = await S.createDesign(A, { templateId: "fp-flyer-feature" }, w.deps({ now: at(0) }))
  check("create works", c.ok, c)
  if (!c.ok) return
  one("createDesignAction", "marketing.design.create", c.id, n)
  const doc0 = (await S.readDesign(A, c.id, w.deps())).doc
  const edit = (doc: any, words: string) => { const d = JSON.parse(JSON.stringify(doc)); d.pages[0].layers.find((l: any) => l.kind === "text").text = words; return d }
  n = led().length
  const s1 = await S.saveDesign(A, { id: c.id, doc: edit(doc0, "FIRST EDIT"), baseRevision: 1 }, w.deps({ now: at(1) }))
  one("saveDesignAction (the save that opens an editing session)", "marketing.design.edit_session", c.id, n)
  n = led().length
  const s2 = await S.saveDesign(A, { id: c.id, doc: edit(s1.doc, "SECOND EDIT"), baseRevision: 2 }, w.deps({ now: at(2) }))
  const s3 = await S.saveDesign(A, { id: c.id, doc: edit(s2.doc, "THIRD EDIT"), baseRevision: 3 }, w.deps({ now: at(3) }))
  check("AUTOSAVE RULE: two more saves inside the open session write 0 ledger rows; the design row counts them (edit_session.saves = 3)", s2.ok && s3.ok && led().length === n && rowOf(w.db, c.id)?.metadata?.design?.edit_session?.saves === 3, { s2: s2.ok, s3: s3.ok, rows: led().length - n, session: rowOf(w.db, c.id)?.metadata?.design?.edit_session })
  n = led().length
  const s4 = await S.saveDesign(A, { id: c.id, doc: edit(s3.doc, "AFTER A BREAK"), baseRevision: 4 }, w.deps({ now: at(40) }))
  check("AUTOSAVE RULE: a save more than 30 minutes after the last one opens a NEW session — one more row", s4.ok && led().filter((r) => r.action === "marketing.design.edit_session" && r.subject_id === c.id).length === 2 && led().length === n + 1, { rows: led().length - n })
  n = led().length
  const v = await S.saveDesignVersion(A, { id: c.id, name: "First proof" }, w.deps({ now: at(41) }))
  check("version save works", v.ok, v)
  one("saveDesignVersionAction", "marketing.design.version_save", c.id, n)
  n = led().length
  const ap = await S.requestDesignApproval(A, { id: c.id, note: "ready" }, w.deps({ now: at(42) }))
  check("approval request works", ap.ok, ap)
  one("requestDesignApprovalAction", "marketing.design.approval_request", c.id, n)
  n = led().length
  const tp = await S.saveDesignAsTemplate(A, { id: c.id, name: "Harbor open house" }, w.deps({ now: at(43) }))
  check("template publish works", tp.ok, tp)
  one("saveDesignAsTemplateAction", "marketing.design.template_publish", c.id, n)
  const cur = (await S.readDesign(A, c.id, w.deps())) as any
  const qi = cur.doc.pages.findIndex((p: any) => p.layers.some((l: any) => l.kind === "qr"))
  const ql = qi >= 0 ? cur.doc.pages[qi].layers.find((l: any) => l.kind === "qr") : null
  n = led().length
  const q = ql ? await S.placeDesignQr(A, { id: c.id, pageIndex: qi, layerId: ql.id, destinationUrl: "https://harborline.example/open-house" }, w.deps({ now: at(44) })) : { ok: false, error: "no QR layer" }
  check("QR placement works (and its own save opens no second session row)", q.ok, q)
  one("placeDesignQrAction", "marketing.design.qr_place", c.id, n)

  // NEGATIVE — another tenant's seat names this design (and this tenant's template): every door refuses, and NO row is written
  const B = actor(UB, BB)
  n = led().length
  const tries = [
    await S.createDesign(B, { templateId: tp.ok ? tp.templateId : "none" }, w.deps({ now: at(50) })),
    await S.saveDesign(B, { id: c.id, doc: cur.doc, baseRevision: cur.revision }, w.deps({ now: at(50) })),
    await S.saveDesignVersion(B, { id: c.id, name: "theirs" }, w.deps({ now: at(50) })),
    await S.requestDesignApproval(B, { id: c.id }, w.deps({ now: at(50) })),
    await S.saveDesignAsTemplate(B, { id: c.id, name: "theirs" }, w.deps({ now: at(50) })),
    await S.placeDesignQr(B, { id: c.id, pageIndex: Math.max(0, qi), layerId: ql?.id ?? "x", destinationUrl: "https://x.example/" }, w.deps({ now: at(50) })),
  ]
  check("NEGATIVE · another tenant's seat: all six doors refuse this tenant's design / template, and 0 evidence rows are written", tries.every((t: any) => t.ok === false) && led().length === n, { refused: tries.map((t: any) => t.ok === false), rows: led().length - n })

  // FAIL CLOSED — a ledger that refuses the claim refuses the act: nothing changes, and the person is told why
  const down = new Proxy(w.db as any, { get(t, p) { if (p === "from") return (tbl: string) => (tbl === "agent_action_ledger" ? { insert: () => ({ select: () => ({ single: async () => ({ data: null, error: { code: "XX000", message: "planted: the ledger is down" } }) }) }) } : t.from(tbl)); const x = t[p]; return typeof x === "function" ? x.bind(t) : x } })
  const before = JSON.stringify(rowOf(w.db, c.id)?.metadata?.design?.versions?.length)
  const assets = w.db.tables.marketing_assets.length
  const fv = await S.saveDesignVersion(A, { id: c.id, name: "blocked" }, w.deps({ client: down, now: at(60) }))
  const fa = await S.requestDesignApproval(A, { id: c.id }, w.deps({ client: down, now: at(60) }))
  const ft = await S.saveDesignAsTemplate(A, { id: c.id, name: "Blocked template" }, w.deps({ client: down, now: at(60) }))
  const fq = ql ? await S.placeDesignQr(A, { id: c.id, pageIndex: qi, layerId: ql.id, destinationUrl: "https://harborline.example/blocked" }, w.deps({ client: down, now: at(60) })) : { ok: true }
  const fc = await S.createDesign(A, { templateId: "fp-flyer-feature" }, w.deps({ client: down, now: at(60) }))
  check("FAIL CLOSED: with the ledger refusing, version / approval request / template / QR / create each REFUSE out loud and change nothing",
    [fv, fa, ft, fq, fc].every((r: any) => r.ok === false && /evidence record/.test(r.error)) && JSON.stringify(rowOf(w.db, c.id)?.metadata?.design?.versions?.length) === before && w.db.tables.marketing_assets.length === assets,
    [fv, fa, ft, fq, fc].map((r: any) => r.ok ? "ok" : r.error))
  const now0 = (await S.readDesign(A, c.id, w.deps())) as any
  const fs = await S.saveDesign(A, { id: c.id, doc: edit(now0.doc, "NEW SESSION BLOCKED"), baseRevision: now0.revision }, w.deps({ client: down, now: at(200) }))
  check("FAIL CLOSED: a save that would OPEN a session refuses out loud with the ledger down (the revision does not move)", fs.ok === false && /evidence record/.test(fs.error) && rowOf(w.db, c.id)?.metadata?.design?.revision === now0.revision, fs)
  const lastAt = Date.parse(rowOf(w.db, c.id)?.metadata?.design?.edit_session?.last_at)
  const fin = await S.saveDesign(A, { id: c.id, doc: edit(now0.doc, "INSIDE THE SESSION"), baseRevision: now0.revision }, w.deps({ client: down, now: new Date(lastAt + 60000) }))
  check("a save INSIDE an open session never touches the ledger, so a ledger outage cannot fail it", fin.ok === true, fin)
}

// ═══ §K THE ONE WRITE LOCK ON A DESIGN ROW (the PR review's third finding, on c446f4ca9, 2026-12-08) ═════════════════════════
// Every OTHER write to a design row — an export receipt, a named version, an approval request — and the Command Center's approve
// and reject rewrote the whole metadata jsonb from what it READ, so an autosave that landed after that read was undone: the
// document and its revision rolled back. Each case is driven deterministically: the export case lands a REAL save (saveDesign
// itself) while the file is being stored; the others land the other write at the moment the write under test issues its UPDATE.
async function sectionWriteLock() {
  section("K · the one write lock: no write to a design row puts back the document it read (the PR review's third finding)")
  const { S } = await modules()
  const w = await world()
  const A = actor(UA, BA)
  const c = await S.createDesign(A, { templateId: "fp-postcard-neighbor" }, w.deps())
  const r = c.ok ? await S.readDesign(A, c.id, w.deps()) : c
  if (!r.ok) { check("§K: the design opens", false, r); return }
  const d0 = JSON.parse(JSON.stringify(r.doc)); d0.bindings.listingId = LA
  for (const p of d0.pages) for (const l of p.layers) { if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: PHOTO1 }; if (l.kind === "image" && l.role === "logo" && !BRANDS[BA].logoUrl) l.hidden = true; if (l.kind === "qr") l.hidden = true }
  const words = (doc: any, text: string) => { const x = JSON.parse(JSON.stringify(doc)); x.pages[0].layers.find((l: any) => l.kind === "text").text = text; return x }
  const s0 = await S.saveDesign(A, { id: c.id, doc: words(d0, "THE EXPORTED WORDS"), baseRevision: r.revision }, w.deps())
  if (!s0.ok) { check("§K: the fixture design saves", false, s0); return }
  const design = () => (rowOf(w.db, c.id) as any)?.metadata?.design
  const textOf = (dd: any) => dd?.doc?.pages?.[0]?.layers?.find((l: any) => l.kind === "text")?.text

  // 1 · EXPORT: an autosave lands while the file is being stored
  let autosaved: any = null
  const exp = await S.exportDesign(A, { id: c.id, format: "png", expectRevision: s0.revision }, w.deps({
    host: async (_s: unknown, path: string) => { autosaved = await S.saveDesign(A, { id: c.id, doc: words(d0, "THE AUTOSAVED WORDS"), baseRevision: s0.revision }, w.deps()); return `docref://documents/${path}` },
  }))
  const afterExport = design()
  check("EXPORT · NEGATIVE (red at the previous code: the receipt write put revision N's document back) an autosave that lands while an export is stored KEEPS its document and its revision",
    exp.ok === true && autosaved?.ok === true && Number(afterExport?.revision) === s0.revision + 1 && textOf(afterExport) === "THE AUTOSAVED WORDS",
    { exp: exp.ok ? "ok" : exp, autosaved, revision: afterExport?.revision, text: textOf(afterExport) })
  check("EXPORT · …and the export's receipt is still recorded, naming the revision it exported (not the one that landed)",
    exp.ok === true && (afterExport?.exports ?? []).some((x: any) => x.sha256 === exp.sha256 && Number(x.revision) === s0.revision), afterExport?.exports)

  // the other write lands at the moment the write under test issues its first marketing_assets UPDATE
  const landing = (land: (row: any) => void) => {
    let fired = false
    const client = new Proxy(w.db as any, {
      get(t, p) {
        if (p !== "from") { const v = Reflect.get(t, p); return typeof v === "function" ? v.bind(t) : v }
        return (table: string) => {
          const q = t.from(table)
          if (table !== "marketing_assets" || fired) return q
          return new Proxy(q, {
            get(qt, qp) {
              if (qp !== "update") { const v = Reflect.get(qt, qp); return typeof v === "function" ? v.bind(qt) : v }
              return (...args: unknown[]) => { fired = true; land(rowOf(w.db, c.id)); return qt.update(...args) }
            },
          })
        }
      },
    })
    return { client, fired: () => fired }
  }
  // what a save landing in between writes, as the save writes it: the document, the revision and the lock's seq move on
  const autosave = (text: string) => (row: any) => {
    const dd = row.metadata.design
    row.metadata = { ...row.metadata, design: { ...dd, doc: words(dd.doc, text), revision: Number(dd.revision) + 1, saved_by: "the-autosave", seq: Number(dd.seq ?? 0) + 1 } }
  }

  // 2 · NAMED VERSION
  {
    const before = design()
    const L = landing(autosave("AUTOSAVED DURING THE VERSION"))
    const v = await S.saveDesignVersion(A, { id: c.id, name: "Proof for the seller" }, w.deps({ client: L.client }))
    const after = design()
    check("VERSION · NEGATIVE (red at the previous code) a named version recorded while an autosave lands keeps the autosave's document and revision",
      L.fired() && v.ok === true && Number(after?.revision) === Number(before?.revision) + 1 && textOf(after) === "AUTOSAVED DURING THE VERSION", { fired: L.fired(), v, revision: after?.revision, text: textOf(after) })
    check("VERSION · …and the version is recorded, a snapshot of the revision it was named from",
      v.ok === true && (after?.versions ?? []).some((x: any) => x.name === "Proof for the seller" && Number(x.revision) === Number(before?.revision)), after?.versions?.map((x: any) => [x.n, x.name, x.revision]))
  }
  // 3 · APPROVAL REQUEST: approval is asked for the revision the person saw, so a save landing in between REFUSES it
  {
    const before = design()
    const status = (rowOf(w.db, c.id) as any)?.approval_status
    const L = landing(autosave("AUTOSAVED DURING THE REQUEST"))
    const a = await S.requestDesignApproval(A, { id: c.id }, w.deps({ client: L.client }))
    const after = design()
    check("APPROVAL REQUEST · NEGATIVE (red at the previous code: the request wrote the old document back) a request whose revision moved underneath it is refused as a conflict, records no request and keeps the autosave",
      L.fired() && a.ok === false && a.conflict === true && !after?.approval_request && Number(after?.revision) === Number(before?.revision) + 1 && textOf(after) === "AUTOSAVED DURING THE REQUEST" && (rowOf(w.db, c.id) as any)?.approval_status === status,
      { fired: L.fired(), a, request: after?.approval_request ?? null, revision: after?.revision, text: textOf(after) })
    const again = await S.requestDesignApproval(A, { id: c.id }, w.deps())
    check("APPROVAL REQUEST · POSITIVE CONTROL asked again at the revision that landed, it is recorded for that revision",
      again.ok === true && Number(design()?.approval_request?.revision) === Number(after?.revision), { again, request: design()?.approval_request })
  }
  // 4 · A SAVE that lands after a receipt was recorded keeps the receipt (the revision did not move, only the lock's seq)
  {
    const before = design()
    const receipt = { format: "pdf", revision: Number(before?.revision), sha256: "f".repeat(64), at: "2026-12-07T19:00:00.000Z", by: UA, ref: "docref://documents/planted" }
    const L = landing((row: any) => { const dd = row.metadata.design; row.metadata = { ...row.metadata, design: { ...dd, exports: [...(dd.exports ?? []), receipt], seq: Number(dd.seq ?? 0) + 1 } } })
    const s = await S.saveDesign(A, { id: c.id, doc: words(before.doc, "SAVED AFTER THE RECEIPT"), baseRevision: Number(before?.revision) }, w.deps({ client: L.client }))
    const after = design()
    check("SAVE · NEGATIVE (red at the previous code: the save wrote back the receipts it had read) a save that lands after another write recorded a receipt keeps that receipt and saves its own edit",
      L.fired() && s.ok === true && textOf(after) === "SAVED AFTER THE RECEIPT" && Number(after?.revision) === Number(before?.revision) + 1 && (after?.exports ?? []).some((x: any) => x.sha256 === receipt.sha256),
      { fired: L.fired(), s, text: textOf(after), receipts: (after?.exports ?? []).length })
  }
  // 5 · THE LOCK ITSELF, and the Command Center's approve / reject that write back the metadata they read
  const lockFn = typeof S.designWriteLock === "function" ? S.designWriteLock : null
  const plain = { asset_kind: "estimate_screenshot", source_url: "https://example.test/x" }
  const lp = lockFn ? lockFn(plain, { ...plain, approval: { approved_by: "u" } }) : null
  check("LOCK · a row with NO design is written exactly as before (no seq is added) and matched by `seq is null`, which every such row satisfies",
    !!lp && lp.op === "is" && lp.value === null && JSON.stringify(lp.metadata) === JSON.stringify({ ...plain, approval: { approved_by: "u" } }), lp)
  const ll = lockFn ? lockFn({ design: { revision: 4 } }, { design: { revision: 4 }, approval: {} }) : null
  const ls = lockFn ? lockFn({ design: { revision: 4, seq: 7 } }, { design: { revision: 4, seq: 7 }, approval: {} }) : null
  check("LOCK · a design written before the lock existed is matched by `is null` and moves to seq 1; a design at seq 7 is matched by `eq 7` and moves to 8",
    !!ll && ll.op === "is" && ll.metadata.design.seq === 1 && !!ls && ls.op === "eq" && ls.value === "7" && ls.metadata.design.seq === 8, { ll, ls })
  if (lockFn) {
    // approveAsset's write, applied as written (its body is judged by source below; its session door is not driven here)
    const read = JSON.parse(JSON.stringify((rowOf(w.db, c.id) as any).metadata))
    autosave("AUTOSAVED DURING THE APPROVAL")(rowOf(w.db, c.id))
    const lock = lockFn(read, { ...read, approval: { fingerprint: "planted", approved_by: UADMIN } })
    const { data, error } = await (w.db as any).from("marketing_assets").update({ approval_status: "approved", metadata: lock.metadata }).eq("id", c.id).eq("brokerage_id", BA).filter(S.DESIGN_WRITE_LOCK, lock.op, lock.value).select("id")
    check("APPROVE · NEGATIVE an approval written from a read that an autosave has since overtaken matches nothing, and the autosave stays",
      !error && (data ?? []).length === 0 && textOf(design()) === "AUTOSAVED DURING THE APPROVAL" && !design()?.approval && !(rowOf(w.db, c.id) as any)?.metadata?.approval, { error, rows: (data ?? []).length, text: textOf(design()) })
    const fresh = JSON.parse(JSON.stringify((rowOf(w.db, c.id) as any).metadata))
    const lock2 = lockFn(fresh, { ...fresh, approval: { fingerprint: "planted", approved_by: UADMIN } })
    const ok = await (w.db as any).from("marketing_assets").update({ approval_status: "approved", metadata: lock2.metadata }).eq("id", c.id).eq("brokerage_id", BA).filter(S.DESIGN_WRITE_LOCK, lock2.op, lock2.value).select("id")
    check("APPROVE · POSITIVE CONTROL the same approval written from the current row lands, keeps the autosaved document and moves the seq on",
      !ok.error && (ok.data ?? []).length === 1 && textOf(design()) === "AUTOSAVED DURING THE APPROVAL" && (rowOf(w.db, c.id) as any)?.metadata?.approval?.approved_by === UADMIN && Number(design()?.seq) === Number(fresh.design.seq ?? 0) + 1, ok)
  }
  const studio = codeKeepStrings("app/actions/marketing-studio.ts")
  const body = (name: string) => { const i = studio.indexOf(`export async function ${name}(`); const j = studio.indexOf("\nexport ", i + 1); return i < 0 ? "" : studio.slice(i, j < 0 ? undefined : j) }
  const locked = (fn: string) => /designWriteLock\(/.test(fn) && /\.from\("marketing_assets"\)\s*\.update\(\{[\s\S]*?\}\)(?:\s*\.(?:eq|filter)\([^)]*\))*?\s*\.filter\(DESIGN_WRITE_LOCK, lock\.op, lock\.value\)(?:\s*\.(?:eq|filter)\([^)]*\))*\s*\.select\("id"\)/.test(fn)
  check("SOURCE (stripped) · approveAsset and rejectAsset both write through designWriteLock and filter their UPDATE on DESIGN_WRITE_LOCK",
    locked(body("approveAsset")) && locked(body("rejectAsset")), { approve: locked(body("approveAsset")), reject: locked(body("rejectAsset")) })
  check("POSITIVE CONTROL · the same finder refuses the previous shape (an UPDATE with no lock filter)",
    !locked(`export async function approveAsset() { const lock = designWriteLock(a, b); await supabase.from("marketing_assets").update({ metadata: lock.metadata }).eq("id", assetId).eq("brokerage_id", brokerageId).select("id") }`))
  const store = codeKeepStrings("lib/design-studio/design-store.ts")
  const updates = store.match(/\.from\("marketing_assets"\)\.update\(/g)?.length ?? 0
  const lockedUpdates = store.match(/\.filter\(DESIGN_WRITE_LOCK, lock\.op, lock\.value\)/g)?.length ?? 0
  check("SOURCE (stripped) · every UPDATE of a design row in design-store.ts carries the lock filter (the save and the one patch writer)",
    updates === 2 && lockedUpdates === updates, { updates, lockedUpdates })
}

async function sectionWiring() {
  section("W · the session doors, the one mount point, the Command Center")
  const act = codeKeepStrings("app/actions/marketing-studio.ts")
  const DOORS = ["loadDesignStudioAction", "createDesignAction", "readDesignAction", "saveDesignAction", "saveDesignVersionAction", "readDesignVersionAction", "requestDesignApprovalAction", "saveDesignAsTemplateAction", "placeDesignQrAction", "exportDesignAction"]
  const bad = DOORS.filter((n) => { const at = act.indexOf(`export async function ${n}(`); if (at < 0) return true; const sig = act.slice(at, act.indexOf("{", at)); const body = act.slice(act.indexOf("{", at), act.indexOf("{", at) + 160); return /brokerage|tenant/i.test(sig) || !/^\{\s*const door = await designDoor\(\)\s*if \(!door\.ok\)/.test(body) })
  check(`all ${DOORS.length} design doors are async server actions whose FIRST act is the session gate, and none takes a tenant parameter`, act.startsWith('"use server"') && bad.length === 0, bad)
  const door = act.slice(act.indexOf("async function designDoor("), act.indexOf("export async function loadDesignStudioAction"))
  const iCtx = door.indexOf("getAgentContext()"), iGate = door.indexOf("assertMarketingStudioAccess("), iSvc = door.indexOf("createServiceClient()")
  check("designDoor: the session (getAgentContext) → the studio feature gate → the service client, in that order; it refuses with no workspace", iCtx > 0 && iGate > iCtx && iSvc > iGate && /if \(!userId \|\| !brokerageId\) return \{ ok: false/.test(door))
  const ccc = codeKeepStrings("app/dashboard/marketing/studio/components/content-command-center.tsx")
  check("the editor is loaded by dynamic import from its ONE mount point (the Command Center), with SSR off", (ccc.match(/dynamic\(\(\) => import\("\.\/design-studio-editor"\)/g) ?? []).length === 1 && /ssr: false/.test(ccc.slice(ccc.indexOf("design-studio-editor"), ccc.indexOf("design-studio-editor") + 120)))
  const dir = join(ROOT, "app/dashboard/marketing")
  const importers: string[] = []
  const walk = (d: string) => { if (!existsSync(d)) return; for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(tsx?|jsx?)$/.test(n) && /design-studio-editor/.test(stripComments(readFileSync(p, "utf8"))) && !p.endsWith("design-studio-editor.tsx")) importers.push(p.slice(ROOT.length + 1)) } }
  walk(dir)
  check("nothing else under app/dashboard/marketing imports the editor", importers.length === 1 && importers[0].endsWith("content-command-center.tsx"), importers)
  check("the Command Center offers 'Edit design' only on a row the catalog marks as a design", /selected\.design \?[\s\S]{0,200}setDesignOpen\(\{ id: selected\.sourceId \}\)/.test(ccc) && /Edit design/.test(ccc))
  const cat = codeKeepStrings("lib/marketing/content-catalog.ts")
  check("the catalog reads a design that was never sent for approval as a DRAFT (not awaiting an approver), and flags the row as a design", /designOf\(r\) && r\.approval_status === "pending" && !\(r\.metadata as Row\)\.design\.approval_request \? "draft"/.test(cat) && /design: m\.design \?\? null/.test(cat))
  const ed = codeKeepStrings("app/dashboard/marketing/studio/components/design-studio-editor.tsx")
  const used = DOORS.filter((n) => (ed.match(new RegExp(`\\b${n}\\(`, "g")) ?? []).length >= 1)
  check("every door the editor imports is wired to a control (a control that is not built is not shown)", used.length === DOORS.length, DOORS.filter((n) => !used.includes(n)))
  check("the editor gives the canvas an accessible name, keyboard moves/resizes/undo/redo/save, and named controls for every layer", /role="application"/.test(ed) && /aria-label=\{`Page \$\{pageIndex \+ 1\}/.test(ed) && /ArrowLeft/.test(ed) && /e\.altKey/.test(ed) && /"z"/.test(ed) && /"y"/.test(ed) && /"s"/.test(ed) && /aria-pressed=\{l\.id === selectedId\}/.test(ed))
  check("autosave saves through the same door after a pause, and every export flushes the save first", /AUTOSAVE_MS/.test(ed) && /const doExport[\s\S]{0,200}await flush\(\)/.test(ed))
  const pkt = raw("supabase/migrations/m1372-a-marketing-asset-may-be-a-draft.sql")
  // By STATE (scripts/packet-register.ts), never pinned to the NOT APPLIED header — the integrator's stamp would turn that pin red
  // because the work finished (CLAUDE.md §2). UNAPPLIED: scripts/check-vocabularies.ts does not yet hold the packet's CHECK (the
  // catalog reads an unsent design as a draft from 'pending', above); STAMPED: every value of it, 'draft' included, is in the
  // regenerated vocabulary cache.
  const CACHES = schemaCaches(ROOT)
  const stateJudge = (c: string, k: typeof CACHES) => [...stagedCacheProblems(c, k).problems, ...bodyClaimsApplied(c)]
  const st = stagedCacheProblems(pkt, CACHES)
  check(`the draft vocabulary change is an OWNER SQL PACKET in an admitted state (${st.state ?? "neither"}) — UNAPPLIED: the vocabulary cache does not hold its CHECK · STAMPED: 'draft' and the rest are in the regenerated cache (the code works before and after it)`,
    !!pkt && st.state !== null && st.cacheable === 1 && stateJudge(pkt, CACHES).length === 0, { head: pkt.split("\n", 1)[0], problems: st.problems })
  const c1372 = pkt ? twoStateControl(pkt, CACHES, stateJudge) : ["m1372 absent"]
  check("POSITIVE CONTROL (both states) the rule admits m1372 headed NOT APPLIED before the apply and stamped after the regeneration, refuses either head against the crossed vocabulary caches, and refuses every near-miss head", c1372.length === 0, c1372)
}

async function main() {
  console.log(`WAVE 159S — the first-party Design Studio (root: ${ROOT === process.cwd() ? "worktree" : ROOT})`)
  for (const [name, fn] of [["T", sectionTemplates], ["R", sectionRoundTrip], ["N", sectionNegatives], ["V", sectionVendor], ["B", sectionBrands], ["L", sectionLedger], ["K", sectionWriteLock], ["W", sectionWiring]] as const) {
    try { await fn() } catch (e) { check(`§${name} could not run: ${(e as Error)?.message ?? e}`, false) }
  }
  check("the proof made no network request", G.__S.net.length === 0, G.__S.net)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_S_PASS" : "WAVE159_S_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  - SIMULATED: in-memory database and storage; no live RLS, bucket or session. The doors in app/actions/marketing-studio.ts are judged by stripped source; their bodies (design-store.ts) are driven.")
  console.log("  - The listing scope and the oversight rule are test doubles here; the defaults are the canonical resolveAgentWorkListScope / assertOverseesAgentWork, which their own guards prove.")
  console.log("  - Optimistic concurrency is in each UPDATE's own filter (the stored revision for a save, the design's write seq for every write), so the database decides which of two racing writes lands. approveAsset / rejectAsset are judged by stripped source and their write shape is driven directly; their session doors are not driven here. A writer OUTSIDE these files that rewrites a design row's metadata without the lock is not seen by this guard.")
  console.log("  - License # presence is checked; WHICH states require what wording on advertising is not (no per-state rule table exists in the repo).")
  console.log("  - Template originality against marketplaces (canary 50) cannot be proved by code: what is proved is first-party authorship tags, no embedded media or URLs, and no reference-brand strings.")
  console.log("  - The editor UI is not driven here; it is judged by source and by the screenshots in the lane's artifacts. The catalog's draft rule is read from source, not driven.")
  console.log("  - PDF text is decoded with pdf.js (pdf-parse); layout is judged by eye on the rendered pages.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
