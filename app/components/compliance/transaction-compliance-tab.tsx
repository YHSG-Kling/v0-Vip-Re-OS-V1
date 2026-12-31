"use client"

import { useState, useTransition, useMemo } from "react"
import { useRouter } from "next/navigation"
import Link from "next/link"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Checkbox } from "@/components/ui/checkbox"
import { Progress } from "@/components/ui/progress"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  updateComplianceCheck,
  batchPassComplianceChecks,
  type ComplianceCheckStatus,
} from "@/app/actions/transaction-compliance"
import {
  exportAuditTrail,
  monitorTRIDCompliance,
  checkComplianceStatus,
  resolveComplianceAlert,
  createTRIDTimeline,
  updateTRIDMilestone,
  type TridMilestone,
} from "@/app/actions/compliance-monitoring"
import { ActionConfirmSheet } from "@/app/components/action-framework/action-confirm-sheet"
import {
  CheckCircle2,
  XCircle,
  Clock,
  AlertTriangle,
  Filter,
  ExternalLink,
  ShieldCheck,
  ShieldX,
  Loader2,
  AlertOctagon,
  FileDown,
  ScanSearch,
} from "lucide-react"
import { toast } from "sonner"
// WAVE 159 (159K3, COPY-AUDIT.tsv): stored keys are shown through THE one label map (app/components/layout/plain-label.ts), never as written.
import { plainLabel, SEVERITY_LABEL, STAGE_LABEL, WORDS_ONLY } from "@/app/components/layout/plain-label"

interface ComplianceLog {
  id: string
  transaction_id: string
  brokerage_id: string
  check_type: string
  check_label: string
  status: string
  is_blocking: boolean
  checked_at: string | null
  checked_by: string | null
  resolved_at: string | null
  failure_reason: string | null
  created_at: string
  updated_at?: string | null
  transaction?: {
    property_address: string
    stage: string
    agent_id: string
  }
}

/** wave 159 (OC-4): the version a compliance officer edits — the check's last change, else its creation (the server's own rule). */
const versionOfLog = (l: ComplianceLog): string | null => l.updated_at ?? l.created_at ?? null

interface TridViolation {
  type: string
  severity: string
  message?: string
}

interface TridResult {
  compliant: boolean
  violations: TridViolation[]
  checkedAt: string
}

/** One unresolved row from compliance_alerts, as checkComplianceStatus returns it. */
interface ComplianceAlert {
  id: string
  alert_type: string
  severity: string | null
  message: string | null
  created_at: string | null
}

interface ComplianceSummary {
  score: number
  flaggedCount: number
  overallStatus: string
  /**
   * The alerts themselves, not just the COUNT. Until wave 14 this panel showed
   * "3 alerts" and `overallStatus: at_risk` with no way to see or clear any of
   * them — `compliance_alerts.resolved` was read as `false` and written by
   * nobody, so at_risk was permanent and the badge was noise. Listing them is
   * what makes the resolve action reachable.
   */
  alerts: ComplianceAlert[]
}

