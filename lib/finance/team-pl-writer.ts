// lib/finance/team-pl-writer.ts
//
// TEAM P&L WRITER (finance_manager). Live side of the team-level rollup. For each team it gathers the
// canonical agent_commissions closed this month for the team's active members, the deal cycle times and
// open-pipeline count, computes the pure Team P&L, and upserts team_earnings + team_performance (both
// idempotent per team+period via m259). Rolls up the SAME source the per-agent snapshot uses, so team and
// agent numbers reconcile. Best-effort; never throws into a caller.

import { createServiceClient } from "@/lib/supabase/service"
import { computeTeamPnl, monthLabel, type TeamCommissionRow } from "@/lib/finance/team-pl"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"

type Svc = ReturnType<typeof createServiceClient>

// TOMBSTONE (§1.1, 2026-09-08): a local OPEN_STATUSES lived here
// (["active","under_contract","pending","contingent","in_progress"]) — "contingent" and
// "in_progress" are not in the transactions_status_check vocabulary (see
// lib/transactions/transaction-status.ts), so they never matched a row, and the list
// omitted "clear_to_close", a real open state. Survivor:
// lib/transactions/transaction-status.ts:TRANSACTION_STATUSES_OPEN.
/** Deals still in flight (not a terminal state) — the denominator side of the conversion rate. */
const OPEN_STATUSES: readonly string[] = TRANSACTION_STATUSES_OPEN

export interface TeamPnlResult { teams: number; written: number; withProduction: number }

