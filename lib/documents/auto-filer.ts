// lib/documents/auto-filer.ts
import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createServiceClient } from "@/lib/supabase/service"
import { triggerMilestoneFromDocument } from "@/lib/transactions/milestone-auto-trigger"

/**
 * autoFileDocument
 * Classifies and routes an uploaded document based on keyword matching against
 * document_classifications rules. If a match is found and no review is required,
 * triggers milestone completion via triggerMilestoneFromDocument.
 */
export async function autoFileDocument(
  transactionDocId: string,
  brokerageId: string
) {
  const supabase = createServiceClient()

  const { data: doc } = await supabase
    .from("transaction_documents")
    .select(
      "id, transaction_id, doc_label, doc_type, extracted_data, classification_confidence, status, uploaded_by"
    )
    .eq("id", transactionDocId)
    .single()

  if (!doc) throw new Error("Document not found")

  const rawText = JSON.stringify(doc.extracted_data ?? {}).toLowerCase()

  const { data: rules } = await supabase
    .from("document_classifications")
    .select("*")
    .or(`brokerage_id.eq.${brokerageId},brokerage_id.is.null`)

  let bestMatch: any = null
  let bestScore = 0

  for (const rule of rules ?? []) {
    const keywords: string[] = rule.keywords ?? []
    const score = keywords.reduce(
      (acc, k) => acc + (rawText.includes(String(k).toLowerCase()) ? 1 : 0),
      0
    )
    if (score > bestScore) {
      bestScore = score
      bestMatch = rule
    }
  }

  if (bestMatch && bestScore > 0) {
    const { error: routeErr } = await supabase
      .from("transaction_documents")
      .update({
        doc_type: bestMatch.doc_type,
        status: bestMatch.requires_review ? "under_review" : "approved",
      })
      .eq("id", transactionDocId)
    if (routeErr) console.error(`[auto-filer] document routing (doc_type/status) refused: ${routeErr.message}`)

    if (!bestMatch.requires_review && doc.uploaded_by) {
      await triggerMilestoneFromDocument({
        transactionId: doc.transaction_id,
        brokerageId,
        docType: bestMatch.doc_type,
        uploadedBy: doc.uploaded_by,
      })
    }

    // NET-SHEET SURPRISE GUARD: a final settlement statement / Closing Disclosure just
    // landed — reconcile the seller's actual net against what we promised at offer time and
    // arm the Deal Coordinator on a material gap. Best-effort; never blocks filing.
    // WAVE 158 (158F, W157 §9 #16): the inline ["final_settlement_statement", "closing_disclosure"] stood here and missed
    // `final_closing_disclosure`. SURVIVOR: lib/transactions/cda-closing-policy.ts FINAL_STATEMENT_DOC_TYPES (read lazily).
    const { FINAL_STATEMENT_DOC_TYPES } = await import("@/lib/transactions/cda-closing-policy")
    if (
      doc.transaction_id &&
      (FINAL_STATEMENT_DOC_TYPES as readonly string[]).includes(bestMatch.doc_type)
    ) {
      try {
        const { runNetSheetSurpriseGuard } = await import("@/lib/net-sheet/net-sheet-guard-runner")
        await runNetSheetSurpriseGuard({ brokerageId, transactionId: doc.transaction_id })
      } catch {
        /* reconciliation is additive — a failure here never blocks document filing */
      }
    }

    if (doc.transaction_id) await recomputeDocumentChecklist(supabase, doc.transaction_id, brokerageId)
    return { success: true, routed: true, docType: bestMatch.doc_type }
  }

  const { error: reviewErr } = await supabase
    .from("transaction_documents")
    .update({ status: "under_review" })
    .eq("id", transactionDocId)
  if (reviewErr) console.error(`[auto-filer] document could not be sent to under_review: ${reviewErr.message}`)

  if (doc.transaction_id) await recomputeDocumentChecklist(supabase, doc.transaction_id, brokerageId)
  return { success: true, routed: false }
}

/**
 * DOCUMENT CHECKLIST AGGREGATE (burn-down round 6): the client portal's
 * documents view reads document_checklist — a per-transaction rollup nothing
 * maintained. The auto-filer is where every document's status lands, so the
 * rollup recomputes here from the SAME transaction_documents truth: total,
 * approved count, and overall status. Check-then-update (no unique index on
 * transaction_id, live pattern); best-effort — never blocks filing.
 */
