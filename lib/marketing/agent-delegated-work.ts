// lib/marketing/agent-delegated-work.ts
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
// WAVE 157 (lane 157B) — OFFICE STAFF PREPARE MARKETING FOR ONE AGENT, inside the EXISTING Marketing Studio (never a second
// studio). Owner, 2026-11-30: "the office staff should be able to prepare marketing for an individual agent in case that
// brokerage or team offers that service. a solo agent can also have office staff preparing the marketing." D06 · D16 · D20.
//
// THE PATH (one real path and its queue — depth, not breadth):
//   grant    grantAgentDelegation   → organization_members.permissions.marketing_agent_grants[] on the staff's ACTIVE
//                                     membership (the scope resolver: lib/kernel/approval-authority.ts
//                                     resolveAgentMarketingGrant — the wave-155 delegation rail, extended, not twinned)
//   prepare  prepareDelegatedAsset  → a marketing_assets row OWNED by the agent (agent_user_id = the agent), created_by =
//                                     the staff seat, brand = the AGENT's voice / tagline / attribution, metadata.delegation =
//                                     principal, preparer, tenant, office/team, grant reference, version, history
//   edit     editDelegatedAsset     → a substantive edit changes the version; every earlier approval is stale
//   submit   submitDelegatedAsset   → the agent (and the tenant's configured reviewers) are notified
//   decide   approveDelegatedAsset / reviewDelegatedAsset — approve, request edits, reject with a reason; the preparer never
//                                     approves their own piece; the agent's OWN authorization is always required (D20)
//   queue    scheduleDelegatedSocialPost → a social_posts row scheduled for the AGENT, naming the grant + version it relied on
//   execute  delegatedQueueVerdict  → called by the publisher cron at egress: a revoked / expired / out-of-scope grant, a
//                                     removed / suspended staff seat, or an edit after approval RETURNS the post to the agent
//                                     (status draft + a notification) — never published on a stale grant
//   revoke   revokeAgentDelegation  → the grant is marked revoked (evidence kept) and its queued posts go back to the agent
//
// Every function takes the client and a VERIFIED actor (the "use server" doors in app/actions/marketing-studio.ts and
// lib/marketing/campaign-registry.ts build it from the session — tenant never from a body, §4) and an optional clock.
// Writes use the service client AFTER the gate; every update is .select()-ed and counted (§3).
// ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

import { randomUUID } from "node:crypto"
import {
  AGENT_GRANT_ARTIFACT_KINDS, AGENT_GRANT_KINDS, AGENT_GRANT_AUTHORING_OPS, AGENT_GRANT_OPS, AGENT_GRANT_SEPARATE_OPS, MARKETING_AGENT_GRANTS_KEY,
  PUBLICATION_APPROVAL_POLICY_KEY, decideMarketingApproval, loadMarketingApproverFacts, marketingApprovalReopened,
  marketingAssetFingerprint, marketingArtifactScope, marketingScopeKey, parseAgentMarketingGrants, resolveAgentMarketingGrant, type AgentGrantOp, type AgentMarketingGrant,
} from "@/lib/kernel/approval-authority"

type Db = { from: (table: string) => any }
interface DelegationActor { userId: string; brokerageId: string; userType: string | null }
type Fail = { success: false; error: string }

/** The review a tenant may require ON TOP of the agent's own authorization (D20), recorded under the existing
 *  publication_approval policy key as `delegated_review`. Absent = the agent's authorization alone. */
const DELEGATED_REVIEW_KINDS = ["team_lead", "compliance"] as const
export type DelegatedReviewKind = (typeof DELEGATED_REVIEW_KINDS)[number]
/** The life of a delegated piece (metadata.delegation.state). approval_status keeps its live CHECK (pending/approved/rejected). */
type DelegatedState = "draft" | "submitted" | "changes_requested" | "approved" | "rejected"
/** social_posts.platform's live CHECK, minus the 'all' fan-out (Post to All is lane 157C's, OFF by default). */
const POST_PLATFORMS = ["facebook", "google_business", "instagram", "linkedin", "pinterest", "tiktok", "twitter", "youtube"] as const
const SOURCE = "delegated_marketing"

interface DelegationMeta {
  grant_id: string
  membership_id: string
  principal_user_id: string
  principal_agent_id: string
  preparer_user_id: string
  preparer_name: string | null
  tenant_id: string
  scope_kind: string
  office_id: string | null
  team_id: string | null
  listing_id: string | null
  contact_id: string | null
  campaign_id: string | null
  delivery_identity: string
  state: DelegatedState
  /** the version (marketingAssetFingerprint) last SUBMITTED — an approval only counts at this exact version */
  version: string | null
  approvals: Array<{ by: string; role: "principal" | "reviewer"; satisfies: string[]; fingerprint: string; at: string }>
  history: Array<{ at: string; by: string; event: string; reason?: string | null; fingerprint?: string | null }>
  [k: string]: unknown
}

const nameOf = (u: { first_name?: string | null; last_name?: string | null } | null | undefined) => [u?.first_name, u?.last_name].filter(Boolean).join(" ") || null
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === "object" && !Array.isArray(x)
export function readDelegation(metadata: unknown): DelegationMeta | null {
  const d = isObj(metadata) ? metadata.delegation : null
  return isObj(d) && typeof d.grant_id === "string" && typeof d.principal_user_id === "string" && typeof d.preparer_user_id === "string" ? (d as unknown as DelegationMeta) : null
}

async function ledger<T>(svc: Db, actor: DelegationActor, action: string, subject: { type: string; id: string }, cycle: string, detail: Record<string, unknown>, run: () => Promise<T & { ok: boolean; error?: string | null }>): Promise<T & { ok: boolean; error?: string | null }> {
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger(
    { brokerageId: actor.brokerageId, action, actor: { type: "user", userId: actor.userId }, subject, reasonCode: "HUMAN_REQUESTED", systemSource: "marketing_studio", riskClass: "OPERATIONAL", cycle, detail, trustClass: "authorized_human" },
    run,
    {
      settle: (r) => (r.ok ? { status: "executed", outcome: action.split(".").pop() ?? "done", costUsd: null } : { status: "failed", outcome: "refused", error: r.error ?? "refused" }),
      replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `the action could not be recorded on the action ledger (${claim.error}) — nothing was changed` : "this exact action was already recorded" }) as T & { ok: boolean; error?: string | null },
    },
    { client: svc as never },
  )
}

async function notify(svc: Db, brokerageId: string, userIds: Array<string | null | undefined>, n: { type: string; title: string; body: string; assetId: string; priority?: "low" | "medium" | "high" }): Promise<number> {
  const to = [...new Set(userIds.filter((x): x is string => !!x))]
  if (!to.length) return 0
  const { data, error } = await svc.from("notifications").insert(to.map((user_id) => ({ user_id, brokerage_id: brokerageId, type: n.type, title: n.title, body: n.body, entity_type: "marketing_asset", entity_id: n.assetId, priority: n.priority ?? "medium", channel: "in_app", is_read: false }))).select("id")
  if (error) { console.error(`[agent-delegated-work] ${n.type} notification NOT written: ${error.message}`); return 0 }
  return (data ?? []).length
}

/** The tenant's configured review on top of the agent's authorization (publication_approval.delegated_review). Unreadable =
 *  BOTH reviews required (fail closed — the stricter answer), and said. */
