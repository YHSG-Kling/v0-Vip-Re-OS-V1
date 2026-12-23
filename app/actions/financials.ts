"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { isBrokerageFinanceAdmin } from "@/lib/auth/resolve-user-role"
import { uploadBufferToBucket } from "@/lib/storage/buckets"
// THE EXPENSE CSV LIVES THERE, NOT HERE. This file is "use server": every export
// in it is a public HTTP endpoint and must be async (CLAUDE.md §4), so the pure
// builder cannot live alongside the action. Keeping it in one importable module
// is also what lets scripts/expense-export-scope-simulator.ts run the REAL
// builder and PROVE the owner's "no credentials in csv" ruling holds.
import { buildExpenseCsv, type ExpenseCsvInput } from "@/lib/finance/expense-csv"
import { reversalVerdict, reversalMarker } from "@/lib/documents/receipt-rules"
import type { ReceiptActor } from "@/lib/documents/receipt-intake"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { KernelEvent } from "@/lib/kernel/events"
import { generateTextRouted } from "@/lib/ai/models"
import { revalidatePath } from "next/cache"

// BROKERAGE-WIDE MONEY. Owner ruling (m472): admin surfaces admit team_lead,
// the brokerage's books do not. This file reads and writes agent_commissions,
// commission_splits, brokerage_p_l and business_expenses — all FINANCE tables
// under public.is_brokerage_finance_admin(), which excludes team_lead. The gate
// is the ONE shared roster, not a local literal, so the app and RLS cannot
// answer differently. Several paths below use the SERVICE client, which bypasses
// RLS, so this predicate is the only gate they have.
//
// The two roles the old local literal carried and this set does not are PROVEN
// dead, not dropped: MEASURED live, ZERO users rows hold user_type 'superadmin'
// (the platform's one superadmin is user_type='admin' WITH
// platform_role='superadmin', already admitted through 'admin'), and
// 'super_admin' is not a storable user_type at all — users_user_type_check
// admits fourteen values and that is not one of them, and it is VALIDATED, so
// no row was grandfathered either. Removing them changes no behaviour.
const isFinanceAdmin = (userType: string) => isBrokerageFinanceAdmin({ user_type: userType })

// WAVE 159 (lane 159F1, finding R2A-09 — owner Q33: "owners tenant wide, brokers per location"; the tenant books are the owner of
// record's / the tenant finance tier's, an office broker gets the office-filtered view). The roster above is WHO keeps books, not
// WHOSE: an office broker exported another office's agent's commissions and expenses and read the tenant's P&L. Two answers, both
// from the ONE rule (lib/auth/agent-work-oversight.ts), asked AFTER the roster and the tenant check and BEFORE any money read or
// model call. Fail closed: a read that cannot run is "no". Module-private ("use server": every export is an endpoint).
/** Another agent's books: that agent inside the seat's reach (their office for an office broker; the tenant for the owner). */
async function agentBooksInReach(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string; brokerageId: string | null; userType: string }, agentId: string): Promise<boolean> {
  if (!ctx.brokerageId) return false
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const r = await assertOverseesAgentWork(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId }, "agent's books")
  return r.ok
}
/** Lane AU follow-up (wave 159 Dec 23 — architectural law 4): an export is not an approval, but a MACHINE never pulls the tenant's
 *  books. The seat type alone admitted a machine row typed as a broker; the session's OWN row is asked the ONE machine rule.
 *  TOMBSTONE (wave 159 Dec 23 round B, lane MN2 — review A, P2-2): this was an inline COPY of that rule, and it carried the same
 *  defect — a naming by ANY tenant (brokerages.ai_isa_system_user_id) made the seat a machine, so another tenant's admin could
 *  shut this tenant's broker out of their own books. Survivor: machineDeciderRefusal (lib/kernel/approval-authority.ts:274),
 *  which honours a naming only from the seat's own brokerage. A read that cannot run refuses there (fail closed). True = refuse. */
async function machineSeatRefused(svc: ReturnType<typeof createServiceClient>, userId: string): Promise<boolean> {
  const { machineDeciderRefusal } = await import("@/lib/kernel/approval-authority")
  const refusal = await machineDeciderRefusal(svc as never, userId)
  if (refusal) console.error("[financials export] refused:", refusal)
  return refusal !== null
}
/** The WHOLE brokerage's books (its P&L): a tenant-wide books seat only — the office-billing rule asked of the tenant account. */
async function tenantBooksInReach(svc: ReturnType<typeof createServiceClient>, ctx: { userId: string; brokerageId: string | null; userType: string }): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!ctx.brokerageId) return { ok: false, error: "Unauthorized" }
  const { assertOfficeBillingReach } = await import("@/lib/auth/agent-work-oversight")
  const r = await assertOfficeBillingReach(svc as never, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { locationId: null, act: "read" })
  return r.ok ? { ok: true } : { ok: false, error: "The brokerage's P&L is opened by the tenant owner or finance — an office broker reads their own office's books." }
}

// ─── AI FORECAST ─────────────────────────────────────────────────────────────

