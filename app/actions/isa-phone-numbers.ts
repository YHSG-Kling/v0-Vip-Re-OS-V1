"use server"

/**
 * ISA Phone Number Management
 *
 * Server actions for the brokerage's phone inventory (tenant_phone_numbers — the
 * ledger the Twilio voice/SMS lane routes by). Surfaces in Settings → ISA
 * Calling, and registers a number the brokerage ALREADY owns. Buying a new one
 * is the other path entirely: searchBrokerageNumbersAction →
 * purchaseBrokerageNumberAction → lib/voice/number-provisioning.provisionNumber.
 *
 * Every export previously trusted a caller-supplied brokerageId and ran
 * with no auth check. Concrete impact: any signed-in user could
 *   - list any brokerage's phone roster
 *   - register a new phone number against another brokerage (telecom
 *     billing fraud — calls/SMS get charged to that brokerage's account)
 *   - toggle/delete any brokerage's ISA numbers (DoS the inbound funnel)
 *
 * l40-s01 then found this path was ALSO unusable, in two independent ways, both
 * because it was still speaking a retired provider's vocabulary:
 *   · it required a "VAPI Phone Number ID" that nothing in the tree reads, so
 *     the form could not be submitted without an id from a dashboard this OS
 *     has no account for;
 *   · it validated the BYOC field by looking it up in platform_credentials,
 *     but the column it writes holds a TWILIO NUMBER SID — so whenever the
 *     admin filled that field the lookup missed and the action refused.
 * Both are gone. What the lane actually needs is the Twilio number SID, which
 * is what bindNumberToTwilioLane puts in the IncomingPhoneNumbers path.
 */

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { resolveAgentWorkListScope, agentWorkInListScope, type AgentWorkListScope } from "@/lib/auth/agent-work-oversight"
import { normalizePhoneE164 } from "@/lib/ads/connectors/pii"

async function requireBrokerageAdmin(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false; error: string }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthorized" }
  const { data: u, error: uErr } = await supabase
    .from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  // A refused seat read is not "no brokerage" (CLAUDE.md §3) — refuse and say so.
  if (uErr) return { ok: false, error: "Your seat could not be read right now." }
  if (!u?.brokerage_id) return { ok: false, error: "Unauthorized" }
  const isAdmin = isAdminOrBroker({ user_type: u.user_type ?? "" })
  if (!isAdmin) return { ok: false, error: "Forbidden: brokerage admin only" }
  return { ok: true, userId: user.id, brokerageId: u.brokerage_id, userType: u.user_type ?? "" }
}

/**
 * WAVE 159 (lane 159A3, audit rows listIsaPhoneNumbers:74 / createIsaPhoneNumber:91 / toggleIsaPhoneNumber:164 /
 * deleteIsaPhoneNumber:191). The roster title (isAdminOrBroker — team_lead included) let a team lead or an office broker list,
 * register, switch off and delete EVERY number in the tenant — another team's line, another office's agent's line, the
 * brokerage's own main line (the inbound funnel). Each number is now judged by WHO it belongs to, through the ONE reach rule's
 * list scope (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope + agentWorkInListScope): an agent's line by its agent
 * (agent_user_id), a team's line by its team, and a brokerage line only by a tenant-wide seat. A write also needs the scope to
 * be a writing one (the compliance officer's tenant-wide oversight is read-only). An unreadable scope refuses (fail closed).
 * Not exported — every export of a "use server" file is a public endpoint.
 */
async function phoneNumberScope(
  supabase: ReturnType<typeof createServiceClient>,
  auth: { userId: string; brokerageId: string; userType: string },
): Promise<{ ok: true; scope: AgentWorkListScope } | { ok: false; error: string }> {
  const res = await resolveAgentWorkListScope(supabase as never, { userId: auth.userId, brokerageId: auth.brokerageId, userType: auth.userType })
  if (!res.ok) return { ok: false, error: res.error }
  return { ok: true, scope: res.scope }
}

function numberInScope(scope: AgentWorkListScope, row: { brokerage_id?: string | null; team_id?: string | null; agent_user_id?: string | null }): boolean {
  return agentWorkInListScope(scope, { brokerageId: row.brokerage_id ?? null, userId: row.agent_user_id ?? null, teamId: row.team_id ?? null })
}

