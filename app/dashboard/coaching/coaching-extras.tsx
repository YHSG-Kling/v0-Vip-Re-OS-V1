"use client"

// WAVE 159 (lane 159Y4, addendum §2B and §2E) — the three screens the coaching and knowledge doors were missing:
//   · MentorSharePanel      the AGENT gives their assigned mentor a time-boxed look at ONE of their own clients
//   · SharedWithMePanel     the MENTOR reads the redacted card (first name + stage) of a client an agent shared
//   · MyArticlesPanel       an entitled agent or team lead drafts, edits their own draft, and submits it for review
// Every button calls the server action that already holds the rule; this file decides nothing.

import { useState, useTransition } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { readSharedClientCardAction, revokeClientShareAction, shareClientWithMentorAction } from "@/app/actions/onboarding/mentor-session"
import { createKnowledgeDraftAction, submitKnowledgeForReviewAction, updateOwnKnowledgeDraftAction } from "@/app/actions/learning-modules"

export interface ShareableMoment { momentId: string; label: string; mentorName: string }
export interface ShareableContact { id: string; name: string }
export interface LiveShare { momentId: string; contactId: string; contactName: string; mentorName: string; expiresAt: string }
export interface SharedWithMe { momentId: string; contactId: string; agentName: string; topic: string; expiresAt: string }
export interface MyArticle { id: string; title: string; summary: string | null; body: string | null; status: string; teamScoped: boolean }

export function MentorSharePanel({ moments, contacts, liveShares = [] }: { moments: ShareableMoment[]; contacts: ShareableContact[]; liveShares?: LiveShare[] }) {
  const [pending, start] = useTransition()
  const [pick, setPick] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const [ended, setEnded] = useState<Record<string, boolean>>({})
  if ((moments.length === 0 || contacts.length === 0) && liveShares.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Share a client with your mentor</CardTitle>
        <CardDescription>Your mentor sees nothing about a client unless you choose to share it. A share shows a first name and a stage, for 14 days.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {contacts.length > 0 && moments.map((m) => (
          <div key={m.momentId} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted-foreground">{m.label} — with {m.mentorName}</span>
            <select className="rounded-md border bg-background px-2 py-1" value={pick[m.momentId] ?? ""} onChange={(e) => setPick((p) => ({ ...p, [m.momentId]: e.target.value }))}>
              <option value="">Choose one of your clients</option>
              {contacts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Button size="sm" variant="outline" disabled={pending || !pick[m.momentId]} onClick={() => start(async () => {
              const r = await shareClientWithMentorAction(m.momentId, pick[m.momentId])
              setMsg(r.ok ? `Shared until ${new Date(r.expiresAt).toLocaleDateString()}.` : r.error)
            })}>Share</Button>
          </div>
        ))}
        {/* WAVE 159 round Z (ZD3, P14): the revoke door — a share can end before its 14 days are up. */}
        {liveShares.filter((l) => !ended[`${l.momentId}:${l.contactId}`]).map((l) => (
          <div key={`${l.momentId}:${l.contactId}`} className="flex flex-wrap items-center gap-2 text-sm">
            <span>{l.contactName} — shared with {l.mentorName}</span>
            <Badge variant="outline">until {new Date(l.expiresAt).toLocaleDateString()}</Badge>
            <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => {
              const r = await revokeClientShareAction(l.momentId, l.contactId)
              if (r.ok) setEnded((e) => ({ ...e, [`${l.momentId}:${l.contactId}`]: true }))
              setMsg(r.ok ? (r.alreadyEnded ? "That share had already ended." : `Share ended. ${l.mentorName} can no longer see ${l.contactName}.`) : r.error)
            })}>End share</Button>
          </div>
        ))}
        {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
      </CardContent>
    </Card>
  )
}