export async function generateAIForecast(params: {
  agentId?: string // another agent's forecast: only inside the seat's reach (lane 159F1)
  brokerageId?: string // ignored — derived from session
  /** IGNORED (lane 159F1, R2A-09): the year-to-date figures, the pipeline and the month are read HERE, never taken from the request. */
  ytdGCI?: number
  ytdTransactionCount?: number
  pipelineValue?: number
  monthsElapsed?: number
}) {
  // AUTH GATE — was burning paid AI tokens on whatever agentId the caller
  // supplied, exposing per-agent financial signals.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  const brokerageId: string = ctx.brokerageId
  const svc = createServiceClient()

  // Force agentId to caller's own agent unless the target is inside the seat's reach. Decided BEFORE the ledger row, any money
  // read or the model call (lane 159F1, R2A-09: the finance roster and the tenant admitted an office broker to every office).
  const targetAgentId: string | null = params?.agentId ?? ctx.agentId ?? null
  if (!targetAgentId) return { success: false, error: "No agent context" }

  if (targetAgentId !== ctx.agentId) {
    const { data: targetAgent, error: targetError } = await svc
      .from("agents").select("brokerage_id").eq("id", targetAgentId).maybeSingle()
    if (targetError || !targetAgent || targetAgent.brokerage_id !== brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (!isFinanceAdmin(ctx.userType)) {
      return { success: false, error: "Forbidden: admin only" }
    }
    if (!(await agentBooksInReach(svc, ctx, targetAgentId))) {
      return { success: false, error: "Forbidden" }
    }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {

  const supabase = await createClient()

  // THE FIGURES THE MODEL NARRATES ARE THE SERVER'S (lane 159F1, R2A-09). The prompt took the caller's ytdGCI, deal count, pipeline
  // and month — a forged number became a "forecast" a broker acts on. Read here, tenant-pinned, every error read (a refused read
  // refuses the forecast — never a projection built on zero): agent_earnings' ytd row (the P&L's own source) and the agent's OPEN
  // deals' estimated commission (the pipeline the earnings page sums), and the month from the server's clock.
  const { TRANSACTION_STATUSES_OPEN } = await import("@/lib/transactions/transaction-status")
  const [ytdRes, pipeRes] = await Promise.all([
    svc.from("agent_earnings").select("gross_commission, transaction_count").eq("agent_id", targetAgentId).eq("brokerage_id", brokerageId).eq("period_type", "ytd").order("computed_at", { ascending: false }).limit(1).maybeSingle(),
    svc.from("transactions").select("estimated_commission").eq("agent_id", targetAgentId).eq("brokerage_id", brokerageId).in("status", [...TRANSACTION_STATUSES_OPEN]),
  ])
  if (ytdRes.error || pipeRes.error) return { success: false, error: "This agent's year-to-date figures could not be read — no forecast was written." }
  const ytdRow = (ytdRes.data ?? null) as { gross_commission?: number | string | null; transaction_count?: number | null } | null
  const figures = {
    ytdGCI: Number(ytdRow?.gross_commission ?? 0) || 0,
    ytdTransactionCount: Number(ytdRow?.transaction_count ?? 0) || 0,
    pipelineValue: ((pipeRes.data ?? []) as Array<{ estimated_commission?: number | string | null }>).reduce((s, t) => s + (Number(t.estimated_commission ?? 0) || 0), 0),
    monthsElapsed: new Date().getMonth() + 1,
  }

  try {
    // Fetch last 3 years of earnings for trend analysis — agent_monthly_earnings
    // is the canonical rollup (written by the earnings-rollup cron from
    // agent_commissions); earnings_history was a writer-less twin (repointed).
    // transaction_count: the earnings-rollup cron writes it per month
    // (app/api/cron/earnings-rollup/route.ts:144) and only the YTD/MTD aggregate
    // on agent_earnings was ever read (:235 / :250 below) — so the monthly HISTORY had
    // dollars with no deal count beside them, and the forecast this feeds was
    // asked to project a year off gross alone. Merge, not delete:
    // agent_earnings.transaction_count stays the survivor for the aggregate;
    // the monthly table gains its reader.
    const { data: monthly, error: monthlyError } = await supabase
      .from("agent_monthly_earnings")
      .select("month_year, gross_total, net_total, transaction_count")
      .eq("agent_id", targetAgentId)
      .order("month_year", { ascending: false })
      .limit(36)
    // §3: supabase-js RESOLVES refusals. A refused read here used to fall
    // through as an empty history, and the prompt below then told the model
    // "No historical data available" — an outage rendered as a fact about the
    // agent, inside a forecast a broker acts on.
    if (monthlyError) {
      console.error(
        `[generateAIForecast] agent_monthly_earnings read REFUSED for agent ${targetAgentId} — the forecast below is built with NO history:`,
        monthlyError.message,
      )
    }
    const history = (monthly ?? []).map((m: any) => ({
      paid_date: m.month_year, gross_commission: m.gross_total, agent_net: m.net_total,
      // Null = the rollup did not record a count for that month. Never 0, which
      // would read as "a month with earnings and no closings".
      transaction_count: m.transaction_count ?? null,
    }))

    const avgMonthlyGCI =
      figures.monthsElapsed > 0 ? figures.ytdGCI / figures.monthsElapsed : 0
    const projectedYTD = avgMonthlyGCI * 12
    // The RANGE is computed here, deterministically, beside the linear projection (wave 144 — lane 144D Outside-lane 4:
    // "AI explains; deterministic services calculate"). The model is handed the numbers and narrates them; it is no
    // longer asked to produce a dollar range of its own.
    const range = yearEndGciRange({
      ytdGCI: figures.ytdGCI,
      monthsElapsed: figures.monthsElapsed,
      monthlyHistory: history.slice(0, 12).map((h: any) => h.gross_commission),
    })

    const historySummary =
      history && history.length > 0
        ? history
            .slice(0, 12)
            .map((h: any) =>
              `${h.paid_date}: $${(h.gross_commission || 0).toLocaleString()}` +
              // A null count prints NOTHING rather than "0 deals" — the rollup
              // not having recorded a number is not a month with no closings.
              (h.transaction_count != null ? ` (${h.transaction_count} deals)` : ""))
            .join(", ")
        : "No historical data available"

    const { text } = await generateTextRouted({
      brokerageId: ctx.brokerageId,
      userId: ctx.userId,
      agentId: ctx.agentId,
      feature: "unspecified",
      messages: [
        {
          role: "user",
          content: `You are a real estate financial advisor. Based on this agent's current YTD performance, provide a concise earnings forecast for the rest of the year.

YTD GCI: $${figures.ytdGCI.toLocaleString()}
Closed transactions: ${figures.ytdTransactionCount}
Active pipeline value: $${figures.pipelineValue.toLocaleString()}
Months elapsed: ${figures.monthsElapsed}/12
Average monthly GCI: $${Math.round(avgMonthlyGCI).toLocaleString()}
Simple linear projection to year end: $${Math.round(projectedYTD).toLocaleString()}
Computed year-end GCI range: $${range.low.toLocaleString()} – $${range.high.toLocaleString()} (${range.basis})

Historical monthly commissions (last 12): ${historySummary}

Provide a 3-4 sentence forecast covering:
1. What the computed year-end GCI range above means and why it is that wide (do NOT compute, adjust or invent any other dollar figure — use only the dollar amounts given above)
2. Key factors that will influence actual outcome
3. One actionable recommendation to maximize year-end earnings

Keep it professional, specific, and data-driven.`,
        },
      ],
    })

    return {
      success: true,
      forecast: text,
      projectedYearEnd: projectedYTD,
      avgMonthlyGCI,
      projectedRange: range,
    }
  } catch (err: any) {
    return { success: false, error: err.message ?? "Forecast generation failed" }
  }
  }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.forecast.generate", actor: { type: "user", userId: ctx.userId }, subject: { type: "agent", id: ctx.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

/**
 * PURE, module-private (a "use server" file's exports are public endpoints) — the year-end GCI range the forecast
 * narrates. Earned to date + the remaining months at two run-rates: the LOWER and the HIGHER of (a) this year's
 * average month and (b) the agent's own trailing months (the 25th / 75th percentile of up to 12 recorded months,
 * at least 3 needed). No other factor is applied and nothing is guessed: with fewer than 3 recorded months the range
 * is the linear projection alone and the basis says so. Months whose gross is not a number are skipped, never 0.
 */
function yearEndGciRange(input: { ytdGCI: number; monthsElapsed: number; monthlyHistory: unknown[] }): { low: number; high: number; basis: string } {
  const months = Math.min(12, Math.max(0, Math.floor(Number(input.monthsElapsed) || 0)))
  const ytd = Number(input.ytdGCI) || 0
  const remaining = 12 - months
  const runRate = months > 0 ? ytd / months : 0
  const recorded = input.monthlyHistory
    .map((v) => (v === null || v === undefined || v === "" ? NaN : Number(v)))
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b)
  const pct = (p: number) => {
    const i = (recorded.length - 1) * p, lo = Math.floor(i), hi = Math.ceil(i)
    return recorded[lo] + (recorded[hi] - recorded[lo]) * (i - lo)
  }
  if (recorded.length < 3) {
    const point = Math.round(ytd + remaining * runRate)
    return { low: point, high: point, basis: `this year's average month carried over the remaining ${remaining} month(s); fewer than 3 recorded months, so no history widens it` }
  }
  const p25 = pct(0.25), p75 = pct(0.75)
  return {
    low: Math.round(ytd + remaining * Math.min(runRate, p25)),
    high: Math.round(ytd + remaining * Math.max(runRate, p75)),
    basis: `earned to date plus the remaining ${remaining} month(s) at the lower / higher of this year's average month and the 25th / 75th percentile of the last ${recorded.length} recorded months`,
  }
}

// ─── GENERATE P&L REPORT (AI-WRITTEN SUMMARY) ────────────────────────────────

export async function generatePLReport(params: {
  agentId?: string
  brokerageId?: string // ignored — derived from session
  isBrokerage?: boolean
}) {
  // AUTH GATE — exposed P&L data for any agent/brokerage to any caller.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {

  const supabase = await createClient()
  const svc = createServiceClient()
  const effectiveBrokerageId = ctx.brokerageId

  // Brokerage-level P&L → a TENANT-WIDE books seat only (lane 159F1, R2A-09: an office broker read the tenant P&L).
  if (params.isBrokerage) {
    if (!isFinanceAdmin(ctx.userType)) {
      return { success: false, error: "Forbidden: admin only" }
    }
    const tenantBooks = await tenantBooksInReach(svc, ctx)
    if (!tenantBooks.ok) return { success: false, error: tenantBooks.error }
  } else if (params.agentId) {
    // Per-agent P&L → must be the same agent OR an admin whose reach holds that agent (their office; the owner the tenant)
    if (params.agentId !== ctx.agentId) {
      if (!isFinanceAdmin(ctx.userType)) {
        return { success: false, error: "Forbidden" }
      }
      const { data: targetAgent, error: targetError } = await svc
        .from("agents").select("brokerage_id").eq("id", params.agentId).maybeSingle()
      if (targetError || !targetAgent || targetAgent.brokerage_id !== effectiveBrokerageId) {
        return { success: false, error: "Forbidden" }
      }
      if (!(await agentBooksInReach(svc, ctx, params.agentId))) {
        return { success: false, error: "Forbidden" }
      }
    }
  } else {
    return { success: false, error: "agentId or isBrokerage required" }
  }

  const currentYear = new Date().getFullYear()

  try {
    let grossCommission = 0
    let agentNet = 0
    let totalExpenses = 0
    let transactionCount = 0

    if (params.isBrokerage) {
      // Brokerage P&L
      const { data: ytd } = await supabase
        .from("brokerage_earnings")
        .select("gross_commission_income, brokerage_net, agent_splits_paid")
        .eq("brokerage_id", effectiveBrokerageId)
        .eq("period_type", "annual")
        .order("computed_at", { ascending: false })
        .limit(1)
        .maybeSingle()

      const { data: pl } = await supabase
        .from("brokerage_p_l")
        .select("net_profit, profit_margin_pct, operating_expenses, tech_expenses, marketing_expenses")
        .eq("brokerage_id", effectiveBrokerageId)
        .order("computed_at", { ascending: false })
        .limit(1)
        .maybeSingle()

      grossCommission = ytd?.gross_commission_income ?? 0
      agentNet = ytd?.brokerage_net ?? 0
      totalExpenses =
        (pl?.operating_expenses ?? 0) +
        (pl?.tech_expenses ?? 0) +
        (pl?.marketing_expenses ?? 0)
    } else if (params.agentId) {
      // Agent P&L
      const { data: ytd } = await supabase
        .from("agent_earnings")
        .select("gross_commission, agent_net, total_fees, transaction_count")
        .eq("agent_id", params.agentId)
        .eq("period_type", "ytd")
        .order("computed_at", { ascending: false })
        .limit(1)
        .maybeSingle()

      const { data: expenses } = await supabase
        .from("business_expenses")
        .select("amount")
        .eq("agent_id", params.agentId)
        .gte("expense_date", `${currentYear}-01-01`)

      grossCommission = ytd?.gross_commission ?? 0
      agentNet = ytd?.agent_net ?? 0
      transactionCount = ytd?.transaction_count ?? 0
      totalExpenses = expenses?.reduce((s, e: any) => s + (e.amount ?? 0), 0) ?? 0
    }

    const netProfit = agentNet - totalExpenses
    const margin =
      grossCommission > 0 ? ((netProfit / grossCommission) * 100).toFixed(1) : "0"

    const { text } = await generateTextRouted({
      brokerageId: effectiveBrokerageId,
      userId: ctx.userId,
      agentId: ctx.agentId,
      feature: "unspecified",
      messages: [
        {
          role: "user",
          content: `You are a real estate financial analyst. Write a concise P&L report summary (4-6 sentences) for ${params.isBrokerage ? "a real estate brokerage" : "a real estate agent"}.

Financial Data (${currentYear} YTD):
- Gross Commission Income: $${grossCommission.toLocaleString()}
- Net Income (after splits/fees): $${agentNet.toLocaleString()}
- Business Expenses: $${totalExpenses.toLocaleString()}
- Net Profit: $${netProfit.toLocaleString()}
- Profit Margin: ${margin}%
${!params.isBrokerage ? `- Transactions Closed: ${transactionCount}` : ""}

Include:
1. Overall financial health assessment
2. Key performance indicators relative to industry benchmarks
3. Specific recommendations for improvement
Use professional language. Be direct and actionable.`,
        },
      ],
    })

    return {
      success: true,
      summary: text,
      metrics: {
        grossCommission,
        agentNet,
        totalExpenses,
        netProfit,
        margin: parseFloat(margin),
        transactionCount,
      },
    }
  } catch (err: any) {
    return { success: false, error: err.message ?? "Report generation failed" }
  }
  }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.pl_report.generate", actor: { type: "user", userId: ctx.userId }, subject: { type: "brokerage", id: ctx.brokerageId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ─── EXPORT COMMISSION HISTORY AS CSV ────────────────────────────────────────

export async function exportCommissionsCSV(agentId: string) {
  // AUTH GATE — was exporting any agent's commission history to any caller.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  const supabase = await createClient()
  const svc = createServiceClient()
  if (await machineSeatRefused(svc, ctx.userId)) return { success: false, error: "Forbidden" }

  // Caller may export their own commissions, or an admin/broker can export
  // for any agent within their brokerage.
  //
  // ONE refusal string for every failure — not-an-admin, no-such-agent,
  // agent-in-another-tenant. Distinct messages would make this an ID ORACLE: a
  // caller could enumerate which agent uuids exist without ever reading a row.
  let teamLead: TeamLeadCommissionRows | null = null
  if (agentId !== ctx.agentId) {
    // MERGED ONTO THE SURVIVOR (CLAUDE.md §1, 2026-08-21). This gate is the shape
    // exportExpensesCSV was rebuilt onto, but it was missing the one thing that
    // shape needs most: supabase-js RESOLVES refusals, so `const { data }` alone
    // left `targetAgent` null on a REFUSED read and the gate reported it as "no
    // such agent" — the right answer for the wrong reason, and the wrong answer
    // entirely the day this lookup is refused for an agent who does exist. The
    // error is now read and the gate FAILS CLOSED on it (§4). A malformed uuid
    // lands here too (22P02) rather than reaching the ledger read.
    // (Lane MN3: the tenant check runs for every non-self caller, before the roster question below — the same one answer.)
    const { data: targetAgent, error: targetError } = await svc
      .from("agents").select("brokerage_id").eq("id", agentId).maybeSingle()
    if (targetError) {
      console.error("[exportCommissionsCSV] agent tenant check refused:", targetError.message)
      return { success: false, error: "Forbidden" }
    }
    if (!targetAgent || targetAgent.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    if (!isFinanceAdmin(ctx.userType)) {
      // OWNER RULING 26 (2026-12-23, verbatim): "team leads can export their teams' numbers only". A seat that LEADS a team
      // (teams.team_lead_id — the fact, not the label, CLAUDE.md §4) and is not a books seat exports another agent's commissions
      // ONLY for the deals credited to a team it leads, by the payout's own team-of-record resolver (teamLeadCommissionRows,
      // below). Any other seat — an agent asking for a colleague, a lead asking for another team's agent — is refused here, with
      // the same "Forbidden", so the answer never says whether the agent exists.
      teamLead = await teamLeadCommissionRows(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId }, agentId, `${new Date().getFullYear()}-01-01`)
      if (!teamLead) {
        return { success: false, error: "Forbidden" }
      }
    } else if (!(await agentBooksInReach(svc, ctx, agentId))) {
      // WAVE 159 (lane 159F1, R2A-09 — "owners tenant wide, brokers per location"): the roster and the tenant are not a reach. An
      // office broker exported another office's agent's commissions. The ONE rule (assertOverseesAgentWork) asks the agent's office.
      return { success: false, error: "Forbidden" }
    }
  }

  const currentYear = new Date().getFullYear()

  // The team lead's export: their teams' deals only, and never the brokerage's figure on them (§5 — no brokerage net).
  if (teamLead) {
    const headers = ["Transaction ID", "Close Date", "Side", "Gross Commission", "Agent Split %", "Agent Commission", "Status", "Team ID"]
    const num = (v: unknown) => (typeof v === "number" ? v : Number(v ?? 0) || 0).toFixed(2)
    const rows = teamLead.rows.map((c) => [
      c.transaction_id ?? "", c.close_date ?? "", c.side ?? "", num(c.gross_commission), num(c.agent_split_percent), num(c.agent_commission), c.status ?? "", c.team_id,
    ])
    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n")
    const left = [
      teamLead.held ? `${teamLead.held} deal${teamLead.held === 1 ? "" : "s"} left out: the team of record is held (unsettled) — a finance admin settles it at the team-membership dates first` : "",
      teamLead.noDeal ? `${teamLead.noDeal} commission record${teamLead.noDeal === 1 ? "" : "s"} left out: no deal of this brokerage to credit to a team` : "",
    ].filter(Boolean)
    return {
      success: true,
      csv,
      filename: `team-commissions-${currentYear}.csv`,
      rowCount: rows.length,
      scope: "team" as const,
      omitted: { held: teamLead.held, noDeal: teamLead.noDeal },
      note: `Only the deals credited to a team you lead are included.${left.length ? ` ${left.join("; ")}.` : ""}`,
    }
  }

  try {
    // Use agent_commissions which has all needed columns
    const { data: commissions, error } = await supabase
      .from("agent_commissions")
      .select(
        "id, close_date, gross_commission, agent_split_percent, agent_commission, brokerage_commission, side, status, transaction_id"
      )
      .eq("agent_id", agentId)
      .eq("brokerage_id", ctx.brokerageId)
      .gte("close_date", `${currentYear}-01-01`)
      .order("close_date", { ascending: false })

    if (error) throw error

    // Build CSV
    const headers = [
      "Transaction ID",
      "Close Date",
      "Side",
      "Gross Commission",
      "Agent Split %",
      "Agent Commission",
      "Brokerage Commission",
      "Status",
    ]

    const rows = (commissions ?? []).map((c: any) => [
      c.transaction_id ?? "",
      c.close_date ?? "",
      c.side ?? "",
      (c.gross_commission ?? 0).toFixed(2),
      (c.agent_split_percent ?? 0).toFixed(2),
      (c.agent_commission ?? 0).toFixed(2),
      (c.brokerage_commission ?? 0).toFixed(2),
      c.status ?? "",
    ])

    const csv = [headers, ...rows]
      .map((row) => row.map((cell) => `"${String(cell).replace(/"/g, '""')}"`).join(","))
      .join("\n")

    return {
      success: true,
      csv,
      filename: `commissions-${currentYear}.csv`,
      rowCount: rows.length,
    }
  } catch (err: any) {
    return { success: false, error: err.message ?? "Export failed" }
  }
}

/** The team lead's half of exportCommissionsCSV (owner ruling 26). Module-private: a "use server" file's exports are endpoints. */
type TeamLeadCommissionRows = {
  rows: Array<{ transaction_id: string; close_date?: string | null; side?: string | null; gross_commission?: number | null; agent_split_percent?: number | null; agent_commission?: number | null; status?: string | null; team_id: string }>
  held: number
  noDeal: number
}
/**
 * THE DEALS A TEAM LEAD MAY EXPORT (wave 159 Dec 23, lane MN3 — owner ruling 26). Asked only AFTER the session's tenant holds the
 * agent. The teams the session leads come from the ONE led-team roster (lib/auth/lead-visibility.ts readLedTeamRoster:
 * teams.team_lead_id = the session user, this tenant, not deleted). Each commission row's deal is credited by the payout's own
 * resolver — lib/commission/agreement-terms.ts resolveTeamOfRecord on agreementAsOf(deal), exactly as
 * lib/commission/settlement-ledger.ts loadSettlementGraph routes the agent's line — never by the agent's team today: an agent who
 * moved from team A to team B shows team B's lead only the B deals. A HELD deal is left out and counted; a deal credited to
 * another team, or to none, is left out and NOT counted (that is another team's number). Null = refuse: no team led, an agent
 * neither on a led team now nor credited to one on any deal, or any read refused (fail closed).
 */
async function teamLeadCommissionRows(
  svc: ReturnType<typeof createServiceClient>,
  ctx: { userId: string; brokerageId: string },
  agentId: string,
  since: string,
): Promise<TeamLeadCommissionRows | null> {
  const { readLedTeamRoster } = await import("@/lib/auth/lead-visibility")
  const roster = await readLedTeamRoster(svc as never, ctx.userId, ctx.brokerageId)
  if (!roster.ok) { console.error("[exportCommissionsCSV] led-team roster refused:", roster.reason); return null }
  if (roster.teamIds.length === 0) return null
  const led = new Set(roster.teamIds)
  const { data, error } = await svc.from("agent_commissions")
    .select("id, close_date, gross_commission, agent_split_percent, agent_commission, side, status, transaction_id")
    .eq("agent_id", agentId).eq("brokerage_id", ctx.brokerageId).gte("close_date", since).order("close_date", { ascending: false })
  if (error) { console.error("[exportCommissionsCSV] team lead's commission read refused:", error.message); return null }
  const all = (data ?? []) as Array<Omit<TeamLeadCommissionRows["rows"][number], "team_id" | "transaction_id"> & { transaction_id?: string | null }>
  const dealIds = [...new Set(all.map((r) => r.transaction_id).filter((x): x is string => typeof x === "string" && x.length > 0))]
  const deals = new Map<string, { close_date?: string | null; estimated_close_date?: string | null; contract_date?: string | null }>()
  for (let i = 0; i < dealIds.length; i += 200) {
    const { data: t, error: tErr } = await svc.from("transactions").select("id, close_date, estimated_close_date, contract_date")
      .eq("brokerage_id", ctx.brokerageId).in("id", dealIds.slice(i, i + 200))
    if (tErr) { console.error("[exportCommissionsCSV] team lead's deal read refused:", tErr.message); return null }
    for (const d of (t ?? []) as Array<{ id: string; close_date?: string | null; estimated_close_date?: string | null; contract_date?: string | null }>) deals.set(d.id, d)
  }
  const { resolveTeamOfRecord, agreementAsOf } = await import("@/lib/commission/agreement-terms")
  const today = new Date().toISOString().slice(0, 10)
  const credited = new Map<string, { teamId: string | null; held: boolean }>()
  for (const id of dealIds) {
    const d = deals.get(id)
    if (!d) continue
    const tor = await resolveTeamOfRecord(svc as never, { brokerageId: ctx.brokerageId, transactionId: id, agentId }, agreementAsOf(d, today).date, null)
    credited.set(id, { teamId: tor.hold ? null : tor.teamId, held: !!tor.hold })
  }
  const rows: TeamLeadCommissionRows["rows"] = []
  let held = 0, noDeal = 0
  for (const r of all) {
    const c = r.transaction_id ? credited.get(r.transaction_id) : undefined
    if (!r.transaction_id || !c) { noDeal++; continue }
    if (c.held) { held++; continue }
    if (c.teamId && led.has(c.teamId)) rows.push({ ...r, transaction_id: r.transaction_id, team_id: c.teamId })
  }
  if (!roster.agentIds.includes(agentId) && rows.length === 0) return null
  return { rows, held, noDeal }
}

// ─── EXPORT EXPENSES AS CSV ───────────────────────────────────────────────────

// OWNER RULING (wave 15), verbatim: "user should only be able to export their own
// expenses. brokerages' admins and owner can export their brokerages' expenses."
//
// WHAT THIS USED TO BE. The only check was `auth.getUser()` — "somebody is signed
// in" — and the row scope came ENTIRELY from the `agentId` PARAMETER. This is a
// "use server" export called from CLIENT components
// (app/components/features/financial/ExportCSVButton.tsx:24,
// app/dashboard/financials/reports/reports-client.tsx:148), so that parameter
// crosses the network and is caller-controlled whatever the page passes. Any
// signed-in user could name any agent id and receive that agent's expense ledger
// — dates, categories, descriptions, amounts and receipt links — for the year.
//
// The gate below is NOT a second invention: it is the same shape as the sibling
// exportCommissionsCSV above (:268-289), on the same ONE roster. Merging onto the
// survivor rather than writing a parallel gate is the orphan doctrine (CLAUDE.md
// §1) and the one-vocabulary rule (§6): two money exports over the same brokerage
// must not be able to answer "may you?" differently.
//
// isFinanceAdmin is admin / broker / broker_owner (BROKERAGE_FINANCE_ADMIN_USER_TYPES
// = the tenant roster MINUS team_lead) — precisely "brokerages' admins and owner"
// as the owner ruled it, and precisely what public.is_brokerage_finance_admin()
// enforces in RLS. `broker_admin` rides along as an INPUT spelling only; it is not
// a storable user_type (it canonicalizes to `broker`), which is why nothing here
// compares a bare "broker_admin" string against a live row.
export async function exportExpensesCSV(agentId: string) {
  // AUTH GATE — this action had none beyond "signed in". See the header above.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }

  const supabase = await createClient()
  const svc = createServiceClient()
  if (await machineSeatRefused(svc, ctx.userId)) return { success: false, error: "Forbidden" }

  // Caller may export their OWN expenses, or a brokerage admin/owner may export
  // for any agent within their OWN brokerage.
  //
  // ONE refusal string for three different failures — not-an-admin, no-such-agent,
  // agent-in-another-tenant — deliberately. A gate that says "no such agent" for an
  // unknown id and "not in your brokerage" for a real one is an ID ORACLE: it lets
  // a caller enumerate which agent uuids exist on the platform without ever being
  // allowed to read a row.
  if (agentId !== ctx.agentId) {
    if (!isFinanceAdmin(ctx.userType)) {
      return { success: false, error: "Forbidden" }
    }
    // supabase-js RESOLVES refusals — a swallowed error here would leave
    // `targetAgent` null and read as "no such agent", so the error is read and
    // the gate FAILS CLOSED on it (CLAUDE.md §4). A malformed uuid also lands
    // here (22P02) rather than reaching the ledger read.
    const { data: targetAgent, error: targetError } = await svc
      .from("agents").select("brokerage_id").eq("id", agentId).maybeSingle()
    if (targetError) {
      console.error("[exportExpensesCSV] agent tenant check refused:", targetError.message)
      return { success: false, error: "Forbidden" }
    }
    if (!targetAgent || targetAgent.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    // WAVE 159 (lane 159F1, R2A-09): the same office reach as exportCommissionsCSV — one vocabulary for the two exports.
    if (!(await agentBooksInReach(svc, ctx, agentId))) {
      return { success: false, error: "Forbidden" }
    }
  }

  const currentYear = new Date().getFullYear()

  try {
    // TENANT PINNED ON THE QUERY, exactly as the commissions sibling pins it at
    // :301 and as getAgentExpenses pins it at app/actions/agents.ts:829. The gate
    // above already proved the agent is in this tenant, so this is the second lock
    // rather than the first — it is what keeps the read correct if this query is
    // ever moved onto the service client, which bypasses RLS.
    //
    // ── THE ORDER TRAP, AND WHY THE PIN IS NOT WHAT DROPS ROWS ────────────────
    //
    // A tenant pin added BEFORE the backfill in supabase/migrations/m516-*.sql is
    // applied looks like it would silently cut a user's own NULL-tenant expenses
    // out of their own export. MEASURED, live 2026-08-21, it does not — for two
    // separate reasons, and both were checked rather than assumed:
    //
    //   1. business_expenses is EMPTY: null_tenant = 0, total = 0. Both numbers
    //      published together, because a bare "0 NULLs" would read as "already
    //      fixed" when it actually says "nothing has been written here yet".
    //   2. Even on a non-empty table the pin removes nothing this client could
    //      otherwise see. Policy `business_expenses_tenant`, read live, is
    //        USING (can_read_tenant_financials()
    //               OR (has_brokerage_access(brokerage_id)
    //                   AND can_read_agent_books(agent_id)))
    //      and public.has_brokerage_access(target) is
    //        is_platform_admin() OR (target IS NOT NULL AND target = current_user_brokerage_id())
    //      so for any non-platform caller has_brokerage_access(NULL) is FALSE and a
    //      NULL-tenant row is ALREADY invisible on this RLS client. The pin is
    //      redundant with RLS here, not narrower than it.
    //
    // So the rows are dropped by the NULL itself, not by this pin — the failure
    // mode is INVISIBILITY, not exposure.
    //
    // UPDATED 2026-08-22. The writer this paragraph used to name —
    // app/api/financial/expenses/route.ts, which inserted `{ ...request.json() }`
    // on the service client and so took brokerage_id from the request BODY — no
    // longer exists in that shape. (It was first fixed to derive agent+tenant
    // from the session with a five-column allowlist, then DELETED outright —
    // lane N3a 2026-09-01 — as a strict subset of logScopedExpense in this
    // file; tombstone in scripts/opposite-missing-census.ts.) And m516 IS
    // applied live: `business_expenses.brokerage_id` is NOT NULL (verified
    // 2026-08-22 against hrvaqgvukzxfskkcrwbt via information_schema.columns),
    // with trigger business_expenses_derive_tenant_trg standing behind it.
    //
    // The probe below is therefore a PERMANENT ZERO now, not a live count. It is
    // kept rather than deleted because a zero it reports is evidence the column
    // stayed closed, and because a refused probe must still be distinguishable
    // from a genuine zero — see the error handling.
    const { data: expenses, error } = await supabase
      .from("business_expenses")
      .select("id, expense_date, category, description, amount, receipt_url")
      .eq("agent_id", agentId)
      .eq("brokerage_id", ctx.brokerageId)
      .gte("expense_date", `${currentYear}-01-01`)
      .order("expense_date", { ascending: false })

    if (error) throw error

    // DENOMINATOR FOR THE EXPORT (CLAUDE.md §2 — publish the blind spot beside the
    // number). Counts this agent's rows for the same year that carry NO tenant and
    // are therefore absent from the CSV above. Runs on the service client because
    // that is the only client that can SEE them — RLS hides them from everyone but
    // platform staff, which is precisely the bug being reported.
    //
    // supabase-js RESOLVES refusals, so `{ count, error }` is destructured and the
    // error read. A failed probe must NOT fail the export — the CSV is already
    // correct — but it must not silently report zero either, so the count comes
    // back null and the caller is told the blind spot could not be measured.
    let untenantedRowCount: number | null = 0
    const { count: nullTenantCount, error: probeError } = await svc
      .from("business_expenses")
      .select("id", { count: "exact", head: true })
      .eq("agent_id", agentId)
      .is("brokerage_id", null)
      .gte("expense_date", `${currentYear}-01-01`)

    if (probeError) {
      console.error("[exportExpensesCSV] untenanted-row probe failed:", probeError.message)
      untenantedRowCount = null
    } else {
      untenantedRowCount = nullTenantCount ?? 0
      if (untenantedRowCount > 0) {
        console.warn(
          `[exportExpensesCSV] ${untenantedRowCount} expense row(s) for agent ${agentId} have a NULL brokerage_id and are OMITTED from this export. This should be IMPOSSIBLE: business_expenses.brokerage_id is NOT NULL since m516 (verified live 2026-08-22). A non-zero count here means the constraint was dropped or the rows predate it — investigate before trusting any expense total.`,
        )
      }
    }

    // NO CREDENTIAL LEAVES IN THIS FILE.
    //
    // OWNER RULING (finding #294), verbatim: "294 no credentials should be listed
    // in csv." What it resolves: this export used to emit `receipt_url` as its
    // fifth column, and `receipt_url` is a SIGNED URL into the PRIVATE `receipts`
    // bucket — minted by attachExpenseReceipt below with `bucket: "receipts"`,
    // `public: false`, `signedTtlSeconds: 60 * 60 * 24 * 365`. Anyone holding that
    // string fetches the receipt for a YEAR with no session and no gate, so the
    // exported CSV did not reference the credential, it WAS the credential — and
    // it outlived the export the moment the file was mailed to a bookkeeper.
    //
    // WHAT A READER SHOULD USE INSTEAD: the `Receipt` column says whether a receipt
    // exists ("on file" / "missing" — the deduction-readiness fact, which the URL
    // was only carrying by accident), and `Expense ID` is the locator: open that
    // expense in the app, signed in, and follow the receipt from there, where this
    // gate still applies. A uuid authorizes nothing on its own; RLS decides.
    //
    // DO NOT ADD THE URL BACK, and do not add a short-lived one "just for the
    // export" — the owner ruled on PRESENCE, not on TTL. The columns, the
    // vocabulary and the reasoning for rejecting the storage-path and deep-link
    // alternatives all live in lib/finance/expense-csv.ts, which is also what the
    // simulator runs to prove the credential is gone.
    const exported = (expenses ?? []) as ExpenseCsvInput[]
    const csv = buildExpenseCsv(exported)

    return {
      success: true,
      csv,
      filename: `expenses-${currentYear}.csv`,
      rowCount: exported.length,
      // The blind spot, carried back beside the number. 0 = nothing omitted;
      // >0 = that many of this agent's rows are untenanted and missing from the
      // CSV; null = the probe itself could not run, so the omission is UNKNOWN
      // rather than zero. Both current callers
      // (app/components/features/financial/ExportCSVButton.tsx,
      // app/dashboard/financials/reports/reports-client.tsx) read only
      // success/csv/filename/error, so this is additive and breaks neither.
      untenantedRowCount,
    }
  } catch (err: any) {
    return { success: false, error: err.message ?? "Export failed" }
  }
}

// ─── DELETE EXPENSE ───────────────────────────────────────────────────────────

export async function deleteExpense(expenseId: string) {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Unauthorized" }

  // business_expenses.agent_id references agents.id (not auth.users.id).
  // Resolve the caller's agent.id before scoping the delete, otherwise the
  // .eq filter silently matches nothing and the delete is a no-op.
  const { data: agentRow } = await supabase
    .from("agents")
    .select("id, brokerage_id")
    .eq("user_id", user.id)
    .maybeSingle()
  if (!agentRow?.id) return { success: false, error: "No agent profile" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {

  // WAVE 153 (lane 153A) — PAID / CLOSED ROWS ARE IMMUTABLE. Once an expense has a money trail (it IS a refund, it HAS
  // a refund, it was posted from an approved receipt, or offices carry a share of it) a delete would silently rewrite
  // the books; the correction is a reversal on the same books (logScopedExpense reversalOfExpenseId). Both reads are
  // the caller's own RLS client and their errors are READ — a refused read refuses the delete (fail closed).
  const { data: target, error: targetErr } = await supabase
    .from("business_expenses")
    .select("id, description, receipt_url")
    .eq("id", expenseId)
    .eq("agent_id", agentRow.id)
    .maybeSingle()
  if (targetErr) return { success: false, error: "This expense could not be checked right now, so nothing was deleted." }
  if (!target) return { success: false, error: "Expense not found or not yours to delete" }
  const { expenseDeleteVerdict, reversalSearchPattern } = await import("@/lib/finance/expense-rollup")
  const { count: reversalCount, error: revErr } = await supabase
    .from("business_expenses")
    .select("id", { count: "exact", head: true })
    .eq("agent_id", agentRow.id)
    .ilike("description", reversalSearchPattern(expenseId))
  if (revErr) return { success: false, error: "This expense could not be checked right now, so nothing was deleted." }
  // An agent's own book never carries an allocation (only main-office rows can be split — m900's trigger).
  const closed = expenseDeleteVerdict({
    description: (target as { description: string | null }).description,
    receiptUrl: (target as { receipt_url: string | null }).receipt_url,
    reversalCount: reversalCount ?? 0,
    activeAllocationCount: 0,
  })
  if (!closed.ok) return { success: false, error: closed.message }

  const { data: deleted, error } = await supabase
    .from("business_expenses")
    .delete()
    .eq("id", expenseId)
    .eq("agent_id", agentRow.id)
    .select("id")

  if (error) return { success: false, error: error.message }
  if (!deleted || deleted.length === 0) {
    return { success: false, error: "Expense not found or not yours to delete" }
  }

  revalidatePath("/dashboard/financials/expenses")
  revalidatePath("/dashboard/financials/agent")
  return { success: true }
  }; return (await ledgerSessionAction({ brokerageId: agentRow.brokerage_id, action: "finance.expense.delete", actor: { type: "user", userId: user.id }, subject: { type: "business_expense", id: expenseId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ─── ATTACH A RECEIPT TO AN EXISTING EXPENSE ─────────────────────────────────
// Deduction readiness counts "missing receipts" and the panel offers an upload
// per row; there was no capability behind it, so the count could never come
// down for an expense that was logged without a receipt. This is that capability.
//
// The file lands in the PRIVATE `receipts` bucket (a receipt is tax material —
// it must not be world-readable), so receipt_url holds a signed URL. Storage
// uses the service client, which is why authorization happens FIRST: the row is
// re-read and ownership proved through the RLS-scoped client before any
// privileged write.

export async function attachExpenseReceipt(input: {
  expenseId: string
  /** base64 (no data: prefix) — the browser reads the File and encodes it. */
  base64: string
  mimeType: string
  fileName?: string
}): Promise<{ success: boolean; receiptUrl?: string; error?: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof attachExpenseReceipt> => {
  if (!input.expenseId) return { success: false, error: "expense_required" }
  if (!input.base64) return { success: false, error: "file_required" }

  const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"])
  const mimeType = (input.mimeType || "").toLowerCase()
  if (!ALLOWED.has(mimeType)) {
    return { success: false, error: "A receipt must be a JPEG, PNG, WebP, HEIC or PDF" }
  }

  let buffer: Buffer
  try {
    buffer = Buffer.from(input.base64, "base64")
  } catch {
    return { success: false, error: "The file could not be decoded" }
  }
  if (buffer.length === 0) return { success: false, error: "The file was empty" }

  // "15 MB" was a number this file invented; the receipt arrives as base64 in a
  // Server Action body, so the real ceiling is ~3.4 MB of file and the bucket's
  // own limit, whichever is smaller. `receipts` does not exist live yet, so its
  // ceiling is the one ensureBucket will stamp on it at first write — answered
  // from the same place rather than assumed to be unlimited.
  const { checkUpload } = await import("@/lib/storage/file-limits")
  const receiptGate = checkUpload({
    bucket: "receipts",
    transport: "server_action_base64",
    bytes: buffer.length,
    contentType: mimeType,
  })
  if (!receiptGate.ok) return { success: false, error: receiptGate.reason }

  // AUTHORIZE FIRST, through the caller's own RLS-scoped client.
  const supabase = await createClient()
  const { data: expense, error: readError } = await supabase
    .from("business_expenses")
    .select("id, agent_id, team_id, brokerage_id")
    .eq("id", input.expenseId)
    .maybeSingle()

  if (readError) return { success: false, error: readError.message }
  if (!expense) return { success: false, error: "That expense is not visible in your workspace" }

  // business_expenses.agent_id → agents.id. ctx.agentId is already an agents.id;
  // it is never substituted with ctx.userId.
  const ownsAsAgent = expense.agent_id != null && expense.agent_id === ctx.agentId
  const sameBrokerage = expense.brokerage_id != null && expense.brokerage_id === ctx.brokerageId
  const isAdmin = isFinanceAdmin(ctx.userType)
  if (!ownsAsAgent && !(isAdmin && sameBrokerage)) {
    return { success: false, error: "That expense is not yours to attach a receipt to" }
  }

  const ext =
    mimeType === "application/pdf" ? "pdf"
      : mimeType === "image/png" ? "png"
        : mimeType === "image/webp" ? "webp"
          : mimeType === "image/heic" ? "heic"
            : "jpg"
  const path = `${ctx.brokerageId}/${expense.id}/${Date.now()}.${ext}`

  const upload = await uploadBufferToBucket({
    bucket: "receipts",
    path,
    buffer,
    contentType: mimeType,
    public: false,
    // A receipt is referenced from the P&L export for a whole tax year, so the row keeps its REFERENCE (no signedTtlSeconds →
    // docref://) and every view goes through the session-gated door (wave 154, lane 154M). It was a one-year signed link.
  })
  if (!upload.ok) return { success: false, error: upload.error }

  const svc = createServiceClient()
  const { data: updated, error: updateError } = await svc
    .from("business_expenses")
    .update({ receipt_url: upload.url })
    .eq("id", expense.id)
    .select("id")

  if (updateError) return { success: false, error: updateError.message }
  if (!updated || updated.length === 0) {
    return { success: false, error: "The receipt uploaded but the expense row was not updated" }
  }

  revalidatePath("/dashboard/financials/expenses")
  revalidatePath("/dashboard/financials/agent")
  revalidatePath("/dashboard/financials")
  return { success: true, receiptUrl: upload.url }
  }; return (await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "finance.expense.receipt_attach", actor: { type: "user", userId: ctx.userId }, subject: { type: "business_expense", id: input.expenseId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

// TOMBSTONE (orphan doctrine §1.3 — duplicates round 7, wave 61C)
// `updateCommissionStatus` deleted. FUNCTIONALITY ALREADY LIVES ELSEWHERE:
// app/actions/financial-kernel.ts:markCommissionPaidAction →
// lib/kernel/financial.ts:markCommissionPaid — the live UI's actual "mark
// paid" path (app/components/features/financial/PayoutButton.tsx imports
// markCommissionPaidAction, not this function; nothing in the tree ever
// called this one — the wired-surface-guard orphan-action scan could not see
// that until app/actions/agents.ts's OWN duplicate `updateCommissionStatus`
// (deleted alongside this one, tombstoned there) was removed, because two
// same-named functions made both attributions ambiguous and the scan skips
// what it cannot attribute).
//
// The kernel survivor is STRICTLY MORE COMPLETE, so nothing needed merging
// onto it first: it enforces the real state graph (COMMISSION_STATUS_
// TRANSITIONS — pending→approved/disputed, approved→paid/disputed, paid
// terminal, disputed→approved/pending) against agent_commissions.status's
// live CHECK vocabulary (approved | disputed | paid | pending — verified
// against scripts/check-vocabularies.ts), where this twin allowed
// "pending"/"paid"/"deferred" — "deferred" is NOT a storable value and could
// never have landed a real transition through this path. The survivor also
// takes its actor from getFinancialActorContext() the same way this twin took
// it from getAgentContext(), so the isFinanceAdmin gate carries over exactly.

// ─── SCOPED EXPENSE ENTRY (agent / team / brokerage) ──────────────────────────
// Owner spec: every principal level logs expenses in financials. Scope semantics
// on business_expenses (l72_s10 added team_id): agent_id set = agent expense;
// team_id set = team expense; neither = brokerage-level operating expense.
// The monthly P&L rollup folds team+brokerage rows into brokerage_p_l buckets.

export type ExpenseScope = "agent" | "team" | "brokerage"

export async function logScopedExpense(input: {
  scope: ExpenseScope
  category: string
  description: string
  amount: number
  expenseDate: string // YYYY-MM-DD
  teamId?: string | null
  /**
   * AGENT SCOPE ONLY — book the cost against ANOTHER agent's ledger.
   *
   * MERGED IN WAVE 27 from app/actions/agents.ts:addAgentExpense, the second,
   * never-surfaced business_expenses writer, before that duplicate was retired
   * onto this one. It was the ONE thing it could do that this action could not.
   * Omitted or equal to the caller's own agents.id it changes nothing: the
   * expense lands on the caller's own book exactly as before.
   */
  agentId?: string | null
  receiptUrl?: string | null
  /**
   * WAVE 152 (lane 152D) — A REFUND OR CREDIT REDUCES THE EXPENSE IT REVERSES, never more. `amount` stays the positive
   * magnitude the validation below demands; the row is booked NEGATIVE, on the SAME books (agent / team / brokerage)
   * as the original, and the cumulative reversals of one expense can never exceed it (reversalVerdict,
   * lib/documents/receipt-rules.ts). Every cost reader that sums business_expenses — the P&L fold, the tax concierge,
   * the reports, the ROI cost reader — nets it with no change of its own. A refund with no recorded original is
   * REFUSED, not booked as a free-standing negative cost.
   */
  reversalOfExpenseId?: string | null
  /**
   * WAVE 153 (lane 153A) — THE OFFICE THAT OWNS A TENANT-BOOKS EXPENSE (business_expenses.location_id, m900). Owner:
   * "each location takes care of expenses but all can roll up to the main tenant." Brokerage scope: omitted = the main
   * office (a shared cost that can be split across offices with allocateSharedExpense); an office id = that office's
   * own books, admitted only by lib/finance/expense-rollup.ts authorizeBooksWrite (the C34 tenant hierarchy × the
   * books roster — an office admin cannot write another office's books). Team scope: the team's office is stamped.
   * Agent scope: refused (an agent's own book never rolls up). A reversal inherits its original's office.
   */
  locationId?: string | null
}): Promise<{ success: boolean; expenseId?: string; error?: string; message?: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Unauthorized" }
  if (!input.description?.trim()) return { success: false, error: "description_required" }
  const amount = Number(input.amount)
  if (!Number.isFinite(amount) || amount <= 0) return { success: false, error: "amount_invalid" }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.expenseDate ?? "")) return { success: false, error: "date_invalid" }

  const svc = createServiceClient()
  const row: Record<string, unknown> = {
    brokerage_id: ctx.brokerageId,
    category: input.category?.trim() || "other",
    description: input.description.trim(),
    amount,
    expense_date: input.expenseDate,
    receipt_url: input.receiptUrl?.trim() || null,
  }

  if (input.scope === "agent") {
    // business_expenses.agent_id FKs agents(id) — pass-11 identity rule.
    // The ACTOR comes from the SESSION (§4); `input.agentId` is only ever
    // honoured after the two gates below, and never becomes the tenant.
    let agentId = ctx.agentId
    if (input.agentId && input.agentId !== ctx.agentId) {
      // BROKERAGE-WIDE MONEY (m472). business_expenses is a FINANCE table under
      // public.is_brokerage_finance_admin(), and this branch is "book a cost
      // against SOMEONE ELSE'S ledger" — money beyond the caller's own team,
      // which the owner's ruling holds team_lead out of. `isFinanceAdmin` in
      // this file IS that predicate (see its definition at the top), so this
      // does not add a fourth roster. The write below goes through the SERVICE
      // client, which bypasses RLS, so this predicate is the only gate it has.
      if (!isFinanceAdmin(ctx.userType)) return { success: false, error: "forbidden_agent_scope" }
      const { data: targetAgent, error: targetErr } = await svc
        .from("agents")
        .select("id, brokerage_id")
        .eq("id", input.agentId)
        .maybeSingle()
      if (targetErr) return { success: false, error: targetErr.message }
      if (!targetAgent || (targetAgent.brokerage_id as string | null) !== ctx.brokerageId) {
        return { success: false, error: "agent_not_in_brokerage" }
      }
      // WAVE 159 (lane 159A1 — reach audit row app/actions/financials.ts logScopedExpense, Q33): the finance roster is a list of
      // user types, not a reach — an office-1 finance admin booked costs onto office-2 agents' ledgers. The agent must be inside
      // the seat's reach (lane 159A0's one rule: the tenant owner tenant-wide, an office broker their offices).
      const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
      const reach = await assertOverseesAgentWork(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType }, { agentId: targetAgent.id as string }, "agent's ledger")
      if (!reach.ok) return { success: false, error: "forbidden_agent_scope", message: reach.error }
      agentId = targetAgent.id as string
    }
    if (!agentId) return { success: false, error: "no_agent_context" }
    row.agent_id = agentId
  } else if (input.scope === "team") {
    // Team leads log against the teams they LEAD; finance admins against the teams inside their reach (the tenant owner any
    // team, an office broker their offices' teams); an agent against their own team. Always verify the team belongs to this
    // brokerage.
    // WAVE 159 (lane 159A1 — reach audit §7.2 "a team lead can book an expense onto any team's books; the comment beside it
    // says the opposite"): the comment above was the rule and the code admitted every team_lead on every team of the tenant,
    // and every finance admin on every office's teams. The team now has to be inside the seat's reach — lane 159A0's one rule
    // (resolveAgentWorkListScope + agentWorkInListScope, judged by the team's own team / office). Every read's error is read:
    // a refused read refuses the write (CLAUDE.md §3), never "no team".
    let teamId = input.teamId ?? null
    if (!teamId) {
      const { data: u, error: uErr } = await svc.from("users").select("team_id").eq("id", ctx.userId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (uErr) return { success: false, error: "books_authority_unavailable", message: "We could not confirm your team right now, so nothing was recorded." }
      teamId = (u?.team_id as string | null) ?? null
    }
    if (!teamId) return { success: false, error: "no_team_context" }
    const { data: team, error: teamErr } = await svc.from("teams").select("id, brokerage_id").eq("id", teamId).maybeSingle()
    if (teamErr) return { success: false, error: "books_authority_unavailable", message: "We could not confirm that team right now, so nothing was recorded." }
    if (!team || (team.brokerage_id as string) !== ctx.brokerageId) return { success: false, error: "team_not_in_brokerage" }
    if (isFinanceAdmin(ctx.userType) || ctx.userType === "team_lead" || ctx.userType === "team_leader") {
      const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
      const reach = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
      if (!reach.ok) return { success: false, error: "books_authority_unavailable", message: reach.error }
      if (!reach.scope.canWrite || !agentWorkInListScope(reach.scope, { brokerageId: ctx.brokerageId, teamId })) {
        return { success: false, error: "forbidden_team_scope", message: "You can record expenses only for a team you lead or a team in an office you manage." }
      }
    } else {
      // Non-lead agents may still log against THEIR OWN team (split dues etc.).
      const { data: self, error: selfErr } = await svc.from("users").select("team_id").eq("id", ctx.userId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      if (selfErr) return { success: false, error: "books_authority_unavailable", message: "We could not confirm your team right now, so nothing was recorded." }
      if ((self?.team_id as string | null) !== teamId) return { success: false, error: "forbidden_team_scope" }
    }
    row.team_id = teamId
  } else if (input.scope === "brokerage") {
    if (!isFinanceAdmin(ctx.userType)) return { success: false, error: "forbidden_brokerage_scope" }
    // agent_id and team_id stay NULL — that IS the brokerage-scope marker.
  } else {
    return { success: false, error: "unknown_scope" }
  }

  // THE OFFICE GATE (wave 153, lane 153A — see `locationId`). A reversal belongs to the office its original was booked
  // to: the original's office is read tenant-pinned FIRST and a caller naming a different office is refused, so a refund
  // can never move cost between offices. Then the books authority decides (fail closed on any refused read), and the
  // office it returns is stamped. Agent rows add no read here.
  let requestedOffice = input.locationId?.trim() || null
  if (input.reversalOfExpenseId && input.scope !== "agent") {
    const { data: origRow, error: origOfficeErr } = await svc
      .from("business_expenses")
      .select("location_id")
      .eq("id", input.reversalOfExpenseId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (origOfficeErr) return { success: false, error: origOfficeErr.message }
    const origOffice = (origRow as { location_id?: string | null } | null)?.location_id ?? null
    if (requestedOffice && requestedOffice !== origOffice) return { success: false, error: "reversal_scope_mismatch" }
    requestedOffice = origOffice
  }
  const { authorizeBooksWrite, BOOKS_WRITE_COPY } = await import("@/lib/finance/expense-rollup")
  const officeGate = await authorizeBooksWrite(
    svc,
    { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType ?? null },
    { scope: input.scope, locationId: requestedOffice, teamId: (row.team_id as string | undefined) ?? null },
  )
  if (!officeGate.ok) {
    if (officeGate.detail) console.error("[logScopedExpense] books authority unavailable:", officeGate.detail)
    // `error` stays the machine code every caller already maps; `message` is the plain sentence a person sees.
    return { success: false, error: officeGate.code, message: BOOKS_WRITE_COPY[officeGate.code] }
  }
  // Written only when there IS an office, so a row without one inserts exactly as before m900.
  if (officeGate.locationId) row.location_id = officeGate.locationId

  // THE REVERSAL GATE (see `reversalOfExpenseId`). The original is read tenant-pinned; earlier reversals of it are
  // found by the marker their descriptions carry. A refused read refuses the write — never a blind negative row.
  let isReversal = false
  if (input.reversalOfExpenseId) {
    const marker = reversalMarker(input.reversalOfExpenseId)
    const { data: original, error: originalErr } = await svc
      .from("business_expenses")
      .select("id, amount, agent_id, team_id")
      .eq("id", input.reversalOfExpenseId)
      .eq("brokerage_id", ctx.brokerageId)
      .maybeSingle()
    if (originalErr) return { success: false, error: originalErr.message }
    const { data: prior, error: priorErr } = await svc
      .from("business_expenses")
      .select("amount")
      .eq("brokerage_id", ctx.brokerageId)
      .ilike("description", `%${marker}%`)
    if (priorErr) return { success: false, error: priorErr.message }
    const alreadyReversed = ((prior ?? []) as Array<{ amount: number | string | null }>).reduce((s, r) => s + Math.abs(Number(r.amount) || 0), 0)
    const verdict = reversalVerdict({
      original: (original as { id: string; amount: number | string; agent_id: string | null; team_id: string | null } | null) ?? null,
      magnitude: amount,
      alreadyReversed,
      row: { agent_id: (row.agent_id as string | undefined) ?? null, team_id: (row.team_id as string | undefined) ?? null },
    })
    if (!verdict.ok) return { success: false, error: verdict.code }
    if (!String(row.description).includes(marker)) row.description = `${String(row.description)} ${marker}`
    row.amount = -amount
    isReversal = true
  }

  const { data, error } = await svc.from("business_expenses").insert(row).select("id").single()
  if (error) return { success: false, error: error.message }

  // MERGED FIRST (orphan doctrine §1.1, wave 152 lane 152D) from lib/kernel/financial.ts createExpenseRecord before that
  // duplicate writer was retired onto this one: the audit-only EXPENSE_CREATED lifecycle echo it wrote after every row.
  // Best-effort and ledgered by the sentinel — the expense row above is already committed.
  await sentinelWrite(svc, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: ctx.brokerageId as string,
    entityType: "business_expense",
    entityId: data.id as string,
    event: KernelEvent.EXPENSE_CREATED,
    metadata: { scope: input.scope, agentId: row.agent_id ?? null, teamId: row.team_id ?? null, category: row.category, amount: row.amount, reversalOf: input.reversalOfExpenseId ?? null },
    createdAt: new Date().toISOString(),
    auditOnly: true,
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "expense_created_echo", brokerageId: ctx.brokerageId, reason: "lifecycle echo after the expense row landed" })

  // Brokerage-scoped expenses post to the brokerage's QuickBooks (when connected)
  // through the ONE accounting egress — best-effort: a sync failure lands in the
  // sync-errors UI, never blocks the local ledger entry. Agent/team expenses
  // stay off the brokerage books (owner rule: no cross-book rollup).
  // A REVERSAL is not pushed: the egress books a QuickBooks Purchase, which carries no negative amount — the refund
  // is recorded here and the connected books are reconciled by the account's bookkeeper (stated, not guessed).
  if (input.scope === "brokerage" && !isReversal) {
    try {
      const { pushExpenseToAccounting } = await import("@/lib/finance/accounting-egress")
      await pushExpenseToAccounting(svc, {
        brokerageId: ctx.brokerageId,
        amount,
        category: String(row.category),
        description: String(row.description),
        expenseDate: input.expenseDate,
        expenseId: data.id as string,
        // WAVE 153 (lane 153A): the business unit travels with the expense — the egress maps the office onto the
        // connected books' location dimension, or files an honest sync error when the books track offices and this
        // one is not mapped.
        locationId: (row.location_id as string | undefined) ?? null,
      })
    } catch { /* egress is best-effort; the expense row is already committed */ }
  }

  revalidatePath("/dashboard/financials/brokerage")
  revalidatePath("/dashboard/financials/expenses")
  return { success: true, expenseId: data.id as string }
}

// ─── SPLIT A MAIN-OFFICE COST ACROSS OFFICES (wave 153, lane 153A) ────────────
// Shared organizational costs stay on the main office's books as ONE row; this records the approved split as allocation
// FACTS (business_expense_allocations, m900) whose shares total exactly 100% and whose amounts total the source to the
// cent — the source row is never copied, so the rollup counts it once. Only the consolidated books keeper may split
// (lib/finance/expense-rollup.ts allocateSharedExpenseCore re-checks it on the session actor). Evidence: one
// agent_action_ledger row per distinct split (FINANCIAL); a replay of the same split over the same prior state writes
// nothing twice.

export async function allocateSharedExpense(input: {
  expenseId: string
  shares: Array<{ locationId: string | null; percent: number }>
  ruleLabel: string
}): Promise<{ success: boolean; error?: string; allocationSetId?: string }> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) return { success: false, error: "Sign in again to split this cost." }
  if (!input?.expenseId || !Array.isArray(input.shares)) return { success: false, error: "Choose the expense and the office shares." }
  const brokerageId = ctx.brokerageId
  // Percent in, basis points stored (two decimals of a percent = one basis point; nothing finer is representable).
  const shares = input.shares.map((s) => ({ locationId: s.locationId || null, shareBps: Math.round(Number(s.percent) * 100) }))
  const svc = createServiceClient()
  const { allocateSharedExpenseCore, ALLOCATION_COPY } = await import("@/lib/finance/expense-rollup")
  const { data: prior, error: priorErr } = await svc
    .from("business_expense_allocations")
    .select("allocation_set_id")
    .eq("brokerage_id", brokerageId)
    .eq("expense_id", input.expenseId)
    .is("superseded_at", null)
    .limit(1)
  if (priorErr) return { success: false, error: ALLOCATION_COPY.books_authority_unavailable }
  const priorSet = ((prior ?? []) as Array<{ allocation_set_id: string }>)[0]?.allocation_set_id ?? "none"
  const shareKey = shares.map((s) => `${s.locationId ?? "main"}:${s.shareBps}`).sort().join(",")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const result = await withActionLedger(
    {
      brokerageId,
      action: "finance.expense.allocate_shared",
      actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId },
      subject: { type: "business_expense", id: input.expenseId },
      idempotencyKey: `expense_allocation:${input.expenseId}:${priorSet}:${shareKey}`,
      riskClass: "FINANCIAL",
      reasonCode: "HUMAN_REQUESTED",
      reasonDetail: `shared cost split across offices — ${String(input.ruleLabel ?? "").trim().slice(0, 200)}`,
      detail: { shares, rule_label: String(input.ruleLabel ?? "").trim(), prior_allocation_set: priorSet },
    },
    () => allocateSharedExpenseCore(svc, { userId: ctx.userId, brokerageId, userType: ctx.userType ?? null }, { expenseId: input.expenseId, shares, ruleLabel: input.ruleLabel }),
    {
      settle: (r) => (r.ok
        ? { status: "executed", outcome: "allocation_recorded", provider: "business_expense_allocations", providerRef: r.allocationSetId, costUsd: null }
        : { status: "failed", outcome: "allocation_refused", error: r.code }),
      replay: (claim) => (claim.kind === "replay"
        ? { ok: true as const, allocationSetId: String(claim.entry.provider_ref ?? ""), lines: [], superseded: 0 }
        : { ok: false as const, code: "books_authority_unavailable" as const, detail: `earlier_attempt_${claim.kind}` }),
    },
    { client: svc },
  )
  if (!result.ok) {
    if (result.detail) console.error("[allocateSharedExpense]", result.code, result.detail)
    return { success: false, error: ALLOCATION_COPY[result.code] }
  }
  revalidatePath("/dashboard/financials/brokerage")
  return { success: true, allocationSetId: result.allocationSetId }
}

// ─── RECEIPT → BOOKS (wave 152, lane 152D) ────────────────────────────────────
// Owner: "…receipts are scanned or a picture of them and then ai inputs the data into the financial fields for the
// brokerage, teams or agents financial records." The flow lives in lib/documents/receipt-intake.ts; these doors only
// GATE (tenant + actor from the SESSION, never the body — §4) and hand it THE ONE WRITER above, logScopedExpense, so a
// receipt reaches business_expenses through exactly the authority a typed expense does. Nothing is posted without a
// person's approval unless an approved grant on finance_manager's policy row names that exact low-risk case.
// What the tenant sees is the message contract (what happened · what it affects · saved? · who acts · one action);
// technical detail goes to the server log only.

async function sessionReceiptActor(): Promise<ReceiptActor | null> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return null
  return { userId: ctx.userId, agentId: ctx.agentId ?? null, teamId: ctx.teamId ?? null, brokerageId: ctx.brokerageId, userType: ctx.userType }
}

const SIGN_IN_COPY = {
  whatHappened: "You are not signed in to an account.",
  whatItAffects: "Nothing was uploaded or recorded.",
  saved: "Nothing was saved.",
  whoActs: "You can sign in and try again.",
  action: "Sign in",
}

const RECEIPT_UPLOAD_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf", "text/plain", "text/html"])

export async function scanReceiptForReview(input: {
  /** base64 (no data: prefix) — the browser reads the File and encodes it. */
  base64: string
  mimeType: string
  fileName?: string | null
  /** Optional deal this receipt is FOR — linked only when the receipt's own text shows that deal's address. */
  transactionId?: string | null
}) {
  const actor = await sessionReceiptActor()
  if (!actor) return { ok: false, documentId: null, state: "not_saved", message: SIGN_IN_COPY, reasons: [] as string[], expenseId: null }
  const { RECEIPT_BUCKET, intakeReceipt, mayKeepReceipts } = await import("@/lib/documents/receipt-intake")
  // A seat that keeps no books (a Contact, a vendor) is refused before a file is stored or AI is spent.
  if (!mayKeepReceipts(actor)) return { ok: false, documentId: null, state: "not_saved", reasons: [] as string[], expenseId: null, message: { whatHappened: "Receipts are recorded on an agent's, a team's or the brokerage's books, and this sign-in keeps none of them.", whatItAffects: "Nothing was uploaded or recorded.", saved: "Nothing was saved.", whoActs: "An account admin can confirm your seat if you should be keeping expenses.", action: "Back" } }
  const mimeType = (input.mimeType || "").toLowerCase()
  const badFile = (whatHappened: string) => ({ ok: false, documentId: null, state: "not_saved", reasons: [] as string[], expenseId: null, message: { whatHappened, whatItAffects: "Nothing was uploaded or recorded.", saved: "Nothing was saved.", whoActs: "You can choose a different file.", action: "Choose a file" } })
  if (!RECEIPT_UPLOAD_MIME.has(mimeType)) return badFile("A receipt must be a photo (JPEG, PNG, WebP, HEIC), a PDF, or a saved email or text receipt.")
  let buffer: Buffer
  try { buffer = Buffer.from(input.base64 ?? "", "base64") } catch { return badFile("The file could not be opened.") }
  if (buffer.length === 0) return badFile("The file was empty.")
  const { checkUpload } = await import("@/lib/storage/file-limits")
  const gate = checkUpload({ bucket: RECEIPT_BUCKET, transport: "server_action_base64", bytes: buffer.length, contentType: mimeType })
  if (!gate.ok) return badFile(gate.reason)

  const { randomUUID } = await import("node:crypto")
  const ext = mimeType === "application/pdf" ? "pdf" : mimeType === "image/png" ? "png" : mimeType === "image/webp" ? "webp" : mimeType === "image/heic" ? "heic" : mimeType === "text/plain" ? "txt" : mimeType === "text/html" ? "html" : "jpg"
  // The OBJECT PATH is what the row keeps; a URL is minted per viewer at read time (sign-on-read), never stored.
  const objectPath = `${actor.brokerageId}/${actor.userId}/${randomUUID()}.${ext}`
  const upload = await uploadBufferToBucket({ bucket: RECEIPT_BUCKET, path: objectPath, buffer, contentType: mimeType, public: false, signedTtlSeconds: 600 })
  if (!upload.ok) {
    console.error("[receipt] upload refused:", upload.error)
    return { ok: false, documentId: null, state: "not_saved", reasons: [] as string[], expenseId: null, message: { whatHappened: "Your receipt could not be uploaded.", whatItAffects: "Nothing was recorded.", saved: "Nothing was saved.", whoActs: "Please try again in a moment; if it keeps happening, contact platform support.", action: "Try again" } }
  }

  const outcome = await intakeReceipt(
    createServiceClient(),
    { actor, file: { buffer, mime: mimeType, name: input.fileName?.slice(0, 200) ?? null }, objectPath, transactionId: input.transactionId ?? null },
    { postExpense: logScopedExpense },
  )
  if (outcome.internal) console.error(`[receipt] intake ${outcome.documentId ?? "-"} (${outcome.state}):`, outcome.internal)
  revalidatePath("/dashboard/financials/expenses")
  return { ok: outcome.ok, documentId: outcome.documentId, state: outcome.state, message: outcome.message, reasons: outcome.reasons, expenseId: outcome.expenseId ?? null }
}

export async function getReceiptReview(documentId: string) {
  const actor = await sessionReceiptActor()
  if (!actor) return { ok: false as const, error: "Sign in to open this receipt." }
  const { loadReceiptReview, RECEIPT_BUCKET } = await import("@/lib/documents/receipt-intake")
  const svc = createServiceClient()
  const r = await loadReceiptReview(svc, { actor, documentId })
  if (!r.ok) return r
  // SIGN-ON-READ, and only for an object INSIDE this tenant's prefix of the receipts bucket: documents rows are
  // staff-updatable under RLS, so a tampered metadata path must not become a service-signed URL to anything else.
  let imageUrl: string | null = null
  const { bucket, objectPath } = r.review.storage
  if (bucket === RECEIPT_BUCKET && objectPath.startsWith(`${actor.brokerageId}/`) && !objectPath.includes("..")) {
    const { issueBucketObjectUrl } = await import("@/lib/storage/document-buckets")
    const issued = await issueBucketObjectUrl(svc as never, { bucket, objectPath, ttlSeconds: 600 })
    if (issued.ok) imageUrl = issued.url
    else console.error("[receipt] could not sign the receipt image:", issued.reason)
  }
  return { ok: true as const, review: { ...r.review, imageUrl } }
}

export async function listReceiptReviewQueue() {
  const actor = await sessionReceiptActor()
  if (!actor) return { ok: false as const, error: "Sign in to see receipts waiting for review." }
  const { listReceiptReviews } = await import("@/lib/documents/receipt-intake")
  return listReceiptReviews(createServiceClient(), { actor })
}

export async function approveReceiptExpense(input: {
  documentId: string
  corrections?: Record<string, string>
  scope?: ExpenseScope | null
  teamId?: string | null
  confirmNotDuplicate?: boolean
  reversalOfExpenseId?: string | null
  /** WAVE 153 (lane 153A): the office chosen on the review page (multi-location tenants), or a main-office shared cost. */
  locationId?: string | null
  mainOffice?: boolean
}) {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { ok: false, state: "held", message: { whatHappened: machine, whatItAffects: "Nothing was approved or recorded.", saved: "Nothing was saved.", whoActs: "A person on the account approves this receipt.", action: "Ask a person to approve" }, reasons: [machine] as string[], expenseId: null } } // a machine never approves (MN2 P2-3)
  const actor = await sessionReceiptActor()
  if (!actor) return { ok: false, state: "held", message: SIGN_IN_COPY, reasons: [] as string[], expenseId: null }
  const { approveReceipt } = await import("@/lib/documents/receipt-intake")
  const outcome = await approveReceipt(createServiceClient(), {
    actor,
    documentId: input.documentId,
    corrections: input.corrections,
    scope: input.scope ?? null,
    teamId: input.teamId ?? null,
    confirmNotDuplicate: input.confirmNotDuplicate === true,
    reversalOfExpenseId: input.reversalOfExpenseId ?? null,
    locationId: input.locationId ?? null,
    mainOffice: input.mainOffice === true,
  }, { postExpense: logScopedExpense })
  if (outcome.internal) console.error(`[receipt] approve ${input.documentId} (${outcome.state}):`, outcome.internal)
  revalidatePath("/dashboard/financials/expenses")
  revalidatePath(`/dashboard/financials/expenses/receipts/${input.documentId}`)
  return { ok: outcome.ok, state: outcome.state, message: outcome.message, reasons: outcome.reasons, expenseId: outcome.expenseId ?? null }
}

export async function rejectReceiptExpense(input: { documentId: string; reason?: string | null }) {
  const actor = await sessionReceiptActor()
  if (!actor) return { ok: false, state: "held", message: SIGN_IN_COPY, reasons: [] as string[] }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  const { rejectReceipt } = await import("@/lib/documents/receipt-intake")
  const outcome = await rejectReceipt(createServiceClient(), { actor, documentId: input.documentId, reason: input.reason ?? null })
  if (outcome.internal) console.error(`[receipt] reject ${input.documentId}:`, outcome.internal)
  revalidatePath("/dashboard/financials/expenses")
  return { ok: outcome.ok, state: outcome.state, message: outcome.message, reasons: outcome.reasons }
  }; const r = await ledgerSessionAction({ brokerageId: actor.brokerageId, action: "finance.receipt.reject", actor: { type: "user", userId: actor.userId }, subject: { type: "document", id: input.documentId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act); return "ok" in r ? r : { ok: false, state: "held" as const, message: { ...SIGN_IN_COPY, whatHappened: r.error ?? "The reject could not be recorded.", whatItAffects: "Nothing was changed.", whoActs: "You can try again.", action: "Try again" }, reasons: [] as string[] }
}
