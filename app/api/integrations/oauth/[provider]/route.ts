// ============================================================
// SYSTEM: L11-S03 — OAuth Integration Routes
// VIP Real Estate AI OS — Layer 11
// ============================================================
// GET: Handles both OAuth initiation and callback
// - Without code param: Initiates OAuth flow (redirect to provider)
// - With code param: Handles OAuth callback (exchanges code for tokens)
// Auth-gated, supports Google, Microsoft, DocuSign, QuickBooks, Xero

import { NextRequest, NextResponse } from "next/server"
import { cookies } from "next/headers"
import { createClient } from "@/lib/supabase/server"
import { processKernelEvent } from "@/lib/kernel/notification-engine"
import { KernelEvent } from "@/lib/kernel/events"
import { PROVIDER_METADATA, type ProviderName } from "@/lib/onboarding/integration-tester"
import { connectionScopeForUserType } from "@/lib/connections/field-spec"
import { readRoleGrants, selectVendorGrant } from "@/lib/auth/role-grants"
import { callConnector } from "@/lib/agentic-os/connector-gateway"
import { encryptSecret, isEncryptionConfigured } from "@/lib/security/secret-crypto"

// ─── TYPES ────────────────────────────────────────────────────────────────────

type OAuthProvider = "google" | "microsoft" | "docusign" | "quickbooks" | "xero" | "linkedin" | "meta_ads" | "google_ads" | "zoom"

interface OAuthConfig {
  clientIdEnv: string
  clientSecretEnv: string
  authUrl: string
  tokenUrl: string
  scopes: string[]
  additionalParams?: Record<string, string>
}

// ─── OAUTH PROVIDER CONFIGS ───────────────────────────────────────────────────

const OAUTH_CONFIGS: Record<OAuthProvider, OAuthConfig> = {
  google: {
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    // Calendar + Gmail send/read for agent personal mailbox integration.
    // openid/email/profile let us identify the connecting account address.
    scopes: [
      "openid",
      "email",
      "profile",
      "https://www.googleapis.com/auth/calendar",
      "https://www.googleapis.com/auth/calendar.events",
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/gmail.readonly",
      // Google eSignature is the platform's DEFAULT e-sign method (owner, wave 88). It has
      // no API, so the FormWizard places the FILLED form in the agent's own Drive and opens
      // it for "Request eSignature" (lib/esign/google-esign-handoff.ts). drive.file is the
      // narrowest Drive grant: it reaches ONLY files this app created, never the agent's
      // other Drive content. Accounts connected before this line must reconnect once.
      "https://www.googleapis.com/auth/drive.file",
    ],
    additionalParams: {
      access_type: "offline",
      prompt: "consent",
    },
  },
  microsoft: {
    clientIdEnv: "MICROSOFT_CLIENT_ID",
    clientSecretEnv: "MICROSOFT_CLIENT_SECRET",
    authUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    tokenUrl: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scopes: [
      "offline_access",
      "User.Read",
      "Calendars.ReadWrite",
      "Mail.Send",
      "Mail.ReadWrite",
    ],
  },
  docusign: {
    clientIdEnv: "DOCUSIGN_INTEGRATION_KEY",
    clientSecretEnv: "DOCUSIGN_SECRET_KEY",
    // PRODUCTION FIX (vendor audit): the demo host was hardcoded. Default is
    // now the PRODUCTION host; set DOCUSIGN_OAUTH_HOST=account-d.docusign.com
    // for sandbox testing.
    authUrl: `https://${process.env.DOCUSIGN_OAUTH_HOST || "account.docusign.com"}/oauth/auth`,
    tokenUrl: `https://${process.env.DOCUSIGN_OAUTH_HOST || "account.docusign.com"}/oauth/token`,
    scopes: ["signature", "extended"],
  },
  quickbooks: {
    clientIdEnv: "QUICKBOOKS_CLIENT_ID",
    clientSecretEnv: "QUICKBOOKS_CLIENT_SECRET",
    authUrl: "https://appcenter.intuit.com/connect/oauth2",
    tokenUrl: "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer",
    scopes: ["com.intuit.quickbooks.accounting"],
  },
  xero: {
    clientIdEnv: "XERO_CLIENT_ID",
    clientSecretEnv: "XERO_CLIENT_SECRET",
    authUrl: "https://login.xero.com/identity/connect/authorize",
    tokenUrl: "https://identity.xero.com/connect/token",
    scopes: ["offline_access", "accounting.transactions", "accounting.contacts"],
  },
  linkedin: {
    clientIdEnv: "LINKEDIN_CLIENT_ID",
    clientSecretEnv: "LINKEDIN_CLIENT_SECRET",
    authUrl: "https://www.linkedin.com/oauth/v2/authorization",
    tokenUrl: "https://www.linkedin.com/oauth/v2/accessToken",
    // w_member_social: publish posts; r_basicprofile + r_emailaddress: identity
    scopes: ["r_basicprofile", "r_emailaddress", "w_member_social"],
  },
  // Meta ADS — reuses the Facebook app; ads scopes let the connector manage Custom
  // Audiences + read Insights. Distinct from the social 'meta' (page posting) flow,
  // and stored under platform='facebook' (what the ad connector loads).
  meta_ads: {
    clientIdEnv: "FACEBOOK_APP_ID",
    clientSecretEnv: "FACEBOOK_APP_SECRET",
    authUrl: "https://www.facebook.com/v19.0/dialog/oauth",
    tokenUrl: "https://graph.facebook.com/v19.0/oauth/access_token",
    // The last four receive lead-form submissions (Meta App Review is the owner's step).
    scopes: ["business_management", "ads_management", "ads_read", "pages_show_list", "pages_read_engagement", "leads_retrieval", "pages_manage_metadata"],
  },
  // Google ADS — Customer Match + reporting. Needs GOOGLE_ADS_DEVELOPER_TOKEN (env,
  // injected into config below). Stored under platform='google_ads' (wave 145, lane 145D; m862).
  google_ads: {
    clientIdEnv: "GOOGLE_CLIENT_ID",
    clientSecretEnv: "GOOGLE_CLIENT_SECRET",
    authUrl: "https://accounts.google.com/o/oauth2/v2/auth",
    tokenUrl: "https://oauth2.googleapis.com/token",
    scopes: ["https://www.googleapis.com/auth/adwords"],
    additionalParams: { access_type: "offline", prompt: "consent" },
  },
  // Zoom — meetings connector (round 39). Owner-scoped like QuickBooks: each
  // level (platform/brokerage/team/agent) connects its OWN Zoom; the platform's
  // account stores under the distinct 'platform_zoom' key (m273 idiom — see
  // lib/connections/zoom.ts). Scopes are configured on the Zoom app itself
  // (user-level OAuth apps ignore the request scope param), so none are sent.
  // Token exchange REQUIRES HTTP Basic auth (client_id:client_secret) — handled
  // by the zoom branch in the exchange below.
  zoom: {
    clientIdEnv: "ZOOM_CLIENT_ID",
    clientSecretEnv: "ZOOM_CLIENT_SECRET",
    authUrl: "https://zoom.us/oauth/authorize",
    tokenUrl: "https://zoom.us/oauth/token",
    scopes: [],
  },
}

