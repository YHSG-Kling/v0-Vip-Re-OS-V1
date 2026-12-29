// EXCEPTIONS FIRST (wave 108, lane 108D) — the Command Center leads with ONE sentence ("N activities
// occurred since your last visit. You need to care about M.") and the ranked exceptions, each with
// severity, why, evidence and its one action door. Everything the OS handled on its own collapses
// under "Handled automatically" WITH its counts; a category that could not be read is said, never
// shown as clear. Pure presentation over lib/kernel/exceptions-first.ts ExceptionsFirstView.
//
// WAVE 159 (lane 159K1 — directive 159K: the Command Center answers "what matters to me right now": client situation, next
// action, reason + source, deadline, assigned manager in English, money at risk, consent/approval and a one-click path, in four
// role shapes). The owner's visual reference is the look: an eyebrow and heading, four stat cards, ONE "Next best action"
// focus card, the decisions table with manager / action / state pills, and the evidence of what the AI team handled. Every
// number is the loader's (loadCommandCenter → loadExceptionsFirst); nothing here is invented, and an unread category is
// still said, never shown as clear. The kernel's own strings are shown only when they are plain English — a sentence that
// carries a stored key or a code name falls back to this file's English for its category (scripts/wave159-k1-guard.ts
// renders the panel and fails on any snake_case key, manager key or code token in the output).
//
// WAVE 159 · ROUND Z · LANE ZC (DIRECTIVE §2A: one premium design language, a unified Command Center, the decision rail; Z01,
// Z02). The same panel, recomposed in the platform design contract (app/globals.css --vip-*, `font-display`): an editorial
// serif title, the next best action as the one dark focus panel (midnight, a champagne rule and rings — the only gold on the
// page, never small text on a light surface), the four numbers on a hairline grid, the tenant's WORKSPACES as one strip of
// real links (navigation-config commandCenterWorkspaces — each tile is a page already in this seat's own menu, with a live
// count only where the loader measured one), and a slot for the decision rail (command-center-client.tsx DecisionRail),
// which sits beside the work on a wide screen and directly under the numbers on a phone. The rail's authority and its
// platform redaction are decided HERE, server-side (decisionRailFor), so a seat that may not act is never handed a button
// and platform staff are never handed a tenant's message.

