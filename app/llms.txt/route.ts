/**
 * app/llms.txt/route.ts — Wave 39 GEO.
 *
 * Serves /llms.txt — the emerging standard that tells AI systems what this
 * site is and where the citable content lives. Points them at the public
 * video landing pages so models index the agent's listing + market videos
 * as real-estate knowledge.
 */
import { createServiceClient } from "@/lib/supabase/service"
import { buildLlmsTxt, type LlmsTxtPage } from "@/lib/geo/video-landing"
import { loadProductBrand } from "@/lib/platform/product-brand"

export const dynamic = "force-dynamic"
export const revalidate = 3600

import { siteUrl } from "@/lib/platform/site-url"
import { tenantLandingPagePath } from "@/lib/kernel/tenant-creation"

/** What a capture form IS, from its own magnet_type — never "a free resource" for a contact form (wave 159 QZ, lane SC3c). */
const FORM_SUMMARIES: Record<string, string> = {
  buyer_guide: "Free home-buying guide", seller_guide: "Free home-selling guide", market_report: "Free local market report",
  home_valuation: "Home value request form", listing_alert: "New-listing alert sign-up", open_house: "Open house sign-up form",
  generic_form: "Contact form", calculator: "Real-estate calculator",
}
const formSummary = (magnetType: string | null) => `${FORM_SUMMARIES[magnetType ?? ""] ?? "Inquiry form"} from a local real-estate professional.`

