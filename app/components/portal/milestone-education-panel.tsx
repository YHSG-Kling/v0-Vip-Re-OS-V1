/**
 * <MilestoneEducationPanel> — customer-side education surface.
 *
 * Server component. Mounts on portal home variants and renders the
 * milestone-gated lessons authored in learning_modules.
 *
 *   * UNLOCKED  — visible now, top of the panel, "Start" buttons
 *   * UPCOMING  — gated by the contact's NEXT milestone (preview with
 *                 a lock icon + "Unlocks at X" copy)
 *   * (locked    — silenced; not shown to keep the panel tight)
 *
 * Hides on empty (no unlocked AND no upcoming).
 *
 * Composes with: Sprint 5 portal_event_stream (milestones fire lessons),
 *                Sprint 7 learning_modules + assignments (the surfaced lessons),
 *                migration 1049 gating columns.
 */

import { createClient } from "@/lib/supabase/server"
import { resolveMilestoneGatedFeed } from "@/lib/learning-router/milestone-gated-modules"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Lock, GraduationCap, CheckCircle2, BookOpen } from "lucide-react"
import Link from "next/link"
import { resolvePortalExperience, type PortalExperience } from "@/lib/portal/persona-config"

interface Props {
  contactId: string
  /** Tighter mode for embedding inside another card. */
  compact?:  boolean
  /**
   * WAVE 159 (lane 159K3 — OC-19): the kernel layout this home draws (resolvePortalLayouts). With it the panel leads with the
   * contact's own guide — their journey (from their ONE contact type) and their situation (their kernel persona) — in plain
   * words. Without it the panel is the milestone lessons only, as before.
   */
  view?: "buyer" | "seller" | "lifetime"
}

/**
 * WAVE 159 (lane 159K3 — owner OC-19, "the contact portals layout and education is by the kernel personas"). PURE, props only:
 * what THIS person's situation needs and the words they will hear, explained. It reads nothing and links nowhere private —
 * a persona shapes the words, never what records the person may open (lib/portal/persona-config.ts resolvePortalExperience).
 */
export function PortalPersonaGuide({ experience, compact, idSuffix }: { experience: PortalExperience; compact?: boolean; idSuffix?: string }) {
  const headingId = `portal-guide-${experience.contactType}${idSuffix ? `-${idSuffix}` : ""}`
  return (
    <section aria-labelledby={headingId} className="rounded-xl border bg-card p-4 sm:p-5" data-portal-type={experience.contactType} data-portal-persona={experience.persona ?? "none"}>
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen className="h-4 w-4 text-primary" aria-hidden="true" />
        <h2 id={headingId} className={compact ? "text-sm font-semibold" : "text-base font-semibold"}>{experience.title}</h2>
        {experience.personaLabel && <Badge variant="secondary" className="text-xs">{experience.personaLabel}</Badge>}
      </div>
      <p className="mt-1 text-sm text-muted-foreground">{experience.intro}</p>
      {experience.needs.length > 0 && (
        <div className="mt-3">
          <h3 className="text-sm font-medium">What we will focus on for you</h3>
          <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">
            {experience.needs.map((n) => <li key={n}>{n}</li>)}
          </ul>
        </div>
      )}
      {/* WAVE 159 round QZ (lane FE, measured on the running app): the glossary was open by default, so on the seller home it
          was the first thing on the page and pushed the listing's own status ~1,100 px down. It is folded behind "Words you
          will hear" — one tap opens it, and the terms are still in the page (a <details> keeps its content in the markup). */}
      {experience.terms.length > 0 && (
        <details className="group mt-3" data-portal-glossary="">
          <summary className="cursor-pointer list-none text-sm font-medium text-primary underline-offset-2 hover:underline [&::-webkit-details-marker]:hidden">
            <h3 className="inline text-sm font-medium">Words you will hear, in plain English</h3>
            <span className="ml-1 text-xs text-muted-foreground group-open:hidden">— show {experience.terms.length} terms</span>
            <span className="ml-1 hidden text-xs text-muted-foreground group-open:inline">— hide</span>
          </summary>
          <dl className="mt-1 grid gap-2 sm:grid-cols-2">
            {experience.terms.map((t) => (
              <div key={t.term} className="rounded-md border bg-muted/30 p-2.5">
                <dt className="text-sm font-medium">{t.term}</dt>
                <dd className="mt-0.5 text-sm text-muted-foreground">{t.plain}</dd>
              </div>
            ))}
          </dl>
        </details>
      )}
      <p className="mt-3 text-xs text-muted-foreground">Have a question this does not answer? Ask in Messages — your agent sees it.</p>
    </section>
  )
}

/** The contact's ONE type and kernel persona, read with the caller's own session (RLS). Education is not a gate: a refused read
 *  falls back to the journey of the layout the kernel already chose, with no persona — never a wider answer. */
