// app/dashboard/transactions/[id]/closing-watchtower-section.tsx
//
// TITLE & CLOSING WATCHTOWER — server-rendered date-chain status on the deal
// detail page. Renders the standard residential chain (inspection → appraisal →
// loan commitment → clear-to-close → closing) from the deal's REAL
// transaction_milestones rows with per-step severity badges and the recomputed
// binding constraint / slack (lib/kernel/title-closing-watchtower pure core —
// the same math the hourly cron alerts on). Deals with no recorded closing date
// say so honestly; nothing is fabricated.

import {
  buildDateChain,
  computeCriticalPath,
  fmtChainDate,
  type ChainSeverity,
} from "@/lib/kernel/title-closing-watchtower"
import { NotificationService } from "@/lib/transactions/notification-service"
import { financingWindow, rankLenderQuotes, type FinancingDates, type LenderQuote, type FinancingTrigger } from "@/lib/kernel/financing-pit-stop"

// TOMBSTONE: app/dashboard/transactions/[id]/financing-pit-stop-section.tsx merged here (its one importer); this file is the survivor.
// app/dashboard/transactions/[id]/financing-pit-stop-section.tsx
//
// FINANCING PIT STOP — server-rendered RATE/lender status on the deal detail page.
// Complementary to the Title & Closing Watchtower section (which renders the DATE
// chain): this works the RATE/lender side. It shows whether the deal is in the
// FINANCING WINDOW (financing milestone approaching, or the buyer's pre-approval going
// stale — REAL stored dates only), the lender race status, and the known lender
// quote(s) ranked by lowest EFFECTIVE COST with a severity badge. Rates are labeled
// ESTIMATES (not commitments). Deals with no financing date AND no pre-approval expiry
// say so honestly — nothing is fabricated. Pure core shared with the 6h cron.

function fmtRate(n: number | null): string {
  if (n == null) return "—"
  return `${n.toFixed(3).replace(/0+$/, "").replace(/\.$/, "")}%`
}

const TRIGGER_LABEL: Record<FinancingTrigger, string> = {
  financing_deadline: "Financing milestone approaching",
  preapproval_stale: "Pre-approval going stale",
}