/** The number, in the session tenant, within the caller's WRITING reach — or the refusal to say. */
async function numberInWriteReach(
  supabase: ReturnType<typeof createServiceClient>,
  auth: { userId: string; brokerageId: string; userType: string },
  id: string,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const sc = await phoneNumberScope(supabase, auth)
  if (!sc.ok) return sc
  if (!sc.scope.canWrite) return { ok: false, error: "Your oversight of this workspace's phone lines is read-only." }
  const { data: row, error } = await supabase.from("tenant_phone_numbers").select("id, brokerage_id, team_id, agent_user_id").eq("id", id).eq("brokerage_id", auth.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "The phone number could not be read, so nothing was changed." }
  if (!row) return { ok: false, error: "Phone number not found in your workspace" }
  if (!numberInScope(sc.scope, row as { brokerage_id: string | null; team_id: string | null; agent_user_id: string | null })) {
    return { ok: false, error: "That line belongs to a team, an office or an agent outside your oversight." }
  }
  return { ok: true }
}

/** The two sources this OS actually produces — matches the live CHECK. */
export type PhoneNumberSource = "byoc_twilio" | "ported"

export interface PhoneNumberRow {
  id: string
  brokerage_id: string | null
  team_id: string | null
  agent_user_id: string | null
  scope_type: "platform" | "brokerage" | "team" | "agent"
  phone_number: string
  phone_digits: string | null
  number_source: PhoneNumberSource
  /** Twilio IncomingPhoneNumbers .sid — the handle the webhook binding needs. */
  twilio_number_sid: string | null
  department: string | null
  is_active: boolean
  created_at: string
}

// R2C-12 rest (wave 159, lane 159X3; CLAUDE.md §6): ONE SPELLING of a stored number. This door wrote the last 10 digits while the
// purchase / attach doors wrote every digit typed and the inbound resolvers (lib/voice/twilio-voice.ts, lib/voice/sms-inbound.ts)
// matched the 11 digits Twilio sends — so a number registered here never routed. TOMBSTONE: the local `digitsOf` (slice(-10)) is
// gone. SURVIVOR: lib/ads/connectors/pii.ts normalizePhoneE164 (country code + number, no '+'), applied on every write and every
// lookup of tenant_phone_numbers.phone_digits. null = not a plausible number.
function digitsOf(phone: string): string {
  return normalizePhoneE164(phone) ?? ""
}

export async function listIsaPhoneNumbers(
  _brokerageId?: string  // ignored — derived from session
): Promise<PhoneNumberRow[]> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return []

  const supabase = createServiceClient()
  const sc = await phoneNumberScope(supabase, auth)
  if (!sc.ok) return []
  const { data, error } = await supabase
    .from("tenant_phone_numbers")
    .select("*")
    .eq("brokerage_id", auth.brokerageId)
    .order("created_at", { ascending: false })

  if (error || !data) return []
  // Only the lines within the caller's reach (phoneNumberScope above): a team lead sees their teams' and their agents' lines.
  return (data as PhoneNumberRow[]).filter((row) => numberInScope(sc.scope, row))
}

