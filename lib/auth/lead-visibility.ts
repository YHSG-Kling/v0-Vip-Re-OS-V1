/**
 * lib/auth/lead-visibility.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * THE ONE ANSWER TO "MAY THIS ACTOR REACH LEADS, AND OVER WHICH ROWS".
 *
 * OWNER RULING (this lane, verbatim):
 *
 *   "if team tier subscriptions, they don't have a broker in the subscription so
 *    the team lead can see leads."
 *
 * ── WHY A ROSTER ALONE COULD NOT CARRY THIS RULING ──────────────────────────
 *
 * Sixteen places used to answer "who sees leads", fifteen in the app and one in
 * SQL, and they disagreed: six admitted `team_lead`, nine refused it, the
 * database refused it. Every one of them was a ROSTER — a list of role strings —
 * and a roster can only say YES or NO. It cannot say "yes, but only over their
 * own team's rows", which is precisely what the ruling requires:
 *
 *   · On a TEAM-tier tenant the team IS the whole tenant, so team scope and
 *     brokerage scope are the same set of rows. That is exactly the owner's
 *     sentence: no broker in the subscription, and the team lead sees the leads.
 *   · On a BROKERAGE-tier tenant with several teams, the standing ruling
 *     "teams see only their own board" (CLAUDE.md §4) still holds, so the same
 *     admission must NOT hand a team lead the brokerage's whole lead desk.
 *
 * Admitting team_lead to a roster and stopping there would have produced the
 * second outcome silently — brokerage-wide lead visibility for every team lead
 * in every multi-team tenant. So the answer this module returns is a PAIR:
 * admission AND row scope, resolved together, and the row scope is not optional.
 *
 * ── WHY A SIBLING MODULE AND NOT MORE OF resolve-user-role.ts ───────────────
 *
 * The roster is NOT restated here — LEAD_DESK_USER_TYPES below is DERIVED from
 * TENANT_ADMIN_USER_TYPES with the one documented addition, the same idiom
 * BROKERAGE_FINANCE_ADMIN_USER_TYPES uses for its one documented subtraction.
 * There is still ONE roster.
 *
 * What lives here rather than there is the SCOPE half, and it is a different
 * kind of thing: resolve-user-role.ts answers "what IS this actor" from the two
 * role columns, and every one of its exports is a fact about the person.
 * `LeadRowScope` is a fact about a TABLE — it names `leads.brokerage_id` and
 * `leads.agent_id`, reads `teams` and `agents`, and ships a query applicator.
 * Folding a per-surface row policy into the identity module would make the next
 * surface (contacts, financials) do the same, and the file that everything
 * imports would grow a dependency on every table in the product. The derivation
 * keeps one vocabulary; the split keeps identity separable from row policy.
 *
 * ── FAIL CLOSED, BY CONSTRUCTION ────────────────────────────────────────────
 *
 * There is no boolean return anywhere in this module. A caller reaches lead rows
 * only through `{ allowed: true }`, and every failure — unauthenticated, refused
 * query, a team lead whose team cannot be resolved — is `{ allowed: false }`
 * with a `status` saying which. supabase-js RESOLVES a refused read, so a
 * boolean would have had to report "the teams read was denied" as "no team",
 * which for a widening gate means "no scope restriction" if anyone forgot a
 * branch. Nobody can forget a branch here: there is no scope to apply until the
 * result says allowed.
 *
 * PURE OF server-only. `app/leads/page.tsx` is a CLIENT component that queries
 * `leads` directly, so it needs this same answer in the browser. The client is
 * INJECTED for the same reason lib/auth/role-grants.ts injects it.
 */

import type { SupabaseClient } from "@supabase/supabase-js"
import {
  TENANT_ADMIN_USER_TYPES,
  isPlatformStaffIdentity,
  resolveTenantPrincipalTeamLead,
} from "@/lib/auth/resolve-user-role"
import { readRoleGrants } from "@/lib/auth/role-grants"
import { SYSTEM_AI_USER_TYPES } from "@/lib/kernel/tier-role-matrix"
import { resolveTenantAgentTeams, readRosterPages, resolveUserTeam } from "@/lib/kernel/resolve-user-team"

type AnySupabase = SupabaseClient<any, any, any>

