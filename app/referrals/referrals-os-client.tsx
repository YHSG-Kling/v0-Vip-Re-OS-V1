"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { UserRound } from "lucide-react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { ReferralCommandStrip } from "@/app/dashboard/referrals/components/os/referral-command-strip"
import { AdvocacyRadar } from "@/app/dashboard/referrals/components/os/advocacy-radar"
import { ReferralPipelinePanel } from "@/app/dashboard/referrals/components/os/referral-pipeline-panel"
import { AdvocacyActionStack } from "@/app/dashboard/referrals/components/os/advocacy-action-stack"
import { ReviewRequestPanel } from "@/app/dashboard/referrals/components/os/review-request-panel"
import { ReputationRecoveryPanel } from "@/app/dashboard/referrals/components/os/reputation-recovery-panel"
import { ReferralProgramHealthPanel } from "@/app/dashboard/referrals/components/os/referral-program-health-panel"
import { GratitudeGiftingPanel } from "@/app/dashboard/referrals/components/os/gratitude-gifting-panel"
import { ReferralAiDraftingPanel } from "@/app/dashboard/referrals/components/os/referral-ai-drafting-panel"
import { RepeatBusinessPanel } from "@/app/dashboard/referrals/components/os/repeat-business-panel"


import { updateReferralStatus, sendReferralThankYou } from "@/app/actions/referrals/referral-actions"
import type { ReferralStatus } from "@/lib/referrals/referral-status"
import { FollowupPolicyCard, type FollowupPolicyInitial } from "./followup-policy-card"
import { useTransition } from "react"
import { CalendarClock, Check, Loader2, RotateCcw } from "lucide-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { saveReviewRequestDelayAction } from "@/app/actions/settings/brokerage-column-settings"
import { Link2 } from "lucide-react"
import { saveReputationProfilesAction } from "@/app/actions/settings/brokerage-column-settings"

// TOMBSTONE: app/referrals/review-links-card.tsx merged here (its one importer); this file is the survivor.
// Wave 143 (lane 143E) — WHERE a review request points, and whether the agent approves each one.
// brokerage_settings.settings.reputation_profiles is read by the ONE review-ask engine
// (lib/reputation/review-ask.ts): a request is sent only with a REAL, platform-hosted review link
// (a placeholder, a non-https URL or another site's host is refused at save AND at read), on the first
// platform in the tenant's order that has one. No link = no request is sent and the broker is told
// once — this card is where that alert points. Tenant admins only: /referrals renders it only when
// getReputationProfilesAction passed its gate, and the save re-runs that gate server-side.

const PLATFORMS = [
  { key: "google", label: "Google Business profile review link" },
  { key: "zillow", label: "Zillow reviews link" },
  { key: "realtor_com", label: "Realtor.com reviews link" },
  { key: "facebook", label: "Facebook reviews link" },
  { key: "yelp", label: "Yelp review link" },
] as const

export interface ReviewLinksInitial {
  canEdit: boolean
  /** The validated brokerage-wide links, by platform. */
  links: Partial<Record<(typeof PLATFORMS)[number]["key"], string>>
  approval: "auto" | "agent_approves"
  /** What the reader refused (placeholder text, wrong host …) — shown, never hidden. */
  rejected: Array<{ where: string; reason: string }>
}

