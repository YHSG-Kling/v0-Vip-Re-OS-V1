"use server"

import { createClient } from "@/lib/supabase/server"
import { createServiceClient } from "@/lib/supabase/service"
import { revalidatePath } from "next/cache"
import { isValidUUID } from "@/lib/validations"
// Wave 97 (lane 97C): routed lane — books ai_tool_usage under the caller's tenant + user.
import { generateTextRouted } from "@/lib/ai/models"
import { createSocialPostDraft } from "@/lib/social/create-social-post-draft"
// resolveRecipientBrokerageId (the recipient-tenant rule for notifications) is
// no longer imported here: its only user, handleContentApproved, was deleted
// onto approveSocialPost, which now carries the import.

// =====================================================
// AUTH HELPER
// =====================================================
// All social-publishing actions are exposed as Next.js server actions, which
// makes them callable from any authenticated browser session. Previous version
// trusted caller-supplied userId/userRole params and fell back to literal
// "system" when missing — both wrong. Now we resolve identity from the
// session and ignore any caller-supplied identity values.

async function resolveCaller(): Promise<
  | { ok: true; userId: string; brokerageId: string; userType: string }
  | { ok: false }
> {
  const supabase = await createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { ok: false }
  const { data: userData } = await supabase
    .from("users")
    .select("brokerage_id, user_type")
    .eq("id", user.id)
    .maybeSingle()
  if (!userData?.brokerage_id) return { ok: false }
  return {
    ok: true,
    userId: user.id,
    brokerageId: userData.brokerage_id,
    userType: userData.user_type ?? "agent",
  }
}

// ─── SUPERVISION OF SEATS' SOCIAL ACCOUNTS (wave 160 lane LV-COMMS) ────────────────────────────────────────────────────
// The telephone module's supervisor rule (authorizeTelephoneSupervisor): a brokerage admin or the compliance officer.

/** The account a supervisor may act on: this tenant's, someone's. Null when the caller does not supervise it. */
async function supervisedSocialAccount(caller: { userId: string; brokerageId: string; userType: string }, accountId: string): Promise<{ userId: string; platform: string; refusal: string | null } | null> {
  const svc = createServiceClient()
  const { authorizeTelephoneSupervisor } = await import("@/lib/auth/authorize-for-user")
  const allowed = await authorizeTelephoneSupervisor(svc, { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType }, "write")
  if (!allowed.ok) return null
  const { data, error } = await svc.from("social_media_accounts").select("user_id, platform").eq("id", accountId).eq("brokerage_id", caller.brokerageId).maybeSingle()
  if (error) throw new Error(`The account could not be read (${error.message}) — nothing was changed`)
  if (!data?.user_id) return null
  // A revoke (and an approval) takes a seat ranking ABOVE the holder — the one rank rule — so every hold can be lifted.
  const { seatSupervisionRefusal } = await import("@/lib/auth/role-grants")
  const refusal = await seatSupervisionRefusal(svc, { brokerageId: caller.brokerageId, callerUserId: caller.userId, callerUserType: caller.userType, targetUserId: data.user_id as string })
  return { userId: data.user_id as string, platform: String(data.platform), refusal }
}

async function writeSocialHold(brokerageId: string, seat: { userId: string; platform: string }, patch: Record<string, unknown>): Promise<void> {
  const { SOCIAL_SUPERVISION_KEY, socialHoldKey } = await import("@/lib/social/coordinated-posting")
  const { mergeBrokerageSettings } = await import("@/lib/settings/brokerage-settings-merge")
  const key = socialHoldKey(seat.userId, seat.platform)
  // THE one settings writer: the holds map is computed from the FRESH value, so no concurrent key or hold is erased.
  const merged = await mergeBrokerageSettings(createServiceClient(), brokerageId, (current) => {
    const holds = (current[SOCIAL_SUPERVISION_KEY] ?? {}) as Record<string, Record<string, unknown>>
    return { [SOCIAL_SUPERVISION_KEY]: { ...holds, [key]: "revoked_at" in patch ? patch : { ...holds[key], ...patch } } }
  })
  if (!merged.ok) throw new Error(merged.error)
}

