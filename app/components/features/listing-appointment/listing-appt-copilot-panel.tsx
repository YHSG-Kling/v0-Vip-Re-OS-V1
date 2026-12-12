"use client"

/**
 * <ListingApptCoPilotPanel> — comprehensive review surface for the
 * listing-appt-prep chain outputs.
 *
 * Completes the agent Co-Pilot quartet:
 *   1. Listing Appointment (this component)
 *   2. Offer Negotiation     (negotiation-copilot-panel)
 *   3. Repair Negotiation    (repair-copilot-panel)
 *   4. Closing Risk          (deal-health card on transaction detail)
 *
 * Reads server-resolved data from getListingAppointmentPrepDetail and lets
 * the agent: review the CMA pricing recommendation, edit the presentation,
 * scrub through chapter videos, see the drip schedule, and mark prep ready
 * to present.
 */

import { useState, type ReactElement } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import {
  Loader2,
  CheckCircle2,
  Clock,
  XCircle,
  AlertTriangle,
  TrendingUp,
  Video as VideoIcon,
  FileText,
  Send,
} from "lucide-react"
import { toast } from "sonner"
import { cn } from "@/lib/utils"
import {
  markListingApptPrepReady,
  type ListingApptPrepDetail,
} from "@/app/actions/listing-appointment-copilot"
// PresellEngagementOutcome: merged into this file from app/components/features/listing-appointment/presell-engagement-outcome.tsx (wave 157, lane 157P) — see the end of this file.
// MeetingKitCard: merged into this file from app/components/features/listing-appointment/meeting-kit-card.tsx (wave 157, lane 157P) — see the end of this file.

interface Props {
  prep: ListingApptPrepDetail
}

const STATUS_ICON: Record<string, ReactElement> = {
  pending:        <Clock          className="h-3.5 w-3.5 text-muted-foreground" />,
  running:        <Loader2        className="h-3.5 w-3.5 animate-spin text-blue-600" />,
  done:           <CheckCircle2   className="h-3.5 w-3.5 text-emerald-600" />,
  failed:         <XCircle        className="h-3.5 w-3.5 text-red-600" />,
  skipped:        <CheckCircle2   className="h-3.5 w-3.5 text-muted-foreground" />,
  needs_approval: <AlertTriangle  className="h-3.5 w-3.5 text-amber-600" />,
}

function formatUsd(n: number | null | undefined): string {
  if (n == null) return "—"
  return `$${Math.round(n).toLocaleString()}`
}

function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return "—"
  return new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric" })
}

