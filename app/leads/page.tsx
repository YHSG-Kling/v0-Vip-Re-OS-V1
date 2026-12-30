"use client"

import { useState, useEffect, Fragment, useCallback } from "react"
import { useRouter } from "next/navigation"
// TOMBSTONE (orphan doctrine §1.3): `CardHeader` and `CardTitle` were imported here
// and rendered NOWHERE across this 2,300-line surface — every one of its 12 cards is a
// bare <Card><CardContent> with its heading laid out inline. The SURVIVORS are the
// CardHeader/CardTitle exports of components/ui/card.tsx, used by the surfaces that do
// render a titled card. Nothing moved out of this file and no heading was lost.
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Badge } from "@/components/ui/badge"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import {
  Upload,
  Search,
  Sparkles,
  Contact,
  X,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  TrendingUp,
  ChevronDown,
  ChevronUp,
  Home,
  Brain,
  ExternalLink,
  Zap,
  Users,
  Bot,
  ShieldCheck,
} from "lucide-react"
import { AdminAssignmentPanel } from "@/app/components/leads/AdminAssignmentPanel"
import { LeadStatusBadge } from "@/app/components/leads/LeadStatusBadge"
import { readinessLabel, readinessPhrase } from "@/lib/lead-readiness/readiness-labels"
import {
  getLeadsAdmin,
  enrichLead,
  rejectLead,
  reopenLead,
} from "@/app/actions/lead-management"
// TOMBSTONE (wave 159 round QZ, lane FF): `listUnassignedLeads` was imported here only to feed the Assign button's badge
// with a `limit: 1` probe that fell back to the probe's own row count, so the badge read 1 beside a card reading 24. The
// SURVIVOR is the tenant-wide pipeline stat, readLeadDeskStats (app/leads/lead-desk-view.tsx). The action itself
// still serves the assignment panel (app/components/leads/AdminAssignmentPanel.tsx).
import { convertLeadToContact } from "@/app/actions/lead-lifecycle"
import { batchEvaluateLeadReadiness } from "@/app/actions/lead-readiness/evaluate-readiness"
import { importLeads } from "@/app/actions/lead-management"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/app/components/ui/alert-dialog"
import { getHotLeads } from "@/app/actions/ai-auto-response"
// aiPropertyMatchGenius is deliberately NOT imported here: it resolves against
// contacts and refuses everything else (owner ruling), and every row on this
// screen is pre-conversion. See the note above the table.
import { getTopConversionCandidates } from "@/app/actions/ai-predictions"
import {
  getIntelligenceDashboardStats,
  getMotivatedSellers,
  getUnifiedLeadProfiles,
  deliverIntelligentValue,
  updateLeadProfile,
  getAgentWorkloadStats,
  runBatchDataSellerSignalProbe,
} from "@/app/actions/lead-intelligence"
import type { AgentWorkloadRow } from "@/app/actions/lead-intelligence"
import LeadIntelligencePanel from "@/app/components/intelligence/LeadIntelligencePanel"
import { initiateWhisperBridge, triggerAiVoiceCall } from "@/app/actions/voice-call-bridge"
import { aiBatchReengagement } from "@/app/actions/ai-lead-nurturing"
import { HotLeadCard } from "@/app/components/shared/HotLeadCard"
import { StaleLeadQueue } from "@/app/leads/components/StaleLeadQueue"
import { GhostRecoveryQueue } from "@/app/leads/components/GhostRecoveryQueue"
import type { Lead, LeadScore, LeadIntent, LeadStatus, LeadSource, LeadRejectionReasonCode } from "@/app/types/lead-management"
// The ONE rejection-reason list and its rule — the same ones rejectLead refuses on (owner ruling 2026-12-26, OI-P10-4).
import { LEAD_REJECTION_REASONS, LEAD_REJECTION_NOTE_MAX, decideLeadRejectionReason, decideLeadReopenReason, isLeadRejected, leadRejectionLine } from "@/app/types/lead-management"
import { cn } from "@/lib/utils"
import { createClient } from "@/lib/supabase/client"
import { toast } from "sonner"
// TOMBSTONE (lead-visibility consolidation): the two-step
// isTenantAdminOrPlatformStaff + resolveTenantAdmin dance this surface performed
// is DELETED. The survivor is lib/auth/lead-visibility.ts:resolveLeadVisibility,
// which does BOTH halves (user_type and a tenant-pinned grant, plus platform
// staff) in one call AND returns the ROW SCOPE this page needs.
//
// Those two functions were never wrong here — they are the tenant-ADMIN answer,
// and this surface needs the lead-DESK answer, which is a different question
// with the same members plus 'isa'. Deriving it once means this page and the
// server actions it calls cannot disagree about who sees the lead desk, which
// they did before this lane: the page admitted team_lead through
// TENANT_ADMIN_USER_TYPES while the actions it calls refused them, so a team
// lead reached a fully-rendered lead desk whose every action returned Forbidden.
//
// It is pure of server-only and runs client-side; the users / user_role_assignments
// / teams / agents reads it makes are subject to RLS exactly as the server-side
// call is.
import {
  resolveLeadVisibility,
  type LeadRowScope,
} from "@/lib/auth/lead-visibility"
// WAVE 159 round QZ (lane FF): the desk's header, scope line, empty state and score words, and the ONE unassigned count.
import {
  LEAD_DESK_NAME,
  LeadDeskHeader,
  LeadDeskEmptyState,
  awaitingAssignmentLine,
  formatAiScore,
  leadDeskEmptyKind,
  readLeadDeskStats,
  type LeadDeskStats,
} from "@/app/leads/lead-desk-view"

