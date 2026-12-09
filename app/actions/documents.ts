"use server"

import { bestEffort } from "@/lib/db/best-effort"
import { createClient } from "@/lib/supabase/server"
import { parseStorageObjectUrl } from "@/lib/storage/parse-object-url"
import { createServiceClient } from "@/lib/supabase/service"
import { getAgentContext } from "@/lib/identity/get-agent-context"
import { isCrmContactStaff } from "@/lib/auth/crm-contact-staff"
import { revalidatePath } from "next/cache"
// Was `import { put, del } from "@vercel/blob"`. The upload half already moved
// to lib/storage/put-and-sign.ts#putAndSign (see below); this removes the last
// Vercel Blob call, the DELETE half, per the owner ruling that all file storage
// lives in Supabase buckets.
import { bookedGenerateObject } from "@/lib/ai/generate"
import { resolveModel } from "@/lib/ai/resolve-model"
import { generateTextRouted as generateText } from "@/lib/ai/models"
import { z } from "zod"
import { handleError } from "@/lib/errors"
import { TRANSACTION_STATUSES_OPEN } from "@/lib/transactions/transaction-status"
import { KernelEvent } from "@/lib/kernel/events"
import { emitKernelEvent } from "@/lib/kernel/emit"

// Wave 98 (98C): every model call in this file is BOOKED to the SESSION tenant (lib/ai/generate.ts::bookedGenerateObject).
const generateObject = bookedGenerateObject("documents")

export async function getDocuments(params?: { contactId?: string; transactionId?: string; type?: string }) {
  try {
    // AUTH GATE — was returning any caller-supplied contact/transaction docs
    // without scoping by brokerage. Multi-tenant leak.
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }

    const supabase = await createClient()
    const svc = createServiceClient()

    // If the caller targets a specific contact or transaction, verify it
    // belongs to their brokerage before returning any rows.
    if (params?.contactId) {
      const { data: c } = await svc
        .from("contacts").select("brokerage_id").eq("id", params.contactId).maybeSingle()
      if (!c || c.brokerage_id !== ctx.brokerageId) {
        return { success: false, error: "Forbidden" }
      }
    }
    if (params?.transactionId) {
      const { data: t } = await svc
        .from("transactions").select("brokerage_id").eq("id", params.transactionId).maybeSingle()
      if (!t || t.brokerage_id !== ctx.brokerageId) {
        return { success: false, error: "Forbidden" }
      }
    }

    // Contact/transaction/type-filtered listing lives on `documents` (the
    // contact-keyed doc table); transaction_documents has no contact_id and the
    // documents_uploaded_by_fkey embed only exists on `documents`.
    let query = supabase
      .from("documents")
      .select("*")
      .eq("brokerage_id", ctx.brokerageId)
      .order("created_at", { ascending: false })

    if (params?.contactId) query = query.eq("contact_id", params.contactId)
    if (params?.transactionId) query = query.eq("transaction_id", params.transactionId)
    if (params?.type) query = query.eq("document_type", params.type)

    const { data, error } = await query

    if (error) throw error
    return { success: true, documents: data || [] }
  } catch (error) {
    return handleError(error, "getDocuments")
  }
}

export async function deleteDocument(documentId: string) {
  try {
    // SESSION GATE + TENANT ANCHOR (added when this was wired to the
    // transaction detail page's document list, lane E2 2026-08-28). Deleting a
    // record's bytes on the strength of a raw uuid, gated only by RLS, is the
    // shape this codebase has been burned by; the document's transaction must
    // belong to the caller's brokerage or the delete is refused.
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Not authenticated" }
    }
    return await ledgered(ctx, { action: "document.transaction_document.delete", subject: { type: "transaction_document", id: documentId }, riskClass: "IRREVERSIBLE" }, async () => {

    const supabase = await createClient()

    // Get document to check tenancy and delete blob
    const { data: doc, error: docErr } = await supabase
      .from("transaction_documents")
      .select("storage_url, brokerage_id, transaction_id, status, signature_status")
      .eq("id", documentId)
      .single()
    if (docErr) {
      return { success: false, error: docErr.message }
    }
    if (((doc as any)?.brokerage_id ?? null) !== ctx.brokerageId) {
      return { success: false, error: "Forbidden" }
    }
    // WAVE 159 ROUND Y (lane Y6, G159-N13 — addendum §2D: "never … rewrite an executed contract or the signed original"; "post-closing
    // changes … append-only correction/addendum records"). At 697aa7fc this door deleted ANY document of the tenant — a signed original,
    // and every file of a closed deal — row and bytes, with no trace but the receipt. Now a SIGNED document (its provider says signed —
    // signature_status.is_signed, the e-sign sync's shape in lib/transactions/sync-from-provider.ts — or its status is signed) is never
    // deleted, and no document of a CLOSED or ended deal is: the record is corrected by adding to it (an addendum, a corrected copy, a
    // correction entry), never by removing what was there. The deal is read in the session's tenant; an unreadable deal refuses (§4).
    // And the tenant alone never decided WHO may delete a deal's document: an agent or a broker of another office removed it. The
    // deal desk (lib/transactions/role-guard.ts requireDealDesk, act "deal") now decides, for the document's own deal, before any
    // storage removal or delete — the same office-aware rule every other deal door asks (test:deal-desk §H drives it).
    if (isSignedOriginal(doc as Record<string, unknown>)) {
      return { success: false, error: "This document is signed, so it is part of the deal's record and is never deleted. Add a corrected copy or an addendum instead." }
    }
    const docDealId = ((doc as any)?.transaction_id ?? null) as string | null
    const desk = docDealId ? await (await import("@/lib/transactions/role-guard")).requireDealDesk(docDealId, undefined, { act: "deal" }) : null
    if (desk && !desk.ok) return { success: false, error: desk.error }
    if (desk && desk.ok) {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { data: deal, error: dealErr } = await createServiceClient()
        .from("transactions")
        .select("status, stage")
        .eq("id", desk.transactionId)
        .eq("brokerage_id", desk.brokerageId)
        .maybeSingle()
      if (dealErr || !deal) {
        return { success: false, error: "The deal this document belongs to could not be read, so nothing was deleted. Try again in a moment." }
      }
      const dealStatus = String((deal as any).status ?? "").trim().toLowerCase()
      const dealStage = String((deal as any).stage ?? "").trim().toUpperCase()
      if (["closed", "funded", "lost", "archived"].includes(dealStatus) || ["CLOSED", "LOST"].includes(dealStage)) {
        return { success: false, error: "This deal is closed, so its documents are kept as they are. Add a corrected copy or an addendum instead of deleting this one." }
      }
    }

    // DELETE THE OBJECT, NOT A BLOB. `del(url)` was a Vercel Blob call against a
    // URL that is now a Supabase object URL — it could never have matched, so
    // every deleted transaction document has been leaving its bytes behind.
    //
    // supabase-js RESOLVES a remove() that matched NOTHING with error=null and
    // an empty array — byte-identical to a delete that worked (CLAUDE.md §3).
    // So the result is `.select()`-equivalent here: the returned array is
    // COUNTED, and a zero-length removal is reported rather than read as
    // success. Best-effort by design (the row must still go), but never silent.
    if (doc?.storage_url) {
      const target = parseStorageObjectUrl(doc.storage_url)
      if (!target) {
        console.error(
          `[documents] storage_url for ${documentId} is not a Supabase object URL; ` +
          "leaving it alone rather than guessing a bucket:", doc.storage_url,
        )
      } else {
        const { data: removed, error: rmErr } = await supabase.storage
          .from(target.bucket)
          .remove([target.objectPath])
        if (rmErr) {
          console.error(`[documents] ${target.bucket}/${target.objectPath} remove refused:`, rmErr.message)
        } else if (!removed || removed.length === 0) {
          console.error(
            `[documents] ${target.bucket}/${target.objectPath} matched NOTHING — the row is being ` +
            "deleted but the object is still in the bucket.",
          )
        }
      }
    }

    // Delete from database. `.select()` and COUNT — a delete that matches
    // nothing resolves with error=null exactly like one that worked (§3), and
    // here a zero-row delete means RLS refused or the row is already gone;
    // either way the caller must not be told the delete happened.
    const { data: deletedRows, error } = await supabase
      .from("transaction_documents")
      .delete()
      .eq("id", documentId)
      .select("id")

    if (error) throw error
    if (!deletedRows || deletedRows.length === 0) {
      return { success: false, error: "Document row was not deleted (not found, or access refused)" }
    }

    revalidatePath("/dashboard")
    return { success: true }
    })
  } catch (error) {
    return handleError(error, "deleteDocument")
  }
}

