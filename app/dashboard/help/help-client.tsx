"use client"

import { useState } from "react"
import Link from "next/link"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import { Badge } from "@/components/ui/badge"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger, DialogFooter } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import {
  Search, MessageCircle, Phone, Mail, FileText, HelpCircle,
  ExternalLink, ShieldCheck, BookOpen, Users, ThumbsUp, Clock, Plus, ShieldAlert, ArrowRight,
} from "lucide-react"
import { useToast } from "@/hooks/use-toast"
import {
  searchHelp, getHelpArticle, voteArticleHelpful, createSupportTicket,
} from "@/app/actions/support"
import {
  TICKET_CATEGORIES, TICKET_PRIORITIES,
  type HelpArticle, type SupportTicket, type TicketLane,
} from "@/lib/support/ticket-constants"
import { useTransition } from "react"
import { replyToMyTicket, getMyTicketThread, rateMyTicket } from "@/app/actions/support"
import type { TicketThread as Thread } from "@/lib/support/support-thread"

// TOMBSTONE: app/dashboard/help/ticket-thread.tsx merged here (its one importer); this file is the survivor.
// Tenant-side ticket conversation — view the support thread + reply, from the help UI. Two-way with the
// platform support console.

/** CSAT: one 1–5 rating after resolution — feeds the support quality rollup. */
function RateTicket({ ticketId, onRated }: { ticketId: string; onRated: () => void }) {
  const [hover, setHover] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()
  function rate(n: number) {
    setErr(null)
    start(async () => {
      const r = await rateMyTicket({ ticketId, rating: n })
      if (!r.ok) { setErr(r.error ?? "Failed"); return }
      onRated()
    })
  }
  return (
    <div className="rounded border border-emerald-200 bg-emerald-50/50 p-2">
      <p className="text-xs font-medium mb-1">How did we do? Rate this ticket:</p>
      <div className="flex items-center gap-1">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} disabled={pending} onClick={() => rate(n)} onMouseEnter={() => setHover(n)} onMouseLeave={() => setHover(0)}
            className={"text-lg leading-none " + (n <= hover ? "opacity-100" : "opacity-40")} aria-label={`Rate ${n} of 5`}>
            ⭐
          </button>
        ))}
      </div>
      {err && <p className="text-xs text-red-600 mt-1">{err}</p>}
    </div>
  )
}

export function TicketThread({ ticketId }: { ticketId: string }) {
  const [open, setOpen] = useState(false)
  const [thread, setThread] = useState<Thread | null>(null)
  const [body, setBody] = useState("")
  const [err, setErr] = useState<string | null>(null)
  const [pending, start] = useTransition()

  function toggle() {
    const next = !open
    setOpen(next)
    if (next && !thread) getMyTicketThread(ticketId).then(setThread)
  }
  function reply() {
    if (!body.trim()) return
    setErr(null)
    start(async () => {
      const r = await replyToMyTicket({ ticketId, body })
      if (!r.ok) { setErr(r.error ?? "Failed"); return }
      setBody("")
      const t = await getMyTicketThread(ticketId); setThread(t)
    })
  }

  return (
    <div className="mt-2">
      <button onClick={toggle} className="text-xs font-medium text-indigo-600 hover:underline">
        {open ? "Hide conversation" : "View conversation & reply"}
      </button>
      {open && (
        <div className="mt-2 space-y-2">
          {thread?.triage?.answerDelivered && (
            <p className="text-[11px] text-indigo-700">The AI pointed you to matching help articles (see your notifications); a person will follow up on this ticket.</p>
          )}
          {thread === null ? (
            <p className="text-xs text-muted-foreground">Loading…</p>
          ) : thread.messages.length === 0 ? (
            <p className="text-xs text-muted-foreground">No replies yet.</p>
          ) : thread.messages.map((m) => (
            <div key={m.id} className={"rounded border p-2 text-sm " + (m.authorKind === "staff" ? "bg-indigo-50/60 border-indigo-200" : "bg-white")}>
              <p className="text-[11px] font-medium text-muted-foreground mb-0.5">{m.authorKind === "staff" ? "Support" : "You"} · {new Date(m.createdAt).toLocaleString()}</p>
              <p className="whitespace-pre-wrap">{m.body}</p>
            </div>
          ))}
          {thread && (thread.status === "resolved" || thread.status === "closed") && thread.satisfactionRating == null && (
            <RateTicket ticketId={ticketId} onRated={() => getMyTicketThread(ticketId).then(setThread)} />
          )}
          {thread && thread.satisfactionRating != null && (
            <p className="text-xs text-muted-foreground">You rated this ticket {thread.satisfactionRating}/5. Thanks!</p>
          )}
          <div className="flex items-start gap-2">
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={2} placeholder="Reply to support…" className="flex-1 rounded-md border p-2 text-sm" />
            <button onClick={reply} disabled={pending || !body.trim()} className="rounded-md bg-indigo-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">Send</button>
          </div>
          {err && <p className="text-xs text-red-600">{err}</p>}
        </div>
      )}
    </div>
  )
}


