/**
 * lib/documents/artifact-pdf.ts — THE BOOK AND PRESENTATION PDF LAYOUTS (wave 157, lane 157D; owner: "there needs to be a book
 * or presentation PDF producer").
 *
 * WHY A LAYOUT ADAPTER BESIDE lib/documents/client-pdf.ts AND NOT A SECOND ENGINE. client-pdf is the client-document engine and
 * stays it: brand block, wrap, the CMA / net-sheet / guide disclaimers and `hexToRgb` / `wrapText` are imported from it, never
 * restated. What it cannot do — and what the owner's book and deck need — is three things its single-pass, US-Letter-only
 * cursor was not built for:
 *   1. a TABLE OF CONTENTS WHOSE PAGE NUMBERS ARE TRUE. client-pdf lists headings with no numbers (it cannot know them in one
 *      pass). Here the contents pages are RESERVED first (their count is measured), every section is laid out and its start
 *      page recorded, and only then are the contents drawn onto the reserved pages — so the number printed is the page the
 *      section really starts on, and `toc` in the result is that same list.
 *   2. PRINT TRIMS AND SLIDES: US Letter, A4, 6×9 trade and half-letter booklets for the book; 16:9 and landscape Letter / A4
 *      slides for the deck — one slide per page, never a brochure renamed "presentation".
 *   3. EMBEDDED TYPE. pdf-lib's standard fonts are not embedded (a print shop / KDP refuses that), and @pdf-lib/fontkit is not a
 *      dependency. The text is ENCODED by pdf-lib's WinAnsi encoder but MEASURED on the TrueType face's own advance widths (its
 *      hmtx through its Unicode cmap), and the encoder's font dictionary is then REPLACED by that face carried in the file
 *      (FontFile2) with /Widths equal to those same advances — so what was measured is what prints, the text stays searchable
 *      (WinAnsi → Unicode), and the file carries its own type. Bold is the same face drawn fill+outline. The
 *      font bytes are a seam (`opts.font`); `loadPrintFont` reads the repository's own Inter (OFL, public/fonts/inter), decoded from WOFF2 —
 *      dependency. No font → the PDF still renders and says `fontsEmbedded: false` (the producer then refuses to call it print
 *      ready) — never a silent claim.
 *
 * PURE: no database, no network, no clock (every date printed is an input). The QR is drawn as VECTOR modules from the payload
 * it encodes (the qrcode library's own matrix, error correction M, the contract's 4-module quiet zone — lib/marketing/qr-contract.ts),
 * wrapped in a `/VipQr` marked-content block and covered by a URI link annotation, so a reader can tap it and a proof can read the
 * matrix back out of the content stream and compare it with the scan URL the tracked code resolves.
 *
 * NOTHING IS INVENTED HERE: every figure, date and name drawn is a field of the input. An image without a recorded right to use
 * it is REFUSED (the whole render fails with the reason) — never drawn, never silently dropped.
 *
 * CROSS-LANE (157M pre-listing kit): `renderBookPdf` and `renderPresentationPdf` are the two entry points — structured content +
 * brand + page size in; bytes + page count + sha256 (+ toc) out. Documented at their signatures.
 */
import {
  PDFDocument, PDFFont, PDFPage, PDFName, PDFString, PDFArray, PDFDict, StandardFonts, rgb, type RGB,
  pushGraphicsState, popGraphicsState, setTextRenderingMode, TextRenderingMode, setLineWidth, setStrokingColor, setFillingColor,
  rectangle, fill, beginMarkedContent, endMarkedContent, cmyk,
} from "pdf-lib"
import QRCode from "qrcode"
import { createHash } from "node:crypto"
import { hexToRgb, wrapText, CMA_DISCLAIMER, NET_SHEET_DISCLAIMER, type ClientPdfBrand } from "./client-pdf"
import { TRIFOLD_LETTER_SHEET, trifoldFoldsPt, trifoldPanelWidthsPt } from "@/lib/design-studio/template-copy"

export const ARTIFACT_PDF_PRODUCER = "vipagents-artifact-pdf"
/** Bumped whenever the layout changes what a page shows — it is recorded on every artifact (producer/version). */
export const ARTIFACT_PDF_PRODUCER_VERSION = "157.1"

// ─── Page sizes (PDF points, 72/in) ─────────────────────────────────────────────────────────────────────────────────────────

export const BOOK_PAGE_SIZES = {
  letter: { width: 612, height: 792, label: "US Letter 8.5×11 in" },
  a4: { width: 595.28, height: 841.89, label: "A4" },
  trade_6x9: { width: 432, height: 648, label: "Trade paperback 6×9 in" },
  half_letter: { width: 396, height: 612, label: "Half-letter booklet 5.5×8.5 in" },
} as const
export type BookPageSize = keyof typeof BOOK_PAGE_SIZES

export const DECK_PAGE_SIZES = {
  slide_16x9: { width: 960, height: 540, label: "Widescreen slide 16:9" },
  letter_landscape: { width: 792, height: 612, label: "US Letter landscape" },
  a4_landscape: { width: 841.89, height: 595.28, label: "A4 landscape" },
} as const
export type DeckPageSize = keyof typeof DECK_PAGE_SIZES

export function isBookPageSize(v: unknown): v is BookPageSize { return typeof v === "string" && Object.prototype.hasOwnProperty.call(BOOK_PAGE_SIZES, v) }
export function isDeckPageSize(v: unknown): v is DeckPageSize { return typeof v === "string" && Object.prototype.hasOwnProperty.call(DECK_PAGE_SIZES, v) }

// ─── Rights on images ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The bases on which a tenant may print an image. Anything else — or nothing recorded — is refused. */
export const IMAGE_RIGHTS_BASES = ["owned", "brokerage_owned", "licensed", "permission_granted", "public_domain"] as const
export type ImageRightsBasis = (typeof IMAGE_RIGHTS_BASES)[number]

export interface ArtifactImage {
  /** Raw bytes — the caller fetches; this module stays network-free. */
  bytes: Uint8Array
  kind: "jpg" | "png"
  caption?: string | null
  /** The recorded right to print it. Absent / unknown basis / no holder → the render is refused. */
  rights: { basis: ImageRightsBasis | string; holder: string; credit?: string | null; licenseRef?: string | null } | null
}

/** PURE: why this image may NOT be printed, or null when its right is recorded. @proofSeam */
export function imageRightsProblem(img: Pick<ArtifactImage, "rights" | "caption">): string | null {
  const name = img.caption ? `"${img.caption.slice(0, 60)}"` : "an image"
  const r = img.rights
  if (!r) return `${name} has no recorded right to use it — upload it with its license, or leave it out`
  if (!(IMAGE_RIGHTS_BASES as readonly string[]).includes(String(r.basis))) return `${name} has an unrecognized rights basis '${String(r.basis)}' — only ${IMAGE_RIGHTS_BASES.join(", ")} may be printed`
  if (!String(r.holder ?? "").trim()) return `${name} names no rights holder`
  if (r.basis === "licensed" && !String(r.licenseRef ?? "").trim()) return `${name} is marked licensed but carries no license reference`
  return null
}

// ─── Results ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface RenderedArtifactPdf {
  bytes: Uint8Array
  pageCount: number
  /** hex sha256 of `bytes` — what an approval binds to. */
  sha256: string
  byteSize: number
  pageSize: { name: string; width: number; height: number }
  /** true only when every font dictionary in the file carries its own font program. */
  fontsEmbedded: boolean
  /** Book: each contents entry and the page it truly starts on (1-based physical page). Deck: each slide's page. */
  toc: Array<{ title: string; page: number }>
  producer: string
  producerVersion: string
  /** Image credits drawn (for the registry's rights record). */
  imageCredits: string[]
  /** What the layout placed where (PDF points, origin bottom-left) for the boxes a reader could see collide — the chart value
   *  labels and target marker segments, the chapter opener's label / rule / heading. A proof holds them apart without pixels. */
  geometry?: ArtifactGeometry[]
}

export interface ArtifactGeometry { page: number; role: "bar_value_label" | "target_marker" | "opener_label" | "opener_rule" | "opener_heading"; x: number; y: number; w: number; h: number; text?: string }

export class ArtifactRenderRefused extends Error {
  constructor(message: string) { super(message); this.name = "ArtifactRenderRefused" }
}

// ─── Shared drawing kit ──────────────────────────────────────────────────────────────────────────────────────────────────────

const INK = rgb(0.07, 0.09, 0.15)
const MUTE = rgb(0.4, 0.43, 0.49)
const FAINT = rgb(0.87, 0.89, 0.92)
const WHITE = rgb(1, 1, 1)

/** cp1252 bytes 128–159 → Unicode (the WinAnsi block pdf-lib's standard-font encoder speaks). 129/141/143/144/157 are unassigned. */
const CP1252_HIGH: Record<number, number> = {
  128: 0x20ac, 130: 0x201a, 131: 0x0192, 132: 0x201e, 133: 0x2026, 134: 0x2020, 135: 0x2021, 136: 0x02c6, 137: 0x2030, 138: 0x0160,
  139: 0x2039, 140: 0x0152, 142: 0x017d, 145: 0x2018, 146: 0x2019, 147: 0x201c, 148: 0x201d, 149: 0x2022, 150: 0x2013, 151: 0x2014,
  152: 0x02dc, 153: 0x2122, 154: 0x0161, 155: 0x203a, 156: 0x0153, 158: 0x017e, 159: 0x0178,
}
/** WinAnsi code → Unicode code point (null = unassigned). */
function winAnsiUnicode(code: number): number | null {
  if (code >= 32 && code <= 126) return code
  if (code >= 160 && code <= 255) return code
  return CP1252_HIGH[code] ?? null
}
const WINANSI_SET: ReadonlySet<number> = new Set(Array.from({ length: 224 }, (_, i) => winAnsiUnicode(i + 32)).filter((c): c is number => c != null))
const SUBSTITUTES: Record<string, string> = { "≤": "<=", "≥": ">=", "→": "->", "←": "<-", "−": "-", "‑": "-", " ": " ", " ": " ", "​": "", "\t": " ", "✓": "", "✔": "" }

/** PURE: text the embedded WinAnsi font can encode — known substitutes swapped, anything else dropped (never a throw). */
export function printableText(s: string | null | undefined): string {
  let out = ""
  for (const ch of String(s ?? "").replace(/\r?\n/g, " ")) {
    const cp = ch.codePointAt(0) ?? 0
    if (WINANSI_SET.has(cp)) out += ch
    else if (SUBSTITUTES[ch] !== undefined) out += SUBSTITUTES[ch]
  }
  return out
}

/** Whole dollars; a zero is "$0" — never a negative zero ("-$0" / "$-0"). */
const money = (n: number | null | undefined): string => (n == null || !Number.isFinite(Number(n)) ? "—" : `$${(Math.round(Number(n)) || 0).toLocaleString("en-US")}`)
/** The commission line's basis when a stored row carries NO basis — the ONE wording the deck and the meeting kit share
 *  (re-exported by lib/documents/presentation-deck.ts and lib/listing-presentation/meeting-kit.ts). */
export const COMMISSION_NOT_ON_FILE = "not on file — scenario"
/** A deduction: "-$8,240"; a zero deduction is "$0" (never "-$0"); an amount NOT ON FILE says so (never a zero). */
const deduction = (n: number | null | undefined): string => (n == null || !Number.isFinite(Number(n)) ? "not on file" : (Math.round(Number(n)) || 0) === 0 ? "$0" : `-${money(Math.abs(Number(n)))}`)
/** PURE: the one money spelling the deck prints (so a proof can hold every printed figure to its source). @proofSeam */
export const formatArtifactMoney = money

/** Exported for the Design Studio's layer renderer (lib/design-studio/design-store.ts — wave 159, lane 159S): the SAME kit, never a second engine. */
export interface Kit {
  /** Placed boxes the proof checks (see ArtifactGeometry). */
  geometry: ArtifactGeometry[]
  doc: PDFDocument
  /** The ENCODER (pdf-lib's WinAnsi standard font) — its dictionary is replaced by the embedded face at the end. */
  font: PDFFont
  accent: RGB
  /** The embedded face (null = none — layout then measures on Helvetica and the file says fontsEmbedded:false). */
  face: TtfFace | null
  /** THE DISPLAY FACE (round Z, lane ZT2 — the Design Studio's editorial serif): a second encoder whose dictionary is replaced by
   *  the display font's TrueType program at the end, exactly as the print face's is. Absent = the document sets no display line. */
  display?: { font: PDFFont; face: TtfFace } | null
}

export async function makeKit(doc: PDFDocument, primaryColor: string | null | undefined, fontBytes: Uint8Array | null | undefined): Promise<Kit> {
  return { geometry: [], doc, font: await doc.embedFont(StandardFonts.Helvetica), accent: hexToRgb(primaryColor), face: fontBytes ? readTrueTypeFace(fontBytes) : null }
}
/** Give the kit the DISPLAY face (ZT2): a second WinAnsi encoder (a different standard font, so pdf-lib keeps it a separate
 *  dictionary) that finish() replaces with the display font's own program. false (and no change) when the bytes are not a usable
 *  TrueType face — the caller then refuses rather than print a headline in a face nobody measured. */
export async function addDisplayFace(k: Kit, bytes: Uint8Array | null | undefined): Promise<boolean> {
  const face = bytes ? readTrueTypeFace(bytes) : null
  if (!face) return false
  k.display = { font: await k.doc.embedFont(StandardFonts.TimesRoman), face }
  return true
}

/** Draw one line of text; `bold` = the same face filled AND outlined (the embedded face has one weight); `face: "display"` sets it
 *  in the kit's display face (addDisplayFace) — never silently in the text face: without one it throws. */
export function text(k: Kit, page: PDFPage, s: string, x: number, y: number, size: number, opts: { bold?: boolean; color?: RGB; face?: "display" | null } = {}): void {
  const t = printableText(s)
  if (!t) return
  const color = opts.color ?? INK
  if (opts.face === "display" && !k.display) throw new ArtifactRenderRefused("The display face is not loaded, so a headline set in it cannot print as measured.")
  const font = opts.face === "display" ? k.display!.font : k.font
  if (opts.bold) page.pushOperators(pushGraphicsState(), setTextRenderingMode(TextRenderingMode.FillAndOutline), setLineWidth(Math.max(0.25, size * 0.035)), setStrokingColor(color))
  page.drawText(t, { x, y, size, font, color })
  if (opts.bold) page.pushOperators(popGraphicsState())
}

