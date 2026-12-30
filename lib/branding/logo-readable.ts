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

/** THE TENANT'S OWN FOLDERS, and no other: `<brokerageId>/` or `teams/<one of ITS teams>/`. The platform's own pieces (no
 *  tenant) use `platform/`, which no tenant may. A team read that is refused holds. */
async function ownsLogoPath(path: string, brokerageId: string | null): Promise<boolean> {
  const [first, second, ...rest] = path.split("/")
  if (!brokerageId) return first === "platform" && !!second
  if (first === brokerageId) return !!second
  if (first !== "teams" || !second || !rest.length) return false
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { data, error } = await createServiceClient().from("teams").select("id").eq("id", second).eq("brokerage_id", brokerageId).maybeSingle()
  return !error && !!data
}

/** True when `url` is an object of our bucket inside this tenant's own folders. */
export async function logoBelongsTo(url: string, brokerageId: string | null): Promise<boolean> {
  const path = logoStoragePath(url)
  return !!path && ownsLogoPath(path, brokerageId)
}

/** The ONE read. One object per process (a module can be loaded twice, as import and require), so a guard can stand in for
 *  storage (scripts/logo-fetch-stub.ts). */
type LogoStorage = { read(url: string, brokerageId: string | null): Promise<Buffer | null> }
const shared = globalThis as unknown as { __vipLogoStorage?: LogoStorage }
export const logoStorage: LogoStorage = (shared.__vipLogoStorage ??= {
  async read(url, brokerageId) {
    const path = logoStoragePath(url)
    if (!path || !(await ownsLogoPath(path, brokerageId))) return null
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { data, error } = await createServiceClient().storage.from(BUCKET).download(path)
    if (error || !data) return null
    return Buffer.from(await data.arrayBuffer())
  },
})

// Only a READABLE answer is remembered (a re-upload is picked up at once); it is re-checked after ten minutes.
const readableUntil = new Map<string, number>()

export async function logoFileReadable(url: string, brokerageId: string | null): Promise<boolean> {
  const key = `${brokerageId}|${url}`
  if ((readableUntil.get(key) ?? 0) > Date.now()) return true
  try {
    const bytes = await logoStorage.read(url, brokerageId)
    if (!bytes || !(await decodesAsImage(bytes))) return false
    readableUntil.set(key, Date.now() + 10 * 60_000)
    return true
  } catch {
    return false
  }
}
