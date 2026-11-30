"use client"

/**
 * Optional "Post to All" (wave 157, lane 157C; owner D17) — the Social page's panel. Three things, each its own door:
 *   1. the workspace switch "Allow coordinated posting across authorized agent channels" (OFF by default; administrators);
 *   2. MY accounts — each of my own connections can be opted in (or out) by me, and says plainly what it can and cannot do
 *      (a personal Facebook profile is a manual share, never an automatic post);
 *   3. preview → launch for an approved post: the REAL destinations and why each will or will not receive it, before anything is
 *      sent. Launch only stages; the publish cron re-checks each destination at send time.
 */
import { useCallback, useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  getCoordinatedPostingState, setCoordinatedPostingSwitch, setMyDestinationOptIn, previewCoordinatedPost, launchCoordinatedPost,
} from "@/app/actions/coordinated-posting"

type State = Extract<Awaited<ReturnType<typeof getCoordinatedPostingState>>, { ok: true }>
type Plan = Awaited<ReturnType<typeof previewCoordinatedPost>>

export function CoordinatedPostingPanel({ isAdmin }: { isAdmin: boolean }) {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [postId, setPostId] = useState("")
  const [reachKind, setReachKind] = useState<"tenant" | "team" | "office">("tenant")
  const [reachRef, setReachRef] = useState("")
  const [plan, setPlan] = useState<Plan | null>(null)

  const load = useCallback(async () => {
    const r = await getCoordinatedPostingState()
    if (r.ok) { setState(r); setError(null) } else setError(r.error)
  }, [])
  useEffect(() => { void load() }, [load])

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    try { const r = await fn(); if (!r.ok) setError(r.error ?? "Not saved."); else await load() } finally { setBusy(false) }
  }
  const reach = () => (reachKind === "tenant" ? { kind: "tenant" as const } : reachKind === "team" ? { kind: "team" as const, teamId: reachRef } : { kind: "office" as const, officeId: reachRef })

  if (!state) return error ? <p className="text-sm text-muted-foreground">{error}</p> : null
  const on = state.setting.enabled || state.setting.team_ids.length > 0 || state.setting.office_ids.length > 0

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold">Coordinated posting (Post to All)</h3>
            <p className="text-xs text-muted-foreground">Share an approved post on other agents&apos; channels — only where each owner opted in. Off unless turned on.</p>
          </div>
          <Badge variant={on ? "default" : "secondary"}>{state.setting.enabled ? "On for the workspace" : on ? "On for some teams/offices" : "Off"}</Badge>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}

        {isAdmin && (
          <div className="space-y-2 rounded border p-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={state.setting.enabled} disabled={busy} onChange={(e) => run(() => setCoordinatedPostingSwitch({ enabled: e.target.checked }))} />
              Allow coordinated posting across authorized agent channels (whole workspace)
            </label>
            {state.teams.map((t) => (
              <label key={t.id} className="ml-4 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={state.setting.team_ids.includes(t.id)} disabled={busy}
                  onChange={(e) => run(() => setCoordinatedPostingSwitch({ teamIds: e.target.checked ? [...state.setting.team_ids, t.id] : state.setting.team_ids.filter((x) => x !== t.id) }))} />
                Team: {t.name}
              </label>
            ))}
            {state.offices.map((o) => (
              <label key={o.id} className="ml-4 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={state.setting.office_ids.includes(o.id)} disabled={busy}
                  onChange={(e) => run(() => setCoordinatedPostingSwitch({ officeIds: e.target.checked ? [...state.setting.office_ids, o.id] : state.setting.office_ids.filter((x) => x !== o.id) }))} />
                Office: {o.name}
              </label>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium">My accounts</p>
          {state.myAccounts.length === 0 && <p className="text-xs text-muted-foreground">You have no connected accounts.</p>}
          {state.myAccounts.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 rounded border p-2 text-sm">
              <div>
                <span className="font-medium capitalize">{a.platform}</span> {a.accountName ? `· ${a.accountName}` : ""}
                <p className="text-xs text-muted-foreground">{a.verdict.why}</p>
              </div>
              {a.verdict.route === "publish" ? (
                <div className="flex items-center gap-2">
                  <label className="flex items-center gap-1 text-xs">
                    <input type="checkbox" checked={a.autoApprove} disabled={busy || !a.optedIn}
                      onChange={(e) => run(() => setMyDestinationOptIn({ accountId: a.id, optIn: true, acceptReach: a.acceptReach, autoApprove: e.target.checked }))} />
                    Post approved items without asking me
                  </label>
                  <Button size="sm" variant={a.optedIn ? "outline" : "default"} disabled={busy} onClick={() => run(() => setMyDestinationOptIn({ accountId: a.id, optIn: !a.optedIn }))}>
                    {a.optedIn ? "Opt out" : "Opt in"}
                  </Button>
                </div>
              ) : <Badge variant="secondary">{a.verdict.route === "manual_share" ? "Manual share only" : "Not available"}</Badge>}
            </div>
          ))}
        </div>

        {isAdmin && on && (
          <div className="space-y-2 rounded border p-3">
            <p className="text-sm font-medium">Coordinate an approved post</p>
            <select className="w-full rounded border p-1 text-sm" value={postId} onChange={(e) => { setPostId(e.target.value); setPlan(null) }}>
              <option value="">Choose an approved post…</option>
              {state.approvedPosts.map((p) => <option key={p.id} value={p.id}>{p.platform}: {p.excerpt}</option>)}
            </select>
            <div className="flex gap-2">
              <select className="rounded border p-1 text-sm" value={reachKind} onChange={(e) => { setReachKind(e.target.value as "tenant" | "team" | "office"); setReachRef(""); setPlan(null) }}>
                <option value="tenant">Whole workspace</option>
                <option value="team">A team</option>
                <option value="office">An office</option>
              </select>
              {reachKind !== "tenant" && (
                <select className="flex-1 rounded border p-1 text-sm" value={reachRef} onChange={(e) => { setReachRef(e.target.value); setPlan(null) }}>
                  <option value="">Choose…</option>
                  {(reachKind === "team" ? state.teams : state.offices).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                </select>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" disabled={busy || !postId} onClick={async () => { setBusy(true); try { setPlan(await previewCoordinatedPost({ sourcePostId: postId, reach: reach() })) } finally { setBusy(false) } }}>Preview destinations</Button>
              <Button size="sm" disabled={busy || !plan || !plan.ok || !plan.destinations.some((d) => d.route === "publish")} onClick={async () => { setBusy(true); try { setPlan(await launchCoordinatedPost({ sourcePostId: postId, reach: reach() })) } finally { setBusy(false) } }}>Schedule to opted-in accounts</Button>
            </div>
            {plan && !plan.ok && <p className="text-sm text-red-600">{plan.error}</p>}
            {plan && plan.ok && (
              <ul className="space-y-1 text-xs">
                {plan.launched && <li className="font-medium">{plan.staged} post(s) scheduled. Each is checked again just before it is sent.</li>}
                {plan.notes.map((n, i) => <li key={`n${i}`} className="text-muted-foreground">{n}</li>)}
                {plan.destinations.map((d) => (
                  <li key={d.accountId}>
                    <Badge variant={d.route === "publish" ? "default" : "secondary"}>{d.route === "publish" ? "Will post" : d.route === "manual_share" ? "Manual share" : d.route === "duplicate" ? "Already sent" : "Won't post"}</Badge>{" "}
                    {d.ownerName ?? "Agent"} · <span className="capitalize">{d.platform}</span>{d.accountName ? ` (${d.accountName})` : ""} — {d.why}
                    {d.export && <span className="block text-muted-foreground">Share text: {d.export.text.slice(0, 140)}</span>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
