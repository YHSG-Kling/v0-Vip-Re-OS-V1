// app/dashboard/campaigns/repurpose/page.tsx
// Layer 9.11 — Omni-Presence Repurposer Dashboard
// Two-panel UI: Pipeline Builder (left) + Source Picker (right)

import { Suspense } from "react"
import { createClient } from "@/lib/supabase/server"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { RepurposeDashboardClient } from "./repurpose-dashboard-client"
import { VideoUrlRepurposeCard } from "./video-url-repurpose-card"
import { NewsletterTeasersCard, type NewsletterTeaser } from "./newsletter-teasers-card"
import { getPipelines, getRepurposeHistory, getRefurbishResults } from "@/lib/repurpose/actions"
import { VIDEO_FINISHED_STATUSES } from "@/lib/video/video-pipeline-reaper-policy"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"

// TOMBSTONE: app/dashboard/campaigns/repurpose/refurbish-results-card.tsx merged here (its one importer); this file is the survivor.
// app/dashboard/campaigns/repurpose/refurbish-results-card.tsx
//
// WAVE 154 (lane 154D — directive D4/D5): the reader for refurbished posts. Each row says what is TRUE about it — published
// only when the channel acknowledged it, a rate only when measured, keep / retest only against the tenant's own measured
// baseline. Data: getRefurbishResults (lib/repurpose/actions.ts). Server-rendered; no interaction.

interface RefurbishResultRow {
  logId: string
  platform: string
  state: string
  why: string
  measuredRate: number | null
  baselineRate: number | null
  decision: string
  decisionWhy: string
  createdAt: string | null
}

const STATE_LABEL: Record<string, string> = { published: "Published (channel accepted)", awaiting_provider: "Waiting on the channel", failed: "Not published", not_scheduled: "No post" }
const DECISION_LABEL: Record<string, string> = { keep: "Keep", retest: "Retest", awaiting_measurement: "Awaiting measurement", not_published: "—" }
const pct = (v: number | null) => (v == null ? "unknown" : `${(v * 100).toFixed(1)}%`)

function RefurbishResultsCard({ results, error }: { results: RefurbishResultRow[]; error?: string | null }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Refurbished posts — results</CardTitle>
        <CardDescription>Published only when the channel accepted the post; results only when measured.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : results.length === 0 ? (
          <p className="text-sm text-muted-foreground">No refurbished posts yet. Refurbish an idea from SEO / GEO → Market Trends, or from a transcript above.</p>
        ) : (
          results.map((r) => (
            <div key={r.logId} className="flex flex-wrap items-center gap-2 rounded border p-2 text-xs">
              <Badge variant="outline">{r.platform}</Badge>
              <Badge variant={r.state === "published" ? "default" : r.state === "failed" ? "destructive" : "secondary"}>{STATE_LABEL[r.state] ?? r.state}</Badge>
              <span className="text-muted-foreground">{r.why}</span>
              <span>rate {pct(r.measuredRate)} · your baseline {pct(r.baselineRate)}</span>
              <Badge variant="outline" title={r.decisionWhy}>{DECISION_LABEL[r.decision] ?? r.decision}</Badge>
            </div>
          ))
        )}
      </CardContent>
    </Card>
  )
}


export const dynamic = "force-dynamic"

export const metadata = {
  title: "Omni-Presence Repurposer | Dashboard",
  description: "Transform your content across all social platforms with AI-powered repurposing",
}

// Map the short ?source= token used by deep-links (e.g. the Podcast Studio's
// "Send to Omnipresence") onto the canonical SourceType the client understands.
const SOURCE_TOKEN_TO_TYPE: Record<string, string> = {
  podcast: "podcast_episode",
  podcast_episode: "podcast_episode",
  video: "video_project",
  video_project: "video_project",
  blog: "blog_post",
  blog_post: "blog_post",
  script: "script",
}