/** Compute + persist one brokerage's team P&L for the month containing `now`. */
export async function runTeamPnl(svc: Svc, params: { brokerageId: string; now?: Date }): Promise<TeamPnlResult> {
  const out: TeamPnlResult = { teams: 0, written: 0, withProduction: 0 }
  const now = params.now ?? new Date()
  const period = monthLabel(now)
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0, 23, 59, 59)).toISOString()

  const { data: teams } = await svc.from("teams")
    .select("id").eq("brokerage_id", params.brokerageId).is("deleted_at", null).limit(500)
  if (!teams || teams.length === 0) return out

  // THE TEAM OF RECORD (wave 159 round QZ, lane QM2 — QZ12: "closed deals and their commission attribution stay with the origin").
  // A team's month used to be "the commissions of whoever is on its roster TONIGHT": an agent who moved teams took the month's
  // closed production off the old team's P&L (the roster row ended) and the new team never had it either (no roster row is
  // invented). The split row lib/kernel/financial.ts createCommissionRecord writes now carries metadata.team_id — the team the
  // precedence rule named when the commission was recorded — and a STAMPED commission is the stamped team's, whoever its agent is
  // with now. An UNSTAMPED one (recorded before the stamp, or an agent with no linked user) keeps the roster rule. The month's
  // canonical commissions are read once for the tenant, paged to the end; a refused read writes NOTHING (a zero written over a
  // refusal is a wrong number on the team's books, not an empty month).
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const month = await readRosterPages<TeamCommissionRow>((f, to) => svc.from("agent_commissions")
    .select("agent_id, gross_commission, agent_commission, net_to_agent, transaction_id")
    .eq("brokerage_id", params.brokerageId).gte("close_date", monthStart).lte("close_date", monthEnd).order("id", { ascending: true }).range(f, to))
  if (!month.ok) { console.error(`[team-pl] the month's commissions could not be read for ${params.brokerageId}: ${month.error} — nothing written`); return out }
  // A stamp of null is the record saying "no team" (wave 159 Dec 23 round B, lane MN2 — P2-1: createCommissionRecord stamps it when
  // the precedence rule found no team): such a deal is credited to NO team, never to the agent's roster team today. A split with
  // no team_id key (written before the stamp existed) is unstamped and keeps the roster fallback.
  const stampOf = new Map<string, string | null>()
  const dealIds = Array.from(new Set(month.rows.map((c) => c.transaction_id).filter((x): x is string => !!x)))
  for (let i = 0; i < dealIds.length; i += 200) {
    const { data: splits, error: splitErr } = await svc.from("commission_splits").select("transaction_id, agent_id, metadata")
      .eq("brokerage_id", params.brokerageId).in("transaction_id", dealIds.slice(i, i + 200)).limit(5000)
    if (splitErr) { console.error(`[team-pl] the commission team stamps could not be read for ${params.brokerageId}: ${splitErr.message} — nothing written`); return out }
    for (const sp of (splits ?? []) as Array<{ transaction_id: string | null; agent_id: string | null; metadata: { team_id?: unknown } | null }>) {
      const md = sp.metadata
      const keyed = !!md && typeof md === "object" && Object.prototype.hasOwnProperty.call(md, "team_id")
      const stamped = typeof md?.team_id === "string" && md.team_id ? md.team_id : null
      if (keyed && (stamped || md?.team_id === null) && sp.transaction_id && sp.agent_id) stampOf.set(`${sp.transaction_id}:${sp.agent_id}`, stamped)
    }
  }
  /** undefined = the deal carries no stamp (roster fallback); null = stamped "no team"; a string = stamped to that team. */
  const teamOfRecord = (c: TeamCommissionRow): string | null | undefined => (c.transaction_id && c.agent_id ? stampOf.get(`${c.transaction_id}:${c.agent_id}`) : undefined)

  for (const t of teams as Array<{ id: string }>) {
    out.teams++
    try {
      const { data: members, error: memErr } = await svc.from("team_members")
        .select("agent_id").eq("team_id", t.id).eq("is_active", true).not("agent_id", "is", null).limit(500)
      if (memErr) { console.error(`[team-pl] team ${t.id} roster read refused: ${memErr.message} — not written`); continue }
      const agentIds = Array.from(new Set(((members ?? []) as any[]).map((m) => m.agent_id).filter(Boolean)))
      const onRoster = new Set(agentIds)
      // Canonical commissions closed this month that are THIS team's: stamped to it, or unstamped and earned by a roster member.
      const commissions = month.rows.filter((c) => { const stamped = teamOfRecord(c); return stamped !== undefined ? stamped === t.id : !!c.agent_id && onRoster.has(c.agent_id) })
      if (agentIds.length === 0 && commissions.length === 0) { if (await upsert(svc, params.brokerageId, t.id, period, now, empty(agentIds.length))) out.written++; continue }

      // Cycle times for the closed deals (contract → close).
      const txnIds = Array.from(new Set(commissions.map((c) => c.transaction_id).filter(Boolean))) as string[]
      let closedCycle: Array<{ contract_date: string | null; close_date: string | null }> = []
      if (txnIds.length) {
        const { data: txns } = await svc.from("transactions").select("contract_date, close_date").in("id", txnIds).limit(5000)
        closedCycle = (txns ?? []) as any[]
      }

      // Open pipeline for the team's agents (conversion denominator).
      const { count: openDealCount } = agentIds.length
        ? await svc.from("transactions").select("id", { count: "exact", head: true }).in("agent_id", agentIds).in("status", OPEN_STATUSES)
        : { count: 0 }

      const pnl = computeTeamPnl({ commissions, activeAgentIds: agentIds, closedCycle, openDealCount: openDealCount ?? 0 })
      if (pnl.grossCommission > 0) out.withProduction++
      if (await upsert(svc, params.brokerageId, t.id, period, now, pnl)) out.written++
    } catch { /* keep going to the next team */ }
  }
  return out
}

function empty(agentCount: number) {
  return { grossCommission: 0, teamNet: null, agentCount, transactionCount: 0, topAgentId: null, totalRevenue: 0, avgDaysToClose: null, conversionRate: null }
}

async function upsert(
  svc: Svc, brokerageId: string, teamId: string, period: string, now: Date,
  pnl: ReturnType<typeof computeTeamPnl>,
) {
  // period_type is CHECK-constrained to mtd/ytd/all_time; the monthly running total is month-to-date.
  // Both refusals are READ: `written` used to count a team whose rows never landed.
  const { error: earnErr } = await svc.from("team_earnings").upsert({
    brokerage_id: brokerageId, team_id: teamId, period_type: "mtd", period_label: period,
    gross_commission: pnl.grossCommission, team_net: pnl.teamNet, agent_count: pnl.agentCount,
    transaction_count: pnl.transactionCount, top_agent_id: pnl.topAgentId, computed_at: now.toISOString(),
  }, { onConflict: "team_id,period_type,period_label" })

  const { error: perfErr } = await svc.from("team_performance").upsert({
    brokerage_id: brokerageId, team_id: teamId, period_label: period,
    total_revenue: pnl.totalRevenue, avg_days_to_close: pnl.avgDaysToClose, conversion_rate: pnl.conversionRate,
    // goal_amount / goal_pct / agent_retention_pct: no per-team-period source yet — honest NULL, never fabricated.
    computed_at: now.toISOString(),
  }, { onConflict: "team_id,period_label" })
  if (earnErr) console.error(`[team-pl] team_earnings upsert refused for team ${teamId}: ${earnErr.message}`)
  if (perfErr) console.error(`[team-pl] team_performance upsert refused for team ${teamId}: ${perfErr.message}`)
  return !earnErr && !perfErr
}