/** A signed original (wave 159 round Y, lane Y6): the e-sign sync's `{ is_signed: true }`, a bare "signed"/"executed"/"completed"
 *  signature state, or a document whose own status says signed. Not exported (a "use server" export is an endpoint). */
function isSignedOriginal(doc: Record<string, unknown> | null | undefined): boolean {
  if (!doc) return false
  const sig = doc.signature_status as unknown
  if (sig && typeof sig === "object" && (sig as { is_signed?: unknown }).is_signed === true) return true
  if (typeof sig === "string" && ["signed", "executed", "completed", "fully_signed"].includes(sig.trim().toLowerCase())) return true
  return ["signed", "executed", "fully_signed"].includes(String(doc.status ?? "").trim().toLowerCase())
}

export async function analyzeDocument(documentId: string) {
  try {
    // AUTH GATE — previously kicked off paid AI analysis on any document id.
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated || !ctx.brokerageId) {
      return { success: false, error: "Unauthorized" }
    }

    const supabase = await createClient()

    const { data: document, error } = await supabase
      .from("transaction_documents")
      .select("*")
      .eq("id", documentId)
      .maybeSingle()

    if (error || !document) throw error ?? new Error("Document not found")

    // Cross-tenant scope check, then THE DEAL DESK for the document's deal (wave 156, 156E), before burning AI tokens.
    if (document.brokerage_id !== ctx.brokerageId) return { success: false, error: "Forbidden" }
    const desk = document.transaction_id ? await (await import("@/lib/transactions/role-guard")).requireDealDesk(document.transaction_id) : null
    if (desk && !desk.ok) return { success: false, error: desk.error }

    // AI document analysis
    const { object: analysis } = await generateObject({
      model: resolveModel("openai/gpt-4o"),
      schema: z.object({
        documentType: z.string(),
        keyInformation: z.array(z.string()),
        missingFields: z.array(z.string()),
        complianceIssues: z.array(z.string()),
        recommendations: z.array(z.string()),
        confidenceScore: z.number(),
      }),
      prompt: `Analyze this real estate document:
Type: ${document.doc_type}
Name: ${document.doc_label}

Provide detailed analysis including document type classification, key information extracted, any missing required fields, compliance issues, and recommendations.`,
    })

    // Update transaction_documents with extracted_data and classification_confidence
    await bestEffort(supabase
      .from("transaction_documents")
      .update({ 
        extracted_data: analysis,
        classification_confidence: analysis.confidenceScore,
      })
      .eq("id", documentId), "AI extraction annotations; the analysis is returned to the caller")

    // Insert into document_extraction_log
    await bestEffort(supabase.from("document_extraction_log").insert({
      transaction_doc_id: documentId,
      transaction_id: document.transaction_id,
      brokerage_id: document.brokerage_id,
      extraction_method: "ai_claude",
      extracted_fields: analysis,
      confidence_score: analysis.confidenceScore,
      raw_text: JSON.stringify(analysis.keyInformation),
      processing_status: "completed",
      processed_at: new Date().toISOString(),
    }), "extraction log row for an analysis already returned")

    // Log activity — POST-AUTHORIZATION AUDIT WRITE, service client on purpose
    // (m483): the gate above (getAgentContext + tenant check on the document) is
    // the authorization; the caller may be a portal CONSUMER session whose RLS
    // seat the tightened activities policies rightly refuse, and an audit row
    // must not depend on the caller's own RLS. The old shape also stuffed a
    // brokerages.id into agent_id (FK → agents.id), so the insert was REFUSED
    // 23503 on every analysis and `.then(() => {}, () => {})` swallowed it.
    {
      const svcAudit = createServiceClient()
      const { error: activityError } = await svcAudit.from("activities").insert({
        brokerage_id: document.brokerage_id,
        activity_type: "document_action",
        title: "Document analyzed",
        description: `AI analysis of document: ${document.doc_label ?? documentId}`,
        notes: JSON.stringify({ action: "analyzed", document_source: "transaction_documents", performed_by_type: "ai" }),
        status: "completed",
        entity_type: "transaction",
        transaction_id: document.transaction_id ?? null,
      })
      if (activityError) {
        console.error(`[documents] document_action (analyzed) NOT logged for ${documentId}:`, activityError.message)
      }
    }

    return { success: true, analysis }
  } catch (error) {
    return handleError(error, "analyzeDocument")
  }
}