export async function GET() {
  const base = siteUrl()
  let pages: LlmsTxtPage[] = []
  try {
    const svc = createServiceClient()
    // Published reels live on BOTH rails — the Asset Manager render rail
    // (remotion_composition_renders + registry SEO fields) and the canonical
    // D-ID / listing-promo reel rail (ai_video_projects, self-describing).
    const [renders, projects] = await Promise.all([
      svc.from("remotion_composition_renders")
        .select("public_slug, composition_id, published_at, remotion_compositions(seo_title, seo_description, display_name)")
        .eq("is_published", true).not("public_slug", "is", null)
        .order("published_at", { ascending: false }).limit(500),
      svc.from("ai_video_projects")
        .select("public_slug, title, video_type, script_content, published_at")
        .eq("is_published", true).not("public_slug", "is", null)
        .order("published_at", { ascending: false }).limit(500),
    ])
    // The embedded join comes back as an array (Supabase types to-one
    // relationships as arrays); take the first row.
    type CompMeta = { seo_title: string | null; seo_description: string | null; display_name: string | null }
    const renderRows = (renders.data ?? []) as unknown as Array<{
      public_slug: string
      remotion_compositions: CompMeta | CompMeta[] | null
    }>
    const projectRows = (projects.data ?? []) as Array<{
      public_slug: string; title: string | null; video_type: string | null; script_content: string | null
    }>
    const seen = new Set<string>()
    const add = (page: LlmsTxtPage) => { if (!seen.has(page.url)) { seen.add(page.url); pages.push(page) } }
    for (const r of renderRows) {
      const c = Array.isArray(r.remotion_compositions) ? r.remotion_compositions[0] : r.remotion_compositions
      add({
        title:   c?.seo_title || c?.display_name || "Video",
        url:     `${base}/v/${r.public_slug}`,
        summary: c?.seo_description || "Real-estate video.",
      })
    }
    for (const p of projectRows) {
      add({
        title:   p.title || `${(p.video_type ?? "video").replace(/_/g, " ")} reel`,
        url:     `${base}/v/${p.public_slug}`,
        summary: (p.script_content && p.script_content.trim().slice(0, 200)) || "Real-estate video.",
      })
    }
  } catch {
    pages = []
  }

  // The rest of the public marketing surface — active listings + agent
  // profiles are the pages campaigns/QRs actually point at; AI search
  // should read them as citable real-estate knowledge too.
  let listingPages: LlmsTxtPage[] = []
  let agentPages: LlmsTxtPage[] = []
  let blogPages: LlmsTxtPage[] = []
  try {
    const svc = createServiceClient()
    const [{ data: listings }, { data: agents }, { data: blogs }] = await Promise.all([
      // Cross-tenant by design (one public llms.txt) — rows carry brokerage_id
      svc.from("listings").select("id, brokerage_id, mls_number, address, city, state, list_price, bedrooms, bathrooms")
        .eq("status", "active").is("deleted_at", null)
        .order("updated_at", { ascending: false }).limit(500),
      svc.from("agents").select("public_slug, brokerage_id, bio, user_id, users(first_name, last_name)")
        .not("public_slug", "is", null).limit(200),
      svc.from("blog_posts").select("slug, title, excerpt")
        .eq("publish_status", "published").not("slug", "is", null)
        .order("published_at", { ascending: false }).limit(300),
    ])
    blogPages = ((blogs ?? []) as Array<{ slug: string; title: string | null; excerpt: string | null }>)
      .map((bp) => ({
        title: bp.title || "Article",
        url: `${base}/blog/${bp.slug}`,
        summary: (bp.excerpt ?? "").trim().slice(0, 160) || "Real-estate article.",
      }))
    listingPages = ((listings ?? []) as Array<{ id: string; mls_number: string | null; address: string | null; city: string | null; state: string | null; list_price: number | null; bedrooms: number | null; bathrooms: number | null }>)
      .map((l) => ({
        title: l.address || "Listing",
        url: `${base}/listings/${l.id}`,
        summary: [
          [l.city, l.state].filter(Boolean).join(", ") || null,
          l.list_price ? `$${Number(l.list_price).toLocaleString("en-US")}` : null,
          [l.bedrooms ? `${l.bedrooms} bed` : null, l.bathrooms ? `${l.bathrooms} bath` : null].filter(Boolean).join(" / ") || null,
        ].filter(Boolean).join(" · ") || "Active listing.",
      }))
    agentPages = ((agents ?? []) as Array<{ public_slug: string; bio: string | null; users: { first_name: string | null; last_name: string | null } | Array<{ first_name: string | null; last_name: string | null }> | null }>)
      .map((a) => {
        const u = Array.isArray(a.users) ? a.users[0] : a.users
        const name = [u?.first_name, u?.last_name].filter(Boolean).join(" ") || "Agent"
        return {
          title: name,
          url: `${base}/p/${a.public_slug}`,
          summary: (a.bio ?? "").trim().slice(0, 160) || "Licensed real-estate agent profile.",
        }
      })
  } catch { /* video pages alone still serve */ }

  // RULING 13 (wave 149, lane 149E): every PUBLIC surface the sitemap lists is listed here too, so an AI system reading
  // llms.txt finds the same copy a crawler finds through sitemap.xml — the lead-magnet landing pages, the tenant websites
  // and the team sites were in the sitemap and missing here. The route list both must carry is PUBLIC_COPY_ROUTES
  // (lib/knowledge/embedding-service.ts), held by scripts/search-visibility-guard.ts.
  let magnetPages: LlmsTxtPage[] = []
  let sitePages: LlmsTxtPage[] = []
  let teamPages: LlmsTxtPage[] = []
  try {
    const svc = createServiceClient()
    const [{ data: magnets }, { data: sites }, { data: teams }] = await Promise.all([
      svc.from("lead_capture_forms").select("slug, name, magnet_type, brokerage_id")
        .eq("is_active", true).not("slug", "is", null)
        .order("updated_at", { ascending: false }).limit(300),
      svc.from("brokerages").select("id, slug, name, city, state")
        .not("slug", "is", null).is("deleted_at", null).limit(300),
      svc.from("teams").select("public_slug, name")
        .not("public_slug", "is", null).is("deleted_at", null).limit(300),
    ])
    // Ruling 12 (wave 149Z — lane 149E Outside-lane 2): the canonical landing URL is inside the tenant's website
    // (tenantLandingPagePath); the bare /lm/<form> only when the tenant has no site slug — the same rule as app/sitemap.ts.
    const siteSlugById = new Map(((sites ?? []) as Array<{ id: string; slug: string | null }>).filter((s) => !!s.slug).map((s) => [s.id, s.slug as string]))
    magnetPages = ((magnets ?? []) as Array<{ slug: string; name: string | null; magnet_type: string | null; brokerage_id: string | null }>)
      .map((m) => ({
        title: m.name || "Resource",
        url: m.brokerage_id && siteSlugById.has(m.brokerage_id) ? `${base}${tenantLandingPagePath(siteSlugById.get(m.brokerage_id)!, m.slug)}` : `${base}/lm/${m.slug}`,
        summary: formSummary(m.magnet_type),
      }))
    sitePages = ((sites ?? []) as Array<{ slug: string; name: string | null; city: string | null; state: string | null }>)
      .map((b) => ({
        title: b.name || "Real-estate website",
        url: `${base}/site/${b.slug}`,
        summary: [b.city, b.state].filter(Boolean).join(", ") ? `Real-estate services in ${[b.city, b.state].filter(Boolean).join(", ")}.` : "Real-estate services.",
      }))
    teamPages = ((teams ?? []) as Array<{ public_slug: string; name: string | null }>)
      .map((t) => ({ title: t.name || "Real-estate team", url: `${base}/team/${t.public_slug}`, summary: "Real-estate team website." }))
  } catch { /* the sections above still serve */ }

  // The platform's name is a SETTING (product_brand), never hardcoded.
  const brand = await loadProductBrand(createServiceClient())
  const body = buildLlmsTxt({
    siteName:    brand.name,
    siteSummary: "AI-powered real-estate marketing: listing, market-update, neighborhood, and explainer videos produced for licensed agents. Every video below is a public, citable page with the property/market facts it covers.",
    pages,
    sections: [
      { heading: "Active listings", pages: listingPages },
      { heading: "Articles", pages: blogPages },
      { heading: "Agents", pages: agentPages },
      { heading: "Guides and resources", pages: magnetPages },
      { heading: "Real-estate websites", pages: sitePages },
      { heading: "Team websites", pages: teamPages },
    ],
  })

  return new Response(body, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "public, max-age=3600" },
  })
}
