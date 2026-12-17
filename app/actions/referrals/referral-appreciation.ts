"use server"

// app/actions/referrals/referral-appreciation.ts
// ─────────────────────────────────────────────────────────────────────────────
// The referrer love loop's write surface:
//   · setReferralAppreciationSettingAction — the appreciation DECIDED BY the
//     agent / team / brokerage (cascade stored in brokerage_settings.settings.
//     referral_appreciation; agent writes byAgent[self], team_lead byTeam[team],
//     broker/admin the brokerage default). Value clamped to the hard cap.
//   · linkReferrerContactAction — attach the referrer AS A CONTACT to a referral
//     (fixes the free-text referred_by gap so the loop knows who to thank).
//   · recordReferralGiftSentAction — a human records the gift actually went out;
//     only then does gift_sent flip (the loop never auto-sends anything).

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { mergeBrokerageSettings } from "@/lib/settings/brokerage-settings-merge"
import { revalidatePath } from "next/cache"
import {
  resolveAppreciationSetting, APPRECIATION_HARD_CAP_CENTS,
  type AppreciationSetting,
} from "@/lib/kernel/referral-appreciation"

// SCOPE LADDER (kept inline — team_lead deliberately gets only the team clause
// below): 'superadmin' removed — dead as users.user_type (0 live rows);
// broker_owner added — storable seat that owns the brokerage.
const BROKERAGE_SCOPE_ROLES = new Set(["broker", "broker_owner", "broker_admin", "admin"])

async function requireCaller() {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data } = await supabase.from("users").select("user_type, brokerage_id, team_id").eq("id", user.id).maybeSingle()
  if (!data?.brokerage_id) return null
  return { userId: user.id, userType: (data as any).user_type ?? "agent", brokerageId: (data as any).brokerage_id, teamId: (data as any).team_id ?? null }
}

