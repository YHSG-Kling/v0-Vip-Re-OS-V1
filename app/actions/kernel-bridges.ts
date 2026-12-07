"use server"

// app/actions/kernel-bridges.ts
//
// THIN "use server" WRAPPERS over lib/kernel and lib/documents capabilities that
// a CLIENT component cannot import directly.
//
// Named for what they are, not for the bug that surfaced them: each of these
// existed as a complete server-side capability with no callable path from the
// browser, so the control that should have invoked it sat inert. The wrapper IS
// the missing middle.
//
// Every one authorises FIRST (portal contact access / brokerage scope) and only
// then reaches for the service client — the wrapper must not become a way around
// the gate the capability was relying on.

/**
 * THE MISSING MIDDLE, server side.
 *
 * Two capabilities in this codebase were complete and reachable from NOTHING,
 * because the only surfaces that want them are CLIENT components while the
 * capability itself lives behind a server-only module. There was no defect in
 * either end — only the absence of a callable seam between them:
 *
 *   · netSheetPdfSpec (lib/documents/client-pdf) + produceClientDocument's
 *     "net_sheet" document type. The branch existed in the union and no caller
 *     ever selected it, so the seller portal's "Download Net Sheet PDF" button
 *     had no handler at all and the seller left with nothing on paper.
 *
 *   · previewQrAsset (lib/kernel/marketing) — a KERNEL function, not a server
 *     action, with zero callers anywhere. The mobile open-house panel's "QR
 *     Code" button rendered for every event that HAD a qr_code_id and did
 *     nothing when tapped, so the agent at the door could not put the sign-in
 *     code in front of a visitor.
 *
 * Both wrappers are thin on purpose: authorize, resolve tenant scope, call the
 * real thing, return exactly what it returned. Neither invents a number, a
 * fallback, or a success.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { requireContactAccess } from "@/lib/portal/require-contact-access"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { netSheetPdfSpec } from "@/lib/documents/client-pdf"
import { resolvePdfBrand, produceClientDocument } from "@/lib/documents/client-document-producer"
import { previewQrAsset } from "@/lib/kernel/marketing"

/**
 * One priced scenario off the portal net-sheet calculator. The figures are the
 * ones the seller is looking at on screen — this action does no arithmetic of
 * its own, so the PDF and the screen can never disagree.
 */
interface NetSheetScenarioInput {
  label: string
  salePrice: number
  /** WAVE 158 (158F follow-up): null = NOT PROVIDED (printed "not provided", never $0). */
  commission: number | null
  closingCosts: number | null
  mortgagePayoff?: number | null
  other?: number | null
  netProceeds: number
  /** The producer's qualifier for netProceeds (lib/offers/net-sheet-calc.ts sellerProceedsLabel). */
  proceedsLabel?: string | null
  notProvided?: string[] | null
}

/**
 * WAVE 159 (lane 159C): the estimated closing cost's FACTS (never its figures) — the PDF recomputes the estimate with the one
 * producer (lib/offers/net-sheet-calc.ts estimateClosingCosts) and prints its own words, so a client cannot print a figure.
 */
interface NetSheetEstimateFactsInput {
  price: number
  state: string | null
  /** One of the rule table's places (lib/calculators/rate-sources.ts ESTIMATE_PLACES), never a ZIP guess. */
  place?: string | null
  propertyType?: string | null
  closingWindow?: { earliest: string; latest: string } | null
  annualPropertyTax?: number | null
  commissionPct?: number | null
  payoff?: number | null
  /** A recorded / estimated balance (never the payoff): the producer names it beside "Payoff statement needed" and prices nothing. */
  recordedBalance?: number | null
  closingCostsQuote?: number | null
}

const isFiniteNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n)

/**
 * Render + host + record the seller's net sheet as a branded PDF, returning the
 * hosted URL. Files under the seller's contact (and their listing when there is
 * one) in generated_documents, so the agent sees the same piece the client got.
 */