/**
 * THE lead-desk roster. DERIVED from the tenant-admin roster, plus the one seat
 * that is not a tenant admin and still works leads.
 *
 * ── WHAT WAS MERGED ONTO IT, AND FROM WHERE ─────────────────────────────────
 *
 *   · `isa` — the AI-ISA seat. It came from app/actions/leads.ts's
 *     ISA_ALLOWED_ROLES, which was the only one of the fifteen rosters to carry
 *     it. The ISA works leads and nothing else: it is what qualifies them before
 *     they ever reach an agent (CLAUDE.md §5), and the database has always known
 *     that — `is_lead_visible_role()` carries `is_ai_isa_system()` as its own
 *     arm. Dropping it in the merge would have retired a live seat.
 *     WAVE 88 RULING (owner, verbatim: "Isa is a system ai ai isa."): the ISA is
 *     the platform's AI ISA, acting through the per-brokerage SYSTEM identity
 *     (brokerages.ai_isa_system_user_id → users.platform_role 'ai_isa_system',
 *     lib/auth/isa-actor.ts), which is what `is_ai_isa_system()` admits — NOT a
 *     human `user_type='isa'` seat (live: 0 such rows; is_lead_visible_role()'s
 *     user_type arm never listed 'isa'). `isa` stays in THIS read roster only
 *     because CLAUDE.md §4 names it and the CHECK still stores it (a read
 *     admission for 0 rows is inert); it is subtracted from every HUMAN
 *     escalation below (AI_ISA_SEAT_USER_TYPES), so a bell never goes to "the
 *     ISA" expecting a person to answer it.
 *   · `team_lead` — rides along from TENANT_ADMIN_USER_TYPES, which has always
 *     contained it. That is the whole of this lane's widening, and it is the
 *     reason the SCOPE half below exists.
 *   · `broker_admin` — rides along as an INPUT spelling only, exactly as the
 *     parent roster documents. It is NOT a storable user_type (it canonicalizes
 *     to `broker`; users_user_type_check admits fourteen values and that is not
 *     one of them, VALIDATED), so it matches no live row. It is never carried
 *     into an `.in("user_type", […])` query.
 *
 * ── WHAT IS DELIBERATELY NOT IN IT ──────────────────────────────────────────
 *
 *   · `superadmin` as a USER_TYPE. Measured: zero live rows hold it, and the
 *     platform's one superadmin is (user_type='admin', platform_role='superadmin').
 *     Five of the retired rosters listed it and it matched nothing in all five.
 *     Platform staff are admitted below through isPlatformStaffIdentity, which
 *     reads the column that actually holds the answer.
 *   · `support` as a USER_TYPE. It is a legal tenant user_type unconnected to
 *     platform employment, so a roster entry for it admitted the wrong people
 *     and missed the right ones — the same defect requirePlatformStaffAuth was
 *     corrected for (lib/kernel/api-auth.ts:138). Platform support reaches leads
 *     through platform_role, like the rest of staff.
 *   · `tc`, `compliance_officer`, `agent`, `vendor`, `lender`, `contact`. Agents
 *     see CONTACTS, never leads (CLAUDE.md §5); the rest never worked the lead
 *     desk in any of the fifteen rosters.
 *
 * ── AND WHY compliance_officer STAYS OUT AFTER JOINING THE PARENT ROSTER ────
 *
 * The owner's 2026-09-04 ruling ("there is a compliance officer for tenant staff
 * which was not included") put `compliance_officer` INTO
 * TENANT_ADMIN_USER_TYPES. Spreading the parent unchanged would therefore have
 * widened the lead desk by a side effect of a ruling about admin surfaces — and
 * this file's own exclusion list, four lines up, names that seat by name as
 * deliberately absent. Two reasons it stays absent, neither of them withdrawn:
 *
 *   · CLAUDE.md §5 — "Leads belong to the BROKERAGE… A lead reaches an agent
 *     only once qualified or showing positive intent." The lead desk is the
 *     sales pipeline before qualification. Regulatory governance is not a stage
 *     of it, and the compliance officer's own surfaces (compliance_flags, the
 *     ledger, fair-housing review) reach CONTACTS, which they already have
 *     through lib/auth/crm-contact-staff.ts.
 *   · THE DATABASE AGREES AND WAS NOT ASKED TO CHANGE. m530's
 *     public.is_lead_visible_role() admits
 *     ('broker','broker_admin','broker_owner','admin','team_lead','superadmin')
 *     in both branches, and no compliance_officer. Riding the parent widening in
 *     here would make the app admit a `leads` read that RLS refuses — and a
 *     refused SELECT resolves as ZERO ROWS with `error` null (§3), so the desk
 *     would render empty rather than refusing, which is the failure mode this
 *     whole module exists to prevent.
 *
 * The subtraction is EXPLICIT and NAMED rather than a re-typed list, so the
 * derivation still has ONE parent and a seventh role added upstream tomorrow
 * lands on the lead desk by default — the loud direction — instead of vanishing.
 */
/** Held out of the lead desk by CLAUDE.md §5 + m530's is_lead_visible_role(),
 *  NOT by an oversight in the parent roster. See the section above. */
const NOT_LEAD_DESK_USER_TYPES: ReadonlySet<string> = new Set(["compliance_officer"])

export const LEAD_DESK_USER_TYPES: ReadonlySet<string> = new Set([
  ...[...TENANT_ADMIN_USER_TYPES].filter((t) => !NOT_LEAD_DESK_USER_TYPES.has(t)),
  // The AI-ISA seat — merged in from app/actions/leads.ts#ISA_ALLOWED_ROLES.
  "isa",
])

/**
 * The lead-desk roles whose reach is ONE TEAM rather than the whole tenant.
 *
 * Derived by SUBTRACTION for the same reason BROKERAGE_FINANCE_ADMIN_USER_TYPES
 * is: a new admin-class role added to the parent roster must land on the SAFE
 * side by default. Anything that is not explicitly brokerage-wide here is
 * team-scoped, so forgetting to classify a new role narrows it rather than
 * handing it the brokerage's board.
 */
export const BROKERAGE_WIDE_LEAD_USER_TYPES: ReadonlySet<string> = new Set(
  [...LEAD_DESK_USER_TYPES].filter((t) => t !== "team_lead"),
)

/**
 * WAVE 88 (lane 88B, owner verbatim: "Isa is a system ai ai isa."). The `isa` user_type is the AI
 * ISA's NAME, not a person: the AI works leads through the system identity (lib/auth/isa-actor.ts),
 * and a HUMAN escalation — "this lead needs a person" — must reach a person. Subtracted by name from
 * the lead-desk rosters (never a restated list), so the human escalation desk is broker / broker_owner
 * / admin brokerage-wide, plus the TEAM LEAD of the team working the lead.
 */
// Lane 88B2: DERIVED from the one list of the AI's user types (lib/kernel/tier-role-matrix.ts), so
// the seat menu and the human-escalation desk cannot disagree about what "the ISA" is (§6).
const AI_ISA_SEAT_USER_TYPES: ReadonlySet<string> = new Set<string>(SYSTEM_AI_USER_TYPES)
const HUMAN_LEAD_DESK_USER_TYPES: ReadonlySet<string> = new Set(
  [...LEAD_DESK_USER_TYPES].filter((t) => !AI_ISA_SEAT_USER_TYPES.has(t)),
)
const HUMAN_BROKERAGE_WIDE_LEAD_USER_TYPES: ReadonlySet<string> = new Set(
  [...BROKERAGE_WIDE_LEAD_USER_TYPES].filter((t) => !AI_ISA_SEAT_USER_TYPES.has(t)),
)

/** All-zero uuid — a syntactically valid uuid that no row can carry. */
const NIL_UUID = "00000000-0000-0000-0000-000000000000"

