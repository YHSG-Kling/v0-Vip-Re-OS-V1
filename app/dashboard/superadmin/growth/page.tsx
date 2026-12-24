import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { listPlatformProspectsAction } from "@/app/actions/superadmin/platform-growth"
import { listProductDraftsAction } from "@/app/actions/superadmin/platform-content"
import { getProductBrandAction, listTopicsAction } from "@/app/actions/superadmin/platform-brand"
import { DEFAULT_PRODUCT_BRAND } from "@/lib/platform/product-brand"
import { BrandTopicsCard } from "./brand-topics-card"
import { ImageLibraryCard } from "./image-library-card"
import { platformStaffCan, resolvePlatformRoleIdentity } from "@/lib/platform/platform-staff-roster"
import { PlatformGrowthBoard } from "./platform-growth-board"
import { ProductContentBoard } from "./product-content-board"
import { listSubscriberReferralsAction } from "@/app/actions/superadmin/subscriber-referrals"
import { SubscriberReferralsCard } from "./subscriber-referrals-card"
import { listPlatformSocialAccountsAction } from "@/app/actions/superadmin/platform-social"
import { CompanyChannelsCard } from "./company-channels-card"
import type { ChannelState } from "./product-content-board"
import { loadPlatformMarketingLoop, type PlatformLoopView } from "@/lib/platform/platform-marketing-loop"

export const dynamic = "force-dynamic"

/**
 * WAVE 159 (lane 159I) — THE PLATFORM MARKETING LOOP, on the growth board: plan → asset → review → send / publish → receipt →
 * lead intake → sales follow-up, each stage with its owner and its live count; the readiness checklist that holds every real
 * send (in English); each platform campaign with its one owner and its one next trigger. Read AFTER the marketing gate, with the
 * service client (platform tables are service-only). A read that fails says so — never a zero that looks like "nothing to do".
 */