/** Width in points — on the EMBEDDED face's own advance widths when there is one (what prints is what was measured). */
function widthOf(k: Kit, s: string, size: number): number {
  const t = printableText(s)
  if (!k.face) return k.font.widthOfTextAtSize(t, size)
  let units = 0
  for (const ch of t) units += k.face.advance1000(ch.codePointAt(0) ?? 32)
  return (units * size) / 1000
}

function wrap(k: Kit, s: string, size: number, max: number): string[] {
  const t = printableText(s)
  // client-pdf's wrapText reads only widthOfTextAtSize — handed the kit's measurer, it wraps on the printed face's metrics.
  const measurer = { widthOfTextAtSize: (x: string, sz: number) => widthOf(k, x, sz) } as unknown as PDFFont
  return t.trim() ? wrapText(t, measurer, size, max) : []
}

/** Truncate one line to a width (an ellipsis marks the cut). */
function fit(k: Kit, s: string, size: number, max: number): string {
  let t = printableText(s)
  if (widthOf(k, t, size) <= max) return t
  while (t.length > 1 && widthOf(k, `${t}…`, size) > max) t = t.slice(0, -1)
  return `${t.trimEnd()}…`
}

/** A URI link annotation over a rectangle (the QR, the printed URL) — a reader of the digital copy can tap it. */
function linkAnnotation(k: Kit, page: PDFPage, rect: [number, number, number, number], uri: string): void {
  const ctx = k.doc.context
  const annot = ctx.obj({
    Type: "Annot", Subtype: "Link", Rect: rect, Border: [0, 0, 0],
    A: { Type: "Action", S: "URI", URI: PDFString.of(uri) },
  })
  const ref = ctx.register(annot)
  const existing = page.node.lookup(PDFName.of("Annots"))
  if (existing && "push" in (existing as object)) (existing as unknown as { push: (r: unknown) => void }).push(ref)
  else page.node.set(PDFName.of("Annots"), ctx.obj([ref]))
}

/** The QR as VECTOR modules (EC M, 4-module quiet zone) inside a /VipQr marked-content block. Returns the drawn side length. */
export function drawQr(k: Kit, page: PDFPage, payload: string, x: number, y: number, side: number): number {
  const qr = QRCode.create(payload, { errorCorrectionLevel: "M" })
  const n = qr.modules.size
  const quiet = 4
  const m = side / (n + quiet * 2)
  page.drawRectangle({ x, y, width: side, height: side, color: WHITE })
  const ops = [beginMarkedContent("VipQr"), pushGraphicsState(), setFillingColor(rgb(0, 0, 0))]
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if ((qr.modules as unknown as { get(row: number, col: number): number | boolean }).get(r, c)) ops.push(rectangle(x + (quiet + c) * m, y + side - (quiet + r + 1) * m, m, m))
    }
  }
  ops.push(fill(), popGraphicsState(), endMarkedContent())
  page.pushOperators(...ops)
  linkAnnotation(k, page, [x, y, x + side, y + side], payload)
  return side
}

async function embedImage(k: Kit, img: ArtifactImage) {
  return img.kind === "png" ? k.doc.embedPng(img.bytes) : k.doc.embedJpg(img.bytes)
}

function attributionLine(brand: ClientPdfBrand): string {
  return [brand.agentName, brand.brokerageName, brand.licenseLine ?? undefined, [brand.agentPhone, brand.agentEmail].filter(Boolean).join(" · ") || undefined]
    .filter(Boolean).join("  ·  ")
}

/**
 * THE ATTRIBUTION FOOTER, never cutting a license number (a client-facing piece must carry the license whole). In `width`:
 * the full line; else without the phone / e-mail; else TWO lines — name · brokerage (ellipsized if it must be), then the license
 * line whole (wrapped, never ellipsized, if it is itself wider than the page). Returns the lines top-down.
 * (Lane 157X3: a fifth parameter, `fullWidth`, was removed — both callers passed the same value as `width` and nothing read it.)
 */
function footerLines(k: Kit, brand: ClientPdfBrand, size: number, width: number): string[] {
  const full = attributionLine(brand)
  if (!full) return []
  if (widthOf(k, full, size) <= width) return [full]
  const noContact = [brand.agentName, brand.brokerageName, brand.licenseLine ?? undefined].filter(Boolean).join("  ·  ")
  if (widthOf(k, noContact, size) <= width) return [noContact]
  return nameLines(k, [brand.agentName, brand.brokerageName, brand.licenseLine], size, width)
}

/**
 * THE NAMES RULE (round 4): the agent's name, the brokerage's name and the license line are NEVER ellipsized — a printed
 * advertisement carries them whole. Greedy lines of "a  ·  b  ·  c", breaking BETWEEN parts; a part wider than the line is
 * itself wrapped at word boundaries. Returns the lines top-down.
 */
function nameLines(k: Kit, parts: Array<string | null | undefined>, size: number, width: number): string[] {
  const out: string[] = []
  let cur = ""
  for (const raw of parts) {
    const part = printableText(raw ?? "").trim()
    if (!part) continue
    const cand = cur ? `${cur}  ·  ${part}` : part
    if (widthOf(k, cand, size) <= width) { cur = cand; continue }
    if (cur) out.push(cur)
    if (widthOf(k, part, size) <= width) { cur = part; continue }
    const w = wrap(k, part, size, width)
    out.push(...w.slice(0, -1))
    cur = w[w.length - 1] ?? ""
  }
  if (cur) out.push(cur)
  return out
}

/** The word "Appointment" is the renderer's; a label that already carries it (or "Appointment:") is not doubled. */
export function appointmentText(label: string | null | undefined): string | null {
  const t = printableText(label ?? "").replace(/^\s*appointment\b\s*:?\s*/i, "").trim()
  return t ? `Appointment ${t}` : null
}

const norm = (x: string | null | undefined) => printableText(x ?? "").replace(/\s+/g, " ").trim().replace(/[.\s]+$/, "").toLowerCase()

// ─── Embedded type ───────────────────────────────────────────────────────────────────────────────────────────────────────────

interface TtfFace {
  bytes: Uint8Array
  unitsPerEm: number; bbox: [number, number, number, number]; ascent: number; descent: number; capHeight: number; italicAngle: number
  /** Advance width of a Unicode code point in 1/1000 em (the face's own hmtx through its (3,1) cmap; 0 = no glyph). */
  advance1000: (cp: number) => number
}

/** PURE: the TrueType facts a FontDescriptor and the layout need, or null when the bytes are not a usable TrueType font. */
export function readTrueTypeFace(b: Uint8Array): TtfFace | null {
  try {
    if (b.length < 12) return null
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const sfnt = dv.getUint32(0)
    if (sfnt !== 0x00010000 && sfnt !== 0x74727565) return null
    const numTables = dv.getUint16(4)
    const tables: Record<string, number> = {}
    for (let i = 0; i < numTables; i++) {
      const o = 12 + i * 16
      const tag = String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])
      tables[tag] = dv.getUint32(o + 8)
    }
    if (tables.head == null || tables.hhea == null || tables.glyf == null || tables.cmap == null) return null
    const head = tables.head, hhea = tables.hhea
    const upm = dv.getUint16(head + 18)
    if (!upm) return null
    const s = (v: number) => Math.round((v * 1000) / upm)
    let capHeight = 700
    if (tables["OS/2"] != null && dv.getUint16(tables["OS/2"]) >= 2) capHeight = s(dv.getInt16(tables["OS/2"] + 88))
    const italicAngle = tables.post != null ? dv.getInt32(tables.post + 4) / 65536 : 0
    if (tables.hmtx == null) return null
    // hmtx: numberOfHMetrics (hhea+34) advance/lsb pairs; glyphs past it reuse the last advance.
    const numH = dv.getUint16(hhea + 34)
    const hmtx = tables.hmtx
    const advanceOf = (gid: number) => dv.getUint16(hmtx + Math.min(gid, numH - 1) * 4)
    // cmap: the Windows Unicode BMP subtable (platform 3, encoding 1), format 4.
    const cmap = tables.cmap
    let sub = -1
    for (let i = 0; i < dv.getUint16(cmap + 2); i++) {
      const rec = cmap + 4 + i * 8
      if (dv.getUint16(rec) === 3 && dv.getUint16(rec + 2) === 1) { sub = cmap + dv.getUint32(rec + 4); break }
    }
    if (sub < 0 || dv.getUint16(sub) !== 4) return null
    const segX2 = dv.getUint16(sub + 6)
    const ends = sub + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2
    const glyphOf = (cp: number): number => {
      for (let i = 0; i < segX2 / 2; i++) {
        const end = dv.getUint16(ends + i * 2)
        if (cp > end) continue
        const start = dv.getUint16(starts + i * 2)
        if (cp < start) return 0
        const delta = dv.getInt16(deltas + i * 2)
        const ro = dv.getUint16(ranges + i * 2)
        if (ro === 0) return (cp + delta) & 0xffff
        const g = dv.getUint16(ranges + i * 2 + ro + (cp - start) * 2)
        return g === 0 ? 0 : (g + delta) & 0xffff
      }
      return 0
    }
    const cache = new Map<number, number>()
    const advance1000 = (cp: number): number => {
      const hit = cache.get(cp)
      if (hit != null) return hit
      const gid = glyphOf(cp)
      const w = gid === 0 ? 0 : s(advanceOf(gid))
      cache.set(cp, w)
      return w
    }
    if (!advance1000(0x41) || !advance1000(0x30)) return null
    return {
      bytes: b, unitsPerEm: upm,
      bbox: [s(dv.getInt16(head + 36)), s(dv.getInt16(head + 38)), s(dv.getInt16(head + 40)), s(dv.getInt16(head + 42))],
      ascent: s(dv.getInt16(hhea + 4)), descent: s(dv.getInt16(hhea + 6)), capHeight, italicAngle, advance1000,
    }
  } catch {
    return null
  }
}

/**
 * Replace the encoder's Helvetica dictionary with the TrueType face carried in the file (FontFile2). /Widths are the face's own
 * advances — the same numbers the layout measured with (widthOf) — so what was measured is what prints. Returns false (and
 * changes nothing) when there is no usable face.
 */
async function embedPrintFont(k: Kit): Promise<boolean> {
  if (!k.face && !k.display) return false
  await k.doc.flush()
  if (k.display) embedFaceInto(k, k.display.font, k.display.face, "Newsreader-Regular", 34)
  return k.face ? embedFaceInto(k, k.font, k.face, "Inter-Regular", 32) : false
}
/** Replace one encoder's dictionary with a TrueType face's program (/Widths = the face's own advances). Flags 32 = nonsymbolic;
 *  34 = nonsymbolic + serif (the display face). */
function embedFaceInto(k: Kit, encoder: PDFFont, facts: TtfFace, name: string, flags: number): boolean {
  const ctx = k.doc.context
  const widths: number[] = []
  for (let code = 32; code <= 255; code++) {
    const cp = winAnsiUnicode(code)
    widths.push(cp == null ? 0 : facts.advance1000(cp))
  }
  const fontBytes = facts.bytes
  const fontFile = ctx.flateStream(fontBytes, { Length1: fontBytes.length })
  const fontFileRef = ctx.register(fontFile)
  const descriptor = ctx.obj({
    Type: "FontDescriptor", FontName: name, Flags: flags, FontBBox: facts.bbox, ItalicAngle: facts.italicAngle,
    Ascent: facts.ascent, Descent: facts.descent, CapHeight: facts.capHeight, StemV: 80, FontFile2: fontFileRef,
  })
  const descriptorRef = ctx.register(descriptor)
  const dict = ctx.obj({
    Type: "Font", Subtype: "TrueType", BaseFont: name, FirstChar: 32, LastChar: 255, Widths: widths,
    Encoding: "WinAnsiEncoding", FontDescriptor: descriptorRef,
  })
  ctx.assign(encoder.ref, dict)
  return true
}

/**
 * THE PRINT FONT FILE — the repository's own first-party font with a known license: Inter (SIL Open Font License 1.1, the
 * license text beside it at public/fonts/inter/OFL.txt). Read from the repository root (process.cwd() — the function root in
 * a deployment) by THIS path, which next.config.ts outputFileTracingIncludes ships to every function that renders an artifact
 * (scripts/wave157-d-guard.ts holds the path and the tracing entry together). @proofSeam
 */
export const PRINT_FONT_PATH = "public/fonts/inter/inter-latin-wght-normal.woff2"
/** @proofSeam the license file that must ship beside PRINT_FONT_PATH — scripts/wave157-d-guard.ts §F holds the two together and reads the SIL OFL text at this path. */
export const PRINT_FONT_LICENSE_PATH = "public/fonts/inter/OFL.txt"

/**
 * The default print font as embeddable TrueType (the WOFF2 file decoded in process — lib/documents/woff2-to-ttf.ts). null when
 * the file is missing or does not decode: the render then reports fontsEmbedded:false ("screen edition") instead of pretending.
 * The owner may swap in the brand's own licensed face through the `font` seam.
 */
export async function loadPrintFont(root: string = process.cwd()): Promise<Uint8Array | null> {
  try {
    const { readFileSync, existsSync } = await import("node:fs")
    const { join } = await import("node:path")
    const p = join(root, PRINT_FONT_PATH)
    if (!existsSync(p)) return null
    const { woff2ToTtf } = await import("./woff2-to-ttf")
    const ttf = woff2ToTtf(new Uint8Array(readFileSync(p)))
    return ttf && readTrueTypeFace(ttf) ? ttf : null
  } catch {
    return null
  }
}

/**
 * THE DISPLAY FONT FILE (round Z, lane ZT2) — Newsreader, the Design Studio's editorial serif for headlines: SIL Open Font
 * License 1.1 (Copyright 2020 The Newsreader Project Authors), the license text beside it. Committed to the repository (no
 * network at build or render), read from the repository root like PRINT_FONT_PATH, and shipped to the studio's function by the
 * same next.config.ts outputFileTracingIncludes entry. scripts/wave159-zt2-guard.ts holds the file, its license, its metrics
 * and the tracing entry together. @proofSeam
 */
export const DISPLAY_FONT_PATH = "public/fonts/newsreader/newsreader-latin-wght-normal.woff2"
/** @proofSeam the license that ships beside DISPLAY_FONT_PATH (scripts/wave159-zt2-guard.ts reads the SIL OFL text at this path). */
export const DISPLAY_FONT_LICENSE_PATH = "public/fonts/newsreader/OFL.txt"
/** The display font as embeddable TrueType, or null when the file is missing or does not decode (the studio then refuses to
 *  print a display-face line rather than set it in a face it did not measure). */
