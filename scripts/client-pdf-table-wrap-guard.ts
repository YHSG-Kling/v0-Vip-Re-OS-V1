#!/usr/bin/env tsx
/**
 * scripts/client-pdf-table-wrap-guard.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * THE TABLE-WRAP PROOF — a long table cell on a client PDF wraps inside its
 * column. It never runs into the next column, and never off the page.
 *
 * What was seen (2026-12-07): a seller net sheet for a Philadelphia estimate
 * whose commission, closing costs and payoff were not provided. The
 * "Est. net proceeds" cell printed over the "Sale price" cell, and the last
 * breakdown label ran past the right margin and through its amount. The engine
 * drew every table cell on one line.
 *
 * What runs is the PRODUCT: lib/documents/client-pdf.ts renderClientPdf. The
 * guard then reads the text back OUT OF THE RENDERED BYTES — each page's
 * content stream gives the font, size, position and string of every line that
 * was drawn — and measures every line with font.widthOfTextAtSize. The engine
 * is asked for its column boxes and margins, never for what it drew.
 *
 *  [1] the read-back is real (it finds the strings and positions it should)
 *  [2] POSITIVE CONTROL — the same tables drawn the old way (one line a cell)
 *      ARE flagged: line wider than its column, column crossed, margin
 *      crossed, text printed over text. Short cells drawn that way are not.
 *  [3] driven tables — the reported net sheet, six-column comps, long headers,
 *      unbreakable tokens, ragged rows: every line fits its column, every
 *      cell's text is all there, rows never collide, the emphasized row is bold
 *  [4] page breaks — a tall row at the foot of a page moves whole; a row taller
 *      than a page continues on the next; nothing reaches the footer
 *  [5] the producers (net sheet, CMA, booklet): each table held to [3], and on
 *      the whole document no text overlaps other text or leaves the margins
 *
 * Writes nothing. No number here is pinned to the engine's constants: the cell font size, the one-line row pitch and the
 * lowest line a page takes are all READ from what the engine rendered. BLIND SPOTS are printed at the end.
 *
 * Run: npx tsx scripts/client-pdf-table-wrap-guard.ts   (npm run test:client-pdf-table-wrap)
 */
import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFRawStream,
  StandardFonts,
  decodePDFRawStream,
  type PDFFont,
} from "pdf-lib"
import {
  CLIENT_PDF_LAYOUT as L,
  clientPdfTableColumns,
  cmaPdfSpec,
  guideBookletSpec,
  netSheetPdfSpec,
  renderClientPdf,
  type ClientPdfBrand,
  type ClientPdfSpec,
  type ClientPdfTable,
} from "../lib/documents/client-pdf"
import { guideChaptersFor } from "../lib/marketing/guide-booklet-content"

let passed = 0, failed = 0
const failures: string[] = []
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`) }
  else { failed++; failures.push(name + (detail ? ` — ${detail}` : "")); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`) }
}

const EPS = 0.01
/** The font size of a table cell and the pitch of one-line rows — read back from the engine's own output in [1] and [3]. */
let cellSize = 0
let oneLinePitch = 0
const despace = (s: string) => s.replace(/\s+/g, "")
const show = (s: string) => (s.length > 46 ? `${s.slice(0, 43)}…` : s)
const first = (list: string[], n = 3) => list.slice(0, n).join(" | ") + (list.length > n ? ` | …+${list.length - n}` : "")

// ─────────────────────────────────────────────────────────────────────────────
// READ-BACK — every line of text in the rendered bytes, measured
// ─────────────────────────────────────────────────────────────────────────────

interface Run { page: number; x: number; y: number; size: number; bold: boolean; text: string; width: number }
interface ReadBack { runs: Run[]; pageCount: number; pageWidth: number; pageHeight: number }

/** The measuring fonts: the same two standard fonts the engine embeds. */
let measure: Record<string, PDFFont> = {}

