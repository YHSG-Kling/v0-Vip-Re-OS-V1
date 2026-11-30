"use server"

/**
 * app/actions/coordinated-posting.ts — the SESSION doors of optional "Post to All" (wave 157, lane 157C; owner D17).
 *
 * Every export here is a public HTTP endpoint (CLAUDE.md §4): each resolves the caller from the cookie session FIRST
 * (requireCaller — the tenant is the session's, never a body value), then hands the verified actor to the one module that
 * decides and writes (lib/social/coordinated-posting.ts). The only request facts are a post id, an account id, a reach and
 * switches — each re-read inside the caller's tenant there. Refusals are plain words; no token or provider error is returned.
 */
import { requireCaller } from "@/lib/auth/require-caller"
import { createServiceClient } from "@/lib/supabase/service"
import type { CoordinatedReach, ReachKind, PlanResult, CoordinatedPostingSetting, DestinationVerdict } from "@/lib/social/coordinated-posting"

type Refusal = { ok: false; error: string }

async function sessionActor(): Promise<{ ok: true; actor: { userId: string; brokerageId: string; userType: string | null } } | Refusal> {
  const c = await requireCaller()
  if (!c.ok) return { ok: false, error: c.reason === "unauthenticated" ? "Please sign in again." : c.error }
  return { ok: true, actor: { userId: c.userId, brokerageId: c.brokerageId, userType: c.userType ?? null } }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function cleanReach(r: unknown): CoordinatedReach | null {
  if (!r || typeof r !== "object") return null
  const o = r as Record<string, unknown>
  const kind = String(o.kind ?? "") as ReachKind
  if (!["agents", "team", "office", "tenant"].includes(kind)) return null
  const ids = Array.isArray(o.agentUserIds) ? o.agentUserIds.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 500) : []
  const teamId = typeof o.teamId === "string" && UUID.test(o.teamId) ? o.teamId : undefined
  const officeId = typeof o.officeId === "string" && UUID.test(o.officeId) ? o.officeId : undefined
  if (kind === "agents" && ids.length === 0) return null
  if (kind === "team" && !teamId) return null
  if (kind === "office" && !officeId) return null
  return { kind, ...(kind === "agents" ? { agentUserIds: ids } : {}), ...(teamId && kind === "team" ? { teamId } : {}), ...(officeId && kind === "office" ? { officeId } : {}) }
}

/** What the Social page shows: the switch, and the caller's OWN connected accounts with what each can do and whether it is opted in. */
export async function getCoordinatedPostingState(): Promise<
  | { ok: true; setting: Pick<CoordinatedPostingSetting, "enabled" | "office_ids" | "team_ids">; myAccounts: Array<{ id: string; platform: string; accountName: string | null; verdict: DestinationVerdict; optedIn: boolean; acceptReach: ReachKind[]; autoApprove: boolean; authority: string | null }>; teams: Array<{ id: string; name: string }>; offices: Array<{ id: string; name: string }>; approvedPosts: Array<{ id: string; platform: string; excerpt: string }> }
  | Refusal
