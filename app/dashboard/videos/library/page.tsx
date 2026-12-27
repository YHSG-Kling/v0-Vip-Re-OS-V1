"use client"

import { useState, useEffect, Suspense } from "react"
import { useRouter } from "next/navigation"
import { useLocalStorage } from "@/hooks/use-local-storage"
import { useSearchParams } from "next/navigation"
import { Card, CardContent } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Badge } from "@/components/ui/badge"
import { Label } from "@/components/ui/label"
import { Textarea } from "@/components/ui/textarea"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet"
import {
  FileText,
  Search,
  Grid,
  List,
  MoreVertical,
  Eye,
  Clock,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  Loader2,
  Copy,
  Trash2,
  GitBranch,
  Home,
  User,
  TrendingUp,
  Users,
  PresentationIcon,
  Sparkles,
  Share2,
  Kanban,
  BarChart3,
  Tv,
} from "lucide-react"
import Link from "next/link"
import { cn } from "@/lib/utils"
import { useAuth } from "@/lib/auth/useAuth"
import { createClient } from "@/lib/supabase/client"
import {
  getVideoScriptLibrary,
  getVideoScriptById,
  getScriptVariations,
  createScriptVariation,
  updateScriptApprovalStatus,
  reviseVideoScriptContent,
  recordVideoEngagementEvent,
} from "@/app/actions/video-generation"
import { VideoGenerationButtons } from "@/app/components/video/VideoGenerationButtons"
import { VideosDashboard, VideoLibraryHeader, VideoLibraryEmptyState, FILM_SCRIPT_LABEL } from "@/app/components/features/video/VideosDashboard"

// ─── TYPES ───────────────────────────────────────────────────────────────────
//
// TOMBSTONE: the local `VideoScript` and `ScriptVariation` interfaces that stood
// here are deleted. Survivor: app/types/video-generation.ts:46 / :81, which
// app/actions/video-generation.ts — the module every read on this page comes
// from — imports and now declares as its return types. The three fields only
// this copy carried (`variation_count`, `template`, `script_variations`) were
// merged onto the survivor FIRST; nothing was lost, and the double casts that
// existed only to bridge the two shapes are gone with them.
//
// Only `VideoScript` is named here. `ScriptVariation` reaches this file through
// it — `VideoScript.script_variations` (app/types/video-generation.ts:81) and
// `getScriptVariations`'s declared return type carry it, so every variation on
// this page is typed without a second import. Naming it as well would be a dead
// import, which is the census category this edit came out of.
import type { VideoScript } from "@/app/types/video-generation"
import type { YouTubeQueueStatus } from "@/app/actions/youtube-backfill"
import { scriptCardExcerpt } from "@/lib/video/script-structure"

// ─── CONSTANTS ───────────────────────────────────────────────────────────────

const SCRIPT_TYPE_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  property_tour: { label: "Property Tour", icon: Home, color: "bg-blue-100 text-blue-700" },
  buyer_education: { label: "Buyer Education", icon: Users, color: "bg-green-100 text-green-700" },
  market_update: { label: "Market Update", icon: TrendingUp, color: "bg-purple-100 text-purple-700" },
  agent_intro: { label: "Agent Intro", icon: User, color: "bg-amber-100 text-amber-700" },
  listing_presentation: { label: "Listing Presentation", icon: PresentationIcon, color: "bg-rose-100 text-rose-700" },
}

const APPROVAL_STATUS_CONFIG: Record<string, { label: string; icon: any; color: string }> = {
  draft: { label: "Draft", icon: FileText, color: "bg-slate-100 text-slate-700" },
  pending_review: { label: "Pending Review", icon: Clock, color: "bg-amber-100 text-amber-700" },
  approved: { label: "Approved", icon: CheckCircle2, color: "bg-green-100 text-green-700" },
  rejected: { label: "Rejected", icon: XCircle, color: "bg-red-100 text-red-700" },
}

// ─── LOADING COMPONENT ───────────────────────────────────────────────────────

const Loading = () => (
  <div className="flex items-center justify-center py-16">
    <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
  </div>
)

// ─── MAIN CONTENT COMPONENT ──────────────────────────────────────────────────