async function readBack(bytes: Uint8Array): Promise<ReadBack> {
  const doc = await PDFDocument.load(bytes)
  const pages = doc.getPages()
  const runs: Run[] = []
  pages.forEach((page, pageIndex) => {
    const fonts = page.node.Resources()?.lookupMaybe(PDFName.of("Font"), PDFDict)
    const baseFontOf = (key: string): string =>
      fonts?.lookupMaybe(PDFName.of(key), PDFDict)?.lookupMaybe(PDFName.of("BaseFont"), PDFName)?.decodeText() ?? ""
    const contents = page.node.Contents()
    const streams = contents instanceof PDFArray
      ? contents.asArray().map((ref) => doc.context.lookup(ref))
      : contents ? [contents] : []
    // Text state, as a reader keeps it: font + size (Tf), leading (TL), line origin (Tm, moved by T*).
    let font = "", size = 0, leading = 0, x = 0, y = 0
    for (const stream of streams) {
      if (!(stream instanceof PDFRawStream)) throw new Error(`page ${pageIndex + 1}: a content stream could not be read back`)
      const ops = Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1").split("\n")
      for (const raw of ops) {
        const op = raw.trim()
        let m: RegExpExecArray | null
        if ((m = /^\/(\S+) (-?[\d.]+) Tf$/.exec(op))) { font = baseFontOf(m[1]); size = Number(m[2]) }
        else if ((m = /^(-?[\d.]+) TL$/.exec(op))) leading = Number(m[1])
        else if ((m = /^(\S+) (\S+) (\S+) (\S+) (\S+) (\S+) Tm$/.exec(op))) {
          if (Number(m[1]) !== 1 || Number(m[2]) !== 0 || Number(m[3]) !== 0 || Number(m[4]) !== 1) {
            throw new Error(`page ${pageIndex + 1}: rotated or skewed text — this guard measures upright text only`)
          }
          x = Number(m[5]); y = Number(m[6])
        } else if (op === "T*") y -= leading
        else if ((m = /^<([0-9A-Fa-f]*)> Tj$/.exec(op))) {
          const text = new TextDecoder("windows-1252").decode(Buffer.from(m[1], "hex"))
          if (!text) continue
          const f = measure[font]
          if (!f) throw new Error(`page ${pageIndex + 1}: text in a font this guard cannot measure ("${font}")`)
          runs.push({ page: pageIndex, x, y, size, bold: font === "Helvetica-Bold", text, width: f.widthOfTextAtSize(text, size) })
        }
      }
    }
  })
  return { runs, pageCount: pages.length, pageWidth: pages[0].getWidth(), pageHeight: pages[0].getHeight() }
}

// ─────────────────────────────────────────────────────────────────────────────
// THE MEASUREMENT — one table's lines against its columns
// ─────────────────────────────────────────────────────────────────────────────

interface TableAudit {
  /** A line whose measured width exceeds its column's width. */
  tooWide: string[]
  /** A line that is not inside one column's box (it reaches a neighbour or a margin). */
  outOfColumn: string[]
  /** A cell whose text is not all there, in order, in its own column. */
  content: string[]
  /** Rows that collide, cells of a row that do not line up, text outside the page body. */
  rows: string[]
  /** Header / emphasized-row fonts. */
  emphasis: string[]
  /** For each row (header first), the pages its text is on. */
  rowPages: number[][]
  /** For each row, the baseline of its last line. */
  rowEnd: Array<{ page: number; y: number } | null>
  rowStart: Array<{ page: number; y: number } | null>
  maxLinesInACell: number
  lineCount: number
}

const allRows = (table: ClientPdfTable): string[][] => [...(table.header ? [table.header] : []), ...table.rows]

