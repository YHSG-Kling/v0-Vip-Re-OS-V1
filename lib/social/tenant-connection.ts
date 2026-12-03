/**
 * lib/social/tenant-connection.ts — A TENANT SOCIAL CONNECTION CARRIES A REAL PROVIDER IDENTITY (wave 157, lane 157C round 2;
 * owner ruling D17 item 2 "a Page controlled by a brokerage may be publishable under its own valid authorization").
 *
 * MEASURED AT BASE 968ce599: the tenant OAuth callback (app/api/social/oauth/[platform]/route.ts) stored `account_id = users.id`
 * as a "placeholder; real account_id fetched by publisher on first use" — and nothing ever fetched it. Every tenant Facebook post
 * went to `/<users.id>/feed` with a USER token (a personal timeline, which the Meta API does not publish to), every LinkedIn post
 * to `urn:li:person:<users.id>`: the single-account publish was broken on every tenant platform while the row looked publishable.
 *
 * THE SURVIVOR IS EXTENDED, NOT TWINNED: the platform's own channels already had the Meta Page leg (lib/platform/platform-social.ts
 * exchangeMetaLongLivedToken / listMetaPages / fetchMetaPage — the Pages a token administers, each with its own Page token and
 * linked Instagram business account) and the identity ping (fetchChannelProfile). This file calls those same functions with the
 * TENANT's own token; no second client, no second provider rail.
 *
 * THE ONE WRITE STAYS IN THE CALLBACK (its upsert on the live unique, sealed columns, the agent stamp); this file resolves the
 * identity that write stores and finishes the Page choice.
 *
 * WHAT A ROW'S account_id NOW MEANS (social_media_accounts — no new column):
 *   · a real provider id (a Page id, an Instagram business id, a LinkedIn member id, an X / TikTok / YouTube id) → publishable;
 *   · `pending:<users.id>` — a Meta login that administers Pages; the person chooses one (chooseTenantMetaPage) → Page id + Page token;
 *   · `personal:<users.id>` — a Meta login that administers NO Page: a personal profile, offered as a manual share only;
 *   · `unresolved:<users.id>` — the provider's identity could not be confirmed (or the platform needs a board / location this
 *     product cannot choose yet): stored NOT publishable, with the plain reason derived by lib/social/coordinated-posting.ts
 *     connectionIdentityVerdict;
 *   · the legacy placeholder (`account_id = users.id`) reads as `page_not_chosen` with the one-step fix on the Social page.
 */
import { encryptSecret } from "@/lib/security/secret-crypto"

type Svc = { from: (table: string) => any }

export interface TenantConnectTokens { accessToken: string; refreshToken: string | null; expiresInSeconds: number | null; scope: string | null }

const META_PLATFORMS = new Set(["facebook", "instagram"])
/** Tenant platform → the platform-channel name fetchChannelProfile answers for. Pinterest (a board) and Google Business (a
 *  location) need a choice this product does not offer yet — stored unresolved, never a guessed id. */
const PROFILE_CHANNEL: Readonly<Record<string, "linkedin" | "x" | "tiktok" | "youtube">> = Object.freeze({ linkedin: "linkedin", twitter: "x", tiktok: "tiktok", youtube: "youtube" })

export const PENDING_PREFIX = "pending:"
export const PERSONAL_PREFIX = "personal:"
export const UNRESOLVED_PREFIX = "unresolved:"

// The platform channels' own rails are imported where they are used, member by member (`const { listMetaPages } = await import(…)`),
// so a reader of this file — a person or the coverage census — sees exactly which of them each door calls. (Lane 157Q: a lazy
// `platformSocial()` module getter here hid the member, and the census charged the Page LIST — a provider read — with every write
// of lib/platform/platform-social.ts, the platform's own channel store, which this file never touches.)

export interface TenantConnectionIdentity {
  /** What social_media_accounts.account_id is set to — a real provider id, or a pending: / personal: / unresolved: marker. */
  accountId: string
  accountName: string | null
  /** The token to store: a provider token for a real id; the (long-lived) Meta USER token while a Page is still to be chosen. */
  accessToken: string
  tokenExpiresAt: string | null
  publishable: boolean
  /** A Meta login that administers several Pages — the person chooses one on the Social page (chooseTenantMetaPage). */
  pendingSelection: boolean
  /** Exactly one Page administered — the callback selects it straight after its write (still through chooseTenantMetaPage). */
  autoSelectPageId: string | null
  reason: string | null
}