export async function uploadDocument(
  file: { name: string; type: string; size: number; base64: string },
  contactId: string,
  transactionId?: string,
  _userId?: string // ignored — derived from session
) {
  // AUTH GATE — previously accepted spoofed userId + arbitrary contactId,
  // letting any caller upload docs into any tenant's contact folder.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { success: false, error: "Unauthorized" }
  }
  const userId = ctx.userId

  const supabase = await createClient()
  const svc = createServiceClient()

  // Verify the contact belongs to the caller's brokerage
  if (contactId) {
    const { data: c } = await svc
      .from("contacts").select("brokerage_id").eq("id", contactId).maybeSingle()
    if (!c || c.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden: contact not in your brokerage" }
    }
  }
  // Verify the transaction (if provided) belongs to the caller's brokerage
  if (transactionId) {
    const { data: t } = await svc
      .from("transactions").select("brokerage_id").eq("id", transactionId).maybeSingle()
    if (!t || t.brokerage_id !== ctx.brokerageId) {
      return { success: false, error: "Forbidden: transaction not in your brokerage" }
    }
  }

  // A PORTAL CONTACT files only into THEIR OWN folder / deal (wave 146, lane 146Z on lane 146A's Outside-lane 3).
  // The brokerage checks above admit a contact seat too (contacts carry brokerage_id), so without this a contact
  // could file into another contact's folder or deal of the same brokerage. m875 refuses it at storage once the
  // owner applies it; the action refuses it now. Every read's error is READ (a refused read is a refusal, §3).
  // WAVE 152 (152J): every failure a CONTACT can hit is told in the presenter's words (lib/portal/upload-feedback.ts) —
  // what happened, that nothing was saved, who can help, one action — never a provider string or a stack trace; a
  // failure on OUR side also opens one recoverable task for the Contact's agent.
  const isContactSeat = ctx.userType === "contact"
  const { reportContactUploadFailure } = await import("@/lib/portal/upload-feedback")
  const contactRefusal = async (stage: "not_permitted" | "size" | "content_type" | "unmeasurable", limitText: string | null = null) => {
    const r = await reportContactUploadFailure(svc, { brokerageId: ctx.brokerageId as string, contactId: contactId || null, fileName: file.name, stage, limitText })
    return { success: false, saved: false, error: r.message, reference: r.reference }
  }
  if (isContactSeat) {
    if (!contactId) return contactRefusal("not_permitted")
    const { data: own, error: ownErr } = await svc
      .from("contacts").select("id").eq("id", contactId).eq("brokerage_id", ctx.brokerageId).eq("contact_user_id", userId).maybeSingle()
    if (ownErr || !own) return contactRefusal("not_permitted")
    if (transactionId) {
      const { data: deal, error: dealErr } = await svc
        .from("transactions").select("contact_id, buyer_contact_id, seller_contact_id").eq("id", transactionId).eq("brokerage_id", ctx.brokerageId).maybeSingle()
      const d = deal as { contact_id?: string | null; buyer_contact_id?: string | null; seller_contact_id?: string | null } | null
      if (dealErr || !d || ![d.contact_id, d.buyer_contact_id, d.seller_contact_id].includes(contactId)) {
        return contactRefusal("not_permitted")
      }
    }
  }
  /** A failure on OUR side (storage / the record refused): the Contact's sentence + the agent's task; staff get the
   *  account-audience sentence. The raw text is logged under the reference, never returned. */
  const systemFailure = async (stage: "storage" | "record", raw: unknown) => {
    if (isContactSeat) {
      const r = await reportContactUploadFailure(svc, { brokerageId: ctx.brokerageId as string, contactId: contactId || null, fileName: file.name, stage, raw })
      return { success: false, saved: false, error: r.message, reference: r.reference }
    }
    const { presentTenantError } = await import("@/lib/errors")
    const m = presentTenantError({ what: "The document didn't upload because of a problem on our side", raw, work: { state: "not_saved" }, context: `document_upload_${stage}` })
    return { success: false, saved: false, error: m.sentence, reference: m.referenceId }
  }

  const filePath = transactionId
    ? `transactions/${transactionId}/${Date.now()}_${file.name}`
    : `contacts/${contactId}/${Date.now()}_${file.name}`

  // Decode base64 and upload to storage
  const fileBuffer = Buffer.from(file.base64, "base64")

  // THE SIZE GATE, which this action — the universal document lane every portal
  // and contact upload rides — did not have. Unbounded here is not "no limit":
  // the base64 payload rides a Server Action body behind Vercel's 4.5 MB
  // function cap, so the real ceiling is ~3.4 MB of file. Worse, the failure
  // path below FALLS BACK to writing a truncated base64 data: URL into the row,
  // so an oversized upload would not have failed loudly — it would have written
  // a document record pointing at 100 characters of the file.
  const { checkUpload } = await import("@/lib/storage/file-limits")
  const sizeGate = checkUpload({
    bucket: "client-documents",
    transport: "server_action_base64",
    bytes: fileBuffer.length,
    contentType: file.type,
  })
  if (!sizeGate.ok) {
    if (isContactSeat) return contactRefusal(sizeGate.refusedBy, `${Math.max(0.1, Math.floor((sizeGate.ceilingBytes / 1_048_576) * 10) / 10)} MB`)
    return { success: false, saved: false, error: sizeGate.reason }
  }

  let publicUrl: string
  // Non-null once the bytes are really in the bucket — the compensating handle
  // for the failure paths BELOW this point, which used to leave the file behind.
  let storedObjectPath: string | null = null

  // Store and sign as ONE step. client-documents is a PRIVATE bucket (m278), so
  // a public URL 403s; and when the signing failed the previous shape carried on
  // with an empty URL, writing a client_documents row pointing nowhere while the
  // uploaded file stayed in the bucket forever. putAndSign undoes the upload
  // instead, which leaves us in exactly the same state as an upload that never
  // happened — so BOTH failure stages take the existing database fallback.
  const { putAndSign, removeOrRecordOrphan } = await import("@/lib/storage/put-and-sign")
  const stored = await putAndSign(supabase, {
    bucket:      "client-documents",
    path:        filePath,
    body:        fileBuffer,
    contentType: file.type,
    brokerageId: ctx.brokerageId,
    reason:      "client_document_upload",
  })

  if (!stored.ok) {
    // 🐛 THE FALLBACK HERE FABRICATED A DOCUMENT THAT DOES NOT EXIST.
    //
    // It wrote `data:<type>;base64,<first 100 chars>...` into document_url and
    // carried on to insert the client_documents row — so a storage failure
    // rendered, to the client and to the agent, as a successfully uploaded
    // document. Opening it yields a hundred characters of base64 and an ellipsis.
    // Its own comment ("recommend setting up storage bucket properly") says it was
    // a development stopgap; it reached production and stayed.
    //
    // It cannot be salvaged by widening the truncation either — client-documents
    // is PRIVATE (m278), the bytes are gone by this point because putAndSign
    // already undid the upload, and a base64 blob in a text column is not a
    // document. §4: fail closed. A storage failure must not render as a stored file.
    //
    // This mirrors the row-refused path forty lines below, which already throws
    // after compensating — same contract, same shape, for the same reason: the
    // bytes are not there, so no row may claim they are.
    //
    // The size half of this defect was closed upstream by the upload ceiling
    // (lib/storage/file-limits.ts), but the ceiling only stops files that are too
    // BIG. This branch still fires on a missing bucket, an RLS refusal, or a
    // network fault, so gating the size did not make it unreachable.
    console.error(`[v0] Storage ${stored.stage} error:`, stored.error)
    // WAVE 152 (152J): returned, not thrown — a throw reached the client as `Upload failed: <provider text>` (or Next's
    // generic server-action failure) and told nobody on the account. The bytes are gone (putAndSign undid them), so
    // "nothing was saved" is TRUE.
    return systemFailure("storage", `Failed to store document: ${stored.error ?? stored.stage}`)
  } else {
    publicUrl = stored.ref
    storedObjectPath = stored.path
  }

  // Create document record - supports both contact_id (clients) and user_id (agents)
  const { data: document, error: docError } = await supabase
    .from("client_documents")
    .insert({
      brokerage_id: ctx.brokerageId,
      contact_id: contactId || null,
      transaction_id: transactionId || null,
      document_name: file.name,
      document_url: publicUrl,
      document_type: "other",
      doc_category: "other",
      uploaded_by: userId || null,
    })
    .select()
    .single()

  if (docError) {
    console.error("Document record error:", docError)
    // The bytes landed but the row that would have referenced them was refused.
    // Service client: the worklist fallback is service-role only.
    if (storedObjectPath) {
      await removeOrRecordOrphan(svc, {
        bucket:      "client-documents",
        objectPath:  storedObjectPath,
        reason:      "client_document_row_refused",
        detail:      docError.message,
        brokerageId: ctx.brokerageId,
      })
    }
    // WAVE 152 (152J): returned, not thrown (see the storage branch). The stored bytes were removed (or recorded as an
    // orphan for the worklist) just above, so no document exists — "nothing was saved" is TRUE.
    return systemFailure("record", `client_documents insert refused: ${docError.message}`)
  }

  // Log activity — POST-AUTHORIZATION AUDIT WRITE, service client on purpose
  // (m483): the auth gate + brokerage checks at the top of this action are the
  // authorization, and the caller can be a portal CONSUMER session whose seat
  // the tightened activities policies refuse. The document write above keeps
  // the caller's own client; only this audit row rides service. The old shape
  // stuffed a brokerages.id into agent_id (FK → agents.id) — refused 23503,
  // swallowed by `.then(() => {}, () => {})`.
  {
    const { error: activityError } = await svc.from("activities").insert({
      brokerage_id: document.brokerage_id ?? ctx.brokerageId,
      contact_id: contactId || null,
      transaction_id: transactionId || null,
      activity_type: "document_action",
      title: `Document uploaded: ${file.name}`,
      description: `Uploaded via portal: ${file.name}`,
      notes: JSON.stringify({ action: "uploaded", document_source: "client_documents", performed_by_type: "client" }),
      status: "completed",
      entity_type: "contact",
    })
    if (activityError) {
      console.error(`[documents] document_action (uploaded) NOT logged for ${document.id}:`, activityError.message)
    }
  }

  // DOCUMENT_RECEIVED — a live notification_rules trigger_event with no emitter:
  // this is the universal document lane every portal + contact upload rides, and
  // nothing on it ever told the reactor a document came in. Tenant/contact/
  // transaction from the row just inserted; void/catch so a fan-out hiccup never
  // fails the upload the caller is waiting on.
  void emitKernelEvent({
    event:         KernelEvent.DOCUMENT_RECEIVED,
    brokerageId:   document.brokerage_id ?? ctx.brokerageId,
    entityType:    "document",
    entityId:      document.id,
    contactId:     contactId || undefined,
    transactionId: transactionId || undefined,
    actorUserId:   userId ?? undefined,
    metadata:      { document_name: file.name, document_type: file.type },
  }).catch((err) => console.error(`[uploadDocument] DOCUMENT_RECEIVED emit failed for ${document.id}:`, err))

  // Queue for AI processing (async)
  processDocumentWithAI(document.id, publicUrl, file.type).catch(console.error)

  return { success: true, document }
}

// ============================================
// AI DOCUMENT PROCESSING
// ============================================

