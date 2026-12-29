"use server"

import { isValidUUID } from "@/lib/validations"
import { handleError } from "@/lib/errors"
import {
  generateAiListingPresentation,
  type AiListingPresentationPropertyData,
} from "@/lib/listing-presentation/generate-ai-presentation"
import { requireCaller } from "@/lib/auth/require-caller"

// Wave 158 (158F): this file makes no model call of its own — the net sheet is deterministic (generateSellerNetSheet below).

// ============================================================================
// AI LISTING PRESENTATION GENERATOR
// Dynamic presentations for seller consultations and listings
// ============================================================================

// Auth gate — every function here makes paid AI inference. Without auth,
// unauthenticated callers could burn AI budget at will.
// TOMBSTONE (§1.1, 2026-09-08): local `requireCaller` lived here; survivor
// lib/auth/require-caller.ts:requireCaller (this lane's fold-in of the
// 2026-09-03 wave-26 survivor)

/**
 * Generate a complete listing presentation package.
 *
 * THE AUTHENTICATED DOOR. The work itself lives in
 * lib/listing-presentation/generate-ai-presentation.ts so the UNATTENDED caller —
 * step 2 of the listing-appt-prep chain, which the AI-ISA drives from a webhook
 * with no session — has a door of its own instead of being turned away by the
 * gate below. The tenant is derived from the session here and from the run row
 * there; neither takes it from the caller.
 */
export async function generateListingPresentation(params: {
  agentId: string
  contactId?: string | null
  appointmentId?: string | null
  appointmentAt?: string | null
  propertyData: AiListingPresentationPropertyData
  sellerInfo?: {
    name: string
    concerns?: string[]
    previousAgentExperience?: string
  }
  /** The agent's own note to this seller, typed on the CMA → Presentation tab. */
  agentMessage?: string
  presentationType?: "full" | "mini" | "digital"
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false, error: auth.error }
  return ledgered(auth, { action: "listing.presentation.generate", subject: { type: "contact", id: params.contactId ?? null, ref: params.contactId ? null : "listing_presentation:new" }, riskClass: "LOW_RISK_WRITE", detail: { appointment_id: params.appointmentId ?? null, presentation_type: params.presentationType ?? null } }, async () => {

  try {
    return await generateAiListingPresentation({
      brokerageId:    auth.brokerageId,
      agentId:        params.agentId,
      contactId:      params.contactId ?? null,
      appointmentId:  params.appointmentId ?? null,
      appointmentAt:  params.appointmentAt ?? null,
      propertyData:   params.propertyData,
      sellerInfo:     params.sellerInfo,
      agentMessage:   params.agentMessage,
      presentationType: params.presentationType,
    })
  } catch (error) {
    console.error("[v0] Generate listing presentation error:", error)
    return handleError(error, "generateListingPresentation")
  }
  })
}

/**
 * The offer's seller net sheet — DETERMINISTIC (wave 158, lane 158F; W157 §9 #4).
 *
 * TOMBSTONE: this door used to hand the sale price, the payoff and a commission rate (the BROKERAGE's default structure, read with a
 * service client for a caller-named agent) to `generateObject(gpt-4o)` and return what the model wrote: every deduction, the transfer
 * tax, title / escrow / recording fees, three "+/- 5%" scenarios and the total — model-authored settlement arithmetic shown to an
 * agent as the seller's net. SURVIVOR: lib/offers/net-sheet-calc.ts buildSellerNetOptions — the ONE calculator. A model may explain a
 * computed sheet; it never produces a figure. The commission is the EXECUTED listing agreement on this listing (the session's tenant),
 * else the example the person typed (labelled as such), else not provided. No model call is made here.
 */
export async function generateSellerNetSheet(params: {
  /** Kept for the card's call shape; the tenant and actor come from the SESSION, never from this id. */
  agentId?: string
  /** The listing whose executed agreement may price the commission (read under the session's tenant). */
  listingId?: string | null
  salePrice: number
  /** A payoff figure the person typed (dollars). Omitted → "not provided", never $0. */
  mortgagePayoff?: number | null
  /** An example commission % the person typed — printed as that example, never as an agreed rate. */
  commissionRate?: number | null
  state: string | null
  county?: string | null
}) {
  const auth = await requireCaller()
  if (!auth.ok) return { success: false as const, error: auth.error }
  // WAVE 158 (158F, CLAUDE.md §5 "contacts, lenders and vendors see no financials"): requireCaller admits ANY seat with a tenant,
  // and this door reads a listing's signed commission. The seats that prepare a seller's net sheet are the same as the internal
  // calculator's (lib/calculators/artifact.ts computeInternalSellerNet): a licensed agent and the tenant roster. Fails closed.
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const seat = String(auth.userType ?? "").toLowerCase()
  if (seat !== "agent" && !TENANT_ADMIN_USER_TYPES.has(seat)) return { success: false as const, error: "Your seat cannot prepare a seller's net sheet." }
  if (!(typeof params.salePrice === "number" && Number.isFinite(params.salePrice) && params.salePrice > 0)) return { success: false as const, error: "Enter the offer price to prepare a net sheet." }
  try {
    const { buildSellerNetOptions, resolveSellerCommissionTerm, signedCommissionFromAgreement, EXECUTED_AGREEMENT_COLUMNS } = await import("@/lib/offers/net-sheet-calc")
    let signed: ReturnType<typeof signedCommissionFromAgreement> = null
    if (params.listingId) {
      if (!isValidUUID(params.listingId)) return { success: false as const, error: "Invalid listing." }
      const { data: agreement, error: agErr } = await auth.supabase
        .from("listing_agreements")
        .select(EXECUTED_AGREEMENT_COLUMNS)
        .eq("listing_id", params.listingId)
        .eq("brokerage_id", auth.brokerageId)
        .not("fully_executed_at", "is", null)
        .order("fully_executed_at", { ascending: false })
        .limit(1)
        .maybeSingle()
      if (agErr) return { success: false as const, error: "The listing agreement could not be read, so no net sheet was prepared. Try again in a moment." }
      signed = signedCommissionFromAgreement(agreement as any, params.salePrice)
    }
    const commission = resolveSellerCommissionTerm({ signed, enteredPct: typeof params.commissionRate === "number" ? params.commissionRate : null })
    const payoff = params.mortgagePayoff
    const netSheet = buildSellerNetOptions({
      prices: [{ pricePoint: "target", price: params.salePrice, source: "the offer price" }],
      state: params.state, county: params.county ?? null, commission,
      known: typeof payoff === "number" && Number.isFinite(payoff) ? { mortgagePayoff: { amount: payoff, source: { kind: "user_entered", name: "the payoff figure you entered" } } } : undefined,
    })
    return { success: true as const, netSheet }
  } catch (error) {
    console.error("[net-sheet] seller net sheet error:", error)
    return handleError(error, "generateSellerNetSheet")
  }
}

