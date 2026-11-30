"use client"

// WAVE 157 (lane 157B) — PREPARE MARKETING FOR ONE AGENT, inside the existing Marketing Studio (Content command tab).
// Owner: "the office staff should be able to prepare marketing for an individual agent … a solo agent can also have office
// staff preparing the marketing." Two cards over the server doors — nothing here decides anything:
//   · Delegated authoring — the agent (or their lead / an admin over them) grants a staff seat prepare / edit / submit, and
//     only the agent may add publish; revoke keeps the evidence. With no staff seat, the REAL plan seat constraint is shown.
//   · Prepared for an agent — the staff member prepares a piece in the agent's voice, edits and submits it; the agent approves,
//     requests edits or rejects with a reason; an approved piece can be queued as a scheduled post. Privately "Prepared by";
//     to customers "From <agent>".

import { useCallback, useEffect, useState } from "react"
import { getAgentMarketingDelegations, grantMarketingDelegation, revokeMarketingDelegation, setDelegatedMarketingReview } from "@/lib/marketing/campaign-registry"
import { approveAsset, createAsset, editDelegatedMarketingAsset, getDelegatedMarketingWork, rejectAsset, requestDelegatedMarketingEdits, scheduleDelegatedMarketingPost, submitDelegatedMarketingAsset } from "@/app/actions/marketing-studio"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"

const KINDS: Array<{ value: string; label: string }> = [
  { value: "graphic", label: "Flyer / graphic" }, { value: "mailer", label: "Postcard / mailer" }, { value: "social_post", label: "Social post" },
  { value: "newsletter", label: "Newsletter" }, { value: "blog", label: "Blog" }, { value: "script", label: "Video / avatar script" },
  { value: "ad_creative", label: "Ad proposal" }, { value: "template", label: "Template" },
]
const PLATFORMS = ["facebook", "instagram", "linkedin", "google_business", "twitter", "pinterest", "tiktok", "youtube"]
const STATE_LABEL: Record<string, string> = { draft: "Draft", submitted: "Waiting for approval", changes_requested: "Edits requested", approved: "Approved", rejected: "Rejected" }

export default function AgentDelegationPanel() {
  return (
    <div className="space-y-4">
      <GrantCard />
      <WorkCard />
    </div>
  )
}

