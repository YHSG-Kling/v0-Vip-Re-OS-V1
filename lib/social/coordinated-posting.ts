/**
 * lib/social/coordinated-posting.ts — OPTIONAL "POST TO ALL": a governed fan-out of ONE approved marketing item to other agents
 * of the SAME tenant (wave 157, lane 157C; owner ruling D17: "opt-in per destination and scope, OFF by default; do not cross
 * tenants or usurp individually connected accounts").
 *
 * MEASURED AT BASE 968ce599: the only cross-account fan-out was the publish cron's `platform === "all"` branch
 * (app/api/cron/publish-social-posts/route.ts), which read EVERY active social_media_accounts row of the brokerage — every
 * other agent's personally connected account included — and posted the author's text to all of them, with no setting, no
 * owner opt-in, no permission check and no per-destination receipt. That branch now carries the author's OWN accounts only;
 * reaching other agents is this module, and nothing else.
 *
 * TWO INDEPENDENT THINGS ARE MODELLED, and the first never grants the second:
 *   · CAMPAIGN REACH (`CoordinatedReach`) — one agent / chosen agents / a team / an office / eligible tenant-wide. Chosen by a
 *     permitted campaign creator, allowed only where the tenant setting enables that level.
 *   · PUBLISHING AUTHORITY (`DestinationGrant`) — which connected destinations their OWNERS authorized. Only the person whose
 *     connection it is (social_media_accounts.user_id) can grant it; a tenant admin cannot grant it for someone else's account,
 *     and the grant is void if the account is re-pointed at another Page / profile (`account_ref`).
 *
 * WHERE IT LIVES (no migration): one versioned tenant policy key, `brokerage_settings.settings.coordinated_posting`
 * (registered in lib/kernel/tenant-policy.ts TENANT_POLICY_SETTINGS_KEYS), written ONLY through mergeBrokerageSettings with the
 * session actor — so every switch and every opt-in leaves an immutable version row (who / when / previous value, LAW 5).
 *
 * THE PUBLISHER IS NOT DUPLICATED: a launch stages one ordinary `social_posts` row per publishable destination (the
 * destination owner's seat, account, platform; the source's campaign id; lineage flat on `post_brief`), and the EXISTING
 * cron (/api/cron/publish-social-posts) publishes it through the existing door (lib/social/publisher.ts
 * publishToSocialPlatform → withActionLedger). Before the provider is called, the cron asks `coordinatedEgressVerdict` (below)
 * again — the setting, the grant, the permission, the token, the seat, the tenant's standing and the approved content version
 * are re-read at SEND time, so OFF is enforced at the server-side send, not only at launch.
 *
 * ONE RECEIPT PER DESTINATION AND CONTENT VERSION: the publish is ledgered under `coordinatedReceiptKey(tenant, account,
 * digest)` — not the child row's id — so a second child row for the same destination and version (a double launch, a replay)
 * REPLAYS the first provider id instead of posting twice. A timeout after dispatch settles the ledger row `unknown`; nothing
 * re-posts it until `reconcileCoordinatedUnknownPublishes` has asked the provider (Facebook Page feed) — found → the receipt is
 * recorded with the provider's id; proven absent → the ledger row is released for exactly one retry under the SAME key;
 * anything else → it stays unknown and visible ("held for a person"). An export / manual share is never a post.
 */
import { createHash } from "node:crypto"
import { mergeBrokerageSettings } from "@/lib/settings/brokerage-settings-merge"
import { resolveTenantAdmin } from "@/lib/auth/resolve-user-role"

/** A query client (service or session) — the caller has already gated it (CLAUDE.md §4). */
type Svc = { from: (table: string) => any }

export const COORDINATED_POSTING_POLICY_KEY = "coordinated_posting" as const
/** post_brief.source on every staged destination row — the one marker the cron and the reconciler read. */
export const COORDINATED_POST_SOURCE = "coordinated_posting" as const
const RECEIPT_KEY_PREFIX = "social.fanout"

// ─── the vocabulary ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const REACH_KINDS = ["agents", "team", "office", "tenant"] as const
export type ReachKind = (typeof REACH_KINDS)[number]

export interface CoordinatedReach {
  kind: ReachKind
  /** kind 'agents': the chosen users.id list (one agent = a list of one). */
  agentUserIds?: string[]
  /** kind 'team'. */
  teamId?: string
  /** kind 'office' (users.location_id). */
  officeId?: string
}

export interface DestinationGrant {
  /** `${platform}:${account_id}` the owner authorized — a re-pointed connection voids the grant. */
  account_ref: string
  /** social_media_accounts.user_id at grant time; the grant is honoured only while it is still the account's owner. */
  owner_user_id: string
  granted_by: string
  granted_at: string
  /** owner_opt_in — an agent-managed account; brokerage_controlled — a Page the tenant controls, granted by its connecting admin. */
  authority: "owner_opt_in" | "brokerage_controlled"
  /** Which campaign reach kinds this destination accepts. */
  accept_reach: ReachKind[]
  /** true = an approved campaign item may publish here without the owner approving each one; false = each lands pending. */
  auto_approve: boolean
}

export interface CoordinatedPostingSetting {
  /** Tenant-wide: coordinated posting allowed at every reach level. */
  enabled: boolean
  /** Offices (location ids) where coordinated posting is allowed even while tenant-wide is off. */
  office_ids: string[]
  /** Teams where coordinated posting is allowed even while tenant-wide is off. */
  team_ids: string[]
  /** Per-destination authorizations, keyed by social_media_accounts.id. */
  destinations: Record<string, DestinationGrant>
}

export const COORDINATED_POSTING_DEFAULT: CoordinatedPostingSetting = Object.freeze({ enabled: false, office_ids: [], team_ids: [], destinations: {} }) as CoordinatedPostingSetting

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.length > 0) : [])

