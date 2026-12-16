// lib/kernel/resolve-user-office.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE ANSWER to "which office does this person work out of?"
//
// There are two places an office can be recorded and they exist for different
// people, which is exactly why this has to be one function rather than an
// `?? ` written out at each call site:
//
//   users.location_id   — the PERSON's office. Set by an admin on
//                         Admin → Office Locations. This is the only option for
//                         a pure-admin on a brokerage / multi_location tenant,
//                         because requiresAgentRow() (lib/kernel/
//                         tenant-provisioning-spec.ts) deliberately gives them
//                         no `agents` row at all.
//   agents.location_id  — the producing AGENT's office. Predates m423 and stays
//                         the office of record for anyone who has an agents row;
//                         the brokerage P&L's per-office rollup joins through it.
//
// PRECEDENCE IS users FIRST, and it is a real decision rather than an ordering
// accident: `users.location_id` is what an admin last set deliberately through
// the office UI, while `agents.location_id` can also be written by provisioning
// and import paths. The explicit act wins.
//
// NULL means NOT PINNED — which for an admin means they see the whole
// brokerage. It does not mean "no office found, fail closed": narrowing someone
// is always an explicit act, and inventing a narrowing from missing data would
// silently hide a brokerage's own numbers from its own broker.

import type { SupabaseClient } from "@supabase/supabase-js"
import { TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

export interface UserOffice {
  locationId: string | null
  /** Where the answer came from — for surfaces that explain a scope to a human. */
  source: "user" | "agent" | "none"
}

/**
 * The precedence rule itself, as a pure function.
 *
 * Exists because several callers have ALREADY loaded both rows for other
 * reasons (reporting-kernel builds a whole ctx; the exception center has the
 * agent row in hand). Making them call the async resolver would re-query two
 * tables to re-derive something they are holding — so they get this instead,
 * and the rule still lives in exactly one place. The async `resolveUserOffice`
 * below is a thin wrapper over it, which is what keeps the two from drifting.
 */
export function pickUserOffice(
  userLocationId: string | null | undefined,
  agentLocationId: string | null | undefined,
): UserOffice {
  if (userLocationId) return { locationId: userLocationId, source: "user" }
  if (agentLocationId) return { locationId: agentLocationId, source: "agent" }
  return { locationId: null, source: "none" }
}

/**
 * Resolve one user's office. `client` must be a service client or a session
 * client that can read `users` and `agents` for this tenant.
 *
 * Errors are DESTRUCTURED and logged rather than swallowed: supabase-js resolves
 * a refused read, so `const { data }` alone would turn "permission denied" into
 * "this person has no office" and quietly widen their scope to the whole
 * brokerage. A refused read returns `none` — the same value as genuinely
 * unpinned — so the log line is the only way to tell them apart. Say so loudly.
 */
export async function resolveUserOffice(
  client: SupabaseClient<any, any, any>,
  userId: string,
): Promise<UserOffice> {
  const { data: userRow, error: userErr } = await client
    .from("users")
    .select("location_id")
    .eq("id", userId)
    .maybeSingle()

  if (userErr) {
    console.error(`[resolve-user-office] users read REFUSED for ${userId}: ${userErr.message}`)
  }
  const fromUser = (userRow as { location_id?: string | null } | null)?.location_id ?? null
  if (fromUser) return pickUserOffice(fromUser, null)

  const { data: agentRow, error: agentErr } = await client
    .from("agents")
    .select("location_id")
    .eq("user_id", userId)
    .maybeSingle()

  if (agentErr) {
    console.error(`[resolve-user-office] agents read REFUSED for ${userId}: ${agentErr.message}`)
  }
  const fromAgent = (agentRow as { location_id?: string | null } | null)?.location_id ?? null
  return pickUserOffice(null, fromAgent)
}

// ═════════════════════════════════════════════════════════════════════════════
// THE HIERARCHY ANSWER (wave 150, lane 150C — contract C34): "which offices / teams may this person SEE?"
// The office pin above says where a person WORKS; it never widens what they see. In a multi-location tenant the
// aggregated all-office view needs an explicit TENANT LEADERSHIP grant (organization_members, m958); an office head
// sees their office (an office leadership grant, or the locations.managing_broker_user_id fact), a team lead their
// team (the teams.team_lead_id fact, or a team leadership grant); everyone else their own work. users.user_type
// never widens a multi-location row and superadmin / platform_role never widen any row here; a SINGLE-office tenant
// keeps the CLAUDE.md §4 roster rule. Every read's error is read and any refusal REFUSES (fail closed). The
// writer of the grants is lib/kernel/tenant-creation.ts provisionTenantStructure. Lives here (not beside the
// provisioner) so the read surface (app/dashboard/settings/offices/page.tsx) does not pull the invite graph
// (test:proxy-graph-budget).
// ═════════════════════════════════════════════════════════════════════════════

type HierarchySvc = SupabaseClient<any, any, any>

export interface ScopeMembership { scope_kind: string; location_id: string | null; team_id: string | null; access_level: string; revoked_at?: string | null }

/** Every ACTIVE membership a user holds in ONE tenant (the tenant is the caller's session tenant). Error READ. */
async function readScopeMemberships(svc: HierarchySvc, brokerageId: string, userId: string): Promise<{ ok: true; memberships: ScopeMembership[] } | { ok: false; error: string }> {
  const { data, error } = await svc.from("organization_members").select("scope_kind, location_id, team_id, access_level, revoked_at").eq("brokerage_id", brokerageId).eq("user_id", userId).is("revoked_at", null)
  if (error) return { ok: false, error: error.message }
  return { ok: true, memberships: (data ?? []) as ScopeMembership[] }
}



// ═════════════════════════════════════════════════════════════════════════════
// THE OWNER OF RECORD (wave 159, lane 159A0 — owner ruling OC-1, 2026-12-07, ADDENDUM §E/§K: "Brokerage owners have full
// oversight of their tenant across every office; materialize/record a verifiable owner leadership grant at creation/migration
// … do not require an unknowable undocumented grant before a legitimate broker owner can see their brokerage").
// The grant (organization_members tenant/leadership) is still the rule's first fact. When it is MISSING, the seat is
// tenant-wide only on VERIFIABLE owner-of-record evidence — the ONE tenant-creation sink's own record of who it created the
// tenant for (lib/kernel/tenant-creation.ts persistProvisioningRecord → brokerages.billing_metadata.provisioning.owner_user_id;
// LIVE READ 2026-12-07: no owner column exists on brokerages and subscriptions name no payer, so this is the only evidence the
// schema holds) — AND an owner seat (the roster minus team_lead minus compliance_officer, by named subtraction). A seat that
// merely claims the type with no such record stays as before: office / team / own (fail closed). The evidence is read from
// THIS tenant's own row, so it can never widen a seat across tenants. lib/kernel/tenant-creation.ts
// materializeOwnerLeadershipGrant records the grant for such an owner (idempotent, audited).
// ═════════════════════════════════════════════════════════════════════════════
const OWNER_OF_RECORD_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

// WAVE 159 round QZ (lane QU0 — the round-Z review: "a team lead labelled 'This location'"). The OFFICE PIN (users.location_id)
// widens an office ADMIN to their office on a multi-location tenant. A team lead is anchored on teams.team_lead_id (CLAUDE.md §4:
// "Team lead anchors on teams.team_lead_id. A team is a mini brokerage." / "Teams see only their own board"), so a team lead who
// happens to be pinned to an office was read as that whole office's admin: the Command Center chip said "This location" and the
// board counted every team of the office. The pin is the roster minus team_lead, by named subtraction (never a restated list);
// a team lead's reach comes from the team they lead or a team leadership grant, and an office only from an office grant or
// managing-broker fact naming them.
const OFFICE_PIN_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead"))

/** PURE: the owner the tenant-creation record names (brokerages.billing_metadata.provisioning.owner_user_id), or null. */
export function ownerOfRecordFrom(billingMetadata: unknown): string | null {
  if (!billingMetadata || typeof billingMetadata !== "object") return null
  const prov = (billingMetadata as { provisioning?: unknown }).provisioning
  if (!prov || typeof prov !== "object") return null
  const id = (prov as { owner_user_id?: unknown }).owner_user_id
  return typeof id === "string" && id.trim() ? id.trim() : null
}

/** PURE: may this seat stand as the tenant's owner of record? (the type alone never suffices — the record must name them). */
export function isOwnerOfRecord(f: { userId: string; userType: string | null; ownerOfRecordUserId: string | null }): boolean {
  return !!f.ownerOfRecordUserId && f.ownerOfRecordUserId === f.userId && OWNER_OF_RECORD_USER_TYPES.has(String(f.userType ?? ""))
}

/**
 * THE OWNER OF RECORD'S SEAT — the one reader for "who is this tenant's owner?" (wave 159, lane QA). Three callers each guessed
 * it as "the oldest seat on the admin roster" (`.order("created_at").limit(1)`): the billing webhook's account-setup repair,
 * the `ai_subscription_tier.admin_user_id` stamp and the subscriber-stall nudge. A tenant holds SEVERAL admin seats, and the
 * oldest is not the owner whenever an imported or pre-seeded seat predates the owner's own — so the nudge, the repair and the
 * entitlement row went to the wrong person. The tenant-creation record names the owner (ownerOfRecordFrom, above): that seat
 * wins when it is still a live member of THIS tenant on the caller's roster. Only when the record names nobody (a tenant that
 * predates the record) or names someone who has left the roster does the oldest roster seat stand in — and the result SAYS so
 * (`basis`), so a caller never reports a guess as the record. Tenant-pinned on both reads; a refused read is a refusal, never
 * "no owner" (fail closed). This picks the owner of record — it is NOT a decision router: who may DECIDE a delegated decision
 * is lib/kernel/approval-authority.ts selectDecisionActor.
 * Consumers: app/api/billing/webhook/route.ts, lib/entitlements/ai-subscription-tier.ts, lib/onboarding/subscriber-stall.ts.
 */
export async function resolveOwnerOfRecordSeat<Seat extends { id: string } = { id: string }>(
  svc: { from: (table: string) => any },
  brokerageId: string,
  opts: { roster: readonly string[]; columns?: string; excludeDeleted?: boolean; billingMetadata?: unknown },
): Promise<{ ok: true; seat: Seat | null; basis: "owner_of_record" | "earliest_seat" | "none" } | { ok: false; error: string }> {
  if (!brokerageId) return { ok: false, error: "no tenant was named" }
  const columns = opts.columns ?? "id"
  let meta = opts.billingMetadata
  if (meta === undefined) {
    const { data: b, error: bErr } = await svc.from("brokerages").select("id, billing_metadata").eq("id", brokerageId).maybeSingle()
    if (bErr) return { ok: false, error: `the tenant's creation record could not be read: ${bErr.message}` }
    meta = (b as { billing_metadata?: unknown } | null)?.billing_metadata ?? null
  }
  const seatQuery = () => {
    let q = svc.from("users").select(columns).eq("brokerage_id", brokerageId).in("user_type", [...opts.roster])
    if (opts.excludeDeleted) q = q.is("deleted_at", null)
    return q
  }
  const recorded = ownerOfRecordFrom(meta)
  if (recorded) {
    const { data: rows, error } = await seatQuery().eq("id", recorded).limit(1)
    if (error) return { ok: false, error: `the owner of record's seat could not be read: ${error.message}` }
    const seat = ((rows ?? []) as Seat[])[0] ?? null
    if (seat?.id === recorded) return { ok: true, seat, basis: "owner_of_record" }
  }
  const { data: rows, error } = await seatQuery().order("created_at", { ascending: true }).limit(1)
  if (error) return { ok: false, error: `the tenant's seats could not be read: ${error.message}` }
  const seat = ((rows ?? []) as Seat[])[0] ?? null
  return { ok: true, seat, basis: seat ? "earliest_seat" : "none" }
}

export interface HierarchyFacts {
  userId: string
  userType: string | null
  /** The user the tenant-creation record names as owner (ownerOfRecordFrom) — evidence, not a claim. Omitted = none. */
  ownerOfRecordUserId?: string | null
  tier: string | null
  /** Active offices of THIS tenant. */
  officeIds: string[]
  /** users.location_id. */
  pinnedLocationId: string | null
  memberships: ScopeMembership[]
  /** teams.team_lead_id = userId (the leadership FACT). */
  ledTeamIds: string[]
  /** locations.managing_broker_user_id = userId (the office-head FACT, m661). */
  managedOfficeIds: string[]
  /** team id → its office (teams.location_id), for every team of the tenant. */
  teamOffice: Record<string, string | null>
}

export interface HierarchyScope {
  kind: "tenant" | "offices" | "teams" | "own"
  /** True ONLY for the all-office view. */
  aggregate: boolean
  locationIds: string[]
  teamIds: string[]
  /** Why — one entry per fact or grant that decided it (shown to the human; asserted by the proof). */
  basis: string[]
  /** True when the seat is tenant-wide as the OWNER OF RECORD with no recorded grant yet (materializeOwnerLeadershipGrant records it). */
  ownerGrantMissing?: boolean
}

// WAVE 159 round QZ (lane QQ — the integrator's team-lead scope item; CLAUDE.md §4 "Teams see only their own board", and the
// owner's rule that a team lead steps in on their own team's work only). On a SINGLE-office tenant the roster line below made
// every roster seat tenant-wide by user_type alone — team_lead included, so a team lead of one team read as the whole tenant
// to every reader of this rule (QR authority, delegated marketing, campaign delegation, marketing approval, the office
// directory and office CRUD). The seats that line widens are the roster MINUS team_lead, by named subtraction (the same
// subtraction lane QU0 names OFFICE_PIN_USER_TYPES for the multi-office pin — one set, two lines; fold them at merge). A team
// lead now reaches the teams they lead (teams.team_lead_id) or hold a team leadership grant for, below. The ONE exception is
// the tenant principal (m526 is_tenant_principal_team_lead, lib/auth/resolve-user-role.ts resolveTenantPrincipalTeamLead):
// a team or solo subscription from the plan_tier column, exactly one live team, and this seat leads it — their team IS the
// tenant, so they keep the whole tenant (the facts are this rule's own: tier, the live teams, the led teams).
const SINGLE_OFFICE_TENANT_USER_TYPES: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead"))

/** PURE: m526's tenant principal from this rule's own facts — a team / solo subscription (the column's tier), exactly one
 *  live team, led by this seat. */
function leadsTheTenantsOnlyTeam(f: HierarchyFacts): boolean {
  const live = Object.keys(f.teamOffice)
  return (f.tier === "team" || f.tier === "solo_agent") && live.length === 1 && f.ledTeamIds.includes(live[0])
}

/** PURE: the C34 authorization rule. Never reads platform_role / superadmin; user_type widens only a SINGLE-office
 *  tenant (the §4 roster minus team_lead — SINGLE_OFFICE_TENANT_USER_TYPES), never a multi-location one.
 *  Exported (wave 159, lane 159A4) for its one other reader: lib/kernel/org-recipients.ts resolveOrgRecipients asks the
 *  SAME rule in reverse — "whose scope holds this record?" — so a notification reaches the record's office broker and not
 *  every broker of the tenant. One rule, two directions; never a copy of it. */
export function resolveHierarchyScope(f: HierarchyFacts): HierarchyScope {
  const active = f.memberships.filter((m) => !m.revoked_at)
  const multi = f.tier === "multi_location" || f.officeIds.length >= 2
  if (active.some((m) => m.scope_kind === "tenant" && m.access_level === "leadership")) {
    return { kind: "tenant", aggregate: true, locationIds: [...f.officeIds], teamIds: Object.keys(f.teamOffice), basis: ["tenant leadership grant"] }
  }
  // OC-1 (wave 159): the owner of record is tenant-wide while their grant is not yet recorded — never locked out waiting for a row.
  if (isOwnerOfRecord({ userId: f.userId, userType: f.userType, ownerOfRecordUserId: f.ownerOfRecordUserId ?? null })) {
    return { kind: "tenant", aggregate: true, locationIds: [...f.officeIds], teamIds: Object.keys(f.teamOffice), basis: ["owner of record (the tenant-creation record names this seat)"], ownerGrantMissing: true }
  }
  const roster = TENANT_ADMIN_USER_TYPES.has(String(f.userType ?? ""))
  if (!multi && (SINGLE_OFFICE_TENANT_USER_TYPES.has(String(f.userType ?? "")) || (roster && leadsTheTenantsOnlyTeam(f)))) return { kind: "tenant", aggregate: true, locationIds: [...f.officeIds], teamIds: Object.keys(f.teamOffice), basis: [SINGLE_OFFICE_TENANT_USER_TYPES.has(String(f.userType ?? "")) ? "single-office tenant admin (CLAUDE.md §4 roster)" : "tenant principal — leads the one team of a team or solo subscription"] }
  const offices = new Set<string>()
  const basis: string[] = []
  for (const m of active) if (m.scope_kind === "location" && m.access_level === "leadership" && m.location_id) { offices.add(m.location_id); basis.push(`office leadership grant ${m.location_id}`) }
  for (const id of f.managedOfficeIds) { offices.add(id); basis.push(`managing broker of ${id}`) }
  if (multi && OFFICE_PIN_USER_TYPES.has(String(f.userType ?? "")) && f.pinnedLocationId) { offices.add(f.pinnedLocationId); basis.push(`office admin pinned to ${f.pinnedLocationId}`) }
  const officeIds = [...offices].filter((id) => f.officeIds.includes(id))
  const teams = new Set<string>()
  for (const id of f.ledTeamIds) { teams.add(id); basis.push(`leads team ${id}`) }
  for (const m of active) if (m.scope_kind === "team" && m.access_level === "leadership" && m.team_id) { teams.add(m.team_id); basis.push(`team leadership grant ${m.team_id}`) }
  for (const [team, office] of Object.entries(f.teamOffice)) if (office && officeIds.includes(office)) teams.add(team)
  const teamIds = [...teams].filter((id) => id in f.teamOffice)
  if (officeIds.length) return { kind: "offices", aggregate: false, locationIds: officeIds, teamIds, basis }
  if (teamIds.length) return { kind: "teams", aggregate: false, locationIds: [], teamIds, basis }
  return { kind: "own", aggregate: false, locationIds: [], teamIds: [], basis: [multi && roster ? "multi-location admin without a leadership grant or office — own work only" : "own work"] }
}

/**
 * The viewer's scope in ONE tenant, from the SESSION's ids (the caller resolved both from the session; never a body).
 * A viewer who does not sit in that tenant is REFUSED (the cross-tenant / cross-tier read refusal). Every read's
 * error is read; any refusal refuses (fail closed).
 */
/** Consumers: loadOfficeDirectory (Settings → Offices), grantOfficeMembershipAction (app/dashboard/settings/offices/actions.ts — the grant door checks the GRANTER's scope with it), lib/kernel/egress-scope.ts resolveEgressScopeForViewer (command center, exception center, workflow reports) and app/actions/admin/locations.ts requireAdmin (office CRUD — wave 150, lane 150Z). */
export async function resolveViewerHierarchy(svc: HierarchySvc, viewer: { userId: string; brokerageId: string }): Promise<{ ok: true; scope: HierarchyScope; tier: string | null } | { ok: false; error: string }> {
  const { data: u, error: uErr } = await svc.from("users").select("id, brokerage_id, user_type, location_id").eq("id", viewer.userId).maybeSingle()
  if (uErr) return { ok: false, error: `viewer read refused (${uErr.message})` }
  const user = u as { brokerage_id: string | null; user_type: string | null; location_id: string | null } | null
  if (!user || !user.brokerage_id || user.brokerage_id !== viewer.brokerageId) return { ok: false, error: "not a member of this workspace" }
  const [tenantRes, officeRes, teamRes, mem] = await Promise.all([
    svc.from("brokerages").select("plan_tier, billing_metadata").eq("id", viewer.brokerageId).maybeSingle(),
    svc.from("locations").select("id, status, managing_broker_user_id").eq("brokerage_id", viewer.brokerageId),
    svc.from("teams").select("id, location_id, team_lead_id, deleted_at").eq("brokerage_id", viewer.brokerageId),
    readScopeMemberships(svc, viewer.brokerageId, viewer.userId),
  ])
  if (tenantRes.error || !tenantRes.data) return { ok: false, error: `plan read refused (${tenantRes.error?.message ?? "no tenant row"})` }
  if (officeRes.error) return { ok: false, error: `offices read refused (${officeRes.error.message})` }
  if (teamRes.error) return { ok: false, error: `teams read refused (${teamRes.error.message})` }
  if (!mem.ok) return { ok: false, error: `memberships read refused (${mem.error})` }
  const offices = (officeRes.data ?? []) as Array<{ id: string; status: string | null; managing_broker_user_id: string | null }>
  const teams = ((teamRes.data ?? []) as Array<{ id: string; location_id: string | null; team_lead_id: string | null; deleted_at: string | null }>).filter((t) => !t.deleted_at)
  const tier = (tenantRes.data as { plan_tier: string | null }).plan_tier ?? null
  const activeOffices = offices.filter((o) => (o.status ?? "active") === "active")
  const scope = resolveHierarchyScope({
    userId: viewer.userId, userType: user.user_type, tier,
    ownerOfRecordUserId: ownerOfRecordFrom((tenantRes.data as { billing_metadata?: unknown }).billing_metadata),
    officeIds: activeOffices.map((o) => o.id), pinnedLocationId: user.location_id,
    memberships: mem.memberships, ledTeamIds: teams.filter((t) => t.team_lead_id === viewer.userId).map((t) => t.id),
    managedOfficeIds: activeOffices.filter((o) => o.managing_broker_user_id === viewer.userId).map((o) => o.id),
    teamOffice: Object.fromEntries(teams.map((t) => [t.id, t.location_id])),
  })
  return { ok: true, scope, tier }
}

// ═════════════════════════════════════════════════════════════════════════════
// THE RECORD GATES' SCOPE (wave 158, lane 158A — owner, 2026-12-03, verbatim: "owners should be tenant wide and brokers
// should be per location."). The rule above (resolveHierarchyScope) already says it: a tenant LEADERSHIP grant is the
// tenant-wide owner; an office broker / broker admin / admin sees the offices a recorded grant (office leadership,
// managing broker, the office UI's pin) names; a team lead their team; everyone else their own work. The record gates
// (lib/auth/contact-access.ts assertCanActOnContact, lib/auth/deal-work-ownership.ts loadDealWorkAccess) never asked it —
// they admitted a broker brokerage-wide by user_type and refused admin / broker_admin outright (W157 §9 #10). They now
// ask THIS, which is the rule above plus one stated precondition: a tenant with fewer than two ACTIVE offices has nothing
// to narrow, so its roster admins keep today's tenant-wide reach (no existing single-office tenant is locked out — a
// multi_location TIER with one office included, which is the one place this differs from the hierarchy view). "Owner"
// is authority to oversee, not title to an agent's records: the scope only says WHICH records an admin may oversee.
// Fail closed: any refused read refuses the scope, in words, at the gate.
// ═════════════════════════════════════════════════════════════════════════════

export type RecordGateScope = { ok: true; scope: HierarchyScope; narrowed: boolean } | { ok: false; error: string }

/** The scope a roster admin's RECORD gate applies, from the SESSION's ids. Every read's error is read; a refusal refuses. */
export async function resolveRecordGateScope(svc: HierarchySvc, viewer: { userId: string; brokerageId: string }): Promise<RecordGateScope> {
  if (!viewer.userId || !viewer.brokerageId) return { ok: false, error: "no session tenant" }
  const { data, error } = await svc.from("locations").select("id, status").eq("brokerage_id", viewer.brokerageId)
  if (error) return { ok: false, error: `offices read refused (${error.message})` }
  const active = ((data ?? []) as Array<{ id: string; status: string | null }>).filter((o) => (o.status ?? "active") === "active")
  if (active.length < 2) {
    return { ok: true, narrowed: false, scope: { kind: "tenant", aggregate: true, locationIds: active.map((o) => o.id), teamIds: [], basis: [`${active.length === 0 ? "no office" : "one office"} — nothing to narrow`] } }
  }
  const v = await resolveViewerHierarchy(svc, viewer)
  if (!v.ok) return v
  return { ok: true, narrowed: v.scope.kind !== "tenant", scope: v.scope }
}

/** The office a RECORD belongs to: its own office, else its team's office, else its owning agent's office (pickUserOffice's
 *  precedence — the person's office, then the agent row's). Tenant-pinned; a refused read refuses (never "no office"). */
export async function resolveRecordOffice(svc: HierarchySvc, brokerageId: string, rec: { locationId?: string | null; teamId?: string | null; agentId?: string | null }): Promise<{ ok: true; locationId: string | null; teamId: string | null } | { ok: false; error: string }> {
  let teamId = rec.teamId ?? null
  if (rec.locationId) return { ok: true, locationId: rec.locationId, teamId }
  if (teamId) {
    const { data, error } = await svc.from("teams").select("location_id").eq("id", teamId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, error: `team read refused (${error.message})` }
    const loc = (data as { location_id?: string | null } | null)?.location_id ?? null
    if (loc) return { ok: true, locationId: loc, teamId }
  }
  if (rec.agentId) {
    const { data, error } = await svc.from("agents").select("location_id, team_id, user_id").eq("id", rec.agentId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, error: `agent read refused (${error.message})` }
    const a = data as { location_id?: string | null; team_id?: string | null; user_id?: string | null } | null
    teamId = teamId ?? a?.team_id ?? null
    let userLoc: string | null = null
    if (a?.user_id) {
      const { data: u, error: uErr } = await svc.from("users").select("location_id").eq("id", a.user_id).eq("brokerage_id", brokerageId).maybeSingle()
      if (uErr) return { ok: false, error: `agent's user read refused (${uErr.message})` }
      userLoc = (u as { location_id?: string | null } | null)?.location_id ?? null
    }
    return { ok: true, locationId: pickUserOffice(userLoc, a?.location_id ?? null).locationId, teamId }
  }
  return { ok: true, locationId: null, teamId }
}

/** The office an ASSIGNED record is judged by — the Z11 office transfer (wave 159, round Z, lane ZL), lifted out of
 *  lib/auth/contact-access.ts in round QZ (lane SQ-R2, review finding P2-2) so the contact gate and the listing private-terms
 *  door ask ONE rule, the rule owner packet m1587 writes into broker_office_reaches_contact(). A record that names an agent
 *  belongs to the office and team that agent works out of NOW (resolveRecordOffice({ agentId }): the person's office, then the
 *  agents row's; the agents row's team). The stamp on the row (location_id / team_id, written at conversion or listing) is
 *  history, not reach: it decides only an UNASSIGNED record, or one whose agent has no office and no team on record — then the
 *  stamp's office, else its team's office. Tenant-pinned; a refused read refuses (never "no office"). */
export async function resolveAssignedRecordOffice(svc: HierarchySvc, brokerageId: string, rec: { locationId?: string | null; teamId?: string | null; agentId?: string | null }): Promise<{ ok: true; locationId: string | null; teamId: string | null } | { ok: false; error: string }> {
  if (rec.agentId) {
    const byAgent = await resolveRecordOffice(svc, brokerageId, { agentId: rec.agentId })
    if (!byAgent.ok) return byAgent
    if (byAgent.locationId || byAgent.teamId) return byAgent
  }
  return resolveRecordOffice(svc, brokerageId, { locationId: rec.locationId ?? null, teamId: rec.teamId ?? null, agentId: rec.agentId ?? null })
}

/** PURE: does a record-gate scope admit a record? Tenant = all; otherwise the record's office or team must be named by the
 *  scope, or the record is the viewer's own work. */
export function recordInScope(scope: Pick<HierarchyScope, "kind" | "locationIds" | "teamIds">, rec: { locationId: string | null; teamId: string | null; ownWork: boolean }): boolean {
  if (scope.kind === "tenant") return true
  if (rec.ownWork) return true
  if (rec.locationId && scope.locationIds.includes(rec.locationId)) return true
  if (rec.teamId && scope.teamIds.includes(rec.teamId)) return true
  return false
}

/** One ACTIVE placement in an office (or one of its teams) — the membership row's audit fields, read back as written. */
interface OfficePlacement {
  /** organization_members.id — the row a revocation names (revokeOfficeMembershipAction). */
  membershipId: string
  userId: string; name: string; team: string | null; access: string; role: string; source: string
  joinedAt: string | null; grantedBy: string | null; evidence: string[]
}

export interface OfficeDirectoryEntry {
  id: string; name: string; officeCode: string | null; legalName: string | null; dba: string | null
  licenseNumber: string | null; licenseState: string | null; city: string | null; state: string | null
  territories: string[]; brandOverrides: Record<string, unknown>; settings: Record<string, unknown>
  seatCap: number | null; seated: number; status: string; createdBy: string | null
  teams: Array<{ id: string; name: string; members: number }>
  placements: OfficePlacement[]
}

/** The Settings → Offices read model: ONLY the offices and teams the viewer's scope admits. */
/** A placement that was ended: who was removed, from what, by whom and when (organization_members.revoked_*). */
export interface OfficeRemoval { membershipId: string; name: string; scope: string; team: string | null; removedBy: string | null; removedAt: string }

export async function loadOfficeDirectory(svc: HierarchySvc, viewer: { userId: string; brokerageId: string }): Promise<{ ok: true; scope: HierarchyScope; tier: string | null; offices: OfficeDirectoryEntry[]; unassignedTeams: Array<{ id: string; name: string; members: number }>; people: Array<{ id: string; name: string; userType: string }>; recentRemovals: OfficeRemoval[] } | { ok: false; error: string }> {
  const v = await resolveViewerHierarchy(svc, viewer)
  if (!v.ok) return v
  const { scope } = v
  if (scope.kind === "own") return { ok: true, scope, tier: v.tier, offices: [], unassignedTeams: [], people: [], recentRemovals: [] }
  const [officeRes, teamRes, memRes, pinRes, revokedRes] = await Promise.all([
    svc.from("locations").select("id, name, office_code, legal_name, dba, license_number, license_state, city, state, territories, brand_overrides, settings, seat_cap, status, created_by_user_id").eq("brokerage_id", viewer.brokerageId).order("name"),
    svc.from("teams").select("id, name, location_id, deleted_at").eq("brokerage_id", viewer.brokerageId),
    // Every ACTIVE office / team placement with the audit fields the provisioner wrote (who placed, when, on what evidence).
    svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, access_level, role, source, joined_at, granted_by_user_id, evidence").eq("brokerage_id", viewer.brokerageId).in("scope_kind", ["location", "team"]).is("revoked_at", null),
    svc.from("users").select("location_id").eq("brokerage_id", viewer.brokerageId).not("location_id", "is", null),
    // The ended placements (the audit trail of revokeOfficeMembershipAction): the most recent twenty.
    svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, revoked_at, revoked_by_user_id").eq("brokerage_id", viewer.brokerageId).in("scope_kind", ["location", "team"]).not("revoked_at", "is", null).order("revoked_at", { ascending: false }).limit(20),
  ])
  const refused = officeRes.error ?? teamRes.error ?? memRes.error ?? pinRes.error ?? revokedRes.error
  if (refused) return { ok: false, error: `office directory read refused (${refused.message})` }
  // The tenant's staff seats: the people a viewer may PLACE (grantOfficeMembershipAction) and the names behind every
  // placement's user / granter / office creator. Contacts / vendors are never seats. Names resolve ONLY through this
  // tenant-scoped read — a granter outside the tenant (platform staff) is named as such, never looked up across tenants.
  const { data: staff, error: staffErr } = await svc.from("users").select("id, first_name, last_name, email, user_type, location_id").eq("brokerage_id", viewer.brokerageId).not("user_type", "in", "(contact,vendor,lender,system)")
  if (staffErr) return { ok: false, error: `office directory read refused (${staffErr.message})` }
  const staffRows = (staff ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; email: string | null; user_type: string | null; location_id: string | null }>
  const nameOf = new Map(staffRows.map((u) => [u.id, [u.first_name, u.last_name].filter(Boolean).join(" ") || u.email || u.id]))
  const nameOrStaff = (id: string | null) => (id ? nameOf.get(id) ?? "Platform staff" : null)
  type MembershipRow = { id: string; user_id: string; scope_kind: string; location_id: string | null; team_id: string | null; access_level: string | null; role: string | null; source: string | null; joined_at: string | null; granted_by_user_id: string | null; evidence: Record<string, unknown> | null }
  const memberships = (memRes.data ?? []) as MembershipRow[]
  const memberCount = new Map<string, number>()
  for (const m of memberships) if (m.scope_kind === "team" && m.team_id) memberCount.set(m.team_id, (memberCount.get(m.team_id) ?? 0) + 1)
  const seated = new Map<string, number>()
  for (const u of (pinRes.data ?? []) as Array<{ location_id: string | null }>) if (u.location_id) seated.set(u.location_id, (seated.get(u.location_id) ?? 0) + 1)
  const teams = ((teamRes.data ?? []) as Array<{ id: string; name: string; location_id: string | null; deleted_at: string | null }>).filter((t) => !t.deleted_at && (scope.aggregate || scope.teamIds.includes(t.id)))
  const teamName = new Map(teams.map((t) => [t.id, t.name]))
  const placement = (m: MembershipRow): OfficePlacement => ({
    membershipId: m.id, userId: m.user_id, name: nameOf.get(m.user_id) ?? m.user_id, team: m.team_id ? teamName.get(m.team_id) ?? null : null,
    access: m.access_level ?? "member", role: m.role ?? "member", source: m.source ?? "admin_grant", joinedAt: m.joined_at ?? null,
    grantedBy: nameOrStaff(m.granted_by_user_id), evidence: Object.keys(m.evidence ?? {}).sort(),
  })
  const offices = ((officeRes.data ?? []) as Array<Record<string, any>>)
    .filter((o) => scope.aggregate || scope.locationIds.includes(o.id) || teams.some((t) => t.location_id === o.id))
    .map((o) => {
      const officeTeams = teams.filter((t) => t.location_id === o.id)
      const officeTeamIds = new Set(officeTeams.map((t) => t.id))
      return {
        id: o.id, name: o.name, officeCode: o.office_code ?? null, legalName: o.legal_name ?? null, dba: o.dba ?? null,
        licenseNumber: o.license_number ?? null, licenseState: o.license_state ?? null, city: o.city ?? null, state: o.state ?? null,
        territories: Array.isArray(o.territories) ? o.territories : [], brandOverrides: o.brand_overrides ?? {}, settings: o.settings ?? {},
        seatCap: typeof o.seat_cap === "number" ? o.seat_cap : null, seated: seated.get(o.id) ?? 0, status: o.status ?? "active",
        createdBy: nameOrStaff(o.created_by_user_id ?? null),
        teams: officeTeams.map((t) => ({ id: t.id, name: t.name, members: memberCount.get(t.id) ?? 0 })),
        placements: memberships
          .filter((m) => (m.scope_kind === "location" && m.location_id === o.id) || (m.scope_kind === "team" && !!m.team_id && officeTeamIds.has(m.team_id)))
          .map(placement)
          .sort((a, b) => a.name.localeCompare(b.name)),
      }
    })
  const unassignedTeams = teams.filter((t) => !t.location_id).map((t) => ({ id: t.id, name: t.name, members: memberCount.get(t.id) ?? 0 }))
  // The people a viewer may PLACE: all staff seats for leadership, otherwise those already in the viewer's offices or not yet in any office.
  const people = staffRows
    .filter((u) => scope.aggregate || !u.location_id || scope.locationIds.includes(u.location_id))
    .map((u) => ({ id: u.id, name: nameOf.get(u.id) ?? u.id, userType: u.user_type ?? "agent" }))
  const visibleOffice = new Set(offices.map((o) => o.id)), visibleTeam = new Set(teams.map((t) => t.id))
  const recentRemovals: OfficeRemoval[] = ((revokedRes.data ?? []) as Array<{ id: string; user_id: string; scope_kind: string; location_id: string | null; team_id: string | null; revoked_at: string; revoked_by_user_id: string | null }>)
    .filter((r) => scope.aggregate || (r.location_id ? visibleOffice.has(r.location_id) : false) || (r.team_id ? visibleTeam.has(r.team_id) : false))
    .map((r) => ({ membershipId: r.id, name: nameOf.get(r.user_id) ?? r.user_id, scope: r.scope_kind, team: r.team_id ? teamName.get(r.team_id) ?? null : null, removedBy: nameOrStaff(r.revoked_by_user_id), removedAt: r.revoked_at }))
  return { ok: true, scope, tier: v.tier, offices, unassignedTeams, people, recentRemovals }
}

// ═════════════════════════════════════════════════════════════════════════════
// THE SEAT'S WORDS (wave 156, lane 156Q — directive 156A item 5: "an office user acts for the authorized
// tenant/team/office, not a generic brokerage"). The business kind is lib/errors resolveTenantPayer (the session tenant's
// own plan tier — the ONE payer resolver); THIS adds only the office the seat is pinned to, through resolveUserOffice above
// (the ONE office answer), named from the tenant's own locations row. Wording input only: it never widens or narrows what
// the seat may see or do. A team or a solo tenant carries no offices (tierCarriesOffices), so no office is read for them.
// Any refused / empty office read leaves the verified brokerage wording ("your brokerage") — true for every seat of a
// brokerage; an unread TIER stays "unknown" (actor-neutral), exactly as resolveTenantPayer answers.
// ═════════════════════════════════════════════════════════════════════════════

export async function resolveSeatPayer(
  svc: SupabaseClient<any, any, any>,
  brokerageId: string | null | undefined,
  userId: string | null | undefined,
): Promise<import("@/lib/errors").TenantPayer> {
  const { resolveTenantPayer } = await import("@/lib/errors")
  const payer = await resolveTenantPayer(svc, brokerageId)
  if (payer.kind !== "brokerage" || !brokerageId || !userId) return payer
  try {
    const pin = await resolveUserOffice(svc, userId)
    if (!pin.locationId) return payer
    const { data, error } = await svc.from("locations").select("name").eq("id", pin.locationId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) {
      console.error(`[resolve-user-office] office name read REFUSED for ${pin.locationId}: ${error.message}`)
      return payer
    }
    const name = (data as { name?: string | null } | null)?.name?.trim() || null
    return name ? { kind: "brokerage", office: name } : payer
  } catch {
    return payer
  }
}

/**
 * WAVE 156 (lane 156Q, round 2): the SESSION seat's words for a server page — the page resolves them ONCE and passes them
 * down to its client components (a client component never calls a resolver). Tenant and user come from the session
 * (auth user → users.brokerage_id, CLAUDE.md §4), never from a prop or a body. Any refusal / no session = actor-neutral
 * words ("your account"), never the brokerage reading. Server-only by its imports (dynamic, inside the call).
 */
export async function resolveSessionSeatWords(): Promise<import("@/lib/errors").TenantPayerWords> {
  const { tenantPayerWords } = await import("@/lib/errors")
  try {
    const { createClient } = await import("@/lib/supabase/server")
    const { createServiceClient } = await import("@/lib/supabase/service")
    const supabase = await createClient()
    const { data: auth } = await supabase.auth.getUser()
    const userId = auth?.user?.id ?? null
    if (!userId) return tenantPayerWords(null)
    const svc = createServiceClient()
    const { data: me, error } = await svc.from("users").select("brokerage_id").eq("id", userId).maybeSingle()
    if (error) console.error(`[resolve-user-office] session seat read REFUSED for ${userId}: ${error.message}`)
    const brokerageId = (me as { brokerage_id?: string | null } | null)?.brokerage_id ?? null
    if (!brokerageId) return tenantPayerWords(null)
    return tenantPayerWords(await resolveSeatPayer(svc as SupabaseClient<any, any, any>, brokerageId, userId))
  } catch {
    return tenantPayerWords(null)
  }
}

// ═════════════════════════════════════════════════════════════════════════════
// SCOPED RESPONSIBILITIES — THE READ SIDE (wave 159 round QZ: written by lane QC1 in lib/kernel/tenant-creation.ts, moved
// here by lane QA). This module already reads organization_members' active scope rows (resolveViewerHierarchy,
// loadOfficeDirectory), and a responsibility is stored ON one of those rows, so the holders reader joins the membership reader
// rather than becoming a new module (test:proxy-graph-budget holds the app union at 5300). tenant-creation is a heavy module
// (provisioning, billing, invitations); the one actor selection (lib/kernel/approval-authority.ts loadAuthorityContext) and
// the offices board (app/dashboard/settings/offices/actions.ts getResponsibilityBoardAction) read holders HERE, so neither
// pulls that graph.
//
// WHO COVERS WHICH DESK, WHERE — several people may hold the same role in the same office or team at once (a primary and a
// backup TC, two compliance officers), each with effective dates. Roles ≠ memberships ≠ assignments: the ROLE is what the
// person is (users.user_type / user_role_assignments — never changed here); the MEMBERSHIP is where they sit (an
// organization_members active scope row); the RESPONSIBILITY is what they cover there, stored on that membership's
// `permissions` under the key `responsibilities` (the live active-scope key m958 holds ONE row per person per scope, so one
// person's several responsibilities in an office ride that one row). An entry is ENDED, never deleted. No reader here picks
// "the" holder — listResponsibilityHolders returns every holder; choosing one (primary first, then backups) is the caller's
// rule (approval-authority rankCandidates).
//
// THE WRITE SIDE stays with the membership store it writes through: lib/kernel/tenant-creation.ts assignScopedResponsibility /
// endScopedResponsibility (grantMembership), which import the vocabulary and the parser from here.
// ═════════════════════════════════════════════════════════════════════════════

/** Structural: any client with `.from()` — the in-memory test client and the service client both fit. */
type ResponsibilitySvc = { from: (table: string) => any }

/** The desk duties a scope may assign — user_type spellings (one vocabulary, CLAUDE.md §6). A team's lead is teams.team_lead_id
 *  and an office's broker of record is locations.managing_broker_user_id; neither is restated here. */
export const RESPONSIBILITY_ROLES = ["tc", "isa", "compliance_officer", "broker_admin"] as const
export type ResponsibilityRole = (typeof RESPONSIBILITY_ROLES)[number]
export const RESPONSIBILITY_STANDINGS = ["primary", "backup"] as const
export type ResponsibilityStanding = (typeof RESPONSIBILITY_STANDINGS)[number]
export const RESPONSIBILITIES_KEY = "responsibilities"
/** The membership scopes (organization_members.scope_kind) — the same three tenant-creation's MEMBERSHIP_SCOPE_KINDS names. */
export type ResponsibilityScopeKind = "tenant" | "location" | "team"

export interface ScopedResponsibility {
  role: ResponsibilityRole
  standing: ResponsibilityStanding
  effective_from: string
  effective_to: string | null
  granted_by: string | null
  granted_at: string
  ended_at?: string | null
  ended_by?: string | null
  end_reason?: string | null
}

export interface ResponsibilityHolder {
  membershipId: string
  userId: string
  role: ResponsibilityRole
  standing: ResponsibilityStanding
  scope: ResponsibilityScopeKind
  locationId: string | null
  teamId: string | null
  effectiveFrom: string
  effectiveTo: string | null
}

/** PURE: every responsibility entry a membership's permissions carry (ended ones included — they are the evidence). */
export function parseResponsibilities(permissions: unknown): ScopedResponsibility[] {
  const p = permissions && typeof permissions === "object" && !Array.isArray(permissions) ? (permissions as Record<string, unknown>)[RESPONSIBILITIES_KEY] : null
  if (!Array.isArray(p)) return []
  return p.filter((e): e is ScopedResponsibility => !!e && typeof e === "object"
    && (RESPONSIBILITY_ROLES as readonly unknown[]).includes((e as ScopedResponsibility).role)
    && (RESPONSIBILITY_STANDINGS as readonly unknown[]).includes((e as ScopedResponsibility).standing)
    && typeof (e as ScopedResponsibility).effective_from === "string")
}

/** PURE: is this entry in force on `asOf` (YYYY-MM-DD or ISO)? Not ended, started, and not past its end date. */
function responsibilityInForce(e: ScopedResponsibility, asOf: string): boolean {
  const d = asOf.slice(0, 10)
  return !e.ended_at && e.effective_from.slice(0, 10) <= d && (!e.effective_to || e.effective_to.slice(0, 10) >= d)
}

/**
 * EVERY holder of a responsibility in force on `asOf` (default today), optionally narrowed by role / office / team — primary
 * holders first, then backups; never one picked for the caller. Active memberships only (a revoked membership ends its entries).
 * A refused read is a refusal (`ok: false`), never "nobody holds it".
 */
export async function listResponsibilityHolders(svc: ResponsibilitySvc, brokerageId: string, opts?: { role?: string | null; locationId?: string | null; teamId?: string | null; asOf?: string | null }): Promise<{ ok: true; holders: ResponsibilityHolder[] } | { ok: false; error: string }> {
  let q = svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", brokerageId).is("revoked_at", null)
  if (opts?.locationId) q = q.eq("location_id", opts.locationId)
  if (opts?.teamId) q = q.eq("team_id", opts.teamId)
  const { data, error } = await q
  if (error) return { ok: false, error: `Assignments could not be read (${error.message}).` }
  const asOf = (opts?.asOf ?? new Date().toISOString()).slice(0, 10)
  const holders: ResponsibilityHolder[] = []
  for (const m of (data ?? []) as Array<{ id: string; user_id: string; scope_kind: ResponsibilityScopeKind; location_id: string | null; team_id: string | null; permissions: unknown }>) {
    for (const e of parseResponsibilities(m.permissions)) {
      if (opts?.role && e.role !== opts.role) continue
      if (!responsibilityInForce(e, asOf)) continue
      holders.push({ membershipId: m.id, userId: m.user_id, role: e.role, standing: e.standing, scope: m.scope_kind, locationId: m.location_id, teamId: m.team_id, effectiveFrom: e.effective_from, effectiveTo: e.effective_to })
    }
  }
  holders.sort((a, b) => a.role.localeCompare(b.role) || (a.standing === b.standing ? 0 : a.standing === "primary" ? -1 : 1))
  return { ok: true, holders }
}
