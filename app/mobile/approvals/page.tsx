import { createClient } from "@/lib/supabase/server"
import { redirect } from "next/navigation"
import { loadMobileApprovalQueue } from "@/lib/intelligence/mobile-approval-queue"
import { MobileApprovalsClient } from "./mobile-approvals-client"
import { ensureAgentContextInPlace } from "@/lib/identity/ensure-agent-context"
import { createServiceClient } from "@/lib/supabase/service"

export const dynamic = "force-dynamic"

/**
 * MOBILE PUSH-TO-APPROVE — the thumb-friendly approval surface. Lists the pending client-message
 * deliverables THIS person may decide (delegated authority), SLA-sorted, with one-tap
 * approve/reject wired to the SAME governed server actions as the Command Center.
 */
export default async function MobileApprovalsPage() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")


  // Self-healing identity: provision a missing brokerage/agents row IN PLACE before
  // reading the profile, so an incomplete account renders this page instead of being
  // bounced away (the "bounce" class in the live walkthrough). The redirect below now
  // only fires for an account that genuinely cannot self-provision — a pending
  // brokerage invite, or a staff user whose brokerage comes from their org.
  await ensureAgentContextInPlace()
  const { data: profile } = await supabase
    .from("users").select("user_type, brokerage_id").eq("id", user.id).maybeSingle()
  if (!profile?.brokerage_id) return <div className="p-6 text-red-600">Brokerage not configured</div>
  // WAVE 159 round QZ (lane QA, directive §2): every seat the delegated-authority rule lets decide a routine client message may
  // open this queue — and it holds ONLY the decisions THIS person may take, judged server-side by the same rule the approve door
  // re-applies at execution (listDecisionCardsForActor). It loaded the whole tenant before, whatever office or team the viewer
  // covered. A loader that cannot run shows a refusal, never another person's queue.
  const authority = await import("@/lib/kernel/approval-authority")
  if (!authority.DECISION_DOMAINS.routine_message.seats.has(profile.user_type ?? "")) {
    return <div className="p-6 text-red-600">Forbidden</div>
  }
  const cards = await authority.listDecisionCardsForActor(createServiceClient(), { userId: user.id, brokerageId: profile.brokerage_id })
  if (!cards.ok) return <div className="p-6 text-red-600">Your approvals could not be loaded — {cards.reason}. Nothing is shown rather than someone else&apos;s queue.</div>
  const queue = await loadMobileApprovalQueue(profile.brokerage_id, undefined, { onlyIds: cards.actionIds, cards: cards.cards })

  return <MobileApprovalsClient initialItems={queue.items} counts={queue.counts} />
}