/** Seat- and team-owned social accounts of this tenant, for a supervisor. */
export async function getSeatSocialAccountsAction(input?: { brokerageId?: string }): Promise<{ ok: boolean; error?: string; accounts?: Array<{ accountId: string; platform: string; owner: string; held: boolean; active: boolean }> }> {
  const svc = createServiceClient()
  // `brokerageId` is honoured for PLATFORM STAFF only; everyone else reads the session's own tenant.
  let brokerageId: string
  if (input?.brokerageId) {
    const staff = await (await import("@/lib/auth/platform-guard")).requirePlatformStaff()
    if (!staff.ok) return { ok: false, error: "Only platform staff read another business's accounts." }
    brokerageId = String(input.brokerageId)
  } else {
    const caller = await resolveCaller()
    if (!caller.ok) return { ok: false, error: "Unauthorized" }
    const { authorizeTelephoneSupervisor } = await import("@/lib/auth/authorize-for-user")
    const allowed = await authorizeTelephoneSupervisor(svc, { userId: caller.userId, brokerageId: caller.brokerageId, userType: caller.userType }, "read")
    if (!allowed.ok) return { ok: false, error: allowed.error }
    brokerageId = caller.brokerageId
  }
  const { readSocialHolds, isSocialHeld, socialHoldKey } = await import("@/lib/social/coordinated-posting")
  const [accounts, users, teams, held] = await Promise.all([
    svc.from("social_media_accounts").select("id, user_id, platform, scope, is_active").eq("brokerage_id", brokerageId),
    svc.from("users").select("id, first_name, last_name, email").eq("brokerage_id", brokerageId),
    svc.from("teams").select("name, team_lead_id").eq("brokerage_id", brokerageId),
    readSocialHolds(svc as never, brokerageId),
  ])
  const failed = accounts.error?.message ?? users.error?.message ?? teams.error?.message ?? (held.ok ? null : held.error)
  if (failed || !held.ok) return { ok: false, error: `The accounts could not be read (${failed}).` }
  return {
    ok: true,
    accounts: ((accounts.data ?? []) as Array<Record<string, any>>).filter((a) => a.user_id && a.scope !== "brokerage").map((a) => {
      const team = ((teams.data ?? []) as Array<Record<string, any>>).find((t) => t.team_lead_id === a.user_id)
      const user = ((users.data ?? []) as Array<Record<string, any>>).find((u) => u.id === a.user_id)
      return {
        accountId: a.id as string, platform: String(a.platform), active: a.is_active !== false,
        held: isSocialHeld(held.holds[socialHoldKey(a.user_id, String(a.platform))]),
        owner: team ? `Team: ${team.name}` : `Agent: ${[user?.first_name, user?.last_name].filter(Boolean).join(" ") || user?.email || "unnamed seat"}`,
      }
    }),
  }
}

export async function approveSeatSocialAccountAction(input: { accountId: string }): Promise<{ ok: boolean; error?: string }> {
  { const machine = await (await import("@/lib/kernel/approval-authority")).machineDeciderRefusalForSession(); if (machine) return { ok: false, error: machine } } // a machine never approves (MN2 P2-3)
  const accountId = String(input?.accountId ?? "")
  // PLATFORM STAFF are the ledgered backstop: they lift any hold, so no hold is ever stuck (the owner of record's included).
  const { requirePlatformStaff } = await import("@/lib/auth/platform-guard")
  const staff = await requirePlatformStaff()
  let actorUserId: string, brokerageId: string, seat: { userId: string; platform: string }
  if (staff.ok) {
    const { data, error } = await createServiceClient().from("social_media_accounts").select("user_id, platform, brokerage_id").eq("id", accountId).maybeSingle()
    if (error || !data?.user_id) return { ok: false, error: error?.message ?? "There is no such account." }
    if (data.user_id === staff.userId) return { ok: false, error: "Nothing was changed: you cannot approve your own account." }
    actorUserId = staff.userId; brokerageId = data.brokerage_id as string; seat = { userId: data.user_id as string, platform: String(data.platform) }
  } else {
    const caller = await resolveCaller()
    if (!caller.ok) return { ok: false, error: "Unauthorized" }
    const sup = await supervisedSocialAccount(caller, accountId)
    if (!sup) return { ok: false, error: "Nothing was changed: only a brokerage supervisor approves another person's account." }
    if (sup.refusal) return { ok: false, error: sup.refusal }
    actorUserId = caller.userId; brokerageId = caller.brokerageId; seat = sup
  }
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  return ledgerSessionAction({ brokerageId, action: "social.account.approve", actor: { type: "user", userId: actorUserId }, subject: { type: "social_media_account", id: accountId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { platform_staff: staff.ok } }, async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      await writeSocialHold(brokerageId, seat, { approved_by: actorUserId, approved_at: new Date().toISOString() })
      // A lifted hold puts the posts it parked back in the queue, once (the approval-push sweep repeats it after a reconnect).
      const { requeueHeldPosts } = await import("@/lib/social/coordinated-posting")
      const back = await requeueHeldPosts(createServiceClient(), brokerageId, seat)
      return back.error ? { ok: true, error: `Approved. Held posts could not be re-queued yet: ${back.error}` } : { ok: true }
    } catch (e) { return { ok: false, error: (e as Error).message } }
  }).then((r) => ("ok" in r ? r : { ok: false as const, error: r.error ?? "Not run" }))
}

