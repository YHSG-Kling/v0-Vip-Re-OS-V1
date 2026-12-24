import Link from "next/link"
import { Suspense } from "react"
import { GetStartedForm } from "./get-started-form"
import { ProspectChat } from "./prospect-chat"
import { PlatformLiveAgent } from "./platform-live-agent"
import { TrialFunnelForm, type FunnelSnapshotMap, type SignupLegalPlanView } from "./trial-funnel-form"
import { getPlatformMarketingConsent } from "@/app/actions/superadmin/platform-growth"
import { createServiceClient } from "@/lib/supabase/service"
import { loadProductBrand } from "@/lib/platform/product-brand"
import { resolvePlatformLiveAgentBrokerageId } from "@/lib/did/platform-live-agent"
import { loadPublicTiers } from "@/lib/platform/public-tiers"
import { liveFunnelSnapshots } from "@/lib/platform/trial-funnel"
import { redirect } from "next/navigation"
import { refCaptureRedirect } from "@/lib/platform/affiliate-ref-capture"
import { cleanCarriedZip } from "@/lib/platform/territory-marketplace"

export const dynamic = "force-dynamic"
export const metadata = { title: "Start your free trial — get started" }

// Public SELF-SERVE TRIAL FUNNEL — brand-driven and UTM-attributed. A prospect
// picks a tier (DB-driven pricing — the same subscription_tiers rows /pricing
// renders), optionally applies a coupon (validated live, redeemed at signup,
// honored at checkout), and signs up with zero human touch: provisioning applies
// the tier's LIVE funnel snapshot (newest snapshot recommending that tier) so
// the day-one website comes up branded. No snapshots / no coupons configured ⇒
// the page still works as a plain signup. The prospect-capture form stays below
// for people who want a walkthrough before starting a trial.
export default async function GetStartedPage({ searchParams }: { searchParams: Promise<{ utm_source?: string; utm_campaign?: string; tier?: string; ref?: string; zip?: string }> }) {
  const params = await searchParams

  // AFFILIATE ?ref CAPTURE — a server component cannot set cookies, so bounce
  // once through /api/ref (the one cookie-setter; 90-day AFFILIATE_REF_COOKIE),
  // preserving tier/utm params. The return URL carries no ref → no loop.
  if (params.ref) {
    const keep = new URLSearchParams()
    if (params.tier) keep.set("tier", params.tier)
    if (params.utm_source) keep.set("utm_source", params.utm_source)
    if (params.utm_campaign) keep.set("utm_campaign", params.utm_campaign)
    if (params.zip) keep.set("zip", params.zip)
    const qs = keep.toString()
    const capture = refCaptureRedirect(params.ref, `/get-started${qs ? `?${qs}` : ""}`)
    if (capture) redirect(capture)
  }

  const svc = createServiceClient()
  // Lane 90D (89D P2-9 / row 18): this page was the heaviest first paint in the
  // 89D crawl because brand + tiers + snapshots + live-agent resolution were
  // awaited SERIALLY before any HTML left. Only the brand (the headline) is
  // awaited here; the tier grid and the live-agent slot STREAM in behind
  // Suspense as async server children (TierGrid / LiveAgentSlot below), so the
  // headline, the pricing/demo links and the walkthrough form paint at once.
  const brand = await loadProductBrand(svc)
  // TERRITORY MARKETPLACE carry — ported from /signup when the two public
  // funnels were merged. /pricing's territory CTA hands off with ?zip=; the
  // validated zip rides through signup and is suggested as the tenant's first
  // market during onboarding. Nothing is claimed until they create the market.
  const initialZip = cleanCarriedZip(params.zip)
  const source = params.utm_source
    ? `utm:${params.utm_source}${params.utm_campaign ? `:${params.utm_campaign}` : ""}`.slice(0, 80)
    : "get_started"

  return (
    <div className="min-h-screen bg-gradient-to-b from-slate-50 to-white">
      <div className="max-w-5xl mx-auto px-6 py-14">
        <div className="flex justify-end gap-4 text-sm text-muted-foreground mb-4">
          <Link href="/pricing" className="underline underline-offset-2 hover:text-foreground">Pricing</Link>
          <Link href="/demo" className="underline underline-offset-2 hover:text-foreground">Book a 15-min demo</Link>
        </div>
        <div className="text-center mb-8">
          <h1 className="text-3xl md:text-4xl font-bold tracking-tight">{brand.tagline}</h1>
          <p className="text-muted-foreground mt-3 max-w-2xl mx-auto">
            Not another dashboard — {brand.name} is an accountable AI team of managers that scrape leads,
            coordinate deals, market (video + social + ads), recruit and retain agents, manage vendors, and
            report — from one command center, with a voice admin that takes a command and does it.
            Lead → deal → lifetime client. Start a 14-day free trial below — no credit card required.
          </p>
        </div>

        <Suspense fallback={<TierGridSkeleton />}>
          <TierGrid svc={svc} requestedTier={params.tier} initialZip={initialZip} />
        </Suspense>

        <div className="mt-14 border-t pt-10 max-w-2xl mx-auto">
          <div className="text-center mb-4">
            <h2 className="text-lg font-semibold">Want a walkthrough first?</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Leave your details and we&apos;ll show you the AI team handing a real deal between managers, live.
            </p>
          </div>
          <GetStartedForm source={source} />
          {/* Lane 77B — the platform's OWN D-ID live agent: the same live agent
              every subscriber gets, demoing itself (one widget, deployment="platform"). */}
          <div className="mt-8">
            <Suspense fallback={null}>
              <LiveAgentSlot svc={svc} brand={brand} />
            </Suspense>
          </div>
          {/* Lane 76B — the platform's AI assistant on its own site: the same
              brain as the phone line (demo / signup link / human). */}
          <div className="mt-8"><ProspectChat brandName={brand.name} /></div>
        </div>
      </div>
    </div>
  )
}

