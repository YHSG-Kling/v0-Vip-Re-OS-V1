/**
 * OI-W160-13 — a logo ON FILE is not a logo on the piece: it must be an image we can verify. A logo is an object in OUR
 * `brokerage-assets` bucket, read through the storage client and decoded — at upload and again when a piece is rendered,
 * failing closed. Any other address (external, legacy) is HELD and NEVER fetched: a server-side request to a tenant-typed
 * URL is an SSRF door. Nothing here writes, so read-only previews that reach the compliance gate stay read-only.
 */
export const LOGO_UNREADABLE = "Your logo file can't be read. Re-upload your logo so we can verify it."
const BUCKET = "brokerage-assets"

export async function decodesAsImage(bytes: Buffer): Promise<boolean> {
  try {
    const sharp = (await import("sharp")).default
    const meta = await sharp(bytes).metadata()
    return !!meta.width && !!meta.height
  } catch {
    return false
  }
}

/** The object path when `url` is a public object of our bucket on our own project, else null. */
export function logoStoragePath(url: string): string | null {
  try {
    const own = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "")
    const u = new URL(url)
    const prefix = `/storage/v1/object/public/${BUCKET}/`
    if (u.origin !== own.origin || !u.pathname.startsWith(prefix)) return null
    const path = decodeURIComponent(u.pathname.slice(prefix.length))
    return path && !path.split("/").includes("..") ? path : null
  } catch {
    return null
  }
}

/** The ONE read. One object per process (a module can be loaded twice, as import and require), so a guard can stand in for
 *  storage (scripts/logo-fetch-stub.ts). */
type LogoStorage = { read(url: string): Promise<Buffer | null> }
const shared = globalThis as unknown as { __vipLogoStorage?: LogoStorage }
export const logoStorage: LogoStorage = (shared.__vipLogoStorage ??= {
  async read(url) {
    const path = logoStoragePath(url)
    if (!path) return null
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { data, error } = await createServiceClient().storage.from(BUCKET).download(path)
    if (error || !data) return null
    return Buffer.from(await data.arrayBuffer())
  },
})

// Only a READABLE answer is remembered (a re-upload is picked up at once); it is re-checked after ten minutes.
const readableUntil = new Map<string, number>()

export async function logoFileReadable(url: string): Promise<boolean> {
  if ((readableUntil.get(url) ?? 0) > Date.now()) return true
  try {
    const bytes = await logoStorage.read(url)
    if (!bytes || !(await decodesAsImage(bytes))) return false
    readableUntil.set(url, Date.now() + 10 * 60_000)
    return true
  } catch {
    return false
  }
}
