"use client"

// Wave 107F — PRIVACY-SAFE NETWORK BENCHMARKS beside this brokerage's own numbers. Reads through
// app/actions/network-intelligence.ts (session tenant, tenant-admin gated). Network cells are k-anonymous
// aggregates of OPTED-IN brokerages only; nothing here names or reveals another brokerage.

import { useEffect, useState, useTransition } from "react"
import { Card } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { getNetworkBenchmarksBeside, setNetworkBenchmarksOptIn } from "@/app/actions/network-intelligence"
import { plainLabel, CHANNEL_LABEL } from "@/app/components/layout/plain-label"

// WAVE 159 (159K1, COPY-AUDIT): the benchmark metrics (lib/intelligence/network-benchmarks.ts NETWORK_BENCHMARK_METRICS) in words,
// and the market band (a two-letter state code, or the unknown band — marketBandForState) as a person would say it.
const METRIC_LABEL: Record<string, string> = {
  seller_campaign_conversion: "Seller campaigns that convert", brokerage_conversion: "Contacts who go on to transact",
  strategy_conversion: "Strategies that convert", provider_reliability: "Provider reliability", channel_response: "Replies by channel",
  content_performance: "Content performance", education_effectiveness: "Training that sticks",
}
const bandWords = (band: string) => (/^[a-z]{2}$/.test(band) ? `${band.toUpperCase()} market` : "Market not recorded")
const segmentWords = (segment: string) => (segment === "all" ? "all" : segment.split(" · ").map((p) => (/^[a-z]{2}$/.test(p) ? p.toUpperCase() : plainLabel(CHANNEL_LABEL, p))).join(" · "))

type View = Extract<Awaited<ReturnType<typeof getNetworkBenchmarksBeside>>, { ok: true }>

const pct = (r: number | null | undefined) => (r === null || r === undefined ? "—" : `${(r * 100).toFixed(1)}%`)

export function NetworkBenchmarksCard() {
  const [view, setView] = useState<View | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const load = () => start(async () => {
    const r = await getNetworkBenchmarksBeside()
    if (r.ok) { setView(r); setError(null) } else setError(r.error)
  })
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => start(async () => {
    const r = await setNetworkBenchmarksOptIn({ optIn: !view?.optedIn })
    if (!r.ok) setError(r.error)
    else load()
  })
  if (error && !view) return null
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold">Network benchmarks — you vs. the network</h2>
        <span className="text-xs text-muted-foreground">
          {view ? `${bandWords(view.marketBand)} · cells need ≥ ${view.minTenants} brokerages and ≥ ${view.minEvents} events${view.periodEnd ? ` · as of ${view.periodEnd}` : " · not published yet"}` : "loading…"}
        </span>
      </div>
      <Card className="p-3 space-y-2">
        {/* Wraps at 360 / 390 (the round-QZ review measured the button's right edge at 404px on a 390 screen). */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="min-w-0">{view?.optedIn ? "You contribute anonymized aggregates (no records, no names)." : "You are not contributing. You still see the network benchmarks."}</span>
          <Button size="sm" variant="outline" className="h-auto min-h-touch max-w-full whitespace-normal text-left" disabled={pending || !view} onClick={toggle}>{view?.optedIn ? "Stop contributing" : "Contribute anonymized aggregates"}</Button>
        </div>
        {error && <div className="text-xs text-red-700">{error}</div>}
        {view && view.rows.length === 0 ? <div className="text-xs text-muted-foreground">No measurable activity yet.</div> : view?.rows.slice(0, 24).map((r) => (
          // The metric's name wraps on a phone rather than ending in "…" (the round-QZ review read "Contacts who go on to
          // transact · FL" cut off at 360 / 390): the figures drop under it there and sit beside it from 640px.
          <div key={`${r.metric}|${r.segment}`} className="flex flex-col gap-0.5 text-xs sm:flex-row sm:justify-between sm:gap-2">
            <span className="min-w-0">{plainLabel(METRIC_LABEL, r.metric)} · {segmentWords(r.segment)}</span>
            <span className="tabular-nums sm:shrink-0">you {pct(r.own?.rate)}{r.own ? ` (n=${r.own.sample})` : ""} · network {r.network ? `${pct(r.network.rate)} (${r.network.tenantCount} brokerages)` : "suppressed"}</span>
          </div>
        ))}
      </Card>
    </section>
  )
}
