"use server"

/**
 * app/dashboard/settings/offices/actions.ts — the EXPLICIT membership door (wave 150, lane 150C, contract C34).
 * ─────────────────────────────────────────────────────────────────────────────
 * Places a person of THIS workspace in an office (and optionally one of its teams), or makes them that office's
 * head. Every rule is the hierarchy's own, checked against the GRANTER:
 *   · the tenant is the SESSION's (users.brokerage_id of the signed-in user) — never a form field;
 *   · the granter must SEE the office (lib/kernel/resolve-user-office.ts resolveViewerHierarchy) — an office head
 *     places people into their own office only; nobody below leadership places anyone;
 *   · OFFICE LEADERSHIP may only be granted by someone holding TENANT leadership (the aggregated view) — an office
 *     head cannot mint a second head, and a user_type never stands in for the grant;
 *   · the person must already sit in this workspace (provisionTenantStructure refuses anyone else — moving a person
 *     between workspaces is the consented transfer rail's job, never a name match);
 *   · the office's own seat ownership is enforced (lib/kernel/seat-usage.ts locationSeatGate).
 * Evidence: the membership row carries granted_by_user_id + source 'admin_grant' + evidence, and the placement's
 * outcome is evidenced / routed by provisionTenantStructure (seat_provisioning). Fail closed on every read.
 *
 * revokeOfficeMembershipAction (integrator, wave 150 — the census found revoked_at read by the hierarchy answer and
 * written by nobody): the grant's twin. The same granter scope that may PLACE a person in an office may REMOVE them
 * from it; an office head's own leadership grant is revoked only by tenant leadership. The row is never deleted — it is
 * stamped revoked_at / revoked_by_user_id (the audit stays) and the write is count-checked and ledgered.
 */

import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { resolveViewerHierarchy } from "@/lib/kernel/resolve-user-office"
import { provisionTenantStructure, MEMBERSHIP_ACCESS_LEVELS } from "@/lib/kernel/tenant-creation"

const BACK = "/dashboard/settings/offices"
const done = (key: "placed" | "error", msg: string) => `${BACK}?${key}=${encodeURIComponent(msg.slice(0, 240))}`

export async function grantOfficeMembershipAction(formData: FormData): Promise<void> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  const brokerageId = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (meErr || !brokerageId) redirect(done("error", meErr ? `Your workspace could not be read (${meErr.message}).` : "You are not a member of a workspace."))

  const memberId = String(formData.get("memberId") ?? "").trim()
  const locationId = String(formData.get("locationId") ?? "").trim()
  const teamId = String(formData.get("teamId") ?? "").trim() || null
  const access = String(formData.get("access") ?? "member").trim()
  // MOVE vs ADD (wave 151, lane 151A): "move" ends the person's other office placements (seat reassignment); the default
  // adds a placement and keeps the others (a person may hold several memberships).
  const reassign = String(formData.get("move") ?? "") === "1"
  if (!memberId || !locationId) redirect(done("error", "Choose a person and an office."))
  if (!(MEMBERSHIP_ACCESS_LEVELS as readonly string[]).includes(access)) redirect(done("error", "Unknown access level."))

  const granter = await resolveViewerHierarchy(svc, { userId: user.id, brokerageId })
  if (!granter.ok) redirect(done("error", `Your access could not be checked (${granter.error}) — nothing was changed.`))
  const scope = granter.scope
  if (!scope.aggregate && !scope.locationIds.includes(locationId)) redirect(done("error", "You can only place people in an office you lead."))
  if (teamId && !scope.aggregate && !scope.teamIds.includes(teamId)) redirect(done("error", "You can only place people in a team you lead."))
  if (access === "leadership" && !scope.aggregate) redirect(done("error", "Only the brokerage's leadership can name an office head."))

  const { data: person, error: personErr } = await svc.from("users").select("id, user_type, location_id").eq("id", memberId).eq("brokerage_id", brokerageId).maybeSingle()
  if (personErr) redirect(done("error", `That person could not be read (${personErr.message}) — nothing was changed.`))
  const row = person as { id: string; user_type: string | null; location_id: string | null } | null
  if (!row) redirect(done("error", "That person is not a member of this workspace."))
  if (!scope.aggregate && row.location_id && !scope.locationIds.includes(row.location_id)) redirect(done("error", "That person works out of another office — ask the brokerage's leadership to move them."))
  // A MOVE ends placements in offices the granter may not see; only the aggregated view may do that.
  if (reassign && !scope.aggregate) redirect(done("error", "Only the brokerage's leadership can move a person between offices — you can add them to an office you lead."))

  const { data: tenant, error: tierErr } = await svc.from("brokerages").select("plan_tier, name").eq("id", brokerageId).maybeSingle()
  if (tierErr || !tenant) redirect(done("error", "Your workspace's plan could not be read — nothing was changed."))
  const t = tenant as { plan_tier: string | null; name: string | null }

  const rec = await provisionTenantStructure(svc, {
    brokerageId, tier: t.plan_tier ?? "", ownerUserId: user.id, brokerageName: t.name ?? "", actorUserId: user.id,
    source: "admin_grant", evidence: { granted_via: "settings_offices", granter_scope: scope.kind, mode: reassign ? "move" : "add" },
    input: { members: [{ existingUserId: row.id, userType: row.user_type ?? "agent", locationId, teamId, officeLeadership: access === "leadership", reassign }] },
  })
  revalidatePath(BACK)
  if (!rec.complete) redirect(done("error", rec.errors.join("; ") || "The placement was refused."))
  const moved = rec.revoked ? ` ${rec.revoked} earlier placement${rec.revoked === 1 ? "" : "s"} ended.` : ""
  redirect(done("placed", (access === "leadership" ? "Office head named." : reassign ? "Moved to this office." : "Placed in the office.") + moved))
}

