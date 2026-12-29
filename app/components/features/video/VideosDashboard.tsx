"use client"

import { documentOpenHref } from "@/lib/storage/signed-doc-url"
import { useState, useEffect } from "react"
import { useRouter } from "next/navigation"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Progress } from "@/components/ui/progress"
import {
  Video,
  Play,
  Plus,
  Share2,
  Eye,
  Clock,
  TrendingUp,
  Loader2,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
} from "lucide-react"
import { useAuth } from "@/lib/auth/useAuth"
import { createClient } from "@/lib/supabase/client"
import { VIDEO_FINISHED_STATUSES, VIDEO_IN_PROGRESS_STATUSES } from "@/lib/video/video-status"
import type { YouTubeQueueStatus } from "@/app/actions/youtube-backfill"

interface VideoProject {
  id: string
  // ai_video_projects has no project_name column (scripts/schema-snapshot.ts) — the card printed a blank name. QZ FQ6.
  title: string | null
  video_type: string
  status: string
  provider_status?: string
  video_url?: string
  thumbnail_url?: string
  created_at: string
}

// TOMBSTONE (orphan doctrine §1.3): this file used to carry its own
// "AI Recommendations" section (a local `VideoRecommendation{type,title,
// description,priority}` shape whose state was only ever set to `[]` — a
// structurally dead feature, since nothing ever populated it). That capability
// already lives, wired and real, at
// app/dashboard/videos/board/video-recommendations-card.tsx::VideoRecommendationsCard
// (GET /api/ai/video-recommendations, agent-scoped, five real branches) —
// deleted here rather than duplicated. See that file for the survivor.

