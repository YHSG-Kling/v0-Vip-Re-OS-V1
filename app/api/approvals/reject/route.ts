import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { NextResponse } from "next/server"
import { cascadeReject } from "@/lib/kernel/approval-queue-aggregator"
import { updateEmailCampaign } from "@/app/actions/email-campaigns"

/**
 * Reject endpoint — cascades to the right source table based on the
 * prefixed id. Same routing as /approve; flips approval_status to
 * 'rejected' on the source row (or publish_status='rejected' for blog).
 * For of:-prefixed OFFER items this is the canonical rejectOffer kernel
 * command — the optional `reason` body field is passed through and lands
 * in offers.notes (the kernel's reason column).
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const { id, reason } = body

    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "Missing required field: id" }, { status: 400 })
    }

    const agentScopeId =
      auth.userType === "agent" && auth.agentId ? auth.agentId : null

    // WAVE 159 (lane 159A0b, §7.1 item 7): the SESSION seat rides as `viewer` (the reach rule before the reject or delete).
    const result = await cascadeReject(id, {
      brokerageId: auth.brokerageId,
      agentScopeId,
      reviewerUserId: auth.userId,
      notes: reason,
      viewer: { userId: auth.userId, userType: auth.userType },
      // OC-4 (wave 159 resume): the item state the reviewer saw — the version a compliance officer's decision applies to.
      expectedVersion: typeof body.version === "string" ? body.version : null,
      // A campaign (`em:`) is decided at its own door (lane 159A3's); this session route hands it in — see the approve route.
      campaignDoor: updateEmailCampaign,
    })

    if (!result.success) {
      return NextResponse.json(
        { error: result.error ?? "Failed to reject item" },
        { status: 400 },
      )
    }

    return NextResponse.json({ success: true, type: result.type, target_id: result.targetId })
  } catch (error) {
    console.error("[Approvals Reject] Unexpected error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