export function ReviewLinksCard({ initial }: { initial: ReviewLinksInitial }) {
  const [draft, setDraft] = useState<Record<string, string>>(() => Object.fromEntries(PLATFORMS.map((p) => [p.key, initial.links[p.key] ?? ""])))
  const [approval, setApproval] = useState(initial.approval)
  const [pending, startTransition] = useTransition()

  const save = () =>
    startTransition(async () => {
      const profiles: Record<string, unknown> = { approval }
      for (const p of PLATFORMS) if (draft[p.key]?.trim()) profiles[p.key] = { url: draft[p.key].trim() }
      const r = await saveReputationProfilesAction(profiles)
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      toast.success("Review links saved — the next closing's request will use them")
    })

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <Link2 className="h-4 w-4 text-primary" />
          Where review requests point
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Paste the real review link for each site you use. A request goes out only when a real link is set — the first site
          listed here that has one is used, and each client is asked once per closing.
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {PLATFORMS.map((p) => (
          <div key={p.key} className="space-y-1">
            <Label htmlFor={`review-link-${p.key}`} className="text-xs">{p.label}</Label>
            <Input
              id={`review-link-${p.key}`}
              className="h-8 text-xs"
              type="url"
              inputMode="url"
              placeholder="https://…"
              value={draft[p.key] ?? ""}
              disabled={!initial.canEdit || pending}
              onChange={(e) => setDraft((d) => ({ ...d, [p.key]: e.target.value }))}
            />
          </div>
        ))}
        <div className="space-y-1">
          <Label htmlFor="review-approval" className="text-xs">Who sends each request</Label>
          <select
            id="review-approval"
            className="h-8 w-full rounded-md border bg-background px-2 text-xs"
            value={approval}
            disabled={!initial.canEdit || pending}
            onChange={(e) => setApproval(e.target.value === "agent_approves" ? "agent_approves" : "auto")}
          >
            <option value="auto">Send automatically after the closing delay</option>
            <option value="agent_approves">Hold a draft for the agent to approve</option>
          </select>
        </div>
        {initial.rejected.length > 0 && (
          <p className="text-xs text-destructive">
            Not usable as saved: {initial.rejected.map((r) => `${r.where.replace("reputation_profiles.", "")} (${r.reason})`).join("; ")}.
          </p>
        )}
        <Button size="sm" disabled={!initial.canEdit || pending} onClick={save}>
          {pending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1" />}
          Save links
        </Button>
        {!initial.canEdit && (
          <p className="text-xs text-muted-foreground">Read-only access — switch to full access to change this.</p>
        )}
      </CardContent>
    </Card>
  )
}


// TOMBSTONE: app/referrals/review-request-timing-card.tsx merged here (its one importer); this file is the survivor.
// Lane 86H — the brokerage's review-request timing, beside the review-request flow it paces.
// brokerage_settings.review_request_delay_days was read by the daily review-request cron and
// written by nobody, so every brokerage asked for reviews on the hard-coded day 5. Tenant
// admins only: /referrals renders this card only when getReviewRequestDelaySettingAction
// passed its gate, and the save re-runs that gate server-side (the card is not the boundary).

export interface ReviewRequestTimingInitial {
  canEdit: boolean
  storedDays: number | null
  effectiveDays: number
  defaultDays: number
  minDays: number
  maxDays: number
  lookbackDays: number
}

