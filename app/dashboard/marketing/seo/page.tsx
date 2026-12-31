import Link from "next/link"
import { redirect } from "next/navigation"
import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity"
import { getTrendingKeywords, getCompetitorHighPerformers, getSearchDemandIntelligence } from "@/app/actions/marketing-intelligence"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Search } from "lucide-react"
import { SeoKeywordsDashboardClient } from "./seo-keywords-client"
import { CompetitorsClient } from "../competitors/competitors-client"
import { MarketTrendsPanel } from "./components/market-trends-panel"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import {
  AiCitationVisibilityCard,
  type CitationObservationRow,
} from "@/app/dashboard/intelligence/components/ai-citation-visibility-card"
import type { ShareObservationRow } from "@/lib/geo/citation-share"
import {
  allowedScopes, resolveScope, emptyScopeMessage, type CitationScope,
} from "@/lib/geo/citation-scope"
import { loadTenantMarkets, primaryMarketLabel } from "@/lib/geo/tenant-markets"
import { loadSearchVisibility } from "@/lib/geo/search-visibility"
import { Badge } from "@/components/ui/badge"
import { Trophy, TriangleAlert } from "lucide-react"
import { citationShare, describeCitationShare } from "@/lib/geo/citation-share"
import { FileText } from "lucide-react"
import { Radar } from "lucide-react"
import type { SearchVisibility, VisibilityStatus } from "@/lib/geo/search-visibility"
import { visibilityHeadline } from "@/lib/geo/search-visibility"

// TOMBSTONE: app/dashboard/marketing/seo/components/search-demand-card.tsx merged here (its one importer); this file is the survivor.
/**
 * SEARCH DEMAND — the dashboard reader for Google / search demand intelligence (wave 154, lane 154B; owner ruling R5(b):
 * "google search intelligence … stay"). One row per producer with its HONEST status (not connected / owner-held / ran),
 * and the topic ideas it would send to the topic pool. Evidence is shown with its kind: a measured count, a relative
 * index (never "searches"), or unknown. No person appears here — the producers emit category labels and counts only.
 */
type Data = Awaited<ReturnType<typeof getSearchDemandIntelligence>>

const PRODUCER_LABEL: Record<string, string> = {
  trends: "Google Trends (regional interest)",
  search_console: "Search Console (your own site)",
  first_party: "Your portal & site searches (consented)",
  keyword_intel: "Keyword intelligence",
  site_search: "Searches on your own site and portal (counted, never read)",
}
const SearchDemandCardSTATUS_LABEL: Record<string, string> = {
  ran: "Live", nothing_found: "Nothing new", not_connected: "Not connected", owner_held: "Needs your connection", refused: "Unavailable",
}

function evidenceText(e: { kind: string; value: number | null; unit: string | null }): string {
  if (e.value == null) return "volume unknown"
  if (e.unit === "relative_index_0_100") return `interest ${e.value}/100 (relative)`
  if (e.unit === "impressions") return `${e.value.toLocaleString()} impressions`
  if (e.unit === "distinct_contacts") return `${e.value} buyers asked`
  if (e.unit === "searches_per_month") return `${e.value.toLocaleString()} est. monthly searches`
  return e.kind === "unknown" ? "unknown" : String(e.value)
}

