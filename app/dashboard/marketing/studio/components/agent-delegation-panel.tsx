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
import { confirmAgentMarketingDelegation, getAgentMarketingDelegations, grantMarketingDelegation, revokeMarketingDelegation, setDelegatedMarketingReview } from "@/lib/marketing/campaign-registry"
import { approveAsset, createAsset, editDelegatedMarketingAsset, getDelegatedMarketingWork, queueDelegatedNewsletterSendAction, rejectAsset, requestDelegatedMarketingEdits, scheduleDelegatedMarketingPost, submitDelegatedMarketingAsset } from "@/app/actions/marketing-studio"
import { createLeadMagnetAction } from "@/app/actions/lead-magnets-actions"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ChevronDown } from "lucide-react"

const KINDS: Array<{ value: string; label: string }> = [
  { value: "graphic", label: "Flyer / graphic" }, { value: "mailer", label: "Postcard / mailer" }, { value: "social_post", label: "Social post" },
  { value: "newsletter", label: "Newsletter" }, { value: "blog", label: "Blog" }, { value: "script", label: "Video / avatar script" },
  { value: "ad_creative", label: "Ad proposal" }, { value: "template", label: "Template" }, { value: "qr", label: "QR art (link = destination)" },
  { value: "lead_magnet", label: "Lead magnet + landing page (draft)" },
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
  // Which of the agent's OWN connected accounts the staff member may queue posts to. A grant that lets staff queue posts names its
  // accounts (D16): with none named there is nowhere they may post, and the queueing door says so.
  const [accounts, setAccounts] = useState<string[]>([])
  const [send, setSend] = useState(false)
  const [spend, setSpend] = useState(false)
  const [expires, setExpires] = useState("")
  const [msg, setMsg] = useState<string | null>(null)
  const refresh = useCallback(async () => { setBoard(await getAgentMarketingDelegations()) }, [])
  useEffect(() => { void refresh() }, [refresh])
  if (!board) return null
  if (!board.success) return <p className="text-xs text-muted-foreground">{board.error}</p>
  if (board.principals.length === 0) return null
  async function grant() {
    if (!principal || !staff) { setMsg("Choose the agent and the staff member."); return }
    if (publish && board!.myPublishAccounts.length === 0) { setMsg("Connect a social account first — there is no account of yours they could queue a post to."); return }
    if (publish && accounts.length === 0) { setMsg("Choose which of your connected accounts they may queue posts to."); return }
    const r = await grantMarketingDelegation({ memberUserId: staff, actsFor: "agent", principalUserId: principal, ops: ["prepare", "edit", "submit", ...(publish ? ["publish"] : []), ...(send ? ["send"] : []), ...(spend ? ["spend"] : [])], expiresAt: expires ? new Date(expires).toISOString() : null, ...(publish ? { connectedAccountIds: accounts } : {}) })
    setMsg(r.success ? "Grant saved." : r.error ?? "The grant was not saved.")
    if (r.success) { setAccounts([]); await refresh() }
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
  // round QZ pass 8 (lane VA): the board says whether it lists the viewer alone (it read one principal as "you" before)
  const isSelf = board.selfOnly === true
  return (
    <Card className="gap-0 py-0">
      {/* round QZ pass 11 (lane YA — reviewer: a whole form under a third-person heading, "Delegated authoring for an agent", shown
          open to the agent it is for, with "You" preselected): ONE line that opens to the form, addressed to the agent themself in
          the second person (selfOnly — the same test as the "You" placeholder below). It stays open while a grant exists, so what
          was granted is in view. Plain words: a "staff member", not a "staff seat". */}
      <details className="group" data-delegation-card="" open={board.grants.length > 0 || undefined}>
        <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-3 px-6 py-3 text-base font-semibold leading-tight [&::-webkit-details-marker]:hidden">
          <span>{isSelf ? "Let a staff member prepare marketing for you" : "Let a staff member prepare marketing for an agent"}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden />
        </summary>
        <CardContent className="space-y-3 pb-5 text-sm">
        {/* round QZ pass 8 (lane VA — reviewer T2): addressed to the agent themself, it said "only the agent can add these three" to the agent. */}
        <CardDescription>{isSelf ? "A staff member you choose prepares, edits and submits pieces in your voice." : "A staff member prepares, edits and submits marketing for one agent, in that agent's voice."} Publishing, sending and spending are separate — {isSelf ? "only you can add them, and you always approve the piece." : "only the agent can add them. The agent always approves the piece."}</CardDescription>
        {board.staff.length === 0 && board.seatConstraint ? (
          <div className="rounded border p-2 text-xs space-y-1">
            <p>No staff member in your workspace can be given access yet.</p>
            <p>{board.seatConstraint.staffSeat.message}</p>
            {!board.seatConstraint.producerSeat.allowed && <p>{board.seatConstraint.producerSeat.message}</p>}
          </div>
        ) : (
          // round QZ pass 11 (lane YA — reviewer, 1440: the third checkbox, the date and Grant dropped to a second row that lined
          // up with nothing): a grid — who and for whom side by side, the three extra rights as one fieldset in even columns, then
          // the end date and Grant on one line.
          <div className="grid gap-3 md:grid-cols-2" data-delegation-form="">
            <Select value={principal} onValueChange={setPrincipal}>
              <SelectTrigger className="w-full" aria-label={isSelf ? "Prepare for" : "Agent"}><SelectValue placeholder={isSelf ? "You" : "Agent"} /></SelectTrigger>
              <SelectContent>{board.principals.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name}</SelectItem>)}</SelectContent>
            </Select>
            <Select value={staff} onValueChange={setStaff}>
              <SelectTrigger className="w-full" aria-label="Staff member"><SelectValue placeholder="Staff member" /></SelectTrigger>
              <SelectContent>{board.staff.map((s) => <SelectItem key={s.userId} value={s.userId}>{s.name} · {s.userType.replace(/_/g, " ")}</SelectItem>)}</SelectContent>
            </Select>
            <fieldset className="md:col-span-2">
              <legend className="text-xs font-medium text-foreground">Also allow <span className="font-normal text-muted-foreground">{isSelf ? "(only you can add these three)" : "(only the agent can add these three)"}</span></legend>
              <div className="grid gap-x-4 sm:grid-cols-3">
                <label className="flex min-h-touch items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={publish} onChange={(e) => { setPublish(e.target.checked); if (!e.target.checked) setAccounts([]) }} /> may queue posts</label>
                <label className="flex min-h-touch items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={send} onChange={(e) => setSend(e.target.checked)} /> may queue newsletter sends</label>
                <label className="flex min-h-touch items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={spend} onChange={(e) => setSpend(e.target.checked)} /> may start paid video renders you approved</label>
              </div>
              {publish && (
                <span className="mt-1 flex flex-wrap items-center gap-2 text-xs rounded border px-2 py-1">
                  <span>to your accounts:</span>
                  {board.myPublishAccounts.length === 0
                    ? <span className="text-muted-foreground">you have no connected social account yet</span>
                    : board.myPublishAccounts.map((a) => (
                      <label key={a.id} className="flex min-h-touch items-center gap-2">
                        <input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={accounts.includes(a.id)} onChange={(e) => setAccounts((cur) => e.target.checked ? [...new Set([...cur, a.id])] : cur.filter((x) => x !== a.id))} /> {a.name} ({a.platform.replace(/_/g, " ")})
                      </label>
                    ))}
                </span>
              )}
            </fieldset>
            <div className="flex flex-wrap items-end gap-3 md:col-span-2">
              {/* round QZ (lane FD): a VISIBLE label — reviewer B could not tell what this date was */}
              <label className="grid gap-1 text-xs font-medium text-foreground">Access ends on
                <Input type="date" className="w-[160px]" value={expires} onChange={(e) => setExpires(e.target.value)} />
              </label>
              {/* round QZ pass 2 (lane FQ2): a full touch target on the date field's line, and an OUTLINE button: delegation is a side
                  tool on the Command tab, and its filled button competed with the page's own primaries (reviewer S2) */}
              <Button variant="outline" onClick={() => void grant()} className="min-h-touch">Grant</Button>
            </div>
          </div>
        )}
        {board.canSetReview && (
          <div className="flex gap-3 text-xs items-center">
            <span>Also require:</span>
            {["team_lead", "compliance"].map((k) => (
              <label key={k} className="flex min-h-touch items-center gap-2"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={board.delegatedReview.includes(k)} onChange={(e) => void toggleReview(k, e.target.checked)} /> {k === "team_lead" ? "team lead review" : "compliance review"}</label>
            ))}
          </div>
        )}
        {msg && <p className="text-xs">{msg}</p>}
        <ul className="space-y-1">{board.grants.map((g) => (
          <li key={g.grantId} className="flex flex-wrap items-center gap-2 text-xs">
            <span>{g.staffName} prepares for {g.principalName} ({g.ops.join(", ")}){g.ops.includes("publish") ? (g.publishAccountIds.length ? ` — may queue posts to ${g.publishAccountIds.length} named account${g.publishAccountIds.length === 1 ? "" : "s"}` : " — no account named yet, so no post can be queued") : ""}{g.expiresAt ? ` until ${g.expiresAt.slice(0, 10)}` : ""}</span>
            {g.revokedAt ? <Badge variant="outline">revoked{g.revokeReason ? `: ${g.revokeReason}` : ""}</Badge> : <Button size="sm" variant="outline" onClick={() => void revoke(g.staffUserId, g.grantId)}>Revoke</Button>}
            {!g.revokedAt && !g.confirmedByAgent && <Button size="sm" variant="outline" onClick={async () => { const r = await confirmAgentMarketingDelegation({ staffUserId: g.staffUserId, grantId: g.grantId }); setMsg(r.success ? "Confirmed — the grant no longer depends on the person who issued it." : r.error ?? "Not confirmed."); if (r.success) await refresh() }}>Confirm (agent)</Button>}
          </li>
        ))}</ul>
        </CardContent>
      </details>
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
  const [fAgent, setFAgent] = useState("")
  const [fKind, setFKind] = useState("")
  const [fState, setFState] = useState("")
  const [fText, setFText] = useState("")
  const refresh = useCallback(async () => { setWork(await getDelegatedMarketingWork({ agentUserId: fAgent || null, kind: fKind || null, state: fState || null, q: fText || null })) }, [fAgent, fKind, fState, fText])
  useEffect(() => { void refresh() }, [refresh])
  if (!work || !work.success) return null
  if (!work.canPrepareFor.length && !work.asPrincipal.length && !work.asTeamLead.length && !work.asOversight.length && !fAgent && !fKind && !fState && !fText) return null
  const say = async (r: { success: boolean; error?: string }, ok: string) => { setMsg(r.success ? ok : r.error ?? "Not saved."); if (r.success) await refresh() }
  async function prepare() {
    if (!agent || !name.trim()) { setMsg("Choose the agent and name the piece."); return }
    const r = kind === "lead_magnet"
      ? await createLeadMagnetAction({ name, magnet_type: "listing_alert", description: text || undefined, publish_state: "draft", for_agent_user_id: agent })
      : await createAsset({ forAgentUserId: agent, assetType: kind as never, assetName: name, previewText: text || undefined, ...(kind === "qr" ? { qrTargetUrl: url } : { assetUrl: url || undefined }) })
    await say(r, "Prepared as a draft in the agent's voice. Submit it when it is ready.")
    if (r.success) { setName(""); setText(""); setUrl("") }
  }
  const schedule = async (id: string) => {
    const platform = window.prompt(`Platform (${PLATFORMS.join(", ")})`, "facebook") ?? ""
    const when = window.prompt("When? (YYYY-MM-DD HH:MM, your local time)") ?? ""
    if (!platform || !when) return
    const at = new Date(when)
    if (Number.isNaN(at.getTime())) { setMsg("That time could not be read — use YYYY-MM-DD HH:MM."); return }
    const scheduledFor = at.toISOString()
    let r = await scheduleDelegatedMarketingPost(id, { platform, scheduledFor })
    // More than one of the agent's accounts on that platform could take it: the door hands back the choices; ask which, then queue to that one.
    if (!r.success && "choices" in r && r.choices?.length) {
      const pick = window.prompt(`${r.error}\n${r.choices.map((c, i) => `${i + 1}. ${c.name}`).join("\n")}\nType the number.`) ?? ""
      const chosen = r.choices[Number(pick) - 1]
      if (!chosen) { setMsg("No account chosen — nothing was queued."); return }
      r = await scheduleDelegatedMarketingPost(id, { platform, scheduledFor, socialAccountId: chosen.id })
    }
    await say(r, "Queued for the agent.")
  }
  const sendNl = async (id: string) => {
    const when = window.prompt("Send when? (YYYY-MM-DD HH:MM, your local time)") ?? ""
    if (!when) return
    await say(await queueDelegatedNewsletterSendAction(id, { sendAt: new Date(when).toISOString() }), "Newsletter queued under the agent's name.")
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
        {r.state === "approved" && role !== "lead" && r.type !== "newsletter" && <Button size="sm" variant="outline" onClick={() => void schedule(r.id)}>Queue post</Button>}
        {r.state === "approved" && role !== "lead" && r.type === "newsletter" && <Button size="sm" variant="outline" onClick={() => void sendNl(r.id)}>Queue send</Button>}
      </div>
      {(r.receipts ?? []).length > 0 && <ul className="text-muted-foreground">{r.receipts.map((x: any) => <li key={x.ref}>{x.channel}: {x.status}{x.delivered != null ? ` · ${x.delivered} delivered` : ""}{x.note ? ` · ${x.note}` : ""}</li>)}</ul>}
      {r.receiptsError && <p className="text-muted-foreground">Delivery evidence could not be read ({r.receiptsError}) — not shown as "nothing sent".</p>}
      <details><summary className="cursor-pointer text-muted-foreground">History ({(r.history ?? []).length})</summary><ul>{(r.history ?? []).map((h: any, i: number) => <li key={i}>{String(h.at).slice(0, 16).replace("T", " ")} · {h.event}{h.reason ? ` — ${h.reason}` : ""}</li>)}</ul></details>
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
        <div className="flex flex-wrap gap-2 items-center text-xs">
          <Input className="w-[180px] h-8" placeholder="Search" value={fText} onChange={(e) => setFText(e.target.value)} />
          <Select value={fAgent || "all"} onValueChange={(v) => setFAgent(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[160px] h-8"><SelectValue placeholder="Agent" /></SelectTrigger>
            <SelectContent><SelectItem value="all">All agents</SelectItem>{work.canPrepareFor.map((p) => <SelectItem key={p.userId} value={p.userId}>{p.name ?? "Agent"}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fKind || "all"} onValueChange={(v) => setFKind(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[160px] h-8"><SelectValue placeholder="Kind" /></SelectTrigger>
            <SelectContent><SelectItem value="all">All kinds</SelectItem>{KINDS.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={fState || "all"} onValueChange={(v) => setFState(v === "all" ? "" : v)}>
            <SelectTrigger className="w-[160px] h-8"><SelectValue placeholder="Status" /></SelectTrigger>
            <SelectContent><SelectItem value="all">All statuses</SelectItem>{Object.entries(STATE_LABEL).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        {msg && <p className="text-xs">{msg}</p>}
        {work.asPreparer.length > 0 && <div><p className="text-xs font-medium">You prepared</p><ul className="space-y-1">{work.asPreparer.map((r: any) => <Row key={r.id} r={r} role="preparer" />)}</ul></div>}
        {work.asPrincipal.length > 0 && <div><p className="text-xs font-medium">Prepared for you</p><ul className="space-y-1">{work.asPrincipal.map((r: any) => <Row key={r.id} r={r} role="principal" />)}</ul></div>}
        {work.asTeamLead.length > 0 && <div><p className="text-xs font-medium">Your team</p><ul className="space-y-1">{work.asTeamLead.map((r: any) => <Row key={r.id} r={r} role="lead" />)}</ul></div>}
        {work.asOversight.length > 0 && <div><p className="text-xs font-medium">Your offices</p><ul className="space-y-1">{work.asOversight.map((r: any) => <Row key={r.id} r={r} role="lead" />)}</ul></div>}
      </CardContent>
    </Card>
  )
}
