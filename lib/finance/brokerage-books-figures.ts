// lib/finance/brokerage-books-figures.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE BROKERAGE BOOKS PAGE'S FIGURES, FROM ONE SOURCE (wave 159, round QZ, lane FQ5).
//
// WHAT WAS THERE. /dashboard/financials/brokerage printed four answers to one question on one screen: the KPI tiles and
// the 12-month trend read the nightly summary (brokerage_earnings / brokerage_p_l), "Production by office" and "Margin
// by Source" read generateBrokeragePnl (commission_splits — which the closings in question never wrote, so company
// dollar and payouts read $0 beside a $156,837 GCI), the action list counted ACTIVE AGENTS and called them "agents with
// pending payouts", and the "Ledger truth" card read the commission ledger. Owner-visible result: Company dollar $0
// in one card and $47,051 in the next; the banner "On Track" over a "high" action.
//
// THE SURVIVOR is the ledger — lib/kernel/economic-graph.ts loadEconomicGraph (commission_calculations +
// commission_distributions + corrections, the cost ledgers). The page loads it ONCE, after its finance gate, and every
// commission figure on the page is a fold of that one graph through the pure functions below. The nightly summary is
// not deleted (it carries the logged operating expenses, and lib/commission/reconcile-tracking.ts checks it); it is no
// longer a second source for a figure the ledger already states.
//
// PURE: no client, no clock (`now` is a parameter), integer cents in, dollars out.

import type { EconomicGraph, TransactionEconomics } from "@/lib/kernel/economic-graph"
import type { FinancialAction } from "@/app/dashboard/financials/components/os/financial-action-stack"
import type { FinancialPriority } from "@/app/dashboard/financials/components/os/financial-command-strip"
import { usd } from "@/lib/format/money"

const dollars = (cents: number) => Math.round(cents) / 100

/** "2026-12" for a date (UTC — the ledger's period key is the close_date's YYYY-MM). */
function monthKeyOf(now: Date): string {
  return now.toISOString().slice(0, 7)
}

/** "2026-12" → "December". */
export function monthWord(key: string): string {
  const [y, m] = key.split("-").map(Number)
  if (!y || !m) return key
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "long", timeZone: "UTC" })
}

/** "2026-12" → "Dec 26" — parsed as a calendar month, never through the viewer's time zone (which turned "2026-12" into "Nov 26"). */
export function monthTick(key: string): string {
  const [y, m] = key.split("-").map(Number)
  if (!y || !m) return key
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" })
}

export interface BooksMonth {
  period: string
  gci: number
  companyDollar: number
  agentPayouts: number
  /** Tenant-borne costs + company-books obligations on the month's closings. */
  costs: number
  closings: number
}

export interface BooksLedgerFigures {
  /** false when a ledger read was refused — every figure is then a floor (economic-graph `measured`). */
  measured: boolean
  monthKey: string
  closingsYtd: number
  gciMtd: number
  gciYtd: number
  /** The brokerage's own share (commission_distributions kind 'brokerage', net of corrections). */
  companyDollarMtd: number
  companyDollarYtd: number
  /** Agent + team-member shares. */
  agentPayoutsMtd: number
  agentPayoutsYtd: number
  /** Referral, revenue-share, royalty and fee shares. */
  otherSharesYtd: number
  /** Company dollar ÷ GCI, YTD — null with no GCI (never a 0% that reads as "kept nothing"). */
  companyDollarSharePct: number | null
  /** Agent / team shares posted but not yet paid. */
  owedToAgents: number
  /** Distinct agents (or teams) with an unpaid share. */
  agentsOwed: number
  /** Closings whose shares do not add up to the commission (conservation failures). */
  closingsNotAddingUp: number
  /** January → this month, zero-filled: a month with no closing is a measured $0, not a missing point. */
  months: BooksMonth[]
  /** Months this year that have at least one closing. */
  monthsWithClosings: number
}

type GraphSlice = Pick<EconomicGraph, "brokerage" | "byPeriod" | "transactions" | "measured">