/**
 * `fileType` — THE UPLOAD'S MIME TYPE — WAS ACCEPTED HERE AND READ BY NOTHING until
 * 2026-08-24, and the two model calls below both attached the file as
 * `{ type: "image", image: fileUrl }`. A PURCHASE AGREEMENT IS A PDF. Handing a PDF
 * URL to a provider under an `image` content part does not read the PDF; the model
 * answers from the prompt alone, and its answer was then stored as this document's
 * classification AND fed to the signature-completeness compliance scan, which writes
 * a `compliance_checks` row and an activity entry an agent is meant to act on.
 * A confident verdict about a document nothing read is exactly the "nobody checked"
 * rendering as "checked and fine" that CLAUDE.md §4 forbids.
 *
 * The part shape now follows the mime type, and a type neither branch can read is
 * REFUSED BEFORE the paid call rather than after it — `ai_tool_usage` is the cost
 * ledger (§5), and a call that could not have worked is a wrong invoice as well as a
 * wrong answer.
 *
 * ── NOT EXPORTED (CLAUDE.md §4, 2026-09-01) ─────────────────────────────────
 * This file is `"use server"`, so an export here is a PUBLIC HTTP ENDPOINT, and
 * this one was never meant to be a door: its ONE call site is the fire-and-forget
 * hand-off at :410 in THIS file, immediately after the upload that produced the
 * URL. As an export it took a caller-supplied `fileUrl` and handed it to three
 * PAID model calls billed to `spendActor.brokerageId` — which is two separate
 * problems at once:
 *   · §5, the invoice. `ai_tool_usage` is the cost ledger; an arbitrary caller
 *     could spend a tenant's AI budget on documents that tenant never uploaded,
 *     and a wrong number there is a wrong invoice.
 *   · SSRF. A URL the caller controls, fetched (by us or by the provider on our
 *     behalf) from the server side, with no origin check.
 * Lowered to module-private; the in-file caller is unchanged.
 */