/**
 * WHO IS THIS TOKEN on the provider? Called by the OAuth callback (app/api/social/oauth/[platform]/route.ts) BEFORE its ONE write
 * of social_media_accounts, through the platform channels' own rails. Writes nothing; a refusal stores nothing.
 */
export async function resolveTenantConnectionIdentity(a: { userId: string; platform: string; tokens: TenantConnectTokens }): Promise<{ ok: true; identity: TenantConnectionIdentity } | { ok: false; error: string }> {
  const platform = a.platform.toLowerCase()
  const expiresAt = (s: number | null) => (s ? new Date(Date.now() + s * 1000).toISOString() : null)
  const ps = await import("@/lib/platform/platform-social")
  if (META_PLATFORMS.has(platform)) {
    const ex = await ps.exchangeMetaLongLivedToken(a.tokens.accessToken)
    const userToken = ex.ok ? ex.token : a.tokens.accessToken
    const userExpiry = expiresAt(ex.ok ? ex.expiresInSeconds : a.tokens.expiresInSeconds)
    const listed = await ps.listMetaPages(userToken)
    if (!listed.ok) return { ok: false, error: "Facebook did not return the Pages for this login — try connecting again." }
    if (listed.pages.length === 0) {
      return { ok: true, identity: { accountId: `${PERSONAL_PREFIX}${a.userId}`, accountName: "Personal profile (no Page)", accessToken: userToken, tokenExpiresAt: userExpiry, publishable: false, pendingSelection: false, autoSelectPageId: null, reason: "This login manages no Facebook Page. Facebook does not let apps post to personal timelines — you can share manually." } }
    }
    return { ok: true, identity: { accountId: `${PENDING_PREFIX}${a.userId}`, accountName: "Choose a Page", accessToken: userToken, tokenExpiresAt: userExpiry, publishable: false, pendingSelection: listed.pages.length > 1, autoSelectPageId: listed.pages.length === 1 ? listed.pages[0].id : null, reason: "Choose which Facebook Page this connection posts to." } }
  }
  const channel = PROFILE_CHANNEL[platform]
  if (channel) {
    const prof = await ps.fetchChannelProfile(channel, a.tokens.accessToken)
    if (prof.ok && prof.accountId) return { ok: true, identity: { accountId: prof.accountId, accountName: prof.name ?? null, accessToken: a.tokens.accessToken, tokenExpiresAt: expiresAt(a.tokens.expiresInSeconds), publishable: true, pendingSelection: false, autoSelectPageId: null, reason: null } }
  }
  const reason = channel ? `We could not confirm which ${platform} account this is — it cannot post until it is connected again.` : `Posting to ${platform} needs a ${platform === "pinterest" ? "board" : "business location"} to be chosen, which is not supported yet — it cannot post.`
  return { ok: true, identity: { accountId: `${UNRESOLVED_PREFIX}${a.userId}`, accountName: null, accessToken: a.tokens.accessToken, tokenExpiresAt: expiresAt(a.tokens.expiresInSeconds), publishable: false, pendingSelection: false, autoSelectPageId: null, reason } }
}

/** Before the write: is this (tenant, platform, provider id) already someone ELSE's connection? Never taken over. */
export async function connectionTakenByAnother(svc: Svc, a: { brokerageId: string; platform: string; accountId: string; userId: string }): Promise<{ ok: true; taken: boolean } | { ok: false; error: string }> {
  const { data, error } = await svc.from("social_media_accounts").select("id, user_id").eq("brokerage_id", a.brokerageId).eq("platform", a.platform).eq("account_id", a.accountId).maybeSingle()
  if (error) return { ok: false, error: "Could not check your existing connections — try again." }
  const owner = (data as { user_id?: string | null } | null)?.user_id ?? null
  return { ok: true, taken: !!owner && owner !== a.userId }
}

