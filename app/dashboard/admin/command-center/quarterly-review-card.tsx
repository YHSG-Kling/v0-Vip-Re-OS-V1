/**
 * QUARTERLY BUSINESS REVIEW card (tenant concierge #32) + the ADOPTION
 * PULSE (#23/#31) — one calm principal-facing read on the Command Center:
 * outcomes, the trust the team earned, what's unused, next moves, and
 * (multi-agent accounts) who needs a hand this week with the coachable
 * reasons. Server component; every number is a real trailing-90d count.
 */

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { CalendarRange, HandHeart } from "lucide-react"
import type { QuarterlyReview } from "@/lib/intelligence/quarterly-review"
import type { PulseEntry } from "@/lib/intelligence/adoption-pulse"

/** PLAIN WORDS FOR THE REVIEW'S INTERNAL TERMS (wave 159 round QZ pass 9, lane WC — the review, owner: "cadence engine", "unused
 *  rail", "adoption pulse"). The review's lines are composed in lib/intelligence/quarterly-review.ts and quarterly-review-loader.ts
 *  (another lane's — CROSS-LANE in the report); here, where they are shown, a line the map knows reads in plain words and says the
 *  same fact: the social line is the loader's `social_media_accounts` read (no active account → nothing posts on a schedule); the
 *  next move is the first item of the "Not in use yet" list. A line the map does not know is shown as written. */
const PLAIN_REVIEW_LINE: Readonly<Record<string, string>> = {
  "Social publishing isn't connected — the cadence engine is idle.": "Social posting is off — no social account is connected, so nothing posts on a schedule.",
  "Turn on one unused rail this month — the first one on the list is the highest-leverage.": "Turn on one unused feature this month — start with the first one under Not in use yet; it has the most effect.",
}
const plainReviewLine = (line: string): string => PLAIN_REVIEW_LINE[line] ?? line

export function QuarterlyReviewCard({ review, pulse }: { review: QuarterlyReview; pulse: PulseEntry[] }) {
  // BODY-SIZED (wave 159 round QZ pass 9i, lane WK — the review, owner: the quarter review's text was 12px): the lines are 14px,
  // the section labels the page's caption token and the badge its own 12px (no 10px override), the title a step above the lines. The words are unchanged.
  const section = (label: string, lines: string[]) =>
    lines.length > 0 ? (
      <div>
        <p className="text-caption font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <ul className="mt-1 space-y-1 text-sm">
          {lines.map((l, i) => <li key={i}>{plainReviewLine(l)}</li>)}
        </ul>
      </div>
    ) : null

  return (
    <Card>
      <CardHeader className="pb-2">
        <CardTitle className="text-base flex flex-wrap items-center gap-2">
          <CalendarRange className="h-4 w-4 text-emerald-700" /> {review.headline}
          <Badge className="bg-emerald-100 text-emerald-800">quarterly review</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 md:grid-cols-2">
        {/* NOTHING TO REVIEW YET (wave 159 round QZ pass 9f, lane WH — the review, an empty tenant: "The standard held" and "The
            morning briefing went unread" where nothing had run). The composer marks a quarter of zeros `quiet`
            (lib/intelligence/quarterly-review.ts composeQuarterlyReview) and writes neither line; here its zero outcomes and
            trust read as ONE line that says so. What is not in use yet and the next move stay — both are true on day one. */}
        {review.quiet ? (
          <p className="md:col-span-2 text-sm text-foreground" data-quarter-quiet="">
            <span className="font-semibold">Nothing to review yet.</span>{" "}
            <span className="text-muted-foreground">This quarter recorded no closings, deals in flight, new contacts or decisions on AI-prepared work.</span>
          </p>
        ) : (
          <>
            {section("Outcomes", review.outcomes)}
            {section("Trust earned", review.trust)}
          </>
        )}
        {section("Teamwork", review.teamwork ?? [])}
        {section("Not in use yet", review.gaps)}
        {section("Next moves", review.nextMoves)}
        {pulse.length === 0 && <p className="md:col-span-2 text-sm text-muted-foreground">Nothing flagged this week — no one on the team shows a stall in their recent activity.</p>}
        {pulse.length > 0 && (
          <div className="md:col-span-2 rounded-md border bg-amber-50/50 p-2">
            <p className="text-caption font-medium uppercase tracking-wide text-amber-900 flex items-center gap-1">
              <HandHeart className="h-3 w-3" /> Who needs a hand this week
            </p>
            <AgentPulseLines pulse={pulse} className="mt-1 space-y-1 text-sm" />
          </div>
        )}
      </CardContent>
    </Card>
  )
}

