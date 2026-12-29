"use client"

// Settings → Users → "Adopt an independent agent or team" (wave 141A). Lives on
// the Users surface because adoption is ROSTER work — the Recruiting Manager's
// side of the transfer rail (lib/kernel/brokerage-transfer.ts): a brokerage admin
// names the agent's ACCOUNT EMAIL (never a brokerage name — two tenants can share
// one), the agent consents from their own workspace, and the migration runs the
// moment they do. States are honest end-to-end: requested (waiting on the agent),
// consented / migrating (running or stalled with the step and reason), completed,
// declined, cancelled.

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Loader2, UserPlus, RefreshCw, XCircle } from "lucide-react"
import {
  getBrokerageAdoptionPanelAction, requestBrokerageAdoptionAction, cancelBrokerageAdoptionAction, retryBrokerageAdoptionAction,
  listDealMobilityCasesAction, openDealMobilityCaseAction, attestDealMobilityAction, recordDealMobilityClientAuthorizationAction, reevaluateDealMobilityCaseAction,
  type AdoptionPanel, type TransferRequestView, type DealMobilityChoice,
} from "@/app/actions/brokerage-transfer"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"
import { userTypeLabel } from "@/lib/kernel/tier-role-matrix"

const STATUS_CLS: Record<string, string> = {
  requested: "bg-amber-50 text-amber-700 border-amber-200",
  consented: "bg-sky-50 text-sky-700 border-sky-200",
  migrating: "bg-sky-50 text-sky-700 border-sky-200",
  completed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  declined: "bg-gray-50 text-gray-600 border-gray-200",
  cancelled: "bg-gray-50 text-gray-600 border-gray-200",
  failed: "bg-red-50 text-red-700 border-red-200",
}

function statusLabel(r: TransferRequestView): string {
  if (r.status === "requested") return "Waiting for the agent's consent"
  if (r.status === "consented" || r.status === "migrating") return r.lastError ? `Stalled at ${r.pendingSteps[0]?.replace(/_/g, " ") ?? "a step"}` : "Migrating"
  if (r.status === "completed") return r.ready === false ? "Completed — brokerage not ready" : "Completed"
  return r.status.charAt(0).toUpperCase() + r.status.slice(1)
}