/**
 * WHICH ROWS of `leads` this actor may see.
 *
 *   platform  — every tenant. Platform staff only (CLAUDE.md §4: "platform sees
 *               all tenants"). `brokerageId` is still carried when the surface
 *               is tenant-scoped, so a staff member on a tenant route stays on
 *               that tenant's rows rather than accidentally reading across.
 *   brokerage — one tenant, every row in it.
 *   team      — one tenant, and only the rows whose `agent_id` belongs to this
 *               actor's team(s). The UNASSIGNED POOL (agent_id IS NULL) is NOT
 *               in it: an unworked lead belongs to the BROKERAGE, and in a
 *               multi-team tenant it is not yet any team's. See the collapse
 *               rule in resolveLeadVisibility for the tenant where it is.
 */
export type LeadRowScope =
  | { kind: "platform"; brokerageId: string | null }
  | { kind: "brokerage"; brokerageId: string }
  | { kind: "team"; brokerageId: string; teamIds: string[]; agentIds: string[] }

export type LeadVisibility =
  | {
      allowed: true
      /** Which source admitted them — the seat's own type, a tenant-pinned grant, or staff identity. */
      via: "user_type" | "grant" | "platform_staff"
      scope: LeadRowScope
      /**
       * TRUE when a team lead resolved to BROKERAGE scope because their team(s)
       * are the only team(s) in the tenant. This is the owner's team-tier case,
       * and it is derived from the tenant's own SHAPE rather than from
       * `brokerages.plan_tier` — see the note on the collapse rule below.
       */
      soleTeamTenant?: true
    }
  | {
      allowed: false
      /**
       * forbidden  — the actor is genuinely not on the lead desk. A 403.
       * unresolved — the gate could not run (refused read, missing tenant, a
       *              team lead with no resolvable team). Refuses, and says so,
       *              because "nobody checked" must never render as "checked and
       *              fine" (CLAUDE.md §4).
       */
      status: "forbidden" | "unresolved"
      reason: string
    }

/** The SESSION facts this resolver decides from. Never a request body — CLAUDE.md §4. */
export interface LeadVisibilitySession {
  /** users.id, from the session. */
  userId: string
  /** users.user_type. */
  userType: string | null | undefined
  /**
   * users.platform_role — the OTHER half of staff identity. Pass `undefined`
   * when the caller has not read it and this module will read it (one extra
   * query, only for callers that lack it). Pass `null` to assert it is genuinely
   * absent. The two are NOT interchangeable: `undefined` means "unknown", and a
   * gate that treated unknown as absent would refuse the platform's only
   * superadmin, whose row is (user_type='admin', platform_role='superadmin').
   */
  platformRole?: string | null
  /** users.brokerage_id — the tenant pin. */
  brokerageId: string | null | undefined
}

/**
 * THE resolver. Admission AND row scope, together, from the session.
 *
 * @param supabase the caller's own client. A SESSION client keeps RLS underneath
 *                 the scope; a SERVICE client is for surfaces that have already
 *                 gated and must read past RLS. Injected rather than chosen here
 *                 so this never changes a caller's security posture.
 */
export async function resolveLeadVisibility(
  supabase: AnySupabase,
  session: LeadVisibilitySession,
): Promise<LeadVisibility> {
  const userId = String(session.userId ?? "")
  if (!userId) return { allowed: false, status: "unresolved", reason: "Unauthenticated" }

  const userType = String(session.userType ?? "").toLowerCase()
  const brokerageId = session.brokerageId ?? null

  // ── PLATFORM STAFF ────────────────────────────────────────────────────────
  // Read the column that can actually answer, rather than matching a roster of
  // platform_role values against user_type. When the caller did not read it,
  // read it here — "unknown" is not "absent".
  let platformRole: string | null
  if (session.platformRole === undefined) {
    const { data, error } = await supabase
      .from("users")
      .select("platform_role")
      .eq("id", userId)
      .maybeSingle()
    // supabase-js RESOLVES a refusal. A denied read here is not "not staff":
    // it is "we do not know", and this gate refuses rather than guessing.
    if (error) return { allowed: false, status: "unresolved", reason: "Could not verify your account" }
    platformRole = (data as { platform_role?: string | null } | null)?.platform_role ?? null
  } else {
    platformRole = session.platformRole
  }

  if (isPlatformStaffIdentity(userType, platformRole)) {
    return { allowed: true, via: "platform_staff", scope: { kind: "platform", brokerageId } }
  }

  // ── THE TENANT HALF — BOTH ROLE SOURCES, exactly as the DB reads them ─────
  // `is_lead_visible_role()` admits by users.user_type OR by a row in
  // user_role_assignments. An app gate reading only user_type is NARROWER than
  // RLS and refuses the second seat — the live agent+admin+isa account whose
  // user_type is 'agent'. Same two-branch shape, same answer.
  const admittedRoles = new Set<string>()
  let via: "user_type" | "grant" = "user_type"
  if (LEAD_DESK_USER_TYPES.has(userType)) admittedRoles.add(userType)

  if (admittedRoles.size === 0) {
    // No tenant of their own → no grant can be pinned to it. Same as SQL, where
    // `ura.brokerage_id = current_user_brokerage_id()` can never match NULL.
    if (!brokerageId) {
      return { allowed: false, status: "forbidden", reason: "Leads are managed at the brokerage level" }
    }
    const res = await readRoleGrants(supabase, userId)
    if (!res.ok) return { allowed: false, status: "unresolved", reason: "Could not verify your permissions" }
    for (const g of res.grants) {
      if (!g.brokerage_id || g.brokerage_id !== brokerageId) continue
      const role = String(g.role ?? "").toLowerCase()
      if (LEAD_DESK_USER_TYPES.has(role)) admittedRoles.add(role)
    }
    if (admittedRoles.size === 0) {
      return { allowed: false, status: "forbidden", reason: "Leads are managed at the brokerage level" }
    }
    via = "grant"
  }

  if (!brokerageId) {
    return { allowed: false, status: "unresolved", reason: "No brokerage context" }
  }

  // A seat that ALSO holds a brokerage-wide lead role keeps the wider scope —
  // a team lead who additionally holds an `admin` grant is an admin. Only an
  // actor whose ENTIRE admission is team_lead is team-scoped.
  const brokerageWide = [...admittedRoles].some((r) => BROKERAGE_WIDE_LEAD_USER_TYPES.has(r))
  if (brokerageWide) {
    return { allowed: true, via, scope: { kind: "brokerage", brokerageId } }
  }

  return resolveTeamLeadScope(supabase, userId, brokerageId, via)
}

