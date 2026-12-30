/**
 * OI-W160-13 — a logo ON FILE is not a logo on the piece: the file must download and decode as an image. Checked at upload
 * and again when a piece is rendered, failing closed (anything unreadable holds the piece).
 */
import { callConnector } from "@/lib/agentic-os/connector-gateway"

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
    const res = await callConnector<Buffer>({
      connector: "asset-download", baseUrl: "", path: "", url,
      method: "GET", auth: { style: "none" }, responseType: "arraybuffer", timeoutMs: 10_000,
    })
    if (!res.ok || !res.data || !(await decodesAsImage(Buffer.from(res.data)))) return false
    readableUntil.set(url, Date.now() + 10 * 60_000)
    return true
  } catch {
    return false
  }
}
