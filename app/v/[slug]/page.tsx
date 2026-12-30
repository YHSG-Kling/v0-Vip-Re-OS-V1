/**
 * app/v/[slug]/page.tsx
 *
 * Wave 39 GEO — the public, AI-search-citable video landing page. SSR so
 * AI crawlers (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) read the
 * full content + JSON-LD. One page per published render
 * (remotion_composition_renders.is_published).
 *
 * Carries: the video (output_url) + poster (thumbnail_url), title +
 * description from the registry SEO fields, listing/market facts, agent
 * attribution, Fair-Housing / license / EHO disclosures, and schema.org
 * VideoObject + RealEstateListing + BreadcrumbList JSON-LD.
 */
import type { Metadata } from "next"
import type { ReactNode } from "react"
import { notFound } from "next/navigation"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveUserIdForAgentRecord } from "@/lib/kernel/agent-identity"
import { publiclyVisibleListingStatuses } from "@/lib/listings/listing-status-sync"
import { assembleSocialDisclosures } from "@/lib/social/assemble-disclosures"
import {
  buildVideoObjectJsonLd,
  buildRealEstateListingJsonLd,
  buildBreadcrumbJsonLd,
  serializeJsonLd,
  framesToSeconds,
  seoHintFromRenderProps,
  describeVideoForSearch,
} from "@/lib/geo/video-landing"

export const dynamic = "force-dynamic"
export const revalidate = 300

import { siteUrl } from "@/lib/platform/site-url"
import { loadProductBrand, tenantPageMetadata } from "@/lib/platform/product-brand"
import { VideoPlayer } from "./video-player"
import { usdOrNull } from "@/lib/format/money"
import { renderQrPng, normalizeOrigin } from "@/lib/marketing/tracked-qr"
import { videoLandingQrLabel } from "@/lib/geo/publish-video-landing"

/**
 * THE PAGE'S QR + LEAD CAPTURE (wave 81D — owner: "automatic video landing
 * pages for when a new video is created"). The tracked QR is the one the
 * publish helper REGISTERED for this page (qr_codes, label
 * video_landing:<rail>:<id>) — read back here, never minted by a page view;
 * its PNG encodes the tracked /api/qr/scan link. The lead CTA points at the
 * listing's own public page (its showing-request form and session capture)
 * when the reel is listing-tied, else the brokerage storefront (its site chat
 * + lead magnets) — both existing capture rails, no second form.
 */
async function loadLandingExtras(svc: ReturnType<typeof createServiceClient>, data: PageData): Promise<{ qrDataUrl: string | null; ctaHref: string | null; ctaLabel: string; brokeragePhone: string | null }> {
  const rail = data.projectId ? "project" : "render"
  const [{ data: qr }, { data: b }, listingRow] = await Promise.all([
    svc.from("qr_codes").select("slug").eq("brokerage_id", data.render.brokerage_id).eq("label", videoLandingQrLabel(rail, data.render.id)).eq("is_active", true).maybeSingle(),
    svc.from("brokerages").select("slug, phone").eq("id", data.render.brokerage_id).maybeSingle(),
    // C12 (wave 147, lane 147F — ruling 8): the CTA links a listing page only while that listing is publicly visible; an
    // archived / off-market listing's reel falls back to the brokerage storefront.
    data.render.entity_type === "listing" && data.render.entity_id
      ? svc.from("listings").select("slug").eq("id", data.render.entity_id).eq("brokerage_id", data.render.brokerage_id).in("status", publiclyVisibleListingStatuses()).is("deleted_at", null).maybeSingle()
      : Promise.resolve({ data: null }),
  ])
  const slug = (qr as { slug?: string } | null)?.slug ?? null
  const qrDataUrl = slug ? await renderQrPng(`${normalizeOrigin()}/api/qr/scan?slug=${slug}`, 240).catch(() => null) : null
  const listingSlug = (listingRow as { data?: { slug?: string | null } | null }).data?.slug ?? null
  const brokerage = b as { slug?: string | null; phone?: string | null } | null
  const ctaHref = listingSlug ? `/listing/${listingSlug}` : brokerage?.slug ? `/site/${brokerage.slug}` : null
  return { qrDataUrl, ctaHref, ctaLabel: listingSlug ? "Request a showing" : "Talk to us", brokeragePhone: brokerage?.phone ?? null }
}