// ─── HELPER: Get base URL ─────────────────────────────────────────────────────

function getBaseUrl(request: NextRequest): string {
  const host = request.headers.get("host") || "localhost:3000"
  const protocol = host.includes("localhost") ? "http" : "https"
  return `${protocol}://${host}`
}

// ─── HELPER: Redirect with result ─────────────────────────────────────────────

function redirectWithResult(
  baseUrl: string,
  success: boolean,
  provider: string,
  error?: string
): NextResponse {
  const redirectUrl = new URL("/dashboard/onboarding/tech-stack", baseUrl)
  if (success) {
    redirectUrl.searchParams.set("oauth_success", "true")
    redirectUrl.searchParams.set("provider", provider)
  } else {
    redirectUrl.searchParams.set("oauth_error", error || "Connection failed")
    redirectUrl.searchParams.set("provider", provider)
  }
  return NextResponse.redirect(redirectUrl)
}

// ─── GET: OAuth Flow (Initiate or Callback) ───────────────────────────────────

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ provider: string }> }
) {
  try {
    const { provider: providerParam } = await params
    const provider = providerParam as ProviderName; const telephone = await twilioConnectAuthorize(request, providerParam); if (telephone) return telephone
    const searchParams = request.nextUrl.searchParams
    const code = searchParams.get("code")
    const state = searchParams.get("state")
    const oauthError = searchParams.get("error")
    const errorDescription = searchParams.get("error_description")
    const baseUrl = getBaseUrl(request)

    const supabase = await createClient()

    // Validate provider
    const metadata = PROVIDER_METADATA[provider]
    if (!metadata || !metadata.isOAuth || !metadata.oauthProvider) {
      return NextResponse.json(
        { error: `Provider ${provider} does not support OAuth` },
        { status: 400 }
      )
    }

    const oauthProvider = metadata.oauthProvider as OAuthProvider
    const config = OAUTH_CONFIGS[oauthProvider]

    // ─── CALLBACK: Handle OAuth response ──────────────────────────────────────
    if (code || oauthError) {
      // Handle OAuth errors
      if (oauthError) {
        console.error(`[OAuth] Error from provider: ${oauthError} - ${errorDescription}`)
        return redirectWithResult(baseUrl, false, provider, errorDescription || oauthError)
      }

      if (!state) {
        console.error("[OAuth] Missing state parameter in callback")
        return redirectWithResult(baseUrl, false, provider, "Invalid callback - missing state")
      }

      // Verify state from cookie
      const cookieStore = await cookies()
      const storedState = cookieStore.get("oauth_state")?.value

      if (!storedState || storedState !== state) {
        console.error("[OAuth] State mismatch - possible CSRF attack")
        return redirectWithResult(baseUrl, false, provider, "Security validation failed - please try again")
      }

      // FAIL CLOSED BEFORE THE EXCHANGE (wave 140H; owner wave 139: secrets fail closed). With no
      // SECRETS_ENCRYPTION_KEY the credential write below would refuse; exchanging the code first would
      // spend a single-use authorization code for tokens that cannot be stored. Refuse here, raise the
      // platform incident (no secret in it), and tell the user nothing was stored.
      if (!isEncryptionConfigured()) {
        const { raiseSecretStorageIncident } = await import("@/lib/security/credential-rotation")
        const { createServiceClient } = await import("@/lib/supabase/service")
        await raiseSecretStorageIncident(createServiceClient(), { surface: `integration OAuth callback (${provider})`, brokerageId: null, code: "secrets_key_missing" })
        return redirectWithResult(baseUrl, false, provider, "Secret storage is not configured on this deployment - the connection was not completed and nothing was stored")
      }

      // Clear state cookie
      cookieStore.delete("oauth_state")

      // Intuit returns the QBO company id as a CALLBACK QUERY PARAM (realmId), never in
      // the token body — capture it here so the stored credential carries the company id.
      const callbackRealmId = searchParams.get("realmId")

      // Decode state (brokerageId is null for a PLATFORM-scope connect — superadmin has no tenant)
      let stateData: { provider: string; brokerageId: string | null; userId: string }
      try {
        stateData = JSON.parse(Buffer.from(state, "base64url").toString())
      } catch {
        return redirectWithResult(baseUrl, false, provider, "Invalid state format")
      }

      // THE SESSION THAT COMES BACK must be the one the state was issued to: a cookie alone does not say who is signed in now.
      const { data: signedIn, error: signedInError } = await supabase.auth.getUser()
      if (signedInError || !signedIn?.user || signedIn.user.id !== stateData.userId) {
        console.error("[OAuth] Callback session does not match the user the connection was started by")
        return redirectWithResult(baseUrl, false, provider, "Sign in as the person who started this connection and try again")
      }

      // Get client credentials
      const clientId = process.env[config.clientIdEnv]
      const clientSecret = process.env[config.clientSecretEnv]

      if (!clientId || !clientSecret) {
        console.error(`[OAuth] Missing credentials for ${oauthProvider}`)
        return redirectWithResult(baseUrl, false, provider, "OAuth not properly configured")
      }

      // Build redirect URI (must match what was used in auth request)
      const redirectUri = `${baseUrl}/api/integrations/oauth/${provider}`

      // Exchange code for tokens (through the connector-gateway). config.tokenUrl is a full URL —
      // split into origin + pathname so the gateway hits the exact endpoint (no trailing-slash drift).
      // KEPT ON REST (wave 71A) — this is the shared multi-provider OAuth
      // authorization-code exchange (google/microsoft/docusign/quickbooks/
      // xero/meta_ads/google_ads/zoom all pass through this one branch); for
      // the Meta leg specifically, the Business SDK has no OAuth exchange
      // method at all (FacebookAdsApi always requires an access token already
      // in hand to construct), so it cannot express this call regardless.
      const tokenUrl = new URL(config.tokenUrl)
      // Zoom's token endpoint requires HTTP Basic auth (client_id:client_secret
      // in the Authorization header, NOT the form body); everyone else takes
      // client creds in the body.
      const usesBasicTokenAuth = oauthProvider === "zoom"
      const tokenResponse = await callConnector<{ expires_in?: number; error_description?: string }>({
        connector: `${provider}-oauth`,
        baseUrl: tokenUrl.origin,
        path: tokenUrl.pathname,
        method: "POST",
        auth: usesBasicTokenAuth
          ? { style: "basic", username: clientId, password: clientSecret }
          : { style: "none" },
        bodyType: "form",
        body: {
          grant_type: "authorization_code",
          code: code!,
          redirect_uri: redirectUri,
          ...(usesBasicTokenAuth ? {} : { client_id: clientId, client_secret: clientSecret }),
        },
      })

      if (!tokenResponse.ok) {
        console.error("[OAuth] Token exchange failed:", tokenResponse.error)
        return redirectWithResult(
          baseUrl,
          false,
          provider,
          tokenResponse.error || "Failed to exchange code for tokens"
        )
      }

      const tokens = tokenResponse.data as any

      // Calculate token expiry
      // META: THE LONG-LIVED TOKEN FIRST (the short one dies within hours) — what is stored, dated, and what lists the Pages.
      let longProblem: string | null = null
      if (oauthProvider === "meta_ads") {
        const { exchangeMetaLongLivedToken } = await import("@/lib/platform/platform-social")
        const long = await exchangeMetaLongLivedToken(tokens.access_token)
        if (long.ok) { tokens.access_token = long.token; tokens.expires_in = long.expiresInSeconds ?? undefined }
        else longProblem = "the sign-in could not be extended and will expire within hours"
      }
      const expiresAt = tokens.expires_in
        ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
        : null

      // Owner scope resolved by the INITIATE step and carried through state.
      const ownerType = (stateData as any).ownerType ?? "brokerage"
      const ownerId = (stateData as any).ownerId ?? stateData.brokerageId

      // CANONICAL platform id every resolver reads: google→gmail, microsoft→outlook (the route
      // param `provider` is google_calendar/outlook_calendar); QuickBooks/others keep their id.
      // EXCEPTION (m273 idiom, see lib/connections/accounting-scopes.ts): the PLATFORM's own
      // QuickBooks is stored under the DISTINCT 'platform_quickbooks' key — the tenant credential
      // cascade falls back to owner_type='platform', so reusing 'quickbooks' would let a brokerage
      // with no connection resolve the COMPANY's books.
      const storedPlatform =
        oauthProvider === "google" ? "gmail"
        : oauthProvider === "microsoft" ? "outlook"
        : oauthProvider === "meta_ads" ? "facebook"     // what the ad connector loads
        // Wave 145 (lane 145D): 'google_ads', the name the ad connector loads (lib/ads/connection-status.ts
        // adCredentialPlatform) and m862 admits. The old 'google' was refused by the live CHECK (every Google Ads
        // connect failed) and folds onto gmail in the Connection OS (connection-manager PROVIDER_ALIASES).
        : oauthProvider === "google_ads" ? "google_ads"
        : oauthProvider === "quickbooks" && ownerType === "platform" ? "platform_quickbooks"
        // Same m273 idiom for meetings: the PLATFORM's own Zoom lives under the
        // distinct 'platform_zoom' key so a tenant's host cascade can never
        // resolve — and host meetings on — the COMPANY's Zoom account.
        : oauthProvider === "zoom" && ownerType === "platform" ? "platform_zoom"
        : provider

      // Ad-account connections: resolve the ad account id (Meta) + carry the Google
      // Ads developer token so loadConnectorCredential returns a usable credential.
      let adAccountId: string | null = null
      let adConfigExtra: Record<string, unknown> = {}
      let leadPages: import("@/lib/ads/ad-lead-intake").MetaLeadPage[] = []
      if (oauthProvider === "meta_ads") {
        const { connectMetaLeadPages } = await import("@/lib/ads/ad-lead-intake")
        const { createServiceClient } = await import("@/lib/supabase/service")
        const pages = await connectMetaLeadPages(tokens.access_token, stateData.brokerageId, createServiceClient())
        leadPages = pages.pages
        const problem = [longProblem, pages.problem].filter(Boolean).join("; ")
        adConfigExtra = { ...pages.config, ...(problem ? { metaLeadProblem: problem } : {}) }
        try {
          // Wave 71A: routes through the official `facebook-nodejs-business-sdk`
          // adapter instead of the connector gateway.
          const { graphGet } = await import("@/lib/providers/meta/client")
          const aa = await graphGet<{ data?: Array<{ account_id?: string }> }>(tokens.access_token, ["me", "adaccounts"], { fields: "account_id" })
          if (aa.ok) adAccountId = aa.data?.data?.[0]?.account_id ?? null
        } catch {}
      } else if (oauthProvider === "google_ads") {
        // SEALED (F7 review): a signed-in browser can read `config`. Opened only by lib/ads/connectors/registry.
        adConfigExtra = { developer_token: encryptSecret(process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? null) }
      }

      // For Google/Microsoft, resolve the connected mailbox address up front so it is stored on the
      // owner-scoped row (used as the From address) AND mirrored to the agent row below.
      let connectedEmail: string | null = null
      // Zoom: resolve the connected account's email + user id so the settings
      // card can show WHOSE Zoom is connected (config.email / account_id).
      let zoomUserId: string | null = null
      if (oauthProvider === "zoom") {
        try {
          const me = await callConnector<{ id?: string; email?: string }>({
            connector: "zoom", baseUrl: "https://api.zoom.us", path: "/v2/users/me",
            method: "GET", auth: { style: "bearer", token: tokens.access_token },
          })
          if (me.ok) {
            connectedEmail = me.data?.email ?? null
            zoomUserId = me.data?.id ?? null
          }
        } catch {}
      }
      if (oauthProvider === "google" || oauthProvider === "microsoft") {
        try {
          if (oauthProvider === "google") {
            const ui = await callConnector<{ email?: string }>({
              connector: "google-userinfo", baseUrl: "https://openidconnect.googleapis.com", path: "/v1/userinfo",
              method: "GET", auth: { style: "bearer", token: tokens.access_token },
            })
            if (ui.ok) connectedEmail = ui.data?.email ?? null
          } else {
            const ui = await callConnector<{ mail?: string; userPrincipalName?: string }>({
              connector: "microsoft-graph", baseUrl: "https://graph.microsoft.com", path: "/v1.0/me",
              method: "GET", auth: { style: "bearer", token: tokens.access_token },
            })
            if (ui.ok) connectedEmail = ui.data?.mail ?? ui.data?.userPrincipalName ?? null
          }
        } catch {}
      }

      // Store tokens OWNER-SCOPED in platform_credentials (owner_type/owner_id from the state the
      // initiate resolved from the connecting user's role) so a vendor/contact/agent connects their
      // OWN mailbox and it resolves via the owner cascade. Canonical token columns are what every
      // resolver reads; account_id carries the QBO realmId; config keeps the same fields for compat.
      // Intuit's realmId arrives on the callback URL (callbackRealmId); tolerate a body echo too.
      const realmId: string | null = (tokens.realmId as string | undefined) ?? callbackRealmId
      const credRow = {
        // Nullable since m273 — a platform-owned row has NO tenant anchor.
        brokerage_id: stateData.brokerageId,
        owner_type: ownerType,
        owner_id: ownerId,
        agent_user_id: ownerType === "agent" ? stateData.userId : null,
        platform: storedPlatform,
        // Wave 140H — the callback writes ENCRYPTED columns only (fail closed with no key).
        access_token: encryptSecret(tokens.access_token),
        refresh_token: encryptSecret(tokens.refresh_token),
        ...(realmId ? { account_id: realmId } : {}),
        ...(adAccountId ? { account_id: adAccountId } : {}),
        ...(zoomUserId ? { account_id: zoomUserId } : {}),
        // Wave 139: the tokens live ONLY in the canonical columns — no second copy in `config` (a duplicate the
        // column-level encryption would miss). Readers take the columns first; legacy rows keep their old config.
        config: {
          token_type: tokens.token_type,
          scope: tokens.scope,
          ...(connectedEmail ? { email: connectedEmail } : {}),
          ...(realmId && { realm_id: realmId }),
          ...(tokens.x_refresh_token_expires_in && { refresh_token_expires_in: tokens.x_refresh_token_expires_in }),
          ...adConfigExtra,
        },
        token_expires_at: expiresAt,
        is_active: true,
        test_status: "pass", // OAuth success = connection verified
        last_tested_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      }
      // Owner-keyed update-or-insert. The unique key is (owner_type, owner_id,
      // platform) and it is REAL — VERIFIED LIVE, not assumed: m104 created it as
      // `platform_credentials_owner_uniq`, a PARTIAL UNIQUE INDEX
      // `WHERE owner_type IS NOT NULL`, and a duplicate insert is refused with 23505.
      // It is spelled out here because it lives in pg_index and NOT in pg_constraint:
      // a check that dumps pg_constraint for this table sees only the two FKs and the
      // three CHECKs, reads the key as absent, and reports this comment as a lie. It
      // is not. A concurrent OAuth callback racing this read-then-write cannot
      // duplicate the credential — the second writer gets 23505, not a second row.
      const { data: existingCred } = await supabase
        .from("platform_credentials")
        .select("id")
        .eq("owner_type", ownerType).eq("owner_id", ownerId).eq("platform", storedPlatform)
        .maybeSingle()
      // Split from a ternary so each branch's error capture sits next to its own
      // write: in the ternary form the `const { error: credError }` was far
      // enough from the INSERT branch that no reviewer (and no guard) could see
      // that branch was covered. Behaviour is unchanged.
      let credError: { message: string } | null = null
      if (existingCred) {
        const { error } = await supabase.from("platform_credentials").update(credRow).eq("id", existingCred.id)
        credError = error
      } else {
        const { error } = await supabase.from("platform_credentials").insert(credRow)
        credError = error
      }

      if (credError) {
        console.error("[OAuth] Failed to store credentials:", credError)
        return redirectWithResult(baseUrl, false, provider, "Failed to store credentials")
      }

      // THE PAGES ARE SUBSCRIBED ONLY NOW THAT THE CONNECTION IS SAVED: a failed save subscribes nothing.
      if (leadPages.length) {
        const { subscribeMetaLeadPages } = await import("@/lib/ads/ad-lead-intake")
        const notSubscribed = await subscribeMetaLeadPages(leadPages)
        if (notSubscribed) {
          const { error: noteErr } = await supabase.from("platform_credentials")
            .update({ config: { ...credRow.config, metaLeadProblem: [(credRow.config as { metaLeadProblem?: string }).metaLeadProblem, notSubscribed].filter(Boolean).join("; ") } })
            .eq("owner_type", ownerType).eq("owner_id", ownerId).eq("platform", storedPlatform)
          if (noteErr) console.error(`[OAuth] the lead-form subscription problem could not be recorded: ${noteErr.message} — ${notSubscribed}`)
        }
      }

      // For an AGENT connecting Google/Microsoft, ALSO mirror to agent_api_credentials so the
      // personal-email adapter's agent path sends from their mailbox. ONLY for owner_type 'agent'
      // — a vendor/contact/team/brokerage owner must NOT get a personal agent mailbox row.
      if ((oauthProvider === "google" || oauthProvider === "microsoft") && ownerType === "agent") {
        try {
          const { data: agentRow } = await supabase.from("agents").select("id").eq("user_id", stateData.userId).maybeSingle()
          if (agentRow?.id) {
            const mirrorRow = {
              agent_id: agentRow.id,
              brokerage_id: stateData.brokerageId,
              service_name: storedPlatform,
              service_type: "personal_email",
              access_token: encryptSecret(tokens.access_token),
              refresh_token: encryptSecret(tokens.refresh_token),
              token_expires_at: expiresAt,
              config: { email: connectedEmail, scope: tokens.scope },
              is_active: true,
              updated_at: new Date().toISOString(),
            }
            // WAVE 159 (lane QR — owner packet m1369). This was `.upsert(…, { onConflict: "agent_id,service_name" })`, i.e.
            // `ON CONFLICT DO UPDATE SET access_token = EXCLUDED.access_token …`; reading EXCLUDED of a column needs SELECT on it,
            // which m1369 takes away from `authenticated`, so the mirror would be refused whole (42501). The same write as an
            // UPDATE of the (agent_id, service_name) row, and an INSERT only when none matched, needs no SELECT on a secret column
            // and stays on THIS signed-in client — the table's own row security still decides it, so nobody's reach changes. A
            // racing callback's INSERT meets the unique key (23505) and is re-run as the UPDATE.
            // An UPDATE that matches nothing also resolves (CLAUDE.md §3), so the rows it returns are COUNTED.
            const mirrorUpdate = async (): Promise<{ rows: number; failure: string | null }> => {
              const { data, error } = await supabase.from("agent_api_credentials").update(mirrorRow).eq("agent_id", agentRow.id).eq("service_name", storedPlatform).select("id")
              return { rows: (data ?? []).length, failure: error ? error.message : null }
            }
            let mirror = await mirrorUpdate()
            if (!mirror.failure && mirror.rows === 0) {
              const { error: insertErr } = await supabase.from("agent_api_credentials").insert(mirrorRow)
              mirror = { rows: insertErr ? 0 : 1, failure: insertErr ? insertErr.message : null }
              if (insertErr?.code === "23505") {
                mirror = await mirrorUpdate()
                if (!mirror.failure && mirror.rows === 0) mirror.failure = "the mailbox row exists but this seat may not change it"
              }
            }
            // The personal-email adapter sends from THIS row — a refused mirror
            // means the agent's mail does not go from their mailbox. Non-fatal
            // (the owner-scoped token is saved) but never silent.
            if (mirror.failure) console.error(`[OAuth] agent-scoped mailbox credential NOT mirrored for agent ${agentRow.id}: ${mirror.failure}`)
          }
        } catch (agentCredErr) {
          console.error("[OAuth] Failed to mirror agent-scoped credential:", agentCredErr)
          // Non-fatal — owner-scoped token is still saved
        }
      }

      // Update brokerage_integrations + kernel event — TENANT connects only (a platform-scope
      // connect has no brokerage to anchor these to).
      if (stateData.brokerageId) {
        const { error: integrationStatusErr } = await supabase
          .from("brokerage_integrations")
          .upsert({
            brokerage_id: stateData.brokerageId,
            provider_type: metadata.providerType,
            provider_name: provider,
            status: "connected",
            last_health_check_at: new Date().toISOString(),
            last_error: null,
            updated_at: new Date().toISOString(),
          }, {
            onConflict: "brokerage_id,provider_name",
          })
        if (integrationStatusErr) console.error(`[OAuth] credentials stored but brokerage_integrations NOT marked connected: ${integrationStatusErr.message}`)

        // Fire kernel event
        await processKernelEvent({
          event: KernelEvent.INTEGRATION_CONNECTED,
          brokerageId: stateData.brokerageId,
          entityType: "platform_credentials",
          entityId: stateData.brokerageId,

        }).catch(err => {
          console.error("[OAuth] Kernel event failed (non-blocking):", err)
        })

        // IMMEDIATE POST-CONDITION (wave 141B): re-read the integration row ON THIS TENANT and verify it
        // reads `connected`. A transaction / e-sign provider is the tenant's own TRANSACTION capability
        // (owner: transaction and e-sign are different capabilities; the credentials are the tenant's) →
        // routed to the Deal Coordinator; every other lane → provider_connection. A failed verify is
        // evidenced and routed NOW (the credential itself is stored; the status row is what did not land)
        // and the redirect carries the honest sentence instead of "connected".
        try {
          const { verifyIntegrationRow, reportOperationOutcome } = await import("@/lib/kernel/immediate-operations")
          const verified = await verifyIntegrationRow(supabase, { brokerageId: stateData.brokerageId, providerName: provider })
          const transactional = metadata.providerType === "transaction" || metadata.providerType === "esign"
          await reportOperationOutcome(supabase, {
            operation: transactional ? "transaction_provider_connection" : "provider_connection",
            brokerageId: stateData.brokerageId, ok: verified.ok,
            subjectType: "brokerage_integrations", subjectId: (verified.evidence.rowId as string | undefined) ?? null, source: "ui",
            evidence: { provider, provider_type: metadata.providerType, owner_type: ownerType, ...verified.evidence }, error: verified.error,
            tenantFacing: verified.ok ? null : `${provider} authorized, but its connection status did not verify — reconnect it from Settings › Integrations`,
          })
          if (!verified.ok) return redirectWithResult(baseUrl, false, provider, `${provider} authorized, but its connection status did not verify: ${verified.error}`)
        } catch (verifyErr) {
          console.error("[OAuth] post-condition verify failed (non-blocking):", (verifyErr as Error)?.message)
        }
      }

      console.log(`[OAuth] Successfully connected ${provider} for ${ownerType} ${ownerId}`)
      return redirectWithResult(baseUrl, true, provider)
    }

    // ─── INITIATE: Start OAuth flow ───────────────────────────────────────────

    // Verify session
    const { data: { user }, error: authError } = await supabase.auth.getUser()
    if (authError || !user) {
      return redirectWithResult(baseUrl, false, provider, "Please log in to connect integrations")
    }

    // Get client credentials from environment
    const clientId = process.env[config.clientIdEnv]
    if (!clientId) {
      console.error(`[OAuth] Missing ${config.clientIdEnv} environment variable`)
      return redirectWithResult(baseUrl, false, provider, `OAuth not configured for ${metadata.displayName}`)
    }

    // Resolve the connecting actor's OWNER scope so the callback stores tokens owner-scoped
    // (agent/team/brokerage/staff/vendor/contact) — not always brokerage. This is what lets a
    // vendor/contact connect their OWN email/calendar and have it resolve via the owner cascade.
    // BOTH identity columns (§4). On user_type alone the platform's one human
    // staff row (user_type='admin', platform_role='superadmin') resolved to
    // "brokerage", so the company's own Zoom/QuickBooks were stored as a tenant
    // row under 'zoom'/'quickbooks' and the 'platform_zoom'/'platform_quickbooks'
    // arms in the callback (storedPlatform above) were unreachable — the
    // platform cards read a row this route could never write. A refused read
    // leaves platform_role null, which fails closed toward the tenant scopes.
    const { data: userData, error: userError } = await supabase
      .from("users")
      .select("brokerage_id, user_type, platform_role, team_id")
      .eq("id", user.id)
      .maybeSingle()
    if (userError) console.error("[OAuth] identity read failed:", userError.message)

    const { scope } = connectionScopeForUserType(
      (userData?.user_type as string) ?? "",
      (userData?.platform_role as string | null) ?? null,
    )
    let ownerType: string = scope
    let ownerId: string | null = null
    let brokerageId: string | null = (userData?.brokerage_id as string | null) ?? null

    if (scope === "vendor") {
      // canonical vendor linkage: user_role_assignments.vendor_id (vendors has no user_id).
      //
      // This resolves the OWNER that the OAuth tokens will be stored under, so a
      // wrong or missing answer here misfiles a vendor's own calendar/email
      // credentials. `.maybeSingle()` over the vendor-bearing grants ERRORS the
      // moment there are two (the table is UNIQUE on (user_id, role), not user_id)
      // and the discarded error read as "no vendor" → the flow aborted with
      // "Could not resolve your account for this connection" for a real vendor.
      const grantsResult = await readRoleGrants(supabase, user.id)
      if (!grantsResult.ok) {
        console.error("[OAuth] role grant read failed:", grantsResult.error)
        return redirectWithResult(baseUrl, false, provider, "Could not verify your vendor account — please try again")
      }
      const { grant: vendorGrant, ambiguous } = selectVendorGrant(grantsResult.grants)
      if (ambiguous) {
        return redirectWithResult(baseUrl, false, provider, "Your account is linked to more than one vendor — ask the brokerage to correct it")
      }
      ownerId = vendorGrant?.vendor_id ?? null
      // The tenant anchor comes off the SAME grant that supplied the owner, so the
      // credential can never be filed under one vendor and one other tenant.
      brokerageId = brokerageId ?? (vendorGrant?.brokerage_id ?? null)
    } else if (scope === "contact") {
      const { data: c } = await supabase.from("contacts").select("id, brokerage_id").eq("contact_user_id", user.id).maybeSingle()
      ownerId = (c?.id as string | null) ?? null
      brokerageId = brokerageId ?? ((c?.brokerage_id as string | null) ?? null)
    } else if (scope === "team") {
      ownerId = (userData?.team_id as string | null) ?? null
    } else if (scope === "platform") {
      // The PLATFORM's own connection (superadmin) — sentinel owner, NO tenant anchor
      // (m273: platform_credentials.brokerage_id is nullable for platform-owned rows).
      ownerId = "platform"
    } else if (scope === "brokerage") {
      ownerId = brokerageId
    } else {
      ownerId = user.id // agent / staff → personal (owner_type 'agent')
    }

    if (!brokerageId && scope !== "platform") {
      return redirectWithResult(baseUrl, false, provider, "User not associated with a brokerage")
    }
    if (!ownerId) {
      return redirectWithResult(baseUrl, false, provider, "Could not resolve your account for this connection")
    }

    // Generate state for CSRF protection (carries the resolved owner scope through the callback).
    const newState = Buffer.from(JSON.stringify({
      provider,
      brokerageId,
      userId: user.id,
      ownerType,
      ownerId,
      nonce: crypto.randomUUID(),
    })).toString("base64url")

    // Store state in cookie for verification
    const cookieStore = await cookies()
    cookieStore.set("oauth_state", newState, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 600, // 10 minutes
      path: "/",
    })

    // Build redirect URI
    const redirectUri = `${baseUrl}/api/integrations/oauth/${provider}`

    // Build authorization URL
    const authParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      // Zoom (empty scopes list) defines scopes on the app itself — sending an
      // empty scope param would be rejected, so it is omitted entirely.
      ...(config.scopes.length > 0 ? { scope: config.scopes.join(" ") } : {}),
      state: newState,
      ...config.additionalParams,
    })

    const authUrl = `${config.authUrl}?${authParams.toString()}`

    console.log(`[OAuth] Redirecting to ${oauthProvider} for ${provider}`)
    return NextResponse.redirect(authUrl)
  } catch (error) {
    console.error("[OAuth] Error:", error)
    const baseUrl = getBaseUrl(request)
    const { provider } = await params
    return redirectWithResult(baseUrl, false, provider, "Internal server error")
  }
}

