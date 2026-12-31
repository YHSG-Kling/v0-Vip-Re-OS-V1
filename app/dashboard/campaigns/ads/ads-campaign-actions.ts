"use server"

// app/dashboard/campaigns/ads/ads-campaign-actions.ts
//
// The browser door to lib/kernel/ads.ts:updateAdCampaign.
//
// WHY THIS FILE EXISTS. The kernel command edits an ad campaign's name, budget,
// schedule and targeting, and refuses on a live/launching campaign — the only
// editor for those fields anywhere in the product. It could not be reached from
// the Ads dashboard, because the dashboard is a client component and
// lib/kernel/ads.ts is deliberately NOT "use server" (Layer 1: kernel commands
// run on the service client with RLS bypassed and scope purely on
// ctx.brokerageId). Layer 2 is where the session becomes the tenant, and that
// is what this is.
//
// THE TENANT COMES FROM THE SESSION, NEVER THE CALLER. Handing the kernel a
// caller-supplied brokerageId would let any authenticated user rewrite any
// tenant's ad budgets and targeting — the same hole lib/ads/facebook-audience-sync.ts
// closed for audiences. `AdsActorContext` is built here from getAgentContext()
// and nothing on the wire contributes to it.

import { updateAdCampaign, type AdsActorContext, type TargetingConfig } from "@/lib/kernel/ads"
import { revalidatePath } from "next/cache"
import { approveAdPlan, editAdPlan, proposeAdPlan, type AdPlanActor, type AdPlanEdit, type AdPlanResult } from "@/lib/ads/ad-plan"
import { approveCreativeVariation, launchAdCampaign } from "@/lib/ads/ad-creator"
import { getStaffAgentContext } from "@/lib/auth/require-caller"

// NOT exported — a "use server" module may only export async functions, and this
// is an internal gate, not an endpoint.
async function resolveAdsActor(): Promise<
  { ok: true; ctx: AdsActorContext } | { ok: false; error: string }
> {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated) return { ok: false, error: "Not authenticated" }
  if (!session.brokerageId) return { ok: false, error: "No brokerage on this account" }
  // agentId is OMITTED when the session has none (brokers/admins have no `agents`
  // row). It is never back-filled from users.id — agents.id and users.id are
  // disjoint id spaces — and updateAdCampaign does not read it.
  const ctx = {
    brokerageId: session.brokerageId,
    userId: session.userId,
    ...(session.agentId ? { agentId: session.agentId } : {}),
  } as AdsActorContext
  return { ok: true, ctx }
}

export interface UpdateAdCampaignFields {
  campaignName?: string
  dailyBudget?: number
  lifetimeBudget?: number
  startDate?: string
  endDate?: string
  targetingConfig?: TargetingConfig
}

/**
 * Edit a draft / paused / approved ad campaign.
 *
 * The kernel refuses `live` and `launching` campaigns — a campaign that is
 * already spending must not have its budget and targeting rewritten underneath
 * it — and reports "Campaign not found" for a row outside the caller's
 * brokerage, so a foreign campaign id is inert here.
 */
