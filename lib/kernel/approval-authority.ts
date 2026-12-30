// lib/kernel/approval-authority.ts
//
// CONTRACT C5 — WHO APPROVES A TENANT'S OWN ASSET (wave 146, lane 146E; owner ruling 9, 2026-10-29: "The brokerage
// doesn't only approve tv ads. the tenants approve their own ads/posts, etc. assets.").
//
// ONE answer for every publish door (ads, ad audiences, TV spots, social posts, videos, assets, publications): the
// tenant-authorized human who OWNS the asset approves it; the oversight chain above them (the team lead of the team
// that owns it, then the brokerage's admin roster) may approve as supervision; the BROKERAGE is the required approver
// ONLY where the tenant's own policy or a legal requirement the tenant has recorded says so. Nothing here invents a
// legal rule: a legal requirement is a policy entry whose basis is "legal_requirement" with its cited source — the
// same attestation shape the coming-soon and adaptive-vocabulary policies use.
//
// Built on the survivors, not beside them (§1, LAW 2):
//   · the seat roster — lib/auth/resolve-user-role.ts TENANT_ADMIN_USER_TYPES (derived, never retyped), through
//     lib/kernel/org-recipients.ts ORG_STAFF_ROLES (the roster minus team_lead — the brokerage-level seats);
//   · team lead — teams.team_lead_id (a users.id; CLAUDE.md §4 "Team lead anchors on teams.team_lead_id"); an agent's
//     team — the ONE team precedence rule (lib/kernel/resolve-user-team.ts, through agentTeamIds below), never a
//     team_members read of its own; agents.id ↔ users.id crossed through agents.user_id (§3);
//   · the approvals themselves stay where they live (approval_items, social_posts.approved_by, the per-table
//     approval_status columns and the unified queue lib/kernel/approval-queue-aggregator.ts) — this module decides
//     WHO, it stores nothing.
//
// FAIL CLOSED (§4): a read that is refused is a refusal with its reason, never "nobody needs to approve"; an
// unreadable publication policy is treated as REQUIRING brokerage approval (the stricter answer), and says so.
// Tenant comes from the caller's verified context — every read below is pinned to it.

import { ORG_STAFF_ROLES } from "@/lib/kernel/org-recipients"
import { TENANT_COMMERCE_ADMIN_USER_TYPES, TENANT_ADMIN_USER_TYPES, BROKERAGE_FINANCE_ADMIN_USER_TYPES, AGENT_ACTION_APPROVER_USER_TYPES, isAdminOrBroker } from "@/lib/auth/resolve-user-role"
import { isMachineActorSeat } from "@/lib/platform/platform-staff-roster"

type Db = { from: (table: string) => any }

/** Every asset kind a publish door asks about (one vocabulary, §6). */
export const APPROVAL_ASSET_KINDS = ["ad_creative", "ad_campaign", "ad_audience", "tv_spot", "social_post", "video", "asset", "publication"] as const
export type ApprovalAssetKind = (typeof APPROVAL_ASSET_KINDS)[number]

/** brokerage_settings.settings key the tenant records its approval policy under (versioned like every tenant policy;
 *  registration in lib/kernel/tenant-policy.ts TENANT_POLICY_SETTINGS_KEYS is lane 146G's — see lane 146E notes).
 *  Shape: { require_brokerage_approval: { [assetKind]: { basis: "brokerage_policy" | "legal_requirement",
 *  source?: string, attested_by?: string, attested_at?: string } } }. Absent = no brokerage requirement. */
export const PUBLICATION_APPROVAL_POLICY_KEY = "publication_approval"

export interface ApproverScope {
  /** teams.id that owns the asset (a team asset). */
  teamId?: string | null
  /** agents.id that owns the asset (an agent's own asset). */
  agentId?: string | null
  /** users.id of the owning agent when the table stores the users.id (ad_campaigns.agent_user_id). */
  agentUserId?: string | null
}

export interface ApproverForInput {
  /** The VERIFIED tenant (session / the tenant-owned row) — never a request body (§4). */
  brokerageId: string
  assetKind: ApprovalAssetKind
  scope: ApproverScope
  client?: Db
}

export type ApproverTier = "owner_agent" | "team_lead" | "tenant_admin" | "tenant_principal"

export type ApproverDecision =
  | {
      ok: true
      assetKind: ApprovalAssetKind
      tier: ApproverTier
      /** Who is ASKED (notified) first — the owner, or whoever the policy names. */
      primaryUserIds: string[]
      /** Everyone whose approval counts: the primary plus the oversight chain (or, when the brokerage is required,
       *  the brokerage roster only). */
      permittedUserIds: string[]
      brokerageApprovalRequired: boolean
      basis: "owner" | "team" | "brokerage_asset" | "brokerage_policy" | "legal_requirement" | "policy_unreadable" | "solo_tenant"
      /** The policy entry that imposed brokerage approval (`publication_approval.<kind>`), else null. */
      policyRef: string | null
      reason: string
    }
  | { ok: false; reason: string }

async function db(client?: Db): Promise<Db> {
  if (client) return client
  const { createServiceClient } = await import("@/lib/supabase/service")
  return createServiceClient() as unknown as Db
}

/**
 * AN AGENT'S TEAM, FOR AUTHORITY (wave 159 round QZ, lane QA — cross-lane with lane QM2). The ONE team precedence rule: the
 * team the person LEADS → users.team_id → an in-force roster row (is_active and an effective window that has not closed) →
 * agents.team_id (lib/kernel/resolve-user-team.ts). After QM2, team_members is the historical commission roster: a row left
 * behind by a team move, or one whose window closed, grants NO operational reach. The four reads this replaces each asked
 * team_members alone for every active row, so a FORMER team lead kept approving the agent's pieces and kept a borrowed grant
 * alive after the agent's own record said they had moved. Read through the TENANT resolver because it fails closed (any
 * refused roster read refuses); the one-person resolveUserTeam logs a refusal and falls through to a lower-precedence source,
 * which an authority check must not do. One team or none — never a list of every roster row.
 */
async function agentTeamIds(svc: Db, brokerageId: string, agentId: string): Promise<{ ok: true; teamIds: string[] } | { ok: false; reason: string }> {
  const { resolveTenantAgentTeams } = await import("@/lib/kernel/resolve-user-team")
  const r = await resolveTenantAgentTeams(svc as never, brokerageId)
  if (!r.ok) return { ok: false, reason: `the team roster could not be read (${r.degraded.join(", ") || r.error})` }
  const teamId = r.agents.find((a) => a.agentId === agentId)?.teamId ?? null
  return { ok: true, teamIds: teamId ? [teamId] : [] }
}

/** The brokerage-level approvers: users of this tenant whose seat is on the roster (ORG_STAFF_ROLES), plus role GRANTS
 *  pinned to this tenant (user_role_assignments — the second half of is_brokerage_admin()). Errors are READ. `seatSet` narrows the
 *  roster by a set DERIVED from it (the standing-policy signers, STANDING_POLICY_SIGNER_ROLES) — never a list typed beside it. */
async function brokerageApprovers(svc: Db, brokerageId: string, seatSet: Iterable<string> = ORG_STAFF_ROLES): Promise<{ ok: true; ids: string[] } | { ok: false; reason: string }> {
  const roles = [...seatSet]
  const { data: seats, error } = await svc.from("users").select("id").eq("brokerage_id", brokerageId).in("user_type", roles)
  if (error) return { ok: false, reason: `the brokerage's approver seats could not be read (${error.message ?? "refused"})` }
  const { data: grants, error: gErr } = await svc.from("user_role_assignments").select("user_id").eq("brokerage_id", brokerageId).in("role", roles)
  if (gErr) return { ok: false, reason: `the brokerage's approver grants could not be read (${gErr.message ?? "refused"})` }
  const ids = new Set<string>()
  for (const r of (seats ?? []) as Array<{ id: string | null }>) if (r.id) ids.add(r.id)
  for (const r of (grants ?? []) as Array<{ user_id: string | null }>) if (r.user_id) ids.add(r.user_id)
  return { ok: true, ids: [...ids] }
}

/** The tenant's recorded requirement for this kind, or null; unreadable is its own answer. */
async function brokerageRequirement(svc: Db, brokerageId: string, kind: ApprovalAssetKind): Promise<{ readable: true; entry: { basis: string; source?: string } | null } | { readable: false; reason: string }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { readable: false, reason: error.message ?? "refused" }
  const policy = ((data as { settings?: Record<string, unknown> | null } | null)?.settings ?? {})[PUBLICATION_APPROVAL_POLICY_KEY] as
    | { require_brokerage_approval?: Record<string, { basis?: unknown; source?: unknown } | null> } | undefined
  const entry = policy?.require_brokerage_approval?.[kind]
  if (!entry) return { readable: true, entry: null }
  const basis = entry.basis === "legal_requirement" ? "legal_requirement" : "brokerage_policy"
  return { readable: true, entry: { basis, ...(typeof entry.source === "string" ? { source: entry.source } : {}) } }
}

/**
 * THE C5 ANSWER: who approves this tenant's asset of this kind at this scope.
 *
 *   policy requires the brokerage (or the policy is unreadable) → the brokerage roster, only;
 *   an agent's own asset   → the agent approves; their team lead and the brokerage roster may approve as oversight;
 *   a team's asset         → the team lead approves; the brokerage roster may approve as oversight;
 *   a brokerage asset      → the brokerage roster (a solo tenant with no roster: its one active agent).
 */
export async function approverFor(input: ApproverForInput): Promise<ApproverDecision> {
  if (!input.brokerageId) return { ok: false, reason: "no tenant — an approver cannot be chosen outside a brokerage" }
  if (!(APPROVAL_ASSET_KINDS as readonly string[]).includes(input.assetKind)) return { ok: false, reason: `unknown asset kind '${String(input.assetKind)}'` }
  try {
    const svc = await db(input.client)
    const kind = input.assetKind

    // ── the owner (an agent's own asset) ──
    let ownerUserId: string | null = null
    let ownerAgentId: string | null = input.scope.agentId ?? null
    if (ownerAgentId) {
      const { data, error } = await svc.from("agents").select("id, user_id, brokerage_id, team_id").eq("id", ownerAgentId).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (error) return { ok: false, reason: `the owning agent could not be read (${error.message ?? "refused"})` }
      if (!data) return { ok: false, reason: "the owning agent is not in this brokerage" }
      ownerUserId = (data as { user_id: string | null }).user_id ?? null
      if (!ownerUserId) return { ok: false, reason: "the owning agent has no user seat to approve with" }
    } else if (input.scope.agentUserId) {
      const { data, error } = await svc.from("agents").select("id, user_id").eq("user_id", input.scope.agentUserId).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (error) return { ok: false, reason: `the owning agent could not be read (${error.message ?? "refused"})` }
      if (data) { ownerUserId = input.scope.agentUserId; ownerAgentId = (data as { id: string }).id }
      else {
        // A users.id that is not an agent here (a broker who made it) — a brokerage-level asset, decided below.
        const { data: u, error: uErr } = await svc.from("users").select("id").eq("id", input.scope.agentUserId).eq("brokerage_id", input.brokerageId).maybeSingle()
        if (uErr) return { ok: false, reason: `the asset's owner could not be read (${uErr.message ?? "refused"})` }
        if (!u) return { ok: false, reason: "the asset's owner is not in this brokerage" }
      }
    }

    // ── the team (the asset's own team, else the owner's team by the one precedence rule — never a roster row alone) ──
    let teamId: string | null = input.scope.teamId ?? null
    if (!teamId && ownerAgentId) {
      const t = await agentTeamIds(svc, input.brokerageId, ownerAgentId)
      if (!t.ok) return { ok: false, reason: `the owner's team could not be read (${t.reason})` }
      teamId = t.teamIds[0] ?? null
    }
    let teamLeadUserId: string | null = null
    if (teamId) {
      const { data: t, error: tErr } = await svc.from("teams").select("id, team_lead_id").eq("id", teamId).eq("brokerage_id", input.brokerageId).is("deleted_at", null).maybeSingle()
      if (tErr) return { ok: false, reason: `the owning team could not be read (${tErr.message ?? "refused"})` }
      if (!t && input.scope.teamId) return { ok: false, reason: "the owning team is not in this brokerage" }
      teamLeadUserId = (t as { team_lead_id: string | null } | null)?.team_lead_id ?? null
    }

    const roster = await brokerageApprovers(svc, input.brokerageId)
    if (!roster.ok) return { ok: false, reason: roster.reason }

    // ── the tenant's recorded requirement (or a legal requirement it recorded) ──
    const req = await brokerageRequirement(svc, input.brokerageId, kind)
    const required = !req.readable || req.entry !== null
    if (required) {
      if (roster.ids.length === 0) return { ok: false, reason: "the brokerage must approve this asset, but no broker / admin seat exists to approve it" }
      const basis = !req.readable ? "policy_unreadable" : (req.entry!.basis === "legal_requirement" ? "legal_requirement" : "brokerage_policy")
      return {
        ok: true, assetKind: kind, tier: "tenant_admin", primaryUserIds: roster.ids, permittedUserIds: roster.ids, brokerageApprovalRequired: true, basis,
        policyRef: req.readable ? `${PUBLICATION_APPROVAL_POLICY_KEY}.${kind}` : null,
        reason: !req.readable
          ? `the publication policy could not be read (${req.reason}) — the brokerage approves until it can (fail closed)`
          : `the brokerage approves ${kind} here: ${basis === "legal_requirement" ? "a recorded legal requirement" : "the brokerage's own policy"}${req.entry!.source ? ` (${req.entry!.source})` : ""}`,
      }
    }

    const oversight = (extra: Array<string | null>) => [...new Set([...extra.filter((x): x is string => !!x), ...roster.ids])]
    if (ownerUserId) {
      return { ok: true, assetKind: kind, tier: "owner_agent", primaryUserIds: [ownerUserId], permittedUserIds: oversight([ownerUserId, teamLeadUserId]), brokerageApprovalRequired: false, basis: "owner", policyRef: null, reason: "the agent approves their own asset (their team lead and the brokerage may approve as oversight)" }
    }
    if (teamId) {
      if (teamLeadUserId) return { ok: true, assetKind: kind, tier: "team_lead", primaryUserIds: [teamLeadUserId], permittedUserIds: oversight([teamLeadUserId]), brokerageApprovalRequired: false, basis: "team", policyRef: null, reason: "the team lead approves the team's asset (the brokerage may approve as oversight)" }
      if (roster.ids.length === 0) return { ok: false, reason: "the team has no lead and the brokerage has no broker / admin seat — nobody can approve this asset" }
      return { ok: true, assetKind: kind, tier: "tenant_admin", primaryUserIds: roster.ids, permittedUserIds: roster.ids, brokerageApprovalRequired: false, basis: "team", policyRef: null, reason: "the team has no lead — the brokerage approves its asset" }
    }
    if (roster.ids.length > 0) {
      return { ok: true, assetKind: kind, tier: "tenant_admin", primaryUserIds: roster.ids, permittedUserIds: roster.ids, brokerageApprovalRequired: false, basis: "brokerage_asset", policyRef: null, reason: "a brokerage asset — the brokerage's broker / admin seats approve it" }
    }
    // A SOLO tenant (no roster): its one active agent is the principal. More than one agent and no roster = nobody.
    const { data: agents, error: aErr } = await svc.from("agents").select("user_id").eq("brokerage_id", input.brokerageId).eq("is_active", true).not("user_id", "is", null).limit(2)
    if (aErr) return { ok: false, reason: `the tenant's agents could not be read (${aErr.message ?? "refused"})` }
    const principals = ((agents ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((x): x is string => !!x)
    if (principals.length === 1) return { ok: true, assetKind: kind, tier: "tenant_principal", primaryUserIds: principals, permittedUserIds: principals, brokerageApprovalRequired: false, basis: "solo_tenant", policyRef: null, reason: "a solo tenant — its one agent is the principal who approves" }
    return { ok: false, reason: "a brokerage asset, and the brokerage has no broker / admin seat to approve it" }
  } catch (e) {
    return { ok: false, reason: `approver could not be decided: ${(e as Error)?.message ?? String(e)}` }
  }
}

/** The scope a known asset table carries (tenant-pinned read). Unknown table = refused, never guessed. */
async function scopeOfAsset(svc: Db, brokerageId: string, assetTable: string, assetId: string): Promise<{ ok: true; scope: ApproverScope } | { ok: false; reason: string }> {
  const fromVisibility = (r: { agent_user_id?: string | null; team_id?: string | null; visibility_scope?: string | null; scope_type?: string | null }): ApproverScope => {
    const vis = r.visibility_scope ?? r.scope_type ?? null
    if (vis === "team" && r.team_id) return { teamId: r.team_id }
    if (vis === "agent" && r.agent_user_id) return { agentUserId: r.agent_user_id }
    if (vis == null && r.agent_user_id) return { agentUserId: r.agent_user_id }
    return {}
  }
  if (assetTable === "ad_campaigns") {
    const { data, error } = await svc.from("ad_campaigns").select("id, agent_user_id, team_id, visibility_scope").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `campaign read refused: ${error.message ?? "refused"}` }
    if (!data) return { ok: false, reason: "campaign not in this brokerage" }
    return { ok: true, scope: fromVisibility(data) }
  }
  if (assetTable === "ad_creative_variations") {
    const { data, error } = await svc.from("ad_creative_variations").select("id, ad_campaign_id").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `creative read refused: ${error.message ?? "refused"}` }
    if (!data) return { ok: false, reason: "creative not in this brokerage" }
    const campaignId = (data as { ad_campaign_id: string | null }).ad_campaign_id
    if (!campaignId) return { ok: true, scope: {} }
    return scopeOfAsset(svc, brokerageId, "ad_campaigns", campaignId)
  }
  if (assetTable === "facebook_custom_audiences") {
    const { data, error } = await svc.from("facebook_custom_audiences").select("id, agent_user_id, scope_type").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `audience read refused: ${error.message ?? "refused"}` }
    if (!data) return { ok: false, reason: "audience not in this brokerage" }
    return { ok: true, scope: fromVisibility(data) }
  }
  if (assetTable === "social_posts") {
    const { data, error } = await svc.from("social_posts").select("id, agent_id, user_id").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `post read refused: ${error.message ?? "refused"}` }
    if (!data) return { ok: false, reason: "post not in this brokerage" }
    const p = data as { agent_id: string | null; user_id: string | null }
    return { ok: true, scope: p.agent_id ? { agentId: p.agent_id } : p.user_id ? { agentUserId: p.user_id } : {} }
  }
  // OI-P7-4 (lane YF): a newsletter, blog post or podcast episode is advertising too — its scope for the publishing-policy check,
  // by the same owner columns decideContentPieceApproval reads (CONTENT_PIECE_OWNER). Lane YL (integrator ruling, pass 11:
  // "Direct mail is advertising"): a mailer's scope is its agent the same way (direct_mail_campaigns.agent_id).
  if (assetTable === "newsletter_campaigns" || assetTable === "podcast_episodes" || assetTable === "direct_mail_campaigns") {
    const { data, error } = await svc.from(assetTable).select("id, agent_id").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `piece read refused: ${error.message ?? "refused"}` }
    if (!data) return { ok: false, reason: "piece not in this brokerage" }
    const agentId = (data as { agent_id: string | null }).agent_id
    return { ok: true, scope: agentId ? { agentId } : {} }
  }
  if (assetTable === "blog_posts") {
    const { data, error } = await svc.from("blog_posts").select("id, agent_user_id, team_id, visibility_scope").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `post read refused: ${error.message ?? "refused"}` }
    if (!data) return { ok: false, reason: "post not in this brokerage" }
    return { ok: true, scope: fromVisibility(data) }
  }
  return { ok: false, reason: `no approval scope is declared for '${assetTable}'` }
}

/**
 * N25 — NO AI SEAT MAY APPROVE (wave 159 round QZ, lane AU; architectural law 4: "AI manager → tool → authority → policy →
 * capability → domain service. An AI seat is a MACHINE actor; it executes and never authorises").
 * The ONE door check every approval / signature / decision door asks before it admits a person. A seat is a machine when its
 * own row says so (lib/platform/platform-staff-roster.ts isMachineActorSeat: a non-human platform_role, or the service seat
 * type 'system') OR when ITS OWN BROKERAGE names it as its AI ISA (brokerages.ai_isa_system_user_id). A machine acts only through
 * decideMachineRelease under a standing grant a PERSON recorded; it is never the person who decides.
 * WAVE 159 Dec 23 round B (lane MN2 — independent review A, P2-2): the naming used to count from ANY tenant, and a brokerage
 * admin may write any column of their own brokerages row (063 brokerages_update), so an admin of tenant X could name a broker of
 * tenant Y as X's AI ISA and remove Y's approver from every door — and void every standing grant they had signed. A naming now
 * counts only from the seat's OWN brokerage (users.brokerage_id); a machine whose own row says so is a machine wherever it sits.
 * Returns the refusal sentence, or null for a person. FAIL CLOSED: a seat that cannot be read, or a refused tenant read, refuses.
 */
export async function machineDeciderRefusal(client: Db | undefined, userId: string): Promise<string | null> {
  if (!userId) return "no approver — an approval is a person's act"
  const svc = await db(client)
  // brokerages.ai_isa_system_user_id is UNIQUE, so at most one tenant names a seat; it is read whoever names it and honoured only
  // when that tenant is the seat's own.
  const [{ data: seat, error: seatErr }, { data: named, error: namedErr }] = await Promise.all([
    svc.from("users").select("id, user_type, platform_role, brokerage_id").eq("id", userId).maybeSingle(),
    svc.from("brokerages").select("id").eq("ai_isa_system_user_id", userId).limit(5),
  ])
  if (seatErr) return `who is approving could not be read (${seatErr.message ?? "refused"}) — nothing is approved`
  if (!seat) return "who is approving could not be found — nothing is approved"
  if (namedErr) return `whether this seat is an AI ISA could not be read (${namedErr.message ?? "refused"}) — nothing is approved`
  const s = seat as { user_type?: string | null; platform_role?: string | null; brokerage_id?: string | null }
  const namedByOwnTenant = !!s.brokerage_id && ((named ?? []) as Array<{ id?: string | null }>).some((b) => b.id === s.brokerage_id)
  if (isMachineActorSeat(s.user_type, s.platform_role) || namedByOwnTenant) {
    return "this is an AI seat (an AI ISA or another machine) — a machine executes under a standing grant a person recorded and never approves, signs or decides"
  }
  return null
}

/**
 * THE SESSION FORM OF THE DOOR CHECK (wave 159 Dec 23 round B, lane MN2 — independent review A, P2-3). Every "use server" approval /
 * decision door asks this FIRST, before it reads or writes anything: the seat on the SESSION (the impersonated seat while platform
 * staff act as a tenant user — the seat whose name the approval carries) must be a person, by machineDeciderRefusal's one rule.
 * Returns the refusal sentence, or null. No session at all answers null — the door's own sign-in gate refuses that, in its own
 * words. FAIL CLOSED: a session the identity resolver could not read, while a signed-in user exists, is checked on that user; a
 * session that cannot be read at all refuses. scripts/wave159-mn2-guard.ts holds every approve / decide door to calling it.
 */
export async function machineDeciderRefusalForSession(client?: Db): Promise<string | null> {
  // The SAME session reader the doors import: lib/identity/get-agent-context.ts, which the "@/lib/identity" barrel re-exports — one
  // function in a running app. Both import paths are asked (a door may import either); the first that names a signed-in seat is
  // the seat checked; then the sign-in itself (supabase auth). When none names a seat: if NOTHING answered (every read threw), the
  // session is unreadable and the door refuses; if a reader cleanly answered "signed out", null (the door's own gate refuses).
  type ReadSession = () => Promise<{ isAuthenticated?: boolean; userId?: string | null } | null>
  const readers: ReadSession[] = []
  const failures: string[] = []
  let answered = 0
  const why = (e: unknown) => (e instanceof Error ? e.message : String(e))
  try {
    const { getAgentContext } = await import("@/lib/identity")
    if (typeof getAgentContext === "function") readers.push(getAgentContext)
  } catch (e) { failures.push(why(e)) }
  try { const { getAgentContext } = await import("@/lib/identity/get-agent-context"); if (typeof getAgentContext === "function" && !readers.includes(getAgentContext)) readers.push(getAgentContext) } catch (e) { failures.push(why(e)) }
  // (named imports: only the session resolver itself is reached — scripts/sessionless-use-server-census.ts adjudicates exactly it)
  let seatId: string | null = null
  for (const read of readers) {
    try {
      const ctx = await read()
      answered++
      if (ctx?.isAuthenticated && ctx.userId) { seatId = ctx.userId; break }
    } catch (e) { failures.push(why(e)) }
  }
  if (!seatId) {
    try {
      const { createClient } = await import("@/lib/supabase/server")
      const auth = await (await createClient()).auth.getUser()
      answered++
      seatId = auth?.data?.user?.id ?? null
    } catch (e) { failures.push(why(e)) }
  }
  // The seat's own check is outside the readers' catch: a check that cannot run refuses — it never falls through to "no session".
  if (seatId) {
    try { return await machineDeciderRefusal(client, seatId) } catch (e) { return `who is approving could not be checked (${why(e)}) — nothing is approved` }
  }
  return answered === 0 ? `who is approving could not be read (${failures[0] ?? "no session reader answered"}) — nothing is approved` : null
}

/** N25 (lane AU): which of these seats THEIR OWN brokerage names as its AI ISA (brokerages.ai_isa_system_user_id) — the roster-wide
 *  form of machineDeciderRefusal's second read, for the decision context and the backup offer. Every caller passes seats of ONE
 *  tenant (read pinned to it), so the naming is pinned to that tenant too: another tenant's naming never makes this tenant's person
 *  a machine (lane MN2 — review A, P2-2). Read in chunks; a refused read refuses. */
async function namedMachineIds(svc: Db, brokerageId: string, userIds: readonly string[]): Promise<{ ok: true; ids: Set<string> } | { ok: false; reason: string }> {
  const ids = new Set<string>()
  const all = [...new Set(userIds.filter(Boolean))]
  for (let i = 0; i < all.length; i += 150) {
    const { data, error } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", brokerageId).in("ai_isa_system_user_id", all.slice(i, i + 150))
    if (error) return { ok: false, reason: `which seats are an AI ISA could not be read (${error.message ?? "refused"})` }
    for (const r of (data ?? []) as Array<{ ai_isa_system_user_id?: string | null }>) if (r.ai_isa_system_user_id) ids.add(r.ai_isa_system_user_id)
  }
  return { ok: true, ids }
}

/**
 * THE DOOR'S CHECK: may THIS person approve THIS asset? Every publish door calls it before its approval write, with
 * the session's user and tenant. Returns the decision so the door can say who CAN approve when the answer is no.
 */
export async function requirePublishApprover(input: {
  brokerageId: string
  assetKind: ApprovalAssetKind
  assetTable: string
  assetId: string
  approverUserId: string
  client?: Db
}): Promise<{ ok: true; decision: Extract<ApproverDecision, { ok: true }> } | { ok: false; reason: string; decision?: ApproverDecision }> {
  if (!input.approverUserId) return { ok: false, reason: "no approver — an approval is a person's act" }
  const svc = await db(input.client)
  // N25 (lane AU): a machine never approves a publish, whatever seat its row carries.
  const machine = await machineDeciderRefusal(svc, input.approverUserId)
  if (machine) return { ok: false, reason: machine }
  const scope = await scopeOfAsset(svc, input.brokerageId, input.assetTable, input.assetId)
  if (!scope.ok) return { ok: false, reason: scope.reason }
  const decision = await approverFor({ brokerageId: input.brokerageId, assetKind: input.assetKind, scope: scope.scope, client: svc })
  if (!decision.ok) return { ok: false, reason: decision.reason, decision }
  if (!decision.permittedUserIds.includes(input.approverUserId)) {
    return { ok: false, decision, reason: `you are not an approver of this ${input.assetKind}: ${decision.reason}` }
  }
  // WAVE 155 (lane 155D, eval SCOPE-005 / PRIV-002): in a MULTI-LOCATION tenant a roster seat approves as oversight only
  // inside the offices / teams its hierarchy admits (lib/kernel/resolve-user-office.ts — C34: user_type never widens a
  // multi-location row). At 9d9626b9 office 2's broker was in permittedUserIds for office 1's asset and approved it.
  // The owner and the owning team's lead are admitted by the decision itself; only the roster path is narrowed here.
  const viaRosterOnly = !decision.primaryUserIds.includes(input.approverUserId) || decision.tier === "tenant_admin"
  if (viaRosterOnly) {
    const reach = await rosterReachesAsset(svc, input.brokerageId, input.approverUserId, scope.scope)
    if (!reach.ok) return { ok: false, decision, reason: `you are not an approver of this ${input.assetKind}: ${reach.reason}` }
  }
  return { ok: true, decision }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// ONE APPROVER LIST AT EVERY DOOR — wave 159 round QZ pass 11, lane YF (owner ruling OI-P7-3, 2026-12-26: "The Command Center
// card, /approvals, and the Studio story's Approve button decide through ONE function in the existing approval-authority kernel.
// No door keeps its own role list.").
//
// The three doors, and where each asks this function:
//   · the Command Center card — app/actions/command-center.ts approveAgentAction / rejectAgentAction → lib/kernel/approval-sources.ts
//     approveContentSource / rejectContentSource (the Command Center's roster, AGENT_ACTION_APPROVER_USER_TYPES, no longer gates
//     these five kinds);
//   · the Approvals page — app/api/approvals/approve|reject → lib/kernel/approval-queue-aggregator.ts cascade → viewerMayDecide,
//     and its read-only twin approvalsPageDecidableIds (what the Command Center counts as "yours on the Approvals page");
//   · the Studio story — lib/marketing/content-catalog.ts readContentCatalog asks it per awaiting piece and offerActions offers
//     Approve exactly when it admits; the buttons' writers are the two doors above and, for an ad, lib/ads/ad-creator.ts
//     approveCreativeVariation / rejectCreativeVariation, which ask it too.
// The list is the Approvals page's rule — the most specific that existed:
//   · the piece's owner, read INSIDE the tenant, put to THE ONE reach rule (lib/auth/agent-work-oversight.ts
//     assertOverseesAgentWork): the piece's own agent, the team lead over that team, an admin whose office reaches the piece, and the
//     compliance officer tenant-wide — whose decision is the recorded, version-checked compliance write (`via: "compliance_write"`,
//     which only the Approvals page runs: it carries the version the officer saw);
//   · to APPROVE an ad, its publishing approval as well (requirePublishApprover — C5 and the multi-location office reach);
//   · OI-P7-4 (owner, 2026-12-26: "Newsletters, blog posts and podcasts are advertising too … They take the same brokerage
//     publishing-policy check as ads, through the same check, before approval"): to APPROVE a newsletter, blog post or podcast
//     episode, requirePublishApprover under the `publication` kind (the C5 vocabulary's word for a publication — the entry that
//     already governs an email campaign). Where the tenant's policy reserves it (or the policy cannot be read — fail closed), only
//     the brokerage roster inside its reach approves; where none is recorded, the reach rule above is the list.
//   · Lane YL (integrator ruling, pass 11: "Direct mail is advertising. It joins the `publication` policy kind and its check,
//     before approval. Same check, no copy."): a mailer takes that same `publication` entry and that same call.
// A REJECTION publishes nothing, so it asks the reach rule alone (the Approvals page's rule for an ad's rejection, unchanged).
// FAIL CLOSED: any refused read refuses, with its reason; a machine seat is refused first (N25).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** The marketing pieces every door decides by this rule (the Command Center's content-queue keys, one vocabulary — §6; lane YM: the ONE list the doors derive theirs from). */
export const CONTENT_PIECE_KINDS = ["newsletter", "blog", "podcast", "direct_mail", "ad_creative"] as const
export type ContentPieceKind = (typeof CONTENT_PIECE_KINDS)[number]

/** Whose piece each kind holds: its table, the owner column and that column's id class (agents.id ≠ users.id — CLAUDE.md §3). An
 *  ad creative's owner is its campaign's agent (ad_campaigns.agent_user_id). */
const CONTENT_PIECE_OWNER: Readonly<Record<ContentPieceKind, { table: string; col: string; form: "agent" | "user" | "campaign" }>> = {
  newsletter: { table: "newsletter_campaigns", col: "agent_id", form: "agent" },
  blog: { table: "blog_posts", col: "agent_user_id", form: "user" },
  podcast: { table: "podcast_episodes", col: "agent_id", form: "agent" },
  direct_mail: { table: "direct_mail_campaigns", col: "agent_id", form: "agent" },
  ad_creative: { table: "ad_creative_variations", col: "ad_campaign_id", form: "campaign" },
}
const CONTENT_PIECE_NOUN: Readonly<Record<ContentPieceKind, string>> = { newsletter: "newsletter", blog: "blog post", podcast: "podcast episode", direct_mail: "mailer", ad_creative: "ad" }

/** The publishing-policy kind each piece's APPROVAL asks (requirePublishApprover). A mailer is advertising (lane YL — the
 *  integrator's pass-11 ruling): `publication`, the newsletter's, blog post's and podcast episode's entry. */
const CONTENT_PIECE_POLICY_KIND: Readonly<Record<ContentPieceKind, ApprovalAssetKind | null>> = { newsletter: "publication", blog: "publication", podcast: "publication", direct_mail: "publication", ad_creative: "ad_creative" }

/** The pieces the Approvals page lists and decides — the one page that runs a compliance officer's recorded, version-checked
 *  decision of a piece (lib/kernel/approval-queue-aggregator.ts APPROVALS_PAGE_KIND holds the same four by their id prefixes). A
 *  mailer is not listed there. */
const APPROVALS_PAGE_PIECE_KINDS: ReadonlySet<ContentPieceKind> = new Set<ContentPieceKind>(["newsletter", "blog", "podcast", "ad_creative"])

/**
 * WHERE A COMPLIANCE OFFICER DECIDES A PIECE — the one sentence every door that is not the Approvals page shows when THE ONE function
 * answers `via: "compliance_write"` (lane YL: the Command Center card, the admin marketing-approvals console and the Ad OS said it in
 * two copies, and said "the Approvals page" for a mailer, which that page does not list). True per kind: the Approvals page for the
 * kinds it lists (APPROVALS_PAGE_PIECE_KINDS); for a mailer, that no page records the officer's decision yet.
 */
export function complianceDecisionPointer(kind: ContentPieceKind): string {
  if (APPROVALS_PAGE_PIECE_KINDS.has(kind)) return "A compliance officer decides a piece on the Approvals page, where the decision is recorded against the version you saw — nothing was decided here."
  return `A compliance officer's decision is recorded against the version they saw, and no page records that for a ${CONTENT_PIECE_NOUN[kind] ?? "piece"} yet, so someone who oversees its agent decides it — nothing was decided here.`
}

export type ContentPieceDecision =
  | { ok: true; kind: ContentPieceKind; owner: string | { agentId: string | null } | null; via: "reach" | "compliance_write"; basis: string; policyReserved: boolean }
  | { ok: false; reason: string; policyReserved?: true }

/** THE ONE FUNCTION: may this SESSION seat approve (or reject) this piece? The seat and the tenant come from the caller's session. */
export async function decideContentPieceApproval(input: {
  brokerageId: string
  viewer: { userId: string; userType: string | null | undefined }
  kind: ContentPieceKind
  id: string
  decision: "approve" | "reject"
  client?: Db
}): Promise<ContentPieceDecision> {
  if (!(CONTENT_PIECE_KINDS as readonly string[]).includes(input.kind)) return { ok: false, reason: `not a marketing piece this rule decides ('${String(input.kind)}')` }
  if (!input.brokerageId || !input.viewer?.userId || !input.id) return { ok: false, reason: "Your seat could not be confirmed." }
  const svc = await db(input.client)
  // N25 (lane AU): a machine never approves or rejects a piece, whatever seat its row carries.
  const machine = await machineDeciderRefusal(svc, input.viewer.userId)
  if (machine) return { ok: false, reason: machine }
  const spec = CONTENT_PIECE_OWNER[input.kind]
  const { data, error } = await svc.from(spec.table).select(`id, ${spec.col}`).eq("id", input.id).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (error) return { ok: false, reason: "The item could not be read — nothing was decided" }
  if (!data) return { ok: false, reason: "Not found" }
  const v = ((data as Record<string, unknown>)[spec.col] as string | null | undefined) ?? null
  let owner: string | { agentId: string | null } | null = null
  if (spec.form === "campaign") {
    if (v) {
      const { data: c, error: cErr } = await svc.from("ad_campaigns").select("agent_user_id").eq("id", v).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (cErr) return { ok: false, reason: "The item could not be read — nothing was decided" }
      owner = ((c as { agent_user_id: string | null } | null)?.agent_user_id) ?? null
    }
  } else owner = spec.form === "agent" ? { agentId: v } : v
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc as never, { userId: input.viewer.userId, brokerageId: input.brokerageId, userType: input.viewer.userType }, owner, CONTENT_PIECE_NOUN[input.kind])
  if (!reach.ok) return { ok: false, reason: reach.error }
  let policyReserved = false
  const policyKind = CONTENT_PIECE_POLICY_KIND[input.kind]
  if (input.decision === "approve" && policyKind) {
    // A newsletter, blog post, podcast episode or mailer: the brokerage's publishing policy for a publication (the same entry C5 reads,
    // brokerageRequirement). Recorded — or unreadable (fail closed) — it reserves the piece, and the ad's own check decides who
    // inside the roster approves it (requirePublishApprover). None recorded: the reach rule above is the list. An ad: always its
    // publishing approval (C5 — the Approvals page's rule since lane VE).
    const reserved = input.kind === "ad_creative" ? null : await brokerageRequirement(svc, input.brokerageId, policyKind)
    const free = !!reserved && reserved.readable && !reserved.entry
    if (!free) {
      const pub = await requirePublishApprover({ brokerageId: input.brokerageId, assetKind: policyKind, assetTable: spec.table, assetId: input.id, approverUserId: input.viewer.userId, client: svc })
      policyReserved = input.kind !== "ad_creative" || !!(pub.decision && pub.decision.ok && pub.decision.brokerageApprovalRequired)
      if (!pub.ok) return policyReserved ? { ok: false, reason: pub.reason, policyReserved: true } : { ok: false, reason: pub.reason }
    }
  }
  return { ok: true, kind: input.kind, owner, via: reach.complianceReview ? "compliance_write" : "reach", basis: reach.basis, policyReserved }
}