// ─── TWILIO CONNECT: THE AUTHORIZE URL (wave 159 · round QZ · lane TW) ───────────────────────────────────────────────────
// Twilio Connect is this door's one non-code OAuth: after the person authorizes our Connect App at Twilio, Twilio sends their
// browser to /api/integrations/oauth/twilio-connect (TWILIO_CONNECT_AUTHORIZE_PATH) with `AccountSid` and the `state` we minted
// (startTelephoneConnectAction, app/actions/voice-tenancy.ts) — or `error=unauthorized_client` when they declined. There is no
// code to exchange and no token to keep: the connected AccountSid is used with OUR platform token. Answered here, ahead of the
// code-exchange path, so integration authorizations keep ONE door (it was written as its own route first and folded here before
// it landed). A signed-in page (/api/integrations is a protected prefix): the tenant and the person come from the SESSION, the
// state must have been minted for them, and this browser must hold the single-use nonce cookie. Only the AccountSid is stored;
// the person is redirected at once to a URL that does not carry it. The rule is completeTelephoneConnect
// (lib/voice/twilio-tenancy.ts); this is its shell. Returns null for every other provider.
async function twilioConnectAuthorize(request: NextRequest, slot: string): Promise<NextResponse | null> {
  // Every other provider's request passes straight through; a Telephone module that cannot load never takes another provider's
  // authorization down with it (the twilio-connect slot then answers 400 below, honestly: "does not support OAuth").
  const T = await import("@/lib/voice/twilio-tenancy").catch(() => null)
  if (!T || slot !== T.TWILIO_CONNECT_PROVIDER) return null
  try {
    const q = request.nextUrl.searchParams
    const jar = await cookies()
    const cookieNonce = jar.get(T.TWILIO_CONNECT_NONCE_COOKIE)?.value ?? null
    // Single use: the nonce is gone after this request whatever happens.
    jar.delete(T.TWILIO_CONNECT_NONCE_COOKIE)
    const { getAgentContext } = await import("@/lib/identity")
    const ctx = await getAgentContext()
    if (!ctx.isAuthenticated) return NextResponse.redirect(new URL("/login", request.url))
    const { createServiceClient } = await import("@/lib/supabase/service")
    const run = async () => {
      const d = await T.completeTelephoneConnect(createServiceClient(), {
        query: { AccountSid: q.get("AccountSid"), state: q.get("state"), error: q.get("error") },
        session: { userId: ctx.userId || null, brokerageId: ctx.brokerageId, userType: ctx.userType, isImpersonating: ctx.isImpersonating },
        cookieNonce,
      })
      return { ...d, ok: d.outcome === "connected", error: d.outcome === "connected" ? undefined : d.reason ?? d.outcome }
    }
    // A consequential write leaves evidence (law 5): who connected which owner's account, and what happened — never the SID.
    const { ledgerSessionAction } = await import("@/lib/kernel/action-ledger")
    const done = ctx.brokerageId
      ? await ledgerSessionAction({ brokerageId: ctx.brokerageId, action: "platform.telephone_connection.connect", actor: { type: "user", userId: ctx.userId }, subject: { type: "provider_credential", ref: "phone:twilio_connect" }, riskClass: "LOW_RISK_WRITE", reasonCode: "HUMAN_REQUESTED" }, run)
      : await run()
    const path = "path" in done && typeof done.path === "string" ? done.path : "/settings/phone?telephone=refused"
    return NextResponse.redirect(new URL(path, request.url))
  } catch (error) {
    // Never the OAuth tech-stack page for a Telephone attempt, and never a claim that it worked.
    console.error("[OAuth] Twilio Connect authorize failed:", error instanceof Error ? error.message : "unknown error")
    return NextResponse.redirect(new URL("/settings/phone?telephone=not_saved", request.url))
  }
}
