import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Building2, Plus, Search, Filter, TrendingUp, ShieldCheck, ChevronLeft, ChevronRight } from "lucide-react"
import Link from "next/link"
import { listBrokeragesAction, type BrokerageListRow, type TenantDirectoryFilter } from "@/app/actions/superadmin/brokerage-management"
import { getDemoTenantStatusAction } from "@/app/actions/superadmin/demo-tenant"
import { DemoShowcaseCard } from "./demo-showcase-card"
import { requirePlatformCapability } from "@/lib/auth/platform-guard"
import { TENANT_HEALTH_LABELS, type TenantHealth } from "@/lib/platform/impersonation"
import { TIER_LABELS } from "@/lib/kernel/tier-role-matrix"
import { RoleGateNotice, SurfaceState } from "@/app/components/shared/role-gate-notice"
import { pluralize } from "@/lib/utils"
import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"

// THE PLATFORM CUSTOMER DIRECTORY (wave 159 round QZ, lane QP, gate QZ06). It answers the operator's questions in order —
// which customers are not OK, why, and where to look — then lists them a page at a time. Search and every filter are
// server-side (listBrokeragesAction refuses an unknown filter value and a page larger than 50), and every view of it is
// recorded (tenant_directory.view). Opening a customer's records is a separate, recorded step on the detail page.

const BASE = "/dashboard/superadmin/brokerages"
const FILTER_KEYS = ["status", "tier", "setup", "health", "incidents", "seats", "subscription", "usage", "offices", "sort"] as const
type FilterKey = (typeof FILTER_KEYS)[number]
type Params = Partial<Record<FilterKey | "search" | "page", string>>

const OPTIONS: Record<FilterKey, { label: string; values: Record<string, string> }> = {
  status: { label: "Account", values: { active: "Active", suspended: "Suspended", cancelled: "Cancelled", archived: "Archived" } },
  tier: { label: "Plan", values: TIER_LABELS as Record<string, string> },
  setup: { label: "Setup", values: { pending: "Not started", in_progress: "In progress", completed: "Finished", abandoned: "Abandoned" } },
  health: { label: "Health", values: TENANT_HEALTH_LABELS as Record<string, string> },
  incidents: { label: "Incidents", values: { open: "Has open incidents", none: "No open incidents" } },
  seats: { label: "People", values: { has_people: "Has people", no_people: "No one joined yet", pending_invites: "Invites waiting" } },
  subscription: { label: "Billing", values: { active: "Paying", trialing: "On trial", past_due: "Payment past due", paused: "Paused", cancelled: "Cancelled", none: "No subscription" } },
  usage: { label: "AI usage", values: { ok: "Within allowance", warning: "Nearly used", blocked: "Used up", unlimited: "Unlimited" } },
  offices: { label: "Offices", values: { none: "No office", one: "One office", several: "Several offices" } },
  sort: { label: "Order", values: { newest: "Newest first", health: "Most at risk first", revenue: "Highest revenue first", name: "Name A to Z" } },
}

