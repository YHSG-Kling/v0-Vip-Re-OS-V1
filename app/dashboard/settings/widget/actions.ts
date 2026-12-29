"use server"

import { sentinelWrite } from "@/lib/kernel/write-sentinel"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { requireCallerTenant } from "@/lib/auth/require-caller"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { normalizeFormalityLevel } from "@/lib/branding/formality"

// ── saveWidgetSettings ────────────────────────────────────────────────────────
// Updates agents.widget_embed_enabled and agents.widget_position for the
// calling user's agent record.

export async function saveWidgetSettings({
  agentId,
  enabled,
  position,
}: {
  agentId: string | null
  enabled: boolean
  position: "right" | "left"
}): Promise<{ success: boolean; error?: string }> {
  if (!agentId) return { success: false, error: "No agent record found for this user." }

  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { success: false, error: "Not authenticated." }

  const service = createServiceClient()

  const { data: savedRows, error } = await service
    .from("agents")
    .update({
      widget_embed_enabled: enabled,
      widget_position: position,
      updated_at: new Date().toISOString(),
    })
    .eq("id", agentId)
    .eq("user_id", user.id) // ownership check
    .select("id")

  if (error) {
    console.error("[saveWidgetSettings] error:", error)
    return { success: false, error: error.message }
  }
  // R2C-15 (wave 159, 159F4; CLAUDE.md §3): the ownership predicate refusing (someone else's agent id) matches nothing and used to
  // report success — counted now.
  if (!Array.isArray(savedRows) || savedRows.length !== 1) return { success: false, error: "Only your own widget settings can be changed — nothing was saved." }

  // Emit lifecycle event
  const { data: agent } = await service
    .from("agents")
    .select("brokerage_id")
    .eq("id", agentId)
    .maybeSingle()

  if (agent?.brokerage_id) {
    await sentinelWrite(service, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
      brokerageId: agent.brokerage_id,
      event: "widget_settings_updated",
      entityType: "agent",
      entityId: agentId,
      actorUserId: user.id,
      metadata: { widget_enabled: enabled, widget_position: position },
    }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })
  }

  revalidatePath("/dashboard/settings/widget")
  return { success: true }
}

// ── saveAIIdentity ────────────────────────────────────────────────────────────
// Upserts the ai_identity_profiles row for this agent's scope.