function VideoLibraryContent() {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { user, userContext } = useAuth()
  const brokerage = userContext?.brokerageId ? { id: userContext.brokerageId } : null
  const supabase = createClient()

  // State
  const [scripts, setScripts] = useState<VideoScript[]>([])
  const [loading, setLoading] = useState(true)
  // PERSISTED (orphan burn-down, lane E). This was `useState("grid")`, so the
  // library reset to grid on every visit and an agent who works in list view
  // re-picked it every single time. hooks/use-local-storage.ts:18 was written
  // for exactly this — its own header scopes it to "user preferences and
  // non-critical data ... for data persistence, use a proper database
  // integration" — and had no caller anywhere in the tree.
  //
  // A view toggle is the correct side of that line: it is worth nothing to
  // anyone but this browser, so it must NOT become a users-table column or a
  // round-trip. The hook seeds from `initialValue` and only reads storage in a
  // mount effect, so the server and the first client render agree and there is
  // no hydration mismatch; a private-mode browser that throws on localStorage
  // is caught inside the hook and just keeps the default.
  const [viewMode, setViewMode] = useLocalStorage<"grid" | "list">("videos-library-view", "grid")
  const [searchQuery, setSearchQuery] = useState("")
  const [typeFilter, setTypeFilter] = useState<string>("all")
  const [statusFilter, setStatusFilter] = useState<string>("all")
  const [templateFilter, setTemplateFilter] = useState<string>("all")

  // Detail drawer state
  const [selectedScript, setSelectedScript] = useState<VideoScript | null>(null)
  const [drawerOpen, setDrawerOpen] = useState(false)

  // Variation dialog state
  const [variationDialogOpen, setVariationDialogOpen] = useState(false)
  const [variationScript, setVariationScript] = useState<VideoScript | null>(null)
  const [variationLabel, setVariationLabel] = useState("")
  const [variationGoal, setVariationGoal] = useState("")
  const [variationContent, setVariationContent] = useState("")
  const [variationCta, setVariationCta] = useState("")
  const [variationAudience, setVariationAudience] = useState("")
  const [variationIsAbTest, setVariationIsAbTest] = useState(false)
  const [creatingVariation, setCreatingVariation] = useState(false)

  // Approval decision state — the library showed approval badges with no way to
  // move a script through them.
  const [approvingScriptId, setApprovingScriptId] = useState<string | null>(null)
  // Lane YL: the edit box for a script with a hard fair-housing finding — its draft text, and whether a save is running.
  const [flaggedDraft, setFlaggedDraft] = useState<{ id: string; text: string } | null>(null)
  const [savingFlaggedId, setSavingFlaggedId] = useState<string | null>(null)

  // Distribution performance for the video a script produced.
  const [performance, setPerformance] = useState<{
    title: string
    projectId: string
    views: number
    engagement: number
    comments: number
    shares: number
    generatedAt: string
  } | null>(null)

  // ─── Load Scripts ──────────────────────────────────────────────────────────

  useEffect(() => {
    loadScripts()
    void loadYouTubeQueueStatus()
  }, [brokerage?.id])

  // The YouTube queue's own answer (wave 159 round QZ, lane TC): may this viewer send, and is there a FINISHED video to send.
  // The header's button read the approved-SCRIPT count and stood enabled beside "No AI video made yet".
  const [youtubeQueueStatus, setYouTubeQueueStatus] = useState<YouTubeQueueStatus | undefined>(undefined)
  async function loadYouTubeQueueStatus() {
    if (!brokerage?.id) return
    try {
      const { youtubeQueueStatusAction } = await import("@/app/actions/youtube-backfill")
      setYouTubeQueueStatus(await youtubeQueueStatusAction())
    } catch (e) {
      setYouTubeQueueStatus({ success: false, error: (e as Error)?.message ?? "unreadable" })
    }
  }

  async function loadScripts() {
    if (!brokerage?.id) return

    setLoading(true)
    try {
      // Server action rather than the /api/video-scripts fetch: it derives the
      // brokerage from the session instead of trusting the URL, and it is the
      // same reader the rest of the video surface uses.
      const rows = await getVideoScriptLibrary()
      setScripts(rows)
    } catch (error) {
      console.error("Error loading scripts:", error)
    } finally {
      setLoading(false)
    }
  }

  // ─── Filter Scripts ────────────────────────────────────────────────────────

  const filteredScripts = scripts.filter((script) => {
    const matchesSearch =
      script.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      script.script_content.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesType = typeFilter === "all" || script.script_type === typeFilter
    const matchesStatus = statusFilter === "all" || script.approval_status === statusFilter
    const matchesTemplate =
      templateFilter === "all" ||
      (templateFilter === "template" && script.template_id) ||
      (templateFilter === "custom" && !script.template_id)
    return matchesSearch && matchesType && matchesStatus && matchesTemplate
  })

  // ─── Stats ─────────────────────────────────────────────────────────────────

  const stats = {
    total: scripts.length,
    approved: scripts.filter((s) => s.approval_status === "approved").length,
    pending: scripts.filter((s) => s.approval_status === "pending_review").length,
    draft: scripts.filter((s) => s.approval_status === "draft").length,
  }

  // ─── Open Script Detail ────────────────────────────────────────────────────

  async function openScriptDetail(script: VideoScript, opts: { toFilm?: boolean } = {}) {
    // Full details including variations, brokerage-scoped from the session.
    const full = await getVideoScriptById(script.id)

    if (full) {
      setSelectedScript(full)
      setDrawerOpen(true)
      // "Film this script" lands on the drawer's "Generate video" section, not on the script text above it (lane TC).
      if (opts.toFilm) setTimeout(() => document.getElementById("script-generate-video")?.scrollIntoView({ block: "start", behavior: "smooth" }), 200)
    } else {
      const { toast } = await import("sonner")
      toast.error("Could not load this script.")
    }
  }

  // ─── Create Variation ──────────────────────────────────────────────────────

  function openVariationDialog(script: VideoScript) {
    setVariationScript(script)
    setVariationLabel("")
    setVariationGoal("")
    setVariationContent(script.script_content)
    setVariationCta("")
    setVariationAudience("")
    setVariationIsAbTest(false)
    setVariationDialogOpen(true)
  }

  async function handleCreateVariation() {
    if (!variationScript || !variationLabel || !variationContent || !brokerage?.id) return

    const { toast } = await import("sonner")
    setCreatingVariation(true)
    try {
      // Server action, not a raw insert: it verifies the parent script belongs to
      // the caller's brokerage and writes the lifecycle event + kernel event the
      // client-side insert silently skipped, so a variation now actually shows up
      // as SCRIPT_VARIATION_CREATED in the OS.
      await createScriptVariation({
        scriptLibraryId: variationScript.id,
        variationLabel,
        variationGoal: variationGoal || undefined,
        scriptContent: variationContent,
        callToAction: variationCta || undefined,
        audienceSegment: variationAudience || undefined,
        isAbTest: variationIsAbTest,
      })

      setVariationDialogOpen(false)

      // Refresh the open drawer's variation list in place if it is the same script.
      if (selectedScript?.id === variationScript.id) {
        const variations = await getScriptVariations(variationScript.id)
        setSelectedScript((prev) =>
          prev ? { ...prev, script_variations: variations } : prev
        )
      }

      loadScripts()
      toast.success("Variation created")
    } catch (error: any) {
      console.error("Error creating variation:", error)
      toast.error(error?.message ?? "Could not create variation")
    } finally {
      setCreatingVariation(false)
    }
  }

  // ─── Change the flagged wording, then the check again (lane YL) ────────────
  // The user, 2026-12-27: a hard fair-housing finding shows the reason, what needs changing and an edit box; the change gets
  // another pass through compliance, so the agent approves it without waiting on anyone. The save is the server's
  // (reviseVideoScriptContent): it re-runs the scan and re-asks the writer rule, and this sheet shows what it answered.
  async function handleReviseFlagged(script: VideoScript, text: string) {
    const { toast } = await import("sonner")
    setSavingFlaggedId(script.id)
    try {
      const r = await reviseVideoScriptContent(script.id, text)
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      const patch = { script_content: r.scriptContent, approval_status: "pending_review" as const, writer_approval: r.writerApproval }
      setScripts((prev) => prev.map((s) => (s.id === script.id ? { ...s, ...patch } : s)))
      setSelectedScript((prev) => (prev && prev.id === script.id ? { ...prev, ...patch } : prev))
      setFlaggedDraft(null)
      if (r.writerApproval.hardFairHousingFindings.length > 0) toast.warning("Saved. The check still finds wording that needs changing — see the list.")
      else if (!r.writerApproval.refused) toast.success("The check cleared — you can approve the script now.")
      else toast.success(`The check cleared. ${r.writerApproval.reason ?? ""}`.trim())
    } catch {
      toast.error("The change could not be saved — nothing was changed.")
    } finally {
      setSavingFlaggedId(null)
    }
  }

  // ─── Approval Decision ─────────────────────────────────────────────────────

  async function handleApprovalDecision(
    script: VideoScript,
    approvalStatus: "approved" | "rejected" | "pending_review"
  ) {
    const { toast } = await import("sonner")
    setApprovingScriptId(script.id)
    try {
      let notes: string | undefined
      if (approvalStatus === "rejected") {
        const entered = window.prompt("Why is this script being rejected? (shown to the author)")
        if (entered === null) return
        notes = entered.trim() || undefined
      }

      const updated = await updateScriptApprovalStatus(
        script.id,
        brokerage?.id ?? "",
        approvalStatus,
        notes
      )

      setScripts((prev) =>
        prev.map((s) =>
          s.id === script.id
            ? { ...s, approval_status: approvalStatus, compliance_review_notes: notes ?? null }
            : s
        )
      )
      if (selectedScript?.id === script.id) {
        setSelectedScript((prev) =>
          prev ? { ...prev, approval_status: approvalStatus, compliance_review_notes: notes ?? null } : prev
        )
      }
      toast.success(
        approvalStatus === "approved"
          ? "Script approved — it can now be used to generate a video"
          : approvalStatus === "rejected"
          ? "Script rejected"
          : "Script sent for review"
      )
      void updated
    } catch (error: any) {
      console.error("Error updating approval status:", error)
      toast.error(error?.message ?? "Could not update approval status")
    } finally {
      setApprovingScriptId(null)
    }
  }

  // ─── Video Performance ─────────────────────────────────────────────────────

  /**
   * The distribution numbers for the video this script produced — views,
   * engagement, comments and shares aggregated from the social posts carrying
   * its video_url. loadVideoPerformanceAction is the only path to these; there
   * is no API route for it, so before this the aggregate was computed for
   * nobody.
   */
  async function handleShowPerformance(script: VideoScript) {
    const { toast } = await import("sonner")

    const projectId = await resolveProjectIdForScript(script)
    if (!projectId) {
      toast.error("No video project found for this script. Generate a video first.")
      return
    }

    const { loadVideoPerformanceAction } = await import("@/app/actions/video")
    const result = await loadVideoPerformanceAction({ projectId })
    if (!result.success || !result.data) {
      toast.error(result.error ?? "Could not load performance")
      return
    }

    const p = result.data
    setPerformance({ title: script.title, ...p })
  }

  /** The ai_video_projects row this script-library entry produced. */
  async function resolveProjectIdForScript(script: VideoScript): Promise<string | null> {
    const { data: project, error } = await supabase
      .from("ai_video_projects")
      .select("id")
      // source_type/source_id live inside the video_metadata jsonb (no real columns)
      .eq("video_metadata->>source_type", "script_library")
      .eq("video_metadata->>source_id", script.id)
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle()
    if (error || !project) return null
    return project.id as string
  }

  // ─── Distribute Script ─────────────────────────────────────────────────────

  async function handleDistribute(script: VideoScript) {
    const { toast } = await import("sonner")

    // Look up the ai_video_projects record linked to this script-library entry
    const projectId = await resolveProjectIdForScript(script)
    if (!projectId) {
      toast.error("No video project found for this script. Generate a video first.")
      return
    }
    const project = { id: projectId }

    const { distributeVideoProjectAction } = await import("@/app/actions/video")
    const result = await distributeVideoProjectAction({
      projectId: project.id,
      channels: ["youtube", "linkedin"],
      title: script.title,
      description: script.script_content.slice(0, 200),
    })

    if (!result.success) {
      toast.error(result.error ?? "Distribution failed")
      return
    }

    const distributions = result.data?.distributions ?? []
    const failed = distributions.filter(d => d.status === "failed")
    const succeeded = distributions.filter(d => d.status !== "failed")

    // A successful distribution IS a share of this video project. Recording it
    // is what feeds video_performance_tracking.share_rate — the number
    // /dashboard/videos/analytics already renders and which, with no writer
    // anywhere, could only ever read 0.
    if (succeeded.length > 0) {
      try {
        await recordVideoEngagementEvent({
          videoProjectId: project.id,
          // Same id space: contact-details.ts joins video_asset_id against
          // ai_video_projects.id, so this is the project's id in both columns.
          videoAssetId: project.id,
          eventType: "share",
          metadata: { channels: succeeded.map((d) => d.channel) },
        })
      } catch (err) {
        console.error("[videos/library] Could not record share engagement:", err)
      }
    }

    if (failed.length === 0) {
      toast.success("Video queued for distribution")
    } else if (succeeded.length === 0) {
      toast.error(`Distribution failed on all channels: ${failed.map(d => d.channel).join(", ")}`)
    } else {
      toast.warning(
        `Partial distribution: ${succeeded.length} succeeded, ${failed.length} failed (${failed.map(d => `${d.channel}: ${d.error ?? "error"}`).join("; ")})`
      )
    }
  }

  // ─── Delete Script ─────────────────────────────────────────────────────────

  // TV spot (wave 143, lane 143F): an approved public-marketing video becomes a TV-READY master — 16:9 1920×1080, 15/30/60 s, −24 LKFS,
  // a caption sidecar — measured on the file itself (lib/video/tv-spot-produce.ts). "Ready" is every measurable check passing, never a
  // promise a station accepts it.
  async function handleTvSpot(script: VideoScript, force = false) {
    const { toast } = await import("sonner")
    const projectId = await resolveProjectIdForScript(script)
    if (!projectId) {
      toast.error("No video project found for this script. Generate a video first.")
      return
    }
    const { makeTvSpotAction, getTvSpotAction } = await import("@/app/actions/tv-spot")
    if (!force) {
      const existing = await getTvSpotAction(projectId)
      if (existing.success && existing.tvSpot) {
        const t = existing.tvSpot
        toast[t.ready ? "success" : "warning"](
          t.ready ? `TV master is ready (${t.spec_version}): ${t.url}` : `A TV master exists but is not ready: ${t.checks.filter((c) => !c.ok).map((c) => `${c.id} (${c.measured})`).join("; ")}`,
          { action: { label: "Re-master", onClick: () => { void handleTvSpot(script, true) } } },
        )
        return
      }
    }
    toast.message("Making the TV master — measuring aspect, length, loudness and captions…")
    const r = await makeTvSpotAction(projectId)
    if (!r.success) {
      toast.error(r.error)
      return
    }
    if (r.ready) toast.success(`TV master ready: ${r.url}${r.captionTiming === "even" ? " — caption timing is an estimate; review it before it airs." : ""}`)
    else toast.warning(`TV master made but NOT ready — ${r.failed.map((c) => `${c.id}: ${c.measured} (needs ${c.required})`).join("; ")}`)
  }

  // YouTube (wave 143, lane 143F): queue the tenant's approved, non-personal marketing videos on the connected channel NOW (the cron does the
  // same sweep on its own; this is the owner's "I just connected it" button). Privacy is decided at send time from the file's classification.
  async function handleQueueYouTube() {
    const { toast } = await import("sonner")
    toast.message("Checking your approved videos for the YouTube channel…")
    const { queueApprovedVideosToYouTubeAction } = await import("@/app/actions/youtube-backfill")
    const r = await queueApprovedVideosToYouTubeAction()
    if (!r.success) {
      toast.error(r.error)
      return
    }
    void loadYouTubeQueueStatus()
    if (r.note) toast.warning(r.note)
    else if (r.queued > 0) toast.success(`${r.queued} approved video${r.queued === 1 ? "" : "s"} queued for YouTube${r.alreadyQueued ? ` (${r.alreadyQueued} already queued)` : ""}.`)
    else toast.message(r.skipped.length ? `Nothing queued — ${r.skipped.map((s) => s.reason).slice(0, 2).join("; ")}` : "Nothing new to queue: every approved marketing video is already queued or on the channel.")
  }

  async function handleDeleteScript(scriptId: string) {
    if (!confirm("Are you sure you want to delete this script?")) return
    const { toast } = await import("sonner")

    try {
      // fetch RESOLVES on a 403 / 404 / 500 — only a network failure throws. The response was never read, so a refused
      // delete removed the script from the list (and closed its drawer) while it still existed (wave 143J).
      const res = await fetch(`/api/video-scripts?id=${scriptId}`, { method: "DELETE" })
      if (!res.ok) {
        toast.error("Could not delete this script — it is still in your library.")
        return
      }
      setScripts((prev) => prev.filter((s) => s.id !== scriptId))
      if (selectedScript?.id === scriptId) {
        setDrawerOpen(false)
        setSelectedScript(null)
      }
    } catch (error) {
      console.error("Error deleting script:", error)
      toast.error("Could not delete this script — check your connection and try again.")
    }
  }

  // ─── Render ────────────────────────────────────────────────────────────────

  return (
    <div className="min-h-screen bg-background">
      <div className="container mx-auto py-8 px-4">
        {/* Header — wraps below sm, "Create video" first; the YouTube queue is offered to a viewer it serves and is disabled until
            a video is approved AND filmed (VideoLibraryHeader in app/components/features/video/VideosDashboard.tsx, wave 159 QZ
            lanes FG and TC). */}
        <VideoLibraryHeader
          approvedScripts={stats.approved}
          queueStatus={youtubeQueueStatus}
          onCreate={() => router.push("/dashboard/videos/create")}
          onQueueYouTube={() => { void handleQueueYouTube() }}
        />

        {/* Tab Navigation */}
        <div className="flex gap-1 border-b mb-8 overflow-x-auto">
          <Link
            href="/dashboard/videos/library"
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 border-primary text-primary"
          >
            <FileText className="h-4 w-4" />
            Scripts
          </Link>
          <Link
            href="/dashboard/videos/board"
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 border-transparent text-muted-foreground hover:text-foreground transition-colors"
          >
            <Kanban className="h-4 w-4" />
            Pipeline
          </Link>
          <Link
            href="/dashboard/videos/analytics"
            className="flex items-center gap-2 px-4 py-2 text-sm font-medium border-b-2 border-transparent text-muted-foreground hover:text-foreground transition-colors"
          >
            <BarChart3 className="h-4 w-4" />
            Analytics
          </Link>
        </div>

        {/* Stats beside the AI Videos snapshot — one row at lg, so the snapshot no longer sits alone in a max-w-md column
            with a ~640px blank block beside it (wave 159 QZ, lane FG). */}
        {/* items-start (QZ FQ6): the AI Videos card is as tall as its own rows, not stretched to the 2×2 stats block. */}
        <div className="mb-8 grid items-start gap-4 lg:grid-cols-3">
        <div className="grid grid-cols-2 gap-4 lg:col-span-2">
          <Card className="py-0">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-blue-100">
                  <FileText className="h-5 w-5 text-blue-600" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">All scripts</p>
                  <p className="text-2xl font-bold">{stats.total}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="py-0">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-green-100">
                  <CheckCircle2 className="h-5 w-5 text-green-600" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Approved scripts</p>
                  <p className="text-2xl font-bold">{stats.approved}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="py-0">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-amber-100">
                  <Clock className="h-5 w-5 text-amber-600" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Scripts pending review</p>
                  <p className="text-2xl font-bold">{stats.pending}</p>
                </div>
              </div>
            </CardContent>
          </Card>
          <Card className="py-0">
            <CardContent className="p-4">
              <div className="flex items-center gap-3">
                <div className="p-2 rounded-lg bg-slate-100">
                  <FileText className="h-5 w-5 text-slate-600" />
                </div>
                <div>
                  <p className="text-sm text-muted-foreground">Draft scripts</p>
                  <p className="text-2xl font-bold">{stats.draft}</p>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Snapshot: in-progress, recently completed, and weekly view count —
            BUILT (orphan doctrine §1.2, wave 60B): app/components/features/
            video/VideosDashboard.tsx had no duplicate and no caller anywhere
            in the tree even though its queries were real (ai_video_projects
            in-progress/finished, video_performance_tracking weekly views).
            This is the page the /dashboard/video redirect chain actually
            lands on, and the natural place for an at-a-glance summary above
            the full script grid below. */}
        <VideosDashboard approvedScripts={stats.approved} />
        </div>

        {/* Filters — only when there is something to filter: at 0 scripts the card offered a search and three
            filters over nothing (wave 159 QZ, lane FG). */}
        {scripts.length > 0 && (
        <Card className="mb-6 py-0">
          <CardContent className="p-4">
            {/* QZ FQ6: no dead band above the inputs (Card's own py-6 around p-4), and below md the selects fill a two-column
                grid — search on its own row, then Type | Status, then Source | view — instead of half-width stacked boxes. */}
            <div className="grid grid-cols-2 gap-3 md:flex md:flex-row md:gap-4">
              <div className="relative col-span-2 md:flex-1">
                <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search scripts..."
                  className="pl-10"
                />
              </div>
              <Select value={typeFilter} onValueChange={setTypeFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="Script Type" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Types</SelectItem>
                  {Object.entries(SCRIPT_TYPE_CONFIG).map(([key, config]) => (
                    <SelectItem key={key} value={key}>
                      {config.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={statusFilter} onValueChange={setStatusFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Status</SelectItem>
                  <SelectItem value="approved">Approved</SelectItem>
                  <SelectItem value="pending_review">Pending Review</SelectItem>
                  <SelectItem value="draft">Draft</SelectItem>
                  <SelectItem value="rejected">Rejected</SelectItem>
                </SelectContent>
              </Select>
              <Select value={templateFilter} onValueChange={setTemplateFilter}>
                <SelectTrigger className="w-full md:w-[180px]">
                  <SelectValue placeholder="Source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All Sources</SelectItem>
                  <SelectItem value="template">Template-based</SelectItem>
                  <SelectItem value="custom">Custom</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex items-center justify-end gap-2">
                <Button
                  variant={viewMode === "grid" ? "default" : "outline"}
                  size="icon"
                  aria-label="Grid view" aria-pressed={viewMode === "grid"} onClick={() => setViewMode("grid")}
                >
                  <Grid className="h-4 w-4" />
                </Button>
                <Button
                  variant={viewMode === "list" ? "default" : "outline"}
                  size="icon"
                  aria-label="List view" aria-pressed={viewMode === "list"} onClick={() => setViewMode("list")}
                >
                  <List className="h-4 w-4" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
        )}

        {/* Script Grid/List */}
        {loading ? (
          <Loading />
        ) : scripts.length === 0 ? (
          // THE empty state — one message, one button (VideoLibraryEmptyState, beside VideoLibraryHeader).
          <VideoLibraryEmptyState onCreate={() => router.push("/dashboard/videos/create")} />
        ) : filteredScripts.length === 0 ? (
          // Scripts exist; the search or a filter matched none of them. Not "no scripts" — a search did run.
          <Card>
            <CardContent className="p-10 text-center">
              <p className="text-muted-foreground mb-3">No scripts match your search or filters.</p>
              <Button
                variant="outline"
                onClick={() => { setSearchQuery(""); setTypeFilter("all"); setStatusFilter("all"); setTemplateFilter("all") }}
              >
                Clear search and filters
              </Button>
            </CardContent>
          </Card>
        ) : viewMode === "grid" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {filteredScripts.map((script) => {
              const typeConfig = SCRIPT_TYPE_CONFIG[script.script_type]
              const statusConfig = APPROVAL_STATUS_CONFIG[script.approval_status]
              const TypeIcon = typeConfig?.icon || FileText
              const StatusIcon = statusConfig?.icon || FileText

              return (
                <Card
                  key={script.id}
                  className="overflow-hidden hover:shadow-lg transition-shadow cursor-pointer"
                  onClick={() => openScriptDetail(script)}
                >
                  <CardContent className="p-4">
                    <div className="flex items-start justify-between mb-3">
                      <div className="flex items-center gap-2">
                        <Badge className={cn("text-xs", typeConfig?.color)}>
                          <TypeIcon className="h-3 w-3 mr-1" />
                          {typeConfig?.label || script.script_type}
                        </Badge>
                        {script.ai_generated && (
                          <Badge variant="outline" className="text-xs">
                            <Sparkles className="h-3 w-3 mr-1" />
                            AI
                          </Badge>
                        )}
                      </div>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                          <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Script actions">
                            <MoreVertical className="h-4 w-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); openScriptDetail(script) }}>
                            <Eye className="h-4 w-4 mr-2" />
                            View Details
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); openVariationDialog(script) }}>
                            <GitBranch className="h-4 w-4 mr-2" />
                            Create Variation
                          </DropdownMenuItem>
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(script.script_content) }}>
                            <Copy className="h-4 w-4 mr-2" />
                            Copy Script
                          </DropdownMenuItem>
                          {script.approval_status === "approved" && (
                            <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleDistribute(script) }}>
                              <Share2 className="h-4 w-4 mr-2" />
                              Distribute
                            </DropdownMenuItem>
                          )}
                          {script.approval_status === "approved" && (
                            <DropdownMenuItem onClick={(e) => { e.stopPropagation(); void handleTvSpot(script) }}>
                              <Tv className="h-4 w-4 mr-2" />
                              TV spot
                            </DropdownMenuItem>
                          )}
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleShowPerformance(script) }}>
                            <BarChart3 className="h-4 w-4 mr-2" />
                            Video Performance
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            className="text-red-600"
                            onClick={(e) => { e.stopPropagation(); handleDeleteScript(script.id) }}
                          >
                            <Trash2 className="h-4 w-4 mr-2" />
                            Delete
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {/* The title wraps (QZ FQ6: "December in Port Wren: what buyers are…" was cut at both widths); the excerpt is
                        the script's own opening, after a first sentence that only restates the title (scriptCardExcerpt). */}
                    <h3 className="font-medium text-foreground mb-2 leading-snug">
                      {script.title}
                    </h3>

                    <p className="text-sm text-muted-foreground line-clamp-3 mb-4">
                      {scriptCardExcerpt(script.title, script.script_content, 150)}
                    </p>

                    <div className="flex items-center justify-between pt-3 border-t">
                      <Badge className={cn("text-xs", statusConfig?.color)}>
                        <StatusIcon className="h-3 w-3 mr-1" />
                        {statusConfig?.label || script.approval_status}
                      </Badge>
                      <div className="flex items-center gap-2 text-sm text-muted-foreground">
                        {script.variation_count ? (
                          <span className="flex items-center gap-1">
                            <GitBranch className="h-3 w-3" />
                            {script.variation_count}
                          </span>
                        ) : null}
                        <span>
                          {new Date(script.created_at).toLocaleDateString()}
                        </span>
                      </div>
                    </div>
                    {/* The step between "Approved scripts" and a video (wave 159 round QZ, lane TC): an approved script said
                        nothing about filming it, so the library read "2 approved" beside "No AI video made yet" with no path
                        between them. The button opens the script, where "Generate video" films it. */}
                    {script.approval_status === "approved" && (
                      <Button
                        size="sm"
                        className="mt-3 w-full"
                        data-film-script
                        onClick={(e) => { e.stopPropagation(); void openScriptDetail(script, { toFilm: true }) }}
                      >
                        {FILM_SCRIPT_LABEL}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              )
            })}
          </div>
        ) : (
          <Card>
            <div className="divide-y">
              {filteredScripts.map((script) => {
                const typeConfig = SCRIPT_TYPE_CONFIG[script.script_type]
                const statusConfig = APPROVAL_STATUS_CONFIG[script.approval_status]
                const TypeIcon = typeConfig?.icon || FileText
                const StatusIcon = statusConfig?.icon || FileText

                return (
                  <div
                    key={script.id}
                    className="p-4 hover:bg-muted/50 cursor-pointer flex items-center gap-4"
                    onClick={() => openScriptDetail(script)}
                  >
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 mb-1">
                        <h3 className="font-medium text-foreground leading-snug">
                          {script.title}
                        </h3>
                        {script.ai_generated && (
                          <Badge variant="outline" className="text-xs shrink-0">
                            <Sparkles className="h-3 w-3 mr-1" />
                            AI
                          </Badge>
                        )}
                      </div>
                      <p className="text-sm text-muted-foreground line-clamp-2">
                        {scriptCardExcerpt(script.title, script.script_content, 100)}
                      </p>
                    </div>
                    <Badge className={cn("text-xs shrink-0", typeConfig?.color)}>
                      <TypeIcon className="h-3 w-3 mr-1" />
                      {typeConfig?.label}
                    </Badge>
                    <Badge className={cn("text-xs shrink-0", statusConfig?.color)}>
                      <StatusIcon className="h-3 w-3 mr-1" />
                      {statusConfig?.label}
                    </Badge>
                    {script.variation_count ? (
                      <span className="flex items-center gap-1 text-sm text-muted-foreground">
                        <GitBranch className="h-3 w-3" />
                        {script.variation_count}
                      </span>
                    ) : null}
                    <span className="text-sm text-muted-foreground shrink-0">
                      {new Date(script.created_at).toLocaleDateString()}
                    </span>
                    {script.approval_status === "approved" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="shrink-0"
                        data-film-script
                        onClick={(e) => { e.stopPropagation(); void openScriptDetail(script, { toFilm: true }) }}
                      >
                        {FILM_SCRIPT_LABEL}
                      </Button>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
                        <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" aria-label="Script actions">
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); openVariationDialog(script) }}>
                          <GitBranch className="h-4 w-4 mr-2" />
                          Create Variation
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); navigator.clipboard.writeText(script.script_content) }}>
                          <Copy className="h-4 w-4 mr-2" />
                          Copy Script
                        </DropdownMenuItem>
                        {script.approval_status === "approved" && (
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleDistribute(script) }}>
                            <Share2 className="h-4 w-4 mr-2" />
                            Distribute
                          </DropdownMenuItem>
                        )}
                        {script.approval_status === "approved" && (
                          <DropdownMenuItem onClick={(e) => { e.stopPropagation(); void handleTvSpot(script) }}>
                            <Tv className="h-4 w-4 mr-2" />
                            TV spot
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); handleShowPerformance(script) }}>
                          <BarChart3 className="h-4 w-4 mr-2" />
                          Video Performance
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          className="text-red-600"
                          onClick={(e) => { e.stopPropagation(); handleDeleteScript(script.id) }}
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                )
              })}
            </div>
          </Card>
        )}
      </div>

      {/* Script Detail Drawer */}
      <Sheet open={drawerOpen} onOpenChange={setDrawerOpen}>
        <SheetContent className="w-full sm:max-w-xl overflow-y-auto">
          {selectedScript && (
            <>
              <SheetHeader>
                <SheetTitle>{selectedScript.title}</SheetTitle>
                <SheetDescription>
                  Created {new Date(selectedScript.created_at).toLocaleDateString()}
                </SheetDescription>
              </SheetHeader>

              <div className="mt-6 space-y-6">
                {/* Status and Type */}
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge className={cn("text-xs", SCRIPT_TYPE_CONFIG[selectedScript.script_type]?.color)}>
                    {SCRIPT_TYPE_CONFIG[selectedScript.script_type]?.label}
                  </Badge>
                  <Badge className={cn("text-xs", APPROVAL_STATUS_CONFIG[selectedScript.approval_status]?.color)}>
                    {APPROVAL_STATUS_CONFIG[selectedScript.approval_status]?.label}
                  </Badge>
                  {selectedScript.ai_generated && (
                    <Badge variant="outline" className="text-xs">
                      <Sparkles className="h-3 w-3 mr-1" />
                      AI Generated
                    </Badge>
                  )}
                  {selectedScript.template && (
                    <Badge variant="secondary" className="text-xs">
                      Template: {selectedScript.template.template_name}
                    </Badge>
                  )}
                </div>

                {/* Compliance Notes */}
                {selectedScript.compliance_review_notes && (
                  <div className="p-3 bg-amber-50 border border-amber-200 rounded-lg">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="h-4 w-4 text-amber-600 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-amber-800">Compliance Notes</p>
                        <p className="text-sm text-amber-700 mt-1">
                          {selectedScript.compliance_review_notes}
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {/* Script Content */}
                <div className="space-y-2">
                  <Label>Script Content</Label>
                  <div className="p-4 bg-muted rounded-lg">
                    <p className="text-sm whitespace-pre-wrap font-mono">
                      {selectedScript.script_content}
                    </p>
                  </div>
                  <div className="flex items-center justify-between text-sm text-muted-foreground">
                    <span>
                      {selectedScript.script_content.split(/\s+/).length} words
                    </span>
                    {selectedScript.duration_target_seconds && (
                      <span>Target: {selectedScript.duration_target_seconds}s</span>
                    )}
                  </div>
                </div>

                {/* Render this script.
                    `scriptId` is passed, so the action reads the script text and
                    tenant from the STORED row and does not mint a duplicate
                    library entry for a script that is already in the library.
                    Gated on `approved` for the same reason the approval control
                    below exists — an unapproved script must not reach a paid
                    provider render. */}
                <div id="script-generate-video" className="scroll-mt-4 space-y-2 pt-4 border-t">
                  <Label>Generate video</Label>
                  {selectedScript.approval_status === "approved" ? (
                    <VideoGenerationButtons
                      scriptId={selectedScript.id}
                      script={selectedScript.script_content}
                      title={selectedScript.title}
                      size="sm"
                    />
                  ) : (
                    <p className="text-xs text-muted-foreground">
                      Approve this script first — rendering spends provider credits.
                    </p>
                  )}
                </div>

                {/* Variations */}
                {selectedScript.script_variations && selectedScript.script_variations.length > 0 && (
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <Label>Variations ({selectedScript.script_variations.length})</Label>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => openVariationDialog(selectedScript)}
                      >
                        <GitBranch className="h-3 w-3 mr-1" />
                        Add Variation
                      </Button>
                    </div>
                    <div className="space-y-2">
                      {selectedScript.script_variations.map((variation) => (
                        <div
                          key={variation.id}
                          className="p-3 border rounded-lg hover:bg-muted/50 transition-colors"
                        >
                          <div className="flex items-center justify-between mb-2">
                            <span className="font-medium text-sm">
                              {variation.variation_label}
                            </span>
                            <div className="flex items-center gap-2">
                              {variation.is_ab_test && (
                                <Badge variant="secondary" className="text-xs">
                                  A/B Test
                                </Badge>
                              )}
                              {variation.audience_segment && (
                                <Badge variant="outline" className="text-xs">
                                  {variation.audience_segment}
                                </Badge>
                              )}
                            </div>
                          </div>
                          {variation.variation_goal && (
                            <p className="text-xs text-muted-foreground mb-2">
                              Goal: {variation.variation_goal}
                            </p>
                          )}
                          <p className="text-sm text-muted-foreground line-clamp-2">
                            {variation.script_content.slice(0, 100)}...
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Approval decision — a script must be `approved` before the
                    create wizard will offer it, so this is the gate that was
                    missing between the badge and the video. */}
                <div className="space-y-2 pt-4 border-t">
                  <Label>Approval</Label>
                  {/* THE WRITER RULE, SAID BEFORE THE BUTTON (lane YL — CLAUDE.md §5). The by-id read asked the approve door's own
                      verdict (scriptSelfApprovalVerdict) for this viewer: when it refuses — a hard fair-housing finding in the
                      viewer's own script, or a staff writer's own script — the sheet says why and what to do, and draws no Approve
                      the door would refuse. Not asked (null): nothing is claimed, and the button stays (the door still asks). */}
                  {selectedScript.writer_approval?.refused && selectedScript.writer_approval.reason ? (
                    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-writer-approval="refused">
                      <p>{selectedScript.writer_approval.reason}</p>
                      {selectedScript.writer_approval.hardFairHousingFindings.length > 0 && (
                        <>
                          <p className="mt-2 text-xs font-medium">What needs changing:</p>
                          <ul className="mt-1 list-disc pl-5 text-xs">
                            {selectedScript.writer_approval.hardFairHousingFindings.map((f) => (
                              <li key={f}>{f.replace(/^FairHousing:\s*/, "")}</li>
                            ))}
                          </ul>
                          {/* THE EDIT BOX (lane YL — the user, 2026-12-27): change the wording here and save; the check runs again. */}
                          <div className="mt-3 space-y-2" data-flagged-edit="">
                            <Label htmlFor={`flagged-edit-${selectedScript.id}`} className="text-xs text-amber-900">Change the flagged wording</Label>
                            <Textarea
                              id={`flagged-edit-${selectedScript.id}`}
                              className="min-h-[10rem] bg-white text-sm text-foreground"
                              value={flaggedDraft?.id === selectedScript.id ? flaggedDraft.text : (selectedScript.script_content ?? "")}
                              onChange={(e) => setFlaggedDraft({ id: selectedScript.id, text: e.target.value })}
                            />
                            <Button
                              size="sm"
                              disabled={savingFlaggedId === selectedScript.id || !(flaggedDraft?.id === selectedScript.id && flaggedDraft.text.trim() && flaggedDraft.text !== selectedScript.script_content)}
                              onClick={() => flaggedDraft && handleReviseFlagged(selectedScript, flaggedDraft.text)}
                            >
                              {savingFlaggedId === selectedScript.id ? "Checking…" : "Save and check again"}
                            </Button>
                          </div>
                        </>
                      )}
                    </div>
                  ) : null}
                  <div className="flex items-center gap-2 flex-wrap">
                    {selectedScript.approval_status !== "approved" && !selectedScript.writer_approval?.refused && (
                      <Button
                        size="sm"
                        disabled={approvingScriptId === selectedScript.id}
                        onClick={() => handleApprovalDecision(selectedScript, "approved")}
                      >
                        {approvingScriptId === selectedScript.id ? (
                          <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-4 w-4 mr-2" />
                        )}
                        Approve
                      </Button>
                    )}
                    {selectedScript.approval_status !== "pending_review" && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={approvingScriptId === selectedScript.id}
                        onClick={() => handleApprovalDecision(selectedScript, "pending_review")}
                      >
                        <Clock className="h-4 w-4 mr-2" />
                        Send for Review
                      </Button>
                    )}
                    {selectedScript.approval_status !== "rejected" && (
                      <Button
                        size="sm"
                        variant="outline"
                        className="text-red-600 border-red-200 hover:bg-red-50"
                        disabled={approvingScriptId === selectedScript.id}
                        onClick={() => handleApprovalDecision(selectedScript, "rejected")}
                      >
                        <XCircle className="h-4 w-4 mr-2" />
                        Reject
                      </Button>
                    )}
                  </div>
                </div>

                {/* Actions */}
                <div className="flex items-center gap-2 pt-4 border-t">
                  <Button
                    variant="outline"
                    className="flex-1"
                    onClick={() => openVariationDialog(selectedScript)}
                  >
                    <GitBranch className="h-4 w-4 mr-2" />
                    Create Variation
                  </Button>
                  <Button
                    variant="outline"
                    onClick={() => navigator.clipboard.writeText(selectedScript.script_content)}
                  >
                    <Copy className="h-4 w-4 mr-2" />
                    Copy
                  </Button>
                </div>
              </div>
            </>
          )}
        </SheetContent>
      </Sheet>

      {/* Create Variation Dialog */}
      <Dialog open={variationDialogOpen} onOpenChange={setVariationDialogOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Create Script Variation</DialogTitle>
            <DialogDescription>
              Create a new variation of "{variationScript?.title}"
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <Label>Variation Label *</Label>
              <Input
                value={variationLabel}
                onChange={(e) => setVariationLabel(e.target.value)}
                placeholder="e.g., Version B - Shorter CTA"
              />
            </div>

            <div className="space-y-2">
              <Label>Variation Goal</Label>
              <Input
                value={variationGoal}
                onChange={(e) => setVariationGoal(e.target.value)}
                placeholder="e.g., Test shorter call to action"
              />
            </div>

            <div className="space-y-2">
              <Label>Audience Segment</Label>
              <Input
                value={variationAudience}
                onChange={(e) => setVariationAudience(e.target.value)}
                placeholder="e.g., First-time buyers"
              />
            </div>

            <div className="space-y-2">
              <Label>Call to Action</Label>
              <Input
                value={variationCta}
                onChange={(e) => setVariationCta(e.target.value)}
                placeholder="e.g., Schedule a viewing today"
              />
            </div>

            <div className="space-y-2">
              <Label>Script Content *</Label>
              <Textarea
                value={variationContent}
                onChange={(e) => setVariationContent(e.target.value)}
                rows={8}
                className="font-mono text-sm"
              />
            </div>

            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                id="ab-test"
                checked={variationIsAbTest}
                onChange={(e) => setVariationIsAbTest(e.target.checked)}
                className="rounded"
              />
              <Label htmlFor="ab-test" className="text-sm font-normal">
                Mark as A/B test variant
              </Label>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setVariationDialogOpen(false)}>
              Cancel
            </Button>
            <Button
              onClick={handleCreateVariation}
              disabled={!variationLabel || !variationContent || creatingVariation}
            >
              {creatingVariation ? (
                <>
                  <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                  Creating...
                </>
              ) : (
                <>
                  <GitBranch className="h-4 w-4 mr-2" />
                  Create Variation
                </>
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* VIDEO PERFORMANCE — real aggregate from the social posts carrying this
          project's video_url. Zeroes are shown as zeroes, not hidden. */}
      <Dialog open={!!performance} onOpenChange={(open) => { if (!open) setPerformance(null) }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Video Performance</DialogTitle>
            <DialogDescription>{performance?.title}</DialogDescription>
          </DialogHeader>
          {performance && (
            <div className="space-y-3 py-2">
              <div className="grid grid-cols-2 gap-3">
                {[
                  { label: "Views", value: performance.views },
                  { label: "Engagement", value: performance.engagement },
                  { label: "Comments", value: performance.comments },
                  { label: "Shares", value: performance.shares },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-md border p-3">
                    <p className="text-xs text-muted-foreground">{stat.label}</p>
                    <p className="text-xl font-semibold">{stat.value.toLocaleString()}</p>
                  </div>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                Aggregated from published social posts carrying this video. All zeroes means it
                has not been distributed yet, or no platform has reported metrics back.
              </p>
            </div>
          )}
        </DialogContent>
      </Dialog>

    </div>
  )
}

// ─── PAGE COMPONENT ──────────────────────────────────────────────────────────

export default function VideoLibraryPage() {
  return (
    <Suspense fallback={<Loading />}>
      <VideoLibraryContent />
    </Suspense>
  )
}