export async function revokeOfficeMembershipAction(formData: FormData): Promise<void> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) redirect("/login")

  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id").eq("id", user.id).maybeSingle()
  const brokerageId = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (meErr || !brokerageId) redirect(done("error", meErr ? `Your workspace could not be read (${meErr.message}).` : "You are not a member of a workspace."))

  const membershipId = String(formData.get("membershipId") ?? "").trim()
  if (!membershipId) redirect(done("error", "Choose a placement to remove."))

  const granter = await resolveViewerHierarchy(svc, { userId: user.id, brokerageId })
  if (!granter.ok) redirect(done("error", `Your access could not be checked (${granter.error}) — nothing was changed.`))
  const scope = granter.scope

  // The membership must be THIS tenant's and still active; its scope must sit inside the granter's.
  const { data: m, error: mErr } = await svc.from("organization_members")
    .select("id, user_id, scope_kind, location_id, team_id, access_level")
    .eq("id", membershipId).eq("brokerage_id", brokerageId).is("revoked_at", null).maybeSingle()
  if (mErr) redirect(done("error", `That placement could not be read (${mErr.message}) — nothing was changed.`))
  const row = m as { id: string; user_id: string; scope_kind: string; location_id: string | null; team_id: string | null; access_level: string } | null
  if (!row) redirect(done("error", "That placement is not active in this workspace."))
  if (row.scope_kind === "tenant") redirect(done("error", "Workspace-level leadership is not removed here — it belongs to the brokerage's owner settings."))
  if (!scope.aggregate) {
    if (row.scope_kind === "location" && (!row.location_id || !scope.locationIds.includes(row.location_id))) redirect(done("error", "You can only remove people from an office you lead."))
    if (row.scope_kind === "team" && (!row.team_id || !scope.teamIds.includes(row.team_id))) redirect(done("error", "You can only remove people from a team you lead."))
    if (row.access_level === "leadership") redirect(done("error", "Only the brokerage's leadership can remove an office head."))
  }

  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const nowIso = new Date().toISOString()
  const result = await withActionLedger(
    {
      brokerageId, action: "office.membership.revoke", actor: { type: "user", userId: user.id },
      subject: { type: "organization_member", id: row.id }, reasonCode: "HUMAN_REQUESTED", systemSource: "settings_offices",
      reasonDetail: `removed a ${row.scope_kind} ${row.access_level} placement (granter scope ${scope.kind})`,
      riskClass: "OPERATIONAL", cycle: `office_membership_revoke:${row.id}`,
      detail: { membership_id: row.id, member_user_id: row.user_id, scope_kind: row.scope_kind, location_id: row.location_id, team_id: row.team_id, access_level: row.access_level },
    },
    async () => {
      const { data, error } = await svc.from("organization_members")
        .update({ revoked_at: nowIso, revoked_by_user_id: user.id, updated_at: nowIso })
        .eq("id", row.id).eq("brokerage_id", brokerageId).is("revoked_at", null)
        .select("id")
      if (error) return { n: 0, error: error.message as string }
      return { n: (data ?? []).length, error: null as string | null }
    },
    {
      settle: (r) => r.n === 1 ? { status: "executed", outcome: "office_membership_revoked", costUsd: null } : { status: "failed", outcome: "revocation_matched_nothing", error: r.error ?? "0 rows matched" },
      // A refused ledger claim is NOT a replay: say which it was (the evidence census reads this hook).
      replay: (claim) => ({ n: 0, error: claim.kind === "refused" ? `the removal could not be recorded on the action ledger (${claim.error}) — nothing was changed` : "this removal was already recorded" }),
    },
    { client: svc },
  )
  revalidatePath(BACK)
  if (result.n !== 1) redirect(done("error", `Not removed — ${result.error ?? "the placement changed underneath you"}`))
  redirect(done("placed", "Removed from the office."))
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// THE ASSIGNMENT EDITOR (wave 159 round QZ, lane QC1 — gate QZ31: "two+ of each role concurrently, actual assignment editing,
// server writes"). Who covers which desk in which office or team — several holders per role, primary and backup, effective
// dates — through the kernel's ONE store (lib/kernel/tenant-creation.ts assignScopedResponsibility / endScopedResponsibility; the
// reader, listResponsibilityHolders, is lib/kernel/resolve-user-office.ts — on the person's active scope membership). The SAME granter rule as placing a person above: the
// tenant is the SESSION's; whole-brokerage assignments need tenant leadership (the aggregated view); an office head assigns in
// the offices they lead, a team lead in the teams they lead. The tenant admin roster only (TENANT_ADMIN_USER_TYPES). Results
// are returned (the hub renders them), never redirected; every write is ledgered (LAW 5).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════════