export async function saveAIIdentity({
  identityId,
  agentId,
  brokerageId: claimedBrokerageId,
  assistantName,
  personaLabel,
  tone,
  formalityLevel,
  welcomeMessage,
  followupStyle,
}: {
  identityId: string | null
  agentId: string | null
  brokerageId: string
  assistantName: string
  personaLabel: string
  tone: string
  formalityLevel: string
  welcomeMessage: string
  followupStyle: string
}): Promise<{ success: boolean; error?: string }> {
  // SESSION GATE (lane 91D2, CLAUDE.md §4). Before: any signed-in user could insert
  // an assistant identity into ANY brokerage (body brokerageId) and rewrite ANY
  // tenant's identity row by id — both on the service client. Now: the tenant is
  // the session's (a different body brokerage is refused); a BROKERAGE-scope
  // identity is a tenant-admin decision (the one roster); an AGENT-scope identity
  // must name an agent of this tenant, and only that agent or a tenant admin may
  // set it; an update touches only a row of this tenant, counted.
  const caller = await requireCallerTenant(claimedBrokerageId)
  if (!caller.ok) return { success: false, error: caller.error }
  const brokerageId = caller.brokerageId
  const user = { id: caller.userId }
  const isAdmin = isAdminOrBroker({ user_type: caller.userType })

  // ONE formality vocabulary (lib/branding/formality.ts): the widget offered "conversational" (its
  // default) and "semi-formal", neither admitted by ai_identity_profiles_formality_level_check —
  // a save on the default was refused outright. Normalize; refuse an unknown value out loud.
  const formality = normalizeFormalityLevel(formalityLevel)
  if (!formality) return { success: false, error: `Unknown formality level "${formalityLevel}" — use formal, semi-formal or casual.` }

  const service = createServiceClient()

  // WAVE 159 (lane 159A4): THE ROSTER IS A ROLE, NOT A REACH. A team lead (or another office's broker) rewrote the assistant
  // persona that speaks for ANOTHER team's agent, and set the brokerage's own. The admin arm now asks the ONE list scope
  // (lib/auth/agent-work-oversight.ts) with write reach: the brokerage's assistant needs the tenant-wide scope; an agent's
  // needs that agent inside the caller's teams or offices. The agent's own seat still sets their own. Before any write.
  const adminReach = async (): Promise<{ ok: true; tenantWide: boolean; holds: (agentId: string) => boolean } | { ok: false; error: string }> => {
    const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
    const listed = await resolveAgentWorkListScope(service, { userId: caller.userId, brokerageId, userType: caller.userType })
    if (!listed.ok) return { ok: false, error: listed.error }
    if (!listed.scope.canWrite) return { ok: false, error: "Your seat can review assistants but cannot change them." }
    const scope = listed.scope
    return { ok: true, tenantWide: scope.kind === "tenant", holds: (id) => agentWorkInListScope(scope, { agentId: id }) }
  }

  if (!agentId) {
    if (!isAdmin) return { success: false, error: "Only a brokerage admin can set the brokerage's assistant." }
    const reach = await adminReach()
    if (!reach.ok) return { success: false, error: reach.error }
    if (!reach.tenantWide) return { success: false, error: "Only an admin who oversees the whole brokerage can set the brokerage's assistant." }
  } else {
    const { data: agentRow, error: agentErr } = await service
      .from("agents").select("id, user_id").eq("id", agentId).eq("brokerage_id", brokerageId).maybeSingle()
    if (agentErr) return { success: false, error: `Could not verify the agent: ${agentErr.message}` }
    if (!agentRow) return { success: false, error: "Agent not found in your brokerage." }
    const isOwnAgent = (agentRow as { user_id?: string | null }).user_id === caller.userId
    if (!isAdmin && !isOwnAgent) {
      return { success: false, error: "You can only set your own assistant." }
    }
    if (isAdmin && !isOwnAgent) {
      const reach = await adminReach()
      if (!reach.ok) return { success: false, error: reach.error }
      if (!reach.tenantWide && !reach.holds(agentId)) return { success: false, error: "That agent is outside the teams or offices you oversee." }
    }
  }

  const payload = {
    brokerage_id: brokerageId,
    scope_type: agentId ? "agent" : "brokerage",
    scope_id: agentId ?? brokerageId,
    assistant_name: assistantName.trim() || "Alex",
    persona_label: personaLabel.trim() || "Real Estate Assistant",
    tone,
    formality_level: formality,
    welcome_message: welcomeMessage.trim(),
    followup_style: followupStyle,
    active: true,
    updated_at: new Date().toISOString(),
  }

  let error

  if (identityId) {
    // Update existing — pinned to the SCOPE just authorized (wave 159, 159A4): by id alone, any seat could name another
    // agent's identity row and re-point it at their own scope, taking that agent's assistant away.
    const res = await service
      .from("ai_identity_profiles")
      .update(payload)
      .eq("id", identityId)
      .eq("brokerage_id", brokerageId)
      .eq("scope_type", payload.scope_type)
      .eq("scope_id", payload.scope_id)
      .select("id")
    error = res.error
    // §3: an UPDATE that matched nothing also resolves — count it.
    if (!error && (res.data ?? []).length === 0) return { success: false, error: "That assistant identity is not in your brokerage." }
  } else {
    // Insert new
    const res = await service
      .from("ai_identity_profiles")
      .insert({ ...payload, created_at: new Date().toISOString() })
    error = res.error
  }

  if (error) {
    console.error("[saveAIIdentity] error:", error)
    return { success: false, error: error.message }
  }

  // Emit lifecycle event
  await sentinelWrite(service, import("@/lib/kernel/emit").then((k) => k.emitKernelEvent({
    brokerageId: brokerageId,
    event: "ai_identity_updated",
    entityType: agentId ? "agent" : "brokerage",
    entityId: agentId ?? brokerageId,
    actorUserId: user.id,
    metadata: { assistant_name: assistantName, tone, formality_level: formality },
  }).then(k.asWriteResult)), { table: "lifecycle_events", flow: "lifecycle_events_echo", reason: "lifecycle_events audit echo of a change the caller already made; a lost row is ledgered (service client) or logged (user client), never silently dropped" })

  revalidatePath("/dashboard/settings/widget")
  return { success: true }
}
