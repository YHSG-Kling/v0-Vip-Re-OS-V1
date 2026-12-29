// lib/kernel/org-recipients.ts
//
// TIER-SAFE ORG RECIPIENTS — who receives a brokerage-level red-flag / report. In a team, brokerage, or
// multi-location org that's the broker/admin/compliance staff. In a SOLO-agent subscription there is no
// separate broker — the one-person shop's brokerage row carries the brokerage name, but the human is the
// agent themselves — so the report must reach the SOLO AGENT, not fall into a void because no
// broker/admin user exists. This resolves the right recipients regardless of tier: staff when present,
// the active agents (the solo owner) as the fallback, so a red-flag is NEVER silently dropped for a solo.
//
// ── WAVE 159 (lane 159A4, §7.2): THE RECORD'S OFFICE, NOT EVERY BROKER OF THE TENANT ─────────────────────
// At least ten crons and handlers picked their recipients as "users of this tenant whose user_type is on a
// roster, limit(n)", with no order: in a multi-office tenant one office's broker was told about another
// office's agent, and — because limit(n) cut an unordered list — the right office's broker could be the one
// left out. The owner's rule (2026-12-03, verbatim: "owners should be tenant wide and brokers should be per
// location") is already the record gates' scope (lib/kernel/resolve-user-office.ts resolveHierarchyScope via
// resolveRecordGateScope); this resolver now asks THAT rule in reverse — whose scope holds the record? — rather
// than writing a second one:
//   · a tenant with fewer than two ACTIVE offices has nothing to narrow (resolveRecordGateScope's own
//     precondition): every staff seat of `roles`, as before — now in a stable order (created_at, id);
//   · otherwise a seat receives it when its hierarchy scope is tenant-wide (a tenant leadership grant — the
//     owner), when the record sits in its scope (the record's office: its managing broker, an office leadership
//     grant, a roster admin pinned to that office; the record's team: its leader or a team grant), or when it is
//     the compliance officer and `roles` names them (tenant-wide oversight, read-only);
//   · an alert no seat in scope can receive goes to the tenant's owner seat (`broker_owner`) — never to another
//     office's broker;
//   · ordered: the record office's managing broker, then the rest of the record's scope, then the tenant-wide
//     seats, then the owner fallback — each by created_at, id — and only then cut to `limit`.
// A refused read never widens: the office structure unreadable → nobody (logged); the record's office
// unreadable → only the tenant-wide seats. The tenant is always the caller's (a cron's row, a session's tenant).

import { createServiceClient } from "@/lib/supabase/service"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"
import { resolveHierarchyScope, resolveRecordOffice, recordInScope, type ScopeMembership } from "@/lib/kernel/resolve-user-office"

type Svc = ReturnType<typeof createServiceClient>

/**
 * Staff roles that receive brokerage-level reports when the org has them: the tenant's OPERATIONAL
 * admin class (CLAUDE.md §4 — spread the Set, never restate it) minus `team_lead` by NAMED
 * subtraction, because a team is a mini brokerage that sees only its own board and a brokerage-level
 * red-flag is the brokerage's. Wave 141K found the old hand-typed list omitted `broker_owner`, so a
 * brokerage whose only staff seat was its owner fell through to the solo fallback and the owner was
 * reached as "an agent" (or not at all when they hold no agents row).
 */
export const ORG_STAFF_ROLES: readonly string[] = Object.freeze([...TENANT_ADMIN_USER_TYPES].filter((r) => r !== "team_lead"))

/** The record an alert is ABOUT — any of its anchors (agents.id, users.id, its office, its team). */
export interface OrgRecipientRecord {
  agentId?: string | null
  userId?: string | null
  locationId?: string | null
  teamId?: string | null
}

/** A roster large enough for any tenant's staff — the order and the cut happen AFTER the scope is applied. */
const ROSTER_READ_CAP = 500

const byAge = (a: { created_at?: string | null; id: string }, b: { created_at?: string | null; id: string }) =>
  String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")) || a.id.localeCompare(b.id)

/**
 * Resolve the USER ids that should receive a brokerage-level red-flag/report. Broker/admin/compliance
 * staff when present; otherwise the brokerage's active agents (the solo owner) unless `soloFallback: false`.
 * With `record`, a multi-office tenant's alert reaches the seats whose scope holds that record (see above).
 * Never throws.
 */
