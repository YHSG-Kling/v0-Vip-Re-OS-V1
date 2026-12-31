"use client"

import { createContext, useContext, useMemo, useRef, useState, useTransition, type Dispatch, type ReactNode, type SetStateAction } from "react"
import type { DecisionRailAuthority } from "./exceptions-first-panel"
import { Card } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { approveAgentAction, rejectAgentAction, listHeldSendPageAction, recordMachineGrantAction, addVoiceDropsToStandingPolicyAction, revokeMachineGrantAction, setDecisionCoverageAction } from "@/app/actions/command-center"
import { generateStandupAudio } from "@/app/actions/standup-audio"
import { getManagerSessionDetail } from "@/app/actions/admin/manager-evals"
import type { CommandCenterData, CommandCenterAction, CommandCenterSession, ManagerSessionDetail } from "@/lib/kernel/command-center"
import { MANAGERS } from "@/lib/kernel/manager-registry"
import { adCallToActionLabel } from "@/lib/ads/ad-creator-types"
import { plainLabel, CHANNEL_LABEL, PRIORITY_LABEL, SEVERITY_LABEL } from "@/app/components/layout/plain-label"
import { ManagerTalkFeed } from "./manager-talk-feed"
import { TwinScenarioPanel } from "./twin-scenario-panel"
import { NetworkBenchmarksCard } from "./network-benchmarks-card"
import { SERVER_UNREACHABLE_LINE } from "@/lib/errors/error-classifier"
import { pluralize } from "@/lib/utils" // THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)
import { newsletterUnreadHold } from "@/lib/kernel/newsletter/section-types"
import type { ManagerActivityEntry } from "@/lib/kernel/manager-activity"
import { ManagerChip, relTime } from "@/app/components/shared/ManagerChip"
import { runTeamCommand } from "@/app/actions/command-center"

// TOMBSTONE: app/dashboard/admin/command-center/command-bar.tsx merged here (its one importer); this file is the survivor.
/**
 * "Command your team" bar — the One Command Center capstone. Type a plain-language instruction
 * ("what should I do today", "what do you know about the Hendersons", "cut a reel for 44 Birch")
 * and it routes through the SAME dispatcher the voice admin uses (runTeamCommand → the shared
 * dispatchTeamCommand). Read-only commands answer inline; acting verbs propose governed work into
 * the approval gate (nothing sends autonomously). Text and voice share one brain.
 */

// Every example is GENERIC (wave 159 round QZ, fix lane FQ1): the chips named "the Hendersons", "44 Birch" and "12 Oak Street"
// on every tenant — an empty brokerage included — so they read as records this brokerage holds. A chip is a shape of question,
// never a client or an address the tenant does not have; the person types their own names.
const EXAMPLES = [
  "What should I do today?",
  "Which deals are at risk this week?",
  "Which past clients haven't we talked to lately?",
  "Draft a reel for my newest listing",
]

function CommandBar() {
  const [text, setText] = useState("")
  const [pending, start] = useTransition()
  const [result, setResult] = useState<{ ok: boolean; spoken: string; acting?: boolean } | null>(null)

  function submit() {
    const q = text.trim()
    if (!q || pending) return
    setResult(null)
    start(async () => {
      try {
        const r = await runTeamCommand(q)
        setResult(r)
      } catch {
        setResult({ ok: false, spoken: SERVER_UNREACHABLE_LINE })
      }
    })
  }

  return (
    <section className="space-y-2">
      <h2 className="text-lg font-semibold">Command your team</h2>
      <Card className="space-y-3 p-4">
        <div className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") submit() }}
            disabled={pending}
            placeholder="Tell the team what to do…"
            aria-label="Command your AI team"
            aria-describedby="command-bar-hint"
            className="min-h-touch min-w-0 flex-1 rounded-md border border-slate-300 bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-slate-400 disabled:opacity-60"
          />
          <Button onClick={submit} disabled={pending || !text.trim()} className="min-h-touch">
            {pending ? "Working…" : "Send"}
          </Button>
        </div>
        {/* WHY SEND IS OFF (wave 159 round QZ pass 9, lane WC — the review: "Send" looked disabled and gave no hint). It is off
            until there is something to send, and says so; the input points to this line (aria-describedby). */}
        <p id="command-bar-hint" className="text-xs text-muted-foreground" data-command-hint={text.trim() ? "ready" : "empty"}>
          {pending
            ? "Working on it — the answer appears below."
            : text.trim()
              ? "Press Send or Enter. A request that acts is proposed into the approval queue first — nothing sends on its own."
              : "Type an instruction or pick an example below — Send turns on once there is text."}
        </p>

        {!result && !pending && (
          <div className="flex flex-wrap gap-1.5">
            {EXAMPLES.map((ex) => (
              // 44 px at EVERY width, 14 px text (wave 159 round QZ pass 9i, lane WK — the review at 1440: the chips were ~24px tall
              // with 12px words; lane FR-A's 44px stopped at lg). The same chips, the same examples.
              <button
                key={ex}
                type="button"
                onClick={() => setText(ex)}
                className="inline-flex min-h-touch items-center rounded-full bg-slate-100 px-3.5 py-1 text-sm text-slate-700 hover:bg-slate-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {ex}
              </button>
            ))}
          </div>
        )}

        {result && (
          <div className={`rounded-md px-3 py-2 text-sm ${result.ok ? "bg-slate-50 text-foreground" : "bg-amber-50 text-amber-800"}`}>
            <p>{result.spoken}</p>
            {result.ok && result.acting && (
              <p className="mt-1 text-xs text-green-700">✓ Proposed into the approval gate — review it below before it sends.</p>
            )}
          </div>
        )}
      </Card>
    </section>
  )
}


// TOMBSTONE: app/dashboard/admin/command-center/manager-activity-feed.tsx merged here (its one importer); this file is the survivor.
/**
 * The "What the managers did" ledger — the completed-work counterpart to the
 * "Managers talking" feed. Where that feed shows the negotiation (who told whom
 * what) and the queue shows what's WAITING on a human, this shows what each AI
 * manager actually DID: executed campaign actions, released client messages,
 * swept-up stuck work, signals acted on — one chronological, manager-attributed
 * timeline. Every row is a real record composed by loadManagerActivity; nothing
 * here is decorative.
 *
 * Manager identity colors come from the canonical MANAGERS registry so the visual
 * vocabulary can't drift from the governed roster.
 */

 // THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)

const STATUS_STYLE: Record<ManagerActivityEntry["status"], { chip: string; label: string }> = {
  executed:  { chip: "bg-emerald-100 text-emerald-800", label: "executed" },
  sent:      { chip: "bg-sky-100 text-sky-800",         label: "sent" },
  done:      { chip: "bg-slate-100 text-slate-700",     label: "done" },
  skipped:   { chip: "bg-zinc-100 text-zinc-600",       label: "skipped" },
  escalated: { chip: "bg-amber-100 text-amber-900",     label: "escalated" },
  failed:    { chip: "bg-red-100 text-red-800",         label: "failed" },
}

const SOURCE_LABEL: Record<ManagerActivityEntry["source"], string> = {
  signal: "Coordination",
  marketing: "Campaign",
  asset: "Media",
  ads: "Paid ads",
  client_message: "Client message",
  reaper: "Self-heal",
}

// `accentFor`/`domainFor`/`initials`/`relTime`/`ManagerChip` — same-body
// census, round 4 (2026-09-09, lane FC): DELETED, byte-identical to
// app/components/shared/ManagerChip.tsx (imported above).

/**
 * The feed lists finished pieces of work; it does not COUNT activity. The count is the ledger's (exceptions-first-panel.tsx
 * handledAutomaticallyFor — the SAME number the page's headline and the standup summary print), passed in as `handled`.
 * Wave 159 round QZ, lane FA: the owner read "0 activities" in the hero, "4 manager actions in 24h" in the standup and "No
 * manager actions recorded yet" here — three counts from three sources for one window. An empty list now says what the ONE
 * count says, and never claims nothing happened while that count says something did.
 */
function feedEmptySentence(handled: { count: number; when: string } | null | undefined): string {
  if (!handled) return "No finished work to show in this view, and the count of what ran is unavailable."
  if (handled.count === 0) return `Nothing ran ${handled.when}.`
  return `${pluralize(handled.count, "action")} ran ${handled.when}; none of them was a finished campaign, message, ad or clean-up job, which is what this list shows.`
}