export async function createIsaPhoneNumber(params: {
  brokerageId?: string  // ignored — derived from session
  scopeType: "brokerage" | "team" | "agent"
  agentUserId?: string
  teamId?: string
  phoneNumber: string
  numberSource: PhoneNumberSource
  /** Twilio IncomingPhoneNumbers .sid. Optional: a number can be registered
   *  now and bound later, but until it is present the webhooks cannot be
   *  registered and the number will not receive calls or texts. */
  twilioNumberSid?: string
  department?: string
}): Promise<{ success: boolean; id?: string; error?: string; twilioNumberSid?: string }> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = createServiceClient()

  // Wave 159 round Y review (A1): THE TARGET IS WHAT THE LINE WILL BE WRITTEN AS, never what the caller also sent. The scope
  // check below used to read params.teamId / params.agentUserId whatever scopeType said, while the insert writes them only for
  // their own scope — so a team lead sending scopeType "brokerage" with their own teamId passed the check as a team line and
  // was written as a brokerage-wide line. Both are now derived from scopeType ONCE, and a scope without its owner is refused.
  const teamId = params.scopeType === "team" ? params.teamId?.trim() || null : null
  const agentUserId = params.scopeType === "agent" ? params.agentUserId?.trim() || null : null
  if (params.scopeType === "team" && !teamId) return { success: false, error: "Choose the team this line belongs to — nothing was registered." }
  if (params.scopeType === "agent" && !agentUserId) return { success: false, error: "Choose the agent this line belongs to — nothing was registered." }
  if (params.scopeType !== "team" && params.scopeType !== "agent" && params.scopeType !== "brokerage") return { success: false, error: "Unknown line scope — nothing was registered." }

  // If team/agent scope, verify those belong to caller's brokerage (errors read: a refused read is not "not yours")
  if (teamId) {
    const { data: team, error: teamErr } = await supabase
      .from("teams").select("brokerage_id").eq("id", teamId).maybeSingle()
    if (teamErr) return { success: false, error: "The team could not be read, so the number was not registered." }
    if (!team || team.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden: team not in your brokerage" }
    }
  }
  if (agentUserId) {
    const { data: agentUser, error: agentErr } = await supabase
      .from("users").select("brokerage_id").eq("id", agentUserId).maybeSingle()
    if (agentErr) return { success: false, error: "The agent could not be read, so the number was not registered." }
    if (!agentUser || agentUser.brokerage_id !== auth.brokerageId) {
      return { success: false, error: "Forbidden: agent not in your brokerage" }
    }
  }
  // The line's owner must be within the caller's WRITING reach (phoneNumberScope above) — a brokerage line (no team, no agent)
  // only for a tenant-wide seat. Before the receipt and the insert.
  {
    const sc = await phoneNumberScope(supabase, auth)
    if (!sc.ok) return { success: false, error: sc.error }
    if (!sc.scope.canWrite) return { success: false, error: "Your oversight of this workspace's phone lines is read-only." }
    const target = { brokerage_id: auth.brokerageId, team_id: teamId, agent_user_id: agentUserId }
    if (!numberInScope(sc.scope, target)) {
      return { success: false, error: "You can register lines only for the teams, offices and agents you oversee — a brokerage-wide line needs a tenant-wide admin." }
    }
  }
  // The SID's shape catches the common paste error early. (Wave 159 round Y, Y7A: the SID is no longer TAKEN from the admin —
  // the carrier's own answer supplies it below, and a typed one must match it.)
  const sid = params.twilioNumberSid?.trim() || null
  if (sid && !/^PN[0-9a-fA-F]{32}$/.test(sid)) {
    return {
      success: false,
      error: "That does not look like a Twilio number SID — it starts with 'PN' and is 34 characters. Find it on the number's page in the Twilio console.",
    }
  }

  // R2C-12 (wave 159, 159F4) — THE GLOBAL COLLISION GUARD its sibling door has (lib/voice/number-provisioning.ts attachOwnedNumber
  // GUARD 1), deliberately NOT tenant-scoped: one active number belongs to one workspace. Both stored spellings are checked (this
  // door writes the last 10 digits; the sibling writes every digit typed), so a number is never registered twice by spelling it
  // differently. A refused read refuses (fail closed). (Round Y, Y7A: the carrier ownership proof — GUARD 2 — now runs too,
  // through the one attach door below.)
  {
    // R2C-12 rest (159X3): the one stored spelling (digitsOf above) is the one looked up — no second list of spellings.
    const stored = digitsOf(String(params.phoneNumber ?? ""))
    if (!stored) return { success: false, error: "Enter a valid phone number — nothing was registered." }
    const { data: taken, error: takenErr } = await supabase
      .from("tenant_phone_numbers").select("id, brokerage_id").eq("phone_digits", stored).eq("is_active", true).limit(1)
    if (takenErr) return { success: false, error: "We could not check that the number is free — nothing was registered. Please try again." }
    if (taken && taken.length > 0) {
      return { success: false, error: (taken[0] as { brokerage_id?: string }).brokerage_id === auth.brokerageId ? "That number is already active on your account." : "That number is already in use on this platform — nothing was registered." }
    }
  }

  // WAVE 155 (lane 155R4, G12): ONE agent_action_ledger receipt per inventory write through ledgerSessionAction
  // (lib/kernel/action-ledger.ts, the one helper) — session user + tenant from requireBrokerageAdmin; the number's last four
  // digits and scope only (never the Twilio SID). NO cycle / idempotencyKey: a re-registration or re-toggle runs and records again.
  // WAVE 159 round Y (lane Y7A — G159-N26): NUMBER CONTROL IS PROVED BEFORE OWNERSHIP MOVES. This door used to insert whatever
  // number and SID the admin typed — so a tenant could register a number it does not hold (another tenant's line that is not
  // yet active here, a number mid-port, a stale port that never completed) and the inbound lane would route that number's
  // calls and texts into this tenant. TOMBSTONE: the direct tenant_phone_numbers insert that stood here is gone. SURVIVOR:
  // lib/voice/number-provisioning.ts attachOwnedNumber — the one attach door: GUARD 1 (one active row per number, platform-
  // wide), GUARD 2 (the number must be in THIS tenant's own telephony account — the carrier's answer supplies the SID, a typed
  // SID must match it), the webhook binding, the event line and the carrier registration kickoff. A port that has not landed
  // in the account is refused the same way. The admin's scope (brokerage / team / agent) and department ride through.
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "voice.phone_number.register", actor: { type: "user", userId: auth.userId }, subject: { type: "tenant_phone_number" }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", detail: { scope_type: params.scopeType, team_id: teamId, agent_user_id: agentUserId, number_last4: digitsOf(params.phoneNumber).slice(-4), number_source: params.numberSource, sid_present: !!sid, control_proof: "carrier_account" } }, async () => {
  const { attachOwnedNumber } = await import("@/lib/voice/number-provisioning")
  const attached = await attachOwnedNumber(supabase, {
    brokerageId: auth.brokerageId,
    phoneNumber: String(params.phoneNumber ?? ""),
    scopeType: params.scopeType,
    agentUserId,
    teamId,
    department: params.department ?? null,
    retireAgentCurrent: false,
    claimedSid: sid,
    source: params.numberSource === "ported" ? "ported_in" : "manually_added",
    eventSource: "settings.isa_calling",
  })
  if (!attached.ok) return { success: false, error: attached.error }
  revalidatePath("/dashboard/settings/isa-calling")
  return { success: true, id: attached.numberRowId ?? undefined, twilioNumberSid: attached.twilioSid ?? undefined }
  })
}

