/**
 * OI-W160-13 — a logo ON FILE is not a logo on the piece: the file must download and decode as an image. Checked at upload
 * and again when a piece is rendered, failing closed (anything unreadable holds the piece).
 */

export const LOGO_UNREADABLE = "Your logo file can't be read; re-upload it."

export async function decodesAsImage(bytes: Buffer): Promise<boolean> {
  try {
    const sharp = (await import("sharp")).default
    const meta = await sharp(bytes).metadata()
    return !!meta.width && !!meta.height
  } catch {
    return false
  }
}

// Only a READABLE answer is remembered (a re-upload is picked up at once); it is re-checked after ten minutes.
const readableUntil = new Map<string, number>()

export async function logoFileReadable(url: string): Promise<boolean> {
  if (!/^https:\/\//i.test(url)) return false
  if ((readableUntil.get(url) ?? 0) > Date.now()) return true
  try {
    // A plain GET of the tenant's own file, not a provider call: the compliance gate reaches this from read-only previews, which
    // must write nothing (callConnector books an api_response_logs row). Address literals and internal names are never fetched.
    if (/^(\[|[\d.]+$|localhost$)|\.(local|internal)$/i.test(new URL(url).hostname)) return false
    const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
    if (!res.ok || !(await decodesAsImage(Buffer.from(await res.arrayBuffer())))) return false
    readableUntil.set(url, Date.now() + 10 * 60_000)
    return true
  } catch {
    return false
  }
}
