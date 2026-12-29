/**
 * lib/documents/woff2-to-ttf.ts — a WOFF2 font → the TrueType bytes a PDF can embed (wave 157, lane 157D).
 *
 * WHY: the book / presentation PDFs (lib/documents/artifact-pdf.ts) must carry their own type to be print-ready, and a PDF can
 * embed a TrueType program (FontFile2), not a WOFF2 web font. The repository's one first-party font with a known licence is
 * Inter (public/fonts/inter/inter-latin-wght-normal.woff2, SIL OFL 1.1 — public/fonts/inter/OFL.txt), already shipped to the
 * render functions by next.config.ts outputFileTracingIncludes. This decodes it in process: Brotli (node:zlib) and the WOFF2
 * glyf/loca transform (W3C WOFF2 §5) — no new dependency.
 *
 * PURE and bounded: returns null (never throws) for anything it does not fully understand — a transformed hmtx, an unknown
 * flavor, a truncated stream — so the caller reports "fonts not embedded" instead of embedding a broken program.
 */
import { brotliDecompressSync } from "node:zlib"

const KNOWN_TAGS = ["cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm", "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern", "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC", "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar", "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty", "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat", "Gloc", "Feat", "Sill"]

class Reader {
  o = 0
  constructor(readonly b: Uint8Array, start = 0, readonly end = b.length) { this.o = start }
  private need(n: number) { if (this.o + n > this.end) throw new Error("truncated") }
  u8() { this.need(1); return this.b[this.o++] }
  u16() { this.need(2); const v = (this.b[this.o] << 8) | this.b[this.o + 1]; this.o += 2; return v }
  i16() { const v = this.u16(); return v & 0x8000 ? v - 0x10000 : v }
  u32() { this.need(4); const v = ((this.b[this.o] << 24) >>> 0) + (this.b[this.o + 1] << 16) + (this.b[this.o + 2] << 8) + this.b[this.o + 3]; this.o += 4; return v }
  bytes(n: number) { this.need(n); const v = this.b.subarray(this.o, this.o + n); this.o += n; return v }
  base128() { let v = 0; for (let i = 0; i < 5; i++) { const x = this.u8(); if (i === 0 && x === 0x80) throw new Error("bad base128"); v = v * 128 + (x & 0x7f); if (!(x & 0x80)) return v } throw new Error("bad base128") }
  u255() { const c = this.u8(); if (c === 253) return this.u16(); if (c === 255) return this.u8() + 253; if (c === 254) return this.u8() + 506; return c }
}

class Writer {
  parts: number[] = []
  u8(v: number) { this.parts.push(v & 0xff) }
  u16(v: number) { this.parts.push((v >> 8) & 0xff, v & 0xff) }
  i16(v: number) { this.u16(v < 0 ? v + 0x10000 : v) }
  u32(v: number) { this.parts.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff) }
  bytes(b: Uint8Array) { for (const x of b) this.parts.push(x) }
  pad(n: number) { while (this.parts.length % n) this.parts.push(0) }
  get length() { return this.parts.length }
  done() { return Uint8Array.from(this.parts) }
}

const withSign = (flag: number, v: number) => (flag & 1 ? v : -v)

/** The WOFF2 triplet decoding (§5.2) of one point: [dx, dy, onCurve]. */
function triplet(flag: number, g: Reader): [number, number, boolean] {
  const on = !(flag >> 7)
  const f = flag & 0x7f
  if (f < 10) return [0, withSign(f, ((f & 14) << 7) + g.u8()), on]
  if (f < 20) return [withSign(f, (((f - 10) & 14) << 7) + g.u8()), 0, on]
  if (f < 84) { const b0 = f - 20, b1 = g.u8(); return [withSign(f, 1 + (b0 & 0x30) + (b1 >> 4)), withSign(f >> 1, 1 + ((b0 & 0x0c) << 2) + (b1 & 0x0f)), on] }
  if (f < 120) { const b0 = f - 84, a = g.u8(), c = g.u8(); return [withSign(f, 1 + (Math.floor(b0 / 12) << 8) + a), withSign(f >> 1, 1 + (((b0 % 12) >> 2) << 8) + c), on] }
  if (f < 124) { const a = g.u8(), b2 = g.u8(), c = g.u8(); return [withSign(f, (a << 4) + (b2 >> 4)), withSign(f >> 1, ((b2 & 0x0f) << 8) + c), on] }
  const a = g.u8(), b = g.u8(), c = g.u8(), d = g.u8()
  return [withSign(f, (a << 8) + b), withSign(f >> 1, (c << 8) + d), on]
}

