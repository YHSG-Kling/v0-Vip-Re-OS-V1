"use client"

// REDDIT DATA AGREEMENT (wave 159, round Y, lane Y11 — gate G159-N27; owner ruling DG-06, gate G159-N20).
// The ONE screen behind the four platform doors in app/actions/scrape-social-media.ts: the platform's licensing owner RECORDS Reddit's
// agreement, a DIFFERENT staff member CO-SIGNS it, either seat REVOKES it, and a deletion Reddit reports is PROPAGATED. Until an
// agreement is recorded AND co-signed nothing is collected from Reddit. The doors gate and receipt themselves (staff gate +
// superadmin_audit_log); this panel only drives them and shows what they wrote (listRedditPlatformLicenses).

import { useCallback, useEffect, useState, useTransition } from "react"
import {
  recordRedditPlatformLicense,
  cosignRedditPlatformLicense,
  revokeRedditPlatformLicense,
  reportRedditContentDeletion,
  listRedditPlatformLicenses,
} from "@/app/actions/scrape-social-media"

type Option = { value: string; label: string }
type Licenses = Extract<Awaited<ReturnType<typeof listRedditPlatformLicenses>>, { success: true }>["licenses"]

export function RedditLicensePanel({ endpoints, purposes, aiUses }: { endpoints: Option[]; purposes: Option[]; aiUses: Option[] }) {
  const [licenses, setLicenses] = useState<Licenses>([])
  const [error, setError] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const [form, setForm] = useState({
    agreementKind: "commercial_data_agreement", agreementReference: "", counterparty: "", signedOn: "", subreddits: "", rateLimitPerMinute: "60",
    retentionDays: "30", deletionPropagationHours: "24", aiUse: "none", effectiveAt: "", expiresAt: "",
  })
  const [pickedEndpoints, setPickedEndpoints] = useState<string[]>([])
  const [pickedPurposes, setPickedPurposes] = useState<string[]>([])
  const [revokeWhy, setRevokeWhy] = useState("")
  const [permalink, setPermalink] = useState("")

  const refresh = useCallback(() => {
    listRedditPlatformLicenses().then((r) => { if (r.success) { setLicenses(r.licenses); setError(null) } else setError(r.error) })
  }, [])
  useEffect(() => { refresh() }, [refresh])

  const run = (act: () => Promise<{ success: boolean; error?: string }>, done: string) => {
    setError(null); setNote(null)
    startTransition(async () => {
      const r = await act()
      if (!r.success) setError(r.error ?? "Not done")
      else { setNote(done); refresh() }
    })
  }
  const toggle = (list: string[], set: (v: string[]) => void, v: string) => set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v])
  const field = (k: keyof typeof form, label: string, type = "text") => (
    <label className="block text-xs">
      <span className="text-muted-foreground">{label}</span>
      <input className="mt-0.5 w-full rounded border px-2 py-1 text-sm" type={type} value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </label>
  )

  return (
    <div className="rounded-xl border border-slate-200 p-4">
      <h2 className="text-base font-semibold">Reddit data agreement</h2>
      <p className="mt-1 mb-3 text-xs text-muted-foreground">
        Nothing is collected from Reddit until an agreement is recorded by the licensing owner and co-signed by a second staff member.
        Revoking it stops collection from the next request.
      </p>
      {error && <p className="mb-2 text-sm text-red-700" role="alert">{error}</p>}
      {note && <p className="mb-2 text-sm text-emerald-700">{note}</p>}

      <ul className="mb-4 space-y-2">
        {licenses.length === 0 && <li className="text-sm text-muted-foreground">No agreement is on record — no automated Reddit reads run.</li>}
        {licenses.map((l) => (
          <li key={l.licenseId} className="flex flex-wrap items-center gap-2 rounded border p-2 text-sm">
            <span className="font-medium">{l.reference}</span>
            <span className="text-muted-foreground">{l.counterparty} · from {l.effectiveAt.slice(0, 10)}{l.expiresAt ? ` to ${l.expiresAt.slice(0, 10)}` : ""}</span>
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{l.revoked ? "revoked" : l.cosigned ? "co-signed — live" : "waiting for a co-signer"}</span>
            {!l.revoked && !l.cosigned && (
              <button className="rounded bg-slate-900 px-2 py-1 text-xs text-white disabled:opacity-50" disabled={pending}
                onClick={() => run(() => cosignRedditPlatformLicense(l.licenseId), "Co-signed.")}>Co-sign</button>
            )}
            {!l.revoked && (
              <button className="rounded border px-2 py-1 text-xs disabled:opacity-50" disabled={pending || revokeWhy.trim().length < 10}
                title="Write the reason (10+ characters) below first"
                onClick={() => run(() => revokeRedditPlatformLicense(l.licenseId, revokeWhy), "Revoked.")}>Revoke</button>
            )}
          </li>
        ))}
      </ul>
      <label className="mb-4 block text-xs">
        <span className="text-muted-foreground">Reason for revoking (at least 10 characters)</span>
        <input className="mt-0.5 w-full rounded border px-2 py-1 text-sm" value={revokeWhy} onChange={(e) => setRevokeWhy(e.target.value)} />
      </label>

      <h3 className="mb-2 text-sm font-semibold">Record an agreement</h3>
      <div className="grid gap-2 sm:grid-cols-2">
        <label className="block text-xs">
          <span className="text-muted-foreground">Kind</span>
          <select className="mt-0.5 w-full rounded border px-2 py-1 text-sm" value={form.agreementKind} onChange={(e) => setForm({ ...form, agreementKind: e.target.value })}>
            <option value="commercial_data_agreement">Commercial data agreement</option>
            <option value="explicit_reddit_authorization">Explicit authorization from Reddit</option>
          </select>
        </label>
        {field("agreementReference", "Contract or authorization reference")}
        {field("counterparty", "Granted by")}
        {field("signedOn", "Signed on", "date")}
        {field("subreddits", "Communities (comma separated, or * for every public community)")}
        {field("rateLimitPerMinute", "Requests per minute", "number")}
        {field("retentionDays", "Retention (days)", "number")}
        {field("deletionPropagationHours", "Deletion window (hours)", "number")}
        <label className="block text-xs">
          <span className="text-muted-foreground">AI use</span>
          <select className="mt-0.5 w-full rounded border px-2 py-1 text-sm" value={form.aiUse} onChange={(e) => setForm({ ...form, aiUse: e.target.value })}>
            {aiUses.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        </label>
        {field("effectiveAt", "Takes effect", "date")}
        {field("expiresAt", "Expires (optional)", "date")}
      </div>
      <fieldset className="mt-2 text-xs"><legend className="text-muted-foreground">Permitted endpoints</legend>
        {endpoints.map((o) => <label key={o.value} className="mr-3 inline-flex items-center gap-1"><input type="checkbox" checked={pickedEndpoints.includes(o.value)} onChange={() => toggle(pickedEndpoints, setPickedEndpoints, o.value)} />{o.label}</label>)}
      </fieldset>
      <fieldset className="mt-2 text-xs"><legend className="text-muted-foreground">Permitted purposes</legend>
        {purposes.map((o) => <label key={o.value} className="mr-3 inline-flex items-center gap-1"><input type="checkbox" checked={pickedPurposes.includes(o.value)} onChange={() => toggle(pickedPurposes, setPickedPurposes, o.value)} />{o.label}</label>)}
      </fieldset>
      <button className="mt-3 rounded bg-slate-900 px-3 py-1.5 text-sm text-white disabled:opacity-50" disabled={pending}
        onClick={() => run(() => recordRedditPlatformLicense({
          agreementKind: form.agreementKind, agreementReference: form.agreementReference, counterparty: form.counterparty, signedOn: form.signedOn,
          endpoints: pickedEndpoints, purposes: pickedPurposes, subreddits: form.subreddits.split(",").map((s) => s.trim()).filter(Boolean),
          rateLimitPerMinute: Number(form.rateLimitPerMinute), retentionDays: Number(form.retentionDays), deletionPropagationHours: Number(form.deletionPropagationHours),
          aiUse: form.aiUse, effectiveAt: form.effectiveAt, expiresAt: form.expiresAt || null,
        }), "Recorded — it waits for a second staff member to co-sign it.")}>Record agreement</button>

      <h3 className="mb-2 mt-5 text-sm font-semibold">Report a deleted Reddit thread</h3>
      <div className="flex gap-2">
        <input className="w-full rounded border px-2 py-1 text-sm" placeholder="Thread permalink" value={permalink} onChange={(e) => setPermalink(e.target.value)} />
        <button className="rounded border px-3 py-1 text-sm disabled:opacity-50" disabled={pending || permalink.trim().length < 8}
          onClick={() => run(() => reportRedditContentDeletion(permalink.trim()), "Retired everywhere a topic cited it.")}>Retire</button>
      </div>
    </div>
  )
}