export async function toggleIsaPhoneNumber(params: {
  id: string
  brokerageId?: string  // ignored — derived from session
  active: boolean
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = createServiceClient()
  const reach = await numberInWriteReach(supabase, auth, params.id)
  if (!reach.ok) return { success: false, error: reach.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "voice.phone_number.toggle", actor: { type: "user", userId: auth.userId }, subject: { type: "tenant_phone_number", id: params.id }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", detail: { is_active: params.active } }, async () => {
  // WAVE 155 (lane 155S3 — CLAUDE.md §3): COUNTED. A zero-match update (wrong id, another tenant's number) used to report
  // success and settle the COMMUNICATION receipt executed. Zero rows is a FAILURE for this caller: the switch snaps back.
  const { data: toggled, error } = await supabase
    .from("tenant_phone_numbers")
    .update({ is_active: params.active })
    .eq("id", params.id)
    .eq("brokerage_id", auth.brokerageId)
    .select("id")

  if (error) return { success: false, error: error.message }
  if ((toggled ?? []).length === 0) return { success: false, error: "Phone number not found in your workspace" }
  revalidatePath("/dashboard/settings/isa-calling")
  return { success: true }
  })
}

export async function deleteIsaPhoneNumber(params: {
  id: string
  brokerageId?: string  // ignored — derived from session
}): Promise<{ success: boolean; error?: string }> {
  const auth = await requireBrokerageAdmin()
  if (!auth.ok) return { success: false, error: auth.error }

  const supabase = createServiceClient()
  const reach = await numberInWriteReach(supabase, auth, params.id)
  if (!reach.ok) return { success: false, error: reach.error }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: auth.brokerageId, action: "voice.phone_number.delete", actor: { type: "user", userId: auth.userId }, subject: { type: "tenant_phone_number", id: params.id }, riskClass: "COMMUNICATION", reasonCode: "HUMAN_REQUESTED", detail: {} }, async () => {
  // WAVE 155 (lane 155S3 — CLAUDE.md §3): COUNTED. A DELETE that matches nothing resolves like one that worked. Zero rows is a
  // FAILURE for this caller ("not in your workspace") — inside the tenant predicate an already-gone number and a foreign one
  // look identical, and neither may read as "removed".
  const { data: removed, error } = await supabase
    .from("tenant_phone_numbers")
    .delete()
    .eq("id", params.id)
    .eq("brokerage_id", auth.brokerageId)
    .select("id")

  if (error) return { success: false, error: error.message }
  if ((removed ?? []).length === 0) return { success: false, error: "Phone number not found in your workspace" }
  revalidatePath("/dashboard/settings/isa-calling")
  return { success: true }
  })
}
