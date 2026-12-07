"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
// TOMBSTONE: `import { resolveWriteContextForTenant } from "@/lib/platform/acting-context"`
// stood here for generateInvoice, which is gone — see the tombstone at the foot of
// this file. The seam remains the one tenant-resolution vocabulary (§6) and is what
// a future invoice action must gate through; it is simply not imported by anything
// in this file today.
import { resolveModel } from "@/lib/ai/resolve-model"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import { resolveCommissionStructure, type CalculateCommissionInput } from "@/lib/kernel/adapters/financial"
import { getStaffAgentContext } from "@/lib/auth/require-caller"
import {
  createCommissionRecordAction,
  loadAgentProfitLossSummaryAction,
  loadCommissionQueueAction,
} from "@/app/actions/financial-kernel"

// ============================================================================
// AI FINANCIAL MANAGEMENT SYSTEM
// QuickBooks integration, expense tracking, commission management, P&L
// ============================================================================

type CommissionEntry = CalculateCommissionInput

/**
 * Resolves the acting tenant from the SESSION and authorizes a caller-supplied
 * agents.id against it.
 *
 * This file is "use server", so every export below is a reachable HTTP endpoint
 * and `params.agentId` is whatever the caller typed. Deriving the brokerage FROM
 * that id would let the caller pick which tenant to write into — the exact defect
 * fixed in submitQuizAttempt. So the tenant comes from getAgentContext() ONLY,
 * and the named agent is then looked up SCOPED BY that brokerage: a foreign
 * agents.id simply finds nothing and the write is refused.
 *
 * The lookup uses the service client (same convention as
 * app/actions/admin/team-members.ts) because it is an AUTHORIZATION decision,
 * not a tenant read — the agents SELECT policy only admits a fixed list of
 * user_types, so an RLS read would refuse legitimate callers (TC on a colleague's
 * deal) as if the agent were foreign. Scoping by ctx.brokerageId is what makes it
 * safe; the actual row writes stay on the RLS-bound client.
 */
async function resolveAgentTenant(
  agentId: string,
): Promise<{ ok: true; brokerageId: string; userId: string } | { ok: false; error: string }> {
  const ctx = await getStaffAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { ok: false, error: "Unauthorized" }
  }

  const svc = createServiceClient()
  const { data: agent, error } = await svc
    .from("agents")
    .select("id")
    .eq("id", agentId)
    .eq("brokerage_id", ctx.brokerageId)
    .maybeSingle()

  // A refused/failed lookup is NOT "no such agent" — surface it rather than
  // letting a broken read fall through into an untenanted write.
  if (error) return { ok: false, error: error.message }
  if (!agent) return { ok: false, error: "Agent not found in your brokerage" }

  return { ok: true, brokerageId: ctx.brokerageId, userId: ctx.userId }
}

/**
 * AI Expense Categorization and Entry
 * Automatically categorizes expenses and suggests deductions
 */
