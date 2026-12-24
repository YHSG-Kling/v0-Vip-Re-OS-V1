// NOT a server-action module (2026-09-03, lane R3-A; template
// lib/behavior-learning/preference-updater.ts:1-9). The module-level "use server"
// that stood here published generateTcBrief / generateComplianceBrief /
// generateLenderBrief / generateVendorBrief({ userId, brokerageId }) as public
// HTTP doors with no gate: a service client over a caller-supplied brokerageId —
// section 4's named IDOR shape. Every caller is in-process server code
// (re-verified 2026-09-03):
//   · lib/intelligence/user-type-briefs/index.ts:17-21 (the barrel), whose value
//     importers are app/actions/briefing-actions.ts:12 ("use server") and the
//     server pages app/dashboard/{coordinator,brokerage,compliance}/page.tsx,
//     app/vendor/dashboard/page.tsx, app/lender/dashboard/page.tsx; the two
//     "use client" importers of the barrel take TYPES only (erased)
//   · scripts/lender-in-transaction-simulator.ts:83 reads the SOURCE, not the module
// so the directive published nothing anyone needed. `server-only` makes a future
// client import fail at build time instead of bundling the service credential.
// brokerageId / userId are now an IN-PROCESS CONTRACT: with the door closed,
// the server caller that supplies them is the gate.
import "server-only"
import { sentinelWrite } from "@/lib/kernel/write-sentinel"

import { createServiceClient } from "@/lib/supabase/service"
import { generateTextRouted } from "@/lib/ai/models"
import type { UserTypeBrief, BriefPriority, BriefMetric } from "./types"
import { parseMarketPulseMetrics as parseMarketPulse, vendorJobCounts, vendorJobBriefMetrics } from "./types"

// ─── TC Brief ─────────────────────────────────────────────────────────────────

export async function generateTcBrief(params: {
  userId: string
  brokerageId: string
  forceRegenerate?: boolean
}): Promise<UserTypeBrief> {
  return generateTcLikeBrief({ ...params, userType: "TC" })
}

// ─── Compliance Brief ─────────────────────────────────────────────────────────