async function processDocumentWithAI(documentId: string, fileUrl: string, fileType: string) {
  // Tenant for the AI cost ledger — SESSION (§4). Three model calls below.
  const spendActor = await getAgentContext()
  const supabase = await createClient()
  const startTime = Date.now()

  const mime = (fileType ?? "").toLowerCase().split(";")[0].trim()
  const isImage = mime.startsWith("image/")
  const isPdf = mime === "application/pdf"
  if (!isImage && !isPdf) {
    console.warn(
      `[documents] Skipping AI processing for document ${documentId}: ` +
      `mime "${mime || "unknown"}" is neither an image nor a PDF, so no model can read it.`,
    )
    return { success: false, error: `Unsupported document type for AI reading: ${mime || "unknown"}` }
  }

  /** The file as a content part the provider will actually OPEN. */
  const documentPart = isImage
    ? { type: "image" as const, image: fileUrl }
    : { type: "file" as const, data: fileUrl, mediaType: "application/pdf" }

  try {
    // Get document to get brokerage_id
    const { data: docRecord } = await supabase
      .from("client_documents")
      .select("id, brokerage_id, contact_id, transaction_id, listing_id")
      .eq("id", documentId)
      .maybeSingle()

    // Step 1: Extract text and classify document
    const classificationResult = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o",
      messages: [
        {
          role: "user",
          content: ([
            {
              type: "text",
              text: `Analyze this real estate document. Return JSON with:
{
  "document_type": "purchase_agreement|addendum|inspection_report|appraisal|proof_of_funds|closing_disclosure|title_report|disclosure_form|bank_statement|drivers_license|other",
  "confidence": 0.0-1.0,
  "extracted_text_summary": "brief summary of key content",
  "key_fields": {
    // document-specific fields like property_address, purchase_price, dates, names, etc.
  }
}`,
            },
            documentPart,
          ] as any),
        },
      ],
    })

    let classification
    try {
      classification = JSON.parse(classificationResult.text)
    } catch {
      classification = {
        document_type: "other",
        confidence: 0.5,
        extracted_text_summary: classificationResult.text,
        key_fields: {},
      }
    }

    // Step 2: Generate plain English explanation
    const explanationResult = await generateText({
      brokerageId: spendActor.brokerageId,
      userId: spendActor.userId || null,
      model: "openai/gpt-4o-mini",
      prompt: `You are a helpful real estate assistant explaining documents to first-time homebuyers.

Document type: ${classification.document_type}
Key fields: ${JSON.stringify(classification.key_fields)}
Summary: ${classification.extracted_text_summary}

Write a friendly, plain-English explanation (2-3 paragraphs) that:
1. Explains what this document is and why they have it
2. Highlights the most important numbers or dates they should pay attention to
3. Explains what happens next

Use simple language, avoid jargon, and be reassuring.`,
    })

    // Step 3: Validate document
    const validation = await validateDocumentFields(classification.key_fields, classification.document_type)

    // Step 4: Build extracted_fields with internal keys for plain_english, validation, risk
    const extractedFieldsWithMeta = {
      ...classification.key_fields,
      _plain_english: explanationResult.text,
      _validation_issues: validation.issues,
      _risk_flags: validation.risks,
    }

    // Step 5: Insert into document_extraction_log (correct table per schema)
    // Note: We don't have transaction_doc_id for client_documents, so we skip if no transaction context
    // For transaction documents this would work properly

    // Step 6: Update client_documents record
    await bestEffort(supabase
      .from("client_documents")
      .update({
        doc_category: classification.document_type,
        document_type: classification.document_type,
      })
      .eq("id", documentId), "classification annotation on the uploaded document; the classification is returned to the caller")

    // Step 7: For contract document types — run state-specific signature compliance scan
    // Plan FIX 0B/J10: when any contract is uploaded, scan for signature/initial completeness per state requirements
    const CONTRACT_TYPES = ["purchase_agreement", "listing_agreement", "addendum", "disclosure_form"]
    let signatureScan: any = null
    if (CONTRACT_TYPES.includes(classification.document_type)) {
      try {
        // WAVE 157 (157R.1, ruling D03): the PROPERTY's state decides which state's signature rules apply to a contract — the
        // deal's property_state, else the listing's state (both tenant-pinned), else the brokerage's ONE canonical state
        // (labelled by the flag). This used to read brokerages.state alone, so an out-of-state deal was scanned against the
        // office's state. The variable keeps its name for the rows below; it now holds the DOCUMENT's jurisdiction.
        let brokerageState: string | null = null
        if (docRecord?.brokerage_id) {
          let propertyState: unknown = null
          if (docRecord.transaction_id) {
            const { data: tx, error: txErr } = await supabase.from("transactions").select("property_state").eq("id", docRecord.transaction_id).eq("brokerage_id", docRecord.brokerage_id).maybeSingle()
            if (txErr) console.error(`[documents] the deal's property state could not be read: ${txErr.message}`)
            propertyState = (tx as { property_state?: unknown } | null)?.property_state ?? null
          }
          if (!propertyState && docRecord.listing_id) {
            const { data: li, error: liErr } = await supabase.from("listings").select("state").eq("id", docRecord.listing_id).eq("brokerage_id", docRecord.brokerage_id).maybeSingle()
            if (liErr) console.error(`[documents] the listing's state could not be read: ${liErr.message}`)
            propertyState = (li as { state?: unknown } | null)?.state ?? null
          }
          const { readCanonicalBrokerageState, resolveTransactionJurisdiction } = await import("@/lib/brokerage/get-brokerage-settings")
          const j = resolveTransactionJurisdiction({ propertyState, brokerage: await readCanonicalBrokerageState(docRecord.brokerage_id, { client: supabase }) })
          if (j.flag) console.warn(`[documents] ${documentId}: ${j.flag}`)
          brokerageState = j.state
        }

        // Pull state requirements
        const { data: stateReqs } = brokerageState
          ? await supabase
              .from("state_compliance_requirements")
              .select("requirement_name, description, document_type")
              .eq("state", brokerageState)
              .eq("document_type", classification.document_type)
          : { data: null }

        const reqList = stateReqs?.length
          ? stateReqs.map((r: any) => `- ${r.requirement_name}: ${r.description}`).join("\n")
          : "Standard state requirements apply."

        const scanResult = await generateText({
          brokerageId: spendActor.brokerageId,
          userId: spendActor.userId || null,
          model: "openai/gpt-4o",
          messages: [
            {
              role: "user",
              content: ([
                {
                  type: "text",
                  text: `You are a real estate compliance reviewer. Examine this ${classification.document_type} for ${brokerageState ?? "the applicable state"} and return ONLY valid JSON — no markdown.

Check:
1. Are all required signature blocks signed?
2. Are all required initials initialed?
3. Does it meet these state-specific requirements?
${reqList}

Return this exact structure:
{
  "signatureCompleteness": {
    "allRequiredSignaturesPresent": boolean,
    "allRequiredInitialsPresent": boolean,
    "missingSignatures": [{ "page": number|null, "location": string, "signer_role": "buyer|seller|agent|broker|witness|notary", "severity": "critical|warning|info" }],
    "missingInitials": [{ "page": number|null, "location": string, "signer_role": string }]
  },
  "stateComplianceIssues": [{ "requirement": string, "status": "pass|fail|unclear", "note": string }],
  "overallStatus": "pass|warnings|blocking_issues"
}

Set overallStatus to "blocking_issues" only if missing signatures would invalidate the contract.`,
                },
                documentPart,
              ] as any),
            },
          ],
        })

        let scan: any = null
        try {
          const cleaned = scanResult.text.trim().replace(/^```json\s*/i, "").replace(/```$/i, "").trim()
          scan = JSON.parse(cleaned)
        } catch (parseErr) {
          console.error("[v0] Failed to parse signature scan JSON:", parseErr)
          scan = {
            signatureCompleteness: {
              allRequiredSignaturesPresent: false,
              allRequiredInitialsPresent: false,
              missingSignatures: [],
              missingInitials: [],
            },
            stateComplianceIssues: [],
            overallStatus: "warnings",
          }
        }
        signatureScan = scan

        // Persist scan as a row in compliance_checks (table created by migration 565)
        // Schema: id, contract_review_id (nullable), check_type, status, findings JSONB
        await bestEffort(supabase
          .from("compliance_checks")
          .insert({
            check_type: "signature_completeness",
            status: scan.overallStatus,
            // The TENANT goes on the COLUMN, not only inside the findings jsonb.
            // Until 2026-08-27 this insert wrote brokerage_id only inside
            // `findings`, so the column was NULL on every row — and the
            // compliance-officer brief (lib/intelligence/user-type-briefs/
            // tc-compliance-lender-vendor.ts) filters
            // `.or(brokerage_id.eq.<tenant>, brokerage_id.is.null)`, which made
            // EVERY tenant's scans count into every brokerage's brief. The
            // findings copy stays as payload provenance; the column is the
            // filterable fact.
            brokerage_id: docRecord?.brokerage_id ?? null,
            findings: {
              ...scan,
              document_id: documentId,
              brokerage_id: docRecord?.brokerage_id ?? null,
              state: brokerageState,
              source: "client_document_upload",
            } as any,
          }), "persisted copy of a signature scan whose result is returned to the caller in the same response")

        // Activity log entry — surfaces issues to agent. POST-AUTHORIZATION
        // AUDIT WRITE, service client on purpose (m483): this function runs in
        // the uploading caller's request context, and uploadDocument is
        // portal-reachable, so `supabase` here can be a CONSUMER seat the
        // tightened activities policies refuse. The old shape also stuffed a
        // brokerages.id into agent_id (FK → agents.id) — refused 23503,
        // swallowed by `.then(() => {}, () => {})`. brokerage_id is NOT NULL
        // on activities: no tenant on the document, no row, said out loud.
        const issueCount =
          scan.signatureCompleteness.missingSignatures.length +
          scan.signatureCompleteness.missingInitials.length +
          scan.stateComplianceIssues.filter((i: any) => i.status === "fail").length
        if (!docRecord?.brokerage_id) {
          console.error(
            `[documents] compliance_scan activity NOT logged for document ${documentId}: the document carries no brokerage_id, and activities.brokerage_id is NOT NULL`,
          )
        } else {
          const { error: scanActivityError } = await createServiceClient()
            .from("activities")
            .insert({
              brokerage_id: docRecord.brokerage_id,
              contact_id: docRecord?.contact_id ?? null,
              activity_type: "compliance_scan",
              title:
                scan.overallStatus === "pass"
                  ? `Compliance scan passed: ${classification.document_type}`
                  : `Compliance scan found ${issueCount} issue(s): ${classification.document_type}`,
              description: `State-specific signature/initial scan ran on uploaded document.`,
              notes: JSON.stringify({ scan_status: scan.overallStatus, issue_count: issueCount }),
              status: scan.overallStatus === "pass" ? "completed" : "needs_review",
              entity_type: "document",
            })
          if (scanActivityError) {
            console.error(`[documents] compliance_scan activity NOT logged for document ${documentId}:`, scanActivityError.message)
          }
        }
      } catch (scanErr) {
        console.error("[v0] Signature compliance scan error:", scanErr)
      }
    }

    // Step 8: For purchase agreements — extract terms and PROPOSE them on the deal (a deal-desk seat accepts each; wave 156)
    if (classification.document_type === "purchase_agreement" && classification.key_fields) {
      try {
        // Find an open transaction for this contact (most recent)
        if (docRecord?.contact_id) {
          const { data: tx } = await supabase
            .from("transactions")
            .select("id, status")
            .eq("contact_id", docRecord.contact_id)
            // Canonical open-deal set. This read ["under_contract", "active"],
            // which is exactly the gap lib/transactions/transaction-status.ts
            // documents: it misses `pending` and `clear_to_close`, so a contract
            // whose contingencies had cleared found NO open transaction and the
            // document was filed against nothing.
            .in("status", [...TRANSACTION_STATUSES_OPEN])
            .order("created_at", { ascending: false })
            .limit(1)
            .maybeSingle()

          if (tx?.id) {
            const { applyContractExtraction } = await import("./ai-contract-review")
            const k = classification.key_fields
            await applyContractExtraction({
              transactionId: tx.id, documentId, // wave 156 (156E): a PROPOSAL on the deal, sourced to this upload — never a write of the terms
              agentId: docRecord.brokerage_id ?? "",
              extracted: {
                purchasePrice: typeof k.purchase_price === "number" ? k.purchase_price : null,
                earnestMoneyAmount: typeof k.earnest_money === "number" ? k.earnest_money : null,
                inspectionDeadline: k.inspection_deadline ?? null,
                appraisalDeadline: k.appraisal_deadline ?? null,
                financingDeadline: k.financing_deadline ?? null,
                closingDate: k.closing_date ?? null,
                buyerName: k.buyer_name ?? null,
                sellerName: k.seller_name ?? null,
                propertyAddress: k.property_address ?? null,
              },
            })
          }
        }
      } catch (applyErr) {
        console.error("[v0] applyContractExtraction error:", applyErr)
      }
    }

    // Step 9: Trigger compliance-pass workflow chains when scan PASSES on
    // a contract document. Each chain self-decides whether to act on its
    // trigger event (e.g. listing-agreement → auto-create listing,
    // executed purchase-agreement → auto-create transaction).
    if (signatureScan?.overallStatus === "pass" && docRecord?.brokerage_id) {
      try {
        const { triggerChainsForEvent } = await import("./workflow-orchestrator")

        const baseExtracted = {
          propertyAddress: classification.key_fields?.property_address ?? null,
          listPrice: classification.key_fields?.list_price ?? classification.key_fields?.listing_price ?? null,
          listDate: classification.key_fields?.list_date ?? null,
          expirationDate: classification.key_fields?.expiration_date ?? null,
          commissionRate: classification.key_fields?.commission_rate ?? null,
          purchasePrice: classification.key_fields?.purchase_price ?? null,
          earnestMoneyAmount: classification.key_fields?.earnest_money ?? null,
          inspectionDeadline: classification.key_fields?.inspection_deadline ?? null,
          appraisalDeadline: classification.key_fields?.appraisal_deadline ?? null,
          financingDeadline: classification.key_fields?.financing_deadline ?? null,
          closingDate: classification.key_fields?.closing_date ?? null,
          contractDate: classification.key_fields?.contract_date ?? null,
          buyerName: classification.key_fields?.buyer_name ?? null,
          sellerName: classification.key_fields?.seller_name ?? null,
          city: classification.key_fields?.city ?? null,
          state: classification.key_fields?.state ?? null,
          zipCode: classification.key_fields?.zip_code ?? null,
        }

        // CONSOLIDATED AWAY — the listing-agreement gate that used to live here.
        //
        // It was UNREACHABLE. This function's own classifier prompt offers a fixed enum:
        // purchase_agreement|addendum|inspection_report|appraisal|proof_of_funds|
        // closing_disclosure|title_report|disclosure_form|bank_statement|drivers_license|other
        // — `listing_agreement` is not in it, so `document_type === "listing_agreement"`
        // could never be true here and the gate never ran from this path.
        //
        // It was also on the WRONG path even if it had: this function writes
        // client_documents, and auditListingDocuments reads `documents`. A gate that fired
        // here would have judged "are all required listing documents present?" against a
        // table the audit does not consult.
        //
        // Named survivor: lib/documents/listing-agreement-gate.ts:runListingAgreementGate,
        // called unconditionally from lib/documents/scan-uploaded-document.ts (whose
        // classifier DOES offer listing_agreement, generated from the canonical taxonomy in
        // lib/compliance/document-classifications.ts). It keys the emitted
        // compliance.listing_agreement_passed on the document id so a re-scan reuses the run,
        // and shares one client-safe execution predicate
        // (lib/compliance/signature-completeness.ts) so "is it signed" has one answer
        // everywhere. Nothing is lost: the survivor enforces the same owner rule — a listing
        // agreement executed by BOTH agent and seller, with every required document present,
        // before a listing is taken on — on the path that can actually reach it.
        //
        // Widening this enum instead would have created a SECOND gate emitting the same
        // event from the wrong table. See MAINTENANCE_DOMAINS.listing_completed_documents.
        if (classification.document_type === "purchase_agreement") {
          // Only auto-create transaction when there is an offer record but
          // no transaction yet; otherwise existing applyContractExtraction
          // path above updates the existing transaction.
          await triggerChainsForEvent({
            eventType: "compliance.executed_offer_passed",
            brokerageId: docRecord.brokerage_id,
            contactId: docRecord.contact_id ?? null,
            metadata: {
              document_id: docRecord.id,
              offer_id: classification.key_fields?.offer_id ?? null,
              extracted: baseExtracted,
              signature_scan: signatureScan,
            },
          })
        }
      } catch (chainErr) {
        console.error("[v0] Compliance-pass chain trigger failed:", chainErr)
      }
    }

    // Log activity — POST-AUTHORIZATION AUDIT WRITE, service client on purpose
    // (m483): same rationale as the compliance_scan row above — this runs in
    // the (possibly consumer) uploader's request context, and the audit row
    // must not depend on that seat. The old shape stuffed a brokerages.id into
    // agent_id (FK → agents.id) — refused 23503, swallowed.
    if (!docRecord?.brokerage_id) {
      console.error(
        `[documents] document_action (ai analysis) NOT logged for document ${documentId}: the document carries no brokerage_id, and activities.brokerage_id is NOT NULL`,
      )
    } else {
      const { error: analysisActivityError } = await createServiceClient().from("activities").insert({
        brokerage_id: docRecord.brokerage_id,
        contact_id: docRecord?.contact_id ?? null,
        activity_type: "document_action",
        title: `Document AI analysis: ${classification.document_type}`,
        description: `AI analysis complete: ${classification.document_type} (${Math.round(classification.confidence * 100)}% confidence)`,
        notes: JSON.stringify({ action: "analyzed", document_source: "client_documents", performed_by_type: "ai" }),
        status: "completed",
        entity_type: "contact",
      })
      if (analysisActivityError) {
        console.error(`[documents] document_action (ai analysis) NOT logged for document ${documentId}:`, analysisActivityError.message)
      }
    }

    return { success: true, classification, explanation: explanationResult.text, signatureScan }
  } catch (error) {
    console.error("AI processing error:", error)
    return { success: false, error }
  }
}

