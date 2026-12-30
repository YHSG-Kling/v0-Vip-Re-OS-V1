/**
 * lib/ads/connectors/registry.ts
 *
 * Wave 42 — resolve the right ad connector for a platform + load that platform's
 * stored credential. Adding a vendor (LinkedIn/TikTok) = one entry here. instagram
 * shares Meta's Graph API, so it maps to the Meta connector.
 */
import { CREDENTIAL_FOUND } from "@/lib/connections/connection-truth"
import { createServiceClient } from "@/lib/supabase/service"
import type { AdConnector, ConnectorCredential } from "./types"
import { metaConnector } from "./meta"
import { googleConnector } from "./google"
import { vibeCtvConnector } from "./vibe-ctv"
import { chatgptConnector } from "./chatgpt"
import { groundtruthConnector } from "./groundtruth"
import { stackadaptConnector } from "./stackadapt"
import { decryptSecret } from "@/lib/security/secret-crypto"
import { adCredentialPlatform, resolveAdAccount, type AdOwner } from "@/lib/ads/connection-status"

const CONNECTORS: Record<string, AdConnector> = {
  facebook:  metaConnector,
  instagram: metaConnector,
  google:    googleConnector,
  // Streaming TV (Vibe.co). Its credential is NOT a platform_credentials row —
  // the Connection OS resolves provider 'vibe' — see loadConnectorCredential.
  vibe_ctv:  vibeCtvConnector,
  // ChatGPT Ads (OpenAI Advertiser API, developers.openai.com/ads). Its
  // credential is the Ads API key under Connection OS provider 'openai_ads' —
  // see loadConnectorCredential. (Until 2026-09-07 this read "no public API";
  // the owner linked the quickstart and ruled build.)
  chatgpt:   chatgptConnector,
  // The two TV connections the owner ruled on 2026-10-29 (ruling 8). Same fabric, same TV gate
  // (ensureCtvBroadcastReady) as vibe_ctv; credentials resolved by the Connection OS under provider
  // 'groundtruth' / 'stackadapt' (lib/providers/groundtruth-ads.ts, lib/providers/stackadapt-ads.ts).
  groundtruth: groundtruthConnector,
  stackadapt:  stackadaptConnector,
}

export function getConnector(platform: string): AdConnector | null {
  return CONNECTORS[platform] ?? null
}

/** Load the brokerage's stored credential for a platform from platform_credentials. */
export async function loadConnectorCredential(
  brokerageId: string, platform: string, client?: ReturnType<typeof createServiceClient>,
  /** Wave 160: the account the campaign pays from. `credentialId` pins the one already launched on; else the owner decides. */
  payer?: { credentialId?: string | null; owner?: AdOwner } | null,
): Promise<ConnectorCredential | null> {
  // Vibe is resolved by the Connection OS (integration_credentials /
  // platform_credentials / agent_api_credentials under provider 'vibe'), never
  // by the ads-only platform_credentials read below — its platform CHECK does
  // not even admit 'vibe'. One resolver (lib/providers/vibe.ts) for every caller.
  if (platform === "vibe_ctv") {
    const { resolveVibeCredential } = await import("@/lib/providers/vibe")
    const r = await resolveVibeCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] vibe credential unreadable:", r.reason)
      return null
    }
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: { ...r.conn.config, api_secret: r.conn.apiSecret }, brokerageId }
  }
  if (platform === "chatgpt") {
    const { resolveOpenaiAdsCredential } = await import("@/lib/providers/openai-ads")
    const r = await resolveOpenaiAdsCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] openai_ads credential unreadable:", r.reason)
      return null
    }
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: r.conn.config ?? {}, brokerageId }
  }
  if (platform === "groundtruth") {
    const { resolveGroundtruthCredential } = await import("@/lib/providers/groundtruth-ads")
    const r = await resolveGroundtruthCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] groundtruth credential unreadable:", r.reason)
      return null
    }
    // X-GT-USER-ID rides the config under the same key the Vibe projection uses for its secret half.
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: { ...r.conn.config, api_secret: r.conn.apiSecret }, brokerageId }
  }
  if (platform === "stackadapt") {
    const { resolveStackadaptCredential } = await import("@/lib/providers/stackadapt-ads")
    const r = await resolveStackadaptCredential(brokerageId)
    if (r.status !== CREDENTIAL_FOUND) {
      if (r.status === "unreadable") console.error("[ad-connectors] stackadapt credential unreadable:", r.reason)
      return null
    }
    return { accessToken: r.conn.apiKey as string, accountId: r.conn.accountId, config: r.conn.config ?? {}, brokerageId }
  }
  const supabase = client ?? createServiceClient()
  // instagram auth lives under the facebook (Meta) credential; Google Ads under 'google_ads'.
  // TOMBSTONE (wave 145, lane 145D): the inline `platform === "instagram" ? "facebook" : platform` copy is gone —
  // survivor lib/ads/connection-status.ts adCredentialPlatform (the ONE campaign → credential mapping, §6).
  const lookup = adCredentialPlatform(platform)
  // supabase-js RESOLVES a refusal (CLAUDE.md §3) — read it; a refused read is logged, not "not connected" in silence.
  let c: { access_token?: string | null; account_id?: string | null; config?: Record<string, unknown> | null } | null
  if (payer?.credentialId) {
    const { data, error } = await supabase.from("platform_credentials").select("access_token, account_id, config")
      .eq("id", payer.credentialId).eq("brokerage_id", brokerageId).eq("platform", lookup).eq("is_active", true).maybeSingle()
    if (error) { console.error(`[ad-connectors] ${lookup} credential read refused:`, error.message); return null }
    c = data as typeof c
  } else {
    // Several accounts may exist (brokerage, team, agent); the payer rule picks one and never borrows another's.
    const found = await resolveAdAccount(supabase, brokerageId, lookup, payer?.owner ?? { agentUserId: null, teamId: null, payFromOwn: false, payFromTeam: false })
    if (!found.ok) { console.error(`[ad-connectors] ${lookup} credential: ${found.error}`); return null }
    c = found.row
  }
  if (!c?.access_token) return null
  // the developer token is sealed at rest; a legacy plaintext row passes through decryptSecret unchanged
  const config = { ...(c.config ?? {}) }
  if (typeof config.developer_token === "string") {
    try { config.developer_token = decryptSecret(config.developer_token) } catch (e) { console.error(`[ad-connectors] ${lookup} developer token could not be opened:`, (e as Error).message); return null }
  }
  return { accessToken: decryptSecret(c.access_token) as string, accountId: c.account_id ?? null, config, brokerageId }
}
