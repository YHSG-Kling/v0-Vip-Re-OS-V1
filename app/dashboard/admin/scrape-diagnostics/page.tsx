import { loadScrapingDiagnostics } from "@/lib/kernel/scraping"
import { createClient } from "@/lib/supabase/server"
import { ScrapeDiagnosticsClient } from "./scrape-diagnostics-client"
import { TenantCoverageCard } from "./tenant-coverage-card"
import { loadTenantCoverage, type TenantCoverage } from "@/lib/analytics/territory-coverage"
import { loadTerritoryRoi, type TerritoryRoiReport } from "@/lib/analytics/territory-roi"
import { rollupIntentPhrases, type IntentPhraseStat } from "@/lib/analytics/intent-phrase-rollup"
import { redirect } from "next/navigation"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isPlatformSuperadminIdentity } from "@/lib/platform/platform-staff-roster"
import { RoleGateNotice } from "@/app/components/shared/role-gate-notice"

// TOMBSTONE: app/dashboard/admin/scrape-diagnostics/intent-phrase-card.tsx merged here (its one importer); this file is the survivor.
// app/dashboard/admin/scrape-diagnostics/intent-phrase-card.tsx
// ─── WHICH SCRAPE PHRASES ACTUALLY PRODUCE CLIENTS ───────────────────────────
//
// The reverse-cohort view: for every `intent.matched` phrase that fired on a
// raw scraped record, how often that record became a lead and then a contact.
// lib/analytics/intent-phrase-rollup.ts documents itself as "call from a
// dashboard widget or the daily scraping cron" and had NEITHER — so the
// feedback loop it exists for (weight the next pull's query bank toward the
// phrases that convert) was never closed, and nobody could see which of the
// scraper's intent phrases were earning their keep.
//
// Server component, read-only, styled to the dark diagnostics theme it sits on.
// Scope is the caller's: the page passes its own brokerage id for a tenant
// admin and omits it only for platform staff.

const pct = (r: number) => `${Math.round(r * 100)}%`

