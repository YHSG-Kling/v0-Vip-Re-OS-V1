import Link from "next/link"
import { ShieldCheck, Gauge, PauseCircle } from "lucide-react"
import type { AutonomyAccuracySummary } from "@/lib/managers/accuracy-gate"
import { pluralize } from "@/lib/utils" // THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)

/**
 * The Command Center governance glance: autonomy is EARNED by measured
 * prediction accuracy, not toggled. Shows the compact read (earned / supervised
 * / held) with a link to the full per-domain report on Manager Trust. Additive —
 * an honest "still learning" state until any domain has a verdict.
 *
 * Wave 159 round QZ, lane FA: the counts are KINDS OF WORK (accuracy-gate domains), not managers — the reviewer read
 * "2 supervised" beside a "Managers on duty" list and took the two for one roster. Each count now names what it counts.
 */
export function AutonomyAccuracyCard({ summary }: { summary: AutonomyAccuracySummary }) {
  const { earned, supervised, gathering, held, holdWindowDays, hasSignal } = summary

  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-semibold">Autonomy is earned</h3>
        </div>
        <Link href="/dashboard/admin/manager-trust" className="text-xs text-blue-600 hover:underline">
          Manager Trust →
        </Link>
      </div>

      {hasSignal ? (
        <div className="mt-3 flex flex-wrap gap-4 text-sm">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span className="font-semibold">{earned}</span>
            <span className="text-muted-foreground">{earned === 1 ? "kind of work runs on its own" : "kinds of work run on their own"}</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Gauge className="h-4 w-4 text-amber-600" />
            <span className="font-semibold">{supervised}</span>
            <span className="text-muted-foreground">{supervised === 1 ? "kind of work a person approves" : "kinds of work a person approves"}</span>
          </span>
          {gathering > 0 && (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span className="font-semibold">{gathering}</span>
              <span>still being measured</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5">
            <PauseCircle className={`h-4 w-4 ${held > 0 ? "text-red-600" : "text-muted-foreground"}`} />
            <span className="font-semibold">{held}</span>
            <span className="text-muted-foreground">{`${held === 1 ? "send" : "sends"} held for review in the last ${pluralize(holdWindowDays, "day")}`}</span>
          </span>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground">
          Still learning — no domain has enough prediction history yet to earn autonomous action.
          {held > 0 && ` ${pluralize(held, "send")} held for review in the last ${pluralize(holdWindowDays, "day")}.`}
        </p>
      )}
    </div>
  )
}
