// lib/social/media-kind.ts — wave 160, lane PUB: the ONE answer to "what is this file, and what shape is it" for publishing.
// THE ORDER: the media record's stored kind → our storage object's metadata (read through the storage API) → the file extension
// → unknown. THE FILE IS NEVER FETCHED, not one byte, and a stored kind is never overwritten by a later source.
import { classifyMediaUrl } from "@/lib/video/media-variant-contract"
import { parseStorageObjectUrl } from "@/lib/storage/parse-object-url"

export type MediaKind = "image" | "video"
/** kind null = unknown: the caller holds the post and says why. width / height only where stored metadata has them. */
export interface MediaInfo { url: string; kind: MediaKind | null; width: number | null; height: number | null }

/** A recorded type or MIME → a kind; a word that names neither (social_post, template, document) → null, ask the next source. */
function kindFromType(type: string | null | undefined): MediaKind | null {
  const t = String(type ?? "").toLowerCase()
  if (/^image\/|thumbnail|poster/.test(t)) return "image"
  if (/video|reel/.test(t)) return "video"
  return /image|photo|graphic|floorplan|qr/.test(t) ? "image" : null
}

const size = (m: unknown): { width: number; height: number } | null => {
  const { width, height } = (m ?? {}) as { width?: unknown; height?: unknown }
  return Number(width) > 0 && Number(height) > 0 ? { width: Number(width), height: Number(height) } : null
}

/** Our storage object's metadata (never the URL itself). Null for anything that is not ours or cannot be read. */
async function storedObject(svc: any, url: string, storedType?: (url: string) => Promise<string | null>): Promise<{ contentType: string | null; metadata: unknown } | null> {
  if (storedType) return { contentType: await storedType(url), metadata: null }
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL
  if (!svc?.storage || !base || !url.startsWith(`${base}/storage/`)) return null
  const obj = parseStorageObjectUrl(url)
  if (!obj) return null
  const { data, error } = await svc.storage.from(obj.bucket).info(obj.objectPath)
  if (error) { console.error(`[media-kind] storage metadata unread for ${obj.objectPath}: ${error.message}`); return null }
  return { contentType: (data as { contentType?: string | null })?.contentType ?? null, metadata: (data as { metadata?: unknown })?.metadata }
}

/**
 * @param brokerageId whose media records may be read; null (the platform's own posts) reads none.
 * @param known       kinds the caller already holds from storage — they win.
 * A media record that cannot be READ refuses (nothing is guessed past it).
 */
export async function resolveMediaInfo(svc: any, brokerageId: string | null | undefined, urls: string[], known?: ReadonlyArray<MediaKind | null | undefined>, storedType?: (url: string) => Promise<string | null>): Promise<{ ok: true; media: MediaInfo[] } | { ok: false; error: string }> {
  let listing: any[] = [], videos: any[] = [], assets: any[] = []
  if (svc && brokerageId && urls.length) {
    const read = await Promise.all([
      svc.from("listing_media").select("file_url, media_type").eq("brokerage_id", brokerageId).in("file_url", urls),
      svc.from("ai_video_projects").select("video_url").eq("brokerage_id", brokerageId).in("video_url", urls),
      svc.from("marketing_assets").select("asset_url, asset_type, metadata").eq("brokerage_id", brokerageId).in("asset_url", urls),
    ])
    const refused = read.find((r) => r.error)
    if (refused) return { ok: false, error: `the media records could not be read (${refused.error.message})` }
    ;[listing, videos, assets] = read.map((r) => r.data ?? [])
  }
  const media: MediaInfo[] = []
  for (const [i, url] of urls.entries()) {
    const asset = assets.find((r) => r.asset_url === url)
    let kind: MediaKind | null = known?.[i]
      ?? (videos.some((r) => r.video_url === url) ? "video" : null)
      ?? kindFromType(listing.find((r) => r.file_url === url)?.media_type)
      ?? kindFromType(asset?.asset_type)
    let shape = size(asset?.metadata)
    const stored = !kind || !shape ? await storedObject(svc, url, storedType) : null
    kind = kind ?? kindFromType(stored?.contentType)
    shape = shape ?? size(stored?.metadata)
    const byName = classifyMediaUrl(url)
    media.push({ url, kind: kind ?? (byName === "unknown" ? null : byName), width: shape?.width ?? null, height: shape?.height ?? null })
  }
  return { ok: true, media }
}