export async function readDelegatedReviewPolicy(svc: Db, brokerageId: string): Promise<{ require: DelegatedReviewKind[]; brokerageRequired: boolean; note: string | null }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { require: [...DELEGATED_REVIEW_KINDS], brokerageRequired: true, note: `the review policy could not be read (${error.message}) — every review is required until it can` }
  const pol = isObj((data as { settings?: unknown } | null)?.settings) ? ((data as { settings: Record<string, unknown> }).settings[PUBLICATION_APPROVAL_POLICY_KEY] as Record<string, unknown> | undefined) : undefined
  const req = Array.isArray(pol?.delegated_review) ? (pol!.delegated_review as unknown[]).filter((x): x is DelegatedReviewKind => (DELEGATED_REVIEW_KINDS as readonly unknown[]).includes(x)) : []
  const brokerageRequired = isObj(pol?.require_brokerage_approval) && !!(pol!.require_brokerage_approval as Record<string, unknown>).asset
  return { require: [...new Set(req)], brokerageRequired, note: null }
}

// ─── GRANT / REVOKE ──────────────────────────────────────────────────────────────────────────────────────────────────

/** D06: the real seat constraint, from the ONE seat gate (lib/kernel/seat-usage.ts seatGate) — what adding a staff seat and
 *  adding a producing seat would cost on THIS tenant's plan. Never a fabricated upgrade. */
export async function delegationSeatConstraint(svc: Db, brokerageId: string): Promise<{ staffSeat: { allowed: boolean; message: string }; producerSeat: { allowed: boolean; message: string } }> {
  const { seatGate } = await import("@/lib/kernel/seat-usage")
  const [staff, producer] = await Promise.all([seatGate(svc as never, brokerageId, "tc"), seatGate(svc as never, brokerageId, "agent")])
  return {
    staffSeat: { allowed: staff.allowed, message: staff.allowed ? (staff.reason === "not_a_seat" ? "A staff seat (transaction coordinator, broker admin or compliance officer) does not use one of your plan's seats — invite one in Settings → Team, then grant them here." : "Your plan has room for another staff seat — invite one in Settings → Team, then grant them here.") : staff.message ?? "A staff seat cannot be added on your current plan." },
    producerSeat: { allowed: producer.allowed, message: producer.allowed ? "Your plan has room for another agent seat." : producer.message ?? "Your plan has no free agent seat." },
  }
}

/** Does the actor have authority to grant (or revoke) delegated marketing FOR this agent? The agent themself, or a seat
 *  whose C34 hierarchy covers the agent (tenant leadership, the agent's office, a team the actor leads / oversees). */
async function granterCovers(svc: Db, actor: DelegationActor, principal: { userId: string; agentId: string; locationId: string | null }): Promise<{ ok: true; self: boolean } | { ok: false; error: string }> {
  if (actor.userId === principal.userId) return { ok: true, self: true }
  const { resolveViewerHierarchy } = await import("@/lib/kernel/resolve-user-office")
  const h = await resolveViewerHierarchy(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId })
  if (!h.ok) return { ok: false, error: `Your access could not be checked (${h.error}) — nothing was changed.` }
  if (h.scope.aggregate) return { ok: true, self: false }
  if (principal.locationId && h.scope.locationIds.includes(principal.locationId)) return { ok: true, self: false }
  const { data: tm, error } = await svc.from("team_members").select("team_id").eq("agent_id", principal.agentId).eq("brokerage_id", actor.brokerageId).eq("is_active", true)
  if (error) return { ok: false, error: `The agent's team could not be read (${error.message}) — nothing was changed.` }
  if (((tm ?? []) as Array<{ team_id: string | null }>).some((t) => !!t.team_id && h.scope.teamIds.includes(t.team_id))) return { ok: true, self: false }
  return { ok: false, error: "Only the agent, their team lead, or a brokerage admin over their office can let someone prepare this agent's marketing." }
}

async function readPrincipal(svc: Db, brokerageId: string, principalUserId: string): Promise<{ ok: true; userId: string; agentId: string; name: string | null; locationId: string | null } | Fail> {
  const [u, a] = await Promise.all([
    svc.from("users").select("id, brokerage_id, status, deleted_at, location_id, first_name, last_name").eq("id", principalUserId).eq("brokerage_id", brokerageId).maybeSingle(),
    svc.from("agents").select("id, is_active").eq("user_id", principalUserId).eq("brokerage_id", brokerageId).maybeSingle(),
  ])
  if (u.error || a.error) return { success: false, error: `The agent could not be read (${(u.error ?? a.error).message}) — nothing was changed.` }
  const user = u.data as { status: string | null; deleted_at: string | null; location_id: string | null; first_name: string | null; last_name: string | null } | null
  const agent = a.data as { id: string; is_active: boolean | null } | null
  if (!user || !agent || user.deleted_at || agent.is_active === false || (user.status != null && user.status !== "active")) return { success: false, error: "That person is not an active agent in your workspace." }
  return { ok: true, userId: principalUserId, agentId: agent.id, name: nameOf(user), locationId: user.location_id }
}

