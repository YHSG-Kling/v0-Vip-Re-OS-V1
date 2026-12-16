"use client"

import type { ComponentType } from "react"
import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { GraduationCap, Sparkles, Loader2, Trophy } from "lucide-react"
import { isAuthoredAcademyType } from "@/lib/education/delivery-format"

interface AcademyCommandStripProps {
  agentName: string
  completedCount: number
  totalContent: number
  currentPoints?: number
  currentTier?: string
  onGenerateLearningPath: () => void
  generating: boolean
  /** The course library could not be READ (getAcademyContent answered null) — said, never "No courses assigned yet". */
  contentUnavailable?: boolean
}

export function AcademyCommandStrip({
  agentName,
  completedCount,
  totalContent,
  currentPoints,
  currentTier,
  onGenerateLearningPath,
  generating,
  contentUnavailable = false,
}: AcademyCommandStripProps) {
  const progressPercent = totalContent > 0 ? Math.round((completedCount / totalContent) * 100) : 0
  // Nothing assigned is not "0% — behind" (wave 159 QZ, lane FG): with no course in the library the bar is replaced by a
  // plain statement, never a 0% bar over "0/0".
  const nothingAssigned = !contentUnavailable && !(totalContent > 0)

  return (
    <div className="rounded-lg bg-gradient-to-r from-emerald-700 to-teal-800 text-white p-6 mb-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-white/20">
            <GraduationCap className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold">Academy & Training Center</h1>
            <p className="text-emerald-100 text-sm">
              Welcome back, {agentName}.{nothingAssigned || contentUnavailable ? "" : ` ${completedCount}/${totalContent} resources completed.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {currentPoints !== undefined && (
            <div className="flex items-center gap-2">
              <Trophy className="h-5 w-5 shrink-0 text-amber-300" />
              <span className="font-semibold whitespace-nowrap">{currentPoints.toLocaleString()} pts</span>
              {currentTier && (
                <Badge variant="secondary" className="bg-white/20 text-white border-0">
                  {currentTier}
                </Badge>
              )}
            </div>
          )}

          <Button
            onClick={onGenerateLearningPath}
            disabled={generating}
            className="w-full bg-white text-emerald-800 hover:bg-emerald-50 sm:w-auto"
          >
            {generating ? (
              <>
                <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                Generating...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4 mr-2" />
                Generate My Learning Path
              </>
            )}
          </Button>
        </div>
      </div>

      {/* Progress bar — only when there is something to make progress on. A library that could not be READ is said (wave 159
          round QZ, lane FP2 — review C P2-1): never "No courses assigned yet", never a 0% bar. */}
      {contentUnavailable ? (
        <p className="mt-4 text-sm text-emerald-100" role="status">We couldn&apos;t load your courses just now. Nothing was changed — reload the page to try again.</p>
      ) : nothingAssigned ? (
        <p className="mt-4 text-sm text-emerald-100">No courses assigned yet — your brokerage&apos;s courses are being prepared.</p>
      ) : (
        <div className="mt-4">
          <div className="flex items-center justify-between text-sm mb-1">
            <span className="text-emerald-100">Learning Progress</span>
            <span className="font-medium">{progressPercent}%</span>
          </div>
          <div className="h-2 bg-white/20 rounded-full overflow-hidden">
            <div
              className="h-full bg-white rounded-full transition-all duration-500"
              style={{ width: `${progressPercent}%` }}
            />
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * A RESOURCE CATEGORY ON THE ACADEMY'S LEARNING CENTER — the row of cards right under this strip, moved here from
 * app/academy/page.tsx (wave 159 · round QZ · lane FG) so the count line can be driven and judged on its own
 * (scripts/wave159-fg-guard.ts). It lives beside the strip rather than in a module of its own: the app's first-party
 * module union sits at its cap (scripts/wave159-qb-guard.ts QB-CAP).
 *
 * OWNER RULING: when there is no course for an activity, the arbiter creates it with the managers' help. That path exists:
 * the education-delivery cron's curriculum author (lib/education/curriculum-author.ts, the recruiting manager) mines the
 * brokerage's own work for proven gaps and authors each course as a gated draft on learning_modules for a manager to
 * publish. So a category with nothing published yet is "Course being prepared" — never "0 resources", which read as a
 * dead end on the data tenant.
 */
export function categoryCountLabel(count: number | null | undefined): string {
  const n = typeof count === "number" && Number.isFinite(count) ? count : 0
  if (n <= 0) return "Course being prepared"
  return `${n} ${n === 1 ? "resource" : "resources"}`
}

/**
 * WHAT A CATEGORY CARD MAY SAY (wave 159 round QZ, lane FP2 — review C P2-1). "Course being prepared" is the owner ruling for an
 * authored category with nothing published yet, and it is only true when (a) the library was READ and (b) a writer can produce
 * that kind of course (lib/education/delivery-format.ts isAuthoredAcademyType — derived from the writers' own channel rule):
 *   "unread"    — getAcademyContent answered null (a refused read): the card says it could not load;
 *   "elsewhere" — nothing of this kind is published and no Academy writer produces it ("case_study" → Scripts & Templates): the
 *                 card points to where scripts and templates live (the Template Marketplace) instead of promising a course;
 *   "counted"   — everything else: the count, or "Course being prepared" for an authored kind with none yet.
 */
export type AcademyCategoryState = "counted" | "unread" | "elsewhere"
export function academyCategoryState(type: string, content: ReadonlyArray<{ type?: string | null }> | null | undefined): AcademyCategoryState {
  if (!content) return "unread"
  if (content.some((c) => c.type === type)) return "counted"
  return isAuthoredAcademyType(type) ? "counted" : "elsewhere"
}

export function CategoryCard({
  icon: Icon,
  title,
  count,
  description,
  active,
  onSelect,
  state = "counted",
}: {
  icon: ComponentType<{ className?: string }>
  title: string
  count: number
  description: string
  active?: boolean
  onSelect?: () => void
  /** academyCategoryState — omitted, the card counts (the pre-existing behavior). */
  state?: AcademyCategoryState
}) {
  const preparing = state === "counted" && !(count > 0)
  const label = state === "unread" ? "Could not load" : state === "elsewhere" ? "In the Template Marketplace" : categoryCountLabel(count)
  const detail = state === "unread"
    ? "The Academy's courses could not be read just now. Nothing was changed — reload the page to try again."
    : state === "elsewhere"
      ? "Scripts and templates are cloned from the Template Marketplace, not built as Academy courses — open it to browse them."
      : preparing ? "The Academy builds this course from your brokerage's own work; it appears here once a manager publishes it." : description
  return (
    <Card
      role="button"
      tabIndex={0}
      aria-pressed={!!active}
      onClick={onSelect}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect?.() } }}
      className={`cursor-pointer hover:shadow-md transition-shadow outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-primary ring-1 ring-primary" : ""}`}
    >
      <CardContent className="pt-6">
        <div className="flex items-center gap-3 mb-3">
          <div className="p-2 bg-primary/10 rounded-lg">
            <Icon className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h3 className="font-semibold">{title}</h3>
            <p className={`text-sm ${preparing || state === "unread" ? "text-amber-700" : "text-muted-foreground"}`}>{label}</p>
          </div>
        </div>
        <p className="text-sm text-muted-foreground">{detail}</p>
      </CardContent>
    </Card>
  )
}