async function readOwnMetaRow(svc: Svc, actor: { userId: string; brokerageId: string }, accountRowId: string): Promise<{ ok: true; row: Record<string, any>; userToken: string } | { ok: false; error: string }> {
  // NON-SECRET columns only (no access_token / refresh_token): who owns the row and what it points at — the plain refusals.
  const { data, error } = await svc.from("social_media_accounts").select("id, brokerage_id, user_id, platform, account_id, token_expires_at, is_active")
    .eq("id", accountRowId).eq("brokerage_id", actor.brokerageId).maybeSingle()
  if (error) return { ok: false, error: "That connection could not be read right now." }
  const row = data as Record<string, any> | null
  if (!row) return { ok: false, error: "That connection is not in your workspace." }
  if (row.user_id !== actor.userId) return { ok: false, error: "Only the person who connected this account can choose its Page." }
  if (!META_PLATFORMS.has(String(row.platform))) return { ok: false, error: "Only a Facebook or Instagram connection has a Page to choose." }
  const id = String(row.account_id ?? "")
  const choosable = !id || id === row.user_id || id.startsWith(PENDING_PREFIX)
  if (!choosable) return { ok: false, error: "This connection already posts to a Page. To change it, connect Facebook again." }
  if (row.token_expires_at && Date.parse(row.token_expires_at) <= Date.now()) return { ok: false, error: "This Facebook login has expired — connect Facebook again, then choose the Page." }
  // THE TOKEN through the ONE credential door (lib/connections/resolve-scoped.ts readSocialAccountCredential): tenant + row +
  // OWNER pin, so only the connection's own person can operate it.
  const { readSocialAccountCredential } = await import("@/lib/connections/resolve-scoped")
  const cred = await readSocialAccountCredential(svc, { brokerageId: actor.brokerageId, accountRowId, ownerUserId: actor.userId })
  if (cred.status === "unreadable") return { ok: false, error: "That connection could not be read right now." }
  const token = cred.status === "found" ? cred.account.accessToken : null
  if (!token) return { ok: false, error: "This connection has no usable Facebook login — connect Facebook again." }
  return { ok: true, row, userToken: token }
}

/** The Pages the connection's own login administers (no Page token leaves this function). */
export async function listTenantMetaPages(svc: Svc, actor: { userId: string; brokerageId: string }, accountRowId: string): Promise<{ ok: true; pages: Array<{ id: string; name: string; hasInstagram: boolean }> } | { ok: false; error: string }> {
  const r = await readOwnMetaRow(svc, actor, accountRowId)
  if (!r.ok) return r
  const { listMetaPages } = await import("@/lib/platform/platform-social")
  const listed = await listMetaPages(r.userToken)
  if (!listed.ok) return { ok: false, error: "Facebook did not return your Pages — connect Facebook again." }
  return { ok: true, pages: listed.pages.map((p) => ({ id: p.id, name: p.name, hasInstagram: !!p.instagram_business_account?.id })) }
}

/**
 * The person chooses a Page THEIR login administers. The Page id is a request fact, so it must appear in that login's own
 * /me/accounts list (a Page the token does not administer — e.g. another tenant's — is refused, nothing written, nothing posted);
 * the row then carries the Page id (Instagram: the Page's linked business account) and the Page's own token.
 */
export async function chooseTenantMetaPage(svc: Svc, actor: { userId: string; brokerageId: string }, input: { accountRowId: string; pageId: string }): Promise<{ ok: true; accountName: string; accountId: string } | { ok: false; error: string }> {
  const r = await readOwnMetaRow(svc, actor, input.accountRowId)
  if (!r.ok) return r
  const { listMetaPages, fetchMetaPage } = await import("@/lib/platform/platform-social")
  const listed = await listMetaPages(r.userToken)
  if (!listed.ok) return { ok: false, error: "Facebook did not return your Pages — connect Facebook again." }
  if (!listed.pages.some((p) => String(p.id) === String(input.pageId))) return { ok: false, error: "That Page is not one this Facebook login manages — choose one of your own Pages." }
  const fetched = await fetchMetaPage(String(input.pageId), r.userToken)
  if (!fetched.ok || !fetched.page.access_token) return { ok: false, error: "Facebook did not give posting access to that Page — you need full control of the Page in Meta Business Suite." }
  const page = fetched.page
  const platform = String(r.row.platform)
  const accountId = platform === "instagram" ? page.instagram_business_account?.id ?? null : page.id
  if (!accountId) return { ok: false, error: "This Facebook Page has no linked Instagram business account — link it in Meta Business Suite, then choose it again." }
  const accountName = platform === "instagram" && page.instagram_business_account?.username ? `@${page.instagram_business_account.username}` : page.name
  // THE RECEIPT (wave 157, lane 157Q — Law 5): the Page choice re-points a publishing credential (the row gets a new provider id and
  // the Page's own token), so it is recorded — who chose (the connection's own person: the session seat on the Social page, the
  // OAuth state's user on the callback's one-Page auto-choice), the tenant, the connection row, the Page, what happened. Claimed
  // BEFORE any write: a ledger that refuses the claim changes nothing. Every refusal above (not this person's row, a Page this login
  // does not administer, no posting access) returns before the claim and leaves no row.
  // The cycle is this login's choice of this Page on this row: a one-way fingerprint of the login's token (never the token), so a
  // retried request replays, while a NEW login of the same row (a reconnect re-uses a retired pending row) is a new act.
  type Chosen = { ok: true; accountName: string; accountId: string } | { ok: false; error: string }
  const { createHash } = await import("node:crypto")
  const login = createHash("sha256").update(r.userToken).digest("hex").slice(0, 16)
  const { withActionLedger } = await import("@/lib/kernel/action-ledger")
  return withActionLedger<Chosen>(
    { brokerageId: actor.brokerageId, action: "social.account.choose_page", actor: { type: "user", userId: actor.userId }, subject: { type: "social_media_account", id: String(r.row.id) },
      reasonCode: "HUMAN_REQUESTED", riskClass: "LOW_RISK_WRITE", systemSource: "social_connection", trustClass: "authorized_human", cycle: `choose_page:${r.row.id}:${platform}:${accountId}:${login}`,
      detail: { platform, page_id: String(input.pageId), account_id: accountId, account_name: accountName } },
    () => commitMetaPageChoice(svc, actor, r.row, { platform, accountId, accountName, pageToken: String(page.access_token) }),
    {
      settle: (x) => (x.ok ? { status: "executed", outcome: "page_chosen", costUsd: null } : { status: "failed", outcome: "refused", error: x.error }),
      replay: (claim) => ({ ok: false, error: claim.kind === "refused" ? `The Page choice could not be recorded (${claim.error}) — nothing was changed.` : "This Page was already chosen for this connection." }),
    },
    { client: svc as never },
  )
}

