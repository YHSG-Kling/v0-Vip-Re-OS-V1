/**
 * lib/ads/connection-status.ts
 *
 * Wave 43 — ad-account connection status + launch precheck. The connector layer
 * loads credentials from platform_credentials (written by the OAuth flow); this
 * reports which ad platforms a brokerage has connected, and gates campaign launch
 * so the Ads Manager never tries to spend on a platform with no connected account
 * (business rule #9: provider account connection required before launch).
 */
import { CREDENTIAL_FOUND, connectionTruthOfCredential, type ConnectionTruth } from "@/lib/connections/connection-truth"
import { createServiceClient } from "@/lib/supabase/service"
import { decryptSecretFields } from "@/lib/security/secret-crypto"
import { PROVIDER_CONNECTED_AD_PLATFORMS } from "@/lib/integrations/ad-campaign-vocabulary"

// The platform value an ad campaign uses → the platform_credentials row the
// connector loads (instagram ads run through the Meta/facebook credential).
//
// Wave 145 (lane 145D, owner ruling 13 — "ads = meta, google ads"): Google Ads' credential is 'google_ads', never the
// bare 'google'. The bare name was the campaign vocabulary leaking into the credential column (CLAUDE.md §6): the live
// platform_credentials CHECK never admitted 'google', so the OAuth callback's write was refused and Google Ads could
// never be connected (m862 admits 'google_ads'; lib/providers/channel-provider-matrix.ts AD_PLATFORMS.google_ads).
// THE ONE mapping — lib/ads/connectors/registry.ts and lib/ads/launch-assembler.ts read it, never a copy.
const AD_CREDENTIAL_PLATFORM: Readonly<Record<string, string>> = Object.freeze({ instagram: "facebook", google: "google_ads" })
export function adCredentialPlatform(campaignPlatform: string): string {
  return AD_CREDENTIAL_PLATFORM[campaignPlatform] ?? campaignPlatform
}

/**
 * WAVE 157 (lane 157L — provider truth): `truth` is the ONE three-way answer (lib/connections/connection-truth.ts) a person
 * reads; `connected` is true ONLY when the provider confirmed the account (the OAuth callback writes test_status 'pass').
 * A row saved with its check pending used to read "Connected" here and let a campaign launch against it.
 */
export interface AdConnection { platform: string; connected: boolean; truth: ConnectionTruth; accountId: string | null }

/**
 * THE ONE "which ad connection does this campaign run on" lookup (wave 159 round QZ, lane SF). The connections are keyed by
 * campaign platform ("facebook", "google"), a campaign may be on a platform that shares a credential ("instagram" runs on
 * the facebook one), and the credential name can differ from both ("google" → "google_ads"). So the match is made on the
 * CREDENTIAL each side resolves to, never on the raw key. The launch precheck below and the Ads Manager's campaign card
 * (app/dashboard/campaigns/ads/page.tsx) both read it. Before it, the precheck compared the connection's campaign key with
 * the campaign's credential name, which can never match for Google ("google" ≠ "google_ads"), so a Google campaign read
 * "not connected" at launch even with a confirmed account. Pure: no read.
 */
export function adConnectionForCampaign<C extends { platform: string }>(connections: ReadonlyArray<C>, campaignPlatform: string): C | null {
  const credential = adCredentialPlatform(campaignPlatform)
  return connections.find((c) => adCredentialPlatform(c.platform) === credential) ?? null
}

/** Report connection status for the ad platforms (facebook, google) — keyed by CAMPAIGN platform, read by credential name. */
export async function getAdConnections(
  brokerageId: string, client?: ReturnType<typeof createServiceClient>,
): Promise<AdConnection[]> {
  const supabase = client ?? createServiceClient()
  const platforms = ["facebook", "google"]
  // supabase-js RESOLVES a refusal (CLAUDE.md §3): a refused read is logged and reads as not connected (fail closed), never in silence.
  const { data, error } = await supabase
    .from("platform_credentials")
    .select("platform, account_id, is_active, test_status")
    .eq("brokerage_id", brokerageId)
    .in("platform", platforms.map(adCredentialPlatform))
    .eq("is_active", true)
  if (error) console.error("[ads] ad-account connection read refused:", error.message)
  const rows = (data ?? []) as Array<{ platform: string; account_id: string | null; is_active: boolean | null; test_status: string | null }>
  return platforms.map((p) => {
    const row = rows.find((r) => r.platform === adCredentialPlatform(p))
    const truth = connectionTruthOfCredential(row ? { is_active: row.is_active ?? true, test_status: row.test_status } : null)
    return { platform: p, connected: truth === "confirmed", truth, accountId: row?.account_id ?? null }
  })
}

