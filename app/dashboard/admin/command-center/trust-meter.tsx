import { MANAGERS, type ManagerKey } from "@/lib/kernel/manager-registry"
import type { ManagerOutcome } from "@/lib/kernel/outcome-learning"
import { MIN_DECISIONS, TRUST_THRESHOLD } from "@/lib/kernel/outcome-learning"
import { Children, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { pluralize } from "@/lib/utils" // THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)

/**
 * THE TRUST METER — outcome learning, visible. Per-manager human-approval rates from
 * the gate's real history (machine vetoes/supersedes excluded), plus the human's own
 * recent rejection reasons. A manager below the trust threshold shows "initiative
 * paused" — the same state idle-hands enforces, so what the broker sees IS what the
 * system does. Server-rendered from live data; managers with no decisions yet show
 * as building trust rather than a fake 100%.
 */
/*
 * ONE CARD FOR MANAGER TRUST (wave 159 round QZ pass 9b, lane WF — the review, owner and office: "Autonomy is earned", "Earned
 * autonomy:" and "Manager trust" were three look-alike cards about one subject). This card is the one place: its own record (the
 * human approval rates) and, as PARTS of it, what the page hands in as children — the accuracy gate's glance
 * (autonomy-accuracy-card.tsx) and the standing permissions granted from that record (earned-autonomy-panel.tsx). Each part keeps
 * its component, data and words; only the three cards' own chrome is gone. With no parts and nothing counted it is still the one
 * line it was (lane WC). `outcomes` null: the record could not be counted, and the card says so (fail closed).
 */
export function TrustMeter({
  outcomes, feedback, children = null,
}: {
  outcomes: Record<string, ManagerOutcome> | null
  feedback: Record<string, string[]>
  children?: ReactNode
}) {
  const parts = Children.toArray(children)
  const rows = (Object.keys(MANAGERS) as ManagerKey[])
    .map((key) => ({ key, label: MANAGERS[key].label, o: outcomes?.[key], fb: feedback[key] ?? [] }))
    .filter((r) => r.o && r.o.decisions > 0)
    .sort((a, b) => (b.o!.decisions - a.o!.decisions))

  // Wave 150 (lane 150DAC): no decisions yet is SAID — trust is earned by counted human decisions.
  // ONE LINE WHEN THERE IS NOTHING TO COUNT (wave 159 round QZ pass 9, lane WC — the review, team lead: an empty "Manager trust"
  // card with a gap under it). The same words, in a one-line panel; the card's own bottom margin is gone in both states — the
  // page's wrapper (mt-4) spaces it like every other card, so it no longer leaves a double gap.
  const emptyWords = "No approvals or rejections counted yet — every decision you make in the approval queue builds each manager's record."
  if (outcomes !== null && rows.length === 0 && parts.length === 0) {
    return (
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 rounded-panel border border-border bg-card px-4 py-3" data-trust-empty="">
        <h2 className="text-sm font-semibold">Manager trust — your decisions, counted</h2>
        <p className="text-xs text-muted-foreground">{emptyWords}</p>
      </div>
    )
  }

  const record = outcomes === null ? (
    <p className="text-sm text-muted-foreground" data-trust-unread="">Your approvals and rejections could not be counted right now, so no manager is shown as trusted or paused.</p>
  ) : rows.length === 0 ? (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1" data-trust-empty="">
      <h3 className="text-sm font-semibold">Your decisions, counted</h3>
      <p className="text-xs text-muted-foreground">{emptyWords}</p>
    </div>
  ) : (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 mb-3">
        <h3 className="text-sm font-semibold">Your decisions, counted</h3>
        <span className="text-xs text-muted-foreground">
          human approvals only · {MIN_DECISIONS}+ decisions below {Math.round(TRUST_THRESHOLD * 100)}% pauses initiative
        </span>
      </div>
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map(({ key, label, o, fb }) => {
          const rate = Math.round(o!.approvalRate * 100)
          const paused = o!.decisions >= MIN_DECISIONS && o!.approvalRate < TRUST_THRESHOLD
          const building = o!.decisions < MIN_DECISIONS
          return (
            <div key={key} className="rounded-md border p-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{label}</span>
                {paused
                  ? <Badge variant="destructive">initiative paused</Badge>
                  : building
                    ? <Badge variant="secondary">building trust</Badge>
                    : <Badge variant={rate >= 80 ? "default" : "secondary"}>{rate}% approved</Badge>}
              </div>
              <div className="mt-2 h-1.5 w-full rounded bg-muted">
                <div
                  className={`h-1.5 rounded ${paused ? "bg-destructive" : "bg-primary"}`}
                  style={{ width: `${rate}%` }}
                />
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                {`${o!.approved} approved · ${o!.rejected} rejected (${pluralize(o!.decisions, "decision")})`}
              </div>
              {fb.length > 0 && (
                <div className="mt-2 text-xs text-muted-foreground italic">
                  Your recent feedback: {fb.map((f) => `“${f}”`).join(" · ")}
                </div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )

  return (
    <section aria-labelledby="manager-trust-heading" className="rounded-panel border border-border bg-card p-4 shadow-panel sm:p-5" data-trust-card={parts.length + 1}>
      <h2 id="manager-trust-heading" className="font-display text-title font-normal text-vip-ink">Manager trust</h2>
      <p className="mt-1 text-sm text-muted-foreground">What your AI managers may do on their own, and the record it rests on.</p>
      <div className="mt-3 divide-y divide-border">
        <div className="pb-3" data-trust-part="record">{record}</div>
        {parts.map((part, i) => <div key={i} className="py-3 last:pb-0" data-trust-part="">{part}</div>)}
      </div>
    </section>
  )
}
