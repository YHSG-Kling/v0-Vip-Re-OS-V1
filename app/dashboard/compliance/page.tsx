import { Suspense } from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { AlertTriangle, CheckCircle2, Shield, Award, ClipboardCheck, ExternalLink, FileWarning, ScrollText, BookMarked, FileBarChart, Plus } from "lucide-react"
import Link from "next/link"
import { getPendingApprovals, getComplianceViolations, generateComplianceReport, trackCertificationExpiration } from "@/app/actions/compliance-monitoring"
import { getAllTransactionComplianceLogs } from "@/app/actions/transaction-compliance"
import { getDocumentAccessAudit } from "@/app/actions/compliance/document-access-audit"
import { calculateComplianceRiskScore, getComplianceOfficerDashboard } from "@/app/actions/multi-persona"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import SubmitContentForm from "@/app/components/shared/compliance/submit-content-form"
import PendingApprovalsList from "@/app/components/shared/compliance/pending-approvals-list"
import ViolationsDashboard from "@/app/components/shared/compliance/violations-dashboard"
import ApprovedContentLibrary from "@/app/components/shared/compliance/approved-content-library"
import { TransactionComplianceTab } from "@/app/components/compliance/transaction-compliance-tab"
import { FairHousingScanner } from "@/app/components/compliance/FairHousingScanner"
import { TodaysFocusCard } from "@/app/components/shell/todays-focus-card"
import { generateUserTypeBrief } from "@/lib/intelligence/user-type-briefs"
import { LearnThisWeekCard } from "@/app/components/learning/learn-this-week-card"
import { ComplianceCommandStrip } from "@/app/dashboard/compliance/components/os/compliance-command-strip"
import { ComplianceRiskRadar } from "@/app/dashboard/compliance/components/os/compliance-risk-radar"
import { FlaggedFilesPanel } from "@/app/dashboard/compliance/components/os/flagged-files-panel"
import { MissingDisclosuresPanel } from "@/app/dashboard/compliance/components/os/missing-disclosures-panel"
import { ExceptionReviewPanelWrapper } from "@/app/dashboard/compliance/components/os/exception-review-panel-wrapper"
import { AuditFeedPanel } from "@/app/dashboard/compliance/components/os/audit-feed-panel"
import { AIComplianceReviewPanel } from "@/app/dashboard/compliance/components/os/ai-compliance-review-panel"
import { PolicyReportingPanel } from "@/app/dashboard/compliance/components/os/policy-reporting-panel"
import { CdaReviewPanel } from "@/app/dashboard/compliance/components/os/cda-review-panel"
// The CDA queue's own reader — the panel's — asked here too, so an EMPTY queue joins the "nothing open" line instead of drawing
// a tall card that says so (wave 159 round QZ, lane SC). A refused read is named in "Couldn't load", never folded as clear.
import { listCdasForComplianceReviewAction } from "@/app/actions/cda-portal-list"
import { complianceWindowReviewed, NOTHING_REVIEWED_SENTENCE } from "@/lib/compliance/compliance-flag-policy"
// No enum token on screen (lane R3): a stored key (`broker_admin`, `fair_housing`, `high`) is read through the one
// formatter for it — userTypeLabel for a role, formatFieldName for any other key — never printed raw.
import { userTypeLabel } from "@/lib/kernel/tier-role-matrix"
import { formatFieldName } from "@/lib/format/strings"
import { Scale, ArrowUpRight } from "lucide-react"

// TOMBSTONE: app/dashboard/compliance/regulatory-changes-panel.tsx merged here (its one importer); this file is the survivor.
/**
 * Regulatory changes panel — the review UI over the already-built regulatory
 * watcher (lib/kernel/regulatory-watcher.ts → reg_change_observations). The
 * watcher runs weekly, matches external regulatory changes to the encoded
 * compliance gates, and escalates via the notifications + manager bus; this
 * surfaces those observations on the Compliance Command Center so a compliance
 * officer can see what changed, which gate it touches, and act. Read-only view
 * of a governed ledger — no new write path.
 */

interface RegChangeRow {
  id: string
  title: string
  source: string | null
  url: string | null
  severityTier: string | null
  effectiveDate: string | null
  affectedSurfaces: string[]
  surfaceDetail: Array<{ id?: string; label?: string; file?: string }>
  escalatedAt: string | null
  observedAt: string | null
}

// The watcher's real severity tiers (reg_change_severity_chk): binding law/rule
// change, advisory guidance, or informational.
const SEVERITY_STYLE: Record<string, string> = {
  binding:       "bg-red-100 text-red-800",
  advisory:      "bg-amber-100 text-amber-900",
  informational: "bg-slate-100 text-slate-700",
}

function severityStyle(tier: string | null): string {
  return (tier && SEVERITY_STYLE[tier.toLowerCase()]) || "bg-slate-100 text-slate-700"
}

