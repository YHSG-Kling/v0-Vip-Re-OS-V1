"use client"

import { useState, useEffect } from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar"
import { Textarea } from "@/components/ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Search, Star, Play, FileText, BookOpen, ThumbsUp, TrendingUp, Copy, Route, Brain } from "lucide-react"
import {
  getAcademyContent,
  getMarketplaceTemplates,
  cloneTemplate,
  getTopContributors,
  addTemplateFeedback,
  getTemplateFeedback,
} from "@/app/actions/academy"
import { generateLearningPath, analyzeAgentPerformance } from "@/app/actions/ai-training-coaching"
import { getAgentPointsAndTier } from "@/app/actions/gamification"
import { getAcademyViewer, getFeaturedModule, getMyLearningProgress } from "@/app/actions/academy-learning"
import { useRouter } from "next/navigation"
import { useToast } from "@/hooks/use-toast"
import { AcademyCommandStrip, academyCategoryState, FeaturedModuleCover } from "@/app/academy/components/os/academy-command-strip"
import { LearningPathPanel, FOCUS_AREAS } from "@/app/academy/components/os/learning-path-panel"
import { ReadinessRadar } from "@/app/academy/components/os/readiness-radar"
import { TrainingProgressPanel } from "@/app/academy/components/os/training-progress-panel"
import { AiTutorPanel } from "@/app/academy/components/os/ai-tutor-panel"
import { EmbeddedLeaderboardWidget } from "@/app/academy/components/os/embedded-leaderboard-widget"
import { CategoryCard } from "@/app/academy/components/os/academy-command-strip"
import { designGalleryHref } from "@/lib/design-studio/gallery-link"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"
import { academyAuthorLine, academyResourceTypeWord } from "@/lib/education/delivery-format"




// Turns analyzeAgentPerformance's free-text improvements/critical_gaps into
// LearningPathPanel's typed focus-area ids — one keyword pass over the SAME
// FOCUS_AREAS vocabulary the panel itself renders (§6: no second list).
function deriveFocusAreas(performanceData: any | null): string[] {
  if (!performanceData) return []
  const text = ([...(performanceData.critical_gaps ?? []), ...(performanceData.improvements ?? [])])
    .join(" ")
    .toLowerCase()
  if (!text) return []
  const KEYWORDS: Record<string, string[]> = {
    buyer_conversion: ["buyer"],
    seller_listing: ["listing", "seller"],
    marketing: ["market"],
    communication: ["communicat", "follow-up", "follow up", "response time"],
    financial_literacy: ["financ"],
    compliance: ["complian", "disclosure", "fair housing"],
    leadership: ["leader"],
    technology: ["tech", "crm", "software"],
  }
  const ids = FOCUS_AREAS.map((a) => a.id).filter((id) =>
    (KEYWORDS[id] ?? []).some((kw) => text.includes(kw))
  )
  return ids
}