const STATUS_BADGE: Record<string, { label: string; className: string }> = {
  open: { label: "Open", className: "bg-blue-100 text-blue-700 border-blue-200" },
  in_progress: { label: "In Progress", className: "bg-amber-100 text-amber-700 border-amber-200" },
  resolved: { label: "Resolved", className: "bg-emerald-100 text-emerald-700 border-emerald-200" },
  closed: { label: "Closed", className: "bg-gray-100 text-gray-600 border-gray-200" },
}

const EXTERNAL_RESOURCES = [
  { href: "https://www.nar.realtor/", title: "NAR Resources", desc: "National Association of Realtors", icon: FileText },
  { href: "https://www.consumerfinance.gov/owning-a-home/", title: "CFPB Guidelines", desc: "Consumer Financial Protection", icon: ShieldCheck },
  { href: "https://www.hud.gov/topics/fair_housing", title: "Fair Housing", desc: "HUD Fair Housing Resources", icon: Users },
  // Not "Market Insights" — that is the name of an in-app page; an external link says it is one (wave 159 round QZ, lane FQ6).
  { href: "https://www.realtor.com/advice/", title: "Real estate news (external)", desc: "News and advice from realtor.com", icon: BookOpen },
]

/** PURE — the My Tickets tab's label. The count is always shown once the tickets were READ ("My Tickets (0)" — the tab said
 *  nothing at zero, so an agent could not tell whether anything was open); over a refused read there is no number, because
 *  none was counted (wave 159 round QZ, lane FQ6; CLAUDE.md §4 fail closed).
 *  @proofSeam scripts/wave159-fq6-guard.ts drives this pure label; the My Tickets tab below renders it. */
export function myTicketsTabLabel(count: number, readRefused: boolean): string {
  return readRefused ? "My Tickets" : `My Tickets (${count})`
}

/** PURE — what the empty articles card says. Before any search the knowledge base is simply empty (not a failed search);
 *  after one, the search found nothing. Both point at the ticket button in "Still need help?" (wave 159 QZ, lane FG). */
export function helpArticlesEmptyCopy(searchedFor: string | null): string {
  return searchedFor
    ? `No help articles match "${searchedFor}". Try a different search, or raise a ticket.`
    : "Your brokerage hasn't published help articles yet — raise a ticket and support will answer."
}

