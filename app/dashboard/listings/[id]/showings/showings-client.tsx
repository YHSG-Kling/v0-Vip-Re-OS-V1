"use client"

import { useEffect, useState, useTransition, type ReactNode } from "react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { AlertCircle, RefreshCw, CalendarCheck, BarChart2, Plus, Loader2, Eye, CheckCircle2 } from "lucide-react"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog"
import ShowingRequestsPanel from "@/app/components/dashboard/listings/showings/showing-requests-panel"
import ConfirmedShowingsList, { ShowingContactPicker, firstShowingNeedingFeedback, type ShowingContact } from "@/app/components/dashboard/listings/showings/confirmed-showings-list"
import FeedbackSummaryPanel from "@/app/components/dashboard/listings/showings/feedback-summary-panel"
import Link from "next/link" // for ShowingIntelligenceCard, defined below (ShowingTimeBanner is defined below too — wave 159 QZ lane FK)
import { syncShowingTimeShowings } from "@/app/actions/seller-showings"
import { createShowing } from "@/app/actions/showings"
import { getContacts } from "@/app/actions/contacts"
import { toast } from "sonner"
import { AI_OFF_SUPPORT_HREF, aiOffNotice } from "@/lib/ai/ai-error" // the ONE AI-off sentence and help route (CLAUDE.md §6)

interface Props {
  listing: {
    id: string
    address: string
    city: string | null
    state: string | null
    agent_id: string | null
    lifecycle_stage: string
    showing_instructions: string | null
  }
  brokerageId: string
  agentUserId: string
  mode: { mode: "showingtime" | "manual"; credentialId?: string }
  initialRequests: any[]
  initialShowings: any[]
  analytics: any
  feedbackCards: any[]
  /** The page's AI cards (showing intelligence, seller sentiment), rendered below the title inside this padded layout. */
  intelligence?: ReactNode
  /** The "showing intelligence is off" line, when AI is not set up — folded into the setup note below the work. */
  setupNote?: ReactNode
}