/** Launch precheck: is the campaign's ad platform connected (with an ad account)? */
export async function isAdPlatformConnected(
  brokerageId: string, campaignPlatform: string, client?: ReturnType<typeof createServiceClient>,
): Promise<{ connected: boolean; reason?: string }> {
  // Streaming TV is connected through the Connection OS provider 'vibe'
  // (PROVIDER_CONNECTED_AD_PLATFORMS), never a platform_credentials ad account —
  // asking that table for 'vibe_ctv' always answered "not connected".
  const provider = (PROVIDER_CONNECTED_AD_PLATFORMS as Record<string, string | undefined>)[campaignPlatform]
  if (provider === "vibe") {
    const { resolveVibeCredential } = await import("@/lib/providers/vibe")
    const r = await resolveVibeCredential(brokerageId)
    return r.status === CREDENTIAL_FOUND ? { connected: true } : { connected: false, reason: `${r.reason} — connect Vibe in Settings → Connections` }
  }
  if (provider === "openai_ads") {
    const { resolveOpenaiAdsCredential } = await import("@/lib/providers/openai-ads")
    const r = await resolveOpenaiAdsCredential(brokerageId)
    return r.status === CREDENTIAL_FOUND ? { connected: true } : { connected: false, reason: `${r.reason} — add the Ads API key (ads.openai.com → Settings) in Settings → Connections` }
  }
  // The two TV connections (wave 146, lane 146E — owner ruling 8). Credentials are issued by the vendor on request:
  // until the tenant enters them, the answer is "not connected" with the vendor's own words, never a fake connection.
  if (provider === "groundtruth") {
    const { resolveGroundtruthCredential } = await import("@/lib/providers/groundtruth-ads")
    const r = await resolveGroundtruthCredential(brokerageId)
    return r.status === CREDENTIAL_FOUND ? { connected: true } : { connected: false, reason: `${r.reason} — GroundTruth issues API credentials on request; enter X-GT-API-KEY, X-GT-USER-ID and the account id in Settings → Connections` }
  }
  if (provider === "stackadapt") {
    const { resolveStackadaptCredential } = await import("@/lib/providers/stackadapt-ads")
    const r = await resolveStackadaptCredential(brokerageId)
    return r.status === CREDENTIAL_FOUND ? { connected: true } : { connected: false, reason: `${r.reason} — StackAdapt issues GraphQL API tokens on request; enter the token and the advertiser id in Settings → Connections` }
  }
  if (provider) return { connected: false, reason: `${campaignPlatform} is connected through provider '${provider}', which this precheck does not resolve yet` }
  const platform = adCredentialPlatform(campaignPlatform)
  const conns = await getAdConnections(brokerageId, client)
  const conn = adConnectionForCampaign(conns, campaignPlatform)
  if (conn?.truth === "saved_unconfirmed") return { connected: false, reason: `${platform} ad account is saved but not yet confirmed — reconnect it in Settings → Connections so the provider confirms it` }
  if (!conn?.connected) return { connected: false, reason: `${platform} ad account not connected — connect it in Settings → Connections` }
  if (!conn.accountId) return { connected: false, reason: `${platform} connected but no ad account selected` }
  return { connected: true }
}

// ── WHOSE AD ACCOUNT PAYS (wave 160, OI-W160-1/3) ─────────────────────────────────────────────────────────────────────────
// Owner: the brokerage pays unless the tenant is a team or a solo agent; inside a brokerage tenant an agent or a team pays only
// when they CHOSE to (a team_id on a campaign is not a choice).

export interface AdOwner { agentUserId: string | null; teamId: string | null; payFromOwn: boolean; payFromTeam: boolean; problem?: string }
export interface AdAccountRow { id?: string; access_token?: string | null; account_id: string | null; account_name?: string | null; config?: Record<string, unknown> | null; owner_type?: string | null; owner_id?: string | null; agent_user_id?: string | null; test_status?: string | null; is_active?: boolean | null }
export type AdPayerLevel = "brokerage" | "team" | "agent"

