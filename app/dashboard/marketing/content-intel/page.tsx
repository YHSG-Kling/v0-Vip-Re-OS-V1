/**
 * app/dashboard/marketing/content-intel/page.tsx
 *
 * Wave 19 — brokerage content-intel admin UI. Server component lists every
 * source visible to the caller's brokerage (platform-wide + brokerage-private),
 * with a client-side form to add new sources + toggles to enable/disable.
 *
 * The forms write through the canonical server actions
 * (app/actions/content-intel/sources.ts) which gate on getAgentContext().
 */
import { listContentSources, type ContentSourceRow } from "@/app/actions/content-intel/sources"
import { ContentSourceForm, SaveTopicObservationForm } from "./content-source-form"
import { ToggleButton, DeleteSourceButton } from "./toggle-button"
import { EventsAndCirclesPanel } from "./events-and-circles-panel"
import { getIntelligenceBriefAction } from "./topic-actions"
import { TOPIC_DISCOVERY_LADDER, DISCOVERY_STATUS_LABELS } from "@/lib/content-intel/topic-themes"
import { THEM_FIRST_TOPIC_TREATMENTS, composeThemFirstTreatment } from "@/lib/marketing/them-first-draft-brief"

export const dynamic = "force-dynamic"
export const runtime = "nodejs"

export default async function ContentIntelPage() {
  const result = await listContentSources()
  if (!result.ok) {
    return (
      <div className="p-8">
        <h1 className="text-2xl font-bold">Content Intelligence</h1>
        <p className="mt-4 text-red-600">{result.error}</p>
      </div>
    )
  }

  const brief = await getIntelligenceBriefAction()
  const platform = result.sources.filter((s) => s.brokerage_id === null)
  const local    = result.sources.filter((s) => s.brokerage_id !== null)

  return (
    <div className="p-8 max-w-6xl mx-auto space-y-8">
      <div>
        <h1 className="text-2xl font-bold">Content Intelligence</h1>
        <p className="mt-2 text-sm text-gray-600">
          Sources feed your brokerage&apos;s podcast, newsletter video, marketing-agent
          weekly plan, and just-listed reels with VALUE-FIRST topics. Platform-wide
          sources cover real estate broadly; add your own to bring in
          neighborhood-specific Instagram hashtags, competitor handles, or local RSS
          feeds — the topic bank tags them as LOCAL and the picker boosts them +15.
        </p>
        <p className="mt-2 text-sm">
          <a className="text-blue-600 underline" href="/dashboard/marketing/content-intel/topics">Open the topic bank</a>{" "}
          — every intelligence topic with its source, evidence and approval state.
        </p>
      </div>

      {/* Wave 155 (155H, directive H4): today's intelligence brief per active territory. */}
      <IntelligenceBriefSection brief={brief} />

      {/* Wave 159 (159G): where topic ideas come from, with each source's rights and status, and the four sample treatments. */}
      <DiscoveryLadderSection />
      <ThemFirstTreatmentsSection />

      {/* Wave 154 (154G3): local events (G8) and circle methods (G9) — app/actions/events-and-circles.ts. */}
      <EventsAndCirclesPanel />

      <section>
        <h2 className="text-lg font-semibold mb-3">Add a source</h2>
        <ContentSourceForm />
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">Save a topic idea</h2>
        <SaveTopicObservationForm />
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">
          Your sources <span className="text-gray-500 font-normal">({local.length})</span>
        </h2>
        {local.length === 0 ? (
          <p className="text-sm text-gray-500">
            No brokerage-private sources yet. Add one above to start feeding
            local content into your weekly plan.
          </p>
        ) : (
          <SourceTable sources={local} editable />
        )}
      </section>

      <section>
        <h2 className="text-lg font-semibold mb-3">
          Platform-wide sources{" "}
          <span className="text-gray-500 font-normal">({platform.length})</span>
        </h2>
        <p className="text-xs text-gray-500 mb-3">Read-only — these run for every brokerage.</p>
        <SourceTable sources={platform} editable={false} />
      </section>
    </div>
  )
}

