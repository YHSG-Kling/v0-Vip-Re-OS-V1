import { createClient } from "@/lib/supabase/server"
import { requireAuth } from "@/lib/kernel/api-auth"
import { NextResponse } from "next/server"
import { cascadeApprove } from "@/lib/kernel/approval-queue-aggregator"
import { updateEmailCampaign } from "@/app/actions/email-campaigns"

/**
 * Approve endpoint — cascades to the right source table based on the
 * prefixed id from the unified queue (/api/approvals/pending).
 *
 * Prefix → table:
 *   nl:    newsletter_campaigns
 *   em:    email_campaigns
 *   acv:   ad_creative_variations
 *   vsn:   video_snippets
 *   bp:    blog_posts
 *   pc:    podcast_episodes
 *   vp:    ai_video_projects (commissioned video renders)
 *   of:    offers (deal decisions — approve = the canonical acceptOffer from
 *          /offers; the counter lane lives at /api/approvals/counter)
 *   pa:    property_alerts (criteria proposals)
 *   <bare> approval_items (legacy)
 *
 * Authority: agents may approve only their own items (per-table scope key
 * varies — newsletter/email/video-render/offer use agents.id, blog/podcast
 * use users.id and act brokerage-wide; cascade handles each). Brokers /
 * admins may approve any item in their brokerage.
 */
export async function POST(request: Request) {
  const supabase = await createClient()
  const auth = await requireAuth(supabase)
  if (!auth.ok) return auth.response

  try {
    const body = await request.json()
    const { id, notes } = body

    if (!id || typeof id !== "string") {
      return NextResponse.json({ error: "Missing required field: id" }, { status: 400 })
    }

    const agentScopeId =
      auth.userType === "agent" && auth.agentId ? auth.agentId : null

    // WAVE 159 (lane 159A0b, §7.1 item 7): the SESSION seat rides as `viewer` — the cascade reads the item's owner inside the
    // tenant and asks the ONE reach rule before any write (every seat, not only `agent`, was unscoped before).
    const result = await cascadeApprove(id, {
      brokerageId: auth.brokerageId,
      agentScopeId,
      reviewerUserId: auth.userId,
      notes,
      viewer: { userId: auth.userId, userType: auth.userType },
      // OC-4 (wave 159 resume): the item state the reviewer saw — the version a compliance officer's decision applies to.
      expectedVersion: typeof body.version === "string" ? body.version : null,
      // A campaign (`em:`) is decided at its own door, the one lane 159A3 built; this session route hands it in (the queue module
      // is also reached from crons, so it never imports a cookie-session action itself).
      campaignDoor: updateEmailCampaign,
    })

    if (!result.success) {
      return NextResponse.json(
        { error: result.error ?? "Failed to approve item" },
        { status: 400 },
      )
    }

    return NextResponse.json({ success: true, type: result.type, target_id: result.targetId })
  } catch (error) {
    console.error("[Approvals Approve] Unexpected error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