export default function LeadsPage() {
  const router = useRouter()

  // Role resolution state
  const [isAdminOrBroker, setIsAdminOrBroker] = useState(false)
  const [roleResolved, setRoleResolved] = useState(false)
  /**
   * The resolved ROW SCOPE. Null until role resolution finishes, and null is not
   * "no restriction" — every read below is guarded on `isAdminOrBroker`, which
   * only becomes true once a scope exists.
   */
  const [leadRowScope, setLeadRowScope] = useState<LeadRowScope | null>(null)

  // ── CSV IMPORT ──────────────────────────────────────────────────────────────
  // The dialog above used to be a picture of a dropzone over an importLeads
  // action with zero callers. These carry the real thing.
  const [importRows, setImportRows] = useState<Array<Record<string, string>>>([])
  const [importFileName, setImportFileName] = useState<string | null>(null)
  const [importing, setImporting] = useState(false)
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string } | null>(null)

  /**
   * Minimal RFC-4180-ish CSV parse: quoted fields, escaped quotes, commas and
   * newlines inside quotes. Deliberately small — a dependency is not warranted
   * for a four-column contact list — but NOT naive `split(",")`, because a lead
   * named "Smith, Jr." would silently shift every column after it and import
   * garbage under a real person's name.
   */
  const parseCsv = (text: string): Array<Record<string, string>> => {
    const rows: string[][] = []
    let row: string[] = [], field = "", inQuotes = false
    for (let i = 0; i < text.length; i++) {
      const c = text[i]
      if (inQuotes) {
        if (c === '"') {
          if (text[i + 1] === '"') { field += '"'; i++ } else inQuotes = false
        } else field += c
        continue
      }
      if (c === '"') { inQuotes = true; continue }
      if (c === ",") { row.push(field); field = ""; continue }
      if (c === "\n" || c === "\r") {
        if (c === "\r" && text[i + 1] === "\n") i++
        row.push(field); field = ""
        if (row.some((v) => v.trim() !== "")) rows.push(row)
        row = []
        continue
      }
      field += c
    }
    row.push(field)
    if (row.some((v) => v.trim() !== "")) rows.push(row)
    if (rows.length < 2) return []

    const headers = rows[0].map((h) => h.trim().toLowerCase())
    return rows.slice(1).map((r) => {
      const o: Record<string, string> = {}
      headers.forEach((h, i) => { o[h] = (r[i] ?? "").trim() })
      return o
    })
  }

  const handleCsvFile = async (file: File) => {
    setImportMsg(null)
    setImportFileName(file.name)
    try {
      const parsed = parseCsv(await file.text())
      setImportRows(parsed)
      if (parsed.length === 0) {
        setImportMsg({ ok: false, text: "No data rows found. The first line must be a header." })
      }
    } catch {
      setImportRows([])
      setImportMsg({ ok: false, text: "That file could not be read as CSV." })
    }
  }

  const handleImport = async () => {
    if (importRows.length === 0) return
    setImporting(true)
    setImportMsg(null)

    // Map the documented header set onto the Lead shape, tolerating the common
    // spellings. A row with neither an email nor a phone is DROPPED rather than
    // imported: it is unreachable, and importing it would inflate the count with
    // records no one can act on.
    const leads = importRows
      .map((r) => {
        const full = r["name"] ?? `${r["first_name"] ?? ""} ${r["last_name"] ?? ""}`.trim()
        const [first, ...rest] = full.split(/\s+/)
        return {
          first_name: r["first_name"] || first || "",
          last_name:  r["last_name"] || rest.join(" ") || "",
          email:      r["email"] || null,
          phone:      r["phone"] || r["phone_number"] || null,
          source:     r["source"] || "csv_import",
        }
      })
      .filter((l) => l.email || l.phone)

    const skipped = importRows.length - leads.length
    if (leads.length === 0) {
      setImporting(false)
      setImportMsg({ ok: false, text: "No row had an email or a phone number, so nothing could be imported." })
      return
    }

    const res = await importLeads(leads as any)
    setImporting(false)
    // importLeads returns { success, error, imported, deduped, unassigned } and
    // never throws — read it, so a refusal is not a silent no-op.
    if (!res.success) {
      setImportMsg({ ok: false, text: res.error ?? "Import failed" })
      return
    }
    setImportMsg({
      ok: true,
      text: `Imported ${res.imported}` +
        (res.deduped ? ` · ${res.deduped} already existed` : "") +
        (res.unassigned ? ` · ${res.unassigned} unassigned` : "") +
        (skipped ? ` · ${skipped} skipped (no email or phone)` : ""),
    })
    setImportRows([])
    setImportFileName(null)
    router.refresh()
  }

  // RETIRED: the "Available Leads" sheet and its `availableSheetOpen` state.
  // Owner ruling — "agents can't claim leads when they can only see contacts."
  // There is no brokerage pool for an agent to reach into: a lead belongs to the
  // brokerage until the tier's policy assigns it (automatically on positive
  // feedback) or a tenant admin assigns it by hand in AdminAssignmentPanel below.

  // Admin pipeline stats bar — and THE ONE unassigned number. The scope strip's line and the Unassigned card read
  // `pipelineStats.unassigned` (tenant-wide, from the session's brokerage); none of them counts the rows on this page. The
  // Assign button counts `pipelineStats.ready_to_assign` — the unassigned leads the assignment gate takes now, the rows that
  // read "Ready to assign" (OI-P10-3, wave 159 round QZ pass 11, lane YC). Null = not read or refused: no number is shown.
  const [pipelineStats, setPipelineStats] = useState<LeadDeskStats | null>(null)

  // Admin assignment panel
  const [adminPanelOpen, setAdminPanelOpen] = useState(false)
  const [userId, setUserId] = useState('')

  const [leads, setLeads] = useState<Lead[]>([])
  /**
   * Readiness state per lead id, from `batchEvaluateLeadReadiness`, which had no
   * caller. Its own docstring says it is for "dashboard views showing lead pipeline
   * status" and this is that view: without it the readiness lane was reachable only
   * one lead at a time from /leads/[leadId], so a pipeline could not be triaged by
   * who is actually ready. The action is authenticated, intersects the ids with the
   * caller's brokerage server-side and caps the batch at 200, so passing the visible
   * page of ids is safe.
   */
  const [readiness, setReadiness] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(0)

  // Filters
  const [search, setSearch] = useState("")
  const [scoreFilter, setScoreFilter] = useState<LeadScore | "all">("all")
  const [intentFilter, setIntentFilter] = useState<LeadIntent | "all">("all")
  const [statusFilter, setStatusFilter] = useState<LeadStatus | "all">("all")
  /** The Marked stale / Ghost Recovery views (tiles and alert strip). They are NOT `leads.status` values: a status filter of
   *  "stale" matched no row, so "Review leads" opened an empty desk. Each reads the column its tile counts. */
  const [pipelineFilter, setPipelineFilter] = useState<"stale" | "ghost" | null>(null)
  /** Phones: the four filter selects stay behind one "Filters" button so the first lead is not pushed off the screen. */
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [sourceFilter, setSourceFilter] = useState<LeadSource | "all">("all")
  // AI-ISA ownership. The table has rendered an AI-ISA column for admins the
  // whole time with no way to filter on it; the filter itself only became
  // available when app/actions/leads.ts:getLeads was retired onto getLeadsAdmin
  // and its `ai_isa_owner` predicate came with it.
  const [isaFilter, setIsaFilter] = useState<"all" | "ai" | "human">("all")
  /** The refusal from the last list read, or null. Rendered — never swallowed. */
  const [leadsError, setLeadsError] = useState<string | null>(null)

  // Sorting
  const [sortBy, setSortBy] = useState("created_at")
  const [sortOrder, setSortOrder] = useState<"asc" | "desc">("desc")

  // Actions
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  // Hot leads
  const [hotLeads, setHotLeads] = useState<any[]>([])
  const [hotLeadsLoading, setHotLeadsLoading] = useState(true)
  const [agentId, setAgentId] = useState('')
  const [deliveredProfiles, setDeliveredProfiles] = useState<Set<string>>(new Set())
  const [deliveringId, setDeliveringId] = useState<string | null>(null)
  const [brokerageId, setBrokerageId] = useState('')
  const [callingId, setCallingId] = useState<string | null>(null)

  // Reject confirmation — asks WHY before anything is written (owner ruling 2026-12-26, OI-P10-4). Cancel writes nothing.
  const [rejectLeadTarget, setRejectLeadTarget] = useState<Lead | null>(null)
  const [reopenLeadTarget, setReopenLeadTarget] = useState<Lead | null>(null)
  const [reopenReason, setReopenReason] = useState("")
  const [reopenError, setReopenError] = useState<string | null>(null)
  const [reopening, setReopening] = useState(false)
  const [rejectReason, setRejectReason] = useState<LeadRejectionReasonCode | "">("")
  const [rejectNote, setRejectNote] = useState("")
  const [rejectError, setRejectError] = useState<string | null>(null)
  const [rejecting, setRejecting] = useState(false)

  // Lead-to-contact conversion confirmation
  const [convertConfirmLead, setConvertConfirmLead] = useState<Lead | null>(null)
  const [convertingId, setConvertingId] = useState<string | null>(null)
  const [convertedIds, setConvertedIds] = useState<Set<string>>(new Set())
  const [convertSuccessMap, setConvertSuccessMap] = useState<Record<string, string>>({}) // leadId → contactId

  // Top conversion candidates
  const [conversionCandidates, setConversionCandidates] = useState<any[]>([])
  const [candidatesLoading, setCandidatesLoading] = useState(true)

  // Lead intelligence dashboard
  const [intelligenceStats, setIntelligenceStats] = useState<any>(null)
  const [motivatedSellers, setMotivatedSellers] = useState<any[]>([])
  const [sellersExpanded, setSellersExpanded] = useState(false)

  // Unified lead profiles (Part C — ready for outreach, min confidence 70)
  const [unifiedProfiles, setUnifiedProfiles] = useState<any[]>([])
  const [profilesLoading, setProfilesLoading] = useState(false)

  // TRIAGE — the profile card showed the AI's verdict and gave the agent no way
  // to correct or claim it. updateLeadProfile existed the whole time with no
  // caller, so a wrong temperature stayed wrong and nobody could take a profile.
  const [triagingId, setTriagingId] = useState<string | null>(null)

  // Who is carrying which share of the qualified pipeline (broker/admin only).
  const [workload, setWorkload] = useState<AgentWorkloadRow[]>([])
  const [workloadLoading, setWorkloadLoading] = useState(false)

  // Selected lead for inline LeadIntelligencePanel
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null)
  const [selectedLeadData, setSelectedLeadData] = useState<any>(null)

  // Batch reengagement
  const [batchReengagementLoading, setBatchReengagementLoading] = useState(false)
  const [batchReengagementResult, setBatchReengagementResult] = useState<any>(null)

  // BATCHDATA SELLER-SIGNAL PROBE — the session-triggered half of the lane whose
  // scheduled half is /api/cron/permit-signal-scan. The cron rotates the whole
  // lead base at 200 lookups a run; this button probes 25 for the operator who
  // does not want to wait for tomorrow's sweep.
  const [sellerProbeLoading, setSellerProbeLoading] = useState(false)
  const [sellerProbeResult, setSellerProbeResult] = useState<
    | null
    | {
        success: boolean
        error?: string
        signalsWritten?: number
        alreadyRecorded?: number
        leadsProbed?: number
        leadsAvailable?: number
        // BOTH BOARDS, as of the owner ruling "motivated sellers source is for
        // leads and contacts". The probe covers contacts too, so a panel that
        // reported only leads would understate what the run did AND misname it.
        contactsProbed?: number
        contactsAvailable?: number
        leadsSkippedConverted?: number
        writtenByType?: Record<string, number>
        writtenByEntity?: { lead: number; contact: number }
        errors?: string[]
      }
  >(null)

  // AI PROPERTY MATCH GENIUS — WITHDRAWN FROM THIS SCREEN BY OWNER RULING.
  //
  // The action behind this button now resolves its subject against the contacts
  // table and refuses anything else, because property search through IDX Broker is
  // a contacts capability. Every row on this screen comes from the pre-conversion
  // lane, so the button could only ever have produced a refusal — and a control
  // that reliably errors is worse than one that is not there, because it teaches
  // the agent to ignore failures.
  //
  // It is not deleted silently: the cell below says what happened and what to do
  // instead. The capability itself is intact on the contact record
  // (app/crm/contacts/[contactId] — the buyer overview calls the same action with a
  // contacts.id), so the route out of here is Convert, which is the button next to
  // this note.
  //
  // The result state and its inline panel went with it; there is no longer any way
  // to populate them from this screen.

  const handleBatchReengagement = async () => {
    if (!agentId) return
    setBatchReengagementLoading(true)
    setBatchReengagementResult(null)
    try {
      const res = await aiBatchReengagement({ agentId, daysInactive: 30, maxLeads: 50 })
      setBatchReengagementResult(res)
    } catch (err) {
      setBatchReengagementResult({ success: false, error: "Failed to run batch reengagement" })
    } finally {
      setBatchReengagementLoading(false)
    }
  }

  // READS ITS OUTCOME. The action returns success:false when ANY lookup or write
  // was refused — the connector gateway and supabase-js both RESOLVE their
  // failures, so a run that wrote nothing looks identical to a clean one unless
  // the caller inspects `errors`. Nothing here says "triggered" or "refreshed";
  // it says what came back, and a refusal is rendered as a refusal.
  //
  // NO ARGUMENTS ARE PASSED, and none can be: the action takes no parameters
  // and resolves the tenant from the session. A brokerage id crossing this wire
  // would be the IDOR shape (CLAUDE.md §4).
  const handleSellerSignalProbe = async () => {
    setSellerProbeLoading(true)
    setSellerProbeResult(null)
    try {
      const res = await runBatchDataSellerSignalProbe()
      setSellerProbeResult(res)
      if (res.success) {
        // Newly written signals change the motivated-seller count on this tab.
        const stats = await getIntelligenceDashboardStats().catch(() => null)
        if (stats?.success) setIntelligenceStats(stats.stats)
      }
    } catch (err) {
      setSellerProbeResult({ success: false, error: "The seller-signal probe could not be reached." })
    } finally {
      setSellerProbeLoading(false)
    }
  }

  /** Re-reads the tenant-wide pipeline stat. A refused count clears the numbers (fail closed) rather than keeping stale ones. */
  const refreshPipelineStats = async (tenantId: string, scope: LeadRowScope | null) => {
    try {
      const res = await readLeadDeskStats(createClient(), { brokerageId: tenantId, scope })
      if (res.ok) setPipelineStats(res.stats)
      else {
        console.warn("[leads] pipeline counts refused:", res.error)
        setPipelineStats(null)
      }
    } catch (err) {
      console.warn("[leads] pipeline counts failed:", (err as any)?.message)
      setPipelineStats(null)
    }
  }

  // Fetch leads — respects resolved role; waits until role is known.
  // Non-admin agents never fetch leads — they see the gate screen instead.
  const fetchLeads = useCallback(async () => {
    if (!roleResolved) return
    if (!isAdminOrBroker) return
    setLoading(true)
    const result = await getLeadsAdmin({
      search: search || undefined,
      score: scoreFilter !== "all" ? scoreFilter : undefined,
      intent: intentFilter !== "all" ? intentFilter : undefined,
      status: statusFilter !== "all" ? statusFilter : undefined,
      // The same columns readLeadDeskStats counts (app/leads/lead-desk-view.tsx).
      leadStage: pipelineFilter === "stale" ? "stale" : undefined,
      reengagementStatus: pipelineFilter === "ghost" ? "active" : undefined,
      source: sourceFilter !== "all" ? sourceFilter : undefined,
      page,
      limit: 10,
      sortBy,
      sortOrder,
      adminView: isAdminOrBroker,
      // Merged onto this action from the retired app/actions/leads.ts:getLeads.
      aiIsaOwner: isaFilter === "all" ? undefined : isaFilter === "ai",
    })

    if (result.success) {
      const rows = result.leads as Lead[]
      setLeads(rows)
      setTotal(result.total)
      setTotalPages(result.totalPages)
      setLeadsError(null)

      // BUILT (orphan doctrine §1.2 — no duplicate existed, the capability is wanted).
      // THE WRITER FOR `readiness` — the half this surface was missing. The state at
      // page.tsx:280 and the Readiness column that renders it were already here, and
      // `batchEvaluateLeadReadiness` was already IMPORTED at page.tsx:62 — but nothing
      // ever called setReadiness, so the column could only ever print "—" and the
      // import was dead. That is one orphan seen from both ends: an action with no
      // caller and a rendered cell with no writer.
      //
      // It goes here rather than in its own effect so the evaluation is pinned to the
      // page of rows that just arrived; a separate effect would race the list and
      // could stamp the previous page's verdicts onto the new rows.
      //
      // SAFE BY THE ACTION'S OWN CONTRACT (see evaluate-readiness.ts:91-103): it is
      // authenticated, it INTERSECTS the ids with the caller's brokerage server-side,
      // and it caps the batch at 200 — this page asks for 10. Ids are never trusted
      // from here, and none of that gate is duplicated client-side.
      //
      // BEST-EFFORT AND NON-BLOCKING. Readiness is an ADVISORY column; a refusal must
      // not blank the lead list that already loaded. But it must not lie either — a
      // failed evaluation clears the map to "—" (unknown) rather than leaving the
      // previous page's verdicts on screen, which is the same mistake `setLeadsError`
      // above exists to prevent.
      try {
        const ids = rows.map((l) => l.id).filter(Boolean)
        if (ids.length === 0) {
          setReadiness({})
        } else {
          const readinessRes = await batchEvaluateLeadReadiness(ids)
          if (readinessRes.error) {
            console.warn("[leads] readiness evaluation refused:", readinessRes.error)
            setReadiness({})
          } else {
            const next: Record<string, string> = {}
            for (const e of readinessRes.evaluations) {
              if (e.evaluation?.state) next[e.leadId] = e.evaluation.state
            }
            setReadiness(next)
          }
        }
      } catch (err) {
        console.warn("[leads] readiness evaluation failed:", (err as any)?.message)
        setReadiness({})
      }
    } else {
      // READ THE OUTCOME. A refused list used to leave the previous page of rows
      // on screen with no indication that the refresh had failed.
      setLeads([])
      setReadiness({})
      setLeadsError(result.error ?? "The lead list could not be loaded.")
    }
    setLoading(false)
  }, [roleResolved, isAdminOrBroker, search, scoreFilter, intentFilter, statusFilter, pipelineFilter, sourceFilter, isaFilter, page, sortBy, sortOrder])

  useEffect(() => {
    fetchLeads()
  }, [fetchLeads])

  // Load hot leads, resolve agentId, and enforce role-based access
  useEffect(() => {
    const loadHotLeads = async () => {
      const supabase = createClient()
      const { data: { user } } = await supabase.auth.getUser()
      if (!user) return

      setUserId(user.id)

      // Resolve user role
      const { data: profile } = await supabase
        .from("users")
        // brokerage_id joins the select because the GRANT half of the admin rule
        // must be PINNED to the caller's own tenant — a grant administering a
        // different brokerage authorises nothing.
        .select("user_type, role, platform_role, brokerage_id")
        .eq("id", user.id)
        .single()

      const resolvedType = profile?.user_type ?? profile?.role ?? "agent"

      // ROUTING, NOT ACCESS. This list decides which seats belong on a DIFFERENT
      // screen; it is not a lead roster and must not be read as one. TC /
      // compliance_officer / vendor / lender / title_agent work contacts, and
      // `isa` — which the one lead roster DOES admit — has its own console at
      // /dashboard/isa, so it is sent there rather than to a second lead desk.
      // Agents fall through to the explanatory gate screen below (no lead data is
      // fetched or rendered for them). Server actions re-enforce the real gate.
      //
      // team_lead is deliberately NOT in this list: on a team-tier tenant the
      // team lead IS the admin (owner ruling), and this redirect used to bounce
      // them off the only surface where their assignment settings are exercised.
      if (["tc", "transaction_coordinator", "vendor", "lender", "compliance_officer", "compliance_manager", "isa", "title_agent"].includes(resolvedType)) {
        router.push("/dashboard")
        return
      }

      // THE ONE LEAD-VISIBILITY ANSWER — admission and ROW SCOPE together, both
      // role sources plus platform staff, in a single call. It replaces the
      // pure-predicate-then-grant-read pair this page used to run by hand.
      //
      // The SECOND SEAT is still admitted: the grant half is inside the resolver
      // (MEASURED live, on the solo tenant 231f4e64-… that person is
      // agent1@yourbrokerage.com, user_type 'agent' holding an 'admin' grant
      // pinned to their own brokerage). A refused grant read is still NOT an
      // admin answer — the resolver returns `allowed:false, status:"unresolved"`,
      // so this page stays closed exactly as the server actions do.
      const vis = await resolveLeadVisibility(supabase, {
        userId: user.id,
        userType: resolvedType,
        platformRole: String((profile as any)?.platform_role ?? "") || null,
        brokerageId: (profile as any)?.brokerage_id ?? null,
      })
      const adminBroker = vis.allowed
      setLeadRowScope(vis.allowed ? vis.scope : null)
      setIsAdminOrBroker(adminBroker)

      // Resolve brokerageId from users table
      const { data: userRow } = await supabase
        .from("users")
        .select("brokerage_id")
        .eq("id", user.id)
        .single()
      if (userRow?.brokerage_id) {
        setBrokerageId(userRow.brokerage_id)
      }

      // Resolve agentId
      const { data: agentRow } = await supabase
        .from("agents")
        .select("id")
        .eq("user_id", user.id)
        .maybeSingle()
      const resolvedAgentId = agentRow?.id || ''
      setAgentId(resolvedAgentId)

      // Mark role resolved — triggers fetchLeads
      setRoleResolved(true)

      // THE PIPELINE STAT — the one source of every unassigned number on this desk (badge, scope strip, card).
      //
      // TEAM ROW SCOPE: the unassigned pool belongs to the BROKERAGE (an unworked lead has no agent and therefore no
      // team), so under a true team scope the unassigned count is 0 — correct, not broken. Where the actor's team IS the
      // tenant the resolver has already collapsed the scope to 'brokerage' and the count is the tenant's. The scope is
      // applied to every bucket: a stats bar counting brokerage-wide over a table showing one team's rows tells the
      // reader they are looking at their own board when they are not.
      if (adminBroker && userRow?.brokerage_id) {
        void refreshPipelineStats(userRow.brokerage_id, vis.allowed ? vis.scope : null)
      }

      // Load hot leads
      try {
        const leads = await getHotLeads(5)
        setHotLeads(Array.isArray(leads) ? leads : [])
      } catch {
        setHotLeads([])
      } finally {
        setHotLeadsLoading(false)
      }

      // Load top conversion candidates
      try {
        const candidates = await getTopConversionCandidates(3)
        setConversionCandidates(Array.isArray(candidates) ? candidates : [])
      } catch {
        setConversionCandidates([])
      } finally {
        setCandidatesLoading(false)
      }

      // Load intelligence stats + motivated sellers + unified profiles in parallel
      setProfilesLoading(true)
      const [statsResult, sellersResult, profilesResult] = await Promise.all([
        getIntelligenceDashboardStats().catch(() => null),
        getMotivatedSellers({ min_score: 60 }).catch(() => ({ success: false, sellers: [] })),
        getUnifiedLeadProfiles({ ready_for_outreach: true, min_confidence: 70 }).catch(() => ({ success: false, profiles: [] })),
      ])
      if (statsResult?.success) setIntelligenceStats(statsResult.stats)
      setMotivatedSellers(sellersResult?.sellers ?? [])
      setUnifiedProfiles(profilesResult?.profiles ?? [])
      setProfilesLoading(false)
    }
    loadHotLeads()
  }, [])

  // Workload distribution — only meaningful to someone who can move work
  // between agents, so it loads only once the role is known to be broker/admin.
  useEffect(() => {
    if (!roleResolved || !isAdminOrBroker) return
    let cancelled = false
    const loadWorkload = async () => {
      setWorkloadLoading(true)
      try {
        const result = await getAgentWorkloadStats()
        if (!cancelled && result.success) setWorkload(result.workload)
      } catch (error) {
        console.error("[leads] Agent workload load failed:", error)
      } finally {
        if (!cancelled) setWorkloadLoading(false)
      }
    }
    loadWorkload()
    return () => {
      cancelled = true
    }
  }, [roleResolved, isAdminOrBroker])

  /**
   * Apply one triage change to a unified profile and reflect the row the server
   * actually wrote — not the value that was clicked. updateLeadProfile resolves
   * "me" to an agents.id and refuses a profile outside this brokerage, so a
   * refused change must not look applied.
   */
  const applyProfileTriage = async (
    profileId: string,
    updates: Parameters<typeof updateLeadProfile>[1],
  ) => {
    setTriagingId(profileId)
    try {
      const result = await updateLeadProfile(profileId, updates)
      if (!result.success) {
        toast.error(result.error ?? "Could not update this profile")
        return
      }
      setUnifiedProfiles((prev) =>
        prev.map((p) => (p.id === profileId ? { ...p, ...result.profile } : p)),
      )
      toast.success("Profile updated")
      if (isAdminOrBroker) {
        const refreshed = await getAgentWorkloadStats()
        if (refreshed.success) setWorkload(refreshed.workload)
      }
    } catch (error: any) {
      toast.error(error?.message ?? "Could not update this profile")
    } finally {
      setTriagingId(null)
    }
  }

  // Debounced search — only runs after role is resolved
  useEffect(() => {
    if (!roleResolved) return
    const timer = setTimeout(() => {
      if (page === 1) {
        fetchLeads()
      } else {
        setPage(1)
      }
    }, 500)
    return () => clearTimeout(timer)
  }, [search, roleResolved])

  const handleSort = (column: string) => {
    if (sortBy === column) {
      setSortOrder(sortOrder === "asc" ? "desc" : "asc")
    } else {
      setSortBy(column)
      setSortOrder("desc")
    }
  }

  const handleEnrich = async (leadId: string) => {
    setActionLoading(leadId)
    const result = await enrichLead(leadId)
    if (result.success) {
      fetchLeads()
    }
    setActionLoading(null)
  }

  const handleConvertToContact = async (lead: Lead) => {
    if (!agentId || !brokerageId) return
    setConvertingId(lead.id)
    try {
      const result = await convertLeadToContact({ leadId: lead.id, agentId, brokerageId })
      if (result.success) {
        setConvertedIds((prev) => new Set(prev).add(lead.id))
        const contactId = result.contactId
        if (contactId) {
          setConvertSuccessMap((prev) => ({ ...prev, [lead.id]: contactId }))
        }
        fetchLeads()
        setConvertConfirmLead(null)
        const toastMsg = (result as any).portalInviteCreated
          ? `${lead.first_name} converted — portal invite ready`
          : `${lead.first_name} converted — add email to send portal`
        toast.success(toastMsg)
        router.push(contactId ? `/crm?contact=${contactId}` : "/crm")
      } else {
        // Server-side refusal (e.g. lead not yet AI-ISA qualified) — show why.
        toast.error((result as any).message ?? "Conversion refused")
      }
    } catch (err) {
      // Surface the server-side refusal honestly — the canonical converter now
      // REFUSES unqualified leads (owner round 37: leads convert once the AI ISA
      // qualifies them), and the broker should see why nothing happened.
      toast.error(err instanceof Error ? err.message : "Conversion failed")
    }
    setConvertingId(null)
    setConvertConfirmLead(null)
  }

  /** Opens the reject dialog for one lead. Nothing is written until a reason is chosen and confirmed. */
  const openRejectDialog = (lead: Lead) => {
    setRejectLeadTarget(lead)
    setRejectReason("")
    setRejectNote("")
    setRejectError(null)
  }

  const closeRejectDialog = () => {
    if (rejecting) return
    setRejectLeadTarget(null)
    setRejectError(null)
  }

  const handleReject = async () => {
    const lead = rejectLeadTarget
    if (!lead) return
    // The dialog checks with the server action's own rule first, so a missing reason is said here without a round trip —
    // and the action refuses it again whatever this screen sends.
    const decided = decideLeadRejectionReason({ code: rejectReason, note: rejectNote })
    if (!decided.ok) {
      setRejectError(decided.error)
      return
    }
    setRejecting(true)
    setRejectError(null)
    setActionLoading(lead.id)
    try {
      const result = await rejectLead(lead.id, { code: decided.code, note: decided.note })
      if (result.success) {
        toast.success(`Lead rejected: ${decided.label}`)
        setRejectLeadTarget(null)
        fetchLeads()
        if (brokerageId) void refreshPipelineStats(brokerageId, leadRowScope)
      } else {
        setRejectError(result.error ?? "The lead was not rejected. Nothing was changed.")
      }
    } catch (err) {
      setRejectError(err instanceof Error ? err.message : "The lead was not rejected. Nothing was changed.")
    } finally {
      setRejecting(false)
      setActionLoading(null)
    }
  }

  const handleWhisperBridge = async (contactId: string, context: string) => {
    if (!agentId) return
    setCallingId(contactId + 'whisper')
    try {
      // Wave 159 (159E1): the door's answer is shown in words — a refusal (do-not-call, an opt-out, quiet hours where the
      // person lives, a phone not yet verified for calling) is never a silent no-op.
      let res = await initiateWhisperBridge({ contactId, context })
      // Open-deal hand dial after a stop request: the warning is confirmed before anything is dialled.
      if (res && !res.success && res.blockReason === "stop_warning_required" && window.confirm(res.error)) res = await initiateWhisperBridge({ contactId, context, acknowledgedStop: true })
      if (res?.success) toast.success("Calling you now — we'll connect the contact when you answer")
      else toast.error(res?.error ?? "The call was not placed")
    } catch (err: any) {
      toast.error(err?.message ?? "The call was not placed")
    }
    setCallingId(null)
  }

  const handleAiVoiceCall = async (contactId: string, triggerEvent: string) => {
    setCallingId(contactId + 'ai-voice')
    try {
      await triggerAiVoiceCall({ contactId, triggerEvent })
    } catch {}
    setCallingId(null)
  }

  /** Reopen a rejected lead — a reason is required; the action refuses without one whatever this screen sends. */
  const handleReopen = async () => {
    const lead = reopenLeadTarget
    if (!lead) return
    const decided = decideLeadReopenReason(reopenReason)
    if (!decided.ok) {
      setReopenError(decided.error)
      return
    }
    setReopening(true)
    setReopenError(null)
    try {
      const result = await reopenLead(lead.id, decided.reason)
      if (result.success) {
        toast.success("Lead reopened: not qualified yet")
        setReopenLeadTarget(null)
        fetchLeads()
        if (brokerageId) void refreshPipelineStats(brokerageId, leadRowScope)
      } else {
        setReopenError(result.error ?? "The lead was not reopened. Nothing was changed.")
      }
    } catch (err) {
      setReopenError(err instanceof Error ? err.message : "The lead was not reopened. Nothing was changed.")
    } finally {
      setReopening(false)
    }
  }

  const getScoreColor = (score: LeadScore) => {
    if (score <= 2) return "text-destructive"
    if (score === 3) return "text-warning"
    return "text-success"
  }

  const getScoreBadgeVariant = (score: LeadScore) => {
    if (score <= 2) return "destructive"
    if (score === 3) return "secondary"
    return "default"
  }

  const getSourceColor = (source: LeadSource) => {
    const colors: Record<LeadSource, string> = {
      scraped: "bg-primary text-primary-foreground",
      website_form: "bg-accent text-accent-foreground",
      ghl: "bg-muted text-muted-foreground",
      manual: "bg-secondary text-secondary-foreground",
    }
    return colors[source]
  }

  const getStatusColor = (status: LeadStatus) => {
    const colors: Record<LeadStatus, "default" | "secondary" | "destructive" | "outline"> = {
      new: "secondary",
      enriched: "default",
      qualified: "default",
      converted: "default",
      rejected: "destructive",
    }
    return colors[status]
  }

  // TOMBSTONE (wave 159 round QZ, lane FQ4 — CLAUDE.md §1 case 3, §6): a local `getLeadStatusBadge(lead)` stood here, a
  // second stage vocabulary ("AI-ISA Qualifying", "Ghost Recovery") that nothing on this page called. The one stage chip is
  // app/components/leads/LeadStatusBadge.tsx (leadStatusChips), which every row renders.

  /** One lead's row actions — the same controls in the table (md and up) and on the stacked phone card. */
  const renderLeadActions = (lead: Lead) => isLeadRejected(lead.status) ? (
    // A REJECTED lead is closed: the one thing a desk seat can do with it is reopen it.
    <Button
      variant="outline"
      size="sm"
      className="min-h-11"
      onClick={() => { setReopenLeadTarget(lead); setReopenReason(""); setReopenError(null) }}
      aria-haspopup="dialog"
      data-reopen-lead
    >
      Reopen
    </Button>
  ) : (
    <>
      {/* AI Property Match Genius USED to sit here. It is a
          CONTACT capability (owner ruling), so it is gone
          from this screen rather than left disabled.
          A disabled control with no handler is INERT, and
          this repo holds a zero-inert-controls invariant
          (scripts/wired-surface-simulator.ts): a control
          that cannot reach a capability teaches an agent to
          ignore controls. The withdrawal is not silent —
          the banner above this table says what moved and
          where to, once, instead of a dead icon on every
          row. */}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => handleEnrich(lead.id)}
        disabled={actionLoading === lead.id || lead.status === "enriched"}
        aria-label="Enrich this lead"
        title="Enrich this lead"
      >
        {actionLoading === lead.id ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Sparkles className="h-4 w-4" />
        )}
        {/* A word beside every icon at every width: three bare icons, one of them rejecting a lead, left a person guessing.
            The table makes room by holding Source under the name, and the actions wrap before they overflow. */}
        <span>Enrich</span>
      </Button>
      {/* Converted badge */}
      {convertedIds.has(lead.id) && convertSuccessMap[lead.id] ? (
        <a
          href={`/crm?contact=${convertSuccessMap[lead.id]}`}
          className="flex items-center gap-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-1 hover:bg-emerald-100"
        >
          <Contact className="h-3 w-3" />
          Open in CRM
        </a>
      ) : lead.agent_id === agentId &&
        lead.is_active &&
        (lead.lead_stage === "qualified" || lead.lead_stage === "claimed") ? (
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs border-emerald-300 text-emerald-800 hover:bg-emerald-50"
          onClick={() => setConvertConfirmLead(lead)}
          disabled={convertingId === lead.id}
        >
          {convertingId === lead.id ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Contact className="h-3 w-3 mr-1" />
          )}
          Convert
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          onClick={() => handleConvertToContact(lead)}
          disabled={actionLoading === lead.id || lead.status === "converted"}
          aria-label="Convert to a contact"
          title="Convert to a contact"
        >
          {/* A contact card, not a person-plus: under "Assign leads" a person-plus read as "assign" (lane FR-C). */}
          <Contact className="h-4 w-4" />
          <span>Convert</span>
        </Button>
      )}
      <Button
        variant="ghost"
        size="sm"
        onClick={() => openRejectDialog(lead)}
        disabled={actionLoading === lead.id}
        aria-label="Reject this lead"
        aria-haspopup="dialog"
        title="Reject this lead"
      >
        <X className="h-4 w-4" />
        <span>Reject</span>
      </Button>
    </>
  )

  /** The CSV import dialog — the header's control, and the first action of an empty desk. `primary` picks the filled button. */
  const renderImportDialog = (primary: boolean) => (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant={primary ? "default" : "outline"}>
          <Upload className="h-4 w-4 mr-2" />
          Import Leads
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Import Leads</DialogTitle>
          <DialogDescription>Upload a CSV file to import</DialogDescription>
        </DialogHeader>
        {/* THIS DIALOG WAS A PICTURE OF A DROPZONE. A dashed border, an
            upload icon and the words "Drop CSV file here or click to
            browse" — with no <input type="file">, no onClick, no onDrop
            and no submit button. Nothing could be dropped, nothing
            opened when clicked, and there was no way to commit. Behind
            it, importLeads was complete (dedupe, assignment, tenant
            gate) with ZERO callers anywhere in the repo. */}
        <div className="space-y-4 py-4">
          <label
            htmlFor="lead-csv-input"
            className="border-2 border-dashed border-border rounded-lg p-8 text-center block cursor-pointer hover:border-primary/50 transition-colors"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault()
              const f = e.dataTransfer.files?.[0]
              if (f) handleCsvFile(f)
            }}
          >
            <Upload className="h-12 w-12 text-muted-foreground mx-auto mb-3" />
            <p className="text-sm text-foreground font-medium">
              {importFileName ?? "Drop CSV file here or click to browse"}
            </p>
            <p className="text-xs text-muted-foreground mt-1">CSV format: name, email, phone, source</p>
            <input
              id="lead-csv-input"
              type="file"
              accept=".csv,text/csv"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) handleCsvFile(f)
              }}
            />
          </label>

          {importRows.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {importRows.length} row{importRows.length === 1 ? "" : "s"} parsed and ready to import.
            </p>
          )}
          {importMsg && (
            <p className={`text-xs ${importMsg.ok ? "text-emerald-700" : "text-destructive"}`}>
              {importMsg.text}
            </p>
          )}

          <Button
            className="w-full"
            disabled={importing || importRows.length === 0}
            onClick={handleImport}
          >
            {importing
              ? "Importing…"
              : `Import ${importRows.length || ""} lead${importRows.length === 1 ? "" : "s"}`.trim()}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )

  /** True when any list filter is set — the difference between "no leads yet" and "no leads match". */
  const filtersActive =
    !!search.trim() || scoreFilter !== "all" || intentFilter !== "all" || statusFilter !== "all" || sourceFilter !== "all" || isaFilter !== "all" || pipelineFilter !== null
  const clearAllFilters = () => {
    setScoreFilter("all"); setIntentFilter("all"); setStatusFilter("all"); setSourceFilter("all"); setIsaFilter("all"); setPipelineFilter(null); setSearch("")
  }
  const emptyKind = leadDeskEmptyKind({ total, filtersActive, error: leadsError })
  // WIDTH (wave 159 round QZ, lane FQ4): twelve columns pushed Created and Actions off the right edge at 1440. Email and phone
  // share one Contact cell, Source sits under the name (so Enrich / Convert / Reject keep their words at every desktop width),
  // the AI-ISA column folded into the Stage chips (leadStatusChips), and a column with NO value on
  // any row of this page (AI score, intent, readiness) is not drawn — an empty column of dashes is width, not information.
  const showAiScoreCol = leads.some((l) => formatAiScore(l.ai_score).scored)
  const showIntentCol = leads.some((l) => !!l.intent)
  const showReadinessCol = leads.some((l) => !!readiness[l.id])
  const leadTableColumns = 6 + (showAiScoreCol ? 1 : 0) + (showIntentCol ? 1 : 0) + (showReadinessCol ? 1 : 0)

  // Non-admin agents: show gate screen instead of leads table
  if (roleResolved && !isAdminOrBroker) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-7xl mx-auto">
          <div className="flex flex-col items-center justify-center h-64 text-center">
            <ShieldCheck className="h-12 w-12 text-muted-foreground mb-4" />
            <h3 className="font-semibold">Leads are managed by your brokerage</h3>
            <p className="text-sm text-muted-foreground mt-2">
              When a lead is qualified and assigned to you, it will appear as a Contact in your CRM.
            </p>
            <Button className="mt-4" onClick={() => router.push("/crm")}>
              Go to My Contacts
            </Button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-background px-4 py-6 sm:p-6">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header — THE LEAD DESK (one name: this H1 and the nav entry). The Assign count is the tenant-wide pipeline
            stat; the page clause is hidden while the desk is empty; one primary action. See app/leads/lead-desk-view.tsx. */}
        {roleResolved && isAdminOrBroker ? (
          <LeadDeskHeader
            total={total}
            page={page}
            totalPages={totalPages}
            unassigned={pipelineStats ? pipelineStats.unassigned : null}
            assignable={pipelineStats ? pipelineStats.ready_to_assign : null}
            onAssign={() => setAdminPanelOpen(true)}
            renderImport={renderImportDialog}
          />
        ) : (
          <h1 className="text-2xl font-bold text-foreground sm:text-3xl">{LEAD_DESK_NAME}</h1>
        )}
        {/* RETIRED: the agents-only "Available Leads" button. Agents see contacts, not a lead pool — the whole page
            already returns the "Leads are managed by your brokerage" gate above for non-admins, so this button was
            unreachable AND wrong in principle. */}

        {/* Role-aware context strip */}
        {roleResolved && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-lg border bg-card px-4 py-2.5">
            {isAdminOrBroker ? (
              <>
                <Badge className="bg-blue-100 text-blue-800 border-blue-200 hover:bg-blue-100">
                  Brokerage View — All Leads
                </Badge>
                {/* The tenant-wide stat — the same number as the Unassigned card, split in the row badges' own words
                    (its "ready to assign" part is the Assign button's count), never this page's ten rows. */}
                {awaitingAssignmentLine(pipelineStats) && (
                  <span className="text-sm text-muted-foreground" data-awaiting-assignment>
                    {awaitingAssignmentLine(pipelineStats)}
                  </span>
                )}
              </>
            ) : (
              <>
                <Badge className="bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-100">
                  My Leads
                </Badge>
                <span className="text-sm text-muted-foreground">Showing leads assigned to you</span>
              </>
            )}
          </div>
        )}

        <Tabs defaultValue="leads" className="space-y-6">
          <TabsList>
            <TabsTrigger value="leads">Leads</TabsTrigger>
            <TabsTrigger value="intelligence" className="flex items-center gap-1.5">
              <Brain className="h-3.5 w-3.5" />
              Intelligence
              {intelligenceStats?.readyForOutreach > 0 && (
                <span className="ml-1 rounded-full bg-primary text-primary-foreground text-xs px-1.5 py-0.5 leading-none">
                  {intelligenceStats.readyForOutreach}
                </span>
              )}
            </TabsTrigger>
          </TabsList>

          <TabsContent value="leads" className="space-y-6 mt-0">

        {/* Admin stale/ghost recovery alert strip */}
        {isAdminOrBroker && leads.length > 0 && (() => {
          const staleLeads = leads.filter((l: any) => l.lead_stage === "stale")
          const ghostLeads = leads.filter((l: any) => l.reengagement_status === "active")
          if (staleLeads.length === 0 && ghostLeads.length === 0) return null
          return (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="shrink-0 h-4 w-4 text-amber-700">
                  <svg viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4">
                    <path fillRule="evenodd" d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z" clipRule="evenodd" />
                  </svg>
                </span>
                <p className="text-sm text-amber-900 font-medium truncate">
                  {staleLeads.length > 0 && `${staleLeads.length} stale lead${staleLeads.length !== 1 ? "s" : ""} need attention`}
                  {staleLeads.length > 0 && ghostLeads.length > 0 && " — "}
                  {ghostLeads.length > 0 && `${ghostLeads.length} in AI ghost recovery`}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {staleLeads.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-amber-300 text-amber-800 hover:bg-amber-100 text-xs h-7"
                    onClick={() => { setPipelineFilter("stale"); setPage(1) }}
                  >
                    Review Stale
                  </Button>
                )}
                {ghostLeads.length > 0 && (
                  <Button
                    size="sm"
                    variant="outline"
                    className="border-amber-300 text-amber-800 hover:bg-amber-100 text-xs h-7"
                    onClick={() => { setPipelineFilter("ghost"); setPage(1) }}
                  >
                    Review Ghost Recovery
                  </Button>
                )}
              </div>
            </div>
          )
        })()}

        {/* Agent: AI-ISA active notification strip */}
        {!isAdminOrBroker && agentId && (() => {
          const isaActiveLeads = leads.filter(
            (l: any) => l.agent_id === agentId && l.lifecycle_state === "isa_qualifying"
          )
          if (isaActiveLeads.length === 0) return null
          return (
            <div className="flex items-center gap-3 rounded-lg border border-purple-200 bg-purple-50 px-4 py-3">
              <Bot className="h-4 w-4 text-purple-600 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-purple-900">
                  AI-ISA is working {isaActiveLeads.length} of your lead{isaActiveLeads.length !== 1 ? "s" : ""}
                </p>
                <p className="text-xs text-purple-700">
                  These leads went cold — AI is re-engaging them on your behalf. You will be notified when they respond.
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="ml-auto shrink-0 border-purple-300 text-purple-700 hover:bg-purple-100 text-xs h-7"
                onClick={() => router.push("/dashboard/isa")}
              >
                View Activity
              </Button>
            </div>
          )
        })()}

        {/* Admin Stale Lead Queue & Ghost Recovery Queue — each mounts only when the pipeline stat counts something
            for it (the same rule: lead_stage 'stale' / reengagement_status 'active'), so an empty desk is not two
            collapsed panels with nothing in them. Unread stats (null) keep them mounted: unknown is not empty. */}
        {isAdminOrBroker && brokerageId && (pipelineStats === null || pipelineStats.stale > 0 || pipelineStats.ghost_recovery > 0) && (
          <div className="space-y-3">
            {(pipelineStats === null || pipelineStats.stale > 0) && <StaleLeadQueue brokerageId={brokerageId} />}
            {(pipelineStats === null || pipelineStats.ghost_recovery > 0) && <GhostRecoveryQueue brokerageId={brokerageId} />}
          </div>
        )}

        {/* Filters Card — the Card already pads itself (py-6); a second pt-6 left a band of blank space above the search. */}
        <Card className="py-4">
          <CardContent>
            <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
              {/* Search */}
              <div className="md:col-span-2">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                  <Input
                    placeholder="Search by name, email, or phone..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    className="pl-10"
                  />
                </div>
              </div>

              <Button
                type="button"
                variant="outline"
                className="min-h-11 w-full md:hidden"
                aria-expanded={filtersOpen}
                aria-controls="lead-desk-filters"
                onClick={() => setFiltersOpen((v) => !v)}
              >
                {filtersOpen ? "Hide filters" : "Filters"}
              </Button>
              <div id="lead-desk-filters" className={cn(filtersOpen ? "grid grid-cols-1 gap-3" : "hidden", "md:contents")}>
              {/* Score Filter */}
              <Select value={scoreFilter.toString()} onValueChange={(v) => setScoreFilter(v as any)}>
                <SelectTrigger>
                  <SelectValue placeholder="All Scores" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Scores</SelectItem>
                  <SelectItem value="1">Score 1 (Low)</SelectItem>
                  <SelectItem value="2">Score 2</SelectItem>
                  <SelectItem value="3">Score 3 (Medium)</SelectItem>
                  <SelectItem value="4">Score 4</SelectItem>
                  <SelectItem value="5">Score 5 (High)</SelectItem>
                </SelectContent>
              </Select>

              {/* Intent Filter */}
              <Select value={intentFilter} onValueChange={(v) => setIntentFilter(v as any)}>
                <SelectTrigger>
                  <SelectValue placeholder="All Intents" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Intents</SelectItem>
                  {/* Owner ruling 3 (wave 149A): intent is buyer | seller | both — distress / investor are personas. */}
                  <SelectItem value="buyer">Buyer</SelectItem>
                  <SelectItem value="seller">Seller</SelectItem>
                  <SelectItem value="both">Buyer &amp; seller</SelectItem>
                </SelectContent>
              </Select>

              {/* Status Filter */}
              <Select value={statusFilter} onValueChange={(v) => setStatusFilter(v as any)}>
                <SelectTrigger>
                  <SelectValue placeholder="All Statuses" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All but rejected</SelectItem>
                  <SelectItem value="new">New</SelectItem>
                  <SelectItem value="enriched">Enriched</SelectItem>
                  <SelectItem value="qualified">Qualified</SelectItem>
                  <SelectItem value="converted">Converted</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>

              {/* AI-ISA Filter — reads leads.ai_isa_owner, the predicate merged
                  onto getLeadsAdmin from the retired app/actions/leads.ts:getLeads.
                  The table already renders an AI-ISA column for admins; this is
                  the control that column never had. */}
              <Select value={isaFilter} onValueChange={(v) => { setIsaFilter(v as "all" | "ai" | "human"); setPage(1) }}>
                <SelectTrigger>
                  <SelectValue placeholder="All Owners" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Owners</SelectItem>
                  <SelectItem value="ai">AI-ISA owned</SelectItem>
                  <SelectItem value="human">Human owned</SelectItem>
                </SelectContent>
              </Select>
              </div>
            </div>

            {/* Active Filters — a row only when a filter is set (it was an empty 16px band under every unfiltered desk). */}
            {(scoreFilter !== "all" || intentFilter !== "all" || statusFilter !== "all" || isaFilter !== "all" || pipelineFilter !== null) && (
            <div className="flex items-center gap-2 mt-4 flex-wrap">
              {scoreFilter !== "all" && (
                <Badge variant="secondary" className="gap-1">
                  Score: {scoreFilter}
                  <button onClick={() => setScoreFilter("all")} className="ml-1 hover:bg-muted rounded-full">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {intentFilter !== "all" && (
                <Badge variant="secondary" className="gap-1">
                  Intent: {intentFilter}
                  <button onClick={() => setIntentFilter("all")} className="ml-1 hover:bg-muted rounded-full">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {pipelineFilter !== null && (
                <Badge variant="secondary" className="gap-1">
                  {pipelineFilter === "stale" ? "Marked stale" : "Ghost Recovery"}
                  <button onClick={() => { setPipelineFilter(null); setPage(1) }} aria-label="Clear this view" className="ml-1 hover:bg-muted rounded-full">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {statusFilter !== "all" && (
                <Badge variant="secondary" className="gap-1">
                  Status: {statusFilter}
                  <button onClick={() => setStatusFilter("all")} className="ml-1 hover:bg-muted rounded-full">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {isaFilter !== "all" && (
                <Badge variant="secondary" className="gap-1">
                  Owner: {isaFilter === "ai" ? "AI-ISA" : "Human"}
                  <button onClick={() => { setIsaFilter("all"); setPage(1) }} className="ml-1 hover:bg-muted rounded-full">
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
            </div>
            )}

            {/* THE LIST REFUSED. Shown instead of an empty table that reads as
                "this brokerage has no leads". */}
            {leadsError && (
              <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                Lead list not loaded — {leadsError}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Hot Leads Section */}
        {(hotLeads.length > 0 || hotLeadsLoading) && (
          <div className="mb-6">
            <div className="flex items-center gap-2 mb-3">
              <Zap className="h-5 w-5 text-amber-600" />
              <h2 className="text-base font-semibold">Hot Leads Now</h2>
              {!hotLeadsLoading && (
                <Badge variant="secondary" className="text-xs">{hotLeads.length} active signals</Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground mb-3">
              These contacts are showing real buying signals right now.
            </p>
            {hotLeadsLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {[1, 2, 3].map(i => <div key={i} className="h-28 bg-muted animate-pulse rounded-lg" />)}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {hotLeads.map(lead => (
                  <HotLeadCard
                    key={lead.id}
                    lead={lead}
                    onWhisperBridge={handleWhisperBridge}
                    onAiVoiceCall={handleAiVoiceCall}
                    callingId={callingId}
                    compact={false}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        {/* Top Conversion Candidates */}
        {(conversionCandidates.length > 0 || candidatesLoading) && (
          <div>
            <div className="flex items-center gap-2 mb-3">
              <TrendingUp className="h-5 w-5 text-emerald-600" />
              <h2 className="text-base font-semibold">Most Likely to Convert</h2>
              <span className="text-xs text-muted-foreground">AI-ranked by conversion probability</span>
            </div>
            {candidatesLoading ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="h-20 bg-muted animate-pulse rounded-lg" />
                ))}
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {conversionCandidates.map((candidate: any) => {
                  const lead = candidate.leads
                  const contact = candidate.contacts
                  const name = lead
                    ? `${lead.first_name ?? ""} ${lead.last_name ?? ""}`.trim()
                    : contact
                    ? `${contact.first_name ?? ""} ${contact.last_name ?? ""}`.trim()
                    : "Unknown"
                  const probability = Math.round((candidate.conversion_probability ?? 0) * 100)
                  const tier = candidate.score_tier ?? "bronze"
                  const tierColors: Record<string, string> = {
                    platinum: "bg-violet-100 text-violet-800 border-violet-200",
                    gold: "bg-amber-100 text-amber-800 border-amber-200",
                    silver: "bg-slate-100 text-slate-700 border-slate-200",
                    bronze: "bg-orange-100 text-orange-800 border-orange-200",
                  }
                  const contactId = candidate.contacts?.id
                  return (
                    <div
                      key={candidate.lead_id}
                      className="rounded-lg border bg-card p-4 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate">{name || "Unnamed Lead"}</p>
                        <span className={`mt-1 inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium ${tierColors[tier] ?? tierColors.bronze}`}>
                          {tier}
                        </span>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-2xl font-bold text-emerald-600">{probability}%</p>
                        <p className="text-xs text-muted-foreground">conversion</p>
                      </div>
                      {contactId && (
                        <a
                          href={`/crm?contact=${contactId}`}
                          className="shrink-0 rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-muted transition-colors"
                        >
                          Open Contact
                        </a>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )}

        {/* TOMBSTONE (wave 159 round QZ, lane FF — orphan doctrine §1.1): the intelligence stat cards (Total Profiles,
            Ready for Outreach, Motivated Sellers, Conversion Rate) were rendered HERE on the Leads tab as a copy of the
            Intelligence tab's stats row, so "Total Profiles 0" sat beside "24 total leads" and read as a second lead
            count. SURVIVOR: the Intelligence tab's stats row (the block headed "Stats row" under
            `<TabsContent value="intelligence">` in this file), which already carried all four figures; nothing was
            missing from it, and the "Conversion Rate" card there is named "Pipeline Rate". */}

          {/* Motivated Sellers — collapsible, starts collapsed — in Lead List tab */}
          {motivatedSellers.length > 0 && (
          <div className="mb-6 rounded-lg border bg-card">
            <button
              onClick={() => setSellersExpanded((v) => !v)}
              className="w-full flex items-center justify-between px-4 py-3 text-sm font-medium hover:bg-muted/50 transition-colors rounded-lg"
            >
              <span className="flex items-center gap-2">
                <Home className="h-4 w-4 text-amber-600" />
                {motivatedSellers.length} Motivated Seller{motivatedSellers.length !== 1 ? "s" : ""} detected
              </span>
              {sellersExpanded ? (
                <ChevronUp className="h-4 w-4 text-muted-foreground" />
              ) : (
                <ChevronDown className="h-4 w-4 text-muted-foreground" />
              )}
            </button>
            {sellersExpanded && (
              <div className="px-4 pb-4">
                <div className="flex gap-3 overflow-x-auto pb-1">
                  {motivatedSellers.map((seller: any, i: number) => {
                    const prop = seller.property
                    const address = prop?.address ?? "Unknown address"
                    const city = prop?.city ?? ""
                    const score = seller.readiness_to_sell_score ?? 0
                    const timeframe = seller.predicted_timeframe ?? "unknown"
                    const signalType = seller.motivation_type ?? seller.signal_source ?? "signal detected"
                    const profileId = seller.unified_lead_profile_id ?? null
                    return (
                      <div
                        key={seller.id ?? i}
                        className="shrink-0 w-56 rounded-lg border bg-background p-3 flex flex-col gap-2"
                      >
                        <div>
                          <p className="text-sm font-medium leading-snug truncate">{address}</p>
                          {city && <p className="text-xs text-muted-foreground">{city}</p>}
                        </div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-amber-700 bg-amber-100 border border-amber-200 rounded-full px-2 py-0.5">
                            Score: {score}
                          </span>
                          <span className="text-xs text-muted-foreground capitalize">{timeframe}</span>
                        </div>
                        <p className="text-xs text-muted-foreground truncate capitalize">{signalType}</p>
                        {profileId && (
                          <a
                            href={`/crm?contact=${profileId}`}
                            className="mt-auto text-xs text-primary underline underline-offset-2 hover:no-underline"
                          >
                            View Profile
                          </a>
                        )}
                      </div>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}

          </TabsContent>

          {/* ── INTELLIGENCE TAB ──────────────────────────────────── */}
          <TabsContent value="intelligence" className="space-y-6 mt-0">

            {/* Stats row */}
            {intelligenceStats && (
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Total Profiles</p>
                  <p className="text-2xl font-bold">{intelligenceStats.totalLeads}</p>
                  <p className="text-xs text-emerald-700">{intelligenceStats.hotLeads} hot</p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Ready for Outreach</p>
                  <p className="text-2xl font-bold">{intelligenceStats.readyForOutreach}</p>
                  <p className="text-xs text-muted-foreground">AI-qualified</p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Motivated Sellers</p>
                  <p className="text-2xl font-bold">{intelligenceStats.motivatedSellers}</p>
                  <p className="text-xs text-amber-700">Active signals</p>
                </Card>
                <Card className="p-4">
                  <p className="text-xs text-muted-foreground">Pipeline Rate</p>
                  <p className="text-2xl font-bold">
                    {intelligenceStats.totalLeads > 0
                      ? Math.round((intelligenceStats.readyForOutreach / intelligenceStats.totalLeads) * 100)
                      : 0}%
                  </p>
                  <p className="text-xs text-muted-foreground">to outreach</p>
                </Card>
              </div>
            )}

            {/* Batch Reengagement */}
            <div className="flex items-center justify-between rounded-lg border bg-card p-4">
              <div>
                <p className="text-sm font-semibold">AI Batch Reengagement</p>
                <p className="text-xs text-muted-foreground">
                  Identify and plan outreach for leads inactive for 30+ days
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleBatchReengagement}
                  disabled={batchReengagementLoading || !agentId}
                  className="gap-1.5 shrink-0"
                >
                  {batchReengagementLoading
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <Zap className="h-3.5 w-3.5 text-amber-600" />}
                  Run Reengagement
                </Button>
                {batchReengagementResult?.success && batchReengagementResult.reengagementPlan && (
                  <Badge variant="secondary" className="text-xs">
                    {batchReengagementResult.reengagementPlan.totalLeads ?? "—"} leads queued
                  </Badge>
                )}
              </div>
            </div>
            {batchReengagementResult?.success && batchReengagementResult.reengagementPlan?.leads?.length > 0 && (
              <div className="rounded-lg border bg-muted/30 p-3 space-y-2 text-xs">
                <p className="font-semibold text-sm">Reengagement Plan</p>
                {batchReengagementResult.reengagementPlan.leads.slice(0, 5).map((lead: any, i: number) => (
                  <div key={i} className="flex items-start justify-between gap-2 border-b pb-2 last:border-0 last:pb-0">
                    <div>
                      <p className="font-medium">{lead.name ?? lead.email ?? `Lead ${i + 1}`}</p>
                      <p className="text-muted-foreground">{lead.recommendedAction ?? lead.action ?? "Follow up"}</p>
                    </div>
                    {lead.priority && (
                      <Badge variant="outline" className="text-xs shrink-0">
                        {lead.priority}
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* MOTIVATED-SELLER SIGNAL PROBE — the session-triggered half of the
                BatchData seller-signal lane. The scheduled half rides
                /api/cron/permit-signal-scan nightly; this is where a broker or
                admin who does not want to wait for the sweep asks for it now.
                It reads the tenant's OWN leads and looks each one's address up
                at the provider — it creates no lead and no contact, so it is
                outside the owner's fence around lead scraping. */}
            <div className="rounded-lg border bg-card p-4 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold flex items-center gap-1.5">
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                    Motivated-Seller Signal Probe
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Looks up your own leads&apos; addresses at BatchData and files sale-propensity,
                    pre-foreclosure, tax-delinquency, lien, vacancy and absentee signals. Up to 25
                    leads per run; the nightly sweep covers the rest. No new leads are created.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleSellerSignalProbe}
                  disabled={sellerProbeLoading}
                  className="gap-1.5 shrink-0"
                >
                  {sellerProbeLoading
                    ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    : <Home className="h-3.5 w-3.5 text-amber-600" />}
                  Probe 25 Leads
                </Button>
              </div>

              {/* THE OUTCOME IS READ, NOT ASSUMED. The action returns
                  success:false whenever ANY lookup or write was refused, and the
                  refusals ride back in `errors` — a "signals updated" toast over
                  a failed run is the exact defect this panel must not repeat. */}
              {sellerProbeResult && (
                sellerProbeResult.success ? (
                  <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900 space-y-1">
                    <p className="font-medium">
                      {sellerProbeResult.signalsWritten ?? 0} new signal
                      {(sellerProbeResult.signalsWritten ?? 0) === 1 ? "" : "s"} filed from{" "}
                      {sellerProbeResult.leadsProbed ?? 0} lead
                      {(sellerProbeResult.leadsProbed ?? 0) === 1 ? "" : "s"} and{" "}
                      {sellerProbeResult.contactsProbed ?? 0} contact
                      {(sellerProbeResult.contactsProbed ?? 0) === 1 ? "" : "s"} probed
                      {typeof sellerProbeResult.leadsAvailable === "number"
                        ? ` of ${sellerProbeResult.leadsAvailable + (sellerProbeResult.contactsAvailable ?? 0)} with a usable address`
                        : ""}.
                    </p>
                    {(sellerProbeResult.alreadyRecorded ?? 0) > 0 && (
                      <p className="text-emerald-800">
                        {sellerProbeResult.alreadyRecorded} signal
                        {sellerProbeResult.alreadyRecorded === 1 ? " was" : "s were"} already on
                        record and not duplicated.
                      </p>
                    )}
                    {sellerProbeResult.writtenByType &&
                      Object.keys(sellerProbeResult.writtenByType).length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {Object.entries(sellerProbeResult.writtenByType).map(([type, n]) => (
                            <span
                              key={type}
                              className="rounded-full border border-emerald-300 bg-white px-2 py-0.5 text-[11px] capitalize"
                            >
                              {type.replace(/_/g, " ")}: {n as number}
                            </span>
                          ))}
                        </div>
                      )}
                    {(sellerProbeResult.signalsWritten ?? 0) === 0 && (
                      <p className="text-emerald-800">
                        The run completed and found nothing new — that is a result, not a failure.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900 space-y-1">
                    <p className="font-medium">Probe did not complete.</p>
                    {sellerProbeResult.error && <p>{sellerProbeResult.error}</p>}
                    {sellerProbeResult.errors?.map((e, i) => (
                      <p key={i} className="font-mono text-[11px] leading-relaxed">{e}</p>
                    ))}
                    {(sellerProbeResult.signalsWritten ?? 0) > 0 && (
                      <p>
                        {sellerProbeResult.signalsWritten} signal
                        {sellerProbeResult.signalsWritten === 1 ? " was" : "s were"} written before
                        the run was interrupted — the count above is partial.
                      </p>
                    )}
                  </div>
                )
              )}
            </div>

          {/* WHO IS CARRYING WHAT. getAgentWorkloadStats aggregated the qualified
              pipeline by assigned agent and had no caller — so "Assign to me"
              above had no counterweight and nobody could see a lopsided desk. */}
            {isAdminOrBroker && (
              <div>
                <div className="flex items-center gap-2 mb-3">
                  <Users className="h-4 w-4 text-primary" />
                  <h2 className="text-base font-semibold">Qualified Pipeline by Agent</h2>
                  <span className="text-xs text-muted-foreground">assigned unified profiles</span>
                </div>
                {workloadLoading ? (
                  <div className="h-20 bg-muted animate-pulse rounded-lg" />
                ) : workload.length === 0 ? (
                  <Card>
                    <CardContent className="py-6 text-center text-muted-foreground text-sm">
                      No profiles are assigned to an agent yet.
                    </CardContent>
                  </Card>
                ) : (
                  <div className="rounded-lg border bg-card divide-y">
                    {workload.map((row) => (
                      <div key={row.agentId} className="flex items-center justify-between gap-3 px-4 py-2">
                        <p className="text-sm font-medium truncate">{row.agentName}</p>
                        <div className="flex items-center gap-1.5 text-[11px] shrink-0">
                          <span className="rounded-full bg-red-100 text-red-700 px-2 py-0.5">{row.hot} hot</span>
                          <span className="rounded-full bg-amber-100 text-amber-700 px-2 py-0.5">{row.warm} warm</span>
                          <span className="rounded-full bg-slate-100 text-slate-600 px-2 py-0.5">{row.cold} cold</span>
                          <span className="rounded-full bg-emerald-100 text-emerald-700 px-2 py-0.5">{row.ready} ready</span>
                          <span className="text-muted-foreground">· {row.total} total</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

          {/* Part C — Top Profiles Ready for Outreach */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-emerald-600" />
                  <h2 className="text-base font-semibold">Top Profiles Ready for Outreach</h2>
                  <span className="text-xs text-muted-foreground">min. 70% confidence · AI-qualified</span>
                </div>
              </div>
              {profilesLoading ? (
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-24 bg-muted animate-pulse rounded-lg" />
                  ))}
                </div>
              ) : unifiedProfiles.length === 0 ? (
                <Card>
                  <CardContent className="py-10 text-center text-muted-foreground text-sm">
                    No profiles at 70%+ confidence yet. Enrich more leads to surface candidates.
                  </CardContent>
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {unifiedProfiles.map((profile: any) => {
                    const name =
                      profile.full_name ||
                      `${profile.first_name ?? ""} ${profile.last_name ?? ""}`.trim() ||
                      "Unknown"
                    const confidence = Math.round((profile.confidence_score ?? profile.min_confidence ?? 0) * 100)
                    const leadId = profile.lead_id ?? profile.id
                    const isSelected = selectedLeadId === leadId
                    return (
                      <button
                        key={profile.id}
                        onClick={() => {
                          setSelectedLeadId(isSelected ? null : leadId)
                          setSelectedLeadData(isSelected ? null : profile)
                        }}
                        className={`text-left rounded-lg border bg-card p-4 space-y-2 transition-colors hover:bg-muted/50 w-full ${
                          isSelected ? "border-primary ring-1 ring-primary" : ""
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <p className="font-medium text-sm truncate">{name}</p>
                          <span className="text-xs font-bold text-emerald-700 shrink-0">
                            {confidence}%
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {profile.intent_type && (
                            <Badge variant="outline" className="text-xs capitalize">
                              {profile.intent_type}
                            </Badge>
                          )}
                          {profile.temperature && (
                            <Badge
                              className={`text-xs ${
                                profile.temperature === "hot"
                                  ? "bg-red-100 text-red-700"
                                  : profile.temperature === "warm"
                                  ? "bg-amber-100 text-amber-700"
                                  : "bg-slate-100 text-slate-600"
                              }`}
                            >
                              {profile.temperature}
                            </Badge>
                          )}
                        </div>
                        <div className="flex items-center justify-between pt-0.5" onClick={(e) => e.stopPropagation()}>
                          {profile.lead_id ? (
                            <a
                              href={`/leads/${profile.lead_id}`}
                              className="flex items-center gap-1 text-xs text-primary underline underline-offset-2 hover:no-underline"
                            >
                              View lead <ExternalLink className="h-3 w-3" />
                            </a>
                          ) : (
                            <span />
                          )}
                          <button
                            type="button"
                            disabled={deliveringId === profile.id || deliveredProfiles.has(profile.id)}
                            onClick={async (e) => {
                              e.stopPropagation()
                              if (deliveredProfiles.has(profile.id) || deliveringId === profile.id) return
                              setDeliveringId(profile.id)
                              try {
                                // WAVE 159 (lane 159F3, R2B-09): the door DRAFTS a value-first e-mail (nothing is sent) and answers a
                                // refusal in words — both are said on screen, never a silent "Delivered".
                                const drafted = await deliverIntelligentValue(profile.id)
                                if (!drafted.success) {
                                  toast.error(drafted.error ?? "The value e-mail could not be drafted.")
                                  return
                                }
                                setDeliveredProfiles((prev) => new Set(prev).add(profile.id))
                                toast.success("Value e-mail drafted — review it and send it from the lead's conversation.")
                              } catch {
                                toast.error("The value e-mail could not be drafted.")
                              } finally {
                                setDeliveringId(null)
                              }
                            }}
                            className={`flex items-center gap-1 text-xs rounded px-2 py-1 transition-colors ${
                              deliveredProfiles.has(profile.id)
                                ? "bg-emerald-50 text-emerald-700 border border-emerald-200 cursor-default"
                                : "bg-muted hover:bg-muted/80 text-muted-foreground border border-border"
                            } disabled:opacity-60`}
                          >
                            {deliveringId === profile.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : deliveredProfiles.has(profile.id) ? (
                              <>Drafted</>
                            ) : (
                              <><Sparkles className="h-3 w-3" /> Deliver Value</>
                            )}
                          </button>
                        </div>

                        {/* TRIAGE — correct the AI, or claim the lead. */}
                        <div
                          className="flex flex-wrap items-center gap-1 border-t pt-2"
                          onClick={(e) => e.stopPropagation()}
                        >
                          {(["hot", "warm", "cold"] as const).map((t) => (
                            <button
                              key={t}
                              type="button"
                              disabled={triagingId === profile.id}
                              onClick={(e) => {
                                e.stopPropagation()
                                void applyProfileTriage(profile.id, { temperature: t })
                              }}
                              className={`rounded px-2 py-0.5 text-[11px] border capitalize transition-colors disabled:opacity-60 ${
                                profile.temperature === t
                                  ? "bg-primary text-primary-foreground border-primary"
                                  : "bg-background hover:bg-muted text-muted-foreground border-border"
                              }`}
                            >
                              {t}
                            </button>
                          ))}
                          <button
                            type="button"
                            disabled={triagingId === profile.id}
                            onClick={(e) => {
                              e.stopPropagation()
                              void applyProfileTriage(profile.id, {
                                ready_for_outreach: !profile.ready_for_outreach,
                              })
                            }}
                            className="rounded px-2 py-0.5 text-[11px] border bg-background hover:bg-muted text-muted-foreground border-border transition-colors disabled:opacity-60"
                          >
                            {profile.ready_for_outreach ? "Hold" : "Mark ready"}
                          </button>
                          <button
                            type="button"
                            disabled={triagingId === profile.id}
                            onClick={(e) => {
                              e.stopPropagation()
                              // "me" is resolved server-side to this user's
                              // agents.id — the browser never guesses an id class.
                              void applyProfileTriage(profile.id, { assigned_agent_id: "me" })
                            }}
                            className="rounded px-2 py-0.5 text-[11px] border bg-background hover:bg-muted text-muted-foreground border-border transition-colors disabled:opacity-60"
                          >
                            {triagingId === profile.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              "Assign to me"
                            )}
                          </button>
                        </div>
                      </button>
                    )
                  })}
                </div>
              )}
            </div>

            {/* Canonical LeadIntelligencePanel — shown when a profile is selected */}
            {selectedLeadId && (
              <div className="space-y-2">
                <div className="flex items-center gap-2">
                  <Brain className="h-4 w-4 text-primary" />
                  <h2 className="text-base font-semibold">Lead Intelligence</h2>
                  <button
                    onClick={() => { setSelectedLeadId(null); setSelectedLeadData(null) }}
                    className="ml-auto text-xs text-muted-foreground underline underline-offset-2 hover:no-underline"
                  >
                    Close
                  </button>
                </div>
                <LeadIntelligencePanel
                  leadId={selectedLeadId}
                  initialData={selectedLeadData}
                  // LEAD-DESK ONLY (CLAUDE.md §5) — isAdminOrBroker is resolved
                  // from lib/auth/lead-visibility.ts's own module (imported
                  // above), the same LEAD_DESK_USER_TYPES answer
                  // getLeadPredictions gates on server-side. This UI-side pass
                  // just keeps the tab from rendering for a caller who could
                  // never pass that gate; the gate itself lives in the action.
                  canViewPredictions={isAdminOrBroker}
                />
              </div>
            )}

            {/* Motivated Sellers — expanded by default in Intelligence tab */}
            {motivatedSellers.length > 0 && (
              <div className="rounded-lg border bg-card">
                <div className="flex items-center gap-2 px-4 py-3">
                  <Home className="h-4 w-4 text-amber-600" />
                  <h2 className="text-sm font-semibold">
                    {motivatedSellers.length} Motivated Seller{motivatedSellers.length !== 1 ? "s" : ""} — Active Signals
                  </h2>
                </div>
                <div className="px-4 pb-4">
                  <div className="flex gap-3 overflow-x-auto pb-1">
                    {motivatedSellers.map((seller: any, i: number) => {
                      const prop = seller.property
                      const address = prop?.address ?? "Unknown address"
                      const city = prop?.city ?? ""
                      const score = seller.readiness_to_sell_score ?? 0
                      const timeframe = seller.predicted_timeframe ?? "unknown"
                      const signalType = seller.motivation_type ?? seller.signal_source ?? "signal detected"
                      const profileId = seller.unified_lead_profile_id ?? null
                      return (
                        <div
                          key={seller.id ?? i}
                          className="shrink-0 w-56 rounded-lg border bg-background p-3 flex flex-col gap-2"
                        >
                          <div>
                            <p className="text-sm font-medium leading-snug truncate">{address}</p>
                            {city && <p className="text-xs text-muted-foreground">{city}</p>}
                          </div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-amber-700 bg-amber-100 border border-amber-200 rounded-full px-2 py-0.5">
                              Score: {score}
                            </span>
                            <span className="text-xs text-muted-foreground capitalize">{timeframe}</span>
                          </div>
                          <p className="text-xs text-muted-foreground truncate capitalize">{signalType}</p>
                          {profileId && (
                            <a
                              href={`/crm?contact=${profileId}`}
                              className="mt-auto text-xs text-primary underline underline-offset-2 hover:no-underline"
                            >
                              View Profile
                            </a>
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              </div>
            )}

          </TabsContent>
        </Tabs>

        {/* Admin pipeline stats bar */}
        {/* THE SCOPE IS SAID OUT LOUD. A team lead's numbers below are their
            TEAM's, not the brokerage's, and a stats bar that does not say so
            invites the reader to act on a total they think is the tenant's.
            Rendered only for a true team scope: where the team is the whole
            tenant the resolver collapsed the scope to 'brokerage' and there is
            nothing to qualify. */}
        {isAdminOrBroker && leadRowScope?.kind === "team" && (
          <p className="text-xs text-muted-foreground">
            Showing your team&apos;s board — leads worked by your {leadRowScope.agentIds.length} team
            {leadRowScope.agentIds.length === 1 ? " member" : " members"}. Unassigned brokerage leads are
            not on a team board.
          </p>
        )}
        {isAdminOrBroker && pipelineStats && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {/* Unassigned */}
            <button
              type="button"
              onClick={() => setAdminPanelOpen(true)}
              className="flex flex-col items-start gap-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-left hover:bg-amber-100 transition-colors"
            >
              <span className="text-xs text-amber-700 font-medium">Unassigned</span>
              <span className="text-2xl font-bold text-amber-900">{pipelineStats.unassigned}</span>
              <span className="text-xs text-amber-700">
                {pipelineStats.unassigned === 0
                  ? "Nothing waiting"
                  : pipelineStats.ready_to_assign > 0
                    ? `${pipelineStats.ready_to_assign} ${readinessPhrase("ready_for_assignment")}`
                    : "None ready yet"}
              </span>
            </button>
            {/* Assigned */}
            <div className="flex flex-col items-start gap-1 rounded-lg border border-blue-200 bg-blue-50 px-4 py-3">
              <span className="text-xs text-blue-700 font-medium">Assigned</span>
              <span className="text-2xl font-bold text-blue-900">{pipelineStats.assigned}</span>
              {/* "Active leads" sat under 0 beside rows whose Status read "Active" — this tile counts leads WITH AN AGENT. */}
              <span className="text-xs text-blue-600">With an agent</span>
            </div>
            {/* ISA Working */}
            <button
              type="button"
              onClick={() => router.push("/dashboard/isa")}
              className="flex flex-col items-start gap-1 rounded-lg border border-purple-200 bg-purple-50 px-4 py-3 text-left hover:bg-purple-100 transition-colors"
            >
              <span className="text-xs text-purple-700 font-medium">ISA Working</span>
              <span className="text-2xl font-bold text-purple-900">{pipelineStats.isa_working}</span>
              <span className="text-xs text-purple-600">{pipelineStats.isa_working > 0 ? "View ISA" : "Nothing in progress"}</span>
            </button>
            {/* Stale */}
            <button
              type="button"
              onClick={() => { setPipelineFilter("stale"); setPage(1) }}
              disabled={pipelineStats.stale === 0}
              className="flex flex-col items-start gap-1 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-left hover:bg-red-100 transition-colors"
            >
              <span className="text-xs text-red-700 font-medium">Marked stale</span>
              <span className="text-2xl font-bold text-red-900">{pipelineStats.stale}</span>
              <span className="text-xs text-red-600">{pipelineStats.stale > 0 ? "Review leads" : "Nothing to review"}</span>
            </button>
            {/* Ghost Recovery */}
            <button
              type="button"
              onClick={() => { setPipelineFilter("ghost"); setPage(1) }}
              disabled={pipelineStats.ghost_recovery === 0}
              className="col-span-2 lg:col-span-1 flex flex-col items-start gap-1 rounded-lg border border-orange-200 bg-orange-50 px-4 py-3 text-left hover:bg-orange-100 transition-colors"
            >
              <span className="text-xs text-orange-700 font-medium">Ghost Recovery</span>
              <span className="text-2xl font-bold text-orange-900">{pipelineStats.ghost_recovery}</span>
              <span className="text-xs text-orange-700">{pipelineStats.ghost_recovery > 0 ? "Review leads" : "Nothing to review"}</span>
            </button>
            {/* The tiles OVERLAP and now say so (wave 159 round QZ, lane FQ4): 24 Unassigned and 13 ISA Working read as 37
                leads when they share most of one pool. Unassigned + Assigned is the whole pool; the other three are views of it. */}
            <p className="col-span-full text-xs text-muted-foreground" data-lead-tiles-overlap>
              Unassigned and Assigned together are every active lead. The other three tiles count some of those same leads,
              so one lead can be on two tiles.
            </p>
          </div>
        )}

        {/* Ready to Convert — only shown to the assigned agent */}
        {!isAdminOrBroker && agentId && (() => {
          const readyLeads = leads.filter(
            (l: any) =>
              l.agent_id === agentId &&
              l.is_active &&
              (l.lead_stage === "qualified" || l.lead_stage === "claimed")
          )
          if (readyLeads.length === 0) return null
          return (
            <div className="flex items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <Users className="shrink-0 h-4 w-4 text-emerald-600" />
                <p className="text-sm text-emerald-900 font-medium">
                  {readyLeads.length} qualified lead{readyLeads.length !== 1 ? "s" : ""} ready to become contact{readyLeads.length !== 1 ? "s" : ""}
                </p>
              </div>
              <Button
                size="sm"
                variant="outline"
                className="border-emerald-300 text-emerald-800 hover:bg-emerald-100 text-xs h-7 shrink-0"
                onClick={() => setStatusFilter("qualified" as any)}
              >
                View Qualified
              </Button>
            </div>
          )
        })()}

        {/* No vertical padding: the Card's own py-6 drew a blank strip above the note and the table header. */}
        <Card className="gap-0 overflow-hidden py-0">
          <CardContent className="p-0">
            {/* Says once where AI Property Match lives (the row control was REMOVED — see renderLeadActions), and only when
                there are rows it would have been on. The old text still described "the control in each row … disabled". */}
            {!loading && leads.length > 0 && (
              <div className="flex items-start gap-2 border-b bg-muted/40 px-4 py-2.5">
                <Brain className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <p className="text-xs text-muted-foreground leading-relaxed">
                  <span className="font-medium text-foreground">Matching homes to a buyer works on contacts.</span>{" "}
                  Convert a lead, then open it in My Contacts to run AI Property Match.
                  {!showAiScoreCol && " AI scores show here once scoring has run on these leads."}
                </p>
              </div>
            )}
            {/* PHONE LAYOUT — below md the twelve-column table becomes one stacked card per lead (name, source, stage,
                status, score, and the same actions), so nothing is cut off at the screen's edge. */}
            <div className="md:hidden divide-y" data-lead-cards>
              {loading ? (
                <div className="py-12 text-center">
                  <Loader2 className="h-8 w-8 animate-spin text-muted-foreground mx-auto" />
                  <p className="text-sm text-muted-foreground mt-2">Loading leads...</p>
                </div>
              ) : leads.length === 0 ? (
                <div className="px-4 py-12">
                  {emptyKind ? (
                    <LeadDeskEmptyState kind={emptyKind} onClearFilters={clearAllFilters} importControl={renderImportDialog(true)} />
                  ) : (
                    <p className="text-center text-sm text-muted-foreground">No leads on this page.</p>
                  )}
                </div>
              ) : (
                leads.map((lead) => (
                  <div key={lead.id} className="px-4 py-3 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-sm truncate">{lead.first_name} {lead.last_name}</p>
                        <p className="text-xs text-muted-foreground break-all">{lead.email || lead.phone || "No email or phone"}</p>
                      </div>
                      <Badge className={cn("capitalize shrink-0 max-w-[55%] h-auto whitespace-normal text-right", getSourceColor(lead.source))}>{lead.source}</Badge>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <LeadStatusBadge lead={lead} />
                      <Badge variant={getStatusColor(lead.status)} className="capitalize">{lead.status}</Badge>
                      {formatAiScore(lead.ai_score).scored ? (
                        <Badge variant={getScoreBadgeVariant(lead.ai_score)} className={getScoreColor(lead.ai_score)}>
                          AI {formatAiScore(lead.ai_score).text}
                        </Badge>
                      ) : showAiScoreCol ? (
                        // As the table: "Not scored" only beside scored rows; with no score on the page the note above says why.
                        <span className="text-muted-foreground">{formatAiScore(lead.ai_score).text}</span>
                      ) : null}
                      {readiness[lead.id] && (
                        <Badge variant="outline">{readinessLabel(readiness[lead.id])}</Badge>
                      )}
                    </div>
                    {isLeadRejected(lead.status) && leadRejectionLine(lead.notes) && (
                      <p className="text-xs text-muted-foreground break-words" data-rejection-reason>{leadRejectionLine(lead.notes)}</p>
                    )}
                    <div className="flex flex-wrap items-center gap-1" data-lead-actions>{renderLeadActions(lead)}</div>
                  </div>
                ))
              )}
            </div>
            <div className="hidden md:block overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>
                      <div className="flex items-center gap-3">
                        <button
                          onClick={() => handleSort("first_name")}
                          className="flex items-center gap-1 hover:text-foreground"
                        >
                          Name
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                        <button
                          onClick={() => handleSort("source")}
                          className="flex items-center gap-1 text-muted-foreground hover:text-foreground"
                        >
                          Source
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </div>
                    </TableHead>
                    <TableHead>Contact</TableHead>
                    {showAiScoreCol && (
                      <TableHead>
                        <button
                          onClick={() => handleSort("ai_score")}
                          className="flex items-center gap-1 hover:text-foreground"
                        >
                          AI Score
                          <ArrowUpDown className="h-3 w-3" />
                        </button>
                      </TableHead>
                    )}
                    {showIntentCol && <TableHead>Intent</TableHead>}
                    <TableHead>Stage</TableHead>
                    {showReadinessCol && <TableHead>Readiness</TableHead>}
                    <TableHead>
                      <button
                        onClick={() => handleSort("status")}
                        className="flex items-center gap-1 hover:text-foreground"
                      >
                        Status
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                    <TableHead>
                      <button
                        onClick={() => handleSort("created_at")}
                        className="flex items-center gap-1 hover:text-foreground"
                      >
                        Created
                        <ArrowUpDown className="h-3 w-3" />
                      </button>
                    </TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {loading ? (
                    <TableRow>
                      <TableCell colSpan={leadTableColumns} className="text-center py-12">
                        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground mx-auto" />
                        <p className="text-sm text-muted-foreground mt-2">Loading leads...</p>
                      </TableCell>
                    </TableRow>
                  ) : leads.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={leadTableColumns} className="text-center py-16">
                        {/* Two different empties: a desk with NO leads (no filter set) gets its first action; a filtered
                            view that matches nothing gets "clear the filters". A refused list shows its refusal above. */}
                        {emptyKind ? (
                          <LeadDeskEmptyState kind={emptyKind} onClearFilters={clearAllFilters} importControl={renderImportDialog(true)} />
                        ) : (
                          <p className="text-sm text-muted-foreground">No leads on this page.</p>
                        )}
                      </TableCell>
                    </TableRow>
                  ) : (
                    leads.map((lead) => (
                      <Fragment key={lead.id}>
                      <TableRow>
                        <TableCell className="font-medium">
                          <span className="block">{lead.first_name} {lead.last_name}</span>
                          <Badge className={cn("mt-1 capitalize", getSourceColor(lead.source))}>{lead.source}</Badge>
                        </TableCell>
                        <TableCell className="text-sm text-muted-foreground">
                          <span className="block max-w-[220px] truncate" title={lead.email || undefined}>{lead.email || "No email"}</span>
                          <span className="block text-xs whitespace-nowrap">{lead.phone || "No phone"}</span>
                        </TableCell>
                        {showAiScoreCol && (
                          <TableCell>
                            {/* A lead with no AI score says so — never a bare "/5". */}
                            {formatAiScore(lead.ai_score).scored ? (
                              <Badge variant={getScoreBadgeVariant(lead.ai_score)} className={getScoreColor(lead.ai_score)}>
                                {formatAiScore(lead.ai_score).text}
                              </Badge>
                            ) : (
                              <span className="text-xs text-muted-foreground" data-ai-score-unscored>{formatAiScore(lead.ai_score).text}</span>
                            )}
                          </TableCell>
                        )}
                        {showIntentCol && (
                          <TableCell>
                            {lead.intent ? (
                              <Badge variant="outline" className="capitalize">
                                {lead.intent}
                              </Badge>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                        )}
                        <TableCell>
                          <LeadStatusBadge lead={lead} />
                        </TableCell>
                        {showReadinessCol && (
                        <TableCell>
                          {readiness[lead.id] ? (
                            <Badge
                              variant="outline"
                              className={cn(
                                "text-xs",
                                readiness[lead.id] === "broker_review_required" &&
                                  "border-red-200 bg-red-50 text-red-700",
                              )}
                            >
                              {readinessLabel(readiness[lead.id])}
                            </Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </TableCell>
                        )}
                        {/* The AI-ISA column (Active / Recovered / Paused) is gone: the Stage chips carry the same three
                            states from reengagement_status (leadStatusChips), once per row instead of twice. */}
                        <TableCell>
                          <Badge variant={getStatusColor(lead.status)} className="capitalize">
                            {lead.status}
                          </Badge>
                          {isLeadRejected(lead.status) && leadRejectionLine(lead.notes) && (
                            <span className="mt-1 block max-w-[220px] text-xs text-muted-foreground break-words" data-rejection-reason>{leadRejectionLine(lead.notes)}</span>
                          )}
                        </TableCell>
                        <TableCell className="text-muted-foreground whitespace-nowrap">
                          {new Date(lead.created_at).toLocaleDateString()}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex flex-wrap items-center justify-end gap-1">
                            {renderLeadActions(lead)}
                          </div>
                        </TableCell>
                      </TableRow>
                      </Fragment>
                    ))
                  )}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-muted-foreground">
              Showing {(page - 1) * 10 + 1} to {Math.min(page * 10, total)} of {total} leads
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 1}>
                <ChevronLeft className="h-4 w-4" />
                Previous
              </Button>
              <div className="flex items-center gap-1">
                {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                  const pageNum = i + 1
                  return (
                    <Button
                      key={pageNum}
                      variant={page === pageNum ? "default" : "outline"}
                      size="sm"
                      onClick={() => setPage(pageNum)}
                    >
                      {pageNum}
                    </Button>
                  )
                })}
              </div>
              <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page === totalPages}>
                Next
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Admin Assignment Panel — the ONE manual-assignment surface, tenant
          admins and team leads only. AvailableLeadsSheet (agent claiming) was
          deleted with the verb it called. */}
      {isAdminOrBroker && (
        <AdminAssignmentPanel
          open={adminPanelOpen}
          onOpenChange={setAdminPanelOpen}
          brokerageId={brokerageId}
          userId={userId}
          onAssigned={() => {
            fetchLeads()
            // The one unassigned number moves with the assignment: re-read the tenant-wide stat.
            if (brokerageId) void refreshPipelineStats(brokerageId, leadRowScope)
          }}
        />
      )}

      {/* Lead-to-Contact Conversion Confirmation */}
      <AlertDialog
        open={!!convertConfirmLead}
        onOpenChange={(open) => { if (!open) setConvertConfirmLead(null) }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Convert {convertConfirmLead?.first_name} {convertConfirmLead?.last_name} to a Contact?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Once converted, this lead will appear in your CRM as a full contact. The lead will be marked inactive and all Contact OS features will apply.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={!!convertingId}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={!!convertingId}
              onClick={() => convertConfirmLead && handleConvertToContact(convertConfirmLead)}
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              {convertingId ? (
                <><Loader2 className="h-4 w-4 animate-spin mr-2" />Converting...</>
              ) : (
                "Confirm Conversion"
              )}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* REJECT — ASK WHY FIRST (owner ruling 2026-12-26, OI-P10-4: "Rejecting a lead should prompt a reason"). Nothing is
          written until a reason is chosen and "Reject lead" is pressed; Cancel, Escape or the overlay close it and write
          nothing. The reasons are THE list (app/types/lead-management.ts LEAD_REJECTION_REASONS), and the server action
          refuses the same things this dialog does. Named by its title; focus lands on the first reason; every target is
          at least 44px tall. */}
      <AlertDialog open={!!rejectLeadTarget} onOpenChange={(open) => { if (!open) closeRejectDialog() }}>
        <AlertDialogContent
          className="max-h-[90vh] overflow-y-auto"
          data-reject-lead-dialog
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            document.getElementById(`reject-reason-${LEAD_REJECTION_REASONS[0].code}`)?.focus()
          }}
        >
          <AlertDialogHeader>
            <AlertDialogTitle>Reject this lead?</AlertDialogTitle>
            <AlertDialogDescription>
              {rejectLeadTarget
                ? `${[rejectLeadTarget.first_name, rejectLeadTarget.last_name].filter(Boolean).join(" ") || rejectLeadTarget.email || "This lead"} will be marked rejected. Choose why. The lead's notes are kept, and the reason is added to them.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <fieldset className="space-y-1" disabled={rejecting}>
            <legend className="mb-1 text-sm font-medium text-foreground">Reason (required)</legend>
            {LEAD_REJECTION_REASONS.map((r) => (
              <label
                key={r.code}
                htmlFor={`reject-reason-${r.code}`}
                className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-transparent px-2 text-sm hover:bg-muted has-[:checked]:border-border has-[:checked]:bg-muted"
              >
                <input
                  type="radio"
                  id={`reject-reason-${r.code}`}
                  name="reject-reason"
                  value={r.code}
                  checked={rejectReason === r.code}
                  onChange={() => { setRejectReason(r.code); setRejectError(null) }}
                  className="h-4 w-4 shrink-0 accent-foreground"
                />
                <span>{r.label}{r.noteRequired ? " (add a note)" : ""}</span>
              </label>
            ))}
          </fieldset>
          <div className="space-y-1">
            <label htmlFor="reject-note" className="text-sm font-medium text-foreground">
              {LEAD_REJECTION_REASONS.find((r) => r.code === rejectReason)?.noteRequired ? "Note (required for Other)" : "Note (optional)"}
            </label>
            <Textarea
              id="reject-note"
              value={rejectNote}
              maxLength={LEAD_REJECTION_NOTE_MAX}
              onChange={(e) => { setRejectNote(e.target.value); setRejectError(null) }}
              disabled={rejecting}
              rows={2}
              className="min-h-11"
            />
          </div>
          {rejectError && (
            <p role="alert" className="text-sm text-destructive" data-reject-error>
              {rejectError}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={rejecting} className="min-h-11">Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              className="min-h-11"
              disabled={rejecting}
              onClick={handleReject}
              data-reject-confirm
            >
              {rejecting ? (
                <><Loader2 className="h-4 w-4 animate-spin mr-2" />Rejecting…</>
              ) : (
                "Reject lead"
              )}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* REOPEN — the way back for a rejected lead (wave 159 QZ pass 11, lane YK). A reason is required; Cancel and Escape
          write nothing. It returns as not qualified yet; the rejection line stays in its notes. */}
      <AlertDialog open={!!reopenLeadTarget} onOpenChange={(open) => { if (!open && !reopening) setReopenLeadTarget(null) }}>
        <AlertDialogContent className="max-h-[90vh] overflow-y-auto" data-reopen-lead-dialog>
          <AlertDialogHeader>
            <AlertDialogTitle>Reopen this lead?</AlertDialogTitle>
            <AlertDialogDescription>
              {reopenLeadTarget
                ? `${[reopenLeadTarget.first_name, reopenLeadTarget.last_name].filter(Boolean).join(" ") || reopenLeadTarget.email || "This lead"} will come back as not qualified yet. Outreach that was stopped does not restart.`
                : ""}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-1">
            <label htmlFor="reopen-reason" className="text-sm font-medium text-foreground">Reason (required)</label>
            <Textarea
              id="reopen-reason"
              value={reopenReason}
              maxLength={LEAD_REJECTION_NOTE_MAX}
              onChange={(e) => { setReopenReason(e.target.value); setReopenError(null) }}
              disabled={reopening}
              rows={2}
              className="min-h-11"
            />
          </div>
          {reopenError && <p role="alert" className="text-sm text-destructive">{reopenError}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={reopening} className="min-h-11">Cancel</AlertDialogCancel>
            <Button type="button" className="min-h-11" disabled={reopening} onClick={handleReopen} data-reopen-confirm>
              {reopening ? "Reopening…" : "Reopen lead"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