export async function loadDisplayFont(root: string = process.cwd()): Promise<Uint8Array | null> {
  try {
    const { readFileSync, existsSync } = await import("node:fs")
    const { join } = await import("node:path")
    const p = join(root, DISPLAY_FONT_PATH)
    if (!existsSync(p)) return null
    const { woff2ToTtf } = await import("./woff2-to-ttf")
    const ttf = woff2ToTtf(new Uint8Array(readFileSync(p)))
    return ttf && readTrueTypeFace(ttf) ? ttf : null
  } catch {
    return null
  }
}

/**
 * PURE — a TrueType face's glyph OUTLINES as SVG path data (ZT2): the export PNG draws a display-face line with these, so the
 * raster carries the very glyphs the PDF embeds, at the very advances the layout measured — whatever fonts the server's
 * rasteriser has installed. Reads loca/glyf (simple and composite glyphs, quadratic contours) through the face's (3,1) cmap.
 * Returns null when the bytes are not a glyf-outlined TrueType font. Kerning is not applied (the layout and the PDF apply none).
 */
export function trueTypeOutliner(b: Uint8Array): ((text: string, size: number, x: number, baseline: number, tracking?: number) => string) | null {
  const face = readTrueTypeFace(b)
  if (!face) return null
  try {
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength)
    const tables: Record<string, number> = {}
    for (let i = 0; i < dv.getUint16(4); i++) { const o = 12 + i * 16; tables[String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3])] = dv.getUint32(o + 8) }
    const { head, loca, glyf, maxp, cmap } = tables
    if (head == null || loca == null || glyf == null || maxp == null || cmap == null) return null
    const longLoca = dv.getInt16(head + 50) === 1, numGlyphs = dv.getUint16(maxp + 4), upm = face.unitsPerEm
    const locaAt = (g: number) => (longLoca ? dv.getUint32(loca + g * 4) : dv.getUint16(loca + g * 2) * 2)
    let sub = -1
    for (let i = 0; i < dv.getUint16(cmap + 2); i++) { const rec = cmap + 4 + i * 8; if (dv.getUint16(rec) === 3 && dv.getUint16(rec + 2) === 1) { sub = cmap + dv.getUint32(rec + 4); break } }
    if (sub < 0 || dv.getUint16(sub) !== 4) return null
    const segX2 = dv.getUint16(sub + 6), ends = sub + 14, starts = ends + segX2 + 2, deltas = starts + segX2, ranges = deltas + segX2
    const glyphOf = (cp: number): number => {
      for (let i = 0; i < segX2 / 2; i++) {
        if (cp > dv.getUint16(ends + i * 2)) continue
        const start = dv.getUint16(starts + i * 2)
        if (cp < start) return 0
        const delta = dv.getInt16(deltas + i * 2), ro = dv.getUint16(ranges + i * 2)
        if (ro === 0) return (cp + delta) & 0xffff
        const g = dv.getUint16(ranges + i * 2 + ro + (cp - start) * 2)
        return g === 0 ? 0 : (g + delta) & 0xffff
      }
      return 0
    }
    type Pt = { x: number; y: number; on: boolean }
    const cache = new Map<number, Pt[][]>()
    const contoursOf = (g: number, depth = 0): Pt[][] => {
      const hit = cache.get(g)
      if (hit) return hit
      const out: Pt[][] = []
      if (g < numGlyphs && depth < 8) {
        const off = glyf + locaAt(g), len = locaAt(g + 1) - locaAt(g)
        if (len > 0) {
          const n = dv.getInt16(off)
          if (n >= 0) {
            const endPts: number[] = []
            for (let i = 0; i < n; i++) endPts.push(dv.getUint16(off + 10 + i * 2))
            const count = n ? endPts[n - 1] + 1 : 0
            let p = off + 10 + n * 2
            p += 2 + dv.getUint16(p)
            const flags: number[] = []
            while (flags.length < count) { const f = b[p++]; flags.push(f); if (f & 8) { let r = b[p++]; while (r-- > 0) flags.push(f) } }
            const xs: number[] = [], ys: number[] = []
            let v = 0
            for (const f of flags) { if (f & 2) { const d = b[p++]; v += f & 16 ? d : -d } else if (!(f & 16)) { v += dv.getInt16(p); p += 2 } xs.push(v) }
            v = 0
            for (const f of flags) { if (f & 4) { const d = b[p++]; v += f & 32 ? d : -d } else if (!(f & 32)) { v += dv.getInt16(p); p += 2 } ys.push(v) }
            let s0 = 0
            for (const e of endPts) { const c: Pt[] = []; for (let i = s0; i <= e; i++) c.push({ x: xs[i], y: ys[i], on: !!(flags[i] & 1) }); out.push(c); s0 = e + 1 }
          } else {
            let p = off + 10, more = true
            while (more) {
              const fl = dv.getUint16(p), gi = dv.getUint16(p + 2)
              p += 4
              let dx = 0, dy = 0
              if (fl & 1) { if (fl & 2) { dx = dv.getInt16(p); dy = dv.getInt16(p + 2) } p += 4 } else { if (fl & 2) { dx = dv.getInt8(p); dy = dv.getInt8(p + 1) } p += 2 }
              let a = 1, bb = 0, c = 0, d = 1
              const f2 = (o: number) => dv.getInt16(o) / 16384
              if (fl & 8) { a = d = f2(p); p += 2 } else if (fl & 0x40) { a = f2(p); d = f2(p + 2); p += 4 } else if (fl & 0x80) { a = f2(p); bb = f2(p + 2); c = f2(p + 4); d = f2(p + 6); p += 8 }
              for (const ct of contoursOf(gi, depth + 1)) out.push(ct.map((q) => ({ x: a * q.x + c * q.y + dx, y: bb * q.x + d * q.y + dy, on: q.on })))
              more = !!(fl & 0x20)
            }
          }
        }
      }
      cache.set(g, out)
      return out
    }
    const r2 = (n: number) => String(Math.round(n * 100) / 100)
    return (text, size, x, baseline, tracking = 0) => {
      const s = size / upm
      const X = (u: number, ox: number) => r2(ox + u * s), Y = (u: number) => r2(baseline - u * s)
      let pen = x, d = ""
      for (const ch of printableText(text)) {
        const cp = ch.codePointAt(0) ?? 32
        for (const c of contoursOf(glyphOf(cp))) {
          if (c.length < 2) continue
          const pts = c
          const n = pts.length
          const startIdx = pts.findIndex((q) => q.on)
          const start = startIdx >= 0 ? pts[startIdx] : { x: (pts[0].x + pts[n - 1].x) / 2, y: (pts[0].y + pts[n - 1].y) / 2, on: true }
          const from = startIdx >= 0 ? startIdx : -1
          d += `M${X(start.x, pen)} ${Y(start.y)}`
          let ctrl: Pt | null = null
          for (let k = 1; k <= n; k++) {
            const q = pts[(from + k + n) % n]
            if (q.on) { d += ctrl ? `Q${X(ctrl.x, pen)} ${Y(ctrl.y)} ${X(q.x, pen)} ${Y(q.y)}` : `L${X(q.x, pen)} ${Y(q.y)}`; ctrl = null }
            else if (ctrl) { const mx = (ctrl.x + q.x) / 2, my = (ctrl.y + q.y) / 2; d += `Q${X(ctrl.x, pen)} ${Y(ctrl.y)} ${X(mx, pen)} ${Y(my)}`; ctrl = q }
            else ctrl = q
          }
          if (startIdx < 0 || ctrl) { const end = ctrl ?? start; if (ctrl) d += `Q${X(end.x, pen)} ${Y(end.y)} ${X(start.x, pen)} ${Y(start.y)}` }
          d += "Z"
        }
        pen += ((face.advance1000(cp) + tracking) * size) / 1000
      }
      return d
    }
  } catch {
    return null
  }
}

export async function finish(k: Kit, meta: { title: string; author: string; subject: string; keywords: string[]; createdAt: Date | null }, pageSize: RenderedArtifactPdf["pageSize"], toc: RenderedArtifactPdf["toc"], credits: string[]): Promise<RenderedArtifactPdf> {
  k.doc.setTitle(printableText(meta.title) || "Untitled", { showInWindowTitleBar: true })
  k.doc.setAuthor(printableText(meta.author))
  k.doc.setSubject(printableText(meta.subject))
  k.doc.setKeywords(meta.keywords.map(printableText))
  k.doc.setCreator(ARTIFACT_PDF_PRODUCER)
  k.doc.setProducer(`${ARTIFACT_PDF_PRODUCER} ${ARTIFACT_PDF_PRODUCER_VERSION} (pdf-lib)`)
  if (meta.createdAt) { k.doc.setCreationDate(meta.createdAt); k.doc.setModificationDate(meta.createdAt) }
  const fontsEmbedded = await embedPrintFont(k)
  const bytes = await k.doc.save({ updateFieldAppearances: false })
  return {
    bytes, pageCount: k.doc.getPageCount(), sha256: createHash("sha256").update(bytes).digest("hex"), byteSize: bytes.length,
    pageSize, fontsEmbedded, toc, producer: ARTIFACT_PDF_PRODUCER, producerVersion: ARTIFACT_PDF_PRODUCER_VERSION, imageCredits: credits, geometry: k.geometry,
  }
}

function refuseUnlicensed(images: ArtifactImage[]): void {
  for (const img of images) {
    const p = imageRightsProblem(img)
    if (p) throw new ArtifactRenderRefused(`Unlicensed image refused: ${p}.`)
  }
}

function creditOf(img: ArtifactImage): string {
  const r = img.rights!
  return `${img.caption ? `${printableText(img.caption)}: ` : ""}${r.credit ? printableText(r.credit) : `© ${printableText(r.holder)}`} (${String(r.basis).replace(/_/g, " ")}${r.licenseRef ? `, ${printableText(r.licenseRef)}` : ""})`
}

// ═══ THE BOOK ═══════════════════════════════════════════════════════════════════════════════════════════════════════════════

export interface BookArtifactChapter {
  heading: string
  body: string
  /** The approved version this text is (recorded in the registry; printed on the edition page). */
  version?: number | null
  images?: ArtifactImage[]
}

/**
 * The book, as structured content. `brand` carries the AUTHOR IDENTITY (agent, brokerage, license, contact) and the colors /
 * logo / approved tagline (client-pdf's ClientPdfBrand). Every date is a label the caller supplies — this module reads no clock.
 */
export interface BookArtifactInput {
  title: string
  subtitle?: string | null
  tagline?: string | null
  brand: ClientPdfBrand
  pageSize: BookPageSize
  edition: { version: number; dateLabel: string; copyrightYear: number; approvalLine?: string | null; createdAt?: Date | null }
  introduction?: string | null
  chapters: BookArtifactChapter[]
  closing?: string | null
  /** Printed on the "Your next step" page beside the QR. */
  cta?: string | null
  disclaimers: string[]
  attributions: string[]
  /** The tracked code's SCAN URL (what the QR encodes) and the line printed under it. null = no QR on this book. */
  qr?: { scanUrl: string; caption: string } | null
  coverImage?: ArtifactImage | null
}

interface BookGeo { w: number; h: number; mx: number; top: number; bottom: number; body: number; size: number; lead: number }

function bookGeo(size: BookPageSize): BookGeo {
  const { width: w, height: h } = BOOK_PAGE_SIZES[size]
  const small = w < 500
  const mx = small ? 44 : 60
  return { w, h, mx, top: small ? 54 : 66, bottom: small ? 58 : 70, body: w - mx * 2, size: small ? 10 : 11, lead: small ? 14.2 : 15.6 }
}

/**
 * renderBookPdf — a real book: full cover, edition/copyright page, contents with TRUE page numbers, one opener per chapter,
 * running headers and numbered footers on every inner page, the next-step page with the tracked QR, sources & attributions and
 * disclaimers. Throws ArtifactRenderRefused (an unlicensed image, an empty book) — the producer records that as a failed render.
 *
 * @param input structured content + brand (author identity) + page size
 * @param opts.font TrueType bytes to embed (default: none — the producer passes loadPrintFont())
 * @returns bytes, pageCount, sha256, byteSize, toc (each entry's real start page), fontsEmbedded
 */
