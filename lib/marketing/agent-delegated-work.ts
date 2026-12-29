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
  // queued NEWSLETTERS that relied on this grant / this piece — the ONE execution check decides each, now (it returns a stale
  // one to the agent exactly as the send cron would)
  let aq = svc.from("marketing_assets").select("id, metadata").eq("brokerage_id", brokerageId).eq("source_table", "newsletter_campaigns")
  if (where.assetId) aq = aq.eq("id", where.assetId)
  const { data: arows, error: aErr } = await aq
  if (aErr) throw new Error(`the queued newsletters could not be read (${aErr.message})`)
  const nlIds = ((arows ?? []) as Array<{ metadata: unknown }>).flatMap((r) => ((readDelegation(r.metadata)?.sends as Array<Record<string, any>> | undefined) ?? []).filter((s) => !where.grantId || s.grant_id === where.grantId).map((s) => String(s.newsletter_id)))
  if (nlIds.length) {
    const { data: nls, error: nErr } = await svc.from("newsletter_campaigns").select("id, brokerage_id").eq("brokerage_id", brokerageId).eq("status", "scheduled").in("id", [...new Set(nlIds)])
    if (nErr) throw new Error(`the queued newsletters could not be read (${nErr.message})`)
    for (const nl of (nls ?? []) as Array<{ id: string; brokerage_id: string }>) {
      const v = await delegatedQueueVerdict(svc, nl, now, "newsletter_campaigns")
      if (v.verdict === "returned") n++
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
  /** THE PRODUCER SEAM: a producer with its own creation door (lead magnets, QR art, lane 157D's books / PDF decks) names the
   *  GRANT kind it consumes and the record it created — the studio row is then the person-facing queue entry for that record. */
  grantKind?: string | null
  sourceTable?: string | null
  sourceId?: string | null
}

/** marketing_assets.asset_type — the live CHECK (scripts/check-vocabularies.ts). A producer kind outside it files as `template`. */
const STUDIO_ASSET_TYPES = ["ad_creative", "blog", "graphic", "image", "mailer", "newsletter", "podcast", "qr", "script", "snippet", "social_post", "template", "video"] as const

export async function prepareDelegatedAsset(svc: Db, actor: DelegationActor, input: PrepareDelegatedInput, now: Date = new Date()): Promise<{ success: true; assetId: string; grantId: string; publicAttribution: string } | Fail> {
  if (!actor.userId || !actor.brokerageId) return { success: false, error: "Your workspace couldn't be confirmed. Sign in again." }
  const name = String(input.assetName ?? "").trim().slice(0, 200)
  if (!name) return { success: false, error: "Name the piece." }
  const grantKind = input.grantKind ?? input.assetType
  if (!(STUDIO_ASSET_TYPES as readonly string[]).includes(input.assetType) || !(AGENT_GRANT_ARTIFACT_KINDS as readonly string[]).includes(grantKind)) return { success: false, error: `'${grantKind}' is not a piece that can be prepared for an agent.` }
  const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: actor.brokerageId, staffUserId: actor.userId, principalUserId: input.principalUserId, op: "prepare", kind: grantKind, now })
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
    delivery_identity: publicAttribution, state: "draft", version: null, approvals: [], grant_kind: grantKind,
    history: [{ at: now.toISOString(), by: actor.userId, event: "prepared" }],
  }
  const row = {
    brokerage_id: actor.brokerageId, agent_user_id: g.principal.userId, created_by: actor.userId, campaign_id: input.campaignId ?? null,
    listing_id: input.listingId ?? null, contact_id: input.contactId ?? null, asset_type: input.assetType, asset_name: name,
    preview_text: input.previewText ?? null, asset_url: input.assetUrl ?? null, thumbnail_url: input.thumbnailUrl ?? null,
    tags: input.tags ?? [], visibility_scope: "agent", approval_status: "pending", brand, metadata: { delegation },
    source_table: input.sourceTable ?? null, source_id: input.sourceId ?? null,
  }
  const r = await ledger<{ id: string | null }>(svc, actor, "marketing.delegated.prepare", { type: "agent", id: g.principal.agentId }, `marketing_delegated_prepare:${g.grant.grantId}:${now.toISOString()}:${name}`, { grant_id: g.grant.grantId, principal_user_id: g.principal.userId, asset_type: input.assetType }, async () => {
    const { data, error } = await svc.from("marketing_assets").insert(row).select("id")
    if (error) return { ok: false, error: error.message as string, id: null }
    const id = ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null
    return id ? { ok: true, error: null, id } : { ok: false, error: "the piece was not saved", id: null }
  })
  return r.ok && r.id ? { success: true, assetId: r.id, grantId: g.grant.grantId, publicAttribution } : { success: false, error: r.error ?? "The piece was not saved." }
}

/** The GRANT kind a delegated row consumes (a producer row files as `template` but consumes e.g. `lead_magnet`). */
const kindOf = (row: Record<string, any>, d: DelegationMeta) => (typeof d.grant_kind === "string" ? d.grant_kind : String(row.asset_type))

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
  const who = await mayAuthor(svc, actor, cur.d, "edit", kindOf(cur.row, cur.d), now)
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
  // THE RECEIPT (wave 157, lane 157Q — Law 5): an edit of a piece prepared for an agent (it voids any approval it changes) is recorded
  // like the grant it acts under. The cycle is the piece's prior history length and the fingerprint the edit produces.
  const saved = await ledger(svc, actor, "marketing.delegated_asset.edit", { type: "marketing_asset", id: assetId }, `marketing_delegated_edit:${assetId}:${(cur.d.history ?? []).length}:${after}`, { grant_id: cur.d.grant_id, as_principal: who.asPrincipal, changed, fingerprint_before: before, fingerprint_after: after }, async () => {
    const { data, error } = await svc.from("marketing_assets").update({ ...update, ...(changed ? { approval_status: "pending" } : {}), metadata: meta, updated_at: nowIso }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
    if (error) return { ok: false, error: `The edit was not saved (${error.message}).` }
    if ((data ?? []).length !== 1) return { ok: false, error: "That piece is not in your workspace (or no longer exists); nothing was changed." }
    return { ok: true }
  })
  if (!saved.ok) return { success: false, error: saved.error ?? "The edit was not saved." }
  let returned = 0
  if (changed) {
    try { returned = await returnQueuedWork(svc, actor.brokerageId, { assetId }, "the piece was edited after it was approved", now) } catch (e) { console.error(`[agent-delegated-work] edit saved; queued posts will be held at publish time: ${(e as Error).message}`) }
  }
  return { success: true, approvalsInvalidated: changed && wasApproved, returnedPosts: returned }
}

