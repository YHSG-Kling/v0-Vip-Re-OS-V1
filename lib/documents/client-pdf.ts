/**
 * lib/documents/client-pdf.ts
 *
 * THE CLIENT-DOCUMENT PDF ENGINE — real, branded, multi-page PDFs for the
 * pieces agents hand to clients: CMA reports, seller net sheets, buyer/seller
 * guide booklets, listing-presentation leave-behinds. Replaces the
 * app/actions/pdf-generation.tsx mock whose "PDF" was the raw HTML bytes
 * uploaded with a .pdf extension (an invalid file for every recipient).
 *
 * Pure pdf-lib composition — serverless-safe, no chromium, no template
 * service (the board-packet discipline, generalized): a declarative spec
 * (cover + sections of paragraphs/bullets/tables/price cards) flows through
 * a paginating cursor, so producers describe CONTENT and the engine owns
 * layout, wrapping, page breaks, branding, and the compliance footer
 * (brokerage attribution + license + EHO + document disclaimer).
 *
 * No DB and no network in here — callers assemble data, then host the bytes
 * via hostRenderedMedia into lib/storage/document-buckets.ts
 * #GENERATED_DOCUMENT_BUCKET, a DOCUMENT-class bucket, so the delivery URL is
 * SIGNED and expiring. What this engine composes is a document — a client's
 * valuation, a seller's proceeds, a brokerage's terms — and a permanent
 * unauthenticated URL is never correct for one.
 */
import { PDFDocument, PDFFont, PDFPage, StandardFonts, rgb, type RGB } from "pdf-lib"
import { SETTLEMENT_NOT_PROVIDED, sellerProceedsLabel, type EstimatePanel } from "@/lib/offers/net-sheet-calc"

// US Letter
const PAGE_W = 612
const PAGE_H = 792
const MARGIN_X = 54
const MARGIN_TOP = 60
const MARGIN_BOTTOM = 72
const BODY_W = PAGE_W - MARGIN_X * 2

const INK = rgb(0.06, 0.09, 0.16)
const MUTE = rgb(0.42, 0.45, 0.5)
const FAINT = rgb(0.88, 0.9, 0.93)

export interface ClientPdfBrand {
  /** Brokerage/team primary color as #rrggbb — drives the cover band + accents. */
  primaryColor?: string | null
  brokerageName: string
  agentName?: string | null
  agentPhone?: string | null
  agentEmail?: string | null
  /** "Lic #01234567 (FL)" — state ad rules want it on client-facing pieces. */
  licenseLine?: string | null
  showEhoMark?: boolean
  /**
   * Wave 144 (lane 144H Outside-lane 4 — owner ruling 15: books carry logos, brand colours and APPROVED taglines). All
   * optional and additive: a producer that omits them renders exactly as before.
   *   · accentColor — the brand's second colour (#rrggbb): the cover's rule.
   *   · tagline     — the brand's APPROVED tagline, already vetted by the caller (the claim guard + the public-copy
   *                   fair-housing gate, lib/lead-magnets/book-publishing-produce.ts approvedBookBrandAssets); printed on
   *                   the full-page cover.
   *   · logo        — the brand's OWN logo file as bytes (PNG or JPEG). The caller resolves the brand's logoUrl to bytes
   *                   (fetched only from the platform's own storage host); THIS ENGINE STAYS NETWORK-FREE. An undecodable
   *                   file is left off — the document is never held for it.
   */
  accentColor?: string | null
  tagline?: string | null
  logo?: Uint8Array | null
}

export interface ClientPdfTable {
  /** Optional two-or-three column header row. */
  header?: string[]
  rows: string[][]
  /** Bold the last row (totals). */
  emphasizeLastRow?: boolean
}

export interface ClientPdfPriceCard {
  label: string
  price: string
  note?: string
}

export interface ClientPdfPhoto {
  /** Raw image bytes — the caller downloads; the engine stays network-free. */
  bytes: Uint8Array
  kind: "jpg" | "png"
  caption?: string
}

export interface ClientPdfSection {
  heading?: string
  paragraphs?: string[]
  bullets?: string[]
  table?: ClientPdfTable
  /** Ruled lines to sign on, after the section's text. `anchor` is an e-sign field anchor, printed white on its line. */
  signatureLines?: Array<{ label: string; value?: string; anchor?: string }>
  priceCards?: ClientPdfPriceCard[]
  /** Embedded photos, laid out 2-up (a lone photo runs full width). */
  photos?: ClientPdfPhoto[]
  /** Start this section on a fresh page (booklet chapters / photo spreads). */
  pageBreak?: boolean
}