export async function renderBookPdf(input: BookArtifactInput, opts: { font?: Uint8Array | null } = {}): Promise<RenderedArtifactPdf> {
  if (!isBookPageSize(input.pageSize)) throw new ArtifactRenderRefused(`Unknown book page size '${String(input.pageSize)}'.`)
  const chapters = (input.chapters ?? []).filter((c) => printableText(c.heading).trim() && printableText(c.body).trim())
  if (chapters.length === 0) throw new ArtifactRenderRefused("A book needs at least one written chapter — an outline is not a book.")
  const images = [...(input.coverImage ? [input.coverImage] : []), ...chapters.flatMap((c) => c.images ?? [])]
  refuseUnlicensed(images)

  const g = bookGeo(input.pageSize)
  const doc = await PDFDocument.create({ updateMetadata: false })
  const k = await makeKit(doc, input.brand.primaryColor, opts.font)
  const accent2 = hexToRgb(input.brand.accentColor, WHITE)
  const title = printableText(input.title).trim() || "Untitled"
  const pages: Array<{ page: PDFPage; section: string | null; inner: boolean }> = []
  const newPage = (section: string | null, inner = true) => { const page = doc.addPage([g.w, g.h]); pages.push({ page, section, inner }); return page }

  // ── 1 · COVER ──
  const cover = newPage(null, false)
  cover.drawRectangle({ x: 0, y: 0, width: g.w, height: g.h, color: k.accent })
  let cy = g.h - g.top
  if (input.brand.logo && input.brand.logo.length > 4) {
    try {
      const lb = input.brand.logo
      const isPng = lb[0] === 0x89 && lb[1] === 0x50
      const img = isPng ? await doc.embedPng(lb) : lb[0] === 0xff && lb[1] === 0xd8 ? await doc.embedJpg(lb) : null
      if (img) {
        const sc = Math.min(140 / img.width, 54 / img.height, 1)
        cover.drawRectangle({ x: g.mx - 8, y: cy - img.height * sc - 8, width: img.width * sc + 16, height: img.height * sc + 16, color: WHITE })
        cover.drawImage(img, { x: g.mx, y: cy - img.height * sc, width: img.width * sc, height: img.height * sc })
        cy -= img.height * sc + 24
      }
    } catch { /* an undecodable logo is left off; the cover still renders */ }
  }
  const credits: string[] = []
  if (input.coverImage) {
    const img = await embedImage(k, input.coverImage)
    const iw = g.body, ih = Math.min((img.height / img.width) * iw, g.h * 0.3)
    cover.drawImage(img, { x: g.mx, y: cy - ih, width: iw, height: ih })
    cy -= ih + 18
    credits.push(creditOf(input.coverImage))
  } else {
    cy = Math.min(cy, g.h * 0.58)
  }
  cover.drawRectangle({ x: g.mx, y: cy, width: 44, height: 4, color: accent2 })
  cy -= 40
  const titleSize = g.w < 500 ? 26 : 34
  for (const ln of wrap(k, title, titleSize, g.body).slice(0, 4)) { text(k, cover, ln, g.mx, cy, titleSize, { bold: true, color: WHITE }); cy -= titleSize * 1.2 }
  if (input.subtitle) for (const ln of wrap(k, input.subtitle, g.size + 4, g.body).slice(0, 3)) { cy -= 4; text(k, cover, ln, g.mx, cy, g.size + 4, { color: WHITE }); cy -= (g.size + 4) * 1.25 }
  if (input.tagline) for (const ln of wrap(k, input.tagline, g.size, g.body).slice(0, 2)) { cy -= 4; text(k, cover, ln, g.mx, cy, g.size, { color: WHITE }); cy -= g.size * 1.4 }
  const authorLine = [input.brand.agentName, input.brand.brokerageName].filter(Boolean).join(" · ")
  // The brand's approved tagline prints ONCE: not again when the caller passed the same words as the book's tagline.
  // THE NAMES RULE: agent · brokerage (bold) and the license line are wrapped, never cut — stacked up from the bottom margin.
  const licLines = input.brand.licenseLine ? wrap(k, input.brand.licenseLine, 8.5, g.body) : []
  const whoLines = nameLines(k, [input.brand.agentName, input.brand.brokerageName], 12, g.body)
  let by = g.bottom + (licLines.length - 1) * 10.5
  licLines.forEach((ln, i) => text(k, cover, ln, g.mx, g.bottom + (licLines.length - 1 - i) * 10.5, 8.5, { color: WHITE }))
  by += licLines.length ? 14 : 0
  whoLines.slice().reverse().forEach((ln) => { text(k, cover, ln, g.mx, by, 12, { bold: true, color: WHITE }); by += 15 })
  if (input.brand.tagline && norm(input.brand.tagline) !== norm(input.tagline)) text(k, cover, fit(k, input.brand.tagline, 9.5, g.body), g.mx, by + 5, 9.5, { color: WHITE })

  // ── 2 · EDITION / COPYRIGHT PAGE ──
  const ed = newPage(null)
  let ey = g.h - g.top - 20
  const para = (page: PDFPage, s: string, y: number, size: number, color: RGB = INK, bold = false): number => {
    for (const ln of wrap(k, s, size, g.body)) { text(k, page, ln, g.mx, y, size, { color, bold }); y -= size * 1.45 }
    return y - size * 0.6
  }
  ey = para(ed, title, ey, g.size + 3, INK, true)
  if (input.subtitle) ey = para(ed, input.subtitle, ey, g.size, MUTE)
  ey -= 8
  ey = para(ed, `Copyright © ${input.edition.copyrightYear} ${input.brand.brokerageName}. All rights reserved.`, ey, g.size - 1)
  ey = para(ed, `Written by ${input.brand.agentName ?? input.brand.brokerageName}${input.brand.agentName ? `, ${input.brand.brokerageName}` : ""}.${input.brand.licenseLine ? ` ${input.brand.licenseLine}.` : ""}`, ey, g.size - 1)
  ey = para(ed, `Edition ${input.edition.version} · ${input.edition.dateLabel}.`, ey, g.size - 1)
  if (input.edition.approvalLine) ey = para(ed, input.edition.approvalLine, ey, g.size - 1)
  const chapterVersions = chapters.map((c, i) => (c.version != null ? `ch. ${i + 1} v${c.version}` : null)).filter(Boolean)
  if (chapterVersions.length) ey = para(ed, `Approved chapter versions: ${chapterVersions.join(", ")}.`, ey, g.size - 2, MUTE)
  if (input.brand.showEhoMark !== false) para(ed, "Equal Housing Opportunity.", ey, g.size - 1, INK, true)

  // ── 3 · CONTENTS: reserve the pages first (their count is MEASURED), fill them last ──
  type Entry = { title: string; opener: string | null }
  const entries: Entry[] = []
  if (input.introduction?.trim()) entries.push({ title: "Introduction", opener: null })
  chapters.forEach((c, i) => entries.push({ title: `Chapter ${i + 1} · ${printableText(c.heading).trim()}`, opener: `CHAPTER ${i + 1}` }))
  entries.push({ title: "Your next step", opener: null }, { title: "Sources & attributions", opener: null }, { title: "Disclaimers", opener: null })
  const tocLine = g.size * 1.9
  const tocFirstCapacity = Math.floor((g.h - g.top - g.bottom - 60) / tocLine)
  const tocCapacity = Math.floor((g.h - g.top - g.bottom - 20) / tocLine)
  const tocPageCount = entries.length <= tocFirstCapacity ? 1 : 1 + Math.ceil((entries.length - tocFirstCapacity) / tocCapacity)
  const tocPages: PDFPage[] = []
  for (let i = 0; i < tocPageCount; i++) tocPages.push(newPage("Contents"))

  // ── 4 · SECTIONS (each opens on a fresh page; its physical page is recorded) ──
  const toc: Array<{ title: string; page: number }> = []
  let page: PDFPage = tocPages[0]
  let y = 0
  const startSection = (entryTitle: string, section: string): PDFPage => {
    page = newPage(section)
    toc.push({ title: entryTitle, page: pages.length })
    y = g.h - g.top - 30
    return page
  }
  const ensure = (need: number, section: string) => { if (y - need < g.bottom + 10) { page = newPage(section); y = g.h - g.top - 18 } }
  const body = (s: string, section: string, opts: { size?: number; color?: RGB; bold?: boolean; gap?: number } = {}) => {
    const size = opts.size ?? g.size
    for (const ln of wrap(k, s, size, g.body)) { ensure(size + 4, section); text(k, page, ln, g.mx, y, size, { color: opts.color, bold: opts.bold }); y -= size * 1.45 }
    y -= opts.gap ?? size * 0.7
  }
  const paragraphsOf = (s: string) => String(s ?? "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  // THE OPENER, top-down with nothing overlapping: [CHAPTER n label] → accent rule → heading. The boxes are recorded (geometry).
  const opener = (label: string | null, heading: string, section: string) => {
    const pageNo = pages.length
    const hs = g.size + 9
    if (label) {
      const ls = g.size - 1
      text(k, page, label, g.mx, y, ls, { bold: true, color: k.accent })
      k.geometry.push({ page: pageNo, role: "opener_label", x: g.mx, y: y - ls * 0.22, w: widthOf(k, label, ls), h: ls * 0.97, text: label })
      y -= ls + 8
    }
    page.drawRectangle({ x: g.mx, y: y - 3, width: 36, height: 3, color: k.accent })
    k.geometry.push({ page: pageNo, role: "opener_rule", x: g.mx, y: y - 3, w: 36, h: 3 })
    y -= 3 + 10 + hs * 0.78
    for (const ln of wrap(k, heading, hs, g.body)) {
      ensure(hs + 5, section)
      text(k, page, ln, g.mx, y, hs, { bold: true })
      k.geometry.push({ page: pages.length, role: "opener_heading", x: g.mx, y: y - hs * 0.22, w: widthOf(k, ln, hs), h: hs * 0.97, text: ln })
      y -= hs * 1.25
    }
    y -= g.size * 1.2
  }

  if (input.introduction?.trim()) {
    startSection("Introduction", "Introduction")
    opener(null, "Introduction", "Introduction")
    for (const p of paragraphsOf(input.introduction)) body(p, "Introduction")
  }
  for (let i = 0; i < chapters.length; i++) {
    const c = chapters[i]
    const heading = printableText(c.heading).trim()
    startSection(`Chapter ${i + 1} · ${heading}`, heading)
    opener(`CHAPTER ${i + 1}`, heading, heading)
    for (const p of paragraphsOf(c.body)) body(p, heading)
    for (const img of c.images ?? []) {
      const e = await embedImage(k, img)
      const iw = g.body, ih = Math.min((e.height / e.width) * iw, g.h * 0.4)
      ensure(ih + 30, heading)
      page.drawImage(e, { x: g.mx, y: y - ih, width: iw, height: ih })
      y -= ih + 6
      const credit = creditOf(img)
      credits.push(credit)
      body(credit, heading, { size: g.size - 2.5, color: MUTE })
    }
  }

  // Your next step — the closing, the CTA and the tracked QR.
  startSection("Your next step", "Your next step")
  opener(null, "Your next step", "Your next step")
  body(input.closing?.trim() || `Every market and every move is different. When you're ready, ${input.brand.agentName ?? "your agent"} at ${input.brand.brokerageName} can walk you through how this applies to you.`, "Your next step")
  if (input.cta?.trim()) body(input.cta, "Your next step", { bold: true })
  const contact = [input.brand.agentName, input.brand.agentPhone, input.brand.agentEmail].filter(Boolean).join(" · ")
  if (contact) body(contact, "Your next step", { bold: true })
  if (input.qr?.scanUrl) {
    const side = Math.min(150, g.body * 0.45)
    ensure(side + 50, "Your next step")
    drawQr(k, page, input.qr.scanUrl, g.mx, y - side, side)
    y -= side + 14
    body(input.qr.caption, "Your next step", { size: g.size - 1 })
    const urlLine = fit(k, input.qr.scanUrl, g.size - 2.5, g.body)
    ensure(g.size + 4, "Your next step")
    text(k, page, urlLine, g.mx, y, g.size - 2.5, { color: MUTE })
    linkAnnotation(k, page, [g.mx, y - 2, g.mx + widthOf(k, urlLine, g.size - 2.5), y + g.size], input.qr.scanUrl)
    y -= g.size * 1.6
  }

  // Sources & attributions.
  startSection("Sources & attributions", "Sources & attributions")
  opener(null, "Sources & attributions", "Sources & attributions")
  const attributions = [...input.attributions, ...credits.map((c) => `Image: ${c}`)]
  if (attributions.length === 0) body("This book cites no outside source and reproduces no outside image.", "Sources & attributions")
  for (const a of attributions) body(`•  ${a}`, "Sources & attributions", { gap: 3 })

  // Disclaimers.
  startSection("Disclaimers", "Disclaimers")
  opener(null, "Disclaimers", "Disclaimers")
  // The standard Equal Housing statement prints once; a caller's bare "Equal Housing Opportunity." is not printed beside it.
  const ehoStatement = input.brand.showEhoMark !== false
  for (const d of input.disclaimers.filter((x) => printableText(x).trim()).filter((x) => !(ehoStatement && norm(x) === "equal housing opportunity"))) body(d, "Disclaimers", { size: g.size - 1 })
  if (ehoStatement) body("Equal Housing Opportunity. We are pledged to the letter and spirit of U.S. policy for the achievement of equal housing opportunity throughout the nation.", "Disclaimers", { size: g.size - 1 })

  // ── 5 · fill the reserved CONTENTS pages with the TRUE start pages ──
  let tp = 0, ty = g.h - g.top - 30
  text(k, tocPages[0], "Contents", g.mx, ty, g.size + 9, { bold: true })
  tocPages[0].drawRectangle({ x: g.mx, y: ty + g.size + 15, width: 36, height: 3, color: k.accent })
  ty -= 46
  for (const e of toc) {
    if (ty < g.bottom + 10) { tp++; ty = g.h - g.top - 18 }
    const p = tocPages[tp]
    const num = String(e.page)
    const nw = widthOf(k, num, g.size)
    const titleText = fit(k, e.title, g.size, g.body - nw - 40)
    const tw = widthOf(k, titleText, g.size)
    text(k, p, titleText, g.mx, ty, g.size)
    const dot = widthOf(k, ".", g.size)
    const dots = Math.max(3, Math.floor((g.body - tw - nw - 16) / dot))
    text(k, p, ".".repeat(dots), g.mx + tw + 8, ty, g.size, { color: MUTE })
    text(k, p, num, g.mx + g.body - nw, ty, g.size, { bold: true })
    ty -= tocLine
  }

  // ── 6 · running headers + numbered footers on every inner page ──
  const attribution = attributionLine(input.brand)
  const eho = input.brand.showEhoMark !== false
  pages.forEach((p, i) => {
    if (!p.inner) return
    const n = i + 1
    const hs = g.size - 2.5
    text(k, p.page, fit(k, title, hs, g.body * 0.48), g.mx, g.h - g.top + 26, hs, { color: MUTE })
    if (p.section) { const sec = fit(k, p.section, hs, g.body * 0.48); text(k, p.page, sec, g.mx + g.body - widthOf(k, sec, hs), g.h - g.top + 26, hs, { color: MUTE }) }
    p.page.drawRectangle({ x: g.mx, y: g.h - g.top + 20, width: g.body, height: 0.6, color: FAINT })
    p.page.drawRectangle({ x: g.mx, y: g.bottom - 18, width: g.body, height: 0.6, color: FAINT })
    const right = `${eho ? "Equal Housing Opportunity  ·  " : ""}${n}`
    const rw = widthOf(k, right, hs)
    const lines = attribution ? footerLines(k, input.brand, hs, g.body - rw - 14) : []
    const top = lines.length > 1 ? g.bottom - 29 : g.bottom - 32
    text(k, p.page, right, g.mx + g.body - rw, top, hs, { color: MUTE })
    lines.forEach((ln, j) => text(k, p.page, ln, g.mx, top - j * (hs + 2.5), hs, { color: MUTE }))
  })

  return finish(k, {
    title, author: authorLine || input.brand.brokerageName, subject: input.subtitle ?? "", keywords: ["book", `edition ${input.edition.version}`, input.pageSize],
    createdAt: input.edition.createdAt ?? null,
  }, { name: input.pageSize, width: g.w, height: g.h }, toc, credits)
}

// ═══ THE PRESENTATION ═══════════════════════════════════════════════════════════════════════════════════════════════════════

/** One comparable sale — every field from a verified source the caller names; a comp without a source is refused. */
export interface DeckComp { address: string; soldDate: string; soldPrice: number; beds?: number | null; baths?: number | null; sqft?: number | null; source: string }

export type DeckSlide =
  | { layout: "title"; title: string; subtitle?: string | null; address?: string | null; description?: string | null; facts?: Array<{ label: string; value: string }>; sourceNote?: string | null; image?: ArtifactImage | null }
  | { layout: "value-range"; title: string; low: number; mid: number; high: number; confidencePct?: number | null; narrative?: string | null }
  /** commission: the amount, or null when NOT ON FILE (owner D02 — never fabricated, never printed as zero). commissionBasis: the
   *  label the row carries (a term on file, "scenario input", …) — printed as given, never invented here. When any row's commission
   *  is not on file the slide SAYS its proceeds exclude commission. */
  | { layout: "net-sheet"; title: string; rows: Array<{ label: string; listPrice: number; commission: number | null; commissionBasis?: string | null; /** WAVE 158 (158F): null = not provided, never $0. */ closingCosts: number | null; proceeds: number; /** WAVE 158 (158F): the "Estimated proceeds BEFORE …" qualifier the row's total carries. */ proceedsLabel?: string | null }> }
  | { layout: "comps"; title: string; subjectValue?: number | null; comps: DeckComp[] }
  | { layout: "marketing"; title: string; groups: Array<{ heading: string; items: string[] }> }
  | { layout: "timeline"; title: string; steps: Array<{ when: string; label: string }> }
  | { layout: "next-steps"; title: string; items: string[]; note?: string | null }
  | { layout: "content"; title: string; bullets?: string[]; paragraphs?: string[] }
  | { layout: "agent"; title: string; qr?: { scanUrl: string; caption: string } | null }

export interface PresentationArtifactInput {
  title: string
  brand: ClientPdfBrand
  pageSize: DeckPageSize
  /** "Prepared for Jane Seller" — a private deck names its audience; an educational deck names the audience kind. */
  audienceLine?: string | null
  /** The exact date the deck's figures were built (a field, never the clock). */
  preparedDateLabel: string
  /** A second known date (the appointment) when there is one. */
  appointmentLabel?: string | null
  slides: DeckSlide[]
  /** Printed on the closing disclaimer page (the CMA / net-sheet disclaimers are added for those layouts automatically). */
  disclaimers?: string[]
  createdAt?: Date | null
}

export const DECK_LAYOUTS = ["title", "value-range", "net-sheet", "comps", "marketing", "timeline", "next-steps", "content", "agent"] as const

/**
 * renderPresentationPdf — a branded, paginated SLIDE deck: one landscape page per slide (a slide whose text overflows continues
 * on a "(continued)" page under the same title), readable charts drawn from the exact figures, a presenter/contact footer and
 * "n / N" on every page, and a closing disclaimer page. Throws ArtifactRenderRefused for an unknown layout, a comp without a
 * source, or an unlicensed image.
 *
 * @param input structured slides + brand (presenter identity) + page size + the known dates
 * @param opts.font TrueType bytes to embed
 * @returns bytes, pageCount, sha256, byteSize, toc (each slide title and its page), fontsEmbedded
 */
export async function renderPresentationPdf(input: PresentationArtifactInput, opts: { font?: Uint8Array | null } = {}): Promise<RenderedArtifactPdf> {
  if (!isDeckPageSize(input.pageSize)) throw new ArtifactRenderRefused(`Unknown slide size '${String(input.pageSize)}'.`)
  if (!input.slides?.length) throw new ArtifactRenderRefused("A presentation needs at least one slide.")
  for (const [i, s] of input.slides.entries()) {
    if (!(DECK_LAYOUTS as readonly string[]).includes(s.layout)) throw new ArtifactRenderRefused(`Slide ${i + 1} has a layout this producer does not know ('${String(s.layout)}').`)
    if (s.layout === "comps") for (const c of s.comps) if (!String(c.source ?? "").trim()) throw new ArtifactRenderRefused(`Comparable "${c.address}" names no source — a comp is printed only from a verified record.`)
  }
  refuseUnlicensed(input.slides.flatMap((s) => (s.layout === "title" && s.image ? [s.image] : [])))

  const { width: W, height: H } = DECK_PAGE_SIZES[input.pageSize]
  const doc = await PDFDocument.create({ updateMetadata: false })
  const k = await makeKit(doc, input.brand.primaryColor, opts.font)
  const MX = Math.round(W * 0.045), TOP = 58, FOOT = 40, BW = W - MX * 2
  const pages: PDFPage[] = []
  const toc: Array<{ title: string; page: number }> = []
  const credits: string[] = []

  const slidePage = (t: string, continued = false, cover = false): { page: PDFPage; y: number } => {
    const page = doc.addPage([W, H])
    pages.push(page)
    page.drawRectangle({ x: 0, y: H - 8, width: W, height: 8, color: k.accent })
    if (cover) {
      // A COVER TITLE is never cut: two lines at 24 pt, else a smaller size (20 → 17 → 15, wrapping as needed).
      let size = 24, lines = wrap(k, t, 24, BW)
      for (const sz of [20, 17, 15]) { if (lines.length <= 2) break; size = sz; lines = wrap(k, t, sz, BW) }
      let ty = H - TOP
      lines.forEach((ln, i) => { if (i) ty -= size * 1.2; text(k, page, ln, MX, ty, size, { bold: true }) })
      page.drawRectangle({ x: MX, y: ty - 12, width: 40, height: 3, color: k.accent })
      return { page, y: ty - 40 }
    }
    text(k, page, fit(k, continued ? `${t} (continued)` : t, 24, BW), MX, H - TOP, 24, { bold: true })
    page.drawRectangle({ x: MX, y: H - TOP - 12, width: 40, height: 3, color: k.accent })
    return { page, y: H - TOP - 40 }
  }

  // Paragraph block with overflow onto a continuation slide.
  const flow = (state: { page: PDFPage; y: number }, t: string, lines: string[], size: number, opts: { bold?: boolean; color?: RGB; indent?: number; bullet?: boolean } = {}) => {
    const lead = size * 1.4
    for (const [i, ln] of lines.entries()) {
      if (state.y - lead < FOOT + 14) Object.assign(state, slidePage(t, true))
      if (opts.bullet && i === 0) text(k, state.page, "•", MX + (opts.indent ?? 0) - 12, state.y, size, { bold: true, color: k.accent })
      text(k, state.page, ln, MX + (opts.indent ?? 0), state.y, size, { bold: opts.bold, color: opts.color })
      state.y -= lead
    }
  }
  const bulletList = (state: { page: PDFPage; y: number }, t: string, items: string[], size = 14, indent = 16) => {
    for (const it of items) { flow(state, t, wrap(k, it, size, BW - indent), size, { indent, bullet: true }); state.y -= 4 }
  }

  // Horizontal bars with exact labels (net proceeds, comp prices).
  const bars = (page: PDFPage, x: number, top: number, width: number, rows: Array<{ label: string; value: number; highlight?: boolean }>, ref?: { label: string; value: number } | null) => {
    const max = Math.max(...rows.map((r) => r.value), ref?.value ?? 0, 1)
    const labelW = Math.min(170, width * 0.32)
    const track = width - labelW - 90
    const rowH = Math.min(30, (top - FOOT - 20) / Math.max(rows.length, 1))
    const pageNo = pages.length
    const labels: Array<{ x: number; y: number; w: number; h: number }> = []
    rows.forEach((r, i) => {
      const yy = top - (i + 1) * rowH
      text(k, page, fit(k, r.label, 11, labelW - 8), x, yy + rowH * 0.3, 11)
      const bw = Math.max(2, (Math.max(r.value, 0) / max) * track)
      page.drawRectangle({ x: x + labelW, y: yy + rowH * 0.18, width: bw, height: rowH * 0.6, color: r.highlight ? k.accent : rgb(0.55, 0.6, 0.68) })
      const v = money(r.value), vx = x + labelW + bw + 6, vy = yy + rowH * 0.3
      text(k, page, v, vx, vy, 11, { bold: true })
      const box = { x: vx, y: vy - 11 * 0.22, w: widthOf(k, v, 11), h: 11 * 0.97 }
      labels.push(box)
      k.geometry.push({ page: pageNo, role: "bar_value_label", ...box, text: v })
    })
    if (ref) {
      // THE TARGET MARKER never strikes a value label: the line is drawn in segments that break (2 pt clear) around every label
      // whose box spans the marker's x.
      const rx = x + labelW + (ref.value / max) * track, mw = 1.4
      const y0 = top - rows.length * rowH, y1 = top
      const gaps = labels.filter((b) => rx + mw >= b.x - 2 && rx <= b.x + b.w + 2).map((b) => [b.y - 2, b.y + b.h + 2] as [number, number]).sort((a, b) => a[0] - b[0])
      let from = y0
      for (const [g0, g1] of [...gaps, [y1, y1] as [number, number]]) {
        const to = Math.min(g0, y1)
        if (to - from > 0.5) {
          page.drawRectangle({ x: rx, y: from, width: mw, height: to - from, color: INK })
          k.geometry.push({ page: pageNo, role: "target_marker", x: rx, y: from, w: mw, h: to - from })
        }
        from = Math.max(from, g1)
      }
      text(k, page, `${ref.label} ${money(ref.value)}`, Math.min(rx + 4, x + width - 160), top + 4, 10, { color: MUTE })
    }
  }

  for (const s of input.slides) {
    const st = slidePage(s.title, false, s.layout === "title")
    toc.push({ title: printableText(s.title), page: pages.length })
    switch (s.layout) {
      case "title": {
        let y = st.y
        if (s.subtitle) for (const ln of wrap(k, s.subtitle, 16, BW)) { text(k, st.page, ln, MX, y, 16, { color: MUTE }); y -= 22 }
        if (s.subtitle) y -= 4
        // The address is not printed twice when the title already is (or contains) it.
        const sameAsTitle = !!s.address && (norm(s.address) === norm(s.title) || norm(s.title).includes(norm(s.address)))
        if (s.address && !sameAsTitle) { for (const ln of wrap(k, s.address, 15, BW)) { text(k, st.page, ln, MX, y, 15, { bold: true }); y -= 20 } y -= 6 }
        if (input.audienceLine) { text(k, st.page, fit(k, input.audienceLine, 13, BW), MX, y, 13); y -= 20 }
        const appt = appointmentText(input.appointmentLabel)
        text(k, st.page, fit(k, `Prepared ${input.preparedDateLabel}${appt ? `  ·  ${appt}` : ""}`, 12, BW), MX, y, 12, { color: MUTE })
        y -= 28
        let textW = BW
        if (s.image) {
          const img = await embedImage(k, s.image)
          const iw = BW * 0.38, ih = Math.min((img.height / img.width) * iw, y - FOOT - 20)
          st.page.drawImage(img, { x: MX + BW - iw, y: y - ih, width: iw, height: ih })
          const credit = creditOf(s.image)
          credits.push(credit)
          text(k, st.page, fit(k, credit, 8, iw), MX + BW - iw, y - ih - 11, 8, { color: MUTE })
          textW = BW - iw - 24
        }
        if (s.facts?.length) {
          const cell = Math.min(150, textW / s.facts.length)
          s.facts.forEach((f, i) => {
            st.page.drawRectangle({ x: MX + i * cell, y: y - 44, width: cell - 10, height: 48, borderColor: k.accent, borderWidth: 1 })
            text(k, st.page, fit(k, f.label.toUpperCase(), 8.5, cell - 22), MX + i * cell + 8, y - 12, 8.5, { color: MUTE, bold: true })
            text(k, st.page, fit(k, f.value, 15, cell - 22), MX + i * cell + 8, y - 33, 15, { bold: true })
          })
          y -= 64
        }
        const state = { page: st.page, y }
        if (s.description) flow(state, s.title, wrap(k, s.description, 12.5, textW), 12.5)
        if (s.sourceNote) { state.y -= 6; flow(state, s.title, wrap(k, `Property facts: ${s.sourceNote}`, 9.5, textW), 9.5, { color: MUTE }) }
        break
      }
      case "value-range": {
        const gap = 16, cw = (BW - gap * 2) / 3, ch = 80
        const cards: Array<[string, number, string]> = [["Conservative", s.low, "Fastest path to contract"], ["Target", s.mid, "Recommended position"], ["Aspirational", s.high, "Premium positioning"]]
        cards.forEach(([label, v, note], i) => {
          const x = MX + i * (cw + gap)
          st.page.drawRectangle({ x, y: st.y - ch, width: cw, height: ch, borderColor: k.accent, borderWidth: 1.4 })
          text(k, st.page, label.toUpperCase(), x + 12, st.y - 20, 9.5, { bold: true, color: MUTE })
          text(k, st.page, money(v), x + 12, st.y - 46, 22, { bold: true, color: k.accent })
          text(k, st.page, note, x + 12, st.y - 66, 9.5, { color: MUTE })
        })
        let y = st.y - ch - 34
        // THE RANGE CHART: a track from low to high, the target marked — every label the exact figure.
        const tx = MX + 60, tw = BW - 120
        st.page.drawRectangle({ x: tx, y, width: tw, height: 10, color: FAINT })
        const span = Math.max(s.high - s.low, 1)
        const mx = tx + ((s.mid - s.low) / span) * tw
        st.page.drawRectangle({ x: tx, y, width: Math.max(mx - tx, 1), height: 10, color: k.accent })
        st.page.drawRectangle({ x: mx - 1.5, y: y - 6, width: 3, height: 22, color: INK })
        text(k, st.page, money(s.low), tx, y - 18, 10.5, { bold: true })
        text(k, st.page, money(s.high), tx + tw - widthOf(k, money(s.high), 10.5), y - 18, 10.5, { bold: true })
        text(k, st.page, `Target ${money(s.mid)}`, Math.min(Math.max(mx - 40, tx), tx + tw - 120), y + 20, 10.5, { bold: true })
        y -= 44
        const state = { page: st.page, y }
        if (s.confidencePct != null && Number.isFinite(s.confidencePct)) flow(state, s.title, [`Model confidence: ${Math.round(s.confidencePct)}%`], 11, { color: MUTE })
        for (const p of String(s.narrative ?? "").split(/\n{2,}/).map((x) => x.trim()).filter(Boolean)) { flow(state, s.title, wrap(k, p, 12, BW), 12); state.y -= 6 }
        break
      }
      case "net-sheet": {
        // A commission NOT ON FILE reads "not on file" (never "-$0"), and the proceeds SAY they exclude it — in the column header,
        // under the table and in the chart caption. A labelled figure prints its basis label under the amount, as given.
        const missing = s.rows.some((r) => r.commission == null || !Number.isFinite(Number(r.commission)))
        // WAVE 158 (158F): a missing input is "not provided" (never $0) and the total is "before" what is missing — the qualifier the
        // typed result carries (lib/offers/net-sheet-calc.ts sellerProceedsLabel) prints under the table and on the chart caption.
        const partialLabel = s.rows.map((r) => printableText(r.proceedsLabel ?? "").trim()).find(Boolean) ?? ""
        const cols = ["Scenario", "List price", "Est. commission", "Est. closing costs", missing || partialLabel ? "Est. proceeds*" : "Est. net proceeds"]
        const cw = BW / cols.length
        let y = st.y
        st.page.drawRectangle({ x: MX, y: y - 6, width: BW, height: 22, color: FAINT })
        cols.forEach((c, i) => { const w = widthOf(k, c, 11); text(k, st.page, c, i === 0 ? MX + 8 : MX + cw * (i + 1) - 8 - w, y, 11, { bold: true }) })
        y -= 26
        for (const r of s.rows) {
          const notOnFile = r.commission == null || !Number.isFinite(Number(r.commission))
          // the row's own basis label, printed as given — unless it only repeats the cell's "not on file"
          const basisRaw = printableText(r.commissionBasis ?? "").trim()
          // A stored commission with NO basis is labelled with the shared wording — never an unlabelled deduction.
          const basis = notOnFile ? (norm(basisRaw) === "not on file" ? "" : basisRaw) : (basisRaw || COMMISSION_NOT_ON_FILE)
          const notProvided = (n: number | null | undefined) => (n == null || !Number.isFinite(Number(n)) ? "not provided" : deduction(n))
          const cells = [r.label, money(r.listPrice), deduction(r.commission), notProvided(r.closingCosts), money(r.proceeds)]
          cells.forEach((c, i) => { const w = widthOf(k, c, 12); text(k, st.page, c, i === 0 ? MX + 8 : MX + cw * (i + 1) - 8 - w, y, 12, { bold: i === 4, color: i === 2 && cells[2] === "not on file" ? MUTE : INK }) })
          const rowH = basis ? 36 : 26
          if (basis) { const b = fit(k, basis, 8.5, cw - 12); text(k, st.page, b, MX + cw * 3 - 8 - widthOf(k, b, 8.5), y - 12, 8.5, { color: MUTE }) }
          st.page.drawRectangle({ x: MX, y: y - 8 - (rowH - 26), width: BW, height: 0.6, color: FAINT })
          y -= rowH
        }
        if (partialLabel) { for (const ln of wrap(k, `* ${partialLabel}`, 10, BW)) { text(k, st.page, ln, MX, y - 2, 10, { color: MUTE }); y -= 13 } y -= 3 }
        else if (missing) { text(k, st.page, "* Where commission is not on file, the net proceeds exclude commission — they are shown before any commission.", MX, y - 2, 10, { color: MUTE }); y -= 16 }
        y -= 14
        // One chart never mixes rows with and without commission: a mixed set is not charted (the table above says each row's basis).
        const mixed = s.rows.some((r) => r.commission == null) && s.rows.some((r) => r.commission != null)
        text(k, st.page, mixed ? "Proceeds are not charted: the options do not share one commission basis" : partialLabel ? "Estimated proceeds BEFORE the inputs not yet provided (see * above)" : missing ? "Estimated net proceeds by scenario (excludes commission where it is not on file)" : "Estimated net proceeds by scenario", MX, y, 11, { bold: true, color: MUTE })
        if (!mixed) bars(st.page, MX, y - 8, BW, s.rows.map((r) => ({ label: r.label, value: r.proceeds, highlight: /target/i.test(r.label) })))
        break
      }
      case "comps": {
        const cols = ["Address", "Sold", "Price", "Beds/Baths", "Sq ft", "$ / sq ft"]
        const widths = [0.36, 0.13, 0.15, 0.12, 0.11, 0.13].map((f) => f * BW)
        let y = st.y
        const xs: number[] = []; widths.reduce((acc, w) => { xs.push(acc); return acc + w }, MX)
        st.page.drawRectangle({ x: MX, y: y - 6, width: BW, height: 20, color: FAINT })
        cols.forEach((c, i) => text(k, st.page, c, xs[i] + 6, y, 10, { bold: true }))
        y -= 22
        for (const c of s.comps) {
          const ppsf = c.sqft ? `$${Math.round(c.soldPrice / c.sqft).toLocaleString("en-US")}` : "—"
          const cells = [c.address, c.soldDate, money(c.soldPrice), [c.beds ?? "—", c.baths ?? "—"].join("/"), c.sqft ? Math.round(c.sqft).toLocaleString("en-US") : "—", ppsf]
          cells.forEach((v, i) => text(k, st.page, fit(k, String(v), 10, widths[i] - 10), xs[i] + 6, y, 10))
          y -= 18
          if (y < H * 0.42) break
        }
        const sources = [...new Set(s.comps.map((c) => printableText(c.source)))].join("; ")
        text(k, st.page, fit(k, `Source: ${sources}`, 8.5, BW), MX, y - 2, 8.5, { color: MUTE })
        bars(st.page, MX, y - 18, BW, s.comps.map((c) => ({ label: c.address, value: c.soldPrice })), s.subjectValue != null ? { label: "Subject target", value: s.subjectValue } : null)
        break
      }
      case "marketing": {
        const state = { page: st.page, y: st.y }
        for (const g of s.groups.filter((x) => x.items.some((i) => printableText(i).trim()))) {
          // KEEP WITH NEXT: the heading plus its first two items (or all, if fewer) must fit, else the group starts on the next slide.
          const keep = g.items.slice(0, 2).reduce((h, it) => h + wrap(k, it, 12.5, BW - 16).length * 12.5 * 1.4 + 4, 13 * 1.4)
          if (state.y - keep < FOOT + 14) Object.assign(state, slidePage(s.title, true))
          flow(state, s.title, [g.heading], 13, { bold: true, color: k.accent })
          bulletList(state, s.title, g.items, 12.5)
          state.y -= 4
        }
        break
      }
      case "timeline": {
        const n = Math.max(s.steps.length, 1)
        const step = BW / n
        const y = st.y - 60
        st.page.drawRectangle({ x: MX, y: y + 4, width: BW, height: 3, color: FAINT })
        s.steps.forEach((p, i) => {
          const x = MX + i * step
          st.page.drawRectangle({ x: x + 2, y: y - 2, width: 14, height: 14, color: k.accent })
          text(k, st.page, fit(k, p.when, 12, step - 10), x, y + 24, 12, { bold: true })
          wrap(k, p.label, 11, step - 12).slice(0, 4).forEach((ln, j) => text(k, st.page, ln, x, y - 22 - j * 15, 11))
        })
        break
      }
      case "next-steps": {
        const state = { page: st.page, y: st.y }
        bulletList(state, s.title, s.items, 13)
        if (s.note) { state.y -= 8; flow(state, s.title, wrap(k, s.note, 12, BW), 12, { color: MUTE }) }
        break
      }
      case "content": {
        const state = { page: st.page, y: st.y }
        for (const p of s.paragraphs ?? []) { flow(state, s.title, wrap(k, p, 13, BW), 13); state.y -= 8 }
        bulletList(state, s.title, s.bullets ?? [], 14)
        break
      }
      case "agent": {
        let y = st.y
        const lines = [input.brand.agentName, input.brand.brokerageName, input.brand.licenseLine, input.brand.agentPhone, input.brand.agentEmail].filter((x): x is string => !!x)
        // THE NAMES RULE: each line wraps inside its column; nothing is ellipsized.
        lines.forEach((ln, i) => { for (const w of wrap(k, ln, i === 0 ? 22 : 15, BW * 0.6)) { text(k, st.page, w, MX, y, i === 0 ? 22 : 15, { bold: i === 0 }); y -= i === 0 ? 28 : 20 } y -= i === 0 ? 6 : 4 })
        if (s.qr?.scanUrl) {
          const side = Math.min(170, H - TOP - FOOT - 90)
          drawQr(k, st.page, s.qr.scanUrl, MX + BW - side, st.y - side, side)
          text(k, st.page, fit(k, s.qr.caption, 10, side + 60), MX + BW - side, st.y - side - 16, 10)
          const u = fit(k, s.qr.scanUrl, 8, side + 60)
          text(k, st.page, u, MX + BW - side, st.y - side - 30, 8, { color: MUTE })
        }
        break
      }
    }
  }

  // Closing disclaimer page.
  const disclaimers = [...(input.disclaimers ?? [])]
  if (input.slides.some((s) => s.layout === "value-range" || s.layout === "comps")) disclaimers.unshift(CMA_DISCLAIMER)
  if (input.slides.some((s) => s.layout === "net-sheet")) disclaimers.push(NET_SHEET_DISCLAIMER)
  if (input.brand.showEhoMark !== false && !disclaimers.some((d) => norm(d).startsWith("equal housing opportunity"))) disclaimers.push("Equal Housing Opportunity.")
  const dst = slidePage("Disclosures")
  toc.push({ title: "Disclosures", page: pages.length })
  for (const d of disclaimers) { flow(dst, "Disclosures", wrap(k, d, 11, BW), 11, { color: INK }); dst.y -= 10 }

  // Footer on every slide: presenter identity, the known date, n / N.
  const attribution = attributionLine(input.brand)
  pages.forEach((p, i) => {
    const right = `Prepared ${input.preparedDateLabel}  ·  ${i + 1} / ${pages.length}`
    const rw = widthOf(k, right, 9)
    p.drawRectangle({ x: MX, y: FOOT - 8, width: BW, height: 0.6, color: FAINT })
    const lines = attribution ? footerLines(k, input.brand, 9, BW - rw - 16) : []
    const top = lines.length > 1 ? FOOT - 19 : FOOT - 22
    text(k, p, right, MX + BW - rw, top, 9, { color: MUTE })
    lines.forEach((ln, j) => text(k, p, ln, MX, top - j * 11, 9, { color: MUTE }))
  })

  return finish(k, {
    title: input.title, author: [input.brand.agentName, input.brand.brokerageName].filter(Boolean).join(" · "), subject: input.audienceLine ?? "",
    keywords: ["presentation", input.pageSize], createdAt: input.createdAt ?? null,
  }, { name: input.pageSize, width: W, height: H }, toc, credits)
}

// ═══ THE PRINT PIECES (wave 159, lane 159D — OC-30: the seller's box kit) ═══════════════════════════════════════════════════
//
// The owner's box kit is seven printed pieces — a letter-size presentation and questionnaire, a half-letter booklet, a tri-fold
// brochure, a box lid, a postcard and a yard sign. None of them is a slide or a book, so this is the THIRD entry point of the same
// engine (same embedded face, same vector QR, same footer rule that never cuts a license), not a second renderer.
//
// THE HIERARCHY the owner's reference pages use (ref-pre-listing-presentation.pdf, ref-seller-discovery.pdf, ref-home-description-
// booklet.pdf, ref-box-lid-…pdf, trifold-reference.webp — ONE subscriber's brand, never copied): a cover with the brand's mark,
// the title, a subtitle in the accent color and a band naming the agent; then one idea per page — a small capitalised SECTION
// label, a heading, a one-line subheading, and three to six cards with a colored rule at their left; a footer with the imprint and
// the page number. Every color, the logo, every name, number and line of text is an INPUT (the tenant's brand kit and the
// seller's own facts) — this module holds no tenant's words, colors or pictures.
//
// PURE like the rest of the file: no database, no network, no clock. A panel or face whose content does not fit is REFUSED with
// the reason — a printed piece never loses a line silently.

export const PRINT_PIECE_SIZES = {
  letter: { width: 612, height: 792, label: "US Letter 8.5×11 in" },
  half_letter: { width: 396, height: 612, label: "Half-letter booklet 5.5×8.5 in" },
  trifold_letter: { width: 792, height: 612, label: "Tri-fold brochure on US Letter landscape (three panels a side)" },
  box_lid_12x9: { width: 864, height: 648, label: "Box lid 12×9 in" },
  postcard_6x9: { width: 648, height: 432, label: "Postcard 6×9 in" },
  sign_24x18: { width: 1728, height: 1296, label: "Yard sign 24×18 in" },
} as const
export type PrintPieceSize = keyof typeof PRINT_PIECE_SIZES
export function isPrintPieceSize(v: unknown): v is PrintPieceSize { return typeof v === "string" && Object.prototype.hasOwnProperty.call(PRINT_PIECE_SIZES, v) }

/** One block of a print page. `fields` with a null value prints a write-in line labelled "to confirm together" — never a made-up answer. */
export type PrintBlock =
  | { kind: "cards"; items: Array<{ title: string; text: string }> }
  | { kind: "fields"; items: Array<{ label: string; value: string | null }> }
  | { kind: "facts"; items: Array<{ label: string; value: string }> }
  | { kind: "paragraphs"; items: string[] }
  | { kind: "table"; header: string[]; rows: string[][]; note?: string | null }
  | { kind: "checklist"; items: string[] }
  /** sideInches: the printed size the code was minted for (qr-contract qrPlacementFit) — drawn at that size, never smaller. */
  | { kind: "qr"; scanUrl: string; caption: string; sideInches?: number | null }

export interface PrintPiecePage {
  eyebrow?: string | null; heading: string; subheading?: string | null; blocks: PrintBlock[]
  /** Panels and faces: print the brand's own mark (its logo, else the brokerage name) above the heading. */
  mark?: boolean
}

export interface PrintPieceInput {
  title: string
  brand: ClientPdfBrand
  size: PrintPieceSize
  /** pages: a cover + flowing pages (presentation, questionnaire, booklet) · panels: three panels a side (tri-fold) · faces: one
   *  face per page, nothing flows (lid, postcard, sign). */
  layout: "pages" | "panels" | "faces"
  /** `pages` only. "sections" (round QZ, lane QU — a booklet that read one short section a page, most of each sheet blank): a
   *  section follows the one before it on the SAME page, under a divider, when the whole section fits below it (a section taller
   *  than a page follows when its heading and first two items fit); otherwise it starts a new page. Absent = one section a page
   *  (a questionnaire's "one topic a page", where the seller writes on the sheet). */
  flow?: "sections" | null
  cover?: { title: string; subtitle?: string | null; preparedFor?: string | null; address?: string | null; band?: string | null } | null
  pages: PrintPiecePage[]
  disclaimers: string[]
  /** A label carried on every page, top right (e.g. "PREVIEW — NOT YET LISTED"). */
  banner?: string | null
  createdAt?: Date | null
  /** A piece that goes to the PRINT VENDOR (wave 159 round Y follow-up): the sheet is the trim plus a 0.125 in bleed on every side
   *  (MediaBox / CropBox / BleedBox), the TrimBox is the finished size, background art that touches a trim edge runs on into the
   *  bleed, and every word stays inside the 0.125 in safe zone within the trim. Absent = a screen or office-printer PDF, page = trim. */
  bleed?: boolean
  /** With `bleed`: also draw the PRINTER'S MARKS (crop marks, and fold marks at each sheet's own creases) in a 0.5 in slug around
   *  the bleed — the sheet the vendor trims and folds from (drawPrintMarks below). Absent = no marks, MediaBox = BleedBox. */
  marks?: boolean
}

/** 0.125 in — the print vendor's bleed, and the safe zone inside the trim that no word crosses. */
const PRINT_BLEED_PT = 0.125 * 72

/** Move every annotation (the QR's link) by the same offset as the page's content (pdf-lib's translateContent moves only the
 *  content streams). */
function shiftAnnotations(page: PDFPage, dx: number, dy: number): void {
  const annots = page.node.Annots()
  for (let i = 0; annots && i < annots.size(); i++) {
    const a = annots.lookup(i, PDFDict)
    const r = a.lookupMaybe(PDFName.of("Rect"), PDFArray)
    if (!r) continue
    const b = r.asRectangle()
    a.set(PDFName.of("Rect"), page.doc.context.obj([b.x + dx, b.y + dy, b.x + b.width + dx, b.y + b.height + dy]))
  }
}

type PrintUnit = { h: number; draw: (p: PDFPage, x: number, top: number) => void }

async function embedLogo(doc: PDFDocument, bytes: Uint8Array | null | undefined) {
  if (!bytes?.length) return null
  try { return bytes[0] === 0x89 && bytes[1] === 0x50 ? await doc.embedPng(bytes) : await doc.embedJpg(bytes) } catch { return null }
}

/**
 * renderPrintPiecePdf — one printed box-kit piece. Throws ArtifactRenderRefused for an unknown size, an empty piece, or a panel /
 * face whose content does not fit (the caller shortens it; nothing is cut here).
 * @returns bytes, pageCount, sha256, byteSize, toc (each page heading and its page), fontsEmbedded
 */
export async function renderPrintPiecePdf(input: PrintPieceInput, opts: { font?: Uint8Array | null } = {}): Promise<RenderedArtifactPdf> {
  if (!isPrintPieceSize(input.size)) throw new ArtifactRenderRefused(`Unknown print size '${String(input.size)}'.`)
  if (!input.pages.length) throw new ArtifactRenderRefused("A printed piece needs at least one page of content.")
  const { width: W, height: H } = PRINT_PIECE_SIZES[input.size]
  const doc = await PDFDocument.create({ updateMetadata: false })
  const k = await makeKit(doc, input.brand.primaryColor, opts.font)
  const second = input.brand.accentColor ? hexToRgb(input.brand.accentColor) : k.accent
  const logo = await embedLogo(doc, input.brand.logo)
  const pages: PDFPage[] = []
  const toc: Array<{ title: string; page: number }> = []
  const s = input.layout === "faces" ? W / 648 : input.layout === "panels" ? 0.86 : W < 500 ? 0.86 : 1
  // THE BLEED: art is drawn in trim coordinates; a filled band that touches a trim edge is drawn on past it by the bleed, and the
  // finished pages are shifted onto the larger sheet at the end (so no layout below changes and no word moves toward an edge).
  const B = input.bleed ? PRINT_BLEED_PT : 0
  const edge = <T extends { x: number; y: number; width: number; height: number }>(o: T): T => {
    if (!B) return o
    let { x, y, width, height } = o
    if (x <= 0.5) { width += x + B; x = -B }
    if (y <= 0.5) { height += y + B; y = -B }
    if (x + width >= W - 0.5) width = W + B - x
    if (y + height >= H - 0.5) height = H + B - y
    return { ...o, x, y, width, height }
  }

  // ── units: every block becomes measured, drawable units (a page may break BETWEEN units, never inside one) ──
  const unitsOf = (b: PrintBlock, cw: number): PrintUnit[] => {
    const out: PrintUnit[] = []
    const lines = (t: string, size: number, w: number) => wrap(k, t, size, w)
    switch (b.kind) {
      case "cards":
        for (const it of b.items) {
          const tl = lines(it.title, 11 * s, cw - 14 * s), bl = lines(it.text, 9.5 * s, cw - 14 * s)
          const h = tl.length * 13.5 * s + bl.length * 12.5 * s + 16 * s
          out.push({ h, draw: (p, x, top) => {
            p.drawRectangle({ x, y: top - h + 12 * s, width: 2.6 * s, height: h - 12 * s, color: second })
            let y = top - 11 * s
            for (const ln of tl) { text(k, p, ln, x + 12 * s, y, 11 * s, { bold: true, color: k.accent }); y -= 13.5 * s }
            for (const ln of bl) { text(k, p, ln, x + 12 * s, y, 9.5 * s); y -= 12.5 * s }
          } })
        }
        break
      case "fields":
        for (const it of b.items) {
          const vl = it.value ? lines(it.value, 10 * s, cw - 4 * s) : []
          const h = 13 * s + Math.max(1, vl.length) * 13 * s + 12 * s
          out.push({ h, draw: (p, x, top) => {
            text(k, p, it.label, x, top - 10 * s, 9.5 * s, { bold: true, color: k.accent })
            let y = top - 25 * s
            if (vl.length) for (const ln of vl) { text(k, p, ln, x + 2 * s, y, 10 * s); y -= 13 * s }
            else {
              p.drawRectangle({ x, y: y - 3 * s, width: cw * 0.8, height: 0.6, color: MUTE })
              text(k, p, "To confirm together", x + cw * 0.8 - widthOf(k, "To confirm together", 7.5 * s), y + 2 * s, 7.5 * s, { color: MUTE })
            }
          } })
        }
        break
      case "facts":
        for (const it of b.items) {
          const lw = cw * 0.38, vl = lines(it.value, 10 * s, cw - lw - 6 * s), ll = lines(it.label, 9.5 * s, lw - 6 * s)
          const h = Math.max(vl.length * 13 * s, ll.length * 12.5 * s) + 12 * s
          out.push({ h, draw: (p, x, top) => {
            let y = top - 11 * s
            for (const ln of ll) { text(k, p, ln, x, y, 9.5 * s, { bold: true, color: k.accent }); y -= 12.5 * s }
            y = top - 11 * s
            for (const ln of vl) { text(k, p, ln, x + lw, y, 10 * s); y -= 13 * s }
            p.drawRectangle({ x, y: top - h + 2 * s, width: cw, height: 0.7, color: second })
          } })
        }
        break
      case "paragraphs":
        for (const t of b.items) {
          const pl = lines(t, 10.5 * s, cw)
          const h = pl.length * 14.5 * s + 6 * s
          out.push({ h, draw: (p, x, top) => { let y = top - 11 * s; for (const ln of pl) { text(k, p, ln, x, y, 10.5 * s); y -= 14.5 * s } } })
        }
        break
      case "checklist":
        for (const t of b.items) {
          const pl = lines(t, 10 * s, cw - 16 * s)
          const h = pl.length * 13.5 * s + 7 * s
          out.push({ h, draw: (p, x, top) => {
            p.drawRectangle({ x, y: top - 12 * s, width: 8 * s, height: 8 * s, borderColor: k.accent, borderWidth: 0.8, color: WHITE })
            let y = top - 11 * s
            for (const ln of pl) { text(k, p, ln, x + 16 * s, y, 10 * s); y -= 13.5 * s }
          } })
        }
        break
      case "table": {
        const n = Math.max(1, b.header.length)
        // Column widths follow what each column holds (the square root of its widest cell, never under 14% of the line) — a
        // statute citation gets the room, a two-word "who pays" does not (inspected 2026-12-07: a fixed 42% first column left
        // the source column a few words wide and the closing-cost page ran over).
        const natural = Array.from({ length: n }, (_, i) => Math.sqrt(Math.max(30 * s, ...[b.header, ...b.rows].map((r) => widthOf(k, printableText(String(r[i] ?? "")), 9 * s)))))
        const raw = natural.map((w) => Math.max(0.14 * cw, (cw * w) / natural.reduce((a, x) => a + x, 0)))
        const widths = raw.map((w) => (w * cw) / raw.reduce((a, x) => a + x, 0))
        const colX = (i: number) => widths.slice(0, i).reduce((a, x) => a + x, 0)
        const colW = (i: number) => widths[i] - 6 * s
        // Every cell WRAPS inside its column (wave 159, 159D: an ellipsized cell hid who pays a cost and where its figure came
        // from — the very words the seller reads the table for). The row is as tall as its tallest cell.
        const row = (cells: string[], bold: boolean): PrintUnit => {
          const cl = cells.slice(0, n).map((c, i) => { const w = lines(c, 9 * s, colW(i)); return w.length ? w : [""] })
          const h = Math.max(...cl.map((w) => w.length)) * 11 * s + 5 * s
          return { h, draw: (p, x, top) => {
            cl.forEach((w, i) => w.forEach((ln, j) => text(k, p, ln, x + colX(i), top - 11 * s - j * 11 * s, 9 * s, { bold, color: bold ? k.accent : INK })))
            p.drawRectangle({ x, y: top - h + 1 * s, width: cw, height: 0.5, color: bold ? second : FAINT })
          } }
        }
        out.push(row(b.header, true))
        for (const r of b.rows) out.push(row(r, false))
        if (b.note) { const nl = lines(b.note, 8 * s, cw); out.push({ h: nl.length * 10.5 * s + 6 * s, draw: (p, x, top) => { let y = top - 10 * s; for (const ln of nl) { text(k, p, ln, x, y, 8 * s, { color: MUTE }); y -= 10.5 * s } } }) }
        break
      }
      case "qr": {
        const side = b.sideInches ? b.sideInches * 72 : Math.min(cw * 0.42, 1.3 * 72 * s)
        if (side > cw) throw new ArtifactRenderRefused(`The QR code was minted for ${b.sideInches} in and does not fit this column — it is never printed smaller than minted.`)
        const beside = cw - side - 12 * s >= 110 * s
        const cl = lines(b.caption, 10 * s, beside ? cw - side - 12 * s : cw)
        const h = (beside ? Math.max(side, cl.length * 13.5 * s) : side + 8 * s + cl.length * 13.5 * s) + 8 * s
        out.push({ h, draw: (p, x, top) => {
          drawQr(k, p, b.scanUrl, x, top - side, side)
          let y = beside ? top - 14 * s : top - side - 18 * s
          const cx = beside ? x + side + 12 * s : x
          for (const ln of cl) { text(k, p, ln, cx, y, 10 * s, { bold: true }); y -= 13.5 * s }
        } })
        break
      }
    }
    return out
  }

  const headOf = (pg: PrintPiecePage, cw: number, big: boolean): PrintUnit => {
    const hs = (big ? 30 : input.layout === "panels" ? 17 : 22) * s
    const hl = wrap(k, pg.heading, hs, cw)
    const sl = pg.subheading ? wrap(k, pg.subheading, (big ? 14 : 10.5) * s, cw) : []
    const eb = pg.eyebrow ? printableText(pg.eyebrow).toUpperCase() : ""
    const h = (eb ? 16 * s : 0) + hl.length * hs * 1.18 + sl.length * (big ? 18 : 14) * s + 16 * s
    return { h, draw: (p, x, top) => {
      let y = top
      if (eb) { p.drawRectangle({ x, y: y - 3 * s, width: 26 * s, height: 2.2 * s, color: second }); text(k, p, eb, x, y - 13 * s, 8 * s, { bold: true, color: k.accent }); y -= 16 * s }
      for (const ln of hl) { y -= hs; text(k, p, ln, x, y + hs * 0.18, hs, { color: k.accent }); y -= hs * 0.18 }
      for (const ln of sl) { y -= (big ? 18 : 14) * s; text(k, p, ln, x, y + 3 * s, (big ? 14 : 10.5) * s, { color: second }) }
    } }
  }

  const bannerOn = (p: PDFPage, x: number, top: number, right: number) => {
    if (!input.banner) return
    const t = printableText(input.banner).toUpperCase(), sz = 8 * s, w = widthOf(k, t, sz) + 12 * s
    p.drawRectangle({ x: right - w, y: top - 14 * s, width: w, height: 14 * s, color: second })
    text(k, p, t, right - w + 6 * s, top - 10 * s, sz, { bold: true, color: WHITE })
    void x
  }
  const ehoWanted = input.brand.showEhoMark !== false && !input.disclaimers.some((d) => norm(d).startsWith("equal housing opportunity"))
  const disclaimers = [...input.disclaimers, ...(ehoWanted ? ["Equal Housing Opportunity."] : [])]

  if (input.layout === "pages") {
    const MX = W < 500 ? 34 : 54, TOP = H - (W < 500 ? 40 : 50), FOOT = W < 500 ? 46 : 54, CW = W - MX * 2
    if (input.cover) {
      const c = input.cover
      const p = doc.addPage([W, H]); pages.push(p); toc.push({ title: printableText(c.title), page: 1 })
      let y = H - 44 * s
      if (logo) { const lh = 54 * s, lw = Math.min(CW * 0.6, (logo.width / logo.height) * lh); p.drawImage(logo, { x: (W - lw) / 2, y: y - lh, width: lw, height: lh }); y -= lh + 22 * s }
      else { const bn = fit(k, input.brand.brokerageName, 13 * s, CW); text(k, p, bn, (W - widthOf(k, bn, 13 * s)) / 2, y - 13 * s, 13 * s, { bold: true, color: k.accent }); y -= 40 * s }
      const ts = 30 * s, tl = wrap(k, c.title, ts, CW)
      for (const ln of tl) { y -= ts * 1.15; text(k, p, ln, MX, y, ts, { color: k.accent }) }
      p.drawRectangle({ x: MX, y: y - 14 * s, width: 60 * s, height: 2.4 * s, color: second }); y -= 30 * s
      for (const ln of c.subtitle ? wrap(k, c.subtitle, 13 * s, CW) : []) { text(k, p, ln, MX, y, 13 * s, { color: second }); y -= 17 * s }
      y -= 16 * s
      for (const [label, v] of [["Prepared for", c.preparedFor], ["Property", c.address]] as const) {
        if (!v) continue
        text(k, p, label.toUpperCase(), MX, y, 8 * s, { bold: true, color: MUTE }); y -= 15 * s
        for (const ln of wrap(k, v, 13 * s, CW)) { text(k, p, ln, MX, y, 13 * s); y -= 17 * s }
        y -= 8 * s
      }
      const bandH = 70 * s
      p.drawRectangle(edge({ x: 0, y: 0, width: W, height: bandH, color: k.accent }))
      p.drawRectangle(edge({ x: 0, y: bandH, width: W, height: 3 * s, color: second }))
      const bl = nameLines(k, [c.band ?? [input.brand.agentName, input.brand.tagline].filter(Boolean).join("  |  ")], 11 * s, CW)
      bl.slice(0, 3).forEach((ln, i) => text(k, p, ln, MX, bandH - 28 * s - i * 14 * s, 11 * s, { color: WHITE }))
      bannerOn(p, MX, H - 14 * s, W - MX)
    }
    const newPage = (pg: PrintPiecePage, cont: boolean): { p: PDFPage; y: number } => {
      const p = doc.addPage([W, H]); pages.push(p)
      p.drawRectangle(edge({ x: 0, y: H - 6 * s, width: W, height: 6 * s, color: k.accent }))
      bannerOn(p, MX, H - 12 * s, W - MX)
      const head = headOf(cont ? { ...pg, heading: `${pg.heading} (continued)`, subheading: null } : pg, CW, false)
      head.draw(p, MX, TOP)
      return { p, y: TOP - head.h }
    }
    let st: { p: PDFPage; y: number } | null = null
    // The gap a flowed section keeps above its heading, with a hairline divider in the middle of it.
    const GAP = 30 * s, BODY = TOP - FOOT - 12
    for (const pg of input.pages) {
      const units = pg.blocks.flatMap((b) => unitsOf(b, CW))
      const head = headOf(pg, CW, false)
      const whole = head.h + units.reduce((a, u) => a + u.h, 0)
      const need = whole <= BODY ? whole : head.h + units.slice(0, 2).reduce((a, u) => a + u.h, 0)
      if (input.flow === "sections" && st && st.y - GAP - need >= FOOT + 12) {
        st.p.drawRectangle({ x: MX, y: st.y - GAP / 2, width: CW, height: 0.6, color: FAINT })
        head.draw(st.p, MX, st.y - GAP)
        st.y -= GAP + head.h
      } else st = newPage(pg, false)
      toc.push({ title: printableText(pg.heading), page: pages.length })
      for (const u of units) {
        if (u.h > TOP - FOOT - 60 * s) throw new ArtifactRenderRefused(`"${pg.heading}": one item is taller than a page — shorten it.`)
        if (st.y - u.h < FOOT + 12) st = newPage(pg, true)
        u.draw(st.p, MX, st.y); st.y -= u.h
      }
    }
    if (disclaimers.length && st) {
      const dl = disclaimers.flatMap((d) => wrap(k, d, 8 * s, CW))
      const need = dl.length * 10.5 * s + 22 * s
      // Under the last page's content when it fits, else on a page of its own — never dropped.
      let p = st.p, y = st.y - 10 * s
      if (y - need < FOOT + 12) { p = doc.addPage([W, H]); pages.push(p); y = TOP }
      text(k, p, "Notes and disclosures", MX, y - 9 * s, 8.5 * s, { bold: true, color: MUTE }); y -= 22 * s
      for (const ln of dl) { text(k, p, ln, MX, y, 8 * s, { color: MUTE }); y -= 10.5 * s }
    }
    pages.forEach((p, i) => {
      if (input.cover && i === 0) return
      const right = `${i + 1} / ${pages.length}`, rw = widthOf(k, right, 8 * s)
      p.drawRectangle({ x: MX, y: FOOT - 10, width: CW, height: 0.6, color: second })
      const fl = footerLines(k, input.brand, 7.5 * s, CW - rw - 14)
      fl.forEach((ln, j) => text(k, p, ln, MX, FOOT - 22 - j * 10, 7.5 * s, { color: MUTE }))
      text(k, p, right, MX + CW - rw, FOOT - 22, 8 * s, { color: MUTE })
    })
  } else {
    // panels (three a side) and faces (one a page): nothing flows — a panel/face that does not fit is refused.
    const per = input.layout === "panels" ? 3 : 1
    // THE PRINTER'S REAL SHEET (round Z, lane ZT): a tri-fold on Letter is a ROLL fold — the tuck panel is 3.625 in and the other
    // two 3.6875 in, mirrored between the two sides (template-copy TRIFOLD_LETTER_SHEET, the one geometry the studio uses too).
    // Sheets alternate outside, inside. Any other panel size keeps equal thirds.
    const sideOf = (sheet: number): "outside" | "inside" => (sheet % 2 === 0 ? "outside" : "inside")
    const panelXs = (sheet: number): Array<{ x: number; w: number }> => {
      if (input.layout !== "panels") return [{ x: 0, w: W }]
      const ws = input.size === "trifold_letter" ? trifoldPanelWidthsPt(sideOf(sheet)) : [W / 3, W / 3, W / 3]
      return ws.map((w, i) => ({ x: ws.slice(0, i).reduce((a, b) => a + b, 0), w }))
    }
    const pw = Math.min(...panelXs(0).map((x) => x.w), ...panelXs(1).map((x) => x.w)), M = input.layout === "panels" ? 20 : Math.round(W * 0.06), CW = pw - M * 2
    const bandH = (input.layout === "panels" ? 22 : 34) * s
    // THE FINE PRINT NEVER CROSSES A FOLD (owner, 2026-12-11: "be sure that the fine print doesn't interfere with the dimension").
    // A face is one surface, so its imprint runs the face's width. A tri-fold sheet is THREE surfaces: an imprint set across the
    // sheet's width ran over both folds, so the license line broke across the crease onto three different faces of the folded
    // piece. On panels the imprint is wrapped to ONE panel's measure and set on the middle panel (the back of the folded piece on
    // the outside sheet), whole; the band under it stays sheet-wide art. The y2 guard reads every rendered tri-fold back and
    // refuses any word that crosses a fold.
    const fs = (input.layout === "panels" ? 7 : 8.5) * s
    const imprintX = (sheet: number) => (input.layout === "panels" ? panelXs(sheet)[1].x + M : M)
    const fl = footerLines(k, input.brand, fs, input.layout === "panels" ? CW : W - M * 2)
    const bandTop = bandH + fl.length * 9 * s + 2.4 * s
    const dl = disclaimers.flatMap((d) => wrap(k, d, 7 * s, CW))
    input.pages.forEach((pg, idx) => {
      if (idx % per === 0) {
        const p = doc.addPage([W, H]); pages.push(p)
        p.drawRectangle(edge({ x: 0, y: 0, width: W, height: bandH + fl.length * 9 * s, color: k.accent }))
        p.drawRectangle(edge({ x: 0, y: bandH + fl.length * 9 * s, width: W, height: 2.4 * s, color: second }))
        fl.forEach((ln, j) => text(k, p, ln, imprintX(pages.length - 1), bandH + (fl.length - 1 - j) * 9 * s - 4 * s, fs, { color: WHITE }))
        // (no hairline is printed on a crease: a fold drifts, and a line on it shows the drift — the fold marks sit in the slug,
        //  see drawPrintMarks below)
        bannerOn(p, M, H - 10 * s, W - M)
      }
      const p = pages[pages.length - 1]
      const x = panelXs(pages.length - 1)[idx % per].x + M
      const top = H - (input.layout === "faces" ? M * 0.9 : 30 * s) - (input.banner ? 12 * s : 0)
      const floor = bandH + fl.length * 9 * s + 12 * s + (idx === input.pages.length - 1 && dl.length ? dl.length * 9 * s + 6 * s : 0)
      let y = top
      if (pg.mark && logo) { const lh = (input.layout === "faces" ? 60 : 36) * s, lw = Math.min(CW * 0.7, (logo.width / logo.height) * lh); p.drawImage(logo, { x, y: y - lh, width: lw, height: lh }); y -= lh + 14 * s }
      else if (pg.mark) { const ms = (input.layout === "faces" ? 16 : 12) * s; for (const ln of nameLines(k, [input.brand.brokerageName], ms, CW)) { text(k, p, ln, x, y - ms, ms, { bold: true, color: k.accent }); y -= ms * 1.3 } y -= 10 * s }
      toc.push({ title: printableText(pg.heading), page: pages.length })
      const head = headOf(pg, CW, input.layout === "faces")
      const units = pg.blocks.flatMap((b) => unitsOf(b, CW))
      const need = head.h + units.reduce((a, u) => a + u.h, 0)
      if (y - need < floor) throw new ArtifactRenderRefused(`"${pg.heading}" does not fit on its ${input.layout === "panels" ? "panel" : "face"} — shorten it (nothing is cut when printing).`)
      head.draw(p, x, y); y -= head.h
      for (const u of units) { u.draw(p, x, y); y -= u.h }
      if (idx === input.pages.length - 1 && dl.length) {
        let dy = floor - 4 * s
        for (const ln of dl) { text(k, p, ln, x, dy, 7 * s, { color: MUTE }); dy -= 9 * s }
      }
    })
  }

  if (B) for (const p of pages) {
    p.translateContent(B, B)
    shiftAnnotations(p, B, B)
    p.setMediaBox(0, 0, W + 2 * B, H + 2 * B); p.setCropBox(0, 0, W + 2 * B, H + 2 * B); p.setBleedBox(0, 0, W + 2 * B, H + 2 * B)
    p.setTrimBox(B, B, W, H)
  }
  // the vendor's marks, asked for by the piece — only on a bleed sheet (a mark needs the bleed between it and the art)
  if (B && input.marks) drawPrintMarks(doc, input.size, k)

  return finish(k, {
    title: input.title, author: [input.brand.agentName, input.brand.brokerageName].filter(Boolean).join(" · "), subject: input.cover?.preparedFor ?? "",
    keywords: ["print_piece", input.size, input.layout], createdAt: input.createdAt ?? null,
  }, { name: input.size, width: W, height: H }, toc, [])
}

/** PURE — the creases of one sheet of a print piece, in points from the left trim (a tri-fold: the roll fold's, by side; the sheets
 *  alternate outside, inside). Any other piece: none. */
function printPieceFolds(size: string, sheetIndex: number): number[] {
  return size === "trifold_letter" ? trifoldFoldsPt(sheetIndex % 2 === 0 ? "outside" : "inside") : []
}

/** The tag every printer's mark sits under, so a reader (or a guard) can tell the marks from the artwork. */
const PRINT_MARKS_TAG = "VipPrintMarks"

/**
 * PRINTER'S MARKS (round Z, lane ZT) — drawn on a finished BLEED sheet for the print vendor when the piece asks for them
 * (PrintPieceInput.marks): the page grows a slug around its bleed (the MediaBox gains a negative origin, so nothing on the page
 * moves), and in that slug go crop marks at the four trim corners, starting just past the bleed so no mark prints into the art,
 * and a short dashed fold mark at each crease of THAT sheet, above and below it (a tri-fold's outside and inside creases differ).
 * Every mark is in registration color (all four inks) and sits inside one marked-content block tagged PRINT_MARKS_TAG; a
 * tri-fold's slug also carries the roll fold's spec for the press (from the one geometry, template-copy). The TrimBox and the
 * BleedBox are kept, so the imposition software still finds the trim. Without `marks` a bleed sheet stays MediaBox = BleedBox.
 */
function drawPrintMarks(doc: PDFDocument, size: string, k: Kit | null): void {
  const SLUG = 36, LEN = 18, LW = 0.25
  const reg = cmyk(1, 1, 1, 1)
  const label = size === "trifold_letter" ? TRIFOLD_LETTER_SHEET.specNote : null
  doc.getPages().forEach((p, i) => {
    const t = p.getTrimBox(), b = p.getBleedBox()
    const off = Math.max(0, t.x - b.x)
    const line = (x1: number, y1: number, x2: number, y2: number, dash?: number[]) => p.drawLine({ start: { x: x1, y: y1 }, end: { x: x2, y: y2 }, thickness: LW, color: reg, dashArray: dash })
    p.setMediaBox(b.x - SLUG, b.y - SLUG, b.width + 2 * SLUG, b.height + 2 * SLUG)
    p.setCropBox(b.x - SLUG, b.y - SLUG, b.width + 2 * SLUG, b.height + 2 * SLUG)
    p.setBleedBox(b.x, b.y, b.width, b.height)
    p.setTrimBox(t.x, t.y, t.width, t.height)
    p.pushOperators(beginMarkedContent(PRINT_MARKS_TAG))
    const g = off + 2 // the mark starts just past the bleed
    for (const [cx, sx] of [[t.x, -1], [t.x + t.width, 1]] as const) for (const [cy, sy] of [[t.y, -1], [t.y + t.height, 1]] as const) {
      line(cx + sx * g, cy, cx + sx * (g + LEN), cy) // horizontal, on the trim line
      line(cx, cy + sy * g, cx, cy + sy * (g + LEN)) // vertical, on the trim line
    }
    for (const f of printPieceFolds(size, i)) {
      const fx = t.x + f
      line(fx, t.y + t.height + g, fx, t.y + t.height + g + LEN, [3, 2])
      line(fx, t.y - g, fx, t.y - g - LEN, [3, 2])
    }
    if (k && label) text(k, p, printableText(`${label} · sheet ${i + 1}`), t.x + 2 * LEN + g, t.y - off - SLUG + 6, 6, { color: rgb(0, 0, 0) }) // below the marks, inside the slug
    p.pushOperators(endMarkedContent())
  })
}


// ─── Verification (the producer's evidence that the bytes are a real, whole PDF) ────────────────────────────────────────────

export interface PdfByteEvidence { ok: boolean; pageCount: number; sha256: string; byteSize: number; problems: string[] }

/** Re-open the bytes as a PDF and measure them. A render whose bytes do not open is NOT rendered — whatever any status says. */
export async function verifyPdfBytes(bytes: Uint8Array | null | undefined, expect?: { pageCount?: number; sha256?: string }): Promise<PdfByteEvidence> {
  const problems: string[] = []
  if (!bytes || bytes.length < 8) return { ok: false, pageCount: 0, sha256: "", byteSize: bytes?.length ?? 0, problems: ["no bytes"] }
  const sha256 = createHash("sha256").update(bytes).digest("hex")
  const head = String.fromCharCode(...bytes.slice(0, 5))
  if (head !== "%PDF-") problems.push("the bytes do not start with %PDF-")
  let pageCount = 0
  try {
    const d = await PDFDocument.load(bytes, { updateMetadata: false })
    pageCount = d.getPageCount()
  } catch (e) {
    problems.push(`the bytes do not open as a PDF: ${(e as Error)?.message ?? String(e)}`)
  }
  if (pageCount < 1) problems.push("no pages")
  if (expect?.pageCount != null && expect.pageCount !== pageCount) problems.push(`page count ${pageCount} ≠ the renderer's ${expect.pageCount}`)
  if (expect?.sha256 && expect.sha256 !== sha256) problems.push("checksum differs from the renderer's")
  return { ok: problems.length === 0, pageCount, sha256, byteSize: bytes.length, problems }
}