export function ReviewRequestTimingCard({ initial }: { initial: ReviewRequestTimingInitial }) {
  const [stored, setStored] = useState<number | null>(initial.storedDays)
  const [effective, setEffective] = useState(initial.effectiveDays)
  const [draft, setDraft] = useState(String(initial.effectiveDays))
  const [pending, startTransition] = useTransition()

  const parsed = Number(draft)
  const inRange = draft.trim() !== "" && Number.isInteger(parsed) && parsed >= initial.minDays && parsed <= initial.maxDays

  const save = (days: number | null) =>
    startTransition(async () => {
      const r = await saveReviewRequestDelayAction(days)
      if (!r.ok) {
        toast.error(r.error)
        return
      }
      setStored(r.storedDays)
      setEffective(r.effectiveDays)
      setDraft(String(r.effectiveDays))
      toast.success(r.storedDays === null ? `Review requests reset to the default (${initial.defaultDays} days)` : `Review requests go out ${r.effectiveDays} days after closing`)
    })

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="text-sm flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-primary" />
          Automatic review request timing
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          How many days after a closing the brokerage automatically emails the client for a review.
          Currently <strong>{effective} days</strong>
          {stored === null ? ` (the default)` : ""}.
        </p>
      </CardHeader>
      <CardContent className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <Label htmlFor="review-request-delay" className="text-xs">
            Days after closing ({initial.minDays}–{initial.maxDays})
          </Label>
          <Input
            id="review-request-delay"
            className="h-8 w-24 text-xs"
            type="number"
            inputMode="numeric"
            min={initial.minDays}
            max={initial.maxDays}
            step={1}
            value={draft}
            disabled={!initial.canEdit || pending}
            onChange={(e) => setDraft(e.target.value)}
          />
        </div>
        <Button size="sm" disabled={!initial.canEdit || pending || !inRange} onClick={() => save(parsed)}>
          {pending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Check className="h-3.5 w-3.5 mr-1" />}
          Save
        </Button>
        <Button size="sm" variant="outline" disabled={!initial.canEdit || pending || stored === null} onClick={() => save(null)}>
          <RotateCcw className="h-3.5 w-3.5 mr-1" />
          Use default ({initial.defaultDays})
        </Button>
        {!inRange && draft.trim() !== "" && (
          <p className="w-full text-xs text-destructive">
            Enter a whole number from {initial.minDays} to {initial.maxDays}. The daily run only looks at closings from
            the last {initial.lookbackDays} days, and the limit keeps a week of runs inside that window.
          </p>
        )}
        {!initial.canEdit && (
          <p className="w-full text-xs text-muted-foreground">Read-only access — switch to full access to change this.</p>
        )}
      </CardContent>
    </Card>
  )
}


interface Referral {
  id: string
  referral_name: string
  status: string
  source_contact_id?: string
  source_contact_name?: string
  created_at: string
  value_estimate?: number
}

interface RecentClosing {
  id: string
  contact_id: string
  contactName: string
  address: string
  closeDate: string
  transactionId: string
  /** Carried through so the panel's Send button has somewhere to send to. */
  contactEmail?: string
}

interface ExistingReview {
  id: string
  platform: string
  rating: number
  review_text: string
  /** From agent_reviews.contact_id — the client the recovery plan is built for. */
  contact_id?: string | null
}

interface Anniversary {
  contactId: string
  contactName: string
  address: string
  yearsCount: number
  closeDate: string
}

interface SphereContact {
  id: string
  name: string
}

interface ReferralsOsClientProps {
  agentId: string
  brokerageId: string
  referralCount: number
  pendingReferrals: number
  roiSummary: {
    totalReferrals: number
    converted: number
    conversionRate: number
    totalValue: number
  }
  referrals: Referral[]
  sphereScore?: {
    overall: number
    engagement: number
    loyalty: number
    advocacy: number
  } | null
  /**
   * §1.2 — how many of the clients behind the engagement average were scored
   * for a DIFFERENT agent (client_engagement_scores.agent_id). Published rather
   * than netted out: the sphere score is a stored, cross-screen figure and
   * quietly redefining it would be its own defect.
   */
  inheritedEngagementScores?: number
  topAdvocates?: Array<{
    id: string
    name: string
    score: number
    potential: "high" | "medium" | "low"
  }> | null
  sphereSegments?: {
    champions: number
    engaged: number
    cooling: number
    atRisk: number
  } | null
  leaderboardWidget?: { topReferrers: Array<{ name: string; count: number }> } | null
  recentClosings?: RecentClosing[]
  existingReviews?: ExistingReview[]
  upcomingAnniversaries?: Anniversary[]
  /** The picker's options — past clients, resolved server-side. */
  sphereContacts?: SphereContact[]
  selectedContactId?: string | null
  /** ?action=create arrived on the URL and should open the create dialog. */
  initialAction?: "create" | null
  /** Lane 86H — the brokerage's review-request timing; null unless the viewer is a tenant admin. */
  reviewRequestTiming?: ReviewRequestTimingInitial | null
  reviewLinks?: ReviewLinksInitial | null
  /** Wave 143 (143E): the follow-up policy editor (tenant admins only — null for anyone else). */
  followupPolicy?: FollowupPolicyInitial | null
}