export interface ClientPdfSpec {
  title: string
  subtitle?: string
  /** "Prepared for Jane Seller · July 9, 2026" */
  preparedLine?: string
  brand: ClientPdfBrand
  sections: ClientPdfSection[]
  /** Small-print block on the last page (USPAP / estimate disclaimers). */
  disclaimer?: string
  /**
   * Wave 142 (the BOOK): a dedicated full-page COVER (title / subtitle / author line) instead of the cover
   * band, followed by a table of contents listing every section heading. Additive — every existing
   * producer omits it and renders byte-for-byte as before.
   */
  coverPage?: { authorLine?: string | null; tagline?: string | null }
  tableOfContents?: boolean
}

export function hexToRgb(hex: string | null | undefined, fallback: RGB = rgb(0.19, 0.23, 0.9)): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec((hex ?? "").trim())
  if (!m) return fallback
  const n = parseInt(m[1], 16)
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

/**
 * Greedy word-wrap using real font metrics. Exported for the simulator.
 *
 * No line it returns is wider than maxWidth. A single word that is wider than
 * the line by itself (a URL, an e-mail address, a file name — common in a
 * narrow table column) is broken across lines rather than left to run past
 * the edge.
 */
export function wrapText(text: string, font: PDFFont, size: number, maxWidth: number): string[] {
  const fits = (s: string) => font.widthOfTextAtSize(s, size) <= maxWidth
  const words = text.replace(/\s+/g, " ").trim().split(" ")
  const lines: string[] = []
  let line = ""
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word
    if (fits(candidate)) {
      line = candidate
      continue
    }
    if (line) lines.push(line)
    line = ""
    // The word starts a line of its own. If it is too wide even for that, it
    // is broken by character: each line takes as many as fit, and at least one.
    for (const piece of fits(word) ? [word] : Array.from(word)) {
      if (line && !fits(line + piece)) {
        lines.push(line)
        line = piece
      } else {
        line += piece
      }
    }
  }
  if (line) lines.push(line)
  return lines
}

interface Cursor {
  doc: PDFDocument
  page: PDFPage
  y: number
  font: PDFFont
  bold: PDFFont
  accent: RGB
  brand: ClientPdfBrand
  pageIndex: number
}

function addPage(c: Cursor): void {
  c.page = c.doc.addPage([PAGE_W, PAGE_H])
  c.pageIndex++
  c.y = PAGE_H - MARGIN_TOP
  // Running header on continuation pages: thin accent rule + brokerage name
  c.page.drawRectangle({ x: MARGIN_X, y: PAGE_H - 36, width: BODY_W, height: 2, color: c.accent })
  c.page.drawText(c.brand.brokerageName, { x: MARGIN_X, y: PAGE_H - 30, size: 8, font: c.font, color: MUTE })
}

function ensure(c: Cursor, needed: number): void {
  if (c.y - needed < MARGIN_BOTTOM) addPage(c)
}

function drawParagraph(c: Cursor, text: string, opts: { size?: number; b?: boolean; color?: RGB; indent?: number; gapAfter?: number } = {}): void {
  const size = opts.size ?? 10.5
  const font = opts.b ? c.bold : c.font
  const indent = opts.indent ?? 0
  const lines = wrapText(text, font, size, BODY_W - indent)
  for (const ln of lines) {
    ensure(c, size + 4)
    c.page.drawText(ln, { x: MARGIN_X + indent, y: c.y, size, font, color: opts.color ?? INK })
    c.y -= size + 4
  }
  c.y -= opts.gapAfter ?? 6
}

function drawSectionHeading(c: Cursor, title: string): void {
  ensure(c, 40)
  c.y -= 8
  c.page.drawRectangle({ x: MARGIN_X, y: c.y - 2, width: 3, height: 14, color: c.accent })
  c.page.drawText(title.toUpperCase(), { x: MARGIN_X + 10, y: c.y, size: 11.5, font: c.bold, color: INK })
  c.y -= 26
}

