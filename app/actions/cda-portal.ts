"use server"

/**
 * app/actions/cda-portal.ts
 *
 * The CDA workflow as the user described it:
 *
 *   ┌───────────────────────────────────────────────────────────────────────┐
 *   │ 1. TC or Title/Closing Attorney uploads PRELIMINARY CD to portal      │
 *   │    → notifyAgentOfPreliminaryCdAction                                 │
 *   │    → CDA row created with status = 'pending' (drafting)               │
 *   │    → notification (canonical `notifications`) + activity to agent     │
 *   │                                                                       │
 *   │ 2. Agent fills out the CDA in the portal                              │
 *   │    → draftOrUpdateCdaAction (writes commission_breakdown + notes)     │
 *   │                                                                       │
 *   │ 3. Agent signs off + submits to compliance                            │
 *   │    → submitCdaForApprovalAction                                       │
 *   │    → status: pending|drafting → submitted                             │
 *   │    → revision row stamped action='submitted'                          │
 *   │                                                                       │
 *   │ 4. Compliance Manager:                                                │
 *   │    a. Approves                                                        │
 *   │       → approveCdaAction                                              │
 *   │       → status: submitted → approved                                  │
 *   │       → triggers downstream commission_distributions flow             │
 *   │    OR                                                                 │
 *   │    b. Sends back with changes                                         │
 *   │       → requestCdaChangesAction(reason)                               │
 *   │       → status: submitted → changes_requested                         │
 *   │       → revision_number incremented                                   │
 *   │       → notification + activity to agent                              │
 *   │                                                                       │
 *   │ 5. Agent makes the changes and re-submits → loops back to step 3      │
 *   └───────────────────────────────────────────────────────────────────────┘
 *
 * Hard rules:
 *   • Only the assigned agent can draft, edit, or submit the CDA.
 *   • Only compliance_officer / admin / broker / broker_admin / superadmin
 *     can approve or send back.
 *   • Approval is blocked unless the agent has signed off.
 *   • Every state change writes an audit row to
 *     closing_disclosure_agreement_revisions.
 *
 * Tables used (all already in DB — no new tables introduced here):
 *   closing_disclosure_agreement, closing_disclosure_agreement_revisions,
 *   notifications, transaction_documents, activities, transactions
 */

import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { KernelEvent } from "@/lib/kernel/events"
import { resolveUserIdForAgentRecord } from "@/lib/kernel/agent-identity"
import { revalidatePath } from "next/cache"
import {
  CDA_APPROVE_ROLES, canApproveCda, canBrokerSignCda, canSendCdaToTitle,
  CDA_APPROVE_EVIDENCE_ACTION, CDA_BROKER_SIGN_EVIDENCE_ACTION, CDA_PAYEE_DISTRIBUTION_TYPES,
  cdaTermsOf, cdaPayeeSnapshot, reconcileCdaPayees, verifyCdaApprovalEvidence, verifyCdaReleaseEvidence, verifyCdaSignatureEvidence,
  type CdaEvidenceReason, type CdaEvidenceRow, type CdaPayeeReconciliation,
} from "@/lib/transactions/cda-signing-policy"
import {
  PRELIMINARY_STATEMENT_DOC_TYPES,
  nextPreliminaryStatementVersion,
  reviewOnNewStatementVersion,
  reviewOnCorrectionRequested,
  reviewOnConfirmed,
  cdaFigureGate,
  preliminaryReviewOf,
  comparePreliminaryStatementFigures,
  describePreliminaryDiscrepancies,
  cdaDeliveryRoute,
  confirmTitleRecipient,
  deliveryIdempotency,
  loadEffectiveCdaModes,
  type PreliminaryDiscrepancy,
  type StatementFigures,
} from "@/lib/transactions/cda-closing-policy"
import { buildCdaContractVerdict, buildCdaFeeDeduction, expectedGrossFromTerms, sumOutstandingAgentFees, type CdaDiscrepancy, type CdaFeeDeduction } from "@/lib/commission/cda-discrepancy"
import { bestEffort } from "@/lib/db/best-effort"
import { BROKERAGE_FINANCE_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { escapeHtmlFull } from "@/lib/format/html"

// ONE ROSTER (wave 142, lane 142C): the seats that may APPROVE a CDA are the seats that may send it
// back, override, close the file and review the preliminary statement —
// lib/transactions/cda-signing-policy.ts CDA_APPROVE_ROLES. The local literal this replaces restated
// it MINUS broker_owner (the brokerage's owner could not send a CDA back or close the file) and PLUS
// 'superadmin', which is dead as a users.user_type (0 live rows; platform staff live in platform_role
// and are never fallen back to it — wave 141 ruling, m780 live).
const COMPLIANCE_ROLES = CDA_APPROVE_ROLES

// WAVE 152 (lane 152H; owner: "if a brokerage changes their policy from a no cda to now using cda can turn the setting to opt in").
// THE POLICY READ for one deal: the brokerage's CDA policy in force when the deal OPENED, or a finance admin's switch of that deal
// (lib/transactions/cda-closing-policy.ts loadEffectiveCdaModes — the treatment matrix). A deal that opened before the brokerage
// opted in keeps closing without a CDA; a deal that opened after needs the agent-filled CDA. Read on the service client AFTER the
// door's own tenant gate (the history is tenant policy, not the agent's row). FAILS CLOSED: unreadable → the door refuses.
async function dealCdaMode(brokerageId: string, transactionId: string): Promise<{ ok: true; mode: "cda" | "no_cda"; explanation: string } | { ok: false }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const eff = await loadEffectiveCdaModes(createServiceClient(), { brokerageId, transactionIds: [transactionId] })
  const deal = eff.ok ? eff.deals[transactionId] : undefined
  if (!deal) {
    console.error(`[cda-portal] the CDA treatment of ${transactionId} could not be read: ${eff.ok ? "deal not in this brokerage" : eff.error}`)
    return { ok: false }
  }
  return { ok: true, mode: deal.mode, explanation: deal.explanation }
}
const CDA_MODE_UNREADABLE = "This deal's CDA treatment couldn't be confirmed, so nothing was saved. Try again shortly; if it keeps happening, contact platform support."

// WAVE 153 (lane 153D) — THE CLOSING FILE IS RE-CHECKED AT EVERY CDA STEP THAT AUTHORIZES MONEY. Owner (verbatim, 2026-11-14): "final
// closing compliance should be checking to be sure the required docs are at least in the file in order to release a cda". The final
// compliance check (lib/transactions/final-compliance-check.ts — the brokerage's required documents at the deal's checklist version and
// their execution, the contract-to-settlement comparison and reconciliation, every blocking check) ran at SUBMIT only, so a document an
// issuer corrected, a statement that arrived or a check that reopened after submit was invisible to compliance's approval, the broker's
// signature (which finalizes the commission) and the release to title. It is re-run fresh at each of the three — never a stored verdict.
async function freshClosingFileGate(transactionId: string, brokerageId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const { runFinalComplianceCheck } = await import("@/lib/transactions/final-compliance-check")
  const file = await runFinalComplianceCheck(transactionId, brokerageId)
  return file.passed ? { ok: true } : { ok: false, error: `closing_file_not_ready: ${file.blockers.slice(0, 6).join(" ")}` }
}

// WAVE 152 (lane 152H — integrator request from lane 152G): A STATEMENT THAT IS UPLOADED IS ALSO READ. The CDA doors file title's
// preliminary / final statement on the transaction_documents rail, but 152E's term comparison and 152G's settlement reconciliation read
// the `documents` rail (its scanner's classification + extraction ledger) — so a statement uploaded here was on file yet never compared,
// and a no-CDA close held on "uploaded, not read". The bridge copies the row onto the documents rail through the ONE documents writer
// (lib/documents/upload-document.ts uploadDocument, which fires the universal scanner lib/documents/scan-uploaded-document.ts), keyed by
// the source row (metadata.transaction_document_id) so a retry never files it twice. Best-effort: a failure is logged and the close
// keeps holding on the unread statement (152G's gate) — never reported as read.
async function readStatementOnDocumentsRail(brokerageId: string, transactionDocumentId: string): Promise<{ ok: true; documentId: string | null } | { ok: false; error: string }> {
  try {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const { data: src, error: srcErr } = await svc
      .from("transaction_documents")
      .select("id, transaction_id, brokerage_id, doc_type, doc_label, storage_url")
      .eq("id", transactionDocumentId)
      .eq("brokerage_id", brokerageId)
      .maybeSingle()
    if (srcErr) return { ok: false, error: `statement_read_refused: ${srcErr.message}` }
    const row = src as { id: string; transaction_id: string | null; doc_type: string | null; doc_label: string | null; storage_url: string | null } | null
    if (!row || !row.storage_url) return { ok: true, documentId: null } // already a documents row, or no file to read
    const { data: prior, error: priorErr } = await svc
      .from("documents")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("metadata->>transaction_document_id", row.id)
      .limit(1)
    if (priorErr) return { ok: false, error: `documents_read_refused: ${priorErr.message}` }
    const existingId = ((prior ?? [])[0] as { id?: string } | undefined)?.id
    if (existingId) return { ok: true, documentId: existingId }
    const { uploadDocument } = await import("@/lib/documents/upload-document")
    const filed = await uploadDocument({
      brokerageId,
      storageUrl: row.storage_url,
      fileName: row.doc_label ?? undefined,
      documentType: row.doc_type ?? "settlement_statement",
      transactionId: row.transaction_id ?? undefined,
      metadata: { transaction_document_id: row.id, rail_doc_type: row.doc_type, upload_source: "cda_statement_bridge" },
    })
    return filed.success ? { ok: true, documentId: filed.documentId ?? null } : { ok: false, error: filed.error ?? "documents_insert_failed" }
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) }
  }
}

type CdaAction =
  | "drafted"
  | "submitted"
  | "signed_off"
  | "changes_requested"
  | "approved"
  | "rejected"
  | "cancelled"

async function recordRevision(opts: {
  cdaId: string
  revisionNumber: number
  status: string
  action: CdaAction
  commissionBreakdown?: Record<string, unknown> | null
  notes?: string | null
  changesRequestedNotes?: string | null
  actedBy: string
}) {
  const supabase = await createClient()
  // supabase-js RESOLVES a failed insert — an unchecked `await` here silently
  // drops the audit row for a money instruction. Callers treat the revision log
  // as best-effort (the state change already happened), so this never throws,
  // but a failure is now visible instead of invisible.
  const { error } = await supabase.from("closing_disclosure_agreement_revisions").insert({
    cda_id: opts.cdaId,
    revision_number: opts.revisionNumber,
    status_at_snapshot: opts.status,
    action: opts.action,
    commission_breakdown: opts.commissionBreakdown ?? null,
    notes: opts.notes ?? null,
    changes_requested_notes: opts.changesRequestedNotes ?? null,
    acted_by: opts.actedBy,
  })
  if (error) {
    console.error("[cda-portal] revision audit row NOT written", { cdaId: opts.cdaId, action: opts.action, error: error.message })
  }
}

// ─── Contract / split compliance verdict ─────────────────────────────────────
//
// The business step the compliance officer performs at approval: "be sure the
// agent's contract with the brokerage agrees with the split and cap." We compute
// it LIVE (always reflects the CURRENT contract — a stored snapshot could go stale
// between submit and approve) from agent_commission_profiles + agent_cap_tracking
// and the CDA's own gross/agent_net. A capped agent keeps 100%, so the effective
// split is 100 once cap_paid_to_date ≥ cap_amount. A BLOCKER-level mismatch must be
// resolved (or manually overridden, same as the signature gate) before approval.

// UN-EXPORTED (§1.1, 2026-08-31, lane M4): only the private
// loadCdaContractVerdict below names it; the export claimed an entry point no
// file used. (Types may be exported from a "use server" file — this is about
// the reader, not the rule.)
interface CdaContractVerdict {
  passed: boolean
  discrepancies: CdaDiscrepancy[]
  contractSplitPct: number | null
  capReached: boolean
  /** Unpaid fees the agent owes the brokerage — must be deducted in the CDA. */
  outstandingFees: number
  /** The DEDUCTION LINE those fees become on the CDA (wave 26). The total above
   *  says how much is owed; this says what it does to the agent's disbursement:
   *  `netAfterFees` = the agent's post-split share MINUS the fees, or null when
   *  the share is unknown. Compliance confirms this line appears on the CDA.
   *  SURFACES, DOES NOT BLOCK — a fee deduction is not a split discrepancy, and
   *  buildCdaFeeDeduction's own contract keeps the two apart
   *  (lib/commission/cda-discrepancy.ts:126-129). `passed` is unaffected. */
  feeDeduction: CdaFeeDeduction
}

type SupabaseClient = Awaited<ReturnType<typeof createClient>>

async function loadCdaContractVerdict(
  supabase: SupabaseClient,
  cda: { transaction_id: string; brokerage_id: string; agent_id: string; gross_commission: number | null; agent_net: number | null },
): Promise<CdaContractVerdict | null> {
  // cda.agent_id is agents-class, the same class agent_commission_profiles,
  // agent_cap_tracking and agent_fee_charges key on — so all three read
  // directly off it. No agent on the CDA means no contract to check against.
  const cdaAgentRecordId = cda.agent_id ?? null
  if (!cdaAgentRecordId) return null

  // THE CAP POSITION (wave 159, lane 159A1 — review finding R2A-02): this read was agent_cap_tracking alone — cap_paid_to_date ≥
  // cap_amount made the expected split 100%, so a counter the agent (or their team lead) wrote over REST let a CDA paying the
  // brokerage's share to the agent pass the contract check. It is now the position DERIVED from what finance posted
  // (lib/commission/cap-resolver.ts deriveCapPosition — the same derivation the commission kernel records on), read with the
  // service client AFTER the caller's gate (submit: the agent's own CDA; approve: canApproveCda), pinned to the CDA's tenant
  // and agent. Unreadable → a BLOCKER (the CDA cannot be approved on an unknown cap); a counter that disagrees → a warning
  // naming both numbers.
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { deriveCapPosition } = await import("@/lib/commission/cap-resolver")
  const capAsOf = new Date().toISOString().slice(0, 10)
  const [{ data: txn }, { data: profile }, capRead, { data: feeCharges }] = await Promise.all([
    supabase.from("transactions")
      .select("estimated_commission, purchase_price, commission_percentage")
      .eq("id", cda.transaction_id).maybeSingle(),
    supabase.from("agent_commission_profiles")
      .select("split_percent, cap_amount")
      .eq("agent_id", cdaAgentRecordId).eq("is_active", true)
      .order("effective_date", { ascending: false }).limit(1).maybeSingle(),
    deriveCapPosition(createServiceClient() as never, { brokerageId: cda.brokerage_id, agentId: cdaAgentRecordId, asOf: capAsOf }),
    // OUTSTANDING FEES — unpaid charges the agent owes the brokerage, to be deducted in the CDA.
    supabase.from("agent_fee_charges")
      .select("amount, status, paid_at")
      .eq("agent_id", cdaAgentRecordId).eq("brokerage_id", cda.brokerage_id)
      .in("status", ["open", "overdue"]),
  ])

  const outstandingFees = sumOutstandingAgentFees(
    (feeCharges ?? []) as Array<{ amount?: number | null; status?: string | null; paid_at?: string | null }>,
  )

  const contractSplit = (profile as { split_percent?: number | null } | null)?.split_percent ?? null
  // No contract on file ⇒ nothing to check against (grandfathered, like signature_check null).
  // An agent can still owe fees with no split on file — but with no split we can't compute the
  // expected post-fee net, so there's nothing to gate on here.
  if (contractSplit == null || !Number.isFinite(contractSplit)) return null

  // Capped only on the POSTED records against the recorded terms — never the counter alone.
  const capReached = capRead.ok ? capRead.position.capReached : false
  const effectiveSplit = capReached ? 100 : contractSplit

  // Commission verdict is split-only. Outstanding tech/desk fees are a SEPARATE deduction line
  // (returned alongside), never folded into the split discrepancy.
  const built = buildCdaContractVerdict({
    computedGross: Number(cda.gross_commission ?? 0),
    computedAgentNet: Number(cda.agent_net ?? 0),
    expectedGross: expectedGrossFromTerms((txn ?? {}) as Record<string, number | null>),
    contractSplitPct: effectiveSplit,
  })
  const asFigure = (v: number | string | null) => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  const capFindings: CdaDiscrepancy[] = !capRead.ok
    ? [{ field: "cap_position_unverifiable", expected: 0, actual: 0, deltaPct: 0, severity: "blocker" }]
    : capRead.position.discrepancies.map((d): CdaDiscrepancy => {
        const expected = asFigure(d.recorded), actual = asFigure(d.stored)
        return { field: `cap_${d.kind}_disagrees_with_posted_commissions`, expected, actual, deltaPct: expected ? Math.round((Math.abs(actual - expected) / expected) * 10000) / 100 : 0, severity: "warning" }
      })
  if (!capRead.ok) console.error(`[cda-portal] cap position unverifiable for CDA on ${cda.transaction_id}: ${capRead.error}`)
  const verdict = capFindings.length === 0 ? built : {
    ...built,
    discrepancies: [...built.discrepancies, ...capFindings],
    passed: built.passed && !capFindings.some((d) => d.severity === "blocker"),
  }

  // ── THE FEES BECOME A DEDUCTION LINE, NOT JUST A TOTAL (§1 wire, wave 26) ──
  // sumOutstandingAgentFees has been wired since the fee rail landed, and the
  // total rode the verdict and the queue row — but the half that turns it into
  // the CDA's deduction (and the agent's post-fee disbursement) had no caller,
  // so the fees were COUNTED and DISPLAYED and never DEDUCTED. The agent's net
  // on the CDA read as the pre-fee split.
  //
  // agent_net is the post-split, PRE-fee share, which is exactly what
  // buildCdaFeeDeduction expects as `agentCommissionShare`; it returns null for
  // netAfterFees when the share is unknown rather than inventing one.
  const feeDeduction = buildCdaFeeDeduction({
    outstandingFees,
    agentCommissionShare: cda.agent_net == null ? null : Number(cda.agent_net),
  })

  return { ...verdict, contractSplitPct: contractSplit, capReached, outstandingFees, feeDeduction }
}

// The compliance review panel surfaces this verdict for every CDA in its queue via the batched
// listCdasForComplianceReviewAction (one set of lookups for the whole queue); approveCdaAction
// re-checks it live as the hard gate below. No per-CDA read action needed.

// Platform-membership disposition for a brokerage — do the in-app broker-side steps apply, or must the
// CDA be handled through the agent's external form platform (a solo agent whose brokerage isn't on the
// platform)? Loaded from the explicit membership flag set at account creation.
async function loadCdaDispositionRoute(
  supabase: SupabaseClient,
  brokerageId: string,
): Promise<"in_app" | "external_form_platform"> {
  const { data: brokerage } = await supabase
    .from("brokerages")
    .select("plan_tier, brokerage_on_platform")
    .eq("id", brokerageId)
    .maybeSingle()
  const { resolveDispositionRoute } = await import("@/lib/platform/disposition-route")
  return resolveDispositionRoute({
    planTier: (brokerage as { plan_tier?: string | null } | null)?.plan_tier ?? null,
    brokerageOnPlatform: (brokerage as { brokerage_on_platform?: boolean | null } | null)?.brokerage_on_platform ?? null,
  }).route
}

// ─── 1. Preliminary CD upload trigger ────────────────────────────────────────

/**
 * Called immediately after a TC or title/closing-attorney user inserts a
 * row into transaction_documents with doc_type IN ('preliminary_closing_disclosure',
 * 'closing_disclosure'). Idempotent — if a CDA already exists for the
 * transaction, the prelim CD pointer is just attached to it.
 */
/**
 * Wave 144 (lane 144Z — 144I Outside-lane 3; the parent-child graph's deal.transaction>cda arrow): a CDA record that is CREATED
 * emits KernelEvent.CDA_GENERATED — once per CDA (dedupe key), at the write, through the ONE emitter (lib/kernel/emit.ts: the
 * lifecycle_events row + the reactor's generic sequence enrolment, exactly as CDA_APPROVED rides it). Before this the member had
 * no emitter at all, so a brokerage that configured a sequence on it could never have had it fire. Module-private (not an
 * endpoint); never fails the CDA write it follows — a refused event is logged with its reason.
 */
