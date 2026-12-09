#!/usr/bin/env tsx
/**
 * scripts/wave159-y2-guard.ts — wave 159 round Y, lane Y2 (owner message 2026-12-09 point 3: the templates). Accountable manager
 * asset_manager. Supports gate G159-N01 (printed pieces carry a QR slot) with RENDERED proofs.
 *
 * What it drives, end to end, through the EXISTING renderers (no second renderer, no second QR minter):
 *  · the seller box: lib/listing-presentation/box-kit-pieces.ts sellerBoxKitPieceInputs (the seven and the inserts) on SIMULATED
 *    meeting-kit facts, each piece rendered by lib/documents/artifact-pdf.ts renderPrintPiecePdf, its QR DECODED back out of the PDF
 *    (scripts/pdf-qr-decode.ts), its words read back with pdf.js; assembleSellerBoxKit's buyer refusal on an in-memory database;
 *  · the gallery: every template lane Y2 wrote and every seller box template, through the Design Studio doors
 *    (lib/design-studio/design-store.ts createDesign → readDesign → saveDesign → placeDesignQr → exportDesign PDF and PNG);
 *  · the shared copy: lib/design-studio/template-copy.ts.
 *
 * Run:  NODE_OPTIONS=--max-old-space-size=3072 npx tsx scripts/wave159-y2-guard.ts
 * Base: W159Y2_ROOT=<base tree> … (the same checks against the pre-lane tree; red there).
 *
 * SIMULATED: in-memory database and storage (scripts/in-memory-supabase.ts); every network request is refused and counted; the
 * brands, sellers, homes, photos and codes are invented here (none is a real tenant, none is the reference subscriber). Every file
 * this writes goes to a fresh directory under os.tmpdir(), named simulated-*.
 */