function drawBullets(c: Cursor, bullets: string[]): void {
  for (const b of bullets) {
    ensure(c, 16)
    c.page.drawText("•", { x: MARGIN_X + 4, y: c.y, size: 10.5, font: c.bold, color: c.accent })
    const lines = wrapText(b, c.font, 10.5, BODY_W - 22)
    for (let i = 0; i < lines.length; i++) {
      if (i > 0) ensure(c, 14.5)
      c.page.drawText(lines[i], { x: MARGIN_X + 18, y: c.y, size: 10.5, font: c.font, color: INK })
      c.y -= 14.5
    }
    c.y -= 2
  }
  c.y -= 6
}

/** Page geometry the table-wrap guard reads, so it measures against the engine's real margins. */
export const CLIENT_PDF_LAYOUT = {
  pageWidth: PAGE_W,
  pageHeight: PAGE_H,
  marginX: MARGIN_X,
  marginTop: MARGIN_TOP,
  marginBottom: MARGIN_BOTTOM,
} as const

const CELL_PAD_X = 6
const CELL_SIZE = 10
/** A one-line row is 20pt tall; every further wrapped line adds CELL_LINE_H. */
const ROW_H = 20
const CELL_LINE_H = 13

/**
 * The text box of each column of a table: equal columns across the body, with
 * the cell padding taken off both sides. A cell's text is wrapped to `width`
 * and drawn between `left` and `right`. Exported for the table-wrap guard.
 */
export function clientPdfTableColumns(table: ClientPdfTable): Array<{ left: number; right: number; width: number }> {
  const cols = Math.max(table.header?.length ?? 0, ...table.rows.map((r) => r.length), 2)
  const colW = BODY_W / cols
  return Array.from({ length: cols }, (_, i) => ({
    left: MARGIN_X + colW * i + CELL_PAD_X,
    right: MARGIN_X + colW * (i + 1) - CELL_PAD_X,
    width: colW - CELL_PAD_X * 2,
  }))
}

function drawTable(c: Cursor, table: ClientPdfTable): void {
  const cols = clientPdfTableColumns(table)
  const rowHeight = (lineCount: number) => ROW_H + (lineCount - 1) * CELL_LINE_H
  // A row keeps 4pt of air above the bottom margin, as a one-line row always did.
  const fitsBelowCursor = (lineCount: number) => c.y - (rowHeight(lineCount) + 4) >= MARGIN_BOTTOM
  const fitsOnEmptyPage = (lineCount: number) => rowHeight(lineCount) + 4 <= PAGE_H - MARGIN_TOP - MARGIN_BOTTOM
  const drawRow = (cells: string[], opts: { header?: boolean; bold?: boolean }) => {
    const font = opts.header || opts.bold ? c.bold : c.font
    // Every cell wraps to its own column; the row is as tall as its tallest cell.
    const wrapped = cols.map((col, i) => wrapText(cells[i] ?? "", font, CELL_SIZE, col.width))
    const lineCount = Math.max(1, ...wrapped.map((lines) => lines.length))
    let from = 0
    while (from < lineCount) {
      const remaining = lineCount - from
      let take = remaining
      if (!fitsBelowCursor(remaining)) {
        // A row that fits on a page moves to the next one WHOLE. Only a row
        // taller than a page is split: it fills this page and continues.
        take = 0
        if (!fitsOnEmptyPage(remaining)) while (take < remaining - 1 && fitsBelowCursor(take + 1)) take++
        if (take === 0) {
          addPage(c)
          continue
        }
      }
      const h = rowHeight(take)
      if (opts.header) {
        // The band runs from 5pt under the last line to 13pt over the first.
        c.page.drawRectangle({ x: MARGIN_X, y: c.y - (h - ROW_H) - 5, width: BODY_W, height: h - 2, color: FAINT })
      }
      cols.forEach((col, i) => {
        wrapped[i].slice(from, from + take).forEach((line, k) => {
          // Right-align every column after the first (money columns)
          const x = i === 0 ? col.left : col.right - font.widthOfTextAtSize(line, CELL_SIZE)
          c.page.drawText(line, { x, y: c.y - k * CELL_LINE_H, size: CELL_SIZE, font, color: INK })
        })
      })
      c.y -= h
      from += take
    }
    c.page.drawRectangle({ x: MARGIN_X, y: c.y + 6, width: BODY_W, height: 0.6, color: FAINT })
  }
  if (table.header) drawRow(table.header, { header: true })
  table.rows.forEach((r, i) => {
    drawRow(r, { bold: !!table.emphasizeLastRow && i === table.rows.length - 1 })
  })
  c.y -= 10
}

