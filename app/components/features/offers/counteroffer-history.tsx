"use client"

/**
 * app/components/features/offers/counteroffer-history.tsx
 *
 * Renders the full negotiation chain for a single offer.
 * Counter history is stored in the `offers` table via parent_offer_id + offer_type='counter'.
 * Data is passed from the server — no client-side fetching.
 */

import { cn }       from "@/lib/utils"
import type { OfferRow } from "@/lib/kernel/offer-types"

// ─── Helpers ──────────────────────────────────────────────────────────────────

function formatCurrency(value: number | null) {
  if (value === null) return "—"
  return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(value)
}

function formatDate(iso: string | null) {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}

// ─── Status pill ──────────────────────────────────────────────────────────────

const STATUS_STYLES: Record<string, string> = {
  draft:     "bg-muted text-muted-foreground border-border",
  pending:   "bg-amber-50 text-amber-700 border-amber-200",
  submitted: "bg-blue-50 text-blue-700 border-blue-200",
  sent:      "bg-blue-50 text-blue-700 border-blue-200",
  countered: "bg-purple-50 text-purple-700 border-purple-200",
  accepted:  "bg-green-50 text-green-700 border-green-200",
  rejected:  "bg-red-50 text-red-700 border-red-200",
  withdrawn: "bg-muted text-muted-foreground border-border",
}

function StatusPill({ status }: { status: string }) {
  return (
    <span className={cn(
      "inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium capitalize",
      STATUS_STYLES[status] ?? "bg-muted text-muted-foreground border-border"
    )}>
      {status}
    </span>
  )
}

interface CounterOfferHistoryProps {
  history:        OfferRow[]
  currentOfferId: string
}

// TOMBSTONE (§1, wave 160 pilot A): the row-per-offer table that stood here is the timeline below (this file).
export function CounterOfferHistory({ history, currentOfferId }: CounterOfferHistoryProps) {
  if (!history || history.length === 0) {
    return <p className="text-sm text-muted-foreground">No negotiation history for this offer.</p>
  }
  const sorted = [...history].sort((a, b) => (a.current_round ?? 1) - (b.current_round ?? 1))
  const last = sorted[sorted.length - 1]
  const counters = sorted.length - 1
  return (
    <section aria-label="Negotiation history" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-base font-semibold text-foreground">{counters ? `Negotiation: offer and ${counters} ${counters === 1 ? "counter" : "counters"}` : "Negotiation"}</h2>
        {counters > 0 && <p className="text-sm text-muted-foreground">{formatCurrency(sorted[0].offer_price)} to <span className="font-semibold text-foreground">{formatCurrency(last.offer_price)}</span></p>}
      </div>
      <ol className="space-y-3 border-l-2 border-border ml-2">
        {sorted.map((o, i) => {
          const issued = (o.metadata as { outside_loop?: { issued_by?: string } } | null | undefined)?.outside_loop?.issued_by
          const from = i === 0 || issued === "buyer" ? "buyer" : issued ? "seller" : o.seller_signed_at && !o.buyer_signed_at ? "seller" : "buyer"
          const change = i === 0 ? 0 : (o.offer_price ?? 0) - (sorted[i - 1].offer_price ?? 0)
          const sellerNames = (o.metadata as { seller_counter_signer?: { names?: string[] } } | null | undefined)?.seller_counter_signer?.names?.join(" and ")
          const signed = [o.buyer_signed_at ? `buyer ${formatDate(o.buyer_signed_at)}` : null, o.seller_signed_at ? `seller ${sellerNames ? `${sellerNames} ` : ""}${formatDate(o.seller_signed_at)}` : null].filter(Boolean).join(" and ")
          const owed = o.id === last.id && counters > 0 && !["rejected", "withdrawn", "expired", "voided"].includes(o.status) ? [o.buyer_signed_at ? null : "buyer", o.seller_signed_at || o.status === "accepted" ? null : "seller"].filter(Boolean).join(" and ") : ""
          const operative = o.id === last.id && counters > 0
          const viewing = o.id === currentOfferId
          return (
            <li key={o.id} className="relative pl-4">
              <span aria-hidden="true" className={cn("absolute -left-[5px] top-4 h-2 w-2 rounded-full", operative ? "bg-primary" : "bg-muted-foreground")} />
              <div className={cn("rounded-lg border p-3", viewing ? "border-2 border-primary bg-muted/50" : "border-border bg-background")}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold">{i === 0 ? "Offer from buyer" : `Counter ${i} from ${from}`}</p>
                  {operative && <span className="rounded-full bg-primary px-2 py-0.5 text-xs font-medium text-primary-foreground">Operative document</span>}
                  <StatusPill status={o.status} />
                  {viewing && <span className="text-xs text-muted-foreground">You are viewing this one</span>}
                </div>
                <p className="mt-1 flex flex-wrap items-baseline gap-2">
                  <span className="text-xl font-bold">{formatCurrency(o.offer_price)}</span>
                  {change !== 0 && <span className="text-sm text-muted-foreground">{change > 0 ? "up" : "down"} {formatCurrency(Math.abs(change))}</span>}
                  {(o.submitted_at || o.created_at) && <span className="text-sm text-muted-foreground">sent {formatDate(o.submitted_at || o.created_at)}</span>}
                </p>
                {signed && <p className="text-sm">Signed by {signed}</p>}
                {owed && <p className="text-sm font-medium">Still to sign: {owed}</p>}
              </div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