export async function generateComplianceBrief(params: {
  userId: string
  brokerageId: string
  forceRegenerate?: boolean
}): Promise<UserTypeBrief> {
  const supabase = createServiceClient()
  const today = new Date().toISOString().slice(0, 10)
  const cached = await readCachedBrief(params.userId, today, params.forceRegenerate)
  if (cached) return { ...cached, userType: "compliance_officer" }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

  const [pendingApprovalsRes, criticalViolationsRes, openComplianceCheckRes] = await Promise.all([
    supabase
      .from("compliance_checks")
      .select("id", { count: "exact", head: true })
      .eq("status", "pending")
      .or(`brokerage_id.eq.${params.brokerageId},brokerage_id.is.null`),
    supabase
      .from("compliance_events")
      .select("id, gate_name, blocked_reason, entity_type, entity_id, created_at")
      .eq("brokerage_id", params.brokerageId)
      .eq("allowed", false)
      .gte("created_at", sevenDaysAgo)
      .order("created_at", { ascending: false })
      .limit(10),
    supabase
      .from("compliance_checks")
      .select("id", { count: "exact", head: true })
      // TENANT-SCOPED (2026-08-27): this count had NO brokerage filter at all,
      // so on the service client it counted every tenant's open checks into
      // this brokerage's brief. The `.is.null` arm stays only for legacy rows
      // written before app/actions/documents.ts stamped the brokerage_id
      // column (it used to live only inside the findings jsonb).
      .or(`brokerage_id.eq.${params.brokerageId},brokerage_id.is.null`)
      .in("status", ["pending", "needs_review"]),
  ])

  // A REFUSED READ IS NOT AN EMPTY QUEUE (wave 159 round QZ, integrator, from lane TC's note). The three reads were taken
  // as `count ?? 0`, so a refusal printed "0 checks awaiting review" — "nobody could look" rendered as "nothing to look
  // at" (CLAUDE.md §4). Like the vendor brief below, an unreadable queue is said and nothing is cached for it.
  const refused = [pendingApprovalsRes.error, criticalViolationsRes.error, openComplianceCheckRes.error].find(Boolean)
  if (refused) {
    console.error("[compliance brief] a compliance read was refused:", refused.message)
    return {
      userId: params.userId, userType: "compliance_officer", brokerageId: params.brokerageId, briefingDate: today,
      summary: "The compliance queue could not be read just now, so this is not a clear day — refresh in a moment.",
      priorities: [], metrics: [], generatedAt: new Date().toISOString(),
    }
  }
  const pendingCount = pendingApprovalsRes.count ?? 0
  const violations = (criticalViolationsRes.data ?? []) as unknown as Array<{
    id: string
    gate_name: string | null
    blocked_reason: string | null
  }>
  const openCount = openComplianceCheckRes.count ?? 0

  const priorities: BriefPriority[] = []

  if (pendingCount > 0) {
    priorities.push({
      id: "pending-approvals",
      title: `${pendingCount} pending approvals`,
      body: "Review queue is full. Triage by severity to clear blocking items first.",
      severity: pendingCount > 10 ? "high" : "medium",
      ctas: [{ label: "Open triage queue", href: "/dashboard/compliance" }],
    })
  }

  if (violations.length > 0) {
    priorities.push({
      id: `violation-${violations[0].id}`,
      title: `${violations.length} compliance flag${violations.length === 1 ? "" : "s"} this week`,
      body: violations[0].blocked_reason ?? "Review violations dashboard",
      severity: "high",
      ctas: [{ label: "Review violations", href: "/compliance/violations" }],
    })
  }

  // Plain words (wave 159 round QZ, lane TC): "Open total" and "Flags 7d" were shorthand. The first two are compliance CHECKS
  // (status pending; pending + needs_review), the third the gate refusals of the last seven days.
  const metrics: BriefMetric[] = [
    { label: "Checks awaiting review", value: pendingCount, href: "/dashboard/compliance" },
    { label: "Open checks", value: openCount },
    { label: "Flags, last 7 days", value: violations.length },
  ]

  const summary = await synthesize("compliance officer", priorities, metrics, { brokerageId: params.brokerageId, userId: params.userId })
  await persistBrief(params.userId, params.brokerageId, today, summary, priorities, metrics)

  return {
    userId: params.userId,
    userType: "compliance_officer",
    brokerageId: params.brokerageId,
    briefingDate: today,
    summary,
    priorities,
    metrics,
    generatedAt: new Date().toISOString(),
  }
}

// ─── Lender Brief ─────────────────────────────────────────────────────────────

