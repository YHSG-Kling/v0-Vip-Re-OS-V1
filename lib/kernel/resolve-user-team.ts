// lib/kernel/resolve-user-team.ts
// ─────────────────────────────────────────────────────────────────────────────
// THE ONE ANSWER to "which team is this person on?" — the app-side twin of
// public.resolve_team_id() (migration m431), and the same shape as
// lib/kernel/resolve-user-office.ts, which is the one answer for a person's
// OFFICE and exists for exactly the same reason.
//
// There are FOUR places a team can be recorded and all four exist, which is
// precisely why this has to be one function rather than a `??` written out at
// each call site. Measured on the live database:
//
//   teams.team_lead_id  — FK → users(id). The team's LEAD. The only team
//                         relationship the `teams` table declares itself, and
//                         the ONLY populated team fact on the database.
//   users.team_id       — FK → teams(id). The PERSON's team. Read by
//                         dispatch-showing, connection-center, financials
//                         (logScopedExpense), seller-listing/execution-engine,
//                         podcast-generation and buyer-offer/submit-to-compliance,
//                         and surfaced as AgentContext.teamId.
//   team_members        — the junction, with split_percent, source_of_funds,
//                         effective dating and is_active. Read by
//                         getTeamDashboard, lib/finance/team-pl-writer and
//                         app/actions/admin/team-members.ts, its only writer.
//   agents.team_id      — FK → teams(id). The producing AGENT's team. Read by
//                         app/team/[slug] — the PUBLIC team site roster.
//
// So app/team/[slug] and lib/finance/team-pl-writer can DISAGREE about who is on
// a team right now, on live data: the public roster reads agents.team_id and the
// team P&L reads team_members, and today those two sources hold different
// answers. Neither is wrong; there was simply no rule.
//
// PRECEDENCE IS LEAD-LINK FIRST, and each step is a decision rather than an
// ordering accident:
//
//   1. teams.team_lead_id — if you LEAD a team, that is your team, full stop.
//      It also survives a lead who has no `agents` row. requiresAgentRow()
//      (lib/kernel/tenant-provisioning-spec.ts) puts 'team_lead' in AGENT_ROLES
//      so a correctly provisioned lead always has one — but the single live
//      user_type='team_lead' account does not, so that path is real today.
//   2. users.team_id — m423's rule transplanted: the person's own record is what
//      an admin last set deliberately, and it is the only option for someone
//      with no `agents` row. Same direction resolve-user-office.ts takes when it
//      puts users.location_id above agents.location_id.
//   3. team_members, active — the rich model, and a deliberate admin act ("add
//      this agent to this team at this split") through admin/team-members.ts.
//   4. agents.team_id — last, because it is also written by provisioning and
//      import paths. The explicit act wins, again m423's rule.
//
// NULL means NOT ON A TEAM, and here that is FAIL-CLOSED — the opposite of
// resolve-user-office.ts, where NULL means "not pinned, so see everything". The
// direction is inverted on purpose: an unpinned office WIDENS an admin to their
// whole brokerage, which is the right reading of "no narrowing was ever
// applied". An unresolved TEAM must never widen a team lead to their whole
// brokerage, because the owner's ruling — "teams should only see their own
// board" — IS the narrowing. A team lead with no resolvable team gets an empty
// board and is told so, not the brokerage's book.

import type { SupabaseClient } from "@supabase/supabase-js"

export type UserTeamSource = "lead" | "user" | "member" | "agent" | "none"

export interface UserTeam {
  teamId: string | null
  /** Where the answer came from — for surfaces that explain a scope to a human. */
  source: UserTeamSource
  /** The reads that were REFUSED on the way to a "no team" answer (wave 159 Dec 23 round B, lane MN2 — P2-1). Present only when
   *  one was: a caller that RECORDS "no team" (lib/kernel/financial.ts createCommissionRecord's explicit null stamp) must not
   *  record it on an answer a refusal produced. Absent on every answer that found a team. */
  refused?: string[]
}

