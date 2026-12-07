// ─── SERVICE DELIVERY METRICS ─────────────────────────────────────────────────
export type { ServiceDeliveryMetrics, TransactionRisk } from "./serviceDeliveryMetrics"
export { getServiceDeliveryMetrics, getTransactionRisks } from "./serviceDeliveryMetrics"

// ─── BROKER KPIs ──────────────────────────────────────────────────────────────
// TOMBSTONE (CLAUDE.md §1.3 — wave 159, lane 159C follow-up 4). lib/data/brokerKPIs.ts (getBrokerKPIs,
// getAgentPerformance) is deleted: nothing in app/, lib/ or components/ called either, and this re-export was their
// only reference. They priced GCI as list_price × commission_rate with the rate a PERCENT (100× too high), showed a
// 35 % net margin nobody measured, a fixed 15-minute speed-to-lead and a fixed 12-minute response time. The broker
// KPIs a broker actually sees live in the survivors, each reading on the caller's session (the first two take the
// tenant from the session; the third reads with the session's RLS client, its brokerage argument only narrows):
//   · app/actions/agents.ts:1049 getBrokerageStats — month and last-month GCI from RECORDED agent_commissions
//     .gross_commission, live deals, active agents, open compliance flags (rendered by app/dashboard/brokerage/page.tsx);
//   · app/actions/multi-persona.ts:47 getBrokerageDashboard — the active agents roster (agents, not
//     user_brokerage_roles), live transactions and volume, behind the team panel on the same page;
//   · app/actions/ai-isa/speed-to-lead-metrics.ts:49 getSpeedToLeadMetrics — MEASURED first-touch median, "—" when
//     there is none (app/dashboard/brokerage/intelligence/page.tsx).
// Not carried: the dead module's signed-listing and new-lead counts (never shown anywhere), its "fall-through rate"
// (pending ÷ (sold + pending) is not a fall-through rate) and its appointments count (a constant 0).
