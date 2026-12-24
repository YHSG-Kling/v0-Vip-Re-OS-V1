import { Suspense } from "react"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import MarketingStudioClient from "./marketing-studio-client"

export const dynamic = "force-dynamic"

export const metadata = {
  title: "Marketing Studio | Dashboard",
  description: "Unified marketing command center for campaigns, assets, and content scheduling",
}

const VALID_TABS = [
  "ad-os", "overview", "campaigns", "assets", "calendar",
  "newsletters", "qr", "mail", "blog",
  "podcast", "omnichannel", "ops", "lab", "command", "calculators",
] as const
// Wave 159 (159K2): a retired tab's old link lands on the tab that absorbed it. The Registry tab was merged into the Command
// Center ("Link to a campaign"), so a bookmarked ?tab=registry opens the Command tab instead of falling back to the overview.
const RETIRED_TABS: Partial<Record<string, (typeof VALID_TABS)[number]>> = { registry: "command" }

function normalizeTab(raw: string | string[] | undefined): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw
  if (typeof candidate === "string" && (VALID_TABS as readonly string[]).includes(candidate)) {
    return candidate
  }
  const absorbedBy = typeof candidate === "string" && Object.prototype.hasOwnProperty.call(RETIRED_TABS, candidate) ? RETIRED_TABS[candidate] : undefined
  return absorbedBy ?? "overview"
}

// `?campaign=<uuid>` is MINTED by the ops panel on this very page
// (components/marketing-ops-panel.tsx "Review →" / "Launch →") and, until
// 2026-09-03, read by nothing: the link reloaded the studio on the overview tab
// and the campaign it named was never opened. Anything that is not a uuid is
// dropped here so the client never sees an unvalidated id.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function normalizeCampaignId(raw: string | string[] | undefined): string | null {
  const candidate = Array.isArray(raw) ? raw[0] : raw
  return typeof candidate === "string" && UUID_RE.test(candidate) ? candidate : null
}

// `?design=gallery&for=<purpose>&listing=<uuid>` (wave 159 round QZ, lane QT — owner: "template gallery should be used in the
// app"): a listing page, a contact, the brand kit, the Academy or the command palette opens the Design Studio's gallery here,
// on the Command tab where the studio lives. Only the SHAPE is checked here (a short lowercase purpose word and a uuid); the
// editor reads the purpose against the gallery's own vocabulary (design-document readDesignGalleryRequest) and the store reads
// the listing through the actor's listing scope — a listing outside it is refused by name, never previewed or bound.
function normalizeGalleryRequest(params: { design?: string | string[]; for?: string | string[]; listing?: string | string[] }): { purpose: string | null; listingId: string | null } | null {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  if (one(params.design) !== "gallery") return null
  const purpose = one(params.for), listing = one(params.listing)
  return { purpose: typeof purpose === "string" && /^[a-z_]{1,32}$/.test(purpose) ? purpose : null, listingId: typeof listing === "string" && UUID_RE.test(listing) ? listing : null }
}

export default async function MarketingStudioPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string | string[]; campaign?: string | string[]; design?: string | string[]; for?: string | string[]; listing?: string | string[] }>
}) {
  const params = await searchParams
  const initialCampaignId = normalizeCampaignId(params.campaign)
  const initialGallery = initialCampaignId ? null : normalizeGalleryRequest(params)
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: userRow } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()

  // IDENTITY CLASS. This page never passed an agents id, so the client seeded
  // its `agentId` state from the USERS id. Every consumer of that state is
  // agents-class — brand_voice_profile.agent_id, qr_codes.agent_id and the
  // social account check all key on agents(id) — so the whole Ad-OS surface
  // read an empty brand voice and every QR code insert was FK-rejected.
  // Resolve it once, here, where the server client already is.
  const { data: agentRow } = await supabase
    .from("agents")
    .select("id")
    .eq("user_id", user.id)
    .maybeSingle()

  return (
    <>
      <Suspense fallback={<MarketingStudioSkeleton />}>
        <MarketingStudioClient
          userId={user.id}
          agentId={agentRow?.id ?? ""}
          brokerageId={userRow?.brokerage_id ?? ""}
          userRole={userRow?.user_type ?? "agent"}
          // A campaign deep-link lands on the campaigns tab whatever ?tab= says —
          // the dialog it opens lives there.
          initialTab={initialCampaignId ? "campaigns" : initialGallery ? "command" : normalizeTab(params.tab)}
          initialCampaignId={initialCampaignId}
          initialGallery={initialGallery}
        />
      </Suspense>
      {/* Wave 144 (lane 144H, owner ruling 18): the platform's rights notice is DISPLAYED where creative is made. */}
      <footer className="max-w-[1600px] mx-auto px-6 lg:px-8 pb-6 text-xs text-muted-foreground">
        This platform is protected by copyright; copying, scraping, reverse engineering or reselling any part of it without written permission is prohibited.{" "}
        <a href="/legal" className="underline">Copyright and licensing notice</a>
      </footer>
    </>
  )
}

function MarketingStudioSkeleton() {
  return (
    <div className="min-h-screen bg-background p-6 lg:p-8">
      <div className="max-w-[1600px] mx-auto space-y-6">
        {/* Header skeleton */}
        <div className="h-32 bg-muted animate-pulse rounded-xl" />
        {/* Stats skeleton */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-muted animate-pulse rounded-lg" />
          ))}
        </div>
        {/* Tabs skeleton */}
        <div className="h-16 bg-muted animate-pulse rounded-lg" />
        {/* Content skeleton */}
        <div className="h-96 bg-muted animate-pulse rounded-lg" />
      </div>
    </div>
  )
}
