"use client"

// THE CONTENT AND CHANNEL COMMAND CENTER (wave 154, lane 154G2 — directive G7, owner ruling R8; redrawn wave 159, lane 159K2).
// One searchable workspace over every canonical content record the session may see. It reads ONLY through
// getContentCommandCenter (lib/marketing/campaign-registry.ts) and acts ONLY through the door
// app/api/marketing/content-command/route.ts, which re-reads the row under the session and calls the EXISTING writer the
// catalog names. No button here writes anything itself, and a field the records do not carry renders "unknown" — never a default.
// WAVE 159 (159K2): the delivery LIFECYCLE (draft → awaiting approval → scheduled → sent → delivered, with failed / recovered
// beside it) comes from the reader (content-catalog.ts catalogLifecycle — states map from real receipts, "queued" never reads
// delivered); a video PLAYS here or says plainly it is not rendered; a printable PDF OPENS through the document door; the artifact
// and its channels are labelled apart (R9). The Registry tab's "link to a campaign" lives here now (registerCampaignSource).

import { cloneElement, isValidElement, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import {
  getContentCommandCenter, getMarketingDelegations, grantMarketingDelegation, revokeMarketingDelegation,
  listLinkableCampaigns, registerCampaignSource, getPlatformMarketingSummary, type ContentSourceTable,
} from "@/lib/marketing/campaign-registry"
import type { CatalogRow, CatalogActionKind, CatalogLifecycleStage } from "@/lib/marketing/content-catalog"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SurfaceState } from "@/app/components/shared/role-gate-notice"
import { Loader2, Search, ExternalLink, Lock, Play, FileText, ArrowRight, RefreshCw, Palette, ChevronDown } from "lucide-react"
import AgentDelegationPanel from "./agent-delegation-panel" // wave 157B: prepare marketing FOR one agent
import dynamic from "next/dynamic"
// WAVE 159 (159S, OC-29): THE ONE MOUNT POINT of the first-party Design Studio editor — loaded only when opened.
const DesignStudioEditor = dynamic(() => import("./design-studio-editor"), { ssr: false, loading: () => <p role="status" className="fixed inset-0 z-50 flex items-center justify-center bg-background text-sm text-muted-foreground">Opening the Design Studio…</p> })

type View = "campaign" | "purpose" | "topic" | "channel" | "artifact" | "recipient" | "creator" | "status" | "result"
const VIEWS: Array<{ value: View; label: string }> = [
  { value: "topic", label: "By topic" }, { value: "campaign", label: "By campaign" }, { value: "purpose", label: "By purpose" }, { value: "channel", label: "By channel" },
  { value: "artifact", label: "By artifact" }, { value: "recipient", label: "By recipient / journey" }, { value: "creator", label: "By creator" },
  { value: "status", label: "By status" }, { value: "result", label: "By result" },
]
type Stage = CatalogLifecycleStage
/** The seven stages the strip always shows (the rest appear only when something is in them). */
/** Every stage has a tone (a Record over the reader's stage type, so a new stage cannot go untoned). */
const STAGE_TONE: Record<Stage, string> = {
  draft: "bg-muted text-foreground", awaiting_approval: "bg-warning/10 text-warning", ready: "bg-info/10 text-info", scheduled: "bg-info/10 text-info",
  in_progress: "bg-info/10 text-info", sent: "bg-info/10 text-info", delivered: "bg-success/10 text-success", recovered: "bg-success/10 text-success",
  failed: "bg-destructive/10 text-destructive", held: "bg-held/10 text-held", stopped: "bg-muted text-muted-foreground", unknown: "bg-unknown/10 text-unknown",
}
const NEXT_STATUS: Record<string, string> = { proposed: "Proposed", open: "Open", scheduled: "Scheduled" }
const RELATION: Record<string, string> = { made_for: "Made for", sent_to: "Sent to", converted_to_contact: "Became a contact" }
const SENDS_AS: Record<string, string> = {
  brokerage: "The brokerage", multi_location: "The brokerage (several offices)", team: "The team", agent: "The agent personally", owner: "The person who made it",
  admin_only: "The brokerage (admins only)", parent_owner: "Whoever owns the parent record", master: "The brokerage's master copy",
}
const MEASURE: Record<string, string> = {
  click_rate: "click rate", conversions: "conversions", delivered: "delivered", engagement_rate: "engagement rate", engagement_score: "engagement score",
  leads: "leads", open_rate: "open rate", performance_score: "performance score", pieces_mailed: "pieces mailed", qualified_leads: "qualified leads",
  recipients: "recipients", revenue: "revenue", roi_percentage: "return on spend (%)", scans: "scans", seo_score: "search score", shares: "shares",
  submissions: "form submissions", views: "views", reviews_left: "reviews left", homes_matched: "homes matched", homes_sent: "homes sent",
}
const ROLE: Record<string, string> = {
  admin: "Admin", agent: "Agent", broker: "Broker", broker_admin: "Broker admin", broker_owner: "Broker owner", compliance_officer: "Compliance officer",
  isa: "Inside sales (ISA)", support: "Support", tc: "Transaction coordinator", team_lead: "Team lead",
}
/** The ONE action door (app/api/marketing/content-command/route.ts): re-reads the row under the session, refuses what is not
 *  offered, calls the canonical writer, reads back. */
const CONTENT_COMMAND_DOOR = "/api/marketing/content-command"
const unknown = (v: unknown): string => (v === null || v === undefined || v === "" ? "unknown" : String(v))
const measures = (m: Record<string, number> | null): string | null => (m ? Object.entries(m).map(([k, v]) => `${v.toLocaleString("en-US")} ${MEASURE[k] ?? "other measure"}`).join(" · ") : null)
const day = (iso: string | null): string => {
  if (!iso) return "unknown"
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "unknown" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
}
const money = (n: number | null): string => (n === null ? "not set" : n.toLocaleString("en-US", { style: "currency", currency: "USD" }))
const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
/** The accessible name of "Approval and next steps" — the table's caption and the phone list's label are this one string. */
const DECISIONS_CAPTION = "The next decision on each piece, who is responsible for it, and where it stands"

/** PURE — the heading a piece is filed under. By status it is the piece's STAGE in the strip's own words (`stageLabel`, the chips'
 *  labels): round QZ (lane FR-B) — it filed by the piece's own detailed label, so the chip said "Draft 4" while the list said
 *  "Draft (3)" plus "Not sent, status not recorded (1)", a heading no chip had (reviewers S1, S2). The card's pill keeps that detail. */
function groupKey(r: CatalogRow, view: View, contactNo: Map<string, number>, stageLabel: ReadonlyMap<Stage, string> = new Map()): string {
  switch (view) {
    case "campaign": return r.campaign ? r.campaign.name ?? "Unnamed campaign" : "No campaign"
    case "purpose": return r.campaignPurposeLabel ?? "No stated purpose"
    case "topic": return r.topics.length ? r.topics.map((t) => t.title ?? "Untitled topic").join(" · ") : "No topic"
    case "channel": return r.channelLabels.length ? r.channelLabels.join(", ") : "No delivery channel"
    case "artifact": return r.artifactLabel
    case "recipient": return r.recipientContactId ? `One contact (no. ${contactNo.get(r.recipientContactId) ?? "?"} in this list)` : "No single recipient"
    case "creator": return r.creatorName ?? (r.creatorUserId || r.creatorAgentId ? "A teammate (name not on file)" : "Maker not recorded")
    case "status": return stageLabel.get(r.lifecycle.stage) ?? r.lifecycle.label
    case "result": return r.engagement || r.attributedResults ? "Has measured results" : "No measured result yet"
  }
}

/** WAVE 158 (158I): the whole chain on one line — topic → asset → channel → receipt → engagement → next trigger — from the fields
 *  the record carries. ROUND QZ PASS 8 (lane VA — reviewer T2: "Chain: no topic → Newsletter → Email → no receipt → engagement
 *  unknown → no next trigger on record" is system language): the line now holds only the links the record CARRIES; a link it does not
 *  carry is said once, in words, in the story's "Not recorded for this piece yet" sentence (storyFacts below) — never shown as a value. Null when
 *  the chain would only repeat the Artifact and Channels rows above it. */
function chainLine(r: Pick<CatalogRow, "topics" | "artifactLabel" | "channelLabels" | "receipts" | "engagement" | "nextAction" | "arbiterChoice">): string | null {
  const next = chainNext(r)
  const links = [
    r.topics.length ? r.topics.map((t) => t.title ?? "untitled topic").join(" · ") : null,
    r.artifactLabel,
    r.channelLabels.length ? r.channelLabels.join(", ") : null,
    r.receipts.length ? `${r.receipts.length} receipt${r.receipts.length === 1 ? "" : "s"}` : null,
    measures(r.engagement),
    next ? `next: ${next}` : null,
  ]
  if (!links[0] && !links[3] && !links[4] && !links[5]) return null
  return links.filter(Boolean).join(" → ")
}
/** the chain's last link — the next step on record, or null when nothing is set to follow */
function chainNext(r: Pick<CatalogRow, "nextAction" | "arbiterChoice">): string | null {
  return r.nextAction ? `${r.nextAction.actionLabel ?? "a next step"}${r.nextAction.dueAt ? ` (${day(r.nextAction.dueAt)})` : ""}`
    : r.arbiterChoice?.nextOnRecord ? r.arbiterChoice.next : null
}

/** PURE — the piece's story as FACTS (round QZ pass 8, lane VA — reviewer T2: the story was a wall of "unknown", "none" and "not
 *  stated" rows). Each field is its value or null; a null field draws no row, and `notRecorded` says every missing one in ONE plain
 *  sentence — an unknown is said, never shown as a confident value and never dropped silently. A restricted field (cost, lead link)
 *  is a fact about the viewer's seat and keeps its row. */
/*  ROUND QZ PASS 11 (lane YA — reviewer: "Not on record yet: rights, contact, version … so nothing is promised to follow" read as
 *  system language): the sentence leads in plain words and names each gap as a thing ("usage rights", "a linked contact"), and
 *  `nextShown` — the story already shows the viewer's next step (the piece is in their approval queue: "you decide it there") —
 *  drops "next step" and "nothing is promised to follow", which would contradict that line. Every other gap is still said. */