export async function aiCategorizeExpense(params: {
  agentId: string
  description: string
  amount: number
  vendor?: string
  receiptText?: string
}) {
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  if (!isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }

  // Tenant for the AI cost ledger — SESSION, never `params.agentId` (§4, and
  // the resolveAgentTenant note above says the same thing about writes).
  const spendActor = await getStaffAgentContext()
  const supabase = await createClient()

  try {
    // WAVE 155 (155R2): the sibling exports' gate — this public endpoint ran a paid model with no session check.
    const tenant = await resolveAgentTenant(params.agentId)
    if (!tenant.ok) return { success: false, error: tenant.error }
    // Get agent's expense history for pattern matching
    const { data: recentExpenses } = await supabase
      .from("business_expenses")
      .select("category, description")
      .eq("agent_id", params.agentId)
      .order("created_at", { ascending: false })
      .limit(50)

    // AI categorization
    const { text: categoryAnalysis } = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: resolveModel("openai/gpt-4o-mini"),
      prompt: `You are a real estate expense categorization expert. Categorize this expense.

EXPENSE DETAILS:
- Description: ${params.description}
- Amount: $${params.amount}
- Vendor: ${params.vendor || "Unknown"}
${params.receiptText ? `- Receipt Text: ${params.receiptText}` : ""}

AGENT'S RECENT EXPENSE PATTERNS:
${recentExpenses?.slice(0, 10).map((e: any) => `- ${e.category}: ${e.description}`).join("\n") || "No history"}

REAL ESTATE EXPENSE CATEGORIES:
- Marketing (ads, signs, flyers, open house supplies)
- Technology (software, subscriptions, equipment)
- Transportation (mileage, gas, vehicle maintenance)
- Professional Development (courses, certifications, coaching)
- Office Supplies (printing, stationery)
- Client Entertainment (meals, gifts)
- Licensing & Dues (MLS, association fees, E&O insurance)
- Photography/Staging (professional photos, virtual tours, staging)
- Lead Generation (leads, referral fees)
- Administrative (virtual assistant, office rent)
- Other

Provide JSON:
{
  "category": "category name",
  "subcategory": "more specific if applicable",
  "isDeductible": true/false,
  "deductionPercentage": 100 or partial,
  "deductionNotes": "explanation of tax treatment",
  "suggestedTags": ["tag1", "tag2"],
  "confidence": 0-100,
  "alternativeCategories": ["alt1", "alt2"]
}`,
    })

    let categorization
    try {
      const jsonMatch = categoryAnalysis.match(/\{[\s\S]*\}/)
      categorization = jsonMatch ? JSON.parse(jsonMatch[0]) : { category: "Other" }
    } catch {
      categorization = { category: "Other", isDeductible: true }
    }

    return {
      success: true,
      categorization,
    }
  } catch (error) {
    return handleError(error, "aiCategorizeExpense")
  }
  }; const session = await resolveAgentTenant(params.agentId); if (!session.ok) return act(); return (await ledgerSessionAction({ brokerageId: session.brokerageId, action: "finance.expense.ai_categorize", actor: { type: "user", userId: session.userId }, subject: { type: "agent", id: params.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

// TOMBSTONE (orphan doctrine §1.1 — merge, then delete; wave 152, lane 152D)
// `createExpense` (and its input type `ExpenseEntry`) deleted.
// SURVIVOR: app/actions/financials.ts:logScopedExpense — the ONE business_expenses writer for all three scopes (the
// wave-27 ruling recorded at app/actions/agents.ts, "TOMBSTONE … addAgentExpense").
// Its only caller was app/dashboard/financials/expenses/components/add-expense-dialog.tsx, and that path COULD NOT
// SAVE: the dialog's Title-case categories ("Marketing", "Other" …) reached lib/kernel/financial.ts createExpenseRecord,
// which refused every one of them against its lowercase list. The dialog now saves through the survivor with the one
// category vocabulary (lib/documents/receipt-rules.ts EXPENSE_CATEGORIES).
// MERGED FIRST: the AI category suggestion stays — the dialog still calls aiCategorizeExpense above and folds its label
// onto the vocabulary; `vendor` is carried in the description; the kernel writer's audit-only EXPENSE_CREATED echo now
// runs in the survivor. `transactionId` / `isDeductible` were accepted and never written by this function.

/**
 * Get Expenses
 * Retrieves expense records with optional filters
 */
export async function getExpenses(params?: {
  agentId?: string
  category?: string
  status?: string
  startDate?: string
  endDate?: string
}) {
  const supabase = await createClient()

  try {
    let query = supabase
      .from("business_expenses")
      .select("*")
      .order("expense_date", { ascending: false })

    if (params?.agentId && isValidUUID(params.agentId)) {
      query = query.eq("agent_id", params.agentId)
    }

    if (params?.category) {
      query = query.eq("category", params.category)
    }

    // business_expenses has no status column — filter removed (phantom).

    if (params?.startDate) {
      query = query.gte("expense_date", params.startDate)
    }

    if (params?.endDate) {
      query = query.lte("expense_date", params.endDate)
    }

    const { data: expenses, error } = await query

    if (error) throw error

    return {
      success: true,
      expenses: expenses || [],
    }
  } catch (error) {
    return handleError(error, "getExpenses")
  }
}

/**
 * AI Calculate Commission
 * Uses AI to calculate commission splits with cap tracking
 */
export async function aiCalculateCommission(params: CommissionEntry) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.transactionId)) {
    return { success: false, error: "Invalid agent or transaction ID" }
  }

  const spendActor = await getAgentContext() // Tenant for the AI cost ledger — SESSION, never `params.agentId` (§4).
  const desk = await (await import("@/lib/transactions/role-guard")).requireDealDesk(params.transactionId, undefined, { act: "deal" }); if (!desk.ok) return { success: false, error: desk.error } // X2-05 (lane 159X2): recording a commission is a books act — never the compliance officer's. THE DEAL DESK (wave 156, 156E): before the deal is read, the model is reached or a commission is recorded
  const supabase = await createClient()

  try {
    // Get transaction details
    const { data: transaction } = await supabase
      .from("transactions")
      .select(`
        *,
        listings(address, city, sold_price)
      `)
      .eq("id", params.transactionId)
      .maybeSingle()

    // Get agent's commission structure.
    // pass 12: params.agentId is agents.id (every caller resolves via
    // getAgentContext), so match the agents PK — the old user_id lookup
    // silently returned null and the cap logic never engaged.
    // pass 13 CONSOLIDATION: cap state is owned by agent_cap_tracking (the
    // CapProgressBar, CDA portal, commission waterfall and kernel all key on
    // it) — the agents cap-progress column was a second drifting ledger; read the
    // canonical row here and let the kernel's createCommissionRecord own the
    // ratchet (it already updates cap_paid_to_date).
    const [{ data: agentProfile }, { data: capRow }] = await Promise.all([
      supabase
        .from("agents")
        .select("commission_split, brokerage_id")
        .eq("id", params.agentId)
        .maybeSingle(),
      supabase
        .from("agent_cap_tracking")
        .select("cap_amount, cap_paid_to_date")
        .eq("agent_id", params.agentId)
        .maybeSingle(),
    ])

    // Calculate commission breakdown
    const grossCommission = params.grossCommission

    const resolvedStructure = await resolveCommissionStructure(params)
    const agentSplit = resolvedStructure.splitPercentage

    if (!agentSplit) {
      throw new Error("[ai-financial-management] Cannot resolve agent split — no profile configured")
    }
    const brokerageFee = params.brokerageFee || 0
    const franchiseFee = params.franchiseFee || 0

    let additionalFeesTotal = 0
    const feeBreakdown: any[] = []

    // Standard fees
    if (brokerageFee > 0) {
      feeBreakdown.push({ name: "Brokerage Fee", amount: brokerageFee, type: "flat" })
      additionalFeesTotal += brokerageFee
    }

    if (franchiseFee > 0) {
      const franchiseAmount = grossCommission * (franchiseFee / 100)
      feeBreakdown.push({ name: "Franchise Fee", amount: franchiseAmount, type: "percentage" })
      additionalFeesTotal += franchiseAmount
    }

    // Custom additional fees
    if (params.additionalFees) {
      for (const fee of params.additionalFees) {
        feeBreakdown.push({ name: fee.name, amount: fee.amount, type: "flat" })
        additionalFeesTotal += fee.amount
      }
    }

    // Calculate split
    const brokerageShare = grossCommission * ((100 - agentSplit) / 100)
    const agentGross = grossCommission * (agentSplit / 100)
    const agentNet = agentGross - additionalFeesTotal

    // Check cap status (canonical agent_cap_tracking ledger)
    let cappedAmount = 0
    if (capRow?.cap_amount && capRow?.cap_paid_to_date != null) {
      const remainingToCap = capRow.cap_amount - capRow.cap_paid_to_date
      if (remainingToCap <= 0) {
        // Agent is capped, gets 100%
        cappedAmount = brokerageShare
      }
    }

    const finalAgentNet = agentNet + cappedAmount

    // AI Tax Estimation
    const { text: taxAnalysis } = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: resolveModel("openai/gpt-4o-mini"),
      prompt: `Estimate tax liability for this real estate commission.

COMMISSION DETAILS:
- Gross Commission: $${grossCommission.toLocaleString()}
- Agent Net: $${finalAgentNet.toLocaleString()}
- State: ${transaction?.listings?.city ? "Check state" : "Unknown"}

Provide JSON with tax estimates:
{
  "estimatedSelfEmploymentTax": number,
  "estimatedFederalTax": number,
  "estimatedStateTax": number,
  "totalEstimatedTax": number,
  "recommendedQuarterlyPayment": number,
  "taxSavingTips": ["tip1", "tip2"]
}`,
    })

    let taxEstimate
    try {
      const jsonMatch = taxAnalysis.match(/\{[\s\S]*\}/)
      taxEstimate = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      taxEstimate = { totalEstimatedTax: finalAgentNet * 0.3 }
    }

    // Save commission record
      const commissionResult = await createCommissionRecordAction({
      agentId: params.agentId,
      transactionId: params.transactionId,
      grossCommission,
      splitPercentage: agentSplit,
      brokerageFee: params.brokerageFee,
      franchiseFee: params.franchiseFee,
      additionalFees: params.additionalFees,
    })

    if (!commissionResult.success || !commissionResult.data) {
      throw new Error(commissionResult.error || "Failed to create commission record")
    }

    const commission = commissionResult.data

    // pass 13 CONSOLIDATION: the cap ratchet is OWNED by the kernel's
    // createCommissionRecord (agent_cap_tracking.cap_paid_to_date, updated in
    // the call above) — the old agents cap-progress update here was a second
    // ledger advancing in parallel and has been removed (keep-one verdict).

    // Sync to QuickBooks. pass 12: `commission` is the kernel's camelCase result
    // (id/grossCommission/agentNet…), NOT a DB row — the old call passed it raw so
    // agent_id/gross_commission/agent_net were all undefined and the sync was dead.
    // WAVE 159 (lane 159A1 — review finding R2A-02): the books and the answer carry the KERNEL's figures, not this file's
    // estimate. `finalAgentNet` above was computed on agent_cap_tracking alone (a counter the agent and their team lead can
    // write), so a forged counter reached QuickBooks as the agent's net even after the kernel refused to waive the share. The
    // kernel derives the cap from the posted records (lib/commission/cap-resolver.ts deriveCapPosition); the estimate above
    // stays an estimate (the tax prompt only).
    await syncCommissionToQuickBooks({
      id: commission.id,
      agent_id: params.agentId,
      gross_commission: grossCommission,
      agent_net: commission.agentNet,
    })

    revalidatePath("/financials")

    return {
      success: true,
      commission: {
        grossCommission,
        agentSplit,
        brokerageShare,
        agentGross,
        feesTotal: additionalFeesTotal,
        feeBreakdown,
        cappedAmount: commission.cappedAmount,
        agentNet: commission.agentNet,
        capNote: commission.capNote ?? null,
        taxEstimate,
      },
      commissionId: commission.id,
    }
  } catch (error) {
    return handleError(error, "aiCalculateCommission")
  }
}