/**
 * Convenience entry point for the many surfaces that hold only a client.
 * Resolves the session itself — user, user_type, platform_role, brokerage_id —
 * and never accepts an identity from its caller.
 */
export async function resolveLeadVisibilityForSession(supabase: AnySupabase): Promise<LeadVisibility> {
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return { allowed: false, status: "unresolved", reason: "Unauthenticated" }

  const { data: profile, error } = await supabase
    .from("users")
    .select("user_type, platform_role, brokerage_id")
    .eq("id", user.id)
    .maybeSingle()
  if (error) return { allowed: false, status: "unresolved", reason: "Could not verify your account" }

  const p = (profile ?? {}) as { user_type?: string | null; platform_role?: string | null; brokerage_id?: string | null }
  return resolveLeadVisibility(supabase, {
    userId: user.id,
    userType: p.user_type ?? null,
    platformRole: p.platform_role ?? null,
    brokerageId: p.brokerage_id ?? null,
  })
}

/**
 * THE TEAM ANCHOR. `teams.team_lead_id` against the SESSION identity — never a
 * parameter, never a body (CLAUDE.md §4).
 *
 * ── THE COLLAPSE RULE, AND WHY IT IS NOT A TIER READ ────────────────────────
 *
 * The owner's sentence is about a TEAM-TIER SUBSCRIPTION, and the obvious
 * implementation is to read `brokerages.plan_tier`. This does not, for two
 * reasons, and both are measurable rather than stylistic:
 *
 *   1. No lead gate anywhere in this tree reads subscription tier, and
 *      `plan_tier` is not guaranteed backfilled on legacy tenants — a NULL there
 *      would decide lead visibility by an absent column. The structural fact the
 *      ruling actually depends on is "is this team the whole tenant", and
 *      `teams` answers that directly.
 *   2. The CanonicalTier vocabulary is currently declared TWICE
 *      (app/actions/auth/signup-brokerage.ts:28 and re-typed at
 *      app/actions/superadmin/brokerage-management.ts:38) — a §6 defect this
 *      lane did not create and does not own. Taking a dependency on it from an
 *      access gate would spread it into the security path.
 *
 * So: when the actor leads EVERY team in the tenant, the team IS the tenant and
 * the scope collapses to brokerage — which is precisely, and only, the owner's
 * case. On a tenant with a second team it does not collapse, and "teams see only
 * their own board" survives untouched.
 *
 * ── WHY THE UNASSIGNED POOL IS EXCLUDED FROM A TRUE TEAM SCOPE ──────────────
 *
 * `leads` has NO team column (verified against the live column list); a lead's
 * only link to a team is through `leads.agent_id → agents.team_id`. An UNWORKED
 * lead has `agent_id IS NULL`, so it belongs to no team — it belongs to the
 * brokerage, which is the standing ruling. Including it in a multi-team tenant
 * would hand every team lead the brokerage's entire raw desk, which is the exact
 * failure this module exists to prevent. In the collapsed case above the pool is
 * visible because the scope is brokerage scope, not because a team owns it.
 */
/**
 * THE LED-TEAM ROSTER — the ONE derivation of "which teams does this session user lead, and
 * which agents are on them" (wave 151, lane 151B). It used to live inline in the lead scope
 * below; the CONTACT scope at the foot of this file (owner ruling L4: a team lead sees the
 * Contacts of the teams they lead) needs the identical roster, and two copies of a roster
 * read is how leads and contacts start disagreeing about who is on a team (§6).
 *
 *   · teamIds   — teams.team_lead_id = userId, in the caller's OWN tenant, not deleted.
 *   · allTeamIds — every live team of the tenant (the lead scope's collapse rule reads it).
 *   · agentIds  — the agents the ONE precedence rule puts on a led team NOW (lib/kernel/resolve-user-team.ts
 *                 resolveTenantAgentTeams — lead link > users.team_id > a current team_members row >
 *                 agents.team_id, the app twin of public.agent_team_id(), m431). Plus the team lead's
 *                 OWN agents row — a record assigned to the team lead in person is their team's.
 *   · otherTeamAgentIds — the agents the same rule puts on a team the caller does NOT lead (the lead's own
 *                 row excepted). A contact of one of them is another team's whatever team_id was stamped on it.
 *
 * Wave 159, round Z, lane ZA2 (team transfer — the integrator's two reach defects): agentIds used to be the
 * UNION of agents.team_id and every active team_members row. A transfer (app/actions/admin/agent-profile.ts,
 * lib/kernel/users.ts assignUserToTeam) sets users.team_id and agents.team_id and leaves the old roster row
 * active on purpose (it carries the commission split terms), so the union kept the OLD lead's reach — a stale
 * membership the agent's current team contradicts. The precedence ignores it, as the transfer writer intends;
 * a membership nothing outranks still counts.
 *
 * Every read's error is READ (§3): a refused roster read is `{ ok: false }`, never an empty
 * roster — for a widening gate, "empty" would mean "no restriction".
 *
 * EXPORTED (wave 159 Dec 23, lane MN3 — owner ruling 26, "team leads can export their teams' numbers only"): the commission
 * export (app/actions/financials.ts exportCommissionsCSV → teamLeadCommissionRows) asks THIS roster which teams the session leads
 * and who is on them now, rather than a fourth read of teams.team_lead_id. Pass a service client only after the session gate.
 */
