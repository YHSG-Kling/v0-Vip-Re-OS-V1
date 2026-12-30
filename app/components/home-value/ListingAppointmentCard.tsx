"use client"

/**
 * <ListingAppointmentCard> — THE ≥7-DAY BOOKING, on both surfaces.
 *
 * The owner's ruling: "both the email and the portal will be given a way to
 * schedule a listing appotintment as well which needs to be atleast 7 days out."
 *
 * ONE component, mounted in two places, so the two surfaces cannot drift:
 *   · the seller's own report page (/home-value/result/[requestId]) — where the
 *     email's "Schedule a listing appointment" button lands, no login needed
 *   · the contact portal, inside <HomeValueReportCard> on the portal home
 *
 * It is the ONLY appointment this lane books. "the 7 day floor is only for
 * listing appointments (also called home value appointments)" — the home-value
 * seller's meeting IS the listing appointment: the sit-down where the agent
 * walks the property, presents the pricing strategy and the marketing plan, and
 * asks for the listing. There is no separate earlier "walk-through evaluation"
 * card beside this one any more; that split was retired.
 *
 * The 7-day floor is not enforced here. getListingAppointmentSlots only OFFERS
 * times at or beyond it, and scheduleSellerListingAppointment refuses anything
 * earlier server-side — this component just never shows a time that would be
 * refused, and prints the rule so the seller knows why the first option is a
 * week out rather than thinking the agent has no availability.
 */

import { useEffect, useState } from "react"
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { CalendarClock, CheckCircle2, User, ChevronDown, ChevronUp } from "lucide-react"
import { getListingAppointmentSlots, scheduleSellerListingAppointment, getSellerIntakeForm, submitSellerIntakeAnswers, deferSellerIntakeAnswers } from "@/app/actions/home-value"
import { LISTING_APPOINTMENT_RULE_PLAIN } from "@/lib/home-value/listing-appointment"

interface Slot {
  startAt: string
  endAt: string
  label: string
}

interface AgentOption {
  id: string
  firstName: string
  lastName: string
  profileImageUrl: string | null
  slots: Slot[]
}

interface Props {
  brokerageId: string
  /** The valuation request this card is for: the times offered are its agent's, and no one else's. */
  requestId: string
  contactId: string
  propertyAddress: string
  /** The HOMEOWNER's name — it is stamped on the appointment and told to the agent. */
  contactName: string
  /** WAVE 158 (158E second follow-up): a fresh intake link the agent sent (?intake=… on this page). The seller answers here; the
   *  token is checked on the server (getSellerIntakeForm) — a wrong, rotated or closed one gets the neutral "no longer active". */
  intakeToken?: string | null
}