export function brokerageBooksFigures(graph: GraphSlice, now: Date): BooksLedgerFigures {
  const monthKey = monthKeyOf(now)
  const b = graph.brokerage
  const thisMonth = graph.byPeriod.find((p) => p.key === monthKey)
  const year = monthKey.slice(0, 4)
  const lastMonth = Number(monthKey.slice(5, 7))
  const months: BooksMonth[] = []
  for (let m = 1; m <= lastMonth; m++) {
    const key = `${year}-${String(m).padStart(2, "0")}`
    const p = graph.byPeriod.find((x) => x.key === key)
    months.push({
      period: key,
      gci: dollars(p?.grossCents ?? 0),
      companyDollar: dollars(p?.brokerageShareCents ?? 0),
      agentPayouts: dollars((p?.agentShareCents ?? 0) + (p?.teamShareCents ?? 0)),
      costs: dollars((p?.tenantCostCents ?? 0) + (p?.companyObligationCents ?? 0)),
      closings: p?.transactions ?? 0,
    })
  }

  let owedCents = 0
  const owedTo = new Set<string>()
  for (const t of graph.transactions) {
    for (const s of t.shares) {
      if (s.kind !== "agent" && s.kind !== "team_member") continue
      const open = s.netCents - s.paidCents
      if (open <= 0) continue
      owedCents += open
      owedTo.add(s.agentId ? `agent:${s.agentId}` : `team:${s.teamId ?? "unknown"}`)
    }
  }

  return {
    measured: graph.measured,
    monthKey,
    closingsYtd: b.transactions,
    gciMtd: dollars(thisMonth?.grossCents ?? 0),
    gciYtd: dollars(b.grossCents),
    companyDollarMtd: dollars(thisMonth?.brokerageShareCents ?? 0),
    companyDollarYtd: dollars(b.brokerageShareCents),
    agentPayoutsMtd: dollars((thisMonth?.agentShareCents ?? 0) + (thisMonth?.teamShareCents ?? 0)),
    agentPayoutsYtd: dollars(b.agentShareCents + b.teamShareCents),
    otherSharesYtd: dollars(b.referralShareCents + b.residualShareCents + b.royaltyShareCents + b.feeShareCents),
    companyDollarSharePct: b.grossCents > 0 ? Math.round((b.brokerageShareCents / b.grossCents) * 1000) / 10 : null,
    owedToAgents: dollars(owedCents),
    agentsOwed: owedTo.size,
    closingsNotAddingUp: graph.transactions.filter((t) => !t.conservation.ok).length,
    months,
    monthsWithClosings: months.filter((m) => m.closings > 0).length,
  }
}

// ─── the action list, and the banner that FOLLOWS it ──────────────────────────

export interface BooksActionFacts {
  figures: BooksLedgerFigures
  /** More than 30% of agents have hit their cap (the cap ledger — the page computes it). */
  capExposure: { atCap: number } | null
  /** This month's operating expenses: null = none logged (never "$0 spent"). */
  expensesLoggedThisMonth: number | null
}

/**
 * The page's action list, from ledger facts only. Nothing here is a navigation link dressed as an action: an empty
 * list means nothing needs the owner, and the stack then says "All caught up".
 */
export function brokerageBooksActions(f: BooksActionFacts): FinancialAction[] {
  const { figures } = f
  const actions: FinancialAction[] = []
  if (!figures.measured) {
    actions.push({
      id: "ledger-unread", title: "Part of the commission ledger couldn't be read", priority: "high", type: "review",
      description: "The figures on this page are a floor until it can be read.", href: "#ledger-truth",
    })
  }
  if (figures.closingsNotAddingUp > 0) {
    const n = figures.closingsNotAddingUp
    actions.push({
      id: "shares-mismatch", title: "Fix closings whose shares don't add up", priority: "high", type: "commission",
      description: `${n} closing${n === 1 ? "" : "s"} where the shares don't add up to the commission`, href: "#ledger-truth",
    })
  }
  if (figures.agentsOwed > 0) {
    const n = figures.agentsOwed
    actions.push({
      id: "agents-owed", title: "Pay agents what the ledger still owes", priority: "high", type: "payout",
      description: `${n} agent${n === 1 ? "" : "s"} owed ${usd(figures.owedToAgents)}`, href: "/dashboard/financials/payouts",
      value: figures.owedToAgents,
    })
  }
  const month = monthWord(figures.monthKey)
  if (f.expensesLoggedThisMonth != null && figures.gciMtd > 0) {
    const marginPct = ((figures.companyDollarMtd - f.expensesLoggedThisMonth) / figures.gciMtd) * 100
    if (marginPct < 15) {
      actions.push({
        id: "margin-review", title: "Net margin is under 15% this month", priority: "high", type: "budget",
        description: `${marginPct.toFixed(1)}% of ${month}'s GCI is left after agent payouts and logged expenses`,
        href: "/dashboard/financials/expenses",
      })
    }
  }
  if (f.capExposure) {
    const n = f.capExposure.atCap
    actions.push({
      id: "cap-exposure", title: "Many agents have hit their cap", priority: "medium", type: "review",
      description: `${n} agent${n === 1 ? " is" : "s are"} on 100% commission until their anniversary`, href: "/dashboard/financials/payouts",
    })
  }
  if (f.expensesLoggedThisMonth == null) {
    actions.push({
      id: "log-expenses", title: `Log ${month}'s operating expenses`, priority: "medium", type: "expense",
      description: `Nothing logged for ${month} yet, so net profit can't be worked out`, href: "#log-expense", ctaLabel: "Log expenses",
    })
  }
  return actions
}