function drawPriceCards(c: Cursor, cards: ClientPdfPriceCard[]): void {
  const gap = 12
  const cardW = (BODY_W - gap * (cards.length - 1)) / cards.length
  const cardH = 74
  ensure(c, cardH + 10)
  const top = c.y
  cards.forEach((card, i) => {
    const x = MARGIN_X + i * (cardW + gap)
    c.page.drawRectangle({ x, y: top - cardH, width: cardW, height: cardH, borderColor: c.accent, borderWidth: 1.2 })
    c.page.drawText(card.label.toUpperCase(), { x: x + 10, y: top - 20, size: 8.5, font: c.bold, color: MUTE })
    c.page.drawText(card.price, { x: x + 10, y: top - 42, size: 17, font: c.bold, color: c.accent })
    if (card.note) {
      const noteLines = wrapText(card.note, c.font, 8, cardW - 20)
      c.page.drawText(noteLines[0] ?? "", { x: x + 10, y: top - 58, size: 8, font: c.font, color: MUTE })
    }
  })
  c.y = top - cardH - 14
}

async function drawPhotos(c: Cursor, photos: ClientPdfPhoto[]): Promise<void> {
  const gap = 12
  for (let i = 0; i < photos.length; ) {
    const pair = photos.slice(i, i + 2)
    const isPair = pair.length === 2
    const cellW = isPair ? (BODY_W - gap) / 2 : BODY_W
    const embedded = await Promise.all(pair.map(async (p) =>
      p.kind === "png" ? c.doc.embedPng(p.bytes) : c.doc.embedJpg(p.bytes),
    ))
    const heights = embedded.map((img) => (img.height / img.width) * cellW)
    const rowH = Math.min(Math.max(...heights), 300)
    ensure(c, rowH + 26)
    const top = c.y
    embedded.forEach((img, j) => {
      // Cover-fit: scale to fill the cell height, clip via width cap
      const scale = rowH / ((img.height / img.width) * cellW)
      const w = Math.min(cellW, cellW * scale)
      const h = (img.height / img.width) * w
      const x = MARGIN_X + j * (cellW + gap) + (cellW - w) / 2
      c.page.drawImage(img, { x, y: top - Math.min(h, rowH), width: w, height: Math.min(h, rowH) })
      const caption = pair[j].caption
      if (caption) {
        c.page.drawText(caption.slice(0, 60), { x: MARGIN_X + j * (cellW + gap), y: top - rowH - 12, size: 8, font: c.font, color: MUTE })
      }
    })
    c.y = top - rowH - (pair.some((p) => p.caption) ? 24 : 12)
    i += 2
  }
  c.y -= 6
}