export async function grantAgentDelegation(svc: Db, actor: DelegationActor, input: { staffUserId: string; principalUserId: string; kinds?: string[]; ops?: string[]; effectiveFrom?: string | null; expiresAt?: string | null; connectedAccountIds?: string[] }, now: Date = new Date()): Promise<{ success: true; grantId: string; membershipId: string; ops: AgentGrantOp[]; kinds: string[] } | (Fail & { seatConstraint?: Awaited<ReturnType<typeof delegationSeatConstraint>> })> {
  if (!actor.userId || !actor.brokerageId) return { success: false, error: "Your workspace couldn't be confirmed. Sign in again." }
  if (!input.staffUserId || !input.principalUserId) return { success: false, error: "Choose the agent and the staff member who will prepare their marketing." }
  if (input.staffUserId === input.principalUserId) return { success: false, error: "An agent already prepares their own marketing — choose a staff member." }
  const principal = await readPrincipal(svc, actor.brokerageId, input.principalUserId)
  if (!("ok" in principal)) return principal
  const cover = await granterCovers(svc, actor, principal)
  if (!cover.ok) return { success: false, error: cover.error }
  const ops = [...new Set((input.ops?.length ? input.ops : [...AGENT_GRANT_AUTHORING_OPS]).filter((o): o is AgentGrantOp => (AGENT_GRANT_OPS as readonly string[]).includes(o)))]
  if (!ops.includes("prepare")) return { success: false, error: "A delegated grant always includes preparing the piece." }
  const separate = ops.filter((o) => (AGENT_GRANT_SEPARATE_OPS as readonly string[]).includes(o))
  if (separate.length && !cover.self) return { success: false, error: `Only the agent can authorize ${separate.join(", ")} in their own name — each is a separate authorization (D16).` }
  // 157D: a grant may also name the printed artifacts (book / presentation — AGENT_GRANT_DOCUMENT_KINDS); the default covers all.
  const kinds = [...new Set((input.kinds?.length ? input.kinds : [...AGENT_GRANT_KINDS]).filter((k) => (AGENT_GRANT_KINDS as readonly string[]).includes(k)))]
  if (!kinds.length) return { success: false, error: "Choose at least one kind of piece they may prepare." }
  const effectiveFrom = input.effectiveFrom && Number.isFinite(Date.parse(input.effectiveFrom)) ? new Date(input.effectiveFrom).toISOString() : now.toISOString()
  const expiresAt = input.expiresAt ? (Number.isFinite(Date.parse(input.expiresAt)) ? new Date(input.expiresAt).toISOString() : null) : null
  if (input.expiresAt && !expiresAt) return { success: false, error: "The expiry date could not be read." }
  if (expiresAt && Date.parse(expiresAt) <= Date.parse(effectiveFrom)) return { success: false, error: "The grant must expire after it takes effect." }
  const accounts = [...new Set(input.connectedAccountIds ?? [])]
  if (accounts.length) {
    if (!ops.includes("publish")) return { success: false, error: "Connected accounts are only named with the separate publish authorization." }
    const { data, error } = await svc.from("social_media_accounts").select("id").eq("brokerage_id", actor.brokerageId).eq("user_id", principal.userId).in("id", accounts)
    if (error) return { success: false, error: `The agent's connected accounts could not be read (${error.message}) — nothing was changed.` }
    if ((data ?? []).length !== accounts.length) return { success: false, error: "Only the agent's own connected accounts can be named." }
  }
  // THE STAFF SEAT — an EXISTING workspace seat of this tenant (D06: no invented user type; the invite door's seatGate already
  // decided whether the tier admits it). No eligible seat → the real plan constraint, not a fabricated upgrade.
  const { WORKSPACE_STAFF_ROLES } = await import("@/lib/kernel/tier-role-matrix")
  const { data: staff, error: sErr } = await svc.from("users").select("id, brokerage_id, user_type, status, deleted_at").eq("id", input.staffUserId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (sErr) return { success: false, error: `The staff seat could not be read (${sErr.message}) — nothing was changed.` }
  const s = staff as { user_type: string | null; status: string | null; deleted_at: string | null } | null
  if (!s || s.deleted_at || (s.status != null && s.status !== "active") || !s.user_type || !(WORKSPACE_STAFF_ROLES as readonly string[]).includes(s.user_type)) {
    return { success: false, error: "That person does not hold an active staff seat in your workspace.", seatConstraint: await delegationSeatConstraint(svc, actor.brokerageId) }
  }
  // THE MEMBERSHIP that carries the grant (its scope = the grant's office/team): the one that reaches the agent, narrowest first.
  const { data: mems, error: mErr } = await svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", actor.brokerageId).eq("user_id", input.staffUserId).is("revoked_at", null)
  if (mErr) return { success: false, error: `The staff member's placement could not be read (${mErr.message}) — nothing was changed.` }
  const { data: tm, error: tErr } = await svc.from("team_members").select("team_id").eq("agent_id", principal.agentId).eq("brokerage_id", actor.brokerageId).eq("is_active", true)
  if (tErr) return { success: false, error: `The agent's team could not be read (${tErr.message}) — nothing was changed.` }
  const principalTeams = ((tm ?? []) as Array<{ team_id: string | null }>).map((t) => t.team_id).filter(Boolean)
  const rows = (mems ?? []) as Array<{ id: string; user_id: string; scope_kind: string; location_id: string | null; team_id: string | null; permissions: unknown }>
  const reach = (m: (typeof rows)[number]) => m.scope_kind === "tenant" || (m.scope_kind === "location" && !!m.location_id && m.location_id === principal.locationId) || (m.scope_kind === "team" && !!m.team_id && principalTeams.includes(m.team_id))
  const rank = (m: (typeof rows)[number]) => (m.scope_kind === "team" ? 0 : m.scope_kind === "location" ? 1 : 2)
  const m = rows.filter(reach).sort((a, b) => rank(a) - rank(b))[0]
  if (!m) return { success: false, error: rows.length ? "That staff member is placed in an office or team that does not include this agent — place them where the agent works first (Settings → Offices)." : "That staff member has no active placement in your workspace to carry the grant — place them first (Settings → Offices)." }
  const prior = isObj(m.permissions) ? m.permissions : {}
  const existing = Array.isArray(prior[MARKETING_AGENT_GRANTS_KEY]) ? (prior[MARKETING_AGENT_GRANTS_KEY] as unknown[]) : []
  const grantId = randomUUID()
  const nowIso = now.toISOString()
  // a new grant for the same agent SUPERSEDES the live one (revoked with a reason — evidence kept, never deleted)
  const carried = existing.map((e) => (isObj(e) && e.principal_user_id === principal.userId && !e.revoked_at ? { ...e, revoked_at: nowIso, revoked_by: actor.userId, revoke_reason: `superseded by grant ${grantId}` } : e))
  const entry = { grant_id: grantId, principal_user_id: principal.userId, principal_agent_id: principal.agentId, granted_by: actor.userId, granted_at: nowIso, effective_from: effectiveFrom, expires_at: expiresAt, kinds, ops, connected_account_ids: accounts }
  const next = { ...prior, [MARKETING_AGENT_GRANTS_KEY]: [...carried, entry] }
  const r = await ledger(svc, actor, "marketing.delegation.agent_grant", { type: "organization_member", id: m.id }, `marketing_agent_grant:${grantId}`, { grant_id: grantId, staff_user_id: input.staffUserId, principal_user_id: principal.userId, scope_kind: m.scope_kind, ops, kinds, effective_from: effectiveFrom, expires_at: expiresAt }, async () => {
    const { data, error } = await svc.from("organization_members").update({ permissions: next, updated_at: nowIso }).eq("id", m.id).eq("brokerage_id", actor.brokerageId).is("revoked_at", null).select("id")
    if (error) return { ok: false, error: error.message as string }
    return (data ?? []).length === 1 ? { ok: true, error: null } : { ok: false, error: "the placement changed while the grant was being saved — nothing was changed" }
  })
  return r.ok ? { success: true, grantId, membershipId: m.id, ops, kinds } : { success: false, error: r.error ?? "The grant was not saved." }
}

/** Return every queued post that relied on `grantId` to the agent (status draft + a notification). Counted. */
async function returnQueuedWork(svc: Db, brokerageId: string, where: { grantId?: string; assetId?: string }, why: string, now: Date): Promise<number> {
  let q = svc.from("social_posts").select("id, agent_id, user_id, post_brief").eq("brokerage_id", brokerageId).eq("status", "scheduled")
  q = where.grantId ? q.eq("post_brief->>delegation_grant_id", where.grantId) : q.eq("post_brief->>delegation_asset_id", where.assetId)
  const { data, error } = await q
  if (error) throw new Error(`the queued posts could not be read (${error.message})`)
  let n = 0
  for (const p of (data ?? []) as Array<{ id: string; user_id: string | null; post_brief: unknown }>) {
    const brief = isObj(p.post_brief) ? p.post_brief : {}
    if (brief.source !== SOURCE) continue
    const { data: upd, error: uErr } = await svc.from("social_posts").update({ status: "draft", error_message: `returned to the agent for reassignment: ${why}`, post_brief: { ...brief, rerouted_at: now.toISOString(), reroute_reason: why }, updated_at: now.toISOString() }).eq("id", p.id).eq("brokerage_id", brokerageId).eq("status", "scheduled").select("id")
    if (uErr) throw new Error(`a queued post could not be returned (${uErr.message})`)
    if ((upd ?? []).length === 1) {
      n++
      await notify(svc, brokerageId, [String(brief.principal_user_id ?? p.user_id ?? "")], { type: "marketing.delegated.returned", title: "A scheduled post was returned to you", body: `It was not published: ${why}. Reschedule it yourself or reassign it.`, assetId: String(brief.delegation_asset_id ?? p.id), priority: "high" })
    }
  }
  return n
}

export async function revokeAgentDelegation(svc: Db, actor: DelegationActor, input: { staffUserId: string; grantId: string; reason?: string | null }, now: Date = new Date()): Promise<{ success: true; returnedPosts: number } | Fail> {
  if (!actor.userId || !actor.brokerageId) return { success: false, error: "Your workspace couldn't be confirmed. Sign in again." }
  const { data: mems, error } = await svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", actor.brokerageId).eq("user_id", input.staffUserId)
  if (error) return { success: false, error: `The grant could not be read (${error.message}) — nothing was changed.` }
  const rows = (mems ?? []) as Array<{ id: string; user_id: string; scope_kind: string; location_id: string | null; team_id: string | null; permissions: unknown }>
  const hit = rows.map((m) => ({ m, g: parseAgentMarketingGrants(m).find((g) => g.grantId === input.grantId) })).find((x) => !!x.g)
  if (!hit?.g) return { success: false, error: "That grant is not in your workspace." }
  if (hit.g.revokedAt) return { success: true, returnedPosts: 0 }
  // the agent, the original grantor, or a seat whose hierarchy covers the agent
  if (actor.userId !== hit.g.principalUserId && actor.userId !== hit.g.grantedBy) {
    const { data: pu, error: pErr } = await svc.from("users").select("location_id").eq("id", hit.g.principalUserId).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (pErr) return { success: false, error: `The agent could not be read (${pErr.message}) — nothing was changed.` }
    const cover = await granterCovers(svc, actor, { userId: hit.g.principalUserId, agentId: hit.g.principalAgentId ?? "", locationId: (pu as { location_id: string | null } | null)?.location_id ?? null })
    if (!cover.ok) return { success: false, error: cover.error }
  }
  const reason = (input.reason ?? "").trim() || "revoked"
  const nowIso = now.toISOString()
  const prior = isObj(hit.m.permissions) ? hit.m.permissions : {}
  const list = (Array.isArray(prior[MARKETING_AGENT_GRANTS_KEY]) ? (prior[MARKETING_AGENT_GRANTS_KEY] as unknown[]) : []).map((e) => (isObj(e) && e.grant_id === input.grantId ? { ...e, revoked_at: nowIso, revoked_by: actor.userId, revoke_reason: reason } : e))
  const r = await ledger(svc, actor, "marketing.delegation.agent_revoke", { type: "organization_member", id: hit.m.id }, `marketing_agent_revoke:${input.grantId}`, { grant_id: input.grantId, staff_user_id: input.staffUserId, principal_user_id: hit.g.principalUserId, reason }, async () => {
    const { data, error: uErr } = await svc.from("organization_members").update({ permissions: { ...prior, [MARKETING_AGENT_GRANTS_KEY]: list }, updated_at: nowIso }).eq("id", hit.m.id).eq("brokerage_id", actor.brokerageId).select("id")
    if (uErr) return { ok: false, error: uErr.message as string }
    return (data ?? []).length === 1 ? { ok: true, error: null } : { ok: false, error: "0 rows matched — nothing was revoked" }
  })
  if (!r.ok) return { success: false, error: r.error ?? "The revocation was not saved." }
  try {
    const n = await returnQueuedWork(svc, actor.brokerageId, { grantId: input.grantId }, `the staff grant it relied on was revoked (${reason})`, now)
    return { success: true, returnedPosts: n }
  } catch (e) {
    // the grant IS revoked; the cron's execution-time check still holds every queued post (never published on it)
    return { success: false, error: `The grant was revoked, but its queued posts could not all be returned now (${(e as Error).message}); they will be held at publish time.` }
  }
}

// ─── PREPARE / EDIT / SUBMIT ─────────────────────────────────────────────────────────────────────────────────────────

interface PrepareDelegatedInput {
  principalUserId: string
  assetType: string
  assetName: string
  previewText?: string | null
  assetUrl?: string | null
  thumbnailUrl?: string | null
  campaignId?: string | null
  listingId?: string | null
  contactId?: string | null
  tags?: string[]
}

export async function prepareDelegatedAsset(svc: Db, actor: DelegationActor, input: PrepareDelegatedInput, now: Date = new Date()): Promise<{ success: true; assetId: string; grantId: string; publicAttribution: string } | Fail> {
  if (!actor.userId || !actor.brokerageId) return { success: false, error: "Your workspace couldn't be confirmed. Sign in again." }
  const name = String(input.assetName ?? "").trim().slice(0, 200)
  if (!name) return { success: false, error: "Name the piece." }
  if (!(AGENT_GRANT_ARTIFACT_KINDS as readonly string[]).includes(input.assetType)) return { success: false, error: input.assetType === "qr" ? "A QR code is registered to the person who mints it — the agent mints their own QR codes." : `'${input.assetType}' is not a piece that can be prepared for an agent.` }
  const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: actor.brokerageId, staffUserId: actor.userId, principalUserId: input.principalUserId, op: "prepare", kind: input.assetType, now })
  if (!g.ok) return { success: false, error: `You can't prepare marketing for this agent: ${g.reason}.` }
  // every linked record must be THIS agent's, in THIS tenant — staff never reach an unrelated office's or agent's contacts
  if (input.campaignId) {
    const { data, error } = await svc.from("marketing_campaigns").select("id, agent_user_id").eq("id", input.campaignId).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (error) return { success: false, error: `The campaign could not be read (${error.message}).` }
    if (!data || (data as { agent_user_id: string | null }).agent_user_id !== g.principal.userId) return { success: false, error: "That campaign is not this agent's." }
  }
  for (const [table, id] of [["listings", input.listingId], ["contacts", input.contactId]] as const) {
    if (!id) continue
    const { data, error } = await svc.from(table).select("id, agent_id").eq("id", id).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (error) return { success: false, error: `The ${table === "listings" ? "listing" : "contact"} could not be read (${error.message}).` }
    if (!data || (data as { agent_id: string | null }).agent_id !== g.principal.agentId) return { success: false, error: `That ${table === "listings" ? "listing" : "contact"} is not this agent's.` }
  }
  // THE AGENT'S voice, tagline and attribution — the ONE brief compiled at the agent's scope (never the office's or the staff's)
  const { loadSenderVoiceBrief } = await import("@/lib/kernel/brand-voice")
  const brief = await loadSenderVoiceBrief(svc as never, { brokerageId: actor.brokerageId, agentUserId: g.principal.userId, agentId: g.principal.agentId }, { cache: false, now })
  const agentName = brief.sender.name ?? g.principal.name ?? "your agent"
  const publicAttribution = `From ${agentName}`
  const brand = { level: "agent", agent_user_id: g.principal.userId, agent_id: g.principal.agentId, brand_name: brief.sender.brandName, sender_name: agentName, tagline: brief.tagline, tagline_source: brief.taglineSource, voice_version: brief.version, voice_sources: brief.sources, signature_source: brief.signature.source, public_attribution: publicAttribution }
  const delegation: DelegationMeta = {
    grant_id: g.grant.grantId, membership_id: g.grant.membershipId, principal_user_id: g.principal.userId, principal_agent_id: g.principal.agentId,
    preparer_user_id: actor.userId, preparer_name: g.staff.name, tenant_id: actor.brokerageId, scope_kind: g.grant.scopeKind,
    office_id: g.grant.locationId ?? g.principal.locationId, team_id: g.grant.teamId, listing_id: input.listingId ?? null, contact_id: input.contactId ?? null, campaign_id: input.campaignId ?? null,
    delivery_identity: publicAttribution, state: "draft", version: null, approvals: [],
    history: [{ at: now.toISOString(), by: actor.userId, event: "prepared" }],
  }
  const row = {
    brokerage_id: actor.brokerageId, agent_user_id: g.principal.userId, created_by: actor.userId, campaign_id: input.campaignId ?? null,
    listing_id: input.listingId ?? null, contact_id: input.contactId ?? null, asset_type: input.assetType, asset_name: name,
    preview_text: input.previewText ?? null, asset_url: input.assetUrl ?? null, thumbnail_url: input.thumbnailUrl ?? null,
    tags: input.tags ?? [], visibility_scope: "agent", approval_status: "pending", brand, metadata: { delegation },
  }
  const r = await ledger<{ id: string | null }>(svc, actor, "marketing.delegated.prepare", { type: "agent", id: g.principal.agentId }, `marketing_delegated_prepare:${g.grant.grantId}:${now.toISOString()}:${name}`, { grant_id: g.grant.grantId, principal_user_id: g.principal.userId, asset_type: input.assetType }, async () => {
    const { data, error } = await svc.from("marketing_assets").insert(row).select("id")
    if (error) return { ok: false, error: error.message as string, id: null }
    const id = ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null
    return id ? { ok: true, error: null, id } : { ok: false, error: "the piece was not saved", id: null }
  })
  return r.ok && r.id ? { success: true, assetId: r.id, grantId: g.grant.grantId, publicAttribution } : { success: false, error: r.error ?? "The piece was not saved." }
}