function RegulatoryChangesPanel({ changes }: { changes: RegChangeRow[] }) {
  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <Scale className="h-4 w-4 text-primary" />
          Regulatory changes
        </CardTitle>
        <CardDescription className="text-xs">
          The regulatory watcher scans TCPA / CAN-SPAM / Fair Housing / state protected-class / authority
          rules weekly and flags changes that touch an encoded compliance gate. Review each and update the
          named gate.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-0">
        {changes.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">
            No regulatory changes flagged in the current window. The watcher runs weekly and files what it finds here.
          </p>
        ) : (
          <div className="divide-y">
            {changes.map((c) => (
              <div key={c.id} className="px-4 py-3 space-y-1.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    {c.url ? (
                      <a
                        href={c.url}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium hover:underline inline-flex items-center gap-1"
                      >
                        <span className="truncate">{c.title}</span>
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    ) : (
                      <p className="text-sm font-medium truncate">{c.title}</p>
                    )}
                    {c.source && <p className="text-xs text-muted-foreground truncate">{c.source}</p>}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {c.severityTier && (
                      <Badge className={`text-[10px] ${severityStyle(c.severityTier)}`}>{c.severityTier}</Badge>
                    )}
                    {c.escalatedAt && (
                      <span title="Escalated to the compliance owner" className="inline-flex items-center text-[10px] text-amber-700">
                        <ArrowUpRight className="h-3 w-3" /> escalated
                      </span>
                    )}
                  </div>
                </div>

                {/* Which encoded gate(s) this change touches — the reviewer's action list */}
                {c.surfaceDetail.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {c.surfaceDetail.map((s, i) => (
                      <Badge key={s.id ?? i} variant="outline" className="text-[10px]" title={s.file}>
                        {s.label ?? s.id}
                      </Badge>
                    ))}
                  </div>
                )}

                <div className="flex items-center gap-3 text-[11px] text-muted-foreground">
                  {c.effectiveDate && <span>Effective {new Date(c.effectiveDate).toLocaleDateString()}</span>}
                  {c.observedAt && <span>Observed {new Date(c.observedAt).toLocaleDateString()}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  )
}




export default async function ComplianceDashboardPage() {
  const supabase = await createClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const today = new Date()
  const thirtyDaysAgo = new Date(today.getTime() - 30 * 24 * 60 * 60 * 1000)

  // OFFICER LEDGER — the two tables this command center never read.
  // compliance_events (allowed=false) is the GATE ledger: every outbound action
  // the platform structurally refused. compliance_flags is the content-moderation
  // queue, and the page could already RESOLVE a flag (ExceptionReviewPanelWrapper
  // → submitComplianceReviewDecision writes compliance_flags) while never LISTING
  // one, so the officer could close a flag they had no way to see. Both come from
  // getComplianceOfficerDashboard, which is brokerage-scoped via requireCaller().
  const [pendingApprovals, violations, monthlyReport, transactionComplianceLogs, certStatus, complianceRiskScore, officerLedger, cdaQueue] = await Promise.all([
    getPendingApprovals(),
    getComplianceViolations(),
    generateComplianceReport({
      startDate: thirtyDaysAgo.toISOString(),
      endDate: today.toISOString(),
    }),
    getAllTransactionComplianceLogs({ limit: 100 }),
    user ? trackCertificationExpiration(user.id).catch(() => null) : Promise.resolve(null),
    // The BROKERAGE's score, scoped by the session inside the action — never the officer's users.id passed as an agent id.
    user ? calculateComplianceRiskScore().catch(() => ({ ok: false as const, error: "The risk score could not be computed." })) : Promise.resolve(null),
    // A thrown read is a FAILED read, not an empty queue: it carries `error`, and the page says so.
    getComplianceOfficerDashboard().catch(() => ({ pendingReviews: [], recentViolations: [], error: "The review queue could not be read." })),
    listCdasForComplianceReviewAction().catch(() => ({ success: false as const, error: "The CDA queue could not be read." })),
  ])

  // Document access audit — the reader for document_audit_trail (wave 46 lane
  // EC). Three writers in app/actions/dotloop-integration.ts (send-for-
  // signature, share-link mint, generate-from-template) had stamped
  // action/document_id/document_source/notes/performed_by_type for a while
  // with no surface ever showing a compliance officer the trail. Gated inside
  // the action itself (isAdminOrBroker), brokerage from the session — never
  // trusted from this page.
  const documentAccessAudit = await getDocumentAccessAudit().catch((e) => {
    console.error("[compliance] document access audit read failed:", e)
    return { success: false, rows: [], unresolvedCount: 0, error: "Could not load the document access audit" }
  })

  const blockedGateEvents = (officerLedger?.pendingReviews ?? []) as Array<{
    id: string
    gate_name: string | null
    blocked_reason: string | null
    entity_type: string | null
    entity_id: string | null
    severity: string | null
    actor_role: string | null
    created_at: string | null
  }>
  const flaggedContent = (officerLedger?.recentViolations ?? []) as Array<{
    id: string
    violation_type: string | null
    severity: string | null
    content_type: string | null
    flagged_content: string | null
    detected_at: string | null
  }>

  // Resolve brokerage for the AI brief
  let brokerageId: string | null = null
  let brokerageName: string | null = null
  if (user) {
    const { data: userRow } = await supabase
      .from("users")
      .select("brokerage_id")
      .eq("id", user.id)
      .maybeSingle()
    brokerageId = userRow?.brokerage_id ?? null
  }
  if (brokerageId) {
    const { data: tenantRow } = await createServiceClient().from("brokerages").select("name").eq("id", brokerageId).maybeSingle()
    brokerageName = (tenantRow as { name?: string | null } | null)?.name?.trim() || null
  }
  const officerLedgerError = (officerLedger as { error?: string }).error ?? null
  const riskScore = complianceRiskScore && complianceRiskScore.ok ? complianceRiskScore : null
  const riskScoreError = complianceRiskScore && !complianceRiskScore.ok ? complianceRiskScore.error : null
  const unread: string[] = []

  // Regulatory changes — the review UI over the weekly regulatory watcher
  // (reg_change_observations is a compliance-officer/data-steward ledger, read
  // via the service client scoped to this brokerage; the page already gated the
  // user to their brokerage + a compliance role above).
  let regChanges: RegChangeRow[] = []
  if (brokerageId) {
    const svc = createServiceClient()
    const { data: regRows, error: regError } = await svc
      .from("reg_change_observations")
      .select("id, title, source, url, severity_tier, effective_date, affected_surfaces, surface_detail, escalated_at, observed_at")
      .eq("brokerage_id", brokerageId)
      .order("observed_at", { ascending: false })
      .limit(15)
    if (regError) unread.push("Regulatory changes")
    regChanges = (regRows ?? []).map((r: any) => ({
      id: r.id,
      title: r.title ?? "Regulatory change",
      source: r.source ?? null,
      url: r.url ?? null,
      severityTier: r.severity_tier ?? null,
      effectiveDate: r.effective_date ?? null,
      affectedSurfaces: Array.isArray(r.affected_surfaces) ? r.affected_surfaces : [],
      surfaceDetail: Array.isArray(r.surface_detail) ? r.surface_detail : [],
      escalatedAt: r.escalated_at ?? null,
      observedAt: r.observed_at ?? null,
    }))
  }

  const complianceBrief = user
    ? await generateUserTypeBrief({
        userType: "compliance_officer",
        userId: user.id,
        brokerageId,
      })
    : null

  // NOBODY CHECKED IS NOT CHECKED-AND-FINE (CLAUDE.md §4 fail closed). With no communication reviewed in the window there is
  // no rate to report: null, which every surface below renders as "not measured" — never a vacuous 100%.
  const complianceRate: number | null =
    monthlyReport.totalCommunications > 0
      ? Math.round((monthlyReport.compliantCommunications / monthlyReport.totalCommunications) * 100)
      : null

  // ONE RULE for "was anything reviewed in the window" (lib/compliance/compliance-flag-policy.ts complianceWindowReviewed), so the banner, the score card, the
  // radar and the report agree (lane FQ5: the banner said "Not measured" while the score said a green 100/100 "Low Risk", the
  // radar "Stable" and the report offered an Export — all from zero inputs).
  const windowReviewed = complianceWindowReviewed({
    communicationsReviewed: monthlyReport.totalCommunications,
    conversationsAnalyzed: riskScore?.commMeasuredCount ?? 0,
    flagsRaised: riskScore?.violationsCount ?? 0,
    contentPending: riskScore?.unapprovedContentCount ?? 0,
  })

  // Process transaction compliance logs for OS panels
  const allLogs = transactionComplianceLogs.logs || []
  const logsUnread = !!transactionComplianceLogs.error
  
  // Flagged files: fail or needs_review status
  const flaggedFiles = allLogs.filter(
    (l) => l.status === "fail" || l.status === "needs_review"
  )
  
  // Missing disclosures: pending status with disclosure-related check types
  const disclosureTypes = ["lead_paint_disclosure", "property_disclosure", "agency_disclosure", "wire_fraud_disclosure"]
  const missingDisclosures = allLogs.filter(
    (l) => l.status === "pending" && disclosureTypes.includes(l.check_type)
  )
  
  // Exceptions requiring decision: needs_review status
  const exceptions = allLogs.filter((l) => l.status === "needs_review" || (l.is_blocking && l.status === "fail"))
  
  // Blocking issues count
  const blockingIssues = allLogs.filter(
    (l) => l.is_blocking && (l.status === "fail" || l.status === "pending" || l.status === "needs_review")
  ).length

  // Calculate risk metrics
  const openExceptions = allLogs.filter((l) => l.status === "needs_review").length
  const reviewBacklog = pendingApprovals.length
  const criticalPressure = Math.min(100, Math.round(
    ((monthlyReport.criticalViolations * 20) + (blockingIssues * 10) + (openExceptions * 5)) / 2
  ))

  // Get audit events from transaction timeline (compliance-related)
  const { data: auditEvents, error: auditError } = await supabase
    .from("transaction_timeline")
    .select("id, activity_type, description, created_at, metadata")
    .in("activity_type", ["compliance_check_updated", "compliance_checks_seeded", "compliance_batch_pass"])
    .order("created_at", { ascending: false })
    .limit(20)
  if (auditError) unread.push("Audit feed")

  // Retention schedule — document_retention rows for the caller's brokerage
  // (same tenant anchor as the AI brief above: users.brokerage_id), purge-due first.
  let retentionRows: Array<{
    id: string
    document_id: string
    retention_category: string | null
    retention_years: number | null
    delete_after_date: string | null
    transaction_close_date: string | null
  }> = []
  const retentionDocNames: Record<string, string> = {}
  if (brokerageId) {
    const { data: retention, error: retentionError } = await supabase
      .from("document_retention")
      .select("id, document_id, retention_category, retention_years, delete_after_date, transaction_close_date")
      .eq("brokerage_id", brokerageId)
      .order("delete_after_date", { ascending: true })
      .limit(25)
    if (retentionError) unread.push("Retention schedule")
    retentionRows = retention ?? []

    const retentionDocIds = retentionRows.map((r) => r.document_id).filter(Boolean)
    if (retentionDocIds.length > 0) {
      const { data: retentionDocs } = await supabase
        .from("client_documents")
        .select("id, document_name")
        .in("id", retentionDocIds)
      for (const doc of retentionDocs ?? []) {
        retentionDocNames[doc.id] = doc.document_name
      }
    }
  }
  const todayDateStr = today.toISOString().split("T")[0]

  // ── Document scan verdicts (compliance_checks) ─────────────────────────────
  // Every client-document upload persists its signature/state scan here
  // (app/actions/documents.ts), and until now the only readers COUNTED rows by
  // status — check_type and the findings payload themselves were write-only, so
  // the officer could see "3 pending" but never WHAT was scanned or what it
  // found. This list is the reader for both columns.
  let scanRows: Array<{
    id: string
    check_type: string | null
    status: string | null
    findings: Record<string, unknown> | null
    created_at: string | null
  }> = []
  // ── Open field obligations (compliance_tasks) ──────────────────────────────
  // recordDeposit files a deposit-delivery duty per AGENT
  // (app/actions/ai-financial-management.ts stamps agent_id) but every reader
  // keyed on transaction_id only — the "whose duty is this" column had no
  // reader. Resolved agents.id → users.id (§3: the two id spaces are disjoint).
  let openTasks: Array<{
    id: string
    task_type: string | null
    description: string | null
    due_date: string | null
    status: string | null
    agentName: string | null
  }> = []
  if (brokerageId) {
    const svc = createServiceClient()
    const [{ data: checks, error: checksError }, { data: tasks, error: tasksError }] = await Promise.all([
      svc
        .from("compliance_checks")
        .select("id, check_type, status, findings, created_at")
        // Same tenant predicate as the officer brief (tc-compliance-lender-vendor):
        // the .is.null arm admits only legacy rows written before the column was stamped.
        .or(`brokerage_id.eq.${brokerageId},brokerage_id.is.null`)
        .order("created_at", { ascending: false })
        .limit(10),
      svc
        .from("compliance_tasks")
        .select("id, task_type, description, due_date, status, agent_id")
        .eq("brokerage_id", brokerageId)
        .eq("status", "pending")
        .order("due_date", { ascending: true })
        .limit(10),
    ])
    if (checksError) { console.error("[compliance] compliance_checks read refused:", checksError.message); unread.push("Document scans") }
    if (tasksError) { console.error("[compliance] compliance_tasks read refused:", tasksError.message); unread.push("Field obligations") }
    scanRows = (checks ?? []) as typeof scanRows

    const taskRows = (tasks ?? []) as Array<{ id: string; task_type: string | null; description: string | null; due_date: string | null; status: string | null; agent_id: string | null }>
    const taskAgentIds = Array.from(new Set(taskRows.map((t) => t.agent_id).filter(Boolean))) as string[]
    const nameByAgentId = new Map<string, string>()
    if (taskAgentIds.length) {
      const { data: taskAgents } = await svc
        .from("agents")
        .select("id, user_id, users(first_name, last_name)")
        .in("id", taskAgentIds)
      for (const a of (taskAgents ?? []) as any[]) {
        const composed = [a.users?.first_name, a.users?.last_name].filter(Boolean).join(" ")
        nameByAgentId.set(a.id, composed || "Agent")
      }
    }
    openTasks = taskRows.map((t) => ({
      id: t.id,
      task_type: t.task_type,
      description: t.description,
      due_date: t.due_date,
      status: t.status,
      agentName: t.agent_id ? nameByAgentId.get(t.agent_id) ?? null : null,
    }))
  }

  // ── ONE "NOTHING OPEN" LINE INSTEAD OF A WALL OF EMPTY CARDS ─────────────────────────────────────────────────────────
  // Each area with records gets its card; each area that was READ and holds nothing is named once in the "Nothing open in"
  // line; each area whose read FAILED is named in "Couldn't load" — never folded into the clear list (fail closed).
  if (logsUnread) unread.push("Flagged files", "Pending disclosures", "Exceptions")
  if (documentAccessAudit.error) unread.push("Document access")
  if (!cdaQueue.success) unread.push("Commission disbursement authorizations")
  const show = {
    cda: cdaQueue.success && cdaQueue.items.length > 0,
    reg: regChanges.length > 0,
    flagged: !logsUnread && flaggedFiles.length > 0,
    disclosures: !logsUnread && missingDisclosures.length > 0,
    exceptions: !logsUnread && exceptions.length > 0,
    audit: !auditError && (auditEvents?.length ?? 0) > 0,
    retention: retentionRows.length > 0,
    scans: scanRows.length > 0,
    tasks: openTasks.length > 0,
    access: !documentAccessAudit.error && documentAccessAudit.rows.length > 0,
  }
  const AREA: Array<[keyof typeof show, string]> = [
    ["flagged", "Flagged files"], ["disclosures", "Pending disclosures"], ["exceptions", "Exceptions"], ["audit", "Audit feed"],
    ["reg", "Regulatory changes"], ["retention", "Retention schedule"], ["scans", "Document scans"], ["tasks", "Field obligations"],
    ["access", "Document access"], ["cda", "Commission disbursement authorizations"],
  ]
  const nothingOpenIn = AREA.filter(([k, label]) => !show[k] && !unread.includes(label)).map(([, label]) => label)

  // ── THE QUIET WINDOW, SAID ONCE (wave 159 round QZ, lane SC) ──────────────────────────────────────────────────────────
  // With nothing reviewed, nothing logged and nothing waiting, four cards said the same "nothing": the risk score ("Not
  // scored"), the radar (two "Not measured" rows), the "Nothing open in" line and the CDA card. They fold into ONE card that
  // still states each measurement — the score is not scored, the radar is not measured, which areas were read and are clear,
  // which could not be read — and points at the one useful step. Nothing is dropped: the moment any of them has something to
  // say (a review, a log, a pending item, a flagged file), the individual cards return.
  const quietWindow = !!riskScore && !windowReviewed && allLogs.length === 0 && complianceRate === null
    && reviewBacklog === 0 && flaggedFiles.length === 0 && openExceptions === 0 && missingDisclosures.length === 0

  return (
    <div className="container mx-auto p-4 sm:p-6 space-y-6">
      {/* Header — whose compliance this is. The page's name is the header bar's title, so the h1 is for screen readers only:
          a visible "Compliance Command" under the bar's "Compliance Command" said it twice (wave 159 round QZ, lane TC). It
          keeps the menu's words (lane R3-FQ5). Below 1024px the bar already names the brokerage above its title, so the scope
          line says only "Whole brokerage" there — "Larkhaven Realty Group" twice at 390 was the same repeat. */}
      <div className="min-w-0">
        <h1 className="sr-only">Compliance Command</h1>
        <p className="text-sm font-medium text-muted-foreground" data-compliance-scope>
          {brokerageName ? (
            <>
              <span className="hidden lg:inline">{brokerageName} · whole brokerage</span>
              <span className="lg:hidden">Whole brokerage</span>
            </>
          ) : (
            "Whole brokerage"
          )}
        </p>
      </div>

      {/* OS Command Strip - Priority Action: the one thing to do first */}
      <ComplianceCommandStrip
        pendingApprovalsCount={pendingApprovals.length}
        criticalViolations={monthlyReport.criticalViolations}
        complianceRate={complianceRate}
        totalCommunications={monthlyReport.totalCommunications}
        blockingIssues={blockingIssues}
        quiet={quietWindow ? { clear: nothingOpenIn, unread } : null}
        anchorId={quietWindow && !show.cda ? "cda-queue" : undefined}
      />

      {/* Governance & records — the single hub for the compliance workflow
          pages (the standalone /compliance dashboard was retired and now
          redirects here; these sub-pages live on and are surfaced here). */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Link
          href="/compliance/violations"
          className="group flex flex-col gap-1 rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
        >
          <FileWarning className="h-4 w-4 text-red-600" />
          <span className="text-sm font-medium">Violations log</span>
          <span className="text-xs text-muted-foreground">Open compliance flags</span>
        </Link>
        <Link
          href="/compliance/violations/new"
          className="group flex flex-col gap-1 rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
        >
          <Plus className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">Log a violation</span>
          <span className="text-xs text-muted-foreground">File a new flag</span>
        </Link>
        <Link
          href="/compliance/audits"
          className="group flex flex-col gap-1 rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
        >
          <ScrollText className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">Audit log</span>
          <span className="text-xs text-muted-foreground">System audit trail</span>
        </Link>
        <Link
          href="/compliance/policies"
          className="group flex flex-col gap-1 rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
        >
          <BookMarked className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">Policies</span>
          <span className="text-xs text-muted-foreground">Brokerage policy catalog</span>
        </Link>
        <Link
          href="/compliance/reports"
          className="group flex flex-col gap-1 rounded-lg border p-3 transition-colors hover:border-primary/50 hover:bg-muted/40"
        >
          <FileBarChart className="h-4 w-4 text-primary" />
          <span className="text-sm font-medium">Reports</span>
          <span className="text-xs text-muted-foreground">Compliance report</span>
        </Link>
      </div>

      {/* Today's Focus — AI Brief */}
      {complianceBrief && <TodaysFocusCard brief={complianceBrief} />}

      {/* Sprint 7 — Learning router for compliance_officer:
          unresolved_compliance_events, open_tenant_safety_findings,
          staff_onboarding. Hides when no module qualifies. */}
      {user && <LearnThisWeekCard actorKind="staff" actorId={user.id} />}

      {/* Compliance Risk Score Card — the BROKERAGE's, and an unmeasured part is said to be unmeasured */}
      {riskScoreError && (
        <Card className="border-amber-200">
          <CardContent className="p-4 text-sm text-amber-900" role="status">
            The brokerage risk score isn&apos;t available right now: {riskScoreError}
          </CardContent>
        </Card>
      )}
      {/* TOMBSTONE (§1.3, wave 159 round QZ, lane TC): the quiet window's own "Nothing to report yet" card lived here. It
          folded into the banner above — app/dashboard/compliance/components/os/compliance-command-strip.tsx `quiet` — which
          still states the score and radar (not measured), what is clear ("Nothing open in:") and what could not be read
          ("Couldn't load:"), and answers for #cda-queue while the CDA panel is not drawn. */}
      {riskScore && !windowReviewed && !quietWindow && (
        <Card className="border-slate-300 bg-slate-50" data-testid="risk-score-not-scored">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Shield className="h-4 w-4 text-slate-600" aria-hidden />
              Brokerage Compliance Risk Score
            </CardTitle>
            <CardDescription>Whole brokerage, last 30 days</CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            <p className="text-base font-semibold text-slate-800">{NOTHING_REVIEWED_SENTENCE}</p>
            <p className="text-sm text-muted-foreground">
              No communication was reviewed, no conversation analyzed, no flag raised and no content is waiting — so there is
              nothing to score yet. The score appears once the first review is recorded.
            </p>
          </CardContent>
        </Card>
      )}
      {riskScore && windowReviewed && (
        <Card className={
          riskScore.riskLevel === "low"
            ? "border-green-200 bg-green-50/50"
            : riskScore.riskLevel === "medium"
            ? "border-yellow-200 bg-yellow-50/50"
            : "border-red-200 bg-red-50/50"
        }>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <Shield className={
                riskScore.riskLevel === "low"
                  ? "h-4 w-4 text-green-600"
                  : riskScore.riskLevel === "medium"
                  ? "h-4 w-4 text-yellow-700"
                  : "h-4 w-4 text-red-600"
              } aria-hidden />
              Brokerage Compliance Risk Score
            </CardTitle>
            <CardDescription>
              Whole brokerage, last 30 days — {riskScore.commScore === null
                ? "based on violations and unapproved content (communication is not measured yet)"
                : "based on violations, unapproved content and communication quality"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-end gap-4">
              <div>
                <div className={
                  "text-4xl font-bold " + (
                    riskScore.riskLevel === "low"
                      ? "text-green-700"
                      : riskScore.riskLevel === "medium"
                      ? "text-yellow-700"
                      : "text-red-700"
                  )
                }>
                  {riskScore.overallScore}
                </div>
                <div className="text-xs text-muted-foreground mt-0.5">out of 100</div>
              </div>
              <Badge variant={
                riskScore.riskLevel === "low" ? "secondary"
                : riskScore.riskLevel === "medium" ? "outline"
                : "destructive"
              } className="mb-1">
                {riskScore.riskLevel.charAt(0).toUpperCase() + riskScore.riskLevel.slice(1)} Risk
              </Badge>
            </div>
            <div className="grid grid-cols-1 gap-3 mt-4 text-sm sm:grid-cols-3">
              <div className="text-center p-2 rounded bg-muted">
                <div className="font-semibold">{riskScore.violationScore}</div>
                <div className="text-xs text-muted-foreground">Violation score</div>
                <div className="text-xs text-muted-foreground mt-0.5">{riskScore.violationsCount} flag{riskScore.violationsCount !== 1 ? "s" : ""}</div>
              </div>
              <div className="text-center p-2 rounded bg-muted">
                <div className="font-semibold">{riskScore.contentScore}</div>
                <div className="text-xs text-muted-foreground">Content score</div>
                <div className="text-xs text-muted-foreground mt-0.5">{riskScore.unapprovedContentCount} pending</div>
              </div>
              <div className="text-center p-2 rounded bg-muted">
                <div className="font-semibold">{riskScore.commScore === null ? "Not measured" : riskScore.commScore}</div>
                <div className="text-xs text-muted-foreground">Communication score</div>
                <div className="text-xs text-muted-foreground mt-0.5">
                  {riskScore.commScore === null ? "No analyzed conversations — left out of the total" : `${riskScore.commMeasuredCount} conversation${riskScore.commMeasuredCount !== 1 ? "s" : ""} analyzed`}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* The officer ledger could not be READ: say so, never an empty "nothing blocked" */}
      {officerLedgerError && (
        <Card className="border-red-200">
          <CardContent className="p-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between" role="alert">
            <p className="text-sm text-red-800">
              Couldn&apos;t load the review queue — blocked actions and flagged content are not shown. {officerLedgerError}
            </p>
            <Link href="/dashboard/compliance" className="shrink-0 text-sm font-medium text-red-800 underline underline-offset-2">Try again</Link>
          </CardContent>
        </Card>
      )}

      {/* Blocked gate events + flagged content — the officer ledger.
          Neither table had a reader on this page; the gate refusals and the
          content-moderation queue were both invisible here. */}
      {(blockedGateEvents.length > 0 || flaggedContent.length > 0) && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <FileWarning className="h-4 w-4 text-red-600" />
                Blocked Actions
                <Badge variant="destructive" className="text-xs">{blockedGateEvents.length}</Badge>
              </CardTitle>
              <CardDescription>
                Outbound actions the compliance gate refused — most recent first
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 max-h-80 overflow-y-auto">
              {blockedGateEvents.length === 0 ? (
                <p className="text-xs text-muted-foreground">No blocked actions on record.</p>
              ) : (
                blockedGateEvents.map((e) => (
                  <div key={e.id} className="rounded-md border p-2.5 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-medium">
                        {formatFieldName(e.gate_name ?? "gate")}
                      </span>
                      {e.severity && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0">{formatFieldName(e.severity)}</Badge>
                      )}
                      {e.actor_role && (
                        <span className="text-[10px] text-muted-foreground">{userTypeLabel(e.actor_role)}</span>
                      )}
                    </div>
                    {e.blocked_reason && (
                      <p className="text-xs text-muted-foreground">{e.blocked_reason}</p>
                    )}
                    <p className="text-[10px] text-muted-foreground">
                      {e.entity_type ? formatFieldName(e.entity_type) : "Record"}
                      {e.created_at ? ` · ${new Date(e.created_at).toLocaleString()}` : ""}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 text-amber-600" />
                Flagged Content Queue
                <Badge variant="outline" className="text-xs">{flaggedContent.length}</Badge>
              </CardTitle>
              <CardDescription>
                Flagged content awaiting a review decision
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 max-h-80 overflow-y-auto">
              {flaggedContent.length === 0 ? (
                <p className="text-xs text-muted-foreground">Nothing in the flagged queue.</p>
              ) : (
                flaggedContent.map((f) => (
                  <div key={f.id} className="rounded-md border p-2.5 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-medium">
                        {formatFieldName(f.violation_type ?? "violation")}
                      </span>
                      {f.severity && (
                        <Badge variant="outline" className="text-[10px] px-1.5 py-0">{formatFieldName(f.severity)}</Badge>
                      )}
                      {f.content_type && (
                        <span className="text-[10px] text-muted-foreground">{formatFieldName(f.content_type)}</span>
                      )}
                    </div>
                    {f.flagged_content && (
                      <p className="text-xs text-muted-foreground line-clamp-2">{f.flagged_content}</p>
                    )}
                    {f.detected_at && (
                      <p className="text-[10px] text-muted-foreground">
                        {new Date(f.detected_at).toLocaleString()}
                      </p>
                    )}
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Areas with nothing open, named once; areas that could not be read, named as such */}
      {!quietWindow && (nothingOpenIn.length > 0 || unread.length > 0) && (
        <Card id={show.cda ? undefined : "cda-queue"}>
          <CardContent className="p-4 space-y-2 text-sm">
            {nothingOpenIn.length > 0 && (
              <p className="flex items-start gap-2">
                <CheckCircle2 className="h-4 w-4 text-green-600 mt-0.5 shrink-0" aria-hidden />
                <span><span className="font-medium">Nothing open in:</span> {nothingOpenIn.join(" · ")}</span>
              </p>
            )}
            {unread.length > 0 && (
              <p className="flex items-start gap-2 text-red-800" role="alert">
                <AlertTriangle className="h-4 w-4 mt-0.5 shrink-0" aria-hidden />
                <span>
                  <span className="font-medium">Couldn&apos;t load:</span> {unread.join(" · ")} — not counted as clear.{" "}
                  <Link href="/dashboard/compliance" className="underline underline-offset-2">Try again</Link>
                </span>
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Regulatory changes — review UI over the weekly regulatory watcher */}
      {show.reg && <RegulatoryChangesPanel changes={regChanges} />}

      {/* OS Intelligence — balanced columns (no blank well under a short card); empty areas live in the line above. Two
          columns, not three: with the usual four cards, three columns left the CDA card alone on a row at 1440 with two
          thirds of the row blank beside it (lane FQ5); two columns pair them. */}
      <div className="columns-1 gap-6 lg:columns-2 [&>*]:mb-6 [&>*]:break-inside-avoid">
        {!quietWindow && <ComplianceRiskRadar
          measured={windowReviewed || allLogs.length > 0}
          flaggedFiles={flaggedFiles.length}
          openExceptions={openExceptions}
          missingDisclosures={missingDisclosures.length}
          criticalPressure={criticalPressure}
          reviewBacklog={reviewBacklog}
          complianceRate={complianceRate}
        />}
        {show.flagged && <FlaggedFilesPanel flaggedFiles={flaggedFiles} />}
        {show.disclosures && <MissingDisclosuresPanel missingDisclosures={missingDisclosures} />}
        {show.exceptions && <ExceptionReviewPanelWrapper exceptions={exceptions} />}
        {/* id target for command-palette-items.ts "View pending CDAs" → /dashboard/compliance#cda-queue (anchor-census 4a) */}
        {show.cda && (
          <div id="cda-queue">
            <CdaReviewPanel />
          </div>
        )}
        {show.audit && <AuditFeedPanel auditEvents={auditEvents || []} />}
        <AIComplianceReviewPanel />
        <PolicyReportingPanel
          measured={windowReviewed}
          complianceRate={complianceRate}
          totalViolations={monthlyReport.totalViolations}
          criticalViolations={monthlyReport.criticalViolations}
          totalCommunications={monthlyReport.totalCommunications}
        />
      </div>

      {/* Retention Schedule — document_retention rows, purge-due first */}
      {show.retention && (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <ClipboardCheck className="h-4 w-4 text-primary" />
            Retention Schedule
          </CardTitle>
          <CardDescription>
            Document retention windows for closed transactions — earliest purge dates first
          </CardDescription>
        </CardHeader>
        <CardContent>
          {retentionRows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2 text-center">
              No documents on a retention schedule yet. Schedules are created when transactions close.
            </p>
          ) : (
            <div className="space-y-2">
              {retentionRows.map((row) => {
                const purgeDue = !!row.delete_after_date && row.delete_after_date <= todayDateStr
                return (
                  <div
                    key={row.id}
                    className={`flex items-center justify-between p-3 rounded-lg border ${
                      purgeDue ? "border-red-200 bg-red-50" : ""
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">
                        {retentionDocNames[row.document_id] ?? "Document"}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        <span className="capitalize">{row.retention_category ?? "uncategorized"}</span>
                        {row.retention_years != null && ` · ${row.retention_years} year${row.retention_years !== 1 ? "s" : ""}`}
                        {row.transaction_close_date &&
                          ` · closed ${new Date(row.transaction_close_date).toLocaleDateString()}`}
                      </p>
                    </div>
                    <Badge variant={purgeDue ? "destructive" : "outline"} className="text-xs shrink-0">
                      {row.delete_after_date
                        ? `${purgeDue ? "Purge due" : "Delete after"} ${new Date(row.delete_after_date).toLocaleDateString()}`
                        : "No purge date"}
                    </Badge>
                  </div>
                )
              })}
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {/* Document scan verdicts + open field obligations — the readers for
          compliance_checks.check_type/findings and compliance_tasks.agent_id */}
      {(show.scans || show.tasks) && (
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {show.scans && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <ClipboardCheck className="h-4 w-4 text-primary" />
              Document Scan Verdicts
            </CardTitle>
            <CardDescription>
              Signature and state-compliance scans recorded on client document uploads
            </CardDescription>
          </CardHeader>
          <CardContent>
            {scanRows.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2 text-center">
                No document scans recorded yet. Scans run automatically on client document uploads.
              </p>
            ) : (
              <div className="space-y-2">
                {scanRows.map((row) => {
                  const f = (row.findings ?? {}) as Record<string, any>
                  const sig = f.signatureCompleteness as Record<string, any> | undefined
                  const missing = [
                    ...(Array.isArray(sig?.missingSignatures) ? sig!.missingSignatures : []),
                    ...(Array.isArray(sig?.missingInitials) ? sig!.missingInitials : []),
                  ]
                  const stateIssues = Array.isArray(f.stateComplianceIssues) ? f.stateComplianceIssues : []
                  const bad = row.status === "fail" || missing.length > 0 || stateIssues.length > 0
                  return (
                    <div key={row.id} className={`p-3 rounded-lg border ${bad ? "border-amber-200 bg-amber-50" : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium capitalize">
                          {(row.check_type ?? "check").replace(/_/g, " ")}
                        </p>
                        <Badge variant={bad ? "destructive" : "outline"} className="text-xs capitalize shrink-0">
                          {row.status ?? "unknown"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {missing.length > 0 && `Missing: ${missing.slice(0, 3).join(", ")}${missing.length > 3 ? "…" : ""}`}
                        {missing.length > 0 && stateIssues.length > 0 && " · "}
                        {stateIssues.length > 0 && `${stateIssues.length} state issue${stateIssues.length !== 1 ? "s" : ""}`}
                        {missing.length === 0 && stateIssues.length === 0 && "No missing signatures or state issues found"}
                        {row.created_at && ` · ${new Date(row.created_at).toLocaleDateString()}`}
                      </p>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
        )}

        {show.tasks && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600" />
              Open Field Obligations
            </CardTitle>
            <CardDescription>
              Pending compliance duties (escrow deposit delivery, etc.) and the agent each one sits with
            </CardDescription>
          </CardHeader>
          <CardContent>
            {openTasks.length === 0 ? (
              <p className="text-sm text-muted-foreground py-2 text-center">
                No open obligations. Deposit-delivery duties appear here when deposits are recorded.
              </p>
            ) : (
              <div className="space-y-2">
                {openTasks.map((t) => {
                  const overdue = !!t.due_date && t.due_date.slice(0, 10) <= todayDateStr
                  return (
                    <div key={t.id} className={`p-3 rounded-lg border ${overdue ? "border-red-200 bg-red-50" : ""}`}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-medium capitalize">{(t.task_type ?? "task").replace(/_/g, " ")}</p>
                        <Badge variant={overdue ? "destructive" : "outline"} className="text-xs shrink-0">
                          {t.due_date ? `due ${new Date(t.due_date).toLocaleDateString()}` : "no due date"}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">
                        {t.agentName ? `Agent: ${t.agentName}` : "Unassigned"}
                        {t.description && ` · ${t.description}`}
                      </p>
                    </div>
                  )
                })}
              </div>
            )}
          </CardContent>
        </Card>
        )}
      </div>
      )}

      {/* Document Access Audit — the reader for document_audit_trail
          (action/document_id/document_source/notes/performed_by_type) */}
      {show.access && (
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium flex items-center gap-2">
            <ScrollText className="h-4 w-4 text-primary" />
            Document Access Audit
            {documentAccessAudit.rows.length > 0 && (
              <Badge variant="outline" className="text-xs">{documentAccessAudit.rows.length}</Badge>
            )}
          </CardTitle>
          <CardDescription>
            Sends for signature, share links, and template-generated documents — most recent first
          </CardDescription>
        </CardHeader>
        <CardContent>
          {documentAccessAudit.error ? (
            <p className="text-sm text-muted-foreground py-2 text-center">{documentAccessAudit.error}</p>
          ) : documentAccessAudit.rows.length === 0 ? (
            <p className="text-sm text-muted-foreground py-2 text-center">
              No document access events recorded yet.
            </p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {documentAccessAudit.rows.map((row) => (
                <div key={row.id} className="flex items-center justify-between gap-2 p-3 rounded-lg border">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">
                      {row.documentName ?? "Document"}
                    </p>
                    <p className="text-xs text-muted-foreground truncate">
                      {row.notes ?? row.action.replace(/_/g, " ")}
                    </p>
                    <p className="text-[10px] text-muted-foreground mt-0.5">
                      {row.performedByName ?? row.performedByType ?? "system"} · {new Date(row.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-xs capitalize shrink-0">
                    {row.action.replace(/_/g, " ")}
                  </Badge>
                </div>
              ))}
              {documentAccessAudit.unresolvedCount > 0 && (
                <p className="text-xs text-muted-foreground pt-1">
                  +{documentAccessAudit.unresolvedCount} event{documentAccessAudit.unresolvedCount !== 1 ? "s" : ""} on a document type this audit does not yet resolve.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
      )}

      {/* Alert Banner */}
      <Alert>
        <AlertTriangle className="h-4 w-4" />
        <AlertDescription>
          <strong>Important:</strong> Cold leads can ONLY receive email or print mail communications. All marketing
          content must be approved before distribution.
        </AlertDescription>
      </Alert>

      {/* Main Content Tabs - Preserved from Original */}
      <Tabs defaultValue="pending" className="space-y-4">
        {/* The strip scrolls sideways on a phone; the fade on the right edge says there is more. */}
        {/* Every tab visible at every width: the strip WRAPS onto a second row on a phone instead of scrolling sideways
            behind a fade (at 390 it was cut at "Approved l…", hiding five tabs with no scroller the reader could see). */}
        <div>
        <div className="pb-1">
        <TabsList className="flex h-auto w-full flex-wrap justify-start gap-1">
          <TabsTrigger value="submit">Submit Content</TabsTrigger>
          <TabsTrigger value="pending" id="pending">
            Pending Approvals
            {pendingApprovals.length > 0 && (
              <Badge variant="destructive" className="ml-2">
                {pendingApprovals.length}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="library">Approved Library</TabsTrigger>
          <TabsTrigger value="violations" id="violations">
            Violations
            {monthlyReport.totalViolations > 0 && (
              <Badge variant="secondary" className="ml-2">
                {monthlyReport.totalViolations}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="transactions" id="transactions">
            Transaction Compliance
            {blockingIssues > 0 && (
              <Badge variant="destructive" className="ml-2">
                {blockingIssues}
              </Badge>
            )}
          </TabsTrigger>
          <TabsTrigger value="fair-housing">Fair Housing</TabsTrigger>
          <TabsTrigger value="trid">TRID Timeline</TabsTrigger>
          <TabsTrigger value="certifications">
            Certifications
            {certStatus && certStatus.expiring > 0 && (
              <Badge variant="secondary" className="ml-2">{certStatus.expiring}</Badge>
            )}
          </TabsTrigger>
        </TabsList>
        </div>
        </div>

        <TabsContent value="submit" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Submit Content for Approval</CardTitle>
              <CardDescription>All marketing materials must be reviewed for compliance before distribution</CardDescription>
            </CardHeader>
            <CardContent>
              <Suspense fallback={<Skeleton className="h-[300px] w-full" />}>
                <SubmitContentForm userId={user?.id || ""} />
              </Suspense>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="pending" className="space-y-4">
          <Suspense fallback={<Skeleton className="h-[400px] w-full" />}>
            <PendingApprovalsList initialApprovals={pendingApprovals} reviewerId={user?.id || ""} />
          </Suspense>
        </TabsContent>

        <TabsContent value="library" className="space-y-4">
          <Suspense fallback={<Skeleton className="h-[400px] w-full" />}>
            <ApprovedContentLibrary />
          </Suspense>
        </TabsContent>

        <TabsContent value="violations" className="space-y-4">
          <Suspense fallback={<Skeleton className="h-[400px] w-full" />}>
            <ViolationsDashboard initialViolations={violations} report={monthlyReport} />
          </Suspense>
        </TabsContent>

        <TabsContent value="transactions" className="space-y-4">
          <Suspense fallback={<Skeleton className="h-[400px] w-full" />}>
            <TransactionComplianceTab initialLogs={transactionComplianceLogs.logs} />
          </Suspense>
        </TabsContent>

        <TabsContent value="fair-housing" className="space-y-4">
          <FairHousingScanner />
        </TabsContent>

        <TabsContent value="trid" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <ClipboardCheck className="h-4 w-4 text-primary" />
                TRID Compliance Timeline
              </CardTitle>
              <CardDescription>
                TRID (TILA-RESPA Integrated Disclosure) compliance is monitored per transaction.
                Use the links below to access TRID timelines for active transactions.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Summary from transaction compliance logs filtered for TRID-related checks */}
              {(() => {
                const TRID_CHECK_TYPES = new Set([
                  "trid_disclosure",
                  "trid_timeline",
                  "loan_estimate",
                  "closing_disclosure",
                ])
                const tridLogs = allLogs.filter(l =>
                  (l.check_type && TRID_CHECK_TYPES.has(l.check_type)) ||
                  l.check_type?.toLowerCase().startsWith("trid_")
                )
                const tridPending = tridLogs.filter(l => l.status === "pending" || l.status === "needs_review")
                const tridPassed = tridLogs.filter(l => l.status === "pass")

                return (
                  <div className="space-y-4">
                    <div className="grid grid-cols-3 gap-4">
                      <div className="text-center p-4 rounded-lg bg-muted">
                        <p className="text-2xl font-bold">{tridLogs.length}</p>
                        <p className="text-xs text-muted-foreground mt-1">TRID Checks</p>
                      </div>
                      <div className="text-center p-4 rounded-lg bg-green-50 border border-green-200">
                        <p className="text-2xl font-bold text-green-700">{tridPassed.length}</p>
                        <p className="text-xs text-green-700 mt-1">Passed</p>
                      </div>
                      <div className="text-center p-4 rounded-lg bg-yellow-50 border border-yellow-200">
                        <p className="text-2xl font-bold text-yellow-700">{tridPending.length}</p>
                        <p className="text-xs text-yellow-700 mt-1">Pending</p>
                      </div>
                    </div>

                    {tridPending.length > 0 && (
                      <div className="space-y-2">
                        <p className="text-sm font-medium">Pending TRID Items</p>
                        {tridPending.slice(0, 5).map((l: any) => (
                          <div key={l.id} className="flex items-center justify-between p-3 rounded-lg border bg-yellow-50">
                            <div>
                              <p className="text-sm font-medium">{l.check_type?.replace(/_/g, " ").replace(/\b\w/g, (c: string) => c.toUpperCase())}</p>
                              {l.notes && <p className="text-xs text-muted-foreground">{l.notes}</p>}
                            </div>
                            {l.transaction_id && (
                              <Link
                                href={`/dashboard/transactions/${l.transaction_id}`}
                                className="flex items-center gap-1 text-xs text-blue-600 hover:underline"
                              >
                                View Transaction
                                <ExternalLink className="h-3 w-3" />
                              </Link>
                            )}
                          </div>
                        ))}
                        {tridPending.length > 5 && (
                          <p className="text-xs text-muted-foreground">+{tridPending.length - 5} more pending items</p>
                        )}
                      </div>
                    )}

                    {tridLogs.length === 0 && (
                      <div className="text-center py-8 text-muted-foreground">
                        <ClipboardCheck className="h-10 w-10 mx-auto mb-3 opacity-40" />
                        <p className="text-sm">No TRID compliance checks found.</p>
                        <p className="text-xs mt-1">TRID timelines are created automatically when transactions are set up.</p>
                      </div>
                    )}

                    <div className="pt-2 border-t">
                      <p className="text-xs text-muted-foreground mb-2">Manage TRID timelines per transaction:</p>
                      <Link href="/dashboard/transactions" className="text-sm text-blue-600 hover:underline flex items-center gap-1">
                        Go to Transaction List
                        <ExternalLink className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                )
              })()}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="certifications" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-base">
                <Award className="h-4 w-4 text-primary" />
                License &amp; Certification Status
              </CardTitle>
              <CardDescription>Current certification and licensing status for your profile</CardDescription>
            </CardHeader>
            <CardContent>
              {certStatus ? (
                <div className="grid grid-cols-3 gap-4">
                  <div className="text-center p-4 rounded-lg bg-green-50 border border-green-200">
                    <p className="text-2xl font-bold text-green-700">{certStatus.active}</p>
                    <p className="text-xs text-green-700 mt-1">Active</p>
                  </div>
                  <div className="text-center p-4 rounded-lg bg-yellow-50 border border-yellow-200">
                    <p className="text-2xl font-bold text-yellow-700">{certStatus.expiring}</p>
                    <p className="text-xs text-yellow-700 mt-1">Expiring Soon</p>
                  </div>
                  <div className="text-center p-4 rounded-lg bg-red-50 border border-red-200">
                    <p className="text-2xl font-bold text-red-700">{certStatus.expired}</p>
                    <p className="text-xs text-red-600 mt-1">Expired</p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">No certification data available. Add certifications in your agent profile.</p>
              )}
              {certStatus && certStatus.expiring > 0 && (
                <Alert className="mt-4 border-yellow-300 bg-yellow-50">
                  <AlertTriangle className="h-4 w-4 text-yellow-700" />
                  <AlertDescription className="text-yellow-800">
                    {certStatus.expiring} certification{certStatus.expiring !== 1 ? "s" : ""} expiring within 30 days. Renew to maintain compliance.
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  )
}