export async function generateLenderBrief(params: {
  userId: string
  brokerageId: string
  forceRegenerate?: boolean
}): Promise<UserTypeBrief> {
  const supabase = createServiceClient()
  const today = new Date().toISOString().slice(0, 10)
  const cached = await readCachedBrief(params.userId, today, params.forceRegenerate)
  if (cached) return { ...cached, userType: "lender" }

  const sevenDaysOut = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  // Lenders are vendors — resolve this user's lender vendor, then scope by the
  // transactions it's assigned to (vendor_assignments), not a lender user id.
  const { isLenderVendorCategory, lenderVendorTransactionIds, lenderFilterIds } =
    await import("@/lib/kernel/lender-linkage")
  const { data: roleRows } = await supabase
    .from("user_role_assignments")
    .select("vendor_id, vendors!inner(id, category)")
    .eq("user_id", params.userId)
    .not("vendor_id", "is", null)
  const lenderVendor = ((roleRows ?? []) as any[]).map((r) => r.vendors).find((v) => v && isLenderVendorCategory(v.category))
  const txnIds = lenderFilterIds(lenderVendor ? await lenderVendorTransactionIds(supabase, lenderVendor.id, params.brokerageId) : [])

  // OPEN = not in TRANSACTION_STATUSES_TERMINAL over `status` — the rule the lender dashboard's "Open files" tile reads
  // (app/lender/dashboard/page.tsx). This brief filtered `stage` on (closed, cancelled), a second column and a second
  // list, so "Active loans 4" sat over "Open files 3" for the same lender and a closed loan read as "stalled" (wave 159
  // round QZ, lane SF).
  const { TRANSACTION_STATUSES_TERMINAL } = await import("@/lib/transactions/transaction-status")
  const notTerminal = `(${(TRANSACTION_STATUSES_TERMINAL as readonly string[]).join(",")})`
  const [activeLoansRes, closingsThisWeekRes, stuckLoansRes] = await Promise.all([
    supabase
      .from("transactions")
      .select("id", { count: "exact", head: true })
      .in("id", txnIds)
      .not("status", "in", notTerminal),
    supabase
      .from("transactions")
      .select("id, property_address, close_date, stage")
      .in("id", txnIds)
      .not("status", "in", notTerminal)
      .gte("close_date", today)
      .lte("close_date", sevenDaysOut)
      .order("close_date", { ascending: true })
      .limit(10),
    supabase
      .from("transactions")
      .select("id, property_address, stage, updated_at")
      .in("id", txnIds)
      .lt("updated_at", new Date(Date.now() - 5 * 24 * 60 * 60 * 1000).toISOString())
      .not("status", "in", notTerminal)
      .limit(5),
  ])

  const activeCount = activeLoansRes.count ?? 0
  const closings = (closingsThisWeekRes.data ?? []) as unknown as Array<{
    id: string; property_address: string | null; close_date: string | null; stage: string
  }>
  const stuckLoans = (stuckLoansRes.data ?? []) as unknown as Array<{
    id: string; property_address: string | null; stage: string
  }>

  const priorities: BriefPriority[] = []

  for (const c of closings.slice(0, 2)) {
    if (priorities.length >= 3) break
    const days = c.close_date ? Math.ceil((new Date(c.close_date).getTime() - Date.now()) / (24 * 60 * 60 * 1000)) : 0
    priorities.push({
      id: `close-${c.id}`,
      title: `Closing in ${days}d: ${c.property_address ?? "transaction"}`,
      body: `Currently in ${c.stage} — confirm CD ready and clear-to-close on file`,
      severity: days <= 2 ? "critical" : days <= 5 ? "high" : "medium",
      // The lender's OWN door to the file (app/lender/underwriting/[transactionId], gated by requireLenderVendorActor).
      // /dashboard/transactions/<id> is the brokerage staff's deal page — a vendor seat is turned away from it.
      ctas: [{ label: "Open closing file", href: `/lender/underwriting/${c.id}` }],
    })
  }

  if (priorities.length < 3 && stuckLoans.length > 0) {
    priorities.push({
      id: `stuck-${stuckLoans[0].id}`,
      title: `${stuckLoans.length} loan${stuckLoans.length === 1 ? "" : "s"} stalled (5+ days)`,
      // Every stalled file by address (it named only the first), and the pipeline page — the CTA linked to this dashboard.
      body: stuckLoans.map((l) => l.property_address ?? "Address not recorded").join("; ") || "Loan files with no recent activity",
      severity: "high",
      ctas: [{ label: "Review pipeline", href: "/lender/pipeline" }],
    })
  }

  const metrics: BriefMetric[] = [
    { label: "Active loans", value: activeCount, href: "/lender/dashboard" },
    { label: "Closing 7d", value: closings.length, href: "/lender/dashboard?filter=closing-soon" },
    { label: "Stalled (5d+)", value: stuckLoans.length, href: "/lender/dashboard?filter=stuck" },
  ]

  const summary = await synthesize("lender", priorities, metrics, { brokerageId: params.brokerageId, userId: params.userId })
  await persistBrief(params.userId, params.brokerageId, today, summary, priorities, metrics)

  return {
    userId: params.userId,
    userType: "lender",
    brokerageId: params.brokerageId,
    briefingDate: today,
    summary,
    priorities,
    metrics,
    generatedAt: new Date().toISOString(),
  }
}

// ─── Vendor Brief ─────────────────────────────────────────────────────────────