export function ListingApptCoPilotPanel({ prep }: Props) {
  const router = useRouter()
  const [marking, setMarking] = useState(false)
  const [building, setBuilding] = useState(false)

  /**
   * "PREPARE FOR APPOINTMENT NOW" — the on-demand half of the presentation lane.
   *
   * /api/workflow/listing-presentation exists precisely for this ("Agent presses
   * 'Prepare for appointment now' and gets the same artifact the daily cron would
   * produce"), and NOTHING IN THE TREE ADDRESSED IT: it is session-authed, so it was
   * not an external door either — the button its own header describes was never built.
   * It is here now, on the surface that shows what the prep produced, because this is
   * where an agent discovers the presentation is missing or that a step failed.
   *
   * It requires propertyAddress + state and 400s without them; the subject property is
   * read off the run the chain already wrote (see ListingApptPrepDetail.propertyState),
   * and when the state is genuinely absent the control is disabled with the reason
   * rather than firing a request that can only be refused.
   *
   * buildListingPresentation is IDEMPOTENT per appointment on the cron path; here the
   * agent is explicitly asking for a rebuild, so the outcome — id or error — is shown
   * either way. A silent rebuild would be indistinguishable from a no-op.
   */
  const canBuildNow = Boolean(prep.propertyAddress && prep.propertyState)

  async function handleBuildNow() {
    if (building || !canBuildNow) return
    setBuilding(true)
    try {
      const res = await fetch("/api/workflow/listing-presentation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          propertyAddress: prep.propertyAddress,
          state:           prep.propertyState,
          city:            prep.propertyCity,
          zip:             prep.propertyZip,
          // Not proof of tenancy and not treated as such by the route — the read is
          // anchored on the caller's own resolved brokerageId.
          listingId:       prep.listingId,
          contactId:       prep.contactId,
        }),
      })
      const json = await res.json().catch(() => null)
      if (!res.ok) {
        toast.error((json && json.error) || `Build refused (HTTP ${res.status})`)
        return
      }
      toast.success("Listing presentation rebuilt")
      router.refresh()
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not build the presentation")
    } finally {
      setBuilding(false)
    }
  }

  async function handleMarkReady() {
    if (marking) return
    setMarking(true)
    try {
      const r = await markListingApptPrepReady({ runId: prep.runId })
      if (r.success) {
        toast.success("Listing appointment prep marked ready")
        router.refresh()
      } else {
        toast.error(r.error ?? "Could not mark ready")
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not mark ready")
    } finally {
      setMarking(false)
    }
  }

  const allStepsDone = prep.steps.every((s) => s.status === "done" || s.status === "skipped")
  const anyFailed = prep.steps.some((s) => s.status === "failed")

  return (
    <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-4 space-y-3">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-indigo-900">
            🎯 Listing Appointment Co-Pilot
            {prep.contactName && <> · {prep.contactName}</>}
          </p>
          <p className="text-xs text-indigo-700 mt-0.5">
            {prep.propertyAddress ?? "Property TBD"}
            {prep.appointmentDate && (
              <> · {new Date(prep.appointmentDate).toLocaleString(undefined, {
                month: "short", day: "numeric", hour: "numeric", minute: "2-digit",
              })}</>
            )}
            {prep.daysUntil != null && (
              <span className={cn(
                "ml-2 px-1.5 py-0.5 rounded-full text-[10px] font-medium",
                prep.daysUntil <= 1 ? "bg-red-200 text-red-800" :
                prep.daysUntil <= 3 ? "bg-amber-200 text-amber-800" :
                                      "bg-indigo-200 text-indigo-800",
              )}>
                {prep.daysUntil < 0 ? `${Math.abs(prep.daysUntil)}d ago` :
                 prep.daysUntil === 0 ? "today" :
                 `${prep.daysUntil}d to go`}
              </span>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-semibold text-indigo-900 leading-none">{prep.readyPercent}%</p>
          <p className="text-[10px] text-indigo-700 uppercase tracking-wide">ready</p>
        </div>
      </div>

      {/* Progress bar */}
      <div className="h-1.5 bg-indigo-100 rounded-full overflow-hidden">
        <div
          className={cn(
            "h-full transition-all",
            prep.readyPercent >= 100 ? "bg-emerald-500" :
            prep.readyPercent >= 50  ? "bg-indigo-500" :
                                       "bg-amber-500",
          )}
          style={{ width: `${prep.readyPercent}%` }}
        />
      </div>

      {/* Step tracker */}
      <ol className="space-y-1.5">
        {prep.steps.map((s) => (
          <li key={s.key} className="flex items-start gap-2 text-xs">
            <span className="mt-0.5 shrink-0">{STATUS_ICON[s.status] ?? STATUS_ICON.pending}</span>
            <div className="flex-1 min-w-0">
              <p className="font-medium text-foreground">{s.label}</p>
              {s.errorMessage && (
                <p className="text-[11px] text-red-600 mt-0.5">{s.errorMessage}</p>
              )}
              {s.status === "running" && (
                <p className="text-[11px] text-muted-foreground">In progress…</p>
              )}
            </div>
            <span className="text-[10px] text-muted-foreground whitespace-nowrap">
              {s.attempts > 1 && `${s.attempts}× · `}
              {s.completedAt ? formatDateShort(s.completedAt) : ""}
            </span>
          </li>
        ))}
      </ol>

      {/* CMA card */}
      {prep.cma && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5">
              <TrendingUp className="h-3.5 w-3.5" /> CMA & Pricing
            </p>
            {/* Restored 2026-09-03: the "Open CMA" link that was tombstoned here
                (no page rendered a cma_reports row by id) now has its route —
                app/dashboard/cma/[cmaId]/page.tsx, read by loadCMAReportById in
                app/actions/seller-cma.ts, brokerage-gated from the session. */}
            {prep.cma.cmaId && (
              <Link
                href={`/dashboard/cma/${prep.cma.cmaId}`}
                className="text-[11px] font-medium text-indigo-700 hover:underline whitespace-nowrap"
              >
                Open CMA →
              </Link>
            )}
          </div>
          <div className="grid grid-cols-3 gap-2 text-xs">
            <div>
              <p className="text-muted-foreground text-[10px]">Recommended</p>
              <p className="font-semibold">{formatUsd(prep.cma.recommendedPrice)}</p>
            </div>
            <div>
              <p className="text-muted-foreground text-[10px]">Range low</p>
              <p>{formatUsd(prep.cma.priceRangeLow)}</p>
            </div>
            <div>
              <p className="text-muted-foreground text-[10px]">Range high</p>
              <p>{formatUsd(prep.cma.priceRangeHigh)}</p>
            </div>
          </div>
          {prep.cma.comparableCount != null && (
            <p className="text-[11px] text-muted-foreground">
              {prep.cma.comparableCount} comparable{prep.cma.comparableCount === 1 ? "" : "s"} analyzed
            </p>
          )}
          {prep.cma.pricingStrategySummary && (
            <p className="text-[11px] text-foreground leading-snug">{prep.cma.pricingStrategySummary}</p>
          )}
        </div>
      )}

      {/* Presentation card */}
      {prep.presentation && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" /> Listing Presentation
            </p>
            {prep.presentation.presentationId && (
              // REPOINTED (dangling-link sweep, 2026-09-02): was
              // `/dashboard/presentations/${id}` — no such route. The
              // listing_presentations viewer by id is
              // app/dashboard/listings/presentations/[id]/page.tsx.
              <Link
                href={`/dashboard/listings/presentations/${prep.presentation.presentationId}`}
                className="text-[11px] text-indigo-700 hover:underline"
              >
                Review & edit →
              </Link>
            )}
          </div>
          <p className="text-[11px] text-muted-foreground">
            {prep.presentation.presentationType ?? "Standard"} ·{" "}
            {prep.presentation.chapterCount ?? 0} chapter{prep.presentation.chapterCount === 1 ? "" : "s"} ·{" "}
            <span className="capitalize">{prep.presentation.status ?? "draft"}</span>
          </p>
        </div>
      )}

      {/* Meeting kit — the one print view (wave 157, lane 157M.2) */}
      <MeetingKitCard runId={prep.runId} />

      {/* Chapter videos card */}
      {prep.videos && prep.videos.videoIds.length > 0 && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-2">
          <p className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5">
            <VideoIcon className="h-3.5 w-3.5" /> Chapter videos · {prep.videos.videoIds.length}
          </p>
          <ul className="grid grid-cols-2 gap-2">
            {prep.videos.videos.slice(0, 4).map((v) => (
              <li key={v.id} className="text-[11px] border border-input rounded-md p-1.5">
                <p className="font-medium leading-tight truncate">{v.chapter_title ?? "Chapter"}</p>
                <p className="text-muted-foreground text-[10px] capitalize">
                  {v.status === "completed" || v.status === "ready" ? "✓ Ready" :
                   v.status === "rendering" || v.status === "processing" ? "⟳ Rendering" :
                   v.status === "failed" ? "✗ Failed" :
                   v.status ?? "Pending"}
                </p>
                {v.video_url && (
                  <a
                    href={v.video_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-700 hover:underline text-[10px]"
                  >
                    Preview ↗
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Drip card */}
      {prep.drip && prep.drip.touchpointsScheduled > 0 && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-1">
          <p className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5">
            <Send className="h-3.5 w-3.5" /> Pre-appointment drip · {prep.drip.touchpointsScheduled} touchpoint{prep.drip.touchpointsScheduled === 1 ? "" : "s"}
          </p>
          <p className="text-[11px] text-muted-foreground">
            First lands {formatDateShort(prep.drip.firstTouchAt)} · last {formatDateShort(prep.drip.lastTouchAt)}
          </p>
          {/* WHAT THE SELLER OPENED. The line above is the PLAN — what we scheduled.
              This is the outcome, read from presentation_sections.viewed_at, which the
              seller's own /portal/listing-plan/[id] stamps. The agent is about to walk
              into this appointment; "watched 5 of 7" and "opened nothing" are different
              rooms to walk into.
              `null` means NOT MEASURED (no presentation, or a refused read) and renders
              as nothing at all — never as a zero, which would accuse the seller of
              ignoring a plan we may simply have failed to read. */}
          {prep.drip.sectionsViewed !== null && prep.drip.sectionsDelivered !== null && (
            <p className="text-[11px] text-muted-foreground">
              {prep.drip.sectionsViewed === 0
                ? `Seller has not opened the plan yet (${prep.drip.sectionsDelivered} section${prep.drip.sectionsDelivered === 1 ? "" : "s"} delivered)`
                : `Seller viewed ${prep.drip.sectionsViewed} of ${prep.drip.sectionsDelivered} section${prep.drip.sectionsDelivered === 1 ? "" : "s"}${prep.drip.lastViewedAt ? ` · last ${formatDateShort(prep.drip.lastViewedAt)}` : ""}`}
            </p>
          )}
        </div>
      )}

      {/* WAVE 158 (158E): what the seller told us at booking — their own words, labelled; the agent's additions labelled as the agent's. */}
      {prep.appointmentId && <SellerIntakeDeskCard appointmentId={prep.appointmentId} />}

      {/* WAVE 157 (157M.3): recorded engagement at its real confidence + the agent-recorded meeting outcome. */}
      <PresellEngagementOutcome prep={prep} />

      {/* Footer actions */}
      <div className="flex items-center justify-between pt-1 border-t border-indigo-100">
        <div className="flex items-center gap-1.5 text-[11px] text-indigo-700">
          {anyFailed ? (
            <>
              <AlertTriangle className="h-3 w-3 text-red-600" />
              <span>One or more steps failed — review above.</span>
            </>
          ) : prep.status === "completed" ? (
            <>
              <CheckCircle2 className="h-3 w-3 text-emerald-600" />
              <span>Marked ready · {formatDateShort(prep.completedAt)}</span>
            </>
          ) : allStepsDone ? (
            <span className="text-emerald-700">All steps complete — review and mark ready.</span>
          ) : (
            <span>Prep in progress · {prep.steps.filter((s) => s.status === "done").length}/{prep.steps.length} complete</span>
          )}
        </div>
        <div className="flex items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs gap-1.5"
          disabled={building || !canBuildNow}
          onClick={handleBuildNow}
          title={
            canBuildNow
              ? "Rebuild the CMA, net sheet, marketing plan, deck and packet now"
              : "No state on file for this property — the CMA and listing_presentations.state both require one"
          }
        >
          {building ? <Loader2 className="h-3 w-3 animate-spin" /> : <FileText className="h-3 w-3" />}
          Prepare now
        </Button>
        {prep.status !== "completed" && (
          <Button
            size="sm"
            variant={allStepsDone ? "default" : "outline"}
            className="h-7 text-xs gap-1.5"
            disabled={marking || !allStepsDone}
            onClick={handleMarkReady}
            title={!allStepsDone ? "Complete every step first" : "Confirm prep reviewed and ready to present"}
          >
            {marking ? <Loader2 className="h-3 w-3 animate-spin" /> : <CheckCircle2 className="h-3 w-3" />}
            Mark prep ready
          </Button>
        )}
        </div>
      </div>
    </div>
  )
}

// ═══ MOVED HERE VERBATIM from app/components/features/listing-appointment/meeting-kit-card.tsx (wave 157, lane 157P) — that file is deleted; this file was its only importer. ═══
// Its imports this file did not already have:
import { useCallback, useEffect } from "react"
import { Printer, Download } from "lucide-react"
import { getMeetingKitAction, assembleMeetingKitAction, approveMeetingKitPieceAction, recordLeaveBehindHandoverAction, type MeetingKitPieceView } from "@/app/actions/meeting-kit-actions"
/**
 * <MeetingKitCard> — THE ONE PRINT VIEW of the agent's pre-listing meeting kit, on the appointment desk (the Listing
 * Appointment Co-Pilot). Wave 157, lane 157M.2.
 *
 * Shows, from the STORED files (app/actions/meeting-kit-actions.ts getMeetingKitAction → lib/listing-presentation/meeting-kit.ts
 * readMeetingKit): each piece's state (ready / approved / handed over / stale / missing / cannot prepare) and why, its page count,
 * the print limits stated where the agent chooses what to print (print-ready only when the font is embedded; trim-safe, no bleed
 * needed; the merged pack mixes sizes), who prepared it, and the readiness checkpoint (the business day before the meeting). The
 * kit is assembled automatically by the listing concierge before the checkpoint; Assemble re-renders. Approve binds to the checksum
 * of the file on record. "Handed to the seller" records the approved booklet's in-person delivery against the appointment.
 */


type Kit = Awaited<ReturnType<typeof getMeetingKitAction>>

const STATUS_STYLE: Record<string, string> = {
  ready: "text-emerald-700", approved: "text-emerald-800 font-semibold", delivered: "text-emerald-900 font-semibold", stale: "text-amber-700", missing: "text-red-700", cannot_prepare: "text-red-700",
}
const STATUS_LABEL: Record<string, string> = { ready: "Ready to review", approved: "Approved", delivered: "Approved · handed over", stale: "Out of date", missing: "Missing", cannot_prepare: "Cannot prepare" }
// The meeting reel's states (lib/listing-presentation/meeting-kit.ts MeetingReelView), in plain words. No new colours.
const REEL_LABEL: Record<string, string> = { ready: "Ready to watch", in_progress: "Being made", failed: "Could not be made", none: "Not made yet", unreadable: "Could not be checked" }
const REEL_STYLE: Record<string, string> = { ready: "text-emerald-700", in_progress: "text-amber-700", failed: "text-red-700", none: "text-muted-foreground", unreadable: "text-red-700" }
const PREPARED_LABEL: Record<string, string> = {
  manager: "prepared automatically by the listing concierge — your approval is still needed",
  delegate: "prepared by office staff on your behalf — you approve it",
}

function MeetingKitCard({ runId }: { runId: string }) {
  const [kit, setKit] = useState<Kit | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [includePricing, setIncludePricing] = useState(false)

  const load = useCallback(async () => { setKit(await getMeetingKitAction(runId)) }, [runId])
  useEffect(() => { void load() }, [load])

  async function assemble(printPack: boolean) {
    setBusy(printPack ? "pack" : "assemble")
    try {
      const r = await assembleMeetingKitAction({ runId, includeApprovedPricing: includePricing, printPack })
      if (!r.success) toast.error(r.error ?? "The kit could not be assembled.")
      else {
        const failed = (r.pieces ?? []).filter((p) => !p.ok)
        if (failed.length) toast.warning(`${failed.length} piece(s) not prepared: ${failed.map((p) => `${p.piece} — ${p.reason}`).join("; ")}`)
        else toast.success("Meeting kit prepared — review and approve each file.")
      }
      await load()
    } finally { setBusy(null) }
  }
  async function approve(p: MeetingKitPieceView) {
    if (!p.documentId || !p.sha256) return
    setBusy(p.piece)
    try {
      const r = await approveMeetingKitPieceAction({ documentId: p.documentId, sha256: p.sha256 })
      if (!r.success) toast.error(r.error ?? "Not approved.")
      else toast.success(`${p.label} approved.`)
      await load()
    } finally { setBusy(null) }
  }
  async function handOver(p: MeetingKitPieceView) {
    if (!p.documentId) return
    setBusy(`${p.piece}:handover`)
    try {
      const r = await recordLeaveBehindHandoverAction({ runId, documentId: p.documentId })
      if (!r.success) toast.error(r.error ?? "The handover was not recorded.")
      else toast.success(r.alreadyRecorded ? "The handover was already recorded." : "Recorded: the booklet was handed to the seller at the meeting.")
      await load()
    } finally { setBusy(null) }
  }

  if (!kit) return <div className="rounded-md bg-white border border-indigo-100 p-3 text-[11px] text-muted-foreground flex items-center gap-1.5"><Loader2 className="h-3 w-3 animate-spin" /> Loading the meeting kit…</div>
  if (!kit.success) return <div className="rounded-md bg-white border border-indigo-100 p-3 text-[11px] text-muted-foreground"><Printer className="h-3.5 w-3.5 inline mr-1" />Meeting kit: {kit.error}</div>

  const checkpointLabel = kit.checkpoint ? new Date(kit.checkpoint.at).toLocaleString(undefined, { weekday: "long", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: kit.zone }) : null
  return (
    <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-semibold text-indigo-900 flex items-center gap-1.5"><Printer className="h-3.5 w-3.5" /> Meeting kit — print view</p>
        <span className={kit.complete ? "text-[11px] text-emerald-700 flex items-center gap-1" : "text-[11px] text-amber-700 flex items-center gap-1"}>
          {kit.complete ? <><CheckCircle2 className="h-3 w-3" /> Ready</> : <><AlertTriangle className="h-3 w-3" /> Not complete</>}
        </span>
      </div>
      {checkpointLabel && (
        <p className="text-[11px] text-muted-foreground">
          Ready by {checkpointLabel} ({kit.zoneSource === "booking" ? kit.zone : "UTC — the booking carries no time zone"}). The listing concierge prepares the kit automatically before then; you review and approve.{kit.checkpointPassed && !kit.complete ? " The checkpoint has passed with pieces missing — you were notified." : ""}
        </p>
      )}
      <ul className="space-y-1.5">
        {(kit.pieces ?? []).map((p) => (
          <li key={p.piece} className="border border-input rounded-md p-2 text-[11px] space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">{p.label}</span>
              <span className={STATUS_STYLE[p.status] ?? ""}>{STATUS_LABEL[p.status] ?? p.status}</span>
            </div>
            <p className="text-muted-foreground">
              {p.pageCount ? `${p.pageCount} page${p.pageCount === 1 ? "" : "s"} · ` : ""}{p.reason}
              {p.preparedKind && PREPARED_LABEL[p.preparedKind] ? ` · ${PREPARED_LABEL[p.preparedKind]}` : ""}
            </p>
            {p.missingFields.length > 0 && <p className="text-amber-700">Not on file: {p.missingFields.join("; ")}</p>}
            {p.openHref && (
              <div className="flex gap-3 pt-0.5">
                <a href={p.openHref} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline flex items-center gap-1"><Download className="h-3 w-3" /> {p.printReady ? "Open / print" : "Open (screen edition)"}</a>
                {p.status === "ready" && <button type="button" disabled={busy === p.piece} onClick={() => approve(p)} className="text-indigo-700 hover:underline disabled:opacity-50">{busy === p.piece ? "Approving…" : "Approve this file"}</button>}
                {p.piece === "leave_behind_booklet" && p.status === "approved" && <button type="button" disabled={busy === `${p.piece}:handover`} onClick={() => handOver(p)} className="text-indigo-700 hover:underline disabled:opacity-50">{busy === `${p.piece}:handover` ? "Recording…" : "Handed to the seller at the meeting"}</button>}
              </div>
            )}
          </li>
        ))}
        {kit.meetingReel && (
          <li className="border border-input rounded-md p-2 text-[11px] space-y-0.5">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">Comparable-sales reel (for the meeting)</span>
              <span className={REEL_STYLE[kit.meetingReel.state] ?? ""}>{REEL_LABEL[kit.meetingReel.state] ?? kit.meetingReel.state}</span>
            </div>
            <p className="text-muted-foreground">It shows the sale prices of comparable homes. It is your material for the meeting and is not sent to the seller before the meeting.</p>
            {kit.meetingReel.reason && <p className="text-muted-foreground">{kit.meetingReel.reason}</p>}
            {kit.meetingReel.state === "ready" && kit.meetingReel.openHref && (
              <div className="flex gap-3 pt-0.5">
                <a href={kit.meetingReel.openHref} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline flex items-center gap-1"><Download className="h-3 w-3" /> Open</a>
              </div>
            )}
          </li>
        )}
      </ul>
      {kit.printPack && kit.printPack.openHref && (
        <p className="text-[11px]"><a href={kit.printPack.openHref} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">Open the merged print pack ({kit.printPack.pageCount} pages{kit.printPack.printReady ? "" : ", screen edition"})</a> — the separate files above stay available.</p>
      )}
      {kit.printPackNote && <p className="text-[11px] text-muted-foreground">{kit.printPackNote}</p>}
      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <input type="checkbox" checked={includePricing} onChange={(e) => setIncludePricing(e.target.checked)} />
        Include the approved presentation&apos;s pricing pages in the seller&apos;s leave-behind (off: the booklet carries no private pricing)
      </label>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => assemble(false)}>{busy === "assemble" ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Re-render the kit</Button>
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => assemble(true)}>{busy === "pack" ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Also make a merged print pack</Button>
      </div>
    </div>
  )
}

// ═══ MOVED HERE VERBATIM from app/components/features/listing-appointment/presell-engagement-outcome.tsx (wave 157, lane 157P) — that file is deleted; this file was its only importer. ═══
// Its imports this file did not already have:
import { recordListingMeetingOutcome, resumeListingPresellDrip } from "@/app/actions/listing-appointment-copilot"
/**
 * WAVE 157 (157M.3, owner ruling 6) — the appointment desk's two new cards:
 *   1. WHAT THE SELLER ENGAGED WITH — each fact at its recorded confidence (an open is labelled weak; "delivered" is the provider's
 *      word for the mailbox, not "read"), what rode each touch (the reel, or which authorized alternate), and the seller's own
 *      questions quoted from their replies. Null = not measured, rendered as nothing (never a zero).
 *   2. THE MEETING OUTCOME — the agent records the decision, what was agreed, action items (each with an owner and a date) and open
 *      questions; the journey transitions on that record and the arbiter's proposed follow-on (with its basis) is shown back.
 */

const DECISIONS: Array<{ value: string; label: string }> = [
  { value: "listing_agreement_signed", label: "Listing agreement signed" },
  { value: "will_list_pending_agreement", label: "Will list — agreement pending" },
  { value: "needs_more_time", label: "Needs more time" },
  { value: "chose_another_agent", label: "Chose another agent" },
  { value: "not_selling", label: "Not selling" },
]

function PresellEngagementOutcome({ prep }: { prep: ListingApptPrepDetail }) {
  const router = useRouter()
  const [decision, setDecision] = useState("")
  const [agreed, setAgreed] = useState("")
  const [items, setItems] = useState<Array<{ what: string; owner: string; dueDate: string }>>([{ what: "", owner: "", dueDate: "" }])
  const [questions, setQuestions] = useState("")
  const [saving, setSaving] = useState(false)
  const e = prep.engagement
  const recorded = prep.meetingOutcome as null | { decision?: string; agreed?: string; recorded_at?: string; follow_on_proposal?: { optionId?: string; rationale?: string; basis?: string[] } }

  async function save() {
    if (!prep.appointmentId) return
    setSaving(true)
    const res = await recordListingMeetingOutcome({
      appointmentId: prep.appointmentId,
      outcome: { decision: decision as never, agreed, actionItems: items.filter((i) => i.what || i.owner || i.dueDate), openQuestions: questions.split("\n").map((q) => q.trim()).filter(Boolean) },
    })
    setSaving(false)
    if (!res.success) { toast.error(res.error ?? "The outcome was not recorded."); return }
    toast.success("Meeting outcome recorded.")
    router.refresh()
  }

  return (
    <div className="space-y-3">
      {e && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-1.5">
          <p className="text-xs font-semibold text-indigo-900">What the seller engaged with</p>
          <p className="text-[11px] text-muted-foreground">
            {e.counts.accepted} sent (our receipt) · {e.counts.providerDelivered} reported delivered · {e.counts.opened} opened (weak signal) · {e.counts.clicked} clicked{e.counts.videoClicks ? ` (${e.counts.videoClicks} video)` : ""} · {e.counts.portalViewed} viewed in the portal · {e.counts.replies} repl{e.counts.replies === 1 ? "y" : "ies"}
          </p>
          <ul className="text-[11px] space-y-0.5">
            {e.sections.filter((s) => s.accepted || s.video).map((s) => (
              <li key={s.sectionKey}>
                {s.title}: {s.video?.state === "reel_sent" ? "video sent" : s.video?.state === "alternate_sent" ? `went ${s.video.alternate === "branded_card" ? "with the branded card" : "as text"} (no video)` : s.accepted ? "sent" : "not sent"}
                {s.clicked ? ` · clicked ${s.clicked.kind}` : s.opened ? " · opened (weak)" : ""}{s.portalViewedAt ? " · viewed in portal" : ""}
              </li>
            ))}
          </ul>
          {prep.presentation?.presentationId && (
            <Button type="button" variant="outline" size="sm" onClick={async () => {
              const presentationId = prep.presentation?.presentationId
              if (!presentationId) return
              const r = await resumeListingPresellDrip({ presentationId })
              if (!r.success) { toast.error(r.error ?? "Nothing was resumed."); return }
              toast.success(r.resumed ? `Resumed ${r.resumed} held part${r.resumed === 1 ? "" : "s"} — placed on the remaining runway.` : "No part is waiting for you.")
              router.refresh()
            }}>Resume held pre-listing parts</Button>
          )}
          {e.questions.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold">Questions the seller asked (their words)</p>
              <ul className="text-[11px] list-disc pl-4">{e.questions.map((q, i) => <li key={i}>&ldquo;{q.question}&rdquo;</li>)}</ul>
            </div>
          )}
        </div>
      )}

      {prep.appointmentId && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-2">
          <p className="text-xs font-semibold text-indigo-900">Meeting outcome</p>
          {recorded ? (
            <div className="text-[11px] space-y-1">
              <p>Recorded: {DECISIONS.find((d) => d.value === recorded.decision)?.label ?? recorded.decision} — {recorded.agreed}</p>
              {recorded.follow_on_proposal?.optionId && (
                <p className="text-muted-foreground">Proposed next step: {recorded.follow_on_proposal.optionId.replace(/_/g, " ")} — {recorded.follow_on_proposal.rationale} (based on what you recorded)</p>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-[11px]">
              <select className="w-full border rounded px-2 py-1" value={decision} onChange={(ev) => setDecision(ev.target.value)} aria-label="Decision">
                <option value="">What did the seller decide?</option>
                {DECISIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
              <textarea className="w-full border rounded px-2 py-1" rows={2} placeholder="What was agreed" value={agreed} onChange={(ev) => setAgreed(ev.target.value)} />
              {items.map((it, i) => (
                <div key={i} className="grid grid-cols-3 gap-1">
                  <input className="border rounded px-2 py-1" placeholder="Action item" value={it.what} onChange={(ev) => setItems(items.map((x, j) => j === i ? { ...x, what: ev.target.value } : x))} />
                  <input className="border rounded px-2 py-1" placeholder="Owner" value={it.owner} onChange={(ev) => setItems(items.map((x, j) => j === i ? { ...x, owner: ev.target.value } : x))} />
                  <input className="border rounded px-2 py-1" type="date" value={it.dueDate} onChange={(ev) => setItems(items.map((x, j) => j === i ? { ...x, dueDate: ev.target.value } : x))} aria-label="Due date" />
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setItems([...items, { what: "", owner: "", dueDate: "" }])}>Add action item</Button>
              <textarea className="w-full border rounded px-2 py-1" rows={2} placeholder="Open questions (one per line)" value={questions} onChange={(ev) => setQuestions(ev.target.value)} />
              <Button type="button" size="sm" disabled={saving || !decision} onClick={save}>{saving ? "Saving…" : "Record outcome"}</Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ═══ THE SELLER INTAKE ON THE AGENT'S DESK (wave 158, lane 158E second follow-up) ═══
// Reads the ONE intake through getSellerIntakeForAppointment, records an answer the seller gave the agent through
// editSellerIntakeAnswers (stored as the AGENT's, the seller's earlier answer kept in its history), and issues a fresh seller link
// through issueSellerIntakeLink (rotateSellerIntakeLink behind the desk gate). Every answer shows WHO said it: a seller's own
// statement and an agent's entry are never shown the same way.
import { getSellerIntakeForAppointment, editSellerIntakeAnswers, issueSellerIntakeLink } from "@/app/actions/listing-appointment-copilot"

type DeskQuestion = { key: string; ask: string; why: string; kind: string; choices?: readonly string[] }
type DeskAnswer = { value: unknown; said_by: string; at: string; history?: unknown[] }
type DeskIntake = { id: string; status: string; answers: Record<string, unknown>; sources: Record<string, string> }

const INTAKE_STATUS_WORDS: Record<string, string> = {
  requested: "Asked — the seller has not answered yet",
  deferred: "The seller chose to answer later",
  partial: "Partly answered",
  complete: "Every question answered",
  closed: "Closed",
}
const DESK_CHOICE_WORDS: Record<string, string> = {
  immediate: "As soon as possible", "1-3_months": "In 1–3 months", "3-6_months": "In 3–6 months", "6-12_months": "In 6–12 months",
  "12+_months": "In more than a year", researching: "Just exploring",
  yes: "Yes", not_yet: "Not yet", not_moving_into_another_home: "Not moving into another home", prefer_not_to_say: "Prefers not to say",
  video: "Short videos", print: "Printed pages", both: "Videos and print", email: "email", text: "text message", mail: "mail", in_person: "in person",
}

function deskAnswerText(q: DeskQuestion, value: unknown): string {
  if (q.kind === "upgrades" && Array.isArray(value)) {
    if (value.length === 0) return "No updates since buying the home"
    return value.map((u) => { const x = u as { what?: string; when?: string | null; cost?: number | null }; return [x.what, x.when, x.cost ? `about $${Number(x.cost).toLocaleString()} (stated)` : null].filter(Boolean).join(" — ") }).join("; ")
  }
  if (q.kind === "delivery" && value && typeof value === "object") {
    const d = value as { format?: string | null; channel?: string | null }
    return [d.format ? DESK_CHOICE_WORDS[d.format] ?? d.format : null, d.channel ? `by ${DESK_CHOICE_WORDS[d.channel] ?? d.channel}` : null].filter(Boolean).join(" ")
  }
  if (value === "not_sure") return "Not sure"
  if (typeof value === "string") return DESK_CHOICE_WORDS[value] ?? value
  return String(value ?? "")
}

function SellerIntakeDeskCard({ appointmentId }: { appointmentId: string }) {
  const [state, setState] = useState<"loading" | "ready" | "refused">("loading")
  const [refusal, setRefusal] = useState<string | null>(null)
  const [intake, setIntake] = useState<DeskIntake | null>(null)
  const [questions, setQuestions] = useState<DeskQuestion[]>([])
  const [editKey, setEditKey] = useState("")
  const [draft, setDraft] = useState("")
  const [upg, setUpg] = useState({ what: "", when: "", cost: "" })
  const [deliv, setDeliv] = useState({ format: "", channel: "" })
  const [busy, setBusy] = useState(false)
  const [link, setLink] = useState<string | null>(null)

  const load = useCallback(async () => {
    setState("loading")
    const r = await getSellerIntakeForAppointment({ appointmentId })
    if (!r.success) { setRefusal(r.error ?? "The seller's answers could not be read."); setState("refused"); return }
    setIntake(r.intake ?? null)
    setQuestions(r.questions ?? [])
    setState("ready")
  }, [appointmentId])
  useEffect(() => { void load() }, [load])

  const q = questions.find((x) => x.key === editKey) ?? null
  async function saveAnswer() {
    if (!q) return
    let value: unknown = draft.trim()
    if (q.kind === "upgrades") {
      const existing = Array.isArray((intake?.answers?.upgrades as DeskAnswer | undefined)?.value) ? ((intake!.answers.upgrades as DeskAnswer).value as unknown[]) : []
      value = [...existing, { what: upg.what.trim(), when: upg.when.trim() || null, cost: upg.cost.trim() || null }]
    } else if (q.kind === "delivery") {
      value = { format: deliv.format || null, channel: deliv.channel || null }
    } else if (q.kind === "year" && draft.trim() !== "not_sure") {
      value = Number(draft.trim())
    }
    setBusy(true)
    const r = await editSellerIntakeAnswers({ appointmentId, answers: { [q.key]: value } })
    setBusy(false)
    if (!r.success) { toast.error(r.error ?? "That answer was not saved."); return }
    if (!r.recorded?.length) { toast.error("That answer could not be read — nothing was saved. Check the format and try again."); return }
    toast.success("Saved as your entry on the seller's behalf.")
    setEditKey(""); setDraft(""); setUpg({ what: "", when: "", cost: "" }); setDeliv({ format: "", channel: "" })
    void load()
  }
  async function freshLink() {
    setBusy(true)
    const r = await issueSellerIntakeLink({ appointmentId })
    setBusy(false)
    if (!r.success || !r.link) { toast.error(r.error ?? "No new link was made."); return }
    setLink(r.link)
    toast.success("New link made — the old one no longer works.")
  }

  return (
    <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-2">
      <p className="text-xs font-semibold text-indigo-900">What the seller told us</p>
      {state === "loading" && <p className="text-[11px] text-muted-foreground flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" />Loading the seller&apos;s answers…</p>}
      {state === "refused" && <p className="text-[11px] text-red-700" role="alert">{refusal}</p>}
      {state === "ready" && !intake && <p className="text-[11px] text-muted-foreground">No questions have been sent to this seller yet. They are asked when the appointment is booked.</p>}
      {state === "ready" && intake && (
        <>
          <p className="text-[11px] text-muted-foreground">Status: {INTAKE_STATUS_WORDS[intake.status] ?? intake.status}</p>
          <ul className="text-[11px] space-y-1.5">
            {questions.map((qq) => {
              const a = intake.answers[qq.key] as DeskAnswer | undefined
              if (!a) return <li key={qq.key} className="text-muted-foreground">{qq.ask} — <em>not answered</em></li>
              const theirs = a.said_by === "seller"
              return (
                <li key={qq.key}>
                  <span className="text-muted-foreground">{qq.ask}</span>
                  <br />
                  <span className={theirs ? "" : "italic"}>{theirs ? <>&ldquo;{deskAnswerText(qq, a.value)}&rdquo;</> : deskAnswerText(qq, a.value)}</span>
                  <span className={cn("ml-1 rounded px-1 text-[10px]", theirs ? "bg-emerald-50 text-emerald-800" : "bg-amber-50 text-amber-800")}>
                    {theirs ? "Seller's own answer" : "Entered by your team — not the seller's own words"}
                  </span>
                  <span className="block text-[10px] text-muted-foreground">Source: {intake.sources[qq.key]}</span>
                </li>
              )
            })}
          </ul>
          {intake.status !== "closed" && (
            <div className="space-y-1.5 border-t border-indigo-50 pt-2 text-[11px]">
              <p className="font-semibold">Add or correct an answer the seller gave you</p>
              <p className="text-muted-foreground">It is saved as your entry and shown that way; the seller&apos;s own earlier answer is kept.</p>
              <select className="w-full border rounded px-2 py-1" value={editKey} onChange={(ev) => setEditKey(ev.target.value)} aria-label="Question">
                <option value="">Choose a question…</option>
                {questions.map((qq) => <option key={qq.key} value={qq.key}>{qq.ask}</option>)}
              </select>
              {q?.kind === "upgrades" && (
                <div className="grid grid-cols-3 gap-1">
                  <input className="border rounded px-2 py-1" placeholder="What was updated" value={upg.what} onChange={(ev) => setUpg({ ...upg, what: ev.target.value })} />
                  <input className="border rounded px-2 py-1" placeholder="Roughly when" value={upg.when} onChange={(ev) => setUpg({ ...upg, when: ev.target.value })} />
                  <input className="border rounded px-2 py-1" placeholder="Rough cost (optional)" value={upg.cost} onChange={(ev) => setUpg({ ...upg, cost: ev.target.value })} />
                </div>
              )}
              {q?.kind === "delivery" && (
                <div className="grid grid-cols-2 gap-1">
                  <select className="border rounded px-2 py-1" value={deliv.format} onChange={(ev) => setDeliv({ ...deliv, format: ev.target.value })} aria-label="Format">
                    <option value="">Videos or print?</option>
                    {["video", "print", "both"].map((f) => <option key={f} value={f}>{DESK_CHOICE_WORDS[f]}</option>)}
                  </select>
                  <select className="border rounded px-2 py-1" value={deliv.channel} onChange={(ev) => setDeliv({ ...deliv, channel: ev.target.value })} aria-label="Channel">
                    <option value="">Which channel?</option>
                    {["email", "text", "mail", "in_person"].map((c) => <option key={c} value={c}>{DESK_CHOICE_WORDS[c]}</option>)}
                  </select>
                </div>
              )}
              {q?.kind === "choice" && (
                <select className="w-full border rounded px-2 py-1" value={draft} onChange={(ev) => setDraft(ev.target.value)} aria-label="Answer">
                  <option value="">Choose…</option>
                  {(q.choices ?? []).map((c) => <option key={c} value={c}>{DESK_CHOICE_WORDS[c] ?? c}</option>)}
                </select>
              )}
              {(q?.kind === "text" || q?.kind === "year") && (
                <input className="w-full border rounded px-2 py-1" placeholder={q.kind === "year" ? "Year, e.g. 2015 (or not_sure)" : "What the seller told you"} value={draft} onChange={(ev) => setDraft(ev.target.value)} />
              )}
              {q && <Button type="button" size="sm" disabled={busy} onClick={saveAnswer}>{busy ? "Saving…" : "Save as my entry"}</Button>}
            </div>
          )}
          {intake.status !== "closed" && (
            <div className="border-t border-indigo-50 pt-2 text-[11px] space-y-1">
              <Button type="button" variant="outline" size="sm" disabled={busy} onClick={freshLink}>Make a fresh link for the seller</Button>
              {link && <p className="break-all">New link — copy it to the seller (nothing was sent; the old link no longer works): <a className="underline" href={link}>{link}</a></p>}
            </div>
          )}
        </>
      )}
    </div>
  )
}
