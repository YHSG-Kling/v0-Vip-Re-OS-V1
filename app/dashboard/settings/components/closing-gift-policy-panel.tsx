"use client"

/**
 * app/dashboard/settings/components/closing-gift-policy-panel.tsx — THE CLOSING-GIFT POLICY (wave 157, lane 157N; D30).
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
 * One card, one call to action ("Save closing-gift policy"). The principal chooses:
 *   • Budgeted provider — the authorized gift vendor, the approved payment configuration, $ per gift, a period cap,
 *     who pays, and whether gifts within budget are ordered on standing approval or each one is reviewed (and by whom);
 *   • Manual reminder — one task for the deal's TC / agent when the final walkthrough is scheduled; nothing is bought;
 *   • Not configured — nothing is bought and no reminder is created (the onboarding item stays pending).
 * The card reads its own outcome: it loads the saved value, relays the server's refusal verbatim (another office, a seat
 * that may only recommend), and shows the new state only after the server confirms it. Review items awaiting approval
 * are listed with the proposed item and the exact amount.
 */

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Gift, AlertTriangle } from "lucide-react"
import { toast } from "sonner"
import {
  approveClosingGiftAction,
  declineClosingGiftAction,
  getClosingGiftPolicyAction,
  saveClosingGiftPolicyAction,
  type ClosingGiftPolicyView,
} from "@/app/actions/closing-gift-policy"

type Mode = "budgeted_provider" | "manual" | "not_configured"