function storyFacts(
  r: Pick<CatalogRow, "creatorName" | "visibility" | "rightsVerdict" | "rights" | "providerCostVisibility" | "providerCostUsd" | "campaign" | "channelLabels" | "leadLinkVisibility" | "leadLink" | "recipientContactId" | "version" | "expiresAt" | "topics" | "campaignPurposeLabel" | "audience" | "scheduledAt" | "engagement" | "attributedResults" | "lastDecision" | "arbiterChoice" | "receipts" | "nextAction" | "artifactLabel">,
  budget: { budgetTotal: number | null; budgetSpent: number | null } | null,
  nextShown = false,
) {
  const gaps: string[] = []
  const has = <T,>(v: T | null | undefined, gap: string): T | null => { if (v === null || v === undefined || v === "") { gaps.push(gap); return null } return v }
  const scheduled = r.scheduledAt && day(r.scheduledAt) !== "unknown" ? day(r.scheduledAt) : null
  const facts = {
    madeBy: has(r.creatorName, "who made it"),
    sendsAs: has(r.visibility ? SENDS_AS[r.visibility] : null, "whose name it carries"),
    rights: has(r.rightsVerdict === "ok" ? "Cleared" : r.rightsVerdict ? "Not cleared — the rights record is incomplete" : r.rights ? "Recorded, not checked" : null, "usage rights"),
    cost: r.providerCostVisibility === "restricted" ? "Only finance admins see this" : has(r.providerCostUsd === null ? null : money(r.providerCostUsd), "cost"),
    // no campaign → no budget row; the missing campaign is said once, below
    budget: !r.campaign ? null : has(budget ? `${money(budget.budgetTotal)} budget · ${money(budget.budgetSpent)} spent` : null, "campaign budget"),
    channels: has(r.channelLabels.length ? r.channelLabels.join(", ") : null, "delivery channel"),
    leadLink: r.leadLinkVisibility === "restricted" ? "restricted to the lead desk"
      : has(r.leadLink ? `${RELATION[r.leadLink.relation] ?? "Linked to"} ${r.leadLink.leadIds.length} lead${r.leadLink.leadIds.length === 1 ? "" : "s"} · owner: ${r.leadLink.communicationOwner === "contact" ? "the contact's agent" : "lead desk"}` : null, "linked leads"),
    contact: has(r.recipientContactId ? "linked" : null, "a linked contact"),
    version: has(r.version, "version"),
    expires: r.expiresAt && day(r.expiresAt) !== "unknown" ? day(r.expiresAt) : null,
    topic: has(r.topics.length ? r.topics.map((t) => t.title ?? "untitled topic").join(" · ") : null, "topic"),
    campaign: has(r.campaign ? r.campaign.name ?? "Unnamed campaign" : null, "campaign"),
    purpose: has(r.campaignPurposeLabel, "purpose"),
    chain: chainLine(r),
    audience: has(r.audience ? (!/^[[{]/.test(r.audience.trim()) ? r.audience : "set on the record") : null, "audience"),
    scheduled: has(scheduled, "schedule"),
    engagement: has(measures(r.engagement), "engagement"),
    results: has(measures(r.attributedResults), "results"),
    lastDecision: r.lastDecision ? r.lastDecision.summary ?? "recorded" : null,
  }
  if (!r.receipts.length) gaps.push("delivery receipt")
  // no decision about this person on record (wave 159 K2's rule: said plainly, and then nothing is promised to follow)
  const noDecision = !r.arbiterChoice
  if (noDecision) gaps.push(r.lastDecision ? "decision about this person" : "decision on when and how it goes out")
  if (!chainNext(r) && !nextShown) gaps.push("next step")
  const said = gaps.length > 1 ? `${gaps.slice(0, -1).join(", ")} or ${gaps[gaps.length - 1]}` : gaps[0]
  const notRecorded = gaps.length ? `Not recorded for this piece yet: ${said}${noDecision && !chainNext(r) && !nextShown ? ", so nothing is promised to follow" : ""}.` : null
  return { ...facts, notRecorded }
}

/** PURE — what a card says UNDER its title: the preview minus a title it merely repeats (a script opens on its own title, so
 *  "December in Port Wren: what buyers are seeing" printed twice, once as the title and again as the description — reviewer S1).
 *  Nothing is left when the preview was only the title. */
function previewBeyondTitle(title: string | null | undefined, preview: string | null | undefined): string | null {
  const p = (preview ?? "").trim()
  const t = (title ?? "").trim()
  if (!p) return null
  if (!t || p.toLowerCase().indexOf(t.toLowerCase()) !== 0) return p
  const rest = p.slice(t.length).replace(/^[\s.:;,—–-]+/, "").trim()
  return rest ? rest.charAt(0).toUpperCase() + rest.slice(1) : null
}

// The pill WRAPS (follow-up 2): an honest stage reads long ("Handed to the mail provider — delivery not confirmed yet"), and a
// no-wrap pill set the gallery column's minimum width, which pushed a 390 px phone into sideways scroll.
function StagePill({ r }: { r: CatalogRow }) {
  return <span className={`inline-flex max-w-full items-center rounded-2xl px-2.5 py-0.5 text-left text-xs font-semibold ${STAGE_TONE[r.lifecycle.stage]}`}>{r.lifecycle.label}</span>
}

/** PURE — what the piece's media IS, in words, or null when there is nothing to say beyond its artifact (round QZ pass 2: this used to
 *  be printed in capitals inside an empty tinted box — "NEWSLETTER", "SCRIPT", "SLIDE DECK" — on every card without a picture). */
function mediaCaption(r: Pick<CatalogRow, "media">): string | null {
  const m = r.media
  if (m.state === "secured") return "Secured document"
  if (m.kind === "video") return m.state === "playable" ? "Video · plays" : m.state === "failed" ? "Video · render failed" : "Video · not rendered yet"
  if (m.kind === "pdf") return m.href ? "Printable PDF" : "PDF · not produced yet"
  if (m.kind === "audio") return m.state === "playable" ? "Audio · plays" : "Audio · not ready"
  return null
}
/** the poster the reader already routed through the document door (describeCatalogMedia) — never the raw stored thumbnail */
function pictureOf(r: Pick<CatalogRow, "media">): string | null {
  return r.media.state === "secured" ? null : r.media.poster ?? null
}
/** The artifact's PICTURE in the gallery — its poster or thumbnail — and nothing when it has none. Round QZ pass 2 (lane FQ2): a
 *  card with no picture showed a pale 112 px box holding only a type word (reviewers S1 and S2: placeholder art where a preview
 *  belongs); a card without a picture is now a compact text card — title, what it says, where it stands, when it was made. */
function MediaTile({ r }: { r: CatalogRow }) {
  const m = r.media
  const picture = pictureOf(r)
  if (!picture) return null
  const caption = mediaCaption(r)
  return (
    <div className="relative h-28 overflow-hidden bg-muted">
      <img src={picture} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      {caption ? (
        <span className="absolute bottom-2 left-2 inline-flex items-center gap-1.5 rounded-full bg-background/90 px-2.5 py-0.5 text-xs font-semibold text-foreground">
          {m.kind === "video" && m.state === "playable" ? <Play className="h-3.5 w-3.5" aria-hidden /> : m.kind === "pdf" ? <FileText className="h-3.5 w-3.5" aria-hidden /> : null}
          {caption}
        </span>
      ) : null}
    </div>
  )
}

// ── ROUND QZ (lane FD): ONE count source and ONE empty state ────────────────────────────────────────────────────────────────
// Reviewer B read "Approval and next steps — Nothing here is waiting on a decision." beside the stage chip "Awaiting approval 1"
// and step 04 "1 awaiting approval", and an empty studio said "empty" twice with three calls to action. Every number below comes
// from the same rows the stage strip counts (the content index getContentCommandCenter returns), and the empty studio is ONE block.
/** PURE — what the decisions card says when nothing waits on THIS viewer: the pieces awaiting approval are with their approver,
 *  counted from the same rows as the stage strip and step 04, so the card can never read "nothing" beside "Awaiting approval 1". */
/*  ROUND QZ PASS 6 (lane TA): WHOSE decision. The card said "Nothing is waiting on your decision — 3 pieces are with their approver"
 *  to an agent whose home said "3 items waiting for your approval", for the SAME three pieces: those sit in the agent's own approval
 *  queue (app/approvals, read through /api/approvals/pending → lib/kernel/approval-queue-aggregator.ts pendingApprovalsForViewer,
 *  the one read behind every "waiting for your approval"). `yours` is how many of the awaiting pieces are in that queue: a number
 *  when it was read, null while it is not (then the card claims neither yours nor someone else's), absent for the old reading. */
/*  ROUND QZ PASS 8 (lane VA — reviewer T2: "1 more is with its approver" named neither the piece nor its approver, beside a rule line
 *  saying makers approve their own). `elsewhere` lists the awaiting pieces NOT in the viewer's queue, each with what its own door
 *  enforces (elsewhereDecider); when it is handed in and accounts for every one of them, the card names them. */
/*  ROUND QZ PASS 11 (lane YA — reviewer: "2 pieces are waiting for your approval" beside the chip, the group heading and step 04's
 *  "3 awaiting approval", and the video-script sentence did not say it was the third). When some of the awaiting pieces are the
 *  viewer's and the rest are named, the line now LEADS with the same total as the chip and step 04, says how many are the viewer's
 *  to decide (`yours` — the pieces in the viewer's approval queue, pendingApprovalsForViewer), and names the others as the others,
 *  each with who decides it (elsewhereDecider — the door's own rule). The other readings are unchanged. */
/*  ROUND QZ PASS 12 (lane AA — the owner, 2026-12-26: "an agent can approve their video script"; the card told the agent "3 pieces
 *  are awaiting approval — 2 are yours to decide" and named the third, the agent's OWN script, as decided by "its agent"). `yours`
 *  and `elsewhere` now come from approvalTally — each piece counted by the decision its OWN door makes for this seat — and `where`
 *  (when it accounts for every piece of the viewer's) says where each is decided: in Approvals, from its story here, or in the video
 *  library, by name. Without `where` every reading is unchanged. */
function decisionsEmptyLine(awaitingApproval: number, yours?: number | null, elsewhere?: ReadonlyArray<{ title: string; decider: string | null }>, where?: ApprovalWhere): string {
  if (awaitingApproval <= 0) return "Nothing is waiting on your decision."
  if (yours === null) return `${awaitingApproval} ${awaitingApproval === 1 ? "piece is" : "pieces are"} awaiting approval.`
  const mine = Math.min(Math.max(0, yours ?? 0), awaitingApproval), rest = awaitingApproval - mine
  const named = rest > 0 && elsewhere && elsewhere.length === rest ? namedElsewhere(elsewhere) : null
  const placed = mine > 0 && where && where.approvals + where.story + where.videoLibrary.length === mine ? placesWords(where) : null
  if (mine > 0 && named && elsewhere) {
    const others = rest === 1 ? `The other one, “${elsewhere[0].title}”, ${elsewhere[0].decider ?? "is with its approver"}.` : `Of the other ${rest}: ${named}`
    return `${awaitingApproval} pieces are awaiting approval — ${mine} ${mine === 1 ? "is" : "are"} yours to decide${placed ? `: ${placed}` : ""}. ${others}`
  }
  if (mine > 0) return `${mine} ${mine === 1 ? "piece is" : "pieces are"} waiting for your approval${placed ? ` — ${placed}` : ""}.${rest > 0 ? ` ${rest} more ${rest === 1 ? "is with its approver" : "are with their approver"}.` : ""}`
  if (named) return `Nothing is waiting on your decision. ${named}`
  return `Nothing is waiting on your decision — ${awaitingApproval} ${awaitingApproval === 1 ? "piece is with its approver" : "pieces are with their approver"}.`
}
/** How many of the viewer's waiting pieces are decided where (lane AA): on the Approvals page, from their story on this page, or in
 *  the video library (by title — a script has no other door). */
type ApprovalWhere = { approvals: number; story: number; videoLibrary: string[] }
/** "2 in Approvals and 1 in the video library (“…”)" — each place the viewer decides a piece, with its count */
function placesWords(w: ApprovalWhere): string {
  const quoted = (t: string[]) => (t.length <= 2 ? t.map((x) => `“${x}”`).join(" and ") : `“${t[0]}”, “${t[1]}” and ${t.length - 2} more`)
  const parts = [
    w.approvals > 0 ? `${w.approvals} in Approvals` : null,
    w.story > 0 ? `${w.story} here, from ${w.story === 1 ? "its" : "each one's"} story` : null,
    w.videoLibrary.length > 0 ? `${w.videoLibrary.length} in the video library (${quoted(w.videoLibrary)})` : null,
  ].filter((p): p is string => !!p)
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}` : (parts[0] ?? "")
}
/** What the card says of a waiting piece its door refuses this seat: the "Who can approve?" rules below say who decides it. */
const DECIDED_BY_SOMEONE_ELSE = "is someone else's to decide"
/** PURE — THE CARD'S COUNT (wave 159 round QZ pass 12, lane AA). Each waiting piece is counted by the decision its OWN door makes for
 *  this seat (CatalogRow.decision — lib/marketing/content-catalog.ts catalogPieceDecision: THE ONE function decideContentPieceApproval
 *  for a newsletter, blog post, podcast episode, mailer or ad; the video library's decideVideoScriptApproval for a script; the R7
 *  content authority for a marketing asset), never by which list happens to hold it. A piece whose door this screen asks no rule of
 *  falls back to the Approvals page's own list (the viewer's queue — the list form of the same reach rule): yours there, in
 *  Approvals; anyone else's otherwise. Until that queue is read (undefined) or when it could not be (null), such a piece makes the
 *  count unknown (`yours: null` — the card then claims neither). */
function approvalTally(rows: ReadonlyArray<Pick<CatalogRow, "title" | "sourceType" | "sourceId" | "lifecycle" | "decision">>, queueIds: ReadonlySet<string> | null | undefined): { yours: number | null; where: ApprovalWhere; elsewhere: Array<{ title: string; decider: string | null }> } {
  const where: ApprovalWhere = { approvals: 0, story: 0, videoLibrary: [] }
  const elsewhere: Array<{ title: string; decider: string | null }> = []
  let yours = 0, unknown = false
  for (const r of rows) {
    if (r.lifecycle.stage !== "awaiting_approval") continue
    const d = r.decision
    if (d && d.mine) {
      yours++
      if (d.places.includes("approvals")) where.approvals++
      else if (d.places.includes("video_library")) where.videoLibrary.push(r.title)
      else where.story++
    } else if (d) elsewhere.push({ title: r.title, decider: DECIDED_BY_SOMEONE_ELSE })
    else if (!queueIds) unknown = true
    else if (queueIds.has(r.sourceId)) { yours++; where.approvals++ }
    else elsewhere.push({ title: r.title, decider: elsewhereDecider(r) })
  }
  return { yours: unknown ? null : yours, where, elsewhere }
}
const VIDEO_LIBRARY_HREF = "/dashboard/videos/library"
/** PURE — what a waiting piece's story says about deciding it (wave 159 round QZ pass 12, lane AA — the panel said "It is in your
 *  approval queue — you decide it there" above its own working Approve and Reject). From the same decision as the card: where the
 *  viewer decides it — "here or in Approvals" only when this panel offers its Approve (the door the reader asked), the Approvals page
 *  alone, or the video library — or, for a piece its door refuses the seat, that door's own reason. A piece with no decision falls
 *  back to the viewer's queue, and to elsewhereDecider. Null when nothing is waiting or nothing can be said. */
function storyDecision(r: Pick<CatalogRow, "title" | "sourceType" | "sourceId" | "lifecycle" | "decision" | "actions">, queueIds: ReadonlySet<string> | null): { kind: "here_or_approvals" | "approvals" | "video_library" | "here" | "elsewhere"; text: string; link: { href: string; label: string } | null } | null {
  if (r.lifecycle.stage !== "awaiting_approval") return null
  const d = r.decision
  const offered = r.actions.some((a) => a.kind === "approve")
  const approvals = { href: "/approvals", label: "Review it in Approvals" }
  if (d && d.mine) {
    const here = d.places.includes("story") && offered
    if (d.places.includes("approvals")) return here ? { kind: "here_or_approvals", text: "You can decide this here or in Approvals.", link: approvals } : { kind: "approvals", text: "You decide this in Approvals.", link: approvals }
    if (d.places.includes("video_library")) return { kind: "video_library", text: "You decide this in the video library.", link: { href: VIDEO_LIBRARY_HREF, label: "Open the video library" } }
    return here ? { kind: "here", text: "You can decide this here.", link: null } : null
  }
  if (d) return { kind: "elsewhere", text: d.reason, link: null }
  if (queueIds?.has(r.sourceId)) return offered ? { kind: "here_or_approvals", text: "You can decide this here or in Approvals.", link: approvals } : { kind: "approvals", text: "You decide this in Approvals.", link: approvals }
  const decider = queueIds ? elsewhereDecider(r) : null
  return decider ? { kind: "elsewhere", text: `This piece ${decider}.`, link: null } : null
}
/** the pieces with someone else, by title (two at most, then a count), each with who decides it when its door says */
function namedElsewhere(list: ReadonlyArray<{ title: string; decider: string | null }>): string {
  const shown = list.slice(0, 2).map((e) => `“${e.title}” ${e.decider ?? "is with its approver"}.`)
  const more = list.length - shown.length
  return [...shown, ...(more > 0 ? [`${more} more ${more === 1 ? "is with its approver" : "are with their approvers"}.`] : [])].join(" ")
}
/** PURE — who decides an awaiting piece the viewer's approval queue does not hold, in the rule its OWN door enforces, or null when
 *  this screen cannot say. A video script reaches the approval queue only as a legacy approval_items row (lib/kernel/approval-queue-
 *  aggregator.ts lists none from video_scripts_library; such a row is matched by linkedId and is then the viewer's, not "elsewhere");
 *  without one, its door is app/actions/video-generation.ts updateScriptApprovalStatus (the video library's), which admits only the
 *  tenant-admin roster (isAdminOrBroker) with reach over the script's agent (assertOverseesAgentWork: a team lead over the team, a
 *  broker over the office, the compliance officer tenant-wide) and refuses the script's own writer. */
/*  ROUND QZ PASS 11 (lane YF — the owner, 2026-12-26: "an agent can approve their video script"). The door now admits the
 *  script's own agent (an agent seat — its writer, or the agent it is filed under: lib/kernel/approval-authority.ts
 *  scriptSelfApprovalVerdict), except a script whose text carries a hard fair-housing finding, and, as before, the roster with reach
 *  over the agent; any other writer still asks someone over them. The sentence follows the door. */
/*  ROUND QZ PASS 12 (lane AA — reviewer: the card's one run-on sentence carried every approver rule). Who else may approve a script,
 *  and the fair-housing exception, moved into the "Who can approve?" rules (APPROVAL_RULE_LINE); the card names only where a script
 *  is decided. It is said only of a script this screen could not ask its door about — every other script is counted by that door's
 *  own decision (approvalTally). */
function elsewhereDecider(r: Pick<CatalogRow, "sourceType">): string | null {
  if (r.sourceType === "video_scripts_library") return "is a video script, decided in the video library"
  return null
}
/** PURE — the source ids in the viewer's approval queue (/api/approvals/pending items carry a prefixed id, "nl:<id>", "acv:<id>"…,
 *  and a legacy approval_items row names its record in `linkedId`; the catalog row carries the bare source id). Null for a queue
 *  that was not read — never an empty set that reads as "none". */
function queueSourceIds(body: unknown): Set<string> | null {
  const items = (body as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) return null
  const ids = new Set<string>()
  for (const i of items as Array<{ id?: unknown; linkedId?: unknown }>) {
    const own = String(i?.id ?? "").split(":").pop()
    if (own) ids.add(own)
    if (typeof i?.linkedId === "string" && i.linkedId) ids.add(i.linkedId)
  }
  return ids
}
/** PURE — the studio is EMPTY (one empty state, the zero-only grids hidden) only when a read SUCCEEDED, returned nothing, and no
 *  search narrowed it: a failed read is an error, never "nothing made yet"; a search with no match is a search result. */
function studioIsEmpty(s: { loaded: boolean; error: string | null; total: number; query: string }): boolean {
  return s.loaded && !s.error && s.total === 0 && !s.query.trim()
}
/** PURE — the grouping the catalog opens on (round QZ pass 2, lane FQ2: "By topic" opened on ONE bucket, "No topic (7)", for a
 *  workspace whose pieces carry no topic — reviewer S1). A view the person chose is kept; until they choose, the catalog opens By
 *  topic when any piece has one, else By status (where each piece stands — never a single empty bucket). */
function catalogView(chosen: View | null, rows: ReadonlyArray<Pick<CatalogRow, "topics">>): View {
  if (chosen) return chosen
  return rows.some((r) => r.topics.length > 0) ? "topic" : "status"
}
/*  ROUND QZ PASS 7 (lane UC — the review, "Unresolved": the Studio said "2 pieces are waiting for your approval" while the owner's
 *  Command Center showed the same two as waiting on the owner). Both are true, and this line says why, in the rule the doors enforce:
 *  the approval door (app/api/approvals/approve/route.ts → lib/kernel/approval-queue-aggregator.ts cascadeApprove → the ONE reach rule
 *  lib/auth/agent-work-oversight.ts assertOverseesAgentWork) admits the piece's own agent ("own work") AND, as oversight, a team lead
 *  over that agent's team, an admin or broker whose reach covers the agent's office, and the compliance officer; a paid ad creative
 *  also asks lib/kernel/approval-authority.ts approverFor (C5: the agent primary, team lead and brokerage roster as oversight, unless
 *  the tenant's publication policy reserves that kind for the brokerage). One approval moves the piece out of every queue. */
/*  ROUND QZ PASS 8 (lane VA — reviewer T2: "the screen says makers can approve their own", yet one awaiting piece was not the
 *  maker's to approve): the line now carries the exception the video library's door enforces (an admin-roster seat with reach over
 *  the writer, and never the writer — see elsewhereDecider). */
/*  ROUND QZ PASS 11 (lane YF — the owner, 2026-12-26: "an agent can approve their video script"): the video-script exception now
 *  says what that door enforces — the agent approves their own script there, unless its words carry a fair-housing problem. */
/*  ROUND QZ PASS 12 (lane AA — the brief: the who-else-can-approve rules, the fair-housing exception included, belong here in plain
 *  sentences, not in the card's count). One sentence per rule, each the rule its door enforces: the reach rule (lib/auth/agent-work-
 *  oversight.ts assertOverseesAgentWork — the piece's agent, a team lead over the team, a broker over the office); the compliance
 *  officer's recorded decision on the Approvals page for the kinds it lists (lib/kernel/approval-authority.ts complianceDecisionPointer,
 *  approvalsPageListsPiece) and at the video library's door (decideVideoScriptApproval); a script with a hard fair-housing finding,
 *  never approved by its own agent while it stands (scriptFairHousingHold / SCRIPT_FAIR_HOUSING_REVISE: someone over them, or the
 *  agent changes the flagged wording and approves the new version); the first decision, and the publication policy
 *  (decideContentPieceApproval → requirePublishApprover). */
const APPROVAL_RULE_LINE = "The agent who made a piece can approve it, and so can a team lead or broker over that agent. A compliance officer decides a newsletter, blog post, podcast episode or ad on the Approvals page, and a video script in the video library. A script whose words carry a fair-housing problem goes to someone over its agent — or its agent changes the flagged wording and approves the new version. The first decision counts, unless your brokerage's publication policy reserves that kind of piece for a broker."
/** PURE — the piece the story opens on before anyone chooses (round QZ pass 7, lane UC — reviewer: at 1440 the side column held only
 *  "Choose a piece to see its story" over ~1,100 px of blank): the first piece awaiting approval in list order, else the first piece;
 *  a secured piece is never opened unasked. Null when there is nothing to open. */
function openingPiece<T extends Pick<CatalogRow, "key" | "secured" | "lifecycle">>(rows: ReadonlyArray<T>): T | null {
  const open = rows.filter((r) => !r.secured)
  return open.find((r) => r.lifecycle.stage === "awaiting_approval") ?? open[0] ?? null
}
/** PURE — step 07 of the flow (round QZ pass 7, lane UC — reviewer: "06 · 0 with a delivery receipt" beside "07 · 1 with results",
 *  under a footer that said results count only from receipts). A result is a MEASURE on the record (opens, clicks, scans, leads),
 *  which a provider can report without a delivery receipt; the step now says so, naming the measures, instead of implying a receipt. */
function outcomeStep(rows: ReadonlyArray<Pick<CatalogRow, "engagement" | "attributedResults" | "lifecycle">>): { count: number; unit: string } {
  const withResults = rows.filter((r) => r.engagement || r.attributedResults)
  const noReceipt = withResults.filter((r) => r.lifecycle.stage !== "delivered" && r.lifecycle.stage !== "recovered")
  if (!noReceipt.length) return { count: withResults.length, unit: "with results" }
  // the measures named are OUTCOMES (opens, clicks, scans, leads…); a reach count (recipients, delivered, pieces mailed) is not what
  // the piece earned, and "delivered" beside "without a delivery receipt" would contradict itself
  const words = [...new Set(noReceipt.flatMap((r) => [...Object.keys(r.engagement ?? {}), ...Object.keys(r.attributedResults ?? {})]).filter((k) => !REACH_MEASURES.has(k)).map((k) => MEASURE[k] ?? "other measure"))].slice(0, 3)
  const all = noReceipt.length === withResults.length
  if (!words.length) return { count: withResults.length, unit: `with results · ${all ? (withResults.length === 1 ? "it was" : "all were") : `${noReceipt.length} were`} reported without a delivery receipt` }
  const said = words.length > 1 ? `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}` : words[0]
  // ONE piece: print its measured values (wave 159 round QZ final capture — the scorer: "its open rate and click rate" named two
  // rates and showed neither number). Across several pieces a rate cannot be added up, so the step keeps naming the measures.
  if (withResults.length === 1) {
    const valued = outcomeValues(noReceipt[0])
    if (valued) return { count: 1, unit: `with results · ${valued} (no delivery receipt)` }
  }
  return { count: withResults.length, unit: `with results · ${all ? (withResults.length === 1 ? "its" : "their") : `${noReceipt.length} by`} ${said}, reported without a delivery receipt` }
}
/** PURE — one piece's OUTCOME measures with their values, rates as percentages ("open rate 46.2% · click rate 7.9%"); a reach count
 *  is left out, as in outcomeStep. Null when the piece carries no outcome number. */
function outcomeValues(r: Pick<CatalogRow, "engagement" | "attributedResults">): string | null {
  const parts = [...Object.entries(r.engagement ?? {}), ...Object.entries(r.attributedResults ?? {})]
    .filter(([k, v]) => !REACH_MEASURES.has(k) && typeof v === "number" && Number.isFinite(v))
    .slice(0, 3)
    .map(([k, v]) => (/_rate$/.test(k) ? `${MEASURE[k] ?? "other measure"} ${Math.round(v * 10) / 10}%` : `${v.toLocaleString("en-US")} ${MEASURE[k] ?? "other measure"}`))
  return parts.length ? parts.join(" · ") : null
}
const REACH_MEASURES = new Set(["recipients", "delivered", "pieces_mailed"])
/** PURE — step 06 of the flow (round QZ pass 2, lane FQ2): it counted every piece with ANY receipt — a production record included —
 *  as "with a receipt", beside the strip's "Delivered 0" (reviewers S1, S2: two kinds of receipt under one word). It now counts the
 *  pieces HANDED OFF (the sent, delivered and recovered stages the strip counts) and says how many a delivery receipt proves. */
function handedOffStep(rows: ReadonlyArray<Pick<CatalogRow, "lifecycle">>): { count: number; unit: string } {
  const handed = rows.filter((r) => r.lifecycle.stage === "sent" || r.lifecycle.stage === "delivered" || r.lifecycle.stage === "recovered").length
  const delivered = rows.filter((r) => r.lifecycle.stage === "delivered" || r.lifecycle.stage === "recovered").length
  return { count: handed, unit: handed === 0 ? "handed off" : `handed off · ${delivered} with a delivery receipt` }
}
/** The sources whose awaiting piece the APPROVAL QUEUE's door (app/api/approvals/approve/route.ts → cascadeApprove) also decides —
 *  since round QZ pass 11 (lane YF, OI-P7-3) by the SAME one function as this panel's own Approve button (approveAgentAction →
 *  decideContentPieceApproval), which the panel offers exactly when that function admits the seat — lib/marketing/content-catalog.ts offerActions,
 *  the `case "newsletter_campaigns": case "direct_mail_campaigns": case "blog_posts": case "podcast_episodes":` arm. test:wave159-va
 *  holds this list equal to that arm. */
const QUEUE_DECIDED_SOURCES: ReadonlySet<string> = new Set(["newsletter_campaigns", "direct_mail_campaigns", "blog_posts", "podcast_episodes"])
/** PURE — what the story lists as not available (round QZ pass 8, lane VA). A piece of a queue-decided source that IS in the viewer's
 *  approval queue is the viewer's to decide in Approvals, so the panel's "approving from this panel is for a broker or admin" is not
 *  said beside "It is in your approval queue". Every other refusal stands, and nothing is offered that the door would refuse. */
/*  ROUND QZ PASS 12 (lane AA): a piece that carries its door's decision (CatalogRow.decision) is said ONCE, by storyDecision — where
 *  the viewer decides it (a compliance officer's "decided on the Approvals page" refusal of this panel is not also listed), or the
 *  door's reason it is not theirs (not repeated under "Not available"). A piece without one keeps the rule above. */
function storyBlocked(r: Pick<CatalogRow, "blocked" | "sourceType" | "sourceId" | "lifecycle" | "decision">, queueIds: ReadonlySet<string> | null): CatalogRow["blocked"] {
  const d = r.lifecycle.stage === "awaiting_approval" ? r.decision : null
  if (d) return d.mine ? r.blocked.filter((b) => b.kind !== "approve") : r.blocked.filter((b) => !(b.kind === "approve" && b.reason === d.reason))
  const decidedInQueue = r.lifecycle.stage === "awaiting_approval" && !!queueIds?.has(r.sourceId) && QUEUE_DECIDED_SOURCES.has(r.sourceType)
  return decidedInQueue ? r.blocked.filter((b) => b.kind !== "approve") : r.blocked
}
/** PURE — the look of "Review them in Approvals" (round QZ pass 8, lane VA — reviewer T2, studio-create-choice: with a Create form
 *  open it was a second dark primary on the page): filled while it is the tab's next step, outlined while a Create form is open. */
function approvalsLinkClass(createOpen: boolean): string {
  return createOpen ? "border border-border bg-card text-foreground hover:bg-muted" : "bg-primary text-primary-foreground hover:bg-primary/90"
}
/** @proofSeam test:wave159-fd, test:wave159-fq2, test:wave159-uc, test:wave159-va and test:wave159-aa drive these on fixture rows; their production caller is ContentCommandCenter below. */
export const contentCommandCenterProofSeam = { decisionsEmptyLine, queueSourceIds, studioIsEmpty, catalogView, handedOffStep, mediaCaption, MediaTile, groupKey, previewBeyondTitle, openingPiece, outcomeStep, APPROVAL_RULE_LINE, elsewhereDecider, storyFacts, chainLine, approvalsLinkClass, storyBlocked, QUEUE_DECIDED_SOURCES, approvalTally, storyDecision }

export default function ContentCommandCenter({ initialGallery = null, onNewCampaign, onEmptyChange, createPanel: createPanelNode = null }: {
  initialGallery?: { purpose: string | null; listingId: string | null } | null
  /** round QZ pass 2 (lane FQ2): the studio's Create → Book / Presentation panel, drawn right under the Catalog's heading (it sat
   *  below the whole catalog, so its copy choice was ~2,950 px down the page — reviewer S2). Round QZ pass 8 (lane VA): an element
   *  that takes `onOpenChange` (ArtifactPdfStudio does) is handed one, so the Catalog knows while a Create form is open. */
  createPanel?: ReactNode
  /** round QZ (lane FD): the studio's "New campaign" dialog — the empty state's secondary action (else a link to the Campaigns tab) */
  onNewCampaign?: () => void
  /** round QZ (lane FD): told whether the Command Center is empty, so the page shows ONE empty state */
  onEmptyChange?: (empty: boolean) => void
} = {}) {
  const [rows, setRows] = useState<CatalogRow[]>([])
  const [stages, setStages] = useState<Array<{ stage: Stage; label: string }>>([])
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [scopeLabel, setScopeLabel] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  /** the committed query — a search runs on Enter / Search, not on every keystroke */
  const [query, setQuery] = useState("")
  const [stage, setStage] = useState<Stage | "all">("all")
  // null until the person chooses — catalogView picks the opening grouping from the rows (never one empty bucket)
  const [chosenView, setView] = useState<View | null>(null)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  // round QZ pass 7 (lane UC): true while the story shows the piece the page opened on (openingPiece), not one the person chose —
  // below lg it then stays hidden (it sat orphaned after every card at 390); at lg it fills the side column beside the list.
  const [openedUnasked, setOpenedUnasked] = useState(false)
  // round QZ (lane QT): a gallery link from elsewhere in the app (a listing, a contact, the Academy, the brand kit) opens the studio
  // on its gallery, with that link's purpose and listing
  const [designOpen, setDesignOpen] = useState<{ id: string | null; gallery?: { purpose: string | null; listingId: string | null } | null } | null>(initialGallery ? { id: null, gallery: initialGallery } : null)
  const [busy, setBusy] = useState<CatalogActionKind | null>(null)
  const [actionMessage, setActionMessage] = useState<string | null>(null)
  const [qrTarget, setQrTarget] = useState("")
  // 159K2 (canary 5): the compliance officer's note, recorded with an approve / send on the action ledger
  const [complianceNote, setComplianceNote] = useState("")
  type Linkable = Awaited<ReturnType<typeof listLinkableCampaigns>>
  type Platform = Awaited<ReturnType<typeof getPlatformMarketingSummary>>
  const [linkable, setLinkable] = useState<Linkable | null>(null)
  const [platform, setPlatform] = useState<Platform | null>(null)
  const [linkTo, setLinkTo] = useState("")
  const [linking, setLinking] = useState(false)
  const detailHeading = useRef<HTMLHeadingElement>(null)
  // round QZ pass 8 (lane VA): true while a Create form is open — then "Review them in Approvals" steps back to a secondary button
  const [createOpen, setCreateOpen] = useState(false)
  const createPanel = isValidElement<{ onOpenChange?: (open: boolean) => void }>(createPanelNode) ? cloneElement(createPanelNode, { onOpenChange: setCreateOpen }) : createPanelNode

  const load = useCallback(async () => {
    setLoading(true)
    const res = await getContentCommandCenter({ search: query.trim() || null })
    setLoading(false)
    setLoaded(true)
    setStages(res.stages ?? [])
    if (!res.success) { setError(res.error ?? "Your content couldn't be loaded."); setRows([]); return }
    setError(null)
    setRows(res.rows)
    setNotice(res.notice)
    setScopeLabel(res.scopeLabel)
  }, [query])

  useEffect(() => { void load() }, [load])
  // The viewer's own approval queue — the same door and count as the home's "N items waiting for your approval" (see
  // decisionsEmptyLine). undefined while loading, null when it could not be read.
  const [queueIds, setQueueIds] = useState<Set<string> | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    fetch("/api/approvals/pending").then((r) => (r.ok ? r.json() : null)).then((body) => { if (live) setQueueIds(queueSourceIds(body)) }).catch(() => { if (live) setQueueIds(null) })
    return () => { live = false }
  }, [rows])
  useEffect(() => {
    void listLinkableCampaigns().then(setLinkable)
    void getPlatformMarketingSummary().then(setPlatform)
  }, [])

  const stageCount = useMemo(() => {
    const c = new Map<Stage, number>()
    for (const r of rows) c.set(r.lifecycle.stage, (c.get(r.lifecycle.stage) ?? 0) + 1)
    return c
  }, [rows])
  const shown = useMemo(() => (stage === "all" ? rows : rows.filter((r) => r.lifecycle.stage === stage)), [rows, stage])
  const contactNo = useMemo(() => {
    const m = new Map<string, number>()
    for (const r of shown) if (r.recipientContactId && !m.has(r.recipientContactId)) m.set(r.recipientContactId, m.size + 1)
    return m
  }, [shown])
  const view = catalogView(chosenView, rows)
  // round QZ (lane FR-B): by status the list files under the strip's own stage names, in the strip's order
  const stageLabel = useMemo(() => new Map(stages.map((s) => [s.stage, s.label] as const)), [stages])
  const groups = useMemo(() => {
    const m = new Map<string, CatalogRow[]>()
    for (const r of shown) { const k = groupKey(r, view, contactNo, stageLabel); m.set(k, [...(m.get(k) ?? []), r]) }
    const entries = [...m.entries()]
    if (view !== "status") return entries
    const at = new Map(stages.map((s, i) => [s.label, i] as const))
    return entries.sort((a, b) => (at.get(a[0]) ?? stages.length) - (at.get(b[0]) ?? stages.length))
  }, [shown, view, contactNo, stageLabel, stages])
  const handedOff = useMemo(() => handedOffStep(shown), [shown])
  const outcome = useMemo(() => outcomeStep(shown), [shown])
  const decisions = useMemo(() => shown.filter((r) => r.nextAction).sort((a, b) => Number(b.nextAction!.status === "proposed") - Number(a.nextAction!.status === "proposed")).slice(0, 6), [shown])
  const flow = useMemo(() => {
    const isPool = (r: CatalogRow) => r.artifact === "topic" || r.artifact === "idea"
    const isBrief = (r: CatalogRow) => r.artifact === "script" || r.artifact === "text_draft" || r.artifact === "template"
    const topics = new Set(shown.flatMap((r) => r.topics.map((t) => t.id)))
    return [
      { n: "01", step: "Topic pool", what: "Questions people are asking", count: shown.filter(isPool).length + topics.size, unit: "topics and ideas" },
      { n: "02", step: "Brief", what: "Scripts and drafts", count: shown.filter(isBrief).length, unit: "briefs" },
      // OC-28: what is MADE (artifacts) and how it TRAVELS (channels) are two lists — a video is something made, never a channel
      { n: "03", step: "Content version", what: "Made: flyer, slide deck, booklet, blog, newsletter, avatar video, mail piece, email, QR, social post", count: shown.filter((r) => !isPool(r) && !isBrief(r)).length, unit: "pieces" },
      { n: "04", step: "Audience and sender", what: "Who it reaches and whose name it carries, approved first", count: shown.filter((r) => r.lifecycle.stage === "awaiting_approval").length, unit: "awaiting approval" },
      { n: "05", step: "Schedule", what: "Approved and waiting for its time", count: shown.filter((r) => r.lifecycle.stage === "scheduled").length, unit: "scheduled" },
      { n: "06", step: "Handed off", what: "Sent by email, text, social, portal, mail or website — handed over, and delivered only where a delivery receipt proves it", count: handedOff.count, unit: handedOff.unit },
      { n: "07", step: "Outcome", what: "Opens, views, scans and leads it earned", count: outcome.count, unit: outcome.unit },
    ]
  }, [shown, handedOff, outcome])
  const selected = rows.find((r) => r.key === selectedKey) ?? null
  // wave 159 round QZ (lane SC2): with no decision waiting the card still says where to start — a draft on this list (reviewer S1:
  // three drafts and two pieces awaiting approval, and nothing on the page ranked them)
  const firstDraft = useMemo(() => shown.find((r) => r.lifecycle.stage === "draft" && !r.secured) ?? null, [shown])
  // round QZ (lane SB, reviewer S1: ten chips, half of them at 0, competed with the one primary) — a stage with nothing in it has
  // no chip (owner: "if there is nothing new, then dont show those sections"); the one being viewed stays so it can be left
  const stripStages = stages.filter((s) => (stageCount.get(s.stage) ?? 0) > 0 || stage === s.stage)
  // round QZ (lane FD): step 04's count IS the one the decisions card states (same rows, same filter) — read from `flow`
  const awaitingShown = flow.find((f) => f.n === "04")?.count ?? 0
  // round QZ pass 12 (lane AA): how many of those pieces are the viewer's, and where each is decided — by the decision each piece's
  // OWN door makes for this seat (approvalTally), the viewer's queue only for a piece whose door this screen asks no rule of.
  // TOMBSTONE: `yoursShown` (the awaiting pieces found in the viewer's queue) and `elsewhere` (the ones it did not hold) — lane TA's
  // and lane VA's — merged onto approvalTally above, which keeps both readings for a piece that carries no decision.
  const tally = approvalTally(shown, queueIds)
  const empty = studioIsEmpty({ loaded, error, total: rows.length, query })
  // the work waiting on the viewer leads the tab only once a reading exists: never over an error, a first load or the one empty state
  const ready = !error && !(loading && rows.length === 0) && !empty
  useEffect(() => { onEmptyChange?.(empty) }, [empty, onEmptyChange])

  function choose(r: CatalogRow, unasked = false) {
    setSelectedKey(r.key); setActionMessage(null); setQrTarget(r.qrLinks[0]?.targetUrl ?? ""); setLinkTo(""); setComplianceNote("")
    setOpenedUnasked(unasked)
    // the page opening on a piece never moves focus; a person's choice brings its story to them
    if (!unasked) requestAnimationFrame(() => detailHeading.current?.focus())
  }
  // round QZ pass 7 (lane UC): until the person chooses, the story opens on the first piece awaiting approval (openingPiece) — the
  // same `choose` path, so its QR destination and notes start exactly as a click would start them
  useEffect(() => {
    // a person's choice holds while its piece exists; the piece the page opened on follows the filter
    if (selectedKey && (openedUnasked ? shown : rows).some((r) => r.key === selectedKey)) return
    const first = openingPiece(shown)
    if (first) choose(first, true)
    else if (selectedKey) { setSelectedKey(null); setOpenedUnasked(false) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-run when the list changes, never on the person's own choice
  }, [rows, shown])
  // The "Approval and next steps" pieces, rendered once each and placed by both layouts (phone cards and the md+ table).
  // The step control is a ≥44px touch target in both; it opens the piece through the one `choose` handler.
  const decisionStep = (r: CatalogRow) => (
    // visibly a link (a phone has no hover to reveal one)
    <button type="button" onClick={() => choose(r)} className={`inline-flex min-h-touch items-center text-left font-medium text-primary underline underline-offset-2 ${focusRing}`}>{r.nextAction!.actionLabel ?? "Next step"}</button>
  )
  const decisionContext = (r: CatalogRow) => `${r.title} · ${r.artifactLabel} · ${r.channelLabels.join(", ") || "no delivery channel"}`
  const decisionState = (r: CatalogRow) => (
    <span className="inline-flex rounded-full bg-warning/10 px-2.5 py-0.5 text-xs font-semibold text-warning">{NEXT_STATUS[r.nextAction!.status] ?? "In progress"}</span>
  )

  async function act(row: CatalogRow, kind: CatalogActionKind) {
    setBusy(kind)
    setActionMessage(null)
    let res: { success: boolean; error?: string; row?: CatalogRow | null }
    try {
      const resp = await fetch(CONTENT_COMMAND_DOOR, {
        method: "POST", headers: { "Content-Type": "application/json" },
        // expectedVersion: the version this screen showed — a compliance approve / send refuses if the campaign changed since
        body: JSON.stringify({ sourceType: row.sourceType, sourceId: row.sourceId, action: kind, targetUrl: kind === "change_qr_destination" ? qrTarget : null,
          expectedVersion: row.version ?? null, reason: kind === "compliance_approve" || kind === "compliance_send" ? complianceNote.trim() || null : null }),
      })
      res = await resp.json()
    } catch {
      res = { success: false, error: "That didn't reach the server. Check your connection and try again." }
    }
    setBusy(null)
    setActionMessage(res.success ? `Done. It now reads: ${res.row?.lifecycle?.label ?? res.row?.statusLabel ?? "unknown"}.` : res.error ?? "That didn't go through.")
    if (res.row) setRows((prev) => prev.map((r) => (r.key === res.row!.key ? res.row! : r)))
    else if (res.success) await load()
  }

  async function linkToCampaign(row: CatalogRow) {
    if (!linkTo) { setActionMessage("Choose a campaign first."); return }
    setLinking(true)
    const r = await registerCampaignSource({ campaignId: linkTo, sourceTable: row.sourceType as ContentSourceTable, sourceId: row.sourceId, assetName: row.title })
    setLinking(false)
    setActionMessage(r.success ? "Linked. It now counts toward that campaign and waits for its approval." : r.error ?? "It wasn't linked.")
    if (r.success) await load()
  }

  const canLink = !!selected && !selected.secured && !!linkable?.linkableSources.includes(selected.sourceType as ContentSourceTable)
  const budget = selected?.campaign ? linkable?.campaigns.find((c) => c.id === selected.campaign!.id) ?? null : null
  // round QZ pass 12 (lane AA): the story says where the viewer decides a waiting piece from the same decision as the card
  const said = selected ? storyDecision(selected, queueIds ?? null) : null
  const facts = selected ? storyFacts(selected, budget, !!said && said.kind !== "elsewhere") : null

  return (
    <div className="space-y-6">
      <section aria-labelledby="ccc-title" className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          {/* round QZ pass 2 (lane FQ2): ONE name — the page is the Marketing Studio, this tab is its Catalog (it was also called
              "Command Center" in the tab bar and "Content & Channel Command Center" here, which collides with the AI Command Center) */}
          {/* round QZ pass 7 (lane UC — reviewer: three titles on one screen, the top bar's "Marketing Studio", the studio card's line
              and this tab's "Catalog" under an eyebrow "Every format and delivery path"): the eyebrow is gone. Its idea survives in the
              description below ("Everything you can see is here") and in step 03's list of what is made. */}
          <h2 id="ccc-title" className="text-2xl font-bold tracking-tight text-foreground sm:text-3xl">Catalog</h2>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Start from the question your clients are asking, not from a posting schedule. Everything you can see is here — where it is going,
            who owns the next step, and what happened after it went out.
          </p>
          <p className="pt-1 text-xs text-muted-foreground">Showing: <span className="font-medium text-foreground">{scopeLabel ?? "unknown scope"}</span></p>
        </div>
        {/* round QZ (lane FD): hidden while the studio is EMPTY (nothing to search; its one empty state below carries "Open the
            Design Studio"). The search box takes the whole first row below sm — at 390 it was squeezed to ~65 px beside two buttons. */}
        {empty ? null : <form className="flex w-full flex-wrap items-center gap-2 sm:w-auto" role="search" onSubmit={(e) => { e.preventDefault(); setQuery(search) }}>
          <label htmlFor="ccc-search" className="sr-only">Search a topic, title or campaign</label>
          <div className="relative min-w-0 basis-full sm:basis-auto sm:flex-1 sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
            <Input id="ccc-search" className="min-h-touch pl-8" placeholder="Topic, title or campaign" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <Button onClick={() => { if (query !== search) setQuery(search); else void load() }} type="button" variant="outline" className="min-h-touch" disabled={loading} aria-label={loading ? "Loading" : "Refresh"}>
            {loading ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : <RefreshCw className="h-4 w-4" aria-hidden />}
            <span className="ml-1.5">{query !== search ? "Search" : "Refresh"}</span>
          </Button>
          {/* round QZ pass 7 (lane UC — reviewer: three dark filled controls compete): outlined, so the decisions card's "Review them
              in Approvals" is the tab's one filled call to action. The empty studio's "Open the Design Studio" stays its primary. */}
          <Button type="button" variant="outline" className="min-h-touch" onClick={() => setDesignOpen({ id: null })}>
            <Palette className="mr-1.5 h-4 w-4" aria-hidden />Design Studio
          </Button>
        </form>}
      </section>
      {/* round QZ pass 2 (lane FQ2) put the flow full width and the decisions card above the story; pass 6 (lane TA) moved the
          decisions card above the flow. ROUND QZ PASS 8 (lane VA — reviewer T2: the work waiting on the agent sat below the tab
          strip, the Catalog intro, search, the Create card and the status chips; at 390 the pieces were screens down): it now comes
          DIRECTLY under the Catalog heading, above the Create card and the chips, whenever a reading exists (`ready` — never over an
          error, a first load or the one empty state). The order on every width: heading → decisions → Create → chips → flow →
          artifacts → story. Its results footnote moved to the flow it describes. */}
      {ready ? (
        <section aria-labelledby="ccc-decisions" className="rounded-2xl border border-border bg-card p-5 shadow-sm">
          <h3 id="ccc-decisions" className="text-lg font-semibold text-foreground">Approval and next steps</h3>
          {decisions.length === 0 ? (
            <>
              <p className="mt-3 text-sm text-muted-foreground" data-ccc-decisions-line="">{decisionsEmptyLine(awaitingShown, tally.yours, tally.elsewhere, tally.where)}</p>
              {/* round QZ pass 11 (lane YA — reviewer: two dense paragraphs of approval rules above the button): the rule is not legal
                  text, so it waits behind "Who can approve?" — the same words, one tap away. */}
              {awaitingShown > 0 ? <details className="mt-1 text-xs text-muted-foreground" data-ccc-approval-rules=""><summary className={`inline-flex min-h-touch cursor-pointer items-center gap-1 font-medium text-foreground ${focusRing}`}><ChevronDown className="h-3.5 w-3.5" aria-hidden />Who can approve?</summary><p className="pb-1" data-ccc-approval-rule="">{APPROVAL_RULE_LINE}</p></details> : null}
              {/* round QZ pass 7 (lane UC — reviewer, 1440: the link touched the button, 0 px apart): one wrapping row with a 16 px gap
                  between the two targets (12 px between rows when they wrap at 390) */}
              {tally.where.approvals || tally.where.videoLibrary.length || firstDraft ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-3" data-ccc-next-row="">
                  {tally.where.approvals ? (
                    // round QZ pass 8 (lane VA): a secondary button while a Create form is open (approvalsLinkClass)
                    <a href="/approvals" data-ccc-your-approvals="" data-create-open={createOpen ? "" : undefined} className={`inline-flex min-h-touch items-center gap-1.5 rounded-md px-4 text-sm font-medium ${approvalsLinkClass(createOpen)} ${focusRing}`}>
                      Review {tally.where.approvals === 1 ? "it" : "them"} in Approvals<ArrowRight className="h-4 w-4" aria-hidden />
                    </a>
                  ) : null}
                  {/* round QZ pass 12 (lane AA): a script of the viewer's is decided in the video library — its one door — so the card
                      links there too; the filled look only when there is no Approvals link beside it (one filled call to action) */}
                  {tally.where.videoLibrary.length ? (
                    <a href={VIDEO_LIBRARY_HREF} data-ccc-video-library="" className={tally.where.approvals ? `inline-flex min-h-touch items-center gap-1 text-sm font-medium text-primary underline underline-offset-2 ${focusRing}` : `inline-flex min-h-touch items-center gap-1.5 rounded-md px-4 text-sm font-medium ${approvalsLinkClass(createOpen)} ${focusRing}`}>
                      Open the video library<ArrowRight className="h-4 w-4" aria-hidden />
                    </a>
                  ) : null}
                  {firstDraft ? (
                    <button type="button" onClick={() => choose(firstDraft)} data-ccc-first-draft className={`inline-flex min-h-touch items-center text-left text-sm font-medium text-primary underline underline-offset-2 ${focusRing}`}>
                      Next: open the draft &ldquo;{firstDraft.title}&rdquo;
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          ) : (
            // Two renderings of ONE list (wave 159, 159K2 follow-up 2): below md each decision is a card, from md up the
            // same decisions sit in a table inside a horizontal scroll container. Both call the one `choose` handler
            // through the one `decisionStep` control, and both carry the same accessible name (DECISIONS_CAPTION).
            <>
              <ol aria-label={DECISIONS_CAPTION} className="mt-3 divide-y divide-border md:hidden">
                {decisions.map((r) => (
                  <li key={r.key} className="space-y-1.5 py-3">
                    {decisionStep(r)}
                    <p className="text-xs text-muted-foreground">{decisionContext(r)}</p>
                    <dl className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
                      <div className="flex items-center gap-1.5"><dt className="text-muted-foreground">Responsible:</dt><dd className="text-foreground">{r.nextAction!.managerLabel ?? "You"}</dd></div>
                      <div className="flex items-center gap-1.5"><dt className="sr-only">State:</dt><dd>{decisionState(r)}</dd></div>
                    </dl>
                  </li>
                ))}
              </ol>
              <div className="mt-3 hidden md:block overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">{DECISIONS_CAPTION}</caption>
                  <thead>
                    <tr className="border-b border-border text-xs uppercase tracking-wide text-muted-foreground">
                      <th scope="col" className="py-2 pr-2 font-semibold">Decision</th>
                      <th scope="col" className="py-2 pr-2 font-semibold">Responsible</th>
                      <th scope="col" className="py-2 font-semibold">State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {decisions.map((r) => (
                      <tr key={r.key} className="border-b border-border last:border-0 align-top">
                        <td className="py-2.5 pr-2">
                          {decisionStep(r)}
                          <span className="block text-xs text-muted-foreground">{decisionContext(r)}</span>
                        </td>
                        {/* each cell's first line sits level with the 44 px step control beside it */}
                        <td className="py-2.5 pr-2 text-foreground"><span className="inline-flex min-h-touch items-center">{r.nextAction!.managerLabel ?? "You"}</span></td>
                        <td className="py-2.5"><span className="inline-flex min-h-touch items-center">{decisionState(r)}</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>
      ) : null}
      {/* The Design Studio is a `fixed inset-0` dialog, but it sat here as a direct child of this `space-y-6` column, and
          Tailwind v4's space-y gives every child but the last a bottom margin — so the dialog stopped 24 px short of the
          viewport and the dashboard showed through underneath (measured on the running app, wave 159 lane ZP: box
          (0,0)–(1440,876) of 1440×900, computed margin "0px 0px 24px"). A display:contents wrapper has no box, so the
          margin lands nowhere and the dialog is no longer a child of the column. */}
      {createPanel}
      {designOpen ? <div className="contents"><DesignStudioEditor initialDesignId={designOpen.id} initialGallery={designOpen.gallery ?? null} onClose={() => { setDesignOpen(null); void load() }} /></div> : null}

      {platform && platform.visible ? (
        <section aria-labelledby="ccc-platform" className="rounded-2xl border border-held/30 bg-held/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 id="ccc-platform" className="text-sm font-semibold text-foreground">VIPAgents.ai&apos;s own marketing <span className="ml-1 rounded-full bg-held/10 px-2 py-0.5 text-xs font-semibold text-held">Platform staff only</span></h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Posts: {platform.drafts ? `${platform.drafts.draft} drafts · ${platform.drafts.approved} approved · ${platform.drafts.posted} posted` : "unknown"} ·
                Platform campaigns: {platform.campaigns ? `${platform.campaigns.total} (${platform.campaigns.live} live)` : "unknown"}
              </p>
              {platform.error ? <p className="mt-1 text-xs text-warning">{platform.error}</p> : null}
            </div>
            <a href={platform.href} className={`inline-flex min-h-touch items-center gap-1 rounded-md px-3 text-sm font-medium text-primary underline underline-offset-2 ${focusRing}`}>Open platform growth <ArrowRight className="h-4 w-4" aria-hidden /></a>
          </div>
        </section>
      ) : null}

      {notice ? <p role="status" className="rounded-xl border border-warning/30 bg-warning/5 px-4 py-3 text-sm text-warning">{notice}</p> : null}

      {empty ? null : <nav aria-label="Filter by where it stands" className="flex flex-wrap gap-2">
        <button type="button" aria-pressed={stage === "all"} onClick={() => setStage("all")} className={`inline-flex min-h-touch items-center gap-2 rounded-full border px-3 text-sm font-medium ${stage === "all" ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"} ${focusRing}`}>
          Everything <span className="tabular-nums opacity-80">{rows.length}</span>
        </button>
        {stripStages.map((s) => (
          <button key={s.stage} type="button" aria-pressed={stage === s.stage} onClick={() => setStage(stage === s.stage ? "all" : s.stage)}
            className={`inline-flex min-h-touch items-center gap-2 rounded-full border px-3 text-sm font-medium ${stage === s.stage ? "border-primary bg-primary text-primary-foreground" : "border-border bg-card text-foreground hover:bg-muted"} ${focusRing}`}>
            {s.label} <span className="tabular-nums opacity-80">{stageCount.get(s.stage) ?? 0}</span>
          </button>
        ))}
      </nav>}

      {error ? (
        <SurfaceState kind="error" title={error} detail="Nothing below is a real reading until it loads. Try again in a moment." next={{ label: "Reload the Command Center", href: "/dashboard/marketing/studio?tab=command" }} />
      ) : loading && rows.length === 0 ? (
        <SurfaceState kind="loading" title="Loading your content" />
      ) : empty ? (
        // THE ONE EMPTY STATE (round QZ, lane FD): one primary, one secondary — the zero-only flow grid, the empty decisions card
        // and the empty artifact list wait until something exists
        <section aria-labelledby="ccc-empty" data-surface-state="empty" className="mx-auto max-w-xl space-y-3 rounded-2xl border border-border bg-card p-6 text-center shadow-sm">
          <h3 id="ccc-empty" className="text-lg font-semibold text-foreground">Nothing has been made yet in what you can see.</h3>
          <p className="text-sm text-muted-foreground">Start a piece in the studio — a flyer, a postcard, a newsletter or a slide deck, drawn in your brand kit — or set up a campaign first. New pieces appear here as soon as they are drafted.</p>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <Button type="button" className="min-h-touch" onClick={() => setDesignOpen({ id: null })}>
              <Palette className="mr-1.5 h-4 w-4" aria-hidden />Open the Design Studio
            </Button>
            {onNewCampaign ? (
              <Button type="button" variant="outline" className="min-h-touch" onClick={onNewCampaign}>New campaign</Button>
            ) : (
              <a href="/dashboard/marketing/studio?tab=campaigns" className={`inline-flex min-h-touch items-center rounded-md border border-border px-4 text-sm font-medium text-foreground hover:bg-muted ${focusRing}`}>New campaign</a>
            )}
          </div>
        </section>
      ) : (
        <>
          <section aria-labelledby="ccc-flow" className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <h3 id="ccc-flow" className="text-lg font-semibold text-foreground">From a client&apos;s question to a useful answer</h3>
              <p className="mt-1 text-sm text-muted-foreground">Counts come from the records below{stage === "all" ? "" : " (filtered)"} — nothing is estimated.</p>
              <ol className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
                {flow.map((f) => (
                  <li key={f.n} className="rounded-xl border border-border bg-muted/40 p-3 last:col-span-2">
                    <p className="text-xs text-muted-foreground">{f.n}</p>
                    <p className="text-sm font-semibold text-foreground">{f.step}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{f.what}</p>
                    <p className="mt-2 text-sm text-foreground"><span className="text-lg font-bold tabular-nums">{f.count}</span> {f.unit}</p>
                  </li>
                ))}
              </ol>
              {/* round QZ pass 7 (lane UC): it said results count "only from real receipts", beside a result that has none (step 07);
                  round QZ pass 8 (lane VA): this footnote is about the flow's counts, so it sits under them, not in the decisions card */}
              <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">Results count only measured outcomes on the record — opens, clicks, scans and leads — never an estimate. Every step names who owns it and what happens next.</p>
          </section>

          {/* round QZ (lane FR-B) put the story right under the decisions card in the side column; pass 6 (lane TA) took the
              decisions card out of the grid, so the grid is ONE row — the artifacts list and, beside it at its top, the piece's story,
              which sticks while the list scrolls. */}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
            <section aria-labelledby="ccc-artifacts" className="rounded-2xl border border-border bg-card p-5 shadow-sm lg:col-start-1 lg:row-start-1">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 id="ccc-artifacts" className="text-lg font-semibold text-foreground">Pieces</h3>
                  <p className="text-sm text-muted-foreground">What was made, and separately how it reaches people. Choose one to see the whole story.</p>
                </div>
                <div className="w-full sm:w-56">
                  <label htmlFor="ccc-view" className="sr-only">Group by</label>
                  <Select value={view} onValueChange={(v) => setView(v as View)}>
                    <SelectTrigger id="ccc-view" className="min-h-touch"><SelectValue /></SelectTrigger>
                    <SelectContent>{VIEWS.map((v) => <SelectItem key={v.value} value={v.value}>{v.label}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              {shown.length === 0 ? (
                <div className="mt-5">
                  {/* an empty studio never reaches here (the one empty state above); this is a search with no match or an empty stage */}
                  <SurfaceState kind="empty" title={rows.length === 0 ? "Nothing matches that search in what you can see." : "Nothing is in that stage right now."}
                    detail={rows.length === 0 ? "Try another word, or clear the search to see everything." : "Choose Everything to see the rest."}
                    next={{ label: "Start a piece in the studio", href: "/dashboard/marketing/studio?tab=assets" }} />
                </div>
              ) : (
                <div className="mt-5 space-y-6">
                  {groups.map(([label, items]) => (
                    <div key={label} className="space-y-3">
                      {/* one group says nothing the list does not (round QZ pass 2: "No topic (7)" over every card) — its heading shows only beside another */}
                      {groups.length > 1 ? <h4 className="text-sm font-semibold text-foreground">{label} <span className="font-normal text-muted-foreground">({items.length})</span></h4> : null}
                      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        {items.map((r) => (
                          <li key={r.key}>
                            {/* round QZ pass 7 (lane UC): pressed only for the person's own choice — the piece the page opened on is not
                                a choice anyone made (below lg its story is not even shown) */}
                            <button type="button" aria-pressed={selectedKey === r.key && !openedUnasked} onClick={() => choose(r)}
                              className={`group flex h-full w-full flex-col overflow-hidden rounded-2xl border bg-card text-left shadow-sm hover:shadow-md motion-safe:transition-shadow ${selectedKey === r.key && !openedUnasked ? "border-primary ring-2 ring-primary/30" : "border-border"} ${focusRing}`}>
                              <MediaTile r={r} />
                              <span className="flex flex-1 flex-col gap-1.5 p-3">
                                <span className="flex items-start justify-between gap-2">
                                  <span className="font-semibold text-foreground">{r.secured ? <><Lock className="mr-1 inline h-3 w-3" aria-hidden /><span className="sr-only">Secured: </span></> : null}{r.title}</span>
                                </span>
                                {!r.secured && previewBeyondTitle(r.title, r.preview) ? <span className="line-clamp-3 text-xs text-muted-foreground">{previewBeyondTitle(r.title, r.preview)}</span> : null}
                                <StagePill r={r} />
                                <span className="text-xs text-muted-foreground"><span className="font-medium text-foreground">Artifact:</span> {r.artifactLabel}{!pictureOf(r) && mediaCaption(r) ? ` · ${mediaCaption(r)}` : ""}</span>
                                <span className="text-xs text-muted-foreground"><span className="font-medium text-foreground">Channels:</span> {r.channelLabels.join(", ") || "none"}</span>
                                {r.creatorName || r.createdAt ? <span className="text-xs text-muted-foreground">{[r.creatorName ? `By ${r.creatorName}` : null, r.createdAt && day(r.createdAt) !== "unknown" ? `made ${day(r.createdAt)}` : null].filter(Boolean).join(" · ")}</span> : null}
                              </span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* round QZ pass 7 (lane UC — reviewer: at 1440 this column held only "Choose a piece to see its story" over ~1,100 px of
                blank; at 390 that card sat orphaned after all eight pieces). Until the person chooses, the story opens on the first piece
                awaiting approval (openingPiece) and says so; below lg it waits for a tap (data-story="waiting" hides it there). */}
            <section aria-labelledby="ccc-detail" className="h-fit rounded-2xl border border-border bg-card p-5 shadow-sm max-lg:data-[story=waiting]:hidden lg:sticky lg:top-4 lg:col-start-2 lg:row-start-1" data-story={openedUnasked || !selected ? "waiting" : "chosen"}>
              {selected && openedUnasked ? <p className="mb-1 text-xs text-muted-foreground" data-ccc-opened-first="">{selected.lifecycle.stage === "awaiting_approval" ? "Shown first: the first piece awaiting approval." : "Shown first: the first piece on the list."} Choose any piece to see its story.</p> : null}
              <h3 id="ccc-detail" ref={detailHeading} tabIndex={-1} className="text-lg font-semibold text-foreground focus:outline-none">{selected ? selected.title : "Choose a piece to see its story"}</h3>
              {!selected ? (
                <p className="mt-2 text-sm text-muted-foreground">Where it is going, who approved it, whose name it carries, what it cost and what came back.</p>
              ) : (
                <div className="mt-3 space-y-4 text-sm">
                  <div className="space-y-1">
                    <StagePill r={selected} />
                    <p className="text-muted-foreground">{selected.lifecycle.evidence}</p>
                  </div>
                  {/* round QZ pass 7 (lane UC): a piece in the viewer's own approval queue says where it is decided — the same queue and
                      link as the decisions card (the button below, where offered, is the Command Center's, a broker's or admin's) */}
                  {/* round QZ pass 8 (lane VA — reviewer T2: "It is in your approval queue" sat over "Not available — approving from
                      this panel is for a broker or admin"): for a piece the viewer decides in Approvals, that is the one thing said
                      (storyBlocked drops the panel's own refusal); a piece someone else decides names who (elsewhereDecider). */}
                  {/* ROUND QZ PASS 12 (lane AA — the panel said "It is in your approval queue — you decide it there" above its own
                      working Approve and Reject): what the story says about deciding a waiting piece is storyDecision — from the same
                      decision as the card — so it reads "You can decide this here or in Approvals" exactly when this panel offers the
                      door's Approve, and names the video library for a script. TOMBSTONE: the queue-only line and the elsewhereDecider
                      line that stood here merged onto storyDecision, which keeps both for a piece without a decision. */}
                  {said && said.kind !== "elsewhere" ? (
                    <p className="text-sm" data-ccc-story-queue="" data-ccc-story-decide={said.kind}>
                      {said.text}
                      {said.link ? <>{" "}<a href={said.link.href} className={`inline-flex min-h-touch items-center gap-1 font-medium text-primary underline underline-offset-2 ${focusRing}`}>{said.link.label}<ArrowRight className="h-3.5 w-3.5" aria-hidden /></a></> : null}
                    </p>
                  ) : said ? (
                    <p className="text-sm" data-ccc-story-elsewhere="">{said.text}</p>
                  ) : null}
                  {selected.design ? (
                    <Button type="button" className="min-h-touch" onClick={() => setDesignOpen({ id: selected.sourceId })}>
                      <Palette className="mr-1.5 h-4 w-4" aria-hidden />Edit design <span className="ml-1 text-xs opacity-80">(revision {selected.design.revision})</span>
                    </Button>
                  ) : null}

                  <div className="space-y-2">
                    {selected.media.kind === "video" && selected.media.href ? (
                      <>
                        <video controls preload="none" playsInline poster={selected.media.poster ?? undefined} src={selected.media.href} className="w-full rounded-xl bg-primary" aria-label={`Video: ${selected.title}`} />
                        <p className="text-xs text-muted-foreground">{selected.media.note} No caption file is attached to this render.</p>
                      </>
                    ) : selected.media.kind === "audio" && selected.media.href ? (
                      <audio controls preload="none" src={selected.media.href} className="w-full" aria-label={`Audio: ${selected.title}`} />
                    ) : selected.media.kind === "video" || selected.media.kind === "audio" ? (
                      <p role="note" className={`rounded-xl border p-3 ${selected.media.state === "failed" ? "border-destructive/30 bg-destructive/5 text-destructive" : "border-border bg-muted/50 text-foreground"}`}>{selected.media.note}</p>
                    ) : null}
                    {selected.media.kind !== "video" && selected.thumbnailUrl && !selected.secured ? <img src={selected.thumbnailUrl} alt="" className="max-h-48 w-full rounded-xl object-cover" /> : null}
                    {selected.media.kind === "pdf" && selected.media.href ? (
                      <a href={selected.media.href} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-touch items-center gap-2 rounded-md bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 ${focusRing}`}>
                        <FileText className="h-4 w-4" aria-hidden /> Open printable PDF <span className="sr-only">(opens in a new tab)</span>
                      </a>
                    ) : selected.media.kind === "pdf" ? <p className="text-xs text-muted-foreground">{selected.media.note}</p> : null}
                    {selected.media.state === "secured" ? <p className="text-xs text-muted-foreground">{selected.media.note}</p> : null}
                  </div>

                  {/* ROUND QZ PASS 8 (lane VA — reviewer T2: the story was a wall of "unknown", "none" and "not stated"): a row is drawn
                      only for a fact the record holds (storyFacts); everything it does not hold is said once, in the sentence below. */}
                  {facts && (facts.madeBy || facts.sendsAs || facts.rights || facts.cost || facts.budget) ? (
                    <div className="rounded-xl border border-border p-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Identity, rights and budget</h4>
                      <dl className="mt-2 grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                        {facts.madeBy ? <><dt className="text-muted-foreground">Made by</dt><dd>{facts.madeBy}</dd></> : null}
                        {facts.sendsAs ? <><dt className="text-muted-foreground">Sends as</dt><dd>{facts.sendsAs}</dd></> : null}
                        {facts.rights ? <><dt className="text-muted-foreground">Rights</dt><dd>{facts.rights}</dd></> : null}
                        {facts.cost ? <><dt className="text-muted-foreground">What it cost</dt><dd>{facts.cost}</dd></> : null}
                        {facts.budget ? <><dt className="text-muted-foreground">Campaign budget</dt><dd>{facts.budget}</dd></> : null}
                      </dl>
                    </div>
                  ) : null}

                  {facts ? (
                    <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                      <dt className="text-muted-foreground">Artifact</dt><dd>{selected.artifactLabel}</dd>
                      {facts.channels ? <><dt className="text-muted-foreground">Channels</dt><dd>{facts.channels}</dd></> : null}
                      {facts.leadLink ? <><dt className="text-muted-foreground">Lead link</dt><dd>{facts.leadLink}</dd></> : null}
                      {facts.contact ? <><dt className="text-muted-foreground">Contact</dt><dd>{facts.contact}</dd></> : null}
                      {facts.version || facts.expires ? <><dt className="text-muted-foreground">Version</dt><dd>{[facts.version, facts.expires ? `expires ${facts.expires}` : null].filter(Boolean).join(" · ")}</dd></> : null}
                      {facts.topic ? <><dt className="text-muted-foreground">Topic</dt><dd>{facts.topic}</dd></> : null}
                      {facts.campaign ? <><dt className="text-muted-foreground">Campaign</dt><dd>{facts.campaign}</dd></> : null}
                      {facts.purpose ? <><dt className="text-muted-foreground">Purpose</dt><dd data-testid="ccc-campaign-purpose">{facts.purpose}</dd></> : null}
                      {/* the chain (wave 158, 158I) — only the links on record, and only when it says more than Artifact and Channels */}
                      {facts.chain ? <><dt className="text-muted-foreground">Path</dt><dd data-testid="ccc-chain">{facts.chain}</dd></> : null}
                      {facts.audience ? <><dt className="text-muted-foreground">Audience</dt><dd>{facts.audience}</dd></> : null}
                      {facts.scheduled ? <><dt className="text-muted-foreground">Scheduled</dt><dd>{facts.scheduled}</dd></> : null}
                      {facts.engagement ? <><dt className="text-muted-foreground">Engagement</dt><dd>{facts.engagement}</dd></> : null}
                      {facts.results ? <><dt className="text-muted-foreground">Results</dt><dd>{facts.results}</dd></> : null}
                      {facts.lastDecision ? <><dt className="text-muted-foreground">Last decision</dt><dd>{facts.lastDecision}</dd></> : null}
                    </dl>
                  ) : null}
                  {facts?.notRecorded ? <p className="text-xs text-muted-foreground" data-ccc-not-recorded="">{facts.notRecorded}</p> : null}

                  {selected.arbiterChoice ? (
                    <div className="space-y-1 rounded-xl border border-border p-3" data-testid="ccc-arbiter-choice">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{selected.arbiterChoice?.about === "piece" ? "Decision about this piece" : "Latest decision for this person"}</h4>
                      <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                        <dt className="text-muted-foreground">Decision</dt><dd>{selected.arbiterChoice.verb}{selected.arbiterChoice.made ? ` · ${selected.arbiterChoice.made}` : ""}</dd>
                        {selected.arbiterChoice.channels.length ? <><dt className="text-muted-foreground">Channel</dt><dd>{selected.arbiterChoice.channels.join(", ")}</dd></> : null}
                        <dt className="text-muted-foreground">When</dt><dd>{selected.arbiterChoice.timing}</dd>
                        {selected.arbiterChoice.managerLabel ? <><dt className="text-muted-foreground">Accountable</dt><dd>{selected.arbiterChoice.managerLabel}</dd></> : null}
                        {selected.arbiterChoice.because ? <><dt className="text-muted-foreground">Because</dt><dd>{selected.arbiterChoice.because}</dd></> : null}
                        <dt className="text-muted-foreground">Then</dt><dd>{selected.arbiterChoice.next}</dd>
                        <dt className="text-muted-foreground">Decided by</dt><dd>{selected.arbiterChoice.decidedBy}{selected.arbiterChoice.decidedAt ? `, ${day(selected.arbiterChoice.decidedAt)}` : ""}</dd>
                      </dl>
                      {!selected.arbiterChoice.channels.length || !selected.arbiterChoice.managerLabel || !selected.arbiterChoice.because ? (
                        <p className="text-xs text-muted-foreground">Not recorded with it: {[!selected.arbiterChoice.channels.length ? "a channel" : null, !selected.arbiterChoice.managerLabel ? "who is accountable" : null, !selected.arbiterChoice.because ? "why" : null].filter(Boolean).join(", ")}.</p>
                      ) : null}
                      {selected.arbiterChoice.heldChannels.length > 0 ? (
                        <ul className="space-y-0.5 text-xs text-muted-foreground" aria-label="Channels this decision could not use">
                          {selected.arbiterChoice.heldChannels.map((h) => <li key={h}><span className="font-semibold text-foreground">Not used — </span>{h}</li>)}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                  {selected.nextAction ? (
                    <div className="space-y-1 rounded-xl border border-border p-3">
                      <p className="font-medium">Next: {selected.nextAction.actionLabel ?? "a next step"} <span className="ml-1 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">{NEXT_STATUS[selected.nextAction.status] ?? "In progress"}</span></p>
                      <p className="text-xs text-muted-foreground">Responsible: {selected.nextAction.managerLabel ?? "you"}{selected.nextAction.dueAt ? ` · Due: ${day(selected.nextAction.dueAt)}` : ""}</p>
                      {selected.nextAction.why ? <p className="text-xs">{selected.nextAction.why}</p> : null}
                    </div>
                  ) : null}
                  {selected.approvals ? (
                    <ul className="space-y-1 text-xs" aria-label="Who may approve it">
                      {selected.approvals.map((a) => <li key={a.authority} className={a.ok ? "text-success" : "text-muted-foreground"}><span className="font-semibold">{a.ok ? "You may decide" : "Not yours"}:</span> {a.label} — {a.why}</li>)}
                    </ul>
                  ) : null}
                  {selected.dependencies.length > 0 ? (
                    <ul className="space-y-1" aria-label="What it depends on">
                      {selected.dependencies.map((d) => <li key={`${d.kind}:${d.ref}`} className={d.satisfied ? "text-success" : "text-destructive"}><span aria-hidden>{d.satisfied ? "✓ " : "✗ "}</span><span className="sr-only">{d.satisfied ? "Ready: " : "Missing: "}</span>{d.note}</li>)}
                    </ul>
                  ) : null}
                  {selected.qrLinks.length > 0 ? (
                    <div className="space-y-1">{selected.qrLinks.map((q) => <p key={q.qrCodeId} className="text-xs">QR code /{unknown(q.slug)} → {unknown(q.targetUrl)} · version {unknown(q.version)} · {q.active ? "live" : "not live"} · {q.scans === null ? "scans unknown" : `${q.scans} scan${q.scans === 1 ? "" : "s"}`}</p>)}</div>
                  ) : null}
                  {selected.actions.some((a) => a.kind === "change_qr_destination") ? (
                    <div>
                      <label htmlFor="ccc-qr" className="text-xs font-medium">New destination (the printed code stays the same)</label>
                      <Input id="ccc-qr" className="mt-1 min-h-touch" value={qrTarget} onChange={(e) => setQrTarget(e.target.value)} placeholder="https://" />
                    </div>
                  ) : null}
                  {selected.actions.some((a) => a.kind === "compliance_approve" || a.kind === "compliance_send") ? (
                    <div>
                      <label htmlFor="ccc-compliance-note" className="text-xs font-medium">Compliance note (kept on the record with your approval or send)</label>
                      <Input id="ccc-compliance-note" className="mt-1 min-h-touch" value={complianceNote} maxLength={500} onChange={(e) => setComplianceNote(e.target.value)} placeholder="Optional — what you checked" />
                    </div>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    {selected.actions.map((a) => (
                      <Button key={`${a.kind}:${a.writer}`} size="sm" variant={a.kind === "decline_proposal" || a.kind === "reject" ? "outline" : "default"} disabled={busy !== null} onClick={() => void act(selected, a.kind)} className="min-h-touch">
                        {busy === a.kind ? <Loader2 className="mr-1 h-3 w-3 motion-safe:animate-spin" aria-hidden /> : null}{a.label}
                      </Button>
                    ))}
                  </div>
                  {storyBlocked(selected, queueIds ?? null).length > 0 ? <ul className="space-y-1 text-xs text-muted-foreground">{storyBlocked(selected, queueIds ?? null).map((b) => <li key={b.kind}>Not available — {b.reason}</li>)}</ul> : null}

                  {canLink ? (
                    <div className="space-y-2 rounded-xl border border-border p-3">
                      <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Link to a campaign</h4>
                      {linkable && linkable.campaigns.length > 0 ? (
                        <div className="flex flex-wrap items-center gap-2">
                          <label htmlFor="ccc-link" className="sr-only">Campaign</label>
                          <Select value={linkTo} onValueChange={setLinkTo}>
                            <SelectTrigger id="ccc-link" className="min-h-touch w-full sm:w-56"><SelectValue placeholder="Choose a campaign" /></SelectTrigger>
                            <SelectContent>{linkable.campaigns.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent>
                          </Select>
                          <Button onClick={() => void linkToCampaign(selected)} size="sm" variant="outline" className="min-h-touch" disabled={linking || !linkTo}>
                            {linking ? <Loader2 className="mr-1 h-3 w-3 motion-safe:animate-spin" aria-hidden /> : null}Link
                          </Button>
                        </div>
                      ) : <p className="text-xs text-muted-foreground">{linkable?.error ?? "You have no campaign to add it to yet."}</p>}
                    </div>
                  ) : null}

                  <p role="status" aria-live="polite" className="text-sm">{actionMessage ?? ""}</p>
                  <div className="flex flex-wrap gap-3">
                    {selected.openHref && selected.openHref !== selected.link && selected.openHref !== selected.media.href ? (
                      <a href={selected.openHref} target="_blank" rel="noopener noreferrer" className={`inline-flex min-h-touch items-center gap-1 text-sm text-primary underline underline-offset-2 ${focusRing}`}>
                        Preview the {selected.artifactLabel.toLowerCase()} <ExternalLink className="h-3 w-3" aria-hidden /><span className="sr-only">(opens in a new tab)</span>
                      </a>
                    ) : null}
                    {selected.link ? (
                      <a href={selected.link} className={`inline-flex min-h-touch items-center gap-1 text-sm text-primary underline underline-offset-2 ${focusRing}`}>
                        {selected.secured ? "Open in its secured workspace" : "Open where it is edited"} <ArrowRight className="h-3 w-3" aria-hidden />
                      </a>
                    ) : null}
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}
      <DelegatedMarketingCard />
      <AgentDelegationPanel />
    </div>
  )
}

/** R7 / D4 — an office marketing FOR the brokerage or a team needs a delegated grant (organization_members.permissions on the
 *  delegate's tenant / team membership). Shown only to a seat whose hierarchy may grant it; the server re-checks everything. */
function DelegatedMarketingCard() {
  type Board = Awaited<ReturnType<typeof getMarketingDelegations>>
  const [board, setBoard] = useState<Board | null>(null)
  const [person, setPerson] = useState("")
  const [principal, setPrincipal] = useState("")
  const [approve, setApprove] = useState(true)
  const [message, setMessage] = useState<string | null>(null)
  const [working, setWorking] = useState(false)
  const refresh = useCallback(async () => { setBoard(await getMarketingDelegations()) }, [])
  useEffect(() => { void refresh() }, [refresh])
  if (!board || !board.success || (!board.canGrantBrokerage && board.teams.length === 0)) return null
  const principalOf = (v: string) => (v === "brokerage" ? { actsFor: "brokerage" as const, teamId: null } : { actsFor: "team" as const, teamId: v })
  async function grant() {
    if (!person || !principal) { setMessage("Choose a person and who they market for."); return }
    setWorking(true)
    const r = await grantMarketingDelegation({ memberUserId: person, ...principalOf(principal), may: approve ? ["prepare", "approve"] : ["prepare"] })
    setWorking(false)
    setMessage(r.success ? "Delegation saved." : r.error ?? "The delegation was not saved.")
    if (r.success) await refresh()
  }
  async function revoke(userId: string, actsFor: "brokerage" | "team", teamId: string | null) {
    setWorking(true)
    const r = await revokeMarketingDelegation({ memberUserId: userId, actsFor, teamId })
    setWorking(false)
    setMessage(r.success ? "Delegation removed." : r.error ?? "The delegation was not removed.")
    if (r.success) await refresh()
  }
  const teamName = (id: string | null) => board.teams.find((t) => t.id === id)?.name ?? "a team"
  const mayWords = (may: string[]) => may.map((m) => (m === "approve" ? "approve" : m === "prepare" ? "prepare" : "other")).join(" and ")
  return (
    <Card className="rounded-2xl">
      <CardHeader>
        <CardTitle className="text-base">Delegated office marketing</CardTitle>
        <CardDescription>Let an office prepare (and, if you choose, approve) marketing in the brokerage&apos;s or a team&apos;s name. It sends with that principal&apos;s brand and return address — never its own office&apos;s. An office association alone grants nothing.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={person} onValueChange={setPerson}>
            <SelectTrigger className="min-h-touch w-[220px]" aria-label="Person"><SelectValue placeholder="Person" /></SelectTrigger>
            <SelectContent>{board.people.map((p) => <SelectItem key={p.id} value={p.id}>{p.name} · {ROLE[p.userType] ?? "Team member"}</SelectItem>)}</SelectContent>
          </Select>
          <Select value={principal} onValueChange={setPrincipal}>
            <SelectTrigger className="min-h-touch w-[220px]" aria-label="Markets for"><SelectValue placeholder="Markets for" /></SelectTrigger>
            <SelectContent>
              {board.canGrantBrokerage && <SelectItem value="brokerage">The brokerage</SelectItem>}
              {board.teams.map((t) => <SelectItem key={t.id} value={t.id}>{t.name}</SelectItem>)}
            </SelectContent>
          </Select>
          <label className="flex min-h-touch items-center gap-2 text-sm"><input type="checkbox" className="h-5 w-5 shrink-0 accent-primary" checked={approve} onChange={(e) => setApprove(e.target.checked)} /> may also approve</label>
          <Button size="sm" disabled={working} onClick={() => void grant()} className="min-h-touch">{working ? <Loader2 className="mr-1 h-3 w-3 motion-safe:animate-spin" aria-hidden /> : null}Delegate</Button>
        </div>
        {message && <p role="status" className="text-xs">{message}</p>}
        {board.current.length > 0 ? (
          <ul className="space-y-1">{board.current.map((c) => (
            <li key={`${c.userId}:${c.actsFor}:${c.teamId ?? ""}`} className="flex items-center gap-2 text-xs">
              <span>{c.name} — for {c.actsFor === "brokerage" ? "the brokerage" : teamName(c.teamId)} (may {mayWords(c.may)})</span>
              <Button size="sm" variant="outline" disabled={working} onClick={() => void revoke(c.userId, c.actsFor, c.teamId)} className="min-h-touch">Remove</Button>
            </li>
          ))}</ul>
        ) : <p className="text-xs text-muted-foreground">No delegations yet.</p>}
      </CardContent>
    </Card>
  )
}
