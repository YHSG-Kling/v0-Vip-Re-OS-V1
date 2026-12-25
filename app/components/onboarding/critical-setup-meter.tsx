"use client"

/**
 * THE SETUP METER (owner round 42) — renders the per-tenant critical-setup
 * readiness from lib/onboarding/critical-setup.ts: % complete by category with
 * the honest why-lines for every gap, each linking to the EXISTING settings
 * surface that fills it.
 *
 * Variants:
 *   • "full"    — the brokerage principal's "Finish your setup" card
 *                 (Command Center + the first onboarding surface step).
 *   • "compact" — the per-agent strip on the agent dashboard.
 *
 * DISMISSAL HONESTY: an item can be dismissed (localStorage, per item key) —
 * that only hides its ROW. The category math and overall % come from the
 * server-composed readiness and are NEVER recomputed around dismissals, so a
 * dismissed-but-unconfigured item still counts against the meter.
 *
 * Wave 159 round QZ (lane FA — the reviewer read "5 of 15critical"): every count-and-words line is ONE template string, so no
 * line break or element boundary can swallow a space; every link names where it goes (the item's settingLabel).
 */

import { useEffect, useState } from "react"
import Link from "next/link"
import type { CriticalSetupReadiness, CriticalCategory } from "@/lib/onboarding/critical-setup"

const DISMISS_KEY = "critical-setup-dismissed:v1"

const CATEGORY_LABELS: Record<CriticalCategory, string> = {
  territory: "Where to find leads", routing: "Who gets leads", voice: "Brand and voice",
  connections: "Connections", egress: "What the AI may send", seats: "People",
  billing: "Billing", profile: "Profile and listings",
}

/** PURE — the meter's count line, one string ("5 of 15 setup steps done"). */
function setupCountLine(done: number, total: number): string {
  return `${done} of ${total} setup ${total === 1 ? "step" : "steps"} done`
}

function loadDismissed(): Set<string> {
  try {
    const raw = window.localStorage.getItem(DISMISS_KEY)
    const arr = raw ? (JSON.parse(raw) as unknown) : []
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : [])
  } catch { return new Set() }
}

function saveDismissed(keys: Set<string>) {
  try { window.localStorage.setItem(DISMISS_KEY, JSON.stringify(Array.from(keys))) } catch { /* UI-only */ }
}

