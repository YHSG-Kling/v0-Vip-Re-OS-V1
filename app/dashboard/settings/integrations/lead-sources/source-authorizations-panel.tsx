"use client"

// app/dashboard/settings/integrations/lead-sources/source-authorizations-panel.tsx
// WAVE 158 (158B, second follow-up): THE TENANT-ADMIN DESK FOR COMMUNITY-SOURCE RIGHTS. "Actor existence is not source
// authorization": a community source (a public Facebook group, say) is collected only once a person on the tenant's admin roster
// records, from their own session, the RIGHTS basis, its reference, and a logged-out check that the posts are public
// (lib/intent/movement-source-registry.ts sourceRightsDecision — the ONE gate). This panel lists what is recorded (live and
// withdrawn), records one, and withdraws one after saying plainly what withdrawal removes.
//
// It offers ONLY what the registry allows: the sources authorizableSources() returns (a source whose terms allow manual collection
// only is listed as not authorizable, with its reason) and ONLY a public, logged-out visibility — a closed or login-gated
// community has no option here, and the server refuses one anyway (sourceAuthorizationProblem). Every door it calls re-checks the
// seat from the session; this component never decides who may.

import { useCallback, useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import {
  listSourceAuthorizationsAction,
  recordSourceAuthorizationAction,
  revokeSourceAuthorizationAction,
} from "@/app/actions/movement-signals"

type Listed = Awaited<ReturnType<typeof listSourceAuthorizationsAction>>
type Desk = Extract<Listed, { success: true }>

/** What each rights basis means to the person stating it (the stored value stays the registry's). */
const BASIS_LABEL: Record<string, string> = {
  reviewed_platform_terms: "We reviewed the platform's terms and they permit this collection",
  official_api_contract: "We hold an official API agreement or contract with the platform",
  group_admin_written_permission: "The community's admin gave us written permission",
}
const basisLabel = (b: string) => BASIS_LABEL[b] ?? b.replace(/_/g, " ")
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : "—")
const today = () => new Date().toISOString().slice(0, 10)

export function SourceAuthorizationsPanel() {
  const [desk, setDesk] = useState<Desk | null>(null)
  const [refused, setRefused] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    const r = await listSourceAuthorizationsAction()
    if (r.success) { setDesk(r); setRefused(null) } else { setDesk(null); setRefused(r.error) }
    setLoading(false)
  }, [])
  useEffect(() => { void load() }, [load])

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="text-base">Community sources — collection rights</CardTitle>
        <CardDescription>
          Posts in a community (for example a public Facebook group) are collected only after someone on your admin team records
          the right to collect them: the basis, where that permission is written down, and a check — signed out — that the posts are
          public. Closed, private or sign-in-only communities can never be authorized.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && <p className="text-sm text-muted-foreground">Loading your recorded source authorizations…</p>}
        {!loading && refused && (
          <p className="text-sm text-destructive" role="alert">Not shown: {refused}</p>
        )}
        {notice && <p className="text-sm" role="status">{notice}</p>}
        {!loading && desk && (
          <>
            <StateList desk={desk} />
            <AuthorizationList desk={desk} onChanged={async (msg) => { setNotice(msg); await load() }} />
            <RecordForm desk={desk} onRecorded={async (msg) => { setNotice(msg); await load() }} />
          </>
        )}
      </CardContent>
    </Card>
  )
}

function StateList({ desk }: { desk: Desk }) {
  return (
    <ul className="space-y-1 text-sm">
      {desk.states.map((s) => (
        <li key={s.sourceKey} className="flex flex-wrap items-center gap-2">
          <Badge variant={s.state === "AUTHORIZED" ? "default" : s.state === "NOT AUTHORIZABLE" ? "destructive" : "outline"}>{s.state}</Badge>
          <span>{s.what}</span>
          {s.neverReason && <span className="text-xs text-muted-foreground">— {s.neverReason}</span>}
        </li>
      ))}
    </ul>
  )
}

function AuthorizationList({ desk, onChanged }: { desk: Desk; onChanged: (msg: string) => Promise<void> }) {
  if (desk.authorizations.length === 0) {
    return <p className="text-sm text-muted-foreground">No source authorization has been recorded for your account yet, so no community source is being collected.</p>
  }
  return (
    <div className="space-y-2">
      {desk.authorizations.map((a) => <AuthorizationRow key={a.id} a={a} onChanged={onChanged} />)}
    </div>
  )
}