// ── Streamed children (lane 90D) ──────────────────────────────────────────────
// Server components rendered inside <Suspense>: each awaits only what it shows.
// The service client is passed from the page (server → server, never serialised).

async function TierGrid({ svc, requestedTier, initialZip }: { svc: ReturnType<typeof createServiceClient>; requestedTier?: string; initialZip: string | null }) {
  const [tiers, snapshotsByTier, legal, marketing] = await Promise.all([loadPublicTiers(svc), liveFunnelSnapshots(svc), signupLegalPlan(svc), getPlatformMarketingConsent()])
  // Only id + name cross to the client — snapshot payloads never ship to a public page.
  const funnelSnapshots: FunnelSnapshotMap = Object.fromEntries(
    Object.entries(snapshotsByTier).map(([tier, s]) => [tier, { id: s.id, name: s.name }]),
  )
  const initialTier = tiers.some((t) => t.tierName === requestedTier) ? requestedTier! : null
  return <TrialFunnelForm tiers={tiers} funnelSnapshots={funnelSnapshots} initialTier={initialTier} initialZip={initialZip} legal={legal} marketing={marketing} />
}

/** WAVE 159 (lane 159L resumed) — the sign-up's legal boxes, planned on the server from the verified documents and their approval
 *  state (lib/legal/subscription-agreement.ts planSignupClickwrap). Only plain data crosses to the form; null when the documents
 *  cannot be verified (the form then cannot be submitted, and says why). */
async function signupLegalPlan(svc: ReturnType<typeof createServiceClient>): Promise<SignupLegalPlanView | null> {
  try {
    const { loadLegalDocumentState, planSignupClickwrap } = await import("@/lib/legal/subscription-agreement")
    const state = await loadLegalDocumentState(svc)
    if (!state.ok) return null
    const plan = planSignupClickwrap(state)
    return {
      bindingRequired: plan.bindingRequired, allBinding: plan.allBinding, heldNotice: plan.heldNotice,
      groups: plan.groups.map((g) => ({ group: g.group, shortName: g.shortName, label: g.label, documents: g.documents.map((d) => ({ key: d.key, title: d.title, versionLabel: d.versionLabel, documentId: d.documentId, href: d.href, binding: d.binding, statusLabel: d.statusLabel })) })),
    }
  } catch {
    return null
  }
}

function TierGridSkeleton() {
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading plans">
      {[0, 1, 2].map((i) => (
        <div key={i} className="h-64 rounded-xl border bg-muted/40 animate-pulse" />
      ))}
    </div>
  )
}

async function LiveAgentSlot({ svc, brand }: { svc: ReturnType<typeof createServiceClient>; brand: Awaited<ReturnType<typeof loadProductBrand>> }) {
  // Lane 77B — the live agent is offered only when it can mint: a presenter
  // on the brand kit AND the platform-owned showcase tenant it meters under.
  const platformBrokerageId = await resolvePlatformLiveAgentBrokerageId(svc).catch(() => null)
  const liveAgentAvailable = !!brand.liveAgent.presenterId && !!platformBrokerageId
  return <PlatformLiveAgent brandName={brand.name} agentName={brand.liveAgent.name} greeting={brand.liveAgent.greeting} available={liveAgentAvailable} primaryColor={brand.primaryColor} />
}