/** Autonomous: roll up every brokerage's team P&L (rides the nightly brokerage-pl-rollup cron). */
export async function runTeamPnlAll(svc: Svc, now?: Date): Promise<{ brokerages: number; teams: number; written: number }> {
  const out = { brokerages: 0, teams: 0, written: 0 }
  const { data: rows } = await svc.from("brokerages").select("id").limit(1000)
  for (const b of (rows ?? []) as Array<{ id: string }>) {
    out.brokerages++
    try { const r = await runTeamPnl(svc, { brokerageId: b.id, now }); out.teams += r.teams; out.written += r.written } catch { /* keep going */ }
  }
  return out
}

// ─── THE TEAM'S MONTH, READ BACK (wave 159 QZ, lane FL) ──────────────────────────────────────────────────────────────────

export interface TeamMonthBooks {
  /** The writer's own period key (monthLabel) — the row the nightly rollup keys "this month" under. */
  period: string
  /** team_earnings' month-to-date gross commission for this period — null when the nightly rollup has no row for the month yet,
   *  or the read was refused (then `unread` says so). Never an invented 0. */
  grossCommissionMtd: number | null
  /** The TEAM BOOK's logged expenses this month: business_expenses with this team_id and no agent_id (the team-scope marker
   *  app/actions/financials.ts logScopedExpense stamps), expense_date inside the month runTeamPnl uses. A read that came back
   *  with no rows is a real $0 logged; only a REFUSED read is null. */
  expensesMtd: number | null
  /** One plain sentence per figure that could not be read — never folded into a zero. */
  unread: string[]
}

/**
 * The team financials page's month figures (app/dashboard/financials/team/page.tsx). That page printed `pendingCommissions: 0`
 * and `expensesMTD: 0` as literals, and its revenue from brokerage-summary fields that summary never returns (so "$0" for
 * every viewer). This reads the TEAM's own books for the SAME month the writer above rolls up — its revenue from the row
 * runTeamPnl writes (team_earnings, the team sibling of the brokerage_earnings row the brokerage view prints), its expenses
 * from the team book of the ledger the brokerage P&L folds for the company (lib/finance/brokerage-earnings-writer.ts reads
 * business_expenses with agent_id AND team_id NULL; the team's book is its team_id). The tenant and the team are the CALLER's
 * session-derived ones (the page: getAgentContext + resolveLedTeamId); both are pinned on every read. Every error is READ.
 */
export async function readTeamMonthBooks(svc: Svc, params: { brokerageId: string; teamId: string; now?: Date }): Promise<TeamMonthBooks> {
  const now = params.now ?? new Date()
  const period = monthLabel(now)
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString().slice(0, 10)
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).toISOString().slice(0, 10)
  const [earnRes, expRes] = await Promise.all([
    svc.from("team_earnings").select("gross_commission")
      .eq("brokerage_id", params.brokerageId).eq("team_id", params.teamId).eq("period_type", "mtd").eq("period_label", period).maybeSingle(),
    svc.from("business_expenses").select("amount")
      .eq("brokerage_id", params.brokerageId).eq("team_id", params.teamId).is("agent_id", null)
      .gte("expense_date", monthStart).lte("expense_date", monthEnd).limit(5000),
  ])
  const unread: string[] = []
  if (earnRes.error) unread.push("This month's team revenue couldn't be read just now.")
  if (expRes.error) unread.push("This month's team expenses couldn't be read just now.")
  const earned = (earnRes.data as { gross_commission?: number | string | null } | null)?.gross_commission
  return {
    period,
    grossCommissionMtd: earnRes.error || earned == null ? null : Number(earned) || 0,
    expensesMtd: expRes.error ? null : Math.round(((expRes.data ?? []) as Array<{ amount: number | string | null }>).reduce((s, e) => s + (Number(e.amount) || 0), 0) * 100) / 100,
    unread,
  }
}
