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
 *     permitted campaign creator, allowed only where the tenant / office / team setting enables it.
 *   · PUBLISHING AUTHORITY (`DestinationGrant`) — which connected destinations their OWNERS authorized. Only the person whose
 *     connection it is (social_media_accounts.user_id) can grant it, and the grant is void if the account is re-pointed.
 *
 * THE SETTING AT THREE LEVELS (round 2): the workspace master switch (`enabled`, administrators) bounds everything; under it,
 * `tenant_wide` (administrators) or individual offices / teams are turned on, and an office or team can be turned OFF inside a
 * workspace-wide ON. A team's lead (teams.team_lead_id — a team is a mini brokerage) may turn THEIR OWN team on or off — never
 * another team's, and a team switch never widens what the workspace turned off.
 *
 * WHERE IT LIVES (no migration): `brokerage_settings.settings.coordinated_posting`, a versioned tenant policy key
 * (lib/kernel/tenant-policy.ts), written ONLY through mergeBrokerageSettings with the session actor.
 *
 * NOT AN IDENTICAL MASS BLAST (round 2): each opted-in sender's copy is a VARIANT for that sender and channel, drafted through
 * the EXISTING refurbish rail (lib/repurpose/refurbish-run.ts draftCoordinatedSenderVariant: the sender's own voice brief, the
 * one composer, the entitlement / spend gate, outbound compliance) and then the existing fair-housing gate, staged as THAT
 * sender's draft to approve — never auto-approved on their behalf. A sender with no voice of their own on file gets the same
 * approved text (the preview says "same text on every account"). Schedules are staggered through the ONE omnipresence planner.
 *
 * THE PUBLISHER IS NOT DUPLICATED: staged rows are ordinary social_posts rows the EXISTING cron publishes through the EXISTING door
 * (lib/social/publisher.ts → withActionLedger). Before the provider is called the cron asks `coordinatedEgressVerdict` again.
 * One receipt per destination and content version (`coordinatedReceiptKey`); a timeout is outcome-unknown and nothing re-sends
 * it — not the cron, not a person's retry — until `reconcileSocialPublishLedger` has asked the provider.
 */
import { resolveMediaInfo, type MediaInfo } from "@/lib/social/media-kind"
import { createHash } from "node:crypto"
import { carriedLogoMarker, logoMarker } from "@/lib/storage/parse-object-url"
import { mergeBrokerageSettings } from "@/lib/settings/brokerage-settings-merge"
import { resolveTenantAdmin, TENANT_ADMIN_USER_TYPES } from "@/lib/auth/resolve-user-role"

/** A query client (service or session) — the caller has already gated it (CLAUDE.md §4). */
type Svc = { from: (table: string) => any }

export const COORDINATED_POSTING_POLICY_KEY = "coordinated_posting" as const
/** post_brief.source on every staged destination row — the one marker the cron and the reconciler read. */
export const COORDINATED_POST_SOURCE = "coordinated_posting" as const
const RECEIPT_KEY_PREFIX = "social.fanout"
const SOCIAL_PUBLISH_ACTION = "marketing.social.publish"

// ─── the vocabulary ─────────────────────────────────────────────────────────────────────────────────────────────────────

export const REACH_KINDS = ["agents", "team", "office", "tenant"] as const
export type ReachKind = (typeof REACH_KINDS)[number]

export interface CoordinatedReach {
  kind: ReachKind
  /** kind 'agents': the chosen users.id list (one agent = a list of one). */
  agentUserIds?: string[]
  teamId?: string
  /** kind 'office' (users.location_id). */
  officeId?: string
}

export interface DestinationGrant {
  /** `${platform}:${account_id}` the owner authorized — a re-pointed connection voids the grant. */
  account_ref: string
  owner_user_id: string
  granted_by: string
  granted_at: string
  /** owner_opt_in — an agent-managed account; brokerage_controlled — a Page the tenant controls, granted by its connecting admin. */
  authority: "owner_opt_in" | "brokerage_controlled"
  accept_reach: ReachKind[]
  /** true = the SAME approved text may publish here without the owner approving each one. A drafted variant always waits. */
  auto_approve: boolean
}

export interface CoordinatedPostingSetting {
  /** The workspace master switch — OFF means nothing anywhere, whatever a team or office says. */
  enabled: boolean
  /** On for every office and team (except those turned off below). */
  tenant_wide: boolean
  office_ids: string[]
  team_ids: string[]
  /** Turned OFF inside a workspace-wide ON. */
  off_office_ids: string[]
  off_team_ids: string[]
  destinations: Record<string, DestinationGrant>
}

const COORDINATED_POSTING_DEFAULT: CoordinatedPostingSetting = Object.freeze({ enabled: false, tenant_wide: false, office_ids: [], team_ids: [], off_office_ids: [], off_team_ids: [], destinations: {} }) as CoordinatedPostingSetting

const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v)
const strList = (v: unknown): string[] => (Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string" && x.length > 0))] : [])

/** PURE. Whatever is stored → the setting; anything malformed reads as OFF (never as on). */
function parseCoordinatedPostingSetting(raw: unknown): CoordinatedPostingSetting {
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
  const enabled = raw.enabled === true
  // Round-1 rows stored only { enabled } meaning "on for the whole workspace" — read the same way.
  const tenantWide = raw.tenant_wide === undefined ? enabled : raw.tenant_wide === true
  return { enabled, tenant_wide: tenantWide, office_ids: strList(raw.office_ids), team_ids: strList(raw.team_ids), off_office_ids: strList(raw.off_office_ids), off_team_ids: strList(raw.off_team_ids), destinations }
}

/** Read the tenant's setting. A refused read is a refusal the caller must honour — never "off" said quietly. */
export async function readCoordinatedPostingSetting(svc: Svc, brokerageId: string): Promise<{ ok: true; setting: CoordinatedPostingSetting } | { ok: false; error: string }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: `the workspace's coordinated-posting setting could not be read (${error.message})` }
  const settings = (data as { settings?: unknown } | null)?.settings
  return { ok: true, setting: parseCoordinatedPostingSetting(isObj(settings) ? settings[COORDINATED_POSTING_POLICY_KEY] : undefined) }
}

const OFF_WORKSPACE = "Coordinated posting is turned off for this workspace."

/** PURE. Is coordinated posting on for ONE seat (its team / office) — bounded by the workspace master switch? */
function recipientAllowed(s: CoordinatedPostingSetting, seat: { teamId?: string | null; officeId?: string | null }): boolean {
  if (!s.enabled) return false
  if (seat.teamId && s.off_team_ids.includes(seat.teamId)) return false
  if (seat.officeId && s.off_office_ids.includes(seat.officeId)) return false
  return s.tenant_wide || (!!seat.teamId && s.team_ids.includes(seat.teamId)) || (!!seat.officeId && s.office_ids.includes(seat.officeId))
}

/** PURE. Does the setting allow THIS reach level at all? (Each recipient is then checked by recipientAllowed.) OFF by default. */
function reachAllowedBySetting(s: CoordinatedPostingSetting, reach: CoordinatedReach): { allowed: boolean; why: string } {
  if (!s.enabled) return { allowed: false, why: OFF_WORKSPACE }
  if (reach.kind === "tenant") return s.tenant_wide ? { allowed: true, why: "on for the whole workspace" } : { allowed: false, why: "Coordinated posting is not on for the whole workspace — choose a team or office where it is on." }
  if (reach.kind === "team") return reach.teamId && recipientAllowed(s, { teamId: reach.teamId }) ? { allowed: true, why: "on for this team" } : { allowed: false, why: "Coordinated posting is turned off for this team." }
  if (reach.kind === "office") return reach.officeId && recipientAllowed(s, { officeId: reach.officeId }) ? { allowed: true, why: "on for this office" } : { allowed: false, why: "Coordinated posting is turned off for this office." }
  return { allowed: true, why: "checked per chosen agent" }
}

// ─── the destination: identity, capability, permission ──────────────────────────────────────────────────────────────────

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

type IdentityCode = "page_not_chosen" | "personal_profile" | "identity_unresolved"

/**
 * PURE. Does this connection name a REAL provider identity to post to? Reads only account_id (lib/social/tenant-connection.ts says
 * what each form means). Used for EVERY tenant post by the publish cron, not only coordinated ones: a placeholder never reaches a
 * provider.
 */
export function connectionIdentityVerdict(a: Pick<DestinationAccount, "platform" | "account_id" | "user_id">): { ok: true } | { ok: false; code: IdentityCode; why: string } {
  const platform = String(a.platform ?? "").toLowerCase()
  const id = String(a.account_id ?? "")
  const meta = platform === "facebook" || platform === "instagram"
  if (id.startsWith("personal:")) return { ok: false, code: "personal_profile", why: "This Facebook connection is a personal profile, not a Page. Facebook does not allow apps to post to personal timelines — share it yourself from the export." }
  if (!id || (a.user_id && id === a.user_id) || id.startsWith("pending:")) {
    return { ok: false, code: "page_not_chosen", why: meta ? `This ${platform === "instagram" ? "Instagram" : "Facebook"} connection has no Page chosen yet — choose the Page it posts to (Social → My accounts → Choose a Page).` : `This ${platform} connection never had the account to post to confirmed — connect ${platform} again.` }
  }
  if (id.startsWith("unresolved:")) {
    return { ok: false, code: "identity_unresolved", why: platform === "pinterest" || platform === "google_business" ? `Posting to ${platform === "pinterest" ? "a Pinterest board" : "a Google Business location"} needs a board or location to be chosen, which is not supported yet.` : `We could not confirm which ${platform} account this is — it cannot post until it is connected again.` }
  }
  return { ok: true }
}

export type DestinationVerdict =
  | { route: "publish"; kind: "page" | "profile_api" | "channel"; why: string }
  | { route: "manual_share"; kind: "personal_profile"; why: string }
  | { route: "refused"; code: "not_connected" | "page_not_chosen" | "identity_unresolved" | "permission_missing" | "permission_unverified" | "token_expired" | "unsupported_platform"; why: string }

/** PURE. What this destination is and whether an API publish is possible. Human-readable `why` — no token, no provider error. */
export function classifyDestination(a: DestinationAccount, now: Date): DestinationVerdict {
  const platform = String(a.platform ?? "").toLowerCase()
  if (!a.is_active) return { route: "refused", code: "not_connected", why: `This ${platform || "social"} account is not connected.` }
  const required = PUBLISH_SCOPE_BY_PLATFORM[platform]
  if (!required) return { route: "refused", code: "unsupported_platform", why: `Posting to ${platform || "this channel"} is not supported.` }
  const idv = connectionIdentityVerdict(a)
  if (!idv.ok) return idv.code === "personal_profile" ? { route: "manual_share", kind: "personal_profile", why: idv.why } : { route: "refused", code: idv.code, why: idv.why }
  const scopes = a.scope == null || !String(a.scope).trim() ? null : String(a.scope).split(/[\s,]+/).filter(Boolean)
  if (scopes == null) return { route: "refused", code: "permission_unverified", why: `We cannot confirm this ${platform} account allows posting — connect it again to grant posting permission.` }
  if (!scopes.includes(required)) return { route: "refused", code: "permission_missing", why: `This ${platform} account was connected without posting permission — connect it again and allow posting.` }
  if (a.token_expires_at && Date.parse(a.token_expires_at) <= now.getTime()) return { route: "refused", code: "token_expired", why: `This ${platform} connection has expired — its owner needs to connect it again.` }
  return { route: "publish", kind: platform === "facebook" ? "page" : platform === "youtube" ? "channel" : "profile_api", why: platform === "facebook" ? "a Facebook Page with posting permission" : `${platform} with posting permission` }
}

/** PURE. Is this destination authorized by its OWNER for this reach? A grant by anyone but the connection's owner is void. */
export function grantCovers(g: DestinationGrant | undefined, a: DestinationAccount, reach: ReachKind): { ok: boolean; why: string } {
  if (!g) return { ok: false, why: "Its owner has not opted this account in to coordinated posts." }
  if (!a.user_id || g.owner_user_id !== a.user_id || g.granted_by !== a.user_id) return { ok: false, why: "This account's opt-in was not given by the account's owner." }
  if (g.account_ref !== `${String(a.platform).toLowerCase()}:${a.account_id ?? ""}`) return { ok: false, why: "This account was connected to a different page or profile since its owner opted in — the owner must opt in again." }
  if (!g.accept_reach.includes(reach)) return { ok: false, why: `Its owner accepts coordinated posts only from ${g.accept_reach.length ? g.accept_reach.join(" / ") : "no"} campaigns.` }
  return { ok: true, why: g.authority === "brokerage_controlled" ? "a brokerage-controlled page authorized by its connecting admin" : "opted in by its owner" }
}

