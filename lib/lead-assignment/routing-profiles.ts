// lib/lead-assignment/routing-profiles.ts
// ─────────────────────────────────────────────────────────────────────────────
// The agent facts the EXPERTISE and GEOGRAPHIC assignment methods route on.
//
// Both were `pool[0]` until the assignment methods were made real, so neither
// had ever needed data. They do now, and it already exists:
//
//   agents.specializations   the expertise tags an agent sets on their profile
//   farm_territories         the ZIP farms a brokerage assigns to an agent
//                            (agent_id, zip_codes[], is_active) — the real farm
//                            table, not a column invented for routing
//
// One loader, used by Engine 2 and by the contact resolver, so the two cannot
// come to different conclusions about the same agent.

import type { createServiceClient } from "@/lib/supabase/service"
import {
  toRoutingProfiles, ROUTING_PROFILE_COLUMNS, type AgentProfileForRouting,
  territoryZip, parseTerritoryRoutingPolicy, TERRITORY_ROUTING_POLICY_KEY, TERRITORY_OPEN_LEAD_STATES,
  type TerritoryClaimFacts, type TerritoryPersonFacts,
} from "./rule-matcher"
import { pickUserOffice } from "@/lib/kernel/resolve-user-office"

export async function loadRoutingProfiles(
  supabase: ReturnType<typeof createServiceClient>,
  brokerageId: string,
  pool: string[],
): Promise<Record<string, AgentProfileForRouting>> {
  if (pool.length === 0) return {}

  const [agentsRes, farmsRes] = await Promise.all([
    supabase
      .from("agents")
      .select(ROUTING_PROFILE_COLUMNS)
      .eq("brokerage_id", brokerageId)
      .in("id", pool),
    supabase
      .from("farm_territories")
      .select("agent_id, zip_codes")
      .eq("brokerage_id", brokerageId)
      .eq("is_active", true)
      .in("agent_id", pool),
  ])

  // A REFUSED READ IS NOT "THIS AGENT FARMS NOTHING". Both results were being taken as
  // `.data ?? []`, which collapses two opposite facts into one: an agent with no territory
  // and a territory table that could not be read. Downstream, rule-matcher.ts:238 finds no
  // agent covering the ZIP, reports `geo_based_no_match`, and the lead falls through to
  // capacity — a correct-looking assignment made on data nobody actually saw, stamped into
  // assignment_log.routing_reason as though geography had been consulted.
  //
  // These reads are on the SERVICE client, so RLS cannot refuse them: an error here is a
  // genuine fault (schema, transport), never a normal denial. Throwing is therefore loud
  // without being noisy, and it is the only way the caller can tell the two cases apart.
  if (agentsRes.error) {
    throw new Error(`Routing profiles unavailable — agents read refused: ${agentsRes.error.message}`)
  }
  if (farmsRes.error) {
    throw new Error(`Routing profiles unavailable — farm_territories read refused: ${farmsRes.error.message}`)
  }

  // An agent can farm more than one territory; the ZIPs union.
  const zipsByAgent = new Map<string, string[]>()
  for (const f of (farmsRes.data ?? []) as Array<{ agent_id: string | null; zip_codes: string[] | null }>) {
    if (!f.agent_id) continue
    const existing = zipsByAgent.get(f.agent_id) ?? []
    zipsByAgent.set(f.agent_id, [...existing, ...(f.zip_codes ?? [])])
  }

  return toRoutingProfiles(
    ((agentsRes.data ?? []) as Array<{ id: string; specializations?: string[] | null; location_id?: string | null; languages?: string[] | null }>)
      .map((a) => ({ ...a, zip_codes: zipsByAgent.get(a.id) ?? null })),
  )
}

// ─── TERRITORY ROUTING FACTS (wave 159 round Y, lane Y5, G159-N11) ──────────────────────────────────────────────────────────
// The facts decideTerritoryAssignment (./rule-matcher) decides on, for ONE ZIP: the tenant's ACTIVE agent-grain claims on it
// (subscriber_service_areas — Settings → Territories), the admin's terms for each (brokerage_settings.settings.territory_routing),
// and, for each claimant and fallback agent, their agents row, office (pickUserOffice: the person's office, then the agent
// row's), routing-pool membership and open-lead count. Ids and counts only — no name is read. Every read is tenant-pinned and
// error-read: a refused read is returned as a refusal, never as "no territory".

export type TerritoryClaimFactsResult =
  | { ok: true; zip: string | null; claims: TerritoryClaimFacts[] }
  | { ok: false; error: string }