/** The library page passes its approved-script count so an empty card can say what is ready to film (QZ FQ6). */
export function VideosDashboard({ approvedScripts = null }: { approvedScripts?: number | null } = {}) {
  const router = useRouter()
  const { user } = useAuth()
  const [inProgressVideos, setInProgressVideos] = useState<VideoProject[]>([])
  const [recentVideos, setRecentVideos] = useState<VideoProject[]>([])
  const [viewsToDate, setViewsToDate] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    loadDashboardData()

    // Real-time subscription for video updates
    const supabase = createClient()
    const channel = supabase
      .channel("video-dashboard-updates")
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "ai_video_projects" },
        () => {
          loadDashboardData()
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [user?.id])

  async function loadDashboardData() {
    setLoading(true)
    try {
      const supabase = createClient()

      // Every read's { error } is READ (QZ FQ6): a refused read made the card say "No performance data yet" — "nobody checked"
      // drawn as "checked and empty". Any refusal now shows the card's could-not-load row instead.
      // Get videos in progress
      const { data: inProgress, error: inProgressError } = await supabase
        .from("ai_video_projects")
        .select("*")
        .in("status", [...VIDEO_IN_PROGRESS_STATUSES])
        .order("created_at", { ascending: false })
        .limit(5)

      // Get recently completed videos
      const { data: recent, error: recentError } = await supabase
        .from("ai_video_projects")
        .select("*")
        .in("status", [...VIDEO_FINISHED_STATUSES])
        .order("created_at", { ascending: false })
        .limit(5)

      setInProgressVideos(inProgress ?? [])
      setRecentVideos(recent ?? [])

      // Real views from video_performance_tracking — no synthetic data.
      // This filtered brokerage_id BY AN AUTH USER ID (and fell back to ""),
      // so it matched nothing even on the happy path: the "real views" figure
      // was a guaranteed 0 sitting under a comment promising it was real.
      const { data: viewerRow, error: viewerError } = await supabase
        .from("users").select("brokerage_id").eq("id", user?.id ?? "").maybeSingle()
      const { data: perf, error: perfError } = viewerRow?.brokerage_id
        ? await supabase
            .from("video_performance_tracking")
            .select("total_views")
            .eq("brokerage_id", viewerRow.brokerage_id)
        : { data: null, error: null }
      // video_performance_tracking keeps CUMULATIVE totals, so the honest figure is views to date. The card used to divide the
      // total by four and call it "Views this week" — a number no row records (QZ FQ6).
      const totalViews = (perf ?? []).reduce((s: number, p: { total_views?: number }) => s + (p.total_views ?? 0), 0)
      setViewsToDate(totalViews)
      const refused = [inProgressError, recentError, viewerError, perfError].find(Boolean)
      if (refused) console.error("Video dashboard read refused:", refused.message)
      setLoadError(!!refused)
    } catch (error) {
      console.error("Error loading video dashboard:", error)
      setInProgressVideos([])
      setRecentVideos([])
      setViewsToDate(0)
      setLoadError(true)
    } finally {
      setLoading(false)
    }
  }

  // Cases are the canonical vocabulary (lib/video/video-status). A case on a
  // retired spelling is a branch the CHECK constraint guarantees can never run.
  function getStatusIcon(status: string) {
    switch (status) {
      case "completed":
      case "published":
        return <CheckCircle className="h-4 w-4 text-green-600" />
      case "failed":
        return <AlertCircle className="h-4 w-4 text-red-500" />
      case "scripting":
      case "generating":
        return <Loader2 className="h-4 w-4 text-amber-600 animate-spin" />
      case "draft":
      case "script_ready":
      case "queued":
      case "awaiting_presenter_setup":
        return <Clock className="h-4 w-4 text-blue-500" />
      default:
        return <Clock className="h-4 w-4 text-blue-500" />
    }
  }

  function getStatusText(status: string) {
    switch (status) {
      case "draft":
        return "Draft"
      case "scripting":
        return "Writing script..."
      case "script_ready":
        return "Script ready"
      case "queued":
        return "Queued for generation"
      case "generating":
        return "Generating video..."
      case "awaiting_presenter_setup":
        return "Waiting on presenter setup"
      case "completed":
        return "Ready"
      case "published":
        return "Published"
      case "failed":
        return "Failed"
      default:
        return status
    }
  }

  if (loading) {
    return (
      <Card className="gap-0 py-0">
        <CardContent className="flex items-center gap-2 p-4 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading your AI videos…
        </CardContent>
      </Card>
    )
  }

  // QZ FQ6: with no video made yet the card is ONE line saying what comes next, sized to that line — it was a 280 px card
  // holding "Views this week — No performance data yet". Most videos are made by AI with a stock presenter and voice, or the
  // agent's twin avatar (owner); an approved script is what gets filmed.
  const noVideosYet = !loadError && inProgressVideos.length === 0 && recentVideos.length === 0 && viewsToDate === 0
  const approved = typeof approvedScripts === "number" ? approvedScripts : null
  const nextStep = approved && approved > 0
    ? `${approved} approved script${approved === 1 ? " is" : "s are"} ready to film — with a stock presenter and voice, or your twin avatar.`
    : "Approve a script, then film it with a stock presenter and voice, or your twin avatar."

  return (
    <Card className="gap-0 py-0">
      {/* TOMBSTONE (wave 159 · round QZ · lane FG): the card's own "Create" button and its Library / Pipeline / Analytics
          quick links were removed. The page that mounts this card (app/dashboard/videos/library/page.tsx — its only
          caller) carries the same four destinations directly above it: "Create video" in its header
          (VideoLibraryHeader, below in this file) and Scripts / Pipeline / Analytics in its tab row. Two sets of buttons
          for one set of places, under two sets of names, was the defect. */}
      <CardHeader className="px-4 pb-2 pt-4">
        <CardTitle className="text-lg font-medium flex items-center gap-2">
          <Video className="h-5 w-5" />
          AI Videos
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 px-4 pb-4">
        {noVideosYet && (
          <p className="text-sm text-muted-foreground" data-ai-videos-next="">
            No AI video made yet. {nextStep}
          </p>
        )}
        {/* Error state */}
        {loadError && (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
              <p className="text-sm text-amber-800">Could not load video data. Check your connection.</p>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setLoadError(false)
                loadDashboardData()
              }}
            >
              Retry
            </Button>
          </div>
        )}

        {/* Performance Snapshot — only once a video has been made or watched; before that the line above says what is next. */}
        {!noVideosYet && !loadError && (
          <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
            <div className="flex items-center gap-2">
              <Eye className="h-4 w-4 text-muted-foreground" />
              <span className="text-sm">Views to date</span>
            </div>
            <div className="flex items-center gap-2">
              {viewsToDate > 0 ? (
                <>
                  <span className="text-lg font-semibold">{viewsToDate.toLocaleString()}</span>
                  <TrendingUp className="h-4 w-4 text-green-600" />
                </>
              ) : (
                <span className="text-xs text-muted-foreground">No views recorded yet</span>
              )}
            </div>
          </div>
        )}

        {/* Videos in Progress */}
        {inProgressVideos.length > 0 && (
          <div>
            <h4 className="text-sm font-medium mb-2">In Progress</h4>
            <div className="space-y-2">
              {inProgressVideos.slice(0, 3).map((video) => (
                <div
                  key={video.id}
                  className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 cursor-pointer"
                  onClick={() => router.push(`/dashboard/videos/board`)}
                >
                  <div className="h-10 w-10 rounded bg-muted flex items-center justify-center">
                    {video.status === "generating" ? (
                      <Loader2 className="h-5 w-5 animate-spin text-amber-600" />
                    ) : (
                      <Video className="h-5 w-5 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium leading-snug line-clamp-2">{video.title || "Untitled video"}</p>
                    <p className="text-xs text-muted-foreground">{getStatusText(video.status)}</p>
                  </div>
                  {getStatusIcon(video.status)}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Videos */}
        {recentVideos.length > 0 && (
          <div>
            <h4 className="text-sm font-medium mb-2">Recently Completed</h4>
            <div className="space-y-2">
              {recentVideos.slice(0, 3).map((video) => (
                <div
                  key={video.id}
                  className="flex items-center gap-3 p-2 rounded-lg hover:bg-muted/50 cursor-pointer"
                  onClick={() => router.push(`/dashboard/videos/library`)}
                >
                  <div className="h-10 w-10 rounded bg-muted flex items-center justify-center overflow-hidden">
                    {video.thumbnail_url ? (
                      <img
                        src={documentOpenHref(video.thumbnail_url) || "/placeholder.svg"}
                        alt=""
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <Video className="h-5 w-5 text-muted-foreground" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium leading-snug line-clamp-2">{video.title || "Untitled video"}</p>
                    <p className="text-xs text-muted-foreground">
                      {new Date(video.created_at).toLocaleDateString()}
                    </p>
                  </div>
                  {/* Had no handler — the play control on a finished video did
                      nothing, and the click fell through to the row, which
                      navigates to the library instead of playing anything. Only
                      render it when there is actually a rendered file to play,
                      and stop the row navigation from swallowing it. */}
                  {video.video_url && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      aria-label={`Play ${video.title || "Untitled video"}`}
                      onClick={(e) => {
                        e.stopPropagation()
                        window.open(documentOpenHref(video.video_url) ?? undefined, "_blank", "noopener,noreferrer")
                      }}
                    >
                      <Play className="h-4 w-4" />
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

      </CardContent>
    </Card>
  )
}


// ── the library page that mounts this card: its header and its one empty state ─────────────────────────────────────────
/**
 * THE VIDEO LIBRARY'S HEADER AND ITS ONE EMPTY STATE — wave 159 · round QZ · lane FG (moved out of
 * app/dashboard/videos/library/page.tsx so the header's state can be rendered and judged on its own by
 * scripts/wave159-fg-guard.ts). They live beside the card the page mounts rather than in a module of their own: the
 * app's first-party module union sits at its cap (scripts/wave159-qb-guard.ts QB-CAP).
 *
 *   · one label for the one destination: "Create video" (the header said "Create Video", the AI Videos card "Create" and
 *     the empty state "Create Script" — three names for /dashboard/videos/create);
 *   · the header wraps below sm, "Create video" first, so the primary action is never pushed off a phone screen;
 *   · "Send approved videos to YouTube" queues APPROVED, FINISHED videos — with none it is disabled and says why instead of
 *     offering an action that can only come back with nothing to send.
 *   · (lane TC) the gate reads FINISHED VIDEOS, not approved scripts: it counted approved scripts and stood enabled beside
 *     "No AI video made yet". It now takes app/actions/youtube-backfill.ts youtubeQueueStatusAction — the queue's own reader
 *     behind the queue's own gate — and is offered only to a viewer the queue would serve (the tenant-admin roster).
 */

export const CREATE_VIDEO_LABEL = "Create video"
/** The approved script card's own next step (lane TC) — it opens the script, where "Generate video" films it. */
export const FILM_SCRIPT_LABEL = "Film this script"
export const APPROVE_FIRST_HINT = "Approve a script, then film it — only finished videos go to YouTube"
export const FILM_FIRST_HINT = "Film your approved script first — only finished videos go to YouTube"
export const ALL_QUEUED_HINT = "Every finished video is already queued or on YouTube"
export const QUEUE_STATUS_UNREAD_HINT = "Couldn't check your finished videos — reload the page to try again"
export const VIDEO_LIBRARY_EMPTY_COPY =
  "No videos yet — pick a topic and the AI writes a fair-housing-checked script, then films it with a stock presenter and voice, or your own twin avatar."

/**
 * PURE — is the YouTube queue offered, may it be pressed, and if not, why. Shown only to a viewer the queue serves; while the
 * status is unknown it is not drawn (it can only be pressed once there is a finished video to send); a refused read is SAID.
 */
export function youtubeQueueGate(status: YouTubeQueueStatus | undefined /* undefined: not answered yet */, approvedScripts: number): { show: boolean; disabled: boolean; hint: string | null } {
  if (status === undefined) return { show: false, disabled: true, hint: null }
  if (!status.success) return { show: true, disabled: true, hint: QUEUE_STATUS_UNREAD_HINT }
  if (!status.canQueue) return { show: false, disabled: true, hint: null }
  if (status.finishedVideos === 0) return { show: true, disabled: true, hint: approvedScripts > 0 ? FILM_FIRST_HINT : APPROVE_FIRST_HINT }
  if (status.notYetQueued === 0) return { show: true, disabled: true, hint: ALL_QUEUED_HINT }
  return { show: true, disabled: false, hint: null }
}

export function VideoLibraryHeader({
  approvedScripts,
  queueStatus,
  onCreate,
  onQueueYouTube,
}: {
  approvedScripts: number
  queueStatus: YouTubeQueueStatus | undefined
  onCreate: () => void
  onQueueYouTube: () => void
}) {
  const gate = youtubeQueueGate(queueStatus, approvedScripts)
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="text-2xl font-bold text-foreground sm:text-3xl">My Videos</h1>
        <p className="mt-1 text-muted-foreground">Manage your scripts, pipeline, and video analytics</p>
      </div>
      <div className="flex flex-wrap items-start gap-2">
        <Button onClick={onCreate}>
          <Plus className="mr-2 h-4 w-4" />
          {CREATE_VIDEO_LABEL}
        </Button>
        {gate.show && (
          <div className="flex max-w-xs flex-col items-start gap-1">
            <Button
              variant="outline"
              disabled={gate.disabled}
              aria-describedby={gate.hint ? "youtube-queue-hint" : undefined}
              onClick={onQueueYouTube}
            >
              <Share2 className="mr-2 h-4 w-4" />
              Send approved videos to YouTube
            </Button>
            {gate.hint && (
              <span id="youtube-queue-hint" className="text-xs text-muted-foreground">
                {gate.hint}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

/** The library with no script at all — one message, one button. (A search or filter that matches nothing is a different
 *  state and says so in app/dashboard/videos/library/page.tsx.) */
export function VideoLibraryEmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <Card>
      <CardContent className="flex flex-col items-center gap-4 px-4 py-12 text-center sm:px-6">
        <Video className="h-12 w-12 text-muted-foreground" aria-hidden />
        <p className="max-w-xl text-muted-foreground">{VIDEO_LIBRARY_EMPTY_COPY}</p>
        <Button onClick={onCreate}>
          <Plus className="mr-2 h-4 w-4" />
          {CREATE_VIDEO_LABEL}
        </Button>
      </CardContent>
    </Card>
  )
}

export default VideosDashboard