export function ClosingGiftPolicyPanel() {
  const [view, setView] = useState<ClosingGiftPolicyView | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()
  const [mode, setMode] = useState<Mode>("not_configured")
  const [vendorId, setVendorId] = useState("")
  const [paymentSource, setPaymentSource] = useState("")
  const [perGift, setPerGift] = useState("")
  const [period, setPeriod] = useState<"month" | "quarter" | "year">("month")
  const [cap, setCap] = useState("")
  const [payor, setPayor] = useState<"" | "brokerage" | "team" | "agent">("")
  const [approvalMode, setApprovalMode] = useState<"standing_within_budget" | "review_each">("review_each")
  const [leadDays, setLeadDays] = useState("3")
  const [delegate, setDelegate] = useState(false)
  const [delegateTeams, setDelegateTeams] = useState(false)
  const [targetIdx, setTargetIdx] = useState(0)

  /** Fill the form from the entry of the scope being edited (the account, the seat's own office, or its own team). */
  function fill(v: ClosingGiftPolicyView, idx: number) {
    const t = v.editTargets[idx]
    const p = t?.level === "office" && t.id ? (v.policy.offices[t.id] ?? v.policy) : t?.level === "team" && t.id ? (v.policy.teams[t.id] ?? v.policy) : v.policy
    setMode(p.mode); setVendorId(p.providerVendorId ?? ""); setPaymentSource(p.paymentSource ?? "")
    setPerGift(p.perGiftUsd != null ? String(p.perGiftUsd) : ""); setPeriod(p.period); setCap(p.periodCapUsd != null ? String(p.periodCapUsd) : "")
    setPayor(p.payor ?? ""); setApprovalMode(p.approvalMode); setLeadDays(String(p.leadTimeDays))
  }

  function load() {
    getClosingGiftPolicyAction().then((r) => {
      if (!r.ok) { setLoadError(r.error); return }
      setLoadError(null)
      setView(r.view)
      setDelegate(r.view.policy.delegateToOffices); setDelegateTeams(r.view.policy.delegateToTeams)
      fill(r.view, targetIdx < r.view.editTargets.length ? targetIdx : 0)
    })
  }
  useEffect(load, [])

  function save() {
    startTransition(async () => {
      const t = view?.editTargets[targetIdx]
      if (!t) { toast.error("You cannot change the closing-gift policy from this seat."); return }
      const res = await saveClosingGiftPolicyAction({
        level: t.level, officeId: t.level === "office" ? t.id : null, teamId: t.level === "team" ? t.id : null, delegateToTeams: delegateTeams,
        mode, providerVendorId: vendorId || null, paymentSource: paymentSource || null,
        perGiftUsd: perGift ? Number(perGift) : null, period, periodCapUsd: cap ? Number(cap) : null,
        approvalMode, payor: payor || null, leadTimeDays: leadDays ? Number(leadDays) : 3, delegateToOffices: delegate,
      })
      if (!res.ok) { toast.error(res.error); return }
      toast.success(`Closing-gift policy saved${res.version != null ? ` (version ${res.version})` : ""}.`)
      load()
    })
  }

  function decide(giftId: string, approve: boolean) {
    startTransition(async () => {
      if (approve) {
        const res = await approveClosingGiftAction({ giftId })
        if (!res.ok) { toast.error(res.error); return }
        toast.success(res.detail)
      } else {
        const res = await declineClosingGiftAction({ giftId })
        if (!res.ok) { toast.error(res.error); return }
        toast.success("Declined — nothing was booked to the gift budget.")
      }
      load()
    })
  }

  const canEdit = !!view && view.editTargets.length > 0
  return (
    <Card id="closing-gift-policy" className="md:col-span-2">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Gift className="h-4 w-4" />
          Closing gift policy
          {view && (view.ready.ready ? <Badge variant="secondary">Set</Badge> : <Badge variant="outline">Setup pending</Badge>)}
        </CardTitle>
        <CardDescription>
          How closing gifts happen when a deal's final walkthrough is scheduled. Until you choose, no gift is bought and no
          reminder is created.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        {loadError && <p className="flex items-center gap-2 text-amber-700"><AlertTriangle className="h-4 w-4" />{loadError}</p>}
        {view && !view.ready.ready && view.ready.missing.length > 0 && <p className="text-muted-foreground">Still needed: {view.ready.missing.join(", ")}.</p>}
        {view && !canEdit && view.refusal && <p className="text-muted-foreground">{view.refusal}</p>}
        {view && (
          <fieldset disabled={!canEdit || isPending} className="space-y-3">
            {view.editTargets.length > 1 && (
              <div><Label>Policy you are setting</Label>
                <select className="w-full rounded border p-2" value={targetIdx} onChange={(e) => { const i = Number(e.target.value); setTargetIdx(i); fill(view, i) }}>
                  {view.editTargets.map((t, i) => <option key={`${t.level}:${t.id ?? ""}`} value={i}>{t.label}</option>)}
                </select></div>
            )}
            {view.editTargets.length === 1 && view.editTargets[0].level !== "principal" && <p className="text-muted-foreground">You are setting the policy for: <strong>{view.editTargets[0].label}</strong>.</p>}
            <div className="flex flex-wrap gap-4">
              {(["budgeted_provider", "manual", "not_configured"] as Mode[]).map((m) => (
                <label key={m} className="flex items-center gap-2">
                  <input type="radio" name="closing-gift-mode" checked={mode === m} onChange={() => setMode(m)} />
                  {m === "budgeted_provider" ? "Budgeted provider" : m === "manual" ? "Manual reminder at the walkthrough" : "Not configured"}
                </label>
              ))}
            </div>
            {mode === "budgeted_provider" && (
              <div className="grid gap-3 md:grid-cols-2">
                <div><Label>Authorized gift vendor</Label>
                  <select className="w-full rounded border p-2" value={vendorId} onChange={(e) => setVendorId(e.target.value)}>
                    <option value="">Choose a vendor…</option>
                    {view.vendors.filter((v) => v.is_active !== false).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
                  </select></div>
                <div><Label>Approved payment configuration</Label><Input value={paymentSource} onChange={(e) => setPaymentSource(e.target.value)} placeholder="e.g. brokerage card on file with the vendor" /></div>
                <div><Label>$ per gift</Label><Input type="number" min="1" value={perGift} onChange={(e) => setPerGift(e.target.value)} /></div>
                <div><Label>Spending cap</Label>
                  <div className="flex gap-2"><Input type="number" min="1" value={cap} onChange={(e) => setCap(e.target.value)} />
                    <select className="rounded border p-2" value={period} onChange={(e) => setPeriod(e.target.value as typeof period)}>
                      <option value="month">per month</option><option value="quarter">per quarter</option><option value="year">per year</option>
                    </select></div></div>
                <div><Label>Who pays</Label>
                  <select className="w-full rounded border p-2" value={payor} onChange={(e) => setPayor(e.target.value as typeof payor)}>
                    <option value="">Choose…</option><option value="brokerage">The brokerage</option><option value="team">The team</option><option value="agent">The deal's agent</option>
                  </select></div>
                <div><Label>Approval</Label>
                  <select className="w-full rounded border p-2" value={approvalMode} onChange={(e) => setApprovalMode(e.target.value as typeof approvalMode)}>
                    <option value="review_each">Review each gift before it is ordered</option>
                    <option value="standing_within_budget">Standing approval within the budget</option>
                  </select></div>
                <div><Label>Vendor lead time (days)</Label><Input type="number" min="0" max="60" value={leadDays} onChange={(e) => setLeadDays(e.target.value)} /></div>
                {view.mayEditPrincipal && view.offices.length > 0 && (
                  <label className="flex items-center gap-2"><input type="checkbox" checked={delegate} onChange={(e) => setDelegate(e.target.checked)} />Let each office manager set their own office's policy</label>
                )}
                {view.mayEditPrincipal && (
                  <label className="flex items-center gap-2"><input type="checkbox" checked={delegateTeams} onChange={(e) => setDelegateTeams(e.target.checked)} />Let each team lead set their own team's policy</label>
                )}
              </div>
            )}
            <Button onClick={save} disabled={!canEdit || isPending}>Save closing-gift policy</Button>
          </fieldset>
        )}
        {view && view.reviewItems.length > 0 && (
          <div className="space-y-2 border-t pt-3">
            <p className="font-medium">Review items</p>
            {view.reviewItems.map((g) => (
              <div key={g.id} className="flex flex-wrap items-center justify-between gap-2 rounded border p-2">
                <span>{g.status === "purchase_awaiting_approval" ? "Purchase over the caps" : (g.gift_name ?? "Closing gift")} — <strong>${Number((g.status === "purchase_awaiting_approval" ? g.actual_cost : g.estimated_cost) ?? 0).toFixed(2)}</strong> from {g.vendor_name ?? "the vendor"}</span>
                <span className="flex gap-2">
                  <Button size="sm" onClick={() => decide(g.id, true)} disabled={isPending}>Approve this amount</Button>
                  <Button size="sm" variant="outline" onClick={() => decide(g.id, false)} disabled={isPending}>Decline</Button>
                </span>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