/**
 * The precedence rule itself, as a pure function.
 *
 * MODULE-PRIVATE ON PURPOSE, unlike its twin pickUserOffice.
 *
 * It was written exported, to mirror pickUserOffice — which five callers use
 * because they already hold the user and agent rows and would otherwise re-query
 * to re-derive what they are holding. No caller holds all FOUR team sources
 * today, so exporting this published a function with nothing on the other end,
 * and test:orphan-exports said so: "a new export with no caller is an unfinished
 * feature."
 *
 * It is not deleted and it is not unfinished — resolveUserTeam() below calls it
 * three times and IS wired (app/dashboard/team/page.tsx). It is simply internal
 * until a caller genuinely holds the rows. Export it that day; a speculative
 * export is the same dead weight as a column with no writer, which is exactly
 * what this codebase keeps clearing out.
 */
function pickUserTeam(
  leadOfTeamId: string | null | undefined,
  userTeamId: string | null | undefined,
  memberTeamId: string | null | undefined,
  agentTeamId: string | null | undefined,
): UserTeam {
  if (leadOfTeamId) return { teamId: leadOfTeamId, source: "lead" }
  if (userTeamId) return { teamId: userTeamId, source: "user" }
  if (memberTeamId) return { teamId: memberTeamId, source: "member" }
  if (agentTeamId) return { teamId: agentTeamId, source: "agent" }
  return { teamId: null, source: "none" }
}

/** An active team_members row: is_active AND not past its effective_to.
 *
 *  removeTeamMember() (app/actions/admin/team-members.ts) sets both together, so
 *  on any row the existing readers see the two agree. Checking both anyway is
 *  strictly narrower than the `is_active` those readers use, and narrowing is
 *  the safe direction here: the only thing it can ever do is drop somebody who
 *  has already left the team out of that team's money. Matches the same pair of
 *  conditions in public.resolve_team_id().
 */
function isCurrentMembership(row: { is_active?: boolean | null; effective_to?: string | null }): boolean {
  if (!row.is_active) return false
  if (!row.effective_to) return true
  return row.effective_to >= new Date().toISOString().slice(0, 10)
}

/**
 * "DO YOU LEAD A TEAM?" — the app-side twin of public.current_user_led_team_id()
 * (migration m444), which returns `teams.id WHERE team_lead_id = auth.uid() AND
 * deleted_at IS NULL`. Same query, same NULL, same fail-closed reading.
 *
 * THIS IS THE ONLY LEGITIMATE TEST FOR "IS A TEAM LEAD", and the reason it has to
 * exist separately from resolveUserTeam() is that the two questions are NOT the
 * same question. resolveUserTeam() answers "which team is this person ON" and
 * falls through four sources, so it returns a team for an ordinary member too.
 * "Do you LEAD one" has exactly one source — the `teams.team_lead_id` FK — and a
 * member must answer NO.
 *
 * The owner's ruling is "a team lead is an agent that runs their own team", and
 * measured on the live database the `user_type` label is INVERTED on both
 * accounts that exist: teamlead@vip.demo is user_type='agent' and runs one team,
 * while buyer@yourbrokerage.com is user_type='team_lead' and runs none. So
 * `user_type === 'team_lead'` gives the real lead a personal-only scope and hands
 * the other account a team scope for a team that does not exist. A ROLE LABEL IS
 * NOT A FACT; the FK is.
 *
 * NULL is fail-closed here for the reason set out in this module's header: an
 * unresolved TEAM must never widen anybody to their brokerage. A refused read is
 * logged loudly because supabase-js RESOLVES it, and NULL cannot distinguish
 * "permission denied" from "leads nobody" — which is exactly the ambiguity the
 * return shape below now makes the CALLER'S problem to handle, not this
 * function's to swallow.
 *
 * MERGED (§1, orphan doctrine, DUPLICATES ROUND 3, 2026-09-11): this function
 * used to return bare `string | null`, and lib/teams/team-scope.ts carried a
 * SECOND `resolveLedTeamId` with the SAME name and the SAME purpose that
 * returned `{ ok: true; teamId } | { ok: false; error }` instead — because its
 * three callers (commission-agreement, team-members, qr-management) are
 * authorization gates that must tell a REFUSED read apart from "leads nothing"
 * in the message they show the caller, not just in a server log line. Neither
 * copy was a strict superset of the other: this one fixed the multi-led-team
 * ambiguity (below), the other fixed the swallowed-refusal ambiguity. The
 * survivor now does both — the `{ ok, error }` shape is ADOPTED from the
 * duplicate; team-scope.ts's copy is deleted with a tombstone naming this
 * file:line. See resolveLedTeamId's two other callers (team-branding.ts,
 * dashboard/financials/team/page.tsx) for the pre-merge call shape.
 */