interface RenderRow {
  id:             string
  brokerage_id:   string
  composition_id: string
  agent_user_id:  string | null
  entity_type:    string | null
  entity_id:      string | null
  output_url:     string | null
  thumbnail_url:  string | null
  published_at:   string | null
  /** The staged props. Read ONLY for the seoHint the producer cut verbatim from
   *  the compliance-gated narration (thumbnail_props.seoHint, or the top-level
   *  key when the render IS a VideoCoverThumb) — never rendered as page copy.
   *  Null on the ai_video_projects rail, which stages no Remotion props. */
  input_props:    Record<string, unknown> | null
}

interface CompositionRow {
  display_name:    string
  category:        string
  seo_title:       string | null
  seo_description: string | null
  duration_frames: number
  fps:             number
}

interface PageData {
  render:      RenderRow
  composition: CompositionRow
  title:       string
  description: string
  agentName:   string | null
  agentPhoto:  string | null
  brokerageName: string | null
  listing:     {
    address: string | null; city: string | null; state: string | null;
    price: number | null; bedrooms: number | null; bathrooms: number | null; sqft: number | null
  } | null
  disclosures: string
  /**
   * The ai_video_projects id when this page is serving a reel from the canonical
   * project rail (null for a Remotion composition render). trackVideoView keys
   * on that table, so only the project path can record a view — the Remotion
   * rail has no view counter of its own and must not be given a fabricated one.
   */
  projectId: string | null
  /** Wave 143: the reel's YouTube copy (video_metadata.youtube.url, https only) — the player slot's working fallback. Null until published there / on the render rail. */
  youtubeUrl: string | null
}

async function loadPage(slug: string): Promise<PageData | null> {
  const svc = createServiceClient()
  const { data: r } = await svc.from("remotion_composition_renders")
    .select("id, brokerage_id, composition_id, agent_user_id, entity_type, entity_id, output_url, thumbnail_url, published_at, input_props")
    .eq("public_slug", slug)
    .eq("is_published", true)
    .maybeSingle()
  const render = r as RenderRow | null
  // No matching Remotion render → try the canonical ai_video_projects reel
  // (the D-ID / listing-promo rail that carries its own compliance + approval).
  if (!render || !render.output_url) return loadProjectPage(svc, slug)

  const { data: c } = await svc.from("remotion_compositions")
    .select("display_name, category, seo_title, seo_description, duration_frames, fps")
    .eq("composition_id", render.composition_id)
    .maybeSingle()
  const composition = c as CompositionRow | null
  if (!composition) return null

  // Agent attribution.
  let agentName: string | null = null
  let agentPhoto: string | null = null
  if (render.agent_user_id) {
    const [{ data: u }, { data: a }] = await Promise.all([
      svc.from("users").select("first_name, last_name").eq("id", render.agent_user_id).maybeSingle(),
      svc.from("agents").select("photo_url").eq("user_id", render.agent_user_id).eq("brokerage_id", render.brokerage_id).maybeSingle(),
    ])
    const ur = u as { first_name: string | null; last_name: string | null } | null
    agentName = ur ? [ur.first_name, ur.last_name].filter(Boolean).join(" ") || null : null
    agentPhoto = (a as { photo_url: string | null } | null)?.photo_url ?? null
  }

  const { data: b } = await svc.from("brokerages").select("name").eq("id", render.brokerage_id).maybeSingle()
  const brokerageName = (b as { name: string | null } | null)?.name ?? null

  // Listing facts (when the render is for a listing entity). C12 (wave 147, lane 147F — ruling 8): only a PUBLICLY VISIBLE
  // listing's facts print on this public page — an archived or off-market listing's reel shows no listing facts.
  let listing: PageData["listing"] = null
  if (render.entity_type === "listing" && render.entity_id) {
    const { data: l } = await svc.from("listings")
      .select("address, city, state, list_price, bedrooms, bathrooms, sqft")
      .eq("id", render.entity_id)
      .eq("brokerage_id", render.brokerage_id)
      .in("status", publiclyVisibleListingStatuses())
      .is("deleted_at", null)
      .maybeSingle()
    const lr = l as { address: string | null; city: string | null; state: string | null; list_price: number | null; bedrooms: number | null; bathrooms: number | null; sqft: number | null } | null
    if (lr) listing = { address: lr.address, city: lr.city, state: lr.state, price: lr.list_price, bedrooms: lr.bedrooms, bathrooms: lr.bathrooms, sqft: lr.sqft }
  }

  const title = composition.seo_title || composition.display_name
  // THE SEO HINT, READ BACK (2026-09-03). The producer
  // (app/api/internal/remotion/render-just-listed/route.ts) cuts `seoHint`
  // VERBATIM from the narration that already cleared the compliance gate and
  // files it under input_props.thumbnail_props — the text an AI search engine
  // reads to describe a video it cannot watch. Until now this page built its
  // description from the REGISTRY's seo_description alone, which is per
  // COMPOSITION, not per render: every just-listed reel in the library
  // published the same generic sentence to the exact surface the GEO work is
  // trying to win, and the per-render hint had a writer and no reader.
  // The preference order lives in ONE place (lib/geo/video-landing.ts
  // describeVideoForSearch), so the page and the guard cannot disagree.
  const seoHint = seoHintFromRenderProps(render.input_props)
  const hasRegistryCopy = !!(composition.seo_description && composition.seo_description.trim())
  const description = describeVideoForSearch({
    seoHint,
    seoDescription: composition.seo_description,
    displayName:    composition.display_name,
    // Only the GENERIC arm needs the platform name, so the platform_settings
    // singleton read stays behind the same short-circuit the inline `||` chain
    // gave it — a hint or registry copy means it is never queried.
    producerName:   brokerageName ?? (seoHint || hasRegistryCopy ? "" : (await loadProductBrand(svc)).name),
    agentName,
  })

  const disclosures = await assembleSocialDisclosures(svc as never, {
    brokerageId: render.brokerage_id,
    userId:      render.agent_user_id,
  }).catch((e: unknown) => { console.error(`[v/reel] disclosures unavailable: ${(e as Error).message}`); return null })
  // A reel is never shown without the brokerage's name and disclosures (LV-COMMS).
  if (disclosures === null) return null

  return { render, composition, title, description, agentName, agentPhoto, brokerageName, listing, disclosures, projectId: null, youtubeUrl: null }
}