import { existsSync, readFileSync, statSync, mkdtempSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { pathToFileURL } from "node:url"
import { registerHooks, createRequire } from "node:module"
import { createHash } from "node:crypto"
import { stripComments, blankStrings } from "./strip-comments"
import { memSupabase, type MemClient } from "./in-memory-supabase"
import { decodeQrMatrix, pdfQrCodes, referenceMatrix } from "./pdf-qr-decode"
// PROOF REACH: the modules below are loaded at runtime from W159Y2_ROOT (load()), so the static graph cannot see them; these erased
// type-only imports state the dependency (no runtime effect).
import type {} from "../lib/design-studio/template-copy"
import type {} from "../lib/listing-presentation/box-kit-pieces"

const ROOT = process.env.W159Y2_ROOT || process.cwd()
let passed = 0, failed = 0
function check(name: string, ok: boolean, detail?: unknown) {
  if (ok) { passed++; console.log(`  ✓ ${name}`) } else { failed++; console.log(`  ✗ ${name}${detail !== undefined ? `\n      ${JSON.stringify(detail)?.slice(0, 900)}` : ""}`) }
}
const section = (s: string) => console.log(`\n═══ ${s} ═══`)
const raw = (f: string) => { const p = join(ROOT, f); return existsSync(p) ? readFileSync(p, "utf8") : "" }
const code = (f: string) => blankStrings(stripComments(raw(f)))
const OUT = mkdtempSync(join(tmpdir(), "w159y2-proofs-"))
const proofs: string[] = []

// ── seams (installed BEFORE any app module loads) ─────────────────────────────────────────────────────────────────────────────
const G = globalThis as any
G.__Y2 = { net: [] as string[] }
const BY_SPEC: Record<string, string> = {
  "server-only": "export {}",
  "next/cache": "export function revalidatePath(){}; export function revalidateTag(){}; export function unstable_noStore(){}",
}
for (const k of Object.keys(process.env)) if (/CANVA|XARA|DESIGN_STUDIO_VENDOR/i.test(k)) delete process.env[k]
globalThis.fetch = (async (url: unknown) => { G.__Y2.net.push(String(url).slice(0, 80)); throw new Error("network refused by the proof") }) as typeof fetch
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
const squash = (s: string) => s.replace(/\s+/g, "")
const has = (hay: string, needle: string) => squash(hay).includes(squash(needle))
const save = (name: string, bytes: Uint8Array) => { const p = join(OUT, name); writeFileSync(p, bytes); proofs.push(p); return p }
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex")

// ── the finders every negative uses (each proved on a specimen before it is trusted) ─────────────────────────────────────────────
const REF_IDENTITY = /kling|axen|deborah|sold guaranteed/i
const SNAKE = /\b[a-z]+_[a-z]+(?:_[a-z]+)*\b/
const CUT = /…|\.\.\./
const DOLLAR = /\$\s?\d/
const PERCENT = /\d\s?%/
const BROKEN = /\bundefined\b|\bnull\b|\bNaN\b|\[object /
const CLICHE = /game[- ]changer|dream home|nestled|stunning|must[- ]see|won'?t last|hidden gem|turn[- ]key|boasts/i
/** Every string a person reads in a composed box piece: layout keys, the QR's scan address and the brand's own fields are machine
 *  values, not printed words (the same walk as scripts/wave159-d-guard.ts). */
const visibleText = (v: unknown, key = ""): string[] => {
  if (["kind", "size", "layout", "scanUrl", "brand", "createdAt", "sideInches"].includes(key)) return []
  if (typeof v === "string") return [v]
  if (Array.isArray(v)) return v.flatMap((x) => visibleText(x))
  if (v && typeof v === "object" && !(v instanceof Date)) return Object.entries(v).flatMap(([k, x]) => visibleText(x, k))
  return []
}

// ── fixtures (SIMULATED; invented) ──────────────────────────────────────────────────────────────────────────────────────────────
const id = (p: string, n: number) => `${p}${String(n).padStart(7, "0")}-0000-4000-8000-000000159002`
const BA = id("a", 1), BB = id("b", 1), UA = id("1", 1), UB = id("2", 1)
const LA = id("4", 1), LB = id("4", 2)
const PHOTOA = id("5", 1), PHOTOB = id("5", 2)
const PID = id("7", 1), PBUY = id("7", 2), PLIST = id("7", 3), CID = id("8", 1), EV = id("9", 1)
const NOW = new Date("2026-12-07T19:00:00Z")
const ORIGIN = "https://app.example.test"
const STORE = "https://store.fixture.test"

// box-kit brands (ClientPdfBrand)
const KIT_BRAND_A = { primaryColor: "#21445e", accentColor: "#b8873b", brokerageName: "Northgate Home Partners", agentName: "Casey Lindqvist", agentPhone: "555-0142", agentEmail: "casey@northgate.test", licenseLine: "License #SL0055501 (FL)", showEhoMark: true }
const KIT_BRAND_B = { primaryColor: "#3c5a3a", accentColor: "#d07a2c", brokerageName: "Ridgeview Realty Collective", agentName: "Avery Moss", agentPhone: "555-0177", agentEmail: "avery@ridgeview.test", licenseLine: "License #SL0077702 (FL)", showEhoMark: true }
// studio brands (DesignBrand)
const STUDIO_BRANDS: Record<string, any> = {
  [BA]: { brokerageName: "Tidewater Lane Realty LLC", displayName: "Tidewater Lane Homes", agentName: "Casey Lindqvist", phone: "(555) 014-2210", website: "tidewaterlane.example", tagline: "Homes by the water, plainly described", licenseLine: "License # SL-0055501 (FL)", brokerageLicenseLine: "Brokerage License # BK-0044102 (FL)", primary: "#21445e", secondary: "#e7dfcf", accent: "#b8873b", logoUrl: `${STORE}/a/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
  [BB]: { brokerageName: "Ridgeview Realty Collective Inc.", displayName: "Ridgeview Realty", agentName: "Avery Moss", phone: "(555) 018-4471", website: "ridgeview.example", tagline: "Homes in the foothills", licenseLine: "License # ER-200871 (CO)", brokerageLicenseLine: null, primary: "#3c5a3a", secondary: "#efe6d2", accent: "#d07a2c", logoUrl: `${STORE}/b/logo.png`, fairHousing: "Equal Housing Opportunity.", fontFamily: null },
}
const BRAND_OF_USER: Record<string, string> = { [UA]: BA, [UB]: BB }

const said = (value: unknown, at = "2026-12-01T15:00:00Z") => ({ value, said_by: "seller", said_by_user_id: null, door: "seller_self_booking", at })
const STRENGTH = "The screened back porch and the morning light in the kitchen"
const STORY = "We planted the oak by the driveway the summer we moved in, and the whole street comes over for the July cookout"
// The seller's own figures (SIMULATED): list prices, the net sheet's proceeds, the CMA range, each comparable's sale and adjusted price.
const LIST_PRICES = [498000, 512000, 529000]
const SELLER_FIGURES = [...LIST_PRICES, ...LIST_PRICES.map((p) => p - 5000), 495000, 530000, 489000, 505000, 521000, 494000, 509000, 523000]
const figRe = (n: number) => new RegExp(`\\b${String(n).slice(0, -3)},?${String(n).slice(-3)}\\b`)

async function kitFacts(SU: any, over: { property?: Record<string, unknown> } = {}) {
  const answers: Record<string, any> = {
    home_strengths: said(STRENGTH), home_story: said(STORY), sale_goals: said("Sell before summer and settle the next place first"),
    preferred_timing: said("1-3_months"), next_home_secured: said("not_yet"), biggest_worry: said("Keeping the house ready for showings with two dogs"),
    roof_year: said(2021),
  }
  const upgrades = [{ description: "New roof in 2021", completedOn: "2021-06-01", source: SU.describeAnswerSource(answers.roof_year) }]
  return {
    brokerageId: BA, runId: null, principalUserId: UA, contactName: "Jordan Ellis",
    appointment: { at: "2026-12-15T21:00:00Z", zone: "America/Chicago", zoneSource: "booking", status: "scheduled", calendarEventId: EV },
    presentation: { id: PID, brokerage_id: BA, state: "FL", built_at: "2026-12-05T15:00:00Z", created_at: "2026-12-05T15:00:00Z", property_address: "41 Heron Point Lane, Seaview FL", property_data: { county: "Okaloosa" },
      contact_id: CID, appointment_id: EV, presentation_type: "listing", cma_low_value: 495000, cma_mid_value: 512000, cma_high_value: 530000,
      net_sheet: [["aggressive", LIST_PRICES[0]], ["target", LIST_PRICES[1]], ["stretch", LIST_PRICES[2]]].map(([pp, p]) => ({ pricePoint: pp, listPrice: p, estimatedCommission: 0, estimatedClosingCosts: 5000, estimatedSellerProceeds: Number(p) - 5000 })) },
    cma: { report: { created_at: "2026-12-05T15:00:00Z" }, comps: [489000, 505000, 521000].map((s, i) => ({ id: `comp-${i + 1}`, address: `${10 + i} Egret Court`, status: "closed", salePrice: s, listPrice: s + 4000, adjustedPrice: [494000, 509000, 523000][i], saleDate: `2026-0${8 + i}-15`, source: "the brokerage's IDX/MLS feed", beds: 3, baths: 2, sqft: 1850 + i * 50, daysOnMarket: 18 + i * 6, adjustments: [] })), notes: [], engineError: null },
    packet: null, upgrades: [{ description: "New roof in 2021", status: null }], channels: { social: [], idxConnected: false, publicSlug: null },
    property: { beds: 3, baths: 2, sqft: 1920, yearBuilt: 1998, sourceNote: "County public record", isEstimate: false, source: "public_record", ...(over.property ?? {}) },
    intake: { answers, status: "partial", upgradesBasis: "seller_upgrades", upgrades,
      sources: Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, SU.describeAnswerSource(a)])),
      prep: { basis: "seller_answers", items: [{ title: "Service the heating and air before the photos", why: "A recent service record answers a buyer's first question about the system.", basis: "your roof year" }] },
      chapter: SU.sellerChapterFacts({ answers, upgrades, upgradesBasis: "seller_upgrades" }), questions: [], unreadable: [] },
  }
}

// ═══ §C THE SHARED COPY ═════════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionCopy() {
  section("C · the shared copy (lib/design-studio/template-copy.ts): original words, plain English, fair-housing-safe, ONE vocabulary for both renderers")
  const C = await load("lib/design-studio/template-copy.ts")
  const FH = await load("lib/compliance/client-text-guard.ts")
  const sellerKeys: string[] = C.SELLER_SECTIONS.map((s: any) => s.key)
  const buyerKeys: string[] = C.BUYER_SECTIONS.map((s: any) => s.key)
  const wellFormed = (ss: any[]) => ss.every((s) => s.eyebrow && s.heading && s.sub && Array.isArray(s.cards) && s.cards.length === 3 && s.cards.every((c: any) => c.title && c.text))
  check(`the seller handbook's structure: ${sellerKeys.length} chapters, each an eyebrow, a heading, one line and three cards, keys unique`, sellerKeys.length >= 1 && new Set(sellerKeys).size === sellerKeys.length && wellFormed(C.SELLER_SECTIONS))
  check(`the buyer handbook's structure: ${buyerKeys.length} chapters, each an eyebrow, a heading, one line and three cards, keys unique`, buyerKeys.length >= 1 && new Set(buyerKeys).size === buyerKeys.length && wellFormed(C.BUYER_SECTIONS))
  check("the presentation's explanatory pages are a subset of the seller chapters (one vocabulary, never a second copy)", C.PRESENTATION_SECTION_KEYS.length >= 1 && C.PRESENTATION_SECTION_KEYS.every((k: string) => sellerKeys.includes(k)))
  check("the newsletter copy carries an unsubscribe line and a mailing-address line that says it must be filled before sending", /unsubscribe/i.test(C.NEWSLETTER_COPY.unsubscribe) && /required before sending/i.test(C.NEWSLETTER_COPY.postalAddress))
  const words = (Object.entries(C) as Array<[string, unknown]>).filter(([k]) => k !== "PRESENTATION_SECTION_KEYS").flatMap(([, v]) => walkNoKeys(v))
  check(`[control] the finders see their defect in specimens (cut, snake_case, licence, exclamation, cliché, $ / %, fair housing)`,
    CUT.test("answers at your meeting on March…") && SNAKE.test("your next_home_secured answer") && /licence/i.test("Licence #") && /!/.test("Sold fast!") && CLICHE.test("A stunning dream home") && DOLLAR.test("$5,000") && PERCENT.test("3%") && FH.hasFairHousingViolation("A family-friendly street near great schools"))
  const bad = (re: RegExp) => words.filter((s) => re.test(s)).slice(0, 4)
  check(`every printed string of the shared copy (${words.length} strings) is whole, plain English and US-spelled: no cut, no snake_case, no "licence", no exclamation mark, no cliché`,
    words.length > 100 && bad(CUT).length === 0 && bad(SNAKE).length === 0 && bad(/licence/i).length === 0 && bad(/!/).length === 0 && bad(CLICHE).length === 0, { cut: bad(CUT), snake: bad(SNAKE), licence: bad(/licence/i), bang: bad(/!/), cliche: bad(CLICHE) })
  check("the shared copy states no invented figure: no dollar amount and no percentage anywhere (a number a reader could act on comes from a record, never from template text)", bad(DOLLAR).length === 0 && bad(PERCENT).length === 0, { dollar: bad(DOLLAR), percent: bad(PERCENT) })
  check("fair housing: no string of the shared copy trips the one fair-housing gate (client-text-guard hasFairHousingViolation)", words.length > 100 && words.every((s) =>!FH.hasFairHousingViolation(s)), words.filter((s) => FH.hasFairHousingViolation(s)).slice(0, 3))
  check("[control] the reference-identity finder sees the reference subscriber in a specimen", REF_IDENTITY.test("The Kling Group | AXEN Realty | Deborah"))
  const owned = ["lib/design-studio/template-copy.ts", "lib/listing-presentation/box-kit-pieces.ts", "lib/design-studio/design-document.ts"]
  check("no reference subscriber's name, brand or slogan in the shared copy, the box composer or the gallery — read RAW, comments included", owned.every((f) => raw(f) !== "" && !REF_IDENTITY.test(raw(f))), owned.filter((f) => raw(f) === "" || REF_IDENTITY.test(raw(f))))
  check("the shared copy is pure data (no import, no I/O) and BOTH renderers read it: the box composer and the gallery import it (stripped source)",
    raw("lib/design-studio/template-copy.ts") !== "" && !/\bimport\b|\brequire\(/.test(code("lib/design-studio/template-copy.ts")) && /from "@\/lib\/design-studio\/template-copy"/.test(stripComments(raw("lib/listing-presentation/box-kit-pieces.ts"))) && /from "\.\/template-copy"/.test(stripComments(raw("lib/design-studio/design-document.ts"))))
}
/** Printed strings of the shared copy: every string value except a section's machine `key`. */
function walkNoKeys(v: unknown, key = ""): string[] {
  if (key === "key") return []
  if (typeof v === "string") return [v]
  if (Array.isArray(v)) return v.flatMap((x) => walkNoKeys(x))
  if (v && typeof v === "object") return Object.entries(v).flatMap(([k, x]) => walkNoKeys(x, k))
  return []
}

// ═══ §B THE SELLER BOX, RENDERED ══════════════════════════════════════════════════════════════════════════════════════════════
let boxPresentationText = ""
async function sectionBox() {
  section("B · the seller box: every printed piece (the owner's seven and the inserts) composed from SIMULATED facts and RENDERED by the one print renderer")
  const bkp = await load("lib/listing-presentation/box-kit-pieces.ts")
  const SU = await load("lib/cma/seller-upgrades.ts")
  const AP = await load("lib/documents/artifact-pdf.ts")
  const FH = await load("lib/compliance/client-text-guard.ts")
  const font = await AP.loadPrintFont(ROOT)
  const PRINTED: string[] = Array.isArray(bkp.SELLER_BOX_KIT_PRINTED) ? [...bkp.SELLER_BOX_KIT_PRINTED] : []
  const INSERTS: string[] = Array.isArray(bkp.SELLER_BOX_INSERTS) ? [...bkp.SELLER_BOX_INSERTS] : []
  check("the box carries the three inserts the owner asked for (welcome note, agent and team brochure, property showcase) beside the seven named pieces, and the printed set is both",
    ["welcome_note", "agent_team_brochure", "property_showcase"].every((k) => INSERTS.includes(k)) && INSERTS.every((k) => PRINTED.includes(k)) && PRINTED.length === 7 + INSERTS.length, { PRINTED })
  const slug = (k: string) => `y2${sha(new TextEncoder().encode(`box:${k}`)).slice(0, 10)}`
  const qrAll = Object.fromEntries(PRINTED.map((k) => [k, { scanUrl: `${ORIGIN}/api/qr/scan?slug=${slug(k)}`, sideInches: bkp.BOX_KIT_QR_SIDE_IN?.[k] ?? 1 }]))
  const f = await kitFacts(SU)
  const ctx = { brand: KIT_BRAND_A, qr: qrAll, pricing: "withheld", createdAt: NOW }
  // ONE composer door for the whole printed set (the seven, then the inserts).
  const compose = (fx: any, c: any): any[] => bkp.sellerBoxKitPieceInputs(fx, c)
  const insertsOf = (bs: any[]) => bs.filter((b) => INSERTS.includes(b.piece))
  const builds: any[] = compose(f, ctx)
  check(`every printed piece composes (${builds.length} of ${PRINTED.length}), in the printed order`, builds.length === PRINTED.length && builds.every((b) => b.ok) && builds.map((b) => b.piece).join(",") === PRINTED.join(","), builds.filter((b) => !b.ok).map((b) => [b.piece, b.reason]))

  // ── render every piece ─────────────────────────────────────────────────────────────────────────────────────────────────────
  const rendered: Array<{ piece: string; size: string; pages: number; pdfPages: number; dims: Array<[number, number]>; text: string[]; bytes: Uint8Array; scan: string; decoded: string[]; uris: string[]; file: string }> = []
  const renderErrors: string[] = []
  for (const b of builds.filter((x) => x.ok)) {
    try {
      const r = await AP.renderPrintPiecePdf(b.input, { font })
      const pd = await pdfLib.PDFDocument.load(r.bytes)
      const q = await pdfQrCodes(r.bytes)
      const file = save(`simulated-box-${b.piece}.pdf`, r.bytes)
      rendered.push({ piece: b.piece, size: b.input.size, pages: r.pageCount, pdfPages: pd.getPageCount(), dims: pd.getPages().map((p: any) => [Math.round(p.getWidth()), Math.round(p.getHeight())]), text: await pdfPages(r.bytes), bytes: r.bytes, scan: qrAll[b.piece].scanUrl, decoded: q.matrices.map((m) => decodeQrMatrix(m) ?? "<undecodable>"), uris: q.uris, file })
    } catch (e) { renderErrors.push(`${b.piece}: ${(e as Error)?.message ?? e}`) }
  }
  const of = (p: string) => rendered.find((r) => r.piece === p)
  const flat = (p: string) => (of(p)?.text ?? []).join(" ")
  boxPresentationText = flat("pre_listing_presentation")
  check(`every printed piece RENDERS through the one print renderer (artifact-pdf renderPrintPiecePdf): ${rendered.length} PDFs in ${OUT}`, PRINTED.length > 0 && rendered.length === PRINTED.length && renderErrors.length === 0, renderErrors)
  const sizes = AP.PRINT_PIECE_SIZES ?? {}
  check("PAGES AND SIZE: each PDF's page count is what the renderer reported, and every page is its piece's printed size (artifact-pdf PRINT_PIECE_SIZES)",
    rendered.length > 0 && rendered.every((r) => r.pages === r.pdfPages && r.pages >= 1 && r.dims.every(([w, h]) => w === sizes[r.size]?.width && h === sizes[r.size]?.height)), rendered.map((r) => [r.piece, r.size, r.pages, r.dims[0]]))
  check("the inserts are letter sheets: the welcome note and the showcase one page each, the agent and team brochure a cover and two pages",
    INSERTS.every((k) => of(k)?.size === "letter") && of("welcome_note")?.pages === 1 && of("property_showcase")?.pages === 1 && of("agent_team_brochure")?.pages === 3, INSERTS.map((k) => [k, of(k)?.size, of(k)?.pages]))
  check("the PRESENTATION INSERT: the presentation prints the same agent and team pages as the brochure (one source, agentTeamPages)",
    ["working for you", "Who does what"].every((s) => has(flat("pre_listing_presentation"), s) && has(flat("agent_team_brochure"), s)))

  // ── N01: the QR slot ───────────────────────────────────────────────────────────────────────────────────────────────────────
  {
    const ref = "https://other.test/api/qr/scan?slug=Zx81Pq0042777"
    check("[control] the PDF QR decoder decodes a reference encoding it was not told and refuses noise", decodeQrMatrix(referenceMatrix(ref)) === ref && decodeQrMatrix(Array.from({ length: 25 }, () => Array(25).fill(false))) === null)
  }
  check("N01 POSITIVE — every printed piece's QR DECODES, from the PDF's own vector modules, to the code minted for THAT piece, and its link annotation is the same address (the seven and the inserts)",
    PRINTED.length > 0 && rendered.length === PRINTED.length && rendered.every((r) => r.decoded.length >= 1 && r.decoded.every((d) => d === r.scan) && r.uris.includes(r.scan)) && new Set(rendered.map((r) => r.scan)).size === PRINTED.length, rendered.map((r) => [r.piece, r.decoded, r.scan]))
  {
    const bare = compose(f, { ...ctx, qr: {} })
    check("N01 NEGATIVE — a printed piece with NO code is refused, never printed bare: with no codes every one of the printed pieces is refused, naming the QR", bare.length === PRINTED.length && bare.every((b: any) => !b.ok && /QR|code/i.test(String(b.reason))), bare.map((b: any) => [b.piece, b.ok]))
    const noWelcome = compose(f, { ...ctx, qr: { ...qrAll, welcome_note: undefined } })
    check("N01 NEGATIVE — precision: only the piece whose code is missing is refused (the welcome note), every other piece still composes", noWelcome.filter((b: any) => !b.ok).map((b: any) => b.piece).join(",") === "welcome_note", noWelcome.map((b: any) => [b.piece, b.ok]))
  }
  {
    // assembleSellerBoxKit on a buyer consultation: refused before any code is minted or any piece rendered.
    const mintCalls: unknown[] = []
    const db = memSupabase({
      listing_presentations: [
        { id: PBUY, brokerage_id: BA, agent_user_id: UA, contact_id: CID, appointment_id: null, property_address: null, presentation_type: "buyer_consultation", state: "FL", status: "ready", built_at: "2026-12-05T15:00:00Z", created_at: "2026-12-05T15:00:00Z" },
        { id: PLIST, brokerage_id: BA, agent_user_id: UA, contact_id: CID, appointment_id: EV, property_address: "41 Heron Point Lane, Seaview FL", presentation_type: "listing", state: "FL", status: "ready", built_at: "2026-12-05T15:00:00Z", created_at: "2026-12-05T15:00:00Z" },
      ], generated_documents: [], qr_codes: [],
    }, { uuidIds: true })
    const deps = { client: db as any, now: NOW, font, host: async () => "docref://none", authorize: async () => ({ ok: false, reason: "STUB: the actor gate was reached" }), qrResolver: async (a: unknown) => { mintCalls.push(a); return { status: "refused", reason: "stub" } } }
    const buyer = await quiet(() => bkp.assembleSellerBoxKit({ brokerageId: BA, presentationId: PBUY, actorUserId: UA, actorUserType: "agent", origin: ORIGIN }, deps))
    const listing = await quiet(() => bkp.assembleSellerBoxKit({ brokerageId: BA, presentationId: PLIST, actorUserId: UA, actorUserType: "agent", origin: ORIGIN }, deps))
    check("[control] a LISTING presentation passes the buyer gate (it reaches the actor gate, which the fixture stops)", listing?.ok === false && /STUB: the actor gate was reached/.test(String(listing.error)), listing)
    check("N01 NEGATIVE — a buyer consultation gets NO seller box: assembleSellerBoxKit refuses it, mints no code and stores no piece", buyer?.ok === false && /buyer consultation/i.test(String(buyer.error)) && mintCalls.length === 0 && (db.tables.generated_documents ?? []).length === 0, { buyer, mints: mintCalls.length })
  }

  // ── what the pieces say ────────────────────────────────────────────────────────────────────────────────────────────────────
  const all = rendered.map((r) => ({ piece: r.piece, text: r.text.join(" ") }))
  const authorized = bkp.sellerBoxKitPieceInputs(f, { ...ctx, pricing: "authorized" })
  const aText = JSON.stringify(authorized.find((b: any) => b.piece === "pre_listing_presentation")?.input ?? "")
  check("[control] the seller-figure finder sees the seller's list prices in the AUTHORIZED presentation (same composer, pricing shared) and a dollar amount in a specimen", LIST_PRICES.some((n) => figRe(n).test(aText)) && DOLLAR.test("Proceeds about $493,000"))
  check("PRICE NEGATIVE — advance material states none of the seller's figures (list prices, proceeds, CMA range, comparable sale or adjusted prices) on ANY printed piece's rendered page",
    all.length > 0 && all.length === PRINTED.length && all.every((p) => SELLER_FIGURES.every((n) => !figRe(n).test(p.text))), all.map((p) => [p.piece, SELLER_FIGURES.filter((n) => figRe(n).test(p.text))]).filter(([, h]) => (h as number[]).length))
  check("PRICE NEGATIVE — the inserts print no dollar amount at all (the showcase says the price is set together at the meeting)",
    INSERTS.every((k) => !DOLLAR.test(flat(k))) && has(flat("property_showcase"), "Set together with the owners at our meeting"), INSERTS.map((k) => [k, (flat(k).match(/\$\s?[\d,]+/g) ?? []).slice(0, 3)]))
  check("[control] the household's story IS in the seller's own presentation (the finder below can see it)", has(flat("pre_listing_presentation"), "We planted the oak by the driveway"))
  check("FAIR HOUSING — the showcase quotes the HOME's strengths (attributed, owner-stated), never the household's story; neither do the welcome note or the brochure",
    has(flat("property_showcase"), STRENGTH) && /owner-stated/.test(flat("property_showcase")) && ["property_showcase", "welcome_note", "agent_team_brochure"].every((k) => !has(flat(k), "We planted the oak") && !has(flat(k), "two dogs")), flat("property_showcase").slice(0, 400))
  check("[control] the fair-housing gate flags a specimen", FH.hasFairHousingViolation("Perfect for young families, near great schools"))
  check("FAIR HOUSING — no rendered page of any printed piece trips the fair-housing gate", all.length > 0 && all.every((p) => !FH.hasFairHousingViolation(p.text)), all.filter((p) => FH.hasFairHousingViolation(p.text)).map((p) => p.piece))
  // bound data fields resolve to the record (never blank, never a placeholder token)
  const welcome = flat("welcome_note"), brochure = flat("agent_team_brochure"), showcase = flat("property_showcase")
  const ctl = await AP.renderPrintPiecePdf({ title: "control", size: "letter", layout: "pages", brand: KIT_BRAND_A, disclaimers: [], createdAt: NOW, pages: [{ eyebrow: "Control", heading: "Prepared by The Kling Group for undefined", subheading: null, blocks: [{ kind: "paragraphs", items: ["Answers at your meeting on March…"] }] }] }, { font })
  const ctlText = (await pdfPages(ctl.bytes)).join(" ")
  check("[control] read back from a rendered PDF, the finders see a reference name, a broken field and a cut in a specimen page", REF_IDENTITY.test(ctlText) && BROKEN.test(ctlText) && CUT.test(ctlText), ctlText.slice(0, 200))
  check("BOUND FIELDS — the welcome note prints the seller, the address, the meeting date, the agent, License #, phone and e-mail from the records",
    ["Jordan Ellis", "41 Heron Point Lane", "December 15", "Casey", KIT_BRAND_A.licenseLine, KIT_BRAND_A.agentPhone, KIT_BRAND_A.agentEmail].every((s) => has(welcome, s)), welcome.slice(0, 500))
  check("BOUND FIELDS — the brochure prints the agent, the brokerage and License #; the showcase prints the record's bedrooms, bathrooms, living area and year with its source",
    ["Casey Lindqvist", "Northgate Home Partners", KIT_BRAND_A.licenseLine].every((s) => has(brochure, s)) && ["3 bedrooms / 2 bathrooms", "1,920 sq ft", "1998", "County public record"].every((s) => has(showcase, s)), showcase.slice(0, 400))
  check("BOUND FIELDS — no rendered page of any printed piece carries an unresolved value (undefined, null, NaN, [object]) or a cut word", all.length > 0 && all.every((p) => !BROKEN.test(p.text) && !CUT.test(p.text)), all.filter((p) => BROKEN.test(p.text) || CUT.test(p.text)).map((p) => [p.piece, (p.text.match(BROKEN) ?? p.text.match(CUT))?.[0]]))
  check("NO REFERENCE IDENTITY — no rendered page of any printed piece names the reference subscriber", all.length > 0 && all.every((p) => !REF_IDENTITY.test(p.text)), all.filter((p) => REF_IDENTITY.test(p.text)).map((p) => p.piece))
  const seen = visibleText(builds.map((b) => b.input))
  check("[control] the snake_case finder sees an internal key in a specimen", SNAKE.test("Your next_home_secured answer"))
  check(`PLAIN ENGLISH — every string a person reads in the printed pieces (${seen.length} strings) has no snake_case key, no code path, no "licence"`, seen.length > 100 && !seen.some((s) => SNAKE.test(s) || /\blib\//.test(s) || /licence/i.test(s)), seen.filter((s) => SNAKE.test(s) || /\blib\//.test(s) || /licence/i.test(s)).slice(0, 5))
  // brand-adaptable: a second tenant's inserts carry ITS kit only
  const bIns = JSON.stringify(insertsOf(compose(f, { ...ctx, brand: KIT_BRAND_B })).map((b: any) => b.input))
  const aIns = JSON.stringify(builds.filter((b) => INSERTS.includes(b.piece)).map((b) => b.input))
  check("BRAND-ADAPTABLE — the inserts take the TENANT's brand kit: a second tenant's carry its name, colour and License #, none of the first's",
    aIns.includes("Northgate Home Partners") && bIns.includes("Ridgeview Realty Collective") && bIns.includes(KIT_BRAND_B.primaryColor) && bIns.includes("SL0077702") && !bIns.includes("Northgate") && !bIns.includes(KIT_BRAND_A.primaryColor) && !bIns.includes("Casey"))
  // a fact nobody gave us is a blank, never a guess
  const thin = await kitFacts(SU, { property: { beds: null, baths: null, sqft: null } })
  const thinShow = compose(thin, ctx).find((b: any) => b.piece === "property_showcase")
  const fullShow = builds.find((b) => b.piece === "property_showcase")
  check("a home fact nobody gave us is a BLANK to confirm together (the evidence task's one wording), never made up; [control] with the record there is no blank",
    thinShow?.ok && thinShow.blanks.length === 2 && /To confirm together/.test(JSON.stringify(thinShow.input)) && !/\d bedrooms/.test(JSON.stringify(thinShow.input)) && fullShow?.blanks.length === 0, { thin: thinShow?.blanks, full: fullShow?.blanks })
  for (const r of rendered) console.log(`    PROOF box ${r.piece} | ${r.size} | ${r.pages} page(s) | ${r.dims[0]?.join("×")} pt | QR ${r.decoded.length} decoded | sha ${sha(r.bytes).slice(0, 12)} | ${r.file}`)
}

// ═══ §G THE GALLERY, RENDERED THROUGH THE STUDIO DOORS ════════════════════════════════════════════════════════════════════════
const scene = (sky: string, ground: string, house: string, w: number, h: number) => Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 400 300"><rect width="400" height="300" fill="${sky}"/><rect y="210" width="400" height="90" fill="${ground}"/><polygon points="120,150 200,90 280,150" fill="${house}"/><rect x="135" y="150" width="130" height="80" fill="${house}" opacity="0.85"/><rect x="185" y="185" width="30" height="45" fill="#3b2a1a"/></svg>`)
const jpeg = async (svg: Buffer) => new Uint8Array(await sharp(svg).jpeg({ quality: 80 }).toBuffer())
const logoPng = async (fill: string, word: string) => new Uint8Array(await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="200"><rect width="600" height="200" fill="#ffffff"/><path d="M40 150 L100 50 L160 150 Z" fill="${fill}"/><text x="190" y="125" font-family="sans-serif" font-size="60" fill="${fill}">${word}</text></svg>`)).png().toBuffer())

async function studioWorld() {
  const files: Record<string, Uint8Array> = {
    [`${STORE}/a/photo.jpg`]: await jpeg(scene("#7fb6d6", "#5a8a4a", "#e2d8c4", 4200, 3150)),
    [`${STORE}/b/photo.jpg`]: await jpeg(scene("#a9c9a4", "#3f6b3f", "#efe6d6", 4200, 3150)),
    [`${STORE}/a/logo.png`]: await logoPng("#21445e", "Tidewater"),
    [`${STORE}/b/logo.png`]: await logoPng("#3c5a3a", "Ridgeview"),
  }
  const own = { source: "tenant_upload", attribution: "Photo taken by the agent (SIMULATED fixture)" }
  const img = (idv: string, b: string, u: string, url: string) => ({ id: idv, brokerage_id: b, agent_user_id: u, visibility_scope: "agent", asset_type: "image", asset_name: "Fixture photo", asset_url: url, thumbnail_url: null, rights: own, generation_model: null, metadata: {}, approval_status: "approved" })
  const db = memSupabase({
    marketing_assets: [img(PHOTOA, BA, UA, `${STORE}/a/photo.jpg`), img(PHOTOB, BB, UB, `${STORE}/b/photo.jpg`)],
    listings: [
      { id: LA, brokerage_id: BA, address: "18 Marsh Hollow Road", city: "Seaview", state: "FL", list_price: 468000, bedrooms: 3, bathrooms: 2, sqft: 1760, deleted_at: null },
      { id: LB, brokerage_id: BB, address: "9 Larkspur Trail", city: "Granite Falls", state: "CO", list_price: 615000, bedrooms: 4, bathrooms: 3, sqft: 2310, deleted_at: null },
    ],
    listing_media: [], qr_codes: [],
  }, { uuidIds: true })
  const mints: any[] = []
  let n = 0
  const deps = {
    client: db as any, now: NOW,
    brand: async (actor: any, owner: string) => STUDIO_BRANDS[BRAND_OF_USER[owner] ?? actor.brokerageId],
    fetchImage: async (u: string) => files[u] ?? null,
    host: async (_s: unknown, path: string) => `docref://documents/${path}`,
    mintQr: async (args: any) => {
      const s = `y2${sha(new TextEncoder().encode(`${args.sourceId}:${args.variant}`)).slice(0, 10)}`
      const qid = id("6", ++n)
      db.tables.qr_codes.push({ id: qid, slug: s, brokerage_id: args.brokerageId, is_active: true, target_url: args.destinationUrl })
      mints.push(args)
      return { status: "placed", qrCodeId: qid, slug: s, scanUrl: `${ORIGIN}/qr/${s}` }
    },
    listingScope: async (_svc: unknown, actor: any) => ({ ok: true, apply: (q: any) => q.eq("brokerage_id", actor.brokerageId) }),
    oversees: async () => ({ ok: false, error: "not an overseer" }),
  }
  return { db, deps, mints }
}
const actor = (userId: string, brokerageId: string) => ({ userId, brokerageId, userType: "agent", agentId: null })
const LISTING_FACTS: Record<string, any> = {
  [LA]: { id: LA, address: "18 Marsh Hollow Road", city: "Seaview", state: "FL", price: 468000, beds: 3, baths: 2, sqft: 1760 },
  [LB]: { id: LB, address: "9 Larkspur Trail", city: "Granite Falls", state: "CO", price: 615000, beds: 4, baths: 3, sqft: 2310 },
}
/** The digital twin of the seller's plan (presell-policy sellerDigitalPacketUrl, the address lane Y1A's link names): what a seller
 *  box piece's QR is placed to. */
let PACKET_URL = `${ORIGIN}/portal/listing-plan/${PID}?v=0123456789abcdef`

interface Rendered { id: string; type: string; size: string; print: boolean; pages: number; pdfPages: number; dims: Array<[number, number]>; trim: Array<[number, number, number, number]>; texts: string[]; fieldsExpected: Array<{ page: number; field: string; value: string }>; scans: string[]; decoded: string[]; pngW: number; pngStdev: number; files: string[]; error: string | null; refusedBeforeQr: string | null }

async function renderTemplate(S: any, D: any, w: any, templateId: string, who: { user: string; brokerage: string; listing: string; photo: string }, opts: { tryBeforeQr?: boolean; tag?: string } = {}): Promise<Rendered> {
  const A = actor(who.user, who.brokerage)
  const t = D.DESIGN_TEMPLATES.find((x: any) => x.id === templateId)
  const out: Rendered = { id: templateId, type: t?.artifactType ?? "?", size: t?.size ?? "?", print: !!D.DESIGN_SIZES?.[t?.size]?.print, pages: 0, pdfPages: 0, dims: [], trim: [], texts: [], fieldsExpected: [], scans: [], decoded: [], pngW: 0, pngStdev: 0, files: [], error: null, refusedBeforeQr: null }
  const fail = (e: string) => { out.error = e; return out }
  const c = await quiet(() => S.createDesign(A, { templateId }, w.deps))
  if (!c.ok) return fail(`create: ${c.error}`)
  const r = await quiet(() => S.readDesign(A, c.id, w.deps))
  if (!r.ok) return fail(`read: ${r.error}`)
  const doc = JSON.parse(JSON.stringify(r.doc))
  doc.bindings = { ...(doc.bindings ?? {}), listingId: who.listing }
  for (const p of doc.pages) for (const l of p.layers) if (l.kind === "image" && l.role === "photo") l.assetRef = { table: "marketing_assets", id: who.photo }
  const s = await quiet(() => S.saveDesign(A, { id: c.id, doc, baseRevision: r.revision }, w.deps))
  if (!s.ok) return fail(`save: ${s.error}`)
  let rev = s.revision
  const qrLayers: Array<{ pi: number; id: string }> = []
  s.doc.pages.forEach((p: any, pi: number) => p.layers.forEach((l: any) => { if (l.kind === "qr" && !l.hidden) qrLayers.push({ pi, id: l.id }) }))
  if (opts.tryBeforeQr) {
    const early = await quiet(() => S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: rev }, w.deps))
    out.refusedBeforeQr = early.ok ? "EXPORTED WITHOUT ITS QR" : String(early.error)
  }
  const seller = D.DESIGN_ARTIFACT_TYPES[t.artifactType]?.audience === "seller" || ["welcome_note", "agent_team_brochure", "property_showcase"].includes(t.artifactType)
  for (const q of qrLayers) {
    const placed = await quiet(() => S.placeDesignQr(A, { id: c.id, pageIndex: q.pi, layerId: q.id, destinationUrl: seller ? PACKET_URL : `https://${STUDIO_BRANDS[who.brokerage].website}/` }, w.deps))
    if (!placed.ok) return fail(`qr: ${placed.error}`)
    rev = placed.revision; out.scans.push(placed.scanUrl)
  }
  const pdf = await quiet(() => S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: rev }, w.deps))
  if (!pdf.ok) return fail(`pdf: ${pdf.error}`)
  const png = await quiet(() => S.exportDesign(A, { id: c.id, format: "png", pageIndex: 0, expectRevision: rev }, w.deps))
  if (!png.ok) return fail(`png: ${png.error}`)
  const final = await quiet(() => S.readDesign(A, c.id, w.deps))
  const brand = STUDIO_BRANDS[who.brokerage], listing = LISTING_FACTS[who.listing]
  if (final.ok) final.doc.pages.forEach((p: any, pi: number) => p.layers.forEach((l: any) => {
    if (l.kind === "field" && !l.hidden) out.fieldsExpected.push({ page: pi, field: l.field, value: `${l.prefix ?? ""}${D.resolveField(l.field, brand, listing) ?? "<UNRESOLVED>"}` })
  }))
  const pd = await pdfLib.PDFDocument.load(pdf.bytes)
  out.pages = pdf.pageCount; out.pdfPages = pd.getPageCount()
  out.dims = pd.getPages().map((p: any) => [Math.round(p.getWidth()), Math.round(p.getHeight())])
  out.trim = pd.getPages().map((p: any) => { const b = p.getTrimBox(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)] })
  out.texts = await pdfPages(pdf.bytes)
  const q = await pdfQrCodes(pdf.bytes)
  out.decoded = q.matrices.map((m) => decodeQrMatrix(m) ?? "<undecodable>")
  const meta = await sharp(Buffer.from(png.bytes)).stats()
  out.pngW = (await sharp(Buffer.from(png.bytes)).metadata()).width ?? 0
  out.pngStdev = Math.max(...meta.channels.slice(0, 3).map((ch: any) => ch.stdev))
  const tag = opts.tag ?? ""
  out.files.push(save(`simulated-gallery-${templateId}${tag}.pdf`, pdf.bytes), save(`simulated-gallery-${templateId}${tag}-page1.png`, png.bytes))
  return out
}

