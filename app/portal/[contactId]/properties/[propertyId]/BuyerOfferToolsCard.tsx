"use client"

// BuyerOfferToolsCard — the buyer's self-serve "can I afford it / is this a good offer" tools on
// a property they like. The math is exact + client-side (instant); using either tool SIGNALS the
// assigned agent (and "help me make an offer" fires the gated Offer Accelerator). RealScout shows
// listings; ours lets the buyer self-qualify AND auto-convenes the team.

import { useMemo, useState, useTransition } from "react"
import { Calculator, HandCoins, CheckCircle2, HelpCircle, MessageCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { useToast } from "@/hooks/use-toast"
import { affordabilityRead, preApprovalStatus, clientAffordabilityFraming } from "@/lib/buyer-offers/affordability"
// Wave 156 (156H round 2): the payment is the ONE engine's, over the buyer's OWN figures — no default rate (lib/calculators/buyer-payment.ts).
import { buyerPaymentFor } from "@/lib/calculators/buyer-payment"
import { LoanAssumptionsFields, loanAssumptionsHint, useLoanAssumptions } from "@/app/components/calculators/LoanAssumptionsFields"
import { signalAffordabilityChecked, requestOfferHelp, requestPreApprovalRefresh } from "@/app/actions/buyer-offer-tools"

const money = (n: number) => `$${Math.round(n).toLocaleString()}`

export function BuyerOfferToolsCard({
  contactId, propertyId, propertyAddress, price, preApprovalAmount, preApprovalExpiresAt,
  preApprovalLender = null, profileDownPaymentPercent = null,
}: {
  contactId: string
  propertyId: string
  propertyAddress: string
  price: number | null
  preApprovalAmount: number | null
  preApprovalExpiresAt: string | null
  /** provenance — the lender named on the buyer's pre-approval record, when on file */
  preApprovalLender?: string | null
  /** the buyer's REAL planned down payment from their financial profile — seeds the
   *  editable field so the default is their record, not a generic 20% */
  profileDownPaymentPercent?: number | null
}) {
  const { toast } = useToast()
  const [pending, startTransition] = useTransition()
  const [offerPending, startOffer] = useTransition()
  const [refreshPending, startRefresh] = useTransition()
  // Down payment seeds from the buyer's OWN financial profile when it exists (the real record); otherwise it is blank and the
  // card asks for it — the generic 20% / 6.5% this used to show are gone (wave 156H).
  const loan = useLoanAssumptions(
    profileDownPaymentPercent && profileDownPaymentPercent > 0 && profileDownPaymentPercent < 100 ? { downPaymentPct: profileDownPaymentPercent } : {},
  )
  const [budget, setBudget] = useState<string>("")

  if (!price || price <= 0) return null

  // An EXPIRED pre-approval is not a real ceiling — don't let the verdict lean on it.
  const paStatus = preApprovalStatus(preApprovalAmount, preApprovalExpiresAt, new Date())
  const usablePreApproval = paStatus.state === "expired" ? null : paStatus.amount

  const outcome = useMemo(() => buyerPaymentFor(price, loan.values), [price, loan.values])
  const total = outcome.ok ? Number(outcome.outputs.monthlyTotal) : null
  const line = (k: string) => (outcome.ok ? outcome.lines.find((l) => l.key === k)?.amount ?? 0 : 0)
  const read = useMemo(
    () => affordabilityRead({
      price, monthlyTotal: total ?? 0, preApprovalAmount: usablePreApproval,
      maxMonthlyBudget: total != null && budget ? Number(budget) : null,
    }),
    [price, total, usablePreApproval, budget],
  )

  function refreshPreApproval() {
    startRefresh(async () => {
      const r = await requestPreApprovalRefresh({ contactId, propertyId, propertyAddress })
      // "Your agent will help you refresh" used to show even when nothing was delivered — this
      // is the one where believing it is most expensive (a buyer stops chasing the lender and
      // walks into an offer on an expired approval). The server's own sentence names the way out.
      toast(r.success
        ? { title: "Your agent will help you refresh", description: "They'll connect you with a lender to get back to offer-ready." }
        : { title: "Your agent wasn't reached", description: r.error ?? "Try again", variant: "destructive" })
    })
  }

  // CLIENT-SAFE framing — never a scary red "Over budget" wall; every read is a warm nudge toward
  // the agent (who finds the path). The precise number/verdict stays with the agent.
  const framing = clientAffordabilityFraming(read.verdict)
  const toneCls = framing.tone === "good"
    ? "bg-green-100 text-green-800"
    : framing.tone === "soft"
    ? "bg-blue-100 text-blue-800"
    : "bg-muted text-muted-foreground"
  const ToneIcon = framing.tone === "good" ? CheckCircle2 : framing.tone === "neutral" ? HelpCircle : MessageCircle
  const verdictUI = { label: framing.label, cls: toneCls, Icon: ToneIcon }

  function letAgentKnow() {
    startTransition(async () => {
      const r = await signalAffordabilityChecked({
        contactId, propertyId, propertyAddress, price: price!, monthlyEstimate: total ?? 0, verdict: read.verdict,
      })
      // The title used to assert the notification unconditionally; the server discarded
      // notifyAgent's verdict, so "Your agent has been notified" was printed over a dropped alert.
      // r.success now MEANS the alert landed, and the refusal carries the route that still works.
      toast(r.success
        ? { title: "Your agent has been notified", description: "They'll follow up on this home." }
        : { title: "Your agent wasn't notified", description: r.error ?? "Try again", variant: "destructive" })
    })
  }

  // The toast now SAYS WHAT HAPPENED. It used to promise "your agent is preparing your offer
  // plan" on every click, including the ones that produced nothing — and a toast is all the buyer
  // got, so a refresh erased even that. The server returns the same sentence it wrote to the
  // buyer's portal message thread, so the transient and the durable record cannot disagree, and
  // neither carries a recommended price (the agent approves the plan and delivers the number).
  function helpMakeOffer() {
    startOffer(async () => {
      const r = await requestOfferHelp({ contactId, propertyId, propertyAddress })
      if (!r.success) {
        toast({ title: "Couldn't send the request", description: r.error ?? "Try again", variant: "destructive" })
        return
      }
      toast({
        title: r.duplicate
          ? "Your agent already has this request"
          : r.accelerated
          ? "Your agent is preparing your offer plan"
          : "Your agent has been notified",
        description: r.message ?? "They'll be in touch about this home. It's saved to your messages.",
      })
    })
  }

  const VIcon = verdictUI.Icon
  return (
    <Card className="border-teal-200">
      <CardHeader>
        <CardTitle className="text-sm font-semibold flex items-center gap-2">
          <Calculator className="h-4 w-4 text-teal-600" /> Can I afford this home?
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-end justify-between">
          <div>
            <p className="text-xs text-muted-foreground">Estimated monthly payment</p>
            <p className="text-2xl font-bold">{total != null ? <>{money(total)}<span className="text-sm font-normal text-muted-foreground">/mo</span></> : <span className="text-sm font-normal text-muted-foreground">Enter your figures below</span>}</p>
          </div>
          <Badge className={`${verdictUI.cls} flex items-center gap-1`}><VIcon className="h-3 w-3" />{verdictUI.label}</Badge>
        </div>

        {/* Warm, conversation-STARTING line — routes to the agent, never a scary verdict. */}
        <p className="text-xs text-muted-foreground">{framing.line}</p>

        <LoanAssumptionsFields values={loan.values} set={loan.set} idPrefix={`bot-${propertyId}`} />
        <div>
          <Label className="text-xs">My max $/mo</Label>
          <Input type="number" inputMode="decimal" placeholder="optional" value={budget}
            onChange={(e) => setBudget(e.target.value)} />
        </div>

        {outcome.ok ? (
          <div className="grid grid-cols-2 gap-2 text-xs text-muted-foreground">
            <span>Principal &amp; interest: {money(line("principalInterest"))}</span>
            <span>Taxes: {money(line("propertyTax"))}</span>
            <span>Insurance: {money(line("insurance"))}</span>
            {line("mortgageInsurance") > 0 && <span>Mortgage insurance: {money(line("mortgageInsurance"))}</span>}
          </div>
        ) : (
          // In the form's own labels — the engine's said "Down payment ($)" under a "Down payment (%)" field (wave 159 QZ, lane FE).
          <p className="text-xs text-muted-foreground">{loanAssumptionsHint(outcome, "see this home's monthly payment")}</p>
        )}
        {read.headroomToPreApproval != null && (
          <p className="text-xs text-muted-foreground">
            {read.headroomToPreApproval >= 0
              ? `${money(read.headroomToPreApproval)} under your pre-approval${preApprovalLender ? ` from ${preApprovalLender}` : ""}.`
              : `${money(-read.headroomToPreApproval)} over your pre-approval${preApprovalLender ? ` from ${preApprovalLender}` : ""}.`}
          </p>
        )}
        {profileDownPaymentPercent != null && profileDownPaymentPercent > 0 && profileDownPaymentPercent < 100 && Number(loan.values.downPaymentPct) === profileDownPaymentPercent && (
          <p className="text-[11px] text-muted-foreground">Down payment pre-filled from your financial profile ({profileDownPaymentPercent}%).</p>
        )}
        {outcome.ok && outcome.disclaimers.map((d) => <p key={d} className="text-[11px] text-muted-foreground">{d}</p>)}

        {(paStatus.state === "expired" || paStatus.state === "expiring" || paStatus.state === "none") && (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 space-y-2">
            <p className="text-xs font-medium text-amber-900">
              {paStatus.state === "expired" && "Your pre-approval has expired — let's refresh it so these numbers (and any offer) are real."}
              {paStatus.state === "expiring" && `Your pre-approval expires in ${paStatus.daysToExpiry} day${paStatus.daysToExpiry === 1 ? "" : "s"} — refresh it now so you stay offer-ready.`}
              {paStatus.state === "none" && "Get pre-approved to see what you truly qualify for — it makes your offer stronger, too."}
            </p>
            <Button size="sm" variant="outline" className="border-amber-400 text-amber-900" onClick={refreshPreApproval} disabled={refreshPending}>
              {refreshPending ? "Sending…" : paStatus.state === "none" ? "Help me get pre-approved" : "Refresh my pre-approval"}
            </Button>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2">
          <Button variant="outline" className="flex-1" onClick={letAgentKnow} disabled={pending || total == null}>
            {pending ? "Notifying…" : "Let my agent know I'm interested"}
          </Button>
          <Button className="flex-1 bg-teal-700 hover:bg-teal-800 text-white" onClick={helpMakeOffer} disabled={offerPending}>
            <HandCoins className="h-4 w-4 mr-1" />{offerPending ? "Sending…" : "Help me make an offer"}
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}