function auditTableRuns(table: ClientPdfTable, lines: Run[], opts: { pageBody: boolean }): TableAudit {
  const cols = clientPdfTableColumns(table)
  const rowsOfCells = allRows(table)
  const a: TableAudit = {
    tooWide: [], outOfColumn: [], content: [], rows: [], emphasis: [],
    rowPages: rowsOfCells.map(() => []), rowEnd: rowsOfCells.map(() => null), rowStart: rowsOfCells.map(() => null),
    maxLinesInACell: 0, lineCount: lines.length,
  }

  // (a) the width of every line against the column, and (b) the line inside one column's box
  const byColumn: Run[][] = cols.map(() => [])
  for (const r of lines) {
    const at = `"${show(r.text)}" (${r.width.toFixed(1)}pt wide, x ${r.x.toFixed(1)}–${(r.x + r.width).toFixed(1)}, page ${r.page + 1})`
    const col = cols.findIndex((c) => r.x >= c.left - EPS && r.x + r.width <= c.right + EPS)
    if (col >= 0) { byColumn[col].push(r); continue }
    // Not inside any column. Which one was it meant for? The one holding its left edge, else its right edge.
    const meant = cols.find((c) => r.x >= c.left - EPS && r.x <= c.right + EPS) ?? cols.find((c) => r.x + r.width >= c.left - EPS && r.x + r.width <= c.right + EPS) ?? cols[0]
    if (r.width > meant.width + EPS) a.tooWide.push(`${at} > column width ${meant.width.toFixed(1)}pt`)
    const reaches = r.x + r.width > L.pageWidth - L.marginX + EPS ? "runs past the right margin"
      : r.x < L.marginX - EPS ? "runs past the left margin"
      : "crosses into another column"
    a.outOfColumn.push(`${at} ${reaches}`)
  }
  const fits = a.outOfColumn.length === 0

  // (c) each cell's text, complete and in order, read down its own column
  const cellLines: Run[][][] = rowsOfCells.map(() => cols.map(() => []))
  if (fits) {
    cols.forEach((_, c) => {
      const stream = [...byColumn[c]].sort((p, q) => p.page - q.page || q.y - p.y)
      let i = 0
      for (let r = 0; r < rowsOfCells.length; r++) {
        const want = despace(rowsOfCells[r][c] ?? "")
        let got = ""
        while (got.length < want.length && i < stream.length) { got += despace(stream[i].text); cellLines[r][c].push(stream[i]); i++ }
        if (got !== want) {
          a.content.push(`row ${r + 1}, column ${c + 1}: wanted "${show(rowsOfCells[r][c] ?? "")}", the column reads "${show(cellLines[r][c].map((l) => l.text).join(" "))}"`)
          return
        }
        a.maxLinesInACell = Math.max(a.maxLinesInACell, cellLines[r][c].length)
      }
      if (i < stream.length) a.content.push(`column ${c + 1}: ${stream.length - i} line(s) no cell accounts for, first "${show(stream[i].text)}"`)
    })
  } else {
    a.content.push("not read: a line is outside its column, so cells cannot be told apart")
  }
  const attributed = fits && a.content.length === 0

  // (d) rows: the cells of a row line up, lines within a cell and rows on a page never collide
  if (attributed) {
    let prev = -1
    for (let r = 0; r < rowsOfCells.length; r++) {
      const cells = cellLines[r].filter((ls) => ls.length > 0)
      if (cells.length === 0) continue
      const depth = Math.max(...cells.map((ls) => ls.length))
      for (let k = 0; k < depth; k++) {
        const kth = cells.filter((ls) => ls.length > k).map((ls) => ls[k])
        if (kth.some((l) => l.page !== kth[0].page || Math.abs(l.y - kth[0].y) > EPS)) {
          a.rows.push(`row ${r + 1}: line ${k + 1} of its cells is not on one baseline`)
        }
      }
      for (const ls of cells) {
        for (let k = 1; k < ls.length; k++) {
          const up = ls[k - 1], down = ls[k]
          const ok = down.page > up.page || (down.page === up.page && up.y - down.y >= down.size - EPS)
          if (!ok) a.rows.push(`row ${r + 1}: "${show(down.text)}" is printed on the line above it`)
        }
      }
      const every = cells.flat()
      a.rowPages[r] = [...new Set(every.map((l) => l.page))].sort((p, q) => p - q)
      const lastPage = Math.max(...every.map((l) => l.page))
      a.rowStart[r] = { page: cells[0][0].page, y: cells[0][0].y }
      a.rowEnd[r] = { page: lastPage, y: Math.min(...every.filter((l) => l.page === lastPage).map((l) => l.y)) }
      if (prev >= 0) {
        const end = a.rowEnd[prev]!, start = a.rowStart[r]!
        const ok = start.page > end.page || (start.page === end.page && end.y - start.y >= cells[0][0].size - EPS)
        if (!ok) a.rows.push(`row ${r + 1} is printed on row ${prev + 1}`)
      }
      prev = r

      const isHeader = !!table.header && r === 0
      const isLast = r === rowsOfCells.length - 1
      const wantBold = isHeader || (!!table.emphasizeLastRow && isLast)
      if (every.some((l) => l.bold !== wantBold)) a.emphasis.push(`row ${r + 1} should be ${wantBold ? "bold" : "regular"} on every line`)
    }
  } else {
    a.rows.push("not read: cells could not be told apart")
    a.emphasis.push("not read: cells could not be told apart")
  }

  // (e) inside the page body: above the footer's margin, below the running header's
  if (opts.pageBody) {
    for (const r of lines) {
      if (r.y < L.marginBottom - EPS) a.rows.push(`"${show(r.text)}" is below the bottom margin (page ${r.page + 1}, y ${r.y.toFixed(1)})`)
      if (r.y > L.pageHeight - L.marginTop + EPS) a.rows.push(`"${show(r.text)}" is above the top margin (page ${r.page + 1}, y ${r.y.toFixed(1)})`)
    }
  }
  return a
}

/** Whole page, no attribution: text printed over other text, and text outside the side margins. */
function auditPage(runs: Run[]): { overlaps: string[]; outside: string[] } {
  const overlaps: string[] = [], outside: string[] = []
  // A line's ink box, from Helvetica's ascender (0.718 em) and descender (0.207 em).
  const top = (r: Run) => r.y + 0.718 * r.size, bottom = (r: Run) => r.y - 0.207 * r.size
  for (let i = 0; i < runs.length; i++) {
    const p = runs[i]
    if (p.x < L.marginX - EPS || p.x + p.width > L.pageWidth - L.marginX + EPS) {
      outside.push(`"${show(p.text)}" (x ${p.x.toFixed(1)}–${(p.x + p.width).toFixed(1)}, page ${p.page + 1})`)
    }
    for (let j = i + 1; j < runs.length; j++) {
      const q = runs[j]
      if (q.page !== p.page) continue
      const dx = Math.min(p.x + p.width, q.x + q.width) - Math.max(p.x, q.x)
      const dy = Math.min(top(p), top(q)) - Math.max(bottom(p), bottom(q))
      if (dx > 0.5 && dy > 0.5) overlaps.push(`"${show(p.text)}" over "${show(q.text)}" (page ${p.page + 1})`)
    }
  }
  return { overlaps, outside }
}

