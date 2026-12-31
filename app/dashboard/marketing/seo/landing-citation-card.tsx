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

import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { FileText } from "lucide-react"
import { Trophy, TriangleAlert } from "lucide-react"
import { citationShare, describeCitationShare, type ShareObservationRow } from "@/lib/geo/citation-share"
import { Radar } from "lucide-react"
import type { SearchVisibility, VisibilityStatus } from "@/lib/geo/search-visibility"
import { visibilityHeadline } from "@/lib/geo/search-visibility"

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

export function SearchVisibilityCard({ visibility }: { visibility: SearchVisibility }) {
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
export function CitationShareCard({ rows }: { rows: ShareObservationRow[] }) {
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


export interface LandingCitationRow {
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

export function LandingCitationCard({ observations }: { observations: LandingCitationRow[] }) {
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