// ─────────────────────────────────────────────────────────────────────────────
// WAVE 159 (159K3, from 159L FOLLOW-UP): the HELD wire-fraud wording is shown WHERE the check blocks.
// The blocking check `wire_fraud_disclosure` (app/actions/transaction-compliance.ts) had no wording behind it: staff could mark
// it with nothing ever having been shown. Draft 13 is that wording and it is HELD for licensed counsel, so it is shown to STAFF
// here as a DRAFT — labelled, versioned, hashed — never as final legal text, never to the consumer, and viewing it marks
// nothing: this panel has no handler and calls no action. Each line below is copied VERBATIM (markdown source) from
// docs/legal/drafts/v2026-12-04/13-WIRE-FRAUD-WARNING.md §2; scripts/wave159-k3-guard.ts fails if one drifts from the file.
// The [[...]] variables stay unfilled on purpose: a draft is not filled in for a transaction.
// ─────────────────────────────────────────────────────────────────────────────
const WIRE_FRAUD_DRAFT = Object.freeze({
  checkType: "wire_fraud_disclosure",
  version: "v2026-12-04-draft",
  documentId: "VIP-LEGAL-W159-13",
  // agreementContentHash of the draft file, as its register (SUBMITTED-TEXT-SHA256.tsv) records it. The file is never READ by
  // the app (wave159-l §C): the words are copied here and the guard holds the copy to the file.
  sha256: "0281dd0f5ae028854d289d7dfe6911a56775d98f80c8fcbb76418c0e131c77f7",
  heading: "**Protect your money from wire fraud.**",
  intro:
    'Criminals hack or imitate email accounts of real estate agents, title and escrow companies, lenders and attorneys. They send messages that look real, with new or "updated" wiring instructions, sometimes just days before closing. Money wired to a criminal is usually lost for good.',
  points: [
    "**`[[BROKERAGE_LEGAL_NAME]]` and its agents will never send you wiring instructions** by email, text or voicemail, and will never ask you to change instructions you already have.",
    "**Only your title, escrow or closing company gives wiring instructions.** For this transaction that is `[[TITLE_COMPANY_NAME]]`.",
    "**Before you wire any money, call `[[TITLE_COMPANY_NAME]]` at `[[TITLE_COMPANY_VERIFIED_PHONE]]`** or at a number you find yourself on their official website, and confirm the account number, the account name and the amount. Do not use a phone number or link from the email, text or document that sent the instructions.",
    "**Treat any change as fraud until proven otherwise:** a new bank, a new account name, a request to hurry, or a message from an email address that is slightly different.",
    "**After you wire, call again** to confirm the money arrived.",
    "**If you think you were targeted or sent money to the wrong place,** call your bank immediately and ask it to recall the wire, then call `[[TITLE_COMPANY_NAME]]` and us at `[[BROKERAGE_CONTACT_PHONE]]`, and report it to the FBI's Internet Crime Complaint Center.",
  ],
  acknowledgment:
    "I have read this warning. I understand that `[[BROKERAGE_LEGAL_NAME]]` will never send me wiring instructions and that I must verify any wiring instructions by phone with the title or escrow company before sending money.",
})
/** Markdown source → the words (bold and code marks dropped; the words themselves unchanged). */
const draftWords = (md: string): string => md.replace(/\*\*/g, "").replace(/`/g, "")

/** Read-only. Shows the held draft; records nothing, passes nothing. */
function WireFraudDraftPanel({ compact = false }: { compact?: boolean }) {
  const d = WIRE_FRAUD_DRAFT
  return (
    <section
      aria-label="Held draft wording for the wire fraud warning"
      className="mt-2 max-w-2xl whitespace-normal break-words rounded-md border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-50"
      data-wire-fraud-draft={d.version}
    >
      <p className="text-xs font-semibold uppercase tracking-wide">
        Draft — not in force until VIPAgents.ai records its approval of this wording
      </p>
      <p className="mt-1 text-xs">
        This is the wording held for review. It is not shown to clients and viewing it here does not acknowledge or pass this check.
        Version {d.version} · {d.documentId} · SHA-256 <span className="break-all font-mono">{d.sha256}</span>
      </p>
      {compact ? (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer text-xs font-medium underline underline-offset-2">Read the held draft wording</summary>
          <WireFraudDraftWords />
        </details>
      ) : (
        <WireFraudDraftWords />
      )}
    </section>
  )
}

function WireFraudDraftWords() {
  const d = WIRE_FRAUD_DRAFT
  return (
    <div className="mt-2 space-y-2 text-sm">
      <p className="font-semibold">{draftWords(d.heading)}</p>
      <p>{d.intro}</p>
      <ol className="list-decimal space-y-1 pl-5">
        {d.points.map((pt) => (
          <li key={pt}>{draftWords(pt)}</li>
        ))}
      </ol>
      <p className="rounded border border-amber-300 p-2 text-xs dark:border-amber-700">
        Acknowledgment the client would read (draft): {draftWords(d.acknowledgment)}
      </p>
    </div>
  )
}

interface TransactionComplianceTabProps {
  initialLogs: ComplianceLog[]
}

export function TransactionComplianceTab({ initialLogs }: TransactionComplianceTabProps) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [logs, setLogs] = useState(initialLogs)
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [blockingFilter, setBlockingFilter] = useState<string>("all")

  // Batch selection
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [showBatchConfirm, setShowBatchConfirm] = useState(false)
  const [batchPending, startBatchTransition] = useTransition()

  // Per-row action states
  const [escalateLog, setEscalateLog] = useState<ComplianceLog | null>(null)
  const [exportingId, setExportingId] = useState<string | null>(null)
  const [tridResults, setTridResults] = useState<Record<string, TridResult>>({})
  const [tridPendingId, setTridPendingId] = useState<string | null>(null)
  // TRID timeline writers (lane E2 2026-08-28: createTRIDTimeline +
  // updateTRIDMilestone WIRED). Until now trid_timeline had readers everywhere
  // — the monitor above, the disclosure-clock cron, stage progression — and NO
  // reachable writer: no deal could ever start TRID tracking or record a
  // milestone date, so "Check TRID" always answered compliant-by-absence.
  const [tridStartPendingId, setTridStartPendingId] = useState<string | null>(null)
  const [milestoneTxnId, setMilestoneTxnId] = useState<string | null>(null)
  const [milestoneName, setMilestoneName] = useState<TridMilestone>("loan_application_date")
  const [milestoneDate, setMilestoneDate] = useState("")
  const [milestonePending, setMilestonePending] = useState(false)
  const [summaries, setSummaries] = useState<Record<string, ComplianceSummary>>({})
  const [summaryPendingId, setSummaryPendingId] = useState<string | null>(null)
  const [resolvingAlertId, setResolvingAlertId] = useState<string | null>(null)
  const [alertMsg, setAlertMsg] = useState<string | null>(null)

  // Review dialog state (preserved from original)
  const [selectedLog, setSelectedLog] = useState<ComplianceLog | null>(null)
  const [showReviewDialog, setShowReviewDialog] = useState(false)
  const [reviewStatus, setReviewStatus] = useState<ComplianceCheckStatus>("pass")
  const [resolutionNotes, setResolutionNotes] = useState("")
  const [failureReason, setFailureReason] = useState("")

  // Filter logs
  const filteredLogs = logs.filter((log) => {
    if (statusFilter !== "all" && log.status !== statusFilter) return false
    if (blockingFilter === "blocking" && !log.is_blocking) return false
    if (blockingFilter === "non-blocking" && log.is_blocking) return false
    return true
  })

  // Actionable logs (pending or needs_review) for batch
  const actionableLogs = filteredLogs.filter(
    (l) => l.status === "pending" || l.status === "needs_review"
  )

  // Stats
  const pendingCount = logs.filter((l) => l.status === "pending" || l.status === "needs_review").length
  const failedCount = logs.filter((l) => l.status === "fail").length
  const blockingFailedCount = logs.filter((l) => l.status === "fail" && l.is_blocking).length

  // Grouped by transaction for summary section
  const byTransaction = useMemo(() => {
    const map = new Map<string, { address: string; logs: ComplianceLog[] }>()
    for (const l of logs) {
      if (!map.has(l.transaction_id)) {
        map.set(l.transaction_id, {
          address: l.transaction?.property_address ?? l.transaction_id.slice(0, 8),
          logs: [],
        })
      }
      map.get(l.transaction_id)!.logs.push(l)
    }
    return map
  }, [logs])

  // ── Review dialog (preserved) ──────────────────────────────────────────────
  function openReviewDialog(log: ComplianceLog) {
    setSelectedLog(log)
    setReviewStatus("pass")
    setResolutionNotes("")
    setFailureReason("")
    setShowReviewDialog(true)
  }

  function handleReviewSubmit() {
    if (!selectedLog) return
    startTransition(async () => {
      const result = await updateComplianceCheck({
        checkId: selectedLog.id,
        transactionId: selectedLog.transaction_id,
        brokerageId: selectedLog.brokerage_id,
        status: reviewStatus,
        resolutionNotes: resolutionNotes || undefined,
        failureReason: failureReason || undefined,
        expectedVersion: versionOfLog(selectedLog),
      })
      if (result.success) {
        setLogs((prev) =>
          prev.map((l) =>
            l.id === selectedLog.id
              ? { ...l, status: reviewStatus, failure_reason: failureReason || null, updated_at: result.version ?? l.updated_at }
              : l
          )
        )
        setShowReviewDialog(false)
        router.refresh()
      } else {
        // wave 152 (lane 152E): a refused review says why (a computed check clears when the documents agree; an override needs
        // the override authority and a written reason) — never a silent no-op
        toast.error(result.error ?? "The check was not updated")
      }
    })
  }

  // ── Escalate ───────────────────────────────────────────────────────────────
  async function handleEscalate() {
    if (!escalateLog) return
    const result = await updateComplianceCheck({
      checkId: escalateLog.id,
      transactionId: escalateLog.transaction_id,
      brokerageId: escalateLog.brokerage_id,
      status: "needs_review",
      resolutionNotes: "Escalated for senior review",
      expectedVersion: versionOfLog(escalateLog),
    })
    if (result.success) {
      setLogs((prev) =>
        prev.map((l) => (l.id === escalateLog.id ? { ...l, status: "needs_review", updated_at: result.version ?? l.updated_at } : l))
      )
      toast.success("Check escalated for review")
      router.refresh()
    } else {
      toast.error(result.error ?? "Escalation failed")
    }
  }

  // ── Mark reviewed (quick pass) ─────────────────────────────────────────────
  function handleQuickPass(log: ComplianceLog) {
    startTransition(async () => {
      const result = await updateComplianceCheck({
        checkId: log.id,
        transactionId: log.transaction_id,
        brokerageId: log.brokerage_id,
        status: "pass",
        expectedVersion: versionOfLog(log),
      })
      if (result.success) {
        setLogs((prev) => prev.map((l) => (l.id === log.id ? { ...l, status: "pass", updated_at: result.version ?? l.updated_at } : l)))
        setSelectedIds((prev) => { const s = new Set(prev); s.delete(log.id); return s })
        toast.success("Check marked as passed")
      } else {
        toast.error(result.error ?? "Update failed")
      }
    })
  }

  // ── Export audit ───────────────────────────────────────────────────────────
  async function handleExportAudit(transactionId: string) {
    setExportingId(transactionId)
    const endDate = new Date().toISOString()
    const startDate = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000).toISOString()
    const result = await exportAuditTrail({ transactionId, startDate, endDate })
    setExportingId(null)
    if (result.count === 0) {
      toast.info("No audit records found for this transaction")
      return
    }
    const text = JSON.stringify(result.logs, null, 2)
    await navigator.clipboard.writeText(text)
    toast.success(`${result.count} audit record${result.count !== 1 ? "s" : ""} copied to clipboard`)
  }

  // ── Check TRID compliance ──────────────────────────────────────────────────
  async function handleTRID(transactionId: string) {
    setTridPendingId(transactionId)
    const result = await monitorTRIDCompliance(transactionId)
    setTridPendingId(null)
    setTridResults((prev) => ({
      ...prev,
      [transactionId]: {
        compliant: result.compliant ?? true,
        violations: result.violations ?? [],
        checkedAt: new Date().toISOString(),
      },
    }))
  }

  // ── Start TRID tracking for a transaction ──────────────────────────────────
  async function handleStartTrid(transactionId: string) {
    setTridStartPendingId(transactionId)
    try {
      await createTRIDTimeline(transactionId)
      toast.success("TRID timeline started — record milestones as disclosures go out")
      router.refresh()
    } catch (e: any) {
      // A second start raises the table's unique transaction FK — report it
      // as the state it means, not as a failure of the button.
      const msg: string = e?.message ?? "Could not start TRID tracking"
      toast.error(msg.includes("duplicate") ? "This deal already has a TRID timeline" : msg)
    } finally {
      setTridStartPendingId(null)
    }
  }

  // ── Record one TRID milestone date ─────────────────────────────────────────
  async function handleRecordMilestone() {
    if (!milestoneTxnId || !milestoneDate) return
    setMilestonePending(true)
    try {
      await updateTRIDMilestone({
        transactionId: milestoneTxnId,
        milestone: milestoneName,
        date: milestoneDate,
      })
      toast.success("Milestone recorded — TRID compliance re-checked")
      setMilestoneTxnId(null)
      setMilestoneDate("")
      // The service re-runs monitorTRIDCompliance; refresh the inline result.
      await handleTRID(milestoneTxnId)
      router.refresh()
    } catch (e: any) {
      toast.error(e?.message ?? "Could not record the milestone")
    } finally {
      setMilestonePending(false)
    }
  }

  // ── Load compliance summary per transaction ────────────────────────────────
  async function handleLoadSummary(transactionId: string) {
    setSummaryPendingId(transactionId)
    const result = await checkComplianceStatus(transactionId)
    setSummaryPendingId(null)
    if (result) {
      const total = result.checklists?.length ?? 0
      const compliant = result.checklists?.filter((c: any) => c.compliance_status === "compliant").length ?? 0
      setSummaries((prev) => ({
        ...prev,
        [transactionId]: {
          score: total > 0 ? Math.round((compliant / total) * 100) : 100,
          flaggedCount: result.alerts?.length ?? 0,
          overallStatus: result.overallStatus ?? "pending",
          alerts: (result.alerts ?? []).map((a: any) => ({
            id: String(a.id),
            alert_type: String(a.alert_type ?? "alert"),
            severity: (a.severity as string | null) ?? null,
            message: (a.message as string | null) ?? null,
            created_at: (a.created_at as string | null) ?? null,
          })),
        },
      }))
    }
  }

  // ── Clear one compliance alert ─────────────────────────────────────────────
  //
  // The writer `compliance_alerts.resolved` never had. It stamps who and when
  // server-side (identity from the session, never from here). A refusal is shown,
  // not swallowed — an alert that vanishes from the panel while still standing in
  // the record is the failure this whole path exists to prevent.
  async function handleResolveAlert(transactionId: string, alertId: string) {
    setResolvingAlertId(alertId)
    setAlertMsg(null)
    const res = await resolveComplianceAlert({ alertId })
    setResolvingAlertId(null)
    if (!res.success) {
      setAlertMsg(res.error ?? "Could not clear that alert.")
      return
    }
    setSummaries((prev) => {
      const s = prev[transactionId]
      if (!s) return prev
      const alerts = s.alerts.filter((a) => a.id !== alertId)
      return {
        ...prev,
        [transactionId]: {
          ...s,
          alerts,
          flaggedCount: alerts.length,
          // The status is RE-DERIVED from the same rule the service uses: any
          // unresolved alert means at_risk. Clearing the last one is what finally
          // lets this leave at_risk — which it previously never could.
          overallStatus: alerts.length > 0 ? "at_risk" : s.score === 100 ? "compliant" : "pending",
        },
      }
    })
    toast.success("Alert cleared")
    router.refresh()
  }

  // ── Batch approve selected ─────────────────────────────────────────────────
  async function handleBatchApprove() {
    const ids = Array.from(selectedIds)
    if (ids.length === 0) return

    // Group by transaction
    const byTxn = new Map<string, { brokerageId: string; checkIds: string[] }>()
    for (const id of ids) {
      const log = logs.find((l) => l.id === id)
      if (!log) continue
      if (!byTxn.has(log.transaction_id)) {
        byTxn.set(log.transaction_id, { brokerageId: log.brokerage_id, checkIds: [] })
      }
      byTxn.get(log.transaction_id)!.checkIds.push(id)
    }

    let totalPassed = 0
    // wave 152 (lane 152E): a computed or blocking check never rides in a batch — the server names each one back; only what it
    // actually passed is shown as passed
    const notPassed = new Set<string>()
    for (const [transactionId, { brokerageId, checkIds }] of byTxn.entries()) {
      const result = await batchPassComplianceChecks({
        transactionId,
        checkIds,
        brokerageId,
        // wave 159 (OC-4): the version of each check as this screen shows it — a compliance officer's pass is version-checked
        expectedVersions: Object.fromEntries(checkIds.map((id) => { const l = logs.find((x) => x.id === id); return [id, l ? versionOfLog(l) : null] })),
      })
      if (result.success) totalPassed += result.updated
      else checkIds.forEach((id) => notPassed.add(id))
      for (const r of result.refused ?? []) notPassed.add(r.id)
    }

    setLogs((prev) =>
      prev.map((l) => (selectedIds.has(l.id) && !notPassed.has(l.id) ? { ...l, status: "pass" } : l))
    )
    setSelectedIds(new Set())
    toast.success(`${totalPassed} check${totalPassed !== 1 ? "s" : ""} approved`)
    if (notPassed.size > 0) toast.info(`${notPassed.size} check${notPassed.size !== 1 ? "s were" : " was"} not approved in the batch — a blocking check, or one the closing comparison computes, is reviewed one at a time.`)
    router.refresh()
  }

  // ── Select all / toggle ────────────────────────────────────────────────────
  function toggleSelectAll() {
    if (selectedIds.size === actionableLogs.length && actionableLogs.length > 0) {
      setSelectedIds(new Set())
    } else {
      setSelectedIds(new Set(actionableLogs.map((l) => l.id)))
    }
  }

  function toggleSelect(id: string) {
    setSelectedIds((prev) => {
      const s = new Set(prev)
      s.has(id) ? s.delete(id) : s.add(id)
      return s
    })
  }

  function getStatusBadge(status: string) {
    switch (status) {
      case "pass":
        return (
          <Badge variant="default" className="bg-green-500">
            <CheckCircle2 className="h-3 w-3 mr-1" />Passed
          </Badge>
        )
      case "fail":
        return (
          <Badge variant="destructive">
            <XCircle className="h-3 w-3 mr-1" />Failed
          </Badge>
        )
      case "waived":
        return (
          <Badge variant="secondary">
            <ShieldCheck className="h-3 w-3 mr-1" />Waived
          </Badge>
        )
      case "needs_review":
        return (
          <Badge variant="outline" className="border-amber-500 text-amber-700">
            <AlertTriangle className="h-3 w-3 mr-1" />Needs Review
          </Badge>
        )
      default:
        return (
          <Badge variant="outline">
            <Clock className="h-3 w-3 mr-1" />Pending
          </Badge>
        )
    }
  }

  return (
    <div className="space-y-6">

      {/* ── Compliance Summary by Transaction ─────────────────────────────── */}
      {byTransaction.size > 0 && (
        <div className="space-y-3">
          <h3 className="text-sm font-semibold text-muted-foreground uppercase tracking-wide">
            Compliance Summary by Transaction
          </h3>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {Array.from(byTransaction.entries()).map(([txnId, { address, logs: txnLogs }]) => {
              const failed = txnLogs.filter((l) => l.status === "fail").length
              const blocking = txnLogs.filter((l) => l.is_blocking && l.status === "fail").length
              const passed = txnLogs.filter((l) => l.status === "pass").length
              const total = txnLogs.length
              const localScore = total > 0 ? Math.round((passed / total) * 100) : 100
              const summary = summaries[txnId]
              const score = summary?.score ?? localScore

              return (
                <Card key={txnId} className="border-none bg-muted/40">
                  <CardContent className="p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <p className="text-sm font-medium leading-snug line-clamp-1">{address}</p>
                      <Link href={`/dashboard/transactions/${txnId}`}>
                        <Button variant="ghost" size="sm" className="h-6 px-2 text-xs">
                          View <ExternalLink className="h-3 w-3 ml-1" />
                        </Button>
                      </Link>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs text-muted-foreground">
                        <span>Compliance Score</span>
                        <span className="font-semibold text-foreground">{score}%</span>
                      </div>
                      <Progress
                        value={score}
                        aria-label={`Compliance score for ${address}`}
                        className={score < 60 ? "h-1.5 [&>div]:bg-red-500" : score < 80 ? "h-1.5 [&>div]:bg-amber-500" : "h-1.5 [&>div]:bg-emerald-500"}
                      />
                    </div>

                    <div className="flex gap-2 flex-wrap text-xs">
                      {failed > 0 && (
                        <span className="text-red-600 font-medium">{failed} failed</span>
                      )}
                      {blocking > 0 && (
                        <span className="text-red-700 font-semibold">{blocking} blocking</span>
                      )}
                      <span className="text-muted-foreground">{total} total checks</span>
                      {summary && (
                        <Badge variant="outline" className="text-xs h-4">
                          {summary.flaggedCount} alert{summary.flaggedCount !== 1 ? "s" : ""}
                        </Badge>
                      )}
                      {summary && (
                        <Badge
                          variant="outline"
                          className={`text-xs h-4 ${
                            summary.overallStatus === "at_risk"
                              ? "border-red-300 text-red-700"
                              : summary.overallStatus === "compliant"
                                ? "border-emerald-300 text-emerald-700"
                                : "text-muted-foreground"
                          }`}
                        >
                          {summary.overallStatus}
                        </Badge>
                      )}
                    </div>

                    {/* The unresolved alerts themselves, each with the clear action
                        that `compliance_alerts.resolved` never had a writer for. */}
                    {summary && summary.alerts.length > 0 && (
                      <div className="rounded border border-red-200 bg-red-50 p-2 space-y-1.5">
                        {summary.alerts.map((a) => (
                          <div key={a.id} className="flex items-start gap-2 text-xs">
                            <AlertOctagon className="h-3 w-3 mt-0.5 text-red-600 shrink-0" />
                            <div className="flex-1 min-w-0">
                              <p className="font-medium text-red-800">
                                {a.alert_type}
                                {a.severity ? ` · ${a.severity}` : ""}
                              </p>
                              {a.message && <p className="text-red-700 leading-snug">{a.message}</p>}
                            </div>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-6 px-2 text-xs shrink-0"
                              disabled={resolvingAlertId === a.id}
                              onClick={() => handleResolveAlert(txnId, a.id)}
                            >
                              {resolvingAlertId === a.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                "Resolve"
                              )}
                            </Button>
                          </div>
                        ))}
                        {alertMsg && <p className="text-xs text-red-800">{alertMsg}</p>}
                      </div>
                    )}

                    {/* Per-transaction actions */}
                    <div className="flex gap-1.5 flex-wrap">
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => handleExportAudit(txnId)}
                        disabled={exportingId === txnId}
                      >
                        {exportingId === txnId ? (
                          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                        ) : (
                          <FileDown className="h-3 w-3 mr-1" />
                        )}
                        Audit Report
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => handleTRID(txnId)}
                        disabled={tridPendingId === txnId}
                      >
                        {tridPendingId === txnId ? (
                          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                        ) : (
                          <ScanSearch className="h-3 w-3 mr-1" />
                        )}
                        Check TRID
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => handleStartTrid(txnId)}
                        disabled={tridStartPendingId === txnId}
                        title="Create the TRID timeline row for this deal"
                      >
                        {tridStartPendingId === txnId ? (
                          <Loader2 className="h-3 w-3 mr-1 animate-spin" />
                        ) : (
                          <Clock className="h-3 w-3 mr-1" />
                        )}
                        Start TRID
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 text-xs"
                        onClick={() => { setMilestoneTxnId(txnId); setMilestoneDate("") }}
                        title="Record a TRID milestone date"
                      >
                        TRID Milestone
                      </Button>
                      {!summary && (
                        <Button
                          size="sm"
                          variant="ghost"
                          className="h-7 text-xs"
                          onClick={() => handleLoadSummary(txnId)}
                          disabled={summaryPendingId === txnId}
                        >
                          {summaryPendingId === txnId ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            "Load Live Score"
                          )}
                        </Button>
                      )}
                    </div>

                    {/* TRID result inline */}
                    {tridResults[txnId] && (
                      <div
                        className={`rounded p-2 text-xs ${
                          tridResults[txnId].compliant
                            ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                            : "bg-red-50 border border-red-200 text-red-800"
                        }`}
                      >
                        <p className="font-semibold mb-1">
                          TRID: {tridResults[txnId].compliant ? "Compliant" : "Non-Compliant"}
                        </p>
                        {tridResults[txnId].violations.length > 0 && (
                          <ul className="list-disc list-inside space-y-0.5">
                            {tridResults[txnId].violations.map((v, i) => (
                              <li key={i}>
                                [{plainLabel(SEVERITY_LABEL, v.severity)}] {v.message ?? plainLabel(WORDS_ONLY, v.type)}
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </div>
      )}

      {/* ── Stats ─────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Pending Reviews</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{pendingCount}</div>
            <p className="text-xs text-muted-foreground mt-1">Awaiting compliance review</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Failed Checks</CardTitle>
          </CardHeader>
          <CardContent>
            <div className={`text-2xl font-bold ${failedCount > 0 ? "text-red-600" : "text-green-600"}`}>
              {failedCount}
            </div>
            <p className="text-xs text-muted-foreground mt-1">{blockingFailedCount} blocking</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium text-muted-foreground">Total Checks</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{logs.length}</div>
            <p className="text-xs text-muted-foreground mt-1">Across all transactions</p>
          </CardContent>
        </Card>
      </div>

      {/* ── Filter + Table ─────────────────────────────────────────────────── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg flex items-center gap-2">
            <Filter className="h-5 w-5" />
            Transaction Compliance Checks
          </CardTitle>
          <CardDescription>
            Review and manage compliance checks for active transactions
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Filters */}
          <div className="flex flex-wrap gap-4 mb-4">
            <div className="flex items-center gap-2">
              <Label htmlFor="status-filter" className="text-sm">Status:</Label>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger id="status-filter" className="w-[140px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All</SelectItem>
                  <SelectItem value="pending">Pending</SelectItem>
                  <SelectItem value="pass">Passed</SelectItem>
                  <SelectItem value="fail">Failed</SelectItem>
                  <SelectItem value="waived">Waived</SelectItem>
                  <SelectItem value="needs_review">Needs Review</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="blocking-filter" className="text-sm">Type:</Label>
              <Select value={blockingFilter} onValueChange={setBlockingFilter}>
                <SelectTrigger id="blocking-filter" className="w-[160px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Checks</SelectItem>
                  <SelectItem value="blocking">Blocking Only</SelectItem>
                  <SelectItem value="non-blocking">Non-Blocking</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* ── Batch Review Bar ───────────────────────────────────────────── */}
          {actionableLogs.length > 0 && (
            <div className="flex items-center gap-3 mb-3 p-3 rounded-lg bg-muted/60 border">
              <Checkbox
                id="select-all"
                checked={
                  selectedIds.size === actionableLogs.length && actionableLogs.length > 0
                }
                onCheckedChange={toggleSelectAll}
              />
              <label htmlFor="select-all" className="text-sm cursor-pointer">
                {selectedIds.size > 0
                  ? `${selectedIds.size} of ${actionableLogs.length} selected`
                  : `Select all ${actionableLogs.length} actionable checks`}
              </label>
              {selectedIds.size > 0 && (
                <Button
                  size="sm"
                  variant="default"
                  onClick={() => setShowBatchConfirm(true)}
                  disabled={batchPending}
                  className="ml-auto"
                >
                  {batchPending ? (
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-3.5 w-3.5 mr-1.5" />
                  )}
                  Batch Approve {selectedIds.size} Item{selectedIds.size !== 1 ? "s" : ""}
                </Button>
              )}
            </div>
          )}

          {/* Table */}
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-8"></TableHead>
                  <TableHead className="w-[220px]">Check</TableHead>
                  <TableHead>Transaction</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Blocking</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredLogs.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="text-center py-8 text-muted-foreground">
                      No compliance checks match your filters
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredLogs.map((log) => {
                    const isActionable = log.status === "pending" || log.status === "needs_review"
                    const isSelectable = isActionable
                    return (
                      <TableRow key={log.id}>
                        {/* Select checkbox */}
                        <TableCell>
                          {isSelectable && (
                            <Checkbox
                              aria-label={`Select ${log.check_label}`}
                              checked={selectedIds.has(log.id)}
                              onCheckedChange={() => toggleSelect(log.id)}
                            />
                          )}
                        </TableCell>

                        {/* Check label */}
                        <TableCell>
                          <div className="font-medium text-sm">{log.check_label}</div>
                          <div className="text-xs text-muted-foreground">{plainLabel(WORDS_ONLY, log.check_type)}</div>
                          {log.failure_reason && (
                            <div className="text-xs text-red-600 mt-0.5">{log.failure_reason}</div>
                          )}
                          {log.check_type === WIRE_FRAUD_DRAFT.checkType && log.status !== "pass" && (
                            <WireFraudDraftPanel compact />
                          )}
                        </TableCell>

                        {/* Transaction */}
                        <TableCell>
                          {log.transaction?.property_address ? (
                            <Link
                              href={`/dashboard/transactions/${log.transaction_id}`}
                              className="text-sm hover:underline flex items-center gap-1"
                            >
                              {log.transaction.property_address.substring(0, 28)}
                              {log.transaction.property_address.length > 28 && "..."}
                              <ExternalLink className="h-3 w-3" />
                            </Link>
                          ) : (
                            <span className="text-muted-foreground text-sm">N/A</span>
                          )}
                        </TableCell>

                        {/* Stage */}
                        <TableCell>
                          <Badge variant="outline" className="text-xs">
                            {plainLabel(STAGE_LABEL, log.transaction?.stage, "Stage not recorded")}
                          </Badge>
                        </TableCell>

                        {/* Blocking */}
                        <TableCell>
                          {log.is_blocking ? (
                            <ShieldX className="h-4 w-4 text-red-500" />
                          ) : (
                            <ShieldCheck className="h-4 w-4 text-muted-foreground" />
                          )}
                        </TableCell>

                        {/* Status */}
                        <TableCell>{getStatusBadge(log.status)}</TableCell>

                        {/* Actions */}
                        <TableCell>
                          <div className="flex items-center gap-1 justify-end flex-wrap">
                            {/* Mark Reviewed (quick pass) */}
                            {isActionable && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => handleQuickPass(log)}
                                disabled={isPending}
                                title="Mark as Passed"
                              >
                                <CheckCircle2 className="h-3 w-3 mr-1 text-emerald-600" />
                                Pass
                              </Button>
                            )}

                            {/* Full Review (opens dialog) */}
                            {(isActionable || log.status === "fail") && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs"
                                onClick={() => openReviewDialog(log)}
                              >
                                Review
                              </Button>
                            )}

                            {/* Escalate */}
                            {isActionable && (
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 text-xs text-amber-700 border-amber-300 hover:bg-amber-50"
                                onClick={() => setEscalateLog(log)}
                                title="Escalate for senior review"
                              >
                                <AlertOctagon className="h-3 w-3 mr-1" />
                                Escalate
                              </Button>
                            )}

                            {/* Generate Audit */}
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs"
                              onClick={() => handleExportAudit(log.transaction_id)}
                              disabled={exportingId === log.transaction_id}
                              title="Generate Audit Report"
                            >
                              {exportingId === log.transaction_id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <FileDown className="h-3 w-3" />
                              )}
                            </Button>
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* ── Batch Approve Confirm ─────────────────────────────────────────── */}
      <ActionConfirmSheet
        open={showBatchConfirm}
        onOpenChange={setShowBatchConfirm}
        title="Batch Approve Compliance Checks"
        description={`Mark ${selectedIds.size} selected item${selectedIds.size !== 1 ? "s" : ""} as reviewed and passed? This will be recorded in the audit trail.`}
        actionLabel={`Approve ${selectedIds.size} Item${selectedIds.size !== 1 ? "s" : ""}`}
        onConfirm={handleBatchApprove}
        destructive={false}
      />

      {/* ── Escalate Confirm ─────────────────────────────────────────────── */}
      <ActionConfirmSheet
        open={!!escalateLog}
        onOpenChange={(open) => { if (!open) setEscalateLog(null) }}
        title="Escalate Compliance Check"
        description={`Escalate "${escalateLog?.check_label}" for senior review? The check will be marked as Needs Review and flagged for follow-up.`}
        actionLabel="Escalate for Review"
        onConfirm={handleEscalate}
        destructive={false}
      />

      {/* ── TRID Milestone Dialog ────────────────────────────────────────── */}
      <Dialog open={!!milestoneTxnId} onOpenChange={(open) => { if (!open) setMilestoneTxnId(null) }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Record TRID Milestone</DialogTitle>
            <DialogDescription>
              Dates drive the 3-business-day Loan Estimate and Closing Disclosure rules; compliance re-checks immediately.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="trid-milestone">Milestone</Label>
              <Select value={milestoneName} onValueChange={(v) => setMilestoneName(v as TridMilestone)}>
                <SelectTrigger id="trid-milestone">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="loan_application_date">Loan application received</SelectItem>
                  <SelectItem value="loan_estimate_delivered_date">Loan Estimate delivered</SelectItem>
                  {/* WAVE 153 (lane 153C): the Closing Disclosure's RECEIPT is recorded from the lender's evidence on the deal's
                      Closing Disclosure panel (app/dashboard/transactions/[id]/trid-receipt-section.tsx) — never a typed date here. */}
                  <SelectItem value="scheduled_close_date">Scheduled close date</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="trid-date">Date</Label>
              <input
                id="trid-date"
                type="date"
                value={milestoneDate}
                onChange={(e) => setMilestoneDate(e.target.value)}
                className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMilestoneTxnId(null)} disabled={milestonePending}>
              Cancel
            </Button>
            <Button onClick={handleRecordMilestone} disabled={milestonePending || !milestoneDate}>
              {milestonePending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Record Milestone
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ── Review Dialog (preserved) ────────────────────────────────────── */}
      <Dialog open={showReviewDialog} onOpenChange={setShowReviewDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Review Compliance Check</DialogTitle>
            <DialogDescription>
              {selectedLog?.check_label}
              {selectedLog?.is_blocking && (
                <Badge variant="destructive" className="ml-2">Blocking</Badge>
              )}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            {selectedLog?.check_type === WIRE_FRAUD_DRAFT.checkType && <WireFraudDraftPanel />}
            <div className="space-y-2">
              <Label>Transaction</Label>
              <p className="text-sm text-muted-foreground">
                {selectedLog?.transaction?.property_address ?? "Unknown"}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="review-status">Status</Label>
              <Select value={reviewStatus} onValueChange={(v) => setReviewStatus(v as ComplianceCheckStatus)}>
                <SelectTrigger id="review-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="pass">Passed</SelectItem>
                  <SelectItem value="fail">Failed</SelectItem>
                  <SelectItem value="waived">Waived</SelectItem>
                  <SelectItem value="needs_review">Needs Review</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {reviewStatus === "fail" && (
              <div className="space-y-2">
                <Label htmlFor="failure-reason">Failure Reason</Label>
                <Textarea
                  id="failure-reason"
                  placeholder="Explain why this check failed..."
                  value={failureReason}
                  onChange={(e) => setFailureReason(e.target.value)}
                />
              </div>
            )}

            {(reviewStatus === "pass" || reviewStatus === "waived") && (
              <div className="space-y-2">
                <Label htmlFor="resolution-notes">Notes (optional)</Label>
                <Textarea
                  id="resolution-notes"
                  placeholder="Add any resolution notes..."
                  value={resolutionNotes}
                  onChange={(e) => setResolutionNotes(e.target.value)}
                />
              </div>
            )}

            {selectedLog?.is_blocking && (reviewStatus === "fail" || reviewStatus === "needs_review") && (
              <div className="bg-red-50 border border-red-200 rounded-md p-3">
                <p className="text-sm text-red-800 flex items-center gap-2">
                  <AlertTriangle className="h-4 w-4" />
                  This is a blocking check. Failing it will prevent the transaction from advancing to Closing Prep.
                </p>
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setShowReviewDialog(false)}>
              Cancel
            </Button>
            <Button onClick={handleReviewSubmit} disabled={isPending}>
              {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              Submit Review
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