export function BrokerageAdoptionCard() {
  const [panel, setPanel] = useState<AdoptionPanel | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [email, setEmail] = useState("")
  const [role, setRole] = useState<"agent" | "team_lead">("agent")
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const reload = () => getBrokerageAdoptionPanelAction().then((r) => { if (r.ok) { setPanel(r.panel); setLoadError(null) } else setLoadError(r.error) }).catch((e) => setLoadError((e as Error).message))
  useEffect(() => { void reload() }, [])

  if (loadError) return null // not an admin, or no tenant — the page's own gate already said so
  if (!panel || !panel.canManage) return null

  const submit = () => {
    setError(null); setNotice(null)
    startTransition(async () => {
      const r = await requestBrokerageAdoptionAction({ subjectEmail: email, targetRole: role, reason: reason || null })
      if (!r.ok) { setError(r.error); return }
      setNotice(`Request sent to ${r.request.subjectEmail ?? email}. Nothing moves until they consent from their own workspace.`)
      setEmail(""); setReason("")
      await reload()
    })
  }
  const cancel = (id: string) => startTransition(async () => { const r = await cancelBrokerageAdoptionAction({ requestId: id }); if (!r.ok) setError(r.error ?? "Could not cancel"); await reload() })
  const retry = (id: string) => startTransition(async () => {
    const r = await retryBrokerageAdoptionAction({ requestId: id })
    if (!r.ok) setError(r.error ?? "The migration is still stalled")
    else setNotice("The migration completed.")
    await reload()
  })

  return (
    <Card className="rounded-lg border-vip-sand bg-white shadow-none">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="flex items-center gap-2 font-display text-lg font-semibold text-vip-midnight"><UserPlus className="h-4 w-4" /> Adopt an independent agent or team</CardTitle>
        <CardDescription>
          An agent or team subscribing on their own can join your brokerage with their contacts, deals, listings,
          campaigns and media. Identify them by their <strong>account email</strong> — never by brokerage name, since
          unrelated workspaces can share a brand. They consent from their workspace; their individual billing stops at
          the effective time with no double billing, and their workspace is archived (never deleted).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <div className="space-y-1 sm:col-span-2">
            <Label htmlFor="adopt-email">Agent&apos;s account email</Label>
            <Input id="adopt-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="agent@example.com" />
          </div>
          <div className="space-y-1">
            <Label htmlFor="adopt-role">Seat in your brokerage</Label>
            <select id="adopt-role" value={role} onChange={(e) => setRole(e.target.value as "agent" | "team_lead")} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
              {panel.roles.map((r) => <option key={r} value={r}>{userTypeLabel(r)}</option>)}
            </select>
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor="adopt-reason">Note to the agent (optional)</Label>
          <Input id="adopt-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Welcome aboard — your book comes with you." maxLength={500} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={submit} disabled={pending || !email.trim()}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Send adoption request</Button>
          {error ? <p className="text-sm text-red-600">{error}</p> : null}
          {notice ? <p className="text-sm text-emerald-700">{notice}</p> : null}
        </div>

        {panel.requests.length === 0 ? (
          <p className="text-sm text-muted-foreground">No adoption requests yet.</p>
        ) : (
          <ul className="divide-y rounded-md border">
            {panel.requests.map((r) => (
              <li key={r.id} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0 space-y-0.5">
                  <p className="truncate text-sm font-medium">{r.sourceName ?? "Independent workspace"} <span className="text-muted-foreground">· {r.subjectEmail ?? ""}</span></p>
                  <p className="text-xs text-muted-foreground">
                    as {userTypeLabel(r.targetRole)} · requested {new Date(r.createdAt).toLocaleDateString()}
                    {r.completedAt ? ` · completed ${new Date(r.completedAt).toLocaleDateString()}` : ""}
                    {r.status === "completed" ? ` · ${r.counts.members ?? 0} member(s) moved` : ""}
                  </p>
                  {r.lastError ? <p className="text-xs text-red-600">{r.billingPending ? "Billing handoff pending — the workspace stays open until it completes." : r.lastError}</p> : null}
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_CLS[r.status] ?? ""}`}>{statusLabel(r)}</span>
                  {(r.status === "requested" || r.status === "consented") && !r.lastError ? (
                    <Button variant="ghost" size="sm" onClick={() => cancel(r.id)} disabled={pending}><XCircle className="mr-1 h-3.5 w-3.5" /> Cancel</Button>
                  ) : null}
                  {(r.status === "consented" || r.status === "migrating") && r.lastError ? (
                    <Button variant="outline" size="sm" onClick={() => retry(r.id)} disabled={pending}><RefreshCw className="mr-1 h-3.5 w-3.5" /> Retry</Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

// ─── A DEPARTING AGENT'S OPEN DEALS, ONE CASE PER DEAL (wave 158, lane 158K on lane 158A's doors — Appendix F C19) ──────
//
// Owner: "there are times where the agent can leave with their open deal to their new brokerage and/or team." Lane 158A
// built the four doors (app/actions/brokerage-transfer.ts — open / attest / client authorization / list; the kernel is
// lib/kernel/brokerage-transfer.ts §6) and no surface. This is the smallest honest one, on the existing transfer surface
// (Settings → Users), in this module so no new file joins the app graph. Every decision is the KERNEL's: this card only
// shows the case's decision, the facts still missing (the case's own `reasons`, in words), and the two human acts a
// person must perform — a supervising broker's attestation and the client's authorization (with its evidence reference).
// The list door shows a tenant admin the tenant's cases and the departing agent their own; each act is re-checked by
// office scope inside the door, so a button here never widens anyone.
const MOBILITY_DECISION_WORDS: Record<string, string> = {
  transfer_as_active: "The deal moves to the new brokerage as an active case.",
  split_archived_copy_and_new_active_case: "The former brokerage keeps an archived copy; the new brokerage opens a new active case.",
  retain_at_former_brokerage: "The deal stays with the former brokerage.",
  held_for_approval: "Held — the facts below are still missing before anything can move.",
}
const MOBILITY_STATUS_WORDS: Record<string, string> = {
  open: "Open", held: "Held — waiting on the facts below", awaiting_destination_compliance: "Waiting on the new brokerage's own compliance review of the contract", executed: "Moved", retained: "Stays with the former brokerage", reconcile_required: "Needs reconciling — the move did not finish cleanly",
}
type MobilityCase = { id: string; status: string; decision: string; side: "former" | "new"; sourceTransactionId: string | null; targetTransactionId: string | null; reasons: string[] }

/** The pickers' data, read on the server by listDealMobilityChoicesAction (wave 159 round QZ, lane TD); null = not offered here. */
type MobilityChoices = { ok: true; choices: DealMobilityChoice[] } | { ok: false; error: string } | null

export function DealMobilityCard({ choices }: { choices: MobilityChoices }) {
  const [cases, setCases] = useState<MobilityCase[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  // TOMBSTONE (wave 159 round QZ, lane TD): two free-text boxes stood here — "Deal ID (from the deal's page)" and "The new
  // brokerage's account ID" — raw internal ids, and no screen gives a person another brokerage's id. The survivor is the three
  // pickers below, fed by lib/kernel/brokerage-transfer.ts listDealMobilityChoices: the departing agent, one of their open deals
  // (address and client), and the brokerage they are joining (one with an open transfer request for them — proof (a) of
  // openDealMobilityCase, which still re-checks every choice).
  const agents = choices?.ok ? choices.choices : []
  const [agentId, setAgentId] = useState(agents.length === 1 ? agents[0].userId : "")
  const agent = agents.find((a) => a.userId === agentId) ?? null
  const [dealId, setDealId] = useState(agents.length === 1 && agents[0].deals.length === 1 ? agents[0].deals[0].id : "")
  const [targetId, setTargetId] = useState(agents.length === 1 && agents[0].destinations.length === 1 ? agents[0].destinations[0].id : "")
  const pickAgent = (id: string) => {
    const a = agents.find((x) => x.userId === id) ?? null
    setAgentId(id)
    setDealId(a && a.deals.length === 1 ? a.deals[0].id : "")
    setTargetId(a && a.destinations.length === 1 ? a.destinations[0].id : "")
  }
  const [statement, setStatement] = useState<Record<string, string>>({})
  const [permits, setPermits] = useState<Record<string, "yes" | "no" | "unknown">>({})
  const [released, setReleased] = useState<Record<string, boolean>>({})
  const [acknowledged, setAcknowledged] = useState<Record<string, boolean>>({})
  const [evidence, setEvidence] = useState<Record<string, string>>({})
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const reload = () => listDealMobilityCasesAction().then((r) => { if (r.ok) { setCases(r.cases); setLoadError(null) } else setLoadError(r.error) }).catch((e) => setLoadError((e as Error).message))
  useEffect(() => { void reload() }, [])

  // The card's own picker can finish a case only for an agent who has an open deal AND a brokerage that asked for them.
  const canOpenCase = agents.some((a) => a.destinations.length > 0)
  const noOpenDeals = choices?.ok === true && agents.length === 0
  const nothingAtAll = !loadError && cases?.length === 0 && noOpenDeals

  const after = (r: { ok: true; status: string; decision: string; reasons: string[] } | { ok: false; error: string }, done: string) => {
    if (!r.ok) { setError(r.error); return }
    setNotice(`${done} ${MOBILITY_DECISION_WORDS[r.decision] ?? ""}${r.reasons.length ? ` Still missing: ${r.reasons.join("; ")}.` : ""}`)
  }
  const openCase = () => { setError(null); setNotice(null); startTransition(async () => { after(await openDealMobilityCaseAction({ transactionId: dealId, destinationBrokerageId: targetId, subjectUserId: agentId }), "Case opened."); setDealId(""); await reload() }) }
  const attest = (c: MobilityCase) => { setError(null); setNotice(null); startTransition(async () => { after(await attestDealMobilityAction({ caseId: c.id, contractPermitsTransfer: permits[c.id] ?? "unknown", supervisionReleased: released[c.id] === true, obligationsAcknowledged: acknowledged[c.id] === true, statement: statement[c.id] ?? "" }), "Attestation recorded."); await reload() }) }
  // The case re-reads its own facts (the destination's review, the documents) — nothing is approved by pressing this.
  const recheck = (c: MobilityCase) => { setError(null); setNotice(null); startTransition(async () => { after(await reevaluateDealMobilityCaseAction({ caseId: c.id }), "Checked again."); await reload() }) }
  const authorize = (c: MobilityCase) => { setError(null); setNotice(null); startTransition(async () => { after(await recordDealMobilityClientAuthorizationAction({ caseId: c.id, evidenceRef: evidence[c.id] ?? "" }), "Client authorization recorded."); await reload() }) }

  return (
    <Card data-testid="deal-mobility-card" className="rounded-lg border-vip-sand bg-white shadow-none">
      <CardHeader>
        <CardTitle role="heading" aria-level={2} className="font-display text-lg font-semibold text-vip-midnight">A departing agent&apos;s open deals</CardTitle>
        <CardDescription>
          An agent who leaves can take an eligible open deal only when both brokerages, the client and the contract allow it —
          deal by deal, never all at once. Each case below shows what has been decided, what is still missing, and what you
          can do next. Earned commission and the former brokerage&apos;s records always stay where they are.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loadError ? <SurfaceState kind="unknown" title="The cases could not be read, so none are shown." detail={loadError} next={{ label: "Reload Settings → Users", href: "/settings/users" }} /> : null}
        {!loadError && cases === null ? <SurfaceState kind="loading" /> : null}
        {!loadError && cases?.length === 0 ? (
          canOpenCase ? (
            <SurfaceState kind="empty" title="No open-deal cases yet." detail="Open one below when a departing agent asks to take a specific deal." next={{ label: "Open a case below", href: "#deal-mobility-open" }} />
          ) : noOpenDeals ? (
            // Said once, with no link: there is nothing below to open (review, pass 9).
            <p className="text-sm text-muted-foreground" data-testid="mobility-no-open-deals">No open-deal cases. None of your agents has an open deal right now. You can open a case here once one does and the brokerage they are joining has sent a transfer request for them.</p>
          ) : (
            <p className="text-sm text-muted-foreground">No open-deal cases yet.</p>
          )
        ) : null}
        {(cases ?? []).map((c) => (
          <div key={c.id} className="space-y-2 rounded-md border p-3" data-mobility-case={c.status}>
            <p className="text-sm font-medium">{MOBILITY_STATUS_WORDS[c.status] ?? c.status} <span className="text-muted-foreground">· {c.side === "former" ? "you are the former brokerage" : "you are the new brokerage"}</span></p>
            <p className="text-sm">{MOBILITY_DECISION_WORDS[c.decision] ?? c.decision}</p>
            {c.reasons.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-5 text-sm text-held">
                {c.reasons.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
            ) : null}
            {c.status === "open" || c.status === "held" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-2">
                  <p className="text-xs font-medium">Supervising broker&apos;s attestation (your own statement is recorded)</p>
                  {c.side === "former" ? (
                    <>
                      <Label htmlFor={`permits-${c.id}`}>Does the contract permit the transfer?</Label>
                      <select id={`permits-${c.id}`} value={permits[c.id] ?? "unknown"} onChange={(e) => setPermits({ ...permits, [c.id]: e.target.value as "yes" | "no" | "unknown" })} className="min-h-touch w-full rounded-md border border-input bg-background px-3 text-sm">
                        <option value="unknown">Not yet known</option><option value="yes">Yes</option><option value="no">No</option>
                      </select>
                      <label className="flex min-h-touch items-center gap-2 text-sm"><input type="checkbox" checked={released[c.id] === true} onChange={(e) => setReleased({ ...released, [c.id]: e.target.checked })} /> We release supervision of this deal</label>
                    </>
                  ) : (
                    <label className="flex min-h-touch items-center gap-2 text-sm"><input type="checkbox" checked={acknowledged[c.id] === true} onChange={(e) => setAcknowledged({ ...acknowledged, [c.id]: e.target.checked })} /> We accept supervision and the deal&apos;s obligations</label>
                  )}
                  <Input aria-label="Your attestation statement" value={statement[c.id] ?? ""} onChange={(e) => setStatement({ ...statement, [c.id]: e.target.value })} placeholder="In my own words: what I checked and what I attest." maxLength={1000} />
                  <Button size="sm" className="min-h-touch" onClick={() => attest(c)} disabled={pending || (statement[c.id] ?? "").trim().length < 8}>Record my attestation</Button>
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-medium">The client&apos;s authorization</p>
                  <Input aria-label="Where the client's authorization is recorded" value={evidence[c.id] ?? ""} onChange={(e) => setEvidence({ ...evidence, [c.id]: e.target.value })} placeholder="Where it is on file (signed form, document ID)" maxLength={500} />
                  <Button size="sm" variant="outline" className="min-h-touch" onClick={() => authorize(c)} disabled={pending || !(evidence[c.id] ?? "").trim()}>Record the client&apos;s authorization</Button>
                </div>
              </div>
            ) : null}
            {c.status === "awaiting_destination_compliance" || c.status === "held" ? (
              <div className="space-y-1">
                {c.status === "awaiting_destination_compliance" ? <p className="text-sm text-muted-foreground">The signed contract was copied to the new brokerage. Nothing moves until that brokerage&apos;s own compliance review passes it — the former deal is untouched until then.</p> : null}
                <Button size="sm" variant="outline" className="min-h-touch" onClick={() => recheck(c)} disabled={pending}>Check again</Button>
              </div>
            ) : null}
          </div>
        ))}
        {nothingAtAll ? null : <div id="deal-mobility-open" className="space-y-2 border-t pt-3">
          <p className="text-sm font-medium">Open a case for one deal</p>
          {!choices || !choices.ok ? (
            <SurfaceState kind="unknown" title="The deals a case can be opened on could not be read, so none are offered." detail={choices && !choices.ok ? choices.error : "They were not read for this view."} next={{ label: "Reload Settings → Users", href: "/settings/users" }} />
          ) : agents.length === 0 ? (
            <p className="text-sm text-muted-foreground" data-testid="mobility-no-open-deals">None of your agents has an open deal right now, so there is no deal to open a case for.</p>
          ) : (
            <>
              {/* One picker per row below lg (wave 159 round QZ, lane UF): at 768 three side by side cut "Choose an agent…" to
                  "Choose an ag…", and the wrapped "Brokerage they are joining" label pushed its picker out of line. */}
              <div className="grid gap-3 lg:grid-cols-3 lg:items-end">
                <div className="space-y-1">
                  <Label htmlFor="mob-agent">Departing agent</Label>
                  <select id="mob-agent" value={agentId} onChange={(e) => pickAgent(e.target.value)} className="min-h-touch w-full rounded-md border border-input bg-background px-3 text-sm">
                    <option value="">Choose an agent…</option>
                    {agents.map((a) => <option key={a.userId} value={a.userId}>{a.name}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mob-deal">Their open deal</Label>
                  <select id="mob-deal" value={dealId} onChange={(e) => setDealId(e.target.value)} disabled={!agent} className="min-h-touch w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60">
                    <option value="">{agent ? "Choose a deal…" : "Choose the agent first"}</option>
                    {(agent?.deals ?? []).map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="mob-target">Brokerage they are joining</Label>
                  <select id="mob-target" value={targetId} onChange={(e) => setTargetId(e.target.value)} disabled={!agent || agent.destinations.length === 0} className="min-h-touch w-full rounded-md border border-input bg-background px-3 text-sm disabled:opacity-60">
                    <option value="">{!agent ? "Choose the agent first" : agent.destinations.length === 0 ? "No transfer request for them yet" : "Choose a brokerage…"}</option>
                    {(agent?.destinations ?? []).map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  </select>
                </div>
              </div>
              {agent && agent.destinations.length === 0 ? (
                <p className="text-sm text-muted-foreground" data-testid="mobility-no-destination">
                  No brokerage has sent a transfer request for {agent.name} yet. A deal follows an agent only to the brokerage they are joining: once that brokerage sends a transfer request for {agent.name}, it is listed here.
                </p>
              ) : null}
              <Button className="min-h-touch" onClick={openCase} disabled={pending || !agentId || !dealId || !targetId}>{pending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}Open the case</Button>
            </>
          )}
        </div>}
        {error ? <p role="alert" className="text-sm text-destructive">{error}</p> : null}
        {notice ? <p role="status" className="text-sm text-success">{notice}</p> : null}
      </CardContent>
    </Card>
  )
}