function AuthorizationRow({ a, onChanged }: { a: Desk["authorizations"][number]; onChanged: (msg: string) => Promise<void> }) {
  const [confirming, setConfirming] = useState(false)
  const [reason, setReason] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const live = !a.revokedAt

  const withdraw = () => start(async () => {
    setError(null)
    const r = await revokeSourceAuthorizationAction(a.id, reason)
    if (!r.success) { setError(r.error); return }
    setConfirming(false)
    const removed = `${r.rawDataRemoved} unconverted post${r.rawDataRemoved === 1 ? "" : "s"} deleted`
    const kept = r.promotedNotWithdrawn > 0 ? `; ${r.promotedNotWithdrawn} already a lead, kept` : ""
    const issues = r.errors.length > 0 ? ` — with problems: ${r.errors.join("; ")}` : ""
    await onChanged(`Withdrawn: ${a.audienceLabel ?? a.scope}. ${removed}${kept}${issues}.`)
  })

  return (
    <div className="rounded border border-border p-3 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={live ? "default" : "outline"}>{live ? "Live" : "Withdrawn"}</Badge>
        <span className="font-medium">{a.audienceLabel ?? a.scope}</span>
        <span className="text-xs text-muted-foreground">{a.scope}</span>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">
        Basis: {basisLabel(a.basis)} · Reference: {a.reference} · Checked public (signed out): {when(a.visibilityCheckedAt)}
      </p>
      <p className="text-xs text-muted-foreground">Recorded by {a.recordedBySeat} on {when(a.recordedAt)}</p>
      {!live && <p className="text-xs text-muted-foreground">Withdrawn by {a.revokedBySeat ?? "unknown"} on {when(a.revokedAt)}{a.revokeReason ? ` — ${a.revokeReason}` : ""}</p>}
      {live && !confirming && (
        <Button size="sm" variant="outline" className="mt-2" onClick={() => setConfirming(true)}>Withdraw…</Button>
      )}
      {live && confirming && (
        <div className="mt-2 space-y-2 rounded border border-destructive/40 p-2">
          <p className="text-xs">
            Withdrawing stops all collection from this community immediately. It also permanently deletes every post collected from
            it that has not become a lead yet. Leads already created from it stay with your brokerage. This cannot be undone.
          </p>
          <Input placeholder="Why are you withdrawing it? (required)" value={reason} onChange={(e) => setReason(e.target.value)} />
          {error && <p className="text-xs text-destructive" role="alert">Not withdrawn: {error}</p>}
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" disabled={pending || reason.trim().length < 5} onClick={withdraw}>{pending ? "Withdrawing…" : "Withdraw and delete"}</Button>
            <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setConfirming(false); setError(null) }}>Cancel</Button>
          </div>
        </div>
      )}
    </div>
  )
}

function RecordForm({ desk, onRecorded }: { desk: Desk; onRecorded: (msg: string) => Promise<void> }) {
  const sources = desk.offer.sources
  const [sourceKey, setSourceKey] = useState(sources[0]?.sourceKey ?? "")
  const [scope, setScope] = useState("")
  const [audienceLabel, setAudienceLabel] = useState("")
  const [basis, setBasis] = useState("")
  const [reference, setReference] = useState("")
  const [checkedOn, setCheckedOn] = useState(today())
  const [confirmPublic, setConfirmPublic] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()

  if (sources.length === 0) return <p className="text-sm text-muted-foreground">No community source can be authorized right now.</p>
  const ready = !!sourceKey && scope.trim() && audienceLabel.trim().length >= 3 && !!basis && reference.trim().length >= 4 && confirmPublic && !!checkedOn

  const submit = () => start(async () => {
    setError(null)
    const r = await recordSourceAuthorizationAction({
      sourceKey, scope: scope.trim(), audienceLabel: audienceLabel.trim(), basis, reference: reference.trim(),
      visibility: desk.offer.visibility, visibilityCheckedAt: new Date(`${checkedOn}T12:00:00`).toISOString(),
    })
    if (!r.success) { setError(r.error); return }
    setScope(""); setAudienceLabel(""); setBasis(""); setReference(""); setConfirmPublic(false)
    await onRecorded(`Recorded: ${audienceLabel.trim()}. Collection can start on the next run.`)
  })

  return (
    <div className="space-y-2 rounded border border-border p-3">
      <p className="text-sm font-medium">Record the right to collect a community</p>
      <label className="block text-xs">Source
        <select className="mt-1 block w-full rounded border border-border bg-background p-2 text-sm" value={sourceKey} onChange={(e) => setSourceKey(e.target.value)}>
          {sources.map((s) => <option key={s.sourceKey} value={s.sourceKey}>{s.what}</option>)}
        </select>
      </label>
      <label className="block text-xs">The community's address
        <Input placeholder="https://www.facebook.com/groups/…" value={scope} onChange={(e) => setScope(e.target.value)} />
      </label>
      <label className="block text-xs">The community's name, exactly as it is titled
        <Input placeholder="e.g. Pensacola Homes For Sale" value={audienceLabel} onChange={(e) => setAudienceLabel(e.target.value)} />
      </label>
      <fieldset className="text-xs">
        <legend>Your rights basis (required — choose the one that is true)</legend>
        {desk.offer.bases.map((b) => (
          <label key={b} className="mt-1 flex items-start gap-2">
            <input type="radio" name="basis" value={b} checked={basis === b} onChange={() => setBasis(b)} />
            <span>{basisLabel(b)}</span>
          </label>
        ))}
      </fieldset>
      <label className="block text-xs">Where that permission is written down (the document, contract or message)
        <Input placeholder="e.g. email from the group admin, 30 Nov 2026, filed in Drive › Compliance" value={reference} onChange={(e) => setReference(e.target.value)} />
      </label>
      <label className="block text-xs">Date you checked, signed out, that the posts are public
        <Input type="date" max={today()} value={checkedOn} onChange={(e) => setCheckedOn(e.target.value)} />
      </label>
      <label className="flex items-start gap-2 text-xs">
        <input type="checkbox" checked={confirmPublic} onChange={(e) => setConfirmPublic(e.target.checked)} />
        <span>I checked while signed out: the posts are visible to anyone without joining or signing in. (A closed, private or sign-in-only community cannot be authorized. The check counts for {desk.offer.proofDays} days, then has to be done again.)</span>
      </label>
      {error && <p className="text-xs text-destructive" role="alert">Not recorded: {error}</p>}
      <Button size="sm" disabled={!ready || pending} onClick={submit}>{pending ? "Recording…" : "Record authorization"}</Button>
    </div>
  )
}