export async function generateNetSheetPdf(params: {
  contactId: string
  propertyAddress: string
  scenarios: NetSheetScenarioInput[]
  estimate?: NetSheetEstimateFactsInput | null
}): Promise<{ success: boolean; pdfUrl?: string; documentId?: string | null; error?: string }> {
  const access = await requireContactAccess(params.contactId)
  if (!access.ok) return { success: false, error: access.error }
  return ledgered(access, { action: "document.net_sheet.generate", subject: { type: "contact", id: params.contactId }, riskClass: "LOW_RISK_WRITE", detail: { scenarios: params.scenarios?.length ?? 0 } }, async () => {

  if (!params.scenarios?.length) {
    return { success: false, error: "No scenarios were supplied — nothing to print." }
  }
  for (const s of params.scenarios) {
    if (
      !isFiniteNumber(s.salePrice) ||
      (s.commission != null && !isFiniteNumber(s.commission)) ||
      (s.closingCosts != null && !isFiniteNumber(s.closingCosts)) ||
      !isFiniteNumber(s.netProceeds)
    ) {
      return { success: false, error: "The net sheet figures are incomplete — check the calculator inputs." }
    }
  }

  const svc = createServiceClient()

  const { data: contact } = await svc
    .from("contacts")
    .select("first_name, last_name, agent_id")
    .eq("id", params.contactId)
    .maybeSingle()

  // The seller's own listing gives the document its listing_id, so the piece
  // files against the right property in the document library.
  const { data: listing } = await svc
    .from("listings")
    .select("id")
    .eq("seller_contact_id", params.contactId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle()

  // generated_documents.agent_id and the brand block both key off the agent's
  // USER id (agents.user_id), not agents.id.
  let agentUserId: string | null = null
  if ((contact as any)?.agent_id) {
    const { data: agent } = await svc
      .from("agents")
      .select("user_id")
      .eq("id", (contact as any).agent_id)
      .maybeSingle()
    agentUserId = (agent as any)?.user_id ?? null
  }

  const brand = await resolvePdfBrand(svc, { brokerageId: access.brokerageId, agentUserId })
  const dateLabel = new Date().toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })

  // WAVE 159 (lane 159C): the estimate is RECOMPUTED here from its facts (the date read at this edge) — never a client's figures.
  let estimatePanel: import("@/lib/offers/net-sheet-calc").EstimatePanel | null = null
  const ef = params.estimate
  if (ef && isFiniteNumber(ef.price) && ef.price > 0) {
    const { estimateClosingCosts, estimatePanelRows, resolveSellerCommissionTerm } = await import("@/lib/offers/net-sheet-calc")
    const { ESTIMATE_PLACES } = await import("@/lib/calculators/rate-sources")
    const st = String(ef.state ?? "").trim().toUpperCase()
    const pl = ESTIMATE_PLACES.find((p) => p.value === ef.place && p.state === st) ?? null
    const est = estimateClosingCosts({
      price: ef.price, state: ef.state, county: pl?.county ?? null, municipality: pl?.municipality ?? null, propertyType: typeof ef.propertyType === "string" ? ef.propertyType.slice(0, 40) : null,
      asOf: new Date().toISOString().slice(0, 10),
      closingWindow: ef.closingWindow ? { earliest: String(ef.closingWindow.earliest), latest: String(ef.closingWindow.latest), source: "the closing dates entered" } : null,
      annualPropertyTax: isFiniteNumber(ef.annualPropertyTax) && ef.annualPropertyTax > 0 ? { amount: ef.annualPropertyTax, source: "the annual property tax entered" } : null,
      commission: resolveSellerCommissionTerm({ enteredPct: isFiniteNumber(ef.commissionPct) ? ef.commissionPct : null }),
      payoffs: isFiniteNumber(ef.payoff) && ef.payoff >= 0 ? (ef.payoff === 0 ? [] : [{ amount: ef.payoff, source: "the payoff entered" }]) : null,
      recordedBalance: isFiniteNumber(ef.recordedBalance) && ef.recordedBalance > 0 ? { amount: ef.recordedBalance, source: "the balance on file" } : null,
      quotes: isFiniteNumber(ef.closingCostsQuote) ? { closingCosts: { amount: ef.closingCostsQuote, source: "the title / settlement quote entered", kind: "entered" } } : undefined,
    })
    estimatePanel = estimatePanelRows(est, "seller")
  }

  const spec = netSheetPdfSpec(
    {
      propertyAddress: params.propertyAddress?.trim() || "Your property",
      sellerName: [(contact as any)?.first_name, (contact as any)?.last_name].filter(Boolean).join(" ") || null,
      scenarios: params.scenarios.map((s) => ({
        label: s.label,
        salePrice: s.salePrice,
        commission: isFiniteNumber(s.commission) ? s.commission : null,
        closingCosts: isFiniteNumber(s.closingCosts) ? s.closingCosts : null,
        mortgagePayoff: isFiniteNumber(s.mortgagePayoff) ? s.mortgagePayoff : null,
        other: isFiniteNumber(s.other) ? s.other : null,
        netProceeds: s.netProceeds,
        proceedsLabel: typeof s.proceedsLabel === "string" ? s.proceedsLabel.slice(0, 400) : null,
      })),
      estimate: estimatePanel,
    },
    brand,
    dateLabel,
  )

  const produced = await produceClientDocument(svc, {
    brokerageId: access.brokerageId,
    agentUserId,
    contactId: params.contactId,
    listingId: (listing as any)?.id ?? null,
    documentType: "net_sheet",
    spec,
    metadata: { source: "portal_net_sheet_calculator", scenario_count: params.scenarios.length },
  })

  if (!produced.ok || !produced.pdfUrl) {
    return { success: false, error: produced.error ?? "The net sheet PDF could not be generated." }
  }
  return { success: true, pdfUrl: produced.pdfUrl, documentId: produced.documentId }
  })
}