// ─────────────────────────────────────────────────────────────────────────────
// DRIVING THE ENGINE — one table per document, so every body line is a cell line
// ─────────────────────────────────────────────────────────────────────────────

const BRAND: ClientPdfBrand = {
  primaryColor: "#0F172A", brokerageName: "Wrapguard Brokerage", agentName: "Wrapguard Agent",
  licenseLine: "Lic #RS000000 (PA)", showEhoMark: true,
}
const TITLE = "Wrapguard Fixture"
/**
 * The page furniture of a fixture document, told by WHERE it is as well as what it says (a "3 / 2" bed-bath cell reads
 * like a page number): the cover title, the running header above the top margin, the footer below the bottom margin.
 */
const isFurniture = (r: Run) =>
  (r.page === 0 && r.text === TITLE && r.bold)
  || (r.y > L.pageHeight - L.marginTop && r.text === BRAND.brokerageName)
  || (r.y < L.marginBottom && (r.text.startsWith(`${BRAND.agentName}  ·  `) || /\d+ \/ \d+$/.test(r.text)))

async function renderTable(table: ClientPdfTable): Promise<{ audit: TableAudit; back: ReadBack; page: ReturnType<typeof auditPage> }> {
  const back = await readBack(await renderClientPdf({ title: TITLE, brand: BRAND, sections: [{ table }] }))
  const lines = back.runs.filter((r) => !isFurniture(r))
  return { audit: auditTableRuns(table, lines, { pageBody: true }), back, page: auditPage(back.runs) }
}

/** How many cells of the table are wider, on one line, than their column — the fixture must be a real one. */
function overWideCells(table: ClientPdfTable): number {
  const cols = clientPdfTableColumns(table)
  const rows = allRows(table)
  let n = 0
  rows.forEach((cells, r) => {
    const bold = (!!table.header && r === 0) || (!!table.emphasizeLastRow && r === rows.length - 1)
    cells.forEach((cell, c) => {
      if (measure[bold ? "Helvetica-Bold" : "Helvetica"].widthOfTextAtSize(cell.replace(/\s+/g, " ").trim(), cellSize) > cols[c].width) n++
    })
  })
  return n
}

function expectClean(name: string, table: ClientPdfTable, r: Awaited<ReturnType<typeof renderTable>>) {
  const a = r.audit
  check(`${name}: no line is wider than its column (font.widthOfTextAtSize, ${a.lineCount} lines)`,
    a.lineCount > 0 && a.tooWide.length === 0, first(a.tooWide))
  check(`${name}: every line is inside its own column — no neighbour, no margin`,
    a.outOfColumn.length === 0, first(a.outOfColumn))
  check(`${name}: every cell's text is all there, in order`, a.content.length === 0, first(a.content))
  check(`${name}: rows line up, never collide, stay in the page body; nothing printed over anything`,
    a.rows.length === 0 && r.page.overlaps.length === 0, first([...a.rows, ...r.page.overlaps]))
  check(`${name}: header bold, ${table.emphasizeLastRow ? "last row bold, the rest regular" : "body regular"}`,
    a.emphasis.length === 0, first(a.emphasis))
}

/** THE CONTROL: the drawing this guard exists to catch — every cell on ONE line, column 1 left, the rest right-aligned. */
async function drawUnwrapped(table: ClientPdfTable): Promise<Uint8Array> {
  const doc = await PDFDocument.create()
  const regular = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const page = doc.addPage([L.pageWidth, L.pageHeight])
  const cols = clientPdfTableColumns(table)
  const rows = allRows(table)
  let y = L.pageHeight - 200
  rows.forEach((cells, r) => {
    const font = (!!table.header && r === 0) || (!!table.emphasizeLastRow && r === rows.length - 1) ? bold : regular
    cols.forEach((col, i) => {
      const cell = cells[i] ?? ""
      if (cell) page.drawText(cell, { x: i === 0 ? col.left : col.right - font.widthOfTextAtSize(cell, cellSize), y, size: cellSize, font })
    })
    y -= cellSize * 2
  })
  return doc.save()
}

// ─────────────────────────────────────────────────────────────────────────────
// FIXTURES
// ─────────────────────────────────────────────────────────────────────────────

