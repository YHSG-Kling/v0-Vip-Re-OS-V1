"use client"

/**
 * Settings → Website Embeds → Verified websites (wave 159, round Y, lane Y7A — G159-N16 / N19 / N26).
 *
 * The live agent (face, voice, clone) runs only on a website the account PROVED it controls — a DNS record or a file on the
 * exact website — and, for an agent's or a team's embed, only where that website was approved for that agent or team. The
 * platform hosts none of these websites and none of their DNS: the tenant adds the record or the file at their own provider.
 * The second list is the remediation queue for every website already typed into an embed: each is shown with what it may
 * do today (text chat only until verified). Every write is a server action that takes the tenant from the session
 * (app/actions/custom-domains.ts).
 */

import { useState, useTransition } from "react"
import { ShieldCheck, ShieldAlert, Copy, RefreshCw, Trash2 } from "lucide-react"
import { toast } from "sonner"
import { Card } from "@/app/components/ui/card"
import { Button } from "@/app/components/ui/button"
import { Badge } from "@/app/components/ui/badge"
import { Input } from "@/app/components/ui/input"
import { Label } from "@/app/components/ui/label"
import {
  startEmbedDomainVerificationAction,
  checkEmbedDomainOwnershipAction,
  grantEmbedDomainAction,
  revokeEmbedDomainGrantAction,
  removeEmbedDomainAction,
  type EmbedDomainsPanel,
  type EmbedDomainView,
} from "@/app/actions/custom-domains"

function copy(text: string) {
  void navigator.clipboard?.writeText(text).then(() => toast.success("Copied"), () => toast.error("Couldn't copy"))
}

function formatDate(iso: string | null): string {
  if (!iso) return "—"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "—" : d.toLocaleDateString()
}

