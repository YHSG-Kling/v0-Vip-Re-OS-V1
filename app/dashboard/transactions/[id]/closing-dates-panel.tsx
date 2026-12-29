"use client"

// app/dashboard/transactions/[id]/closing-dates-panel.tsx
// ─────────────────────────────────────────────────────────────────────────────
// THE CLOSING-DATE MODEL ON THE DEAL (wave 148, lane 148I — owner ruling 21): the contract's deadline and how it is worded
// ("On" vs "On or before"), the anticipated day, and the actual day — three facts, each with its source — plus the one
// door that changes them (recordClosingDateChange): a PROPOSED day moves the anticipated date only (and the panel says what
// the contract would need); an EXECUTED amendment changes the deadline with its reference; the wording is read off the
// executed contract with its reference. The state note names who conducts the closing — the people who decide.
// C33 (wave 149, lane 149G — owner ruling 17): under "on or before" the panel says closing may occur earlier with NO
// amendment (unless the state's sourced rule says otherwise); an unread wording reads "read the contract first", never
// "needs an amendment"; a closed deal's actual day is confirmed from the settlement statement.

import { useEffect, useState, useTransition } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { getClosingDates, recordClosingDateChange, getDealContingencies, recordDealContingencyRemoval } from "@/app/actions/transactions"
import type { ContingencyState, UnderContractLabel } from "@/lib/transactions/contingency-deadlines"
import { CLOSING_DATE_TERMS, CLOSING_DATE_TERMS_LABELS, CLOSING_DATE_CHANGE_KINDS, type ClosingDates, type ClosingDateChangeAssessment, type ClosingDateChangeKind } from "@/lib/transactions/closing-dates"
import { OVERRIDE_REASON_MIN_CHARS } from "@/lib/kernel/status-override"

type Kind = ClosingDateChangeKind
const KIND_LABELS: Record<Kind, string> = {
  anticipated: "Expected closing day (a proposal — the contract is unchanged)",
  executed_amendment: "Executed amendment (every party signed)",
  contract_wording: "Contract wording (on / on or before)",
  actual_confirmation: "Actual closing day (from the settlement statement)",
}
// derived from the ONE vocabulary: a closed deal offers only the actual-day confirmation; an open deal everything else
const CLOSED_KINDS: Kind[] = ["actual_confirmation"]
const OPEN_KINDS: Kind[] = CLOSING_DATE_CHANGE_KINDS.filter((k) => !CLOSED_KINDS.includes(k))

/** The assessment's verdict in words — "unknown" is said as unknown, never as "fine" or as "needs an amendment". */
function verdictLine(a: ClosingDateChangeAssessment): string {
  if (a.requiresExecutedAmendment === "unknown") return "Read the contract's wording first — whether this needs an amendment depends on it"
  if (a.requiresExecutedAmendment) return a.amendmentBasis === "contract_deadline_passed" ? "This needs an executed extension" : a.amendmentBasis === "state_rule" ? "This state requires an executed amendment" : "This needs an executed amendment"
  return "Within the contract as written — no amendment needed"
}

