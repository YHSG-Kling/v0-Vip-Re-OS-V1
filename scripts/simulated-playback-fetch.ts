/**
 * scripts/simulated-playback-fetch.ts — SIMULATED stored files for the playback probe (wave 159, round Y, lane Y1B).
 *
 * Since Y1B, the pre-listing sender does not take a status column's "ready" as a clip: before a video rides a touch it reads
 * the stored file through THE rendition reader (lib/video/playable-video.ts readVideoRendition — container, tracks, MEASURED
 * duration, the thumbnail FILE). A guard that drives the sender therefore needs files to probe. This module answers the
 * probe's ranged reads with genuine ISO BMFF bytes built here (ftyp + moov[mvhd, a picture trak, a sound trak] + mdat — the
 * same construction as scripts/wave159-v-guard.ts) and a PNG for an image address. NOTHING LEAVES THIS PROCESS: an address it
 * was not told to serve answers 404, so a guard can never reach the network through it.
 *
 * Every byte here is SIMULATED and every guard that uses it says so in its BLIND SPOTS.
 */

const box = (type: string, ...payload: Buffer[]) => { const body = Buffer.concat(payload); const h = Buffer.alloc(8); h.writeUInt32BE(8 + body.length, 0); h.write(type, 4, "latin1"); return Buffer.concat([h, body]) }
const fullbox = (type: string, ...payload: Buffer[]) => box(type, Buffer.from([0, 0, 0, 0]), ...payload)
function mvhd(durationMs: number) { const b = Buffer.alloc(96); b.writeUInt32BE(1000, 8); b.writeUInt32BE(durationMs, 12); return fullbox("mvhd", b) }
function tkhd(w: number, h: number) { const b = Buffer.alloc(80); b.writeUInt32BE(1, 8); b.writeUInt32BE(w * 65536, 72); b.writeUInt32BE(h * 65536, 76); return fullbox("tkhd", b) }
function trak(handler: "vide" | "soun", w = 0, h = 0) { const hd = Buffer.alloc(20); hd.write(handler, 4, "latin1"); return box("trak", tkhd(w, h), box("mdia", fullbox("hdlr", hd))) }

export interface SimulatedMp4 { durationMs?: number; video?: [number, number] | null; audio?: boolean; mdatBytes?: number }

/** A genuine (tiny) MP4: picture + sound tracks unless told otherwise, the stated duration in mvhd. */
export function simulatedMp4(o: SimulatedMp4 = {}): Buffer {
  const ftyp = box("ftyp", Buffer.from("isom\0\0\0\x01isomavc1", "latin1"))
  const traks = [o.video === null ? null : trak("vide", ...(o.video ?? [1920, 1080])), o.audio === false ? null : trak("soun")].filter(Boolean) as Buffer[]
  const moov = box("moov", mvhd(o.durationMs ?? 150_000), ...traks)
  const mdat = box("mdat", Buffer.alloc(o.mdatBytes ?? 120_000, 7))
  return Buffer.concat([ftyp, moov, mdat])
}

export const SIMULATED_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52])

type Served = { status: number; type: string; bytes: Buffer }
export type SimulatedPlaybackFetch = ((url: string, init?: { headers?: Record<string, string> | Headers | Array<[string, string]> }) => Promise<Response>) & {
  /** Every address the probe asked for, in order. */
  calls: string[]
  /** Serve (or replace) one address. */
  serve: (url: string, file: Served) => void
}

/**
 * A fetch for the playback probe. By default an address whose path ends in .mp4 / .mov / .m4v answers a SIMULATED MP4 (two
 * and a half minutes, picture + sound) and one ending in .png / .jpg / .jpeg / .webp answers a SIMULATED image. `files`
 * overrides any address (a broken file, a silent file, a 404). Anything else answers 404 — never the network.
 */
export function makeSimulatedPlaybackFetch(files: Record<string, Served> = {}, defaults: { video?: SimulatedMp4 } = {}): SimulatedPlaybackFetch {
  const table = new Map<string, Served>(Object.entries(files))
  const calls: string[] = []
  const pick = (url: string): Served | null => {
    if (table.has(url)) return table.get(url)!
    let path = url
    try { path = new URL(url).pathname } catch { /* not a URL — matched as given */ }
    if (/\.(mp4|mov|m4v)$/i.test(path)) return { status: 200, type: "video/mp4", bytes: simulatedMp4(defaults.video) }
    if (/\.(png|jpe?g|webp)$/i.test(path)) return { status: 200, type: /\.png$/i.test(path) ? "image/png" : /\.webp$/i.test(path) ? "image/webp" : "image/jpeg", bytes: SIMULATED_PNG }
    return null
  }
  const fn = (async (url: string, init?: { headers?: Record<string, string> | Headers | Array<[string, string]> }) => {
    calls.push(url)
    const f = pick(url)
    if (!f || f.status === 404) return new Response("SIMULATED: no file at this address", { status: 404, headers: { "content-type": "text/plain" } })
    if (f.status !== 200) return new Response(null, { status: f.status })
    const h = new Headers(init?.headers as never)
    const m = /bytes=(\d+)-(\d*)/.exec(h.get("range") ?? "")
    if (!m) return new Response(new Uint8Array(f.bytes), { status: 200, headers: { "content-type": f.type, "content-length": String(f.bytes.length) } })
    const start = Number(m[1]), end = Math.min(f.bytes.length - 1, m[2] ? Number(m[2]) : f.bytes.length - 1)
    const part = f.bytes.subarray(start, end + 1)
    return new Response(new Uint8Array(part), { status: 206, headers: { "content-type": f.type, "content-range": `bytes ${start}-${end}/${f.bytes.length}`, "content-length": String(part.length) } })
  }) as SimulatedPlaybackFetch
  fn.calls = calls
  fn.serve = (url, file) => { table.set(url, file) }
  return fn
}