// =====================================================
// EVENT HANDLERS — none remain (see the two tombstones below)
// =====================================================

// REMOVED (w4s1) — handleScheduledPost and handlePostPublished.
//
// Survivor for BOTH: app/api/cron/publish-social-posts/route.ts (the publish loop).
// Neither removed function published anything; both were "use server" endpoints —
// reachable over HTTP by any signed-in browser session — that mutated the publish
// state machine out of band, and nothing in the tree ever dispatched them (searched
// for callers, for the event names, and through lib/orchestrator).
//
// ONE GROUND OF THAT SEARCH HAS SINCE CHANGED; THE CONCLUSION HAS NOT. This note used
// to add that "the internal EVENT_HANDLERS map that would have registered them is
// itself declared and never read". That is RETIRED: lib/orchestrator/internal.ts's
// map is now "CONSULTED BY orchestrateEvent()" — `dispatchRegistered` (~:185-208)
// invokes handlers through it for the event types the switch routes there. What still
// holds, and is decisive on its own: neither function was ever a key in that map, and
// `lib/events/types.ts:29-54` — the whole EVENT_TYPES vocabulary — has no member for a
// scheduled-post or post-published event, so there was never an event that could have
// reached them through the map even now.
//
// They were actively hazardous, not merely redundant:
//   · handleScheduledPost flipped a due post to status='publishing' and created a
//     "Verify social post published" task. The cron selects on status='scheduled',
//     so a post moved to 'publishing' by anything else NEVER MATCHES AGAIN — the
//     post is stranded mid-flight and silently never publishes. An endpoint that
//     can permanently strand another tenant-member's scheduled post.
//   · handlePostPublished stamped status='published', published_at and a
//     CALLER-SUPPLIED external_post_id. Any signed-in user could mark any of their
//     brokerage's posts published with a fabricated platform id without a single
//     byte going to a platform — a control reporting success without doing the
//     thing, and it also skipped social_publish_log, the engagement-tracking seed
//     and the SOCIAL_POST_PUBLISHED kernel event, all of which the cron writes.
//
// MERGE REVIEW: the only capability they had that the cron lacks was an
// auto-created follow-up task per post ("verify published" at +30m, "check
// engagement" at +24h). Deliberately NOT ported. The verify task was raised at the
// moment of flipping to 'publishing' — before anything had published — and the cron
// already records real failure (status='failed', social_publish_log,
// SOCIAL_POST_FAILED), so it is busywork by construction. The engagement-check task
// is the right INTENT implemented badly: a task per published post is task spam, and
// the class is already served better at the survivor, which seeds
// social_engagement_tracking and is followed by the nightly
// /api/cron/social-analytics-sync that writes measured platform numbers.

// ─── handleContentApproved — DELETED (orphan doctrine §1.1, 2026-09-03) ──────
//
// TOMBSTONE — `handleContentApproved(payload)` is DELETED. Survivor:
// app/actions/social-media-automation.ts `approveSocialPost`, wired from
// app/actions/command-center.ts. The header above says "called by orchestrator";
// nothing in lib/orchestrator or anywhere else ever dispatched it (no caller in
// app/ or lib/), so it was a second, unreachable approver of the same
// social_posts row. What it had that the survivor lacked — the `content_approved`
// notification to the post's author, tenant-resolved through
// resolveRecipientBrokerageId — was ported onto the survivor FIRST. What was not
// ported, on purpose: its `pending_approval` scheduling arm (the survivor's own
// note rules that status was never valid — approval-pending posts are drafts).
// The header's "EVENT HANDLERS" label now describes nothing in this file.