function ManagerActivityFeed({ activity, handled = null }: { activity: ManagerActivityEntry[]; handled?: { count: number; when: string } | null }) {
  const [showAll, setShowAll] = useState(false)
  const managerCount = useMemo(
    () => new Set(activity.map((a) => a.managerKey)).size,
    [activity],
  )
  // Wave 150 (lane 150DAC): an empty feed SAYS so — a section that vanished read as "not built".
  if (!activity || activity.length === 0) {
    return (
      // ONE line when there is nothing to list (wave 159 round QZ, fix lane FQ1 — "if there is nothing new, then dont show those
      // sections"): a heading over a sentence that says nothing finished pushed the page's real work down.
      <section aria-label="What the managers did">
        <p className="text-sm text-muted-foreground" data-feed-empty><span className="font-medium text-foreground">What the managers did:</span> {feedEmptySentence(handled)}</p>
      </section>
    )
  }
  const rows = showAll ? activity : activity.slice(0, 12)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* h3: a part of "Your AI managers" (command-center-client.tsx, lane WF). */}
        <h3 className="font-display text-title font-normal text-vip-ink">What the managers did</h3>
        <span className="text-xs text-muted-foreground">
          {`${pluralize(activity.length, "finished piece", "finished pieces")} of work, most recent first`}
          {managerCount > 1 ? ` · ${managerCount} managers` : ""}
        </span>
      </div>

      <ol className="space-y-2">
        {rows.map((a) => {
          const s = STATUS_STYLE[a.status] ?? STATUS_STYLE.done
          return (
            <li key={a.id}>
              <Card className="px-4 py-2.5">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ManagerChip mkey={a.managerKey} label={a.managerLabel} />
                    <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                      {SOURCE_LABEL[a.source]}
                    </span>
                    <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${s.chip}`}>{s.label}</span>
                    {a.approvedByUserId && (
                      <span
                        className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700"
                        title="A human approved this action before it ran"
                      >
                        human-approved
                      </span>
                    )}
                    <span className="ml-auto text-[11px] text-muted-foreground">{relTime(a.whenISO)}</span>
                  </div>
                  <p className="text-sm text-foreground">{a.action}</p>
                  {a.detail && <p className="text-xs text-muted-foreground">{a.detail}</p>}
                </div>
              </Card>
            </li>
          )
        })}
      </ol>

      {activity.length > 12 && (
        <button
          type="button"
          onClick={() => setShowAll((v) => !v)}
          className="text-xs font-medium text-primary hover:underline"
        >
          {showAll ? "Show less" : `Show all ${activity.length}`}
        </button>
      )}
    </section>
  )
}
 // OI-P7-9: the one "nothing is approved unread" rule

const SESSION_BADGE: Record<string, string> = {
  running:    "bg-green-100 text-green-800",
  idle:       "bg-amber-100 text-amber-800",
  terminated: "bg-slate-100 text-slate-700",
  error:      "bg-red-100 text-red-800",
}
// WAVE 159 (round Z, lane ZC): QUEUE_BADGE (a colour chip per queue) retired with the old approval row — the decision card names
// the queue in words (QUEUE_LABEL below) and carries colour only for urgency (DecisionCard `status`).
const QUEUE_LABEL: Record<string, string> = {
  marketing:     "Marketing Agent",
  asset:         "Asset Manager",
  social:        "Social Post",
  newsletter:    "Newsletter",
  direct_mail:   "Direct Mail",
  ads:           "Ads Manager",
  ad_creative:   "Ad Creative",
  client_message:"Client Update",
  predictive_listing:"Predicted Seller",
  transaction_task:  "At-Risk Deal",
  transaction_smart_task: "Deal Task",
  agent_followup:    "Follow-up",
  blog:              "Blog Post",
  podcast:           "Podcast", held_send: "Held message",
}
// WAVE 159 (159K1, COPY-AUDIT): English for every stored value this screen shows — never the key itself.
/** The brokerage twin's workforce classes (lib/kernel twin workforce.totals), in display order. */
const WORKFORCE_CLASS_LABEL = {
  strong_listing: "strong listing agents", strong_buyer: "strong buyer agents", investor: "investor specialists",
  bilingual: "bilingual agents", luxury_specialist: "luxury agents", overwhelmed: "overwhelmed",
  underutilized: "with room for more work", in_development: "still developing",
} as const
const RETENTION_TIER_LABEL: Record<string, string> = { flight_risk: "Flight risk", at_risk: "At risk", watch: "Watch", healthy: "Healthy", stable: "Stable", engaged: "Engaged" }
const SESSION_STATUS_LABEL: Record<string, string> = { running: "Running", idle: "Idle", terminated: "Ended", error: "Error", completed: "Completed", failed: "Failed", pending: "Waiting" }
const CRON_STATUS_LABEL: Record<string, string> = { success: "Succeeded", succeeded: "Succeeded", completed: "Completed", failed: "Failed", error: "Failed", timeout: "Timed out", running: "Running", skipped: "Skipped", never_run: "Not run yet", unknown: "Not recorded" }
const MESSAGE_STATUS_LABEL: Record<string, string> = { pending: "Waiting", queued: "Queued", sent: "Sent", delivered: "Delivered", failed: "Failed", draft: "Draft", approved: "Approved", rejected: "Declined", held: "Held", scheduled: "Scheduled", read: "Read", bounced: "Bounced" }
const CURRICULUM_CATEGORY_LABEL: Record<string, string> = { lead_generation: "Lead generation", listing: "Listings", listings: "Listings", buyer: "Buyers", buyers: "Buyers", negotiation: "Negotiation", compliance: "Compliance", fair_housing: "Fair housing", contracts: "Contracts", marketing: "Marketing", technology: "Technology", mindset: "Mindset", finance: "Finance", prospecting: "Prospecting", follow_up: "Follow-up", objection_handling: "Handling objections" }
const ENTITY_LABEL: Record<string, string> = { contact: "Contact", listing: "Listing", transaction: "Transaction", lead: "Lead", agent: "Agent", team: "Team", brokerage: "Brokerage", campaign: "Campaign", open_house: "Open house", offer: "Offer", document: "Document", video: "Video", task: "Task", mission: "Mission" }
const AUDIENCE_LABEL: Record<string, string> = { client: "Client", seller: "Seller", buyer: "Buyer", lender: "Lender", vendor: "Vendor", agent: "Agent", title: "Title company", coop_agent: "Other side's agent", lead: "Lead" }
const TASK_CATEGORY_LABEL: Record<string, string> = { inspection: "Inspection", appraisal: "Appraisal", financing: "Financing", title: "Title", closing: "Closing", contract: "Contract", disclosure: "Disclosures", documents: "Documents", compliance: "Compliance", communication: "Communication", marketing: "Marketing", general: "General" }
const PROPOSED_BY_LABEL: Record<string, string> = { ai_isa: "the AI ISA", ai: "the AI team", agent: "an agent", system: "the system", cron: "a scheduled job", manager: "an AI manager", broker: "the broker", user: "a person", unknown_origin: "an unknown source" }
/** A stored value through its label map (the shell's one display vocabulary, app/components/layout/plain-label.ts). */
const labelOf = plainLabel

// Manager display labels come from the canonical registry (single source of truth) —
// no hand-kept map to drift from MANAGERS.
function managerLabelForKind(kind: string | null): string {
  if (kind && kind in MANAGERS) return MANAGERS[kind as keyof typeof MANAGERS].label
  return kind ?? "Unknown agent"
}

function timeAgo(iso: string | null): string {
  if (!iso) return "—"
  const diff = Date.now() - new Date(iso).getTime()
  const m = Math.floor(diff / 60000)
  if (m < 1) return "just now"
  if (m < 60) return `${m}m ago`
  const h = Math.floor(m / 60)
  if (h < 24) return `${h}h ago`
  return `${Math.floor(h / 24)}d ago`
}

/** The board's ONE section-heading style (wave 159 round QZ, lane FA — the reviewer: "one heading style"): the panel's editorial
 *  serif title, never a second weight-and-size per section. */
const CC_H2 = "font-display text-title font-normal text-vip-ink"

/** One manager on duty: the pending work it is accountable for (managerBreakdown) and the state of its live sessions. */
interface ManagerOnDuty { key: string; label: string; pending: number; breached: number; running: number; idle: number; errored: number }

/**
 * PURE — THE ONE ROSTER behind the "Managers on duty" section (its summary tiles were deleted in pass 7, lane UH — the section
 * is the one place the roster is stated; wave 159 round QZ, lane FA — the reviewer
 * read "0 running · 0 idle · 0 errored" in the tiles beside "Managers on duty" listing managers with work, and "2 supervised"
 * beside them: three readings of "the managers" from three places). A manager is ON DUTY when it is accountable for pending
 * work (lib/kernel/command-center.ts managerBreakdown) or has a session that has not ended (data.sessions — the same rows the
 * Running / Idle / Errored counts are taken from). The tiles count THIS list; the section lists it. A session whose kind is not a
 * registered manager is kept under "Other AI sessions", never dropped.
 */
function managersOnDuty(input: { breakdown: ReadonlyArray<{ key: string; label: string; count: number; breached: number }>; sessions: ReadonlyArray<Pick<CommandCenterSession, "agentKind" | "status">> }): ManagerOnDuty[] {
  const roster = new Map<string, ManagerOnDuty>()
  const row = (key: string, label: string) => {
    const r = roster.get(key) ?? { key, label, pending: 0, breached: 0, running: 0, idle: 0, errored: 0 }
    roster.set(key, r)
    return r
  }
  for (const m of input.breakdown) { const r = row(m.key, m.label); r.pending += m.count; r.breached += m.breached }
  for (const s of input.sessions) {
    if (s.status !== "running" && s.status !== "idle" && s.status !== "error") continue
    const key = s.agentKind && s.agentKind in MANAGERS ? s.agentKind : "other"
    const r = row(key, key === "other" ? "Other AI sessions" : managerLabelForKind(key))
    if (s.status === "running") r.running += 1
    else if (s.status === "idle") r.idle += 1
    else r.errored += 1
  }
  return [...roster.values()].filter((r) => r.pending > 0 || r.running + r.idle + r.errored > 0)
    .sort((a, b) => b.pending - a.pending || b.running - a.running || a.label.localeCompare(b.label))
}

export function CommandCenterClient({
  data, scope, handled = null, decide = null,
}: {
  /** The rail's own authority facts (page.tsx, from decisionRailFor): whether this seat decides the cards, and how many items the
   *  Approvals page admits it for — so the subtitle states the rail's count (waitingOnYouCount), never one of its own. Absent:
   *  the shared queue's live flag decides, with nothing on the Approvals page. */
  decide?: { canDecide: boolean; approvalsPage: number } | null
  data: CommandCenterData
  scope: "platform" | "brokerage"
  // TOMBSTONE — scopeLabel / canSwitch / scopeOptions / currentView were the board's filter row's props (wave 159 round QZ pass
  // 9f, lane WH). The filter moved to the masthead: page.tsx hands the same ScopeSwitcher to ExceptionsFirstPanel `scopeFilter`.
  /** What ran without a person, and over which window — exceptions-first-panel.tsx handledAutomaticallyFor, computed on the
   *  server from the SAME ledger count the page's headline reads. The standup and the "What the managers did" feed print this,
   *  never a count of their own (lane FA). Null: the count is unavailable, and they say so. */
  handled?: { count: number; when: string } | null
}) {
  // WAVE 159 (round Z, lane ZC): the decisions live in the decision rail (DecisionRail below); this board reads the SAME queue
  // through DecisionQueueContext. The board's own "Pending approvals" tile that read it is gone (wave 159 round QZ pass 7, lane
  // UH — see the tombstone where the tile row stood): the rail's figure is the one count.
  const queue = useContext(DecisionQueueContext)
  // WHOSE approvals these are (wave 159 round QZ pass 6, lane TA — the review, team lead: "the approvals waiting on you" above
  // "1 Pending approvals" on a screen that also said "Waiting on you: 0" and "Not yours to decide"). A rail that is not this
  // seat's to decide (queue.live false: a review seat, or platform staff) counts what waits on someone else, in the rail's own
  // words ("Waiting on someone else", "Waiting in tenants"); with no rail mounted the header is unchanged.
  // PIN MOVED (wave 159 round QZ pass 9, lane WC): `approvalsWhose` ("the approvals waiting on you / on someone else") is gone —
  // the subtitle is managersSubtitle over the rail's one count, which says how many wait on you and where they are decided.
  // `othersDecide` still words each standup card ("N waiting", never "N need you", on a seat whose rail is not its to decide).
  const othersDecide = !!queue && !queue.live
  const onDuty = managersOnDuty({ breakdown: data.managerBreakdown, sessions: data.sessions })
  // The ledger's own per-manager count for the SAME window (lib/kernel/exceptions-first.ts handledAutomatically.buckets) — what
  // each standup card says it did; only when the count itself is known.
  const handledBy = (key: string): number | null => (handled ? (data.exceptionsFirst?.handledAutomatically.buckets.find((b) => b.key === key)?.count ?? 0) : null)
  // TOMBSTONE — `handledLine` (the standup summary's "Handled automatically — N actions … · N managers reporting") was deleted in
  // wave 159 round QZ pass 7, lane UH: the hero prints that count once (exceptions-first-panel.tsx:857, "Handled automatically —"
  // summary), and the standup's own line below still names the same count beside each manager's share.
  // The week's one ask (lib/intelligence/manager-weekly-exec-plan.ts) — marked on its own ranked move below, never a second card.
  const oneAsk = data.weeklyExecPlan ? data.weeklyExecPlan.oneAsk : null

  // Standup card → jump to that manager's first item in the decision rail (DecisionRail, data-manager on each card).
  function scrollToManagerQueue(managerKey: string) {
    const el = document.querySelector(`[data-manager="${managerKey}"]`)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" })
      el.classList.add("ring-2", "ring-blue-400", "rounded-lg")
      setTimeout(() => el.classList.remove("ring-2", "ring-blue-400", "rounded-lg"), 1800)
    }
  }

  return (
    // THE PAGE'S GUTTER (wave 159 round QZ pass 7, lane UH — the review: this block sat on a 24 px gutter under a 16 px one at
    // 360 / 390, and centered in max-w-6xl under a full-width panel at 1440). The same gutter as every card above it
    // (page.tsx: mx-4 sm:mx-6), the full width of the page.
    <div className="mx-4 mb-6 mt-6 space-y-6 sm:mx-6" data-board="">
      {/* TOMBSTONE — the filter row (data-board-filter: "Viewing" + the scope select) that sat here was MOVED in wave 159 round QZ
          pass 9f, lane WH (the review, owner at every width: it floated alone between "More tools" and "Your AI managers", so what
          it narrowed was unclear). Survivor: the masthead's scope block — page.tsx `scopeFilter` → exceptions-first-panel.tsx
          (data-masthead-filter, under the scope pill and its reason) — the same ScopeSwitcher, options and current view. A seat with
          one view still reads its scope in the pill (the static chip here restated it — lane WC). */}

      {/* TOMBSTONE — the five summary tiles (Managers on duty · Running now · Errored · Pending approvals / Waiting on someone
          else · SLA breached) were DELETED in wave 159 round QZ pass 7, lane UH. The review, owner: the two overdue approvals were
          restated about eight times on one screen, and these tiles were a full row of it, in their own tokens (uppercase gray
          labels, colored digits). Each number already lives once, nearer its subject — the survivors:
            · managers on duty  → the "Managers on duty" section (this file :398 — the SAME managersOnDuty roster, a card each);
            · running / idle / errored → each on-duty card's "N running · N idle · N errored", and SessionsSection (:883) under
              "More insight" (every session, by status);
            · pending / waiting → DecisionRail's (:1528) figure and its "Waiting on you" / "Waiting on someone else" chips (:1592; platform's
              "Waiting in tenants");
            · SLA breached → DecisionRail's overdue chip (:1600; "Past the response target" :1614 for platform staff), and each
              on-duty card's "N overdue" (the rail's word since pass 9, lane WC; was "N breached"). */}

      {/* CLIENT & DEAL-PARTY DECISIONS — top of fold BY DESIGN: a seller hit Accept,
          a lender posted conditions, a vendor filed a request. Response speed to a
          client's decision is the most trust-critical latency in the product. */}
      {(data.clientDecisions ?? []).length > 0 && (
        <section className="rounded-lg border-2 border-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/20 p-4 space-y-3">
          <div className="flex items-baseline justify-between gap-3">
            <h3 className={CC_H2}>Client decisions awaiting you</h3>
            <div className="flex items-center gap-3 text-xs text-muted-foreground">
              {data.decisionVelocity?.medianHours != null && (
                <span className="rounded-full border border-emerald-300 bg-emerald-100/60 dark:bg-emerald-900/30 px-2 py-0.5 font-medium text-emerald-800 dark:text-emerald-200">
                  30-day execute speed: median {data.decisionVelocity.medianHours < 24
                    ? `${data.decisionVelocity.medianHours}h`
                    : `${Math.round((data.decisionVelocity.medianHours / 24) * 10) / 10}d`}
                </span>
              )}
              <span>{data.clientDecisions.length} waiting — oldest first</span>
            </div>
          </div>
          <ul className="space-y-2">
            {data.clientDecisions.slice(0, 8).map((d) => (
              <li key={d.id} className="rounded-md border bg-background p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-medium">{d.title}</p>
                  <span className="text-xs rounded-full border px-2 py-0.5 text-muted-foreground">
                    {d.source === "client_offer_decision" ? "Offer decision"
                      : d.source === "lender_condition" ? "Lender needs docs"
                      : "Vendor request"}
                  </span>
                </div>
                {d.description && <p className="mt-1 text-xs text-muted-foreground line-clamp-2">{d.description}</p>}
                <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                  {d.dueDate && <span className="text-amber-700">Due {new Date(d.dueDate).toLocaleDateString()}</span>}
                  {d.transactionId && (
                    <a className="text-primary underline" href={`/dashboard/transactions/${d.transactionId}`}>Open deal →</a>
                  )}
                  {d.contactId && (
                    <a className="text-primary underline" href={`/crm/contacts/${d.contactId}`}>Open contact →</a>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* AI ISA dial batches awaiting approval — "call my hottest N consented contacts". */}
      {data.dialBatches && data.dialBatches.length > 0 && (
        <section className="space-y-2">
          <a href="/dashboard/admin/voice-dial-batches" className="block">
            <Card className="p-4 border-indigo-300 bg-indigo-50/40 hover:bg-indigo-50 transition-colors">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-sm font-semibold text-indigo-900">
                    AI ISA wants to call {data.dialBatches.reduce((s, b) => s + b.proposedCount, 0)} consented contact{data.dialBatches.reduce((s, b) => s + b.proposedCount, 0) === 1 ? "" : "s"}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {data.dialBatches.length} dial batch{data.dialBatches.length === 1 ? "" : "es"} awaiting approval — consent re-checked the moment you approve.
                  </div>
                </div>
                <Badge className="bg-indigo-600 text-white">Review &amp; approve →</Badge>
              </div>
            </Card>
          </a>
        </section>
      )}

      {/* YOUR AI MANAGERS — ONE CLOSED DISCLOSURE (wave 159 round QZ pass 9b, lane WF — the review, owner: "2 overdue approvals" said
          about eight times, and six manager headings below the decisions: "Managers and approvals", "Managers on duty", "AI
          Executive Standup", "Manager standup", "Managers talking", "What the managers did"). The hero and the decision cards say
          the fact where it is acted on; every block here only reports on the managers, so they fold — NOT deleted — under one
          summary that carries its own count (the managers on duty). Every component, data attribute and guard read is the same,
          inside it: the subtitle (the rail's one count, and where it is decided), the compliance ledger, the on-duty roster, the
          week's plan, each manager's standup, the managers' messages and what they finished. It opens on its own when the panel
          above does not lead (no exceptions-first view), as the standup always has. What needs a PERSON — a client's decision, a
          dial batch — stays above it, in view. "Go to Decisions for you" left the subtitle: the hero's door is the one route to
          the rail (exceptions-first-panel.tsx heroLeadsToRail), and the masthead control is drawn when the hero is not.
          TOMBSTONE — the section's own <header> ("Managers and approvals" h2 + the ScopeSwitcher) is gone: the heading is this
          summary's ("Your AI managers"), the filter sits in the masthead (data-masthead-filter, lane WH). */}
      <section aria-labelledby="managers-heading" data-managers="">
      <details className="group rounded-panel border border-border bg-card shadow-panel" open={!data.exceptionsFirst} data-managers-fold="">
        <summary className="flex min-h-touch cursor-pointer list-none flex-wrap items-baseline gap-x-3 gap-y-1 rounded-panel px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:px-5 [&::-webkit-details-marker]:hidden">
          {/* WAVE 159 (159K1): the page's one h1 is the "What needs you right now" heading above (exceptions-first-panel). The
              block's heading is a step above its parts' (CC_H2), in the panel's own heading token ("Your workspaces"). */}
          <h2 id="managers-heading" className="font-display text-heading font-normal text-vip-ink">Your AI managers</h2>
          {/* The count is the roster below (managersOnDuty) — registered managers only; "Other AI sessions" is listed there, not counted as a manager. */}
          {/* THE CARET STAYS ON THE TITLE'S LINE (wave 159 round QZ pass 9i, lane WK — the review at 360 / 390: the subtitle wrapped
              and left the ▾ alone on a third line). Below 768px the caret is ordered right after the heading, at the line's end, and
              the subtitle takes the next line whole; from 768px the three share one line in reading order, as before. */}
          <span className="text-sm text-muted-foreground max-md:order-2 max-md:basis-full" data-managers-count={onDuty.filter((m) => m.key !== "other").length}>
            {onDuty.filter((m) => m.key !== "other").length === 0 ? "none on duty right now" : `${pluralize(onDuty.filter((m) => m.key !== "other").length, "manager")} on duty`} · their plan, standups and finished work
          </span>
          <span aria-hidden="true" className="ml-auto text-sm text-muted-foreground group-open:rotate-180 max-md:order-1" data-managers-caret="">▾</span>
        </summary>
        <div className="space-y-6 border-t border-border px-4 pb-5 pt-4 sm:px-5">
        <div className="min-w-0">
          {/* The subtitle is the ONE count (managersSubtitle over waitingOnYouCount — the rail's figure), and says where those
              approvals are decided; the scope is the masthead's (it was stated here a second time). */}
          <p className="text-sm text-muted-foreground" data-managers-subtitle="">
            {managersSubtitle({ platform: scope === "platform", canDecide: decide?.canDecide ?? !othersDecide, cards: queue ? queue.actions.length : 0, approvalsPage: decide?.approvalsPage ?? 0 })}
          </p>
          <a href="/dashboard/admin/compliance-ledger" className="mt-1 inline-flex min-h-touch items-center text-sm text-primary underline underline-offset-2">
            Compliance ledger: every message that went out, and why
          </a>
        </div>
      {/* Managers on duty — THE roster (managersOnDuty; its summary tile was deleted in pass 7, lane UH): every pending activity is
          owned by an accountable manager, and a manager with a live session is on duty too. */}
      {/* Each card grows to share the row (wave 159 round QZ pass 7, lane UH — the review at 1440: ~120 px cards on an 1100 px
          row, and one ~185 px card alone on the team lead's; the Card default is a COLUMN, so each card stacked its badge and
          counts into a narrow tower). A row of panel-token cards, each at least 16rem, filling the width between them. */}
      {onDuty.length > 0 && (
        <section className="space-y-3" aria-labelledby="managers-on-duty-heading">
          <h3 id="managers-on-duty-heading" className={CC_H2}>Managers on duty</h3>
          <ul className="flex flex-wrap gap-3">
            {onDuty.map((m) => (
              <li key={m.key} className="flex min-w-0 flex-[1_1_16rem] flex-row flex-wrap items-center gap-2 rounded-panel border border-border bg-card px-4 py-3 shadow-panel" title={(MANAGERS as Record<string, { domain?: string }>)[m.key]?.domain ?? ""} data-on-duty={m.key}>
                <Badge className="bg-slate-900 text-white">{m.label}</Badge>
                <span className="text-sm font-semibold">{m.pending}</span>
                <span className="text-xs text-muted-foreground">pending</span>
                {/* "Overdue" — the rail's own word for slaLevel "breached" (its Overdue chip); never "breached" (lane WC). */}
                {m.breached > 0 && <Badge className="bg-red-100 text-red-800">{m.breached} overdue</Badge>}
                {m.running + m.idle + m.errored > 0 && (
                  <span className="text-xs text-muted-foreground">
                    {[m.running ? `${m.running} running` : null, m.idle ? `${m.idle} idle` : null, m.errored ? `${m.errored} errored` : null].filter(Boolean).join(" · ")}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* THE AI EXECUTIVE STANDUP — the weekly ROI-ranked org plan synthesized across every manager,
          with the single human ask up top. The executive layer above the per-manager P&L. */}
      {data.weeklyExecPlan && data.weeklyExecPlan.moves.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-baseline justify-between gap-3 flex-wrap">
            <h3 className={CC_H2}>AI Executive Standup — your week, ranked by impact</h3>
            {data.weeklyExecPlan.totalKnownImpactCents > 0 && (
              <span className="text-sm font-semibold text-green-700">
                ~${Math.round(data.weeklyExecPlan.totalKnownImpactCents / 100).toLocaleString()} in play
              </span>
            )}
          </div>
          <p className="text-sm text-muted-foreground">{data.weeklyExecPlan.headline}</p>

          {/* The one ask IS one of the ranked moves (lib/intelligence/manager-weekly-exec-plan.ts: the first move that needs a
              person) — marked in place, never printed twice (lane FA: the reviewer read it as a card AND as move 1). Its mark is
              "Needs you first" — the same words as the other moves' "needs you", first (lane WF: "The one ask" read as jargon). */}
          <div className="space-y-2">
            {data.weeklyExecPlan.moves.map((mv) => {
              const chip = execMoveChip(mv)
              const band = chip.tone === "urgent" ? "text-red-700 bg-red-50" : chip.tone === "high" ? "text-red-700 bg-red-50" : chip.tone === "medium" ? "text-amber-700 bg-amber-50" : "text-slate-600 bg-slate-50"
              const isAsk = !!oneAsk && oneAsk.rank === mv.rank && oneAsk.kind === mv.kind
              return (
                <Card key={`${mv.kind}-${mv.rank}-${mv.entityId ?? mv.manager}`} className={"p-3" + (isAsk ? " border-l-4 border-l-indigo-500 bg-indigo-50/50" : "")}>
                  {/* Below sm the urgency chip drops under a full-width title (wave 159 round QZ, lane FR-A — at 360/390 the title
                      was squeezed into a ~110 px column beside "Overdue — act today"). */}
                  <div className="flex flex-wrap items-start gap-3 sm:flex-nowrap">
                    <span className="w-7 h-7 shrink-0 rounded-full bg-slate-900 text-white text-sm font-bold flex items-center justify-center">{mv.rank}</span>
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold">{mv.title}</span>
                        <Badge className="bg-slate-100 text-slate-700">{mv.managerLabel}</Badge>
                        {isAsk ? <Badge className="bg-indigo-600 text-white">Needs you first</Badge> : mv.needsHuman && <Badge className="bg-indigo-100 text-indigo-800">needs you</Badge>}
                      </div>
                      <p className="text-xs text-muted-foreground mt-1">{plainMoveWhy(mv.why)}</p>
                    </div>
                    <div className="basis-full shrink-0 pl-10 sm:basis-auto sm:pl-0">
                      <span className={"inline-block text-xs font-semibold px-2 py-1 rounded " + band} data-move-chip={chip.tone}>{chip.text}</span>
                    </div>
                  </div>
                </Card>
              )
            })}
          </div>
        </section>
      )}

      {/* Manager Daily Standup — the morning roll-call: what each Claude manager did in
          the last 24h and what is waiting on a human. The governed-autonomy report. */}
      {/* WAVE 108D: with the exceptions-first panel leading the page, this per-manager roll-call is
          "handled automatically" detail — collapsed, never removed. */}
      {/* ONE COUNT, ONCE (wave 159 round QZ pass 7, lane UH — the review, owner: "Handled automatically — 0 actions" three times
          on one screen, and "… · 1 manager reporting" beside "2 managers on duty"). The summary names the standup and no number:
          the hero's "Handled automatically" is the count (exceptions-first-panel.tsx), and the managers reporting a standup line
          are not the managers on duty, so a second roster count beside the first was a contradiction. The total that read
          "N items need you" beside the summary is gone too — the rail's figure is that count (DecisionRail, "Decisions for you"),
          and each card below still says its own. A panel in the page's own tokens, like "More insight". */}
      {data.standup.length > 0 && (
        <details className="rounded-panel border border-border bg-card p-4 shadow-panel sm:p-5" open={!data.exceptionsFirst} data-standup="">
          <summary className="cursor-pointer rounded-md font-display text-title font-normal text-vip-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            Manager standup
            {/* On its own line below sm (lane WH — the review at 390: broken two-part disclosure headings). */}
            <span className="block font-sans text-sm text-muted-foreground sm:ml-2 sm:inline" data-summary-subtitle="">what each manager&apos;s area shows today</span>
          </summary>
          <div className="mt-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 text-xs text-muted-foreground">
              {handled
                ? `Each card says what its manager's area shows today. The count beside it is that manager's share of the ${pluralize(handled.count, "action")} recorded ${handled.when}, the same count the top of the page reads.`
                : "Each card says what its manager's area shows today. How many actions were recorded could not be counted in this view."}
            </p>
            <StandupAudioButton />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.standup.map((line) => (
              <Card
                key={line.manager}
                className={"p-4 " + (line.needs_human > 0 ? "border-blue-300 bg-blue-50/40" : "")}
                title={MANAGERS[line.manager]?.domain ?? ""}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <Badge className="bg-slate-900 text-white">{line.label}</Badge>
                  <div className="flex items-center gap-2">
                    {handledBy(line.manager) !== null && (
                      <span className="text-xs text-muted-foreground">{pluralize(handledBy(line.manager) ?? 0, "recorded action")}</span>
                    )}
                    {line.reaped_24h > 0 && (
                      <Badge className="bg-amber-700 text-white" title="Stuck items the manager's reaper caught & escalated">
                        {line.reaped_24h} caught
                      </Badge>
                    )}
                    {/* A seat whose rail is not its to decide (othersDecide) reads what waits, never "need you" (the rail says
                        "Waiting on you: 0"), and gets no "Review …" jump: its rail holds no card to jump to. */}
                    {line.needs_human > 0 && (
                      <Badge className={othersDecide ? "bg-vip-sand text-vip-ink" : "bg-blue-600 text-white"}>{othersDecide ? `${line.needs_human} waiting` : `${line.needs_human} need you`}</Badge>
                    )}
                  </div>
                </div>
                <p className="text-sm text-foreground">{line.headline}</p>
                {line.needs_human > 0 && !othersDecide && (
                  <button
                    type="button"
                    onClick={() => scrollToManagerQueue(line.manager)}
                    className="mt-2 text-xs font-medium text-blue-700 hover:underline"
                  >
                    Review {line.label}&apos;s {pluralize(line.needs_human, "item")} ↓
                  </button>
                )}
              </Card>
            ))}
          </div>
          </div>
        </details>
      )}

      {/* Managers talking — the inter-manager bus made visible: who told whom what,
          and what the addressed manager did about it. Registry-driven identity +
          coordination-kind vocabulary (see manager-talk-feed.tsx). Inside the one fold (lane WF). */}
      <ManagerTalkFeed talk={data.managerTalk ?? []} />

      {/* What the managers did — the completed-work ledger: the third manager story
          (alongside the pending queue + the talking feed). One chronological,
          manager-attributed timeline composed from the per-manager stores. Inside the one fold (lane WF). */}
      <ManagerActivityFeed activity={data.managerActivity ?? []} handled={handled} />
        </div>
      </details>
      </section>

      {/* Command your team (text) — routes through the SAME dispatcher the voice admin uses. */}
      <CommandBar />

      {/* MORE INSIGHT (wave 159 round QZ, lane FA — the reviewer: the page ran on for screens of analytics below the work). The
          board's analytic sections — what the AI team delivered and earned, the twin, the ledgers, benchmarks, people health,
          skills, revenue share, the curriculum, the weekly P&L, the heartbeat and the manager sessions — sit under ONE collapsed
          disclosure. Every one is still rendered and reachable; nothing was deleted. */}
      <details id="more-insight" className="rounded-panel border border-border bg-card p-4 shadow-panel sm:p-5">
        <summary className="cursor-pointer rounded-md font-display text-title font-normal text-vip-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          More insight
          {/* On its own line below sm (lane WH — the review at 390: a broken two-part heading); beside the title from sm up. */}
          <span className="block font-sans text-sm text-muted-foreground sm:ml-2 sm:inline" data-summary-subtitle="">earnings, people, skills, the weekly P&amp;L and the managers&apos; sessions</span>
        </summary>
        <div className="mt-5 space-y-6">
      {/* Unified governed-deliverables rail — every loop's gate proposals in one glance.
          The proof-of-system view: N AI deliverables this week, every one human-approved
          before it shipped. */}
      {data.deliverables && data.deliverables.totals.total > 0 && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>Governed deliverables — last 7 days</h2>
            <span className="text-xs text-muted-foreground">across all manager loops</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Card className="p-4"><div className="text-xs text-muted-foreground">AI deliverables</div><div className="text-2xl font-semibold">{data.deliverables.totals.total}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Awaiting you</div><div className="text-2xl font-semibold text-blue-700">{data.deliverables.totals.proposed + data.deliverables.totals.approved}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Sent to clients</div><div className="text-2xl font-semibold text-green-700">{data.deliverables.totals.sent}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Rejected</div><div className="text-2xl font-semibold">{data.deliverables.totals.rejected}</div></Card>
            <Card className={"p-4 " + (data.deliverables.totals.sent === data.deliverables.totals.sentWithApprover ? "border-green-300 bg-green-50/40" : "border-red-300 bg-red-50/40")}>
              <div className="text-xs text-muted-foreground">Sent w/ human approval</div>
              <div className="text-2xl font-semibold">{data.deliverables.totals.sentWithApprover}/{data.deliverables.totals.sent}</div>
            </Card>
          </div>
          {data.deliverables.byLoop.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {data.deliverables.byLoop.map((l) => (
                <Card key={l.loop} className="px-3 py-1.5 flex items-center gap-2">
                  <span className="text-sm">{l.loop}</span>
                  <Badge className="bg-slate-900 text-white">{l.count}</Badge>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      {/* THE ROI LEDGER — what the AI team EARNED, live. Every number traces to a
          ledger row (attribution credits, calls, live bookings, sent drafts) — the
          software's numbers, measured, not claimed. Silent when nothing earned. */}
      {data.roiLedger && data.roiLedger.headline && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>What your AI team earned</h2>
            <span className="text-xs text-muted-foreground">last {data.roiLedger.periodDays} days · from the ledgers</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="p-4 border-emerald-300 bg-emerald-50/40">
              <div className="text-xs text-muted-foreground">Attributed closed commission</div>
              <div className="text-2xl font-semibold text-emerald-700">
                ${Math.round(data.roiLedger.attributedGciCents / 100).toLocaleString()}
              </div>
              <div className="text-xs text-muted-foreground">{data.roiLedger.attributedDeals} deal{data.roiLedger.attributedDeals === 1 ? "" : "s"} · attribution-weighted</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Calls answered</div>
              <div className="text-2xl font-semibold">{data.roiLedger.callsAnswered}</div>
              <div className="text-xs text-muted-foreground">{data.roiLedger.appointmentsBooked} booked live</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">AI drafts sent</div>
              <div className="text-2xl font-semibold">{data.roiLedger.draftsSent}</div>
              <div className="text-xs text-muted-foreground">written by the team, approved by agents</div>
            </Card>
            <Card className="p-4">
              <div className="text-xs text-muted-foreground">Opt-outs honored</div>
              <div className="text-2xl font-semibold">{data.roiLedger.optOutsHonored}</div>
              <div className="text-xs text-muted-foreground">compliance is a feature</div>
            </Card>
          </div>
          <p className="text-xs text-muted-foreground">{data.roiLedger.headline}</p>
        </section>
      )}

      {/* Wave 106E — THE BROKERAGE TWIN's workforce line: the classified roster (lib/kernel/brokerage-twin.ts
          workforce, evidence + policy threshold on every classification) and the territories whose seller
          demand is rising — the recruiting needs the Missions card holds for approval. Admin-gated page. */}
      {data.brokerageTwin?.workforce && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>Brokerage twin — workforce</h2>
            <span className="text-xs text-muted-foreground">as of {data.brokerageTwin.at.slice(0, 16).replace("T", " ")} · thresholds from {data.brokerageTwin.workforce.thresholdsSource === "policy" ? "tenant policy" : "platform defaults"}</span>
          </div>
          <Card className="p-4 space-y-2">
            <div className="text-sm">
              {data.brokerageTwin.workforce.agents.length} agent{data.brokerageTwin.workforce.agents.length === 1 ? "" : "s"} profiled —{" "}
              {(Object.keys(WORKFORCE_CLASS_LABEL) as Array<keyof typeof WORKFORCE_CLASS_LABEL>)
                .filter((k) => (data.brokerageTwin!.workforce.totals[k] ?? 0) > 0)
                .map((k) => `${data.brokerageTwin!.workforce.totals[k]} ${WORKFORCE_CLASS_LABEL[k]}`)
                .join(" · ") || "no classification met its threshold yet"}
            </div>
            {data.brokerageTwin.workforce.territories.filter((t) => t.trend === "up").length > 0 && (
              <div className="text-xs text-muted-foreground">
                Seller demand rising: {data.brokerageTwin.workforce.territories.filter((t) => t.trend === "up").map((t) => `${t.territory} (${t.sellerContactsPrev30d}→${t.sellerContacts30d} seller leads, ${t.agentsWithHeadroom} serving with headroom${t.luxuryShare30d >= 0.3 ? `, ${Math.round(t.luxuryShare30d * 100)}% luxury` : ""})`).join("; ")} — recruiting needs are held on the Missions card until you approve them.
              </div>
            )}
            {/* The twin's blind spots are stored identifiers (a ledger action, a loader name, a withheld slice) — said here as ONE plain
                sentence; the identifiers ride only in the tooltip, for support (lane FA — the reviewer read the raw names). */}
            {data.brokerageTwin.blindSpots.length > 0 && (
              <div className="text-xs text-muted-foreground" title={data.brokerageTwin.blindSpots.join("\n")}>
                {`Some of what feeds this picture is not recorded yet (${pluralize(data.brokerageTwin.blindSpots.length, "gap")}), so a classification can miss an agent it should include. Hover for the details support needs.`}
              </div>
            )}
            {/* Wave 107D — the what-if engine on this twin (app/actions/twin-scenario.ts; simulation only). */}
            <TwinScenarioPanel territories={data.brokerageTwin.workforce.territories.map((t) => t.territory)} />
          </Card>
        </section>
      )}

      {/* Wave 104A — LEDGER TRUTH: the brokerage's contribution margin derived from the posted
          commission ledger + cost ledgers only (lib/kernel/economic-graph.ts), and how many
          money summaries have drifted from it. Admin-gated page; agents never see margin (§5). */}
      {data.economicGraph && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>Ledger truth — contribution margin</h2>
            <span className="text-xs text-muted-foreground">since {data.economicGraph.since.slice(0, 10)} · {data.economicGraph.closings} closings · from the ledgers{data.economicGraph.measured ? "" : " · a read was refused (floor)"}</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Gross of record</div>
              <div className="text-2xl font-semibold">${Math.round(data.economicGraph.grossCents / 100).toLocaleString()}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Brokerage share</div>
              <div className="text-2xl font-semibold">${Math.round(data.economicGraph.brokerageShareCents / 100).toLocaleString()}</div>
              <div className="text-xs text-muted-foreground">costs + obligations ${Math.round(data.economicGraph.tenantCostCents / 100).toLocaleString()}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Contribution margin</div>
              <div className={`text-2xl font-semibold ${data.economicGraph.contributionMarginCents >= 0 ? "text-green-700" : "text-red-700"}`}>${Math.round(data.economicGraph.contributionMarginCents / 100).toLocaleString()}</div>
            </div>
            <div className="rounded-lg border p-3">
              <div className="text-xs text-muted-foreground">Summaries off the ledger</div>
              <div className={`text-2xl font-semibold ${data.economicGraph.summaryDrifts > 0 ? "text-red-700" : ""}`}>{data.economicGraph.summaryDrifts}</div>
              <div className="text-xs text-muted-foreground">{data.economicGraph.conservationFailures} closings where shares ≠ gross</div>
            </div>
          </div>
        </section>
      )}

      {/* Wave 100A — WHICH reason code / manager / playbook / campaign produced the revenue: closed GCI,
          contracts, appointments and replies credited back to the action ledger (last-touch + all-touch,
          deterministic; lib/intelligence/roi-ledger.ts loadLedgerAttribution). Trace one record in the
          flight recorder (/dashboard/admin/ai-audit). */}
      {data.roiLedger?.ledgerAttribution && data.roiLedger.ledgerAttribution.outcomes > 0 && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>What produced the revenue</h2>
            <span className="text-xs text-muted-foreground">
              {data.roiLedger.ledgerAttribution.credited} of {data.roiLedger.ledgerAttribution.outcomes} outcomes credited to a preceding action · last {data.roiLedger.periodDays} days
            </span>
          </div>
          <div className="grid gap-3 md:grid-cols-6">
            {([
              ["Reason code", data.roiLedger.ledgerAttribution.byReasonCode],
              ["Manager", data.roiLedger.ledgerAttribution.byManager],
              ["Playbook", data.roiLedger.ledgerAttribution.byPlaybook],
              ["Campaign", data.roiLedger.ledgerAttribution.byCampaign],
              ["Experiment arm", data.roiLedger.ledgerAttribution.byExperimentArm ?? []],
              // Wave 107F: strategy + version from ledger detail.strategy (107E activations).
              ["Strategy", data.roiLedger.ledgerAttribution.byStrategy ?? []],
            ] as const).map(([label, rows]) => (
              <Card key={label} className="p-3">
                <div className="text-xs text-muted-foreground mb-1">By {label.toLowerCase()} · last-touch / all-touch</div>
                {rows.length === 0 ? <div className="text-xs text-muted-foreground">nothing credited</div> : rows.map((r) => (
                  <div key={r.key} className="flex justify-between gap-2 text-xs">
                    <span className="truncate" title={r.key}>{r.key}</span>
                    <span className="tabular-nums">${Math.round(r.lastTouchCents / 100).toLocaleString()} / ${Math.round(r.allTouchCents / 100).toLocaleString()}</span>
                  </div>
                ))}
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Wave 107F — privacy-safe network benchmarks beside this brokerage's own numbers (k-anonymous, opt-in contribution). */}
      {data.roiLedger && <NetworkBenchmarksCard />}

      {/* Retention board — the Recruiting Manager's daily flight-risk scores made visible.
          People health beside production: who's trending down and why, before they leave. */}
      {data.retentionBoard && data.retentionBoard.scored > 0 && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>Agent retention board — flight risk</h2>
            <span className="text-xs text-muted-foreground">
              {data.retentionBoard.scored} scored{data.retentionBoard.asOf ? ` · as of ${data.retentionBoard.asOf}` : ""}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Card className={"p-4 " + (data.retentionBoard.atRisk > 0 ? "border-red-300 bg-red-50/40" : "")}>
              <div className="text-xs text-muted-foreground">At risk</div>
              <div className="text-2xl font-semibold text-red-700">{data.retentionBoard.atRisk}</div>
            </Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Watch</div><div className="text-2xl font-semibold text-amber-700">{data.retentionBoard.watch}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Healthy</div><div className="text-2xl font-semibold text-green-700">{data.retentionBoard.healthy}</div></Card>
          </div>
          {/* Save-play effectiveness — did the AI team's retention interventions actually work? */}
          {data.retentionOutcomes && data.retentionOutcomes.total > 0 && (
            <Card className="p-3 flex items-center justify-between gap-3">
              <span className="text-xs text-muted-foreground">Save-play effectiveness ({data.retentionOutcomes.total} intervention{data.retentionOutcomes.total === 1 ? "" : "s"})</span>
              <div className="flex items-center gap-3 text-sm">
                <span className="text-green-700 font-medium">{data.retentionOutcomes.retained} retained</span>
                <span className="text-red-700 font-medium">{data.retentionOutcomes.lost} lost</span>
                <span className="text-muted-foreground">{data.retentionOutcomes.pending} pending</span>
                {/* Unresolved past the settle window — still open, no longer "still working". */}
                {data.retentionOutcomes.aging > 0 && (
                  <span className="text-amber-700 font-medium">{data.retentionOutcomes.aging} aging</span>
                )}
                {data.retentionOutcomes.winRate !== null && (
                  <Badge className="bg-green-700 text-white">{Math.round(data.retentionOutcomes.winRate * 100)}% win rate</Badge>
                )}
              </div>
            </Card>
          )}
          {data.retentionBoard.agents.length > 0 && (
            <div className="space-y-1.5">
              {data.retentionBoard.agents.map((a) => {
                const risky = a.tier === "at_risk" || a.tier === "critical"
                return (
                  <Card key={a.agentId} className={"p-3 flex items-start justify-between gap-3 " + (risky ? "border-red-200" : "")}>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-medium truncate">{a.name}</span>
                        <Badge className={risky ? "bg-red-600 text-white" : a.tier === "watch" ? "bg-amber-700 text-white" : "bg-slate-900 text-white"}>{labelOf(RETENTION_TIER_LABEL, a.tier)}</Badge>
                        {a.trend && a.trend !== "stable" && (
                          <span className={"text-[11px] font-medium " + (a.trend === "declining" ? "text-red-700" : "text-green-700")}>
                            {a.trend === "declining" ? "▼ declining" : "▲ improving"}
                            {/* HOW FAR, not only which way — agent_retention_scores.previous_score.
                                A −2 drift and a −30 collapse both read as "declining" before this. */}
                            {a.delta !== null ? ` ${a.delta > 0 ? "+" : ""}${a.delta}` : ""}
                          </span>
                        )}
                      </div>
                      {a.drivers.length > 0 && (
                        <p className="text-xs text-muted-foreground truncate">
                          {a.drivers.join(" · ")}
                          {/* HOW WEAK — the radar's stored signal_breakdown, the only
                              place the driver labels' magnitude lives. */}
                          {a.weakestSignal ? ` · weakest ${a.weakestSignal.key} ${a.weakestSignal.score}/100` : ""}
                        </p>
                      )}
                      {/* WAVE 89 (lane 89C) — SUPPORT SUGGESTED: what the broker can do about each
                          driving signal (agent_retention_scores.support_suggested). Broker/team-lead
                          facing only; the agent never sees this board. */}
                      {a.supportSuggested.length > 0 && (
                        <ul className="mt-1 space-y-0.5">
                          {a.supportSuggested.slice(0, 3).map((s) => (
                            <li key={s} className="text-xs text-amber-800">Support suggested — {s}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                    <span className="text-lg font-semibold shrink-0">{a.score}<span className="text-xs text-muted-foreground">/100</span></span>
                  </Card>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Skill-freshness board — the education loop made visible. Team competency at a glance:
          who has a stale skill and in what, so the manager keeps everyone sharp (not just onboarded once). */}
      {data.skillBoard && data.skillBoard.scored > 0 && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>Skill freshness — keep the team sharp</h2>
            <span className="text-xs text-muted-foreground">{pluralize(data.skillBoard.scored, "agent")}</span>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Card className={"p-4 " + (data.skillBoard.needRefresh > 0 ? "border-amber-300 bg-amber-50/40" : "")}>
              <div className="text-xs text-muted-foreground">Need a refresher</div>
              <div className="text-2xl font-semibold text-amber-700">{data.skillBoard.needRefresh}</div>
            </Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Unproven</div><div className="text-2xl font-semibold text-slate-700">{data.skillBoard.unproven}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Sharp</div><div className="text-2xl font-semibold text-green-700">{data.skillBoard.sharp}</div></Card>
          </div>
          {data.skillBoard.agents.length > 0 && (
            <div className="space-y-1.5">
              {data.skillBoard.agents.map((a) => (
                <Card key={a.agentId} className={"p-3 grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 " + (a.worst === "stale" ? "border-amber-200" : "")}>
                  <span className="text-sm font-medium break-words">{a.name}</span>
                  <Badge className={"justify-self-end " + (a.worst === "stale" ? "bg-amber-700 text-white" : a.worst === "untested" ? "bg-slate-500 text-white" : "bg-slate-900 text-white")}>{a.worst === "untested" ? "unproven" : a.worst}</Badge>
                  <span className="col-span-2 text-xs text-muted-foreground break-words">{a.areas.join(" · ")}</span>
                </Card>
              ))}
            </div>
          )}
          {/* Competency gaps (wave 103) — the evidence-scored read beside freshness: who scores at or
              below the gap line, on what, so the manager's 1:1 and the curriculum target the same gap. */}
          {data.skillBoard.competency && data.skillBoard.competency.scored > 0 && (
            <Card className={"p-3 space-y-1.5 " + (data.skillBoard.competency.withGaps > 0 ? "border-amber-200" : "")}>
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-medium">Competency gaps</span>
                <span className="text-xs text-muted-foreground">
                  {data.skillBoard.competency.withGaps} of {pluralize(data.skillBoard.competency.scored, "agent")}
                  {data.skillBoard.competency.topGap ? ` · most common: ${data.skillBoard.competency.topGap}` : ""}
                </span>
              </div>
              {data.skillBoard.competency.agents.map((a) => (
                <div key={a.agentId} className="flex flex-col gap-0.5 text-xs sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <span className="font-medium break-words">{a.name}{a.overall != null ? ` · ${a.overall}/100` : ""}</span>
                  <span className="text-muted-foreground break-words sm:text-right">{a.gaps.join(" · ")}</span>
                </div>
              ))}
            </Card>
          )}
        </section>
      )}

      {/* Revenue-share board — the agent-to-agent recruiting growth engine. The passive income the
          network pays out + who earns it + how deep their downline runs (the eXp/REAL flywheel). */}
      {data.revenueShareBoard && (data.revenueShareBoard.totalShared > 0 || data.revenueShareBoard.activeRelationships > 0) && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>Revenue share — the recruiting growth engine</h2>
            <span className="text-xs text-muted-foreground">trailing 12 months</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Card className="p-4"><div className="text-xs text-muted-foreground">Shared to sponsors</div><div className="text-2xl font-semibold text-green-700">${Math.round(data.revenueShareBoard.totalShared).toLocaleString()}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Paid</div><div className="text-2xl font-semibold">${Math.round(data.revenueShareBoard.paidShared).toLocaleString()}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Pending</div><div className="text-2xl font-semibold text-amber-700">${Math.round(data.revenueShareBoard.pendingShared).toLocaleString()}</div></Card>
            <Card className="p-4"><div className="text-xs text-muted-foreground">Active sponsorships</div><div className="text-2xl font-semibold">{data.revenueShareBoard.activeRelationships}</div></Card>
          </div>
          {data.revenueShareBoard.earners.length > 0 && (
            <div className="space-y-1.5">
              {data.revenueShareBoard.earners.map((e) => (
                <Card key={e.agentId} className="p-3 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="text-sm font-medium truncate">{e.name}</span>
                    {e.downlineSize > 0 && <Badge className="bg-slate-900 text-white">{e.downlineSize} in downline</Badge>}
                  </div>
                  <span className="text-lg font-semibold shrink-0 text-green-700">${Math.round(e.earned).toLocaleString()}</span>
                </Card>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Curriculum board — the OS teaching itself to teach. Courses the AI authored from real,
          recurring knowledge gaps, awaiting a human publish (grounded in evidence, not generic material). */}
      {data.curriculumBoard && data.curriculumBoard.pending > 0 && (
        <section className="space-y-2">
          <div className="flex items-baseline justify-between">
            <h2 className={CC_H2}>AI-authored curriculum — pending review</h2>
            <span className="text-xs text-muted-foreground">{data.curriculumBoard.pending} draft{data.curriculumBoard.pending === 1 ? "" : "s"} from real knowledge gaps</span>
          </div>
          <div className="space-y-1.5">
            {data.curriculumBoard.drafts.map((d) => (
              <Card key={d.id} className="p-3">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium truncate">{d.title}</span>
                  <div className="flex items-center gap-2 shrink-0">
                    {d.category && <Badge className="bg-slate-900 text-white">{labelOf(CURRICULUM_CATEGORY_LABEL, d.category)}</Badge>}
                    <span className="text-xs text-muted-foreground">{d.lessonCount} lesson{d.lessonCount === 1 ? "" : "s"} · {d.quizCount} quiz</span>
                  </div>
                </div>
                {d.rationale && <p className="text-xs text-muted-foreground mt-1 truncate">{d.rationale}</p>}
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Manager Weekly P&L — the outcome layer: what each manager PRODUCED this week
          vs the prior week. Proves the AI workforce moves the business, not just acts. */}
      {data.weeklyPnl.length > 0 && (
        <section className="space-y-2">
          <h2 className={CC_H2}>Manager weekly P&amp;L — production vs last week</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {data.weeklyPnl.map((card) => (
              <Card key={card.manager} className="p-4" title={MANAGERS[card.manager]?.domain ?? ""}>
                <div className="mb-2">
                  <Badge className="bg-slate-900 text-white">{card.label}</Badge>
                </div>
                <p className="text-sm text-foreground mb-3">{card.headline}</p>
                <div className="space-y-1.5">
                  {card.metrics.map((m) => {
                    const display = m.unit === "currency" ? `$${Math.round(m.value).toLocaleString()}` : String(m.value)
                    const up = m.deltaPct !== null && m.deltaPct > 0
                    const down = m.deltaPct !== null && m.deltaPct < 0
                    return (
                      <div key={m.label} className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">{m.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold">{display}</span>
                          {m.deltaPct === null ? (
                            <span className="text-[11px] text-muted-foreground" title="No prior-week baseline">new</span>
                          ) : (
                            <span
                              className={
                                "text-[11px] font-medium " +
                                (up ? "text-green-700" : down ? "text-red-700" : "text-muted-foreground")
                              }
                              title={`Prior week: ${m.unit === "currency" ? "$" + Math.round(m.prior).toLocaleString() : m.prior}`}
                            >
                              {up ? "▲" : down ? "▼" : "—"} {Math.abs(m.deltaPct)}%
                            </span>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* Heartbeat — every scheduled loop that ran is owned by an accountable manager
          (resolveCronManager). The cron owner had no product reader before this. */}
      {(data.cronOwners ?? []).length > 0 && (
        <section className="space-y-2">
          <h2 className={CC_H2}>Heartbeat — who runs each loop</h2>
          <div className="flex flex-wrap gap-2">
            {data.cronOwners.map((c) => (
              <Card key={c.cronPath} className="px-3 py-2 flex items-center gap-2" title={`${c.cronPath} · ${MANAGERS[c.managerKey]?.domain ?? ""}`}>
                <Badge className="bg-slate-900 text-white">{c.managerLabel}</Badge>
                <span className="text-sm">{c.cronName}</span>
                <Badge className={c.status === "failed" ? "bg-red-100 text-red-800" : c.status === "running" ? "bg-amber-100 text-amber-800" : "bg-emerald-100 text-emerald-800"}>
                  {labelOf(CRON_STATUS_LABEL, c.status ?? "unknown")}
                </Badge>
                {c.startedAt && (
                  <span className="text-xs text-muted-foreground">{new Date(c.startedAt).toLocaleString()}</span>
                )}
              </Card>
            ))}
          </div>
        </section>
      )}

      {/* WAVE 159 (round Z, lane ZC) — TOMBSTONE: the approval queue that stood here MOVED, whole, to the decision rail —
          DecisionRail in this file (section id="approval-queue"), which page.tsx mounts in the exceptions-first panel's rail
          slot so the decisions sit beside the work. Same door (approveAgentAction / rejectAgentAction), same held-message
          totals and paging, same per-queue previews; the card now also says why, how fresh, who owns it and by when. */}

      {/* Sessions — with the status filter + per-session drill-down merged from
          the retired /api/admin/agents/sessions route (§1.1): last-message
          preview on the row, and a click opens the rubric-evaluation drawer. */}
      <SessionsSection sessions={data.sessions} />
        </div>
      </details>
    </div>
  )
}

// TOMBSTONE — `Stat` (the board's summary tile) was DELETED with the tile row it drew (wave 159 round QZ pass 7, lane UH): it had
// no other caller. The tiles' numbers live on in the survivors named where the row stood (CommandCenterClient, "TOMBSTONE — the
// five summary tiles", :188); the page's one stat tile style is the panel's "At a glance" list (exceptions-first-panel.tsx:518 `stats`).

/** The status vocabulary offered as filters — "active" = running+idle (the
 *  actionable pair the retired route defaulted to), "all" = everything. The
 *  filter is over the loaded window (the page's limit), not a re-query. */
const SESSION_FILTERS = ["all", "active", "running", "idle", "terminated", "error"] as const
type SessionFilter = (typeof SESSION_FILTERS)[number]

function SessionsSection({ sessions }: { sessions: CommandCenterSession[] }) {
  const [filter, setFilter] = useState<SessionFilter>("all")
  const filtered = sessions.filter((s) =>
    filter === "all" ? true : filter === "active" ? s.status === "running" || s.status === "idle" : s.status === filter,
  )
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h2 className={CC_H2}>Manager sessions</h2>
        <div className="flex flex-wrap gap-1.5">
          {SESSION_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={
                // A finger-sized target (wave 159 round QZ, lane R1 — the six filters were ~20 px tall at 390).
                "inline-flex min-h-9 items-center rounded-full border px-3 text-xs " +
                (filter === f ? "bg-slate-900 text-white border-slate-900" : "text-muted-foreground hover:bg-muted")
              }
            >
              {f}
            </button>
          ))}
        </div>
      </div>
      {sessions.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">No managed-agent sessions yet.</Card>
      ) : filtered.length === 0 ? (
        <Card className="p-6 text-sm text-muted-foreground">
          No {filter} session in the loaded window ({sessions.length} loaded).
        </Card>
      ) : (
        <div className="space-y-2">{filtered.map((s) => <SessionRow key={s.id} session={s} />)}</div>
      )}
    </section>
  )
}

function SessionRow({ session }: { session: CommandCenterSession }) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [detail, setDetail] = useState<ManagerSessionDetail | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next && !detail && !loading) {
      setLoading(true)
      setError(null)
      try {
        const res = await getManagerSessionDetail(session.id)
        if (res.ok) setDetail(res.detail)
        else setError(res.error)
      } catch {
        setError("The session detail read failed to run.")
      } finally {
        setLoading(false)
      }
    }
  }

  return (
    <Card className="p-4">
      <button type="button" onClick={toggle} className="w-full text-left flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="font-medium">{managerLabelForKind(session.agentKind)}</div>
          <div className="text-xs text-muted-foreground">
            {labelOf(ENTITY_LABEL, session.entityType, "Record")} · last event {timeAgo(session.lastEventAt)}
          </div>
          {session.lastAgentMessage && (
            <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
              &ldquo;{session.lastAgentMessage}&rdquo;
            </p>
          )}
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Badge className={SESSION_BADGE[session.status] ?? "bg-slate-100 text-slate-700"}>{labelOf(SESSION_STATUS_LABEL, session.status)}</Badge>
          <span className="text-xs text-muted-foreground">{open ? "▲" : "▼"}</span>
        </div>
      </button>

      {open && (
        <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-3">
          {loading && <p className="text-xs text-muted-foreground">Loading session detail…</p>}
          {error && <p className="text-xs text-red-600">Could not load this session: {error}</p>}
          {detail && (
            <>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                {detail.model && <span>model: <span className="font-medium text-foreground">{detail.model}</span></span>}
                {detail.agentKind && <span>manager: {managerLabelForKind(detail.agentKind)}</span>}
                {detail.anthropicAgentId && <span>agent: {detail.anthropicAgentId.slice(0, 18)}…</span>}
                {detail.stopReason && <span>stop reason: {detail.stopReason}</span>}
                {detail.endedAt && <span>ended {timeAgo(detail.endedAt)}</span>}
              </div>
              {detail.lastAgentMessage && (
                <p className="text-sm whitespace-pre-wrap max-h-40 overflow-auto">{detail.lastAgentMessage}</p>
              )}
              <div>
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                  Rubric evaluations {detail.evaluations.length > 0 ? `(${detail.evaluations.length})` : ""}
                </div>
                {detail.evaluations.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    No outcome evaluation has been recorded for this session yet.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {detail.evaluations.map((e) => (
                      <li key={e.iteration} className="rounded border bg-background p-2">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Badge className={e.result === "pass" ? "bg-green-100 text-green-800" : e.result === "fail" ? "bg-red-100 text-red-800" : "bg-slate-100 text-slate-700"}>
                            iter {e.iteration} · {e.result}
                          </Badge>
                          <span className="text-muted-foreground">
                            {e.inputTokens.toLocaleString()} in / {e.outputTokens.toLocaleString()} out
                            {e.cacheReadInputTokens > 0 ? ` (+${e.cacheReadInputTokens.toLocaleString()} cached)` : ""}
                          </span>
                          {e.evaluatedAt && <span className="text-muted-foreground">{timeAgo(e.evaluatedAt)}</span>}
                        </div>
                        {e.explanation && <p className="mt-1 text-xs text-muted-foreground">{e.explanation}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground mb-1">
                  Client messages drafted {detail.clientMessages.length > 0 ? `(${detail.clientMessages.length})` : ""}
                </div>
                {detail.clientMessages.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    This session has not drafted a client message.
                  </p>
                ) : (
                  <ul className="space-y-1.5">
                    {detail.clientMessages.map((m) => (
                      <li key={m.id} className="rounded border bg-background p-2 text-xs">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge className="bg-slate-100 text-slate-700">{labelOf(MESSAGE_STATUS_LABEL, m.status ?? "proposed")}</Badge>
                          <span className="text-muted-foreground">
                            {labelOf(AUDIENCE_LABEL, m.audience ?? "client")} · {labelOf(CHANNEL_LABEL, m.channel ?? "portal")}
                          </span>
                          {m.proposedAt && <span className="text-muted-foreground">{timeAgo(m.proposedAt)}</span>}
                        </div>
                        {m.subject && <p className="mt-1 truncate">{m.subject}</p>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Card>
  )
}

/**
 * Gate-2 preview: the ACTUAL finished product the human is releasing — the
 * rendered section videos + the announcement email — so "Approve" means
 * "release this real thing", not "approve an intent".
 */
function DeliveryPreview({ input }: { input: Record<string, unknown> }) {
  const [showEmail, setShowEmail] = useState(false)
  const videos = Array.isArray(input.video_renders) ? (input.video_renders as Array<{ section_key: string; title: string; output_url: string; thumbnail_url: string | null }>) : []
  const email = (input.email ?? {}) as { subject?: string; preview_text?: string; preview_html?: string }
  const appt = input.appointment_at as string | null
  // "audience" is the proposer's own key (lib/listing-presentation/prelisting-delivery.ts,
  // same name the email composer takes). Rows proposed before the key existed have no
  // `audience` and fall through to the seller wording — the pre-existing behaviour, so
  // no back-fill migration is needed.
  const buyer = input.audience === "buyer"

  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-3">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Review before releasing to the {buyer ? "buyer" : "seller"}</div>

      {videos.length > 0 && (
        <div>
          <div className="text-xs font-medium mb-1">{videos.length} finished video{videos.length === 1 ? "" : "s"}</div>
          <div className="flex flex-wrap gap-2">
            {videos.map((v) => (
              <a key={v.section_key} href={v.output_url} target="_blank" rel="noreferrer"
                 className="block w-32 rounded border overflow-hidden hover:ring-2 hover:ring-amber-400">
                {v.thumbnail_url
                  ? <img src={v.thumbnail_url} alt={v.title} className="w-full h-20 object-cover" />
                  : <div className="w-full h-20 bg-slate-200 flex items-center justify-center text-xs text-slate-500">▶ video</div>}
                <div className="px-1.5 py-1 text-[11px] truncate">{v.title}</div>
              </a>
            ))}
          </div>
        </div>
      )}

      {email.subject && (
        <div>
          <div className="text-xs font-medium">Announcement email</div>
          <div className="text-sm">{email.subject}</div>
          {email.preview_text && <div className="text-xs text-muted-foreground">{email.preview_text}</div>}
          {email.preview_html && (
            <>
              <button type="button" onClick={() => setShowEmail((s) => !s)}
                      className="text-xs text-blue-600 hover:underline mt-1">
                {showEmail ? "Hide email preview" : "Preview email"}
              </button>
              {showEmail && (
                <iframe title="email preview" sandbox="" srcDoc={email.preview_html}
                        className="mt-2 w-full h-56 rounded border bg-white" />
              )}
            </>
          )}
        </div>
      )}

      {appt && <div className="text-[11px] text-muted-foreground">{buyer ? "Buyer consultation" : "Seller appointment"}: {new Date(appt).toLocaleString()}</div>}
    </div>
  )
}

/**
 * Social preview: the ACTUAL creative + caption that will post to a public feed.
 * Approving here is "publish this to the public", so the operator sees the media
 * and copy, not just an action name.
 */
function SocialPreview({ input }: { input: Record<string, unknown> }) {
  const content = (input.content as string | null) ?? ""
  const media = Array.isArray(input.media_urls) ? (input.media_urls as string[]) : []
  const hashtags = Array.isArray(input.hashtags) ? (input.hashtags as string[]) : []
  const platform = String(input.platform ?? "social")
  const scheduledFor = input.scheduled_for as string | null
  const isVideo = (u: string) => /\.(mp4|mov|webm)(\?|$)/i.test(u)

  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-2">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>Review before posting publicly</span>
        <Badge className="bg-sky-100 text-sky-800">{platform === "all" ? "every connected platform" : platform}</Badge>
      </div>
      {media.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {media.map((u, i) => (
            isVideo(u)
              ? <video key={i} src={u} controls className="w-40 h-24 rounded border object-cover bg-black" />
              : <a key={i} href={u} target="_blank" rel="noreferrer"><img src={u} alt="" className="w-40 h-24 rounded border object-cover" /></a>
          ))}
        </div>
      )}
      {content && <p className="text-sm whitespace-pre-wrap">{content}</p>}
      {hashtags.length > 0 && <p className="text-xs text-sky-700">{hashtags.map((h) => (h.startsWith("#") ? h : `#${h}`)).join(" ")}</p>}
      {scheduledFor && <div className="text-[11px] text-muted-foreground">Scheduled to post: {new Date(scheduledFor).toLocaleString()}</div>}
    </div>
  )
}

/** PURE — the body a newsletter card can show, and whether all of it reached the card (wave 159 round QZ pass 8, lane VE).
 *  `body_text` is the issue as a person reads it (lib/kernel/approval-sources.ts — newsletterReadingText over the content the
 *  page already loads); an older payload without it falls back to `content_preview`, which is whole only when it was not cut. */
function newsletterBodyOf(input: Record<string, unknown>): { text: string; whole: boolean } {
  const reading = typeof input.body_text === "string" ? input.body_text.trim() : null
  if (reading !== null) return { text: reading, whole: !!reading && input.body_truncated !== true }
  const preview = typeof input.content_preview === "string" ? input.content_preview.trim() : ""
  return { text: preview, whole: !!preview && !preview.endsWith("…") }
}

/** Why Approve is held on a newsletter card: its body is not on the card, or not all of it. Null when the whole body is shown.
 *  The hold is THE ONE rule the approve transition also asks (lib/kernel/newsletter/section-types.ts newsletterUnreadHold —
 *  owner ruling OI-P7-9, lane YF); these are its words on the card. */
function newsletterUnseenReason(input: Record<string, unknown>): string | null {
  const hold = newsletterUnreadHold(newsletterBodyOf(input))
  if (hold === "no_body") return "Approve is held: no body is stored for this issue, so there is nothing to read before it emails your subscribers. You can still reject it."
  if (hold === "past_reading_cap") return "Approve is held: this issue is longer than this card can show in full, and nothing is approved unread. You can still reject it."
  return null
}

/** PURE — THE EXCERPT A READER WOULD STOP AT (wave 159 round QZ pass 9f, lane WH — the review, owner at 768: the preview was cut
 *  mid-word, "pre-approv…", by a six-line CSS clamp that knows nothing of words). Whole paragraphs from the top while they fit the
 *  card's budget (the same budget that made the body "long": 360 characters, six lines); when even the first paragraph does not
 *  fit, its whole sentences, else its whole words with an ellipsis. Never a part of a word. `cut` says whether anything was left
 *  out — the "Read the whole newsletter" toggle shows the rest. */
function newsletterExcerpt(text: string, budget = 360, maxLines = 6): { text: string; cut: boolean } {
  const fits = (t: string) => t.length <= budget && t.split("\n").length <= maxLines
  if (fits(text)) return { text, cut: false }
  const paragraphs = text.split(/\n{2,}/)
  let out = ""
  for (const p of paragraphs) {
    const next = out ? `${out}\n\n${p}` : p
    if (!fits(next)) break
    out = next
  }
  if (out) return { text: out, cut: true }
  const first = (paragraphs[0] ?? "").split("\n").slice(0, maxLines).join("\n")
  const head = first.slice(0, budget)
  // A sentence ends at ".", "!" or "?" followed by a space or the end of the paragraph — read one character past the cut, so the
  // point inside "3.5" is never taken for a full stop.
  const sentences = /^[\s\S]*[.!?](?=\s)/.exec(`${first.slice(0, budget + 1)}${first.length <= budget ? " " : ""}`)?.[0] ?? ""
  if (sentences.length >= budget / 3) return { text: sentences, cut: true }
  const atBoundary = head.length >= first.length || /\s/.test(first.charAt(head.length))
  const words = (atBoundary ? head : head.replace(/\s+\S*$/, "")).trimEnd()
  return { text: `${words || head.trimEnd()}…`, cut: true }
}

/** Newsletter preview: the subject and the BODY the operator is releasing to subscribers — an excerpt first, the whole issue one
 *  press away (wave 159 round QZ pass 8, lane VE — the review: the card asked the approver to review the body and showed only
 *  the subject, beside a live Approve button). A card whose body is missing or cut says so, and its Approve is held
 *  (newsletterUnseenReason — DecisionCard). */
function NewsletterPreview({ input, bodyId }: { input: Record<string, unknown>; bodyId: string }) {
  const subject = (input.subject_line as string | null) ?? ""
  const body = newsletterBodyOf(input)
  const sendDate = input.send_date as string | null
  const ai = !!input.is_ai_generated
  const excerpt = newsletterExcerpt(body.text)
  const long = excerpt.cut
  const [whole, setWhole] = useState(false)
  // THE CARD'S SPACING AND BODY COLOUR (wave 159 round QZ pass 9k, lane WK2 — the review, team lead at 390: "the newsletter preview
  // is tightly set small grey and green text with almost no separation between title, subject, body and compliance line"). The
  // preview reads like the card's own message box (the client message's: a rounded-xl panel on the page background, space-y-2):
  // the subject and the body in the body colour, the body at a reading line height, the send date at the caption size (never
  // under it). Same words, same parts, same order.
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-border bg-background p-3.5 sm:p-4" data-newsletter-body={body.text ? (body.whole ? "whole" : "cut") : "missing"}>
      <div className="flex flex-wrap items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>Review before emailing subscribers</span>
        {ai && <Badge className="bg-emerald-100 text-emerald-800">AI-drafted</Badge>}
      </div>
      {subject && <div className="text-sm font-medium text-foreground" data-newsletter-subject="">Subject: {subject}</div>}
      {body.text ? (
        <>
          <p id={bodyId} className="whitespace-pre-wrap text-sm leading-relaxed text-foreground" data-newsletter-excerpt={long && !whole ? "" : undefined}>{long && !whole ? excerpt.text : body.text}</p>
          {long ? (
            // A READABLE TARGET (wave 159 round QZ pass 9i, lane WK — the review: a thin 12px link): 44px tall and body-sized words.
            <button type="button" onClick={() => setWhole((v) => !v)} aria-expanded={whole} aria-controls={bodyId} className={`inline-flex min-h-touch items-center rounded-md text-sm font-medium text-primary underline underline-offset-4 ${RAIL_FOCUS}`}>
              {whole ? "Show less" : "Read the whole newsletter"}
            </button>
          ) : null}
          {!body.whole ? <p className="text-xs text-muted-foreground">This is not the whole issue — it is longer than this card can show.</p> : null}
        </>
      ) : (
        <p className="text-sm text-muted-foreground">No body is stored for this issue — only its subject.</p>
      )}
      {sendDate && <div className="text-xs text-muted-foreground">Scheduled to send: {new Date(sendDate).toLocaleString()}</div>}
    </div>
  )
}

/** Direct-mail preview: the rendered design + copy for the whole campaign (one approval per campaign). */
function DirectMailPreview({ input }: { input: Record<string, unknown> }) {
  const design = (input.design_url as string | null) ?? null
  const copy = (input.copy_text as string | null) ?? ""
  const pieceType = (input.piece_type as string | null) ?? "mail"
  const quantity = input.quantity as number | null
  const audience = (input.target_audience as string | null) ?? null
  const mailingDate = input.mailing_date as string | null
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-2">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>Review before it prints + mails</span>
        <Badge className="bg-amber-100 text-amber-900">{pieceType}{quantity ? ` · ${quantity} pieces` : ""}</Badge>
      </div>
      {design && <a href={design} target="_blank" rel="noreferrer"><img src={design} alt="mail design" className="w-56 rounded border" /></a>}
      {copy && <p className="text-sm whitespace-pre-wrap">{copy}</p>}
      {audience && <div className="text-[11px] text-muted-foreground">Audience: {audience}</div>}
      {mailingDate && <div className="text-[11px] text-muted-foreground">Mailing date: {new Date(mailingDate).toLocaleString()}</div>}
    </div>
  )
}