export async function updateAdCampaignAction(
  campaignId: string,
  updates: UpdateAdCampaignFields,
): Promise<{ success: boolean; error?: string }> {
  const actor = await resolveAdsActor()
  if (!actor.ok) return { success: false, error: actor.error }

  if (!campaignId) return { success: false, error: "campaignId required" }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction<Awaited<ReturnType<typeof updateAdCampaignAction>>>({ brokerageId: actor.ctx.brokerageId, action: "ads.campaign.update", actor: { type: "user", userId: actor.ctx.userId, agentId: actor.ctx.agentId ?? null }, subject: { type: "ad_campaign", id: campaignId }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { fields: Object.keys(updates) } }, async () => {

  // A budget of 0 is not "unset" — it is a campaign that can never deliver, and
  // the kernel's own rule 6 requires one of the two budgets to be a real number.
  if (updates.dailyBudget !== undefined && !(updates.dailyBudget > 0)) {
    return { success: false, error: "Daily budget must be greater than zero" }
  }
  if (updates.lifetimeBudget !== undefined && !(updates.lifetimeBudget > 0)) {
    return { success: false, error: "Lifetime budget must be greater than zero" }
  }
  if (updates.campaignName !== undefined && !updates.campaignName.trim()) {
    return { success: false, error: "Campaign name cannot be empty" }
  }
  if (updates.startDate && updates.endDate && updates.endDate < updates.startDate) {
    return { success: false, error: "End date cannot be before the start date" }
  }

  const result = await updateAdCampaign({
    ctx: actor.ctx,
    campaignId,
    updates: {
      ...(updates.campaignName !== undefined ? { campaignName: updates.campaignName.trim() } : {}),
      ...(updates.dailyBudget !== undefined ? { dailyBudget: updates.dailyBudget } : {}),
      ...(updates.lifetimeBudget !== undefined ? { lifetimeBudget: updates.lifetimeBudget } : {}),
      ...(updates.startDate !== undefined ? { startDate: updates.startDate } : {}),
      ...(updates.endDate !== undefined ? { endDate: updates.endDate } : {}),
      ...(updates.targetingConfig !== undefined ? { targetingConfig: updates.targetingConfig } : {}),
    },
  })

  if (!result.success) return { success: false, error: result.error ?? "Update failed" }

  revalidatePath("/dashboard/campaigns/ads")
  return { success: true }
  })
}

