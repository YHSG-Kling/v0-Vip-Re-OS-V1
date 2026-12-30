import { notFound } from "next/navigation"
import { cache } from "react"
import { getHomeValueConsentBrand, getHomeValueResult } from "@/app/actions/home-value"
import { ValuationResultCard } from "@/app/components/home-value/ValuationResultCard"
import { CompsTable } from "@/app/components/home-value/CompsTable"
import { EquityCalculator } from "@/app/components/home-value/EquityCalculator"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Phone, Mail, TrendingUp, TrendingDown, Minus } from "lucide-react"
import Link from "next/link"
import { ListingAppointmentCard } from "@/app/components/home-value/ListingAppointmentCard"
import { tenantPageMetadata } from "@/lib/platform/product-brand"

export const dynamic = "force-dynamic"

/** ONE read per request for the tab and the page (React cache) — the page's own public read, scoped by the request id. */
const readHomeValueResult = cache(getHomeValueResult)

/** The tab names whose estimate this is — the brokerage the consent names, else the agent (getHomeValueConsentBrand) — through the
 *  one tenant-page shape (wave 159 round QZ, lane SC1d — tenantPageMetadata): absolute, never the platform's name. */
export async function generateMetadata({ params }: { params: Promise<{ requestId: string }> }) {
  const { requestId } = await params
  const result = await readHomeValueResult(requestId)
  if (result.success && "pendingLine" in result) {
    const pendingBrand = (await getHomeValueConsentBrand({ agentSlug: result.agentSlug, brokerageId: result.brokerageId })).brandName
    return { ...tenantPageMetadata("Your Home Value Request", pendingBrand === "our brokerage" ? null : pendingBrand, "Your home value request."), robots: { index: false, follow: false } }
  }
  if (!result.success || !result.estimate) return { ...tenantPageMetadata("Estimate not found", null), robots: { index: false, follow: false } }
  const agentSlug = (result.estimate.propertyDetails as { ref_agent_slug?: string | null } | null)?.ref_agent_slug ?? null
  const { brandName } = await getHomeValueConsentBrand({ agentSlug, brokerageId: result.brokerageId ?? null })
  return tenantPageMetadata("Your Home Value Estimate", brandName === "our brokerage" ? null : brandName, "Your personalized home value estimate.")
}

interface PageProps {
  params: Promise<{ requestId: string }>
  searchParams?: Promise<{ intake?: string | string[] }>
}