async function emitCdaGenerated(a: { cdaId: string; transactionId: string; brokerageId: string; actorUserId: string; via: "agent_draft" | "preliminary_cd_upload" }): Promise<void> {
  try {
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    const r = await emitKernelEvent({
      event: KernelEvent.CDA_GENERATED, brokerageId: a.brokerageId, entityType: "transaction", entityId: a.transactionId,
      transactionId: a.transactionId, actorUserId: a.actorUserId, metadata: { cda_id: a.cdaId, via: a.via },
      dedupeKey: `cda_generated:${a.cdaId}`, dedupeWindowSec: 7 * 86_400,
    })
    if (!r.inserted && r.error) console.warn(`[cda-portal] CDA_GENERATED not recorded for CDA ${a.cdaId}: ${r.error}`)
  } catch (e) {
    console.warn("[cda-portal] CDA_GENERATED emit threw (non-blocking):", e instanceof Error ? e.message : e)
  }
}

export async function notifyAgentOfPreliminaryCdAction(input: {
  transactionId: string
  documentId: string
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { transactionId: input?.transactionId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: txn } = await supabase
    .from("transactions")
    .select("id, brokerage_id, agent_id, property_address")
    .eq("id", input.transactionId)
    .maybeSingle()
  if (!txn || txn.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "transaction_not_found" }
  }

  // WAVE 152 (152H): the statement is READ, not only filed — onto the documents rail the comparison and the reconciliation read.
  const statementRead = await readStatementOnDocumentsRail(txn.brokerage_id, input.documentId)
  if (!statementRead.ok) console.error(`[cda-portal] statement ${input.documentId} not put on the documents rail (the close holds on it until it is read): ${statementRead.error}`)

  const { data: agent } = await supabase
    .from("agents")
    .select("id, user_id")
    .eq("id", txn.agent_id ?? "")
    .maybeSingle()

  if (!agent?.user_id) return { success: false as const, error: "agent_user_not_found" }

  // ── VERSIONING (wave 142, lane 142C; owner: "attach to the transaction with versioning … revised
  // official statement → version retained"). Every statement upload is its own transaction_documents
  // row; the CDA points at the LATEST (preliminary_cd_document_id) and carries the review state of
  // that version in field_values.preliminary_statement, with every prior version's terminal state
  // kept in its history. A revised statement re-opens the review (pending_review) — a correction
  // request is never left standing against a document that was replaced.
  const { data: priorStatements, error: priorStatementsErr } = await supabase
    .from("transaction_documents")
    .select("id, doc_type")
    .eq("transaction_id", input.transactionId)
    .eq("brokerage_id", txn.brokerage_id)
    .in("doc_type", [...PRELIMINARY_STATEMENT_DOC_TYPES])
    .neq("id", input.documentId)
  if (priorStatementsErr) console.error("[cda-portal] prior statement read refused — version counted from 1:", priorStatementsErr.message)
  const statementVersion = nextPreliminaryStatementVersion(priorStatements ?? [])
  const receivedAt = new Date().toISOString()

  // Find or create the CDA row.
  const { data: existing } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, revision_number, field_values")
    .eq("transaction_id", input.transactionId)
    .maybeSingle()

  let cdaId: string
  if (existing) {
    const priorValues = ((existing as { field_values?: Record<string, unknown> | null }).field_values ?? {}) as Record<string, unknown>
    const review = reviewOnNewStatementVersion(preliminaryReviewOf(priorValues), { version: statementVersion, documentId: input.documentId, at: receivedAt })
    const { data: prelimCdErrRows, error: prelimCdErr } = await supabase
      .from("closing_disclosure_agreement")
      .update({
        preliminary_cd_uploaded_at: receivedAt,
        preliminary_cd_document_id: input.documentId,
        preliminary_cd_uploaded_by: auth.userId,
        field_values: { ...priorValues, preliminary_statement: review },
        // Don't downgrade status if the agent already started drafting.
      })
      .eq("id", existing.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
    if (prelimCdErr || (prelimCdErrRows ?? []).length !== 1) return { success: false as const, error: `Could not record the preliminary CD upload: ${prelimCdErr?.message ?? "no CDA row of this deal matched"}` }
    cdaId = existing.id
  } else {
    const review = reviewOnNewStatementVersion(null, { version: statementVersion, documentId: input.documentId, at: receivedAt })
    const { data: created, error } = await supabase
      .from("closing_disclosure_agreement")
      .insert({
        transaction_id: input.transactionId,
        brokerage_id: txn.brokerage_id,
        agent_id: agent.id,
        status: "pending",
        preliminary_cd_uploaded_at: receivedAt,
        preliminary_cd_document_id: input.documentId,
        preliminary_cd_uploaded_by: auth.userId,
        field_values: { preliminary_statement: review },
        revision_number: 1,
      })
      .select("id")
      .single()
    if (error || !created) return { success: false as const, error: error?.message ?? "create_failed" }
    cdaId = created.id
    await emitCdaGenerated({ cdaId, transactionId: input.transactionId, brokerageId: txn.brokerage_id, actorUserId: auth.userId, via: "preliminary_cd_upload" })
  }
  const versionLabel = statementVersion > 1 ? ` (revised statement, version ${statementVersion})` : ""

  // Keep-one: closing_notifications was a write-only ledger (nothing reads it);
  // `notifications` below is the canonical in-app surface and already carries
  // this exact closing event to the same agent — repointed, duplicate removed.

  // In-app notification + activity (existing tables). Blind-spot burn-down
  // (lane 75D, notification fan-out census) — bestEffort (this file's own
  // wrapper, §6): `supabase` here is the cookie session client, so
  // sentinelWrite's self_heal_events ledger write would be RLS-refused.
  await bestEffort(supabase.from("notifications").insert({
    user_id: agent.user_id,
    brokerage_id: txn.brokerage_id,
    type: "preliminary_cd_received",
    title: statementVersion > 1 ? "Revised preliminary statement received" : "Preliminary CD ready",
    body: `Preliminary CD uploaded${txn.property_address ? ` for ${txn.property_address}` : ""}${versionLabel}. ${statementVersion > 1 ? "Review the corrected figures against the executed contract and the waterfall." : "Draft your CDA now."}`,
    entity_type: "transaction",
    entity_id: input.transactionId,
    priority: "high",
    channel: "in_app",
  }), "the preliminary CD upload itself already succeeded; this is only the agent heads-up")

  // The record that the preliminary CD arrived and a CDA draft is now required.
  // A lost row here is a compliance step nobody knows is outstanding.
  const { error: prelimCdActivityError } = await supabase.from("activities").insert({
    transaction_id: input.transactionId,
    brokerage_id: txn.brokerage_id,
    agent_id: txn.agent_id,
    entity_type: "transaction",
    activity_type: "preliminary_cd_received",
    title: statementVersion > 1 ? `Preliminary statement received — version ${statementVersion}` : "Preliminary CD received",
    description: `TC / title uploaded the preliminary closing disclosure${versionLabel}. ${statementVersion > 1 ? "Review it against the executed contract + waterfall." : "CDA draft required."}`,
    priority: "high",
    status: "pending",
    notes: JSON.stringify({ cda_id: cdaId, document_id: input.documentId, version: statementVersion }),
  })
  if (prelimCdActivityError) {
    console.error("[cdaPortal] preliminary_cd_received activity REJECTED — the CDA-required step will not appear on the transaction:", prelimCdActivityError.message)
  }

  // ── Cross-party notifications + task (additive) ───────────────────────
  // Existing code above notified the AGENT. Spec calls for cross-portal
  // fan-out so TC + buyer/seller portals also see the CD landed.

  // Resolve the deal's coordinator(s) (if assigned) and notify them too.
  // transactions.coordinator_id FKs transaction_coordinators.id — it is NOT a users.id and must never be written as
  // notifications.user_id (it was, so the heads-up could never land). The person is crossed through the ONE coordinator
  // crossing — lib/auth/agent-work-oversight.ts resolveDealCoordinatorUserIds: tenant-pinned, ACTIVE rows only, the deal's own
  // column and its transaction_assignments rows. A crossing that cannot be read sends no heads-up and says so.
  const { data: txnFull, error: txnFullErr } = await supabase
    .from("transactions")
    .select("buyer_contact_id, seller_contact_id, contact_id")
    .eq("id", input.transactionId)
    .eq("brokerage_id", txn.brokerage_id)
    .maybeSingle()
  if (txnFullErr) console.error(`[cda-portal] the deal's contacts could not be read for the CDA task and fan-out: ${txnFullErr.message}`)
  const { createServiceClient: coordinatorReadClient } = await import("@/lib/supabase/service")
  const { resolveDealCoordinatorUserIds } = await import("@/lib/auth/agent-work-oversight")
  const dealCoordinators = await resolveDealCoordinatorUserIds(coordinatorReadClient(), txn.brokerage_id, [input.transactionId])
  if (!dealCoordinators.ok) console.error(`[cda-portal] the deal's coordinator could not be resolved — no TC heads-up sent: ${dealCoordinators.error}`)
  for (const tcUserId of dealCoordinators.ok ? dealCoordinators.userIdsByDeal.get(input.transactionId) ?? [] : []) {
    await bestEffort(supabase.from("notifications").insert({
      user_id:      tcUserId,
      brokerage_id: txn.brokerage_id,
      type:         "preliminary_cd_received",
      title:        "Preliminary CD ready for CDA",
      body:         `Preliminary CD uploaded${txn.property_address ? ` for ${txn.property_address}` : ""}. Coordinate with the agent on the CDA.`,
      entity_type:  "transaction",
      entity_id:    input.transactionId,
      priority:     "high",
      channel:      "in_app",
    }), "the preliminary CD upload itself already succeeded; this is only the TC heads-up")
  }

  // Create a "Draft and submit CDA" task for the agent so it shows up in
  // their tasks queue alongside the notification. Resolve agents.id as
  // assigned_to_agent_id (FK target).
  const cdaHolder = await (await import("@/lib/notifications/brokerage-admins")).taskAssignee(coordinatorReadClient(), txn.brokerage_id, { preferred: txn.agent_id, title: "Draft and submit CDA", body: "Preliminary CD landed. Draft the commission disbursement and submit it to compliance.", flow: "cda_draft_task", entityType: "transaction", entityId: input.transactionId })
  const { error: cdaTaskErr } = !cdaHolder.agentId ? { error: { message: cdaHolder.error ?? "no one to assign it to" } } : await supabase.from("tasks").insert({
    brokerage_id:         txn.brokerage_id,
    contact_id:           (txnFull as any)?.buyer_contact_id
                          ?? (txnFull as any)?.contact_id
                          ?? null,
    transaction_id:       input.transactionId,
    assigned_to_agent_id: cdaHolder.agentId,
    title:                "Draft and submit CDA",
    description:          `Preliminary CD landed. Open the transaction to draft your commission disbursement, sign off, and submit to compliance for approval.`,
    due_date:             new Date(Date.now() + 2 * 86_400_000).toISOString(),
    assignee_type:        "agent",
    source:               "cda_workflow",
    status:               "pending",
    priority:             "high",
  })
  if (cdaTaskErr) console.error(`[cda-portal] 'Draft and submit CDA' task NOT created: ${cdaTaskErr.message}`)

  // Fan out via the canonical kernel event router so any sequences listening
  // for CD_RECEIVED auto-enroll, buyer/seller portals get a transparency
  // update (when a template exists for the event), and downstream listeners
  // pick it up uniformly.
  try {
    // emitKernelEvent also writes the cd_received audit row this path never had.
    const { emitKernelEvent } = await import("@/lib/kernel/emit")
    const { KernelEvent }     = await import("@/lib/kernel/events")
    await emitKernelEvent({
      event:           KernelEvent.CD_RECEIVED,
      brokerageId:     txn.brokerage_id,
      entityType:      "transaction",
      entityId:        input.transactionId,
      transactionId:   input.transactionId,
      buyerContactId:  (txnFull as any)?.buyer_contact_id  ?? undefined,
      sellerContactId: (txnFull as any)?.seller_contact_id ?? undefined,
      contactId:       (txnFull as any)?.contact_id        ?? undefined,
      agentUserId:     auth.userId,
      actorUserId:     auth.userId,
      metadata:        { cdaId, documentId: input.documentId, version: statementVersion },
    })
  } catch { /* fan-out is best-effort; agent + TC already notified above */ }

  revalidatePath(`/dashboard/transactions/${input.transactionId}`)
  return { success: true as const, cdaId, version: statementVersion }
}

// ─── 2. Agent draft / update ─────────────────────────────────────────────────

export async function draftOrUpdateCdaAction(input: {
  transactionId: string
  commissionBreakdown: Record<string, unknown>
  notes?: string
  grossCommission?: number
  agentNet?: number
  brokerageNet?: number
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { transactionId: input?.transactionId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: txn } = await supabase
    .from("transactions")
    .select("id, brokerage_id, agent_id")
    .eq("id", input.transactionId)
    .maybeSingle()
  if (!txn || txn.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "transaction_not_found" }
  }
  // Only the assigned agent can draft.
  if (auth.agentId !== txn.agent_id) {
    return { success: false as const, error: "only_assigned_agent_can_draft" }
  }
  // WAVE 152 (152H): only a deal whose CDA policy is CDA gets a CDA — a deal that opened under the no-CDA policy keeps closing without one.
  const policy = await dealCdaMode(txn.brokerage_id, input.transactionId)
  if (!policy.ok) return { success: false as const, error: CDA_MODE_UNREADABLE }
  if (policy.mode !== "cda") return { success: false as const, error: `deal_closes_without_cda: ${policy.explanation}` }

  const { data: existing } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, status, revision_number")
    .eq("transaction_id", input.transactionId)
    .maybeSingle()

  // Lock once approved.
  if (existing && existing.status === "approved") {
    return { success: false as const, error: "cda_already_approved" }
  }

  // Status transitions: pending|changes_requested → drafting; submitted stays.
  const nextStatus =
    !existing || existing.status === "pending" || existing.status === "awaiting_preliminary_cd"
      ? "drafting"
      : existing.status === "changes_requested"
        ? "drafting"
        : existing.status

  const payload = {
    commission_breakdown: input.commissionBreakdown,
    notes: input.notes ?? null,
    gross_commission: input.grossCommission ?? null,
    agent_net: input.agentNet ?? null,
    brokerage_net: input.brokerageNet ?? null,
    status: nextStatus,
    agent_drafted_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  }

  let cdaId: string
  let revision = 1
  if (existing) {
    cdaId = existing.id
    revision = existing.revision_number
    const { data: cdaSaveErrRows, error: cdaSaveErr } = await supabase.from("closing_disclosure_agreement").update(payload).eq("id", cdaId).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
    if (cdaSaveErr || (cdaSaveErrRows ?? []).length !== 1) return { success: false as const, error: `Could not save the CDA: ${cdaSaveErr?.message ?? "no CDA row of this deal matched"}` }
  } else {
    const { data: created, error } = await supabase
      .from("closing_disclosure_agreement")
      .insert({
        ...payload,
        transaction_id: input.transactionId,
        brokerage_id: txn.brokerage_id,
        // The gate above already established auth.agentId === txn.agent_id, so
        // the assigned agent's agents id is what this row is stamped with.
        agent_id: txn.agent_id,
        revision_number: 1,
      })
      .select("id")
      .single()
    if (error || !created) return { success: false as const, error: error?.message ?? "create_failed" }
    cdaId = created.id
    await emitCdaGenerated({ cdaId, transactionId: input.transactionId, brokerageId: txn.brokerage_id, actorUserId: auth.userId, via: "agent_draft" })
  }

  await recordRevision({
    cdaId,
    revisionNumber: revision,
    status: nextStatus,
    action: "drafted",
    commissionBreakdown: input.commissionBreakdown,
    notes: input.notes ?? null,
    actedBy: auth.userId,
  })

  revalidatePath(`/dashboard/transactions/${input.transactionId}`)
  return { success: true as const, cdaId, status: nextStatus }
}

// ─── 3. Agent sign-off + submit ──────────────────────────────────────────────

export async function submitCdaForApprovalAction(input: { cdaId: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: cda } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id, agent_id, status, revision_number, generated_pdf_url, field_values, gross_commission, agent_net")
    .eq("id", input.cdaId)
    .maybeSingle()
  if (!cda || cda.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "not_found" }
  }
  // Both sides are agents-class now: auth.agentId is agents.id (lib/kernel/api-auth
  // says so in capitals) and so is cda.agent_id. Comparing across the two id
  // spaces is what used to lock the assigned agent out of their own CDA.
  if (!auth.agentId || auth.agentId !== cda.agent_id) {
    return { success: false as const, error: "only_assigned_agent_can_submit" }
  }
  if (!["pending", "drafting", "changes_requested"].includes(cda.status)) {
    return { success: false as const, error: `cannot_submit_from_status:${cda.status}` }
  }
  // WAVE 152 (152H): a deal switched away from a CDA (or opened under the no-CDA policy) is never submitted as one.
  const submitPolicy = await dealCdaMode(cda.brokerage_id, cda.transaction_id)
  if (!submitPolicy.ok) return { success: false as const, error: CDA_MODE_UNREADABLE }
  if (submitPolicy.mode !== "cda") return { success: false as const, error: `deal_closes_without_cda: ${submitPolicy.explanation}` }

  // ── FULL DOCUMENT COMPLIANCE, BEFORE THE CDA CAN BE ACCEPTED ───────────────
  // The owner's process: the preliminary HUD arrives, the agent fills the CDA
  // from the brokerage's template, and FULL COMPLIANCE OF ALL DOCUMENTS IN THE
  // FILE IS RUN BEFORE THE CDA IS ACCEPTED. This rail had a signature pre-scan
  // and a contract/fee audit but never checked the deal FILE — so a CDA could
  // reach the compliance officer with disclosures missing, documents rejected
  // or signatures outstanding, and the first person to notice would be the
  // closing agent holding a disbursement instruction for an incomplete deal.
  // runFinalComplianceCheck is the canonical gate (required documents present,
  // nothing rejected, every signature/initial complete, no open blocking
  // compliance check) and it reuses canProceedToClosingPrep rather than
  // re-implementing it. BLOCKING, with the blockers named so the agent knows
  // what to fix — an unexplained refusal on a commission is worse than none.
  const { runFinalComplianceCheck } = await import("@/lib/transactions/final-compliance-check")
  const fileCheck = await runFinalComplianceCheck(cda.transaction_id, cda.brokerage_id)
  if (!fileCheck.passed) {
    return {
      success: false as const,
      error: "final_compliance_failed",
      blockers: fileCheck.blockers,
    }
  }

  // ── ASK AT CLOSING (wave 145, lane 145C — owner rulings 6/7) ─────────────────
  // Signed agreements → current effective terms → offer/counter/addenda → settlement → waterfall are compared
  // (lib/commission/closing-verification.ts), and the agent answers ONE question before the commission is submitted: is
  // any executed change unrecorded? The question is a blocking compliance-log row; it is asked here (after the file check,
  // so it never blocks that check before it was asked) and answered on the CDA page. A "yes" holds the CDA until the
  // executed evidence is recorded; the answer itself never changes a term, an agreement or a ledger row. The service
  // client is used only after the assigned-agent gate above (the agent cannot write the compliance log under RLS).
  {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { ensureClosingAttestationAsked, closingAttestationState } = await import("@/lib/commission/closing-verification")
    const svcForAttestation = createServiceClient()
    const asked = await ensureClosingAttestationAsked(svcForAttestation as never, { brokerageId: cda.brokerage_id, transactionId: cda.transaction_id })
    if (!asked.ok) return { success: false as const, error: "closing_attestation_unavailable", blockers: [asked.error] }
    const state = await closingAttestationState(svcForAttestation as never, { brokerageId: cda.brokerage_id, transactionId: cda.transaction_id })
    if (!state.ok) return { success: false as const, error: "closing_attestation_unavailable", blockers: [state.error] }
    if (state.status !== "pass") {
      return {
        success: false as const,
        error: "closing_attestation_required",
        blockers: [state.reason ?? "Confirm whether any executed change (agreement amendment, contract addendum, fee change) is unrecorded."],
      }
    }
  }

  const now = new Date().toISOString()

  // CONTRACT/FEE AUDIT at submit — the AI matches the agent's brokerage CONTRACT (split + cap)
  // and OUTSTANDING FEES against the CDA the agent filled in, and stamps the verdict onto the CDA
  // so the compliance packet is complete the moment it lands: the signature last-scan (below) PLUS
  // the contract/CDA discrepancies + fee deduction check, on record at submit. Best-effort — the
  // live queue re-computes it and approveCdaAction re-checks it as the hard gate.
  let submitAudit: Record<string, unknown> | null = null
  let submitVerdict: Awaited<ReturnType<typeof loadCdaContractVerdict>> | null = null
  try {
    submitVerdict = await loadCdaContractVerdict(supabase, cda as Parameters<typeof loadCdaContractVerdict>[1])
    if (submitVerdict) {
      submitAudit = {
        at: now,
        passed: submitVerdict.passed,
        contract_split_pct: submitVerdict.contractSplitPct,
        cap_reached: submitVerdict.capReached,
        outstanding_fees: submitVerdict.outstandingFees,
        // THE DEDUCTION LINE, beside the total it comes from (wave 26). This is
        // what compliance confirms appears on the CDA, and what makes the
        // agent's disbursement readable as share − fees rather than the raw
        // split. Surfaced, never a blocker: `passed` above is untouched by it.
        fee_deduction: {
          amount:         submitVerdict.feeDeduction.amount,
          required:       submitVerdict.feeDeduction.required,
          net_after_fees: submitVerdict.feeDeduction.netAfterFees,
        },
        discrepancies: submitVerdict.discrepancies,
      }
    }
  } catch { /* audit is informational at submit; approval gate still enforces */ }

  // PLATFORM-MEMBERSHIP DISPOSITION — where do the broker-side steps run? If the brokerage is not on
  // the platform (a solo agent whose managing brokerage isn't a customer), there's no in-app broker /
  // compliance user, so the CDA is handled through the agent's EXTERNAL form platform, not the in-app
  // compliance→broker-sign queue.
  const { data: subBrokerage } = await supabase
    .from("brokerages")
    .select("plan_tier, brokerage_on_platform")
    .eq("id", cda.brokerage_id)
    .maybeSingle()
  const { resolveDispositionRoute } = await import("@/lib/platform/disposition-route")
  const disposition = resolveDispositionRoute({
    planTier: (subBrokerage as { plan_tier?: string | null } | null)?.plan_tier ?? null,
    brokerageOnPlatform: (subBrokerage as { brokerage_on_platform?: boolean | null } | null)?.brokerage_on_platform ?? null,
  })

  // AUTONOMOUS DISPUTE DETECTION — a BLOCKER contract mismatch means the CDA's split/gross doesn't
  // agree with the agent's contract. The Finance Manager acts: auto-file the dispute for the on-platform
  // broker, or flag the agent to raise it with their external brokerage. Best-effort.
  try {
    const { autoDetectCommissionDispute } = await import("@/lib/finance/auto-dispute")
    await autoDetectCommissionDispute(supabase, {
      transactionId: cda.transaction_id,
      brokerageId: cda.brokerage_id,
      discrepancies: submitVerdict?.discrepancies ?? null,
      dispositionRoute: disposition.route,
    })
  } catch { /* auto-dispute is best-effort — the approval gate still blocks a mismatch */ }

  // The AGENT signs the CDA via their configured e-sign provider BEFORE it goes to
  // compliance (per spec). Provider-agnostic + best-effort; the in-app sign-off below
  // is the authoritative gate and is never blocked by an e-sign transport failure.
  const { data: subTxn } = await supabase
    .from("transactions")
    .select("property_address")
    .eq("id", cda.transaction_id)
    .maybeSingle()
  const { dispatchCdaSignerEsign } = await import("@/lib/transactions/cda-esign")
  const agentEsign = await dispatchCdaSignerEsign(supabase, {
    brokerageId: cda.brokerage_id,
    signerUserId: auth.userId,
    signerRole: "agent",
    transactionId: cda.transaction_id,
    filledPdfUrl: (cda as { generated_pdf_url?: string | null }).generated_pdf_url ?? null,
    propertyAddress: (subTxn as { property_address?: string | null } | null)?.property_address ?? null,
  })

  const submitPriorFieldValues = ((cda as { field_values?: Record<string, unknown> | null }).field_values ?? {}) as Record<string, unknown>
  const { data: cdaSubmitErrRows, error: cdaSubmitErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      status: "submitted",
      agent_signed_off_at: now,
      agent_signed_off_by: auth.userId,
      agent_submitted_at: now,
      agent_submitted_by: auth.userId,
      field_values: { ...submitPriorFieldValues, agent_esign: { mode: agentEsign.mode, provider: agentEsign.provider, envelope_id: agentEsign.envelopeId ?? null, status: agentEsign.status ?? null, handoff_url: agentEsign.handoffUrl ?? null, dispatched: agentEsign.dispatched, reason: agentEsign.reason, at: now }, disposition: disposition.route, ...(submitAudit ? { submit_audit: submitAudit } : {}) },
      updated_at: now,
    })
    .eq("id", cda.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
  if (cdaSubmitErr || (cdaSubmitErrRows ?? []).length !== 1) return { success: false as const, error: `Could not submit the CDA: ${cdaSubmitErr?.message ?? "no CDA row of this deal matched"}` }

  await recordRevision({
    cdaId: cda.id,
    revisionNumber: cda.revision_number,
    status: "submitted",
    action: "submitted",
    actedBy: auth.userId,
  })

  // DISCREPANCY SURFACE — carried over from the deleted cda-workflow.ts, which
  // raised a cda_review_required activity when the computed commission disagreed
  // with the contract. Here the same check is strictly stronger (live split, cap
  // and outstanding fees, not just gross), so the activity now rides the verdict
  // that actually gates approval instead of a parallel comparison.
  if (submitVerdict && !submitVerdict.passed) {
    await bestEffort(
      supabase.from("activities").insert({
        transaction_id: cda.transaction_id,
        brokerage_id:   cda.brokerage_id,
        entity_type:    "transaction",
        activity_type:  "cda_review_required",
        title:          "CDA discrepancy — review before approving",
        description:    `The submitted CDA disagrees with the agent's contract in ${submitVerdict.discrepancies.length} place${submitVerdict.discrepancies.length === 1 ? "" : "s"}. Approval is blocked until it is resolved or manually overridden.`,
        priority:       "urgent",
        status:         "pending",
        notes:          JSON.stringify({ cda_id: cda.id, discrepancies: submitVerdict.discrepancies }),
      }),
      "this only SURFACES the discrepancy for a human; approval is blocked by submitVerdict itself, not by this row, so losing it must not roll back a CDA the agent has already submitted — but the loss is now logged instead of silent",
    )
  }

  // Run signature/initials pre-scan so compliance sees gate status the
  // moment the CDA hits their queue. Best-effort — never blocks submission.
  // Approval-time gate is enforced separately in approveCdaAction.
  try {
    await runSignatureCheckForCdaAction({ cdaId: cda.id })
  } catch { /* informational pre-scan; approval gate still enforces */ }

  // KERNEL LEDGER. Carried over from lib/transactions/cda-workflow.ts (deleted —
  // it was a second, weaker rail on this same table). The lifecycle ledger is how
  // the OS reconstructs what happened to a deal; losing the cda.submitted event
  // when the duplicate went away would have left a hole in the audit trail.
  try {
    const { transitionLifecycle } = await import("@/lib/kernel/lifecycle")
    await transitionLifecycle({
      brokerageId: cda.brokerage_id,
      entityType:  "transaction",
      entityId:    cda.transaction_id,
      fromState:   "cda_pending",
      toState:     "cda_submitted",
      actorUserId: auth.userId,
      actorRole:   "agent",
      eventType:   "cda.submitted",
      metadata:    { cda_id: cda.id, disposition: disposition.route },
    })
  } catch { /* ledger is best-effort — the CDA already moved */ }

  if (disposition.route === "external_form_platform") {
    // No in-app broker/compliance — the broker-side steps happen through the agent's external form
    // platform. Tell the AGENT the CDA is theirs to route to their brokerage; skip the in-app queue.
    await bestEffort(supabase.from("notifications").insert({
      user_id: auth.userId,
      brokerage_id: cda.brokerage_id,
      type: "cda_route_external",
      title: "Send your signed CDA to your brokerage",
      body: "Your brokerage isn't on the platform, so your signed CDA is ready to send through your configured form platform for their broker signature and compliance.",
      entity_type: "transaction",
      entity_id: cda.transaction_id,
      priority: "high",
      channel: "in_app",
    }), "the CDA disposition itself already recorded; this is only the agent heads-up")
  } else {
    // Notify in-app compliance for the brokerage.
    const { data: complianceUsers } = await supabase
      .from("users")
      .select("id")
      .eq("brokerage_id", cda.brokerage_id)
      .in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES, "compliance_officer"])

    for (const u of complianceUsers ?? []) {
      await bestEffort(supabase.from("notifications").insert({
        user_id: u.id,
        brokerage_id: cda.brokerage_id,
        type: "cda_submitted",
        title: "CDA submitted for approval",
        body: "Agent has signed off and submitted a CDA for review.",
        entity_type: "transaction",
        entity_id: cda.transaction_id,
        priority: "medium",
        channel: "in_app",
      }), "the CDA submission itself already recorded; this is only the compliance heads-up")
    }
  }

  // Keep-one: closing_notifications was a write-only ledger (nothing reads it,
  // and this row carried no recipient). The canonical `notifications` inserts
  // above already deliver cda_submitted to the real audience (compliance users,
  // or the solo agent on the external route) — repointed, duplicate removed.

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const }
}

