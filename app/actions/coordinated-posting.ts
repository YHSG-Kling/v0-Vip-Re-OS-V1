"use server"

/**
 * app/actions/coordinated-posting.ts — the SESSION doors of optional "Post to All" (wave 157, lane 157C; owner D17).
 *
 * Every export here is a public HTTP endpoint (CLAUDE.md §4): each resolves the caller from the cookie session FIRST
 * (requireCaller — the tenant is the session's, never a body value), then hands the verified actor to the one module that
 * decides and writes (lib/social/coordinated-posting.ts; the Page choice: lib/social/tenant-connection.ts). The only request
 * facts are a post id, an account id, a Page id, a team id, a reach and switches — each re-read inside the caller's tenant there.
 * Refusals are plain words; no token or provider error is returned.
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
const ids = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 200) : undefined)

function cleanReach(r: unknown): CoordinatedReach | null {
  if (!r || typeof r !== "object") return null
  const o = r as Record<string, unknown>
  const kind = String(o.kind ?? "") as ReachKind
  if (!["agents", "team", "office", "tenant"].includes(kind)) return null
  const agentIds = Array.isArray(o.agentUserIds) ? o.agentUserIds.filter((x): x is string => typeof x === "string" && UUID.test(x)).slice(0, 500) : []
  const teamId = typeof o.teamId === "string" && UUID.test(o.teamId) ? o.teamId : undefined
  const officeId = typeof o.officeId === "string" && UUID.test(o.officeId) ? o.officeId : undefined
  if (kind === "agents" && agentIds.length === 0) return null
  if (kind === "team" && !teamId) return null
  if (kind === "office" && !officeId) return null
  return { kind, ...(kind === "agents" ? { agentUserIds: agentIds } : {}), ...(teamId && kind === "team" ? { teamId } : {}), ...(officeId && kind === "office" ? { officeId } : {}) }
}

type SettingView = Pick<CoordinatedPostingSetting, "enabled" | "tenant_wide" | "office_ids" | "team_ids" | "off_office_ids" | "off_team_ids">

/**
 * What the Social page shows, decided by the SERVER (round 2, item 3): who the viewer is for this feature (the same answer the
 * doors use — coordinatedViewer: tenant admin by user_type OR grant; the teams they lead), the switch, and the caller's OWN
 * connected accounts with what each can do. Teams / offices / approved posts only for someone who may use them.
 */
export async function getCoordinatedPostingState(): Promise<
  | { ok: true; viewer: { isAdmin: boolean; ledTeamIds: string[] }; setting: SettingView; myAccounts: Array<{ id: string; platform: string; accountName: string | null; verdict: DestinationVerdict; optedIn: boolean; acceptReach: ReachKind[]; autoApprove: boolean; authority: string | null; canChoosePage: boolean }>; teams: Array<{ id: string; name: string }>; offices: Array<{ id: string; name: string }>; approvedPosts: Array<{ id: string; platform: string; excerpt: string }> }
  | Refusal
> {
  const s = await sessionActor()
  if (!s.ok) return s
  const svc = createServiceClient()
  const m = await import("@/lib/social/coordinated-posting")
  const viewer = await m.coordinatedViewer(svc, s.actor)
  if (!viewer.ok) return { ok: false, error: viewer.error }
  const set = await m.readCoordinatedPostingSetting(svc, s.actor.brokerageId)
  if (!set.ok) return { ok: false, error: "Coordinated posting settings could not be read right now." }
  const { data, error } = await svc.from("social_media_accounts")
    .select("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active")
    .eq("brokerage_id", s.actor.brokerageId).eq("user_id", s.actor.userId).eq("is_active", true)
  if (error) return { ok: false, error: "Your connected accounts could not be read right now." }
  const now = new Date()
  const myAccounts = ((data ?? []) as Array<import("@/lib/social/coordinated-posting").DestinationAccount>).map((a) => {
    const g = set.setting.destinations[a.id]
    const live = !!g && m.grantCovers(g, a, g.accept_reach[0] ?? "tenant").ok
    const verdict = m.classifyDestination(a, now)
    const canChoosePage = verdict.route === "refused" && verdict.code === "page_not_chosen" && ["facebook", "instagram"].includes(String(a.platform).toLowerCase())
    return { id: a.id, platform: a.platform, accountName: a.account_name ?? null, verdict, optedIn: live, acceptReach: g?.accept_reach ?? [], autoApprove: g?.auto_approve === true, authority: g?.authority ?? null, canChoosePage }
  })
  const setting: SettingView = { enabled: set.setting.enabled, tenant_wide: set.setting.tenant_wide, office_ids: set.setting.office_ids, team_ids: set.setting.team_ids, off_office_ids: set.setting.off_office_ids, off_team_ids: set.setting.off_team_ids }
  const v = { isAdmin: viewer.isAdmin, ledTeamIds: viewer.ledTeamIds }
  // WAVE 159 (lane 159A4): an office admin whose reach is narrower than the tenant is offered the offices it oversees
  // (coordinatedViewer.officeIds) — never every office, and never the workspace.
  if (!viewer.isAdmin && viewer.ledTeamIds.length === 0 && viewer.officeIds.length === 0) return { ok: true, viewer: v, setting, myAccounts, teams: [], offices: [], approvedPosts: [] }
  let tq = svc.from("teams").select("id, name").eq("brokerage_id", s.actor.brokerageId).is("deleted_at", null)
  if (!viewer.isAdmin) tq = tq.in("id", viewer.ledTeamIds.length ? viewer.ledTeamIds : ["00000000-0000-0000-0000-000000000000"])
  const [teamsRes, officesRes, postsRes] = await Promise.all([
    tq.order("name"),
    viewer.isAdmin ? svc.from("locations").select("id, name").eq("brokerage_id", s.actor.brokerageId).order("name")
      : viewer.officeIds.length ? svc.from("locations").select("id, name").eq("brokerage_id", s.actor.brokerageId).in("id", viewer.officeIds).order("name")
      : Promise.resolve({ data: [], error: null }),
    svc.from("social_posts").select("id, platform, content, post_brief").eq("brokerage_id", s.actor.brokerageId).eq("approval_status", "approved").order("created_at", { ascending: false }).limit(40),
  ])
  if (teamsRes.error || officesRes.error || postsRes.error) return { ok: false, error: "Teams, offices or approved posts could not be read right now." }
  const approvedPosts = ((postsRes.data ?? []) as Array<{ id: string; platform: string; content: string | null; post_brief: unknown }>)
    .filter((p) => !m.isCoordinatedPost(p)).slice(0, 20)
    .map((p) => ({ id: p.id, platform: p.platform, excerpt: String(p.content ?? "").slice(0, 90) }))
  return {
    ok: true, viewer: v, setting, myAccounts,
    teams: ((teamsRes.data ?? []) as Array<{ id: string; name: string | null }>).map((t) => ({ id: t.id, name: t.name ?? "Team" })),
    offices: ((officesRes.data ?? []) as Array<{ id: string; name: string | null }>).map((o) => ({ id: o.id, name: o.name ?? "Office" })),
    approvedPosts,
  }
}