async function validateDocumentFields(
  keyFields: Record<string, any>,
  docType: string
): Promise<{ status: string; issues: any[]; risks: any[] }> {
  const validation = {
    status: "pass",
    issues: [] as any[],
    risks: [] as any[],
  }

  // Document-specific validation
  if (docType === "proof_of_funds") {
    if (keyFields.account_balance && keyFields.account_balance < 10000) {
      validation.risks.push({
        type: "low_balance",
        severity: "warning",
        message: "Account balance appears low. Verify this covers your required down payment and closing costs.",
      })
      validation.status = "warning"
    }
  }

  if (docType === "inspection_report") {
    if (keyFields.major_issues && keyFields.major_issues.length > 0) {
      validation.risks.push({
        type: "inspection_issues",
        severity: "info",
        message: `${keyFields.major_issues.length} issue(s) noted. Review with your agent to discuss repair negotiations.`,
      })
    }
  }

  return validation
}

// ============================================
// DOCUMENT RETRIEVAL
// ============================================

export interface ContactDocumentsResult {
  /** false = the documents were NOT read. `documents` is empty and means nothing. */
  ok: boolean
  error?: string
  documents: any[]
}

/**
 * A contact's uploaded documents (`client_documents`), for the back office.
 *
 * TWO DEFECTS CLOSED HERE (wave 26, lane SEC3):
 *
 * 1. NO ROLE TEST. The gate read the caller's brokerage and the contact's
 *    brokerage and admitted on EQUALITY ALONE. `users.user_type` can hold
 *    `contact`, `vendor` and `lender`, and those rows carry a brokerage_id — so
 *    a vendor seat could pull any client's pre-approval letters, bank
 *    statements and inspection reports out of the whole brokerage. CLAUDE.md §5:
 *    contacts, lenders and vendors see no financials, and see only their own.
 *    The roster is now asked explicitly, before the service client is built.
 *
 *    Deliberately NOT `isContactSelf`: this is the back-office reader, and the
 *    documents it returns are the ones the AGENT filed. The portal's own
 *    document surfaces gate on lib/portal/require-contact-access.ts, which is
 *    where a contact's route to their own record lives.
 *
 * 2. EVERY REFUSAL RENDERED AS "NO DOCUMENTS". All four exits returned a bare
 *    `[]` — unauthenticated, forbidden, a refused ownership read, and a refused
 *    documents read were indistinguishable from a contact who has uploaded
 *    nothing. supabase-js RESOLVES a refused query (§3), so the last two never
 *    even surfaced an error to discard. "Nobody could check" must never render
 *    as "checked, and there is nothing here" (§4). `ok` is now the discriminant
 *    and BOTH reads destructure `error`.
 *
 * NOTE for the reviewer: this export has no caller in the tree (it is in
 * scripts/orphan-export-baseline.json), which is why the return shape could be
 * corrected rather than worked around. It is still a `"use server"` export and
 * therefore a live public HTTP endpoint (§1: unreferenced is not dead), which is
 * exactly why it is gated rather than deleted. Its same-named sibling
 * app/actions/contact-details.ts:getContactDocuments reads a DIFFERENT table
 * (`documents`) and is a different function, not a duplicate of this one.
 */
export async function getContactDocuments(contactId: string): Promise<ContactDocumentsResult> {
  // AUTH GATE — previously returned every document for any caller-supplied
  // contact id with no tenant scope.
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId) {
    return { ok: false, error: "Unauthorized", documents: [] }
  }

  // THE TEST THAT WAS MISSING — asked before the service client exists.
  if (!isCrmContactStaff(ctx.userType)) {
    return { ok: false, error: "Forbidden", documents: [] }
  }

  const svc = createServiceClient()
  const { data: c, error: contactError } = await svc
    .from("contacts").select("brokerage_id").eq("id", contactId).maybeSingle()
  if (contactError) {
    return { ok: false, error: "Access check failed", documents: [] }
  }
  if (!c || !c.brokerage_id) {
    return { ok: false, error: "Contact not found", documents: [] }
  }
  if (c.brokerage_id !== ctx.brokerageId) {
    return { ok: false, error: "Forbidden", documents: [] }
  }

  const supabase = await createClient()
  const { data: documents, error: documentsError } = await supabase
    .from("client_documents")
    .select("*")
    .eq("contact_id", contactId)
    .eq("brokerage_id", ctx.brokerageId)
    .order("created_at", { ascending: false })

  if (documentsError) {
    return { ok: false, error: documentsError.message, documents: [] }
  }

  return { ok: true, documents: documents ?? [] }
}