/* ─────────────────────────────────────────────────────────────────────────────
 * TOMBSTONE — `generateVideoScript` was DELETED (wave 57, Task B duplicates
 * round 2 — one of SEVEN functions named generateVideoScript found repo-wide).
 *
 * SURVIVOR: app/actions/video/generate-script.ts:141 generateVideoScript, the
 * canonical Video Studio generator behind /dashboard/videos/create —
 * compliance-gated (lib/video/script-compliance.ts: brand voice, ThemFirst,
 * Fair Housing, before AND after generation) and one of the FIVE generators
 * lib/kernel/manager-registry.ts video_script_compliance already documents
 * as audited and reachable.
 *
 * This copy was NEVER in that audited five and had NO compliance gate at
 * all — it dispatched straight to generateObject/resolveModel("openai/
 * gpt-4o"), a SECOND, ungoverned AI call path bypassing even the standard
 * generateAIResponse gateway the rest of this file's siblings use, on
 * agent-facing marketing copy describing a real listing. Exactly the hole
 * §5's "compliance-first" ruling exists to close, and it never had a chance
 * to fire: zero callers anywhere in the tree. Nothing else in this file
 * (generateListingPresentation, generateSellerNetSheet) called it, and no
 * page/component imported it — presentation-assembler.ts's own
 * `generateVideoScript` at line 435 is an unrelated LOCAL, unexported,
 * synchronous function with the same name, not a caller of this one.
 * ─────────────────────────────────────────────────────────────────────────── */

/* ─────────────────────────────────────────────────────────────────────────────
 * TOMBSTONE — `generateBrochureContent` was REMOVED (orphan burn-down, Lane A).
 *
 * SURVIVOR: `lib/documents/listing-brochure.ts` — `runListingBrochures` (line 91)
 * with `listingBrochureSpec` (line 50). It is wired and autonomous: the daily
 * video-plays cron runs it (app/api/cron/video-plays/route.ts:50) and the Jobs
 * kernel's "Launch full listing kit" play runs it on demand
 * (lib/kernel/jobs.ts:102). This function had no caller anywhere.
 *
 * NOTHING WAS MERGED, because the survivor already covers every section this
 * produced and does three things this could not:
 *
 *   · IT PRODUCES THE ACTUAL ARTEFACT. The survivor lays out a multi-page PDF —
 *     brand cover, hero spread, facts table, highlights, photo gallery, agent
 *     page — hosts it on storage through produceClientDocument, records it in
 *     generated_documents, and notifies the agent with the print-ready link.
 *     This function returned a JSON blob to its caller and persisted nothing, so
 *     even with a caller there would have been no brochure at the end of it.
 *   · ITS COPY IS GROUNDED AND GATED. The survivor's narrative goes through
 *     generatePersonaCopy on the compliance-gated copy rail, built ONLY from the
 *     listing's own remarks and facts, with those remarks as a deterministic
 *     fallback. This function asked a model for `neighborhoodHighlights` and a
 *     `schoolInfo[]` carrying a per-school `rating` — invented school ratings
 *     printed beside a real address, on a leave-behind, is a Fair Housing and
 *     accuracy hazard, not a missing feature.
 *   · IT IS IDEMPOTENT. One brochure per listing, keyed on generated_documents,
 *     so a re-run cannot produce a second conflicting piece.
 *
 * NOT CARRIED, AND SAID PLAINLY: the survivor has no equivalent of this
 * function's `brochureType` tone variants (luxury / standard / investment /
 * new_construction) — its narrative prompt is fixed at "editorial, magazine
 * tone". That is a real gap and a worthwhile follow-up on
 * lib/documents/listing-brochure.ts, but it is a one-line prompt input on the
 * survivor, not a reason to keep a second brochure generator that produces no
 * brochure.
 * ───────────────────────────────────────────────────────────────────────────── */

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