type EditorGate = { ok: true; userId: string; brokerageId: string; svc: ReturnType<typeof createServiceClient>; scope: { aggregate: boolean; locationIds: string[]; teamIds: string[]; kind: string } } | { ok: false; error: string }

async function requireAssignmentEditor(): Promise<EditorGate> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false, error: "Unauthenticated" }
  const svc = createServiceClient()
  const { data: me, error: meErr } = await svc.from("users").select("brokerage_id, user_type").eq("id", user.id).maybeSingle()
  if (meErr) return { ok: false, error: `Your workspace could not be read (${meErr.message}).` }
  const brokerageId = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
  if (!brokerageId) return { ok: false, error: "You are not a member of a workspace." }
  const { isAdminOrBroker } = await import("@/lib/auth/resolve-user-role")
  if (!isAdminOrBroker({ user_type: (me as { user_type?: string | null }).user_type ?? null })) return { ok: false, error: "Assignments are edited by your broker, brokerage admins, team leads and the compliance officer." }
  const granter = await resolveViewerHierarchy(svc, { userId: user.id, brokerageId })
  if (!granter.ok) return { ok: false, error: `Your access could not be checked (${granter.error}) — nothing was changed.` }
  return { ok: true, userId: user.id, brokerageId, svc, scope: granter.scope }
}

function scopeRefusal(scope: { aggregate: boolean; locationIds: string[]; teamIds: string[] }, s: { scope: string; locationId: string | null; teamId: string | null }): string | null {
  if (scope.aggregate) return null
  if (s.scope === "tenant") return "Only the brokerage's leadership assigns work across the whole brokerage."
  if (s.scope === "location" && (!s.locationId || !scope.locationIds.includes(s.locationId))) return "You can only assign work in an office you lead."
  if (s.scope === "team" && (!s.teamId || !scope.teamIds.includes(s.teamId))) return "You can only assign work in a team you lead."
  return null
}

export interface AssignResponsibilityInput {
  userId: string
  role: string
  standing: string
  scope: string
  locationId?: string | null
  teamId?: string | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
}