export async function resolveLedTeamId(
  client: SupabaseClient<any, any, any>,
  userId: string,
): Promise<{ ok: true; teamId: string | null } | { ok: false; error: string }> {
  // TWO ROWS ARE FETCHED, NOT ONE, and the order is explicit.
  //
  // MEASURED: `teams` has NO unique index on team_lead_id, and nothing in the
  // app prevents one person leading two teams — the territory surface already
  // models led teams as a LIST (`viewer.ledTeamIds`). The previous `.limit(1)`
  // therefore answered a genuinely ambiguous question by taking whichever row
  // the planner happened to return first, with no ordering: the same person
  // could get a different team on two consecutive calls, and every caller —
  // the financial workspace's access level, the team-branding write gate —
  // would silently follow it.
  //
  // Nobody leads two teams on the live database today (checked). This does not
  // decide whether they SHOULD be able to; that is a product question and is
  // deliberately left open. It only stops the answer being arbitrary when they
  // are: `created_at` makes the pick deterministic (the team they have led
  // longest), and the ambiguity is REPORTED rather than absorbed, because a
  // wrong-but-stable answer that nobody can see is worse than a loud one.
  const { data, error } = await client
    .from("teams")
    .select("id, created_at")
    .eq("team_lead_id", userId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .limit(2)

  if (error) {
    console.error(`[resolve-user-team] teams read REFUSED for ${userId}: ${error.message}`)
    return { ok: false, error: `Could not resolve your team: ${error.message}` }
  }

  const rows = (data ?? []) as Array<{ id?: string }>
  if (rows.length > 1) {
    console.error(
      `[resolve-user-team] ${userId} leads ${rows.length} teams; every caller of ` +
        `resolveLedTeamId assumes ONE. Returning the earliest-created team ` +
        `(${rows[0]?.id}) so the answer is at least deterministic. Team-scoped ` +
        `surfaces will show only that team until this is designed for.`,
    )
  }
  return { ok: true, teamId: rows[0]?.id ?? null }
}

/**
 * Resolve one person's team. `client` must be a service client or a session
 * client that can read `teams`, `users`, `team_members` and `agents`.
 *
 * `agentId` (agents.id) is optional and is used only to find a team_members row
 * for someone whose agents row this function would otherwise have to look up
 * twice — pass it when you have it.
 *
 * Errors are DESTRUCTURED and logged rather than swallowed: supabase-js resolves
 * a refused read, so `const { data }` alone would turn "permission denied" into
 * "this person has no team". Because NULL is fail-closed here, a refused read
 * degrades to an EMPTY board rather than to a widened one — but it is still
 * indistinguishable from genuinely having no team, so the log line is the only
 * way to tell them apart. Say so loudly.
 */
export async function resolveUserTeam(
  client: SupabaseClient<any, any, any>,
  userId: string,
  agentId?: string | null,
): Promise<UserTeam> {
  // Step 1 IS the lead-link question, so it is the same call resolveLedTeamId()
  // makes rather than a second copy of that query written out here. A REFUSED
  // read here falls through to the remaining steps rather than aborting —
  // resolveUserTeam has three more sources to try, and the caller's own log
  // line already recorded the refusal.
  const ledOf = await resolveLedTeamId(client, userId)
  if (ledOf.ok && ledOf.teamId) return pickUserTeam(ledOf.teamId, null, null, null)
  const refused: string[] = ledOf.ok ? [] : ["teams"]

  const { data: userRow, error: userErr } = await client
    .from("users")
    .select("team_id")
    .eq("id", userId)
    .maybeSingle()

  if (userErr) {
    console.error(`[resolve-user-team] users read REFUSED for ${userId}: ${userErr.message}`)
    refused.push("users")
  }
  const fromUser = (userRow as { team_id?: string | null } | null)?.team_id ?? null
  if (fromUser) return pickUserTeam(null, fromUser, null, null)

  // The agents row answers step 4 directly and supplies the id step 3 needs, so
  // it is read once and used for both.
  const { data: agentRow, error: agentErr } = await client
    .from("agents")
    .select("id, team_id")
    .eq("user_id", userId)
    .maybeSingle()

  if (agentErr) {
    console.error(`[resolve-user-team] agents read REFUSED for ${userId}: ${agentErr.message}`)
    refused.push("agents")
  }
  const resolvedAgentId = agentId ?? (agentRow as { id?: string } | null)?.id ?? null
  const fromAgent = (agentRow as { team_id?: string | null } | null)?.team_id ?? null

  let fromMember: string | null = null
  if (resolvedAgentId) {
    const { data: memberRows, error: memberErr } = await client
      .from("team_members")
      .select("team_id, is_active, effective_from, effective_to")
      .eq("agent_id", resolvedAgentId)
      .eq("is_active", true)
      .order("effective_from", { ascending: false })

    if (memberErr) {
      console.error(`[resolve-user-team] team_members read REFUSED for agent ${resolvedAgentId}: ${memberErr.message}`)
      refused.push("team_members")
    }
    const current = ((memberRows ?? []) as Array<{ team_id: string; is_active: boolean; effective_to: string | null }>)
      .find(isCurrentMembership)
    fromMember = current?.team_id ?? null
  }

  const picked = pickUserTeam(null, null, fromMember, fromAgent)
  return refused.length > 0 && !picked.teamId ? { ...picked, refused } : picked
}

/**
 * A row that may carry a team (a team-authored lesson, a team-only play) is in a person's scope when it is TENANT-WIDE
 * (no team) or belongs to the person's OWN team. An unresolved team (null) sees tenant-wide rows only — fail closed: "nobody
 * could tell which team this is" must never widen to "every team's rows" (CLAUDE.md §4: a team is a mini brokerage).
 * Pure, so the rule is the same wherever a team-scoped row is offered to someone.
 */
export function rowInTeamScope(rowTeamId: string | null | undefined, actorTeamId: string | null | undefined): boolean {
  if (!rowTeamId) return true
  return !!actorTeamId && rowTeamId === actorTeamId
}

/**
 * WAVE 159 round Z (ZRB A8): ONE tenant-wide roster read, paged to the end. PostgREST answers at most its max-rows per request
 * (1000 on a default Supabase project) and says nothing when it cuts a result short, so a roster read with no paging silently
 * dropped every agent, membership or team past the cap — a reach rule built on it took those agents' work away from their lead,
 * and a truncated team list could even make a lead look like the lead of EVERY team (lead-visibility's collapse rule). Pages are
 * ROSTER_PAGE_ROWS — below that default — and the caller orders them by a unique column so a boundary is stable; a page shorter
 * than asked is the end. FAIL CLOSED: a refused page refuses the whole read, and a read still going after ROSTER_PAGE_CEILING
 * pages refuses in words rather than return a partial roster.
 * BLIND SPOT: a project whose max-rows is set BELOW ROSTER_PAGE_ROWS would end every read after its first page.
 */
const ROSTER_PAGE_ROWS = 500
const ROSTER_PAGE_CEILING = 200
export async function readRosterPages<T>(
  page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message?: string } | null }>,
): Promise<{ ok: true; rows: T[] } | { ok: false; error: string }> {
  const rows: T[] = []
  for (let i = 0; i < ROSTER_PAGE_CEILING; i++) {
    const from = i * ROSTER_PAGE_ROWS
    const { data, error } = await page(from, from + ROSTER_PAGE_ROWS - 1)
    if (error) return { ok: false, error: error.message ?? "refused" }
    const got = (Array.isArray(data) ? data : []) as T[]
    rows.push(...got)
    if (got.length < ROSTER_PAGE_ROWS) return { ok: true, rows }
  }
  return { ok: false, error: `more than ${ROSTER_PAGE_ROWS * ROSTER_PAGE_CEILING} rows — refused rather than read in part` }
}