> {
  const s = await sessionActor()
  if (!s.ok) return s
  const svc = createServiceClient()
  const m = await import("@/lib/social/coordinated-posting")
  const set = await m.readCoordinatedPostingSetting(svc, s.actor.brokerageId)
  if (!set.ok) return { ok: false, error: "Coordinated posting settings could not be read right now." }
  const { data, error } = await svc.from("social_media_accounts")
    .select("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active")
    .eq("brokerage_id", s.actor.brokerageId).eq("user_id", s.actor.userId)
  if (error) return { ok: false, error: "Your connected accounts could not be read right now." }
  const now = new Date()
  const myAccounts = ((data ?? []) as Array<import("@/lib/social/coordinated-posting").DestinationAccount>).map((a) => {
    const g = set.setting.destinations[a.id]
    const live = !!g && m.grantCovers(g, a, g.accept_reach[0] ?? "tenant").ok
    return { id: a.id, platform: a.platform, accountName: a.account_name ?? null, verdict: m.classifyDestination(a, now), optedIn: live, acceptReach: g?.accept_reach ?? [], autoApprove: g?.auto_approve === true, authority: g?.authority ?? null }
  })
  // Choices for the switch and the reach picker — this tenant's teams / offices, and its approved ORIGINAL posts (never a copy).
  // Only a workspace administrator (the one who may switch or launch) is shown them; an agent sees their own accounts only.
  const { resolveTenantAdmin } = await import("@/lib/auth/resolve-user-role")
  const admin = await resolveTenantAdmin(svc as never, s.actor.userId, { user_type: s.actor.userType, brokerage_id: s.actor.brokerageId })
  const isAdmin = admin.ok && admin.isTenantAdmin && !["team_lead", "compliance_officer"].includes(String(s.actor.userType ?? "").toLowerCase())
  if (!isAdmin) return { ok: true, setting: { enabled: set.setting.enabled, office_ids: set.setting.office_ids, team_ids: set.setting.team_ids }, myAccounts, teams: [], offices: [], approvedPosts: [] }
  const [teamsRes, officesRes, postsRes] = await Promise.all([
    svc.from("teams").select("id, name").eq("brokerage_id", s.actor.brokerageId).is("deleted_at", null).order("name"),
    svc.from("locations").select("id, name").eq("brokerage_id", s.actor.brokerageId).order("name"),
    svc.from("social_posts").select("id, platform, content, post_brief").eq("brokerage_id", s.actor.brokerageId).eq("approval_status", "approved").order("created_at", { ascending: false }).limit(40),
  ])
  if (teamsRes.error || officesRes.error || postsRes.error) return { ok: false, error: "Teams, offices or approved posts could not be read right now." }
  const approvedPosts = ((postsRes.data ?? []) as Array<{ id: string; platform: string; content: string | null; post_brief: unknown }>)
    .filter((p) => !m.isCoordinatedPost(p)).slice(0, 20)
    .map((p) => ({ id: p.id, platform: p.platform, excerpt: String(p.content ?? "").slice(0, 90) }))
  return {
    ok: true, setting: { enabled: set.setting.enabled, office_ids: set.setting.office_ids, team_ids: set.setting.team_ids }, myAccounts,
    teams: ((teamsRes.data ?? []) as Array<{ id: string; name: string | null }>).map((t) => ({ id: t.id, name: t.name ?? "Team" })),
    offices: ((officesRes.data ?? []) as Array<{ id: string; name: string | null }>).map((o) => ({ id: o.id, name: o.name ?? "Office" })),
    approvedPosts,
  }
}

/** The tenant / office / team switch "Allow coordinated posting across authorized agent channels". Workspace administrators only. */
export async function setCoordinatedPostingSwitch(input: { enabled?: boolean; officeIds?: string[]; teamIds?: string[] }): Promise<{ ok: true } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 200) : undefined)
  const { writeCoordinatedPostingSwitch } = await import("@/lib/social/coordinated-posting")
  const r = await writeCoordinatedPostingSwitch(createServiceClient(), s.actor, { enabled: typeof input?.enabled === "boolean" ? input.enabled : undefined, officeIds: ids(input?.officeIds), teamIds: ids(input?.teamIds) })
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/** Opt one of MY OWN connected accounts in or out of coordinated posts. */
export async function setMyDestinationOptIn(input: { accountId: string; optIn: boolean; acceptReach?: ReachKind[]; autoApprove?: boolean; brokerageControlled?: boolean }): Promise<{ ok: true } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  if (!input || typeof input.accountId !== "string" || !UUID.test(input.accountId)) return { ok: false, error: "Choose one of your connected accounts." }
  const { writeDestinationOptIn } = await import("@/lib/social/coordinated-posting")
  const r = await writeDestinationOptIn(createServiceClient(), s.actor, {
    accountId: input.accountId, optIn: input.optIn === true,
    acceptReach: Array.isArray(input.acceptReach) ? input.acceptReach : undefined,
    autoApprove: input.autoApprove === true, brokerageControlled: input.brokerageControlled === true,
  })
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/** PREVIEW the real destinations an approved post would reach — writes nothing. */
export async function previewCoordinatedPost(input: { sourcePostId: string; reach: CoordinatedReach }): Promise<PlanResult> {
  const s = await sessionActor()
  if (!s.ok) return s
  const reach = cleanReach(input?.reach)
  if (!reach || typeof input?.sourcePostId !== "string" || !UUID.test(input.sourcePostId)) return { ok: false, error: "Choose an approved post and who it should reach." }
  const { planCoordinatedPost } = await import("@/lib/social/coordinated-posting")
  return planCoordinatedPost(createServiceClient(), s.actor, { sourcePostId: input.sourcePostId, reach, launch: false })
}

/** LAUNCH: stage one scheduled post per authorized destination; the publish cron sends each after re-checking it. */
export async function launchCoordinatedPost(input: { sourcePostId: string; reach: CoordinatedReach }): Promise<PlanResult> {
  const s = await sessionActor()
  if (!s.ok) return s
  const reach = cleanReach(input?.reach)
  if (!reach || typeof input?.sourcePostId !== "string" || !UUID.test(input.sourcePostId)) return { ok: false, error: "Choose an approved post and who it should reach." }
  const { planCoordinatedPost } = await import("@/lib/social/coordinated-posting")
  return planCoordinatedPost(createServiceClient(), s.actor, { sourcePostId: input.sourcePostId, reach, launch: true })
}