export async function assignResponsibilityAction(input: AssignResponsibilityInput): Promise<{ ok: true; created: boolean } | { ok: false; error: string }> {
  const g = await requireAssignmentEditor()
  if (!g.ok) return g
  const target = { scope: String(input?.scope ?? ""), locationId: input?.locationId ? String(input.locationId) : null, teamId: input?.teamId ? String(input.teamId) : null }
  const refused = scopeRefusal(g.scope, target)
  if (refused) return { ok: false, error: refused }
  const { assignScopedResponsibility } = await import("@/lib/kernel/tenant-creation")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const r = await withActionLedger<{ ok: true; membershipId: string; created: boolean } | { ok: false; error: string }>(
    { brokerageId: g.brokerageId, action: "tenant.responsibility.assign", actor: { type: "user", userId: g.userId },
      subject: { type: "user", id: String(input?.userId ?? "") || null, ref: `${input?.role}:${target.scope}` }, reasonCode: "HUMAN_REQUESTED", systemSource: "settings_business_admin",
      reasonDetail: `assigned ${input?.role} (${input?.standing}) at ${target.scope} scope (granter scope ${g.scope.kind})`, riskClass: "OPERATIONAL",
      detail: { member_user_id: input?.userId ?? null, role: input?.role ?? null, standing: input?.standing ?? null, scope_kind: target.scope, location_id: target.locationId, team_id: target.teamId, effective_from: input?.effectiveFrom ?? null, effective_to: input?.effectiveTo ?? null } },
    () => assignScopedResponsibility(g.svc, { brokerageId: g.brokerageId, userId: String(input?.userId ?? ""), role: String(input?.role ?? ""), standing: String(input?.standing ?? ""), scope: target.scope, locationId: target.locationId, teamId: target.teamId, effectiveFrom: input?.effectiveFrom ?? null, effectiveTo: input?.effectiveTo ?? null, actorUserId: g.userId }),
    {
      settle: (x) => x.ok ? { status: "executed", outcome: x.created ? "responsibility_assigned" : "responsibility_updated", costUsd: null } : { status: "failed", outcome: "responsibility_refused", error: x.error },
      replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `the assignment could not be recorded on the action ledger (${claim.error}) — nothing was changed` : "this assignment was already recorded" }),
    },
    { client: g.svc },
  )
  revalidatePath("/settings/users")
  return r.ok ? { ok: true, created: r.created } : r
}

export async function endResponsibilityAction(input: { membershipId: string; role: string; reason?: string | null }): Promise<{ ok: true } | { ok: false; error: string }> {
  const g = await requireAssignmentEditor()
  if (!g.ok) return g
  const membershipId = String(input?.membershipId ?? "").trim()
  if (!membershipId) return { ok: false, error: "Choose an assignment to end." }
  const { data: m, error } = await g.svc.from("organization_members").select("id, scope_kind, location_id, team_id").eq("id", membershipId).eq("brokerage_id", g.brokerageId).is("revoked_at", null).maybeSingle()
  if (error) return { ok: false, error: `That assignment could not be read (${error.message}) — nothing was changed.` }
  const row = m as { scope_kind: string; location_id: string | null; team_id: string | null } | null
  if (!row) return { ok: false, error: "That assignment is not active in this workspace." }
  const refused = scopeRefusal(g.scope, { scope: row.scope_kind, locationId: row.location_id, teamId: row.team_id })
  if (refused) return { ok: false, error: refused }
  const { endScopedResponsibility } = await import("@/lib/kernel/tenant-creation")
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const r = await withActionLedger<{ ok: boolean; error?: string }>(
    { brokerageId: g.brokerageId, action: "tenant.responsibility.end", actor: { type: "user", userId: g.userId },
      subject: { type: "organization_member", id: membershipId, ref: String(input?.role ?? "") }, reasonCode: "HUMAN_REQUESTED", systemSource: "settings_business_admin",
      reasonDetail: `ended ${input?.role} at ${row.scope_kind} scope`, riskClass: "OPERATIONAL", detail: { membership_id: membershipId, role: input?.role ?? null, reason: input?.reason ?? null } },
    async () => { const x = await endScopedResponsibility(g.svc, { brokerageId: g.brokerageId, membershipId, role: String(input?.role ?? ""), actorUserId: g.userId, reason: input?.reason ?? null }); return x.ok ? { ok: true } : { ok: false, error: x.error } },
    {
      settle: (x) => x.ok ? { status: "executed", outcome: "responsibility_ended", costUsd: null } : { status: "failed", outcome: "responsibility_end_refused", error: x.error ?? null },
      replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `ending the assignment could not be recorded on the action ledger (${claim.error}) — nothing was changed` : "this assignment was already ended" }),
    },
    { client: g.svc },
  )
  revalidatePath("/settings/users")
  return r.ok ? { ok: true } : { ok: false, error: r.error ?? "Ending the assignment was refused." }
}

export interface ResponsibilityBoard {
  ok: boolean
  error?: string
  /** May this viewer assign across the whole brokerage? */
  aggregate: boolean
  offices: Array<{ id: string; name: string }>
  teams: Array<{ id: string; name: string }>
  /** For each assignable role: who holds the ROLE (eligible) and who covers which scope (holders, primary first). */
  roles: Array<{ role: string; eligible: Array<{ userId: string; name: string }>; holders: Array<{ membershipId: string; userId: string; name: string; standing: string; scopeLabel: string; effectiveFrom: string; effectiveTo: string | null }> }>
}

