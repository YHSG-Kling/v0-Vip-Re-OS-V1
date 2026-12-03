"use client"

// WHO SENDS THE COMMISSION MONEY (wave 157, lane 157F; owner ruling D15). The tenant setting in plain language — the brokerage pays
// every agent directly, or the brokerage pays each team and the team pays its own agents — with per-team arrangements (optionally only
// named agents team-paid) effective from a date. Executed team agreements override this; a team without an executed agreement in
// force is paid around (the brokerage pays its agents directly). The rule lives in lib/commission/payout-topology.ts.

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import { getCommissionPaymentTopologyAction, setCommissionPaymentTopologyAction, setCommissionTaxResponsibilityAction } from "@/app/actions/commission-policy/payout-topology"

type Loaded = Extract<Awaited<ReturnType<typeof getCommissionPaymentTopologyAction>>, { success: true }>

export function PayoutTopologyCard() {
  const [data, setData] = useState<Loaded | null>(null)
  const [topology, setTopology] = useState("brokerage_direct_to_team_and_agents")
  const [teamId, setTeamId] = useState("")
  const [agentIds, setAgentIds] = useState("")
  const [agreementId, setAgreementId] = useState("")
  const [effectiveFrom, setEffectiveFrom] = useState("")
  const [message, setMessage] = useState<string | null>(null)
  const [taxTeam, setTaxTeam] = useState("")
  const [taxValue, setTaxValue] = useState("not_recorded")
  const [taxFrom, setTaxFrom] = useState("")
  const [pending, startTransition] = useTransition()

  const load = () => startTransition(async () => {
    const r = await getCommissionPaymentTopologyAction()
    if (!r.success) { setMessage(r.error); return }
    setData(r)
    setTopology(r.current.topology)
  })
  useEffect(load, [])

  const save = () => startTransition(async () => {
    const ids = agentIds.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean)
    const r = await setCommissionPaymentTopologyAction({
      topology, effectiveFrom: effectiveFrom || null, teamId: teamId || null,
      teamPaidAgentIds: teamId && ids.length ? ids : null, agreementSignatureId: teamId && agreementId ? agreementId : null,
    })
    setMessage(r.success ? (r.policyVersionRecorded ? "Saved." : "Saved; the policy history entry was not recorded.") : r.error)
    if (r.success) load()
  })

  const saveTax = () => startTransition(async () => {
    const r = await setCommissionTaxResponsibilityAction({ teamId: taxTeam, value: taxValue, effectiveFrom: taxFrom || null })
    setMessage(r.success ? "Saved the 1099 record." : r.error)
    if (r.success) load()
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle>Who pays commissions</CardTitle>
        <CardDescription>
          {data ? <>Now: {data.current.label}{data.current.source === "platform_default" ? " (the default — not changed here yet)" : data.current.effectiveFrom ? ` (since ${data.current.effectiveFrom})` : ""}.</> : "Loading…"}
          {" "}What each person is owed is the same either way; only who sends the money changes. A signed team agreement that says who pays always wins, and a team without a signed agreement in force is never put in the middle — {data?.payerNoun ?? "your account"} pays its agents directly.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {(data?.findings ?? []).map((f) => <p key={f} className="text-amber-700">{f}</p>)}
        {data && data.teamOverrides.length > 0 ? (
          <ul className="list-disc pl-5 text-muted-foreground">
            {data.teamOverrides.map((o, i) => (
              <li key={`${o.teamId}-${o.effectiveFrom}-${i}`}>
                {o.teamName ?? "A team"} from {o.effectiveFrom}: {o.label}{o.teamPaidAgentIds ? ` — only ${o.teamPaidAgentIds.length} named agent(s) are paid by the team` : ""}
              </li>
            ))}
          </ul>
        ) : null}
        {data?.canEdit ? (
          <>
            <div className="space-y-1">
              <Label>Arrangement</Label>
              <select className="w-full rounded-md border px-2 py-1" value={topology} onChange={(e) => setTopology(e.target.value)}>
                {(data?.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
            </div>
            <div className="space-y-1">
              <Label>For</Label>
              <select className="w-full rounded-md border px-2 py-1" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                <option value="">The whole brokerage</option>
                {(data?.teams ?? []).map((t) => <option key={t.id} value={t.id}>{t.name ?? "Unnamed team"} only</option>)}
              </select>
            </div>
            {teamId ? (
              <>
                <div className="space-y-1">
                  <Label>Only these agents are paid by the team (agent ids, blank = every member)</Label>
                  <input className="w-full rounded-md border px-2 py-1" value={agentIds} onChange={(e) => setAgentIds(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label>Signed team agreement this rests on (optional)</Label>
                  <input className="w-full rounded-md border px-2 py-1" value={agreementId} onChange={(e) => setAgreementId(e.target.value)} />
                </div>
              </>
            ) : null}
            <div className="space-y-1">
              <Label>Starting (deals dated on or after; blank = today)</Label>
              <input type="date" className="w-full rounded-md border px-2 py-1" value={effectiveFrom} onChange={(e) => setEffectiveFrom(e.target.value)} />
            </div>
            <Button size="sm" disabled={pending} onClick={save}>Save who pays commissions</Button>
          </>
        ) : null}
        <div className="space-y-1 border-t pt-3">
          <Label>Who issues the 1099 for a team&apos;s commissions</Label>
          <p className="text-muted-foreground">{data?.taxNotice}</p>
          {(data?.taxRecords ?? []).length === 0 ? <p className="text-muted-foreground">Not recorded for any team.</p> : (
            <ul className="list-disc pl-5 text-muted-foreground">
              {(data?.taxRecords ?? []).map((t, i) => <li key={`${t.teamId}-${t.effectiveFrom}-${i}`}>{t.teamName ?? "A team"} from {t.effectiveFrom}: {t.label}</li>)}
            </ul>
          )}
          {data?.canEdit ? (
            <div className="grid grid-cols-3 gap-2">
              <select className="rounded-md border px-2 py-1" value={taxTeam} onChange={(e) => setTaxTeam(e.target.value)}>
                <option value="">Choose a team</option>
                {(data?.teams ?? []).map((t) => <option key={t.id} value={t.id}>{t.name ?? "Unnamed team"}</option>)}
              </select>
              <select className="rounded-md border px-2 py-1" value={taxValue} onChange={(e) => setTaxValue(e.target.value)}>
                {(data?.taxOptions ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
              </select>
              <input type="date" className="rounded-md border px-2 py-1" value={taxFrom} onChange={(e) => setTaxFrom(e.target.value)} />
              <Button size="sm" disabled={pending || !taxTeam} onClick={saveTax}>Save 1099 record</Button>
            </div>
          ) : null}
        </div>
        {message ? <p className="text-muted-foreground">{message}</p> : null}
      </CardContent>
    </Card>
  )
}