export function adOwnerOfCampaign(c: { agent_user_id?: string | null; team_id?: string | null; targeting_config?: unknown }): AdOwner {
  const tc = (c.targeting_config ?? {}) as { pay_from_own?: unknown; pay_from_team?: unknown; auto_kind?: unknown; play?: unknown }
  const payFromOwn = !!c.agent_user_id && tc.pay_from_own === c.agent_user_id && !tc.auto_kind && !tc.play
  const payFromTeam = !!c.team_id && tc.pay_from_team === c.team_id
  // A payer mark that does not fit its campaign refuses (OI-W160-12): never silently re-labelled as anyone's.
  const problem = (tc.pay_from_own != null && !payFromOwn) || (tc.pay_from_team != null && !payFromTeam)
    ? "who pays for this ad does not match the campaign, so nothing can be spent. Choose who pays again." : undefined
  return { agentUserId: c.agent_user_id ?? null, teamId: c.team_id ?? null, payFromOwn, payFromTeam, ...(problem ? { problem } : {}) }
}

export function adAccountOwnerOf(row: AdAccountRow, brokerageId: string): { owner_type: AdPayerLevel; owner_id: string } {
  if (row.owner_type === "agent") return { owner_type: "agent", owner_id: String(row.owner_id ?? row.agent_user_id ?? "") }
  if (row.owner_type === "team") return { owner_type: "team", owner_id: String(row.owner_id ?? "") }
  return { owner_type: "brokerage", owner_id: row.owner_id ?? brokerageId }
}

/** PURE. The one row this campaign spends from, or null (not connected for that payer: never another payer's card). */
function pickAdAccountRow(rows: readonly AdAccountRow[], owner: AdOwner, planTier: string | null): AdAccountRow | null {
  const of = (type: string, id: string | null) => rows.find((r) => r.owner_type === type && (r.owner_id ?? r.agent_user_id) === id) ?? null
  const house = rows.find((r) => !r.owner_type || r.owner_type === "brokerage") ?? null
  // the tenant's own account under another label, only when there is exactly one: never a guess between two people's cards
  const sole = (type: string) => { const all = rows.filter((r) => r.owner_type === type); return all.length === 1 ? all[0] : null }
  if (planTier === "solo_agent") return (owner.agentUserId ? of("agent", owner.agentUserId) : null) ?? house ?? sole("agent")
  // OI-W160-12 (owner: "Agent may pay"): the agent's OWN account or nothing, never the brokerage's card instead.
  if (owner.payFromOwn) return of("agent", owner.agentUserId)
  if (owner.payFromTeam) return of("team", owner.teamId)
  if (planTier === "team") return (owner.teamId ? of("team", owner.teamId) : null) ?? house ?? (owner.teamId ? null : sole("team"))
  return house
}

export async function resolveAdAccount(
  db: { from: (t: string) => any }, brokerageId: string, credentialPlatform: string, owner: AdOwner,
): Promise<{ ok: true; row: AdAccountRow | null; planTier: string | null } | { ok: false; error: string }> {
  if (owner.problem) return { ok: false, error: owner.problem }
  const { data: tenant, error: tierErr } = await db.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle()
  if (tierErr) return { ok: false, error: `the plan could not be read (${tierErr.message})` }
  const { data, error } = await db.from("platform_credentials").select("id, access_token, account_id, account_name, config, owner_type, owner_id, agent_user_id, test_status, is_active")
    .eq("brokerage_id", brokerageId).eq("platform", credentialPlatform).eq("is_active", true)
  if (error) return { ok: false, error: `the ad account could not be read (${error.message})` }
  const planTier = (tenant as { plan_tier?: string | null } | null)?.plan_tier ?? null
  // The token leaves this read opened from its envelope (a legacy plaintext row passes through). A token that will not open refuses.
  let row: AdAccountRow | null
  try { row = decryptSecretFields(pickAdAccountRow((data ?? []) as AdAccountRow[], owner, planTier), ["access_token"]) }
  catch (e) { return { ok: false, error: `the ad account token could not be opened (${(e as Error).message})` } }
  return { ok: true, row, planTier }
}

/** WHICH CAMPAIGNS A SEAT MAY SEE, SPEND REPORT AND PAUSE: an agent their own; a team lead their own and their teams'; the
 *  broker-class seats every campaign of the tenant. A read that fails reaches nothing. */