/** "Pay with my own / the team's ad account" (OI-W160-3; lib/ads/ad-manager.ts setAdPayerChoice). Tenant from the session. */
export async function chooseAdPayerAction(campaignId: string, own: boolean, as: "agent" | "team" = "agent"): Promise<{ success: boolean; error?: string }> {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return { success: false, error: "Not authenticated" }
  if (!campaignId) return { success: false, error: "campaignId required" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { setAdPayerChoice } = await import("@/lib/ads/ad-manager")
  const r = await setAdPayerChoice(createServiceClient(), { brokerageId: session.brokerageId, userId: session.userId }, campaignId, own === true, as === "team" ? "team" : "agent")
  if (r.success) revalidatePath("/dashboard/campaigns/ads")
  return r
}

/** Remind whoever can release a filed spend request (at most once a day; lib/ads/ad-manager.ts). */
export async function remindAdSpendApproverAction(campaignId: string): Promise<{ success: boolean; error?: string; told?: number }> {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return { success: false, error: "Not authenticated" }
  if (!campaignId) return { success: false, error: "campaignId required" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { remindAdSpendApprover } = await import("@/lib/ads/ad-manager")
  return remindAdSpendApprover(createServiceClient(), { brokerageId: session.brokerageId, userId: session.userId }, campaignId)
}

// ── THE GOOGLE KEYWORD PLAN (lib/ads/ad-plan.ts). Tenant and seat from the session only. ─────────────────────────────

async function planActor(): Promise<{ actor: AdPlanActor; svc: any } | { error: string }> {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return { error: "Not authenticated" }
  const { createServiceClient } = await import("@/lib/supabase/service")
  return { actor: { brokerageId: session.brokerageId, userId: session.userId, userType: session.userType }, svc: createServiceClient() }
}

export async function proposeAdPlanAction(campaignId: string, refresh = false): Promise<AdPlanResult> {
  const who = await planActor()
  if ("error" in who) return { ok: false, error: who.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  // Writing the plan is a session write: it leaves a ledger row (wave 160 integration).
  return ledgerSessionAction({ brokerageId: who.actor.brokerageId, action: "ads.campaign.plan_propose", actor: { type: "user", userId: who.actor.userId }, subject: { type: "ad_campaign", id: String(campaignId) }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { refresh: refresh === true } }, async () => {
    const r = await proposeAdPlan(who.svc, who.actor, String(campaignId), { refresh: refresh === true })
    return { ...r, success: r.ok }
  }) as Promise<AdPlanResult>
}

export async function editAdPlanAction(campaignId: string, version: number, edit: AdPlanEdit): Promise<AdPlanResult> {
  const who = await planActor()
  if ("error" in who) return { ok: false, error: who.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: who.actor.brokerageId, action: "ads.campaign.plan_edit", actor: { type: "user", userId: who.actor.userId }, subject: { type: "ad_campaign", id: String(campaignId) }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { version: Number(version) } }, async () => {
    const r = await editAdPlan(who.svc, who.actor, String(campaignId), Number(version), edit ?? {})
    return { ...r, success: r.ok }
  }) as Promise<AdPlanResult>
}

/** "Approve and start": the plan and ad lines are approved, then the launch door releases the spend or files the request. */
export async function approveAdPlanAction(campaignId: string, version: number): Promise<{ success: boolean; error?: string; message?: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // a machine never approves (MN2 P2-3)
  const who = await planActor()
  if ("error" in who) return { success: false, error: who.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const approved = await ledgerSessionAction<{ success: boolean; error?: string }>({ brokerageId: who.actor.brokerageId, action: "ads.campaign.plan_approve", actor: { type: "user", userId: who.actor.userId }, subject: { type: "ad_campaign", id: String(campaignId) }, riskClass: "FINANCIAL", reasonCode: "HUMAN_REQUESTED", detail: { version: Number(version) } }, async () => {
    const r = await approveAdPlan(who.svc, who.actor, String(campaignId), Number(version), (id) => approveCreativeVariation(who.actor.userId, id, who.actor.brokerageId))
    return r.ok ? { success: true } : { success: false, error: r.error }
  })
  if (!approved.success) return approved
  const launched = await launchAdCampaign(who.actor.userId, String(campaignId), who.actor.brokerageId)
  revalidatePath("/dashboard/campaigns/ads")
  return launched.success ? { success: true, message: "Approved. It is being sent to Google and shows Live once Google reports it running." } : { success: true, message: `Approved. ${launched.error ?? ""}` }
}

/** Which payer choices this session's seat has. Agent may pay (OI-W160-12): the agent, on a campaign they made. */
export async function adPayerOptionsAction(campaignId: string): Promise<{ own: boolean; team: boolean }> {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return { own: false, team: false }
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { adPayerOptions } = await import("@/lib/ads/ad-manager")
  return adPayerOptions(createServiceClient(), { brokerageId: session.brokerageId, userId: session.userId }, String(campaignId))
}

/** The one-press items the ad loop is waiting on, for one campaign of the session's brokerage. */
export async function adLoopItemsAction(campaignId: string): Promise<Array<{ id: string; kind: string; text: string }>> {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return []
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { adLoopItems } = await import("@/lib/ads/ad-manager")
  return adLoopItems(createServiceClient(), session.brokerageId, session.userId, String(campaignId))
}

export async function approveAdLoopItemAction(campaignId: string, actionId: string): Promise<{ success: boolean; error?: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { success: false, error: machine } } // a machine never approves (MN2 P2-3)
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return { success: false, error: "Not authenticated" }
  // the action must be one of this tenant's open items before the executor sees it
  const items = await adLoopItemsAction(campaignId)
  if (!items.some((i) => i.id === actionId)) return { success: false, error: "That request is no longer waiting." }
  const { executeAdManagerAction } = await import("@/lib/ads/ad-manager")
  const out = await executeAdManagerAction(String(actionId), session.userId, session.brokerageId)
  const r = out.result as { reason?: string; error?: string }
  revalidatePath("/dashboard/campaigns/ads")
  return out.status === "succeeded" ? { success: true } : { success: false, error: r.reason ?? r.error ?? "Nothing changed." }
}

/** The approval panel's facts, for the session's own brokerage and reach. */
export async function adDecisionBriefAction(campaignId: string) {
  const session = await getStaffAgentContext()
  if (!session.isAuthenticated || !session.brokerageId) return null
  const { createServiceClient } = await import("@/lib/supabase/service")
  const { adDecisionBrief } = await import("@/lib/ads/ad-manager")
  return adDecisionBrief(createServiceClient(), { brokerageId: session.brokerageId, userId: session.userId }, String(campaignId))
}