function SearchDemandCard({ data }: { data: Data }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Search className="h-4 w-4" />
          Search Demand
        </CardTitle>
        <CardDescription>What people in your market search for — turned into content topics, never into people.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!data.ok ? (
          <p className="text-sm text-muted-foreground">Search demand could not be read: {data.error}</p>
        ) : (
          data.producers.map((p) => (
            <div key={p.producer} className="rounded-lg border p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-sm">{PRODUCER_LABEL[p.producer] ?? p.producer}</span>
                <Badge variant={p.status === "ran" ? "default" : "secondary"} className="text-[10px]">{SearchDemandCardSTATUS_LABEL[p.status] ?? p.status}</Badge>
              </div>
              {p.reason && <p className="text-xs text-muted-foreground">{p.reason}</p>}
              {p.ideas.length > 0 && (
                <ul className="space-y-1">
                  {p.ideas.map((i) => (
                    <li key={i.title} className="text-sm flex flex-wrap items-center gap-2">
                      <span>{i.title}</span>
                      <span className="text-xs text-muted-foreground" title={i.evidence.note ?? undefined}>{evidenceText(i.evidence)}</span>
                    </li>
                  ))}
                </ul>
              )}
              {p.caveats.length > 0 && <p className="text-[11px] text-muted-foreground">{p.caveats.join(" · ")}</p>}
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/marketing/seo/search-visibility-card.tsx merged here (its one importer); this file is the survivor.
/**
 * C31 SEARCH VISIBILITY (wave 149, lane 149E — owner ruling 13: "the agent can see on their dashboard where they rank on
 * AI search, Google, etc.").
 *
 * Every row says which source it is, whether the OS can measure it, the number it read, how many answers or mentions that
 * number rests on, and the table it came from. A source the OS cannot measure (Google positions, until a Search Console
 * property is connected) is shown as NOT MEASURED with what would make it measurable — never as a zero and never as an
 * estimated rank. Recommendations come from the same ranking the weekly marketing planner reads.
 */
const STATUS_LABEL: Record<VisibilityStatus, string> = {
  measured: "Measured",
  no_observations: "No readings yet",
  not_measured: "Not measured",
  refused: "Not read",
}

function SearchVisibilityCard({ visibility }: { visibility: SearchVisibility }) {
  const v = visibility
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Radar className="h-4 w-4" />
          Search visibility
        </CardTitle>
        <CardDescription>{visibilityHeadline(v)}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5 text-sm">
        <div className="space-y-2">
          {v.sources.map((s) => (
            <div key={s.key} className="rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-medium">{s.label}</span>
                <Badge variant={s.status === "measured" ? "default" : "secondary"}>{STATUS_LABEL[s.status]}</Badge>
              </div>
              <p className="mt-1 text-muted-foreground">{s.summary}</p>
              <p className="mt-1 text-xs text-muted-foreground">
                Source: {s.evidence.source ?? "none connected"} · sample {s.evidence.sampleSize} · {s.evidence.method}
              </p>
              {s.waitingExternal && <p className="mt-1 text-xs text-muted-foreground">To measure it: {s.waitingExternal}</p>}
            </div>
          ))}
        </div>

        {v.markets && (
          <div>
            <p className="font-medium">Your markets (from Settings → Territories)</p>
            {v.markets.markets.length === 0 ? (
              <p className="text-muted-foreground">
                No settings territory yet.
                {v.markets.fallbackHint?.city ? ` Using ${v.markets.fallbackHint.city}, ${v.markets.fallbackHint.state} from your ${v.markets.fallbackHint.basis.replace(/_/g, " ")} until you add one.` : ""}
              </p>
            ) : (
              <ul className="mt-1 space-y-1">
                {v.markets.markets.slice(0, 8).map((m) => (
                  <li key={m.market} className="text-muted-foreground">
                    {m.city}, {m.state}{m.zips.length ? ` · ${m.zips.length} zip(s)` : ""} · public-record data:{" "}
                    {m.registry.status === "covered"
                      ? `${m.registry.queryableDatasets.length} dataset(s) (${m.registry.queryableDatasets.map((d) => d.c19).join(", ")})`
                      : m.registry.status.replace(/_/g, " ")}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {v.trends.length > 0 && (
          <div>
            <p className="font-medium">Trends</p>
            <ul className="mt-1 space-y-1">
              {v.trends.map((t) => (
                <li key={t.metric} className="text-muted-foreground">
                  {t.metric === "ai_citation_rate" ? "AI citation rate" : "Public mentions"}: {t.direction === "unknown" ? "direction unknown" : t.direction}
                  {t.current !== null && t.previous !== null ? ` (${t.previous} → ${t.current})` : ""} — {t.note}
                </li>
              ))}
            </ul>
          </div>
        )}

        {v.gaps.length > 0 && (
          <div>
            <p className="font-medium">Questions where you are not named</p>
            <ul className="mt-1 space-y-1">
              {v.gaps.slice(0, 6).map((g) => (
                <li key={g.query} className="text-muted-foreground">
                  “{g.query}” — {g.answersRead} answer(s) read{g.competitorsNamed.length ? `; named instead: ${g.competitorsNamed.slice(0, 3).join(", ")}` : "; no brokerage named yet"}
                </li>
              ))}
            </ul>
          </div>
        )}

        {v.competitors.length > 0 && (
          <div>
            <p className="font-medium">Competitors seen</p>
            <ul className="mt-1 space-y-1">
              {v.competitors.slice(0, 6).map((c) => (
                <li key={c.name} className="text-muted-foreground">{c.name} — {c.evidence.join("; ")}</li>
              ))}
            </ul>
          </div>
        )}

        {v.contentHooks.length > 0 && (
          <div>
            <p className="font-medium">What to make next</p>
            <ul className="mt-1 space-y-2">
              {v.contentHooks.slice(0, 5).map((h, i) => (
                <li key={`${h.kind}-${i}`}>
                  <span>{h.title}</span>
                  <p className="text-xs text-muted-foreground">{h.evidence.join(" · ")}</p>
                </li>
              ))}
            </ul>
          </div>
        )}

        <p className="text-xs text-muted-foreground">{v.rankPolicy}</p>
        {v.blindSpots.length > 0 && (
          <details className="text-xs text-muted-foreground">
            <summary>What could not be read ({v.blindSpots.length})</summary>
            <ul className="mt-1 list-disc pl-4">{v.blindSpots.slice(0, 12).map((b, i) => <li key={i}>{b}</li>)}</ul>
          </details>
        )}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/marketing/seo/landing-citation-card.tsx merged here (its one importer); this file is the survivor.
/**
 * LandingCitationCard — GEO visibility for LEAD-MAGNET / FAQ landing pages.
 *
 * The citation monitor's landing rail (lib/kernel/ai-search-citation-monitor.ts,
 * runLandingPageCitationMonitor) records one observation per (form, platform,
 * day) into ai_search_landing_citation_observations — including the demand
 * QUERY it actually asked, the provider that answered, the URL the answer
 * cited, and WHO ELSE the answer named (competitors_cited, m328) — and until
 * this card nothing rendered any of it: the only reader (the geo-gap runner)
 * consumed outcome counts alone. This is deliberately NOT the reels card
 * (AiCitationVisibilityCard): the landing rail observes lead_capture_forms,
 * not reel projects, and its rows carry the query and competitor share the
 * reels card has no place for — same-sounding tables, different capability.
 *
 * Presentational server component — the SEO/GEO page loads the rows (scoped
 * per lib/geo/citation-scope) and passes them in. Hidden when empty.
 */

interface LandingCitationRow {
  id: string
  platform: string
  outcome: string // 'cited' | 'not_cited' | 'not_checked'
  query: string | null
  cited_url: string | null
  provider: string | null
  public_slug: string | null
  observed_at: string | null
  /** string[] from detectCompetitorCitations; NULL when the search never ran. */
  competitors_cited: string[] | null
}

const OUTCOME_BADGE: Record<string, string> = {
  cited: "bg-emerald-100 text-emerald-700 border-emerald-200",
  not_cited: "bg-amber-100 text-amber-700 border-amber-200",
  not_checked: "bg-slate-100 text-slate-600 border-slate-200",
}

function competitorNames(row: LandingCitationRow): string[] {
  if (!Array.isArray(row.competitors_cited)) return []
  return row.competitors_cited.filter(
    (n): n is string => typeof n === "string" && n.trim().length > 0,
  )
}

function LandingCitationCard({ observations }: { observations: LandingCitationRow[] }) {
  if (observations.length === 0) return null

  const checked = observations.filter((o) => o.outcome !== "not_checked")
  const cited = checked.filter((o) => o.outcome === "cited").length
  const rate = checked.length > 0 ? Math.round((cited / checked.length) * 100) : null

  const recent = observations.slice(0, 10)

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-sky-600" />
          <div>
            <CardTitle className="text-base">Lead-Magnet Landing Page Citations</CardTitle>
            <CardDescription>
              The real questions AI search was asked, and whether it cited your FAQ landing pages
              {rate !== null ? ` — cited in ${rate}% of checked answers` : ""}
            </CardDescription>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        <ul className="divide-y">
          {recent.map((obs) => {
            const rivals = competitorNames(obs)
            return (
              <li key={obs.id} className="py-2 space-y-1 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0 flex-wrap">
                    <Badge variant="outline" className="text-[10px] capitalize">
                      {obs.platform.replace(/_/g, " ")}
                    </Badge>
                    <Badge
                      variant="outline"
                      className={`text-[10px] capitalize ${OUTCOME_BADGE[obs.outcome] ?? ""}`}
                    >
                      {obs.outcome.replace(/_/g, " ")}
                    </Badge>
                    {obs.provider && obs.provider !== "none" && (
                      <span className="text-[10px] text-muted-foreground">via {obs.provider}</span>
                    )}
                  </div>
                  <span className="text-xs text-muted-foreground shrink-0">
                    {obs.observed_at ? new Date(obs.observed_at).toLocaleDateString() : "—"}
                  </span>
                </div>
                {obs.query && (
                  <p className="text-xs text-foreground/90 truncate" title={obs.query}>
                    “{obs.query}”
                  </p>
                )}
                <p className="text-xs text-muted-foreground truncate">
                  {obs.cited_url ?? (obs.public_slug ? `/lm/${obs.public_slug}` : "")}
                  {/* NULL competitors means the search never ran; an empty list means
                      we looked and the answer named nobody else. Only name names when
                      the monitor actually looked. */}
                  {rivals.length > 0 && (
                    <span className="text-amber-700"> · also cited: {rivals.slice(0, 3).join(", ")}</span>
                  )}
                </p>
              </li>
            )
          })}
        </ul>
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/dashboard/marketing/seo/citation-share-card.tsx merged here (its one importer); this file is the survivor.
/**
 * GEO CITATION SHARE — the KPI a broker can act on.
 *
 * Two numbers, deliberately side by side, because they are different questions
 * and can move in OPPOSITE directions: the citation rate is our hit rate on the
 * answers we read, while share of voice is how much of the naming went to us
 * rather than to a rival. A broker whose rate doubled while a competitor's went
 * up six times is losing, and a card showing only the rate would congratulate
 * them for it.
 *
 * The sample size shown is ANSWERS READ, not observation rows. The monitor
 * writes five rows per answer (one per platform vocabulary, all scored from the
 * same fetched text), so counting rows would report a month of 50 real queries
 * as 250 checks. See lib/geo/citation-share.ts.
 */
function CitationShareCard({ rows }: { rows: ShareObservationRow[] }) {
  const share = citationShare(rows)

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base flex items-center gap-2">
          <Trophy className="h-4 w-4" />
          AI Citation Share
        </CardTitle>
        <CardDescription>
          When an AI answers a buyer&apos;s question in your market, how often does it name you —
          and how much of the naming goes to a competitor instead?
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">{describeCitationShare(share)}</p>

        {share.citationRatePct !== null && (
          <div className="grid grid-cols-2 gap-3">
            <Metric
              label="Citation rate"
              value={`${share.citationRatePct}%`}
              sub={`${share.queriesCited} of ${share.queriesChecked} answers read`}
            />
            <Metric
              label="Share of voice"
              // Null is NOT zero here: nobody was named at all. Saying 0% would
              // tell the broker a rival beat them when the category is open.
              value={share.shareOfVoicePct === null ? "—" : `${share.shareOfVoicePct}%`}
              sub={
                share.shareOfVoicePct === null
                  ? "no brokerage named yet"
                  : `${share.ourCitations} of ${share.ourCitations + share.competitorCitations} brokerage mentions`
              }
            />
          </div>
        )}

        {share.queriesNotChecked > 0 && (
          <p className="text-xs text-amber-700 flex items-start gap-1.5">
            <TriangleAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" />
            {share.queriesNotChecked} answer{share.queriesNotChecked === 1 ? "" : "s"} couldn&apos;t be
            read in this window. Those are excluded from both numbers — a monitoring gap is not a
            citation miss.
          </p>
        )}

        {share.topCompetitors.length > 0 && (
          <div>
            <p className="text-xs font-medium text-muted-foreground mb-2">Who else the AI named</p>
            <div className="space-y-1.5">
              {share.topCompetitors.slice(0, 5).map((c) => (
                <div key={c.name} className="flex items-center justify-between gap-2">
                  <span className="text-sm truncate">{c.name}</span>
                  <Badge variant="secondary" className="text-xs shrink-0">
                    {c.sharePct}% · {c.citations}
                  </Badge>
                </div>
              ))}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function Metric({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="text-2xl font-semibold tabular-nums mt-0.5">{value}</p>
      <p className="text-xs text-muted-foreground mt-0.5">{sub}</p>
    </div>
  )
}


export const metadata = {
  title: "SEO / GEO | Marketing",
  description: "Keywords, competitors, market trends, and AI-search (GEO) visibility",
}

const TABS = [
  { key: "keywords", label: "Keywords" },
  { key: "competitors", label: "Competitors" },
  { key: "trends", label: "Market Trends" },
  { key: "geo", label: "GEO / AI Visibility" },
] as const

type TabKey = (typeof TABS)[number]["key"]

export default async function SeoGeoPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; scope?: string }>
}) {
  const { tab, scope } = await searchParams
  const supabase = await createClient()

  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const { data: userData } = await supabase
    .from("users")
    .select("brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (!userData?.brokerage_id) redirect("/dashboard/onboarding")
  const brokerageId = userData.brokerage_id

  const activeTab: TabKey = (TABS.some((t) => t.key === tab) ? tab : "keywords") as TabKey

  // The default market for keyword + competitor tools — RULING 14 (wave 149, lane 149E): derived from the territories the
  // tenant entered in Settings (lib/geo/tenant-markets.ts — subscriber_service_areas ∪ lead_scraping_markets), with a
  // farm territory or the office address only as a labelled fallback. This used to read brokerages.city/state alone.
  const tenantMarkets = await loadTenantMarkets(supabase, brokerageId)
  const defaultTerritory = primaryMarketLabel(tenantMarkets)

  return (
    <div className="space-y-6 p-6">
      <div>
        <h1 className="text-2xl font-semibold">SEO / GEO</h1>
        <p className="text-sm text-muted-foreground mt-1">
          Rank higher and win AI-search visibility — manage keywords, track competitors, mine market
          trends, and monitor how AI engines cite you.
        </p>
      </div>

      {/* Tab bar */}
      <div className="border-b flex gap-1 overflow-x-auto">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={`/dashboard/marketing/seo?tab=${t.key}`}
            className={`whitespace-nowrap px-4 py-2 text-sm font-medium border-b-2 -mb-px transition-colors ${
              activeTab === t.key
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </div>

      {activeTab === "keywords" && (
        <KeywordsTab userId={user.id} brokerageId={brokerageId} defaultTerritory={defaultTerritory} />
      )}
      {activeTab === "competitors" && (
        <CompetitorsTab brokerageId={brokerageId} defaultTerritory={defaultTerritory ?? ""} />
      )}
      {activeTab === "trends" && <TrendsTab />}
      {activeTab === "geo" && <GeoTab brokerageId={brokerageId} requestedScope={scope ?? null} />}
    </div>
  )
}

// ─── Keywords ────────────────────────────────────────────────────────────────
async function KeywordsTab({
  userId,
  brokerageId,
  defaultTerritory,
}: {
  userId: string
  brokerageId: string
  defaultTerritory?: string
}) {
  const supabase = await createClient()
  const { data: keywords } = await supabase
    .from("seo_keywords")
    .select(
      "id, keyword, keyword_type, search_intent, target_location, search_volume, competition, difficulty_score, priority_score, is_active, created_at",
    )
    .eq("brokerage_id", brokerageId)
    .order("priority_score", { ascending: false, nullsFirst: false })

  return (
    <SeoKeywordsDashboardClient
      userId={userId}
      brokerageId={brokerageId}
      initialKeywords={keywords || []}
      defaultTerritory={defaultTerritory}
    />
  )
}

// ─── Competitors ─────────────────────────────────────────────────────────────
async function CompetitorsTab({
  brokerageId,
  defaultTerritory,
}: {
  brokerageId: string
  defaultTerritory: string
}) {
  const supabase = await createClient()
  const { agentId } = await getAgentContext()
  const { data: competitors } = await supabase
    .from("competitors")
    .select("id, competitor_name, competitor_url, created_at")
    .eq("brokerage_id", brokerageId)
    .order("created_at", { ascending: false })
    .limit(50)

  return (
    <CompetitorsClient
      initialCompetitors={competitors ?? []}
      agentId={agentId ?? ""}
      defaultMarketArea={defaultTerritory}
    />
  )
}

// ─── Market Trends ───────────────────────────────────────────────────────────
async function TrendsTab() {
  const [keywords, competitors, demand] = await Promise.all([
    getTrendingKeywords({ limit: 24 }),
    getCompetitorHighPerformers({ limit: 12 }),
    getSearchDemandIntelligence(),
  ])
  // WAVE 154 (lane 154B, owner ruling R5(b)): the search-demand reader sits beside the trends — each producer's honest status
  // and the topic ideas it feeds the topic pool (lib/content-intel/search-demand.ts).
  return (
    <div className="space-y-6">
      <SearchDemandCard data={demand} />
      <MarketTrendsPanel keywords={keywords} competitors={competitors} />
    </div>
  )
}

// ─── GEO / AI Visibility ─────────────────────────────────────────────────────
// SCOPED, per the owner's rule that GEO is for agents, teams AND brokerages.
// This read used to filter on brokerage_id alone, so an agent opened GEO to a
// company aggregate: every reel in the brokerage, none of them identifiable as
// theirs, and no way to see the one number they can actually move. The scope
// choices come from lib/geo/citation-scope — built from what the viewer ACTUALLY
// has (no team → no team tab), never from the role alone.
async function GeoTab({
  brokerageId, requestedScope,
}: { brokerageId: string; requestedScope: string | null }) {
  const supabase = await createClient()
  const { agentId, userType } = await getAgentContext()

  // The viewer's team, read from their own agents row — the same column the
  // monitor stamps onto each observation.
  let teamId: string | null = null
  if (agentId) {
    const { data: a } = await supabase.from("agents").select("team_id").eq("id", agentId).maybeSingle()
    teamId = (a as { team_id: string | null } | null)?.team_id ?? null
  }

  const choices = allowedScopes({ role: userType, agentId, teamId }, brokerageId)
  const active = resolveScope(choices, requestedScope, userType)

  const citationSince = new Date(Date.now() - 30 * 86_400_000).toISOString()
  let query = supabase
    .from("ai_search_citation_observations")
    // `query` is the prompt the monitor asked — the card shows it under each outcome.
    // agent_id / team_id are selected (m335 attribution) AND filtered on below.
    // At brokerage scope the card shows WHOSE observation each row is — a
    // broker reading a mixed list needs that to act on a "not cited" — so the
    // columns are rendered, not merely carried (same shape as the landing rail).
    .select("id, platform, outcome, cited_url, provider, public_slug, observed_at, project_id, observed_on, competitors_cited, query, agent_id, team_id")
    // The tenant filter ALWAYS applies. The scope filter narrows within it — it
    // never replaces it, so a narrower scope can never widen the read.
    .eq("brokerage_id", brokerageId)
  // The column names are spelled as literals (not `.eq(active.column, …)`) so
  // the columns this page pivots on stay visible to a column-level scan — the
  // landing rail below does the same. The outer guard is the shape
  // scripts/geo-scope-guard.ts holds: the scope filter only ever NARROWS.
  if (active.column !== "brokerage_id" && active.value) {
    query = active.column === "agent_id"
      ? query.eq("agent_id", active.value)
      : query.eq("team_id", active.value)
  }
  const { data: citationRows, error } = await query
    .gte("observed_at", citationSince)
    .order("observed_at", { ascending: false })
    .limit(60)
  const observations: CitationObservationRow[] = error
    ? []
    : ((citationRows ?? []) as CitationObservationRow[])

  // THE LANDING RAIL'S OBSERVATIONS (lane M2). runLandingPageCitationMonitor
  // records the same daily pass for lead-magnet / FAQ landing pages into its
  // OWN table (ai_search_landing_citation_observations — FK'd to
  // lead_capture_forms, deliberately not merged with the reels table above:
  // same-sounding, different capability), and until this read the only
  // consumer was the geo-gap runner's outcome counts. The query the AI was
  // asked, the provider, the cited URL, the agent/team attribution (m335) and
  // the competitor share (m328) had no reader at all. Same scope discipline as
  // the reels read: the tenant filter ALWAYS applies; the scope filter narrows
  // within it, spelled as literal branches so the columns stay visible to
  // every static scanner in this repo.
  let landingQuery = supabase
    .from("ai_search_landing_citation_observations")
    .select(
      "id, platform, outcome, query, cited_url, provider, public_slug, observed_at, competitors_cited, agent_id, team_id",
    )
    .eq("brokerage_id", brokerageId)
  if (active.column === "agent_id" && active.value) {
    landingQuery = landingQuery.eq("agent_id", active.value)
  } else if (active.column === "team_id" && active.value) {
    landingQuery = landingQuery.eq("team_id", active.value)
  }
  const { data: landingRows, error: landingErr } = await landingQuery
    .gte("observed_at", citationSince)
    .order("observed_at", { ascending: false })
    .limit(60)
  // §3: the error is read; a refused read renders as no card, never as a crash
  // or a fabricated zero-visibility claim.
  if (landingErr) {
    console.error("[seo/geo] landing citation observations read refused:", landingErr.message)
  }
  const landingObservations: LandingCitationRow[] = landingErr
    ? []
    : ((landingRows ?? []) as LandingCitationRow[])

  // C31 SEARCH VISIBILITY (wave 149, lane 149E — ruling 13): every source the OS can measure, each with its evidence, and
  // the ones it cannot (Google positions) said by name — never an invented rank. Same scope rule: the tenant filter always
  // applies and the agent/team scope only narrows the citation reads.
  const visibility = await loadSearchVisibility(supabase, brokerageId, {
    scope: active.column === "agent_id" && active.value ? { column: "agent_id", value: active.value }
      : active.column === "team_id" && active.value ? { column: "team_id", value: active.value } : null,
  })

  const scopeBar =
    choices.length > 1 ? (
      <div className="flex gap-1">
        {choices.map((c) => (
          <Link
            key={c.scope}
            href={`/dashboard/marketing/seo?tab=geo&scope=${c.scope}`}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              active.scope === c.scope
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {c.label}
          </Link>
        ))}
      </div>
    ) : null

  // The empty state only claims "nothing citable" when BOTH rails are empty —
  // a brokerage whose reels were never checked may still have landing-page
  // observations, and hiding them behind the reels empty state re-orphans them.
  if (observations.length === 0 && landingObservations.length === 0) {
    return (
      <div className="space-y-4">
        {scopeBar}
        <SearchVisibilityCard visibility={visibility} />
        <Card>
          <CardHeader>
            <CardTitle className="text-base flex items-center gap-2">
              <Search className="h-4 w-4" />
              GEO / AI-Search Visibility
            </CardTitle>
            <CardDescription>
              Whether AI search engines (ChatGPT, Perplexity, Gemini, Google AI Overviews) cite your
              published pages. Generative Engine Optimization is the new organic traffic.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {/* The reason for an empty state differs by scope — "you have published
                nothing citable yet" is a different fact from "your brokerage has no
                data", and only one of them is the viewer's to act on. */}
            <p className="text-sm text-muted-foreground py-6 text-center">
              {emptyScopeMessage(active.scope as CitationScope)}
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  // The share KPI collapses the per-platform rows onto the ANSWER they came
  // from, so its sample size is answers-read rather than rows-written.
  const shareRows: ShareObservationRow[] = (citationRows ?? []).map((r: any) => ({
    pageId: String(r.project_id ?? ""),
    observedOn: String(r.observed_on ?? String(r.observed_at ?? "").slice(0, 10)),
    outcome: r.outcome,
    competitorsCited: r.competitors_cited ?? null,
  }))

  return (
    <div className="space-y-4">
      {scopeBar}
      <SearchVisibilityCard visibility={visibility} />
      <CitationShareCard rows={shareRows} />
      <AiCitationVisibilityCard observations={observations} />
      <LandingCitationCard observations={landingObservations} />
    </div>
  )
}
