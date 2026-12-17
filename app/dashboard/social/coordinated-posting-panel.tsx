"use client"

/**
 * Optional "Post to All" (wave 157, lane 157C; owner D17) — the Social page's panel. Who sees which control is decided by the
 * SERVER (getCoordinatedPostingState → viewer), the same answer the doors enforce:
 *   1. the workspace switch "Allow coordinated posting across authorized agent channels" (OFF by default; administrators), the
 *      whole-workspace level and the office / team levels; a team lead sees only their own team's switch;
 *   2. MY accounts — each of my own connections says plainly what it can do; a Facebook connection with no Page chosen offers the
 *      one-step fix (choose one of MY Pages); each can be opted in (or out) by me;
 *   3. preview → launch for an approved post: the REAL destinations, whose copy each carries (their own voice, or the same text),
 *      before anything is sent. Launch only stages; the publish cron re-checks each destination at send time.
 */
import { useCallback, useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import {
  getCoordinatedPostingState, setCoordinatedPostingSwitch, setTeamCoordinatedPosting, setMyDestinationOptIn,
  listMyFacebookPages, chooseMyFacebookPage, previewCoordinatedPost, launchCoordinatedPost,
  getMyHeldSocialPosts, settleHeldSocialPost,
} from "@/app/actions/coordinated-posting"

type State = Extract<Awaited<ReturnType<typeof getCoordinatedPostingState>>, { ok: true }>
type Plan = Awaited<ReturnType<typeof previewCoordinatedPost>>

export function CoordinatedPostingPanel() {
  const [state, setState] = useState<State | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [postId, setPostId] = useState("")
  const [reachKind, setReachKind] = useState<"tenant" | "team" | "office">("tenant")
  const [reachRef, setReachRef] = useState("")
  const [plan, setPlan] = useState<Plan | null>(null)
  const [pages, setPages] = useState<Record<string, Array<{ id: string; name: string; hasInstagram: boolean }>>>({})
  const [held, setHeld] = useState<Array<{ id: string; platform: string; excerpt: string; why: string | null; attemptedAt: string }>>([])
  const [refs, setRefs] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    const r = await getCoordinatedPostingState()
    if (r.ok) { setState(r); setError(null) } else setError(r.error)
    const h = await getMyHeldSocialPosts()
    if (h.ok) setHeld(h.posts)
  }, [])
  useEffect(() => { void load() }, [load])

  const run = async (fn: () => Promise<{ ok: boolean; error?: string }>) => {
    setBusy(true)
    try { const r = await fn(); if (!r.ok) setError(r.error ?? "Not saved."); else await load() } finally { setBusy(false) }
  }
  const reach = () => (reachKind === "tenant" ? { kind: "tenant" as const } : reachKind === "team" ? { kind: "team" as const, teamId: reachRef } : { kind: "office" as const, officeId: reachRef })

  if (!state) return error ? <p className="text-sm text-muted-foreground">{error}</p> : null
  const s = state.setting
  const { isAdmin, ledTeamIds } = state.viewer
  const teamOn = (id: string) => s.enabled && !s.off_team_ids.includes(id) && (s.tenant_wide || s.team_ids.includes(id))
  const canLaunch = s.enabled && (isAdmin || ledTeamIds.some(teamOn))

  return (
    <Card>
      <CardContent className="space-y-4 p-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold">Coordinated posting (Post to All)</h3>
            <p className="text-xs text-muted-foreground">Share an approved post on other agents&apos; channels — only where each owner opted in. Off unless turned on.</p>
          </div>
          <Badge variant={s.enabled ? "default" : "secondary"}>{!s.enabled ? "Off" : s.tenant_wide ? "On for the workspace" : "On for some teams/offices"}</Badge>
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}

        {held.length > 0 && (
          <div className="space-y-2 rounded border border-amber-300 p-3">
            <p className="text-sm font-medium">Posts waiting on your check</p>
            <p className="text-xs text-muted-foreground">We could not confirm with the platform whether these went out. Look at the account, then tell us what you found — they are never re-sent on a guess.</p>
            {held.map((h) => (
              <div key={h.id} className="space-y-1 rounded border p-2 text-xs">
                <div><span className="font-medium capitalize">{h.platform}</span> · {h.excerpt}</div>
                {h.why && <div className="text-muted-foreground">{h.why}</div>}
                <div className="flex flex-wrap items-center gap-2">
                  <input className="min-w-[14rem] flex-1 rounded border p-1" placeholder="Link or id of the live post" value={refs[h.id] ?? ""} onChange={(e) => setRefs((x) => ({ ...x, [h.id]: e.target.value }))} />
                  <Button size="sm" disabled={busy || !(refs[h.id] ?? "").trim()} onClick={() => run(() => settleHeldSocialPost({ postId: h.id, finding: "live", reference: refs[h.id] }))}>It is live</Button>
                  <Button size="sm" variant="outline" disabled={busy} onClick={() => run(() => settleHeldSocialPost({ postId: h.id, finding: "absent" }))}>It is not there — send once</Button>
                </div>
              </div>
            ))}
          </div>
        )}

        {isAdmin && (
          <div className="space-y-2 rounded border p-3">
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={s.enabled} disabled={busy} onChange={(e) => run(() => setCoordinatedPostingSwitch({ enabled: e.target.checked }))} />
              Allow coordinated posting across authorized agent channels
            </label>
            {s.enabled && (
              <label className="ml-4 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={s.tenant_wide} disabled={busy} onChange={(e) => run(() => setCoordinatedPostingSwitch({ tenantWide: e.target.checked }))} />
                For the whole workspace (otherwise only the offices and teams turned on below)
              </label>
            )}
            {s.enabled && state.offices.map((o) => (
              <label key={o.id} className="ml-4 flex items-center gap-2 text-xs">
                <input type="checkbox" checked={!s.off_office_ids.includes(o.id) && (s.tenant_wide || s.office_ids.includes(o.id))} disabled={busy}
                  onChange={(e) => run(() => setCoordinatedPostingSwitch(e.target.checked
                    ? { officeIds: [...s.office_ids, o.id], offOfficeIds: s.off_office_ids.filter((x) => x !== o.id) }
                    : { officeIds: s.office_ids.filter((x) => x !== o.id), offOfficeIds: [...s.off_office_ids, o.id] }))} />
                Office: {o.name}
              </label>
            ))}
          </div>
        )}
        {s.enabled && state.teams.length > 0 && (
          <div className="space-y-1 rounded border p-3">
            {state.teams.map((t) => (
              <label key={t.id} className="flex items-center gap-2 text-xs">
                <input type="checkbox" checked={teamOn(t.id)} disabled={busy} onChange={(e) => run(() => setTeamCoordinatedPosting({ teamId: t.id, on: e.target.checked }))} />
                Team: {t.name}
              </label>
            ))}
          </div>
        )}

        <div className="space-y-2">
          <p className="text-sm font-medium">My accounts</p>
          {state.myAccounts.length === 0 && <p className="text-xs text-muted-foreground">You have no connected accounts.</p>}
          {state.myAccounts.map((a) => (
            <div key={a.id} className="space-y-1 rounded border p-2 text-sm">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="font-medium capitalize">{a.platform}</span> {a.accountName ? `· ${a.accountName}` : ""}
                  <p className="text-xs text-muted-foreground">{a.verdict.why}</p>
                </div>
                {a.verdict.route === "publish" ? (
                  <div className="flex items-center gap-2">
                    <label className="flex items-center gap-1 text-xs">
                      <input type="checkbox" checked={a.autoApprove} disabled={busy || !a.optedIn}
                        onChange={(e) => run(() => setMyDestinationOptIn({ accountId: a.id, optIn: true, acceptReach: a.acceptReach, autoApprove: e.target.checked }))} />
                      Post the approved text without asking me
                    </label>
                    <Button size="sm" variant={a.optedIn ? "outline" : "default"} disabled={busy} onClick={() => run(() => setMyDestinationOptIn({ accountId: a.id, optIn: !a.optedIn }))}>
                      {a.optedIn ? "Opt out" : "Opt in"}
                    </Button>
                  </div>
                ) : a.canChoosePage ? (
                  <Button size="sm" disabled={busy} onClick={async () => { setBusy(true); try { const r = await listMyFacebookPages({ accountId: a.id }); if (r.ok) setPages((p) => ({ ...p, [a.id]: r.pages })); else setError(r.error) } finally { setBusy(false) } }}>Choose a Page</Button>
                ) : <Badge variant="secondary">{a.verdict.route === "manual_share" ? "Manual share only" : "Not available"}</Badge>}
              </div>
              {pages[a.id] && (
                <div className="flex flex-wrap gap-2">
                  {pages[a.id].length === 0 && <span className="text-xs text-muted-foreground">This login manages no Pages.</span>}
                  {pages[a.id].map((p) => (
                    <Button key={p.id} size="sm" variant="outline" disabled={busy || (a.platform === "instagram" && !p.hasInstagram)}
                      onClick={() => run(async () => { const r = await chooseMyFacebookPage({ accountId: a.id, pageId: p.id }); if (r.ok) setPages((x) => { const n = { ...x }; delete n[a.id]; return n }); return r })}>
                      {p.name}{a.platform === "instagram" && !p.hasInstagram ? " (no Instagram linked)" : ""}
                    </Button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>

        {canLaunch && (
          <div className="space-y-2 rounded border p-3">
            <p className="text-sm font-medium">Coordinate an approved post</p>
            <select className="w-full rounded border p-1 text-sm" value={postId} onChange={(e) => { setPostId(e.target.value); setPlan(null) }}>
              <option value="">Choose an approved post…</option>
              {state.approvedPosts.map((p) => <option key={p.id} value={p.id}>{p.platform}: {p.excerpt}</option>)}
            </select>
            <div className="flex gap-2">
              <select className="rounded border p-1 text-sm" value={reachKind} onChange={(e) => { setReachKind(e.target.value as "tenant" | "team" | "office"); setReachRef(""); setPlan(null) }}>
                {isAdmin && <option value="tenant">Whole workspace</option>}
                <option value="team">A team</option>
                {isAdmin && <option value="office">An office</option>}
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
              <Button size="sm" disabled={busy || !plan || !plan.ok || !plan.destinations.some((d) => d.route === "publish")} onClick={async () => { setBusy(true); try { setPlan(await launchCoordinatedPost({ sourcePostId: postId, reach: reach() })) } finally { setBusy(false) } }}>Prepare for opted-in accounts</Button>
            </div>
            {plan && !plan.ok && <p className="text-sm text-red-600">{plan.error}</p>}
            {plan && plan.ok && (
              <ul className="space-y-1 text-xs">
                {plan.launched && <li className="font-medium">{plan.staged} post(s) prepared. Each agent approves their own version; each is checked again just before it is sent.</li>}
                {plan.notes.map((n, i) => <li key={`n${i}`} className="text-muted-foreground">{n}</li>)}
                {plan.destinations.map((d) => (
                  <li key={d.accountId}>
                    <Badge variant={d.route === "publish" ? "default" : "secondary"}>{d.route === "publish" ? (d.copy === "sender_variant" ? "Their own version" : "Same text") : d.route === "manual_share" ? "Manual share" : d.route === "duplicate" ? "Already sent" : "Won't post"}</Badge>{" "}
                    {d.ownerName ?? "Agent"} · <span className="capitalize">{d.platform}</span>{d.accountName ? ` (${d.accountName})` : ""} — {d.why}
                    {d.scheduledFor && d.route === "publish" && <span className="text-muted-foreground"> · {new Date(d.scheduledFor).toLocaleString()}</span>}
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