// ─── content version ────────────────────────────────────────────────────────────────────────────────────────────────────

/** PURE. The content version an approval covers: text + media + hashtags. Any edit is a new version. */
export function coordinatedContentDigest(p: { content?: string | null; media_urls?: string[] | null; hashtags?: string[] | null }): string {
  return createHash("sha256").update(JSON.stringify([String(p.content ?? ""), [...(p.media_urls ?? [])], [...(p.hashtags ?? [])]])).digest("hex")
}

/** The ONE idempotency key of a coordinated publish: tenant + destination + content version (never the child row's id). */
function coordinatedReceiptKey(brokerageId: string, accountRowId: string, digest: string): string {
  return `${RECEIPT_KEY_PREFIX}:${brokerageId}:${accountRowId}:${digest.slice(0, 40)}`
}

/** PURE. Is a publish error an outcome we cannot know (a timeout after dispatch, or the ledger refusing to replay an unknown)? */
export function isOutcomeUnknownError(error: string | null | undefined): boolean {
  return /timed?[\s-]?out|ETIMEDOUT|ECONNRESET|\b504\b|outcome unknown/i.test(String(error ?? ""))
}

// ─── the campaign creator ───────────────────────────────────────────────────────────────────────────────────────────────

export interface CoordinatedActor { userId: string; brokerageId: string; userType: string | null }

/**
 * The seats that may administer the WORKSPACE — the tenant-admin roster by NAMED SUBTRACTION (CLAUDE.md §4): minus `team_lead`
 * (leads a team — teams.team_lead_id — never the workspace) and minus `compliance_officer` (reviews, never publishes).
 */