/** PURE. Whatever is stored → the setting; anything malformed reads as OFF (never as on). */
export function parseCoordinatedPostingSetting(raw: unknown): CoordinatedPostingSetting {
  if (!isObj(raw)) return { ...COORDINATED_POSTING_DEFAULT, destinations: {} }
  const destinations: Record<string, DestinationGrant> = {}
  if (isObj(raw.destinations)) {
    for (const [id, g] of Object.entries(raw.destinations)) {
      if (!isObj(g)) continue
      const authority = g.authority === "brokerage_controlled" ? "brokerage_controlled" : g.authority === "owner_opt_in" ? "owner_opt_in" : null
      if (!authority || typeof g.account_ref !== "string" || typeof g.owner_user_id !== "string" || typeof g.granted_by !== "string") continue
      destinations[id] = {
        account_ref: g.account_ref, owner_user_id: g.owner_user_id, granted_by: g.granted_by,
        granted_at: typeof g.granted_at === "string" ? g.granted_at : "", authority,
        accept_reach: strList(g.accept_reach).filter((k): k is ReachKind => (REACH_KINDS as readonly string[]).includes(k)),
        auto_approve: g.auto_approve === true,
      }
    }
  }
  return { enabled: raw.enabled === true, office_ids: strList(raw.office_ids), team_ids: strList(raw.team_ids), destinations }
}

/** Read the tenant's setting. A refused read is NOT "off by default" said quietly — it is a refusal the caller must honour. */
export async function readCoordinatedPostingSetting(svc: Svc, brokerageId: string): Promise<{ ok: true; setting: CoordinatedPostingSetting } | { ok: false; error: string }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `the workspace's coordinated-posting setting could not be read (${error.message})` }
  const settings = (data as { settings?: unknown } | null)?.settings
  return { ok: true, setting: parseCoordinatedPostingSetting(isObj(settings) ? settings[COORDINATED_POSTING_POLICY_KEY] : undefined) }
}

/** PURE. Does the tenant setting allow THIS reach? (OFF by default: nothing set → nothing allowed.) */
export function reachAllowedBySetting(s: CoordinatedPostingSetting, reach: CoordinatedReach, facts: { recipientTeamIds?: Array<string | null>; recipientOfficeIds?: Array<string | null> } = {}): { allowed: boolean; why: string } {
  if (s.enabled) return { allowed: true, why: "coordinated posting is on for the whole workspace" }
  if (reach.kind === "tenant") return { allowed: false, why: "Coordinated posting across the whole workspace is turned off." }
  if (reach.kind === "team") return reach.teamId && s.team_ids.includes(reach.teamId) ? { allowed: true, why: "on for this team" } : { allowed: false, why: "Coordinated posting is turned off for this team." }
  if (reach.kind === "office") return reach.officeId && s.office_ids.includes(reach.officeId) ? { allowed: true, why: "on for this office" } : { allowed: false, why: "Coordinated posting is turned off for this office." }
  // chosen agents: every chosen agent must sit in a team or office where it is on.
  const teams = facts.recipientTeamIds ?? [], offices = facts.recipientOfficeIds ?? []
  const n = Math.max(teams.length, offices.length)
  if (n === 0) return { allowed: false, why: "Coordinated posting is turned off for this workspace." }
  for (let i = 0; i < n; i++) {
    const t = teams[i] ?? null, o = offices[i] ?? null
    if (!((t && s.team_ids.includes(t)) || (o && s.office_ids.includes(o)))) return { allowed: false, why: "Coordinated posting is turned off for at least one chosen agent's team or office." }
  }
  return { allowed: true, why: "on for every chosen agent's team or office" }
}

// ─── the destination: what it is and whether the provider lets us publish there ─────────────────────────────────────────

/** The publishing permission each provider must have GRANTED (one of lib/social/oauth-config.ts SOCIAL_OAUTH_CONFIGS scopes). */
export const PUBLISH_SCOPE_BY_PLATFORM: Readonly<Record<string, string>> = Object.freeze({
  facebook: "pages_manage_posts",
  instagram: "instagram_content_publish",
  linkedin: "w_member_social",
  twitter: "tweet.write",
  tiktok: "video.publish",
  youtube: "https://www.googleapis.com/auth/youtube.upload",
  pinterest: "pins:write",
  google_business: "https://www.googleapis.com/auth/business.manage",
})

export interface DestinationAccount {
  id: string
  brokerage_id: string
  user_id: string | null
  agent_id?: string | null
  platform: string
  account_id: string | null
  account_name?: string | null
  scope: string | null
  token_expires_at: string | null
  is_active: boolean | null
}

export type DestinationVerdict =
  | { route: "publish"; kind: "page" | "profile_api" | "channel"; why: string }
  | { route: "manual_share"; kind: "personal_profile"; why: string }
  | { route: "refused"; code: "not_connected" | "page_not_chosen" | "permission_missing" | "permission_unverified" | "token_expired" | "unsupported_platform"; why: string }

/**
 * PURE. What this destination is and whether an API publish is possible. Human-readable `why` — no token, no provider error.
 * Facebook: a personal timeline is NOT publishable through the Meta API (Graph has no personal-timeline publish permission);
 * only a Page granted `pages_manage_posts` is. A personal profile is offered as a truthful manual share / export instead.
 */
export function classifyDestination(a: DestinationAccount, now: Date): DestinationVerdict {
  const platform = String(a.platform ?? "").toLowerCase()
  if (!a.is_active) return { route: "refused", code: "not_connected", why: `This ${platform || "social"} account is not connected.` }
  const required = PUBLISH_SCOPE_BY_PLATFORM[platform]
  if (!required) return { route: "refused", code: "unsupported_platform", why: `Posting to ${platform || "this channel"} is not supported.` }
  // The tenant connect stores the connecting user's id as a placeholder account id (app/api/social/oauth/[platform]/route.ts);
  // until the real Page / profile id is chosen there is nothing to post TO.
  if (!a.account_id || (a.user_id && a.account_id === a.user_id)) {
    return platform === "facebook"
      ? { route: "manual_share", kind: "personal_profile", why: "This Facebook connection is a personal profile, not a Page. Facebook does not allow apps to post to personal timelines — share it yourself from the export." }
      : { route: "refused", code: "page_not_chosen", why: `This ${platform} connection never had the page or profile to post to chosen — reconnect it and pick one.` }
  }
  const scopes = a.scope == null || !String(a.scope).trim() ? null : String(a.scope).split(/[\s,]+/).filter(Boolean)
  if (platform === "facebook" && (!scopes || !scopes.includes(required))) {
    return { route: "manual_share", kind: "personal_profile", why: "This Facebook connection cannot post to a Page (no Page publishing permission). Facebook does not allow apps to post to personal timelines — share it yourself from the export." }
  }
  if (scopes == null) return { route: "refused", code: "permission_unverified", why: `We cannot confirm this ${platform} account allows posting — reconnect it to grant posting permission.` }
  if (!scopes.includes(required)) return { route: "refused", code: "permission_missing", why: `This ${platform} account was connected without posting permission — reconnect it and allow posting.` }
  if (a.token_expires_at && Date.parse(a.token_expires_at) <= now.getTime()) return { route: "refused", code: "token_expired", why: `This ${platform} connection has expired — its owner needs to reconnect it.` }
  return { route: "publish", kind: platform === "facebook" ? "page" : platform === "youtube" ? "channel" : "profile_api", why: platform === "facebook" ? "a Facebook Page with posting permission" : `${platform} with posting permission` }
}