/** Ads Manager action: the spend move the operator is authorizing (launch/pause/budget). */
function AdActionPreview({ input, actionType }: { input: Record<string, unknown>; actionType: string }) {
  const newBudget = input.new_daily_budget as number | null
  const label: Record<string, string> = {
    launch_ad_campaign: "Launch campaign", pause_ad_campaign: "Pause campaign",
    shift_ad_budget: "Shift daily budget", scale_ad_creative: "Scale winning campaign",
  }
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-1">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>Authorize this ad-spend action</span>
        <Badge className="bg-rose-100 text-rose-800">{label[actionType] ?? actionType}</Badge>
      </div>
      {newBudget != null && <div className="text-sm font-medium">New daily budget: ${newBudget}/day</div>}
      <div className="text-[11px] text-muted-foreground">Spend moves only on your approval, and the server caps it.</div>
    </div>
  )
}

/** Ad creative: the headline/copy/CTA that will run as a paid ad. */
function AdCreativePreview({ input }: { input: Record<string, unknown> }) {
  const headline = (input.headline as string | null) ?? ""
  const primary = (input.primary_text as string | null) ?? ""
  // The ONE CTA label (lib/ads/ad-creator-types.ts adCallToActionLabel — wave 159 round QZ, lane SF): "Sign up", never "SIGN_UP".
  const cta = adCallToActionLabel(typeof input.call_to_action === "string" ? input.call_to_action : null) ?? ""
  const media = (input.media_asset_url as string | null) ?? null
  const dest = (input.destination_url as string | null) ?? null
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-2">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Review before it runs as a paid ad</div>
      {media && <a href={media} target="_blank" rel="noreferrer"><img src={media} alt="ad creative" className="w-56 rounded border" /></a>}
      {headline && <div className="text-sm font-semibold">{headline}</div>}
      {primary && <p className="text-sm whitespace-pre-wrap">{primary}</p>}
      {/* The landing address WRAPS (wave 159 round QZ pass 7, lane UH — the review at 360 / 390: "https://larkhaven.example/h…"
          cut mid-word, so the reviewer could not see where the paid ad sends people before approving its spend). */}
      <div className="flex flex-wrap items-center gap-2 text-xs">
        {cta && <Badge className="bg-pink-100 text-pink-800">{cta}</Badge>}
        {dest && <a href={dest} target="_blank" rel="noreferrer" className="min-w-0 break-all text-blue-600 hover:underline" data-ad-destination="">{dest}</a>}
      </div>
    </div>
  )
}

