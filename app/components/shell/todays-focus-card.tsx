"use client"

/**
 * <TodaysFocusCard> — universal "what matters today" card.
 *
 * Reads UserTypeBrief shape; renders identically for every staff user_type.
 * Home dashboards mount this at the top with the user's brief data.
 *
 * Pattern: AI summary → top 3 priorities (severity-color-coded) → KPI metric strip.
 *
 * Vision moment: tap the play button to hear the brief read aloud in the
 * agent's cloned voice (ElevenLabs). Falls back to a professional voice if
 * no clone is set up.
 */

import Link from "next/link"
import { useRef, useState, useTransition, type ReactNode } from "react"
import {
  Sparkles, RefreshCw, AlertCircle, AlertTriangle, ShieldAlert,
  Pause, Loader2, Volume2,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import type { UserTypeBrief, Severity, BriefPriority, BriefMetric, OutcomeLens } from "@/lib/intelligence/user-type-briefs/types"
import { summarySaysQuietDay } from "@/lib/intelligence/user-type-briefs/types"
import { generateBriefAudio } from "@/app/actions/brief-audio"
import { MANAGERS, type ManagerKey } from "@/lib/kernel/manager-registry"

interface Props {
  brief: UserTypeBrief
  onRefresh?: () => void
  refreshing?: boolean
  /** A caller's last line inside the card (wave 159 round QZ pass 9, lane XA — agent home puts its "View full briefing →" link
   *  here, so it no longer floats between two cards with a second refresh). Absent for every other caller: nothing changes. */
  footer?: ReactNode
}

// WAVE 159 (lane 159K1): the owner's visual reference — the card is a white panel on the canvas, severity is said in words
// ("Needs you now", "Act today", …) on the state tokens, and the brief's FIRST priority leads as the one "Next best action"
// with the manager that owns it, by its English name (never the key).
const SEVERITY_CONFIG: Record<Severity, { label: string; icon: React.ReactElement; color: string; bg: string; edge: string }> = {
  critical: {
    label: "Needs you now",
    icon: <AlertCircle className="h-4 w-4 text-destructive" aria-hidden="true" />,
    color: "text-destructive",
    // A plain panel with a red border: red text on a red tint measures 4.4:1 in light mode (scripts/wave159-k1-guard.ts §H).
    bg: "bg-card border-destructive/40",
    edge: "border-l-destructive",
  },
  high: {
    label: "Act today",
    icon: <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />,
    color: "text-warning",
    bg: "bg-warning/5 border-warning/30",
    edge: "border-l-warning",
  },
  medium: {
    label: "This week",
    icon: <ShieldAlert className="h-4 w-4 text-info" aria-hidden="true" />,
    color: "text-info",
    bg: "bg-info/5 border-info/30",
    edge: "border-l-info",
  },
  low: {
    label: "When you can",
    icon: <ShieldAlert className="h-4 w-4 text-muted-foreground" aria-hidden="true" />,
    color: "text-muted-foreground",
    bg: "bg-muted/50 border-border",
    edge: "border-l-primary",
  },
}

/** The English name of the manager that owns an item — null when the item names none (or names no registered manager). */
function managerName(key: string | undefined): string | null {
  return key && key in MANAGERS ? MANAGERS[key as ManagerKey].label : null
}

// ─── THE FIVE OUTCOME QUESTIONS (wave 158, lane 158K) ────────────────────────────────────────────────────────────────
// Directive 158K: the dashboard leads with "what matters today · what AI can do · what needs my judgment · where it is
// stuck · what value it generated". This card is mounted at the top of every home dashboard (agent, brokerage,
// coordinator, compliance, lender, vendor), so the questions are answered HERE, once, from the brief the producers
// already wrote — no item is invented. A question the brief has nothing for says so in words.
// An empty question says its emptiness in six words or fewer, on ONE row beside the question (wave 159 round QZ pass 8, lane
// VF — the review: five headings, four over a full "… in today's brief." sentence, read as filler). The rule above stands
// (wave158-k §F: all five questions whenever any one has content, each empty one SAYING so); only the words got shorter.
export const OUTCOME_LENSES: ReadonlyArray<{ lens: OutcomeLens; question: string; none: string }> = [
  { lens: "today", question: "What matters today", none: "Nothing due today." },
  { lens: "ai_can_do", question: "What AI can do", none: "No AI-owned step today." },
  { lens: "needs_judgment", question: "What needs your judgment", none: "Nothing is waiting on your decision." },
  { lens: "stuck", question: "Where it is stuck", none: "Nothing stuck or overdue." },
  { lens: "value", question: "What value it generated", none: "No measured value today." },
]

/** Id prefixes the brief producers (lib/intelligence/user-type-briefs/*) already write, by the question they answer. */
const LENS_BY_ID_PREFIX: ReadonlyArray<[string, OutcomeLens]> = [
  ["standup-", "needs_judgment"], ["pending-approvals", "needs_judgment"], ["violation-", "needs_judgment"],
  ["compliance-", "needs_judgment"], ["license-", "needs_judgment"], ["allocation-recommendations", "needs_judgment"],
  ["team-isa-handoffs", "needs_judgment"], ["retention-flight-risk", "needs_judgment"],
  ["stuck-", "stuck"], ["overdue", "stuck"], ["deal-risk-", "stuck"], ["team-deals-risk", "stuck"], ["tc-risk-", "stuck"],
  ["tc-interventions", "stuck"], ["ledger-summary-drift", "stuck"], ["team-capacity-exceptions", "stuck"],
  ["team-missions-attention", "stuck"],
]

/** PURE — which question one priority answers: the producer's own `lens`, else its id, else its owner (a manager-owned
 *  next step is something the AI can carry), else "today". */
function outcomeLensFor(p: Pick<BriefPriority, "id" | "lens" | "manager">): OutcomeLens {
  if (p.lens) return p.lens
  const hit = LENS_BY_ID_PREFIX.find(([prefix]) => p.id.startsWith(prefix))
  if (hit) return hit[1]
  return p.manager ? "ai_can_do" : "today"
}

/** PURE — a "where it is stuck" count of zero says nothing is stuck: it is not shown as a figure, so the question reads its own
 *  "nothing … stuck or overdue" sentence — and a non-zero one ("1 Tasks overdue") replaces that sentence (wave 159 round QZ,
 *  fix lane FQ1: the agent home said "nothing stuck or overdue" in the stuck question while its metrics strip said 1 task
 *  overdue). Any other figure, a zero included, is shown as given. */
function metricSaysSomething(m: Pick<BriefMetric, "lens" | "value">): boolean {
  if (m.lens !== "stuck") return true
  return !(m.value === 0 || m.value === "0")
}

/** The one sentence a brief with nothing under ANY of the five questions shows in their place (owner, wave 159 round QZ: "if
 *  there is nothing new, then dont show those sections" — the lender and compliance homes printed five headings, each over its
 *  own "Nothing…/No…" line). A brief with something under even one question keeps all five, each saying in words when it has
 *  nothing (§F of scripts/wave158-k-guard.ts). Carried from lane R3's saved patch, finished by lane SH (SH10): the sentence
 *  now covers all five questions, not three. */
/** PURE — the strip's columns for `n` tiles: one row up to three, a 2×2 then one row of four, two columns past that (lane TC). */
function metricsGridColumns(n: number): string {
  if (n <= 1) return "grid-cols-1"
  if (n === 2) return "grid-cols-2"
  if (n === 3) return "grid-cols-3"
  return "grid-cols-2 sm:grid-cols-4"
}

const OUTCOME_LENSES_QUIET = "Nothing new in today's brief: nothing is due today or waiting on your decision, nothing is stuck, and no AI step or measured value is reported yet."

/** PURE — the brief sorted under the five questions, in the fixed order above. Metrics marked `value` answer the last.
 * @proofSeam scripts/wave158-k-guard.ts calls sortBriefIntoOutcomes directly on fixture inputs; production caller in this file: TodaysFocusCard. */
export function sortBriefIntoOutcomes(brief: Pick<UserTypeBrief, "priorities" | "metrics">): Array<{ lens: OutcomeLens; question: string; none: string; priorities: BriefPriority[]; metrics: BriefMetric[] }> {
  return OUTCOME_LENSES.map((l) => ({
    ...l,
    priorities: brief.priorities.filter((p) => outcomeLensFor(p) === l.lens),
    metrics: brief.metrics.filter((m) => m.lens === l.lens && metricSaysSomething(m)),
  }))
}

/** PURE — the words beside a metric's figure: its `labelOne` beside exactly 1 ("1 Deal at risk", never "1 Deals at risk" — wave
 *  159 round QZ pass 6, lane TA), else its label. */
export function metricLabel(m: Pick<BriefMetric, "label" | "labelOne" | "value">): string {
  return m.value === 1 && m.labelOne ? m.labelOne : m.label
}

export function TodaysFocusCard({ brief, onRefresh, refreshing, footer }: Props) {
  const [isPending, startTransition] = useTransition()
  const busy = refreshing || isPending

  // Audio state — generate on first play, cache in component for re-plays
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [audioLoading, setAudioLoading] = useState(false)
  const [audioPlaying, setAudioPlaying] = useState(false)
  const [audioError, setAudioError] = useState<string | null>(null)

  async function handlePlayPause() {
    setAudioError(null)

    // If already playing, pause
    if (audioPlaying && audioRef.current) {
      audioRef.current.pause()
      setAudioPlaying(false)
      return
    }

    // If audio already generated, just play
    if (audioUrl && audioRef.current) {
      audioRef.current.play().catch(() => setAudioError("Playback blocked"))
      setAudioPlaying(true)
      return
    }

    // First play: generate audio
    setAudioLoading(true)
    try {
      const result = await generateBriefAudio({ brief })
      if (result.success && result.audioDataUrl) {
        setAudioUrl(result.audioDataUrl)
        // play after audio element rerenders
        setTimeout(() => {
          audioRef.current?.play().catch(() => setAudioError("Playback blocked"))
          setAudioPlaying(true)
        }, 50)
      } else {
        setAudioError(result.error ?? "Voice unavailable")
      }
    } catch {
      setAudioError("Voice unavailable")
    } finally {
      setAudioLoading(false)
    }
  }

  if (!brief.summary && brief.priorities.length === 0 && brief.metrics.length === 0) {
    return null
  }

  const top = brief.priorities[0] ?? null
  const outcomes = sortBriefIntoOutcomes(brief)
  const topCtas = (top?.ctas ?? []).filter((c) => !!c.href)
  // The next best action answers "What matters today" when that is its question: it is drawn INSIDE that section, once, instead
  // of above the five questions with a dashed "— your next best action, above." row repeating it under the first one (wave 159
  // round QZ pass 6, lane TA — the review, agent home: the appraisal read as the next best action, then again under "What
  // matters today"). The five questions all stay; under any other question the top item is still named, not repeated.
  const topInToday = !!top && (outcomes.find((s) => s.lens === "today")?.priorities.includes(top) ?? false)
  const hero = top ? (
    <article aria-labelledby="focus-next-best-action" data-next-best-action className={`rounded-panel border border-border border-l-4 ${SEVERITY_CONFIG[top.severity].edge} bg-card p-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">Next best action</span>
        <span className={`text-xs font-semibold ${SEVERITY_CONFIG[top.severity].color}`}>{SEVERITY_CONFIG[top.severity].label}</span>
      </div>
      <h3 id="focus-next-best-action" className="mt-2 text-base font-semibold text-foreground">{top.title}</h3>
      {top.body && <p className="mt-1 text-sm text-muted-foreground">{top.body}</p>}
      {managerName(top.manager) && (
        <p className="mt-2 text-xs text-muted-foreground">Assigned manager: <span className="font-medium text-foreground">{managerName(top.manager)}</span></p>
      )}
      {topCtas.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {topCtas.map((cta, i) => (
            <Button key={i} asChild size="sm" variant={i === 0 ? "default" : "outline"} className="min-h-touch">
              <Link href={cta.href!}>{cta.label}</Link>
            </Button>
          ))}
        </div>
      )}
    </article>
  ) : null

  return (
    <Card className="rounded-panel border-border bg-card shadow-panel">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/10">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
            </div>
            <CardTitle className="text-base">Today&apos;s focus</CardTitle>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Button
              size="icon"
              variant="ghost"
              className="h-9 w-9"
              onClick={handlePlayPause}
              disabled={audioLoading}
              title={audioPlaying ? "Pause" : "Read brief aloud"}
              aria-label={audioPlaying ? "Pause brief audio" : "Play brief audio"}
            >
              {audioLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : audioPlaying ? (
                <Pause className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Volume2 className="h-4 w-4" aria-hidden="true" />
              )}
            </Button>
            {onRefresh && (
              <Button
                size="icon"
                variant="ghost"
                className="h-9 w-9"
                onClick={() => startTransition(() => onRefresh())}
                disabled={busy}
                title="Regenerate brief"
                aria-label="Regenerate today's brief"
              >
                <RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} aria-hidden="true" />
              </Button>
            )}
          </div>
          {/* Hidden audio element rendered when audio is generated */}
          {audioUrl && (
            <audio
              ref={audioRef}
              src={audioUrl}
              onEnded={() => setAudioPlaying(false)}
              onPause={() => setAudioPlaying(false)}
              onPlay={() => setAudioPlaying(true)}
            />
          )}
        </div>
        {/* The summary runs the card's full width under the title row (wave 159 round QZ, fix lane FQ1: at 360 it sat in a
            narrow column squeezed by the two icon buttons beside it). */}
        {brief.summary && (
          <p className="mt-2 text-sm leading-snug text-foreground">{brief.summary}</p>
        )}
        {audioError && (
          <p role="status" className="ml-12 mt-1.5 text-xs text-warning">
            {audioError}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {/* NEXT BEST ACTION — the brief's first priority: what, why, who owns it, how urgent, and the one-click path. Above the
            questions unless it answers "What matters today", where it is drawn instead (topInToday). */}
        {!topInToday && hero}

        {/* The five outcome questions — every one answered, in the same order on every home dashboard; a brief with nothing
            under any of them says so once instead of five times (OUTCOME_LENSES_QUIET). */}
        {/* When the headline already says it is a quiet day, that IS the "nothing new" sentence — a second one under it was the
            same news twice (wave 159 round QZ, lane TC). Any other empty brief still says it once here. */}
        {outcomes.every((section) => section.priorities.length === 0 && section.metrics.length === 0) ? (
          summarySaysQuietDay(brief.summary) ? null : (
            <p className="text-sm text-muted-foreground" data-testid="outcome-lenses-quiet">{OUTCOME_LENSES_QUIET}</p>
          )
        ) : (
        <div className="space-y-3" data-testid="outcome-lenses">
          {outcomes.map((section) => {
            const empty = section.priorities.length === 0 && section.metrics.length === 0
            return (
            // An empty question is one row — the question, then its sentence on the same line (wraps under it when narrow).
            <section key={section.lens} aria-label={section.question} data-outcome-lens={section.lens} className={empty ? "flex flex-wrap items-baseline gap-x-2 gap-y-0.5" : "space-y-2"}>
              <h3 className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">{section.question}</h3>
              {empty ? (
                <p className="text-xs text-muted-foreground">{section.none}</p>
              ) : null}
              {section.metrics.length > 0 && (
                <ul className="flex flex-wrap gap-3">
                  {/* A figure with a destination is ONE visible link — the number and its words ("1 Deal at risk" opens the deal).
                      Only the bare number used to link, styled as plain text with an underline on hover, so "Where it is stuck:
                      1 Deal at risk" read as text with no way to the deal (wave 159 round QZ pass 7, lane UA). */}
                  {section.metrics.map((m) => (
                    <li key={m.label} className="text-sm">
                      {m.href ? (
                        <Link href={m.href} className="inline-flex min-h-touch items-center text-primary underline underline-offset-2 hover:no-underline">
                          <span><span className="font-semibold">{m.value}</span> {metricLabel(m)}</span>
                        </Link>
                      ) : (
                        <>
                          <span className="font-semibold text-foreground">{m.value}</span>{" "}
                          <span className="text-muted-foreground">{metricLabel(m)}</span>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              {section.priorities.map((p) => {
                const cfg = SEVERITY_CONFIG[p.severity]
                // The next best action: drawn here in full when this is its question; under any other it is shown in full above,
                // and here it is named, not repeated.
                if (p === top) {
                  if (topInToday) return <div key={p.id}>{hero}</div>
                  return (
                    <p key={p.id} className="rounded-xl border border-dashed border-border px-3 py-2 text-xs text-muted-foreground">
                      <span className="font-medium text-foreground">{p.title}</span> — your next best action, above.
                    </p>
                  )
                }
                const owner = managerName(p.manager)
                return (
                  <div key={p.id} className={`rounded-xl border p-3 ${cfg.bg}`}>
                    <div className="flex items-start gap-2">
                      {/* No bare rank digit: under an outcome question it read as a count ("2" beside "3 items waiting for your
                          approval" — wave 159 round QZ, lane FR-A). The severity says the urgency in words below. */}
                      <div className="mt-0.5 flex shrink-0 items-center" aria-hidden="true">
                        {cfg.icon}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-foreground">{p.title}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">{p.body}</p>
                        <p className="mt-1 text-xs text-muted-foreground">
                          <span className={`font-semibold ${cfg.color}`}>{cfg.label}</span>
                          {owner && <> · {owner}</>}
                        </p>
                        {/* Only href-bearing CTAs are rendered. The href-less
                            branch that used to sit here produced a Button with no
                            handler — a dead control on the most prominent card in
                            the shell. Nothing produces a CTA without an href:
                            every builder in lib/intelligence/user-type-briefs
                            (agent via buildAgentPriorityCtas, broker, team-lead,
                            tc/compliance/lender/vendor) sets one, and the
                            actionType/actionPayload fields the fallback implied
                            have no producer and no dispatcher anywhere. If an
                            action-dispatch CTA is ever added, it needs a real
                            handler here — not a button that renders and waits. */}
                        {(() => {
                          const linkCtas = (p.ctas ?? []).filter((c) => !!c.href)
                          if (linkCtas.length === 0) return null
                          return (
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              {/* Every CTA under a question is secondary: the card has ONE primary, the next best action's own
                                  ("Complete task" and "Review them" had the same weight — wave 159 round QZ pass 6, lane TA). */}
                              {linkCtas.map((cta, ctaIdx) => (
                                <Button
                                  key={ctaIdx}
                                  asChild
                                  size="sm"
                                  variant="outline"
                                  className="min-h-touch text-xs"
                                >
                                  <Link href={cta.href!}>{cta.label}</Link>
                                </Button>
                              ))}
                            </div>
                          )
                        })()}
                      </div>
                    </div>
                  </div>
                )
              })}
            </section>
            )
          })}
        </div>
        )}

        {/* Metrics strip — the plain KPIs. A figure that answers one of the questions above is shown there, once, not again here. */}
        {brief.metrics.some((m) => !m.lens) && (
          <div className="border-t border-border pt-3">
            {/* The columns follow the count (lane TC): three counts in a 2-then-4 grid left "Flags, last 7 days" alone on a second
                row at 390 and an empty fourth column at 1440. Every tile is the same height and centered, link or not. */}
            <div className={`grid gap-3 ${metricsGridColumns(brief.metrics.filter((m) => !m.lens).length)}`} data-metrics-strip>
              {brief.metrics.filter((m) => !m.lens).map((m) => {
                const inner = (
                  <div className="text-center">
                    <div className="text-lg font-semibold tabular-nums text-foreground">{m.value}</div>
                    <div className="text-xs text-muted-foreground">{metricLabel(m)}</div>
                  </div>
                )
                return m.href ? (
                  <Link key={m.label} href={m.href} className="flex min-h-touch items-center justify-center rounded-xl p-1 transition hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {inner}
                  </Link>
                ) : (
                  <div key={m.label} className="flex min-h-touch items-center justify-center p-1">{inner}</div>
                )
              })}
            </div>
          </div>
        )}

        {brief.cached && (
          <p className="text-right text-xs text-muted-foreground">
            Saved earlier today · regenerate for fresh data
          </p>
        )}
        {footer ? <div className="border-t border-border pt-3" data-focus-footer="">{footer}</div> : null}
      </CardContent>
    </Card>
  )
}
