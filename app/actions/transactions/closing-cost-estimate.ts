"use server"

/**
 * THE DETERMINISTIC CLOSING-COST ESTIMATE FOR A DEAL (wave 157, lane 157O.3 — owner D25 merge-before-retire; D02 "amounts from
 * verified contractual terms or labeled scenario inputs; never fabricate rates").
 *
 * WHY: the deal page's "Closing Cost Estimate" card and the per-line actual input (ClosingCostActualInput) stand on
 * cost_breakdown_tracking, and its ONLY writer was app/actions/transactions.ts generateCostBreakdown — a MODEL-AUTHORED money
 * estimate (a prompt returning JSON amounts), uncalled. Retiring it without this would leave the card and the actual-entry
 * door with no writer (CLAUDE.md §1: every deletion names its survivor). This is that survivor's deal-level writer:
 *   · the figures are the DEAL's recorded price (transactions.purchase_price) or the person's labeled scenario price, plus the
 *     cost lines the person enters from their quotes / Loan Estimate — run through the ONE deterministic engine
 *     (lib/calculators/engine.ts runCalculator "closing_cost_estimate"); no model, no invented rate, no default amount;
 *   · a refusal names exactly what is missing (the engine's own refusal), and nothing is written;
 *   · re-running REPLACES the side's open estimate lines (status 'estimated', no actual recorded) — an entered actual is the
 *     settlement statement's fact and is never touched;
 *   · the caller is on the deal desk (lib/transactions/role-guard.ts decideDealDesk — the same gate every deal door uses), the
 *     tenant is the SESSION's, every write is tenant-pinned and counted, and the save leaves ONE receipt
 *     (transaction.closing_cost_estimate.save).
 */
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { createServiceClient } from "@/lib/supabase/service"

const COST_KEYS = ["lenderFees", "titleInsurance", "settlementFees", "recordingFees", "prepaidsEscrows", "inspections", "otherCosts"] as const
type ClosingCostEstimateInput = {
  transactionId: string
  /** Defaults to the deal's own side (deal_type 'seller' → seller, otherwise buyer). */
  side?: "buyer" | "seller"
  /** A labeled SCENARIO price; when omitted the deal's recorded purchase_price is used. */
  scenarioPrice?: number | null
  /** The person's own transfer-tax figure; omitted → no transfer tax line (never a guessed statute). */
  transferTaxAmount?: number | null
} & Partial<Record<(typeof COST_KEYS)[number], number | null>>

type ClosingCostEstimateResult =
  | { ok: true; written: number; replaced: number; total: number; priceBasis: "deal_record" | "scenario"; engineVersion: string }
  | { ok: false; error: string; missing?: string[] }

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export async function saveClosingCostEstimateAction(input: ClosingCostEstimateInput): Promise<ClosingCostEstimateResult> {
  if (!input?.transactionId || !UUID.test(input.transactionId)) return { ok: false, error: "Invalid transaction ID" }
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.userId) return { ok: false, error: "Not authenticated" }
  if (!ctx.brokerageId) return { ok: false, error: "Your account is not linked to a brokerage yet." }
  const { decideDealDesk } = await import("@/lib/transactions/role-guard")
  const desk = await decideDealDesk({ userId: ctx.userId, role: ctx.userType ?? "", brokerageId: ctx.brokerageId, transactionId: input.transactionId })
  if (!desk.allowed) return { ok: false, error: desk.reason }
  const brokerageId = ctx.brokerageId

  const svc = createServiceClient()
  const { data: txn, error: txnError } = await svc
    .from("transactions").select("id, deal_type, purchase_price").eq("id", input.transactionId).eq("brokerage_id", brokerageId).maybeSingle()
  if (txnError) return { ok: false, error: `Could not read the deal: ${txnError.message}` }
  if (!txn) return { ok: false, error: "Deal not found in your brokerage" }

  const side: "buyer" | "seller" = input.side ?? ((txn as { deal_type?: string | null }).deal_type === "seller" ? "seller" : "buyer")
  const recordedPrice = Number((txn as { purchase_price?: unknown }).purchase_price)
  const scenario = typeof input.scenarioPrice === "number" && Number.isFinite(input.scenarioPrice) && input.scenarioPrice > 0 ? input.scenarioPrice : null
  const price = scenario ?? (Number.isFinite(recordedPrice) && recordedPrice > 0 ? recordedPrice : null)
  if (price === null) return { ok: false, error: "This deal has no recorded price — enter a scenario price to estimate against.", missing: ["price"] }

  const values: Record<string, unknown> = { side, price }
  for (const k of COST_KEYS) {
    const v = input[k]
    if (typeof v === "number" && Number.isFinite(v)) values[k] = v
  }
  const tt = input.transferTaxAmount
  values.includeTransferTax = typeof tt === "number" && Number.isFinite(tt) ? "yes" : "no"
  if (values.includeTransferTax === "yes") values.transferTaxAmount = tt

  const { runCalculator } = await import("@/lib/calculators/engine")
  const outcome = runCalculator("closing_cost_estimate", values, { audience: "internal", jurisdiction: null })
  if (!outcome.ok) {
    const missing = [...outcome.missing.map((m) => m.message), ...outcome.refused.map((r) => `${r.label} ${r.reason}`)]
    return { ok: false, error: missing.join("; ") || "The estimate could not be computed from these figures.", missing }
  }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const out = await ledgerSessionAction({
    brokerageId, action: "transaction.closing_cost_estimate.save", actor: { type: "user", userId: ctx.userId, agentId: ctx.agentId ?? null },
    subject: { type: "transaction", id: input.transactionId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED",
    detail: { side, price_basis: scenario !== null ? "scenario" : "deal_record", lines: outcome.lines.length, engine: outcome.engineVersion },
  }, async (): Promise<ClosingCostEstimateResult> => {
    // Replace only the side's OPEN estimate lines — an actual recorded from the settlement statement is never touched.
    const { data: removed, error: removeError } = await svc
      .from("cost_breakdown_tracking").delete()
      .eq("transaction_id", input.transactionId).eq("brokerage_id", brokerageId).eq("party", side).eq("status", "estimated").is("actual_amount", null)
      .select("id")
    if (removeError) return { ok: false, error: `Could not replace the earlier estimate: ${removeError.message}` }
    const rows = outcome.lines.map((l) => ({
      brokerage_id: brokerageId,
      transaction_id: input.transactionId,
      cost_category: `${side}_closing`,
      item_name: l.label,
      estimated_amount: l.amount,
      party: side,
      status: "estimated",
    }))
    const { data: inserted, error: insertError } = await svc.from("cost_breakdown_tracking").insert(rows).select("id")
    if (insertError) return { ok: false, error: `The estimate was not saved: ${insertError.message}` }
    const written = Array.isArray(inserted) ? inserted.length : 0
    if (written !== rows.length) return { ok: false, error: `Only ${written} of ${rows.length} estimate lines were saved.` }
    return {
      ok: true, written, replaced: Array.isArray(removed) ? removed.length : 0,
      total: typeof outcome.outputs.total === "number" ? outcome.outputs.total : outcome.lines.reduce((s, l) => s + l.amount, 0),
      priceBasis: scenario !== null ? "scenario" : "deal_record", engineVersion: outcome.engineVersion,
    }
  })
  if ("ok" in (out as object)) return out as ClosingCostEstimateResult
  return { ok: false, error: (out as { error?: string }).error ?? "The estimate was not saved." }
}