/** The workspace / office levels (and any team) — workspace administrators only. */
export async function setCoordinatedPostingSwitch(input: { enabled?: boolean; tenantWide?: boolean; officeIds?: string[]; teamIds?: string[]; offOfficeIds?: string[]; offTeamIds?: string[] }): Promise<{ ok: true } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  const { writeCoordinatedPostingSwitch } = await import("@/lib/social/coordinated-posting")
  const r = await writeCoordinatedPostingSwitch(createServiceClient(), s.actor, {
    enabled: typeof input?.enabled === "boolean" ? input.enabled : undefined, tenantWide: typeof input?.tenantWide === "boolean" ? input.tenantWide : undefined,
    officeIds: ids(input?.officeIds), teamIds: ids(input?.teamIds), offOfficeIds: ids(input?.offOfficeIds), offTeamIds: ids(input?.offTeamIds),
  })
  return r.ok ? { ok: true } : { ok: false, error: r.error }
}

/** ONE team's level — its own lead, or a workspace administrator. Never widens what the workspace turned off. */
export async function setTeamCoordinatedPosting(input: { teamId: string; on: boolean }): Promise<{ ok: true } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  if (!input || typeof input.teamId !== "string" || !UUID.test(input.teamId)) return { ok: false, error: "Choose a team." }
  const { writeTeamCoordinatedPosting } = await import("@/lib/social/coordinated-posting")
  const r = await writeTeamCoordinatedPosting(createServiceClient(), s.actor, { teamId: input.teamId, on: input.on === true })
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

/** The Pages MY Facebook connection administers (the one-step fix for a connection with no Page chosen). */
export async function listMyFacebookPages(input: { accountId: string }): Promise<{ ok: true; pages: Array<{ id: string; name: string; hasInstagram: boolean }> } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  if (!input || typeof input.accountId !== "string" || !UUID.test(input.accountId)) return { ok: false, error: "Choose one of your connected accounts." }
  const { listTenantMetaPages } = await import("@/lib/social/tenant-connection")
  return listTenantMetaPages(createServiceClient(), s.actor, input.accountId)
}

/** Choose the Page MY Facebook / Instagram connection posts to — only a Page my own login administers. */
export async function chooseMyFacebookPage(input: { accountId: string; pageId: string }): Promise<{ ok: true; accountName: string } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  if (!input || typeof input.accountId !== "string" || !UUID.test(input.accountId) || typeof input.pageId !== "string" || !/^[0-9]{1,40}$/.test(input.pageId)) return { ok: false, error: "Choose one of your Pages." }
  const { chooseTenantMetaPage } = await import("@/lib/social/tenant-connection")
  const r = await chooseTenantMetaPage(createServiceClient(), s.actor, { accountRowId: input.accountId, pageId: input.pageId })
  return r.ok ? { ok: true, accountName: r.accountName } : { ok: false, error: r.error }
}

/** PREVIEW the real destinations an approved post would reach — writes nothing, calls no model. */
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

/** Posts waiting on a check (outcome unknown — the provider could not be asked) that THIS person may settle. */
export async function getMyHeldSocialPosts(): Promise<{ ok: true; posts: Array<{ id: string; platform: string; excerpt: string; why: string | null; attemptedAt: string }> } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  const { listHeldPublishesFor } = await import("@/lib/social/coordinated-posting")
  return listHeldPublishesFor(createServiceClient(), s.actor)
}

/** A person's answer for a held post: "it is live" (with its link or id — recorded as attested, never re-sent) or "it is not
 *  there" (exactly one normal retry under the same key). */
export async function settleHeldSocialPost(input: { postId: string; finding: "live" | "absent"; reference?: string }): Promise<{ ok: true; outcome: "recorded_live" | "retry_once" } | Refusal> {
  const s = await sessionActor()
  if (!s.ok) return s
  if (!input || typeof input.postId !== "string" || !UUID.test(input.postId)) return { ok: false, error: "Choose a post." }
  const { settleHeldPublishByPerson } = await import("@/lib/social/coordinated-posting")
  const r = await settleHeldPublishByPerson(createServiceClient(), s.actor, { postId: input.postId, finding: input.finding === "live" ? "live" : input.finding === "absent" ? "absent" : ("" as never), reference: typeof input.reference === "string" ? input.reference : null })
  return r.ok ? { ok: true, outcome: r.outcome } : { ok: false, error: r.error }
}