/**
 * AI Profit & Loss Report Generator
 */
export async function aiGenerateProfitLossReport(params: {
  agentId: string
  startDate: string
  endDate: string
  includeProjections?: boolean
}) {
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  if (!isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }

  const supabase = await createClient()

  try {
    // Tenant comes from the session; params.agentId is authorized against it.
    const tenant = await resolveAgentTenant(params.agentId)
    if (!tenant.ok) {
      return { success: false, error: tenant.error }
    }

    // Get all income for period
  const summaryResult = await loadAgentProfitLossSummaryAction({
  agentId: params.agentId,
})

if (!summaryResult.success || !summaryResult.data) {
  throw new Error(summaryResult.error || "Failed to load agent financial summary")
}

const summary = summaryResult.data

const { data: expenses } = await supabase
  .from("business_expenses")
  .select("category, amount")
  .eq("agent_id", params.agentId)
  .gte("expense_date", params.startDate)
  .lte("expense_date", params.endDate)

const totalIncome = summary.totalIncome

const totalExpenses =
  typeof summary.totalExpenses === "number"
    ? summary.totalExpenses
    : expenses?.reduce((sum: number, e: any) => sum + (e.amount || 0), 0) || 0

const netProfit =
  typeof summary.netProfit === "number"
    ? summary.netProfit
    : totalIncome - totalExpenses

const transactionCount = summary.closedTransactions

    const expensesByCategory: Record<string, number> = {}
    expenses?.forEach((e: any) => {
      expensesByCategory[e.category] = (expensesByCategory[e.category] || 0) + e.amount
    })

    // business_expenses has no is_deductible/deduction_percentage columns — treat all
    // recorded business expenses as fully deductible.
    const deductibleExpenses =
      expenses?.reduce((sum: number, e: any) => sum + (e.amount || 0), 0) || 0
    
    // AI Analysis and Projections
    const { text: financialAnalysis } = await generateText({
      brokerageId: tenant.brokerageId,
      model: resolveModel("openai/gpt-4o"),
      prompt: `Analyze this real estate agent's financial performance and provide insights.

PERIOD: ${params.startDate} to ${params.endDate}

INCOME:
- Total Commissions: $${totalIncome.toLocaleString()}
- Number of Transactions: ${transactionCount}
- Average Commission: $${transactionCount ? (totalIncome / transactionCount).toLocaleString() : 0}

EXPENSES BY CATEGORY:
${Object.entries(expensesByCategory)
  .map(([cat, amt]) => `- ${cat}: $${(amt as number).toLocaleString()}`)
  .join("\n")}

TOTALS:
- Total Expenses: $${totalExpenses.toLocaleString()}
- Deductible Expenses: $${deductibleExpenses.toLocaleString()}
- Net Profit: $${netProfit.toLocaleString()}
- Profit Margin: ${totalIncome > 0 ? ((netProfit / totalIncome) * 100).toFixed(1) : 0}%

Provide comprehensive analysis:
{
  "performanceSummary": "2-3 sentence summary",
  "healthScore": 0-100,
  "keyMetrics": {
    "profitMargin": number,
    "expenseRatio": number,
    "avgTransactionValue": number
  },
  "topExpenseCategories": [{"category": "name", "amount": number, "percentOfTotal": number}],
  "taxProjection": {
    "estimatedTaxableIncome": number,
    "estimatedTaxLiability": number,
    "effectiveTaxRate": number,
    "quarterlyPaymentSuggestion": number
  },
  "recommendations": [
    {"area": "area", "suggestion": "suggestion", "potentialSavings": number}
  ],
  "yearEndProjection": {
    "projectedIncome": number,
    "projectedExpenses": number,
    "projectedProfit": number
  },
  "benchmarkComparison": {
    "vsAverageAgent": "above|at|below",
    "notes": "comparison notes"
  }
}`,
    })

    let analysis
    try {
      const jsonMatch = financialAnalysis.match(/\{[\s\S]*\}/)
      analysis = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      analysis = { performanceSummary: "Analysis unavailable" }
    }

    // Save report
    const { data: report, error } = await supabase
      .from("financial_reports")
      .insert({
        agent_id: params.agentId,
        // STAMP: a P&L is the agent's own book inside one brokerage. Left NULL it
        // satisfies the tenant policy for EVERY brokerage, publishing this agent's
        // income and expense breakdown to every signed-in user on the platform.
        brokerage_id: tenant.brokerageId,
        report_type: "profit_loss",
        period_start: params.startDate,
        period_end: params.endDate,
        total_income: totalIncome,
        total_expenses: totalExpenses,
        net_profit: netProfit,
        expenses_by_category: expensesByCategory,
        deductible_expenses: deductibleExpenses,
        ai_analysis: analysis,
        generated_at: new Date().toISOString(),
      })
      .select()
      .maybeSingle()

    if (error) throw error

    revalidatePath("/financials")

    return {
      success: true,
      report: {
        period: { start: params.startDate, end: params.endDate },
                income: {
          total: totalIncome,
          transactionCount,
          averageCommission: transactionCount ? totalIncome / transactionCount : 0,
        },
        expenses: {
          total: totalExpenses,
          byCategory: expensesByCategory,
          deductible: deductibleExpenses,
        },
        netProfit,
        profitMargin: totalIncome > 0 ? (netProfit / totalIncome) * 100 : 0,
        analysis,
      },
      reportId: report.id,
    }
  } catch (error) {
    return handleError(error, "aiGenerateProfitLossReport")
  }
  }; const session = await resolveAgentTenant(params.agentId); if (!session.ok) return act(); return (await ledgerSessionAction({ brokerageId: session.brokerageId, action: "finance.pl_report.ai_generate", actor: { type: "user", userId: session.userId }, subject: { type: "agent", id: params.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

/**
 * QuickBooks Sync Functions
 */
async function syncCommissionToQuickBooks(commission: any) {
  // REAL egress (keep-one): the old body built a QBO payload, logged
  // quickbooks_sync_log 'in_progress' and returned synced:true WITHOUT calling
  // Intuit — a stub that fed permanent silent-gap alarms. Commissions ARE
  // brokerage revenue, so they post through the ONE accounting egress with an
  // honest accounting_sync_log lifecycle (completed/failed, or no row when
  // QuickBooks isn't connected). quickbooks_sync_log is retired.
  const supabase = await createClient()
  const { data: agent } = await supabase
    .from("agents")
    .select("brokerage_id")
    .eq("id", commission.agent_id)
    .maybeSingle()
  if (!agent?.brokerage_id) return { synced: false }

  const { data: integration } = await supabase
    .from("integration_credentials")
    .select("id, webhook_url")
    .eq("brokerage_id", agent.brokerage_id)
    .eq("provider_name", "quickbooks")
    .eq("is_active", true)
    .maybeSingle()
  if (!integration) return { synced: false }

  const { pushCommissionToAccounting } = await import("@/lib/finance/accounting-egress")
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const outcome = await pushCommissionToAccounting(svc, {
    brokerageId: agent.brokerage_id,
    grossCommission: Number(commission.gross_commission) || 0,
    description: `Commission ${commission.id ?? ""}`.trim(),
    qbCustomerRef: null, // mapped per-tenant on the connection; unmapped fails honestly into the sync-errors UI
    commissionId: typeof commission.id === "string" ? commission.id : null,
  })
  return { synced: outcome.success, error: outcome.error }
}



/**
 * AI Budget Planner
 * Creates smart budgets based on historical data and goals
 */
export async function aiCreateBudget(params: {
  agentId: string
  year: number
  incomeGoal?: number
}) {
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  if (!isValidUUID(params.agentId)) {
    return { success: false, error: "Invalid agent ID" }
  }

  const supabase = await createClient()

  try {
    // Tenant comes from the session; params.agentId is authorized against it.
    const tenant = await resolveAgentTenant(params.agentId)
    if (!tenant.ok) {
      return { success: false, error: tenant.error }
    }

    // Get historical data
    const lastYear = params.year - 1
    const { data: lastYearExpenses } = await supabase
      .from("business_expenses")
      .select("category, amount")
      .eq("agent_id", params.agentId)
      .gte("expense_date", `${lastYear}-01-01`)
      .lte("expense_date", `${lastYear}-12-31`)

    const { data: lastYearCommissions } = await supabase
      .from("agent_commissions")
      .select("agent_commission")
      .eq("agent_id", params.agentId)
      .gte("created_at", `${lastYear}-01-01`)
      .lte("created_at", `${lastYear}-12-31`)

    const lastYearIncome = lastYearCommissions?.reduce((sum: number, c: any) => sum + (c.agent_commission || 0), 0) || 0
    const lastYearTotalExpenses = lastYearExpenses?.reduce((sum: number, e: any) => sum + (e.amount || 0), 0) || 0

    // Categorize last year's expenses
    const expensesByCategory: Record<string, number> = {}
    lastYearExpenses?.forEach((e: any) => {
      expensesByCategory[e.category] = (expensesByCategory[e.category] || 0) + e.amount
    })

    // AI Budget Generation
    const { text: budgetPlan } = await generateText({
      brokerageId: tenant.brokerageId,
      model: resolveModel("openai/gpt-4o"),
      prompt: `Create a smart budget plan for a real estate agent.

HISTORICAL DATA (${lastYear}):
- Total Income: $${lastYearIncome.toLocaleString()}
- Total Expenses: $${lastYearTotalExpenses.toLocaleString()}
- Profit: $${(lastYearIncome - lastYearTotalExpenses).toLocaleString()}

EXPENSES BY CATEGORY:
${Object.entries(expensesByCategory)
  .map(([cat, amt]) => `- ${cat}: $${(amt as number).toLocaleString()}`)
  .join("\n")}

INCOME GOAL FOR ${params.year}: $${(params.incomeGoal || lastYearIncome * 1.2).toLocaleString()}

Create a detailed budget with monthly allocations:
{
  "annualBudget": {
    "projectedIncome": number,
    "targetProfit": number,
    "targetProfitMargin": number
  },
  "categoryBudgets": [
    {
      "category": "category name",
      "annualBudget": number,
      "monthlyBudget": number,
      "lastYearSpent": number,
      "changeFromLastYear": "percentage",
      "rationale": "why this amount"
    }
  ],
  "monthlyBreakdown": [
    {"month": "January", "expectedIncome": number, "budgetedExpenses": number}
  ],
  "savingsRecommendations": [
    {"category": "name", "currentSpend": number, "suggestedBudget": number, "savingsTip": "tip"}
  ],
  "investmentRecommendations": [
    {"area": "name", "suggestedInvestment": number, "expectedROI": "description"}
  ],
  "emergencyFund": {
    "recommended": number,
    "monthsOfExpenses": number
  },
  "taxSetAside": {
    "percentage": number,
    "monthlyAmount": number,
    "quarterlyPayment": number
  }
}`,
    })

    let budget
    try {
      const jsonMatch = budgetPlan.match(/\{[\s\S]*\}/)
      budget = jsonMatch ? JSON.parse(jsonMatch[0]) : {}
    } catch {
      budget = { annualBudget: { projectedIncome: params.incomeGoal || lastYearIncome * 1.2 } }
    }

    // Save budget
    const { data: savedBudget, error } = await supabase
      .from("budgets")
      .insert({
        agent_id: params.agentId,
        // STAMP: a budget is one agent's income plan and category spend inside one
        // brokerage. Left NULL it satisfies the tenant policy for EVERY brokerage —
        // and the policy carries the same NULL escape on UPDATE and DELETE, so a
        // competing brokerage could read, rewrite or drop this agent's plan.
        brokerage_id: tenant.brokerageId,
        year: params.year,
        income_goal: params.incomeGoal || lastYearIncome * 1.2,
        budget_data: budget,
        created_at: new Date().toISOString(),
      })
      .select()
      .maybeSingle()

    if (error) throw error

    revalidatePath("/financials")

    return {
      success: true,
      budget,
      budgetId: savedBudget.id,
    }
  } catch (error) {
    return handleError(error, "aiCreateBudget")
  }
  }; const session = await resolveAgentTenant(params.agentId); if (!session.ok) return act(); return (await ledgerSessionAction({ brokerageId: session.brokerageId, action: "finance.budget.ai_create", actor: { type: "user", userId: session.userId }, subject: { type: "agent", id: params.agentId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
}

/**
 * Get Commission Records
 * Retrieves commission records with optional filters
 */
export async function getCommissionRecords(params?: {
  brokerageId?: string
  agentId?: string
  transactionId?: string
  status?: string
  startDate?: string
  endDate?: string
}) {
  try {
    if (!params?.brokerageId || !isValidUUID(params.brokerageId)) {
      return { success: false, error: "Valid brokerageId is required" }
    }

    const queueResult = await loadCommissionQueueAction({
      brokerageId: params.brokerageId,
    })

    if (!queueResult.success || !queueResult.data) {
      throw new Error(queueResult.error || "Failed to load commission queue")
    }

    let commissions = queueResult.data

    if (params.agentId && isValidUUID(params.agentId)) {
      commissions = commissions.filter((c: any) => c.agentId === params.agentId)
    }

    if (params.transactionId && isValidUUID(params.transactionId)) {
      commissions = commissions.filter((c: any) => c.transactionId === params.transactionId)
    }

    if (params.status) {
      commissions = commissions.filter((c: any) => c.status === params.status)
    }

if (params.startDate) {
  const startDate = params.startDate
  commissions = commissions.filter((c: any) => {
    const createdAt = c.createdAt || c.created_at
    return createdAt ? createdAt >= startDate : true
  })
}

if (params.endDate) {
  const endDate = params.endDate
  commissions = commissions.filter((c: any) => {
    const createdAt = c.createdAt || c.created_at
    return createdAt ? createdAt <= endDate : true
  })
}

    return {
      success: true,
      commissions,
    }
  } catch (error) {
    return handleError(error, "getCommissionRecords")
  }
}

/**
 * Track Deposit
 * Records earnest money deposits with compliance tracking
 */
export async function trackDeposit(params: {
  agentId: string
  transactionId: string
  amount: number
  depositType: "earnest_money" | "option_fee" | "additional_deposit"
  receivedDate: string
  dueDate?: string
  escrowCompany?: string
  checkNumber?: string
  notes?: string
}) {
  if (!isValidUUID(params.agentId) || !isValidUUID(params.transactionId)) {
    return { success: false, error: "Invalid agent or transaction ID" }
  }
  // THE DEAL DESK (wave 156, lane 156E — lib/transactions/role-guard.ts requireDealDesk). Escrow money on ONE deal: the deal id
  // was never checked here at all — a deposit (and its escrow-delivery obligation) could be filed in this tenant against any
  // deal id, another tenant's included, by any seat with an agents row to name. The seat must WORK this deal.
  // X2-05 (lane 159X2): an escrow deposit is a money act on the deal — the compliance officer's review reach is refused.
  const desk = await (await import("@/lib/transactions/role-guard")).requireDealDesk(params.transactionId, undefined, { act: "deal" })
  if (!desk.ok) return { success: false, error: desk.error }

  const supabase = await createClient()

  try {
    // Tenant comes from the session, never from params.agentId — this dialog is
    // opened from the transaction page and passes the TRANSACTION'S agent (a TC or
    // broker records deposits on a colleague's deal), so the id stays in the
    // signature and is authorized against the session brokerage instead.
    const tenant = await resolveAgentTenant(params.agentId)
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
    if (!tenant.ok) {
      return { success: false, error: tenant.error }
    }

    // Create deposit record
    const { data: deposit, error } = await supabase
      .from("deposits")
      .insert({
        agent_id: params.agentId,
        transaction_id: params.transactionId,
        // STAMP: escrow money. Left NULL this row is readable, editable AND
        // deletable by every signed-in user of every other brokerage — including
        // the amount, escrow company and check number.
        brokerage_id: tenant.brokerageId,
        amount: params.amount,
        deposit_type: params.depositType,
        received_date: params.receivedDate,
        due_date: params.dueDate,
        escrow_company: params.escrowCompany,
        check_number: params.checkNumber,
        notes: params.notes,
        status: "received",
        created_at: new Date().toISOString(),
      })
      .select()
      .maybeSingle()

    if (error) throw error

    // Create compliance task for deposit delivery.
    // The insert error is now READ: this row IS the escrow-delivery obligation, and
    // the bare await swallowed a refusal — the deposit landed while the duty to
    // deliver it silently never existed.
    const { error: complianceError } = await supabase.from("compliance_tasks").insert({
      agent_id: params.agentId,
      transaction_id: params.transactionId,
      // STAMP: same tenant as the deposit it tracks. Left NULL the obligation is
      // visible to — and deletable by — every other brokerage on the platform.
      brokerage_id: tenant.brokerageId,
      task_type: "deposit_delivery",
      description: `Deliver ${params.depositType} of $${params.amount.toLocaleString()} to escrow`,
      due_date: params.dueDate || new Date(new Date(params.receivedDate).getTime() + 3 * 24 * 60 * 60 * 1000).toISOString(),
      status: "pending",
      created_at: new Date().toISOString(),
    })

    if (complianceError) throw complianceError

    revalidatePath("/financials")
    revalidatePath("/dashboard/transactions")

    return {
      success: true,
      deposit,
    }
    }; if (!tenant.ok) return act(); return (await ledgerSessionAction({ brokerageId: tenant.brokerageId, action: "finance.deposit.record", actor: { type: "user", userId: tenant.userId }, subject: { type: "transaction", id: params.transactionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>>
  } catch (error) {
    return handleError(error, "trackDeposit")
  }
}

// ============================================================================
// WORKFLOW OS — generate invoice draft document
// ============================================================================
//
// TOMBSTONE (orphan doctrine §1.3 — the functionality lives elsewhere).
// `export async function generateInvoice(params: { brokerageId, contactId,
// agentUserId, transactionId, documentId, lineItems, invoicePurpose })` stood here.
// It MOVED, name and all — this is not a deletion and no capability was dropped.
//
// SURVIVOR: lib/finance/invoice-draft.ts:generateInvoice — same name, same job,
// carrying the whole capability plus the research behind this move. LIVE CALLER:
// lib/workflow/adapters/draft-document.ts:115 (docType === "invoice").
//
// WHY IT WENT, since a deletion must name its reason as well as its survivor:
//   · It was NOT a browsing user's endpoint and never had been. Its only caller in
//     the entire tree was the CRON workflow adapter, reached through a dynamic
//     `import()`. No UI, no route, no cron entry of its own.
//   · Because of that it was BROKEN in exactly the way §4 predicts. It built its
//     own cookie (RLS) client, and a workflow step has no session — so
//     `current_user_brokerage_id()` was NULL, the `documents` UPDATE matched
//     nothing, the bare `await` swallowed the refusal (supabase-js RESOLVES one),
//     and it returned success:true over a document it had not written. Every
//     AI-drafted invoice in a sequence was a silent no-op.
//   · Its `brokerageId` parameter — the reason it was flagged as an IDOR — was
//     INERT: declared once in the type and read by nothing. It governed no row and
//     could not be exploited. §1 says build the missing half, so the survivor makes
//     it load-bearing: it scopes the documents write and books the AI spend, which
//     lib/ai/models.ts logs only when a brokerageId is present (both calls here had
//     none, so every invoice draft was AI spend that reached no ledger).
//
// Being `"use server"`, this export was a public HTTP endpoint for a function no UI
// called. Keeping it as a session-gated wrapper for a hypothetical future button
// would have left an ungated-by-need endpoint standing and an orphan export behind
// it. When a UI does want to draft an invoice, it adds its own action that gates
// through lib/platform/acting-context.ts:resolveWriteContextForTenant and calls the
// survivor — one import, no capability lost.