/** PURE. Is this destination authorized by its OWNER for this reach? A grant by anyone but the connection's owner is void. */
export function grantCovers(g: DestinationGrant | undefined, a: DestinationAccount, reach: ReachKind): { ok: boolean; why: string } {
  if (!g) return { ok: false, why: "Its owner has not opted this account in to coordinated posts." }
  if (!a.user_id || g.owner_user_id !== a.user_id || g.granted_by !== a.user_id) return { ok: false, why: "This account's opt-in was not given by the account's owner." }
  if (g.account_ref !== `${String(a.platform).toLowerCase()}:${a.account_id ?? ""}`) return { ok: false, why: "This account was reconnected to a different page or profile since its owner opted in — the owner must opt in again." }
  if (!g.accept_reach.includes(reach)) return { ok: false, why: `Its owner accepts coordinated posts only from ${g.accept_reach.length ? g.accept_reach.join(" / ") : "no"} campaigns.` }
  return { ok: true, why: g.authority === "brokerage_controlled" ? "a brokerage-controlled page authorized by its connecting admin" : "opted in by its owner" }
}

// ─── content version ────────────────────────────────────────────────────────────────────────────────────────────────────

/** PURE. The content version an approval covers: text + media + hashtags. Any edit is a new version. */
export function coordinatedContentDigest(p: { content?: string | null; media_urls?: string[] | null; hashtags?: string[] | null }): string {
  return createHash("sha256").update(JSON.stringify([String(p.content ?? ""), [...(p.media_urls ?? [])], [...(p.hashtags ?? [])]])).digest("hex")
}

/** The ONE idempotency key of a coordinated publish: tenant + destination + content version (never the child row's id). */
export function coordinatedReceiptKey(brokerageId: string, accountRowId: string, digest: string): string {
  return `${RECEIPT_KEY_PREFIX}:${brokerageId}:${accountRowId}:${digest.slice(0, 40)}`
}

/** PURE. Is a publish error an outcome we cannot know (a timeout after dispatch, or the ledger refusing to replay an unknown)? */
export function isOutcomeUnknownError(error: string | null | undefined): boolean {
  return /timed?[\s-]?out|ETIMEDOUT|ECONNRESET|\b504\b|outcome unknown/i.test(String(error ?? ""))
}

// ─── the campaign creator ───────────────────────────────────────────────────────────────────────────────────────────────

export interface CoordinatedActor { userId: string; brokerageId: string; userType: string | null }

/**
 * Who may coordinate a post across OTHER agents' channels. SEAM FOR LANE 157B: this reads the EXISTING tenant-admin rule
 * (resolveTenantAdmin — user_type or a pinned role grant) and the team lead anchor (teams.team_lead_id); a delegated
 * marketing-staff grant ("prepares for one agent") is 157B's and is NOT read here — preparing for one agent never becomes
 * reach over the others. A compliance officer reviews; they do not publish.
 */
async function creatorAuthority(svc: Svc, actor: CoordinatedActor, reach: CoordinatedReach): Promise<{ ok: true; basis: string } | { ok: false; why: string }> {
  if (String(actor.userType ?? "").toLowerCase() === "compliance_officer") return { ok: false, why: "A compliance officer reviews marketing; they cannot launch a coordinated post." }
  const admin = await resolveTenantAdmin(svc as never, actor.userId, { user_type: actor.userType, brokerage_id: actor.brokerageId })
  if (!admin.ok) return { ok: false, why: "Your permissions could not be checked right now — nothing was sent." }
  if (admin.isTenantAdmin && String(actor.userType ?? "").toLowerCase() !== "team_lead") return { ok: true, basis: `tenant admin (${admin.via})` }
  // A team lead coordinates within the team they lead — anchored on teams.team_lead_id, never the seat name.
  if (reach.kind !== "team" || !reach.teamId) return { ok: false, why: "Only a workspace administrator can coordinate a post beyond a single team." }
  const { data: team, error } = await svc.from("teams").select("id, team_lead_id, brokerage_id").eq("id", reach.teamId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, why: "Your team could not be checked right now — nothing was sent." }
  if (!team || (team as { team_lead_id?: string | null }).team_lead_id !== actor.userId) return { ok: false, why: "Only this team's lead or a workspace administrator can coordinate a post to this team." }
  return { ok: true, basis: "the team's lead" }
}

// ─── the planner (preview + launch) ─────────────────────────────────────────────────────────────────────────────────────

export interface PlannedDestination {
  accountId: string
  platform: string
  accountName: string | null
  ownerUserId: string | null
  ownerName: string | null
  route: "publish" | "manual_share" | "refused" | "duplicate"
  why: string
  /** route publish: when it is scheduled and whether it waits for its owner's approval. */
  scheduledFor?: string | null
  awaitsOwnerApproval?: boolean
  /** route manual_share: what the person shares themselves (an export is NOT a post). */
  export?: { text: string; mediaUrls: string[] }
  stagedPostId?: string | null
}

export type PlanResult =
  | { ok: true; launched: boolean; sourcePostId: string; digest: string; reach: CoordinatedReach; destinations: PlannedDestination[]; staged: number; notes: string[] }
  | { ok: false; error: string }

export interface PlanDeps {
  now?: Date
  /** The fair-housing / brand gate (production: lib/kernel/marketing/real-estate-compliance-gate.ts runComplianceGate). */
  complianceGate?: (i: { content: string; brokerageId: string; authorUserId: string }) => Promise<{ passed: boolean; requiresHumanReview: boolean; violations: Array<{ detail: string }> }>
}