export async function getDocumentWithAnalysis(documentId: string, contactId?: string) {
  return ledgered("session", { action: "document.analysis.view", subject: { type: "document", id: documentId }, riskClass: "LOW_RISK_WRITE", detail: { contact_id: contactId ?? null } }, async () => {
  const supabase = await createClient()

  // Try client_documents first
  let document = null
  let extractionLog = null
  let docSource = "client_documents"

  const { data: clientDoc } = await supabase
    .from("client_documents")
    .select("*")
    .eq("id", documentId)
    .single()

  if (clientDoc) {
    document = clientDoc
  } else {
    // Try transaction_documents
    const { data: txDoc } = await supabase
      .from("transaction_documents")
      .select("*")
      .eq("id", documentId)
      .single()
    
    if (txDoc) {
      document = txDoc
      docSource = "transaction_documents"

      // For transaction documents, fetch extraction log
      const { data: log } = await supabase
        .from("document_extraction_log")
        .select("*")
        .eq("transaction_doc_id", documentId)
        .order("processed_at", { ascending: false })
        .limit(1)
        .single()
      
      extractionLog = log
    }
  }

  // WAVE 98 — THE PORTAL CLIENT'S OWN DOCUMENT. A portal client's session sees none of its
  // deal documents (transaction_documents RLS admits agents/staff only), so a document the
  // list page showed them (lib/kernel/deal-document-visibility.ts isClientVisibleDealDocument) opened as "not
  // found". With a contactId the read goes through the kernel's deal gate (portalDealClient:
  // requireContactAccess first, then the service client), pinned to that contact's deals +
  // tenant, and returns the row ONLY when the client-visibility rule admits it for this viewer.
  // `notes` (internal) is blanked. A refused gate elevates nothing.
  if (!document && contactId) {
    const { portalDealClient, scopeToDealTenant, clientTransactionFilter } = await import("@/lib/kernel/portal")
    const { isClientVisibleDealDocument } = await import("@/lib/kernel/deal-document-visibility")
    const { client: dealDb, brokerageId: dealTenant } = await portalDealClient(supabase as any, contactId)
    if (dealTenant) {
      const { data: { user: viewer } } = await supabase.auth.getUser()
      const { data: deals, error: dealsErr } = await scopeToDealTenant(
        dealDb.from("transactions").select("id").or(clientTransactionFilter(contactId)), dealTenant)
      const dealIds = ((deals ?? []) as Array<{ id: string }>).map((d) => d.id)
      if (dealsErr) console.error(`[documents] portal deal read refused for ${documentId}: ${dealsErr.message}`)
      if (dealIds.length > 0) {
        const { data: portalDoc, error: portalDocErr } = await dealDb
          .from("transaction_documents")
          .select("*")
          .eq("id", documentId)
          .eq("brokerage_id", dealTenant)
          .in("transaction_id", dealIds)
          .maybeSingle()
        if (portalDocErr) console.error(`[documents] portal document read refused for ${documentId}: ${portalDocErr.message}`)
        if (portalDoc && isClientVisibleDealDocument(portalDoc as any, viewer?.id ?? null)) {
          document = { ...(portalDoc as Record<string, unknown>), notes: null } as any
          docSource = "transaction_documents"
          const { data: log } = await dealDb
            .from("document_extraction_log")
            .select("*")
            .eq("transaction_doc_id", documentId)
            .order("processed_at", { ascending: false })
            .limit(1)
            .maybeSingle()
          extractionLog = log
        }
      }
    }
  }

  if (!document) {
    return { document: null, extractionLog: null, educationalOverlay: null }
  }

  // Get educational overlay from static function (not DB)
  const docType = document.doc_type ?? document.document_type ?? document.doc_category
  const educationalOverlay = await getEducationalOverlay(docType)

  // Log view activity — POST-AUTHORIZATION AUDIT WRITE, service client on
  // purpose (m483): the document itself was just read with the CALLER'S OWN RLS
  // client, so reaching this line proves the caller can see the record — that
  // read is the gate. The audit row must not additionally depend on the
  // caller's seat passing the tightened activities policies (portal consumer
  // sessions do not). The old shape stuffed a brokerages.id into agent_id
  // (FK → agents.id) — refused 23503, swallowed by `.then(() => {}, () => {})`.
  // activities.brokerage_id is NOT NULL: an untenanted document gets no row,
  // said out loud, rather than a guessed tenant.
  if (!document.brokerage_id) {
    console.error(
      `[documents] document_action (viewed) NOT logged for ${documentId}: the document carries no brokerage_id, and activities.brokerage_id is NOT NULL`,
    )
  } else {
    const { error: viewActivityError } = await createServiceClient().from("activities").insert({
      brokerage_id: document.brokerage_id,
      contact_id: document.contact_id ?? null,
      activity_type: "document_action",
      title: "Document viewed",
      description: `Document viewed: ${document.doc_label ?? document.document_name ?? documentId}`,
      notes: JSON.stringify({ action: "viewed", document_source: docSource, performed_by_type: "client" }),
      status: "completed",
      entity_type: "contact",
    })
    if (viewActivityError) {
      console.error(`[documents] document_action (viewed) NOT logged for ${documentId}:`, viewActivityError.message)
    }
  }

  return { document, extractionLog, educationalOverlay }
  })
}

// ============================================
// STATE COMPLIANCE CHECKING
// ============================================

const stateRequirements: Record<string, Record<string, any>> = {
  FL: {
    purchase_agreement: {
      required_disclosures: ["lead_paint", "radon", "property_condition"],
      required_signatures: ["buyer", "seller", "agent"],
      must_contain: ["AS-IS clause or inspection period"],
      time_limits: { inspection_period: 15 },
    },
    disclosure_forms: {
      required: ["Seller Property Disclosure", "HOA Disclosure"],
      timing: "Before contract execution",
    },
  },
  TX: {
    purchase_agreement: {
      required_disclosures: ["lead_paint", "property_condition", "water_district"],
      must_contain: ["Survey requirement", "Title policy commitment"],
      time_limits: { option_period: 10 },
    },
  },
  CA: {
    purchase_agreement: {
      required_disclosures: ["natural_hazard", "lead_paint", "property_condition", "agency"],
      must_contain: ["Transfer Disclosure Statement", "Natural Hazard Disclosure"],
      time_limits: { inspection_period: 17 },
    },
  },
  NY: {
    purchase_agreement: {
      required_disclosures: ["lead_paint", "property_condition"],
      must_contain: ["Attorney approval contingency"],
      time_limits: { attorney_review: 3 },
    },
  },
}

export async function checkStateCompliance(
  documentType: string,
  keyFields: Record<string, any>,
  state: string
): Promise<{ passed: boolean; issues: string[]; warnings: string[]; note?: string }> {
  const supabase = await createClient()

  // First: query state_compliance_requirements from DB
  const { data: dbRequirements } = await supabase
    .from("state_compliance_requirements")
    .select("*")
    .eq("state", state)
    .or(`document_type.eq.${documentType},document_type.is.null`)
    .eq("is_mandatory", true)

  const compliance = {
    passed: true,
    issues: [] as string[],
    warnings: [] as string[],
  }

  // If DB has requirements, use them
  if (dbRequirements && dbRequirements.length > 0) {
    for (const req of dbRequirements) {
      // Check requirement_category against keyFields
      if (req.requirement_category && !keyFields[req.requirement_category]) {
        compliance.issues.push(`Missing required ${state} requirement: ${req.requirement_name}`)
        compliance.passed = false
      }
      // Check timeline_days if applicable
      if (req.timeline_days && keyFields.inspection_period_days) {
        if (keyFields.inspection_period_days < req.timeline_days) {
          compliance.warnings.push(
            `${req.requirement_name}: ${keyFields.inspection_period_days} days is shorter than ${state} standard (${req.timeline_days} days)`
          )
        }
      }
    }
    return compliance
  }

  // Fall back to existing hardcoded logic if no rows found
  const requirements = stateRequirements[state]?.[documentType]

  if (!requirements) {
    return { passed: true, issues: [], warnings: [], note: "No specific state requirements found for this document type" }
  }

  // Check required disclosures
  if (requirements.required_disclosures) {
    for (const disclosure of requirements.required_disclosures) {
      if (!keyFields.disclosures?.includes(disclosure)) {
        compliance.issues.push(`Missing required ${state} disclosure: ${disclosure.replace(/_/g, " ")}`)
        compliance.passed = false
      }
    }
  }

  // Check time limits
  if (requirements.time_limits) {
    for (const [period, days] of Object.entries(requirements.time_limits)) {
      const periodValue = keyFields[period] || keyFields[`${period}_days`]
      if (periodValue && typeof periodValue === "number" && periodValue < (days as number)) {
        compliance.warnings.push(
          `${period.replace(/_/g, " ")} (${periodValue} days) is shorter than typical ${state} standard (${days} days)`
        )
      }
    }
  }

  // Check must-contain clauses
  if (requirements.must_contain) {
    for (const clause of requirements.must_contain) {
      if (!keyFields.clauses_present?.some((c: string) => c.toLowerCase().includes(clause.toLowerCase()))) {
        compliance.warnings.push(`Document should contain: ${clause}`)
      }
    }
  }

  return compliance
}

// ============================================
// DOCUMENT EDUCATIONAL OVERLAYS (STATIC)
// ============================================

