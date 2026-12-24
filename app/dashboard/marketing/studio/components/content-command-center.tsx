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

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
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
import { Loader2, Search, ExternalLink, Lock, Play, FileText, ArrowRight, RefreshCw, Palette } from "lucide-react"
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
 *  the record carries; a link the record does not carry reads "none" / "unknown", never a default. */
function chainLine(r: CatalogRow): string {
  const topic = r.topics.length ? r.topics.map((t) => t.title ?? "untitled topic").join(" · ") : "no topic"
  const channel = r.channelLabels.length ? r.channelLabels.join(", ") : "no channel"
  const receipt = r.receipts.length ? `${r.receipts.length} receipt${r.receipts.length === 1 ? "" : "s"}` : "no receipt"
  const engagement = measures(r.engagement) ?? "engagement unknown"
  const next = r.nextAction ? `${r.nextAction.actionLabel ?? "a next step"}${r.nextAction.dueAt ? ` (${day(r.nextAction.dueAt)})` : ""}`
    : r.arbiterChoice?.nextOnRecord ? r.arbiterChoice.next : "no next trigger on record"
  return `${topic} → ${r.artifactLabel} → ${channel} → ${receipt} → ${engagement} → ${next}`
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
function decisionsEmptyLine(awaitingApproval: number, yours?: number | null): string {
  if (awaitingApproval <= 0) return "Nothing is waiting on your decision."
  if (yours === null) return `${awaitingApproval} ${awaitingApproval === 1 ? "piece is" : "pieces are"} awaiting approval.`
  const mine = Math.min(Math.max(0, yours ?? 0), awaitingApproval), rest = awaitingApproval - mine
  if (mine > 0) return `${mine} ${mine === 1 ? "piece is" : "pieces are"} waiting for your approval.${rest > 0 ? ` ${rest} more ${rest === 1 ? "is with its approver" : "are with their approver"}.` : ""}`
  return `Nothing is waiting on your decision — ${awaitingApproval} ${awaitingApproval === 1 ? "piece is with its approver" : "pieces are with their approver"}.`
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
const APPROVAL_RULE_LINE = "The agent who made a piece can approve it, and so can a team lead or broker over that agent — the first decision counts, unless your brokerage's publication policy reserves that kind of piece for a broker."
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
  return { count: withResults.length, unit: `with results · ${all ? (withResults.length === 1 ? "its" : "their") : `${noReceipt.length} by`} ${said}, reported without a delivery receipt` }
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
/** @proofSeam test:wave159-fd, test:wave159-fq2 and test:wave159-uc drive these on fixture rows; their production caller is ContentCommandCenter below. */
export const contentCommandCenterProofSeam = { decisionsEmptyLine, queueSourceIds, studioIsEmpty, catalogView, handedOffStep, mediaCaption, MediaTile, groupKey, previewBeyondTitle, openingPiece, outcomeStep, APPROVAL_RULE_LINE }

export default function ContentCommandCenter({ initialGallery = null, onNewCampaign, onEmptyChange, createPanel = null }: {
  initialGallery?: { purpose: string | null; listingId: string | null } | null
  /** round QZ pass 2 (lane FQ2): the studio's Create → Book / Presentation panel, drawn right under the Catalog's heading (it sat
   *  below the whole catalog, so its copy choice was ~2,950 px down the page — reviewer S2) */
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
  const yoursShown = queueIds ? shown.filter((r) => r.lifecycle.stage === "awaiting_approval" && queueIds.has(r.sourceId)).length : null
  const empty = studioIsEmpty({ loaded, error, total: rows.length, query })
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
          {/* round QZ pass 2 (lane FQ2): the flow takes the full width (four to a row, the seventh step spans the slot it left empty)
              and the decisions card moved into the right column ABOVE the piece's story — at 1440 the old two rows left ~400 px of
              blank beside the flow and ~1,100 px under "Choose a piece" (reviewers S1, S2). Pass 6 (below) moved the decisions card
              above the flow; the order on every width is now decisions → flow → artifacts → story. */}
          {/* ROUND QZ PASS 6 (lane TA — the review, studio): "Next: open the draft …" sat below the seven-step explainer at 390 and
              below the fold in the side column at 1440. The decisions card now comes FIRST, full width, above the flow: what is
              yours to do, then how the work moves. */}
          <section aria-labelledby="ccc-decisions" className="rounded-2xl border border-border bg-card p-5 shadow-sm">
            <h3 id="ccc-decisions" className="text-lg font-semibold text-foreground">Approval and next steps</h3>
            {decisions.length === 0 ? (
              <>
                <p className="mt-3 text-sm text-muted-foreground">{decisionsEmptyLine(awaitingShown, queueIds === undefined ? null : yoursShown)}</p>
                {awaitingShown > 0 ? <p className="mt-1 text-xs text-muted-foreground" data-ccc-approval-rule="">{APPROVAL_RULE_LINE}</p> : null}
                {/* round QZ pass 7 (lane UC — reviewer, 1440: the link touched the button, 0 px apart): one wrapping row with a 16 px gap
                    between the two targets (12 px between rows when they wrap at 390) */}
                {yoursShown || firstDraft ? (
                  <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-3" data-ccc-next-row="">
                    {yoursShown ? (
                      <a href="/approvals" data-ccc-your-approvals="" className={`inline-flex min-h-touch items-center gap-1.5 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 ${focusRing}`}>
                        Review {yoursShown === 1 ? "it" : "them"} in Approvals<ArrowRight className="h-4 w-4" aria-hidden />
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
            {/* round QZ pass 7 (lane UC): it said results count "only from real receipts", beside a result that has none (step 07) */}
            <p className="mt-4 border-t border-border pt-3 text-xs text-muted-foreground">Results count only measured outcomes on the record — opens, clicks, scans and leads — never an estimate. Every step names who owns it and what happens next.</p>
          </section>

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
          </section>

          {/* round QZ (lane FR-B) put the story right under the decisions card in the side column; pass 6 (lane TA) took the
              decisions card out of the grid, so the grid is ONE row — the artifacts list and, beside it at its top, the piece's story,
              which sticks while the list scrolls. */}
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_400px] lg:items-start">
            <section aria-labelledby="ccc-artifacts" className="rounded-2xl border border-border bg-card p-5 shadow-sm lg:col-start-1 lg:row-start-1">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 id="ccc-artifacts" className="text-lg font-semibold text-foreground">Artifacts <span className="font-normal text-muted-foreground">(kept apart from channels)</span></h3>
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
                  {selected.lifecycle.stage === "awaiting_approval" && queueIds?.has(selected.sourceId) ? (
                    <p className="text-sm" data-ccc-story-queue="">
                      It is in your approval queue.{" "}
                      <a href="/approvals" className={`inline-flex min-h-touch items-center gap-1 font-medium text-primary underline underline-offset-2 ${focusRing}`}>Review it in Approvals<ArrowRight className="h-3.5 w-3.5" aria-hidden /></a>
                    </p>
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

                  <div className="rounded-xl border border-border p-3">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Identity, rights and budget</h4>
                    <dl className="mt-2 grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                      <dt className="text-muted-foreground">Made by</dt><dd>{selected.creatorName ?? "unknown"}</dd>
                      <dt className="text-muted-foreground">Sends as</dt><dd>{selected.visibility ? SENDS_AS[selected.visibility] ?? "unknown" : "unknown"}</dd>
                      <dt className="text-muted-foreground">Rights</dt><dd>{selected.rightsVerdict === "ok" ? "Cleared" : selected.rightsVerdict ? "Not cleared — the rights record is incomplete" : selected.rights ? "Recorded, not checked" : "unknown"}</dd>
                      <dt className="text-muted-foreground">What it cost</dt><dd>{selected.providerCostVisibility === "restricted" ? "Only finance admins see this" : selected.providerCostUsd === null ? "unknown" : money(selected.providerCostUsd)}</dd>
                      <dt className="text-muted-foreground">Campaign budget</dt><dd>{!selected.campaign ? "No campaign" : budget ? `${money(budget.budgetTotal)} budget · ${money(budget.budgetSpent)} spent` : "unknown"}</dd>
                    </dl>
                  </div>

                  <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                    <dt className="text-muted-foreground">Artifact</dt><dd>{selected.artifactLabel}</dd>
                    <dt className="text-muted-foreground">Channels</dt><dd>{selected.channelLabels.join(", ") || "no delivery channel"}</dd>
                    <dt className="text-muted-foreground">Lead link</dt><dd>{selected.leadLinkVisibility === "restricted" ? "restricted to the lead desk" : selected.leadLink ? `${RELATION[selected.leadLink.relation] ?? "Linked to"} ${selected.leadLink.leadIds.length} lead${selected.leadLink.leadIds.length === 1 ? "" : "s"} · owner: ${selected.leadLink.communicationOwner === "contact" ? "the contact's agent" : "lead desk"}` : "none"}</dd>
                    <dt className="text-muted-foreground">Contact</dt><dd>{selected.recipientContactId ? "linked" : "none"}</dd>
                    <dt className="text-muted-foreground">Version</dt><dd>{unknown(selected.version)}{selected.expiresAt ? ` · expires ${day(selected.expiresAt)}` : ""}</dd>
                    <dt className="text-muted-foreground">Topic</dt><dd>{selected.topics.map((t) => t.title ?? "untitled topic").join(" · ") || "none linked"}</dd>
                    <dt className="text-muted-foreground">Campaign</dt><dd>{selected.campaign ? selected.campaign.name ?? "Unnamed campaign" : "none"}</dd>
                    <dt className="text-muted-foreground">Purpose</dt><dd data-testid="ccc-campaign-purpose">{selected.campaignPurposeLabel ?? "not stated"}</dd>
                    <dt className="text-muted-foreground">Chain</dt><dd data-testid="ccc-chain">{chainLine(selected)}</dd>
                    <dt className="text-muted-foreground">Audience</dt><dd>{selected.audience && !/^[[{]/.test(selected.audience.trim()) ? selected.audience : selected.audience ? "set on the record" : "unknown"}</dd>
                    <dt className="text-muted-foreground">Scheduled</dt><dd>{day(selected.scheduledAt)}</dd>
                    <dt className="text-muted-foreground">Engagement</dt><dd>{measures(selected.engagement) ?? "unknown"}</dd>
                    <dt className="text-muted-foreground">Results</dt><dd>{measures(selected.attributedResults) ?? "unknown"}</dd>
                    <dt className="text-muted-foreground">Last decision</dt><dd>{selected.lastDecision ? selected.lastDecision.summary ?? "recorded" : "none recorded"}</dd>
                  </dl>

                  <div className="space-y-1 rounded-xl border border-border p-3" data-testid="ccc-arbiter-choice">
                    <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{selected.arbiterChoice?.about === "piece" ? "Decision about this piece" : "Latest decision for this person"}</h4>
                    {selected.arbiterChoice ? (
                      <>
                        <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1">
                          <dt className="text-muted-foreground">Decision</dt><dd>{selected.arbiterChoice.verb}{selected.arbiterChoice.made ? ` · ${selected.arbiterChoice.made}` : ""}</dd>
                          <dt className="text-muted-foreground">Channel</dt><dd>{selected.arbiterChoice.channels.join(", ") || "none"}</dd>
                          <dt className="text-muted-foreground">When</dt><dd>{selected.arbiterChoice.timing}</dd>
                          <dt className="text-muted-foreground">Accountable</dt><dd>{selected.arbiterChoice.managerLabel ?? "not recorded"}</dd>
                          <dt className="text-muted-foreground">Because</dt><dd>{selected.arbiterChoice.because ?? "not recorded"}</dd>
                          <dt className="text-muted-foreground">Then</dt><dd>{selected.arbiterChoice.next}</dd>
                          <dt className="text-muted-foreground">Decided by</dt><dd>{selected.arbiterChoice.decidedBy}{selected.arbiterChoice.decidedAt ? `, ${day(selected.arbiterChoice.decidedAt)}` : ""}</dd>
                        </dl>
                        {selected.arbiterChoice.heldChannels.length > 0 ? (
                          <ul className="space-y-0.5 text-xs text-muted-foreground" aria-label="Channels this decision could not use">
                            {selected.arbiterChoice.heldChannels.map((h) => <li key={h}><span className="font-semibold text-foreground">Not used — </span>{h}</li>)}
                          </ul>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-xs text-muted-foreground">No decision about this person is on record, so nothing is promised to follow.</p>
                    )}
                  </div>
                  {selected.nextAction ? (
                    <div className="space-y-1 rounded-xl border border-border p-3">
                      <p className="font-medium">Next: {selected.nextAction.actionLabel ?? "a next step"} <span className="ml-1 rounded-full bg-warning/10 px-2 py-0.5 text-xs font-semibold text-warning">{NEXT_STATUS[selected.nextAction.status] ?? "In progress"}</span></p>
                      <p className="text-xs text-muted-foreground">Responsible: {selected.nextAction.managerLabel ?? "you"} · Due: {day(selected.nextAction.dueAt)}</p>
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
                  {selected.blocked.length > 0 ? <ul className="space-y-1 text-xs text-muted-foreground">{selected.blocked.map((b) => <li key={b.kind}>Not available — {b.reason}</li>)}</ul> : null}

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