export default async function HomeValueResultPage({ params, searchParams }: PageProps) {
  const { requestId } = await params
  // WAVE 158 (158E second follow-up): the fresh intake link the agent sent (issueSellerIntakeLink). Only its shape is checked
  // here; the server action validates the token itself and refuses a wrong / rotated / closed one neutrally.
  const rawIntake = (await searchParams)?.intake
  const intakeToken = typeof rawIntake === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(rawIntake) ? rawIntake : null

  const result = await readHomeValueResult(requestId)

  if (result.success && "pendingLine" in result) {
    return (
      <main className="mx-auto max-w-2xl space-y-6 px-4 py-10">
        <h1 className="text-2xl font-bold text-foreground">{result.propertyAddress}</h1>
        <p className="text-base text-foreground">{result.pendingLine}</p>
        {result.brokerageId && result.contactId && (
          <ListingAppointmentCard brokerageId={result.brokerageId} requestId={requestId} contactId={result.contactId} propertyAddress={result.propertyAddress} contactName={result.contactName ?? "Homeowner"} intakeToken={intakeToken} />
        )}
      </main>
    )
  }

  if (!result.success || !result.estimate) {
    notFound()
  }

  const { estimate, agent, brokerageId, contactId } = result
  // THE HOMEOWNER, not the agent. The booking card stamps this onto the
  // appointment and into the agent's notification ("<name> booked …"), and this
  // slot used to be filled with the AGENT's name — so every booking told the
  // agent they had booked with themselves.
  const homeownerName = result.contactName ?? "Homeowner"
  const marketTrendIcon =
    estimate.marketTrend === "appreciating" ? (
      <TrendingUp className="h-4 w-4 text-green-600" />
    ) : estimate.marketTrend === "depreciating" ? (
      <TrendingDown className="h-4 w-4 text-red-600" />
    ) : (
      <Minus className="h-4 w-4 text-muted-foreground" />
    )

  const marketTrendColor =
    estimate.marketTrend === "appreciating"
      ? "bg-green-100 text-green-800"
      : estimate.marketTrend === "depreciating"
        ? "bg-red-100 text-red-800"
        : "bg-muted text-muted-foreground"

  return (
    <main className="min-h-screen bg-background py-8 px-4">
      <div className="mx-auto max-w-4xl space-y-8">
        {/* Section 1: Estimate Header */}
        <ValuationResultCard
          propertyAddress={estimate.propertyAddress}
          estimatedValueLow={estimate.estimatedValueLow}
          estimatedValueMid={estimate.estimatedValueMid}
          estimatedValueHigh={estimate.estimatedValueHigh}
          confidenceScore={estimate.confidenceScore}
          methodology={estimate.methodology}
          marketTrend={estimate.marketTrend}
          generatedAt={estimate.generatedAt}
        />

        {/* Section 2: AI Narrative */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              AI Analysis
              <Badge variant="outline" className="text-xs font-normal">
                Estimated Range Based on Market Data
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="prose prose-sm max-w-none text-muted-foreground">
              {estimate.aiNarrative.split("\n\n").map((paragraph: string, i: number) => (
                <p key={i}>{paragraph}</p>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Section 3: Equity Calculator */}
        <EquityCalculator estimatedValue={estimate.estimatedValueMid} />
        {/* WAVE 156 (156I r3): the tenant's PUBLISHED seller net-sheet calculator (lane 156H), only when one exists. */}
        {result.sellerNetCalculator ? (
          <Card>
            <CardHeader><CardTitle>Estimate what you would take home</CardTitle></CardHeader>
            <CardContent>
              <Link href={`/lm/${result.sellerNetCalculator.slug}`} className="underline">{result.sellerNetCalculator.title}</Link>
            </CardContent>
          </Card>
        ) : null}

        {/* Section 4: Comparable Sales Table */}
        <CompsTable comps={estimate.comps} />

        {/* Section 5: Market Trend Mini-Chart Placeholder */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Market Trend
              {/* "unknown" is a real state: no market_data row covers this
                  ZIP or city yet. Say so instead of labelling it Stable. */}
              <Badge className={marketTrendColor}>
                <span className="flex items-center gap-1">
                  {marketTrendIcon}
                  {estimate.marketTrend === "unknown" || !estimate.marketTrend
                    ? "No market data for this area yet"
                    : estimate.marketTrend.charAt(0).toUpperCase() + estimate.marketTrend.slice(1)}
                </span>
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            {estimate.comps && estimate.comps.length > 0 ? (
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-4 text-center">
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-2xl font-bold text-foreground">
                      ${Math.round(estimate.comps.reduce((sum: number, c: any) => sum + c.price_per_sqft, 0) / estimate.comps.length)}
                    </p>
                    <p className="text-sm text-muted-foreground">Avg $/Sq Ft</p>
                  </div>
                  {/* Average distance is only shown when the comps actually
                      carry one. The comp finder searches within a radius but
                      does not return per-comp distance, so summing nulls here
                      produced NaN — and before that, a number no one measured. */}
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-2xl font-bold text-foreground">
                      {(() => {
                        const withDistance = estimate.comps.filter(
                          (c: any) => typeof c.distance_miles === "number"
                        )
                        if (withDistance.length === 0) return "—"
                        const avg =
                          withDistance.reduce((sum: number, c: any) => sum + c.distance_miles, 0) /
                          withDistance.length
                        return `${Math.round(avg * 10) / 10} mi`
                      })()}
                    </p>
                    <p className="text-sm text-muted-foreground">Avg Distance</p>
                  </div>
                  <div className="p-4 rounded-lg bg-muted/50">
                    <p className="text-2xl font-bold text-foreground">{estimate.comps.length}</p>
                    <p className="text-sm text-muted-foreground">Comparables</p>
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-muted-foreground text-center py-8">
                Market trend data loading — check back soon for detailed analytics.
              </p>
            )}
          </CardContent>
        </Card>

        {/* Section 6: THE APPOINTMENT — the ONE meeting this lane books.
            "the 7 day floor is only for listing appointments (also called home
            value appointments)": the seller's home-value appointment IS the
            listing appointment, so there is a single card here, with the ≥7-day
            floor. It is also the target of the "Schedule a listing appointment"
            button in the emailed report, which deep-links to
            #listing-appointment on this page. */}
        {brokerageId && contactId ? (
          <ListingAppointmentCard
            brokerageId={brokerageId}
            requestId={requestId}
            contactId={contactId}
            propertyAddress={estimate.propertyAddress}
            contactName={homeownerName}
            intakeToken={intakeToken}
          />
        ) : (
          /* Fallback: agent contact card when no brokerage context */
          <Card className="border-primary/20 bg-primary/5">
            <CardContent className="p-6">
              <div className="flex flex-col sm:flex-row items-center gap-6">
                {agent ? (
                  <>
                    {agent.profile_image_url && (
                      <img
                        src={agent.profile_image_url}
                        alt={`${agent.first_name} ${agent.last_name}`}
                        className="h-20 w-20 rounded-full object-cover border-2 border-primary"
                      />
                    )}
                    <div className="flex-1 text-center sm:text-left">
                      <h3 className="text-xl font-semibold text-foreground">
                        {agent.first_name} {agent.last_name}
                      </h3>
                      <p className="text-muted-foreground mb-4">Your Local Real Estate Expert</p>
                      <div className="flex flex-col sm:flex-row gap-3">
                        {agent.phone_mobile && (
                          <Button asChild>
                            <a href={`tel:${agent.phone_mobile}`}>
                              <Phone className="h-4 w-4 mr-2" />
                              Call Now
                            </a>
                          </Button>
                        )}
                        {agent.email && (
                          <Button variant="outline" asChild>
                            <a href={`mailto:${agent.email}?subject=Home Value Estimate Question`}>
                              <Mail className="h-4 w-4 mr-2" />
                              Email
                            </a>
                          </Button>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div className="flex-1 text-center">
                    <h3 className="text-xl font-semibold text-foreground mb-2">
                      Talk to a Local Expert
                    </h3>
                    <p className="text-muted-foreground mb-4">
                      Get a more accurate, in-person assessment of your home's value
                    </p>
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Agent direct contact — shown alongside scheduler when agent is known */}
        {agent && brokerageId && (
          <Card className="border-primary/20 bg-primary/5">
            <CardContent className="p-4">
              <div className="flex items-center gap-4">
                {agent.profile_image_url && (
                  <img
                    src={agent.profile_image_url}
                    alt={`${agent.first_name} ${agent.last_name}`}
                    className="h-12 w-12 rounded-full object-cover border-2 border-primary shrink-0"
                  />
                )}
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-foreground text-sm">
                    {agent.first_name} {agent.last_name}
                  </p>
                  <p className="text-xs text-muted-foreground">Prefer to reach out directly?</p>
                </div>
                <div className="flex gap-2 shrink-0">
                  {agent.phone_mobile && (
                    <Button size="sm" asChild>
                      <a href={`tel:${agent.phone_mobile}`}>
                        <Phone className="h-3.5 w-3.5 mr-1.5" />
                        Call
                      </a>
                    </Button>
                  )}
                  {agent.email && (
                    <Button size="sm" variant="outline" asChild>
                      <a href={`mailto:${agent.email}?subject=Home Value Estimate - ${estimate.propertyAddress}`}>
                        <Mail className="h-3.5 w-3.5 mr-1.5" />
                        Email
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        )}

        {/* Back to Home Link */}
        <div className="text-center">
          <Link href="/home-value" className="text-primary hover:underline text-sm">
            Get another estimate
          </Link>
        </div>

        {/* Disclaimer */}
        <p className="text-xs text-muted-foreground text-center max-w-2xl mx-auto">
          This estimate is generated by AI using publicly available market data and should be used
          for informational purposes only. Actual home values may vary based on condition, upgrades,
          and current market conditions. For a precise valuation, consult with a licensed real
          estate professional.
        </p>
      </div>
    </main>
  )
}