async function portalExperienceFor(supabase: Awaited<ReturnType<typeof createClient>>, contactId: string, view: "buyer" | "seller" | "lifetime"): Promise<PortalExperience> {
  const { data, error } = await supabase.from("contacts").select("contact_type, contact_persona").eq("id", contactId).maybeSingle()
  if (error) console.error("[portal-guide] contact read refused", error.message)
  const row = (error ? null : data) as { contact_type?: string | null; contact_persona?: string | null } | null
  return resolvePortalExperience({ contactType: row?.contact_type ?? null, persona: row?.contact_persona ?? null, view })
}

const MILESTONE_LABELS: Record<string, string> = {
  offer_submitted:                "Offer Submitted",
  offer_accepted:                 "Offer Accepted",
  earnest_money_due:              "Earnest Money Due",
  inspection_scheduled:           "Inspection Scheduled",
  inspection_deadline:            "Inspection Deadline",
  inspection_completed:           "Inspection Completed",
  appraisal_ordered:              "Appraisal Ordered",
  appraisal_deadline:             "Appraisal Deadline",
  appraisal_completed:            "Appraisal Completed",
  financing_deadline:             "Financing Deadline",
  loan_approved:                  "Loan Approved",
  clear_to_close_received:        "Clear to Close",
  final_walkthrough_scheduled:    "Final Walkthrough",
  closing_scheduled:              "Closing Scheduled",
  closing_date:                   "Closing Day",
  closed:                         "Closed",
  listing_live:                   "Listing Live",
  first_showing:                  "First Showing",
  offer_received:                 "Offer Received",
  under_contract:                 "Under Contract",
  inspection_period:              "Inspection Period",
  appraisal:                      "Appraisal",
  closing_prep:                   "Closing Prep",
}

function milestoneLabel(key: string): string {
  return MILESTONE_LABELS[key] ?? key.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase())
}

export async function MilestoneEducationPanel({ contactId, compact, view }: Props) {
  const supabase = await createClient()
  const feed     = await resolveMilestoneGatedFeed(supabase, contactId)
  const guide    = view ? <PortalPersonaGuide experience={await portalExperienceFor(supabase, contactId, view)} compact={compact} idSuffix={view} /> : null

  // Hide the lessons if nothing to show (the guide still leads)
  if (feed.unlocked.length === 0 && feed.upcoming.length === 0) return guide

  return (
    <>
    {guide}
    <Card>
      <CardHeader className={compact ? "pb-2" : "pb-3"}>
        <CardTitle className={`flex items-center gap-2 ${compact ? "text-sm" : "text-base"}`}>
          <GraduationCap className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
          Your education
          {feed.currentMilestone && (
            <Badge variant="outline" className="ml-auto text-xs">
              {milestoneLabel(feed.currentMilestone)}
            </Badge>
          )}
        </CardTitle>
      </CardHeader>
      <CardContent className={`flex flex-col gap-3 ${compact ? "text-sm" : ""}`}>
        {/* Unlocked: lessons the customer can take now */}
        {feed.unlocked.slice(0, 4).map(m => (
          <Link
            key={m.id}
            href={`/portal/lesson/${m.id}`}
            className="rounded-md border p-3 hover:bg-muted/40 transition-colors flex items-start gap-3"
          >
            {m.isCompleted
              ? <CheckCircle2 className="h-4 w-4 text-emerald-600 mt-0.5 flex-shrink-0" />
              : <GraduationCap className="h-4 w-4 text-blue-500 mt-0.5 flex-shrink-0" />}
            <div className="min-w-0 flex-1">
              <div className={`font-medium ${m.isCompleted ? "text-muted-foreground line-through" : ""}`}>
                {m.title}
              </div>
              {m.summary && (
                <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">{m.summary}</p>
              )}
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {m.milestoneKey && (
                  <Badge variant="secondary" className="text-xs">
                    {milestoneLabel(m.milestoneKey)}
                  </Badge>
                )}
                {m.estimatedMinutes && m.estimatedMinutes > 0 && (
                  <Badge variant="outline" className="text-xs">{m.estimatedMinutes} min</Badge>
                )}
                {m.isCompleted && (
                  <Badge variant="outline" className="text-xs text-emerald-700">Completed</Badge>
                )}
              </div>
            </div>
          </Link>
        ))}

        {/* Upcoming: locked previews so customer sees what's next */}
        {feed.upcoming.slice(0, 2).map(m => (
          <div
            key={m.id}
            className="rounded-md border border-dashed bg-muted/30 p-3 flex items-start gap-3"
          >
            <Lock className="h-4 w-4 text-muted-foreground mt-0.5 flex-shrink-0" />
            <div className="min-w-0 flex-1">
              <div className="font-medium text-muted-foreground">{m.title}</div>
              {m.lockReason && (
                <p className="text-xs text-muted-foreground mt-0.5">{m.lockReason}</p>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
    </>
  )
}