function shouldFilterByUser(role: string): boolean {
  // Admin, Broker, and Compliance Officer see all posts in brokerage
  // SCOPE LADDER (kept inline — admits compliance tier; legacy uppercase
  // spellings retained for old rows): 'superadmin' removed — dead as
  // users.user_type (0 live rows store it).
  const adminRoles = ["ADMIN", "BROKER", "COMPLIANCE_OFFICER", "admin", "broker", "broker_owner", "compliance_officer"]
  return !adminRoles.includes(role)
}

export async function getSocialAccounts(_userId?: string, _userRole?: string) {
  const caller = await resolveCaller()
  if (!caller.ok) return []

  const supabase = createServiceClient()

  // Wave 140 (lane 140P): the NON-secret projection — a "use server" return value handed to the
  // profile page's SocialAccountsCard; the sealed tokens stay in the store (credential-projection.ts).
  const { publicCredentialSelect, CREDENTIAL_STORES } = await import("@/lib/security/credential-projection")
  let query = supabase
    .from("social_media_accounts")
    .select(publicCredentialSelect("id, brokerage_id, user_id, agent_id, platform, account_id, account_name, scope, token_expires_at, is_active, created_at, updated_at", CREDENTIAL_STORES.social_media_accounts))
    .eq("is_active", true)
    .order("platform")

  // Filter by user when caller doesn't have brokerage-wide visibility.
  // Note: social_media_accounts has no brokerage_id column, so we scope via user_id.
  if (shouldFilterByUser(caller.userType)) {
    query = query.eq("user_id", caller.userId)
  } else {
    // For broker/admin, restrict to users in the same brokerage
    const { data: brokerageUsers } = await supabase
      .from("users")
      .select("id")
      .eq("brokerage_id", caller.brokerageId)
    const ids = (brokerageUsers ?? []).map((u: any) => u.id)
    if (ids.length === 0) return []
    query = query.in("user_id", ids)
  }

  const { data, error } = await query

  if (error) {
    console.log("[social-publishing] Get social accounts error:", error)
    return []
  }
  return data || []
}

// TOMBSTONE (wave 155, lane 155R29; CLAUDE.md §1 case 2): connectSocialAccount DELETED (its twin in social-media-automation.ts with
// it). Survivor: app/api/social/oauth/[platform]/route.ts:122 GET — the OAuth connect the product runs (profile-settings-client.tsx:234
// sends the browser there). This door stored a CALLER-PASTED access token as the tenant's credential and had no importer.

export async function disconnectSocialAccount(accountId: string, _userId?: string) {
  const caller = await resolveCaller()
  if (!caller.ok) throw new Error("Unauthorized")
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const disconnectDetail = { kind: "owner_disconnect" as "owner_disconnect" | "supervisor_revoke", by: caller.userId, by_role: caller.userType }
  const ledgered = async () => {

  const supabase = createServiceClient()

  // MERGED (wave 155, lane 155R29) from the retired social-media-automation.ts twin, plus what neither had: a malformed id is
  // refused before any write, the update is pinned to the SESSION tenant as well as the caller, and it is COUNTED — a disconnect
  // that matched nothing (another user's account, another tenant's, already gone) throws instead of reporting success (§3).
  if (!isValidUUID(accountId)) throw new Error("Invalid account ID")
  const { data: disconnected, error } = await supabase
    .from("social_media_accounts")
    .update({ is_active: false })
    .eq("id", accountId)
    .eq("brokerage_id", caller.brokerageId)
    .eq("user_id", caller.userId)
    .select("id, platform")

  if (error) throw error
  if (disconnected?.length) {
    const { readSocialHolds, isSocialHeld, socialHoldKey } = await import("@/lib/social/coordinated-posting")
    const platform = String((disconnected[0] as { platform?: string }).platform)
    const held = await readSocialHolds(supabase as never, caller.brokerageId)
    if (held.ok && isSocialHeld(held.holds[socialHoldKey(caller.userId, platform)])) await writeSocialHold(caller.brokerageId, { userId: caller.userId, platform }, { closed_at: new Date().toISOString() })
  }
  if (!disconnected || disconnected.length === 0) {
    // The same ONE door for a supervisor: the revoke is recorded first, so a reconnect does not undo it.
    const supervisedAccount = await supervisedSocialAccount(caller, accountId)
    if (!supervisedAccount) throw new Error("That social account is not one of yours, nor one you supervise — nothing was disconnected")
    if (supervisedAccount.refusal) throw new Error(supervisedAccount.refusal)
    await writeSocialHold(caller.brokerageId, supervisedAccount, { revoked_by: caller.userId, revoked_at: new Date().toISOString() })
    const { data: off, error: offError } = await supabase.from("social_media_accounts").update({ is_active: false }).eq("id", accountId).eq("brokerage_id", caller.brokerageId).select("id")
    if (offError) throw offError
    if (!off?.length) throw new Error("The revoke is recorded, but the account row was not switched off — try again")
    disconnectDetail.kind = "supervisor_revoke"
  }

  // /settings/social-accounts has no page.tsx. social_media_accounts is connected
  // and disconnected from app/dashboard/profile (profile-settings-client.tsx:245) and
  // listed by the social dashboard (app/dashboard/social/page.tsx).
  revalidatePath("/dashboard/profile")
  revalidatePath("/dashboard/social")
  }
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "social.account.disconnect", actor: { type: "user", userId: caller.userId }, subject: { type: "social_media_account", id: accountId }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: disconnectDetail }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