/** Predicted-seller auto-touch: the outreach to a likely-to-list homeowner. */
function PredictiveTouchPreview({ input }: { input: Record<string, unknown> }) {
  const subject = input.subject as string | null, body = input.body as string | null
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-1">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>Review before it reaches the homeowner</span>
        <Badge className="bg-teal-100 text-teal-800">{labelOf(CHANNEL_LABEL, typeof input.channel === "string" ? input.channel : null, "Outreach")} · likely-to-sell score {String(input.pls_score ?? "not scored")}</Badge>
      </div>
      {!!subject && <div className="text-sm font-medium">{subject}</div>}
      {!!body ? <p className="text-sm whitespace-pre-wrap">{body}</p> : <p className="text-xs text-muted-foreground italic">Message is AI-drafted at send time; approving queues it (compliance-checked before it goes out).</p>}
    </div>
  )
}
/** Deal at-risk task: an item the agent must resolve to keep the transaction on track. */
function TransactionTaskPreview({ input }: { input: Record<string, unknown> }) {
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-1">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>At-risk on a transaction</span>
        {!!input.severity && <Badge className="bg-red-100 text-red-800">{labelOf(SEVERITY_LABEL, String(input.severity))}</Badge>}
      </div>
      {!!input.headline && <div className="text-sm font-medium">{String(input.headline)}</div>}
      {!!input.detail && <p className="text-sm whitespace-pre-wrap">{String(input.detail)}</p>}
      <div className="text-[11px] text-muted-foreground">
        {!!input.suggested_recipient && <>Recipient: {String(input.suggested_recipient)} · </>}
        {!!input.due_date && <>Due {new Date(String(input.due_date)).toLocaleDateString()}</>}
      </div>
    </div>
  )
}