export function CriticalSetupMeter({
  readiness,
  variant = "full",
  heading,
  foldSteps = false,
}: {
  readiness: CriticalSetupReadiness
  variant?: "full" | "compact"
  heading?: string
  /** The open steps sit behind "Show the N open setup steps", the progress tiles stay in view (wave 159 round QZ, lane FR-A —
   *  the review: on the Command Center ten setup rows sat between the hero and the decisions; at 390 the first decision card
   *  started about 2,500 px down). */
  foldSteps?: boolean
}) {
  const [dismissed, setDismissed] = useState<Set<string>>(new Set())
  useEffect(() => { setDismissed(loadDismissed()) }, [])

  // Fully configured → a single quiet done-line (full) or nothing (compact).
  if (readiness.totalItems === 0) return null
  if (readiness.overallPct >= 100) {
    if (variant === "compact") return null
    return (
      <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-sm text-emerald-800">
        <span className="font-semibold">Setup complete</span>
        <span>{` — all ${readiness.totalItems} setup ${readiness.totalItems === 1 ? "step is" : "steps are"} done.`}</span>
      </div>
    )
  }

  const dismiss = (key: string) => {
    const next = new Set(dismissed); next.add(key)
    setDismissed(next); saveDismissed(next)
  }

  const gapRows = readiness.categories.flatMap((c) =>
    c.gaps.map((g) => ({ ...g, category: c.category })),
  )
  const visibleGaps = gapRows.filter((g) => !dismissed.has(g.key))
  const hiddenCount = gapRows.length - visibleGaps.length

  if (variant === "compact") {
    const next = visibleGaps[0] ?? gapRows[0]
    return (
      <div className="rounded-lg border bg-card p-3 text-sm" data-testid="critical-setup-meter-compact">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="font-semibold">{`Setup — ${readiness.overallPct}%`}</span>
            <span className="text-muted-foreground">{` · ${setupCountLine(readiness.configuredItems, readiness.totalItems)}`}</span>
            {next && (
              <p className="mt-1 truncate text-muted-foreground" title={next.why}>
                Next: {next.title} — {next.why}
              </p>
            )}
          </div>
          {next && (
            <Link
              href={next.settingHref}
              className="shrink-0 rounded-md border px-2 py-1 text-xs font-medium hover:bg-accent"
            >
              {next.settingLabel ?? "Set up"}
            </Link>
          )}
        </div>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-muted">
          <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${readiness.overallPct}%` }} />
        </div>
      </div>
    )
  }

  return (
    <div className="rounded-lg border bg-card p-4" data-testid="critical-setup-meter">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">{heading ?? "Finish your setup"}</h3>
          <p className="text-xs text-muted-foreground" data-setup-count>
            {/* SAYS WHERE THE STEPS ARE (wave 159 round QZ pass 9b, lane WF — the review, owner: "each step below" while the steps
                were folded behind "Show the N open setup steps"). Folded, the sentence points to the list; unfolded, unchanged. */}
            {`${setupCountLine(readiness.configuredItems, readiness.totalItems)} — ${foldSteps && visibleGaps.length > 0 ? "open the list of steps to see what does not work until each one is done." : "each step below says what does not work until it is done."}`}
          </p>
        </div>
        <span className="text-lg font-semibold tabular-nums">{readiness.overallPct}%</span>
      </div>

      {/* per-category bars */}
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {readiness.categories.map((c) => (
          <div key={c.category} className="rounded-md border p-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium">{CATEGORY_LABELS[c.category]}</span>
              <span className="tabular-nums text-muted-foreground">{`${c.done} of ${c.total}`}</span>
            </div>
            <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className={`h-full rounded-full transition-all ${c.pct >= 100 ? "bg-emerald-500" : "bg-primary"}`}
                style={{ width: `${c.pct}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      {/* gap rows with the honest why-lines */}
      {visibleGaps.length > 0 && foldSteps ? (
        <details className="mt-3" data-setup-steps-folded="">
          <summary className="inline-flex min-h-touch cursor-pointer items-center text-sm font-medium text-primary underline underline-offset-4">
            {`Show the ${visibleGaps.length} open setup ${visibleGaps.length === 1 ? "step" : "steps"}`}
          </summary>
          <SetupGapRows gaps={visibleGaps} onDismiss={dismiss} />
        </details>
      ) : visibleGaps.length > 0 && (
        <SetupGapRows gaps={visibleGaps} onDismiss={dismiss} />
      )}
      {hiddenCount > 0 && (
        <p className="mt-2 text-xs text-muted-foreground">
          {`${hiddenCount} hidden ${hiddenCount === 1 ? "step still counts" : "steps still count"} until ${hiddenCount === 1 ? "it is" : "they are"} done. `}
          <button
            type="button"
            className="inline-flex min-h-touch items-center underline"
            onClick={() => { setDismissed(new Set()); saveDismissed(new Set()) }}
          >
            Show all
          </button>
        </p>
      )}
    </div>
  )
}

/** The open setup steps, each with its why-line, its door and a dismiss — one rendering, folded or not. */
function SetupGapRows({ gaps, onDismiss }: {
  gaps: ReadonlyArray<{ key: string; title: string; why: string; settingHref: string; settingLabel?: string | null }>
  onDismiss: (key: string) => void
}) {
  return (
    <ul className="mt-3 space-y-2">
      {gaps.map((g) => (
        <li key={g.key} className="flex flex-col gap-2 rounded-md border border-amber-200/60 bg-amber-50/40 p-2 dark:border-amber-900/40 dark:bg-amber-950/20 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
          <div className="min-w-0">
            <p className="text-sm font-medium">{g.title}</p>
            <p className="text-xs text-muted-foreground">{g.why}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <Link href={g.settingHref} className="inline-flex min-h-touch items-center rounded-md border px-3 text-xs font-medium hover:bg-accent">
              {g.settingLabel ?? "Set up"}
            </Link>
            <button
              type="button"
              onClick={() => onDismiss(g.key)}
              className="inline-flex min-h-touch min-w-touch items-center justify-center rounded-md text-base text-muted-foreground hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              title="Hide this row (it still counts against the meter until configured)"
              aria-label={`Dismiss ${g.title}`}
            >
              ×
            </button>
          </div>
        </li>
      ))}
    </ul>
  )
}
