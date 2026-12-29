"use server"

/**
 * app/actions/admin/lead-routing-settings.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The brokerage's DEFAULT assignment method — an admin/broker decision.
 *
 * Per-rule methods live on assignment_rules. This is the one that decides every
 * new contact and newly converted lead that NO rule matches, which in practice
 * is most of them. It was hardcoded capacity-based load balancing in both
 * routers, so the method deciding the majority of assignments was the only one
 * the admin could not set (m305).
 *
 * The value is validated against the routing module before it reaches the
 * column. brokerages.default_assignment_method is CHECK-constrained, so an
 * invalid value would be rejected by Postgres — but a raw constraint string is
 * not an answer, and a discarded error is worse: supabase-js RESOLVES a rejected
 * write, so ignoring the result makes a refused save indistinguishable from a
 * successful one.
 */

import { createServiceClient } from "@/lib/supabase/service"
import { createClient } from "@/lib/supabase/server"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"
import { getAgentContext } from "@/lib/identity"
import { revalidatePath } from "next/cache"
import {
  isRuleType, RULE_TYPE_LABELS, type RuleType,
  parseTerritoryRoutingTerms, parseTerritoryRoutingPolicy, TERRITORY_ROUTING_POLICY_KEY, type TerritoryRoutingTerms,
} from "@/lib/lead-assignment/rule-matcher"
import { mergeBrokerageSettings } from "@/lib/settings/brokerage-settings-merge"
import { appendTenantPolicyVersion } from "@/lib/kernel/tenant-policy"
import {
  MAILBOX_OWNER_PREFERENCE_DEFAULT,
  MAILBOX_OWNER_PREFERENCE_KEY,
  mailboxOwnerPreferenceFromSettings,
} from "@/lib/lead-assignment/mailbox-owner-preference"

/**
 * May this caller change how the brokerage's leads are assigned?
 *
 * The inline ["broker","admin"] this replaces was one of 46 spellings of the same
 * question, and it was the narrowest of them: it refused broker_owner — the person
 * who OWNS the brokerage — and team_lead, whom the owner's ruling names admin-class.
 *
 * resolveTenantAdmin rather than the sync predicate, because lead routing is
 * brokerage-wide configuration and this action is already async: a user holding an
 * `admin` GRANT on this brokerage administers it, which is what
 * public.is_brokerage_admin() has decided since m466. The SESSION client is used on
 * purpose — RLS still applies underneath, and user_role_assignments_select_own is
 * what lets a caller read their own grants.
 */
async function requireRoutingAdmin(): Promise<
  { ok: true; brokerageId: string; userId: string } | { ok: false; error: string }
> {
  const ctx = await getAgentContext()
  if (!ctx.isAuthenticated || !ctx.brokerageId || !ctx.userId) return { ok: false, error: "Not authenticated" }

  const supabase = await createClient()
  const admin = await resolveTenantAdmin(supabase, ctx.userId, {
    user_type: ctx.userType,
    brokerage_id: ctx.brokerageId,
  })
  // supabase-js RESOLVES a refused query. Reporting that as the ordinary refusal
  // below would tell an administrator they are not one, during an outage.
  if (!admin.ok) return { ok: false, error: `Could not resolve your permissions: ${admin.error}` }
  if (!admin.isTenantAdmin) {
    return { ok: false, error: "Only a broker, an admin or a team lead can change how leads are assigned." }
  }
  return { ok: true, brokerageId: ctx.brokerageId, userId: ctx.userId }
}

export async function getDefaultAssignmentMethod(): Promise<{
  method: RuleType
  error?: string
}> {
  const gate = await requireRoutingAdmin()
  if (!gate.ok) return { method: "load_balance", error: gate.error }

  const service = createServiceClient()
  const { data, error } = await service
    .from("brokerages")
    .select("default_assignment_method")
    .eq("id", gate.brokerageId)
    .maybeSingle()

  if (error) return { method: "load_balance", error: error.message }
  const m = (data as { default_assignment_method?: string } | null)?.default_assignment_method
  return { method: isRuleType(m) ? m : "load_balance" }
}

