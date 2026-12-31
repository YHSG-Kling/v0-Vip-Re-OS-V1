import { createClient } from "@/lib/supabase/server"
import { resolvePortalLayouts, portalShowsLayout, dualBannerPredicate } from "@/lib/kernel/portal"
import SellerHome from "./seller-home"
import LifetimeHome from "./lifetime-home"
import BuyerHome from "./buyer-home"
import { DualJourneyTabs } from "./components/DualJourneyTabs"
// WAVE 146 (lane 146C — owner ruling 6, contract C3): the contact's personal welcome video lives at the top of their portal
// home on EVERY layout (buyer / seller / dual / lifetime) — the moment it is validated, the contact sees it here.
import { AlertTriangle, ArrowRight } from "lucide-react"
import type { SaleBeforeBuyDependency } from "@/lib/kernel/dual-intent-linker"
import { Card, CardContent, CardHeader, CardTitle } from "@/app/components/ui/card"
import { Video } from "lucide-react"
import { requireContactAccess } from "@/lib/portal/require-contact-access"
import { createServiceClient } from "@/lib/supabase/service"
import { portalWelcomeVideoFor, recordPortalWelcomeVideoServed } from "@/lib/portal/welcome-video"
import { CardVideoPlayer } from "@/app/portal/[contactId]/components/CardVideoPlayer"

// TOMBSTONE: app/portal/[contactId]/components/PortalWelcomeVideo.tsx merged here (its one importer); this file is the survivor.
/**
 * PortalWelcomeVideo — the contact's personal welcome video from their agent, IN THEIR PORTAL (contract C3, wave 146).
 *
 * OWNER RULING 6: "put the welcome personal video in-app contact portal so the contact sees it right away" — "automatically
 * sent in the portal regardless of the contact's preferences." The welcome email went at conversion; this is where the video
 * lives. It is a standard part of the portal journey (an in-app experience, not a marketing message), so channel preferences
 * do not hide it; the person's STATED accessibility preferences shape the playback (the transcript opens first; nothing ever
 * autoplays — CardVideoPlayer, THE one portal player, carries no autoPlay).
 *
 * GATE FIRST, THEN THE SERVICE READ (CLAUDE.md §4): the tenant and the right to see this contact come from the SESSION
 * (requireContactAccess — the contact themselves, or same-brokerage contact-scope staff); the reader is pinned to that
 * brokerage AND this contact (lib/portal/welcome-video.ts portalWelcomeVideoFor). A refused gate renders nothing.
 *
 * NEVER A FALSE STATE: the contact sees the video only when the reader says it is validated (`ready`); while it renders, or if
 * it failed, the CONTACT sees nothing — never a "coming soon" promise of a recording that may not arrive. Staff previewing the
 * portal (the agent / the tenant) see the honest state and its reason instead, so a failure is visible to the people who fix it.
 */

const STAFF_STATE_LABEL: Record<string, string> = {
  preparing: "Welcome video rendering",
  failed: "Welcome video not available",
  none: "No welcome video",
  unavailable: "Welcome video status unreadable",
}

/** `className` wraps the card only when something renders — an empty state leaves no stray spacing in the layout. */
async function PortalWelcomeVideo({ contactId, className }: { contactId: string; className?: string }) {
  const access = await requireContactAccess(contactId)
  if (!access.ok) return null

  const svc = createServiceClient()
  const video = await portalWelcomeVideoFor(svc, access.brokerageId, contactId)

  if (video.state !== "ready") {
    // The CONTACT never sees a promise or a failure here. Staff previewing this portal see the honest state.
    if (access.isContactSelf) return null
    return (
      <div className={className}>
      <Card className="border-dashed" aria-live="polite">
        <CardContent className="p-4 text-sm">
          <p className="font-medium text-foreground flex items-center gap-2">
            <Video className="h-4 w-4" aria-hidden="true" />
            {STAFF_STATE_LABEL[video.state] ?? "Welcome video"}
            <span className="text-xs font-normal text-muted-foreground">(only staff see this — the client sees nothing until it is ready)</span>
          </p>
          <p className="text-muted-foreground pt-1">{video.reason}</p>
        </CardContent>
      </Card>
      </div>
    )
  }

  // The contact's own view is recorded once per render (the readback from their side). Never blocks the page.
  if (access.isContactSelf) {
    await recordPortalWelcomeVideoServed(svc, {
      brokerageId: access.brokerageId, contactId, videoProjectId: video.videoProjectId, scope: video.scope, viewerUserId: access.userId,
    }).catch(() => undefined)
  }

  return (
    <div className={className}>
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex items-center gap-2" id="portal-welcome-video-title">
          <Video className="h-4 w-4 text-blue-700" aria-hidden="true" />
          A personal welcome from your agent
        </CardTitle>
      </CardHeader>
      <CardContent>
        <section aria-labelledby="portal-welcome-video-title">
          <CardVideoPlayer
            contactId={contactId}
            videoProjectId={video.videoProjectId}
            url={video.videoUrl}
            poster={video.posterUrl ?? undefined}
            caption={video.scope === "contact_personal" ? "Your personal welcome from your agent" : "A personal hello from your agent"}
            label="Personal welcome video from your agent"
            transcript={video.transcript}
            transcriptOpen={video.playback.transcriptOpen}
          />
        </section>
      </CardContent>
    </Card>
    </div>
  )
}


