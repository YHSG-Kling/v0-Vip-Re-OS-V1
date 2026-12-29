"use client"

/**
 * EXECUTED PACKETS ON THE COMPLIANCE QUEUE (wave 156, lane 156B round 2). The listing agreements and executed offers waiting for a
 * reviewer or for a repair, read through listRepresentationReviewQueueAction (scoped server-side). Each opens the full review in
 * place (representation-review-panel.tsx). An empty queue and a failed load read differently — a failed load is never "nothing to do".
 */

import { useEffect, useState } from "react"
import Link from "next/link"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { listRepresentationReviewQueueAction, getPacketAutoPassAction, setPacketAutoPassAction } from "@/app/actions/compliance/representation-review"
import { RepresentationReviewPanel } from "./representation-review-panel"

type Q = Awaited<ReturnType<typeof listRepresentationReviewQueueAction>>
const STATE_LABEL: Record<string, string> = { awaiting_review: "waiting for a reviewer", blocked: "on hold — repair needed", revoked: "approval revoked — repair needed" }

export function RepresentationReviewQueue() {
  const [q, setQ] = useState<Q | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  useEffect(() => { listRepresentationReviewQueueAction().then(setQ).catch(() => setQ({ success: false, error: "The review queue could not be loaded, so this is not an empty queue.", items: [] })) }, [])
  if (!q) return <p className="text-sm text-muted-foreground">Loading executed packets…</p>
  if (!q.success) return <p className="text-sm text-red-700">{q.error}</p>
  if (q.items.length === 0) return <><AutoPassSwitch /><p className="text-sm text-muted-foreground py-4 text-center">No executed listing agreements or offers are waiting for review or repair.</p></>
  return (
    <>
    <AutoPassSwitch />
    <ul className="divide-y">
      {q.items.map((it) => {
        const key = `${it.record}:${it.subjectId}`
        return (
          <li key={key} className="py-3">
            <div className="flex items-start gap-3">
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <p className="text-sm font-medium truncate">{it.record === "listing_agreement" ? "Listing agreement" : "Executed offer"} — {it.title}</p>
                  <Badge variant="outline">{STATE_LABEL[it.state] ?? it.state}</Badge>
                </div>
                {it.blockers.slice(0, 3).map((b, i) => <p key={i} className="text-xs text-muted-foreground mt-1">{b}</p>)}
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                <Button size="sm" variant="outline" onClick={() => setOpen(open === key ? null : key)}>{open === key ? "Close" : "Open review"}</Button>
                <Link href={`/dashboard/compliance/queue/review/${it.record}/${it.subjectId}`} className="text-xs text-blue-600 hover:underline">Full page →</Link>
              </div>
            </div>
            {open === key && <div className="mt-3"><RepresentationReviewPanel record={it.record} subjectId={it.subjectId} /></div>}
          </li>
        )
      })}
    </ul>
    </>
  )
}

/** wave 157 (157O.2): the tenant's auto-pass switch — shown to every reviewer seat, changeable only where the server says so. */
function AutoPassSwitch() {
  const [s, setS] = useState<Awaited<ReturnType<typeof getPacketAutoPassAction>> | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => { getPacketAutoPassAction().then(setS).catch(() => setS({ ok: false, error: "The auto-pass setting could not be loaded." })) }, [])
  if (!s) return null
  if (!s.ok) return <p className="text-xs text-muted-foreground pb-2">{s.error}</p>
  const flip = async () => {
    const r = await setPacketAutoPassAction({ enabled: !s.enabled })
    if (r.ok) { setS({ ...s, enabled: r.enabled }); setMsg(null) } else setMsg(r.error)
  }
  return (
    <div className="flex items-center gap-2 pb-2 text-xs text-muted-foreground">
      <span>Packets whose every compared term agrees {s.enabled ? "pass automatically" : "wait for a reviewer"}.</span>
      {s.mayChange && <Button size="sm" variant="outline" onClick={flip}>{s.enabled ? "Turn off auto-pass" : "Turn on auto-pass"}</Button>}
      {msg && <span className="text-red-700">{msg}</span>}
    </div>
  )
}