export async function getEducationalOverlay(documentType: string) {
  const overlays: Record<string, any> = {
    purchase_agreement: {
      common_questions: [
        {
          question: "What is earnest money?",
          answer:
            "Earnest money is a deposit that shows you're serious about buying. It's typically 1-3% of the purchase price and goes toward your down payment at closing. If you back out without a valid reason in the contract, you may lose it.",
        },
        {
          question: "What are contingencies?",
          answer:
            "Contingencies are conditions that must be met for the sale to go through. Common ones include inspection, appraisal, and financing contingencies. They protect you by letting you walk away if something goes wrong.",
        },
        {
          question: "What happens during the inspection period?",
          answer:
            "This is your time to have the home professionally inspected. If major issues are found, you can negotiate repairs, a price reduction, or walk away entirely.",
        },
      ],
      red_flags_to_watch: [
        "No inspection contingency (you waive your right to inspect)",
        "Very short inspection period (less than 7 days)",
        "As-Is sale with no recourse",
        "Non-refundable earnest money",
        "Seller rent-back without clear terms",
      ],
      pro_tips: [
        "Read the entire contract, not just the first page",
        "Pay attention to all dates and deadlines",
        "Make sure all verbal promises are in writing",
        "Don't sign anything you don't understand - ask questions!",
        "Keep copies of everything",
      ],
    },
    inspection_report: {
      common_questions: [
        {
          question: "What's the difference between major and minor issues?",
          answer:
            "Major issues affect safety or the home's structure (roof, foundation, electrical, plumbing). Minor issues are cosmetic or easy fixes. Focus your negotiations on major issues.",
        },
        {
          question: "Should I walk away if there are issues?",
          answer:
            "Not necessarily! Most homes have some issues. The question is: are they fixable and worth negotiating? Your agent can help you decide.",
        },
      ],
      red_flags_to_watch: [
        "Foundation cracks or structural damage",
        "Evidence of water damage or mold",
        "Outdated electrical (knob and tube, aluminum wiring)",
        "Roof damage or age over 20 years",
        "HVAC system at end of life",
      ],
      pro_tips: [
        "Attend the inspection in person if possible",
        "Ask the inspector to explain anything you don't understand",
        "Focus negotiations on safety and structural issues",
        "Get contractor quotes for major repairs before negotiating",
      ],
    },
    closing_disclosure: {
      common_questions: [
        {
          question: "What should I compare on the Closing Disclosure?",
          answer:
            "Compare it to your Loan Estimate. Look for changes in interest rate, loan amount, and closing costs. Significant changes must be explained by your lender.",
        },
        {
          question: "What are the different types of closing costs?",
          answer:
            "Closing costs include lender fees, title insurance, escrow fees, prepaid items (taxes, insurance), and recording fees. Some are negotiable, others are fixed.",
        },
      ],
      red_flags_to_watch: [
        "Interest rate different from Loan Estimate",
        "Unexplained fees or charges",
        "Cash to close significantly higher than expected",
        "Missing seller credits or concessions",
      ],
      pro_tips: [
        "Review this document at least 3 days before closing",
        "Compare line-by-line with your Loan Estimate",
        "Ask your lender to explain any differences",
        "Bring questions to your closing appointment",
      ],
    },
    appraisal: {
      common_questions: [
        {
          question: "What if the appraisal comes in low?",
          answer:
            "If the appraisal is lower than your offer, you have options: negotiate a lower price, pay the difference in cash, dispute the appraisal, or walk away using your appraisal contingency.",
        },
      ],
      red_flags_to_watch: [
        "Appraisal significantly below purchase price",
        "Comparables from different neighborhoods",
        "Missing important home features or upgrades",
      ],
      pro_tips: [
        "Provide the appraiser with a list of recent upgrades",
        "Share recent comparable sales your agent found",
        "Review the appraisal report carefully for errors",
      ],
    },
  }

  return overlays[documentType] || null
}

// ============================================
// DOCUMENT FOLDERS
// ============================================

export async function getDocumentFolders(contactId: string) {
  const supabase = await createClient()

  const { data: documents } = await supabase
    .from("client_documents")
    .select("doc_category, document_type")
    .eq("contact_id", contactId)

  // Group by category
  const folders: Record<string, number> = {
    all: documents?.length || 0,
    contracts: 0,
    disclosures: 0,
    financial: 0,
    inspections: 0,
    other: 0,
  }

  documents?.forEach((doc) => {
    const type = doc.document_type || doc.doc_category || "other"
    if (type.includes("agreement") || type.includes("contract") || type.includes("addendum")) {
      folders.contracts++
    } else if (type.includes("disclosure")) {
      folders.disclosures++
    } else if (type.includes("proof_of_funds") || type.includes("bank") || type.includes("appraisal")) {
      folders.financial++
    } else if (type.includes("inspection")) {
      folders.inspections++
    } else {
      folders.other++
    }
  })

  return Object.entries(folders).map(([name, count]) => ({
    name: name.charAt(0).toUpperCase() + name.slice(1),
    path: name,
    document_count: count,
  }))
}

export async function askDocumentQuestion(documentId: string, question: string) {
  // Tenant for the AI cost ledger — SESSION (§4).
  const spendActor = await getAgentContext()
  return ledgered(spendActor, { action: "document.question.ask", subject: { type: "document", id: documentId }, riskClass: "LOW_RISK_WRITE" }, async () => {
  // Get document
  const { document, extractionLog } = await getDocumentWithAnalysis(documentId)

  if (!document) throw new Error("Document not found")

  const analysis = extractionLog

  // Generate answer using AI
  const result = await generateText({
    brokerageId: spendActor.brokerageId,
    userId: spendActor.userId || null,
    model: "openai/gpt-4o-mini",
    prompt: `You are a helpful real estate assistant. A client is asking about their ${document.doc_type ?? document.document_type ?? "document"}.

Document summary: ${analysis?.raw_text || "No summary available"}
Key fields: ${JSON.stringify(analysis?.extracted_fields || document.extracted_data || {})}

Client question: ${question}

Provide a clear, helpful answer in plain English. If you're not sure about something specific to their document, say so and suggest they ask their agent.`,
  })

  // Log activity.
  //
  // `activities` is covered by `activities_set_brokerage` (BEFORE INSERT), which
  // is why every census treated this table as netted — but the net has no
  // `document` branch. `entity_type: "document"` matched nothing, and this row
  // carries no contact/listing/transaction/agent anchor either, so
  // `brokerage_id` stayed NULL. It is NOT NULL in the schema, so this was never a
  // hidden row: the insert was **refused, 23502**, on every client question ever
  // asked — and the `.then(() => {}, () => {})` above swallowed both the refusal
  // AND its error, so the action returned an answer either way.
  //
  // TENANT: the document's own brokerage. `getDocumentWithAnalysis` already
  // `select("*")`s the row from `client_documents` or `transaction_documents`, so
  // this is the record the activity is filed against and it costs no extra read.
  // `brokerage_id` is NULLABLE on both tables, so an untenanted document is a
  // real outcome — say so and write nothing rather than guess the asker's
  // brokerage onto someone else's document.
  const documentBrokerageId = (document as { brokerage_id?: string | null }).brokerage_id ?? null
  if (!documentBrokerageId) {
    console.error(
      `[documents] document_action NOT logged for document ${documentId}: the document carries no brokerage_id, and activities.brokerage_id is NOT NULL`,
    )
  } else {
    // POST-AUTHORIZATION AUDIT WRITE, service client on purpose (m483): the
    // document was fetched above with the CALLER'S OWN RLS client
    // (getDocumentWithAnalysis) — that read is the gate; a caller who cannot
    // see the document never reaches this line. The audit row itself must not
    // depend on the caller's seat: portal consumer sessions fail the tightened
    // activities policies, and this row is the record that the question was
    // asked. contact_id is stamped where the flow knows it (client_documents
    // rows carry it; transaction_documents rows do not).
    const { error: activityError } = await createServiceClient().from("activities").insert({
      brokerage_id: documentBrokerageId,
      contact_id: (document as { contact_id?: string | null }).contact_id ?? null,
      activity_type: "document_action",
      entity_type: "document",
      entity_id: documentId,
      metadata: { action: "question_asked", performed_by_type: "client", notes: `Asked question: ${question.substring(0, 100)}` },
    })
    // Destructured: supabase-js RESOLVES a refused insert, and the previous
    // fire-and-forget handler discarded the rejection as well as the resolution.
    if (activityError) {
      console.error(`[documents] document_action NOT logged for document ${documentId}:`, activityError.message)
    }
  }

  return { answer: result.text }
  })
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