/** Render the spec to real PDF bytes (starts with %PDF — the sim asserts it). */
export async function renderClientPdf(spec: ClientPdfSpec): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const accent = hexToRgb(spec.brand.primaryColor)

  const c: Cursor = { doc, page: doc.addPage([PAGE_W, PAGE_H]), y: 0, font, bold, accent, brand: spec.brand, pageIndex: 0 }

  if (spec.coverPage) {
    // ── FULL-PAGE COVER (wave 142 — the book) ──
    c.page.drawRectangle({ x: 0, y: 0, width: PAGE_W, height: PAGE_H, color: accent })
    c.page.drawRectangle({ x: MARGIN_X, y: PAGE_H - 300, width: 48, height: 4, color: hexToRgb(spec.brand.accentColor, rgb(1, 1, 1)) })
    // THE BRAND'S OWN LOGO (wave 144): on a white card so a dark mark stays legible on the brand colour. PNG / JPEG by
    // magic bytes; anything else, or a file that will not decode, is left off.
    const logoBytes = spec.brand.logo
    if (logoBytes && logoBytes.length > 4) {
      try {
        const isPng = logoBytes[0] === 0x89 && logoBytes[1] === 0x50 && logoBytes[2] === 0x4e && logoBytes[3] === 0x47
        const isJpg = logoBytes[0] === 0xff && logoBytes[1] === 0xd8
        const img = isPng ? await doc.embedPng(logoBytes) : isJpg ? await doc.embedJpg(logoBytes) : null
        if (img && img.width > 0 && img.height > 0) {
          const scale = Math.min(160 / img.width, 64 / img.height, 1)
          const w = img.width * scale, h = img.height * scale
          c.page.drawRectangle({ x: MARGIN_X - 8, y: PAGE_H - 72 - h - 8, width: w + 16, height: h + 16, color: rgb(1, 1, 1) })
          c.page.drawImage(img, { x: MARGIN_X, y: PAGE_H - 72 - h, width: w, height: h })
        }
      } catch {
        // an undecodable logo is left off; the cover still renders
      }
    }
    const coverTitle = wrapText(spec.title, bold, 34, BODY_W)
    let cy = PAGE_H - 360
    for (const ln of coverTitle.slice(0, 3)) {
      c.page.drawText(ln, { x: MARGIN_X, y: cy, size: 34, font: bold, color: rgb(1, 1, 1) })
      cy -= 42
    }
    if (spec.subtitle) {
      for (const ln of wrapText(spec.subtitle, font, 15, BODY_W).slice(0, 3)) {
        c.page.drawText(ln, { x: MARGIN_X, y: cy, size: 15, font, color: rgb(1, 1, 1) })
        cy -= 21
      }
    }
    if (spec.coverPage.tagline) {
      cy -= 10
      for (const ln of wrapText(spec.coverPage.tagline, font, 11, BODY_W).slice(0, 2)) {
        c.page.drawText(ln, { x: MARGIN_X, y: cy, size: 11, font, color: rgb(1, 1, 1) })
        cy -= 15
      }
    }
    // The brand's APPROVED tagline (wave 144), above the author line. A character the standard font cannot encode drops
    // the line rather than the cover.
    if (spec.brand.tagline) {
      try {
        c.page.drawText(spec.brand.tagline.slice(0, 110), { x: MARGIN_X, y: 142, size: 10, font, color: rgb(1, 1, 1) })
      } catch {
        // left off
      }
    }
    const authorLine = spec.coverPage.authorLine ?? [spec.brand.agentName, spec.brand.brokerageName].filter(Boolean).join(" · ")
    if (authorLine) c.page.drawText(authorLine.slice(0, 110), { x: MARGIN_X, y: 120, size: 12, font: bold, color: rgb(1, 1, 1) })
    if (spec.preparedLine) c.page.drawText(spec.preparedLine, { x: MARGIN_X, y: 100, size: 9.5, font, color: rgb(1, 1, 1) })
    addPage(c)
  } else {
    // ── COVER BAND ──
    c.page.drawRectangle({ x: 0, y: PAGE_H - 170, width: PAGE_W, height: 170, color: accent })
    const titleLines = wrapText(spec.title, bold, 27, BODY_W)
    let ty = PAGE_H - 78
    for (const ln of titleLines.slice(0, 2)) {
      c.page.drawText(ln, { x: MARGIN_X, y: ty, size: 27, font: bold, color: rgb(1, 1, 1) })
      ty -= 33
    }
    if (spec.subtitle) {
      c.page.drawText(spec.subtitle, { x: MARGIN_X, y: ty, size: 13, font, color: rgb(1, 1, 1) })
      ty -= 20
    }
    if (spec.preparedLine) {
      c.page.drawText(spec.preparedLine, { x: MARGIN_X, y: PAGE_H - 158, size: 9.5, font, color: rgb(1, 1, 1) })
    }
    c.y = PAGE_H - 200
  }

  // ── TABLE OF CONTENTS (wave 142 — the book) ──
  if (spec.tableOfContents) {
    const headings = spec.sections.map((s) => s.heading).filter((h): h is string => !!h)
    if (headings.length > 0) {
      drawSectionHeading(c, "Contents")
      headings.forEach((h, i) => drawParagraph(c, `${i + 1}.  ${h}`, { size: 10.5, gapAfter: 2 }))
      addPage(c)
    }
  }

  // ── SECTIONS ──
  for (const section of spec.sections) {
    if (section.pageBreak) addPage(c)
    if (section.heading) drawSectionHeading(c, section.heading)
    if (section.priceCards?.length) drawPriceCards(c, section.priceCards)
    for (const p of section.paragraphs ?? []) drawParagraph(c, p)
    if (section.bullets?.length) drawBullets(c, section.bullets)
    if (section.table) drawTable(c, section.table)
    for (const l of section.signatureLines ?? []) {
      ensure(c, 56)
      c.y -= 28
      if (l.value) c.page.drawText(l.value, { x: MARGIN_X, y: c.y + 4, size: 11, font: c.font, color: INK })
      if (l.anchor) c.page.drawText(l.anchor, { x: MARGIN_X, y: c.y + 4, size: 6, font: c.font, color: rgb(1, 1, 1) })
      c.page.drawLine({ start: { x: MARGIN_X, y: c.y }, end: { x: MARGIN_X + 300, y: c.y }, thickness: 0.8, color: INK })
      c.y -= 13
      c.page.drawText(l.label, { x: MARGIN_X, y: c.y, size: 8.5, font: c.font, color: MUTE })
      c.y -= 8
    }
    if (section.photos?.length) await drawPhotos(c, section.photos)
  }

  // ── DISCLAIMER ──
  if (spec.disclaimer) {
    ensure(c, 60)
    c.y -= 6
    drawParagraph(c, spec.disclaimer, { size: 7.5, color: MUTE, gapAfter: 0 })
  }

  // ── COMPLIANCE FOOTER on every page ──
  const brand = spec.brand
  const attribution = [
    brand.agentName,
    brand.brokerageName,
    brand.licenseLine ?? undefined,
    [brand.agentPhone, brand.agentEmail].filter(Boolean).join(" · ") || undefined,
  ].filter(Boolean).join("  ·  ")
  const eho = brand.showEhoMark === false ? "" : "Equal Housing Opportunity"
  const pages = doc.getPages()
  pages.forEach((page, i) => {
    page.drawRectangle({ x: MARGIN_X, y: 46, width: BODY_W, height: 0.8, color: FAINT })
    page.drawText(attribution.slice(0, 130), { x: MARGIN_X, y: 34, size: 7.5, font, color: MUTE })
    const right = `${eho}${eho ? "   ·   " : ""}${i + 1} / ${pages.length}`
    page.drawText(right, { x: PAGE_W - MARGIN_X - font.widthOfTextAtSize(right, 7.5), y: 34, size: 7.5, font, color: MUTE })
  })

  return doc.save()
}