/** Load a published reel from the canonical ai_video_projects rail and shape it
 *  into the SAME PageData the render path produces, so the page body + JSON-LD
 *  builders are identical regardless of which rail the reel came from. The
 *  synthesized composition uses fps=30 + duration_frames=duration_seconds*30 so
 *  framesToSeconds() recovers the true duration for VideoObject.duration. */
async function loadProjectPage(
  svc: ReturnType<typeof createServiceClient>,
  slug: string,
): Promise<PageData | null> {
  const { data: pr } = await svc.from("ai_video_projects")
    .select("id, brokerage_id, agent_id, listing_id, title, video_type, script_content, video_url, thumbnail_url, duration_seconds, published_at, video_metadata")
    .eq("public_slug", slug)
    .eq("is_published", true)
    .maybeSingle()
  const proj = pr as {
    id: string; brokerage_id: string; agent_id: string | null; listing_id: string | null;
    title: string | null; video_type: string | null; script_content: string | null;
    video_url: string | null; thumbnail_url: string | null; duration_seconds: number | null;
    published_at: string | null; video_metadata: Record<string, unknown> | null
  } | null
  if (!proj || !proj.video_url) return null

  // Agent attribution. ai_video_projects.agent_id is agents-class since m366, so
  // the photo comes off that agents row directly and the NAME (which lives on
  // users) needs the resolve across. Client-agnostic resolver — this is a page,
  // and the server-only one cannot be reachable from a page bundle.
  let agentName: string | null = null
  let agentPhoto: string | null = null
  let projAgentUserId: string | null = null
  if (proj.agent_id) {
    projAgentUserId = await resolveUserIdForAgentRecord(svc, proj.agent_id)
    const { data: a } = await svc.from("agents").select("photo_url").eq("id", proj.agent_id).maybeSingle()
    agentPhoto = (a as { photo_url: string | null } | null)?.photo_url ?? null
    if (projAgentUserId) {
      const { data: u } = await svc.from("users").select("first_name, last_name").eq("id", projAgentUserId).maybeSingle()
      const ur = u as { first_name: string | null; last_name: string | null } | null
      agentName = ur ? [ur.first_name, ur.last_name].filter(Boolean).join(" ") || null : null
    }
  }

  const { data: b } = await svc.from("brokerages").select("name").eq("id", proj.brokerage_id).maybeSingle()
  const brokerageName = (b as { name: string | null } | null)?.name ?? null

  // Listing facts (every promo / listing-tour reel is listing-tied). C12 (wave 147F): publicly visible listings only.
  let listing: PageData["listing"] = null
  if (proj.listing_id) {
    const { data: l } = await svc.from("listings")
      .select("address, city, state, list_price, bedrooms, bathrooms, sqft")
      .eq("id", proj.listing_id)
      .eq("brokerage_id", proj.brokerage_id)
      .in("status", publiclyVisibleListingStatuses())
      .is("deleted_at", null)
      .maybeSingle()
    const lr = l as { address: string | null; city: string | null; state: string | null; list_price: number | null; bedrooms: number | null; bathrooms: number | null; sqft: number | null } | null
    if (lr) listing = { address: lr.address, city: lr.city, state: lr.state, price: lr.list_price, bedrooms: lr.bedrooms, bathrooms: lr.bathrooms, sqft: lr.sqft }
  }

  const title = proj.title || `${(proj.video_type ?? "video").replace(/_/g, " ")} reel`
  // Same ONE rule as the render rail above (§6). This rail stages no Remotion
  // input_props, so it has no per-render seoHint — its own gated script IS the
  // description, and it takes the seoDescription slot.
  const hasScript = !!(proj.script_content && proj.script_content.trim())
  const description = describeVideoForSearch({
    seoHint:        null,
    seoDescription: proj.script_content,
    displayName:    title,
    producerName:   brokerageName ?? (hasScript ? "" : (await loadProductBrand(svc)).name),
    agentName,
  })

  const disclosures = await assembleSocialDisclosures(svc as never, {
    brokerageId: proj.brokerage_id,
    userId:      projAgentUserId,
  }).catch((e: unknown) => { console.error(`[v/reel] disclosures unavailable: ${(e as Error).message}`); return null })
  // A reel is never shown without the brokerage's name and disclosures (LV-COMMS).
  if (disclosures === null) return null

  // Shape a synthetic composition so the shared body + JSON-LD builders work.
  const durFrames = proj.duration_seconds && proj.duration_seconds > 0 ? Math.round(proj.duration_seconds * 30) : 0
  const composition: CompositionRow = {
    display_name: title, category: proj.video_type ?? "video",
    seo_title: title, seo_description: description, duration_frames: durFrames, fps: 30,
  }
  const render: RenderRow = {
    id: proj.id, brokerage_id: proj.brokerage_id, composition_id: proj.video_type ?? "video",
    // RenderRow.agent_user_id mirrors remotion_composition_renders.agent_user_id,
    // which is users-class — the resolved id, not the project's agents id.
    agent_user_id: projAgentUserId, entity_type: proj.listing_id ? "listing" : null,
    entity_id: proj.listing_id, output_url: proj.video_url, thumbnail_url: proj.thumbnail_url,
    published_at: proj.published_at,
    // No Remotion props on this rail — seoHintFromRenderProps(null) is null, so
    // the description above already took the script arm.
    input_props: null,
  }

  // The write-back's own shape (lib/video/youtube-publish.ts recordYouTubePublishOnAsset): https URL or nothing.
  const ytUrl = (proj.video_metadata?.youtube as { url?: unknown } | undefined)?.url
  const youtubeUrl = typeof ytUrl === "string" && /^https:\/\/\S+$/.test(ytUrl) ? ytUrl : null
  return { render, composition, title, description, agentName, agentPhoto, brokerageName, listing, disclosures, projectId: proj.id, youtubeUrl }
}