const WORKSPACE_ADMIN_SEATS: ReadonlySet<string> = new Set([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead" && t !== "compliance_officer"))

/**
 * Who the viewer is FOR THIS FEATURE — the one answer the panel and the server doors share (round 2, item 3).
 *
 * WAVE 159 (lane 159A4 — handed over by 159A3): THE ROSTER IS A ROLE, NOT A REACH. `isAdmin` was resolveTenantAdmin's answer
 * minus the user_type spellings team_lead / compliance_officer — so an AGENT holding a pinned team_lead (or compliance_officer)
 * GRANT passed the roster by grant, failed neither subtraction (their user_type is `agent`) and became a workspace administrator:
 * coordinated posts to every agent's channels, the workspace switch, brokerage-controlled Pages. And one office's broker of a
 * multi-office tenant administered every office's channels. Now `isAdmin` needs (1) an admin SEAT — the user_type, or a grant
 * pinned to this tenant, in WORKSPACE_ADMIN_SEATS (a team_lead / compliance grant is not one) — and (2) that seat's ONE list
 * scope (lib/auth/agent-work-oversight.ts) to be tenant-wide with write reach. An office admin whose scope is narrower gets the
 * offices it oversees (`officeIds`, write reach only) — an office reach inside them, never the workspace. Any unreadable step
 * refuses (fail closed). The team lead anchor (teams.team_lead_id) is unchanged.
 */
export async function coordinatedViewer(svc: Svc, actor: CoordinatedActor): Promise<{ ok: true; isAdmin: boolean; ledTeamIds: string[]; officeIds: string[] } | { ok: false; error: string }> {
  const t = String(actor.userType ?? "").toLowerCase()
  const admin = await resolveTenantAdmin(svc as never, actor.userId, { user_type: actor.userType, brokerage_id: actor.brokerageId })
  if (!admin.ok) return { ok: false, error: "Your permissions could not be checked right now." }
  const { data, error } = await svc.from("teams").select("id, team_lead_id, brokerage_id, deleted_at").eq("brokerage_id", actor.brokerageId).eq("team_lead_id", actor.userId)
  if (error) return { ok: false, error: "Your team could not be checked right now." }
  const ledTeamIds = ((data ?? []) as Array<{ id: string; deleted_at?: string | null }>).filter((r) => !r.deleted_at).map((r) => r.id)
  let adminSeat: string | null = null
  if (admin.isTenantAdmin) {
    if (WORKSPACE_ADMIN_SEATS.has(t)) adminSeat = t
    else if (admin.via === "grant") {
      const { readRoleGrants } = await import("@/lib/auth/role-grants")
      const res = await readRoleGrants(svc as never, actor.userId)
      if (!res.ok) return { ok: false, error: "Your permissions could not be checked right now." }
      adminSeat = res.grants
        .filter((g) => !!g.brokerage_id && g.brokerage_id === actor.brokerageId)
        .map((g) => String(g.role ?? "").toLowerCase())
        .find((r) => WORKSPACE_ADMIN_SEATS.has(r)) ?? null
    }
  }
  if (!adminSeat) return { ok: true, isAdmin: false, ledTeamIds, officeIds: [] }
  const { resolveAgentWorkListScope } = await import("@/lib/auth/agent-work-oversight")
  const listed = await resolveAgentWorkListScope(svc as never, { userId: actor.userId, brokerageId: actor.brokerageId, userType: adminSeat })
  if (!listed.ok) return { ok: false, error: listed.error }
  const writes = listed.scope.canWrite
  const isAdmin = writes && listed.scope.kind === "tenant"
  return { ok: true, isAdmin, ledTeamIds, officeIds: writes && !isAdmin ? [...listed.scope.locationIds] : [] }
}

/**
 * Who may coordinate a post across OTHER agents' channels. SEAM FOR LANE 157B: reads the EXISTING tenant-admin rule and the team
 * lead anchor (teams.team_lead_id); a delegated marketing-staff grant ("prepares for one agent") is 157B's and is NOT read here —
 * preparing for one agent never becomes reach over the others. A compliance officer reviews; they do not publish.
 */
async function creatorAuthority(svc: Svc, actor: CoordinatedActor, reach: CoordinatedReach): Promise<{ ok: true; basis: string } | { ok: false; why: string }> {
  if (String(actor.userType ?? "").toLowerCase() === "compliance_officer") return { ok: false, why: "A compliance officer reviews marketing; they cannot launch a coordinated post." }
  const v = await coordinatedViewer(svc, actor)
  if (!v.ok) return { ok: false, why: `${v.error} Nothing was sent.` }
  if (v.isAdmin) return { ok: true, basis: "workspace administrator" }
  if (reach.kind === "team" && reach.teamId && v.ledTeamIds.includes(reach.teamId)) return { ok: true, basis: "the team's lead" }
  // WAVE 159 (lane 159A4): an office admin coordinates within an office it oversees — never beyond it.
  if (reach.kind === "office" && reach.officeId && v.officeIds.includes(reach.officeId)) return { ok: true, basis: "the office's broker" }
  return { ok: false, why: reach.kind === "team" ? "Only this team's lead or a workspace administrator can coordinate a post to this team." : "Only a workspace administrator can coordinate a post beyond a single team." }
}

// ─── the per-sender variant (the existing generation rails) ─────────────────────────────────────────────────────────────

export type SenderVariant = { ok: true; text: string; voiceVersion: string } | { ok: false; reason: string; sameText: boolean }
export interface VariantDeps {
  /** Does this sender have a voice of their OWN on file? Production: lib/repurpose/refurbish-run.ts senderHasOwnVoice. No model call. */
  hasOwnVoice?: (svc: Svc, brokerageId: string, userId: string) => Promise<boolean>
  /** Draft the variant. Production: lib/repurpose/refurbish-run.ts draftCoordinatedSenderVariant (voice + composer + spend + compliance). */
  draft?: (svc: Svc, a: { brokerageId: string; senderUserId: string; platform: string; approvedText: string }) => Promise<SenderVariant>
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
  scheduledFor?: string | null
  awaitsOwnerApproval?: boolean
  /** What this sender's copy will be: their own variant, or the same approved text. */
  copy?: "sender_variant" | "same_text"
  export?: { text: string; mediaUrls: string[] }
  stagedPostId?: string | null
}

export type PlanResult =
  | { ok: true; launched: boolean; sourcePostId: string; digest: string; reach: CoordinatedReach; destinations: PlannedDestination[]; staged: number; notes: string[] }
  | { ok: false; error: string }

/** What the gate judges: the words, and the pictures and channel that make a post visual (OI-W160-13). */
export interface GatedPiece { content: string; brokerageId: string; authorUserId: string; listingId?: string | null; mediaUrls: string[]; platforms: string[] }

export interface PlanDeps extends VariantDeps, LogoDeps {
  now?: Date
  /** The fair-housing / brand gate (production: lib/kernel/marketing/real-estate-compliance-gate.ts runComplianceGate). */
  complianceGate?: (i: GatedPiece) => Promise<{ passed: boolean; requiresHumanReview: boolean; violations: Array<{ detail: string }>; advisories?: string[] }>
}

async function defaultComplianceGate(i: GatedPiece) {
  const { runComplianceGate } = await import("@/lib/kernel/marketing/real-estate-compliance-gate")
  const piece = { ...i, contentType: "social_post" as const }
  return runComplianceGate(piece)
}
// ── OI-W160-13: a picture or carousel carries the sender's team logo, else the brokerage's (the ONE brand resolver) ──
// TOMBSTONE (wave 160 integration): MediaFact restated a file's url and kind; SURVIVOR lib/social/media-kind.ts MediaInfo,
// to which this module adds the one fact of its own, the listing record's logo overlay.
type LogoedMedia = MediaInfo & { hasLogoOverlay: boolean }
/**
 * What each file IS comes from THE ONE resolver (lib/social/media-kind.ts resolveMediaInfo); the listing record also says
 * whether a picture already carries a logo. A record that cannot be read refuses (nothing is guessed).
 * TOMBSTONE (wave 160 integration): this module's own record → storage → extension order (VIDEO_URL_RE, defaultStoredType)
 * stood here; SURVIVOR lib/social/media-kind.ts resolveMediaInfo.
 */
async function mediaFacts(svc: Svc, brokerageId: string, urls: string[], storedType?: LogoDeps["storedType"]): Promise<{ ok: true; facts: LogoedMedia[] } | { ok: false }> {
  if (urls.length === 0) return { ok: true, facts: [] }
  const [info, listing] = await Promise.all([
    resolveMediaInfo(svc, brokerageId, urls, undefined, storedType),
    svc.from("listing_media").select("file_url, has_logo_overlay").eq("brokerage_id", brokerageId).in("file_url", urls),
  ])
  if (!info.ok || listing.error) return { ok: false }
  const logoed = new Set(((listing.data ?? []) as Array<{ file_url: string; has_logo_overlay: boolean | null }>).filter((r) => r.has_logo_overlay === true).map((r) => r.file_url))
  return { ok: true, facts: info.media.map((m) => ({ ...m, hasLogoOverlay: logoed.has(m.url) })) }
}
const OTHER_LOGO_WHY = "Held — This image already carries another logo — choose the original photo."
/** Is THIS logo already on the picture? The listing record says a logo overlay, or our generator marked the object. */
function alreadyCarries(f: LogoedMedia, logoUrl: string): boolean {
  if (f.hasLogoOverlay) return true
  return carriedLogoMarker(f.url) === logoMarker(logoUrl)
}
const ADD_LOGO_WHY = "Held — add your logo (team or brokerage brand settings), then coordinate this post again. A picture is never posted without it."

export interface LogoDeps {
  storedType?: (url: string) => Promise<string | null>
  resolveLogo?: (i: { brokerageId: string; teamId: string | null; agentUserId: string }) => Promise<{ url: string; level: string } | null>
  brandImage?: (i: { imageUrl: string; logoUrl: string; path: string; brokerageId: string | null }) => Promise<{ ok: true; url: string } | { ok: false; why: string }>
}
async function defaultResolveLogo(i: { brokerageId: string; teamId: string | null; agentUserId: string }) {
  const { resolveBrandContext } = await import("@/lib/branding/resolve-brand-context")
  const brand = await resolveBrandContext({ brokerageId: i.brokerageId, teamId: i.teamId, agentUserId: i.agentUserId })
  return brand.logoUrl ? { url: brand.logoUrl, level: brand.source.logo } : null
}
async function defaultBrandImage(i: { imageUrl: string; logoUrl: string; path: string; brokerageId: string | null }) {
  const { brandFinishedImage } = await import("@/lib/ai/image-generation")
  return brandFinishedImage(i)
}
async function defaultHasOwnVoice(svc: Svc, brokerageId: string, userId: string): Promise<boolean> {
  const { senderHasOwnVoice } = await import("@/lib/repurpose/refurbish-run")
  return senderHasOwnVoice(svc, brokerageId, userId)
}
async function defaultDraft(svc: Svc, a: { brokerageId: string; senderUserId: string; platform: string; approvedText: string }): Promise<SenderVariant> {
  const { draftCoordinatedSenderVariant } = await import("@/lib/repurpose/refurbish-run")
  return draftCoordinatedSenderVariant(svc, a)
}

/**
 * PREVIEW (launch=false) or LAUNCH (launch=true) a coordinated post. The tenant and creator come from the caller's SESSION
 * (`actor`); `sourcePostId` and `reach` are the only request facts, re-read / re-checked inside this tenant. Preview writes
 * nothing and calls no model. Launch stages one scheduled social_posts row per publishable destination (idempotent).
 */
export async function planCoordinatedPost(svc: Svc, actor: CoordinatedActor, input: { sourcePostId: string; reach: CoordinatedReach; launch: boolean }, deps: PlanDeps = {}): Promise<PlanResult> {
  const now = deps.now ?? new Date()
  const reach = input.reach
  if (!reach || !(REACH_KINDS as readonly string[]).includes(reach.kind)) return { ok: false, error: "Choose who this post should reach." }

  const who = await creatorAuthority(svc, actor, reach)
  if (!who.ok) return { ok: false, error: who.why }

  const { data: src, error: srcErr } = await svc.from("social_posts")
    .select("id, brokerage_id, user_id, agent_id, platform, content, media_urls, hashtags, approval_status, approved_by, approved_at, status, marketing_campaign_id, post_type, listing_id, post_brief")
    .eq("id", input.sourcePostId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (srcErr) return { ok: false, error: "The post could not be read right now — nothing was sent." }
  if (!src) return { ok: false, error: "That post is not in your workspace." }
  const source = src as Record<string, any>
  if ((source.post_brief as Record<string, unknown> | null)?.source === COORDINATED_POST_SOURCE) return { ok: false, error: "This is already a coordinated copy — coordinate the original post instead." }
  if (source.approval_status !== "approved" || !source.approved_by) return { ok: false, error: "This post has not been approved yet — approve it before coordinating it." }
  if (["cancelled", "failed"].includes(String(source.status))) return { ok: false, error: `This post is ${source.status} — it cannot be coordinated.` }

  const complianceGate = deps.complianceGate ?? defaultComplianceGate
  const gate = await complianceGate({ content: String(source.content ?? ""), brokerageId: actor.brokerageId, authorUserId: String(source.user_id ?? actor.userId), listingId: source.listing_id ?? null, mediaUrls: source.media_urls ?? [], platforms: [String(source.platform ?? "")] })
  if (!gate.passed) return { ok: false, error: `Held for compliance review before anything is sent: ${gate.violations.map((v) => v.detail).slice(0, 2).join(" ")}` }

  const set = await readCoordinatedPostingSetting(svc, actor.brokerageId)
  if (!set.ok) return { ok: false, error: "Coordinated posting could not be checked right now — nothing was sent." }
  const lvl = reachAllowedBySetting(set.setting, reach)
  if (!lvl.allowed) return { ok: false, error: `${lvl.why} An administrator can turn on "Allow coordinated posting across authorized agent channels" in Social settings.` }

  let uq = svc.from("users").select("id, first_name, last_name, status, deleted_at, brokerage_id, team_id, location_id").eq("brokerage_id", actor.brokerageId)
  if (reach.kind === "team") uq = uq.eq("team_id", reach.teamId ?? "")
  else if (reach.kind === "office") uq = uq.eq("location_id", reach.officeId ?? "")
  else if (reach.kind === "agents") uq = uq.in("id", (reach.agentUserIds ?? []).filter(Boolean).slice(0, 500))
  const { data: users, error: usersErr } = await uq
  if (usersErr) return { ok: false, error: "The agents in this group could not be read — nothing was sent." }
  const active = ((users ?? []) as Array<Record<string, any>>).filter((u) => u.brokerage_id === actor.brokerageId && !u.deleted_at && (u.status == null || u.status === "active"))
  const notes: string[] = []
  if (reach.kind === "agents") {
    const missing = (reach.agentUserIds ?? []).filter((id) => !active.some((s) => s.id === id))
    if (missing.length) notes.push(`${missing.length} chosen ${missing.length === 1 ? "person is" : "people are"} not an active agent in this workspace and ${missing.length === 1 ? "was" : "were"} left out.`)
  }
  const seats = active.filter((u) => recipientAllowed(set.setting, { teamId: u.team_id ?? null, officeId: u.location_id ?? null }))
  if (seats.length < active.length) notes.push(`${active.length - seats.length} agent(s) are in a team or office where coordinated posting is off and were left out.`)
  if (seats.length === 0) return { ok: true, launched: false, sourcePostId: source.id, digest: coordinatedContentDigest(source), reach, destinations: [], staged: 0, notes: [...notes, "No agent in this group can receive coordinated posts."] }

  const seatIds = seats.map((s) => s.id as string)
  const nameOf = new Map(seats.map((s) => [s.id as string, `${s.first_name ?? ""} ${s.last_name ?? ""}`.trim() || null]))
  const { data: accts, error: acctErr } = await svc.from("social_media_accounts")
    .select("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active")
    .eq("brokerage_id", actor.brokerageId).in("user_id", seatIds)
  if (acctErr) return { ok: false, error: "The connected accounts could not be read — nothing was sent." }
  const accounts = ((accts ?? []) as DestinationAccount[]).filter((a) => a.brokerage_id === actor.brokerageId && a.is_active !== false)

  const digest = coordinatedContentDigest(source)
  const { data: prior, error: priorErr } = await svc.from("social_posts")
    .select("id, social_account_id, status, approval_status, created_at, marketing_campaign_id, post_brief")
    .eq("brokerage_id", actor.brokerageId).eq("post_brief->>source", COORDINATED_POST_SOURCE).in("social_account_id", accounts.map((a) => a.id).concat(["00000000-0000-0000-0000-000000000000"]))
  if (priorErr) return { ok: false, error: "Earlier coordinated posts could not be checked for duplicates — nothing was sent." }
  const { loadFollowupPolicy } = await import("@/lib/ai-isa/followup-policy")
  const gapHours = (await loadFollowupPolicy(svc as never, actor.brokerageId)).policy.guardrails.minHoursBetweenTouches
  const windowStart = now.getTime() - gapHours * 3_600_000
  const live = ((prior ?? []) as Array<Record<string, any>>).filter((p) => p.status !== "cancelled" && p.approval_status !== "rejected")
  const duplicateWhy = (accountId: string): string | null => {
    for (const p of live) {
      if (p.social_account_id !== accountId) continue
      const b = (p.post_brief ?? {}) as Record<string, unknown>
      if (b.coordinated_source_post_id === source.id) return "Already received this post."
      if (source.marketing_campaign_id && p.marketing_campaign_id === source.marketing_campaign_id && Date.parse(String(p.created_at ?? "")) >= windowStart) return `Already received a post from this campaign in the last ${gapHours} hours.`
    }
    return null
  }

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

  // SCHEDULE — the ONE omnipresence planner per owner (the tenant's fatigue floor between one owner's channels), each owner's
  // first slot offset by an even share of that same floor, so N senders spread across one fatigue window, never one minute.
  const { planOmnipresenceSchedule } = await import("@/lib/repurpose/omnipresence-plan")
  const byOwner = new Map<string, Array<{ a: DestinationAccount; grant: DestinationGrant }>>()
  for (const p of publishable) byOwner.set(p.a.user_id as string, [...(byOwner.get(p.a.user_id as string) ?? []), p])
  const slotOf = new Map<string, string>()
  const owners = [...byOwner.keys()].sort()
  owners.forEach((owner, i) => {
    const offsetMs = owners.length > 1 ? Math.round((i * gapHours * 3_600_000) / owners.length) : 0
    for (const s of planOmnipresenceSchedule({ platforms: byOwner.get(owner)!.map((g) => g.a.id), sourceKey: `social_post:${source.id}`, carried: [], now: new Date(now.getTime() + offsetMs), gapHours })) if (s.at) slotOf.set(s.platform, s.at)
  })

  // WHOSE VOICE — read (no model call) for every sender; the preview says plainly what each account will carry.
  const hasOwnVoice = deps.hasOwnVoice ?? defaultHasOwnVoice
  const ownVoice = new Map<string, boolean>()
  for (const owner of owners) {
    let own = false
    try { own = await hasOwnVoice(svc, actor.brokerageId, owner) } catch { own = false }
    ownVoice.set(owner, own)
  }
  if (publishable.length > 0 && owners.every((o) => !ownVoice.get(o))) notes.push("Same text on every account — none of these agents has a voice of their own on file, so the approved text is used as is.")

  const draft = deps.draft ?? defaultDraft
  const media0 = await mediaFacts(svc, actor.brokerageId, (source.media_urls ?? []).filter((u: unknown): u is string => typeof u === "string"), deps.storedType)
  if (!media0.ok) return { ok: false, error: "The pictures on this post could not be checked — nothing was sent." }
  const pictureFacts = media0.facts.filter((f) => f.kind !== "video")
  const pictures = pictureFacts.map((f) => f.url)
  const teamOfSeat = new Map(seats.map((s) => [s.id as string, (s.team_id as string | null) ?? null]))
  const brandedBy = new Map<string, Array<{ ok: true; url: string } | { ok: false; why: string }>>() // one set of files per logo
  let staged = 0
  for (const { a, grant } of publishable) {
    const owner = a.user_id as string
    let content = String(source.content ?? "")
    let media: string[] = [...(source.media_urls ?? [])]
    let logo: { url: string; level: string } | null = null
    if (pictures.length > 0) {
      let unreadable = false
      try { logo = await (deps.resolveLogo ?? defaultResolveLogo)({ brokerageId: actor.brokerageId, teamId: teamOfSeat.get(owner) ?? null, agentUserId: owner }) }
      catch (e) { unreadable = true; console.error(`[coordinated-posting] logo for ${a.id}: ${e instanceof Error ? e.message : String(e)}`) }
      if (!logo) { destinations.push({ accountId: a.id, platform: a.platform, accountName: a.account_name ?? null, ownerUserId: owner, ownerName: nameOf.get(owner) ?? null, route: "refused", why: unreadable ? "Your logo could not be read — nothing was sent to this account." : ADD_LOGO_WHY }); continue }
      const mine = logoMarker(logo.url)
      if (pictureFacts.some((f) => !f.hasLogoOverlay && (carriedLogoMarker(f.url) ?? mine) !== mine)) { destinations.push({ accountId: a.id, platform: a.platform, accountName: a.account_name ?? null, ownerUserId: owner, ownerName: nameOf.get(owner) ?? null, route: "refused", why: OTHER_LOGO_WHY }); continue }
    }
    let copy: "sender_variant" | "same_text" = ownVoice.get(owner) ? "sender_variant" : "same_text"
    let variantVersion: string | null = null
    let why = ""
    let advisories = gate.advisories
    if (copy === "sender_variant" && input.launch) {
      const v = await draft(svc, { brokerageId: actor.brokerageId, senderUserId: owner, platform: String(a.platform).toLowerCase(), approvedText: content })
      if (v.ok) {
        // THE EXISTING FAIR-HOUSING GATE on the exact words this sender will publish.
        const vg = await complianceGate({ content: v.text, brokerageId: actor.brokerageId, authorUserId: owner, listingId: source.listing_id ?? null, mediaUrls: source.media_urls ?? [], platforms: [String(a.platform).toLowerCase()] })
        if (vg.passed) { content = v.text; variantVersion = v.voiceVersion; advisories = vg.advisories }
        else { copy = "same_text"; why = " Their drafted variant was held by the fair-housing gate, so the approved text is used." }
      } else { copy = "same_text"; why = ` ${v.reason} — the approved text is used.` }
    }
    // A drafted variant ALWAYS waits for its sender; the same approved text may go without asking only where the owner said so.
    const awaitsOwnerApproval = copy === "sender_variant" || !grant.auto_approve || gate.requiresHumanReview
    const entry: PlannedDestination = {
      accountId: a.id, platform: a.platform, accountName: a.account_name ?? null, ownerUserId: owner, ownerName: nameOf.get(owner) ?? null, route: "publish", copy,
      why: `${copy === "sender_variant" ? "A version in this agent's own voice, for them to approve." : grant.authority === "brokerage_controlled" ? "Brokerage page — the approved text." : awaitsOwnerApproval ? "The approved text — waits for its owner to approve." : "The approved text — its owner pre-approved coordinated posts."}${why}`,
      scheduledFor: slotOf.get(a.id) ?? now.toISOString(), awaitsOwnerApproval,
    }
    if (input.launch && logo) {
      let made = brandedBy.get(logo.url)
      if (!made) {
        made = []
        for (const [n, imageUrl] of pictures.entries()) made.push(alreadyCarries(pictureFacts[n], logo.url) ? { ok: true, url: imageUrl } : await (deps.brandImage ?? defaultBrandImage)({ imageUrl, logoUrl: logo.url, brokerageId: actor.brokerageId, path: `coordinated/${actor.brokerageId}/${source.id}/${createHash("sha256").update(`${logo.url}|${imageUrl}`).digest("hex").slice(0, 24)}-${n}.png` }))
        brandedBy.set(logo.url, made)
      }
      const failed = made.find((m) => !m.ok) as { why: string } | undefined
      if (failed) { entry.route = "refused"; entry.why = `Held — your logo could not be placed on the picture (${failed.why}). Nothing was sent to this account.`; destinations.push(entry); continue }
      media = media.map((u) => { const i = pictures.indexOf(u); return i < 0 ? u : (made![i] as { url: string }).url })
    }
    if (input.launch) {
      const childDigest = coordinatedContentDigest({ content, media_urls: media, hashtags: source.hashtags ?? [] })
      const { data: stagedPost, error: insErr } = await svc.from("social_posts").insert({
        brokerage_id: actor.brokerageId,
        user_id: owner,
        agent_id: a.agent_id ?? null,
        social_account_id: a.id,
        platform: String(a.platform).toLowerCase(),
        content,
        media_urls: media,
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
        ai_generated: copy === "sender_variant",
        // Lineage FLAT on post_brief (PostgREST `post_brief->>key` reads one level). Set by THIS code only — a model's output is
        // the `content` string and nothing else: it can never set the tenant, the account, the owner or the approval.
        post_brief: {
          ...(advisories?.length ? { state_advisories: advisories } : {}),
          source: COORDINATED_POST_SOURCE,
          coordinated_source_post_id: source.id,
          coordinated_digest: digest,
          coordinated_logo_url: logo?.url ?? null,
          coordinated_logo_level: logo?.level ?? null,
          coordinated_pictures: pictures.length,
          coordinated_copy: copy,
          coordinated_copy_digest: childDigest,
          coordinated_voice_version: variantVersion,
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
      else { entry.stagedPostId = (Array.isArray(stagedPost) ? stagedPost[0]?.id : (stagedPost as { id?: string } | null)?.id) ?? null; staged++ }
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
      detail: { coordinated: { source_post_id: source.id, digest, reach, staged, destinations: destinations.map((d) => ({ account: d.accountId, route: d.route, copy: d.copy ?? null })) } },
    }).catch((e: unknown) => ({ recorded: false, error: e instanceof Error ? e.message : String(e) }))
    if (!r.recorded) notes.push("The launch decision could not be recorded in the activity ledger (the posts are still staged).")
  }
  return { ok: true, launched: input.launch, sourcePostId: source.id, digest, reach, destinations, staged, notes }
}

// ─── the egress check — re-read at SEND time by the publish cron ────────────────────────────────────────────────────────

export type EgressVerdict =
  | { ok: true; idempotencyKey: string; detail: Record<string, unknown> }
  | { ok: false; why: string; final: boolean }

/** THE SPONSOR / SEAT SEAM (named for lane 157E): may this destination owner's seat send right now? */
export type SeatStandingCheck = (svc: Svc, a: { brokerageId: string; ownerUserId: string }) => Promise<{ ok: true; seat: { team_id: string | null; location_id: string | null } } | { ok: false; why: string; final: boolean }>

/** The default standing: the owner's seat is active in THIS workspace and the workspace's own status is active. */
export const seatAndWorkspaceStanding: SeatStandingCheck = async (svc, a) => {
  const { data: owner, error: ownerErr } = await svc.from("users").select("id, status, deleted_at, brokerage_id, team_id, location_id").eq("id", a.ownerUserId).maybeSingle()
  if (ownerErr) return { ok: false, final: false, why: "The account owner's seat could not be re-checked — held, not sent." }
  const o = owner as Record<string, any> | null
  if (!o || o.brokerage_id !== a.brokerageId || o.deleted_at || (o.status != null && o.status !== "active")) return { ok: false, final: true, why: "The account owner's seat is no longer active in this workspace." }
  const { data: brk, error: brkErr } = await svc.from("brokerages").select("id, status").eq("id", a.brokerageId).maybeSingle()
  if (brkErr) return { ok: false, final: false, why: "The workspace's plan could not be re-checked — held, not sent." }
  const bs = (brk as { status?: string | null } | null)?.status
  if (!brk || (bs != null && bs !== "active")) return { ok: false, final: false, why: "The workspace's plan is not active — coordinated posts are paused until it is." }
  return { ok: true, seat: { team_id: o.team_id ?? null, location_id: o.location_id ?? null } }
}

export interface CoordinatedEgressOptions {
  /** Lane 157E wires the sponsorship check here (wrapping seatAndWorkspaceStanding). Default: seatAndWorkspaceStanding. */
  seatStanding?: SeatStandingCheck
}

/** Is this social_posts row a coordinated destination row? */
export function isCoordinatedPost(post: { post_brief?: unknown }): boolean {
  return isObj(post.post_brief) && post.post_brief.source === COORDINATED_POST_SOURCE
}

/**
 * Re-check everything a coordinated destination row was staged under, immediately before the provider is called. Fails CLOSED:
 * any read that cannot run refuses (final=false → held for a later tick; final=true → the authorization is gone).
 */
export async function coordinatedEgressVerdict(svc: Svc, post: Record<string, any>, now: Date = new Date(), opts: CoordinatedEgressOptions = {}): Promise<EgressVerdict> {
  const b = (post.post_brief ?? {}) as Record<string, any>
  const brokerageId = String(post.brokerage_id ?? "")
  if (!brokerageId || !post.social_account_id || !post.user_id) return { ok: false, final: true, why: "This coordinated post names no workspace, account or owner." }
  const set = await readCoordinatedPostingSetting(svc, brokerageId)
  if (!set.ok) return { ok: false, final: false, why: "Coordinated posting could not be re-checked — held, not sent." }
  const reachKind = String(b.coordinated_reach ?? "") as ReachKind
  const reach: CoordinatedReach = { kind: reachKind, teamId: reachKind === "team" ? b.coordinated_reach_ref ?? undefined : undefined, officeId: reachKind === "office" ? b.coordinated_reach_ref ?? undefined : undefined }
  const lvl = reachAllowedBySetting(set.setting, reach)
  if (!lvl.allowed) return { ok: false, final: true, why: `${lvl.why} Nothing was posted.` }

  const standing = await (opts.seatStanding ?? seatAndWorkspaceStanding)(svc, { brokerageId, ownerUserId: String(post.user_id) })
  if (!standing.ok) return standing
  if (!recipientAllowed(set.setting, { teamId: standing.seat.team_id, officeId: standing.seat.location_id })) return { ok: false, final: true, why: "Coordinated posting is turned off for this agent's team or office. Nothing was posted." }

  const { data: acct, error: acctErr } = await svc.from("social_media_accounts").select("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active").eq("id", post.social_account_id).eq("brokerage_id", brokerageId).maybeSingle()
  if (acctErr) return { ok: false, final: false, why: "The destination account could not be re-checked — held, not sent." }
  const a = acct as DestinationAccount | null
  if (!a) return { ok: false, final: true, why: "This account is no longer connected in this workspace." }
  if (a.user_id !== post.user_id) return { ok: false, final: true, why: "This account now belongs to someone else — the earlier opt-in does not carry over." }
  const holds = await readSocialHolds(svc, brokerageId)
  if (!holds.ok) return { ok: false, final: false, why: "Whether this account is still approved could not be checked — held, not sent." }
  if (isSocialHeld(holds.holds[socialHoldKey(a.user_id, a.platform)])) return { ok: false, final: true, why: HELD_WHY }
  const v = classifyDestination(a, now)
  if (v.route !== "publish") return { ok: false, final: v.route === "manual_share" || (v.route === "refused" && v.code !== "token_expired"), why: v.why }
  const covers = grantCovers(set.setting.destinations[a.id], a, reachKind)
  if (!covers.ok) return { ok: false, final: true, why: `${covers.why} Nothing was posted.` }

  if (Number(b.coordinated_pictures ?? (post.media_urls ?? []).length) > 0 && !b.coordinated_logo_url) return { ok: false, final: true, why: "This picture was prepared without your logo — coordinate the post again. Nothing was posted." }

  // THE APPROVED VERSION: the source still approved AND unchanged; this copy still the version staged; a variant approved by its sender.
  const digest = String(b.coordinated_digest ?? "")
  const { data: src, error: srcErr } = await svc.from("social_posts").select("id, brokerage_id, content, media_urls, hashtags, approval_status").eq("id", b.coordinated_source_post_id ?? "").eq("brokerage_id", brokerageId).maybeSingle()
  if (srcErr) return { ok: false, final: false, why: "The original post could not be re-checked — held, not sent." }
  const s = src as Record<string, any> | null
  if (!s || s.approval_status !== "approved" || coordinatedContentDigest(s) !== digest) return { ok: false, final: true, why: "The original post was changed or its approval withdrawn after this was scheduled — the earlier approval no longer covers it. Nothing was posted." }
  const copyDigest = String(b.coordinated_copy_digest ?? digest)
  if (coordinatedContentDigest(post) !== copyDigest) return { ok: false, final: true, why: "This copy was edited after it was prepared — it needs a new approval before it can post." }
  if (b.coordinated_copy === "sender_variant" && post.approved_by !== post.user_id) return { ok: false, final: true, why: "A version written in an agent's voice posts only after that agent approves it." }

  return {
    ok: true,
    idempotencyKey: coordinatedReceiptKey(brokerageId, a.id, copyDigest),
    detail: { coordinated: { source_post_id: s.id, destination_account_id: a.id, account_owner_user_id: a.user_id, platform: a.platform, campaign_id: post.marketing_campaign_id ?? null, content_digest: copyDigest, source_digest: digest, copy: b.coordinated_copy ?? "same_text", reach: reachKind, authority: covers.why } },
  }
}

// ─── reconcile-before-retry (every social publish, coordinated or not) ──────────────────────────────────────────────────

export type ProviderProbe =
  | { kind: "found"; providerRef: string }
  | { kind: "absent"; proven?: boolean }
  | { kind: "indeterminate"; why: string }

export interface ReconcileDeps {
  now?: Date
  /** Ask the provider whether this post is live. Production: the Facebook Page feed (graphGet); other platforms indeterminate. */
  probe?: (i: { platform: string; accountId: string; accessToken: string; content: string; since: string; providerRef?: string | null }) => Promise<ProviderProbe>
}

/** The LIVE probe: a Facebook Page's own recent posts since the attempt, matched on the post's opening text. */
async function liveProbe(i: { platform: string; accountId: string; accessToken: string; content: string; since: string; providerRef?: string | null }): Promise<ProviderProbe> {
  // WAVE 160 (lane PUB): an accepted post is asked for BY ITS HANDLE — found, proven dropped, or still unknown.
  if (i.providerRef) {
    const asked = await probeAccepted(i.platform, i.providerRef, i.accessToken)
    // A Facebook handle that is not a video (no video_status) is looked for in the feed below, as before.
    if (i.platform !== "facebook" || asked.kind !== "indeterminate") return asked
  }
  if (i.platform !== "facebook") return { kind: "indeterminate", why: `no status query is wired for ${i.platform}` }
  const { graphGet } = await import("@/lib/providers/meta/client")
  const sinceUnix = Math.floor((Date.parse(i.since) - 120_000) / 1000)
  const res = await graphGet<{ data?: Array<{ id: string; message?: string | null }>; paging?: { next?: string } }>(i.accessToken, [i.accountId, "posts"], { fields: "id,message,created_time", since: sinceUnix, limit: 50 })
  if (!res.ok) return { kind: "indeterminate", why: "the provider did not answer the status query" }
  return matchProviderPosts(res.data?.data ?? [], i.content, !!res.data?.paging?.next)
}

/** What happened to a post the provider accepted: TikTok publish id, Facebook video id, Google local post name. */
async function probeAccepted(platform: string, ref: string, token: string): Promise<ProviderProbe> {
  const pending: ProviderProbe = { kind: "indeterminate", why: "the provider accepted it and has not confirmed it yet" }
  const { callConnector } = await import("@/lib/agentic-os/connector-gateway")
  if (platform === "tiktok") {
    // https://developers.tiktok.com/doc/content-posting-api-reference-get-video-status
    const res = await callConnector<any>({ connector: "tiktok", baseUrl: "https://open.tiktokapis.com", path: "v2/post/publish/status/fetch/", method: "POST", auth: { style: "bearer", token }, body: { publish_id: ref } })
    const s = res.data?.data?.status
    return s === "PUBLISH_COMPLETE" ? { kind: "found", providerRef: String(res.data.data.publicaly_available_post_id?.[0] ?? ref) } : s === "FAILED" ? { kind: "absent", proven: true } : pending
  }
  if (platform === "facebook") {
    const { graphGet } = await import("@/lib/providers/meta/client")
    const res = await graphGet<any>(token, [ref], { fields: "status" })
    const s = res.data?.status?.video_status
    return s === "ready" ? { kind: "found", providerRef: ref } : s === "error" ? { kind: "absent", proven: true } : pending
  }
  if (platform === "google_business") {
    const res = await callConnector<any>({ connector: "google_business", baseUrl: "https://mybusiness.googleapis.com", path: `v4/${ref}`, method: "GET", auth: { style: "bearer", token } })
    return res.data?.state === "LIVE" ? { kind: "found", providerRef: ref } : res.data?.state === "REJECTED" ? { kind: "absent", proven: true } : pending
  }
  return pending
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

/** A ledger row whose publish outcome is NOT known: still 'unknown', or relabelled 'failed / reconcile_no_evidence' by the
 *  reaper before round 2 (lib/outcomes/reconciliation.ts settleUnknownAction no longer does that to a social publish). */
function outcomeNotKnown(row: { status?: string | null; outcome?: string | null }): boolean {
  return row.status === "unknown" || (row.status === "failed" && row.outcome === "reconcile_no_evidence")
}

type ReconcileOutcome = "found" | "released" | "held" | "skipped"

/** Reconcile ONE ledger row against the provider; guarded on the status it read and COUNTED. Never throws. */
async function reconcileLedgerRow(svc: Svc, row: Record<string, any>, post: Record<string, any>, probe: NonNullable<ReconcileDeps["probe"]>, now: Date, errors: string[], channelOfMany = false): Promise<{ outcome: ReconcileOutcome; providerRef?: string; why?: string }> {
  // The destination's token through the ONE credential door (tenant + row pinned) — never a decrypt in this file.
  const { readSocialAccountCredential } = await import("@/lib/connections/resolve-scoped")
  const cred = await readSocialAccountCredential(svc, { brokerageId: String(row.brokerage_id), accountRowId: String(post.social_account_id ?? "") })
  let verdict: ProviderProbe
  if (cred.status !== "found") verdict = { kind: "indeterminate", why: "the destination account could not be read" }
  else {
    const a = cred.account
    try { verdict = await probe({ platform: a.platform.toLowerCase(), accountId: String(a.accountId ?? ""), accessToken: String(a.accessToken ?? ""), content: String(post.content ?? ""), since: String(row.created_at), providerRef: row.provider_ref ?? null }) }
    catch (e) { verdict = { kind: "indeterminate", why: e instanceof Error ? e.message : String(e) } }
  }
  // WAVE 160 (lane PUB): the provider ACCEPTED this one (it gave a handle) and was still working on it. Not yet in the feed is
  // not "never posted" — it is not released for a second send.
  if (verdict.kind === "absent" && !verdict.proven && row.provider_ref) verdict = { kind: "indeterminate", why: "the provider accepted it and has not shown it yet" }
  const stamp = now.toISOString()
  // THE LEDGER IS SETTLED BY THE ONE SETTLER (lib/outcomes/reconciliation-ledger.ts settleUnknownActionFromEvidence) — never here.
  const { settleUnknownActionFromEvidence } = await import("@/lib/outcomes/reconciliation-ledger")
  if (verdict.kind === "found") {
    const st = await settleUnknownActionFromEvidence(svc, { brokerageId: String(row.brokerage_id), ledgerId: String(row.id), fromStatus: String(row.status), outcome: "reconciled_provider_found", providerRef: verdict.providerRef, error: null, now })
    if (!st.ok) { errors.push(`${row.id}: settle refused (${st.error})`); return { outcome: "skipped" } }
    if (!st.settled) return { outcome: "skipped" }
    // One channel of a "post to every platform" row does not settle the whole row (settleFanOutRow does).
    if (!channelOfMany) {
      const { error: pErr } = await svc.from("social_posts").update({ status: "published", published_at: stamp, external_post_id: verdict.providerRef, error_message: null, updated_at: stamp }).eq("id", post.id).eq("brokerage_id", row.brokerage_id)
      if (pErr) errors.push(`${post.id}: published state not saved (${pErr.message})`)
    }
    const { error: lErr } = await svc.from("social_publish_log").insert({ social_post_id: post.id, brokerage_id: row.brokerage_id, platform: channelOfMany ? String(row.channel) : post.platform, account_id: post.social_account_id, campaign_id: post.marketing_campaign_id ?? null, publish_status: "published", external_post_id: verdict.providerRef, published_at: stamp, provider_response: { reconciled: true, ledger_id: row.id }, created_at: stamp })
    if (lErr) errors.push(`${post.id}: receipt not recorded (${lErr.message})`)
    return { outcome: "found", providerRef: verdict.providerRef }
  }
  if (verdict.kind === "absent") {
    const st = await settleUnknownActionFromEvidence(svc, { brokerageId: String(row.brokerage_id), ledgerId: String(row.id), fromStatus: String(row.status), outcome: "reconciled_absent", error: "the provider shows no such post — released for one retry under the same key", now })
    if (!st.ok) { errors.push(`${row.id}: release refused (${st.error})`); return { outcome: "skipped" } }
    if (!st.settled) return { outcome: "skipped" }
    return { outcome: "released" }
  }
  const why = `Outcome unknown — check the destination: the provider could not confirm whether this posted (${verdict.why}). Held for a person; it will not be re-sent automatically.`
  if (channelOfMany) return { outcome: "held", why }
  const { error: pErr } = await svc.from("social_posts").update({ ...(post.status === "scheduled" ? { status: "publishing" } : {}), error_message: why, updated_at: stamp }).eq("id", post.id).eq("brokerage_id", row.brokerage_id)
  if (pErr) errors.push(`${post.id}: hold note not saved (${pErr.message})`)
  return { outcome: "held", why }
}

/**
 * THE CRON PASS. Every social publish whose outcome is not known (a timeout after dispatch, or a pre-round-2 reaper relabel) is
 * asked of the provider BEFORE anything re-posts it: found → executed + one receipt (no new post); proven absent → released, and
 * the row goes back to 'scheduled' for exactly one retry under the same key; anything else → held for a person.
 */
export async function reconcileCoordinatedUnknownPublishes(svc: Svc, deps: ReconcileDeps = {}, opts: { limit?: number } = {}): Promise<{ scanned: number; found: number; released: number; held: number; errors: string[] }> {
  const out = { scanned: 0, found: 0, released: 0, held: 0, errors: [] as string[] }
  const now = deps.now ?? new Date()
  const probe = deps.probe ?? liveProbe
  try {
    const { data: rows, error } = await svc.from("agent_action_ledger").select("id, brokerage_id, status, outcome, subject_id, idempotency_key, provider_ref, created_at, updated_at")
      .eq("action", SOCIAL_PUBLISH_ACTION).or("status.eq.unknown,outcome.eq.reconcile_no_evidence").order("created_at", { ascending: true }).limit(opts.limit ?? 50)
    if (error) { if (!["42P01", "PGRST205"].includes(error.code ?? "")) out.errors.push(`unknown publishes read refused: ${error.message}`); return out }
    for (const row of ((rows ?? []) as Array<Record<string, any>>).filter(outcomeNotKnown)) {
      const { data: post, error: postErr } = await svc.from("social_posts").select("*").eq("id", row.subject_id ?? "").eq("brokerage_id", row.brokerage_id).maybeSingle()
      if (postErr || !post) { out.errors.push(`${row.id}: post ${postErr ? `unreadable (${postErr.message})` : "missing"}`); continue }
      const p = post as Record<string, any>
      // A relabelled row whose post nobody is trying to send again is left alone (the retry door below reconciles it on demand).
      if (row.status !== "unknown" && p.status !== "scheduled") continue
      if (p.platform === "all") {
        out.scanned++
        const r = await reconcileFanOutChannel(svc, row, p, probe, now, out.errors)
        if (r === "found") out.found++
        else if (r === "released") out.released++
        else if (r === "held") out.held++
        continue
      }
      out.scanned++
      const r = await reconcileLedgerRow(svc, row, p, probe, now, out.errors)
      if (r.outcome === "found") out.found++
      else if (r.outcome === "held") out.held++
      else if (r.outcome === "released") {
        out.released++
        const { error: pErr } = await svc.from("social_posts").update({ status: "scheduled", error_message: "The provider confirmed the earlier attempt did not post — retrying once.", updated_at: now.toISOString() }).eq("id", p.id).eq("brokerage_id", row.brokerage_id)
        if (pErr) out.errors.push(`${p.id}: retry not scheduled (${pErr.message})`)
      }
    }
    return out
  } catch (e) {
    out.errors.push(e instanceof Error ? e.message : String(e))
    return out
  }
}

/** One unknown channel of a "post to every platform" row: find its account from the ledger key, ask, then settle the row. */
async function reconcileFanOutChannel(svc: Svc, row: Record<string, any>, post: Record<string, any>, probe: NonNullable<ReconcileDeps["probe"]>, now: Date, errors: string[]): Promise<ReconcileOutcome> {
  const { data: accts, error } = await svc.from("social_media_accounts").select("id, platform, account_id").eq("brokerage_id", row.brokerage_id).eq("user_id", post.user_id ?? "")
  if (error) { errors.push(`${row.id}: channel accounts unreadable (${error.message})`); return "skipped" }
  const a = ((accts ?? []) as Array<{ id: string; platform: string; account_id: string }>).find((x) => String(row.idempotency_key ?? "").endsWith(`:${post.id}:${x.platform}:${x.account_id}`))
  if (!a) return "held" // the connection is gone: a person answers (settleHeldPublishByPerson)
  const r = await reconcileLedgerRow(svc, { ...row, channel: a.platform }, { ...post, social_account_id: a.id }, probe, now, errors, true)
  if (r.outcome === "found" || r.outcome === "released") await settleFanOutRow(svc, post, row.brokerage_id, now, errors)
  return r.outcome
}

/** The channels a "post to every platform" row was first sent to (post_brief.fan_out, written by the publish cron). */
export type FanChannel = { platform: string; id: string; ref: string }
export const fanChannelsOf = (brief: unknown): FanChannel[] => {
  const list = (brief as { fan_out?: unknown } | null)?.fan_out
  return Array.isArray(list) ? (list as FanChannel[]) : []
}
export const goneNote = (platforms: string[]): string => platforms.map((p) => `Not posted: ${p} was disconnected before it was reached.`).join(" ")

/**
 * The fan-out row, judged on EVERY channel it goes to — the author's active accounts (what the cron sends to) plus any with a
 * ledger row. A channel with no ledger or log row was never reached: the row stays 'scheduled' and names it. 'published' only
 * when every channel is confirmed.
 */
async function settleFanOutRow(svc: Svc, post: Record<string, any>, brokerageId: string, now: Date, errors: string[]): Promise<void> {
  const { data: accts, error: aErr } = await svc.from("social_media_accounts").select("id, platform, account_id, user_id").eq("brokerage_id", brokerageId).eq("user_id", post.user_id ?? "").eq("is_active", true)
  const { data: rows, error } = await svc.from("agent_action_ledger").select("status, outcome, idempotency_key").eq("brokerage_id", brokerageId).eq("action", SOCIAL_PUBLISH_ACTION).eq("subject_id", post.id)
  const { data: log, error: logErr } = await svc.from("social_publish_log").select("platform, account_id, publish_status").eq("social_post_id", post.id)
  if (aErr || error || logErr) { errors.push(`${post.id}: channels unreadable (${(aErr ?? error ?? logErr)!.message})`); return }
  type Row = { status: string; outcome: string | null; idempotency_key: string }
  const ledger = (rows ?? []) as Row[]
  const logs = (log ?? []) as Array<{ platform: string; account_id: string | null; publish_status: string }>
  const channels = new Map<string, { platform: string; gone?: string; account?: { id: string; platform: string; account_id: string; user_id: string | null } }>()
  for (const a of (accts ?? []) as Array<{ id: string; platform: string; account_id: string; user_id: string | null }>) channels.set(`:${post.id}:${a.platform}:${a.account_id}`, { platform: a.platform, account: a })
  // A channel recorded at first send and since disconnected is still judged.
  for (const f of fanChannelsOf(post.post_brief)) { const key = `:${post.id}:${f.platform}:${f.ref}`; if (!channels.has(key)) channels.set(key, { platform: f.platform, gone: f.id }) }
  for (const r of ledger) {
    const [platform, account] = String(r.idempotency_key ?? "").split(":").slice(-2)
    if (account) { const key = `:${post.id}:${platform}:${account}`; if (!channels.has(key)) channels.set(key, { platform }) }
  }
  const sent: string[] = [], checking: string[] = [], later: string[] = [], missed: string[] = [], gone: string[] = []
  for (const [key, c] of channels) {
    const mine = ledger.filter((r) => String(r.idempotency_key ?? "").endsWith(key))
    const logged = logs.filter((l) => (l.account_id && c.account ? l.account_id === c.account.id : l.platform === c.platform))
    if (mine.some((r) => r.status === "executed") || logged.some((l) => l.publish_status === "published")) sent.push(c.platform)
    else if (mine.some(outcomeNotKnown)) checking.push(c.platform)
    else if (c.gone) {
      // Its row still there → it can be reconnected, so the post waits for it; deleted → it cannot.
      const { data: still, error: sErr } = await svc.from("social_media_accounts").select("id").eq("id", c.gone).eq("brokerage_id", brokerageId).maybeSingle()
      if (sErr) { errors.push(`${post.id}: channel unreadable (${sErr.message})`); return }
      gone.push(c.platform)
      ;(still ? later : missed).push(c.platform)
    }
    else if (mine.some((r) => r.outcome === "reconciled_absent" || r.outcome === "attested_absent_by_person")) later.push(c.platform)
    else if (logged.some((l) => l.publish_status === "failed") || (c.account && !connectionIdentityVerdict(c.account).ok)) missed.push(c.platform)
    else later.push(c.platform)
  }
  const status = checking.length ? "publishing" : later.length ? "scheduled" : missed.length || !sent.length ? "failed" : "published"
  const note = [sent.length ? `Posted to ${sent.join(", ")}.` : "", checking.length ? `Outcome unknown, checking: ${checking.join(", ")}.` : "", later.some((p) => !gone.includes(p)) ? `Still to send: ${later.filter((p) => !gone.includes(p)).join(", ")}.` : "", goneNote(gone), missed.some((p) => !gone.includes(p)) ? `Not posted: ${missed.filter((p) => !gone.includes(p)).join(", ")}.` : ""].filter(Boolean).join(" ")
  const stamp = now.toISOString()
  const { error: pErr } = await svc.from("social_posts").update({ status, ...(sent.length ? { published_at: stamp } : {}), error_message: status === "published" ? null : note, updated_at: stamp }).eq("id", post.id).eq("brokerage_id", brokerageId)
  if (pErr) errors.push(`${post.id}: channel results not saved (${pErr.message})`)
}

/**
 * THE RETRY DOOR'S CHECK (round 2, item 2): a person asks to send a post again. If its last publish outcome is not known, the
 * provider is asked FIRST. `resend: false` → the post is NOT re-sent (already live — its id recorded — or held for a person).
 */
export async function reconcileBeforeResend(svc: Svc, brokerageId: string, postId: string, deps: ReconcileDeps = {}): Promise<{ resend: true } | { resend: false; why: string; providerRef?: string }> {
  const now = deps.now ?? new Date()
  const { data: rows, error } = await svc.from("agent_action_ledger").select("id, brokerage_id, status, outcome, subject_id, idempotency_key, provider_ref, created_at, updated_at")
    .eq("brokerage_id", brokerageId).eq("action", SOCIAL_PUBLISH_ACTION).eq("subject_id", postId).order("created_at", { ascending: false }).limit(5)
  if (error) {
    if (["42P01", "PGRST205"].includes(error.code ?? "")) return { resend: true }
    return { resend: false, why: "The post's earlier attempts could not be checked — it was not re-sent. Try again shortly." }
  }
  const list = (rows ?? []) as Array<Record<string, any>>
  const done = list.find((r) => r.status === "executed")
  // WAVE 160 (lane PUB): a PARTLY published "all" post may be retried — each channel has its own ledger key, so the ones that
  // posted (or are unknown) replay and only the failed ones are sent.
  if (done) {
    const { data: p, error: pErr } = await svc.from("social_posts").select("platform").eq("id", postId).eq("brokerage_id", brokerageId).maybeSingle()
    if (!pErr && (p as { platform?: string } | null)?.platform === "all") return { resend: true }
  }
  if (done) return { resend: false, why: `This post already went out${done.provider_ref ? ` (provider id ${done.provider_ref})` : ""} — it was not sent again.`, providerRef: done.provider_ref ?? undefined }
  const open = list.find(outcomeNotKnown)
  if (!open) return { resend: true }
  const { data: post, error: postErr } = await svc.from("social_posts").select("*").eq("id", postId).eq("brokerage_id", brokerageId).maybeSingle()
  if (postErr || !post) return { resend: false, why: "The post could not be read — it was not re-sent." }
  const errors: string[] = []
  const r = await reconcileLedgerRow(svc, open, post as Record<string, any>, deps.probe ?? liveProbe, now, errors)
  if (r.outcome === "found") return { resend: false, why: `This post is already live on the destination (provider id ${r.providerRef}) — it was recorded as published and not sent again.`, providerRef: r.providerRef }
  if (r.outcome === "released") return { resend: true }
  return { resend: false, why: r.why ?? "Outcome unknown — check the destination. It was not re-sent." }
}

// ─── the writers (session-gated by app/actions/coordinated-posting.ts) ──────────────────────────────────────────────────

async function sameTenantIds(svc: Svc, table: string, brokerageId: string, ids: string[] | undefined): Promise<string | null> {
  if (!ids?.length) return null
  const { data, error } = await svc.from(table).select("id").eq("brokerage_id", brokerageId).in("id", ids)
  if (error) return `could not be checked (${error.message})`
  const found = new Set(((data ?? []) as Array<{ id: string }>).map((r) => r.id))
  return ids.every((id) => found.has(id)) ? null : "is not in this workspace"
}

/** The workspace / office levels (and any team) — workspace administrators only. */
export async function writeCoordinatedPostingSwitch(svc: Svc, actor: CoordinatedActor, input: { enabled?: boolean; tenantWide?: boolean; officeIds?: string[]; teamIds?: string[]; offOfficeIds?: string[]; offTeamIds?: string[] }): Promise<{ ok: true; setting: CoordinatedPostingSetting } | { ok: false; error: string }> {
  const v = await coordinatedViewer(svc, actor)
  if (!v.ok) return { ok: false, error: `${v.error} Nothing was changed.` }
  if (!v.isAdmin) return { ok: false, error: "Only a workspace administrator can change coordinated posting for the workspace or an office." }
  const badOffice = (await sameTenantIds(svc, "locations", actor.brokerageId, input.officeIds)) ?? (await sameTenantIds(svc, "locations", actor.brokerageId, input.offOfficeIds))
  const badTeam = (await sameTenantIds(svc, "teams", actor.brokerageId, input.teamIds)) ?? (await sameTenantIds(svc, "teams", actor.brokerageId, input.offTeamIds))
  if (badOffice) return { ok: false, error: `An office you chose ${badOffice} — nothing was changed.` }
  if (badTeam) return { ok: false, error: `A team you chose ${badTeam} — nothing was changed.` }
  const r = await mergeBrokerageSettings(svc, actor.brokerageId, (cur) => {
    const s = parseCoordinatedPostingSetting(cur[COORDINATED_POSTING_POLICY_KEY])
    return { [COORDINATED_POSTING_POLICY_KEY]: {
      ...s,
      ...(input.enabled !== undefined ? { enabled: input.enabled === true } : {}),
      ...(input.tenantWide !== undefined ? { tenant_wide: input.tenantWide === true } : {}),
      ...(input.officeIds ? { office_ids: [...new Set(input.officeIds)] } : {}),
      ...(input.teamIds ? { team_ids: [...new Set(input.teamIds)] } : {}),
      ...(input.offOfficeIds ? { off_office_ids: [...new Set(input.offOfficeIds)] } : {}),
      ...(input.offTeamIds ? { off_team_ids: [...new Set(input.offTeamIds)] } : {}),
    } }
  }, { policy: { type: "user", userId: actor.userId, reason: "coordinated posting switch changed" } })
  if (!r.ok) return { ok: false, error: r.error }
  return { ok: true, setting: parseCoordinatedPostingSetting(r.settings[COORDINATED_POSTING_POLICY_KEY]) }
}

/** ONE team's level — its lead (teams.team_lead_id) or a workspace administrator. Never widens what the workspace turned off. */
export async function writeTeamCoordinatedPosting(svc: Svc, actor: CoordinatedActor, input: { teamId: string; on: boolean }): Promise<{ ok: true; setting: CoordinatedPostingSetting } | { ok: false; error: string }> {
  const v = await coordinatedViewer(svc, actor)
  if (!v.ok) return { ok: false, error: `${v.error} Nothing was changed.` }
  const { data: team, error } = await svc.from("teams").select("id, brokerage_id, team_lead_id, deleted_at").eq("id", input.teamId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That team could not be checked right now — nothing was changed." }
  if (!team || (team as { deleted_at?: string | null }).deleted_at) return { ok: false, error: "That team is not in your workspace." }
  if (!v.isAdmin && (team as { team_lead_id?: string | null }).team_lead_id !== actor.userId) return { ok: false, error: "Only this team's lead or a workspace administrator can change coordinated posting for this team." }
  const set = await readCoordinatedPostingSetting(svc, actor.brokerageId)
  if (!set.ok) return { ok: false, error: "Coordinated posting could not be read right now — nothing was changed." }
  if (input.on && !set.setting.enabled) return { ok: false, error: "The workspace has coordinated posting turned off — a team cannot turn on what the workspace turned off. Ask an administrator." }
  const r = await mergeBrokerageSettings(svc, actor.brokerageId, (cur) => {
    const s = parseCoordinatedPostingSetting(cur[COORDINATED_POSTING_POLICY_KEY])
    const on = new Set(s.team_ids), off = new Set(s.off_team_ids)
    if (input.on) { on.add(input.teamId); off.delete(input.teamId) } else { on.delete(input.teamId); off.add(input.teamId) }
    return { [COORDINATED_POSTING_POLICY_KEY]: { ...s, team_ids: [...on], off_team_ids: [...off] } }
  }, { policy: { type: "user", userId: actor.userId, reason: `coordinated posting ${input.on ? "on" : "off"} for team ${input.teamId}` } })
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
      const viewer = await coordinatedViewer(svc, actor)
      if (!viewer.ok || !viewer.isAdmin) return { ok: false, error: "Only a workspace administrator can mark a Page they connected as brokerage-controlled." }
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

// ─── a person settles a held publish (round 3) ──────────────────────────────────────────────────────────────────────────

/** PURE. What a person may paste as "it is live": a post URL or a provider post id. Anything else is refused. */
function parseAttestedPostReference(raw: string | null | undefined): string | null {
  const t = String(raw ?? "").trim()
  if (!t || t.length > 500 || /\s/.test(t)) return null
  if (/^https:\/\/[^\s/]+\/\S*$/i.test(t)) return t
  return /^[A-Za-z0-9_:.\-]{3,200}$/.test(t) ? t : null
}

/** The held posts this person may settle: their own (or the account they connected), or every one in the tenant for an admin. */
export async function listHeldPublishesFor(svc: Svc, actor: CoordinatedActor): Promise<{ ok: true; posts: Array<{ id: string; platform: string; excerpt: string; why: string | null; attemptedAt: string }> } | { ok: false; error: string }> {
  const v = await coordinatedViewer(svc, actor)
  if (!v.ok) return { ok: false, error: v.error }
  const { data: rows, error } = await svc.from("agent_action_ledger").select("id, status, outcome, subject_id, created_at")
    .eq("brokerage_id", actor.brokerageId).eq("action", SOCIAL_PUBLISH_ACTION).or("status.eq.unknown,outcome.eq.reconcile_no_evidence").order("created_at", { ascending: false }).limit(50)
  if (error) return { ok: false, error: "Posts waiting on a check could not be read right now." }
  const open = ((rows ?? []) as Array<Record<string, any>>).filter(outcomeNotKnown)
  if (open.length === 0) return { ok: true, posts: [] }
  const { data: posts, error: pErr } = await svc.from("social_posts").select("id, brokerage_id, user_id, platform, content, error_message, social_account_id, status").eq("brokerage_id", actor.brokerageId).in("id", open.map((r) => r.subject_id))
  if (pErr) return { ok: false, error: "Posts waiting on a check could not be read right now." }
  const out = []
  for (const p of (posts ?? []) as Array<Record<string, any>>) {
    if (p.status === "published" || p.status === "cancelled") continue
    if (!v.isAdmin && !(await mayAttest(svc, actor, p))) continue
    out.push({ id: p.id, platform: p.platform, excerpt: String(p.content ?? "").slice(0, 90), why: p.error_message ?? null, attemptedAt: String(open.find((r) => r.subject_id === p.id)?.created_at ?? "") })
  }
  return { ok: true, posts: out }
}

async function mayAttest(svc: Svc, actor: CoordinatedActor, post: Record<string, any>): Promise<boolean> {
  if (post.user_id === actor.userId) return true
  if (!post.social_account_id) return false
  const { data, error } = await svc.from("social_media_accounts").select("id, user_id").eq("id", post.social_account_id).eq("brokerage_id", actor.brokerageId).maybeSingle()
  return !error && (data as { user_id?: string | null } | null)?.user_id === actor.userId
}

/**
 * THE PERSON'S ANSWER for a post held as "outcome unknown — check the destination" (the provider cannot be asked). Only the
 * post's owner, the person who connected its account, or a workspace administrator; only inside the session's tenant.
 *   · finding 'live'   → the ledger row is settled executed with the pasted reference as provider_ref, the post is marked
 *                        published with it, ONE publish receipt is written — all labelled ATTESTED BY A PERSON (who, when), never
 *                        provider-confirmed; nothing is re-sent.
 *   · finding 'absent' → the ledger row is released ('failed', attested_absent_by_person) and the post goes back to 'scheduled'
 *                        → the cron re-claims the SAME idempotency key once (the ledger's guarded re-claim) and posts once.
 * Every write is guarded on the status it read and COUNTED, so a second answer (a replay) changes nothing.
 */
export async function settleHeldPublishByPerson(svc: Svc, actor: CoordinatedActor, input: { postId: string; finding: "live" | "absent"; reference?: string | null }, now: Date = new Date()): Promise<{ ok: true; outcome: "recorded_live" | "retry_once"; reference?: string } | { ok: false; error: string }> {
  if (input.finding !== "live" && input.finding !== "absent") return { ok: false, error: "Say whether the post is live or not there." }
  const ref = input.finding === "live" ? parseAttestedPostReference(input.reference) : null
  if (input.finding === "live" && !ref) return { ok: false, error: "Paste the post's link (https://…) or its id from the platform." }
  const { data: post, error: pErr } = await svc.from("social_posts").select("id, brokerage_id, user_id, platform, social_account_id, marketing_campaign_id, status").eq("id", input.postId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (pErr) return { ok: false, error: "That post could not be read right now — nothing was changed." }
  const p = post as Record<string, any> | null
  if (!p) return { ok: false, error: "That post is not in your workspace." }
  const v = await coordinatedViewer(svc, actor)
  if (!v.ok) return { ok: false, error: `${v.error} Nothing was changed.` }
  if (!v.isAdmin && !(await mayAttest(svc, actor, p))) return { ok: false, error: "Only the post's owner, the person who connected its account, or an administrator can settle it." }
  const { data: rows, error: lErr } = await svc.from("agent_action_ledger").select("id, brokerage_id, status, outcome, detail, idempotency_key, created_at")
    .eq("brokerage_id", actor.brokerageId).eq("action", SOCIAL_PUBLISH_ACTION).eq("subject_id", p.id).order("created_at", { ascending: false }).limit(5)
  if (lErr) return { ok: false, error: "This post's attempts could not be read right now — nothing was changed." }
  const open = ((rows ?? []) as Array<Record<string, any>>).find(outcomeNotKnown)
  if (!open) return { ok: false, error: "This post is not waiting on a check — nothing was changed." }
  const stamp = now.toISOString()
  const attestation = { kind: "person_attested", by_user_id: actor.userId, at: stamp, finding: input.finding, reference: ref, provider_confirmed: false }
  // The ledger row is settled by THE ONE SETTLER of unknown rows (lib/outcomes/reconciliation-ledger.ts), with the attestation.
  const { settleUnknownActionFromEvidence } = await import("@/lib/outcomes/reconciliation-ledger")
  const detail = { ...((open.detail as Record<string, unknown> | null) ?? {}), attestation }
  if (input.finding === "live") {
    const st = await settleUnknownActionFromEvidence(svc, { brokerageId: actor.brokerageId, ledgerId: String(open.id), fromStatus: String(open.status), outcome: "attested_live_by_person", providerRef: ref, error: null, detail, now })
    if (!st.ok) return { ok: false, error: "The answer could not be recorded — nothing was changed." }
    if (!st.settled) return { ok: false, error: "This post was settled a moment ago — nothing was changed." }
    if (p.platform === "all") {
      const channel = String(open.idempotency_key ?? "").split(":").slice(-2)[0]
      const { error: oneErr } = await svc.from("social_publish_log").insert({ social_post_id: p.id, brokerage_id: actor.brokerageId, platform: channel, publish_status: "published", external_post_id: ref, published_at: stamp, provider_response: { attested_by_person: true, attested_by: actor.userId, ledger_id: open.id }, created_at: stamp })
      if (oneErr) console.error(`[coordinated-posting] attested post ${p.id}: receipt not recorded (${oneErr.message})`)
      const errs: string[] = []
      await settleFanOutRow(svc, p, actor.brokerageId, now, errs)
      if (errs.length) console.error(`[coordinated-posting] ${errs.join("; ")}`)
      return { ok: true, outcome: "recorded_live", reference: ref as string }
    }
    const { error: postErr } = await svc.from("social_posts").update({ status: "published", published_at: stamp, external_post_id: ref, error_message: `Recorded as live by a person (attested, not confirmed by the provider): ${ref}`, updated_at: stamp }).eq("id", p.id).eq("brokerage_id", actor.brokerageId)
    if (postErr) console.error(`[coordinated-posting] attested post ${p.id}: published state not saved (${postErr.message})`)
    const { error: logErr } = await svc.from("social_publish_log").insert({ social_post_id: p.id, brokerage_id: actor.brokerageId, platform: p.platform, account_id: p.social_account_id, campaign_id: p.marketing_campaign_id ?? null, publish_status: "published", external_post_id: ref, published_at: stamp, provider_response: { attested_by_person: true, attested_by: actor.userId, ledger_id: open.id }, created_at: stamp })
    if (logErr) console.error(`[coordinated-posting] attested post ${p.id}: receipt not recorded (${logErr.message})`)
    return { ok: true, outcome: "recorded_live", reference: ref as string }
  }
  const st = await settleUnknownActionFromEvidence(svc, { brokerageId: actor.brokerageId, ledgerId: String(open.id), fromStatus: String(open.status), outcome: "attested_absent_by_person", error: "a person checked the destination and found no post — released for one retry under the same key", detail, now })
  if (!st.ok) return { ok: false, error: "The answer could not be recorded — nothing was changed." }
  if (!st.settled) return { ok: false, error: "This post was settled a moment ago — nothing was changed." }
  const { error: postErr } = await svc.from("social_posts").update({ status: "scheduled", scheduled_for: stamp, error_message: "A person checked the destination and found no post — it will be sent once more.", updated_at: stamp }).eq("id", p.id).eq("brokerage_id", actor.brokerageId)
  if (postErr) return { ok: false, error: "The retry could not be scheduled — the post stays held." }
  return { ok: true, outcome: "retry_once" }
}

// ─── SUPERVISOR HOLDS ON A SEAT'S SOCIAL ACCOUNT (wave 160 lane LV-COMMS) ──────────────────────────────────────────────
// A supervisor's revoke outlives a reconnect: the hold is kept on brokerage_settings, keyed by person and platform, and every
// egress (publish cron, coordinated posting, DM replies) asks it. A read that fails sends nothing.
export const SOCIAL_SUPERVISION_KEY = "social_supervision" as const
export interface SocialHold { closed_at?: string | null; revoked_by: string; revoked_at: string; approved_by?: string | null; approved_at?: string | null }
export const socialHoldKey = (userId: string, platform: string | null | undefined): string => `${userId}:${String(platform).toLowerCase()}`
export const isSocialHeld = (h: SocialHold | null | undefined): boolean => !!h && !h.approved_at
export const HELD_WHY = "A supervisor revoked this account. It stays off until a supervisor approves it again. Nothing was posted."

export async function readSocialHolds(svc: Svc, brokerageId: string): Promise<{ ok: true; holds: Record<string, SocialHold> } | { ok: false; error: string }> {
  const { data, error } = await svc.from("brokerage_settings").select("settings").eq("brokerage_id", brokerageId).maybeSingle()
  if (error) return { ok: false, error: error.message }
  const holds = (data?.settings as Record<string, unknown> | null)?.[SOCIAL_SUPERVISION_KEY]
  return { ok: true, holds: isObj(holds) ? (holds as unknown as Record<string, SocialHold>) : {} }
}

/** Why this account may not send, or null. */
export async function socialHoldRefusal(svc: Svc, brokerageId: string, account: { user_id?: string | null; platform?: string | null } | null | undefined): Promise<string | null> {
  if (!account?.user_id) return null
  const held = await readSocialHolds(svc, brokerageId)
  if (!held.ok) return "Whether this account is still approved could not be checked — not sent."
  return isSocialHeld(held.holds[socialHoldKey(account.user_id, String(account.platform))]) ? "A supervisor revoked this account. It stays off until a supervisor approves it again." : null
}

// ─── A HELD POST IS BOUNDED (LV-COMMS r5; autonomy loop rules 5, 6, 8) ──────────────────────────────────────────────────
/** One publish tick is 15 minutes: 96 re-schedules is one day, then the post is parked for a person. */
export const HELD_POST_MAX_HOLDS = 96
const PARKED = "Held — parked"
/** A re-scheduled hold leaves the head of the due queue for one publish tick, so it starves nothing behind it. */
const HELD_POST_DEFER_MINUTES = 15
/** THE ONE hold-and-defer. "account": a supervisor's hold — parked at once (only a lift frees it). "check": a check that may pass
 *  later — moved HELD_POST_DEFER_MINUTES later, up to HELD_POST_MAX_HOLDS times, then parked. Parked = draft, with the reason; the author and the supervisors are told once. */
export async function holdScheduledPost(svc: any, post: { id: string; brokerage_id: string; user_id?: string | null; error_count?: number | null }, why: string, kind: "account" | "check"): Promise<{ parked: boolean; error?: string }> {
  const n = (post.error_count ?? 0) + 1
  const parked = kind === "account" || n >= HELD_POST_MAX_HOLDS
  const at = new Date().toISOString()
  const { data, error } = await svc.from("social_posts")
    .update(parked ? { status: "draft", error_message: `${PARKED} (${kind}): ${why}`, error_count: n, updated_at: at } : { status: "scheduled", scheduled_for: new Date(Date.parse(at) + HELD_POST_DEFER_MINUTES * 60_000).toISOString(), error_message: why, error_count: n, updated_at: at })
    .eq("id", post.id).eq("brokerage_id", post.brokerage_id).in("status", ["scheduled", "publishing"]).select("id")
  if (error) return { parked: false, error: error.message }
  if (!parked || !data?.length) return { parked: false }
  const [{ withActionLedger }, { TELEPHONE_SUPERVISOR_USER_TYPES }] = await Promise.all([import("@/lib/kernel/action-ledger"), import("@/lib/auth/authorize-for-user")])
  return withActionLedger({ brokerageId: post.brokerage_id, action: "social.post.hold_park", actor: { type: "system" }, subject: { type: "social_post", id: post.id }, riskClass: "LOW_RISK_WRITE", detail: { kind, tries: n } }, async () => {
    const sup = await svc.from("users").select("id").eq("brokerage_id", post.brokerage_id).in("user_type", [...TELEPHONE_SUPERVISOR_USER_TYPES]).limit(5)
    const to = [...new Set([post.user_id, ...((sup.data ?? []) as Array<{ id: string }>).map((u) => u.id)].filter(Boolean))] as string[]
    for (const user_id of to) {
      const { error: nErr } = await svc.from("notifications").insert({ user_id, brokerage_id: post.brokerage_id, type: "social_post_held", title: "A scheduled post is held", body: `It was not posted and will not be retried: ${why}`, entity_type: "social_post", entity_id: post.id, priority: "medium", is_read: false, created_at: at })
      if (nErr) return { parked: true, error: nErr.message }
    }
    return { parked: true, ...(sup.error ? { error: sup.error.message } : {}) }
  }, { settle: (r: { error?: string }) => ({ status: r.error ? "failed" : "executed", outcome: r.error ? "notice_failed" : "parked", error: r.error ?? null }), replay: (claim) => (claim.kind === "refused" ? { parked: true, error: `the hold was not ledgered and nobody was told (${claim.error})` } : { parked: true }) }, { client: svc })
}
/** Content due longer ago than this is never put back on its old approval. */
const HELD_REQUEUE_STALE_HOURS = 24
/** A lifted hold releases the posts it parked, ONCE (the parked marker is cleared), ledgered. A fresh one goes back in the queue;
 *  one that was due more than a day ago, or any while AI actions wait for approval (the autonomy setting or a halt), returns to a
 *  draft that must be approved again — nothing stale publishes late. Only onto a connected account. */
export async function requeueHeldPosts(svc: any, brokerageId: string, seat: { userId: string; platform: string }, opts: { now?: Date } = {}): Promise<{ requeued: number; reapprove?: number; error?: string }> {
  const acct = await svc.from("social_media_accounts").select("id, platform").eq("brokerage_id", brokerageId).eq("user_id", seat.userId).eq("is_active", true)
  if (acct.error) return { requeued: 0, error: acct.error.message }
  const ids = ((acct.data ?? []) as Array<{ id: string; platform: string }>).filter((a) => String(a.platform).toLowerCase() === seat.platform.toLowerCase()).map((a) => a.id)
  if (!ids.length) return { requeued: 0 }
  const parked = await svc.from("social_posts").select("id, scheduled_for, error_count").eq("brokerage_id", brokerageId).eq("status", "draft").in("social_account_id", ids).like("error_message", `${PARKED} (account)%`)
  if (parked.error) return { requeued: 0, error: parked.error.message }
  const rows = (parked.data ?? []) as Array<{ id: string; scheduled_for: string | null; error_count?: number | null }>
  if (!rows.length) return { requeued: 0 }
  const [{ resolveManagerAutonomy }, { withActionLedger }] = await Promise.all([import("@/lib/managers/autonomy-gate"), import("@/lib/kernel/action-ledger")])
  const waits = (await resolveManagerAutonomy(brokerageId, "campaign_orchestrator", svc)) === "approval_required"
  const now = opts.now ?? new Date()
  // No readable due date counts as old. Each earlier deferral moved the date on, so it is counted back.
  const due = (r: { scheduled_for: string | null; error_count?: number | null }) => Date.parse(String(r.scheduled_for ?? "")) - Math.max(0, (r.error_count ?? 0) - 1) * HELD_POST_DEFER_MINUTES * 60_000
  const fresh = rows.filter((r) => !waits && now.getTime() - due(r) <= HELD_REQUEUE_STALE_HOURS * 3_600_000).map((r) => r.id)
  const again = rows.map((r) => r.id).filter((id) => !fresh.includes(id))
  const why = waits ? "AI actions wait for approval in this brokerage" : "it was due more than a day ago"
  return withActionLedger({ brokerageId, action: "social.post.hold_requeue", actor: { type: "system" }, subject: { type: "users", id: seat.userId }, riskClass: "LOW_RISK_WRITE", detail: { platform: seat.platform, requeued: fresh.length, reapprove: again.length } }, async (): Promise<{ requeued: number; reapprove?: number; error?: string }> => {
    const out = { requeued: 0, reapprove: 0 }
    const move = async (postIds: string[], values: Record<string, unknown>) => {
      const { data, error } = await svc.from("social_posts").update({ error_count: 0, updated_at: now.toISOString(), ...values })
        .eq("brokerage_id", brokerageId).eq("status", "draft").in("id", postIds).like("error_message", `${PARKED} (account)%`).select("id")
      return { data, error }
    }
    if (fresh.length) {
      const r = await move(fresh, { status: "scheduled", error_message: null })
      if (r.error) return { ...out, error: r.error.message }
      out.requeued = r.data?.length ?? 0
    }
    if (again.length) {
      const r = await move(again, { approval_status: "pending", error_message: `Held content needs a new approval before it posts: ${why}.` })
      if (r.error) return { ...out, error: r.error.message }
      out.reapprove = r.data?.length ?? 0
    }
    return out
  }, { settle: (r) => ({ status: r.error ? "failed" : "executed", outcome: r.error ? "requeue_refused" : "released", error: r.error ?? null }), replay: (claim) => (claim.kind === "refused" ? { requeued: 0, error: `the held posts were not released: the ledger refused (${claim.error})` } : { requeued: 0 }) }, { client: svc })
}

// ─── WHOSE ACCOUNT MAY A POST LEAVE ON ──────────────────────────────────────────────────────────────────────────────────
/** WHOSE ACCOUNT MAY CARRY A POST (G4; OI-W160-1: launch authority follows whose account is used) — the ONE answer, never one a
 *  supervisor holds.
 *   · a brokerage asset (scope brokerage, or a row naming no person): the author or the approver is brokerage-level, or the page
 *     is opted in to coordinated posting (the brokerage's standing approval);
 *   · a team lead's account used by someone else: that lead approved the post;
 *   · anyone else's personal account: refused, unless the brokerage opted that page in;
 *   · a post with no author goes nowhere (the approved-video YouTube publish, named on the video, is the one automated door). */
export async function postingAccountVerdict(svc: Svc, i: { brokerageId: string; account: { id?: string | null; user_id?: string | null; platform?: string | null; account_id?: string | null; scope?: string | null; agent_id?: string | null }; posterUserId: string | null; approverUserId?: string | null; postId?: string | null }): Promise<{ ok: true } | { ok: false; why: string }> {
  const a = i.account
  const held = await readSocialHolds(svc, i.brokerageId)
  if (!held.ok) return { ok: false, why: "Held: whether this account is still approved could not be checked — not posted." }
  if (a.user_id) {
    if (isSocialHeld(held.holds[socialHoldKey(a.user_id, a.platform)])) return { ok: false, why: HELD_WHY }
  }
  if (i.postId && String(a.platform).toLowerCase() === "youtube") {
    const { data, error } = await svc.from("ai_video_projects").select("id").eq("brokerage_id", i.brokerageId).eq("video_metadata->youtube->>queued_social_post_id", i.postId).limit(1)
    if (error) return { ok: false, why: "Held: the video this post carries could not be checked — not posted." }
    if (data?.length) return { ok: true }
  }
  if (!i.posterUserId) return { ok: false, why: "This post names no author, so whose authority it posts under is unknown — nothing was posted." }
  // Whose asset: a row naming no person is the brokerage's when it names no agent either; else it is that agent's.
  let holder = a.user_id ?? null
  if (!holder && a.agent_id) {
    const { data, error } = await svc.from("agents").select("user_id").eq("id", a.agent_id).eq("brokerage_id", i.brokerageId).maybeSingle()
    if (error) return { ok: false, why: "Held: whose account this is could not be checked — not posted." }
    holder = (data as { user_id?: string } | null)?.user_id ?? null
    if (!holder) return { ok: false, why: "Held: whose account this is could not be checked — not posted." }
  }
  const brokerageAsset = a.scope === "brokerage" || !holder
  if (!brokerageAsset && holder === i.posterUserId) return { ok: true }
  if (brokerageAsset) {
    const lead = await brokerageLevelSeat(svc, i.brokerageId, [i.posterUserId, i.approverUserId ?? null])
    if (lead === null) return { ok: false, why: "Held: who approved this post could not be checked — not posted." }
    if (lead) return { ok: true }
  } else if (i.approverUserId === holder) {
    const { data, error } = await svc.from("teams").select("id").eq("brokerage_id", i.brokerageId).eq("team_lead_id", holder).limit(1)
    if (error) return { ok: false, why: "Held: whose team page this is could not be checked — not posted." }
    if (data?.length) return { ok: true }
  }
  const set = await readCoordinatedPostingSetting(svc, i.brokerageId)
  if (!set.ok) return { ok: false, why: "Held: whether this page is open to other authors could not be checked — not posted." }
  const grant = a.id ? set.setting.destinations[a.id] : undefined
  if (set.setting.enabled && grant?.authority === "brokerage_controlled" && grant.account_ref === `${a.platform}:${a.account_id}`) return { ok: true }
  return { ok: false, why: brokerageAsset
    ? "This is the brokerage's account: a broker or brokerage admin must approve the post before it goes out — nothing was posted."
    : "This account belongs to someone other than the post's author — their team lead's approval (for a team page) or a brokerage page opt-in is needed; nothing was posted." }
}

/** Is any of these people brokerage-level (a tenant admin seat above team lead, or the owner of record)? Null = unreadable. */
async function brokerageLevelSeat(svc: Svc, brokerageId: string, userIds: Array<string | null>): Promise<boolean | null> {
  const ids = [...new Set(userIds.filter((u): u is string => !!u))]
  if (!ids.length) return false
  const [{ TENANT_ADMIN_USER_TYPES }, { ownerOfRecordFrom }] = await Promise.all([import("@/lib/auth/resolve-user-role"), import("@/lib/kernel/resolve-user-office")])
  const [users, brk] = await Promise.all([
    svc.from("users").select("id, user_type").eq("brokerage_id", brokerageId).in("id", ids),
    svc.from("brokerages").select("billing_metadata").eq("id", brokerageId).maybeSingle(),
  ])
  if (users.error || brk.error) return null
  const admins = new Set<string>([...TENANT_ADMIN_USER_TYPES].filter((t) => t !== "team_lead"))
  const owner = ownerOfRecordFrom((brk.data as { billing_metadata?: unknown } | null)?.billing_metadata)
  return ((users.data ?? []) as Array<{ id: string; user_type: string }>).some((u) => admins.has(u.user_type) || u.id === owner)
}