/** Autopilot follow-up: a scheduled reminder (e.g. open-house check-in) the agent does or skips. */
function FollowupPreview({ input }: { input: Record<string, unknown> }) {
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-1">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>Scheduled follow-up</span>
        {!!input.priority && <Badge className="bg-cyan-100 text-cyan-800">{labelOf(PRIORITY_LABEL, String(input.priority))}</Badge>}
      </div>
      {!!input.title && <div className="text-sm font-medium">{String(input.title)}</div>}
      {!!input.description && <p className="text-sm whitespace-pre-wrap">{String(input.description)}</p>}
      {!!input.scheduled_for && <div className="text-[11px] text-muted-foreground">Due {new Date(String(input.scheduled_for)).toLocaleString()}</div>}
    </div>
  )
}

function SmartTaskPreview({ input }: { input: Record<string, unknown> }) {
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-1">
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
        <span>Open deal to-do</span>
        {!!input.priority && <Badge className="bg-red-50 text-red-700">{labelOf(PRIORITY_LABEL, String(input.priority))}</Badge>}
        {!!input.ai_generated && <Badge className="bg-purple-100 text-purple-800">AI-suggested</Badge>}
      </div>
      {!!input.title && <div className="text-sm font-medium">{String(input.title)}</div>}
      {!!input.description && <p className="text-sm whitespace-pre-wrap">{String(input.description)}</p>}
      <div className="text-[11px] text-muted-foreground">
        {!!input.category && <>{labelOf(TASK_CATEGORY_LABEL, String(input.category))} · </>}
        {!!input.assigned_to && <>Assigned: {String(input.assigned_to)} · </>}
        {!!input.due_date && <>Due {new Date(String(input.due_date)).toLocaleDateString()}</>}
      </div>
    </div>
  )
}

/** Blog post: the SEO article copy reviewed before it publishes to the site. */
function BlogPreview({ input }: { input: Record<string, unknown> }) {
  const img = (input.featured_image_url as string | null) ?? null
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-2">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Review before it publishes to your site</div>
      {img && <a href={img} target="_blank" rel="noreferrer"><img src={img} alt="" className="w-56 rounded border" /></a>}
      {!!input.title && <div className="text-sm font-semibold">{String(input.title)}</div>}
      {!!input.excerpt && <p className="text-sm italic text-muted-foreground">{String(input.excerpt)}</p>}
      {!!input.content_preview && <p className="text-sm whitespace-pre-wrap max-h-48 overflow-auto">{String(input.content_preview)}</p>}
    </div>
  )
}
/** Podcast episode: generated audio reviewed before it distributes to Spotify/Apple/etc. */
function PodcastPreview({ input }: { input: Record<string, unknown> }) {
  const audio = (input.audio_url as string | null) ?? null
  return (
    <div className="mt-3 rounded-md border bg-muted/30 p-3 space-y-2">
      <div className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Review before it distributes to Spotify / Apple / etc.</div>
      {!!input.title && <div className="text-sm font-semibold">{String(input.title)}</div>}
      {!!input.description && <p className="text-sm whitespace-pre-wrap">{String(input.description)}</p>}
      {audio && <audio src={audio} controls className="w-full" />}
    </div>
  )
}

// ─── The decision rail (wave 159 round Z, lane ZC — DIRECTIVE §2A / §12.1; gates Z01, Z02, Z22) ─────────────────────────────
// The arbiter's pending decisions as cards that say WHY (the manager's stated reason, labelled as its reasoning and never as a
// checked fact), how fresh the proposal is, the manager's own confidence when it gave one, the next step, who owns it and by
// when — and, only for a seat the decision door admits, Approve / Edit / Reject. The buttons call the ONE existing door
// (app/actions/command-center.ts approveAgentAction / rejectAgentAction); this file adds no door. Who may decide is computed
// server-side (exceptions-first-panel.tsx decisionRailFor, the door's own roster), so a seat the door refuses is never handed a
// button: review seats read the cards, platform staff read totals and act through audited act-as.

/** `held` — approved, but the step did not go ahead (the door answered "skipped": the item was no longer waiting, or what it acts
 *  on was gone), so nothing went out. It leaves the queue like a decision, and never reads as a plain "Approved". */
type DecisionVerdict = "approved" | "edited" | "rejected" | "held"
type DecidedEntry = { id: string; title: string; verdict: DecisionVerdict; note?: string | null }
interface DecisionQueue {
  actions: CommandCenterAction[]
  setActions: Dispatch<SetStateAction<CommandCenterAction[]>>
  /** The rail's count drives the board's "Pending approvals" stat — false for platform staff, whose rail holds no items. */
  live: boolean
  decided: DecidedEntry[]
  record: (entry: DecidedEntry) => void
}
const DecisionQueueContext = createContext<DecisionQueue | null>(null)

/** The ONE queue state the rail and the board share (the board's stat reads it; the rail resolves into it). */
export function DecisionQueueProvider({ initial, live = true, children }: { initial: CommandCenterAction[]; live?: boolean; children: ReactNode }) {
  const [actions, setActions] = useState<CommandCenterAction[]>(initial)
  const [decided, setDecided] = useState<DecisionQueue["decided"]>([])
  const value = useMemo<DecisionQueue>(() => ({
    actions, setActions, live, decided,
    record: (entry) => setDecided((cur) => [entry, ...cur.filter((d) => d.id !== entry.id)].slice(0, 5)),
  }), [actions, live, decided])
  return <DecisionQueueContext.Provider value={value}>{children}</DecisionQueueContext.Provider>
}

const RAIL_FIRST = 3
const RAIL_FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"

/**
 * WHO DECIDES, AND IN WHAT ORDER — the rules the code enforces, said on the page (wave 159 round QZ pass 7, lane UH; the review's
 * "Unresolved" note: the agent's Studio said "2 pieces are waiting for your approval" for the same ad creative and newsletter the
 * owner's Command Center showed as waiting on the owner, and nothing said whether the agent approves before the broker).
 *
 *   · THIS rail sends its decision cards to AGENT_ACTION_APPROVER_USER_TYPES (lib/auth/resolve-user-role.ts): admin, broker,
 *     broker_owner (a client message alone goes to the delegated-authority rule, and reaches its decider as a card); the door
 *     behind them, app/actions/command-center.ts approveAgentAction / rejectAgentAction, admits that roster (requireApprover) for
 *     every queue but a marketing piece. The sentence's clause for those items names those three and no other.
 *   · A MARKETING PIECE (newsletter, blog post, podcast episode, mailer, ad creative) is decided at that door — since round QZ
 *     pass 11, lane YF (owner ruling OI-P7-3) — by THE ONE function the Approvals page asks (lib/kernel/approval-authority.ts
 *     decideContentPieceApproval): the agent's own work, the lead of their team, an admin whose office reaches them, and to
 *     approve, the piece's publishing approval. Since lane YL the rail hands each piece to EVERY seat exactly as that door answers
 *     for it (exceptions-first-panel.tsx decisionRailFor `pieces` ← lib/kernel/approval-sources.ts pieceDecisionsAtCard), and the
 *     card draws Approve and Reject per outcome (`decide`); the sentence's clause for pieces names the reach rule's seats.
 *   · THE APPROVALS PAGE (/approvals → app/api/approvals/approve|reject → lib/kernel/approval-queue-aggregator.ts cascadeApprove /
 *     cascadeReject) lists and decides the same newsletter (nl:), blog post (bp:), podcast episode (pc:) and ad creative (acv:)
 *     rows by the ONE reach rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork): the agent's own work, the lead of
 *     their team, an admin whose office grant covers them, a compliance officer tenant-wide; an ad's approval also asks its publish
 *     authority (lib/kernel/approval-authority.ts approverFor — the brokerage roster alone where its recorded policy reserves ads).
 *   · NO ORDER: both doors read the same pending states and neither waits for the other, so the first decision settles the
 *     piece and it leaves both queues. Whether an agent should approve first is an owner question (report 159UH, OWNER) — the
 *     sentence says what the code does, and invents no rule.
 */
// TOMBSTONE (wave 159 round QZ pass 11, lane YL — the integrator's ruling: the sentence "must be written from the code's role sets,
// never typed"): COMMAND_CENTER_DECIDERS_SENTENCE ("In the Command Center a broker, the brokerage owner or an admin decides these…")
// named the door's roster for EVERY item that waits, a marketing piece too, which since lane YF the roster alone does not decide.
// Survivor: lib/kernel/approval-authority.ts commandCenterDecidersSentence — one clause per kind that waits, each naming the seats
// its own door admits, from AGENT_ACTION_APPROVER_USER_TYPES and OFFICE_ADMIN_USER_TYPES — written on the server (page.tsx) and
// carried as the rail's `authority.deciders`.
/** The Command Center queues whose rows the Approvals page also lists (its nl: / bp: / pc: / acv: ids). */
const APPROVALS_PAGE_QUEUES: ReadonlySet<string> = new Set(["newsletter", "blog", "podcast", "ad_creative"])
/** YOURS, ON THE APPROVALS PAGE (wave 159 round QZ pass 8, lane VE — the review, team lead: "Decisions for you" said a broker,
 *  owner or admin decides and the row said "Follow only", while the next paragraph said the lead may decide the newsletter on the
 *  Approvals page). The Approvals page's own gate admits this seat (decisionRailFor `approvalsPage`); the Command Center door does
 *  not — the block counts it as this seat's and links the door it is decided at. */
/*  ONE BUTTON ON THE PAGE (wave 159 round QZ pass 9, lane WC — the review, team lead: two identical "Decide on the Approvals page"
 *  buttons, the hero's and this block's). The hero keeps the button (exceptions-first-panel.tsx, data-verdict="decide-elsewhere");
 *  this block's door is a link.
 *  THE SAME DECISION CARD, READ-ONLY (wave 159 round QZ pass 9k, lane WK2 — the review, team lead: "the decision item is a flat grey
 *  text block. Unlike the other roles' cards, it has no deadline or days overdue, no owner or drafter, no Confidence row and no
 *  'Read the whole newsletter'"; and its preview was "tightly set small grey and green text"). Each item is now drawn by
 *  DecisionCard — the card every deciding seat gets, its title, rows, compliance line and preview — with `door` (the Approvals page)
 *  in place of its controls: no Approve, Edit or Reject, no form, nothing that calls the decision door. The cards are not the
 *  rail's actions (the decision queue never holds them), and the Approvals page still re-checks every decision there.
 *  TOMBSTONE — the grey row (each item's kind and name, age, "Subject line:", a short compliance verdict and the newsletter's opening
 *  cut to 240 characters — `approvalsPageCheckWords`, `approvalsPageCheckTone`, `ROW_OPENING_BUDGET`) was this block's body.
 *  Survivor: DecisionCard with `door`, below — the card's title (a newsletter by its campaign name, titleOf), the preview's
 *  "Subject:", the card's own ComplianceCheckLine and NewsletterPreview's excerpt with "Read the whole newsletter". */
const APPROVALS_PAGE_LINK = { href: "/approvals", label: "Open the Approvals page" } as const
/** A read-only card is never resolved here: nothing on it decides. */
const NO_DECISION = () => {}
function ApprovalsPageYours({ elsewhere }: { elsewhere: NonNullable<DecisionRailAuthority["approvalsPage"]> }) {
  const cards = elsewhere.cards ?? []
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? cards : cards.slice(0, RAIL_FIRST)
  return (
    <div className="space-y-3 border-b border-border px-3 py-4 sm:px-4" data-approvals-page-yours={elsewhere.yours}>
      {cards.length > 0 ? (
        <ol aria-label="Yours on the Approvals page" className="space-y-3">
          {shown.map((a) => (
            <li key={a.id} data-manager={a.managerKey}>
              <DecisionCard action={a} canDecide={false} door={APPROVALS_PAGE_LINK} onResolved={NO_DECISION} />
            </li>
          ))}
        </ol>
      ) : (
        // An older payload without the cards: the door alone, still counted above.
        <a href={APPROVALS_PAGE_LINK.href} className={`inline-flex min-h-touch items-center gap-1 px-2 text-sm font-medium text-primary underline underline-offset-4 ${RAIL_FOCUS}`}>{APPROVALS_PAGE_LINK.label}<span aria-hidden="true">→</span></a>
      )}
      {cards.length > RAIL_FIRST ? (
        <button type="button" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}
          className={`flex min-h-touch w-full items-center justify-center rounded-full border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors duration-200 ease-premium hover:border-vip-champagne ${RAIL_FOCUS}`}>
          {showAll ? `Show the first ${RAIL_FIRST} only` : `Show all ${cards.length} (${cards.length - RAIL_FIRST} more)`}
        </button>
      ) : null}
    </div>
  )
}

/** PURE — THE ONE "WAITING ON YOU" COUNT (wave 159 round QZ pass 9, lane WC): the cards this seat may decide here, plus what the
 *  Approvals page's own gate admits it for (decisionRailFor `approvalsPage`). The rail's figure and chip, the board's subtitle and
 *  the page's "Decisions for you" jump all read THIS, so no two places on the page can disagree about what waits on you. */
function waitingOnYouCount(input: { canDecide: boolean; cards: number; approvalsPage: number }): number {
  return (input.canDecide ? input.cards : 0) + input.approvalsPage
}

/** PURE — the board's subtitle, from that one count (the review, owner and office: "approvals waiting on you" over a section
 *  that holds no approvals; team lead: "the approvals waiting on someone else" beside "Waiting on you: 1"). It says how many wait
 *  on you and WHERE they are decided — the rail ("Decisions for you") or the Approvals page — and never names approvals this
 *  board does not hold. Platform staff are told the totals are the rail's. */
function managersSubtitle(input: { platform: boolean; canDecide: boolean; cards: number; approvalsPage: number }): string {
  if (input.platform) return "The AI managers' live work across tenants. Approvals waiting in tenants are counted in Decisions waiting."
  const here = input.canDecide ? input.cards : 0
  const yours = waitingOnYouCount(input)
  if (yours === 0) return input.canDecide ? "The AI managers' live work. No approval waits on you right now." : "The AI managers' live work. No approval waits on you — what waits on someone else is counted in Decisions for you."
  const n = (k: number) => `${pluralize(k, "approval")} ${k === 1 ? "waits" : "wait"} on you`
  if (input.approvalsPage === 0) return `The AI managers' live work. ${n(here)}, decided in Decisions for you.`
  if (here === 0) return `The AI managers' live work. ${n(input.approvalsPage)}, decided on the Approvals page.`
  return `The AI managers' live work. ${n(yours)}: ${here} in Decisions for you and ${input.approvalsPage} on the Approvals page.`
}

/** The page's own labelled "Decisions for you" control (wave 159 round QZ pass 9, lane WC — the review at 360 / 390 / 768: the
 *  shell header's Decisions control became an unlabelled icon at 768 and was gone below it). Rendered by the Command Center
 *  itself, at every width, with the same count the rail reads (waitingOnYouCount over the shared queue), and a jump to the rail.
 *  The shell header is not changed here. */
/*  NOTHING TO JUMP TO, NO CONTROL (wave 159 round QZ pass 9f, lane WH — the review, owner on the empty tenant: "Decisions for you
 *  0" as a masthead pill above the rail's own "Decisions for you 0"). With nothing waiting on this seat the control is not drawn;
 *  the rail still says its own count, and the shell's Decisions entry is unchanged. One waiting or more: drawn, with the count. */
export function DecisionsJump({ canDecide, approvalsPage = 0 }: { canDecide: boolean; approvalsPage?: number }) {
  const queue = useContext(DecisionQueueContext)
  const n = waitingOnYouCount({ canDecide, cards: queue ? queue.actions.length : 0, approvalsPage })
  if (n === 0) return null
  return (
    <a href="#approval-queue" data-decisions-jump={n} className={`inline-flex min-h-touch items-center gap-2 rounded-full border border-border bg-card px-4 text-sm font-medium text-foreground shadow-panel hover:border-vip-champagne ${RAIL_FOCUS}`}>
      Decisions for you
      <span className="inline-flex min-w-6 justify-center rounded-full bg-vip-ink px-2 py-0.5 text-xs font-semibold tabular-nums text-white">{n}</span>
      <span className="sr-only">{n === 1 ? "decision waits" : "decisions wait"} on you — go to the list</span>
    </a>
  )
}

// FOLDED, NOT DROPPED (wave 159 round QZ pass 8, lane VE — the review, owner at every width: a nine-line paragraph sat above the
// first decision card). The sentence is unchanged and still in the page: it opens under "Who else can decide these". Owner ruling
// OI-P7-3 (2026-12-26, lane YF) made the Approvals page's list THE list at every door (decideContentPieceApproval); the seats this
// line names are that list, so its words stand as the code enforces them.
function ApprovalOrderLine({ className }: { className: string }) {
  return (
    <details className={className} data-approval-order-disclosure="">
      <summary className={`inline-flex min-h-touch cursor-pointer items-center rounded-md font-medium text-primary underline underline-offset-4 ${RAIL_FOCUS}`}>Who else can decide these</summary>
      <p className="mt-1" data-approval-order="">
        No order is set between approvers: a newsletter, blog post, podcast episode or ad can also be decided on the{" "}
        <a href="/approvals" className={`font-medium text-primary underline underline-offset-4 ${RAIL_FOCUS}`}>Approvals page</a>{" "}
        by those who oversee the agent&apos;s work — the agent, their team lead, an admin over their office or a compliance officer, as that page allows — and the first decision settles it.
      </p>
    </details>
  )
}
const CONTENT_QUEUE_KEYS = new Set(["marketing", "asset", "ads", "social", "newsletter", "direct_mail", "ad_creative"])
const VERDICT_WORDS: Record<DecisionVerdict, string> = { approved: "Approved", edited: "Edited and approved", rejected: "Rejected", held: "Approved — did not go ahead" }
const VERDICT_CHIP: Record<DecisionVerdict, string> = { approved: "bg-vip-success text-white", edited: "bg-vip-success text-white", rejected: "bg-vip-sand text-vip-ink", held: "bg-vip-caution text-white" }

const textOf = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null)

function hoursWords(h: number): string {
  const x = Math.max(0, h)
  if (x < 1) return "under an hour"
  if (x < 48) { const r = Math.round(x); return `${r} hour${r === 1 ? "" : "s"}` }
  return `${Math.round(x / 24)} days`
}

const capFirst = (t: string) => t.charAt(0).toUpperCase() + t.slice(1)

/** A door's or an executor's reason, in plain words: the raw tokens the decision paths answer with ("Action already approved",
 *  "not found", "row not in proposed/approved state", "… or tenant mismatch") become sentences, and no id or snake_case reaches
 *  the page. A reason that is already a sentence passes through. */
function plainReason(raw: string | null): string | null {
  if (!raw) return null
  const t = raw.trim()
  if (/^action already \w+$|not in (?:proposed|pending)|proposed\/approved state|already actioned|already released/i.test(t)) return "Someone already decided this item, so it is no longer waiting."
  if (/^(?:action )?not found$/i.test(t)) return "This item is no longer in your queue."
  if (/tenant mismatch/i.test(t)) return "What it acts on is not in your brokerage."
  if (/^(?:action )?outside your brokerage$/i.test(t)) return "This item is not in your brokerage."
  if (/^unknown queue$/i.test(t)) return "This kind of item cannot be decided here."
  if (/^not authenticated$/i.test(t)) return "Your session has ended — sign in again."
  if (/^(?:forbidden|unauthorized|not authorized to approve agent actions)$/i.test(t)) return "Your seat may not decide this item."
  const s = t
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "an item")
    .replace(/\b[a-z]+(?:_[a-z]+)+\b/g, (m) => m.replace(/_/g, " "))
  return capFirst(/[.!?]$/.test(s) ? s : `${s}.`)
}

type DecisionOutcome =
  | { kind: "done"; verdict: DecisionVerdict; note: string | null }
  | { kind: "refused" | "failed"; message: string }
/**
 * PURE — what one decision's answer from the door MEANS, worded by its status (round Z review, finding C3). The reason is read
 * where each path puts it — `error` (gates, reach, content, held sends) or `result.error` / `result.reason` (the client-message
 * send and the scoped executors) — so a refusal never renders as the generic failure, and an approve the executor answered
 * "skipped" (ok, but nothing went ahead) never renders as "Approved":
 *   · done    — the door decided it; `held` when an approve did not go ahead (it leaves the queue, with the reason);
 *   · failed  — status "failed": the step ran and did not finish, so nothing went out;
 *   · refused — anything else not ok: a gate, a reach rule or a stale item refused it, so nothing was decided.
 * @proofSeam test:wave159-zrc (wave 159 round Z review repair) drives decisionOutcomeOf directly on fixture inputs; its production caller is in this file. */
export function decisionOutcomeOf(kind: "approve" | "reject", res: { ok?: boolean; status?: unknown; error?: unknown; result?: unknown }, edited: boolean): DecisionOutcome {
  const r = res.result && typeof res.result === "object" ? (res.result as Record<string, unknown>) : {}
  const reason = plainReason(textOf(res.error) ?? textOf(r.error) ?? textOf(r.reason))
  if (kind === "approve" && res.status === "skipped") return { kind: "done", verdict: "held", note: reason ?? "It was no longer waiting, so nothing went out." }
  if (res.ok) return { kind: "done", verdict: kind === "reject" ? "rejected" : edited ? "edited" : "approved", note: null }
  const then = reason ? ` ${reason}` : ""
  if (res.status === "failed") return { kind: "failed", message: `${kind === "approve" ? "The approval ran but did not finish, so nothing went out." : "The rejection did not finish, so the item is still waiting."}${then}` }
  return { kind: "refused", message: `${kind === "approve" ? "Refused — nothing was approved or sent." : "Refused — the item was not rejected and is still waiting."}${then}` }
}

