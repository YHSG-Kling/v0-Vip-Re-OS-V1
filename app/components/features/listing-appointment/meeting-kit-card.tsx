"use client"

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

import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Loader2, Printer, CheckCircle2, AlertTriangle, Download } from "lucide-react"
import { toast } from "sonner"
import { getMeetingKitAction, assembleMeetingKitAction, approveMeetingKitPieceAction, recordLeaveBehindHandoverAction, type MeetingKitPieceView } from "@/app/actions/meeting-kit-actions"

type Kit = Awaited<ReturnType<typeof getMeetingKitAction>>

const STATUS_STYLE: Record<string, string> = {
  ready: "text-emerald-700", approved: "text-emerald-800 font-semibold", delivered: "text-emerald-900 font-semibold", stale: "text-amber-700", missing: "text-red-700", cannot_prepare: "text-red-700",
}
const STATUS_LABEL: Record<string, string> = { ready: "Ready to review", approved: "Approved", delivered: "Approved · handed over", stale: "Out of date", missing: "Missing", cannot_prepare: "Cannot prepare" }
const PREPARED_LABEL: Record<string, string> = {
  manager: "prepared automatically by the listing concierge — your approval is still needed",
  delegate: "prepared by office staff on your behalf — you approve it",
}

export function MeetingKitCard({ runId }: { runId: string }) {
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