/** The writes of the Page choice, run only under its receipt (chooseTenantMetaPage). */
async function commitMetaPageChoice(svc: Svc, actor: { userId: string; brokerageId: string }, row: Record<string, any>, c: { platform: string; accountId: string; accountName: string; pageToken: string }): Promise<{ ok: true; accountName: string; accountId: string } | { ok: false; error: string }> {
  const { platform, accountId, accountName } = c
  const page = { access_token: c.pageToken }
  const r = { row }
  const nowIso = new Date().toISOString()
  const { data: clash, error: clashErr } = await svc.from("social_media_accounts").select("id, user_id").eq("brokerage_id", actor.brokerageId).eq("platform", platform).eq("account_id", accountId).maybeSingle()
  if (clashErr) return { ok: false, error: "Could not check your existing connections — try again." }
  if (clash && (clash as { user_id?: string }).user_id !== actor.userId) return { ok: false, error: "That Page is already connected by someone else in your workspace — they keep it." }
  if (clash) {
    // My own earlier connection of the same Page: refresh its token there, retire this pending row.
    // THE EXPIRY TRAVELS WITH THE TOKEN (PR #52 second review, 2026-12-03). The earlier row carries the expiry of the login that
    // made it; a person connects again BECAUSE that login expired. Refreshing the token and keeping the old timestamp left the row
    // refused as token_expired by the publish gate (lib/social/coordinated-posting.ts classifyDestination) straight after a
    // reconnect that reported success. The pending row holds the NEW login's expiry (the callback's one write) — null when the
    // provider gave none, which the gate reads as "no expiry recorded", exactly as it does for a first connection.
    const { data: upd, error: updErr } = await svc.from("social_media_accounts").update({ access_token: encryptSecret(page.access_token), account_name: accountName, is_active: true, token_expires_at: r.row.token_expires_at ?? null, updated_at: nowIso })
      .eq("id", (clash as { id: string }).id).eq("brokerage_id", actor.brokerageId).select("id")
    if (updErr || !Array.isArray(upd) || upd.length !== 1) return { ok: false, error: "The Page could not be saved — try again." }
    const { error: offErr } = await svc.from("social_media_accounts").update({ is_active: false, updated_at: nowIso }).eq("id", r.row.id).eq("brokerage_id", actor.brokerageId)
    if (offErr) console.error(`[tenant-connection] pending row ${r.row.id} not retired: ${offErr.message}`)
    return { ok: true, accountName, accountId }
  }
  const { data: upd, error: updErr } = await svc.from("social_media_accounts").update({ account_id: accountId, account_name: accountName, access_token: encryptSecret(page.access_token), is_active: true, updated_at: nowIso })
    .eq("id", r.row.id).eq("brokerage_id", actor.brokerageId).eq("user_id", actor.userId).select("id")
  if (updErr || !Array.isArray(upd) || upd.length !== 1) return { ok: false, error: "The Page could not be saved — try again." }
  return { ok: true, accountName, accountId }
}