/** One agent of a tenant and the ONE team the precedence rule puts them on (null = on no team). */
export interface TenantAgentTeam {
  agentId: string
  userId: string | null
  teamId: string | null
  source: UserTeamSource
}

/**
 * EVERY agent of ONE tenant, each put through the precedence rule above — the tenant-wide form of resolveUserTeam(), read
 * once. FAIL CLOSED: any refused read is `{ ok: false }` (naming what could not be read), never a partial roster — a reach
 * rule built on a half-read roster would quietly hand an agent's work to whichever team the surviving source names.
 *
 * Wave 159, round Z, lane ZA2 (team transfer, the integrator's two reach defects): lib/auth/lead-visibility.ts builds the
 * team lead's roster on this, so the contact gate, the contact list and the contact search judge "which team is this agent on
 * NOW" by the rule public.agent_team_id() applies in RLS (m431). Before, that roster took the UNION of agents.team_id and
 * every active team_members row: the transfer writers (app/actions/admin/agent-profile.ts and lib/kernel/users.ts
 * assignUserToTeam) set users.team_id and agents.team_id and deliberately leave the roster row alone — it carries the
 * commission split terms — so the OLD team's still-active row kept the old lead's reach. Under the precedence users.team_id
 * outranks that row, which is exactly what the transfer writer says it relies on.
 *
 * Every read is pinned to the tenant. The lead link counts live teams only, and when a person leads several the earliest
 * created wins (resolveLedTeamId's rule). A membership is current by isCurrentMembership, newest effective_from first.
 */