export async function generateVendorBrief(params: {
  userId: string
  brokerageId: string
  forceRegenerate?: boolean
}): Promise<UserTypeBrief> {
  const supabase = createServiceClient()
  const today = new Date().toISOString().slice(0, 10)
  const cached = await readCachedBrief(params.userId, today, params.forceRegenerate)
  if (cached) return { ...cached, userType: "vendor" }

  // WAVE 159 ROUND QZ (lane SF) — THIS VENDOR'S OWN JOBS. This brief counted `vendor_assignments` for the whole BROKERAGE
  // ("there is no user→vendor link in the schema … scoped to the brokerage's vendor-deliverable workload") — so a
  // photographer's home said "7 Open jobs" for the lender's and title company's files, and a due-soon line named another
  // vendor's property address. The link exists (user_role_assignments.vendor_id — the same grant the dashboard resolves,
  // lib/auth/role-grants.ts selectVendorGrant), and a vendor's job is its own `vendor_bookings` row (the Jobs page's
  // table). Counted by THE ONE rule the dashboard tiles use (./types.ts vendorJobCounts). A grant or bookings read that
  // fails is said, never shown as a quiet day; nothing is cached for it.
  const { readRoleGrants, selectVendorGrant } = await import("@/lib/auth/role-grants")
  const grants = await readRoleGrants(supabase, params.userId)
  const { grant } = grants.ok ? selectVendorGrant(grants.grants) : { grant: null }
  const vendorId = (grant?.vendor_id as string | null | undefined) ?? null
  let rows: Array<{ id: string; status: string | null; scheduled_date: string | null; service_type: string | null; transactions: { property_address: string | null } | null }> = []
  let readError: string | null = grants.ok ? null : grants.error
  if (!readError && vendorId) {
    const { data, error } = await supabase
      .from("vendor_bookings")
      .select("id, status, scheduled_date, service_type, transactions:transaction_id(property_address)")
      .eq("vendor_id", vendorId)
      .eq("brokerage_id", params.brokerageId)
      .order("created_at", { ascending: false })
      .limit(50)
    if (error) readError = error.message
    else rows = (data ?? []) as unknown as typeof rows
  }
  if (readError) {
    console.error("[vendor brief] own jobs unreadable:", readError)
    return {
      userId: params.userId, userType: "vendor", brokerageId: params.brokerageId, briefingDate: today,
      summary: "Your jobs could not be read just now, so this is not a quiet day — refresh in a moment.",
      priorities: [], metrics: [], generatedAt: new Date().toISOString(),
    }
  }

  const now = new Date()
  const counts = vendorJobCounts(rows, now)
  const todayDay = now.toISOString().slice(0, 10)
  const where = (r: (typeof rows)[number]) => [r.service_type, r.transactions?.property_address].filter(Boolean).join(" · ") || "Job"
  const open = rows.filter((r) => r.status === "booked" || r.status === "confirmed")
  const overdue = open.filter((r) => r.scheduled_date && String(r.scheduled_date).slice(0, 10) < todayDay)
  const awaiting = open.filter((r) => r.status === "booked")

  const priorities: BriefPriority[] = []

  if (counts.overdue > 0) {
    priorities.push({
      id: "overdue",
      title: `${counts.overdue} job${counts.overdue === 1 ? "" : "s"} past the scheduled date`,
      body: overdue.slice(0, 3).map(where).join("; "),
      severity: "critical",
      ctas: [{ label: "Open jobs", href: "/vendor/jobs?filter=overdue" }],
    })
  }

  if (counts.awaitingReply > 0) {
    priorities.push({
      id: "awaiting-reply",
      title: `${counts.awaitingReply} job request${counts.awaitingReply === 1 ? "" : "s"} waiting on your reply`,
      body: awaiting.slice(0, 3).map(where).join("; "),
      severity: "high",
      ctas: [{ label: "Review requests", href: "/vendor/jobs?filter=pending" }],
    })
  }

  if (counts.dueSoon > 0) {
    priorities.push({
      id: "due-soon",
      title: `${counts.dueSoon} job${counts.dueSoon === 1 ? "" : "s"} scheduled this week`,
      body: "See the dates and addresses on your job list.",
      severity: "medium",
      ctas: [{ label: "View jobs", href: "/vendor/jobs" }],
    })
  }

  const metrics: BriefMetric[] = vendorJobBriefMetrics(counts)

  const summary = await synthesize("vendor", priorities, metrics, { brokerageId: params.brokerageId, userId: params.userId })
  await persistBrief(params.userId, params.brokerageId, today, summary, priorities, metrics)

  return {
    userId: params.userId,
    userType: "vendor",
    brokerageId: params.brokerageId,
    briefingDate: today,
    summary,
    priorities,
    metrics,
    generatedAt: new Date().toISOString(),
  }
}