export function SharedWithMePanel({ items }: { items: SharedWithMe[] }) {
  const [pending, start] = useTransition()
  const [cards, setCards] = useState<Record<string, string>>({})
  if (items.length === 0) return null
  return (
    <Card>
      <CardHeader>
        <CardTitle>Clients shared with you</CardTitle>
        <CardDescription>Agents you mentor chose to show you these clients. Each share expires on its own.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {items.map((i) => {
          const key = `${i.momentId}:${i.contactId}`
          return (
            <div key={key} className="flex flex-wrap items-center gap-2 text-sm">
              <span>{i.agentName} — {i.topic}</span>
              <Badge variant="outline">until {new Date(i.expiresAt).toLocaleDateString()}</Badge>
              <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => {
                const r = await readSharedClientCardAction(i.momentId, i.contactId)
                setCards((c) => ({ ...c, [key]: r.ok ? `${r.card.firstName ?? "Client"} · ${r.card.stage ?? "stage not set"}` : r.error }))
              })}>View</Button>
              {cards[key] && <span className="text-muted-foreground">{cards[key]}</span>}
            </div>
          )
        })}
      </CardContent>
    </Card>
  )
}

const EDITABLE = new Set(["draft", "rejected"])
/** WAVE 159 QZ: the article's status in words (the stored value is a code). */
const ARTICLE_STATUS: Record<string, string> = { draft: "Draft", pending_review: "Waiting for review", published: "Published", rejected: "Declined", archived: "Archived" }

export function MyArticlesPanel({ articles }: { articles: MyArticle[] }) {
  const [pending, start] = useTransition()
  const [list, setList] = useState<MyArticle[]>(articles)
  const [title, setTitle] = useState("")
  const [body, setBody] = useState("")
  const [editing, setEditing] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const reset = () => { setTitle(""); setBody(""); setEditing(null) }
  return (
    // The Weekly Report's "What's working" links here (#your-articles — lane UB: the form sat below the coaching with no link to it).
    <Card id="your-articles" className="scroll-mt-6">
      <CardHeader>
        <CardTitle>Your articles</CardTitle>
        <CardDescription>Write up something that works for you, like a win in your Weekly Report, so your team can learn from it. You save a draft and send it for review; once a reviewer approves it, your team can read it. It stays with your team unless your broker widens it.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Input placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <Textarea placeholder="Write the article (a few paragraphs)" rows={6} value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="flex gap-2">
            <Button size="sm" disabled={pending || title.trim().length < 4 || body.trim().length < 40} onClick={() => start(async () => {
              if (editing) {
                const r = await updateOwnKnowledgeDraftAction(editing, { title, body })
                if (r.ok) { setList((l) => l.map((a) => (a.id === editing ? { ...a, title, body } : a))); reset(); setMsg("Draft updated.") } else setMsg(r.error)
              } else {
                const r = await createKnowledgeDraftAction({ title, body })
                if (r.ok) { setList((l) => [{ id: r.id, title, summary: null, body, status: "draft", teamScoped: r.teamScoped }, ...l]); reset(); setMsg("Draft saved.") } else setMsg(r.error)
              }
            })}>{editing ? "Save changes" : "Save draft"}</Button>
            {editing && <Button size="sm" variant="ghost" onClick={reset}>Cancel</Button>}
          </div>
        </div>
        {list.map((a) => (
          <div key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="font-medium">{a.title}</span>
            <Badge variant="outline">{ARTICLE_STATUS[a.status] ?? "In progress"}</Badge>
            {a.teamScoped && <Badge variant="secondary">Your team</Badge>}
            {EDITABLE.has(a.status) && (
              <>
                <Button size="sm" variant="outline" disabled={pending} onClick={() => { setEditing(a.id); setTitle(a.title); setBody(a.body ?? "") }}>Edit</Button>
                <Button size="sm" disabled={pending} onClick={() => start(async () => {
                  const r = await submitKnowledgeForReviewAction(a.id)
                  if (r.ok) { setList((l) => l.map((x) => (x.id === a.id ? { ...x, status: "pending_review" } : x))); setMsg(`Sent for review by ${r.reviewer}.${r.regulated ? ` It touches regulated ground: ${r.reasons.join("; ")}.` : ""}`) } else setMsg(r.error)
                })}>Submit for review</Button>
              </>
            )}
          </div>
        ))}
        {msg && <p className="text-sm text-muted-foreground">{msg}</p>}
      </CardContent>
    </Card>
  )
}
