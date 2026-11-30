"use client"

/**
 * <MeetingKitCard> — THE ONE PRINT VIEW of the agent's pre-listing meeting kit, on the appointment desk (the Listing
 * Appointment Co-Pilot). Wave 157, lane 157M.2.
 *
 * Shows, from the STORED files (app/actions/meeting-kit-actions.ts getMeetingKitAction → lib/listing-presentation/meeting-kit.ts
 * readMeetingKit): each piece's state (ready / approved / stale / missing / cannot prepare) and why, its page count, whether it is
 * print-ready (fonts embedded) or a screen edition, and the readiness checkpoint (the business day before the meeting). Open /
 * download go through the session-gated document door; Approve binds to the checksum of the file on record. Assemble lays the
 * kit out from what the appointment's run stored — it buys nothing and sends nothing.
 */

import { useCallback, useEffect, useState } from "react"
import { Button } from "@/components/ui/button"
import { Loader2, Printer, CheckCircle2, AlertTriangle, Download } from "lucide-react"
import { toast } from "sonner"
import { getMeetingKitAction, assembleMeetingKitAction, approveMeetingKitPieceAction, type MeetingKitPieceView } from "@/app/actions/meeting-kit-actions"

type Kit = Awaited<ReturnType<typeof getMeetingKitAction>>

const STATUS_STYLE: Record<string, string> = {
  ready: "text-emerald-700", approved: "text-emerald-800 font-semibold", stale: "text-amber-700", missing: "text-red-700", cannot_prepare: "text-red-700",
}
const STATUS_LABEL: Record<string, string> = { ready: "Ready to review", approved: "Approved", stale: "Out of date", missing: "Missing", cannot_prepare: "Cannot prepare" }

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
          Ready by {checkpointLabel} ({kit.zoneSource === "booking" ? kit.zone : "UTC — the booking carries no time zone"}){kit.checkpointPassed && !kit.complete ? " — the checkpoint has passed; you were notified." : ""}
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
              {p.pageCount ? `${p.pageCount} page${p.pageCount === 1 ? "" : "s"} · ${p.printReady ? "print-ready (fonts embedded)" : "screen edition (fonts not embedded)"} · ` : ""}{p.reason}
              {p.preparedByOther ? " · prepared by office staff on your behalf" : ""}
            </p>
            {p.missingFields.length > 0 && <p className="text-amber-700">Not on file: {p.missingFields.join("; ")}</p>}
            {p.openHref && (
              <div className="flex gap-3 pt-0.5">
                <a href={p.openHref} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline flex items-center gap-1"><Download className="h-3 w-3" /> Open / print</a>
                {p.status === "ready" && <button type="button" disabled={busy === p.piece} onClick={() => approve(p)} className="text-indigo-700 hover:underline disabled:opacity-50">{busy === p.piece ? "Approving…" : "Approve this file"}</button>}
              </div>
            )}
          </li>
        ))}
      </ul>
      {kit.printPack && kit.printPack.openHref && (
        <p className="text-[11px]"><a href={kit.printPack.openHref} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">Open the merged print pack ({kit.printPack.pageCount} pages)</a> — the separate files above stay available.</p>
      )}
      <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <input type="checkbox" checked={includePricing} onChange={(e) => setIncludePricing(e.target.checked)} />
        Include the approved presentation&apos;s pricing pages in the seller&apos;s leave-behind (off: the booklet carries no private pricing)
      </label>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => assemble(false)}>{busy === "assemble" ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Assemble / refresh kit</Button>
        <Button size="sm" variant="outline" disabled={!!busy} onClick={() => assemble(true)}>{busy === "pack" ? <Loader2 className="h-3 w-3 animate-spin" /> : null} Also make a merged print pack</Button>
      </div>
    </div>
  )
}