export async function resolveOrgRecipients(
  svc: Svc,
  brokerageId: string,
  opts: { limit?: number; roles?: readonly string[]; record?: OrgRecipientRecord | null; soloFallback?: boolean } = {},
): Promise<string[]> {
  const limit = opts.limit ?? 10
  const roles = opts.roles ?? ORG_STAFF_ROLES
  try {
    const { data: staff, error: staffErr } = await svc.from("users").select("id, user_type, location_id, created_at").eq("brokerage_id", brokerageId).in("user_type", roles as string[]).limit(ROSTER_READ_CAP)
    if (staffErr) { console.error(`[org-recipients] staff roster unreadable for ${brokerageId}: ${staffErr.message}`); return [] }
    const seats = ((staff ?? []) as OrgRecipientSeat[]).filter((u) => !!u.id)

    if (seats.length > 0) return scopeOrgRecipients(svc, brokerageId, seats, { record: opts.record ?? null, limit })

    if (opts.soloFallback === false) return []
    // SOLO fallback — no staff, so the report goes to the agent(s) who run this brokerage.
    const { data: agents } = await svc.from("agents").select("user_id").eq("brokerage_id", brokerageId).eq("is_active", true).not("user_id", "is", null).limit(limit)
    return Array.from(new Set(((agents ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((x): x is string => !!x)))
  } catch (err) {
    console.error(`[org-recipients] recipients unresolved for ${brokerageId}: ${err instanceof Error ? err.message : String(err)}`)
    return []
  }
}

/** A candidate seat: a users row of the tenant, read with the columns the scope needs. */
export interface OrgRecipientSeat { id: string; user_type?: string | null; location_id?: string | null; created_at?: string | null }

/**
 * THE RECORD-ANCHORED HALF, for a caller that reads its own candidate roster (`users` of the tenant whose user_type is on
 * its role tier — select `id, user_type, location_id, created_at`, the WHOLE roster, never a limit(n) that cuts before the
 * scope does). Returns the seats that hold `record` in scope, in delivery order, cut to `limit`. See the header.
 */
export async function scopeOrgRecipients(
  svc: Svc,
  brokerageId: string,
  candidates: readonly OrgRecipientSeat[] | null | undefined,
  opts: { record?: OrgRecipientRecord | null; limit?: number } = {},
): Promise<string[]> {
  const seats = [...(candidates ?? [])].filter((s) => !!s?.id).sort(byAge)
  if (seats.length === 0) return []
  try {
    return (await scopeSeatsToRecord(svc, brokerageId, seats, opts.record ?? null)).slice(0, opts.limit ?? 10)
  } catch (err) {
    console.error(`[org-recipients] recipients unresolved for ${brokerageId}: ${err instanceof Error ? err.message : String(err)}`)
    return []
  }
}

/** Which of `seats` (already ordered) hold the record in scope, in delivery order. */
async function scopeSeatsToRecord(
  svc: Svc,
  brokerageId: string,
  seats: OrgRecipientSeat[],
  record: OrgRecipientRecord | null,
): Promise<string[]> {
  const { data: officeRows, error: officeErr } = await svc.from("locations").select("id, status, managing_broker_user_id").eq("brokerage_id", brokerageId).limit(ROSTER_READ_CAP)
  if (officeErr) { console.error(`[org-recipients] offices unreadable for ${brokerageId} — nobody notified rather than every office: ${officeErr.message}`); return [] }
  const offices = ((officeRows ?? []) as Array<{ id: string; status?: string | null; managing_broker_user_id?: string | null }>).filter((o) => (o.status ?? "active") === "active")
  // Nothing to narrow (resolveRecordGateScope's precondition): every staff seat, in order.
  if (offices.length < 2) return [...new Set(seats.map((s) => s.id))]

  const [teamsRes, grantsRes] = await Promise.all([
    svc.from("teams").select("id, location_id, team_lead_id, deleted_at").eq("brokerage_id", brokerageId).limit(ROSTER_READ_CAP),
    svc.from("organization_members").select("user_id, scope_kind, location_id, team_id, access_level, revoked_at").eq("brokerage_id", brokerageId).eq("access_level", "leadership").limit(ROSTER_READ_CAP * 4),
  ])
  if (teamsRes.error || grantsRes.error) {
    console.error(`[org-recipients] office structure unreadable for ${brokerageId} — nobody notified rather than every office: ${(teamsRes.error ?? grantsRes.error)?.message}`)
    return []
  }
  const teams = ((teamsRes.data ?? []) as Array<{ id: string; location_id: string | null; team_lead_id: string | null; deleted_at: string | null }>).filter((t) => !t.deleted_at)
  const grants = ((grantsRes.data ?? []) as Array<ScopeMembership & { user_id: string }>).filter((g) => !g.revoked_at)
  const teamOffice = Object.fromEntries(teams.map((t) => [t.id, t.location_id]))
  const officeIds = offices.map((o) => o.id)

  // The record's office and team, by the record gates' precedence (its own office, its team's, its agent's).
  let rec: { locationId: string | null; teamId: string | null; ownerUserId: string | null } | null = null
  // A PRESENCE test (does the record name anything to place it by?) — never an id of one class standing in for another.
  const namesAnything = !!record && [record.agentId, record.userId, record.locationId, record.teamId].some((v) => !!v)
  if (record && namesAnything) {
    let ownerUserId = record.userId ?? null
    let locationId = record.locationId ?? null
    let teamId = record.teamId ?? null
    if (record.userId && !record.agentId && !locationId) {
      const { data: u, error: uErr } = await svc.from("users").select("location_id, team_id").eq("id", record.userId).eq("brokerage_id", brokerageId).maybeSingle()
      if (uErr) console.error(`[org-recipients] the record's person is unreadable — only tenant-wide seats are told: ${uErr.message}`)
      else { locationId = (u as { location_id?: string | null } | null)?.location_id ?? null; teamId = teamId ?? (u as { team_id?: string | null } | null)?.team_id ?? null }
    }
    const office = await resolveRecordOffice(svc, brokerageId, { locationId, teamId, agentId: record.agentId ?? null })
    if (!office.ok) console.error(`[org-recipients] the record's office is unreadable — only tenant-wide seats are told: ${office.error}`)
    else {
      if (record.agentId && !ownerUserId) {
        const { data: a, error: aErr } = await svc.from("agents").select("user_id").eq("id", record.agentId).eq("brokerage_id", brokerageId).maybeSingle()
        // A refused read leaves the owner unknown (they are not added as "their own" recipient) — said, never silent.
        if (aErr) console.error(`[org-recipients] the record's agent is unreadable — its owner is not resolved: ${aErr.message}`)
        ownerUserId = (a as { user_id?: string | null } | null)?.user_id ?? null
      }
      rec = { locationId: office.locationId, teamId: office.teamId, ownerUserId }
    }
  }

  const managingBrokerOfRecordOffice = rec?.locationId ? offices.find((o) => o.id === rec!.locationId)?.managing_broker_user_id ?? null : null
  const ranked: Array<{ id: string; rank: number; order: number }> = []
  seats.forEach((s, order) => {
    const type = String(s.user_type ?? "")
    const scope = resolveHierarchyScope({
      userId: s.id, userType: type, tier: null, officeIds, pinnedLocationId: s.location_id ?? null,
      memberships: grants.filter((g) => g.user_id === s.id),
      ledTeamIds: teams.filter((t) => t.team_lead_id === s.id).map((t) => t.id),
      managedOfficeIds: offices.filter((o) => o.managing_broker_user_id === s.id).map((o) => o.id),
      teamOffice,
    })
    if (rec && scope.kind !== "tenant" && recordInScope(scope, { locationId: rec.locationId, teamId: rec.teamId, ownWork: false })) {
      ranked.push({ id: s.id, rank: s.id === managingBrokerOfRecordOffice ? 0 : 1, order })
    } else if (scope.kind === "tenant") {
      ranked.push({ id: s.id, rank: 2, order })
    } else if (type === "compliance_officer") {
      ranked.push({ id: s.id, rank: 2, order }) // tenant-wide oversight, read-only — only when the caller's roles name them
    }
  })
  if (ranked.length === 0) {
    // No seat holds it in scope: the tenant's owner seat — never another office's broker.
    seats.forEach((s, order) => { if (String(s.user_type ?? "") === "broker_owner") ranked.push({ id: s.id, rank: 3, order }) })
    if (ranked.length === 0) console.warn(`[org-recipients] no seat of ${brokerageId} holds this record in scope and no owner seat exists — nobody notified`)
  }
  ranked.sort((a, b) => a.rank - b.rank || a.order - b.order)
  return [...new Set(ranked.map((r) => r.id))]
}

/**
 * The record an alert is about, from the (entity_type, entity_id) a notification already carries — so a caller that names
 * its entity is routed to that record's office without restating the lookup. Tenant-pinned; an unknown type or a refused
 * read is `null` (the tenant-wide seats only — narrower, never wider).
 */
export async function orgRecipientRecordForEntity(svc: Svc, brokerageId: string, entityType: string | null | undefined, entityId: string | null | undefined): Promise<OrgRecipientRecord | null> {
  if (!entityType || !entityId) return null
  if (entityType === "user") return { userId: entityId }
  if (entityType === "agent") return { agentId: entityId }
  const table = ({ transaction: "transactions", offer: "offers", closing_disclosure_agreement: "closing_disclosure_agreement", contact: "contacts", listing: "listings" } as Record<string, string>)[entityType]
  if (!table) return null
  const cols = table === "contacts" || table === "listings" ? "agent_id, team_id, location_id" : "agent_id"
  const { data, error } = await svc.from(table).select(cols).eq("id", entityId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) { console.error(`[org-recipients] ${entityType} ${entityId} unreadable — only tenant-wide seats are told: ${error.message}`); return null }
  const row = data as { agent_id?: string | null; team_id?: string | null; location_id?: string | null } | null
  if (!row) return null
  return { agentId: row.agent_id ?? null, teamId: row.team_id ?? null, locationId: row.location_id ?? null }
}