async function defaultComplianceGate(i: { content: string; brokerageId: string; authorUserId: string }) {
  const { runComplianceGate } = await import("@/lib/kernel/marketing/real-estate-compliance-gate")
  return runComplianceGate({ content: i.content, brokerageId: i.brokerageId, authorUserId: i.authorUserId, contentType: "social_post" })
}

/**
 * PREVIEW (launch=false) or LAUNCH (launch=true) a coordinated post. The tenant and the creator come from the caller's SESSION
 * (`actor`); `sourcePostId` and `reach` are the only request facts, and both are re-read / re-checked inside this tenant.
 * Preview writes nothing and lists the REAL destinations with their verdicts. Launch stages one scheduled social_posts row per
 * publishable destination (idempotent: a destination already carrying this source is `duplicate`, never staged twice).
 */
export async function planCoordinatedPost(svc: Svc, actor: CoordinatedActor, input: { sourcePostId: string; reach: CoordinatedReach; launch: boolean }, deps: PlanDeps = {}): Promise<PlanResult> {
  const now = deps.now ?? new Date()
  const reach = input.reach
  if (!reach || !(REACH_KINDS as readonly string[]).includes(reach.kind)) return { ok: false, error: "Choose who this post should reach." }

  const who = await creatorAuthority(svc, actor, reach)
  if (!who.ok) return { ok: false, error: who.why }

  const { data: src, error: srcErr } = await svc.from("social_posts")
    .select("id, brokerage_id, user_id, agent_id, content, media_urls, hashtags, approval_status, approved_by, approved_at, status, marketing_campaign_id, post_type, listing_id, post_brief")
    .eq("id", input.sourcePostId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (srcErr) return { ok: false, error: "The post could not be read right now — nothing was sent." }
  if (!src) return { ok: false, error: "That post is not in your workspace." }
  const source = src as Record<string, any>
  if ((source.post_brief as Record<string, unknown> | null)?.source === COORDINATED_POST_SOURCE) return { ok: false, error: "This is already a coordinated copy — coordinate the original post instead." }
  if (source.approval_status !== "approved" || !source.approved_by) return { ok: false, error: "This post has not been approved yet — approve it before coordinating it." }
  if (["cancelled", "failed"].includes(String(source.status))) return { ok: false, error: `This post is ${source.status} — it cannot be coordinated.` }

  // FAIR HOUSING / BRAND: the existing gate, on the exact text that would go out. A blocker holds the whole campaign.
  const gate = await (deps.complianceGate ?? defaultComplianceGate)({ content: String(source.content ?? ""), brokerageId: actor.brokerageId, authorUserId: String(source.user_id ?? actor.userId) })
  if (!gate.passed) return { ok: false, error: `Held for compliance review before anything is sent: ${gate.violations.map((v) => v.detail).slice(0, 2).join(" ")}` }

  // THE SETTING (OFF by default) — read before the recipients, so OFF writes nothing and lists nothing.
  const set = await readCoordinatedPostingSetting(svc, actor.brokerageId)
  if (!set.ok) return { ok: false, error: "Coordinated posting could not be checked right now — nothing was sent." }

  // RECIPIENTS — active seats of THIS tenant only.
  let uq = svc.from("users").select("id, first_name, last_name, status, deleted_at, brokerage_id, team_id, location_id").eq("brokerage_id", actor.brokerageId)
  if (reach.kind === "team") uq = uq.eq("team_id", reach.teamId ?? "")
  else if (reach.kind === "office") uq = uq.eq("location_id", reach.officeId ?? "")
  else if (reach.kind === "agents") uq = uq.in("id", (reach.agentUserIds ?? []).filter(Boolean).slice(0, 500))
  const { data: users, error: usersErr } = await uq
  if (usersErr) return { ok: false, error: "The agents in this group could not be read — nothing was sent." }
  const seats = ((users ?? []) as Array<Record<string, any>>).filter((u) => u.brokerage_id === actor.brokerageId && !u.deleted_at && (u.status == null || u.status === "active"))
  const notes: string[] = []
  if (reach.kind === "agents") {
    const missing = (reach.agentUserIds ?? []).filter((id) => !seats.some((s) => s.id === id))
    if (missing.length) notes.push(`${missing.length} chosen ${missing.length === 1 ? "person is" : "people are"} not an active agent in this workspace and ${missing.length === 1 ? "was" : "were"} left out.`)
  }
  const allowed = reachAllowedBySetting(set.setting, reach, { recipientTeamIds: seats.map((s) => s.team_id ?? null), recipientOfficeIds: seats.map((s) => s.location_id ?? null) })
  if (!allowed.allowed) return { ok: false, error: `${allowed.why} An administrator can turn on "Allow coordinated posting across authorized agent channels" in Social settings.` }
  if (seats.length === 0) return { ok: true, launched: false, sourcePostId: source.id, digest: coordinatedContentDigest(source), reach, destinations: [], staged: 0, notes: [...notes, "No active agents are in this group."] }

  const seatIds = seats.map((s) => s.id as string)
  const nameOf = new Map(seats.map((s) => [s.id as string, `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim() || null]))
  const { data: accts, error: acctErr } = await svc.from("social_media_accounts")
    .select("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active")
    .eq("brokerage_id", actor.brokerageId).in("user_id", seatIds)
  if (acctErr) return { ok: false, error: "The connected accounts could not be read — nothing was sent." }
  const accounts = ((accts ?? []) as DestinationAccount[]).filter((a) => a.brokerage_id === actor.brokerageId)

  // DEDUP — what already carried this source (any destination), and what each destination got from this campaign lately.
  const digest = coordinatedContentDigest(source)
  const { data: prior, error: priorErr } = await svc.from("social_posts")
    .select("id, social_account_id, status, approval_status, created_at, marketing_campaign_id, post_brief")
    .eq("brokerage_id", actor.brokerageId).eq("post_brief->>source", COORDINATED_POST_SOURCE).in("social_account_id", accounts.map((a) => a.id).concat(["00000000-0000-0000-0000-000000000000"]))
  if (priorErr) return { ok: false, error: "Earlier coordinated posts could not be checked for duplicates — nothing was sent." }
  const { loadFollowupPolicy } = await import("@/lib/ai-isa/followup-policy")
  const gapHours = (await loadFollowupPolicy(svc as never, actor.brokerageId)).policy.guardrails.minHoursBetweenTouches
  const windowStart = now.getTime() - gapHours * 3_600_000
  const live = ((prior ?? []) as Array<Record<string, any>>).filter((p) => !["cancelled"].includes(String(p.status)) && p.approval_status !== "rejected")
  const duplicateWhy = (accountId: string): string | null => {
    for (const p of live) {
      if (p.social_account_id !== accountId) continue
      const b = (p.post_brief ?? {}) as Record<string, unknown>
      if (b.coordinated_source_post_id === source.id) return "Already received this post."
      if (source.marketing_campaign_id && p.marketing_campaign_id === source.marketing_campaign_id && Date.parse(String(p.created_at ?? "")) >= windowStart) return `Already received a post from this campaign in the last ${gapHours} hours.`
    }
    return null
  }

  // SCHEDULE — per OWNER, through the ONE omnipresence planner (the tenant's own fatigue floor between one owner's channels).
  const { planOmnipresenceSchedule } = await import("@/lib/repurpose/omnipresence-plan")
  const destinations: PlannedDestination[] = []
  const publishable: Array<{ a: DestinationAccount; grant: DestinationGrant }> = []
  for (const a of accounts) {
    const base = { accountId: a.id, platform: a.platform, accountName: a.account_name ?? null, ownerUserId: a.user_id, ownerName: a.user_id ? nameOf.get(a.user_id) ?? null : null }
    const v = classifyDestination(a, now)
    if (v.route === "manual_share") { destinations.push({ ...base, route: "manual_share", why: v.why, export: { text: String(source.content ?? ""), mediaUrls: [...(source.media_urls ?? [])] } }); continue }
    if (v.route === "refused") { destinations.push({ ...base, route: "refused", why: v.why }); continue }
    const grant = set.setting.destinations[a.id]
    const covers = grantCovers(grant, a, reach.kind)
    if (!covers.ok) { destinations.push({ ...base, route: "refused", why: covers.why }); continue }
    const dup = duplicateWhy(a.id)
    if (dup) { destinations.push({ ...base, route: "duplicate", why: dup }); continue }
    publishable.push({ a, grant: grant as DestinationGrant })
  }
  const byOwner = new Map<string, Array<{ a: DestinationAccount; grant: DestinationGrant }>>()
  for (const p of publishable) byOwner.set(p.a.user_id as string, [...(byOwner.get(p.a.user_id as string) ?? []), p])
  const slotOf = new Map<string, string>()
  for (const group of byOwner.values()) {
    for (const s of planOmnipresenceSchedule({ platforms: group.map((g) => g.a.id), sourceKey: `social_post:${source.id}`, carried: [], now, gapHours })) if (s.at) slotOf.set(s.platform, s.at)
  }

  let staged = 0
  for (const { a, grant } of publishable) {
    const awaitsOwnerApproval = !grant.auto_approve || gate.requiresHumanReview
    const entry: PlannedDestination = { accountId: a.id, platform: a.platform, accountName: a.account_name ?? null, ownerUserId: a.user_id, ownerName: a.user_id ? nameOf.get(a.user_id) ?? null : null, route: "publish", why: grant.authority === "brokerage_controlled" ? "Brokerage page — authorized by its connecting administrator." : awaitsOwnerApproval ? "Opted in — waits for its owner to approve this post." : "Opted in — its owner pre-approved coordinated posts.", scheduledFor: slotOf.get(a.id) ?? now.toISOString(), awaitsOwnerApproval }
    if (input.launch) {
      const { data: row, error: insErr } = await svc.from("social_posts").insert({
        brokerage_id: actor.brokerageId,
        user_id: a.user_id,
        agent_id: a.agent_id ?? null,
        social_account_id: a.id,
        platform: String(a.platform).toLowerCase(),
        content: source.content,
        media_urls: source.media_urls ?? [],
        hashtags: source.hashtags ?? [],
        post_type: source.post_type ?? "custom",
        listing_id: source.listing_id ?? null,
        marketing_campaign_id: source.marketing_campaign_id ?? null,
        status: "scheduled",
        scheduled_for: entry.scheduledFor,
        approval_status: awaitsOwnerApproval ? "pending" : "approved",
        approved_by: awaitsOwnerApproval ? null : source.approved_by,
        approved_at: awaitsOwnerApproval ? null : source.approved_at,
        brand_compliance_passed: true,
        ai_generated: false,
        // Lineage FLAT on post_brief (PostgREST `post_brief->>key` reads one level): the cron's egress check reads these.
        post_brief: {
          source: COORDINATED_POST_SOURCE,
          coordinated_source_post_id: source.id,
          coordinated_digest: digest,
          coordinated_reach: reach.kind,
          coordinated_reach_ref: reach.teamId ?? reach.officeId ?? null,
          coordinated_by: actor.userId,
          coordinated_basis: who.basis,
          coordinated_authority: grant.authority,
          coordinated_account_ref: grant.account_ref,
          coordinated_preauthorized_by: awaitsOwnerApproval ? null : grant.granted_by,
        },
      }).select("id")
      if (insErr) { entry.route = "refused"; entry.why = "This destination could not be scheduled — nothing was sent to it."; console.error(`[coordinated-posting] stage for ${a.id} refused: ${insErr.message}`) }
      else { entry.stagedPostId = (Array.isArray(row) ? row[0]?.id : (row as { id?: string } | null)?.id) ?? null; staged++ }
    }
    destinations.push(entry)
  }

  if (input.launch && staged > 0) {
    const { recordNonAction } = await import("@/lib/kernel/action-ledger")
    const r = await recordNonAction({
      brokerageId: actor.brokerageId, domain: "marketing", decision: "send_touch",
      actor: { type: "user", userId: actor.userId }, subject: { type: "social_post", id: source.id, ref: `coordinated:${reach.kind}:${reach.teamId ?? reach.officeId ?? ""}` },
      reasonCode: "SCHEDULED_CONTENT_PUBLISH", reasonDetail: `coordinated post staged to ${staged} authorized destination(s) (${who.basis})`.slice(0, 500),
      cycle: `coordinated:${source.id}:${digest.slice(0, 16)}:${reach.kind}:${reach.teamId ?? reach.officeId ?? ""}`, systemSource: "coordinated_posting", policyKey: COORDINATED_POSTING_POLICY_KEY,
      detail: { coordinated: { source_post_id: source.id, digest, reach, staged, destinations: destinations.map((d) => ({ account: d.accountId, route: d.route })) } },
    }).catch((e: unknown) => ({ recorded: false, error: e instanceof Error ? e.message : String(e) }))
    if (!r.recorded) notes.push("The launch decision could not be recorded in the activity ledger (the posts are still staged).")
  }
  return { ok: true, launched: input.launch, sourcePostId: source.id, digest, reach, destinations, staged, notes }
}

// ─── the egress check — re-read at SEND time by the publish cron ────────────────────────────────────────────────────────

export type EgressVerdict =
  | { ok: true; idempotencyKey: string; detail: Record<string, unknown> }
  | { ok: false; why: string; final: boolean }

/** Is this social_posts row a coordinated destination row? */
export function isCoordinatedPost(post: { post_brief?: unknown }): boolean {
  return isObj(post.post_brief) && post.post_brief.source === COORDINATED_POST_SOURCE
}

/**
 * Re-check everything a coordinated destination row was staged under, immediately before the provider is called. Fails CLOSED:
 * any read that cannot run refuses (final=false → the row stays for a later tick; final=true → the authorization is gone).
 */
export async function coordinatedEgressVerdict(svc: Svc, post: Record<string, any>, now: Date = new Date()): Promise<EgressVerdict> {
  const b = (post.post_brief ?? {}) as Record<string, any>
  const brokerageId = String(post.brokerage_id ?? "")
  if (!brokerageId || !post.social_account_id) return { ok: false, final: true, why: "This coordinated post names no workspace or account." }
  const set = await readCoordinatedPostingSetting(svc, brokerageId)
  if (!set.ok) return { ok: false, final: false, why: "Coordinated posting could not be re-checked — held, not sent." }
  const reachKind = String(b.coordinated_reach ?? "") as ReachKind
  const reach: CoordinatedReach = { kind: reachKind, teamId: reachKind === "team" ? b.coordinated_reach_ref ?? undefined : undefined, officeId: reachKind === "office" ? b.coordinated_reach_ref ?? undefined : undefined }

  const { data: owner, error: ownerErr } = await svc.from("users").select("id, status, deleted_at, brokerage_id, team_id, location_id").eq("id", post.user_id ?? "").maybeSingle()
  if (ownerErr) return { ok: false, final: false, why: "The account owner's seat could not be re-checked — held, not sent." }
  const o = owner as Record<string, any> | null
  if (!o || o.brokerage_id !== brokerageId || o.deleted_at || (o.status != null && o.status !== "active")) return { ok: false, final: true, why: "The account owner's seat is no longer active in this workspace." }
  const allowed = reachAllowedBySetting(set.setting, reach, { recipientTeamIds: [o.team_id ?? null], recipientOfficeIds: [o.location_id ?? null] })
  if (!allowed.allowed) return { ok: false, final: true, why: `${allowed.why} Nothing was posted.` }

  const { data: brk, error: brkErr } = await svc.from("brokerages").select("id, status").eq("id", brokerageId).maybeSingle()
  if (brkErr) return { ok: false, final: false, why: "The workspace's plan could not be re-checked — held, not sent." }
  const bs = (brk as { status?: string | null } | null)?.status
  if (!brk || (bs != null && bs !== "active")) return { ok: false, final: false, why: "The workspace's plan is not active — coordinated posts are paused until it is." }

  const { data: acct, error: acctErr } = await svc.from("social_media_accounts").select("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active").eq("id", post.social_account_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (acctErr) return { ok: false, final: false, why: "The destination account could not be re-checked — held, not sent." }
  const a = acct as DestinationAccount | null
  if (!a) return { ok: false, final: true, why: "This account is no longer connected in this workspace." }
  if (a.user_id !== post.user_id) return { ok: false, final: true, why: "This account now belongs to someone else — the earlier opt-in does not carry over." }
  const v = classifyDestination(a, now)
  if (v.route !== "publish") return { ok: false, final: v.route === "manual_share" || (v.route === "refused" && v.code !== "token_expired"), why: v.why }
  const covers = grantCovers(set.setting.destinations[a.id], a, reachKind)
  if (!covers.ok) return { ok: false, final: true, why: `${covers.why} Nothing was posted.` }

  // THE APPROVED VERSION: the source must still be approved AND unchanged, and this row must still carry that version.
  const digest = String(b.coordinated_digest ?? "")
  const { data: src, error: srcErr } = await svc.from("social_posts").select("id, brokerage_id, content, media_urls, hashtags, approval_status").eq("id", b.coordinated_source_post_id ?? "").eq("brokerage_id", brokerageId).maybeSingle()
  if (srcErr) return { ok: false, final: false, why: "The original post could not be re-checked — held, not sent." }
  const s = src as Record<string, any> | null
  if (!s || s.approval_status !== "approved" || coordinatedContentDigest(s) !== digest) return { ok: false, final: true, why: "The original post was changed or its approval withdrawn after this was scheduled — the earlier approval no longer covers it. Nothing was posted." }
  if (coordinatedContentDigest(post) !== digest) return { ok: false, final: true, why: "This copy was edited after approval — it needs a new approval before it can post." }

  return {
    ok: true,
    idempotencyKey: coordinatedReceiptKey(brokerageId, a.id, digest),
    detail: { coordinated: { source_post_id: s.id, destination_account_id: a.id, account_owner_user_id: a.user_id, platform: a.platform, campaign_id: post.marketing_campaign_id ?? null, content_digest: digest, reach: reachKind, authority: covers.why } },
  }
}

// ─── reconcile-before-retry ─────────────────────────────────────────────────────────────────────────────────────────────

export type ProviderProbe =
  | { kind: "found"; providerRef: string }
  | { kind: "absent" }
  | { kind: "indeterminate"; why: string }

export interface ReconcileDeps {
  now?: Date
  /** Ask the provider whether this post is live. Production: the Facebook Page feed (graphGet); other platforms indeterminate. */
  probe?: (i: { platform: string; accountId: string; accessToken: string; content: string; since: string }) => Promise<ProviderProbe>
}

/** The LIVE probe: a Facebook Page's own recent posts since the attempt, matched on the post's opening text. */
async function liveProbe(i: { platform: string; accountId: string; accessToken: string; content: string; since: string }): Promise<ProviderProbe> {
  if (i.platform !== "facebook") return { kind: "indeterminate", why: `no status query is wired for ${i.platform}` }
  const { graphGet } = await import("@/lib/providers/meta/client")
  const sinceUnix = Math.floor((Date.parse(i.since) - 120_000) / 1000)
  const res = await graphGet<{ data?: Array<{ id: string; message?: string | null }>; paging?: { next?: string } }>(i.accessToken, [i.accountId, "posts"], { fields: "id,message,created_time", since: sinceUnix, limit: 50 })
  if (!res.ok) return { kind: "indeterminate", why: "the provider did not answer the status query" }
  return matchProviderPosts(res.data?.data ?? [], i.content, !!res.data?.paging?.next)
}

/** PURE. A page of provider posts → a probe verdict. A page that may continue cannot prove absence. */
export function matchProviderPosts(posts: Array<{ id: string; message?: string | null }>, content: string, more: boolean): ProviderProbe {
  const norm = (t: string) => t.replace(/\s+/g, " ").trim()
  const head = norm(content).slice(0, 200)
  if (!head) return { kind: "indeterminate", why: "the post has no text to match" }
  const hit = posts.find((p) => norm(String(p.message ?? "")).startsWith(head))
  if (hit) return { kind: "found", providerRef: hit.id }
  return more ? { kind: "indeterminate", why: "the provider's list continues past what was read" } : { kind: "absent" }
}

/**
 * Reconcile coordinated publishes whose outcome is UNKNOWN (a timeout after dispatch) — BEFORE anything re-posts them. Reads the
 * ledger (status 'unknown', our receipt-key prefix), asks the provider, and:
 *   found         → ledger 'executed' with the provider id + the destination row 'published' + one publish receipt (no new post);
 *   absent        → ledger 'failed' (outcome reconciled_absent) + the row back to 'scheduled' → the next tick re-claims the SAME key
 *                   once (the ledger's guarded re-claim admits one worker) and posts once;
 *   indeterminate → stays unknown; the row says "held for a person" (never re-posted on a guess).
 * Every write is tenant-pinned, guarded on the status it read and COUNTED. Never throws.
 */
export async function reconcileCoordinatedUnknownPublishes(svc: Svc, deps: ReconcileDeps = {}, opts: { limit?: number } = {}): Promise<{ scanned: number; found: number; released: number; held: number; errors: string[] }> {
  const out = { scanned: 0, found: 0, released: 0, held: 0, errors: [] as string[] }
  const now = deps.now ?? new Date()
  const probe = deps.probe ?? liveProbe
  try {
    const { data: rows, error } = await svc.from("agent_action_ledger").select("id, brokerage_id, status, subject_id, idempotency_key, created_at, updated_at")
      .eq("action", "marketing.social.publish").eq("status", "unknown").order("created_at", { ascending: true }).limit(opts.limit ?? 50)
    if (error) { if (!["42P01", "PGRST205"].includes(error.code ?? "")) out.errors.push(`unknown publishes read refused: ${error.message}`); return out }
    for (const row of (rows ?? []) as Array<Record<string, any>>) {
      if (!String(row.idempotency_key ?? "").startsWith(`${RECEIPT_KEY_PREFIX}:${row.brokerage_id}:`)) continue
      out.scanned++
      const { data: post, error: postErr } = await svc.from("social_posts").select("*").eq("id", row.subject_id ?? "").eq("brokerage_id", row.brokerage_id).maybeSingle()
      if (postErr || !post) { out.errors.push(`${row.id}: destination row ${postErr ? `unreadable (${postErr.message})` : "missing"}`); continue }
      const p = post as Record<string, any>
      const { data: acct, error: acctErr } = await svc.from("social_media_accounts").select("id, platform, account_id, access_token").eq("id", p.social_account_id ?? "").eq("brokerage_id", row.brokerage_id).maybeSingle()
      let verdict: ProviderProbe
      if (acctErr || !acct) verdict = { kind: "indeterminate", why: "the destination account could not be read" }
      else {
        const { decryptSecret } = await import("@/lib/security/secret-crypto")
        const a = acct as Record<string, any>
        try { verdict = await probe({ platform: String(a.platform).toLowerCase(), accountId: String(a.account_id ?? ""), accessToken: String(decryptSecret(a.access_token) ?? ""), content: String(p.content ?? ""), since: String(row.created_at) }) }
        catch (e) { verdict = { kind: "indeterminate", why: e instanceof Error ? e.message : String(e) } }
      }
      const stamp = now.toISOString()
      if (verdict.kind === "found") {
        const { data: upd, error: upErr } = await svc.from("agent_action_ledger").update({ status: "executed", outcome: "reconciled_provider_found", provider_ref: verdict.providerRef, error: null, settled_at: stamp, updated_at: stamp })
          .eq("id", row.id).eq("brokerage_id", row.brokerage_id).eq("status", "unknown").select("id")
        if (upErr) { out.errors.push(`${row.id}: settle refused (${upErr.message})`); continue }
        if (!Array.isArray(upd) || upd.length !== 1) continue // settled concurrently — not ours
        out.found++
        const { error: pErr } = await svc.from("social_posts").update({ status: "published", published_at: stamp, external_post_id: verdict.providerRef, error_message: null, updated_at: stamp }).eq("id", p.id).eq("brokerage_id", row.brokerage_id)
        if (pErr) out.errors.push(`${p.id}: published state not saved (${pErr.message})`)
        const { error: lErr } = await svc.from("social_publish_log").insert({ social_post_id: p.id, brokerage_id: row.brokerage_id, platform: p.platform, account_id: p.social_account_id, campaign_id: p.marketing_campaign_id ?? null, publish_status: "published", external_post_id: verdict.providerRef, published_at: stamp, provider_response: { reconciled: true, ledger_id: row.id }, created_at: stamp })
        if (lErr) out.errors.push(`${p.id}: receipt not recorded (${lErr.message})`)
      } else if (verdict.kind === "absent") {
        const { data: upd, error: upErr } = await svc.from("agent_action_ledger").update({ status: "failed", outcome: "reconciled_absent", error: "the provider shows no such post — released for one retry under the same key", settled_at: stamp, updated_at: stamp })
          .eq("id", row.id).eq("brokerage_id", row.brokerage_id).eq("status", "unknown").select("id")
        if (upErr) { out.errors.push(`${row.id}: release refused (${upErr.message})`); continue }
        if (!Array.isArray(upd) || upd.length !== 1) continue
        out.released++
        const { error: pErr } = await svc.from("social_posts").update({ status: "scheduled", error_message: "The provider confirmed the earlier attempt did not post — retrying once.", updated_at: stamp }).eq("id", p.id).eq("brokerage_id", row.brokerage_id)
        if (pErr) out.errors.push(`${p.id}: retry not scheduled (${pErr.message})`)
      } else {
        out.held++
        const { error: pErr } = await svc.from("social_posts").update({ error_message: `Outcome unknown — the provider could not confirm whether this posted (${verdict.why}). Held for a person; it will not be re-posted automatically.`, updated_at: stamp }).eq("id", p.id).eq("brokerage_id", row.brokerage_id)
        if (pErr) out.errors.push(`${p.id}: hold note not saved (${pErr.message})`)
      }
    }
    return out
  } catch (e) {
    out.errors.push(e instanceof Error ? e.message : String(e))
    return out
  }
}

// ─── the writers (session-gated by app/actions/coordinated-posting.ts) ──────────────────────────────────────────────────

/** Turn the tenant / office / team switch. Tenant admins only (not a compliance officer — reviewing is not publishing). */
export async function writeCoordinatedPostingSwitch(svc: Svc, actor: CoordinatedActor, input: { enabled?: boolean; officeIds?: string[]; teamIds?: string[] }): Promise<{ ok: true; setting: CoordinatedPostingSetting } | { ok: false; error: string }> {
  if (String(actor.userType ?? "").toLowerCase() === "compliance_officer" || String(actor.userType ?? "").toLowerCase() === "team_lead") return { ok: false, error: "Only a workspace administrator can change coordinated posting." }
  const admin = await resolveTenantAdmin(svc as never, actor.userId, { user_type: actor.userType, brokerage_id: actor.brokerageId })
  if (!admin.ok) return { ok: false, error: "Your permissions could not be checked right now — nothing was changed." }
  if (!admin.isTenantAdmin) return { ok: false, error: "Only a workspace administrator can change coordinated posting." }
  // Offices / teams named must be THIS tenant's.
  const check = async (table: string, ids: string[] | undefined): Promise<string | null> => {
    if (!ids?.length) return null
    const { data, error } = await svc.from(table).select("id").eq("brokerage_id", actor.brokerageId).in("id", ids)
    if (error) return `could not be checked (${error.message})`
    const found = new Set(((data ?? []) as Array<{ id: string }>).map((r) => r.id))
    return ids.every((id) => found.has(id)) ? null : "is not in this workspace"
  }
  const badOffice = await check("locations", input.officeIds), badTeam = await check("teams", input.teamIds)
  if (badOffice) return { ok: false, error: `An office you chose ${badOffice} — nothing was changed.` }
  if (badTeam) return { ok: false, error: `A team you chose ${badTeam} — nothing was changed.` }
  const r = await mergeBrokerageSettings(svc, actor.brokerageId, (cur) => {
    const s = parseCoordinatedPostingSetting(cur[COORDINATED_POSTING_POLICY_KEY])
    return { [COORDINATED_POSTING_POLICY_KEY]: { ...s, ...(input.enabled !== undefined ? { enabled: input.enabled === true } : {}), ...(input.officeIds ? { office_ids: [...new Set(input.officeIds)] } : {}), ...(input.teamIds ? { team_ids: [...new Set(input.teamIds)] } : {}) } }
  }, { policy: { type: "user", userId: actor.userId, reason: "coordinated posting switch changed" } })
  if (!r.ok) return { ok: false, error: r.error }
  return { ok: true, setting: parseCoordinatedPostingSetting(r.settings[COORDINATED_POSTING_POLICY_KEY]) }
}

/** Opt ONE of my own connected accounts in (or out). Only the connection's owner — never an admin on their behalf. */
export async function writeDestinationOptIn(svc: Svc, actor: CoordinatedActor, input: { accountId: string; optIn: boolean; acceptReach?: ReachKind[]; autoApprove?: boolean; brokerageControlled?: boolean }, now: Date = new Date()): Promise<{ ok: true; grant: DestinationGrant | null } | { ok: false; error: string }> {
  const { data, error } = await svc.from("social_media_accounts").select("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active").eq("id", input.accountId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That account could not be read right now — nothing was changed." }
  const a = data as DestinationAccount | null
  if (!a) return { ok: false, error: "That account is not connected in your workspace." }
  if (a.user_id !== actor.userId) return { ok: false, error: "Only the person who connected this account can opt it in or out." }
  let grant: DestinationGrant | null = null
  if (input.optIn) {
    const v = classifyDestination(a, now)
    if (v.route !== "publish") return { ok: false, error: v.why }
    if (input.brokerageControlled) {
      if (v.kind !== "page") return { ok: false, error: "Only a Page can be marked as brokerage-controlled — a personal profile stays its owner's." }
      const admin = await resolveTenantAdmin(svc as never, actor.userId, { user_type: actor.userType, brokerage_id: actor.brokerageId })
      if (!admin.ok || !admin.isTenantAdmin) return { ok: false, error: "Only a workspace administrator can mark a Page they connected as brokerage-controlled." }
    }
    const accept = (input.acceptReach?.length ? input.acceptReach : [...REACH_KINDS]).filter((k): k is ReachKind => (REACH_KINDS as readonly string[]).includes(k))
    grant = { account_ref: `${String(a.platform).toLowerCase()}:${a.account_id}`, owner_user_id: actor.userId, granted_by: actor.userId, granted_at: now.toISOString(), authority: input.brokerageControlled ? "brokerage_controlled" : "owner_opt_in", accept_reach: accept, auto_approve: input.autoApprove === true }
  }
  const r = await mergeBrokerageSettings(svc, actor.brokerageId, (cur) => {
    const s = parseCoordinatedPostingSetting(cur[COORDINATED_POSTING_POLICY_KEY])
    const destinations = { ...s.destinations }
    if (grant) destinations[a.id] = grant
    else delete destinations[a.id]
    return { [COORDINATED_POSTING_POLICY_KEY]: { ...s, destinations } }
  }, { policy: { type: "user", userId: actor.userId, reason: input.optIn ? `destination ${a.id} opted in by its owner` : `destination ${a.id} opted out by its owner` } })
  if (!r.ok) return { ok: false, error: r.error }
  return { ok: true, grant }
}
