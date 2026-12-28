"use client"

import { useState, useTransition } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { CheckCheck, RotateCcw, XCircle, Mail, Phone, Clock, Send, MessageSquarePlus, Loader2, CheckCircle2, History, ChevronDown, ChevronUp } from "lucide-react"
import {
  markShowingCompleted, recordShowingBuyerAgent,
  showingTimeConfirm,
  showingTimeReschedule,
  showingTimeDecline,
} from "@/app/actions/seller-showings"
// Manual-mode cancel (lane E2 2026-08-28: cancelShowing WIRED — the wave-4
// ruling assigned the `cancelled` verb to it, but no surface ever offered it;
// ShowingTime mode declines through the vendor instead).
import { cancelShowing } from "@/app/actions/showings"
import { aiSendShowingConfirmation, aiCollectShowingFeedback, getShowingCommunicationsAction } from "@/app/actions/ai-showing-management"

const STATUS_BADGE: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  scheduled:   { label: "Scheduled",  variant: "secondary" },
  confirmed:   { label: "Confirmed",  variant: "default" },
  completed:   { label: "Completed",  variant: "outline" },
  cancelled:   { label: "Cancelled",  variant: "destructive" },
  rescheduled: { label: "Rescheduled",variant: "secondary" },
  "no-show":   { label: "No Show",    variant: "destructive" },
}

interface Props {
  showings: any[]
  listing: { id: string; address: string }
  brokerageId: string
  agentUserId: string
  mode: { mode: "showingtime" | "manual"; credentialId?: string }
  onUpdate: (showings: any[]) => void
  /** The ONE showing whose "Collect Feedback" is the page's primary button (null = another action is primary). Omitted: the
   *  first completed showing with no feedback (firstShowingNeedingFeedback). */
  primaryFeedbackId?: string | null
  /** Told when a feedback request was created, so the page can move its primary button on. */
  onFeedbackRequested?: (showingId: string) => void
}

/** The fields of a getContacts row the picker prints. `id` is contacts.id (the PK createShowing reads), not contact_id. */
export interface ShowingContact { id: string; first_name: string | null; last_name: string | null; email: string | null; phone?: string | null }

const contactName = (c: ShowingContact) => `${c.first_name ?? ""} ${c.last_name ?? ""}`.trim() || "(no name)"

/**
 * WHO IS TOURING (wave 159 round QZ, lane SC3b): the dialog asked for a "Buyer Contact ID" UUID. The list is
 * app/actions/contacts.ts getContacts — tenant and seat from the session, an agent's own contacts, never the lead pool
 * (CLAUDE.md §5). A refused read says so; it is never drawn as "no contacts".
 */