export async function recomputeDocumentChecklist(
  supabase: { from: (t: string) => any },
  transactionId: string,
  brokerageId: string | null,
): Promise<void> {
  try {
    // Wave 140H (wave-139 blocker auto-filer.ts:106): the rollup runs on the SERVICE client from the
    // filer and from the self-healing RECONCILE_COUNTS rail, so the tenant predicate is pinned here —
    // a transaction id alone would aggregate another tenant's documents under this tenant's row.
    // No tenant → no recompute (fail closed); a refused read is reported, never read as "0 documents".
    if (!brokerageId) {
      console.error(`[auto-filer] document_checklist NOT recomputed for transaction ${transactionId}: no brokerage_id (tenant predicate required)`)
      return
    }
    const { data: docs, error: docsError } = await supabase
      .from("transaction_documents")
      .select("id, doc_type, status")
      .eq("transaction_id", transactionId)
      .eq("brokerage_id", brokerageId)
      .limit(500)
    if (docsError) {
      console.error(`[auto-filer] document_checklist NOT recomputed for transaction ${transactionId}: transaction_documents read refused: ${docsError.message}`)
      return
    }
    const all = (docs ?? []) as Array<{ doc_type: string | null; status: string | null }>
    const total = all.length
    const verified = all.filter((d) => d.status === "approved").length
    const required = Array.from(new Set(all.map((d) => d.doc_type).filter(Boolean)))
    const status = total === 0 ? "pending" : verified === total ? "complete" : "in_progress"

    const { data: existing, error: existingError } = await supabase
      .from("document_checklist").select("id").eq("transaction_id", transactionId).eq("brokerage_id", brokerageId).maybeSingle()
    if (existingError) {
      console.error(`[auto-filer] document_checklist NOT recomputed for transaction ${transactionId}: checklist read refused: ${existingError.message}`)
      return
    }
    const row = {
      transaction_id: transactionId,
      brokerage_id: brokerageId,
      required_documents: required,
      verified_count: verified,
      total_count: total,
      status,
      updated_at: new Date().toISOString(),
    }
    // The checklist is an aggregate recomputed on every filing — declared allowed
    // to fail (filing already succeeded), but never silently.
    if (existing) await sentinelWrite(supabase, supabase.from("document_checklist").update(row).eq("id", (existing as any).id).eq("brokerage_id", brokerageId), { table: "document_checklist", flow: "document_checklist_write", reason: "checklist aggregate; recomputed on the next filing" })
    else await sentinelWrite(supabase, supabase.from("document_checklist").insert(row), { table: "document_checklist", flow: "document_checklist_write", reason: "checklist aggregate; recomputed on the next filing" })
  } catch { /* the checklist is an aggregate — filing already succeeded */ }
}

/**
 * checkMissingDocuments
 * Compares required docs for a given stage against uploaded documents.
 * Creates a proactive_interventions row if any are missing.
 */
export async function checkMissingDocuments(params: {
  transactionId: string
  brokerageId: string
  stage: string
}) {
  const REQUIRED_DOCS: Record<string, string[]> = {
    UNDER_CONTRACT: ["purchase_contract", "earnest_money_receipt"],
    INSPECTION: ["inspection_report"],
    APPRAISAL: ["appraisal_report"],
    FINANCING_PENDING: ["lender_approval_letter", "clear_to_close_letter"],
    CLOSING_PREP: ["closing_disclosure", "title_commitment"],
    CLOSED: ["recorded_deed", "final_settlement_statement"],
  }

  const supabase = createServiceClient()
  const needed = REQUIRED_DOCS[params.stage] ?? []
  if (!needed.length) return { missing: [] }

  const { data } = await supabase
    .from("transaction_documents")
    .select("doc_type, status")
    .eq("transaction_id", params.transactionId)

  const present = new Set(
    (data ?? [])
      .filter((d: any) =>
        ["approved", "under_review", "uploaded"].includes(d.status)
      )
      .map((d: any) => d.doc_type)
  )

  const missing = needed.filter((docType) => !present.has(docType))

  if (missing.length) {
    await sentinelWrite(supabase, supabase.from("proactive_interventions").insert({
      transaction_id: params.transactionId,
      brokerage_id: params.brokerageId,
      issue_detected: `Missing required documents for ${params.stage}: ${missing.join(", ")}`,
      severity: params.stage === "CLOSING_PREP" ? "high" : "medium",
      client_impacted: false,
    }), { table: "proactive_interventions", flow: "proactive_interventions_write", reason: "analytics/cache/annotation row: its loss does not change what the caller reports — logged, never silent" })
  }

  return { missing }
}