export async function getSocialPosts(filters?: {
  status?: string
  startDate?: string
  endDate?: string
  userId?: string  // ignored — kept for backward compat
  userRole?: string  // ignored
}) {
  const caller = await resolveCaller()
  if (!caller.ok) return []

  const supabase = createServiceClient()

  let query = supabase
    .from("social_posts")
    .select(`
      *,
      social_post_analytics(*)
    `)
    .eq("brokerage_id", caller.brokerageId)

  if (shouldFilterByUser(caller.userType)) {
    query = query.eq("user_id", caller.userId)
  }

  if (filters?.status) {
    query = query.eq("status", filters.status)
  }

  if (filters?.startDate) {
    query = query.gte("scheduled_for", filters.startDate)
  }

  if (filters?.endDate) {
    query = query.lte("scheduled_for", filters.endDate)
  }

  const { data, error } = await query.order("scheduled_for", { ascending: true })

  if (error) {
    console.log("[social-publishing] Get social posts error:", error)
    return []
  }
  return data || []
}

export async function createSocialPost(params: {
  content: string
  mediaUrls?: string[]
  mediaTypes?: string[]
  hashtags?: string[]
  scheduledFor: string
  platforms: string[]
  contentType?: string
  linkedListingId?: string
  generatedByAi?: boolean
  aiPrompt?: string
  userId?: string  // ignored — kept for backward compat
  /** Force human review (approval_status='pending') regardless of the compliance
   *  gate — used by AUTONOMOUS posters (e.g. GBP auto-posts) so nothing reaches a
   *  public feed without passing the Command Center release gate. */
  forceApprovalPending?: boolean
  /** social_accounts.id this post is scheduled through, when the caller already
   *  knows which connected account to use (merged in from the listing-media
   *  duplicate — see tombstone at app/actions/listing-media.ts). */
  socialAccountId?: string
}) {
  const caller = await resolveCaller()
  if (!caller.ok) throw new Error("Unauthorized")
  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  // THE writer lives in lib/social/create-social-post-draft.ts (explicit actor; the orchestrator drafts through it without a
  // session) — this action is its session door: the caller, then the studio paths revalidated.
  const result = await createSocialPostDraft(createServiceClient() as never, { userId: caller.userId, brokerageId: caller.brokerageId }, params)
  revalidatePath("/content-studio")
  if (!("complianceBlocked" in result)) revalidatePath("/social-planner")
  return result
  }
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "social.post.create_draft", actor: { type: "user", userId: caller.userId }, subject: { type: "listing", id: params.linkedListingId ?? null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { platforms: params.platforms } }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}