export async function setDefaultAssignmentMethod(
  method: string,
  reason?: string,
): Promise<{ success: boolean; error?: string }> {
  const gate = await requireRoutingAdmin()
  if (!gate.ok) return { success: false, error: gate.error }

  if (!isRuleType(method)) {
    return {
      success: false,
      error: `"${method}" is not an assignment method. Choose one of: ${Object.values(RULE_TYPE_LABELS).join(", ")}.`,
    }
  }

  const service = createServiceClient()
  // VERSIONED (wave 101, m696): the value this write replaces is read first, so the version
  // row carries it. A refused read refuses the save — history must never start from a guess.
  const { data: prior, error: priorErr } = await service
    .from("brokerages").select("default_assignment_method").eq("id", gate.brokerageId).maybeSingle()
  if (priorErr) return { success: false, error: `Could not read the current assignment method: ${priorErr.message}` }
  // The error is READ, not discarded. A rejected write that looks successful is
  // the defect class this repo keeps finding.
  const { error } = await service
    .from("brokerages")
    .update({ default_assignment_method: method, updated_at: new Date().toISOString() })
    .eq("id", gate.brokerageId)

  if (error) return { success: false, error: error.message }
  const version = await appendTenantPolicyVersion(service, {
    brokerageId: gate.brokerageId,
    policyKey: "default_assignment_method",
    value: method,
    previous: (prior as { default_assignment_method?: string | null } | null)?.default_assignment_method ?? null,
    actor: { type: "user", userId: gate.userId, reason: reason ?? "default assignment method set" },
  })
  if (!version.ok) console.error("[lead-routing] policy version NOT recorded:", version.error)

  revalidatePath("/dashboard/settings")
  revalidatePath("/dashboard/admin/assignment-rules")
  return { success: true }
}

// ─── MAILBOX-OWNER SWITCH — RESTORED AS AN OPTION (wave 88, lane 88A) ─────────────
// Owner, verbatim: "We do also need the mailbox switch back for another option." Lane 87A had retired
// these two doors (lane 86A2 built them); they are back, reshaped onto what 87A left: DEFAULT ON (the
// owner's wave-87 direction — "it should lead back to the agent" — stays the default), switchable OFF
// by the same admins who set the default method (requireRoutingAdmin above; tenant from the SESSION).
// Stored in the EXISTING jsonb brokerage_settings.settings.lead_routing.prefer_mailbox_owner — no
// migration — and WRITTEN only through the one settings writer (lib/settings/brokerage-settings-merge.ts,
// merge-by-key with a version check). The rung that honours it: lib/lead-assignment/
// mailbox-owner-preference.ts decideMailboxOwnerPreference (via tier-routing.ts resolveTierRouting).

export async function getMailboxOwnerPreference(): Promise<{ enabled: boolean; error?: string }> {
  const gate = await requireRoutingAdmin()
  if (!gate.ok) return { enabled: MAILBOX_OWNER_PREFERENCE_DEFAULT, error: gate.error }
  const { data, error } = await createServiceClient()
    .from("brokerage_settings")
    .select("settings")
    .eq("brokerage_id", gate.brokerageId)
    .maybeSingle()
  if (error) return { enabled: MAILBOX_OWNER_PREFERENCE_DEFAULT, error: `Could not read the lead-routing settings: ${error.message}` }
  return { enabled: mailboxOwnerPreferenceFromSettings((data as { settings?: unknown } | null)?.settings) }
}

export async function setMailboxOwnerPreference(
  enabled: boolean,
): Promise<{ success: boolean; error?: string }> {
  const gate = await requireRoutingAdmin()
  if (!gate.ok) return { success: false, error: gate.error }
  if (typeof enabled !== "boolean") return { success: false, error: "The mailbox-owner switch is either on or off." }

  // Merged BY KEY through the one settings writer: every other settings key (and every other
  // lead_routing key) survives a concurrent save; the row is created if absent.
  const write = await mergeBrokerageSettings(createServiceClient(), gate.brokerageId, (settings) => {
    const current = settings.lead_routing
    const prior = (current && typeof current === "object" ? current : {}) as Record<string, unknown>
    return { lead_routing: { ...prior, [MAILBOX_OWNER_PREFERENCE_KEY]: enabled } }
  }, { policy: { type: "user", userId: gate.userId, reason: `mailbox-owner preference ${enabled ? "on" : "off"}` } })
  if (!write.ok) return { success: false, error: `Could not save the mailbox-owner switch: ${write.error}` }

  revalidatePath("/dashboard/settings")
  revalidatePath("/dashboard/admin/assignment-rules")
  return { success: true }
}