/** The reported page, word for word: the Philadelphia estimate with commission, closing costs and payoff not provided. */
const REPORTED_SCENARIOS: ClientPdfTable = {
  header: ["Scenario", "Sale price", "Est. net proceeds"],
  rows: [["List price", "$300,000", "$0 (before commission, closing costs, mortgage payoff)"]],
}
const REPORTED_BREAKDOWN: ClientPdfTable = {
  rows: [
    ["Sale price", "$300,000"],
    ["Less: commission", "not provided"],
    ["Less: closing costs", "not provided"],
    ["Less: mortgage payoff", "not provided"],
    ["Estimated proceeds BEFORE commission, closing costs and mortgage payoff — not yet provided (a partial figure, not your net)", "$300,000"],
  ],
  emphasizeLastRow: true,
}
const SHORT_TABLE: ClientPdfTable = {
  header: ["Scenario", "Sale price", "Est. net proceeds"],
  rows: [["List price", "$300,000", "$92,350"], ["Current offer", "$287,500", "$81,100"]],
  emphasizeLastRow: true,
}
/** The appraiser packet's comps table shape: six narrow columns, addresses in the first. */
const SIX_COLUMNS: ClientPdfTable = {
  header: ["Address", "Status", "Price", "Date", "Bd/Ba", "SqFt"],
  rows: [
    ["1420 Spruce Street, Unit 3B, Philadelphia, PA 19102", "Closed", "$1,250,000", "Nov 14, 2026", "4 / 3.5", "3,240"],
    ["77 East Passyunk Avenue, Philadelphia, PA", "Under contract (inspection)", "$318,500", "Dec 1, 2026", "3 / 2", "1,480"],
    ["9 Elm", "Active", "$299,000", "—", "2 / 1", "960"],
  ],
}
const LONG_HEADERS: ClientPdfTable = {
  header: ["Scenario as the seller described it to us", "List price before any agreed reductions", "Est. proceeds before missing inputs and prorations"],
  rows: [["Target", "$1,250,000", "$830,000"], ["Aspirational — premium positioning after staging and paint", "$1,400,000", "$975,000"]],
}
/** Nothing here has a space to break at: an e-mail, a URL, a figure, a document id. */
const UNBREAKABLE: ClientPdfTable = {
  header: ["Document", "Type", "Status", "Reference"],
  rows: [
    ["Agreement_of_Sale_fully_executed_2026-12-04_with_all_addenda.pdf", "purchase_and_sale_agreement_residential", "on file", "https://example.com/deals/8f14e45f-ceea-467f-a8d1-1c2b3d4e5f60/documents"],
    ["Seller disclosure", "disclosure", "awaiting-countersignature-from-both-sellers", "jordan.avery+closings@harborandmain.example"],
    ["Payoff letter", "lender", "requested", "$1,234,567,890,123,456,789.00"],
  ],
  emphasizeLastRow: true,
}
/** Rows shorter than the table, empty cells, and a one-column table (the engine lays those out as two). */
const RAGGED: ClientPdfTable = {
  header: ["Upgrade", "Date (confirm)", "Cost"],
  rows: [
    ["New architectural-shingle roof with ice-and-water shield over the whole deck, ridge vent, and all new flashing"],
    ["", "confirm w/ seller", "$18,400"],
    ["Kitchen", "", ""],
    ["Primary bath: curbless shower, heated floor, double vanity, new exhaust fan ducted to the exterior", "Spring 2024 (permit closed)", "—"],
  ],
}
const ONE_COLUMN: ClientPdfTable = {
  rows: [["A single-column table whose only cell is a long sentence that has to wrap because the engine gives a lone column half the body"], ["Short"]],
}

const TALL_CELL = "This row is six or seven lines tall once wrapped: the seller replaced the roof, the furnace, the water heater, every window on the second floor, and the service panel, and has the permits, the invoices and the final inspections for each of them on file."
/** `filler` short rows, then a tall row, then one more — sweeping `filler` walks the tall row across the foot of the page. */
const breakTable = (filler: number): ClientPdfTable => ({
  header: ["Item", "When", "Cost"],
  rows: [
    ...Array.from({ length: filler }, (_, i) => [`Filler row ${i + 1}`, "2026", `$${i + 1}`]),
    [TALL_CELL, "Spring 2024 through autumn 2026", "$48,200"],
    ["After the tall row", "2026", "$1"],
  ],
  emphasizeLastRow: true,
})
/** One cell far taller than a page. */
const GIANT: ClientPdfTable = {
  header: ["Notes", "When", "Cost"],
  rows: [
    ["Before", "2026", "$1"],
    [Array.from({ length: 900 }, (_, i) => `word${i + 1}`).join(" "), "All of 2026", "$2"],
    ["After", "2026", "$3"],
  ],
}

// ─────────────────────────────────────────────────────────────────────────────