const SUBSTANTIVE_PATCH: Record<string, string> = { assetName: "asset_name", previewText: "preview_text", assetUrl: "asset_url", thumbnailUrl: "thumbnail_url" }

async function readDelegatedRow(svc: Db, brokerageId: string, assetId: string): Promise<{ ok: true; row: Record<string, any>; d: DelegationMeta } | Fail> {
  const { data, error } = await svc.from("marketing_assets").select("*").eq("id", assetId).eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { success: false, error: `The piece could not be read (${error.message}).` }
  if (!data) return { success: false, error: "That piece is not in your workspace." }
  const d = readDelegation((data as Record<string, unknown>).metadata)
  if (!d) return { success: false, error: "That piece was not prepared on an agent's behalf." }
  return { ok: true, row: data as Record<string, any>, d }
}

/** The actor may author (op) this delegated piece: the agent themself, or a staff seat with a LIVE grant for the agent. */
async function mayAuthor(svc: Db, actor: DelegationActor, d: DelegationMeta, op: AgentGrantOp, kind: string, now: Date): Promise<{ ok: true; asPrincipal: boolean; grant: AgentMarketingGrant | null } | Fail> {
  if (actor.userId === d.principal_user_id) return { ok: true, asPrincipal: true, grant: null }
  const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: actor.brokerageId, staffUserId: actor.userId, principalUserId: d.principal_user_id, op, kind, now })
  return g.ok ? { ok: true, asPrincipal: false, grant: g.grant } : { success: false, error: `You can't ${op} this agent's piece: ${g.reason}.` }
}