function fmtCents(c: number) {
  return `$${(c / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}
/** A customer's monthly revenue as the page says it. WAVE 159 round QZ (lane FJ): with no price on record the row said "$0.00"
 *  beside "Paying" — a number nobody charged. It now says there is no price, and the health column carries why that matters. */
function revenueOf(r: BrokerageListRow) {
  // The demo showroom is a flagged, non-billing tenant (lib/platform/demo-tenant.ts): its missing price is by design, not an anomaly.
  return r.price_on_record ? fmtCents(r.mrr_cents) : r.is_demo ? "Demo, not billed" : "No price on record"
}
function label(key: FilterKey, value: string | null | undefined, fallback = "Not recorded") {
  return value ? OPTIONS[key].values[value] ?? fallback : fallback
}
function hrefWith(params: Params, patch: Params) {
  const q = new URLSearchParams()
  for (const [k, v] of Object.entries({ ...params, ...patch })) if (v) q.set(k, v)
  const s = q.toString()
  return s ? `${BASE}?${s}` : BASE
}
function statusBadge(s: string) {
  const cls: Record<string, string> = {
    active: "bg-emerald-100 text-emerald-800", suspended: "bg-amber-100 text-amber-800",
    cancelled: "bg-red-100 text-red-800", archived: "bg-slate-100 text-slate-700",
  }
  return <Badge className={`${cls[s] ?? ""} text-xs`} variant={cls[s] ? "default" : "outline"}>{label("status", s)}</Badge>
}
function healthBadge(h: TenantHealth) {
  const cls: Record<TenantHealth, string> = { at_risk: "bg-red-100 text-red-800", attention: "bg-amber-100 text-amber-900", healthy: "bg-emerald-100 text-emerald-800" }
  return <Badge className={`${cls[h]} text-xs whitespace-nowrap`}>{TENANT_HEALTH_LABELS[h]}</Badge>
}
function sourceLabel(s: string) {
  return ({ self_serve: "Signed up online", superadmin: "Added by staff", partner: "Partner", import: "Imported" } as Record<string, string>)[s] ?? null
}
function placeOf(r: BrokerageListRow) {
  return r.city && r.state ? `${r.city}, ${r.state}` : r.city || r.state || "Location not set"
}

export default async function SuperadminBrokeragesPage(
  { searchParams }: { searchParams: Promise<Params> },
) {
  const gate = await requirePlatformCapability("tenants")
  if (!gate.userId) redirect("/login")
  if (!gate.ok) {
    return <RoleGateNotice surface="The all-tenants directory" audience="platform staff whose role includes customer accounts" fallbackHref="/dashboard/superadmin/home" fallbackLabel="platform home" />
  }

  const params = await searchParams
  const filter: TenantDirectoryFilter = { search: params.search, page: Number(params.page ?? 1) || 1 }
  for (const k of FILTER_KEYS) if (params[k]) (filter as unknown as Record<string, unknown>)[k] = params[k]
  const [result, demoStatus] = await Promise.all([
    listBrokeragesAction(filter),
    getDemoTenantStatusAction(),
  ])
  const demoBrokerageId = demoStatus.ok ? demoStatus.status?.brokerage?.id ?? null : null
  // The "no price on record" line links to where plan prices are kept only for a seat the plans console admits (its own
  // gate, unchanged); anyone else is told whose it is instead of being sent into a refusal.
  const mayOpenPlans = result.ok && result.totals.paying_without_price > 0 && (await requirePlatformCapability("plans")).ok
  const activeFilters = FILTER_KEYS.filter((k) => k !== "sort" && params[k])
  const filtersSet = activeFilters.length > 0 || !!params.search
  // A refused read (or an unrecorded view) is not a filter problem: "clear the filters" is offered only when one is set or the
  // refusal is about a filter, and nothing that writes is offered while the directory cannot be read.
  const readable = result.ok || result.refusal === "filter"

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto space-y-3 sm:space-y-5">
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold flex items-center gap-2 flex-wrap">
            <Building2 className="h-5 w-5 text-primary" aria-hidden />
            All brokerages
            {/* The scope is said ONCE, by the shell's header chip (navScopeChip → PLATFORM_SCOPE_WORDS, app/config/navigation-config.ts),
                drawn on every platform page; this page's own copy sat directly under it (the subscriptions console had the same
                pair until lane TD, test:wave159-td B2). */}
          </h1>
          <p className="text-muted-foreground text-sm mt-1">
            {result.ok
              ? `${result.totals.count} ${result.totals.count === 1 ? "brokerage matches" : "brokerages match"} · ${result.totals.total_mrr_cents > 0 ? `${fmtCents(result.totals.total_mrr_cents)} monthly revenue on record` : "no monthly revenue on record"} · ${result.totals.total_ai_cents > 0 ? `${fmtCents(result.totals.total_ai_cents)} AI cost this month` : "no AI cost recorded this month"}`
              : "The directory could not be shown."}
          </p>
          {result.ok && result.totals.paying_without_price > 0 && (
            <p className="text-xs text-amber-900 mt-1" role="status">
              {pluralize(result.totals.paying_without_price, "paying customer")} {result.totals.paying_without_price === 1 ? "has" : "have"} no monthly price on record, so {result.totals.total_mrr_cents > 0
                ? `the revenue above leaves ${result.totals.paying_without_price === 1 ? "it" : "them"} out`
                : `no monthly revenue can be totalled for ${result.totals.paying_without_price === 1 ? "it" : "them"}`}.{" "}
              {mayOpenPlans
                ? <Link href="/dashboard/superadmin/plans" className="inline-flex min-h-touch items-center font-medium underline underline-offset-2 sm:min-h-0">Check plan pricing</Link>
                : "Plan pricing is kept by platform staff whose role includes plans."}
            </p>
          )}
          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Every view of this directory is recorded. A customer&apos;s records open only under a support case.
          </p>
        </div>
        {readable && (
          <Button asChild>
            <Link href={`${BASE}/new`}>
              <Plus className="h-4 w-4 mr-2" aria-hidden />
              Add subscriber manually
            </Link>
          </Button>
        )}
      </div>

      {/* Is it healthy? — the three answers first, each one a filter. */}
      {result.ok && (
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          {(["at_risk", "attention", "healthy"] as const).map((h) => (
            <Link key={h} href={hrefWith({}, { health: params.health === h ? undefined : h, sort: h === "healthy" ? undefined : "health" })}
              className={`rounded-lg border p-2 sm:p-3 hover:bg-muted/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${params.health === h ? "ring-2 ring-primary" : ""}`}
              aria-current={params.health === h ? "true" : undefined}>
              <div className="text-xs text-muted-foreground">{TENANT_HEALTH_LABELS[h]}</div>
              <div className={`text-2xl font-semibold ${h === "at_risk" ? "text-red-700" : h === "attention" ? "text-amber-800" : "text-emerald-700"}`}>{result.healthCounts[h]}</div>
              <div className="text-[11px] text-muted-foreground max-sm:sr-only">
                {h === "at_risk" ? "Suspended, past due, AI allowance used up, or three or more open incidents" : h === "attention" ? "Setup unfinished, an open incident, nobody joined, AI allowance nearly used, or paying with no price on record" : "Nothing open and nothing overdue"}
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* Search and filters — one GET form, so the page stays server-rendered and every filter is a shareable link. */}
      <form action={BASE} className="rounded-lg border p-3 space-y-3" aria-label="Search and filter brokerages">
        <div className="hidden lg:flex items-center gap-2 text-xs text-muted-foreground"><Filter className="h-3.5 w-3.5" aria-hidden /> Find a customer</div>
        {/* Below lg the eleven controls pushed the first customer ~1,370px down (review, pass 9): the search box stays, the
            selects sit behind "Filters". A checkbox, so the page stays server-rendered; hidden fields still submit, and the
            chips below still name every filter that is on. */}
        <div className="relative grid grid-cols-2 lg:grid-cols-6 gap-2">
          <input type="checkbox" id="directory-filters" className="peer sr-only lg:hidden" />
          <label className="col-span-2 text-xs">
            <span className="block text-muted-foreground mb-1">Name, web address, city or state</span>
            <span className="relative block">
              <Search className="h-3.5 w-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input type="search" name="search" defaultValue={params.search ?? ""} placeholder="Search" className="w-full text-sm border rounded-md pl-7 pr-3 py-1.5 bg-background" />
            </span>
          </label>
          <label htmlFor="directory-filters" className="col-span-2 lg:hidden flex min-h-touch cursor-pointer items-center justify-center gap-1.5 rounded-md border text-sm font-medium peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-primary">
            <Filter className="h-3.5 w-3.5" aria-hidden /> Filters and order{activeFilters.length > 0 ? ` (${activeFilters.length} on)` : ""}
          </label>
          {FILTER_KEYS.map((k) => (
            <label key={k} className="hidden peer-checked:block lg:block text-xs min-w-0">
              <span className="block text-muted-foreground mb-1">{OPTIONS[k].label}</span>
              <select name={k} defaultValue={params[k] ?? ""} className="w-full text-sm border rounded-md px-2 py-1.5 bg-background">
                <option value="">{k === "sort" ? "Newest first" : "Any"}</option>
                {Object.entries(OPTIONS[k].values).filter(([v]) => !(k === "sort" && v === "newest")).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
              </select>
            </label>
          ))}
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button type="submit" size="sm">Apply</Button>
          {(activeFilters.length > 0 || params.search) && <Button asChild size="sm" variant="ghost"><Link href={BASE}>Clear all</Link></Button>}
          {activeFilters.map((k) => (
            <Link key={k} href={hrefWith(params, { [k]: undefined, page: undefined })} className="text-xs rounded-full border px-2 py-0.5 hover:bg-muted/40">
              {OPTIONS[k].label}: {label(k, params[k], params[k])} <span aria-hidden>×</span><span className="sr-only"> (remove this filter)</span>
            </Link>
          ))}
        </div>
      </form>

      {!result.ok ? (
        <div className="space-y-2">
          {result.refusal === "filter" ? (
            <SurfaceState kind="error" title={result.error} next={{ label: "Clear the filters", href: BASE }} />
          ) : result.refusal === "forbidden" ? (
            <SurfaceState kind="error" title={result.error} detail="Nothing was shown and nothing was changed." next={{ label: "Go to platform home", href: "/dashboard/superadmin/home" }} />
          ) : (
            <SurfaceState kind="error" title={result.error} detail="Your filters are kept. If this keeps happening, the platform's database access needs a look." next={{ label: "Try again", href: hrefWith(params, {}) }} />
          )}
          {result.refusal !== "filter" && filtersSet && (
            <p className="text-center text-sm"><Link href={BASE} className="text-primary underline underline-offset-2">Clear filters</Link></p>
          )}
        </div>
      ) : (
        <Card>
          <CardHeader className="pb-3 flex-row items-center justify-between gap-2 flex-wrap">
            <CardTitle className="text-sm flex items-center gap-2">
              <TrendingUp className="h-4 w-4 text-primary" aria-hidden />
              Brokerages
            </CardTitle>
            <span className="text-xs text-muted-foreground">
              {result.totals.count === 0 ? "None match" : `Showing ${(result.page - 1) * result.pageSize + 1} to ${(result.page - 1) * result.pageSize + result.rows.length} of ${result.totals.count}`}
              {result.incidentCountsCapped ? " · incident counts are at least the number shown" : ""}
            </span>
          </CardHeader>
          <CardContent className="p-0">
            {result.rows.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">No brokerages match these filters.</p>
            ) : (
              <>
                {/* Phone and tablet: one card per customer. WAVE 159 round QZ (lane FJ): the eleven-column table cut its Open
                    action off at 768 (no scroll cue) and at 1280, so the cards now run to 1024px, the table shows its four
                    lower-value columns only from 1400px, and the Open action is pinned to the table's right edge. */}
                <ul className="lg:hidden grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:gap-3 md:p-3" aria-label="Brokerages">
                  {result.rows.map((r) => (
                    <li key={r.id} className="p-4 space-y-2 md:rounded-lg md:border flex flex-col">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <Link href={`${BASE}/${r.id}`} className="font-medium hover:underline break-words">{r.name ?? "Unnamed brokerage"}</Link>
                          {(r.is_demo || r.id === demoBrokerageId) && <Badge className="ml-1.5 bg-violet-100 text-violet-800 text-[10px]">Demo</Badge>}
                          <div className="text-xs text-muted-foreground">{placeOf(r)} · {TIER_LABELS[r.plan_tier] ?? "Plan not set"}</div>
                        </div>
                        {healthBadge(r.health)}
                      </div>
                      {r.health_reasons.length > 0 && <p className="text-xs text-muted-foreground">{r.health_reasons.join(" · ")}</p>}
                      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                        <dt className="text-muted-foreground">Account</dt><dd>{label("status", r.status)}</dd>
                        <dt className="text-muted-foreground">Billing</dt><dd>{label("subscription", r.subscription_status ?? "none")}</dd>
                        <dt className="text-muted-foreground">People</dt><dd>{r.team_member_count}{r.pending_invites > 0 ? ` (+${r.pending_invites} invited)` : ""}</dd>
                        <dt className="text-muted-foreground">Open incidents</dt><dd>{r.open_incidents}</dd>
                        <dt className="text-muted-foreground">Offices</dt><dd>{r.offices}</dd>
                        <dt className="text-muted-foreground">Monthly revenue</dt><dd>{revenueOf(r)}</dd>
                        <dt className="text-muted-foreground">Setup</dt><dd>{label("setup", r.onboarding_status)}</dd>
                        <dt className="text-muted-foreground">AI usage</dt><dd>{label("usage", r.quota_status, "No allowance on record")}</dd>
                      </dl>
                      <Button asChild size="sm" variant="outline" className="w-full mt-auto min-h-touch whitespace-normal h-auto py-2"><Link href={`${BASE}/${r.id}`}>Open {r.name ?? "brokerage"}</Link></Button>
                    </li>
                  ))}
                </ul>

                {/* Desktop: the full table. */}
                <div className="hidden lg:block relative overflow-x-auto">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Brokerages on the platform, page {result.page} of {result.pageCount}</caption>
                    <thead>
                      <tr className="border-b bg-muted/10">
                        <th scope="col" className="text-left px-3 py-2 font-medium text-muted-foreground">Brokerage</th>
                        <th scope="col" className="text-left px-3 py-2 font-medium text-muted-foreground">Health</th>
                        <th scope="col" className="hidden min-[1400px]:table-cell text-left px-3 py-2 font-medium text-muted-foreground">Account</th>
                        <th scope="col" className="text-left px-3 py-2 font-medium text-muted-foreground">Billing</th>
                        <th scope="col" className="text-right px-3 py-2 font-medium text-muted-foreground">Open incidents</th>
                        <th scope="col" className="text-right px-3 py-2 font-medium text-muted-foreground">People</th>
                        <th scope="col" className="hidden min-[1400px]:table-cell text-right px-3 py-2 font-medium text-muted-foreground">Offices</th>
                        <th scope="col" className="hidden min-[1400px]:table-cell text-left px-3 py-2 font-medium text-muted-foreground">Setup</th>
                        <th scope="col" className="text-right px-3 py-2 font-medium text-muted-foreground">Monthly revenue</th>
                        <th scope="col" className="hidden min-[1400px]:table-cell text-left px-3 py-2 font-medium text-muted-foreground">AI usage</th>
                        <th scope="col" className="sticky right-0 bg-card px-3 py-2 shadow-[-6px_0_6px_-6px_rgb(0_0_0/0.25)]"><span className="sr-only">Open</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.map((r) => (
                        <tr key={r.id} className="border-b last:border-0 hover:bg-muted/10 align-top">
                          <td className="px-3 py-2.5 min-w-[12rem]">
                            <Link href={`${BASE}/${r.id}`} className="font-medium hover:underline">{r.name ?? "Unnamed brokerage"}</Link>
                            {(r.is_demo || r.id === demoBrokerageId) && <Badge className="ml-1.5 bg-violet-100 text-violet-800 text-[10px] align-middle">Demo</Badge>}
                            <div className="text-xs text-muted-foreground">
                              {placeOf(r)} · {TIER_LABELS[r.plan_tier] ?? "Plan not set"}
                              {sourceLabel(r.signup_source) ? ` · ${sourceLabel(r.signup_source)}` : ""}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 max-w-[14rem]">
                            {healthBadge(r.health)}
                            {r.health_reasons.length > 0 && <div className="text-[11px] text-muted-foreground mt-1">{r.health_reasons.join(" · ")}</div>}
                          </td>
                          <td className="hidden min-[1400px]:table-cell px-3 py-2.5">{statusBadge(r.status)}</td>
                          <td className="px-3 py-2.5 text-xs">{label("subscription", r.subscription_status ?? "none")}</td>
                          <td className={`px-3 py-2.5 text-right ${r.open_incidents > 0 ? "font-medium text-amber-800" : "text-muted-foreground"}`}>{r.open_incidents}</td>
                          <td className="px-3 py-2.5 text-right text-xs">
                            {r.team_member_count}
                            {r.pending_invites > 0 && <div className="text-amber-800">+{r.pending_invites} invited</div>}
                          </td>
                          <td className="hidden min-[1400px]:table-cell px-3 py-2.5 text-right text-xs">{r.offices}</td>
                          <td className="hidden min-[1400px]:table-cell px-3 py-2.5 text-xs">{label("setup", r.onboarding_status)}</td>
                          <td className={`px-3 py-2.5 text-right ${r.price_on_record ? "" : r.is_demo ? "text-xs text-muted-foreground" : "text-xs text-amber-900"}`}>{revenueOf(r)}</td>
                          <td className="hidden min-[1400px]:table-cell px-3 py-2.5 text-xs">{label("usage", r.quota_status, "No allowance on record")}</td>
                          <td className="sticky right-0 bg-card px-3 py-2.5 text-right shadow-[-6px_0_6px_-6px_rgb(0_0_0/0.25)]">
                            <Button asChild size="sm" variant="outline">
                              <Link href={`${BASE}/${r.id}`} aria-label={`Open ${r.name ?? "brokerage"}`}>Open</Link>
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
            {result.pageCount > 1 && (
              <nav className="flex items-center justify-between gap-2 border-t px-4 py-3 text-sm" aria-label="Directory pages">
                {result.page > 1
                  ? <Link href={hrefWith(params, { page: String(result.page - 1) })} className="flex items-center gap-1 text-primary hover:underline"><ChevronLeft className="h-4 w-4" aria-hidden /> Previous</Link>
                  : <span className="text-muted-foreground flex items-center gap-1" aria-disabled="true"><ChevronLeft className="h-4 w-4" aria-hidden /> Previous</span>}
                <span className="text-muted-foreground" aria-current="page">Page {result.page} of {result.pageCount}</span>
                {result.page < result.pageCount
                  ? <Link href={hrefWith(params, { page: String(result.page + 1) })} className="flex items-center gap-1 text-primary hover:underline">Next <ChevronRight className="h-4 w-4" aria-hidden /></Link>
                  : <span className="text-muted-foreground flex items-center gap-1" aria-disabled="true">Next <ChevronRight className="h-4 w-4" aria-hidden /></span>}
              </nav>
            )}
          </CardContent>
        </Card>
      )}

      {/* Demo showcase — the persistent, resettable demo brokerage for sales tours */}
      <DemoShowcaseCard status={demoStatus.ok ? demoStatus.status ?? null : null} />
    </div>
  )
}