// ─────────────────────────────────────────────────────────────────────────────
// PRODUCERS — the document types the mock claimed to make, made real
// ─────────────────────────────────────────────────────────────────────────────

const money = (n: number | null | undefined) =>
  n == null ? "—" : `$${Math.round(n).toLocaleString("en-US")}`

export const CMA_DISCLAIMER =
  "This report is a Comparative Market Analysis (CMA) prepared by a real estate licensee for marketing " +
  "and pricing guidance. It is not an appraisal of value as defined under the Uniform Standards of " +
  "Professional Appraisal Practice (USPAP). The analysis is based on available data and professional " +
  "judgment and should not be used for lending or legal purposes. For an official valuation, consult a " +
  "licensed appraiser."

export const NET_SHEET_DISCLAIMER =
  "This net proceeds estimate is for informational purposes only and is not a guarantee of actual " +
  "proceeds. Actual costs vary. Consult your title company and lender for precise closing figures."

export interface CmaPdfData {
  propertyAddress: string
  preparedFor?: string | null
  valueLow: number
  valueMid: number
  valueHigh: number
  confidence?: number | null
  narrative?: string | null
  marketingPlanHighlights?: string[]
  netSheetRows?: Array<{ label: string; listPrice: number; proceeds: number }>
  /** WAVE 158 (158F): the qualifier the proceeds figures must carry ("Estimated proceeds BEFORE … not yet provided"). Absent → the
   *  column says the proceeds are before payoff, taxes and any input not yet provided — never an unqualified net. */
  netSheetCaption?: string | null
}

