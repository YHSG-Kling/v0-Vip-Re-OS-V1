"use client"

// TOMBSTONE (orphan doctrine §1.1, 2026-09-01): the sibling AuditFlagsTab.tsx
// (same directory) was deleted — a never-imported earlier twin of THIS tab.
// Everything it did (list conversation_audit_flags; mark reviewed / escalate /
// dismiss via reviewAuditFlag with resolution notes) this tab already does,
// with more: per-flag status select, bulk actions, runWeeklyAIAudit, and the
// Fair-Housing review card. Its one behavioral difference — notes were
// OPTIONAL on dismiss/review — was superseded laxity, not capability
// (this tab requires notes deliberately), so nothing was merged.

import { useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { reviewAuditFlag, runWeeklyAIAudit } from "@/app/actions/conversation-analytics"
import { analyzeFairHousingRisk } from "@/app/actions/compliance-monitoring" // for FairHousingReviewCard, defined at the end of this file (wave 159 QZ lane FK)

interface AuditFlag {
  id: string
  conversation_id: string
  risk_type: string
  risk_score: number
  explanation: string
  flagged_text: string | null
  recommended_action: string | null
  review_status: string
  created_at: string
  conversation?: {
    contact_id: string | null
    agent_id: string | null
    start_time: string | null
    topics_discussed: string[] | null
  } | null
}

interface ComplianceTabProps {
  flags: AuditFlag[]
  reviewerId: string
  /** Contacts for the Fair-Housing Review card — the restored contact-linked
   *  post-hoc review (analyzeFairHousingRisk, lane F2 2026-08-28). */
  reviewContacts: ReviewContact[]
}

const RISK_TYPE_COLORS: Record<string, string> = {
  fair_housing:            "bg-red-100 text-red-700 border-red-200",
  compliance:              "bg-orange-100 text-orange-700 border-orange-200",
  hallucination:           "bg-yellow-100 text-yellow-700 border-yellow-200",
  missed_opportunity:      "bg-blue-100 text-blue-700 border-blue-200",
  inappropriate_language:  "bg-red-100 text-red-700 border-red-200",
  data_leak:               "bg-red-100 text-red-700 border-red-200",
}

function riskScoreBadge(score: number) {
  if (score >= 8) return "bg-red-600 text-white"
  if (score >= 5) return "bg-orange-700 text-white"
  return "bg-blue-600 text-white"
}

function riskScoreLabel(score: number) {
  if (score >= 8) return "CRITICAL"
  if (score >= 5) return "WARNING"
  return "INFO"
}

function FlagRow({ flag, reviewerId, onUpdated }: { flag: AuditFlag; reviewerId: string; onUpdated: (id: string, newStatus: string, notes: string) => void }) {
  const [status, setStatus] = useState(flag.review_status)
  const [notes, setNotes] = useState("")
  const [showNotes, setShowNotes] = useState(false)
  const [isPending, startTransition] = useTransition()
  const [saved, setSaved] = useState(false)

  function handleStatusChange(val: string) {
    setStatus(val)
    setShowNotes(val === "dismissed" || val === "reviewed")
  }

  function handleSave() {
    if ((status === "dismissed" || status === "reviewed") && !notes.trim()) return
    startTransition(async () => {
      const res = await reviewAuditFlag({
        flagId: flag.id,
        reviewerId,
        status: status as "reviewed" | "dismissed" | "escalated",
        resolutionNotes: notes || undefined,
      })
      if (res.success) {
        setSaved(true)
        onUpdated(flag.id, status, notes)
      }
    })
  }

  const isFH = flag.risk_type === "fair_housing"

  return (
    <div className={`border-l-4 rounded-r-lg bg-card p-4 space-y-3 ${isFH ? "border-l-red-500" : "border-l-orange-400"}`}>
      <div className="flex flex-wrap items-start gap-2">
        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium border ${RISK_TYPE_COLORS[flag.risk_type] ?? "bg-gray-100 text-gray-700 border-gray-200"}`}>
          {isFH && "⚠ "}
          {flag.risk_type.replace(/_/g, " ")}
        </span>
        <span className={`px-2 py-0.5 rounded text-xs font-bold ${riskScoreBadge(flag.risk_score)}`}>
          {riskScoreLabel(flag.risk_score)} · {flag.risk_score}/10
        </span>
        <span className="ml-auto text-xs text-muted-foreground">
          {new Date(flag.created_at).toLocaleDateString()}
        </span>
      </div>

      {flag.flagged_text && (
        <p className="text-sm italic text-muted-foreground border-l-2 border-border pl-3">
          &ldquo;{flag.flagged_text}&rdquo;
        </p>
      )}

      <p className="text-sm text-foreground">{flag.explanation}</p>

      {flag.recommended_action && (
        <p className="text-xs text-muted-foreground">
          <span className="font-medium">Recommended: </span>{flag.recommended_action}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3 pt-1">
        <div className="flex items-center gap-2">
          <label className="text-xs font-medium text-muted-foreground">Status:</label>
          <select
            value={status}
            onChange={(e) => handleStatusChange(e.target.value)}
            disabled={saved}
            className="text-xs border border-border rounded px-2 py-1 bg-background text-foreground"
          >
            <option value="pending">Pending</option>
            <option value="reviewed">Reviewed</option>
            <option value="dismissed">Dismissed</option>
            <option value="escalated">Escalated</option>
          </select>
        </div>
        {!saved && (
          <button
            onClick={handleSave}
            disabled={isPending || (showNotes && !notes.trim())}
            className="text-xs px-3 py-1 bg-primary text-primary-foreground rounded hover:opacity-90 disabled:opacity-40"
          >
            {isPending ? "Saving…" : "Save"}
          </button>
        )}
        {saved && <span className="text-xs text-green-700 font-medium">Saved</span>}
      </div>

      {showNotes && !saved && (
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Resolution notes (required)"
          rows={2}
          className="w-full text-xs border border-border rounded px-2 py-1.5 bg-background text-foreground resize-none"
        />
      )}
    </div>
  )
}

export default function ComplianceTab({ flags, reviewerId, reviewContacts }: ComplianceTabProps) {
  const router = useRouter()
  const [localFlags, setLocalFlags] = useState(flags)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [bulkPending, startBulk] = useTransition()
  // Wired (lane E2 2026-08-28): runWeeklyAIAudit had no caller anywhere — the
  // re-scan that CREATES audit flags was unreachable while this tab reviewed
  // them. The button runs it on demand for the caller's own scope (RLS-bound
  // session client inside the action) and reports the result honestly.
  const [auditPending, startAudit] = useTransition()
  const [auditResult, setAuditResult] = useState<string | null>(null)

  function handleRunAudit() {
    setAuditResult(null)
    startAudit(async () => {
      const res = await runWeeklyAIAudit()
      if (res.success) {
        setAuditResult(`Audited ${res.conversations_audited ?? 0} conversation${(res.conversations_audited ?? 0) === 1 ? "" : "s"}, ${res.flags_created ?? 0} new flag${(res.flags_created ?? 0) === 1 ? "" : "s"}.`)
        router.refresh()
      } else {
        setAuditResult(`Audit failed: ${res.error ?? "unknown error"}`)
      }
    })
  }

  const fairHousingFlags = localFlags.filter(f => f.risk_type === "fair_housing" && f.review_status === "pending")
  const allFlags = localFlags

  function handleUpdated(id: string, newStatus: string, notes: string) {
    setLocalFlags(prev => prev.map(f => f.id === id ? { ...f, review_status: newStatus, resolution_notes: notes } : f))
  }

  function toggleSelect(id: string) {
    setSelectedIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  function handleBulkAction(action: "reviewed" | "escalated") {
    startBulk(async () => {
      await Promise.all(
        Array.from(selectedIds).map(id =>
          reviewAuditFlag({ flagId: id, reviewerId, status: action })
        )
      )
      setLocalFlags(prev =>
        prev.map(f => selectedIds.has(f.id) ? { ...f, review_status: action } : f)
      )
      setSelectedIds(new Set())
    })
  }

  return (
    <div className="space-y-6">
      {/* Always-visible compliance notice — cannot be dismissed */}
      <div className="rounded-lg border border-orange-400 bg-orange-50 px-4 py-3 text-sm text-orange-800">
        <span className="font-semibold">{"⚠️ Fair Housing Compliance: "}</span>
        All flagged conversations require review within 24 hours of flagging. Violations must be reported to the supervising broker.
      </div>

      {/* Fair-Housing Review — contact-linked post-hoc review of one
          communication. Findings land in compliance_flags (the command
          center's flagged-content queue), distinct from the conversation
          audit flags reviewed below. */}
      <FairHousingReviewCard contacts={reviewContacts} />

      {/* Run the last-7-days compliance re-scan on demand */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          onClick={handleRunAudit}
          disabled={auditPending}
          className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded hover:opacity-90 disabled:opacity-40"
        >
          {auditPending ? "Running audit…" : "Run AI audit (last 7 days)"}
        </button>
        {auditResult && <span className="text-xs text-muted-foreground">{auditResult}</span>}
      </div>

      {/* Fair Housing section */}
      <section>
        <div className="flex items-center gap-2 mb-3">
          <h3 className="text-sm font-semibold text-foreground">Fair Housing Flags</h3>
          <span className="inline-flex items-center justify-center h-5 min-w-5 px-1.5 rounded-full bg-red-600 text-white text-[10px] font-bold">
            {fairHousingFlags.length}
          </span>
        </div>

        {fairHousingFlags.length === 0 ? (
          <p className="text-sm text-muted-foreground py-4 text-center border border-border rounded-lg">
            No pending fair housing flags.
          </p>
        ) : (
          <div className="space-y-3">
            {fairHousingFlags.map(flag => (
              <FlagRow key={flag.id} flag={flag} reviewerId={reviewerId} onUpdated={handleUpdated} />
            ))}
          </div>
        )}
      </section>

      {/* All Flags table */}
      <section>
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-sm font-semibold text-foreground">
            All Flags
            <span className="ml-2 text-muted-foreground font-normal">({allFlags.length})</span>
          </h3>
          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">{selectedIds.size} selected</span>
              <button
                onClick={() => handleBulkAction("reviewed")}
                disabled={bulkPending}
                className="text-xs px-3 py-1 bg-green-700 text-white rounded hover:opacity-90 disabled:opacity-40"
              >
                Mark Reviewed
              </button>
              <button
                onClick={() => handleBulkAction("escalated")}
                disabled={bulkPending}
                className="text-xs px-3 py-1 bg-orange-700 text-white rounded hover:opacity-90 disabled:opacity-40"
              >
                Escalate to Broker
              </button>
            </div>
          )}
        </div>

        {allFlags.length === 0 ? (
          <p className="text-sm text-muted-foreground py-8 text-center border border-border rounded-lg">
            No audit flags found.
          </p>
        ) : (
          <div className="rounded-lg border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 w-8">
                      <input
                        type="checkbox"
                        onChange={(e) => {
                          if (e.target.checked) setSelectedIds(new Set(allFlags.map(f => f.id)))
                          else setSelectedIds(new Set())
                        }}
                        checked={selectedIds.size === allFlags.length && allFlags.length > 0}
                        className="rounded"
                      />
                    </th>
                    {["Risk Type","Score","Flagged Text","Explanation","Recommended Action","Status","Date"].map(h => (
                      <th key={h} className="px-3 py-2 text-left text-xs font-medium whitespace-nowrap">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {allFlags.map(flag => (
                    <tr key={flag.id} className={`hover:bg-muted/40 transition-colors ${selectedIds.has(flag.id) ? "bg-muted/20" : ""}`}>
                      <td className="px-3 py-2">
                        <input
                          type="checkbox"
                          checked={selectedIds.has(flag.id)}
                          onChange={() => toggleSelect(flag.id)}
                          className="rounded"
                        />
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium border ${RISK_TYPE_COLORS[flag.risk_type] ?? "bg-gray-100 text-gray-700 border-gray-200"}`}>
                          {flag.risk_type.replace(/_/g, " ")}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <span className={`px-1.5 py-0.5 rounded text-xs font-bold ${riskScoreBadge(flag.risk_score)}`}>
                          {flag.risk_score}
                        </span>
                      </td>
                      <td className="px-3 py-2 max-w-[180px]">
                        {flag.flagged_text
                          ? <span className="italic text-muted-foreground text-xs truncate block">&ldquo;{flag.flagged_text}&rdquo;</span>
                          : <span className="text-muted-foreground text-xs">—</span>}
                      </td>
                      <td className="px-3 py-2 max-w-[200px]">
                        <span className="text-xs text-foreground line-clamp-2">{flag.explanation}</span>
                      </td>
                      <td className="px-3 py-2 max-w-[180px]">
                        <span className="text-xs text-muted-foreground line-clamp-2">{flag.recommended_action ?? "—"}</span>
                      </td>
                      <td className="px-3 py-2">
                        <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium capitalize ${
                          flag.review_status === "pending"   ? "bg-yellow-100 text-yellow-700" :
                          flag.review_status === "escalated" ? "bg-orange-100 text-orange-700" :
                          flag.review_status === "reviewed"  ? "bg-green-100 text-green-700" :
                                                               "bg-gray-100 text-gray-600"
                        }`}>
                          {flag.review_status}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs text-muted-foreground whitespace-nowrap">
                        {new Date(flag.created_at).toLocaleDateString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </section>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/dashboard/communications/intelligence/components/FairHousingReviewCard.tsx (wave 159 QZ lane FK, import
// budget) — the contact-linked fair-housing review card, the one door for analyzeFairHousingRisk. Its only renderer was this
// tab; it is a local component now (was the file's default export), otherwise byte-for-byte, and ReviewContact stays
// exported here for IntelligenceClient.tsx. useState / useTransition and the action are imported above. Its header:
//
// The door for app/actions/compliance-monitoring.ts:analyzeFairHousingRisk
// (restored by owner ruling, lane F2 2026-08-28) — the CONTACT-LINKED post-hoc
// fair-housing review. An agent or reviewer pastes a communication that
// already happened with a specific contact and gets a coaching/audit verdict;
// the finding is filed as a compliance_flags row (status "flagged") that the
// compliance command center's Flagged Content Queue lists and resolves.
// Identity and tenant are session-derived inside the action — this form sends
// only WHICH contact, WHAT KIND of communication, and the text.

export interface ReviewContact {
  id: string
  name: string
}

const INTERACTION_TYPES = [
  { value: "email", label: "Email" },
  { value: "sms", label: "Text message" },
  { value: "call_transcript", label: "Call transcript" },
  { value: "note", label: "Note" },
  { value: "other", label: "Other" },
] as const

type InteractionType = (typeof INTERACTION_TYPES)[number]["value"]

interface ReviewResult {
  riskScore: number
  severity: "critical" | "high" | "medium"
  protectedClassMentioned: boolean
  steeringDetected: boolean
  flaggedPhrases: string[]
  explanation: string
  recommendation: string
}

const SEVERITY_STYLES: Record<ReviewResult["severity"], string> = {
  critical: "bg-red-600 text-white",
  high: "bg-orange-700 text-white",
  medium: "bg-yellow-400 text-black",
}

function FairHousingReviewCard({ contacts }: { contacts: ReviewContact[] }) {
  const [contactId, setContactId] = useState("")
  const [interactionType, setInteractionType] = useState<InteractionType>("email")
  const [text, setText] = useState("")
  const [result, setResult] = useState<ReviewResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  function handleRun() {
    setError(null)
    setResult(null)
    startTransition(async () => {
      try {
        const res = await analyzeFairHousingRisk({
          contactId,
          interactionType,
          communicationText: text,
        })
        if (!res.success) {
          setError(("error" in res && res.error) || "The review could not be completed.")
          return
        }
        setResult(res as ReviewResult & { success: true })
      } catch (err: any) {
        setError(err?.message ?? "The review could not be completed.")
      }
    })
  }

  return (
    <div className="rounded-lg border border-border bg-card p-4 space-y-3">
      <div>
        <h3 className="text-sm font-semibold text-foreground">Fair-Housing Review</h3>
        <p className="text-xs text-muted-foreground mt-0.5">
          Post-hoc review of a specific communication with a contact. A flagged finding is filed to
          the compliance command center&rsquo;s flagged-content queue for officer review.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Contact</label>
          <select
            value={contactId}
            onChange={(e) => setContactId(e.target.value)}
            className="w-full text-sm border border-border rounded px-2 py-1.5 bg-background text-foreground"
          >
            <option value="">Select a contact…</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1">
          <label className="text-xs font-medium text-muted-foreground">Communication type</label>
          <select
            value={interactionType}
            onChange={(e) => setInteractionType(e.target.value as InteractionType)}
            className="w-full text-sm border border-border rounded px-2 py-1.5 bg-background text-foreground"
          >
            {INTERACTION_TYPES.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium text-muted-foreground">Communication text</label>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder="Paste the message, note, or transcript exactly as it was sent or said…"
          className="w-full text-sm border border-border rounded px-2 py-1.5 bg-background text-foreground resize-y"
        />
      </div>

      <button
        onClick={handleRun}
        disabled={isPending || !contactId || !text.trim()}
        className="text-xs px-3 py-1.5 bg-primary text-primary-foreground rounded hover:opacity-90 disabled:opacity-40"
      >
        {isPending ? "Reviewing…" : "Run fair-housing review"}
      </button>

      {error && <p className="text-xs text-destructive">{error}</p>}

      {result && (
        <div className="rounded-md border border-border p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`px-2 py-0.5 rounded text-xs font-bold ${SEVERITY_STYLES[result.severity]}`}>
              {result.severity.toUpperCase()} · {Math.round(result.riskScore * 100)}%
            </span>
            {result.protectedClassMentioned && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                protected class mentioned
              </span>
            )}
            {result.steeringDetected && (
              <span className="text-xs px-2 py-0.5 rounded-full bg-red-100 text-red-700 border border-red-200">
                steering detected
              </span>
            )}
          </div>
          {result.flaggedPhrases.length > 0 && (
            <p className="text-xs text-muted-foreground">
              <span className="font-medium">Flagged phrases: </span>
              {result.flaggedPhrases.join("; ")}
            </p>
          )}
          {result.explanation && <p className="text-sm text-foreground">{result.explanation}</p>}
          {result.recommendation && (
            <p className="text-xs text-muted-foreground">
              <span className="font-medium">Recommended: </span>
              {result.recommendation}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            This finding was filed to the compliance flagged-content queue for officer review.
          </p>
        </div>
      )}
    </div>
  )
}