async function main() {
  const measureDoc = await PDFDocument.create()
  measure = {
    Helvetica: await measureDoc.embedFont(StandardFonts.Helvetica),
    "Helvetica-Bold": await measureDoc.embedFont(StandardFonts.HelveticaBold),
  }

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[1 · THE READ-BACK IS REAL — text, font, size and position out of the rendered bytes]")
  {
    const back = await readBack(await renderClientPdf({ title: TITLE, brand: BRAND, sections: [{ table: SHORT_TABLE }] }))
    const cols = clientPdfTableColumns(SHORT_TABLE)
    const find = (text: string) => back.runs.filter((r) => r.text === text)
    check("the page is the engine's own size, and its columns tile the body inside half-inch margins",
      back.pageWidth === L.pageWidth && back.pageHeight === L.pageHeight
      && cols.length === SHORT_TABLE.header!.length && cols[0].left >= 36 && cols[cols.length - 1].right <= back.pageWidth - 36
      && cols.every((c, i) => c.width > 0 && Math.abs(c.right - c.left - c.width) < EPS && (i === 0 || c.left > cols[i - 1].right)),
      JSON.stringify(cols))
    const title = find(TITLE)[0]
    const label = find("List price")[0], price = find("$300,000")[0], head = find("Sale price")[0]
    cellSize = label?.size ?? 0
    check(`a first-column cell reads back at its column's left edge, regular, at the cell size (${cellSize}pt)`,
      !!label && !label.bold && cellSize >= 6 && cellSize <= 14 && Math.abs(label.x - cols[0].left) < EPS, JSON.stringify(label))
    check("the cover title reads back: bold, larger than cell text, at the left margin",
      !!title && title.bold && title.size > cellSize && Math.abs(title.x - L.marginX) < EPS, JSON.stringify(title))
    check("a money cell reads back right-aligned to its column's right edge, by the measured width",
      !!price && price.size === cellSize && Math.abs(price.x + price.width - cols[1].right) < EPS
      && Math.abs(price.width - measure.Helvetica.widthOfTextAtSize("$300,000", cellSize)) < EPS, JSON.stringify(price))
    check("the header reads back bold, on a baseline above the first row", !!head && head.bold && !!label && head.y > label.y)
    check("the footer reads back on every page (attribution + page number), below the bottom margin",
      back.runs.filter((r) => /\d+ \/ \d+$/.test(r.text) && r.y < L.marginBottom).length === back.pageCount
      && back.runs.filter((r) => r.text.startsWith(BRAND.agentName!) && r.y < L.marginBottom).length === back.pageCount)
    const dash = await readBack(await renderClientPdf({ title: TITLE, brand: BRAND, sections: [{ table: { rows: [["a — b · c", "é"]] } }] }))
    check("non-ASCII text (— · é) survives the read-back", dash.runs.some((r) => r.text === "a — b · c") && dash.runs.some((r) => r.text === "é"))
  }

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[2 · POSITIVE CONTROL — one line a cell IS flagged, by the same measurement]")
  {
    const scen = await readBack(await drawUnwrapped(REPORTED_SCENARIOS))
    const s = auditTableRuns(REPORTED_SCENARIOS, scen.runs, { pageBody: false })
    const sPage = auditPage(scen.runs)
    check("control · sale scenarios: the long proceeds cell is measured wider than its column",
      s.tooWide.length === 1 && s.tooWide[0].includes("$0 (before commission"), first(s.tooWide))
    check("control · sale scenarios: it is seen crossing into the Sale price column",
      s.outOfColumn.some((p) => p.includes("$0 (before commission") && p.includes("crosses into another column")), first(s.outOfColumn))
    check('control · sale scenarios: it is seen printed over "$300,000"',
      sPage.overlaps.some((p) => p.includes("$300,000") && p.includes("$0 (before commission")), first(sPage.overlaps))

    const brk = await readBack(await drawUnwrapped(REPORTED_BREAKDOWN))
    const b = auditTableRuns(REPORTED_BREAKDOWN, brk.runs, { pageBody: false })
    const bPage = auditPage(brk.runs)
    check("control · breakdown: the long last label is measured wider than its column",
      b.tooWide.length === 1 && b.tooWide[0].includes("Estimated proceeds BEFORE"), first(b.tooWide))
    check("control · breakdown: it is seen running past the right margin",
      b.outOfColumn.some((p) => p.includes("Estimated proceeds BEFORE") && p.includes("runs past the right margin"))
      && bPage.outside.some((p) => p.includes("Estimated proceeds BEFORE")), first(b.outOfColumn))
    check("control · breakdown: it is seen printed over its amount",
      bPage.overlaps.some((p) => p.includes("Estimated proceeds BEFORE") && p.includes("$300,000")), first(bPage.overlaps))

    const short = await readBack(await drawUnwrapped(SHORT_TABLE))
    const k = auditTableRuns(SHORT_TABLE, short.runs, { pageBody: false })
    const kPage = auditPage(short.runs)
    check("control · short cells drawn the same way are NOT flagged (the measurement is not trigger-happy)",
      k.lineCount === allRows(SHORT_TABLE).flat().length && [k.tooWide, k.outOfColumn, k.content, k.rows, k.emphasis, kPage.overlaps, kPage.outside].every((l) => l.length === 0),
      first([...k.tooWide, ...k.outOfColumn, ...k.content, ...k.rows, ...k.emphasis, ...kPage.overlaps, ...kPage.outside]))
  }

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[3 · DRIVEN — renderClientPdf, cells longer than their columns]")
  const driven: Array<[string, ClientPdfTable, number]> = [
    ["net sheet · sale scenarios (as reported)", REPORTED_SCENARIOS, 1],
    ["net sheet · breakdown (as reported)", REPORTED_BREAKDOWN, 1],
    ["six columns (appraiser comps)", SIX_COLUMNS, 3],
    ["long header cells", LONG_HEADERS, 4],
    ["unbreakable tokens", UNBREAKABLE, 6],
    ["ragged rows + empty cells", RAGGED, 2],
    ["one-column table", ONE_COLUMN, 1],
  ]
  for (const [name, table, atLeast] of driven) {
    const wide = overWideCells(table)
    const r = await renderTable(table)
    check(`${name}: the fixture is real — ${wide} cell(s) wider than their column on one line, and the engine wrapped (up to ${r.audit.maxLinesInACell} lines a cell)`,
      wide >= atLeast && r.audit.maxLinesInACell >= 2, `over-wide cells ${wide}, max lines ${r.audit.maxLinesInACell}`)
    expectClean(name, table, r)
  }
  {
    const r = await renderTable(SHORT_TABLE)
    const starts = r.audit.rowStart.map((p) => p?.y ?? NaN)
    oneLinePitch = starts[0] - starts[1]
    check(`short cells stay one line each, on one even row pitch (${oneLinePitch}pt) — nothing wraps that did not need to`,
      overWideCells(SHORT_TABLE) === 0 && r.audit.maxLinesInACell === 1 && r.audit.lineCount === allRows(SHORT_TABLE).flat().length
      && oneLinePitch >= cellSize && starts.every((y, i) => i === 0 || Math.abs(starts[i - 1] - y - oneLinePitch) < EPS))
    expectClean("short cells", SHORT_TABLE, r)
  }

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[4 · PAGE BREAKS — a tall row at the foot of a page, and a row taller than a page]")
  {
    const SWEEP = 34
    const problems: string[] = []
    const layouts: Array<{ filler: number; a: TableAudit; back: ReadBack }> = []
    let tallLines = 0
    for (let filler = 0; filler <= SWEEP; filler++) {
      const { audit: a, back, page } = await renderTable(breakTable(filler))
      const all = [...a.tooWide, ...a.outOfColumn, ...a.content, ...a.rows, ...a.emphasis, ...page.overlaps]
      if (all.length) problems.push(`filler ${filler}: ${first(all, 2)}`)
      // Every row here fits on a page, so no row may be split across two.
      a.rowPages.forEach((pages, r) => { if (pages.length > 1) problems.push(`filler ${filler}: row ${r + 1} is split across pages ${pages.map((p) => p + 1).join(",")}`) })
      tallLines = Math.max(tallLines, a.maxLinesInACell)
      layouts.push({ filler, a, back })
    }
    // Rows are header-first: the fillers are rows 1..filler, the tall row is filler + 1, the one after it filler + 2.
    // The lowest baseline the engine ever gave a one-line row is the foot of the page, as the engine itself drew it.
    const oneLineYs = layouts.flatMap(({ filler, a }) => [...Array.from({ length: filler }, (_, i) => i + 1), filler + 2].map((r) => a.rowStart[r]?.y ?? NaN))
    const foot = Math.min(...oneLineYs.filter((y) => !Number.isNaN(y)))
    let movedWhole = 0, brokeWhenFull = 0
    for (const { filler, a, back } of layouts) {
      const end = a.rowEnd[filler], start = a.rowStart[filler + 1]
      if (!end || !start || start.page <= end.page) continue
      // The interesting break: a one-line row WOULD still have fitted under the previous row, and the tall row moved whole anyway.
      if (end.y - oneLinePitch >= foot - EPS && Math.abs(start.y - (back.pageHeight - L.marginTop)) < EPS) movedWhole++
      else brokeWhenFull++
    }
    check(`sweep of ${SWEEP + 1} layouts: the tall row (${tallLines} lines) is never split, never collides, never reaches the footer`,
      problems.length === 0 && tallLines >= 3, first(problems))
    check(`the sweep really crossed the page foot (lowest one-line baseline y=${foot}): in ${movedWhole} layout(s) a one-line row still fitted and the tall row moved WHOLE to the top of the next page`,
      movedWhole >= 1 && brokeWhenFull >= 1, `moved whole ${movedWhole}, broke on a full page ${brokeWhenFull}`)
  }
  {
    const r = await renderTable(GIANT)
    const giantRow = 2 // header-first
    expectClean("a row taller than a page", GIANT, r)
    check(`a row taller than a page continues across pages (${r.audit.rowPages[giantRow].map((p) => p + 1).join(", ")}) instead of running off the sheet; the next row follows it`,
      r.audit.rowPages[giantRow].length >= 3
      && r.audit.rowPages[giantRow].every((p, i, list) => i === 0 || p === list[i - 1] + 1)
      && !!r.audit.rowStart[3] && r.audit.rowStart[3].page === r.audit.rowEnd[giantRow]!.page
      && r.back.pageCount === r.audit.rowEnd[giantRow]!.page + 1,
      `pages ${JSON.stringify(r.audit.rowPages[giantRow])}, lines ${r.audit.maxLinesInACell}`)
  }

  // ───────────────────────────────────────────────────────────────────────────
  console.log("\n[5 · THE PRODUCERS — net sheet, CMA, booklet]")
  const brand: ClientPdfBrand = {
    primaryColor: "#0F172A", brokerageName: "Harbor & Main Realty",
    agentName: "Jordan Avery", agentPhone: "(555) 010-2000", agentEmail: "j@hm.example",
    licenseLine: "Lic #RS123456 (PA)", showEhoMark: true,
  }
  const specs: Array<[string, ClientPdfSpec, number]> = [
    ["net sheet", netSheetPdfSpec({
      propertyAddress: "1420 Spruce Street, Philadelphia, PA 19102",
      sellerName: "Sam Seller",
      scenarios: [
        { label: "List price — sold as-is, no repair credit", salePrice: 300_000, commission: 15_000, closingCosts: 9_400, mortgagePayoff: 182_000, other: 1_250, netProceeds: 92_350 },
        { label: "Current offer — Riverside buyers (cash)", salePrice: 287_500, commission: 14_375, closingCosts: 9_150, mortgagePayoff: 182_000, other: 1_250, netProceeds: 80_725 },
      ],
    }, brand, "December 7, 2026"), 2],
    ["CMA", cmaPdfSpec({
      propertyAddress: "1420 Spruce Street, Philadelphia, PA 19102",
      preparedFor: "Sam Seller",
      valueLow: 285_000, valueMid: 300_000, valueHigh: 318_000, confidence: 78,
      narrative: "Inventory in this corridor remains tight.\n\nComparable closings over the last 90 days support a mid-point near $300,000.",
      marketingPlanHighlights: ["Coming-soon launch", "Twilight photography", "Open house weekend one"],
      netSheetRows: [
        { label: "Conservative — priced for a contract within two weeks", listPrice: 285_000, proceeds: 79_000 },
        { label: "Target", listPrice: 300_000, proceeds: 92_350 },
        { label: "Aspirational — premium positioning after staging and paint", listPrice: 318_000, proceeds: 108_900 },
      ],
    }, brand, "December 7, 2026"), 1],
    ["booklet", guideBookletSpec({
      kind: "seller_guide", title: "The Home Seller's Playbook",
      intro: "Here is what actually matters in today's market, grounded in the questions sellers are asking right now.",
      chapters: guideChaptersFor("seller_guide"), areaLabel: "Philadelphia, PA",
    }, brand, "December 2026"), 0],
  ]
  for (const [name, spec, tables] of specs) {
    const withTables = spec.sections.filter((s) => s.table)
    check(`${name}: the producer's spec carries ${withTables.length} table(s)`, withTables.length >= tables, `wanted at least ${tables}`)
    let wide = 0
    for (const [i, s] of withTables.entries()) {
      wide += overWideCells(s.table!)
      expectClean(`${name} · table ${i + 1}${s.heading ? ` (${show(s.heading)})` : ""}`, s.table!, await renderTable(s.table!))
    }
    if (tables > 0) check(`${name}: its tables really carry over-wide cells (${wide})`, wide >= 2)
    const back = await readBack(await renderClientPdf(spec))
    const page = auditPage(back.runs)
    check(`${name}: the whole document (${back.pageCount} page(s), ${back.runs.length} lines) — no text printed over text, nothing outside the side margins`,
      back.runs.length > 10 && page.overlaps.length === 0 && page.outside.length === 0, first([...page.overlaps, ...page.outside]))
  }

  console.log("\n──────────────────────────────────────────────────")
  console.log(" BLIND SPOTS: section headings, the cover subtitle and prepared-for line, price-card text, photo captions and the")
  console.log(" footer attribution are single-line draws — this guard holds TABLE CELLS to a width, and only checks those others")
  console.log(" for overlap and margins on the three producer documents above. Rules and the header band (shapes) are not read back.")
  console.log(` RESULT: ${passed} passed, ${failed} failed`)
  if (failed > 0) { console.log(" ✗ Failures:"); for (const f of failures) console.log(`   - ${f}`); process.exit(1) }
  console.log(" ✅ Client PDF tables verified — long cells wrap inside their columns, rows grow to fit, page breaks hold.")
  console.log(" CLIENT_PDF_TABLE_WRAP_PASS")
  process.exit(0)
}

main().catch((e) => { console.error(e); process.exit(1) })