import { Children, Fragment, isValidElement, type ReactNode } from "react"
import { MANAGERS } from "@/lib/kernel/manager-registry"
import { EXCEPTION_CATEGORIES, activityWindowWords, ranSentence, needsYouSentence, type ExceptionCategoryKey, type ExceptionSeverity, type ExceptionItem, type ExceptionsFirstView, type RankedException } from "@/lib/kernel/exceptions-first"
import type { AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import type { CommandCenterAction } from "@/lib/kernel/command-center"
import { AGENT_ACTION_APPROVER_USER_TYPES } from "@/lib/auth/resolve-user-role"
import type { ScopeOption } from "./scope-switcher"
import { plainLabel, STATUS_LABEL } from "@/app/components/layout/plain-label"
import { pluralize } from "@/lib/utils" // THE ONE PLURAL HELPER (was ./words.ts plural — merged, wave 159 QZ lane FK)

// ─── The four role shapes (plus the platform's and the office broker's own) ──────────────────────────────────────────────

export type CommandCenterRoleShape = "platform" | "solo" | "team" | "brokerage" | "multi_office_owner" | "office_broker"

const ROLE_SHAPE: Readonly<Record<CommandCenterRoleShape, { label: string; lens: string }>> = {
  platform: { label: "Platform staff", lens: "Totals across every brokerage — never a customer's private records." },
  solo: { label: "Solo agent and assistant", lens: "Your own book: your clients, your deals and what your AI team did for you." },
  team: { label: "Team lead", lens: "Your team's board — what your agents and their AI managers need from you." },
  // SAYS WHAT WAS CHECKED (wave 159 round QZ pass 9, lane WC — the review, owner --empty: "Brokerage with office staff" on a tenant
  // with no staff yet). commandCenterRoleShape below reaches "brokerage" from what the tenant IS NOT — not multi-office, not on
  // the solo or team plan, no team led — and never counts staff, so the label names the one fact it read: one office.
  brokerage: { label: "Single-office brokerage", lens: "The whole brokerage: deals, people, money and compliance in one place." },
  multi_office_owner: { label: "Multi-office owner", lens: "Every office, with an office filter — narrow the view to one office, team or agent." },
  // Plain words (wave 159 round QZ pass 9b, lane WF — the review, office broker: "recorded access" is the hierarchy's jargon).
  office_broker: { label: "Office broker", lens: "The offices you have access to — other offices' details stay out of this view." },
}

/** PURE — which of the Command Center's shapes this viewer sees, from REAL facts the page already resolved: platform staff
 *  (both identity columns), the tenant's plan tier (brokerages.plan_tier), whether the tenant is multi-office (the C34
 *  hierarchy reader) and the 159A0 list scope (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope). A refused or
 *  narrower list scope never reads as the owner's: unknown → the narrowest shape that still fits. */
export function commandCenterRoleShape(input: {
  isPlatform: boolean
  planTier: string | null
  multiLocation: boolean
  listScopeKind: AgentWorkListScope["kind"] | null
  leadsTeam: boolean
}): CommandCenterRoleShape {
  if (input.isPlatform) return "platform"
  if (input.multiLocation) {
    if (input.listScopeKind === "tenant") return "multi_office_owner"
    if (input.listScopeKind === "teams") return "team"
    return "office_broker"
  }
  if (input.planTier === "solo_agent") return "solo"
  if (input.planTier === "team" || input.leadsTeam || input.listScopeKind === "teams") return "team"
  return "brokerage"
}

// TOMBSTONE (wave 159, integration): `commandCenterRoleShapeLabel` was removed — it had no caller. The role's label and lens
// are read in ONE place, `ROLE_SHAPE[shape]` inside the panel below (search `const role = ROLE_SHAPE[shape]`).

/** PURE — the drill-down choices this viewer may be OFFERED, cut to the 159A0 list scope. FAIL CLOSED: a refused scope
 *  (null) offers nothing but the viewer's own default view; a tenant-wide scope keeps every option; a narrower scope keeps
 *  only the offices, teams and people it names — an office broker is never offered another office, its teams or its agents,
 *  so a ?view= URL (validated against these options) can never reach them either. Below tenant-wide, the default view is
 *  never CALLED "Whole brokerage": an office broker is told it is everything they can see, not the business. */
export function commandCenterScopeOptions(options: readonly ScopeOption[], listScope: AgentWorkListScope | null): ScopeOption[] {
  if (listScope?.kind === "tenant") return [...options]
  const all = options
    .filter((o) => o.value === "all")
    .map((o) => (/^whole brokerage$/i.test(o.label) ? { ...o, label: "Everything you can see" } : o))
  if (!listScope || listScope.kind === "none" || listScope.kind === "lead_desk") return all
  const offices = new Set(listScope.locationIds), teams = new Set(listScope.teamIds), people = new Set(listScope.userIds)
  return options.flatMap((o) => (o.value === "all" ? all : [o])).filter((o) => {
    if (o.value === "all") return true
    const [kind, id] = o.value.split(":")
    if (kind === "location") return offices.has(id)
    if (kind === "team") return teams.has(id)
    if (kind === "agent") return people.has(id)
    return false
  })
}

// ─── English for every value the kernel stores ───────────────────────────────────────────────────────────────────────────

/** `pill` sits on a white or porcelain surface; `solid` sits on the dark focus panel (white on red 4.83, on caution 4.62,
 *  on the contract blue 4.77 — scripts/ui-palette-contrast-guard.ts T6). */
const SEVERITY: Readonly<Record<ExceptionSeverity, { label: string; pill: string; solid: string; edge: string }>> = {
  // Dark mode's brighter red carries near-black text (5.2:1); white on it would be 3.6:1 (scripts/wave159-k1-guard.ts §H).
  critical: { label: "Needs you now", pill: "bg-destructive text-destructive-foreground dark:text-background", solid: "bg-destructive text-destructive-foreground dark:text-background", edge: "border-l-destructive" },
  high: { label: "Act today", pill: "bg-warning/10 text-warning", solid: "bg-vip-caution text-white", edge: "border-l-warning" },
  medium: { label: "This week", pill: "bg-info/10 text-info", solid: "bg-vip-blue text-white", edge: "border-l-info" },
}

/** The same urgency for an item this viewer may NOT decide (wave 159 round QZ, lane SA — the review, team lead at 1440: the hero
 *  said "Not yours to decide" under "Next best action / Act today"). "Needs you now" and "Act today" tell the reader to act; on
 *  an item someone else decides they state how urgent it is, never an instruction. Which items those are is the rail's answer
 *  (nextActionVerdictFor → `verdict` for the hero, `notYours` for every row), not a second rule. */
const SEVERITY_FOR_OTHERS: Readonly<Record<ExceptionSeverity, string>> = { critical: "Urgent", high: "High priority", medium: "This week" }

/** What a row whose drafts this viewer may not decide asks of them, and where its door goes: following it, and who decides. */
const FOLLOW_ONLY = { part: "Follow only — someone else decides", door: "See who decides", href: "#authority-inspector" } as const

/** Per category: what it means for the client or the business (the fallback "why"), where the signal came from (the
 *  source line), and what the person is being asked for (consent / approval / review). */
const CATEGORY_WORDS: Readonly<Record<ExceptionCategoryKey, { why: string; source: string; ask: string }>> = {
  transaction_at_risk: { why: "A deal is showing signs it could slip. A person needs to step in.", source: "Deal health scores", ask: "Review the deal" },
  human_intervention: { why: "A client is waiting on a decision only a person can make.", source: "Client decisions and approvals past their deadline", ask: "Approve or decline" },
  agent_capacity: { why: "Some agents have more work than they can take on. New work needs a rebalance.", source: "Agent workload", ask: "Rebalance the work" },
  campaign_overspend: { why: "A campaign is spending faster than its budget, or without results.", source: "Ad spend against budget", ask: "Approve the pause or keep it running" },
  compliance_approval: { why: "The Compliance Officer flagged work that needs a person's review before it goes out.", source: "Compliance checks and open compliance flags", ask: "Approve or send back" },
  billing_anomaly: { why: "A money figure disagrees with the books. Money is never corrected automatically.", source: "The books and open invoices", ask: "Review the figures" },
  mission_decision: { why: "A mission is blocked or waiting for your approval.", source: "Mission status", ask: "Decide on the mission" },
  os_health: { why: "Something the OS could not repair on its own needs attention.", source: "The self-repair log and scheduled jobs", ask: "Review the incident" },
}

/** A stored key (snake_case) or a code name (camelCase, a dotted call) — never shown to a person. */
const CODE_TOKEN = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b|\b[a-z]+[A-Z][A-Za-z0-9]*\b|\b\w+\.\w+\(/

/** PURE — the kernel's sentence when it is plain English, else this file's English for the category. */
function plainOr(text: string | null | undefined, fallback: string): string {
  const t = (text ?? "").trim()
  return t && !CODE_TOKEN.test(t) ? t : fallback
}

/** PURE — the manager an item names. WAVE 159 round QZ (lane QU0): when drafts stand behind the item, the managers who
 *  DRAFTED them (lib/kernel/exceptions-first.ts ExceptionItem.managers — the same managerLabel the decision rail prints on
 *  each card), so the next best action and the card for the same work can never name two different managers. Only an item
 *  with no draft behind it names its category's owner. */
function managerOf(item: Pick<ExceptionItem, "category" | "managers">): string {
  const drafted = (item.managers ?? []).filter((k) => k in MANAGERS)
  if (drafted.length === 0) return MANAGERS[EXCEPTION_CATEGORIES[item.category].owner].label
  const first = MANAGERS[drafted[0]].label
  return drafted.length === 1 ? first : `${first} + ${drafted.length - 1} more`
}

/** PURE — one checked area's line under "Handled automatically". With items ranked it names the managers ASSIGNED to them —
 *  managerOf, the hero's "Assigned manager" and the table's Manager column — so the evidence line and the hero can never name
 *  two managers for the same work (wave 159 round QZ, fix lane FQ1: the hero said Campaign Orchestrator while this line said
 *  "checked by Deal Coordinator" for the same pending client message). With nothing ranked it names the area's checker. */
function areaLine(c: { key: ExceptionCategoryKey; label: string; count: number }, ranked: ReadonlyArray<Pick<ExceptionItem, "category" | "managers">>): string {
  const owner = MANAGERS[EXCEPTION_CATEGORIES[c.key].owner].label
  if (c.count === 0) return `${c.label}: nothing needs you · checked by ${owner}`
  const assigned = [...new Set(ranked.filter((x) => x.category === c.key).map(managerOf))]
  return `${c.label}: ${c.count} above · assigned to ${assigned.length ? assigned.join(", ") : owner}`
}

function usd(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`
}

/** PURE — how long something has waited, in words ("2 days", "5 hours"); null when unknown.
 *  ONE RULE WITH THE DECISION CARD (wave 159 round QZ pass 9b, lane WF — the review, owner: "Oldest waiting 4 days — since it first
 *  needed a person" beside the card's "Proposed 5 days ago" for the same draft). Both read the same instant (an approval's
 *  oldestAt IS its proposedAt — lib/kernel/exceptions-first.ts humanInterventionItems, `oldest(breached.map((a) => a.proposedAt))`),
 *  but this rounded DOWN by whole days while the card (command-center-client.tsx hoursWords) rounds to the nearest, so 4.6 days
 *  read "4" here and "5" there — and 4 happened to match the card's "4 days overdue". The words are now the card's own rule:
 *  under an hour, whole hours below 48, then days rounded to the nearest. */
function waitingFor(oldestAt: string | null, now: Date): string | null {
  if (!oldestAt) return null
  const t = Date.parse(oldestAt)
  if (Number.isNaN(t)) return null
  const hours = Math.max(0, (now.getTime() - t) / 3_600_000)
  if (hours < 1) return "under an hour"
  if (hours < 48) { const r = Math.round(hours); return `${r} hour${r === 1 ? "" : "s"}` }
  return `${Math.round(hours / 24)} days`
}

/** A ledger row's status in words, in a sentence ("3 done, 1 failed") — the shell's one status vocabulary. */
function runStatus(s: string): string {
  return plainLabel(STATUS_LABEL, s, "not recorded").toLowerCase()
}

// `plural` moved to ./words.ts (lane FA), then merged onto lib/utils.ts pluralize (lane FK) — imported above, one helper.

// ─── The decision rail's authority (wave 159 round Z, lane ZC — Z02) ─────────────────────────────────────────────────────

/** What the rail may offer this viewer. Decided server-side from the SESSION's seat, by the SAME roster the decision door
 *  enforces (app/actions/command-center.ts requireApprover → AGENT_ACTION_APPROVER_USER_TYPES), so the rail can never offer a
 *  button the door refuses. The rail holds ONLY decisions this viewer may act on: `decide` shows the cards with Approve / Edit /
 *  Reject; `review` (a seat that sees the queue but may not decide it) and `platform` show COUNTS — how many wait, how many
 *  are late, which managers drafted them — never a draft, recipient or body. Platform staff act on a tenant through audited
 *  act-as, never from this queue. */
export interface DecisionRailAuthority {
  mode: "decide" | "review" | "platform"
  canDecide: boolean
  /** One plain sentence: what this viewer may do here, and who decides when it is not them. */
  line: string
  /** Review and platform modes — counts, never content. */
  totals: { waiting: number; overdue: number; byManager: Array<{ label: string; count: number }> } | null
  /** Platform mode only — the audited act-as entrance (Brokerages → Enter tenant). */
  actAsHref: string | null
  /** What waits here that THIS viewer may decide on the Approvals page (/approvals) though not in the Command Center (wave 159
   *  round QZ pass 8, lane VE): counted as theirs, never as waiting on someone else. Absent when nothing is. `cards` — each item,
   *  oldest first, as the read-only decision card the rail draws for it (pass 9k, lane WK2 — below). */
  approvalsPage?: { yours: number; overdue: number; kinds: string; cards?: ReadonlyArray<CommandCenterAction> } | null
  /** Review mode — the queue of each item counted as waiting on someone else (counts' kinds, never content), so the page can say
   *  who decides each kind (lane YL — lib/kernel/approval-authority.ts commandCenterDecidersSentence). */
  waitingOnQueues?: readonly string[]
  /** That sentence, written from the code's role sets on the server (page.tsx). Absent or empty: nothing is said. */
  deciders?: string | null
}

/** Lane YL: what the card's door admits per outcome for each marketing piece on the rail (lib/kernel/approval-sources.ts
 *  pieceDecisionsAtCard — the door's own check, asked). A piece is a key here; every other queue is not. */
export type PieceDecisions = Readonly<Record<string, NonNullable<CommandCenterAction["decide"]>>>

/* THE SAME DECISION CARD, READ-ONLY (wave 159 round QZ pass 9k, lane WK2 — the review, team lead: "the decision item is a flat grey
 * text block … no deadline or days overdue, no owner or drafter, no Confidence row and no 'Read the whole newsletter'"; fix: "render
 * the same decision card in read-only form, with 'Open the Approvals page' in place of Approve/Reject").
 * TOMBSTONE — `ApprovalsPageItem` (its kind, name, age, overdue, subject line, compliance verdict and a newsletter's opening cut to
 * `APPROVALS_PAGE_OPENING` = 600 characters) and its builders `approvalsPageSubject`, `approvalsPageSubjectLine` and
 * `approvalsPageOpening` were the grey row's data. Survivor: `approvalsPage.cards` above — the item itself, as the loader built it,
 * drawn by command-center-client.tsx DecisionCard with `door` (the Approvals page) in place of its controls: the card's own title,
 * its Deadline / Proposed / Confidence / Owner rows, the same compliance line and the same preview, with "Read the whole
 * newsletter". The body reaches this seat because the Approvals page's own gate admits it to DECIDE the item (decisionRailFor
 * `approvalsPage`) — the rail's rule is that no draft a seat "may not act on" reaches its browser, and the card's own rule is that
 * nothing is approved unread (newsletterUnseenReason); an item the gate does not admit sends nothing, as before. */

/** The Approvals page — the other door for a newsletter, blog post, podcast episode or ad (app/api/approvals/approve). */
const APPROVALS_PAGE_DOOR = { href: "/approvals", label: "Decide on the Approvals page" } as const

/** The queues the Approvals page also lists, in words. */
const APPROVALS_PAGE_NOUN: Readonly<Record<string, string>> = { newsletter: "newsletter", blog: "blog post", podcast: "podcast episode", ad_creative: "ad" }

/** PURE — "1 newsletter", "2 newsletters and 1 blog post": what a list of Approvals-page items holds, by kind. */
function approvalsPageKinds(actions: readonly CommandCenterAction[]): string {
  const n = new Map<string, number>()
  for (const a of actions) n.set(APPROVALS_PAGE_NOUN[a.queue] ?? "item", (n.get(APPROVALS_PAGE_NOUN[a.queue] ?? "item") ?? 0) + 1)
  const parts = [...n].map(([noun, c]) => pluralize(c, noun))
  return parts.length <= 1 ? (parts[0] ?? "") : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
}

/** The audited act-as entrance (Brokerages → Enter tenant): ONE value for the rail's platform totals and the workspaces strip.
 *  Drawn for platform staff only — a tenant seat's markup never carries it. */
const ACT_AS_HREF = "/dashboard/superadmin/brokerages"

// WAVE 159 round QZ (lane QA): a review seat MAY decide the client messages the delegated-authority rule gives it — those reach
// it as cards (decisionRailFor `delegated`). These lines are for the moment when none waiting is theirs.
const REVIEW_LINE: Readonly<Record<string, string>> = {
  compliance_officer: "Nothing waiting is yours to decide right now — a client message in the offices you cover appears here as a card. You correct other work on its own page; payment stays with a broker or the brokerage owner.",
  team_lead: "Nothing your team has waiting is yours to decide right now — a client message of one of your agents appears here as a card.",
  broker_admin: "Nothing in your offices is yours to decide right now — a client message there appears here as a card.",
  agent: "Nothing waiting on your work is yours to decide right now — a message to one of your own clients appears here as a card.",
}

/** Counts, never content: how many wait, how many are past the response target, and which managers drafted them. */
function railTotals(actions: readonly CommandCenterAction[]): NonNullable<DecisionRailAuthority["totals"]> {
  const byManager = new Map<string, number>()
  for (const a of actions) byManager.set(a.managerLabel, (byManager.get(a.managerLabel) ?? 0) + 1)
  return { waiting: actions.length, overdue: actions.filter((a) => a.slaLevel === "breached").length, byManager: [...byManager].map(([label, count]) => ({ label, count })).sort((x, y) => y.count - x.count) }
}

/** PURE — the rail for this viewer: its authority, and the actions it may be HANDED (already cut to the viewer's scope by
 *  loadCommandCenter). Only a seat that may DECIDE is handed actions. FAIL CLOSED: an unknown seat reviews, never decides;
 *  review seats and platform staff get counts and an empty list, so no draft, recipient or body they may not act on reaches
 *  their browser. A rationale that carries a stored key is replaced with plain words before it leaves the server. */
/** WAVE 159 round QZ (lane QA, directive §2 "Show decision cards to eligible team lead, broker admin, compliance officer,
 *  assigned agent, TC and human ISA, and solo owner"): the client messages THIS person may decide, as the delegated-authority
 *  loader judged them (lib/kernel/approval-authority.ts listDecisionCardsForActor — the same judge the door applies at
 *  execution). Given, a seat outside the approver roster is handed exactly those cards (and counts for everything else); an
 *  approver seat's client messages are cut to them too, so a card is never offered where the door refuses. */
export interface DelegatedDecisions {
  actionIds: readonly string[]
  cards: Readonly<Record<string, { ownerName: string; whyYou: string; alternates: readonly string[]; routedTo: string | null; revision?: string | null }>>
}

/** WAVE 159 round QZ pass 11 (lane YL — the integrator's ruling: "the Command Center rail must agree with its door … each card
 *  draws Approve/Reject exactly when the one decision admits the viewer"). Given `pieces` (page.tsx asks lib/kernel/
 *  approval-sources.ts pieceDecisionsAtCard — the card door's own check, per outcome, for the SESSION seat), every marketing piece
 *  is handed exactly as its door answered, to ANY seat: a piece the door admits for an outcome becomes a card carrying `decide`
 *  (the card draws only the open outcomes); a piece it admits for neither is not handed — counted as waiting on someone else, or,
 *  where the check could not run, as not checked (fail closed: no button, and never "someone else decides" for a check that did
 *  not run). The Approvals page's door cards keep only what the card's door did not hand. Without `pieces` (no answer was asked
 *  for) the rail keeps the roster rule below; the door re-checks every decision either way. */
export function decisionRailFor(input: { actions: readonly CommandCenterAction[]; userType: string | null; isPlatform: boolean; delegated?: DelegatedDecisions | null; approvalsPage?: readonly string[] | null; pieces?: PieceDecisions | null }): { authority: DecisionRailAuthority; actions: CommandCenterAction[] } {
  if (input.isPlatform) {
    return {
      authority: {
        mode: "platform", canDecide: false,
        line: "Platform staff see totals only. A tenant's decisions are opened through audited act-as, never from this queue.",
        totals: railTotals(input.actions), actAsHref: ACT_AS_HREF,
      },
      actions: [],
    }
  }
  const seat = (input.userType ?? "").trim()
  const delegated = input.delegated ?? null
  const mine = delegated ? new Set(delegated.actionIds) : null
  const withCard = (a: CommandCenterAction): CommandCenterAction => {
    const c = delegated?.cards[a.id]
    return c ? { ...a, authority: { ownerName: c.ownerName, whyYou: c.whyYou, alternates: [...c.alternates], routedTo: c.routedTo, revision: c.revision ?? null } } : a
  }
  // A client message's recorded reason travels as `actionInput.briefing` and is the card's "Why" now (lane WK — recordedReasonOf),
  // so it gets the same plain-words rule as the rationale before it leaves the server.
  const plainBriefing = (a: CommandCenterAction): Record<string, unknown> => (typeof a.actionInput?.briefing === "string" && a.actionInput.briefing.trim()
    ? { ...a.actionInput, briefing: plainOr(a.actionInput.briefing, `${a.managerLabel} recorded a reason that is not in plain words; read the draft before you decide.`) }
    : a.actionInput)
  const plain = (a: CommandCenterAction): CommandCenterAction => ({ ...a, actionInput: plainBriefing(a), rationale: a.rationale === null ? null : plainOr(a.rationale, `${a.managerLabel} proposed this. Its stated reason is not in plain words; open the item to read the draft.`) })
  // YOURS ON THE APPROVALS PAGE (wave 159 round QZ pass 8, lane VE — the review, team lead: the rail said "Decisions for you 0" and
  // the row "Follow only" for a newsletter the next paragraph said the lead may decide on the Approvals page). A seat outside the
  // Command Center door's roster is handed no card for it (that door would refuse), but what the Approvals page's own gate admits
  // it for (`approvalsPage` — app/dashboard/admin/command-center/page.tsx asks lib/kernel/approval-queue-aggregator.ts
  // approvalsPageDecidableIds, the door's checks without the decision) is counted as ITS OWN, with the door it is decided at —
  // never as waiting on someone else. An approver seat decides these here, so the set is not read for it.
  // THE CARD DOOR'S ANSWER PER PIECE (lane YL): which pieces this seat decides HERE, and how the rest are said.
  const pieces = input.pieces ?? null
  const roster = AGENT_ACTION_APPROVER_USER_TYPES.has(seat)
  const pieceOf = (a: CommandCenterAction) => (pieces && Object.prototype.hasOwnProperty.call(pieces, a.id) ? pieces[a.id] : null)
  const openHere = (a: CommandCenterAction) => { const d = pieceOf(a); return !!d && (d.approve || d.reject) }
  // A piece card for a seat outside the roster carries no working-notes session: that read's own gate admits the roster only.
  const pieceCard = (a: CommandCenterAction): CommandCenterAction => ({ ...plain(a), decide: { ...pieceOf(a)! }, ...(roster ? {} : { managedAgentSessionId: null }) })
  const handedPieces = input.actions.filter(openHere)
  const notHandedHere = input.actions.filter((a) => !!pieceOf(a) && !openHere(a))
  const unchecked = notHandedHere.filter((a) => !!pieceOf(a)?.unread).length
  const uncheckedLine = unchecked ? ` Who may decide ${pluralize(unchecked, "item")} could not be checked, so no button is offered for ${unchecked === 1 ? "it" : "them"}.` : ""
  const there = new Set(roster ? [] : (input.approvalsPage ?? []).filter((id) => !handedPieces.some((a) => a.id === id)))
  const atApprovalsPage = input.actions.filter((a) => there.has(a.id))
  // The read-only card's data (lane WK2): the item as the loader built it, plain words applied as for every card. The manager's
  // working-notes session is not sent — that read is the Command Center's own, for the seats its door admits; this seat decides on
  // the Approvals page. These cards are NOT the rail's actions: the decision queue (DecisionQueueProvider) never holds them, so no
  // Approve / Reject reaches them; the card draws the Approvals page's link in place of its controls.
  const doorCard = (a: CommandCenterAction): CommandCenterAction => ({ ...plain(a), managedAgentSessionId: null })
  const approvalsPage = atApprovalsPage.length
    ? {
        yours: atApprovalsPage.length, overdue: atApprovalsPage.filter((a) => a.slaLevel === "breached").length, kinds: approvalsPageKinds(atApprovalsPage),
        // Oldest first, as the loader measured them (lane WF): each a read-only card (lane WK2).
        cards: [...atApprovalsPage].sort((x, y) => y.ageHours - x.ageHours).map(doorCard),
      }
    : null
  // TOMBSTONE — `thereLine` ("1 newsletter is yours to decide on the Approvals page.") was a sentence of the rail's line in both
  // modes below. The review, team lead (pass 9k, lane WK2): "Approvals page" said five times — the hero's button, the line beside
  // it, this subtitle, the card's link and "Where it is decided"; fix: "one button and one link; delete the helper line and the
  // subtitle sentence". Survivor: each card's own "Waiting on you" status and its "Open the Approvals page" link
  // (command-center-client.tsx DecisionCard `door`), under the rail's figure, which counts it as this seat's.
  // A piece the check could not answer is said as not checked, never as waiting on someone else (lane YL).
  const unreadPiece = (a: CommandCenterAction) => !!pieceOf(a)?.unread
  if (!roster) {
    const messages = mine && mine.size > 0 ? input.actions.filter((a) => a.queue === "client_message" && mine.has(a.id)) : []
    const handed = [...messages, ...handedPieces]
    if (handed.length > 0) {
      const rest = input.actions.filter((a) => !handed.includes(a) && !there.has(a.id) && !unreadPiece(a))
      const head = handedPieces.length === 0
        ? "You decide the client messages that are yours to decide — each card says why."
        : messages.length === 0
          ? "You decide these: each is your own work or the work of an agent you oversee. Every decision is recorded."
          : "You decide these: a client message's card says why it is yours, and each other is your own work or the work of an agent you oversee. Every decision is recorded."
      return {
        authority: {
          mode: "decide", canDecide: true,
          line: `${head}${rest.length ? ` ${pluralize(rest.length, "other item")} ${rest.length === 1 ? "waits" : "wait"} on someone else.` : ""}${uncheckedLine}`,
          totals: null, actAsHref: null, approvalsPage,
        },
        actions: handed.map((a) => (pieceOf(a) ? pieceCard(a) : withCard(plain(a)))),
      }
    }
  }
  if (!roster) {
    const rest = input.actions.filter((a) => !there.has(a.id) && !unreadPiece(a))
    return {
      // Any other review seat (a coordinator, an inside sales associate…) is a delegated decider too (owner: "team lead, broker
      // admin, compliance officer, agent, TC and ISA need the decision cards") — its line says a card arrives when one is its
      // own, never that only a broker decides (wave 159 round QZ, lane R1: the rail's heading is "Decisions for you").
      authority: {
        mode: "review", canDecide: false,
        // With an Approvals-page card the line says only what waits on someone else (empty when nothing does — the rail then draws
        // no line; the card says it is this seat's).
        line: `${approvalsPage
          ? (rest.length ? `${pluralize(rest.length, "other item")} ${rest.length === 1 ? "waits" : "wait"} on someone else.` : "")
          : REVIEW_LINE[seat] ?? "Nothing waiting is yours to decide right now — an item that is yours to decide appears here as a card."}${uncheckedLine}`.trim(),
        totals: railTotals(rest), actAsHref: null, approvalsPage,
        waitingOnQueues: [...new Set(rest.map((a) => a.queue))],
      },
      actions: [],
    }
  }
  // The roster: every queue but a piece by its roster door (and a client message cut to the delegated rule's cards); a piece as
  // ITS door answered (lane YL) — one the door admits for neither outcome is not handed, and is said.
  const actions = input.actions
    .filter((a) => (!mine || a.queue !== "client_message" || mine.has(a.id)) && (!pieceOf(a) || openHere(a)))
    .map((a) => (pieceOf(a) ? pieceCard(a) : withCard(plain(a))))
  const elsewhereHere = notHandedHere.length - unchecked
  return {
    authority: {
      mode: "decide", canDecide: true,
      line: `You decide these. Approve sends or releases the item, Reject stops it, and every decision is recorded.${elsewhereHere ? ` ${pluralize(elsewhereHere, "other item")} ${elsewhereHere === 1 ? "waits" : "wait"} on someone else.` : ""}${uncheckedLine}`,
      totals: null, actAsHref: null,
    },
    actions,
  }
}

/** What the next best action may say about deciding it (wave 159 round QZ, lane QA — lane QU0's cross-lane finding: on a team
 *  lead's Command Center the dark card said "Decide now" while the rail said a broker decides the same item). */
export interface NextActionVerdict {
  /** The rail holds at least one of the item's drafts as a card this viewer may decide. */
  mayDecide: boolean
  /** How many of the item's drafts (the ids it names) are this viewer's to decide, and how many it names. */
  mine: number
  of: number
  /** When none is theirs: who the one selection routes it to, in plain words — null when it could not be named. */
  decidedBy: string | null
  /** Where this viewer decides it when that is not this page: the Approvals page (APPROVALS_PAGE_DOOR), for an item none of whose
   *  drafts the rail holds as a card but which the Approvals page's own gate admits this viewer for. Absent otherwise. */
  door?: { href: string; label: string } | null
}

/** PURE — the next best action's verdict, read off the SAME rail the cards come from (decisionRailFor over the delegated cards of
 *  lib/kernel/approval-authority.ts listDecisionCardsForActor), so the panel and the card for the same item can never disagree:
 *  the panel offers "Decide now" exactly when the rail holds one of the item's drafts as a card this viewer may decide. Null for
 *  an item that does not stand for drafted actions (a deal, a figure, an incident — decided on its own page, not on the rail).
 *  FAIL CLOSED: a rail that may not decide holds nothing, so the verdict is "not yours". */
export function nextActionVerdictFor(input: { item: Pick<ExceptionItem, "managers" | "evidence"> | null; rail: { authority: DecisionRailAuthority; actions: readonly CommandCenterAction[] }; decidedBy?: string | null; approvalsPage?: readonly string[] | null }): NextActionVerdict | null {
  const item = input.item
  if (!item || !item.managers?.length) return null
  const ids = item.evidence.ids ?? []
  if (ids.length === 0) return null
  const handed = new Set(input.rail.authority.canDecide ? input.rail.actions.map((a) => a.id) : [])
  const here = ids.filter((id) => handed.has(id)).length
  // The drafts this viewer decides on the Approvals page (the same set the rail counts as theirs — decisionRailFor `approvalsPage`).
  const elsewhere = new Set(input.approvalsPage ?? [])
  const there = ids.filter((id) => !handed.has(id) && elsewhere.has(id)).length
  const mine = here + there
  return { mayDecide: mine > 0, mine, of: ids.length, decidedBy: mine > 0 ? null : (input.decidedBy ?? null), door: here === 0 && there > 0 ? { ...APPROVALS_PAGE_DOOR } : null }
}

/** PURE — what ran without a person, and over which window, in the words the panel and the rail both print (one sentence, so
 *  the two can never disagree). Null when the loader could not count it. */
export function handledAutomaticallyFor(view: ExceptionsFirstView | null): { count: number; when: string } | null {
  const total = view?.handledAutomatically.total ?? null
  if (total === null || !view) return null
  return { count: total, when: activityWindowWords(view.activity.windowSource) }
}

/** PURE — the same count in the ONE phrase every surface of the page prints beside "Handled automatically" ("0 actions in the
 *  last 24 hours"): the hero's evidence, the managers' standup and the "What the managers did" feed read THIS (wave 159 round
 *  QZ, lane FA — the reviewer read "0 activities", "4 manager actions in 24h" and "No manager actions recorded yet" for one
 *  window, from three sources). Null when the loader could not count it. */
function handledAutomaticallyLine(view: ExceptionsFirstView | null): string | null {
  const h = handledAutomaticallyFor(view)
  return h ? `${pluralize(h.count, "action")} ${h.when}` : null
}

// ─── The workspaces strip (wave 159 round Z, lane ZC — DIRECTIVE §2A "a unified Command Center") ─────────────────────────

/** One workspace tile: a page already in this seat's own menu (navigation-config commandCenterWorkspaces) and, where the
 *  loader measured it, a live count. */
export interface WorkspaceTile { key: string; label: string; href: string; destination: string; blurb: string; signal: string | null }
export interface WorkspaceStrip { tiles: WorkspaceTile[]; absent: string[]; platform: boolean }

const CONTENT_QUEUES = new Set(["marketing", "asset", "ads", "social", "newsletter", "direct_mail", "ad_creative", "blog", "podcast"])

/** PURE — the live count each workspace can honestly show, from what the loader already read (the rail's scoped actions and
 *  the ranked exceptions). A workspace with nothing measured shows its description, never an invented number. */
export function workspaceSignals(input: { actions: readonly CommandCenterAction[]; exceptions: readonly RankedException[]; setupPct: number | null }): Record<string, string> {
  const out: Record<string, string> = {}
  const count = (cat: ExceptionCategoryKey) => input.exceptions.filter((x) => x.category === cat).reduce((s, x) => s + Math.max(1, x.count), 0)
  const deals = count("transaction_at_risk") + input.actions.filter((a) => a.queue === "transaction_task" || a.queue === "transaction_smart_task").length
  if (deals) out.deals = `${pluralize(deals, "deal item")} need a person`
  const content = input.actions.filter((a) => CONTENT_QUEUES.has(a.queue)).length
  if (content) out.marketing = `${pluralize(content, "piece")} waiting for approval`
  const messages = input.actions.filter((a) => a.queue === "client_message" || a.queue === "held_send").length
  if (messages) out.contacts = `${pluralize(messages, "client message")} to review`
  const sellers = input.actions.filter((a) => a.queue === "predictive_listing" || a.actionType === "approve_prelisting_delivery").length
  if (sellers) out.listings = `${pluralize(sellers, "seller item")} waiting`
  const money = count("billing_anomaly")
  if (money) out.financials = `${pluralize(money, "figure")} to review`
  if (input.setupPct !== null && input.setupPct < 100) out.settings = `Setup ${Math.max(0, Math.round(input.setupPct))}% complete`
  return out
}

// ─── The panel ───────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ExceptionsFirstPanelProps {
  /** The loader's view; null when it could not be built (said plainly, never shown as "all clear"). */
  view: ExceptionsFirstView | null
  shape: CommandCenterRoleShape
  /** describeScope of the effective view ("Brokerage — all locations", "This location", "My team"). */
  scopeLabel: string
  /** The 159A0 list scope refused — the drill-down is held and this says why. */
  scopeHeld?: string | null
  now?: Date
  /** The tenant's workspaces this seat may open (absent: the strip is not drawn). */
  workspaces?: WorkspaceStrip | null
  /** The decision rail (command-center-client.tsx DecisionRail), placed beside the work. */
  rail?: ReactNode
  /** The next best action's verdict from the same rail (nextActionVerdictFor). Absent: the item's own door and ask, unjudged. */
  verdict?: NextActionVerdict | null
  /** How many decisions wait in the rail for this viewer (cards, or the counts a review seat sees). The "Open the approval
   *  queue" link is drawn only when it is above zero — never a door to an empty queue (wave 159 round QZ, lane FA). */
  queueWaiting?: number | null
  /** The tenant's name (brokerages.name, read by the page with the plan tier) — the masthead says whose business this is. */
  tenantName?: string | null
  /** The tenant's UNFINISHED setup (setupLeadFor over the same readiness the checklist renders). Given, it leads: with nothing
   *  ranked the hero is "Finish setup — N of M done" and its next step, never "All clear"; the checklist (`setupCard`) is the
   *  first card under the hero either way. Absent: setup is finished, or this seat is not shown the tenant's setup. */
  setup?: SetupLead | null
  /** The setup checklist itself (CriticalSetupMeter), placed as the first card under the hero. */
  setupCard?: ReactNode
  /** One suggested next step for a hero with nothing ranked (wave 159 round QZ, lane FR-A — the review, team lead: "the hero
   *  offers no next step at all"): the agent of this seat's own scope who most needs a hand (the adoption pulse), as a link. */
  suggestion?: HeroSuggestion | null
  /** The ranked items (their `key`) the rail says are NOT this viewer's to decide (nextActionVerdictFor → mayDecide false). They
   *  are counted as WAITING ON SOMEONE ELSE, never as "needs you" (wave 159 round QZ, lane SC1 — the review, team lead: "1 item
   *  needs you" and NEEDS YOU 1 beside "Decisions for you 0" and a hero that says "Not yours to decide"). Absent: every ranked
   *  item counts as the viewer's, as before. */
  notYours?: readonly string[] | null
  /** The `key` of each ranked item this viewer decides on the Approvals page rather than here (nextActionVerdictFor's `door` —
   *  wave 159 round QZ pass 8, lane VE): its row is theirs, and opens the Approvals page. Absent: none. */
  elsewhere?: readonly string[] | null
  /** Cards that read beside the decision rail (wave 159 round QZ, lane SC1 — the review, owner at 1280 / 1440: "below 'Handled
   *  automatically' about 700 px of the left column is empty while 'Decisions for you' keeps running on the right"). Each is its
   *  own formatting context, so it narrows beside the floated rail and runs the full width once the rail has ended; on a phone
   *  they follow the work in reading order. */
  after?: ReactNode
  /** WHY THIS SCOPE IS THE VIEWER'S, and the door to Settings → Offices (page.tsx builds it from the hierarchy's own basis — the
   *  box that sat at the foot of the page, wave 150 lane 150DAC C34). Given, it is said ONCE, under the masthead's scope pill, in
   *  place of the role's lens (wave 159 round QZ pass 9, lane WC — the review, office broker: the scope stated four times — chip,
   *  banner, pill with caption, and the "Showing" box). Absent: the lens. */
  scopeNote?: ReactNode
  /** The page's own labelled "Decisions for you" control (command-center-client.tsx DecisionsJump), placed in the masthead so it
   *  is there at every width (the review at 360 / 390 / 768: the shell's Decisions control was an unlabelled icon or gone).
   *  ONE ROUTE, ONE NAME (wave 159 round QZ pass 9b, lane WF — the review, owner: four routes to the same rail). It is drawn only
   *  when the hero does NOT already link to the rail: a hero whose door is the rail ("Decide now", "Open the approval queue") is
   *  that route, where the fact is acted on, so a second control beside the scope is not drawn. */
  decisionsJump?: ReactNode
  /** Whose agents the page's "Your agents" card lists ("team" / "office" — page.tsx agentPulse.unit), when it is drawn. Given, an
   *  agent-capacity area withheld from this view says what that card covers and what it does not (the review, office broker:
   *  "Agent capacity problems" listed as brokerage-wide beside a card of this office's agents). Absent: no card, no clause. */
  agentsUnit?: "team" | "office" | null
  /** How many items this seat decides on the Approvals page (decisionRailFor → `authority.approvalsPage.yours`, the count the
   *  masthead's "Decisions for you" adds to the rail's cards). Read only to tell whether the hero's Approvals-page item is ALL
   *  that waits on this seat. Absent / null: not known, and the masthead control is drawn (lane WH). */
  approvalsPageYours?: number | null
  /** THE FILTER WITH THE SCOPE (wave 159 round QZ pass 9f, lane WH — the review, owner at every width: the "Viewing" select sat
   *  alone between "More tools" and "Your AI managers", so what it narrowed was unclear). The page's ScopeSwitcher, when this seat
   *  may switch, drawn in the masthead's scope block under the pill and its reason — what it filters is the scope beside it.
   *  Absent: a seat with one view (the pill says it). */
  scopeFilter?: ReactNode
  /** A section that FLOWS AROUND the decision rail line by line rather than narrowing beside it for its whole height (lane WH —
   *  the review, owner at 1280 / 1440: a tall blank right column beside "Who may decide" once the rail had ended). Drawn last,
   *  with no formatting context of its own: its lines and its own boxed parts (each a flow-root) narrow while the rail is beside
   *  them and run the full width the moment it ends. Absent: nothing. */
  trailing?: ReactNode
  /** THE LOWER BLOCKS FOLD ON A NARROW SCREEN (wave 159 round QZ pass 9i, lane WK — the review, owner: the page ran ~8,900px at
   *  360, its decisions followed by the numbers, the workspaces, what ran, the quarter review, policy decisions, "Who may decide"
   *  and manager trust). Given, below 1024px those blocks are behind ONE disclosure under the decisions, closed on arrival; from
   *  1024px nothing changes. `also` names the page's own lower blocks marked with LOWER_FOLD (page.tsx: manager trust), so the
   *  summary lists everything it holds. Nothing is deleted, and nothing that needs a person folds: the hero, the decision rail, the
   *  setup checklist, "Everything that needs a person" and the areas not checked stay in view, and a folded card that holds
   *  something flagged (data-needs-person) or the link's target (:target) shows anyway. Absent: no fold (every other seat). */
  foldLower?: { also?: readonly string[] } | null
  /** THE PAGE'S OWN BROKERAGE-WIDE AREAS THIS VIEW DOES NOT SHOW (wave 159 round QZ pass 9k, lane WK2 — the review, office broker
   *  and team lead: "the page says the brokerage-wide areas are hidden from this view, then shows Manager trust counts 'across the
   *  brokerage'"). Names of blocks the page withholds from a narrower view for the reason the kernel withholds its areas — each
   *  covers the whole brokerage — named in the same "not shown in this view" note, never dropped in silence. Absent: none. */
  pageWithheld?: readonly string[] | null
}

/** THE LOWER FOLD'S RULE, one class (lane WK). Below 1024px, while the page's fold disclosure ([data-lower-fold]) is closed, an
 *  element carrying it is not drawn — unless it is the URL's target or holds it (a link like "See who decides" still lands), or
 *  holds something flagged for a person (data-needs-person). The DOM, the reading order and the float layout from 1280px are
 *  unchanged: the blocks stay where they are (the beside-rail cards stay direct children of the work column, lane SC1 / WH). */
export const LOWER_FOLD = "max-lg:[body:has([data-lower-fold]:not([open]))_&:not(:target):not(:has(:target)):not(:has([data-needs-person]))]:hidden"

/** A suggested next step for an empty hero — words and a link, never a decision. */
export interface HeroSuggestion {
  title: string; why: string; href: string; label: string
  /** The step itself, when this seat has the page for it ("Plan a coaching session" — the seat's own coaching link). Drawn as the
   *  hero's primary when nothing ranked is this seat's to decide; `href` / `label` then follow as the secondary link. */
  action?: { href: string; label: string } | null
}

/** PURE — an area's label inside a sentence: the first letter lowered unless the word is an acronym ("OS health incidents",
 *  never "oS health incidents" — wave 159 round QZ, lane FR-A). */
function inSentence(label: string): string {
  return /^[A-Z]{2}/.test(label) ? label : label.charAt(0).toLowerCase() + label.slice(1)
}

/** PURE — how many things need the person: each ranked item counts what it stands for (a "2 approvals past the SLA" row is two),
 *  so the lead sentence, the Needs-you figure and the decision rail count the same work (wave 159 round QZ, lane FR-A — the
 *  review: "1 item needs you" and NEEDS YOU 1 beside "Decisions for you 2" and "2 approvals past the SLA"). */
function needsYouCount(exceptions: ReadonlyArray<Pick<RankedException, "count">>): number {
  return exceptions.reduce((n, x) => n + Math.max(1, x.count), 0)
}

/** The tenant's unfinished setup, as the hero says it (wave 159 round QZ, fix lane FQ1 — the owner's empty tenant read "ALL CLEAR
 *  — Nothing needs you right now, all 8 areas clear" while setup was 3 of 15 done with a step that stops new leads, and the
 *  checklist sat below the fold). */
export interface SetupLead { done: number; total: number; next: { title: string; why: string; href: string; label: string } | null }

/** PURE — the hero's setup line from lib/onboarding/critical-setup.ts composeSetupReadiness: the SAME readiness the checklist
 *  renders, so the hero and the checklist can never disagree. Null when there is none, or when every step is done. */
export function setupLeadFor(r: { configuredItems: number; totalItems: number; nextGap: { title: string; why: string; settingHref: string; settingLabel: string } | null } | null | undefined): SetupLead | null {
  if (!r || r.totalItems <= 0 || r.configuredItems >= r.totalItems) return null
  const n = r.nextGap
  return { done: r.configuredItems, total: r.totalItems, next: n ? { title: n.title, why: n.why, href: n.settingHref, label: n.settingLabel } : null }
}

/** The focus panel's rings — decoration only (aria-hidden), drawn in champagne at low opacity on midnight. */
function FocusRings() {
  return (
    <svg aria-hidden="true" focusable="false" viewBox="0 0 400 400" className="pointer-events-none absolute -right-28 -top-32 -z-10 h-[26rem] w-[26rem] text-vip-champagne opacity-40">
      {[190, 150, 112, 76, 42].map((r) => <circle key={r} cx="200" cy="200" r={r} fill="none" stroke="currentColor" strokeWidth={r === 112 ? 1.25 : 0.75} />)}
    </svg>
  )
}

const FOCUS_RING_DARK = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vip-porcelain focus-visible:ring-offset-2 focus-visible:ring-offset-vip-midnight"
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"

export function ExceptionsFirstPanel({ view, shape, scopeLabel, scopeHeld = null, now = new Date(), workspaces = null, rail = null, verdict = null, queueWaiting = null, tenantName = null, setup = null, setupCard = null, suggestion = null, notYours = null, elsewhere = null, after = null, scopeNote = null, decisionsJump = null, agentsUnit = null, scopeFilter = null, trailing = null, approvalsPageYours = null, foldLower = null, pageWithheld = null }: ExceptionsFirstPanelProps) {
  const role = ROLE_SHAPE[shape]
  const exceptions: RankedException[] = view?.exceptions ?? []
  // Needs YOU = what this viewer may act on; an item the rail hands to someone else waits on them (lane SC1). Both are counted
  // the one way (needsYouCount — what each row stands for), so the two figures add up to the ranked work.
  const others = new Set(notYours ?? [])
  const atApprovalsPage = new Set((elsewhere ?? []).filter((k) => !others.has(k)))
  const needsYou = needsYouCount(exceptions.filter((x) => !others.has(x.key)))
  const waitingOnOthers = needsYouCount(exceptions.filter((x) => others.has(x.key)))
  const waitingSentence = waitingOnOthers === 0 ? "" : ` ${waitingOnOthers.toLocaleString("en-US")} ${waitingOnOthers === 1 ? "item waits" : "items wait"} on someone else's decision.`
  const top = exceptions[0] ?? null
  // Every ranked item waits on someone else's decision (the rail's verdict, handed in as notYours) — none is this seat's.
  const onlyOthersDecide = !!view && exceptions.length > 0 && needsYou === 0 && waitingOnOthers > 0
  // The ranked list only repeats the hero: one item, this viewer's own, and the dark hero card already shows all of it.
  const repeatsHero = exceptions.length === 1 && !!top && !others.has(top.key) && !(onlyOthersDecide && suggestion)
  const money = exceptions.filter((x) => x.exposureCents !== null)
  const moneyCents = money.reduce((s, x) => s + (x.exposureCents ?? 0), 0)
  const oldest = exceptions.map((x) => x.oldestAt).filter((x): x is string => !!x).sort()[0] ?? null
  const handled = view?.handledAutomatically.total ?? null
  const unread = view ? view.categories.filter((c) => c.status === "refused") : []
  const withheld = view ? view.categories.filter((c) => c.status === "withheld") : []
  const published = view ? view.categories.filter((c) => c.status === "published") : []
  // A view where NO area could be read (every one refused or withheld — an office broker's or a team lead's view when each
  // area covers the whole brokerage) has checked nothing. Measured on the running app (wave 159, lane ZP): it read "All clear
  // where it was checked · Nothing needs you right now · All 0 areas that could be read are clear" and "Needs you 0" — nobody
  // checked, rendered as checked and fine (CLAUDE.md §4, fail closed). It now says that nothing here could be checked.
  const nothingChecked = !!view && published.length === 0
  // WAVE 159 round QZ (lane FA — the reviewer, office broker: "Not checked / Unknown everywhere", and "could not be read" beside
  // "deliberately not shown"): when EVERY area is withheld because each covers the whole brokerage (an office's view — the loader
  // has no office-level narrowing yet), that is ONE fact, said ONCE, with the pages this seat can use — not four "Unknown"
  // tiles, not eight per-area lines, and never "could not be read" (nothing failed: each check covers the whole brokerage, and the
  // kernel withholds it from a narrower view on purpose — lib/kernel/exceptions-first.ts composeExceptionsFirst, narrow scope).
  const scopeUnchecked = nothingChecked && unread.length === 0 && withheld.length > 0
  // The areas this view did NOT check (could not be read, or withheld because each covers the whole brokerage). While any is
  // unchecked the hero never says "All clear" (the round-QZ review, team lead: "ALL CLEAR — all 5 areas clear" above three
  // areas nobody checked for the team) — it says how many were checked and how many were not.
  const unchecked = [...unread, ...withheld]
  // THE "NOT SHOWN IN THIS VIEW" NOTE'S NAMES (lane WK2): the ranked areas withheld from this view, then the page's own blocks it
  // withholds for the same reason (pageWithheld — Manager trust). When nothing here could be checked the hero already names the
  // ranked areas (scopeUnchecked), so the note then carries only the page's.
  const noteUnread = scopeUnchecked ? [] : unread
  const noteWithheld = scopeUnchecked ? [] : withheld
  const hidden = [
    ...noteWithheld.map((c) => ({ key: String(c.key), label: c.label })),
    ...(pageWithheld ?? []).filter((n) => !!n && !!n.trim()).map((n) => ({ key: `page:${n}`, label: n })),
  ]
  const forThisScope = withheld.length === 0 ? "" : shape === "team" ? " for your team" : shape === "office_broker" ? " for your office" : ""
  const checkedLine = nothingChecked
    ? "No exception area could be checked for this view yet, so nothing is counted as clear."
    : unchecked.length
      ? `All ${pluralize(published.length, "area")} that could be read ${published.length === 1 ? "is" : "are"} clear. The ${pluralize(unchecked.length, "area")} listed below ${unchecked.length === 1 ? "was" : "were"} not checked${forThisScope}, so ${unchecked.length === 1 ? "it is" : "they are"} not counted as clear.`
      : `Every area was checked: nothing in the ${pluralize(published.length, "area")} needs you.`
  const level = shape === "team" ? "Team" : "Office"
  const areaCount = view?.categories.length ?? 0
  const a = view?.activity
  const when = activityWindowWords(a?.windowSource ?? "default_24h")
  const activitySentence = a ? ranSentence(a, { withReason: false }) : `Activity ${when} could not be counted.`
  const headline = !view
    ? "Your priorities could not be ranked right now."
    : scopeUnchecked
      ? `These checks look at the whole brokerage, so they cannot clear one ${level.toLowerCase()} yet. Your own pages are linked below.`
      : nothingChecked
        ? `${activitySentence} No exception area could be checked in this view, so nothing here is counted as clear.`
        : setup && exceptions.length === 0
          // With the checklist inside the hero (setupInHero below) the count is the checklist's own line; the headline points
          // to it instead of saying it a second time.
          ? setupCard
            ? `${activitySentence} Setup is not finished — the next step and the full checklist are below.`
            : `${activitySentence} Your setup is ${setup.done} of ${setup.total} done — finish it first.`
          // SAID ONCE (wave 159 round QZ pass 9b, lane WF — the review, office broker: "6 areas not checked" in this sentence, in
          // the glance's footnote and in the list that names them). The areas withheld from a narrower view are said where they
          // are named — the "Areas not checked" list below; an area that could not be READ stays here too (a failure, fail closed).
          : `${activitySentence} ${needsYouSentence(needsYou)}${waitingSentence}${unread.length ? ` ${unread.length === 1 ? "One area" : `${unread.length} areas`} could not be read and ${unread.length === 1 ? "is" : "are"} not counted as clear.` : ""}`
  const usablePages = (workspaces && !workspaces.platform ? workspaces.tiles : []).slice(0, 4)

  // MONEY AT RISK IS A FIGURE OR IT IS NOT A TILE (wave 159 round QZ pass 7, lane UH — the review, owner and team lead: "Money at
  // risk — Not measured" filled a quarter of the glance on a screen where no item carries a dollar figure). The tile is drawn
  // when a ranked item carries one ($), and when the view itself could not say (no ranking: "Unknown"; nothing read: "Not
  // checked" — fail closed, never a quiet absence). Otherwise it is not drawn, and its sentence stays as a footnote under the
  // glance whenever something is ranked — "not measured" is still SAID, once, in words.
  const moneyStat: { label: string; value: string; hint: string } | null = money.length
    ? { label: "Money at risk", value: usd(moneyCents), hint: `Across ${pluralize(money.length, "item")} that ${money.length === 1 ? "carries" : "carry"} a dollar figure` }
    : !view
      ? { label: "Money at risk", value: "Unknown", hint: "The ranking could not be built" }
      : nothingChecked
        ? { label: "Money at risk", value: "Not checked", hint: "No area in this view could be read" }
        : null
  // SCOPED TO WHAT IT MEASURES (wave 159 round QZ pass 8, lane VE — the review, owner at 360 / 390: this footnote said "no ranked
  // item carries a dollar figure" a screen above the AI Executive Standup's "~$17,130 in play"). The two are different measures:
  // this one reads only the items that need a person (the ranked exceptions — `exposureCents`); the standup's figure is the weekly
  // plan's estimated impact (lib/intelligence/manager-weekly-exec-plan.ts totalKnownImpactCents). The footnote now names the list
  // it read, so it no longer reads as a claim about the plan.
  const moneyNote = !moneyStat && exceptions.length > 0
    // The areas not checked are named once, in their own list below (lane WF) — not counted again here.
    ? "Money at risk is not shown: no item that needs a person carries a dollar figure."
    : null
  // THE COUNT SAID ONCE (wave 159 round QZ pass 9k, lane WK2 — the review, office broker: one item restated as the hero, "Needs
  // you 1", "Decisions for you 1", "Waiting on you: 1" and "Overdue: 1"; owner: "drop the 'Needs you' tile when the hero already
  // states it"). When the hero is the only item and it is this seat's (repeatsHero — the same test that drops the one-row list
  // below), "Needs you" would restate the hero's own count, so the strip is compacted to the tiles that add a fact. Two or more
  // items, or an item waiting on someone else, keep it.
  const stats: Array<{ label: string; value: string; hint: string }> = [
    ...(repeatsHero ? [] : [{ label: "Needs you", value: !view ? "Unknown" : nothingChecked ? "Not checked" : needsYou.toLocaleString("en-US"), hint: !view ? "The ranking could not be built" : nothingChecked ? "No area in this view could be read" : waitingOnOthers > 0 ? `Not counted: ${waitingOnOthers.toLocaleString("en-US")} waiting on someone else's decision` : "Ranked by urgency" }]),
    ...(moneyStat ? [moneyStat] : []),
    { label: "Oldest waiting", value: waitingFor(oldest, now) ?? (exceptions.length ? "Unknown" : "Nothing waiting"), hint: oldest ? "Since it first needed a person" : "No waiting time recorded" },
    { label: "Handled automatically", value: handled === null ? "Unknown" : handled.toLocaleString("en-US"), hint: handled === null ? "The count is not available" : `Actions ${when}` },
  ]
  // "Ranked by urgency, every area" — only when every area WAS checked (wave 159 round QZ pass 7, lane UH — the review, team
  // lead: the subtitle said "every area" above a list that names three areas nobody checked for the team). Otherwise it says
  // how many were checked and points to the list of the rest.
  const rankedOver = unchecked.length === 0
    ? "Ranked by urgency, every area"
    : published.length === 0
      ? "Ranked by urgency — no area in this view could be checked"
      : `Ranked by urgency across the ${pluralize(published.length, "area")} checked${forThisScope} — ${unchecked.length} not checked, listed below`
  const handledLine = handledAutomaticallyLine(view)
  // ONE ROUTE TO THE RAIL (wave 159 round QZ pass 9b, lane WF — the review, owner: the shell's "Decisions", the masthead's
  // "Decisions for you", the hero's "Decide now" and the board's "Go to Decisions for you" all led to the same rail). The hero's
  // door is where the fact is acted on, so when it IS a route to the rail the masthead control is not drawn beside it. The
  // dark hero's door is the same expression its <a> renders below; the setup and plain heroes link the rail by "Open the
  // approval queue" whenever a decision waits (queueWaiting).
  const darkHero = !!top && !(onlyOthersDecide && suggestion)
  const darkDoorHref = top ? (verdict && !verdict.mayDecide ? "#authority-inspector" : verdict?.door ? verdict.door.href : top.door.href) : null
  const heroLeadsToRail = darkHero
    ? !!darkDoorHref && darkDoorHref.endsWith("#approval-queue")
    : !top && queueWaiting !== null && queueWaiting > 0
  // ONE ROUTE PER DESTINATION, AND THE ITEM ALREADY NAMED (wave 159 round QZ pass 9f, lane WH — the review, team lead: three
  // routes to one item — the masthead's "Decisions for you 1", the hero's "Decide on the Approvals page" and the rail's "Open the
  // Approvals page"). When the hero's door is the Approvals page (nextActionVerdictFor's `door` — this seat decides the top item
  // there), the rail holds no card this seat decides here (queueWaiting 0), and the hero's item is ALL this seat decides on that
  // page (approvalsPageYours ≤ the item's own drafts, verdict.mine), the pill would only point at the item the hero points at; it
  // is not drawn. Anything more waiting — a card here, a second item there, or a count not known — keeps it. The rail's own link
  // stays — it is the rail's list (lane WC kept it as the one link in "Decisions for you").
  const heroLeadsToApprovalsPage = darkHero && !!verdict?.door && darkDoorHref === verdict.door.href && verdict.mayDecide
  const heroIsAllThatWaits = heroLeadsToApprovalsPage && (queueWaiting ?? 0) === 0 && approvalsPageYours !== null && approvalsPageYours <= (verdict?.mine ?? 0)
  const masthead = heroLeadsToRail || heroIsAllThatWaits ? null : decisionsJump
  // THE LOWER FOLD (lane WK): what it holds, named in its summary — the panel's own lower blocks, then the page's (`also`).
  const foldNames = foldLower
    ? [!scopeUnchecked ? "the numbers" : null, workspaces ? "your workspaces" : null, view && !scopeUnchecked ? "what ran" : null, ...(foldLower.also ?? [])].filter((n): n is string => !!n)
    : []
  const lower = foldNames.length > 0 ? ` ${LOWER_FOLD}` : ""

  return (
    <section aria-labelledby="command-center-heading" className="space-y-6 sm:space-y-8" data-role-shape={shape}>
      {/* The masthead — whose view this is, and the one sentence. */}
      {/* FROM 1280px, TWO COLUMNS ON ONE TOP LINE (wave 159 round QZ pass 9i, lane WK — the review, owner at 1280 / 1440: the pill,
          the "Yours because…" line and the Viewing select were "a loose right-hand stack that does not align with the headline").
          There the header is a grid: the headline's column and the scope stack's, both starting on the eyebrow's line (items-start),
          and the stack's lines end on the content column's right edge (xl:items-end, xl:text-right). Below 1280px it is the flex
          row it was — beside the headline when it fits, under it, left-aligned, when it wraps (lane WC). */}
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4 xl:grid xl:grid-cols-[minmax(0,1fr)_auto] xl:items-start" data-masthead="">
        <div className="min-w-0 max-w-3xl">
          {/* Wraps on a phone (the round-QZ review: at 360 / 390 "Command Center" and the brokerage's name were squeezed into two
              narrow columns of wrapped words beside each other). */}
          {/* Below sm the tenant takes its own line and the separator is not drawn (wave 159 round QZ pass 7, lane UH — the review at
              360 / 390: "COMMAND CENTER ·" wrapped with the dot left dangling at the end of line 1 and the tenant orphaned on line 2).
              From sm up it is one line, joined by the dot. */}
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-caption font-semibold uppercase tracking-[0.18em] text-brand-cyan" data-eyebrow="">
            <span aria-hidden="true" className="h-px w-8 bg-vip-champagne" />
            <span className="whitespace-nowrap">Command Center</span>
            {tenantName ? <><span aria-hidden="true" className="hidden sm:inline" data-eyebrow-separator="">·</span><span className="basis-full normal-case tracking-normal sm:basis-auto" data-tenant-name data-session-tenant-name={tenantName}>{tenantName}</span></> : null}
          </p>
          <h1 id="command-center-heading" className="mt-3 font-display text-hero font-normal tracking-[-0.015em] text-vip-ink">
            What needs you <em className="font-normal italic text-vip-marine">right now</em>
          </h1>
          <p className="mt-4 max-w-2xl text-body leading-relaxed text-muted-foreground" role="status">{headline}</p>
        </div>
        {/* LEFT-ALIGNED UNDER THE HEADLINE WHENEVER IT WRAPS (wave 159 round QZ pass 9, lane WC — the review, owner at 768: the
            scope pill sat right-aligned under a left-aligned headline). The block had `ml-auto`, which pushes it right even on a
            line of its own. Without it the header's `justify-between` places it: at the right edge when it stands BESIDE the
            headline, at the left edge — in line with the headline — when it wraps under it. Its lines start at the left either way. */}
        <div className="flex min-w-0 flex-col items-start gap-2 xl:max-w-xs xl:items-end xl:text-right" data-masthead-scope="">
          {/* A plain label below sm (wave 159 round QZ, lane FR-A — at 390 the full-width bordered pill read as a disabled input);
              the pill from sm up. It is text, never a control. */}
          <p className="inline-flex max-w-full items-center gap-2 text-sm text-foreground sm:min-h-touch sm:rounded-full sm:border sm:border-border sm:bg-card sm:px-4 sm:shadow-panel">
            <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-vip-champagne" />
            <span className="font-semibold">{role.label}</span>
            {/* THE SCOPE SAID ONCE IN THE MASTHEAD (wave 159 round QZ pass 9i, lane WK — the review, office broker: the scope was stated
                by the header chip, the shell's banner, this pill and the Viewing select). With a filter, the select right below
                states the scope and changes it, so the pill names the role only; without one the pill keeps the scope — it is then
                the masthead's only statement of it. The shell's banner is lane WS's rule and stays. */}
            {scopeFilter ? null : <><span aria-hidden="true" className="text-muted-foreground">·</span>
            <span className="truncate text-muted-foreground" title={scopeLabel}>{scopeLabel}</span></>}
          </p>
          <p className="max-w-sm text-caption text-muted-foreground" data-scope-caption={scopeNote ? "basis" : "lens"}>{scopeNote ?? role.lens}</p>
          {/* The filter narrows the scope named just above it (lane WH — survivor of the board's data-board-filter row). */}
          {scopeFilter ? <div className="w-full max-w-sm sm:w-auto xl:max-w-xs" data-masthead-filter="">{scopeFilter}</div> : null}
          {masthead}
        </div>
      </header>
      {scopeHeld && (
        <p role="status" className="rounded-panel border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
          {scopeHeld} The office, team and agent filter is held until your access can be confirmed.
        </p>
      )}

      {/* The work, with the decision rail beside it on a wide screen (wave 159 round QZ, fix lane FQ1). The rail FLOATS at the
          right from 1280px, so the cards beside it narrow and every card after it runs the full width — the round-QZ review
          measured 450–650px of blank right column under a rail that ended a third of the way down (a sticky rail kept it in
          view, but the column under it stayed empty). One column on a phone, in reading order: the hero, the setup checklist,
          your decisions, then the numbers. Every card is its own formatting context (flow-root, a container, or overflow
          hidden) so it narrows beside the rail rather than running under it.
          THE RAIL ENDS WHERE ITS CARDS END (wave 159 round QZ pass 9f, lane WH — the review, team lead at 1440: "Who may decide"
          stayed narrow under an empty right column). `space-y-6` gives every child but the last a 24px bottom margin, the floated
          rail included, and a float's margin is part of the area the next card must narrow beside: a card that began within 24px
          below the rail's last card narrowed for its whole height. The rail keeps no bottom margin; the cards' own spacing is
          unchanged. */}
      <div className={rail ? "flex flex-col gap-6 xl:flow-root xl:space-y-6 xl:[&>[data-decision-rail]]:mb-0" : "flex flex-col gap-6"} data-work-column="">
          {/* NOTHING RANKED IS THIS SEAT'S TO DECIDE (wave 159 round QZ pass 6, lane TA — the review, team lead: the page's largest
              block was an item the lead cannot act on, "Waiting on someone else", and "Your agents" / "Plan a coaching session" sat
              several screens down). The hero leads with what IS theirs — the agent who most needs a hand, from the same suggestion
              an empty hero offers — and the item waiting on someone else is named in one line that points to its row in
              "Everything that needs a person". Only when the rail's verdict was given (notYours) and there is a suggestion; every
              other case is unchanged. */}
          {onlyOthersDecide && top && suggestion ? (
            // TWO COLUMNS WHERE THE CARD IS WIDE (wave 159 round QZ pass 7, lane UH — the review, team lead at 1440: the hero's text
            // filled ~60% of its card and left the rest blank). From @3xl the step leads on the left and the item waiting on
            // someone else stands beside it on the right; on a phone they stack in the same reading order.
            <article aria-labelledby="next-best-action" className="@container relative isolate overflow-hidden rounded-panel border border-vip-champagne/60 bg-card p-6 shadow-panel sm:p-8" data-hero="others-decide">
              <div className="grid gap-5 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] @3xl:items-center @3xl:gap-8">
              <div className="min-w-0">
              <p className="text-caption font-semibold uppercase tracking-[0.14em] text-brand-cyan">Nothing here is yours to decide</p>
              <h2 id="next-best-action" className="mt-3 font-display text-heading font-normal text-vip-ink">{suggestion.title.charAt(0).toUpperCase() + suggestion.title.slice(1)}</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{suggestion.why}</p>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                <a href={suggestion.action?.href ?? suggestion.href} className={`inline-flex min-h-touch items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground ${FOCUS_RING}`}>{suggestion.action?.label ?? suggestion.label}<span aria-hidden="true">→</span></a>
                {suggestion.action ? (
                  <a href={suggestion.href} className={`inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>{suggestion.label}</a>
                ) : null}
              </div>
              </div>
              <p className="border-t border-border pt-4 text-sm text-muted-foreground @3xl:border-l @3xl:border-t-0 @3xl:pl-8 @3xl:pt-0" data-waiting-on-others="">
                <span className="font-medium text-foreground">Waiting on someone else:</span> {plainOr(top.title, EXCEPTION_CATEGORIES[top.category].label)}
                {waitingOnOthers > Math.max(1, top.count) ? ` and ${pluralize(waitingOnOthers - Math.max(1, top.count), "more item")}` : ""}.{" "}
                <a href="#decisions-heading" className={`font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>Follow it below</a>
              </p>
              </div>
            </article>
          ) : top ? (
            <article aria-labelledby="next-best-action" className="@container relative isolate overflow-hidden rounded-panel bg-vip-midnight text-vip-porcelain shadow-lift">
              <div aria-hidden="true" className="absolute inset-0 -z-20 bg-[radial-gradient(130%_120%_at_100%_0%,var(--vip-marine)_0%,var(--vip-midnight)_58%)]" />
              <FocusRings />
              <div className="p-6 sm:p-8">
                <div className="flex flex-wrap items-center gap-2">
                  {/* The eyebrow and the urgency read the SAME verdict as the door below: an item the rail hands to someone else is
                      not this viewer's next action, and its urgency is stated, not ordered. */}
                  <span className="rounded-full border border-vip-champagne/60 px-3 py-1 text-caption font-semibold uppercase tracking-[0.14em] text-vip-champagne">{verdict && !verdict.mayDecide ? "Waiting on someone else" : "Next best action"}</span>
                  <span className="text-sm text-vip-porcelain/85">{EXCEPTION_CATEGORIES[top.category].label}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-caption font-semibold ${SEVERITY[top.severity].solid}`}>{verdict && !verdict.mayDecide ? SEVERITY_FOR_OTHERS[top.severity] : SEVERITY[top.severity].label}</span>
                </div>
                <h2 id="next-best-action" className="mt-5 max-w-2xl font-display text-feature font-normal tracking-[-0.01em]">{plainOr(top.title, EXCEPTION_CATEGORIES[top.category].label)}</h2>
                <p className="mt-3 max-w-2xl text-body leading-relaxed text-vip-porcelain/85">{plainOr(top.why, CATEGORY_WORDS[top.category].why)}</p>
                {/* "Money at risk" only when this item carries a dollar figure (pass 7, lane UH — "Not measured" filled the fourth
                    cell of every hero without one; the glance's footnote says it once). Three facts span the row from @2xl. */}
                <dl className={`mt-7 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-vip-porcelain/15 pt-6 [&>*:last-child:nth-child(odd)]:col-span-2 @2xl:[&>*:last-child:nth-child(odd)]:col-span-1 ${top.exposureCents !== null ? "@2xl:grid-cols-4" : "@2xl:grid-cols-3"}`}>
                  <div><dt className="text-caption font-semibold uppercase tracking-[0.12em] text-vip-champagne">Assigned manager</dt><dd className="mt-1 font-medium">{managerOf(top)}</dd></div>
                  <div><dt className="text-caption font-semibold uppercase tracking-[0.12em] text-vip-champagne">Source</dt><dd className="mt-1 font-medium">{CATEGORY_WORDS[top.category].source}</dd></div>
                  <div><dt className="text-caption font-semibold uppercase tracking-[0.12em] text-vip-champagne">Waiting</dt><dd className="mt-1 font-medium">{waitingFor(top.oldestAt, now) ?? "Not recorded"}</dd></div>
                  {top.exposureCents !== null ? <div><dt className="text-caption font-semibold uppercase tracking-[0.12em] text-vip-champagne">Money at risk</dt><dd className="mt-1 font-display text-title tabular-nums">{usd(top.exposureCents)}</dd></div> : null}
                </dl>
                <div className="mt-7 flex flex-wrap items-center gap-x-5 gap-y-3">
                  {/* The verdict is the rail's (nextActionVerdictFor): "Decide now" only when the rail holds this viewer's card for it. */}
                  {/* Decided on the Approvals page (verdict.door — wave 159 round QZ pass 8, lane VE): the door goes there, by name. */}
                  <a href={verdict && !verdict.mayDecide ? "#authority-inspector" : verdict?.door ? verdict.door.href : top.door.href} data-verdict={verdict ? (verdict.mayDecide ? (verdict.door ? "decide-elsewhere" : "decide") : "not-yours") : "unjudged"} className={`inline-flex min-h-touch items-center gap-2 whitespace-nowrap rounded-full bg-vip-champagne px-6 text-sm font-semibold text-vip-ink transition-transform duration-200 ease-premium hover:-translate-y-px ${FOCUS_RING_DARK}`}>
                    {verdict && !verdict.mayDecide ? "See who decides" : verdict?.door ? verdict.door.label : plainOr(top.door.label, CATEGORY_WORDS[top.category].ask)}
                    <span aria-hidden="true">→</span>
                  </a>
                  {(() => {
                    // ONE BUTTON, NO HELPER LINE (wave 159 round QZ pass 9k, lane WK2 — the review, team lead: "Approvals page" said
                    // five times; fix: "one button and one link; delete the helper line"). With the Approvals page as the door, the
                    // button says it ("Decide on the Approvals page") and the rail's card holds the one link; the line beside the
                    // button ("Approve or decline on the Approvals page.", lane WK) is gone. It stays only to say which of the item's
                    // drafts are this seat's when not all are — a fact the button does not carry. Who decides in the Command Center
                    // is "Who may decide"'s to say.
                    const note = verdict && !verdict.mayDecide
                      ? `Not yours to decide — ${verdict.decidedBy ? `it goes to ${verdict.decidedBy}` : "a person whose seat covers it decides"}. You can follow it here.`
                      : verdict?.door
                        ? (verdict.mine < verdict.of ? `${verdict.mine === 1 ? "The one that is yours" : `The ${verdict.mine} that are yours`} — the rest go to someone else.` : null)
                      : verdict && verdict.mine < verdict.of
                        ? `Your part: ${CATEGORY_WORDS[top.category].ask.toLowerCase()} ${verdict.mine === 1 ? "the one that is yours" : `the ${verdict.mine} that are yours`} — the rest go to someone else`
                        : `Your part: ${CATEGORY_WORDS[top.category].ask.toLowerCase()} · based on ${pluralize(top.evidence.count, "record")}`
                    return note ? <span className="text-sm text-vip-porcelain/85" data-hero-note="">{note}</span> : null
                  })()}
                </div>
              </div>
            </article>
          ) : view && setup ? (
            // UNFINISHED SETUP LEADS (wave 159 round QZ, fix lane FQ1): with nothing ranked, the owner's first job is the setup step
            // that stops the business working — never "All clear" above a checklist at 3 of 15 with new leads blocked.
            // The empty tenant's hero (pass 7, lane UH — checked in code for the owner's lost --empty / 768 / 1280 shots): the same
            // two columns as the others-decide hero where the card is wide, so the step does not sit in 60% of a blank card.
            // ONE CARD, NOT TWO (wave 159 round QZ pass 9, lane WC — the review, owner --empty: the setup hero was followed by the
            // "Finish your setup" checklist card, the same fact twice). Given the checklist (`setupCard`), it is the hero's own
            // second half, under a hairline, and the count is said once — by the checklist's own line ("3 of 15 setup steps done");
            // the hero's heading is the next step. Without the checklist the hero is unchanged.
            <article className="@container relative isolate overflow-hidden rounded-panel border border-vip-champagne/60 bg-card p-6 shadow-panel sm:p-8" data-hero="setup" data-setup-in-hero={setupCard ? "" : undefined}>
              <div className="grid gap-4 @3xl:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] @3xl:items-center @3xl:gap-8">
              <div className="min-w-0">
              <p className="text-caption font-semibold uppercase tracking-[0.14em] text-brand-cyan">{setupCard && setup.next ? "Setup not finished · next step" : "Setup not finished"}</p>
              {setupCard ? (
                <h2 className="mt-3 font-display text-heading font-normal text-vip-ink">{setup.next ? setup.next.title.charAt(0).toUpperCase() + setup.next.title.slice(1) : "Finish setup"}</h2>
              ) : (
                <h2 className="mt-3 font-display text-heading font-normal text-vip-ink">Finish setup — {setup.done} of {setup.total} done</h2>
              )}
              {setup.next ? (
                setupCard
                  ? <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{setup.next.why}</p>
                  : <p className="mt-2 max-w-2xl text-sm text-muted-foreground"><span className="font-medium text-foreground">Next: {setup.next.title}.</span> {setup.next.why}</p>
              ) : null}
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                {setup.next ? (
                  <a href={setup.next.href} className={`inline-flex min-h-touch items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground ${FOCUS_RING}`}>{setup.next.label}<span aria-hidden="true">→</span></a>
                ) : null}
                {queueWaiting !== null && queueWaiting > 0 && (
                  <a href="#approval-queue" className={`inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>Open the approval queue ({pluralize(queueWaiting, "decision")} waiting)</a>
                )}
              </div>
              </div>
              <p className="border-t border-border pt-4 text-sm text-muted-foreground @3xl:border-l @3xl:border-t-0 @3xl:pl-8 @3xl:pt-0" data-setup-checked="">{checkedLine}</p>
              </div>
              {/* The checklist's own card chrome is dropped here — it is part of this card. */}
              {setupCard ? <div className="mt-6 min-w-0 border-t border-border pt-6 [&>div]:rounded-none [&>div]:border-0 [&>div]:bg-transparent [&>div]:p-0" data-setup-card="">{setupCard}</div> : null}
            </article>
          ) : (
            <article className="relative isolate overflow-hidden rounded-panel border border-border bg-card p-6 shadow-panel sm:p-8" data-hero={!view ? "unranked" : scopeUnchecked ? "scope-unchecked" : nothingChecked ? "unchecked" : unchecked.length ? "partial" : "clear"}>
              <p className="text-caption font-semibold uppercase tracking-[0.14em] text-brand-cyan">{!view ? "Not ranked" : scopeUnchecked ? `${level}-level view` : nothingChecked ? "Not checked" : unchecked.length ? `${published.length} clear · ${unchecked.length} not checked${forThisScope}` : "All clear"}</p>
              <h2 className="mt-3 font-display text-heading font-normal text-vip-ink">{!view ? "Your priorities could not be loaded" : scopeUnchecked ? `${level} checks not run yet` : nothingChecked ? "No area in this view could be checked" : unchecked.length ? `Nothing needs you right now in the ${pluralize(published.length, "area")} checked` : "Nothing needs you right now"}</h2>
              <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
                {!view
                  ? "The ranking could not be built for this load. The approval queue and the managers' work below still show what is waiting."
                  : scopeUnchecked
                    ? `The ${pluralize(withheld.length, "area")} this page ranks — ${withheld.map((c) => inSentence(c.label)).join(", ")} — each cover${withheld.length === 1 ? "s" : ""} the whole brokerage, so ${withheld.length === 1 ? "it is" : "they are"} not checked for ${shape === "team" ? "one team" : "one office"} and nothing here is counted as clear. ${usablePages.length ? "Start with your own work:" : "Your own work is on the pages in your menu."}`
                    : nothingChecked
                      ? areaCount
                        ? `None of the ${pluralize(areaCount, "exception area")} could be read for this view, so none is counted as clear. Each one below says why.`
                        : "No exception area was offered for this view, so nothing is counted as clear."
                      : checkedLine}
              </p>
              {scopeUnchecked && usablePages.length > 0 && (
                <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
                  {/* ONE first action (the review: "the hero is an apology with no first action"), the other pages as quiet links. */}
                  <a href={usablePages[0].href} className={`inline-flex min-h-touch items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground ${FOCUS_RING}`}>Open {usablePages[0].label}<span aria-hidden="true">→</span></a>
                  {usablePages.length > 1 && (
                    <ul className="flex flex-wrap gap-x-4 gap-y-1" aria-label="Other pages you can use">
                      {usablePages.slice(1).map((t) => (
                        <li key={t.key}><a href={t.href} className={`inline-flex min-h-touch items-center text-sm font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>{t.label}</a></li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {/* Nothing ranked is not "nothing to do": the one suggested next step from this seat's own scope (the agent who most
                  needs a hand), as a link — never a decision (wave 159 round QZ, lane FR-A). */}
              {suggestion && view && !scopeUnchecked && (
                <div className="mt-4 rounded-2xl border border-border bg-background p-4" data-hero-suggestion="">
                  <p className="text-sm font-semibold text-foreground">Suggested next: {suggestion.title}</p>
                  <p className="mt-1 text-sm text-muted-foreground">{suggestion.why}</p>
                  <a href={suggestion.href} className={`mt-3 inline-flex min-h-touch items-center gap-2 rounded-full bg-primary px-6 text-sm font-semibold text-primary-foreground ${FOCUS_RING}`}>{suggestion.label}<span aria-hidden="true">→</span></a>
                </div>
              )}
              {queueWaiting !== null && queueWaiting > 0 && (
                <a href="#approval-queue" className={`mt-4 inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>Open the approval queue ({pluralize(queueWaiting, "decision")} waiting)</a>
              )}
            </article>
          )}

          {/* The decision rail — beside the work from 1280px, straight after the hero on a phone.
              THE DECISIONS BEFORE THE SETUP GRID (wave 159 round QZ pass 9b, lane WF — the review, owner at 390: the setup checklist's
              tiles sat between the hero's "Decide now" and the decision cards it pointed to). The rail now comes first in reading
              order; from 1280px it floats right as before and the checklist narrows beside it (each is its own formatting context). */}
          {rail ? <div className="min-w-0 xl:float-right xl:ml-6 xl:w-[25rem] 2xl:w-[27rem]" data-decision-rail="">{rail}</div> : null}

          {/* The setup checklist — the first card after the decisions whenever setup is unfinished and something ranked leads (when
              the setup hero leads, the checklist is inside it, above). */}
          {setupCard && !(!top && view && setup) ? <div className="min-w-0 xl:flow-root" data-setup-card="">{setupCard}</div> : null}

          {/* THE LOWER FOLD'S ONE DISCLOSURE (lane WK — the review, owner: ~8,900px at 360). Below 1024px, under the decisions and
              the setup checklist, closed on arrival; it names what it holds. The blocks stay where they are in the page (LOWER_FOLD
              hides them while it is closed), so the layout from 1024px — where it is not drawn — is unchanged. */}
          {foldNames.length > 0 ? (
            <details className="group lg:hidden" data-lower-fold="">
              <summary className={`flex min-h-touch cursor-pointer list-none flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-panel border border-border bg-card px-5 py-3 shadow-panel [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}>
                <span className="min-w-0">
                  <span className="block font-display text-title font-normal text-vip-ink">More on this page</span>
                  <span className="block text-sm text-muted-foreground" data-lower-fold-holds={foldNames.length}>{grantList(foldNames).replace(/^./, (c) => c.toUpperCase())}</span>
                </span>
                <span aria-hidden="true" className="text-sm font-medium text-primary">
                  <span className="group-open:hidden">Show</span><span className="hidden group-open:inline">Hide</span>
                </span>
              </summary>
            </details>
          ) : null}

          {/* The four numbers, on a hairline grid. The label comes first in the reading order, the figure under it. */}
          {/* The numbers size to the column they sit in (a container query), not the window: beside the rail on a 1280 screen the
              column is narrower than a phone in landscape, and four figures there would clip. */}
          {!scopeUnchecked && (
          <div className={`@container xl:flow-root${lower}`} data-lower={lower ? "numbers" : undefined}>
          {/* Four tiles, or three when money at risk is not drawn: at two to a row the odd last one spans its row, and once the
              column is wide enough one row of all of them — never a blank cell. THREE IN A ROW FROM @lg (wave 159 round QZ pass 9i,
              lane WK — the review, owner at 1280: "the three-stat strip breaks 2+1, leaving a half-empty row"): beside the floated
              rail the column is ~550px, under @2xl (672px), so three tiles waited for a width the column never reached; three fit
              from @lg (512px). Four tiles keep @2xl. Two tiles (the compacted strip, lane WK2) are one row of two at every width. */}
          <ul className={`grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-border bg-border shadow-panel [&>*:last-child:nth-child(odd)]:col-span-2 ${stats.length === 4 ? "@2xl:grid-cols-4 @2xl:[&>*:last-child:nth-child(odd)]:col-span-1" : stats.length === 3 ? "@lg:grid-cols-3 @lg:[&>*:last-child:nth-child(odd)]:col-span-1" : ""}`} aria-label="At a glance" data-glance-tiles={stats.length}>
            {stats.map((s) => {
              const figure = /^[$\d]/.test(s.value)
              return (
                <li key={s.label} className="flex min-w-0 flex-col bg-card p-4 sm:p-5">
                  <p className="min-h-[2.5em] text-caption font-semibold uppercase leading-tight tracking-[0.12em] text-muted-foreground">{s.label}</p>
                  <p className={figure ? "mt-1 font-display text-figure tabular-nums text-vip-ink" : "mt-1 font-display text-title leading-tight text-vip-ink sm:text-heading"}>{s.value}</p>
                  <p className="mt-auto pt-2 text-caption text-muted-foreground">{s.hint}</p>
                </li>
              )
            })}
          </ul>
          {moneyNote ? <p className="mt-2 text-caption text-muted-foreground" data-money-note="">{moneyNote}</p> : null}
          </div>
          )}

          {/* Workspaces — the tenant's own pages, one strip. The tiles share each row (they grow to fill it), so seven or eight
              pages never leave an empty slot at the end of a fixed grid. Only the pages this seat may open are listed; the menu
              this seat does not have is not described here (the review read "Not in your role's menu: Listings" under a setup
              step that opens Listings). */}
          {workspaces && (
            <nav aria-labelledby="workspaces-heading" className={`@container xl:flow-root${lower}`} data-lower={lower ? "workspaces" : undefined}>
              <h2 id="workspaces-heading" className="font-display text-heading font-normal text-vip-ink">Your workspaces</h2>
              {workspaces.platform ? (
                <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
                  A tenant&apos;s workspaces are not opened from here. Platform staff enter one brokerage at a time through audited act-as — every step is recorded and the session ends on its own.{" "}
                  <a href={ACT_AS_HREF} className={`font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>Open Brokerages</a>
                </p>
              ) : (
                <ol className="mt-4 flex flex-wrap gap-3">
                  {workspaces.tiles.map((t, i) => (
                    <li key={t.key} className="min-w-0 flex-[1_1_10rem]">
                      <a href={t.href} className={`group flex h-full min-h-[7.5rem] flex-col rounded-2xl border border-border bg-card p-4 transition duration-200 ease-premium hover:-translate-y-0.5 hover:border-vip-champagne hover:shadow-panel ${FOCUS_RING}`}>
                        <span className="flex items-start justify-between gap-2">
                          <span aria-hidden="true" className="font-display text-sm italic tabular-nums text-brand-cyan">{String(i + 1).padStart(2, "0")}</span>
                          <span aria-hidden="true" className="text-muted-foreground transition-transform duration-200 ease-premium group-hover:translate-x-0.5">→</span>
                        </span>
                        <span className="mt-2 font-semibold leading-snug text-vip-ink">{t.label}</span>
                        <span className={t.signal ? "mt-auto pt-2 text-caption font-medium text-vip-ink" : "mt-auto pt-2 text-caption text-muted-foreground"}>{t.signal ?? t.blurb}</span>
                        <span className="sr-only"> — opens {t.destination}</span>
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </nav>
          )}

          {/* Decisions — every ranked item, with its manager, what you are asked for and its state. NOT WHEN IT ONLY REPEATS THE
              HERO (wave 159 round QZ pass 8, lane VE — the review, owner at every width: one row restating the next best action
              above it, title, reason, manager and door alike). A list of one that is this viewer's own is the hero; a row that
              waits on someone else stays, because the hero only points to it ("Follow it below"). */}
          {exceptions.length > 0 && !repeatsHero && (
            <section aria-labelledby="decisions-heading" className="@container overflow-hidden rounded-panel border border-border bg-card shadow-panel">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-border px-5 py-4">
                <h2 id="decisions-heading" className="font-display text-title font-normal text-vip-ink">Everything that needs a person</h2>
                <p className="text-caption text-muted-foreground" data-ranked-over="">{rankedOver}</p>
              </div>
              <div className="hidden overflow-x-auto @2xl:block">
              <table className="w-full text-left text-sm">
                <thead className="text-caption uppercase tracking-[0.1em] text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-2.5 font-semibold">Subject</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Manager</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">Your part</th>
                    <th scope="col" className="px-3 py-2.5 font-semibold">State</th>
                    <th scope="col" className="px-5 py-2.5 font-semibold"><span className="sr-only">Open</span></th>
                  </tr>
                </thead>
                <tbody>
                  {exceptions.map((x) => (
                    <tr key={x.key} className={`border-t border-border border-l-[3px] align-top ${SEVERITY[x.severity].edge}`}>
                      <td className="px-5 py-3.5">
                        <p className="font-medium text-foreground">{plainOr(x.title, EXCEPTION_CATEGORIES[x.category].label)}</p>
                        <p className="mt-0.5 text-caption text-muted-foreground">{plainOr(x.why, CATEGORY_WORDS[x.category].why)}</p>
                      </td>
                      <td className="px-3 py-3.5"><span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-caption font-medium text-foreground">{managerOf(x)}</span></td>
                      {/* Your part and the door read the rail's verdict for THIS row (notYours) — the hero's verdict, row by row. */}
                      <td className="px-3 py-3.5 text-foreground" data-row-verdict={others.has(x.key) ? "not-yours" : atApprovalsPage.has(x.key) ? "yours-elsewhere" : "yours"}>{others.has(x.key) ? FOLLOW_ONLY.part : atApprovalsPage.has(x.key) ? `${CATEGORY_WORDS[x.category].ask} on the Approvals page` : CATEGORY_WORDS[x.category].ask}</td>
                      <td className="px-3 py-3.5"><span className={`inline-flex rounded-full px-2.5 py-0.5 text-caption font-semibold ${SEVERITY[x.severity].pill}`}>{others.has(x.key) ? SEVERITY_FOR_OTHERS[x.severity] : SEVERITY[x.severity].label}</span></td>
                      <td className="px-5 py-3.5 text-right">
                        <a href={others.has(x.key) ? FOLLOW_ONLY.href : atApprovalsPage.has(x.key) ? APPROVALS_PAGE_DOOR.href : x.door.href} className={`inline-flex min-h-touch items-center whitespace-nowrap font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>{others.has(x.key) ? FOLLOW_ONLY.door : atApprovalsPage.has(x.key) ? APPROVALS_PAGE_DOOR.label : plainOr(x.door.label, "Open")}<span className="sr-only">: {plainOr(x.title, EXCEPTION_CATEGORIES[x.category].label)}</span></a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
              <ol className="divide-y divide-border @2xl:hidden">
                {exceptions.map((x) => (
                  <li key={x.key} className={`space-y-2 border-l-[3px] px-5 py-4 ${SEVERITY[x.severity].edge}`}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-caption font-semibold ${SEVERITY[x.severity].pill}`}>{others.has(x.key) ? SEVERITY_FOR_OTHERS[x.severity] : SEVERITY[x.severity].label}</span>
                      <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-caption font-medium text-foreground">{managerOf(x)}</span>
                    </div>
                    <p className="font-medium text-foreground">{plainOr(x.title, EXCEPTION_CATEGORIES[x.category].label)}</p>
                    <p className="text-caption text-muted-foreground">{plainOr(x.why, CATEGORY_WORDS[x.category].why)}</p>
                    {others.has(x.key) && <p className="text-caption text-foreground" data-row-verdict="not-yours">{FOLLOW_ONLY.part}</p>}
                    <a href={others.has(x.key) ? FOLLOW_ONLY.href : atApprovalsPage.has(x.key) ? APPROVALS_PAGE_DOOR.href : x.door.href} className={`inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>{others.has(x.key) ? FOLLOW_ONLY.door : atApprovalsPage.has(x.key) ? APPROVALS_PAGE_DOOR.label : CATEGORY_WORDS[x.category].ask}</a>
                  </li>
                ))}
              </ol>
            </section>
          )}

          {/* Areas that were not checked — never shown as clear. The page's own brokerage-wide blocks this view withholds
              (pageWithheld, lane WK2 — Manager trust) are named in the same note, for the same reason; when nothing here could be
              checked the hero already names the ranked areas, so the note then names only the page's. */}
          {(noteUnread.length > 0 || hidden.length > 0) && (() => {
            // WHAT "YOUR AGENTS" COVERS (wave 159 round QZ pass 9b, lane WF — the review, office broker: "Agent capacity problems"
            // listed as not shown while "Your agents" showed this office's agents). Both are true and they are different reads:
            // capacity is each agent's workload against the tier ceiling, read for every agent in the brokerage at once
            // (lib/kernel/exceptions-first.ts capacityItems over the twin's capacity.perAgent — no office or team column, so a
            // narrower view withholds it); "Your agents" is the adoption pulse of this seat's own agents (page.tsx agentPulse →
            // loadAdoptionPulse over listScope.agentIds) — who may need a hand, not how loaded they are.
            const capacity = agentsUnit && noteWithheld.some((c) => c.key === "agent_capacity") ? (
              <>{EXCEPTION_CATEGORIES.agent_capacity.label} measures each agent&apos;s workload across the whole brokerage at once. &ldquo;Your agents&rdquo; lists who {agentsUnit === "team" ? "on your team" : "in your office"} may need a hand this week, not how much work each one carries.</>
            ) : null
            const unit = shape === "team" ? "one team" : "one office"
            return (
            <ul className="space-y-1 text-sm xl:flow-root" aria-label="Areas not checked">
              {noteUnread.map((c) => (
                <li key={c.key} className="text-destructive"><span className="font-medium">{c.label}</span> could not be read right now, so it is not counted as clear.</li>
              ))}
              {/* Wave 159 round QZ (lane QU0 — the round-Z review's "unused blank areas"): eight identical sentences down the
                  page became a wall. Pass 9, lane WC (the review, team lead: three "… is not shown in this view" lines, one under
                  the other): two or more read as the ONE sentence; a single area keeps its own. Every area is still named.
                  FOLDED UNDER ITS ONE LINE (wave 159 round QZ pass 9f, lane WH — the review, office broker: "the '6 areas are not
                  shown' list plus the capacity explanation is a dense internal-scope paragraph"). The count and why stay in view as
                  the summary; the names and what "Your agents" covers are one press away — folded, never dropped. */}
              {hidden.length > 1 ? (
                <li className="text-muted-foreground" data-areas-withheld={hidden.length}>
                  <details className="group" data-areas-fold="">
                    <summary className={`inline-flex min-h-touch cursor-pointer list-none items-center gap-2 rounded-md [&::-webkit-details-marker]:hidden ${FOCUS_RING}`}>
                      <span>{hidden.length} areas are not shown in this view — each covers the whole brokerage, not {unit}</span>
                      <span aria-hidden="true" className="shrink-0 text-xs transition-transform group-open:rotate-180">▾</span>
                    </summary>
                    <p className="mt-1">
                      {hidden.map((c, i) => (
                        <span key={c.key} data-area-withheld={c.key.startsWith("page:") ? "page" : "ranked"}><span className="font-medium text-foreground">{c.label}</span>{i < hidden.length - 1 ? ", " : "."}</span>
                      ))}
                    </p>
                    {capacity ? <p className="mt-1" data-capacity-vs-agents={agentsUnit ?? undefined}>{capacity}</p> : null}
                  </details>
                </li>
              ) : (
                <>
                  {hidden.map((c) => (
                    <li key={c.key} className="text-muted-foreground" data-area-withheld={c.key.startsWith("page:") ? "page" : "ranked"}><span className="font-medium text-foreground">{c.label}</span> is not shown in this view — it covers the whole brokerage, not {unit}.</li>
                  ))}
                  {capacity ? <li className="text-muted-foreground" data-capacity-vs-agents={agentsUnit ?? undefined}>{capacity}</li> : null}
                </>
              )}
            </ul>
            )
          })()}

          {/* Evidence — what the AI team and your people handled, and what was checked. */}
          {view && !scopeUnchecked && (
            <div className={`xl:flow-root${lower}`} data-lower={lower ? "what-ran" : undefined}>
            {/* ONE "HANDLED AUTOMATICALLY" (wave 159 round QZ pass 9, lane WC — the review, owner: the phrase and its count were a
                glance tile AND this accordion's title). The tile is the count; this is what is behind it — the breakdown, and what
                each area checked — titled for that, and it says which tile it breaks down. The count is the tile's (the same
                handledAutomaticallyFor); nothing inside was dropped. */}
            <details className="rounded-panel border border-border bg-card p-5 shadow-panel" data-handled-breakdown={handledLine ?? "unavailable"}>
              {/* The subtitle on its own line below sm (lane WH — the review at 390: the heading and "by area" wrapped into a
                  broken two-part heading); beside the heading from sm up. */}
              <summary className={`cursor-pointer rounded-md font-display text-title font-normal text-vip-ink ${FOCUS_RING}`}>
                What ran, and what was checked
                <span className="block font-sans text-sm text-muted-foreground sm:ml-2 sm:inline" data-summary-subtitle="">{handledLine ? "by area" : "by area — the total could not be counted"}</span>
              </summary>
              {view.handledAutomatically.buckets.length > 0 && (
                <ol className="mt-3 space-y-2 text-sm">
                  {view.handledAutomatically.buckets.map((b) => (
                    <li key={b.key} className="flex flex-wrap items-baseline justify-between gap-2 border-l-2 border-vip-champagne pl-3">
                      <span className="font-medium text-foreground">{plainOr(b.label, "Other activity")}</span>
                      <span className="text-muted-foreground">
                        {b.count.toLocaleString("en-US")} · {Object.entries(b.byStatus).map(([s, n]) => `${n} ${runStatus(s)}`).join(", ")}
                      </span>
                    </li>
                  ))}
                  {view.handledAutomatically.unbucketed > 0 && (
                    <li className="flex justify-between gap-2 border-l-2 border-border pl-3"><span>Counted but not broken down (beyond the read limit)</span><span className="text-muted-foreground">{view.handledAutomatically.unbucketed.toLocaleString("en-US")}</span></li>
                  )}
                </ol>
              )}
              <ul className="mt-3 space-y-0.5 text-caption text-muted-foreground">
                {published.map((c) => (
                  <li key={c.key} data-area-line={c.key}>{areaLine(c, exceptions)}</li>
                ))}
              </ul>
              <p className="mt-2 text-caption text-muted-foreground">
                Counted: every action your people and the AI managers took through the governed record for this {view.scope === "team" ? "team" : view.scope === "narrow" ? "view (its own contacts and listings)" : "brokerage"}, {when}.
                {a?.status === "counted" && a.blindSpots.length > 0 ? ` Not every action is counted: ${pluralize(a.blindSpots.length, "known gap")} (see the standup below).` : ""}
              </p>
              <p className="mt-1 text-caption text-muted-foreground">Each manager&apos;s own standup is under Your AI managers, below.</p>
            </details>
            </div>
          )}

          {/* Beside the rail (lane SC1): each card is its own formatting context, so it narrows beside the floated rail and takes
              the full width below it — the left column no longer ends hundreds of pixels above the rail. */}
          {besideRail(after).map((card, i) => (
            <div key={i} className={`min-w-0 xl:flow-root${lower}`} data-beside-rail="" data-lower={lower ? "card" : undefined}>{card}</div>
          ))}

          {/* Flows around the rail (lane WH): no formatting context here, so its lines take the full width once the rail ends. */}
          {trailing ? <div className={`min-w-0${lower}`} data-reflows-beside-rail="" data-lower={lower ? "trailing" : undefined}>{trailing}</div> : null}
      </div>
    </section>
  )
}

// ─── The authority inspector (wave 159 round QZ, lane QA — directive §2 "an authority inspector showing why this seat may act,
// scope, owner, deadline, evidence and alternate delegate") ─────────────────────────────────────────────────────────────────

/** One domain's inspection as the server computed it (lib/kernel/approval-authority.ts inspectDecisionAuthority) — names and
 *  seats only, read-only. `protectedAct` is the same question asked for the domain's protected act. */
export interface AuthorityInspectorView {
  domains: ReadonlyArray<{ key: string; label: string }>
  chosen: string
  general: import("@/lib/kernel/approval-authority").AuthorityInspection | null
  protectedAct: { words: string; inspection: import("@/lib/kernel/approval-authority").AuthorityInspection } | null
  refusal: string | null
  /** The open escalations THIS viewer may act on (lib/kernel/approval-authority.ts listOpenEscalationsForActor — the decision
   *  door's own rule scopes them); a refused read is said. Absent = not loaded (the section is not drawn). */
  escalations?: { items: ReadonlyArray<import("@/lib/kernel/approval-authority").OpenEscalation>; refusal: string | null } | null
  /** The rule, the reason and the people open on arrival (page.tsx: the viewer chose a kind of decision, `?authority=`). Absent or
   *  false: the answer is shown and the rest is one press away (wave 159 round QZ pass 9, lane WC — the review: "Who may decide"
   *  was a wall of policy prose above the fold of every seat). */
  open?: boolean
  /** What this viewer decides on the Approvals page right now (decisionRailFor `approvalsPage.kinds` — "1 newsletter"), so "Where
   *  it is decided" never contradicts the hero's "Decide on the Approvals page" (the review, team lead). Absent: none. */
  approvalsPageKinds?: string | null
}

/** PURE — "Where it is decided" for THIS viewer (wave 159 round QZ pass 9, lane WC — the review, team lead: "Command Center
 *  decision cards" beside a hero whose door was the Approvals page). The rule's door is lib/kernel/approval-authority.ts
 *  DECISION_DOMAINS[domain].door, word for word except a code name in parentheses (a function a person never sees —
 *  "(requireMarketingApprover)"). When the rail counts items this seat decides on the Approvals page (decisionRailFor, the
 *  Approvals page's own gate), it says so: those are decided there, whatever kind of decision is chosen above. */
/*  PLACES A PERSON CAN FIND (wave 159 round QZ pass 9i, lane WK — the review, team lead: "Where it is decided: Marketing approval
 *  and standing automation policies" — the names of two mechanisms, not a place; its fix: "On the Approvals page"). A door whose
 *  words name a mechanism is said as the places it opens on, from the code that holds it:
 *   · campaign — "Marketing approval (requireMarketingApprover)" is called only by app/actions/marketing-studio.ts approveAsset /
 *     rejectAsset, whose callers are the Marketing Studio (app/dashboard/marketing/studio) and Settings → Campaign Bundles' stills
 *     cards (app/settings/campaign-bundles); "standing automation policies" are the policies on record in the tenant's settings
 *     (publication_approval.standing_automation). Who may SIGN one is not restated here (standingPolicySignerPermitted holds it).
 *     When this seat decides something on the Approvals page right now, that place comes first.
 *  Every other door is a place already ("Command Center decision cards and mobile approvals", "Finance desk", …) and reads as the
 *  kernel wrote it. The kernel's door strings are unchanged — this is the panel's wording of them, never a second rule. */
const DOOR_PLACES: Readonly<Record<string, { alone: string; withApprovalsPage: (kinds: string) => string }>> = {
  campaign: {
    alone: "In the Marketing Studio or Settings → Campaign Bundles, or under a standing automation policy on record.",
    withApprovalsPage: (kinds) => `On the Approvals page, for what waits on you now (${kinds}). Other marketing is approved in the Marketing Studio or Settings → Campaign Bundles, or goes out under a standing automation policy on record.`,
  },
}

function whereDecidedLine(door: string, approvalsPageKinds?: string | null, domain?: string | null): string {
  const places = domain ? DOOR_PLACES[domain] : undefined
  if (places) return approvalsPageKinds ? places.withApprovalsPage(approvalsPageKinds) : places.alone
  const plain = door.replace(/\s*\((?:[a-z]+[A-Z][A-Za-z]*|[a-z]+(?:_[a-z]+)+)\)/g, "").trim()
  const there = approvalsPageKinds ? ` What waits on you now — ${approvalsPageKinds} — is decided on the Approvals page.` : ""
  return `${plain.charAt(0).toUpperCase() + plain.slice(1)}${/[.!?]$/.test(plain) ? "" : "."}${there}`
}

/** PURE — the selection's reason in plain words (wave 159 round QZ pass 9, lane WC — the review: "Why: … so the fixed tie-break
 *  order chose them" is the program's own logic). lib/kernel/approval-authority.ts pickWhy says WHICH ranking key decided; a tie on
 *  every key ends in rankCandidates' last key, a fixed order (userId), so the same person is chosen every time. That is what is
 *  said; every other reason (assigned, skilled, lighter load, the only person) passes through unchanged. */
function plainPickWhy(reason: string): string {
  return reason.replace(/ on assignment, skill and recent load, so the fixed tie-break order chose them$/, " (equal on assignment, skill and recent load), so a fixed order chose them, the same person every time")
}

/** PURE presentational — the open escalations the viewer may act on: what, who it waits on, why, and since when. */
function OpenEscalations({ escalations }: { escalations: NonNullable<AuthorityInspectorView["escalations"]> }) {
  return (
    <div id="open-escalations" className="mt-6 flow-root border-t border-border pt-5">
      <h3 className="text-base font-semibold text-foreground">Open escalations</h3>
      <p className="mt-1 text-sm text-muted-foreground">Decisions nobody available could take, which you may decide. Each stays open until someone decides it or it is handed to a person who is back.</p>
      {escalations.refusal ? <p role="status" className="mt-3 text-sm text-destructive">{escalations.refusal}</p>
        : escalations.items.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">Nothing is escalated that you may decide.</p>
        : (
          <ul className="mt-3 divide-y divide-border rounded-2xl border border-border">
            {escalations.items.map((e, i) => (
              <li key={`${e.sinceAt}-${i}`} className="px-4 py-3" data-escalation="open">
                <p className="font-medium text-foreground">{e.label} <span className="font-normal text-muted-foreground">· for {e.ownerName}</span></p>
                <dl className="mt-1 grid gap-1 text-sm sm:grid-cols-[8rem_1fr]">
                  <dt className="text-muted-foreground">Waiting on</dt><dd className="text-foreground">{e.waitingOn.charAt(0).toUpperCase() + e.waitingOn.slice(1)}</dd>
                  <dt className="text-muted-foreground">Why</dt><dd className="text-foreground">{e.why}</dd>
                  <dt className="text-muted-foreground">Since</dt><dd className="text-foreground">{e.since}</dd>
                </dl>
              </li>
            ))}
          </ul>
        )}
    </div>
  )
}

/** PURE — the one badge a person's row carries, from the judge's own answer: "May decide" (the whole question), "May decide · clients
 *  in their office" (the judge admits them for their own office or team — DecisionCandidate.within, wave 159 round QZ lane FQ1), or
 *  "May not". Never "May not" beside a rule that names their office or team. */
function mayBadge(p: { may: boolean; away: boolean; within?: string | null }): string {
  const away = p.away ? " · away" : ""
  if (p.may) return `May decide${away}`
  if (p.within) return `May decide · ${p.within}${away}`
  return "May not"
}

/** PURE — the inspector's "You" line, from the same answer: the whole question, the part of the brokerage that is yours, or not.
 *  TWO LABELLED CASES FOR A PART (wave 159 round QZ pass 9i, lane WK — the review, office broker: "You may decide this for clients
 *  in your office" above "It would go to: Dana Whitfield (owner)" read as two answers to one question; its fix: two labelled
 *  cases). For a seat that decides only its own part (`you.within`) this row is that part alone; who decides the REST of the
 *  brokerage, and whom to ask about it, is the next row's (restOfBrokerageLine) — one fact per row, each under its own label. */
function youLine(g: { you: { may: boolean; why: string; within?: string | null }; askWho?: string | null }): string {
  const why = g.you.why.replace(/\.$/, "")
  if (g.you.may) return `You may decide this — ${why}.`
  if (g.you.within) return `You may decide this for ${g.you.within} — ${why}.`
  return `You may not decide this — ${why}.${g.askWho ? ` Ask ${g.askWho}.` : ""}`
}

/** PURE — the second labelled case for a seat that decides only its own part (lane WK): the rest of the brokerage goes to the
 *  selection's pick for the whole brokerage (inspectDecisionAuthority → selectDecisionActor on `{ kind: "scope" }`, `decidedBy`),
 *  and the viewer is told to ask them about it only when the kernel names them to ask (`askWho` — the pick, in the viewer's lens,
 *  not the viewer). Nobody picked: it is escalated, as the kernel's own fallback says. */
function restOfBrokerageLine(g: { decidedBy: string | null; decidedIsYou?: boolean; askWho?: string | null; you: { within?: string | null } }): string {
  if (!g.decidedBy) return "Nobody — it would be escalated, never left unowned and never sent to the owner by default"
  if (g.decidedIsYou) return "You"
  const who = g.decidedBy.charAt(0).toUpperCase() + g.decidedBy.slice(1)
  return `It would go to ${who}${g.askWho ? ` — ask them about anything outside ${g.you.within ?? "your part"}` : ""}.`
}

/** PURE — "It would go to": the person, and nothing else (wave 159 round QZ pass 8, lane VE — the review, office broker: this line
 *  gave one reason, "no client is named here", while "Why" beside it gave another, "the lightest recent load"). The ONE reason the
 *  selection used is "Why" — lib/kernel/approval-authority.ts selectDecisionActor → pickFrom / pickWhy, the first ranking key on
 *  which the person beat the runner-up. What lane FR-A's sentence carried — that the viewer decides it for their own part of the
 *  brokerage and whom to ask about the rest — is said by two labelled rows since lane WK: "You" (youLine: "You may decide this for
 *  clients in your office — …") and "Rest of the brokerage" (restOfBrokerageLine: "It would go to Dana Whitfield (owner) — ask them
 *  about anything outside clients in your office"), so nothing it told the broker is lost. */
/*  FOR THIS VIEWER (wave 159 round QZ pass 9f, lane WH — the review: the owner Dana Whitfield read "You may decide this" over "It
 *  would go to Dana Whitfield (owner)", her own name in the third person; the office broker and the team lead read "You may decide
 *  this for …" over the owner's name with nothing saying why). The person is still the selection's own pick, for the question the
 *  inspector asks — the whole brokerage (lib/kernel/approval-authority.ts inspectDecisionAuthority → selectDecisionActor on
 *  `{ kind: "scope" }`, `decidedBy` / `decidedIsYou`). Addressed to the viewer: "You" when the pick IS the viewer; when the pick is
 *  someone else, ONE clause says why it is not the viewer — they may decide it too (`you.may`), or the question is wider than the
 *  part that is theirs (`you.within`, the judge's own answer for their offices and teams). The ranking's reason stays under "Why". */
function goesToLine(g: { decidedBy: string | null; decidedIsYou?: boolean; you: { may: boolean; within?: string | null } }): string {
  if (!g.decidedBy) return ""
  if (g.decidedIsYou) return "You"
  const who = g.decidedBy.charAt(0).toUpperCase() + g.decidedBy.slice(1)
  if (g.you.may) return `${who} — the one the selection picks; you may decide it too`
  // TOMBSTONE — the `you.within` clause ("— this question covers the whole brokerage, not only clients in your office") was this
  // line's (lane WH). A seat that decides only its part now reads two labelled rows, "You" and "Rest of the brokerage"
  // (restOfBrokerageLine above, lane WK), so this line is no longer drawn for it.
  return who
}

/** The people list is the viewer's LENS as the server resolved it (inspectDecisionAuthority → inspectorLens): everyone for a
 *  tenant-wide seat; an office broker's own office, a team lead's own team, each plus whom its decisions go up to; nobody when
 *  the lens could not be resolved (fail closed, said once). */
function InspectorPeople({ people, lens }: { people: import("@/lib/kernel/approval-authority").AuthorityInspection["people"]; lens?: import("@/lib/kernel/approval-authority").AuthorityInspection["lens"] }) {
  if (lens?.kind === "withheld") return <p role="status" className="mt-2 text-sm text-muted-foreground">{lens.words.charAt(0).toUpperCase() + lens.words.slice(1)}.</p>
  const note = lens?.kind === "scoped" ? <p className="mt-1 text-sm text-muted-foreground" data-inspector-lens="scoped">Showing {lens.words}. People in other offices and teams are not listed.</p> : null
  if (people.length === 0) return <>{note}<p className="mt-2 text-sm text-muted-foreground">{lens?.kind === "scoped" ? "Nobody you can see holds a seat that decides this." : "Nobody in this brokerage holds a seat that decides this."}</p></>
  const row = (p: (typeof people)[number], i: number) => (
    <li key={`${p.name}-${i}`} className="flex flex-col gap-1 px-4 py-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        <p className="font-medium text-foreground">{p.name} <span className="font-normal text-muted-foreground">· {p.seatWords}</span></p>
        <p className="text-sm text-muted-foreground">{p.why.charAt(0).toUpperCase() + p.why.slice(1)}.</p>
      </div>
      <p className="text-sm sm:max-w-[16rem] sm:shrink-0 sm:text-right">
        <span data-may={p.may ? "yes" : p.within ? "within" : "no"} className={p.may || p.within ? "inline-block rounded-full bg-vip-sand px-2.5 py-0.5 font-medium text-vip-ink" : "inline-block rounded-full border border-border px-2.5 py-0.5 text-muted-foreground"}>{mayBadge(p)}</span>
      </p>
    </li>
  )
  // The first few people are shown; the rest of a long roster folds under one "Show N more" (wave 159 round QZ, lane SC1 — the
  // review: the owner's page ran 15,000 px at 390, and eleven seats here were most of a screen of the same "their own clients"
  // line). Every person is still in the list — folded, never dropped — and a short roster is shown whole.
  const shown = people.length > PEOPLE_SHOWN + 1 ? people.slice(0, PEOPLE_SHOWN) : people
  const rest = people.slice(shown.length)
  return (
    <>{note}
    <ul className="mt-2 flow-root divide-y divide-border rounded-2xl border border-border">
      {shown.map((p, i) => row(p, i))}
    </ul>
    {rest.length > 0 ? (
      <details className="mt-2">
        <summary className={`inline-flex min-h-touch cursor-pointer items-center rounded-md text-sm font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>
          Show {rest.length} more {rest.length === 1 ? "person" : "people"}
        </summary>
        <ul className="mt-2 flow-root divide-y divide-border rounded-2xl border border-border">
          {rest.map((p, i) => row(p, shown.length + i))}
        </ul>
      </details>
    ) : null}
    </>
  )
}
/** The cards of the `after` slot, one per entry: a fragment is opened (Children.toArray keeps a fragment whole, which would make
 *  the whole group ONE box — narrow beside the rail for its entire height), and what renders nothing is dropped. */
function besideRail(after: ReactNode): ReactNode[] {
  return isValidElement(after) && after.type === Fragment
    ? Children.toArray((after.props as { children?: ReactNode }).children)
    : Children.toArray(after)
}

/** How many people "Who may decide" lists before the rest fold under "Show N more". */
const PEOPLE_SHOWN = 5

const GRANT_CHANNEL_WORDS: Readonly<Record<string, string>> = { email: "email", sms: "text message", portal: "the client portal" }
const GRANT_AUDIENCE_WORDS: Readonly<Record<string, string>> = { buyer: "buyer", seller: "seller" }
/** "a", "a and b", "a, b and c". */
const grantList = (w: string[]) => (w.length <= 1 ? (w[0] ?? "") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`)
/** A grant's end as a calendar day in plain words (UTC — the grant's window is stored in UTC). */
function grantDay(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "a date not on record" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
}

/** PURE presentational — the inspector the Command Center renders below the rail. Every word comes from the server's answer.
 *  `reflow` (wave 159 round QZ pass 9f, lane WH — the review, owner at 1280 / 1440: a tall blank column beside "Who may decide"
 *  once the rail had ended): from 1280px, where the rail floats, the section drops its card box and flows around the rail line by
 *  line (the panel's `trailing` slot gives it no formatting context): its words and chips take the full width the moment the rail
 *  ends, and each boxed part — a row of the answer, the people list, the open escalations — is its own formatting context, so no
 *  border runs under the rail. Below 1280px, and without `reflow`, it is the card it was. */
export function AuthorityInspectorPanel({ view, reflow = false }: { view: AuthorityInspectorView; reflow?: boolean }) {
  const g = view.general
  const chip = (current: boolean) => `${current ? "inline-flex min-h-touch items-center rounded-full bg-vip-ink px-3 py-1.5 text-sm font-medium text-white lg:min-h-9" : "inline-flex min-h-touch items-center rounded-full border border-border px-3 py-1.5 text-sm text-foreground hover:bg-vip-sand lg:min-h-9"}${reflow ? " xl:mb-2 xl:mr-2" : ""}`
  return (
    <section id="authority-inspector" aria-labelledby="authority-inspector-heading" className={reflow ? "rounded-3xl border border-border bg-card p-5 shadow-panel xl:rounded-none xl:border-0 xl:bg-transparent xl:p-0 xl:shadow-none" : "rounded-3xl border border-border bg-card p-5 shadow-panel"} data-inspector-reflow={reflow ? "" : undefined}>
      <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.16em] text-brand-cyan"><span aria-hidden="true" className="h-px w-6 bg-vip-champagne" />Read only</p>
      <h2 id="authority-inspector-heading" className="mt-1 font-display text-feature font-normal text-vip-ink">Who may decide</h2>
      <p className="mt-1 text-sm text-muted-foreground">Choose a kind of decision to see whether it is yours and who it would go to.</p>
      <nav aria-label="Kinds of decision" className={reflow ? "mt-3 flex flex-wrap gap-2 xl:block" : "mt-3 flex flex-wrap gap-2"}>
        {view.domains.map((d) => (
          <a key={d.key} href={`?authority=${d.key}#authority-inspector`} aria-current={d.key === view.chosen ? "page" : undefined}
            className={chip(d.key === view.chosen)}>{d.label}</a>
        ))}
      </nav>
      {view.refusal ? <p role="status" className="mt-4 text-sm text-destructive">{view.refusal}</p> : null}
      {g ? (
        <div className="mt-4 space-y-4">
          {/* THE ANSWER FIRST, THE RULE ONE PRESS AWAY (wave 159 round QZ pass 9, lane WC — the review, every seat: "Who may decide"
              was a wall of policy prose). Shown: whether it is yours, who it would go to, and where it is decided — the three
              things a person came here for (the hero's "See who decides" lands here). Folded, never dropped: the rule itself, the
              selection's reason, the AI ISA's part and its standing grants, and every person with their own reason. */}
          <dl className={reflow ? "grid gap-3 text-sm xl:block xl:space-y-3" : "grid gap-3 text-sm"} data-inspector-answer="">
            <div className="sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"><dt className="text-xs text-muted-foreground sm:pt-0.5">You</dt><dd className="text-foreground" data-you={g.you.may ? "yes" : g.you.within ? "within" : "no"}>{youLine(g)}</dd></div>
            {/* A seat that decides only its part reads TWO labelled cases (lane WK): its part ("You") and the rest of the brokerage
                — who decides it, and whom to ask. Every other seat reads "It would go to", as before. */}
            {!g.you.may && g.you.within ? (
              <div className="sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"><dt className="text-xs text-muted-foreground sm:pt-0.5">Rest of the brokerage</dt><dd className="text-foreground" data-goes-to="within">{restOfBrokerageLine(g)}</dd></div>
            ) : (
              <div className="sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"><dt className="text-xs text-muted-foreground sm:pt-0.5">It would go to</dt><dd className="text-foreground" data-goes-to={!g.decidedBy ? undefined : g.decidedIsYou ? "you" : g.you.may ? "also-you" : undefined}>{g.decidedBy ? goesToLine(g) : "Nobody — it would be escalated, never left unowned and never sent to the owner by default"}</dd></div>
            )}
            <div className="sm:grid sm:grid-cols-[10rem_minmax(0,1fr)] sm:gap-4"><dt className="text-xs text-muted-foreground sm:pt-0.5">Where it is decided</dt><dd className="text-foreground" data-where-decided="">{whereDecidedLine(g.door, view.approvalsPageKinds, g.domain)}</dd></div>
          </dl>
          <details open={view.open ?? false} className="group" data-inspector-rule="">
            <summary className={`inline-flex min-h-touch cursor-pointer items-center rounded-md text-sm font-medium text-primary underline underline-offset-4 ${FOCUS_RING}`}>
              <span className="group-open:hidden">Show the rule, the reason and the {g.people.length === 1 ? "person" : `${g.people.length} people`}</span>
              <span className="hidden group-open:inline">Hide the rule, the reason and the people</span>
            </summary>
            <div className="mt-3 space-y-4">
          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div><dt className="text-xs text-muted-foreground">Who decides</dt><dd className="text-foreground">{g.who}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Why</dt><dd className="text-foreground">{(() => { const p = plainPickWhy(g.reason); const r = g.decidedIsYou && g.decidedBy && p.startsWith(`${g.decidedBy} — `) ? `you${p.slice(g.decidedBy.length)}` : p; return `${r.charAt(0).toUpperCase() + r.slice(1)}.` })()}</dd></div>
            <div className="sm:col-span-2"><dt className="text-xs text-muted-foreground">The AI ISA and other machines</dt><dd className="text-foreground">{g.machine}</dd></div>
          </dl>
          {g.machineGrants.length ? (
            <p className="text-sm text-foreground"><span className="font-semibold">Standing grants for the AI ISA: </span>{g.machineGrants.map((m) => `${m.inForce ? "in force" : "not in force"} until ${grantDay(m.expiresAt)} for ${grantList(m.channels.map((c) => GRANT_CHANNEL_WORDS[c] ?? "another channel"))}, to ${grantList(m.audiences.map((a) => GRANT_AUDIENCE_WORDS[a] ?? "other"))} clients`).join("; ")}.</p>
          ) : g.domain === "routine_message" ? <p className="text-sm text-muted-foreground">No standing grant for the AI ISA is on record, so it releases nothing on its own.</p> : null}
          <div>
            <h3 className="text-sm font-semibold text-foreground">The people, and why</h3>
            <InspectorPeople people={g.people} lens={g.lens} />
          </div>
          {view.protectedAct ? (
            <div>
              <h3 className="text-sm font-semibold text-foreground">To {view.protectedAct.words}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{g.protectedRule}</p>
              <InspectorPeople people={view.protectedAct.inspection.people} lens={view.protectedAct.inspection.lens} />
            </div>
          ) : null}
            </div>
          </details>
        </div>
      ) : null}
      {view.escalations ? <OpenEscalations escalations={view.escalations} /> : null}
    </section>
  )
}