export function ReferralsOsClient({
  agentId,
  brokerageId,
  referralCount,
  pendingReferrals,
  roiSummary,
  referrals,
  sphereScore,
  inheritedEngagementScores,
  topAdvocates,
  sphereSegments,
  leaderboardWidget,
  recentClosings,
  existingReviews,
  upcomingAnniversaries,
  sphereContacts,
  selectedContactId,
  initialAction,
  reviewRequestTiming,
  reviewLinks,
  followupPolicy,
}: ReferralsOsClientProps) {
  const router = useRouter()

  const contacts = sphereContacts ?? []

  // WHY THERE IS A PICKER AT ALL. Three panels here act on ONE person, and this
  // composition had no way to name that person. It passed
  // `contactId={selectedContactId || agentId}` — an agents.id where a contacts.id
  // was required, two id spaces that must never be substituted — and then labelled
  // the result "Selected Contact", a literal string that rendered to the agent as
  // if it were their client's name ("Why would Selected Contact refer you?").
  // Both are fixed by resolving a real contact instead of faking one.
  const [contactId, setContactId] = useState<string>(selectedContactId ?? "")
  const selectedContact = contacts.find((c) => c.id === contactId) ?? null

  // The create dialog lives inside ReferralPipelinePanel. The other two Create
  // Referral buttons used to `router.push("/referrals?action=create")`, and
  // nothing read `action`, so they were silent. The composition owns the state
  // now and the URL parameter seeds it.
  const [createOpen, setCreateOpen] = useState(initialAction === "create")

  const handleCreateReferral = () => setCreateOpen(true)

  // No `as any` here any more. The cast is what let the board's non-storable
  // "new"/"converted" stages reach a CHECK-constrained column at runtime.
  const handleUpdateStatus = async (referralId: string, status: ReferralStatus) => {
    await updateReferralStatus(referralId, status)
    router.refresh()
  }

  const handleSendThankYou = async (referralId: string) => {
    await sendReferralThankYou(referralId)
    // TOMBSTONE (wave 103, lane 103C): `awardPointsForAction(agentId,
    // "referral_received")` stood here — it credited a REFERRAL for sending a
    // thank-you note, and would have doubled the award the event reactor now
    // makes once per referral on REFERRAL_RECEIVED (createReferral's emit;
    // lib/gamification/award-points.ts:LIFECYCLE_AWARD_RULES).
    router.refresh()
  }

  const handleOpenPipeline = () => {
    router.push("/referrals/pipeline")
  }

  const handleRequestReview = () => {
    document.getElementById("review-section")?.scrollIntoView({ behavior: "smooth" })
  }

  // Ranks are positional and belong to the view, not the data.
  const formattedLeaderboard = leaderboardWidget
    ? {
        topReferrers: leaderboardWidget.topReferrers.map((r, i) => ({
          name: r.name,
          count: r.count,
          rank: i + 1,
        })),
      }
    : null

  return (
    <div className="space-y-6">
      {/* Command Strip */}
      <ReferralCommandStrip
        agentId={agentId}
        referralCount={referralCount}
        pendingReferrals={pendingReferrals}
        roiSummary={roiSummary}
        onCreateReferral={handleCreateReferral}
      />

      {/* Who the one-to-one panels below are about */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base font-semibold flex items-center gap-2">
            <UserRound className="h-5 w-5 text-muted-foreground" />
            Working with
          </CardTitle>
        </CardHeader>
        <CardContent>
          {contacts.length > 0 ? (
            <>
              <Select value={contactId} onValueChange={setContactId}>
                <SelectTrigger className="max-w-sm">
                  <SelectValue placeholder="Select a past client" />
                </SelectTrigger>
                <SelectContent>
                  {contacts.map((c) => (
                    <SelectItem key={c.id} value={c.id}>
                      {c.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="mt-2 text-xs text-muted-foreground">
                The referral ask, appreciation and gifting tools all act on one person.
              </p>
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              No past clients yet — the referral ask and appreciation tools unlock once a
              transaction closes.
            </p>
          )}
        </CardContent>
      </Card>

      {/* Advocacy Radar */}
      <AdvocacyRadar
        sphereScore={sphereScore ?? null}
        topAdvocates={topAdvocates ?? null}
        leaderboardWidget={formattedLeaderboard}
        inheritedEngagementScores={inheritedEngagementScores}
      />

      {/* Pipeline Panel */}
      <ReferralPipelinePanel
        referrals={referrals}
        onUpdateStatus={handleUpdateStatus}
        onSendThankYou={handleSendThankYou}
        onCreateReferral={handleCreateReferral}
        agentId={agentId}
        brokerageId={brokerageId}
        createOpen={createOpen}
        onCreateOpenChange={setCreateOpen}
        onCreated={() => router.refresh()}
      />

      {/* Action Stack */}
      <AdvocacyActionStack
        agentId={agentId}
        defaultContactId={selectedContact?.id ?? ""}
        defaultContactName={selectedContact?.name ?? ""}
        onOpenCreate={handleCreateReferral}
        onOpenPipeline={handleOpenPipeline}
        onOpenReputationFull={() => router.push("/dashboard/reputation")}
        onRequestReview={handleRequestReview}
      />

      {/* Review Requests + Reputation.
          The id is not decoration: AdvocacyActionStack's "Request Review" button
          targeted #review-section and no such element existed anywhere. */}
      <div id="review-section" className="space-y-4">
        {/* Lane 86H — WHEN the automatic review request goes out (brokerage-wide, tenant
            admins only); the panel below is the agent's hands-on request for one closing. */}
        {reviewRequestTiming && <ReviewRequestTimingCard initial={reviewRequestTiming} />}
        {reviewLinks && <ReviewLinksCard initial={reviewLinks} />}
        {followupPolicy && <FollowupPolicyCard initial={followupPolicy} />}
        <ReviewRequestPanel
          agentId={agentId}
          recentClosings={recentClosings || []}
          existingReviews={existingReviews || []}
        />
      </div>

      {/* SERVICE RECOVERY. ReviewRequestPanel above answers a bad review with a
          PUBLIC REPLY; aiCreateRecoveryPlan is what to do for the CLIENT, and it
          had no caller anywhere. aiSetupReviewMonitoring sets which reviews
          qualify — it had no caller and no reader either. */}
      <ReputationRecoveryPanel
        agentId={agentId}
        existingReviews={existingReviews || []}
      />

      {/* PROGRAM HEALTH. Every other referral surface is about ONE relationship;
          analyzeReferralProgram is the only read of the book as a program, and it
          reached no screen. */}
      <ReferralProgramHealthPanel />

      {/* Appreciation + Gifting — one contact, so only with one selected. */}
      {selectedContact && (
        <GratitudeGiftingPanel
          agentId={agentId}
          contactId={selectedContact.id}
          contactName={selectedContact.name}
          occasion="closing"
          onComplete={() => router.refresh()}
        />
      )}

      {/* AI Referral Ask Drafter — same rule: a contacts.id or nothing. */}
      {selectedContact ? (
        <ReferralAiDraftingPanel
          agentId={agentId}
          contactId={selectedContact.id}
          contactName={selectedContact.name}
          onDraftComplete={(draft) => {
            navigator.clipboard.writeText(draft)
          }}
        />
      ) : (
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            Select a client above to draft a referral ask or send appreciation.
          </CardContent>
        </Card>
      )}

      {/* Repeat Business + Anniversaries */}
      <RepeatBusinessPanel
        agentId={agentId}
        upcomingAnniversaries={upcomingAnniversaries || []}
        sphereSegments={sphereSegments ?? null}
      />
    </div>
  )
}