// ─── 4a. Compliance approves ─────────────────────────────────────────────────

export async function approveCdaAction(input: { cdaId: string }) {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false as const, error: machine } } // a machine never approves (MN2 P2-3)
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: cda } = await supabase
    .from("closing_disclosure_agreement")
    .select(
      "id, transaction_id, brokerage_id, agent_id, status, agent_signed_off_at, revision_number, signature_check_passed, manual_override_by, gross_commission, agent_net, brokerage_net, field_values",
    )
    .eq("id", input.cdaId)
    .maybeSingle()
  if (!cda || cda.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "not_found" }
  }
  // WAVE 155 (lane 155R8, D 152) — THE ONE DECISION RECORD AT THE CDA-RELEASE SINK: the pure sink rule decides before every gate
  // below; the approval runs inside ledgerToolCall (claim → gates + update → settle on ONE row; detail.governance names the gates).
  // WAVE 159 (lane 159A2, R2A-13): the row also records the TERMS approved (detail.approved_terms — revision + money in cents). It is
  // the approver's evidence the release door re-derives approval from: settled 'executed' only when every gate passed, written on
  // the service client to a table the deal's agent cannot write — unlike the CDA row's own status / compliance_approved_* columns.
  const { ledgerToolCall, governanceRecord } = await import("@/lib/kernel/action-ledger"); const cdaGates = ["canApproveCda (compliance role + submitted + agent e-signed)", "dealCdaMode", "cdaFigureGate", "signature / contract checks (or logged manual override)", "freshClosingFileGate"]
  return ledgerToolCall({ brokerageId: auth.brokerageId, action: "closing.cda.approve", channel: "cda_sink", actor: { type: "user", userId: auth.userId, agentId: auth.agentId }, subject: { type: "closing_disclosure_agreement", id: cda.id }, riskClass: "FINANCIAL", systemSource: "cda", reasonCode: "HUMAN_REQUESTED", trustClass: "authorized_human", approvalBasis: "policy_permitted", dependencies: [{ type: "closing_disclosure_agreement", id: cda.id, version: cda.revision_number ?? null }], detail: { approved_terms: cdaTermsOf(cda), governance: governanceRecord({ plane: "closing", verdict: "pass", scope: { brokerageId: auth.brokerageId, userId: auth.userId }, actor: { type: "user", id: auth.userId }, entity: { type: "closing_disclosure_agreement", id: cda.id, version: cda.revision_number ?? null }, objective: "closing.cda.approve", policyConstraints: ["sink rule (D 152): closing / CDA release", ...cdaGates], rationale: "compliance approval of a disbursement authorization (the session's own click)", trustClass: "authorized_human", approvalBasis: "policy_permitted" }) } }, async () => {
  // Platform-membership guard — in-app compliance approval only applies when the brokerage is on the
  // platform. For a solo agent whose brokerage is external, there's no in-app compliance officer; the
  // CDA is approved/signed through their external form platform.
  if ((await loadCdaDispositionRoute(supabase, cda.brokerage_id)) === "external_form_platform") {
    return { success: false as const, error: "handled_via_external_form_platform" }
  }
  // Shared state-machine gate (compliance role + submitted status + agent e-signed).
  const approveVerdict = canApproveCda({ status: cda.status, agentSignedOff: !!cda.agent_signed_off_at, role: auth.userType })
  if (!approveVerdict.ok) return { success: false as const, error: approveVerdict.error }
  // WAVE 152 (152H): compliance never approves a CDA on a deal whose CDA policy is no-CDA (opened before the opt-in, or switched off).
  const approvePolicy = await dealCdaMode(cda.brokerage_id, cda.transaction_id)
  if (!approvePolicy.ok) return { success: false as const, error: CDA_MODE_UNREADABLE }
  if (approvePolicy.mode !== "cda") return { success: false as const, error: `deal_closes_without_cda: ${approvePolicy.explanation}` }
  // FIGURE GATE (wave 142, lane 142C; owner: "broker cannot approve a CDA on unresolved inaccurate
  // figures"): a correction request against the title company's preliminary statement is still open —
  // the revised official statement has not arrived — so the disbursement cannot be authorized against
  // figures everyone agrees are wrong. No override: the fix is title's corrected statement.
  const figureGate = cdaFigureGate(preliminaryReviewOf((cda as { field_values?: Record<string, unknown> | null }).field_values))
  if (!figureGate.ok) return { success: false as const, error: figureGate.error }
  // Approval gate — required signatures/initials must be present on every
  // transaction document, OR a compliance manager must have invoked manual
  // override (with a logged reason). signature_check_passed === null is
  // grandfathered for legacy CDAs created before the gate existed.
  if (cda.signature_check_passed === false && !cda.manual_override_by) {
    return {
      success: false as const,
      error: "signature_check_failed_use_manual_override",
    }
  }
  // Contract gate — the agent's brokerage CONTRACT (split + cap) must agree with
  // the CDA's split. A BLOCKER-level mismatch can't be approved without the same
  // manual override the signature gate uses. Computed live from the current contract.
  const contractVerdict = await loadCdaContractVerdict(supabase, cda)
  if (contractVerdict && !contractVerdict.passed && !cda.manual_override_by) {
    return {
      success: false as const,
      error: "contract_check_failed_use_manual_override",
    }
  }
  // WAVE 153 (lane 153D): the closing file as it stands NOW (required documents, settlement comparison, blocking checks).
  const fileGate = await freshClosingFileGate(cda.transaction_id, cda.brokerage_id)
  if (!fileGate.ok) return { success: false as const, error: fileGate.error }

  const now = new Date().toISOString()
  // Compliance APPROVES — it does NOT apply the broker's signature. broker_approved_at
  // / broker_id are set later by brokerSignCdaAction (a separate, explicit step), and
  // the cda_delivered milestone completes only when the signed CDA is sent to title.
  const { data: cdaApproveErrRows, error: cdaApproveErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      status: "approved",
      compliance_approved_at: now,
      compliance_approved_by: auth.userId,
      updated_at: now,
    })
    .eq("id", cda.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
  if (cdaApproveErr || (cdaApproveErrRows ?? []).length !== 1) return { success: false as const, error: `Could not record compliance approval: ${cdaApproveErr?.message ?? "no CDA row of this deal matched"}` }

  await recordRevision({
    cdaId: cda.id,
    revisionNumber: cda.revision_number,
    status: "approved",
    action: "approved",
    actedBy: auth.userId,
  })

  // KERNEL LEDGER — carried over from the deleted lib/transactions/cda-workflow.ts.
  // NOTE the deliberate difference from that rail: it completed the cda_delivered
  // milestone HERE and shipped the disbursement authorization to title the instant
  // compliance approved, skipping the broker's signature entirely. The owner's
  // process is compliance approves → the BROKER SIGNS → it is sent to the closing
  // agent with a record of the send, so the milestone stays with
  // sendCdaToTitleAction where the delivery actually happens.
  //
  // eventType was the dotted string "cda.approved" (CLAUDE.md §6 defect class —
  // lib/kernel/lifecycle.ts's identity arm only accepts a lifecycle STATE name it
  // has a key for, or a canonical KernelEvent VALUE; "cda.approved" is neither, so
  // processKernelEvent was NEVER CALLED here). KernelEvent.CDA_APPROVED IS that
  // value ('cda_approved') and is a live campaign_sequences.trigger_event
  // (scripts/check-vocabularies.ts) with zero writers before this — a brokerage
  // that configured a sequence on it could never have had it fire (kernel-event-census-z1
  // NEITHER list). The reactor's enrollMatchingSequences (lib/kernel/event-reactor.ts:144)
  // runs generically on every processKernelEvent call, so naming the canonical value
  // is the whole fix — no new fanout template needed for this compliance-facing event.
  try {
    const { transitionLifecycle } = await import("@/lib/kernel/lifecycle")
    await transitionLifecycle({
      brokerageId: cda.brokerage_id,
      entityType:  "transaction",
      entityId:    cda.transaction_id,
      fromState:   "cda_submitted",
      toState:     "cda_approved",
      actorUserId: auth.userId,
      actorRole:   (auth.userType ?? "compliance_officer") as never,
      eventType:   KernelEvent.CDA_APPROVED,
      metadata:    { cda_id: cda.id, approver_role: auth.userType },
    })
  } catch { /* ledger is best-effort — the approval is already recorded */ }

  // Notify the agent that compliance cleared it — now awaiting the broker's signature.
  // notifications.user_id FKs users while cda.agent_id is agents-class, so this
  // is the one direction that genuinely has to be resolved back.
  const notifyUserId = await resolveUserIdForAgentRecord(supabase, cda.agent_id ?? "")
  if (notifyUserId) {
    await supabase.from("notifications").insert({
      user_id: notifyUserId,
      brokerage_id: cda.brokerage_id,
      type: "cda_approved",
      title: "CDA approved by compliance",
      body: "Compliance approved your CDA. The broker will sign it next, then it's sent to the closing agent.",
      entity_type: "transaction",
      entity_id: cda.transaction_id,
      priority: "medium",
      channel: "in_app",
    })
  }

  // Trigger the BROKER signature step — notify the brokerage's broker(s)/admin(s).
  const { data: brokers } = await supabase
    .from("users")
    .select("id")
    .eq("brokerage_id", cda.brokerage_id)
    .in("user_type", [...BROKERAGE_FINANCE_ADMIN_USER_TYPES])
    .limit(10)
  for (const b of (brokers ?? []) as Array<{ id: string }>) {
    await bestEffort(supabase.from("notifications").insert({
      user_id: b.id,
      brokerage_id: cda.brokerage_id,
      type: "cda_awaiting_broker_signature",
      title: "✍️ A CDA needs your signature",
      body: "Compliance approved a Commission Disbursement Authorization. Sign it to authorize the disbursement, then it goes to the closing agent.",
      entity_type: "transaction",
      entity_id: cda.transaction_id,
      priority: "high",
      channel: "in_app",
    }), "the compliance approval itself already recorded; this is only the broker heads-up")
  }

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const }
  })
}

