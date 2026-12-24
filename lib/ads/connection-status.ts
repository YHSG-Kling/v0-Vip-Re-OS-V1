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