export function cmaPdfSpec(data: CmaPdfData, brand: ClientPdfBrand, dateLabel: string): ClientPdfSpec {
  const sections: ClientPdfSection[] = [
    {
      heading: "Strategic value range",
      priceCards: [
        { label: "Conservative", price: money(data.valueLow), note: "Fastest path to contract" },
        { label: "Target", price: money(data.valueMid), note: "Recommended competitive position" },
        { label: "Aspirational", price: money(data.valueHigh), note: "Premium positioning" },
      ],
      paragraphs: data.confidence != null ? [`Model confidence: ${Math.round(data.confidence)}%.`] : [],
    },
  ]
  if (data.narrative) {
    sections.push({ heading: "Market analysis", paragraphs: data.narrative.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean).slice(0, 8) })
  }
  if (data.netSheetRows?.length) {
    sections.push({
      heading: "What you'd walk away with",
      table: {
        header: ["Scenario", "List price", "Est. proceeds before missing inputs"],
        rows: data.netSheetRows.map((r) => [r.label, money(r.listPrice), money(r.proceeds)]),
      },
      paragraphs: [data.netSheetCaption?.trim() || "Estimated proceeds BEFORE mortgage payoff, property taxes, HOA dues, negotiated credits and any input not yet provided — a partial figure, not your net."],
    })
  }
  if (data.marketingPlanHighlights?.length) {
    sections.push({ heading: "How we'll market it", bullets: data.marketingPlanHighlights.slice(0, 8) })
  }
  return {
    title: "Comparative Market Analysis",
    subtitle: data.propertyAddress,
    preparedLine: [data.preparedFor ? `Prepared for ${data.preparedFor}` : null, dateLabel].filter(Boolean).join(" · "),
    brand,
    sections,
    disclaimer: CMA_DISCLAIMER,
  }
}

export interface NetSheetPdfData {
  propertyAddress: string
  sellerName?: string | null
  scenarios: Array<{
    label: string
    salePrice: number
    /** WAVE 158 (158F follow-up): null = NOT PROVIDED — printed "not provided", never "$0" and never silently dropped. */
    commission: number | null
    closingCosts: number | null
    mortgagePayoff?: number | null
    other?: number | null
    netProceeds: number
    /** The producer's qualifier (lib/offers/net-sheet-calc.ts sellerProceedsLabel). Absent → derived from the null lines. */
    proceedsLabel?: string | null
  }>
  /** WAVE 159 (lane 159C): the ONE estimate's printed words (lib/offers/net-sheet-calc.ts estimatePanelRows) — recomputed by the
   *  caller from the facts, never a client's figures. A missing line prints "Not available" with its badge, never "$0". */
  estimate?: EstimatePanel | null
}

/** WAVE 159 (lane 159C): the estimate's sections — every line with its amount, then where each comes from, then the totals and why they are ranges. */
function estimatePdfSections(p: EstimatePanel): ClientPdfSection[] {
  return [
    {
      heading: p.heading,
      paragraphs: [`${p.phaseText}. ${p.windowText}.`, `${p.review.label}${p.review.reasons.length ? `: ${p.review.reasons.join("; ")}` : ""}`],
      table: { header: ["Item", "Estimate"], rows: p.rows.map((r) => [r.label, r.amount]) },
    },
    { heading: "Where each estimate comes from", bullets: p.rows.map((r) => `${r.label}: paid by ${r.paidBy.toLowerCase()}; ${r.basis}, ${r.confidence.toLowerCase()}; ${r.source}${r.badge ? ` — ${r.badge}` : ""}`) },
    { heading: "Estimate totals", paragraphs: [`${p.totalLabel}: ${p.total}`, ...(p.proceedsLabel ? [`${p.proceedsLabel}: ${p.proceeds}`] : []), p.rangeExplanation, p.disclaimer] },
  ]
}

/** The core lines a net-sheet PDF scenario lacks (null) — the total is BEFORE them. */
function netSheetMissing(s: NetSheetPdfData["scenarios"][number]): string[] {
  return [s.commission == null ? "commission" : null, s.closingCosts == null ? "closing costs" : null, s.mortgagePayoff == null ? "mortgage payoff" : null].filter((x): x is string => !!x)
}