export async function editDelegatedAsset(svc: Db, actor: DelegationActor, assetId: string, patch: { assetName?: string; previewText?: string | null; assetUrl?: string | null; thumbnailUrl?: string | null }, now: Date = new Date()): Promise<{ success: true; approvalsInvalidated: boolean; returnedPosts: number } | Fail> {
  const cur = await readDelegatedRow(svc, actor.brokerageId, assetId)
  if (!("ok" in cur)) return cur
  const who = await mayAuthor(svc, actor, cur.d, "edit", String(cur.row.asset_type), now)
  if (!("ok" in who)) return who
  const update: Record<string, unknown> = {}
  for (const [k, col] of Object.entries(SUBSTANTIVE_PATCH)) if ((patch as Record<string, unknown>)[k] !== undefined) update[col] = (patch as Record<string, unknown>)[k]
  if (!Object.keys(update).length) return { success: false, error: "Nothing to change." }
  const before = marketingAssetFingerprint(cur.row)
  const after = marketingAssetFingerprint({ ...cur.row, ...update })
  const changed = before !== after
  const wasApproved = cur.row.approval_status === "approved" || cur.d.approvals.length > 0 || cur.d.state === "submitted"
  const nowIso = now.toISOString()
  const d: DelegationMeta = { ...cur.d, state: changed ? "draft" : cur.d.state, history: [...(cur.d.history ?? []), { at: nowIso, by: actor.userId, event: changed ? "edited" : "touched", fingerprint: after }] }
  const meta = { ...(isObj(cur.row.metadata) ? cur.row.metadata : {}), delegation: d }
  const { data, error } = await svc.from("marketing_assets").update({ ...update, ...(changed ? { approval_status: "pending" } : {}), metadata: meta, updated_at: nowIso }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
  if (error) return { success: false, error: `The edit was not saved (${error.message}).` }
  if ((data ?? []).length !== 1) return { success: false, error: "That piece is not in your workspace (or no longer exists); nothing was changed." }
  let returned = 0
  if (changed) {
    try { returned = await returnQueuedWork(svc, actor.brokerageId, { assetId }, "the piece was edited after it was approved", now) } catch (e) { console.error(`[agent-delegated-work] edit saved; queued posts will be held at publish time: ${(e as Error).message}`) }
  }
  return { success: true, approvalsInvalidated: changed && wasApproved, returnedPosts: returned }
}

export async function submitDelegatedAsset(svc: Db, actor: DelegationActor, assetId: string, now: Date = new Date()): Promise<{ success: true; notified: number; requiredReviews: string[] } | Fail> {
  const cur = await readDelegatedRow(svc, actor.brokerageId, assetId)
  if (!("ok" in cur)) return cur
  const who = await mayAuthor(svc, actor, cur.d, "submit", String(cur.row.asset_type), now)
  if (!("ok" in who)) return who
  if (cur.row.approval_status === "approved" && cur.d.state === "approved") return { success: false, error: "This piece is already approved." }
  const fp = marketingAssetFingerprint(cur.row)
  const nowIso = now.toISOString()
  const d: DelegationMeta = { ...cur.d, state: "submitted", version: fp, history: [...(cur.d.history ?? []), { at: nowIso, by: actor.userId, event: "submitted", fingerprint: fp }] }
  const { data, error } = await svc.from("marketing_assets").update({ approval_status: "pending", metadata: { ...(isObj(cur.row.metadata) ? cur.row.metadata : {}), delegation: d }, updated_at: nowIso }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
  if (error) return { success: false, error: `The piece was not submitted (${error.message}).` }
  if ((data ?? []).length !== 1) return { success: false, error: "That piece is not in your workspace (or no longer exists); nothing was submitted." }
  const policy = await readDelegatedReviewPolicy(svc, actor.brokerageId)
  const required = ["agent", ...policy.require, ...(policy.brokerageRequired ? ["brokerage"] : [])]
  // who is asked: the agent always (D20); the agent's team lead(s) when the tenant requires a team-lead review
  const ask: string[] = [cur.d.principal_user_id]
  if (policy.require.includes("team_lead")) {
    const { data: tm } = await svc.from("team_members").select("team_id").eq("agent_id", cur.d.principal_agent_id).eq("brokerage_id", actor.brokerageId).eq("is_active", true)
    const teamIds = ((tm ?? []) as Array<{ team_id: string | null }>).map((t) => t.team_id).filter((x): x is string => !!x)
    if (teamIds.length) {
      const { data: teams } = await svc.from("teams").select("team_lead_id").eq("brokerage_id", actor.brokerageId).in("id", teamIds)
      for (const t of (teams ?? []) as Array<{ team_lead_id: string | null }>) if (t.team_lead_id) ask.push(t.team_lead_id)
    }
  }
  const notified = await notify(svc, actor.brokerageId, ask.filter((x) => x !== actor.userId), { type: "marketing.delegated.submitted", title: "Marketing prepared for you is ready to review", body: `"${cur.row.asset_name}" was prepared by ${cur.d.preparer_name ?? "your office"} for your approval.`, assetId })
  return { success: true, notified, requiredReviews: required }
}

// ─── DECIDE ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** PURE: which required reviews are satisfied at the CURRENT version (an approval of an older version counts for nothing). */
function delegatedApprovalProgress(d: Pick<DelegationMeta, "approvals" | "principal_user_id">, fingerprint: string, required: string[]): { satisfied: string[]; missing: string[] } {
  const now = (d.approvals ?? []).filter((a) => a.fingerprint === fingerprint)
  const have = new Set<string>()
  for (const a of now) { if (a.role === "principal" && a.by === d.principal_user_id) have.add("agent"); for (const s of a.satisfies ?? []) have.add(s) }
  return { satisfied: required.filter((r) => have.has(r)), missing: required.filter((r) => !have.has(r)) }
}

/**
 * APPROVE a delegated piece (called by approveAsset AFTER the brand + real-estate compliance gates). D20: the agent's OWN
 * authorization is always required, plus every review the tenant configured; the brokerage roster too where its publication
 * policy requires it. The preparer never approves their own piece. The approval counts only at the SUBMITTED version.
 */
export async function approveDelegatedAsset(svc: Db, actor: DelegationActor, assetId: string, now: Date = new Date(), contentGates?: () => Promise<{ ok: true } | { ok: false; error: string; violations?: string[] }>): Promise<{ success: true; approved: boolean; missing: string[] } | (Fail & { violations?: string[] })> {
  const cur = await readDelegatedRow(svc, actor.brokerageId, assetId)
  if (!("ok" in cur)) return cur
  const { d, row } = cur
  if (actor.userId === d.preparer_user_id) return { success: false, error: "The person who prepared a piece cannot approve it — the agent (or a reviewer) approves." }
  if (d.state !== "submitted") return { success: false, error: d.state === "approved" ? "This piece is already approved." : "This piece has not been submitted for approval (or it was changed since) — the preparer submits it first." }
  const fp = marketingAssetFingerprint(row)
  if (d.version !== fp) return { success: false, error: "The piece changed after it was submitted — an approval of the old version cannot be used. Submit it again." }
  const policy = await readDelegatedReviewPolicy(svc, actor.brokerageId)
  let entry: DelegationMeta["approvals"][number]
  if (actor.userId === d.principal_user_id) {
    entry = { by: actor.userId, role: "principal", satisfies: ["agent"], fingerprint: fp, at: now.toISOString() }
  } else {
    // a reviewer: the ONE marketing rule decides — content & brand (owner / team lead / assigned compliance or TC / in-scope
    // admin / delegated office) or compliance review (an in-scope compliance officer / supervising broker, the assigned officer)
    const art0 = await marketingArtifactScope(svc as never, actor.brokerageId, "marketing_assets", assetId)
    if (!art0.ok) return { success: false, error: art0.reason }
    const facts = await loadMarketingApproverFacts(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType })
    const content = decideMarketingApproval(facts, art0.scope, "content_brand")
    const compliance = decideMarketingApproval(facts, art0.scope, "compliance_review")
    if (!content.ok && !compliance.ok) return { success: false, error: content.reason }
    const satisfies: string[] = []
    if (content.ok && art0.scope.ownerTeamIds.some((t) => facts.ledTeamIds.includes(t))) satisfies.push("team_lead")
    if (compliance.ok) satisfies.push("compliance")
    if (content.ok && content.basis.some((b) => /roster/.test(b))) satisfies.push("brokerage")
    if (!satisfies.length) return { success: false, error: "This piece needs the agent's own approval; you are not one of the reviews this workspace requires for it." }
    entry = { by: actor.userId, role: "reviewer", satisfies, fingerprint: fp, at: now.toISOString() }
  }
  // the content gates (brand + real-estate / fair-housing) run AFTER the approver is decided and BEFORE anything is recorded
  if (contentGates) {
    const gate = await contentGates()
    if (!gate.ok) return { success: false, error: gate.error, violations: gate.violations }
  }
  const approvals = [...(d.approvals ?? []).filter((a) => !(a.by === entry.by && a.fingerprint === fp)), entry]
  const required = ["agent", ...policy.require, ...(policy.brokerageRequired ? ["brokerage"] : [])]
  const progress = delegatedApprovalProgress({ ...d, approvals }, fp, required)
  const complete = progress.missing.length === 0
  const nowIso = now.toISOString()
  const nd: DelegationMeta = { ...d, approvals, state: complete ? "approved" : "submitted", history: [...(d.history ?? []), { at: nowIso, by: actor.userId, event: entry.role === "principal" ? "agent_approved" : `reviewed:${entry.satisfies.join("+")}`, fingerprint: fp }] }
  const priorMeta = isObj(row.metadata) ? row.metadata : {}
  const art = await marketingArtifactScope(svc as never, actor.brokerageId, "marketing_assets", assetId)
  if (!art.ok) return { success: false, error: art.reason }
  const meta = complete
    ? { ...priorMeta, delegation: nd, approval: { fingerprint: fp, scope_key: marketingScopeKey(art.scope), approved_by: actor.userId, approved_at: nowIso, authority: "content_brand", basis: ["delegated piece: agent authorization", ...policy.require.map((r) => `${r} review`)] } }
    : { ...priorMeta, delegation: nd }
  const { data, error } = await svc.from("marketing_assets").update({ ...(complete ? { approval_status: "approved", approved_by: actor.userId, approved_at: nowIso } : {}), metadata: meta, updated_at: nowIso }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
  if (error) return { success: false, error: `The approval was not saved (${error.message}).` }
  if ((data ?? []).length !== 1) return { success: false, error: "That piece is not in your workspace (or no longer exists); nothing was approved." }
  if (complete) await notify(svc, actor.brokerageId, [d.preparer_user_id], { type: "marketing.delegated.approved", title: "Your prepared piece was approved", body: `"${row.asset_name}" was approved.`, assetId, priority: "low" })
  return { success: true, approved: complete, missing: progress.missing }
}

/** REQUEST EDITS or REJECT, with a reason the preparer sees. The agent, or a seat the ONE marketing rule admits — never the
 *  preparer. */
export async function reviewDelegatedAsset(svc: Db, actor: DelegationActor, assetId: string, input: { decision: "request_edits" | "reject"; reason: string }, now: Date = new Date()): Promise<{ success: true } | Fail> {
  const reason = String(input.reason ?? "").trim()
  if (!reason) return { success: false, error: input.decision === "reject" ? "Say why it is rejected — the preparer sees the reason." : "Say what should change." }
  const cur = await readDelegatedRow(svc, actor.brokerageId, assetId)
  if (!("ok" in cur)) return cur
  const { d, row } = cur
  if (actor.userId === d.preparer_user_id) return { success: false, error: "The preparer cannot review their own piece." }
  if (actor.userId !== d.principal_user_id) {
    const art0 = await marketingArtifactScope(svc as never, actor.brokerageId, "marketing_assets", assetId)
    if (!art0.ok) return { success: false, error: art0.reason }
    const facts = await loadMarketingApproverFacts(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId, userType: actor.userType })
    const content = decideMarketingApproval(facts, art0.scope, "content_brand")
    if (!content.ok && !decideMarketingApproval(facts, art0.scope, "compliance_review").ok) return { success: false, error: content.reason }
  }
  const nowIso = now.toISOString()
  const nd: DelegationMeta = { ...d, state: input.decision === "reject" ? "rejected" : "changes_requested", history: [...(d.history ?? []), { at: nowIso, by: actor.userId, event: input.decision === "reject" ? "rejected" : "changes_requested", reason }] }
  const priorMeta = isObj(row.metadata) ? row.metadata : {}
  const meta = { ...priorMeta, delegation: nd, ...(input.decision === "reject" ? { rejection_reason: reason, rejected_by: actor.userId, rejected_at: nowIso } : {}) }
  const { data, error } = await svc.from("marketing_assets").update({ approval_status: input.decision === "reject" ? "rejected" : "pending", metadata: meta, updated_at: nowIso }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
  if (error) return { success: false, error: `The decision was not saved (${error.message}).` }
  if ((data ?? []).length !== 1) return { success: false, error: "That piece is not in your workspace (or no longer exists); nothing was changed." }
  await notify(svc, actor.brokerageId, [d.preparer_user_id], { type: input.decision === "reject" ? "marketing.delegated.rejected" : "marketing.delegated.changes_requested", title: input.decision === "reject" ? "A piece you prepared was rejected" : "Edits requested on a piece you prepared", body: `"${row.asset_name}": ${reason}`, assetId, priority: "medium" })
  try { await returnQueuedWork(svc, actor.brokerageId, { assetId }, input.decision === "reject" ? `the piece was rejected (${reason})` : `edits were requested (${reason})`, now) } catch (e) { console.error(`[agent-delegated-work] queued posts will be held at publish time: ${(e as Error).message}`) }
  return { success: true }
}

// ─── QUEUE + EXECUTION ───────────────────────────────────────────────────────────────────────────────────────────────

/** QUEUE an approved delegated piece as a scheduled social post FOR THE AGENT. Publishing is a SEPARATE authorization (D16):
 *  the agent may always queue their own approved piece; staff need the grant's `publish` op (and only the agent's own
 *  connected accounts the grant names). The post names the grant and the version it relied on — the cron checks both. */
export async function scheduleDelegatedSocialPost(svc: Db, actor: DelegationActor, assetId: string, input: { platform: string; scheduledFor: string; socialAccountId?: string | null }, now: Date = new Date()): Promise<{ success: true; postId: string; reused: boolean } | Fail> {
  if (!(POST_PLATFORMS as readonly string[]).includes(input.platform)) return { success: false, error: `Choose one platform (${POST_PLATFORMS.join(", ")}).` }
  const at = Date.parse(input.scheduledFor)
  if (!Number.isFinite(at) || at <= now.getTime()) return { success: false, error: "Choose a time in the future." }
  const cur = await readDelegatedRow(svc, actor.brokerageId, assetId)
  if (!("ok" in cur)) return cur
  const { d, row } = cur
  const fp = marketingAssetFingerprint(row)
  const reopened = marketingApprovalReopened(row, actor.brokerageId)
  if (row.approval_status !== "approved" || d.state !== "approved" || reopened.reopened) return { success: false, error: `This piece is not approved at its current version${reopened.reason ? ` (${reopened.reason})` : ""} — it cannot be queued.` }
  if (delegatedApprovalProgress(d, fp, ["agent"]).missing.length > 0) return { success: false, error: "The agent has not approved this version." }
  const who = await mayAuthor(svc, actor, d, "publish", String(row.asset_type), now)
  if (!("ok" in who)) return who
  if (input.socialAccountId) {
    if (!who.asPrincipal && !who.grant?.connectedAccountIds.includes(input.socialAccountId)) return { success: false, error: "That account is not one the agent let you publish to." }
    const { data, error } = await svc.from("social_media_accounts").select("id").eq("id", input.socialAccountId).eq("brokerage_id", actor.brokerageId).eq("user_id", d.principal_user_id).maybeSingle()
    if (error) return { success: false, error: `The account could not be read (${error.message}).` }
    if (!data) return { success: false, error: "That account is not the agent's." }
  }
  const scheduledFor = new Date(at).toISOString()
  const { data: dup, error: dErr } = await svc.from("social_posts").select("id, platform, scheduled_for, post_brief").eq("brokerage_id", actor.brokerageId).eq("status", "scheduled").eq("post_brief->>delegation_asset_id", assetId)
  if (dErr) return { success: false, error: `The queue could not be read (${dErr.message}) — nothing was scheduled.` }
  const same = ((dup ?? []) as Array<{ id: string; platform: string; scheduled_for: string; post_brief: Record<string, unknown> }>).find((p) => p.platform === input.platform && p.post_brief?.delegation_version === fp)
  if (same) return { success: true, postId: same.id, reused: true }
  const lastAgentApproval = [...(d.approvals ?? [])].reverse().find((a) => a.role === "principal" && a.fingerprint === fp)
  const post = {
    brokerage_id: actor.brokerageId, agent_id: d.principal_agent_id, user_id: d.principal_user_id, content: row.preview_text ?? row.asset_name,
    media_urls: row.asset_url ? [row.asset_url] : [], platform: input.platform, post_type: "custom", status: "scheduled", approval_status: "approved",
    approved_by: lastAgentApproval?.by ?? d.principal_user_id, approved_at: lastAgentApproval?.at ?? now.toISOString(), scheduled_for: scheduledFor,
    social_account_id: input.socialAccountId ?? null, ai_generated: false, listing_id: row.listing_id ?? null, marketing_campaign_id: row.campaign_id ?? null,
    post_brief: { source: SOURCE, delegation_grant_id: who.asPrincipal ? null : who.grant!.grantId, delegation_asset_id: assetId, delegation_version: fp, delegation_staff_user_id: d.preparer_user_id, delegation_scheduled_by: actor.userId, principal_user_id: d.principal_user_id },
  }
  const r = await ledger<{ id: string | null }>(svc, actor, "marketing.delegated.schedule_publish", { type: "marketing_asset", id: assetId }, `marketing_delegated_schedule:${assetId}:${fp}:${input.platform}:${scheduledFor}`, { platform: input.platform, scheduled_for: scheduledFor, grant_id: post.post_brief.delegation_grant_id, version: fp }, async () => {
    const { data, error } = await svc.from("social_posts").insert(post).select("id")
    if (error) return { ok: false, error: error.message as string, id: null }
    const id = ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null
    return id ? { ok: true, error: null, id } : { ok: false, error: "the post was not queued", id: null }
  })
  return r.ok && r.id ? { success: true, postId: r.id, reused: false } : { success: false, error: r.error ?? "The post was not queued." }
}

/**
 * EXECUTION-TIME CHECK for the publisher cron (app/api/cron/publish-social-posts/route.ts). A delegated post is published only
 * if, NOW: the piece still exists, is approved at exactly the version the post was queued with, and — when staff queued it —
 * the grant it relied on is still in force for `publish` (seat active, membership active, in scope, not revoked/expired).
 * Otherwise the post is RETURNED to the agent (status draft + notification). An unreadable check holds the post (never
 * published on "nobody checked").
 */
export async function delegatedQueueVerdict(svc: Db, post: { id: string; brokerage_id?: string | null; post_brief?: unknown }, now: Date = new Date()): Promise<{ verdict: "not_delegated" | "admitted" | "returned" | "unverified"; why: string }> {
  const brief = isObj(post.post_brief) ? post.post_brief : null
  if (!brief || brief.source !== SOURCE) return { verdict: "not_delegated", why: "not delegated work" }
  const B = post.brokerage_id ?? ""
  const assetId = String(brief.delegation_asset_id ?? "")
  const back = async (why: string) => {
    try {
      const { data, error } = await svc.from("social_posts").update({ status: "draft", error_message: `returned to the agent for reassignment: ${why}`, post_brief: { ...brief, rerouted_at: now.toISOString(), reroute_reason: why }, updated_at: now.toISOString() }).eq("id", post.id).eq("brokerage_id", B).eq("status", "scheduled").select("id")
      if (error) return { verdict: "unverified" as const, why: `${why} — and the return was refused (${error.message}); held` }
      if ((data ?? []).length === 1) await notify(svc, B, [String(brief.principal_user_id ?? "")], { type: "marketing.delegated.returned", title: "A scheduled post was returned to you", body: `It was not published: ${why}. Reschedule it yourself or reassign it.`, assetId, priority: "high" })
      return { verdict: "returned" as const, why }
    } catch (e) { return { verdict: "unverified" as const, why: `${why} — return threw (${(e as Error).message}); held` } }
  }
  if (!B || !assetId) return back("the post names no workspace or piece")
  const { data: a, error } = await svc.from("marketing_assets").select("*").eq("id", assetId).eq("brokerage_id", B).maybeSingle()
  if (error) return { verdict: "unverified", why: `the piece could not be read (${error.message})` }
  if (!a) return back("the piece no longer exists")
  const row = a as Record<string, any>
  const d = readDelegation(row.metadata)
  const fp = marketingAssetFingerprint(row)
  if (!d || row.approval_status !== "approved" || d.state !== "approved" || fp !== brief.delegation_version || marketingApprovalReopened(row, B).reopened) return back("the piece changed (or lost its approval) after it was queued — an old approval is never used")
  const scheduledBy = String(brief.delegation_scheduled_by ?? "")
  if (scheduledBy && scheduledBy !== d.principal_user_id) {
    const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: B, staffUserId: scheduledBy, principalUserId: d.principal_user_id, op: "publish", kind: String(row.asset_type), grantId: typeof brief.delegation_grant_id === "string" ? brief.delegation_grant_id : null, now })
    if (!g.ok) return g.code === "unreadable" ? { verdict: "unverified", why: g.reason } : back(`the staff grant it relied on is no longer in force — ${g.reason}`)
  }
  return { verdict: "admitted", why: "grant and approved version hold" }
}