// ─── 4c. Broker signs the approved CDA (the final authorization) ─────────────
// After compliance approval, the BROKER signs the CDA — the second signature (the
// agent already signed before submitting). Only then can it be sent to title. If an
// e-sign provider is configured in the brokerage's integration settings, the broker's
// signature is captured through it; this records the broker sign-off either way.
export async function brokerSignCdaAction(input: { cdaId: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: cda } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id, agent_id, status, broker_approved_at, revision_number, generated_pdf_url, field_values, gross_commission, agent_net, brokerage_net")
    .eq("id", input.cdaId)
    .maybeSingle()
  if (!cda || cda.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "not_found" }
  }
  // WAVE 159 (lane 159A2, R2A-13 / R2A-15): THE SIGNATURE IS THE SIGNING DOOR'S RECORD, NOT THE ROW'S DATE. broker_approved_at is a
  // column the deal's agent can write, so "already signed" is decided from this door's own ledger row (closing.cda.broker_sign,
  // executed, by someone who is not the deal's agent) for the CDA's terms AND payee lines as they stand now. A date with no such
  // record — or one for other figures or payees — is not a signature: the broker signs below as if unsigned, and the new row names
  // what was signed (detail.signed_terms: the terms in cents + every referral / team payee line). The release door sends only that.
  const signTerms = cdaTermsOf(cda)
  const signRecord = await readCdaReleaseEvidence(cda)
  if (!signRecord.ok) return { success: false as const, error: signRecord.error }
  const signPayeeRead = await readCdaPayeeRows(cda)
  if (!signPayeeRead.ok) return { success: false as const, error: signPayeeRead.error }
  const signPayees = cdaPayeeSnapshot(signPayeeRead.rows)
  const onRecord = cda.broker_approved_at ? verifyCdaSignatureEvidence({ rows: signRecord.rows, dealAgentUserId: signRecord.dealAgentUserId, current: signTerms }) : null
  if (onRecord?.ok && reconcileCdaPayees(onRecord.signedPayees, signPayees).ok) return { success: true as const } // idempotent — signed, on the record, for exactly this
  // Platform-membership guard — in-app broker signature only applies when the brokerage is on the
  // platform. For a solo agent whose brokerage is external, the broker signs through their external
  // form platform, not here (their signed copy comes back through returnExternallySignedCdaAction).
  if ((await loadCdaDispositionRoute(supabase, cda.brokerage_id)) === "external_form_platform") {
    return cda.broker_approved_at ? { success: true as const } : { success: false as const, error: "handled_via_external_form_platform" }
  }
  const unrecordedSignature = !!cda.broker_approved_at
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const act = async () => {
  // Shared state-machine gate (role + approved status). A date with no signing record is not a signature (above): brokerSigned false.
  const verdict = canBrokerSignCda({ status: cda.status, brokerSigned: false, role: auth.userType })
  if (!verdict.ok) return { success: false as const, error: verdict.error }
  // WAVE 153 (lane 153D): the broker's signature finalizes the commission — it is given on the closing file as it stands NOW.
  const signFileGate = await freshClosingFileGate(cda.transaction_id, cda.brokerage_id)
  if (!signFileGate.ok) return { success: false as const, error: signFileGate.error }

  const now = new Date().toISOString()

  // Dispatch the formal e-signature on the filled CDA through the broker's E-SIGN selection
  // (user → team → brokerage, else the DocuSign default) via the canonical dispatch core —
  // never a transaction-vendor read, never a Dotloop branch (wave 141). In-app when no certified
  // provider or no filled PDF. The in-app sign-off below is the authoritative state gate; e-sign
  // is the transport on top and never blocks it (dispatch is best-effort).
  const { data: txnRow } = await supabase
    .from("transactions")
    .select("property_address")
    .eq("id", cda.transaction_id)
    .maybeSingle()
  const { dispatchCdaSignerEsign } = await import("@/lib/transactions/cda-esign")
  const esign = await dispatchCdaSignerEsign(supabase, {
    brokerageId: cda.brokerage_id,
    signerUserId: auth.userId,
    signerRole: "broker",
    transactionId: cda.transaction_id,
    filledPdfUrl: (cda as { generated_pdf_url?: string | null }).generated_pdf_url ?? null,
    propertyAddress: (txnRow as { property_address?: string | null } | null)?.property_address ?? null,
  })

  const priorFieldValues = ((cda as { field_values?: Record<string, unknown> | null }).field_values ?? {}) as Record<string, unknown>
  const { data: cdaBrokerSignErrRows, error: cdaBrokerSignErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      broker_approved_at: now,
      broker_id: auth.userId,
      field_values: { ...priorFieldValues, broker_esign: { mode: esign.mode, provider: esign.provider, envelope_id: esign.envelopeId ?? null, status: esign.status ?? null, handoff_url: esign.handoffUrl ?? null, dispatched: esign.dispatched, reason: esign.reason, at: now } },
      updated_at: now,
    })
    .eq("id", cda.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
  if (cdaBrokerSignErr || (cdaBrokerSignErrRows ?? []).length !== 1) return { success: false as const, error: `Could not record the broker signature: ${cdaBrokerSignErr?.message ?? "no CDA row of this deal matched"}` }

  // AUTONOMOUS COMMISSION APPROVAL — the broker signing the CDA IS the broker approving the
  // commission (in the manual flow the broker calls markCommissionApproved). Advance the related
  // pending agent_commissions row pending → approved so it stops stalling in 'pending' after the CDA
  // is authorized and can reach payout. Broker-gated inside markCommissionApproved; idempotent (an
  // already-approved commission fails the transition guard and is ignored). Best-effort — never
  // blocks the broker sign-off.
  try {
    const { data: comm } = await supabase
      .from("agent_commissions")
      .select("id")
      .eq("transaction_id", cda.transaction_id)
      .eq("brokerage_id", cda.brokerage_id)
      .eq("status", "pending")
      .limit(1)
      .maybeSingle()
    if ((comm as { id?: string } | null)?.id) {
      const { markCommissionApproved } = await import("@/lib/kernel/financial")
      await markCommissionApproved({
        ctx: { userId: auth.userId, agentId: auth.agentId ?? null, brokerageId: cda.brokerage_id, userType: auth.userType as "broker" | "admin" | "superadmin" },
        commissionId: (comm as { id: string }).id,
        brokerageId: cda.brokerage_id,
        approvedBy: auth.userId,
      })
    }
  } catch { /* commission auto-approval is best-effort — the broker sign-off is the authoritative gate */ }

  // FINALIZATION LOCK (owner rule): a broker-signed CDA finalizes the transaction's
  // commission — it becomes immutable from here. First-writer-wins with the CD-upload
  // trigger; best-effort so it never blocks the sign-off.
  try {
    const { finalizeTransactionCommission } = await import("@/lib/commission/finalization")
    await finalizeTransactionCommission(supabase, cda.transaction_id, "cda_signed")
  } catch { /* finalization is best-effort */ }

  await recordRevision({
    cdaId: cda.id,
    revisionNumber: cda.revision_number,
    status: "approved",
    action: "approved",
    notes:
      esign.mode === "esign"
        ? `Broker signed the CDA via ${esign.provider} — authorized for delivery to the closing agent.`
        : "Broker signed the CDA in-app — authorized for delivery to the closing agent.",
    actedBy: auth.userId,
  })

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const, signMode: esign.mode, provider: esign.provider }
  }
  // LAW 5 + R2A-13: the signature leaves ONE receipt (settled 'executed' only when it was recorded) naming the signer and WHAT was
  // signed — the release door re-derives the broker's signature from this row, never from broker_approved_at.
  return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "closing.cda.broker_sign", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: cda.id }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { signed_terms: { terms: signTerms, payees: signPayees }, replaces_unrecorded_signature: unrecordedSignature } }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ─── 4b. Compliance sends back with changes ──────────────────────────────────

