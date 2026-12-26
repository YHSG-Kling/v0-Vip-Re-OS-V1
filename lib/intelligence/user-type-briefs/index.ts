/**
 * User-type Brief — orchestrator.
 *
 * Single entry point that routes to the right per-user_type generator and
 * returns a uniform `UserTypeBrief` shape. The TodaysFocusCard component
 * consumes this with no per-user_type branching.
 *
 * Caching: each generator caches per-day in `ai_daily_briefings` keyed by
 * (user_id, briefing_date). user_id has FK→users.id and is the key for ALL
 * user_types; the legacy agent_id column (FK→agents.id) is no longer written —
 * putting users.id there violated the FK and broke briefing caching entirely.
 */

import type { UserTypeBrief, BriefPriority } from "./types"
import { generateBrokerBrief } from "./broker"
import { generateTeamLeadBrief, isTeamLead } from "./team-lead"
import {
  generateTcBrief,
  generateComplianceBrief,
  generateLenderBrief,
  generateVendorBrief,
} from "./tc-compliance-lender-vendor"

export type { UserTypeBrief, BriefPriority, BriefMetric, Severity } from "./types"
export { isTeamLead } from "./team-lead"

interface GenerateBriefInput {
  userType: string
  userId: string
  brokerageId: string | null
  forceRegenerate?: boolean
}

export async function generateUserTypeBrief(input: GenerateBriefInput): Promise<UserTypeBrief> {
  const { userType, userId, brokerageId, forceRegenerate } = input

  // Agents use the existing daily-briefing-generator (richer agent-specific
  // logic). The new generators here cover the remaining staff user_types.
  // Team leads (agents who lead a team) get an extended brief with team data.
  switch (userType) {
    case "agent": {
      // If this agent leads a team, swap in the team-lead brief (agent
      // signals + team-level pipeline + member coaching cues)
      if (brokerageId && (await isTeamLead(userId, brokerageId))) {
        return generateTeamLeadBrief({ userId, brokerageId, forceRegenerate })
      }

      // Reuse existing rich agent generator — wraps in the new shape
      const { generateDailyBriefing } = await import("@/lib/intelligence/daily-briefing-generator")
      const agent = await generateDailyBriefing(userId, brokerageId ?? "", forceRegenerate ?? false)
      // WAVE 159 (lane FB): the approvals waiting on this agent, read through THE SAME helper the approvals banner's route
      // reads (lib/kernel/approval-queue-aggregator.ts pendingApprovalsForViewer). The brief never asked, so "What needs your
      // judgment" said "Nothing is waiting" under a banner reading "2 items waiting for your approval". Read live (never from
      // the day's cached briefing) and appended LAST, so the day's top action is unchanged. A queue that could not be read
      // says so — it never reads as "nothing waiting".
      const approvals = brokerageId ? await agentApprovalsPriority({ userId, brokerageId }) : null
      // WAVE 159 round QZ (fix lane FQ1): "Deals at risk" is COUNTED from the deals' health scores by the one band
      // (lib/transactions/transaction-status.ts dealHealthBand) Deal Intelligence draws — it was the length of the AI briefing's own list, so the
      // focus card said 0 above a deal the ring labelled "At Risk (67)". A read that fails says "Not checked", never 0.
      const atRisk = brokerageId ? await agentDealsAtRisk({ userId, brokerageId }) : null
      const hotContacts = agent.hot_leads?.length ?? 0
      const dealOf = brokerageId ? await agentPriorityDeals(brokerageId, agent.top_priority_actions ?? []) : []
      return {
        userId: agent.user_id ?? agent.agent_id ?? userId,
        userType: "agent",
        brokerageId: agent.brokerage_id,
        briefingDate: agent.briefing_date,
        summary: agent.summary,
        priorities: [
          ...(agent.top_priority_actions ?? []).map((p, i): BriefPriority => ({
            id: `agent-priority-${i}`,
            title: p.action,
            body: p.context,
            severity:
              p.priority === "high" ? "high" : p.priority === "medium" ? "medium" : "low",
            manager: p.manager,
            transactionId: dealOf[i] ?? null,
            ctas: buildAgentPriorityCtas(p),
          })),
          ...(approvals ? [approvals] : []),
        ],
        metrics: [
          // QZ09: these are the agent's CONTACTS (an agent sees no lead KPI). Shown when there IS one: a lone "0 / Hot contacts"
          // under the five questions carried no fact (wave 159 round QZ pass 7, lane UA — owner: "if there is nothing new, then
          // dont show those sections"); the hot segment is still one tap away in the Smart Queue and on /crm.
          ...(hotContacts > 0 ? [{ label: "Hot contacts", labelOne: "Hot contact", value: hotContacts, href: "/crm?filter=hot" }] : []),
          // Both answer "Where it is stuck" (lens), so that question can never say "nothing stuck or overdue" beside them.
          // ONE deal at risk opens THAT deal (wave 159 round QZ pass 7, lane UA — the review: "1 Deal at risk" was plain text with
          // no way to the deal); more than one opens the list.
          { lens: "stuck", label: "Deals at risk", labelOne: "Deal at risk", value: atRisk === null ? "Not checked" : atRisk.count, href: atRisk?.onlyDealId ? `/dashboard/transactions/${atRisk.onlyDealId}` : "/dashboard/transactions?risk=high" },
          { lens: "stuck", label: "Tasks overdue", labelOne: "Task overdue", value: agent.tasks_overdue ?? 0, href: "/dashboard/overdue" },
          // AI ISA manager: qualified handoffs from overnight awaiting first touch.
          ...(agent.isa_overnight && agent.isa_overnight.handoffs_total > 0
            ? [{ label: "ISA handoffs", labelOne: "ISA handoff", value: agent.isa_overnight.handoffs_unclaimed, href: "/dashboard/agent" }] // QZ09: the handoff panel there, not the lead desk (it refuses an agent)
            : []),
        ],
        generatedAt: agent.generated_at,
      }
    }

    case "broker":
    case "broker_admin":
    case "admin":
      if (!brokerageId) {
        return emptyBrief(userId, userType, brokerageId)
      }
      return generateBrokerBrief({ userId, brokerageId, forceRegenerate })

    case "tc":
    case "TC":
    case "transaction_coordinator":
      if (!brokerageId) return emptyBrief(userId, userType, brokerageId)
      return generateTcBrief({ userId, brokerageId, forceRegenerate })

    case "compliance_officer":
      if (!brokerageId) return emptyBrief(userId, userType, brokerageId)
      return generateComplianceBrief({ userId, brokerageId, forceRegenerate })

    case "lender":
      if (!brokerageId) return emptyBrief(userId, userType, brokerageId)
      return generateLenderBrief({ userId, brokerageId, forceRegenerate })

    case "vendor":
      if (!brokerageId) return emptyBrief(userId, userType, brokerageId)
      return generateVendorBrief({ userId, brokerageId, forceRegenerate })

    case "contact":
      // Contact briefs are persona-specific (buyer / seller / lifetime) and
      // surface in the contact portal, not the staff dashboard. Return an
      // empty brief here; portal-side renders the persona dashboard directly.
      return emptyBrief(userId, "contact", brokerageId)

    default:
      return emptyBrief(userId, userType, brokerageId)
  }
}