export default function ShowingsClient({
  listing,
  brokerageId,
  agentUserId,
  mode,
  initialRequests,
  initialShowings,
  analytics,
  feedbackCards,
  intelligence,
  setupNote,
}: Props) {
  const [requests, setRequests] = useState(initialRequests)
  const [showings, setShowings] = useState(initialShowings)
  const [isSyncing, startSync] = useTransition()
  const [scheduleOpen, setScheduleOpen] = useState(false)
  const [contact, setContact] = useState<ShowingContact | null>(null)
  const [contactQuery, setContactQuery] = useState("")
  const [contacts, setContacts] = useState<ShowingContact[] | null>(null)
  const [contactsError, setContactsError] = useState<string | null>(null)
  const [scheduleDate, setScheduleDate] = useState("")
  const [scheduleTime, setScheduleTime] = useState("")
  const [isScheduling, startSchedule] = useTransition()

  const [feedbackRequested, setFeedbackRequested] = useState<ReadonlySet<string>>(new Set())

  const fullAddress = [listing.address, listing.city, listing.state].filter(Boolean).join(", ")

  // The contact list, read while the dialog is open (searched on the server, so it is not capped to the first page).
  useEffect(() => {
    if (!scheduleOpen) return
    let stale = false
    const refused = (m?: string) => { if (!stale) { setContactsError(m || "please try again."); setContacts([]) } }
    const timer = setTimeout(() => {
      getContacts({ search: contactQuery, limit: 25 })
        .then(res => {
          if (stale) return
          if (!res.success) return refused(res.error)
          setContactsError(null)
          setContacts(res.contacts as ShowingContact[])
        })
        .catch(e => refused(e instanceof Error ? e.message : undefined))
    }, 250)
    return () => { stale = true; clearTimeout(timer) }
  }, [scheduleOpen, contactQuery])

  function handleScheduleShowing() {
    if (!contact || !scheduleDate || !scheduleTime) {
      toast.error("Please fill in all fields")
      return
    }
    startSchedule(async () => {
      const result = await createShowing({
        contactId: contact.id,
        propertyId: listing.id,
        propertyAddress: fullAddress,
        scheduledDate: scheduleDate,
        scheduledTime: scheduleTime,
        agentId: agentUserId,
      })
      if (result.success) {
        toast.success("Showing scheduled")
        setScheduleOpen(false)
        setContact(null)
        setContactQuery("")
        setScheduleDate("")
        setScheduleTime("")
      } else {
        toast.error(result.error ?? "Failed to schedule showing")
      }
    })
  }

  function handleSync() {
    if (!mode.credentialId) return
    startSync(async () => {
      await syncShowingTimeShowings({
        listingId: listing.id,
        brokerageId,
        credentialId: mode.credentialId!,
      })
      // Page will revalidate via revalidatePath in server action
    })
  }

  // Pending requests — manual mode only. They LEAD when some are waiting on the agent; with none, the card follows the showings list
  // (round QZ pass 6, lane TB: the empty card sat between the header and the one showing). Rendered in one place or the other,
  // so reading order and visual order agree.
  const requestsWaiting = requests.length > 0
  // ONE primary action, the one the state calls for (pass 12, lane AD): approve a waiting request; else collect feedback on the
  // completed showing that lacks it; else schedule a showing.
  const primaryFeedbackId = requestsWaiting && mode.mode === "manual" ? null : firstShowingNeedingFeedback(showings, feedbackRequested)
  const scheduleIsPrimary = !(requestsWaiting && mode.mode === "manual") && primaryFeedbackId === null
  // gap-0: the header's own pb-3 is the gap (the primitive's gap-6 left ~200 px of card around one empty line).
  const requestsCard = mode.mode === "manual" ? (
          <Card className="gap-0" data-pending-requests={requestsWaiting ? "waiting" : "none"}>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <CalendarCheck className="h-4 w-4" />
                Pending Requests
                {requests.length > 0 && (
                  <Badge variant="destructive" className="ml-1 text-xs">
                    {requests.length}
                  </Badge>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <ShowingRequestsPanel
                requests={requests}
                listing={listing}
                brokerageId={brokerageId}
                agentUserId={agentUserId}
                onUpdate={setRequests}
              />
            </CardContent>
          </Card>
  ) : null

  return (
    <div className="flex flex-col gap-6 p-6">
      {/* Schedule Showing Dialog */}
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Schedule Showing</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <ShowingContactPicker contacts={contacts} error={contactsError} query={contactQuery} selected={contact} onQuery={setContactQuery} onSelect={setContact} />
            <div className="space-y-1.5">
              <Label htmlFor="sched-date">Date</Label>
              <Input
                id="sched-date"
                type="date"
                value={scheduleDate}
                onChange={e => setScheduleDate(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sched-time">Time</Label>
              <Input
                id="sched-time"
                type="time"
                value={scheduleTime}
                onChange={e => setScheduleTime(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setScheduleOpen(false)}>Cancel</Button>
            <Button onClick={handleScheduleShowing} disabled={isScheduling}>
              {isScheduling ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <CalendarCheck className="h-4 w-4 mr-1.5" />}
              Confirm Showing
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Header. Round QZ pass 6 (lane TB): a trail back to the listing — the top bar named the section ("My Listings") and the
          page had no way back to the home it is about. */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <nav aria-label="Breadcrumb" className="mb-1 text-xs text-muted-foreground" data-showings-trail="">
            <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
              <li><Link href="/dashboard/listings" className="inline-flex min-h-11 items-center hover:text-foreground hover:underline underline-offset-2 sm:min-h-0">My Listings</Link></li>
              <li aria-hidden="true">›</li>
              <li className="min-w-0 break-words"><Link href={`/dashboard/listings/${listing.id}`} className="inline-flex min-h-11 items-center hover:text-foreground hover:underline underline-offset-2 sm:min-h-0">{listing.address}</Link></li>
            </ol>
          </nav>
          <h1 className="text-2xl font-semibold text-foreground">Showings</h1>
          <p className="text-sm text-muted-foreground">{fullAddress}</p>
        </div>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant={scheduleIsPrimary ? "default" : "outline"}
            data-schedule-showing=""
            onClick={() => setScheduleOpen(true)}
            className="gap-2"
          >
            <Plus className="h-4 w-4" />
            Schedule Showing
          </Button>
          {mode.mode === "showingtime" && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleSync}
              disabled={isSyncing}
              className="gap-2"
            >
              <RefreshCw className={`h-4 w-4 ${isSyncing ? "animate-spin" : ""}`} />
              Sync from ShowingTime
            </Button>
          )}
        </div>
      </div>

      {/* Round QZ pass 6 (lane TB): THE WORK FIRST. At 390 the mode banner, the intelligence notice and the seller-sentiment card
          stacked above the one showing and its Collect Feedback, more than a screen down. The showings lead now; the setup notes
          and the AI cards follow them (below), each a compact line when it has nothing to show. */}
      {/* Main two-panel layout */}
      <div className="flex flex-col gap-6 lg:flex-row">
        {/* Left: requests + confirmed showings */}
        <div className="flex flex-1 flex-col gap-6">
          {requestsWaiting && requestsCard}

          {/* Confirmed showings — the anchor the intelligence card's "View showings" lands on. */}
          <Card id="showings-list" className="scroll-mt-20 gap-0">
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <BarChart2 className="h-4 w-4" />
                Scheduled and past
                <span className="ml-1 text-sm font-normal text-muted-foreground">
                  ({showings.length})
                </span>
              </CardTitle>
            </CardHeader>
            <CardContent className="p-0">
              <ConfirmedShowingsList
                showings={showings}
                listing={listing}
                brokerageId={brokerageId}
                agentUserId={agentUserId}
                mode={mode}
                onUpdate={setShowings}
                primaryFeedbackId={primaryFeedbackId}
                onFeedbackRequested={(id) => setFeedbackRequested((prev) => new Set([...prev, id]))}
              />
            </CardContent>
          </Card>

          {!requestsWaiting && requestsCard}
        </div>

        {/* Right: feedback summary panel (300px) */}
        <div className="w-full lg:w-[300px] lg:shrink-0">
          <FeedbackSummaryPanel
            analytics={analytics}
            feedbackCards={feedbackCards}
            completedShowings={showings.filter((s: { status?: string | null }) => s?.status === "completed").length}
          />
        </div>
      </div>

      {/* Setup and insights, under the work (lane TB). Manual mode is ONE line; the AI cards follow (wave 159 round QZ, lane FE:
          inside the page gutter), each a single line when it has nothing to show. */}
      <section aria-label="Showing setup and insights" className="grid gap-x-4 gap-y-2 lg:grid-cols-2" data-showings-ai="">
        {mode.mode === "showingtime" && <div className="lg:col-span-2"><ShowingTimeBanner /></div>}
        {intelligence}
        {/* The setup facts fold away (pass 12, lane AD): stacked open, they outweighed the one showing above them. */}
        {(mode.mode === "manual" || setupNote) && (
          <details className="text-sm text-muted-foreground lg:col-span-2" data-showings-setup="">
            <summary className="min-h-11 cursor-pointer py-2.5 font-medium sm:min-h-0 sm:py-1">
              {[mode.mode === "manual" ? "Manual mode: showings are entered by hand" : null, setupNote ? "showing intelligence is off" : null].filter(Boolean).join(" · ")}
            </summary>
            <div className="space-y-2 pb-1 pt-1">
              {mode.mode === "manual" && (
                <p className="flex items-start gap-2" data-showings-note="manual-mode">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    Connect ShowingTime in{" "}
                    <a href="/dashboard/settings/integrations" className="underline hover:text-foreground">
                      Settings &rarr; Integrations
                    </a>{" "}
                    to sync showings automatically.
                  </span>
                </p>
              )}
              {setupNote}
            </div>
          </details>
        )}
      </section>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/components/dashboard/listings/showings/showingtime-banner.tsx (wave 159 QZ lane FK, import budget) — the
// "Powered by ShowingTime · Connected" strip this layout shows in ShowingTime mode. Its only importer was this file; it is a
// local component now (was the file's default export), otherwise byte-for-byte. Badge and CheckCircle2 come from the imports above.
function ShowingTimeBanner() {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3">
      <CheckCircle2 className="h-4 w-4 shrink-0 text-green-600" />
      <div className="flex flex-1 items-center gap-2">
        <span className="text-sm font-medium text-foreground">Powered by ShowingTime</span>
        <Badge variant="secondary" className="text-xs">Connected</Badge>
      </div>
      <span className="text-xs text-muted-foreground">Syncing automatically</span>
    </div>
  )
}

// ─────────────────────────────────────────────────────────────────────────────
// MOVED FROM app/dashboard/listings/[id]/showings/showing-intelligence-card.tsx (wave 159 QZ lane FK, import budget) — the
// listing's "Showing Intelligence" card and its pure state reader (lane FE), byte-for-byte below; Link, Eye and the Card
// parts come from the imports above. The server page (./page.tsx) renders it into this layout's `intelligence` slot, so it
// is now a client component handed plain, serialisable props (the insights action's own result, an id and a number).
// Its original header, kept with it (the "No use client" line below described the deleted file):
//
// (was) app/dashboard/listings/[id]/showings/showing-intelligence-card.tsx — WAVE 159 round QZ (lane FE).
//
// The listing showings page's "Showing Intelligence" card, out of page.tsx so it can be rendered INSIDE the page's padded
// layout (ShowingsClient's `intelligence` slot, below the title) and driven by scripts/wave159-fe-guard.ts. Three findings
// from the running app, each fixed here:
//   1. A FAILED read (`success:false` — the AI gateway was not configured) printed the EMPTY line, "Intelligence builds as
//      showing feedback comes in." A failure now says so: "Showing intelligence is unavailable right now". Fail closed —
//      "nobody could check" never renders as "nothing yet".
//   2. A SUCCESS rendered nothing: the card read positivePatterns / objectionPatterns / pricingSignal, keys the action
//      (app/actions/ai-showing-management.ts getAIShowingInsights) has never returned. It reads the action's own keys now.
//   3. "View showings" linked to the global /showings from a single-listing page. It links to this listing's list.
// No "use client": a plain component the server page renders and hands to the client layout as a node.

/** What getAIShowingInsights returns, as far as this card reads it. */
export interface ShowingInsightsResult {
  success?: boolean
  error?: string
  insights?: {
    totalShowings?: number
    completedShowings?: number
    cancelledShowings?: number
    feedbackReceived?: number
    performanceSummary?: string
    strengths?: unknown
    improvements?: unknown
    recommendations?: unknown
  } | null
}

export type ShowingIntelligenceState =
  | { kind: "not_set_up" }
  | { kind: "unavailable" }
  | { kind: "empty" }
  | { kind: "ready"; total: number; completed: number; feedback: number; summary: string | null; strengths: string[]; improvements: string[]; recommendations: string[] }

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "").slice(0, 3) : [])
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0)

/** PURE. Which state a result is. No AI model configured is NOT SET UP (a fact about setup, never "right now"); otherwise
 *  anything but an explicit success is UNAVAILABLE (fail closed). */
export function showingIntelligenceState(result: ShowingInsightsResult | null | undefined, aiConfigured = true): ShowingIntelligenceState {
  if (!aiConfigured) return { kind: "not_set_up" }
  if (!result || result.success !== true || !result.insights) return { kind: "unavailable" }
  const i = result.insights
  const total = count(i.totalShowings)
  if (total === 0) return { kind: "empty" }
  return {
    kind: "ready", total, completed: count(i.completedShowings), feedback: count(i.feedbackReceived),
    summary: typeof i.performanceSummary === "string" && i.performanceSummary.trim() ? i.performanceSummary.trim() : null,
    strengths: strings(i.strengths), improvements: strings(i.improvements), recommendations: strings(i.recommendations),
  }
}

export const SHOWING_INTELLIGENCE_UNAVAILABLE = "Showing intelligence is unavailable right now"

/** PURE — the page's one AI-off line (lane TB): the ONE AI-off sentence (aiOffNotice) and what still works, as one string. */
/** @proofSeam scripts/wave159-tb-guard.ts drives it on fixture states; production caller: ShowingIntelligenceCard (this file). */
export function showingIntelligenceOffLine(viewerIsTenantAdmin = false): string {
  return `${aiOffNotice("Showing intelligence", { viewerIsTenantAdmin })} The showings, feedback and seller sentiment on this page work without it.`
}
/** WAVE 159 round QZ (lane FR-D): with no AI model configured the card said "unavailable right now" — a setup gap read as a
 *  passing outage, with no next step, on a full card. AI is platform-covered (the brokerage holds no model key it could
 *  enter in Settings). One line, spanning the row — the ONE AI-off sentence (lib/ai/ai-error.ts aiOffNotice, CLAUDE.md §6):
 *  an agent asks their broker; a tenant admin asks support at AI_OFF_SUPPORT_HREF.
 *  TOMBSTONE (Dec 22): the constant SHOWING_INTELLIGENCE_NOT_SET_UP ("…isn't set up for your brokerage yet", linked to /support)
 *  was a second AI-off phrasing and a second help route. SURVIVOR: aiOffNotice + AI_OFF_SUPPORT_HREF, called in the card below. */

const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`

export function ShowingIntelligenceCard({ result, listingId, windowDays = 30, aiConfigured = true, viewerIsTenantAdmin = false }: { result: ShowingInsightsResult | null | undefined; listingId: string; windowDays?: number; aiConfigured?: boolean; viewerIsTenantAdmin?: boolean }) {
  const state = showingIntelligenceState(result, aiConfigured)
  const listHref = `/dashboard/listings/${listingId}/showings#showings-list`
  if (state.kind === "not_set_up") {
    // Round QZ pass 6 (lane TB): ONE compact line under the work, and ONE sentence — the capture printed "turn it on.The showings"
    // (the space between the expression and the JSX text was lost), so the sentence is built whole by showingIntelligenceOffLine.
    // It is the page's only explanation of what is off: the seller-sentiment line no longer adds "AI isn't set up".
    return (
      <p data-showing-intelligence={state.kind} className="flex flex-wrap items-start gap-x-2 gap-y-1 text-sm text-muted-foreground lg:col-span-2" role="status">
        <Eye className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span className="min-w-0 flex-1">{showingIntelligenceOffLine(viewerIsTenantAdmin)}</span>
        {viewerIsTenantAdmin && (
          <Link href={AI_OFF_SUPPORT_HREF} className="font-medium text-primary underline-offset-2 hover:underline">Ask support to turn it on</Link>
        )}
      </p>
    )
  }
  return (
    <Card data-showing-intelligence={state.kind}>
      <CardHeader className="pb-2">
        {/* Wraps at 390 instead of splitting into two cramped columns (round QZ, lane FR-D). */}
        <CardTitle className="text-sm flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <Eye className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          Showing Intelligence
          <span className="text-xs font-normal text-muted-foreground">· this listing, last {windowDays} days</span>
        </CardTitle>
      </CardHeader>
      <CardContent>
        {state.kind === "unavailable" ? (
          <p className="text-xs text-muted-foreground" role="status">
            {SHOWING_INTELLIGENCE_UNAVAILABLE}. The showings and feedback below are unaffected.
          </p>
        ) : state.kind === "empty" ? (
          <p className="text-xs text-muted-foreground">
            No showings of this listing in the last {windowDays} days yet. Intelligence builds as showings and feedback come in.
            <Link href={listHref} className="text-blue-600 ml-1 hover:underline">View showings</Link>
          </p>
        ) : (
          <div className="space-y-2 text-xs">
            <p className="text-muted-foreground">
              {n(state.total, "showing", "showings")} · {state.completed} completed · {state.feedback} with feedback
            </p>
            {state.summary && <p className="text-foreground">{state.summary}</p>}
            {state.strengths.length > 0 && (
              <div>
                <p className="font-medium text-green-700">Working well</p>
                <ul className="list-disc pl-4 text-muted-foreground">{state.strengths.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            )}
            {state.improvements.length > 0 && (
              <div>
                <p className="font-medium text-amber-700">To improve</p>
                <ul className="list-disc pl-4 text-muted-foreground">{state.improvements.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            )}
            {state.recommendations.length > 0 && (
              <div>
                <p className="font-medium text-blue-700">Next steps</p>
                <ul className="list-disc pl-4 text-muted-foreground">{state.recommendations.map((s) => <li key={s}>{s}</li>)}</ul>
              </div>
            )}
            <Link href={listHref} className="inline-block text-blue-600 hover:underline">View showings</Link>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