export function HelpCenterClient({
  brokerageName, supportEmail, supportPhone, initialArticles, initialTickets,
  ticketsError, canRaiseWithPlatform,
}: {
  brokerageName: string | null
  supportEmail: string | null
  supportPhone: string | null
  initialArticles: HelpArticle[]
  initialTickets: SupportTicket[]
  /** Non-null when the ticket read was REFUSED. A refused read is not an empty
   *  list, and rendering it as one is how a permissions failure hides. */
  ticketsError: string | null
  /** Only a brokerage admin may raise the tenant_to_platform lane — the tenant
   *  speaks to the platform as an organisation. Mirrors the RLS INSERT policy. */
  canRaiseWithPlatform: boolean
}) {
  const { toast } = useToast()
  const [query, setQuery] = useState("")
  // The query the CURRENT article list answers — null until a search has run. The empty-list copy keys on this, not on
  // what is typed in the box: "No help articles found. Try a different search" used to show before any search ran.
  const [searchedFor, setSearchedFor] = useState<string | null>(null)
  const [articles, setArticles] = useState<HelpArticle[]>(initialArticles)
  const [searching, setSearching] = useState(false)
  const [tickets, setTickets] = useState<SupportTicket[]>(initialTickets)

  // Article reader dialog
  const [openArticle, setOpenArticle] = useState<{ title: string; content: string } | null>(null)
  const [activeArticleId, setActiveArticleId] = useState<string | null>(null)

  async function handleSearch(e: React.FormEvent) {
    e.preventDefault()
    setSearching(true)
    try { setArticles(await searchHelp(query)); setSearchedFor(query.trim() || null) } finally { setSearching(false) }
  }

  async function openHelp(a: HelpArticle) {
    const full = await getHelpArticle(a.id, a.source)
    if (!full) { toast({ title: "Unavailable", description: "That article could not be opened.", variant: "destructive" }); return }
    setOpenArticle({ title: full.title, content: full.content })
    setActiveArticleId(a.source === "article" ? a.id : null)
  }

  async function vote(helpful: boolean) {
    if (!activeArticleId) return
    await voteArticleHelpful(activeArticleId, helpful)
    toast({ title: "Thanks for the feedback" })
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Header (wave 159 QZ, lane FG): the "Back to Dashboard" button took half a phone's width beside a heading squeezed
          into a 130px column — the breadcrumb and the bottom nav already go back. The Fraud & Trust Network is its own
          "In this workspace" card (an in-app page, not an external reference — lane FQ6), not a clause in this subtitle. */}
      <div className="border-b bg-card">
        <div className="max-w-5xl mx-auto px-4 py-4 sm:px-6">
          <h1 className="text-2xl font-bold">Help &amp; Support</h1>
          <p className="text-sm text-muted-foreground">Search help articles or raise a support ticket with {brokerageName || "your brokerage"}.</p>
        </div>
      </div>

      <div className="max-w-5xl mx-auto px-4 py-6 sm:px-6 sm:py-8">
        <Tabs defaultValue="help" className="space-y-6">
          <TabsList>
            <TabsTrigger value="help" className="gap-1"><HelpCircle className="h-4 w-4" />Help Center</TabsTrigger>
            <TabsTrigger value="tickets" className="gap-1"><MessageCircle className="h-4 w-4" />{myTicketsTabLabel(tickets.length, !!ticketsError)}</TabsTrigger>
          </TabsList>

          {/* ── HELP CENTER ── */}
          <TabsContent value="help" className="space-y-6">
            {/* No dead band above the search box (QZ FQ6): Card's own py-6 sat on top of the content's pt-6. */}
            <Card className="py-0">
              <CardContent className="p-4">
                <form onSubmit={handleSearch} className="relative flex gap-2">
                  <div className="relative flex-1">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input placeholder="Search help…" aria-label="Search help articles" className="pl-10" value={query} onChange={(e) => setQuery(e.target.value)} />
                  </div>
                  <Button type="submit" disabled={searching}>{searching ? "Searching…" : "Search"}</Button>
                </form>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><BookOpen className="h-5 w-5" />Help Articles</CardTitle>
                <CardDescription>{articles.length} article{articles.length === 1 ? "" : "s"} from your brokerage's knowledge base</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {articles.length === 0 ? (
                  <p className="text-sm text-muted-foreground py-4 text-center">
                    {helpArticlesEmptyCopy(searchedFor)}
                  </p>
                ) : (
                  articles.map((a) => (
                    <button
                      key={`${a.source}-${a.id}`}
                      onClick={() => openHelp(a)}
                      className="w-full text-left p-4 rounded-lg border hover:bg-accent/50 transition-colors flex items-start gap-3"
                    >
                      <div className="p-2 rounded-lg bg-primary/10"><FileText className="h-4 w-4 text-primary" /></div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-medium">{a.title}</span>
                          {a.category && <Badge variant="secondary" className="text-xs">{a.category}</Badge>}
                        </div>
                        {/* The excerpt is the article's only description: whole on a phone (all four were cut to "…" at 390),
                            two lines on a wide row (QZ FQ6). */}
                        {a.excerpt && <p className="text-sm text-muted-foreground mt-1 sm:line-clamp-2">{a.excerpt}</p>}
                      </div>
                      {a.helpfulCount > 0 && (
                        <span className="flex items-center gap-1 text-xs text-muted-foreground"><ThumbsUp className="h-3 w-3" />{a.helpfulCount}</span>
                      )}
                    </button>
                  ))
                )}
              </CardContent>
            </Card>

            <Card className="bg-primary/5 border-primary/20">
              <CardHeader>
                <CardTitle className="flex items-center gap-2"><MessageCircle className="h-5 w-5 text-primary" />Still need help?</CardTitle>
                <CardDescription>Raise a ticket and {brokerageName || "your brokerage"} support will answer, or reach them directly.</CardDescription>
              </CardHeader>
              <CardContent className="flex flex-wrap gap-3">
                {/* The primary way to get help, reachable from the tab that opens by default — it used to live only
                    inside My Tickets, while this card and the articles card both pointed at it. */}
                <NewTicketDialog canRaiseWithPlatform={canRaiseWithPlatform} onCreated={(t) => setTickets((cur) => [t, ...cur])} />
                {supportPhone && (
                  <Button variant="outline" asChild><a href={`tel:${supportPhone}`}><Phone className="h-4 w-4 mr-2" aria-hidden />{supportPhone}</a></Button>
                )}
                {supportEmail && (
                  <Button variant="outline" asChild><a href={`mailto:${supportEmail}`}><Mail className="h-4 w-4 mr-2" aria-hidden />{supportEmail}</a></Button>
                )}
              </CardContent>
            </Card>

            {/* IN THIS WORKSPACE (wave 159 round QZ, lane FQ6): the Fraud & Trust Network is a page of this app, so it is not
                listed first under "Helpful external references". */}
            <Card className="gap-3 py-4" data-help-in-app="">
              <CardHeader className="px-4">
                <CardTitle className="text-base">In this workspace</CardTitle>
              </CardHeader>
              <CardContent className="px-4">
                <Link href="/dashboard/fraud-network"
                      className="flex items-center gap-3 p-4 rounded-lg border hover:bg-accent/50 transition-colors">
                  <div className="p-2 rounded-lg bg-muted"><ShieldAlert className="h-4 w-4" /></div>
                  <div className="flex-1"><p className="font-medium">Fraud &amp; Trust Network</p><p className="text-sm text-muted-foreground">Report a scam privately and read shared warnings</p></div>
                  <ArrowRight className="h-4 w-4 text-muted-foreground" />
                </Link>
              </CardContent>
            </Card>

            <Card data-help-external="">
              <CardHeader>
                <CardTitle>Industry Resources</CardTitle>
                <CardDescription>Helpful external references</CardDescription>
              </CardHeader>
              <CardContent className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {EXTERNAL_RESOURCES.map((r) => {
                  const Icon = r.icon
                  return (
                    <a key={r.href} href={r.href} target="_blank" rel="noopener noreferrer"
                       className="flex items-center gap-3 p-4 rounded-lg border hover:bg-accent/50 transition-colors">
                      <div className="p-2 rounded-lg bg-muted"><Icon className="h-4 w-4" /></div>
                      <div className="flex-1"><p className="font-medium">{r.title}</p><p className="text-sm text-muted-foreground">{r.desc}</p></div>
                      <ExternalLink className="h-4 w-4 text-muted-foreground" />
                    </a>
                  )
                })}
              </CardContent>
            </Card>
          </TabsContent>

          {/* ── MY TICKETS ── */}
          <TabsContent value="tickets" className="space-y-4">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold">My Support Tickets</h2>
                <p className="text-sm text-muted-foreground">Track requests you've raised with support.</p>
              </div>
              <NewTicketDialog canRaiseWithPlatform={canRaiseWithPlatform} onCreated={(t) => setTickets((cur) => [t, ...cur])} />
            </div>

            {ticketsError ? (
              <Card><CardContent className="py-10 text-center text-red-600">
                Could not load your tickets: {ticketsError}
              </CardContent></Card>
            ) : tickets.length === 0 ? (
              <Card><CardContent className="py-10 text-center text-muted-foreground">
                You haven't raised any tickets yet.
              </CardContent></Card>
            ) : (
              <div className="space-y-2">
                {tickets.map((t) => {
                  const badge = STATUS_BADGE[t.status] ?? STATUS_BADGE.open
                  return (
                    <Card key={t.id}>
                      <CardContent className="py-4 flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-medium">{t.subject}</span>
                            {t.category && <Badge variant="secondary" className="text-xs">{t.category}</Badge>}
                            <Badge variant="outline" className="text-xs capitalize">{t.priority}</Badge>
                          </div>
                          {t.description && <p className="text-sm text-muted-foreground mt-1 line-clamp-2">{t.description}</p>}
                          <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
                            <Clock className="h-3 w-3" />{new Date(t.createdAt).toLocaleDateString()}
                          </p>
                          <TicketThread ticketId={t.id} />
                        </div>
                        <Badge className={badge.className}>{badge.label}</Badge>
                      </CardContent>
                    </Card>
                  )
                })}
              </div>
            )}
          </TabsContent>
        </Tabs>
      </div>

      {/* Article reader */}
      <Dialog open={!!openArticle} onOpenChange={(o) => !o && setOpenArticle(null)}>
        <DialogContent className="max-w-2xl max-h-[80vh] overflow-y-auto">
          <DialogHeader><DialogTitle>{openArticle?.title}</DialogTitle></DialogHeader>
          <div className="prose prose-sm max-w-none whitespace-pre-wrap leading-relaxed">{openArticle?.content}</div>
          {activeArticleId && (
            <DialogFooter className="sm:justify-start gap-2">
              <span className="text-sm text-muted-foreground self-center">Was this helpful?</span>
              <Button variant="outline" size="sm" onClick={() => vote(true)}><ThumbsUp className="h-4 w-4 mr-1" />Yes</Button>
              <Button variant="outline" size="sm" onClick={() => vote(false)}>No</Button>
            </DialogFooter>
          )}
        </DialogContent>
      </Dialog>
    </div>
  )
}

