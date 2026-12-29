"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Progress } from "@/components/ui/progress"
import { Loader2, TrendingUp, TrendingDown, Zap, BarChart3 } from "lucide-react"
import { predictMarketShift, findMarketArbitrage } from "@/app/actions/ai-predictions"
import { aiOffNotice } from "@/lib/ai/ai-error"

interface MarketIntelligencePanelProps {
  city: string
  state: string
  agentId: string
  /** Decided on the SERVER (whether a model provider key exists — the test app/dashboard/transactions/page.tsx makes for
   *  the risk scan); only the boolean crosses to the client. Absent → treated as configured, as before. */
  aiConfigured?: boolean
  /** The AI-off line, worded on the SERVER for this viewer and brokerage (lib/ai/ai-error.ts aiOffNotice — it names who can turn
   *  it on). Absent → the same line for "your brokerage", addressed to an agent. */
  aiOffLine?: string
}

/** The line shown when a run did not come back (wave 159 round QZ, lane FL): a click used to clear the panel and show
 *  nothing, which reads as "no signals" rather than "it did not run". */
export const MARKET_RUN_FAILED = "This didn't run just now — the AI service or your listing feed may be unavailable. Try again in a moment."
// Wave 159 round QZ (lane FR-C): "no AI provider is configured" was implementation wording addressed to an agent, with no next
// step. The line is now the ONE AI-off notice (lib/ai/ai-error.ts aiOffNotice), which says who can turn it on. Lane TC: it names
// BOTH tools the card offers — it explained "market prediction" and was silent on "Find underpriced homes".
export const MARKET_TOOLS = "Market predictions and underpriced-home scans"
export const MARKET_AI_UNAVAILABLE = aiOffNotice(MARKET_TOOLS, { plural: true })

export function MarketIntelligencePanel({ city, state, agentId, aiConfigured = true, aiOffLine }: MarketIntelligencePanelProps) {
  const [shiftData, setShiftData] = useState<any>(null)
  const [arbitrageData, setArbitrageData] = useState<any>(null)
  const [loadingShift, setLoadingShift] = useState(false)
  const [loadingArbitrage, setLoadingArbitrage] = useState(false)
  const [runFailed, setRunFailed] = useState(false)

  const runMarketShift = async () => {
    setLoadingShift(true)
    setRunFailed(false)
    try {
      const result = await predictMarketShift({ city, state })
      const ok = !!result && !(result as any).error
      setShiftData(ok ? result : null)
      if (!ok) setRunFailed(true)
    } catch {
      setShiftData(null)
      setRunFailed(true)
    } finally {
      setLoadingShift(false)
    }
  }

  const runArbitrage = async () => {
    setLoadingArbitrage(true)
    setRunFailed(false)
    try {
      const result = await findMarketArbitrage({ city, state, agentId })
      const ok = !!result && !(result as any).error
      setArbitrageData(ok ? result : null)
      if (!ok) setRunFailed(true)
    } catch {
      setArbitrageData(null)
      setRunFailed(true)
    } finally {
      setLoadingArbitrage(false)
    }
  }

  const shiftDirection = shiftData?.trend_direction ?? shiftData?.shift_direction
  const isShiftUp = shiftDirection === "up" || shiftDirection === "increasing"

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-sm flex items-center gap-2">
          <BarChart3 className="h-4 w-4 text-indigo-500" />
          Market Intelligence
          <Badge variant="secondary" className="ml-auto text-xs">
            {city}, {state}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* With AI off the card is ONE sentence that names both tools and who can turn them on — not two buttons that can never
            be pressed above a note that explained only one of them (wave 159 round QZ, lane TC). */}
        {!aiConfigured ? (
          <p role="status" className="text-sm text-muted-foreground" data-market-ai-unavailable>
            {aiOffLine ?? MARKET_AI_UNAVAILABLE}
          </p>
        ) : (
        <>
        {/* Action buttons — they WRAP: side by side they made the page 401px wide at 390 (wave 159 round QZ, lane FQ4). */}
        <div className="flex flex-wrap gap-2">
          <Button
            size="sm"
            variant="outline"
            className="text-xs gap-1.5"
            onClick={runMarketShift}
            disabled={loadingShift}
          >
            {loadingShift ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <TrendingUp className="h-3.5 w-3.5" />
            )}
            Predict Market Shift
          </Button>
          <Button
            size="sm"
            variant="outline"
            className="text-xs gap-1.5"
            onClick={runArbitrage}
            disabled={loadingArbitrage}
          >
            {loadingArbitrage ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Zap className="h-3.5 w-3.5" />
            )}
            Find underpriced homes
          </Button>
        </div>
        {runFailed && !loadingShift && !loadingArbitrage && (
          <p role="status" className="text-xs text-muted-foreground" data-market-run-failed>
            {MARKET_RUN_FAILED}
          </p>
        )}

        {/* Market Shift Results */}
        {shiftData && (
          <div className="rounded-md border border-border p-3 space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-xs font-medium">Market Shift Prediction</p>
              <div className={`flex items-center gap-1 text-xs font-medium ${isShiftUp ? "text-green-700" : "text-red-600"}`}>
                {isShiftUp ? (
                  <TrendingUp className="h-3.5 w-3.5" />
                ) : (
                  <TrendingDown className="h-3.5 w-3.5" />
                )}
                {shiftDirection ?? "Neutral"}
              </div>
            </div>
            {shiftData.confidence_score != null && (
              <div className="space-y-1">
                <div className="flex justify-between text-xs text-muted-foreground">
                  <span>Confidence</span>
                  <span>{Math.round((shiftData.confidence_score ?? 0) * 100)}%</span>
                </div>
                <Progress value={Math.round((shiftData.confidence_score ?? 0) * 100)} className="h-1.5" />
              </div>
            )}
            {shiftData.summary && (
              <p className="text-xs text-muted-foreground">{shiftData.summary}</p>
            )}
            {shiftData.key_signals?.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {shiftData.key_signals.slice(0, 3).map((s: string, i: number) => (
                  <Badge key={i} variant="secondary" className="text-xs">{s}</Badge>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Arbitrage Results */}
        {arbitrageData && (
          <div className="rounded-md border border-border p-3 space-y-2">
            <p className="text-xs font-medium">Underpriced homes</p>
            {arbitrageData.opportunities?.length > 0 ? (
              <div className="space-y-1.5">
                {arbitrageData.opportunities.slice(0, 3).map((opp: any, i: number) => (
                  <div key={i} className="flex items-start gap-2 text-xs">
                    <Zap className="h-3 w-3 text-amber-600 mt-0.5 shrink-0" />
                    <span className="text-muted-foreground">{opp.description ?? opp.opportunity ?? JSON.stringify(opp)}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">No homes priced well below market value turned up in this market.</p>
            )}
            {arbitrageData.avg_below_market_pct != null && (
              <div className="flex items-center gap-1.5 text-xs text-green-700 bg-green-50 rounded px-2 py-1 border border-green-100">
                <TrendingDown className="h-3 w-3 shrink-0" />
                Avg {arbitrageData.avg_below_market_pct}% below market value in identified properties
              </div>
            )}
          </div>
        )}

        {/* Empty state */}
        {!runFailed && !shiftData && !arbitrageData && !loadingShift && !loadingArbitrage && (
          <p className="text-xs text-muted-foreground">
            Run predictions to surface market shift signals and underpriced property opportunities in {city}.
          </p>
        )}
        </>
        )}
      </CardContent>
    </Card>
  )
}