// ─── Internal: shared TC-like brief (used for TC) ─────────────────────────────

async function generateTcLikeBrief(params: {
  userId: string
  brokerageId: string
  userType: string
  forceRegenerate?: boolean
}): Promise<UserTypeBrief> {
  const supabase = createServiceClient()
  const today = new Date().toISOString().slice(0, 10)
  const cached = await readCachedBrief(params.userId, today, params.forceRegenerate)
  if (cached) return { ...cached, userType: params.userType }

  const sevenDaysOut = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)

  // WHICH DEALS ARE THIS COORDINATOR'S — the ONE assignment rule (owner ruling OC-5: a coordinator works only the deals assigned
  // to it; lib/auth/agent-work-oversight.ts resolveAssignedWork — the viewer's ACTIVE transaction_coordinators rows, the deals
  // naming one of them by transactions.coordinator_id or a transaction_assignments row, all inside this tenant).
  //
  // WHAT THIS REPLACED: three reads filtered `coordinator_id = <the viewer's users.id>`. That column FKs
  // transaction_coordinators.id, which is not a users.id (CLAUDE.md §3), so the filter could never match a real assignment and
  // the brief was empty for every coordinator; and the open-interventions read carried no deal and no tenant filter at all —
  // on the service client it read every tenant's. All four reads below are pinned to the tenant AND to the assigned deals.
  //
  // FAIL CLOSED: an assignment that cannot be read is NOT "nothing assigned". The brief then says it could not be read, shows
  // no deal and is not cached, so the next open reads again.
  const { resolveAssignedWork } = await import("@/lib/auth/agent-work-oversight")
  const assigned = await resolveAssignedWork(supabase, { userId: params.userId, brokerageId: params.brokerageId, userType: params.userType })
  const unreadable = (what: string): UserTypeBrief => ({
    userId: params.userId, userType: params.userType, brokerageId: params.brokerageId, briefingDate: today,
    summary: `Your assigned deals could not be read just now (${what}), so nothing is shown rather than a list that may be wrong. Open the closing pipeline, or try again shortly.`,
    priorities: [], metrics: [], generatedAt: new Date().toISOString(),
  })
  if (!assigned.ok) {
    console.error(`[tc-brief] assigned work unreadable for user ${params.userId} in ${params.brokerageId}: ${assigned.error}`)
    return unreadable("your assignments")
  }
  const dealIds = assigned.scope.dealIds

  type Closing = { id: string; property_address: string | null; close_date: string | null }
  type AtRisk = { transaction_id: string; overall_score: number; risk_level: string; transactions: { property_address: string | null } }
  type Intervention = { id: string; transaction_id: string; issue_detected: string | null; severity: string | null }
  let closings: Closing[] = []
  let atRisk: AtRisk[] = []
  let interventions: Intervention[] = []
  let activeCount = 0
  // No assigned deal is a true zero, read from the assignment — the four reads are skipped, never run unfiltered.
  if (dealIds.length > 0) {
    const [closingsRes, atRiskRes, openInterventionsRes, activeTransactionsRes] = await Promise.all([
      supabase
        .from("transactions")
        .select("id, property_address, close_date")
        .eq("brokerage_id", params.brokerageId)
        .in("id", dealIds)
        .gte("close_date", today)
        .lte("close_date", sevenDaysOut)
        .order("close_date", { ascending: true })
        .limit(10),
      supabase
        .from("deal_health_scores")
        .select("transaction_id, overall_score, risk_level, transactions!inner(property_address)")
        .eq("brokerage_id", params.brokerageId)
        .in("transaction_id", dealIds)
        .in("risk_level", ["critical", "at_risk"])
        .order("overall_score", { ascending: true })
        .limit(5),
      supabase
        .from("proactive_interventions")
        .select("id, transaction_id, issue_detected, severity")
        .eq("brokerage_id", params.brokerageId)
        .in("transaction_id", dealIds)
        .eq("resolved", false)
        .order("created_at", { ascending: false })
        .limit(5),
      supabase
        .from("transactions")
        .select("id", { count: "exact", head: true })
        .eq("brokerage_id", params.brokerageId)
        .in("id", dealIds)
        .not("stage", "in", "(closed,cancelled)"),
    ])
    const reads: Array<[string, { message: string } | null]> = [["closings", closingsRes.error], ["deal health", atRiskRes.error], ["open interventions", openInterventionsRes.error], ["active deals", activeTransactionsRes.error]]
    const refused = reads.flatMap(([what, error]) => (error ? [{ what, message: error.message }] : []))
    if (refused.length > 0) {
      console.error(`[tc-brief] reads refused for user ${params.userId} in ${params.brokerageId}: ${refused.map((r) => `${r.what}: ${r.message}`).join("; ")}`)
      return unreadable(refused.map((r) => r.what).join(", "))
    }
    closings = (closingsRes.data ?? []) as unknown as Closing[]
    atRisk = (atRiskRes.data ?? []) as unknown as AtRisk[]
    interventions = (openInterventionsRes.data ?? []) as unknown as Intervention[]
    activeCount = activeTransactionsRes.count ?? 0
  }

  const priorities: BriefPriority[] = []

  for (const r of atRisk.slice(0, 2)) {
    if (priorities.length >= 3) break
    priorities.push({
      id: `tc-risk-${r.transaction_id}`,
      title: `${r.risk_level === "critical" ? "Critical" : "At-risk"}: ${r.transactions.property_address ?? "deal"}`,
      body: `Health score ${Math.round(r.overall_score)}/100 — open interventions panel`,
      severity: r.risk_level === "critical" ? "critical" : "high",
      ctas: [{ label: "Open transaction", href: `/dashboard/transactions/${r.transaction_id}` }],
    })
  }

  if (priorities.length < 3 && closings.length > 0) {
    const next = closings[0]
    const days = next.close_date ? Math.ceil((new Date(next.close_date).getTime() - Date.now()) / (24 * 60 * 60 * 1000)) : 0
    priorities.push({
      id: `tc-close-${next.id}`,
      title: `${closings.length} closing${closings.length === 1 ? "" : "s"} this week`,
      body: `Next: ${next.property_address ?? "property"} in ${days}d`,
      severity: days <= 2 ? "high" : "medium",
      ctas: [{ label: "Open closing pipeline", href: "/dashboard/coordinator" }],
    })
  }

  if (priorities.length < 3 && interventions.length > 0) {
    priorities.push({
      id: `tc-interventions`,
      title: `${interventions.length} open intervention${interventions.length === 1 ? "" : "s"}`,
      body: interventions[0].issue_detected ?? "Open interventions awaiting resolution",
      severity: interventions.some((i) => i.severity === "high") ? "high" : "medium",
      ctas: [{ label: "Resolve interventions", href: "/dashboard/coordinator" }],
    })
  }

  const metrics: BriefMetric[] = [
    { label: "Active txns", value: activeCount, href: "/dashboard/coordinator" },
    { label: "Closings 7d", value: closings.length },
    { label: "At-risk", value: atRisk.length },
    { label: "Open interventions", value: interventions.length },
  ]

  const summary = await synthesize("transaction coordinator", priorities, metrics, { brokerageId: params.brokerageId, userId: params.userId })
  await persistBrief(params.userId, params.brokerageId, today, summary, priorities, metrics)

  return {
    userId: params.userId,
    userType: params.userType,
    brokerageId: params.brokerageId,
    briefingDate: today,
    summary,
    priorities,
    metrics,
    generatedAt: new Date().toISOString(),
  }
}