export async function requestCdaChangesAction(input: { cdaId: string; reason: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  if (!COMPLIANCE_ROLES.has(auth.userType)) {
    return { success: false as const, error: "forbidden" }
  }
  if (!input.reason?.trim()) return { success: false as const, error: "reason_required" }

  const { data: cda } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id, agent_id, status, revision_number")
    .eq("id", input.cdaId)
    .maybeSingle()
  if (!cda || cda.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "not_found" }
  }
  if (cda.status !== "submitted") {
    return { success: false as const, error: `cannot_send_back_from_status:${cda.status}` }
  }

  const now = new Date().toISOString()
  const nextRevision = cda.revision_number + 1
  const { data: cdaChangesErrRows, error: cdaChangesErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      status: "changes_requested",
      changes_requested_at: now,
      changes_requested_by: auth.userId,
      changes_requested_notes: input.reason.trim(),
      // Clear sign-off — agent has to re-sign on re-submit.
      agent_signed_off_at: null,
      agent_signed_off_by: null,
      revision_number: nextRevision,
      updated_at: now,
    })
    .eq("id", cda.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
  if (cdaChangesErr || (cdaChangesErrRows ?? []).length !== 1) return { success: false as const, error: `Could not record the change request: ${cdaChangesErr?.message ?? "no CDA row of this deal matched"}` }

  await recordRevision({
    cdaId: cda.id,
    revisionNumber: cda.revision_number,
    status: "changes_requested",
    action: "changes_requested",
    changesRequestedNotes: input.reason.trim(),
    actedBy: auth.userId,
  })

  // Notify agent. notifications.user_id FKs users; cda.agent_id is agents-class.
  const notifyUserId = await resolveUserIdForAgentRecord(supabase, cda.agent_id ?? "")
  if (notifyUserId) {
    await supabase.from("notifications").insert({
      user_id: notifyUserId,
      brokerage_id: cda.brokerage_id,
      type: "cda_changes_requested",
      title: "CDA needs changes",
      body: `Compliance returned the CDA with notes: ${input.reason.trim().slice(0, 200)}`,
      entity_type: "transaction",
      entity_id: cda.transaction_id,
      priority: "high",
      channel: "in_app",
    })
  }

  // Keep-one: closing_notifications was a write-only ledger (nothing reads it,
  // and this row carried no recipient). The canonical `notifications` insert
  // above already delivers cda_changes_requested to the agent — repointed,
  // duplicate removed.

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.cda.request_changes", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

/**
 * WAVE 145 (lane 145C, owner ruling 8) — THE CDA CORRECTION DOOR. An executed change after the CDA was approved (or sent to
 * title) re-opens it for correction: requestCdaChangesAction above only works from 'submitted' (a compliance review act), so an
 * APPROVED CDA kept instructing title on superseded terms. The executed-addendum path runs this automatically
 * (lib/offers/governing-terms-consequences.ts); this is the human door for a correction that arrived another way. Compliance
 * roster only (the same seats that send a CDA back); tenant from the session; the rule and the counted write live in
 * lib/commission/cda-correction.ts (service client after this gate). Nothing signed is edited — the CDA re-opens, a revision
 * row is written, and a CDA already delivered to title is flagged for re-send.
 */
export async function requestCdaCorrectionAction(input: { transactionId: string; reason: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { transactionId: input?.transactionId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  if (!COMPLIANCE_ROLES.has(auth.userType)) return { success: false as const, error: "forbidden" }
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(input?.transactionId ?? ""))) return { success: false as const, error: "invalid_transaction" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { reopenCdaForCorrection } = await import("@/lib/commission/cda-correction")
  const r = await reopenCdaForCorrection(createServiceClient() as never, {
    brokerageId: auth.brokerageId, transactionId: input.transactionId, reason: String(input.reason ?? ""), actedBy: auth.userId, source: "manual",
  })
  if (!r.ok) return { success: false as const, error: r.error }
  revalidatePath(`/dashboard/transactions/${input.transactionId}`)
  revalidatePath(`/dashboard/transactions/${input.transactionId}/cda`)
  return { success: true as const, outcome: r.result.outcome, resendToTitle: r.result.resendToTitle, detail: r.result.detail }
}

// ─── Reads ───────────────────────────────────────────────────────────────────

/**
 * The whole CDA record for one transaction PLUS its revision history.
 *
 * closing_disclosure_agreement_revisions is written on every state change of a
 * money instruction and this is the only reader of it in the codebase — an audit
 * trail nobody could see is not an audit trail. Surfaced on the transaction CDA
 * page ("CDA record & audit trail").
 *
 * Selects the delivery + post-close columns too, so a caller can tell whether the
 * signed CDA actually reached the closing agent and whether the final CD and the
 * check copy came back.
 */
export async function getCdaForTransactionAction(transactionId: string) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { transactionId: transactionId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: cda, error } = await supabase
    .from("closing_disclosure_agreement")
    .select(
      `id, transaction_id, brokerage_id, agent_id, status, revision_number,
       commission_breakdown, notes, gross_commission, agent_net, brokerage_net,
       preliminary_cd_uploaded_at, preliminary_cd_document_id,
       agent_drafted_at, agent_signed_off_at, agent_submitted_at,
       compliance_approved_at, compliance_approved_by,
       broker_approved_at, broker_id,
       sent_to_title_at, sent_to_title_recipient, sent_to_title_method,
       final_cd_document_id, final_cd_uploaded_at,
       check_copy_document_id, check_copy_uploaded_at, closed_at,
       uses_cda, non_cda_payout_method, non_cda_payout_details,
       signature_check_passed, manual_override_by, manual_override_reason,
       changes_requested_at, changes_requested_notes,
       created_at, updated_at`,
    )
    .eq("transaction_id", transactionId)
    .maybeSingle()
  if (error) return { success: false as const, error: error.message }
  if (!cda || cda.brokerage_id !== auth.brokerageId) {
    return { success: true as const, cda: null, revisions: [] }
  }

  const { data: revisions, error: revErr } = await supabase
    .from("closing_disclosure_agreement_revisions")
    // commission_breakdown is the MONEY SNAPSHOT recordRevision stores at each
    // state change — the whole point of an audit trail on a disbursement
    // instruction — and it had no reader anywhere: the trail showed who acted
    // and when, but never what the numbers were at that moment.
    .select("id, revision_number, action, status_at_snapshot, commission_breakdown, notes, changes_requested_notes, acted_at, acted_by")
    .eq("cda_id", cda.id)
    .order("acted_at", { ascending: false })
  if (revErr) return { success: false as const, error: revErr.message }

  return { success: true as const, cda, revisions: revisions ?? [] }
}

// ─── 0. Preliminary CD upload entry point (TC / title / closing attorney) ────

/**
 * Single entry point any uploader (TC, title company user, closing attorney)
 * calls to upload the preliminary CD. Writes the document row using the
 * actual production column names (doc_type / doc_label / storage_url) and
 * then fires the agent notification.
 */
export async function uploadPreliminaryCdAction(input: {
  transactionId: string
  fileName: string
  fileUrl: string
  uploadedByRole: "tc" | "title_agent" | "closing_attorney"
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { transactionId: input?.transactionId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: txn } = await supabase
    .from("transactions")
    .select("id, brokerage_id, agent_id, property_address")
    .eq("id", input.transactionId)
    .maybeSingle()
  if (!txn || txn.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "transaction_not_found" }
  }

  const { data: doc, error: docErr } = await supabase
    .from("transaction_documents")
    .insert({
      transaction_id: input.transactionId,
      brokerage_id: txn.brokerage_id,
      doc_type: "preliminary_closing_disclosure",
      doc_label: input.fileName,
      storage_url: input.fileUrl,
      status: "uploaded",
      uploaded_by: auth.userId,
      uploaded_at: new Date().toISOString(),
    })
    .select("id")
    .single()
  if (docErr || !doc) return { success: false as const, error: docErr?.message ?? "insert_failed" }

  return notifyAgentOfPreliminaryCdAction({
    transactionId: input.transactionId,
    documentId: doc.id,
  })
}

// ────────────────────────────────────────────────────────────────────────────
// EXTENSIONS — signature gate, manual override, send-to-title, non-CDA path,
// post-close artifacts. Pure additions to the existing CDA workflow above.
// ────────────────────────────────────────────────────────────────────────────

interface MissingDoc { document_type: string; reason: string }

/**
 * Pre-scan transaction documents for required signatures/initials so the
 * compliance manager sees a clean go/no-go indicator on the CDA review page.
 *
 * Approval gate (enforced in approveCdaAction below):
 *   signature_check_passed === true  → may approve
 *   signature_check_passed === false → must manual_override with reason
 *   signature_check_passed === null  → grandfathered (older CDAs)
 *
 * Idempotent — overwrites the latest scan result.
 */
export async function runSignatureCheckForCdaAction(input: { cdaId: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {

  const { data: cda } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id")
    .eq("id", input.cdaId)
    .maybeSingle()
  if (!cda || cda.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "not_found" }
  }

  // Walk every document on the transaction and check for completion + sigs.
  // Production sources: documents (Workflow OS) + transaction_documents (legacy).
  const missing: MissingDoc[] = []

  const { data: docs1 } = await supabase
    .from("documents")
    .select("document_type, status, metadata")
    .eq("transaction_id", cda.transaction_id)
  // documents.status live CHECK: draft | draft_ready | generating | review | complete |
  // archived | needs_agent_input | pending_signature | signed | declined | cancelled.
  // This used to demand "complete" alone, so a document in the terminal SIGNED state —
  // the exact state this gate is looking for — was reported as "not finalized + signed".
  const DOC_SIGNED_OFF = new Set(["complete", "signed"])
  for (const d of docs1 ?? []) {
    if (!DOC_SIGNED_OFF.has(d.status)) {
      missing.push({ document_type: d.document_type, reason: `Status="${d.status}" — not finalized + signed` })
      continue
    }
    const sig = (d.metadata as { signature_check?: { all_signed?: boolean; missing?: string[] } } | null)?.signature_check
    if (sig && sig.all_signed === false) {
      missing.push({
        document_type: d.document_type,
        reason: `Missing: ${(sig.missing ?? []).join(", ") || "signatures/initials"}`,
      })
    }
  }

  const { data: docs2 } = await supabase
    .from("transaction_documents")
    .select("doc_type, status")
    .eq("transaction_id", cda.transaction_id)
  // transaction_documents.status live CHECK: missing | requested | uploaded |
  // under_review | approved | rejected | pending_signature. "received", "signed" and
  // "complete" were in this pass-list but are NOT in the constraint — no row can ever
  // hold them, so they never matched anything. Dropped (behaviour unchanged: "approved"
  // was and remains the only status that clears this side of the gate) so the vocabulary
  // in the code is the vocabulary the database actually enforces.
  for (const d of docs2 ?? []) {
    if ((d.status ?? "").toLowerCase() !== "approved") {
      missing.push({ document_type: d.doc_type, reason: `Document status="${d.status}" — not approved` })
    }
  }

  const passed = missing.length === 0
  const { data: scanErrRows, error: scanErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      signature_check_passed: passed,
      missing_docs:           missing.length > 0 ? missing : null,
      updated_at:             new Date().toISOString(),
    })
    .eq("id", cda.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
  // The approval gate reads signature_check_passed. A silently-dropped write here
  // leaves it NULL, which approveCdaAction treats as grandfathered — i.e. a failed
  // scan would have opened the gate instead of closing it.
  if (scanErr || (scanErrRows ?? []).length !== 1) return { success: false as const, error: scanErr?.message ?? "no CDA row of this deal matched" }

  return { success: true as const, passed, missing }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.cda.signature_check", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ─── Manual override (compliance manager bypasses sig gate with reason) ────

export async function manualOverrideCdaAction(input: { cdaId: string; reason: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  // OI-Q-1 (resolved 2026-12-11 from the owner's standing rulings): overriding the MONEY GATE keeps the books, and the compliance
  // officer READS the books and never keeps them (m467; CLAUDE.md §4 — BROKERAGE_FINANCE_ADMIN_USER_TYPES is the roster minus
  // team_lead and compliance_officer). The officer still approves CDAs (CDA_APPROVE_ROLES); only the override is the finance tier's.
  const { BROKERAGE_FINANCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (!BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(auth.userType)) {
    return { success: false as const, error: "forbidden: only the brokerage's finance admins may override the money gate (compliance reviews, it never keeps the books)" }
  }
  const reason = (input.reason ?? "").trim()
  if (reason.length < 10) {
    return { success: false as const, error: "reason_required_min_10_chars" }
  }

  const { data: cda } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, brokerage_id, revision_number, status")
    .eq("id", input.cdaId)
    .maybeSingle()
  if (!cda || cda.brokerage_id !== auth.brokerageId) {
    return { success: false as const, error: "not_found" }
  }

  const now = new Date().toISOString()
  const { data: cdaOverrideErrRows, error: cdaOverrideErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      manual_override_by:     auth.userId,
      manual_override_at:     now,
      manual_override_reason: reason,
      updated_at:             now,
    })
    .eq("id", cda.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
  if (cdaOverrideErr || (cdaOverrideErrRows ?? []).length !== 1) return { success: false as const, error: `Could not record the manual override: ${cdaOverrideErr?.message ?? "no CDA row of this deal matched"}` }

  await recordRevision({
    cdaId:                cda.id,
    revisionNumber:       cda.revision_number,
    status:               cda.status,
    action:               "approved",
    notes:                `MANUAL OVERRIDE: ${reason}`,
    actedBy:              auth.userId,
  })

  return { success: true as const }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.cda.signature_override", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ─── Send approved CDA to title / closing attorney ────────────────────────
//
// WAVE 159 (lane 159A2, review finding R2A-01, P0). This door e-mailed a broker-signed disbursement authorization to an address the
// CALLER supplied, under the caller's subject, with the caller's raw HTML ABOVE the figures, from the platform's closings address —
// and any seat on the deal desk could call it (the deal's agent, its coordinator, a team lead). The wire-fraud shape: the real
// closer's address with "updated wiring instructions" in the message; or any address, to disclose the brokerage's net and every
// payee. Extended (no new subsystem):
//   WHO        releasing the authorization is the BROKERAGE's act: the roster that may approve or broker-sign a CDA
//              (lib/transactions/cda-signing-policy.ts canSendCdaToTitle carries the role) with reach over the deal's OFFICE
//              (decideDealDesk admitting the seat AS A SEAT — never only as an agent on the deal or the lead of its team).
//   RECIPIENT  the deal's own record: resolveTitlePortalUser for 'portal', resolveTitleEmail (the deal's Title & Escrow details)
//              for every other method. A body address is a CONFIRMATION only (confirmTitleRecipient) — it must equal the record.
//              A re-send goes to the recorded recipient; a new closer is recorded first through the Title & Escrow door.
//   CONTENT    the subject is the door's (the standard subject + the property address); the sender's note is plain text, escaped,
//              capped, BELOW the authorization in a block naming its sender and saying it is not part of the authorization; every
//              figure line is escaped; the standing payment-instructions notice (DRAFT wording, counsel pending) rides every e-mail.
//   EVIDENCE   one ledger row per decided attempt (finance.cda.send_to_title): who sent, their roster basis, the recipient and
//              where it came from, the document version — and a refusal's reason.
// WAVE 159 (lane 159A2, review findings R2A-13 / R2A-15, P0): the door trusted columns and rows the deal's own agent can write
// directly through the database API (the CDA row's status / broker_approved_at / money columns; any commission_distributions row).
//   APPROVAL   re-derived from the approving and signing doors' own ledger rows (closing.cda.approve / closing.cda.broker_sign,
//              executed, not by the deal's agent, for the CDA's terms NOW) — lib/transactions/cda-signing-policy.ts.
//   PAYEES     only the payee lines the broker signed (the signing row records them); a row added, changed or gone since holds
//              the send. The database half (m1380, m1382) is OWNER-HELD.

/** The sender's note to the closing agent: plain text, at most this many characters (wave 159, R2A-01). */
const CDA_RELEASE_NOTE_MAX = 1000
/**
 * DRAFT — OWNER-HELD LEGAL COPY, PENDING COUNSEL (wave 159, lane 159A2, R2A-01). NOT approved wording: it is on the owner sheet for
 * counsel, and every release records `standing_notice: "draft_pending_counsel"` so the version that went out is known when counsel
 * rules. Rendered after the authorization and before any note, so a note can never sit above it.
 */
const CDA_PAYMENT_INSTRUCTIONS_NOTICE_DRAFT =
  "Our brokerage never changes payment or wiring instructions by e-mail. If any message asks you to change how or where these funds are paid — even one that appears to come from us — do not act on it: call our brokerage at a phone number you already know (never one given in an e-mail) and verify before you disburse."
const CDA_RELEASE_ROSTER_REFUSAL =
  "Only the brokerage's compliance officer, a broker or an admin can release a disbursement authorization to the closing agent — the deal's agent, coordinator and team lead cannot. Ask one of them to send it."

/**
 * WAVE 159 (lane 159A2, R2A-13 / R2A-15) — what approval and the broker's signature are re-derived from: the deal agent's USER id
 * (closing_disclosure_agreement.agent_id is agents-class since m366; agents.user_id crosses it — CLAUDE.md §3) so evidence naming the
 * deal's own agent is refused, and the approving / signing doors' EXECUTED agent_action_ledger rows for THIS CDA (RLS admits
 * authenticated to SELECT only; lib/kernel/action-ledger.ts writes them on the service client with action names fixed in code). Read
 * on the service client AFTER the caller's tenant gate, pinned to the CDA's tenant (= the session's). A refused read is a refusal.
 */
async function readCdaReleaseEvidence(cda: { id: string; brokerage_id: string; agent_id?: string | null }): Promise<{ ok: true; dealAgentUserId: string | null; rows: CdaEvidenceRow[] } | { ok: false; error: string }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  let dealAgentUserId: string | null = null
  if (cda.agent_id) {
    const { data: agentRow, error: agentErr } = await svc.from("agents").select("user_id").eq("id", cda.agent_id).eq("brokerage_id", cda.brokerage_id).maybeSingle()
    if (agentErr) return { ok: false, error: `The deal's agent could not be read, so the brokerage's approval record could not be checked — nothing was done (${agentErr.message}). Try again shortly.` }
    dealAgentUserId = (agentRow as { user_id?: string | null } | null)?.user_id ?? null
  }
  const { data: rows, error: rowsErr } = await svc
    .from("agent_action_ledger")
    .select("id, action, status, actor_type, actor_user_id, created_at, detail")
    .eq("brokerage_id", cda.brokerage_id)
    .eq("subject_type", "closing_disclosure_agreement")
    .eq("subject_id", cda.id)
    .in("action", [CDA_APPROVE_EVIDENCE_ACTION, CDA_BROKER_SIGN_EVIDENCE_ACTION])
    .eq("status", "executed")
  if (rowsErr) return { ok: false, error: `The brokerage's approval record could not be read, so nothing was done (${rowsErr.message}). Try again shortly.` }
  return { ok: true, dealAgentUserId, rows: (rows ?? []) as CdaEvidenceRow[] }
}

/**
 * The deal's referral / team payee rows (WAVE 143 lane 143C; WAVE 144 lane 144D select("*") so the outside-partner payee —
 * referral_partner_id, m850 — is read without naming a column a pre-m850 database lacks). Service client, pinned to the CDA's
 * tenant after the caller's gate; a REFUSED read stops the caller — an authorization that silently omits a payee is not sent, and a
 * signature that silently omits one is not recorded.
 */
async function readCdaPayeeRows(cda: { transaction_id: string; brokerage_id: string }): Promise<{ ok: true; rows: Array<Record<string, unknown>> } | { ok: false; error: string }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { data: payeeRows, error: payeeErr } = await createServiceClient()
    .from("commission_distributions")
    .select("*")
    .eq("transaction_id", cda.transaction_id)
    .eq("brokerage_id", cda.brokerage_id)
    .in("distribution_type", [...CDA_PAYEE_DISTRIBUTION_TYPES])
  if (payeeErr) return { ok: false, error: `cda_payees_read_refused:${payeeErr.message}` }
  return { ok: true, rows: (payeeRows ?? []) as Array<Record<string, unknown>> }
}

/** The refusal, in words, when approval or the broker's signature is not on the brokerage's record (wave 159, R2A-13). */
function cdaEvidenceRefusal(reason: CdaEvidenceReason): string {
  switch (reason) {
    case "approval_evidence_absent":
      return "Nothing was sent: this CDA shows as approved, but the brokerage's record holds no compliance approval of it. The approved status on the CDA alone is not evidence — the deal's agent can write that column. It has to be approved in the compliance review, and then signed by the broker, before it can go to the closing agent."
    case "approval_by_deal_agent":
      return "Nothing was sent: the only approval on the brokerage's record for this CDA was given by the deal's own agent, and an agent cannot approve their own disbursement. A compliance officer or broker has to approve it."
    case "approval_terms_differ":
      return "Nothing was sent: the figures on this CDA (gross, agent net, brokerage net or its revision) are not the ones compliance approved. Send it back for changes so it is approved, and signed by the broker, on the figures it states."
    case "signature_evidence_absent":
      return "Nothing was sent: this CDA shows a broker signature date, but the brokerage's record holds no broker signing of it. The date on the CDA alone is not a signature — ask the broker to sign it."
    case "signature_by_deal_agent":
      return "Nothing was sent: the only broker signature on the brokerage's record for this CDA was applied by the deal's own agent. A broker has to sign it."
    case "signature_terms_differ":
      return "Nothing was sent: the figures on this CDA are not the ones the broker signed. Ask the broker to review it and sign it again (after it is re-approved, if the figures changed)."
  }
}

/** The hold, in words, when the payee lines are not exactly the ones the broker signed (wave 159, R2A-15). */
function cdaPayeeHold(rec: Extract<CdaPayeeReconciliation, { ok: false }>): string {
  const what = rec.reason === "payee_not_signed"
    ? "a payee line was added that the broker never signed"
    : rec.reason === "payee_changed" ? "a payee line changed after the broker signed" : "a payee line the broker signed is no longer on the deal"
  // The distribution ids ride the ledger row (approver_record.distribution_ids), not the sentence a person reads.
  return `The send is held and nothing was sent: ${what} (${rec.ids.length === 1 ? "one payee line" : `${rec.ids.length} payee lines`}). The authorization names only the payees the broker signed — ask the broker to review the payees and sign again.`
}

export async function sendCdaToTitleAction(input: {
  cdaId:           string
  /** A CONFIRMATION, never the recipient (wave 159, R2A-01): when given it must equal the closing agent's address recorded on the deal
   *  (trim, case-insensitive) or nothing is sent. The e-mail always goes to the recorded address. */
  recipientEmail?: string
  /** 'portal' = the title company on the Deal Team (the title VENDOR assigned to this transaction, and a person seated on it) — wave 142; vendor rail since 155T3. */
  method?:         "email" | "portal" | "docusign" | "dotloop" | "manual"
  /** The sender's note — PLAIN TEXT (escaped), at most 1,000 characters, shown BELOW the authorization as the sender's own note. */
  message?:        string
  /** A delivery already recorded is never repeated on retry; an explicit re-send needs a reason (≥ 5 chars) and goes to the recorded recipient. */
  resend?:         boolean
  resendReason?:   string
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const method = input?.method ?? "email"
  // LAW 5 — the facts of THIS release, gathered as the door decides and written on its one ledger row below (a refusal included).
  const releaseEvidence: Record<string, unknown> = { sender_user_id: auth.userId, roster_basis: auth.userType, method, resend: input?.resend === true }

  const decided = await (async () => {
    // THE MONEY COLUMNS RIDE ALONG (wave 26). This SELECT used to stop at the
    // status columns, so the send below had nothing to say and said nothing —
    // see the body composition note further down.
    const { data: cda, error: cdaReadErr } = await supabase
      .from("closing_disclosure_agreement")
      .select("id, transaction_id, brokerage_id, agent_id, status, broker_approved_at, gross_commission, agent_net, brokerage_net, sent_to_title_at, sent_to_title_recipient, generated_pdf_url, generated_pdf_at, revision_number, calculation_version, field_values")
      .eq("id", input.cdaId)
      .maybeSingle()
    // A refused read is not "no such CDA" — supabase-js resolves refusals, and
    // reporting one as not_found would send the agent looking for a missing row.
    if (cdaReadErr) {
      console.error("[cda-portal] CDA read refused in sendCdaToTitleAction:", cdaReadErr.message)
      return { ok: false as const, error: `cda_read_refused:${cdaReadErr.message}` }
    }
    if (!cda || cda.brokerage_id !== auth.brokerageId || cda.transaction_id !== cdaDesk.transactionId) {
      return { ok: false as const, error: "not_found" }
    }
    releaseEvidence.document_version = { revision_number: cda.revision_number ?? null, calculation_version: cda.calculation_version ?? null, generated_pdf_at: cda.generated_pdf_at ?? null, broker_signed_at: cda.broker_approved_at ?? null }
    // WHO (wave 159, R2A-01): the signed CDA may only go to title AFTER the broker has signed it (agent signed before submit →
    // compliance approved → broker signed → then sent), and only by the roster that may approve or broker-sign it.
    const sendVerdict = canSendCdaToTitle({ status: cda.status, brokerSigned: !!cda.broker_approved_at, role: auth.userType })
    if (!sendVerdict.ok) return { ok: false as const, error: sendVerdict.error === "forbidden_release_roster" ? CDA_RELEASE_ROSTER_REFUSAL : String(sendVerdict.error) }
    // ...with reach over the deal's OFFICE: the deal desk must admit this seat AS A SEAT (lane 159A0's office-aware reach —
    // owner tenant-wide, a broker per office, compliance tenant-wide). A broker of another office who is merely an agent on the
    // deal, or who leads its agent's team, passed the desk gate above but does not release the brokerage's money instruction.
    const { decideDealDesk } = await import("@/lib/transactions/role-guard")
    const reach = await decideDealDesk({ userId: auth.userId, role: auth.userType, brokerageId: auth.brokerageId, transactionId: cdaDesk.transactionId })
    if (!reach.allowed) return { ok: false as const, error: reach.reason }
    // WAVE 159 (lane 159X2, X2-05): the compliance officer's tenant-wide reach now answers via "compliance_review" (it was "seat");
    // the CDA release roster above (canSendCdaToTitle) still names them, so their release is unchanged here — OWNER QUESTION.
    if (reach.via !== "seat" && reach.via !== "compliance_review") {
      return { ok: false as const, error: "This deal belongs to an office outside your assignment. Its disbursement authorization is released by a broker or compliance officer who oversees that office — being on the deal yourself does not stand in for that." }
    }
    releaseEvidence.reach = "office_seat"
    // WAVE 153 (lane 153D): NO CDA RELEASE unless the brokerage's required documents are in the file and the settlement comparison
    // passes NOW (the broker's signature above is the other half). A retry of a delivery already recorded is refused below either way.
    const releaseFileGate = await freshClosingFileGate(cda.transaction_id, cda.brokerage_id)
    if (!releaseFileGate.ok) return { ok: false as const, error: releaseFileGate.error }

    // ── THE APPROVER'S RECORD, NOT THE ROW'S SAY-SO (wave 159, R2A-13 / R2A-15) ──────────────────────────────────────────────────
    // The row's status / broker_approved_at / money columns are writable by the deal's own agent, and commission_distributions by any
    // tenant staff seat — so approval and the broker's signature are re-derived from the approving and signing doors' own ledger
    // rows (agent-unwritable), for the CDA's figures as they stand NOW; and the payee lines must be exactly the ones the broker
    // signed. Anything else is refused, or held, in words — before a recipient is even resolved, so nothing can be sent.
    const record = await readCdaReleaseEvidence(cda)
    if (!record.ok) return { ok: false as const, error: record.error }
    const releaseTerms = cdaTermsOf(cda)
    const verified = verifyCdaReleaseEvidence({ rows: record.rows, dealAgentUserId: record.dealAgentUserId, current: releaseTerms })
    if (!verified.ok) {
      releaseEvidence.approver_record = { verdict: verified.reason, terms: releaseTerms }
      return { ok: false as const, error: cdaEvidenceRefusal(verified.reason) }
    }
    const payeeRead = await readCdaPayeeRows(cda)
    if (!payeeRead.ok) return { ok: false as const, error: payeeRead.error }
    const payeeCheck = reconcileCdaPayees(verified.signedPayees, cdaPayeeSnapshot(payeeRead.rows))
    if (!payeeCheck.ok) {
      releaseEvidence.approver_record = { verdict: payeeCheck.reason, distribution_ids: payeeCheck.ids, signature_ledger_id: verified.signatureRowId }
      return { ok: false as const, error: cdaPayeeHold(payeeCheck) }
    }
    releaseEvidence.approver_record = { verdict: "verified", approved_by: verified.approvedBy, signed_by: verified.signedBy, signature_ledger_id: verified.signatureRowId, terms: releaseTerms }

    // ── THE RECIPIENT IS THE DEAL'S RECORD, NEVER THE REQUEST (wave 159, R2A-01) ──────────────────────────────────────────────
    // 'portal' → the title vendor on the Deal Team; every other method → the deal's Title & Escrow details. A body address is only
    // a confirmation of that record. "A new closer" is a change to the record, made first through its own door.
    let portalUser: { userId: string; email: string | null; company: string | null } | null = null
    let recordedEmail: string | null = null
    let recordedName: string | null = null
    if (method === "portal") {
      portalUser = await resolveTitlePortalUser(supabase, cda.transaction_id, cda.brokerage_id)
      const route = cdaDeliveryRoute({ titlePortalUserId: portalUser?.userId ?? null, requested: "portal" })
      if (route.route !== "portal") return { ok: false as const, error: route.reason }
      if (!(cda as { generated_pdf_url?: string | null }).generated_pdf_url) {
        return { ok: false as const, error: "no_signed_cda_pdf: generate the filled CDA PDF before delivering it to the title portal" }
      }
      recordedEmail = portalUser?.email ?? null
      recordedName = portalUser?.company ?? null
      releaseEvidence.recipient_source = "title_vendor_on_deal_team"
      releaseEvidence.title_user_id = portalUser?.userId ?? null
    } else {
      const onRecord = await resolveTitleEmail(cda.transaction_id, cda.brokerage_id)
      if (!onRecord.ok) return { ok: false as const, error: `The deal's Title & Escrow details could not be read, so nothing was sent (${onRecord.error}). Try again shortly.` }
      recordedEmail = onRecord.email
      recordedName = onRecord.name
      releaseEvidence.recipient_source = onRecord.field ? `transaction_title_escrow.${onRecord.field}` : "transaction_title_escrow"
      releaseEvidence.title_record_updated_at = onRecord.updatedAt
    }
    const confirmed = confirmTitleRecipient({ recorded: recordedEmail, supplied: input?.recipientEmail ?? null })
    if (!confirmed.ok) {
      return { ok: false as const, error: method === "portal"
        ? "The address you entered is not the title company's address recorded for this deal's team, so nothing was sent. The authorization goes only to the title company on the deal team as its vendor record names it."
        : "The address you entered is not the closing agent's e-mail recorded on this deal, so nothing was sent. The authorization goes only to the address in the deal's Title & Escrow details (the title officer's, else the title company's, else the escrow officer's) — if the closer has changed, update that record first, then send." }
    }
    if (method !== "portal") {
      // THE ROUTE (wave 142): outside the Deal Team → the title e-mail RECORDED on the deal (no address the caller typed).
      const route = cdaDeliveryRoute({ titleEmail: recordedEmail, requested: "email" })
      if (route.route !== "email") {
        return { ok: false as const, error: "No valid closing agent e-mail is recorded on this deal's Title & Escrow details, so nothing was sent. Add the title officer's (or title company's) e-mail to that record, then send." }
      }
    }
    releaseEvidence.recipient = method === "portal" ? `portal:${portalUser?.userId ?? ""}` : (recordedEmail ?? "").trim()
    releaseEvidence.recipient_confirmed_by_sender = !!(input?.recipientEmail ?? "").trim()

    // CONTENT: the note is the sender's plain text, capped (refused, never silently cut — they are the sender's words).
    const note = typeof input?.message === "string" ? input.message.trim() : ""
    if (note.length > CDA_RELEASE_NOTE_MAX) {
      return { ok: false as const, error: `The note to the closing agent is limited to 1,000 characters (this one has ${note.length}). Shorten it and send again.` }
    }
    releaseEvidence.note_chars = note.length

    // ── NEVER DUPLICATE A DELIVERY ON RETRY (wave 142, lane 142C) ───────────────
    // A recorded delivery (sent_to_title_at) is the record; a retry of the same send is refused by
    // name with the prior recipient and time. An explicit re-send (a bounced address, a corrected record)
    // needs a reason, goes to the RECORDED recipient, and is recorded as such on the delivery activity.
    const idem = deliveryIdempotency({
      sentToTitleAt: (cda as { sent_to_title_at?: string | null }).sent_to_title_at ?? null,
      sentRecipient: (cda as { sent_to_title_recipient?: string | null }).sent_to_title_recipient ?? null,
      recipient: String(releaseEvidence.recipient),
      resend: input?.resend,
      resendReason: input?.resendReason ?? null,
    })
    if (!idem.ok) {
      return { ok: false as const, error: `${idem.error}: delivered to ${(cda as { sent_to_title_recipient?: string | null }).sent_to_title_recipient ?? "title"} at ${(cda as { sent_to_title_at?: string | null }).sent_to_title_at} — pass resend with a reason to send again` }
    }

    // The sender (named on the note) and the property (named in the subject), read in the session's tenant after the gates.
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    const [senderRead, dealRead] = await Promise.all([
      svc.from("users").select("first_name, last_name").eq("id", auth.userId).eq("brokerage_id", auth.brokerageId).maybeSingle(),
      svc.from("transactions").select("property_address").eq("id", cdaDesk.transactionId).eq("brokerage_id", auth.brokerageId).maybeSingle(),
    ])
    if (senderRead.error || dealRead.error) {
      return { ok: false as const, error: `The sender or the deal could not be read, so nothing was sent (${(senderRead.error ?? dealRead.error)?.message}). Try again shortly.` }
    }
    const sender = senderRead.data as { first_name?: string | null; last_name?: string | null } | null
    const senderName = [sender?.first_name, sender?.last_name].filter(Boolean).join(" ").trim() || "the brokerage"
    const propertyAddress = String((dealRead.data as { property_address?: string | null } | null)?.property_address ?? "").replace(/[\r\n]+/g, " ").trim()
    return { ok: true as const, cda, portalUser, recordedEmail: (recordedEmail ?? "").trim(), recordedName, note, senderName, propertyAddress, idem, payeeRows: payeeRead.rows }
  })()

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const act = async () => {
  if (!decided.ok) return { success: false as const, error: decided.error }
  const { cda, portalUser, recordedEmail, recordedName, note, senderName, propertyAddress, idem, payeeRows } = decided

  // ── THE AUTHORIZATION NOW CARRIES THE DISBURSEMENT (§1 merge, wave 26) ─────
  // The subject line has always said "Approved Commission Disbursement
  // Authorization"; the body said only "The approved CDA for this transaction is
  // ready for the closing". The closing agent was told a disbursement was
  // authorized and never told WHAT to disburse — the figures existed only on
  // lib/transactions/deal-vendor-notify.ts:deliverCdaToClosingAgent, which
  // nothing called. Composed here through that module's ONE composer (§6) so the
  // two surfaces cannot state different splits.
  //
  // Honest when the row is thin: a CDA whose money columns are null composes no
  // figure block rather than a row of $0 the closing agent would have to
  // interpret. `tcNet` is not a column on this table — the TC take lives in
  // commission_breakdown and is not modelled here yet, so it is left absent
  // rather than guessed (the composer omits the line entirely when it is null).
  const grossCommission = cda.gross_commission == null ? null : Number(cda.gross_commission)
  const agentNet        = cda.agent_net        == null ? null : Number(cda.agent_net)
  const brokerageNet    = cda.brokerage_net    == null ? null : Number(cda.brokerage_net)
  const figuresKnown =
    grossCommission != null && Number.isFinite(grossCommission) &&
    agentNet != null        && Number.isFinite(agentNet) &&
    brokerageNet != null    && Number.isFinite(brokerageNet)

  let disbursementHtml = ""
  if (figuresKnown) {
    // WAVE 143 (lane 143C): "CDA payouts include referrals." The authorization names EVERY payee the deal funds - the
    // referral fee(s) and the team share ride the live commission_distributions (voided rows excluded, corrections
    // netted), read by readCdaPayeeRows (tenant-pinned; a REFUSED read stops the send). WAVE 159 (R2A-15): these rows are the
    // ones the decision above already RECONCILED to the payee lines the broker signed — any seat on the tenant's staff can
    // insert a distribution, so a row the broker never signed holds the send rather than becoming a payee.
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { cdaPayeesFromDistributions } = await import("@/lib/transactions/cda-payees")
    const svc = createServiceClient()
    const payeePartnerIds = Array.from(new Set(((payeeRows ?? []) as Array<{ referral_partner_id?: string | null }>).map((r) => r.referral_partner_id).filter((x): x is string => !!x)))
    const nameByPartnerId = new Map<string, string>()
    if (payeePartnerIds.length > 0) {
      const { data: partners, error: partnersErr } = await svc
        .from("referral_partners")
        .select("id, company_name, partner_name")
        .eq("brokerage_id", cda.brokerage_id)
        .in("id", payeePartnerIds)
      if (partnersErr) return { success: false as const, error: `cda_payees_read_refused:${partnersErr.message}` }
      for (const p of (partners ?? []) as Array<{ id: string; company_name?: string | null; partner_name?: string | null }>) {
        const brokerage = (p.company_name ?? "").trim()
        const agent = (p.partner_name ?? "").trim()
        if (brokerage) nameByPartnerId.set(p.id, agent ? `${brokerage} (${agent})` : brokerage)
      }
      // An outside payee title cannot be told the name of is an authorization missing a payee — not sent.
      const unnamed = payeePartnerIds.filter((id) => !nameByPartnerId.has(id))
      if (unnamed.length > 0) return { success: false as const, error: `cda_partner_payee_unnamed:${unnamed.join(",")}` }
    }
    const payeeAgentIds = Array.from(new Set(((payeeRows ?? []) as Array<{ agent_id?: string | null }>).map((r) => r.agent_id).filter((x): x is string => !!x)))
    const nameByAgentId = new Map<string, string>()
    if (payeeAgentIds.length > 0) {
      const { data: payeeAgents, error: payeeAgentsErr } = await svc
        .from("agents")
        .select("id, users(first_name, last_name)")
        .eq("brokerage_id", cda.brokerage_id)
        .in("id", payeeAgentIds)
      if (payeeAgentsErr) return { success: false as const, error: `cda_payees_read_refused:${payeeAgentsErr.message}` }
      for (const a of (payeeAgents ?? []) as any[]) {
        const u = Array.isArray(a.users) ? a.users[0] : a.users
        const name = [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim()
        if (name) nameByAgentId.set(a.id, name)
      }
    }
    const payees = cdaPayeesFromDistributions((payeeRows ?? []) as Array<{ distribution_type?: string | null; calculated_amount?: number | string | null; status?: string | null; agent_id?: string | null; referral_partner_id?: string | null }>, nameByAgentId, nameByPartnerId)

    const { composeCdaDisbursementLines } = await import("@/lib/transactions/deal-vendor-notify")
    const lines = composeCdaDisbursementLines({
      grossCommission: grossCommission as number,
      agentNet:        agentNet as number,
      brokerageNet:    brokerageNet as number,
      tcNet:           null,
      referralPayouts: payees.referralPayouts,
      teamShare:       payees.teamShare,
    })
    // Every line is ESCAPED (wave 159, R2A-01): a payee name is record text (a referral partner's company name, an agent's name).
    disbursementHtml =
      `<p>Our brokerage's compliance review of this commission disbursement is complete and APPROVED. `
      + `Please disburse at closing as follows:</p><ul>`
      + lines.map((l) => `<li>${escapeHtmlFull(l)}</li>`).join("")
      + `</ul>`
  }

  // TRACKED STATUS (wave 142): what the provider / the portal said happened, recorded beside the send — with who released it, on
  // what basis, and where its recipient came from (wave 159, R2A-01).
  let deliveryEvidence: Record<string, unknown> = {
    method, resend: idem.resend, resend_reason: idem.resend ? (input.resendReason ?? null) : null,
    sender_user_id: auth.userId, roster_basis: auth.userType, recipient_source: releaseEvidence.recipient_source ?? null,
    document_version: releaseEvidence.document_version ?? null, standing_notice: "draft_pending_counsel", note_chars: note.length,
  }
  // ── A SWALLOWED SEND IS NOT A DELIVERY (wave 26) ──────────────────────────
  // This used to be `try { await dispatchEmail(...) } catch {}` with the result
  // discarded, and then stamped sent_to_title_at unconditionally below. A send
  // that threw — or that resolved with success:false, which dispatchEmail does
  // rather than throwing — was recorded as a delivered disbursement
  // authorization, and the compliance queue (which buckets delivery off
  // sent_to_title_at) showed the money instruction as having reached title when
  // it had not. On the last mile of the money rail that is the §3 swallowed
  // refusal in its most expensive form. The result is now READ, and a failed
  // send refuses instead of recording.
  if (method === "email") {
    let emailOk = false
    let emailErr: string | null = null
    // THE DOCUMENT GOES WITH THE INSTRUCTION: the outside-signed copy when the broker signed outside the platform, else the
    // filled CDA the broker signed here. No openable document, no send.
    const { signedCdaLink, cdaObjectReadable } = await import("@/lib/transactions/cda-title-link")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const cdaLink = await signedCdaLink(supabase, cda)
    // F7 (wave 160): nothing goes to title without the document, and the hold reaches the Exception Center.
    const holdCda = async (reason: string) => {
      const { recordSelfHeal } = await import("@/lib/kernel/self-heal-ledger")
      await recordSelfHeal(createServiceClient(), {
        brokerageId: cda.brokerage_id, domain: "data_flow", subject: `cda_to_title:${cda.id}`, action: "none", outcome: "escalated",
        detail: { reason, transaction_id: cda.transaction_id },
      })
      return { success: false as const, error: "no_signed_cda_pdf: the CDA document could not be read, so nothing was sent to title. Generate the filled CDA PDF again (or re-record the signed copy), then resend" }
    }
    if (!cdaLink) return holdCda("no CDA document to link")
    if (!(await cdaObjectReadable(createServiceClient(), cdaLink))) return holdCda("the CDA document could not be read from storage")
    try {
      const { dispatchEmail } = await import("@/lib/providers/dispatch")
      // THE BODY (wave 159, R2A-01): the authorization FIRST, then the standing notice, then — only below both, in a block that
      // names its sender and says it is not part of the authorization — the sender's note, escaped. Nothing the caller typed is
      // markup, and nothing the caller typed sits above the figures.
      const noteBlock = note
        ? `<div style="margin-top:20px;padding-top:12px;border-top:1px solid #d1d5db">`
          + `<p style="margin:0 0 6px;font-size:13px;color:#4b5563"><strong>A note from ${escapeHtmlFull(senderName)} (${escapeHtmlFull(auth.userType.replace(/_/g, " "))}) — it is not part of the disbursement authorization above and cannot change it.</strong></p>`
          + `<p style="margin:0;white-space:pre-wrap">${escapeHtmlFull(note)}</p></div>`
        : ""
      const sendResult = await dispatchEmail({
        brokerageId:   cda.brokerage_id,
        systemSource:  "cda",
        // no `from`: the brokerage's verified sender resolves downstream (lib/providers/outbound-sender)
        to:            recordedEmail,
        subject:       `Approved Commission Disbursement Authorization${propertyAddress ? ` — ${propertyAddress}` : ""}`,
        html:          disbursementHtml
                       // WAVE 160 (lane F4): the email rail sends no attachments, so the signed document goes as a secure expiring link.
                       + `<p><a href="${escapeHtmlFull(cdaLink!.url)}">${cdaLink!.signedCopy ? "Open the signed CDA document" : "Open the CDA document"}</a>${cdaLink!.signedCopy ? "" : " (the broker's signature is recorded in the brokerage's platform)"}. The link expires in 7 days.</p>`
                       + `<p style="margin-top:16px;font-size:13px"><strong>${escapeHtmlFull(CDA_PAYMENT_INSTRUCTIONS_NOTICE_DRAFT)}</strong></p>`
                       + noteBlock,
      })
      // dispatchEmail reports failure in its RESULT rather than throwing — a
      // compliance/autonomy/fair-housing hold comes back as { success: false }.
      // Tested for an explicit true so an unexpected shape fails CLOSED (§4):
      // "nobody checked" must never render as "checked and fine".
      emailOk = (sendResult as { success?: boolean } | null)?.success === true
      if (!emailOk) {
        emailErr = (sendResult as { error?: string } | null)?.error ?? "provider reported failure"
      } else {
        deliveryEvidence = { ...deliveryEvidence, provider: (sendResult as { providerKey?: string }).providerKey ?? null, message_id: (sendResult as { messageId?: string }).messageId ?? null, state: "accepted_by_provider" }
      }
    } catch (e) {
      emailErr = e instanceof Error ? e.message : String(e)
    }
    if (!emailOk) {
      console.error("[cda-portal] CDA delivery to title FAILED — nothing recorded as sent", {
        cdaId: cda.id, transactionId: cda.transaction_id, error: emailErr,
      })
      return { success: false as const, error: `delivery_failed:${emailErr ?? "unknown"}` }
    }
  }

  // ── THE PORTAL INBOX (wave 142): the signed CDA becomes a document the title portal lists
  // (app/actions/title-portal.ts getTitlePortalData reads doc_type 'cda') and a bell on the title
  // company's own account — evidence of WHAT was delivered to WHOM, not an email in flight.
  if (method === "portal" && portalUser) {
    const { data: portalDoc, error: portalDocErr } = await supabase
      .from("transaction_documents")
      .insert({
        transaction_id: cda.transaction_id,
        brokerage_id:   cda.brokerage_id,
        doc_type:       "cda",
        doc_label:      "Commission Disbursement Authorization — approved and signed",
        storage_url:    (cda as { generated_pdf_url?: string | null }).generated_pdf_url,
        status:         "approved",
        uploaded_by:    auth.userId,
        uploaded_at:    new Date().toISOString(),
        metadata:       { cda_id: cda.id, delivered_to_title_user_id: portalUser.userId },
      })
      .select("id")
      .single()
    if (portalDocErr || !portalDoc) {
      return { success: false as const, error: `delivery_failed:portal document not recorded (${portalDocErr?.message ?? "no row"})` }
    }
    const { error: portalBellErr } = await supabase.from("notifications").insert({
      user_id:      portalUser.userId,
      brokerage_id: cda.brokerage_id,
      type:         "cda_delivered_portal",
      title:        "Commission Disbursement Authorization delivered",
      body:         `The brokerage's approved and signed CDA for this closing is in your portal documents.${figuresKnown ? " It states the disbursement figures." : ""}`,
      entity_type:  "transaction",
      entity_id:    cda.transaction_id,
      priority:     "high",
      channel:      "in_app",
    })
    if (portalBellErr) {
      // The document IS in the portal (the delivery); the bell is the heads-up. Logged, not hidden.
      console.error("[cda-portal] title portal bell refused — the CDA is in the portal documents but the title user was not pinged:", portalBellErr.message)
    }
    deliveryEvidence = { ...deliveryEvidence, portal_document_id: portalDoc.id, title_user_id: portalUser.userId, state: portalBellErr ? "document_delivered_bell_refused" : "document_delivered_and_notified" }
  }

  const sentNow = new Date().toISOString()
  // THE RECORDED RECIPIENT — the deal's record (its name and address), never a name or address the request carried.
  const recipient = method === "portal" && portalUser
    ? `portal:${portalUser.email ?? portalUser.company ?? portalUser.userId}`
    : recordedName
      ? `${recordedName} <${recordedEmail}>`
      : recordedEmail
  const priorSendValues = ((cda as { field_values?: Record<string, unknown> | null }).field_values ?? {}) as Record<string, unknown>

  // THE RECORD OF THE SEND. This write used to also set status:"delivered" — a value the
  // live CHECK constraint (closing_disclosure_agreement_status_check: awaiting_preliminary_cd,
  // pending, drafting, submitted, changes_requested, approved, rejected, cancelled) REJECTS.
  // supabase-js resolves the failed UPDATE instead of throwing and the result was never
  // destructured, so the whole row update was a silent no-op: the CDA was emailed to the
  // closing agent and sent_to_title_at / _recipient / _method were never written. Nothing
  // read status "delivered" anywhere (grep: this line was its only occurrence), and the
  // compliance queue buckets delivery off sent_to_title_at — which stayed NULL, so the
  // signed CDA sat in "awaiting delivery" forever and could be re-sent without limit.
  // Delivery now lives in the sent_to_title_* columns and the status stays "approved".
  const { data: sendErrRows, error: sendErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      sent_to_title_at:        sentNow,
      sent_to_title_recipient: recipient,
      // 'portal' is admitted by m788 (the lane stamp); until it is applied the CHECK refuses the write
      // and this action reports delivery_not_recorded — never a silent success.
      sent_to_title_method:    method,
      field_values:            { ...priorSendValues, title_delivery: { ...deliveryEvidence, recipient, at: sentNow } },
      updated_at:              sentNow,
    })
    .eq("id", cda.id).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId).select("id")
  if (sendErr || (sendErrRows ?? []).length !== 1) {
    return { success: false as const, error: `delivery_not_recorded:${sendErr?.message ?? "no CDA row of this deal matched"}` }
  }

  // The cda_delivered milestone completes on actual DELIVERY to title — not at
  // compliance approval (it used to complete too early, before broker sign + send).
  const { error: milestoneErr } = await supabase
    .from("transaction_milestones")
    .update({ status: "completed", completed_at: sentNow })
    .eq("transaction_id", cdaDesk.transactionId).eq("brokerage_id", auth.brokerageId)
    .or("milestone_type.eq.cda_delivered,milestone_name.eq.cda_delivered")
  if (milestoneErr) {
    // The delivery record above is the authoritative one; a milestone that didn't
    // move is a reporting gap, not a money error. Surface it rather than hide it.
    console.error("[cda-portal] cda_delivered milestone not completed", { transactionId: cda.transaction_id, error: milestoneErr.message })
  }

  // ── THE DELIVERY IS A COMPLIANCE ARTIFACT, NOT A LOG LINE (§1 merge, wave 26)
  // Merged from lib/transactions/deal-vendor-notify.ts:deliverCdaToClosingAgent,
  // which recorded this and was never called. The sent_to_title_* columns say
  // THAT the authorization went out; this row is the timeline entry a compliance
  // reviewer reads on the transaction — who received the disbursement
  // instruction, and for what gross. activities.activity_type carries no CHECK
  // constraint (verified against scripts/check-vocabularies.ts, which has no
  // `activities:` entry), so this value cannot be refused by the vocabulary.
  // Best-effort: the delivery already happened and is already recorded above, so
  // a refused activity must not undo it — but it is LOGGED, never swallowed.
  // Wave 159 (R2A-01): it also names who released it, their roster basis, where the recipient came from, the document version,
  // and the sender's note exactly as sent (the brokerage's own outgoing words — kept with the record of what title was told).
  const { error: deliveredActivityErr } = await supabase.from("activities").insert({
    brokerage_id:   cda.brokerage_id,
    transaction_id: cda.transaction_id,
    entity_type:    "transaction",
    activity_type:  "cda_delivered_to_title",
    title:          "CDA delivered to the closing agent",
    description:    `Approved disbursement authorization sent to ${recipient} by ${senderName}.`,
    notes:          JSON.stringify({
      cda_id: cda.id,
      recipient,
      method,
      grossCommission: figuresKnown ? grossCommission : null,
      figuresIncluded: figuresKnown,
      delivery: deliveryEvidence,
      sender_note: note || null,
    }),
    status:         "completed",
    completed_at:   sentNow,
    channel:        method === "email" ? "email" : method,
  })
  if (deliveredActivityErr) {
    console.error(
      "[cda-portal] cda_delivered_to_title activity REJECTED — the CDA reached title but the transaction has no timeline record of it:",
      deliveredActivityErr.message,
    )
  }

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const, sentAt: sentNow, recipient, method }
  }
  return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.cda.send_to_title", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", channel: method, detail: decided.ok ? releaseEvidence : { ...releaseEvidence, refusal: decided.error } }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ─── Non-CDA path — agent's payout preference ─────────────────────────────
//
// When the brokerage does not offer CDAs (brokerages.offers_cda = false),
// the agent records how they'd like the brokerage to disburse to them
// after funds clear. Stored on the CDA row itself for unified tracking.

export async function recordNonCdaPayoutPreferenceAction(input: {
  transactionId: string
  method:        "direct_deposit" | "check"
  details?:      Record<string, unknown>
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { transactionId: input?.transactionId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {

  // WAVE 152 (152H): the payout PREFERENCE belongs to the no-CDA path only. On a deal whose CDA policy is CDA (opened after the
  // brokerage opted in, or switched to a CDA by a finance admin) the agent's payout is authorized on the CDA — recording a preference
  // there would also overwrite the deal's CDA row (uses_cda false).
  const prefPolicy = await dealCdaMode(auth.brokerageId, input.transactionId)
  if (!prefPolicy.ok) return { success: false as const, error: CDA_MODE_UNREADABLE }
  if (prefPolicy.mode !== "no_cda") return { success: false as const, error: `deal_uses_cda: ${prefPolicy.explanation}` }

  // Get-or-create CDA row for this transaction in non-CDA path
  let cdaId: string
  const { data: existing } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, brokerage_id")
    .eq("transaction_id", input.transactionId)
    .maybeSingle()

  if (existing) {
    if (existing.brokerage_id !== auth.brokerageId) return { success: false as const, error: "forbidden" }
    cdaId = existing.id
  } else {
    const { data: txn } = await supabase
      .from("transactions").select("brokerage_id, agent_id").eq("id", input.transactionId).maybeSingle()
    if (!txn || txn.brokerage_id !== auth.brokerageId) {
      return { success: false as const, error: "transaction_not_found" }
    }
    // Unlike the draft path there is no "caller is the assigned agent" gate
    // here, so the CDA is stamped with the transaction's own assigned agent.
    if (!txn.agent_id) {
      return { success: false as const, error: "transaction_has_no_agent" }
    }
    const { data: created, error } = await supabase
      .from("closing_disclosure_agreement")
      .insert({
        transaction_id:        input.transactionId,
        brokerage_id:          txn.brokerage_id,
        agent_id:              txn.agent_id,
        status:                "pending",
        revision_number:       1,
        uses_cda:              false,
      })
      .select("id")
      .single()
    if (error || !created) return { success: false as const, error: error?.message ?? "create_failed" }
    cdaId = created.id
  }

  // non_cda_payout_method has a live CHECK: NULL | 'direct_deposit' | 'check'.
  // Anything else is rejected by the database, and an unchecked update would have
  // reported success while the agent's payout instruction went nowhere.
  const { data: saved, error: prefErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      uses_cda:                false,
      non_cda_payout_method:   input.method,
      non_cda_payout_details:  input.details ?? null,
      updated_at:              new Date().toISOString(),
    })
    .eq("id", cdaId).eq("brokerage_id", auth.brokerageId).eq("transaction_id", cdaDesk.transactionId)
    .select("id, non_cda_payout_method, transaction_id")
    .maybeSingle()
  if (prefErr) return { success: false as const, error: prefErr.message }
  if (!saved) return { success: false as const, error: "not_found" }

  revalidatePath(`/dashboard/transactions/${saved.transaction_id}`)
  return { success: true as const, cdaId, method: saved.non_cda_payout_method as "direct_deposit" | "check" }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.payout_preference.record", actor: { type: "user", userId: auth.userId }, subject: { type: "transaction", id: input.transactionId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ─── Post-close artifact uploads ──────────────────────────────────────────

/**
 * Entry point for the two POST-CLOSE artifacts, mirroring uploadPreliminaryCdAction
 * at the other end of the chain: it records the file as a transaction document and
 * then attaches it to the CDA through the existing attach actions below, which stay
 * the only writers of the CDA's artifact columns.
 *
 * Why an entry point at all: uploadFinalCdAction / uploadCdaCheckCopyAction both take
 * a documentId, and nothing in the app created that document for either artifact — so
 * the tail of the money rail (final CD back from title, copy of the commission check,
 * close the file) had no way to start. The final CD is also one of the two events that
 * FINALIZES a transaction's commission (lib/commission/finalization, source
 * 'cd_uploaded'); with no caller, that half of the finalization lock could never fire.
 */
export async function recordCdaClosingArtifactAction(input: {
  cdaId:    string
  kind:     "final_cd" | "check_copy"
  fileName: string
  fileUrl:  string
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: cda, error: cdaErr } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id")
    .eq("id", input.cdaId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (cdaErr) return { success: false as const, error: cdaErr.message }
  if (!cda) return { success: false as const, error: "not_found" }

  // transaction_documents.status live CHECK: missing | requested | uploaded |
  // under_review | approved | rejected | pending_signature. 'uploaded' is the state
  // uploadPreliminaryCdAction uses for the same kind of arriving artifact.
  const { data: doc, error: docErr } = await supabase
    .from("transaction_documents")
    .insert({
      transaction_id: cda.transaction_id,
      brokerage_id:   cda.brokerage_id,
      doc_type:       input.kind === "final_cd" ? "final_closing_disclosure" : "cda_check_copy",
      doc_label:      input.fileName,
      storage_url:    input.fileUrl,
      status:         "uploaded",
      uploaded_by:    auth.userId,
      uploaded_at:    new Date().toISOString(),
    })
    .select("id")
    .single()
  if (docErr || !doc) return { success: false as const, error: docErr?.message ?? "insert_failed" }

  return input.kind === "final_cd"
    ? uploadFinalCdAction({ cdaId: cda.id, documentId: doc.id })
    : uploadCdaCheckCopyAction({ cdaId: cda.id, documentId: doc.id })
}

export async function uploadFinalCdAction(input: {
  cdaId:           string
  documentId:      string                                // FK to documents OR transaction_documents
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  // WAVE 157 (157J — conflict (d)): a different final statement on an APPROVED CDA holds its payouts until re-confirmed — judged
  // BEFORE this attach overwrites which statement the CDA reads (tenant + deal from the document row; after the desk gate).
  {
    const { holdCdaForStatementDocument } = await import("@/lib/commission/cda-correction")
    const { createServiceClient: svcFor } = await import("@/lib/supabase/service")
    // WAVE 159 (lane 159A0b, §7.1 item 2): the body's documentId is read ONLY inside the session tenant and the deal the desk
    // admitted — another tenant's statement can no longer hold that tenant's payouts from here.
    const held = await holdCdaForStatementDocument(svcFor() as never, { documentId: input.documentId, source: "cda_final_statement_attach", actedBy: auth.userId, scope: { brokerageId: auth.brokerageId, transactionId: cdaDesk.transactionId } })
    if (!held.ok) return { success: false as const, error: `statement_hold_unverified: ${held.error} — nothing was attached` }
  }

  const { data: cdaRow, error: finalErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      final_cd_document_id:  input.documentId,
      final_cd_uploaded_by:  auth.userId,
      final_cd_uploaded_at:  new Date().toISOString(),
      updated_at:            new Date().toISOString(),
    })
    .eq("id", input.cdaId).eq("transaction_id", cdaDesk.transactionId)
    .eq("brokerage_id", auth.brokerageId)
    .select("transaction_id")
    .maybeSingle()
  if (finalErr) return { success: false as const, error: finalErr.message }
  // No row matched ⇒ wrong CDA or wrong tenant. Reporting success here would tell the
  // user the final CD is on file when nothing was written, and would skip the
  // commission finalization lock below.
  if (!cdaRow) return { success: false as const, error: "not_found" }

  // WAVE 152 (152H): the final statement is READ, not only attached (documentId may already be a documents row — then nothing to do).
  const finalRead = await readStatementOnDocumentsRail(auth.brokerageId, input.documentId)
  if (!finalRead.ok) console.error(`[cda-portal] final statement ${input.documentId} not put on the documents rail (the close holds on it until it is read): ${finalRead.error}`)

  // FINALIZATION LOCK (owner rule): an uploaded final CD finalizes the transaction's
  // commission — immutable from here. First-writer-wins with the CDA-sign trigger;
  // best-effort so it never blocks the upload.
  const finalTxnId = (cdaRow as { transaction_id?: string | null } | null)?.transaction_id
  if (finalTxnId) {
    try {
      const { finalizeTransactionCommission } = await import("@/lib/commission/finalization")
      await finalizeTransactionCommission(supabase, finalTxnId, "cd_uploaded")
    } catch { /* finalization is best-effort */ }
  }

  return { success: true as const }
}

export async function uploadCdaCheckCopyAction(input: {
  cdaId:        string
  documentId:   string
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {

  // GATE (wave 155, lane 155B2 — CLAUDE.md §4; wave 154 gap row 20). REACHABLE, not an orphan: app/dashboard/transactions/[id]/
  // cda/cda-workflow-client.tsx → recordCdaClosingArtifactAction (this file) → here, with a document row it has just inserted.
  // But this is ALSO a public endpoint, and it attached ANY documentId to the CDA — another deal's file, another tenant's id,
  // or an id that names nothing (check_copy_document_id has no FK). The document must now be a `cda_check_copy`
  // transaction_documents row of THIS CDA's own transaction, in the session's tenant — which is exactly what the screen's path
  // always passes, so the screen is unchanged and only a forged id is refused.
  const { data: cdaRow, error: cdaReadErr } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id")
    .eq("id", input.cdaId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (cdaReadErr) return { success: false as const, error: cdaReadErr.message }
  if (!cdaRow) return { success: false as const, error: "not_found" }
  const { data: docRow, error: docReadErr } = await supabase
    .from("transaction_documents")
    .select("id")
    .eq("id", input.documentId)
    .eq("transaction_id", cdaRow.transaction_id)
    .eq("brokerage_id", auth.brokerageId)
    .eq("doc_type", "cda_check_copy")
    .maybeSingle()
  if (docReadErr) return { success: false as const, error: docReadErr.message }
  if (!docRow) return { success: false as const, error: "document_not_on_this_deal" }

  const { data: row, error } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      check_copy_document_id:  input.documentId,
      check_copy_uploaded_at:  new Date().toISOString(),
      updated_at:              new Date().toISOString(),
    })
    .eq("id", input.cdaId).eq("transaction_id", cdaDesk.transactionId)
    .eq("brokerage_id", auth.brokerageId)
    .select("id, transaction_id")
    .maybeSingle()
  if (error) return { success: false as const, error: error.message }
  if (!row) return { success: false as const, error: "not_found" }

  revalidatePath(`/dashboard/transactions/${row.transaction_id}`)
  return { success: true as const }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.cda.check_copy_attach", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

/**
 * Close the CDA file — the last step of the money rail. The disbursement was
 * authorized, delivered to the closing agent, the final CD came back and the
 * check copy is on file; closing the CDA marks the commission record complete.
 * Idempotent (closing an already-closed CDA re-stamps the same terminal state).
 */
export async function closeCdaAction(input: { cdaId: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  if (!COMPLIANCE_ROLES.has(auth.userType)) {
    return { success: false as const, error: "forbidden" }
  }

  const now = new Date().toISOString()
  const { data: row, error } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      closed_at:  now,
      updated_at: now,
    })
    .eq("id", input.cdaId).eq("transaction_id", cdaDesk.transactionId)
    .eq("brokerage_id", auth.brokerageId)
    .select("id, transaction_id, revision_number, status")
    .maybeSingle()
  if (error) return { success: false as const, error: error.message }
  if (!row) return { success: false as const, error: "not_found" }

  // The revision log is how the OS reconstructs what happened to a disbursement.
  // 'cancelled' is not what this is; the closest truthful value in the live
  // revisions action CHECK (drafted|submitted|signed_off|changes_requested|
  // approved|rejected|cancelled) for "the authorized CDA reached its end state"
  // is 'approved', stamped with an explicit note so the row is unambiguous.
  await recordRevision({
    cdaId:          row.id,
    revisionNumber: row.revision_number ?? 1,
    status:         row.status ?? "approved",
    action:         "approved",
    notes:          "CDA file closed — final CD and check copy on record.",
    actedBy:        auth.userId,
  })

  revalidatePath(`/dashboard/transactions/${row.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const, closedAt: now }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.cda.close", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

// ────────────────────────────────────────────────────────────────────────────
// WAVE 142 (lane 142C) — the preliminary statement review loop, the external-broker return path,
// and the title-portal identity the delivery routes read. Pure rules in
// lib/transactions/cda-closing-policy.ts; these are the I/O doors.
// ────────────────────────────────────────────────────────────────────────────

/**
 * The title company on the DEAL TEAM for this transaction: the TITLE VENDOR assigned to it in this brokerage
 * (lib/kernel/lender-linkage.ts resolveTitleVendorForTransaction — title is a vendor category, CLAUDE.md §4) and a
 * person seated on that vendor (user_role_assignments, the one vendor → user link) — the same seat
 * lib/kernel/portal-auth.ts requireTitleVendorActor admits to the portal that lists the delivered CDA.
 * TOMBSTONE (wave 155, lane 155T3): this read title_company_users (0 rows, no writer), so 'portal' delivery could
 * never find a recipient. The caller has already gated the broker and matched the CDA to the session's tenant; the
 * service client is used AFTER that gate because a broker's session cannot read another user's role row.
 */
async function resolveTitlePortalUser(
  _supabase: SupabaseClient,
  transactionId: string,
  brokerageId: string,
): Promise<{ userId: string; email: string | null; company: string | null } | null> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const svc = createServiceClient()
  const { resolveTitleVendorForTransaction, lenderVendorUserIds } = await import("@/lib/kernel/lender-linkage")
  const found = await resolveTitleVendorForTransaction(svc, transactionId, brokerageId)
  if (!found.ok) { console.error("[cda-portal] title vendor read refused:", found.error); return null }
  if (!found.vendor) return null
  // lenderVendorUserIds is the generic vendor → users hop (user_role_assignments by vendor_id), not lender-specific.
  const userIds = (await lenderVendorUserIds(svc, found.vendor.vendorId)).sort()
  if (userIds.length === 0) return null
  return { userId: userIds[0], email: found.vendor.email, company: found.vendor.name }
}

/**
 * The closing agent's e-mail RECORDED on the deal (its Title & Escrow details, transaction_title_escrow): the title officer's, else
 * the title company's, else the escrow officer's — with the name recorded beside THAT address and which column it came from. Nobody
 * verifies this address; it is what the deal's team entered on the Title & Escrow card (app/actions/transactions.ts addTitleEscrow /
 * updateTitleEscrow, each ledgered), so it is called "recorded", never "verified" (wave 159, R2A-01 — a label must not claim a check
 * that did not run). Read on the service client AFTER the caller's gates, pinned to the session's tenant AND the deal (it used to
 * read by transaction_id alone on the caller's client). A refused read is a refusal, never "no address" (fail closed).
 */
async function resolveTitleEmail(transactionId: string, brokerageId: string): Promise<{ ok: true; email: string | null; name: string | null; field: string | null; updatedAt: string | null } | { ok: false; error: string }> {
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { data, error } = await createServiceClient()
    .from("transaction_title_escrow")
    .select("title_officer_email, title_company_email, escrow_officer_email, title_officer_name, title_company_name, escrow_officer_name, updated_at")
    .eq("transaction_id", transactionId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (error) { console.error("[cda-portal] transaction_title_escrow read refused:", error.message); return { ok: false, error: error.message } }
  const t = data as Record<string, string | null> | null
  const pick = ([["title_officer_email", "title_officer_name"], ["title_company_email", "title_company_name"], ["escrow_officer_email", "escrow_officer_name"]] as const)
    .find(([e]) => !!(t?.[e] ?? "").trim())
  return { ok: true, email: pick ? (t?.[pick[0]] ?? "").trim() : null, name: pick ? ((t?.[pick[1]] ?? "").trim() || null) : null, field: pick ? pick[0] : null, updatedAt: t?.updated_at ?? null }
}

/**
 * The actors who review the statement: the assigned agent, the deal's coordinator, or a compliance/broker seat.
 *
 * THE COORDINATOR: transactions.coordinator_id FKs transaction_coordinators.id, so it can never equal a users.id — the test this
 * replaced (`coordinator_id === auth.userId`) admitted no coordinator, ever. The deal's coordinators are read through the ONE
 * coordinator crossing (lib/auth/agent-work-oversight.ts resolveDealCoordinatorUserIds — the session's tenant, ACTIVE rows only,
 * the deal's column and its transaction_assignments rows: the same assignment the deal desk in front of this gate admits on).
 * FAIL CLOSED: a crossing that cannot be read admits nobody.
 */
async function canReviewPreliminaryStatement(
  auth: { userId: string; agentId: string | null; userType: string; brokerageId: string },
  cda: { transaction_id: string; agent_id: string | null },
): Promise<boolean> {
  if (COMPLIANCE_ROLES.has(auth.userType)) return true
  if (auth.agentId && auth.agentId === cda.agent_id) return true
  if (!auth.userId || !auth.brokerageId || !cda.transaction_id) return false
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { resolveDealCoordinatorUserIds } = await import("@/lib/auth/agent-work-oversight")
  const coordinators = await resolveDealCoordinatorUserIds(createServiceClient(), auth.brokerageId, [cda.transaction_id])
  if (!coordinators.ok) {
    console.error(`[cda-portal] the deal's coordinator could not be resolved — statement review refused: ${coordinators.error}`)
    return false
  }
  return (coordinators.userIdsByDeal.get(cda.transaction_id) ?? []).includes(auth.userId)
}

/**
 * THE AGENT / TC COMPARED THE TITLE COMPANY'S PRELIMINARY STATEMENT AGAINST THE EXECUTED CONTRACT +
 * WATERFALL AND FOUND IT WRONG. Owner: "discrepancy documented → correction request to title → revised
 * official statement → version retained → waterfall reconciled → broker reviews. AI may identify/explain
 * discrepancies, never fabricate values; never silently alter the title company's document."
 *
 * The discrepancies are either DOCUMENTED by the human (items) or IDENTIFIED deterministically from the
 * figures the human read off the statement (statementFigures vs the transaction's terms + the CDA's
 * waterfall — comparePreliminaryStatementFigures; no model, nothing invented). The request reaches title
 * through the title portal when title is on the deal team, else the title email recorded on the deal; the review
 * state becomes correction_requested, which BLOCKS approval (cdaFigureGate) until the revised statement
 * arrives (notifyAgentOfPreliminaryCdAction re-opens the review as pending_review).
 */
export async function requestPreliminaryCdCorrectionAction(input: {
  cdaId: string
  /** Discrepancies the reviewer documented by hand (field + the two figures). */
  items?: Array<{ field: string; statementValue: number; expectedValue: number; note?: string }>
  /** The figures as the reviewer reads them off the statement — compared deterministically against the record. */
  statementFigures?: StatementFigures
  message?: string
}) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed

  const { data: cda, error: cdaErr } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id, agent_id, status, broker_approved_at, revision_number, field_values, gross_commission, agent_net, brokerage_net")
    .eq("id", input.cdaId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (cdaErr) return { success: false as const, error: `cda_read_refused:${cdaErr.message}` }
  if (!cda) return { success: false as const, error: "not_found" }
  if (!(await canReviewPreliminaryStatement(auth, cda))) return { success: false as const, error: "forbidden" }
  // WAVE 159 (lane 159A2, R2A-13 — the release's rule on this door too): a CDA that SAYS it is approved or broker-signed must carry the
  // approver's record for the figures it states NOW, or this request — which tells title the brokerage's expected commission figures —
  // is not sent. Before approval nothing is claimed, and the e-mail says the figures are the draft authorization's, not an instruction.
  const claimsSigned = !!(cda as { broker_approved_at?: string | null }).broker_approved_at
  const claimsApproved = cda.status === "approved" || claimsSigned
  if (claimsApproved) {
    const record = await readCdaReleaseEvidence(cda)
    if (!record.ok) return { success: false as const, error: record.error }
    const check = { rows: record.rows, dealAgentUserId: record.dealAgentUserId, current: cdaTermsOf(cda) }
    const verified = claimsSigned ? verifyCdaReleaseEvidence(check) : verifyCdaApprovalEvidence(check)
    if (!verified.ok) return { success: false as const, error: cdaEvidenceRefusal(verified.reason) }
  }

  const priorValues = ((cda as { field_values?: Record<string, unknown> | null }).field_values ?? {}) as Record<string, unknown>
  const review = preliminaryReviewOf(priorValues)
  if (!review) return { success: false as const, error: "no_preliminary_statement_on_file" }

  // IDENTIFY — deterministic: the statement's figures vs the executed contract + the waterfall.
  const { data: txn } = await supabase
    .from("transactions")
    .select("purchase_price, closing_cost_contribution, property_address, agent_id")
    .eq("id", cda.transaction_id)
    .maybeSingle()
  const t = txn as { purchase_price?: number | null; closing_cost_contribution?: number | null; property_address?: string | null; agent_id?: string | null } | null
  // Wave 143 (lane 143C → lane 143A seam): the EXPECTED price / credits come from the authoritative terms record —
  // an executed counter supersedes the original (lib/offers/governing-terms.ts); the transaction row is the fallback.
  let govPrice: number | null = null
  let govCredits: number | null = null
  try {
    const { governingContractTerms } = await import("@/lib/offers/governing-terms")
    const g = await governingContractTerms(supabase as any, String((cda as { brokerage_id?: string | null }).brokerage_id ?? ""), { transactionId: cda.transaction_id })
    if (g.ok) {
      const v = g.governing.values as Record<string, unknown>
      const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : typeof x === "string" && x.trim() !== "" && Number.isFinite(Number(x)) ? Number(x) : null)
      govPrice = num(v.offer_price ?? v.purchase_price)
      govCredits = num(v.closing_cost_contribution ?? v.seller_credit)
    }
  } catch (e) {
    console.warn("[cda-portal] authoritative terms record unreadable — transaction row used:", e instanceof Error ? e.message : String(e))
  }
  const expected: StatementFigures = {
    sales_price: govPrice ?? t?.purchase_price ?? null,
    gross_commission: cda.gross_commission == null ? null : Number(cda.gross_commission),
    agent_net: cda.agent_net == null ? null : Number(cda.agent_net),
    brokerage_net: cda.brokerage_net == null ? null : Number(cda.brokerage_net),
    seller_credits: govCredits ?? t?.closing_cost_contribution ?? null,
  }
  const identified = input.statementFigures ? comparePreliminaryStatementFigures(input.statementFigures, expected) : { discrepancies: [] as PreliminaryDiscrepancy[], compared: [], unverifiable: [] }
  const documented: PreliminaryDiscrepancy[] = (input.items ?? [])
    .filter((i) => i && typeof i.field === "string" && Number.isFinite(i.statementValue) && Number.isFinite(i.expectedValue))
    .map((i) => {
      const delta = i.statementValue - i.expectedValue
      const deltaPct = i.expectedValue === 0 ? 100 : Math.round((Math.abs(delta) / Math.abs(i.expectedValue)) * 1000) / 10
      return { field: i.field as PreliminaryDiscrepancy["field"], statement: Math.round(i.statementValue), expected: Math.round(i.expectedValue), delta: Math.round(delta), deltaPct, severity: deltaPct >= 5 ? "blocker" : "warning" } as PreliminaryDiscrepancy
    })
  const items = [...documented, ...identified.discrepancies.filter((d) => !documented.some((x) => x.field === d.field))]
  if (items.length === 0) return { success: false as const, error: "no_discrepancy_documented", unverifiable: identified.unverifiable }

  // The reviewer's note is PLAIN TEXT (wave 159, R2A-01): escaped in the e-mail below, capped here (refused, never silently cut).
  const correctionNote = typeof input.message === "string" ? input.message.trim() : ""
  if (correctionNote.length > CDA_RELEASE_NOTE_MAX) return { success: false as const, error: `The note to the title company is limited to 1,000 characters (this one has ${correctionNote.length}). Shorten it and send again.` }

  // DELIVER the correction request to title — portal inbox when on the deal team, else the title e-mail recorded on the deal.
  const now = new Date().toISOString()
  const lines = describePreliminaryDiscrepancies(items)
  const portalUser = await resolveTitlePortalUser(supabase, cda.transaction_id, cda.brokerage_id)
  const titleRead = portalUser ? null : await resolveTitleEmail(cda.transaction_id, cda.brokerage_id)
  if (titleRead && !titleRead.ok) return { success: false as const, error: `The deal's Title & Escrow details could not be read, so the correction request was not sent (${titleRead.error}). Try again shortly.` }
  const titleEmail = { email: titleRead?.ok ? titleRead.email : null }
  const route = cdaDeliveryRoute({ titlePortalUserId: portalUser?.userId ?? null, titleEmail: titleEmail.email })
  let delivery: { route: "portal" | "email" | "none"; recipient: string | null; message_id: string | null; at: string } = { route: "none", recipient: null, message_id: null, at: now }
  const subject = `Correction requested on the preliminary settlement statement${t?.property_address ? ` — ${t.property_address}` : ""}`
  if (route.route === "portal" && portalUser) {
    const { error: bellErr } = await supabase.from("notifications").insert({
      user_id: portalUser.userId,
      brokerage_id: cda.brokerage_id,
      type: "preliminary_cd_correction_requested",
      title: subject,
      // A bell body is PLAIN TEXT rendered as text (never markup), so the note is not entity-escaped here — only in the e-mail.
      body: `${correctionNote ? `${correctionNote} ` : ""}${lines.join(" ")}`.slice(0, 480),
      entity_type: "transaction",
      entity_id: cda.transaction_id,
      priority: "high",
      channel: "in_app",
    })
    if (bellErr) return { success: false as const, error: `delivery_failed:${bellErr.message}` }
    delivery = { route: "portal", recipient: portalUser.email ?? portalUser.company ?? portalUser.userId, message_id: null, at: now }
  } else if (route.route === "email" && titleEmail.email) {
    try {
      const { dispatchEmail } = await import("@/lib/providers/dispatch")
      const sendResult = await dispatchEmail({
        brokerageId: cda.brokerage_id,
        systemSource: "cda",
        to: titleEmail.email,
        subject,
        // ESCAPED (wave 159, R2A-01): the note was raw caller HTML inside <p>, and a documented item's `field` is caller text
        // that describePreliminaryDiscrepancies prints into its line — both are plain text now.
        html: `<p>${escapeHtmlFull(correctionNote || "Our review of the preliminary settlement statement against the executed contract found figures that do not agree. Please issue a corrected statement:")}</p><ul>${lines.map((l) => `<li>${escapeHtmlFull(l)}</li>`).join("")}</ul><p>Reply with the revised official statement; the brokerage's disbursement authorization is held until it arrives.</p>`
          // WAVE 159 (R2A-13): the commission figures above come from the deal's disbursement authorization — say whether the brokerage
          // has approved them, so a correction request is never read as an instruction to disburse.
          + `<p>${claimsApproved ? "The commission figures above are the ones the brokerage approved." : "The commission figures above are from the deal's draft disbursement authorization, which the brokerage has not yet approved."} This is a request to correct the statement, not an instruction to disburse funds.</p>`,
      })
      if ((sendResult as { success?: boolean } | null)?.success !== true) {
        return { success: false as const, error: `delivery_failed:${(sendResult as { error?: string } | null)?.error ?? "provider reported failure"}` }
      }
      delivery = { route: "email", recipient: titleEmail.email, message_id: (sendResult as { messageId?: string }).messageId ?? null, at: now }
    } catch (e) {
      return { success: false as const, error: `delivery_failed:${e instanceof Error ? e.message : String(e)}` }
    }
  }
  // route 'none': no title recipient is known — the request is RECORDED (approval blocked) and the
  // caller is told to deliver it by hand; the correction state does not depend on a send.

  const nextReview = reviewOnCorrectionRequested(review, { items, by: auth.userId, at: now, delivery, note: correctionNote || null })
  const { data: saved, error: saveErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({ field_values: { ...priorValues, preliminary_statement: nextReview }, updated_at: now })
    .eq("id", cda.id).eq("transaction_id", cdaDesk.transactionId)
    .eq("brokerage_id", auth.brokerageId)
    .select("id")
  if (saveErr) return { success: false as const, error: `correction_not_recorded:${saveErr.message}` }
  if (!saved || saved.length === 0) return { success: false as const, error: "not_found" }

  const { error: activityErr } = await supabase.from("activities").insert({
    brokerage_id: cda.brokerage_id,
    transaction_id: cda.transaction_id,
    agent_id: t?.agent_id ?? cda.agent_id ?? null,
    entity_type: "transaction",
    activity_type: "preliminary_cd_correction_requested",
    title: `Correction requested on the preliminary statement (version ${review.version})`,
    description: lines.join(" "),
    priority: "urgent",
    status: "pending",
    notes: JSON.stringify({ cda_id: cda.id, version: review.version, items, delivery, unverifiable: identified.unverifiable }),
  })
  if (activityErr) console.error("[cda-portal] preliminary_cd_correction_requested activity REJECTED:", activityErr.message)

  // The broker / compliance seats learn at once that approval is blocked on title's correction.
  const { data: reviewers } = await supabase
    .from("users")
    .select("id")
    .eq("brokerage_id", cda.brokerage_id)
    .in("user_type", [...CDA_APPROVE_ROLES])
    .limit(20)
  for (const u of (reviewers ?? []) as Array<{ id: string }>) {
    if (u.id === auth.userId) continue
    await bestEffort(supabase.from("notifications").insert({
      user_id: u.id,
      brokerage_id: cda.brokerage_id,
      type: "preliminary_cd_correction_requested",
      title: "CDA approval held — statement correction requested",
      body: `${items.length} discrepanc${items.length === 1 ? "y" : "ies"} documented on the preliminary statement${t?.property_address ? ` for ${t.property_address}` : ""}; approval is blocked until title's revised statement arrives.`,
      entity_type: "transaction",
      entity_id: cda.transaction_id,
      priority: "high",
      channel: "in_app",
    }), "the correction request is already recorded; this is only the reviewer heads-up")
  }

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const, items, delivered: delivery.route !== "none", route: delivery.route, recipient: delivery.recipient, unverifiable: identified.unverifiable, version: review.version }
}

/** The statement's figures reconcile with the executed contract + waterfall — the version is REVIEWED (the broker may approve). */
export async function confirmPreliminaryCdReviewAction(input: { cdaId: string; note?: string }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {

  const { data: cda, error: cdaErr } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id, agent_id, field_values")
    .eq("id", input.cdaId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (cdaErr) return { success: false as const, error: `cda_read_refused:${cdaErr.message}` }
  if (!cda) return { success: false as const, error: "not_found" }
  if (!(await canReviewPreliminaryStatement(auth, cda))) return { success: false as const, error: "forbidden" }

  const priorValues = ((cda as { field_values?: Record<string, unknown> | null }).field_values ?? {}) as Record<string, unknown>
  const review = preliminaryReviewOf(priorValues)
  if (!review) return { success: false as const, error: "no_preliminary_statement_on_file" }
  // WAVE 152 (152H — integrator request from lane 152G): a person's "reviewed" never stands against a settlement the reconciliation still
  // holds. A later executed change re-opens the comparison (lib/offers/closing-cost-accuracy.ts snapshots it on the policy ledger,
  // target_type "settlement_reconciliation", insert-only); the LATEST snapshot must be green. Read on the service client AFTER this door's
  // gate (an RLS-hidden row must not read as "no snapshot"); a refused read refuses (§3).
  {
    const { createServiceClient } = await import("@/lib/supabase/service")
    const { data: recon, error: reconErr } = await createServiceClient()
      .from("policy_decisions")
      .select("decision, evidence_json, created_at")
      .eq("brokerage_id", auth.brokerageId)
      .eq("transaction_id", cda.transaction_id)
      .eq("target_type", "settlement_reconciliation")
      .order("created_at", { ascending: false })
      .limit(1)
    if (reconErr) return { success: false as const, error: `settlement_reconciliation_unreadable:${reconErr.message}` }
    const latest = ((recon ?? [])[0] ?? null) as { decision?: string | null; evidence_json?: { state?: string | null } | null } | null
    if (latest && latest.decision !== "green") return { success: false as const, error: `settlement_reconciliation_${latest.evidence_json?.state ?? "open"}` }
  }
  const now = new Date().toISOString()
  const nextReview = reviewOnConfirmed(review, auth.userId, now, input.note ?? null)
  const { data: saved, error: saveErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({ field_values: { ...priorValues, preliminary_statement: nextReview }, updated_at: now })
    .eq("id", cda.id).eq("transaction_id", cdaDesk.transactionId)
    .eq("brokerage_id", auth.brokerageId)
    .select("id")
  if (saveErr) return { success: false as const, error: `review_not_recorded:${saveErr.message}` }
  if (!saved || saved.length === 0) return { success: false as const, error: "not_found" }

  const { error: activityErr } = await supabase.from("activities").insert({
    brokerage_id: cda.brokerage_id,
    transaction_id: cda.transaction_id,
    agent_id: cda.agent_id ?? null,
    entity_type: "transaction",
    activity_type: "preliminary_cd_reviewed",
    title: `Preliminary statement version ${review.version} reconciled with the contract + waterfall`,
    description: input.note?.trim() || "Figures agree with the executed contract and the commission waterfall.",
    priority: "medium",
    status: "completed",
    completed_at: now,
    notes: JSON.stringify({ cda_id: cda.id, version: review.version, reviewed_by: auth.userId }),
  })
  if (activityErr) console.error("[cda-portal] preliminary_cd_reviewed activity REJECTED:", activityErr.message)

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  revalidatePath(`/dashboard/compliance`)
  return { success: true as const, version: review.version }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.preliminary_cd.review_confirm", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}

/**
 * THE BROKER IS OUTSIDE THE PLATFORM (owner verbatim: "otherwise the agent has to send the document
 * outside … fill the form out … download it and send it to the broker outside"): the agent delivered
 * the filled CDA to their managing broker outside VIPAgents (or through a legal-forms provider both
 * use) and RETURNS THE SIGNED DOCUMENT here. The signed copy on file is the broker's authorization —
 * never an envelope that was merely sent — so the CDA becomes approved + broker-signed and may go to
 * title. In-app brokerages never take this door (their broker signs in brokerSignCdaAction).
 */
export async function returnExternallySignedCdaAction(input: { cdaId: string; fileName: string; fileUrl: string; signedBy?: string | null }) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false as const, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { cdaId: input?.cdaId }); if (!cdaDesk.ok) return { success: false as const, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async () => {
  if (!input.fileUrl?.trim() || !input.fileName?.trim()) return { success: false as const, error: "signed_document_required" }

  const { data: cda, error: cdaErr } = await supabase
    .from("closing_disclosure_agreement")
    .select("id, transaction_id, brokerage_id, agent_id, status, revision_number, broker_approved_at, field_values")
    .eq("id", input.cdaId)
    .eq("brokerage_id", auth.brokerageId)
    .maybeSingle()
  if (cdaErr) return { success: false as const, error: `cda_read_refused:${cdaErr.message}` }
  if (!cda) return { success: false as const, error: "not_found" }
  if (!(auth.agentId && auth.agentId === cda.agent_id) && !COMPLIANCE_ROLES.has(auth.userType)) return { success: false as const, error: "forbidden" }
  if ((await loadCdaDispositionRoute(supabase, cda.brokerage_id)) !== "external_form_platform") {
    return { success: false as const, error: "brokerage_on_platform_use_in_app_broker_signature" }
  }
  if (cda.broker_approved_at) return { success: true as const, alreadyRecorded: true }
  if (cda.status !== "submitted") return { success: false as const, error: `cannot_return_signed_from_status:${cda.status}` }

  const now = new Date().toISOString()
  const { data: doc, error: docErr } = await supabase
    .from("transaction_documents")
    .insert({
      transaction_id: cda.transaction_id,
      brokerage_id:   cda.brokerage_id,
      doc_type:       "cda_signed_external",
      doc_label:      input.fileName,
      storage_url:    input.fileUrl,
      status:         "uploaded",
      uploaded_by:    auth.userId,
      uploaded_at:    now,
      metadata:       { cda_id: cda.id, signed_by: input.signedBy ?? null, signed_outside_platform: true },
    })
    .select("id")
    .single()
  if (docErr || !doc) return { success: false as const, error: docErr?.message ?? "insert_failed" }

  const priorValues = ((cda as { field_values?: Record<string, unknown> | null }).field_values ?? {}) as Record<string, unknown>
  const { data: saved, error: saveErr } = await supabase
    .from("closing_disclosure_agreement")
    .update({
      status: "approved",
      broker_approved_at: now,
      field_values: { ...priorValues, broker_esign: { mode: "external_signed", provider: null, envelope_id: null, document_id: doc.id, signed_by: input.signedBy ?? null, returned_by: auth.userId, at: now } },
      updated_at: now,
    })
    .eq("id", cda.id).eq("transaction_id", cdaDesk.transactionId)
    .eq("brokerage_id", auth.brokerageId)
    .select("id")
  if (saveErr) return { success: false as const, error: `signed_return_not_recorded:${saveErr.message}` }
  if (!saved || saved.length === 0) return { success: false as const, error: "not_found" }

  await recordRevision({
    cdaId: cda.id,
    revisionNumber: cda.revision_number,
    status: "approved",
    action: "approved",
    notes: `Broker signed the CDA OUTSIDE the platform${input.signedBy ? ` (${input.signedBy})` : ""}; the signed copy is on file (transaction document ${doc.id}) — authorized for delivery to the closing agent.`,
    actedBy: auth.userId,
  })
  try {
    const { finalizeTransactionCommission } = await import("@/lib/commission/finalization")
    await finalizeTransactionCommission(supabase, cda.transaction_id, "cda_signed")
  } catch { /* finalization is best-effort */ }

  revalidatePath(`/dashboard/transactions/${cda.transaction_id}`)
  return { success: true as const, documentId: doc.id }
  }; return (await ledgerSessionAction({ brokerageId: auth.brokerageId, action: "finance.cda.external_signature_return", actor: { type: "user", userId: auth.userId }, subject: { type: "closing_disclosure_agreement", id: input.cdaId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED" }, act)) as Awaited<ReturnType<typeof act>> | { success: false; error: string }
}


// ═══ WAVE 156 (lane 156D, round 2) — THE DEAL DESK BEFORE EVERY CDA DOOR ════════════════════════════════════════════════════════════
// Every export of this "use server" file is a public endpoint (CLAUDE.md §4). The twenty doors were gated by requireAuth only (a signed-in
// seat of the tenant) and leaned on the CDA table's row security for the rest — while several reach the service client (the correction
// re-open, the attestation, the statement bridge, title delivery). Each door now asks THE ONE deal desk (lib/transactions/role-guard.ts
// decideDealDesk) about the deal the CDA belongs to — read on the service client, pinned to the SESSION's tenant — before anything else:
// the agent on the deal, its coordinator, the broker tier, compliance and the deal agent's team lead pass; a contact, a lender / title /
// attorney vendor seat (they reach CDA facts only through their own portal gates in lib/kernel/portal-auth.ts), an agent off the deal and
// another tenant's seat reach nothing. The doors' OWN approval rosters (CDA_APPROVE_ROLES, canBrokerSignCda) still apply on top.
// Fail closed: an unreadable CDA / deal or a desk that cannot run refuses. Not exported. (Wave 156, lane 156N: it now asks the shared
// requireDealDesk, and every door keeps the admitted deal as `cdaDesk.transactionId` and pins its CDA writes to it and to the tenant.)
async function cdaDeskGate(auth: { userId: string; userType: string; brokerageId: string }, ref: { cdaId?: unknown; transactionId?: unknown }): Promise<{ ok: true; transactionId: string } | { ok: false }> {
  try {
    if (!auth.brokerageId || !auth.userId) return { ok: false }
    const { createServiceClient } = await import("@/lib/supabase/service")
    const svc = createServiceClient()
    let transactionId = ""
    if (typeof ref.cdaId === "string" && ref.cdaId) {
      const { data, error } = await svc.from("closing_disclosure_agreement").select("transaction_id").eq("id", ref.cdaId).eq("brokerage_id", auth.brokerageId).maybeSingle()
      if (error || !data) return { ok: false }
      transactionId = String((data as { transaction_id?: string | null }).transaction_id ?? "")
    } else if (typeof ref.transactionId === "string" && ref.transactionId) {
      const { data, error } = await svc.from("transactions").select("id").eq("id", ref.transactionId).eq("brokerage_id", auth.brokerageId).maybeSingle()
      if (error || !data) return { ok: false }
      transactionId = String((data as { id: string }).id)
    }
    if (!transactionId) return { ok: false }
    // WAVE 156 (156N): ONE helper — the shared requireDealDesk (lib/transactions/role-guard.ts), handed the seat requireAuth already
    // resolved, rather than a second call shape of decideDealDesk. The admitted deal id it returns is the one every write below pins.
    const { requireDealDesk } = await import("@/lib/transactions/role-guard")
    const desk = await requireDealDesk(transactionId, { userId: auth.userId, userType: auth.userType, brokerageId: auth.brokerageId })
    return desk.ok ? { ok: true, transactionId: desk.transactionId } : { ok: false }
  } catch {
    return { ok: false }
  }
}

/**
 * WAVE 157 (157J — conflict (d)): the finance admin / compliance RE-CONFIRMS the CDA against the newer settlement statement that held
 * the deal's payouts. Tenant and actor from the SESSION; the authority (finance roster or compliance) is re-read from the seat inside
 * reconfirmCdaAgainstStatement; nothing in the body sets tenant, amount or payee.
 */
export async function reconfirmCdaAgainstStatementAction(input: { transactionId: string; documentId: string; note?: string | null }): Promise<{ success: boolean; error?: string; released?: boolean }> {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return { success: false, error: "unauthenticated" }; const cdaDesk = await cdaDeskGate(auth, { transactionId: input?.transactionId }); if (!cdaDesk.ok) return { success: false, error: "not_on_deal_desk: only the deal's team, its coordinator, compliance and the broker can act on this CDA" } // wave 156 (156D): the deal desk for THIS deal, fail closed
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { reconfirmCdaAgainstStatement } = await import("@/lib/commission/cda-correction")
  const r = await reconfirmCdaAgainstStatement(createServiceClient() as never, { brokerageId: auth.brokerageId, transactionId: cdaDesk.transactionId, documentId: String(input?.documentId ?? ""), actorUserId: auth.userId, note: input?.note ?? null })
  return r.ok ? { success: true, released: r.released } : { success: false, error: r.error }
}