/**
 * THE BANNER FOLLOWS THE ACTION LIST. It used to run its own test and printed "Financials On Track — no urgent
 * financial items" directly above an action marked "high". Now: a high action → "1 high-priority item", linking to
 * the list; only items to review → "N items to review"; an empty list → null (the strip's "On Track").
 */
export function bannerFromActions(actions: readonly FinancialAction[], anchor = "#financial-actions"): FinancialPriority | null {
  const high = actions.filter((a) => a.priority === "urgent" || a.priority === "high")
  const lead = high[0] ?? actions[0]
  if (!lead) return null
  const n = high.length > 0 ? high.length : actions.length
  return {
    id: high.length > 0 ? "actions-high" : "actions-review",
    title: high.length > 0 ? `${n} high-priority item${n === 1 ? "" : "s"}` : `${n} item${n === 1 ? "" : "s"} to review`,
    description: `${lead.title} — ${lead.description}`,
    urgency: high.length > 0 ? "high" : "medium",
    // A banner that links straight to its ONE action (booksActionsLayout) says what the link does — "Log expenses" lands on
    // the expense form — instead of "See it" (wave 159 round QZ, lane XD). A link to the list still reads "See it/them".
    ctaLabel: n === 1 && lead.ctaLabel && lead.href === anchor ? lead.ctaLabel : n === 1 ? "See it" : "See them",
    ctaHref: anchor,
  }
}

/**
 * PURE — where the banner's "See it" lands, and whether the action list is drawn at all (wave 159 round QZ, lane TC). With ONE
 * action the banner already says it whole ("1 item to review — Log December's operating expenses — …"), so a list holding that
 * same one action printed it twice; the banner now links straight to the action (the expense form for the expense action).
 * With two or more, the banner names the lead one and links to the list, which is drawn. With none, neither.
 */
export function booksActionsLayout(actions: readonly FinancialAction[]): { anchor: string; showList: boolean } {
  if (actions.length === 1 && actions[0].href) return { anchor: actions[0].href, showList: false }
  return { anchor: "#financial-actions", showList: actions.length > 1 }
}

// ─── production by office, from the same ledger ──────────────────────────────

export interface LedgerOfficeRow {
  /** `locations.id`, or null for the named bucket with no office at all. */
  locationId: string | null
  name: string
  closings: number
  agentCount: number
  gci: number
  companyDollar: number
  agentPayouts: number
  /** Closings placed by the producing agent's CURRENT office because no office was recorded when they closed. */
  placedByCurrentOffice: number
}

/**
 * Production by office from the ledger. The office of a closing is the one STAMPED on its commission split at close
 * (owner ruling, m427: "the closed commission needs to stay on the office that closed the deal" — a transfer never
 * moves recorded history). A closing with NO stamp — the split row was never written, or was written unstamped — is
 * placed by the producing agent's current office (lib/kernel/resolve-user-office.ts pickUserOffice, the one
 * precedence rule) and COUNTED as placed that way, so the screen can say so; it lands in "No office assigned" only
 * when the agent has no office either. Empty for a brokerage with no offices (same rule as generateBrokeragePnl).
 */
