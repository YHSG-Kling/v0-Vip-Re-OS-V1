import { NextResponse } from "next/server"
import { getAgentContext } from "@/lib/identity"
import { pendingApprovalsForViewer, approvalsPageButtons } from "@/lib/kernel/approval-queue-aggregator"

/**
 * Daily approval queue — unified across content channels.
 *
 * Previously this only queried approval_items (which nothing inserts into
 * across the codebase, so the queue was empty). Refactored to aggregate
 * from each canonical content table that already has a 'pending' approval
 * column, so the staged content visible to the agent in /approvals matches
 * what the canonical creators (createNewsletterCampaign, createEmailCampaign,
 * generateAdCreative, etc.) actually produce.
 *
 * Sources (live schema verified):
 *   - newsletter_campaigns.approval_status in ('pending','pending_review')
 *   - email_campaigns.approval_status='pending'
 *   - ad_creative_variations.approval_status='draft' (pre-launch review)
 *   - video_snippets.approval_status='pending'
 *   - blog_posts.publish_status='draft' (not rejected)
 *   - podcast_episodes.approval_status='pending_review'
 *   - ai_video_projects.approval_status='pending_review' (commissioned renders)
 *   - offers (DEAL DECISIONS, own 'deals' section — inbound offers on our
 *     seller listings, status pending/submitted, awaiting accept/reject/
 *     counter; outbound buyer offers on outside properties never appear)
 *   - property_alerts voice/text criteria proposals
 *   - approval_items.status='pending' (legacy table — still surfaced)
 *
 * Each item carries a prefixed id (nl:/em:/acv:/vsn:/bp:/pc:/vp:/of:/pa:) so
 * the approve/reject routes know which source table to cascade to.
 */
export async function GET() {
  try {
    const { userId, brokerageId, userType, isAuthenticated } = await getAgentContext()

    if (!isAuthenticated || !userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
    }
    if (!brokerageId) {
      return NextResponse.json({ items: [], total: 0 })
    }

    // WAVE 159 (lane 159A0b, §7.1 item 7): the queue is the viewer's LIST SCOPE — the list form of the rule the approve /
    // reject / counter cascade asks per item (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope): the tenant owner
    // (or a one-office tenant) and compliance see the tenant, an office broker their offices, a team lead their teams, an agent
    // their own; a contact, vendor or lead-desk seat sees nothing. It listed the whole tenant to every non-agent seat before.
    // A scope that cannot be read refuses (fail closed). agentScopeId is no longer passed: the scope supersedes it.
    // WAVE 159 (lane FB): the scope + read is ONE helper (pendingApprovalsForViewer), so the agent's Today's focus brief
    // counts exactly what this banner lists — the two used to disagree ("2 items waiting" beside "Nothing is waiting").
    const pending = await pendingApprovalsForViewer({ userId, brokerageId, userType })
    if (!pending.ok) {
      return NextResponse.json({ error: pending.error }, { status: 503 })
    }

    // OI-P7-10 (wave 159 round QZ pass 11, lane YF): each marketing piece carries the buttons THE ONE rule admits for this seat,
    // and one sentence when it leaves one out (lib/kernel/approval-queue-aggregator.ts approvalsPageButtons).
    const items = await approvalsPageButtons({ userId, brokerageId, userType }, pending.items)
    return NextResponse.json({ items, total: items.length })
  } catch (error) {
    console.error("[Approvals Pending] Unexpected error:", error)
    return NextResponse.json({ error: "Internal server error" }, { status: 500 })
  }
}