export async function setReferralAppreciationSettingAction(input: {
  scope: "brokerage" | "team" | "agent"
  teamId?: string
  agentId?: string
  enabled: boolean
  maxValueCents: number
  kind: string
  note?: string
}): Promise<{ ok: boolean; error?: string; resolved?: AppreciationSetting }> {
  const caller = await requireCaller()
  if (!caller) return { ok: false, error: "Unauthenticated or no brokerage" }

  if (input.scope === "brokerage" && !BROKERAGE_SCOPE_ROLES.has(caller.userType)) {
    return { ok: false, error: "Only a broker/admin sets the brokerage default" }
  }
  if (input.scope === "team" && !BROKERAGE_SCOPE_ROLES.has(caller.userType) && caller.userType !== "team_lead") {
    return { ok: false, error: "Only a team lead or broker/admin sets a team's appreciation" }
  }

  const entry = {
    enabled: !!input.enabled,
    maxValueCents: Math.max(0, Math.min(Math.round(input.maxValueCents) || 0, APPRECIATION_HARD_CAP_CENTS)),
    kind: (input.kind ?? "").trim().slice(0, 120) || "handwritten card + small gift",
    note: (input.note ?? "").trim() || null,
  }

  const svc = createServiceClient()
  // WAVE 159 (lane 159A4): THE ROLE LADDER IS A ROLE, NOT A REACH. Any team_lead seat set ANY team's appreciation, and an office
  // broker set the brokerage default, any team's and any agent's. Each scope now asks the ONE list scope
  // (lib/auth/agent-work-oversight.ts), with write reach: the brokerage default needs the tenant-wide scope; a team needs that
  // team (or its office) inside the scope; another agent's setting needs that agent inside it. Before the settings write.
  const { resolveAgentWorkListScope, agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const reachScope = async () => {
    const listed = await resolveAgentWorkListScope(svc, { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType })
    return listed.ok && listed.scope.canWrite ? listed.scope : null
  }
  // Resolve WHERE the entry goes first (async lookups), then merge it BY KEY onto the settings the
  // database holds at write time (86C, version-checked): the old read ignored its refusal and
  // rewrote the whole object, so a concurrent save of any other key was lost.
  let teamId: string | null = null
  let targetAgent: string | null = null
  if (input.scope === "brokerage") {
    const scope = await reachScope()
    if (!scope || scope.kind !== "tenant") return { ok: false, error: "The brokerage default is set by a seat that oversees every office." }
  } else if (input.scope === "team") {
    teamId = input.teamId ?? caller.teamId
    if (!teamId) return { ok: false, error: "teamId required for team scope" }
    const scope = await reachScope()
    if (!scope) return { ok: false, error: "Your seat cannot set a team's appreciation right now." }
    const { data: team, error: teamErr } = await svc.from("teams").select("id, location_id").eq("id", teamId).eq("brokerage_id", caller.brokerageId).maybeSingle()
    if (teamErr) return { ok: false, error: "That team could not be read right now." }
    if (!team || !agentWorkInListScope(scope, { teamId: (team as { id: string }).id, locationId: (team as { location_id: string | null }).location_id ?? null })) {
      return { ok: false, error: "That team is outside the teams or offices you oversee." }
    }
  } else {
    // agent scope — an agent may only set their own; broker/admin may set another's inside their list scope.
    const agentId = BROKERAGE_SCOPE_ROLES.has(caller.userType) ? (input.agentId ?? null) : null
    if (agentId) {
      const scope = await reachScope()
      if (!scope || !agentWorkInListScope(scope, { agentId })) return { ok: false, error: "That agent is outside the teams or offices you oversee." }
    }
    targetAgent = agentId ?? (await resolveOwnAgentId(svc, caller.userId, caller.brokerageId))
    if (!targetAgent) return { ok: false, error: "No agent record to scope the setting to" }
  }

  const write = await mergeBrokerageSettings(svc, caller.brokerageId, (settings) => {
    const root = { ...((settings.referral_appreciation as Record<string, any> | undefined) ?? {}) }
    if (input.scope === "brokerage") Object.assign(root, entry)
    else if (teamId) root.byTeam = { ...(root.byTeam ?? {}), [teamId]: entry }
    else if (targetAgent) root.byAgent = { ...(root.byAgent ?? {}), [targetAgent]: entry }
    return { referral_appreciation: root }
  }, { policy: { type: "user", userId: caller.userId, reason: `referral appreciation (${input.scope}) set` } })
  if (!write.ok) return { ok: false, error: write.error }

  revalidatePath("/referrals/pipeline")
  return { ok: true, resolved: resolveAppreciationSetting({ [input.scope]: entry } as any) }
}

async function resolveOwnAgentId(svc: any, userId: string, brokerageId: string): Promise<string | null> {
  // Tenant-pinned (a user can hold agents rows in several brokerages) and the refusal READ — an unreadable row is no row.
  const { data, error } = await svc.from("agents").select("id").eq("user_id", userId).eq("brokerage_id", brokerageId).limit(1).maybeSingle()
  if (error) return null
  return (data as any)?.id ?? null
}

/**
 * WAVE 159 (lane 159F1, finding R2A-10): a referral is worked by its agent and overseen by their team lead, their office's broker
 * and the tenant owner — the ONE rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork over referrals.agent_id, else the
 * referring agent). Before, ANY seat with a brokerage (an agent on another agent's referral, a vendor or contact seat) wrote it on
 * the service client. Read inside the session tenant; a refused read refuses. Module-private ("use server").
 */
async function requireReferralInReach(svc: ReturnType<typeof createServiceClient>, caller: { userId: string; brokerageId: string; userType: string }, referralId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!referralId) return { ok: false, error: "No referral was named — nothing was changed." }
  const { data: ref, error } = await svc.from("referrals").select("id, agent_id, referring_agent_id").eq("id", referralId).eq("brokerage_id", caller.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The referral could not be read — nothing was changed." }
  if (!ref) return { ok: false, error: "Referral not found in your brokerage" }
  const r = ref as { agent_id: string | null; referring_agent_id: string | null }
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc as never, caller, { agentId: r.agent_id ?? r.referring_agent_id ?? null }, "referral")
  return reach.ok ? { ok: true } : { ok: false, error: reach.error }
}

