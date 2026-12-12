"use client"

// WHAT IS OWED, WHO MUST PAY, AND THE STATUS (wave 157, lane 157F; owner ruling D15). One card for the brokerage's payouts page, the
// team page and the agent page — the server action scopes the rows to the session: the brokerage sees its own accounting, a team lead
// their team's obligations and payments, an agent their own lines. Payments here are ATTESTED external payments (ACH, check, payroll,
// wire) — the platform did not move the money and never says it did.

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  getCommissionSettlementViewAction,
  recordCommissionSettlementPaymentAction,
  reverseCommissionSettlementPaymentAction,
  confirmCommissionSettlementPaymentAction,
} from "@/app/actions/commission-policy/payout-topology"
import { SETTLEMENT_PAYMENT_METHODS } from "@/lib/commission/payout-topology"

type View = Extract<Awaited<ReturnType<typeof getCommissionSettlementViewAction>>, { success: true }>
const usd = (c: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(c / 100)
const METHOD_WORDS: Record<(typeof SETTLEMENT_PAYMENT_METHODS)[number], string> = { ach: "ACH", check: "Check", payroll: "Payroll", wire: "Wire", other: "Other" }
const STATUS_WORDS: Record<string, string> = {
  paid: "Paid", unpaid: "Not paid yet", partially_paid: "Partly paid", with_team_agent_unpaid: "Team received it — agent not paid yet",
  held_for_review: "Owed — awaiting finance review",
}

export function SettlementResponsibilityCard({ title = "Commission settlement — who pays whom" }: { title?: string }) {
  const [view, setView] = useState<View | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [form, setForm] = useState<{ tx: string; edge: string; amount: string; method: string; paidOn: string; reference: string; proof: string } | null>(null)
  const [pending, startTransition] = useTransition()
  const [page, setPage] = useState(0)

  const load = (p: number = page) => startTransition(async () => {
    const r = await getCommissionSettlementViewAction({ page: p })
    if (!r.success) { setMessage(r.error); return }
    setView(r)
  })
  useEffect(() => load(0), [])

  const submit = () => form && startTransition(async () => {
    const r = await recordCommissionSettlementPaymentAction({
      transactionId: form.tx, edgeKey: form.edge, amountCents: Math.round(Number(form.amount) * 100), method: form.method,
      paidOn: form.paidOn, reference: form.reference || null, proofUrl: form.proof || null,
    })
    setMessage(r.success ? (r.replayed ? "Already recorded — nothing new was added." : "Payment recorded.") : r.error)
    if (r.success) { setForm(null); load() }
  })
  const reverse = (tx: string, id: string) => startTransition(async () => {
    const reason = window.prompt("Why is this payment reversed? (returned ACH, voided check…)") ?? ""
    const r = await reverseCommissionSettlementPaymentAction({ transactionId: tx, paymentId: id, reason })
    setMessage(r.success ? ["Reversed — the amount reads owed again.", ...r.findings].join(" ") : r.error)
    if (r.success) load()
  })
  const confirm = (tx: string, id: string) => startTransition(async () => {
    const r = await confirmCommissionSettlementPaymentAction({ transactionId: tx, paymentId: id })
    setMessage(r.success ? "Thanks — receipt confirmed." : r.error)
    if (r.success) load()
  })

  if (view && view.total === 0) return null
  const first = view ? view.page * view.pageSize + 1 : 0
  const last = view ? Math.min(view.total, (view.page + 1) * view.pageSize) : 0
  const go = (p: number) => { setPage(p); load(p) }
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>
          What each closing owes, who must send it, and whether it has been sent. Payments are recorded as made outside the platform (ACH, check, payroll, wire).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {!view ? <p className="text-muted-foreground">Loading…</p> : null}
        {view ? (
          <div className="flex items-center gap-2 text-muted-foreground">
            <span>Showing closings {first}–{last} of {view.total}</span>
            <Button size="sm" variant="ghost" disabled={pending || view.page === 0} onClick={() => go(view.page - 1)}>Previous</Button>
            <Button size="sm" variant="ghost" disabled={pending || last >= view.total} onClick={() => go(view.page + 1)}>Next</Button>
          </div>
        ) : null}
        {(view?.rows ?? []).map((row) => (
          <div key={row.transactionId} className="rounded-md border p-3 space-y-2">
            <p className="font-medium">{row.propertyAddress ?? "Closing"}</p>
            {row.findings.map((f) => <p key={f} className="text-amber-700">{f}</p>)}
            {/* Small screens: one stacked entry per obligation. Wider screens: the table (in a scroll container). */}
            <ul className="divide-y md:hidden">
              {row.obligations.map((o) => (
                <li key={o.key} className="py-2 space-y-0.5">
                  <div className="flex items-baseline justify-between gap-3"><span className="font-medium">{o.payee}</span><span>{usd(o.amountCents)}</span></div>
                  <div className="text-muted-foreground">Paid by {o.payer}</div>
                  <div className="text-muted-foreground">1099 (brokerage record): {o.taxRecord}</div>
                  <Badge variant={o.status === "paid" ? "default" : "secondary"}>{STATUS_WORDS[o.status] ?? o.status}</Badge>
                </li>
              ))}
            </ul>
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full">
                <thead><tr className="text-left text-muted-foreground"><th>Owed to</th><th className="text-right">Amount</th><th>Paid by</th><th>Who issues the 1099 (brokerage record)</th><th>Status</th></tr></thead>
                <tbody>
                  {row.obligations.map((o) => (
                    <tr key={o.key}><td>{o.payee}</td><td className="text-right">{usd(o.amountCents)}</td><td>{o.payer}</td><td>{o.taxRecord}</td><td><Badge variant={o.status === "paid" ? "default" : "secondary"}>{STATUS_WORDS[o.status] ?? o.status}</Badge></td></tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="space-y-1">
              {row.edges.filter((e) => e.leg !== "settlement_to_brokerage").map((e) => (
                <div key={e.key} className="flex flex-wrap items-center gap-2">
                  <span>{e.payer} → {e.payee}: {usd(e.amountCents)} ({usd(e.outstandingCents)} still to send{e.heldCents > 0 && e.outstandingCents > 0 ? `; ${usd(Math.min(e.heldCents, e.outstandingCents))} of it awaits finance review and cannot be recorded yet` : ""})</span>
                  {e.viewerMayRecord ? (
                    <Button size="sm" variant="outline" disabled={pending} onClick={() => setForm({ tx: row.transactionId, edge: e.key, amount: (e.payableCents / 100).toFixed(2), method: "ach", paidOn: new Date().toISOString().slice(0, 10), reference: "", proof: "" })}>Record payment</Button>
                  ) : null}
                </div>
              ))}
            </div>
            {row.payments.length > 0 ? (
              <ul className="text-muted-foreground">
                {row.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-2">
                    {p.entryType === "reversal" ? "Reversal" : "Payment"} {usd(p.amountCents)} by {p.method ?? "—"} on {p.paidOn ?? "—"}{p.reference ? ` (ref ${p.reference})` : ""} — {p.reversed ? "reversed" : p.verificationStatus === "payee_confirmed" ? "receipt confirmed" : "attested by the payer"}
                    {p.entryType === "payment" && !p.reversed && view?.role !== "agent" ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => reverse(row.transactionId, p.id)}>Reverse</Button> : null}
                    {p.entryType === "payment" && !p.reversed && p.verificationStatus !== "payee_confirmed" ? <Button size="sm" variant="ghost" disabled={pending} onClick={() => confirm(row.transactionId, p.id)}>I received this</Button> : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ))}
        {form ? (
          <div className="rounded-md border p-3 space-y-2">
            <p className="font-medium">Record a payment made outside the platform</p>
            <div className="grid grid-cols-2 gap-2">
              <label>Amount ($)<input className="w-full rounded-md border px-2 py-1" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></label>
              <label>Method<select className="w-full rounded-md border px-2 py-1" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value })}>
                {SETTLEMENT_PAYMENT_METHODS.map((m) => <option key={m} value={m}>{METHOD_WORDS[m]}</option>)}
              </select></label>
              <label>Sent on<input type="date" className="w-full rounded-md border px-2 py-1" value={form.paidOn} onChange={(e) => setForm({ ...form, paidOn: e.target.value })} /></label>
              <label>Reference (check no., ACH trace)<input className="w-full rounded-md border px-2 py-1" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} /></label>
              <label className="col-span-2">Proof (link to the remittance / check image)<input className="w-full rounded-md border px-2 py-1" value={form.proof} onChange={(e) => setForm({ ...form, proof: e.target.value })} /></label>
            </div>
            <div className="flex gap-2"><Button size="sm" disabled={pending} onClick={submit}>Record payment</Button><Button size="sm" variant="ghost" onClick={() => setForm(null)}>Cancel</Button></div>
          </div>
        ) : null}
        {message ? <p className="text-muted-foreground">{message}</p> : null}
      </CardContent>
    </Card>
  )
}