/** Seats in words — "a broker, a broker admin, an owner or an admin" — every seat of the set and no other, in the decision
 *  vocabulary (aSeat: one spelling per seat, §6). */
function seatListWords(seats: Iterable<string>): string {
  const w = [...seats].map((r) => aSeat(r))
  return w.length > 1 ? `${w.slice(0, -1).join(", ")} or ${w[w.length - 1]}` : (w[0] ?? "nobody")
}

/**
 * WHO DECIDES WHAT WAITS ON SOMEONE ELSE ON THE COMMAND CENTER RAIL — written from the code's role sets (wave 159 round QZ pass 11,
 * lane YL — the integrator's ruling: the rail's sentence named the old roster for every item; it "must be written from the code's
 * role sets, never typed"). One clause per kind of item that waits, each naming the seats ITS door admits:
 *   · anything but a marketing piece or a client message: the Command Center door's roster (app/actions/command-center.ts
 *     requireApprover — AGENT_ACTION_APPROVER_USER_TYPES);
 *   · a client message: the delegated-authority rule (DECISION_DOMAINS.routine_message), which routes it to one person;
 *   · a marketing piece (CONTENT_PIECE_KINDS): THE ONE function above, whose reach rule admits the piece's own agent, the team
 *     lead over that agent and an office admin (OFFICE_ADMIN_USER_TYPES) whose office covers the agent — the card's door admits
 *     each of them — and a compliance officer on the Approvals page, for the kinds that page lists (APPROVALS_PAGE_PIECE_KINDS).
 * `queues`: the Command Center queue of each item that waits on someone else. Nothing waiting: "". Reads no row; async only
 * because the office-admin seats are read the way contentPieceDeciderSentence reads them (a dynamic import — several guards
 * stand in for lib/auth/agent-work-oversight.ts with a module that does not carry the set, and a static import would not link).
 */
export async function commandCenterDecidersSentence(queues: readonly string[]): Promise<string> {
  const isPiece = (q: string) => (CONTENT_PIECE_KINDS as readonly string[]).includes(q)
  const pieces = queues.some(isPiece), messages = queues.includes("client_message")
  const others = queues.some((q) => !isPiece(q) && q !== "client_message")
  const list = (w: readonly string[]) => (w.length > 1 ? `${w.slice(0, -1).join(", ")} or ${w[w.length - 1]}` : (w[0] ?? ""))
  const parts: string[] = []
  if (others) parts.push(`In the Command Center ${seatListWords(AGENT_ACTION_APPROVER_USER_TYPES)} decides ${pieces || messages ? "the other items" : "these"}, so their drafts are not sent to your screen.`)
  if (messages) parts.push("A client message goes to the one person the brokerage's decision rule routes it to, as a card.")
  if (pieces) {
    const { OFFICE_ADMIN_USER_TYPES } = await import("@/lib/auth/agent-work-oversight")
    const onPage = CONTENT_PIECE_KINDS.filter((k) => APPROVALS_PAGE_PIECE_KINDS.has(k)).map((k) => CONTENT_PIECE_NOUN[k])
    parts.push(`A ${list(CONTENT_PIECE_KINDS.map((k) => CONTENT_PIECE_NOUN[k]))} is decided by its own agent, ${aSeat("team_lead")} over that agent or ${seatListWords(OFFICE_ADMIN_USER_TYPES)} whose office covers the agent — each of them finds it here as a card${onPage.length ? ` — and ${aSeat("compliance_officer")} decides a ${list(onPage)} on the Approvals page` : ""}.`)
  }
  return parts.join(" ")
}

/**
 * OI-P7-10 (owner, 2026-12-26: "When the Approvals page shows a seat the queue without decision buttons, one plain sentence says
 * why … Write it from the code"). Why THIS seat is shown a piece it may not approve, in the words of the rule above: the
 * reach rule's seats (assertOverseesAgentWork — own work, the team's lead, an office admin by office, the compliance officer), and,
 * where the brokerage's publishing policy reserves the kind, the roster (ORG_STAFF_ROLES) inside its reach. `canReject` = the reach
 * rule still admits the seat to reject it.
 */
export async function contentPieceDeciderSentence(input: { policyReserved: boolean; canReject: boolean }): Promise<string> {
  if (input.policyReserved) {
    return `You can read ${input.canReject ? "and reject " : ""}this; approving it is for ${seatListWords(ORG_STAFF_ROLES)} of the brokerage whose office covers its agent — the brokerage's publication policy reserves this kind of piece.`
  }
  const { OFFICE_ADMIN_USER_TYPES } = await import("@/lib/auth/agent-work-oversight")
  return `You can read this queue; approving is for the piece's own agent, ${aSeat("team_lead")} over that agent, ${seatListWords(OFFICE_ADMIN_USER_TYPES)} whose office covers the agent, or ${aSeat("compliance_officer")}.`
}

/**
 * WHEN A VIDEO SCRIPT'S WRITER MAY APPROVE IT — ONE rule at both doors (wave 159 round QZ pass 11, lane YF).
 *   · OWNER, 2026-12-26, in the session that ran this lane: "an agent can approve their video script". The script's own AGENT (an
 *     `agent` seat whose script it is — its created_by, or the agent it is filed under) approves it, as every other piece's own
 *     agent does (APPROVAL_RULE_LINE). One exception kept from the standing §5 ruling ("only a hard fair-housing flag escalates to
 *     a human"): a script whose text carries a HARD fair-housing finding is decided by someone over its agent — the door passes
 *     the finding in (lib/video/script-compliance.ts detectFairHousingRedFlags, read at the door, never stored as a waypoint).
 *   · Owner ruling OI-P7-8 (2026-12-26): any OTHER writer (a broker, admin or other staff seat — lane 159F5's R2D-P2g) is refused
 *     at the video library AND at the admin marketing-approvals console, with the same refusal (SCRIPT_WRITER_REFUSAL). Exception:
 *     when the writer is the only seat in the tenant who could ever approve (a solo-agent plan) the self-approval is allowed, and
 *     the door records it on the action ledger as a sole-seat self-approval (SCRIPT_SOLE_SEAT_SELF_APPROVAL_ACTION) — for a script
 *     WITHOUT a hard fair-housing finding only (lane YL: a hard finding is never self-approved, on any plan, by any writer —
 *     scriptFairHousingHold below says who is over them, or that changing the flagged wording is their way through).
 * Asked by both doors before their approval write: app/actions/video-generation.ts updateScriptApprovalStatus (the video library)
 * and app/actions/marketing-ai-approvals.ts approveMarketingAssetAction (the console).
 *   · The SOLE SEAT: nobody else in the tenant could ever approve it — no other person (machine seats and the tenant's AI ISA never
 *     approve) holds a roster seat or a roster role grant (TENANT_ADMIN_USER_TYPES — both doors' gates admit the roster), and, in a
 *     solo-agent plan (where the console's own gate, requireTenantAdminOrSoloOwner, admits every seat), no other person at all.
 * FAIL CLOSED: a read that cannot be made refuses, in words.
 */
const SCRIPT_WRITER_REFUSAL = "You wrote this script, so someone else must approve it — another broker or admin who oversees your work, or the compliance officer."

/**
 * A HARD FAIR-HOUSING FINDING IS NEVER SELF-APPROVED (lane YL — CLAUDE.md §5: "only a hard fair-housing flag escalates to a human";
 * the integrator's pass-11 ruling: YF's sole-seat exception does not cover it). Its writer — the agent or any other seat, on any plan
 * — is refused while the finding stands: someone over them approves it, or the writer changes the flagged wording and approves the new
 * version, which the door scans again. Nobody is stuck: a writer with no one over them is told that the edit is their way through.
 * The edit path the sentence names is the one the screen has (the user, 2026-12-27: "a message about the reason for the rejection,
 * what needs changing, then an edit box to make the change, then … another pass through compliance … so that the agent doesn't have
 * to wait for someone to approve"): the edit box on the video library's script sheet (app/dashboard/videos/library/page.tsx →
 * app/actions/video-generation.ts reviseVideoScriptContent), which saves the change and runs the scan again; once it clears, the
 * writer's own Approve is back.
 */
const SCRIPT_FAIR_HOUSING_REVISE = "To clear it yourself, change the flagged wording in the script's edit box in the video library and save it — the check runs again, and once it clears you approve the script yourself."
/** `someoneOver`: another person in the workspace could approve it (true), nobody could (false), or that could not be read (null). */
function scriptFairHousingHold(agentSeat: boolean, someoneOver: boolean | null): string {
  const head = "This script has a hard fair-housing finding, so you cannot approve your own script while it stands"
  const over = agentSeat ? "a team lead or broker who oversees your work, or the compliance officer" : "another broker or admin who oversees your work, or the compliance officer"
  if (someoneOver === true) return `${head}; someone over you can approve it as it is — ${over}. ${SCRIPT_FAIR_HOUSING_REVISE}`
  if (someoneOver === false) return `${head}, and nobody else in your workspace can approve it. You are not stuck: ${SCRIPT_FAIR_HOUSING_REVISE.charAt(0).toLowerCase()}${SCRIPT_FAIR_HOUSING_REVISE.slice(1)}`
  return `${head}. ${SCRIPT_FAIR_HOUSING_REVISE}`
}

/** The action-ledger name a sole-seat self-approval of a video script is recorded under (three segments — ACTION_NAME_PATTERN). */
export const SCRIPT_SOLE_SEAT_SELF_APPROVAL_ACTION = "authority.video_script.sole_seat_self_approval"

export async function scriptSelfApprovalVerdict(client: Db | undefined, input: {
  brokerageId: string
  userId: string
  /** The SESSION seat's users.user_type. */
  userType: string | null | undefined
  script: { agentId: string | null; createdBy: string | null }
  /** Hard fair-housing findings in the script's text, read by the door (detectFairHousingRedFlags). */
  hardFairHousingFlags: readonly string[]
}): Promise<
  | { self: false }
  | { self: true; allowed: true; soleSeat: false; basis: string }
  | { self: true; allowed: true; soleSeat: true; basis: string }
  | { self: true; allowed: false; soleSeat: false; reason: string }