/** Wave 159 (159G): the discovery ladder — every source, what it may be used for, and whether it runs today (plain English). */
function DiscoveryLadderSection() {
  const running = TOPIC_DISCOVERY_LADDER.filter((r) => r.status === "live").length
  return (
    <section>
      <h2 className="text-lg font-semibold mb-1">Where topic ideas come from</h2>
      <p className="text-xs text-gray-500 mb-3">
        {running} of {TOPIC_DISCOVERY_LADDER.length} sources run today. Nextdoor and Facebook groups are never collected without a recorded
        authorization — when one is held, the next lawful source below keeps your topic pool full. Public posts are ideas only: reworded, never
        copied, never a lead.
      </p>
      <div className="overflow-x-auto border rounded-lg">
        <table className="w-full text-sm">
          <thead className="bg-gray-50 text-left">
            <tr>
              <th className="px-3 py-2 font-semibold">Source</th>
              <th className="px-3 py-2 font-semibold">How it is used</th>
              <th className="px-3 py-2 font-semibold">Terms checked</th>
              <th className="px-3 py-2 font-semibold">Freshness</th>
              <th className="px-3 py-2 font-semibold">Status</th>
            </tr>
          </thead>
          <tbody>
            {TOPIC_DISCOVERY_LADDER.map((r) => {
              const next = r.next ? TOPIC_DISCOVERY_LADDER.find((x) => x.key === r.next) : null
              return (
                <tr key={r.key} className="border-t align-top">
                  <td className="px-3 py-2 font-medium">{r.label}</td>
                  <td className="px-3 py-2 text-gray-600">{r.usage}</td>
                  <td className="px-3 py-2 text-gray-600">{r.terms.read.startsWith("NOT REACHED") ? `Could not be read (${r.terms.read.slice(12)})` : `Read ${r.terms.read}`}</td>
                  <td className="px-3 py-2 text-gray-600">{r.latency}</td>
                  <td className="px-3 py-2">
                    {DISCOVERY_STATUS_LABELS[r.status]}
                    <span className="block text-xs text-gray-500">{r.statusReason}{next ? ` Instead: ${next.label}.` : ""}</span>
                    {r.ownerAction && <span className="block text-xs text-gray-700 mt-1">To open it: {r.ownerAction}</span>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

/** Wave 159 (159G): the four original "them first" treatments — each needs real, sourced local evidence before a draft. */
function ThemFirstTreatmentsSection() {
  return (
    <section>
      <h2 className="text-lg font-semibold mb-1">Sample treatments (SIMULATED until evidence is attached)</h2>
      <p className="text-xs text-gray-500 mb-3">
        Original pieces that lead with the reader&apos;s question. Each one is drafted only after every required fact has a named source and date;
        nothing is filled in for you. Every treatment runs the fair-housing review before a draft.
      </p>
      <ul className="space-y-3 text-sm">
        {THEM_FIRST_TOPIC_TREATMENTS.map((t) => {
          const c = composeThemFirstTreatment(t.key, { simulated: true })
          if (!c) return null
          return (
            <li key={t.key} className="border rounded-lg p-3">
              <p className="font-medium">{c.title}</p>
              <p className="text-gray-600">The reader asks: {c.publicQuestion}</p>
              <p className="text-gray-600">Practical next step: {c.nextStep}</p>
              <p className="text-gray-600">Formats: {c.formats.join(", ")} · Guardrail: {c.guardrail}</p>
              <p className="text-xs text-gray-500 mt-1">SIMULATED · {c.statusLabel}</p>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

type BriefResult = Awaited<ReturnType<typeof getIntelligenceBriefAction>>

function IntelligenceBriefSection({ brief }: { brief: BriefResult }) {
  if (!brief.success) {
    return (
      <section>
        <h2 className="text-lg font-semibold mb-3">Today&apos;s intelligence brief</h2>
        <p className="text-sm text-red-600">{brief.error}</p>
      </section>
    )
  }
  const b = brief.brief
  const groups = [
    ...b.territories.map((t) => ({ key: t.id, label: t.label, entries: t.entries })),
    { key: "tenant", label: "Across your brokerage", entries: b.tenantWide },
  ].filter((g) => g.entries.length > 0)
  return (
    <section>
      <h2 className="text-lg font-semibold mb-1">Today&apos;s intelligence brief</h2>
      <p className="text-xs text-gray-500 mb-3">
        Topics found or seen again in the last {b.windowHours} hours ({b.freshTotal} fresh in all), cheapest truthful source first: your own
        customers&apos; questions, verified local facts, search demand, then public conversation (ideas only, never a lead). Engagement is
        shown only where the source measured or reported it, and never as your own.
      </p>
      {groups.length === 0 ? (
        <p className="text-sm text-gray-500">Nothing new today.</p>
      ) : (
        groups.map((g) => (
          <div key={g.key} className="mb-4">
            <h3 className="font-medium text-sm mb-1">{g.label}</h3>
            <ul className="text-sm space-y-1">
              {g.entries.slice(0, 12).map((e) => (
                <li key={e.id}>
                  <span className="font-medium">{e.title}</span>{" "}
                  <span className="text-gray-500">
                    · {e.rung.replace(/_/g, " ")} · evidence {e.evidence.kind}
                    {e.evidence.value !== null ? ` (${e.evidence.metric ?? "value"} ${e.evidence.value})` : ""} · next:{" "}
                    {e.route.route.replace(/_/g, " ")} — {e.route.why}
                  </span>
                  {e.route.destination ? (
                    <>
                      {" "}
                      <a href={e.route.destination.href} className="text-blue-600 underline">
                        {e.route.destination.label}
                      </a>
                    </>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        ))
      )}
      {b.cost && (
        <p className="text-xs text-gray-600 mt-2">
          Last {b.cost.windowDays} days: intelligence spend {b.cost.spendUsd === null ? "unknown" : `$${b.cost.spendUsd}`} ({b.cost.spendBasis});{" "}
          {b.cost.topicLinkedAssets} topic-linked asset(s); cost per asset{" "}
          {b.cost.costPerTopicLinkedAsset === null ? "unknown" : `$${b.cost.costPerTopicLinkedAsset}`} (drafts included — not delivery). Cost per
          DELIVERED asset: {b.cost.costPerDeliveredAsset === null ? "unknown" : `$${b.cost.costPerDeliveredAsset}`} ({b.cost.deliveryBasis}).
          {b.cost.bySource.length > 0 ? ` Charged calls by source: ${b.cost.bySource.map((s) => `${s.vendor} ${s.chargedCalls} ($${s.spendUsd})`).join(", ")}.` : ""}{" "}
          Cost per assisted conversation and per qualified contact: unknown ({b.cost.unknownBecause}).
        </p>
      )}
      {b.campaignBundlesHref ? (
        <p className="text-xs text-gray-600 mt-1">
          An approved piece can ride a multi-channel send: <a href={b.campaignBundlesHref} className="text-blue-600 underline">campaign bundles</a>.
        </p>
      ) : null}
    </section>
  )
}

function SourceTable({
  sources,
  editable,
}: {
  sources: ContentSourceRow[]
  editable: boolean
}) {
  const list = sources
  return (
    <div className="overflow-x-auto border rounded-lg">
      <table className="w-full text-sm">
        <thead className="bg-gray-50 text-left">
          <tr>
            <th className="px-3 py-2 font-semibold">Label</th>
            <th className="px-3 py-2 font-semibold">Type</th>
            <th className="px-3 py-2 font-semibold">Detail</th>
            <th className="px-3 py-2 font-semibold">Last run</th>
            <th className="px-3 py-2 font-semibold">Status</th>
            {editable && <th className="px-3 py-2"></th>}
          </tr>
        </thead>
        <tbody>
          {list.map((s) => (
            <tr key={s.id} className="border-t">
              <td className="px-3 py-2">{s.label ?? <span className="text-gray-500">—</span>}</td>
              <td className="px-3 py-2">
                <code className="text-xs bg-gray-100 px-1 py-0.5 rounded">
                  {s.source_type === "youtube_search" ? "exa_query" : s.source_type}
                </code>
              </td>
              <td className="px-3 py-2 max-w-md truncate text-gray-600">
                {detailFor(s.source_type, s.source_config)}
              </td>
              <td className="px-3 py-2 text-gray-500">
                {s.last_run_at ? new Date(s.last_run_at).toLocaleString() : "—"}
              </td>
              <td className="px-3 py-2">
                <span
                  className={
                    s.is_active
                      ? "inline-block px-2 py-0.5 rounded text-xs bg-green-100 text-green-800"
                      : "inline-block px-2 py-0.5 rounded text-xs bg-gray-200 text-gray-600"
                  }
                >
                  {s.is_active ? "active" : "paused"}
                </span>
              </td>
              {editable && (
                <td className="px-3 py-2 text-right whitespace-nowrap">
                  <ToggleButton id={s.id} isActive={s.is_active} />
                  <DeleteSourceButton id={s.id} label={s.label} />
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function detailFor(type: string, cfg: Record<string, unknown>): string {
  if (type === "reddit") {
    return `r/${(cfg as { subreddit?: string }).subreddit ?? "?"} · ${(cfg as { window?: string }).window ?? "week"}`
  }
  if (type === "youtube_search") {
    return `Exa: ${((cfg as { query?: string }).query ?? "?").slice(0, 80)}`
  }
  if (type === "rss") {
    return `RSS: ${((cfg as { feed_url?: string }).feed_url ?? "?").replace(/^https?:\/\//, "").slice(0, 80)}`
  }
  if (type === "apify_actor") {
    return `Apify: ${(cfg as { actor?: string }).actor ?? "?"}`
  }
  return JSON.stringify(cfg).slice(0, 80)
}
