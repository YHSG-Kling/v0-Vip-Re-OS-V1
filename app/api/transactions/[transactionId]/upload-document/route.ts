import { NextRequest, NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { checkUpload } from "@/lib/storage/file-limits"

/**
 * POST /api/transactions/[transactionId]/upload-document — WAVE 157 (lane 157O.1 round 2, owner ruling D01: "the assigned TC may
 * draft, revise, prepare").
 *
 * The deal page's addendum upload, for a deal with or without an offer on file. Before this, the only upload door was the offer's
 * (app/api/offers/[offerId]/upload-document), so a listing-side deal or a deal entered directly could not take a proposed addendum.
 *
 *   · the TENANT and the SEAT come from the session (the users row of the signed-in user) — never the request;
 *   · the size gate (checkUpload, the `documents` bucket over a route handler) runs before the bytes are read;
 *   · the decision — the deal in this tenant, the seat the contract's agent / a tenant admin / the coordinator ASSIGNED to this deal —
 *     and the write are lib/esign/addendum-signature-request.ts uploadAddendumDocumentForDeal, which stores through THE ONE WRITER the
 *     offer route uses (lib/documents/deal-document-store.ts storeDealDocument: the bucket and the path are built there, server-side;
 *     a `path` or `bucket` field in the form is never read).
 *
 * Accepts multipart/form-data: `file` (the unsigned or fully signed addendum) and `docType` ("addendum" | "amendment").
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ transactionId: string }> }) {
  const { transactionId } = await params
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(transactionId)) return NextResponse.json({ error: "Invalid transaction ID" }, { status: 400 })

  const userClient = await createClient()
  const { data: { user } } = await userClient.auth.getUser()
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id, user_type, team_id").eq("id", user.id).maybeSingle()
  if (meErr) return NextResponse.json({ error: "Your profile could not be read right now. Nothing was uploaded." }, { status: 500 })
  if (!me?.brokerage_id) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const formData = await req.formData()
  const file = formData.get("file") as File | null
  const docType = formData.get("docType") === "amendment" ? "amendment" : "addendum"
  if (!file || typeof (file as File).arrayBuffer !== "function") return NextResponse.json({ error: "file is required" }, { status: 400 })

  const gate = checkUpload({ bucket: "documents", transport: "route_handler", bytes: file.size, contentType: file.type || "application/octet-stream" })
  if (!gate.ok) return NextResponse.json({ error: gate.reason }, { status: 413 })

  // WAVE 157 (lane 157N round 3): the closing-gift RECEIPT rides this same door and the same one writer (storeDealDocument);
  // the seat must work this deal (decideDealDesk, inside uploadClosingGiftReceipt). No second uploader.
  if (formData.get("docType") === "closing_gift_receipt") {
    const { uploadClosingGiftReceipt } = await import("@/lib/gifting/closing-gift-handoff")
    const { storeDealDocument } = await import("@/lib/documents/deal-document-store")
    const g = await uploadClosingGiftReceipt(svc as never, { userId: user.id, brokerageId: me.brokerage_id as string, userType: (me.user_type as string | null) ?? null }, {
      transactionId, file: { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) },
    }, storeDealDocument)
    if (!g.ok) return NextResponse.json({ error: g.error }, { status: g.status })
    return NextResponse.json({ document_id: g.documentId })
  }

  const { uploadAddendumDocumentForDeal } = await import("@/lib/esign/addendum-signature-request")
  const r = await uploadAddendumDocumentForDeal(svc as never, { userId: user.id, brokerageId: me.brokerage_id as string, userType: (me.user_type as string | null) ?? null, teamId: (me.team_id as string | null) ?? null }, {
    transactionId, docType, file: { name: file.name, type: file.type, bytes: new Uint8Array(await file.arrayBuffer()) },
  })
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ document_id: r.documentId })
}