// ─── Shared helpers ───────────────────────────────────────────────────────────

async function readCachedBrief(
  userId: string,
  today: string,
  forceRegenerate?: boolean
): Promise<Omit<UserTypeBrief, "userType"> | null> {
  if (forceRegenerate) return null
  const supabase = createServiceClient()
  const { data: cached } = await supabase
    .from("ai_daily_briefings")
    .select("*")
    .eq("user_id", userId)
    .eq("briefing_date", today)
    .maybeSingle()
  if (!cached) return null
  const c = cached as unknown as {
    agent_id: string
    brokerage_id: string
    briefing_date: string
    summary: string
    top_priority_actions: BriefPriority[]
    market_pulse: string
    generated_at: string
  }
  return {
    userId: c.agent_id,
    brokerageId: c.brokerage_id,
    briefingDate: c.briefing_date,
    summary: c.summary,
    priorities: c.top_priority_actions ?? [],
    metrics: parseMarketPulse(c.market_pulse),
    generatedAt: c.generated_at,
    cached: true,
  }
}

async function persistBrief(
  userId: string,
  brokerageId: string,
  today: string,
  summary: string,
  priorities: BriefPriority[],
  metrics: BriefMetric[]
): Promise<void> {
  const supabase = createServiceClient()
  await sentinelWrite(supabase, supabase
    .from("ai_daily_briefings")
    .upsert(
      {
        user_id: userId,
        brokerage_id: brokerageId,
        briefing_date: today,
        summary,
        top_priority_actions: priorities,
        market_pulse: JSON.stringify(metrics),
        ai_model_used: "claude-sonnet-routed",
        generated_at: new Date().toISOString(),
      },
      { onConflict: "agent_id,briefing_date" }
    ), { table: "ai_daily_briefings", flow: "ai_daily_briefings_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
}

/** The empty-brief headline per role (keyed by the label each brief passes to synthesize). Each starts with QUIET_DAY_PREFIX
 *  (./types.ts), which the focus card reads so it does not say "nothing new" a second time under it. */
const QUIET_DAY_LINE: Readonly<Record<string, string>> = {
  "compliance officer": "Quiet day — nothing is waiting on a compliance decision. Good time to review policies or upcoming certification renewals.",
  "transaction coordinator": "Quiet day — no deadline or document needs you right now. Good time to get ahead on next week's closings.",
  // It said "Good time to follow up on open pre-approvals" to a lender with none — the quiet line claims nothing it did not read.
  lender: "Quiet day — no loan condition, closing or referral needs you right now.",
  // It advised "update your availability and service area" with nothing to do it with — no screen edits a vendor's
  // availability (it is derived from its bookings). The service areas are offered where they can be acted on: the vendor
  // dashboard's "Update service areas" (wave 159 round QZ, lane TG).
  vendor: "Quiet day — no job or request needs you right now.",
}

async function synthesize(
  userTypeLabel: string,
  priorities: BriefPriority[],
  metrics: BriefMetric[],
  /** Tenant + actor for the AI cost ledger — the same `params.brokerageId` /
   *  `params.userId` each brief already persists against (§4). */
  spendActor: { brokerageId: string | null; userId: string | null } = { brokerageId: null, userId: null },
): Promise<string> {
  if (priorities.length === 0) {
    // The quiet day is said in the ROLE's words: "growth work" is an agent's advice, wrong for a compliance officer or a TC.
    return QUIET_DAY_LINE[userTypeLabel] ?? `Quiet day — nothing critical needs you as ${userTypeLabel} right now.`
  }
  try {
    const { text } = await generateTextRouted({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId,
      feature: "daily_briefing",
      prompt:
        `Write a one-sentence morning summary for a real estate ${userTypeLabel}. ` +
        `Priorities: ${priorities.map((p) => p.title).join(" · ")}. ` +
        `Metrics: ${metrics.map((m) => `${m.label} ${m.value}`).join(" · ")}. ` +
        `Tone: direct, factual, no fluff. Under 25 words.`,
      temperature: 0.4,
      maxTokens: 80,
    })
    return text.trim().replace(/^["']|["']$/g, "")
  } catch {
    return priorities
      .map((p) => p.title)
      .slice(0, 2)
      .join("; ")
  }
}

// TOMBSTONE: local parseMarketPulse merged onto
// lib/intelligence/user-type-briefs/types.ts parseMarketPulseMetrics
// (imported above as `parseMarketPulse`) — §1/§6 SAME BODY census round 3,
// 2026-09-09.
