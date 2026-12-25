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
  const { earned, supervised, gathering, held, heldCounted, holdWindowDays, hasSignal } = summary
  // WHAT `held` COUNTS (wave 159 round QZ, lane UH). It read "0 sends held for review in the last 30 days" beside two drafts
  // held for review right now — two true numbers under one name. `held` is the accuracy gate's ledger
  // (lib/managers/accuracy-gate.ts recordAccuracyGateHold → self_heal_events, flow accuracy_gate_hold): an AUTOMATIC send — an
  // explicitly autonomous posture, no person's approval — that the accuracy check stopped and handed to a person. The words now
  // say that; the drafts waiting for a decision stay counted once, on the decision rail. An unreadable ledger says so (fail
  // closed) instead of printing the summarizer's 0.
  const lastDays = pluralize(holdWindowDays, "day")
  /** The words after the count (counted), or the whole sentence (not counted). */
  const heldWords = `${held === 1 ? "automatic send" : "automatic sends"} held back by the accuracy check in the last ${lastDays}`
  const heldUnavailable = `Automatic sends held back by the accuracy check in the last ${lastDays} could not be counted`
  const heldMark = heldCounted ? String(held) : "unavailable"

  // A PART OF THE ONE "Manager trust" CARD (wave 159 round QZ pass 9b, lane WF — trust-meter.tsx renders it as a part): no border,
  // background or padding of its own; its heading, counts, words and link are unchanged.
  return (
    <div data-autonomy-accuracy="">
      <div className="flex flex-wrap items-center justify-between gap-x-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-600" />
          <h3 className="text-sm font-semibold">Autonomy is earned</h3>
        </div>
        {/* A TOUCH-SIZED LINK (wave 159 round QZ pass 9f, lane WH — the review, team lead at 390: a small "Manager Trust →"). The
            same destination and words; a 44px target and the page's link style and focus ring. */}
        <Link href="/dashboard/admin/manager-trust" className="inline-flex min-h-touch items-center text-sm font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          Manager Trust →
        </Link>
      </div>

      {/* WHAT THE COUNTS COVER (wave 159 round QZ pass 9i, lane WK — the review, office broker and team lead: "2 kinds of work a
          person approves" inside a one-office / one-team view, beside one newsletter in scope). The accuracy gate is measured for
          the whole brokerage (page.tsx: loadAccuracyGateReport(brokerageId) — per kind of work, with no office or team column), so
          the counts say so in every view; true for the owner as well, and never read as this view's own. */}
      {hasSignal ? (
        <div className="mt-3 flex flex-wrap gap-4 text-sm" data-accuracy-scope="brokerage">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            <span className="font-semibold">{earned}</span>
            <span className="text-muted-foreground">{earned === 1 ? "kind of work runs on its own" : "kinds of work run on their own"} across the brokerage</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Gauge className="h-4 w-4 text-amber-600" />
            <span className="font-semibold">{supervised}</span>
            <span className="text-muted-foreground">{supervised === 1 ? "kind of work a person approves" : "kinds of work a person approves"} across the brokerage</span>
          </span>
          {gathering > 0 && (
            <span className="inline-flex items-center gap-1.5 text-muted-foreground">
              <span className="font-semibold">{gathering}</span>
              <span>still being measured</span>
            </span>
          )}
          <span className="inline-flex items-center gap-1.5" data-accuracy-held={heldMark}>
            <PauseCircle className={`h-4 w-4 ${heldCounted && held > 0 ? "text-red-600" : "text-muted-foreground"}`} />
            {heldCounted ? <span className="font-semibold">{held}</span> : null}
            <span className="text-muted-foreground">{heldCounted ? heldWords : heldUnavailable}</span>
          </span>
        </div>
      ) : (
        <p className="mt-3 text-sm text-muted-foreground" data-accuracy-held={heldMark}>
          Still learning — no domain has enough prediction history yet to earn autonomous action.
          {heldCounted ? (held > 0 ? ` ${held} ${heldWords}.` : "") : ` ${heldUnavailable}.`}
        </p>
      )}
    </div>
  )
}