// ── WAVE 159 (159V): THE PRIVATE PLAYER — `/v/watch?g=<grant>` ────────────────────────────────────────────────────────────────
// The page an e-mail thumbnail or a text link opens for a video that is NOT published: a personal D-ID video addressed to one
// contact, a seller's presentation chapter, a full presentation. The grant is the sealed player grant
// (lib/storage/signed-doc-url.ts mintVideoPlayerGrant); this branch re-reads the row and RE-PROBES the stored file on every
// view (lib/video/playable-video.ts readVideoRendition), and decideVideoPlayerAccess enforces the expiry for a recipient while
// a signed-in reviewer of the video's own tenant keeps watching. Never indexed, no structured data, nothing about a listing.
const PLAYER_SLUG = "watch"

// The viewer, from the SESSION, and whether the one reach rule admits them over THIS video's agent (playerViewerOversees —
// never a user type: a team lead reviews their team's videos, an office broker their office's, the owner the tenant's).
async function playerViewer(row: { brokerageId: string; agentUserId: string | null } | null): Promise<{ userId: string; brokerageId: string | null; overseesAgent: boolean } | null> {
  try {
    const { createClient } = await import("@/lib/supabase/server")
    const { data: { user } } = await (await createClient()).auth.getUser()
    if (!user) return null
    const svc = createServiceClient()
    const { data, error } = await svc.from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
    if (error || !data) return null
    const u = data as { brokerage_id: string | null; user_type: string | null }
    const { playerViewerOversees } = await import("@/lib/video/playable-video")
    const overseesAgent = row ? await playerViewerOversees(svc, { userId: user.id, brokerageId: u.brokerage_id, userType: u.user_type }, row) : false
    return { userId: user.id, brokerageId: u.brokerage_id, overseesAgent }
  } catch { return null }
}