export function ListingAppointmentCard({
  brokerageId,
  requestId,
  contactId,
  propertyAddress,
  contactName,
  intakeToken: linkedIntakeToken = null,
}: Props) {
  const [agents, setAgents] = useState<AgentOption[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedAgent, setSelectedAgent] = useState<AgentOption | null>(null)
  const [selectedSlot, setSelectedSlot] = useState<Slot | null>(null)
  const [showAllSlots, setShowAllSlots] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const [intakeToken, setIntakeToken] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    getListingAppointmentSlots(brokerageId, requestId).then((res) => {
      if (!live) return
      if (res.success && res.agents?.length) {
        setAgents(res.agents)
        if (res.agents.length === 1) setSelectedAgent(res.agents[0])
      } else {
        setError(
          res.error ??
            "No listing appointment times are open right now — your agent will reach out to find one.",
        )
      }
      setLoading(false)
    })
    return () => {
      live = false
    }
  }, [brokerageId, requestId])

  async function handleBook() {
    if (!selectedAgent || !selectedSlot) return
    setSubmitting(true)
    setError(null)
    const res = await scheduleSellerListingAppointment({
      contactId,
      agentId: selectedAgent.id,
      brokerageId,
      startAt: selectedSlot.startAt,
      endAt: selectedSlot.endAt,
      propertyAddress,
      contactName,
      requestId,
    })
    setSubmitting(false)
    if (res.success) {
      setIntakeToken(res.sellerIntakeToken ?? null)
      setConfirmed(selectedSlot.label)
    } else {
      // Includes the server's ≥7-day refusal when a stale slot list is posted.
      setError(res.error ?? "Booking failed. Please try another time.")
      setSelectedSlot(null)
    }
  }

  // The seller came back through the fresh link their agent sent: the appointment is already booked, so the card is the questions.
  if (linkedIntakeToken && !confirmed) {
    return (
      <Card id="listing-appointment" className="border-indigo-200 bg-indigo-50">
        <CardContent className="py-8 flex flex-col items-center gap-3 text-center">
          <h3 className="text-lg font-semibold text-indigo-900">A few questions before your meeting</h3>
          <SellerIntakeSteps token={linkedIntakeToken} agentFirstName="Your agent" />
        </CardContent>
      </Card>
    )
  }

  if (confirmed) {
    return (
      <Card id="listing-appointment" className="border-indigo-200 bg-indigo-50">
        <CardContent className="py-10 flex flex-col items-center gap-3 text-center">
          <CheckCircle2 className="h-10 w-10 text-indigo-600" />
          <h3 className="text-lg font-semibold text-indigo-900">Listing Appointment Confirmed</h3>
          <p className="text-sm text-indigo-800">
            Your listing appointment is set for <span className="font-semibold">{confirmed}</span>.
          </p>
          <p className="text-xs text-indigo-700">
            {selectedAgent?.firstName} {selectedAgent?.lastName} will send your listing plan ahead of the meeting.
          </p>
          {intakeToken ? <SellerIntakeSteps token={intakeToken} agentFirstName={selectedAgent?.firstName ?? "Your agent"} /> : null}
        </CardContent>
      </Card>
    )
  }

  const visibleSlots = selectedAgent
    ? showAllSlots
      ? selectedAgent.slots
      : selectedAgent.slots.slice(0, 6)
    : []

  return (
    <Card id="listing-appointment" className="border-indigo-200">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <CalendarClock className="h-5 w-5 text-indigo-600" />
          Schedule a Listing Appointment
        </CardTitle>
        <CardDescription>
          The sit-down where you&apos;ll see the pricing strategy and the full marketing plan for{" "}
          {propertyAddress}. We book these {LISTING_APPOINTMENT_RULE_PLAIN} so
          there&apos;s time to prepare your listing plan properly before we meet.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {loading && (
          <div className="space-y-3">
            <Skeleton className="h-12 w-full" />
            <div className="grid grid-cols-2 gap-2">
              {[...Array(4)].map((_, i) => <Skeleton key={i} className="h-10 w-full" />)}
            </div>
          </div>
        )}

        {!loading && error && agents.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-4">{error}</p>
        )}

        {!loading && agents.length > 0 && (
          <>
            {error && (
              <p className="text-sm text-destructive" role="alert">
                {error}
              </p>
            )}

            {agents.length > 1 && (
              <div>
                <p className="text-sm font-medium text-foreground mb-3">Select an Agent</p>
                <div className="flex flex-wrap gap-3">
                  {agents.map((agent) => (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => {
                        setSelectedAgent(agent)
                        setSelectedSlot(null)
                        setShowAllSlots(false)
                      }}
                      className={`flex items-center gap-2 px-4 py-2 rounded-lg border text-sm transition-colors ${
                        selectedAgent?.id === agent.id
                          ? "border-indigo-500 bg-indigo-50 text-indigo-700 font-medium"
                          : "border-border hover:border-indigo-300"
                      }`}
                    >
                      {agent.profileImageUrl ? (
                        <img
                          src={agent.profileImageUrl}
                          alt={`${agent.firstName} ${agent.lastName}`}
                          className="h-6 w-6 rounded-full object-cover"
                        />
                      ) : (
                        <User className="h-4 w-4 text-muted-foreground" />
                      )}
                      {agent.firstName} {agent.lastName}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {agents.length === 1 && selectedAgent && (
              <div className="flex items-center gap-3 p-3 bg-muted/40 rounded-lg">
                {selectedAgent.profileImageUrl ? (
                  <img
                    src={selectedAgent.profileImageUrl}
                    alt={`${selectedAgent.firstName} ${selectedAgent.lastName}`}
                    className="h-10 w-10 rounded-full object-cover border"
                  />
                ) : (
                  <div className="h-10 w-10 rounded-full bg-muted flex items-center justify-center">
                    <User className="h-5 w-5 text-muted-foreground" />
                  </div>
                )}
                <div>
                  <p className="font-medium text-sm text-foreground">
                    {selectedAgent.firstName} {selectedAgent.lastName}
                  </p>
                  <p className="text-xs text-muted-foreground">Listing Agent</p>
                </div>
              </div>
            )}

            {selectedAgent && (
              <div>
                <p className="text-sm font-medium text-foreground mb-1">Select a Time</p>
                <p className="text-xs text-muted-foreground mb-3">
                  {/* The first OFFERED slot is the first eligible day as the server judged it (the same zone the booking uses). */}
                  Listing appointments are {LISTING_APPOINTMENT_RULE_PLAIN}.{visibleSlots[0] ? ` Earliest available: ${visibleSlots[0].label}.` : ""}
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {visibleSlots.map((slot) => (
                    <button
                      key={slot.startAt}
                      type="button"
                      onClick={() => setSelectedSlot(slot)}
                      className={`px-3 py-2 rounded-lg border text-xs text-left transition-colors ${
                        selectedSlot?.startAt === slot.startAt
                          ? "border-indigo-600 bg-indigo-600 text-white font-medium"
                          : "border-border hover:border-indigo-400 text-foreground"
                      }`}
                    >
                      {slot.label}
                    </button>
                  ))}
                </div>

                {selectedAgent.slots.length > 6 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSlots((v) => !v)}
                    className="mt-2 flex items-center gap-1 text-xs text-indigo-700 hover:underline"
                  >
                    {showAllSlots ? (
                      <><ChevronUp className="h-3 w-3" /> Show fewer times</>
                    ) : (
                      <><ChevronDown className="h-3 w-3" /> Show {selectedAgent.slots.length - 6} more times</>
                    )}
                  </button>
                )}
              </div>
            )}

            {selectedSlot && (
              <div className="pt-2 space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant="outline" className="text-xs">{selectedSlot.label}</Badge>
                  <Badge variant="outline" className="text-xs">
                    {selectedAgent?.firstName} {selectedAgent?.lastName}
                  </Badge>
                </div>
                <Button onClick={handleBook} disabled={submitting} className="w-full sm:w-auto">
                  {submitting ? "Booking..." : "Confirm Listing Appointment"}
                </Button>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}

// ── WAVE 158 (lane 158E) — THE SELLER INTAKE, asked right after booking ────────────────────────────────────────────────────
// One question per screen (mobile-safe), every one skippable, "I'll send this later" always available. The questions come from
// the server (lib/cma/seller-upgrades.ts SELLER_INTAKE_QUESTIONS) through the bearer-token action; nothing is pre-filled.
type IntakeQuestion = { key: string; ask: string; why: string; kind: string; choices?: readonly string[] }
type UpgradeRow = { what: string; when: string; cost: string }

const CHOICE_WORDS: Record<string, string> = {
  immediate: "As soon as possible", "1-3_months": "In 1–3 months", "3-6_months": "In 3–6 months", "6-12_months": "In 6–12 months",
  "12+_months": "In more than a year", researching: "Just exploring for now",
  yes: "Yes", not_yet: "Not yet", not_moving_into_another_home: "I'm not moving into another home", prefer_not_to_say: "I'd rather not say",
}

function SellerIntakeSteps({ token, agentFirstName }: { token: string; agentFirstName: string }) {
  const [questions, setQuestions] = useState<IntakeQuestion[] | null>(null)
  const [step, setStep] = useState(0)
  const [text, setText] = useState("")
  const [rows, setRows] = useState<UpgradeRow[]>([{ what: "", when: "", cost: "" }])
  const [delivery, setDelivery] = useState<{ format: string | null; channel: string | null }>({ format: null, channel: null })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const [done, setDone] = useState<null | "finished" | "later">(null)

  useEffect(() => {
    let live = true
    getSellerIntakeForm(token).then((r) => { if (live) { if (r.success) setQuestions(r.questions ?? []); else setMsg(r.error ?? null) } })
    return () => { live = false }
  }, [token])

  if (done) {
    return (
      <p className="mt-4 text-sm text-indigo-900" role="status">
        {done === "finished" ? `Thank you — ${agentFirstName} will use your answers to prepare for your meeting.` : `No problem. You can share this with ${agentFirstName} any time before your meeting.`}
      </p>
    )
  }
  if (!questions) return msg ? <p className="mt-4 text-xs text-indigo-700">{msg}</p> : null
  const q = questions[step]
  if (!q) return null

  const resetInputs = () => { setText(""); setRows([{ what: "", when: "", cost: "" }]); setDelivery({ format: null, channel: null }) }
  const next = () => { resetInputs(); setMsg(null); if (step + 1 >= questions.length) setDone("finished"); else setStep(step + 1) }

  async function save(value: unknown) {
    setBusy(true)
    const r = await submitSellerIntakeAnswers(token, { [q.key]: value })
    setBusy(false)
    if (!r.success) { setMsg(r.error ?? "That wasn't saved. Please try again."); return }
    next()
  }
  async function later() {
    setBusy(true)
    const r = await deferSellerIntakeAnswers(token)
    setBusy(false)
    if (r.success) setDone("later"); else setMsg(r.error ?? null)
  }

  const answerFromInputs = (): unknown => {
    if (q.kind === "upgrades") return rows.filter((r) => r.what.trim()).map((r) => ({ what: r.what, when: r.when || null, cost: r.cost || null }))
    if (q.kind === "delivery") return delivery
    return text
  }
  const canSave = q.kind === "upgrades" ? rows.some((r) => r.what.trim()) : q.kind === "delivery" ? !!(delivery.format || delivery.channel) : q.kind === "choice" ? false : text.trim().length > 0

  return (
    <section className="mt-6 w-full max-w-md rounded-lg bg-white p-4 text-left shadow-sm" aria-labelledby="seller-intake-q">
      <p className="text-xs text-gray-600">Help {agentFirstName} prepare for you — optional, question {step + 1} of {questions.length}</p>
      <h4 id="seller-intake-q" className="mt-1 text-sm font-semibold text-gray-900">{q.ask}</h4>
      <p className="mt-1 text-xs text-gray-600">{q.why}</p>

      {q.kind === "choice" && (
        <div className="mt-3 flex flex-col gap-2">
          {(q.choices ?? []).map((c) => (
            <Button key={c} type="button" variant="outline" size="sm" disabled={busy} className="justify-start" onClick={() => save(c)}>{CHOICE_WORDS[c] ?? c}</Button>
          ))}
        </div>
      )}
      {(q.kind === "text" || q.kind === "year") && (
        <label className="mt-3 block text-xs text-gray-700">
          <span className="sr-only">Your answer</span>
          {q.kind === "year"
            ? <input inputMode="numeric" className="w-full rounded border px-2 py-2 text-sm" placeholder="e.g. 2019" value={text} onChange={(e) => setText(e.target.value)} />
            : <textarea className="w-full rounded border px-2 py-2 text-sm" rows={3} value={text} onChange={(e) => setText(e.target.value)} />}
        </label>
      )}
      {q.kind === "year" && <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => save("not_sure")}>I'm not sure</Button>}
      {q.kind === "upgrades" && (
        <div className="mt-3 flex flex-col gap-3">
          {rows.map((r, i) => (
            <fieldset key={i} className="grid grid-cols-1 gap-2 rounded border p-2">
              <legend className="sr-only">Update {i + 1}</legend>
              <input className="rounded border px-2 py-2 text-sm" placeholder="What you did (e.g. new kitchen counters)" aria-label="What you did" value={r.what} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, what: e.target.value } : x))} />
              <div className="grid grid-cols-2 gap-2">
                <input className="rounded border px-2 py-2 text-sm" placeholder="Roughly when" aria-label="Roughly when" value={r.when} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, when: e.target.value } : x))} />
                <input inputMode="decimal" className="rounded border px-2 py-2 text-sm" placeholder="Rough cost (optional)" aria-label="Rough cost" value={r.cost} onChange={(e) => setRows(rows.map((x, j) => j === i ? { ...x, cost: e.target.value } : x))} />
              </div>
            </fieldset>
          ))}
          <Button type="button" variant="ghost" size="sm" onClick={() => setRows([...rows, { what: "", when: "", cost: "" }])}>Add another</Button>
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => save([])}>I haven't made any updates</Button>
          <p className="text-xs text-gray-600">Receipts or photos? Bring them to the meeting or send them to {agentFirstName}.</p>
        </div>
      )}
      {q.kind === "delivery" && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          {["video", "print", "both"].map((f) => <Button key={f} type="button" size="sm" variant={delivery.format === f ? "default" : "outline"} aria-pressed={delivery.format === f} onClick={() => setDelivery({ ...delivery, format: f })}>{f === "video" ? "Short videos" : f === "print" ? "Printed pages" : "Both"}</Button>)}
          {["email", "text", "mail", "in_person"].map((c) => <Button key={c} type="button" size="sm" variant={delivery.channel === c ? "default" : "outline"} aria-pressed={delivery.channel === c} onClick={() => setDelivery({ ...delivery, channel: c })}>{c === "in_person" ? "In person" : c === "mail" ? "By mail" : c === "text" ? "Text message" : "Email"}</Button>)}
        </div>
      )}

      {msg && <p className="mt-2 text-xs text-red-700" role="alert">{msg}</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        {q.kind !== "choice" && <Button type="button" size="sm" disabled={busy || !canSave} onClick={() => save(answerFromInputs())}>Save and continue</Button>}
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={next}>Skip this question</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={later}>I'll send this later</Button>
      </div>
      {/* WAVE 158 (158J): the notice at collection on the intake screen itself. Each question above says, in plain words, what its
          answer is used for ({q.why}); that is product copy, not the held notice_at_collection draft. */}
      <p className="mt-3 text-[11px] text-gray-600">Your answers are used by {agentFirstName} to prepare your plan; each question says what it is for. <a href="/privacy/request#notice" className="underline underline-offset-2" data-privacy-notice-link="seller_intake">Privacy notice and requests</a></p>
    </section>
  )
}