/**
 * WHO ANSWERS THIS TICKET IS A CHOICE THE SUBMITTER MAKES, AND IT USED NOT TO BE
 * ASKED. Every ticket raised here went to one undifferentiated pile. Under the
 * owner's ruling there are two conversations — this office, or the platform — and
 * the second is admin-class only, so the option only appears for an account that
 * may actually take it.
 */
function NewTicketDialog({
  canRaiseWithPlatform, onCreated,
}: { canRaiseWithPlatform: boolean; onCreated: (t: SupportTicket) => void }) {
  const { toast } = useToast()
  const [open, setOpen] = useState(false)
  const [subject, setSubject] = useState("")
  const [description, setDescription] = useState("")
  const [category, setCategory] = useState<string>("general")
  const [priority, setPriority] = useState<string>("medium")
  const [lane, setLane] = useState<TicketLane>("user_to_brokerage")
  const [submitting, setSubmitting] = useState(false)

  async function submit() {
    if (!subject.trim()) { toast({ title: "Subject required", variant: "destructive" }); return }
    setSubmitting(true)
    try {
      const r = await createSupportTicket({ subject, description, lane, category, priority: priority as (typeof TICKET_PRIORITIES)[number] })
      if (!r.ok) { toast({ title: "Could not create ticket", description: r.error, variant: "destructive" }); return }
      onCreated({
        id: r.id, subject: subject.trim(), description: description.trim() || null,
        status: "open", priority, category, agentId: null,
        lane, vendorId: null, submittedByUserId: null,
        createdAt: new Date().toISOString(), updatedAt: null,
        satisfactionRating: null, satisfactionAt: null, satisfactionComment: null,
      })
      toast({
        title: "Ticket raised",
        description: lane === "tenant_to_platform"
          ? "Platform support will follow up with you."
          : "Your brokerage office will follow up with you.",
      })
      setSubject(""); setDescription(""); setCategory("general"); setPriority("medium")
      setLane("user_to_brokerage"); setOpen(false)
    } finally { setSubmitting(false) }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild><Button><Plus className="h-4 w-4 mr-2" />New ticket</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader><DialogTitle>Raise a support ticket</DialogTitle></DialogHeader>
        <div className="space-y-4">
          {canRaiseWithPlatform && (
            <div className="space-y-1">
              <Label>Who should answer this?</Label>
              <Select value={lane} onValueChange={(v) => setLane(v as TicketLane)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="user_to_brokerage">My brokerage office</SelectItem>
                  <SelectItem value="tenant_to_platform">Platform support</SelectItem>
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1">
            <Label htmlFor="t-subject">Subject</Label>
            <Input id="t-subject" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Brief summary of the issue" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label>Category</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TICKET_CATEGORIES.map((c) => <SelectItem key={c} value={c} className="capitalize">{c.replace("_", " ")}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label>Priority</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TICKET_PRIORITIES.map((p) => <SelectItem key={p} value={p} className="capitalize">{p}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1">
            <Label htmlFor="t-desc">Description</Label>
            <Textarea id="t-desc" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What's happening? Include any steps to reproduce." />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
          <Button onClick={submit} disabled={submitting}>{submitting ? "Submitting…" : "Submit Ticket"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