async function readPlatformLoop(): Promise<{ ok: true; view: PlatformLoopView } | { ok: false; error: string }> {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    return { ok: true, view: await loadPlatformMarketingLoop(createServiceClient()) }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

const whenUtc = (iso: string | null): string => {
  if (!iso) return "No next run"
  const d = new Date(iso)
  return `${d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" })}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`
}

function PlatformMarketingLoopCard({ loop }: { loop: Awaited<ReturnType<typeof readPlatformLoop>> }) {
  if (!loop.ok) return <div className="rounded border p-4 text-sm text-red-600">The platform marketing loop could not be loaded just now: {loop.error}</div>
  const { stages, readiness, campaigns, heldSendsThisWeek, directMailProposals, channelRule } = loop.view
  return (
    <section className="rounded border p-4 space-y-4" data-platform-marketing-loop={readiness.ready ? "ready" : "held"}>
      <div>
        <h2 className="text-lg font-semibold">Platform marketing loop</h2>
        <p className="text-sm mt-1">
          {readiness.ready
            ? "Active. Every check below is complete, so the platform's marketing email can be sent."
            : "Active, with real email sends held. Content is still planned, drafted and reviewed, and prospects are still taken in; no marketing email goes out until every check below is complete."}
        </p>
        {!readiness.ready && <p className="text-sm text-amber-700 mt-1">{readiness.summary}</p>}
        <p className="text-xs text-muted-foreground mt-1">
          {heldSendsThisWeek === null ? "Held follow-up runs this week could not be counted." : `Follow-up runs that held their emails this week: ${heldSendsThisWeek}.`}
        </p>
      </div>
      <div>
        <h3 className="font-medium text-sm">How the platform reaches a prospective subscriber</h3>
        <p className="text-sm text-muted-foreground mt-1">{channelRule}</p>
        <p className="text-xs text-muted-foreground mt-1">
          {directMailProposals === null ? "Proposed letters could not be counted just now." : `Letters proposed for staff approval in the last 30 days: ${directMailProposals}. None is printed or paid for until staff approve it.`}
        </p>
      </div>
      <ol className="grid gap-2 sm:grid-cols-2">
        {stages.map((s, i) => (
          <li key={s.key} className="rounded border p-2 text-sm">
            <div className="font-medium">{i + 1}. {s.label}{s.count === null ? "" : ` — ${s.count}`}</div>
            <div className="text-muted-foreground">{s.detail}</div>
            <div className="text-xs mt-1">Accountable: {s.owner} · Done by: {s.runBy}</div>
          </li>
        ))}
      </ol>
      <div>
        <h3 className="font-medium text-sm">Before any real send</h3>
        <ul className="mt-1 space-y-1 text-sm">
          {readiness.checks.map((c) => (
            <li key={c.key} className={c.ok ? "text-emerald-700" : "text-amber-700"}>
              {c.ok ? "Ready" : "Not yet"} — {c.label}. <span className="text-muted-foreground">{c.detail}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3 className="font-medium text-sm">Campaigns — one accountable owner and one next run each</h3>
        <ul className="mt-1 space-y-1 text-sm">
          {campaigns.map((c) => (
            <li key={c.key} className={c.ok ? "" : "text-red-600"}>
              {c.name} ({c.stage}) — accountable: {c.owner ?? "nobody"}; run by: {c.runner ?? "nobody"}; next run: {whenUtc(c.nextTriggerAt)}{c.problem ? `. Problem: ${c.problem}` : ""}
            </li>
          ))}
        </ul>
      </div>
    </section>
  )
}

// Platform self-marketing — VIPAgents.ai markets the product itself (owner OC-21: winning SUBSCRIBERS). Gated to platform marketing
// staff (or superadmin) via the capability map.
export default async function PlatformGrowthPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")
  const { data } = await supabase.from("users").select("user_type, platform_role").eq("id", user.id).maybeSingle()
  const role = resolvePlatformRoleIdentity((data as any)?.user_type, (data as any)?.platform_role)
  if (!platformStaffCan(role, "marketing")) return <div className="p-6 text-red-600">Forbidden: platform marketing access required</div>

  // Referral fees are a MONEY surface — billing capability (superadmin + platform admin),
  // narrower than this page's marketing gate, so the card only renders for those roles.
  const canSeeFees = platformStaffCan(role, "billing")
  const [res, draftsRes, brandRes, topicsRes, referralsRes, channelsRes, loop] = await Promise.all([
    listPlatformProspectsAction(), listProductDraftsAction(), getProductBrandAction(), listTopicsAction(),
    canSeeFees ? listSubscriberReferralsAction() : Promise.resolve(null),
    listPlatformSocialAccountsAction(),
    readPlatformLoop(), // gated above (platformStaffCan marketing) — then the service client
  ])

  // Honest per-channel dispatch state for the calendar: connected + publisher-supported → real
  // dispatch; anything else keeps the manual copy-&-post flow with the reason spelled out.
  const channelStates: Record<string, ChannelState> = {}
  if (channelsRes.ok) {
    for (const a of channelsRes.accounts) {
      channelStates[a.platform] = {
        connected: a.status === "connected",
        dispatchSupported: a.dispatch.supported,
        note: a.dispatch.reason ?? null,
      }
    }
  }

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Growth — market the platform</h1>
        <p className="text-muted-foreground text-sm mt-1">
          VIPAgents.ai&rsquo;s own funnel for winning subscribers (solo agents, teams, brokerages and multi-office operators), from
          first touch to converted customer. These prospects belong to the platform and are never a subscriber&rsquo;s leads. Draft the product pitch, advance the funnel, and watch the conversion rate.
        </p>
      </div>
      <PlatformMarketingLoopCard loop={loop} />
      {!res.ok ? (
        <div className="rounded border p-4 text-sm text-red-600">Failed: {res.error}</div>
      ) : (
        <PlatformGrowthBoard
          initialProspects={res.prospects}
          initialFunnel={res.funnel}
          brandName={brandRes.ok ? brandRes.brand.name : DEFAULT_PRODUCT_BRAND.name}
        />
      )}
      {/* Subscriber referral fees — who referred each tenant + what's owed (billing roles only) */}
      {referralsRes && referralsRes.ok && (
        <SubscriberReferralsCard initialRows={referralsRes.rows} feePercent={referralsRes.feePercent} terms={referralsRes.terms} brokerageOptions={referralsRes.brokerageOptions} />
      )}
      {/* Brand kit (configurable product name) + watched-topic pool */}
      <BrandTopicsCard initialBrand={brandRes.ok ? brandRes.brand : DEFAULT_PRODUCT_BRAND} initialTopics={topicsRes.ok ? topicsRes.topics : []} />
      {/* Shared image library — stock + AI stills, platform-curated, tenant-reused */}
      <ImageLibraryCard />
      {/* The platform's OWN social accounts — the channels the calendar posts to */}
      {channelsRes.ok
        ? <CompanyChannelsCard initialAccounts={channelsRes.accounts} />
        : <div className="rounded border p-4 text-sm text-red-600">Company channels failed to load: {channelsRes.error}</div>}
      {/* The platform's own social calendar — market the OS on the company channels */}
      <ProductContentBoard initialDrafts={draftsRes.ok ? draftsRes.drafts : []} channelStates={channelStates} />
    </div>
  )
}