export function ledgerProductionByOffice(input: {
  transactions: ReadonlyArray<Pick<TransactionEconomics, "transactionId" | "agentId" | "grossCents" | "byKind">>
  /** `${transactionId}|${agentId}` → commission_splits.location_id (present only where a split row exists). */
  stampedOffice: ReadonlyMap<string, string | null>
  /** agents.id → the agent's current office (pickUserOffice). */
  currentOffice: ReadonlyMap<string, string | null>
  /** locations.id → name. */
  officeNames: ReadonlyMap<string, string>
}): LedgerOfficeRow[] {
  if (input.officeNames.size === 0) return []
  const acc = new Map<string | null, LedgerOfficeRow & { agents: Set<string> }>()
  for (const t of input.transactions) {
    const stamp = t.agentId ? input.stampedOffice.get(`${t.transactionId}|${t.agentId}`) ?? null : null
    let loc: string | null = stamp && input.officeNames.has(stamp) ? stamp : null
    let placed = false
    if (!loc && t.agentId) {
      const cur = input.currentOffice.get(t.agentId) ?? null
      if (cur && input.officeNames.has(cur)) { loc = cur; placed = true }
    }
    let row = acc.get(loc)
    if (!row) {
      row = { locationId: loc, name: loc ? input.officeNames.get(loc)! : "No office assigned", closings: 0, agentCount: 0, gci: 0, companyDollar: 0, agentPayouts: 0, placedByCurrentOffice: 0, agents: new Set() }
      acc.set(loc, row)
    }
    row.closings++
    row.gci += t.grossCents
    row.companyDollar += t.byKind.brokerage
    row.agentPayouts += t.byKind.agent + t.byKind.team_member
    if (placed) row.placedByCurrentOffice++
    if (t.agentId) row.agents.add(t.agentId)
  }
  return Array.from(acc.values())
    .map(({ agents, ...r }) => ({ ...r, agentCount: agents.size, gci: dollars(r.gci), companyDollar: dollars(r.companyDollar), agentPayouts: dollars(r.agentPayouts) }))
    .sort((a, b) => b.gci - a.gci)
}

/**
 * THE OFFICE TABLE'S TOTAL ROW, from the same cents as its rows (wave 159 round QZ, lane XD). Each row is the ledger's integer
 * cents converted once (`dollars` above), and the rows partition the ledger's closings — every closing lands in exactly one
 * row, "No office assigned" included — so these sums ARE the company's year-to-date figures (graph.brokerage, the KPI
 * tiles' source) to the cent. The table printed each row rounded to whole dollars on its own ($29,101 + $17,951 = $47,052
 * against the tile's $47,051 — the true total is $47,051.10); it now prints cents and this row, so the column adds up.
 * Summed in integer cents, never in floating dollars.
 */
export function ledgerOfficeTotals(rows: readonly LedgerOfficeRow[]): { closings: number; gci: number; companyDollar: number; agentPayouts: number } {
  const cents = (d: number) => Math.round(d * 100)
  const t = rows.reduce((s, r) => ({
    closings: s.closings + r.closings,
    gci: s.gci + cents(r.gci),
    companyDollar: s.companyDollar + cents(r.companyDollar),
    agentPayouts: s.agentPayouts + cents(r.agentPayouts),
  }), { closings: 0, gci: 0, companyDollar: 0, agentPayouts: 0 })
  return { closings: t.closings, gci: dollars(t.gci), companyDollar: dollars(t.companyDollar), agentPayouts: dollars(t.agentPayouts) }
}

// ─── the forecast: closed (ledger) + projected (weighted pipeline) ────────────

export interface ForecastMonth { forecast_month: string; projected_revenue: number; actual_revenue: number }

/**
 * Six months from this one. "Closed" is the ledger's GCI for the month (only this month can have any); "Projected" is
 * the probability-weighted pipeline expected to close in it (lib/kernel/commission-forecaster.ts toPipeline — the
 * forecaster's own weighting). A deal with no expected close date, or one already past, is counted apart, never
 * guessed into a month.
 */
