// app/dashboard/listings/[id]/showings/showing-intelligence-card.tsx — WAVE 159 round QZ (lane FE).
//
// The listing showings page's "Showing Intelligence" card, out of page.tsx so it can be rendered INSIDE the page's padded
// layout (ShowingsClient's `intelligence` slot, below the title) and driven by scripts/wave159-fe-guard.ts. Three findings
// from the running app, each fixed here:
//   1. A FAILED read (`success:false` — the AI gateway was not configured) printed the EMPTY line, "Intelligence builds as
//      showing feedback comes in." A failure now says so: "Showing intelligence is unavailable right now". Fail closed —
//      "nobody could check" never renders as "nothing yet".
//   2. A SUCCESS rendered nothing: the card read positivePatterns / objectionPatterns / pricingSignal, keys the action
//      (app/actions/ai-showing-management.ts getAIShowingInsights) has never returned. It reads the action's own keys now.
//   3. "View showings" linked to the global /showings from a single-listing page. It links to this listing's list.
// No "use client": a plain component the server page renders and hands to the client layout as a node.

import Link from "next/link"
import { Eye } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

/** What getAIShowingInsights returns, as far as this card reads it. */
export interface ShowingInsightsResult {
  success?: boolean
  error?: string
  insights?: {
    totalShowings?: number
    completedShowings?: number
    cancelledShowings?: number
    feedbackReceived?: number
    performanceSummary?: string
    strengths?: unknown
    improvements?: unknown
    recommendations?: unknown
  } | null
}

export type ShowingIntelligenceState =
  | { kind: "unavailable" }
  | { kind: "empty" }
  | { kind: "ready"; total: number; completed: number; feedback: number; summary: string | null; strengths: string[]; improvements: string[]; recommendations: string[] }

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").slice(0, 3) : [])
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/** PURE. Which of the three states a result is. Anything but an explicit success is UNAVAILABLE (fail closed). */
export function showingIntelligenceState(result: ShowingInsightsResult | null | undefined): ShowingIntelligenceState {
  if (!result || result.success !== true || !result.insights) return { kind: "unavailable" }
  const i = result.insights
  const total = count(i.totalShowings)
  if (total === 0) return { kind: "empty" }
  return {
    kind: "ready", total, completed: count(i.completedShowings), feedback: count(i.feedbackReceived),
    summary: typeof i.performanceSummary === "string" && i.performanceSummary.trim() ? i.performanceSummary.trim() : null,
    strengths: strings(i.strengths), improvements: strings(i.improvements), recommendations: strings(i.recommendations),
  }
}

export const SHOWING_INTELLIGENCE_UNAVAILABLE = "Showing intelligence is unavailable right now"

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`

export function ShowingIntelligenceCard({ result, listingId, windowDays = 30 }: { result: ShowingInsightsResult | null | undefined; listingId: string; windowDays?: number }) {
  const state = showingIntelligenceState(result)
  const listHref = `/dashboard/listings/${listingId}/showings#showings-list`
  return (
    <Card data-showing-intelligence={state.kind}>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <Eye className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          Showing Intelligence
          <span className="text-xs font-normal text-muted-foreground">· this listing, last {windowDays} days</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {state.kind === "unavailable" ? (
          <p className="text-xs text-muted-foreground" role="status">
            {SHOWING_INTELLIGENCE_UNAVAILABLE}. The showings and feedback below are unaffected.
          </p>
        ) : state.kind === "empty" ? (
          <p className="text-xs text-muted-foreground">
            No showings of this listing in the last {windowDays} days yet. Intelligence builds as showings and feedback come in.
            <Link href={listHref} className="text-blue-600 ml-1 hover:underline">View showings</Link>
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            <p className="text-muted-foreground">
              {n(state.total, "showing", "showings")} · {state.completed} completed · {state.feedback} with feedback
            </p>
            {state.summary && <p className="text-foreground">{state.summary}</p>}
            {state.strengths.length > 0 && (
              <div>
                <p className="font-medium text-green-700">Working well</p>
                <ul className="list-disc pl-4 text-muted-foreground">{state.strengths.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            )}
            {state.improvements.length > 0 && (
              <div>
                <p className="font-medium text-amber-700">To improve</p>
                <ul className="list-disc pl-4 text-muted-foreground">{state.improvements.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            )}
            {state.recommendations.length > 0 && (
              <div>
                <p className="font-medium text-blue-700">Next steps</p>
                <ul className="list-disc pl-4 text-muted-foreground">{state.recommendations.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            )}
            <Link href={listHref} className="inline-block text-blue-600 hover:underline">View showings</Link>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