function IntentPhraseCard({
  stats,
  error,
  scopeLabel,
  sinceDays,
}: {
  stats: IntentPhraseStat[]
  error: string | null
  scopeLabel: string
  sinceDays: number
}) {
  return (
    <section className="mx-auto max-w-7xl px-4 pb-10">
      <div className="rounded-lg border border-white/10 bg-white/5 p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">Intent phrase performance</h2>
          <p className="text-xs text-white/50">
            {scopeLabel} · last {sinceDays} days · ranked by conversion to contact
          </p>
        </div>
        <p className="mt-1 text-xs text-white/60">
          Every phrase the scraper&apos;s intent matcher fired on, and what became of the records it
          fired on. High conversion = worth weighting the next pull toward.
        </p>

        {error ? (
          <p className="mt-4 text-sm text-red-300">
            The phrase rollup could not be read, so nothing below is a reading of it: {error}
          </p>
        ) : stats.length === 0 ? (
          <p className="mt-4 text-sm text-white/50">
            No phrase fired often enough in this window to be worth ranking.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-white/50">
                  <th className="py-1.5 pr-3">Phrase</th>
                  <th className="py-1.5 px-3 text-right">Raw records</th>
                  <th className="py-1.5 px-3 text-right">→ Lead</th>
                  <th className="py-1.5 px-3 text-right">→ Contact</th>
                  <th className="py-1.5 px-3 text-right">Conversion</th>
                  <th className="py-1.5 pl-3 text-right">Last seen</th>
                </tr>
              </thead>
              <tbody>
                {stats.map((s) => (
                  <tr key={s.phrase} className="border-t border-white/10 text-white/90">
                    <td className="py-1.5 pr-3 font-mono text-xs">{s.phrase}</td>
                    <td className="py-1.5 px-3 text-right">{s.totalRawRecords}</td>
                    <td className="py-1.5 px-3 text-right">{s.promotedToLead}</td>
                    <td className="py-1.5 px-3 text-right">{s.becameContact}</td>
                    <td className="py-1.5 px-3 text-right">{pct(s.conversionRate)}</td>
                    <td className="py-1.5 pl-3 text-right text-white/50">
                      {s.lastSeenAt ? new Date(s.lastSeenAt).toLocaleDateString() : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}


export const metadata = {
  title:       "Scrape Diagnostics | Kernel OS Admin",
  description: "Source health, raw queue, enrichment status, dedup decisions, gating status, failed batch retry, source lineage, cron run history",
}

/**
 * Admin Scrape Diagnostics Page — Kernel OS
 *
 * Data loading is fully delegated to loadScrapingDiagnostics() in lib/kernel/scraping.ts.
 * That command returns all 9 required visibility dimensions as a normalized contract:
 *   1. Source health (executions per source, status)
 *   2. Raw queue (funnel by source + status)
 *   3. Enrichment status (queued_for_enrichment + enriching rows)
 *   4. Dedup decisions (lead_deduplication_log)
 *   5. Gating status (territory_mismatch, insufficient_identity rows)
 *   6. Failed source batch visibility (failed scraper_executions)
 *   7. Cron run history (cron_execution_logs)
 *   8. Source lineage and attribution (markets + funnel by source)
 *   9. Territory budgets (lead_scraping_markets)
 *
 * Zero direct DB queries in this file. Zero mock data.
 */
export default async function ScrapeDiagnosticsPage() {
  // Auth guard — only admin/broker/superadmin
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const { data: userData } = await supabase
    .from("users")
    .select("user_type, platform_role, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()

  const userType    = userData?.user_type ?? "agent"
  const brokerageId = userData?.brokerage_id ?? undefined
  // Platform scope from BOTH identity columns. `userType === "superadmin"` is
  // FALSE for the platform's only superadmin (user_type='admin',
  // platform_role='superadmin'), so this page always ran the brokerage-scoped
  // branch: the owner saw one tenant's scrape runs behind a header reading
  // "Production", and the tenant-coverage card (a card explicitly not meant for
  // them) rendered instead. Same shape as public.is_platform_admin() in RLS —
  // see app/actions/vendor-budget.ts:136-147.
  // ONE DEFINITION (owner ruling 1, 2026-08-24): the both-columns test was spelled
  // out here. Survivor: lib/platform/platform-staff-roster.ts:isPlatformSuperadminIdentity.
  const isSuperadmin = isPlatformSuperadminIdentity(userType, userData?.platform_role)

  if (!isAdminOrBroker({ user_type: userType })) {
    return <RoleGateNotice surface="Scrape diagnostics" audience="your broker, brokerage admins, team leads and the compliance officer" />
  }

  // WAVE 159 (lane 159A4). FAIL CLOSED on the tenant: `brokerageId: undefined` is the platform's GLOBAL view, and a
  // non-superadmin whose users row carried no brokerage_id (or whose row read was refused) was handed it. And the markets,
  // budgets and raw-record funnel on this page are TENANT territory configuration (Q33: tenant-level for the authorized
  // admin) — a team lead or an office broker of some offices opened every team's and every office's. Inside the tenant the
  // page is now a tenant-wide seat's (the owner, a broker with oversight of every office, the compliance reviewer), resolved
  // by the one list scope (lib/auth/agent-work-oversight.ts) before any diagnostic read.
  if (!isSuperadmin) {
    if (!brokerageId) {
      return <RoleGateNotice surface="Scrape diagnostics" audience="members of a brokerage — your account is not linked to one yet" />
    }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(createServiceClient(), { userId: user.id, brokerageId, userType })
    if (!listed.ok || listed.scope.kind !== "tenant") {
      return <RoleGateNotice surface="Scrape diagnostics" audience="the tenant owner, a broker with oversight of every office, and the compliance officer" />
    }
  }

  // Delegate all data loading to the kernel command
  // WHOSE diagnostics, said out loud (lib/kernel/tenant-scope.ts): the platform's global view only for the proven platform
  // superadmin above; every other admitted seat reads its own session tenant (proved non-null above).
  const { platformScope, tenantScope } = await import("@/lib/kernel/tenant-scope")
  const diagnostics = await loadScrapingDiagnostics({
    scope: isSuperadmin
      ? platformScope("scrape diagnostics — platform superadmin (isPlatformSuperadminIdentity, both identity columns)")
      : tenantScope(brokerageId, "scrape diagnostics"),
    limit: 100,
  })

  // Per-actor Apify health written by /api/cron/actor-health (platform-owned;
  // RLS limits reads to platform admins — non-platform callers just see an empty list)
  const { data: actorHealth } = await supabase
    .from("scraper_actor_health")
    .select("id, task, actor_id, alive, last_checked, last_error")
    .order("task", { ascending: true })
    .order("actor_id", { ascending: true })

  // "YOUR COVERAGE" (round 39) — the tenant territory-coverage card + their own
  // scrape-ROI funnel, mounted on this brokerage lead-scraping surface. Service
  // reads behind the admin/broker gate above (the same pattern as
  // loadScrapingDiagnostics on this page — subscriber_service_areas is
  // RLS-locked to the platform): the card renders ONLY this tenant's claims,
  // markets and funnel plus AGGREGATE per-zip counts for expansion hints —
  // never another tenant's identity. Superadmins (no single brokerage) skip the
  // tenant card — their board lives on /dashboard/superadmin/platform.
  let tenantCoverage: TenantCoverage | null = null
  let tenantCoverageError: string | null = null
  let tenantRoi: TerritoryRoiReport | null = null
  let tenantRoiError: string | null = null
  if (!isSuperadmin && brokerageId) {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const [cov, roi] = await Promise.all([
      loadTenantCoverage(svc, brokerageId),
      loadTerritoryRoi(svc, { brokerageId }),
    ])
    tenantCoverage = cov.coverage
    tenantCoverageError = cov.error
    tenantRoi = roi.report
    tenantRoiError = roi.error
  }

  // WHICH PHRASES CONVERT — the reverse-cohort rollup. Scope follows the same
  // rule as everything else on this page: a brokerage admin sees only their own
  // raw rows, platform staff (no single brokerage) see the platform aggregate.
  // The rollup runs on the service client, so passing the brokerage id is what
  // makes the tenant view a tenant view.
  const INTENT_PHRASE_WINDOW_DAYS = 60
  const intentPhrases = await rollupIntentPhrases({
    sinceDays:   INTENT_PHRASE_WINDOW_DAYS,
    limit:       25,
    brokerageId: isSuperadmin ? null : (brokerageId ?? null),
  })
  const intentPhraseStats: IntentPhraseStat[] = intentPhrases.stats

  return (
    <>
      <ScrapeDiagnosticsClient
        data={diagnostics}
        actorHealth={actorHealth ?? []}
        isSuperadmin={isSuperadmin}
      />
      <IntentPhraseCard
        stats={intentPhraseStats}
        error={intentPhrases.error}
        scopeLabel={isSuperadmin ? "Platform-wide" : "Your brokerage"}
        sinceDays={INTENT_PHRASE_WINDOW_DAYS}
      />
      {!isSuperadmin && brokerageId && (
        <TenantCoverageCard
          coverage={tenantCoverage}
          coverageError={tenantCoverageError}
          roi={tenantRoi}
          roiError={tenantRoiError}
        />
      )}
    </>
  )
}