export async function submitDelegatedAsset(svc: Db, actor: DelegationActor, assetId: string, now: Date = new Date()): Promise<{ success: true; notified: number; requiredReviews: string[] } | Fail> {
  const cur = await readDelegatedRow(svc, actor.brokerageId, assetId)
  if (!("ok" in cur)) return cur
  const who = await mayAuthor(svc, actor, cur.d, "submit", kindOf(cur.row, cur.d), now)
  if (!("ok" in who)) return who
  if (cur.row.approval_status === "approved" && cur.d.state === "approved") return { success: false, error: "This piece is already approved." }
  const fp = marketingAssetFingerprint(cur.row)
  const nowIso = now.toISOString()
  const d: DelegationMeta = { ...cur.d, state: "submitted", version: fp, history: [...(cur.d.history ?? []), { at: nowIso, by: actor.userId, event: "submitted", fingerprint: fp }] }
  const saved = await ledger(svc, actor, "marketing.delegated_asset.submit", { type: "marketing_asset", id: assetId }, `marketing_delegated_submit:${assetId}:${(cur.d.history ?? []).length}:${fp}`, { grant_id: cur.d.grant_id, as_principal: who.asPrincipal, fingerprint: fp }, async () => {
    const { data, error } = await svc.from("marketing_assets").update({ approval_status: "pending", metadata: { ...(isObj(cur.row.metadata) ? cur.row.metadata : {}), delegation: d }, updated_at: nowIso }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
    if (error) return { ok: false, error: `The piece was not submitted (${error.message}).` }
    if ((data ?? []).length !== 1) return { ok: false, error: "That piece is not in your workspace (or no longer exists); nothing was submitted." }
    return { ok: true }
  })
  if (!saved.ok) return { success: false, error: saved.error ?? "The piece was not submitted." }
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
  const saved = await ledger(svc, actor, input.decision === "reject" ? "marketing.delegated_asset.reject" : "marketing.delegated_asset.request_edits", { type: "marketing_asset", id: assetId }, `marketing_delegated_${input.decision}:${assetId}:${(d.history ?? []).length}`, { grant_id: d.grant_id, decision: input.decision, reason }, async () => {
    const { data, error } = await svc.from("marketing_assets").update({ approval_status: input.decision === "reject" ? "rejected" : "pending", metadata: meta, updated_at: nowIso }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
    if (error) return { ok: false, error: `The decision was not saved (${error.message}).` }
    if ((data ?? []).length !== 1) return { ok: false, error: "That piece is not in your workspace (or no longer exists); nothing was changed." }
    return { ok: true }
  })
  if (!saved.ok) return { success: false, error: saved.error ?? "The decision was not saved." }
  await notify(svc, actor.brokerageId, [d.preparer_user_id], { type: input.decision === "reject" ? "marketing.delegated.rejected" : "marketing.delegated.changes_requested", title: input.decision === "reject" ? "A piece you prepared was rejected" : "Edits requested on a piece you prepared", body: `"${row.asset_name}": ${reason}`, assetId, priority: "medium" })
  try { await returnQueuedWork(svc, actor.brokerageId, { assetId }, input.decision === "reject" ? `the piece was rejected (${reason})` : `edits were requested (${reason})`, now) } catch (e) { console.error(`[agent-delegated-work] queued posts will be held at publish time: ${(e as Error).message}`) }
  return { success: true }
}

// ─── QUEUE + EXECUTION ───────────────────────────────────────────────────────────────────────────────────────────────

/** QUEUE an approved delegated piece as a scheduled social post FOR THE AGENT. Publishing is a SEPARATE authorization (D16):
 *  the agent may always queue their own approved piece; staff need the grant's `publish` op (and only the agent's own
 *  connected accounts the grant names). The post names the grant and the version it relied on — the cron checks both. */
export async function scheduleDelegatedSocialPost(svc: Db, actor: DelegationActor, assetId: string, input: { platform: string; scheduledFor: string; socialAccountId?: string | null }, now: Date = new Date()): Promise<{ success: true; postId: string; reused: boolean } | (Fail & { choices?: Array<{ id: string; name: string }> })> {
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
  const who = await mayAuthor(svc, actor, d, "publish", kindOf(row, d), now)
  if (!("ok" in who)) return who
  // THE DESTINATION IS DECIDED HERE AND IS NEVER LEFT EMPTY. The publisher reads exactly ONE account by social_posts.social_account_id
  // (app/api/cron/publish-social-posts, step 3); a post queued without one answered "queued" here and failed at its publish time —
  // which is what the delegation panel produced, because it names a platform and a time and no account. So: the account named,
  // or — when none is named — the agent's ONE active connected account on that platform that THIS actor may publish to (the agent:
  // any of their own; staff: only an account the grant names, D16). None → refused in words and nothing is queued; more than one
  // → refused WITH the choices, so the caller asks which.
  const mayUse = (accountId: string) => who.asPrincipal || !!who.grant?.connectedAccountIds.includes(accountId)
  let destinationId: string
  if (input.socialAccountId) {
    if (!mayUse(input.socialAccountId)) return { success: false, error: "That account is not one the agent let you publish to." }
    const { data, error } = await svc.from("social_media_accounts").select("id, platform, is_active").eq("id", input.socialAccountId).eq("brokerage_id", actor.brokerageId).eq("user_id", d.principal_user_id).maybeSingle()
    if (error) return { success: false, error: `The account could not be read (${error.message}).` }
    if (!data) return { success: false, error: "That account is not the agent's." }
    const named = data as { id: string; platform: string | null; is_active: boolean | null }
    if (named.platform !== input.platform) return { success: false, error: `That is a ${named.platform ?? "different"} account — choose one of the agent's ${input.platform} accounts for a ${input.platform} post.` }
    if (named.is_active !== true) return { success: false, error: "That account is disconnected — it must be reconnected before a post can be queued to it." }
    destinationId = named.id
  } else {
    const { data, error } = await svc.from("social_media_accounts").select("id, account_name").eq("brokerage_id", actor.brokerageId).eq("user_id", d.principal_user_id).eq("platform", input.platform).eq("is_active", true)
    if (error) return { success: false, error: `The agent's connected accounts could not be read (${error.message}) — nothing was scheduled.` }
    const usable = ((data ?? []) as Array<{ id: string; account_name: string | null }>).filter((a) => mayUse(a.id))
    if (usable.length === 0) {
      return { success: false, error: who.asPrincipal
        ? `You have no connected ${input.platform} account — connect one before queueing this post. Nothing was scheduled.`
        : `The agent has not named a connected ${input.platform} account you may post to — ask them to add one to your grant. Nothing was scheduled.` }
    }
    if (usable.length > 1) return { success: false, error: `There are ${usable.length} ${input.platform} accounts this could go to — choose one.`, choices: usable.map((a) => ({ id: a.id, name: a.account_name ?? "Unnamed account" })) }
    destinationId = usable[0].id
  }
  const scheduledFor = new Date(at).toISOString()
  const { data: dup, error: dErr } = await svc.from("social_posts").select("id, platform, scheduled_for, social_account_id, post_brief").eq("brokerage_id", actor.brokerageId).eq("status", "scheduled").eq("post_brief->>delegation_asset_id", assetId)
  if (dErr) return { success: false, error: `The queue could not be read (${dErr.message}) — nothing was scheduled.` }
  // The same version to the same ACCOUNT is the same post; the same version to the agent's other account on that platform is not.
  const same = ((dup ?? []) as Array<{ id: string; platform: string; scheduled_for: string; social_account_id: string | null; post_brief: Record<string, unknown> }>).find((p) => p.platform === input.platform && p.social_account_id === destinationId && p.post_brief?.delegation_version === fp)
  if (same) return { success: true, postId: same.id, reused: true }
  const lastAgentApproval = [...(d.approvals ?? [])].reverse().find((a) => a.role === "principal" && a.fingerprint === fp)
  const post = {
    brokerage_id: actor.brokerageId, agent_id: d.principal_agent_id, user_id: d.principal_user_id, content: row.preview_text ?? row.asset_name,
    media_urls: row.asset_url ? [row.asset_url] : [], platform: input.platform, post_type: "custom", status: "scheduled", approval_status: "approved",
    approved_by: lastAgentApproval?.by ?? d.principal_user_id, approved_at: lastAgentApproval?.at ?? now.toISOString(), scheduled_for: scheduledFor,
    social_account_id: destinationId, ai_generated: false, listing_id: row.listing_id ?? null, marketing_campaign_id: row.campaign_id ?? null,
    post_brief: { source: SOURCE, delegation_grant_id: who.asPrincipal ? null : who.grant!.grantId, delegation_asset_id: assetId, delegation_version: fp, delegation_staff_user_id: d.preparer_user_id, delegation_scheduled_by: actor.userId, principal_user_id: d.principal_user_id },
  }
  const r = await ledger<{ id: string | null }>(svc, actor, "marketing.delegated.schedule_publish", { type: "marketing_asset", id: assetId }, `marketing_delegated_schedule:${assetId}:${fp}:${input.platform}:${destinationId}:${scheduledFor}`, { platform: input.platform, scheduled_for: scheduledFor, grant_id: post.post_brief.delegation_grant_id, version: fp }, async () => {
    // The tenant stamp is written AT the insert, where it can be read (test:ai-insight-tenant D1 cannot follow `post` into this
    // closure and fails closed on a row it cannot prove is stamped).
    const { data, error } = await svc.from("social_posts").insert({ ...post, brokerage_id: actor.brokerageId }).select("id")
    if (error) return { ok: false, error: error.message as string, id: null }
    const id = ((data ?? []) as Array<{ id: string }>)[0]?.id ?? null
    return id ? { ok: true, error: null, id } : { ok: false, error: "the post was not queued", id: null }
  })
  return r.ok && r.id ? { success: true, postId: r.id, reused: false } : { success: false, error: r.error ?? "The post was not queued." }
}

// ─── SEND (the agent's separate `send` authorization) — the EXISTING newsletter queue ───────────────────────────────────

/** QUEUE an approved delegated NEWSLETTER on the existing newsletter rail (newsletter_campaigns + its
 *  newsletter_scheduled_sends ledger row — the shape app/actions/newsletter/schedule-newsletter.ts writes and
 *  app/api/cron/publish-newsletters drains through dispatchEmail's consent / suppression / compliance gates). The send goes
 *  out under the AGENT's identity (agent_id = the agent, created_by = the agent's users.id — the cron's sender and its
 *  subscriber scope); staff need the agent's `send` grant, and the agent's approval at the CURRENT version. The piece records
 *  which grant + version the send relied on — the cron re-checks both at send time (delegatedQueueVerdict). */
export async function queueDelegatedNewsletterSend(svc: Db, actor: DelegationActor, assetId: string, input: { sendAt: string }, now: Date = new Date()): Promise<{ success: true; newsletterId: string; reused: boolean } | Fail> {
  const at = Date.parse(input.sendAt)
  if (!Number.isFinite(at) || at <= now.getTime()) return { success: false, error: "Choose a send time in the future." }
  const cur = await readDelegatedRow(svc, actor.brokerageId, assetId)
  if (!("ok" in cur)) return cur
  const { d, row } = cur
  if (row.asset_type !== "newsletter") return { success: false, error: "Only a newsletter piece is sent on the newsletter rail." }
  const fp = marketingAssetFingerprint(row)
  const reopened = marketingApprovalReopened(row, actor.brokerageId)
  if (row.approval_status !== "approved" || d.state !== "approved" || reopened.reopened || delegatedApprovalProgress(d, fp, ["agent"]).missing.length > 0) return { success: false, error: `This newsletter is not approved by the agent at its current version${reopened.reason ? ` (${reopened.reason})` : ""} — it cannot be queued.` }
  const who = await mayAuthor(svc, actor, d, "send", kindOf(row, d), now)
  if (!("ok" in who)) return who
  const sends = Array.isArray(d.sends) ? (d.sends as Array<Record<string, any>>) : []
  const prior = sends.find((s) => s.version === fp && typeof s.newsletter_id === "string")
  if (prior) {
    const { data, error } = await svc.from("newsletter_campaigns").select("id, status").eq("id", prior.newsletter_id).eq("brokerage_id", actor.brokerageId).maybeSingle()
    if (error) return { success: false, error: `The send queue could not be read (${error.message}) — nothing was queued.` }
    if (data && ["scheduled", "sending", "sent"].includes(String((data as { status: string }).status))) return { success: true, newsletterId: prior.newsletter_id, reused: true }
  }
  const sendDate = new Date(at).toISOString()
  const grantId = who.asPrincipal ? null : who.grant?.grantId ?? null
  const r = await ledger<{ id: string | null }>(svc, actor, "marketing.delegated.queue_send", { type: "marketing_asset", id: assetId }, `marketing_delegated_send:${assetId}:${fp}:${sendDate}`, { grant_id: grantId, version: fp, send_date: sendDate }, async () => {
    const { data: nl, error } = await svc.from("newsletter_campaigns").insert({
      brokerage_id: actor.brokerageId, agent_id: d.principal_agent_id, created_by: d.principal_user_id, campaign_name: row.asset_name, subject_line: row.asset_name,
      content: row.preview_text ?? null, approval_status: "approved", status: "scheduled", send_date: sendDate, marketing_campaign_id: row.campaign_id ?? null,
    }).select("id")
    if (error) return { ok: false, error: error.message as string, id: null }
    const id = ((nl ?? []) as Array<{ id: string }>)[0]?.id ?? null
    if (!id) return { ok: false, error: "the newsletter was not queued", id: null }
    const { error: lErr } = await svc.from("newsletter_scheduled_sends").insert({ brokerage_id: actor.brokerageId, newsletter_id: id, agent_id: d.principal_agent_id, subject_line: row.asset_name, preview_text: row.preview_text ?? null, scheduled_time: sendDate, send_status: "scheduled" }).select("id")
    if (lErr) console.error(`[agent-delegated-work] newsletter ${id} queued; its scheduled-send ledger row was refused: ${lErr.message}`)
    const nd = { ...d, sends: [...sends, { newsletter_id: id, grant_id: grantId, version: fp, scheduled_by: actor.userId, queued_at: now.toISOString() }], history: [...(d.history ?? []), { at: now.toISOString(), by: actor.userId, event: "send_queued", fingerprint: fp }] }
    const { data: up, error: uErr } = await svc.from("marketing_assets").update({ source_table: "newsletter_campaigns", source_id: id, metadata: { ...(isObj(row.metadata) ? row.metadata : {}), delegation: nd }, updated_at: now.toISOString() }).eq("id", assetId).eq("brokerage_id", actor.brokerageId).select("id")
    if (uErr || (up ?? []).length !== 1) {
      // the piece could not record what the send relies on — the send must not go out unchecked: take it back off the queue
      const { error: offErr } = await svc.from("newsletter_campaigns").update({ status: "draft", defer_reason: "the delegated piece could not record this send — not sent" }).eq("id", id).eq("brokerage_id", actor.brokerageId).select("id")
      if (offErr) console.error(`[agent-delegated-work] newsletter ${id} could not be taken off the queue: ${offErr.message}`)
      return { ok: false, error: `the send was not recorded on the piece (${uErr?.message ?? "0 rows"}) — nothing will be sent`, id: null }
    }
    return { ok: true, error: null, id }
  })
  return r.ok && r.id ? { success: true, newsletterId: r.id, reused: false } : { success: false, error: r.error ?? "The newsletter was not queued." }
}

// ─── SPEND (the agent's separate `spend` authorization) — a PAID RENDER of the agent's avatar video ────────────────────

/**
 * May staff start a PAID avatar render for the agent? (app/api/did/generate-video/route.ts calls this when the body names
 * `for_agent_user_id`.) `spend` here is exactly one thing: committing the TENANT's vendor budget to a render the AGENT already
 * approved — the agent's `spend` grant, an approved delegated script / video piece at its current version whose text IS the
 * script being rendered, and the agent's own video project. The route then decides voice and likeness for THE AGENT
 * (lib/did/speech-route.ts — the agent's licence and consent still decide) and still passes the vendor budget gate
 * (runPaidEgress). Ad money is NOT this authority: it stays with the spend_publication rule (decideMarketingApproval).
 */
export async function authorizeDelegatedRender(svc: Db, input: { brokerageId: string; staffUserId: string; principalUserId: string; assetId: string; videoProjectId: string; script: string; now?: Date }): Promise<{ ok: true; speakerUserId: string; principalAgentId: string; grantId: string } | { ok: false; status: number; error: string }> {
  const now = input.now ?? new Date()
  if (!input.assetId) return { ok: false, status: 400, error: "Name the approved script piece this video renders." }
  const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: input.brokerageId, staffUserId: input.staffUserId, principalUserId: input.principalUserId, op: "spend", kind: "video", now })
  if (!g.ok) return { ok: false, status: g.code === "unreadable" ? 500 : 403, error: `You can't start a paid render for this agent: ${g.reason}. Nothing was rendered or charged.` }
  const cur = await readDelegatedRow(svc, input.brokerageId, input.assetId)
  if (!("ok" in cur)) return { ok: false, status: 404, error: cur.error }
  const { d, row } = cur
  if (d.principal_user_id !== input.principalUserId || !["script", "video"].includes(String(row.asset_type))) return { ok: false, status: 403, error: "That piece is not this agent's video script." }
  const fp = marketingAssetFingerprint(row)
  if (row.approval_status !== "approved" || d.state !== "approved" || marketingApprovalReopened(row, input.brokerageId).reopened || delegatedApprovalProgress(d, fp, ["agent"]).missing.length > 0) return { ok: false, status: 409, error: "The agent has not approved this script at its current version — nothing was rendered or charged." }
  if (String(row.preview_text ?? "").trim() !== String(input.script ?? "").trim()) return { ok: false, status: 409, error: "The script differs from the one the agent approved — nothing was rendered or charged." }
  const { data: p, error } = await svc.from("ai_video_projects").select("id, agent_id").eq("id", input.videoProjectId).eq("brokerage_id", input.brokerageId).maybeSingle()
  if (error) return { ok: false, status: 500, error: `The video project could not be read (${error.message}) — nothing was rendered or charged.` }
  if (!p || (p as { agent_id: string | null }).agent_id !== g.principal.agentId) return { ok: false, status: 403, error: "That video project is not this agent's." }
  return { ok: true, speakerUserId: g.principal.userId, principalAgentId: g.principal.agentId, grantId: g.grant.grantId }
}