// TOMBSTONE (wave 155, lane 155R29; CLAUDE.md §1 case 1 — DUPLICATES): updateSocialPost and deleteSocialPost DELETED. Survivors:
// app/actions/social-media-automation.ts:1392 updateSocialPost (app/dashboard/social/components/post-composer-dialog.tsx:61 import,
// :355 call) and app/actions/social-media-automation.ts:1340 deleteSocialPost (app/dashboard/social/social-dashboard-client.tsx:61
// import, :260 call). Neither twin had an importer.
// MERGED onto the survivors first: the per-user rule (an ordinary agent edits / cancels only their own post) and, on the edit, the
// tenant pin. NOT merged, on purpose: this updateSocialPost accepted a caller-supplied `status`, so an author could move their own
// post past review (owner rule: approvers are compliance, TC, team lead and admin) — status moves only through approveSocialPost /
// rejectSocialPost and the publish cron. And this deleteSocialPost HARD-deleted the row (the survivor cancels it, so publish logs keep
// their parent).

// REMOVED (w4s1) — getSocialAnalytics.
//
// Survivor: app/actions/social-media-automation.ts:getSocialMediaAnalytics — the
// canonical social lane (that file's own header names social_engagement_tracking /
// social_publish_log as the canonical tables), wired to
// app/dashboard/social/social-dashboard-client.tsx.
//
// This one embedded `social_post_analytics`, whose only writer was REMOVED from the
// publish cron in favour of social_engagement_tracking (see the note at
// app/api/cron/publish-social-posts/route.ts: "Previously wrote
// social_post_analytics, a table nothing reads"). So its analytics block was
// structurally empty for every post, forever — it returned rows that looked like
// analytics and carried no measurement. The survivor reads the live
// social_engagement_tracking AND lets the nightly-synced social_media_analytics
// (real platform numbers) win where present.
//
// MERGED before removal: the ONE thing this had that the survivor lacked was
// per-user scoping — it narrowed to the caller's own posts for non-leadership roles,
// while the survivor was brokerage-wide, so an individual agent could read the whole
// brokerage's social performance. That filter is now on the survivor
// (`seesAllBrokeragePosts`), including the extra `broker_admin` role this list
// omitted.

export async function generateSocialContent(params: {
  contentType: string
  personaTarget?: string
  listingId?: string
  customPrompt?: string
  userId?: string  // ignored — kept for backward compat
}) {
  const caller = await resolveCaller()
  if (!caller.ok) {
    return {
      content: "",
      hashtags: [],
      aiPrompt: "",
      error: "Unauthorized",
    }
  }

  const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
  const ledgered = async () => {
  const supabase = createServiceClient()

  // Get listing details if provided — scoped to caller's brokerage
  let listingContext = ""
  if (params.listingId) {
    const { data: listing } = await supabase
      .from("listings")
      .select("address, list_price, bedrooms, bathrooms, sqft, brokerage_id")
      .eq("id", params.listingId)
      .maybeSingle()

    if (listing && listing.brokerage_id === caller.brokerageId) {
      listingContext = `Listing Details: ${listing.address}, $${listing.list_price?.toLocaleString()}, ${listing.bedrooms}BR/${listing.bathrooms}BA, ${listing.sqft}sqft.`
    }
  }

  const prompt =
    params.customPrompt ||
    `Generate a social media post for ${params.contentType}. ${listingContext} Target persona: ${params.personaTarget || "general"}. Use the "Them First" approach: 40% feelings/empathy, 25% trust-building, 25% value, 10% solution. Include relevant hashtags.`

  try {
    const { text } = await generateTextRouted({
      feature: "social_content_draft", brokerageId: caller.brokerageId, userId: caller.userId,
      prompt,
    })

    const hashtagRegex = /#\w+/g
    const hashtags = text.match(hashtagRegex) || []

    return {
      content: text,
      hashtags,
      aiPrompt: prompt,
    }
  } catch (error: any) {
    console.error("[social-publishing] AI generation error:", error)
    return {
      content: "AI generation is currently unavailable. Please configure your AI API keys in Settings or use the full Marketing Studio to create content.",
      hashtags: [],
      aiPrompt: prompt,
      error: error.message,
    }
  }
  }
  return ledgerSessionAction({ brokerageId: caller.brokerageId, action: "social.content.generate", actor: { type: "user", userId: caller.userId }, subject: { type: "listing", id: params.listingId ?? null }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED", detail: { content_type: params.contentType } }, ledgered).then((r) => r as Awaited<ReturnType<typeof ledgered>>)
}