export async function adCampaignReach(db: { from: (t: string) => any }, brokerageId: string, userId: string): Promise<(c: { agent_user_id?: string | null; team_id?: string | null }) => boolean> {
  const { data: me, error } = await db.from("users").select("user_type").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle()
  const type = String((me as { user_type?: string | null } | null)?.user_type ?? "")
  // nobody checked is not "nothing to show": the caller refuses
  if (error || !me) throw new Error(`your seat could not be read (${error?.message ?? "not a member of this brokerage"})`)
  const { TENANT_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  if (type !== "team_lead" && TENANT_ADMIN_USER_TYPES.has(type)) return () => true
  const { data: brk } = await db.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle()
  if ((brk as { plan_tier?: string | null } | null)?.plan_tier === "solo_agent") return () => true
  const { data: teams } = type === "team_lead" ? await db.from("teams").select("id").eq("team_lead_id", userId).eq("brokerage_id", brokerageId) : { data: [] }
  const led = new Set(((teams ?? []) as Array<{ id: string }>).map((t) => t.id))
  // a lead also reaches their members' campaigns (an agent-paid one carries no team_id)
  const { data: members } = led.size ? await db.from("team_members").select("agent_id").in("team_id", [...led]).eq("brokerage_id", brokerageId).eq("is_active", true) : { data: [] }
  const ids = ((members ?? []) as Array<{ agent_id: string }>).map((m) => m.agent_id)
  const { data: agents } = ids.length ? await db.from("agents").select("user_id").in("id", ids).eq("brokerage_id", brokerageId) : { data: [] }
  const mine = new Set([userId, ...((agents ?? []) as Array<{ user_id: string }>).map((a) => a.user_id)])
  return (c) => (!!c.agent_user_id && mine.has(c.agent_user_id)) || (!!c.team_id && led.has(c.team_id))
}

/**
 * WHO SEES AD SPEND (integrator ruling under CLAUDE.md §5, 2026-12-30): whoever paid it, and no other seat. The brokerage's own
 * spend and totals go to the finance-admin seats and compliance_officer (read only, m467), who also keep sight of each campaign.
 * A solo tenant's agent, and a team tenant's lead, ARE the payer of the tenant's own money. Reach (above) says which campaigns a
 * seat sees; this says whether it sees the money. Throws when the seat or the plan cannot be read.
 */
export async function adSpendSight(db: { from: (t: string) => any }, brokerageId: string, userId: string) {
  const [me, brk, teams] = await Promise.all([
    db.from("users").select("user_type").eq("id", userId).eq("brokerage_id", brokerageId).maybeSingle(),
    db.from("brokerages").select("plan_tier").eq("id", brokerageId).maybeSingle(),
    db.from("teams").select("id").eq("team_lead_id", userId).eq("brokerage_id", brokerageId),
  ])
  const unread = me.error ?? brk.error ?? teams.error
  if (unread || !me.data) throw new Error(`your seat could not be read (${unread?.message ?? "not a member of this brokerage"})`)
  const role = String((me.data as { user_type?: string | null }).user_type ?? "")
  const plan = (brk.data as { plan_tier?: string | null } | null)?.plan_tier ?? null
  const led = new Set(((teams.data ?? []) as Array<{ id: string }>).map((t) => t.id))
  const { BROKERAGE_FINANCE_ADMIN_USER_TYPES } = await import("@/lib/auth/resolve-user-role")
  const books = BROKERAGE_FINANCE_ADMIN_USER_TYPES.has(role) || role === "compliance_officer"
  const principal = (plan === "solo_agent" && (role === "agent" || role === "team_lead")) || (plan === "team" && role === "team_lead")
  type Marks = { payer?: { owner_type?: string; owner_id?: string } | null; pay_from_own?: string; pay_from_team?: string } | null
  const marks = (c: { targeting_config?: unknown }) => (c.targeting_config ?? {}) as NonNullable<Marks>
  const paidByViewer = (c: { targeting_config?: unknown }): boolean => {
    const t = marks(c)
    if (t.payer) return (t.payer.owner_type === "agent" && t.payer.owner_id === userId) || (t.payer.owner_type === "team" && led.has(String(t.payer.owner_id)))
    if (t.pay_from_own) return t.pay_from_own === userId
    return !!t.pay_from_team && led.has(t.pay_from_team)
  }
  /** The tenant's own money (the default when no payer is recorded and nobody chose to pay). */
  const paidByTenant = (c: { targeting_config?: unknown }): boolean => {
    const t = marks(c)
    if (plan === "solo_agent") return true
    if (t.payer) return t.payer.owner_type === "brokerage" || (plan === "team" && t.payer.owner_type === "team")
    return !t.pay_from_own && (!t.pay_from_team || plan === "team")
  }
  return {
    role, plan, seesBrokerageSpend: books || principal, paidByViewer, paidByTenant,
    seesSpend: (c: { targeting_config?: unknown }): boolean => books || paidByViewer(c) || (principal && paidByTenant(c)),
  }
}
