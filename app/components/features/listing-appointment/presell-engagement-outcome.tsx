"use client"

/**
 * WAVE 157 (157M.3, owner ruling 6) — the appointment desk's two new cards:
 *   1. WHAT THE SELLER ENGAGED WITH — each fact at its recorded confidence (an open is labelled weak; "delivered" is the provider's
 *      word for the mailbox, not "read"), what rode each touch (the reel, or which authorized alternate), and the seller's own
 *      questions quoted from their replies. Null = not measured, rendered as nothing (never a zero).
 *   2. THE MEETING OUTCOME — the agent records the decision, what was agreed, action items (each with an owner and a date) and open
 *      questions; the journey transitions on that record and the arbiter's proposed follow-on (with its basis) is shown back.
 */
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { toast } from "sonner"
import { recordListingMeetingOutcome, resumeListingPresellDrip, type ListingApptPrepDetail } from "@/app/actions/listing-appointment-copilot"

const DECISIONS: Array<{ value: string; label: string }> = [
  { value: "listing_agreement_signed", label: "Listing agreement signed" },
  { value: "will_list_pending_agreement", label: "Will list — agreement pending" },
  { value: "needs_more_time", label: "Needs more time" },
  { value: "chose_another_agent", label: "Chose another agent" },
  { value: "not_selling", label: "Not selling" },
]

export function PresellEngagementOutcome({ prep }: { prep: ListingApptPrepDetail }) {
  const router = useRouter()
  const [decision, setDecision] = useState("")
  const [agreed, setAgreed] = useState("")
  const [items, setItems] = useState<Array<{ what: string; owner: string; dueDate: string }>>([{ what: "", owner: "", dueDate: "" }])
  const [questions, setQuestions] = useState("")
  const [saving, setSaving] = useState(false)
  const e = prep.engagement
  const recorded = prep.meetingOutcome as null | { decision?: string; agreed?: string; recorded_at?: string; follow_on_proposal?: { optionId?: string; rationale?: string; basis?: string[] } }

  async function save() {
    if (!prep.appointmentId) return
    setSaving(true)
    const res = await recordListingMeetingOutcome({
      appointmentId: prep.appointmentId,
      outcome: { decision: decision as never, agreed, actionItems: items.filter((i) => i.what || i.owner || i.dueDate), openQuestions: questions.split("\n").map((q) => q.trim()).filter(Boolean) },
    })
    setSaving(false)
    if (!res.success) { toast.error(res.error ?? "The outcome was not recorded."); return }
    toast.success("Meeting outcome recorded.")
    router.refresh()
  }

  return (
    <div className="space-y-3">
      {e && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-1.5">
          <p className="text-xs font-semibold text-indigo-900">What the seller engaged with</p>
          <p className="text-[11px] text-muted-foreground">
            {e.counts.accepted} sent (our receipt) · {e.counts.providerDelivered} reported delivered · {e.counts.opened} opened (weak signal) · {e.counts.clicked} clicked{e.counts.videoClicks ? ` (${e.counts.videoClicks} video)` : ""} · {e.counts.portalViewed} viewed in the portal · {e.counts.replies} repl{e.counts.replies === 1 ? "y" : "ies"}
          </p>
          <ul className="text-[11px] space-y-0.5">
            {e.sections.filter((s) => s.accepted || s.video).map((s) => (
              <li key={s.sectionKey}>
                {s.title}: {s.video?.state === "reel_sent" ? "video sent" : s.video?.state === "alternate_sent" ? `went ${s.video.alternate === "branded_card" ? "with the branded card" : "as text"} (no video)` : s.accepted ? "sent" : "not sent"}
                {s.clicked ? ` · clicked ${s.clicked.kind}` : s.opened ? " · opened (weak)" : ""}{s.portalViewedAt ? " · viewed in portal" : ""}
              </li>
            ))}
          </ul>
          {prep.presentation?.presentationId && (
            <Button type="button" variant="outline" size="sm" onClick={async () => {
              const presentationId = prep.presentation?.presentationId
              if (!presentationId) return
              const r = await resumeListingPresellDrip({ presentationId })
              if (!r.success) { toast.error(r.error ?? "Nothing was resumed."); return }
              toast.success(r.resumed ? `Resumed ${r.resumed} held part${r.resumed === 1 ? "" : "s"} — placed on the remaining runway.` : "No part is waiting for you.")
              router.refresh()
            }}>Resume held pre-listing parts</Button>
          )}
          {e.questions.length > 0 && (
            <div>
              <p className="text-[11px] font-semibold">Questions the seller asked (their words)</p>
              <ul className="text-[11px] list-disc pl-4">{e.questions.map((q, i) => <li key={i}>&ldquo;{q.question}&rdquo;</li>)}</ul>
            </div>
          )}
        </div>
      )}

      {prep.appointmentId && (
        <div className="rounded-md bg-white border border-indigo-100 p-3 space-y-2">
          <p className="text-xs font-semibold text-indigo-900">Meeting outcome</p>
          {recorded ? (
            <div className="text-[11px] space-y-1">
              <p>Recorded: {DECISIONS.find((d) => d.value === recorded.decision)?.label ?? recorded.decision} — {recorded.agreed}</p>
              {recorded.follow_on_proposal?.optionId && (
                <p className="text-muted-foreground">Proposed next step: {recorded.follow_on_proposal.optionId.replace(/_/g, " ")} — {recorded.follow_on_proposal.rationale} (based on what you recorded)</p>
              )}
            </div>
          ) : (
            <div className="space-y-2 text-[11px]">
              <select className="w-full border rounded px-2 py-1" value={decision} onChange={(ev) => setDecision(ev.target.value)} aria-label="Decision">
                <option value="">What did the seller decide?</option>
                {DECISIONS.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}
              </select>
              <textarea className="w-full border rounded px-2 py-1" rows={2} placeholder="What was agreed" value={agreed} onChange={(ev) => setAgreed(ev.target.value)} />
              {items.map((it, i) => (
                <div key={i} className="grid grid-cols-3 gap-1">
                  <input className="border rounded px-2 py-1" placeholder="Action item" value={it.what} onChange={(ev) => setItems(items.map((x, j) => j === i ? { ...x, what: ev.target.value } : x))} />
                  <input className="border rounded px-2 py-1" placeholder="Owner" value={it.owner} onChange={(ev) => setItems(items.map((x, j) => j === i ? { ...x, owner: ev.target.value } : x))} />
                  <input className="border rounded px-2 py-1" type="date" value={it.dueDate} onChange={(ev) => setItems(items.map((x, j) => j === i ? { ...x, dueDate: ev.target.value } : x))} aria-label="Due date" />
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" onClick={() => setItems([...items, { what: "", owner: "", dueDate: "" }])}>Add action item</Button>
              <textarea className="w-full border rounded px-2 py-1" rows={2} placeholder="Open questions (one per line)" value={questions} onChange={(ev) => setQuestions(ev.target.value)} />
              <Button type="button" size="sm" disabled={saving || !decision} onClick={save}>{saving ? "Saving…" : "Record outcome"}</Button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