> {
  const svc = await db(client)
  let self = !!input.userId && input.script.createdBy === input.userId
  if (!self && input.script.agentId) {
    const { data, error } = await svc.from("agents").select("user_id").eq("id", input.script.agentId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (error) return { self: true, allowed: false, soleSeat: false, reason: "Whether you wrote this script could not be read — approval refused." }
    self = ((data as { user_id: string | null } | null)?.user_id ?? null) === input.userId
  }
  if (!self) return { self: false }
  const agentSeat = String(input.userType ?? "") === "agent"
  const flagged = (input.hardFairHousingFlags ?? []).length > 0
  // The owner's 2026-12-26 message: the agent approves their own script — unless its text carries a hard fair-housing finding.
  if (agentSeat && !flagged) return { self: true, allowed: true, soleSeat: false, basis: "the agent's own script" }
  const refuse = (reason: string) => ({ self: true as const, allowed: false as const, soleSeat: false as const, reason })
  const [{ data: plan, error: planErr }, { data: people, error: peopleErr }, { data: grants, error: grantErr }] = await Promise.all([
    svc.from("brokerages").select("plan_tier, ai_isa_system_user_id").eq("id", input.brokerageId).maybeSingle(),
    svc.from("users").select("id, user_type, platform_role").eq("brokerage_id", input.brokerageId).is("deleted_at", null).neq("id", input.userId).limit(500),
    svc.from("user_role_assignments").select("user_id, role").eq("brokerage_id", input.brokerageId).neq("user_id", input.userId).limit(500),
  ])
  if (planErr || peopleErr || grantErr) {
    return refuse(flagged ? scriptFairHousingHold(agentSeat, null) : `${SCRIPT_WRITER_REFUSAL} (whether anyone else in your workspace can approve it could not be read)`)
  }
  const isa = (plan as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id ?? null
  const persons = ((people ?? []) as Array<{ id: string; user_type: string | null; platform_role: string | null }>).filter((p) => p.id !== isa && !isMachineActorSeat(p.user_type, p.platform_role))
  const personIds = new Set(persons.map((p) => p.id))
  const solo = (plan as { plan_tier?: string | null } | null)?.plan_tier === "solo_agent"
  const otherApprover = solo
    ? persons.length > 0
    : persons.some((p) => TENANT_ADMIN_USER_TYPES.has(String(p.user_type ?? ""))) || ((grants ?? []) as Array<{ user_id: string | null; role: string | null }>).some((g) => !!g.user_id && personIds.has(g.user_id) && TENANT_ADMIN_USER_TYPES.has(String(g.role ?? "")))
  // Lane YL: a hard fair-housing finding is refused for its writer even as the sole seat (CLAUDE.md §5) — the sentence says who is
  // over them, or, when nobody is, that the edit and the re-scan are the way through.
  if (flagged) return refuse(scriptFairHousingHold(agentSeat, otherApprover))
  if (otherApprover) return refuse(SCRIPT_WRITER_REFUSAL)
  return { self: true, allowed: true, soleSeat: true, basis: solo ? "solo-agent plan: no other person in the workspace" : "no other person in the workspace holds an approver seat" }
}

/** The video library's role-gate refusal, in the door's own words (a seat outside the tenant-admin roster, not its own script). */
const SCRIPT_ROLE_GATE_REFUSAL = "Only brokers and admins can change a script's approval status"

export type VideoScriptDecision = { ok: true; basis: string; soleSeat: { basis: string } | null } | { ok: false; reason: string }

/**
 * MAY THIS SESSION SEAT APPROVE (OR OTHERWISE CHANGE) THIS VIDEO SCRIPT — THE video library's one decision (wave 159 round QZ pass
 * 12, lane AA — the owner, 2026-12-26: "an agent can approve their video script"; the Studio's card counted the viewing agent's own
 * script as someone else's, because it could not ask this rule). Composed here, in the order the door asked it inline until now, so
 * the door (app/actions/video-generation.ts updateScriptApprovalStatus) and the Studio's catalog (lib/marketing/content-catalog.ts
 * readContentCatalog) read ONE answer:
 *   1. REACH — the one record rule (lib/auth/agent-work-oversight.ts assertOverseesAgentWork): the script is judged by its agent
 *      (agent_id → agents), else its author (created_by → users) — a team lead's own team, an office broker's offices, the
 *      compliance officer tenant-wide; a script with neither is tenant work, a tenant-wide seat's;
 *   2. THE ROLE GATE — a seat outside the tenant-admin roster (isAdminOrBroker — TENANT_ADMIN_USER_TYPES) changes only its OWN
 *      script ("own work"); the roster decides the scripts it reaches;
 *   3. to APPROVE, scriptSelfApprovalVerdict above — the script's own agent approves it unless its text carries a hard fair-housing
 *      finding (`hardFairHousingFlags`, read by the caller with lib/video/script-compliance.ts scriptHardFairHousingFlags); any other
 *      writer is refused, except the sole seat of a one-person workspace (`soleSeat`, which the door records on the action ledger).
 * `decision: "reject"` is every change that is not an approval (a rejection, or a return to draft): steps 1 and 2 only. Every
 * refusal is in the door's own words — the door throws them. READS ONLY. FAIL CLOSED: a read that cannot be made refuses.
 */
export async function decideVideoScriptApproval(client: Db | undefined, input: {
  brokerageId: string
  /** The SESSION seat: its users.id and users.user_type. */
  viewer: { userId: string; userType: string | null | undefined }
  script: { agentId: string | null; createdBy: string | null }
  hardFairHousingFlags: readonly string[]
  decision: "approve" | "reject"
}): Promise<VideoScriptDecision> {
  if (!input.brokerageId || !input.viewer?.userId) return { ok: false, reason: "Your seat could not be confirmed." }
  const svc = await db(client)
  const userType = String(input.viewer.userType ?? "")
  const owner = input.script.agentId ? { agentId: input.script.agentId } : (input.script.createdBy ?? { agentId: null })
  const { assertOverseesAgentWork } = await import("@/lib/auth/agent-work-oversight")
  const reach = await assertOverseesAgentWork(svc as never, { userId: input.viewer.userId, brokerageId: input.brokerageId, userType }, owner, "script")
  if (!reach.ok) return { ok: false, reason: reach.error }
  if (!isAdminOrBroker({ user_type: userType }) && reach.basis !== "own work") return { ok: false, reason: SCRIPT_ROLE_GATE_REFUSAL }
  let soleSeat: { basis: string } | null = null
  if (input.decision === "approve") {
    const verdict = await scriptSelfApprovalVerdict(svc, { brokerageId: input.brokerageId, userId: input.viewer.userId, userType, script: input.script, hardFairHousingFlags: input.hardFairHousingFlags })
    if (verdict.self && !verdict.allowed) return { ok: false, reason: verdict.reason }
    if (verdict.self && verdict.allowed && verdict.soleSeat) soleSeat = { basis: verdict.basis }
  }
  return { ok: true, basis: reach.basis, soleSeat }
}

/** Does the Approvals page list (and decide) this kind of marketing piece? (APPROVALS_PAGE_PIECE_KINDS — lane AA: the Studio's card
 *  says where each piece is decided from this, never from a list of its own.) */
export function approvalsPageListsPiece(kind: ContentPieceKind): boolean {
  return APPROVALS_PAGE_PIECE_KINDS.has(kind)
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// MARKETING ARTIFACT APPROVAL — WAVE 155 (lane 155D; owner ruling R7: "an approver should be compliance, tc, team lead
// and admin. if the office is sending marketing for the brokerage or team then they need access.").
//
// EXTENDS the C5 answer above (never a second approver resolver). FIVE authorities stay SEPARATE — each says where it is
// decided, and one never stands in for another:
//   content_brand      factual / brand approval of the piece                    → decideMarketingApproval (this module)
//   compliance_review  regulated claims + housing ads (fair housing)            → decideMarketingApproval; the content gate
//                      (lib/kernel/marketing/real-estate-compliance-gate.ts runComplianceGate) still runs first in the writer
//   render_quality     the rendered / printed file is real and playable          → MACHINE EVIDENCE (renderProven: the video's
//                      playable render, lib/kernel/video-coordination.ts; a mail piece's proof) — a person cannot "approve"
//                      a render that never produced a file
//   spend_publication  paid spend + actual publication authority              → TENANT_COMMERCE_ADMIN_USER_TYPES in scope; the
//                      Ad OS door (requirePublishApprover above) + the spend gates still decide a paid campaign
//   legal_transaction  legal documents + transaction approvals                → NEVER here (lib/auth/deal-work-ownership.ts and
//                      the e-sign / document doors). A marketing approval never authorizes a legal document or a deal step.
// WHO, by EXISTING assignment and business scope (never everyone globally):
//   owner              the agent who made it (unless the tenant's publication_approval policy requires the brokerage)
//   team lead          teams.team_lead_id of the artifact's team / the owner's team
//   assigned compliance contacts.compliance_officer_id of the artifact's contact
//   assigned TC        contacts.tc_user_id of the artifact's contact; transactions.coordinator_id / transaction_assignments
//                      (transaction_coordinators.user_id) of the artifact's deal
//   roster (admin tier) ORG_STAFF_ROLES (derived from TENANT_ADMIN_USER_TYPES) — in a MULTI-LOCATION tenant only inside the
//                      offices / teams the C34 hierarchy admits; location association alone confers nothing brokerage-wide
//   delegated office   organization_members.permissions.marketing_delegation on the delegate's ACTIVE tenant- (acts for the
//                      brokerage) or team- (acts for that team) membership — written by app/actions/marketing-studio.ts
//                      grantMarketingDelegation, revoked by clearing it or by the membership's revoked_at
// INHERITANCE: an approval carries a fingerprint (approvalFingerprint) + the scope key. It inherits ONLY when scope AND
// version are identical and the authority is inheritable; a substantive edit changes the fingerprint and RE-OPENS it.
// FAIL CLOSED: any refused read narrows the facts and is named (refusal); a refusal never reads as "approved".
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export const MARKETING_APPROVAL_AUTHORITIES = {
  content_brand: { label: "Content & brand approval", inherits: true, decidedAt: "lib/kernel/approval-authority.ts decideMarketingApproval" },
  compliance_review: { label: "Compliance review (regulated claims, housing ads)", inherits: false, decidedAt: "lib/kernel/approval-authority.ts decideMarketingApproval, after lib/kernel/marketing/real-estate-compliance-gate.ts runComplianceGate" },
  render_quality: { label: "Render / quality proof", inherits: true, decidedAt: "machine evidence: lib/kernel/video-coordination.ts playable render · direct_mail_campaigns.proof_status" },
  spend_publication: { label: "Budget, spend and publication", inherits: false, decidedAt: "lib/kernel/approval-authority.ts decideMarketingApproval (TENANT_COMMERCE_ADMIN_USER_TYPES in scope) + requirePublishApprover for paid creative" },
  legal_transaction: { label: "Legal document / transaction approval", inherits: false, decidedAt: "never a marketing approval: lib/auth/deal-work-ownership.ts loadDealWorkAccess + the document / e-sign doors" },
} as const
export type MarketingAuthority = keyof typeof MARKETING_APPROVAL_AUTHORITIES
export const MARKETING_AUTHORITY_KEYS = Object.keys(MARKETING_APPROVAL_AUTHORITIES) as MarketingAuthority[]

/** organization_members.permissions key that carries an office's delegated marketing grant. */
export const MARKETING_DELEGATION_KEY = "marketing_delegation"
export const MARKETING_DELEGATION_ACTIONS = ["prepare", "approve"] as const
export type MarketingDelegationAction = (typeof MARKETING_DELEGATION_ACTIONS)[number]

export interface MarketingDelegation { membershipId: string; actsFor: "brokerage" | "team"; teamId: string | null; may: MarketingDelegationAction[] }

export interface MarketingApproverFacts {
  userId: string
  brokerageId: string
  /** users.user_type plus every user_role_assignments role pinned to this tenant (withTenantRoleGrants' rule). */
  roles: string[]
  multiLocation: boolean
  /** The C34 hierarchy (null = not needed: single-office tenant). */
  hierarchy: { aggregate: boolean; locationIds: string[]; teamIds: string[] } | null
  ledTeamIds: string[]
  complianceContactIds: string[]
  tcContactIds: string[]
  tcTransactionIds: string[]
  delegations: MarketingDelegation[]
  /** brokerage_settings publication_approval.asset — the tenant requires the brokerage (or the policy was unreadable). */
  brokerageApprovalRequired: boolean
  /** Non-null ⇒ a read was refused; every decision refuses with this reason (fail closed). */
  refusal: string | null
}

export interface MarketingArtifactScope {
  brokerageId: string
  ownerUserId: string | null
  /** The artifact's own team (team_id / a team-visibility row), else null. */
  teamId: string | null
  /** The owner's office (users.location_id) — the multi-location reach test. */
  ownerLocationId: string | null
  /** The owner's team by the one precedence rule (agentTeamIds — one team or none; a roster row alone grants nothing) — a team
   *  lead oversees their members' work. */
  ownerTeamIds: string[]
  /** visibility_scope = brokerage → the piece speaks for the brokerage; team → for its team. */
  actsFor: "brokerage" | "team" | null
  contactId: string | null
  transactionId: string | null
  /** render_quality evidence: a playable render / an approved proof exists. */
  renderProven?: boolean | null
}

export type MarketingApprovalDecision =
  | { ok: true; authority: MarketingAuthority; basis: string[] }
  | { ok: false; authority: MarketingAuthority; reason: string }

const COMPLIANCE_SEAT = "compliance_officer"

/** PURE: may this seat exercise this authority over this artifact? ONE rule — the catalog's offers and the writers' doors
 *  both call it, so an offered button is never one the writer refuses. */
export function decideMarketingApproval(f: MarketingApproverFacts, a: MarketingArtifactScope, authority: MarketingAuthority): MarketingApprovalDecision {
  const no = (reason: string): MarketingApprovalDecision => ({ ok: false, authority, reason })
  if (!(authority in MARKETING_APPROVAL_AUTHORITIES)) return no(`unknown authority '${String(authority)}'`)
  if (f.refusal) return no(f.refusal)
  if (!f.brokerageId || f.brokerageId !== a.brokerageId) return no("this piece belongs to another workspace")
  if (authority === "legal_transaction") return no("a marketing approval never decides a legal document or a transaction step — the deal's document / e-sign doors do")
  if (authority === "render_quality" && a.renderProven !== true) return no("no playable render / approved proof exists yet — a render is proven by its file, not by a click")

  const roles = new Set(f.roles.map((r) => String(r).toLowerCase()))
  const has = (set: Iterable<string>) => [...set].some((r) => roles.has(r))
  const officeReach = !f.multiLocation
    || (!!f.hierarchy && (f.hierarchy.aggregate
      || (!!a.ownerLocationId && f.hierarchy.locationIds.includes(a.ownerLocationId))
      || (!!a.teamId && f.hierarchy.teamIds.includes(a.teamId))
      || a.ownerTeamIds.some((t) => f.hierarchy!.teamIds.includes(t))))
  // A brokerage-voice piece in a multi-location tenant needs the aggregated (tenant leadership) view.
  const brokerageVoiceReach = a.actsFor !== "brokerage" || !f.multiLocation || !!f.hierarchy?.aggregate
  // THE COMPLIANCE OFFICER HOLDS THE BROKERAGE'S MARKETING (owner, 2026-12-28: "a compliance officer role should have grants to
  // the brokerages marketing studio"). The seat carries the marketing reach a tenant-wide grant would give, with no grant row:
  // every office and the brokerage's own voice, for content/brand, render and compliance review. It widens the ROSTER test only —
  // commerce (spend_publication, below) keeps officeReach, and the compliance officer is held out of commerce
  // (TENANT_COMMERCE_ADMIN_USER_TYPES), so a seat that is both a compliance officer and a broker gains no spend reach from this.
  const complianceMarketingReach = has([COMPLIANCE_SEAT])
  const rosterInScope = has(ORG_STAFF_ROLES) && ((officeReach && brokerageVoiceReach) || complianceMarketingReach)
  const teamLead = (!!a.teamId && f.ledTeamIds.includes(a.teamId)) || a.ownerTeamIds.some((t) => f.ledTeamIds.includes(t))
  const owner = !!a.ownerUserId && a.ownerUserId === f.userId
  const assignedCompliance = !!a.contactId && f.complianceContactIds.includes(a.contactId)
  const assignedTc = (!!a.contactId && f.tcContactIds.includes(a.contactId)) || (!!a.transactionId && f.tcTransactionIds.includes(a.transactionId))
  const delegate = f.delegations.find((d) => d.may.includes("approve") && ((d.actsFor === "brokerage" && a.actsFor === "brokerage") || (d.actsFor === "team" && !!d.teamId && a.actsFor === "team" && a.teamId === d.teamId)))

  const basis: string[] = []
  if (authority === "content_brand" || authority === "render_quality") {
    if (!f.brokerageApprovalRequired) {
      if (owner) basis.push("owner")
      if (teamLead) basis.push("team lead")
      if (assignedTc) basis.push("assigned transaction coordinator")
    }
    if (rosterInScope) basis.push(has([COMPLIANCE_SEAT]) ? "compliance officer (the brokerage's marketing)" : "brokerage admin (roster, in scope)")
    if (assignedCompliance) basis.push("assigned compliance officer")
    if (delegate) basis.push(`delegated office for the ${delegate.actsFor}`)
  } else if (authority === "compliance_review") {
    if (rosterInScope) basis.push(has([COMPLIANCE_SEAT]) ? "compliance officer (the brokerage's marketing)" : "supervising broker / admin (roster, in scope)")
    if (assignedCompliance) basis.push("assigned compliance officer")
  } else if (authority === "spend_publication") {
    const commerce = has([...TENANT_COMMERCE_ADMIN_USER_TYPES].filter((r) => r !== "team_lead")) && officeReach && brokerageVoiceReach
    if (commerce) basis.push("commerce admin (in scope)")
    if (roles.has("team_lead") && teamLead) basis.push("team lead (the team's own spend)")
  }
  if (basis.length) return { ok: true, authority, basis }
  const who = authority === "compliance_review" ? "a compliance officer or supervising broker over this piece's office, or the compliance officer assigned to its contact"
    : authority === "spend_publication" ? "a commerce admin over this piece's office (or its team's lead for team spend)"
    : f.brokerageApprovalRequired ? "the brokerage (its publication policy requires it), the assigned compliance officer, or a delegated office"
    : "its owner, their team lead, the assigned compliance officer or TC, a brokerage admin over its office, or a delegated office"
  return no(`${MARKETING_APPROVAL_AUTHORITIES[authority].label} sits with ${who}`)
}

/** PURE: an approval inherits onto another piece only when the authority inherits AND scope + version are identical. */
export function approvalInherits(authority: MarketingAuthority, approved: { scopeKey: string; fingerprint: string } | null, candidate: { scopeKey: string; fingerprint: string }): boolean {
  if (!approved || !MARKETING_APPROVAL_AUTHORITIES[authority]?.inherits) return false
  return approved.scopeKey === candidate.scopeKey && approved.fingerprint === candidate.fingerprint
}

/** PURE: the version of the substantive content (FNV-1a over the stable JSON of the fields that change what is said or shown). */
export function approvalFingerprint(fields: Record<string, unknown>): string {
  const stable = JSON.stringify(Object.keys(fields).sort().map((k) => [k, fields[k] ?? null]))
  let h = 0x811c9dc5
  for (let i = 0; i < stable.length; i++) { h ^= stable.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0 }
  return `v1:${h.toString(16).padStart(8, "0")}`
}
/** The substantive fields of a marketing_assets row (an edit to any of them re-opens its approval). */
export const MARKETING_ASSET_SUBSTANTIVE_FIELDS = ["asset_type", "asset_name", "asset_url", "preview_text", "variants", "audience", "brand"] as const
export const marketingAssetFingerprint = (row: Record<string, unknown>) => approvalFingerprint(Object.fromEntries(MARKETING_ASSET_SUBSTANTIVE_FIELDS.map((k) => [k, row[k] ?? null])))
/** PURE: the recorded approval stamp (marketing_assets.metadata.approval) — null when none was recorded (pre-wave-155 rows). */
export function readApprovalStamp(metadata: unknown): { fingerprint: string; scopeKey: string; approvedBy: string | null; approvedAt: string | null; authority: string | null } | null {
  const m = metadata && typeof metadata === "object" && !Array.isArray(metadata) ? (metadata as Record<string, unknown>).approval : null
  if (!m || typeof m !== "object") return null
  const x = m as Record<string, unknown>
  return typeof x.fingerprint === "string" ? { fingerprint: x.fingerprint, scopeKey: typeof x.scope_key === "string" ? x.scope_key : "", approvedBy: typeof x.approved_by === "string" ? x.approved_by : null, approvedAt: typeof x.approved_at === "string" ? x.approved_at : null, authority: typeof x.authority === "string" ? x.authority : null } : null
}
/**
 * WAVE 155 (lane 155J — carries lane 155D Outside-lane 5): PURE — is a marketing_assets row's approval RE-OPENED? The ONE
 * rule the catalog's status and every send / publish door read (never a second spelling):
 *   · rejected .................................................. refused (a person said no);
 *   · stamped (approveAsset recorded a version) and the row is no longer `approved` — a writer re-opened it (e.g. the
 *     screenshot regen that replaces the pixels resets it to pending) ............................. re-opened;
 *   · stamped, still `approved`, but the substantive content differs from the stamped version .... re-opened (edited);
 *   · no stamp (a pre-wave-155 approval, or never approved) ...................................... NOT re-opened — its
 *     staleness is unknown, and whether an unapproved piece may go out is the door's own approval rule, not this one.
 */
export function marketingApprovalReopened(row: { approval_status?: unknown; metadata?: unknown } & Record<string, unknown>, brokerageId?: string | null): { reopened: boolean; reason: string | null } {
  const status = String(row.approval_status ?? "")
  if (status === "rejected") return { reopened: true, reason: "it was rejected" }
  const stamp = readApprovalStamp(row.metadata)
  if (!stamp) return { reopened: false, reason: null }
  if (status !== "approved") return { reopened: true, reason: "it changed after it was approved and is waiting for approval again" }
  // WAVE 155 (lane 155R25): THE inheritance rule (approvalInherits, above) — this used to compare the version ONLY, inline
  // (`stamp.fingerprint !== marketingAssetFingerprint(row)`), so a piece re-scoped after approval (an agent's own piece moved
  // to the brokerage's or a team's voice) kept an approval granted for a different scope. The stamp's authority must inherit
  // AND the scope AND the version must be identical. The scope is the row's own (the key approveAsset stamped — marketingScopeKey
  // over marketingArtifactScope's derivation); a tenant that cannot be named cannot be judged, so the approval does not hold.
  const tenant = brokerageId ?? (typeof row.brokerage_id === "string" ? row.brokerage_id : null)
  if (!tenant) return { reopened: true, reason: "its scope could not be read, so its approval cannot be shown to still hold" }
  const vis = row.visibility_scope, teamId = typeof row.team_id === "string" ? row.team_id : null
  const actsFor = vis === "brokerage" || vis === "multi_location" ? "brokerage" as const : vis === "team" && teamId ? "team" as const : null
  const current = { scopeKey: marketingScopeKey({ brokerageId: tenant, actsFor, teamId, ownerUserId: typeof row.agent_user_id === "string" ? row.agent_user_id : null }), fingerprint: marketingAssetFingerprint(row) }
  if (approvalInherits(stamp.authority as MarketingAuthority, stamp, current)) return { reopened: false, reason: null }
  if (stamp.fingerprint !== current.fingerprint) return { reopened: true, reason: "it was edited after it was approved" }
  return { reopened: true, reason: stamp.scopeKey === current.scopeKey ? "its approval was granted under an authority that does not carry over" : "it now speaks for a different owner, team or brokerage voice than the one that approved it" }
}

/**
 * WAVE 155 (lane 155J): THE DOOR CHECK — before a send / publish puts a studio asset in front of anyone (direct mail's
 * design, a social post's media, a blog's featured image), the tenant's marketing_assets rows whose asset_url or
 * thumbnail_url IS one of those URLs are read, and an asset whose approval is re-opened (marketingApprovalReopened)
 * refuses the door. Tenant-pinned; a refused read refuses (fail closed, §4 — "nobody checked" never reads as approved).
 * A URL that names no studio asset (a listing photo, an upload) is not this rule's to judge.
 */
export async function refuseReopenedMarketingAssets(client: Db, brokerageId: string, urls: ReadonlyArray<string | null | undefined>): Promise<{ ok: true; matched: number } | { ok: false; reason: string; assetIds: string[] }> {
  const want = [...new Set(urls.map((u) => String(u ?? "").trim()).filter(Boolean))]
  if (!brokerageId) return { ok: false, reason: "no tenant — the approval of this piece's media could not be checked", assetIds: [] }
  if (want.length === 0) return { ok: true, matched: 0 }
  const cols = `id, approval_status, metadata, agent_user_id, team_id, visibility_scope, ${MARKETING_ASSET_SUBSTANTIVE_FIELDS.join(", ")}`
  const rows: Array<Record<string, unknown>> = []
  for (const col of ["asset_url", "thumbnail_url"]) {
    const { data, error } = await client.from("marketing_assets").select(cols).eq("brokerage_id", brokerageId).in(col, want)
    if (error) return { ok: false, reason: `the approval of this piece's media could not be read (${error.message}) — nothing was sent`, assetIds: [] }
    for (const r of (data ?? []) as Array<Record<string, unknown>>) if (!rows.some((x) => x.id === r.id)) rows.push(r)
  }
  const bad = rows.map((r) => ({ id: String(r.id), v: marketingApprovalReopened(r, brokerageId) })).filter((x) => x.v.reopened)
  if (bad.length) return { ok: false, reason: `this piece uses a studio asset whose approval no longer holds — ${bad[0].v.reason}. Re-approve it, then send.`, assetIds: bad.map((x) => x.id) }
  return { ok: true, matched: rows.length }
}

export const marketingScopeKey = (a: Pick<MarketingArtifactScope, "brokerageId" | "actsFor" | "teamId" | "ownerUserId">) => `${a.brokerageId}|${a.actsFor ?? "owner"}|${a.teamId ?? ""}|${a.actsFor ? "" : a.ownerUserId ?? ""}`

/** PURE: parse organization_members.permissions into a delegation (or null). */
export function parseMarketingDelegation(membership: { id: string; scope_kind: string; team_id: string | null; permissions: unknown }): MarketingDelegation | null {
  const p = membership.permissions && typeof membership.permissions === "object" ? (membership.permissions as Record<string, unknown>)[MARKETING_DELEGATION_KEY] : null
  if (!p || typeof p !== "object") return null
  const may = Array.isArray((p as { may?: unknown }).may) ? ((p as { may: unknown[] }).may.filter((x): x is MarketingDelegationAction => (MARKETING_DELEGATION_ACTIONS as readonly unknown[]).includes(x))) : []
  if (!may.length) return null
  if (membership.scope_kind === "tenant") return { membershipId: membership.id, actsFor: "brokerage", teamId: null, may }
  if (membership.scope_kind === "team" && membership.team_id) return { membershipId: membership.id, actsFor: "team", teamId: membership.team_id, may }
  return null // a LOCATION membership never carries a delegation: office association confers nothing brokerage-wide
}

/** THE FACTS LOADER (tenant from the caller's session; every read pinned and its error READ — any refusal fails closed). */
export async function loadMarketingApproverFacts(client: Db | undefined, who: { userId: string; brokerageId: string; userType: string | null }): Promise<MarketingApproverFacts> {
  const svc = await db(client)
  const facts: MarketingApproverFacts = { userId: who.userId, brokerageId: who.brokerageId, roles: who.userType ? [who.userType] : [], multiLocation: false, hierarchy: null, ledTeamIds: [], complianceContactIds: [], tcContactIds: [], tcTransactionIds: [], delegations: [], brokerageApprovalRequired: false, refusal: null }
  const fail = (what: string, e: { message?: string } | null) => { facts.refusal = `your approval scope could not be read (${what}: ${e?.message ?? "refused"}) — nothing is approved until it can` ; return facts }
  if (!who.userId || !who.brokerageId) { facts.refusal = "no session tenant — an approval is a person's act inside a workspace"; return facts }
  // this person's ACTIVE coordinator rows — the ONE coordinator crossing (lib/auth/agent-work-oversight.ts), read from the person's end
  const { resolveCoordinatorRecordIdsForUser } = await import("@/lib/auth/agent-work-oversight")
  const [grants, tenant, offices, led, comp, tcC, coord, mem, settings] = await Promise.all([
    svc.from("user_role_assignments").select("role").eq("user_id", who.userId).eq("brokerage_id", who.brokerageId),
    svc.from("brokerages").select("plan_tier").eq("id", who.brokerageId).maybeSingle(),
    svc.from("locations").select("id, status").eq("brokerage_id", who.brokerageId),
    svc.from("teams").select("id").eq("brokerage_id", who.brokerageId).eq("team_lead_id", who.userId).is("deleted_at", null),
    svc.from("contacts").select("id").eq("brokerage_id", who.brokerageId).eq("compliance_officer_id", who.userId).limit(2000),
    svc.from("contacts").select("id").eq("brokerage_id", who.brokerageId).eq("tc_user_id", who.userId).limit(2000),
    resolveCoordinatorRecordIdsForUser(svc, who.brokerageId, who.userId),
    svc.from("organization_members").select("id, scope_kind, team_id, permissions").eq("brokerage_id", who.brokerageId).eq("user_id", who.userId).is("revoked_at", null),
    svc.from("brokerage_settings").select("settings").eq("brokerage_id", who.brokerageId).maybeSingle(),
  ])
  for (const [what, r] of [["role grants", grants], ["plan", tenant], ["offices", offices], ["led teams", led], ["compliance assignments", comp], ["TC contact assignments", tcC], ["memberships", mem]] as const) if ((r as { error: unknown }).error) return fail(what, (r as { error: { message?: string } }).error)
  for (const g of (grants.data ?? []) as Array<{ role: string | null }>) if (g.role) facts.roles.push(g.role)
  facts.roles = [...new Set(facts.roles.map((r) => r.toLowerCase()))]
  const activeOffices = ((offices.data ?? []) as Array<{ status: string | null }>).filter((o) => (o.status ?? "active") === "active").length
  facts.multiLocation = (tenant.data as { plan_tier?: string | null } | null)?.plan_tier === "multi_location" || activeOffices >= 2
  facts.ledTeamIds = ((led.data ?? []) as Array<{ id: string }>).map((t) => t.id)
  facts.complianceContactIds = ((comp.data ?? []) as Array<{ id: string }>).map((c) => c.id)
  facts.tcContactIds = ((tcC.data ?? []) as Array<{ id: string }>).map((c) => c.id)
  if (!coord.ok) return fail("TC seat", { message: coord.error })
  const coordIds = coord.coordinatorIds
  if (coordIds.length) {
    const [tx, asg] = await Promise.all([
      svc.from("transactions").select("id").eq("brokerage_id", who.brokerageId).in("coordinator_id", coordIds).limit(2000),
      svc.from("transaction_assignments").select("transaction_id").eq("brokerage_id", who.brokerageId).in("coordinator_id", coordIds).limit(2000),
    ])
    if (tx.error) return fail("TC deals", tx.error)
    if (asg.error) return fail("TC assignments", asg.error)
    facts.tcTransactionIds = [...new Set([...((tx.data ?? []) as Array<{ id: string }>).map((t) => t.id), ...((asg.data ?? []) as Array<{ transaction_id: string }>).map((t) => t.transaction_id)])]
  }
  facts.delegations = ((mem.data ?? []) as Array<{ id: string; scope_kind: string; team_id: string | null; permissions: unknown }>).map(parseMarketingDelegation).filter((d): d is MarketingDelegation => !!d)
  // the tenant's own publication policy for assets (C5) — unreadable = the brokerage approves (the stricter answer)
  if (settings.error) facts.brokerageApprovalRequired = true
  else {
    const pol = ((settings.data as { settings?: Record<string, any> | null } | null)?.settings ?? {})[PUBLICATION_APPROVAL_POLICY_KEY]
    facts.brokerageApprovalRequired = !!pol?.require_brokerage_approval?.asset
  }
  if (facts.multiLocation) {
    const { resolveViewerHierarchy } = await import("@/lib/kernel/resolve-user-office")
    const h = await resolveViewerHierarchy(svc as never, { userId: who.userId, brokerageId: who.brokerageId })
    if (!h.ok) return fail("office hierarchy", { message: h.error })
    facts.hierarchy = { aggregate: h.scope.aggregate, locationIds: h.scope.locationIds, teamIds: h.scope.teamIds }
  }
  return facts
}

/** The tables a marketing approval can name, and the columns their scope comes from (tenant-pinned read; unknown = refused). */
export const MARKETING_ARTIFACT_TABLES: Record<string, { owner: { column: string; kind: "agent" | "user" }; team?: string; visibility?: string; contact?: string; transaction?: string }> = {
  marketing_assets: { owner: { column: "agent_user_id", kind: "user" }, team: "team_id", visibility: "visibility_scope", contact: "contact_id" },
  social_posts: { owner: { column: "agent_id", kind: "agent" } },
  blog_posts: { owner: { column: "agent_user_id", kind: "user" }, team: "team_id", visibility: "visibility_scope" },
  ai_video_projects: { owner: { column: "agent_id", kind: "agent" }, contact: "contact_id" },
  direct_mail_campaigns: { owner: { column: "created_by", kind: "user" }, contact: "contact_id" },
  newsletter_campaigns: { owner: { column: "created_by", kind: "user" } },
  video_snippets: { owner: { column: "created_by", kind: "user" } },
}

export async function marketingArtifactScope(client: Db | undefined, brokerageId: string, table: string, id: string): Promise<{ ok: true; scope: MarketingArtifactScope; row: Record<string, unknown> } | { ok: false; reason: string }> {
  const cfg = MARKETING_ARTIFACT_TABLES[table]
  if (!cfg) return { ok: false, reason: `no marketing approval scope is declared for '${table}'` }
  const svc = await db(client)
  const cols = ["id", cfg.owner.column, cfg.team, cfg.visibility, cfg.contact, cfg.transaction, ...(table === "marketing_assets" ? [...MARKETING_ASSET_SUBSTANTIVE_FIELDS, "metadata", "approval_status"] : [])].filter((c, i, xs): c is string => !!c && xs.indexOf(c) === i)
  const { data, error } = await svc.from(table).select(cols.join(", ")).eq("id", id).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, reason: `the piece could not be read (${error.message ?? "refused"})` }
  if (!data) return { ok: false, reason: "that piece is not in your workspace" }
  const r = data as Record<string, any>
  let ownerUserId: string | null = null, ownerAgentId: string | null = null
  if (cfg.owner.kind === "user") ownerUserId = r[cfg.owner.column] ?? null; else ownerAgentId = r[cfg.owner.column] ?? null
  const ag = ownerAgentId
    ? await svc.from("agents").select("id, user_id").eq("id", ownerAgentId).eq("brokerage_id", brokerageId).maybeSingle()
    : ownerUserId ? await svc.from("agents").select("id, user_id").eq("user_id", ownerUserId).eq("brokerage_id", brokerageId).maybeSingle() : { data: null, error: null }
  if (ag.error) return { ok: false, reason: `the owner could not be read (${ag.error.message ?? "refused"})` }
  if (ag.data) { ownerAgentId = (ag.data as { id: string }).id; ownerUserId = (ag.data as { user_id: string | null }).user_id ?? ownerUserId }
  let ownerLocationId: string | null = null
  if (ownerUserId) {
    const { data: u, error: uErr } = await svc.from("users").select("location_id").eq("id", ownerUserId).eq("brokerage_id", brokerageId).maybeSingle()
    if (uErr) return { ok: false, reason: `the owner's office could not be read (${uErr.message ?? "refused"})` }
    ownerLocationId = (u as { location_id: string | null } | null)?.location_id ?? null
  }
  let ownerTeamIds: string[] = []
  if (ownerAgentId) {
    const t = await agentTeamIds(svc, brokerageId, ownerAgentId)
    if (!t.ok) return { ok: false, reason: `the owner's team could not be read (${t.reason})` }
    ownerTeamIds = t.teamIds
  }
  const vis = cfg.visibility ? (r[cfg.visibility] ?? null) : null
  const teamId = cfg.team ? (r[cfg.team] ?? null) : null
  return { ok: true, row: r, scope: {
    brokerageId, ownerUserId, teamId, ownerLocationId, ownerTeamIds,
    actsFor: vis === "brokerage" || vis === "multi_location" ? "brokerage" : vis === "team" && teamId ? "team" : null,
    contactId: cfg.contact ? (r[cfg.contact] ?? null) : null, transactionId: cfg.transaction ? (r[cfg.transaction] ?? null) : null,
  } }
}

/** THE WRITER'S CHECK: may the session's user exercise `authority` over this piece? Called by approveAsset / rejectAsset. */
export async function requireMarketingApprover(input: { brokerageId: string; approverUserId: string; approverUserType: string | null; table: string; id: string; authority: MarketingAuthority; renderProven?: boolean | null; client?: Db }): Promise<{ ok: true; decision: Extract<MarketingApprovalDecision, { ok: true }>; scope: MarketingArtifactScope; row: Record<string, unknown> } | { ok: false; reason: string }> {
  if (!input.approverUserId) return { ok: false, reason: "no approver — an approval is a person's act" }
  const svc = await db(input.client)
  // N25 (lane AU): a machine never approves marketing — content, compliance or a send — whatever seat its row carries.
  const machine = await machineDeciderRefusal(svc, input.approverUserId)
  if (machine) return { ok: false, reason: machine }
  const art = await marketingArtifactScope(svc, input.brokerageId, input.table, input.id)
  if (!art.ok) return art
  const facts = await loadMarketingApproverFacts(svc, { userId: input.approverUserId, brokerageId: input.brokerageId, userType: input.approverUserType })
  const d = decideMarketingApproval(facts, { ...art.scope, renderProven: input.renderProven ?? null }, input.authority)
  return d.ok ? { ok: true, decision: d, scope: art.scope, row: art.row } : { ok: false, reason: d.reason }
}

/** In a multi-location tenant, does a roster seat's C34 hierarchy reach the asset's office / team? (single-office: yes) */
async function rosterReachesAsset(svc: Db, brokerageId: string, userId: string, scope: ApproverScope): Promise<{ ok: true } | { ok: false; reason: string }> {
  const facts = await loadMarketingApproverFacts(svc, { userId, brokerageId, userType: null })
  if (facts.refusal) return { ok: false, reason: facts.refusal }
  if (!facts.multiLocation) return { ok: true }
  // THE COMPLIANCE OFFICER HOLDS THE BROKERAGE'S MARKETING (owner, 2026-12-28: "a compliance officer role should have grants to the
  // brokerages marketing studio") — decideMarketingApproval's complianceMarketingReach, here for the C5 doors: a compliance seat the
  // C5 decision already lists reaches every office's piece without an office grant. This widens OFFICE REACH only; who the C5
  // decision lists for each kind (permittedUserIds) is unchanged. The seat is read pinned to the tenant, and a refused read refuses.
  const { data: seat, error: seatErr } = await svc.from("users").select("user_type").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  if (seatErr) return { ok: false, reason: `your seat could not be read (${seatErr.message ?? "refused"})` }
  if (facts.roles.includes(COMPLIANCE_SEAT) || String((seat as { user_type?: string | null } | null)?.user_type ?? "").toLowerCase() === COMPLIANCE_SEAT) return { ok: true }
  let ownerUserId: string | null = scope.agentUserId ?? null
  let ownerAgentId: string | null = scope.agentId ?? null
  if (ownerAgentId) {
    const { data, error } = await svc.from("agents").select("user_id").eq("id", ownerAgentId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `the owner could not be read (${error.message ?? "refused"})` }
    ownerUserId = (data as { user_id: string | null } | null)?.user_id ?? null
  } else if (ownerUserId) {
    const { data, error } = await svc.from("agents").select("id").eq("user_id", ownerUserId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `the owner could not be read (${error.message ?? "refused"})` }
    ownerAgentId = (data as { id: string } | null)?.id ?? null
  }
  let ownerLocationId: string | null = null
  if (ownerUserId) {
    const { data, error } = await svc.from("users").select("location_id").eq("id", ownerUserId).eq("brokerage_id", brokerageId).maybeSingle()
    if (error) return { ok: false, reason: `the owner's office could not be read (${error.message ?? "refused"})` }
    ownerLocationId = (data as { location_id: string | null } | null)?.location_id ?? null
  }
  let ownerTeamIds: string[] = scope.teamId ? [scope.teamId] : []
  if (ownerAgentId) {
    const t = await agentTeamIds(svc, brokerageId, ownerAgentId)
    if (!t.ok) return { ok: false, reason: `the owner's team could not be read (${t.reason})` }
    ownerTeamIds = [...ownerTeamIds, ...t.teamIds]
  }
  // the owning team's lead is admitted by the C5 decision itself (teams.team_lead_id) — never narrowed here
  if (ownerTeamIds.some((t) => facts.ledTeamIds.includes(t))) return { ok: true }
  const h = facts.hierarchy
  const reach = !!h && (h.aggregate || (!!ownerLocationId && h.locationIds.includes(ownerLocationId)) || ownerTeamIds.some((t) => h.teamIds.includes(t)))
  return reach ? { ok: true } : { ok: false, reason: "this asset belongs to an office or team your office access does not cover (multi-location: an office's admins oversee their own office; the all-office view needs a tenant leadership grant)" }
}

/**
 * WAVE 159 (lane 159A4): THE C5 DECISION AS A LIST, NARROWED THE WAY requirePublishApprover NARROWS ONE APPROVER. A caller that
 * needs everyone who may approve (the video staging snapshot and its re-check, lib/video/video-staging.ts) read
 * permittedUserIds raw, so in a multi-location tenant every office's broker was assigned — and could approve — another office's
 * agent's video. Each id the decision admits only through the roster (not the owner, not the asking tier's primary) is kept
 * only when rosterReachesAsset admits it: the same rule, one place. A refused read drops that id (narrower, never wider).
 */
export async function permittedApproversInReach(client: Db | undefined, brokerageId: string, decision: Extract<ApproverDecision, { ok: true }>, scope: ApproverScope): Promise<string[]> {
  const svc = await db(client)
  const kept: string[] = []
  for (const id of decision.permittedUserIds) {
    const viaRosterOnly = !decision.primaryUserIds.includes(id) || decision.tier === "tenant_admin"
    if (!viaRosterOnly) { kept.push(id); continue }
    const reach = await rosterReachesAsset(svc, brokerageId, id, scope).catch(() => ({ ok: false as const, reason: "unreadable" }))
    if (reach.ok) kept.push(id)
  }
  return kept
}

/**
 * D4 — THE ACTING SENDER: an office preparing marketing FOR the brokerage or a team uses that principal's approved brand,
 * sender and return address — never the platform's, never the office's own overrides, never another office's. Requires a
 * delegation with "prepare" (or the seat's own natural authority: the team's lead / an in-scope roster seat). The voice is
 * the ONE brief (lib/kernel/brand-voice.ts loadSenderVoiceBrief) compiled at the principal's scope (no agent slot).
 */
export async function resolveActingSender(client: Db | undefined, input: { brokerageId: string; actorUserId: string; actorUserType: string | null; actsFor: "brokerage" | "team"; teamId?: string | null }): Promise<
  | { ok: true; level: "brokerage" | "team"; teamId: string | null; brandName: string | null; returnAddress: string | null; voiceSources: string[]; signatureSource: string | null; basis: string }
  | { ok: false; reason: string }> {
  const svc = await db(client)
  const facts = await loadMarketingApproverFacts(svc, { userId: input.actorUserId, brokerageId: input.brokerageId, userType: input.actorUserType })
  if (facts.refusal) return { ok: false, reason: facts.refusal }
  const teamId = input.actsFor === "team" ? input.teamId ?? null : null
  if (input.actsFor === "team" && !teamId) return { ok: false, reason: "name the team this piece speaks for" }
  const delegated = facts.delegations.find((d) => d.may.includes("prepare") && d.actsFor === input.actsFor && (input.actsFor === "brokerage" || d.teamId === teamId))
  const natural = input.actsFor === "team" ? facts.ledTeamIds.includes(teamId!) : decideMarketingApproval(facts, { brokerageId: input.brokerageId, ownerUserId: null, teamId: null, ownerLocationId: null, ownerTeamIds: [], actsFor: "brokerage", contactId: null, transactionId: null }, "content_brand").ok
  if (!delegated && !natural) return { ok: false, reason: `you have no delegated marketing grant for this ${input.actsFor} — an office association alone does not let you send in its name` }
  const { data: b, error: bErr } = await svc.from("brokerages").select("name, dba, address, address_line2, city, state, zip").eq("id", input.brokerageId).maybeSingle()
  if (bErr || !b) return { ok: false, reason: `the brokerage's sender identity could not be read (${bErr?.message ?? "no tenant row"})` }
  const fmt = (x: { address?: string | null; address_line2?: string | null; city?: string | null; state?: string | null; zip?: string | null } | null) => {
    if (!x?.address) return null
    return [x.address, x.address_line2, [x.city, x.state].filter(Boolean).join(", "), x.zip].filter(Boolean).join(" · ") || null
  }
  let returnAddress = fmt(b as never)
  if (teamId) {
    const { data: t, error: tErr } = await svc.from("teams").select("id, location_id").eq("id", teamId).eq("brokerage_id", input.brokerageId).is("deleted_at", null).maybeSingle()
    if (tErr) return { ok: false, reason: `the team could not be read (${tErr.message ?? "refused"})` }
    if (!t) return { ok: false, reason: "that team is not in your workspace" }
    const loc = (t as { location_id: string | null }).location_id
    if (loc) {
      const { data: l, error: lErr } = await svc.from("locations").select("address").eq("id", loc).eq("brokerage_id", input.brokerageId).maybeSingle()
      if (lErr) return { ok: false, reason: `the team's office address could not be read (${lErr.message ?? "refused"})` }
      const la = (l as { address?: unknown } | null)?.address
      if (typeof la === "string" && la.trim()) returnAddress = la.trim()
      else if (la && typeof la === "object") returnAddress = fmt(la as never) ?? returnAddress
    }
  }
  const { loadSenderVoiceBrief } = await import("@/lib/kernel/brand-voice")
  const brief = await loadSenderVoiceBrief(svc as never, { brokerageId: input.brokerageId, teamId, agentUserId: null, agentId: null }, { cache: false })
  const bb = b as { name: string | null; dba: string | null }
  return { ok: true, level: input.actsFor, teamId, brandName: input.actsFor === "team" ? brief.sender.teamName ?? brief.sender.brandName ?? bb.dba ?? bb.name : bb.dba ?? bb.name, returnAddress, voiceSources: brief.sources, signatureSource: brief.signature.source, basis: delegated ? `delegated marketing grant (membership ${delegated.membershipId})` : input.actsFor === "team" ? "the team's lead" : "in-scope brokerage admin" }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// WAVE 157 (lane 157B) — DELEGATED AUTHORING FOR ONE AGENT. Owner, 2026-11-30: "the office staff should be able to prepare
// marketing for an individual agent in case that brokerage or team offers that service. a solo agent can also have office
// staff preparing the marketing." D16: delegated staff prepare / edit / submit; send, publish and spend are SEPARATE
// explicit authorizations. D20: a personally attributed piece needs the agent's own authorization plus the tenant's
// configurable team / compliance review. D06: no invented user type — the staff seat is an existing WORKSPACE_STAFF_ROLES
// seat that the tier's existing seat rules already admitted.
//
// EXTENDS THE ONE DELEGATION RESOLVER ABOVE (wave 155's marketing_delegation acts for the brokerage or a team): an AGENT
// grant rides the same rail — the staff member's ACTIVE scope membership (organization_members, m958), whose scope
// (tenant / location = office / team) is the grant's office/team scope — under a sibling permissions key, because one
// membership may carry grants for several agents. Nothing new is minted: no table, no role, no user type. A grant is
// REVOKED, never deleted (revoked_at / revoked_by / revoke_reason stay on the entry, beside the action-ledger row); revoking
// the membership itself (Settings → Offices) ends every grant it carries. The check is made at EVERY write and again at
// EXECUTION (resolveAgentMarketingGrant) — never trusted from the moment the work was queued.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** organization_members.permissions key carrying the staff member's grants to prepare marketing for individual agents. */
export const MARKETING_AGENT_GRANTS_KEY = "marketing_agent_grants"
/** D16 — what delegated staff may do by default: author the piece. */
export const AGENT_GRANT_AUTHORING_OPS = ["prepare", "edit", "submit"] as const
/** D16 — SEPARATE explicit authorizations, never implied by the authoring ops; only the principal agent may grant them. */
export const AGENT_GRANT_SEPARATE_OPS = ["send", "publish", "spend"] as const
export const AGENT_GRANT_OPS = [...AGENT_GRANT_AUTHORING_OPS, ...AGENT_GRANT_SEPARATE_OPS] as const
export type AgentGrantOp = (typeof AGENT_GRANT_OPS)[number]
/** The artifact kinds a grant can name: the studio's own marketing_assets.asset_type vocabulary (the live CHECK) — `qr` is
 *  minted through the governed QR registry with the AGENT as its owner — plus the producer that has its own creation door
 *  and files a queue row in the studio: `lead_magnet` (lead_capture_forms + its landing page, app/actions/lead-magnets-actions.ts).
 *  ONE SPELLING PER KIND (CLAUDE.md §6): lanes 157B and 157D each added the printed artifacts in the same wave — 157B as
 *  `book` / `pdf_deck` here, 157D as `book` / `presentation` in AGENT_GRANT_DOCUMENT_KINDS below — so the merged list named the
 *  book twice and the deck under two spellings. The printed kinds live ONLY in AGENT_GRANT_DOCUMENT_KINDS: they are
 *  generated_documents artifacts whose producer (lib/documents/artifact-producer.ts authorizeArtifactActor) asks
 *  resolveAgentMarketingGrant directly; no marketing_assets row is written for them. */
export const AGENT_GRANT_ARTIFACT_KINDS = ["graphic", "mailer", "social_post", "newsletter", "blog", "script", "snippet", "video", "template", "ad_creative", "podcast", "image", "qr", "lead_magnet"] as const
type AgentGrantArtifactKind = (typeof AGENT_GRANT_ARTIFACT_KINDS)[number]
/** WAVE 157 (lane 157D): the two PRINTED artifacts a grant can also name — a book edition and a presentation deck. They are not
 *  marketing_assets rows (the asset_type CHECK has no value for them, so prepareDelegatedAsset never inserts one): they are
 *  generated_documents artifacts (lib/documents/artifact-producer.ts), whose preparation for an agent asks THIS resolver. */
export const AGENT_GRANT_DOCUMENT_KINDS = ["book", "presentation", "meeting_kit"] as const
// `meeting_kit` (wave 157, lane 157M.2): the agent's PRIVATE pre-listing meeting kit — CMA, net sheet, marketing plan, intake
// packet, seller leave-behind and print pack (lib/listing-presentation/meeting-kit.ts). It carries the agent's private CMA and
// net sheet, so it is its OWN kind: a grant that names only social posts (or only the presentation) never admits it.
/** Every kind a grant can name: the marketing_assets kinds + the printed artifacts. */
export const AGENT_GRANT_KINDS = [...AGENT_GRANT_ARTIFACT_KINDS, ...AGENT_GRANT_DOCUMENT_KINDS] as const
export type AgentGrantKind = (typeof AGENT_GRANT_KINDS)[number]

export interface AgentMarketingGrant {
  grantId: string
  membershipId: string
  staffUserId: string
  /** The membership's scope — the grant's optional office / team scope. */
  scopeKind: "tenant" | "location" | "team"
  locationId: string | null
  teamId: string | null
  principalUserId: string
  principalAgentId: string | null
  grantedBy: string | null
  grantedAt: string | null
  effectiveFrom: string | null
  expiresAt: string | null
  kinds: AgentGrantKind[]
  ops: AgentGrantOp[]
  /** social_media_accounts ids of the PRINCIPAL the staff may queue a publish to (only with the `publish` op). */
  connectedAccountIds: string[]
  revokedAt: string | null
  revokedBy: string | null
  revokeReason: string | null
  /** When the AGENT confirmed a grant someone else (their team lead / a broker) issued — after that it no longer rests on
   *  the grantor's authority. */
  confirmedByPrincipalAt: string | null
}

const asStrings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((v): v is string => typeof v === "string" && v.length > 0) : [])
const asIso = (x: unknown): string | null => (typeof x === "string" && Number.isFinite(Date.parse(x)) ? x : null)

/** PURE: every agent grant an organization_members row carries (revoked ones included — they are the evidence). */
export function parseAgentMarketingGrants(membership: { id: string; user_id: string; scope_kind: string; location_id?: string | null; team_id?: string | null; permissions: unknown }): AgentMarketingGrant[] {
  const p = membership.permissions && typeof membership.permissions === "object" && !Array.isArray(membership.permissions) ? (membership.permissions as Record<string, unknown>)[MARKETING_AGENT_GRANTS_KEY] : null
  if (!Array.isArray(p)) return []
  const scopeKind = membership.scope_kind === "location" || membership.scope_kind === "team" || membership.scope_kind === "tenant" ? membership.scope_kind : null
  if (!scopeKind) return []
  const out: AgentMarketingGrant[] = []
  for (const raw of p) {
    if (!raw || typeof raw !== "object") continue
    const g = raw as Record<string, unknown>
    if (typeof g.grant_id !== "string" || typeof g.principal_user_id !== "string") continue
    out.push({
      grantId: g.grant_id, membershipId: membership.id, staffUserId: membership.user_id, scopeKind,
      locationId: scopeKind === "location" ? membership.location_id ?? null : null, teamId: scopeKind === "team" ? membership.team_id ?? null : null,
      principalUserId: g.principal_user_id, principalAgentId: typeof g.principal_agent_id === "string" ? g.principal_agent_id : null,
      grantedBy: typeof g.granted_by === "string" ? g.granted_by : null, grantedAt: asIso(g.granted_at),
      effectiveFrom: asIso(g.effective_from), expiresAt: asIso(g.expires_at),
      kinds: asStrings(g.kinds).filter((k): k is AgentGrantKind => (AGENT_GRANT_KINDS as readonly string[]).includes(k)),
      ops: asStrings(g.ops).filter((o): o is AgentGrantOp => (AGENT_GRANT_OPS as readonly string[]).includes(o)),
      connectedAccountIds: asStrings(g.connected_account_ids),
      revokedAt: asIso(g.revoked_at), revokedBy: typeof g.revoked_by === "string" ? g.revoked_by : null, revokeReason: typeof g.revoke_reason === "string" ? g.revoke_reason : null,
      confirmedByPrincipalAt: asIso(g.confirmed_by_principal_at),
    })
  }
  return out
}

export type AgentGrantFailCode = "unreadable" | "seat" | "principal" | "no_grant" | "scope" | "grantor" | "revoked" | "not_yet" | "expired" | "op" | "kind"

/** PURE: is this grant in force at `now` for `op` (and `kind`, when named)? The reason names the first thing that fails. */
function agentGrantInForce(g: AgentMarketingGrant, now: Date, op: AgentGrantOp, kind?: string | null): { ok: true } | { ok: false; code: AgentGrantFailCode; reason: string } {
  if (g.revokedAt) return { ok: false, code: "revoked", reason: `the grant was revoked${g.revokeReason ? ` (${g.revokeReason})` : ""}` }
  const t = now.getTime()
  if (g.effectiveFrom && Date.parse(g.effectiveFrom) > t) return { ok: false, code: "not_yet", reason: `the grant takes effect ${g.effectiveFrom}` }
  if (g.expiresAt && Date.parse(g.expiresAt) <= t) return { ok: false, code: "expired", reason: `the grant expired ${g.expiresAt}` }
  if (!g.ops.includes(op)) return { ok: false, code: "op", reason: (AGENT_GRANT_SEPARATE_OPS as readonly string[]).includes(op) ? `the grant does not include '${op}' — ${op} is a separate authorization only the agent can give` : `the grant does not include '${op}'` }
  if (kind && !g.kinds.includes(kind as AgentGrantKind)) return { ok: false, code: "kind", reason: `the grant does not cover '${kind}' pieces` }
  return { ok: true }
}

/** Does the grantor still hold authority over the agent? An active seat of this tenant whose C34 hierarchy reaches the agent
 *  (tenant leadership, the agent's office, a team the grantor leads / oversees). A refused read is `unreadable`. */
async function grantorStillCovers(svc: Db, brokerageId: string, grantorUserId: string, principal: { locationId: string | null; teamIds: string[] }): Promise<{ ok: true } | { ok: false; unreadable: boolean; reason: string }> {
  const { data: u, error } = await svc.from("users").select("id, brokerage_id, status, deleted_at").eq("id", grantorUserId).maybeSingle()
  if (error) return { ok: false, unreadable: true, reason: `the grant could not be checked (grantor: ${error.message ?? "refused"}) — nothing runs until it can` }
  const g = u as { brokerage_id: string | null; status: string | null; deleted_at: string | null } | null
  if (!g || g.brokerage_id !== brokerageId || g.deleted_at || (g.status != null && g.status !== "active")) return { ok: false, unreadable: false, reason: "the person who issued this grant no longer holds a seat here — the agent must confirm or re-issue it" }
  const { resolveViewerHierarchy } = await import("@/lib/kernel/resolve-user-office")
  const h = await resolveViewerHierarchy(svc as never, { userId: grantorUserId, brokerageId })
  if (!h.ok) return /refused/.test(h.error) ? { ok: false, unreadable: true, reason: `the grant could not be checked (grantor scope: ${h.error})` } : { ok: false, unreadable: false, reason: `the grantor's authority over this agent ended (${h.error})` }
  const reach = h.scope.aggregate || (!!principal.locationId && h.scope.locationIds.includes(principal.locationId)) || principal.teamIds.some((t) => h.scope.teamIds.includes(t))
  return reach ? { ok: true } : { ok: false, unreadable: false, reason: "the person who issued this grant no longer has authority over this agent (moved off their team or office) — the agent must confirm or re-issue it" }
}

type AgentGrantResolution =
  | {
      ok: true
      grant: AgentMarketingGrant
      principal: { userId: string; agentId: string; name: string | null; locationId: string | null; teamIds: string[] }
      staff: { userId: string; userType: string; name: string | null }
    }
  | { ok: false; code: AgentGrantFailCode; reason: string }

/**
 * THE EXECUTION-TIME CHECK (D16/D20, §4 fail closed). May `staffUserId` do `op` on `principalUserId`'s marketing NOW?
 * Re-reads, every time: the staff seat (same tenant, active, not deleted, an existing WORKSPACE staff type — never a
 * contact / vendor / system / AI seat), the principal (an ACTIVE agent of this tenant), the staff member's ACTIVE
 * membership carrying the grant, the grant's revocation / effective window / op / kind, and that the principal is still
 * inside the membership's office or team. Any refused read refuses ("nobody checked" never reads as "allowed").
 * `grantId` pins one grant (queued work names the grant it relied on — a NEW grant does not silently adopt old work).
 */
export async function resolveAgentMarketingGrant(client: Db | undefined, input: { brokerageId: string; staffUserId: string; principalUserId: string; op: AgentGrantOp; kind?: string | null; grantId?: string | null; now?: Date }): Promise<AgentGrantResolution> {
  const now = input.now ?? new Date()
  if (!input.brokerageId || !input.staffUserId || !input.principalUserId) return { ok: false, code: "principal", reason: "no tenant, staff seat or agent was named — nothing is prepared outside a workspace" }
  if (input.staffUserId === input.principalUserId) return { ok: false, code: "principal", reason: "an agent working on their own marketing needs no grant" }
  const svc = await db(client)
  const { WORKSPACE_STAFF_ROLES } = await import("@/lib/kernel/tier-role-matrix")
  const [staffQ, principalQ, agentQ, memQ] = await Promise.all([
    svc.from("users").select("id, brokerage_id, user_type, status, deleted_at, first_name, last_name").eq("id", input.staffUserId).maybeSingle(),
    svc.from("users").select("id, brokerage_id, status, deleted_at, location_id, first_name, last_name").eq("id", input.principalUserId).maybeSingle(),
    svc.from("agents").select("id, user_id, brokerage_id, is_active").eq("user_id", input.principalUserId).eq("brokerage_id", input.brokerageId).maybeSingle(),
    svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", input.brokerageId).eq("user_id", input.staffUserId).is("revoked_at", null),
  ])
  for (const [what, r] of [["staff seat", staffQ], ["agent", principalQ], ["agent record", agentQ], ["memberships", memQ]] as const) {
    const e = (r as { error: { message?: string } | null }).error
    if (e) return { ok: false, code: "unreadable", reason: `the grant could not be checked (${what}: ${e.message ?? "refused"}) — nothing runs until it can` }
  }
  const staff = staffQ.data as { brokerage_id: string | null; user_type: string | null; status: string | null; deleted_at: string | null; first_name: string | null; last_name: string | null } | null
  if (!staff || staff.brokerage_id !== input.brokerageId) return { ok: false, code: "seat", reason: "the staff member no longer belongs to this workspace" }
  if (staff.deleted_at) return { ok: false, code: "seat", reason: "the staff member's seat was removed" }
  if (staff.status != null && staff.status !== "active") return { ok: false, code: "seat", reason: `the staff member's seat is ${staff.status}` }
  if (!staff.user_type || !(WORKSPACE_STAFF_ROLES as readonly string[]).includes(staff.user_type)) return { ok: false, code: "seat", reason: `a '${staff.user_type ?? "unknown"}' seat cannot prepare an agent's marketing — only an existing workspace staff seat can` }
  const principal = principalQ.data as { brokerage_id: string | null; status: string | null; deleted_at: string | null; location_id: string | null; first_name: string | null; last_name: string | null } | null
  const agent = agentQ.data as { id: string; is_active: boolean | null } | null
  if (!principal || principal.brokerage_id !== input.brokerageId || principal.deleted_at || !agent) return { ok: false, code: "principal", reason: "that agent is not an agent of this workspace (or has left it)" }
  if ((principal.status != null && principal.status !== "active") || agent.is_active === false) return { ok: false, code: "principal", reason: "that agent's seat is not active" }
  const memberships = (memQ.data ?? []) as Array<{ id: string; user_id: string; scope_kind: string; location_id: string | null; team_id: string | null; permissions: unknown }>
  const grants = memberships.flatMap(parseAgentMarketingGrants).filter((g) => g.principalUserId === input.principalUserId && (!input.grantId || g.grantId === input.grantId))
  if (!grants.length) return { ok: false, code: "no_grant", reason: input.grantId ? "the grant this work relied on is no longer carried by an active membership (the staff member was moved or removed, or the grant was withdrawn)" : "you have no delegated marketing grant for this agent — the agent (or their team lead / brokerage admin) grants one in Marketing Studio → Content command → Delegated marketing" }
  // A grant issued by someone OTHER than the agent (a team lead / broker over them) rests on that grantor's authority — it is
  // re-evaluated here, every time, unless the agent has since confirmed the grant themself.
  const borrowed = (g: AgentMarketingGrant) => !!g.grantedBy && g.grantedBy !== input.principalUserId && !g.confirmedByPrincipalAt
  let teamIds: string[] = []
  if (grants.some((g) => g.scopeKind === "team" || borrowed(g))) {
    const t = await agentTeamIds(svc, input.brokerageId, agent.id)
    if (!t.ok) return { ok: false, code: "unreadable", reason: `the grant could not be checked (the agent's team: ${t.reason}) — nothing runs until it can` }
    teamIds = t.teamIds
  }
  let firstFail: { code: AgentGrantFailCode; reason: string } | null = null
  for (const g of grants) {
    const f = agentGrantInForce(g, now, input.op, input.kind ?? null)
    if (!f.ok) { firstFail ??= { code: f.code, reason: f.reason }; continue }
    const inScope = g.scopeKind === "tenant" || (g.scopeKind === "location" && !!g.locationId && principal.location_id === g.locationId) || (g.scopeKind === "team" && !!g.teamId && teamIds.includes(g.teamId))
    if (!inScope) { firstFail ??= { code: "scope", reason: `the agent is no longer inside the ${g.scopeKind === "team" ? "team" : "office"} this grant was made for` }; continue }
    if (borrowed(g)) {
      const cover = await grantorStillCovers(svc, input.brokerageId, g.grantedBy!, { locationId: principal.location_id, teamIds })
      if (!cover.ok) { firstFail ??= { code: cover.unreadable ? "unreadable" : "grantor", reason: cover.reason }; continue }
    }
    return {
      ok: true, grant: g,
      principal: { userId: input.principalUserId, agentId: agent.id, name: [principal.first_name, principal.last_name].filter(Boolean).join(" ") || null, locationId: principal.location_id, teamIds },
      staff: { userId: input.staffUserId, userType: staff.user_type, name: [staff.first_name, staff.last_name].filter(Boolean).join(" ") || null },
    }
  }
  return { ok: false, code: firstFail?.code ?? "no_grant", reason: firstFail?.reason ?? "no grant is in force" }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// A SCHEDULER IS NOT AN APPROVER — THE STANDING AUTOMATION POLICY (wave 159, lane Y10 — owner ruling DG-08, gate G159-N22)
//
// DG-08: "A scheduled campaign with no recorded valid approval is HELD_UNAPPROVED, and a notification and an owner task are
// created. A standing automation policy may authorize eligible low-risk sends. Each send cites the standing authorization and
// the current artifact revision. The cron identity is recorded as executor only. Changed recipients, claims, spend, targeting,
// provider or permission cause a new decision."
//
// EXTENDS the C5 answer above (never a second approver resolver). A scheduled send goes out on exactly one of two authorities:
//   human_approval   a PERSON's recorded approval (actor type user, a users.id) of the CURRENT revision of the artifact, by
//                    someone who may STILL approve it (the caller re-checks permission at send time and states it here);
//   standing_policy  a standing automation policy the brokerage recorded (publication_approval.standing_automation) that covers
//                    this EXACT class — channel, purpose, audience, template (no free text), sender, recipient ceiling — signed by
//                    a roster seat that still holds the seat, in force (effective, not expired, not revoked), whose digest matches
//                    both the stored body and the ledger receipt the recording door wrote under the signer's session.
// Anything else is HELD_UNAPPROVED, with every reason said. A scheduler, cron, executor or model is NEVER the approver: the
// decision names a person (the approver, or the policy's signer) and the caller records the cron as the EXECUTOR only.
// This module DECIDES and stores nothing (its contract above); the recording door is app/actions/email-campaigns.ts
// recordStandingEmailAutomationPolicy / revokeStandingEmailAutomationPolicy, the send door lib/marketing/email-campaign-sender.ts.
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

/** publication_approval.<this> holds the tenant's standing automation policies (an array). */
export const STANDING_AUTOMATION_KEY = "standing_automation" as const
/** The ledger receipts the recording door writes (the signature's provenance) and the revocation. */
export const STANDING_AUTOMATION_ACTIONS = { record: "marketing.standing_automation.record", revoke: "marketing.standing_automation.revoke" } as const
/** The held decision's name (DG-08). Stored as email_campaigns.status 'paused' + approval_status 'pending' (existing vocabulary). */
export const SCHEDULED_SEND_HELD = "HELD_UNAPPROVED" as const
export const STANDING_AUTOMATION_CHANNELS = ["email"] as const
/** email_campaigns.campaign_format values a standing policy may cover (a transactional message is not marketing). */
export const STANDING_AUTOMATION_PURPOSES = ["one_off", "drip", "segmented", "event_triggered"] as const
/** The one consent rule every policy carries — fixed, never waivable: consent and suppression are checked per recipient at the
 *  moment of the send (lib/providers/dispatch.ts dispatchEmail), and no standing policy can say otherwise. */
export const STANDING_AUTOMATION_CONSENT_RULE = "per_recipient_consent_and_suppression_checked_at_send" as const
/** A policy's sender list names agents.id values, or this word for the brokerage's own campaigns (no agent). */
export const STANDING_AUTOMATION_BROKERAGE_SENDER = "brokerage" as const
/** Hard bounds the recording door enforces (a standing policy is for LOW-RISK sends). */
export const STANDING_AUTOMATION_LIMITS = { maxRecipients: 5000, maxDays: 365 } as const

export interface StandingAutomationClass {
  channel: (typeof STANDING_AUTOMATION_CHANNELS)[number]
  purposes: string[]
  audience: { segment_ids: string[]; subscriber_list: boolean }
  template_ids: string[]
  senders: string[]
  max_recipients: number
  effective_from: string
  expires_at: string
}
export interface StandingAutomationPolicy extends StandingAutomationClass {
  id: string
  consent_rule: typeof STANDING_AUTOMATION_CONSENT_RULE
  signed_by: string
  signer_user_type: string
  signed_at: string
  digest: string
  revoked_at?: string | null
  revoked_by?: string | null
  revoke_reason?: string | null
}

const isUuidLike = (s: unknown) => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)
const uniqSorted = (xs: unknown): string[] => (Array.isArray(xs) ? [...new Set(xs.map((x) => String(x ?? "").trim()).filter(Boolean))].sort() : [])

/** PURE. The class a person asks to authorize, checked against the bounds — every problem said in words. */
export function validateStandingAutomationClass(input: Record<string, unknown>, now: Date): { ok: true; value: StandingAutomationClass } | { ok: false; errors: string[] } {
  const errors: string[] = []
  const channel = String(input.channel ?? "")
  if (!(STANDING_AUTOMATION_CHANNELS as readonly string[]).includes(channel)) errors.push("a standing policy covers email campaigns only")
  const purposes = uniqSorted(input.purposes)
  if (purposes.length === 0) errors.push("name the kind of campaign it covers (one-off, drip, segmented or event-triggered)")
  if (purposes.some((p) => !(STANDING_AUTOMATION_PURPOSES as readonly string[]).includes(p))) errors.push("a standing policy covers one-off, drip, segmented or event-triggered marketing only")
  const aud = (input.audience ?? {}) as { segment_ids?: unknown; subscriber_list?: unknown }
  const segmentIds = uniqSorted(aud.segment_ids)
  const subscriberList = aud.subscriber_list === true
  if (segmentIds.some((s) => !isUuidLike(s))) errors.push("an audience segment is not a valid segment")
  if (segmentIds.length === 0 && !subscriberList) errors.push("name the audience it covers (a saved segment, or the subscriber list)")
  const templateIds = uniqSorted(input.template_ids)
  if (templateIds.length === 0) errors.push("name the email templates it covers — a standing policy never covers free-written copy")
  if (templateIds.some((s) => !isUuidLike(s))) errors.push("a template is not a valid template")
  const senders = uniqSorted(input.senders)
  if (senders.length === 0) errors.push("name whose campaigns it covers (the brokerage, or specific agents)")
  if (senders.some((s) => s !== STANDING_AUTOMATION_BROKERAGE_SENDER && !isUuidLike(s))) errors.push("a sender is not a valid agent")
  const maxRecipients = Number(input.max_recipients)
  if (!Number.isInteger(maxRecipients) || maxRecipients < 1 || maxRecipients > STANDING_AUTOMATION_LIMITS.maxRecipients) errors.push(`set a recipient ceiling per send between 1 and ${STANDING_AUTOMATION_LIMITS.maxRecipients}`)
  const from = Date.parse(String(input.effective_from ?? ""))
  const until = Date.parse(String(input.expires_at ?? ""))
  if (!Number.isFinite(from) || !Number.isFinite(until)) errors.push("set when it starts and when it expires")
  else {
    if (until <= from) errors.push("it must expire after it starts")
    if (until <= now.getTime()) errors.push("it has already expired")
    if (until - from > STANDING_AUTOMATION_LIMITS.maxDays * 86_400_000) errors.push(`it may last at most ${STANDING_AUTOMATION_LIMITS.maxDays} days — renew it after that`)
  }
  if (errors.length) return { ok: false, errors }
  return {
    ok: true,
    value: {
      channel: channel as StandingAutomationClass["channel"], purposes, audience: { segment_ids: segmentIds, subscriber_list: subscriberList },
      template_ids: templateIds, senders, max_recipients: maxRecipients,
      effective_from: new Date(from).toISOString(), expires_at: new Date(until).toISOString(),
    },
  }
}

/** The signed body: everything that defines the class and who signed it — NOT the revocation fields (revoking never re-signs). */
function standingPolicySignedBody(p: Omit<StandingAutomationPolicy, "digest" | "revoked_at" | "revoked_by" | "revoke_reason">): string {
  return JSON.stringify([
    ["id", p.id], ["channel", p.channel], ["purposes", uniqSorted(p.purposes)],
    ["audience", { segment_ids: uniqSorted(p.audience?.segment_ids), subscriber_list: p.audience?.subscriber_list === true }],
    ["template_ids", uniqSorted(p.template_ids)], ["senders", uniqSorted(p.senders)], ["max_recipients", Number(p.max_recipients)],
    ["effective_from", p.effective_from], ["expires_at", p.expires_at], ["consent_rule", p.consent_rule],
    ["signed_by", p.signed_by], ["signer_user_type", p.signer_user_type], ["signed_at", p.signed_at],
  ])
}

/** SHA-256 over the signed body (Web Crypto — the same in the server, the edge and the guards). `sha256:<hex>`. */
export async function standingAutomationDigest(p: Omit<StandingAutomationPolicy, "digest" | "revoked_at" | "revoked_by" | "revoke_reason">): Promise<string> {
  const bytes = new TextEncoder().encode(standingPolicySignedBody(p))
  const hash = await globalThis.crypto.subtle.digest("SHA-256", bytes)
  return `sha256:${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")}`
}

/** PURE. The tenant's stored policies (malformed entries are dropped — they authorize nothing). */
export function parseStandingAutomationPolicies(settings: unknown): StandingAutomationPolicy[] {
  const pol = (settings && typeof settings === "object" ? (settings as Record<string, unknown>)[PUBLICATION_APPROVAL_POLICY_KEY] : null) as Record<string, unknown> | null
  const list = pol && Array.isArray(pol[STANDING_AUTOMATION_KEY]) ? (pol[STANDING_AUTOMATION_KEY] as unknown[]) : []
  return list.filter((p): p is StandingAutomationPolicy => {
    const x = p as Partial<StandingAutomationPolicy> | null
    return !!x && typeof x.id === "string" && typeof x.digest === "string" && typeof x.signed_by === "string" && typeof x.signed_at === "string" && Array.isArray(x.purposes) && Array.isArray(x.template_ids) && Array.isArray(x.senders) && !!x.audience
  })
}

/**
 * WHO SIGNS A STANDING AUTOMATION POLICY (wave 159 round QZ pass 11, lane YF — owner ruling OI-P9-7, 2026-12-26: "a standing
 * automation policy is signed by a broker, broker owner or admin seat only. A compliance officer reviews pieces; they do not commit
 * the brokerage to automated sending"). The brokerage roster (ORG_STAFF_ROLES — itself TENANT_ADMIN_USER_TYPES minus team_lead) by
 * NAMED SUBTRACTION of the compliance officer (CLAUDE.md §4: the roster is spread, never copied). A broker admin stays: it is an
 * admin seat of the brokerage. A role GRANT counts only for these roles too (brokerageApprovers reads both halves by the same set).
 * Checked first: no earlier owner ruling lets a compliance officer sign one — OC-4 lets that seat approve and send ONE campaign
 * through a recorded, version-checked compliance write (withComplianceWrite), which is not a standing class authorization.
 */
const STANDING_POLICY_SIGNER_ROLES: ReadonlySet<string> = new Set([...ORG_STAFF_ROLES].filter((r) => r !== "compliance_officer"))

/** The signer seats in words, for the refusal and the decision text — every seat of STANDING_POLICY_SIGNER_ROLES and no other,
 *  in the decision vocabulary (aSeat — one spelling per seat, §6). */
const signerSeatsInWords = (): string => seatListWords(STANDING_POLICY_SIGNER_ROLES)

/** May this person SIGN (and keep signing) a standing policy for this tenant? A seat of STANDING_POLICY_SIGNER_ROLES, or a role
 *  grant of one pinned to this tenant. Fail closed: an unreadable roster says no. Every send re-asks it of the policy's signer
 *  (signerStillPermitted), so a policy or a grant a compliance officer signed before OI-P9-7 stops covering at its next send.
 *  `act: "revoke"` — taking a policy or a grant AWAY commits the brokerage to nothing, so it keeps the whole brokerage roster (the
 *  compliance officer included, as before the ruling); the two revoke doors pass it. */
export async function standingPolicySignerPermitted(client: Db | undefined, brokerageId: string, userId: string, act: "sign" | "revoke" = "sign"): Promise<{ ok: true } | { ok: false; reason: string }> {
  if (!brokerageId || !userId) return { ok: false, reason: "no tenant or no person" }
  const svc = await db(client)
  // N25 (lane AU): a machine never signs a standing policy or a standing grant — and a grant a machine signed stops covering
  // (readMachineGrantFacts re-asks this as signerStillPermitted at every send).
  const machine = await machineDeciderRefusal(svc, userId)
  if (machine) return { ok: false, reason: machine }
  const roster = await brokerageApprovers(svc, brokerageId, act === "revoke" ? ORG_STAFF_ROLES : STANDING_POLICY_SIGNER_ROLES)
  if (!roster.ok) return { ok: false, reason: roster.reason }
  if (roster.ids.includes(userId)) return { ok: true }
  return act === "revoke"
    ? { ok: false, reason: "only a broker, an admin or a compliance officer of the brokerage revokes a standing automation policy" }
    : { ok: false, reason: `only ${signerSeatsInWords()} of the brokerage signs a standing automation policy — a compliance officer reviews pieces and does not commit the brokerage to automated sending` }
}

/** The facts the send door gathered (each READ, permission RE-CHECKED at send time). */
export interface ScheduledSendFacts {
  now: Date
  channel: "email"
  purpose: string | null
  revision: string
  audience: { segmentId: string | null; subscriberList: boolean; handPicked: boolean }
  templateId: string | null
  /** The copy that goes out is exactly the template's (no free-written words). */
  copyFromTemplate: boolean
  /** agents.id of the campaign's agent, or "brokerage". */
  sender: string
  humanApproval: { approverUserId: string | null; actorType: string | null; revision: string | null; stillPermitted: boolean; permissionNote?: string | null } | null
  policies: Array<{ policy: StandingAutomationPolicy; digestMatches: boolean; receiptMatches: boolean; revokedOnLedger: boolean; signerStillPermitted: boolean }>
}

export type ScheduledSendDecision =
  | { decision: "send"; basis: "human_approval"; approverUserId: string; revision: string; maxRecipients: null; reasons: string[] }
  | { decision: "send"; basis: "standing_policy"; policyId: string; policyDigest: string; signerUserId: string; signedAt: string; revision: string; maxRecipients: number; reasons: string[] }
  | { decision: typeof SCHEDULED_SEND_HELD; revision: string; reasons: string[] }

/**
 * PURE. DG-08: may a SCHEDULED send go out, and on whose authority? A person's approval of THIS revision first; else the
 * one standing policy whose class covers this exact send; else HELD_UNAPPROVED with every reason (in plain words).
 */
export function decideScheduledSendAuthority(f: ScheduledSendFacts): ScheduledSendDecision {
  const reasons: string[] = []
  const h = f.humanApproval
  if (!h) reasons.push("no person has approved this campaign")
  else if (!h.approverUserId || h.actorType !== "user") reasons.push("the recorded approval names no person — a scheduler, a system job or a model never approves a send")
  else if (!h.revision) reasons.push("it was approved before its version was recorded, so the approval cannot show it covers what would go out now")
  else if (h.revision !== f.revision) reasons.push("it changed after it was approved (its words, template, audience or sender) — the change needs a new approval")
  else if (!h.stillPermitted) reasons.push(`the person who approved it can no longer approve it${h.permissionNote ? ` (${h.permissionNote})` : ""}`)
  else return { decision: "send", basis: "human_approval", approverUserId: h.approverUserId, revision: f.revision, maxRecipients: null, reasons: [] }

  if (f.policies.length === 0) reasons.push("no standing automation policy is on record")
  const t = f.now.getTime()
  for (const { policy: p, digestMatches, receiptMatches, revokedOnLedger, signerStillPermitted } of f.policies) {
    const why: string[] = []
    if (p.revoked_at || revokedOnLedger) why.push("it was revoked")
    if (!digestMatches) why.push("its stored terms no longer match what was signed")
    if (!receiptMatches) why.push("no signing record matches it")
    if (!signerStillPermitted) why.push(`the person who signed it no longer holds a seat that signs one (${signerSeatsInWords()})`)
    const from = Date.parse(p.effective_from), until = Date.parse(p.expires_at)
    if (!(Number.isFinite(from) && from <= t)) why.push("it is not in force yet")
    if (!(Number.isFinite(until) && until > t)) why.push("it has expired")
    if (p.channel !== f.channel) why.push("it does not cover this channel")
    if (!f.purpose || !p.purposes.includes(f.purpose)) why.push("it does not cover this kind of campaign")
    if (f.audience.handPicked) why.push("a hand-picked recipient list is not a class a standing policy covers")
    else if (f.audience.segmentId ? !p.audience.segment_ids.includes(f.audience.segmentId) : !(f.audience.subscriberList && p.audience.subscriber_list)) why.push("it does not cover this audience")
    if (!f.templateId || !p.template_ids.includes(f.templateId)) why.push("it does not cover this template")
    else if (!f.copyFromTemplate) why.push("the campaign carries free-written copy, which a standing policy never covers")
    if (!p.senders.includes(f.sender)) why.push("it does not cover this sender")
    if (p.consent_rule !== STANDING_AUTOMATION_CONSENT_RULE) why.push("its consent rule is not the platform's")
    if (why.length === 0) {
      return { decision: "send", basis: "standing_policy", policyId: p.id, policyDigest: p.digest, signerUserId: p.signed_by, signedAt: p.signed_at, revision: f.revision, maxRecipients: p.max_recipients, reasons }
    }
    reasons.push(`the standing policy signed ${p.signed_at.slice(0, 10)} does not authorize it: ${why.join("; ")}`)
  }
  return { decision: SCHEDULED_SEND_HELD, revision: f.revision, reasons }
}

// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════
// DELEGATED AUTHORITY BY ACTIVITY DOMAIN — WHO MAY DECIDE, AND WHICH ONE PERSON SHOULD (wave 159 round QZ, lane QA; owner
// directive 2026-12-15 §2 and §13; gates QZ02, QZ03, QZ04, QZ31, QZ33, QZ34). A ROLE IS NOT A PERSON: several people may hold
// it at once, each within their own active scope, and sharing a role never widens anyone's reach.
//
// ONE place answers, for an activity:
//   · WHO MAY decide — DECISION_DOMAINS, the domain → decider table; every seat set is spread from the canonical sets
//     (TENANT_ADMIN_USER_TYPES, ORG_STAFF_ROLES, the finance / commerce / approver tiers), never retyped;
//   · WHICH ONE person should — selectDecisionActor: the people of the tenant whose seat the domain admits, whose membership
//     is ACTIVE and covers the record (organization_members — a revoked membership is no membership), and whose canonical reach
//     covers it (lib/auth/agent-work-oversight.ts resolveAgentWorkListScope / agentWorkInListScope; a lead by the lead rule),
//     ranked assignment → availability → competency → workload, then by id — never "the oldest admin", never the owner by
//     default; an away primary hands to their recorded backup in scope; nobody eligible = a durable escalation row;
//   · that the person STILL may at the moment they act — authorizeDecisionActor re-reads seat, membership and reach on every
//     door, so a revoked or inactive person's queued decision is refused and re-routed (rerouteDecision);
//   · that two people deciding at once produce ONE approval and ONE send — decideWithClaim, the action ledger's idempotency key
//     per artifact REVISION (the machine release takes the same key);
//   · what the AI ISA may do on its own — machine grants: recorded by a person who holds a brokerage approver seat, scoped to
//     purposes / channels / audiences, with a daily cap, a window and a revision, digest-signed with a ledger receipt; the
//     machine never stamps a person's approval, never signs its own grant, and a scheduler is never an approver.
// STORAGE — nothing new: availability, backups and competencies ride organization_members.permissions.decision_coverage (the
// membership the person already holds); machine grants ride brokerage_settings.settings.publication_approval.machine_grants
// beside the standing automation policies; claims, routes and escalations are agent_action_ledger rows written through the
// ledger API (lib/kernel/action-ledger.ts withActionLedger — the one insert).
// ═════════════════════════════════════════════════════════════════════════════════════════════════════════════════

export type DecisionDomain = "routine_message" | "campaign" | "transaction_evidence" | "finance" | "high_risk"

/** Seats that decide ONLY the work assigned to them — an agent's own clients, the contacts and deals assigned to a coordinator
 *  or a human ISA (§13: "do not assign unrelated staff merely because they share a role"). Seat NAMES (users.user_type), not a
 *  roster: the roster is TENANT_ADMIN_USER_TYPES and every set below is spread from it. The AI ISA is no seat — it is a machine
 *  actor that acts only under a machine grant (below). */
const ASSIGNED_WORK_SEATS: ReadonlySet<string> = new Set(["agent", "tc", "isa"])
const minusSeats = (s: Iterable<string>, ...names: string[]): ReadonlySet<string> => new Set([...s].filter((x) => !names.includes(x)))

export interface DecisionDomainRule {
  label: string
  /** Seats that may decide within their own scope. */
  seats: ReadonlySet<string>
  /** Of those, the seats that decide only work assigned to them. */
  assignedOnly: ReadonlySet<string>
  /** Acts of the domain that only `protectedSeats` decide (an empty set = no tenant seat; the platform owner's authorization). */
  protectedActs: readonly string[]
  protectedSeats: ReadonlySet<string>
  /** Plain words for people (the authority inspector). */
  who: string
  protectedRule: string | null
  machine: string
  door: string
}

/** THE DOMAIN → DECIDER TABLE (directive §2). Solo tenant: the owner (their own work) and the admin they authorized (an office
 *  admin seat whose office is the tenant) both decide — the canonical reach says so; no special case is written here. */
export const DECISION_DOMAINS: Record<DecisionDomain, DecisionDomainRule> = {
  routine_message: {
    label: "Routine client messages",
    seats: new Set([...TENANT_ADMIN_USER_TYPES, ...ASSIGNED_WORK_SEATS]),
    assignedOnly: ASSIGNED_WORK_SEATS,
    protectedActs: [], protectedSeats: new Set<string>(),
    who: "The client's assigned agent; a coordinator or inside sales associate assigned to that client; an admin, team lead or compliance officer whose office or team covers the client. Never an unrelated agent.",
    protectedRule: null,
    machine: "The AI ISA may release a low-risk routine message only under a standing grant a broker, the brokerage owner or an admin recorded for that kind of message, channel and audience — and only when consent, quiet hours, the daily cap and the message format all pass. It never records a person's approval.",
    door: "Command Center decision cards and mobile approvals",
  },
  campaign: {
    label: "Tenant, team and office campaigns",
    seats: new Set([...TENANT_ADMIN_USER_TYPES, "agent"]),
    assignedOnly: new Set(["agent"]),
    protectedActs: ["paid_spend"], protectedSeats: TENANT_COMMERCE_ADMIN_USER_TYPES,
    who: "An admin, compliance officer or team lead within their scope, or the owner; an agent within their own work.",
    protectedRule: "Paid spend obligates the brokerage, so only a seat that may commit the brokerage's money approves it.",
    machine: "A standing automation policy a broker, the brokerage owner or an admin signed may send an exact template to an exact audience; it never covers free-written copy.",
    door: "Marketing approval (requireMarketingApprover) and standing automation policies",
  },
  transaction_evidence: {
    label: "Transaction evidence and checklists",
    seats: new Set([...ORG_STAFF_ROLES, "agent", "tc"]),
    assignedOnly: new Set(["agent", "tc"]),
    protectedActs: ["verify"], protectedSeats: new Set(ORG_STAFF_ROLES),
    who: "The deal's assigned agent and coordinator supply, correct and submit; a compliance officer or office admin reviews.",
    protectedRule: "Marking an item verified is an independent review: never by the person who submitted it, never by the agent or coordinator of the deal.",
    machine: "Objectively matching items may auto-pass; the AI never attests a disputed or legally material fact.",
    door: "Deal desk checklist review",
  },
  finance: {
    label: "Finance and reconciliation",
    seats: BROKERAGE_FINANCE_ADMIN_USER_TYPES,
    assignedOnly: new Set<string>(),
    protectedActs: ["payment_destination", "disbursement", "settlement"], protectedSeats: AGENT_ACTION_APPROVER_USER_TYPES,
    who: "A finance admin of the brokerage (an owner, broker or admin; a broker admin within their offices). Team leads and compliance officers read; they do not keep the books.",
    protectedRule: "Where money goes — a payment destination, a disbursement, a settlement — needs an owner, broker or admin with documented authority. Compliance never bypasses it and the Finance Manager never changes it.",
    machine: "The Finance Manager prepares deterministic reconciliations and permitted low-risk corrections; it never changes where money goes.",
    door: "Finance desk",
  },
  high_risk: {
    label: "High-risk platform, security and legal",
    seats: AGENT_ACTION_APPROVER_USER_TYPES,
    assignedOnly: new Set<string>(),
    protectedActs: ["public_release", "shared_state_rule"], protectedSeats: new Set<string>(),
    who: "The existing privileged seat (owner, broker or admin), with separation of duty where the act requires it.",
    protectedRule: "A public release needs the platform owner's explicit authorization, and a state rule every brokerage shares is changed by platform staff — no tenant seat and no AI does either.",
    machine: "The AI prepares evidence and runs only operations it was specifically authorized for; it never acts as a privileged person.",
    door: "Owner-held release",
  },
}

const DECISION_SEAT_WORDS: Record<string, string> = {
  broker_owner: "owner", broker: "broker", admin: "admin", broker_admin: "broker admin", team_lead: "team lead",
  compliance_officer: "compliance officer", agent: "agent", tc: "transaction coordinator", isa: "inside sales associate",
}
const seatWords = (seat: string | null | undefined) => DECISION_SEAT_WORDS[String(seat ?? "")] ?? "staff member"
/** "a team lead", "an agent", "an inside sales associate" — the article a person reads. */
const aSeat = (seat: string | null | undefined) => { const w = seatWords(seat); return `${/^[aeiou]/i.test(w) ? "an" : "a"} ${w}` }
const ACT_WORDS: Record<string, string> = {
  paid_spend: "approve paid spend", verify: "mark an item verified", payment_destination: "change where a payment goes",
  disbursement: "release a disbursement", settlement: "settle funds", public_release: "approve a public release",
  shared_state_rule: "change a state rule every brokerage shares",
}

/** users.status carries no CHECK; these words mean the seat may not act (deleted_at set also means so). */
const INACTIVE_SEAT_STATUSES: ReadonlySet<string> = new Set(["suspended", "inactive", "deactivated", "disabled", "removed", "archived", "terminated"])

/** organization_members.permissions.<this> — a person's own availability, recorded backups and competencies. */
export const DECISION_COVERAGE_KEY = "decision_coverage" as const
/** The ledger actions this section writes (domain.entity.action — action-ledger's naming rule). */
export const DECISION_LEDGER_ACTIONS = {
  execute: "authority.decision.execute",
  route: "authority.decision.route",
  escalate: "authority.decision.escalate",
  /** A person's availability, backups and competencies recorded (setDecisionCoverageAction) — the receipt of what selection ranks by. */
  coverage: "authority.decision_coverage.record",
} as const
/** One decision per artifact REVISION, whoever takes it — a person on a card, or the AI ISA under a machine grant. */
const decisionClaimKey = (kind: string, id: string, revision: string) => `authority:decide:${kind}:${id}:${revision}`

export type DecisionResource =
  | { kind: "client_message"; id: string }
  | { kind: "scope"; officeId?: string | null; teamId?: string | null; ownerAgentId?: string | null; act?: string | null; label?: string | null }

interface MembershipRow { id: string; user_id: string; scope_kind: string | null; location_id: string | null; team_id: string | null; role: string | null; revoked_at: string | null; permissions: unknown }
interface SeatRow { id: string; first_name: string | null; last_name: string | null; user_type: string | null; platform_role?: string | null; status: string | null; deleted_at: string | null; brokerage_id: string | null }

interface DecisionFacts {
  kind: "client_message" | "scope"
  id: string | null
  label: string
  revision: string | null
  status: string | null
  act: string | null
  ownerAgentId: string | null
  ownerUserId: string | null
  ownerName: string
  officeId: string | null
  teamId: string | null
  contactId: string | null
  leadId: string | null
  dealId: string | null
  listingId: string | null
  assignedTcUserId: string | null
  assignedComplianceUserId: string | null
  coveringUserId: string | null
  coverageUntil: string | null
  proposedAt: string | null
  channel: string | null
  audience: string | null
  agentKind: string | null
}

export interface DecisionCandidate {
  userId: string
  name: string
  seat: string
  seatWords: string
  eligible: boolean
  why: string
  assigned: boolean
  available: boolean
  awayUntil: string | null
  competent: boolean
  workload: number
  backups: string[]
  /** The desk standing that made them eligible here (lane QC1's responsibilities) — primary, backup, or none recorded. */
  standing?: "primary" | "backup" | null
  /** THE GENERAL QUESTION ONLY (wave 159 round QZ, fix lane FQ1 — the reviewer: "Who may decide" stated the rule "an admin, team
   *  lead or compliance officer whose office or team covers the client", then listed the office broker and the team lead as "May
   *  not — this kind of decision covers the whole brokerage"). A person refused the WHOLE-brokerage question who decides it inside
   *  their own scope: the part of the brokerage where they do, in words ("clients in their office", "clients of their team's
   *  agents", "their own clients", "clients assigned to them"). Set only when THIS judge, asked about that narrower scope (each office
   *  and team the person's own list scope holds), admits them — never a second rule. `eligible` stays false: the whole-brokerage
   *  pick ("It would go to") is unchanged. Null/absent everywhere else. */
  within?: string | null
}

export interface DecisionSelection {
  ok: true
  domain: DecisionDomain
  resource: { kind: string; id: string | null; label: string; revision: string | null; ownerName: string; officeId: string | null; teamId: string | null }
  decided: DecisionCandidate | null
  reason: string
  backupUsed: boolean
  eligible: DecisionCandidate[]
  excluded: DecisionCandidate[]
  escalated: boolean
  recorded: { kind: "route" | "escalation"; id: string | null } | null
}

const personName = (u: { first_name?: string | null; last_name?: string | null } | null | undefined, fallback = "A team member") =>
  [u?.first_name, u?.last_name].map((s) => String(s ?? "").trim()).filter(Boolean).join(" ") || fallback

/** PURE: strip what never changes what a reader is told — tracking parameters on links and runs of whitespace. An edit that
 *  only does that keeps the approval (EV-AUTH-05); any other edit is SUBSTANTIVE and re-opens it (EV-AUTH-04). */
function normalizeMessageText(s: string | null | undefined): string {
  return String(s ?? "")
    .replace(/([?&])(?:utm_[a-z_]+|fbclid|gclid|msclkid|mc_cid|mc_eid|_hsenc|_hsmi)=[^&\s#)]*/gi, "$1")
    .replace(/\?&+/g, "?").replace(/&{2,}/g, "&").replace(/[?&](?=[\s#)]|$)/g, "")
    .replace(/\s+/g, " ").trim()
}
/** The revision of a routine message — the fingerprint of what the recipient would read (channel, subject, body).
 *  @proofSeam scripts/wave159-qa-guard.ts pins the revision rule directly; its production callers are the approval and machine-release reads in this file. */
export function routineMessageRevision(m: { channel?: string | null; subject?: string | null; body?: string | null }): string {
  return approvalFingerprint({ channel: String(m.channel ?? "portal"), subject: normalizeMessageText(m.subject), body: normalizeMessageText(m.body) })
}

function parseCoverage(rows: MembershipRow[], now: Date): { awayUntil: string | null; backups: string[]; competencies: string[] } {
  let awayUntil: string | null = null
  const backups = new Set<string>(), competencies = new Set<string>()
  for (const r of rows) {
    const perms = r.permissions && typeof r.permissions === "object" ? (r.permissions as Record<string, unknown>) : null
    const c = perms && perms[DECISION_COVERAGE_KEY] && typeof perms[DECISION_COVERAGE_KEY] === "object" ? (perms[DECISION_COVERAGE_KEY] as Record<string, unknown>) : null
    if (!c) continue
    const from = typeof c.away_from === "string" ? Date.parse(c.away_from) : NaN
    const until = typeof c.away_until === "string" ? Date.parse(c.away_until) : NaN
    if (Number.isFinite(until) && until > now.getTime() && (!Number.isFinite(from) || from <= now.getTime())) {
      if (!awayUntil || until > Date.parse(awayUntil)) awayUntil = new Date(until).toISOString()
    }
    for (const b of Array.isArray(c.backup_user_ids) ? c.backup_user_ids : []) if (isUuidLike(b)) backups.add(String(b))
    for (const d of Array.isArray(c.competencies) ? c.competencies : []) if (typeof d === "string" && d) competencies.add(d)
  }
  return { awayUntil, backups: [...backups].sort(), competencies: [...competencies].sort() }
}

/** A person's responsibilities in this tenant: their seat, plus each ACTIVE membership whose role names an assigned-work seat
 *  other than their own (an agent who is also a coordinator for one team). Each is judged in its own scope; they are never
 *  unioned into one wider reach (§13, EV-SCOPE-07). */
function responsibilitiesOf(seat: string, rows: MembershipRow[], held: readonly ResponsibilityHolderRow[] = []): { revoked: boolean; list: Array<{ seat: string; rows: MembershipRow[]; bounded: boolean; note: string }> } {
  const active = rows.filter((r) => !r.revoked_at)
  if (rows.length > 0 && active.length === 0) return { revoked: true, list: [] }
  const extraRole = (r: MembershipRow) => !!r.role && ASSIGNED_WORK_SEATS.has(r.role) && r.role !== seat
  const primaryRows = active.filter((r) => !extraRole(r))
  const primaryBounded = primaryRows.length > 0 && !primaryRows.some((r) => r.scope_kind === "tenant")
  const list = [{ seat, rows: primaryRows, bounded: primaryBounded, note: rows.length === 0 ? "no membership is on record, so the seat's own reach decides" : primaryBounded ? "their membership covers named offices or teams only" : "their membership covers the tenant" }]
  for (const r of active.filter(extraRole)) list.push({ seat: String(r.role), rows: [r], bounded: r.scope_kind !== "tenant", note: `also ${aSeat(r.role)} for ${r.scope_kind === "team" ? "one team" : r.scope_kind === "location" ? "one office" : "the tenant"}` })
  // A DESK DUTY recorded on a membership (lane QC1; read by lib/kernel/resolve-user-office.ts listResponsibilityHolders) for a role other than the seat — an
  // agent who is also the backup coordinator of one office — is one more responsibility, judged in ITS scope only (never
  // unioned with the seat's). A duty already named by the membership's own role column is not counted twice.
  for (const h of held) {
    if (h.role === seat || active.some((r) => r.id === h.membershipId && r.role === h.role)) continue
    const row: MembershipRow = { id: h.membershipId, user_id: h.userId, scope_kind: h.scope, location_id: h.locationId, team_id: h.teamId, role: h.role, revoked_at: null, permissions: null }
    list.push({ seat: h.role, rows: [row], bounded: h.scope !== "tenant", note: `also ${aSeat(h.role)} (${h.standing}) for ${h.scope === "team" ? "one team" : h.scope === "location" ? "one office" : "the tenant"}` })
  }
  return { revoked: false, list }
}
type ResponsibilityHolderRow = import("@/lib/kernel/resolve-user-office").ResponsibilityHolder
/** The standing (primary / backup) a person holds for this seat's desk in a scope that covers the record, or null when no desk
 *  duty is recorded there. Primary wins when they hold both in different scopes that each cover it. */
function standingFor(held: readonly ResponsibilityHolderRow[], seat: string, f: DecisionFacts): "primary" | "backup" | null {
  const covering = held.filter((h) => h.role === seat && (h.scope === "tenant" || (h.scope === "location" && !!h.locationId && h.locationId === f.officeId) || (h.scope === "team" && !!h.teamId && h.teamId === f.teamId)))
  return covering.some((h) => h.standing === "primary") ? "primary" : covering.length ? "backup" : null
}
const membershipCovers = (rows: MembershipRow[], f: DecisionFacts) =>
  rows.some((r) => r.scope_kind === "tenant" || (r.scope_kind === "location" && !!r.location_id && r.location_id === f.officeId) || (r.scope_kind === "team" && !!r.team_id && r.team_id === f.teamId))

interface AuthorityContext {
  svc: Db
  brokerageId: string
  now: Date
  seats: Map<string, SeatRow>
  memberships: Map<string, MembershipRow[]>
  /** Desk duties in force (lane QC1's listResponsibilityHolders), by person — primary / backup per role and scope. */
  holders: Map<string, ResponsibilityHolderRow[]>
  workload: Map<string, number>
  scopes: Map<string, Promise<{ ok: true; scope: import("@/lib/auth/agent-work-oversight").AgentWorkListScope } | { ok: false; error: string }>>
  leads: Map<string, Promise<{ ok: true; reaches: boolean } | { ok: false; error: string }>>
  /** The tenant's AI ISA identity (brokerages.ai_isa_system_user_id) — a MACHINE actor, never a person who decides. */
  machineUserId: string | null
  /** N25 (lane AU): the seats of this roster that ANY tenant names as its AI ISA — machines, whatever seat their row carries. */
  namedMachines: Set<string>
}

async function loadAuthorityContext(svc: Db, brokerageId: string, rule: DecisionDomainRule, now: Date, onlyUserIds?: string[]): Promise<{ ok: true; ctx: AuthorityContext } | { ok: false; reason: string }> {
  // EVERY ROW, PAGED (wave 159 round QZ, fix lane FP1 — independent review A, P2-1/P2-2). These three reads were capped (2,000
  // memberships, 200 seats, 2,000 route rows) and unordered, and PostgREST answers at most its max-rows anyway: past the cap a
  // person's bounding membership, away record or seat silently vanished — the away agent read as available, their recorded backup
  // was not a candidate, and the card went to the wrong person or to nobody. readRosterPages (lib/kernel/resolve-user-team.ts) is
  // the one paged read: ordered by a unique column, to the end, and a refused page refuses the whole selection (fail closed).
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const memRead = await readRosterPages<MembershipRow>((from, to) => {
    let mq = svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, role, revoked_at, permissions").eq("brokerage_id", brokerageId)
    if (onlyUserIds) mq = mq.in("user_id", onlyUserIds)
    return mq.order("id", { ascending: true }).range(from, to)
  })
  if (!memRead.ok) return { ok: false, reason: `the tenant's memberships could not be read (${memRead.error})` }
  const memberships = new Map<string, MembershipRow[]>()
  for (const r of memRead.rows) { if (!r.user_id) continue; const l = memberships.get(r.user_id) ?? []; l.push(r); memberships.set(r.user_id, l) }
  const roleHolders = [...memberships.values()].flat().filter((r) => !r.revoked_at && !!r.role && rule.seats.has(r.role)).map((r) => r.user_id)
  // DESK DUTIES (lane QC1): every holder in force today of a role this kind of decision admits — primary and backup, each in its
  // office / team / tenant scope — through the ONE reader. A refused read refuses the selection (fail closed): a primary
  // coordinator who cannot be seen must never read as "nobody holds that desk".
  const { listResponsibilityHolders } = await import("@/lib/kernel/resolve-user-office")
  const held = await listResponsibilityHolders(svc, brokerageId, { asOf: now.toISOString() })
  if (!held.ok) return { ok: false, reason: `the tenant's desk assignments could not be read (${held.error})` }
  const holders = new Map<string, ResponsibilityHolderRow[]>()
  for (const h of held.holders) {
    if (!rule.seats.has(h.role) || (onlyUserIds && !onlyUserIds.includes(h.userId))) continue
    const l = holders.get(h.userId) ?? []; l.push(h); holders.set(h.userId, l)
    roleHolders.push(h.userId)
  }
  const seatRead = await readRosterPages<SeatRow>((from, to) => {
    const uq = svc.from("users").select("id, first_name, last_name, user_type, platform_role, status, deleted_at, brokerage_id").eq("brokerage_id", brokerageId)
    return (onlyUserIds ? uq.in("id", onlyUserIds) : uq.in("user_type", [...rule.seats])).order("id", { ascending: true }).range(from, to)
  })
  if (!seatRead.ok) return { ok: false, reason: `the tenant's seats could not be read (${seatRead.error})` }
  const seats = new Map<string, SeatRow>(seatRead.rows.map((u) => [u.id, u]))
  const missing = [...new Set(roleHolders)].filter((id) => !seats.has(id))
  if (!onlyUserIds && missing.length) {
    const { data: more, error: moreErr } = await svc.from("users").select("id, first_name, last_name, user_type, platform_role, status, deleted_at, brokerage_id").eq("brokerage_id", brokerageId).in("id", missing)
    if (moreErr) return { ok: false, reason: `the tenant's seats could not be read (${moreErr.message ?? "refused"})` }
    for (const u of (more ?? []) as SeatRow[]) seats.set(u.id, u)
  }
  // THE MACHINE — the AI ISA's own user row may carry a person's seat (an ISA), but it acts only under a recorded standing grant
  // (decideMachineRelease), never as a person on a card. FAIL CLOSED: an unreadable identity refuses the whole selection.
  const { data: brk, error: bErr } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", brokerageId).maybeSingle()
  if (bErr) return { ok: false, reason: `the brokerage's AI ISA identity could not be read (${bErr.message ?? "refused"})` }
  const machineUserId = (brk as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id ?? null
  const named = await namedMachineIds(svc, brokerageId, [...seats.keys()])
  if (!named.ok) return { ok: false, reason: named.reason }
  // WORKLOAD — decisions routed to each person in the last three days (the ledger's own route rows; read, never guessed).
  const since = new Date(now.getTime() - 3 * 86_400_000).toISOString()
  const routed = await readRosterPages<{ detail?: { assignee_user_id?: string } | null }>((from, to) =>
    svc.from("agent_action_ledger").select("id, detail").eq("brokerage_id", brokerageId).eq("action", DECISION_LEDGER_ACTIONS.route).gte("created_at", since).order("id", { ascending: true }).range(from, to))
  if (!routed.ok) return { ok: false, reason: `the decisions already routed could not be read (${routed.error})` }
  const workload = new Map<string, number>()
  for (const r of routed.rows) {
    const a = r.detail?.assignee_user_id
    if (a) workload.set(a, (workload.get(a) ?? 0) + 1)
  }
  return { ok: true, ctx: { svc, brokerageId, now, seats, memberships, holders, workload, scopes: new Map(), leads: new Map(), machineUserId, namedMachines: named.ids } }
}

async function loadMessageFacts(svc: Db, brokerageId: string, messageIds: string[], now: Date): Promise<{ ok: true; facts: Map<string, DecisionFacts> } | { ok: false; reason: string }> {
  const out = new Map<string, DecisionFacts>()
  if (messageIds.length === 0) return { ok: true, facts: out }
  const { data: ms, error } = await svc.from("agent_client_messages")
    .select("id, status, channel, subject, body, audience, agent_kind, proposed_at, recipient_contact_id, recipient_lead_id, entity_type, entity_id")
    .eq("brokerage_id", brokerageId).in("id", messageIds)
  if (error) return { ok: false, reason: `the message could not be read (${error.message ?? "refused"})` }
  const msgs = (ms ?? []) as Array<Record<string, any>>
  const contactIds = [...new Set(msgs.map((m) => m.recipient_contact_id).filter(Boolean))] as string[]
  const listingIds = [...new Set(msgs.filter((m) => m.entity_type === "listing" && m.entity_id).map((m) => m.entity_id))] as string[]
  const dealIds = [...new Set(msgs.filter((m) => m.entity_type === "transaction" && m.entity_id).map((m) => m.entity_id))] as string[]
  const [cRes, lRes, dRes] = await Promise.all([
    contactIds.length ? svc.from("contacts").select("id, agent_id, tc_user_id, compliance_officer_id, team_id, location_id, first_name, last_name").eq("brokerage_id", brokerageId).in("id", contactIds) : Promise.resolve({ data: [], error: null }),
    listingIds.length ? svc.from("listings").select("id, agent_id, team_id, location_id").eq("brokerage_id", brokerageId).in("id", listingIds) : Promise.resolve({ data: [], error: null }),
    dealIds.length ? svc.from("transactions").select("id, agent_id").eq("brokerage_id", brokerageId).in("id", dealIds) : Promise.resolve({ data: [], error: null }),
  ])
  if (cRes.error || lRes.error || dRes.error) return { ok: false, reason: "the client or the record a message is about could not be read" }
  const contacts = new Map(((cRes.data ?? []) as Array<Record<string, any>>).map((c) => [c.id as string, c]))
  const listings = new Map(((lRes.data ?? []) as Array<Record<string, any>>).map((c) => [c.id as string, c]))
  const deals = new Map(((dRes.data ?? []) as Array<Record<string, any>>).map((c) => [c.id as string, c]))
  const ownerAgentOf = (m: Record<string, any>): string | null => {
    const c = m.recipient_contact_id ? contacts.get(m.recipient_contact_id) : null
    if (c?.agent_id) return c.agent_id
    if (m.entity_type === "listing") return listings.get(m.entity_id)?.agent_id ?? null
    if (m.entity_type === "transaction") return deals.get(m.entity_id)?.agent_id ?? null
    return null
  }
  const agentIds = [...new Set(msgs.map(ownerAgentOf).filter(Boolean))] as string[]
  const { data: ag, error: agErr } = agentIds.length
    ? await svc.from("agents").select("id, user_id, team_id, location_id, coverage_until, covering_agent_id").eq("brokerage_id", brokerageId).in("id", agentIds)
    : { data: [], error: null }
  if (agErr) return { ok: false, reason: "the agent who owns a message's client could not be read" }
  const agents = new Map(((ag ?? []) as Array<Record<string, any>>).map((a) => [a.id as string, a]))
  const coverIds = [...new Set([...agents.values()].map((a) => a.covering_agent_id).filter(Boolean))] as string[]
  const { data: cov, error: covErr } = coverIds.length ? await svc.from("agents").select("id, user_id").eq("brokerage_id", brokerageId).in("id", coverIds) : { data: [], error: null }
  if (covErr) return { ok: false, reason: "the covering agent could not be read" }
  const coverUser = new Map(((cov ?? []) as Array<{ id: string; user_id: string | null }>).map((a) => [a.id, a.user_id]))
  const ownerUserIds = [...new Set([...agents.values()].map((a) => a.user_id).filter(Boolean))] as string[]
  const { data: ou, error: ouErr } = ownerUserIds.length ? await svc.from("users").select("id, first_name, last_name, location_id, team_id").eq("brokerage_id", brokerageId).in("id", ownerUserIds) : { data: [], error: null }
  if (ouErr) return { ok: false, reason: "the agent who owns a message's client could not be read" }
  const owners = new Map(((ou ?? []) as Array<Record<string, any>>).map((u) => [u.id as string, u]))
  // The owning agent's team, when the message's own record carries none: the ONE precedence rule (the team they lead →
  // users.team_id → an in-force roster row → agents.team_id), read once per batch and only when needed. It used to be
  // agents.team_id before users.team_id — the reverse of the rule, so a stale agents row put a moved agent's client in the
  // old team's coverage. A refused roster read refuses (fail closed).
  const recordTeamOf = (m: Record<string, any>) => (m.recipient_contact_id ? contacts.get(m.recipient_contact_id)?.team_id : null) ?? (m.entity_type === "listing" ? listings.get(m.entity_id)?.team_id : null) ?? null
  const agentTeam = new Map<string, string | null>()
  if (msgs.some((m) => !recordTeamOf(m) && !!ownerAgentOf(m))) {
    const { resolveTenantAgentTeams } = await import("@/lib/kernel/resolve-user-team")
    const roster = await resolveTenantAgentTeams(svc as never, brokerageId)
    if (!roster.ok) return { ok: false, reason: "the team roster could not be read" }
    for (const x of roster.agents) agentTeam.set(x.agentId, x.teamId)
  }
  const { coverageRedirect } = await import("@/lib/agents/coverage-mode")
  for (const m of msgs) {
    const c = m.recipient_contact_id ? contacts.get(m.recipient_contact_id) ?? null : null
    const agentId = ownerAgentOf(m)
    const a = agentId ? agents.get(agentId) ?? null : null
    const owner = a?.user_id ? owners.get(a.user_id) ?? null : null
    const covering = a ? coverageRedirect({ coveringAgentId: a.covering_agent_id ?? null, coverageUntil: a.coverage_until ?? null }, now) : null
    const listing = m.entity_type === "listing" ? listings.get(m.entity_id) ?? null : null
    const who = c ? personName(c, "a client") : m.recipient_lead_id ? "a lead" : "a client"
    out.set(m.id, {
      kind: "client_message", id: m.id, label: `${m.channel === "sms" ? "A text message" : m.channel === "email" ? "An email" : m.channel === "portal" ? "A portal note" : "A message"} to ${who}`,
      revision: routineMessageRevision(m), status: m.status ?? null, act: null,
      ownerAgentId: agentId, ownerUserId: a?.user_id ?? null, ownerName: owner ? personName(owner, "their agent") : agentId ? "their agent" : "the brokerage",
      officeId: c?.location_id ?? listing?.location_id ?? owner?.location_id ?? a?.location_id ?? null,
      teamId: recordTeamOf(m) ?? (agentId ? agentTeam.get(agentId) ?? null : null),
      contactId: m.recipient_contact_id ?? null, leadId: m.recipient_lead_id ?? null,
      dealId: m.entity_type === "transaction" ? m.entity_id ?? null : null, listingId: m.entity_type === "listing" ? m.entity_id ?? null : null,
      assignedTcUserId: c?.tc_user_id ?? null, assignedComplianceUserId: c?.compliance_officer_id ?? null,
      coveringUserId: covering ? coverUser.get(covering) ?? null : null, coverageUntil: covering ? a?.coverage_until ?? null : null,
      proposedAt: m.proposed_at ?? null, channel: m.channel ?? null, audience: m.audience ?? null, agentKind: m.agent_kind ?? null,
    })
  }
  return { ok: true, facts: out }
}

// The facts of a SCOPE question (an act over an office, a team or an agent's work, with no record behind it). It carries no
// tenant of its own: the tenant is the AuthorityContext every judge reads (loadAuthorityContext(svc, brokerageId, ...) - reachOf
// anchors each row on ctx.brokerageId). The brokerageId parameter that stood here was read by nothing (wave 159 round QZ,
// integration, test:opposite-missing category 4).
function scopeFacts(r: Extract<DecisionResource, { kind: "scope" }>): DecisionFacts {
  return {
    kind: "scope", id: null, label: r.label ?? (r.act ? `A decision to ${ACT_WORDS[r.act] ?? r.act}` : "A decision"), revision: null, status: null, act: r.act ?? null,
    ownerAgentId: r.ownerAgentId ?? null, ownerUserId: null, ownerName: r.ownerAgentId ? "their agent" : "the brokerage",
    officeId: r.officeId ?? null, teamId: r.teamId ?? null, contactId: null, leadId: null, dealId: null, listingId: null,
    assignedTcUserId: null, assignedComplianceUserId: null, coveringUserId: null, coverageUntil: null, proposedAt: null, channel: null, audience: null, agentKind: null,
  }
}

/** Does this person, in this ONE responsibility, reach this record? The canonical reach rule; a lead by the lead rule. */
async function reachOf(ctx: AuthorityContext, userId: string, seat: string, f: DecisionFacts): Promise<{ ok: true; reaches: boolean; assignedRecord: boolean } | { ok: false; error: string }> {
  if (f.leadId && !f.contactId && !f.ownerAgentId) {
    const key = `${userId}|${seat}|lead|${f.leadId}`
    if (!ctx.leads.has(key)) ctx.leads.set(key, (async () => {
      const { resolveLeadVisibility, leadIdInScope } = await import("@/lib/auth/lead-visibility")
      const vis = await resolveLeadVisibility(ctx.svc as any, { userId, userType: seat, brokerageId: ctx.brokerageId } as any)
      if (!vis.allowed) return vis.status === "unresolved" ? { ok: false as const, error: "their lead desk access could not be read" } : { ok: true as const, reaches: false }
      const judged = await leadIdInScope(ctx.svc as any, vis.scope, ctx.brokerageId, f.leadId as string)
      if (!judged.ok && judged.status === "unreadable") return { ok: false as const, error: "the lead could not be read" }
      return { ok: true as const, reaches: judged.ok }
    })())
    const r = await ctx.leads.get(key)!
    return r.ok ? { ok: true, reaches: r.reaches, assignedRecord: false } : r
  }
  const key = `${userId}|${seat}`
  if (!ctx.scopes.has(key)) ctx.scopes.set(key, (async () => {
    const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
    return resolveAgentWorkListScope(ctx.svc as any, { userId, brokerageId: ctx.brokerageId, userType: seat })
  })())
  const s = await ctx.scopes.get(key)!
  if (!s.ok) return { ok: false, error: s.error }
  const { agentWorkInListScope } = await import("@/lib/auth/agent-work-oversight")
  const record = f.contactId ? { kind: "contact" as const, id: f.contactId } : f.dealId ? { kind: "deal" as const, id: f.dealId } : f.listingId ? { kind: "listing" as const, id: f.listingId } : null
  const row = f.ownerAgentId ? { brokerageId: ctx.brokerageId, agentId: f.ownerAgentId, record } : { brokerageId: ctx.brokerageId, teamId: f.teamId, locationId: f.officeId, record }
  const assignedRecord = s.scope.kind === "assigned" && !!record && !!s.scope.assigned &&
    (record.kind === "contact" ? s.scope.assigned.contactIds : record.kind === "deal" ? s.scope.assigned.dealIds : s.scope.assigned.listingIds).includes(record.id)
  return { ok: true, reaches: agentWorkInListScope(s.scope, row), assignedRecord }
}

/** A candidate's reason (written about them, for the inspector's list of people) addressed to the person it is about — the
 *  door's refusal, the card's "why you" and the inspector's "You" line speak to the reader, never of "them". The reasons are
 *  this file's own fixed templates, so the pronouns are the only words that change. */
function secondPerson(why: string): string {
  return why.replace(/\bthey are\b/g, "you are").replace(/\btheirs\b/g, "yours").replace(/\btheir\b/g, "your").replace(/\bthem\b/g, "you").replace(/\bthey\b/g, "you")
}

/** A stored instant as a calendar day in plain words (UTC, the zone it is stored in) — never an ISO string shown to a person. */
function dayWords(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? "a date not on record" : d.toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
}

async function judgeCandidate(ctx: AuthorityContext, domain: DecisionDomain, user: SeatRow, f: DecisionFacts): Promise<DecisionCandidate> {
  const rule = DECISION_DOMAINS[domain]
  const rows = ctx.memberships.get(user.id) ?? []
  const cov = parseCoverage(rows.filter((r) => !r.revoked_at), ctx.now)
  const seat = String(user.user_type ?? "")
  const base: DecisionCandidate = {
    userId: user.id, name: personName(user), seat, seatWords: seatWords(seat), eligible: false, why: "", assigned: false,
    available: !cov.awayUntil, awayUntil: cov.awayUntil, competent: cov.competencies.includes(domain), workload: ctx.workload.get(user.id) ?? 0, backups: cov.backups,
  }
  const no = (why: string): DecisionCandidate => ({ ...base, eligible: false, why })
  if (user.brokerage_id !== ctx.brokerageId) return no("they are not in this brokerage")
  if (ctx.machineUserId && user.id === ctx.machineUserId) return no("this is the AI ISA — a machine acts only under a standing grant a person recorded, never as a person deciding")
  if (ctx.namedMachines.has(user.id)) return no("this is the seat this brokerage names as its AI ISA — a machine never decides as a person")
  // N25 (lane AU): the tenant's NAMED machine above is one machine; a seat whose OWN row is a machine (a non-human platform_role,
  // or the service seat type 'system' — lib/platform/platform-staff-roster.ts isMachineActorSeat) is refused the same way,
  // whatever person's seat it also carries and whether or not a tenant names it.
  if (isMachineActorSeat(user.user_type, user.platform_role)) return no("this is an AI seat — a machine acts only under a standing grant a person recorded, never as a person deciding")
  if (user.deleted_at) return no("their account was removed")
  const status = String(user.status ?? "").toLowerCase()
  if (INACTIVE_SEAT_STATUSES.has(status)) return no(`their account is ${status}`)
  const held = ctx.holders.get(user.id) ?? []
  const resp = responsibilitiesOf(seat, rows, held)
  if (resp.revoked) return no("every membership they held here was revoked")
  // Every responsibility is judged; the refusal a person reads is the one from the responsibility that came CLOSEST (its seat
  // decides this kind of thing and its membership covers the record — so "not assigned to them" outranks "other offices").
  // `scoped` marks a refusal that is about SCOPE alone (the seat decides this kind of thing, the act is not protected, nothing was
  // unreadable) — only those may be answered by the narrower question below (withinOwnScope).
  const reasons: Array<{ why: string; depth: number; scoped: boolean }> = []
  const scopedOnly: Array<(typeof resp.list)[number]> = []
  let current: (typeof resp.list)[number] | null = null
  const refuse = (why: string, depth: number, scoped = false) => { reasons.push({ why, depth, scoped }); if (scoped && current) scopedOnly.push(current) }
  for (const r of resp.list) {
    current = r
    if (!rule.seats.has(r.seat)) { refuse(`${aSeat(r.seat)} does not decide ${rule.label.toLowerCase()}`, 0); continue }
    if (f.act && rule.protectedActs.includes(f.act) && !rule.protectedSeats.has(r.seat)) { refuse(rule.protectedRule ?? `${aSeat(r.seat)} may not ${ACT_WORDS[f.act] ?? f.act}`, 1); continue }
    // A decision that names no office, team or record (the inspector's general question) covers the WHOLE brokerage — said so,
    // rather than "other offices", which read as if the decision belonged to some other office (wave 159 round QZ, lane FA).
    if (r.bounded && !membershipCovers(r.rows, f)) { refuse(isGeneralQuestion(f) ? `as ${aSeat(r.seat)}, their membership covers their own offices or teams only, and this kind of decision covers the whole brokerage` : `as ${aSeat(r.seat)}, their membership covers other offices or teams`, 2, true); continue }
    const covering = !!f.coveringUserId && f.coveringUserId === user.id && r.seat === "agent"
    const reach = covering ? { ok: true as const, reaches: true, assignedRecord: true } : await reachOf(ctx, user.id, r.seat, f)
    if (!reach.ok) { refuse(`as ${aSeat(r.seat)}, ${reach.error.replace(/^Your /, "their ").replace(/\.$/, "")}`, 3); continue }
    if (!reach.reaches) { refuse(rule.assignedOnly.has(r.seat) ? `this ${f.kind === "client_message" ? "client" : "work"} is not assigned to them` : `this ${f.kind === "client_message" ? "client" : "work"} is outside their ${r.seat === "team_lead" ? "team" : "office"}`, 3, true); continue }
    const assigned = covering || (r.seat === "agent" && !!f.ownerUserId && f.ownerUserId === user.id) || reach.assignedRecord ||
      (!!f.assignedTcUserId && f.assignedTcUserId === user.id) || (!!f.assignedComplianceUserId && f.assignedComplianceUserId === user.id)
    if (rule.assignedOnly.has(r.seat) && !assigned) { refuse(`this ${f.kind === "client_message" ? "client" : "work"} is not assigned to them`, 4, true); continue }
    const why = covering ? `they are covering for ${f.ownerName}${f.coverageUntil ? ` until ${dayWords(f.coverageUntil)}` : ""}`
      : assigned ? (r.seat === "agent" ? "it is their own client" : r.seat === "compliance_officer" ? "they are the compliance officer assigned to this client" : `it is assigned to them as ${aSeat(r.seat)}`)
      // The compliance officer reviews the work of the scope the decision names — an office, a team, or (the general question,
      // which names neither) the whole brokerage; never "this office's" in a view that has no office (wave 159 round QZ, lane FA).
      : `as ${aSeat(r.seat)}, ${r.seat === "compliance_officer" ? (f.officeId ? "they review this office's work" : f.teamId ? "they review this team's work" : "they review the whole brokerage's work")
        : f.kind === "client_message" ? (r.seat === "team_lead" ? "this client's agent is on their team" : "this client's office is theirs")
        : r.seat === "team_lead" ? "this team is theirs" : r.bounded ? "this office is theirs" : "the whole brokerage is theirs"}`
    const standing = standingFor(held, r.seat, f)
    return { ...base, eligible: true, assigned, standing, why: r.note && resp.list.length > 1 ? `${why} (${r.note})` : standing ? `${why} (the ${standing} ${seatWords(r.seat)} here)` : why }
  }
  const closest = reasons.reduce<{ why: string; depth: number; scoped: boolean } | null>((best, x) => (!best || x.depth > best.depth ? x : best), null)
  const refused = no(closest?.why ?? "nothing they hold covers this")
  // THE GENERAL QUESTION, refused for scope alone: ask this same judge about the person's own offices and teams (withinOwnScope).
  if (!isGeneralQuestion(f) || !closest?.scoped) return refused
  const within = await withinOwnScope(ctx, domain, user, f, scopedOnly)
  return within ? { ...refused, within: within.words, why: within.why } : refused
}

/** The inspector's GENERAL question — a decision that names no office, team, agent or record: it covers the whole brokerage. */
function isGeneralQuestion(f: DecisionFacts): boolean {
  return f.kind === "scope" && !f.officeId && !f.teamId && !f.ownerAgentId
}

/**
 * WHERE A PERSON REFUSED THE WHOLE-BROKERAGE QUESTION DOES DECIDE (wave 159 round QZ, fix lane FQ1). One judge, asked again: for
 * each responsibility whose seat decides this kind of thing (and whose act, if any, it may take), the person's own office and team
 * ids — their membership rows, and the list scope the canonical resolver gives that seat (resolveAgentWorkListScope, cached on the
 * context with every other reach) — are each put to judgeCandidate as a scope question; the first that admits them names the part
 * of the brokerage they decide. A seat that decides only ASSIGNED work (agent, coordinator, inside sales associate) is admitted by
 * the rule itself for the records assigned to it — the judge refuses that seat a record only when it is not theirs. Nothing here
 * widens a reach: `eligible` stays false, and every card and door still judges the record itself. Six offices and six teams at
 * most (the lens's own bound).
 */
async function withinOwnScope(ctx: AuthorityContext, domain: DecisionDomain, user: SeatRow, f: DecisionFacts, list: ReadonlyArray<{ seat: string; rows: MembershipRow[] }>): Promise<{ words: string; why: string } | null> {
  const rule = DECISION_DOMAINS[domain]
  const message = domain === "routine_message"
  for (const r of list) {
    if (!rule.seats.has(r.seat)) continue
    if (f.act && rule.protectedActs.includes(f.act) && !rule.protectedSeats.has(r.seat)) continue
    if (rule.assignedOnly.has(r.seat)) {
      const words = r.seat === "agent" ? (message ? "their own clients" : "their own work") : (message ? "clients assigned to them" : "work assigned to them")
      return { words, why: `as ${aSeat(r.seat)}, they decide for ${words} (not the whole brokerage)` }
    }
    const key = `${user.id}|${r.seat}`
    if (!ctx.scopes.has(key)) ctx.scopes.set(key, (async () => {
      const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
      return resolveAgentWorkListScope(ctx.svc as any, { userId: user.id, brokerageId: ctx.brokerageId, userType: r.seat })
    })())
    const s = await ctx.scopes.get(key)!
    const teamIds = new Set<string>([...r.rows.filter((m) => m.scope_kind === "team" && m.team_id).map((m) => String(m.team_id)), ...(s.ok ? s.scope.teamIds : [])])
    const officeIds = new Set<string>([...r.rows.filter((m) => m.scope_kind === "location" && m.location_id).map((m) => String(m.location_id)), ...(s.ok ? s.scope.locationIds : [])])
    for (const teamId of [...teamIds].slice(0, 6)) {
      const j = await judgeCandidate(ctx, domain, user, scopeFacts({ kind: "scope", teamId, act: f.act }))
      if (j.eligible) return { words: message ? "clients of their team's agents" : "their team's work", why: `${j.why} (not the whole brokerage)` }
    }
    for (const officeId of [...officeIds].slice(0, 6)) {
      const j = await judgeCandidate(ctx, domain, user, scopeFacts({ kind: "scope", officeId, act: f.act }))
      if (j.eligible) return { words: message ? "clients in their office" : "their office's work", why: `${j.why} (not the whole brokerage)` }
    }
  }
  return null
}

/** PURE: rank eligible people — assignment (the primary holder of the desk before its backup, lane QC1), then availability, then
 *  competency, then workload, then id (stable; never age). */
const STANDING_RANK = { primary: 0, none: 1, backup: 2 } as const
function rankCandidates(list: DecisionCandidate[]): DecisionCandidate[] {
  return [...list].sort((a, b) =>
    Number(b.assigned) - Number(a.assigned) || STANDING_RANK[a.standing ?? "none"] - STANDING_RANK[b.standing ?? "none"] ||
    Number(b.available) - Number(a.available) || Number(b.competent) - Number(a.competent) ||
    a.workload - b.workload || a.userId.localeCompare(b.userId))
}

/** PURE — the ONE reason the ranking put `top` first: the first of rankCandidates' keys on which it beat the runner-up, never a
 *  key on which the two were tied (wave 159 round QZ pass 8, lane VE — the review, office broker: "Why: … the eligible person with
 *  the lightest recent load" when nobody had a recent load and the fixed tie-break order had chosen). */
function pickWhy(ranked: DecisionCandidate[]): string {
  const [top, next] = ranked
  if (!next) return "the only person who may decide it"
  if (top.assigned !== next.assigned) return "assigned to this work"
  if ((top.standing ?? "none") !== (next.standing ?? "none")) return top.standing === "primary" ? "the primary holder of this desk" : "ahead of the desk's recorded backup"
  if (top.available !== next.available) return "available, while the next person who may decide it is away"
  if (top.competent !== next.competent) return "recorded as skilled in this kind of decision"
  if (top.workload !== next.workload) return "the eligible person with the lightest recent load"
  const others = ranked.length - 1
  return `tied with ${others === 1 ? "the other person" : `the ${others} others`} who may decide it on assignment, skill and recent load, so the fixed tie-break order chose them`
}

function pickFrom(ranked: DecisionCandidate[]): { decided: DecisionCandidate | null; reason: string; backupUsed: boolean } {
  if (ranked.length === 0) return { decided: null, reason: "nobody in this brokerage may decide it", backupUsed: false }
  const top = ranked[0]
  if (top.available) {
    return { decided: top, reason: `${top.name} (${top.seatWords}) — ${pickWhy(ranked)}`, backupUsed: false }
  }
  const away = `${top.name} is away${top.awayUntil ? ` until ${dayWords(top.awayUntil)}` : ""}`
  const recorded = top.backups.map((id) => ranked.find((c) => c.userId === id && c.available)).find(Boolean) ?? null
  if (recorded) return { decided: recorded, reason: `${away}; ${recorded.name} (${recorded.seatWords}) is their recorded backup and may decide it`, backupUsed: true }
  const next = ranked.find((c) => c.available) ?? null
  if (next) return { decided: next, reason: `${away}; ${next.name} (${next.seatWords}) may decide it in the same scope`, backupUsed: true }
  return { decided: null, reason: `${away}, and nobody else who may decide it is available`, backupUsed: false }
}

async function judgeAll(ctx: AuthorityContext, domain: DecisionDomain, f: DecisionFacts, excludeUserIds: string[]): Promise<{ eligible: DecisionCandidate[]; excluded: DecisionCandidate[] }> {
  const judged = await Promise.all([...ctx.seats.values()].map((u) => judgeCandidate(ctx, domain, u, f)))
  const eligible: DecisionCandidate[] = [], excluded: DecisionCandidate[] = []
  for (const c of judged) {
    if (excludeUserIds.includes(c.userId)) excluded.push({ ...c, eligible: false, why: c.eligible ? "they could not complete it and it was handed on" : c.why })
    else (c.eligible ? eligible : excluded).push(c)
  }
  return { eligible: rankCandidates(eligible), excluded }
}

/** Record a route (who it was handed to, and why) or an escalation (nobody may) on the ledger — once per artifact revision
 *  and assignee. Never a person picked by default; never a silent drop. */
async function recordRouting(svc: Db, brokerageId: string, f: DecisionFacts, domain: DecisionDomain, pick: { decided: DecisionCandidate | null; reason: string }, excluded: DecisionCandidate[], now: Date): Promise<{ kind: "route" | "escalation"; id: string | null; refused?: string }> {
  if (!f.id || !f.revision) return { kind: pick.decided ? "route" : "escalation", id: null }
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  const escalation = !pick.decided
  const action = escalation ? DECISION_LEDGER_ACTIONS.escalate : DECISION_LEDGER_ACTIONS.route
  let id: string | null = null
  const receipt = await withActionLedger({
    brokerageId, action, actor: { type: "system" },
    subject: { type: f.kind === "client_message" ? "agent_client_message" : f.kind, id: f.id },
    idempotencyKey: `authority:${escalation ? "escalate" : "route"}:${f.kind}:${f.id}:${f.revision}${escalation ? "" : `:${pick.decided!.userId}`}`,
    reasonCode: "STAFF_ALERT", reasonDetail: pick.reason.slice(0, 500),
    detail: {
      domain, revision: f.revision, reason: pick.reason,
      ...(escalation ? { open: true, excluded: excluded.slice(0, 12).map((c) => ({ user_id: c.userId, seat: c.seat, why: c.why })) } : { assignee_user_id: pick.decided!.userId, assignee_seat: pick.decided!.seat }),
    },
  }, async (): Promise<{ ok: boolean; error?: string }> => ({ ok: true }), {
    settle: () => ({ status: "executed", outcome: escalation ? "escalated_no_eligible_person" : "routed" }),
    // A refused claim is NOT a recorded route: say so, never answer it like the replay of a row that exists.
    replay: (claim) => (claim.kind === "refused" ? { ok: false, error: claim.error } : { ok: true }),
  }, { client: svc as any, now })
  if (receipt && receipt.ok === false) {
    console.error(`[approval-authority] the ${escalation ? "escalation" : "route"} could not be recorded:`, receipt.error)
    return { kind: escalation ? "escalation" : "route", id: null, refused: receipt.error ?? "the action ledger refused the record" }
  }
  const { data } = await svc.from("agent_action_ledger").select("id").eq("brokerage_id", brokerageId).eq("idempotency_key", `authority:${escalation ? "escalate" : "route"}:${f.kind}:${f.id}:${f.revision}${escalation ? "" : `:${pick.decided!.userId}`}`).maybeSingle()
  id = (data as { id?: string } | null)?.id ?? null
  return { kind: escalation ? "escalation" : "route", id }
}

/**
 * THE ONE ACTOR SELECTION (§13 "Arbiter selection and continuity"). Given an activity, the people who may decide it — from
 * active scoped memberships and the canonical reach — ranked, with the reason; an away primary hands to their recorded backup
 * in scope; nobody eligible = an escalation. `record: "route"` writes the route (or the escalation) to the ledger; the default
 * only reads (the inspector, the cards). Fail closed: an unreadable fact is a refusal with its reason, never "nobody".
 */
export async function selectDecisionActor(client: Db | undefined, input: { brokerageId: string; domain: DecisionDomain; resource: DecisionResource; now?: Date; excludeUserIds?: string[]; record?: "route" | "none";
  /** Narrow the people to these seats when the work belongs to one kind of person (a moved agent's tasks go to a TEAM LEAD) —
   *  the ranking, the away → recorded-backup hand-off and the reasons are this selection's own, applied to that narrower set. */
  seats?: readonly string[] }): Promise<DecisionSelection | { ok: false; reason: string }> {
  if (!input.brokerageId) return { ok: false, reason: "no tenant" }
  const rule = DECISION_DOMAINS[input.domain]
  if (!rule) return { ok: false, reason: "unknown kind of decision" }
  const svc = await db(client)
  const now = input.now ?? new Date()
  let f: DecisionFacts
  if (input.resource.kind === "client_message") {
    const loaded = await loadMessageFacts(svc, input.brokerageId, [input.resource.id], now)
    if (!loaded.ok) return { ok: false, reason: loaded.reason }
    const got = loaded.facts.get(input.resource.id)
    if (!got) return { ok: false, reason: "this message is not in your brokerage" }
    f = got
  } else f = scopeFacts(input.resource)
  const c = await loadAuthorityContext(svc, input.brokerageId, rule, now)
  if (!c.ok) return { ok: false, reason: c.reason }
  const judged = await judgeAll(c.ctx, input.domain, f, input.excludeUserIds ?? [])
  const seats = input.seats?.length ? new Set(input.seats) : null
  const eligible = seats ? judged.eligible.filter((x) => seats.has(x.seat)) : judged.eligible
  const excluded = seats
    ? [...judged.excluded, ...judged.eligible.filter((x) => !seats.has(x.seat)).map((x) => ({ ...x, eligible: false, why: `this work goes to ${[...seats].map(seatWords).join(" or ")} here` }))]
    : judged.excluded
  const pick = pickFrom(eligible)
  const recorded = input.record === "route" ? await recordRouting(svc, input.brokerageId, f, input.domain, pick, excluded, now) : null
  return {
    ok: true, domain: input.domain,
    resource: { kind: f.kind, id: f.id, label: f.label, revision: f.revision, ownerName: f.ownerName, officeId: f.officeId, teamId: f.teamId },
    decided: pick.decided, reason: pick.reason, backupUsed: pick.backupUsed, eligible, excluded, escalated: !pick.decided, recorded,
  }
}

/**
 * EXECUTION-TIME RE-CHECK (§13: "recheck authority at execution"; "Reject inactive, expired and revoked memberships on every
 * server door"). The SESSION's person, re-read now: seat, active membership covering the record, and canonical reach. The seat
 * is the database's — a role named in a request body is never read here. A refused read refuses.
 */
export async function authorizeDecisionActor(client: Db | undefined, input: { brokerageId: string; userId: string; domain: DecisionDomain; resource: DecisionResource; now?: Date }): Promise<{ ok: true; candidate: DecisionCandidate; revision: string | null; label: string; ownerName: string } | { ok: false; reason: string; unreadable?: boolean }> {
  if (!input.brokerageId || !input.userId) return { ok: false, reason: "your seat could not be confirmed" }
  const svc = await db(client)
  const now = input.now ?? new Date()
  const rule = DECISION_DOMAINS[input.domain]
  let f: DecisionFacts
  if (input.resource.kind === "client_message") {
    const loaded = await loadMessageFacts(svc, input.brokerageId, [input.resource.id], now)
    if (!loaded.ok) return { ok: false, reason: loaded.reason, unreadable: true }
    const got = loaded.facts.get(input.resource.id)
    if (!got) return { ok: false, reason: "this message is not in your brokerage" }
    f = got
  } else f = scopeFacts(input.resource)
  const c = await loadAuthorityContext(svc, input.brokerageId, rule, now, [input.userId])
  if (!c.ok) return { ok: false, reason: c.reason, unreadable: true }
  const me = c.ctx.seats.get(input.userId)
  if (!me) return { ok: false, reason: "your seat is not in this brokerage" }
  const cand = await judgeCandidate(c.ctx, input.domain, me, f)
  if (!cand.eligible) return { ok: false, reason: `you may not decide this — ${secondPerson(cand.why)}` }
  return { ok: true, candidate: cand, revision: f.revision, label: f.label, ownerName: f.ownerName }
}

/** A decision whose person may no longer take it is handed on: the next eligible person in scope (route row), or an escalation.
 *  The earlier route and every receipt stay — the original actor's history is preserved. */
export async function rerouteDecision(client: Db | undefined, input: { brokerageId: string; domain: DecisionDomain; resource: DecisionResource; refusedUserId: string; now?: Date }): Promise<DecisionSelection | { ok: false; reason: string }> {
  return selectDecisionActor(client, { brokerageId: input.brokerageId, domain: input.domain, resource: input.resource, now: input.now, excludeUserIds: [input.refusedUserId], record: "route" })
}

/**
 * ONE SIDE EFFECT UNDER CONCURRENT CLAIMS (§13: "atomically claim the obligation, bind approval to exact revision and actor,
 * use idempotency"). The decision on an artifact revision is claimed on the action ledger's unique idempotency key; the
 * person who wins it runs `run` (the approve / reject); anyone else — another person, or the AI ISA under a grant — is told
 * who holds it and nothing runs. A failed decision frees the key for a later, guarded re-claim (the ledger's own rule).
 * THE ROW SAYS WHO DECIDED (wave 159 Dec 23 round B, lane MN2b — review B P1-3). A re-claim rewrites only status and attempts, so a
 * person who re-claimed the row the AI ISA's attempt left was recorded as the AI ISA (its action, its grant). Now, before `run`, the
 * claimed row is re-read: a PERSON re-claiming a row another decider left makes it theirs (actor, action, reason, detail — the
 * earlier decider kept as `earlier_decider`), counted, or nothing runs; the MACHINE never takes a row a person left ("a person has
 * already acted"). The machine's attempt that does not complete settles `skipped`, never `failed`: it never spends a person's
 * retries toward the ledger's loop stop (LEDGER_FAILURE_LOOP_CAP) and never locks the person out.
 */
export async function decideWithClaim<T extends { ok: boolean }>(client: Db | undefined, input: { brokerageId: string; actor: { type: "user"; userId: string } | { type: "manager"; managerKey: "ai_isa" }; resource: { kind: "client_message"; id: string; revision: string }; verdict: "approve" | "reject"; action?: string; detail?: Record<string, unknown>; now?: Date }, run: () => Promise<T>): Promise<{ ok: true; result: T } | { ok: false; reason: string; held: true }> {
  const svc = await db(client)
  const { withActionLedger, takeOverClaimedAction } = await import("@/lib/kernel/action-ledger")
  const key = decisionClaimKey(input.resource.kind, input.resource.id, input.resource.revision)
  let refusal: string | null = null
  const actor = input.actor
  const action = input.action ?? DECISION_LEDGER_ACTIONS.execute
  const detail = { verdict: input.verdict, revision: input.resource.revision, ...(input.detail ?? {}) }
  const claimIsMine = async (): Promise<boolean> => {
    const { data, error } = await svc.from("agent_action_ledger").select("id, actor_type, actor_user_id, actor_manager_key, action, detail")
      .eq("brokerage_id", input.brokerageId).eq("idempotency_key", key).eq("status", "proposed").maybeSingle()
    const row = data as { id: string; actor_type: string | null; actor_user_id: string | null; actor_manager_key: string | null; action: string | null; detail: Record<string, unknown> | null } | null
    if (error || !row) { refusal = `Nothing was decided — the decision's claim could not be re-read (${error?.message ?? "no row"}).`; return false }
    if (actor.type === "manager") {
      if (row.actor_manager_key === actor.managerKey) return true
      refusal = "A person has already acted on this message — it waits for a person."
      return false
    }
    if (row.actor_type === "user" && row.actor_user_id === actor.userId && !row.actor_manager_key && row.action === action) return true
    // The one ledger writer makes it theirs (lib/kernel/action-ledger.ts takeOverClaimedAction — counted, tenant-pinned).
    const mine = await takeOverClaimedAction({
      id: row.id, brokerageId: input.brokerageId, userId: actor.userId, action, reasonCode: "HUMAN_REQUESTED",
      detail: { ...(row.detail ?? {}), ...detail, earlier_decider: { actor_type: row.actor_type, actor_user_id: row.actor_user_id, actor_manager_key: row.actor_manager_key, action: row.action } },
    }, { client: svc as any, now: input.now })
    if (!mine.ok) { refusal = `Nothing was decided — the decision could not be recorded as yours (${mine.error}).`; return false }
    return true
  }
  if (actor.type === "manager") {
    // The machine never re-claims a decision row a PERSON left (their failed or skipped attempt): it holds before claiming.
    const { data: prior, error: priorErr } = await svc.from("agent_action_ledger").select("actor_manager_key, status")
      .eq("brokerage_id", input.brokerageId).eq("idempotency_key", key).maybeSingle()
    if (priorErr) return { ok: false, held: true, reason: `Nothing was decided — the decision's claim could not be read (${priorErr.message}).` }
    const p = prior as { actor_manager_key?: string | null; status?: string | null } | null
    if (p && p.actor_manager_key !== actor.managerKey) return { ok: false, held: true, reason: `A person has already acted on this message (${p.status ?? "recorded"}) — it waits for a person.` }
  }
  const result = await withActionLedger<T | null>({
    brokerageId: input.brokerageId, action,
    actor: actor.type === "user" ? { type: "user", userId: actor.userId } : { type: "manager", managerKey: actor.managerKey },
    subject: { type: "agent_client_message", id: input.resource.id }, idempotencyKey: key,
    reasonCode: actor.type === "user" ? "HUMAN_REQUESTED" : null, riskClass: "COMMUNICATION",
    detail,
  }, async () => ((await claimIsMine()) ? run() : null), {
    settle: (r) => r && r.ok ? { status: "executed", outcome: input.verdict === "approve" ? "approved" : "rejected" }
      : actor.type === "manager" ? { status: "skipped", outcome: "machine_attempt_not_completed", error: refusal ?? "the machine's release did not complete — the message waits for a person" }
      : { status: "failed", outcome: "decision_failed", error: refusal ?? "the decision did not complete" },
    replay: (claim) => {
      refusal = claim.kind === "replay" ? "This message was already decided."
        : claim.kind === "in_flight" ? "Someone else is deciding this message right now."
        : claim.kind === "unknown" ? "A decision on this message is still settling — nothing more was done."
        : `Nothing was decided — ${claim.kind === "refused" ? claim.error : "the decision could not be claimed"}.`
      return null
    },
  }, { client: svc as any, now: input.now })
  if (refusal || result === null) {
    const { data } = await svc.from("agent_action_ledger").select("actor_user_id, actor_manager_key").eq("brokerage_id", input.brokerageId).eq("idempotency_key", key).maybeSingle()
    const holder = data as { actor_user_id?: string | null; actor_manager_key?: string | null } | null
    let who: string | null = null
    if (holder?.actor_manager_key === "ai_isa") who = "the AI ISA"
    else if (holder?.actor_user_id) {
      const { data: u } = await svc.from("users").select("first_name, last_name").eq("id", holder.actor_user_id).eq("brokerage_id", input.brokerageId).maybeSingle()
      who = u ? personName(u as any) : null
    }
    const base = refusal ?? "Nothing was decided."
    return { ok: false, held: true, reason: who ? `${base.replace(/\.$/, "")} (${who}).` : base }
  }
  return { ok: true, result: result as T }
}

// ─── DECISION CARDS — the one server loader every surface reads (Command Center rail, mobile approvals) ──────────────────────

export interface DecisionCard {
  id: string
  queue: "client_message"
  label: string
  ownerName: string
  /** Why THIS person may act on it (plain words). */
  whyYou: string
  /** Other people who may decide it (names and seats; never contact details). */
  alternates: string[]
  /** Who the selection would hand it to, and why. */
  routedTo: string | null
  deadline: string | null
  overdue: boolean
  nextAction: string
  revision: string | null
}

export interface DecisionCardsForActor {
  ok: true
  seatWords: string
  /** The pending decisions this person may act on (message ids). */
  actionIds: string[]
  cards: Record<string, DecisionCard>
  /** How many pending decisions of the tenant this person may NOT decide (a count only). */
  notYours: number
}

/** Hours after which a pending decision is overdue — the approval SLA's breach line (lib/kernel/approval-sla.ts default). */
const DECISION_DUE_HOURS = 24

/**
 * The SESSION person's decision cards, scoped server-side by membership, tenant, office, team, assignment, the record and the
 * domain rule — the same judge the door applies at execution, so a card is shown only where the door will admit it. Each card
 * says who owns the work, why this person may act, who else may, the deadline and the next action.
 */
export async function listDecisionCardsForActor(client: Db | undefined, session: { userId: string; brokerageId: string }, opts?: { now?: Date; limit?: number; onlyIds?: readonly string[] }): Promise<DecisionCardsForActor | { ok: false; reason: string }> {
  if (!session.userId || !session.brokerageId) return { ok: false, reason: "your seat could not be confirmed" }
  const svc = await db(client)
  const now = opts?.now ?? new Date()
  // `onlyIds`: judge exactly the messages a surface already loaded (the Command Center's queue), so every one it shows is judged;
  // otherwise the tenant's oldest pending messages, up to the limit (mobile approvals).
  if (opts?.onlyIds && opts.onlyIds.length === 0) {
    const { data: meRow, error: meErr } = await svc.from("users").select("user_type").eq("id", session.userId).eq("brokerage_id", session.brokerageId).maybeSingle()
    if (meErr) return { ok: false, reason: "your seat could not be read" }
    if (!meRow) return { ok: false, reason: "your seat is not in this brokerage" }
    return { ok: true, seatWords: seatWords((meRow as { user_type?: string | null }).user_type), actionIds: [], cards: {}, notYours: 0 }
  }
  let pq = svc.from("agent_client_messages").select("id").eq("brokerage_id", session.brokerageId).eq("status", "proposed")
  if (opts?.onlyIds) pq = pq.in("id", [...opts.onlyIds].slice(0, 500))
  const { data: pend, error } = await pq.order("proposed_at", { ascending: true }).limit(opts?.onlyIds ? 500 : opts?.limit ?? 200)
  if (error) return { ok: false, reason: `the pending decisions could not be read (${error.message ?? "refused"})` }
  const ids = ((pend ?? []) as Array<{ id: string }>).map((r) => r.id)
  const rule = DECISION_DOMAINS.routine_message
  const c = await loadAuthorityContext(svc, session.brokerageId, rule, now)
  if (!c.ok) return { ok: false, reason: c.reason }
  const me = c.ctx.seats.get(session.userId) ?? (await (async () => {
    const { data } = await svc.from("users").select("id, first_name, last_name, user_type, platform_role, status, deleted_at, brokerage_id").eq("id", session.userId).eq("brokerage_id", session.brokerageId).maybeSingle()
    return (data as SeatRow | null) ?? null
  })())
  if (!me) return { ok: false, reason: "your seat is not in this brokerage" }
  const loaded = await loadMessageFacts(svc, session.brokerageId, ids, now)
  if (!loaded.ok) return { ok: false, reason: loaded.reason }
  const out: DecisionCardsForActor = { ok: true, seatWords: seatWords(me.user_type), actionIds: [], cards: {}, notYours: 0 }
  for (const id of ids) {
    const f = loaded.facts.get(id)
    if (!f) continue
    const mine = await judgeCandidate(c.ctx, "routine_message", me, f)
    if (!mine.eligible) { out.notYours++; continue }
    const { eligible } = await judgeAll(c.ctx, "routine_message", f, [])
    const pick = pickFrom(eligible)
    const dueAt = f.proposedAt ? new Date(Date.parse(f.proposedAt) + DECISION_DUE_HOURS * 3_600_000) : null
    const overdue = !!dueAt && dueAt.getTime() <= now.getTime()
    out.actionIds.push(id)
    out.cards[id] = {
      id, queue: "client_message", label: f.label, ownerName: f.ownerName,
      whyYou: `You may decide this: ${secondPerson(mine.why)}.`,
      alternates: eligible.filter((e) => e.userId !== me.id).slice(0, 6).map((e) => `${e.name} (${e.seatWords}${e.available ? "" : ", away"})`),
      routedTo: pick.decided ? (pick.decided.userId === me.id ? "You" : `${pick.decided.name} (${pick.decided.seatWords})`) : null,
      deadline: dueAt ? dueAt.toISOString() : null, overdue,
      nextAction: overdue ? "Overdue — approve, edit or reject it now." : pick.decided?.userId === me.id ? "It is routed to you — approve, edit or reject it." : "Approve, edit or reject it, or leave it to the person it is routed to.",
      revision: f.revision,
    }
  }
  return out
}

// ─── OPEN ESCALATIONS — the decisions nobody available may take, for the people who may take them ─────────────────────────

export interface OpenEscalation {
  /** The decision, in words (the card's label). */
  label: string
  ownerName: string
  /** Who it is waiting on — the people who may decide it, with when an away one is back; or that nobody holds a seat for it. */
  waitingOn: string
  /** Why it escalated — the selection's own recorded reason. */
  why: string
  /** Since when, in words ("December 14, 2026 — 31 hours"). */
  since: string
  sinceAt: string
}

/**
 * THE OPEN ESCALATIONS A PERSON MAY ACT ON (wave 159 round QZ, lane QA — the coordinator: "Open escalations have no screen …
 * scoped to the viewer, showing who it is waiting on, why, and since when"). An escalation is the row the one actor selection
 * writes when nobody who may decide a message is available (DECISION_LEDGER_ACTIONS.escalate, recordRouting). It is OPEN while
 * the message is still proposed at the SAME revision and no later route row handed it to someone. It is shown to the viewer only
 * when the decision door's own rule (judgeCandidate) says they may decide that message — an agent never sees another team's or
 * office's, a seat outside the roster sees only its own reach, another tenant sees nothing. Read-only; tenant and person from
 * the SESSION; names and seats only. Fail closed: an unreadable fact refuses, never "none".
 */
export async function listOpenEscalationsForActor(client: Db | undefined, session: { userId: string; brokerageId: string }, opts?: { now?: Date; limit?: number }): Promise<{ ok: true; items: OpenEscalation[]; notYours: number } | { ok: false; reason: string }> {
  if (!session.userId || !session.brokerageId) return { ok: false, reason: "your seat could not be confirmed" }
  const svc = await db(client)
  const now = opts?.now ?? new Date()
  const { data: escRows, error: eErr } = await svc.from("agent_action_ledger").select("subject_id, detail, created_at")
    .eq("brokerage_id", session.brokerageId).eq("action", DECISION_LEDGER_ACTIONS.escalate).eq("subject_type", "agent_client_message")
    .order("created_at", { ascending: false }).limit(500)
  if (eErr) return { ok: false, reason: "the escalations could not be read" }
  const latest = new Map<string, { revision: string | null; reason: string; at: string }>()
  for (const r of (escRows ?? []) as Array<{ subject_id: string | null; detail: Record<string, any> | null; created_at: string | null }>) {
    if (!r.subject_id || !r.created_at || r.detail?.open === false || latest.has(r.subject_id)) continue
    latest.set(r.subject_id, { revision: r.detail?.revision ? String(r.detail.revision) : null, reason: String(r.detail?.reason ?? "nobody who may decide it is available"), at: r.created_at })
  }
  if (latest.size === 0) return { ok: true, items: [], notYours: 0 }
  const ids = [...latest.keys()]
  // A later route row closes it — someone became available and it was handed to them.
  const { data: routes, error: rErr } = await svc.from("agent_action_ledger").select("subject_id, created_at")
    .eq("brokerage_id", session.brokerageId).eq("action", DECISION_LEDGER_ACTIONS.route).in("subject_id", ids).limit(2000)
  if (rErr) return { ok: false, reason: "the routing records could not be read" }
  for (const r of (routes ?? []) as Array<{ subject_id: string | null; created_at: string | null }>) {
    const e = r.subject_id ? latest.get(r.subject_id) : null
    if (e && r.created_at && r.created_at > e.at) latest.delete(r.subject_id!)
  }
  const loaded = await loadMessageFacts(svc, session.brokerageId, [...latest.keys()], now)
  if (!loaded.ok) return { ok: false, reason: loaded.reason }
  const rule = DECISION_DOMAINS.routine_message
  const c = await loadAuthorityContext(svc, session.brokerageId, rule, now)
  if (!c.ok) return { ok: false, reason: c.reason }
  const me = c.ctx.seats.get(session.userId) ?? (await (async () => {
    const { data } = await svc.from("users").select("id, first_name, last_name, user_type, platform_role, status, deleted_at, brokerage_id").eq("id", session.userId).eq("brokerage_id", session.brokerageId).maybeSingle()
    return (data as SeatRow | null) ?? null
  })())
  if (!me) return { ok: false, reason: "your seat is not in this brokerage" }
  const items: OpenEscalation[] = []
  let notYours = 0
  for (const [id, e] of latest) {
    const f = loaded.facts.get(id)
    // Decided (no longer proposed), or edited since (a new revision is a new decision): not open.
    if (!f || f.status !== "proposed" || (e.revision && f.revision && e.revision !== f.revision)) continue
    const mine = await judgeCandidate(c.ctx, "routine_message", me, f)
    if (!mine.eligible) { notYours++; continue }
    const { eligible } = await judgeAll(c.ctx, "routine_message", f, [])
    const people = eligible.slice(0, 4).map((p) => `${p.userId === me.id ? "you" : p.name} (${p.seatWords}${p.available ? "" : p.awayUntil ? `, away until ${dayWords(p.awayUntil)}` : ", away"})`)
    const waitingOn = people.length ? `${people.join(", ")}${eligible.length > 4 ? ` and ${eligible.length - 4} more` : ""}` : "nobody — no one available holds a seat that decides it"
    const hours = Math.max(0, Math.floor((now.getTime() - Date.parse(e.at)) / 3_600_000))
    items.push({
      label: f.label, ownerName: f.ownerName, waitingOn,
      why: e.reason.charAt(0).toUpperCase() + e.reason.slice(1),
      since: `${dayWords(e.at)} — ${hours < 1 ? "less than an hour" : hours === 1 ? "1 hour" : `${hours} hours`}`, sinceAt: e.at,
    })
  }
  items.sort((a, b) => a.sinceAt.localeCompare(b.sinceAt))
  return { ok: true, items: items.slice(0, opts?.limit ?? 50), notYours }
}

// ─── THE AUTHORITY INSPECTOR — read-only: for a chosen activity, who may decide and why (and why not) ─────────────────────

export interface AuthorityInspection {
  ok: true
  domain: DecisionDomain
  label: string
  who: string
  protectedRule: string | null
  /** The protected act asked about, in words (null for the domain's general question). */
  actWords: string | null
  machine: string
  door: string
  resourceLabel: string
  ownerName: string
  /** `within` (the general question only): where the viewer DOES decide it although the whole brokerage is not theirs — the
   *  judge's own answer for their offices and teams (DecisionCandidate.within), addressed to them ("clients in your office"). */
  you: { may: boolean; why: string; within?: string | null }
  decidedBy: string | null
  /** The selection picked THE VIEWER (sel.decided is the session's own user) — so "It would go to" can say "You" rather than the
   *  viewer's own name in the third person (wave 159 round QZ pass 9f, lane WH). Read-only; nothing about who decides changes.
   *  Optional: an older caller omits it (read as false). */
  decidedIsYou?: boolean
  reason: string
  people: Array<{ name: string; seatWords: string; may: boolean; why: string; away: boolean; assigned: boolean; within?: string | null }>
  /** Whose people the list may hold — the viewer's own lens (see inspectorLens). "brokerage": everyone (a tenant-wide seat);
   *  "scoped": the viewer's offices or teams plus the people their decisions escalate to; "withheld": the lens could not be
   *  resolved, so nobody is listed (fail closed). `words` says which, for the reader. Optional: an older caller omits it. */
  lens?: { kind: "brokerage" | "scoped" | "withheld"; words: string }
  /** When the viewer may NOT decide it: the person it goes to, by name and seat, to ask — only when that person is in the
   *  viewer's lens; null otherwise (and whenever the viewer may decide it). */
  askWho?: string | null
  machineGrants: Array<{ purposes: string[]; channels: string[]; audiences: string[]; expiresAt: string; inForce: boolean }>
}

/**
 * THE INSPECTOR'S LENS — whose people a viewer may be shown (wave 159 round QZ, lane FA; the reviewer: "Who may decide → The
 * people, and why" listed every office's and every team's people to an office broker and to a team lead). The lens is the
 * viewer's OWN list scope, resolved from the SESSION by the one resolver every list already uses (resolveAgentWorkListScope —
 * the same lens the command center's page computes): a tenant-wide seat (the owner, an unbounded broker, the compliance
 * officer's read-only tenant view, a team lead whose team IS the tenant) sees everyone; an office broker sees the people of
 * their own office(s), a team lead the people of their own team(s), anyone else themselves — each PLUS the people their
 * decisions escalate to: whoever may decide this kind of decision brokerage-wide, and whoever may decide it for each of their
 * own offices and teams (one judgement — judgeAll — over one context, the same rule the door applies). FAIL CLOSED: a lens that
 * cannot be resolved lists nobody, and says so; it never falls back to the whole roster.
 */
async function inspectorLens(svc: Db, session: { userId: string; brokerageId: string }, userType: string, domain: DecisionDomain, act: string | null, now: Date):
  Promise<{ kind: "brokerage"; words: string } | { kind: "scoped"; ids: Set<string>; words: string } | { kind: "withheld"; words: string }> {
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const s = await resolveAgentWorkListScope(svc as any, { userId: session.userId, brokerageId: session.brokerageId, userType })
  if (!s.ok) return { kind: "withheld", words: `the people are not listed — ${s.error.replace(/\.$/, "").replace(/^Your /, "your ")}` }
  if (s.scope.kind === "tenant") return { kind: "brokerage", words: "everyone in the brokerage" }
  const ids = new Set<string>([session.userId, ...s.scope.userIds])
  const rule = DECISION_DOMAINS[domain]
  const c = await loadAuthorityContext(svc, session.brokerageId, rule, now)
  if (!c.ok) return { kind: "withheld", words: "the people are not listed — who your decisions escalate to could not be read" }
  const questions: Array<Extract<DecisionResource, { kind: "scope" }>> = [
    { kind: "scope", act },
    ...s.scope.locationIds.slice(0, 6).map((officeId) => ({ kind: "scope" as const, officeId, act })),
    ...s.scope.teamIds.slice(0, 6).map((teamId) => ({ kind: "scope" as const, teamId, act })),
  ]
  for (const q of questions) {
    const { eligible } = await judgeAll(c.ctx, domain, scopeFacts(q), [])
    for (const e of eligible) ids.add(e.userId)
  }
  const words = s.scope.kind === "offices" ? "the people in your office and the people its decisions go up to"
    : s.scope.kind === "teams" ? "the people on your team and the people its decisions go up to"
    : "you and the people your decisions go up to"
  return { kind: "scoped", ids, words }
}

/** Tenant from the SESSION; read-only; names and seats only — no contact details, no ids shown to people, no secrets. A seat
 *  outside the tenant roster sees only the decisions in its own reach (it may inspect a message only if it may decide it).
 *  The people listed are the viewer's LENS (inspectorLens) — never another office's or team's people. */
export async function inspectDecisionAuthority(client: Db | undefined, session: { userId: string; brokerageId: string }, input: { domain: DecisionDomain; messageId?: string | null; officeId?: string | null; teamId?: string | null; act?: string | null; now?: Date }): Promise<AuthorityInspection | { ok: false; reason: string }> {
  const rule = DECISION_DOMAINS[input.domain]
  if (!rule) return { ok: false, reason: "unknown kind of decision" }
  const svc = await db(client)
  const now = input.now ?? new Date()
  const { data: meRow, error: meErr } = await svc.from("users").select("id, user_type").eq("id", session.userId).eq("brokerage_id", session.brokerageId).maybeSingle()
  if (meErr) return { ok: false, reason: "your seat could not be read" }
  if (!meRow) return { ok: false, reason: "your seat is not in this brokerage" }
  const roster = TENANT_ADMIN_USER_TYPES.has(String((meRow as { user_type?: string | null }).user_type ?? ""))
  const resource: DecisionResource = input.messageId ? { kind: "client_message", id: input.messageId } : { kind: "scope", officeId: input.officeId ?? null, teamId: input.teamId ?? null, act: input.act ?? null }
  const sel = await selectDecisionActor(svc, { brokerageId: session.brokerageId, domain: input.domain, resource, now })
  if (!sel.ok) return sel
  const all = [...sel.eligible, ...sel.excluded]
  const mine = all.find((c) => c.userId === session.userId)
  const you = mine ? { may: mine.eligible, why: secondPerson(mine.why), within: mine.within ? secondPerson(mine.within) : null } : { may: false, why: `your seat does not decide ${rule.label.toLowerCase()}`, within: null }
  if (!roster && !you.may && input.messageId) return { ok: false, reason: "this decision is outside your reach" }
  const lens = await inspectorLens(svc, session, String((meRow as { user_type?: string | null }).user_type ?? ""), input.domain, input.act ?? null, now)
  const inLens = (c: DecisionCandidate | null | undefined) => !!c && (lens.kind === "brokerage" || (lens.kind === "scoped" && lens.ids.has(c.userId)))
  // A non-roster seat sees who may decide — whole-brokerage or within their own scope (DecisionCandidate.within) — never a refusal.
  const people = (roster ? all : all.filter((c) => c.eligible || !!c.within)).filter((c) => inLens(c))
  // Who it goes to, and why, name a person only when that person is in the viewer's lens (and, after an away hand-off, the away
  // one too) — otherwise the line says only that it sits outside their offices and teams; the decision is still answered.
  const outside = "someone outside your offices and teams"
  const named = lens.kind === "brokerage" || (inLens(sel.decided) && (!sel.backupUsed || inLens(sel.eligible[0])))
  // The standing grants: a refused read is SAID (the page's inspector reports the inspection as refused), never shown as "no grant".
  const { data: st, error: stErr } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", session.brokerageId).maybeSingle()
  if (stErr) return { ok: false, reason: "the standing grants could not be read" }
  const grants = parseMachineGrants((st as { settings?: unknown } | null)?.settings)
  return {
    ok: true, domain: input.domain, label: rule.label, who: rule.who, protectedRule: rule.protectedRule, actWords: input.act ? ACT_WORDS[input.act] ?? null : null, machine: rule.machine, door: rule.door,
    resourceLabel: sel.resource.label, ownerName: sel.resource.ownerName, you,
    decidedBy: sel.decided ? (named ? `${sel.decided.name} (${sel.decided.seatWords})` : outside) : null,
    decidedIsYou: !!sel.decided && sel.decided.userId === session.userId,
    reason: !sel.decided || named ? sel.reason : `it goes to ${outside}`,
    askWho: !you.may && sel.decided && named && sel.decided.userId !== session.userId ? `${sel.decided.name} (${sel.decided.seatWords})` : null,
    people: people.slice(0, 40).map((c) => ({ name: c.name, seatWords: c.seatWords, may: c.eligible, why: c.why, away: !c.available, assigned: c.assigned, within: c.within ?? null })),
    lens: { kind: lens.kind, words: lens.words },
    machineGrants: input.domain === "routine_message" ? grants.map((g) => ({ purposes: g.purposes, channels: g.channels, audiences: g.audiences, expiresAt: g.expires_at, inForce: !g.revoked_at && Date.parse(g.effective_from) <= now.getTime() && Date.parse(g.expires_at) > now.getTime() })) : [],
  }
}

// ─── THE AI ISA AS A MACHINE ACTOR — recorded, scoped standing grants (directive §2: "AI ISA acts under explicit, scoped policy
// grants as a machine actor; never stamps a human approval or self-grants permissions. Record exact artifact revision, policy,
// approver or machine identity, purpose, expires/revokes, receipt.") ────────────────────────────────────────────────────────

/** publication_approval.<this> holds the tenant's machine grants (an array), beside the standing automation policies. */
export const MACHINE_GRANTS_KEY = "machine_grants" as const
export const MACHINE_GRANT_ACTIONS = { record: "authority.machine_grant.record", revoke: "authority.machine_grant.revoke", release: "authority.machine_release.approve", held: "authority.machine_release.hold" } as const
// QA-19 (round QZ, lane AU): the AI ISA's VOICE DROP is a machine message to a client too (lib/voicedrop/orchestrate-voicedrop-send.ts
// asks dispatch.ts autonomyHoldFor before it places one), so a grant names it like any channel. It IS in ROUTINE_AI_ISA_GRANT (owner
// ruling 27, 2026-12-23: voice drops join the AI ISA's routine grant), behind the same per-recipient consent, quiet-hours,
// suppression, inactive-seat and spend checks every AI ISA send passes (the send path enforces them, never the grant).
// 'ai_call' (lane AU follow-up — the AI ISA's outbound CALL): lib/voice/outbound-call-gates.ts runAutonomyGate asks the same
// dispatch.ts autonomyHoldFor before a dial, so a grant names a call like any channel. The spelling is the send vocabulary's own
// (lib/campaigns/channels.ts: the Phone channel's adapterChannel; the live campaign_sequence_steps.channel CHECK; the step
// executor's TCPA_CHANNELS) — never a second word for it. NOT in ROUTINE_AI_ISA_GRANT (ruling 27 covers voice drops only): a call is
// signed for explicitly.
export const MACHINE_GRANT_CHANNELS = ["email", "sms", "portal", "voice_drop", "ai_call"] as const
/** Routine audiences only — a lead is the lead plan's work, never a client message the AI ISA releases for an agent. */
export const MACHINE_GRANT_AUDIENCES = ["buyer", "seller"] as const
export const MACHINE_GRANT_CONSENT_RULE = "per_recipient_consent_quiet_hours_and_suppression_checked_at_release_and_send" as const
export const MACHINE_GRANT_LIMITS = { maxPerDay: 200, maxDays: 180 } as const

export interface MachineGrantClass { machine: "ai_isa"; purposes: string[]; channels: string[]; audiences: string[]; max_per_day: number; effective_from: string; expires_at: string }
export interface MachineGrant extends MachineGrantClass {
  id: string
  revision: number
  machine_user_id: string
  consent_rule: typeof MACHINE_GRANT_CONSENT_RULE
  signed_by: string
  signer_user_type: string
  signed_at: string
  /** The grant this one replaced (same cap and end date): today's releases under it count toward this one's cap. Signed. */
  supersedes?: string
  digest: string
  revoked_at?: string | null
  revoked_by?: string | null
  revoke_reason?: string | null
}

/** PURE. The class a person asks to grant, checked against the bounds — every problem in words. `purposes` are the drafting
 *  managers whose routine messages the AI ISA may release (agent_client_messages.agent_kind). */
export function validateMachineGrantClass(input: Record<string, unknown>, now: Date): { ok: true; value: MachineGrantClass } | { ok: false; errors: string[] } {
  const errors: string[] = []
  if (String(input.machine ?? "ai_isa") !== "ai_isa") errors.push("only the AI ISA acts under a machine grant")
  const purposes = uniqSorted(input.purposes)
  if (purposes.length === 0 || purposes.some((p) => !/^[a-z][a-z_]{2,40}$/.test(p))) errors.push("name the kinds of routine message it covers")
  const channels = uniqSorted(input.channels)
  if (channels.length === 0 || channels.some((c) => !(MACHINE_GRANT_CHANNELS as readonly string[]).includes(c))) errors.push("a grant covers email, text message, portal messages, voice drops or AI calls only")
  const audiences = uniqSorted(input.audiences)
  if (audiences.length === 0 || audiences.some((a) => !(MACHINE_GRANT_AUDIENCES as readonly string[]).includes(a))) errors.push("a grant covers messages to buyer or seller clients only")
  const maxPerDay = Number(input.max_per_day)
  if (!Number.isInteger(maxPerDay) || maxPerDay < 1 || maxPerDay > MACHINE_GRANT_LIMITS.maxPerDay) errors.push(`set a daily cap between 1 and ${MACHINE_GRANT_LIMITS.maxPerDay}`)
  const from = Date.parse(String(input.effective_from ?? "")), until = Date.parse(String(input.expires_at ?? ""))
  if (!Number.isFinite(from) || !Number.isFinite(until)) errors.push("set when it starts and when it expires")
  else {
    if (until <= from) errors.push("it must expire after it starts")
    if (until <= now.getTime()) errors.push("it has already expired")
    if (until - from > MACHINE_GRANT_LIMITS.maxDays * 86_400_000) errors.push(`it may last at most ${MACHINE_GRANT_LIMITS.maxDays} days — renew it after that`)
  }
  if (errors.length) return { ok: false, errors }
  return { ok: true, value: { machine: "ai_isa", purposes, channels, audiences, max_per_day: maxPerDay, effective_from: new Date(from).toISOString(), expires_at: new Date(until).toISOString() } }
}

/** SHA-256 over the signed body (not the revocation fields). `sha256:<hex>`. */
export async function machineGrantDigest(g: Omit<MachineGrant, "digest" | "revoked_at" | "revoked_by" | "revoke_reason">): Promise<string> {
  const body = JSON.stringify([
    ["id", g.id], ["revision", Number(g.revision)], ["machine", g.machine], ["machine_user_id", g.machine_user_id], ["purposes", uniqSorted(g.purposes)],
    ["channels", uniqSorted(g.channels)], ["audiences", uniqSorted(g.audiences)], ["max_per_day", Number(g.max_per_day)],
    ["effective_from", g.effective_from], ["expires_at", g.expires_at], ["consent_rule", g.consent_rule],
    ["signed_by", g.signed_by], ["signer_user_type", g.signer_user_type], ["signed_at", g.signed_at],
    // Only when present, so every grant signed before the link existed still verifies.
    ...(g.supersedes ? [["supersedes", g.supersedes]] : []),
  ])
  const hash = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(body))
  return `sha256:${[...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, "0")).join("")}`
}

/** PURE. The tenant's stored machine grants (malformed entries authorize nothing and are dropped). */
export function parseMachineGrants(settings: unknown): MachineGrant[] {
  const pol = (settings && typeof settings === "object" ? (settings as Record<string, unknown>)[PUBLICATION_APPROVAL_POLICY_KEY] : null) as Record<string, unknown> | null
  const list = pol && Array.isArray(pol[MACHINE_GRANTS_KEY]) ? (pol[MACHINE_GRANTS_KEY] as unknown[]) : []
  return list.filter((g): g is MachineGrant => {
    const x = g as Partial<MachineGrant> | null
    return !!x && typeof x.id === "string" && typeof x.digest === "string" && typeof x.signed_by === "string" && typeof x.machine_user_id === "string" &&
      Array.isArray(x.purposes) && Array.isArray(x.channels) && Array.isArray(x.audiences) && typeof x.effective_from === "string" && typeof x.expires_at === "string"
  })
}

/** PURE. This grant and every grant it replaced, newest first — the ids whose releases count against ITS daily cap (never a second
 *  cap on top). The `supersedes` link is part of the signed digest; a cycle stops at the first repeat. */
function supersededChainIds(grants: ReadonlyArray<Pick<MachineGrant, "id" | "supersedes">>, grantId: string): string[] {
  const chain: string[] = []
  for (let id: string | undefined = grantId; id && !chain.includes(id); id = grants.find((g) => g.id === id)?.supersedes) chain.push(id)
  return chain
}

/** PURE. The routine grant the one-click "add voice drops" action would replace: the newest grant in force that covers ONLY the
 *  routine purposes and lacks voice drop — and none at all while any AI ISA grant in force already covers voice drops. */
export function voiceDropUpgradeCandidate(grants: ReadonlyArray<MachineGrant>, now: Date): MachineGrant | null {
  const t = now.getTime()
  const inForce = grants.filter((g) => !g.revoked_at && Date.parse(g.effective_from) <= t && Date.parse(g.expires_at) > t)
  if (inForce.some((g) => g.purposes.includes("ai_isa") && g.channels.includes("voice_drop"))) return null
  const routine = inForce.filter((g) => g.purposes.length > 0 && g.purposes.every((p) => (ROUTINE_AI_ISA_GRANT.purposes as readonly string[]).includes(p)))
  return routine.sort((a, b) => String(b.signed_at).localeCompare(String(a.signed_at)))[0] ?? null
}

export interface MachineReleaseFacts {
  now: Date
  /** Who is asking: "ai_isa" (the machine), or anything else ("scheduler", "cron", "user", …) — only the machine may. */
  actor: { kind: string }
  /** What the caller asked to write into approved_by — must be nothing: a machine never stamps a person's approval. */
  stampApprovedBy: string | null
  machineUserId: string | null
  message: { status: string | null; channel: string | null; audience: string | null; agentKind: string | null; revision: string; preparedRevision: string | null }
  gates: Array<{ name: "consent" | "quiet_hours" | "format" | "audience"; ok: boolean; why: string }>
  /** Each recorded grant with what judging it needs; `releasedToday` counts this UTC day's releases under it (its daily cap). */
  grants: Array<{ grant: MachineGrant; digestMatches: boolean; receiptMatches: boolean; revokedOnLedger: boolean; signerStillPermitted: boolean; releasedToday: number }>
}
export type MachineReleaseDecision =
  | { decision: "release"; grantId: string; grantDigest: string; grantRevision: number; machineUserId: string; revision: string; reasons: string[] }
  | { decision: "held"; revision: string; reasons: string[] }

/** PURE. May the AI ISA release THIS routine message on its own, and under which recorded grant? Every refusal says why. */
export function decideMachineRelease(f: MachineReleaseFacts): MachineReleaseDecision {
  const held = (reasons: string[]): MachineReleaseDecision => ({ decision: "held", revision: f.message.revision, reasons })
  if (f.actor.kind !== "ai_isa") {
    return held([/sched|cron|job|timer/i.test(f.actor.kind) ? "a scheduler or a timed job is never an approver — it only runs what a person or a recorded grant already decided"
      : "a person decides on the decision card; this door is the AI ISA's, under a recorded grant"])
  }
  if (f.stampApprovedBy) return held(["the AI ISA never records a person's approval — the person field stays empty and the recorded grant is the authority"])
  if (!f.machineUserId) return held(["this brokerage's AI ISA identity is not set up, so nothing it releases could be attributed to it"])
  if (f.message.status !== "proposed") return held(["it is not waiting for a decision"])
  if (f.message.preparedRevision && f.message.preparedRevision !== f.message.revision) return held(["it changed after it was prepared — the change needs a new approval for the new version"])
  const failed = f.gates.filter((g) => !g.ok)
  if (failed.length) return held(failed.map((g) => g.why))
  const reasons: string[] = []
  if (f.grants.length === 0) reasons.push("no standing grant for the AI ISA is on record")
  const t = f.now.getTime()
  for (const { grant: g, digestMatches, receiptMatches, revokedOnLedger, signerStillPermitted, releasedToday } of f.grants) {
    const why: string[] = []
    if (g.revoked_at || revokedOnLedger) why.push("it was revoked")
    if (!digestMatches) why.push("its stored terms no longer match what was signed")
    if (!receiptMatches) why.push("no signing record matches it")
    if (!signerStillPermitted) why.push(`the person who signed it no longer holds a seat that signs one (${signerSeatsInWords()})`)
    if (g.signed_by === f.machineUserId) why.push("the AI ISA cannot grant itself anything")
    if (g.machine_user_id !== f.machineUserId) why.push("it names a different AI ISA identity")
    if (!(Date.parse(g.effective_from) <= t)) why.push("it is not in force yet")
    if (!(Date.parse(g.expires_at) > t)) why.push("it has expired")
    if (!f.message.channel || !g.channels.includes(f.message.channel)) why.push("it does not cover this channel")
    if (!f.message.audience || !g.audiences.includes(f.message.audience)) why.push("it does not cover this audience")
    if (!f.message.agentKind || !g.purposes.includes(f.message.agentKind)) why.push("it does not cover this kind of message")
    if (g.consent_rule !== MACHINE_GRANT_CONSENT_RULE) why.push("its consent rule is not the platform's")
    if (releasedToday >= Number(g.max_per_day)) why.push(`its daily cap of ${g.max_per_day} is reached`)
    if (why.length === 0) return { decision: "release", grantId: g.id, grantDigest: g.digest, grantRevision: Number(g.revision), machineUserId: f.machineUserId, revision: f.message.revision, reasons }
    reasons.push(`the grant signed ${dayWords(String(g.signed_at))} does not cover it: ${why.join("; ")}`)
  }
  return held(reasons)
}

/**
 * THE AI ISA'S RELEASE FACTS — every fact gathered LIVE for decideMachineRelease (the message, the recipient's consent and quiet
 * hours, today's count against each grant's cap, the grants with their signing receipts and revocations, the machine identity).
 * Reads only; the release itself runs through the ONE sender (lib/agents/agent-client-messages.ts releaseClientMessageAsMachine),
 * which takes the same claim key a person's card does. A fact that cannot be read is a HELD gate, never a pass.
 */
export async function gatherMachineReleaseFacts(client: Db | undefined, input: { brokerageId: string; messageId: string; actor: { kind: string }; stampApprovedBy?: string | null; preparedRevision?: string | null; now?: Date }): Promise<{ ok: true; facts: MachineReleaseFacts; message: { agentKind: string | null; revision: string } } | { ok: false; reasons: string[] }> {
  const svc = await db(client)
  const now = input.now ?? new Date()
  if (!input.brokerageId || !input.messageId) return { ok: false, reasons: ["no tenant or no message"] }
  const { data: m, error: mErr } = await svc.from("agent_client_messages").select("id, status, channel, subject, body, audience, agent_kind, recipient_contact_id").eq("id", input.messageId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (mErr) return { ok: false, reasons: [`the message could not be read (${mErr.message ?? "refused"})`] }
  if (!m) return { ok: false, reasons: ["this message is not in this brokerage"] }
  const msg = m as Record<string, any>
  const revision = routineMessageRevision(msg)
  const gates: MachineReleaseFacts["gates"] = []
  // CONSENT and QUIET HOURS — the recipient's own record, read now. Unreadable = held (fail closed).
  let contact: Record<string, any> | null = null
  if (msg.recipient_contact_id) {
    const { data: c, error: cErr } = await svc.from("contacts").select("id, phone, sms_opt_out, email_opt_out, email_unsubscribed, tcpa_consent, dnc_status, agent_id, nurture_status, time_zone, mailing_state, mailing_zip, mailing_address_verified").eq("id", msg.recipient_contact_id).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (cErr) gates.push({ name: "consent", ok: false, why: "the recipient's consent could not be read" })
    contact = (c as Record<string, any> | null) ?? null
  }
  if (!contact && !gates.length) gates.push({ name: "consent", ok: false, why: "the message names no client whose consent could be checked" })
  if (contact) {
    const ch = String(msg.channel ?? "portal")
    if (contact.nurture_status === "withdrawn") gates.push({ name: "consent", ok: false, why: "the client withdrew" })
    else if (ch === "sms" && (contact.sms_opt_out || contact.tcpa_consent !== true)) gates.push({ name: "consent", ok: false, why: "the client has not given text-message consent" })
    else if (ch === "email" && (contact.email_opt_out || contact.email_unsubscribed)) gates.push({ name: "consent", ok: false, why: "the client unsubscribed from email" })
    else if (ch === "voice_drop") {
      const holds = await voiceDropReleaseHolds(svc, input.brokerageId, contact)
      if (holds.length) for (const why of holds) gates.push({ name: "consent", ok: false, why })
      else gates.push({ name: "consent", ok: true, why: "" })
    } else gates.push({ name: "consent", ok: true, why: "" })
    if (ch === "sms" || ch === "voice_drop") {
      // Wave 159 lane TW: judged where the client PROVABLY is (explicit time zone, verified address), else conservatively.
      const { checkQuietHours, recipientLocationEvidence } = await import("@/lib/communication/call-compliance")
      const q = contact.phone ? checkQuietHours(String(contact.phone), now, recipientLocationEvidence(contact)) : null
      if (!q || q.recipientLocalHour === null) gates.push({ name: "quiet_hours", ok: false, why: "the client's local time could not be judged, so quiet hours could not be checked" })
      else gates.push({ name: "quiet_hours", ok: q.allowed, why: q.allowed ? "" : `it is inside the client's quiet hours. ${q.reason}` })
    }
  }
  const body = String(msg.body ?? "")
  const formatOk = body.trim().length > 0 && !/\{\{|\}\}|\[(?:first|last)?_?name\]/i.test(body) && (msg.channel !== "sms" || body.length <= 640)
  gates.push({ name: "format", ok: formatOk, why: formatOk ? "" : "the message is empty, carries an unfilled merge field, or is too long for a text message" })
  gates.push({ name: "audience", ok: (MACHINE_GRANT_AUDIENCES as readonly string[]).includes(String(msg.audience ?? "")), why: "only a message to a buyer or seller client is routine — a lead's touches are the lead plan's" })
  const g = await readMachineGrantFacts(svc, input.brokerageId, now)
  if (!g.ok) return { ok: false, reasons: [g.reason] }
  return {
    ok: true,
    message: { agentKind: msg.agent_kind ?? null, revision },
    facts: {
      now, actor: input.actor, stampApprovedBy: input.stampApprovedBy ?? null, machineUserId: g.machineUserId,
      message: { status: msg.status ?? null, channel: msg.channel ?? null, audience: msg.audience ?? null, agentKind: msg.agent_kind ?? null, revision, preparedRevision: input.preparedRevision ?? null },
      gates, grants: g.grants,
    },
  }
}

/** Why a voice drop to this client would be refused at send, asked at RELEASE with the send path's own READ-ONLY readers, so the
 *  draft waits for a person with its reason instead of failing (lane TR5). Never enforceTCPACompliance: that gate writes logs and
 *  may buy a fresh do-not-call scrub, so a scrub failure is still caught only at send. Every unread fact holds. */
async function voiceDropReleaseHolds(svc: Db, brokerageId: string, contact: Record<string, any>): Promise<string[]> {
  if (!contact.phone) return ["the client has no phone number"]
  const holds: string[] = []
  const phone = String(contact.phone)
  if (contact.tcpa_consent !== true) holds.push("the client has not given the written consent an automated call needs")
  if (contact.dnc_status) holds.push("the client is on a do-not-call list (a fresh do-not-call check also runs when a drop is sent)")
  const { readPromotionalContactDecision } = await import("@/lib/kernel/compliance/require-contact-consent")
  const consent = await readPromotionalContactDecision(svc as any, { brokerageId, contactId: String(contact.id), channel: "voice", promotional: true, artificialVoice: true, phone })
  if (!consent.allowed) holds.push(`no voice consent covers this drop: ${consent.reason}`)
  const { checkSuppression } = await import("@/lib/kernel/compliance/check-suppression")
  const suppression = await checkSuppression({ brokerageId, contactId: String(contact.id), phone, channel: "phone" }, { client: svc })
  if (suppression.suppressed) holds.push(`the number is suppressed: ${suppression.reason ?? "on the suppression list"}`)
  const { sendingSeatRefusal } = await import("@/lib/kernel/seat-usage")
  const seat = await sendingSeatRefusal(svc as any, { brokerageId, agentId: contact.agent_id ?? null })
  if (seat) holds.push(seat)
  return holds
}

/** The tenant's machine grants with what each needs judged — digest, signing receipt, ledger revocation, signer still seated,
 *  today's releases under it — and the tenant's AI ISA identity. One read of each source. */
async function readMachineGrantFacts(svc: Db, brokerageId: string, now: Date): Promise<{ ok: true; machineUserId: string | null; grants: MachineReleaseFacts["grants"] } | { ok: false; reason: string }> {
  const [{ data: st, error: stErr }, { data: br, error: brErr }] = await Promise.all([
    svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle(),
    svc.from("brokerages").select("ai_isa_system_user_id").eq("id", brokerageId).maybeSingle(),
  ])
  if (stErr || brErr) return { ok: false, reason: "the standing grants or the AI ISA identity could not be read" }
  const grants = parseMachineGrants((st as { settings?: unknown } | null)?.settings)
  const machineUserId = ((br as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id) ?? null
  if (grants.length === 0) return { ok: true, machineUserId, grants: [] }
  // THE GRANTS' OWN ROWS, EVERY ONE (wave 159 round QZ, fix lane FP1 — independent review A, P2-1). One unordered read capped at
  // 2,000 rows of all three actions — the tenant's whole history of releases — lost the signing receipt behind older rows (a valid
  // grant read as unreceipted) and, worse, lost today's releases (a spent daily cap read as room left: FAIL OPEN). Now: the signing
  // and revocation receipts OF THESE GRANTS, and today's executed releases UNDER THESE GRANTS, each paged to the end
  // (readRosterPages); a refused page refuses the whole judgement.
  type ReceiptRow = { action: string; status: string; detail: Record<string, any> | null; created_at: string | null; updated_at?: string | null }
  const dayStart = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())
  const grantIds = grants.map((g) => g.id)
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const [signedRead, releasedRead] = await Promise.all([
    readRosterPages<ReceiptRow>((from, to) => svc.from("agent_action_ledger").select("id, action, status, detail, created_at").eq("brokerage_id", brokerageId)
      .in("action", [MACHINE_GRANT_ACTIONS.record, MACHINE_GRANT_ACTIONS.revoke]).in("detail->>grant_id", grantIds).order("id", { ascending: true }).range(from, to)),
    readRosterPages<ReceiptRow>((from, to) => svc.from("agent_action_ledger").select("id, action, status, detail, created_at, updated_at").eq("brokerage_id", brokerageId)
      .eq("action", MACHINE_GRANT_ACTIONS.release).eq("status", "executed").in("detail->>grant_id", grantIds).or(`created_at.gte.${new Date(dayStart).toISOString()},updated_at.gte.${new Date(dayStart).toISOString()}`)
      .order("id", { ascending: true }).range(from, to)),
  ])
  if (!signedRead.ok || !releasedRead.ok) return { ok: false, reason: "the grants' signing records could not be read" }
  const rows: ReceiptRow[] = [...signedRead.rows, ...releasedRead.rows]
  const out: MachineReleaseFacts["grants"] = []
  for (const g of grants) {
    const { digest: _d, revoked_at: _r, revoked_by: _b, revoke_reason: _w, ...signed } = g
    const chain = supersededChainIds(grants, g.id)
    out.push({
      grant: g,
      digestMatches: (await machineGrantDigest(signed)) === g.digest,
      receiptMatches: rows.some((r) => r.action === MACHINE_GRANT_ACTIONS.record && r.status === "executed" && r.detail?.grant_id === g.id && r.detail?.digest === g.digest),
      revokedOnLedger: rows.some((r) => r.action === MACHINE_GRANT_ACTIONS.revoke && r.status === "executed" && r.detail?.grant_id === g.id),
      signerStillPermitted: (await standingPolicySignerPermitted(svc, brokerageId, g.signed_by)).ok,
      // Counted by when each release was CLAIMED or SETTLED (MN2b P1-3): a re-claimed row keeps its first created_at.
      releasedToday: rows.filter((r) => r.action === MACHINE_GRANT_ACTIONS.release && r.status === "executed" && chain.includes(String(r.detail?.grant_id)) && [r.created_at, r.updated_at].some((t) => !!t && Date.parse(String(t)) >= dayStart)).length,
    })
  }
  return { ok: true, machineUserId, grants: out }
}

/**
 * The send path's question (lib/managers/autonomy-gate.ts, asked by lib/providers/dispatch.ts for an AI ISA send to a CLIENT
 * when the tenant recorded no autonomy posture): does a standing grant in force — signed, receipted, not revoked, its signer
 * still seated, under its daily cap — cover the AI ISA's own conversation with a client on this channel? A read that fails says
 * no (fail closed).
 */
export async function machineGrantCoversSend(client: Db | undefined, input: { brokerageId: string; channel: string; purpose?: string; now?: Date; contactId?: string | null; audience?: string | null }): Promise<{ covered: boolean; grantId: string | null; reason: string; maxPerDay?: number | null }> {
  const svc = await db(client)
  const now = input.now ?? new Date()
  const g = await readMachineGrantFacts(svc, input.brokerageId, now)
  if (!g.ok) return { covered: false, grantId: null, reason: g.reason }
  const purpose = input.purpose ?? "ai_isa"
  const t = now.getTime()
  // THE AUDIENCE (wave 159 round QZ, lane QA — the coordinator's "consent, quiet hours, spend, brand, audience"): a grant names the
  // clients it covers. The send names its client (dispatch passes contactId), so the client's side is read here — the tenant's
  // own record, and an unreadable one says no. A caller that names neither keeps the channel-and-purpose question it asked.
  let audience: string | null = input.audience ?? null
  if (!audience && input.contactId) {
    const { data: ct, error: ctErr } = await svc.from("contacts").select("contact_type").eq("id", input.contactId).eq("brokerage_id", input.brokerageId).maybeSingle()
    if (ctErr || !ct) return { covered: false, grantId: null, reason: "the client's record could not be read" }
    audience = machineAudienceFor((ct as { contact_type?: string | null }).contact_type)
  }
  for (const x of g.grants) {
    const gr = x.grant
    if (gr.revoked_at || x.revokedOnLedger || !x.digestMatches || !x.receiptMatches || !x.signerStillPermitted) continue
    if (!g.machineUserId || gr.machine_user_id !== g.machineUserId || gr.signed_by === g.machineUserId) continue
    if (!(Date.parse(gr.effective_from) <= t && Date.parse(gr.expires_at) > t)) continue
    if (!gr.channels.includes(input.channel) || !gr.purposes.includes(purpose) || x.releasedToday >= gr.max_per_day) continue
    if (audience && !gr.audiences.includes(audience)) continue
    return { covered: true, grantId: gr.id, reason: `standing grant signed ${dayWords(gr.signed_at)}`, maxPerDay: Number(gr.max_per_day) }
  }
  return { covered: false, grantId: null, reason: g.grants.length ? "no standing grant in force covers it" : "no standing grant for the AI ISA is on record" }
}

/**
 * THE GRANT'S DAILY CAP, COUNTED AFTER THE RECEIPT IS CLAIMED (wave 159 Dec 23 round B, lane MN2 — independent review A, P2-4).
 * machineGrantCoversSend and decideMachineRelease read today's EXECUTED releases and then a release was written: N sends at once
 * all read the same count and all went, past the signed max_per_day. Now every release under a grant first claims its receipt
 * (withActionLedger inserts it 'proposed' before the work runs — lib/providers/dispatch.ts for a send, decideWithClaim for a held
 * draft), and only THEN asks this: today's releases under the grant, executed AND still in flight — its own claim included — must
 * not exceed max_per_day. Insert-then-count is the reservation rule the Telephone number cap already uses
 * (lib/billing/phone-plan-resolve.ts readTelephoneSpend counting in-flight number claims): each claim's count is read after its
 * own insert committed, so of two concurrent claims the later reader always sees both — the cap is never exceeded. At the edge,
 * two claims racing for the last slot can BOTH see the other and both be held (the cap under-filled for that moment, never
 * over-filled); a held claim settles skipped / failed and stops counting. A stale 'proposed' claim keeps its slot for the day.
 * COUNTED BY WHEN EACH RELEASE WAS CLAIMED OR SETTLED (lane MN2b — review B P1-3): a re-claim (lib/kernel/action-ledger.ts
 * rereadWinner) rewrites status, attempts and updated_at but keeps the row's first created_at, so a release held yesterday and
 * re-claimed today was never counted today — a backlog went out above max_per_day. A row claimed or settled today counts today.
 * FAIL CLOSED: an unreadable count, or a cap that is not a positive number, holds.
 */
export async function machineGrantReleaseWithinCap(client: Db | undefined, input: { brokerageId: string; grantId: string; maxPerDay: number | null | undefined; now?: Date }): Promise<{ ok: true; counted: number } | { ok: false; reason: string; counted: number | null }> {
  const max = Number(input.maxPerDay)
  if (!Number.isFinite(max) || max < 1) return { ok: false, reason: "the standing grant's daily cap could not be read", counted: null }
  const svc = await db(client)
  const now = input.now ?? new Date()
  const dayStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString()
  // A grant that replaced another shares its day: releases under every grant in its chain count. Unread = held.
  const { data: st, error: stErr } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", input.brokerageId).maybeSingle()
  if (stErr) return { ok: false, reason: "today's releases under the standing grant could not be counted", counted: null }
  const chain = supersededChainIds(parseMachineGrants((st as { settings?: unknown } | null)?.settings), input.grantId)
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const read = await readRosterPages<{ id: string; status: string; detail: Record<string, unknown> | null; created_at: string | null }>((from, to) => svc.from("agent_action_ledger")
    .select("id, status, detail, created_at").eq("brokerage_id", input.brokerageId).eq("action", MACHINE_GRANT_ACTIONS.release)
    .in("status", ["proposed", "executed"]).in("detail->>grant_id", chain).or(`created_at.gte.${dayStart},updated_at.gte.${dayStart}`)
    .order("id", { ascending: true }).range(from, to))
  if (!read.ok) return { ok: false, reason: "today's releases under the standing grant could not be counted", counted: null }
  const counted = read.rows.filter((r) => (r.status === "proposed" || r.status === "executed") && chain.includes(String(r.detail?.grant_id))).length
  if (counted > max) return { ok: false, reason: `the standing grant's daily cap of ${max} is reached`, counted }
  return { ok: true, counted }
}

/** PURE. The client side an AI ISA message to a contact is for — the convention its contact engine writes a held draft with
 *  (app/actions/ai-isa/engage-contact.ts `journeyType`: a seller is a seller; everyone else is addressed as a buyer). */
function machineAudienceFor(contactType: string | null | undefined): "buyer" | "seller" {
  return contactType === "seller" ? "seller" : "buyer"
}

/** THE ONE-CLICK STANDING POLICY for routine AI ISA messages (the coordinator: "authorized roles see a one-click 'grant a standing
 *  policy for routine AI ISA messages' action that records a real grant"). Only the CLASS is preset here — the AI ISA's own
 *  messages to buyer and seller clients by email, text, the portal and voice drop (owner ruling 27, 2026-12-23), a daily cap counted
 *  across those channels together, a 90-day window. A grant stores its own channels by value, so one recorded before ruling 27 is not
 *  widened: it keeps the channels its signer saw. It is recorded through the
 *  same door as any grant (app/actions/command-center.ts recordMachineGrantAction): a person whose seat may sign, never the
 *  machine, digest-signed with a ledger receipt. Nothing records it automatically — and the tenant's AI ISA on/off switch is not
 *  a grant (lib/ai-isa/resolve-isa-settings.ts readAiIsaSwitch answers a different question). */
export const ROUTINE_AI_ISA_GRANT = { purposes: ["ai_isa"], channels: ["email", "sms", "portal", "voice_drop"], audiences: ["buyer", "seller"], maxPerDay: 50, days: 90 } as const

/**
 * MAY THIS PERSON SIGN A STANDING GRANT FOR THE AI ISA? (wave 159 round QZ, fix lane FQ1 — the reviewer: the office broker was
 * refused a routine decision for the whole brokerage, then offered "Grant a standing policy for routine AI ISA messages" for every
 * buyer and seller client — a wider power than the one just refused.) A grant names no office or team: it covers every client of
 * the tenant. So its signer must (1) hold a signer seat (standingPolicySignerPermitted — a broker, the brokerage owner or an admin;
 * never a compliance officer, owner ruling OI-P9-7), AND (2) be admitted by THE ONE
 * JUDGE to decide routine client messages for the WHOLE brokerage (authorizeDecisionActor on the general question). An office
 * broker or a team lead decides inside their own office or team, so they never sign a grant wider than that. Fail closed: a read
 * that fails says no. The offer (loadAuthorityControls) and the record door (recordMachineGrantAction) ask this; revoking a grant
 * only narrows what the machine may do, so it keeps the whole roster (standingPolicySignerPermitted with act "revoke").
 */
export async function machineGrantSignerPermitted(client: Db | undefined, brokerageId: string, userId: string, now?: Date): Promise<{ ok: true } | { ok: false; reason: string }> {
  const svc = await db(client)
  const seat = await standingPolicySignerPermitted(svc, brokerageId, userId)
  if (!seat.ok) return seat
  const whole = await authorizeDecisionActor(svc, { brokerageId, userId, domain: "routine_message", resource: { kind: "scope" }, now })
  if (!whole.ok) return { ok: false, reason: `a standing grant covers every client of the brokerage, and ${whole.unreadable ? `your reach could not be read (${whole.reason})` : whole.reason.replace(/^you may not decide this — /, "routine client messages across the whole brokerage are not yours to decide: ")}` }
  return { ok: true }
}

// ─── THE CONTROLS — what a person may RECORD here: their own availability and backups, and (an approver seat) the AI ISA's grants

/** The kinds of routine message a standing grant may cover, in the words a person picks from (the drafting manager's key is the
 *  form value only, never shown). `ai_isa` is the AI ISA's OWN conversation with a client (the send path, machineGrantCoversSend). */
export const MACHINE_GRANT_PURPOSE_CHOICES: ReadonlyArray<{ key: string; label: string }> = [
  { key: "ai_isa", label: "The AI ISA's own messages to clients" },
  { key: "deal_coordinator", label: "Deal updates" },
  { key: "listing_concierge", label: "Listing updates" },
  { key: "shopping_agent", label: "Home-search updates" },
  { key: "sphere_of_influence", label: "Past-client check-ins" },
]

export interface AuthorityControlsView {
  ok: true
  /** What THIS person last recorded about themselves (the raw record — a window that has ended still shows, so it can be cleared). */
  me: { awayFrom: string | null; awayUntil: string | null; backupUserIds: string[]; competencies: string[] }
  /** People who may stand in as a backup: active seats of this tenant that decide routine client messages — never the AI ISA,
   *  never the person themselves. Whether a backup may decide a given item is still judged per item (a backup never widens reach). */
  backupChoices: Array<{ userId: string; name: string; seatWords: string }>
  domains: Array<{ key: string; label: string }>
  /** Whether this person may record a standing grant for the AI ISA (machineGrantSignerPermitted — an approver seat whose routine
   *  reach is the whole brokerage); the one-click offer and the form are drawn only when it is true. */
  maySignGrants: boolean
  grants: Array<{ id: string; purposes: string[]; channels: string[]; audiences: string[]; maxPerDay: number; effectiveFrom: string; expiresAt: string; inForce: boolean; revoked: boolean }>
  purposeChoices: ReadonlyArray<{ key: string; label: string }>
  /** The one-click standing policy's class (ROUTINE_AI_ISA_GRANT) — offered only where maySignGrants; the door re-checks. */
  routineGrant: { purposes: string[]; channels: string[]; audiences: string[]; maxPerDay: number; days: number }
  /** Whether a grant in force already covers the AI ISA's own messages to clients (the one-click offer then says so instead). */
  routineCovered: boolean
  /** The routine grant in force that lacks voice drops (voiceDropUpgradeCandidate), or null. Everyone is told what it covers;
   *  only maySignGrants is offered the one action that replaces it. */
  voiceDropGap: { grantId: string; channels: string[]; maxPerDay: number; expiresAt: string } | null
}

/** Tenant and person from the SESSION. Read-only. FAIL CLOSED: a read that fails returns the refusal, never an empty form that
 *  would read as "nothing recorded". */
export async function loadAuthorityControls(client: Db | undefined, session: { userId: string; brokerageId: string }, opts?: { now?: Date }): Promise<AuthorityControlsView | { ok: false; reason: string }> {
  if (!session.userId || !session.brokerageId) return { ok: false, reason: "your seat could not be confirmed" }
  const svc = await db(client)
  const now = opts?.now ?? new Date()
  const { data: mine, error: mErr } = await svc.from("organization_members").select("permissions").eq("brokerage_id", session.brokerageId).eq("user_id", session.userId).is("revoked_at", null)
  if (mErr) return { ok: false, reason: "your memberships could not be read" }
  let rec: Record<string, unknown> | null = null
  for (const r of (mine ?? []) as Array<{ permissions?: unknown }>) {
    const p = r.permissions && typeof r.permissions === "object" && !Array.isArray(r.permissions) ? (r.permissions as Record<string, unknown>) : null
    const c = p && p[DECISION_COVERAGE_KEY] && typeof p[DECISION_COVERAGE_KEY] === "object" ? (p[DECISION_COVERAGE_KEY] as Record<string, unknown>) : null
    if (c && (!rec || String(c.set_at ?? "") > String(rec.set_at ?? ""))) rec = c
  }
  const { data: brk, error: bErr } = await svc.from("brokerages").select("ai_isa_system_user_id").eq("id", session.brokerageId).maybeSingle()
  if (bErr) return { ok: false, reason: "the brokerage's AI ISA identity could not be read" }
  const machineUserId = (brk as { ai_isa_system_user_id?: string | null } | null)?.ai_isa_system_user_id ?? null
  // EVERY seat that may decide (wave 159 round QZ, fix lane FP1 — review A, P2-2): this read stopped at 200 unordered rows, so in a
  // larger brokerage the person's own team lead could be missing from the choices. Paged to the end; a refused page refuses.
  const { readRosterPages } = await import("@/lib/kernel/resolve-user-team")
  const people = await readRosterPages<SeatRow>((from, to) => svc.from("users").select("id, first_name, last_name, user_type, platform_role, status, deleted_at").eq("brokerage_id", session.brokerageId)
    .in("user_type", [...DECISION_DOMAINS.routine_message.seats]).order("id", { ascending: true }).range(from, to))
  if (!people.ok) return { ok: false, reason: "the people of your brokerage could not be read" }
  const named = await namedMachineIds(svc, session.brokerageId, people.rows.map((u) => u.id))
  if (!named.ok) return { ok: false, reason: named.reason }
  const backupChoices = people.rows
    // N25 (lane AU): no AI seat is offered as a backup — the machine this tenant names, and any seat whose own row is a machine.
    .filter((u) => u.id !== session.userId && u.id !== machineUserId && !named.ids.has(u.id) && !isMachineActorSeat(u.user_type, u.platform_role) && !u.deleted_at && !INACTIVE_SEAT_STATUSES.has(String(u.status ?? "").toLowerCase()))
    .map((u) => ({ userId: u.id, name: personName(u), seatWords: seatWords(u.user_type) }))
    .sort((a, b) => a.name.localeCompare(b.name))
  // The offer and the record door ask the SAME question (machineGrantSignerPermitted): an approver seat whose routine reach is the
  // whole brokerage — never an office broker offered a grant for every client after being refused the brokerage-wide decision.
  const signer = await machineGrantSignerPermitted(svc, session.brokerageId, session.userId, now)
  const { data: st, error: stErr } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", session.brokerageId).maybeSingle()
  if (stErr) return { ok: false, reason: "the brokerage's settings could not be read" }
  const t = now.getTime()
  const stored = parseMachineGrants((st as { settings?: unknown } | null)?.settings)
  const lacking = voiceDropUpgradeCandidate(stored, now)
  const grants = stored.map((g) => ({
    id: g.id, purposes: g.purposes, channels: g.channels, audiences: g.audiences, maxPerDay: g.max_per_day, effectiveFrom: g.effective_from, expiresAt: g.expires_at,
    revoked: !!g.revoked_at, inForce: !g.revoked_at && Date.parse(g.effective_from) <= t && Date.parse(g.expires_at) > t,
  }))
  const arr = (v: unknown) => (Array.isArray(v) ? v.map(String) : [])
  return {
    ok: true,
    me: { awayFrom: typeof rec?.away_from === "string" ? rec.away_from : null, awayUntil: typeof rec?.away_until === "string" ? rec.away_until : null, backupUserIds: arr(rec?.backup_user_ids), competencies: arr(rec?.competencies) },
    backupChoices, domains: (Object.keys(DECISION_DOMAINS) as DecisionDomain[]).map((k) => ({ key: k, label: DECISION_DOMAINS[k].label })),
    maySignGrants: signer.ok, grants, purposeChoices: MACHINE_GRANT_PURPOSE_CHOICES,
    routineGrant: { purposes: [...ROUTINE_AI_ISA_GRANT.purposes], channels: [...ROUTINE_AI_ISA_GRANT.channels], audiences: [...ROUTINE_AI_ISA_GRANT.audiences], maxPerDay: ROUTINE_AI_ISA_GRANT.maxPerDay, days: ROUTINE_AI_ISA_GRANT.days },
    routineCovered: grants.some((g) => g.inForce && g.purposes.includes("ai_isa")),
    voiceDropGap: lacking ? { grantId: lacking.id, channels: lacking.channels, maxPerDay: lacking.max_per_day, expiresAt: lacking.expires_at } : null,
  }
}

/**
 * IS THIS ONE OF THE PIECES THE ONE FUNCTION DECIDES? (wave 159 round QZ pass 11, lane YM — item 4: each door kept its own copy of
 * the list: the admin console's CONSOLE_PIECE_KIND map and the Campaign Center's channel map). A door asks this with its own kind
 * name — the console's asset kind, the Campaign Center's channel — and the answer narrows it to the piece kind, from
 * CONTENT_PIECE_KINDS alone. A Campaign Center `ad` (an ad_campaigns row) is not the `ad_creative` piece and is not admitted.
 */
export function isContentPieceKind(kind: string | null | undefined): kind is ContentPieceKind {
  return (CONTENT_PIECE_KINDS as readonly string[]).includes(String(kind ?? ""))
}

// ─────────────────────────────────────────────────────────────────────────────
// AD SPEND SOMEBODY ELSE PAYS FOR (OI-W160-12). On an agent- or team-paid campaign only the payer releases spend; anybody who
// may approve ad actions may PAUSE it, and nothing else.

/** Who alone releases this campaign's spend; null = the tenant's own money. Throws when it cannot be read: nobody releases on a guess. */
export async function adSpendReleaser(client: Db | undefined, brokerageId: string, campaignId: string): Promise<{ releaseUserId: string | null; waitsFor: string; campaignName?: string } | null> {
  const svc = await db(client)
  const { data, error } = await svc.from("ad_campaigns").select("campaign_name, targeting_config").eq("brokerage_id", brokerageId).eq("id", campaignId).maybeSingle()
  if (error || !data) throw new Error(`who pays for this ad could not be read (${error?.message ?? "no such campaign"})`)
  const c = data as { campaign_name?: string | null; targeting_config?: { payer?: { owner_type?: string; owner_id?: string } | null } | null }
  const { adSpendCounts } = await import("@/lib/lead-assignment/paid-source-owner")
  if (adSpendCounts(c.targeting_config, null)) return null
  const { resolvePlanTier } = await import("@/lib/billing/plan-tier")
  if (adSpendCounts(c.targeting_config, await resolvePlanTier(svc as never, brokerageId))) return null
  const payer = c.targeting_config!.payer!
  let releaseUserId = payer.owner_type === "agent" ? payer.owner_id ?? null : null
  if (payer.owner_type === "team") {
    const team = await svc.from("teams").select("team_lead_id").eq("brokerage_id", brokerageId).eq("id", payer.owner_id ?? "").maybeSingle()
    if (team.error) throw new Error(`the paying team could not be read (${team.error.message})`)
    releaseUserId = (team.data as { team_lead_id?: string | null } | null)?.team_lead_id ?? null
  }
  return { releaseUserId, waitsFor: payer.owner_type === "team" ? "your team lead" : "the agent who pays", campaignName: c.campaign_name ?? undefined }
}

/** May this person run this queued ad action? null = not another payer's money (the ordinary approver seats decide). */
export async function adPayerVerdict(client: Db | undefined, input: { actionId: string; userId: string; brokerageId?: string }): Promise<{ ok: true } | { ok: false; reason: string } | null> {
  const svc = await db(client)
  const q = svc.from("ad_manager_actions").select("brokerage_id, action_type, action_input").eq("id", input.actionId)
  const { data, error } = await (input.brokerageId ? q.eq("brokerage_id", input.brokerageId) : q).maybeSingle()
  if (error) return { ok: false, reason: `the request could not be read (${error.message})` }
  const row = data as { brokerage_id: string; action_type: string; action_input?: { campaign_id?: string } | null } | null
  if (!row?.action_input?.campaign_id || row.action_type === "pause_ad_campaign") return null
  let who: Awaited<ReturnType<typeof adSpendReleaser>>
  try { who = await adSpendReleaser(svc, row.brokerage_id, row.action_input.campaign_id) } catch (e) { return { ok: false, reason: (e as Error).message } }
  if (!who) return null
  if (who.releaseUserId && who.releaseUserId === input.userId) return { ok: true }
  return { ok: false, reason: `only ${who.waitsFor} can approve or reject spend on this ad, because they pay for it; you may pause it` }
}

/** The proposals addressed to this person (release_user_id) and still waiting — what their ads page shows them. */
export async function adProposalsWaitingFor(client: Db | undefined, brokerageId: string, userId: string): Promise<{ rows: Array<{ id: string; campaignName: string; change: string; why: string }>; error: string | null }> {
  const svc = await db(client)
  const { data, error } = await svc.from("ad_manager_actions").select("id, action_type, action_input, rationale")
    .eq("brokerage_id", brokerageId).eq("status", "proposed").contains("action_input", { release_user_id: userId }).limit(20)
  if (error) return { rows: [], error: error.message ?? "refused" }
  const rows = ((data ?? []) as Array<{ id: string; action_type: string; action_input?: { campaign_name?: string; new_daily_budget?: number } | null; rationale?: string | null }>).map((r) => ({
    id: r.id, campaignName: r.action_input?.campaign_name ?? "Your ad",
    change: r.action_input?.new_daily_budget ? `daily budget $${r.action_input.new_daily_budget}` : r.action_type.replace(/_/g, " "), why: r.rationale ?? "",
  }))
  return { rows, error: null }
}