export default async function RepurposePage({
  searchParams,
}: {
  searchParams: Promise<{ source?: string; episodeId?: string; sourceId?: string }>
}) {
  try {
    const sp = await searchParams
    const initialSourceType = sp.source ? SOURCE_TOKEN_TO_TYPE[sp.source] ?? null : null
    const initialSourceId = sp.episodeId ?? sp.sourceId ?? null
    const agentContext = await getAgentContext()
    const { userId, brokerageId, agentId, userType } = agentContext
    const teamId: string | null = (agentContext as any).teamId ?? null
    // newsletter_teasers.agent_id says WHOSE podcast a teaser promotes
    // (app/actions/podcast-generation.ts:1502 stamps the episode owner). The
    // page was brokerage-scoped only, so an agent was offered paste-ready copy
    // promoting a colleague's episode. Office-wide roles (CLAUDE.md §4 tenant
    // roster) keep the whole office's list; everyone else sees their own. The
    // roster is written down ONCE (lib/auth/resolve-user-role.ts) — an inline
    // copy here is what test:admin-vocabulary forbids.
    const teasersOfficeWide = TENANT_ADMIN_USER_TYPES.has(String(userType ?? "").toLowerCase())
    const supabase = await createClient()

    // Get user profile with role
    const { data: profile } = await supabase
      .from("users")
      .select("first_name, last_name, user_type")
      .eq("id", userId)
      .maybeSingle()

    // Fetch pipelines and history in parallel
    const [pipelinesResult, historyResult, refurbishResults] = await Promise.all([
      getPipelines(brokerageId ?? ""),
      getRepurposeHistory(brokerageId ?? ""),
      // WAVE 154 (154D): refurbished posts with publication truth + measured outcome.
      getRefurbishResults(),
    ])

    // Fetch available source content + connected social channels
    const [videoProjects, blogPosts, podcastEpisodes, scripts, socialAccounts, newsletterTeasers] = await Promise.all([
      supabase
        .from("ai_video_projects")
        .select("id, title, video_url, status, duration_seconds, created_at")
        .eq("brokerage_id", brokerageId)
        // A finished video, not just a `completed` one — a distributed or
        // uploaded asset is equally repurposable. See VIDEO_FINISHED_STATUSES.
        .in("status", VIDEO_FINISHED_STATUSES as unknown as string[])
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("blog_posts")
        .select("id, title, publish_status, created_at")
        .eq("brokerage_id", brokerageId)
        .in("publish_status", ["published", "draft"])
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("podcast_episodes")
        .select("id, title, status, duration_seconds, created_at")
        .eq("brokerage_id", brokerageId)
        // A finished episode is repurposable whether it's completed or already
        // published — matches the Podcast Studio's own Repurpose tab, so an
        // episode sent over via "Send to Omnipresence" actually appears here.
        .in("status", ["completed", "published"])
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("video_scripts_library")
        .select("id, title, script_type, created_at")
        .eq("brokerage_id", brokerageId)
        .eq("is_active", true)
        .order("created_at", { ascending: false })
        .limit(20),
      supabase
        .from("social_media_accounts")
        .select("platform")
        .eq("brokerage_id", brokerageId ?? "")
        .eq("is_active", true),
      (() => {
        const q = supabase
          .from("newsletter_teasers")
          .select("id, content, source_type, source_id, status, agent_id, created_at")
          .eq("brokerage_id", brokerageId ?? "")
        // Fail closed: a non-office-wide viewer with no agents.id sees none,
        // never everyone's.
        const scoped = teasersOfficeWide ? q : agentId ? q.eq("agent_id", agentId) : q.limit(0)
        return scoped.order("created_at", { ascending: false }).limit(20)
      })(),
    ])

    const connectedPlatforms = Array.from(
      new Set((socialAccounts.data ?? []).map((a: { platform: string }) => a.platform)),
    )

    const sources = {
      video_project: videoProjects.data || [],
      blog_post: blogPosts.data || [],
      podcast_episode: podcastEpisodes.data || [],
      script: scripts.data || [],
    }

    return (
      <Suspense fallback={<div>Loading...</div>}>
        <div className="p-6 pb-0 space-y-6">
          <VideoUrlRepurposeCard connectedPlatforms={connectedPlatforms} />
          <NewsletterTeasersCard teasers={(newsletterTeasers.data as NewsletterTeaser[] | null) ?? []} />
          <RefurbishResultsCard results={refurbishResults.results} error={refurbishResults.success ? null : refurbishResults.error ?? null} />
        </div>
        <RepurposeDashboardClient
          userId={userId}
          brokerageId={brokerageId ?? ""}
          teamId={teamId}
          userRole={profile?.user_type || "agent"}
          pipelines={pipelinesResult.success ? pipelinesResult.pipelines : []}
          history={historyResult.success ? historyResult.history : []}
          sources={sources}
          initialSourceType={initialSourceType}
          initialSourceId={initialSourceId}
        />
      </Suspense>
    )
  } catch (error) {
    console.error("[Repurpose] Page error:", error)
    return (
      <div className="flex flex-col gap-6 p-6">
        <h1 className="text-3xl font-bold">Omnipresence Repurposer</h1>
        <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-800">
          Error loading dashboard. Please try again.
        </div>
      </div>
    )
  }
}