/** The loader's clock for this item (proposedAt + the age it measured) — deterministic, so a server render and the browser
 *  agree, and nothing here reads the wall clock. */
function loaderNowMs(a: CommandCenterAction): number | null {
  const p = a.proposedAt ? Date.parse(a.proposedAt) : NaN
  return Number.isFinite(p) ? p + a.ageHours * 3_600_000 : null
}

/** By when, in words: a held message's review window, a release's first-touch deadline, else the approval target (24 hours,
 *  lib/kernel/approval-sla.ts). */
function deadlineOf(a: CommandCenterAction, expiredHold: boolean): { text: string; late: boolean } {
  if (expiredHold) return { text: "Window closed; not sent", late: true }
  const iso = a.queue === "held_send" ? textOf(a.actionInput.expires_at)
    : a.actionType === "approve_prelisting_delivery" ? (textOf(a.actionInput.release_deadline_at) ?? textOf(a.actionInput.appointment_at)) : null
  const now = loaderNowMs(a)
  if (iso && now !== null && Number.isFinite(Date.parse(iso))) {
    const left = (Date.parse(iso) - now) / 3_600_000
    return left <= 0 ? { text: capFirst(`${hoursWords(-left)} overdue`), late: true } : { text: `Due in ${hoursWords(left)}`, late: left <= 24 }
  }
  const left = 24 - a.ageHours
  return left <= 0 ? { text: capFirst(`${hoursWords(-left)} overdue`), late: true } : { text: `Due in ${hoursWords(left)}`, late: a.slaLevel !== "ok" }
}

/** When the draft was proposed — the loader's own age (never the model's words), under the field "Proposed" (wave 159 round QZ
 *  pass 9f, lane WH — the review, owner: "Source freshness" is the program's word). Older than three days it says to recheck. */
function freshnessOf(a: CommandCenterAction): string {
  if (!a.proposedAt) return "Time not recorded"
  return a.ageHours > 72 ? `${hoursWords(a.ageHours)} ago; recheck the facts` : `${hoursWords(a.ageHours)} ago`
}

/** The manager's OWN confidence, only when it stated one — never a number this screen made up. PLAIN WORDS FOR NONE (lane WH —
 *  the review: "Confidence: Not scored"): a card whose manager gave no figure says so in words, and the row stays.
 *  OWNER-HELD (integration, pass 9i): lane WK left the row out when no figure was given. That is the question owner item OI-P7-5
 *  asks ("May the row be left out until there is a score?", docs/operations/WAVE159-OWNER-ITEMS.md), which is OPEN with the held
 *  default "The row is shown, so an unscored card never reads as a confident one" — so the row is restored until the owner rules. */
function confidenceOf(input: Record<string, unknown>): string {
  const raw = input.confidence
  const n = typeof raw === "number" ? raw : typeof raw === "string" && raw.trim() ? Number(raw) : NaN
  if (!Number.isFinite(n) || n < 0) return CONFIDENCE_NONE
  const pct = n <= 1 ? Math.round(n * 100) : Math.round(n)
  return pct <= 100 ? `${pct}%, the manager's own estimate` : CONFIDENCE_NONE
}
const CONFIDENCE_NONE = "No estimate given by the manager"

/** PURE — THE REASON A MANAGER RECORDED, or null (wave 159 round QZ pass 9i, lane WK — the review, owner and office broker: "Why,
 *  in the manager's words" read "Paid-ad creative … — review its headline, text and button before it can run as a paid ad", the
 *  task restated, not a reason). Only a reason someone recorded is quoted; a sentence this product composed is not passed off as
 *  the manager's words:
 *   · agent_actions (marketing, asset, ads) — `rationale` is the manager's own column (lib/kernel/command-center.ts mapAction).
 *   · held_send — the send gate's recorded reason (governance.rationale, "Held by the send gate: …").
 *   · client_message — the producer's own rationale (agent_client_messages.rationale), which the loader carries as
 *     `actionInput.briefing`; its `rationale` is a sentence the loader composes ("… drafted a seller update via email —
 *     review/edit before it reaches the client"), so it is not quoted.
 *   · every content queue (lib/kernel/approval-sources.ts toAction — social, newsletter, direct mail, ad creative, predicted
 *     seller, deal tasks, follow-ups, blog, podcast) — the loader builds the sentence from the row's fields ("Paid-ad creative
 *     "X" — review its headline…"): no reason was recorded, and the card's own preview already shows those fields.
 *  Nothing is invented: no reason recorded, no "Why" block. */
function recordedReasonOf(a: CommandCenterAction): string | null {
  const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null)
  switch (a.queue) {
    case "marketing": case "asset": case "ads": case "held_send": return text(a.rationale)
    case "client_message": return text(a.actionInput?.briefing)
    default: return null
  }
}

function nextStepOf(a: CommandCenterAction, expiredHold: boolean): string {
  if (expiredHold) return "It was not sent. Re-drafting puts it back for approval against the conversation as it stands; dismissing closes it."
  if (a.actionType === "approve_prelisting_delivery") return a.actionInput.audience === "buyer" ? "Release sends the consultation deck to the buyer. Rejection keeps it back." : "Release sends the presentation to the seller. Rejection keeps it back."
  switch (a.queue) {
    case "client_message": return `Approval sends it to the ${labelOf(AUDIENCE_LABEL, textOf(a.actionInput.audience), "client").toLowerCase()} by ${labelOf(CHANNEL_LABEL, textOf(a.actionInput.channel), "Client portal").toLowerCase()}. Rejection stops it.`
    case "held_send": return "Approval sends it exactly as written. Rejection stops it."
    case "transaction_task": return "Resolving records the risk as handled. Dismissing closes it without action."
    case "transaction_smart_task": return "Done marks the deal to-do complete. Cancel withdraws it."
    case "agent_followup": return "Done records the follow-up. Skip drops it."
    case "predictive_listing": return "Approval queues the outreach to this likely seller. Rejection drops it."
    case "blog": return "Approval publishes it to your website. Rejection keeps it unpublished."
    case "podcast": return "Approval distributes the episode. Rejection holds it back."
    default: return CONTENT_QUEUE_KEYS.has(a.queue) ? "Approval lets it go out. Rejection stops it." : "Approval lets it go ahead. Rejection stops it."
  }
}

function rejectVerbOf(a: CommandCenterAction, expiredHold: boolean): string {
  if (expiredHold || a.queue === "transaction_task") return "Dismiss"
  if (a.queue === "transaction_smart_task") return "Cancel"
  if (a.queue === "agent_followup") return "Skip"
  return "Reject"
}

function approveVerbOf(a: CommandCenterAction, expiredHold: boolean, edited: boolean): string {
  if (a.compliance?.status === "blocked") return "Blocked"
  if (expiredHold) return "Re-draft"
  if (a.actionType === "approve_prelisting_delivery") return "Release"
  if (a.queue === "client_message") return edited ? "Send my edit" : "Approve & send"
  if (a.queue === "transaction_task") return "Resolve"
  if (a.queue === "transaction_smart_task" || a.queue === "agent_followup") return "Done"
  if (a.queue === "predictive_listing") return "Approve & queue"
  if (a.queue === "blog") return "Approve & publish"
  if (a.queue === "podcast") return "Approve & distribute"
  return "Approve"
}

function titleOf(a: CommandCenterAction): string {
  // approve_prelisting_delivery is ONE action type serving two audiences — the proposer's `audience` key decides the words; a row
  // without the key (proposed before it existed) reads as the seller wording, the pre-existing behaviour.
  if (a.actionType === "approve_prelisting_delivery") return a.actionInput.audience === "buyer" ? "Release buyer-consultation deck" : "Release pre-listing presentation"
  const channel = labelOf(CHANNEL_LABEL, textOf(a.actionInput.channel), "message").toLowerCase()
  switch (a.queue) {
    case "client_message": return `Send the ${labelOf(AUDIENCE_LABEL, textOf(a.actionInput.audience), "client").toLowerCase()} an update`
    case "held_send": return a.status === "expired" || a.status === "due_to_expire" ? `Re-draft an expired ${channel}` : `Release a held ${channel}`
    case "transaction_task": return textOf(a.actionInput.headline) ?? "Resolve an at-risk deal"
    case "transaction_smart_task": return textOf(a.actionInput.title) ?? "Finish a deal to-do"
    case "agent_followup": return textOf(a.actionInput.title) ?? "Make a scheduled follow-up"
    case "predictive_listing": return "Reach out to a likely seller"
    case "social": return "Publish a social post"
    case "blog": return textOf(a.actionInput.title) ?? "Publish a blog post"
    case "podcast": return textOf(a.actionInput.title) ?? "Distribute a podcast episode"
    // BY ITS NAME, LIKE A BLOG POST OR AN EPISODE (lane WK2): the campaign's name is how the issue is found on the Approvals page
    // (app/approvals lists "campaign — subject"); the eyebrow already says "Newsletter". No name recorded: the action's words.
    case "newsletter": return textOf(a.actionInput.campaign_name) ?? labelOf({}, a.actionType)
    default: return labelOf({}, a.actionType)
  }
}