export default function AcademyPage() {
  const [searchQuery, setSearchQuery] = useState("")
  // null = the library could not be READ (getAcademyContent's refusal — wave 159 round QZ, lane FP2, review C P2-1); [] = read, empty.
  const [academyContent, setAcademyContent] = useState<any[] | null>([])
  // null = the marketplace could not be read (getMarketplaceTemplates) — said, never "No templates found"
  const [templates, setTemplates] = useState<any[] | null>([])
  const [contributors, setContributors] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const { toast } = useToast()
  const router = useRouter()

  // OS State — identity resolved from the auth context (never a placeholder id).
  const [agentId, setAgentId] = useState("")
  const [brokerageId, setBrokerageId] = useState("")
  const [agentName, setAgentName] = useState("Agent")
  const [featured, setFeatured] = useState<{ id: string; title: string; summary: string | null; estimatedMinutes: number | null; hasQuiz: boolean; coverImageUrl?: string | null } | null>(null)
  // The session tenant's name, logo and brand color (getAcademyViewer) — the featured course's titled cover and the author line.
  const [tenant, setTenant] = useState<{ name: string | null; logoUrl: string | null; brandColor: string | null }>({ name: null, logoUrl: null, brandColor: null })
  const [currentPoints, setCurrentPoints] = useState<number | undefined>(undefined)
  const [currentTier, setCurrentTier] = useState<string | undefined>(undefined)
  const [generatingPath, setGeneratingPath] = useState(false)
  // Real learner progress from learning_assignments (was hardcoded empty).
  const [completedContent, setCompletedContent] = useState<any[]>([])
  // ADAPTIVE DEVELOPMENT (wave 106, lane 106D) — the agent's own development focus from getMyLearningProgress.
  const [development, setDevelopment] = useState<{ focus: string; score: number; moduleTitle: string | null; improved: string[]; cycleAt: string } | null>(null)
  const [inProgressContent, setInProgressContent] = useState<any[]>([])
  // Preloaded readiness analysis — feeds ReadinessRadar.performanceData
  // directly (was a click-to-analyze cold start) and, via deriveFocusAreas,
  // LearningPathPanel.focusAreas and AiTutorPanel.currentContext.
  const [performanceData, setPerformanceData] = useState<any | null>(null)
  // "My Templates" toggle — flips the marketplace grid to the user's own authored templates
  const [showMineOnly, setShowMineOnly] = useState(false)
  // Resource-category filter — the three CategoryCards below were `cursor-pointer` cards with
  // no handler (wave 141, lane 141I ui-wiring census): they counted SOPs / videos / scripts and
  // did nothing when clicked. A click now narrows "Popular Resources" to that type; clicking the
  // active card (or "Show all") clears it. Vocabulary is the academy content `type` column.
  const [resourceType, setResourceType] = useState<"sop" | "loom_link" | "case_study" | null>(null)
  const library = academyContent ?? []
  const visibleResources = resourceType ? library.filter((c) => c.type === resourceType) : library
  // The open tab — controlled so the Scripts & Templates card can open the Template Marketplace, where scripts and templates
  // live (no Academy writer produces that category — see academyCategoryState in academy-command-strip.tsx).
  const [tab, setTab] = useState("learning")
  const scriptsState = academyCategoryState("case_study", academyContent)

  // ── Template feedback (marketplace reviews) ──────────────────────────────
  // The Community tab's "Recent Feedback" card used to be a hardcoded empty
  // state, and nothing ever called the write half either — template_feedback
  // had no reader and no writer on any surface. Both halves are wired here:
  // a review composer on each template card (addTemplateFeedback) and the
  // selected template's reviews in the Community tab (getTemplateFeedback).
  const [feedbackTemplate, setFeedbackTemplate] = useState<{ id: string; name: string } | null>(null)
  const [feedbackRating, setFeedbackRating] = useState(5)
  const [feedbackComment, setFeedbackComment] = useState("")
  const [feedbackSaving, setFeedbackSaving] = useState(false)
  // Which template the Community tab's feedback list is showing, and its rows.
  const [feedbackFor, setFeedbackFor] = useState<{ id: string; name: string } | null>(null)
  const [feedbackRows, setFeedbackRows] = useState<any[]>([])
  const [feedbackLoading, setFeedbackLoading] = useState(false)

  async function loadTemplateFeedback(template: { id: string; name: string }) {
    setFeedbackFor(template)
    setFeedbackLoading(true)
    try {
      setFeedbackRows(await getTemplateFeedback(template.id))
    } finally {
      setFeedbackLoading(false)
    }
  }

  async function handleSubmitFeedback() {
    if (!feedbackTemplate) return
    setFeedbackSaving(true)
    try {
      // rating carries a CHECK BETWEEN 1 AND 5 — the picker below is the only
      // way in, so it can never send anything else.
      const result = await addTemplateFeedback({
        templateId:   feedbackTemplate.id,
        feedbackType: feedbackComment.trim() ? "comment" : "upvote",
        comment:      feedbackComment.trim() || undefined,
        rating:       feedbackRating,
      })
      if ((result as { error?: string }).error) {
        toast({ title: "Review not saved", description: (result as { error?: string }).error, variant: "destructive" })
        return
      }
      toast({ title: "Review posted", description: `Thanks for reviewing ${feedbackTemplate.name}.` })
      const posted = feedbackTemplate
      setFeedbackTemplate(null)
      setFeedbackComment("")
      setFeedbackRating(5)
      // Show it immediately in the Community tab rather than claiming a save
      // the reader cannot confirm.
      await loadTemplateFeedback(posted)
    } finally {
      setFeedbackSaving(false)
    }
  }

  useEffect(() => {
    loadViewer()
    // Deep links (e.g. a learning-path step without a linked module) prime the
    // library search via /academy?search=<term>. Read on mount — no Suspense
    // requirement, unlike useSearchParams in a client page.
    const q = new URLSearchParams(window.location.search).get("search")
    if (q) setSearchQuery(q)
  }, [])

  useEffect(() => {
    loadData()
  }, [searchQuery, showMineOnly])

  async function loadViewer() {
    try {
      const viewer = await getAcademyViewer()
      if (viewer) {
        setAgentId(viewer.agentId)
        setBrokerageId(viewer.brokerageId)
        setAgentName(viewer.agentName)
        setTenant({ name: viewer.brokerageName ?? null, logoUrl: viewer.brokerageLogoUrl ?? null, brandColor: viewer.brandColor ?? null })
        if (viewer.agentId) {
          try {
            const data = await getAgentPointsAndTier(viewer.agentId)
            if (data) {
              setCurrentPoints(data.points)
              setCurrentTier(data.currentTier)
            }
          } catch (error) {
            console.error("Error loading gamification data:", error)
          }
          try {
            setPerformanceData(await analyzeAgentPerformance({ agentId: viewer.agentId, timeframe: "30_days" }))
          } catch (error) {
            console.error("Error loading readiness analysis:", error)
          }
        }
      }
      setFeatured(await getFeaturedModule())
      const progress = await getMyLearningProgress()
      setCompletedContent(progress.completed)
      setDevelopment(progress.development)
      setInProgressContent(progress.inProgress)
    } catch (error) {
      console.error("Error loading academy viewer:", error)
    }
  }

  async function handleGenerateLearningPath() {
    setGeneratingPath(true)
    try {
      // Reports failure BY RETURN — the toast below claimed a path had been
      // generated without ever checking that one was.
      const r = await generateLearningPath({
        agentId,
        focusAreas: ["buyer_conversion", "communication"],
        experienceLevel: "intermediate",
      })
      if (!r?.success) {
        toast({ title: "No learning path generated", description: (r as any)?.error ?? "Nothing was created — try again.", variant: "destructive" })
        return
      }
      toast({
        title: "Learning Path Generated",
        description: "Check the My Path tab to see your personalized learning path.",
      })
    } catch (error) {
      console.error("Error generating learning path:", error)
    } finally {
      setGeneratingPath(false)
    }
  }

  async function loadData() {
    setLoading(true)
    const [content, marketplace, topContributors] = await Promise.all([
      getAcademyContent({ searchQuery }),
      getMarketplaceTemplates({ searchQuery, mineOnly: showMineOnly }),
      getTopContributors(),
    ])
    setAcademyContent(content)
    setTemplates(marketplace)
    setContributors(topContributors)
    setLoading(false)
  }

  async function handleCloneTemplate(templateId: string) {
    const result = await cloneTemplate(templateId)
    if (result.error) {
      toast({
        title: "Error",
        description: result.error,
        variant: "destructive",
      })
    } else {
      toast({
        title: "Success",
        description: "Template cloned successfully! Check your playbooks.",
      })
      loadData()
    }
  }

  return (
    <div className="container mx-auto px-4 py-6 md:px-6 md:py-8">
      {/* OS Command Strip */}
      <AcademyCommandStrip
        agentName={agentName}
        completedCount={completedContent.length}
        totalContent={library.length}
        contentUnavailable={academyContent === null}
        currentPoints={currentPoints}
        currentTier={currentTier}
        onGenerateLearningPath={handleGenerateLearningPath}
        generating={generatingPath}
      />

      {/* The ranking is a ROW under the hero (wave 159 round QZ, lane FQ6), not a right-hand column: at 1440 that column held one
          280 px card over ~1,200 px of blank space. The tabs below take the full width. */}
      <div className="mb-6">
        <EmbeddedLeaderboardWidget agentId={agentId} />
      </div>

      <div className="mb-6 relative">
        <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder="Search for SOPs, videos, templates..."
          className="pl-10"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      <div>
        {/* Main Content */}
        <div>
          <Tabs value={tab} onValueChange={setTab} className="space-y-4">
            {/* Wraps onto a second row below sm rather than cutting "My Path" and "AI Tutor" off a phone screen. */}
            <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-fit">
              <TabsTrigger value="learning">Learning Center</TabsTrigger>
              <TabsTrigger value="marketplace">Template Marketplace</TabsTrigger>
              <TabsTrigger value="community">Community</TabsTrigger>
              <TabsTrigger value="mypath" className="gap-1">
                <Route className="h-4 w-4" />
                My Path
              </TabsTrigger>
              <TabsTrigger value="tutor" className="gap-1">
                <Brain className="h-4 w-4" />
                AI Tutor
              </TabsTrigger>
            </TabsList>

        {/* Learning Center Tab */}
        <TabsContent value="learning" className="space-y-6">
          {/* Featured Section — real top-priority published module */}
          {featured && (
            <Card>
              <CardHeader>
                <CardTitle>Featured Module</CardTitle>
                <CardDescription>{tenant.name ? `${tenant.name}'s` : "Your brokerage's"} top learning pick</CardDescription>
              </CardHeader>
              <CardContent>
                <div className="flex flex-col gap-4 sm:flex-row sm:gap-6">
                  {/* The module's own cover, else a TITLED cover (title over the brand color, with the tenant's logo or initials) —
                      never a grey box with an icon (wave 159 round QZ, lane FQ6; the owner's "incomplete placeholder art"). */}
                  <FeaturedModuleCover
                    title={featured.title}
                    coverImageUrl={featured.coverImageUrl ?? null}
                    tenantName={tenant.name}
                    tenantLogoUrl={tenant.logoUrl}
                    brandColor={tenant.brandColor}
                  />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-semibold mb-2">{featured.title}</h3>
                    <p className="text-sm text-muted-foreground mb-4">
                      {featured.summary || "Open this module to start learning."}
                      {featured.estimatedMinutes ? ` • ~${featured.estimatedMinutes} min` : ""}
                      {featured.hasQuiz ? " • includes a knowledge check" : ""}
                    </p>
                    <Button onClick={() => router.push(`/academy/module/${featured.id}`)}>Start Learning</Button>
                  </div>
                </div>
              </CardContent>
            </Card>
          )}

          {/* Resource Categories */}
          <div className="grid md:grid-cols-3 gap-4">
            <CategoryCard
              icon={FileText}
              title="SOPs & Guides"
              count={library.filter((c) => c.type === "sop").length}
              state={academyCategoryState("sop", academyContent)}
              description="Step-by-step procedures"
              active={resourceType === "sop"}
              onSelect={() => setResourceType((t) => (t === "sop" ? null : "sop"))}
            />
            <CategoryCard
              icon={Play}
              title="Video Training"
              count={library.filter((c) => c.type === "loom_link").length}
              state={academyCategoryState("loom_link", academyContent)}
              description="Watch and learn"
              active={resourceType === "loom_link"}
              onSelect={() => setResourceType((t) => (t === "loom_link" ? null : "loom_link"))}
            />
            <CategoryCard
              icon={BookOpen}
              title="Scripts & Templates"
              count={library.filter((c) => c.type === "case_study").length}
              state={scriptsState}
              description="Ready-to-use content"
              active={resourceType === "case_study"}
              onSelect={() => (scriptsState === "elsewhere" ? setTab("marketplace") : setResourceType((t) => (t === "case_study" ? null : "case_study")))}
            />
          </div>

          {/* FOR YOUR CLIENTS (wave 159 round QZ, lane FQ6): the two things an agent hands a client sit together, below the
              learning, as quiet rows — the print-guide card used to sit first on the tab as a third competing call to action. */}
          {/* Wave 159 round QZ (lane QT): what an agent learns here, a client can be handed in print — the seller and buyer guides,
              booklets and worksheets in the Design Studio gallery (the link is built by lib/design-studio/gallery-link.ts
              designGalleryHref; test:wave159-qt reads it back through readDesignGalleryRequest). */}
          <div className="flex flex-col gap-3 rounded-xl border bg-muted/50 p-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary/10 rounded-lg shrink-0">
                <FileText className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="font-semibold">Print a guide for a client</p>
                <p className="text-sm text-muted-foreground">The seller guide, the buyer guide and the planning worksheets, in your brand kit, ready to edit and print.</p>
              </div>
            </div>
            <a href={designGalleryHref("learning")} className="shrink-0 text-sm font-medium underline underline-offset-4">Open the guides</a>
          </div>

          {/* Client education videos CTA — retitled (wave 159 QZ, lane FG): these are videos an agent SHARES with clients,
              not training, so the screen no longer says "Video Training — no videos" directly above "here are videos". */}
          <div
            className="flex flex-col gap-3 p-4 border rounded-xl bg-muted/50 hover:bg-muted transition-colors cursor-pointer sm:flex-row sm:items-center sm:justify-between"
            onClick={() => window.location.href = "/dashboard/videos/education"}
          >
            <div className="flex items-center gap-3">
              <div className="p-2 bg-primary/10 rounded-lg shrink-0">
                <Play className="h-5 w-5 text-primary" />
              </div>
              <div>
                <p className="font-semibold">Client education videos (to share)</p>
                <p className="text-sm text-muted-foreground">Ready-made buyer &amp; seller education videos with AI narration</p>
              </div>
            </div>
            <Button variant="outline" size="sm" className="w-full sm:w-auto" onClick={(e: React.MouseEvent) => { e.stopPropagation(); window.location.href = "/dashboard/videos/education" }}>
              Browse Videos
            </Button>
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <h3 className="text-lg font-semibold">Popular Resources</h3>
              {resourceType && (
                <button
                  type="button"
                  onClick={() => setResourceType(null)}
                  className="text-xs text-primary underline underline-offset-2 hover:no-underline"
                >
                  Showing {resourceType === "sop" ? "SOPs & Guides" : resourceType === "loom_link" ? "Video Training" : "Scripts & Templates"} · Show all
                </button>
              )}
            </div>
            {loading ? (
              <p className="text-muted-foreground">Loading...</p>
            ) : academyContent === null ? (
              <SurfaceState
                kind="error"
                title="We couldn't load the Academy's courses just now."
                detail="Nothing was changed. This is not an empty library — the courses could not be read."
                next={{ label: "Try again", href: "/academy" }}
              />
            ) : visibleResources.length === 0 ? (
              resourceType ? (
                <p className="text-muted-foreground">This course is being prepared — it appears here once a manager publishes it.</p>
              ) : searchQuery.trim() ? (
                <p className="text-muted-foreground">No resources match &ldquo;{searchQuery.trim()}&rdquo;. Try another word, or clear the search.</p>
              ) : (
                // THE EMPTY LIBRARY (wave 159 QZ, lane FG; owner ruling: a missing course is being prepared, never a dead
                // end). The courses come from the curriculum author (see CategoryCard in app/academy/components/os/academy-command-strip.tsx).
                <Card>
                  <CardContent className="flex flex-col gap-3 p-6 sm:flex-row sm:items-center sm:justify-between">
                    <p className="text-sm text-muted-foreground">
                      Your brokerage&apos;s courses are being prepared — the Academy builds a course for each activity you do.
                      Start with a learning path, or{" "}
                      <a href={designGalleryHref("learning")} className="font-medium underline underline-offset-4">print a client guide</a>{" "}
                      meanwhile.
                    </p>
                    <Button className="w-full shrink-0 sm:w-auto" onClick={handleGenerateLearningPath} disabled={generatingPath}>
                      <Route className="mr-2 h-4 w-4" />
                      {generatingPath ? "Generating…" : "Generate My Learning Path"}
                    </Button>
                  </CardContent>
                </Card>
              )
            ) : (
              visibleResources
                .slice(0, 10)
                .map((content) => (
                  <ResourceCard
                    key={content.id}
                    type={content.type}
                    title={content.title}
                    author={academyAuthorLine({ authorName: content.author_name, brokerageScoped: content.brokerage_scoped, tenantName: tenant.name })}
                    views={content.view_count}
                    estimatedMinutes={content.estimated_minutes}
                    contentId={content.id}
                    onOpen={() => router.push(`/academy/module/${content.id}`)}
                  />
                ))
            )}
          </div>
        </TabsContent>

        {/* Template Marketplace Tab */}
        <TabsContent value="marketplace" className="space-y-4">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h3 className="text-lg font-semibold">{showMineOnly ? "My Templates" : "Browse Templates"}</h3>
              <p className="text-sm text-muted-foreground">
                {showMineOnly ? "Templates you've authored" : "Clone and customize proven workflows"}
              </p>
            </div>
            <Button variant={showMineOnly ? "default" : "outline"} onClick={() => setShowMineOnly((v) => !v)}>
              <TrendingUp className="mr-2 h-4 w-4" />
              {showMineOnly ? "Browse All" : "My Templates"}
            </Button>
          </div>

          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
            {loading ? (
              <p className="text-muted-foreground col-span-full">Loading templates...</p>
            ) : templates === null ? (
              <div className="col-span-full">
                <SurfaceState
                  kind="error"
                  title="We couldn't load the Template Marketplace just now."
                  detail="Nothing was changed. This is not an empty marketplace — the templates could not be read."
                  next={{ label: "Try again", href: "/academy" }}
                />
              </div>
            ) : templates.length === 0 ? (
              <p className="text-muted-foreground col-span-full">
                {showMineOnly
                  ? "You haven't authored any templates yet. Clone a marketplace template or publish one to see it here."
                  : "No templates found"}
              </p>
            ) : (
              templates.map((template) => (
                <TemplateCard
                  key={template.id}
                  template={template}
                  author={academyAuthorLine({ authorName: template.creator_name, brokerageScoped: template.visibility === "brokerage_only", tenantName: tenant.name })}
                  onClone={() => handleCloneTemplate(template.id)}
                  onReview={() => {
                    setFeedbackTemplate({ id: template.id, name: template.name })
                    setFeedbackComment("")
                    setFeedbackRating(5)
                  }}
                  onViewFeedback={() => loadTemplateFeedback({ id: template.id, name: template.name })}
                />
              ))
            )}
          </div>
        </TabsContent>

        <TabsContent value="community" className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle>Top Contributors This Month</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {contributors.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">
                  No contributors yet — publish a learning module to appear here.
                </p>
              ) : (
                contributors
                  .slice(0, 5)
                  .map((contributor) => (
                    <ContributorCard
                      key={contributor.user_id}
                      name={contributor.full_name || "Anonymous"}
                      contributions={contributor.module_count || 0}
                      upvotes={contributor.total_views || 0}
                      avatar="/placeholder.svg?height=40&width=40"
                    />
                  ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Recent Feedback</CardTitle>
              <CardDescription>
                {feedbackFor
                  ? `Reviews of ${feedbackFor.name}`
                  : "Pick “Read reviews” on any marketplace template to see what other agents said about it."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {feedbackLoading ? (
                <p className="text-sm text-muted-foreground py-4 text-center">Loading reviews…</p>
              ) : !feedbackFor ? (
                <p className="text-sm text-muted-foreground py-4 text-center">
                  No template selected yet.
                </p>
              ) : feedbackRows.length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">
                  No reviews on {feedbackFor.name} yet — clone it and leave one to get the conversation started.
                </p>
              ) : (
                feedbackRows.map((f: any) => (
                  <div key={f.id} className="rounded-lg border p-3">
                    <div className="flex items-center gap-1 mb-1">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <Star
                          key={n}
                          className={
                            n <= (f.rating ?? 0)
                              ? "h-3 w-3 fill-yellow-500 text-yellow-700"
                              : "h-3 w-3 text-muted-foreground"
                          }
                        />
                      ))}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {f.created_at ? new Date(f.created_at).toLocaleDateString() : ""}
                      </span>
                    </div>
                    {/* template_feedback.user_id FKs auth.users, so the action
                        cannot embed a display name — the review is shown
                        unattributed rather than with an invented author. */}
                    <p className="text-sm">{f.comment || <span className="text-muted-foreground italic">Rating only</span>}</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* My Path Tab */}
        <TabsContent value="mypath" className="space-y-6">
          <div className="grid md:grid-cols-2 gap-6">
            <LearningPathPanel
              agentId={agentId}
              experienceLevel="intermediate"
              focusAreas={deriveFocusAreas(performanceData)}
            />
            <div className="space-y-6">
              <ReadinessRadar agentId={agentId} performanceData={performanceData} />
              <TrainingProgressPanel
                completedContent={completedContent}
                inProgressContent={inProgressContent}
                totalAvailable={library.length}
                development={development}
              />
            </div>
          </div>
        </TabsContent>

        {/* AI Tutor Tab */}
        <TabsContent value="tutor">
          <AiTutorPanel
            agentId={agentId}
            brokerageId={brokerageId}
            currentContext={
              performanceData
                ? `Agent readiness: ${performanceData.readiness_score ?? "unknown"}%. Areas needing improvement: ${
                    [...(performanceData.improvements ?? []), ...(performanceData.critical_gaps ?? [])].join("; ") || "none flagged"
                  }.`
                : undefined
            }
          />
        </TabsContent>
      </Tabs>
        </div>

      </div>

      {/* Template review composer — the write half of template_feedback. */}
      <Dialog open={!!feedbackTemplate} onOpenChange={(open) => !open && setFeedbackTemplate(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Review {feedbackTemplate?.name}</DialogTitle>
            <DialogDescription>
              Marketplace templates are shared across brokerages, so your review is visible to every
              signed-in agent browsing this template.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex items-center gap-1">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  aria-label={`${n} star${n === 1 ? "" : "s"}`}
                  onClick={() => setFeedbackRating(n)}
                  className="p-1"
                >
                  <Star
                    className={
                      n <= feedbackRating
                        ? "h-5 w-5 fill-yellow-500 text-yellow-700"
                        : "h-5 w-5 text-muted-foreground"
                    }
                  />
                </button>
              ))}
            </div>
            <Textarea
              rows={4}
              placeholder="What worked, what you changed, who it suits…"
              value={feedbackComment}
              onChange={(e) => setFeedbackComment(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setFeedbackTemplate(null)} disabled={feedbackSaving}>
              Cancel
            </Button>
            <Button onClick={handleSubmitFeedback} disabled={feedbackSaving}>
              {feedbackSaving ? "Posting…" : "Post review"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

// TOMBSTONE (wave 159 · round QZ · lane FG): the local CategoryCard moved, unchanged in behavior except its count line, to
// app/academy/components/os/academy-command-strip.tsx (CategoryCard + categoryCountLabel) — imported above.

// Component: Resource Card — opens the in-app module reader (records the view server-side)
function ResourceCard({ type, title, author, views, estimatedMinutes, onOpen }: any) {
  const icons: any = {
    video: Play,
    loom_link: Play,
    sop: FileText,
    case_study: BookOpen,
    playbook_breakdown: BookOpen,
    article: BookOpen,
  }
  const Icon = icons[type] || FileText

  // QZ FQ6: the title WRAPS (it is the content — at 390 all five were cut to "Running a listing appoi…"); the meta is ONE line of
  // text ("Larkhaven Realty Group · Guide · 14 min · 40 views") instead of three flex columns that broke into ragged pairs;
  // the card carries no dead padding (Card's own py-6 around the p-4 content); "Open" is a secondary action beside the title.
  const meta = [author, academyResourceTypeWord(type), estimatedMinutes ? `${estimatedMinutes} min` : null, views ? `${views.toLocaleString()} views` : null]
    .filter(Boolean)
    .join(" · ")
  return (
    <Card className="gap-0 py-0">
      <CardContent className="p-4">
        <div className="flex items-start gap-3 sm:items-center sm:gap-4">
          <div className="shrink-0 p-2.5 bg-muted rounded-lg">
            <Icon className="h-5 w-5" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="font-medium leading-snug">{title}</h4>
            <p className="text-sm text-muted-foreground mt-1">{meta}</p>
          </div>
          <Button size="sm" variant="outline" className="shrink-0" onClick={onOpen}>
            Open
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

// Component: Template Card
function TemplateCard({ template, author, onClone, onReview, onViewFeedback }: any) {
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle className="text-lg">{template.name}</CardTitle>
        <CardDescription>{template.description}</CardDescription>
      </CardHeader>
      <CardContent className="flex-1">
        <div className="flex items-center gap-2 mb-3">
          <Avatar className="h-6 w-6">
            <AvatarFallback>{String(author ?? "").charAt(0) || "?"}</AvatarFallback>
          </Avatar>
          {/* who it comes from (academyAuthorLine), never "System" — QZ FQ6 */}
          <span className="text-sm text-muted-foreground">{author}</span>
        </div>
        <div className="flex flex-wrap gap-1 mb-3">
          {template.tags?.slice(0, 3).map((tag: string) => (
            <Badge key={tag} variant="secondary" className="text-xs">
              {tag}
            </Badge>
          ))}
        </div>
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">{template.clone_count || 0} uses</span>
          <div className="flex items-center gap-1">
            <Star className="h-3 w-3 fill-yellow-500 text-yellow-700" />
            <span>{template.average_rating?.toFixed(1) || "N/A"}</span>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2">
          <Button size="sm" variant="outline" className="text-xs h-7" onClick={onReview}>
            <Star className="mr-1 h-3 w-3" />
            Review
          </Button>
          <Button size="sm" variant="ghost" className="text-xs h-7" onClick={onViewFeedback}>
            <ThumbsUp className="mr-1 h-3 w-3" />
            Read reviews
          </Button>
        </div>
      </CardContent>
      <CardFooter className="flex items-center justify-between">
        <span className="font-bold text-lg">{template.price || "Free"}</span>
        <Button size="sm" onClick={onClone}>
          <Copy className="mr-2 h-3 w-3" />
          Clone Template
        </Button>
      </CardFooter>
    </Card>
  )
}

// Component: Contributor Card
function ContributorCard({ name, contributions, upvotes, avatar }: any) {
  return (
    <div className="flex items-center justify-between p-3 border rounded-lg">
      <div className="flex items-center gap-3">
        <Avatar>
          <AvatarImage src={avatar || "/placeholder.svg"} />
          <AvatarFallback>{name[0]}</AvatarFallback>
        </Avatar>
        <div>
          <p className="font-medium">{name}</p>
          <p className="text-sm text-muted-foreground">{contributions} contributions</p>
        </div>
      </div>
      <div className="flex items-center gap-1">
        <ThumbsUp className="h-4 w-4" />
        <span className="font-medium">{upvotes}</span>
      </div>
    </div>
  )
}