export async function getResponsibilityBoardAction(): Promise<ResponsibilityBoard> {
  const none: ResponsibilityBoard = { ok: false, aggregate: false, offices: [], teams: [], roles: [] }
  const g = await requireAssignmentEditor()
  if (!g.ok) return { ...none, error: g.error }
  const { RESPONSIBILITY_ROLES, listResponsibilityHolders } = await import("@/lib/kernel/resolve-user-office")
  const [people, grants, locs, teams, held] = await Promise.all([
    g.svc.from("users").select("id, first_name, last_name, email, user_type, status, deleted_at").eq("brokerage_id", g.brokerageId),
    g.svc.from("user_role_assignments").select("user_id, role").eq("brokerage_id", g.brokerageId),
    g.svc.from("locations").select("id, name, status").eq("brokerage_id", g.brokerageId),
    g.svc.from("teams").select("id, name, deleted_at").eq("brokerage_id", g.brokerageId),
    listResponsibilityHolders(g.svc, g.brokerageId),
  ])
  for (const [what, r] of [["people", people], ["role grants", grants], ["offices", locs], ["teams", teams]] as const) {
    const e = (r as { error: { message?: string } | null }).error
    if (e) return { ...none, error: `${what} could not be read (${e.message ?? "refused"})` }
  }
  if (!held.ok) return { ...none, error: held.error }
  const name = (u: { first_name?: string | null; last_name?: string | null; email?: string | null }) => [u.first_name, u.last_name].filter(Boolean).join(" ").trim() || u.email || "Unnamed member"
  const working = ((people.data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null; user_type: string | null; status: string | null; deleted_at: string | null }>).filter((u) => !u.deleted_at && u.status !== "suspended" && u.status !== "inactive")
  const byId = new Map(working.map((u) => [u.id, u]))
  const extra = new Map<string, Set<string>>()
  for (const x of (grants.data ?? []) as Array<{ user_id: string | null; role: string | null }>) if (x.user_id && x.role) extra.set(x.user_id, new Set([...(extra.get(x.user_id) ?? []), x.role]))
  const offices = ((locs.data ?? []) as Array<{ id: string; name: string | null; status: string | null }>).filter((o) => (o.status ?? "active") === "active").filter((o) => g.scope.aggregate || g.scope.locationIds.includes(o.id)).map((o) => ({ id: o.id, name: o.name || "Unnamed office" }))
  const teamRows = ((teams.data ?? []) as Array<{ id: string; name: string | null; deleted_at: string | null }>).filter((t) => !t.deleted_at).filter((t) => g.scope.aggregate || g.scope.teamIds.includes(t.id)).map((t) => ({ id: t.id, name: t.name || "Unnamed team" }))
  const officeName = new Map(((locs.data ?? []) as Array<{ id: string; name: string | null }>).map((o) => [o.id, o.name || "Unnamed office"]))
  const teamName = new Map(((teams.data ?? []) as Array<{ id: string; name: string | null }>).map((t) => [t.id, t.name || "Unnamed team"]))
  const scopeLabel = (h: { scope: string; locationId: string | null; teamId: string | null }) => h.scope === "tenant" ? "Whole brokerage" : h.scope === "location" ? officeName.get(h.locationId ?? "") ?? "An office" : teamName.get(h.teamId ?? "") ?? "A team"
  const visible = (h: { scope: string; locationId: string | null; teamId: string | null }) => g.scope.aggregate || (h.scope === "location" && !!h.locationId && g.scope.locationIds.includes(h.locationId)) || (h.scope === "team" && !!h.teamId && g.scope.teamIds.includes(h.teamId))
  return {
    ok: true, aggregate: g.scope.aggregate, offices, teams: teamRows,
    roles: (RESPONSIBILITY_ROLES as readonly string[]).map((role) => ({
      role,
      eligible: working.filter((u) => u.user_type === role || extra.get(u.id)?.has(role)).map((u) => ({ userId: u.id, name: name(u) })).sort((a, b) => a.name.localeCompare(b.name)),
      holders: held.holders.filter((h) => h.role === role && visible(h)).map((h) => ({ membershipId: h.membershipId, userId: h.userId, name: byId.get(h.userId) ? name(byId.get(h.userId)!) : "A former member", standing: h.standing, scopeLabel: scopeLabel(h), effectiveFrom: h.effectiveFrom, effectiveTo: h.effectiveTo })),
    })),
  }
}