export function sixMonthForecast(input: {
  figures: Pick<BooksLedgerFigures, "monthKey" | "gciMtd">
  pipeline: ReadonlyArray<{ estimatedCommission: number; winProbability: number; expectedCloseDate: string | null }>
}): { months: ForecastMonth[]; monthsWithValue: number; undatedDeals: number; undatedWeighted: number; weightedTotal: number } {
  const [y, m] = input.figures.monthKey.split("-").map(Number)
  const keys: string[] = []
  for (let i = 0; i < 6; i++) {
    const d = new Date(Date.UTC(y, m - 1 + i, 1))
    keys.push(d.toISOString().slice(0, 7))
  }
  const projected = new Map<string, number>(keys.map((k) => [k, 0]))
  let undatedDeals = 0, undatedWeighted = 0, weightedTotal = 0
  for (const d of input.pipeline) {
    const w = Math.max(0, d.estimatedCommission) * d.winProbability
    weightedTotal += w
    const key = d.expectedCloseDate ? d.expectedCloseDate.slice(0, 7) : null
    if (key && projected.has(key)) projected.set(key, projected.get(key)! + w)
    else { undatedDeals++; undatedWeighted += w }
  }
  const months = keys.map((k, i) => ({
    forecast_month: k,
    projected_revenue: Math.round(projected.get(k) ?? 0),
    actual_revenue: i === 0 ? input.figures.gciMtd : 0,
  }))
  return {
    months,
    monthsWithValue: months.filter((x) => x.projected_revenue > 0 || x.actual_revenue > 0).length,
    undatedDeals, undatedWeighted: Math.round(undatedWeighted), weightedTotal: Math.round(weightedTotal),
  }
}

/**
 * Month-over-month change in what is left of GCI after payouts and ledger costs, in points — from the last two months
 * that have closings. Undefined with fewer than two (the badge hides; never a fabricated 0).
 */
export function marginTrendPoints(months: readonly BooksMonth[]): number | undefined {
  const withGci = months.filter((m) => m.gci > 0).map((m) => ((m.companyDollar - m.costs) / m.gci) * 100)
  if (withGci.length < 2) return undefined
  return withGci[withGci.length - 1] - withGci[withGci.length - 2]
}

/**
 * PURE — marginTrendPoints said in words (wave 159 round QZ, lane TC). The Margin Breakdown drew it as a bare "+0.0%" chip that
 * named neither its unit (it is percentage POINTS) nor what it compared against. Null with no trend (the line hides).
 */
export function marginTrendSentence(points: number | undefined): string | null {
  if (points === undefined || !Number.isFinite(points)) return null
  const p = Math.round(points * 10) / 10
  if (p === 0) return "Margin unchanged from the previous month with closings."
  return `Margin ${p > 0 ? "up" : "down"} ${Math.abs(p).toFixed(1)} points from the previous month with closings.`
}

/**
 * PURE — the Margin Breakdown's last line names what it subtracted and what it did NOT (lane TC). The panel subtracts agent
 * payouts, other shares and the ledger's costs — never the month-by-month operating expenses (those are the P&L card's) — and
 * "Left after payouts and costs" read as net profit on a screen whose P&L said net profit cannot be worked out yet.
 */
export function marginLeftLabel(d: { otherShares: boolean; ledgerCosts: boolean }): string {
  const parts = ["agent payouts", ...(d.otherShares ? ["referral and fee shares"] : []), ...(d.ledgerCosts ? ["ledger costs"] : [])]
  const said = parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`
  return `Left after ${said}, before operating expenses`
}

/**
 * PURE — the Agent Caps card with NO cap on file says so in one line (wave 159 round QZ, lane TC): it drew "$0 of $0 potential"
 * and a 0% bar, a measurement of nothing. Null when any agent has a cap, when there are no agents, or when the cap records were
 * REFUSED (a refused read is not "nobody has a cap" — the card says the records couldn't be read).
 */
export function noCapsSetLine(c: { belowCap: number; atCap: number; totalAgents: number; capLedgerUnavailable: boolean }): string | null {
  if (c.capLedgerUnavailable || c.totalAgents <= 0 || c.belowCap + c.atCap > 0) return null
  return `No caps set for your ${c.totalAgents} agent${c.totalAgents === 1 ? "" : "s"} — the brokerage keeps its full split on every closing all year.`
}

/** An expense cell: none logged → "Not logged"; a logged zero → "$0"; a cost → "-$X". Never "-—" or "-$0". */
export function expenseCell(v: number | null | undefined): { text: string; logged: boolean; negative: boolean } {
  if (v == null) return { text: "Not logged", logged: false, negative: false }
  if (Number(v) === 0) return { text: "$0", logged: true, negative: false }
  return { text: `-${usd(Math.abs(Number(v)))}`, logged: true, negative: true }
}