export async function readLedTeamRoster(
  supabase: AnySupabase,
  userId: string,
  brokerageId: string,
): Promise<{ ok: true; teamIds: string[]; allTeamIds: string[]; agentIds: string[]; otherTeamAgentIds: string[] } | { ok: false; reason: string }> {
  // WAVE 159 round Z (ZRB A8): both team reads are paged to the end (readRosterPages) — a team list cut short at the row cap
  // would make `allTeamIds.every(led)` true for a lead of only SOME teams, and collapse them to tenant-wide reach.
  const led = await readRosterPages<{ id: string }>((from, to) => supabase
    .from("teams")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .eq("team_lead_id", userId)
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .range(from, to))
  if (!led.ok) return { ok: false, reason: "Could not resolve your team" }
  const teamIds = led.rows.map((r) => r.id).filter(Boolean)

  const all = await readRosterPages<{ id: string }>((from, to) => supabase
    .from("teams")
    .select("id")
    .eq("brokerage_id", brokerageId)
    .is("deleted_at", null)
    .order("id", { ascending: true })
    .range(from, to))
  if (!all.ok) return { ok: false, reason: "Could not resolve your brokerage's teams" }
  const allTeamIds = all.rows.map((r) => r.id).filter(Boolean)

  if (teamIds.length === 0) return { ok: true, teamIds, allTeamIds, agentIds: [], otherTeamAgentIds: [] }

  const tenant = await resolveTenantAgentTeams(supabase, brokerageId)
  if (!tenant.ok) return { ok: false, reason: "Could not resolve your team roster" }
  const split = splitAgentsByTeams(tenant.agents, teamIds, userId)
  return { ok: true, teamIds, allTeamIds, ...split }
}

/**
 * PURE. Split a tenant's agents (each already put on ONE team by the precedence rule) against a set of teams: on one of
 * them — or the caller's own agents row when `ownUserId` names it — versus on some OTHER team. An agent on no team is in
 * neither list (a contact of theirs is judged by its stamped team). The two lists never share an id.
 */
function splitAgentsByTeams(
  agents: ReadonlyArray<{ agentId: string; userId: string | null; teamId: string | null }>,
  teamIds: readonly string[],
  ownUserId: string | null,
): { agentIds: string[]; otherTeamAgentIds: string[] } {
  const led = new Set(teamIds)
  const agentIds = new Set<string>()
  for (const a of agents) if ((ownUserId && a.userId === ownUserId) || (a.teamId && led.has(a.teamId))) agentIds.add(a.agentId)
  const otherTeamAgentIds = agents.filter((a) => !!a.teamId && !led.has(a.teamId) && !agentIds.has(a.agentId)).map((a) => a.agentId)
  return { agentIds: [...agentIds], otherTeamAgentIds: [...new Set(otherTeamAgentIds)] }
}

// TOMBSTONE (wave 159, round Z, lane ZA2 — the integrator's follow-up): readAgentCurrentTeams (added by ZA2 for the gate's
// per-contact "which teams is this agent on" read; the union of agents.team_id and the active team_members rows) is DELETED.
// Survivor: the roster above — readLedTeamRoster on lib/kernel/resolve-user-team.ts resolveTenantAgentTeams — carries
// otherTeamAgentIds into the team contact scope, and teamContactInScope (the foot of this file) is the one rule the gate
// (lib/auth/contact-access.ts), the list and the search apply. Its union kept a stale roster row's team, which the precedence
// rule does not.

async function resolveTeamLeadScope(
  supabase: AnySupabase,
  userId: string,
  brokerageId: string,
  via: "user_type" | "grant",
): Promise<LeadVisibility> {
  const roster = await readLedTeamRoster(supabase, userId, brokerageId)
  if (!roster.ok) return { allowed: false, status: "unresolved", reason: roster.reason }
  // FAIL CLOSED. A team_lead with no team has no board, and a board that cannot
  // be resolved is not an empty board — both refuse rather than falling through
  // to the tenant's rows.
  if (roster.teamIds.length === 0) {
    return { allowed: false, status: "unresolved", reason: "No team is anchored to your account" }
  }

  // Does this actor lead EVERY team in the tenant? (the collapse rule)
  const led = new Set(roster.teamIds)
  if (roster.allTeamIds.length > 0 && roster.allTeamIds.every((id) => led.has(id))) {
    return { allowed: true, via, scope: { kind: "brokerage", brokerageId }, soleTeamTenant: true }
  }

  return { allowed: true, via, scope: { kind: "team", brokerageId, teamIds: roster.teamIds, agentIds: roster.agentIds } }
}

/**
 * Apply a resolved scope to a PostgREST query builder over a lead-bearing table.
 *
 * This is the only sanctioned way to turn a scope into a filter — a site that
 * reads `scope.kind` and writes its own `.eq()` is the sixteenth roster starting
 * over. It is deliberately shaped so that FORGETTING to call it is visible: the
 * resolver hands back no ids, only a scope, so an unfiltered query has nothing
 * to have been built from.
 *
 * A team scope whose roster is EMPTY becomes an impossible filter rather than no
 * filter — an empty `.in()` list is a PostgREST syntax question, and "no rows"
 * is the correct answer for a team with no agents.
 */
export function applyLeadRowScope<Q>(
  query: Q,
  scope: LeadRowScope,
  columns?: { brokerage?: string; agent?: string },
): Q {
  const brokerageCol = columns?.brokerage ?? "brokerage_id"
  const agentCol = columns?.agent ?? "agent_id"
  const q = query as any

  if (scope.kind === "platform") {
    return (scope.brokerageId ? q.eq(brokerageCol, scope.brokerageId) : q) as Q
  }
  if (scope.kind === "brokerage") {
    return q.eq(brokerageCol, scope.brokerageId) as Q
  }
  const scoped = q.eq(brokerageCol, scope.brokerageId)
  if (scope.agentIds.length === 0) return scoped.eq(agentCol, NIL_UUID) as Q
  return scoped.in(agentCol, scope.agentIds) as Q
}