function emptyBrief(userId: string, userType: string, brokerageId: string | null): UserTypeBrief {
  return {
    userId,
    userType,
    brokerageId,
    briefingDate: new Date().toISOString().slice(0, 10),
    summary: "",
    priorities: [],
    metrics: [],
    generatedAt: new Date().toISOString(),
  }
}

/** The agent's in-escrow deals that need attention by the one health band — null when the agent or the deals could not be
 *  read (the caller says "Not checked"). Tenant and person come from the caller's session-derived seat. `onlyDealId` is the
 *  deal when exactly one needs attention (the count links to it). */
async function agentDealsAtRisk(seat: { userId: string; brokerageId: string }): Promise<{ count: number; onlyDealId: string | null } | null> {
  try {
    const [{ createServiceClient }, { TRANSACTION_STATUSES_IN_ESCROW }, { dealNeedsAttention }] = await Promise.all([
      import("@/lib/supabase/service"),
      import("@/lib/transactions/transaction-status"),
      import("@/lib/transactions/transaction-status"),
    ])
    const svc = createServiceClient()
    const { data: agents, error: agentError } = await svc.from("agents").select("id").eq("user_id", seat.userId).eq("brokerage_id", seat.brokerageId).limit(1)
    if (agentError || !agents?.[0]?.id) return null
    const { data: deals, error } = await svc.from("transactions").select("id, health_score")
      .eq("brokerage_id", seat.brokerageId).eq("agent_id", agents[0].id).in("status", [...TRANSACTION_STATUSES_IN_ESCROW])
    if (error || !deals) return null
    const atRisk = (deals as Array<{ id: string; health_score: number | null }>).filter((d) => dealNeedsAttention(d.health_score))
    return { count: atRisk.length, onlyDealId: atRisk.length === 1 ? atRisk[0].id : null }
  } catch {
    return null // the brief still renders; the count reads "Not checked"
  }
}

/** The deal behind each of the agent's brief priorities, in order (wave 159 round QZ pass 9, lane XA): a deal item names its own
 *  id; a task item's deal is the task's `transaction_id`, read for the caller's session tenant. A task read that is refused or
 *  throws leaves those items with no deal (null) — agent home then folds nothing, and every queue item stays in view. */