export function ShowingContactPicker({ contacts, error, query, selected, onQuery, onSelect }: {
  /** null while the first read is out. */
  contacts: ShowingContact[] | null
  error: string | null
  query: string
  selected: ShowingContact | null
  onQuery: (q: string) => void
  onSelect: (c: ShowingContact) => void
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor="showing-contact-search">Buyer (from your contacts)</Label>
      <Input id="showing-contact-search" placeholder="Search by name, email or phone" value={query} onChange={e => onQuery(e.target.value)} />
      {selected && <p className="text-xs font-medium" data-showing-contact-selected="">Selected: {contactName(selected)}</p>}
      {error ? (
        <p role="alert" className="text-xs text-destructive">Your contacts could not be read: {error}</p>
      ) : contacts === null ? (
        <p role="status" className="text-xs text-muted-foreground">Loading your contacts…</p>
      ) : contacts.length === 0 ? (
        <p className="text-xs text-muted-foreground">{query.trim() ? "No contact of yours matches that search." : "You have no contacts yet."}</p>
      ) : (
        <ul className="max-h-40 overflow-y-auto rounded-md border divide-y" aria-label="Your contacts">
          {contacts.map(c => (
            <li key={c.id}>
              <button
                type="button"
                data-contact-id={c.id}
                aria-pressed={selected?.id === c.id}
                onClick={() => onSelect(c)}
                className={`w-full min-h-11 px-3 py-1.5 text-left hover:bg-muted ${selected?.id === c.id ? "bg-muted" : ""}`}
              >
                <span className="block text-sm font-medium">{contactName(c)}</span>
                <span className="block truncate text-xs text-muted-foreground">{c.email || c.phone || "no email or phone on file"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** PURE — the first completed showing that still needs feedback collected (not already requested): the page's next step. */
export function firstShowingNeedingFeedback(showings: readonly any[], requested: ReadonlySet<string> = new Set()): string | null {
  return showings.find((s) => s?.status === "completed" && !(Array.isArray(s.showing_feedback) ? s.showing_feedback.length : s.showing_feedback) && !requested.has(s.id))?.id ?? null
}

export default function ConfirmedShowingsList({ showings, listing, brokerageId, agentUserId, mode, onUpdate, primaryFeedbackId, onFeedbackRequested }: Props) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const [dialog, setDialog] = useState<"complete" | "reschedule" | "decline" | "cancel" | null>(null)
  const [cancelError, setCancelError] = useState<string | null>(null)
  const [declineReason, setDeclineReason] = useState("")
  const [proposedTime, setProposedTime] = useState("")
  const [rescheduleReason, setRescheduleReason] = useState("")
  const [isPending, startTransition] = useTransition()
  // AI confirmation + feedback per showing
  const [sendingConfirmId, setSendingConfirmId] = useState<string | null>(null)
  const [collectingFeedbackId, setCollectingFeedbackId] = useState<string | null>(null)
  const [confirmSent, setConfirmSent] = useState<Set<string>>(new Set())
  // WAVE 159 (lane 159X2, X2-06): a confirmation the dispatcher did not send says so, with its reason — never a silent no-op.
  const [confirmError, setConfirmError] = useState<Record<string, string>>({})
  const [feedbackRequested, setFeedbackRequested] = useState<Set<string>>(new Set())
  const [feedbackError, setFeedbackError] = useState<Record<string, string>>({})
  // Communications timeline (showing_communications reader) — expanded per showing on demand.
  const [openCommsId, setOpenCommsId] = useState<string | null>(null)
  const [commsLoading, setCommsLoading] = useState(false)
  const [comms, setComms] = useState<Record<string, any[]>>({})
  // The showing whose buyer's agent is being recorded (round QZ pass 6, lane TB) — one inline form at a time.
  const [agentFormId, setAgentFormId] = useState<string | null>(null)

  function open(id: string, d: "complete" | "reschedule" | "decline" | "cancel") {
    setActiveId(id)
    setDialog(d)
    setDeclineReason("")
    setProposedTime("")
    setRescheduleReason("")
    setCancelError(null)
  }

  function close() { setDialog(null); setActiveId(null) }

  async function handleSendConfirmation(showingId: string) {
    setSendingConfirmId(showingId)
    try {
      const res = await aiSendShowingConfirmation(showingId)
      if (res.success) {
        setConfirmSent(prev => new Set([...prev, showingId]))
        setConfirmError(prev => { const next = { ...prev }; delete next[showingId]; return next })
      } else {
        setConfirmError(prev => ({ ...prev, [showingId]: String((res as { error?: string | null }).error ?? "The confirmation was not sent.") }))
      }
    } catch (err) {
      console.error("Send confirmation failed:", err)
    } finally {
      setSendingConfirmId(null)
    }
  }

  async function toggleComms(showingId: string) {
    if (openCommsId === showingId) {
      setOpenCommsId(null)
      return
    }
    setOpenCommsId(showingId)
    if (!comms[showingId]) {
      setCommsLoading(true)
      try {
        const res = await getShowingCommunicationsAction(showingId)
        if (res.success) {
          setComms(prev => ({ ...prev, [showingId]: (res as any).communications }))
        }
      } finally {
        setCommsLoading(false)
      }
    }
  }

  // A refusal is SAID beside the button (round QZ, lane FR-D: now the row's primary action, it failed silently — the
  // handler read only `res.success` and a refused request looked like a click that did nothing).
  async function handleCollectFeedback(showingId: string) {
    setCollectingFeedbackId(showingId)
    try {
      const res = await aiCollectShowingFeedback(showingId)
      if (res.success) {
        setFeedbackRequested(prev => new Set([...prev, showingId]))
        onFeedbackRequested?.(showingId)
        setFeedbackError(prev => { const next = { ...prev }; delete next[showingId]; return next })
      } else {
        setFeedbackError(prev => ({ ...prev, [showingId]: String((res as { error?: string | null }).error ?? "The feedback request was not created.") }))
      }
    } catch (err) {
      console.error("Collect feedback failed:", err)
      setFeedbackError(prev => ({ ...prev, [showingId]: "The feedback request could not reach the server. Try again." }))
    } finally {
      setCollectingFeedbackId(null)
    }
  }

  function updateShowing(id: string, patch: any) {
    onUpdate(showings.map((s) => (s.id === id ? { ...s, ...patch } : s)))
  }

  function handleComplete() {
    if (!activeId) return
    startTransition(async () => {
      const res = await markShowingCompleted({
        showingId:   activeId,
        listingId:   listing.id,
        brokerageId,
        agentUserId,
      })
      if (res.success) {
        updateShowing(activeId, { status: "completed" })
        close()
        // TOMBSTONE (wave 103, lane 103C): `awardPointsForAction(agentUserId,
        // "showing_completed")` stood here. markShowingCompleted emits
        // SHOWING_COMPLETED and the event reactor awards it once per showing
        // (lib/gamification/award-points.ts:LIFECYCLE_AWARD_RULES) — a second,
        // client-side award was the double-award shape.
      }
    })
  }

  function handleCancel() {
    if (!activeId) return
    startTransition(async () => {
      const res = await cancelShowing(activeId, declineReason.trim() || undefined)
      if (res.success) {
        updateShowing(activeId, { status: "cancelled" })
        close()
      } else {
        // Left visible in the dialog — a cancel that silently failed would
        // strand a showing the seller believes is off.
        setCancelError(res.error ?? "Could not cancel this showing")
      }
    })
  }

  function handleSTConfirm(showingId: string) {
    if (!mode.credentialId) return
    startTransition(async () => {
      await showingTimeConfirm({ showingId, credentialId: mode.credentialId! })
      updateShowing(showingId, { status: "confirmed" })
    })
  }

  function handleReschedule() {
    if (!activeId || !proposedTime || !mode.credentialId) return
    startTransition(async () => {
      await showingTimeReschedule({
        showingId:     activeId,
        credentialId:  mode.credentialId!,
        proposedTimes: [proposedTime],
        reason:        rescheduleReason,
      })
      updateShowing(activeId, { status: "rescheduled" })
      close()
    })
  }

  function handleDecline() {
    if (!activeId || !declineReason.trim() || !mode.credentialId) return
    startTransition(async () => {
      await showingTimeDecline({
        showingId:    activeId,
        credentialId: mode.credentialId!,
        reason:       declineReason,
      })
      updateShowing(activeId, { status: "cancelled" })
      close()
    })
  }

  const primaryId = primaryFeedbackId !== undefined ? primaryFeedbackId : firstShowingNeedingFeedback(showings, feedbackRequested)

  if (showings.length === 0) {
    return (
      <div className="px-6 py-8 text-center text-sm text-muted-foreground">
        No showings recorded yet.
      </div>
    )
  }

  return (
    <>
      <ul className="divide-y divide-border">
        {showings.map((s) => {
          const badge = STATUS_BADGE[s.status] ?? { label: s.status, variant: "secondary" as const }
          // The row is titled by WHEN the showing was (wave 159 round QZ, lane FR-D): its one completed showing was headed
          // "Buyer's agent not recorded" — a missing field as the title. The buyer's agent is the line under it.
          const at = s.scheduled_at ? new Date(s.scheduled_at) : null
          const displayTime = at && !Number.isNaN(at.getTime())
            ? `${at.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })} · ${at.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`
            : s.scheduled_date
              ? `${s.scheduled_date}${s.scheduled_time ? ` · ${s.scheduled_time}` : ""}`
              : "Time not recorded"
          // The next step on a completed showing with no feedback is to collect it — the filled button (the Feedback
          // Summary card points at it), ONE per page; everywhere else it stays an outline action.
          const feedbackIsNextStep = s.id === primaryId

          return (
            <li key={s.id} className="flex flex-col gap-2 px-6 py-4">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span className="flex items-center gap-1.5 font-medium text-foreground" data-showing-time="">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />{displayTime} showing
                  </span>
                  <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    {/* A stand-in NAME where a fact belongs read as a person called "Unknown Agent" (wave 159 round QZ, lane FE):
                        an unrecorded buyer's agent says so, on the secondary line. */}
                    {s.buyer_agent_name?.trim() ? (
                      <span className="text-foreground">{s.buyer_agent_name.trim()}</span>
                    ) : (
                      <span data-buyer-agent-missing="">
                        Buyer&apos;s agent not recorded
                        {agentFormId !== s.id && (
                          <>
                            {" · "}
                            <button type="button" className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-2 hover:underline sm:min-h-0" onClick={() => setAgentFormId(s.id)} data-add-buyer-agent="">
                              Add buyer&apos;s agent
                            </button>
                          </>
                        )}
                      </span>
                    )}
                    {s.buyer_agent_email && (
                      <span className="flex items-center gap-1">
                        <Mail className="h-3 w-3" />{s.buyer_agent_email}
                      </span>
                    )}
                    {s.buyer_agent_phone && (
                      <span className="flex items-center gap-1">
                        <Phone className="h-3 w-3" />{s.buyer_agent_phone}
                      </span>
                    )}
                  </div>
                </div>
                <Badge variant={badge.variant} className="shrink-0">{badge.label}</Badge>
              </div>

              {agentFormId === s.id && (
                <BuyerAgentForm
                  showingId={s.id}
                  onCancel={() => setAgentFormId(null)}
                  onSaved={(a) => { updateShowing(s.id, { buyer_agent_name: a.name, buyer_agent_email: a.email, buyer_agent_phone: a.phone }); setAgentFormId(null) }}
                />
              )}

              {/* Feedback snippet if present */}
              {s.showing_feedback?.[0]?.ai_summary && (
                <p className="rounded bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                  {s.showing_feedback[0].ai_summary}
                </p>
              )}

              {/* Actions */}
              <div className="flex flex-wrap gap-2">
                {/* AI: Send Confirmation — for scheduled/confirmed showings */}
                {s.status !== "cancelled" && s.status !== "completed" && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={() => handleSendConfirmation(s.id)}
                    disabled={sendingConfirmId === s.id || confirmSent.has(s.id)}
                  >
                    {sendingConfirmId === s.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : confirmSent.has(s.id) ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    {confirmSent.has(s.id) ? "Confirmation e-mailed" : "Send Confirmation"}
                  </Button>
                )}
                {confirmError[s.id] ? <p className="text-xs text-destructive">{confirmError[s.id]}</p> : null}

                {/* AI: Collect Feedback — for completed showings */}
                {(s.status === "completed" || s.status === "confirmed") && (
                  <Button
                    size="sm"
                    variant={feedbackIsNextStep ? "default" : "outline"}
                    className="gap-1.5"
                    data-next-step={feedbackIsNextStep ? "" : undefined}
                    onClick={() => handleCollectFeedback(s.id)}
                    disabled={collectingFeedbackId === s.id || feedbackRequested.has(s.id)}
                  >
                    {collectingFeedbackId === s.id ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : feedbackRequested.has(s.id) ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    ) : (
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                    )}
                    {feedbackRequested.has(s.id) ? "Feedback Requested" : "Collect Feedback"}
                  </Button>
                )}
                {feedbackError[s.id] ? <p className="text-xs text-destructive" role="alert">{feedbackError[s.id]}</p> : null}

                {/* Manual mode */}
                {mode.mode === "manual" && s.status !== "completed" && s.status !== "cancelled" && (
                  <>
                    <Button size="sm" variant="outline" className="gap-1.5" onClick={() => open(s.id, "complete")}>
                      <CheckCheck className="h-3.5 w-3.5" />
                      Mark Completed
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive hover:bg-destructive/10"
                      onClick={() => open(s.id, "cancel")}
                    >
                      <XCircle className="mr-1.5 h-3.5 w-3.5" />
                      Cancel
                    </Button>
                  </>
                )}

                {/* ShowingTime mode */}
                {mode.mode === "showingtime" && (
                  <>
                    {s.status === "scheduled" && (
                      <Button size="sm" onClick={() => handleSTConfirm(s.id)} disabled={isPending}>
                        Confirm
                      </Button>
                    )}
                    {s.status !== "completed" && s.status !== "cancelled" && (
                      <>
                        <Button size="sm" variant="outline" onClick={() => open(s.id, "reschedule")}>
                          <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                          Reschedule
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-destructive hover:bg-destructive/10"
                          onClick={() => open(s.id, "decline")}
                        >
                          <XCircle className="mr-1.5 h-3.5 w-3.5" />
                          Decline
                        </Button>
                      </>
                    )}
                  </>
                )}

                <Button size="sm" variant="ghost" className="gap-1.5" onClick={() => toggleComms(s.id)}>
                  <History className="h-3.5 w-3.5" />
                  Communications
                  {openCommsId === s.id ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </Button>
              </div>

              {/* Communications timeline — showing_communications reader (readerless-write-census). */}
              {openCommsId === s.id && (
                <div className="rounded border bg-muted/20 px-3 py-2 text-xs">
                  {commsLoading && !comms[s.id] ? (
                    <span className="text-muted-foreground">Loading…</span>
                  ) : (comms[s.id]?.length ?? 0) === 0 ? (
                    <span className="text-muted-foreground">No communications sent for this showing yet.</span>
                  ) : (
                    <ul className="space-y-1.5">
                      {comms[s.id].map((c: any) => (
                        <li key={c.id} className="flex items-center gap-2">
                          <Badge variant={c.status === "sent" ? "outline" : "destructive"} className="shrink-0">
                            {c.communication_type}
                          </Badge>
                          <span className="text-muted-foreground">
                            {c.email_content ? "email" : ""}{c.email_content && c.sms_content ? " + " : ""}{c.sms_content ? "sms" : ""}
                          </span>
                          <span className="ml-auto text-muted-foreground shrink-0">
                            {c.sent_at ? new Date(c.sent_at).toLocaleString() : "—"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      {/* Mark Complete modal */}
      <Dialog open={dialog === "complete"} onOpenChange={close}>
        <DialogContent>
          <DialogHeader><DialogTitle>Mark Showing Completed</DialogTitle></DialogHeader>
          <p className="text-sm text-muted-foreground">
            This will mark the showing as completed and send a tokenized feedback link to the buyer's agent.
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={isPending}>Cancel</Button>
            <Button onClick={handleComplete} disabled={isPending}>
              {isPending ? "Saving..." : "Confirm Completion"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Cancel modal (manual mode) */}
      <Dialog open={dialog === "cancel"} onOpenChange={close}>
        <DialogContent>
          <DialogHeader><DialogTitle>Cancel Showing</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-1">
            <Label>Reason (optional)</Label>
            <Textarea
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              rows={2}
              placeholder="Seller unavailable, property under contract, ..."
            />
          </div>
          {cancelError && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded p-2">{cancelError}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={isPending}>Keep Showing</Button>
            <Button variant="destructive" onClick={handleCancel} disabled={isPending}>
              {isPending ? "Cancelling..." : "Cancel Showing"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Reschedule modal (ST) */}
      <Dialog open={dialog === "reschedule"} onOpenChange={close}>
        <DialogContent>
          <DialogHeader><DialogTitle>Reschedule Showing</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1">
              <Label>Proposed Time</Label>
              <Input type="datetime-local" value={proposedTime} onChange={(e) => setProposedTime(e.target.value)} />
            </div>
            <div className="flex flex-col gap-1">
              <Label>Reason (optional)</Label>
              <Textarea value={rescheduleReason} onChange={(e) => setRescheduleReason(e.target.value)} rows={2} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={isPending}>Cancel</Button>
            <Button onClick={handleReschedule} disabled={isPending || !proposedTime}>
              {isPending ? "Sending..." : "Send Reschedule"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Decline modal (ST) */}
      <Dialog open={dialog === "decline"} onOpenChange={close}>
        <DialogContent>
          <DialogHeader><DialogTitle>Decline Showing</DialogTitle></DialogHeader>
          <div className="flex flex-col gap-1">
            <Label>Reason (required)</Label>
            <Textarea value={declineReason} onChange={(e) => setDeclineReason(e.target.value)} rows={3} placeholder="Reason is required by ShowingTime." />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={close} disabled={isPending}>Cancel</Button>
            <Button variant="destructive" onClick={handleDecline} disabled={isPending || !declineReason.trim()}>
              {isPending ? "Declining..." : "Decline Showing"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

/**
 * Round QZ pass 6 (lane TB): the inline form behind "Add buyer's agent" — the showing said "Buyer's agent not recorded" and offered
 * no way to record it, while Collect Feedback goes to that agent. Writes through recordShowingBuyerAgent (app/actions/seller-showings.ts),
 * which gates on the listing's reach and never overwrites an agent already on record; a refusal is printed, never swallowed.
 */
function BuyerAgentForm({ showingId, onSaved, onCancel }: {
  showingId: string
  onSaved: (a: { name: string | null; email: string | null; phone: string | null }) => void
  onCancel: () => void
}) {
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [phone, setPhone] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [saving, startSaving] = useTransition()
  const id = (f: string) => `buyer-agent-${f}-${showingId}`
  function save() {
    setError(null)
    startSaving(async () => {
      const r = await recordShowingBuyerAgent({ showingId, name, email, phone }).catch(() => ({ success: false as const, error: "Could not reach the server — nothing was saved." }))
      if (!r.success) { setError(r.error ?? "The buyer's agent was not saved."); return }
      onSaved(r.buyerAgent)
    })
  }
  return (
    <form className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 sm:grid-cols-3" onSubmit={(e) => { e.preventDefault(); save() }} data-buyer-agent-form="">
      <div className="space-y-1">
        <Label htmlFor={id("name")} className="text-xs">Buyer&apos;s agent</Label>
        <Input id={id("name")} value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" autoComplete="off" required />
      </div>
      <div className="space-y-1">
        <Label htmlFor={id("email")} className="text-xs">Email (feedback goes here)</Label>
        <Input id={id("email")} type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="agent@brokerage.com" autoComplete="off" />
      </div>
      <div className="space-y-1">
        <Label htmlFor={id("phone")} className="text-xs">Phone</Label>
        <Input id={id("phone")} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="off" />
      </div>
      {error && <p className="text-xs text-destructive sm:col-span-3" role="alert">{error}</p>}
      <div className="flex gap-2 sm:col-span-3">
        <Button type="submit" size="sm" disabled={saving || !name.trim()}>
          {saving ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}Save
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel} disabled={saving}>Cancel</Button>
      </div>
    </form>
  )
}