/**
 * The PURE half of the same rule, for the sites that hold a row rather than a
 * query — a single-lead gate, a `.filter()` over rows already fetched.
 *
 * Same three cases, same exclusion of the unassigned pool under team scope, so a
 * single-row check and a list query can never disagree about one lead.
 */
export function leadRowInScope(
  scope: LeadRowScope,
  lead: { brokerage_id?: string | null; agent_id?: string | null },
): boolean {
  if (scope.kind === "platform") {
    return scope.brokerageId ? lead.brokerage_id === scope.brokerageId : true
  }
  if (lead.brokerage_id !== scope.brokerageId) return false
  if (scope.kind === "brokerage") return true
  return !!lead.agent_id && scope.agentIds.includes(lead.agent_id)
}

/**
 * ONE LEAD BY ID, judged by the same rule (wave 159 resume, lane 159A0b). A gate that holds a lead's ID rather than its row
 * (a lead profile's lead in lib/security/rbac.ts; a client message addressed to a lead in app/actions/command-center.ts)
 * reads the lead HERE, inside the caller's SESSION tenant, and hands it to leadRowInScope, so the read and the row test live
 * beside the roster that admits the seat and a door cannot re-spell either. The three refusals stay distinct so each door
 * words its own: `unreadable` (the read was refused; never "not found"), `not_found` (no such lead in this tenant), and
 * `out_of_scope` (in the tenant, outside this seat's rows: a team lead on another team's lead, or on the pool).
 */
export async function leadIdInScope(
  supabase: AnySupabase,
  scope: LeadRowScope,
  brokerageId: string,
  leadId: string,
): Promise<{ ok: true } | { ok: false; status: "unreadable" | "not_found" | "out_of_scope" }> {
  if (!brokerageId || !leadId) return { ok: false, status: "not_found" }
  const { data, error } = await supabase
    .from("leads")
    .select("id, brokerage_id, agent_id")
    .eq("id", leadId)
    .eq("brokerage_id", brokerageId)
    .maybeSingle()
  if (error) return { ok: false, status: "unreadable" }
  if (!data) return { ok: false, status: "not_found" }
  return leadRowInScope(scope, data as { brokerage_id?: string | null; agent_id?: string | null })
    ? { ok: true }
    : { ok: false, status: "out_of_scope" }
}

/**
 * For tables that carry `lead_id` but NOT `agent_id` — the deduplication log is
 * the live one. A team scope cannot be expressed on such a table directly, so
 * the in-scope lead ids are resolved first and the caller filters on those.
 *
 * Returns `null` when no lead-id restriction is needed (platform / brokerage
 * scope), an ARRAY when one is, and a refusal when the read fails. The three are
 * distinguishable on purpose: collapsing "no restriction needed" into an empty
 * array would silently empty the surface, and collapsing "the read failed" into
 * it would empty it for the wrong reason.
 *
 * `cap` bounds the id list. A team's worked-lead count is small; if a team ever
 * exceeds the cap the surface UNDER-reports rather than over-reports, which is
 * the safe direction for an access filter.
 */
export async function resolveScopedLeadIds(
  supabase: AnySupabase,
  scope: LeadRowScope,
  cap = 1000,
): Promise<{ ok: true; leadIds: string[] | null } | { ok: false; error: string }> {
  if (scope.kind !== "team") return { ok: true, leadIds: null }
  if (scope.agentIds.length === 0) return { ok: true, leadIds: [] }

  const { data, error } = await supabase
    .from("leads")
    .select("id")
    .eq("brokerage_id", scope.brokerageId)
    .in("agent_id", scope.agentIds)
    .limit(cap)
  if (error) return { ok: false, error: error.message }
  return { ok: true, leadIds: ((data ?? []) as Array<{ id: string }>).map((r) => r.id) }
}

// NOT WRITTEN, deliberately: a `describeLeadRowScope()` formatter. It had no
// caller the moment it was typed, and an exported helper with no reader is the
// orphan CLAUDE.md §1 is about. The one surface that needed to SAY the scope
// out loud — the lead desk's stats bar — renders it inline from the scope's own
// fields (app/leads/page.tsx), which is one expression, not a helper.

/**
 * WHO HEARS ABOUT A LEAD (lane 86D, wave 86 owner: "agents never see leads;
 * interaction on leads stops at the lead stage (ISA/platform), resumes on
 * contacts"; CLAUDE.md §5).
 *
 * Lead-stage notifications (an AI-ISA escalation on a lead thread, a lead's
 * opt-out) were addressed to `leads.agent_id`'s user — a producing agent seeing
 * a lead — or to NO user at all (a user_id-less bell nobody's inbox reads).
 * This is the ONE recipient rule, derived from the lead-desk roster above
 * rather than restated.
 *
 * LANE 88B (wave 88, owner: "Isa is a system ai ai isa."): these are HUMAN
 * escalations — the AI ISA is the one escalating, so a bell addressed to an
 * `isa` seat was the AI paging itself (and, with 0 live `isa` rows, paging
 * nobody). The rule now:
 *   · the lead's own `agent_id` is honoured ONLY when that seat is itself a
 *     HUMAN lead-desk seat (a broker / admin / team lead working the desk) —
 *     never a producer, never the AI ISA;
 *   · a lead worked by a PRODUCING agent also reaches that agent's TEAM LEAD
 *     (teams.team_lead_id of the agent's active team — the team lead's lead
 *     scope already covers it, see resolveLeadVisibility's team scope);
 *   · plus the brokerage-wide HUMAN lead desk (BROKERAGE_WIDE_LEAD_USER_TYPES
 *     minus the AI ISA seat: broker / broker_owner / admin), capped.
 * A refused desk read returns what was resolved so far (possibly []) — the
 * bell never silently falls back to a producing agent.
 */