export async function resolveTenantAgentTeams(
  client: SupabaseClient<any, any, any>,
  brokerageId: string,
): Promise<{ ok: true; agents: TenantAgentTeam[] } | { ok: false; error: string; degraded: string[] }> {
  if (!brokerageId) return { ok: false, error: "No tenant to read", degraded: ["brokerage"] }
  // Each read is paged to the end (readRosterPages, above), ordered by its primary key so a page boundary is stable.
  const [teamsRes, agentsRes, membersRes, usersRes] = await Promise.all([
    readRosterPages<{ id: string; team_lead_id: string | null; created_at: string | null }>((from, to) => client.from("teams").select("id, team_lead_id, created_at").eq("brokerage_id", brokerageId).is("deleted_at", null)
      .order("id", { ascending: true }).range(from, to)),
    readRosterPages<{ id: string; user_id: string | null; team_id: string | null }>((from, to) => client.from("agents").select("id, user_id, team_id").eq("brokerage_id", brokerageId)
      .order("id", { ascending: true }).range(from, to)),
    readRosterPages<{ agent_id: string | null; team_id: string | null; is_active: boolean; effective_from: string | null; effective_to: string | null }>((from, to) => client.from("team_members").select("id, agent_id, team_id, is_active, effective_from, effective_to")
      .eq("brokerage_id", brokerageId).eq("is_active", true).order("id", { ascending: true }).range(from, to)),
    readRosterPages<{ id: string; team_id: string | null }>((from, to) => client.from("users").select("id, team_id").eq("brokerage_id", brokerageId).not("team_id", "is", null)
      .order("id", { ascending: true }).range(from, to)),
  ])
  const degraded = ([["teams", teamsRes], ["agents", agentsRes], ["team_members", membersRes], ["users", usersRes]] as const)
    .filter(([, r]) => !r.ok).map(([name]) => name as string)
  if (!teamsRes.ok || !agentsRes.ok || !membersRes.ok || !usersRes.ok) {
    console.error(`[resolve-tenant-agent-teams] ${degraded.join(", ")} read REFUSED for tenant ${brokerageId}`)
    return { ok: false, error: `Could not read the team roster (${degraded.join(", ")})`, degraded }
  }

  // The earliest-created live team a person leads (resolveLedTeamId's rule), decided here rather than by the read's order —
  // the pages are ordered by id for a stable boundary. A team with no created_at sorts last, as `order("created_at")` put it.
  const ledByUser = new Map<string, string>()
  const teamsByAge = [...teamsRes.rows].sort((a, b) => (a.created_at ?? "\uffff").localeCompare(b.created_at ?? "\uffff") || a.id.localeCompare(b.id))
  for (const t of teamsByAge) {
    if (t.team_lead_id && !ledByUser.has(t.team_lead_id)) ledByUser.set(t.team_lead_id, t.id)
  }
  const userTeam = new Map(usersRes.rows.map((u) => [u.id, u.team_id]))
  const memberTeam = new Map<string, string>()
  const memberships = membersRes.rows
    .filter(isCurrentMembership)
    .sort((a, b) => (b.effective_from ?? "").localeCompare(a.effective_from ?? ""))
  for (const m of memberships) if (m.agent_id && m.team_id && !memberTeam.has(m.agent_id)) memberTeam.set(m.agent_id, m.team_id)

  const agents = agentsRes.rows.map((a) => {
    const picked = pickUserTeam(a.user_id ? ledByUser.get(a.user_id) : null, a.user_id ? userTeam.get(a.user_id) : null, memberTeam.get(a.id), a.team_id)
    return { agentId: a.id, userId: a.user_id ?? null, teamId: picked.teamId, source: picked.source }
  })
  return { ok: true, agents }
}

