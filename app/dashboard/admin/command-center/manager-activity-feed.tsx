"use client"

/**
 * The "What the managers did" ledger — the completed-work counterpart to the
 * "Managers talking" feed. Where that feed shows the negotiation (who told whom
 * what) and the queue shows what's WAITING on a human, this shows what each AI
 * manager actually DID: executed campaign actions, released client messages,
 * swept-up stuck work, signals acted on — one chronological, manager-attributed
 * timeline. Every row is a real record composed by loadManagerActivity; nothing
 * here is decorative.
 *
 * Manager identity colors come from the canonical MANAGERS registry so the visual
 * vocabulary can't drift from the governed roster.
 */

import { useMemo, useState } from "react"
import { Card } from "@/components/ui/card"
import type { ManagerActivityEntry } from "@/lib/kernel/manager-activity"
import { ManagerChip, relTime } from "@/app/components/shared/ManagerChip"
import { pluralize } from "@/lib/utils" // THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)

const STATUS_STYLE: Record<ManagerActivityEntry["status"], { chip: string; label: string }> = {
  executed:  { chip: "bg-emerald-100 text-emerald-800", label: "executed" },
  sent:      { chip: "bg-sky-100 text-sky-800",         label: "sent" },
  done:      { chip: "bg-slate-100 text-slate-700",     label: "done" },
  skipped:   { chip: "bg-zinc-100 text-zinc-600",       label: "skipped" },
  escalated: { chip: "bg-amber-100 text-amber-900",     label: "escalated" },
  failed:    { chip: "bg-red-100 text-red-800",         label: "failed" },
}

const SOURCE_LABEL: Record<ManagerActivityEntry["source"], string> = {
  signal: "Coordination",
  marketing: "Campaign",
  asset: "Media",
  ads: "Paid ads",
  client_message: "Client message",
  reaper: "Self-heal",
}

// `accentFor`/`domainFor`/`initials`/`relTime`/`ManagerChip` — same-body
// census, round 4 (2026-09-09, lane FC): DELETED, byte-identical to
// app/components/shared/ManagerChip.tsx (imported above).

/**
 * The feed lists finished pieces of work; it does not COUNT activity. The count is the ledger's (exceptions-first-panel.tsx
 * handledAutomaticallyFor — the SAME number the page's headline and the standup summary print), passed in as `handled`.
 * Wave 159 round QZ, lane FA: the owner read "0 activities" in the hero, "4 manager actions in 24h" in the standup and "No
 * manager actions recorded yet" here — three counts from three sources for one window. An empty list now says what the ONE
 * count says, and never claims nothing happened while that count says something did.
 */
function feedEmptySentence(handled: { count: number; when: string } | null | undefined): string {
  if (!handled) return "No finished work to show in this view, and the count of what ran is unavailable."
  if (handled.count === 0) return `Nothing ran ${handled.when}.`
  return `${pluralize(handled.count, "action")} ran ${handled.when}; none of them was a finished campaign, message, ad or clean-up job, which is what this list shows.`
}

export function ManagerActivityFeed({ activity, handled = null }: { activity: ManagerActivityEntry[]; handled?: { count: number; when: string } | null }) {
  const [showAll, setShowAll] = useState(false)
  const managerCount = useMemo(
    () => new Set(activity.map((a) => a.managerKey)).size,
    [activity],
  )
  // Wave 150 (lane 150DAC): an empty feed SAYS so — a section that vanished read as "not built".
  if (!activity || activity.length === 0) {
    return (
      // ONE line when there is nothing to list (wave 159 round QZ, fix lane FQ1 — "if there is nothing new, then dont show those
      // sections"): a heading over a sentence that says nothing finished pushed the page's real work down.
      <section aria-label="What the managers did">
        <p className="text-sm text-muted-foreground" data-feed-empty><span className="font-medium text-foreground">What the managers did:</span> {feedEmptySentence(handled)}</p>
      </section>
    )
  }
  const rows = showAll ? activity : activity.slice(0, 12)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* h3: a part of "Your AI managers" (command-center-client.tsx, lane WF). */}
        <h3 className="font-display text-title font-normal text-vip-ink">What the managers did</h3>
        <span className="text-xs text-muted-foreground">
          {`${pluralize(activity.length, "finished piece", "finished pieces")} of work, most recent first`}
          {managerCount > 1 ? ` · ${managerCount} managers` : ""}
        </span>
      </div>

      <ol className="space-y-2">
        {rows.map((a) => {
          const s = STATUS_STYLE[a.status] ?? STATUS_STYLE.done
          return (
            <li key={a.id}>
              <Card className="px-4 py-2.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ManagerChip mkey={a.managerKey} label={a.managerLabel} />
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {SOURCE_LABEL[a.source]}
                    </span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${s.chip}`}>{s.label}</span>
                    {a.approvedByUserId && (
                      <span
                        className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
                        title="A human approved this action before it ran"
                      >
                        human-approved
                      </span>
                    )}
                    <span className="ml-auto text-[11px] text-muted-foreground">{relTime(a.whenISO)}</span>
                  </div>
                  <p className="text-sm text-foreground">{a.action}</p>
                  {a.detail && <p className="text-xs text-muted-foreground">{a.detail}</p>}
                </div>
              </Card>
            </li>
          )
        })}
      </ol>

      {activity.length > 12 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="text-xs font-medium text-primary hover:underline"
        >
          {showAll ? "Show less" : `Show all ${activity.length}`}
        </button>
      )}
    </section>
  )
}