export async function leadDeskRecipientUserIds(
  svc: AnySupabase,
  brokerageId: string,
  opts: { preferAgentId?: string | null; limit?: number } = {},
): Promise<string[]> {
  const out = new Set<string>()
  if (opts.preferAgentId) {
    const { data: agent } = await svc.from("agents").select("user_id").eq("id", opts.preferAgentId).maybeSingle()
    const uid = (agent as { user_id?: string | null } | null)?.user_id ?? null
    if (uid) {
      const { data: seat } = await svc.from("users").select("id, user_type")
        .eq("id", uid).eq("brokerage_id", brokerageId).maybeSingle()
      const s = seat as { id: string; user_type: string | null } | null
      if (s && HUMAN_LEAD_DESK_USER_TYPES.has(String(s.user_type))) return [s.id]
    }
    // A producer (or the AI ISA seat) is working it: its team's lead hears about it too. The team is the ONE precedence rule
    // (wave 159 round QZ, lane QM2 — QZ36): this read every ACTIVE roster row of the agent, so an agent moved to another team by
    // their own record with a roster row left behind paged the OLD team's lead about leads they can no longer see. An agent with
    // no linked user has no precedence answer: no team lead is paged (the brokerage desk below still is).
    if (uid) {
      const { teamId } = await resolveUserTeam(svc, uid, opts.preferAgentId)
      if (teamId) {
        const { data: teams, error: teamErr } = await svc.from("teams").select("team_lead_id")
          .eq("brokerage_id", brokerageId).eq("id", teamId).is("deleted_at", null)
        if (teamErr) console.warn("[lead-visibility] teams unreadable — team lead not paged:", teamErr.message)
        for (const t of (teams ?? []) as Array<{ team_lead_id: string | null }>) if (t.team_lead_id) out.add(t.team_lead_id)
      }
    }
  }
  // Ordered (wave 159, lane 159A4, §7.2): limit(n) over an UNORDERED list paged an arbitrary n seats, a different n from one
  // run to the next. The lead desk is brokerage-wide by ruling (leads belong to the BROKERAGE), so there is no office to
  // narrow to here — only a stable cut: the longest-standing seats first.
  const { data, error } = await svc.from("users").select("id")
    .eq("brokerage_id", brokerageId)
    .in("user_type", [...HUMAN_BROKERAGE_WIDE_LEAD_USER_TYPES])
    .order("created_at", { ascending: true })
    .limit(opts.limit ?? 10)
  if (error) {
    console.warn("[lead-visibility] lead-desk recipients unreadable:", error.message)
    return [...out]
  }
  for (const r of (data ?? []) as Array<{ id: string }>) out.add(r.id)
  return [...out]
}

// ═════════════════════════════════════════════════════════════════════════════
// THE TEAM LEAD'S CONTACT SCOPE (wave 151, lane 151B — owner ruling L4 / S3, 2026-11-09, verbatim:
// "Team leaders may see Contacts belonging to the teams they are authorized to lead. Do not grant
// brokerage-wide Contact visibility merely because the person is a team leader.")
//
// WHY IT LIVES HERE. This file's header argues that a per-surface row policy should not be
// folded into the identity module — and it is not: this is the TEAM ANCHOR's second reader, built
// on readLedTeamRoster above, so leads and contacts derive "who is on my team" from ONE roster
// (§6). The database twin is supabase/migrations/m963 (contacts.team_lead_read_team_contacts),
// and the two are written to give the same answer for the same inputs:
//
//   · tenant principal (m526 is_tenant_principal_team_lead(): plan_tier team / solo_agent AND
//     exactly one live team, led by the caller) → the whole tenant. The team IS the tenant.
//     Resolved by resolveTenantPrincipalTeamLead (lib/auth/resolve-user-role.ts), the app-side
//     twin of that function — NOT the lead scope's "leads every team" collapse, which is wider
//     (a brokerage-tier tenant with one team) and is a lead-desk ruling, not a contact one.
//   · otherwise the led teams' rows, by teamContactInScope (below) — THE ONE RULE, which the gate
//     (lib/auth/contact-access.ts assertCanActOnContact), the list (app/actions/contacts.ts
//     getContacts) and the search (lib/search/scoped-record-search.ts, through teamContactOrFilter)
//     all apply: an ASSIGNED contact is the team's when its agent is on a led team NOW (the
//     precedence rule — readLedTeamRoster) or is the lead's own agents row; the team_id stamped on
//     the contact decides only an UNASSIGNED contact, or one whose agent is on no team at all.
//   · a seat that leads no team is `none` — the policy admits nothing beyond the seat's OWN
//     contacts (its own agents rows — wave 159 round Z, ZRB A7: it used to admit nothing at all, so
//     a lead between teams saw an empty list), whatever the user_type says (CLAUDE.md §4: the
//     anchor is teams.team_lead_id, not the seat).
//
// Wave 159, round Z, lane ZA2 (team transfer): the stamp used to admit on its own, in the list and
// the search as in the gate, so after a move the OLD team's lead kept every contact the agent had
// been stamped with. The database twin moves with it — supabase/migrations/m1465 (OWNER SQL, NOT
// APPLIED) rewrites m963's predicate onto public.agent_team_id(); until it is applied, a session
// read that leans on row security alone still follows m963.
//
// FAIL CLOSED: a refused read is `{ ok: false }` and the caller refuses the surface.
// ═════════════════════════════════════════════════════════════════════════════

export type TeamContactScope =
  | { kind: "brokerage"; brokerageId: string; via: "tenant_principal" }
  | {
      kind: "team"; brokerageId: string; teamIds: string[]
      /** agents.id on a led team NOW (precedence rule) + the lead's own agents row. */
      agentIds: string[]
      /** agents.id on some OTHER team NOW — their contacts are that team's, whatever team_id was stamped. Never shares an id with agentIds. */
      otherTeamAgentIds: string[]
    }
  | {
      kind: "none"; brokerageId: string
      /** WAVE 159 round Z (ZRB A7): a team lead who leads no team keeps their OWN work — their own agents rows — as the work
       *  oversight rule already does (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope, "team lead who leads no team —
       *  own work"). Absent / empty for a slice with no teams (resolveTeamSliceContactScope): nothing. */
      ownAgentIds?: string[]
    }