/** The AGENT confirms a grant their team lead / broker issued — it then no longer rests on that grantor's authority. */
export async function confirmAgentDelegation(svc: Db, actor: DelegationActor, input: { staffUserId: string; grantId: string }, now: Date = new Date()): Promise<{ success: true } | Fail> {
  const { data: mems, error } = await svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", actor.brokerageId).eq("user_id", input.staffUserId).is("revoked_at", null)
  if (error) return { success: false, error: `The grant could not be read (${error.message}) — nothing was changed.` }
  const hit = ((mems ?? []) as any[]).map((m) => ({ m, g: parseAgentMarketingGrants(m).find((x) => x.grantId === input.grantId) })).find((x) => !!x.g)
  if (!hit?.g || hit.g.revokedAt) return { success: false, error: "That grant is not in force here." }
  if (hit.g.principalUserId !== actor.userId) return { success: false, error: "Only the agent the grant is for can confirm it." }
  const prior = isObj(hit.m.permissions) ? hit.m.permissions : {}
  const list = (Array.isArray(prior[MARKETING_AGENT_GRANTS_KEY]) ? (prior[MARKETING_AGENT_GRANTS_KEY] as unknown[]) : []).map((e) => (isObj(e) && e.grant_id === input.grantId ? { ...e, confirmed_by_principal_at: now.toISOString() } : e))
  const r = await ledger(svc, actor, "marketing.delegation.agent_confirm", { type: "organization_member", id: hit.m.id }, `marketing_agent_confirm:${input.grantId}`, { grant_id: input.grantId }, async () => {
    const { data, error: uErr } = await svc.from("organization_members").update({ permissions: { ...prior, [MARKETING_AGENT_GRANTS_KEY]: list }, updated_at: now.toISOString() }).eq("id", hit.m.id).eq("brokerage_id", actor.brokerageId).is("revoked_at", null).select("id")
    if (uErr) return { ok: false, error: uErr.message as string }
    return (data ?? []).length === 1 ? { ok: true, error: null } : { ok: false, error: "0 rows matched — nothing was confirmed" }
  })
  return r.ok ? { success: true } : { success: false, error: r.error ?? "Not confirmed." }
}