function GrantCard() {
  type Board = Awaited<ReturnType<typeof getAgentMarketingDelegations>>
  const [board, setBoard] = useState<Board | null>(null)
  const [principal, setPrincipal] = useState("")
  const [staff, setStaff] = useState("")
  const [publish, setPublish] = useState(false)
  const [expires, setExpires] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const refresh = useCallback(async () => { setBoard(await getAgentMarketingDelegations()) }, [])
  useEffect(() => { void refresh() }, [refresh])
  if (!board) return null
  if (!board.success) return <p className="text-xs text-muted-foreground">{board.error}</p>
  if (board.principals.length === 0) return null
  async function grant() {
    if (!principal || !staff) { setMsg("Choose the agent and the staff member."); return }
    const r = await grantMarketingDelegation({ memberUserId: staff, actsFor: "agent", principalUserId: principal, ops: publish ? ["prepare", "edit", "submit", "publish"] : ["prepare", "edit", "submit"], expiresAt: expires ? new Date(expires).toISOString() : null })
    setMsg(r.success ? "Grant saved." : r.error ?? "The grant was not saved.")
    if (r.success) await refresh()
  }
  async function revoke(staffUserId: string, grantId: string) {
    const reason = window.prompt("Why is this grant being revoked? (kept with the record)") ?? ""
    const r = await revokeMarketingDelegation({ memberUserId: staffUserId, actsFor: "agent", grantId, reason })
    setMsg(r.success ? `Grant revoked.${"returnedPosts" in r && r.returnedPosts ? ` ${r.returnedPosts} queued post(s) returned to the agent.` : ""}` : r.error ?? "The grant was not revoked.")
    if (r.success) await refresh()
  }
  async function toggleReview(kind: string, on: boolean) {
    const next = on ? [...new Set([...board!.delegatedReview, kind])] : board!.delegatedReview.filter((k) => k !== kind)
    const r = await setDelegatedMarketingReview(next)
    setMsg(r.success ? "Review requirement saved." : r.error ?? "Not saved.")
    if (r.success) await refresh()
  }
  const isSelf = board.principals.length === 1
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Delegated authoring for an agent</CardTitle>
        <CardDescription>Let a staff seat prepare, edit and submit marketing for one agent, in that agent&apos;s voice. Publishing, sending and spending are separate — only the agent can add them. The agent always approves the piece.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {board.staff.length === 0 && board.seatConstraint ? (
          <div className="rounded border p-2 text-xs space-y-1">
            <p>No staff seat in your workspace can be granted yet.</p>
            <p>{board.seatConstraint.staffSeat.message}</p>
            {!board.seatConstraint.producerSeat.allowed && <p>{board.seatConstraint.producerSeat.message}</p>}
          </div>
        ) : (
          <div className="flex flex-wrap gap-2 items-center">
            <Select value={principal} onValueChange={setPrincipal}>
              <SelectTrigger className="w-[200px]"><SelectValue placeholder={isSelf ? "You" : "Agent"} /></SelectTrigger>
              <SelectContent>{board.principals.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={staff} onValueChange={setStaff}>
              <SelectTrigger className="w-[220px]"><SelectValue placeholder="Staff member" /></SelectTrigger>
              <SelectContent>{board.staff.map((s) => <SelectItem key={s.userId} value={s.userId}>{s.name} · {s.userType.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
            </Select>
            <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={publish} onChange={(e) => setPublish(e.target.checked)} /> may also queue posts (agent only)</label>
            <Input type="date" className="w-[160px]" value={expires} onChange={(e) => setExpires(e.target.value)} aria-label="Expires" />
            <Button size="sm" onClick={() => void grant()}>Grant</Button>
          </div>
        )}
        {board.canSetReview && (
          <div className="flex gap-3 text-xs items-center">
            <span>Also require:</span>
            {["team_lead", "compliance"].map((k) => (
              <label key={k} className="flex items-center gap-1"><input type="checkbox" checked={board.delegatedReview.includes(k)} onChange={(e) => void toggleReview(k, e.target.checked)} /> {k === "team_lead" ? "team lead review" : "compliance review"}</label>
            ))}
          </div>
        )}
        {msg && <p className="text-xs">{msg}</p>}
        <ul className="space-y-1">{board.grants.map((g) => (
          <li key={g.grantId} className="flex flex-wrap items-center gap-2 text-xs">
            <span>{g.staffName} prepares for {g.principalName} ({g.ops.join(", ")}){g.expiresAt ? ` until ${g.expiresAt.slice(0, 10)}` : ""}</span>
            {g.revokedAt ? <Badge variant="outline">revoked{g.revokeReason ? `: ${g.revokeReason}` : ""}</Badge> : <Button size="sm" variant="outline" onClick={() => void revoke(g.staffUserId, g.grantId)}>Revoke</Button>}
          </li>
        ))}</ul>
      </CardContent>
    </Card>
  )
}

function WorkCard() {
  type Work = Awaited<ReturnType<typeof getDelegatedMarketingWork>>
  const [work, setWork] = useState<Work | null>(null)
  const [agent, setAgent] = useState("")
  const [kind, setKind] = useState("graphic")
  const [name, setName] = useState("")
  const [text, setText] = useState("")
  const [url, setUrl] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const refresh = useCallback(async () => { setWork(await getDelegatedMarketingWork()) }, [])
  useEffect(() => { void refresh() }, [refresh])
  if (!work || !work.success) return null
  if (!work.canPrepareFor.length && !work.asPrincipal.length && !work.asTeamLead.length) return null
  const say = async (r: { success: boolean; error?: string }, ok: string) => { setMsg(r.success ? ok : r.error ?? "Not saved."); if (r.success) await refresh() }
  async function prepare() {
    if (!agent || !name.trim()) { setMsg("Choose the agent and name the piece."); return }
    const r = await createAsset({ forAgentUserId: agent, assetType: kind as never, assetName: name, previewText: text || undefined, assetUrl: url || undefined })
    await say(r, "Prepared as a draft in the agent's voice. Submit it when it is ready.")
    if (r.success) { setName(""); setText(""); setUrl("") }
  }
  const schedule = async (id: string) => {
    const platform = window.prompt(`Platform (${PLATFORMS.join(", ")})`, "facebook") ?? ""
    const when = window.prompt("When? (YYYY-MM-DD HH:MM, your local time)") ?? ""
    if (!platform || !when) return
    await say(await scheduleDelegatedMarketingPost(id, { platform, scheduledFor: new Date(when).toISOString() }), "Queued for the agent.")
  }
  const Row = ({ r, role }: { r: any; role: "preparer" | "principal" | "lead" }) => (
    <li className="rounded border p-2 space-y-1 text-xs">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">{r.name}</span><Badge variant="outline">{r.type}</Badge><Badge>{STATE_LABEL[r.state] ?? r.state}</Badge>
        <span className="text-muted-foreground">Prepared by {r.preparedBy} · customers see “{r.publicAttribution}”</span>
      </div>
      {r.previewText && <p className="line-clamp-2">{r.previewText}</p>}
      {r.lastReason && <p className="text-muted-foreground">Note: {r.lastReason}</p>}
      <div className="flex flex-wrap gap-2">
        {role === "preparer" && r.state !== "approved" && <Button size="sm" variant="outline" onClick={async () => { const t = window.prompt("Edit the text", r.previewText ?? ""); if (t !== null) await say(await editDelegatedMarketingAsset(r.id, { previewText: t }), "Edited — any earlier approval no longer applies.") }}>Edit</Button>}
        {role === "preparer" && (r.state === "draft" || r.state === "changes_requested") && <Button size="sm" onClick={async () => say(await submitDelegatedMarketingAsset(r.id), "Submitted to the agent.")}>Submit</Button>}
        {role !== "preparer" && r.state === "submitted" && <Button size="sm" onClick={async () => say(await approveAsset(r.id), "Approval recorded.")}>Approve</Button>}
        {role !== "preparer" && r.state === "submitted" && <Button size="sm" variant="outline" onClick={async () => { const why = window.prompt("What should change?"); if (why) await say(await requestDelegatedMarketingEdits(r.id, why), "Edits requested.") }}>Request edits</Button>}
        {role !== "preparer" && r.state === "submitted" && <Button size="sm" variant="outline" onClick={async () => { const why = window.prompt("Why is it rejected?"); if (why) await say(await rejectAsset(r.id, why), "Rejected.") }}>Reject</Button>}
        {r.state === "approved" && role !== "lead" && <Button size="sm" variant="outline" onClick={() => void schedule(r.id)}>Queue post</Button>}
      </div>
    </li>
  )
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Prepared for an agent</CardTitle>
        <CardDescription>Pieces prepared on an agent&apos;s behalf. The agent sees their own; a team lead sees their team&apos;s; staff see only the agents they currently hold a grant for.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {work.canPrepareFor.length > 0 && (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <Select value={agent} onValueChange={setAgent}>
                <SelectTrigger className="w-[200px]"><SelectValue placeholder="Prepare for…" /></SelectTrigger>
                <SelectContent>{work.canPrepareFor.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name ?? "Agent"}</SelectItem>)}</SelectContent>
              </Select>
              <Select value={kind} onValueChange={setKind}>
                <SelectTrigger className="w-[180px]"><SelectValue /></SelectTrigger>
                <SelectContent>{KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
              </Select>
              <Input className="w-[220px]" placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} />
              <Input className="w-[240px]" placeholder="Image / file link (optional)" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
            <Textarea placeholder="Copy" value={text} onChange={(e) => setText(e.target.value)} />
            <Button size="sm" onClick={() => void prepare()}>Prepare draft</Button>
          </div>
        )}
        {msg && <p className="text-xs">{msg}</p>}
        {work.asPreparer.length > 0 && <div><p className="text-xs font-medium">You prepared</p><ul className="space-y-1">{work.asPreparer.map((r: any) => <Row key={r.id} r={r} role="preparer" />)}</ul></div>}
        {work.asPrincipal.length > 0 && <div><p className="text-xs font-medium">Prepared for you</p><ul className="space-y-1">{work.asPrincipal.map((r: any) => <Row key={r.id} r={r} role="principal" />)}</ul></div>}
        {work.asTeamLead.length > 0 && <div><p className="text-xs font-medium">Your team</p><ul className="space-y-1">{work.asTeamLead.map((r: any) => <Row key={r.id} r={r} role="lead" />)}</ul></div>}
      </CardContent>
    </Card>
  )
}