export async function resolveTeamLeadContactScope(
  supabase: AnySupabase,
  session: { userId: string; brokerageId: string },
): Promise<{ ok: true; scope: TeamContactScope } | { ok: false; reason: string }> {
  const userId = String(session.userId ?? "")
  const brokerageId = String(session.brokerageId ?? "")
  if (!userId || !brokerageId) return { ok: false, reason: "No session identity" }

  const principal = await resolveTenantPrincipalTeamLead(
    supabase as unknown as Parameters<typeof resolveTenantPrincipalTeamLead>[0],
    userId,
    brokerageId,
  )
  if (!principal.ok) return { ok: false, reason: principal.reason }
  if (principal.isPrincipal) return { ok: true, scope: { kind: "brokerage", brokerageId, via: "tenant_principal" } }

  const roster = await readLedTeamRoster(supabase, userId, brokerageId)
  if (!roster.ok) return { ok: false, reason: roster.reason }
  if (roster.teamIds.length === 0) {
    // Between teams: the lead's own agents rows, inside this tenant (the team scope's agentIds carry the same row when a team
    // IS led — splitAgentsByTeams' ownUserId). A refused read refuses (fail closed) — never "own work: none".
    const { data: own, error: ownError } = await supabase.from("agents").select("id").eq("brokerage_id", brokerageId).eq("user_id", userId)
    if (ownError) return { ok: false, reason: "Could not resolve your agent profile" }
    return { ok: true, scope: { kind: "none", brokerageId, ownAgentIds: ((own ?? []) as Array<{ id: string }>).map((r) => r.id).filter(Boolean) } }
  }
  return { ok: true, scope: { kind: "team", brokerageId, teamIds: roster.teamIds, agentIds: roster.agentIds, otherTeamAgentIds: roster.otherTeamAgentIds } }
}

/**
 * The contact scope of a team SLICE that is not the caller's own lead — the Command Center's team view
 * (lib/kernel/command-center.ts, an egress scope of kind `team`). The same rule and the same roster as the
 * team lead's scope, without the lead's own agents row: the teams' agents NOW by the precedence rule, and the
 * stamp only for an unassigned contact or one whose agent is on no team. Fail closed like the rest.
 */
export async function resolveTeamSliceContactScope(
  supabase: AnySupabase,
  slice: { brokerageId: string; teamIds: string[] },
): Promise<{ ok: true; scope: TeamContactScope } | { ok: false; reason: string }> {
  const brokerageId = String(slice.brokerageId ?? "")
  const teamIds = [...new Set((slice.teamIds ?? []).filter(Boolean))]
  if (!brokerageId) return { ok: false, reason: "No tenant to read" }
  if (teamIds.length === 0) return { ok: true, scope: { kind: "none", brokerageId } }
  const tenant = await resolveTenantAgentTeams(supabase, brokerageId)
  if (!tenant.ok) return { ok: false, reason: "Could not resolve the team roster" }
  return { ok: true, scope: { kind: "team", brokerageId, teamIds, ...splitAgentsByTeams(tenant.agents, teamIds, null) } }
}

/**
 * PURE. THE ONE RULE — is this contact inside the team contact scope? The gate asks it of one row; teamContactOrFilter
 * below is the same rule spelled for a query, and test:wave159-za2 evaluates both over the same rows.
 *   · brokerage → yes; none → only the lead's OWN agents rows' contacts (ownAgentIds; none at all for a team-less slice).
 *   · its agent on a led team NOW (or the lead's own agents row) → yes.
 *   · its agent on some OTHER team NOW → no, whatever team_id the contact was stamped with.
 *   · otherwise (unassigned, or its agent is on no team) → its stamped team_id is a led team.
 */
export function teamContactInScope(scope: TeamContactScope, row: { agentId?: string | null; teamId?: string | null }): boolean {
  if (scope.kind === "brokerage") return true
  if (scope.kind === "none") return !!row.agentId && (scope.ownAgentIds ?? []).includes(row.agentId)
  if (row.agentId && scope.agentIds.includes(row.agentId)) return true
  if (row.agentId && scope.otherTeamAgentIds.includes(row.agentId)) return false
  return !!row.teamId && scope.teamIds.includes(row.teamId)
}

/**
 * PURE. The PostgREST `or=(…)` filter a team contact scope becomes on a CONTACT-bearing table
 * (team_id + agent_id columns): null for a brokerage scope (no narrowing beyond the tenant); for `none`
 * the lead's own agents rows (`agent_id ∈ ownAgentIds`), or an impossible filter when there are none (no
 * rows — never "no filter"); otherwise teamContactInScope's rule:
 * `agent_id ∈ agentIds` OR (`team_id ∈ teamIds` AND (`agent_id IS NULL` OR `agent_id ∉ otherTeamAgentIds`)).
 * The `is.null` arm is spelled out because SQL's `NULL NOT IN (…)` is not true. One applicator, so a
 * surface cannot spell the scope a second way.
 */
export function teamContactOrFilter(scope: TeamContactScope): string | null {
  if (scope.kind === "brokerage") return null
  if (scope.kind === "none") return (scope.ownAgentIds ?? []).length > 0 ? `agent_id.in.(${(scope.ownAgentIds ?? []).join(",")})` : `id.eq.${NIL_UUID}`
  const parts: string[] = []
  if (scope.agentIds.length > 0) parts.push(`agent_id.in.(${scope.agentIds.join(",")})`)
  if (scope.teamIds.length > 0) {
    const stamped = `team_id.in.(${scope.teamIds.join(",")})`
    parts.push(scope.otherTeamAgentIds.length > 0
      ? `and(${stamped},or(agent_id.is.null,agent_id.not.in.(${scope.otherTeamAgentIds.join(",")})))`
      : stamped)
  }
  return parts.length > 0 ? parts.join(",") : `id.eq.${NIL_UUID}`
}