export function ClosingDatesPanel({ transactionId }: { transactionId: string }) {
  const [dates, setDates] = useState<ClosingDates | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [kind, setKind] = useState<Kind>("anticipated")
  const [date, setDate] = useState("")
  const [terms, setTerms] = useState<"on" | "on_or_before" | "">("")
  const [reason, setReason] = useState("")
  const [evidenceRef, setEvidenceRef] = useState("")
  const [assessment, setAssessment] = useState<ClosingDateChangeAssessment | null>(null)
  const [pending, start] = useTransition()

  useEffect(() => {
    let live = true
    getClosingDates(transactionId).then((r) => { if (!live) return; if (r.ok) { setDates(r.dates); if (r.dates.closed) setKind("actual_confirmation") } else setError(r.error) })
    return () => { live = false }
  }, [transactionId])

  const submit = () => {
    setError(null)
    start(async () => {
      const r = await recordClosingDateChange({ transactionId, kind, date: kind === "contract_wording" ? null : date || null, terms: terms || null, reason, evidenceRef: evidenceRef || null })
      if (!r.ok) { setError(r.error); setAssessment(r.assessment ?? null); return }
      setDates(r.dates); setAssessment(r.assessment); setReason(""); setEvidenceRef(""); setDate("")
    })
  }

  const fmt = (d: string | null | undefined) => (d ? new Date(`${d}T12:00:00`).toLocaleDateString() : "—")
  const needsProof = kind !== "anticipated"
  const ready = reason.trim().length >= OVERRIDE_REASON_MIN_CHARS && (!needsProof || evidenceRef.trim().length >= 3) && (kind === "contract_wording" ? !!terms : !!date)

  return (
    <Card>
      <CardHeader className="pb-3"><CardTitle className="text-sm font-medium">Closing dates</CardTitle></CardHeader>
      <CardContent className="space-y-4 text-sm">
        {dates && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <p className="text-muted-foreground">Contract deadline</p>
              <p className="font-medium">{dates.contractual ? `${dates.contractual.terms ? CLOSING_DATE_TERMS_LABELS[dates.contractual.terms] : "Wording not read"} ${fmt(dates.contractual.date)}` : "Not on file"}</p>
              {dates.contractual?.source === "executed_amendment" && <p className="text-xs text-muted-foreground">Amended ({dates.contractual.amendmentRef})</p>}
            </div>
            <div>
              <p className="text-muted-foreground">Expected</p>
              <p className="font-medium">{dates.anticipated ? fmt(dates.anticipated.date) : "—"}</p>
              {dates.anticipated && <p className="text-xs text-muted-foreground">{dates.anticipated.basis === "title_schedule" ? "title / escrow appointment" : dates.anticipated.basis === "contract" ? "the contract's day" : "expected day"}</p>}
            </div>
            <div>
              <p className="text-muted-foreground">Actual</p>
              <p className="font-medium">{dates.actual ? fmt(dates.actual.date) : "Not closed"}</p>
            </div>
          </div>
        )}
        {dates?.earlierClosing && <p className="text-xs text-foreground">{dates.earlierClosing.note}</p>}
        {dates && <p className="text-xs text-muted-foreground">{dates.stateNote.note}</p>}
        {dates?.notes.map((n) => <p key={n} className="text-xs text-amber-800">{n}</p>)}
        {assessment && (
          <div className="rounded-md border p-3 space-y-1">
            <p className="font-medium">{verdictLine(assessment)}</p>
            <p className="text-xs text-muted-foreground">{assessment.explanation}</p>
            <p className="text-xs text-muted-foreground">Coordinate with: {assessment.coordinate.join("; ")}.</p>
          </div>
        )}
        <div className="space-y-2 border-t pt-3">
          <Label htmlFor="closing-kind">Record a change</Label>
          <Select value={kind} onValueChange={(v) => setKind(v as Kind)}>
            <SelectTrigger id="closing-kind"><SelectValue /></SelectTrigger>
            <SelectContent>{(dates?.closed ? CLOSED_KINDS : OPEN_KINDS).map((k) => <SelectItem key={k} value={k}>{KIND_LABELS[k]}</SelectItem>)}</SelectContent>
          </Select>
          {kind !== "contract_wording" && <Input type="date" aria-label="Closing day" value={date} onChange={(e) => setDate(e.target.value)} />}
          {(kind === "executed_amendment" || kind === "contract_wording") && (
            <Select value={terms} onValueChange={(v) => setTerms(v as "on" | "on_or_before")}>
              <SelectTrigger aria-label="Contract wording"><SelectValue placeholder="How the contract words it" /></SelectTrigger>
              <SelectContent>{CLOSING_DATE_TERMS.map((t) => <SelectItem key={t} value={t}>{CLOSING_DATE_TERMS_LABELS[t]}</SelectItem>)}</SelectContent>
            </Select>
          )}
          <Textarea aria-label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Why (at least ${OVERRIDE_REASON_MIN_CHARS} characters)`} />
          {needsProof && <Input aria-label="Document reference" value={evidenceRef} onChange={(e) => setEvidenceRef(e.target.value)} placeholder={kind === "actual_confirmation" ? "The settlement statement / closing file / recorded deed" : "The executed document's id or file name"} />}
          {error && <p className="text-xs text-red-700">{error}</p>}
          <Button size="sm" onClick={submit} disabled={pending || !ready}>{pending ? "Recording…" : "Record"}</Button>
        </div>
      </CardContent>
    </Card>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// THE CONTRACT'S CONTINGENCIES ON THE DEAL (wave 159 round QZ, lane YI — owner ruling 2026-12-26). Each standard contingency the
// contract HAS (its days or deadline on file; financing: not a cash deal) gets "Mark removed"; a recorded removal gets "Undo",
// with a required reason. The one door is recordDealContingencyRemoval (the deal desk gate; the server's clock; counted; ledgered).
// A deadline that passed with no removal stays OPEN — removal is a signed act — and says so. The line under the list is the
// label the listing reads on the public page, the seller's portal and the agent's board (underContractLabel).

type ContingencyView = { states: ContingencyState[]; label: UnderContractLabel; live: boolean }

/** `initial` renders a state already read (the panel otherwise reads its own on mount). */
export function ContingenciesPanel({ transactionId, initial }: { transactionId: string; initial?: ContingencyView }) {
  const [view, setView] = useState<ContingencyView | null>(initial ?? null)
  const [error, setError] = useState<string | null>(null)
  const [undoKind, setUndoKind] = useState<string | null>(null)
  const [reason, setReason] = useState("")
  const [pending, start] = useTransition()

  useEffect(() => {
    if (initial) return
    let live = true
    getDealContingencies(transactionId).then((r) => { if (!live) return; if (r.ok) setView({ states: r.states, label: r.label, live: r.live }); else setError(r.error) })
    return () => { live = false }
  }, [transactionId, initial])

  const record = (kind: string, action: "remove" | "undo") => {
    setError(null)
    start(async () => {
      const r = await recordDealContingencyRemoval({ transactionId, kind, action, reason: action === "undo" ? reason : null })
      if (!r.ok) { setError(r.error); return }
      setView((v) => ({ states: r.states, label: r.label, live: v?.live ?? true })); setUndoKind(null); setReason("")
    })
  }

  const fmt = (d: string | null | undefined) => (d ? new Date(d.length > 10 ? d : `${d}T12:00:00`).toLocaleDateString() : "—")

  return (
    <Card data-contingencies-panel>
      <CardHeader className="pb-3"><CardTitle className="text-sm font-medium">Contingencies</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!view && !error && <p className="text-muted-foreground">Reading the contract&apos;s contingencies…</p>}
        {view?.states.map((s) => (
          <div key={s.kind} className="rounded-md border p-3 space-y-1" data-contingency={s.kind}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-medium">{s.label}</p>
              {view.live && s.open && <Button size="sm" variant="outline" disabled={pending} onClick={() => record(s.kind, "remove")}>Mark removed</Button>}
              {view.live && s.removedAt && undoKind !== s.kind && <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setUndoKind(s.kind); setReason("") }}>Undo</Button>}
            </div>
            <p className="text-xs text-muted-foreground">
              {s.removedAt ? `Removed ${fmt(s.removedAt)}${s.deadline ? ` (deadline ${fmt(s.deadline)})` : ""}`
                : s.open ? `Open${s.deadline ? ` — deadline ${fmt(s.deadline)}` : s.days ? ` — ${s.days} days` : ""}`
                : s.waived ? "Waived in the contract (0 days)"
                : "Not in the contract"}
            </p>
            {s.deadlinePassed && <p className="text-xs font-medium text-amber-800">Deadline passed: record the removal or an extension</p>}
            {undoKind === s.kind && (
              <div className="space-y-2 pt-1">
                <Textarea aria-label={`Why the ${s.label.toLowerCase()} removal is undone`} value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Why (at least ${OVERRIDE_REASON_MIN_CHARS} characters)`} />
                <div className="flex gap-2">
                  <Button size="sm" disabled={pending || reason.trim().length < OVERRIDE_REASON_MIN_CHARS} onClick={() => record(s.kind, "undo")}>{pending ? "Recording…" : "Undo removal"}</Button>
                  <Button size="sm" variant="ghost" disabled={pending} onClick={() => { setUndoKind(null); setReason("") }}>Keep it</Button>
                </div>
              </div>
            )}
          </div>
        ))}
        {view && !view.live && <p className="text-xs text-muted-foreground">This deal is not under contract, so no removal is recorded on it.</p>}
        {view && <p className="text-xs text-muted-foreground">The listing reads: <span className="font-medium text-foreground" data-listing-label>{view.label}</span></p>}
        {error && <p className="text-xs text-red-700">{error}</p>}
      </CardContent>
    </Card>
  )
}
