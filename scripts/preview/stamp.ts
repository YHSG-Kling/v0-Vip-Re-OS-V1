/**
 * scripts/preview/stamp.ts — the caption strip every running-app capture carries (wave 159, round Z, lane ZP).
 *
 * The strip is ADDED above the screenshot (the canvas grows; no app pixel is covered) and WRAPS: the first cut drew one
 * line at a fixed size, and at 360/390 px the caption ran off the right edge, so a phone-width image carried only
 * "running app · fixture backend (not the live databa…" — the label the lane requires on EVERY image was cut. The caption
 * now breaks at its " · " separators into as many lines as the width needs, and a single part longer than a line is
 * broken at spaces.
 */
import sharp from "sharp"
import { readFileSync, writeFileSync } from "node:fs"
import { SCREEN_LABEL } from "./pages"

const FONT_PX = 13
const LINE_PX = 18
const PAD_PX = 10
/** DejaVu Sans averages ~0.6 em per character at this size; 0.62 keeps the estimate on the safe side. */
const CHAR_EM = 0.62

/** The one caption: label · tree · page[ (empty tenant)] @ width · persona. capture.ts and restamp.ts both build it here. */
export function captionFor(tree: string, pageId: string, variant: string, width: number, persona: string | null): string {
  return `${SCREEN_LABEL} · ${tree} · ${pageId}${variant === "empty" ? " (empty tenant)" : variant === "error" ? " (reads refused)" : ""} @ ${width}px · ${persona ?? "signed out"}`
}

/** Split a caption into lines that fit `widthCss` CSS pixels. Pure — exported for the guard. */
export function wrapCaption(caption: string, widthCss: number): string[] {
  const budget = Math.max(12, Math.floor((widthCss - 2 * PAD_PX) / (FONT_PX * CHAR_EM)))
  const parts = caption.split(" · ")
  const lines: string[] = []
  let cur = ""
  const push = (s: string) => { if (s) lines.push(s) }
  for (const part of parts) {
    const next = cur ? `${cur} · ${part}` : part
    if (next.length <= budget) { cur = next; continue }
    push(cur)
    cur = ""
    if (part.length <= budget) { cur = part; continue }
    for (const word of part.split(" ")) {
      const n = cur ? `${cur} ${word}` : word
      if (n.length <= budget) cur = n
      else { push(cur); cur = word }
    }
  }
  push(cur)
  return lines
}

/** Height in device pixels of the strip `stampLabel` adds for this caption at this width and scale. */
export function stripHeight(caption: string, widthPx: number, scale: number): number {
  const k = Math.max(1, scale)
  return (wrapCaption(caption, widthPx / k).length * LINE_PX + 12) * k
}

/** Stamp `caption` above the PNG at `path`. Returns the strip height in device pixels. */
export async function stampLabel(path: string, caption: string, scale: number): Promise<number> {
  return stampBuffer(path, readFileSync(path), caption, scale)
}

/**
 * Replace an existing strip of `oldStripPx` device pixels with a fresh, wrapped one. Used once on captures stamped by
 * the single-line strip; the caller records the returned height so a second run never crops app pixels.
 */
export async function restampLabel(path: string, caption: string, scale: number, oldStripPx: number): Promise<number> {
  const meta = await sharp(path).metadata()
  if (!meta.width || !meta.height || meta.height <= oldStripPx) throw new Error(`${path}: cannot remove a ${oldStripPx}px strip from a ${meta.height}px image`)
  const body = await sharp(path).extract({ left: 0, top: oldStripPx, width: meta.width, height: meta.height - oldStripPx }).png().toBuffer()
  return stampBuffer(path, body, caption, scale)
}

async function stampBuffer(path: string, input: Buffer, caption: string, scale: number): Promise<number> {
  const meta = await sharp(input).metadata()
  if (!meta.width) return 0
  const k = Math.max(1, scale)
  const lines = wrapCaption(caption, meta.width / k)
  const h = (lines.length * LINE_PX + 12) * k
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;")
  const text = lines.map((l, i) => `<text x="${PAD_PX * k}" y="${(19 + i * LINE_PX) * k}" font-family="DejaVu Sans, sans-serif" font-size="${FONT_PX * k}" fill="#f9fafb">${esc(l)}</text>`).join("")
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${meta.width}" height="${h}"><rect width="100%" height="100%" fill="#1f2937"/>${text}</svg>`
  const buf = await sharp(input).extend({ top: h, background: "#1f2937" }).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer()
  writeFileSync(path, buf)
  return h
}