export async function loadTerritoryClaimFacts(
  supabase: { from: (table: string) => any },
  brokerageId: string,
  zipInput: string | null | undefined,
  pool: { agentIds?: string[] | null; teamId?: string | null } = {},
): Promise<TerritoryClaimFactsResult> {
  const zip = territoryZip(zipInput)
  if (!zip) return { ok: true, zip: null, claims: [] }

  const { data: rows, error: rowsError } = await supabase
    .from("subscriber_service_areas")
    .select("id, agent_user_id, zip_code, active")
    .eq("brokerage_id", brokerageId)
    .eq("zip_code", zip)
    .eq("active", true)
  if (rowsError) return { ok: false, error: `territories could not be read (${rowsError.message})` }
  const claimRows = ((rows ?? []) as Array<{ id: string; agent_user_id: string | null }>).filter((r) => !!r.agent_user_id)
  if (claimRows.length === 0) return { ok: true, zip, claims: [] }

  const { data: settingsRow, error: settingsError } = await supabase
    .from("brokerage_settings")
    .select("settings")
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (settingsError) return { ok: false, error: `the territory routing terms could not be read (${settingsError.message})` }
  const policy = parseTerritoryRoutingPolicy(((settingsRow as { settings?: Record<string, unknown> } | null)?.settings ?? {})[TERRITORY_ROUTING_POLICY_KEY])

  const people = [...new Set(claimRows.flatMap((r) => [r.agent_user_id as string, policy.claims[r.id]?.fallbackAgentUserId ?? null]).filter((u): u is string => !!u))]
  const [agentsRes, usersRes] = await Promise.all([
    supabase.from("agents").select("id, user_id, is_active, location_id, team_id").eq("brokerage_id", brokerageId).in("user_id", people),
    supabase.from("users").select("id, location_id").eq("brokerage_id", brokerageId).in("id", people),
  ])
  if (agentsRes.error) return { ok: false, error: `the territory agents could not be read (${agentsRes.error.message})` }
  if (usersRes.error) return { ok: false, error: `the territory agents' offices could not be read (${usersRes.error.message})` }
  const agentByUser = new Map<string, { id: string; is_active: boolean | null; location_id: string | null; team_id: string | null }>()
  for (const a of (agentsRes.data ?? []) as Array<{ id: string; user_id: string | null; is_active: boolean | null; location_id: string | null; team_id: string | null }>) {
    if (a.user_id && !agentByUser.has(a.user_id)) agentByUser.set(a.user_id, a)
  }
  const userOffice = new Map(((usersRes.data ?? []) as Array<{ id: string; location_id: string | null }>).map((u) => [u.id, u.location_id]))

  // Open leads, only for agents a lead limit applies to. A bounded id read (limit + 1) — a count that could not be read is
  // null, and a limit judged on null fails CLOSED (the decider treats it as at the limit).
  const limitOf = new Map<string, number>()
  for (const r of claimRows) {
    const t = policy.claims[r.id]
    if (!t || t.leadCapacity === null) continue
    for (const u of [r.agent_user_id as string, t.fallbackAgentUserId]) {
      const a = u ? agentByUser.get(u) : undefined
      if (a) limitOf.set(a.id, Math.max(limitOf.get(a.id) ?? 0, t.leadCapacity))
    }
  }
  const openLeads = new Map<string, number | null>()
  for (const [agentId, limit] of limitOf) {
    const { data, error } = await supabase
      .from("leads")
      .select("id")
      .eq("brokerage_id", brokerageId)
      .eq("agent_id", agentId)
      .in("lifecycle_state", [...TERRITORY_OPEN_LEAD_STATES])
      .limit(limit + 1)
    openLeads.set(agentId, error ? null : ((data ?? []) as unknown[]).length)
  }

  const factsOf = (userId: string | null): TerritoryPersonFacts | null => {
    if (!userId) return null
    const a = agentByUser.get(userId)
    if (!a) return { agentId: null, active: false, officeId: null, inPool: false, openLeads: null }
    const inPool = pool.agentIds ? pool.agentIds.includes(a.id) : pool.teamId ? a.team_id === pool.teamId : true
    return {
      agentId: a.id,
      active: a.is_active !== false,
      officeId: pickUserOffice(userOffice.get(userId) ?? null, a.location_id).locationId,
      inPool,
      openLeads: openLeads.has(a.id) ? openLeads.get(a.id)! : 0,
    }
  }
  const claims: TerritoryClaimFacts[] = claimRows.map((r) => {
    const terms = policy.claims[r.id] ?? null
    return { claimId: r.id, terms, claimant: factsOf(r.agent_user_id)!, fallback: factsOf(terms?.fallbackAgentUserId ?? null) }
  })
  return { ok: true, zip, claims }
}