export function DecisionRail({ authority, heldSendTotals = null, autoHandled = null, initial = [] }: {
  authority: DecisionRailAuthority
  heldSendTotals?: CommandCenterData["heldSendTotals"] | null
  /** What ran WITHOUT a person under the tenant's rules, and over which window (exceptions-first-panel.tsx
   *  handledAutomaticallyFor) — the auto-approved status. Null when the count could not be read: said, never shown as zero. */
  autoHandled?: { count: number; when: string } | null
  /** Used only when no DecisionQueueProvider is above (a standalone render). */
  initial?: CommandCenterAction[]
}) {
  const shared = useContext(DecisionQueueContext)
  const [ownActions, setOwnActions] = useState<CommandCenterAction[]>(initial)
  const [ownDecided, setOwnDecided] = useState<DecisionQueue["decided"]>([])
  const actions = shared ? shared.actions : ownActions
  const setActions = shared ? shared.setActions : setOwnActions
  const decided = shared ? shared.decided : ownDecided
  const [announce, setAnnounce] = useState("")
  const headingRef = useRef<HTMLHeadingElement>(null)
  const canDecide = authority.mode === "decide" && authority.canDecide
  // Review seats and platform staff are handed COUNTS (decisionRailFor), never a card: the rail holds only what this viewer
  // may act on.
  const totals = canDecide ? null : authority.totals
  const platform = authority.mode === "platform"
  // A REVIEW seat (team lead, compliance officer, broker admin, agent…) is a delegated decider (owner ruling: "team lead, broker
  // admin, compliance officer, agent, TC and ISA need the decision cards"): its rail is "Decisions for you" — how many are its own
  // (none, in review mode: a card would have made it a decide rail) beside how many in its scope wait on SOMEONE ELSE. It used
  // to be headed "Waiting on a broker" above "Nothing your teams have waiting is yours to decide" — two deciders named for one
  // count (wave 159 round QZ, fix lane FQ1).
  const review = authority.mode === "review"
  const waiting = totals ? totals.waiting : actions.length
  const overdue = totals ? totals.overdue : actions.filter((a) => a.slaLevel === "breached").length
  // What this seat decides on the Approvals page is ITS OWN (decisionRailFor `approvalsPage` — wave 159 round QZ pass 8, lane VE):
  // counted in "Decisions for you" and "Waiting on you", never in "Waiting on someone else".
  const elsewhere = platform ? null : (authority.approvalsPage ?? null)
  const yours = waitingOnYouCount({ canDecide, cards: actions.length, approvalsPage: elsewhere?.yours ?? 0 })
  // The rail opens on the most urgent few (the loader already orders by urgency) so the page stays scannable on a phone; the
  // rest are one press away — never hidden from the count above.
  const [showAll, setShowAll] = useState(false)
  const visible = showAll ? actions : actions.slice(0, RAIL_FIRST)

  function onResolved(a: CommandCenterAction, verdict: DecisionVerdict, note: string | null = null) {
    const title = titleOf(a)
    const left = actions.filter((x) => x.id !== a.id).length
    setActions((cur) => cur.filter((x) => x.id !== a.id))
    if (shared) shared.record({ id: a.id, title, verdict, note })
    else setOwnDecided((cur) => [{ id: a.id, title, verdict, note }, ...cur].slice(0, 5))
    setAnnounce(`${VERDICT_WORDS[verdict]}: ${title}.${note ? ` ${note}` : ""} ${left === 0 ? "Nothing else is waiting." : `${left} still waiting.`}`)
    // The card that held focus is gone — focus returns to the rail's heading so a keyboard user is not dropped onto the page.
    headingRef.current?.focus()
  }

  return (
    <section id="approval-queue" aria-labelledby="decision-rail-heading" className="overflow-hidden rounded-3xl border border-border bg-card shadow-panel">
      <header className="border-b border-border px-5 pb-4 pt-5">
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand-cyan">
          <span aria-hidden="true" className="h-px w-6 bg-vip-champagne" />
          {platform ? "Across every tenant" : "Your decisions"}
        </p>
        <div className="mt-1 flex items-end justify-between gap-3">
          <h2 id="decision-rail-heading" ref={headingRef} tabIndex={-1} className="rounded-md font-display text-feature font-normal text-vip-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {platform ? "Decisions waiting" : "Decisions for you"}
          </h2>
          <p aria-hidden="true" className="font-display text-figure tabular-nums text-vip-ink">{platform ? waiting : yours}</p>
        </div>
        {/* An empty line draws nothing (lane WK2: with an Approvals-page card and nothing waiting on anyone else, the card says it). */}
        {authority.line ? <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{authority.line}</p> : null}
        {/* A deciding seat holding a piece the Approvals page also lists is told it is not the only door, and that no order is set. */}
        {canDecide && actions.some((a) => APPROVALS_PAGE_QUEUES.has(a.queue)) ? <ApprovalOrderLine className="mt-1 text-sm leading-relaxed text-muted-foreground" /> : null}
        {/* NO ZERO CHIPS (wave 159 round QZ pass 9f, lane WH — the review, owner on the empty tenant: "Waiting on you: 0 / Overdue:
            0" under "Decisions for you 0"). With nothing waiting on anyone in this seat's view the chips are not drawn — the
            figure beside the heading and the empty state below say it once. Any count above zero draws them as before. */}
        {/* ONE CHIP FOR A DECIDING SEAT (wave 159 round QZ pass 9k, lane WK2 — the review, office broker: one item restated as
            "Decisions for you 1", "Waiting on you: 1" and "Overdue: 1"; owner: "merge the two chips into one ('2 overdue')"). A
            deciding seat's figure beside the heading IS what waits on it, so "Waiting on you: N" is not drawn again under it; how
            many are late is ONE red chip ("2 overdue"), drawn only over several cards — a single card's own status and deadline
            already say it is overdue. A review seat's chips are unchanged. */}
        {!platform && (review ? yours > 0 || waiting > 0 : overdue > 0 && yours > 1) ? (
          <ul aria-label="Decision status" className="mt-3 flex flex-wrap gap-2 text-xs font-medium">
            {review ? <li className="rounded-full bg-vip-sand px-3 py-1 text-vip-ink">Waiting on you: {yours}{elsewhere && elsewhere.overdue > 0 ? ` · ${elsewhere.overdue} overdue` : ""}</li> : null}
            {/* A REVIEW seat's lateness belongs to the items waiting on someone else (wave 159 round QZ pass 7, lane UH — the review,
                team lead: a red "Overdue: 1" chip under "Decisions for you 0" read as this seat's late work). It rides on that
                chip, neutral: "Waiting on someone else: 1 · 1 overdue". A deciding seat keeps its own red overdue chip. */}
            {review ? (
              elsewhere && waiting === 0 ? null : <li className="rounded-full bg-vip-sand px-3 py-1 text-vip-ink" data-waiting-overdue={overdue}>Waiting on someone else: {waiting}{overdue > 0 ? ` · ${overdue} overdue` : ""}</li>
            ) : (
              <li className="rounded-full bg-destructive px-3 py-1 text-destructive-foreground" data-overdue-chip={overdue}>{overdue} overdue</li>
            )}
            {/* "Handled automatically" is the hero's number (ExceptionsFirstPanel) — printed once at the top of the page, not
                again here (the reviewer counted it three times on one screen; a missing count read "count unavailable" here). */}
          </ul>
        ) : null}
      </header>
      <p role="status" aria-live="polite" className="sr-only">{announce}</p>

      {elsewhere ? <ApprovalsPageYours elsewhere={elsewhere} /> : null}
      {!canDecide ? (
        <div className="px-5 py-5">
          {platform ? (
            <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-2xl border border-border bg-border">
              <div className="bg-card p-4"><dt className="min-h-[2.5em] text-xs leading-tight text-muted-foreground">Waiting in tenants</dt><dd className="mt-1 font-display text-figure text-vip-ink">{waiting}</dd></div>
              <div className="bg-card p-4"><dt className="min-h-[2.5em] text-xs leading-tight text-muted-foreground">Past the response target</dt><dd className="mt-1 font-display text-figure text-vip-ink">{overdue}</dd></div>
            </dl>
          ) : null}
          {totals && totals.byManager.length > 0 ? (
            <>
              <h3 className={`${platform ? "mt-5" : ""} text-sm font-semibold text-foreground`}>{platform ? "Waiting, by manager" : "Waiting on someone else, by manager"}</h3>
              <ul className="mt-2 divide-y divide-border text-sm">
                {totals.byManager.map((m) => (
                  <li key={m.label} className="flex items-center justify-between gap-3 py-2"><span className="text-foreground">{m.label}</span><span className="tabular-nums text-foreground">{m.count}</span></li>
                ))}
              </ul>
              {!platform ? (
                <>
                  {authority.deciders ? <p className="mt-4 text-sm leading-relaxed text-muted-foreground" data-deciders="">{authority.deciders}</p> : null}
                  <ApprovalOrderLine className="mt-2 text-sm leading-relaxed text-muted-foreground" />
                </>
              ) : null}
            </>
          ) : platform ? <p className="mt-4 text-sm text-muted-foreground">No tenant has a decision waiting.</p> : elsewhere ? (
            <p className="text-sm leading-relaxed text-muted-foreground">Nothing else in your scope is waiting on anyone.</p>
          ) : (
            <div className="rounded-2xl border border-dashed border-border bg-background px-5 py-6">
              <p className="font-display text-title text-vip-ink">Nothing in your scope is waiting on anyone</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                When a manager drafts something for your part of the brokerage that needs a person&apos;s decision, it is counted here — as a card when it is yours.
                {autoHandled && autoHandled.count > 0 ? ` ${autoHandled.count.toLocaleString("en-US")} ${autoHandled.count === 1 ? "item was" : "items were"} handled automatically under your rules ${autoHandled.when}.` : ""}
              </p>
            </div>
          )}
          {authority.actAsHref ? (
            <a href={authority.actAsHref} className={`mt-5 inline-flex min-h-touch items-center rounded-full bg-primary px-5 text-sm font-semibold text-primary-foreground transition-transform duration-200 ease-premium hover:-translate-y-px ${RAIL_FOCUS}`}>
              Open Brokerages to act as a tenant
            </a>
          ) : null}
        </div>
      ) : (
        <div className="space-y-3 px-3 py-4 sm:px-4">
          {/* WAVE 157 (157R.2 round 2, D08): the held-message queue is state-defined — every held message is listed until it is
              resolved, however old. The totals are the whole queue; the rail shows the first page and loads the rest on request. */}
          <HeldSendTotalsLine totals={heldSendTotals} shown={actions.filter((a) => a.queue === "held_send").length}
            onMore={(more) => setActions((cur) => [...cur, ...more.filter((m) => !cur.some((c) => c.id === m.id))])} />
          {actions.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-background px-5 py-6">
              <p className="font-display text-title text-vip-ink">Nothing is waiting for your decision</p>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                When a manager drafts something that needs a person (a client message, a release, a deal task) it lands here first, with its reason.
                {autoHandled && autoHandled.count > 0 ? ` ${autoHandled.count.toLocaleString("en-US")} ${autoHandled.count === 1 ? "item was" : "items were"} handled automatically under your rules ${autoHandled.when}.` : ""}
              </p>
            </div>
          ) : (
            <>
              <ol className="space-y-3">
                {visible.map((a) => (
                  <li key={a.id} data-manager={a.managerKey}>
                    <DecisionCard action={a} canDecide={canDecide} onResolved={onResolved} />
                  </li>
                ))}
              </ol>
              {actions.length > RAIL_FIRST ? (
                <button type="button" onClick={() => setShowAll((v) => !v)} aria-expanded={showAll}
                  className={`flex min-h-touch w-full items-center justify-center rounded-full border border-border bg-background px-4 text-sm font-medium text-foreground transition-colors duration-200 ease-premium hover:border-vip-champagne ${RAIL_FOCUS}`}>
                  {showAll ? `Show the first ${RAIL_FIRST} only` : `Show all ${actions.length} decisions (${actions.length - RAIL_FIRST} more)`}
                </button>
              ) : null}
            </>
          )}
          {decided.length > 0 ? (
            <div className="rounded-2xl bg-background px-4 py-3">
              <h3 className="text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">Decided just now</h3>
              <ul className="mt-2 space-y-1.5 text-sm">
                {decided.map((d) => (
                  <li key={d.id} className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block truncate text-foreground">{d.title}</span>
                      {d.note ? <span className="block text-xs text-muted-foreground">{d.note}</span> : null}
                    </span>
                    <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-medium ${VERDICT_CHIP[d.verdict]}`}>{VERDICT_WORDS[d.verdict]}</span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      )}
    </section>
  )
}

/**
 * PURE — WHAT THE COMPLIANCE CHECK CHECKED, in words (wave 159 round QZ pass 9, lane WC — the review, owner: "Compliance check:
 * cleared, consent verified" on a paid ad with no recipient, and Fair Housing never named). The verdict comes from
 * lib/kernel/manager-dissent.ts compliancePreflight (evaluateCompliance), called by lib/kernel/command-center.ts loadCommandCenter:
 *   · the Fair Housing wording scan (FAIR_HOUSING_PATTERNS over the copy) runs on EVERY verdict, so it is named on every one;
 *   · the consent half reads a recipient's row (withdrawn; email opt-out or unsubscribe for an email; text opt-out for a text) only
 *     for a client message whose row was read (`consent: "recipient"`). Broadcast copy has no recipient (`"none"`), and a message
 *     whose row was not read passed with every flag false (`"unread"`) — neither is called verified, and "unread" is not green.
 * Blocked and advisory keep their words; the findings list under the line says what was found.
 */
function complianceCheckWords(c: NonNullable<CommandCenterAction["compliance"]>, channel: string | null): { text: string; tone: "blocked" | "warn" | "clear" } {
  if (c.status === "blocked") return { text: "Compliance check: blocked", tone: "blocked" }
  if (c.status === "advisory") return { text: "Compliance check: advisory", tone: "warn" }
  const scan = "the Fair Housing wording check found nothing to change"
  if (c.consent === "recipient") {
    const optOut = channel === "email" ? " or opted out of email" : channel === "sms" ? " or opted out of text messages" : ""
    return { text: `Compliance check: cleared — ${scan}, and the recipient has not withdrawn${optOut}.`, tone: "clear" }
  }
  if (c.consent === "unread") return { text: `Compliance check: ${scan}, but the recipient's consent could not be read — check it before this goes out.`, tone: "warn" }
  if (c.consent === "none") return { text: `Compliance check: cleared — ${scan}. It goes to an audience, not one person, so no one's consent is checked here.`, tone: "clear" }
  return { text: `Compliance check: cleared — ${scan}.`, tone: "clear" }
}

function ComplianceCheckLine({ compliance, channel }: { compliance: NonNullable<CommandCenterAction["compliance"]>; channel: string | null }) {
  const w = complianceCheckWords(compliance, channel)
  return (
    <p className={w.tone === "blocked" ? "font-medium text-destructive" : w.tone === "warn" ? "font-medium text-warning" : "font-medium text-success"} data-compliance-consent={compliance.consent ?? "unknown"}>
      {w.text}
    </p>
  )
}

/** One decision — the approval-queue row (formerly ActionRow), rebuilt as a decision card. Same door, same previews.
 *  `door` (lane WK2): the item is THIS seat's to decide, on another page (the Approvals page) — the card is read-only here: it says
 *  "Waiting on you" and "you decide", and in place of Approve / Edit / Reject it draws that page's link. `canDecide` stays false
 *  for it, so nothing on the card can call the decision door. */
function DecisionCard({ action, canDecide, onResolved, door = null }: { action: CommandCenterAction; canDecide: boolean; onResolved: (a: CommandCenterAction, verdict: DecisionVerdict, note?: string | null) => void; door?: { href: string; label: string } | null }) {
  const yours = canDecide || !!door
  // Lane YL: a piece carries its door's answer per outcome (decide); every other card keeps its door's roster (canDecide).
  const mayApprove = canDecide && (action.decide ? action.decide.approve : true)
  const mayReject = canDecide && (action.decide ? action.decide.reject : true)
  const [pending, startTransition] = useTransition()
  const [running, setRunning] = useState<"approve" | "reject" | null>(null)
  const [error, setError] = useState<string | null>(null)
  const isClientMsg = action.queue === "client_message"
  // WAVE 157 (157R.2, D08): an EXPIRED held message is never sent — its two buttons re-draft (optionally edited) or dismiss it.
  const isExpiredHold = action.queue === "held_send" && (action.status === "expired" || action.status === "due_to_expire")
  const editable = isClientMsg || isExpiredHold // the door takes an edited body for these two, and only these
  const original = editable ? String(action.actionInput.body ?? "") : ""
  const [editedBody, setEditedBody] = useState<string>(original)
  const [editing, setEditing] = useState(false)
  const [wholeMessage, setWholeMessage] = useState(false)
  const longMessage = isClientMsg && (original.length > 240 || original.split("\n").length > 5)
  const edited = editable && editedBody !== original
  const blocked = action.compliance?.status === "blocked"
  // NEVER APPROVE UNSEEN CONTENT (wave 159 round QZ pass 8, lane VE): a newsletter whose body is not on the card, or not all of
  // it, holds Approve and says why; Reject stays. This is the card's own care — the door's authority is unchanged.
  const unseen = action.queue === "newsletter" ? newsletterUnseenReason(action.actionInput) : null
  const deadline = deadlineOf(action, isExpiredHold)
  const reason = recordedReasonOf(action)
  const confidence = confidenceOf(action.actionInput)
  const title = titleOf(action)
  const cardId = `decision-${action.id}`

  // The session that PROPOSED this action — an approver can open the reasoning transcript behind the proposal instead of
  // approving a rationale blind.
  const [sessionOpen, setSessionOpen] = useState(false)
  const [sessionLoading, setSessionLoading] = useState(false)
  const [sessionDetail, setSessionDetail] = useState<ManagerSessionDetail | null>(null)
  const [sessionError, setSessionError] = useState<string | null>(null)

  async function toggleSession() {
    const next = !sessionOpen
    setSessionOpen(next)
    if (next && !sessionDetail && !sessionLoading && action.managedAgentSessionId) {
      setSessionLoading(true)
      setSessionError(null)
      try {
        const res = await getManagerSessionDetail(action.managedAgentSessionId)
        if (res.ok) setSessionDetail(res.detail)
        else setSessionError(res.error)
      } catch {
        setSessionError("The session detail read failed to run.")
      } finally {
        setSessionLoading(false)
      }
    }
  }

  function run(kind: "approve" | "reject") {
    setError(null)
    setRunning(kind)
    startTransition(async () => {
      // A decision that never reached the server is this card's error, never the page's (wave 159 round QZ, lane SA): an
      // uncaught rejection here threw to the error boundary and took the whole Command Center down. Nothing was decided.
      let res: Parameters<typeof decisionOutcomeOf>[1] | null
      try {
        res = kind === "approve"
          ? await approveAgentAction({ queue: action.queue, actionId: action.id, ...(isClientMsg || isExpiredHold ? { editedBody } : {}), ...(action.authority?.revision ? { revision: action.authority.revision } : {}) })
          : await rejectAgentAction({ queue: action.queue, actionId: action.id, ...(action.authority?.revision ? { revision: action.authority.revision } : {}) })
      } catch { res = null }
      setRunning(null)
      if (!res) return setError(SERVER_UNREACHABLE_LINE)
      const out = decisionOutcomeOf(kind, res, edited)
      if (out.kind === "done") onResolved(action, out.verdict, out.note)
      else setError(out.message)
    })
  }

  const status = isExpiredHold ? { text: "Not sent", cls: "bg-vip-caution text-white", edge: "bg-vip-caution" }
    : action.slaLevel === "breached" ? { text: "Overdue", cls: "bg-destructive text-destructive-foreground", edge: "bg-destructive" }
    : action.slaLevel === "due" ? { text: "Due soon", cls: "bg-vip-caution text-white", edge: "bg-vip-caution" }
    : { text: yours ? "Waiting on you" : "Waiting on someone else", cls: "bg-vip-sand text-vip-ink", edge: "bg-vip-blue" }

  return (
    <article aria-labelledby={`${cardId}-title`} aria-busy={pending} className="relative overflow-hidden rounded-2xl border border-border bg-card p-4 pl-5 shadow-sm transition-shadow duration-200 ease-premium hover:shadow-panel sm:p-5 sm:pl-6">
      <span aria-hidden="true" className={`absolute inset-y-0 left-0 w-1 ${status.edge}`} />
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs text-muted-foreground"><span className="font-semibold uppercase tracking-[0.14em] text-brand-cyan">{action.managerLabel}</span><span aria-hidden="true"> · </span><span className="sr-only">, </span>{labelOf(QUEUE_LABEL, action.queue)}</p>
          <h3 id={`${cardId}-title`} className="mt-1.5 font-display text-title font-normal leading-snug text-vip-ink">{title}</h3>
        </div>
        <span className={`mt-0.5 shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${status.cls}`}>{status.text}</span>
      </div>

      {/* Only a reason someone recorded (recordedReasonOf, lane WK): a card with none shows no "Why" block — the loader's own
          sentence restated the task, and "The manager gave no reason in words" filled the block with nothing. */}
      {reason ? (
        <figure className="mt-3 rounded-xl bg-vip-sand/70 px-3.5 py-3" data-recorded-reason="">
          <figcaption className="text-xs font-semibold uppercase tracking-[0.12em] text-vip-ink">Why, in the manager&apos;s words</figcaption>
          <blockquote className="mt-1 text-sm leading-relaxed text-vip-ink">{reason}</blockquote>
          <p className="mt-1.5 text-xs text-vip-ink">Its reasoning, not a checked fact.</p>
        </figure>
      ) : null}

      <p className="mt-3 text-sm text-foreground"><span className="font-semibold">Next step: </span>{nextStepOf(action, isExpiredHold)}</p>

      <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-sm">
        <div><dt className="text-xs text-muted-foreground">Deadline</dt><dd className={deadline.late ? "font-medium text-destructive" : "text-foreground"}>{deadline.text}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Proposed</dt><dd className="text-foreground">{freshnessOf(action)}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Confidence</dt><dd className="text-foreground">{confidence}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Owner</dt><dd className="text-foreground">{action.authority ? `${action.authority.ownerName}'s work; ${action.managerLabel} drafted it` : `${action.managerLabel} drafted it; ${yours ? "you decide" : "someone else decides"}`}</dd></div>
      </dl>
      {action.authority ? (
        <div className="mt-3 rounded-xl border border-border px-3.5 py-3 text-sm">
          <p className="text-foreground"><span className="font-semibold">Why you: </span>{action.authority.whyYou.replace(/^You may decide this: (.)/, (_m, c: string) => c.toUpperCase())}</p>
          <p className="mt-1 text-muted-foreground"><span className="font-semibold text-foreground">Routed to: </span>{action.authority.routedTo ?? "Nobody in scope is available — it is escalated."}</p>
          <p className="mt-1 text-muted-foreground"><span className="font-semibold text-foreground">Also may decide: </span>{action.authority.alternates.length ? action.authority.alternates.join(", ") : "Nobody else in scope."}</p>
        </div>
      ) : null}

      {action.compliance ? (
        <div className="mt-3 text-sm">
          <ComplianceCheckLine compliance={action.compliance} channel={textOf(action.actionInput.channel)} />
          {action.compliance.findings.length > 0 ? (
            <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-foreground">
              {action.compliance.findings.map((f, i) => <li key={i}>{f}</li>)}
            </ul>
          ) : null}
        </div>
      ) : APPROVALS_PAGE_QUEUES.has(action.queue) ? (
        // NOT RUN, NEVER CLEARED (lane WK2 — merged from the Approvals-page row it replaced, which said so; lane WH): a newsletter,
        // blog post, podcast episode or ad carries the compliance pre-flight's verdict (loadCommandCenter → compliancePreflight);
        // none recorded is said as not run (fail closed), on every card of these kinds.
        <p className="mt-3 text-sm font-medium text-warning" data-compliance-consent="not-run">Compliance check: not run on this item</p>
      ) : null}

      {action.managedAgentSessionId ? (
        <div className="mt-2">
          <button type="button" onClick={toggleSession} aria-expanded={sessionOpen} className={`inline-flex min-h-touch items-center rounded-md text-xs font-medium text-primary underline-offset-4 hover:underline ${RAIL_FOCUS}`}>
            {sessionOpen ? "Hide the manager's working notes" : "Read the manager's working notes"}
          </button>
          {sessionOpen ? (
            <div className="mt-1 rounded-xl border border-border bg-background p-3 text-xs">
              {sessionLoading ? <p className="text-muted-foreground">Loading the working notes…</p> : null}
              {sessionError ? <p className="text-destructive">Could not load the working notes: {sessionError}</p> : null}
              {sessionDetail ? (
                <div className="space-y-1">
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-muted-foreground">
                    {sessionDetail.agentKind ? <span>Manager: {managerLabelForKind(sessionDetail.agentKind)}</span> : null}
                    {sessionDetail.stopReason ? <span>Ended: {labelOf({}, sessionDetail.stopReason).toLowerCase()}</span> : null}
                  </div>
                  {sessionDetail.lastAgentMessage ? <p className="max-h-32 overflow-auto whitespace-pre-wrap text-foreground">{sessionDetail.lastAgentMessage}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {action.actionType === "approve_prelisting_delivery" && <DeliveryPreview input={action.actionInput} />}
      {action.queue === "social" && <SocialPreview input={action.actionInput} />}
      {action.queue === "newsletter" && <NewsletterPreview input={action.actionInput} bodyId={`${cardId}-newsletter`} />}
      {action.queue === "direct_mail" && <DirectMailPreview input={action.actionInput} />}
      {action.queue === "ads" && <AdActionPreview input={action.actionInput} actionType={action.actionType} />}
      {action.queue === "ad_creative" && <AdCreativePreview input={action.actionInput} />}
      {action.queue === "predictive_listing" && <PredictiveTouchPreview input={action.actionInput} />}
      {action.queue === "transaction_task" && <TransactionTaskPreview input={action.actionInput} />}
      {action.queue === "transaction_smart_task" && <SmartTaskPreview input={action.actionInput} />}
      {action.queue === "agent_followup" && <FollowupPreview input={action.actionInput} />}
      {action.queue === "blog" && <BlogPreview input={action.actionInput} />}
      {action.queue === "podcast" && <PodcastPreview input={action.actionInput} />}
      {action.queue === "held_send" && <HeldSendPreview input={action.actionInput} expired={isExpiredHold} editing={canDecide && editing} editedBody={editedBody} onEdit={setEditedBody} textareaId={`${cardId}-body`} />}
      {isClientMsg ? (
        <div className="mt-3 space-y-2 rounded-xl border border-border bg-background p-3">
          <p className="text-xs font-medium text-muted-foreground">
            The message to the {labelOf(AUDIENCE_LABEL, textOf(action.actionInput.audience), "client").toLowerCase()}, by {labelOf(CHANNEL_LABEL, textOf(action.actionInput.channel), "Client portal").toLowerCase()}
          </p>
          {textOf(action.actionInput.subject) ? <p className="text-sm font-medium text-foreground">{String(action.actionInput.subject)}</p> : null}
          {canDecide && editing ? (
            <>
              <label htmlFor={`${cardId}-body`} className="block text-xs font-medium text-foreground">Edit the message before it is sent</label>
              <textarea id={`${cardId}-body`} className="min-h-[8rem] w-full rounded-lg border border-input bg-card p-2.5 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={editedBody} onChange={(e) => setEditedBody(e.target.value)} />
            </>
          ) : (
            <>
              <p id={`${cardId}-message`} className={`whitespace-pre-wrap text-sm text-foreground ${longMessage && !wholeMessage ? "line-clamp-4" : ""}`}>{editedBody}</p>
              {longMessage ? (
                <button type="button" onClick={() => setWholeMessage((v) => !v)} aria-expanded={wholeMessage} aria-controls={`${cardId}-message`} className={`inline-flex min-h-touch items-center rounded-md text-xs font-medium text-primary underline underline-offset-4 ${RAIL_FOCUS}`}>
                  {wholeMessage ? "Show less" : "Read the whole message"}
                </button>
              ) : null}
            </>
          )}
          {/* TOMBSTONE — "Note for the agent: {briefing}" was a small line here. The briefing IS the producer's own recorded
              rationale (agent_client_messages.rationale, carried as actionInput.briefing), so it is now the card's "Why, in the
              manager's words" block above (recordedReasonOf, lane WK) — the same words, said once, where a reason is read. */}
        </div>
      ) : null}
      {edited ? <p className="mt-2 text-xs font-medium text-foreground">Edited — your version is what will be sent.</p> : null}

      <div className="mt-4 border-t border-border pt-3">
        {canDecide ? (
          <>
            {blocked ? <p className="mb-2 text-xs text-destructive">Approval is blocked by the compliance check: the recipient withdrew consent or revoked this channel. You can still reject it.</p> : null}
            {unseen ? <p className="mb-2 text-xs text-destructive" data-approve-held="unseen">{unseen}</p> : null}
            {/* THE DOOR'S OWN ANSWER (lane YL): a piece's card draws only the outcomes its door admits this seat for, and says why
                Approve is not offered in the door's own words. */}
            {!mayApprove && action.decide?.approveWhy ? <p className="mb-2 text-xs text-muted-foreground" data-approve-closed="">{action.decide.approveWhy.replace(/^./, (c) => c.toUpperCase())}</p> : null}
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              {mayApprove ? (
                <Button className={`min-h-touch rounded-full px-4 sm:px-5 ${RAIL_FOCUS}`} disabled={pending || blocked || !!unseen} onClick={() => (unseen ? setError(unseen) : run("approve"))}>
                  {running === "approve" ? "Recording…" : approveVerbOf(action, isExpiredHold, edited)}
                </Button>
              ) : null}
              {editable ? (
                <Button variant="outline" className={`min-h-touch rounded-full px-4 sm:px-5 ${RAIL_FOCUS}`} disabled={pending} aria-expanded={editing} aria-controls={editing ? `${cardId}-body` : undefined} onClick={() => setEditing((v) => !v)}>
                  {editing ? "Done editing" : "Edit"}
                </Button>
              ) : null}
              {mayReject ? (
                <Button variant="ghost" className={`min-h-touch rounded-full px-3 text-foreground sm:px-4 ${RAIL_FOCUS}`} disabled={pending} onClick={() => run("reject")}>
                  {running === "reject" ? "Recording…" : rejectVerbOf(action, isExpiredHold)}
                </Button>
              ) : null}
            </div>
          </>
        ) : door ? (
          // THE ONE LINK, IN PLACE OF THE CONTROLS (lane WK2): this seat decides the item on that page — no button, no form here.
          <a href={door.href} className={`inline-flex min-h-touch items-center gap-1 text-sm font-medium text-primary underline underline-offset-4 ${RAIL_FOCUS}`} data-decision-door="">{door.label}<span aria-hidden="true">→</span></a>
        ) : (
          <p className="text-xs text-muted-foreground">Review only. Your seat can read this item; someone else decides it.</p>
        )}
        {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
      </div>
    </article>
  )
}

// "Hear the standup" — the broker plays their AI team's daily standup, read aloud in
// their cloned/chosen voice (ElevenLabs). Falls back to showing the text brief when
// TTS is unavailable. The "talk to your brokerage" differentiator, audio half.
function StandupAudioButton() {
  const [loading, setLoading] = useState(false)
  const [audioUrl, setAudioUrl] = useState<string | null>(null)
  const [text, setText] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [canRegenerate, setCanRegenerate] = useState(false)

  async function play(regenerate = false) {
    setErr(null)
    setCanRegenerate(false)
    setLoading(true)
    try {
      const res = await generateStandupAudio(regenerate ? { regenerate: true } : {})
      if (!res.success) { setErr(res.error ?? "Could not generate the standup."); return }
      setText(res.text ?? null)
      if (res.audioDataUrl) setAudioUrl(res.audioDataUrl)
      else { setErr(res.error ?? "Audio unavailable — showing the brief."); setCanRegenerate(res.canRegenerate === true) }
    } catch {
      setErr("Could not generate the standup.")
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" variant="outline" disabled={loading} onClick={() => play()} title="Hear your AI team's standup read aloud">
        {loading ? "…" : "▶ Hear the standup"}
      </Button>
      {audioUrl && <audio src={audioUrl} controls autoPlay className="h-8" />}
      {text && <p className="max-w-md text-right text-[11px] text-muted-foreground">{text}</p>}
      {err && <p className="text-[11px] text-destructive">{err}</p>}
      {canRegenerate && (
        <Button size="sm" variant="ghost" disabled={loading} onClick={() => play(true)} title="Generates new audio — a new, charged request">
          Generate the audio again
        </Button>
      )}
    </div>
  )
}

// WAVE 156 (lane 156M, round 3) — a send the send gate HELD for a person (lib/kernel/command-center.ts loadHeldSendActions). Approve
// releases it carrying this approval; if the conversation moved on or the approval lapsed, the door's refusal sentence shows in the row.
// WAVE 157 (157R.2, D08 / W157-32): every held message shows its review window; an EXPIRED one says it was not sent and offers the
// repair path — re-draft (edit below) and re-queue it for approval against the conversation as it stands now, or dismiss it.
// WAVE 159 (round Z, lane ZC): the re-draft box opens from the card's Edit button (a seat the door admits), so a reviewer reads
// the expired message and only a decider edits it.
function HeldSendPreview({ input, expired, editing, editedBody, onEdit, textareaId }: { input: Record<string, unknown>; expired: boolean; editing: boolean; editedBody: string; onEdit: (v: string) => void; textareaId: string }) {
  const expiresAt = typeof input.expires_at === "string" ? input.expires_at : null
  const windowDays = typeof input.review_window_days === "number" ? input.review_window_days : null
  return (
    <div className={`mt-3 rounded-md border p-3 space-y-2 ${expired ? "border-amber-300 bg-amber-50" : "bg-muted/30"}`}>
      <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wide text-muted-foreground flex-wrap">
        <span>{expired ? "Expired unreviewed — NOT sent. Re-draft it against the current conversation, or dismiss it" : "Held before sending — approve to send it as written"}</span>
        <Badge className="bg-slate-100 text-slate-700">via {labelOf(CHANNEL_LABEL, typeof input.channel === "string" ? input.channel : null, "message")}</Badge>
        {!!input.to && <Badge className="bg-slate-100 text-slate-700">to {String(input.to)}</Badge>}
        {expiresAt && <Badge className={expired ? "bg-amber-100 text-amber-900" : "bg-slate-100 text-slate-700"}>{expired ? "expired" : "expires"} {expiresAt.slice(0, 10)}{windowDays ? ` · ${windowDays}-day window` : ""}</Badge>}
      </div>
      {!!input.subject && <div className="text-sm font-medium">{String(input.subject)}</div>}
      {expired && editing
        ? <textarea id={textareaId} className="w-full text-sm rounded border p-2 min-h-[100px] bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" value={editedBody} onChange={(e) => onEdit(e.target.value)} aria-label="Re-draft the message before re-queuing it" />
        : <p className="text-sm whitespace-pre-wrap">{expired ? editedBody : String(input.body ?? "")}</p>}
      <div className="text-[11px] text-muted-foreground">Proposed by: {labelOf(PROPOSED_BY_LABEL, typeof input.proposed_by === "string" ? input.proposed_by : null, "an unknown source")}{input.repairs ? " · re-drafted from an expired message" : ""}</div>
    </div>
  )
}

// WAVE 157 (157R.2 round 2, D08): the whole held-message queue's totals, and "load more" for the pages after the first.
function HeldSendTotalsLine({ totals, shown, onMore }: { totals: CommandCenterData["heldSendTotals"] | null; shown: number; onMore: (items: CommandCenterAction[]) => void }) {
  const [pending, startTransition] = useTransition()
  const [err, setErr] = useState<string | null>(null)
  if (!totals) return null
  if ("unreadable" in totals) return <p className="text-sm text-red-700">Held messages could not be read right now — none are hidden; reload to try again.</p>
  if (totals.listed === 0) return null
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
      <span>Held messages: {totals.listed} ({totals.held} awaiting approval · {totals.dueToExpire} past their review window, awaiting expiry · {totals.expired} expired, awaiting re-draft or dismissal) — showing {shown}.</span>
      {shown < totals.listed && (
        <Button size="sm" variant="outline" disabled={pending} onClick={() => startTransition(async () => {
          setErr(null)
          try {
            const r = await listHeldSendPageAction({ offset: shown, limit: 50 })
            if (r.ok) onMore(r.items as CommandCenterAction[]); else setErr(r.error)
          } catch {
            setErr("More held messages could not be loaded just now — try again.")
          }
        })}>{pending ? "…" : "Load more held messages"}</Button>
      )}
      {err && <span className="text-red-600">{err}</span>}
    </div>
  )
}

// ═══ WAVE 159 round QZ (lane QA) — THE CONTROLS THAT RECORD WHAT THE DECISION RULE READS ═══════════════════════════════════════
// (directive §2 / §13: "backup, durable escalation"; "AI ISA acts under explicit, scoped policy grants as a machine actor"). Two
// forms, each a call to its one server door in app/actions/command-center.ts — person and tenant come from the session there,
// never from this form:
//   · Your availability — an away window and up to two backups (setDecisionCoverageAction). While you are away, a decision you
//     would take goes to your backup when the backup's own seat covers it, else to the next available person in scope.
//   · What the AI ISA may send on its own — a standing grant's kinds of routine message, channels, clients, daily cap and end;
//     and revoking one with a reason (recordMachineGrantAction / revokeMachineGrantAction). Shown only to a seat the server says
//     may sign one (lib/kernel/approval-authority.ts loadAuthorityControls); the door re-checks.
// Every choice is a plain-English label; a person's id is a form value only, never shown. Each door revalidates the page, so a
// saved change re-renders from the server. Lives in this module (not its own file) so the page's import graph does not grow.

export interface AuthorityControlsProps {
  me: { awayFrom: string | null; awayUntil: string | null; backupUserIds: string[]; competencies: string[] }
  backupChoices: ReadonlyArray<{ userId: string; name: string; seatWords: string }>
  maySignGrants: boolean
  grants: ReadonlyArray<{ id: string; purposes: string[]; channels: string[]; audiences: string[]; maxPerDay: number; expiresAt: string; inForce: boolean; revoked: boolean }>
  purposeChoices: ReadonlyArray<{ key: string; label: string }>
  /** The one-click standing policy for routine AI ISA messages (lib/kernel/approval-authority.ts ROUTINE_AI_ISA_GRANT) — the class
   *  only; the click records it through recordMachineGrantAction like any grant. */
  routineGrant?: { purposes: string[]; channels: string[]; audiences: string[]; maxPerDay: number; days: number } | null
  /** A grant in force already covers the AI ISA's own messages to clients. */
  routineCovered?: boolean
  /** A routine grant in force that lacks voice drops: its terms for everyone, the one action only for maySignGrants. */
  voiceDropGap?: { grantId: string; channels: string[]; maxPerDay: number; expiresAt: string } | null
}

const AC_CHANNELS: ReadonlyArray<{ key: string; label: string }> = [{ key: "email", label: "Email" }, { key: "sms", label: "Text message" }, { key: "portal", label: "Client portal" }, { key: "voice_drop", label: "Voice drop" }]
const AC_AUDIENCES: ReadonlyArray<{ key: string; label: string }> = [{ key: "buyer", label: "Buyer clients" }, { key: "seller", label: "Seller clients" }]
const AC_FIELD = "min-h-touch w-full rounded-xl border border-border bg-background px-3 text-sm text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
const AC_BUTTON = "inline-flex min-h-touch items-center justify-center rounded-full px-5 text-sm font-semibold focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
const AC_FOCUS = "rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"

function acDay(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" })
}
/** The date input's value for a stored instant, in the viewer's own calendar. */
function acDateValue(iso: string | null): string {
  if (!iso) return ""
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ""
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`
}
const acLabelOf = (list: ReadonlyArray<{ key: string; label: string }>, k: string) => list.find((x) => x.key === k)?.label ?? "another kind"
/** Choice labels inside a sentence: lower-cased first letter ("Deal updates" → "deal updates"), joined "a, b and c". */
function acWords(list: ReadonlyArray<{ key: string; label: string }>, keys: readonly string[]): string {
  const w = keys.map((k) => { const l = acLabelOf(list, k); return l.charAt(0).toLowerCase() + l.slice(1) })
  return w.length <= 1 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`
}
const AC_GROUP = "flex flex-wrap gap-x-4 gap-y-1 text-sm"
const AC_GROUP_LEGEND = "mb-1 text-xs font-medium text-muted-foreground"

export function AuthorityControls({ me, backupChoices, maySignGrants, grants, purposeChoices, routineGrant = null, routineCovered = false, voiceDropGap = null }: AuthorityControlsProps) {
  const [pending, start] = useTransition()
  const [from, setFrom] = useState(acDateValue(me.awayFrom))
  const [until, setUntil] = useState(acDateValue(me.awayUntil))
  const [backup1, setBackup1] = useState(me.backupUserIds[0] ?? "")
  const [backup2, setBackup2] = useState(me.backupUserIds[1] ?? "")
  const [coverageMsg, setCoverageMsg] = useState<string | null>(null)
  const [purposes, setPurposes] = useState<string[]>([])
  const [channels, setChannels] = useState<string[]>(["email"])
  const [audiences, setAudiences] = useState<string[]>(["buyer", "seller"])
  // The new-grant form starts at the SAME numbers the one-click offer names (routineGrant — lib/kernel/approval-authority.ts
  // ROUTINE_AI_ISA_GRANT, "up to 50 a day, for 90 days"); it used to start at 20 and 30 (lane FA). A seat that may sign always
  // receives the offer's class; the fallback is the smallest value the door accepts, never a third number.
  const [cap, setCap] = useState(routineGrant?.maxPerDay ?? 1)
  const [days, setDays] = useState(routineGrant?.days ?? 1)
  const [grantMsg, setGrantMsg] = useState<string | null>(null)
  const [revokeWhy, setRevokeWhy] = useState<Record<string, string>>({})
  const nameOf = (uid: string) => backupChoices.find((b) => b.userId === uid)?.name ?? "someone no longer listed"
  const toggle = (list: string[], set: (v: string[]) => void, k: string) => set(list.includes(k) ? list.filter((x) => x !== k) : [...list, k])

  function saveCoverage(clear: boolean) {
    setCoverageMsg(null)
    start(async () => {
      try {
        const r = await setDecisionCoverageAction({
          awayFrom: clear || !from ? null : new Date(`${from}T00:00:00`).toISOString(),
          awayUntil: clear || !until ? null : new Date(`${until}T23:59:59`).toISOString(),
          backupUserIds: [backup1, backup2].filter(Boolean),
          // Kept as recorded — this form does not edit them, and the door replaces the whole record.
          competencies: me.competencies,
        })
        if (r.ok) { if (clear) { setFrom(""); setUntil("") } setCoverageMsg(clear ? "Saved — you are available again." : "Saved.") }
        else setCoverageMsg(r.error)
      } catch {
        setCoverageMsg(SERVER_UNREACHABLE_LINE)
      }
    })
  }
  function recordGrant() {
    setGrantMsg(null)
    start(async () => {
      try {
        const now = new Date()
        const r = await recordMachineGrantAction({ purposes, channels, audiences, maxPerDay: cap, effectiveFrom: now.toISOString(), expiresAt: new Date(now.getTime() + days * 86_400_000).toISOString() })
        if (r.ok) { setGrantMsg("Recorded. The AI ISA still checks consent, quiet hours and the daily cap on every message."); setPurposes([]) }
        else setGrantMsg(r.error)
      } catch {
        setGrantMsg(SERVER_UNREACHABLE_LINE)
      }
    })
  }
  // ONE CLICK (wave 159 round QZ, lane QA): the routine class the server offers, recorded by THIS person through the same door —
  // signed, scoped, with an end and a ledger receipt. Never recorded without the click; the AI ISA's on/off switch is not a grant.
  function addVoiceDrops() {
    if (!voiceDropGap) return
    setGrantMsg(null)
    start(async () => {
      try {
        const r = await addVoiceDropsToStandingPolicyAction(voiceDropGap.grantId)
        setGrantMsg(r.ok ? "Voice drops added to the standing policy." : r.error)
      } catch {
        setGrantMsg(SERVER_UNREACHABLE_LINE)
      }
    })
  }

  function recordRoutine() {
    if (!routineGrant) return
    setGrantMsg(null)
    start(async () => {
      try {
        const now = new Date()
        const r = await recordMachineGrantAction({ purposes: [...routineGrant.purposes], channels: [...routineGrant.channels], audiences: [...routineGrant.audiences], maxPerDay: routineGrant.maxPerDay, effectiveFrom: now.toISOString(), expiresAt: new Date(now.getTime() + routineGrant.days * 86_400_000).toISOString() })
        setGrantMsg(r.ok ? "Recorded. Routine AI ISA messages now go out under it; consent, quiet hours and unsubscribes are still checked on every one." : r.error)
      } catch {
        setGrantMsg(SERVER_UNREACHABLE_LINE)
      }
    })
  }
  function revoke(id: string) {
    setGrantMsg(null)
    start(async () => {
      try {
        const r = await revokeMachineGrantAction(id, revokeWhy[id] ?? "")
        if (r.ok) { setGrantMsg("Revoked. The AI ISA releases nothing more under it.") }
        else setGrantMsg(r.error)
      } catch {
        setGrantMsg(SERVER_UNREACHABLE_LINE)
      }
    })
  }

  const onRecord = me.awayUntil ? `On record: away${me.awayFrom ? ` from ${acDay(me.awayFrom)}` : ""} until ${acDay(me.awayUntil)}` : "On record: available"
  const backupsOnRecord = me.backupUserIds.length ? `; backups ${me.backupUserIds.map(nameOf).join(" and ")}` : "; no backup named"
  return (
    <section aria-labelledby="authority-controls-heading" className="rounded-3xl border border-border bg-card p-5 shadow-panel">
      <h2 id="authority-controls-heading" className="font-display text-feature font-normal text-vip-ink">Your availability and <span className="whitespace-nowrap">stand-ins</span></h2>
      <p className="mt-1 text-sm text-muted-foreground">While you are away, a decision that would come to you goes to your backup if their own seat covers it — otherwise to the next available person who may decide it. A backup never gains access they do not already have.</p>
      <p className="mt-2 text-sm text-foreground">{onRecord}{backupsOnRecord}.</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-foreground">Away from<input type="date" className={`${AC_FIELD} mt-1`} value={from} onChange={(e) => setFrom(e.target.value)} /></label>
        <label className="text-sm text-foreground">Away until (through the end of that day)<input type="date" className={`${AC_FIELD} mt-1`} value={until} onChange={(e) => setUntil(e.target.value)} /></label>
        {[[backup1, setBackup1, "First backup"], [backup2, setBackup2, "Second backup"]].map(([v, set, label]) => (
          <label key={label as string} className="text-sm text-foreground">{label as string}
            <select className={`${AC_FIELD} mt-1`} value={v as string} onChange={(e) => (set as (x: string) => void)(e.target.value)}>
              <option value="">No one</option>
              {backupChoices.map((b) => <option key={b.userId} value={b.userId}>{b.name} · {b.seatWords}</option>)}
            </select>
          </label>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" disabled={pending} onClick={() => saveCoverage(false)} className={`${AC_BUTTON} bg-primary text-primary-foreground`}>Save availability</button>
        {me.awayUntil ? <button type="button" disabled={pending} onClick={() => saveCoverage(true)} className={`${AC_BUTTON} border border-border text-foreground`}>I am back</button> : null}
      </div>
      {coverageMsg ? <p role="status" className="mt-2 text-sm text-foreground">{coverageMsg}</p> : null}

      {!maySignGrants && voiceDropGap ? (
        <p className="mt-6 border-t border-border pt-5 text-sm text-muted-foreground" data-voice-drop-gap="read-only">The AI ISA&apos;s standing policy covers {acWords(AC_CHANNELS, voiceDropGap.channels)}, up to {voiceDropGap.maxPerDay} a day until {acDay(voiceDropGap.expiresAt)}. It does not cover voice drops, so those are held for a person. A broker, the brokerage owner or an admin whose reach covers the whole brokerage can add them.</p>
      ) : null}

      {maySignGrants ? (
        <div className="mt-6 border-t border-border pt-5">
          <h3 className="text-base font-semibold text-foreground">What the AI ISA may send on its own</h3>
          <p className="mt-1 text-sm text-muted-foreground">A standing grant lets the AI ISA release a routine message to a client without a person, only for the kinds, channels and clients you choose, up to a daily cap, until it ends or you revoke it. Every message is still checked for consent, quiet hours and format, and it is recorded as the AI ISA&apos;s act — never as a person&apos;s approval.</p>
          {routineGrant ? (
            <div className="mt-3 rounded-2xl border border-border bg-vip-sand/40 px-4 py-3" data-routine-grant={routineCovered ? "covered" : "offered"}>
              <p className="text-sm text-foreground">{routineCovered ? "A standing grant in force already covers the AI ISA's own messages to clients." : "The AI ISA's own messages to clients are held for a person until a standing grant covers them."}</p>
              {!routineCovered ? (
                <>
                  <p className="mt-1 text-xs text-muted-foreground">One click records it in your name: {acWords(AC_CHANNELS, routineGrant.channels)}, to {acWords(AC_AUDIENCES, routineGrant.audiences)}, up to {routineGrant.maxPerDay} a day, for {routineGrant.days} days. You can revoke it below at any time.</p>
                  <button type="button" disabled={pending} onClick={recordRoutine} className={`${AC_BUTTON} mt-2 bg-primary text-primary-foreground`}>Grant a standing policy for routine AI ISA messages</button>
                </>
              ) : null}
              {voiceDropGap ? (
                <>
                  <p className="mt-1 text-xs text-muted-foreground">Your standing policy covers {acWords(AC_CHANNELS, voiceDropGap.channels)}, not voice drops, so the AI ISA&apos;s voice drops are held for a person. Adding them records a new grant in your name with the same clients, the same {voiceDropGap.maxPerDay} a day and the same end date, {acDay(voiceDropGap.expiresAt)}, and revokes the old one.</p>
                  <button type="button" disabled={pending} onClick={addVoiceDrops} className={`${AC_BUTTON} mt-2 bg-primary text-primary-foreground`}>Add voice drops to the standing policy</button>
                </>
              ) : null}
            </div>
          ) : null}
          {grants.length ? (
            <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
              {grants.map((g) => (
                <li key={g.id} className="flex flex-col gap-2 px-4 py-3">
                  <p className="text-sm text-foreground">
                    <span className="font-medium">{g.revoked ? "Revoked" : g.inForce ? "In force" : "Not in force"}</span> — {acWords(purposeChoices, g.purposes)}, by {acWords(AC_CHANNELS, g.channels)}, to {acWords(AC_AUDIENCES, g.audiences)}, up to {g.maxPerDay} a day, until {acDay(g.expiresAt)}.
                  </p>
                  {!g.revoked ? (
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <label className="sr-only" htmlFor={`revoke-${g.id}`}>Why revoke it</label>
                      <input id={`revoke-${g.id}`} className={AC_FIELD} placeholder="Why revoke it (required)" value={revokeWhy[g.id] ?? ""} onChange={(e) => setRevokeWhy((m) => ({ ...m, [g.id]: e.target.value }))} />
                      <button type="button" disabled={pending || !(revokeWhy[g.id] ?? "").trim()} onClick={() => revoke(g.id)} className={`${AC_BUTTON} shrink-0 border border-border text-foreground`}>Revoke</button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-sm text-muted-foreground">No standing grant is on record, so the AI ISA releases nothing on its own.</p>}
          {/* The custom form is one step away (wave 159 round QZ, fix lane FQ1 — the review read the one-click offer and this open
              form as two ways to do one thing): the offer stays the first door, this is for different kinds, channels or limits. */}
          <details className="mt-4 rounded-2xl border border-border px-4 py-2">
          <summary className={`flex min-h-touch cursor-pointer items-center text-sm font-semibold text-foreground ${AC_FOCUS}`}>{routineGrant && !routineCovered ? "Or record a grant with your own kinds, channels and limits" : "Record a new grant"}</summary>
          <fieldset className="mt-2 space-y-3 pb-2">
            <legend className="sr-only">Record a new grant</legend>
            {([["What it may send", purposeChoices, purposes, setPurposes], ["How", AC_CHANNELS, channels, setChannels], ["To which clients", AC_AUDIENCES, audiences, setAudiences]] as const).map(([legend, choices, picked, set]) => (
              <fieldset key={legend}>
                <legend className={AC_GROUP_LEGEND}>{legend}</legend>
                <div className={AC_GROUP}>{choices.map((c) => <label key={c.key} className="inline-flex min-h-touch items-center gap-2"><input type="checkbox" checked={picked.includes(c.key)} onChange={() => toggle([...picked], set, c.key)} />{c.label}</label>)}</div>
              </fieldset>
            ))}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm text-foreground">Most messages a day (1 to 200)<input type="number" min={1} max={200} className={`${AC_FIELD} mt-1`} value={cap} onChange={(e) => setCap(Number(e.target.value))} /></label>
              <label className="text-sm text-foreground">Lasts this many days (1 to 180)<input type="number" min={1} max={180} className={`${AC_FIELD} mt-1`} value={days} onChange={(e) => setDays(Number(e.target.value))} /></label>
            </div>
            <button type="button" disabled={pending || !purposes.length || !channels.length || !audiences.length} onClick={recordGrant} className={`${AC_BUTTON} bg-primary text-primary-foreground`}>Record grant</button>
          </fieldset>
          </details>
          {grantMsg ? <p role="status" className="mt-2 text-sm text-foreground">{grantMsg}</p> : null}
        </div>
      ) : null}
    </section>
  )
}

/** PURE — the weekly plan's reason in the page's words (wave 159 round QZ pass 9, lane WC — the review: "2 proposals have breached
 *  SLA" in the plan). The sentence is composed in lib/intelligence/manager-weekly-exec-plan.ts (the approval-backlog move — owner
 *  question OI-P7-6 holds the move itself, which stays); only its jargon is said the way the rest of the page says it: "overdue",
 *  the rail's word for the same level (railTotals counts slaLevel "breached" as Overdue). Every other reason passes unchanged. */
function plainMoveWhy(why: string): string {
  return why.replace(/\b(\d+) proposals? (has|have) breached SLA\b/g, (_m, n: string, v: string) => `${n} ${v === "has" ? "proposal is" : "proposals are"} overdue`)
}

/** PURE — the chip beside one move of the AI executive standup (wave 159 round QZ, fix lane FQ1). It printed the raw impact band
 *  ("medium") whenever no dollar figure existed — so an SLA-BREACHED approval read "medium" in the standup while the hero above
 *  called the same work "Act today" / overdue. Time first: an overdue approval (the plan's approval_backlog move — every one of
 *  them is SLA-breached, lib/intelligence/manager-weekly-exec-plan.ts) or any move the plan scores at the breach urgency reads
 *  "Overdue — act today"; otherwise the dollar figure when there is an honest one, else the band in words — never the stored
 *  value. */
function execMoveChip(mv: { kind: string; urgency: number; estimatedImpactCents: number | null; impactBand: "high" | "medium" | "low" }): { text: string; tone: "urgent" | "high" | "medium" | "low" } {
  if (mv.kind === "approval_backlog" || mv.urgency >= 90) {
    return { text: mv.estimatedImpactCents ? `Overdue — act today · $${Math.round(mv.estimatedImpactCents / 100).toLocaleString("en-US")}` : "Overdue — act today", tone: "urgent" }
  }
  if (mv.estimatedImpactCents) return { text: `$${Math.round(mv.estimatedImpactCents / 100).toLocaleString("en-US")}`, tone: mv.impactBand }
  return { text: mv.impactBand === "high" ? "High impact" : mv.impactBand === "medium" ? "Medium impact" : "Low impact", tone: mv.impactBand }
}