/**
 * The other direction: given a team, which `agents.id`s are on it RIGHT NOW.
 *
 * Not a plain union of the four sources — that would be WIDER than
 * resolveUserTeam() and the two would disagree, which is the exact defect this
 * module exists to end. Instead the four sources produce CANDIDATES, and each
 * candidate is then put back through the same precedence: an agent belongs to
 * this team only if the rule says this team is the one they are on. So the
 * roster and the individual answer can never contradict each other, and both
 * match what public.resolve_team_id() enforces in RLS.
 *
 * Wave 159, round Z, lane ZA2: the candidate pass is resolveTenantAgentTeams (above) — one reader of the four sources, so
 * this roster and the team lead's contact reach (lib/auth/lead-visibility.ts) cannot drift. Two consequences, both narrower:
 * a member who LEADS another team is that team's (the precedence's first step, which the old per-team pass only applied to
 * this team's own lead), and a refused read now returns NO agents with the refusal named in `degraded` instead of a roster
 * built from whichever reads survived.
 */
export async function resolveTeamAgentIds(
  client: SupabaseClient<any, any, any>,
  teamId: string,
): Promise<{ agentIds: string[]; degraded: string[] }> {
  // The team first and on its own: every other read is scoped to ITS brokerage,
  // not to the caller's. A service client is not subject to RLS, so an unscoped
  // `select` here would pull every agent on the platform into the candidate set.
  const teamRes = await client
    .from("teams")
    .select("id, brokerage_id")
    .eq("id", teamId)
    .is("deleted_at", null)
    .maybeSingle()

  if (teamRes.error) {
    console.error(`[resolve-team-agents] teams read REFUSED for ${teamId}: ${teamRes.error.message}`)
    return { agentIds: [], degraded: ["teams"] }
  }
  const team = teamRes.data as { id: string; brokerage_id: string } | null
  if (!team) return { agentIds: [], degraded: [] }

  const tenant = await resolveTenantAgentTeams(client, team.brokerage_id)
  if (!tenant.ok) return { agentIds: [], degraded: tenant.degraded }
  return { agentIds: tenant.agents.filter((a) => a.teamId === teamId).map((a) => a.agentId), degraded: [] }
}