/**
 * Open-house QR preview for the mobile field panel. previewQrAsset is a kernel
 * function (no "use server"), so a client component cannot reach it directly;
 * this is the seam. The brokerage scope comes from the signed-in agent's own
 * context — the panel never receives it as a prop, and taking one from the
 * client would be a tenant-scoping hole anyway.
 */
export async function previewOpenHouseQr(params: { qrCodeId: string }): Promise<{
  success: boolean
  error?: string
  qr?: {
    label: string
    slug: string
    targetUrl: string
    purpose: string
    scanCount: number
    leadCount: number
    isActive: boolean
    expiresAt: string | null
  }
}> {
  if (!params.qrCodeId) return { success: false, error: "No QR code is attached to this open house." }

  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated) return { success: false, error: "Please sign in again." }
  if (!ctx.brokerageId) return { success: false, error: "Your account is not attached to a brokerage." }
  if (!ctx.userId) return { success: false, error: "Please sign in again." }

  // WAVE 159 (lane 159F3, R2B P2 read): the tenant was the only boundary, so any seat of the brokerage (a vendor, a contact's
  // portal seat, another office's agent) read any open-house code's scan and lead counts. A code's numbers are its owner's work:
  // the ONE list scope (lib/auth/agent-work-oversight.ts) must cover the code's agent — or its creator when no agent is named.
  const svc = createServiceClient()
  const { data: qrRow, error: qrErr } = await svc.from("qr_codes").select("agent_id, created_by_user_id").eq("id", params.qrCodeId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
  if (qrErr) return { success: false, error: "The QR code could not be read right now." }
  if (!qrRow) return { success: false, error: "QR code not found." }
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const ls = await resolveAgentWorkListScope(svc, { userId: ctx.userId, brokerageId: ctx.brokerageId, userType: ctx.userType })
  if (!ls.ok) return { success: false, error: ls.error }
  const owner = qrRow as { agent_id: string | null; created_by_user_id: string | null }
  if (!agentWorkInListScope(ls.scope, { brokerageId: ctx.brokerageId, agentId: owner.agent_id, userId: owner.agent_id ? null : owner.created_by_user_id })) {
    return { success: false, error: "This QR code belongs to an agent outside your oversight." }
  }

  const result = await previewQrAsset({ qrCodeId: params.qrCodeId, brokerageId: ctx.brokerageId })
  if (!result.success || !result.data) {
    return { success: false, error: result.error ?? "QR code not found." }
  }
  return { success: true, qr: result.data }
}

/**
 * WAVE 155 (lane 155R9, G12): ONE agent_action_ledger receipt per session write — ledgerSessionAction
 * (lib/kernel/action-ledger.ts) does the claim → run → settle. Who and which tenant come from the SESSION (CLAUDE.md §4);
 * "session" resolves them through getAgentContext. NO idempotency key: a person's second save runs again and leaves a
 * second receipt. The export's value comes back unchanged; a refused claim (only a malformed action name, caught by
 * test:action-ledger §14) throws instead of returning a value of another shape. No session tenant → the write runs exactly
 * as before, unrecorded (agent_action_ledger.brokerage_id is NOT NULL — there is no valid row to write).
 * @proofSeam scripts/ledger-receipts-transaction2-guard.ts
 */
async function ledgered<T>(
  who: { userId?: string | null; brokerageId?: string | null; agentId?: string | null } | null | undefined | "session",
  what: { action: string; subject: { type: string; id?: string | null; ref?: string | null }; riskClass: string; detail?: Record<string, unknown> },
  run: () => Promise<T>,
): Promise<T> {
  const seat = who === "session" ? await (await import("@/lib/identity/get-agent-context")).getAgentContext() : who
  if (!seat?.userId || !seat.brokerageId) return run()
  const id = what.subject.id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(what.subject.id) ? what.subject.id : null
  const subject = { type: what.subject.type, id, ref: id ? what.subject.ref ?? null : what.subject.ref ?? what.subject.id ?? null }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  let ran = false
  const r = await ledgerSessionAction({ brokerageId: seat.brokerageId, action: what.action, actor: { type: "user", userId: seat.userId, agentId: seat.agentId ?? null }, subject, riskClass: what.riskClass, reasonCode: "HUMAN_REQUESTED", detail: what.detail ?? null }, async () => { ran = true; return run() })
  if (!ran) throw new Error((r as { error?: string }).error ?? "action ledger refused the claim")
  return r as T
}
