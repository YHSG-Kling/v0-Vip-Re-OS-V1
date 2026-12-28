import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { checkUpload } from "@/lib/storage/file-limits"
import { CRM_CONTACT_STAFF_USER_TYPES } from "@/lib/auth/crm-contact-staff"

/**
 * POST /api/offers/[offerId]/upload-document
 *
 * Attach a document (PAL, signed contract, counter PDF, seller signed PDF,
 * disclosure, addendum, EM receipt, etc.) to an existing offer. The
 * universal scanner classifies + summarizes + extracts fields and the
 * auto-populate hook upserts participants (lender / title) + EM due date
 * when applicable.
 *
 * Accepts multipart/form-data with:
 *   file       — the document (PDF / image)
 *   docType    — optional hint ('counter_offer', 'pre_approval_letter', etc.)
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ offerId: string }> }) {
  const { offerId } = await params

  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const supabase = createServiceClient()

  // Verify offer belongs to actor's brokerage + the agent owns it (or is broker)
  // Both reads destructure `error` (CLAUDE.md §3): a REFUSED read resolved, and
  // read as "offer not found" / "not authorized" — a database fault rendered as a
  // permissions answer. Fail closed with the real reason (lane 93D2).
  const { data: offer, error: offerErr } = await supabase
    .from("offers")
    .select("id, brokerage_id, contact_id, agent_id")
    .eq("id", offerId)
    .maybeSingle()
  if (offerErr) return NextResponse.json({ error: `Could not read the offer: ${offerErr.message}` }, { status: 500 })
  if (!offer) return NextResponse.json({ error: "Offer not found" }, { status: 404 })

  const { data: actor, error: actorErr } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()
  if (actorErr) return NextResponse.json({ error: `Could not resolve your profile: ${actorErr.message}` }, { status: 500 })
  if (!actor || actor.brokerage_id !== offer.brokerage_id) {
    return NextResponse.json({ error: "Not authorized for this offer" }, { status: 403 })
  }
  // STAFF ONLY, before the body is read: what this door files, the counter-acceptance gate and compliance read. No portal calls it.
  if (!CRM_CONTACT_STAFF_USER_TYPES.has(actor.user_type)) return NextResponse.json({ error: "Only the brokerage's staff can add documents to an offer" }, { status: 403 })

  const formData = await req.formData()
  const file = formData.get("file") as File | null
  const docTypeHint = (formData.get("docType") as string | null) ?? "uploaded_document"
  if (!file) return NextResponse.json({ error: "file is required" }, { status: 400 })
  // A PERSON'S MARK that this uploaded counter is signed by both sides (the counter-acceptance gate reads it), named from
  // the session.
  const executed = formData.get("executedCopy") === "true" && docTypeHint === "counter_offer"

  // THE SIZE GATE, which this route had none of at all — it read the whole body
  // into a Buffer and handed it to Storage. Unbounded is not "no limit": the
  // bytes come through a Vercel Function, capped at 4.5 MB ahead of this
  // handler, so an oversized upload failed at the edge with no message anyone
  // here chose and no record of what happened. Refuse it here, with a reason.
  const gate = checkUpload({
    bucket: "documents",
    transport: "route_handler",
    bytes: file.size,
    contentType: file.type || "application/octet-stream",
  })
  if (!gate.ok) return NextResponse.json({ error: gate.reason }, { status: 413 })

  // THE ONE WRITER (wave 157, lane 157O.1 — lib/documents/deal-document-store.ts storeDealDocument): the same private `documents`
  // bucket, the same server-built path, the ONE link issuer (fail closed: an unsigned object is removed or recorded as an orphan)
  // and the universal uploader. Extracted from this route so the deal page's addendum upload stores a file exactly this way.
  const { storeDealDocument } = await import("@/lib/documents/deal-document-store")
  const stored = await storeDealDocument(supabase as never, {
    brokerageId: offer.brokerage_id, contactId: offer.contact_id ?? null, offerId,
    file: { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) },
    documentType: docTypeHint, uploadedBy: user.id, orphanReason: "offer_document_sign_failed", executedAttested: executed,
  })
  if (!stored.ok) return NextResponse.json({ error: stored.error }, { status: stored.status })
  const r = { documentId: stored.documentId }

  // Returns only what a caller reads (route-response census). `success` is carried by the HTTP
  // status (callers check res.ok); the stored file is reached through document_id (the document
  // row carries its storage path), so `storage_url` had no reader.
  return NextResponse.json({ document_id: r.documentId })
}