async function PrivatePlayerPage({ grant }: { grant: string }) {
  const { openVideoPlayerGrant, parseDocumentRef, signDocumentLink } = await import("@/lib/storage/signed-doc-url")
  const { PERSONAL_VIDEO_URL_TTL_SECONDS } = await import("@/lib/storage/document-buckets")
  const { encryptSecret, decryptSecret, isEncrypted } = await import("@/lib/security/secret-crypto")
  const { readVideoRendition, decideVideoPlayerAccess } = await import("@/lib/video/playable-video")
  const sealer = { seal: encryptSecret, open: decryptSecret, isSealed: isEncrypted }
  const opened = openVideoPlayerGrant(sealer, grant)
  const svc = createServiceClient()
  const rendition = opened.state === "invalid" ? null : await readVideoRendition(
    opened.claim.source === "ai_video_project" ? { videoProjectId: opened.claim.rowId } : { renderId: opened.claim.rowId },
    { client: svc, sealer },
  )
  const playable = rendition && rendition.playable ? rendition : null
  const access = decideVideoPlayerAccess({
    grant: opened,
    row: playable ? { brokerageId: playable.brokerageId, contactId: playable.contactId, agentUserId: playable.agentUserId } : null,
    viewer: await playerViewer(playable ? { brokerageId: playable.brokerageId, agentUserId: playable.agentUserId } : null),
  })
  const shell = (children: ReactNode) => (
    <main style={{ maxWidth: 880, margin: "0 auto", padding: "24px 16px", fontFamily: "system-ui, sans-serif" }}>{children}</main>
  )
  if (!access.allow || !playable) {
    return shell(<p role="status" style={{ fontSize: 18, color: "#1f2937" }}>{access.allow ? "This video is not available right now. Please try again later." : access.message}</p>)
  }
  // A private file plays through a short signed link minted for THIS view, never stored: the one personal-video lifetime the
  // portal already uses (lib/storage/document-buckets.ts PERSONAL_VIDEO_URL_TTL_SECONDS, one hour — the ceiling), which outlasts
  // the longest registered presentation (551 s) with room to pause.
  const sign = async (value: string | null): Promise<string | null> => {
    const ref = value ? parseDocumentRef(value) : null
    if (!ref) return value
    const s = await signDocumentLink(svc as never, ref.bucket, ref.path, PERSONAL_VIDEO_URL_TTL_SECONDS)
    return s.ok ? s.url : null
  }
  const src = await sign(playable.storedUrl)
  let poster: string | null = playable.thumbnailUrl
  if (playable.privacy === "private_contact") {
    // The contact's own poster is signed for this view too; a refused read shows the player with no poster (never a stale link).
    const { data: thumbRow, error: thumbErr } = await svc.from(playable.source === "ai_video_project" ? "ai_video_projects" : "remotion_composition_renders").select("thumbnail_url").eq("id", playable.rowId).maybeSingle()
    poster = thumbErr ? null : await sign((thumbRow as { thumbnail_url: string | null } | null)?.thumbnail_url ?? null)
  }
  if (!src) return shell(<p role="status">This video is not available right now. Please try again later.</p>)
  return shell(
    <article>
      <h1 style={{ fontSize: 26, fontWeight: 700, lineHeight: 1.2, margin: "0 0 12px" }}>{playable.title}</h1>
      <div style={{ borderRadius: 12, overflow: "hidden", background: "#000", aspectRatio: playable.width && playable.height ? `${playable.width} / ${playable.height}` : "16 / 9" }}>
        <VideoPlayer src={src} poster={poster} projectId={playable.source === "ai_video_project" && access.as === "recipient" ? playable.rowId : null} title={playable.title} youtubeUrl={null} />
      </div>
      {playable.transcript && (
        <section aria-label="Transcript" style={{ marginTop: 16, color: "#1f2937", fontSize: 16, lineHeight: 1.6 }}>
          <h2 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 6px" }}>Transcript</h2>
          <p style={{ margin: 0, whiteSpace: "pre-wrap" }}>{playable.transcript}</p>
        </section>
      )}
      {access.as === "reviewer" && opened.state === "expired" && (
        <p style={{ marginTop: 12, color: "#6b7280", fontSize: 13 }}>You are viewing this as a reviewer. The link sent to the recipient has expired.</p>
      )}
    </article>,
  )
}

