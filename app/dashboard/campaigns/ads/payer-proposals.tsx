"use client"

// Proposals on ads THIS person pays for (OI-W160-12). Approve and Reject go through the one approval door
// (app/actions/command-center), which admits the payer and nobody else.
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { approveAgentAction, rejectAgentAction } from "@/app/actions/command-center"

export function PayerProposals({ rows, error }: { rows: Array<{ id: string; campaignName: string; change: string; why: string }>; error: string | null }) {
  const router = useRouter()
  const [said, setSaid] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState<string | null>(null)
  if (error) return <p className="text-sm text-amber-800">Changes waiting for your approval could not be read ({error}).</p>
  if (!rows.length) return null
  const decide = async (id: string, verdict: "approve" | "reject") => {
    setBusy(id)
    const door = verdict === "approve" ? approveAgentAction : rejectAgentAction
    const r = await door({ queue: "ads", actionId: id }).catch(() => ({ ok: false, error: "That did not go through — try again." }))
    setSaid((p) => ({ ...p, [id]: r.ok ? (verdict === "approve" ? "Approved." : "Rejected. Nothing changed.") : ((r as { error?: string }).error ?? "That was not applied.") }))
    setBusy(null)
    router.refresh()
  }
  return (
    <section aria-label="Changes waiting for you" className="rounded-md border p-4" data-ads-payer-proposals>
      <h2 className="font-semibold">Waiting for you — you pay for these ads</h2>
      {rows.map((p) => (
        <div key={p.id} className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0 text-sm">
            <p><span className="font-medium">{p.campaignName}</span>: {p.change}</p>
            {p.why && <p className="text-muted-foreground">{p.why}</p>}
            {said[p.id] && <p role="status">{said[p.id]}</p>}
          </div>
          <div className="flex gap-2">
            <Button size="sm" disabled={busy === p.id} onClick={() => void decide(p.id, "approve")}>Approve</Button>
            <Button size="sm" variant="outline" disabled={busy === p.id} onClick={() => void decide(p.id, "reject")}>Reject</Button>
          </div>
        </div>
      ))}
    </section>
  )
}