// TOMBSTONE: app/portal/[contactId]/components/DualDependencyBanner.tsx merged here (its one importer); this file is the survivor.
// app/portal/[contactId]/components/DualDependencyBanner.tsx
//
// The cross-journey DEPENDENCY BANNER for the dual-journey portal. When a "must
// sell to buy" contact's purchase is contingent on selling their current home
// (the sale funds the purchase), this banner sits at the TOP of the tabbed portal
// so the dependency is visible on BOTH tabs. It renders the plain-language
// explanation the dual-intent linker already stamped on the journey_states rows —
// nothing is recomputed or fabricated here. Server-safe (no client hooks).

interface DualDependencyBannerProps {
  dependency: SaleBeforeBuyDependency
}

function DualDependencyBanner({ dependency }: DualDependencyBannerProps) {
  return (
    <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 flex items-start gap-3">
      <AlertTriangle className="h-5 w-5 text-amber-600 shrink-0 mt-0.5" />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-amber-900">
          Your purchase is contingent on selling your current home
        </p>
        <p className="text-sm text-amber-800 leading-relaxed mt-0.5">
          {dependency.explanation}
        </p>
        <p className="text-xs text-amber-700 mt-2 flex items-center gap-1.5">
          Here's where your sale stands
          <ArrowRight className="h-3.5 w-3.5" />
          open the <span className="font-medium">Sell</span> tab for the latest on your listing.
        </p>
      </div>
    </div>
  )
}


export default async function PortalHomePage({
  params,
}: {
  params: Promise<{ contactId: string }>
}) {
  const { contactId } = await params
  const supabase = await createClient()

  // Resolve the portal view. resolveDualPortalView runs determinePortalView
  // FIRST (so the single-journey buyer/seller/lifetime resolution is unchanged
  // for everyone) and ADDS the orthogonal dual question: is this ONE contact
  // BOTH a buyer AND a seller (contact_type='both' OR both journey_states sides)?
  //
  // Wave 94: read through resolvePortalLayouts — the SAME kernel answer the shell and every
  // sub-page now read — so the home, the nav and the pages can never disagree about which
  // layouts this contact sees ("the kernel determines the portal layout").
  const dual = await resolvePortalLayouts(supabase, { contactId })

  // Wave 95: a client who CLOSED a deal with us and is on a live one (sold, now buying)
  // keeps the lifetime home beside the live journey — the kernel lists "lifetime" after
  // the live layout(s). The live journey still leads; the home they closed follows it.
  const alsoLifetime = dual.primary !== "lifetime" && portalShowsLayout(dual, "lifetime")
  const lifetimeBelow = alsoLifetime ? (
    <div className="max-w-2xl mx-auto px-4 pb-12">
      <LifetimeHome contactId={contactId} />
    </div>
  ) : null

  // DUAL-JOURNEY PORTAL — a "must sell to buy" contact sees BOTH journeys in a
  // tabbed Buy | Sell portal instead of being collapsed to one side. The tabs
  // reuse the EXISTING BuyerHome and SellerHome server components verbatim, and
  // each home loads its own transparency_updates / value cards. When the sale→buy
  // dependency is gated (and not yet satisfied), a banner sits above both tabs.
  if (portalShowsLayout(dual, "seller") && portalShowsLayout(dual, "buyer")) {
    const showBanner = dualBannerPredicate(dual.dependency)
    // The base single-journey view becomes the default-open tab (seller-first
    // when the resolver would have shown the seller view, buyer-first otherwise).
    const defaultTab = dual.primary === "seller" ? "sell" : "buy"

    return (
      <div className="min-h-screen bg-background">
        <div className="max-w-2xl mx-auto px-4 pt-6 pb-12 space-y-4">
          <PortalWelcomeVideo contactId={contactId} />
          {showBanner && dual.dependency && (
            <DualDependencyBanner dependency={dual.dependency} />
          )}
          <DualJourneyTabs
            defaultTab={defaultTab}
            buy={<BuyerHome contactId={contactId} embedded />}
            sell={<SellerHome contactId={contactId} />}
          />
        </div>
        {lifetimeBelow}
      </div>
    )
  }

  // ── Non-dual: the previous single-journey behavior, plus the lifetime home below
  //    when the kernel also lists it (wave 95) ─────────────────────────────────

  // The welcome video sits above the single-journey home, in the same column the homes use.
  const welcomeVideo = <PortalWelcomeVideo contactId={contactId} className="max-w-2xl mx-auto px-4 pt-6" />

  // Render seller home if seller view
  if (dual.primary === "seller") {
    return <>{welcomeVideo}<SellerHome contactId={contactId} />{lifetimeBelow}</>
  }

  // Render lifetime home if lifetime view
  if (dual.primary === "lifetime") {
    return <>{welcomeVideo}<LifetimeHome contactId={contactId} /></>
  }

  // Default buyer view
  return <>{welcomeVideo}<BuyerHome contactId={contactId} />{lifetimeBelow}</>
}