async function sectionGallery() {
  section("G · the gallery: every template lane Y2 wrote and every seller box template, rendered through the Design Studio doors to PDF and PNG")
  const S = await load("lib/design-studio/design-store.ts")
  const D = await load("lib/design-studio/design-document.ts")
  const C = await load("lib/design-studio/template-copy.ts")
  const FH = await load("lib/compliance/client-text-guard.ts")
  const pp = await load("lib/listing-presentation/presell-policy.ts")
  const bkp = await load("lib/listing-presentation/box-kit-pieces.ts")
  const pk = typeof pp.sellerDigitalPacketUrl === "function" ? pp.sellerDigitalPacketUrl(ORIGIN, PID, "0123456789abcdef") : null
  if (typeof pk === "string" && /^https:\/\//.test(pk)) PACKET_URL = pk
  // The owner's list (2026-12-09 point 3) as artifact types: what the gallery must offer. A requirement, not a count.
  const REQUIRED = ["welcome_note", "agent_team_brochure", "property_showcase", "seller_guide", "buyer_guide", "buyer_consultation_worksheet", "market_newsletter"]
  const types = D.DESIGN_ARTIFACT_TYPES ?? {}
  const byType = (t: string) => (D.DESIGN_TEMPLATES ?? []).filter((x: any) => x.artifactType === t)
  check("the gallery offers every template the owner asked for (welcome note, agent and team brochure, property showcase, seller guide, buyer guide, buyer consultation planning worksheet, newsletter), one template per type",
    REQUIRED.every((t) => !!types[t] && byType(t).length === 1), REQUIRED.filter((t) => !types[t] || byType(t).length !== 1))
  const SELLER_BOX_TYPES = [...(D.BOX_KIT_DESIGN_TYPES ?? []), "welcome_note", "agent_team_brochure", "property_showcase"]
  const targets: string[] = (D.DESIGN_TEMPLATES ?? []).filter((t: any) => t.author === "lane 159Y2" || SELLER_BOX_TYPES.includes(t.artifactType)).map((t: any) => t.id)
  check(`every seller box template carries a QR slot (a QR layer) to take the digital plan's code (${SELLER_BOX_TYPES.length} types)`,
    SELLER_BOX_TYPES.every((t) => byType(t).length === 1 && byType(t)[0].build().pages.some((p: any) => p.layers.some((l: any) => l.kind === "qr" && !l.hidden))), SELLER_BOX_TYPES.filter((t) => !(byType(t)[0]?.build().pages.some((p: any) => p.layers.some((l: any) => l.kind === "qr")))))
  // template text, before any binding
  const words = targets.map((tid) => ({ tid, w: D.designWords(D.DESIGN_TEMPLATES.find((x: any) => x.id === tid).build()) as string }))
  check(`the templates' own words (${targets.length} templates) state no invented figure, are whole, US-spelled and plain English: no $ or %, no cut, no "licence", no snake_case, no exclamation mark, no cliché`,
    words.length > 0 && words.every(({ w }) => !DOLLAR.test(w) && !PERCENT.test(w) && !CUT.test(w) && !/licence/i.test(w) && !SNAKE.test(w) && !/!/.test(w) && !CLICHE.test(w)), words.filter(({ w }) => DOLLAR.test(w) || PERCENT.test(w) || CUT.test(w) || /licence/i.test(w) || SNAKE.test(w) || /!/.test(w) || CLICHE.test(w)).map(({ tid, w }) => [tid, (w.match(DOLLAR) ?? w.match(PERCENT) ?? w.match(CUT) ?? w.match(/licence/i) ?? w.match(SNAKE) ?? w.match(/!/) ?? w.match(CLICHE))?.[0]]))
  check("fair housing: no template's own words trip the fair-housing gate", words.length > 0 && words.every(({ w }) => !FH.hasFairHousingViolation(w)), words.filter(({ w }) => FH.hasFairHousingViolation(w)).map(({ tid }) => tid))
  check("NO TENANT IDENTITY — every template is built without a brand: no name, logo file, photo or URL is baked in (the brand kit fills them at render time)",
    targets.length > 0 && targets.every((tid) => { const d = D.DESIGN_TEMPLATES.find((x: any) => x.id === tid).build(); return !REF_IDENTITY.test(JSON.stringify(d)) && d.pages.every((p: any) => p.layers.every((l: any) => l.kind !== "image" || (l.role === "photo" ? l.src === null : l.src === "brand:logo"))) }))

  const w = await studioWorld()
  const results: Rendered[] = []
  for (const tid of targets) results.push(await renderTemplate(S, D, w, tid, { user: UA, brokerage: BA, listing: LA, photo: PHOTOA }, { tryBeforeQr: true }))
  const ok = results.filter((r) => !r.error)
  check(`every target template renders through the studio doors (create → read → bind → save → place QR → export PDF and PNG): ${ok.length} of ${results.length}`, results.length > 0 && ok.length === results.length, results.filter((r) => r.error).map((r) => [r.id, r.error]))
  check("PAGES — each exported PDF has exactly the design's pages, and the export door reported the same count", ok.length > 0 && ok.every((r) => r.pdfPages === r.pages && r.pages >= 1 && r.pages <= D.DESIGN_LIMITS.pages), ok.map((r) => [r.id, r.pages, r.pdfPages]))
  check("SIZE AND BLEED — a print template's every page is its trim plus the 0.125 in bleed on each side (media = trim + 18 pt; TrimBox at 9 pt); a screen template's page is its pixel size with no bleed",
    ok.length > 0 && ok.every((r) => { const s = D.DESIGN_SIZES[r.size]; return r.dims.every(([wd, ht], i) => (r.print ? wd === s.width + 18 && ht === s.height + 18 && r.trim[i][0] === 9 && r.trim[i][1] === 9 && r.trim[i][2] === s.width && r.trim[i][3] === s.height : wd === s.width && ht === s.height)) }),
    ok.map((r) => [r.id, r.size, r.dims[0], r.trim[0]]))
  const unresolved = ok.flatMap((r) => r.fieldsExpected.filter((fe) => fe.value.includes("<UNRESOLVED>") || !has(r.texts[fe.page] ?? "", fe.value)).map((fe) => [r.id, fe.page + 1, fe.field, fe.value]))
  check(`EVERY BOUND FIELD RESOLVED — each of the ${ok.reduce((a, r) => a + r.fieldsExpected.length, 0)} field layers prints the record's value on its own page (read back from the PDF)`, ok.reduce((a, r) => a + r.fieldsExpected.length, 0) > 0 && unresolved.length === 0, unresolved.slice(0, 8))
  check("BOUND TO REAL DATA — the property showcase and the newsletter's featured listing print the listing record's address and price; the agent block prints the brand kit's agent",
    ["fp-property-showcase", "fp-newsletter-market-letter"].every((tid) => { const r = ok.find((x) => x.id === tid); const t = r?.texts.join(" ") ?? ""; return has(t, "18 Marsh Hollow Road") && has(t, "$468,000") && has(t, "Casey Lindqvist") }))
  check("N01 POSITIVE — every QR printed on every rendered template DECODES (from the PDF's vector modules) to a code the one minter placed on that design, one per QR slot",
    ok.length > 0 && ok.every((r) => r.scans.length >= 1 && r.decoded.length === r.scans.length && r.decoded.every((d) => r.scans.includes(d))), ok.map((r) => [r.id, r.scans.length, r.decoded]))
  const sellerOk = ok.filter((r) => SELLER_BOX_TYPES.includes(r.type))
  check("N01 POSITIVE — every seller box template's code was minted (through the studio's one minter door) to the seller's digital plan, the same address the box's own codes open",
    sellerOk.length === SELLER_BOX_TYPES.length && w.mints.filter((m: any) => sellerOk.some((r) => r.scans.some((s) => s.endsWith(`/${`y2${sha(new TextEncoder().encode(`${m.sourceId}:${m.variant}`)).slice(0, 10)}`}`)))).every((m: any) => m.destinationUrl === PACKET_URL), { packet: PACKET_URL, seller: sellerOk.map((r) => r.id) })
  check("N01 NEGATIVE — a seller box template is NEVER exported before its QR is placed: the export door refuses and says to place the code; [control] the same design exports once it is placed (above)",
    sellerOk.length > 0 && sellerOk.every((r) => r.refusedBeforeQr !== null && /place the QR code/i.test(r.refusedBeforeQr)), sellerOk.map((r) => [r.id, r.refusedBeforeQr?.slice(0, 80)]))
  check("PNG — page 1 of every template rasterises (print at 150 dpi of the trim, screen at native pixels) and is not blank", ok.length > 0 && ok.every((r) => r.pngW === (r.print ? Math.round((D.DESIGN_SIZES[r.size].width / 72) * 150) : D.DESIGN_SIZES[r.size].width) && r.pngStdev > 5), ok.map((r) => [r.id, r.pngW, Math.round(r.pngStdev)]))
  check("NO REFERENCE IDENTITY — no rendered page of any template names the reference subscriber", ok.length > 0 && ok.every((r) => !REF_IDENTITY.test(r.texts.join(" "))), ok.filter((r) => REF_IDENTITY.test(r.texts.join(" "))).map((r) => r.id))
  check("FAIR HOUSING — no rendered page of any template trips the fair-housing gate", ok.length > 0 && ok.every((r) => !FH.hasFairHousingViolation(r.texts.join(" "))))

  // content structure, read back from the PDFs
  const textOf = (tid: string) => ok.find((r) => r.id === tid)?.texts.join(" ") ?? ""
  const missingHeads = (tid: string, ss: any[]) => ss.filter((s) => !has(textOf(tid), s.heading)).map((s) => s.heading)
  check(`SELLER GUIDE — every seller chapter heading prints (${C.SELLER_SECTIONS.length}), within the studio's page limit`, textOf("fp-seller-guide") !== "" && missingHeads("fp-seller-guide", C.SELLER_SECTIONS).length === 0, missingHeads("fp-seller-guide", C.SELLER_SECTIONS))
  check(`BUYER GUIDE — every buyer chapter heading prints (${C.BUYER_SECTIONS.length})`, textOf("fp-buyer-guide") !== "" && missingHeads("fp-buyer-guide", C.BUYER_SECTIONS).length === 0, missingHeads("fp-buyer-guide", C.BUYER_SECTIONS))
  const presSecs = C.SELLER_SECTIONS.filter((s: any) => C.PRESENTATION_SECTION_KEYS.includes(s.key))
  check("ONE VOCABULARY — every explanatory chapter of the presentation prints the SAME heading in the gallery template AND in the box's rendered presentation (two renderers, one copy)",
    presSecs.length > 0 && missingHeads("fp-box-pre-listing-presentation", presSecs).length === 0 && boxPresentationText !== "" && presSecs.every((s: any) => has(boxPresentationText, s.heading)), { gallery: missingHeads("fp-box-pre-listing-presentation", presSecs), box: presSecs.filter((s: any) => !has(boxPresentationText, s.heading)).map((s: any) => s.heading) })
  const ws = ok.find((r) => r.id === "fp-buyer-consultation-worksheet")
  check("BUYER WORKSHEET — a 16:9 DIGITAL buyer material (no bleed, not a print size), every buyer chapter on its slides, and never a seller box piece (not a box design type, not in the printed box set)",
    !!ws && ws.size === "slide_16x9" && !ws.print && types.buyer_consultation_worksheet?.audience === "buyer" && missingHeads("fp-buyer-consultation-worksheet", C.BUYER_SECTIONS).length === 0 && !(D.BOX_KIT_DESIGN_TYPES as string[]).includes("buyer_consultation_worksheet") && !([...(bkp.SELLER_BOX_KIT_PRINTED ?? [])] as string[]).some((k) => /buyer/.test(k)), { ws: ws ? [ws.size, ws.print, ws.dims[0]] : null })
  const nl = textOf("fp-newsletter-market-letter")
  check("NEWSLETTER — the market snapshot names a source and as-of date under every figure slot, then featured listings, home tips, local events, the agent block, a call to action, and a compliance footer with the unsubscribe line and the mailing-address line",
    nl !== "" && C.NEWSLETTER_COPY.snapshotTiles.every((tile: any) => has(nl, tile.label ?? tile.title ?? String(tile))) && (nl.match(/Source and as-of date/g) ?? []).length >= C.NEWSLETTER_COPY.snapshotTiles.length && C.NEWSLETTER_COPY.tips.every((tip: any) => has(nl, tip.title)) && has(nl, C.NEWSLETTER_COPY.unsubscribe) && has(nl, C.NEWSLETTER_COPY.postalAddress) && /Local events/i.test(nl) && has(nl, "Tidewater Lane Realty LLC"),
    nl.slice(0, 600))
  check("NEWSLETTER — an original design: no claim to mirror a marketplace listing, and its market figures are slots awaiting a sourced value (no invented number)", !/etsy|mirror/i.test(nl) && !/etsy/i.test(stripComments(raw("lib/design-studio/template-copy.ts"))) && !/etsy/i.test(stripComments(raw("lib/design-studio/design-document.ts"))) && raw("lib/design-studio/template-copy.ts") !== "")

  // brand-adaptable: the same templates under an unrelated tenant
  const bw = await studioWorld()
  const bres: Rendered[] = []
  for (const tid of ["fp-newsletter-market-letter", "fp-box-welcome-note", "fp-agent-team-brochure"]) bres.push(await renderTemplate(S, D, bw, tid, { user: UB, brokerage: BB, listing: LB, photo: PHOTOB }, { tag: "-tenant-b" }))
  check("BRAND-ADAPTABLE — a second, unrelated tenant renders the same templates under ITS kit: its brokerage, agent and License # print, none of the first tenant's",
    bres.every((r) => !r.error && has(r.texts.join(" "), "Avery Moss") && has(r.texts.join(" "), "Ridgeview") && has(r.texts.join(" "), "ER-200871") && !/Tidewater|Casey/.test(r.texts.join(" "))), bres.map((r) => [r.id, r.error, r.texts.join(" ").slice(0, 120)]))

  // positive control on the studio's own door: a typed reference name IS seen in the rendered text
  {
    const A = actor(UA, BA)
    const cw = await studioWorld()
    const c = await quiet(() => S.createDesign(A, { templateId: "fp-box-welcome-note" }, cw.deps))
    const r = c.ok ? await quiet(() => S.readDesign(A, c.id, cw.deps)) : c
    let seen = false
    if (r.ok) {
      const doc = JSON.parse(JSON.stringify(r.doc))
      const tl = doc.pages[0].layers.find((l: any) => l.kind === "text")
      if (tl) tl.text = "Specimen: AXEN Realty"
      const s = await quiet(() => S.saveDesign(A, { id: c.id, doc, baseRevision: r.revision }, cw.deps))
      let rev = s.ok ? s.revision : 0
      if (s.ok) for (const [pi, p] of s.doc.pages.entries()) for (const l of p.layers) if (l.kind === "qr") { const q = await quiet(() => S.placeDesignQr(A, { id: c.id, pageIndex: pi, layerId: l.id, destinationUrl: PACKET_URL }, cw.deps)); if (q.ok) rev = q.revision }
      const pdf = s.ok ? await quiet(() => S.exportDesign(A, { id: c.id, format: "pdf", expectRevision: rev }, cw.deps)) : s
      seen = pdf.ok && REF_IDENTITY.test((await pdfPages(pdf.bytes)).join(" "))
    }
    check("[control] the reference-identity finder sees a name typed into a design, read back from the studio's exported PDF", seen)
  }
  for (const r of [...results, ...bres]) console.log(`    PROOF gallery ${r.id} | ${r.size}${r.print ? " + 0.125 in bleed" : ""} | ${r.pages} page(s) | ${r.dims[0]?.join("×") ?? "-"} | fields ${[...new Set(r.fieldsExpected.map((x) => x.field))].join(",") || "none"} | QR ${r.decoded.length} | ${r.error ?? r.files.join(" ")}`)
}

// ═══ §S SOURCE (stripped) ═══════════════════════════════════════════════════════════════════════════════════════════════════════
async function sectionSource() {
  section("S · one renderer, one minter (stripped source)")
  const bk = code("lib/listing-presentation/box-kit-pieces.ts")
  check("[control] the second-renderer finder sees pdf-lib in the print renderer", /PDFDocument|from "pdf-lib"|import\("pdf-lib"\)/.test(stripComments(raw("lib/documents/artifact-pdf.ts"))))
  check("the box composer draws nothing itself: no pdf-lib, no QR library — every piece goes to artifact-pdf renderPrintPiecePdf and every code to resolveArtifactQrSlot",
    bk !== "" && !/PDFDocument|QRCode\.|toDataURL\(/.test(bk) && !/from "pdf-lib"|from "qrcode"/.test(stripComments(raw("lib/listing-presentation/box-kit-pieces.ts"))) && /renderPrintPiecePdf\(/.test(bk) && /resolveArtifactQrSlot\(/.test(bk))
  check("ONE composer door: the assembler renders exactly what sellerBoxKitPieceInputs returns (the seven and the inserts) — no second exported composer",
    /const builds = sellerBoxKitPieceInputs\(f, pieceCtx\)/.test(bk) && (bk.match(/export function \w*Inputs\(/g) ?? []).length === 1)
  check("the inserts mint through the same loop as the seven (one SELLER_BOX_KIT_PRINTED walk over the one minter) and the print grant waits on the same set",
    /for \(const piece of SELLER_BOX_KIT_PRINTED\)[\s\S]{0,400}resolveQr\(/.test(bk) && /export async function sellerBoxKitPrintGrant[\s\S]{0,700}for \(const piece of SELLER_BOX_KIT_PRINTED\)/.test(bk))
}

async function main() {
  console.log(`WAVE 159 Y2 — templates from the owner's references, rendered (root: ${ROOT === process.cwd() ? "worktree" : ROOT})`)
  console.log(`  proofs: ${OUT} (SIMULATED fixtures)`)
  for (const [name, fn] of [["C", sectionCopy], ["B", sectionBox], ["G", sectionGallery], ["S", sectionSource]] as const) {
    try { await fn() } catch (e) { check(`§${name} could not run: ${(e as Error)?.message ?? e}`, false) }
  }
  check("the proof made no network request", G.__Y2.net.length === 0, G.__Y2.net)
  console.log(`\n${passed} passed, ${failed} failed`)
  console.log(failed === 0 ? "WAVE159_Y2_PASS" : "WAVE159_Y2_FAIL")
  console.log("BLIND SPOTS:")
  console.log("  - SIMULATED: in-memory database and storage, invented brands, sellers, homes, photos and codes. No live RLS, bucket, session or provider.")
  console.log("  - The box pieces print through artifact-pdf, whose PRINT_PIECE_SIZES carry NO bleed (the page is the trim). The gallery's print exports carry the 0.125 in bleed. A press that needs bleed on the box pieces needs it added to artifact-pdf (cross-lane, not changed here).")
  console.log("  - The box's codes are fixture scan addresses here; the assembler's real mint (resolveArtifactQrSlot to the versioned packet) is proved by scripts/wave159-d-guard.ts over the same printed set.")
  console.log("  - The newsletter's market figures are labelled slots (a source and as-of date under each); no market-data feed is wired into the studio's render context, so a figure is typed by the agent. The mailing address is a labelled slot too: the brand kit has no postal address field (cross-lane).")
  console.log("  - A gallery seller-box design whose QR layer is HIDDEN or deleted is not refused by the studio's structure rules; the export door only refuses a visible QR that has no code. The box's own assembler refuses a piece without its code.")
  console.log("  - PDF text is decoded with pdf.js (pdf-parse); layout and visual quality are judged by eye on the rendered proofs, not by this guard. Originality against the references is a rewrite judged by reading, not by code.")
  process.exit(failed === 0 ? 0 : 1)
}
main()
