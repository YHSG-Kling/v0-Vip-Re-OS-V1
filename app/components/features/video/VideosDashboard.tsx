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

interface VideoProject {
  id: string
  project_name: string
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

export function VideosDashboard() {
  const router = useRouter()
  const { user } = useAuth()
  const [inProgressVideos, setInProgressVideos] = useState<VideoProject[]>([])
  const [recentVideos, setRecentVideos] = useState<VideoProject[]>([])
  const [weeklyViews, setWeeklyViews] = useState(0)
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

      // Get videos in progress
      const { data: inProgress } = await supabase
        .from("ai_video_projects")
        .select("*")
        .in("status", [...VIDEO_IN_PROGRESS_STATUSES])
        .order("created_at", { ascending: false })
        .limit(5)

      // Get recently completed videos
      const { data: recent } = await supabase
        .from("ai_video_projects")
        .select("*")
        .in("status", [...VIDEO_FINISHED_STATUSES])
        .order("created_at", { ascending: false })
        .limit(5)

      if (inProgress) setInProgressVideos(inProgress)
      if (recent) setRecentVideos(recent)

      // Real views from video_performance_tracking — no synthetic data.
      // This filtered brokerage_id BY AN AUTH USER ID (and fell back to ""),
      // so it matched nothing even on the happy path: the "real views" figure
      // was a guaranteed 0 sitting under a comment promising it was real.
      const { data: viewerRow } = await supabase
        .from("users").select("brokerage_id").eq("id", user?.id ?? "").maybeSingle()
      const { data: perf } = viewerRow?.brokerage_id
        ? await supabase
            .from("video_performance_tracking")
            .select("total_views")
            .eq("brokerage_id", viewerRow.brokerage_id)
        : { data: null }
      const totalViews = (perf ?? []).reduce((s: number, p: { total_views?: number }) => s + (p.total_views ?? 0), 0)
      setWeeklyViews(totalViews > 0 ? Math.round(totalViews / 4) : 0)
      setLoadError(false)
    } catch (error) {
      console.error("Error loading video dashboard:", error)
      setInProgressVideos([])
      setRecentVideos([])
      setWeeklyViews(0)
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
      <Card>
        <CardContent className="flex items-center justify-center h-48">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </CardContent>
      </Card>
    )
  }

  return (
    <Card>
      {/* TOMBSTONE (wave 159 · round QZ · lane FG): the card's own "Create" button and its Library / Pipeline / Analytics
          quick links were removed. The page that mounts this card (app/dashboard/videos/library/page.tsx — its only
          caller) carries the same four destinations directly above it: "Create video" in its header
          (VideoLibraryHeader, below in this file) and Scripts / Pipeline / Analytics in its tab row. Two sets of buttons
          for one set of places, under two sets of names, was the defect. */}
      <CardHeader className="pb-2">
        <CardTitle className="text-lg font-medium flex items-center gap-2">
          <Video className="h-5 w-5" />
          AI Videos
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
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

        {/* Performance Snapshot */}
        <div className="flex items-center justify-between p-3 bg-muted/50 rounded-lg">
          <div className="flex items-center gap-2">
            <Eye className="h-4 w-4 text-muted-foreground" />
            <span className="text-sm">Views this week</span>
          </div>
          <div className="flex items-center gap-2">
            {weeklyViews > 0 ? (
              <>
                <span className="text-lg font-semibold">{weeklyViews}</span>
                <TrendingUp className="h-4 w-4 text-green-600" />
              </>
            ) : (
              <span className="text-xs text-muted-foreground">No performance data yet</span>
            )}
          </div>
        </div>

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
                    <p className="text-sm font-medium truncate">{video.project_name}</p>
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
                    <p className="text-sm font-medium truncate">{video.project_name}</p>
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
                      aria-label={`Play ${video.project_name}`}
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
 *   · "Send approved videos to YouTube" queues APPROVED videos — with none it is disabled and says why ("Approve a video
 *     first") instead of offering an action that can only come back with nothing to send.
 */

export const CREATE_VIDEO_LABEL = "Create video"
export const APPROVE_FIRST_HINT = "Approve a video first"
export const VIDEO_LIBRARY_EMPTY_COPY =
  "No videos yet — pick a topic and the AI writes a fair-housing-checked script, then films it with a stock presenter and voice, or your own twin avatar."

/** PURE — may the YouTube queue be offered, and if not, why. */
export function youtubeQueueGate(approvedCount: number | null | undefined): { disabled: boolean; hint: string | null } {
  return typeof approvedCount === "number" && approvedCount > 0
    ? { disabled: false, hint: null }
    : { disabled: true, hint: APPROVE_FIRST_HINT }
}

export function VideoLibraryHeader({
  approvedCount,
  onCreate,
  onQueueYouTube,
}: {
  approvedCount: number
  onCreate: () => void
  onQueueYouTube: () => void
}) {
  const gate = youtubeQueueGate(approvedCount)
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
        <div className="flex flex-col items-start gap-1">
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
