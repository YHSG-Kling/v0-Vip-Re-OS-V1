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

import { MANAGERS } from "@/lib/kernel/manager-registry"
import { EXCEPTION_CATEGORIES, type ExceptionCategoryKey, type ExceptionSeverity, type ExceptionsFirstView, type RankedException } from "@/lib/kernel/exceptions-first"
import type { AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import type { ScopeOption } from "./scope-switcher"
import { plainLabel, STATUS_LABEL } from "@/app/components/layout/plain-label"

// ─── The four role shapes (plus the platform's and the office broker's own) ──────────────────────────────────────────────

export type CommandCenterRoleShape = "platform" | "solo" | "team" | "brokerage" | "multi_office_owner" | "office_broker"

const ROLE_SHAPE: Readonly<Record<CommandCenterRoleShape, { label: string; lens: string }>> = {
  platform: { label: "Platform staff", lens: "Totals across every brokerage — never a customer's private records." },
  solo: { label: "Solo agent and assistant", lens: "Your own book: your clients, your deals and what your AI team did for you." },
  team: { label: "Team leader", lens: "Your team's board — what your agents and their AI managers need from you." },
  brokerage: { label: "Brokerage with office staff", lens: "The whole brokerage: deals, people, money and compliance in one place." },
  multi_office_owner: { label: "Multi-office owner", lens: "Every office, with an office filter — narrow the view to one office, team or agent." },
  office_broker: { label: "Office broker", lens: "The offices your recorded access covers — other offices' details stay out of this view." },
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

// Module-private (wave 159, 159C, orphan-export category C): nothing outside this panel names it, so it is not exported; the
// panel's role chip below prints through it.
function commandCenterRoleShapeLabel(shape: CommandCenterRoleShape): string {
  return ROLE_SHAPE[shape].label
}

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

const SEVERITY: Readonly<Record<ExceptionSeverity, { label: string; pill: string; edge: string }>> = {
  // Dark mode's brighter red carries near-black text (5.2:1); white on it would be 3.6:1 (scripts/wave159-k1-guard.ts §H).
  critical: { label: "Needs you now", pill: "bg-destructive text-destructive-foreground dark:text-background", edge: "border-l-destructive" },
  high: { label: "Act today", pill: "bg-warning/10 text-warning", edge: "border-l-warning" },
  medium: { label: "This week", pill: "bg-info/10 text-info", edge: "border-l-info" },
}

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
export function plainOr(text: string | null | undefined, fallback: string): string {
  const t = (text ?? "").trim()
  return t && !CODE_TOKEN.test(t) ? t : fallback
}

function managerOf(category: ExceptionCategoryKey): string {
  return MANAGERS[EXCEPTION_CATEGORIES[category].owner].label
}

function usd(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`
}

/** PURE — how long something has waited, in words ("2 days", "5 hours"); null when unknown. */
export function waitingFor(oldestAt: string | null, now: Date): string | null {
  if (!oldestAt) return null
  const t = Date.parse(oldestAt)
  if (Number.isNaN(t)) return null
  const minutes = Math.max(0, Math.floor((now.getTime() - t) / 60_000))
  if (minutes < 60) return minutes <= 1 ? "a minute" : `${minutes} minutes`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return hours === 1 ? "an hour" : `${hours} hours`
  const days = Math.floor(hours / 24)
  return days === 1 ? "a day" : `${days} days`
}

/** A ledger row's status in words, in a sentence ("3 done, 1 failed") — the shell's one status vocabulary. */
function runStatus(s: string): string {
  return plainLabel(STATUS_LABEL, s, "not recorded").toLowerCase()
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
}

export function ExceptionsFirstPanel({ view, shape, scopeLabel, scopeHeld = null, now = new Date() }: ExceptionsFirstPanelProps) {
  const role = ROLE_SHAPE[shape]
  const exceptions: RankedException[] = view?.exceptions ?? []
  const top = exceptions[0] ?? null
  const money = exceptions.filter((x) => x.exposureCents !== null)
  const moneyCents = money.reduce((s, x) => s + (x.exposureCents ?? 0), 0)
  const oldest = exceptions.map((x) => x.oldestAt).filter((x): x is string => !!x).sort()[0] ?? null
  const handled = view?.handledAutomatically.total ?? null
  const unread = view ? view.categories.filter((c) => c.status === "refused") : []
  const withheld = view ? view.categories.filter((c) => c.status === "withheld") : []
  const published = view ? view.categories.filter((c) => c.status === "published") : []
  const a = view?.activity
  const when = a?.windowSource === "default_24h" ? "in the last 24 hours" : "since your last visit"
  const headline = !view
    ? "Your priorities could not be ranked right now."
    : `${a?.status === "counted" ? `${a.total.toLocaleString("en-US")} ${a.total === 1 ? "activity" : "activities"} occurred ${when}.` : `Activity ${when} could not be counted.`} You need to care about ${exceptions.length.toLocaleString("en-US")}.${unread.length ? ` ${unread.length === 1 ? "One area" : `${unread.length} areas`} could not be read and ${unread.length === 1 ? "is" : "are"} not counted as clear.` : ""}`

  const stats: Array<{ label: string; value: string; hint: string }> = [
    { label: "Needs you", value: view ? exceptions.length.toLocaleString("en-US") : "Unknown", hint: view ? "Ranked by urgency" : "The ranking could not be built" },
    { label: "Money at risk", value: money.length ? usd(moneyCents) : "Not measured", hint: money.length ? `Across ${money.length} item${money.length === 1 ? "" : "s"} that carry a dollar figure` : "No item here carries a dollar figure" },
    { label: "Oldest waiting", value: waitingFor(oldest, now) ?? (exceptions.length ? "Unknown" : "Nothing waiting"), hint: oldest ? "Since it first needed a person" : "No waiting time recorded" },
    { label: "Handled automatically", value: handled === null ? "Unknown" : handled.toLocaleString("en-US"), hint: handled === null ? "The count is not available" : `Actions ${when}` },
  ]

  return (
    <section aria-labelledby="command-center-heading" className="space-y-5" data-role-shape={shape}>
      {/* Heading — whose view this is, and the one sentence. */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-brand-cyan">Your priorities, in context</p>
          <h1 id="command-center-heading" className="mt-1 text-2xl font-bold tracking-tight text-foreground sm:text-3xl">What needs you right now</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground" role="status">{headline}</p>
        </div>
        <p className="inline-flex min-h-touch items-center gap-2 rounded-full border border-border bg-card px-3 text-sm text-foreground shadow-panel">
          <span className="font-semibold">{commandCenterRoleShapeLabel(shape)}</span>
          <span aria-hidden="true" className="text-muted-foreground">·</span>
          <span className="text-muted-foreground">{scopeLabel}</span>
        </p>
      </div>
      <p className="text-sm text-muted-foreground">{role.lens}</p>
      {scopeHeld && (
        <p role="status" className="rounded-panel border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-warning">
          {scopeHeld} The office, team and agent filter is held until your access can be confirmed.
        </p>
      )}

      {/* Four stat cards. */}
      <ul className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="At a glance">
        {stats.map((s) => (
          <li key={s.label} className="rounded-panel border border-border bg-card p-4 shadow-panel">
            <p className="text-xs font-medium text-muted-foreground">{s.label}</p>
            <p className="mt-1 text-2xl font-bold tabular-nums text-foreground">{s.value}</p>
            <p className="mt-1 text-xs text-muted-foreground">{s.hint}</p>
          </li>
        ))}
      </ul>

      {/* Next best action — the one thing to do first. */}
      {top ? (
        <article aria-labelledby="next-best-action" className={`rounded-panel border border-border border-l-4 ${SEVERITY[top.severity].edge} bg-card p-5 shadow-panel`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-semibold text-primary">Next best action · {EXCEPTION_CATEGORIES[top.category].label}</span>
            <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${SEVERITY[top.severity].pill}`}>{SEVERITY[top.severity].label}</span>
          </div>
          <h2 id="next-best-action" className="mt-3 text-lg font-semibold text-foreground">{plainOr(top.title, EXCEPTION_CATEGORIES[top.category].label)}</h2>
          <p className="mt-1 text-sm text-foreground">{plainOr(top.why, CATEGORY_WORDS[top.category].why)}</p>
          <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-xs text-muted-foreground">Assigned manager</dt><dd className="font-medium text-foreground">{managerOf(top.category)}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Source</dt><dd className="font-medium text-foreground">{CATEGORY_WORDS[top.category].source}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Waiting</dt><dd className="font-medium text-foreground">{waitingFor(top.oldestAt, now) ?? "Not recorded"}</dd></div>
            <div><dt className="text-xs text-muted-foreground">Money at risk</dt><dd className="font-medium text-foreground">{top.exposureCents !== null ? usd(top.exposureCents) : "Not measured"}</dd></div>
          </dl>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a href={top.door.href} className="inline-flex min-h-touch items-center rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              {plainOr(top.door.label, CATEGORY_WORDS[top.category].ask)}
            </a>
            <span className="text-sm text-muted-foreground">Your part: {CATEGORY_WORDS[top.category].ask.toLowerCase()} · based on {top.evidence.count.toLocaleString("en-US")} record{top.evidence.count === 1 ? "" : "s"}</span>
          </div>
        </article>
      ) : (
        <article className="rounded-panel border border-border bg-card p-5 shadow-panel">
          <h2 className="text-lg font-semibold text-foreground">{view ? "Nothing needs you right now" : "Your priorities could not be loaded"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {view
              ? `All ${published.length} area${published.length === 1 ? "" : "s"} that could be read are clear.${unread.length || withheld.length ? " The areas listed below were not checked, so they are not counted as clear." : ""}`
              : "The ranking could not be built for this load. The approval queue and the managers' work below still show what is waiting."}
          </p>
          <a href="#approval-queue" className="mt-3 inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2">Open the approval queue</a>
        </article>
      )}

      {/* Decisions — every ranked item, with its manager, what you are asked for and its state. */}
      {exceptions.length > 0 && (
        <section aria-labelledby="decisions-heading" className="rounded-panel border border-border bg-card shadow-panel">
          <h2 id="decisions-heading" className="border-b border-border px-5 py-4 text-base font-semibold text-foreground">Decisions waiting on you</h2>
          <table className="hidden w-full text-left text-sm md:table">
            <thead className="text-xs text-muted-foreground">
              <tr>
                <th scope="col" className="px-5 py-2 font-medium">Subject</th>
                <th scope="col" className="px-3 py-2 font-medium">Manager</th>
                <th scope="col" className="px-3 py-2 font-medium">Your part</th>
                <th scope="col" className="px-3 py-2 font-medium">State</th>
                <th scope="col" className="px-5 py-2 font-medium"><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {exceptions.map((x) => (
                <tr key={x.key} className="border-t border-border align-top">
                  <td className="px-5 py-3">
                    <p className="font-medium text-foreground">{plainOr(x.title, EXCEPTION_CATEGORIES[x.category].label)}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">{plainOr(x.why, CATEGORY_WORDS[x.category].why)}</p>
                  </td>
                  <td className="px-3 py-3"><span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">{managerOf(x.category)}</span></td>
                  <td className="px-3 py-3 text-foreground">{CATEGORY_WORDS[x.category].ask}</td>
                  <td className="px-3 py-3"><span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${SEVERITY[x.severity].pill}`}>{SEVERITY[x.severity].label}</span></td>
                  <td className="px-5 py-3 text-right">
                    <a href={x.door.href} className="inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2">{plainOr(x.door.label, "Open")}<span className="sr-only">: {plainOr(x.title, EXCEPTION_CATEGORIES[x.category].label)}</span></a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <ol className="divide-y divide-border md:hidden">
            {exceptions.map((x) => (
              <li key={x.key} className="space-y-2 px-5 py-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${SEVERITY[x.severity].pill}`}>{SEVERITY[x.severity].label}</span>
                  <span className="inline-flex rounded-full bg-muted px-2.5 py-0.5 text-xs font-medium text-foreground">{managerOf(x.category)}</span>
                </div>
                <p className="font-medium text-foreground">{plainOr(x.title, EXCEPTION_CATEGORIES[x.category].label)}</p>
                <p className="text-xs text-muted-foreground">{plainOr(x.why, CATEGORY_WORDS[x.category].why)}</p>
                <a href={x.door.href} className="inline-flex min-h-touch items-center font-medium text-primary underline underline-offset-2">{CATEGORY_WORDS[x.category].ask}</a>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Areas that were not checked — never shown as clear. */}
      {(unread.length > 0 || withheld.length > 0) && (
        <ul className="space-y-1 text-sm" aria-label="Areas not checked">
          {unread.map((c) => (
            <li key={c.key} className="text-destructive"><span className="font-medium">{c.label}</span> could not be read right now, so it is not counted as clear.</li>
          ))}
          {withheld.map((c) => (
            <li key={c.key} className="text-muted-foreground"><span className="font-medium text-foreground">{c.label}</span> is not shown in this view — it covers the whole brokerage, not {shape === "team" ? "one team" : "one office"}.</li>
          ))}
        </ul>
      )}

      {/* Evidence — what the AI team and your people handled, and what was checked. */}
      {view && (
        <details className="rounded-panel border border-border bg-card p-5 shadow-panel">
          <summary className="cursor-pointer text-sm font-semibold text-foreground">
            Handled automatically — {handled === null ? "count unavailable" : `${handled.toLocaleString("en-US")} activit${handled === 1 ? "y" : "ies"}`}
          </summary>
          {view.handledAutomatically.buckets.length > 0 && (
            <ol className="mt-3 space-y-2 text-sm">
              {view.handledAutomatically.buckets.map((b) => (
                <li key={b.key} className="flex flex-wrap items-baseline justify-between gap-2 border-l-2 border-brand-cyan pl-3">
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
          <ul className="mt-3 space-y-0.5 text-xs text-muted-foreground">
            {published.map((c) => (
              <li key={c.key}>{c.label}: {c.count === 0 ? "nothing needs you" : `${c.count} above`} · checked by {MANAGERS[EXCEPTION_CATEGORIES[c.key].owner].label}</li>
            ))}
          </ul>
          <p className="mt-2 text-xs text-muted-foreground">
            Counted: every action your people and the AI managers took through the governed record for this {view.scope === "team" ? "team" : "brokerage"}, {when}.
            {a?.status === "counted" && a.blindSpots.length > 0 ? ` Not every action is counted: ${a.blindSpots.length} known gap${a.blindSpots.length === 1 ? "" : "s"} (see the standup below).` : ""}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">The managers&apos; standup is below, collapsed.</p>
        </details>
      )}
    </section>
  )
}
