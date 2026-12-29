"use client"

// CLOSED DEALS IN PAYOUT REVIEW (wave 159, lane Y3 — owner addendum 2026-12-09 §2A, G159-N08 / N09). The finance admins'
// queue of closed deals whose commission the books cannot account for ("CLOSED — PAYOUT REVIEW"): each deal's findings in
// words, its resolution deadline and task, and — only where the deal's one problem is a zero commission — the attestation
// form: the deal's APPROVED documents as evidence and a written statement. No amount is shown: the exception is about a
// commission the record does not hold. The server decides everything (app/actions/financial-kernel.ts
// getCommissionExceptionAction / attestZeroFeeCloseAction): who may see the queue (the finance tier, from the session), who
// may attest (never the compliance officer, never an agent on the deal) — this card lists, asks, and shows the refusal it gets.

import { useEffect, useState, useTransition } from "react"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { AlertTriangle, Loader2 } from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import { attestZeroFeeCloseAction, getCommissionExceptionAction } from "@/app/actions/financial-kernel"

type QueueResult = Awaited<ReturnType<typeof getCommissionExceptionAction>>
type OpenException = Extract<QueueResult, { exceptions: unknown }>["exceptions"][number]

const STATEMENT_MIN = 20
const day = (ymd: string | null) => (ymd ? new Date(`${ymd}T00:00:00`).toLocaleDateString("en-US") : "—")

/** `financeAdmin` is the page's SESSION answer (isBrokerageFinanceAdmin). Outside the finance tier nothing renders; the server
 *  action refuses the queue to any other seat regardless. */
export function CommissionExceptionQueue({ financeAdmin }: { financeAdmin: boolean }) {
  if (!financeAdmin) return null
  return <ExceptionQueueCard />
}

function ExceptionQueueCard() {
  const [items, setItems] = useState<OpenException[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [chosen, setChosen] = useState<Record<string, string[]>>({})
  const [statements, setStatements] = useState<Record<string, string>>({})
  const [refusals, setRefusals] = useState<Record<string, string>>({})
  const [isPending, startTransition] = useTransition()
  const { toast } = useToast()

  function load() {
    startTransition(async () => {
      const r = await getCommissionExceptionAction()
      if (!r.success) { setError(r.error); setItems([]); return }
      if (!("exceptions" in r)) { setError("The payout review queue could not be read."); setItems([]); return }
      setError(null)
      setItems(r.exceptions ?? [])
    })
  }
  useEffect(load, [])

  function toggle(transactionId: string, documentId: string, on: boolean) {
    setChosen((m) => {
      const cur = m[transactionId] ?? []
      return { ...m, [transactionId]: on ? [...cur.filter((id) => id !== documentId), documentId] : cur.filter((id) => id !== documentId) }
    })
  }

  function attest(x: OpenException) {
    const evidence = (chosen[x.transactionId] ?? []).map((id) => ({ kind: "transaction_document", id }))
    startTransition(async () => {
      const r = await attestZeroFeeCloseAction({ transactionId: x.transactionId, evidence, statement: statements[x.transactionId] ?? "" })
      // The server's refusal is shown as it was given (self-approval, compliance officer, evidence, statement).
      if (!r.success) { setRefusals((m) => ({ ...m, [x.transactionId]: r.error })); return }
      setRefusals((m) => { const n = { ...m }; delete n[x.transactionId]; return n })
      toast({ title: "Zero commission attested", description: r.label })
      load()
    })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><AlertTriangle className="h-5 w-5 text-amber-600" /> Closed deals in payout review</CardTitle>
        <CardDescription>Deals that closed without a commission the books can account for. No payout moves on them until finance resolves what is listed.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {items == null && isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {error ? <p className="text-destructive">{error}</p> : null}
        {items && items.length === 0 && !error ? <p className="text-muted-foreground">No closed deal is waiting on a commission review.</p> : null}
        {(items ?? []).map((x) => {
          const picked = chosen[x.transactionId] ?? []
          const statement = statements[x.transactionId] ?? ""
          return (
            <div key={x.transactionId} className="space-y-2 rounded-md border p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">
                  {x.where}
                  <span className="ml-2 text-xs text-muted-foreground">{x.label}{x.payoutsFrozen ? " · payouts held" : ""}</span>
                </p>
                <span className="text-xs text-muted-foreground">
                  Resolve by {day(x.deadline)} · {x.taskId
                    ? <Link href={`/dashboard/transactions/${x.transactionId}?tab=tasks`} className="underline">open the task</Link>
                    : <Link href={`/dashboard/transactions/${x.transactionId}`} className="underline">open the deal</Link>}
                </span>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                {x.findings.map((f, i) => <li key={i}>{f}</li>)}
              </ul>
              {x.attestable ? (
                <div className="space-y-2 rounded-md bg-muted/40 p-2">
                  <p className="text-xs">If this deal genuinely closed with no commission, attest it against the signed agreement, concession or waiver on file. An agent on the deal cannot attest it.</p>
                  {x.documents.length === 0 ? (
                    <p className="text-xs text-muted-foreground">No approved document is on this deal yet. Upload the signed waiver or agreement and have it approved first.</p>
                  ) : (
                    <div className="space-y-1">
                      {x.documents.map((d) => (
                        <label key={d.id} className="flex items-center gap-2 text-xs">
                          <input type="checkbox" checked={picked.includes(d.id)} onChange={(e) => toggle(x.transactionId, d.id, e.target.checked)} />
                          {d.label}
                        </label>
                      ))}
                    </div>
                  )}
                  <Textarea
                    rows={2}
                    placeholder={`Why did this deal close with no commission? (at least ${STATEMENT_MIN} characters)`}
                    value={statement}
                    onChange={(e) => setStatements((m) => ({ ...m, [x.transactionId]: e.target.value }))}
                  />
                  {refusals[x.transactionId] ? <p className="text-xs text-destructive">{refusals[x.transactionId]}</p> : null}
                  <Button size="sm" onClick={() => attest(x)} disabled={isPending || picked.length === 0 || statement.trim().length < STATEMENT_MIN}>
                    Attest zero commission
                  </Button>
                </div>
              ) : null}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}