// ─── TERRITORY LEAD ROUTING (wave 159 round Y, lane Y5, gate G159-N11) ───────────────────────────────────────────────────────
// An agent's ZIP territory (Settings → Territories: a subscriber_service_areas row with agent_user_id) receives leads only once
// an admin APPROVES it here and sets its terms: the office it serves, its dates, its lead limit, its priority and a fallback
// agent. The terms are lead-routing POLICY, so they live beside the default method and the mailbox switch — behind the same
// gate (requireRoutingAdmin), written only through the one settings writer, VERSIONED as the tenant policy `territory_routing`
// (lib/kernel/tenant-policy.ts). The rung that honours them: lib/lead-assignment/tier-routing.ts territoryRung (leads) and
// lib/lead-assignment/contact-assignment.ts step 2c (contacts), both on rule-matcher.ts decideTerritoryAssignment.
// Validation here mirrors what the decider would refuse later, so a bad term is refused at the door, said in plain words:
// a team or brokerage territory, an office outside the tenant, an agent who works out of another office, a fallback who is the
// claimant, inactive, foreign or in another office. Tenant from the SESSION; every read tenant-pinned and error-read.

export interface TerritoryRoutingRow {
  claimId: string
  zipCode: string
  agentUserId: string
  agentName: string
  active: boolean
  terms: TerritoryRoutingTerms | null
}

export async function getTerritoryRoutingTerms(): Promise<{
  ok: boolean
  error?: string
  claims: TerritoryRoutingRow[]
  offices: Array<{ id: string; name: string }>
  agents: Array<{ userId: string; name: string }>
  unreadableTerms: number
}> {
  const empty = { claims: [] as TerritoryRoutingRow[], offices: [] as Array<{ id: string; name: string }>, agents: [] as Array<{ userId: string; name: string }>, unreadableTerms: 0 }
  const gate = await requireRoutingAdmin()
  if (!gate.ok) return { ok: false, error: gate.error, ...empty }
  const svc = createServiceClient()
  const [claimsRes, settingsRes, officesRes, agentsRes] = await Promise.all([
    svc.from("subscriber_service_areas").select("id, zip_code, agent_user_id, active").eq("brokerage_id", gate.brokerageId).order("zip_code", { ascending: true }),
    svc.from("brokerage_settings").select("settings").eq("brokerage_id", gate.brokerageId).maybeSingle(),
    svc.from("locations").select("id, name").eq("brokerage_id", gate.brokerageId),
    svc.from("agents").select("user_id, is_active").eq("brokerage_id", gate.brokerageId),
  ])
  const refused = claimsRes.error ?? settingsRes.error ?? officesRes.error ?? agentsRes.error
  if (refused) return { ok: false, error: `Territory routing could not be read: ${refused.message}`, ...empty }
  const agentUserIds = ((agentsRes.data ?? []) as Array<{ user_id: string | null; is_active: boolean | null }>).filter((a) => a.user_id && a.is_active !== false).map((a) => a.user_id as string)
  const { data: people, error: peopleError } = agentUserIds.length
    ? await svc.from("users").select("id, first_name, last_name").eq("brokerage_id", gate.brokerageId).in("id", agentUserIds)
    : { data: [], error: null }
  if (peopleError) return { ok: false, error: `Territory routing could not be read: ${peopleError.message}`, ...empty }
  const nameOf = new Map(((people ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null }>).map((u) => [u.id, `${u.first_name ?? ""} ${u.last_name ?? ""}`.trim() || "Unnamed agent"]))
  const policy = parseTerritoryRoutingPolicy(((settingsRes.data as { settings?: Record<string, unknown> } | null)?.settings ?? {})[TERRITORY_ROUTING_POLICY_KEY])
  const claims = ((claimsRes.data ?? []) as Array<{ id: string; zip_code: string; agent_user_id: string | null; active: boolean | null }>)
    .filter((c) => !!c.agent_user_id)
    .map((c) => ({ claimId: c.id, zipCode: c.zip_code, agentUserId: c.agent_user_id as string, agentName: nameOf.get(c.agent_user_id as string) ?? "An agent without an active seat", active: c.active !== false, terms: policy.claims[c.id] ?? null }))
  return {
    ok: true,
    claims,
    offices: ((officesRes.data ?? []) as Array<{ id: string; name: string | null }>).map((o) => ({ id: o.id, name: o.name?.trim() || "Unnamed office" })),
    agents: agentUserIds.map((userId) => ({ userId, name: nameOf.get(userId) ?? "Unnamed agent" })).sort((a, b) => a.name.localeCompare(b.name)),
    unreadableTerms: policy.invalid.length,
  }
}