export function FinancingPitStopSection({
  financingDeadline,
  preApprovalExpiresAt,
  isCashBuyer,
  lenderQuotes,
  now,
}: {
  financingDeadline: string | null
  preApprovalExpiresAt: string | null
  isCashBuyer: boolean | null
  /** The deal's known lender quote(s) — transaction_lenders rows (real columns). */
  lenderQuotes: LenderQuote[]
  now?: Date
}) {
  const dates: FinancingDates = { financingDeadline, preApprovalExpiresAt, isCashBuyer }

  // No financing date AND no pre-approval expiry → nothing honest to show.
  if (!financingDeadline && !preApprovalExpiresAt) return null

  const w = financingWindow(dates, now ?? new Date())
  const ranked = rankLenderQuotes(lenderQuotes)
  const best = ranked.find((q) => q.rate != null) ?? null

  // Severity: in-window with a primary trigger under pressure → amber; an already-stale
  // pre-approval → red; not yet in the window → neutral.
  const stalePreApproval = w.daysToPreApprovalExpiry != null && w.daysToPreApprovalExpiry < 0
  const badge = !w.inWindow
    ? { label: "Monitoring", className: "bg-muted text-muted-foreground" }
    : stalePreApproval
      ? { label: "Refresh now", className: "bg-red-100 text-red-800 border-red-200" }
      : { label: "In financing window", className: "bg-amber-100 text-amber-800 border-amber-200" }

  return (
    <section className="border-b bg-background px-4 py-3 sm:px-6" data-testid="financing-pit-stop">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Financing Pit Stop</h2>
        <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${badge.className}`}>
          {badge.label}
        </span>
        {w.inWindow && w.triggers.length > 0 && (
          <span className="text-xs text-muted-foreground">
            {w.triggers.map((t) => TRIGGER_LABEL[t]).join(" · ")}
            {w.daysToFinancingDeadline != null && w.daysToFinancingDeadline >= 0 && ` · financing in ${w.daysToFinancingDeadline}d`}
            {w.daysToPreApprovalExpiry != null && (
              w.daysToPreApprovalExpiry < 0
                ? ` · pre-approval stale ${Math.abs(w.daysToPreApprovalExpiry)}d`
                : ` · pre-approval in ${w.daysToPreApprovalExpiry}d`
            )}
          </span>
        )}
      </div>

      <div className="mt-2 text-xs text-muted-foreground">
        {ranked.length > 0 ? (
          <>
            <span className="font-medium text-foreground">Lender quotes ranked by effective cost</span>
            <span className="ml-1">(estimates, not commitments):</span>
          </>
        ) : (
          <span>No lender quotes on file yet — the rate-refresh race surfaces them as lenders respond.</span>
        )}
      </div>

      {ranked.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-x-6 gap-y-1">
          {ranked.map((q, i) => (
            <div key={q.id} className="flex items-center gap-1.5 text-xs">
              <span className="font-medium">{q.lenderName ?? "Lender"}</span>
              <span className="inline-flex items-center rounded-full border px-1.5 py-px text-[10px] bg-muted text-muted-foreground">
                {q.source === "on_file" ? "on file" : "bench"}
              </span>
              <span className="text-muted-foreground">{fmtRate(q.rate)}</span>
              {q.rate != null && Number.isFinite(q.effectiveRate) && (
                <span className="text-muted-foreground">(≈{fmtRate(q.effectiveRate)} eff.)</span>
              )}
              {i === 0 && q.rate != null && (
                <span className="inline-flex items-center rounded-full border px-1.5 py-px text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">
                  Lowest cost
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {best && (
        <div className="mt-1 text-xs text-muted-foreground">
          Best estimate so far: <span className="font-medium text-foreground">{best.lenderName ?? "a preferred lender"}</span> at {fmtRate(best.rate)} — an estimate, not a final offer.
        </div>
      )}
    </section>
  )
}


// TOMBSTONE: app/dashboard/transactions/[id]/notification-delivery-section.tsx merged here (its one importer); this file is the survivor.
// app/dashboard/transactions/[id]/notification-delivery-section.tsx
//
// CLIENT NOTIFICATION DELIVERY — reads `notification_log` for this transaction
// (readerless-write-census: delivery_channel/status/response were written on
// every send attempt by lib/transactions/notification-service.ts::logNotification
// and never read anywhere). Server component: fetches its own data, tenant-
// scoped to the caller's brokerage, explicit columns only (§4).
//
// The autonomous half of this same reconciliation is the deal_coordinator cron
// (app/api/cron/notification-delivery-escalation/route.ts), which escalates a
// channel that keeps failing for this deal to the agent; this section is the
// human-visible half — what was sent, on which channel, and whether it landed.

const STATUS_STYLE: Record<string, string> = {
  sent:   "bg-emerald-50 text-emerald-700 border-emerald-200",
  failed: "bg-red-50 text-red-800 border-red-200",
}

export async function NotificationDeliverySection({
  transactionId,
  brokerageId,
}: {
  transactionId: string
  brokerageId: string
}) {
  const rows = await new NotificationService().getDeliveryLogForTransaction(transactionId, brokerageId)
  if (rows.length === 0) return null

  const failedCount = rows.filter((r) => r.status === "failed").length

  return (
    <section className="border-b bg-background px-4 py-3 sm:px-6" data-testid="notification-delivery-log">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Client Notification Delivery</h2>
        {failedCount > 0 && (
          <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium bg-red-50 text-red-800 border-red-200">
            {failedCount} failed
          </span>
        )}
      </div>
      <div className="mt-2 space-y-1">
        {rows.slice(0, 10).map((r) => (
          <div key={r.id} className="flex items-center gap-2 text-xs">
            <span className={`inline-flex items-center rounded-full border px-1.5 py-px text-[10px] ${STATUS_STYLE[r.status] ?? "bg-muted text-muted-foreground"}`}>
              {r.status}
            </span>
            <span className="font-medium">{r.delivery_channel}</span>
            <span className="text-muted-foreground truncate">
              {(r.response as Record<string, any> | null)?.title ?? (r.response as Record<string, any> | null)?.event_type ?? ""}
            </span>
            <span className="text-muted-foreground ml-auto shrink-0">
              {new Date(r.created_at).toLocaleString()}
            </span>
          </div>
        ))}
      </div>
    </section>
  )
}


const SEVERITY_BADGE: Record<ChainSeverity, { label: string; className: string }> = {
  ok:      { label: "On track", className: "bg-emerald-100 text-emerald-800 border-emerald-200" },
  tight:   { label: "Tight",    className: "bg-amber-100 text-amber-800 border-amber-200" },
  at_risk: { label: "At risk",  className: "bg-red-100 text-red-800 border-red-200" },
}

export function ClosingWatchtowerSection({
  milestones,
  now,
}: {
  milestones: Array<{ milestone_name: string; target_date: string | null; status: string | null }>
  now?: Date
}) {
  const chain = buildDateChain(milestones)
  const hasAnyDate = chain.some((s) => s.date)
  if (!hasAnyDate) return null // no date chain recorded — nothing honest to show

  const path = computeCriticalPath(chain, now ?? new Date())

  return (
    <section className="border-b bg-background px-4 py-3 sm:px-6" data-testid="closing-watchtower">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Title &amp; Closing Watchtower</h2>
        {path ? (
          <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${SEVERITY_BADGE[path.severity].className}`}>
            {SEVERITY_BADGE[path.severity].label}
          </span>
        ) : (
          <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium bg-muted text-muted-foreground">
            No closing date on file
          </span>
        )}
        {path?.bindingLabel && (
          <span className="text-xs text-muted-foreground">
            Binding constraint: {path.bindingLabel}
            {path.slackDays !== null && ` · ${path.slackDays}d slack`}
            {` · closing ${fmtChainDate(path.closingDate)} (${path.daysToClosing}d out)`}
          </span>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-6 gap-y-1">
        {(path ? path.steps : chain.map((s) => ({ ...s, slackDays: null as number | null, severity: null as ChainSeverity | null }))).map((s) => (
          <div key={s.key} className="flex items-center gap-1.5 text-xs">
            <span className="font-medium">{s.label}</span>
            <span className="text-muted-foreground">{fmtChainDate(s.date)}</span>
            {s.completed ? (
              <span className="inline-flex items-center rounded-full border px-1.5 py-px text-[10px] bg-emerald-50 text-emerald-700 border-emerald-200">Done</span>
            ) : s.severity ? (
              <span className={`inline-flex items-center rounded-full border px-1.5 py-px text-[10px] ${SEVERITY_BADGE[s.severity].className}`}>
                {SEVERITY_BADGE[s.severity].label}
              </span>
            ) : null}
          </div>
        ))}
      </div>
    </section>
  )
}