// ─── EXECUTION ────────────────────────────────────────────────────────────────────────────────────────────────────────

type DelegatedQueue = "social_posts" | "newsletter_campaigns"

/**
 * THE ONE EXECUTION-TIME CHECK for every queue a delegated piece rides — the social publisher cron
 * (app/api/cron/publish-social-posts/route.ts, `queue` social_posts) and the newsletter send cron
 * (app/api/cron/publish-newsletters/route.ts, `queue` newsletter_campaigns). The item goes out only if, NOW: the piece still
 * exists, is approved at exactly the version it was queued with, and — when staff queued it — the grant it relied on is still
 * in force for the operation (`publish` / `send`: seat active, membership active, in scope, grantor still covering the agent,
 * not revoked / expired). Otherwise the item is RETURNED to the agent (status draft + notification). An unreadable check holds
 * it (never sent on "nobody checked").
 */
export async function delegatedQueueVerdict(svc: Db, item: { id: string; brokerage_id?: string | null; post_brief?: unknown; social_account_id?: string | null }, now: Date = new Date(), queue: DelegatedQueue = "social_posts"): Promise<{ verdict: "not_delegated" | "admitted" | "returned" | "unverified"; why: string }> {
  const B = item.brokerage_id ?? ""
  let ref: { assetId: string; version: unknown; scheduledBy: string; grantId: string | null; principal: string }
  let assetRow: Record<string, any> | null = null
  if (queue === "social_posts") {
    const brief = isObj(item.post_brief) ? item.post_brief : null
    if (!brief || brief.source !== SOURCE) return { verdict: "not_delegated", why: "not delegated work" }
    ref = { assetId: String(brief.delegation_asset_id ?? ""), version: brief.delegation_version, scheduledBy: String(brief.delegation_scheduled_by ?? ""), grantId: typeof brief.delegation_grant_id === "string" ? brief.delegation_grant_id : null, principal: String(brief.principal_user_id ?? "") }
  } else {
    if (!B) return { verdict: "not_delegated", why: "no workspace" }
    const { data, error } = await svc.from("marketing_assets").select("*").eq("brokerage_id", B).eq("source_table", "newsletter_campaigns").eq("source_id", item.id)
    if (error) return { verdict: "unverified", why: `the delegated piece behind this newsletter could not be read (${error.message})` }
    const rows = ((data ?? []) as Array<Record<string, any>>).filter((r) => !!readDelegation(r.metadata))
    if (!rows.length) return { verdict: "not_delegated", why: "not delegated work" }
    assetRow = rows[0]
    const d0 = readDelegation(assetRow.metadata)!
    const s = (Array.isArray(d0.sends) ? (d0.sends as Array<Record<string, any>>) : []).find((x) => x.newsletter_id === item.id)
    ref = { assetId: String(assetRow.id), version: s?.version ?? null, scheduledBy: String(s?.scheduled_by ?? ""), grantId: typeof s?.grant_id === "string" ? s.grant_id : null, principal: d0.principal_user_id }
  }
  const back = async (why: string): Promise<{ verdict: "returned" | "unverified"; why: string }> => {
    try {
      const nowIso = now.toISOString()
      const q = queue === "social_posts"
        ? svc.from("social_posts").update({ status: "draft", error_message: `returned to the agent for reassignment: ${why}`, post_brief: { ...(item.post_brief as Record<string, unknown>), rerouted_at: nowIso, reroute_reason: why }, updated_at: nowIso }).eq("id", item.id).eq("brokerage_id", B).eq("status", "scheduled")
        : svc.from("newsletter_campaigns").update({ status: "draft", defer_reason: `returned to the agent for reassignment: ${why}`.slice(0, 300) }).eq("id", item.id).eq("brokerage_id", B).eq("status", "scheduled")
      const { data, error } = await q.select("id")
      if (error) return { verdict: "unverified", why: `${why} — and the return was refused (${error.message}); held` }
      if ((data ?? []).length === 1) await notify(svc, B, [ref.principal], { type: "marketing.delegated.returned", title: queue === "social_posts" ? "A scheduled post was returned to you" : "A scheduled newsletter was returned to you", body: `It was not ${queue === "social_posts" ? "published" : "sent"}: ${why}. Reschedule it yourself or reassign it.`, assetId: ref.assetId || item.id, priority: "high" })
      return { verdict: "returned", why }
    } catch (e) { return { verdict: "unverified", why: `${why} — return threw (${(e as Error).message}); held` } }
  }
  if (!B || !ref.assetId) return back("the item names no workspace or piece")
  if (!assetRow) {
    const { data: a, error } = await svc.from("marketing_assets").select("*").eq("id", ref.assetId).eq("brokerage_id", B).maybeSingle()
    if (error) return { verdict: "unverified", why: `the piece could not be read (${error.message})` }
    if (!a) return back("the piece no longer exists")
    assetRow = a as Record<string, any>
  }
  const row = assetRow
  const d = readDelegation(row.metadata)
  const fp = marketingAssetFingerprint(row)
  if (!d || row.approval_status !== "approved" || d.state !== "approved" || fp !== ref.version || marketingApprovalReopened(row, B).reopened) return back("the piece changed (or lost its approval) after it was queued — an old approval is never used")
  if (ref.scheduledBy && ref.scheduledBy !== d.principal_user_id) {
    const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: B, staffUserId: ref.scheduledBy, principalUserId: d.principal_user_id, op: queue === "social_posts" ? "publish" : "send", kind: kindOf(row, d), grantId: ref.grantId, now })
    if (!g.ok) return g.code === "unreadable" ? { verdict: "unverified", why: g.reason } : back(`the staff grant it relied on is no longer in force — ${g.reason}`)
    // THE DESTINATION IS PART OF WHAT THE GRANT AUTHORIZED (D16): staff publish only to an account of the agent's that the grant names.
    // A post naming no account, or one the grant does not name, goes BACK to the agent — never on to the publisher, which would fail
    // it at its account read (or post where the agent never agreed).
    if (queue === "social_posts") {
      const destination = typeof item.social_account_id === "string" ? item.social_account_id : ""
      if (!destination) return back("it names no connected account to post to")
      if (!g.grant.connectedAccountIds.includes(destination)) return back("the staff grant it relied on does not name the account this post would go to")
    }
  }
  return { verdict: "admitted", why: "grant and approved version hold" }
}