export async function setTerritoryRoutingTerms(input: { claimId: string; terms: unknown | null; reason?: string | null }): Promise<{ success: boolean; error?: string }> {
  const gate = await requireRoutingAdmin()
  if (!gate.ok) return { success: false, error: gate.error }
  const svc = createServiceClient()
  const claimId = typeof input?.claimId === "string" ? input.claimId.trim() : ""
  if (!claimId) return { success: false, error: "Choose a territory." }
  const { data: claimRow, error: claimError } = await svc
    .from("subscriber_service_areas").select("id, zip_code, agent_user_id, active").eq("id", claimId).eq("brokerage_id", gate.brokerageId).maybeSingle()
  if (claimError) return { success: false, error: `That territory could not be read: ${claimError.message}` }
  if (!claimRow) return { success: false, error: "That territory is not in your brokerage." }
  const claim = claimRow as { id: string; zip_code: string; agent_user_id: string | null; active: boolean | null }
  if (!claim.agent_user_id) return { success: false, error: "Only an agent's territory routes leads to an agent — this is a team or brokerage territory." }

  let terms: TerritoryRoutingTerms | null = null
  if (input.terms !== null && input.terms !== undefined) {
    const parsed = parseTerritoryRoutingTerms(input.terms)
    if (!parsed.ok) return { success: false, error: parsed.error }
    terms = parsed.terms
    const { data: offices, error: officesError } = await svc.from("locations").select("id").eq("brokerage_id", gate.brokerageId)
    if (officesError) return { success: false, error: `Your offices could not be read: ${officesError.message}` }
    const officeIds = ((offices ?? []) as Array<{ id: string }>).map((o) => o.id)
    if (officeIds.length > 0 && !terms.officeId) return { success: false, error: "Choose the office this territory serves." }
    if (terms.officeId && !officeIds.includes(terms.officeId)) return { success: false, error: "That office is not in your brokerage." }
    if (terms.fallbackAgentUserId === claim.agent_user_id) return { success: false, error: "The fallback agent must be someone other than the territory's agent." }
    const people = [claim.agent_user_id, ...(terms.fallbackAgentUserId ? [terms.fallbackAgentUserId] : [])]
    const [agentsRes, usersRes] = await Promise.all([
      svc.from("agents").select("user_id, is_active, location_id").eq("brokerage_id", gate.brokerageId).in("user_id", people),
      svc.from("users").select("id, location_id").eq("brokerage_id", gate.brokerageId).in("id", people),
    ])
    if (agentsRes.error || usersRes.error) return { success: false, error: `Your agents could not be read: ${(agentsRes.error ?? usersRes.error)!.message}` }
    const { pickUserOffice } = await import("@/lib/kernel/resolve-user-office")
    const seat = (userId: string) => {
      const a = ((agentsRes.data ?? []) as Array<{ user_id: string; is_active: boolean | null; location_id: string | null }>).find((r) => r.user_id === userId)
      const u = ((usersRes.data ?? []) as Array<{ id: string; location_id: string | null }>).find((r) => r.id === userId)
      return a && a.is_active !== false ? { officeId: pickUserOffice(u?.location_id ?? null, a.location_id).locationId } : null
    }
    const claimant = seat(claim.agent_user_id)
    if (terms.eligible && !claimant) return { success: false, error: "That territory's agent has no active agent seat, so it cannot receive leads." }
    if (terms.officeId && claimant && claimant.officeId !== terms.officeId) return { success: false, error: "That agent works out of a different office than the one you chose." }
    if (terms.fallbackAgentUserId) {
      const fb = seat(terms.fallbackAgentUserId)
      if (!fb) return { success: false, error: "The fallback agent is not an active agent of your brokerage." }
      if (terms.officeId && fb.officeId !== terms.officeId) return { success: false, error: "The fallback agent works out of a different office than the territory serves." }
    }
  }

  const reason = typeof input.reason === "string" && input.reason.trim() ? input.reason.replace(/\s+/g, " ").trim().slice(0, 500) : "no reason given"
  const saved = terms
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId: gate.brokerageId, action: "tenant.territory.routing_terms", actor: { type: "user", userId: gate.userId }, subject: { type: "subscriber_service_area", id: claim.id }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { zip_code: claim.zip_code, eligible: saved?.eligible ?? false, removed: saved === null, priority: saved?.priority ?? null, lead_capacity: saved?.leadCapacity ?? null, reason } }, async () => {
    const write = await mergeBrokerageSettings(createServiceClient(), gate.brokerageId, (settings) => {
      const claims: Record<string, TerritoryRoutingTerms> = { ...parseTerritoryRoutingPolicy(settings[TERRITORY_ROUTING_POLICY_KEY]).claims }
      if (saved) claims[claim.id] = saved
      else delete claims[claim.id]
      return { [TERRITORY_ROUTING_POLICY_KEY]: { claims } }
    }, { policy: { type: "user", userId: gate.userId, reason } })
    if (!write.ok) return { success: false, error: `Could not save the territory's routing terms: ${write.error}` }
    revalidatePath("/dashboard/settings/territories")
    return { success: true }
  })
}
