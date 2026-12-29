/**
 * scripts/pdf-qr-decode.ts — THE ONE PDF QR READER the proofs share (moved here in wave 159 round Y, lane Y2, from
 * scripts/wave159-d-guard.ts, which now imports it; no behaviour changed — the same text, exported).
 *
 * The PDF engine draws each QR as VECTOR modules inside a /VipQr marked-content block (lib/documents/artifact-pdf.ts drawQr). This
 * reads them back out of the content stream, rebuilds the module matrix and DECODES it (format bits -> mask -> codewords ->
 * de-interleave -> segments), with no knowledge of what was encoded. Versions 1-6 at error-correction level M (the one level the
 * engine draws); anything else decodes to null. Every caller proves the decoder on referenceMatrix encodings (a positive control)
 * before it trusts a PDF.
 */
import { join } from "node:path"
import { createRequire } from "node:module"
import { inflateSync } from "node:zlib"

const reqCwd = createRequire(join(process.cwd(), "package.json"))
export type Mat = boolean[][]
export function decodeQrMatrix(mat: Mat): string | null {
  const n = mat.length, ver = (n - 17) / 4
  if (!Number.isInteger(ver) || ver < 1 || ver > 6 || mat.some((r) => r.length !== n)) return null
  let fmt = 0
  for (let i = 0; i < 15; i++) { const r = i < 6 ? i : i < 8 ? i + 1 : n - 15 + i; if (mat[r][8]) fmt |= 1 << i }
  const bch = (d: number) => { let v = d << 10; for (let b = 14; b >= 10; b--) if (v & (1 << b)) v ^= 0b10100110111 << (b - 10); return ((d << 10) | v) ^ 0x5412 }
  let best = { d: 99, ec: -1, mask: -1 }
  for (let ec = 0; ec < 4; ec++) for (let mk = 0; mk < 8; mk++) { let x = bch((ec << 3) | mk) ^ fmt, d = 0; while (x) { d += x & 1; x >>>= 1 } if (d < best.d) best = { d, ec, mask: mk } }
  if (best.d > 3 || best.ec !== 0) return null
  const res: Mat = Array.from({ length: n }, () => Array(n).fill(false))
  const box = (r0: number, c0: number, h: number, w: number) => { for (let r = r0; r < r0 + h; r++) for (let c = c0; c < c0 + w; c++) if (r >= 0 && c >= 0 && r < n && c < n) res[r][c] = true }
  box(0, 0, 9, 9); box(0, n - 8, 9, 8); box(n - 8, 0, 8, 9)
  for (let i = 0; i < n; i++) { res[6][i] = true; res[i][6] = true }
  const al = ([[], [], [6, 18], [6, 22], [6, 26], [6, 30], [6, 34]] as number[][])[ver]
  const last = al[al.length - 1]
  for (const r of al) for (const c of al) { if ((r === 6 && c === 6) || (r === 6 && c === last) || (r === last && c === 6)) continue; box(r - 2, c - 2, 5, 5) }
  const MASKS: Array<(i: number, j: number) => boolean> = [(i, j) => (i + j) % 2 === 0, (i) => i % 2 === 0, (_i, j) => j % 3 === 0, (i, j) => (i + j) % 3 === 0, (i, j) => (Math.floor(i / 2) + Math.floor(j / 3)) % 2 === 0, (i, j) => (i * j) % 2 + (i * j) % 3 === 0, (i, j) => ((i * j) % 2 + (i * j) % 3) % 2 === 0, (i, j) => ((i * j) % 3 + (i + j) % 2) % 2 === 0]
  const M = MASKS[best.mask]
  const bits: number[] = []
  let inc = -1, row = n - 1
  for (let col = n - 1; col > 0; col -= 2) {
    if (col === 6) col--
    for (;;) {
      for (let c = 0; c < 2; c++) { const cc = col - c; if (!res[row][cc]) bits.push(mat[row][cc] !== M(row, cc) ? 1 : 0) }
      row += inc
      if (row < 0 || row >= n) { row -= inc; inc = -inc; break }
    }
  }
  const cw: number[] = []
  for (let i = 0; i + 8 <= bits.length; i += 8) cw.push(bits.slice(i, i + 8).reduce((a, b) => (a << 1) | b, 0))
  const [nb, per] = ([[0, 0], [1, 16], [1, 28], [1, 44], [2, 32], [2, 43], [4, 27]] as number[][])[ver]
  const data: number[] = []
  for (let b = 0; b < nb; b++) for (let i = 0; i < per; i++) data.push(cw[i * nb + b])
  const bs = data.flatMap((x) => Array.from({ length: 8 }, (_, k) => (x >> (7 - k)) & 1))
  let p = 0
  const take = (k: number) => { let v = 0; for (let i = 0; i < k; i++) v = (v << 1) | (bs[p++] ?? 0); return v }
  const AN = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:"
  let out = ""
  while (p + 4 <= bs.length) {
    const mode = take(4)
    if (mode === 0) break
    if (mode === 4) { const len = take(8); const bytes: number[] = []; for (let i = 0; i < len; i++) bytes.push(take(8)); out += Buffer.from(bytes).toString("utf8") }
    else if (mode === 1) { let len = take(10); while (len >= 3) { out += String(take(10)).padStart(3, "0"); len -= 3 } if (len === 2) out += String(take(7)).padStart(2, "0"); else if (len === 1) out += String(take(4)) }
    else if (mode === 2) { let len = take(9); while (len >= 2) { const v = take(11); out += AN[Math.floor(v / 45)] + AN[v % 45]; len -= 2 } if (len === 1) out += AN[take(6)] }
    else return null
  }
  return out
}
/** Every /VipQr vector block of a PDF rebuilt as a module matrix, and every link annotation's URI. */
export async function pdfQrCodes(bytes: Uint8Array): Promise<{ matrices: Mat[]; uris: string[]; pages: number }> {
  const { PDFDocument, PDFName, PDFRawStream, PDFDict, PDFString, PDFHexString } = reqCwd("pdf-lib")
  const doc = await PDFDocument.load(bytes)
  const matrices: Mat[] = []
  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue
    let text: string
    try { text = Buffer.from(obj.dict.get(PDFName.of("Filter")) ? inflateSync(obj.contents) : obj.contents).toString("latin1") } catch { continue }
    for (const block of text.split("/VipQr BMC").slice(1)) {
      const rects = [...block.split("EMC")[0].matchAll(/(-?[\d.]+) (-?[\d.]+) (-?[\d.]+) (-?[\d.]+) re/g)].map((m) => m.slice(1, 5).map(Number))
      if (!rects.length) continue
      const m = rects[0][2], minX = Math.min(...rects.map((r) => r[0])), top = Math.max(...rects.map((r) => r[1] + r[3]))
      const cells = rects.map((r) => [Math.round((top - (r[1] + r[3])) / m), Math.round((r[0] - minX) / m)])
      const n = Math.max(...cells.map((c) => Math.max(c[0], c[1]))) + 1
      const mat: Mat = Array.from({ length: n }, () => Array(n).fill(false))
      for (const [r, c] of cells) mat[r][c] = true
      matrices.push(mat)
    }
  }
  const uris: string[] = []
  for (const page of doc.getPages()) {
    const annots = page.node.Annots()
    for (let i = 0; annots && i < annots.size(); i++) {
      const a = annots.lookup(i, PDFDict)
      const uri = a.lookupMaybe(PDFName.of("A"), PDFDict)?.lookupMaybe(PDFName.of("URI"), PDFString, PDFHexString)
      if (uri) uris.push(uri.decodeText())
    }
  }
  return { matrices, uris, pages: doc.getPageCount() }
}
export const referenceMatrix = (text: string): Mat => { const q = reqCwd("qrcode").create(text, { errorCorrectionLevel: "M" }); const n = q.modules.size; return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => !!q.modules.get(r, c))) }