// ─── THE WORK LIST (scoped: the agent sees their own; staff see pieces for agents they hold a LIVE grant for; a team lead
// sees their team members' delegated pieces — never tenant-wide by assumption) ─────────────────────────────────────────

export async function listDelegatedWork(svc: Db, viewer: DelegationActor, now: Date = new Date()): Promise<{ success: true; asPrincipal: any[]; asPreparer: any[]; asTeamLead: any[]; canPrepareFor: Array<{ userId: string; name: string | null; ops: string[]; kinds: string[]; expiresAt: string | null; grantId: string }> } | Fail> {
  if (!viewer.userId || !viewer.brokerageId) return { success: false, error: "Sign in to see delegated marketing." }
  const B = viewer.brokerageId
  const cols = "id, asset_name, asset_type, preview_text, asset_url, thumbnail_url, approval_status, agent_user_id, created_by, metadata, brand, updated_at, visibility_scope, team_id, variants, audience"
  const shape = (r: Record<string, any>) => {
    const d = readDelegation(r.metadata)!
    const fp = marketingAssetFingerprint(r)
    return {
      id: r.id, name: r.asset_name, type: r.asset_type, previewText: r.preview_text, assetUrl: r.asset_url, thumbnailUrl: r.thumbnail_url, approvalStatus: r.approval_status,
      state: d.state, principalUserId: d.principal_user_id, preparedBy: d.preparer_name ?? "office staff", publicAttribution: (isObj(r.brand) ? r.brand.public_attribution : null) ?? d.delivery_identity,
      agentApprovedThisVersion: delegatedApprovalProgress(d, fp, ["agent"]).missing.length === 0, lastReason: [...(d.history ?? [])].reverse().find((h) => h.reason)?.reason ?? null, updatedAt: r.updated_at,
    }
  }
  const mine = await svc.from("marketing_assets").select(cols).eq("brokerage_id", B).eq("agent_user_id", viewer.userId).not("metadata->>delegation", "is", null).order("updated_at", { ascending: false }).limit(100)
  if (mine.error) return { success: false, error: `Your delegated pieces could not be read (${mine.error.message}).` }
  // the viewer as STAFF: only the agents a grant is in force for, right now
  const { data: mems, error: mErr } = await svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", B).eq("user_id", viewer.userId).is("revoked_at", null)
  if (mErr) return { success: false, error: `Your grants could not be read (${mErr.message}).` }
  const principals = [...new Set(((mems ?? []) as any[]).flatMap(parseAgentMarketingGrants).filter((g) => !g.revokedAt).map((g) => g.principalUserId))]
  const canPrepareFor: Array<{ userId: string; name: string | null; ops: string[]; kinds: string[]; expiresAt: string | null; grantId: string }> = []
  for (const p of principals) {
    const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: B, staffUserId: viewer.userId, principalUserId: p, op: "prepare", now })
    if (g.ok) canPrepareFor.push({ userId: p, name: g.principal.name, ops: g.grant.ops, kinds: g.grant.kinds, expiresAt: g.grant.expiresAt, grantId: g.grant.grantId })
  }
  let asPreparer: any[] = []
  if (canPrepareFor.length) {
    const { data, error } = await svc.from("marketing_assets").select(cols).eq("brokerage_id", B).in("agent_user_id", canPrepareFor.map((c) => c.userId)).not("metadata->>delegation", "is", null).order("updated_at", { ascending: false }).limit(200)
    if (error) return { success: false, error: `The pieces you prepare could not be read (${error.message}).` }
    asPreparer = ((data ?? []) as any[]).filter((r) => !!readDelegation(r.metadata)).map(shape)
  }
  // the viewer as TEAM LEAD: delegated pieces of the agents on the teams they lead (teams.team_lead_id — CLAUDE.md §4)
  let asTeamLead: any[] = []
  const { data: led, error: lErr } = await svc.from("teams").select("id").eq("brokerage_id", B).eq("team_lead_id", viewer.userId).is("deleted_at", null)
  if (lErr) return { success: false, error: `Your teams could not be read (${lErr.message}).` }
  const ledIds = ((led ?? []) as Array<{ id: string }>).map((t) => t.id)
  if (ledIds.length) {
    const { data: tm, error: tErr } = await svc.from("team_members").select("agent_id").eq("brokerage_id", B).in("team_id", ledIds).eq("is_active", true)
    if (tErr) return { success: false, error: `Your teams' members could not be read (${tErr.message}).` }
    const agentIds = ((tm ?? []) as Array<{ agent_id: string | null }>).map((t) => t.agent_id).filter((x): x is string => !!x)
    if (agentIds.length) {
      const { data: ags, error: aErr } = await svc.from("agents").select("user_id").eq("brokerage_id", B).in("id", agentIds)
      if (aErr) return { success: false, error: `Your teams' agents could not be read (${aErr.message}).` }
      const userIds = ((ags ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((x): x is string => !!x && x !== viewer.userId)
      if (userIds.length) {
        const { data, error: rErr } = await svc.from("marketing_assets").select(cols).eq("brokerage_id", B).in("agent_user_id", userIds).not("metadata->>delegation", "is", null).limit(200)
        if (rErr) return { success: false, error: `Your teams' pieces could not be read (${rErr.message}).` }
        asTeamLead = ((data ?? []) as any[]).filter((r) => !!readDelegation(r.metadata)).map(shape)
      }
    }
  }
  return { success: true, asPrincipal: ((mine.data ?? []) as any[]).filter((r) => !!readDelegation(r.metadata)).map(shape), asPreparer, asTeamLead, canPrepareFor }
}

/** The tenant's configured review (D20) — written only by a seat with the tenant's aggregated (leadership) view. */
export async function setDelegatedReviewPolicy(svc: Db, actor: DelegationActor, require: string[]): Promise<{ success: true; require: DelegatedReviewKind[] } | Fail> {
  const { resolveViewerHierarchy } = await import("@/lib/kernel/resolve-user-office")
  const h = await resolveViewerHierarchy(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId })
  if (!h.ok) return { success: false, error: `Your access could not be checked (${h.error}) — nothing was changed.` }
  if (!h.scope.aggregate) return { success: false, error: "Only the workspace's leadership sets the review required on delegated marketing." }
  const want = [...new Set(require.filter((x): x is DelegatedReviewKind => (DELEGATED_REVIEW_KINDS as readonly string[]).includes(x)))]
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  const r = await mergeBrokerageSettings(svc, actor.brokerageId, (cur) => ({ [PUBLICATION_APPROVAL_POLICY_KEY]: { ...(isObj(cur[PUBLICATION_APPROVAL_POLICY_KEY]) ? (cur[PUBLICATION_APPROVAL_POLICY_KEY] as Record<string, unknown>) : {}), delegated_review: want } }), { policy: { type: "user", userId: actor.userId, reason: "delegated marketing review requirement (D20)" } })
  return r.ok ? { success: true, require: want } : { success: false, error: r.error }
}