export function VerifiedWebsitesPanel({ initial }: { initial: EmbedDomainsPanel }) {
  const [domains, setDomains] = useState<EmbedDomainView[]>(initial.domains)
  const [address, setAddress] = useState("")
  const [method, setMethod] = useState<"dns_txt" | "well_known">("dns_txt")
  const [pending, startTransition] = useTransition()
  const canManage = initial.canManage

  const replace = (d: EmbedDomainView) => setDomains((list) => (list.some((x) => x.id === d.id) ? list.map((x) => (x.id === d.id ? d : x)) : [...list, d]))

  function start() {
    startTransition(async () => {
      const res = await startEmbedDomainVerificationAction(address, method)
      if (!res.ok) { toast.error(res.error); return }
      replace(res.domain)
      setAddress("")
      toast.success("Verification code created — add it at your provider, then choose Check now.")
    })
  }
  function check(id: string) {
    startTransition(async () => {
      const res = await checkEmbedDomainOwnershipAction(id)
      if (!res.ok) { toast.error(res.error); return }
      replace(res.domain)
      if (res.verified) toast.success(res.message)
      else toast.message(res.message)
    })
  }
  function remove(d: EmbedDomainView) {
    if (!confirm(`Stop using ${d.domain} for embeds? Its verification and every approval are withdrawn; the text chat keeps working there.`)) return
    startTransition(async () => {
      const res = await removeEmbedDomainAction(d.id)
      if (!res.ok) { toast.error(res.error); return }
      setDomains((list) => list.filter((x) => x.id !== d.id || d.usage !== "Website embeds only"))
      toast.success("Withdrawn")
    })
  }

  return (
    <div className="space-y-4 mt-10">
      <div>
        <h2 className="text-lg font-semibold">Verified websites</h2>
        <p className="text-sm text-muted-foreground mt-1">
          Live video with your agent&apos;s face and voice runs only on a website your account has verified it owns. Text chat
          works on any website listed on an embed. We never host your website or its DNS — you add one record or one file
          wherever your website already lives.
        </p>
      </div>

      {canManage && (
        <Card className="p-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
            <div>
              <Label htmlFor="verify-address">Website address</Label>
              <Input id="verify-address" placeholder="www.yourbrokerage.com" value={address} onChange={(e) => setAddress(e.target.value)} />
            </div>
            <div>
              <Label htmlFor="verify-method">How you&apos;ll verify</Label>
              <select id="verify-method" className="h-9 rounded-md border bg-background px-2 text-sm" value={method}
                onChange={(e) => setMethod(e.target.value === "well_known" ? "well_known" : "dns_txt")}>
                <option value="dns_txt">A DNS record</option>
                <option value="well_known">A file on the website</option>
              </select>
            </div>
            <Button onClick={start} disabled={pending || !address.trim()}>Create verification code</Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Each address is verified on its own: www.yourbrokerage.com and yourbrokerage.com are two websites.
          </p>
        </Card>
      )}

      {domains.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">No websites verified yet.</Card>
      ) : (
        <div className="space-y-3">
          {domains.map((d) => (
            <Card key={d.id} className="p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                {d.verified ? <ShieldCheck className="h-4 w-4 text-green-600" /> : <ShieldAlert className="h-4 w-4 text-amber-600" />}
                <span className="font-medium">{d.domain}</span>
                <Badge variant={d.verified ? "default" : "outline"}>{d.stateLabel}</Badge>
                <span className="text-xs text-muted-foreground">{d.usage}</span>
                {canManage && (
                  <div className="ml-auto flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => check(d.id)} disabled={pending}>
                      <RefreshCw className="h-3.5 w-3.5 mr-1" /> {d.verified ? "Check again" : "Check now"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => remove(d)} disabled={pending} aria-label={`Stop using ${d.domain}`}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </div>

              {!d.verified && d.instructions && (
                <div className="rounded-md bg-muted/50 p-3 text-xs space-y-1">
                  {d.instructions.kind === "dns_txt" ? (
                    <>
                      <p>Add a TXT record at your DNS provider:</p>
                      <p>Name: <span className="font-mono">{d.instructions.recordName}</span> <button type="button" onClick={() => copy(d.instructions && d.instructions.kind === "dns_txt" ? d.instructions.recordName : "")} aria-label="Copy record name"><Copy className="inline h-3 w-3" /></button></p>
                      <p>Value: <span className="font-mono break-all">{d.instructions.recordValue}</span> <button type="button" onClick={() => copy(d.instructions && d.instructions.kind === "dns_txt" ? d.instructions.recordValue : "")} aria-label="Copy record value"><Copy className="inline h-3 w-3" /></button></p>
                    </>
                  ) : (
                    <>
                      <p>Publish a plain-text file at exactly this address (no redirect):</p>
                      <p className="font-mono break-all">{d.instructions.fileUrl}</p>
                      <p>Its first line: <span className="font-mono break-all">{d.instructions.fileContent}</span> <button type="button" onClick={() => copy(d.instructions && d.instructions.kind === "well_known" ? d.instructions.fileContent : "")} aria-label="Copy file content"><Copy className="inline h-3 w-3" /></button></p>
                    </>
                  )}
                </div>
              )}
              {d.verified && (
                <p className="text-xs text-muted-foreground">Verified {formatDate(d.provedAt)} · check again before {formatDate(d.lapsesAt)}</p>
              )}

              <GrantsBlock domain={d} panel={initial} canManage={canManage} pending={pending} onChange={replace} startTransition={startTransition} />
            </Card>
          ))}
        </div>
      )}

      <div className="pt-4">
        <h3 className="font-medium">Websites listed on your embeds</h3>
        <p className="text-xs text-muted-foreground mb-2">
          Every website typed into an embed before verification existed is held to text chat until it is verified here. Nothing
          was removed.
        </p>
        {initial.inventory.length === 0 ? (
          <p className="text-sm text-muted-foreground">No embed lists a website yet.</p>
        ) : (
          <Card className="divide-y">
            {initial.inventory.map((i, n) => (
              <div key={`${i.widgetId}-${n}`} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                <span className="font-mono text-xs">{i.address}</span>
                <span className="text-muted-foreground text-xs">on “{i.widgetLabel}”</span>
                <Badge variant={i.status === "live" ? "default" : "outline"} className="ml-auto">{i.statusLabel}</Badge>
              </div>
            ))}
          </Card>
        )}
      </div>
    </div>
  )
}

function GrantsBlock({ domain, panel, canManage, pending, onChange, startTransition }: {
  domain: EmbedDomainView
  panel: EmbedDomainsPanel
  canManage: boolean
  pending: boolean
  onChange: (d: EmbedDomainView) => void
  startTransition: (fn: () => Promise<void>) => void
}) {
  const [grantee, setGrantee] = useState("")
  const [scopes, setScopes] = useState<string[]>(["website", "voice"])
  const [days, setDays] = useState("365")

  function grant() {
    const [kind, id] = grantee.split(":")
    startTransition(async () => {
      const res = await grantEmbedDomainAction({ domainId: domain.id, granteeKind: kind, granteeId: id, scopes, days: Number(days) })
      if (!res.ok) { toast.error(res.error); return }
      onChange(res.domain)
      setGrantee("")
      toast.success("Approved")
    })
  }
  function revoke(grantId: string) {
    startTransition(async () => {
      const res = await revokeEmbedDomainGrantAction(domain.id, grantId)
      if (!res.ok) { toast.error(res.error); return }
      onChange(res.domain)
      toast.success("Approval withdrawn")
    })
  }

  const active = domain.grants.filter((g) => g.active)
  return (
    <div className="space-y-2">
      <p className="text-xs font-medium">Approved for</p>
      {active.length === 0 ? (
        <p className="text-xs text-muted-foreground">Nobody yet. Brokerage-wide embeds need no approval; an agent&apos;s or a team&apos;s embed does.</p>
      ) : (
        <ul className="space-y-1">
          {active.map((g) => (
            <li key={g.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium">{g.granteeName}</span>
              <span className="text-muted-foreground">{g.granteeKind === "team" ? "Team" : "Agent"} · {g.scopeLabels.join(", ")} · until {formatDate(g.expiresAt)}</span>
              {canManage && <Button size="sm" variant="ghost" className="h-9 px-3" onClick={() => revoke(g.id)} disabled={pending}>Withdraw</Button>}
            </li>
          ))}
        </ul>
      )}
      {canManage && domain.verified && (
        <div className="flex flex-wrap items-end gap-2 pt-1">
          <select aria-label="Agent or team" className="h-8 rounded-md border bg-background px-2 text-xs" value={grantee} onChange={(e) => setGrantee(e.target.value)}>
            <option value="">Choose an agent or team…</option>
            {panel.agents.map((a) => <option key={`agent:${a.id}`} value={`agent:${a.id}`}>{a.name} (agent)</option>)}
            {panel.teams.map((t) => <option key={`team:${t.id}`} value={`team:${t.id}`}>{t.name} (team)</option>)}
          </select>
          <div className="flex flex-wrap gap-2">
            {panel.scopes.map((s) => (
              <label key={s.key} className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={scopes.includes(s.key)}
                  onChange={(e) => setScopes((cur) => (e.target.checked ? [...cur, s.key] : cur.filter((x) => x !== s.key)))} />
                {s.label}
              </label>
            ))}
          </div>
          <select aria-label="How long" className="h-8 rounded-md border bg-background px-2 text-xs" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="30">30 days</option>
            <option value="90">90 days</option>
            <option value="365">One year</option>
          </select>
          <Button size="sm" onClick={grant} disabled={pending || !grantee || scopes.length === 0}>Approve</Button>
        </div>
      )}
    </div>
  )
}