export function netSheetPdfSpec(data: NetSheetPdfData, brand: ClientPdfBrand, dateLabel: string): ClientPdfSpec {
  const sections: ClientPdfSection[] = [
    {
      heading: "Sale scenarios",
      table: {
        header: ["Scenario", "Sale price", "Est. net proceeds"],
        rows: data.scenarios.map((s) => [s.label, money(s.salePrice), `${money(s.netProceeds)}${netSheetMissing(s).length ? ` (before ${netSheetMissing(s).join(", ")})` : ""}`]),
      },
    },
    ...data.scenarios.map((s) => ({
      heading: `Breakdown — ${s.label}`,
      table: {
        rows: [
          ["Sale price", money(s.salePrice)],
          ["Less: commission", s.commission != null ? `-${money(s.commission)}` : SETTLEMENT_NOT_PROVIDED],
          ["Less: closing costs", s.closingCosts != null ? `-${money(s.closingCosts)}` : SETTLEMENT_NOT_PROVIDED],
          ["Less: mortgage payoff", s.mortgagePayoff != null ? `-${money(s.mortgagePayoff)}` : SETTLEMENT_NOT_PROVIDED],
          ...(s.other ? [[s.other < 0 ? "Plus: net credits (prorations)" : "Less: other (liens/HOA/prorations/transfer tax)", s.other < 0 ? `+${money(-s.other)}` : `-${money(s.other)}`]] : []),
          [s.proceedsLabel?.trim() || sellerProceedsLabel(netSheetMissing(s)), money(s.netProceeds)],
        ],
        emphasizeLastRow: true,
      } as ClientPdfTable,
    })),
    ...(data.estimate ? estimatePdfSections(data.estimate) : []),
  ]
  return {
    title: "Estimated Net Proceeds",
    subtitle: data.propertyAddress,
    preparedLine: [data.sellerName ? `Prepared for ${data.sellerName}` : null, dateLabel].filter(Boolean).join(" · "),
    brand,
    sections,
    disclaimer: NET_SHEET_DISCLAIMER,
  }
}

export interface GuideBookletData {
  kind: "buyer_guide" | "seller_guide"
  title: string
  intro?: string | null
  /** Chaptered content — each becomes a heading + paragraphs (booklet flow). */
  chapters: Array<{ heading: string; body: string }>
  areaLabel?: string | null
}

/** The AI-written BOOK (wave 142, lane 142E — lib/lead-magnets/book-creator.ts): cover page + contents +
 *  one chapter per page, on the SAME engine, brand block and compliance footer as the booklet. */
export interface BookPdfData {
  title: string
  subtitle?: string | null
  tagline?: string | null
  introduction?: string | null
  chapters: Array<{ heading: string; body: string }>
  closing?: string | null
  areaLabel?: string | null
}

export function bookPdfSpec(data: BookPdfData, brand: ClientPdfBrand, dateLabel: string): ClientPdfSpec {
  const sections: ClientPdfSection[] = []
  if (data.introduction) sections.push({ heading: "Introduction", paragraphs: data.introduction.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean) })
  data.chapters.forEach((ch) => {
    sections.push({ heading: ch.heading, paragraphs: ch.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean), pageBreak: true })
  })
  sections.push({
    heading: "Your next step",
    pageBreak: true,
    paragraphs: [
      data.closing?.trim() ||
        `Every market and every move is different. When you're ready, ${brand.agentName ?? "your agent"} at ${brand.brokerageName} can walk you through exactly how this applies to you.`,
    ],
  })
  return {
    title: data.title,
    subtitle: data.subtitle ?? data.areaLabel ?? undefined,
    preparedLine: dateLabel,
    brand,
    sections,
    coverPage: { tagline: data.tagline ?? null },
    tableOfContents: true,
    disclaimer:
      "This book is general information, not legal, tax, or lending advice. Programs, rates, and " +
      "requirements change — verify details with licensed professionals for your situation.",
  }
}

export function guideBookletSpec(data: GuideBookletData, brand: ClientPdfBrand, dateLabel: string): ClientPdfSpec {
  const sections: ClientPdfSection[] = []
  if (data.intro) sections.push({ paragraphs: [data.intro] })
  data.chapters.forEach((ch, i) => {
    sections.push({
      heading: ch.heading,
      paragraphs: ch.body.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean),
      pageBreak: i > 0 && i % 2 === 0, // breathe every couple of chapters
    })
  })
  sections.push({
    heading: "Your next step",
    paragraphs: [
      `Every market — and every ${data.kind === "buyer_guide" ? "purchase" : "sale"} — is different. ` +
      `When you're ready, ${brand.agentName ?? "your agent"} at ${brand.brokerageName} can walk you through exactly how this applies to you.`,
    ],
  })
  return {
    title: data.title,
    subtitle: data.areaLabel ?? undefined,
    preparedLine: dateLabel,
    brand,
    sections,
    disclaimer:
      "This guide is general information, not legal, tax, or lending advice. Programs, rates, and " +
      "requirements change — verify details with licensed professionals for your situation.",
  }
}
