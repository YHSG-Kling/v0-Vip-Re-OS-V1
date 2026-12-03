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
import { useRef, useState, useTransition } from "react"
import {
  Sparkles, RefreshCw, AlertCircle, AlertTriangle, ShieldAlert,
  Pause, Loader2, Volume2,
} from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import type { UserTypeBrief, Severity, BriefPriority, BriefMetric, OutcomeLens } from "@/lib/intelligence/user-type-briefs/types"
import { generateBriefAudio } from "@/app/actions/brief-audio"

interface Props {
  brief: UserTypeBrief
  onRefresh?: () => void
  refreshing?: boolean
}

const SEVERITY_CONFIG: Record<Severity, { label: string; icon: React.ReactElement; color: string; bg: string }> = {
  critical: {
    label: "Critical",
    icon: <AlertCircle className="h-4 w-4 text-red-600" />,
    color: "text-red-700 dark:text-red-400",
    bg: "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900",
  },
  high: {
    label: "High",
    icon: <AlertTriangle className="h-4 w-4 text-orange-600" />,
    color: "text-orange-700 dark:text-orange-400",
    bg: "bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-900",
  },
  medium: {
    label: "Medium",
    icon: <ShieldAlert className="h-4 w-4 text-amber-600" />,
    color: "text-amber-700 dark:text-amber-400",
    bg: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900",
  },
  low: {
    label: "Low",
    icon: <ShieldAlert className="h-4 w-4 text-slate-500" />,
    color: "text-slate-700 dark:text-slate-400",
    bg: "bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-800",
  },
}