// ─── THE ONE PERSON-FACING QUEUE: search / filter, revision history, real sent / published receipts ───────────────────
// Scoped: the agent sees their own; staff see pieces for agents they hold a LIVE grant for; a team lead sees their team's;
// a tenant ADMIN (the C5 roster) sees the agents its C34 hierarchy reaches — the aggregated view only with tenant leadership.

export interface DelegatedWorkFilters { agentUserId?: string | null; kind?: string | null; state?: string | null; listingId?: string | null; campaignId?: string | null; q?: string | null }
type PrepareFor = { userId: string; name: string | null; ops: string[]; kinds: string[]; expiresAt: string | null; grantId: string }

export async function listDelegatedWork(svc: Db, viewer: DelegationActor, now: Date = new Date(), filters: DelegatedWorkFilters = {}): Promise<{ success: true; asPrincipal: any[]; asPreparer: any[]; asTeamLead: any[]; asOversight: any[]; canPrepareFor: PrepareFor[] } | Fail> {
  if (!viewer.userId || !viewer.brokerageId) return { success: false, error: "Sign in to see delegated marketing." }
  const B = viewer.brokerageId
  const cols = "id, asset_name, asset_type, preview_text, asset_url, thumbnail_url, approval_status, agent_user_id, created_by, metadata, brand, updated_at, visibility_scope, team_id, variants, audience, listing_id, campaign_id, source_table, source_id"
  const rowsFor = async (userIds: string[] | "all"): Promise<{ ok: true; rows: Array<Record<string, any>> } | { ok: false; error: string }> => {
    if (userIds !== "all" && !userIds.length) return { ok: true, rows: [] }
    let q = svc.from("marketing_assets").select(cols).eq("brokerage_id", B).not("metadata->>delegation", "is", null)
    if (userIds !== "all") q = q.in("agent_user_id", userIds)
    const { data, error } = await q.order("updated_at", { ascending: false }).limit(300)
    if (error) return { ok: false, error: error.message }
    return { ok: true, rows: ((data ?? []) as Array<Record<string, any>>).filter((r) => !!readDelegation(r.metadata)) }
  }
  const mine = await rowsFor([viewer.userId])
  if (!mine.ok) return { success: false, error: `Your delegated pieces could not be read (${mine.error}).` }
  // the viewer as STAFF: only the agents a grant is in force for, right now
  const { data: mems, error: mErr } = await svc.from("organization_members").select("id, user_id, scope_kind, location_id, team_id, permissions").eq("brokerage_id", B).eq("user_id", viewer.userId).is("revoked_at", null)
  if (mErr) return { success: false, error: `Your grants could not be read (${mErr.message}).` }
  const principals = [...new Set(((mems ?? []) as any[]).flatMap(parseAgentMarketingGrants).filter((g) => !g.revokedAt).map((g) => g.principalUserId))]
  const canPrepareFor: PrepareFor[] = []
  for (const p of principals) {
    const g = await resolveAgentMarketingGrant(svc as never, { brokerageId: B, staffUserId: viewer.userId, principalUserId: p, op: "prepare", now })
    if (g.ok) canPrepareFor.push({ userId: p, name: g.principal.name, ops: g.grant.ops, kinds: g.grant.kinds, expiresAt: g.grant.expiresAt, grantId: g.grant.grantId })
  }
  const prep = await rowsFor(canPrepareFor.map((c) => c.userId))
  if (!prep.ok) return { success: false, error: `The pieces you prepare could not be read (${prep.error}).` }
  const agentUsersOf = async (agentIds: string[]): Promise<string[] | null> => {
    if (!agentIds.length) return []
    const { data, error } = await svc.from("agents").select("user_id").eq("brokerage_id", B).in("id", agentIds)
    if (error) return null
    return ((data ?? []) as Array<{ user_id: string | null }>).map((a) => a.user_id).filter((x): x is string => !!x && x !== viewer.userId)
  }
  // the viewer as TEAM LEAD (teams.team_lead_id — CLAUDE.md §4)
  const { data: led, error: lErr } = await svc.from("teams").select("id").eq("brokerage_id", B).eq("team_lead_id", viewer.userId).is("deleted_at", null)
  if (lErr) return { success: false, error: `Your teams could not be read (${lErr.message}).` }
  const ledIds = ((led ?? []) as Array<{ id: string }>).map((t) => t.id)
  let lead: Array<Record<string, any>> = []
  if (ledIds.length) {
    const { data: tm, error: tErr } = await svc.from("team_members").select("agent_id").eq("brokerage_id", B).in("team_id", ledIds).eq("is_active", true)
    if (tErr) return { success: false, error: `Your teams' members could not be read (${tErr.message}).` }
    const users = await agentUsersOf(((tm ?? []) as Array<{ agent_id: string | null }>).map((t) => t.agent_id).filter((x): x is string => !!x))
    if (users === null) return { success: false, error: "Your teams' agents could not be read." }
    const r = await rowsFor(users)
    if (!r.ok) return { success: false, error: `Your teams' pieces could not be read (${r.error}).` }
    lead = r.rows
  }
  // the viewer as a tenant ADMIN (the C5 roster) — only what its C34 hierarchy reaches
  let oversight: Array<Record<string, any>> = []
  const { ORG_STAFF_ROLES } = await import("@/lib/kernel/org-recipients")
  if (viewer.userType && ORG_STAFF_ROLES.includes(viewer.userType)) {
    const { resolveViewerHierarchy } = await import("@/lib/kernel/resolve-user-office")
    const h = await resolveViewerHierarchy(svc as never, { userId: viewer.userId, brokerageId: B })
    if (!h.ok) return { success: false, error: `Your office access could not be checked (${h.error}).` }
    if (h.scope.aggregate) {
      const r = await rowsFor("all")
      if (!r.ok) return { success: false, error: `The workspace's delegated pieces could not be read (${r.error}).` }
      oversight = r.rows.filter((x) => x.agent_user_id !== viewer.userId)
    } else if (h.scope.locationIds.length || h.scope.teamIds.length) {
      const byLoc = h.scope.locationIds.length ? await svc.from("users").select("id").eq("brokerage_id", B).in("location_id", h.scope.locationIds) : { data: [], error: null }
      const byTeam = h.scope.teamIds.length ? await svc.from("team_members").select("agent_id").eq("brokerage_id", B).in("team_id", h.scope.teamIds).eq("is_active", true) : { data: [], error: null }
      if (byLoc.error || byTeam.error) return { success: false, error: "Your offices' agents could not be read." }
      const teamUsers = await agentUsersOf(((byTeam.data ?? []) as Array<{ agent_id: string | null }>).map((t) => t.agent_id).filter((x): x is string => !!x))
      if (teamUsers === null) return { success: false, error: "Your offices' agents could not be read." }
      const r = await rowsFor([...new Set([...((byLoc.data ?? []) as Array<{ id: string }>).map((u) => u.id).filter((x) => x !== viewer.userId), ...teamUsers])])
      if (!r.ok) return { success: false, error: `Your offices' pieces could not be read (${r.error}).` }
      oversight = r.rows
    }
  }
  // RECEIPTS — the real published / sent evidence of every piece shown (social_posts by the piece; the newsletter rail by the
  // ids the piece recorded, with its newsletter_sends delivery rows). A refused read is said, never shown as "nothing sent".
  const all = [...mine.rows, ...prep.rows, ...lead, ...oversight]
  const ids = [...new Set(all.map((r) => String(r.id)))]
  const nlIds = [...new Set(all.flatMap((r) => ((readDelegation(r.metadata)?.sends as Array<Record<string, any>> | undefined) ?? []).map((s) => String(s.newsletter_id))))]
  const empty = { data: [] as Array<Record<string, any>>, error: null as { message: string } | null }
  const posts = ids.length ? await svc.from("social_posts").select("id, platform, status, published_at, external_post_id, error_message, post_brief").eq("brokerage_id", B).in("post_brief->>delegation_asset_id", ids) : empty
  const nls = nlIds.length ? await svc.from("newsletter_campaigns").select("id, status, send_date, defer_reason").eq("brokerage_id", B).in("id", nlIds) : empty
  const nlSends = nlIds.length ? await svc.from("newsletter_sends").select("campaign_id, status").eq("brokerage_id", B).in("campaign_id", nlIds) : empty
  const receiptsError: string | null = posts.error?.message ?? nls.error?.message ?? nlSends.error?.message ?? null
  const receiptsOf = (r: Record<string, any>) => {
    const d = readDelegation(r.metadata)!
    const out: Array<{ channel: string; ref: string; status: string; at: string | null; delivered: number | null; note: string | null }> = []
    for (const p of (posts.data ?? []) as Array<Record<string, any>>) if (isObj(p.post_brief) && p.post_brief.delegation_asset_id === r.id) out.push({ channel: `social:${p.platform}`, ref: p.id, status: p.status, at: p.published_at ?? null, delivered: null, note: p.status === "published" ? (p.external_post_id ? `posted (${p.external_post_id})` : "posted") : p.error_message ?? null })
    for (const s of (Array.isArray(d.sends) ? (d.sends as Array<Record<string, any>>) : [])) {
      const n = ((nls.data ?? []) as Array<Record<string, any>>).find((x) => x.id === s.newsletter_id)
      const sent = ((nlSends.data ?? []) as Array<Record<string, any>>).filter((x) => x.campaign_id === s.newsletter_id && ["sent", "delivered", "opened", "clicked"].includes(String(x.status))).length
      out.push({ channel: "email:newsletter", ref: String(s.newsletter_id), status: n?.status ?? "unknown", at: n?.send_date ?? null, delivered: n ? sent : null, note: n?.defer_reason ?? null })
    }
    return out
  }
  const shape = (r: Record<string, any>) => {
    const d = readDelegation(r.metadata)!
    const fp = marketingAssetFingerprint(r)
    return {
      id: r.id, name: r.asset_name, type: r.asset_type, kind: kindOf(r, d), previewText: r.preview_text, assetUrl: r.asset_url, thumbnailUrl: r.thumbnail_url, approvalStatus: r.approval_status,
      state: d.state, principalUserId: d.principal_user_id, preparedBy: d.preparer_name ?? "office staff", publicAttribution: (isObj(r.brand) ? r.brand.public_attribution : null) ?? d.delivery_identity,
      agentApprovedThisVersion: delegatedApprovalProgress(d, fp, ["agent"]).missing.length === 0, lastReason: [...(d.history ?? [])].reverse().find((h) => h.reason)?.reason ?? null, updatedAt: r.updated_at,
      listingId: r.listing_id ?? null, campaignId: r.campaign_id ?? null, source: r.source_table ? { table: r.source_table, id: r.source_id } : null,
      history: (d.history ?? []).map((h) => ({ at: h.at, by: h.by, event: h.event, reason: h.reason ?? null, version: h.fingerprint ?? null })),
      receipts: receiptsOf(r), receiptsError,
    }
  }
  const q = String(filters.q ?? "").trim().toLowerCase()
  const keep = (r: Record<string, any>) => {
    const d = readDelegation(r.metadata)!
    if (filters.agentUserId && r.agent_user_id !== filters.agentUserId) return false
    if (filters.kind && kindOf(r, d) !== filters.kind && r.asset_type !== filters.kind) return false
    if (filters.state && d.state !== filters.state) return false
    if (filters.listingId && r.listing_id !== filters.listingId) return false
    if (filters.campaignId && r.campaign_id !== filters.campaignId) return false
    if (q && !`${r.asset_name ?? ""} ${r.preview_text ?? ""}`.toLowerCase().includes(q)) return false
    return true
  }
  const out = (rows: Array<Record<string, any>>) => rows.filter(keep).map(shape)
  return { success: true, asPrincipal: out(mine.rows), asPreparer: out(prep.rows), asTeamLead: out(lead), asOversight: out(oversight), canPrepareFor }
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