/** PURE — the pulse said as FINDINGS: agents whose reasons read word for word the same are one line ("Jordan Reyes and Bianca
 *  Ortega — each: 1 overdue task; …"), so five identical sentences never read as a template (wave 159 round QZ, lane FR-A — the
 *  review, owner: "Who needs a hand this week lists five agents with the same line, word for word"). Order: the pulse's own
 *  ranking (the first agent of each group decides where the group sits). */
function groupPulse(pulse: readonly PulseEntry[]): Array<{ key: string; names: string[]; reasons: string[] }> {
  const groups = new Map<string, { key: string; names: string[]; reasons: string[] }>()
  for (const p of pulse) {
    const k = p.reasons.join("; ")
    const g = groups.get(k)
    if (g) g.names.push(p.name)
    else groups.set(k, { key: p.agentId, names: [p.name], reasons: p.reasons })
  }
  return [...groups.values()]
}

const nameList = (names: readonly string[]) => (names.length <= 1 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`)

/** The pulse lines — shared by the quarterly review and the Command Center's "Your agents" card (one rendering, one grouping). */
function AgentPulseLines({ pulse, className }: { pulse: readonly PulseEntry[]; className?: string }) {
  return (
    <ul className={className}>
      {groupPulse(pulse).map((g) => (
        <li key={g.key}>
          <span className="font-medium">{nameList(g.names)}</span> — {g.names.length > 1 ? "each: " : ""}{g.reasons.join("; ")}
        </li>
      ))}
    </ul>
  )
}

/** THE TEAM DOOR'S ONE LABEL (wave 159 round QZ pass 7, lane UH — the review, team lead: the same page linked the team as "See
 *  your agents" in the hero and "Open your team" on this card). The card's link and the hero's secondary link to the same page
 *  read this, so one destination has one name. */
export function teamDoorLabel(unit: "team" | "office"): string {
  return unit === "team" ? "Open your team" : "Open your agents"
}

/**
 * YOUR AGENTS (wave 159 round QZ, lane FR-A — the review, team lead: "the board says Nothing needs you, but the owner's quarterly
 * review lists Jordan Reyes and Bianca Ortega, the only two agents on this team … the team lead's own board shows nothing about
 * the team's agents"). The adoption pulse (lib/intelligence/quarterly-review-loader.ts loadAdoptionPulse) for the agents of the
 * viewer's OWN team or office — the page picks them from the SESSION's list scope — with the next step from the viewer's own
 * menu. A refused read is said, never "no one".
 */
export function YourAgentsCard({ pulse, refused, unit, coachHref, teamHref }: {
  pulse: readonly PulseEntry[]
  refused: boolean
  unit: "team" | "office"
  coachHref: string | null
  teamHref: string | null
}) {
  const link = "inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
  // "on your team", "in your office" (wave 159 round QZ, lane SA — the review, office broker at 390: "Who on your office").
  const where = unit === "team" ? "on your team" : "in your office"
  return (
    <section id="your-agents" aria-labelledby="your-agents-heading" className="rounded-3xl border border-border bg-card p-5 shadow-panel">
      <h2 id="your-agents-heading" className="font-display text-feature font-normal text-vip-ink">Your agents</h2>
      <p className="mt-1 text-sm text-muted-foreground">Who {where} may need a hand this week, and why — from their tasks, contacts, logged activity and morning briefing.</p>
      {refused ? (
        <p role="status" className="mt-3 text-sm text-destructive">Your agents&apos; activity could not be read right now, so no one is shown as fine.</p>
      ) : pulse.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No one {where} shows a stall this week.</p>
      ) : (
        <AgentPulseLines pulse={pulse} className="mt-3 space-y-2 text-sm text-foreground" />
      )}
      {(coachHref || teamHref) && !refused && pulse.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1">
          {coachHref ? <a href={coachHref} className={link}>Plan a coaching session</a> : null}
          {teamHref ? <a href={teamHref} className={link}>{teamDoorLabel(unit)}</a> : null}
        </div>
      ) : null}
    </section>
  )
}
