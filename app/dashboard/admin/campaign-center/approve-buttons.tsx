"use client"
import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import type { CampaignChannel, CampaignRefusal } from "@/lib/kernel/campaign-center"
import { approveCampaignItemAction, approveCampaignPlayAction } from "./actions"

export function ApproveItemButton({ channel, id }: { channel: CampaignChannel; id: string }) {
  const [pending, start] = useTransition()
  const [note, setNote] = useState<string | null>(null)
  const [done, setDone] = useState(false)
  if (done) return <span className="text-xs text-muted-foreground">Approved ✓</span>
  return (
    <div className="flex items-center gap-2">
      {note && <span className="text-xs text-amber-700 max-w-[16rem] text-right">{note}</span>}
      <Button size="sm" variant="outline" disabled={pending}
        onClick={() => start(async () => { const r = await approveCampaignItemAction(channel, id); if (r.ok) setDone(true); else setNote(r.note ?? "Couldn't approve.") })}>
        {pending ? "…" : "Approve"}
      </Button>
    </div>
  )
}

/** The play's items that were not approved, each with the reason its own decision gave (lane YM — never a bare count). */
function PlayRefusals({ refusals }: { refusals: CampaignRefusal[] }) {
  if (!refusals.length) return null
  return (
    <ul className="mt-1 space-y-0.5 text-xs text-amber-700" data-play-refusals>
      {refusals.map((r) => (
        <li key={`${r.channel}:${r.id}`}><span className="font-medium">{r.title || r.channel}</span> — {r.reason}</li>
      ))}
    </ul>
  )
}

export function ApprovePlayButton({ play }: { play: string }) {
  const [pending, start] = useTransition()
  const [result, setResult] = useState<{ approved: number; needsAttention: number; refused?: string; refusals?: CampaignRefusal[] } | null>(null)
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-2">
        {result?.refused && <span className="text-xs text-amber-700 max-w-[16rem] text-right">{result.refused}</span>}
        <Button size="sm" variant="default" disabled={pending}
          onClick={() => start(async () => setResult(await approveCampaignPlayAction(play)))}>
          {pending ? "Approving…" : result && !result.refused ? `Approved ${result.approved}${result.needsAttention ? ` · ${result.needsAttention} need a step` : ""}` : `Approve all · ${play}`}
        </Button>
      </div>
      {result && !result.refused && result.refusals ? <PlayRefusals refusals={result.refusals} /> : null}
    </div>
  )
}