async function agentPriorityDeals(brokerageId: string, actions: ReadonlyArray<{ entity_type?: string | null; entity_id?: string | null }>): Promise<Array<string | null>> {
  const taskIds = actions.filter((a) => a.entity_type === "task" && a.entity_id).map((a) => a.entity_id as string)
  const dealOfTask = new Map<string, string | null>()
  if (taskIds.length > 0) {
    try {
      const { createServiceClient } = await import("@/lib/supabase/service")
      const { data, error } = await createServiceClient().from("tasks").select("id, transaction_id").eq("brokerage_id", brokerageId).in("id", taskIds)
      if (error) console.warn("[user-type-brief] the priorities' task deals were not read:", error.message)
      else for (const t of (data ?? []) as Array<{ id: string; transaction_id: string | null }>) dealOfTask.set(t.id, t.transaction_id ?? null)
    } catch (e) {
      console.warn("[user-type-brief] the priorities' task deals were not read:", (e as Error)?.message ?? e)
    }
  }
  return actions.map((a) => (!a.entity_id ? null : a.entity_type === "transaction" ? a.entity_id : a.entity_type === "task" ? dealOfTask.get(a.entity_id) ?? null : null))
}

/**
 * WAVE 159 (lane FB): the agent's approvals as ONE brief priority — the same count the approvals banner shows, read through
 * the same helper (pendingApprovalsForViewer). Its id starts "pending-approvals", which Today's focus files under "What needs
 * your judgment" (app/components/shell/todays-focus-card.tsx LENS_BY_ID_PREFIX). None waiting → no item (the card's own
 * "Nothing is waiting on your decision" is then TRUE). A queue that could not be read → an item that says so.
 */
async function agentApprovalsPriority(seat: { userId: string; brokerageId: string }): Promise<BriefPriority | null> {
  const { pendingApprovalsForViewer } = await import("@/lib/kernel/approval-queue-aggregator")
  const pending = await pendingApprovalsForViewer({ userId: seat.userId, brokerageId: seat.brokerageId, userType: "agent" })
  if (!pending.ok) {
    return {
      id: "pending-approvals-unread", lens: "needs_judgment", severity: "medium",
      title: "Your approval queue could not be checked", body: pending.error,
      ctas: [{ label: "Open approvals", href: "/approvals" }],
    }
  }
  const n = pending.items.length
  if (n === 0) return null
  return {
    id: "pending-approvals", lens: "needs_judgment", severity: n >= 5 ? "high" : "medium",
    title: `${n} ${n === 1 ? "item" : "items"} waiting for your approval`,
    body: "Content and offers your AI team staged go out only after you approve them.",
    ctas: [{ label: "Review them", href: "/approvals" }],
  }
}

/**
 * Translate AI-emitted priority entity refs into CTAs the agent can click.
 * Each CTA carries either an `href` (Link navigation) or a deep-link with
 * `?action=…` query so the destination page knows which sheet to open.
 */
function buildAgentPriorityCtas(p: {
  entity_type?: string | null
  entity_id?: string | null
  action_type?: string | null
}) {
  if (!p.entity_id || !p.entity_type) return []

  const id = p.entity_id
  switch (p.action_type) {
    case "draft_followup":
      return [
        { label: "Draft message", href: `/crm?contact=${id}&action=draft_followup` },
        { label: "Open contact", href: `/crm?contact=${id}` },
      ]
    case "schedule_appointment":
      return [
        { label: "Schedule", href: `/crm?contact=${id}&action=schedule_appointment` },
        { label: "Open contact", href: `/crm?contact=${id}` },
      ]
    case "open_contact":
      return [{ label: "Open contact", href: `/crm?contact=${id}` }]
    case "view_lead":
      return [{ label: "View lead", href: `/leads/${id}` }]
    case "view_transaction":
      return [{ label: "Open transaction", href: `/dashboard/transactions/${id}` }]
    case "view_listing":
      return [{ label: "Open listing", href: `/dashboard/listings/${id}` }]
    case "complete_task":
      // RESTORED (lane G3, 2026-09-03). The 2026-09-02 tombstone here recorded
      // that this CTA had been removed because no page opened a task by id:
      // app/dashboard/tasks did not exist and /tasks redirected to /dashboard.
      // Both halves that tombstone said were missing now exist — a tasks-by-id
      // reader gated by brokerage_id + assignee-or-tenant-admin
      // (app/actions/tasks.ts getTaskById) and the detail page at
      // app/dashboard/tasks/[taskId] with the mark-complete control
      // (TaskRowActions → completeTask). The brief EMAILS that already minted
      // this path go live with it. A `return` here also ends the fall-through
      // the tombstone relied on; the entity fallback below is unchanged for
      // every other action_type.
      // The label says what the click DOES: it opens the task, where the mark-complete control is (wave 159 round QZ pass 8,
      // lane VF — the review: "Complete task" beside "Ask the lender to order" was a third verb for one appraisal; the
      // button completed nothing). Same verb as "Open contact" / "Open listing" above.
      return [{ label: "Open task", href: `/dashboard/tasks/${id}` }]
    default:
      // Fallback by entity type when AI didn't pick action_type
      if (p.entity_type === "contact") return [{ label: "Open contact", href: `/crm?contact=${id}` }]
      if (p.entity_type === "transaction") return [{ label: "Open transaction", href: `/dashboard/transactions/${id}` }]
      if (p.entity_type === "listing") return [{ label: "Open listing", href: `/dashboard/listings/${id}` }]
      return []
  }
}