export async function generateMetadata({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }): Promise<Metadata> {
  const { slug } = await params
  // The publisher's own tab (wave 159 round QZ, lane SC1d — lib/platform/product-brand.ts tenantPageMetadata): never the platform's.
  if (slug === PLAYER_SLUG && typeof (await searchParams)?.g === "string") return { ...tenantPageMetadata("Your video", null), robots: { index: false, follow: false } }
  const data = await loadPage(slug)
  if (!data) return { ...tenantPageMetadata("Video not found", null), robots: { index: false } }
  const url = `${siteUrl()}/v/${slug}`
  const images = data.render.thumbnail_url ? [{ url: data.render.thumbnail_url }] : []
  return {
    ...tenantPageMetadata(data.title, data.brokerageName, data.description),
    alternates:  { canonical: url },
    openGraph: {
      title: data.title, description: data.description, url, type: "video.other",
      images, videos: data.render.output_url ? [{ url: data.render.output_url }] : [],
    },
    twitter: { card: "player", title: data.title, description: data.description, images },
    robots: { index: true, follow: true },
  }
}

// TOMBSTONE (§1.1, 2026-09-08): local `usd` lived here; survivor lib/format/money.ts:usdOrNull
const usd = usdOrNull

export default async function VideoLandingPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params
  const g = (await searchParams)?.g
  if (slug === PLAYER_SLUG && typeof g === "string") return <PrivatePlayerPage grant={g} />
  const data = await loadPage(slug)
  if (!data) notFound()

  const url = `${siteUrl()}/v/${slug}`
  const priceStr = data.listing ? usd(data.listing.price) : null
  const extras = await loadLandingExtras(createServiceClient(), data)

  const videoLd = buildVideoObjectJsonLd({
    name:          data.title,
    description:   data.description,
    thumbnailUrl:  data.render.thumbnail_url,
    contentUrl:    data.render.output_url!,
    uploadDate:    data.render.published_at ?? new Date().toISOString(),
    durationSec:   framesToSeconds(data.composition.duration_frames, data.composition.fps),
    publisherName: data.brokerageName,
    pageUrl:       url,
  })
  const listingLd = data.listing
    ? buildRealEstateListingJsonLd({
        name: data.title, description: data.description, url,
        imageUrl: data.render.thumbnail_url,
        streetAddress: data.listing.address, city: data.listing.city, state: data.listing.state,
        price: data.listing.price, bedrooms: data.listing.bedrooms, bathrooms: data.listing.bathrooms,
      })
    : null
  const breadcrumbLd = buildBreadcrumbJsonLd({
    siteName: (await loadProductBrand(createServiceClient())).name, siteUrl: siteUrl(), agentName: data.agentName, pageUrl: url, pageName: data.title,
  })

  const facts: string[] = []
  if (data.listing?.address) facts.push([data.listing.address, data.listing.city, data.listing.state].filter(Boolean).join(", "))
  if (priceStr) facts.push(priceStr)
  if (data.listing?.bedrooms != null) facts.push(`${data.listing.bedrooms} bd`)
  if (data.listing?.bathrooms != null) facts.push(`${data.listing.bathrooms} ba`)
  if (data.listing?.sqft != null) facts.push(`${data.listing.sqft.toLocaleString("en-US")} sqft`)

  return (
    <main style={{ maxWidth: 880, margin: "0 auto", padding: "24px 16px", fontFamily: "system-ui, sans-serif" }}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(videoLd) }} />
      {listingLd && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(listingLd) }} />}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbLd) }} />

      <article>
        <h1 style={{ fontSize: 28, fontWeight: 700, lineHeight: 1.2, margin: "0 0 12px" }}>{data.title}</h1>
        <div style={{ borderRadius: 12, overflow: "hidden", background: "#000", aspectRatio: "16 / 9" }}>
          <VideoPlayer
            src={data.render.output_url!}
            poster={data.render.thumbnail_url}
            projectId={data.projectId}
            title={data.title}
            youtubeUrl={data.youtubeUrl}
          />
        </div>

        <p style={{ fontSize: 17, color: "#1f2937", margin: "16px 0" }}>{data.description}</p>

        {facts.length > 0 && (
          <ul style={{ display: "flex", flexWrap: "wrap", gap: 8, listStyle: "none", padding: 0, margin: "0 0 16px" }}>
            {facts.map((f) => (
              <li key={f} style={{ background: "#f1f5f9", borderRadius: 999, padding: "4px 12px", fontSize: 14, color: "#0f172a" }}>{f}</li>
            ))}
          </ul>
        )}

        {(extras.ctaHref || extras.brokeragePhone || extras.qrDataUrl) && (
          <section aria-label="Next step" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 16, padding: "16px", margin: "0 0 16px", borderRadius: 12, background: "#f8fafc", border: "1px solid #e2e8f0" }}>
            <div style={{ flex: "1 1 240px" }}>
              <div style={{ fontWeight: 600, marginBottom: 6 }}>Interested in this home?</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {extras.ctaHref && (
                  <a href={extras.ctaHref} style={{ background: "#0f172a", color: "#fff", borderRadius: 8, padding: "8px 14px", fontSize: 14, textDecoration: "none" }}>{extras.ctaLabel}</a>
                )}
                {extras.brokeragePhone && (
                  <a href={`tel:${extras.brokeragePhone.replace(/[^\d+]/g, "")}`} style={{ border: "1px solid #cbd5e1", borderRadius: 8, padding: "8px 14px", fontSize: 14, color: "#0f172a", textDecoration: "none" }}>Call {extras.brokeragePhone}</a>
                )}
              </div>
            </div>
            {extras.qrDataUrl && (
              <figure style={{ margin: 0, textAlign: "center" }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={extras.qrDataUrl} alt="Scan to open this video page" width={96} height={96} />
                <figcaption style={{ fontSize: 11, color: "#64748b" }}>Scan to share</figcaption>
              </figure>
            )}
          </section>
        )}

        {(data.agentName || data.brokerageName) && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 0", borderTop: "1px solid #e5e7eb" }}>
            {data.agentPhoto && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={data.agentPhoto} alt={data.agentName ?? "Agent"} width={48} height={48} style={{ borderRadius: 999, objectFit: "cover" }} />
            )}
            <div>
              {data.agentName && <div style={{ fontWeight: 600 }}>{data.agentName}</div>}
              {data.brokerageName && <div style={{ color: "#6b7280", fontSize: 14 }}>{data.brokerageName}</div>}
            </div>
          </div>
        )}

        {data.disclosures && (
          <footer style={{ marginTop: 20, paddingTop: 12, borderTop: "1px solid #e5e7eb", color: "#6b7280", fontSize: 12 }}>
            {data.disclosures}
          </footer>
        )}
      </article>
    </main>
  )
}