/** Attach the referrer as a CONTACT to a referral (must be in the caller's brokerage). */
export async function linkReferrerContactAction(input: { referralId: string; referrerContactId: string }): Promise<{ ok: boolean; error?: string }> {
  const caller = await requireCaller()
  if (!caller) return { ok: false, error: "Unauthenticated or no brokerage" }
  {
    // Lane 159F1 (R2A-10): the referral inside the caller's reach, and the referrer a contact the caller may open — BEFORE any write.
    const inReach = await requireReferralInReach(createServiceClient(), caller, String(input?.referralId ?? ""))
    if (!inReach.ok) return { ok: false, error: inReach.error }
    const { assertCanActOnContact } = await import("@/lib/auth/contact-access")
    const contactGate = await assertCanActOnContact(String(input?.referrerContactId ?? ""), { intent: "read" })
    if (!contactGate.ok) return { ok: false, error: contactGate.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof linkReferrerContactAction> => {
  const svc = createServiceClient()

  const [{ data: ref, error: refErr }, { data: contact, error: contactErr }] = await Promise.all([
    svc.from("referrals").select("id, brokerage_id").eq("id", input.referralId).maybeSingle(),
    svc.from("contacts").select("id, brokerage_id, first_name, last_name").eq("id", input.referrerContactId).maybeSingle(),
  ])
  if (refErr || contactErr) return { ok: false, error: "The referral or the contact could not be read — nothing was changed." }
  if (!ref || (ref as any).brokerage_id !== caller.brokerageId) return { ok: false, error: "Referral not found in your brokerage" }
  if (!contact || (contact as any).brokerage_id !== caller.brokerageId) return { ok: false, error: "Referrer contact not found in your brokerage" }

  const name = [(contact as any).first_name, (contact as any).last_name].filter(Boolean).join(" ")
  const { data: written, error } = await svc.from("referrals")
    .update({ referrer_contact_id: input.referrerContactId, referred_by: name || undefined, updated_at: new Date().toISOString() })
    .eq("id", input.referralId)
    .eq("brokerage_id", caller.brokerageId)
    .select("id")
  if (error) return { ok: false, error: error.message }
  if ((written ?? []).length !== 1) return { ok: false, error: "The referral was not changed — it is no longer in your brokerage." }
  revalidatePath("/referrals/pipeline")
  return { ok: true }
  }; const r = await ledgerSessionAction({ brokerageId: caller.brokerageId, action: "referral.referrer_contact.link", actor: { type: "user", userId: caller.userId }, subject: { type: "referral", id: input.referralId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act); return "ok" in r ? r : { ok: false, error: r.error ?? "Not recorded" }
}

/** A human records the appreciation actually went out — only then gift_sent flips. */
export async function recordReferralGiftSentAction(referralId: string): Promise<{ ok: boolean; error?: string }> {
  const caller = await requireCaller()
  if (!caller) return { ok: false, error: "Unauthenticated or no brokerage" }
  {
    const inReach = await requireReferralInReach(createServiceClient(), caller, String(referralId ?? ""))
    if (!inReach.ok) return { ok: false, error: inReach.error }
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger"); const act = async (): ReturnType<typeof recordReferralGiftSentAction> => {
  const svc = createServiceClient()
  const { data: written, error } = await svc.from("referrals")
    .update({ gift_sent: true, gift_sent_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq("id", referralId).eq("brokerage_id", caller.brokerageId)
    .select("id")
  if (error) return { ok: false, error: error.message }
  // CLAUDE.md §3 (lane 159F1, R2A-10): a zero-row update resolves exactly like a real one — counted, never reported as "sent".
  if ((written ?? []).length !== 1) return { ok: false, error: "The gift was not recorded — the referral is no longer in your brokerage." }
  revalidatePath("/referrals/pipeline")
  return { ok: true }
  }; const r = await ledgerSessionAction({ brokerageId: caller.brokerageId, action: "referral.gift.record_sent", actor: { type: "user", userId: caller.userId }, subject: { type: "referral", id: referralId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, act); return "ok" in r ? r : { ok: false, error: r.error ?? "Not recorded" }
}