// ─── THE FIVE OUTCOME QUESTIONS (wave 158, lane 158K) ────────────────────────────────────────────────────────────────
// Directive 158K: the dashboard leads with "what matters today · what AI can do · what needs my judgment · where it is
// stuck · what value it generated". This card is mounted at the top of every home dashboard (agent, brokerage,
// coordinator, compliance, lender, vendor), so the questions are answered HERE, once, from the brief the producers
// already wrote — no item is invented. A question the brief has nothing for says so in words.
export const OUTCOME_LENSES: ReadonlyArray<{ lens: OutcomeLens; question: string; none: string }> = [
  { lens: "today", question: "What matters today", none: "Nothing in today's brief is due today." },
  { lens: "ai_can_do", question: "What AI can do", none: "No AI-owned next step is in today's brief." },
  { lens: "needs_judgment", question: "What needs your judgment", none: "Nothing is waiting on your decision in today's brief." },
  { lens: "stuck", question: "Where it is stuck", none: "Nothing in today's brief is reported as stuck or overdue." },
  { lens: "value", question: "What value it generated", none: "No measured value is in today's brief." },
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

/** PURE — the brief sorted under the five questions, in the fixed order above. Metrics marked `value` answer the last.
 * @proofSeam scripts/wave158-k-guard.ts calls sortBriefIntoOutcomes directly on fixture inputs; production caller in this file: TodaysFocusCard. */
export function sortBriefIntoOutcomes(brief: Pick<UserTypeBrief, "priorities" | "metrics">): Array<{ lens: OutcomeLens; question: string; none: string; priorities: BriefPriority[]; metrics: BriefMetric[] }> {
  return OUTCOME_LENSES.map((l) => ({
    ...l,
    priorities: brief.priorities.filter((p) => outcomeLensFor(p) === l.lens),
    metrics: brief.metrics.filter((m) => m.lens === l.lens),
  }))
}

export function TodaysFocusCard({ brief, onRefresh, refreshing }: Props) {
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

  return (
    <Card className="border-amber-200 dark:border-amber-900 bg-gradient-to-br from-amber-50/50 to-orange-50/30 dark:from-amber-950/20 dark:to-orange-950/10">
      <CardHeader className="pb-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2">
            <div className="flex items-center justify-center h-8 w-8 rounded-full bg-amber-100 dark:bg-amber-900/40 shrink-0">
              <Sparkles className="h-4 w-4 text-amber-600 dark:text-amber-400" />
            </div>
            <div>
              <CardTitle className="text-base">Today's Focus</CardTitle>
              {brief.summary && (
                <p className="text-sm text-foreground mt-1 leading-snug">{brief.summary}</p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Button
              size="icon"
              variant="ghost"
              className="h-7 w-7"
              onClick={handlePlayPause}
              disabled={audioLoading}
              title={audioPlaying ? "Pause" : "Read brief aloud"}
              aria-label={audioPlaying ? "Pause brief audio" : "Play brief audio"}
            >
              {audioLoading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : audioPlaying ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Volume2 className="h-3.5 w-3.5" />
              )}
            </Button>
            {onRefresh && (
              <Button
                size="icon"
                variant="ghost"
                className="h-7 w-7"
                onClick={() => startTransition(() => onRefresh())}
                disabled={busy}
                title="Regenerate brief"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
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
        {audioError && (
          <p className="text-[11px] text-amber-700 dark:text-amber-400 mt-1.5 ml-10">
            {audioError}
          </p>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {/* The five outcome questions — every one answered, in the same order on every home dashboard. */}
        <div className="space-y-3" data-testid="outcome-lenses">
          {sortBriefIntoOutcomes(brief).map((section) => (
            <section key={section.lens} aria-label={section.question} data-outcome-lens={section.lens} className="space-y-2">
              <h3 className="text-caption font-semibold uppercase tracking-wide text-muted-foreground">{section.question}</h3>
              {section.priorities.length === 0 && section.metrics.length === 0 ? (
                <p className="text-xs text-muted-foreground">{section.none}</p>
              ) : null}
              {section.metrics.length > 0 && (
                <ul className="flex flex-wrap gap-3">
                  {section.metrics.map((m) => (
                    <li key={m.label} className="text-sm">
                      {m.href ? <Link href={m.href} className="inline-flex min-h-touch items-center font-semibold text-foreground underline-offset-2 hover:underline">{m.value}</Link> : <span className="font-semibold text-foreground">{m.value}</span>}{" "}
                      <span className="text-muted-foreground">{m.label}</span>
                    </li>
                  ))}
                </ul>
              )}
              {section.priorities.map((p) => {
                const cfg = SEVERITY_CONFIG[p.severity]
                const idx = brief.priorities.indexOf(p)
                return (
                  <div key={p.id} className={`rounded-lg border p-3 ${cfg.bg}`}>
                    <div className="flex items-start gap-2">
                      <div className="shrink-0 mt-0.5 flex items-center gap-1.5">
                        <span className={`text-xs font-bold ${cfg.color}`}>{idx + 1}</span>
                        {cfg.icon}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground">{p.title}</p>
                        <p className="text-xs text-muted-foreground mt-0.5">{p.body}</p>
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
                              {linkCtas.map((cta, ctaIdx) => (
                                <Button
                                  key={ctaIdx}
                                  asChild
                                  size="sm"
                                  variant={ctaIdx === 0 ? "default" : "outline"}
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
          ))}
        </div>

        {/* Metrics strip */}
        {brief.metrics.some((m) => m.lens !== "value") && (
          <div className="border-t border-amber-200/50 dark:border-amber-900/50 pt-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {brief.metrics.filter((m) => m.lens !== "value").map((m) => {
                const inner = (
                  <div className="text-center">
                    <div className="text-lg font-semibold text-foreground">{m.value}</div>
                    <div className="text-[11px] text-muted-foreground">{m.label}</div>
                  </div>
                )
                return m.href ? (
                  <Link key={m.label} href={m.href} className="hover:bg-white/40 dark:hover:bg-black/20 rounded p-1 transition">
                    {inner}
                  </Link>
                ) : (
                  <div key={m.label}>{inner}</div>
                )
              })}
            </div>
          </div>
        )}

        {brief.cached && (
          <p className="text-[10px] text-muted-foreground text-right">
            Cached · regenerate for fresh data
          </p>
        )}
      </CardContent>
    </Card>
  )
}