/** Rebuild glyf + loca (long offsets) from the transformed glyf stream (§5.1). */
function reconstructGlyf(t: Uint8Array): { glyf: Uint8Array; loca: Uint8Array; numGlyphs: number } {
  const h = new Reader(t)
  h.u16() // reserved
  const optionFlags = h.u16()
  const numGlyphs = h.u16()
  h.u16() // indexFormat (we always write long loca and set head accordingly)
  const sizes = Array.from({ length: 7 }, () => h.u32())
  let off = h.o
  const streams = sizes.map((s) => { const r = new Reader(t, off, off + s); off += s; return r })
  const [nContourS, nPointsS, flagS, glyphS, compositeS, bboxS, instrS] = streams
  if (optionFlags & 1) off += (numGlyphs + 7) >> 3 // overlapSimpleBitmap — not needed to rebuild outlines
  const bitmapLen = ((numGlyphs + 31) >> 5) * 4
  const bboxBitmap = bboxS.bytes(bitmapLen)
  const hasBbox = (i: number) => !!(bboxBitmap[i >> 3] & (0x80 >> (i & 7)))
  const glyf = new Writer()
  const loca: number[] = []
  for (let i = 0; i < numGlyphs; i++) {
    loca.push(glyf.length)
    const nContours = nContourS.i16()
    if (nContours === 0) continue
    if (nContours === -1) {
      // composite: components verbatim from the composite stream; bbox is always explicit
      if (!hasBbox(i)) throw new Error("composite glyph without bbox")
      const box = [bboxS.i16(), bboxS.i16(), bboxS.i16(), bboxS.i16()]
      const start = compositeS.o
      let flags = 0, haveInstructions = false
      do {
        flags = compositeS.u16(); compositeS.u16()
        compositeS.bytes(flags & 0x1 ? 4 : 2)
        if (flags & 0x8) compositeS.bytes(2); else if (flags & 0x40) compositeS.bytes(4); else if (flags & 0x80) compositeS.bytes(8)
        if (flags & 0x100) haveInstructions = true
      } while (flags & 0x20)
      const comp = compositeS.b.subarray(start, compositeS.o)
      glyf.i16(-1); for (const v of box) glyf.i16(v)
      glyf.bytes(comp)
      if (haveInstructions) { const n = glyphS.u255(); glyf.u16(n); glyf.bytes(instrS.bytes(n)) }
      glyf.pad(4)
      continue
    }
    const endPts: number[] = []
    let total = 0
    for (let c = 0; c < nContours; c++) { total += nPointsS.u255(); endPts.push(total - 1) }
    const xs: number[] = [], ys: number[] = [], on: boolean[] = []
    let x = 0, y = 0
    for (let p = 0; p < total; p++) {
      const [dx, dy, oc] = triplet(flagS.u8(), glyphS)
      x += dx; y += dy; xs.push(x); ys.push(y); on.push(oc)
    }
    const nInstr = glyphS.u255()
    const instr = instrS.bytes(nInstr)
    const box = hasBbox(i) ? [bboxS.i16(), bboxS.i16(), bboxS.i16(), bboxS.i16()] : [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
    glyf.i16(nContours); for (const v of box) glyf.i16(v)
    for (const e of endPts) glyf.u16(e)
    glyf.u16(nInstr); glyf.bytes(instr)
    // flags: on-curve bit only; coordinates as full int16 deltas (never the short forms) — simple and always valid
    for (const oc of on) glyf.u8(oc ? 1 : 0)
    let px = 0; for (const v of xs) { glyf.i16(v - px); px = v }
    let py = 0; for (const v of ys) { glyf.i16(v - py); py = v }
    glyf.pad(4)
  }
  loca.push(glyf.length)
  const lw = new Writer()
  for (const v of loca) lw.u32(v)
  return { glyf: glyf.done(), loca: lw.done(), numGlyphs }
}

function checksum(b: Uint8Array): number {
  let sum = 0
  for (let i = 0; i < b.length; i += 4) sum = (sum + (((b[i] << 24) >>> 0) + ((b[i + 1] ?? 0) << 16) + ((b[i + 2] ?? 0) << 8) + (b[i + 3] ?? 0))) >>> 0
  return sum
}

/** WOFF2 → TrueType sfnt bytes, or null when the font is not a TrueType-flavoured WOFF2 this decoder fully understands. */
export function woff2ToTtf(woff2: Uint8Array): Uint8Array | null {
  try {
    const r = new Reader(woff2)
    if (String.fromCharCode(r.u8(), r.u8(), r.u8(), r.u8()) !== "wOF2") return null
    const flavor = r.u32()
    if (flavor !== 0x00010000) return null // CFF-flavoured or a collection: not embeddable as FontFile2 here
    r.u32() // length
    const numTables = r.u16()
    r.u16(); r.u32() // reserved, totalSfntSize
    const totalCompressed = r.u32()
    r.o = 48
    const dir: Array<{ tag: string; orig: number; len: number; transformed: boolean }> = []
    for (let i = 0; i < numTables; i++) {
      const f = r.u8()
      const idx = f & 0x3f, ver = f >> 6
      const tag = idx === 63 ? String.fromCharCode(r.u8(), r.u8(), r.u8(), r.u8()) : KNOWN_TAGS[idx]
      const orig = r.base128()
      const transformed = tag === "glyf" || tag === "loca" ? ver === 0 : ver !== 0
      if (transformed && tag !== "glyf" && tag !== "loca") return null // e.g. a transformed hmtx — not handled
      const len = transformed ? r.base128() : orig
      dir.push({ tag, orig, len, transformed })
    }
    const data = new Uint8Array(brotliDecompressSync(woff2.subarray(r.o, r.o + totalCompressed)))
    const tables = new Map<string, Uint8Array>()
    let off = 0
    for (const d of dir) { tables.set(d.tag, data.subarray(off, off + d.len)); off += d.len }
    const g = dir.find((d) => d.tag === "glyf")
    if (g?.transformed) {
      const rebuilt = reconstructGlyf(tables.get("glyf")!)
      tables.set("glyf", rebuilt.glyf)
      tables.set("loca", rebuilt.loca)
      const head = Uint8Array.from(tables.get("head")!)
      head[50] = 0; head[51] = 1 // indexToLocFormat = long
      head[8] = head[9] = head[10] = head[11] = 0 // checkSumAdjustment (not relied on)
      tables.set("head", head)
    }
    // sfnt: header + sorted directory + 4-aligned tables
    const tags = [...tables.keys()].sort()
    const n = tags.length
    let pow = 1, log = 0
    while (pow * 2 <= n) { pow *= 2; log++ }
    const w = new Writer()
    w.u32(0x00010000); w.u16(n); w.u16(pow * 16); w.u16(log); w.u16(n * 16 - pow * 16)
    let at = 12 + n * 16
    const placed = tags.map((t) => { const b = tables.get(t)!; const rec = { t, b, at }; at += (b.length + 3) & ~3; return rec })
    for (const p of placed) { for (const c of p.t) w.u8(c.charCodeAt(0)); w.u32(checksum(p.b)); w.u32(p.at); w.u32(p.b.length) }
    for (const p of placed) { w.bytes(p.b); w.pad(4) }
    return w.done()
  } catch {
    return null
  }
}
